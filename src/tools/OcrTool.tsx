import { useCallback, useEffect, useState } from "react";
import { Check, Copy, FileDown, FileText, Plus, ScanText, Trash2 } from "lucide-react";
import { DropZone } from "../components/shared/DropZone";
import { PageThumbnail } from "../components/shared/PageThumbnail";
import { ProgressOverlay } from "../components/shared/ProgressOverlay";
import { useJobProgress } from "../hooks/useJobProgress";
import { formatBytes, joinPath, parentDir, stripExtension } from "../lib/format";
import { renderPdfPagePngBytes } from "../lib/pdfThumbnails";
import {
  IMAGE_EXTENSIONS,
  PDF_EXTENSIONS,
  exportOcrDocx,
  exportOcrTxt,
  exportSearchablePdf,
  inspectFiles,
  pickFiles,
  pickSaveDocx,
  pickSavePdf,
  pickSaveTxt,
  runOcr,
} from "../lib/tauri";
import type {
  FileMeta,
  OcrInputItem,
  OcrRunResult,
  SearchablePdfInput,
  ToolProps,
} from "../types/tools";

export function OcrTool({ initialFiles, onConsumeInitialFiles }: ToolProps) {
  const [files, setFiles] = useState<FileMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [statusLabel, setStatusLabel] = useState("Menjalankan OCR...");
  const [error, setError] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<OcrRunResult | null>(null);
  const [renderedItems, setRenderedItems] = useState<OcrInputItem[]>([]);
  const [editedText, setEditedText] = useState("");
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const progress = useJobProgress(busy);

  const addFiles = useCallback((metas: FileMeta[]) => {
    const valid = metas.filter((m) => m.kind === "pdf" || m.kind === "image");
    if (valid.length === 0) {
      setError("Pilih file gambar (JPG/PNG/WebP/HEIC) atau PDF.");
      return;
    }
    setError(null);
    setOcrResult(null);
    setSavedNotice(null);
    setFiles((prev) => {
      const existing = new Set(prev.map((f) => f.path));
      return [...prev, ...valid.filter((v) => !existing.has(v.path))];
    });
  }, []);

  useEffect(() => {
    if (initialFiles.length > 0) {
      addFiles(initialFiles);
      onConsumeInitialFiles();
    }
  }, [initialFiles, addFiles, onConsumeInitialFiles]);

  const handlePickFiles = async () => {
    try {
      const paths = await pickFiles({
        multiple: true,
        title: "Pilih Gambar atau PDF untuk OCR",
        filters: [
          {
            name: "Gambar & PDF",
            extensions: [...IMAGE_EXTENSIONS, ...PDF_EXTENSIONS],
          },
        ],
      });
      if (paths.length === 0) return;
      const metas = await inspectFiles(paths);
      addFiles(metas);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleRunOcr = async () => {
    if (files.length === 0) return;
    setError(null);
    setSavedNotice(null);
    setBusy(true);

    try {
      const items: OcrInputItem[] = [];

      for (const f of files) {
        if (f.kind === "image") {
          items.push({
            label: f.name,
            path: f.path,
            pngBytes: null,
          });
        } else if (f.kind === "pdf") {
          const total = Math.max(f.pageCount ?? 1, 1);
          for (let p = 1; p <= total; p++) {
            setStatusLabel(`Merender ${f.name} halaman ${p}/${total}...`);
            const pngBytes = await renderPdfPagePngBytes(f.path, p, 2.0);
            items.push({
              label: `${f.name} — Hal ${p}`,
              path: null,
              pngBytes,
            });
          }
        }
      }

      setStatusLabel("Membaca teks & posisi layout dengan OCR Native...");
      const res = await runOcr(items);
      setRenderedItems(items);
      setOcrResult(res);
      setEditedText(res.combinedText);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!editedText) return;
    await navigator.clipboard.writeText(editedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleExportTxt = async () => {
    if (!files[0] || !editedText) return;
    const defaultPath = joinPath(
      parentDir(files[0].path),
      `${stripExtension(files[0].name)}_ocr.txt`
    );
    const out = await pickSaveTxt(defaultPath);
    if (!out) return;
    await exportOcrTxt(editedText, out);
    setSavedNotice(`Teks disimpan ke ${out}`);
  };

  const handleExportDocx = async () => {
    if (!files[0] || !ocrResult) return;
    const defaultPath = joinPath(
      parentDir(files[0].path),
      `${stripExtension(files[0].name)}_ocr.docx`
    );
    const out = await pickSaveDocx(defaultPath);
    if (!out) return;
    const pages =
      ocrResult.pages.length === 1 && editedText !== ocrResult.combinedText
        ? [{ ...ocrResult.pages[0], text: editedText, blocks: [] }]
        : ocrResult.pages;
    await exportOcrDocx(pages, out);
    setSavedNotice(`Dokumen Word (layout terjaga) disimpan ke ${out}`);
  };

  const handleExportSearchablePdf = async () => {
    if (!files[0] || !ocrResult || renderedItems.length === 0) return;
    const defaultPath = joinPath(
      parentDir(files[0].path),
      `${stripExtension(files[0].name)}_searchable.pdf`
    );
    const out = await pickSavePdf(defaultPath);
    if (!out) return;

    setBusy(true);
    setStatusLabel("Menyematkan layer teks ke Searchable PDF...");
    try {
      const payload: SearchablePdfInput[] = renderedItems.map((item, idx) => ({
        label: item.label,
        path: item.path,
        pngBytes: item.pngBytes,
        blocks: ocrResult.pages[idx]?.blocks ?? [],
      }));
      const res = await exportSearchablePdf(payload, out);
      setSavedNotice(res.message);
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
            OCR — Ambil Teks dari Gambar &amp; Scan
          </h1>
          <p className="text-[13.5px] text-[var(--text-secondary)] mt-1">
            Ekstrak teks dari foto dokumen, screenshot, atau PDF hasil scan secara 100% offline lalu salin atau ekspor ke Word (.docx).
          </p>
        </div>

        {files.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePickFiles}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-medium border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[var(--accent)]" />
              Tambah File
            </button>
            <button
              type="button"
              onClick={() => {
                setFiles([]);
                setOcrResult(null);
                setEditedText("");
                setSavedNotice(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-medium text-[var(--danger)] hover:bg-red-500/10 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              Kosongkan
            </button>
          </div>
        )}
      </header>

      {files.length === 0 ? (
        <DropZone
          title="Pilih atau jatuhkan gambar atau PDF scan ke sini"
          subtitle="Menggunakan OCR native bawaan OS (Apple Vision di Mac / Windows OCR) — cepat, akurat, dan tanpa download model tambahan."
          acceptLabel="JPG, PNG, WebP, HEIC, PDF"
          onPickFiles={handlePickFiles}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: File list & Run button */}
          <div className="lg:col-span-4 space-y-3">
            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {files.map((f) => (
                <div
                  key={f.path}
                  className="flex items-center gap-3 p-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
                >
                  {f.kind === "image" ? (
                    <PageThumbnail kind="image" path={f.path} className="w-12 h-12 shrink-0" />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                      {f.name}
                    </div>
                    <div className="text-[11.5px] text-[var(--text-tertiary)]">
                      {formatBytes(f.sizeBytes)}
                      {f.pageCount ? ` • ${f.pageCount} hal` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((x) => x.path !== f.path))}
                    className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--danger)] hover:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleRunOcr}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[13.5px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer shadow-xs"
            >
              <ScanText className="w-4 h-4" />
              {busy ? "Membaca Teks..." : "Mulai Ekstrak Teks (OCR)"}
            </button>

            <ProgressOverlay visible={busy} progress={progress} fallbackLabel={statusLabel} />
          </div>

          {/* Right: Extracted text editor & export actions */}
          <div className="lg:col-span-8 space-y-3">
            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[13px] text-[var(--danger)]">
                {error}
              </div>
            )}

            {savedNotice && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-[13px] text-[var(--success)]">
                {savedNotice}
              </div>
            )}

            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Hasil Teks{" "}
                  {ocrResult
                    ? `(${editedText.length} karakter • ${ocrResult.blockCount} blok layout)`
                    : ""}
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!editedText}
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                        Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Salin Teks
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={!editedText}
                    onClick={handleExportTxt}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    .TXT
                  </button>

                  <button
                    type="button"
                    disabled={!ocrResult || busy}
                    onClick={handleExportSearchablePdf}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                    Searchable PDF
                  </button>

                  <button
                    type="button"
                    disabled={!ocrResult || busy}
                    onClick={handleExportDocx}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Word (.docx)
                  </button>
                </div>
              </div>

              <textarea
                value={editedText}
                onChange={(e) => setEditedText(e.target.value)}
                placeholder="Klik 'Mulai Ekstrak Teks (OCR)' untuk membaca teks dari file di sebelah kiri. Anda juga bisa langsung mengedit hasilnya di sini sebelum menyimpannya."
                rows={16}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 p-3.5 text-[13.5px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none focus:border-[var(--accent)] resize-y font-sans"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
