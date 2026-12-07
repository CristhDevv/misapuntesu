"use client";

import { useCallback, useEffect, useState } from "react";
import {
  OFFLINE_STATE_EVENT,
  OFFLINE_SYNC_COMPLETE_EVENT,
} from "@/lib/offline/db";
import {
  flushOfflineMutationQueue,
  getPendingOfflineMutationCount,
  type FlushOfflineSyncResult,
} from "@/lib/offline/sync-queue";

export interface UseOfflineStatusResult {
  mounted: boolean;
  isOnline: boolean;
  isOffline: boolean;
  pendingCount: number;
  isSyncing: boolean;
  lastSyncedAt: number | null;
  syncNow: () => Promise<FlushOfflineSyncResult>;
}

export function useOfflineStatus(): UseOfflineStatusResult {
  const [mounted, setMounted] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const refreshCount = useCallback(async () => {
    try {
      const count = await getPendingOfflineMutationCount();
      setPendingCount(count);
    } catch {
      // ignore idb errors
    }
  }, []);

  useEffect(() => {
    setMounted(true);
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    refreshCount();

    const handleOnline = () => {
      setIsOnline(true);
      refreshCount();
    };
    const handleOffline = () => {
      setIsOnline(false);
      refreshCount();
    };
    const handleStateChanged = () => {
      refreshCount();
    };
    const handleSyncComplete = () => {
      setLastSyncedAt(Date.now());
      refreshCount();
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener(OFFLINE_STATE_EVENT, handleStateChanged);
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, handleSyncComplete);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener(OFFLINE_STATE_EVENT, handleStateChanged);
      window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, handleSyncComplete);
    };
  }, [refreshCount]);

  const syncNow = useCallback(async (): Promise<FlushOfflineSyncResult> => {
    setIsSyncing(true);
    try {
      const result = await flushOfflineMutationQueue();
      if (result.applied > 0 || result.deduplicated > 0) {
        setLastSyncedAt(Date.now());
      }
      await refreshCount();
      return result;
    } finally {
      setIsSyncing(false);
    }
  }, [refreshCount]);

  return {
    mounted,
    isOnline: mounted ? isOnline : true,
    isOffline: mounted ? !isOnline : false,
    pendingCount: mounted ? pendingCount : 0,
    isSyncing: mounted ? isSyncing : false,
    lastSyncedAt: mounted ? lastSyncedAt : null,
    syncNow,
  };
}
