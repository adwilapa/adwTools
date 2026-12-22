import { useCallback, useEffect, useState } from "react";
import { FileText, Minimize2 } from "lucide-react";
import { DropZone } from "../components/shared/DropZone";
import { ProgressOverlay } from "../components/shared/ProgressOverlay";
import { ResultCard } from "../components/shared/ResultCard";
import { useJobProgress } from "../hooks/useJobProgress";
import { formatBytes, joinPath, parentDir, stripExtension } from "../lib/format";
import {
  PDF_EXTENSIONS,
  compressPdf,
  inspectFiles,
  pickFiles,
  pickSavePdf,
} from "../lib/tauri";
import type { FileMeta, PdfOperationResult, ToolProps } from "../types/tools";

const TARGET_PRESETS = [
  { label: "≤ 200 KB", kb: 200 },
  { label: "≤ 500 KB", kb: 500 },
  { label: "≤ 1 MB", kb: 1024 },
  { label: "≤ 2 MB", kb: 2048 },
];

export function PdfCompressTool({ initialFiles, onConsumeInitialFiles }: ToolProps) {
  const [file, setFile] = useState<FileMeta | null>(null);
  const [mode, setMode] = useState<"target_kb" | "preset">("target_kb");
  const [targetKb, setTargetKb] = useState<number>(500);
  const [preset, setPreset] = useState<"light" | "balanced" | "strong">("balanced");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PdfOperationResult | null>(null);

  const progress = useJobProgress(busy);

  const loadFile = useCallback((meta: FileMeta) => {
    setFile(meta);
    setError(null);
    setResult(null);
  }, []);

  useEffect(() => {
    if (initialFiles.length > 0) {
      const pdf = initialFiles.find((f) => f.kind === "pdf");
      if (pdf) loadFile(pdf);
      onConsumeInitialFiles();
    }
  }, [initialFiles, loadFile, onConsumeInitialFiles]);

  const handlePickPdf = async () => {
    try {
      const paths = await pickFiles({
        multiple: false,
        title: "Pilih PDF untuk Dikompres",
        filters: [{ name: "Dokumen PDF", extensions: PDF_EXTENSIONS }],
      });
      if (paths.length === 0) return;
      const metas = await inspectFiles(paths);
      if (metas[0]?.kind === "pdf") loadFile(metas[0]);
      else setError("File yang dipilih bukan PDF.");
    } catch (err) {
      setError(String(err));
    }
  };

  const handleCompress = async () => {
    if (!file) return;
    setError(null);
    setResult(null);

    try {
      const defaultPath = joinPath(
        parentDir(file.path),
        `${stripExtension(file.name)}_kompres.pdf`
      );
      const outputPath = await pickSavePdf(defaultPath);
      if (!outputPath) return;

      setBusy(true);
      const res = await compressPdf({
        inputPath: file.path,
        outputPath,
        mode,
        preset,
        targetKb: mode === "target_kb" ? Math.max(20, targetKb) : null,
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
            Kompres PDF
          </h1>
          <p className="text-[13.5px] text-[var(--text-secondary)] mt-1">
            Kecilkan ukuran PDF secara offline — bisa langsung pilih target ukuran portal (mis. ≤ 500 KB atau ≤ 1 MB).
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
          title="Pilih atau jatuhkan file PDF yang terlalu besar"
          subtitle="Cocok untuk PDF hasil scan atau dokumen berisi banyak foto agar lolos batas upload."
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
                    Ukuran saat ini:{" "}
                    <span className="font-semibold text-[var(--text-primary)]">
                      {formatBytes(file.sizeBytes)}
                    </span>{" "}
                    • {file.pageCount ?? "?"} halaman
                  </div>
                </div>
              </div>

              <div className="inline-flex p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => setMode("target_kb")}
                  className={[
                    "px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer",
                    mode === "target_kb"
                      ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)]",
                  ].join(" ")}
                >
                  Target Ukuran
                </button>
                <button
                  type="button"
                  onClick={() => setMode("preset")}
                  className={[
                    "px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer",
                    mode === "preset"
                      ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)]",
                  ].join(" ")}
                >
                  Level Kualitas
                </button>
              </div>
            </div>

            {mode === "target_kb" ? (
              <div className="space-y-3">
                <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  Pilih batas maksimal ukuran file (otomatis cari kualitas terbaik di bawah batas):
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {TARGET_PRESETS.map((p) => (
                    <button
                      key={p.kb}
                      type="button"
                      onClick={() => setTargetKb(p.kb)}
                      className={[
                        "px-3.5 py-2 rounded-xl text-[13px] font-medium border transition-colors cursor-pointer",
                        targetKb === p.kb
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]",
                      ].join(" ")}
                    >
                      {p.label}
                    </button>
                  ))}

                  <div className="flex items-center gap-1.5 ml-1">
                    <span className="text-[12.5px] text-[var(--text-secondary)]">Custom:</span>
                    <input
                      type="number"
                      min={20}
                      max={50000}
                      value={targetKb}
                      onChange={(e) => setTargetKb(Math.max(20, Number(e.target.value) || 20))}
                      className="w-24 px-3 py-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                    />
                    <span className="text-[12.5px] text-[var(--text-tertiary)]">KB</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(
                  [
                    ["light", "Ringan", "Kualitas tajam, cocok untuk arsip laporan"],
                    ["balanced", "Seimbang", "Rekomendasi harian, teks & foto tetap jelas"],
                    ["strong", "Kuat", "Ukuran sekecil mungkin untuk upload cepat"],
                  ] as const
                ).map(([id, label, desc]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPreset(id)}
                    className={[
                      "p-3.5 rounded-xl border text-left transition-all cursor-pointer",
                      preset === id
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 hover:border-[var(--border-strong)]",
                    ].join(" ")}
                  >
                    <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                      {label}
                    </div>
                    <div className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                      {desc}
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={handleCompress}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13.5px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer shadow-xs"
              >
                <Minimize2 className="w-4 h-4" />
                {busy ? "Mengompres..." : "Kompres & Simpan PDF"}
              </button>
            </div>
          </div>

          <ProgressOverlay visible={busy} progress={progress} fallbackLabel="Mengompresi PDF..." />

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[13px] text-[var(--danger)]">
              {error}
            </div>
          )}

          {result && (
            <ResultCard
              title="Kompresi PDF Selesai"
              message={result.message}
              inputSize={result.inputSize}
              outputSize={result.outputSize}
              outputPaths={result.outputPaths}
              hitTarget={result.hitTarget}
              extraMeta={`${result.pageCount} halaman`}
            />
          )}
        </div>
      )}
    </div>
  );
}
