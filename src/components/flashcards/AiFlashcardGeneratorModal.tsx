"use client";

import { useState } from "react";
import { X, Sparkles, Loader2 } from "lucide-react";
import { FLASHCARD_PASTEL_KEYS, FLASHCARD_PASTELS } from "@/lib/flashcards";
import { generateFlashcardsWithAIAction } from "@/server/actions";
import type {
  StudioDeckSummary,
  StudioFlashcard,
  StudioSubjectOption,
} from "./FlashcardFormModal";

interface AiFlashcardGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  subjects: StudioSubjectOption[];
  decks: StudioDeckSummary[];
  defaultDeckId?: string | null;
  defaultSubjectId?: string | null;
  onGenerated: (cards: StudioFlashcard[], usedAI: boolean) => void;
}

export function AiFlashcardGeneratorModal({
  isOpen,
  onClose,
  subjects,
  decks,
  defaultDeckId = null,
  defaultSubjectId = null,
  onGenerated,
}: AiFlashcardGeneratorModalProps) {
  const [topic, setTopic] = useState("");
  const [contextText, setContextText] = useState("");
  const [count, setCount] = useState(6);
  const [color, setColor] = useState<string>("auto");
  const [subjectId, setSubjectId] = useState<string>(defaultSubjectId || "");
  const [deckId, setDeckId] = useState<string>(defaultDeckId || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) {
      setError("Escribe el tema o concepto que quieres practicar.");
      return;
    }

    setLoading(true);
    setError(null);
    const res = await generateFlashcardsWithAIAction({
      topic: topic.trim(),
      contextText: contextText.trim() || undefined,
      subjectId: subjectId || null,
      deckId: deckId || null,
      color,
      count,
    });
    setLoading(false);

    if (!res.success) {
      setError(res.error);
      return;
    }

    onGenerated(res.data.cards as StudioFlashcard[], res.data.usedAI);
    setTopic("");
    setContextText("");
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Generar flashcards con Gemini"
    >
      <div className="fixed inset-0 bg-black/40 backdrop-blur-xs" onClick={onClose} />

      <form
        onSubmit={handleGenerate}
        className="relative z-10 w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-white rounded-3xl border border-black/10 shadow-2xl p-5 sm:p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-[#F5F3FF] text-[#6D28D9] flex items-center justify-center">
              <Sparkles className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#1C1C1E]">Generar con Gemini</h2>
              <p className="text-xs text-[#636366]">
                Crea un lote de tarjetas pastel listas para estudiar.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-full bg-[#F2F2F7] text-[#636366] inline-flex items-center justify-center"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Tema principal *
          </label>
          <input
            type="text"
            required
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Ej. Reglas de derivación, Verbos irregulares en inglés, Ciclo de Krebs"
            className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Apuntes o contexto pegado (opcional)
          </label>
          <textarea
            rows={3}
            value={contextText}
            onChange={(e) => setContextText(e.target.value)}
            placeholder="Pega un resumen de clase o definiciones para que las tarjetas se basen en tu material exacto..."
            className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#636366] block">Cantidad</label>
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
            >
              <option value={4}>4 tarjetas</option>
              <option value={6}>6 tarjetas</option>
              <option value={8}>8 tarjetas</option>
              <option value={12}>12 tarjetas</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#636366] block">Color pastel</label>
            <select
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
            >
              <option value="auto">Automático (variados)</option>
              {FLASHCARD_PASTEL_KEYS.map((k) => (
                <option key={k} value={k}>
                  {FLASHCARD_PASTELS[k].label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#636366] block">
              Materia (opcional)
            </label>
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
            >
              <option value="">Sin materia (General)</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.emoji} {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#636366] block">
              Guardar en mazo (opcional)
            </label>
            <select
              value={deckId}
              onChange={(e) => setDeckId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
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
            disabled={loading}
            className="min-h-[44px] px-5 rounded-2xl bg-gradient-to-r from-[#5856D6] to-[#AF52DE] text-white text-xs font-semibold inline-flex items-center gap-2 shadow-xs disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generando...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Generar Flashcards</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
