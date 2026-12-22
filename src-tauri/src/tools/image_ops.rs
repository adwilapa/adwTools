use crate::error::{AppError, AppResult};
use crate::models::{BatchImageRequest, BatchImageResult, ProcessedImageItem};
use crate::tools::emit_progress;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat, Rgb, RgbImage};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

pub fn is_supported_image_ext(ext: &str) -> bool {
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "jpg" | "jpeg" | "png" | "webp" | "heic" | "heif" | "bmp" | "tiff" | "tif" | "gif"
    )
}

pub fn load_dynamic_image(path: &Path) -> AppResult<DynamicImage> {
    if !path.exists() {
        return Err(AppError::FileNotFound(path.display().to_string()));
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if ext == "heic" || ext == "heif" {
        return load_heic_image(path);
    }

    Ok(image::open(path)?)
}

#[cfg(target_os = "macos")]
fn load_heic_image(path: &Path) -> AppResult<DynamicImage> {
    let temp_name = format!("toolsku_heic_{}.png", uuid::Uuid::new_v4());
    let temp_path = std::env::temp_dir().join(temp_name);

    let output = std::process::Command::new("/usr/bin/sips")
        .args(["-s", "format", "png"])
        .arg(path)
        .arg("--out")
        .arg(&temp_path)
        .output()
        .map_err(|e| AppError::Message(format!("Gagal menjalankan sips untuk HEIC: {e}")))?;

    if !output.status.success() || !temp_path.exists() {
        let _ = std::fs::remove_file(&temp_path);
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(AppError::Message(format!(
            "Gagal mengonversi gambar HEIC di macOS: {}",
            stderr.trim()
        )));
    }

    let img_res = image::open(&temp_path);
    let _ = std::fs::remove_file(&temp_path);
    Ok(img_res?)
}

#[cfg(target_os = "windows")]
fn load_heic_image(path: &Path) -> AppResult<DynamicImage> {
    let temp_name = format!("toolsku_heic_{}.png", uuid::Uuid::new_v4());
    let temp_path = std::env::temp_dir().join(temp_name);
    let in_str = path.to_string_lossy().replace('\'', "''");
    let out_str = temp_path.to_string_lossy().replace('\'', "''");

    let script = format!(
        r#"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapEncoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
function Await($WinRtTask, $ResultType) {{
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }})[0]
  $netTask = $asTask.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}}
function AwaitAction($WinRtTask) {{
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' }})[0]
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
}}
$inFile = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync('{in_str}')) ([Windows.Storage.StorageFile])
$inStream = Await ($inFile.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($inStream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$swBmp = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$outDir = Split-Path -Parent '{out_str}'
$outName = Split-Path -Leaf '{out_str}'
$folder = Await ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync($outDir)) ([Windows.Storage.StorageFolder])
$outFile = Await ($folder.CreateFileAsync($outName, [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
$outStream = Await ($outFile.OpenAsync([Windows.Storage.FileAccessMode]::ReadWrite)) ([Windows.Storage.Streams.IRandomAccessStream])
$encoder = Await ([Windows.Graphics.Imaging.BitmapEncoder]::CreateAsync([Windows.Graphics.Imaging.BitmapEncoder]::PngEncoderId, $outStream)) ([Windows.Graphics.Imaging.BitmapEncoder])
$encoder.SetSoftwareBitmap($swBmp)
AwaitAction ($encoder.FlushAsync())
$outStream.Dispose()
$inStream.Dispose()
"#
    );

    let output = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .output()
        .map_err(|e| AppError::Message(format!("Gagal menjalankan decoder HEIC Windows: {e}")))?;

    if !output.status.success() || !temp_path.exists() {
        let _ = std::fs::remove_file(&temp_path);
        return Err(AppError::Message(
            "Gagal membaca file HEIC di Windows. Pastikan HEIF Image Extensions terpasang di Windows Store."
                .to_string(),
        ));
    }

    let img_res = image::open(&temp_path);
    let _ = std::fs::remove_file(&temp_path);
    Ok(img_res?)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn load_heic_image(_path: &Path) -> AppResult<DynamicImage> {
    Err(AppError::UnsupportedFormat(
        "Format HEIC/HEIF saat ini hanya didukung di macOS dan Windows.".to_string(),
    ))
}

/// Composites images with transparency onto a pure white background for JPEG/PDF output.
pub fn flatten_to_rgb(img: &DynamicImage) -> RgbImage {
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    let mut rgb = RgbImage::new(w, h);
    for (x, y, px) in rgba.enumerate_pixels() {
        let alpha = px[3] as f32 / 255.0;
        let inv = 1.0 - alpha;
        let r = (px[0] as f32 * alpha + 255.0 * inv).round().clamp(0.0, 255.0) as u8;
        let g = (px[1] as f32 * alpha + 255.0 * inv).round().clamp(0.0, 255.0) as u8;
        let b = (px[2] as f32 * alpha + 255.0 * inv).round().clamp(0.0, 255.0) as u8;
        rgb.put_pixel(x, y, Rgb([r, g, b]));
    }
    rgb
}

pub fn encode_jpeg_bytes(img: &DynamicImage, quality: u8) -> AppResult<Vec<u8>> {
    let rgb = flatten_to_rgb(img);
    let mut buf = Vec::new();
    let q = quality.clamp(5, 100);
    let mut encoder = JpegEncoder::new_with_quality(&mut buf, q);
    encoder.encode_image(&DynamicImage::ImageRgb8(rgb))?;
    Ok(buf)
}

pub fn encode_image_bytes(img: &DynamicImage, format: &str, quality: u8) -> AppResult<Vec<u8>> {
    match format {
        "jpg" | "jpeg" => encode_jpeg_bytes(img, quality),
        "png" => {
            let mut buf = Vec::new();
            img.write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)?;
            Ok(buf)
        }
        "webp" => {
            let mut buf = Vec::new();
            img.write_to(&mut Cursor::new(&mut buf), ImageFormat::WebP)?;
            Ok(buf)
        }
        other => Err(AppError::UnsupportedFormat(other.to_string())),
    }
}

pub fn compress_image_to_target_kb(
    img: &DynamicImage,
    format: &str,
    target_kb: u64,
) -> AppResult<(Vec<u8>, u32, u32, bool)> {
    let target_bytes = (target_kb.max(10) * 1024) as usize;
    let mut current_img = img.clone();

    if format == "jpg" || format == "jpeg" {
        for scale_step in 0..8 {
            let (w, h) = current_img.dimensions();

            // Binary search JPEG quality from 92 down to 15
            let mut low: u8 = 15;
            let mut high: u8 = 92;
            // Quick check at lowest quality first to see if scaling is needed
            let min_bytes = encode_jpeg_bytes(&current_img, low)?;
            if min_bytes.len() <= target_bytes {
                let mut best_fit = min_bytes;
                low += 1;
                while low <= high {
                    let mid = low + (high - low) / 2;
                    let candidate = encode_jpeg_bytes(&current_img, mid)?;
                    if candidate.len() <= target_bytes {
                        best_fit = candidate;
                        if mid == 100 {
                            break;
                        }
                        low = mid + 1;
                    } else {
                        if mid == 0 {
                            break;
                        }
                        high = mid - 1;
                    }
                }
                return Ok((best_fit, w, h, true));
            }

            if scale_step == 7 || w <= 160 || h <= 160 {
                let fallback = encode_jpeg_bytes(&current_img, 15)?;
                let hit = fallback.len() <= target_bytes;
                return Ok((fallback, w, h, hit));
            }

            let new_w = ((w as f32) * 0.82).round().max(160.0) as u32;
            let new_h = ((h as f32) * 0.82).round().max(160.0) as u32;
            current_img = current_img.resize(new_w, new_h, FilterType::Lanczos3);
        }
    } else {
        // PNG / WebP lossless: scale down step-by-step if exceeding target
        for scale_step in 0..10 {
            let (w, h) = current_img.dimensions();
            let bytes = encode_image_bytes(&current_img, format, 85)?;
            if bytes.len() <= target_bytes {
                return Ok((bytes, w, h, true));
            }
            if scale_step == 9 || w <= 120 || h <= 120 {
                return Ok((bytes, w, h, false));
            }
            let new_w = ((w as f32) * 0.82).round().max(120.0) as u32;
            let new_h = ((h as f32) * 0.82).round().max(120.0) as u32;
            current_img = current_img.resize(new_w, new_h, FilterType::Lanczos3);
        }
    }

    let (w, h) = current_img.dimensions();
    let bytes = encode_image_bytes(&current_img, format, 80)?;
    let hit = bytes.len() <= target_bytes;
    Ok((bytes, w, h, hit))
}

fn apply_resize(img: DynamicImage, req: &BatchImageRequest) -> DynamicImage {
    let (orig_w, orig_h) = img.dimensions();
    match req.resize_mode.as_str() {
        "dimensions" => match (req.width, req.height) {
            (Some(w), Some(h)) if w > 0 && h > 0 => {
                if req.keep_aspect {
                    img.resize(w, h, FilterType::Lanczos3)
                } else {
                    img.resize_exact(w, h, FilterType::Lanczos3)
                }
            }
            (Some(w), None) if w > 0 => {
                let h = ((orig_h as f64) * (w as f64 / orig_w.max(1) as f64))
                    .round()
                    .max(1.0) as u32;
                img.resize_exact(w, h, FilterType::Lanczos3)
            }
            (None, Some(h)) if h > 0 => {
                let w = ((orig_w as f64) * (h as f64 / orig_h.max(1) as f64))
                    .round()
                    .max(1.0) as u32;
                img.resize_exact(w, h, FilterType::Lanczos3)
            }
            _ => img,
        },
        "percentage" => {
            let pct = req.percentage.unwrap_or(100.0).clamp(5.0, 400.0) / 100.0;
            let new_w = ((orig_w as f32) * pct).round().max(1.0) as u32;
            let new_h = ((orig_h as f32) * pct).round().max(1.0) as u32;
            img.resize_exact(new_w, new_h, FilterType::Lanczos3)
        }
        "pas_foto" => {
            let target_w = req.width.unwrap_or(354).max(50);
            let target_h = req.height.unwrap_or(472).max(50);
            // Center-crop to exact target ratio, then resize cleanly
            let target_ratio = target_w as f64 / target_h as f64;
            let orig_ratio = orig_w as f64 / orig_h.max(1) as f64;
            let cropped = if orig_ratio > target_ratio {
                let crop_w = ((orig_h as f64) * target_ratio).round().max(1.0) as u32;
                let x = (orig_w.saturating_sub(crop_w)) / 2;
                img.crop_imm(x, 0, crop_w, orig_h)
            } else {
                let crop_h = ((orig_w as f64) / target_ratio).round().max(1.0) as u32;
                let y = (orig_h.saturating_sub(crop_h)) / 2;
                img.crop_imm(0, y, orig_w, crop_h)
            };
            cropped.resize_exact(target_w, target_h, FilterType::Lanczos3)
        }
        _ => img,
    }
}

fn resolve_target_format(input_ext: &str, requested: &str) -> String {
    let req_lower = requested.to_ascii_lowercase();
    if req_lower == "keep" {
        match input_ext.to_ascii_lowercase().as_str() {
            "jpg" | "jpeg" | "heic" | "heif" => "jpg".to_string(),
            "png" => "png".to_string(),
            "webp" => "webp".to_string(),
            _ => "jpg".to_string(),
        }
    } else if req_lower == "jpeg" {
        "jpg".to_string()
    } else {
        req_lower
    }
}

fn make_unique_output_path(output_dir: &Path, input_path: &Path, suffix: &str, ext: &str) -> PathBuf {
    let stem = input_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("gambar");
    let clean_suffix = if suffix.is_empty() { "" } else { suffix };
    let mut candidate = output_dir.join(format!("{stem}{clean_suffix}.{ext}"));

    if candidate == input_path {
        candidate = output_dir.join(format!("{stem}_toolsku.{ext}"));
    }

    let mut counter = 1u32;
    while candidate.exists() && candidate == input_path {
        candidate = output_dir.join(format!("{stem}{clean_suffix}_{counter}.{ext}"));
        counter += 1;
    }
    candidate
}

pub fn process_images_inner(
    app: Option<&AppHandle>,
    req: BatchImageRequest,
) -> AppResult<BatchImageResult> {
    if req.paths.is_empty() {
        return Err(AppError::Message("Belum ada file gambar yang dipilih.".to_string()));
    }

    let output_dir = PathBuf::from(&req.output_dir);
    std::fs::create_dir_all(&output_dir)?;

    let total = req.paths.len();
    let mut items = Vec::with_capacity(total);
    let mut total_in = 0u64;
    let mut total_out = 0u64;

    for (idx, path_str) in req.paths.iter().enumerate() {
        let input_path = PathBuf::from(path_str);
        let file_name = input_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("gambar");
        emit_progress(app, "image", idx + 1, total, &format!("Memproses {file_name}..."));

        let input_size = std::fs::metadata(&input_path)?.len();
        let input_ext = input_path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("jpg");
        let target_fmt = resolve_target_format(input_ext, &req.output_format);

        let img = load_dynamic_image(&input_path)?;
        let resized = apply_resize(img, &req);

        let (bytes, out_w, out_h, hit_target) = if let Some(target_kb) = req.target_kb {
            let (b, w, h, hit) = compress_image_to_target_kb(&resized, &target_fmt, target_kb)?;
            (b, w, h, Some(hit))
        } else {
            let (w, h) = resized.dimensions();
            let b = encode_image_bytes(&resized, &target_fmt, req.quality)?;
            (b, w, h, None)
        };

        let out_path = make_unique_output_path(&output_dir, &input_path, &req.suffix, &target_fmt);
        std::fs::write(&out_path, &bytes)?;
        let output_size = bytes.len() as u64;

        total_in += input_size;
        total_out += output_size;
        items.push(ProcessedImageItem {
            input_path: path_str.clone(),
            output_path: out_path.to_string_lossy().to_string(),
            input_size,
            output_size,
            width: out_w,
            height: out_h,
            hit_target,
        });
    }

    Ok(BatchImageResult {
        items,
        total_input_size: total_in,
        total_output_size: total_out,
        message: format!("{total} gambar berhasil diproses."),
    })
}

#[tauri::command]
pub fn process_images(app: AppHandle, req: BatchImageRequest) -> Result<BatchImageResult, String> {
    process_images_inner(Some(&app), req).map_err(Into::into)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgba};

    fn create_noisy_png(path: &Path, width: u32, height: u32) {
        let mut img: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::new(width, height);
        for (x, y, px) in img.enumerate_pixels_mut() {
            let r = ((x * 37 + y * 13) % 256) as u8;
            let g = ((x * 17 + y * 53) % 256) as u8;
            let b = ((x * 29 + y * 71) % 256) as u8;
            *px = Rgba([r, g, b, 255]);
        }
        img.save(path).unwrap();
    }

    #[test]
    fn test_process_images_convert_resize_and_target_kb() {
        let dir = std::env::temp_dir().join(format!("toolsku_img_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let src_png = dir.join("sample.png");
        let out_dir = dir.join("out");

        create_noisy_png(&src_png, 900, 1200);

        // 1. Convert PNG -> JPG with Pas Foto 3x4 (354x472) and target <= 45 KB
        let req = BatchImageRequest {
            paths: vec![src_png.to_string_lossy().to_string()],
            output_dir: out_dir.to_string_lossy().to_string(),
            output_format: "jpg".to_string(),
            resize_mode: "pas_foto".to_string(),
            width: Some(354),
            height: Some(472),
            percentage: None,
            keep_aspect: false,
            quality: 85,
            target_kb: Some(45),
            suffix: "_3x4".to_string(),
        };

        let res = process_images_inner(None, req).unwrap();
        assert_eq!(res.items.len(), 1);
        let item = &res.items[0];
        assert!(Path::new(&item.output_path).exists());
        assert_eq!(item.hit_target, Some(true));
        assert!(item.output_size <= 45 * 1024);
        assert!(item.width <= 354 && item.height <= 472);

        let decoded = image::open(&item.output_path).unwrap();
        assert_eq!(decoded.dimensions(), (item.width, item.height));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
