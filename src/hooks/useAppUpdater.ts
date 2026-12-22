import { useCallback, useEffect, useState } from "react";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "up-to-date"
  | "error";

export function useAppUpdater() {
  const [status, setStatus] = useState<UpdateStatus>("idle");
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [updateHandle, setUpdateHandle] = useState<Update | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const checkForUpdates = useCallback(async (silent = true) => {
    setStatus("checking");
    setErrorMsg(null);
    try {
      const update = await check();
      if (update) {
        setUpdateHandle(update);
        setAvailableVersion(update.version);
        setStatus("available");
      } else {
        setUpdateHandle(null);
        setAvailableVersion(null);
        setStatus(silent ? "idle" : "up-to-date");
      }
    } catch (err) {
      if (silent) {
        setStatus("idle");
      } else {
        setStatus("error");
        setErrorMsg(String(err));
      }
    }
  }, []);

  const installUpdate = useCallback(async () => {
    if (!updateHandle) return;
    setStatus("downloading");
    setErrorMsg(null);
    try {
      await updateHandle.downloadAndInstall();
      await relaunch();
    } catch (err) {
      setStatus("error");
      setErrorMsg(String(err));
    }
  }, [updateHandle]);

  useEffect(() => {
    const timer = setTimeout(() => {
      checkForUpdates(true);
    }, 3000);
    return () => clearTimeout(timer);
  }, [checkForUpdates]);

  return {
    status,
    availableVersion,
    errorMsg,
    checkForUpdates,
    installUpdate,
  };
}
