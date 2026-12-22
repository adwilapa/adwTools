pub mod error;
pub mod models;
pub mod tools;

use tools::{bg_remove, files, image_ops, layout_docx, ocr, pdf, pdf_to_word};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            files::inspect_files,
            files::read_file_bytes,
            files::get_image_thumbnail,
            pdf::build_pdf_from_pages,
            pdf::split_pdf,
            pdf::compress_pdf,
            image_ops::process_images,
            ocr::run_ocr,
            ocr::export_ocr_docx,
            ocr::export_ocr_txt,
            layout_docx::export_searchable_pdf,
            pdf_to_word::inspect_pdf_for_word,
            pdf_to_word::convert_pdf_to_word,
            bg_remove::check_bg_model_status,
            bg_remove::download_bg_model,
            bg_remove::preview_pas_foto,
            bg_remove::process_pas_foto,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
