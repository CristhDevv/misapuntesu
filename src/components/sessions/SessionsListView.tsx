"use client";

import type { CSSProperties } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  AudioLines,
  Calendar,
  Clock,
  Film,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Search,
  X,
} from "lucide-react";
import { formatDate } from "@/lib/utils";
import { formatSessionDuration } from "@/lib/sessions";
import type { SessionAudioCapsuleViewItem } from "@/lib/audio-capsules";
import {
  buildSubjectSessionAlbums,
  formatCompactAudioDuration,
  pickPrimaryAudioCapsule,
  type AlbumSessionInput,
} from "@/lib/sessions-media";
import { SubjectAlbumCard3D } from "./SubjectAlbumCard3D";

export interface SessionListItem extends AlbumSessionInput {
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

interface ActiveAudioState {
  sessionId: string;
  subjectId: string;
  subjectName: string;
  subjectEmoji: string;
  subjectColor: string;
  sessionTitle: string;
  capsule: SessionAudioCapsuleViewItem;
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

  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // Audio compartido persistente (sigue sonando aunque abras/cambies de álbum)
  const [activeAudio, setActiveAudio] = useState<ActiveAudioState | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState<(typeof SPEED_OPTIONS)[number]>(1);
  const [audioError, setAudioError] = useState<string | null>(null);

  const cleanQuery = searchQuery.trim().toLowerCase();

  const allAlbums = useMemo(
    () => buildSubjectSessionAlbums(sessions, subjects),
    [sessions, subjects]
  );

  const activeAlbum = useMemo(() => {
    if (!selectedAlbumId) return null;
    return allAlbums.find((a) => a.subjectId === selectedAlbumId) ?? null;
  }, [allAlbums, selectedAlbumId]);

  const searchFilteredAlbums = useMemo(() => {
    if (!cleanQuery) return [];
    const matching = sessions.filter((s) => {
      const subjectName = s.subject?.name ?? "";
      const hay =
        `${s.title}\n${subjectName}\n${s.transcript}\n${s.topicsJson}\n${s.summaryBulletsJson || ""}`.toLowerCase();
      return hay.includes(cleanQuery);
    });
    return buildSubjectSessionAlbums(matching, subjects);
  }, [sessions, subjects, cleanQuery]);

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

  const handleToggleSessionAudio = async (
    s: SessionListItem,
    capsule: SessionAudioCapsuleViewItem,
    meta?: { name: string; emoji: string; color: string }
  ) => {
    const el = audioRef.current;
    setAudioError(null);

    if (activeAudio?.sessionId === s.id && activeAudio.capsule.id === capsule.id) {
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

    autoPlaySessionRef.current = s.id;
    setIsPlaying(false);
    setActiveAudio({
      sessionId: s.id,
      subjectId: s.subjectId,
      subjectName: meta?.name ?? s.subject?.name ?? "Materia",
      subjectEmoji: meta?.emoji ?? s.subject?.emoji ?? "📚",
      subjectColor: meta?.color ?? s.subject?.color ?? "#007AFF",
      sessionTitle: s.title,
      capsule,
    });
  };

  const handleToggleDockPlay = async () => {
    const el = audioRef.current;
    if (!el || !activeAudio) return;
    setAudioError(null);

    if (el.paused) {
      try {
        await el.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
        setAudioError("No se pudo reproducir la cápsula de audio.");
      }
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const handleCloseDock = () => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute("src");
      el.load();
    }
    autoPlaySessionRef.current = null;
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setAudioError(null);
    setActiveAudio(null);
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

  const effectiveDuration = duration > 0 ? duration : Math.max(1, currentTime);

  const renderEpisodeCard = (
    s: SessionListItem & { episodeNumber?: number },
    staggerIndex: number,
    albumMeta: { name: string; emoji: string; color: string },
    searchExcerpt: string | null = null
  ) => {
    const primaryAudio = pickPrimaryAudioCapsule(s.audioCapsules);
    const videoClipsCount = s.videoClipsCount ?? s._count?.videoClips ?? 0;
    const isCardActive = activeAudio?.sessionId === s.id;
    const isCardPlaying = isCardActive && isPlaying;
    const staggerStyle = { "--stagger": staggerIndex } as CSSProperties;

    return (
      <article
        key={s.id}
        data-testid="album-episode-card"
        style={staggerStyle}
        className={`episode-cascade-in apple-card p-4 sm:p-5 rounded-3xl border bg-white transition-all flex flex-col justify-between gap-3.5 ${
          isCardActive
            ? "border-[#007AFF]/45 shadow-lg ring-2 ring-[#007AFF]/15"
            : "border-black/5 hover:shadow-md hover:border-[#007AFF]/25"
        }`}
      >
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {s.episodeNumber !== undefined && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#F2F2F7] dark:bg-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] border border-black/8 dark:border-white/15">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: albumMeta.color }}
                  />
                  <span>Clase {String(s.episodeNumber).padStart(2, "0")}</span>
                </span>
              )}
              {isCardPlaying && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#007AFF]/10 text-[#007AFF] text-[10px] font-bold">
                  <span className="inline-flex items-end gap-0.5 h-2.5" aria-hidden="true">
                    <span className="eq-bar eq-bar-1 w-0.5 h-full bg-[#007AFF] rounded-full" />
                    <span className="eq-bar eq-bar-2 w-0.5 h-full bg-[#007AFF] rounded-full" />
                    <span className="eq-bar eq-bar-3 w-0.5 h-full bg-[#007AFF] rounded-full" />
                  </span>
                  <span>Reproduciendo</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5 text-[11px] text-[#48484A] dark:text-[#AEAEB2]">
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

        <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {primaryAudio && (
              <button
                type="button"
                data-testid="session-card-play-audio"
                onClick={() => handleToggleSessionAudio(s, primaryAudio, albumMeta)}
                className={`min-h-[44px] px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all active:scale-[0.98] ${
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
                className="min-h-[44px] px-3.5 rounded-2xl bg-[#AF52DE]/12 text-[#6D28D9] dark:bg-[#BF5AF2]/22 dark:text-[#E2B8FF] hover:bg-[#AF52DE]/20 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Film className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {videoClipsCount}{" "}
                  {videoClipsCount === 1 ? "clip del profe" : "clips del profe"}
                </span>
              </Link>
            )}
          </div>

          <Link
            href={`/sessions/${s.id}`}
            className="min-h-[44px] px-2.5 rounded-xl text-xs font-semibold text-[#0055B8] dark:text-[#60A5FA] hover:bg-[#007AFF]/10 inline-flex items-center gap-1 ml-auto"
          >
            <span>Abrir clase</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </article>
    );
  };

  return (
    <div className={`space-y-5 animate-in fade-in duration-150 ${activeAudio ? "pb-40" : "pb-8"}`}>
      {/* Elemento de audio único persistente */}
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
          Elige el álbum de una materia para escuchar sus cápsulas de audio y ver los clips del profesor.
        </p>
      </div>

      {/* Buscador global */}
      <div className="relative">
        <Search className="w-4 h-4 text-[#8E8E93] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          data-testid="sessions-global-search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar una clase, tema o frase en todas tus materias..."
          className="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-white border border-black/5 text-xs sm:text-sm text-[#1C1C1E] placeholder-[#8E8E93] outline-none focus:ring-2 focus:ring-[#007AFF]/25"
        />
      </div>

      {/* Contenido principal */}
      {sessions.length === 0 ? (
        <div className="apple-card p-10 rounded-3xl text-center border border-black/5 space-y-2">
          <AudioLines className="w-10 h-10 text-[#007AFF] mx-auto opacity-50" />
          <p className="text-sm font-bold text-[#1C1C1E]">Sin sesiones registradas todavía</p>
          <p className="text-xs text-[#8E8E93] max-w-md mx-auto">
            Cuando se sincronicen cápsulas de audio o clips de tus clases, verás aquí un álbum por cada materia.
          </p>
        </div>
      ) : cleanQuery ? (
        /* VISTA C: Resultados de búsqueda agrupados por materia sin mezclar */
        searchFilteredAlbums.length === 0 ? (
          <div className="apple-card p-10 rounded-3xl text-center border border-black/5 space-y-2">
            <Search className="w-9 h-9 text-[#8E8E93] mx-auto opacity-60" />
            <p className="text-sm font-bold text-[#1C1C1E]">
              Ninguna clase coincide con tu búsqueda
            </p>
            <p className="text-xs text-[#8E8E93]">
              Prueba con otra palabra clave o borra el buscador para volver a tus álbumes.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {searchFilteredAlbums.map((album) => (
              <section key={album.subjectId} className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className="text-base">{album.subjectEmoji}</span>
                    <h2 className="text-sm font-bold text-[#1C1C1E]">{album.subjectName}</h2>
                    <span className="text-xs text-[#8E8E93]">({album.sessionCount})</span>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {album.sessions.map((s, idx) => {
                    let excerpt: string | null = null;
                    if (s.transcript) {
                      const pos = s.transcript.toLowerCase().indexOf(cleanQuery);
                      if (pos !== -1) {
                        excerpt = `...${s.transcript.slice(
                          Math.max(0, pos - 35),
                          pos + cleanQuery.length + 75
                        )}...`;
                      }
                    }
                    return renderEpisodeCard(
                      s,
                      idx,
                      {
                        name: album.subjectName,
                        emoji: album.subjectEmoji,
                        color: album.subjectColor,
                      },
                      excerpt
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )
      ) : activeAlbum ? (
        /* VISTA B: Escenario del Álbum Abierto (una sola materia a la vez) */
        <section
          key={activeAlbum.subjectId}
          data-testid="album-detail-stage"
          className="album-expand-in space-y-5"
        >
          {/* Barra superior de retorno y salto rápido entre materias */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              data-testid="back-to-albums-btn"
              onClick={() => setSelectedAlbumId(null)}
              className="min-h-[44px] px-4 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E] hover:bg-[#F2F2F7] inline-flex items-center gap-1.5 shadow-2xs transition-colors"
            >
              <ArrowLeft className="w-4 h-4 text-[#007AFF]" />
              <span>Todos los álbumes</span>
            </button>

            {allAlbums.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {allAlbums.map((alb) => {
                  const selected = alb.subjectId === activeAlbum.subjectId;
                  return (
                    <button
                      key={alb.subjectId}
                      type="button"
                      onClick={() => setSelectedAlbumId(alb.subjectId)}
                      className={`min-h-[38px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all ${
                        selected
                          ? "bg-[#1C1C1E] text-white shadow-xs"
                          : "bg-white border border-black/10 text-[#636366] hover:text-[#1C1C1E]"
                      }`}
                    >
                      <span>{alb.subjectEmoji}</span>
                      <span className="max-w-[140px] truncate">{alb.subjectName}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Hero del Álbum con mini disco giratorio */}
          {(() => {
            const albumIsPlaying =
              isPlaying && activeAudio?.subjectId === activeAlbum.subjectId;
            const latestWithAudio = activeAlbum.sessions.find((s) =>
              Boolean(pickPrimaryAudioCapsule(s.audioCapsules))
            );
            const latestAudioCapsule = latestWithAudio
              ? pickPrimaryAudioCapsule(latestWithAudio.audioCapsules)
              : null;

            return (
              <div
                className="apple-card p-5 sm:p-6 rounded-3xl border border-black/8 dark:border-white/12 relative overflow-hidden bg-white dark:bg-[#1C1C1E]"
                style={{
                  backgroundColor: "var(--surface, #FFFFFF)",
                  backgroundImage: `linear-gradient(135deg, ${activeAlbum.subjectColor}14 0%, transparent 55%)`,
                }}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    {/* Mini vinilo interactivo del álbum */}
                    <div className="relative w-16 h-16 sm:w-20 sm:h-20 shrink-0">
                      <div
                        className="vinyl-disc-rotor w-full h-full rounded-full flex items-center justify-center shadow-lg"
                        data-spinning={albumIsPlaying ? "true" : "false"}
                        style={{
                          background:
                            "repeating-radial-gradient(circle at center, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, rgba(16,16,22,0.94) 2px, rgba(30,30,38,0.98) 4px)",
                        }}
                      >
                        <div
                          className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-base sm:text-lg border border-white/30 shadow-inner"
                          style={{ backgroundColor: activeAlbum.subjectColor }}
                        >
                          <span>{activeAlbum.subjectEmoji}</span>
                        </div>
                      </div>
                    </div>

                    <div className="min-w-0 space-y-1">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F2F2F7] dark:bg-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] border border-black/8 dark:border-white/15">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: activeAlbum.subjectColor }}
                        />
                        <span>Álbum de materia</span>
                      </span>
                      <h2 className="text-lg sm:text-2xl font-bold text-[#1C1C1E] dark:text-[#FFFFFF] tracking-tight break-words">
                        {activeAlbum.subjectName}
                      </h2>
                      <p className="text-xs font-medium text-[#3A3A3C] dark:text-[#D1D1D6]">
                        {activeAlbum.sessionCount}{" "}
                        {activeAlbum.sessionCount === 1 ? "clase" : "clases"} ·{" "}
                        {activeAlbum.audioCount}{" "}
                        {activeAlbum.audioCount === 1 ? "cápsula de audio" : "cápsulas de audio"} ·{" "}
                        {activeAlbum.clipsCount}{" "}
                        {activeAlbum.clipsCount === 1 ? "clip del profe" : "clips del profe"}
                      </p>
                    </div>
                  </div>

                  {latestWithAudio && latestAudioCapsule && (
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleSessionAudio(latestWithAudio, latestAudioCapsule, {
                          name: activeAlbum.subjectName,
                          emoji: activeAlbum.subjectEmoji,
                          color: activeAlbum.subjectColor,
                        })
                      }
                      className="min-h-[44px] px-4 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-sm shrink-0 transition-all active:scale-[0.98]"
                    >
                      <Headphones className="w-4 h-4" />
                      <span>Escuchar última cápsula</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Episodios en cascada de esta única materia */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {activeAlbum.sessions.map((s, idx) =>
              renderEpisodeCard(s, idx, {
                name: activeAlbum.subjectName,
                emoji: activeAlbum.subjectEmoji,
                color: activeAlbum.subjectColor,
              })
            )}
          </div>
        </section>
      ) : (
        /* VISTA A (Por defecto): Biblioteca de Álbumes + Vinilo 3D separados por materia */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 overflow-x-clip">
          {allAlbums.map((album, idx) => (
            <SubjectAlbumCard3D
              key={album.subjectId}
              album={album}
              staggerIndex={idx}
              isPlayingThisAlbum={
                isPlaying && activeAudio?.subjectId === album.subjectId
              }
              onOpen={(subId) => setSelectedAlbumId(subId)}
            />
          ))}
        </div>
      )}

      {/* Barra Flotante Persistente «Reproduciendo ahora» */}
      {activeAudio && (
        <aside
          data-testid="sessions-now-playing-dock"
          aria-label="Reproduciendo ahora"
          className="now-playing-dock-in fixed bottom-[76px] md:bottom-5 left-3 right-3 md:left-[284px] md:right-6 z-40 rounded-3xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl border border-black/10 dark:border-white/15 shadow-2xl p-3.5 sm:px-5 sm:py-3.5"
        >
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-3">
              {/* Mini vinilo giratorio + título */}
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="relative w-10 h-10 shrink-0">
                  <div
                    className="vinyl-disc-rotor w-full h-full rounded-full flex items-center justify-center shadow-md"
                    data-spinning={isPlaying ? "true" : "false"}
                    style={{
                      background:
                        "repeating-radial-gradient(circle at center, rgba(255,255,255,0.08) 0px, rgba(255,255,255,0.08) 1px, rgba(16,16,22,0.95) 2px, rgba(32,32,40,0.98) 4px)",
                    }}
                  >
                    <div
                      className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] border border-white/30"
                      style={{ backgroundColor: activeAudio.subjectColor }}
                    >
                      <span>{activeAudio.subjectEmoji}</span>
                    </div>
                  </div>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {isPlaying && (
                      <span
                        className="inline-flex items-end gap-0.5 h-3 shrink-0"
                        aria-hidden="true"
                      >
                        <span className="eq-bar eq-bar-1 w-0.5 h-full bg-[#007AFF] rounded-full" />
                        <span className="eq-bar eq-bar-2 w-0.5 h-full bg-[#007AFF] rounded-full" />
                        <span className="eq-bar eq-bar-3 w-0.5 h-full bg-[#007AFF] rounded-full" />
                        <span className="eq-bar eq-bar-4 w-0.5 h-full bg-[#007AFF] rounded-full" />
                      </span>
                    )}
                    <Link
                      href={`/sessions/${activeAudio.sessionId}`}
                      className="text-xs sm:text-sm font-bold text-[#1C1C1E] dark:text-[#FFFFFF] hover:text-[#007AFF] truncate"
                    >
                      {activeAudio.sessionTitle}
                    </Link>
                  </div>
                  <p className="text-[11px] text-[#3A3A3C] dark:text-[#D1D1D6] truncate">
                    {activeAudio.subjectName} · {activeAudio.capsule.title}
                  </p>
                </div>
              </div>

              {/* Controles de transporte */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => skipBy(-10)}
                  aria-label="Retroceder 10 segundos"
                  className="hidden sm:inline-flex min-h-[38px] min-w-[40px] px-2.5 rounded-xl bg-[#F2F2F7] text-[#1C1C1E] text-xs font-semibold items-center justify-center gap-1 hover:bg-black/5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>10</span>
                </button>

                <button
                  type="button"
                  data-testid="now-playing-dock-toggle"
                  onClick={handleToggleDockPlay}
                  aria-label={isPlaying ? "Pausar cápsula" : "Reproducir cápsula"}
                  className="min-h-[42px] min-w-[42px] px-3.5 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => skipBy(10)}
                  aria-label="Adelantar 10 segundos"
                  className="hidden sm:inline-flex min-h-[38px] min-w-[40px] px-2.5 rounded-xl bg-[#F2F2F7] text-[#1C1C1E] text-xs font-semibold items-center justify-center gap-1 hover:bg-black/5"
                >
                  <span>10</span>
                  <RotateCw className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={cycleSpeed}
                  aria-label="Cambiar velocidad de audio"
                  className="min-h-[38px] min-w-[44px] px-2.5 rounded-xl bg-[#F2F2F7] text-[#1C1C1E] text-xs font-bold hover:bg-black/5"
                >
                  {speed}x
                </button>

                <button
                  type="button"
                  data-testid="now-playing-dock-close"
                  onClick={handleCloseDock}
                  aria-label="Cerrar reproductor"
                  className="min-h-[38px] min-w-[38px] rounded-xl text-[#8E8E93] hover:text-[#1C1C1E] hover:bg-black/5 inline-flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Barra de progreso */}
            <div className="flex items-center gap-2">
              <span className="w-9 text-right text-[11px] font-medium tabular-nums text-[#3A3A3C] dark:text-[#D1D1D6] shrink-0">
                {formatClock(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={effectiveDuration}
                step={1}
                value={Math.min(currentTime, effectiveDuration)}
                onChange={(e) => handleScrub(Number(e.target.value))}
                aria-label={`Progreso de ${activeAudio.capsule.title}`}
                className="flex-1 h-1.5 cursor-pointer accent-[#007AFF]"
              />
              <span className="w-9 text-[11px] font-medium tabular-nums text-[#3A3A3C] dark:text-[#D1D1D6] shrink-0">
                {formatClock(duration)}
              </span>
            </div>

            {audioError && (
              <p className="text-[11px] text-[#FF3B30] flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{audioError}</span>
              </p>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
