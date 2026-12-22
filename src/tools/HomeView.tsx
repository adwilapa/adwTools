import { useMemo } from "react";
import { ArrowRight, FileText, ImageIcon, ShieldCheck, Sparkles, X } from "lucide-react";
import { DropZone } from "../components/shared/DropZone";
import { formatBytes } from "../lib/format";
import { IMAGE_EXTENSIONS, PDF_EXTENSIONS, inspectFiles, pickFiles } from "../lib/tauri";
import { TOOLS } from "../registry/toolRegistry";
import type { FileMeta, ToolDefinition, ToolId } from "../types/tools";

interface HomeViewProps {
  stagedFiles: FileMeta[];
  onSetStagedFiles: (files: FileMeta[]) => void;
  onNavigate: (toolId: ToolId, files?: FileMeta[]) => void;
}

export function HomeView({
  stagedFiles,
  onSetStagedFiles,
  onNavigate,
}: HomeViewProps) {
  const handlePickAny = async () => {
    try {
      const paths = await pickFiles({
        multiple: true,
        title: "Pilih PDF atau Gambar",
        filters: [
          {
            name: "Semua File Didukung",
            extensions: [...PDF_EXTENSIONS, ...IMAGE_EXTENSIONS],
          },
        ],
      });
      if (paths.length === 0) return;
      const metas = await inspectFiles(paths);
      onSetStagedFiles(metas);
    } catch {
      // handled gracefully
    }
  };

  const suggestedTools: ToolDefinition[] = useMemo(() => {
    if (stagedFiles.length === 0) return [];
    const hasPdf = stagedFiles.some((f) => f.kind === "pdf");
    const hasImg = stagedFiles.some((f) => f.kind === "image");

    if (hasPdf && hasImg) {
      return TOOLS.filter((t) => ["pdf-workbench", "ocr"].includes(t.id));
    }
    if (hasPdf) {
      if (stagedFiles.length === 1) {
        return TOOLS.filter((t) =>
          ["pdf-to-word", "pdf-compress", "pdf-split", "ocr", "pdf-workbench"].includes(t.id)
        );
      }
      return TOOLS.filter((t) => ["pdf-workbench", "ocr"].includes(t.id));
    }
    if (hasImg) {
      return TOOLS.filter((t) =>
        ["pas-foto", "images-to-pdf", "image-convert", "ocr", "pdf-workbench"].includes(t.id)
      );
    }
    return [];
  }, [stagedFiles]);

  return (
    <div className="space-y-8">
      {/* Hero header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[11.5px] font-semibold mb-2.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            100% Offline &amp; Privat di Komputer Anda
          </div>
          <h1 className="text-[28px] font-semibold tracking-tight text-[var(--text-primary)] leading-tight">
            Mau olah file apa hari ini?
          </h1>
          <p className="text-[14px] text-[var(--text-secondary)] mt-1">
            Jatuhkan file PDF atau gambar di mana saja untuk langsung melihat aksi yang cocok, atau pilih tool di bawah.
          </p>
        </div>
      </div>

      {/* Smart Dropzone OR Staged File Recommendations */}
      {stagedFiles.length === 0 ? (
        <DropZone
          title="Jatuhkan file PDF atau Gambar ke sini"
          subtitle="Otomatis mendeteksi tipe file dan menyarankan tool terbaik (Gabung, Kompres, Pisah, Konversi Gambar, atau HEIC → PDF)."
          acceptLabel="PDF • JPG • PNG • WebP • HEIC"
          onPickFiles={handlePickAny}
        />
      ) : (
        <div className="rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent-soft)]/50 p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent)] text-white flex items-center justify-center">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {stagedFiles.length} file siap diproses
                </h2>
                <p className="text-[12.5px] text-[var(--text-secondary)]">
                  Pilih aksi di bawah — file Anda langsung terbuka di tool tersebut.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onSetStagedFiles([])}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              title="Batal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* File pills */}
          <div className="flex flex-wrap gap-2">
            {stagedFiles.map((f) => (
              <span
                key={f.path}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[12px] text-[var(--text-primary)]"
              >
                {f.kind === "pdf" ? (
                  <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5 text-[var(--accent)]" />
                )}
                <span className="max-w-[200px] truncate font-medium">{f.name}</span>
                <span className="text-[var(--text-tertiary)]">
                  {formatBytes(f.sizeBytes)}
                </span>
              </span>
            ))}
          </div>

          {/* Suggested actions */}
          {suggestedTools.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {suggestedTools.map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => {
                      const filesToPass = [...stagedFiles];
                      onSetStagedFiles([]);
                      onNavigate(tool.id, filesToPass);
                    }}
                    className="group flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] transition-all text-left cursor-pointer shadow-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                          {tool.shortTitle}
                        </div>
                        <div className="text-[11.5px] text-[var(--text-secondary)] truncate">
                          Klik untuk lanjut
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--text-tertiary)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition-all shrink-0" />
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="text-[13px] text-[var(--text-secondary)]">
              Format file ini belum didukung di Fase 1. Gunakan PDF atau gambar (JPG, PNG, WebP, HEIC).
            </div>
          )}
        </div>
      )}

      {/* All Tools Grid */}
      <section className="space-y-3.5">
        <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
          Semua Tool Tersedia
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onNavigate(tool.id)}
                className="group rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 text-left hover:border-[var(--accent)]/50 hover:shadow-md transition-all cursor-pointer flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center group-hover:scale-105 transition-transform">
                    <Icon className="w-5 h-5" />
                  </div>
                  {tool.badge && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                      {tool.badge}
                    </span>
                  )}
                </div>

                <div>
                  <div className="text-[15px] font-semibold text-[var(--text-primary)] flex items-center justify-between">
                    {tool.title}
                    <ArrowRight className="w-4 h-4 text-[var(--text-tertiary)] opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                  </div>
                  <p className="text-[12.5px] text-[var(--text-secondary)] mt-1 leading-relaxed">
                    {tool.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
