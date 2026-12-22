pub mod bg_remove;
pub mod files;
pub mod image_ops;
pub mod layout_docx;
pub mod ocr;
pub mod pdf;
pub mod pdf_to_word;

use crate::models::ProgressEvent;
use tauri::{AppHandle, Emitter};

pub fn emit_progress(app: Option<&AppHandle>, stage: &str, current: usize, total: usize, detail: &str) {
    if let Some(handle) = app {
        let _ = handle.emit(
            "toolsku:progress",
            ProgressEvent {
                stage: stage.to_string(),
                current,
                total,
                detail: detail.to_string(),
            },
        );
    }
}
