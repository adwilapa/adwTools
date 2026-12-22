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
import { GripVertical, Plus, RotateCw, Save, Trash2 } from "lucide-react";
import { DropZone } from "../components/shared/DropZone";
import { PageThumbnail } from "../components/shared/PageThumbnail";
import { ProgressOverlay } from "../components/shared/ProgressOverlay";
import { ResultCard } from "../components/shared/ResultCard";
import { useJobProgress } from "../hooks/useJobProgress";
import { formatBytes, joinPath, parentDir, stripExtension } from "../lib/format";
import {
  IMAGE_EXTENSIONS,
  buildPdfFromPages,
  inspectFiles,
  pickFiles,
  pickSavePdf,
} from "../lib/tauri";
import type { FileMeta, PdfOperationResult, ToolProps } from "../types/tools";

interface ImagePageItem {
  id: string;
  meta: FileMeta;
  rotation: number;
}

export function ImagesToPdfTool({ initialFiles, onConsumeInitialFiles }: ToolProps) {
  const [items, setItems] = useState<ImagePageItem[]>([]);
  const [pageSize, setPageSize] = useState<"a4_auto" | "a4_portrait" | "original">("a4_auto");
  const [marginPt, setMarginPt] = useState<number>(20);
  const [targetKb, setTargetKb] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PdfOperationResult | null>(null);

  const progress = useJobProgress(busy);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  const appendImages = useCallback((metas: FileMeta[]) => {
    const valid = metas.filter((m) => m.kind === "image");
    if (valid.length === 0) {
      setError("Pilih file gambar (JPG, PNG, WebP, HEIC).");
      return;
    }
    setError(null);
    setResult(null);
    setItems((prev) => [
      ...prev,
      ...valid.map((meta) => ({
        id: `${meta.path}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        meta,
        rotation: 0,
      })),
    ]);
  }, []);

  useEffect(() => {
    if (initialFiles.length > 0) {
      appendImages(initialFiles);
      onConsumeInitialFiles();
    }
  }, [initialFiles, appendImages, onConsumeInitialFiles]);

  const handleAddImages = async () => {
    try {
      const paths = await pickFiles({
        multiple: true,
        title: "Pilih Foto / Gambar",
        filters: [{ name: "Gambar", extensions: IMAGE_EXTENSIONS }],
      });
      if (paths.length === 0) return;
      const metas = await inspectFiles(paths);
      appendImages(metas);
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

  const handleExport = async () => {
    if (items.length === 0) return;
    setError(null);
    setResult(null);

    try {
      const first = items[0].meta;
      const defaultPath = joinPath(
        parentDir(first.path),
        `${stripExtension(first.name)}_pdf.pdf`
      );
      const outputPath = await pickSavePdf(defaultPath);
      if (!outputPath) return;

      setBusy(true);
      const res = await buildPdfFromPages({
        pages: items.map((i) => ({
          kind: "image",
          path: i.meta.path,
          pageNumber: null,
          rotation: i.rotation,
        })),
        outputPath,
        pageSize,
        marginPt,
        compressTargetKb: targetKb,
        jpegQuality: 88,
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
            Gambar ke PDF
          </h1>
          <p className="text-[13.5px] text-[var(--text-secondary)] mt-1">
            Ubah kumpulan foto berkas (JPG, PNG, WebP, HEIC dari iPhone) menjadi 1 dokumen PDF A4 rapi dan siap upload.
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleAddImages}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-medium border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[var(--accent)]" />
              Tambah Gambar
            </button>
            <button
              type="button"
              onClick={() => {
                setItems([]);
                setResult(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[13px] font-medium text-[var(--danger)] hover:bg-red-500/10 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              Kosongkan
            </button>
          </div>
        )}
      </header>

      {items.length === 0 ? (
        <DropZone
          title="Pilih atau jatuhkan foto / scan ke sini"
          subtitle="Bisa langsung dari HP (HEIC/JPG) atau screenshot PNG — geser urutan sesuka hati."
          acceptLabel="JPG, PNG, WebP, HEIC, BMP, TIFF"
          onPickFiles={handleAddImages}
        />
      ) : (
        <>
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                {items.length} foto ({formatBytes(items.reduce((a, b) => a + b.meta.sizeBytes, 0))})
              </span>

              <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
                <span>Kertas:</span>
                <select
                  value={pageSize}
                  onChange={(e) =>
                    setPageSize(e.target.value as "a4_auto" | "a4_portrait" | "original")
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[12.5px] outline-none"
                >
                  <option value="a4_auto">A4 Otomatis (Potret/Lanskap)</option>
                  <option value="a4_portrait">A4 Potret</option>
                  <option value="original">Sesuai Ukuran Asli</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
                <span>Margin:</span>
                <select
                  value={marginPt}
                  onChange={(e) => setMarginPt(Number(e.target.value))}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[12.5px] outline-none"
                >
                  <option value={0}>Tanpa Margin</option>
                  <option value={12}>Tipis</option>
                  <option value={24}>Normal</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
                <span>Target Ukuran:</span>
                <select
                  value={targetKb === null ? "" : String(targetKb)}
                  onChange={(e) =>
                    setTargetKb(e.target.value ? Number(e.target.value) : null)
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[12.5px] outline-none"
                >
                  <option value="">Kualitas Penuh</option>
                  <option value="500">≤ 500 KB</option>
                  <option value="1024">≤ 1 MB</option>
                  <option value="2048">≤ 2 MB</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleExport}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-[13.5px] font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer shadow-xs"
            >
              <Save className="w-4 h-4" />
              {busy ? "Membuat PDF..." : "Buat & Simpan PDF"}
            </button>
          </div>

          <ProgressOverlay visible={busy} progress={progress} fallbackLabel="Menyusun gambar ke PDF..." />

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-[13px] text-[var(--danger)]">
              {error}
            </div>
          )}

          {result && (
            <ResultCard
              title="PDF dari Gambar Selesai"
              message={result.message}
              inputSize={result.inputSize}
              outputSize={result.outputSize}
              outputPaths={result.outputPaths}
              hitTarget={result.hitTarget}
              extraMeta={`${result.pageCount} halaman`}
            />
          )}

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={items.map((i) => i.id)} strategy={rectSortingStrategy}>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                {items.map((item, idx) => (
                  <SortableImageCard
                    key={item.id}
                    item={item}
                    index={idx}
                    onRotate={() =>
                      setItems((prev) =>
                        prev.map((x) =>
                          x.id === item.id ? { ...x, rotation: (x.rotation + 90) % 360 } : x
                        )
                      )
                    }
                    onRemove={() =>
                      setItems((prev) => prev.filter((x) => x.id !== item.id))
                    }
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

function SortableImageCard({
  item,
  index,
  onRotate,
  onRemove,
}: {
  item: ImagePageItem;
  index: number;
  onRotate: () => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={[
        "group relative rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-2.5 flex flex-col gap-2",
        isDragging ? "z-30 shadow-xl ring-2 ring-[var(--accent)] opacity-90" : "hover:shadow-md",
      ].join(" ")}
    >
      <div className="flex items-center justify-between">
        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--bg-subtle)] text-[var(--text-primary)]">
          #{index + 1}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onRotate}
            title="Putar 90°"
            className="p-1 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            title="Hapus"
            className="p-1 rounded-md text-[var(--text-secondary)] hover:bg-red-500/10 hover:text-[var(--danger)] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div {...attributes} {...listeners} className="relative cursor-grab active:cursor-grabbing">
        <PageThumbnail
          kind="image"
          path={item.meta.path}
          rotation={item.rotation}
          className="h-44 w-full"
        />
        <div className="absolute bottom-1.5 right-1.5 p-1 rounded-md bg-black/45 text-white opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
          <GripVertical className="w-3.5 h-3.5" />
        </div>
      </div>

      <div className="px-0.5">
        <div className="text-[11.5px] font-medium text-[var(--text-primary)] truncate">
          {item.meta.name}
        </div>
        <div className="text-[10.5px] text-[var(--text-tertiary)]">
          {formatBytes(item.meta.sizeBytes)}
          {item.rotation !== 0 ? ` • ${item.rotation}°` : ""}
        </div>
      </div>
    </div>
  );
}
