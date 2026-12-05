"use client";

import { useEffect, useState, useCallback } from "react";
import {
  X,
  RotateCcw,
  Lightbulb,
  CheckCircle2,
  Shuffle,
  ArrowRight,
  Sparkles,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  FlashcardRating,
  getPastelTheme,
  previewReviewIntervals,
} from "@/lib/flashcards";
import { normalizeInlineLatexSymbols } from "@/lib/rich-text";
import { reviewFlashcardItemAction } from "@/server/actions";
import type { StudioFlashcard } from "./FlashcardFormModal";

export type StudyMode = "spaced" | "free";

interface FlashcardStudyOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  cards: StudioFlashcard[];
  mode: StudyMode;
  todayIso: string;
  title?: string;
  onCardUpdated: (updatedCard: StudioFlashcard) => void;
}

export function FlashcardStudyOverlay({
  isOpen,
  onClose,
  cards,
  mode,
  todayIso,
  title,
  onCardUpdated,
}: FlashcardStudyOverlayProps) {
  const [queue, setQueue] = useState<StudioFlashcard[]>([]);
  const [index, setIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [againCount, setAgainCount] = useState(0);

  const initializeSession = useCallback(() => {
    const list = [...cards];
    if (mode === "free") {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    setQueue(list);
    setIndex(0);
    setIsFlipped(false);
    setShowHint(false);
    setReviewedCount(0);
    setAgainCount(0);
  }, [cards, mode]);

  useEffect(() => {
    if (isOpen) {
      initializeSession();
    }
  }, [isOpen, initializeSession]);

  const currentCard = queue[index] || null;
  const isFinished = isOpen && queue.length > 0 && index >= queue.length;

  const advanceCard = useCallback(
    async (rating?: FlashcardRating) => {
      if (!currentCard || saving) return;

      if (mode === "free") {
        setReviewedCount((c) => c + 1);
        setIsFlipped(false);
        setShowHint(false);
        setIndex((i) => i + 1);
        return;
      }

      if (!rating) return;
      setSaving(true);
      const res = await reviewFlashcardItemAction(currentCard.id, rating);
      setSaving(false);

      if (res.success) {
        onCardUpdated(res.data as StudioFlashcard);
      }

      if (rating === "again") {
        setAgainCount((c) => c + 1);
        // Re-encolar 2 posiciones después para refuerzo inmediato en la sesión
        setQueue((prev) => {
          const next = [...prev];
          const insertAt = Math.min(next.length, index + 3);
          const refreshed = res.success ? (res.data as StudioFlashcard) : currentCard;
          next.splice(insertAt, 0, refreshed);
          return next;
        });
      }

      setReviewedCount((c) => c + 1);
      setIsFlipped(false);
      setShowHint(false);
      setIndex((i) => i + 1);
    },
    [currentCard, saving, mode, index, onCardUpdated]
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (!currentCard || isFinished) return;

      if (e.code === "Space" || e.key === "Enter") {
        e.preventDefault();
        setIsFlipped((f) => !f);
      } else if (e.key.toLowerCase() === "h" && currentCard.hint) {
        setShowHint((h) => !h);
      } else if (mode === "spaced" && isFlipped) {
        if (e.key === "1") advanceCard("again");
        if (e.key === "2") advanceCard("hard");
        if (e.key === "3") advanceCard("good");
        if (e.key === "4") advanceCard("easy");
      } else if (mode === "free" && (e.key === "ArrowRight" || (isFlipped && e.key === "1"))) {
        advanceCard();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, currentCard, isFinished, isFlipped, mode, advanceCard, onClose]);

  if (!isOpen) return null;

  const progressPercent =
    queue.length > 0 ? Math.min(100, Math.round((index / queue.length) * 100)) : 0;

  const theme = currentCard ? getPastelTheme(currentCard.color) : getPastelTheme("pearl");
  const intervals = currentCard
    ? previewReviewIntervals(currentCard, todayIso)
    : { again: "Hoy", hard: "1 día", good: "1 día", easy: "4 días" };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#F2F2F7]/96 backdrop-blur-xl flex flex-col justify-between p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Sesión de estudio de flashcards"
      data-testid="flashcard-study-overlay"
    >
      {/* Top Bar */}
      <div className="max-w-3xl w-full mx-auto space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-black/5 text-xs font-semibold text-[#1C1C1E] shadow-2xs">
              {mode === "free" ? (
                <>
                  <Shuffle className="w-3.5 h-3.5 text-[#5856D6]" />
                  <span>Estudio libre</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-[#007AFF]" />
                  <span>Repaso inteligente</span>
                </>
              )}
            </span>
            {title && (
              <span className="text-xs font-semibold text-[#636366] truncate hidden sm:inline">
                {title}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!isFinished && queue.length > 0 && (
              <span className="text-xs font-bold text-[#636366] tabular-nums">
                {index + 1} / {queue.length}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-w-[42px] min-h-[42px] rounded-full bg-white border border-black/10 text-[#1C1C1E] hover:bg-black/5 inline-flex items-center justify-center shadow-2xs"
              aria-label="Salir del estudio"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>
        </div>

        {/* Barra de progreso */}
        <div className="w-full h-1.5 rounded-full bg-black/10 overflow-hidden">
          <div
            className="h-full bg-[#007AFF] rounded-full transition-all duration-300"
            style={{ width: `${isFinished ? 100 : progressPercent}%` }}
          />
        </div>
      </div>

      {/* Stage Central */}
      <div className="max-w-2xl w-full mx-auto my-auto py-4">
        {queue.length === 0 ? (
          <div className="bg-white rounded-3xl p-8 text-center border border-black/5 shadow-sm space-y-4">
            <p className="text-lg font-bold text-[#1C1C1E]">
              No hay tarjetas en este conjunto
            </p>
            <p className="text-xs text-[#636366]">
              Ajusta los filtros o crea una nueva flashcard pastel para empezar a practicar.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold"
            >
              Volver al estudio
            </button>
          </div>
        ) : isFinished ? (
          <div
            className="bg-white rounded-3xl p-8 sm:p-10 text-center border border-black/5 shadow-lg space-y-5 animate-in fade-in zoom-in-95 duration-200"
            data-testid="study-complete-summary"
          >
            <div className="w-16 h-16 rounded-3xl bg-[#34C759]/12 text-[#248A3D] flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-2xl font-bold text-[#1C1C1E]">
                ¡Sesión completada!
              </h2>
              <p className="text-sm text-[#636366]">
                Repasaste {reviewedCount}{" "}
                {reviewedCount === 1 ? "tarjeta" : "tarjetas"}
                {againCount > 0 ? ` · ${againCount} reforzadas` : ""}.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={initializeSession}
                className="min-h-[44px] px-5 rounded-2xl bg-[#F2F2F7] hover:bg-black/10 text-[#1C1C1E] text-xs font-semibold inline-flex items-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Practicar otra vez</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-6 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold shadow-xs"
              >
                Volver al estudio
              </button>
            </div>
          </div>
        ) : currentCard ? (
          <div className="space-y-4">
            {/* Tarjeta 3D */}
            <div className="flashcard-scene h-[340px] sm:h-[400px] w-full">
              <div
                onClick={() => setIsFlipped((f) => !f)}
                role="button"
                tabIndex={0}
                aria-label={isFlipped ? "Mostrar frente" : "Voltear tarjeta"}
                data-testid="study-card-3d"
                className={`flashcard-3d cursor-pointer select-none ${
                  isFlipped ? "is-flipped" : ""
                }`}
              >
                {/* Cara Frontal */}
                <div
                  className="flashcard-face rounded-3xl border-2 p-6 sm:p-8 shadow-md flex flex-col justify-between overflow-y-auto"
                  style={{
                    backgroundColor: theme.bg,
                    borderColor: theme.border,
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="px-2.5 py-1 rounded-full font-semibold"
                        style={{
                          backgroundColor: theme.surface,
                          color: theme.accent,
                        }}
                      >
                        {currentCard.subject
                          ? `${currentCard.subject.emoji} ${currentCard.subject.name}`
                          : "✨ General"}
                      </span>
                      {currentCard.deck && (
                        <span className="px-2.5 py-1 rounded-full bg-white/70 text-[#636366] font-medium">
                          {currentCard.deck.emoji} {currentCard.deck.title}
                        </span>
                      )}
                    </div>
                    <span
                      className="text-[11px] font-bold uppercase tracking-wider"
                      style={{ color: theme.accent }}
                    >
                      Pregunta
                    </span>
                  </div>

                  <div className="my-auto py-4 text-center space-y-3">
                    <div className="text-lg sm:text-2xl font-bold text-[#1C1C1E] leading-snug prose prose-sm max-w-none">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {normalizeInlineLatexSymbols(currentCard.front)}
                      </ReactMarkdown>
                    </div>

                    {showHint && currentCard.hint && (
                      <div
                        className="inline-block px-3.5 py-2 rounded-2xl text-xs font-medium text-[#3A3A3C] border"
                        style={{
                          backgroundColor: theme.surface,
                          borderColor: theme.border,
                        }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        💡 {currentCard.hint}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs text-[#636366]">
                    {currentCard.hint ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowHint((h) => !h);
                        }}
                        className="min-h-[36px] px-3 rounded-xl bg-white/80 hover:bg-white border border-black/5 font-semibold inline-flex items-center gap-1.5 text-[#1C1C1E]"
                      >
                        <Lightbulb className="w-3.5 h-3.5 text-[#FF9500]" />
                        <span>{showHint ? "Ocultar pista" : "Ver pista"}</span>
                      </button>
                    ) : (
                      <span />
                    )}
                    <span className="font-medium">Toca o pulsa Espacio para voltear</span>
                  </div>
                </div>

                {/* Cara Posterior */}
                <div
                  className="flashcard-face flashcard-face-back rounded-3xl border-2 p-6 sm:p-8 shadow-md flex flex-col justify-between overflow-y-auto"
                  style={{
                    backgroundColor: theme.surface,
                    borderColor: theme.border,
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#636366] truncate">
                      {currentCard.front}
                    </span>
                    <span
                      className="text-[11px] font-bold uppercase tracking-wider shrink-0"
                      style={{ color: theme.accent }}
                    >
                      Respuesta
                    </span>
                  </div>

                  <div className="my-auto py-4 text-center">
                    <div className="text-base sm:text-xl font-semibold text-[#1C1C1E] leading-relaxed prose prose-sm max-w-none">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {normalizeInlineLatexSymbols(currentCard.back)}
                      </ReactMarkdown>
                    </div>
                  </div>

                  <div className="text-center text-xs text-[#636366]">
                    <span>Califica qué tan bien la recordaste</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Controles inferiores */}
            {!isFlipped ? (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setIsFlipped(true)}
                  className="min-h-[46px] px-8 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-sm font-semibold shadow-sm transition-transform active:scale-95"
                >
                  Mostrar respuesta
                </button>
              </div>
            ) : mode === "free" ? (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => advanceCard()}
                  className="min-h-[46px] px-8 rounded-2xl bg-[#1C1C1E] hover:bg-black text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm transition-transform active:scale-95"
                >
                  <span>Siguiente tarjeta</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => advanceCard("again")}
                  className="min-h-[52px] px-3 py-2 rounded-2xl bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 text-[#D70015] flex flex-col items-center justify-center transition-transform active:scale-95"
                >
                  <span className="text-xs font-bold">Otra vez</span>
                  <span className="text-[10px] opacity-80">{intervals.again}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => advanceCard("hard")}
                  className="min-h-[52px] px-3 py-2 rounded-2xl bg-[#FF9500]/14 hover:bg-[#FF9500]/22 text-[#B25E00] flex flex-col items-center justify-center transition-transform active:scale-95"
                >
                  <span className="text-xs font-bold">Difícil</span>
                  <span className="text-[10px] opacity-80">{intervals.hard}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => advanceCard("good")}
                  className="min-h-[52px] px-3 py-2 rounded-2xl bg-[#007AFF]/14 hover:bg-[#007AFF]/22 text-[#0066D6] flex flex-col items-center justify-center transition-transform active:scale-95"
                >
                  <span className="text-xs font-bold">Bien</span>
                  <span className="text-[10px] opacity-80">{intervals.good}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => advanceCard("easy")}
                  className="min-h-[52px] px-3 py-2 rounded-2xl bg-[#34C759]/15 hover:bg-[#34C759]/25 text-[#1E7E34] flex flex-col items-center justify-center transition-transform active:scale-95"
                >
                  <span className="text-xs font-bold">Fácil</span>
                  <span className="text-[10px] opacity-80">{intervals.easy}</span>
                </button>
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Pie con atajos en escritorio */}
      <div className="max-w-3xl w-full mx-auto hidden sm:flex items-center justify-center gap-4 text-[11px] text-[#8E8E93]">
        <span>Espacio: voltear</span>
        {currentCard?.hint && <span>H: pista</span>}
        {mode === "spaced" ? (
          <span>1 Otra vez · 2 Difícil · 3 Bien · 4 Fácil</span>
        ) : (
          <span>→ Siguiente</span>
        )}
        <span>Esc: salir</span>
      </div>
    </div>
  );
}
