"use client";

import { useState } from "react";
import {
  Star,
  Pencil,
  Copy,
  Trash2,
  RotateCw,
  Lightbulb,
  Maximize2,
  CheckCircle2,
  Clock,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  FlashcardBgKey,
  getFlashcardBgMeta,
  getFlashcardStatus,
  getPastelTheme,
  parseFlashcardTags,
  sanitizeBackgroundImageUrl,
} from "@/lib/flashcards";
import { normalizeInlineLatexSymbols } from "@/lib/rich-text";
import type { StudioFlashcard } from "./FlashcardFormModal";

export function getCardSurfaceClass(bgKey: FlashcardBgKey): string {
  switch (bgKey) {
    case "lined":
      return "fc-pastel-card fc-bg-lined";
    case "dots":
      return "fc-pastel-card fc-bg-dots";
    case "grid":
      return "fc-pastel-card fc-bg-grid";
    case "sunset":
      return "fc-pastel-card fc-bg-sunset";
    case "aurora":
      return "fc-pastel-card fc-bg-aurora";
    case "breeze":
      return "fc-pastel-card fc-bg-breeze";
    case "starry":
      return "fc-bg-starry";
    default:
      return "fc-pastel-card";
  }
}

interface PhysicalFlashcardTileProps {
  card: StudioFlashcard;
  todayIso: string;
  onToggleFavorite: (cardId: string) => void;
  onEdit: (card: StudioFlashcard) => void;
  onDuplicate: (cardId: string) => void;
  onDelete: (card: StudioFlashcard) => void;
  onExpand: (card: StudioFlashcard) => void;
}

export function PhysicalFlashcardTile({
  card,
  todayIso,
  onToggleFavorite,
  onEdit,
  onDuplicate,
  onDelete,
  onExpand,
}: PhysicalFlashcardTileProps) {
  const [isFlipped, setIsFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });

  const theme = getPastelTheme(card.color);
  const bgMeta = getFlashcardBgMeta(card.backgroundStyle);
  const bgImage = bgMeta.key === "image" ? sanitizeBackgroundImageUrl(card.backgroundImageUrl) : null;
  const isDarkFace = Boolean(bgMeta.isDarkSurface);
  const surfaceClass = getCardSurfaceClass(bgMeta.key);
  const status = getFlashcardStatus(card, todayIso);
  const tags = parseFlashcardTags(card.tagsJson);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Math.round(-py * 6 * 10) / 10,
      ry: Math.round(px * 6 * 10) / 10,
    });
  };

  const resetTilt = () => setTilt({ rx: 0, ry: 0 });

  return (
    <article
      data-pastel={theme.key}
      data-bg={bgMeta.key}
      data-flipped={isFlipped ? "true" : "false"}
      data-testid={`flashcard-tile-${card.id}`}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetTilt}
      className="group/card fc-card-stage h-[270px] w-full select-none"
    >
      <div
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("button, a, input, select, textarea")) return;
          setIsFlipped((prev) => !prev);
        }}
        onKeyDown={(e) => {
          if ((e.target as HTMLElement).closest("button, a, input, select, textarea")) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setIsFlipped((prev) => !prev);
          }
        }}
        role="button"
        tabIndex={0}
        aria-label={isFlipped ? "Voltear tarjeta al frente" : "Voltear tarjeta al reverso"}
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${(isFlipped ? 180 : 0) + tilt.ry}deg)${
            isFlipped ? " scale(1.015)" : ""
          }`,
        }}
        className={`fc-card-3d cursor-pointer ${isFlipped ? "is-flipped" : ""}`}
      >
        {/* ==================== CARA FRONTAL ==================== */}
        <div
          aria-hidden={isFlipped}
          className={`fc-card-face rounded-3xl border p-4 sm:p-5 flex flex-col justify-between gap-2.5 ${surfaceClass} ${
            isFlipped ? "pointer-events-none z-0" : "pointer-events-auto z-10"
          }`}
        >
          {bgImage && (
            <>
              <img
                src={bgImage}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover pointer-events-none"
              />
              <div className="absolute inset-0 bg-black/15 pointer-events-none" />
            </>
          )}
          <div className="fc-card-sheen" />

          {/* Header frontal */}
          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full truncate max-w-[155px] ${
                  isDarkFace
                    ? "bg-white/15 text-white border border-white/15"
                    : bgImage
                    ? "bg-white/85 backdrop-blur-md text-[#1C1C1E] shadow-2xs"
                    : "fc-pastel-surface fc-pastel-accent"
                }`}
              >
                {card.subject
                  ? `${card.subject.emoji} ${card.subject.name}`
                  : "✨ General"}
              </span>
              {card.deck && (
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-full truncate max-w-[120px] ${
                    isDarkFace
                      ? "bg-white/10 text-white/85"
                      : "bg-white/80 backdrop-blur-xs text-[#636366]"
                  }`}
                >
                  {card.deck.emoji} {card.deck.title}
                </span>
              )}
            </div>

            <div
              className="flex items-center gap-0.5 shrink-0"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                data-testid={`edit-card-front-${card.id}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(card);
                }}
                aria-label="Editar flashcard"
                title="Editar flashcard"
                className={`p-1.5 rounded-full transition-colors ${
                  isDarkFace
                    ? "text-white/75 hover:bg-white/15 hover:text-white"
                    : "bg-white/70 text-[#636366] hover:text-[#1C1C1E]"
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onExpand(card);
                }}
                aria-label="Ampliar tarjeta"
                title="Ampliar tarjeta"
                className={`p-1.5 rounded-full transition-colors ${
                  isDarkFace
                    ? "text-white/75 hover:bg-white/15 hover:text-white"
                    : "bg-white/70 text-[#636366] hover:text-[#1C1C1E]"
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFavorite(card.id);
                }}
                aria-label={card.isFavorite ? "Quitar de favoritas" : "Marcar favorita"}
                className={`p-1.5 rounded-full transition-colors ${
                  card.isFavorite
                    ? "text-[#FF9F0A] bg-white/85"
                    : isDarkFace
                    ? "text-white/75 hover:text-[#FF9F0A]"
                    : "bg-white/70 text-[#8E8E93] hover:text-[#FF9500]"
                }`}
              >
                <Star className="w-3.5 h-3.5" fill={card.isFavorite ? "currentColor" : "none"} />
              </button>
            </div>
          </div>

          {/* Cuerpo central frontal */}
          <div
            className={`relative z-10 my-auto px-1 py-2 text-center space-y-2 ${
              bgImage
                ? "bg-white/80 backdrop-blur-md rounded-2xl p-3 border border-white/60 shadow-xs"
                : ""
            }`}
          >
            <div
              className={`fc-prose-adaptive text-sm sm:text-[15px] font-bold leading-snug prose prose-sm max-w-none line-clamp-4 ${
                isDarkFace ? "fc-dark-ink text-[#F5F5F7]" : "text-[#1C1C1E]"
              }`}
            >
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {normalizeInlineLatexSymbols(card.front)}
              </ReactMarkdown>
            </div>

            {showHint && card.hint && (
              <div
                onClick={(e) => e.stopPropagation()}
                className={`inline-block px-2.5 py-1 rounded-xl text-[11px] font-medium border ${
                  isDarkFace
                    ? "bg-white/15 border-white/20 text-white"
                    : "fc-pastel-surface text-[#3A3A3C]"
                }`}
              >
                💡 {card.hint}
              </div>
            )}
          </div>

          {/* Pie frontal */}
          <div className="relative z-10 flex items-center justify-between gap-2 pt-2 border-t border-black/10 text-[11px]">
            <div className="flex items-center gap-2 min-w-0">
              {card.hint ? (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowHint((h) => !h);
                  }}
                  className={`px-2 py-0.5 rounded-lg font-semibold inline-flex items-center gap-1 ${
                    isDarkFace
                      ? "bg-white/15 text-white hover:bg-white/25"
                      : "bg-white/80 text-[#1C1C1E] hover:bg-white"
                  }`}
                >
                  <Lightbulb className="w-3 h-3 text-[#FF9500]" />
                  <span>{showHint ? "Ocultar" : "Pista"}</span>
                </button>
              ) : (
                <span
                  className={`font-semibold inline-flex items-center gap-1 ${
                    isDarkFace
                      ? "text-white/80"
                      : status === "DUE"
                      ? "text-[#007AFF]"
                      : status === "MASTERED"
                      ? "text-[#1E7E34]"
                      : "text-[#636366]"
                  }`}
                >
                  {status === "MASTERED" ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <Clock className="w-3.5 h-3.5" />
                  )}
                  <span>{status === "MASTERED" ? "Dominada" : "Lista"}</span>
                </span>
              )}
            </div>

            <span
              className={`inline-flex items-center gap-1 font-semibold shrink-0 ${
                isDarkFace ? "text-white/80" : bgImage ? "text-white drop-shadow-xs" : "fc-pastel-accent"
              }`}
            >
              <RotateCw className="w-3 h-3" />
              <span>Voltear</span>
            </span>
          </div>
        </div>

        {/* ==================== CARA POSTERIOR (REVERSO) ==================== */}
        <div
          aria-hidden={!isFlipped}
          className={`fc-card-face fc-card-face-back rounded-3xl border p-4 sm:p-5 flex flex-col justify-between gap-2.5 ${surfaceClass} ${
            isFlipped ? "pointer-events-auto z-10" : "pointer-events-none z-0"
          }`}
        >
          {bgImage && (
            <>
              <img
                src={bgImage}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover pointer-events-none"
              />
              <div className="absolute inset-0 bg-black/25 pointer-events-none" />
            </>
          )}
          <div className="fc-card-sheen" />

          {/* Header reverso */}
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span
              className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full ${
                isDarkFace
                  ? "bg-white/15 text-white"
                  : bgImage
                  ? "bg-white/85 text-[#1C1C1E]"
                  : "fc-pastel-surface fc-pastel-accent"
              }`}
            >
              Respuesta
            </span>
            <span
              className={`text-[11px] font-medium inline-flex items-center gap-1 ${
                isDarkFace ? "text-white/75" : bgImage ? "text-white" : "text-[#636366]"
              }`}
            >
              <RotateCw className="w-3 h-3" />
              <span>Frente</span>
            </span>
          </div>

          {/* Cuerpo central reverso con scroll vertical seguro si es largo */}
          <div
            className={`relative z-10 flex-1 min-h-0 overflow-y-auto px-1 py-1.5 flex flex-col justify-center ${
              bgImage
                ? "bg-white/85 backdrop-blur-md rounded-2xl p-3 border border-white/60 shadow-xs"
                : ""
            }`}
          >
            <div
              className={`fc-prose-adaptive text-xs sm:text-sm font-medium leading-relaxed text-center prose prose-sm max-w-none ${
                isDarkFace ? "fc-dark-ink text-[#F5F5F7]" : "text-[#1C1C1E]"
              }`}
            >
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {normalizeInlineLatexSymbols(card.back)}
              </ReactMarkdown>
            </div>
            {tags.length > 0 && (
              <div className="flex flex-wrap justify-center gap-1 pt-2">
                {tags.slice(0, 3).map((tag) => (
                  <span
                    key={tag}
                    className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                      isDarkFace ? "bg-white/15 text-white/90" : "bg-white/75 text-[#636366]"
                    }`}
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Pie reverso con acciones */}
          <div
            className="relative z-10 flex items-center justify-between gap-2 pt-2 border-t border-black/10"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onExpand(card);
              }}
              className={`min-h-[32px] px-2.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1 ${
                isDarkFace
                  ? "bg-white/15 text-white hover:bg-white/25"
                  : "bg-white/80 text-[#1C1C1E] hover:bg-white"
              }`}
            >
              <Maximize2 className="w-3 h-3" />
              <span>Ampliar</span>
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid={`edit-card-back-${card.id}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(card);
                }}
                className={`p-2 rounded-xl transition-colors ${
                  isDarkFace
                    ? "text-white/80 hover:bg-white/15 hover:text-white"
                    : "bg-white/75 text-[#636366] hover:text-[#1C1C1E]"
                }`}
                title="Editar"
                aria-label="Editar flashcard"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onDuplicate(card.id);
                }}
                className={`p-2 rounded-xl transition-colors ${
                  isDarkFace
                    ? "text-white/80 hover:bg-white/15 hover:text-white"
                    : "bg-white/75 text-[#636366] hover:text-[#1C1C1E]"
                }`}
                title="Duplicar"
                aria-label="Duplicar flashcard"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(card);
                }}
                className={`p-2 rounded-xl transition-colors ${
                  isDarkFace
                    ? "text-white/80 hover:bg-[#FF453A]/30 hover:text-white"
                    : "bg-white/75 text-[#636366] hover:bg-[#FF3B30]/15 hover:text-[#D70015]"
                }`}
                title="Eliminar"
                aria-label="Eliminar flashcard"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
