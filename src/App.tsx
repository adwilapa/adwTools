import { useCallback, useEffect, useState } from "react";
import { UploadCloud } from "lucide-react";
import { CommandPalette } from "./components/layout/CommandPalette";
import { Sidebar } from "./components/layout/Sidebar";
import { useAppUpdater } from "./hooks/useAppUpdater";
import { useNativeDrop } from "./hooks/useNativeDrop";
import { useTheme } from "./hooks/useTheme";
import { isMacOs } from "./lib/format";
import { inspectFiles } from "./lib/tauri";
import { getToolById } from "./registry/toolRegistry";
import { HomeView } from "./tools/HomeView";
import { SettingsView } from "./tools/SettingsView";
import type { FileMeta, ToolId } from "./types/tools";

export default function App() {
  const { theme, setTheme } = useTheme();
  const updater = useAppUpdater();
  const [activeToolId, setActiveToolId] = useState<ToolId>("home");
  const [pendingFiles, setPendingFiles] = useState<FileMeta[]>([]);
  const [homeStagedFiles, setHomeStagedFiles] = useState<FileMeta[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const mac = isMacOs();

  // Cmd+K / Ctrl+K global shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleNavigate = useCallback((toolId: ToolId, files?: FileMeta[]) => {
    setDropError(null);
    if (files && files.length > 0) {
      setPendingFiles(files);
    } else {
      setPendingFiles([]);
    }
    setActiveToolId(toolId);
  }, []);

  const handleDropPaths = useCallback(
    async (paths: string[]) => {
      try {
        setDropError(null);
        const metas = await inspectFiles(paths);
        if (metas.length === 0) return;

        if (activeToolId === "home" || activeToolId === "settings") {
          setHomeStagedFiles(metas);
          if (activeToolId === "settings") {
            setActiveToolId("home");
          }
          return;
        }

        // Forward dropped files directly to the currently open tool
        setPendingFiles(metas);
      } catch (err) {
        setDropError(String(err));
      }
    },
    [activeToolId]
  );

  const { isDraggingOver } = useNativeDrop(handleDropPaths);

  const activeTool = getToolById(activeToolId);
  const consumePending = useCallback(() => setPendingFiles([]), []);

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Sidebar
        activeToolId={activeToolId}
        onSelectTool={(id) => handleNavigate(id)}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        updateStatus={updater.status}
        availableVersion={updater.availableVersion}
        onInstallUpdate={updater.installUpdate}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full relative">
        {/* Subtle draggable top window bar */}
        <div
          data-tauri-drag-region
          className={`h-10 shrink-0 flex items-center justify-between px-6 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 backdrop-blur-sm ${
            mac ? "" : ""
          }`}
        >
          <div className="text-[12.5px] font-medium text-[var(--text-secondary)] pointer-events-none truncate">
            {activeTool
              ? activeTool.title
              : activeToolId === "settings"
              ? "Pengaturan & Roadmap"
              : "Beranda & Smart Dropzone"}
          </div>
          <div className="text-[11.5px] text-[var(--text-tertiary)] pointer-events-none hidden sm:block">
            100% Offline • Drag &amp; Drop aktif
          </div>
        </div>

        {/* Main workspace content */}
        <main className="flex-1 overflow-y-auto px-6 py-6 sm:px-8 sm:py-7">
          <div className="max-w-5xl mx-auto">
            {dropError && (
              <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[13px] text-[var(--danger)]">
                {dropError}
              </div>
            )}

            {activeToolId === "home" && (
              <HomeView
                stagedFiles={homeStagedFiles}
                onSetStagedFiles={setHomeStagedFiles}
                onNavigate={handleNavigate}
              />
            )}

            {activeToolId === "settings" && (
              <SettingsView
                theme={theme}
                onChangeTheme={setTheme}
                updateStatus={updater.status}
                availableVersion={updater.availableVersion}
                updateError={updater.errorMsg}
                onCheckUpdate={() => updater.checkForUpdates(false)}
                onInstallUpdate={updater.installUpdate}
              />
            )}

            {activeTool && (
              <activeTool.component
                initialFiles={pendingFiles}
                onConsumeInitialFiles={consumePending}
                onNavigate={handleNavigate}
              />
            )}
          </div>
        </main>

        {/* Native window drag-over overlay */}
        {isDraggingOver && (
          <div className="absolute inset-0 z-40 bg-[var(--bg-canvas)]/80 backdrop-blur-xs flex items-center justify-center p-8 pointer-events-none">
            <div className="w-full max-w-md rounded-3xl border-2 border-dashed border-[var(--accent)] bg-[var(--accent-soft)] p-10 flex flex-col items-center text-center gap-3 shadow-xl">
              <div className="w-14 h-14 rounded-2xl bg-[var(--accent)] text-white flex items-center justify-center">
                <UploadCloud className="w-7 h-7" />
              </div>
              <div className="text-[17px] font-semibold text-[var(--text-primary)]">
                Lepaskan file di sini
              </div>
              <div className="text-[13px] text-[var(--text-secondary)]">
                {activeTool
                  ? `File akan langsung dimasukkan ke ${activeTool.shortTitle}`
                  : "ToolsKu akan menyarankan aksi yang paling sesuai"}
              </div>
            </div>
          </div>
        )}
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onSelect={(id) => handleNavigate(id)}
      />
    </div>
  );
}
