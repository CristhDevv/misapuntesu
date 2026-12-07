import { normalizeExternalKey } from "./study-plan";

export interface SessionVideoClipViewItem {
  id: string;
  sessionId: string;
  subjectId: string;
  studyTopicId: string | null;
  externalKey: string | null;
  topicIndex: number | null;
  topicTitle: string;
  title: string;
  summary: string;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  orderIndex: number;
  hasThumbnail: boolean;
  mimeType: string;
  fileSizeBytes: number | null;
  sessionTitle?: string | null;
}

export function formatClipSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatClipRange(startSeconds: number, endSeconds: number): string {
  const s = Math.max(0, Math.floor(Number(startSeconds) || 0));
  const e = Math.max(s, Math.floor(Number(endSeconds) || 0));
  return `${formatClipSeconds(s)} – ${formatClipSeconds(e)}`;
}

export function normalizeClipExternalKey(raw?: string | null): string | null {
  return normalizeExternalKey(raw);
}

export function validateClipMimeType(raw?: string | null): "video/mp4" | "video/webm" {
  const normalized = String(raw || "")
    .trim()
    .toLowerCase();
  return normalized === "video/webm" ? "video/webm" : "video/mp4";
}

export function validateThumbnailMimeType(
  raw?: string | null
): "image/jpeg" | "image/webp" | "image/png" {
  const normalized = String(raw || "")
    .trim()
    .toLowerCase();
  if (normalized === "image/webp") return "image/webp";
  if (normalized === "image/png") return "image/png";
  return "image/jpeg";
}

export function isSafeExternalClipUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function normalizeMatchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function matchClipsForSessionTopic(
  clips: SessionVideoClipViewItem[],
  topicIndex: number,
  topicTitle: string,
  startMinute?: number,
  endMinute?: number
): SessionVideoClipViewItem[] {
  if (!clips || clips.length === 0) return [];
  const normTopic = normalizeMatchText(topicTitle);

  const matched = clips.filter((clip) => {
    if (clip.topicIndex !== null && clip.topicIndex === topicIndex) {
      return true;
    }

    const normClipTopic = normalizeMatchText(clip.topicTitle || clip.title);
    if (normTopic.length >= 4 && normClipTopic.length >= 4) {
      if (normClipTopic === normTopic) return true;
      if (
        normClipTopic.length >= 6 &&
        normTopic.length >= 6 &&
        (normTopic.includes(normClipTopic) || normClipTopic.includes(normTopic))
      ) {
        return true;
      }
    }

    if (clip.topicIndex === null && startMinute !== undefined) {
      const startBound = Math.max(0, startMinute * 60 - 15);
      const endBound =
        endMinute !== undefined && endMinute > startMinute
          ? endMinute * 60 + 15
          : (startMinute + 15) * 60 + 15;
      if (clip.startSeconds >= startBound && clip.startSeconds <= endBound) {
        return true;
      }
    }

    return false;
  });

  const seen = new Set<string>();
  return matched
    .filter((c) => {
      if (seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    })
    .sort((a, b) => a.orderIndex - b.orderIndex || a.startSeconds - b.startSeconds);
}

export function toSessionVideoClipViewItem(row: {
  id: string;
  sessionId: string;
  subjectId: string;
  studyTopicId: string | null;
  externalKey: string | null;
  topicIndex: number | null;
  topicTitle: string;
  title: string;
  summary: string;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  orderIndex: number;
  thumbnailPath: string | null;
  mimeType: string;
  fileSizeBytes: number | null;
  session?: { title: string } | null;
}): SessionVideoClipViewItem {
  return {
    id: row.id,
    sessionId: row.sessionId,
    subjectId: row.subjectId,
    studyTopicId: row.studyTopicId,
    externalKey: row.externalKey,
    topicIndex: row.topicIndex,
    topicTitle: row.topicTitle,
    title: row.title,
    summary: row.summary,
    startSeconds: row.startSeconds,
    endSeconds: row.endSeconds,
    durationSeconds: row.durationSeconds,
    orderIndex: row.orderIndex,
    hasThumbnail: Boolean(row.thumbnailPath),
    mimeType: row.mimeType,
    fileSizeBytes: row.fileSizeBytes,
    ...(row.session ? { sessionTitle: row.session.title } : {}),
  };
}
