"use client";

import { openDB, type DBSchema, type IDBPDatabase } from "idb";

export const OFFLINE_STUDY_DB_NAME = "misapuntesu-study-offline";
export const OFFLINE_STUDY_DB_VERSION = 1;
export const AUDIO_CACHE_NAME = "misapuntesu-audio-v1";
export const OFFLINE_STATE_EVENT = "misapuntesu:offline-state-changed";
export const OFFLINE_SYNC_COMPLETE_EVENT = "misapuntesu:offline-sync-complete";

export type OfflineStudyItemKind =
  | "today_snapshot"
  | "session_breakdown"
  | "micro_checks"
  | "task_mission"
  | "remediation_capsule"
  | "study_topic"
  | "group_synthesis";

export type OfflineMutationType =
  | "TASK_STEP_TOGGLE"
  | "MICROCHECK_ATTEMPT"
  | "FRICTION_LOST"
  | "DRAFT_AUTOSAVE"
  | "CONCEPT_TOGGLE";

export interface StudyPackRecord {
  packKey: string;
  scope: "subject" | "week";
  subjectId: string;
  unitLabel?: string | null;
  title: string;
  estimatedBytes: number;
  audioBytes: number;
  textBytes: number;
  audioIds: string[];
  itemKeys: string[];
  textOnly: boolean;
  downloadedAt: number;
  updatedAt: number;
  versionHash: string;
  status: "ready" | "stale" | "partial";
}

export interface StudyItemRecord<T = unknown> {
  itemKey: string;
  packKey: string;
  subjectId: string;
  kind: OfflineStudyItemKind;
  payload: T;
  updatedAt: number;
}

export interface LocalDraftRecord {
  taskId: string;
  content: string;
  approachSummary?: string;
  status?: "DRAFT" | "SUBMITTED";
  galleryOptIn?: boolean;
  galleryAttribution?: "ANONYMOUS" | "FIRST_NAME";
  updatedAt: number;
  syncedAt: number | null;
  pendingSync: boolean;
}

export interface OfflineMutationRecord {
  idempotencyKey: string;
  type: OfflineMutationType;
  payload: Record<string, unknown>;
  createdAt: number;
  retryCount: number;
  nextRetryAt: number;
  status: "pending" | "syncing" | "failed_permanent";
  lastError?: string;
}

export interface OfflineStudySchema extends DBSchema {
  study_packs: {
    key: string;
    value: StudyPackRecord;
    indexes: {
      by_subjectId: string;
      by_updatedAt: number;
    };
  };
  study_items: {
    key: string;
    value: StudyItemRecord;
    indexes: {
      by_packKey: string;
      by_subjectId: string;
      by_kind: OfflineStudyItemKind;
    };
  };
  drafts_local: {
    key: string;
    value: LocalDraftRecord;
    indexes: {
      by_updatedAt: number;
    };
  };
  mutation_queue: {
    key: string;
    value: OfflineMutationRecord;
    indexes: {
      by_status: OfflineMutationRecord["status"];
      by_createdAt: number;
    };
  };
}

let dbPromise: Promise<IDBPDatabase<OfflineStudySchema>> | null = null;

export function getOfflineStudyDb(): Promise<IDBPDatabase<OfflineStudySchema>> | null {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return null;
  }
  if (!dbPromise) {
    dbPromise = openDB<OfflineStudySchema>(OFFLINE_STUDY_DB_NAME, OFFLINE_STUDY_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("study_packs")) {
          const packStore = db.createObjectStore("study_packs", { keyPath: "packKey" });
          packStore.createIndex("by_subjectId", "subjectId", { unique: false });
          packStore.createIndex("by_updatedAt", "updatedAt", { unique: false });
        }
        if (!db.objectStoreNames.contains("study_items")) {
          const itemStore = db.createObjectStore("study_items", { keyPath: "itemKey" });
          itemStore.createIndex("by_packKey", "packKey", { unique: false });
          itemStore.createIndex("by_subjectId", "subjectId", { unique: false });
          itemStore.createIndex("by_kind", "kind", { unique: false });
        }
        if (!db.objectStoreNames.contains("drafts_local")) {
          const draftStore = db.createObjectStore("drafts_local", { keyPath: "taskId" });
          draftStore.createIndex("by_updatedAt", "updatedAt", { unique: false });
        }
        if (!db.objectStoreNames.contains("mutation_queue")) {
          const queueStore = db.createObjectStore("mutation_queue", {
            keyPath: "idempotencyKey",
          });
          queueStore.createIndex("by_status", "status", { unique: false });
          queueStore.createIndex("by_createdAt", "createdAt", { unique: false });
        }
      },
    });
  }
  return dbPromise;
}

export function emitOfflineStateChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OFFLINE_STATE_EVENT));
}

export async function clearOfflineStudyDb(): Promise<void> {
  const db = getOfflineStudyDb();
  if (!db) return;
  const conn = await db;
  const tx = conn.transaction(
    ["study_packs", "study_items", "drafts_local", "mutation_queue"],
    "readwrite"
  );
  await Promise.all([
    tx.objectStore("study_packs").clear(),
    tx.objectStore("study_items").clear(),
    tx.objectStore("drafts_local").clear(),
    tx.objectStore("mutation_queue").clear(),
    tx.done,
  ]);
  if ("caches" in window) {
    await caches.delete(AUDIO_CACHE_NAME).catch(() => {});
  }
  emitOfflineStateChanged();
}
