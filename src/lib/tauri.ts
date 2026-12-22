import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import type {
  BatchImageResult,
  BgModelStatus,
  FileMeta,
  OcrInputItem,
  OcrPageResult,
  OcrRunResult,
  PageSpec,
  PasFotoResult,
  PdfOperationResult,
  PdfTextInspection,
  PdfToWordResult,
  SearchablePdfInput,
} from "../types/tools";

export const PDF_EXTENSIONS = ["pdf"];
export const IMAGE_EXTENSIONS = [
  "jpg",
  "jpeg",
  "png",
  "webp",
  "heic",
  "heif",
  "bmp",
  "tiff",
  "tif",
  "gif",
];

export async function inspectFiles(paths: string[]): Promise<FileMeta[]> {
  return invoke<FileMeta[]>("inspect_files", { paths });
}

export async function readFileBytes(path: string): Promise<Uint8Array> {
  const buffer = await invoke<ArrayBuffer>("read_file_bytes", { path });
  return new Uint8Array(buffer);
}

export async function getImageThumbnailUrl(
  path: string,
  maxSize = 320
): Promise<string> {
  const buffer = await invoke<ArrayBuffer>("get_image_thumbnail", {
    path,
    maxSize,
  });
  const blob = new Blob([buffer], { type: "image/jpeg" });
  return URL.createObjectURL(blob);
}

export async function buildPdfFromPages(req: {
  pages: PageSpec[];
  outputPath: string;
  pageSize: "a4_auto" | "a4_portrait" | "original";
  marginPt: number;
  compressTargetKb: number | null;
  jpegQuality: number;
}): Promise<PdfOperationResult> {
  return invoke<PdfOperationResult>("build_pdf_from_pages", { req });
}

export async function splitPdf(req: {
  inputPath: string;
  mode: "extract_single" | "split_individual" | "split_ranges";
  pages: number[];
  ranges: number[][];
  outputPath: string | null;
  outputDir: string | null;
}): Promise<PdfOperationResult> {
  return invoke<PdfOperationResult>("split_pdf", { req });
}

export async function compressPdf(req: {
  inputPath: string;
  outputPath: string;
  mode: "preset" | "target_kb";
  preset: "light" | "balanced" | "strong";
  targetKb: number | null;
}): Promise<PdfOperationResult> {
  return invoke<PdfOperationResult>("compress_pdf", { req });
}

export async function processImages(req: {
  paths: string[];
  outputDir: string;
  outputFormat: "keep" | "jpg" | "png" | "webp";
  resizeMode: "none" | "dimensions" | "percentage" | "pas_foto";
  width: number | null;
  height: number | null;
  percentage: number | null;
  keepAspect: boolean;
  quality: number;
  targetKb: number | null;
  suffix: string;
}): Promise<BatchImageResult> {
  return invoke<BatchImageResult>("process_images", { req });
}

export async function pickFiles(options: {
  multiple?: boolean;
  title?: string;
  filters?: { name: string; extensions: string[] }[];
}): Promise<string[]> {
  const selected = await open({
    multiple: options.multiple ?? true,
    directory: false,
    title: options.title,
    filters: options.filters,
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function pickDirectory(title = "Pilih Folder Output"): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: true,
    title,
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickSavePdf(defaultPath: string): Promise<string | null> {
  return save({
    title: "Simpan File PDF",
    defaultPath,
    filters: [{ name: "Dokumen PDF", extensions: ["pdf"] }],
  });
}

export async function revealFile(path: string): Promise<void> {
  await revealItemInDir(path);
}

export async function openOutputFile(path: string): Promise<void> {
  await openPath(path);
}

export async function inspectPdfForWord(path: string): Promise<PdfTextInspection> {
  return invoke<PdfTextInspection>("inspect_pdf_for_word", { path });
}

export async function convertPdfToWord(req: {
  inputPath: string;
  outputPath: string;
  engine: "auto" | "pdf2docx" | "ms_word";
}): Promise<PdfToWordResult> {
  return invoke<PdfToWordResult>("convert_pdf_to_word", { req });
}

export async function runOcr(items: OcrInputItem[]): Promise<OcrRunResult> {
  return invoke<OcrRunResult>("run_ocr", { items });
}

export async function exportOcrDocx(
  pages: OcrPageResult[],
  outputPath: string
): Promise<string> {
  return invoke<string>("export_ocr_docx", { pages, outputPath });
}

export async function exportOcrTxt(
  text: string,
  outputPath: string
): Promise<string> {
  return invoke<string>("export_ocr_txt", { text, outputPath });
}

export async function exportSearchablePdf(
  items: SearchablePdfInput[],
  outputPath: string
): Promise<PdfOperationResult> {
  return invoke<PdfOperationResult>("export_searchable_pdf", { items, outputPath });
}

export async function pickSaveDocx(defaultPath: string): Promise<string | null> {
  return save({
    title: "Simpan Dokumen Word",
    defaultPath,
    filters: [{ name: "Dokumen Word", extensions: ["docx"] }],
  });
}

export async function pickSaveTxt(defaultPath: string): Promise<string | null> {
  return save({
    title: "Simpan File Teks",
    defaultPath,
    filters: [{ name: "File Teks", extensions: ["txt"] }],
  });
}

export async function pickSaveImage(
  defaultPath: string,
  ext: "jpg" | "png"
): Promise<string | null> {
  return save({
    title: "Simpan Pas Foto",
    defaultPath,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
}

export async function checkBgModelStatus(): Promise<BgModelStatus> {
  return invoke<BgModelStatus>("check_bg_model_status");
}

export async function downloadBgModel(): Promise<BgModelStatus> {
  return invoke<BgModelStatus>("download_bg_model");
}

export async function previewPasFotoUrl(req: {
  inputPath: string;
  removeBg: boolean;
  bgColor: "transparent" | "red" | "blue" | "white" | "custom";
  customHex: string | null;
  cropPreset: "original" | "3x4" | "4x6" | "2x3" | "square";
}): Promise<string> {
  const buffer = await invoke<ArrayBuffer>("preview_pas_foto", {
    inputPath: req.inputPath,
    removeBg: req.removeBg,
    bgColor: req.bgColor,
    customHex: req.customHex,
    cropPreset: req.cropPreset,
  });
  const blob = new Blob([buffer], { type: "image/png" });
  return URL.createObjectURL(blob);
}

export async function processPasFoto(req: {
  inputPath: string;
  outputPath: string;
  removeBg: boolean;
  bgColor: "transparent" | "red" | "blue" | "white" | "custom";
  customHex: string | null;
  cropPreset: "original" | "3x4" | "4x6" | "2x3" | "square";
  outputFormat: "jpg" | "png";
  targetKb: number | null;
  quality: number;
}): Promise<PasFotoResult> {
  return invoke<PasFotoResult>("process_pas_foto", { req });
}
