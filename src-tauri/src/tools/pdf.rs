use crate::error::{AppError, AppResult};
use crate::models::{
    BuildPdfRequest, CompressPdfRequest, PageSpec, PdfOperationResult, SplitPdfRequest,
};
use crate::tools::emit_progress;
use crate::tools::image_ops::{encode_jpeg_bytes, load_dynamic_image};
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, GrayImage, ImageFormat, RgbImage};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

const A4_WIDTH_PT: f32 = 595.28;
const A4_HEIGHT_PT: f32 = 841.89;

/// Resolves inherited PDF page attributes (MediaBox, CropBox, Resources, Rotate)
/// from ancestor `/Pages` nodes directly onto each page dictionary.
fn resolve_inherited_page_attrs(doc: &Document, page_id: ObjectId) -> Dictionary {
    let mut page_dict = match doc.get_object(page_id) {
        Ok(Object::Dictionary(d)) => d.clone(),
        _ => Dictionary::new(),
    };

    let inherited_keys: [&[u8]; 4] = [b"MediaBox", b"CropBox", b"Resources", b"Rotate"];
    let mut current_parent = page_dict
        .get(b"Parent")
        .ok()
        .and_then(|obj| obj.as_reference().ok());

    let mut depth = 0;
    while let Some(parent_id) = current_parent {
        if depth > 32 {
            break;
        }
        depth += 1;

        if let Ok(Object::Dictionary(parent_dict)) = doc.get_object(parent_id) {
            for key in inherited_keys {
                if !page_dict.has(key) {
                    if let Ok(val) = parent_dict.get(key) {
                        page_dict.set(key, val.clone());
                    }
                }
            }
            current_parent = parent_dict
                .get(b"Parent")
                .ok()
                .and_then(|obj| obj.as_reference().ok());
        } else {
            break;
        }
    }

    if !page_dict.has(b"MediaBox") {
        page_dict.set(
            "MediaBox",
            vec![
                0.into(),
                0.into(),
                Object::Real(A4_WIDTH_PT),
                Object::Real(A4_HEIGHT_PT),
            ],
        );
    }

    page_dict
}

fn read_rotation(dict: &Dictionary) -> i32 {
    match dict.get(b"Rotate") {
        Ok(Object::Integer(v)) => (*v as i32).rem_euclid(360),
        Ok(Object::Real(v)) => (*v as i32).rem_euclid(360),
        _ => 0,
    }
}

fn add_image_page_to_doc(
    doc: &mut Document,
    pages_id: ObjectId,
    img_path: &Path,
    rotation: i32,
    page_size: &str,
    margin_pt: f32,
    jpeg_quality: u8,
) -> AppResult<ObjectId> {
    let mut img = load_dynamic_image(img_path)?;
    match rotation.rem_euclid(360) {
        90 => img = img.rotate90(),
        180 => img = img.rotate180(),
        270 => img = img.rotate270(),
        _ => {}
    }

    let (img_w, img_h) = img.dimensions();
    let jpeg_bytes = encode_jpeg_bytes(&img, jpeg_quality)?;

    let (page_w, page_h) = match page_size {
        "a4_portrait" => (A4_WIDTH_PT, A4_HEIGHT_PT),
        "original" => (img_w.max(1) as f32, img_h.max(1) as f32),
        _ => {
            // "a4_auto": landscape A4 if image is wider than tall
            if img_w > img_h {
                (A4_HEIGHT_PT, A4_WIDTH_PT)
            } else {
                (A4_WIDTH_PT, A4_HEIGHT_PT)
            }
        }
    };

    let margin = if page_size == "original" {
        0.0
    } else {
        margin_pt.clamp(0.0, 120.0)
    };
    let avail_w = (page_w - 2.0 * margin).max(20.0);
    let avail_h = (page_h - 2.0 * margin).max(20.0);

    let scale = (avail_w / img_w.max(1) as f32).min(avail_h / img_h.max(1) as f32);
    let draw_w = img_w as f32 * scale;
    let draw_h = img_h as f32 * scale;
    let x = (page_w - draw_w) / 2.0;
    let y = (page_h - draw_h) / 2.0;

    let stream_id = doc.new_object_id();
    let img_dict = dictionary! {
        "Type" => "XObject",
        "Subtype" => "Image",
        "Width" => img_w as i32,
        "Height" => img_h as i32,
        "ColorSpace" => "DeviceRGB",
        "BitsPerComponent" => 8,
        "Filter" => "DCTDecode",
    };
    doc.objects
        .insert(stream_id, Object::Stream(Stream::new(img_dict, jpeg_bytes)));

    let content_str = format!("q {draw_w:.3} 0 0 {draw_h:.3} {x:.3} {y:.3} cm /Im1 Do Q");
    let content_id = doc.add_object(Stream::new(Dictionary::new(), content_str.into_bytes()));

    let resources_dict = dictionary! {
        "XObject" => dictionary! {
            "Im1" => stream_id,
        },
    };

    let page_dict = dictionary! {
        "Type" => "Page",
        "Parent" => pages_id,
        "MediaBox" => vec![0.into(), 0.into(), Object::Real(page_w), Object::Real(page_h)],
        "Resources" => resources_dict,
        "Contents" => content_id,
    };
    Ok(doc.add_object(Object::Dictionary(page_dict)))
}

fn build_document_from_specs(
    app: Option<&AppHandle>,
    pages: &[PageSpec],
    page_size: &str,
    margin_pt: f32,
    jpeg_quality: u8,
) -> AppResult<(Document, u64)> {
    if pages.is_empty() {
        return Err(AppError::Message("Belum ada halaman untuk diproses.".to_string()));
    }

    let mut merged_doc = Document::with_version("1.5");
    let mut max_id: u32 = 1;

    // Cache loaded & renumbered source PDFs and their resolved page dictionaries
    let mut pdf_page_cache: HashMap<(String, u32), Dictionary> = HashMap::new();
    let mut unique_sources_size: u64 = 0;
    let mut seen_paths = std::collections::HashSet::new();

    for spec in pages {
        let p = Path::new(&spec.path);
        if !p.exists() {
            return Err(AppError::FileNotFound(spec.path.clone()));
        }
        if seen_paths.insert(spec.path.clone()) {
            unique_sources_size += std::fs::metadata(p)?.len();
        }

        if spec.kind == "pdf_page" {
            let page_num = spec.page_number.unwrap_or(1);
            if !pdf_page_cache.contains_key(&(spec.path.clone(), page_num)) {
                let mut src = Document::load(p)?;
                src.renumber_objects_with(max_id);
                max_id = src.max_id + 1;

                let src_pages = src.get_pages();
                for (num, page_obj_id) in &src_pages {
                    let resolved = resolve_inherited_page_attrs(&src, *page_obj_id);
                    pdf_page_cache.insert((spec.path.clone(), *num), resolved);
                }

                for (obj_id, obj) in src.objects {
                    merged_doc.objects.insert(obj_id, obj);
                }
            }
        }
    }

    merged_doc.max_id = max_id;
    let pages_id = merged_doc.new_object_id();
    let mut kids: Vec<Object> = Vec::with_capacity(pages.len());

    let total = pages.len();
    for (idx, spec) in pages.iter().enumerate() {
        emit_progress(
            app,
            "pdf_build",
            idx + 1,
            total,
            &format!("Menyusun halaman {} dari {}...", idx + 1, total),
        );

        match spec.kind.as_str() {
            "pdf_page" => {
                let page_num = spec.page_number.unwrap_or(1);
                let mut page_dict = pdf_page_cache
                    .get(&(spec.path.clone(), page_num))
                    .cloned()
                    .ok_or_else(|| {
                        AppError::Message(format!(
                            "Halaman {} tidak ditemukan di {}",
                            page_num, spec.path
                        ))
                    })?;

                page_dict.set("Parent", pages_id);
                if spec.rotation.rem_euclid(360) != 0 {
                    let existing = read_rotation(&page_dict);
                    let updated = (existing + spec.rotation).rem_euclid(360);
                    page_dict.set("Rotate", updated);
                }

                let new_page_id = merged_doc.add_object(Object::Dictionary(page_dict));
                kids.push(Object::Reference(new_page_id));
            }
            "image" => {
                let page_id = add_image_page_to_doc(
                    &mut merged_doc,
                    pages_id,
                    Path::new(&spec.path),
                    spec.rotation,
                    page_size,
                    margin_pt,
                    jpeg_quality,
                )?;
                kids.push(Object::Reference(page_id));
            }
            other => {
                return Err(AppError::UnsupportedFormat(format!(
                    "Tipe halaman tidak dikenal: {other}"
                )));
            }
        }
    }

    let count = kids.len() as u32;
    let pages_dict = dictionary! {
        "Type" => "Pages",
        "Kids" => kids,
        "Count" => count,
    };
    merged_doc
        .objects
        .insert(pages_id, Object::Dictionary(pages_dict));

    let catalog_id = merged_doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    merged_doc.trailer.set("Root", catalog_id);

    merged_doc.prune_objects();
    merged_doc.delete_zero_length_streams();
    merged_doc.compress();

    Ok((merged_doc, unique_sources_size))
}

fn is_name_eq(obj: &Object, expected: &[u8]) -> bool {
    matches!(obj, Object::Name(name) if name.as_slice() == expected)
}

fn is_image_stream(dict: &Dictionary) -> bool {
    dict.get(b"Subtype")
        .map(|o| is_name_eq(o, b"Image"))
        .unwrap_or(false)
}

fn should_skip_image_stream(dict: &Dictionary) -> bool {
    if dict.has(b"SMask") || dict.has(b"Mask") {
        return true;
    }
    if let Ok(Object::Boolean(true)) = dict.get(b"ImageMask") {
        return true;
    }
    false
}

fn get_dict_u32(dict: &Dictionary, key: &[u8]) -> Option<u32> {
    match dict.get(key) {
        Ok(Object::Integer(v)) if *v > 0 => Some(*v as u32),
        _ => None,
    }
}

fn recompress_image_stream(stream: &mut Stream, max_dim: u32, quality: u8) -> bool {
    if !is_image_stream(&stream.dict) || should_skip_image_stream(&stream.dict) {
        return false;
    }

    let filter = stream.dict.get(b"Filter").ok().cloned();
    let old_len = stream.content.len();

    let decoded_img: Option<DynamicImage> = match filter {
        Some(ref f) if is_name_eq(f, b"DCTDecode") => {
            image::load_from_memory_with_format(&stream.content, ImageFormat::Jpeg).ok()
        }
        None => {
            try_decode_raw_pixels(&stream.dict, &stream.content)
        }
        Some(ref f) if is_name_eq(f, b"FlateDecode") => {
            if let Ok(raw) = stream.decompressed_content() {
                try_decode_raw_pixels(&stream.dict, &raw)
            } else {
                None
            }
        }
        _ => None,
    };

    let Some(mut img) = decoded_img else {
        return false;
    };

    let (w, h) = img.dimensions();
    if w < 32 || h < 32 {
        return false;
    }

    if w > max_dim || h > max_dim {
        img = img.resize(max_dim, max_dim, FilterType::Triangle);
    }

    let Ok(new_bytes) = encode_jpeg_bytes(&img, quality) else {
        return false;
    };

    if new_bytes.len() >= old_len {
        return false;
    }

    let (new_w, new_h) = img.dimensions();
    stream.dict.set("Filter", "DCTDecode");
    stream.dict.remove(b"DecodeParms");
    stream.dict.set("ColorSpace", "DeviceRGB");
    stream.dict.set("BitsPerComponent", 8);
    stream.dict.set("Width", new_w as i32);
    stream.dict.set("Height", new_h as i32);
    stream.dict.set("Length", new_bytes.len() as i64);
    stream.content = new_bytes;
    true
}

fn try_decode_raw_pixels(dict: &Dictionary, raw: &[u8]) -> Option<DynamicImage> {
    let w = get_dict_u32(dict, b"Width")?;
    let h = get_dict_u32(dict, b"Height")?;
    let bpc = get_dict_u32(dict, b"BitsPerComponent").unwrap_or(8);
    if bpc != 8 {
        return None;
    }
    let cs = dict.get(b"ColorSpace").ok()?;
    if is_name_eq(cs, b"DeviceRGB") && raw.len() == (w as usize) * (h as usize) * 3 {
        RgbImage::from_raw(w, h, raw.to_vec()).map(DynamicImage::ImageRgb8)
    } else if is_name_eq(cs, b"DeviceGray") && raw.len() == (w as usize) * (h as usize) {
        GrayImage::from_raw(w, h, raw.to_vec()).map(DynamicImage::ImageLuma8)
    } else {
        None
    }
}

fn serialize_doc(doc: &mut Document) -> AppResult<Vec<u8>> {
    let mut buf = Vec::new();
    doc.save_to(&mut buf)?;
    Ok(buf)
}

fn recompress_pdf_document(doc: &Document, max_dim: u32, quality: u8) -> AppResult<Vec<u8>> {
    let mut cloned = doc.clone();
    for obj in cloned.objects.values_mut() {
        if let Object::Stream(stream) = obj {
            recompress_image_stream(stream, max_dim, quality);
        }
    }
    cloned.delete_zero_length_streams();
    cloned.prune_objects();
    cloned.compress();
    serialize_doc(&mut cloned)
}

fn compress_doc_to_target_kb(
    app: Option<&AppHandle>,
    doc: &Document,
    target_kb: u64,
) -> AppResult<(Vec<u8>, bool)> {
    let target_bytes = (target_kb.max(20) * 1024) as usize;
    let profiles: [(u32, u8); 9] = [
        (2200, 85),
        (1800, 75),
        (1500, 65),
        (1200, 55),
        (1000, 45),
        (850, 35),
        (700, 25),
        (550, 18),
        (420, 15),
    ];

    let mut best_buf: Option<Vec<u8>> = None;
    let total = profiles.len();

    for (idx, (max_dim, quality)) in profiles.iter().enumerate() {
        emit_progress(
            app,
            "pdf_compress",
            idx + 1,
            total,
            &format!("Mengoptimalkan ukuran (tahap {}/{})...", idx + 1, total),
        );
        let candidate = recompress_pdf_document(doc, *max_dim, *quality)?;
        let len = candidate.len();
        let is_better = best_buf.as_ref().map(|b| len < b.len()).unwrap_or(true);
        if is_better {
            best_buf = Some(candidate);
        }
        if len <= target_bytes {
            return Ok((best_buf.unwrap(), true));
        }
    }

    let final_buf = best_buf.unwrap_or_default();
    let hit = final_buf.len() <= target_bytes;
    Ok((final_buf, hit))
}

pub fn build_pdf_from_pages_inner(
    app: Option<&AppHandle>,
    req: BuildPdfRequest,
) -> AppResult<PdfOperationResult> {
    let (mut doc, input_size) = build_document_from_specs(
        app,
        &req.pages,
        &req.page_size,
        req.margin_pt,
        req.jpeg_quality,
    )?;

    let page_count = doc.get_pages().len() as u32;
    let (bytes, hit_target) = if let Some(target_kb) = req.compress_target_kb {
        let (b, hit) = compress_doc_to_target_kb(app, &doc, target_kb)?;
        (b, Some(hit))
    } else {
        (serialize_doc(&mut doc)?, None)
    };

    if let Some(parent) = Path::new(&req.output_path).parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    std::fs::write(&req.output_path, &bytes)?;
    let output_size = bytes.len() as u64;

    Ok(PdfOperationResult {
        output_paths: vec![req.output_path],
        input_size,
        output_size,
        page_count,
        hit_target,
        message: format!("PDF berhasil dibuat ({page_count} halaman)."),
    })
}

pub fn split_pdf_inner(
    app: Option<&AppHandle>,
    req: SplitPdfRequest,
) -> AppResult<PdfOperationResult> {
    let in_path = Path::new(&req.input_path);
    if !in_path.exists() {
        return Err(AppError::FileNotFound(req.input_path.clone()));
    }
    let input_size = std::fs::metadata(in_path)?.len();
    let src_doc = Document::load(in_path)?;
    let total_pages = src_doc.get_pages().len() as u32;
    if total_pages == 0 {
        return Err(AppError::Message("PDF tidak memiliki halaman.".to_string()));
    }

    let stem = in_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("dokumen");

    match req.mode.as_str() {
        "extract_single" => {
            let output_path = req
                .output_path
                .ok_or_else(|| AppError::Message("Path output belum dipilih.".to_string()))?;
            let specs: Vec<PageSpec> = req
                .pages
                .iter()
                .filter(|p| **p >= 1 && **p <= total_pages)
                .map(|p| PageSpec {
                    kind: "pdf_page".to_string(),
                    path: req.input_path.clone(),
                    page_number: Some(*p),
                    rotation: 0,
                })
                .collect();

            if specs.is_empty() {
                return Err(AppError::Message("Pilih minimal 1 halaman yang valid.".to_string()));
            }

            let (mut out_doc, _) = build_document_from_specs(app, &specs, "original", 0.0, 90)?;
            let bytes = serialize_doc(&mut out_doc)?;
            std::fs::write(&output_path, &bytes)?;
            let page_count = specs.len() as u32;

            Ok(PdfOperationResult {
                output_paths: vec![output_path],
                input_size,
                output_size: bytes.len() as u64,
                page_count,
                hit_target: None,
                message: format!("{page_count} halaman berhasil diekstrak menjadi 1 PDF."),
            })
        }
        "split_individual" => {
            let out_dir = PathBuf::from(
                req.output_dir
                    .ok_or_else(|| AppError::Message("Folder output belum dipilih.".to_string()))?,
            );
            std::fs::create_dir_all(&out_dir)?;

            let target_pages: Vec<u32> = if req.pages.is_empty() {
                (1..=total_pages).collect()
            } else {
                req.pages
                    .into_iter()
                    .filter(|p| *p >= 1 && *p <= total_pages)
                    .collect()
            };

            if target_pages.is_empty() {
                return Err(AppError::Message("Tidak ada halaman valid untuk dipisah.".to_string()));
            }

            let mut output_paths = Vec::with_capacity(target_pages.len());
            let mut total_out_size = 0u64;
            let count = target_pages.len();

            for (idx, p) in target_pages.iter().enumerate() {
                emit_progress(
                    app,
                    "pdf_split",
                    idx + 1,
                    count,
                    &format!("Memisahkan halaman {p}..."),
                );
                let spec = [PageSpec {
                    kind: "pdf_page".to_string(),
                    path: req.input_path.clone(),
                    page_number: Some(*p),
                    rotation: 0,
                }];
                let (mut out_doc, _) = build_document_from_specs(None, &spec, "original", 0.0, 90)?;
                let bytes = serialize_doc(&mut out_doc)?;
                let out_file = out_dir.join(format!("{stem}_hal_{p:03}.pdf"));
                std::fs::write(&out_file, &bytes)?;
                total_out_size += bytes.len() as u64;
                output_paths.push(out_file.to_string_lossy().to_string());
            }

            Ok(PdfOperationResult {
                output_paths,
                input_size,
                output_size: total_out_size,
                page_count: count as u32,
                hit_target: None,
                message: format!("{count} file PDF terpisah berhasil dibuat."),
            })
        }
        "split_ranges" => {
            let out_dir = PathBuf::from(
                req.output_dir
                    .ok_or_else(|| AppError::Message("Folder output belum dipilih.".to_string()))?,
            );
            std::fs::create_dir_all(&out_dir)?;
            if req.ranges.is_empty() {
                return Err(AppError::Message("Rentang halaman belum diisi.".to_string()));
            }

            let mut output_paths = Vec::new();
            let mut total_out_size = 0u64;
            let mut total_exported_pages = 0u32;
            let count = req.ranges.len();

            for (idx, group) in req.ranges.iter().enumerate() {
                emit_progress(
                    app,
                    "pdf_split",
                    idx + 1,
                    count,
                    &format!("Membuat bagian {} dari {}...", idx + 1, count),
                );
                let specs: Vec<PageSpec> = group
                    .iter()
                    .filter(|p| **p >= 1 && **p <= total_pages)
                    .map(|p| PageSpec {
                        kind: "pdf_page".to_string(),
                        path: req.input_path.clone(),
                        page_number: Some(*p),
                        rotation: 0,
                    })
                    .collect();

                if specs.is_empty() {
                    continue;
                }

                let (mut out_doc, _) = build_document_from_specs(None, &specs, "original", 0.0, 90)?;
                let bytes = serialize_doc(&mut out_doc)?;
                let out_file = out_dir.join(format!("{stem}_bagian_{}.pdf", idx + 1));
                std::fs::write(&out_file, &bytes)?;
                total_out_size += bytes.len() as u64;
                total_exported_pages += specs.len() as u32;
                output_paths.push(out_file.to_string_lossy().to_string());
            }

            if output_paths.is_empty() {
                return Err(AppError::Message("Tidak ada halaman valid di rentang yang dipilih.".to_string()));
            }

            let num_files = output_paths.len();
            Ok(PdfOperationResult {
                output_paths,
                input_size,
                output_size: total_out_size,
                page_count: total_exported_pages,
                hit_target: None,
                message: format!("{num_files} file PDF berhasil dibuat."),
            })
        }
        other => Err(AppError::Message(format!("Mode split tidak dikenal: {other}"))),
    }
}

pub fn compress_pdf_inner(
    app: Option<&AppHandle>,
    req: CompressPdfRequest,
) -> AppResult<PdfOperationResult> {
    let in_path = Path::new(&req.input_path);
    if !in_path.exists() {
        return Err(AppError::FileNotFound(req.input_path.clone()));
    }

    let original_bytes = std::fs::read(in_path)?;
    let input_size = original_bytes.len() as u64;
    let doc = Document::load(in_path)?;
    let page_count = doc.get_pages().len() as u32;

    if req.mode == "target_kb" {
        let target_kb = req.target_kb.unwrap_or(500);
        let target_bytes = (target_kb.max(20) * 1024) as usize;
        if original_bytes.len() <= target_bytes {
            std::fs::write(&req.output_path, &original_bytes)?;
            return Ok(PdfOperationResult {
                output_paths: vec![req.output_path],
                input_size,
                output_size: input_size,
                page_count,
                hit_target: Some(true),
                message: "Ukuran file asli sudah di bawah target yang diminta.".to_string(),
            });
        }

        let (compressed, hit) = compress_doc_to_target_kb(app, &doc, target_kb)?;
        let final_bytes = if compressed.len() < original_bytes.len() {
            compressed
        } else {
            original_bytes
        };
        std::fs::write(&req.output_path, &final_bytes)?;
        let out_size = final_bytes.len() as u64;
        let msg = if hit {
            format!("Berhasil dikompres hingga di bawah {target_kb} KB.")
        } else {
            "Kompresi maksimal diterapkan (dokumen banyak teks/vektor sehingga batas minimum tercapai)."
                .to_string()
        };

        return Ok(PdfOperationResult {
            output_paths: vec![req.output_path],
            input_size,
            output_size: out_size,
            page_count,
            hit_target: Some(hit),
            message: msg,
        });
    }

    emit_progress(app, "pdf_compress", 1, 2, "Mengompresi stream dan gambar PDF...");
    let (max_dim, quality) = match req.preset.as_str() {
        "light" => (2200, 82),
        "strong" => (1200, 45),
        _ => (1600, 65), // "balanced"
    };

    let compressed = recompress_pdf_document(&doc, max_dim, quality)?;
    emit_progress(app, "pdf_compress", 2, 2, "Menyimpan file PDF...");

    let (final_bytes, msg) = if compressed.len() < original_bytes.len() {
        (compressed, "PDF berhasil dikompres.".to_string())
    } else {
        (
            original_bytes,
            "File sudah optimal (tidak bisa dikompres lebih kecil lagi).".to_string(),
        )
    };

    std::fs::write(&req.output_path, &final_bytes)?;
    let output_size = final_bytes.len() as u64;

    Ok(PdfOperationResult {
        output_paths: vec![req.output_path],
        input_size,
        output_size,
        page_count,
        hit_target: None,
        message: msg,
    })
}

#[tauri::command]
pub fn build_pdf_from_pages(
    app: AppHandle,
    req: BuildPdfRequest,
) -> Result<PdfOperationResult, String> {
    build_pdf_from_pages_inner(Some(&app), req).map_err(Into::into)
}

#[tauri::command]
pub fn split_pdf(app: AppHandle, req: SplitPdfRequest) -> Result<PdfOperationResult, String> {
    split_pdf_inner(Some(&app), req).map_err(Into::into)
}

#[tauri::command]
pub fn compress_pdf(app: AppHandle, req: CompressPdfRequest) -> Result<PdfOperationResult, String> {
    compress_pdf_inner(Some(&app), req).map_err(Into::into)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgba};

    fn create_sample_text_pdf(path: &Path, label: &str, pages: usize) {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let font_id = doc.add_object(dictionary! {
            "Type" => "Font",
            "Subtype" => "Type1",
            "BaseFont" => "Helvetica",
        });

        let mut kids = Vec::new();
        for i in 1..=pages {
            let content = format!("BT /F1 18 Tf 72 720 Td ({label} - Page {i}) Tj ET");
            let content_id = doc.add_object(Stream::new(Dictionary::new(), content.into_bytes()));
            let page_id = doc.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
                "Resources" => dictionary! {
                    "Font" => dictionary! { "F1" => font_id },
                },
                "Contents" => content_id,
            });
            kids.push(Object::Reference(page_id));
        }

        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => kids,
                "Count" => pages as u32,
            }),
        );
        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        doc.trailer.set("Root", catalog_id);
        doc.save(path).unwrap();
    }

    fn create_large_image_pdf(path: &Path) {
        let mut img: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::new(1600, 1600);
        for (x, y, px) in img.enumerate_pixels_mut() {
            let r = ((x * 31 + y * 17) % 256) as u8;
            let g = ((x * 13 + y * 47) % 256) as u8;
            let b = ((x * 59 + y * 23) % 256) as u8;
            *px = Rgba([r, g, b, 255]);
        }
        let temp_png = path.with_extension("png");
        img.save(&temp_png).unwrap();

        let req = BuildPdfRequest {
            pages: vec![PageSpec {
                kind: "image".to_string(),
                path: temp_png.to_string_lossy().to_string(),
                page_number: None,
                rotation: 0,
            }],
            output_path: path.to_string_lossy().to_string(),
            page_size: "a4_portrait".to_string(),
            margin_pt: 20.0,
            compress_target_kb: None,
            jpeg_quality: 95,
        };
        build_pdf_from_pages_inner(None, req).unwrap();
        let _ = std::fs::remove_file(&temp_png);
    }

    #[test]
    fn test_merge_pdf_and_image_with_rotation() {
        let dir = std::env::temp_dir().join(format!("toolsku_pdf_merge_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();

        let pdf1 = dir.join("doc1.pdf");
        let pdf2 = dir.join("doc2.pdf");
        let img1 = dir.join("photo.png");
        let out_pdf = dir.join("merged.pdf");

        create_sample_text_pdf(&pdf1, "Doc1", 2);
        create_sample_text_pdf(&pdf2, "Doc2", 1);

        let mut img: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::new(400, 300);
        for px in img.pixels_mut() {
            *px = Rgba([10, 120, 220, 255]);
        }
        img.save(&img1).unwrap();

        let req = BuildPdfRequest {
            pages: vec![
                PageSpec {
                    kind: "pdf_page".to_string(),
                    path: pdf1.to_string_lossy().to_string(),
                    page_number: Some(2),
                    rotation: 90,
                },
                PageSpec {
                    kind: "image".to_string(),
                    path: img1.to_string_lossy().to_string(),
                    page_number: None,
                    rotation: 0,
                },
                PageSpec {
                    kind: "pdf_page".to_string(),
                    path: pdf2.to_string_lossy().to_string(),
                    page_number: Some(1),
                    rotation: 0,
                },
                PageSpec {
                    kind: "pdf_page".to_string(),
                    path: pdf1.to_string_lossy().to_string(),
                    page_number: Some(2),
                    rotation: 180,
                },
            ],
            output_path: out_pdf.to_string_lossy().to_string(),
            page_size: "a4_auto".to_string(),
            margin_pt: 24.0,
            compress_target_kb: None,
            jpeg_quality: 85,
        };

        let res = build_pdf_from_pages_inner(None, req).unwrap();
        assert_eq!(res.page_count, 4);

        let loaded = Document::load(&out_pdf).unwrap();
        let pages = loaded.get_pages();
        assert_eq!(pages.len(), 4);

        // Verify page 1 and page 4 (same source page) have independent rotations!
        let p1_dict = loaded.get_dictionary(pages[&1]).unwrap();
        let p4_dict = loaded.get_dictionary(pages[&4]).unwrap();
        assert_eq!(read_rotation(p1_dict), 90);
        assert_eq!(read_rotation(p4_dict), 180);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_split_pdf_extract_and_individual() {
        let dir = std::env::temp_dir().join(format!("toolsku_pdf_split_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();

        let src_pdf = dir.join("multi.pdf");
        let extracted_pdf = dir.join("extracted.pdf");
        let split_dir = dir.join("pages");
        create_sample_text_pdf(&src_pdf, "SplitTest", 4);

        let extract_res = split_pdf_inner(
            None,
            SplitPdfRequest {
                input_path: src_pdf.to_string_lossy().to_string(),
                mode: "extract_single".to_string(),
                pages: vec![4, 2],
                ranges: vec![],
                output_path: Some(extracted_pdf.to_string_lossy().to_string()),
                output_dir: None,
            },
        )
        .unwrap();
        assert_eq!(extract_res.page_count, 2);
        assert_eq!(Document::load(&extracted_pdf).unwrap().get_pages().len(), 2);

        let ind_res = split_pdf_inner(
            None,
            SplitPdfRequest {
                input_path: src_pdf.to_string_lossy().to_string(),
                mode: "split_individual".to_string(),
                pages: vec![],
                ranges: vec![],
                output_path: None,
                output_dir: Some(split_dir.to_string_lossy().to_string()),
            },
        )
        .unwrap();
        assert_eq!(ind_res.output_paths.len(), 4);
        for p in &ind_res.output_paths {
            assert_eq!(Document::load(p).unwrap().get_pages().len(), 1);
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_compress_pdf_preset_and_target_kb() {
        let dir = std::env::temp_dir().join(format!("toolsku_pdf_comp_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();

        let src_pdf = dir.join("heavy.pdf");
        let out_preset = dir.join("compressed_strong.pdf");
        let out_target = dir.join("compressed_target.pdf");

        create_large_image_pdf(&src_pdf);
        let orig_size = std::fs::metadata(&src_pdf).unwrap().len();
        assert!(orig_size > 150_000, "Expected heavy PDF > 150KB, got {orig_size}");

        let preset_res = compress_pdf_inner(
            None,
            CompressPdfRequest {
                input_path: src_pdf.to_string_lossy().to_string(),
                output_path: out_preset.to_string_lossy().to_string(),
                mode: "preset".to_string(),
                preset: "strong".to_string(),
                target_kb: None,
            },
        )
        .unwrap();
        assert!(preset_res.output_size < orig_size);

        let target_res = compress_pdf_inner(
            None,
            CompressPdfRequest {
                input_path: src_pdf.to_string_lossy().to_string(),
                output_path: out_target.to_string_lossy().to_string(),
                mode: "target_kb".to_string(),
                preset: "balanced".to_string(),
                target_kb: Some(120),
            },
        )
        .unwrap();
        assert_eq!(target_res.hit_target, Some(true));
        assert!(target_res.output_size <= 120 * 1024);
        assert_eq!(Document::load(&out_target).unwrap().get_pages().len(), 1);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
