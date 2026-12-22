use crate::error::{AppError, AppResult};
use crate::tools::emit_progress;
use crate::tools::image_ops::load_dynamic_image;
use crate::tools::layout_docx::write_layout_pages_to_docx;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::AppHandle;

#[cfg(target_os = "macos")]
const VISION_OCR_BYTES: &[u8] = include_bytes!(env!("TOOLSKU_VISION_OCR_BIN"));

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrInputItem {
    pub label: String,
    pub path: Option<String>,
    pub png_bytes: Option<Vec<u8>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrTextBlock {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrPageResult {
    pub label: String,
    pub text: String,
    #[serde(default)]
    pub blocks: Vec<OcrTextBlock>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrRunResult {
    pub pages: Vec<OcrPageResult>,
    pub combined_text: String,
    pub char_count: usize,
    pub block_count: usize,
}

#[cfg(target_os = "macos")]
fn ensure_vision_helper() -> AppResult<PathBuf> {
    use std::os::unix::fs::PermissionsExt;

    let helper_path = std::env::temp_dir().join("toolsku_vision_ocr_v2");
    let needs_write = match std::fs::metadata(&helper_path) {
        Ok(meta) => meta.len() != VISION_OCR_BYTES.len() as u64,
        Err(_) => true,
    };

    if needs_write {
        std::fs::write(&helper_path, VISION_OCR_BYTES)?;
        let mut perms = std::fs::metadata(&helper_path)?.permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(&helper_path, perms)?;
    }

    Ok(helper_path)
}

#[cfg(target_os = "macos")]
fn run_native_ocr_on_image(image_path: &Path) -> AppResult<(String, Vec<OcrTextBlock>)> {
    #[derive(Deserialize)]
    struct SwiftOcrOut {
        ok: bool,
        text: String,
        #[serde(default)]
        blocks: Vec<OcrTextBlock>,
        error: Option<String>,
    }

    let helper = ensure_vision_helper()?;
    let output = std::process::Command::new(&helper)
        .arg(image_path)
        .output()
        .map_err(|e| AppError::Message(format!("Gagal menjalankan Apple Vision OCR: {e}")))?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    if let Ok(parsed) = serde_json::from_str::<SwiftOcrOut>(stdout.trim()) {
        if parsed.ok {
            return Ok((parsed.text, parsed.blocks));
        }
        return Err(AppError::Message(
            parsed
                .error
                .unwrap_or_else(|| "OCR gagal memproses gambar.".to_string()),
        ));
    }

    let stderr = String::from_utf8_lossy(&output.stderr);
    Err(AppError::Message(format!(
        "Apple Vision OCR error: {}",
        stderr.trim()
    )))
}

#[cfg(target_os = "windows")]
fn run_native_ocr_on_image(image_path: &Path) -> AppResult<(String, Vec<OcrTextBlock>)> {
    #[derive(Deserialize)]
    struct WinOcrOut {
        text: String,
        #[serde(default)]
        blocks: Vec<OcrTextBlock>,
    }

    let in_str = image_path.to_string_lossy().replace('\'', "''");
    let script = format!(
        r#"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation.UniversalApiContract, ContentType=WindowsRuntime]
function Await($WinRtTask, $ResultType) {{
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }})[0]
  $netTask = $asTask.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}}
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync('{in_str}')) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$pw = [double][Math]::Max($bitmap.PixelWidth, 1)
$ph = [double][Math]::Max($bitmap.PixelHeight, 1)
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) {{ throw "Windows OCR Engine tidak tersedia di bahasa profil ini." }}
$res = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
$stream.Dispose()
$blocks = @()
foreach ($line in $res.Lines) {{
  if ($line.Words.Count -eq 0) {{ continue }}
  $minX = [double]::MaxValue; $minY = [double]::MaxValue
  $maxX = 0.0; $maxY = 0.0
  foreach ($w in $line.Words) {{
    $r = $w.BoundingRect
    if ($r.X -lt $minX) {{ $minX = $r.X }}
    if ($r.Y -lt $minY) {{ $minY = $r.Y }}
    if (($r.X + $r.Width) -gt $maxX) {{ $maxX = $r.X + $r.Width }}
    if (($r.Y + $r.Height) -gt $maxY) {{ $maxY = $r.Y + $r.Height }}
  }}
  $blocks += [PSCustomObject]@{{
    text = $line.Text
    x = [Math]::Round($minX / $pw, 4)
    y = [Math]::Round($minY / $ph, 4)
    width = [Math]::Round(($maxX - $minX) / $pw, 4)
    height = [Math]::Round(($maxY - $minY) / $ph, 4)
  }}
}}
$payload = [PSCustomObject]@{{ text = $res.Text; blocks = $blocks }}
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Write-Output ($payload | ConvertTo-Json -Depth 4 -Compress)
"#
    );

    let output = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .output()
        .map_err(|e| AppError::Message(format!("Gagal menjalankan Windows OCR: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(AppError::Message(format!(
            "Windows OCR gagal: {}",
            stderr.trim()
        )));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    if let Ok(parsed) = serde_json::from_str::<WinOcrOut>(stdout.trim()) {
        return Ok((parsed.text, parsed.blocks));
    }
    Ok((stdout.trim().to_string(), Vec::new()))
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn run_native_ocr_on_image(_image_path: &Path) -> AppResult<(String, Vec<OcrTextBlock>)> {
    Err(AppError::Message(
        "OCR native saat ini hanya didukung di macOS dan Windows.".to_string(),
    ))
}

fn ocr_single_item(item: &OcrInputItem) -> AppResult<(String, Vec<OcrTextBlock>)> {
    if let Some(bytes) = &item.png_bytes {
        let temp_path =
            std::env::temp_dir().join(format!("toolsku_ocr_{}.png", uuid::Uuid::new_v4()));
        std::fs::write(&temp_path, bytes)?;
        let res = run_native_ocr_on_image(&temp_path);
        let _ = std::fs::remove_file(&temp_path);
        return res;
    }

    let Some(path_str) = &item.path else {
        return Err(AppError::Message(
            "Item OCR tidak memiliki path atau gambar.".to_string(),
        ));
    };

    let p = Path::new(path_str);
    if !p.exists() {
        return Err(AppError::FileNotFound(path_str.clone()));
    }

    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if ext == "heic" || ext == "heif" || ext == "webp" {
        let img = load_dynamic_image(p)?;
        let temp_path =
            std::env::temp_dir().join(format!("toolsku_ocr_{}.png", uuid::Uuid::new_v4()));
        img.save(&temp_path)?;
        let res = run_native_ocr_on_image(&temp_path);
        let _ = std::fs::remove_file(&temp_path);
        return res;
    }

    run_native_ocr_on_image(p)
}

pub fn run_ocr_inner(app: Option<&AppHandle>, items: Vec<OcrInputItem>) -> AppResult<OcrRunResult> {
    if items.is_empty() {
        return Err(AppError::Message(
            "Belum ada gambar atau halaman PDF untuk di-OCR.".to_string(),
        ));
    }

    let total = items.len();
    let mut pages = Vec::with_capacity(total);
    let mut block_count = 0usize;

    for (idx, item) in items.iter().enumerate() {
        emit_progress(
            app,
            "ocr",
            idx + 1,
            total,
            &format!("Membaca teks & layout: {} ({}/{})...", item.label, idx + 1, total),
        );
        let (text, blocks) = ocr_single_item(item)?;
        block_count += blocks.len();
        pages.push(OcrPageResult {
            label: item.label.clone(),
            text,
            blocks,
        });
    }

    let combined_text = if pages.len() == 1 {
        pages[0].text.clone()
    } else {
        pages
            .iter()
            .map(|p| format!("--- {} ---\n{}", p.label, p.text))
            .collect::<Vec<_>>()
            .join("\n\n")
    };

    let char_count = combined_text.chars().count();
    Ok(OcrRunResult {
        pages,
        combined_text,
        char_count,
        block_count,
    })
}

#[tauri::command]
pub fn run_ocr(app: AppHandle, items: Vec<OcrInputItem>) -> Result<OcrRunResult, String> {
    run_ocr_inner(Some(&app), items).map_err(Into::into)
}

#[tauri::command]
pub fn export_ocr_docx(pages: Vec<OcrPageResult>, output_path: String) -> Result<String, String> {
    write_layout_pages_to_docx(&pages, Path::new(&output_path))?;
    Ok(output_path)
}

#[tauri::command]
pub fn export_ocr_txt(text: String, output_path: String) -> Result<String, String> {
    std::fs::write(&output_path, text).map_err(|e| format!("Gagal menyimpan file teks: {e}"))?;
    Ok(output_path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgba};

    #[test]
    fn test_ocr_blank_image_runs_cleanly() {
        let dir = std::env::temp_dir().join(format!("toolsku_ocr_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let img_path = dir.join("blank.png");
        let img: ImageBuffer<Rgba<u8>, Vec<u8>> =
            ImageBuffer::from_pixel(200, 100, Rgba([255, 255, 255, 255]));
        img.save(&img_path).unwrap();

        let res = run_ocr_inner(
            None,
            vec![OcrInputItem {
                label: "blank.png".to_string(),
                path: Some(img_path.to_string_lossy().to_string()),
                png_bytes: None,
            }],
        );
        assert!(res.is_ok(), "OCR failed: {:?}", res.err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
