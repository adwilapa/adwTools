import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Home, Search, Settings } from "lucide-react";
import { TOOLS } from "../../registry/toolRegistry";
import type { ToolId } from "../../types/tools";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelect: (id: ToolId) => void;
}

interface PaletteItem {
  id: ToolId;
  title: string;
  description: string;
  keywords: string[];
  icon: React.ComponentType<{ className?: string }>;
}

export function CommandPalette({ open, onClose, onSelect }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const allItems: PaletteItem[] = useMemo(
    () => [
      {
        id: "home",
        title: "Beranda & Smart Dropzone",
        description: "Jatuhkan file apa saja untuk rekomendasi aksi cepat",
        keywords: ["home", "beranda", "drop", "awal"],
        icon: Home,
      },
      ...TOOLS.map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        keywords: t.keywords,
        icon: t.icon,
      })),
      {
        id: "settings",
        title: "Pengaturan & Roadmap",
        description: "Tema tampilan (Terang/Gelap/Sistem) dan rencana fitur berikutnya",
        keywords: ["settings", "tema", "dark", "light", "pengaturan"],
        icon: Settings,
      },
    ],
    []
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords.some((kw) => kw.toLowerCase().includes(q))
    );
  }, [allItems, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) =>
        filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === "Enter" && filtered[selectedIndex]) {
      e.preventDefault();
      onSelect(filtered[selectedIndex].id);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 bg-black/35 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border-hairline)]">
          <Search className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ketik nama tool (mis. kompres, gabung, heic, pas foto)..."
            className="w-full bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded text-[11px] text-[var(--text-tertiary)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-[var(--text-tertiary)]">
              Tidak ada tool yang cocok dengan &ldquo;{query}&rdquo;
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    onSelect(item.id);
                    onClose();
                  }}
                  className={[
                    "w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer",
                    selected
                      ? "bg-[var(--accent)] text-white"
                      : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]",
                  ].join(" ")}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={[
                        "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
                        selected
                          ? "bg-white/20 text-white"
                          : "bg-[var(--bg-subtle)] text-[var(--accent)]",
                      ].join(" ")}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium truncate">
                        {item.title}
                      </div>
                      <div
                        className={[
                          "text-[12px] truncate",
                          selected ? "text-white/80" : "text-[var(--text-secondary)]",
                        ].join(" ")}
                      >
                        {item.description}
                      </div>
                    </div>
                  </div>
                  <ArrowRight
                    className={`w-4 h-4 shrink-0 ${
                      selected ? "opacity-100" : "opacity-0"
                    }`}
                  />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
