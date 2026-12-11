"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Calendar,
  ChevronDown,
  ChevronLeft,
  Clock,
  FileText,
  Film,
  Play,
  Search,
  Trash2,
  Volume2,
} from "lucide-react";
import { formatDate } from "@/lib/utils";
import {
  formatClipRange,
  formatClipSeconds,
  type SessionVideoClipViewItem,
} from "@/lib/session-clips";
import type { SessionAudioCapsuleViewItem } from "@/lib/audio-capsules";
import type { SessionSubtopicViewItem } from "@/lib/academic/micro-checks";
import {
  buildTranscriptSegments,
  formatSessionDuration,
  formatTimestampLabel,
  parseSessionSummary,
  parseSessionTopics,
} from "@/lib/sessions";
import {
  filterTranscriptSegmentsByQuery,
  getClipPlaylistNav,
  sortSessionClips,
} from "@/lib/sessions-media";
import { deleteClassSessionAction } from "@/server/actions";
import { AudioCapsulePlayer } from "@/components/academic/AudioCapsulePlayer";
import { SessionClipPlayerModal } from "./SessionClipPlayerModal";

interface SessionDetailViewProps {
  session: {
    id: string;
    subjectId: string;
    title: string;
    date: Date | string;
    durationSeconds: number;
    transcript: string;
    topicsJson: string;
    summaryBulletsJson?: string;
    examSignalsJson?: string;
    detectedTasksJson?: string;
    glossaryJson?: string;
    momentsJson?: string;
    segmentsJson?: string;
    status: string;
    sourceNoteId: string | null;
    subject: {
      id: string;
      name: string;
      emoji: string;
      color: string;
    };
    sourceNote?: {
      id: string;
      title: string;
    } | null;
    cohortId?: string | null;
    effectiveCohortId?: string | null;
    canManage?: boolean;
    videoClips?: SessionVideoClipViewItem[];
    subtopics?: SessionSubtopicViewItem[];
    microCheckAttemptsBySubtopic?: Record<
      string,
      Record<string, { selectedOptionId: string; isCorrect: boolean }>
    >;
    audioCapsules?: SessionAudioCapsuleViewItem[];
    remediationCapsules?: Array<{
      id: string;
      subtopicId?: string | null;
      title: string;
      explanationMarkdown: string;
      workedAnalogy: string;
      quickCheckJson?: string;
      triggerFrictionPct: number;
    }>;
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function SessionDetailView({ session }: SessionDetailViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [localClips, setLocalClips] = useState<SessionVideoClipViewItem[]>(
    () => session.videoClips ?? []
  );
  const [activeClipId, setActiveClipId] = useState<string | null>(null);

  // Cajón colapsable de transcripción (cerrado por defecto)
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [transcriptQuery, setTranscriptQuery] = useState("");

  const topics = useMemo(
    () => parseSessionTopics(session.topicsJson),
    [session.topicsJson]
  );

  const summaryBullets = useMemo(
    () => parseSessionSummary(session.summaryBulletsJson).slice(0, 5),
    [session.summaryBulletsJson]
  );

  const orderedAudioCapsules = useMemo(() => {
    const list = session.audioCapsules ?? [];
    return [...list].sort((a, b) => {
      const aGen = a.subtopicId ? 1 : 0;
      const bGen = b.subtopicId ? 1 : 0;
      if (aGen !== bGen) return aGen - bGen;
      return (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
    });
  }, [session.audioCapsules]);

  const sortedClips = useMemo(() => sortSessionClips(localClips), [localClips]);

  const activeClip = useMemo(
    () => sortedClips.find((c) => c.id === activeClipId) ?? null,
    [sortedClips, activeClipId]
  );

  const playlistNav = useMemo(
    () => getClipPlaylistNav(sortedClips, activeClipId),
    [sortedClips, activeClipId]
  );

  const segments = useMemo(
    () =>
      buildTranscriptSegments(
        session.transcript,
        session.segmentsJson,
        session.durationSeconds,
        topics
      ),
    [session.transcript, session.segmentsJson, session.durationSeconds, topics]
  );

  const cleanQuery = transcriptQuery.trim();

  const { segments: filteredSegments, matchCount } = useMemo(
    () => filterTranscriptSegmentsByQuery(segments, transcriptQuery),
    [segments, transcriptQuery]
  );

  const handleDeleteSession = () => {
    startTransition(async () => {
      const res = await deleteClassSessionAction(session.id);
      if (res.success) {
        router.push("/sessions");
        router.refresh();
      }
    });
  };

  const renderSegmentText = (text: string) => {
    if (!cleanQuery) return text;
    const regex = new RegExp(`(${escapeRegExp(cleanQuery)})`, "gi");
    const parts = text.split(regex);
    return parts.map((part, i) =>
      part.toLowerCase() === cleanQuery.toLowerCase() ? (
        <mark
          key={i}
          className="bg-amber-200 text-[#1C1C1E] px-0.5 rounded font-semibold"
        >
          {part}
        </mark>
      ) : (
        <span key={i}>{part}</span>
      )
    );
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-in fade-in duration-150 pb-12">
      {/* Cabecera limpia */}
      <header
        className="apple-card p-5 sm:p-6 rounded-3xl border border-black/5 space-y-4 relative overflow-hidden"
        style={{
          background: `linear-gradient(135deg, ${session.subject.color}12 0%, #FFFFFF 100%)`,
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/sessions"
            className="min-h-[40px] inline-flex items-center gap-1 text-xs font-semibold text-[#007AFF] hover:underline"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Todas las sesiones</span>
          </Link>

          <div className="flex items-center gap-2">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                disabled={isPending}
                className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl text-[#8E8E93] hover:text-red-500 hover:bg-red-50 transition-colors inline-flex items-center justify-center"
                title="Eliminar sesión"
                aria-label="Eliminar sesión"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleDeleteSession}
                  className="min-h-[38px] px-3 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-60"
                >
                  {isPending ? "Eliminando..." : "Confirmar borrado"}
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[38px] px-2.5 rounded-xl bg-white border border-black/10 text-xs font-semibold text-[#636366]"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2.5">
          <Link
            href={`/subjects/${session.subject.id}?tab=roadmap`}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white border border-black/5 text-[#1C1C1E] hover:text-[#007AFF] transition-colors"
          >
            <span>{session.subject.emoji}</span>
            <span>{session.subject.name}</span>
          </Link>

          <h1 className="text-xl sm:text-2xl font-bold text-[#1C1C1E] tracking-tight leading-snug">
            {session.title}
          </h1>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[#8E8E93]">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              <span suppressHydrationWarning>{formatDate(session.date)}</span>
            </span>

            {session.durationSeconds > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                <span>{formatSessionDuration(session.durationSeconds)}</span>
              </span>
            )}

            {orderedAudioCapsules.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#007AFF]/10 text-[#007AFF] font-semibold">
                <Volume2 className="w-3.5 h-3.5" />
                <span>
                  {orderedAudioCapsules.length}{" "}
                  {orderedAudioCapsules.length === 1
                    ? "cápsula de audio"
                    : "cápsulas de audio"}
                </span>
              </span>
            )}

            {sortedClips.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#AF52DE]/10 text-[#8944AB] font-semibold">
                <Film className="w-3.5 h-3.5" />
                <span>
                  {sortedClips.length}{" "}
                  {sortedClips.length === 1 ? "clip del profe" : "clips del profe"}
                </span>
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Bloque 1 — Hero: Cápsula de resumen en audio + puntos clave breves */}
      <section data-testid="session-audio-section" className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#1C1C1E] flex items-center gap-2">
              <Volume2 className="w-5 h-5 text-[#007AFF]" />
              <span>Cápsula de resumen en audio</span>
            </h2>
            <p className="text-xs text-[#8E8E93]">
              Escucha lo esencial de la clase en pocos minutos.
            </p>
          </div>
        </div>

        {orderedAudioCapsules.length > 0 ? (
          <div className="space-y-3">
            {orderedAudioCapsules.map((cap) => (
              <AudioCapsulePlayer key={cap.id} capsule={cap} />
            ))}
          </div>
        ) : (
          <div className="apple-card p-5 rounded-3xl border border-black/5 bg-white flex items-center gap-3 text-xs text-[#636366]">
            <div className="w-10 h-10 rounded-2xl bg-[#F2F2F7] flex items-center justify-center shrink-0 text-[#8E8E93]">
              <Volume2 className="w-5 h-5" />
            </div>
            <div>
              <p className="font-semibold text-[#1C1C1E]">
                Aún no hay cápsula de audio para esta clase
              </p>
              <p className="text-[#8E8E93]">
                Cuando esté lista, aparecerá aquí arriba lista para reproducir y guardar sin conexión.
              </p>
            </div>
          </div>
        )}

        {summaryBullets.length > 0 && (
          <div className="apple-card p-4 sm:p-5 rounded-3xl border border-black/5 bg-white space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#8E8E93]">
              Puntos clave de la clase
            </h3>
            <ul className="space-y-2">
              {summaryBullets.map((bullet, idx) => (
                <li
                  key={idx}
                  className="text-xs sm:text-sm text-[#1C1C1E] flex items-start gap-2.5 leading-relaxed"
                >
                  <span className="w-5 h-5 rounded-full bg-[#007AFF]/10 text-[#007AFF] text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                    {idx + 1}
                  </span>
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Bloque 2 — Cuerpo principal: Clips del profesor */}
      <section
        id="clips"
        data-testid="session-clips-section"
        className="space-y-3.5 scroll-mt-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#1C1C1E] flex items-center gap-2">
              <Film className="w-5 h-5 text-[#AF52DE]" />
              <span>Clips del profesor</span>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#AF52DE]/10 text-[#8944AB]">
                {sortedClips.length}
              </span>
            </h2>
            <p className="text-xs text-[#8E8E93]">
              Fragmentos clave recortados directo de la clase.
            </p>
          </div>
        </div>

        {sortedClips.length === 0 ? (
          <div className="apple-card p-8 rounded-3xl border border-black/5 bg-white text-center space-y-2">
            <Film className="w-9 h-9 text-[#AF52DE] mx-auto opacity-45" />
            <p className="text-sm font-bold text-[#1C1C1E]">
              Todavía no hay clips recortados para esta clase
            </p>
            <p className="text-xs text-[#8E8E93] max-w-md mx-auto">
              Cuando los momentos más importantes del profesor estén recortados, aparecerán aquí ordenados paso a paso.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {sortedClips.map((clip, idx) => (
              <article
                key={clip.id}
                data-testid="session-clip-card"
                className="apple-card p-4 sm:p-5 rounded-3xl border border-black/5 bg-white flex flex-col justify-between gap-3.5 hover:border-[#AF52DE]/30 hover:shadow-md transition-all"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#AF52DE]/10 text-[#8944AB]">
                      <span>{String(idx + 1).padStart(2, "0")}</span>
                      <span>·</span>
                      <span>{formatClipRange(clip.startSeconds, clip.endSeconds)}</span>
                    </span>

                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8E8E93]">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{formatClipSeconds(clip.durationSeconds)}</span>
                    </span>
                  </div>

                  <h3 className="text-sm sm:text-base font-bold text-[#1C1C1E] leading-snug">
                    {clip.title}
                  </h3>

                  {clip.summary && (
                    <p className="text-xs text-[#636366] leading-relaxed line-clamp-3">
                      {clip.summary}
                    </p>
                  )}
                </div>

                <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="play-session-clip-btn"
                    onClick={() => setActiveClipId(clip.id)}
                    className="min-h-[44px] px-4 rounded-2xl bg-[#1C1C1E] hover:bg-black text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Ver clip</span>
                  </button>

                  {clip.studyTopicId && (
                    <Link
                      href={`/subjects/${session.subject.id}?tab=roadmap`}
                      className="min-h-[44px] px-2.5 rounded-xl text-xs font-semibold text-[#007AFF] hover:bg-[#007AFF]/10 inline-flex items-center gap-1"
                    >
                      <span>Ver tema en la materia</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Bloque 3 — Cajón colapsable cerrado por defecto: Transcripción completa */}
      {session.transcript.trim().length > 0 && (
        <section
          data-testid="session-transcript-drawer"
          className="apple-card rounded-3xl border border-black/5 bg-white overflow-hidden"
        >
          <button
            type="button"
            data-testid="toggle-transcript-drawer"
            aria-expanded={transcriptOpen}
            onClick={() => setTranscriptOpen((prev) => !prev)}
            className="w-full min-h-[56px] p-4 sm:p-5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.02] transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-[#F2F2F7] text-[#3A3A3C] flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="block text-sm font-bold text-[#1C1C1E]">
                  Ver transcripción completa
                </span>
                <span className="block text-[11px] text-[#8E8E93]">
                  Solo si necesitas buscar una frase exacta que dijo el profesor
                </span>
              </div>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-[#8E8E93] shrink-0 transition-transform ${
                transcriptOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {transcriptOpen && (
            <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-black/5 space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#8E8E93] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    data-testid="transcript-drawer-search"
                    value={transcriptQuery}
                    onChange={(e) => setTranscriptQuery(e.target.value)}
                    placeholder="Buscar frase exacta en esta clase..."
                    className="w-full min-h-[42px] pl-10 pr-4 rounded-2xl bg-[#F2F2F7] border border-black/5 text-xs sm:text-sm text-[#1C1C1E] placeholder-[#8E8E93] outline-none focus:ring-2 focus:ring-[#007AFF]/25"
                  />
                </div>
                {cleanQuery && (
                  <span className="text-xs font-semibold text-[#636366] px-2.5 py-1 rounded-full bg-[#F2F2F7] self-start sm:self-center">
                    {matchCount} {matchCount === 1 ? "coincidencia" : "coincidencias"}
                  </span>
                )}
              </div>

              {filteredSegments.length === 0 ? (
                <p className="text-xs text-[#8E8E93] py-4 text-center">
                  No se encontraron fragmentos con esa frase.
                </p>
              ) : (
                <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                  {filteredSegments.map((seg, idx) => (
                    <div
                      key={`${seg.startMinute}-${idx}`}
                      className="p-3 rounded-2xl bg-[#F2F2F7]/75 flex items-start gap-3 text-xs sm:text-sm text-[#1C1C1E] leading-relaxed"
                    >
                      <span className="px-2 py-0.5 rounded-lg bg-white border border-black/5 text-[11px] font-bold text-[#007AFF] tabular-nums shrink-0 mt-0.5">
                        {formatTimestampLabel(seg.startMinute, seg.startSeconds)}
                      </span>
                      <p className="min-w-0 flex-1 break-words">
                        {renderSegmentText(seg.text)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Modal reproductor con navegación tipo playlist */}
      <SessionClipPlayerModal
        clip={activeClip}
        isOpen={Boolean(activeClip)}
        onClose={() => setActiveClipId(null)}
        canDelete={Boolean(session.canManage ?? true)}
        onDeleted={(deletedId) => {
          setLocalClips((prev) => prev.filter((c) => c.id !== deletedId));
          setActiveClipId(null);
        }}
        clipPositionLabel={playlistNav.positionLabel}
        hasPrev={Boolean(playlistNav.prevClip)}
        hasNext={Boolean(playlistNav.nextClip)}
        onPrev={() => {
          if (playlistNav.prevClip) {
            setActiveClipId(playlistNav.prevClip.id);
          }
        }}
        onNext={() => {
          if (playlistNav.nextClip) {
            setActiveClipId(playlistNav.nextClip.id);
          }
        }}
      />
    </div>
  );
}
