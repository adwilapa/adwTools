import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { ProgressEvent } from "../types/tools";

export function useJobProgress(active: boolean) {
  const [progress, setProgress] = useState<ProgressEvent | null>(null);

  useEffect(() => {
    if (!active) {
      setProgress(null);
      return;
    }

    let unlisten: (() => void) | undefined;
    let mounted = true;

    listen<ProgressEvent>("toolsku:progress", (event) => {
      if (mounted) {
        setProgress(event.payload);
      }
    })
      .then((fn) => {
        if (mounted) unlisten = fn;
        else fn();
      })
      .catch(() => {});

    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, [active]);

  return progress;
}
