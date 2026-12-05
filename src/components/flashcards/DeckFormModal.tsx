"use client";

import { useState, useEffect } from "react";
import { X, Check, Loader2 } from "lucide-react";
import {
  DECK_EMOJIS,
  FLASHCARD_PASTEL_KEYS,
  FLASHCARD_PASTELS,
  FlashcardPastelKey,
  getPastelTheme,
} from "@/lib/flashcards";
import {
  createFlashcardDeckAction,
  updateFlashcardDeckAction,
} from "@/server/actions";
import type { StudioDeckSummary, StudioSubjectOption } from "./FlashcardFormModal";

interface DeckFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  subjects: StudioSubjectOption[];
  initialDeck?: StudioDeckSummary | null;
  onSaved: (deck: StudioDeckSummary, isEdit: boolean) => void;
}

export function DeckFormModal({
  isOpen,
  onClose,
  subjects,
  initialDeck = null,
  onSaved,
}: DeckFormModalProps) {
  const isEdit = Boolean(initialDeck);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [emoji, setEmoji] = useState<string>("🗂️");
  const [color, setColor] = useState<FlashcardPastelKey>("lavender");
  const [subjectId, setSubjectId] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialDeck) {
      setTitle(initialDeck.title);
      setDescription(initialDeck.description || "");
      setEmoji(initialDeck.emoji || "🗂️");
      setColor(getPastelTheme(initialDeck.color).key);
      setSubjectId(initialDeck.subjectId || "");
    } else {
      setTitle("");
      setDescription("");
      setEmoji("🗂️");
      setColor("lavender");
      setSubjectId("");
    }
    setError(null);
  }, [isOpen, initialDeck]);

  if (!isOpen) return null;

  const theme = getPastelTheme(color);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Escribe un nombre para el mazo.");
      return;
    }

    setSaving(true);
    setError(null);
    const payload = {
      title: title.trim(),
      description: description.trim() || null,
      emoji,
      color,
      subjectId: subjectId || null,
    };

    const res =
      isEdit && initialDeck
        ? await updateFlashcardDeckAction(initialDeck.id, payload)
        : await createFlashcardDeckAction(payload);

    setSaving(false);
    if (!res.success) {
      setError(res.error);
      return;
    }

    onSaved(res.data as StudioDeckSummary, isEdit);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isEdit ? "Editar mazo" : "Nuevo mazo"}
    >
      <div className="fixed inset-0 bg-black/40 backdrop-blur-xs" onClick={onClose} />

      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl p-5 sm:p-6 pb-[calc(env(safe-area-inset-bottom,12px)+16px)] sm:pb-6 space-y-4 animate-in fade-in slide-in-from-bottom-6 sm:zoom-in-95 duration-200"
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-black/15 mx-auto -mt-1 mb-1" aria-hidden="true" />
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[#1C1C1E]">
            {isEdit ? "Editar Mazo" : "Nuevo Mazo"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-full bg-[#F2F2F7] text-[#636366] hover:text-[#1C1C1E] inline-flex items-center justify-center"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Preview */}
        <div
          data-pastel={theme.key}
          className="fc-pastel-card rounded-2xl p-3.5 border flex items-center gap-3"
        >
          <span
            className="fc-pastel-surface w-10 h-10 rounded-xl flex items-center justify-center text-xl shrink-0"
          >
            {emoji}
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#1C1C1E] truncate">
              {title.trim() || "Nombre del mazo"}
            </p>
            <p className="text-xs text-[#636366] truncate">
              {subjectId
                ? subjects.find((s) => s.id === subjectId)?.name || "Materia"
                : "General (Sin materia)"}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Nombre del mazo *
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ej. Fórmulas Parcial 2"
            className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Descripción (opcional)
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ej. Integrales impropias y series de potencia"
            className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">Ícono</label>
          <div className="flex flex-wrap gap-2">
            {DECK_EMOJIS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setEmoji(item)}
                className={`min-w-[40px] min-h-[40px] rounded-xl text-lg border transition-all ${
                  emoji === item
                    ? "bg-[#007AFF]/10 border-[#007AFF] scale-105"
                    : "bg-[#F2F2F7] border-transparent hover:bg-black/5"
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Color pastel ({theme.label})
          </label>
          <div className="flex flex-wrap gap-2">
            {FLASHCARD_PASTEL_KEYS.map((key) => {
              const t = FLASHCARD_PASTELS[key];
              const active = color === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setColor(key)}
                  aria-label={`Color ${t.label}`}
                  className={`min-w-[38px] min-h-[38px] rounded-xl border flex items-center justify-center ${
                    active ? "ring-2 ring-[#007AFF] ring-offset-2" : ""
                  }`}
                  style={{ backgroundColor: t.bg, borderColor: t.border }}
                >
                  <span
                    className="w-4 h-4 rounded-full flex items-center justify-center"
                    style={{ backgroundColor: t.swatch }}
                  >
                    {active && <Check className="w-2.5 h-2.5 text-[#1C1C1E]" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Asociar materia (opcional)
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

        {error && (
          <p className="text-xs font-semibold text-[#D70015] bg-[#FF3B30]/10 px-3.5 py-2.5 rounded-xl">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-black/5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-2xl bg-[#F2F2F7] text-xs font-semibold text-[#3A3A3C]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isEdit ? "Guardar cambios" : "Crear Mazo"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
