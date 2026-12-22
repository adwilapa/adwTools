import { ArrowDownCircle, Home, Search, Settings, Sparkles } from "lucide-react";
import type { UpdateStatus } from "../../hooks/useAppUpdater";
import { isMacOs } from "../../lib/format";
import { getToolsByCategory } from "../../registry/toolRegistry";
import type { ToolId } from "../../types/tools";

interface SidebarProps {
  activeToolId: ToolId;
  onSelectTool: (id: ToolId) => void;
  onOpenCommandPalette: () => void;
  updateStatus: UpdateStatus;
  availableVersion: string | null;
  onInstallUpdate: () => void;
}

export function Sidebar({
  activeToolId,
  onSelectTool,
  onOpenCommandPalette,
  updateStatus,
  availableVersion,
  onInstallUpdate,
}: SidebarProps) {
  const mac = isMacOs();
  const pdfTools = getToolsByCategory("pdf");
  const imageTools = getToolsByCategory("image");

  return (
    <aside className="w-[248px] shrink-0 h-full flex flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)]">
      {/* Top window drag & macOS traffic light clearance */}
      <div
        data-tauri-drag-region
        className={`flex items-center justify-between px-4 pb-3 ${
          mac ? "pt-10" : "pt-4"
        }`}
      >
        <div className="flex items-center gap-2.5 pointer-events-none">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#0A84FF] to-[#0051B3] flex items-center justify-center shadow-xs">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div>
            <div className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)] leading-none">
              ToolsKu
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5 leading-none">
              Offline Studio
            </div>
          </div>
        </div>
      </div>

      {/* Spotlight search trigger */}
      <div className="px-3 mb-3">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/80 text-[12.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
            Cari tool...
          </span>
          <kbd className="px-1.5 py-0.5 rounded text-[10.5px] font-medium bg-[var(--bg-subtle)] text-[var(--text-tertiary)] border border-[var(--border-hairline)]">
            {mac ? "⌘K" : "Ctrl K"}
          </kbd>
        </button>
      </div>

      {/* Navigation items */}
      <nav className="flex-1 overflow-y-auto px-2.5 space-y-5">
        <div>
          <SidebarButton
            active={activeToolId === "home"}
            onClick={() => onSelectTool("home")}
            icon={<Home className="w-4 h-4" />}
            label="Beranda & Dropzone"
          />
        </div>

        <div>
          <div className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
            Dokumen & PDF
          </div>
          <div className="space-y-0.5">
            {pdfTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <SidebarButton
                  key={tool.id}
                  active={activeToolId === tool.id}
                  onClick={() => onSelectTool(tool.id)}
                  icon={<Icon className="w-4 h-4" />}
                  label={tool.shortTitle}
                  badge={tool.badge}
                />
              );
            })}
          </div>
        </div>

        <div>
          <div className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
            Gambar & Foto
          </div>
          <div className="space-y-0.5">
            {imageTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <SidebarButton
                  key={tool.id}
                  active={activeToolId === tool.id}
                  onClick={() => onSelectTool(tool.id)}
                  icon={<Icon className="w-4 h-4" />}
                  label={tool.shortTitle}
                  badge={tool.badge}
                />
              );
            })}
          </div>
        </div>
      </nav>

      {/* Footer / Update banner & Settings */}
      <div className="p-2.5 border-t border-[var(--border-hairline)] space-y-2">
        {(updateStatus === "available" || updateStatus === "downloading") &&
          availableVersion && (
            <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-2.5 space-y-2">
              <div className="text-[12px] font-semibold text-[var(--text-primary)] leading-tight">
                ToolsKu v{availableVersion} tersedia
              </div>
              <button
                type="button"
                disabled={updateStatus === "downloading"}
                onClick={onInstallUpdate}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-60 cursor-pointer"
              >
                <ArrowDownCircle className="w-3.5 h-3.5" />
                {updateStatus === "downloading" ? "Mengunduh..." : "Update Sekarang"}
              </button>
            </div>
          )}

        <SidebarButton
          active={activeToolId === "settings"}
          onClick={() => onSelectTool("settings")}
          icon={<Settings className="w-4 h-4" />}
          label="Pengaturan & Update"
        />
      </div>
    </aside>
  );
}

interface SidebarButtonProps {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badge?: string;
}

function SidebarButton({ active, onClick, icon, label, badge }: SidebarButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer",
        active
          ? "bg-[var(--accent)] text-white shadow-xs"
          : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]",
      ].join(" ")}
    >
      <span className="flex items-center gap-2.5 min-w-0">
        <span className={active ? "text-white" : "text-[var(--text-secondary)]"}>
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </span>
      {badge && (
        <span
          className={[
            "px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0",
            active
              ? "bg-white/20 text-white"
              : "bg-[var(--bg-subtle)] text-[var(--text-tertiary)]",
          ].join(" ")}
        >
          {badge}
        </span>
      )}
    </button>
  );
}
