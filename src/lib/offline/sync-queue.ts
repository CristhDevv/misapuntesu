"use client";

import {
  emitOfflineStateChanged,
  getOfflineStudyDb,
  type OfflineMutationRecord,
  type OfflineMutationType,
} from "./db";

export const OFFLINE_SYNC_TAG = "misapuntesu-offline-sync";
const MAX_RETRY_COUNT = 5;

export interface EnqueueOfflineMutationInput {
  idempotencyKey: string;
  type: OfflineMutationType;
  payload: Record<string, unknown>;
}

export interface FlushOfflineSyncResult {
  applied: number;
  deduplicated: number;
  remaining: number;
  errors: string[];
}

interface SyncManagerLike {
  register: (tag: string) => Promise<void>;
}

let inFlightFlush: Promise<FlushOfflineSyncResult> | null = null;
let listenersAttached = false;

async function registerBackgroundSyncTag(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const syncMgr = (reg as ServiceWorkerRegistration & { sync?: SyncManagerLike }).sync;
    if (syncMgr && typeof syncMgr.register === "function") {
      await syncMgr.register(OFFLINE_SYNC_TAG);
    }
  } catch {
    // Safari / navegadores sin Background Sync API usan fallback con online/visibilitychange
  }
}

export async function enqueueOfflineMutation(
  input: EnqueueOfflineMutationInput
): Promise<OfflineMutationRecord | null> {
  const db = getOfflineStudyDb();
  if (!db) return null;
  const conn = await db;

  const existing = await conn.get("mutation_queue", input.idempotencyKey);
  if (existing && existing.status !== "failed_permanent") {
    return existing;
  }

  const now = Date.now();
  const record: OfflineMutationRecord = {
    idempotencyKey: input.idempotencyKey,
    type: input.type,
    payload: input.payload,
    createdAt: now,
    retryCount: 0,
    nextRetryAt: now,
    status: "pending",
  };

  await conn.put("mutation_queue", record);
  emitOfflineStateChanged();

  await registerBackgroundSyncTag();

  if (typeof navigator !== "undefined" && navigator.onLine) {
    flushOfflineMutationQueue().catch(() => {});
  }

  return record;
}

export async function getPendingOfflineMutationCount(): Promise<number> {
  const db = getOfflineStudyDb();
  if (!db) return 0;
  const conn = await db;
  const all = await conn.getAll("mutation_queue");
  return all.filter((item) => item.status === "pending" || item.status === "syncing").length;
}

async function runFlushInternal(): Promise<FlushOfflineSyncResult> {
  const db = getOfflineStudyDb();
  if (!db) {
    return { applied: 0, deduplicated: 0, remaining: 0, errors: [] };
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const remaining = await getPendingOfflineMutationCount();
    return { applied: 0, deduplicated: 0, remaining, errors: [] };
  }

  const conn = await db;
  const now = Date.now();
  const allItems = await conn.getAll("mutation_queue");
  const dueItems = allItems
    .filter((item) => item.status === "pending" && item.nextRetryAt <= now)
    .sort((a, b) => a.createdAt - b.createdAt);

  if (dueItems.length === 0) {
    const remaining = allItems.filter(
      (item) => item.status === "pending" || item.status === "syncing"
    ).length;
    return { applied: 0, deduplicated: 0, remaining, errors: [] };
  }

  // Marcar como syncing
  const markTx = conn.transaction("mutation_queue", "readwrite");
  for (const item of dueItems) {
    markTx.store.put({ ...item, status: "syncing" });
  }
  await markTx.done;
  emitOfflineStateChanged();

  try {
    const res = await fetch("/api/offline/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        mutations: dueItems.map((item) => ({
          clientMutationId: item.idempotencyKey,
          type: item.type,
          payload: item.payload,
        })),
      }),
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      const msg = errJson.error || `Error de sincronización (${res.status})`;
      const isAuthOrServer = res.status === 401 || res.status >= 500;
      const updateTx = conn.transaction("mutation_queue", "readwrite");
      for (const item of dueItems) {
        const nextRetry = item.retryCount + 1;
        const failedPermanent = !isAuthOrServer && nextRetry >= MAX_RETRY_COUNT;
        const backoffMs = Math.min(300_000, 5000 * Math.pow(2, item.retryCount));
        updateTx.store.put({
          ...item,
          retryCount: nextRetry,
          nextRetryAt: Date.now() + backoffMs,
          status: failedPermanent ? "failed_permanent" : "pending",
          lastError: msg,
        });
      }
      await updateTx.done;
      emitOfflineStateChanged();
      const remaining = await getPendingOfflineMutationCount();
      return { applied: 0, deduplicated: 0, remaining, errors: [msg] };
    }

    const result = (await res.json()) as {
      applied?: number;
      deduplicated?: number;
      errors?: Array<{ clientMutationId: string; error: string }>;
    };

    const errorMap = new Map<string, string>();
    for (const err of result.errors || []) {
      if (err?.clientMutationId) {
        errorMap.set(err.clientMutationId, err.error || "Error al sincronizar");
      }
    }

    const syncedDraftTaskIds: string[] = [];
    const settleTx = conn.transaction("mutation_queue", "readwrite");
    for (const item of dueItems) {
      const itemErr = errorMap.get(item.idempotencyKey);
      if (itemErr) {
        const nextRetry = item.retryCount + 1;
        settleTx.store.put({
          ...item,
          retryCount: nextRetry,
          nextRetryAt: Date.now() + Math.min(300_000, 5000 * Math.pow(2, item.retryCount)),
          status: nextRetry >= MAX_RETRY_COUNT ? "failed_permanent" : "pending",
          lastError: itemErr,
        });
      } else {
        settleTx.store.delete(item.idempotencyKey);
        if (item.type === "DRAFT_AUTOSAVE" && typeof item.payload?.taskId === "string") {
          syncedDraftTaskIds.push(item.payload.taskId);
        }
      }
    }
    await settleTx.done;

    if (syncedDraftTaskIds.length > 0) {
      const draftTx = conn.transaction("drafts_local", "readwrite");
      for (const taskId of syncedDraftTaskIds) {
        const draft = await draftTx.store.get(taskId);
        if (draft) {
          await draftTx.store.put({
            ...draft,
            pendingSync: false,
            syncedAt: Date.now(),
          });
        }
      }
      await draftTx.done;
    }

    emitOfflineStateChanged();
    const remaining = await getPendingOfflineMutationCount();
    return {
      applied: Number(result.applied || 0),
      deduplicated: Number(result.deduplicated || 0),
      remaining,
      errors: Array.from(errorMap.values()),
    };
  } catch (err) {
    const msg = (err as Error).message || "Sin conexión para sincronizar";
    const revertTx = conn.transaction("mutation_queue", "readwrite");
    for (const item of dueItems) {
      const nextRetry = item.retryCount + 1;
      const backoffMs = Math.min(300_000, 5000 * Math.pow(2, item.retryCount));
      revertTx.store.put({
        ...item,
        retryCount: nextRetry,
        nextRetryAt: Date.now() + backoffMs,
        status: "pending",
        lastError: msg,
      });
    }
    await revertTx.done;
    emitOfflineStateChanged();
    const remaining = await getPendingOfflineMutationCount();
    return { applied: 0, deduplicated: 0, remaining, errors: [msg] };
  }
}

export function flushOfflineMutationQueue(): Promise<FlushOfflineSyncResult> {
  if (!inFlightFlush) {
    inFlightFlush = runFlushInternal().finally(() => {
      inFlightFlush = null;
    });
  }
  return inFlightFlush;
}

export function initOfflineSyncListeners(): () => void {
  if (typeof window === "undefined" || listenersAttached) {
    return () => {};
  }
  listenersAttached = true;

  const handleOnline = () => {
    flushOfflineMutationQueue().catch(() => {});
  };

  const handleVisibility = () => {
    if (document.visibilityState === "visible" && navigator.onLine) {
      flushOfflineMutationQueue().catch(() => {});
    }
  };

  window.addEventListener("online", handleOnline);
  document.addEventListener("visibilitychange", handleVisibility);

  if (navigator.onLine) {
    flushOfflineMutationQueue().catch(() => {});
  }

  return () => {
    window.removeEventListener("online", handleOnline);
    document.removeEventListener("visibilitychange", handleVisibility);
    listenersAttached = false;
  };
}
