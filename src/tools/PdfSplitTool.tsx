import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, FileText, Scissors } from "lucide-react";
import { DropZone } from "../components/shared/DropZone";
import { PageThumbnail } from "../components/shared/PageThumbnail";
import { ProgressOverlay } from "../components/shared/ProgressOverlay";
import { ResultCard } from "../components/shared/ResultCard";
import { useJobProgress } from "../hooks/useJobProgress";
import {
  formatBytes,
  joinPath,
  parentDir,
  parsePageGroups,
  parsePageList,
  stripExtension,
} from "../lib/format";
import {
  PDF_EXTENSIONS,
  inspectFiles,
  pickDirectory,
  pickFiles,
  pickSavePdf,
  splitPdf,
} from "../lib/tauri";
import type { FileMeta, PdfOperationResult, ToolProps } from "../types/tools";

type SplitMode = "extract_single" | "split_individual" | "split_ranges";

export function PdfSplitTool({ initialFiles, onConsumeInitialFiles }: ToolProps) {
  const [file, setFile] = useState<FileMeta | null>(null);
  const [mode, setMode] = useState<SplitMode>("extract_single");
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [rangeText, setRangeText] = useState("1");
  const [multiRangeText, setMultiRangeText] = useState("1-2; 3-4");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PdfOperationResult | null>(null);

  const progress = useJobProgress(busy);

  const loadPdfMeta = useCallback((meta: FileMeta) => {
    const total = Math.max(meta.pageCount ?? 1, 1);
    setFile(meta);
    setError(null);
    setResult(null);
    setSelectedPages([1]);
    setRangeText("1");
    setMultiRangeText(total > 1 ? `1-${Math.ceil(total / 2)}; ${Math.ceil(total / 2) + 1}-${total}` : "1");
  }, []);

  useEffect(() => {
    if (initialFiles.length > 0) {
      const pdf = initialFiles.find((f) => f.kind === "pdf");
      if (pdf) loadPdfMeta(pdf);
      onConsumeInitialFiles();
    }
  }, [initialFiles, loadPdfMeta, onConsumeInitialFiles]);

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
        loadPdfMeta(metas[0]);
      } else {
        setError("File yang dipilih bukan PDF.");
      }
    } catch (err) {
      setError(String(err));
    }
  };

  const totalPages = Math.max(file?.pageCount ?? 0, 0);

  const togglePage = (p: number) => {
    setSelectedPages((prev) => {
      const next = prev.includes(p) ? prev.filter((n) => n !== p) : [...prev, p];
      next.sort((a, b) => a - b);
      setRangeText(next.join(", "));
      return next;
    });
  };

  const handleRangeTextChange = (val: string) => {
    setRangeText(val);
    if (totalPages > 0) {
      setSelectedPages(parsePageList(val, totalPages));
    }
  };

  const quickSelect = (type: "all" | "none" | "odd" | "even") => {
    let pages: number[] = [];
    if (type === "all") pages = Array.from({ length: totalPages }, (_, i) => i + 1);
    if (type === "odd") pages = Array.from({ length: totalPages }, (_, i) => i + 1).filter((p) => p % 2 === 1);
    if (type === "even") pages = Array.from({ length: totalPages }, (_, i) => i + 1).filter((p) => p % 2 === 0);
    setSelectedPages(pages);
    setRangeText(pages.join(", "));
  };

  const parsedGroups = useMemo(
    () => (totalPages > 0 ? parsePageGroups(multiRangeText, totalPages) : []),
    [multiRangeText, totalPages]
  );

  const handleExecute = async () => {
    if (!file) return;
    setError(null);
    setResult(null);

    try {
      if (mode === "extract_single") {
        if (selectedPages.length === 0) {
          setError("Pilih minimal 1 halaman untuk diekstrak.");
          return;
        }
        const defaultPath = joinPath(
          parentDir(file.path),
          `${stripExtension(file.name)}_ekstrak.pdf`
        );
        const outputPath = await pickSavePdf(defaultPath);
        if (!outputPath) return;

        setBusy(true);
        const res = await splitPdf({
          inputPath: file.path,
          mode: "extract_single",
          pages: selectedPages,
          ranges: [],
          outputPath,
          outputDir: null,
        });
        setResult(res);
      } else if (mode === "split_individual") {
        const outputDir = await pickDirectory("Pilih Folder untuk Halaman Terpisah");
        if (!outputDir) return;

        setBusy(true);
        const res = await splitPdf({
          inputPath: file.path,
          mode: "split_individual",
          pages: selectedPages.length > 0 ? selectedPages : [],
          ranges: [],
          outputPath: null,
          outputDir,
        });
        setResult(res);
      } else {
        if (parsedGroups.length === 0) {
          setError("Masukkan rentang yang valid, misalnya: 1-3; 4-6");
          return;
        }
        const outputDir = await pickDirectory("Pilih Folder Output");
        if (!outputDir) return;

        setBusy(true);
        const res = await splitPdf({
          inputPath: file.path,
          mode: "split_ranges",
          pages: [],
          ranges: parsedGroups,
          outputPath: null,
          outputDir,
        });
        setResult(res);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const previewLimit = Math.min(totalPages, 60);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
            Pisah &amp; Ekstrak PDF
          </h1>
          <p className="text-[13.5px] text-[var(--text-secondary)] mt-1">
            Ambil halaman tertentu dari laporan PDF, atau pecah setiap halaman menjadi file terpisah.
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
          title="Pilih atau jatuhkan 1 file PDF"
          subtitle="Lihat preview tiap halaman lalu klik halaman yang ingin diambil atau dipisahkan."
          acceptLabel="Dokumen PDF"
          onPickFiles={handlePickPdf}
        />
      ) : (
        <>
          {/* File summary & mode selector */}
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[14px] font-semibold text-[var(--text-primary)]">
                    {file.name}
                  </div>
                  <div className="text-[12px] text-[var(--text-secondary)]">
                    {totalPages} halaman • {formatBytes(file.sizeBytes)}
                  </div>
                </div>
              </div>

              <div className="inline-flex p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                {(
                  [
                    ["extract_single", "Ekstrak ke 1 PDF"],
                    ["split_individual", "Pecah Tiap Halaman"],
                    ["split_ranges", "Bagi per Rentang"],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={[
                      "px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer",
                      mode === m
                        ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                    ].join(" ")}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {mode === "split_ranges" ? (
              <div className="flex flex-wrap items-end justify-between gap-4 pt-2 border-t border-[var(--border-hairline)]">
                <div className="flex-1 min-w-[260px]">
                  <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                    Rentang per file (pisahkan dengan titik koma <code>;</code>)
                  </label>
                  <input
                    type="text"
                    value={multiRangeText}
                    onChange={(e) => setMultiRangeText(e.target.value)}
                    placeholder="Contoh: 1-3; 4-6; 7"
                    className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[13.5px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  />
                  <div className="text-[11.5px] text-[var(--text-tertiary)] mt-1">
                    Akan menghasilkan {parsedGroups.length} file PDF.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleExecute}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-[13.5px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                >
                  <Scissors className="w-4 h-4" />
                  {busy ? "Memproses..." : "Pisahkan PDF"}
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-end justify-between gap-4 pt-2 border-t border-[var(--border-hairline)]">
                <div className="flex-1 min-w-[260px] space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                      Halaman dipilih ({selectedPages.length}):
                    </span>
                    <button
                      type="button"
                      onClick={() => quickSelect("all")}
                      className="px-2 py-0.5 rounded-md text-[11.5px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                    >
                      Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => quickSelect("odd")}
                      className="px-2 py-0.5 rounded-md text-[11.5px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                    >
                      Ganjil
                    </button>
                    <button
                      type="button"
                      onClick={() => quickSelect("even")}
                      className="px-2 py-0.5 rounded-md text-[11.5px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                    >
                      Genap
                    </button>
                    <button
                      type="button"
                      onClick={() => quickSelect("none")}
                      className="px-2 py-0.5 rounded-md text-[11.5px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                    >
                      Bersihkan
                    </button>
                  </div>
                  <input
                    type="text"
                    value={rangeText}
                    onChange={(e) => handleRangeTextChange(e.target.value)}
                    placeholder="Contoh: 1-3, 5, 8-10 (kosongkan untuk pecah semua halaman)"
                    className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[13.5px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleExecute}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-[13.5px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                >
                  <Scissors className="w-4 h-4" />
                  {busy
                    ? "Memproses..."
                    : mode === "extract_single"
                    ? "Ekstrak ke PDF Baru"
                    : "Pecah Jadi Banyak File"}
                </button>
              </div>
            )}
          </div>

          <ProgressOverlay visible={busy} progress={progress} fallbackLabel="Memisahkan halaman PDF..." />

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[13px] text-[var(--danger)]">
              {error}
            </div>
          )}

          {result && (
            <ResultCard
              title="Pemisahan PDF Berhasil"
              message={result.message}
              inputSize={result.inputSize}
              outputSize={result.outputSize}
              outputPaths={result.outputPaths}
              extraMeta={`${result.pageCount} halaman diekspor`}
            />
          )}

          {mode !== "split_ranges" && (
            <div className="space-y-2">
              {totalPages > previewLimit && (
                <div className="text-[12px] text-[var(--text-tertiary)]">
                  Menampilkan preview {previewLimit} halaman pertama. Gunakan kolom teks di atas untuk memilih halaman hingga {totalPages}.
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
                {Array.from({ length: previewLimit }, (_, i) => i + 1).map((pageNum) => {
                  const selected = selectedPages.includes(pageNum);
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => togglePage(pageNum)}
                      className={[
                        "relative rounded-2xl border p-2 text-left transition-all cursor-pointer",
                        selected
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]/40"
                          : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]",
                      ].join(" ")}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                          Hal {pageNum}
                        </span>
                        <span
                          className={[
                            "w-5 h-5 rounded-full flex items-center justify-center transition-colors",
                            selected
                              ? "bg-[var(--accent)] text-white"
                              : "bg-[var(--bg-subtle)] text-transparent border border-[var(--border-hairline)]",
                          ].join(" ")}
                        >
                          <Check className="w-3 h-3" />
                        </span>
                      </div>
                      <PageThumbnail
                        kind="pdf_page"
                        path={file.path}
                        pageNumber={pageNum}
                        className="h-36 w-full"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
