use crate::error::{AppError, AppResult};
use crate::tools::emit_progress;
use crate::tools::image_ops::{
    compress_image_to_target_kb, encode_image_bytes, load_dynamic_image,
};
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, GrayImage, Rgba, RgbaImage};
use ndarray::Array4;
use ort::session::builder::GraphOptimizationLevel;
use ort::session::Session;
use ort::value::TensorRef;
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

const U2NETP_URL: &str =
    "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx";

static MODEL_CACHE: Mutex<Option<Session>> = Mutex::new(None);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BgModelStatus {
    pub downloaded: bool,
    pub model_path: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PasFotoRequest {
    pub input_path: String,
    pub output_path: String,
    pub remove_bg: bool,
    pub bg_color: String, // "transparent" | "red" | "blue" | "white" | "custom"
    pub custom_hex: Option<String>,
    pub crop_preset: String, // "original" | "3x4" | "4x6" | "2x3" | "square"
    pub output_format: String, // "jpg" | "png"
    pub target_kb: Option<u64>,
    pub quality: u8,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PasFotoResult {
    pub output_path: String,
    pub input_size: u64,
    pub output_size: u64,
    pub width: u32,
    pub height: u32,
    pub hit_target: Option<bool>,
    pub message: String,
}

fn get_model_path(app: &AppHandle) -> AppResult<PathBuf> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Message(format!("Gagal membaca app_data_dir: {e}")))?;
    Ok(data_dir.join("models").join("u2netp.onnx"))
}

fn get_or_load_model(model_path: &Path) -> AppResult<()> {
    let mut guard = MODEL_CACHE
        .lock()
        .map_err(|_| AppError::Message("Model cache lock error".to_string()))?;
    if guard.is_none() {
        let session = Session::builder()
            .map_err(|e| AppError::Message(format!("Gagal inisialisasi ONNX Runtime: {e}")))?
            .with_optimization_level(GraphOptimizationLevel::Level3)
            .map_err(|e| AppError::Message(format!("Gagal mengatur optimasi AI: {e}")))?
            .with_intra_threads(4)
            .map_err(|e| AppError::Message(format!("Gagal mengatur thread AI: {e}")))?
            .commit_from_file(model_path)
            .map_err(|e| AppError::Message(format!("Gagal memuat model AI: {e}")))?;
        *guard = Some(session);
    }
    Ok(())
}

fn run_u2netp_mask(model_path: &Path, img: &DynamicImage) -> AppResult<GrayImage> {
    get_or_load_model(model_path)?;

    let (orig_w, orig_h) = img.dimensions();
    let resized = img.resize_exact(320, 320, FilterType::Triangle).to_rgb8();

    let mean = [0.485f32, 0.456f32, 0.406f32];
    let std = [0.229f32, 0.224f32, 0.225f32];

    let input_array = Array4::from_shape_fn((1, 3, 320, 320), |(_, c, y, x)| {
        let px = resized.get_pixel(x as u32, y as u32);
        let val = px[c] as f32 / 255.0;
        (val - mean[c]) / std[c]
    });

    let input_val = TensorRef::from_array_view(&input_array)
        .map_err(|e| AppError::Message(format!("Gagal menyiapkan tensor input: {e}")))?;

    let mut guard = MODEL_CACHE
        .lock()
        .map_err(|_| AppError::Message("Model cache lock error".to_string()))?;
    let session = guard
        .as_mut()
        .ok_or_else(|| AppError::Message("Model AI belum dimuat".to_string()))?;

    let outputs = session
        .run(ort::inputs![input_val])
        .map_err(|e| AppError::Message(format!("Inferensi AI gagal: {e}")))?;

    let out_view = outputs[0]
        .try_extract_array::<f32>()
        .map_err(|e| AppError::Message(format!("Output tensor tidak valid: {e}")))?;

    let mut min_v = f32::INFINITY;
    let mut max_v = f32::NEG_INFINITY;
    for &v in out_view.iter() {
        if v < min_v {
            min_v = v;
        }
        if v > max_v {
            max_v = v;
        }
    }
    let range = (max_v - min_v).max(1e-6);

    let mut mask_320 = GrayImage::new(320, 320);
    for y in 0..320u32 {
        for x in 0..320u32 {
            let raw = out_view[[0, 0, y as usize, x as usize]];
            let norm = ((raw - min_v) / range).clamp(0.0, 1.0);
            let alpha = (norm * 255.0).round() as u8;
            mask_320.put_pixel(x, y, image::Luma([alpha]));
        }
    }

    let full_mask = DynamicImage::ImageLuma8(mask_320)
        .resize_exact(orig_w, orig_h, FilterType::Triangle)
        .to_luma8();

    Ok(full_mask)
}

fn parse_bg_rgba(bg_color: &str, custom_hex: Option<&str>) -> Option<[u8; 3]> {
    match bg_color {
        "transparent" => None,
        "red" => Some([217, 30, 24]),   // Merah standar pas foto
        "blue" => Some([0, 87, 184]),   // Biru standar pas foto
        "white" => Some([255, 255, 255]),
        "custom" => {
            let hex = custom_hex.unwrap_or("#FFFFFF").trim().trim_start_matches('#');
            if hex.len() == 6 {
                let r = u8::from_str_radix(&hex[0..2], 16).ok()?;
                let g = u8::from_str_radix(&hex[2..4], 16).ok()?;
                let b = u8::from_str_radix(&hex[4..6], 16).ok()?;
                Some([r, g, b])
            } else {
                Some([255, 255, 255])
            }
        }
        _ => Some([255, 255, 255]),
    }
}

fn apply_mask_and_background(
    img: &DynamicImage,
    mask: &GrayImage,
    bg_rgb: Option<[u8; 3]>,
) -> DynamicImage {
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    let mut out = RgbaImage::new(w, h);

    for (x, y, px) in rgba.enumerate_pixels() {
        let mask_alpha = mask.get_pixel(x, y)[0] as f32 / 255.0;
        let orig_alpha = px[3] as f32 / 255.0;
        let a = (mask_alpha * orig_alpha).clamp(0.0, 1.0);

        if let Some([br, bg, bb]) = bg_rgb {
            let inv = 1.0 - a;
            let r = (px[0] as f32 * a + br as f32 * inv).round().clamp(0.0, 255.0) as u8;
            let g = (px[1] as f32 * a + bg as f32 * inv).round().clamp(0.0, 255.0) as u8;
            let b = (px[2] as f32 * a + bb as f32 * inv).round().clamp(0.0, 255.0) as u8;
            out.put_pixel(x, y, Rgba([r, g, b, 255]));
        } else {
            let alpha_u8 = (a * 255.0).round().clamp(0.0, 255.0) as u8;
            out.put_pixel(x, y, Rgba([px[0], px[1], px[2], alpha_u8]));
        }
    }

    DynamicImage::ImageRgba8(out)
}

fn apply_pas_foto_crop(img: DynamicImage, preset: &str) -> DynamicImage {
    let (target_w, target_h) = match preset {
        "3x4" => (354u32, 472u32),
        "4x6" => (472u32, 709u32),
        "2x3" => (236u32, 354u32),
        "square" => (600u32, 600u32),
        _ => return img,
    };

    let (orig_w, orig_h) = img.dimensions();
    let target_ratio = target_w as f64 / target_h as f64;
    let orig_ratio = orig_w as f64 / orig_h.max(1) as f64;

    let cropped = if orig_ratio > target_ratio {
        let crop_w = ((orig_h as f64) * target_ratio).round().max(1.0) as u32;
        let x = (orig_w.saturating_sub(crop_w)) / 2;
        img.crop_imm(x, 0, crop_w, orig_h)
    } else {
        let crop_h = ((orig_w as f64) / target_ratio).round().max(1.0) as u32;
        // Bias slightly toward top for portrait head framing
        let y = (orig_h.saturating_sub(crop_h)) / 3;
        img.crop_imm(0, y, orig_w, crop_h)
    };

    cropped.resize_exact(target_w, target_h, FilterType::Lanczos3)
}

#[tauri::command]
pub fn check_bg_model_status(app: AppHandle) -> Result<BgModelStatus, String> {
    let model_path = get_model_path(&app).map_err(|e| e.to_string())?;
    let meta = std::fs::metadata(&model_path).ok();
    let downloaded = meta.as_ref().map(|m| m.len() > 1_000_000).unwrap_or(false);
    Ok(BgModelStatus {
        downloaded,
        model_path: model_path.to_string_lossy().to_string(),
        size_bytes: meta.map(|m| m.len()).unwrap_or(0),
    })
}

#[tauri::command]
pub fn download_bg_model(app: AppHandle) -> Result<BgModelStatus, String> {
    let model_path = get_model_path(&app).map_err(|e| e.to_string())?;
    if let Some(parent) = model_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    emit_progress(
        Some(&app),
        "bg_model",
        0,
        100,
        "Menghubungkan ke server model AI (u2netp ~4.7 MB)...",
    );

    let resp = ureq::get(U2NETP_URL)
        .call()
        .map_err(|e| format!("Gagal mengunduh model AI: {e}"))?;

    let total_bytes: usize = resp
        .header("Content-Length")
        .and_then(|s| s.parse().ok())
        .unwrap_or(4_700_000);

    let tmp_path = model_path.with_extension("onnx.tmp");
    let mut reader = resp.into_reader();
    let mut file = std::fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
    let mut buf = [0u8; 32 * 1024];
    let mut downloaded = 0usize;

    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        std::io::Write::write_all(&mut file, &buf[..n]).map_err(|e| e.to_string())?;
        downloaded += n;
        let pct = ((downloaded as f64 / total_bytes.max(1) as f64) * 100.0)
            .round()
            .min(100.0) as usize;
        emit_progress(
            Some(&app),
            "bg_model",
            pct,
            100,
            &format!(
                "Mengunduh model AI ({:.1} / {:.1} MB)...",
                downloaded as f64 / 1_048_576.0,
                total_bytes as f64 / 1_048_576.0
            ),
        );
    }

    std::fs::rename(&tmp_path, &model_path).map_err(|e| e.to_string())?;
    let size_bytes = std::fs::metadata(&model_path).map(|m| m.len()).unwrap_or(0);

    Ok(BgModelStatus {
        downloaded: true,
        model_path: model_path.to_string_lossy().to_string(),
        size_bytes,
    })
}

#[tauri::command]
pub fn preview_pas_foto(
    app: AppHandle,
    input_path: String,
    remove_bg: bool,
    bg_color: String,
    custom_hex: Option<String>,
    crop_preset: String,
) -> Result<tauri::ipc::Response, String> {
    let img = load_dynamic_image(Path::new(&input_path)).map_err(|e| e.to_string())?;
    let preview_src = img.thumbnail(800, 800);

    let processed = if remove_bg {
        let model_path = get_model_path(&app).map_err(|e| e.to_string())?;
        if !model_path.exists() {
            return Err("Model AI belum diunduh. Klik 'Unduh Model AI' terlebih dahulu.".to_string());
        }
        let mask = run_u2netp_mask(&model_path, &preview_src).map_err(|e| e.to_string())?;
        let bg_rgb = parse_bg_rgba(&bg_color, custom_hex.as_deref());
        apply_mask_and_background(&preview_src, &mask, bg_rgb)
    } else {
        preview_src
    };

    let cropped = apply_pas_foto_crop(processed, &crop_preset);
    let bytes = encode_image_bytes(&cropped, "png", 90).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn process_pas_foto(app: AppHandle, req: PasFotoRequest) -> Result<PasFotoResult, String> {
    let in_path = Path::new(&req.input_path);
    let input_size = std::fs::metadata(in_path).map(|m| m.len()).unwrap_or(0);
    emit_progress(Some(&app), "pas_foto", 1, 3, "Membuka foto...");

    let img = load_dynamic_image(in_path).map_err(|e| e.to_string())?;

    let composed = if req.remove_bg {
        let model_path = get_model_path(&app).map_err(|e| e.to_string())?;
        if !model_path.exists() {
            return Err("Model AI belum diunduh.".to_string());
        }
        emit_progress(
            Some(&app),
            "pas_foto",
            2,
            3,
            "Menghapus background dengan AI...",
        );
        let mask = run_u2netp_mask(&model_path, &img).map_err(|e| e.to_string())?;
        let bg_rgb = parse_bg_rgba(&req.bg_color, req.custom_hex.as_deref());
        apply_mask_and_background(&img, &mask, bg_rgb)
    } else {
        img
    };

    emit_progress(Some(&app), "pas_foto", 3, 3, "Memotong & menyimpan pas foto...");
    let final_img = apply_pas_foto_crop(composed, &req.crop_preset);
    let fmt = if req.bg_color == "transparent" && req.remove_bg {
        "png"
    } else if req.output_format == "png" {
        "png"
    } else {
        "jpg"
    };

    let (bytes, out_w, out_h, hit_target) = if let Some(target_kb) = req.target_kb {
        let (b, w, h, hit) =
            compress_image_to_target_kb(&final_img, fmt, target_kb).map_err(|e| e.to_string())?;
        (b, w, h, Some(hit))
    } else {
        let (w, h) = final_img.dimensions();
        let b = encode_image_bytes(&final_img, fmt, req.quality).map_err(|e| e.to_string())?;
        (b, w, h, None)
    };

    if let Some(parent) = Path::new(&req.output_path).parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    std::fs::write(&req.output_path, &bytes).map_err(|e| e.to_string())?;

    Ok(PasFotoResult {
        output_path: req.output_path,
        input_size,
        output_size: bytes.len() as u64,
        width: out_w,
        height: out_h,
        hit_target,
        message: format!("Pas foto ({out_w}×{out_h} px) berhasil disimpan."),
    })
}
