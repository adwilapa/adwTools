use crate::error::{AppError, AppResult};
use crate::models::PdfOperationResult;
use crate::tools::emit_progress;
use crate::tools::image_ops::{encode_jpeg_bytes, load_dynamic_image};
use crate::tools::ocr::{OcrPageResult, OcrTextBlock};
use image::GenericImageView;
use lopdf::{dictionary, Dictionary, Document, Object, Stream};
use serde::Deserialize;
use std::io::Write;
use std::path::Path;
use tauri::AppHandle;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

const A4_WIDTH_PT: f32 = 595.28;
const A4_BODY_TWIPS: u32 = 9026; // 11906 - 2 * 1440

#[derive(Debug, Clone)]
struct LogicalRow {
    y_min: f32,
    y_max: f32,
    cells: Vec<OcrTextBlock>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchablePdfInput {
    pub label: String,
    pub path: Option<String>,
    pub png_bytes: Option<Vec<u8>>,
    pub blocks: Vec<OcrTextBlock>,
}

fn escape_xml(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            c if c.is_control() && c != '\t' => {}
            c => out.push(c),
        }
    }
    out
}

fn group_blocks_into_rows(blocks: &[OcrTextBlock]) -> Vec<LogicalRow> {
    if blocks.is_empty() {
        return Vec::new();
    }

    let mut sorted = blocks.to_vec();
    sorted.sort_by(|a, b| a.y.partial_cmp(&b.y).unwrap_or(std::cmp::Ordering::Equal));

    let mut raw_rows: Vec<Vec<OcrTextBlock>> = Vec::new();
    for blk in sorted {
        let blk_mid = blk.y + blk.height * 0.5;
        let fits_last_row = if let Some(last_row) = raw_rows.last() {
            let row_mid = last_row
                .iter()
                .map(|b| b.y + b.height * 0.5)
                .sum::<f32>()
                / last_row.len() as f32;
            let avg_h = (last_row.iter().map(|b| b.height).sum::<f32>()
                / last_row.len() as f32)
                .max(blk.height)
                .max(0.012);

            (blk_mid - row_mid).abs() <= avg_h * 0.55
        } else {
            false
        };

        if fits_last_row {
            raw_rows.last_mut().unwrap().push(blk);
        } else {
            raw_rows.push(vec![blk]);
        }
    }

    raw_rows
        .into_iter()
        .map(|mut row| {
            row.sort_by(|a, b| a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal));

            // Merge horizontally adjacent blocks in the same row into one cell
            let mut merged_cells: Vec<OcrTextBlock> = Vec::new();
            for blk in row {
                if let Some(prev) = merged_cells.last_mut() {
                    let prev_right = prev.x + prev.width;
                    let gap = blk.x - prev_right;
                    if gap < 0.045 {
                        if !prev.text.ends_with(' ') && !blk.text.starts_with(' ') {
                            prev.text.push(' ');
                        }
                        prev.text.push_str(&blk.text);
                        let new_right = (blk.x + blk.width).max(prev_right);
                        prev.width = new_right - prev.x;
                        prev.y = prev.y.min(blk.y);
                        prev.height = prev.height.max(blk.height);
                        continue;
                    }
                }
                merged_cells.push(blk);
            }

            let y_min = merged_cells
                .iter()
                .map(|b| b.y)
                .fold(f32::INFINITY, f32::min);
            let y_max = merged_cells
                .iter()
                .map(|b| b.y + b.height)
                .fold(0.0f32, f32::max);

            LogicalRow {
                y_min,
                y_max,
                cells: merged_cells,
            }
        })
        .collect()
}

fn estimate_font_half_pts(height_norm: f32) -> u32 {
    let pt = (height_norm * 842.0 * 0.78).clamp(9.5, 24.0);
    (pt * 2.0).round() as u32
}

fn detect_alignment(blk: &OcrTextBlock) -> &'static str {
    let center = blk.x + blk.width * 0.5;
    if (center - 0.5).abs() < 0.08 && blk.width < 0.78 {
        "center"
    } else if blk.x > 0.52 && (blk.x + blk.width) > 0.80 {
        "right"
    } else {
        "left"
    }
}

fn render_paragraph_xml(blk: &OcrTextBlock, spacing_before_twips: u32) -> String {
    let sz = estimate_font_half_pts(blk.height);
    let bold = if sz >= 27 { "<w:b/>" } else { "" };
    let align = detect_alignment(blk);
    let text = escape_xml(&blk.text);

    format!(
        r#"<w:p><w:pPr><w:jc w:val="{align}"/><w:spacing w:before="{spacing_before_twips}" w:after="40"/></w:pPr><w:r><w:rPr>{bold}<w:sz w:val="{sz}"/><w:szCs w:val="{sz}"/></w:rPr><w:t xml:space="preserve">{text}</w:t></w:r></w:p>"#
    )
}

fn render_table_xml(rows: &[&LogicalRow]) -> String {
    let max_cols = rows.iter().map(|r| r.cells.len()).max().unwrap_or(1).max(1);
    let col_w = A4_BODY_TWIPS / max_cols as u32;
    let is_data_table = rows.len() >= 2;

    let borders_xml = if is_data_table {
        r#"<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/><w:left w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/><w:right w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="E0E0E0"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="E0E0E0"/></w:tblBorders>"#
    } else {
        r#"<w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders>"#
    };

    let mut grid = String::new();
    for _ in 0..max_cols {
        grid.push_str(&format!(r#"<w:gridCol w:w="{col_w}"/>"#));
    }

    let mut rows_xml = String::new();
    for row in rows {
        rows_xml.push_str("<w:tr>");
        for c_idx in 0..max_cols {
            let cell_xml = if let Some(blk) = row.cells.get(c_idx) {
                let sz = estimate_font_half_pts(blk.height).min(24);
                let text = escape_xml(&blk.text);
                let align = if c_idx == max_cols - 1 && !is_data_table && blk.x > 0.55 {
                    "right"
                } else {
                    "left"
                };
                format!(
                    r#"<w:p><w:pPr><w:jc w:val="{align}"/><w:spacing w:before="20" w:after="20"/></w:pPr><w:r><w:rPr><w:sz w:val="{sz}"/><w:szCs w:val="{sz}"/></w:rPr><w:t xml:space="preserve">{text}</w:t></w:r></w:p>"#
                )
            } else {
                "<w:p/>".to_string()
            };
            rows_xml.push_str(&format!(
                r#"<w:tc><w:tcPr><w:tcW w:w="{col_w}" w:type="dxa"/></w:tcPr>{cell_xml}</w:tc>"#
            ));
        }
        rows_xml.push_str("</w:tr>");
    }

    format!(
        r#"<w:tbl><w:tblPr><w:tblW w:w="{A4_BODY_TWIPS}" w:type="dxa"/>{borders_xml}</w:tblPr><w:tblGrid>{grid}</w:tblGrid>{rows_xml}</w:tbl><w:p><w:pPr><w:spacing w:before="40" w:after="40"/></w:pPr></w:p>"#
    )
}

pub fn build_document_xml_body(pages: &[OcrPageResult]) -> String {
    let mut body = String::new();

    for (idx, page) in pages.iter().enumerate() {
        if idx > 0 {
            body.push_str(r#"<w:p><w:r><w:br w:type="page"/></w:r></w:p>"#);
        }

        if page.blocks.is_empty() {
            for line in page.text.lines() {
                let escaped = escape_xml(line);
                body.push_str(&format!(
                    r#"<w:p><w:r><w:t xml:space="preserve">{escaped}</w:t></w:r></w:p>"#
                ));
            }
            if page.text.trim().is_empty() {
                body.push_str("<w:p/>");
            }
            continue;
        }

        let rows = group_blocks_into_rows(&page.blocks);
        let mut i = 0;
        let mut prev_y_max = 0.0f32;

        while i < rows.len() {
            if rows[i].cells.len() >= 2 {
                let mut table_rows = vec![&rows[i]];
                let mut j = i + 1;
                while j < rows.len() && rows[j].cells.len() >= 2 {
                    table_rows.push(&rows[j]);
                    j += 1;
                }
                body.push_str(&render_table_xml(&table_rows));
                prev_y_max = rows[j - 1].y_max;
                i = j;
            } else {
                let gap = (rows[i].y_min - prev_y_max).max(0.0);
                let spacing = if i == 0 {
                    0
                } else {
                    ((gap * 842.0 * 14.0) as u32).clamp(20, 320)
                };
                body.push_str(&render_paragraph_xml(&rows[i].cells[0], spacing));
                prev_y_max = rows[i].y_max;
                i += 1;
            }
        }
    }

    body
}

pub fn write_layout_pages_to_docx(pages: &[OcrPageResult], output_path: &Path) -> AppResult<()> {
    if let Some(parent) = output_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }

    let file = std::fs::File::create(output_path)?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    zip.start_file("[Content_Types].xml", options)
        .map_err(|e| AppError::Message(format!("Gagal membuat DOCX: {e}")))?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>"#,
    )?;

    zip.start_file("_rels/.rels", options)
        .map_err(|e| AppError::Message(format!("Gagal membuat DOCX: {e}")))?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"#,
    )?;

    zip.start_file("word/_rels/document.xml.rels", options)
        .map_err(|e| AppError::Message(format!("Gagal membuat DOCX: {e}")))?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>"#,
    )?;

    let body = build_document_xml_body(pages);
    let document_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    {body}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>"#
    );

    zip.start_file("word/document.xml", options)
        .map_err(|e| AppError::Message(format!("Gagal membuat DOCX: {e}")))?;
    zip.write_all(document_xml.as_bytes())?;
    zip.finish()
        .map_err(|e| AppError::Message(format!("Gagal menyimpan DOCX: {e}")))?;

    Ok(())
}

fn sanitize_pdf_string(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '(' => out.push_str("\\("),
            ')' => out.push_str("\\)"),
            '\\' => out.push_str("\\\\"),
            c if c.is_ascii() && !c.is_control() => out.push(c),
            c if c == '–' || c == '—' => out.push('-'),
            c if c == '“' || c == '”' => out.push('"'),
            c if c == '‘' || c == '’' => out.push('\''),
            _ => out.push(' '),
        }
    }
    out
}

pub fn export_searchable_pdf_inner(
    app: Option<&AppHandle>,
    items: Vec<SearchablePdfInput>,
    output_path: &str,
) -> AppResult<PdfOperationResult> {
    if items.is_empty() {
        return Err(AppError::Message(
            "Belum ada halaman untuk dijadikan Searchable PDF.".to_string(),
        ));
    }

    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
        "Encoding" => "WinAnsiEncoding",
    });

    let mut kids = Vec::with_capacity(items.len());
    let total = items.len();

    for (idx, item) in items.iter().enumerate() {
        emit_progress(
            app,
            "searchable_pdf",
            idx + 1,
            total,
            &format!("Menyusun Searchable PDF ({}/{})...", idx + 1, total),
        );

        let img = if let Some(bytes) = &item.png_bytes {
            image::load_from_memory(bytes)?
        } else if let Some(path_str) = &item.path {
            load_dynamic_image(Path::new(path_str))?
        } else {
            return Err(AppError::Message("Halaman tidak memiliki gambar.".to_string()));
        };

        let (img_w, img_h) = img.dimensions();
        let page_w = A4_WIDTH_PT;
        let page_h = page_w * (img_h.max(1) as f32 / img_w.max(1) as f32);
        let jpeg_bytes = encode_jpeg_bytes(&img, 86)?;

        let img_stream_id = doc.add_object(Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => img_w as i32,
                "Height" => img_h as i32,
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8,
                "Filter" => "DCTDecode",
            },
            jpeg_bytes,
        ));

        let mut content = format!("q {page_w:.2} 0 0 {page_h:.2} 0 0 cm /Im1 Do Q\n");
        for blk in &item.blocks {
            let safe_text = sanitize_pdf_string(&blk.text);
            if safe_text.trim().is_empty() {
                continue;
            }
            let pdf_x = blk.x * page_w;
            let pdf_y = page_h * (1.0 - blk.y - blk.height * 0.85);
            let font_pt = (blk.height * page_h * 0.85).clamp(6.0, 48.0);
            content.push_str(&format!(
                "BT /F1 {font_pt:.2} Tf 3 Tr 1 0 0 1 {pdf_x:.2} {pdf_y:.2} Tm ({safe_text}) Tj ET\n"
            ));
        }

        let content_id = doc.add_object(Stream::new(Dictionary::new(), content.into_bytes()));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), Object::Real(page_w), Object::Real(page_h)],
            "Resources" => dictionary! {
                "XObject" => dictionary! { "Im1" => img_stream_id },
                "Font" => dictionary! { "F1" => font_id },
            },
            "Contents" => content_id,
        });
        kids.push(Object::Reference(page_id));
    }

    let page_count = kids.len() as u32;
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids,
            "Count" => page_count,
        }),
    );
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);
    doc.compress();

    if let Some(parent) = Path::new(output_path).parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    doc.save(output_path)?;
    let output_size = std::fs::metadata(output_path)?.len();

    Ok(PdfOperationResult {
        output_paths: vec![output_path.to_string()],
        input_size: 0,
        output_size,
        page_count,
        hit_target: None,
        message: format!("Searchable PDF ({page_count} halaman) berhasil dibuat — teks bisa dicari & disalin."),
    })
}

#[tauri::command]
pub fn export_searchable_pdf(
    app: AppHandle,
    items: Vec<SearchablePdfInput>,
    output_path: String,
) -> Result<PdfOperationResult, String> {
    export_searchable_pdf_inner(Some(&app), items, &output_path).map_err(Into::into)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgba};

    #[test]
    fn test_layout_docx_preserves_alignment_and_tables() {
        let dir = std::env::temp_dir().join(format!("toolsku_layout_docx_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let out_docx = dir.join("layout.docx");

        let pages = vec![OcrPageResult {
            label: "Halaman 1".to_string(),
            text: "KOP SURAT\nNama\tNilai\nAndi\t95".to_string(),
            blocks: vec![
                OcrTextBlock {
                    text: "PEMERINTAH KOTA".to_string(),
                    x: 0.25,
                    y: 0.08,
                    width: 0.50,
                    height: 0.025,
                },
                OcrTextBlock {
                    text: "Nama".to_string(),
                    x: 0.10,
                    y: 0.20,
                    width: 0.15,
                    height: 0.015,
                },
                OcrTextBlock {
                    text: "Nilai".to_string(),
                    x: 0.60,
                    y: 0.20,
                    width: 0.15,
                    height: 0.015,
                },
                OcrTextBlock {
                    text: "Andi".to_string(),
                    x: 0.10,
                    y: 0.24,
                    width: 0.15,
                    height: 0.015,
                },
                OcrTextBlock {
                    text: "95".to_string(),
                    x: 0.60,
                    y: 0.24,
                    width: 0.10,
                    height: 0.015,
                },
            ],
        }];

        write_layout_pages_to_docx(&pages, &out_docx).unwrap();
        assert!(out_docx.exists());

        let file = std::fs::File::open(&out_docx).unwrap();
        let mut archive = zip::ZipArchive::new(file).unwrap();
        let mut doc_xml = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("word/document.xml").unwrap(), &mut doc_xml).unwrap();

        assert!(doc_xml.contains(r#"<w:jc w:val="center"/>"#));
        assert!(doc_xml.contains("<w:tbl>"));
        assert!(doc_xml.contains("PEMERINTAH KOTA"));
        assert!(doc_xml.contains("Andi"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_searchable_pdf_embeds_invisible_text() {
        let dir = std::env::temp_dir().join(format!("toolsku_spdf_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let img_path = dir.join("scan.png");
        let out_pdf = dir.join("searchable.pdf");

        let img: ImageBuffer<Rgba<u8>, Vec<u8>> =
            ImageBuffer::from_pixel(400, 600, Rgba([250, 250, 250, 255]));
        img.save(&img_path).unwrap();

        let res = export_searchable_pdf_inner(
            None,
            vec![SearchablePdfInput {
                label: "scan.png".to_string(),
                path: Some(img_path.to_string_lossy().to_string()),
                png_bytes: None,
                blocks: vec![OcrTextBlock {
                    text: "Laporan Keperawatan 2026".to_string(),
                    x: 0.1,
                    y: 0.15,
                    width: 0.4,
                    height: 0.02,
                }],
            }],
            out_pdf.to_str().unwrap(),
        )
        .unwrap();

        assert_eq!(res.page_count, 1);
        let loaded = Document::load(&out_pdf).unwrap();
        assert_eq!(loaded.get_pages().len(), 1);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
