import { useCallback, useEffect, useState } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Copy,
  FilePlus2,
  Files,
  GripVertical,
  RotateCw,
  Save,
  Trash2,
} from "lucide-react";
import { DropZone } from "../components/shared/DropZone";
import { PageThumbnail } from "../components/shared/PageThumbnail";
import { ProgressOverlay } from "../components/shared/ProgressOverlay";
import { ResultCard } from "../components/shared/ResultCard";
import { useJobProgress } from "../hooks/useJobProgress";
import { formatBytes, joinPath, parentDir, stripExtension } from "../lib/format";
import {
  IMAGE_EXTENSIONS,
  PDF_EXTENSIONS,
  buildPdfFromPages,
  inspectFiles,
  pickFiles,
  pickSavePdf,
} from "../lib/tauri";
import type { FileMeta, PdfOperationResult, ToolProps } from "../types/tools";

interface WorkbenchItem {
  id: string;
  kind: "pdf_page" | "image";
  path: string;
  name: string;
  pageNumber: number | null;
  rotation: number;
}

function makeUid(): string {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function filesToItems(metas: FileMeta[]): WorkbenchItem[] {
  const next: WorkbenchItem[] = [];
  for (const meta of metas) {
    if (meta.kind === "pdf") {
      const count = Math.max(meta.pageCount ?? 1, 1);
      for (let p = 1; p <= count; p++) {
        next.push({
          id: makeUid(),
          kind: "pdf_page",
          path: meta.path,
          name: meta.name,
          pageNumber: p,
          rotation: 0,
        });
      }
    } else if (meta.kind === "image") {
      next.push({
        id: makeUid(),
        kind: "image",
        path: meta.path,
        name: meta.name,
        pageNumber: null,
        rotation: 0,
      });
    }
  }
  return next;
}

export function PdfWorkbenchTool({
  initialFiles,
  onConsumeInitialFiles,
}: ToolProps) {
  const [items, setItems] = useState<WorkbenchItem[]>([]);
  const [sourceSizeMap, setSourceSizeMap] = useState<Record<string, number>>({});
  const [pageSize, setPageSize] = useState<"a4_auto" | "a4_portrait" | "original">("a4_auto");
  const [targetKb, setTargetKb] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PdfOperationResult | null>(null);

  const progress = useJobProgress(busy);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  const appendMetas = useCallback((metas: FileMeta[]) => {
    const valid = metas.filter((m) => m.kind === "pdf" || m.kind === "image");
    if (valid.length === 0) {
      setError("Pilih file PDF atau gambar (JPG, PNG, WebP, HEIC).");
      return;
    }
    setError(null);
    setResult(null);
    setSourceSizeMap((prev) => {
      const copy = { ...prev };
      for (const m of valid) copy[m.path] = m.sizeBytes;
      return copy;
    });
    setItems((prev) => [...prev, ...filesToItems(valid)]);
  }, []);

  useEffect(() => {
    if (initialFiles.length > 0) {
      appendMetas(initialFiles);
      onConsumeInitialFiles();
    }
  }, [initialFiles, appendMetas, onConsumeInitialFiles]);

  const handleAddFiles = async () => {
    try {
      const paths = await pickFiles({
        multiple: true,
        title: "Tambah PDF atau Gambar",
        filters: [
          {
            name: "PDF & Gambar",
            extensions: [...PDF_EXTENSIONS, ...IMAGE_EXTENSIONS],
          },
        ],
      });
      if (paths.length === 0) return;
      const metas = await inspectFiles(paths);
      appendMetas(metas);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setItems((prev) => {
      const oldIdx = prev.findIndex((i) => i.id === active.id);
      const newIdx = prev.findIndex((i) => i.id === over.id);
      return oldIdx !== -1 && newIdx !== -1 ? arrayMove(prev, oldIdx, newIdx) : prev;
    });
  };

  const rotateItem = (id: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, rotation: (item.rotation + 90) % 360 } : item
      )
    );
  };

  const duplicateItem = (id: string) => {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.id === id);
      if (idx === -1) return prev;
      const clone = { ...prev[idx], id: makeUid() };
      const copy = [...prev];
      copy.splice(idx + 1, 0, clone);
      return copy;
    });
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const rotateAll = () => {
    setItems((prev) =>
      prev.map((item) => ({ ...item, rotation: (item.rotation + 90) % 360 }))
    );
  };

  const handleExport = async () => {
    if (items.length === 0) return;
    setError(null);
    setResult(null);

    try {
      const first = items[0];
      const defaultName = `${stripExtension(first.name)}_gabung.pdf`;
      const defaultPath = joinPath(parentDir(first.path), defaultName);
      const outputPath = await pickSavePdf(defaultPath);
      if (!outputPath) return;

      setBusy(true);
      const res = await buildPdfFromPages({
        pages: items.map((item) => ({
          kind: item.kind,
          path: item.path,
          pageNumber: item.pageNumber,
          rotation: item.rotation,
        })),
        outputPath,
        pageSize,
        marginPt: 20,
        compressTargetKb: targetKb,
        jpegQuality: 86,
      });
      setResult(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const totalUniqueSize = Object.entries(sourceSizeMap)
    .filter(([p]) => items.some((i) => i.path === p))
    .reduce((acc, [, size]) => acc + size, 0);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
            Gabung &amp; Atur PDF
          </h1>
          <p className="text-[13.5px] text-[var(--text-secondary)] mt-1">
            Campur PDF dan foto (JPG/PNG/HEIC), geser untuk atur urutan halaman, putar, hapus, lalu simpan jadi 1 PDF rapi.
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleAddFiles}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-medium border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <FilePlus2 className="w-4 h-4 text-[var(--accent)]" />
              Tambah File
            </button>
            <button
              type="button"
              onClick={rotateAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-medium border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
              Putar Semua
            </button>
            <button
              type="button"
              onClick={() => {
                setItems([]);
                setResult(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-medium text-[var(--danger)] hover:bg-red-500/10 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              Kosongkan
            </button>
          </div>
        )}
      </header>

      {items.length === 0 ? (
        <DropZone
          title="Jatuhkan file PDF atau gambar ke sini"
          subtitle="Bisa campur beberapa PDF, hasil scan JPG/PNG, atau foto HEIC dari iPhone sekaligus."
          acceptLabel="PDF, JPG, PNG, WebP, HEIC"
          onPickFiles={handleAddFiles}
        />
      ) : (
        <>
          {/* Options & Export Bar */}
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2 text-[13px]">
                <Files className="w-4 h-4 text-[var(--accent)]" />
                <span className="font-semibold text-[var(--text-primary)]">
                  {items.length} halaman
                </span>
                <span className="text-[var(--text-tertiary)]">
                  ({formatBytes(totalUniqueSize)})
                </span>
              </div>

              <div className="h-4 w-px bg-[var(--border-hairline)] hidden sm:block" />

              <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
                <span>Ukuran foto:</span>
                <select
                  value={pageSize}
                  onChange={(e) =>
                    setPageSize(e.target.value as "a4_auto" | "a4_portrait" | "original")
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[12.5px] outline-none"
                >
                  <option value="a4_auto">A4 Otomatis</option>
                  <option value="a4_portrait">A4 Potret</option>
                  <option value="original">Ukuran Asli</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
                <span>Kompres hasil:</span>
                <select
                  value={targetKb === null ? "" : String(targetKb)}
                  onChange={(e) =>
                    setTargetKb(e.target.value ? Number(e.target.value) : null)
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[12.5px] outline-none"
                >
                  <option value="">Tanpa kompresi tambahan</option>
                  <option value="500">Target ≤ 500 KB</option>
                  <option value="1024">Target ≤ 1 MB</option>
                  <option value="2048">Target ≤ 2 MB</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleExport}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-[13.5px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 transition-colors cursor-pointer shadow-xs"
            >
              <Save className="w-4 h-4" />
              {busy ? "Menyimpan..." : "Simpan PDF"}
            </button>
          </div>

          <ProgressOverlay visible={busy} progress={progress} fallbackLabel="Menyusun dokumen PDF..." />

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[13px] text-[var(--danger)]">
              {error}
            </div>
          )}

          {result && (
            <ResultCard
              title="PDF Gabungan Selesai"
              message={result.message}
              inputSize={result.inputSize}
              outputSize={result.outputSize}
              outputPaths={result.outputPaths}
              hitTarget={result.hitTarget}
              extraMeta={`${result.pageCount} halaman`}
            />
          )}

          {/* Sortable Visual Grid */}
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={items.map((i) => i.id)} strategy={rectSortingStrategy}>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                {items.map((item, idx) => (
                  <SortablePageCard
                    key={item.id}
                    item={item}
                    index={idx}
                    onRotate={() => rotateItem(item.id)}
                    onDuplicate={() => duplicateItem(item.id)}
                    onRemove={() => removeItem(item.id)}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </>
      )}
    </div>
  );
}

interface SortablePageCardProps {
  item: WorkbenchItem;
  index: number;
  onRotate: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
}

function SortablePageCard({
  item,
  index,
  onRotate,
  onDuplicate,
  onRemove,
}: SortablePageCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={[
        "group relative rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-2.5 flex flex-col gap-2 transition-shadow",
        isDragging ? "z-30 shadow-xl ring-2 ring-[var(--accent)] opacity-90" : "hover:shadow-md",
      ].join(" ")}
    >
      {/* Top bar with index + drag handle */}
      <div className="flex items-center justify-between gap-1">
        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--bg-subtle)] text-[var(--text-primary)] tabular-nums">
          #{index + 1}
        </span>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            title="Putar 90°"
            onClick={onRotate}
            className="p-1 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Duplikat halaman"
            onClick={onDuplicate}
            className="p-1 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Hapus"
            onClick={onRemove}
            className="p-1 rounded-md text-[var(--text-secondary)] hover:bg-red-500/10 hover:text-[var(--danger)] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Draggable Thumbnail */}
      <div
        {...attributes}
        {...listeners}
        className="relative cursor-grab active:cursor-grabbing"
      >
        <PageThumbnail
          kind={item.kind}
          path={item.path}
          pageNumber={item.pageNumber}
          rotation={item.rotation}
          className="h-44 w-full"
        />
        <div className="absolute bottom-1.5 right-1.5 p-1 rounded-md bg-black/45 text-white opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
          <GripVertical className="w-3.5 h-3.5" />
        </div>
      </div>

      <div className="px-0.5">
        <div className="text-[11.5px] font-medium text-[var(--text-primary)] truncate" title={item.name}>
          {item.name}
        </div>
        <div className="text-[10.5px] text-[var(--text-tertiary)]">
          {item.kind === "pdf_page" ? `Halaman ${item.pageNumber}` : "Gambar"}
          {item.rotation !== 0 ? ` • ${item.rotation}°` : ""}
        </div>
      </div>
    </div>
  );
}
