"use client";

import { useState, useEffect } from "react";
import {
  BookOpen,
  FileText,
  Layers,
  Sparkles,
  Copy,
  Share2,
  Volume2,
  MessageSquarePlus,
  Trash2,
  X,
} from "lucide-react";
import { HIGHLIGHT_COLOR_HEX, HighlightItem, SelectionPayload } from "./types";

interface SelectionActionBarProps {
  selection: SelectionPayload | null;
  editingHighlight?: { item: HighlightItem; rect: { top: number; left: number } } | null;
  onClose: () => void;
  onHighlight: (color: string, note?: string) => void;
  onUpdateHighlight?: (id: string, patch: { color?: string; note?: string | null }) => void;
  onDeleteHighlight?: (id: string) => void;
  onLookupMeaning: () => void;
  onShareQuoteImage: () => void;
  onSendToNote: () => void;
  onCreateFlashcard: () => void;
  onAskGemini: () => void;
  onSpeakSelection: () => void;
}

export function SelectionActionBar({
  selection,
  editingHighlight,
  onClose,
  onHighlight,
  onUpdateHighlight,
  onDeleteHighlight,
  onLookupMeaning,
  onShareQuoteImage,
  onSendToNote,
  onCreateFlashcard,
  onAskGemini,
  onSpeakSelection,
}: SelectionActionBarProps) {
  const [showNoteInput, setShowNoteInput] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [selectedColor, setSelectedColor] = useState("yellow");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (editingHighlight) {
      setSelectedColor(editingHighlight.item.color || "yellow");
      setNoteText(editingHighlight.item.note || "");
      setShowNoteInput(Boolean(editingHighlight.item.note));
    } else {
      setShowNoteInput(false);
      setNoteText("");
    }
  }, [editingHighlight?.item.id]);

  if (!selection && !editingHighlight) return null;

  const anchorRect = selection?.rect ?? editingHighlight!.rect;
  const top = Math.max(68, Math.min(window.innerHeight - 180, anchorRect.top - 58));
  const left = Math.max(16, Math.min(window.innerWidth - 356, anchorRect.left - 140));

  const preventSelectionClear = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  const handleCopy = async () => {
    const text = selection?.quote || editingHighlight?.item.quote || "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // Ignore clipboard errors
    }
  };

  return (
    <div
      data-testid="selection-action-bar"
      style={
        {
          "--bar-top": `${top}px`,
          "--bar-left": `${left}px`,
        } as React.CSSProperties
      }
      className="fixed z-50 bottom-16 left-3 right-3 mx-auto sm:mx-0 sm:bottom-auto sm:right-auto sm:top-[var(--bar-top)] sm:left-[var(--bar-left)] bg-white/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-black/10 p-2.5 space-y-2 max-w-[340px] animate-in zoom-in-95 duration-150"
    >
      {/* Fila 1: 5 colores de subrayado + nota + eliminar (si edita) */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5">
          {Object.entries(HIGHLIGHT_COLOR_HEX).map(([color, meta]) => {
            const isActive = editingHighlight?.item.color === color;
            return (
              <button
                key={color}
                type="button"
                data-testid={`highlight-color-${color}`}
                onMouseDown={preventSelectionClear}
                onClick={() => {
                  setSelectedColor(color);
                  if (editingHighlight && onUpdateHighlight) {
                    onUpdateHighlight(editingHighlight.item.id, { color });
                  } else if (!showNoteInput) {
                    onHighlight(color);
                  }
                }}
                className={`w-6 h-6 rounded-full border hover:scale-110 transition-transform ${
                  isActive ? "ring-2 ring-[#007AFF] ring-offset-1 border-black/30" : "border-black/15"
                }`}
                style={{ backgroundColor: meta.border }}
                title={`Subrayar ${meta.label}`}
              />
            );
          })}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onMouseDown={preventSelectionClear}
            onClick={() => setShowNoteInput(!showNoteInput)}
            className="p-1.5 rounded-xl text-[#3A3A3C] hover:bg-[#F2F2F7]"
            title="Añadir nota al subrayado"
          >
            <MessageSquarePlus className="w-4 h-4" />
          </button>
          {editingHighlight && onDeleteHighlight && (
            <button
              type="button"
              data-testid="delete-highlight-btn"
              onMouseDown={preventSelectionClear}
              onClick={() => onDeleteHighlight(editingHighlight.item.id)}
              className="p-1.5 rounded-xl text-[#FF3B30] hover:bg-[#FF3B30]/10"
              title="Eliminar subrayado"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onMouseDown={preventSelectionClear}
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
            onMouseDown={preventSelectionClear}
            onClick={() => {
              if (editingHighlight && onUpdateHighlight) {
                onUpdateHighlight(editingHighlight.item.id, {
                  color: selectedColor,
                  note: noteText.trim() || null,
                });
              } else {
                onHighlight(selectedColor, noteText.trim() || undefined);
              }
              setNoteText("");
              setShowNoteInput(false);
            }}
            className="w-full py-1.5 rounded-xl bg-[#007AFF] text-white text-xs font-semibold"
          >
            {editingHighlight ? "Actualizar nota" : "Guardar subrayado con nota"}
          </button>
        </div>
      )}

      {/* Fila 2: Acciones universitarias */}
      <div className="flex items-center gap-1 flex-wrap border-t border-black/5 pt-1.5">
        {selection && (
          <>
            <button
              type="button"
              data-testid="action-lookup-meaning"
              onMouseDown={preventSelectionClear}
              onClick={onLookupMeaning}
              className="px-2.5 py-1.5 rounded-xl bg-[#007AFF]/10 hover:bg-[#007AFF]/20 text-[#007AFF] text-[11px] font-semibold inline-flex items-center gap-1"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Significado</span>
            </button>
            <button
              type="button"
              onMouseDown={preventSelectionClear}
              onClick={onSendToNote}
              className="px-2.5 py-1.5 rounded-xl bg-[#F2F2F7] hover:bg-[#007AFF]/10 hover:text-[#007AFF] text-[11px] font-semibold text-[#1C1C1E] inline-flex items-center gap-1"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Apuntes</span>
            </button>
            <button
              type="button"
              onMouseDown={preventSelectionClear}
              onClick={onCreateFlashcard}
              className="px-2.5 py-1.5 rounded-xl bg-[#F2F2F7] hover:bg-[#34C759]/10 hover:text-[#248A3D] text-[11px] font-semibold text-[#1C1C1E] inline-flex items-center gap-1"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Tarjeta</span>
            </button>
            <button
              type="button"
              onMouseDown={preventSelectionClear}
              onClick={onAskGemini}
              className="px-2.5 py-1.5 rounded-xl bg-[#AF52DE]/10 hover:bg-[#AF52DE]/20 text-[11px] font-semibold text-[#8944AB] inline-flex items-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Gemini</span>
            </button>
          </>
        )}
        <button
          type="button"
          data-testid="action-share-quote"
          onMouseDown={preventSelectionClear}
          onClick={onShareQuoteImage}
          className="px-2.5 py-1.5 rounded-xl bg-[#25D366]/12 hover:bg-[#25D366]/20 text-[#128C7E] text-[11px] font-semibold inline-flex items-center gap-1"
          title="Crear imagen de cita para WhatsApp"
        >
          <Share2 className="w-3.5 h-3.5" />
          <span>Cita</span>
        </button>
        <button
          type="button"
          onMouseDown={preventSelectionClear}
          onClick={handleCopy}
          className="p-1.5 rounded-xl bg-[#F2F2F7] text-[#3A3A3C] hover:bg-black/10"
          title={copied ? "¡Copiado!" : "Copiar cita"}
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        {selection && (
          <button
            type="button"
            onMouseDown={preventSelectionClear}
            onClick={onSpeakSelection}
            className="p-1.5 rounded-xl bg-[#F2F2F7] text-[#3A3A3C] hover:bg-black/10"
            title="Escuchar selección"
          >
            <Volume2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
