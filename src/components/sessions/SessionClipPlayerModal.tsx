"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  X,
  Play,
  RotateCcw,
  RotateCw,
  Clock,
  Film,
  Loader2,
  Trash2,
  AudioLines,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  formatClipRange,
  formatClipSeconds,
  type SessionVideoClipViewItem,
} from "@/lib/session-clips";
import { deleteSessionClipAction } from "@/server/actions";

interface StreamResponse {
  id: string;
  sessionId: string;
  title: string;
  summary: string;
  signedUrl: string;
  thumbnailUrl: string | null;
  mimeType: string;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
}

interface SessionClipPlayerModalProps {
  clip: SessionVideoClipViewItem | null;
  isOpen: boolean;
  onClose: () => void;
  canDelete?: boolean;
  onDeleted?: (clipId: string) => void;
  showSessionLink?: boolean;
  clipPositionLabel?: string;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2] as const;

export function SessionClipPlayerModal({
  clip,
  isOpen,
  onClose,
  canDelete = false,
  onDeleted,
  showSessionLink = false,
  clipPositionLabel,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
}: SessionClipPlayerModalProps) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPending, startTransition] = useTransition();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [streamData, setStreamData] = useState<StreamResponse | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!isOpen || !clip) {
      setStreamData(null);
      setError(null);
      setConfirmDelete(false);
      return;
    }

    let cancelled = false;
    setStreamData(null);
    setLoading(true);
    setError(null);
    setConfirmDelete(false);
    setPlaybackRate(1);

    fetch(`/api/sessions/clips/${encodeURIComponent(clip.id)}/stream`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || "No se pudo cargar el clip.");
        }
        return json as StreamResponse;
      })
      .then((data) => {
        if (!cancelled) {
          setStreamData(data);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError((err as Error).message || "No se pudo reproducir este clip.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, clip]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, streamData]);

  if (!isOpen || !clip) return null;

  const seekBy = (delta: number) => {
    const el = videoRef.current;
    if (!el) return;
    const next = Math.max(0, Math.min(el.duration || Infinity, el.currentTime + delta));
    el.currentTime = next;
  };

  const handleConfirmDelete = () => {
    startTransition(async () => {
      const res = await deleteSessionClipAction(clip.id);
      if (res.success) {
        onDeleted?.(clip.id);
        onClose();
        router.refresh();
      } else {
        setError(res.error || "No se pudo eliminar el clip.");
        setConfirmDelete(false);
      }
    });
  };

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      data-testid="session-clip-player-modal"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/45 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl p-4 sm:p-6 space-y-4 max-h-[92dvh] overflow-y-auto"
      >
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-black/5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#AF52DE]/10 text-[#8944AB] text-[11px] font-bold">
                <Film className="w-3 h-3" />
                <span>Clip del profesor</span>
              </span>
              {clipPositionLabel && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#1C1C1E] text-white text-[11px] font-bold">
                  {clipPositionLabel}
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F2F2F7] text-[#636366] text-[11px] font-semibold">
                <Clock className="w-3 h-3" />
                <span>
                  {formatClipRange(clip.startSeconds, clip.endSeconds)} ·{" "}
                  {formatClipSeconds(clip.durationSeconds)}
                </span>
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-bold text-[#1C1C1E] leading-snug">
              {clip.title}
            </h3>
            {clip.topicTitle && clip.topicTitle !== clip.title && (
              <p className="text-xs text-[#636366] truncate">Capítulo: {clip.topicTitle}</p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar reproductor"
            className="p-2 rounded-full text-[#8E8E93] hover:text-[#1C1C1E] hover:bg-black/5 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Viewport de video */}
        <div className="w-full aspect-video rounded-2xl overflow-hidden bg-[#1C1C1E] flex items-center justify-center relative border border-black/10">
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-white/80 text-xs">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span>Preparando reproducción segura...</span>
            </div>
          ) : error ? (
            <div className="p-5 text-center space-y-2 max-w-sm">
              <AlertCircle className="w-6 h-6 text-red-400 mx-auto" />
              <p className="text-xs text-white/90 leading-relaxed">{error}</p>
            </div>
          ) : streamData?.signedUrl ? (
            <video
              ref={videoRef}
              key={streamData.signedUrl}
              data-testid="session-clip-video-element"
              src={streamData.signedUrl}
              poster={streamData.thumbnailUrl || undefined}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={() => {
                if (videoRef.current) {
                  videoRef.current.playbackRate = playbackRate;
                }
              }}
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <div className="flex flex-col items-center gap-2 text-white/70 text-xs">
              <Play className="w-6 h-6" />
              <span>Video no disponible</span>
            </div>
          )}
        </div>

        {/* Controles rápidos de estudio (velocidad + salto ±10s) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!streamData?.signedUrl}
              onClick={() => seekBy(-10)}
              className="min-h-[38px] px-3 rounded-xl bg-[#F2F2F7] text-[#1C1C1E] text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#E5E5EA] disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>10s</span>
            </button>
            <button
              type="button"
              disabled={!streamData?.signedUrl}
              onClick={() => seekBy(10)}
              className="min-h-[38px] px-3 rounded-xl bg-[#F2F2F7] text-[#1C1C1E] text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#E5E5EA] disabled:opacity-40"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>+10s</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {SPEED_OPTIONS.map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => setPlaybackRate(rate)}
                className={`min-h-[36px] px-2.5 rounded-xl text-xs font-bold border transition-colors ${
                  playbackRate === rate
                    ? "bg-[#1C1C1E] text-white border-[#1C1C1E]"
                    : "bg-white text-[#636366] border-black/10 hover:text-[#1C1C1E]"
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>
        </div>

        {/* Resumen / cita del profesor */}
        {clip.summary && (
          <div className="p-3.5 rounded-2xl bg-[#F2F2F7] space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#007AFF] block">
              Qué explica el profesor aquí
            </span>
            <p className="text-xs sm:text-sm text-[#1C1C1E] leading-relaxed whitespace-pre-wrap">
              {clip.summary}
            </p>
          </div>
        )}

        {/* Pie: navegación de playlist, enlace a sesión y/o eliminar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/5">
          <div className="flex flex-wrap items-center gap-2">
            {(hasPrev || hasNext) && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={onPrev}
                  data-testid="clip-player-prev"
                  className="min-h-[38px] px-3 rounded-xl bg-[#F2F2F7] text-[#1C1C1E] text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#E5E5EA] disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Anterior</span>
                </button>
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={onNext}
                  data-testid="clip-player-next"
                  className="min-h-[38px] px-3 rounded-xl bg-[#F2F2F7] text-[#1C1C1E] text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#E5E5EA] disabled:opacity-40"
                >
                  <span>Siguiente</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {showSessionLink && (
              <Link
                href={`/sessions/${clip.sessionId}`}
                onClick={onClose}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#007AFF]/10 text-[#007AFF] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#007AFF]/15"
              >
                <AudioLines className="w-3.5 h-3.5" />
                <span>Abrir sesión completa</span>
              </Link>
            )}

            {canDelete && !confirmDelete && (
              <button
                type="button"
                disabled={isPending}
                onClick={() => setConfirmDelete(true)}
                className="min-h-[38px] px-3 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Eliminar clip</span>
              </button>
            )}

            {canDelete && confirmDelete && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleConfirmDelete}
                  className="min-h-[36px] px-3 rounded-xl bg-red-600 text-white text-xs font-semibold"
                >
                  {isPending ? "Eliminando..." : "Confirmar borrado"}
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[36px] px-2.5 rounded-xl text-xs font-semibold text-[#636366]"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl bg-[#F2F2F7] text-[#1C1C1E] text-xs font-semibold hover:bg-[#E5E5EA] ml-auto"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
