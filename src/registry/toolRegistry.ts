import {
  FileSpreadsheet,
  FileStack,
  ImageIcon,
  Images,
  Minimize2,
  ScanText,
  Scissors,
  UserSquare2,
} from "lucide-react";
import { ImageConvertTool } from "../tools/ImageConvertTool";
import { ImagesToPdfTool } from "../tools/ImagesToPdfTool";
import { OcrTool } from "../tools/OcrTool";
import { PasFotoStudioTool } from "../tools/PasFotoStudioTool";
import { PdfCompressTool } from "../tools/PdfCompressTool";
import { PdfSplitTool } from "../tools/PdfSplitTool";
import { PdfToWordTool } from "../tools/PdfToWordTool";
import { PdfWorkbenchTool } from "../tools/PdfWorkbenchTool";
import type { ToolCategory, ToolDefinition, ToolId } from "../types/tools";

export const TOOLS: ToolDefinition[] = [
  {
    id: "pdf-workbench",
    title: "Gabung & Atur PDF",
    shortTitle: "Gabung & Atur",
    description:
      "Gabungkan PDF dan foto (JPG/PNG/HEIC), geser urutan halaman, putar, hapus, lalu simpan jadi satu PDF.",
    category: "pdf",
    accepts: ["pdf", "image"],
    keywords: ["merge", "gabung", "susun", "combine", "rotate", "putar", "pdf", "heic"],
    badge: "Visual",
    icon: FileStack,
    component: PdfWorkbenchTool,
  },
  {
    id: "pdf-split",
    title: "Pisah & Ekstrak PDF",
    shortTitle: "Pisah PDF",
    description:
      "Pilih halaman tertentu untuk diekstrak ke PDF baru atau pecah setiap halaman menjadi file terpisah.",
    category: "pdf",
    accepts: ["pdf"],
    keywords: ["split", "pisah", "ekstrak", "potong", "halaman", "pdf"],
    icon: Scissors,
    component: PdfSplitTool,
  },
  {
    id: "pdf-compress",
    title: "Kompres PDF",
    shortTitle: "Kompres PDF",
    description:
      "Kecilkan ukuran PDF secara offline dengan preset kualitas atau target ukuran (≤ 500 KB, ≤ 1 MB).",
    category: "pdf",
    accepts: ["pdf"],
    keywords: ["compress", "kompres", "kecilkan", "kb", "mb", "ukuran", "pdf"],
    badge: "Target KB",
    icon: Minimize2,
    component: PdfCompressTool,
  },
  {
    id: "pdf-to-word",
    title: "PDF ke Word (.docx)",
    shortTitle: "PDF → Word",
    description:
      "Ubah laporan PDF menjadi file Word yang bisa diedit — otomatis mendeteksi PDF teks biasa maupun PDF hasil scan.",
    category: "pdf",
    accepts: ["pdf"],
    keywords: ["word", "docx", "convert", "ubah", "edit", "pdf", "scan"],
    badge: "Smart OCR",
    icon: FileSpreadsheet,
    component: PdfToWordTool,
  },
  {
    id: "ocr",
    title: "OCR (Scan ke Teks / Word)",
    shortTitle: "OCR Teks",
    description:
      "Ambil teks dari foto dokumen, screenshot, atau PDF scan secara 100% offline lalu salin atau ekspor ke Word.",
    category: "pdf",
    accepts: ["pdf", "image"],
    keywords: ["ocr", "scan", "teks", "text", "foto", "copy", "word", "docx"],
    badge: "Native OS",
    icon: ScanText,
    component: OcrTool,
  },
  {
    id: "pas-foto",
    title: "AI Studio Pas Foto",
    shortTitle: "Studio Pas Foto",
    description:
      "Hapus background otomatis dengan AI offline, ganti latar Merah/Biru, crop 3×4 atau 4×6, dan kompres siap upload.",
    category: "image",
    accepts: ["image"],
    keywords: ["pas foto", "background", "hapus", "merah", "biru", "3x4", "4x6", "ai", "pns"],
    badge: "AI Offline",
    icon: UserSquare2,
    component: PasFotoStudioTool,
  },
  {
    id: "image-convert",
    title: "Konversi & Kompres Gambar",
    shortTitle: "Olah Gambar",
    description:
      "Ubah HEIC/PNG/WebP ke JPG, atur ukuran pas foto 3×4 atau 4×6, dan kompres hingga target KB.",
    category: "image",
    accepts: ["image"],
    keywords: ["gambar", "foto", "heic", "jpg", "png", "webp", "resize", "pas foto", "kompres"],
    badge: "HEIC & Pas Foto",
    icon: ImageIcon,
    component: ImageConvertTool,
  },
  {
    id: "images-to-pdf",
    title: "Gambar ke PDF",
    shortTitle: "Gambar → PDF",
    description:
      "Ubah kumpulan foto berkas atau hasil scan (JPG/PNG/HEIC) menjadi satu dokumen PDF A4 yang rapi.",
    category: "image",
    accepts: ["image"],
    keywords: ["gambar", "foto", "pdf", "scan", "a4", "heic", "lamaran"],
    icon: Images,
    component: ImagesToPdfTool,
  },
];

export function getToolsByCategory(category: ToolCategory): ToolDefinition[] {
  return TOOLS.filter((t) => t.category === category);
}

export function getToolById(id: ToolId): ToolDefinition | undefined {
  return TOOLS.find((t) => t.id === id);
}
