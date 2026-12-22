#[cfg(target_os = "windows")]
use crate::error::{AppError, AppResult};
use crate::tools::emit_progress;
use lopdf::Document;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfToWordRequest {
    pub input_path: String,
    pub output_path: String,
    pub engine: String, // "auto" | "pdf2docx" | "ms_word"
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfToWordResult {
    pub output_path: String,
    pub input_size: u64,
    pub output_size: u64,
    pub page_count: u32,
    pub is_likely_scan: bool,
    pub engine_used: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfTextInspection {
    pub page_count: u32,
    pub has_fonts: bool,
    pub is_likely_scan: bool,
    pub ms_word_available: bool,
}

enum WorkerCommand {
    StandaloneBinary(PathBuf),
    PythonScript(PathBuf, PathBuf),
}

fn find_standalone_sidecar(app: Option<&AppHandle>) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let bin_names = ["pdf-to-docx.exe", "pdf-to-docx-x86_64-pc-windows-msvc.exe"];
    #[cfg(not(target_os = "windows"))]
    let bin_names = [
        "pdf-to-docx",
        "pdf-to-docx-aarch64-apple-darwin",
        "pdf-to-docx-x86_64-apple-darwin",
    ];

    let mut dirs = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            dirs.push(parent.to_path_buf());
        }
    }
    if let Some(handle) = app {
        if let Ok(res_dir) = handle.path().resource_dir() {
            dirs.push(res_dir.join("binaries"));
            dirs.push(res_dir);
        }
    }

    for dir in dirs {
        for name in bin_names {
            let p = dir.join(name);
            if p.exists() {
                return Some(p);
            }
        }
    }
    None
}

fn find_python_worker(app: Option<&AppHandle>) -> Option<WorkerCommand> {
    if let Some(bin) = find_standalone_sidecar(app) {
        return Some(WorkerCommand::StandaloneBinary(bin));
    }

    let mut candidate_roots: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidate_roots.push(cwd.clone());
        if let Some(parent) = cwd.parent() {
            candidate_roots.push(parent.to_path_buf());
        }
    }
    if let Some(handle) = app {
        if let Ok(res_dir) = handle.path().resource_dir() {
            candidate_roots.push(res_dir);
        }
    }

    for root in candidate_roots {
        let worker_dir = root.join("python-worker");
        let script = worker_dir.join("pdf_to_docx.py");
        if !script.exists() {
            continue;
        }

        #[cfg(target_os = "windows")]
        let venv_py = worker_dir.join(".venv").join("Scripts").join("python.exe");
        #[cfg(not(target_os = "windows"))]
        let venv_py = worker_dir.join(".venv").join("bin").join("python");

        if venv_py.exists() {
            return Some(WorkerCommand::PythonScript(venv_py, script));
        }

        // Fallback to system python3 / python
        for bin in ["python3", "python"] {
            if let Ok(out) = std::process::Command::new(bin)
                .args(["-c", "import pdf2docx, pymupdf"])
                .output()
            {
                if out.status.success() {
                    return Some(WorkerCommand::PythonScript(PathBuf::from(bin), script));
                }
            }
        }
    }

    None
}

#[cfg(target_os = "windows")]
fn is_ms_word_available() -> bool {
    let out = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "if (New-Object -ComObject Word.Application -ErrorAction SilentlyContinue) { 'YES' }",
        ])
        .output();
    matches!(out, Ok(o) if String::from_utf8_lossy(&o.stdout).contains("YES"))
}

#[cfg(not(target_os = "windows"))]
fn is_ms_word_available() -> bool {
    false
}

#[cfg(target_os = "windows")]
fn convert_via_ms_word(input_path: &Path, output_path: &Path) -> AppResult<()> {
    let in_str = input_path.to_string_lossy().replace('\'', "''");
    let out_str = output_path.to_string_lossy().replace('\'', "''");
    let script = format!(
        r#"
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {{
  $doc = $word.Documents.Open('{in_str}', $false, $true)
  $doc.SaveAs2('{out_str}', 16)
  $doc.Close($false)
}} finally {{
  $word.Quit()
}}
"#
    );

    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .output()
        .map_err(|e| AppError::Message(format!("Gagal menjalankan Microsoft Word: {e}")))?;

    if !out.status.success() || !output_path.exists() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(AppError::Message(format!(
            "Konversi via Microsoft Word gagal: {}",
            stderr.trim()
        )));
    }
    Ok(())
}

#[tauri::command]
pub fn inspect_pdf_for_word(path: String) -> Result<PdfTextInspection, String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err(format!("File tidak ditemukan: {path}"));
    }
    let doc = Document::load(p).map_err(|e| format!("Gagal membaca PDF: {e}"))?;
    let page_count = doc.get_pages().len() as u32;

    let has_fonts = doc.objects.values().any(|obj| {
        if let lopdf::Object::Dictionary(dict) = obj {
            matches!(dict.get(b"Type"), Ok(lopdf::Object::Name(n)) if n.as_slice() == b"Font")
        } else {
            false
        }
    });

    Ok(PdfTextInspection {
        page_count,
        has_fonts,
        is_likely_scan: !has_fonts && page_count > 0,
        ms_word_available: is_ms_word_available(),
    })
}

#[tauri::command]
pub fn convert_pdf_to_word(
    app: AppHandle,
    req: PdfToWordRequest,
) -> Result<PdfToWordResult, String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct WorkerOut {
        ok: bool,
        page_count: Option<u32>,
        is_likely_scan: Option<bool>,
        error: Option<String>,
    }

    let in_path = Path::new(&req.input_path);
    let out_path = Path::new(&req.output_path);
    if !in_path.exists() {
        return Err(format!("File tidak ditemukan: {}", req.input_path));
    }
    let input_size = std::fs::metadata(in_path).map(|m| m.len()).unwrap_or(0);

    #[cfg(target_os = "windows")]
    if req.engine == "ms_word" {
        emit_progress(Some(&app), "pdf_to_word", 1, 2, "Mengonversi via Microsoft Word...");
        convert_via_ms_word(in_path, out_path).map_err(|e| e.to_string())?;
        let output_size = std::fs::metadata(out_path).map(|m| m.len()).unwrap_or(0);
        let page_count = Document::load(in_path)
            .map(|d| d.get_pages().len() as u32)
            .unwrap_or(1);
        emit_progress(Some(&app), "pdf_to_word", 2, 2, "Selesai!");
        return Ok(PdfToWordResult {
            output_path: req.output_path,
            input_size,
            output_size,
            page_count,
            is_likely_scan: false,
            engine_used: "Microsoft Word".to_string(),
            message: "PDF berhasil dikonversi ke Word menggunakan Microsoft Word.".to_string(),
        });
    }

    let Some(worker_cmd) = find_python_worker(Some(&app)) else {
        return Err(
            "Worker pdf2docx belum ditemukan. Pastikan python-worker/.venv atau sidecar pdf-to-docx sudah terpasang."
                .to_string(),
        );
    };

    emit_progress(
        Some(&app),
        "pdf_to_word",
        1,
        2,
        "Mengonversi layout PDF ke Word (.docx)...",
    );

    let output = match worker_cmd {
        WorkerCommand::StandaloneBinary(bin) => std::process::Command::new(&bin)
            .arg(in_path)
            .arg(out_path)
            .output(),
        WorkerCommand::PythonScript(python_bin, script_path) => std::process::Command::new(&python_bin)
            .arg(&script_path)
            .arg(in_path)
            .arg(out_path)
            .output(),
    }
    .map_err(|e| format!("Gagal menjalankan worker PDF ke Word: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let parsed: WorkerOut = serde_json::from_str(stdout.trim()).map_err(|_| {
        let stderr = String::from_utf8_lossy(&output.stderr);
        format!(
            "Worker gagal memproses PDF: {}",
            if stderr.trim().is_empty() {
                stdout.trim()
            } else {
                stderr.trim()
            }
        )
    })?;

    if !parsed.ok {
        return Err(parsed
            .error
            .unwrap_or_else(|| "Konversi PDF ke Word gagal.".to_string()));
    }

    emit_progress(Some(&app), "pdf_to_word", 2, 2, "Menyimpan file Word...");
    let output_size = std::fs::metadata(out_path).map(|m| m.len()).unwrap_or(0);
    let page_count = parsed.page_count.unwrap_or(1);
    let is_likely_scan = parsed.is_likely_scan.unwrap_or(false);

    let msg = if is_likely_scan {
        "File Word dibuat, namun PDF terdeteksi sebagai hasil scan. Gunakan mode 'OCR → Word' agar teksnya bisa diedit.".to_string()
    } else {
        format!("PDF ({page_count} halaman) berhasil dikonversi ke Word (.docx).")
    };

    Ok(PdfToWordResult {
        output_path: req.output_path,
        input_size,
        output_size,
        page_count,
        is_likely_scan,
        engine_used: "pdf2docx (Offline)".to_string(),
        message: msg,
    })
}
