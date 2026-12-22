import { ArrowRight, CheckCircle2, ExternalLink, FolderSearch, RotateCcw } from "lucide-react";
import { formatBytes, formatSavingsPercent, isMacOs } from "../../lib/format";
import { openOutputFile, revealFile } from "../../lib/tauri";

interface ResultCardProps {
  title: string;
  message: string;
  inputSize: number;
  outputSize: number;
  outputPaths: string[];
  hitTarget?: boolean | null;
  extraMeta?: string;
  onReset?: () => void;
}

export function ResultCard({
  title,
  message,
  inputSize,
  outputSize,
  outputPaths,
  hitTarget,
  extraMeta,
  onReset,
}: ResultCardProps) {
  const savedPct = formatSavingsPercent(inputSize, outputSize);
  const primaryPath = outputPaths[0];
  const finderLabel = isMacOs() ? "Tampilkan di Finder" : "Tampilkan di Explorer";

  return (
    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-5 shadow-xs animate-in fade-in duration-200">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--success-soft)] text-[var(--success)] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">{title}</h3>
              {savedPct > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11.5px] font-semibold bg-[var(--success-soft)] text-[var(--success)]">
                  Hemat {savedPct}%
                </span>
              )}
              {hitTarget === true && (
                <span className="px-2 py-0.5 rounded-full text-[11.5px] font-medium bg-[var(--accent-soft)] text-[var(--accent)]">
                  Target ukuran tercapai
                </span>
              )}
              {hitTarget === false && (
                <span className="px-2 py-0.5 rounded-full text-[11.5px] font-medium bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  Kompresi maksimal
                </span>
              )}
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">{message}</p>

            <div className="flex flex-wrap items-center gap-2 mt-2.5 text-[12.5px]">
              {inputSize > 0 && (
                <>
                  <span className="text-[var(--text-tertiary)] line-through">
                    {formatBytes(inputSize)}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                </>
              )}
              <span className="font-semibold text-[var(--text-primary)]">
                {formatBytes(outputSize)}
              </span>
              {extraMeta && (
                <span className="text-[var(--text-tertiary)]">• {extraMeta}</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {primaryPath && (
            <>
              <button
                type="button"
                onClick={() => revealFile(primaryPath)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13px] font-medium bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
              >
                <FolderSearch className="w-4 h-4" />
                {finderLabel}
              </button>
              {outputPaths.length === 1 && (
                <button
                  type="button"
                  onClick={() => openOutputFile(primaryPath)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-medium border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Buka
                </button>
              )}
            </>
          )}
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Lagi
            </button>
          )}
        </div>
      </div>

      {outputPaths.length > 0 && (
        <div className="mt-3 pt-3 border-t border-[var(--border-hairline)] text-[11.5px] text-[var(--text-tertiary)] truncate">
          {outputPaths.length === 1
            ? `Disimpan ke: ${outputPaths[0]}`
            : `${outputPaths.length} file disimpan (contoh: ${outputPaths[0]})`}
        </div>
      )}
    </div>
  );
}
