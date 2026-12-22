import { useCallback, useEffect, useState } from "react";
import { FolderOpen, ImageIcon, Play, Plus, Trash2 } from "lucide-react";
import { DropZone } from "../components/shared/DropZone";
import { PageThumbnail } from "../components/shared/PageThumbnail";
import { ProgressOverlay } from "../components/shared/ProgressOverlay";
import { ResultCard } from "../components/shared/ResultCard";
import { useJobProgress } from "../hooks/useJobProgress";
import { formatBytes, parentDir } from "../lib/format";
import {
  IMAGE_EXTENSIONS,
  inspectFiles,
  pickDirectory,
  pickFiles,
  processImages,
} from "../lib/tauri";
import type { BatchImageResult, FileMeta, ToolProps } from "../types/tools";

type OutputFormat = "keep" | "jpg" | "png" | "webp";
type ResizeMode = "none" | "pas_foto" | "dimensions" | "percentage";

const PAS_FOTO_PRESETS = [
  { label: "3×4 cm (354×472 px)", w: 354, h: 472 },
  { label: "4×6 cm (472×709 px)", w: 472, h: 709 },
  { label: "2×3 cm (236×354 px)", w: 236, h: 354 },
];

export function ImageConvertTool({ initialFiles, onConsumeInitialFiles }: ToolProps) {
  const [files, setFiles] = useState<FileMeta[]>([]);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>("jpg");
  const [resizeMode, setResizeMode] = useState<ResizeMode>("none");
  const [width, setWidth] = useState<number>(354);
  const [height, setHeight] = useState<number>(472);
  const [keepAspect, setKeepAspect] = useState<boolean>(true);
  const [percentage, setPercentage] = useState<number>(75);
  const [useTargetKb, setUseTargetKb] = useState<boolean>(false);
  const [targetKb, setTargetKb] = useState<number>(200);
  const [quality, setQuality] = useState<number>(85);
  const [outputDir, setOutputDir] = useState<string>("");
  const [suffix, setSuffix] = useState<string>("_hasil");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BatchImageResult | null>(null);

  const progress = useJobProgress(busy);

  const addImages = useCallback((metas: FileMeta[]) => {
    const valid = metas.filter((m) => m.kind === "image");
    if (valid.length === 0) {
      setError("Pilih file gambar (JPG, PNG, WebP, HEIC, BMP, TIFF).");
      return;
    }
    setError(null);
    setResult(null);
    setFiles((prev) => {
      const existing = new Set(prev.map((f) => f.path));
      const merged = [...prev, ...valid.filter((v) => !existing.has(v.path))];
      return merged;
    });
    setOutputDir((prev) => prev || parentDir(valid[0].path));
  }, []);

  useEffect(() => {
    if (initialFiles.length > 0) {
      addImages(initialFiles);
      onConsumeInitialFiles();
    }
  }, [initialFiles, addImages, onConsumeInitialFiles]);

  const handlePickImages = async () => {
    try {
      const paths = await pickFiles({
        multiple: true,
        title: "Pilih Gambar",
        filters: [{ name: "Gambar", extensions: IMAGE_EXTENSIONS }],
      });
      if (paths.length === 0) return;
      const metas = await inspectFiles(paths);
      addImages(metas);
    } catch (err) {
      setError(String(err));
    }
  };

  const handlePickOutputDir = async () => {
    const dir = await pickDirectory("Pilih Folder Simpan Gambar");
    if (dir) setOutputDir(dir);
  };

  const handleProcess = async () => {
    if (files.length === 0) return;
    setError(null);
    setResult(null);

    try {
      const targetDir = outputDir || parentDir(files[0].path);
      setBusy(true);
      const res = await processImages({
        paths: files.map((f) => f.path),
        outputDir: targetDir,
        outputFormat,
        resizeMode,
        width: resizeMode === "dimensions" || resizeMode === "pas_foto" ? width : null,
        height: resizeMode === "dimensions" || resizeMode === "pas_foto" ? height : null,
        percentage: resizeMode === "percentage" ? percentage : null,
        keepAspect,
        quality,
        targetKb: useTargetKb ? Math.max(10, targetKb) : null,
        suffix,
      });
      setResult(res);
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
            Konversi &amp; Kompres Gambar
          </h1>
          <p className="text-[13.5px] text-[var(--text-secondary)] mt-1">
            Ubah HEIC/PNG/WebP ke JPG, atur ukuran pas foto 3×4 atau 4×6, dan kompres ke target KB (mis. ≤ 200 KB).
          </p>
        </div>

        {files.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePickImages}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-medium border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[var(--accent)]" />
              Tambah Gambar
            </button>
            <button
              type="button"
              onClick={() => {
                setFiles([]);
                setResult(null);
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
          title="Pilih atau jatuhkan gambar ke sini"
          subtitle="Mendukung banyak file sekaligus: JPG, PNG, WebP, dan foto iPhone (HEIC)."
          acceptLabel="JPG, PNG, WebP, HEIC, BMP, TIFF"
          onPickFiles={handlePickImages}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Selected image list */}
          <div className="lg:col-span-5 space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
                {files.length} gambar dipilih ({formatBytes(files.reduce((a, b) => a + b.sizeBytes, 0))})
              </span>
            </div>
            <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
              {files.map((f) => (
                <div
                  key={f.path}
                  className="flex items-center gap-3 p-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
                >
                  <PageThumbnail
                    kind="image"
                    path={f.path}
                    className="w-14 h-14 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                      {f.name}
                    </div>
                    <div className="text-[11.5px] text-[var(--text-tertiary)] mt-0.5">
                      {f.extension.toUpperCase()} • {formatBytes(f.sizeBytes)}
                      {f.width && f.height ? ` • ${f.width}×${f.height}` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((item) => item.path !== f.path))}
                    className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--danger)] hover:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Controls */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-5 space-y-5">
              {/* Format */}
              <div>
                <div className="text-[12.5px] font-semibold text-[var(--text-secondary)] mb-2">
                  Format Output
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      ["jpg", "JPG"],
                      ["png", "PNG"],
                      ["webp", "WebP"],
                      ["keep", "Tetap Asli"],
                    ] as const
                  ).map(([fmt, label]) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setOutputFormat(fmt)}
                      className={[
                        "py-2 px-3 rounded-xl text-[13px] font-medium border transition-colors cursor-pointer",
                        outputFormat === fmt
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]",
                      ].join(" ")}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Resize */}
              <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
                <div className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
                  Ukuran &amp; Crop
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      ["none", "Asli"],
                      ["pas_foto", "Pas Foto"],
                      ["dimensions", "Dimensi px"],
                      ["percentage", "Persentase"],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setResizeMode(m)}
                      className={[
                        "py-2 px-3 rounded-xl text-[12.5px] font-medium border transition-colors cursor-pointer",
                        resizeMode === m
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]",
                      ].join(" ")}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {resizeMode === "pas_foto" && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap gap-2">
                      {PAS_FOTO_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => {
                            setWidth(p.w);
                            setHeight(p.h);
                          }}
                          className={[
                            "px-3 py-1.5 rounded-lg text-[12px] font-medium border cursor-pointer",
                            width === p.w && height === p.h
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]",
                          ].join(" ")}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <div className="text-[11.5px] text-[var(--text-tertiary)]">
                      Otomatis crop tengah sesuai rasio pas foto (300 DPI) agar tidak gepeng.
                    </div>
                  </div>
                )}

                {resizeMode === "dimensions" && (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <label className="flex items-center gap-1.5 text-[12.5px]">
                      <span>Lebar:</span>
                      <input
                        type="number"
                        min={16}
                        value={width}
                        onChange={(e) => setWidth(Math.max(16, Number(e.target.value) || 16))}
                        className="w-24 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[13px]"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-[12.5px]">
                      <span>Tinggi:</span>
                      <input
                        type="number"
                        min={16}
                        value={height}
                        onChange={(e) => setHeight(Math.max(16, Number(e.target.value) || 16))}
                        className="w-24 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[13px]"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-[12.5px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={keepAspect}
                        onChange={(e) => setKeepAspect(e.target.checked)}
                        className="accent-[var(--accent)]"
                      />
                      Jaga rasio
                    </label>
                  </div>
                )}

                {resizeMode === "percentage" && (
                  <div className="flex items-center gap-3 pt-1">
                    <input
                      type="range"
                      min={10}
                      max={200}
                      step={5}
                      value={percentage}
                      onChange={(e) => setPercentage(Number(e.target.value))}
                      className="flex-1 accent-[var(--accent)]"
                    />
                    <span className="text-[13px] font-semibold w-12 text-right tabular-nums">
                      {percentage}%
                    </span>
                  </div>
                )}
              </div>

              {/* Compression */}
              <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
                    Kompresi Ukuran
                  </span>
                  <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useTargetKb}
                      onChange={(e) => setUseTargetKb(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    Target maksimal KB
                  </label>
                </div>

                {useTargetKb ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {[100, 200, 500].map((kb) => (
                      <button
                        key={kb}
                        type="button"
                        onClick={() => setTargetKb(kb)}
                        className={[
                          "px-3 py-1.5 rounded-xl text-[12.5px] font-medium border cursor-pointer",
                          targetKb === kb
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]",
                        ].join(" ")}
                      >
                        ≤ {kb} KB
                      </button>
                    ))}
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={10}
                        max={20000}
                        value={targetKb}
                        onChange={(e) => setTargetKb(Math.max(10, Number(e.target.value) || 10))}
                        className="w-20 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[13px]"
                      />
                      <span className="text-[12px] text-[var(--text-tertiary)]">KB</span>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <span className="text-[12.5px] text-[var(--text-secondary)]">Kualitas JPG:</span>
                    <input
                      type="range"
                      min={30}
                      max={98}
                      value={quality}
                      onChange={(e) => setQuality(Number(e.target.value))}
                      className="flex-1 accent-[var(--accent)]"
                    />
                    <span className="text-[13px] font-semibold w-10 text-right tabular-nums">
                      {quality}%
                    </span>
                  </div>
                )}
              </div>

              {/* Output folder & suffix */}
              <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                      Folder Output
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        readOnly
                        value={outputDir}
                        className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[12.5px] text-[var(--text-secondary)] truncate"
                      />
                      <button
                        type="button"
                        onClick={handlePickOutputDir}
                        className="px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium cursor-pointer shrink-0 inline-flex items-center gap-1.5"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        Ubah
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1">
                      Akhiran Nama File
                    </label>
                    <input
                      type="text"
                      value={suffix}
                      onChange={(e) => setSuffix(e.target.value)}
                      placeholder="_hasil"
                      className="w-full px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[12.5px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                </div>

                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleProcess}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13.5px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer shadow-xs"
                  >
                    {busy ? (
                      <ImageIcon className="w-4 h-4 animate-pulse" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                    {busy ? "Memproses..." : `Proses ${files.length} Gambar`}
                  </button>
                </div>
              </div>
            </div>

            <ProgressOverlay visible={busy} progress={progress} fallbackLabel="Memproses gambar..." />

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[13px] text-[var(--danger)]">
                {error}
              </div>
            )}

            {result && (
              <ResultCard
                title="Gambar Selesai Diproses"
                message={result.message}
                inputSize={result.totalInputSize}
                outputSize={result.totalOutputSize}
                outputPaths={result.items.map((i) => i.outputPath)}
                hitTarget={
                  result.items.some((i) => i.hitTarget !== null)
                    ? result.items.every((i) => i.hitTarget !== false)
                    : null
                }
                extraMeta={
                  result.items[0]
                    ? `${result.items[0].width}×${result.items[0].height} px`
                    : undefined
                }
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
