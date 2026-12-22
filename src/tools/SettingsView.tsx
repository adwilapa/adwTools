import { Laptop, Moon, RefreshCw, Sparkles, Sun } from "lucide-react";
import type { UpdateStatus } from "../hooks/useAppUpdater";
import type { ThemeMode } from "../types/tools";

interface SettingsViewProps {
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  updateStatus: UpdateStatus;
  availableVersion: string | null;
  updateError: string | null;
  onCheckUpdate: () => void;
  onInstallUpdate: () => void;
}

export function SettingsView({
  theme,
  onChangeTheme,
  updateStatus,
  availableVersion,
  updateError,
  onCheckUpdate,
  onInstallUpdate,
}: SettingsViewProps) {
  return (
    <div className="space-y-6 max-w-3xl">
      <header>
        <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
          Pengaturan &amp; Roadmap
        </h1>
        <p className="text-[13.5px] text-[var(--text-secondary)] mt-1">
          Sesuaikan tampilan ToolsKu dan lihat rencana pengembangan fitur berikutnya.
        </p>
      </header>

      {/* Appearance */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-5 space-y-4">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
            Tampilan (Appearance)
          </h2>
          <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
            Pilih tema terang, gelap, atau ikuti pengaturan sistem macOS / Windows.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {(
            [
              ["system", "Ikuti Sistem", Laptop],
              ["light", "Terang", Sun],
              ["dark", "Gelap", Moon],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeTheme(id)}
              className={[
                "flex items-center justify-center gap-2 py-3 px-4 rounded-xl border text-[13px] font-medium transition-all cursor-pointer",
                theme === id
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]",
              ].join(" ")}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Version & Auto-Update */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                ToolsKu v0.1.0 — Mac &amp; Windows
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Dibangun dengan Tauri v2 + Rust + React + AI ONNX Offline
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {updateStatus === "available" && availableVersion ? (
              <button
                type="button"
                onClick={onInstallUpdate}
                className="px-3.5 py-2 rounded-xl text-[12.5px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                Pasang v{availableVersion}
              </button>
            ) : (
              <button
                type="button"
                disabled={updateStatus === "checking" || updateStatus === "downloading"}
                onClick={onCheckUpdate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-medium border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    updateStatus === "checking" ? "animate-spin" : ""
                  }`}
                />
                {updateStatus === "checking" ? "Mengecek..." : "Cek Update"}
              </button>
            )}
          </div>
        </div>

        {updateStatus === "up-to-date" && (
          <div className="text-[12.5px] text-[var(--success)]">
            Aplikasi sudah menggunakan versi terbaru.
          </div>
        )}
        {updateStatus === "error" && updateError && (
          <div className="text-[12px] text-[var(--text-tertiary)]">
            Belum dapat terhubung ke server update (normal jika repo rilis belum dikonfigurasi).
          </div>
        )}

        <div className="space-y-2.5 text-[13px]">
          <div className="p-3 rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-hairline)]">
            <span className="font-semibold text-[var(--success)]">✓ Fase 1 (Selesai):</span>{" "}
            <span className="text-[var(--text-secondary)]">
              Gabung &amp; Atur PDF visual, Pisah PDF, Kompres PDF (Target KB), Konversi/Resize Gambar (termasuk HEIC), dan Gambar ke PDF.
            </span>
          </div>
          <div className="p-3 rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-hairline)]">
            <span className="font-semibold text-[var(--success)]">✓ Fase 2 (Selesai):</span>{" "}
            <span className="text-[var(--text-secondary)]">
              Konversi PDF → Word (.docx) offline (pdf2docx + deteksi scan otomatis) &amp; Native OS OCR (Apple Vision / Windows OCR) dengan ekspor ke Word &amp; TXT.
            </span>
          </div>
          <div className="p-3 rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-hairline)]">
            <span className="font-semibold text-[var(--success)]">✓ Fase 3 (Selesai):</span>{" "}
            <span className="text-[var(--text-secondary)]">
              AI Studio Pas Foto (hapus background offline + ganti merah/biru + crop 3×4/4×6) &amp; Auto-Update build Mac/Windows via GitHub Releases.
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
