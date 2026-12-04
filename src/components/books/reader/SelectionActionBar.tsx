"use client";

import { useState } from "react";
import {
  FileText,
  Layers,
  Sparkles,
  Copy,
  Volume2,
  MessageSquarePlus,
  X,
} from "lucide-react";
import { HIGHLIGHT_COLOR_HEX, SelectionPayload } from "./types";

interface SelectionActionBarProps {
  selection: SelectionPayload | null;
  onClose: () => void;
  onHighlight: (color: string, note?: string) => void;
  onSendToNote: () => void;
  onCreateFlashcard: () => void;
  onAskGemini: () => void;
  onSpeakSelection: () => void;
}

export function SelectionActionBar({
  selection,
  onClose,
  onHighlight,
  onSendToNote,
  onCreateFlashcard,
  onAskGemini,
  onSpeakSelection,
}: SelectionActionBarProps) {
  const [showNoteInput, setShowNoteInput] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [selectedColor, setSelectedColor] = useState("yellow");
  const [copied, setCopied] = useState(false);

  if (!selection) return null;

  const top = Math.max(68, Math.min(window.innerHeight - 160, selection.rect.top - 56));
  const left = Math.max(16, Math.min(window.innerWidth - 340, selection.rect.left - 140));

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(selection.quote);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // Ignore clipboard errors
    }
  };

  return (
    <div
      style={{ top, left }}
      className="fixed z-50 bg-white/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-black/10 p-2 space-y-2 max-w-[330px] animate-in zoom-in-95 duration-150"
    >
      {/* Fila 1: 5 colores de subrayado + nota */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5">
          {Object.entries(HIGHLIGHT_COLOR_HEX).map(([color, meta]) => (
            <button
              key={color}
              type="button"
              onClick={() => {
                setSelectedColor(color);
                if (!showNoteInput) {
                  onHighlight(color);
                }
              }}
              className="w-6 h-6 rounded-full border border-black/15 hover:scale-110 transition-transform"
              style={{ backgroundColor: meta.border }}
              title={`Subrayar ${meta.label}`}
            />
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowNoteInput(!showNoteInput)}
            className="p-1.5 rounded-xl text-[#3A3A3C] hover:bg-[#F2F2F7]"
            title="Añadir nota al subrayado"
          >
            <MessageSquarePlus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#8E8E93] hover:bg-[#F2F2F7]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {showNoteInput && (
        <div className="px-1 space-y-1.5">
          <textarea
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            rows={2}
            placeholder="Escribe una nota sobre esta cita..."
            className="w-full p-2 rounded-xl bg-[#F2F2F7] text-xs text-[#1C1C1E] outline-none"
          />
          <button
            type="button"
            onClick={() => {
              onHighlight(selectedColor, noteText.trim() || undefined);
              setNoteText("");
              setShowNoteInput(false);
            }}
            className="w-full py-1.5 rounded-xl bg-[#007AFF] text-white text-xs font-semibold"
          >
            Guardar subrayado con nota
          </button>
        </div>
      )}

      {/* Fila 2: Acciones universitarias */}
      <div className="flex items-center gap-1 flex-wrap border-t border-black/5 pt-1.5">
        <button
          type="button"
          onClick={onSendToNote}
          className="px-2.5 py-1.5 rounded-xl bg-[#F2F2F7] hover:bg-[#007AFF]/10 hover:text-[#007AFF] text-[11px] font-semibold text-[#1C1C1E] inline-flex items-center gap-1"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Apuntes</span>
        </button>
        <button
          type="button"
          onClick={onCreateFlashcard}
          className="px-2.5 py-1.5 rounded-xl bg-[#F2F2F7] hover:bg-[#34C759]/10 hover:text-[#248A3D] text-[11px] font-semibold text-[#1C1C1E] inline-flex items-center gap-1"
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Tarjeta</span>
        </button>
        <button
          type="button"
          onClick={onAskGemini}
          className="px-2.5 py-1.5 rounded-xl bg-[#AF52DE]/10 hover:bg-[#AF52DE]/20 text-[11px] font-semibold text-[#8944AB] inline-flex items-center gap-1"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Gemini</span>
        </button>
        <button
          type="button"
          onClick={handleCopy}
          className="p-1.5 rounded-xl bg-[#F2F2F7] text-[#3A3A3C] hover:bg-black/10"
          title={copied ? "¡Copiado!" : "Copiar cita"}
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onSpeakSelection}
          className="p-1.5 rounded-xl bg-[#F2F2F7] text-[#3A3A3C] hover:bg-black/10"
          title="Escuchar selección"
        >
          <Volume2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
