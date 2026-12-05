"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Lightbulb, RotateCw, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  getFlashcardBgMeta,
  getPastelTheme,
  sanitizeBackgroundImageUrl,
} from "@/lib/flashcards";
import { normalizeInlineLatexSymbols } from "@/lib/rich-text";
import type { StudioFlashcard } from "./FlashcardFormModal";
import { getCardSurfaceClass } from "./PhysicalFlashcardTile";

interface FlashcardFocusCarouselProps {
  isOpen: boolean;
  onClose: () => void;
  cards: StudioFlashcard[];
  initialIndex: number;
}

export function FlashcardFocusCarousel({
  isOpen,
  onClose,
  cards,
  initialIndex,
}: FlashcardFocusCarouselProps) {
  const [index, setIndex] = useState(initialIndex);
  const [isFlipped, setIsFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setIndex(Math.max(0, Math.min(cards.length - 1, initialIndex)));
    setIsFlipped(false);
    setShowHint(false);
  }, [isOpen, initialIndex, cards.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.code === "Space" || e.key === "Enter") {
        e.preventDefault();
        setIsFlipped((f) => !f);
      } else if (e.key === "ArrowLeft" && index > 0) {
        setIndex((i) => i - 1);
        setIsFlipped(false);
        setShowHint(false);
      } else if (e.key === "ArrowRight" && index < cards.length - 1) {
        setIndex((i) => i + 1);
        setIsFlipped(false);
        setShowHint(false);
      } else if (e.key.toLowerCase() === "h") {
        setShowHint((h) => !h);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, index, cards.length, onClose]);

  if (!isOpen || cards.length === 0) return null;

  const card = cards[index] || cards[0];
  const theme = getPastelTheme(card.color);
  const bgMeta = getFlashcardBgMeta(card.backgroundStyle);
  const bgImage = bgMeta.key === "image" ? sanitizeBackgroundImageUrl(card.backgroundImageUrl) : null;
  const isDarkFace = Boolean(bgMeta.isDarkSurface);
  const surfaceClass = getCardSurfaceClass(bgMeta.key);

  const goPrev = () => {
    if (index <= 0) return;
    setIndex((i) => i - 1);
    setIsFlipped(false);
    setShowHint(false);
  };

  const goNext = () => {
    if (index >= cards.length - 1) return;
    setIndex((i) => i + 1);
    setIsFlipped(false);
    setShowHint(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#F2F2F7]/96 backdrop-blur-xl flex flex-col justify-between p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Vista ampliada de flashcard"
      data-testid="flashcard-focus-carousel"
    >
      <div className="max-w-2xl w-full mx-auto flex items-center justify-between gap-3">
        <span className="text-xs font-bold text-[#636366] tabular-nums">
          {index + 1} / {cards.length}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar vista ampliada"
          className="min-w-[42px] min-h-[42px] rounded-full bg-white border border-black/10 text-[#1C1C1E] inline-flex items-center justify-center shadow-2xs"
        >
          <X className="w-4.5 h-4.5" />
        </button>
      </div>

      <div
        className="max-w-xl w-full mx-auto my-auto py-4"
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null) return;
          const deltaX = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
          touchStartX.current = null;
          if (deltaX > 55) goPrev();
          else if (deltaX < -55) goNext();
        }}
      >
        <div className="fc-card-stage h-[360px] sm:h-[430px] w-full">
          <div
            data-pastel={theme.key}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("button, a, input, select, textarea")) return;
              setIsFlipped((f) => !f);
            }}
            role="button"
            tabIndex={0}
            aria-label={isFlipped ? "Voltear al frente" : "Voltear al reverso"}
            className={`fc-card-3d cursor-pointer select-none ${isFlipped ? "is-flipped" : ""}`}
          >
            {/* Frente */}
            <div
              aria-hidden={isFlipped}
              className={`fc-card-face rounded-3xl border-2 p-6 sm:p-8 flex flex-col justify-between ${surfaceClass} ${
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

              <div className="relative z-10 flex items-center justify-between gap-2 text-xs">
                <span
                  className={`px-2.5 py-1 rounded-full font-semibold ${
                    isDarkFace
                      ? "bg-white/15 text-white"
                      : bgImage
                      ? "bg-white/85 text-[#1C1C1E]"
                      : "fc-pastel-surface fc-pastel-accent"
                  }`}
                >
                  {card.subject ? `${card.subject.emoji} ${card.subject.name}` : "✨ General"}
                </span>
                <span
                  className={`text-[11px] font-bold uppercase tracking-wider ${
                    isDarkFace ? "text-white/80" : bgImage ? "text-white" : "fc-pastel-accent"
                  }`}
                >
                  Frente
                </span>
              </div>

              <div
                className={`relative z-10 my-auto py-4 text-center space-y-3 overflow-y-auto ${
                  bgImage
                    ? "bg-white/85 backdrop-blur-md rounded-2xl p-4 border border-white/60 shadow-xs"
                    : ""
                }`}
              >
                <div
                  className={`fc-prose-adaptive text-lg sm:text-2xl font-bold leading-snug prose prose-sm max-w-none ${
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
                    className={`inline-block px-3.5 py-2 rounded-2xl text-xs font-medium border ${
                      isDarkFace
                        ? "bg-white/15 border-white/20 text-white"
                        : "fc-pastel-surface text-[#3A3A3C]"
                    }`}
                  >
                    💡 {card.hint}
                  </div>
                )}
              </div>

              <div className="relative z-10 flex items-center justify-between text-xs">
                {card.hint ? (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowHint((h) => !h);
                    }}
                    className="min-h-[36px] px-3 rounded-xl bg-white/85 text-[#1C1C1E] font-semibold inline-flex items-center gap-1.5"
                  >
                    <Lightbulb className="w-3.5 h-3.5 text-[#FF9500]" />
                    <span>{showHint ? "Ocultar pista" : "Ver pista"}</span>
                  </button>
                ) : (
                  <span />
                )}
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    isDarkFace ? "text-white/80" : bgImage ? "text-white" : "text-[#636366]"
                  }`}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Toca para voltear</span>
                </span>
              </div>
            </div>

            {/* Reverso */}
            <div
              aria-hidden={!isFlipped}
              className={`fc-card-face fc-card-face-back rounded-3xl border-2 p-6 sm:p-8 flex flex-col justify-between ${surfaceClass} ${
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

              <div className="relative z-10 flex items-center justify-between gap-2 text-xs">
                <span
                  className={`font-semibold truncate ${
                    isDarkFace ? "text-white/75" : bgImage ? "text-white" : "text-[#636366]"
                  }`}
                >
                  {card.front}
                </span>
                <span
                  className={`text-[11px] font-bold uppercase tracking-wider shrink-0 ${
                    isDarkFace ? "text-white" : bgImage ? "text-white" : "fc-pastel-accent"
                  }`}
                >
                  Respuesta
                </span>
              </div>

              <div
                className={`relative z-10 my-auto py-4 text-center overflow-y-auto ${
                  bgImage
                    ? "bg-white/85 backdrop-blur-md rounded-2xl p-4 border border-white/60 shadow-xs"
                    : ""
                }`}
              >
                <div
                  className={`fc-prose-adaptive text-base sm:text-xl font-semibold leading-relaxed prose prose-sm max-w-none ${
                    isDarkFace ? "fc-dark-ink text-[#F5F5F7]" : "text-[#1C1C1E]"
                  }`}
                >
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {normalizeInlineLatexSymbols(card.back)}
                  </ReactMarkdown>
                </div>
              </div>

              <div
                className={`relative z-10 text-center text-xs ${
                  isDarkFace ? "text-white/75" : bgImage ? "text-white" : "text-[#636366]"
                }`}
              >
                <span>Desliza o usa ← → para pasar de tarjeta</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Navegación inferior */}
      <div className="max-w-md w-full mx-auto flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={index <= 0}
          onClick={goPrev}
          className="min-h-[44px] px-4 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E] inline-flex items-center gap-1.5 disabled:opacity-35"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Anterior</span>
        </button>

        <button
          type="button"
          onClick={() => setIsFlipped((f) => !f)}
          className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs"
        >
          <RotateCw className="w-3.5 h-3.5" />
          <span>Voltear</span>
        </button>

        <button
          type="button"
          disabled={index >= cards.length - 1}
          onClick={goNext}
          className="min-h-[44px] px-4 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E] inline-flex items-center gap-1.5 disabled:opacity-35"
        >
          <span>Siguiente</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
