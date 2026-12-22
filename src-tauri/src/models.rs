use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMeta {
    pub path: String,
    pub name: String,
    pub extension: String,
    pub size_bytes: u64,
    pub kind: String, // "pdf" | "image" | "other"
    pub page_count: Option<u32>,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub stage: String,
    pub current: usize,
    pub total: usize,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSpec {
    pub kind: String, // "pdf_page" | "image"
    pub path: String,
    pub page_number: Option<u32>,
    pub rotation: i32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildPdfRequest {
    pub pages: Vec<PageSpec>,
    pub output_path: String,
    pub page_size: String, // "a4_auto" | "a4_portrait" | "original"
    pub margin_pt: f32,
    pub compress_target_kb: Option<u64>,
    pub jpeg_quality: u8,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitPdfRequest {
    pub input_path: String,
    pub mode: String, // "extract_single" | "split_individual" | "split_ranges"
    pub pages: Vec<u32>,
    pub ranges: Vec<Vec<u32>>,
    pub output_path: Option<String>,
    pub output_dir: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressPdfRequest {
    pub input_path: String,
    pub output_path: String,
    pub mode: String,   // "preset" | "target_kb"
    pub preset: String, // "light" | "balanced" | "strong"
    pub target_kb: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfOperationResult {
    pub output_paths: Vec<String>,
    pub input_size: u64,
    pub output_size: u64,
    pub page_count: u32,
    pub hit_target: Option<bool>,
    pub message: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchImageRequest {
    pub paths: Vec<String>,
    pub output_dir: String,
    pub output_format: String, // "keep" | "jpg" | "png" | "webp"
    pub resize_mode: String,   // "none" | "dimensions" | "percentage" | "pas_foto"
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub percentage: Option<f32>,
    pub keep_aspect: bool,
    pub quality: u8,
    pub target_kb: Option<u64>,
    pub suffix: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessedImageItem {
    pub input_path: String,
    pub output_path: String,
    pub input_size: u64,
    pub output_size: u64,
    pub width: u32,
    pub height: u32,
    pub hit_target: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchImageResult {
    pub items: Vec<ProcessedImageItem>,
    pub total_input_size: u64,
    pub total_output_size: u64,
    pub message: String,
}
