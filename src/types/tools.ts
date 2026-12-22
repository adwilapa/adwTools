import type { ComponentType } from "react";

export type ToolCategory = "home" | "pdf" | "image" | "system";

export type ToolId =
  | "home"
  | "pdf-workbench"
  | "pdf-split"
  | "pdf-compress"
  | "pdf-to-word"
  | "ocr"
  | "pas-foto"
  | "image-convert"
  | "images-to-pdf"
  | "settings";

export interface FileMeta {
  path: string;
  name: string;
  extension: string;
  sizeBytes: number;
  kind: "pdf" | "image" | "other";
  pageCount: number | null;
  width: number | null;
  height: number | null;
}

export interface ProgressEvent {
  stage: string;
  current: number;
  total: number;
  detail: string;
}

export interface PageSpec {
  kind: "pdf_page" | "image";
  path: string;
  pageNumber: number | null;
  rotation: number;
}

export interface PdfOperationResult {
  outputPaths: string[];
  inputSize: number;
  outputSize: number;
  pageCount: number;
  hitTarget: boolean | null;
  message: string;
}

export interface ProcessedImageItem {
  inputPath: string;
  outputPath: string;
  inputSize: number;
  outputSize: number;
  width: number;
  height: number;
  hitTarget: boolean | null;
}

export interface BatchImageResult {
  items: ProcessedImageItem[];
  totalInputSize: number;
  totalOutputSize: number;
  message: string;
}

export interface ToolProps {
  initialFiles: FileMeta[];
  onConsumeInitialFiles: () => void;
  onNavigate: (toolId: ToolId, files?: FileMeta[]) => void;
}

export interface ToolDefinition {
  id: ToolId;
  title: string;
  shortTitle: string;
  description: string;
  category: ToolCategory;
  accepts: ("pdf" | "image")[];
  keywords: string[];
  badge?: string;
  icon: ComponentType<{ className?: string }>;
  component: ComponentType<ToolProps>;
}

export interface PdfTextInspection {
  pageCount: number;
  hasFonts: boolean;
  isLikelyScan: boolean;
  msWordAvailable: boolean;
}

export interface PdfToWordResult {
  outputPath: string;
  inputSize: number;
  outputSize: number;
  pageCount: number;
  isLikelyScan: boolean;
  engineUsed: string;
  message: string;
}

export interface OcrInputItem {
  label: string;
  path: string | null;
  pngBytes: number[] | null;
}

export interface OcrTextBlock {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrPageResult {
  label: string;
  text: string;
  blocks: OcrTextBlock[];
}

export interface OcrRunResult {
  pages: OcrPageResult[];
  combinedText: string;
  charCount: number;
  blockCount: number;
}

export interface SearchablePdfInput {
  label: string;
  path: string | null;
  pngBytes: number[] | null;
  blocks: OcrTextBlock[];
}

export interface BgModelStatus {
  downloaded: boolean;
  modelPath: string;
  sizeBytes: number;
}

export interface PasFotoResult {
  outputPath: string;
  inputSize: number;
  outputSize: number;
  width: number;
  height: number;
  hitTarget: boolean | null;
  message: string;
}

export type ThemeMode = "system" | "light" | "dark";
