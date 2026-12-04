"use client";

import { useState } from "react";
import {
  X,
  ListTree,
  Highlighter,
  Bookmark,
  Image as ImageIcon,
  FileText,
  Share2,
  Trash2,
  Download,
  Plus,
} from "lucide-react";
import {
  TOCItem,
  HighlightItem,
  BookmarkItem,
  HIGHLIGHT_COLOR_HEX,
} from "./types";

interface ReaderSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  format: string;
  toc: TOCItem[];
  highlights: HighlightItem[];
  bookmarks: BookmarkItem[];
  totalPages: number;
  currentPage: number;
  thumbnails?: Record<number, string>;
  onNavigateTarget: (target: string, pageNumber?: number | null) => void;
  onDeleteHighlight: (id: string) => void;
  onUpdateHighlightNote: (id: string, note: string) => void;
  onAddBookmark: () => void;
  onDeleteBookmark: (id: string) => void;
  onExportHighlightsMarkdown: () => void;
  onExportHighlightsToNote?: () => void;
  onShareHighlightImage?: (h: HighlightItem) => void;
}

type SidebarTab = "toc" | "thumbs" | "highlights" | "bookmarks";

export function ReaderSidebar({
  isOpen,
  onClose,
  format,
  toc,
  highlights,
  bookmarks,
  totalPages,
  currentPage,
  thumbnails,
  onNavigateTarget,
  onDeleteHighlight,
  onUpdateHighlightNote,
  onAddBookmark,
  onDeleteBookmark,
  onExportHighlightsMarkdown,
  onExportHighlightsToNote,
  onShareHighlightImage,
}: ReaderSidebarProps) {
  const [tab, setTab] = useState<SidebarTab>(format === "PDF" && toc.length === 0 ? "thumbs" : "toc");
  const [colorFilter, setColorFilter] = useState<string>("all");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");

  if (!isOpen) return null;

  const filteredHighlights =
    colorFilter === "all"
      ? highlights
      : highlights.filter((h) => h.color === colorFilter);

  return (
    <div className="fixed inset-y-0 left-0 z-40 w-80 max-w-[90vw] bg-white/95 backdrop-blur-xl border-r border-black/10 shadow-2xl flex flex-col text-[#1C1C1E] animate-in slide-in-from-left duration-200">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-black/5">
        <span className="text-sm font-semibold">Contenido y Notas</span>
        <button
          type="button"
          onClick={onClose}
          className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-[#8E8E93] hover:bg-black/5"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-4 gap-1 p-2 border-b border-black/5 bg-[#F2F2F7]/60">
        <button
          type="button"
          onClick={() => setTab("toc")}
          className={`py-2 rounded-xl text-[11px] font-semibold flex flex-col items-center gap-0.5 ${
            tab === "toc" ? "bg-white text-[#007AFF] shadow-2xs" : "text-[#8E8E93]"
          }`}
        >
          <ListTree className="w-3.5 h-3.5" />
          <span>Índice</span>
        </button>
        {format === "PDF" && (
          <button
            type="button"
            onClick={() => setTab("thumbs")}
            className={`py-2 rounded-xl text-[11px] font-semibold flex flex-col items-center gap-0.5 ${
              tab === "thumbs"
                ? "bg-white text-[#007AFF] shadow-2xs"
                : "text-[#8E8E93]"
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Páginas</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setTab("highlights")}
          className={`py-2 rounded-xl text-[11px] font-semibold flex flex-col items-center gap-0.5 ${
            tab === "highlights"
              ? "bg-white text-[#007AFF] shadow-2xs"
              : "text-[#8E8E93]"
          }`}
        >
          <Highlighter className="w-3.5 h-3.5" />
          <span>Notas ({highlights.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("bookmarks")}
          className={`py-2 rounded-xl text-[11px] font-semibold flex flex-col items-center gap-0.5 ${
            tab === "bookmarks"
              ? "bg-white text-[#007AFF] shadow-2xs"
              : "text-[#8E8E93]"
          }`}
        >
          <Bookmark className="w-3.5 h-3.5" />
          <span>Marcas ({bookmarks.length})</span>
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {tab === "toc" && (
          <>
            {toc.length === 0 ? (
              <p className="text-xs text-[#8E8E93] text-center py-8">
                Este documento no incluye tabla de contenido.
              </p>
            ) : (
              toc.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onNavigateTarget(item.target);
                    onClose();
                  }}
                  style={{ paddingLeft: `${12 + (item.level || 0) * 12}px` }}
                  className="w-full text-left py-2 pr-3 rounded-xl text-xs font-medium text-[#1C1C1E] hover:bg-[#F2F2F7] transition-colors truncate"
                >
                  {item.label}
                </button>
              ))
            )}
          </>
        )}

        {tab === "thumbs" && format === "PDF" && (
          <div className="grid grid-cols-2 gap-2.5">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
              <button
                key={pageNum}
                type="button"
                onClick={() => {
                  onNavigateTarget(String(pageNum), pageNum);
                  onClose();
                }}
                className={`p-1.5 rounded-2xl border text-center transition-all ${
                  currentPage === pageNum
                    ? "border-[#007AFF] ring-2 ring-[#007AFF]/20 bg-[#007AFF]/5"
                    : "border-black/10 hover:border-black/25"
                }`}
              >
                <div className="aspect-[3/4] rounded-xl bg-[#F2F2F7] overflow-hidden flex items-center justify-center mb-1">
                  {thumbnails?.[pageNum] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbnails[pageNum]}
                      alt={`Página ${pageNum}`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs font-semibold text-[#8E8E93]">
                      {pageNum}
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-semibold text-[#3A3A3C]">
                  Pág. {pageNum}
                </span>
              </button>
            ))}
          </div>
        )}

        {tab === "highlights" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setColorFilter("all")}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold ${
                    colorFilter === "all"
                      ? "bg-[#1C1C1E] text-white"
                      : "bg-[#F2F2F7] text-[#3A3A3C]"
                  }`}
                >
                  Todos
                </button>
                {Object.keys(HIGHLIGHT_COLOR_HEX).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColorFilter(c)}
                    className={`w-5 h-5 rounded-full border ${
                      colorFilter === c ? "ring-2 ring-[#007AFF]" : "border-black/10"
                    }`}
                    style={{ backgroundColor: HIGHLIGHT_COLOR_HEX[c].border }}
                    aria-label={c}
                  />
                ))}
              </div>
              {highlights.length > 0 && (
                <div className="flex items-center gap-1">
                  {onExportHighlightsToNote && (
                    <button
                      type="button"
                      onClick={onExportHighlightsToNote}
                      className="p-1.5 rounded-lg text-[#007AFF] hover:bg-[#007AFF]/10"
                      title="Enviar todos los subrayados a Apuntes"
                    >
                      <FileText className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onExportHighlightsMarkdown}
                    className="p-1.5 rounded-lg text-[#007AFF] hover:bg-[#007AFF]/10"
                    title="Exportar subrayados a Markdown"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {filteredHighlights.length === 0 ? (
              <p className="text-xs text-[#8E8E93] text-center py-8">
                Selecciona texto en el libro para subrayar o añadir notas.
              </p>
            ) : (
              filteredHighlights.map((h) => (
                <div
                  key={h.id}
                  className="p-3 rounded-2xl bg-[#F2F2F7] space-y-2 border-l-4"
                  style={{
                    borderLeftColor:
                      HIGHLIGHT_COLOR_HEX[h.color]?.border || "#FFD60A",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateTarget(h.location, h.pageNumber);
                      onClose();
                    }}
                    className="text-left text-xs text-[#1C1C1E] leading-relaxed line-clamp-4 hover:text-[#007AFF]"
                  >
                    &ldquo;{h.quote}&rdquo;
                  </button>

                  {editingNoteId === h.id ? (
                    <div className="space-y-1.5">
                      <textarea
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        rows={2}
                        className="w-full p-2 rounded-xl bg-white text-xs outline-none border border-black/10"
                        placeholder="Escribe tu nota..."
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingNoteId(null)}
                          className="px-2 py-1 text-[11px] text-[#8E8E93]"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateHighlightNote(h.id, noteDraft);
                            setEditingNoteId(null);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#007AFF] text-white text-[11px] font-semibold"
                        >
                          Guardar
                        </button>
                      </div>
                    </div>
                  ) : (
                    h.note && (
                      <p className="text-[11px] text-[#3A3A3C] bg-white/80 p-2 rounded-xl">
                        {h.note}
                      </p>
                    )
                  )}

                  <div className="flex items-center justify-between text-[10px] text-[#8E8E93]">
                    <span>
                      {h.pageNumber ? `Pág. ${h.pageNumber}` : h.chapterLabel || "Cita"}
                    </span>
                    <div className="flex items-center gap-2">
                      {onShareHighlightImage && (
                        <button
                          type="button"
                          onClick={() => onShareHighlightImage(h)}
                          className="hover:text-[#128C7E]"
                          title="Crear imagen de cita"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteId(h.id);
                          setNoteDraft(h.note || "");
                        }}
                        className="hover:text-[#007AFF]"
                      >
                        {h.note ? "Editar nota" : "+ Nota"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteHighlight(h.id)}
                        className="hover:text-[#FF3B30]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "bookmarks" && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={onAddBookmark}
              className="w-full min-h-[40px] rounded-2xl bg-[#007AFF]/10 text-[#007AFF] text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#007AFF]/15"
            >
              <Plus className="w-4 h-4" />
              <span>Guardar marcador en página actual</span>
            </button>

            {bookmarks.length === 0 ? (
              <p className="text-xs text-[#8E8E93] text-center py-6">
                No tienes marcadores guardados aún.
              </p>
            ) : (
              bookmarks.map((bm) => (
                <div
                  key={bm.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-[#F2F2F7]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateTarget(bm.location, bm.pageNumber);
                      onClose();
                    }}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-xs font-semibold text-[#1C1C1E] truncate">
                      {bm.label}
                    </p>
                    {bm.pageNumber && (
                      <p className="text-[10px] text-[#8E8E93]">
                        Página {bm.pageNumber}
                      </p>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteBookmark(bm.id)}
                    className="p-1.5 rounded-lg text-[#8E8E93] hover:text-[#FF3B30]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
