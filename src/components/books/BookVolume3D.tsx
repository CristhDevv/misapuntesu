"use client";

import {
  Star,
  MoreHorizontal,
  Edit3,
  Download,
  Trash2,
  Cloud,
  HardDrive,
  Plus,
} from "lucide-react";
import type { LibraryBookItem } from "./LibraryView";
import {
  getDeterministicBookStyle,
  type ShelfFinish,
} from "@/lib/books/shelf-layout";

interface BookVolume3DProps {
  book: LibraryBookItem;
  isOpening: boolean;
  animIndex: number;
  openMenuId: string | null;
  setOpenMenuId: (id: string | null) => void;
  onOpen: (book: LibraryBookItem) => void;
  onToggleFavorite: (book: LibraryBookItem) => void;
  onEdit: (book: LibraryBookItem) => void;
  onExportHighlights: (book: LibraryBookItem) => void;
  onDelete: (book: LibraryBookItem) => void;
}

export function BookVolume3D({
  book,
  isOpening,
  animIndex,
  openMenuId,
  setOpenMenuId,
  onOpen,
  onToggleFavorite,
  onEdit,
  onExportHighlights,
  onDelete,
}: BookVolume3DProps) {
  const { palette, pageEdgePx } = getDeterministicBookStyle(
    book.id,
    book.title,
    book.totalPages,
    book.fileSizeBytes
  );
  const isReading = book.status === "READING" && book.progressPercent > 0;

  return (
    <div
      style={{ animationDelay: `${Math.min(animIndex, 12) * 38}ms` }}
      className="animate-shelf-book-enter group relative flex flex-col items-center w-full max-w-[164px] mx-auto"
    >
      {/* Cinta separadora de seda si está en lectura */}
      {isReading && (
        <div
          className="book-ribbon-sway pointer-events-none absolute -top-2 right-6 z-20 w-3.5 h-7 rounded-b-sm shadow-sm"
          style={{
            background: "linear-gradient(180deg, #FF3B30 0%, #D70015 100%)",
            clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%)",
          }}
        />
      )}

      {/* Volumen 3D apoyado en la repisa */}
      <div className="shelf-stage relative w-full">
        <button
          type="button"
          onClick={() => onOpen(book)}
          className={`book-volume-3d relative w-full aspect-[2/3] rounded-r-xl rounded-l-[5px] text-left focus:outline-none ${
            isOpening ? "book-volume-opening" : ""
          }`}
          style={{
            boxShadow:
              "0 14px 24px -10px rgba(0,0,0,0.34), 2px 4px 10px -2px rgba(0,0,0,0.16)",
          }}
          aria-label={`Abrir ${book.title}`}
        >
          {/* Borde derecho de hojas apiladas */}
          <div
            className="pointer-events-none absolute top-[4px] bottom-[4px] -right-[5px] rounded-r-[4px] border-y border-r border-black/15"
            style={{
              width: `${pageEdgePx}px`,
              background:
                "repeating-linear-gradient(90deg, #FBF8F1 0px, #FBF8F1 1.5px, #E6DFD1 2.5px)",
            }}
          />

          {/* Portada */}
          <div
            className="relative w-full h-full rounded-r-xl rounded-l-[5px] overflow-hidden border border-black/10"
            style={{
              background: book.coverDataUrl
                ? "#FFFFFF"
                : `linear-gradient(145deg, ${palette.bg} 0%, ${palette.bgSecondary} 100%)`,
            }}
          >
            {book.coverDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={book.coverDataUrl}
                alt={book.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <div
                className="w-full h-full p-3.5 pl-4 flex flex-col justify-between relative"
                style={{ color: palette.ink }}
              >
                {/* Franja editorial de materia o formato */}
                <div className="flex items-center justify-between gap-1">
                  <span
                    className="text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded-sm"
                    style={{
                      backgroundColor: palette.band,
                      color: palette.ink,
                    }}
                  >
                    {book.format}
                  </span>
                  {book.subject && (
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/40"
                      style={{ backgroundColor: book.subject.color }}
                      title={book.subject.name}
                    />
                  )}
                </div>

                {/* Título editorial */}
                <div className="my-auto py-2">
                  <div
                    className="w-6 h-[2px] mb-2 rounded-full opacity-75"
                    style={{ backgroundColor: palette.accent }}
                  />
                  <p className="font-serif text-[13px] font-bold leading-snug line-clamp-4 tracking-tight">
                    {book.title}
                  </p>
                </div>

                {/* Autor al pie */}
                <div className="pt-1 border-t border-white/10">
                  <p className="text-[10px] opacity-80 truncate">
                    {book.author || book.subject?.name || "Edición de estudio"}
                  </p>
                </div>
              </div>
            )}

            {/* Hendidura e iluminación física del lomo izquierdo */}
            <div
              className="pointer-events-none absolute inset-y-0 left-0 w-4"
              style={{
                background:
                  "linear-gradient(90deg, rgba(0,0,0,0.28) 0%, rgba(255,255,255,0.22) 28%, rgba(0,0,0,0.08) 48%, transparent 100%)",
              }}
            />

            {/* Progreso ultrafino al pie de la cubierta */}
            {book.progressPercent > 0 && (
              <div className="pointer-events-none absolute bottom-0 inset-x-0 h-1 bg-black/25">
                <div
                  className="h-full bg-[#34C759] transition-all"
                  style={{ width: `${Math.min(100, book.progressPercent)}%` }}
                />
              </div>
            )}
          </div>
        </button>

        {/* Botones flotantes sutiles (Favorito + Menú) */}
        <div className="absolute top-2 right-2 z-20 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-200">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(book);
            }}
            className={`w-7 h-7 rounded-full backdrop-blur-md flex items-center justify-center shadow-sm transition-transform hover:scale-110 ${
              book.isFavorite
                ? "bg-white/95 text-[#FF9500]"
                : "bg-black/45 text-white hover:bg-black/65"
            }`}
            aria-label="Favorito"
          >
            <Star
              className="w-3.5 h-3.5"
              fill={book.isFavorite ? "currentColor" : "none"}
            />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenuId(openMenuId === book.id ? null : book.id);
              }}
              className="w-7 h-7 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md text-white flex items-center justify-center shadow-sm transition-transform hover:scale-110"
              aria-label="Más opciones"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>

            {openMenuId === book.id && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-9 z-40 w-52 bg-white/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-black/10 py-1.5 text-xs text-[#1C1C1E]"
              >
                <button
                  type="button"
                  onClick={() => onEdit(book)}
                  className="w-full px-3.5 py-2.5 text-left flex items-center gap-2 hover:bg-[#F2F2F7]"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Editar datos y materia</span>
                </button>
                <button
                  type="button"
                  onClick={() => onExportHighlights(book)}
                  className="w-full px-3.5 py-2.5 text-left flex items-center gap-2 hover:bg-[#F2F2F7]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar subrayados (.md)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    onDelete(book);
                  }}
                  className="w-full px-3.5 py-2.5 text-left flex items-center gap-2 hover:bg-red-50 text-[#FF3B30]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Eliminar libro</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sombra de contacto directamente sobre la superficie de la repisa */}
      <div className="pointer-events-none w-[90%] h-2 -mt-0.5 rounded-full bg-black/30 blur-[3px] transition-all duration-300 group-hover:w-[74%] group-hover:opacity-55" />
    </div>
  );
}

export function BookShelfLabel({
  book,
  finish = "oak",
  onOpen,
}: {
  book: LibraryBookItem;
  finish?: ShelfFinish;
  onOpen: (book: LibraryBookItem) => void;
}) {
  const titleCls =
    finish === "walnut"
      ? "text-[#F5ECE2] hover:text-[#93C5FD]"
      : finish === "oak"
      ? "text-[#2C1E12] hover:text-[#0051A8]"
      : "text-[#1C1C1E] hover:text-[#007AFF]";

  const metaCls =
    finish === "walnut"
      ? "text-[#D4C3B2]"
      : finish === "oak"
      ? "text-[#6E5338]"
      : "text-[#6E6E73]";

  return (
    <div className="w-full max-w-[164px] mx-auto pt-2.5 px-1 text-center space-y-0.5">
      <button
        type="button"
        onClick={() => onOpen(book)}
        className={`text-xs font-semibold line-clamp-2 leading-snug transition-colors block w-full ${titleCls}`}
      >
        {book.title}
      </button>
      <div className={`flex items-center justify-center gap-1.5 text-[10px] ${metaCls}`}>
        <span className="truncate max-w-[100px]">
          {book.subject ? `${book.subject.emoji} ${book.subject.name}` : book.format}
        </span>
        <span>·</span>
        <span
          className="inline-flex items-center gap-0.5"
          title={
            book.storageMode === "SUPABASE_CLOUD"
              ? "Sincronizado en nube"
              : "Solo en este dispositivo"
          }
        >
          {book.storageMode === "SUPABASE_CLOUD" ? (
            <Cloud className="w-2.5 h-2.5" />
          ) : (
            <HardDrive className="w-2.5 h-2.5" />
          )}
          {Math.round(book.progressPercent)}%
        </span>
      </div>
    </div>
  );
}

export function EmptyShelfBookSlot({
  finish = "oak",
  onClick,
}: {
  finish?: ShelfFinish;
  onClick: () => void;
}) {
  const borderCls =
    finish === "walnut"
      ? "border-white/25 text-[#EFE3D6]/80 hover:border-white/50 hover:bg-white/5"
      : finish === "oak"
      ? "border-[#7A542E]/30 text-[#5C3D1E]/80 hover:border-[#7A542E]/55 hover:bg-black/5"
      : "border-black/15 text-[#6E6E73] hover:border-[#007AFF]/50 hover:bg-white/60";

  return (
    <div className="flex flex-col items-center w-full max-w-[164px] mx-auto">
      <button
        type="button"
        onClick={onClick}
        className={`w-full aspect-[2/3] rounded-r-xl rounded-l-[5px] border-2 border-dashed flex flex-col items-center justify-center gap-2 transition-all duration-300 hover:-translate-y-1 ${borderCls}`}
      >
        <span className="w-9 h-9 rounded-full bg-black/10 flex items-center justify-center">
          <Plus className="w-4 h-4" />
        </span>
        <span className="text-[11px] font-semibold px-2 text-center">
          Importar libro
        </span>
      </button>
      <div className="pointer-events-none w-[82%] h-1.5 -mt-0.5 rounded-full bg-black/15 blur-[2px]" />
    </div>
  );
}

interface BookSpine3DProps {
  book: LibraryBookItem;
  isOpening: boolean;
  animIndex: number;
  onOpen: (book: LibraryBookItem) => void;
}

export function BookSpine3D({
  book,
  isOpening,
  animIndex,
  onOpen,
}: BookSpine3DProps) {
  const { palette, spineHeightPx, spineWidthPx } = getDeterministicBookStyle(
    book.id,
    book.title,
    book.totalPages,
    book.fileSizeBytes
  );

  return (
    <div
      style={{ animationDelay: `${Math.min(animIndex, 18) * 28}ms` }}
      className="animate-shelf-book-enter group relative flex flex-col items-center justify-end shrink-0"
    >
      {/* Tarjeta flotante al pasar el cursor */}
      <div className="pointer-events-none opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 absolute -top-20 left-1/2 -translate-x-1/2 z-30 w-48 bg-white/95 backdrop-blur-xl rounded-2xl p-2.5 shadow-xl border border-black/10 text-left">
        <p className="text-xs font-bold text-[#1C1C1E] line-clamp-2 leading-snug">
          {book.title}
        </p>
        <p className="text-[10px] text-[#8E8E93] truncate mt-0.5">
          {book.author || book.format} · {Math.round(book.progressPercent)}%
        </p>
      </div>

      <button
        type="button"
        onClick={() => onOpen(book)}
        style={{
          height: `${spineHeightPx}px`,
          width: `${spineWidthPx}px`,
          background: `linear-gradient(90deg, rgba(255,255,255,0.22) 0%, ${palette.bg} 18%, ${palette.bgSecondary} 85%, rgba(0,0,0,0.32) 100%)`,
          color: palette.ink,
          boxShadow:
            "2px 6px 14px -4px rgba(0,0,0,0.32), inset 0 1px 0 rgba(255,255,255,0.25)",
        }}
        className={`book-spine-3d relative rounded-t-[5px] rounded-b-[2px] border-x border-t border-black/15 flex flex-col items-center justify-between py-3 px-1 cursor-pointer focus:outline-none ${
          isOpening ? "book-volume-opening" : ""
        }`}
        aria-label={`Abrir ${book.title}`}
      >
        {/* Banda superior */}
        <div
          className="w-full h-[3px] rounded-full opacity-75 shrink-0"
          style={{ backgroundColor: palette.accent }}
        />

        {/* Título vertical en el lomo */}
        <span
          className="font-serif text-[11px] font-semibold tracking-wide truncate max-h-[132px] my-1 select-none"
          style={{
            writingMode: "vertical-rl",
            transform: "rotate(180deg)",
          }}
        >
          {book.title}
        </span>

        {/* Pie del lomo: punto de materia + formato */}
        <div className="flex flex-col items-center gap-1 shrink-0">
          {book.subject && (
            <span
              className="w-2.5 h-2.5 rounded-full border border-white/50"
              style={{ backgroundColor: book.subject.color }}
              title={book.subject.name}
            />
          )}
          <span className="text-[8px] font-bold uppercase tracking-wider opacity-75">
            {book.format}
          </span>
          <div
            className="w-full h-[2px] rounded-full opacity-75"
            style={{ backgroundColor: palette.accent }}
          />
        </div>
      </button>
    </div>
  );
}

export function PhysicalShelfPlank({ finish }: { finish: ShelfFinish }) {
  const topSurface =
    finish === "oak"
      ? "linear-gradient(180deg, #BA8950 0%, #DFBC8A 55%, #ECCEA0 100%)"
      : finish === "walnut"
      ? "linear-gradient(180deg, #321E11 0%, #533622 55%, #6B4930 100%)"
      : "linear-gradient(180deg, #DCDCE2 0%, #F4F4F7 55%, #FFFFFF 100%)";

  const plankCls =
    finish === "oak"
      ? "shelf-plank-oak"
      : finish === "walnut"
      ? "shelf-plank-walnut"
      : "shelf-plank-gallery";

  return (
    <div data-testid="shelf-plank" className="relative w-full select-none">
      {/* Plano superior en perspectiva donde apoyan los libros */}
      <div
        className="h-3.5 w-full"
        style={{
          background: topSurface,
          boxShadow: "inset 0 3px 6px rgba(0,0,0,0.12)",
        }}
      />
      {/* Canto frontal grueso de madera/acabado */}
      <div className={`h-4.5 w-full ${plankCls}`} />
      {/* Sombra proyectada debajo de la repisa sobre el fondo */}
      <div className="h-4 w-full bg-gradient-to-b from-black/20 to-transparent pointer-events-none" />
    </div>
  );
}
