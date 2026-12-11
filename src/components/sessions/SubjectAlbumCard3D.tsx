"use client";

import type { CSSProperties, MouseEvent } from "react";
import { useRef } from "react";
import { ArrowRight, Film, Headphones } from "lucide-react";
import type { SubjectSessionAlbum } from "@/lib/sessions-media";

export interface SubjectAlbumCard3DProps {
  album: SubjectSessionAlbum;
  isPlayingThisAlbum: boolean;
  onOpen: (subjectId: string) => void;
  staggerIndex?: number;
}

export function SubjectAlbumCard3D({
  album,
  isPlayingThisAlbum,
  onOpen,
  staggerIndex = 0,
}: SubjectAlbumCard3DProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);

  const handleMouseMove = (e: MouseEvent<HTMLButtonElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;

    const tiltX = ((0.5 - py) * 10).toFixed(2);
    const tiltY = ((px - 0.5) * 12).toFixed(2);
    const glareX = `${Math.round(px * 100)}%`;
    const glareY = `${Math.round(py * 100)}%`;

    el.style.setProperty("--tilt-x", `${tiltX}deg`);
    el.style.setProperty("--tilt-y", `${tiltY}deg`);
    el.style.setProperty("--glare-x", glareX);
    el.style.setProperty("--glare-y", glareY);
  };

  const handleMouseLeave = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty("--tilt-x", "0deg");
    el.style.setProperty("--tilt-y", "0deg");
  };

  const stageStyle = {
    "--stagger": staggerIndex,
  } as CSSProperties;

  return (
    <button
      type="button"
      onClick={() => onOpen(album.subjectId)}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      data-testid="subject-album-card-3d"
      data-subject-id={album.subjectId}
      data-playing={isPlayingThisAlbum ? "true" : "false"}
      style={stageStyle}
      className="vinyl-album-stage episode-cascade-in group relative w-full text-left pr-14 sm:pr-16 py-1.5 focus:outline-hidden cursor-pointer"
    >
      {/* Disco de vinilo detrás de la carátula que se desliza y gira en hover / reproducción */}
      <div
        aria-hidden="true"
        className="vinyl-disc absolute top-1/2 -translate-y-1/2 right-14 sm:right-16 w-28 h-28 sm:w-36 sm:h-36 flex items-center justify-center pointer-events-none z-0"
      >
        <div
          className="vinyl-disc-rotor relative w-full h-full rounded-full flex items-center justify-center"
          data-spinning={isPlayingThisAlbum ? "true" : "false"}
        >
          <div className="vinyl-disc-sheen absolute inset-0" />
          <div
            className="w-11 h-11 sm:w-14 sm:h-14 rounded-full flex items-center justify-center shadow-inner border border-white/30"
            style={{
              backgroundColor: album.subjectColor,
            }}
          >
            <div className="w-3 h-3 rounded-full bg-white/95 shadow-xs" />
          </div>
        </div>
      </div>

      {/* Estuche frontal 3D opaco con inclinación al cursor y reflejo especular */}
      <div
        ref={cardRef}
        className={`vinyl-album-card relative z-20 isolate rounded-3xl p-5 sm:p-6 min-h-[210px] flex flex-col justify-between overflow-hidden border bg-white dark:bg-[#1C1C1E] transition-shadow ${
          isPlayingThisAlbum
            ? "border-[#007AFF]/50 shadow-xl"
            : "border-black/10 dark:border-white/12 shadow-md group-hover:shadow-2xl"
        }`}
        style={{
          backgroundColor: "var(--surface, #FFFFFF)",
          backgroundImage: `linear-gradient(145deg, ${album.subjectColor}12 0%, transparent 56%)`,
        }}
      >
        {/* Lomo brillante lateral izquierdo tipo estuche de edición especial */}
        <div
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-1.5 opacity-95 z-10"
          style={{
            backgroundColor: album.subjectColor,
          }}
        />

        {/* Capa de reflejo especular 3D detrás del texto */}
        <div aria-hidden="true" className="vinyl-album-glare absolute inset-0 rounded-3xl z-0" />

        {/* Fila superior: píldora de alto contraste + ondas si suena */}
        <div className="relative z-10 flex items-center justify-between gap-2 pl-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-tight bg-[#F2F2F7] dark:bg-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] border border-black/8 dark:border-white/15">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: album.subjectColor }}
            />
            <span>
              {album.sessionCount} {album.sessionCount === 1 ? "clase" : "clases"}
            </span>
          </span>

          {isPlayingThisAlbum ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#007AFF] text-white text-[11px] font-bold shadow-xs">
              <span className="inline-flex items-end gap-0.5 h-3" aria-hidden="true">
                <span className="eq-bar eq-bar-1 w-0.5 h-full bg-white rounded-full" />
                <span className="eq-bar eq-bar-2 w-0.5 h-full bg-white rounded-full" />
                <span className="eq-bar eq-bar-3 w-0.5 h-full bg-white rounded-full" />
                <span className="eq-bar eq-bar-4 w-0.5 h-full bg-white rounded-full" />
              </span>
              <span>Sonando</span>
            </span>
          ) : (
            <span className="text-[11px] font-semibold text-[#48484A] dark:text-[#D1D1D6]">
              Álbum
            </span>
          )}
        </div>

        {/* Centro: medallón + nombre de materia + última clase */}
        <div className="relative z-10 space-y-2 my-3 pl-2">
          <div className="flex items-center gap-3">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shrink-0 shadow-xs border border-black/10 dark:border-white/15 bg-[#F9F9FB] dark:bg-white/10"
              style={{
                boxShadow: `0 6px 16px -6px ${album.subjectColor}45`,
              }}
            >
              <span>{album.subjectEmoji}</span>
            </div>
            <h2 className="text-base sm:text-lg font-bold text-[#1C1C1E] dark:text-[#FFFFFF] leading-snug line-clamp-2 group-hover:text-[#0055B8] dark:group-hover:text-[#60A5FA] transition-colors">
              {album.subjectName}
            </h2>
          </div>

          <p className="text-xs font-medium text-[#3A3A3C] dark:text-[#D1D1D6] line-clamp-1">
            Última: {album.latestSessionTitle}
          </p>
        </div>

        {/* Fila inferior: resumen de audios, clips y flecha animada */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/8 dark:border-white/12 pl-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#007AFF]/12 text-[#0055B8] dark:bg-[#0A84FF]/22 dark:text-[#7CC4FF] text-[11px] font-semibold">
              <Headphones className="w-3 h-3" />
              <span>
                {album.audioCount} {album.audioCount === 1 ? "audio" : "audios"}
              </span>
            </span>

            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#AF52DE]/12 text-[#6D28D9] dark:bg-[#BF5AF2]/22 dark:text-[#E2B8FF] text-[11px] font-semibold">
              <Film className="w-3 h-3" />
              <span>
                {album.clipsCount} {album.clipsCount === 1 ? "clip" : "clips"}
              </span>
            </span>
          </div>

          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0055B8] dark:text-[#60A5FA] transition-transform duration-300 group-hover:translate-x-1 ml-auto">
            <span>Abrir álbum</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </div>
      </div>
    </button>
  );
}
