import { useEffect, useState } from "react";
import { FileText, ImageIcon } from "lucide-react";
import { renderPdfPageThumbnail } from "../../lib/pdfThumbnails";
import { getImageThumbnailUrl } from "../../lib/tauri";

interface PageThumbnailProps {
  kind: "pdf_page" | "image";
  path: string;
  pageNumber?: number | null;
  rotation?: number;
  className?: string;
}

export function PageThumbnail({
  kind,
  path,
  pageNumber,
  rotation = 0,
  className = "",
}: PageThumbnailProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrlToRevoke: string | null = null;
    setFailed(false);

    async function load() {
      try {
        if (kind === "pdf_page") {
          const dataUrl = await renderPdfPageThumbnail(path, pageNumber ?? 1, 220);
          if (active) setSrc(dataUrl);
        } else {
          const url = await getImageThumbnailUrl(path, 260);
          objectUrlToRevoke = url;
          if (active) setSrc(url);
        }
      } catch {
        if (active) setFailed(true);
      }
    }

    load();
    return () => {
      active = false;
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
    };
  }, [kind, path, pageNumber]);

  const normalizedRot = ((rotation % 360) + 360) % 360;

  return (
    <div
      className={`relative flex items-center justify-center bg-[var(--bg-subtle)] overflow-hidden rounded-lg ${className}`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt=""
          draggable={false}
          className="max-w-full max-h-full object-contain transition-transform duration-200 shadow-xs"
          style={{
            transform: normalizedRot ? `rotate(${normalizedRot}deg)` : undefined,
          }}
        />
      ) : (
        <div className="flex flex-col items-center justify-center text-[var(--text-tertiary)] gap-1 p-3">
          {kind === "pdf_page" ? (
            <FileText className="w-7 h-7 opacity-60" />
          ) : (
            <ImageIcon className="w-7 h-7 opacity-60" />
          )}
          <span className="text-[10.5px]">
            {failed ? "Preview gagal" : "Memuat..."}
          </span>
        </div>
      )}
    </div>
  );
}
