"use client";

import {
  AUDIO_CACHE_NAME,
  emitOfflineStateChanged,
  getOfflineStudyDb,
  type LocalDraftRecord,
  type OfflineStudyItemKind,
  type StudyItemRecord,
  type StudyPackRecord,
} from "./db";
import {
  buildOfflinePackKey,
  estimatePackBreakdown,
  type PackBreakdownEstimate,
} from "./pack-estimator";

export interface OfflineAudioCapsuleMeta {
  id: string;
  sessionId: string;
  subtopicId: string | null;
  subjectId: string;
  title: string;
  summary: string;
  mimeType: string;
  bitrateKbps: number | null;
  durationSeconds: number;
  fileSizeBytes: number;
  sha256Hash: string | null;
  orderIndex: number;
  streamUrl: string;
}

export interface OfflinePackPayload {
  packKey: string;
  packVersionHash: string;
  estimatedTextBytes: number;
  estimatedAudioBytes: number;
  totalEstimatedBytes: number;
  subject: {
    id: string;
    name: string;
    emoji: string;
    color: string;
    teacherName: string | null;
    defaultRoom: string | null;
    cohortId: string | null;
  };
  topics: Array<{
    id: string;
    subjectId: string;
    unitLabel: string;
    orderIndex: number;
    title: string;
    learningOutcome: string;
    description: string;
    estimatedMinutes: number | null;
    masteryStatus: string;
  }>;
  sessions: Array<{
    id: string;
    subjectId: string;
    title: string;
    date: string;
    durationSeconds: number;
    summaryBullets: string[];
    subtopics: Array<{
      id: string;
      sessionId: string;
      studyTopicId: string | null;
      orderIndex: number;
      title: string;
      plainSummary: string;
      keyTakeaways: string[];
      startSeconds: number | null;
      endSeconds: number | null;
      estimatedMinutes: number | null;
      microChecks: Array<{
        id: string;
        subtopicId: string;
        orderIndex: number;
        prompt: string;
        options: Array<{ id: string; text: string }>;
        correctOptionId: string;
        explanation: string;
      }>;
    }>;
    audioCapsules: OfflineAudioCapsuleMeta[];
    remediationCapsules: Array<{
      id: string;
      subtopicId: string | null;
      studyTopicId: string | null;
      title: string;
      explanationMarkdown: string;
      workedAnalogy: string;
      quickCheckJson: string;
      triggerFrictionPct: number;
    }>;
  }>;
  tasks: Array<{
    id: string;
    subjectId: string;
    title: string;
    type: string;
    dueDate: string;
    dueTime: string;
    dueAtUtc: string | null;
    description: string;
    estimatedMinutes: number | null;
    isCompleted: boolean;
    steps: Array<{ id: string; title: string }>;
    completedStepIds: string[];
    rubric: Array<{
      id: string;
      title: string;
      weightPct: number;
      plainMeaning: string;
      mustHaveChecklist: string[];
    }>;
    survivalBlocks: Array<{
      id: string;
      title: string;
      minutes: number;
      mode: "OFFLINE_PAPEL" | "ONLINE_PC";
      materials: string[];
      checklist: string[];
      criterionIds: string[];
    }>;
    groupSynthesis?: {
      sourceDraftCount: number;
      commonApproaches: string[];
      commonMistakes: string[];
      synthesisMarkdown: string;
      analogousExampleMarkdown: string;
    } | null;
  }>;
}

export interface OfflineDownloadProgress {
  phase: "manifest" | "items" | "audio" | "done";
  completed: number;
  total: number;
  currentTitle?: string;
}

export interface OfflinePackState {
  packKey: string;
  isDownloaded: boolean;
  pack: StudyPackRecord | null;
  itemCount: number;
  audioCachedCount: number;
}

export async function getAvailableStorageQuotaBytes(): Promise<number | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
    return null;
  }
  try {
    const est = await navigator.storage.estimate();
    if (typeof est.quota === "number" && typeof est.usage === "number") {
      return Math.max(0, est.quota - est.usage);
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchOfflinePackManifest(params: {
  subjectId: string;
  unitLabel?: string | null;
  signal?: AbortSignal;
}): Promise<OfflinePackPayload> {
  const qs = new URLSearchParams({ subjectId: params.subjectId });
  if (params.unitLabel && params.unitLabel.trim()) {
    qs.set("unitLabel", params.unitLabel.trim());
  }
  const res = await fetch(`/api/offline/pack?${qs.toString()}`, {
    method: "GET",
    cache: "no-store",
    credentials: "include",
    signal: params.signal,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      err.error || "No se pudo consultar el paquete de estudio sin conexión."
    );
  }

  return (await res.json()) as OfflinePackPayload;
}

export async function previewOfflinePackEstimate(params: {
  subjectId: string;
  unitLabel?: string | null;
  textOnly?: boolean;
  signal?: AbortSignal;
}): Promise<{ manifest: OfflinePackPayload; estimate: PackBreakdownEstimate }> {
  const [manifest, availableQuotaBytes] = await Promise.all([
    fetchOfflinePackManifest(params),
    getAvailableStorageQuotaBytes(),
  ]);

  const audioCapsules = manifest.sessions.flatMap((s) => s.audioCapsules);
  const estimate = estimatePackBreakdown({
    textBytes: manifest.estimatedTextBytes,
    audioCapsules,
    textOnly: params.textOnly,
    availableQuotaBytes,
  });

  return { manifest, estimate };
}

function getCanonicalAudioUrl(capsuleId: string): string {
  const path = `/api/audio-capsules/${encodeURIComponent(capsuleId)}/stream`;
  if (typeof window !== "undefined") {
    return `${window.location.origin}${path}`;
  }
  return path;
}

async function cacheAudioCapsuleOffline(
  capsule: OfflineAudioCapsuleMeta,
  signal?: AbortSignal
): Promise<boolean> {
  if (typeof window === "undefined" || !("caches" in window)) {
    return false;
  }

  const canonicalUrl = getCanonicalAudioUrl(capsule.id);
  const downloadEndpoint = `${canonicalUrl}?download=1`;

  const res = await fetch(downloadEndpoint, {
    method: "GET",
    credentials: "include",
    redirect: "follow",
    signal,
  });

  if (!res.ok) {
    throw new Error(`No se pudo descargar la audio-cápsula "${capsule.title}".`);
  }

  const contentType = (res.headers.get("Content-Type") || "").toLowerCase();
  let audioBlob: Blob;
  let resolvedMime = capsule.mimeType || "audio/ogg";

  if (contentType.includes("application/json")) {
    const json = (await res.json()) as { signedUrl?: string; mimeType?: string };
    if (!json.signedUrl) {
      throw new Error(`La audio-cápsula "${capsule.title}" no tiene archivo disponible.`);
    }
    const signedRes = await fetch(json.signedUrl, { method: "GET", signal });
    if (!signedRes.ok) {
      throw new Error(`Error descargando el audio "${capsule.title}".`);
    }
    audioBlob = await signedRes.blob();
    resolvedMime = json.mimeType || audioBlob.type || resolvedMime;
  } else {
    audioBlob = await res.blob();
    resolvedMime = contentType || audioBlob.type || resolvedMime;
  }

  const cache = await caches.open(AUDIO_CACHE_NAME);
  const cachedResponse = new Response(audioBlob, {
    status: 200,
    statusText: "OK",
    headers: {
      "Content-Type": resolvedMime,
      "Content-Length": String(audioBlob.size),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=31536000",
    },
  });

  await cache.put(canonicalUrl, cachedResponse);
  return true;
}

export async function downloadOfflineStudyPack(params: {
  subjectId: string;
  unitLabel?: string | null;
  textOnly?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: OfflineDownloadProgress) => void;
}): Promise<StudyPackRecord> {
  const db = getOfflineStudyDb();
  if (!db) {
    throw new Error("El almacenamiento sin conexión no está disponible en este entorno.");
  }

  params.onProgress?.({
    phase: "manifest",
    completed: 0,
    total: 1,
    currentTitle: "Preparando contenidos de la materia...",
  });

  const { manifest, estimate } = await previewOfflinePackEstimate({
    subjectId: params.subjectId,
    unitLabel: params.unitLabel,
    textOnly: params.textOnly,
    signal: params.signal,
  });

  if (estimate.exceedsQuota) {
    throw new Error(
      `Espacio insuficiente en el dispositivo para descargar ${estimate.formattedTotal}. Prueba con "Solo texto (ahorro)".`
    );
  }

  const packKey = manifest.packKey || buildOfflinePackKey(params.subjectId, params.unitLabel);
  const now = Date.now();
  const itemsToStore: StudyItemRecord[] = [];

  for (const topic of manifest.topics) {
    itemsToStore.push({
      itemKey: `study_topic:${topic.id}`,
      packKey,
      subjectId: manifest.subject.id,
      kind: "study_topic",
      payload: topic,
      updatedAt: now,
    });
  }

  const uniqueAudioCapsulesMap = new Map<string, OfflineAudioCapsuleMeta>();

  for (const session of manifest.sessions) {
    itemsToStore.push({
      itemKey: `session_breakdown:${session.id}`,
      packKey,
      subjectId: manifest.subject.id,
      kind: "session_breakdown",
      payload: session,
      updatedAt: now,
    });

    for (const subtopic of session.subtopics) {
      if (subtopic.microChecks.length > 0) {
        itemsToStore.push({
          itemKey: `micro_checks:${subtopic.id}`,
          packKey,
          subjectId: manifest.subject.id,
          kind: "micro_checks",
          payload: {
            subtopicId: subtopic.id,
            sessionId: session.id,
            subjectId: manifest.subject.id,
            title: subtopic.title,
            microChecks: subtopic.microChecks,
          },
          updatedAt: now,
        });
      }
    }

    for (const remediation of session.remediationCapsules) {
      itemsToStore.push({
        itemKey: `remediation_capsule:${remediation.id}`,
        packKey,
        subjectId: manifest.subject.id,
        kind: "remediation_capsule",
        payload: remediation,
        updatedAt: now,
      });
    }

    for (const audio of session.audioCapsules) {
      uniqueAudioCapsulesMap.set(audio.id, audio);
    }
  }

  for (const task of manifest.tasks) {
    itemsToStore.push({
      itemKey: `task_mission:${task.id}`,
      packKey,
      subjectId: manifest.subject.id,
      kind: "task_mission",
      payload: task,
      updatedAt: now,
    });

    if (task.groupSynthesis) {
      itemsToStore.push({
        itemKey: `group_synthesis:${task.id}`,
        packKey,
        subjectId: manifest.subject.id,
        kind: "group_synthesis",
        payload: {
          taskId: task.id,
          ...task.groupSynthesis,
        },
        updatedAt: now,
      });
    }
  }

  itemsToStore.push({
    itemKey: `today_snapshot:${manifest.subject.id}`,
    packKey,
    subjectId: manifest.subject.id,
    kind: "today_snapshot",
    payload: {
      subject: manifest.subject,
      unitLabel: params.unitLabel?.trim() || null,
      pendingTasksCount: manifest.tasks.filter((t) => !t.isCompleted).length,
      totalTopicsCount: manifest.topics.length,
      sessionsCount: manifest.sessions.length,
      updatedAt: now,
    },
    updatedAt: now,
  });

  params.onProgress?.({
    phase: "items",
    completed: 1,
    total: 1,
    currentTitle: "Guardando apuntes, micro-checks y rúbricas...",
  });

  const conn = await db;
  const tx = conn.transaction("study_items", "readwrite");
  await Promise.all([
    ...itemsToStore.map((item) => tx.store.put(item)),
    tx.done,
  ]);

  const audioList = Array.from(uniqueAudioCapsulesMap.values());
  const cachedAudioIds: string[] = [];
  let audioFailure = false;

  if (!params.textOnly && audioList.length > 0) {
    for (let i = 0; i < audioList.length; i += 1) {
      if (params.signal?.aborted) {
        throw new DOMException("Descarga cancelada por el estudiante.", "AbortError");
      }
      const capsule = audioList[i];
      params.onProgress?.({
        phase: "audio",
        completed: i,
        total: audioList.length,
        currentTitle: capsule.title,
      });

      try {
        const cached = await cacheAudioCapsuleOffline(capsule, params.signal);
        if (cached) {
          cachedAudioIds.push(capsule.id);
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") {
          throw err;
        }
        audioFailure = true;
      }
    }
  }

  const title = params.unitLabel?.trim()
    ? `${manifest.subject.name} · ${params.unitLabel.trim()}`
    : manifest.subject.name;

  const packRecord: StudyPackRecord = {
    packKey,
    scope: params.unitLabel?.trim() ? "week" : "subject",
    subjectId: manifest.subject.id,
    unitLabel: params.unitLabel?.trim() || null,
    title,
    estimatedBytes: estimate.totalBytes,
    audioBytes: estimate.selectedAudioBytes,
    textBytes: estimate.textBytes,
    audioIds: cachedAudioIds,
    itemKeys: itemsToStore.map((i) => i.itemKey),
    textOnly: Boolean(params.textOnly),
    downloadedAt: now,
    updatedAt: now,
    versionHash: manifest.packVersionHash,
    status: audioFailure ? "partial" : "ready",
  };

  await conn.put("study_packs", packRecord);
  params.onProgress?.({
    phase: "done",
    completed: audioList.length,
    total: audioList.length,
    currentTitle: "Listo para estudiar sin conexión",
  });
  emitOfflineStateChanged();

  return packRecord;
}

export async function removeOfflineStudyPack(packKey: string): Promise<void> {
  const db = getOfflineStudyDb();
  if (!db) return;
  const conn = await db;

  const pack = await conn.get("study_packs", packKey);
  if (!pack) return;

  const allPacks = await conn.getAll("study_packs");
  const otherPacks = allPacks.filter((p) => p.packKey !== packKey);
  const retainedAudioIds = new Set(otherPacks.flatMap((p) => p.audioIds || []));
  const retainedItemKeys = new Set(otherPacks.flatMap((p) => p.itemKeys || []));

  const itemsInPack = await conn.getAllFromIndex("study_items", "by_packKey", packKey);
  const tx = conn.transaction(["study_packs", "study_items"], "readwrite");
  for (const item of itemsInPack) {
    if (!retainedItemKeys.has(item.itemKey)) {
      tx.objectStore("study_items").delete(item.itemKey);
    }
  }
  tx.objectStore("study_packs").delete(packKey);
  await tx.done;

  if (typeof window !== "undefined" && "caches" in window && pack.audioIds.length > 0) {
    const cache = await caches.open(AUDIO_CACHE_NAME).catch(() => null);
    if (cache) {
      await Promise.all(
        pack.audioIds
          .filter((id) => !retainedAudioIds.has(id))
          .map((id) => cache.delete(getCanonicalAudioUrl(id)).catch(() => false))
      );
    }
  }

  emitOfflineStateChanged();
}

export async function getOfflinePackState(packKey: string): Promise<OfflinePackState> {
  const db = getOfflineStudyDb();
  if (!db) {
    return {
      packKey,
      isDownloaded: false,
      pack: null,
      itemCount: 0,
      audioCachedCount: 0,
    };
  }

  const conn = await db;
  const pack = (await conn.get("study_packs", packKey)) ?? null;
  if (!pack) {
    return {
      packKey,
      isDownloaded: false,
      pack: null,
      itemCount: 0,
      audioCachedCount: 0,
    };
  }

  return {
    packKey,
    isDownloaded: true,
    pack,
    itemCount: pack.itemKeys.length,
    audioCachedCount: pack.audioIds.length,
  };
}

export async function listOfflineStudyPacks(): Promise<StudyPackRecord[]> {
  const db = getOfflineStudyDb();
  if (!db) return [];
  const conn = await db;
  const packs = await conn.getAll("study_packs");
  return packs.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getOfflineStudyItemsByKind<T = unknown>(
  kind: OfflineStudyItemKind
): Promise<Array<StudyItemRecord<T>>> {
  const db = getOfflineStudyDb();
  if (!db) return [];
  const conn = await db;
  return (await conn.getAllFromIndex("study_items", "by_kind", kind)) as Array<
    StudyItemRecord<T>
  >;
}

export async function getOfflineStudyItem<T = unknown>(
  itemKey: string
): Promise<StudyItemRecord<T> | null> {
  const db = getOfflineStudyDb();
  if (!db) return null;
  const conn = await db;
  return ((await conn.get("study_items", itemKey)) as StudyItemRecord<T>) ?? null;
}

export async function isAudioCapsuleCachedOffline(capsuleId: string): Promise<boolean> {
  if (typeof window === "undefined" || !("caches" in window)) return false;
  try {
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const match = await cache.match(getCanonicalAudioUrl(capsuleId));
    return Boolean(match);
  } catch {
    return false;
  }
}

export async function saveLocalDraftOffline(params: {
  taskId: string;
  content: string;
  approachSummary?: string;
  status?: "DRAFT" | "SUBMITTED";
  galleryOptIn?: boolean;
  galleryAttribution?: "ANONYMOUS" | "FIRST_NAME";
}): Promise<LocalDraftRecord | null> {
  const db = getOfflineStudyDb();
  if (!db) return null;
  const conn = await db;
  const existing = await conn.get("drafts_local", params.taskId);
  const record: LocalDraftRecord = {
    taskId: params.taskId,
    content: params.content,
    approachSummary: params.approachSummary ?? existing?.approachSummary ?? "",
    status: params.status ?? existing?.status ?? "DRAFT",
    galleryOptIn: params.galleryOptIn ?? existing?.galleryOptIn ?? false,
    galleryAttribution:
      params.galleryAttribution ?? existing?.galleryAttribution ?? "ANONYMOUS",
    updatedAt: Date.now(),
    syncedAt: existing?.syncedAt ?? null,
    pendingSync: true,
  };
  await conn.put("drafts_local", record);
  emitOfflineStateChanged();
  return record;
}

export async function getLocalDraftOffline(
  taskId: string
): Promise<LocalDraftRecord | null> {
  const db = getOfflineStudyDb();
  if (!db) return null;
  const conn = await db;
  return (await conn.get("drafts_local", taskId)) ?? null;
}
