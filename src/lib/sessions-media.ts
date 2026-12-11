import type { SessionAudioCapsuleViewItem } from "@/lib/audio-capsules";
import type { SessionVideoClipViewItem } from "@/lib/session-clips";
import type { SessionTranscriptSegment } from "@/lib/sessions";

export interface ClipPlaylistNav {
  currentIndex: number;
  total: number;
  prevClip: SessionVideoClipViewItem | null;
  nextClip: SessionVideoClipViewItem | null;
  positionLabel: string | undefined;
}

/**
 * Selecciona la cápsula de audio protagonista de una clase.
 * Prioriza las cápsulas generales de la sesión (`subtopicId === null`) ordenadas por `orderIndex`.
 */
export function pickPrimaryAudioCapsule(
  capsules?: SessionAudioCapsuleViewItem[] | null
): SessionAudioCapsuleViewItem | null {
  if (!capsules || capsules.length === 0) return null;

  const sorted = [...capsules].sort((a, b) => {
    const aGeneral = a.subtopicId ? 1 : 0;
    const bGeneral = b.subtopicId ? 1 : 0;
    if (aGeneral !== bGeneral) return aGeneral - bGeneral;
    return (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
  });

  return sorted[0] ?? null;
}

/**
 * Ordena los clips del profesor cronológicamente por segundo inicial y orden asignado.
 */
export function sortSessionClips(
  clips?: SessionVideoClipViewItem[] | null
): SessionVideoClipViewItem[] {
  if (!clips || clips.length === 0) return [];

  return [...clips].sort((a, b) => {
    const startDiff = (a.startSeconds ?? 0) - (b.startSeconds ?? 0);
    if (startDiff !== 0) return startDiff;
    const orderDiff = (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
    if (orderDiff !== 0) return orderDiff;
    return a.title.localeCompare(b.title);
  });
}

/**
 * Calcula los enlaces de navegación anterior/siguiente para el reproductor de clips.
 */
export function getClipPlaylistNav(
  clips: SessionVideoClipViewItem[],
  activeClipId: string | null
): ClipPlaylistNav {
  const total = clips.length;
  if (total === 0 || !activeClipId) {
    return {
      currentIndex: -1,
      total,
      prevClip: null,
      nextClip: null,
      positionLabel: undefined,
    };
  }

  const currentIndex = clips.findIndex((clip) => clip.id === activeClipId);
  if (currentIndex === -1) {
    return {
      currentIndex: -1,
      total,
      prevClip: null,
      nextClip: null,
      positionLabel: undefined,
    };
  }

  return {
    currentIndex,
    total,
    prevClip: currentIndex > 0 ? clips[currentIndex - 1] : null,
    nextClip: currentIndex < total - 1 ? clips[currentIndex + 1] : null,
    positionLabel: `Clip ${currentIndex + 1} de ${total}`,
  };
}

/**
 * Formatea la duración de una cápsula de audio de forma compacta para botones y tarjetas.
 */
export function formatCompactAudioDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "Audio";
  }

  const rounded = Math.round(seconds);
  if (rounded < 60) {
    return `${rounded} s`;
  }

  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  if (rem < 15) {
    return `${mins} min`;
  }

  return `${mins}:${String(rem).padStart(2, "0")}`;
}

/**
 * Filtra los segmentos de transcripción ocultando logística cuando no hay búsqueda activa.
 */
export function filterTranscriptSegmentsByQuery(
  segments: SessionTranscriptSegment[],
  query: string
): { segments: SessionTranscriptSegment[]; matchCount: number } {
  const cleanQuery = query.trim().toLowerCase();
  if (!cleanQuery) {
    return {
      segments: segments.filter((seg) => seg.kind !== "LOGISTICS"),
      matchCount: 0,
    };
  }

  const escaped = cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(escaped, "gi");
  const matched: SessionTranscriptSegment[] = [];
  let matchCount = 0;

  for (const seg of segments) {
    if (!seg.text.toLowerCase().includes(cleanQuery)) continue;
    matched.push(seg);
    matchCount += (seg.text.match(regex) || []).length;
  }

  return { segments: matched, matchCount };
}

export interface AlbumSessionInput {
  id: string;
  subjectId: string;
  title: string;
  date: Date | string;
  audioCapsules?: SessionAudioCapsuleViewItem[];
  videoClipsCount?: number;
  _count?: {
    videoClips?: number;
    audioCapsules?: number;
  };
  subject?: {
    id: string;
    name: string;
    emoji: string;
    color: string;
  };
}

export interface SubjectAlbumMeta {
  id: string;
  name: string;
  emoji: string;
  color: string;
}

export interface SubjectSessionAlbum<TSession extends AlbumSessionInput = AlbumSessionInput> {
  subjectId: string;
  subjectName: string;
  subjectEmoji: string;
  subjectColor: string;
  sessions: Array<TSession & { episodeNumber: number }>;
  sessionCount: number;
  audioCount: number;
  clipsCount: number;
  totalAudioSeconds: number;
  latestDate: Date | string;
  latestSessionTitle: string;
}

function toEpochMs(value: Date | string): number {
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Agrupa las sesiones de clase en álbumes separados por materia,
 * asignando número cronológico de episodio (1..N) y ordenando de más reciente a más antigua.
 */
export function buildSubjectSessionAlbums<TSession extends AlbumSessionInput>(
  sessions: TSession[],
  subjects: SubjectAlbumMeta[] = []
): Array<SubjectSessionAlbum<TSession>> {
  if (!sessions || sessions.length === 0) return [];

  const subjectMap = new Map<string, SubjectAlbumMeta>();
  for (const sub of subjects) {
    subjectMap.set(sub.id, sub);
  }

  const grouped = new Map<string, TSession[]>();
  for (const s of sessions) {
    const list = grouped.get(s.subjectId);
    if (list) list.push(s);
    else grouped.set(s.subjectId, [s]);
  }

  const albums: Array<SubjectSessionAlbum<TSession>> = [];

  for (const [subjectId, items] of grouped.entries()) {
    const meta = subjectMap.get(subjectId) ?? items[0]?.subject;
    const subjectName = meta?.name || "Materia";
    const subjectEmoji = meta?.emoji || "📚";
    const subjectColor = meta?.color || "#007AFF";

    // Orden cronológico ascendente para numerar episodios del 1 al N
    const asc = [...items].sort((a, b) => toEpochMs(a.date) - toEpochMs(b.date));
    const numberedDesc = asc
      .map((item, idx) => ({
        ...item,
        episodeNumber: idx + 1,
      }))
      .reverse();

    let audioCount = 0;
    let clipsCount = 0;
    let totalAudioSeconds = 0;

    for (const s of numberedDesc) {
      const primaryAudio = pickPrimaryAudioCapsule(s.audioCapsules);
      if (primaryAudio) {
        audioCount += 1;
        if (Number.isFinite(primaryAudio.durationSeconds) && primaryAudio.durationSeconds > 0) {
          totalAudioSeconds += primaryAudio.durationSeconds;
        }
      }
      clipsCount += Math.max(0, s.videoClipsCount ?? s._count?.videoClips ?? 0);
    }

    const latest = numberedDesc[0];

    albums.push({
      subjectId,
      subjectName,
      subjectEmoji,
      subjectColor,
      sessions: numberedDesc,
      sessionCount: numberedDesc.length,
      audioCount,
      clipsCount,
      totalAudioSeconds,
      latestDate: latest.date,
      latestSessionTitle: latest.title,
    });
  }

  albums.sort((a, b) => {
    const dateDiff = toEpochMs(b.latestDate) - toEpochMs(a.latestDate);
    if (dateDiff !== 0) return dateDiff;
    return a.subjectName.localeCompare(b.subjectName);
  });

  return albums;
}
