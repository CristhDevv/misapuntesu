import {
  AUDIO_CAPSULES_BUCKET,
  MAX_AUDIO_CAPSULE_BYTES,
  sanitizeStorageFileName,
} from "@/lib/supabase-storage";
import { normalizeExternalKey } from "@/lib/study-plan";

export { AUDIO_CAPSULES_BUCKET, MAX_AUDIO_CAPSULE_BYTES };

export const AUDIO_CAPSULE_ALLOWED_BASE_MIMES = [
  "audio/ogg",
  "audio/opus",
  "audio/webm",
  "audio/mpeg",
  "audio/mp4",
] as const;

export type AllowedAudioBaseMime = (typeof AUDIO_CAPSULE_ALLOWED_BASE_MIMES)[number];

export interface SessionAudioCapsuleViewItem {
  id: string;
  sessionId: string;
  subtopicId: string | null;
  subjectId: string;
  cohortId: string | null;
  externalKey: string | null;
  title: string;
  summary: string;
  storageBucket: string;
  storagePath: string;
  mimeType: string;
  bitrateKbps: number | null;
  durationSeconds: number;
  fileSizeBytes: number;
  sha256Hash: string | null;
  orderIndex: number;
  streamUrl: string;
}

export function normalizeAudioCapsuleExternalKey(raw?: string | null): string | null {
  return normalizeExternalKey(raw);
}

/**
 * Extracts and validates the base MIME type against the private audio-capsule allowlist.
 * Preserves codec parameters such as `audio/ogg; codecs=opus` when the base MIME is allowed.
 */
export function normalizeAudioCapsuleMimeType(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  const baseMime = trimmed.split(";")[0]?.trim() || "";
  if (!AUDIO_CAPSULE_ALLOWED_BASE_MIMES.includes(baseMime as AllowedAudioBaseMime)) {
    return null;
  }

  return trimmed.slice(0, 100);
}

export function isAllowedAudioCapsuleMime(raw?: string | null): boolean {
  return normalizeAudioCapsuleMimeType(raw) !== null;
}

export function validateAudioCapsuleSize(fileSizeBytes: number): {
  ok: boolean;
  error?: string;
} {
  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0) {
    return { ok: false, error: "El tamaño de la audio-cápsula debe ser mayor a 0 bytes." };
  }
  if (fileSizeBytes > MAX_AUDIO_CAPSULE_BYTES) {
    return {
      ok: false,
      error: `La audio-cápsula excede el límite máximo de ${formatAudioBytesCompact(MAX_AUDIO_CAPSULE_BYTES)}.`,
    };
  }
  return { ok: true };
}

export function buildAudioCapsuleStoragePath(params: {
  cohortId?: string | null;
  userId?: string | null;
  sessionId: string;
  externalKey?: string | null;
  fileName: string;
  timestampMs?: number;
}): string {
  const scopeSegment = params.cohortId
    ? `cohorts/${params.cohortId.replace(/[^a-zA-Z0-9_-]/g, "")}`
    : `users/${(params.userId || "shared").replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const cleanSessionId = params.sessionId.replace(/[^a-zA-Z0-9_-]/g, "");
  const cleanKey = normalizeAudioCapsuleExternalKey(params.externalKey) || "capsule";
  const safeFile = sanitizeStorageFileName(params.fileName || "capsule.ogg");
  const stamp = params.timestampMs ?? Date.now();
  return `${scopeSegment}/sessions/${cleanSessionId}/${cleanKey}_${stamp}_${safeFile}`;
}

export function isSafeAudioStoragePath(storagePath: string, sessionId?: string): boolean {
  if (!storagePath || typeof storagePath !== "string") return false;
  const trimmed = storagePath.trim();
  if (!trimmed || trimmed.startsWith("/") || trimmed.includes("..") || trimmed.includes("\\")) {
    return false;
  }
  if (sessionId && !trimmed.includes(`/${sessionId}/`)) {
    return false;
  }
  return true;
}

export function formatAudioBytesCompact(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${safe} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export function estimateAudioCapsulesDownloadBytes(
  capsules: Array<{ fileSizeBytes: number }>
): { count: number; totalBytes: number; formatted: string } {
  const totalBytes = capsules.reduce(
    (sum, item) => sum + Math.max(0, Number(item.fileSizeBytes) || 0),
    0
  );
  return {
    count: capsules.length,
    totalBytes,
    formatted: formatAudioBytesCompact(totalBytes),
  };
}

export function toSessionAudioCapsuleViewItem(row: {
  id: string;
  sessionId: string;
  subtopicId: string | null;
  subjectId: string;
  cohortId: string | null;
  externalKey: string | null;
  title: string;
  summary: string;
  storageBucket: string;
  storagePath: string;
  mimeType: string;
  bitrateKbps: number | null;
  durationSeconds: number;
  fileSizeBytes: number;
  sha256Hash: string | null;
  orderIndex: number;
}): SessionAudioCapsuleViewItem {
  return {
    id: row.id,
    sessionId: row.sessionId,
    subtopicId: row.subtopicId,
    subjectId: row.subjectId,
    cohortId: row.cohortId,
    externalKey: row.externalKey,
    title: row.title,
    summary: row.summary,
    storageBucket: row.storageBucket,
    storagePath: row.storagePath,
    mimeType: row.mimeType,
    bitrateKbps: row.bitrateKbps,
    durationSeconds: row.durationSeconds,
    fileSizeBytes: row.fileSizeBytes,
    sha256Hash: row.sha256Hash,
    orderIndex: row.orderIndex,
    streamUrl: `/api/audio-capsules/${encodeURIComponent(row.id)}/stream`,
  };
}
