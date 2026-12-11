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

    const tiltX = ((0.5 - py) * 11).toFixed(2);
    const tiltY = ((px - 0.5) * 13).toFixed(2);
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
      className="vinyl-album-stage episode-cascade-in group relative w-full text-left pr-10 sm:pr-14 py-1.5 focus:outline-hidden cursor-pointer"
    >
      {/* Disco de vinilo detrás de la carátula que se desliza y gira en hover / reproducción */}
      <div
        aria-hidden="true"
        className="vinyl-disc absolute top-1/2 -translate-y-1/2 right-10 sm:right-14 w-28 h-28 sm:w-36 sm:h-36 flex items-center justify-center pointer-events-none z-0"
      >
        <div
          className="vinyl-disc-rotor relative w-full h-full rounded-full flex items-center justify-center"
          data-spinning={isPlayingThisAlbum ? "true" : "false"}
        >
          <div className="vinyl-disc-sheen absolute inset-0" />
          <div
            className="w-11 h-11 sm:w-14 sm:h-14 rounded-full flex items-center justify-center shadow-inner border border-white/30"
            style={{
              background: `linear-gradient(135deg, ${album.subjectColor}, ${album.subjectColor}BB)`,
            }}
          >
            <div className="w-3 h-3 rounded-full bg-white/90 shadow-xs" />
          </div>
        </div>
      </div>

      {/* Estuche frontal 3D con inclinación al cursor y reflejo especular */}
      <div
        ref={cardRef}
        className={`vinyl-album-card relative z-10 rounded-3xl p-5 sm:p-6 min-h-[210px] flex flex-col justify-between overflow-hidden border bg-white dark:bg-[#1C1C1E] transition-shadow ${
          isPlayingThisAlbum
            ? "border-[#007AFF]/45 shadow-xl"
            : "border-black/8 dark:border-white/10 shadow-md group-hover:shadow-2xl"
        }`}
        style={{
          background: `linear-gradient(145deg, ${album.subjectColor}1A 0%, ${album.subjectColor}08 42%, var(--surface, #FFFFFF) 100%)`,
        }}
      >
        {/* Lomo brillante lateral izquierdo tipo estuche de edición especial */}
        <div
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-1.5 opacity-90"
          style={{
            background: `linear-gradient(180deg, ${album.subjectColor}, ${album.subjectColor}66)`,
          }}
        />

        {/* Capa de reflejo especular 3D */}
        <div aria-hidden="true" className="vinyl-album-glare absolute inset-0 rounded-3xl" />

        {/* Fila superior: contador de clases + ondas si suena */}
        <div className="relative z-10 flex items-center justify-between gap-2 pl-1.5">
          <span
            className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold tracking-tight"
            style={{
              backgroundColor: `${album.subjectColor}1A`,
              color: album.subjectColor,
            }}
          >
            {album.sessionCount} {album.sessionCount === 1 ? "clase" : "clases"}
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
            <span className="text-[11px] font-semibold text-[#8E8E93] opacity-80 group-hover:opacity-100 transition-opacity">
              Álbum
            </span>
          )}
        </div>

        {/* Centro: medallón + nombre de materia + última clase */}
        <div className="relative z-10 space-y-2 my-3 pl-1.5">
          <div className="flex items-center gap-3">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shrink-0 shadow-xs border border-black/5 bg-white/85 dark:bg-white/10"
              style={{
                boxShadow: `0 6px 16px -6px ${album.subjectColor}55`,
              }}
            >
              <span>{album.subjectEmoji}</span>
            </div>
            <h2 className="text-base sm:text-lg font-bold text-[#1C1C1E] leading-snug line-clamp-2 group-hover:text-[#007AFF] transition-colors">
              {album.subjectName}
            </h2>
          </div>

          <p className="text-xs text-[#636366] line-clamp-1">
            Última: {album.latestSessionTitle}
          </p>
        </div>

        {/* Fila inferior: resumen de audios, clips y flecha animada */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/5 dark:border-white/10 pl-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#007AFF]/10 text-[#007AFF] text-[11px] font-semibold">
              <Headphones className="w-3 h-3" />
              <span>
                {album.audioCount} {album.audioCount === 1 ? "audio" : "audios"}
              </span>
            </span>

            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#AF52DE]/10 text-[#8944AB] text-[11px] font-semibold">
              <Film className="w-3 h-3" />
              <span>
                {album.clipsCount} {album.clipsCount === 1 ? "clip" : "clips"}
              </span>
            </span>
          </div>

          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#007AFF] transition-transform duration-300 group-hover:translate-x-1 ml-auto">
            <span>Abrir álbum</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </div>
      </div>
    </button>
  );
}
