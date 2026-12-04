"use client";

import { BookOpen, Layers, Loader2, X } from "lucide-react";
import type { MeaningResult } from "@/lib/books/quote-export";

interface DictionaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  queryText: string;
  loading: boolean;
  result: MeaningResult | null;
  error: string | null;
  onSaveAsFlashcard?: (term: string, definition: string) => void;
}

export function DictionaryModal({
  isOpen,
  onClose,
  queryText,
  loading,
  result,
  error,
  onSaveAsFlashcard,
}: DictionaryModalProps) {
  if (!isOpen) return null;

  return (
    <div
      data-testid="dictionary-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-black/5 text-[#1C1C1E] space-y-4 animate-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-2xl bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-base font-semibold">Significado</h3>
              <p className="text-[11px] text-[#8E8E93] line-clamp-1">
                &ldquo;{queryText}&rdquo;
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-[#8E8E93] hover:bg-black/5"
            aria-label="Cerrar diccionario"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-[#8E8E93]">
            <Loader2 className="w-6 h-6 text-[#007AFF] animate-spin" />
            <span>Buscando definición en contexto...</span>
          </div>
        ) : error ? (
          <div className="p-3 rounded-2xl bg-[#FF3B30]/10 text-xs text-[#FF3B30]">
            {error}
          </div>
        ) : result ? (
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-2 flex-wrap">
              <h4 className="text-lg font-bold tracking-tight text-[#1C1C1E]">
                {result.term}
              </h4>
              {result.partOfSpeech && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#F2F2F7] text-[11px] font-semibold text-[#636366]">
                  {result.partOfSpeech}
                </span>
              )}
            </div>

            <p className="text-sm leading-relaxed text-[#1C1C1E]">
              {result.definition}
            </p>

            {result.contextMeaning && (
              <div className="p-3 rounded-2xl bg-[#F2F2F7] space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                  En este libro
                </span>
                <p className="text-xs leading-relaxed text-[#3A3A3C]">
                  {result.contextMeaning}
                </p>
              </div>
            )}

            {result.synonyms.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                  Términos relacionados
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {result.synonyms.map((syn) => (
                    <span
                      key={syn}
                      className="px-2.5 py-1 rounded-xl bg-[#007AFF]/8 text-[#007AFF] text-xs font-medium"
                    >
                      {syn}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {result.example && (
              <p className="text-xs italic text-[#636366] border-l-2 border-[#007AFF]/40 pl-3">
                &ldquo;{result.example}&rdquo;
              </p>
            )}
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-black/5">
          {result && onSaveAsFlashcard && (
            <button
              type="button"
              onClick={() => onSaveAsFlashcard(result.term, result.definition)}
              className="min-h-[40px] px-4 rounded-2xl bg-[#34C759]/12 hover:bg-[#34C759]/20 text-[#248A3D] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Guardar en Tarjetas</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
