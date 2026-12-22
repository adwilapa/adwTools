import { FolderOpen, Upload } from "lucide-react";

interface DropZoneProps {
  title: string;
  subtitle: string;
  acceptLabel: string;
  onPickFiles: () => void;
  compact?: boolean;
  isDragging?: boolean;
}

export function DropZone({
  title,
  subtitle,
  acceptLabel,
  onPickFiles,
  compact = false,
  isDragging = false,
}: DropZoneProps) {
  return (
    <button
      type="button"
      onClick={onPickFiles}
      className={[
        "group w-full text-left rounded-2xl border border-dashed transition-all duration-200 cursor-pointer",
        compact ? "px-5 py-4" : "px-8 py-12",
        isDragging
          ? "border-[var(--accent)] bg-[var(--accent-soft)] scale-[1.005]"
          : "border-[var(--border-strong)] bg-[var(--bg-subtle)]/55 hover:border-[var(--accent)]/60 hover:bg-[var(--bg-subtle)]",
      ].join(" ")}
    >
      <div
        className={
          compact
            ? "flex items-center justify-between gap-4"
            : "flex flex-col items-center text-center gap-3.5"
        }
      >
        <div
          className={[
            "flex items-center justify-center rounded-2xl transition-colors",
            compact ? "w-10 h-10 shrink-0" : "w-14 h-14",
            isDragging
              ? "bg-[var(--accent)] text-white"
              : "bg-[var(--bg-elevated)] text-[var(--accent)] shadow-xs border border-[var(--border-hairline)] group-hover:scale-105 transition-transform",
          ].join(" ")}
        >
          <Upload className={compact ? "w-5 h-5" : "w-6 h-6"} />
        </div>

        <div className={compact ? "flex-1 min-w-0" : "max-w-md"}>
          <div className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
            {title}
          </div>
          <div className="text-[13px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
            {subtitle}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13px] font-medium bg-[var(--accent)] text-white shadow-xs group-hover:bg-[var(--accent-hover)] transition-colors">
            <FolderOpen className="w-3.5 h-3.5" />
            Pilih File
          </span>
          {!compact && (
            <span className="text-[12px] text-[var(--text-tertiary)] hidden sm:inline">
              {acceptLabel}
            </span>
          )}
        </div>
      </div>

      {compact && (
        <div className="text-[11.5px] text-[var(--text-tertiary)] mt-2 pl-14">
          {acceptLabel}
        </div>
      )}
    </button>
  );
}
