"use client";

import { useState, useEffect } from "react";
import { X, Check, Loader2, Sparkles } from "lucide-react";
import {
  FLASHCARD_PASTEL_KEYS,
  FLASHCARD_PASTELS,
  FlashcardPastelKey,
  getPastelTheme,
  parseFlashcardTags,
} from "@/lib/flashcards";
import {
  createFlashcardItemAction,
  updateFlashcardItemAction,
} from "@/server/actions";

export interface StudioSubjectOption {
  id: string;
  name: string;
  emoji: string;
  color: string;
}

export interface StudioDeckSummary {
  id: string;
  title: string;
  description: string | null;
  emoji: string;
  color: string;
  subjectId: string | null;
  subject: StudioSubjectOption | null;
  _count?: { cards: number };
}

export interface StudioFlashcard {
  id: string;
  front: string;
  back: string;
  hint: string | null;
  color: string;
  tagsJson: string;
  subjectId: string | null;
  deckId: string | null;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewDate: string;
  mastered: boolean;
  isFavorite: boolean;
  subject: StudioSubjectOption | null;
  deck: { id: string; title: string; emoji: string; color: string } | null;
}

interface FlashcardFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  subjects: StudioSubjectOption[];
  decks: StudioDeckSummary[];
  initialCard?: StudioFlashcard | null;
  defaultDeckId?: string | null;
  defaultSubjectId?: string | null;
  onSaved: (card: StudioFlashcard, isEdit: boolean) => void;
}

export function FlashcardFormModal({
  isOpen,
  onClose,
  subjects,
  decks,
  initialCard = null,
  defaultDeckId = null,
  defaultSubjectId = null,
  onSaved,
}: FlashcardFormModalProps) {
  const isEdit = Boolean(initialCard);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [hint, setHint] = useState("");
  const [color, setColor] = useState<FlashcardPastelKey>("sky");
  const [subjectId, setSubjectId] = useState<string>("");
  const [deckId, setDeckId] = useState<string>("");
  const [tagsInput, setTagsInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialCard) {
      setFront(initialCard.front);
      setBack(initialCard.back);
      setHint(initialCard.hint || "");
      setColor(getPastelTheme(initialCard.color).key);
      setSubjectId(initialCard.subjectId || "");
      setDeckId(initialCard.deckId || "");
      setTagsInput(parseFlashcardTags(initialCard.tagsJson).join(", "));
    } else {
      setFront("");
      setBack("");
      setHint("");
      const preDeck = decks.find((d) => d.id === defaultDeckId);
      setColor(preDeck ? getPastelTheme(preDeck.color).key : "sky");
      setSubjectId(defaultSubjectId || preDeck?.subjectId || "");
      setDeckId(defaultDeckId || "");
      setTagsInput("");
    }
    setError(null);
  }, [isOpen, initialCard, defaultDeckId, defaultSubjectId, decks]);

  if (!isOpen) return null;

  const previewTheme = getPastelTheme(color);
  const selectedSubject = subjects.find((s) => s.id === subjectId) || null;
  const selectedDeck = decks.find((d) => d.id === deckId) || null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!front.trim() || !back.trim()) {
      setError("Completa el frente y el reverso de la tarjeta.");
      return;
    }

    setSaving(true);
    setError(null);
    const tags = tagsInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const payload = {
      front: front.trim(),
      back: back.trim(),
      hint: hint.trim() || null,
      color,
      subjectId: subjectId || null,
      deckId: deckId || null,
      tags,
    };

    const res =
      isEdit && initialCard
        ? await updateFlashcardItemAction(initialCard.id, payload)
        : await createFlashcardItemAction(payload);

    setSaving(false);
    if (!res.success) {
      setError(res.error);
      return;
    }

    onSaved(res.data as StudioFlashcard, isEdit);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isEdit ? "Editar flashcard" : "Nueva flashcard"}
    >
      <div className="fixed inset-0 bg-black/40 backdrop-blur-xs" onClick={onClose} />

      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-xl max-h-[92dvh] overflow-y-auto bg-white rounded-3xl border border-black/10 shadow-2xl p-5 sm:p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#1C1C1E]">
              {isEdit ? "Editar Flashcard" : "Nueva Flashcard"}
            </h2>
            <p className="text-xs text-[#636366]">
              Personaliza el color pastel y asocia una materia o mazo si lo deseas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-full bg-[#F2F2F7] text-[#636366] hover:text-[#1C1C1E] inline-flex items-center justify-center"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Vista previa en vivo con color pastel */}
        <div
          className="rounded-2xl p-4 border transition-colors duration-200 space-y-2"
          style={{
            backgroundColor: previewTheme.bg,
            borderColor: previewTheme.border,
          }}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full"
              style={{
                backgroundColor: previewTheme.surface,
                color: previewTheme.accent,
              }}
            >
              {selectedSubject ? (
                <>
                  <span>{selectedSubject.emoji}</span>
                  <span>{selectedSubject.name}</span>
                </>
              ) : (
                <span>✨ General</span>
              )}
            </span>
            {selectedDeck && (
              <span className="text-[#636366] truncate">
                {selectedDeck.emoji} {selectedDeck.title}
              </span>
            )}
          </div>
          <p className="text-sm font-semibold text-[#1C1C1E] line-clamp-2 min-h-[20px]">
            {front.trim() || "Vista previa de tu pregunta o concepto..."}
          </p>
        </div>

        {/* Selector de color pastel */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Color pastel ({previewTheme.label})
          </label>
          <div className="flex flex-wrap items-center gap-2.5">
            {FLASHCARD_PASTEL_KEYS.map((key) => {
              const t = FLASHCARD_PASTELS[key];
              const active = color === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setColor(key)}
                  title={t.label}
                  aria-label={`Color ${t.label}`}
                  className={`min-w-[40px] min-h-[40px] rounded-2xl border flex items-center justify-center transition-all active:scale-95 ${
                    active ? "ring-2 ring-[#007AFF] ring-offset-2 scale-105" : "hover:scale-105"
                  }`}
                  style={{
                    backgroundColor: t.bg,
                    borderColor: t.border,
                  }}
                >
                  <span
                    className="w-5 h-5 rounded-full flex items-center justify-center border border-black/10"
                    style={{ backgroundColor: t.swatch }}
                  >
                    {active && <Check className="w-3 h-3 text-[#1C1C1E]" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Frente */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Frente (Pregunta o Concepto) *
          </label>
          <textarea
            rows={2}
            required
            value={front}
            onChange={(e) => setFront(e.target.value)}
            placeholder="Ej. ¿Qué establece el Teorema Fundamental del Cálculo?"
            className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
          />
        </div>

        {/* Reverso */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Reverso (Respuesta o Explicación) *
          </label>
          <textarea
            rows={3}
            required
            value={back}
            onChange={(e) => setBack(e.target.value)}
            placeholder="Ej. Conecta derivación e integración: ∫ₐᵇ f(x)dx = F(b) - F(a)."
            className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
          />
        </div>

        {/* Pista opcional */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Pista opcional (se revela antes de voltear)
          </label>
          <input
            type="text"
            value={hint}
            onChange={(e) => setHint(e.target.value)}
            placeholder="Ej. Relaciona la antiderivada F en los extremos a y b"
            className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
          />
        </div>

        {/* Materia opcional y Mazo opcional */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#636366] block">
              Materia (opcional)
            </label>
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
            >
              <option value="">Sin materia (General)</option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.emoji} {sub.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#636366] block">
              Mazo (opcional)
            </label>
            <select
              value={deckId}
              onChange={(e) => setDeckId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
            >
              <option value="">Sin mazo (Bandeja general)</option>
              {decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.emoji} {d.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Etiquetas */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Etiquetas (separadas por coma, opcional)
          </label>
          <input
            type="text"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="Ej. parcial, integrales, fórmula"
            className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
          />
        </div>

        {error && (
          <p className="text-xs font-semibold text-[#D70015] bg-[#FF3B30]/10 px-3.5 py-2.5 rounded-xl">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-black/5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-2xl bg-[#F2F2F7] text-xs font-semibold text-[#3A3A3C] hover:bg-black/10"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-2 shadow-xs disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Guardando...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>{isEdit ? "Guardar cambios" : "Crear Flashcard"}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
