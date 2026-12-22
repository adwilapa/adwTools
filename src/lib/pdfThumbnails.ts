import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { readFileBytes } from "./tauri";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const docPromiseCache = new Map<string, Promise<pdfjsLib.PDFDocumentProxy>>();
const pageThumbCache = new Map<string, Promise<string>>();

async function getPdfDocument(path: string): Promise<pdfjsLib.PDFDocumentProxy> {
  let cached = docPromiseCache.get(path);
  if (!cached) {
    cached = (async () => {
      const bytes = await readFileBytes(path);
      const loadingTask = pdfjsLib.getDocument({ data: bytes });
      return loadingTask.promise;
    })();
    docPromiseCache.set(path, cached);
  }
  return cached;
}

export async function renderPdfPageThumbnail(
  path: string,
  pageNumber: number,
  targetWidth = 220
): Promise<string> {
  const key = `${path}::${pageNumber}::${targetWidth}`;
  let cached = pageThumbCache.get(key);
  if (cached) return cached;

  cached = (async () => {
    const doc = await getPdfDocument(path);
    const page = await doc.getPage(pageNumber);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = targetWidth / Math.max(baseViewport.width, 1);
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context tidak tersedia");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;

    return canvas.toDataURL("image/jpeg", 0.84);
  })();

  pageThumbCache.set(key, cached);
  return cached;
}

export async function renderPdfPagePngBytes(
  path: string,
  pageNumber: number,
  scale = 2.0
): Promise<number[]> {
  const doc = await getPdfDocument(path);
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context tidak tersedia");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    viewport,
    canvas,
  }).promise;

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Gagal encode PNG halaman PDF"))),
      "image/png"
    );
  });
  const buf = await blob.arrayBuffer();
  return Array.from(new Uint8Array(buf));
}

export function clearPdfCacheForPath(path: string): void {
  docPromiseCache.delete(path);
  for (const key of pageThumbCache.keys()) {
    if (key.startsWith(`${path}::`)) {
      pageThumbCache.delete(key);
    }
  }
}
