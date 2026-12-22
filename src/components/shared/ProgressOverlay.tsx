import { Loader2 } from "lucide-react";
import type { ProgressEvent } from "../../types/tools";

interface ProgressOverlayProps {
  visible: boolean;
  progress: ProgressEvent | null;
  fallbackLabel?: string;
}

export function ProgressOverlay({
  visible,
  progress,
  fallbackLabel = "Sedang memproses...",
}: ProgressOverlayProps) {
  if (!visible) return null;

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.current / progress.total) * 100))
      : null;

  return (
    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 shadow-xs">
      <div className="flex items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin shrink-0" />
          <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
            {progress?.detail || fallbackLabel}
          </span>
        </div>
        {pct !== null && (
          <span className="text-[12px] font-semibold text-[var(--text-secondary)] tabular-nums">
            {pct}%
          </span>
        )}
      </div>
      <div className="h-1.5 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
          style={{ width: pct !== null ? `${pct}%` : "45%" }}
        />
      </div>
    </div>
  );
}
