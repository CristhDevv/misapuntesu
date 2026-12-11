"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AudioLines,
  ArrowRight,
  Calendar,
  Clock,
  Film,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Search,
  Volume2,
  AlertCircle,
} from "lucide-react";
import { formatDate } from "@/lib/utils";
import { formatSessionDuration } from "@/lib/sessions";
import type { SessionAudioCapsuleViewItem } from "@/lib/audio-capsules";
import {
  formatCompactAudioDuration,
  pickPrimaryAudioCapsule,
} from "@/lib/sessions-media";

export interface SessionListItem {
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
  sourceNoteId?: string | null;
  subject?: {
    id: string;
    name: string;
    emoji: string;
    color: string;
  };
  sourceNote?: {
    id: string;
    title: string;
  } | null;
  audioCapsules?: SessionAudioCapsuleViewItem[];
  videoClipsCount?: number;
  _count?: {
    videoClips?: number;
    audioCapsules?: number;
  };
}

interface SessionsListViewProps {
  sessions: SessionListItem[];
  subjects: Array<{ id: string; name: string; emoji: string; color: string }>;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2] as const;

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function SessionsListView({ sessions, subjects }: SessionsListViewProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const autoPlaySessionRef = useRef<string | null>(null);

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [groupBySubject, setGroupBySubject] = useState(false);

  // Reproductor rápido compartido (solo un audio suena a la vez)
  const [activeAudio, setActiveAudio] = useState<{
    sessionId: string;
    capsule: SessionAudioCapsuleViewItem;
  } | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState<(typeof SPEED_OPTIONS)[number]>(1);
  const [audioError, setAudioError] = useState<string | null>(null);

  const cleanQuery = searchQuery.trim().toLowerCase();

  const filtered = useMemo(() => {
    return sessions.filter((s) => {
      if (selectedSubjectId !== "ALL" && s.subjectId !== selectedSubjectId) {
        return false;
      }
      if (!cleanQuery) return true;
      const hay =
        `${s.title}\n${s.transcript}\n${s.topicsJson}\n${s.summaryBulletsJson || ""}`.toLowerCase();
      return hay.includes(cleanQuery);
    });
  }, [sessions, selectedSubjectId, cleanQuery]);

  const groupedSections = useMemo(() => {
    if (!groupBySubject) {
      return [{ key: "all", label: "", emoji: "", items: filtered }];
    }
    const map = new Map<
      string,
      { key: string; label: string; emoji: string; items: SessionListItem[] }
    >();
    for (const s of filtered) {
      const key = s.subjectId;
      const label = s.subject?.name || "Materia";
      const emoji = s.subject?.emoji || "📚";
      const existing = map.get(key);
      if (existing) existing.items.push(s);
      else map.set(key, { key, label, emoji, items: [s] });
    }
    return Array.from(map.values());
  }, [filtered, groupBySubject]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !activeAudio) return;

    const capsuleId = activeAudio.capsule.id;
    const nextSrc = `/api/audio-capsules/${encodeURIComponent(capsuleId)}/stream?download=1`;
    setCurrentTime(0);
    setDuration(Math.max(0, activeAudio.capsule.durationSeconds || 0));
    setAudioError(null);

    if (el.getAttribute("src") !== nextSrc) {
      el.src = nextSrc;
      el.load();
    }
    el.playbackRate = speed;

    if (autoPlaySessionRef.current === activeAudio.sessionId) {
      el.play()
        .then(() => {
          setIsPlaying(true);
        })
        .catch(() => {
          setIsPlaying(false);
          setAudioError("No se pudo reproducir esta cápsula de audio.");
        });
    }
  }, [activeAudio]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed]);

  const handleToggleCardAudio = async (
    sessionId: string,
    capsule: SessionAudioCapsuleViewItem
  ) => {
    const el = audioRef.current;
    setAudioError(null);

    if (activeAudio?.sessionId === sessionId && activeAudio.capsule.id === capsule.id) {
      if (!el) return;
      if (el.paused) {
        try {
          await el.play();
          setIsPlaying(true);
        } catch {
          setIsPlaying(false);
          setAudioError("No se pudo reanudar la cápsula de audio.");
        }
      } else {
        el.pause();
        setIsPlaying(false);
      }
      return;
    }

    autoPlaySessionRef.current = sessionId;
    setIsPlaying(false);
    setActiveAudio({ sessionId, capsule });
  };

  const skipBy = (deltaSeconds: number) => {
    const el = audioRef.current;
    if (!el) return;
    const maxTime =
      Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    const next = Math.min(Math.max(0, el.currentTime + deltaSeconds), maxTime || 0);
    el.currentTime = next;
    setCurrentTime(next);
  };

  const handleScrub = (nextVal: number) => {
    const el = audioRef.current;
    if (el) {
      el.currentTime = nextVal;
    }
    setCurrentTime(nextVal);
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(speed);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setSpeed(next);
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      {/* Elemento de audio único compartido */}
      <audio
        ref={audioRef}
        preload="none"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
          }
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onError={() => {
          if (!activeAudio) return;
          setIsPlaying(false);
          setAudioError("Audio no disponible o aún no descargado.");
        }}
      />

      {/* Cabecera limpia */}
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1C1C1E] flex items-center gap-2">
          <AudioLines className="w-7 h-7 text-[#007AFF]" />
          <span>Sesiones de clase</span>
        </h1>
        <p className="text-xs sm:text-sm text-[#8E8E93]">
          Cápsulas de audio y clips del profesor organizados por materia.
        </p>
      </div>

      {/* Buscador y filtros */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#8E8E93] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              data-testid="sessions-global-search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar una clase, tema o frase..."
              className="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-white border border-black/5 text-xs sm:text-sm text-[#1C1C1E] placeholder-[#8E8E93] outline-none focus:ring-2 focus:ring-[#007AFF]/25"
            />
          </div>

          <div className="flex items-center bg-white rounded-2xl p-1 border border-black/5 shrink-0 self-start">
            <button
              type="button"
              onClick={() => setGroupBySubject(false)}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                !groupBySubject ? "bg-[#F2F2F7] text-[#1C1C1E]" : "text-[#8E8E93]"
              }`}
            >
              Recientes
            </button>
            <button
              type="button"
              onClick={() => setGroupBySubject(true)}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                groupBySubject ? "bg-[#F2F2F7] text-[#1C1C1E]" : "text-[#8E8E93]"
              }`}
            >
              Por materia
            </button>
          </div>
        </div>

        <div>
          <select
            aria-label="Filtrar sesiones por materia"
            data-testid="sessions-subject-filter"
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className="min-h-[44px] px-3.5 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/25 w-full sm:w-auto sm:min-w-[240px]"
          >
            <option value="ALL">Todas las materias ({sessions.length})</option>
            {subjects.map((sub) => {
              const count = sessions.filter((s) => s.subjectId === sub.id).length;
              return (
                <option key={sub.id} value={sub.id}>
                  {sub.emoji} {sub.name} ({count})
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {/* Lista de sesiones */}
      {filtered.length === 0 ? (
        <div className="apple-card p-10 rounded-3xl text-center border border-black/5 space-y-2">
          <AudioLines className="w-10 h-10 text-[#007AFF] mx-auto opacity-50" />
          <p className="text-sm font-bold text-[#1C1C1E]">
            {cleanQuery
              ? "Ninguna clase coincide con tu búsqueda"
              : "Sin sesiones registradas todavía"}
          </p>
          <p className="text-xs text-[#8E8E93] max-w-md mx-auto">
            {cleanQuery
              ? "Prueba con otro término o limpia el filtro de materia."
              : "Cuando se sincronicen cápsulas de audio o clips de tus clases, aparecerán aquí."}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedSections.map((group) => (
            <div key={group.key} className="space-y-3">
              {groupBySubject && (
                <div className="flex items-center gap-2 px-1">
                  <span className="text-sm font-bold text-[#1C1C1E]">
                    {group.emoji} {group.label}
                  </span>
                  <span className="text-xs text-[#8E8E93]">({group.items.length})</span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {group.items.map((s) => {
                  const primaryAudio = pickPrimaryAudioCapsule(s.audioCapsules);
                  const videoClipsCount =
                    s.videoClipsCount ?? s._count?.videoClips ?? 0;
                  const isActiveCard = activeAudio?.sessionId === s.id;
                  const isCardPlaying = isActiveCard && isPlaying;
                  const effectiveDur =
                    duration > 0 ? duration : Math.max(1, currentTime);

                  let searchExcerpt: string | null = null;
                  if (cleanQuery && s.transcript) {
                    const idx = s.transcript.toLowerCase().indexOf(cleanQuery);
                    if (idx !== -1) {
                      searchExcerpt = `...${s.transcript.slice(
                        Math.max(0, idx - 35),
                        idx + cleanQuery.length + 75
                      )}...`;
                    }
                  }

                  return (
                    <div
                      key={s.id}
                      data-testid="session-list-card"
                      className={`apple-card p-4 sm:p-5 rounded-3xl border bg-white transition-all flex flex-col justify-between gap-3.5 ${
                        isActiveCard
                          ? "border-[#007AFF]/40 shadow-md"
                          : "border-black/5 hover:shadow-md hover:border-[#007AFF]/25"
                      }`}
                    >
                      <div className="space-y-2.5">
                        {/* Materia + Fecha y duración */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {s.subject ? (
                            <span
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold"
                              style={{
                                backgroundColor: `${s.subject.color}15`,
                                color: s.subject.color,
                              }}
                            >
                              <span>{s.subject.emoji}</span>
                              <span>{s.subject.name}</span>
                            </span>
                          ) : (
                            <span />
                          )}

                          <div className="flex items-center gap-2.5 text-[11px] text-[#8E8E93]">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5" />
                              <span suppressHydrationWarning>{formatDate(s.date)}</span>
                            </span>
                            {s.durationSeconds > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" />
                                <span>{formatSessionDuration(s.durationSeconds)}</span>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Título */}
                        <Link
                          href={`/sessions/${s.id}`}
                          className="block text-sm sm:text-base font-bold text-[#1C1C1E] hover:text-[#007AFF] transition-colors line-clamp-2 leading-snug"
                        >
                          {s.title}
                        </Link>

                        {searchExcerpt && (
                          <p className="text-[11px] text-[#3A3A3C] bg-amber-50/80 border border-amber-200/70 px-2.5 py-1.5 rounded-xl line-clamp-2">
                            {searchExcerpt}
                          </p>
                        )}
                      </div>

                      {/* Mini reproductor inline activo */}
                      {isActiveCard && activeAudio && (
                        <div
                          data-testid="session-card-inline-player"
                          className="rounded-2xl bg-[#F2F2F7] p-3 space-y-2 border border-black/5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#1C1C1E]">
                            <span className="inline-flex items-center gap-1.5 truncate">
                              <Volume2 className="w-3.5 h-3.5 text-[#007AFF] shrink-0" />
                              <span className="truncate">{activeAudio.capsule.title}</span>
                            </span>
                            <span className="tabular-nums text-[#636366] shrink-0">
                              {formatClock(currentTime)} / {formatClock(duration)}
                            </span>
                          </div>

                          <input
                            type="range"
                            min={0}
                            max={effectiveDur}
                            step={1}
                            value={Math.min(currentTime, effectiveDur)}
                            onChange={(e) => handleScrub(Number(e.target.value))}
                            aria-label={`Progreso de ${activeAudio.capsule.title}`}
                            className="w-full h-2 cursor-pointer accent-[#007AFF]"
                          />

                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => skipBy(-10)}
                                aria-label="Retroceder 10 segundos"
                                className="min-h-[36px] px-2.5 rounded-xl bg-white border border-black/10 text-[11px] font-semibold text-[#1C1C1E] inline-flex items-center gap-1 hover:bg-black/5"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>-10s</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => skipBy(10)}
                                aria-label="Adelantar 10 segundos"
                                className="min-h-[36px] px-2.5 rounded-xl bg-white border border-black/10 text-[11px] font-semibold text-[#1C1C1E] inline-flex items-center gap-1 hover:bg-black/5"
                              >
                                <RotateCw className="w-3 h-3" />
                                <span>+10s</span>
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={cycleSpeed}
                              aria-label="Cambiar velocidad"
                              className="min-h-[36px] px-3 rounded-xl bg-white border border-black/10 text-[11px] font-bold text-[#1C1C1E] hover:bg-black/5"
                            >
                              {speed}x
                            </button>
                          </div>

                          {audioError && (
                            <p className="text-[11px] text-[#FF3B30] flex items-center gap-1">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>{audioError}</span>
                            </p>
                          )}
                        </div>
                      )}

                      {/* Zona multimedia protagonista */}
                      <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {primaryAudio && (
                            <button
                              type="button"
                              data-testid="session-card-play-audio"
                              onClick={() => handleToggleCardAudio(s.id, primaryAudio)}
                              className={`min-h-[44px] px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                                isCardPlaying
                                  ? "bg-[#1C1C1E] text-white"
                                  : "bg-[#007AFF] text-white hover:bg-[#0066D6]"
                              }`}
                            >
                              {isCardPlaying ? (
                                <>
                                  <Pause className="w-3.5 h-3.5 shrink-0" />
                                  <span>Pausar</span>
                                </>
                              ) : (
                                <>
                                  <Play className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    Escuchar resumen ·{" "}
                                    {formatCompactAudioDuration(primaryAudio.durationSeconds)}
                                  </span>
                                </>
                              )}
                            </button>
                          )}

                          {videoClipsCount > 0 && (
                            <Link
                              href={`/sessions/${s.id}#clips`}
                              className="min-h-[44px] px-3.5 rounded-2xl bg-[#AF52DE]/10 text-[#8944AB] hover:bg-[#AF52DE]/20 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <Film className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {videoClipsCount}{" "}
                                {videoClipsCount === 1
                                  ? "clip del profe"
                                  : "clips del profe"}
                              </span>
                            </Link>
                          )}
                        </div>

                        <Link
                          href={`/sessions/${s.id}`}
                          className="min-h-[44px] px-2.5 rounded-xl text-xs font-semibold text-[#007AFF] hover:bg-[#007AFF]/10 inline-flex items-center gap-1 ml-auto"
                        >
                          <span>Abrir clase</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
