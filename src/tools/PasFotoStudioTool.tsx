import { useCallback, useEffect, useState } from "react";
import { Download, Loader2, Save, Sparkles, UserSquare2 } from "lucide-react";
import { DropZone } from "../components/shared/DropZone";
import { ProgressOverlay } from "../components/shared/ProgressOverlay";
import { ResultCard } from "../components/shared/ResultCard";
import { useJobProgress } from "../hooks/useJobProgress";
import { formatBytes, joinPath, parentDir, stripExtension } from "../lib/format";
import {
  IMAGE_EXTENSIONS,
  checkBgModelStatus,
  downloadBgModel,
  inspectFiles,
  pickFiles,
  pickSaveImage,
  previewPasFotoUrl,
  processPasFoto,
} from "../lib/tauri";
import type {
  BgModelStatus,
  FileMeta,
  PasFotoResult,
  ToolProps,
} from "../types/tools";

type BgColor = "red" | "blue" | "white" | "transparent" | "custom";
type CropPreset = "3x4" | "4x6" | "2x3" | "square" | "original";

const BG_OPTIONS: { id: BgColor; label: string; swatch: string }[] = [
  { id: "red", label: "Merah", swatch: "#D91E18" },
  { id: "blue", label: "Biru", swatch: "#0057B8" },
  { id: "white", label: "Putih", swatch: "#FFFFFF" },
  { id: "transparent", label: "Transparan", swatch: "transparent" },
  { id: "custom", label: "Custom", swatch: "" },
];

const CROP_OPTIONS: { id: CropPreset; label: string; sub: string }[] = [
  { id: "3x4", label: "3×4 cm", sub: "354×472 px" },
  { id: "4x6", label: "4×6 cm", sub: "472×709 px" },
  { id: "2x3", label: "2×3 cm", sub: "236×354 px" },
  { id: "square", label: "1:1", sub: "600×600 px" },
  { id: "original", label: "Asli", sub: "Tanpa crop" },
];

export function PasFotoStudioTool({
  initialFiles,
  onConsumeInitialFiles,
}: ToolProps) {
  const [file, setFile] = useState<FileMeta | null>(null);
  const [modelStatus, setModelStatus] = useState<BgModelStatus | null>(null);
  const [downloadingModel, setDownloadingModel] = useState(false);

  const [removeBg, setRemoveBg] = useState(true);
  const [bgColor, setBgColor] = useState<BgColor>("red");
  const [customHex, setCustomHex] = useState("#D91E18");
  const [cropPreset, setCropPreset] = useState<CropPreset>("3x4");
  const [targetKb, setTargetKb] = useState<number | null>(200);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PasFotoResult | null>(null);

  const progress = useJobProgress(busy || downloadingModel);

  const refreshModelStatus = useCallback(async () => {
    try {
      const status = await checkBgModelStatus();
      setModelStatus(status);
      if (!status.downloaded) {
        setRemoveBg(false);
      }
    } catch {
      // ignore outside Tauri
    }
  }, []);

  useEffect(() => {
    refreshModelStatus();
  }, [refreshModelStatus]);

  const loadPhoto = useCallback((meta: FileMeta) => {
    setFile(meta);
    setError(null);
    setResult(null);
  }, []);

  useEffect(() => {
    if (initialFiles.length > 0) {
      const img = initialFiles.find((f) => f.kind === "image");
      if (img) loadPhoto(img);
      onConsumeInitialFiles();
    }
  }, [initialFiles, loadPhoto, onConsumeInitialFiles]);

  // Live preview effect
  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }

    let active = true;
    let urlToRevoke: string | null = null;
    const effectiveRemoveBg = removeBg && Boolean(modelStatus?.downloaded);

    setPreviewLoading(true);
    setError(null);

    const timer = setTimeout(async () => {
      try {
        const url = await previewPasFotoUrl({
          inputPath: file.path,
          removeBg: effectiveRemoveBg,
          bgColor,
          customHex: bgColor === "custom" ? customHex : null,
          cropPreset,
        });
        urlToRevoke = url;
        if (active) {
          setPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return url;
          });
        } else {
          URL.revokeObjectURL(url);
        }
      } catch (err) {
        if (active) setError(String(err));
      } finally {
        if (active) setPreviewLoading(false);
      }
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
      if (urlToRevoke) {
        URL.revokeObjectURL(urlToRevoke);
      }
    };
  }, [file, removeBg, modelStatus?.downloaded, bgColor, customHex, cropPreset]);

  const handlePickPhoto = async () => {
    try {
      const paths = await pickFiles({
        multiple: false,
        title: "Pilih Foto untuk Studio Pas Foto",
        filters: [{ name: "Gambar", extensions: IMAGE_EXTENSIONS }],
      });
      if (paths.length === 0) return;
      const metas = await inspectFiles(paths);
      if (metas[0]?.kind === "image") loadPhoto(metas[0]);
      else setError("File yang dipilih bukan gambar.");
    } catch (err) {
      setError(String(err));
    }
  };

  const handleDownloadModel = async () => {
    setError(null);
    setDownloadingModel(true);
    try {
      const status = await downloadBgModel();
      setModelStatus(status);
      setRemoveBg(true);
    } catch (err) {
      setError(String(err));
    } finally {
      setDownloadingModel(false);
    }
  };

  const handleSave = async () => {
    if (!file) return;
    setError(null);
    setResult(null);

    try {
      const effectiveRemoveBg = removeBg && Boolean(modelStatus?.downloaded);
      const ext: "jpg" | "png" =
        effectiveRemoveBg && bgColor === "transparent" ? "png" : "jpg";
      const suffix = cropPreset === "original" ? "_pasfoto" : `_${cropPreset}`;
      const defaultPath = joinPath(
        parentDir(file.path),
        `${stripExtension(file.name)}${suffix}.${ext}`
      );
      const outputPath = await pickSaveImage(defaultPath, ext);
      if (!outputPath) return;

      setBusy(true);
      const res = await processPasFoto({
        inputPath: file.path,
        outputPath,
        removeBg: effectiveRemoveBg,
        bgColor,
        customHex: bgColor === "custom" ? customHex : null,
        cropPreset,
        outputFormat: ext,
        targetKb: ext === "jpg" ? targetKb : null,
        quality: 90,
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
            AI Studio Pas Foto
          </h1>
          <p className="text-[13.5px] text-[var(--text-secondary)] mt-1">
            Hapus background otomatis dengan AI offline, ganti latar Merah/Biru, crop 3×4 atau 4×6, dan kompres siap upload.
          </p>
        </div>

        {file && (
          <button
            type="button"
            onClick={handlePickPhoto}
            className="px-3.5 py-2 rounded-xl text-[13px] font-medium border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            Ganti Foto
          </button>
        )}
      </header>

      {/* AI Model download banner */}
      {modelStatus && !modelStatus.downloaded && (
        <div className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-soft)]/60 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[14px] font-semibold text-[var(--text-primary)]">
                Unduh Model AI Hapus Background (~4.7 MB, Sekali Saja)
              </div>
              <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                Model disimpan lokal di komputer Anda agar pemrosesan foto selanjutnya 100% offline dan cepat.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={downloadingModel}
            onClick={handleDownloadModel}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer shrink-0"
          >
            {downloadingModel ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            {downloadingModel ? "Mengunduh..." : "Unduh Model AI"}
          </button>
        </div>
      )}

      {downloadingModel && (
        <ProgressOverlay
          visible={downloadingModel}
          progress={progress}
          fallbackLabel="Mengunduh model AI..."
        />
      )}

      {!file ? (
        <DropZone
          title="Pilih atau jatuhkan foto diri ke sini"
          subtitle="Mendukung JPG, PNG, WebP, dan HEIC dari iPhone. Cocok untuk foto berkas PNS, RS, dan lamaran kerja."
          acceptLabel="JPG, PNG, WebP, HEIC"
          onPickFiles={handlePickPhoto}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Live Preview */}
          <div className="lg:col-span-5 space-y-3">
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 flex flex-col items-center justify-center min-h-[360px] relative overflow-hidden">
              {previewLoading && (
                <div className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/55 text-white text-[11.5px] z-10">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Memproses...
                </div>
              )}

              {previewUrl ? (
                <div
                  className="rounded-xl overflow-hidden shadow-md border border-[var(--border-hairline)] max-h-[320px] flex items-center justify-center"
                  style={
                    bgColor === "transparent"
                      ? {
                          backgroundImage:
                            "linear-gradient(45deg, #ccc 25%, transparent 25%), linear-gradient(-45deg, #ccc 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #ccc 75%), linear-gradient(-45deg, transparent 75%, #ccc 75%)",
                          backgroundSize: "16px 16px",
                          backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
                        }
                      : undefined
                  }
                >
                  <img
                    src={previewUrl}
                    alt="Preview Pas Foto"
                    className="max-h-[320px] w-auto object-contain"
                  />
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2 text-[var(--text-tertiary)]">
                  <UserSquare2 className="w-10 h-10 opacity-50" />
                  <span className="text-[12.5px]">Menyiapkan preview...</span>
                </div>
              )}

              <div className="mt-3 text-[12px] text-[var(--text-tertiary)]">
                {file.name} • {formatBytes(file.sizeBytes)}
              </div>
            </div>
          </div>

          {/* Right: Controls */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-5 space-y-5">
              {/* Toggle Remove BG */}
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                    Hapus Background Otomatis (AI)
                  </div>
                  <div className="text-[12px] text-[var(--text-secondary)]">
                    {modelStatus?.downloaded
                      ? "Model AI siap digunakan secara offline."
                      : "Unduh model AI di atas untuk mengaktifkan fitur ini."}
                  </div>
                </div>
                <input
                  type="checkbox"
                  disabled={!modelStatus?.downloaded}
                  checked={removeBg && Boolean(modelStatus?.downloaded)}
                  onChange={(e) => setRemoveBg(e.target.checked)}
                  className="w-5 h-5 accent-[var(--accent)] cursor-pointer disabled:opacity-40"
                />
              </div>

              {/* Background Color */}
              {removeBg && modelStatus?.downloaded && (
                <div className="space-y-2.5 pt-3 border-t border-[var(--border-hairline)]">
                  <div className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
                    Warna Latar Belakang
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {BG_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setBgColor(opt.id)}
                        className={[
                          "inline-flex items-center gap-2 px-3 py-2 rounded-xl text-[12.5px] font-medium border transition-colors cursor-pointer",
                          bgColor === opt.id
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]",
                        ].join(" ")}
                      >
                        {opt.id !== "custom" && (
                          <span
                            className="w-4 h-4 rounded-full border border-black/15 shrink-0"
                            style={{
                              background:
                                opt.id === "transparent"
                                  ? "repeating-conic-gradient(#bbb 0% 25%, #fff 0% 50%) 50% / 8px 8px"
                                  : opt.swatch,
                            }}
                          />
                        )}
                        {opt.label}
                      </button>
                    ))}
                    {bgColor === "custom" && (
                      <input
                        type="color"
                        value={customHex}
                        onChange={(e) => setCustomHex(e.target.value)}
                        className="w-9 h-9 rounded-lg border border-[var(--border-strong)] bg-transparent cursor-pointer"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Crop Preset */}
              <div className="space-y-2.5 pt-3 border-t border-[var(--border-hairline)]">
                <div className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
                  Ukuran &amp; Rasio Pas Foto (300 DPI)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {CROP_OPTIONS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCropPreset(c.id)}
                      className={[
                        "p-2.5 rounded-xl border text-center transition-colors cursor-pointer",
                        cropPreset === c.id
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]",
                      ].join(" ")}
                    >
                      <div className="text-[13px] font-semibold">{c.label}</div>
                      <div className="text-[10.5px] text-[var(--text-tertiary)] mt-0.5">
                        {c.sub}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Target KB */}
              {!(removeBg && modelStatus?.downloaded && bgColor === "transparent") && (
                <div className="space-y-2.5 pt-3 border-t border-[var(--border-hairline)]">
                  <div className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
                    Batas Ukuran File Upload (JPG)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { label: "Tanpa Batas", val: null },
                      { label: "≤ 100 KB", val: 100 },
                      { label: "≤ 200 KB", val: 200 },
                      { label: "≤ 500 KB", val: 500 },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setTargetKb(opt.val)}
                        className={[
                          "px-3 py-1.5 rounded-xl text-[12.5px] font-medium border cursor-pointer",
                          targetKb === opt.val
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]",
                        ].join(" ")}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSave}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13.5px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer shadow-xs"
                >
                  <Save className="w-4 h-4" />
                  {busy ? "Menyimpan..." : "Simpan Pas Foto"}
                </button>
              </div>
            </div>

            <ProgressOverlay visible={busy} progress={progress} fallbackLabel="Menyimpan pas foto..." />

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[13px] text-[var(--danger)]">
                {error}
              </div>
            )}

            {result && (
              <ResultCard
                title="Pas Foto Berhasil Disimpan"
                message={result.message}
                inputSize={result.inputSize}
                outputSize={result.outputSize}
                outputPaths={[result.outputPath]}
                hitTarget={result.hitTarget}
                extraMeta={`${result.width}×${result.height} px`}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
