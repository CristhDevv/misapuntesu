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
