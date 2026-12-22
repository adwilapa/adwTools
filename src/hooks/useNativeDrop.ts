import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";

export function useNativeDrop(onDropPaths: (paths: string[]) => void) {
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const callbackRef = useRef(onDropPaths);
  callbackRef.current = onDropPaths;

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let mounted = true;

    async function setup() {
      try {
        const webview = getCurrentWebview();
        const fn = await webview.onDragDropEvent((event) => {
          if (!mounted) return;
          if (event.payload.type === "enter" || event.payload.type === "over") {
            setIsDraggingOver(true);
          } else if (event.payload.type === "leave") {
            setIsDraggingOver(false);
          } else if (event.payload.type === "drop") {
            setIsDraggingOver(false);
            if (event.payload.paths && event.payload.paths.length > 0) {
              callbackRef.current(event.payload.paths);
            }
          }
        });
        if (mounted) {
          unlisten = fn;
        } else {
          fn();
        }
      } catch {
        // Ignore if running outside Tauri webview
      }
    }

    setup();
    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, []);

  return { isDraggingOver };
}
