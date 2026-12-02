"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Eye, Loader2, X } from "lucide-react";
import { reviewStandaloneFlashcardAction } from "@/server/actions";
import { SpacedOutcome } from "@/lib/spaced-repetition";

export interface DueFlashcardItem {
  id: string;
  noteId: string;
  noteTitle: string;
  subjectId: string;
  subjectName: string;
  subjectEmoji: string;
  subjectColor: string;
  question: string;
  answer: string;
  proxima_fecha_repaso: string;
  intervalo_en_dias: number;
}

interface SpacedReviewModalProps {
  cards: DueFlashcardItem[];
  isOpen: boolean;
  onClose: () => void;
  onCardReviewed: (cardId: string) => void;
}

export function SpacedReviewModal({
  cards,
  isOpen,
  onClose,
  onCardReviewed,
}: SpacedReviewModalProps) {
  const [revealed, setRevealed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentCard = cards[0];

  const handleOutcome = async (outcome: SpacedOutcome) => {
    if (!currentCard || isSaving) return;
    setIsSaving(true);

    // Respaldo inmediato en localStorage por si falla la conexión
    try {
      const key = "misapuntesu_pending_spaced_reviews";
      const existing = JSON.parse(localStorage.getItem(key) || "[]");
      existing.push({
        noteId: currentCard.noteId,
        cardId: currentCard.id,
        outcome,
        at: Date.now(),
      });
      localStorage.setItem(key, JSON.stringify(existing.slice(-50)));
    } catch {
      // Ignore storage errors
    }

    await reviewStandaloneFlashcardAction(currentCard.id, outcome);
    setRevealed(false);
    setIsSaving(false);
    onCardReviewed(currentCard.id);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-white rounded-3xl border border-black/10 shadow-2xl p-6 space-y-5 animate-in zoom-in-95 duration-150"
      >
        {/* Cabecera */}
        <div className="flex items-center justify-between gap-3 border-b border-black/5 pb-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#007AFF]">
              Repaso Espaciado
            </p>
            <h2 className="text-base font-bold text-[#1C1C1E]">
              {currentCard
                ? `Pendientes hoy: ${cards.length}`
                : "¡Sesión completada!"}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl text-[#8E8E93] hover:text-[#1C1C1E] hover:bg-black/5 inline-flex items-center justify-center"
            aria-label="Cerrar repaso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!currentCard ? (
          <div className="py-8 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-[#34C759] mx-auto" />
            <p className="text-base font-bold text-[#1C1C1E]">
              Todo está al día por hoy
            </p>
            <p className="text-xs text-[#636366]">
              Cada tarjeta quedó programada según tu nivel de recuerdo.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-6 rounded-2xl bg-[#007AFF] text-white text-sm font-semibold"
            >
              Volver a Hoy
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Contexto de materia y apunte */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold"
                style={{
                  backgroundColor: `${currentCard.subjectColor}15`,
                  color: currentCard.subjectColor,
                }}
              >
                <span>{currentCard.subjectEmoji}</span>
                <span>{currentCard.subjectName}</span>
              </span>
              <span className="text-[#8E8E93] truncate max-w-[180px]">
                {currentCard.noteTitle}
              </span>
            </div>

            {/* Pregunta */}
            <div className="p-4 rounded-2xl bg-[#F2F2F7] space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#8E8E93]">
                Pregunta · Intervalo actual: {currentCard.intervalo_en_dias}{" "}
                {currentCard.intervalo_en_dias === 1 ? "día" : "días"}
              </p>
              <p className="text-base font-bold text-[#1C1C1E] leading-snug">
                {currentCard.question}
              </p>
            </div>

            {/* Respuesta */}
            {revealed ? (
              <div className="p-4 rounded-2xl bg-[#F9F9FB] border border-black/5 space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#34C759]">
                  Respuesta
                </p>
                <p className="text-sm text-[#1C1C1E] leading-relaxed">
                  {currentCard.answer}
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setRevealed(true)}
                className="w-full min-h-[56px] rounded-2xl bg-[#007AFF]/10 hover:bg-[#007AFF]/15 border border-[#007AFF]/20 text-[#007AFF] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
              >
                <Eye className="w-4 h-4" />
                <span>Mostrar respuesta</span>
              </button>
            )}

            {/* 3 Botones de Repaso Espaciado */}
            {revealed && (
              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleOutcome("forgot")}
                  className="min-h-[48px] px-3 rounded-2xl bg-[#FF3B30]/10 hover:bg-[#FF3B30]/15 text-[#D70015] text-xs font-bold flex flex-col items-center justify-center transition-all active:scale-95 disabled:opacity-50"
                >
                  <span>No me acordé</span>
                  <span className="text-[10px] font-medium opacity-75">1 día</span>
                </button>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleOutcome("hesitated")}
                  className="min-h-[48px] px-3 rounded-2xl bg-[#FF9500]/12 hover:bg-[#FF9500]/20 text-[#B25E00] text-xs font-bold flex flex-col items-center justify-center transition-all active:scale-95 disabled:opacity-50"
                >
                  <span>Dudé</span>
                  <span className="text-[10px] font-medium opacity-75">
                    {currentCard.intervalo_en_dias}{" "}
                    {currentCard.intervalo_en_dias === 1 ? "día" : "días"}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleOutcome("knew")}
                  className="min-h-[48px] px-3 rounded-2xl bg-[#34C759]/12 hover:bg-[#34C759]/20 text-[#1E7E34] text-xs font-bold flex flex-col items-center justify-center transition-all active:scale-95 disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>Lo sabía</span>
                      <span className="text-[10px] font-medium opacity-75">Sube intervalo</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
