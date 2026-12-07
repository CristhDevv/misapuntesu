"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { OFFLINE_STATE_EVENT, type StudyPackRecord } from "@/lib/offline/db";
import {
  buildOfflinePackKey,
  type PackBreakdownEstimate,
} from "@/lib/offline/pack-estimator";
import {
  downloadOfflineStudyPack,
  getOfflinePackState,
  previewOfflinePackEstimate,
  removeOfflineStudyPack,
  type OfflineDownloadProgress,
  type OfflinePackPayload,
} from "@/lib/offline/pack-manager";

export interface UseOfflinePackOptions {
  subjectId: string;
  unitLabel?: string | null;
}

export interface UseOfflinePackResult {
  mounted: boolean;
  packKey: string;
  isDownloaded: boolean;
  pack: StudyPackRecord | null;
  itemCount: number;
  audioCachedCount: number;
  isEstimating: boolean;
  isDownloading: boolean;
  progress: OfflineDownloadProgress | null;
  estimate: PackBreakdownEstimate | null;
  manifest: OfflinePackPayload | null;
  error: string | null;
  loadEstimate: (textOnly?: boolean) => Promise<void>;
  download: (options?: { textOnly?: boolean }) => Promise<StudyPackRecord | null>;
  cancelDownload: () => void;
  remove: () => Promise<void>;
  refreshState: () => Promise<void>;
}

export function useOfflinePack(
  options: UseOfflinePackOptions
): UseOfflinePackResult {
  const { subjectId, unitLabel = null } = options;
  const packKey = buildOfflinePackKey(subjectId, unitLabel);

  const [mounted, setMounted] = useState(false);
  const [isDownloaded, setIsDownloaded] = useState(false);
  const [pack, setPack] = useState<StudyPackRecord | null>(null);
  const [itemCount, setItemCount] = useState(0);
  const [audioCachedCount, setAudioCachedCount] = useState(0);
  const [isEstimating, setIsEstimating] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [progress, setProgress] = useState<OfflineDownloadProgress | null>(null);
  const [estimate, setEstimate] = useState<PackBreakdownEstimate | null>(null);
  const [manifest, setManifest] = useState<OfflinePackPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const refreshState = useCallback(async () => {
    try {
      const state = await getOfflinePackState(packKey);
      setIsDownloaded(state.isDownloaded);
      setPack(state.pack);
      setItemCount(state.itemCount);
      setAudioCachedCount(state.audioCachedCount);
    } catch {
      // ignore idb read errors
    }
  }, [packKey]);

  useEffect(() => {
    setMounted(true);
    refreshState();

    const handleStateChange = () => {
      refreshState();
    };

    window.addEventListener(OFFLINE_STATE_EVENT, handleStateChange);
    return () => {
      window.removeEventListener(OFFLINE_STATE_EVENT, handleStateChange);
      abortRef.current?.abort();
    };
  }, [refreshState]);

  const loadEstimate = useCallback(
    async (textOnly = false) => {
      setIsEstimating(true);
      setError(null);
      try {
        const res = await previewOfflinePackEstimate({
          subjectId,
          unitLabel,
          textOnly,
        });
        setManifest(res.manifest);
        setEstimate(res.estimate);
      } catch (err) {
        setError((err as Error).message || "No se pudo estimar el tamaño del paquete.");
      } finally {
        setIsEstimating(false);
      }
    },
    [subjectId, unitLabel]
  );

  const download = useCallback(
    async (opts?: { textOnly?: boolean }): Promise<StudyPackRecord | null> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsDownloading(true);
      setError(null);
      setProgress({
        phase: "manifest",
        completed: 0,
        total: 1,
        currentTitle: "Preparando paquete...",
      });

      try {
        const saved = await downloadOfflineStudyPack({
          subjectId,
          unitLabel,
          textOnly: opts?.textOnly,
          signal: controller.signal,
          onProgress: (p) => setProgress(p),
        });
        await refreshState();
        return saved;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") {
          setError("Descarga cancelada.");
        } else {
          setError((err as Error).message || "No se pudo completar la descarga.");
        }
        return null;
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setIsDownloading(false);
      }
    },
    [subjectId, unitLabel, refreshState]
  );

  const cancelDownload = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const remove = useCallback(async () => {
    setError(null);
    await removeOfflineStudyPack(packKey);
    await refreshState();
  }, [packKey, refreshState]);

  return {
    mounted,
    packKey,
    isDownloaded: mounted ? isDownloaded : false,
    pack: mounted ? pack : null,
    itemCount: mounted ? itemCount : 0,
    audioCachedCount: mounted ? audioCachedCount : 0,
    isEstimating,
    isDownloading,
    progress,
    estimate,
    manifest,
    error,
    loadEstimate,
    download,
    cancelDownload,
    remove,
    refreshState,
  };
}
