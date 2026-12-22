import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, FileSpreadsheet, FileText, ScanText } from "lucide-react";
import { DropZone } from "../components/shared/DropZone";
import { ProgressOverlay } from "../components/shared/ProgressOverlay";
import { ResultCard } from "../components/shared/ResultCard";
import { useJobProgress } from "../hooks/useJobProgress";
import { formatBytes, joinPath, parentDir, stripExtension } from "../lib/format";
import { renderPdfPagePngBytes } from "../lib/pdfThumbnails";
import {
  PDF_EXTENSIONS,
  convertPdfToWord,
  exportOcrDocx,
  inspectFiles,
  inspectPdfForWord,
  pickFiles,
  pickSaveDocx,
  runOcr,
} from "../lib/tauri";
import type {
  FileMeta,
  PdfOperationResult,
  PdfTextInspection,
  PdfToWordResult,
  ToolProps,
} from "../types/tools";

type ConvertMode = "layout" | "ocr_word" | "ms_word";

export function PdfToWordTool({ initialFiles, onConsumeInitialFiles }: ToolProps) {
  const [file, setFile] = useState<FileMeta | null>(null);
  const [inspection, setInspection] = useState<PdfTextInspection | null>(null);
  const [mode, setMode] = useState<ConvertMode>("layout");
  const [busy, setBusy] = useState(false);
  const [statusLabel, setStatusLabel] = useState("Mengonversi PDF ke Word...");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PdfToWordResult | null>(null);
  const [ocrResult, setOcrResult] = useState<PdfOperationResult | null>(null);

  const progress = useJobProgress(busy);

  const loadPdf = useCallback(async (meta: FileMeta) => {
    setFile(meta);
    setError(null);
    setResult(null);
    setOcrResult(null);
    setInspection(null);

    try {
      const info = await inspectPdfForWord(meta.path);
      setInspection(info);
      setMode(info.isLikelyScan ? "ocr_word" : "layout");
    } catch {
      setMode("layout");
    }
  }, []);

  useEffect(() => {
    if (initialFiles.length > 0) {
      const pdf = initialFiles.find((f) => f.kind === "pdf");
      if (pdf) loadPdf(pdf);
      onConsumeInitialFiles();
    }
  }, [initialFiles, loadPdf, onConsumeInitialFiles]);

  const handlePickPdf = async () => {
    try {
      const paths = await pickFiles({
        multiple: false,
        title: "Pilih File PDF",
        filters: [{ name: "Dokumen PDF", extensions: PDF_EXTENSIONS }],
      });
      if (paths.length === 0) return;
      const metas = await inspectFiles(paths);
      if (metas[0]?.kind === "pdf") {
        await loadPdf(metas[0]);
      } else {
        setError("File yang dipilih bukan PDF.");
      }
    } catch (err) {
      setError(String(err));
    }
  };

  const handleConvert = async () => {
    if (!file) return;
    setError(null);
    setResult(null);
    setOcrResult(null);

    try {
      const defaultPath = joinPath(
        parentDir(file.path),
        `${stripExtension(file.name)}.docx`
      );
      const outputPath = await pickSaveDocx(defaultPath);
      if (!outputPath) return;

      setBusy(true);

      if (mode === "ocr_word") {
        const total = Math.max(file.pageCount ?? 1, 1);
        const items = [];
        for (let p = 1; p <= total; p++) {
          setStatusLabel(`Menyiapkan halaman ${p} dari ${total} untuk OCR...`);
          const pngBytes = await renderPdfPagePngBytes(file.path, p, 2.0);
          items.push({
            label: `Halaman ${p}`,
            path: null,
            pngBytes,
          });
        }
        setStatusLabel("Menjalankan OCR & menyusun dokumen Word...");
        const ocrOut = await runOcr(items);
        await exportOcrDocx(ocrOut.pages, outputPath);
        setOcrResult({
          outputPaths: [outputPath],
          inputSize: file.sizeBytes,
          outputSize: Math.max(ocrOut.charCount, 1024),
          pageCount: total,
          hitTarget: null,
          message: `OCR selesai (${ocrOut.charCount} karakter dari ${total} halaman) dan disimpan sebagai Word (.docx).`,
        });
      } else {
        setStatusLabel("Mengonversi layout PDF ke Word (.docx)...");
        const res = await convertPdfToWord({
          inputPath: file.path,
          outputPath,
          engine: mode === "ms_word" ? "ms_word" : "pdf2docx",
        });
        setResult(res);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
            PDF ke Word (.docx)
          </h1>
          <p className="text-[13.5px] text-[var(--text-secondary)] mt-1">
            Ubah laporan atau surat PDF menjadi file Word yang bisa diedit — otomatis mendeteksi PDF teks biasa maupun PDF hasil scan.
          </p>
        </div>

        {file && (
          <button
            type="button"
            onClick={handlePickPdf}
            className="px-3.5 py-2 rounded-xl text-[13px] font-medium border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            Ganti PDF
          </button>
        )}
      </header>

      {!file ? (
        <DropZone
          title="Pilih atau jatuhkan file PDF yang ingin diubah ke Word"
          subtitle="Mendukung PDF dokumen teks (mempertahankan tabel/layout) dan PDF hasil scan/foto (via OCR)."
          acceptLabel="Dokumen PDF"
          onPickFiles={handlePickPdf}
        />
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                    {file.name}
                  </div>
                  <div className="text-[12.5px] text-[var(--text-secondary)]">
                    {file.pageCount ?? "?"} halaman • {formatBytes(file.sizeBytes)}
                  </div>
                </div>
              </div>
            </div>

            {inspection?.isLikelyScan && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[12.5px] text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Terdeteksi sebagai PDF hasil scan/foto.</span>{" "}
                  Mode <strong>OCR → Word</strong> dipilih otomatis agar teksnya bisa diedit di Microsoft Word.
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode("layout")}
                className={[
                  "p-4 rounded-xl border text-left transition-all cursor-pointer",
                  mode === "layout"
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 hover:border-[var(--border-strong)]",
                ].join(" ")}
              >
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--text-primary)]">
                  <FileSpreadsheet className="w-4 h-4 text-[var(--accent)]" />
                  Mode Layout (pdf2docx)
                </div>
                <p className="text-[12px] text-[var(--text-secondary)] mt-1">
                  Terbaik untuk PDF teks asli. Mempertahankan tabel, kolom, paragraf, dan gambar.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode("ocr_word")}
                className={[
                  "p-4 rounded-xl border text-left transition-all cursor-pointer",
                  mode === "ocr_word"
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 hover:border-[var(--border-strong)]",
                ].join(" ")}
              >
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--text-primary)]">
                  <ScanText className="w-4 h-4 text-[var(--accent)]" />
                  Mode Scan (OCR → Word)
                </div>
                <p className="text-[12px] text-[var(--text-secondary)] mt-1">
                  Terbaik untuk PDF hasil scan/foto. Membaca teks dari gambar lalu menyimpannya ke Word.
                </p>
              </button>

              {inspection?.msWordAvailable && (
                <button
                  type="button"
                  onClick={() => setMode("ms_word")}
                  className={[
                    "sm:col-span-2 p-4 rounded-xl border text-left transition-all cursor-pointer",
                    mode === "ms_word"
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 hover:border-[var(--border-strong)]",
                  ].join(" ")}
                >
                  <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                    Mode Microsoft Word (Terdeteksi di Windows)
                  </div>
                  <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                    Menggunakan konverter bawaan Microsoft Word di komputer ini untuk akurasi layout tertinggi.
                  </p>
                </button>
              )}
            </div>

            <div className="pt-1 flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={handleConvert}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13.5px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer shadow-xs"
              >
                <FileText className="w-4 h-4" />
                {busy ? "Mengonversi..." : "Konversi ke Word (.docx)"}
              </button>
            </div>
          </div>

          <ProgressOverlay visible={busy} progress={progress} fallbackLabel={statusLabel} />

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[13px] text-[var(--danger)]">
              {error}
            </div>
          )}

          {result && (
            <ResultCard
              title="Konversi ke Word Berhasil"
              message={result.message}
              inputSize={result.inputSize}
              outputSize={result.outputSize}
              outputPaths={[result.outputPath]}
              extraMeta={`${result.pageCount} halaman • ${result.engineUsed}`}
            />
          )}

          {ocrResult && (
            <ResultCard
              title="OCR ke Word Berhasil"
              message={ocrResult.message}
              inputSize={0}
              outputSize={ocrResult.outputSize}
              outputPaths={ocrResult.outputPaths}
              extraMeta={`${ocrResult.pageCount} halaman • Native OCR`}
            />
          )}
        </div>
      )}
    </div>
  );
}
