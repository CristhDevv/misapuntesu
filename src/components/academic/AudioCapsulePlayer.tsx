"use client";

import { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  HardDriveDownload,
  AlertCircle,
} from "lucide-react";
import {
  formatAudioBytesCompact,
  type SessionAudioCapsuleViewItem,
} from "@/lib/audio-capsules";
import { isAudioCapsuleCachedOffline } from "@/lib/offline/pack-manager";

export interface AudioCapsulePlayerProps {
  capsule: SessionAudioCapsuleViewItem;
  onPlay?: () => void;
}

const PLAYBACK_SPEEDS = [1, 1.25, 1.5, 2] as const;

function formatPlayerTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function AudioCapsulePlayer({ capsule, onPlay }: AudioCapsulePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(() => Math.max(0, capsule.durationSeconds || 0));
  const [speed, setSpeed] = useState<(typeof PLAYBACK_SPEEDS)[number]>(1);
  const [isCachedOffline, setIsCachedOffline] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const streamPath = `/api/audio-capsules/${encodeURIComponent(capsule.id)}/stream`;
  const audioSrc = `${streamPath}?download=1`;

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(Math.max(0, capsule.durationSeconds || 0));
    setLoadError(null);

    let cancelled = false;
    async function checkOfflineCache() {
      const cached = await isAudioCapsuleCachedOffline(capsule.id);
      if (!cancelled) {
        setIsCachedOffline(cached);
      }
    }

    checkOfflineCache();
    return () => {
      cancelled = true;
    };
  }, [capsule.id, capsule.durationSeconds, streamPath]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    setLoadError(null);

    if (el.paused) {
      try {
        await el.play();
        setIsPlaying(true);
        onPlay?.();
      } catch {
        setIsPlaying(false);
        setLoadError("No se pudo reproducir la audio-cápsula en este momento.");
      }
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const skipBy = (deltaSeconds: number) => {
    const el = audioRef.current;
    if (!el) return;
    const maxTime = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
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
    const idx = PLAYBACK_SPEEDS.indexOf(speed);
    const next = PLAYBACK_SPEEDS[(idx + 1) % PLAYBACK_SPEEDS.length];
    setSpeed(next);
  };

  const effectiveDuration = duration > 0 ? duration : Math.max(1, currentTime);

  return (
    <div className="rounded-2xl border border-black/10 bg-white p-3.5 shadow-sm sm:p-4">
      <audio
        ref={audioRef}
        src={audioSrc}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
          }
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onEnded={() => setIsPlaying(false)}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
        onError={() => {
          setIsPlaying(false);
          setLoadError("Audio no disponible sin conexión o aún no descargado.");
        }}
      />

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#007AFF] dark:bg-blue-500/15 dark:text-blue-400">
            <Volume2 className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="break-words text-sm font-bold text-[#1C1C1E]">
              {capsule.title}
            </h4>
            {capsule.summary && (
              <p className="mt-0.5 break-words text-xs text-[#636366]">{capsule.summary}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-[#F2F2F7] px-2.5 py-1 text-[11px] font-semibold text-[#3A3A3C]">
            {formatPlayerTime(duration)} · {formatAudioBytesCompact(capsule.fileSizeBytes)}
          </span>
          {isCachedOffline && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-[#248A3D] dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
              <HardDriveDownload className="h-3 w-3 shrink-0" />
              <span>Sin conexión</span>
            </span>
          )}
        </div>
      </div>

      <div className="mt-3 space-y-2">
        <div className="flex items-center gap-2">
          <span className="w-10 shrink-0 text-right text-[11px] font-medium tabular-nums text-[#636366]">
            {formatPlayerTime(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={effectiveDuration}
            step={1}
            value={Math.min(currentTime, effectiveDuration)}
            onChange={(e) => handleScrub(Number(e.target.value))}
            aria-label={`Progreso de ${capsule.title}`}
            className="h-2 min-w-0 flex-1 cursor-pointer accent-[#007AFF]"
          />
          <span className="w-10 shrink-0 text-[11px] font-medium tabular-nums text-[#636366]">
            {formatPlayerTime(duration)}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? "Pausar audio" : "Reproducir audio"}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#007AFF] px-3.5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 active:scale-[0.98]"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-4 w-4 shrink-0" />
                  <span>Pausar</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 shrink-0" />
                  <span>Escuchar</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => skipBy(-10)}
              aria-label="Retroceder 10 segundos"
              className="inline-flex min-h-[40px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-black/10 bg-[#F2F2F7] px-2.5 py-2 text-xs font-semibold text-[#1C1C1E] hover:bg-black/5"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span>-10s</span>
            </button>

            <button
              type="button"
              onClick={() => skipBy(10)}
              aria-label="Adelantar 10 segundos"
              className="inline-flex min-h-[40px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-black/10 bg-[#F2F2F7] px-2.5 py-2 text-xs font-semibold text-[#1C1C1E] hover:bg-black/5"
            >
              <RotateCw className="h-3.5 w-3.5 shrink-0" />
              <span>+10s</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={cycleSpeed}
              aria-label="Cambiar velocidad de reproducción"
              className="inline-flex min-h-[40px] min-w-[48px] items-center justify-center rounded-xl border border-black/10 bg-[#F2F2F7] px-3 py-1.5 text-xs font-bold text-[#1C1C1E] hover:bg-black/5 sm:hidden"
            >
              {speed}x
            </button>
            <div className="hidden flex-wrap items-center gap-1 sm:flex">
              {PLAYBACK_SPEEDS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSpeed(opt)}
                  className={`min-h-[40px] rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    speed === opt
                      ? "bg-[#1C1C1E] text-white dark:bg-[#0A84FF]"
                      : "bg-[#F2F2F7] text-[#3A3A3C] hover:bg-black/5"
                  }`}
                >
                  {opt}x
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {loadError && (
        <div className="mt-2.5 flex items-center gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-[#D70015] dark:bg-red-500/15 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}
    </div>
  );
}
