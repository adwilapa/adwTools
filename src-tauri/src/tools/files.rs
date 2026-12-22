use crate::error::{AppError, AppResult};
use crate::models::FileMeta;
use crate::tools::image_ops::{encode_jpeg_bytes, is_supported_image_ext, load_dynamic_image};
use image::GenericImageView;
use lopdf::Document;
use std::path::Path;

fn inspect_single_file(path_str: &str) -> AppResult<FileMeta> {
    let path = Path::new(path_str);
    if !path.exists() {
        return Err(AppError::FileNotFound(path_str.to_string()));
    }

    let meta = std::fs::metadata(path)?;
    let size_bytes = meta.len();
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();
    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if extension == "pdf" {
        let doc = Document::load(path)?;
        let page_count = doc.get_pages().len() as u32;
        return Ok(FileMeta {
            path: path_str.to_string(),
            name,
            extension,
            size_bytes,
            kind: "pdf".to_string(),
            page_count: Some(page_count),
            width: None,
            height: None,
        });
    }

    if is_supported_image_ext(&extension) {
        let (w, h) = if extension == "heic" || extension == "heif" {
            let img = load_dynamic_image(path)?;
            img.dimensions()
        } else {
            image::image_dimensions(path).unwrap_or_else(|_| {
                load_dynamic_image(path)
                    .map(|img| img.dimensions())
                    .unwrap_or((0, 0))
            })
        };

        return Ok(FileMeta {
            path: path_str.to_string(),
            name,
            extension,
            size_bytes,
            kind: "image".to_string(),
            page_count: None,
            width: if w > 0 { Some(w) } else { None },
            height: if h > 0 { Some(h) } else { None },
        });
    }

    Ok(FileMeta {
        path: path_str.to_string(),
        name,
        extension,
        size_bytes,
        kind: "other".to_string(),
        page_count: None,
        width: None,
        height: None,
    })
}

#[tauri::command]
pub fn inspect_files(paths: Vec<String>) -> Result<Vec<FileMeta>, String> {
    let mut results = Vec::with_capacity(paths.len());
    for path in paths {
        match inspect_single_file(&path) {
            Ok(meta) => results.push(meta),
            Err(err) => return Err(err.to_string()),
        }
    }
    Ok(results)
}

#[tauri::command]
pub fn read_file_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err(format!("File tidak ditemukan: {path}"));
    }
    let bytes = std::fs::read(p).map_err(|e| format!("Gagal membaca file: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn get_image_thumbnail(path: String, max_size: u32) -> Result<tauri::ipc::Response, String> {
    let p = Path::new(&path);
    let img = load_dynamic_image(p).map_err(|e| e.to_string())?;
    let thumb = img.thumbnail(max_size.clamp(64, 1024), max_size.clamp(64, 1024));
    let bytes = encode_jpeg_bytes(&thumb, 82).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}
