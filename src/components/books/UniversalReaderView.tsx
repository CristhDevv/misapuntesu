"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowLeft,
  List,
  Search,
  Bookmark,
  Volume2,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  X,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { resolveBookFileBlob } from "@/lib/books/file-store";
import {
  updateReadingProgressAction,
  createBookHighlightAction,
  updateBookHighlightAction,
  deleteBookHighlightAction,
  createBookBookmarkAction,
  deleteBookBookmarkAction,
  sendQuoteToNoteAction,
  sendAllHighlightsToNoteAction,
  createFlashcardFromBookAction,
  askGeminiAboutSelectionAction,
  lookupSelectionMeaningAction,
} from "@/server/actions";
import type { MeaningResult } from "@/lib/books/quote-export";
import type { ReaderEngineHandle } from "./reader/PdfReaderEngine";
import { ReaderAppearancePopover } from "./reader/ReaderAppearancePopover";
import { ReaderSidebar } from "./reader/ReaderSidebar";
import { SelectionActionBar } from "./reader/SelectionActionBar";
import { ReaderTtsBar } from "./reader/ReaderTtsBar";
import { DictionaryModal } from "./reader/DictionaryModal";
import { QuoteImageModal } from "./reader/QuoteImageModal";
import {
  DEFAULT_READER_PREFS,
  ReaderPrefs,
  TOCItem,
  SearchHit,
  HighlightItem,
  BookmarkItem,
  SelectionPayload,
  THEME_STYLES,
} from "./reader/types";

const DynamicPdfEngine = dynamic(
  () => import("./reader/PdfReaderEngine").then((m) => m.PdfReaderEngine),
  { ssr: false }
);
const DynamicFoliateEngine = dynamic(
  () => import("./reader/FoliateReaderEngine").then((m) => m.FoliateReaderEngine),
  { ssr: false }
);
const DynamicDocumentEngine = dynamic(
  () => import("./reader/DocumentReaderEngine").then((m) => m.DocumentReaderEngine),
  { ssr: false }
);

export interface ReaderBookData {
  id: string;
  title: string;
  author: string | null;
  format: string;
  fileName: string;
  storageMode: string;
  storagePath: string | null;
  lastLocation: string | null;
  currentPage: number;
  totalPages: number | null;
  progressPercent: number;
  prefsJson: string;
  subjectId: string | null;
  subject: { id: string; name: string; emoji: string; color: string } | null;
  highlights: HighlightItem[];
  bookmarks: BookmarkItem[];
}

interface SubjectOption {
  id: string;
  name: string;
  emoji: string;
}

interface UniversalReaderViewProps {
  book: ReaderBookData;
  subjects: SubjectOption[];
}

function parsePrefs(prefsJson: string): ReaderPrefs {
  try {
    const parsed = JSON.parse(prefsJson || "{}");
    return { ...DEFAULT_READER_PREFS, ...parsed };
  } catch {
    return DEFAULT_READER_PREFS;
  }
}

export function UniversalReaderView({ book, subjects }: UniversalReaderViewProps) {
  const engineRef = useRef<ReaderEngineHandle | null>(null);

  const [blob, setBlob] = useState<Blob | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(true);

  const [prefs, setPrefs] = useState<ReaderPrefs>(() => parsePrefs(book.prefsJson));
  const [toc, setToc] = useState<TOCItem[]>([]);
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const [highlights, setHighlights] = useState<HighlightItem[]>(book.highlights);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(book.bookmarks);

  const [currentPage, setCurrentPage] = useState(book.currentPage || 1);
  const [totalPages, setTotalPages] = useState(book.totalPages || 1);
  const [progressPercent, setProgressPercent] = useState(book.progressPercent || 0);
  const [lastLocation, setLastLocation] = useState(book.lastLocation || "");

  // UI overlays
  const [showSidebar, setShowSidebar] = useState(false);
  const [showAppearance, setShowAppearance] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selection, setSelection] = useState<SelectionPayload | null>(null);
  const [editingHighlight, setEditingHighlight] = useState<{
    item: HighlightItem;
    rect: { top: number; left: number };
  } | null>(null);
  const [showTts, setShowTts] = useState(false);
  const [ttsText, setTtsText] = useState("");
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  // Modales Gemini y Enviar a Apuntes
  const [geminiOpen, setGeminiOpen] = useState(false);
  const [geminiQuote, setGeminiQuote] = useState("");
  const [geminiQuestion, setGeminiQuestion] = useState("");
  const [geminiAnswer, setGeminiAnswer] = useState("");
  const [geminiLoading, setGeminiLoading] = useState(false);

  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteModalMode, setNoteModalMode] = useState<"single" | "all">("single");
  const [noteQuote, setNoteQuote] = useState("");
  const [noteSubjectId, setNoteSubjectId] = useState(book.subjectId || subjects[0]?.id || "");
  const [noteTitle, setNoteTitle] = useState(`Citas de ${book.title}`);
  const [noteSaving, setNoteSaving] = useState(false);

  const [dictionaryOpen, setDictionaryOpen] = useState(false);
  const [dictionaryQuery, setDictionaryQuery] = useState("");
  const [dictionaryLoading, setDictionaryLoading] = useState(false);
  const [dictionaryResult, setDictionaryResult] = useState<MeaningResult | null>(null);
  const [dictionaryError, setDictionaryError] = useState<string | null>(null);

  const [quoteImageState, setQuoteImageState] = useState<{
    quote: string;
    pageNumber?: number | null;
  } | null>(null);

  const [focusY, setFocusY] = useState(340);
  const [pageTurnAnim, setPageTurnAnim] = useState<{
    key: number;
    dir: "next" | "prev";
  } | null>(null);
  const pageTurnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tracking de tiempo de lectura
  const sessionStartRef = useRef<number>(0);
  const latestProgressRef = useRef({
    currentPage: book.currentPage || 1,
    totalPages: book.totalPages || 1,
    progressPercent: book.progressPercent || 0,
    lastLocation: book.lastLocation || "",
    prefs,
  });

  useEffect(() => {
    latestProgressRef.current = {
      currentPage,
      totalPages,
      progressPercent,
      lastLocation,
      prefs,
    };
  }, [currentPage, totalPages, progressPercent, lastLocation, prefs]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2600);
  };

  // Cargar archivo desde IndexedDB o Supabase Storage
  useEffect(() => {
    let active = true;
    setLoadingFile(true);
    setLoadError(null);

    resolveBookFileBlob({
      id: book.id,
      fileName: book.fileName,
      storageMode: book.storageMode,
      storagePath: book.storagePath,
    })
      .then(({ blob: loaded }) => {
        if (!active) return;
        setBlob(loaded);
        setLoadingFile(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError((err as Error).message || "No se pudo abrir el archivo.");
        setLoadingFile(false);
      });

    return () => {
      active = false;
    };
  }, [book.id, book.fileName, book.storageMode, book.storagePath]);

  // Guardar progreso y tiempo de lectura periódicamente
  useEffect(() => {
    sessionStartRef.current = Date.now();

    const flushProgress = () => {
      const now = Date.now();
      const deltaSec = Math.max(
        0,
        Math.round((now - sessionStartRef.current) / 1000)
      );
      sessionStartRef.current = now;
      const snap = latestProgressRef.current;

      updateReadingProgressAction(book.id, {
        currentPage: snap.currentPage,
        totalPages: snap.totalPages,
        progressPercent: snap.progressPercent,
        lastLocation: snap.lastLocation || undefined,
        readingSecondsDelta: deltaSec,
        prefsJson: JSON.stringify(snap.prefs),
      }).catch(() => {});
    };

    const timer = setInterval(flushProgress, 15000);
    return () => {
      clearInterval(timer);
      flushProgress();
    };
  }, [book.id]);

  // Atajos de teclado
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === "ArrowLeft") handlePrevRef.current();
      if (e.key === "ArrowRight") handleNextRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handlePrefsChange = useCallback(
    (patch: Partial<ReaderPrefs>) => {
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        updateReadingProgressAction(book.id, {
          prefsJson: JSON.stringify(next),
        }).catch(() => {});
        return next;
      });
    },
    [book.id]
  );

  const handleProgressChange = useCallback(
    (info: {
      currentPage: number;
      totalPages: number;
      progressPercent: number;
      lastLocation: string;
    }) => {
      setCurrentPage(info.currentPage);
      setTotalPages(info.totalPages);
      setProgressPercent(info.progressPercent);
      setLastLocation(info.lastLocation);
    },
    []
  );

  const playPageTurnSound = useCallback(() => {
    if (!prefs.pageSound || typeof window === "undefined") return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const duration = 0.085;
      const bufferSize = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        const env = Math.sin((i / bufferSize) * Math.PI);
        data[i] = (Math.random() * 2 - 1) * 0.14 * env;
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1800;
      filter.Q.value = 1.1;
      source.connect(filter);
      filter.connect(ctx.destination);
      source.start();
      source.onended = () => ctx.close().catch(() => {});
    } catch {
      // Ignore Web Audio failures
    }
  }, [prefs.pageSound]);

  const triggerPhysicalLeafTurn = useCallback(
    (dir: "next" | "prev") => {
      if (prefs.layout === "scroll" || (prefs.pageTransition || "flip") !== "flip") {
        return;
      }
      if (pageTurnTimerRef.current) clearTimeout(pageTurnTimerRef.current);
      setPageTurnAnim({ key: Date.now(), dir });
      pageTurnTimerRef.current = setTimeout(() => {
        setPageTurnAnim(null);
      }, 540);
    },
    [prefs.layout, prefs.pageTransition]
  );

  const handlePrevPage = useCallback(() => {
    playPageTurnSound();
    triggerPhysicalLeafTurn("prev");
    engineRef.current?.prevPage();
  }, [playPageTurnSound, triggerPhysicalLeafTurn]);

  const handleNextPage = useCallback(() => {
    playPageTurnSound();
    triggerPhysicalLeafTurn("next");
    engineRef.current?.nextPage();
  }, [playPageTurnSound, triggerPhysicalLeafTurn]);

  const handlePrevRef = useRef(handlePrevPage);
  const handleNextRef = useRef(handleNextPage);
  useEffect(() => {
    handlePrevRef.current = handlePrevPage;
    handleNextRef.current = handleNextPage;
  }, [handlePrevPage, handleNextPage]);

  const handleHighlight = async (color: string, note?: string) => {
    if (!selection) return;
    const res = await createBookHighlightAction({
      bookId: book.id,
      color,
      quote: selection.quote,
      note: note || null,
      location: selection.location,
      pageNumber: selection.pageNumber ?? currentPage,
      chapterLabel: selection.chapterLabel || null,
    });
    if (res.success) {
      setHighlights((prev) => [
        {
          ...res.data,
          createdAt: new Date(res.data.createdAt).toISOString(),
        },
        ...prev,
      ]);
      showToast("Subrayado guardado");
    }
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  const handleUpdateHighlight = async (
    id: string,
    patch: { color?: string; note?: string | null }
  ) => {
    const res = await updateBookHighlightAction(id, patch);
    if (res.success) {
      setHighlights((prev) =>
        prev.map((h) =>
          h.id === id
            ? {
                ...h,
                color: patch.color ?? h.color,
                note: patch.note !== undefined ? patch.note : h.note,
              }
            : h
        )
      );
      showToast("Subrayado actualizado");
    }
    setEditingHighlight(null);
  };

  const handleDeleteHighlight = async (id: string) => {
    const res = await deleteBookHighlightAction(id);
    if (res.success) {
      setHighlights((prev) => prev.filter((h) => h.id !== id));
      showToast("Subrayado eliminado");
    }
    setEditingHighlight(null);
  };

  const handleAddBookmark = async () => {
    const label = `Página ${currentPage} (${Math.round(progressPercent)}%)`;
    const res = await createBookBookmarkAction({
      bookId: book.id,
      label,
      location: lastLocation || String(currentPage),
      pageNumber: currentPage,
    });
    if (res.success) {
      setBookmarks((prev) => [
        {
          ...res.data,
          createdAt: new Date(res.data.createdAt).toISOString(),
        },
        ...prev,
      ]);
      showToast("Marcador guardado");
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim() || !engineRef.current) return;
    setIsSearching(true);
    const hits = await engineRef.current.search(searchQuery);
    setSearchHits(hits);
    setIsSearching(false);
  };

  const handleExportMarkdown = () => {
    const lines = [
      `# Subrayados: ${book.title}`,
      book.author ? `**Autor:** ${book.author}` : "",
      "",
      ...highlights.flatMap((h) => [
        `> "${h.quote}"`,
        `- **Color:** ${h.color}${h.pageNumber ? ` · **Página:** ${h.pageNumber}` : ""}`,
        h.note ? `- **Nota:** ${h.note}` : "",
        "",
      ]),
    ].filter((l) => l !== undefined);

    const blobMd = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blobMd);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${book.title.replace(/[^a-zA-Z0-9_-]/g, "_")}_subrayados.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAskGemini = async () => {
    if (!selection) return;
    setGeminiQuote(selection.quote);
    setGeminiQuestion("");
    setGeminiAnswer("");
    setGeminiOpen(true);
    setSelection(null);
    setGeminiLoading(true);
    const res = await askGeminiAboutSelectionAction(
      book.title,
      selection.quote,
      undefined,
      book.author
    );
    setGeminiLoading(false);
    if (res.success) {
      setGeminiAnswer(res.data.answer);
    } else {
      setGeminiAnswer(`Error: ${res.error}`);
    }
  };

  const handleSendGeminiFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!geminiQuestion.trim()) return;
    setGeminiLoading(true);
    const res = await askGeminiAboutSelectionAction(
      book.title,
      geminiQuote,
      geminiQuestion,
      book.author
    );
    setGeminiLoading(false);
    if (res.success) {
      setGeminiAnswer(res.data.answer);
    } else {
      setGeminiAnswer(`Error: ${res.error}`);
    }
  };

  const handleCreateFlashcard = async () => {
    if (!selection) return;
    const quote = selection.quote;
    setSelection(null);
    const res = await createFlashcardFromBookAction(book.id, quote);
    if (res.success) {
      showToast("Tarjeta de estudio creada");
    } else {
      showToast(res.error);
    }
  };

  const handleSaveQuoteToNote = async () => {
    if (!noteSubjectId) return;
    if (noteModalMode === "single" && !noteQuote.trim()) return;
    setNoteSaving(true);
    if (noteModalMode === "all") {
      const res = await sendAllHighlightsToNoteAction(book.id, {
        subjectId: noteSubjectId,
        newNoteTitle: noteTitle,
      });
      setNoteSaving(false);
      if (res.success) {
        setNoteModalOpen(false);
        showToast(`${res.data.count} subrayados enviados a Apuntes`);
      } else {
        showToast(res.error);
      }
      return;
    }

    const res = await sendQuoteToNoteAction(book.id, noteQuote, {
      subjectId: noteSubjectId,
      newNoteTitle: noteTitle,
      pageNumber: currentPage,
    });
    setNoteSaving(false);
    if (res.success) {
      setNoteModalOpen(false);
      showToast("Cita enviada a Apuntes");
    } else {
      showToast(res.error);
    }
  };

  const handleLookupMeaning = async () => {
    if (!selection) return;
    const text = selection.quote;
    setSelection(null);
    setDictionaryQuery(text);
    setDictionaryResult(null);
    setDictionaryError(null);
    setDictionaryOpen(true);
    setDictionaryLoading(true);
    const res = await lookupSelectionMeaningAction(book.title, text, book.author);
    setDictionaryLoading(false);
    if (res.success) {
      setDictionaryResult(res.data);
    } else {
      setDictionaryError(res.error);
    }
  };

  const handleShareQuoteImage = () => {
    const q = selection?.quote || editingHighlight?.item.quote;
    const p = selection?.pageNumber ?? editingHighlight?.item.pageNumber ?? currentPage;
    if (!q) return;
    setSelection(null);
    setEditingHighlight(null);
    setQuoteImageState({ quote: q, pageNumber: p });
  };

  const theme = THEME_STYLES[prefs.theme];
  const isPdf = book.format === "PDF";
  const isFoliate = ["EPUB", "MOBI", "AZW3", "FB2", "CBZ"].includes(book.format);

  const remainingPages = Math.max(0, totalPages - currentPage);
  const estMinutesLeft = Math.max(1, Math.round(remainingPages * 1.5));

  return (
    <div
      className="fixed inset-0 z-30 flex flex-col overflow-hidden"
      style={{ backgroundColor: theme.bg, color: theme.text }}
    >
      {/* Barra superior minimalista */}
      <header className="h-14 px-3 sm:px-5 flex items-center justify-between gap-3 border-b border-black/10 bg-white/80 backdrop-blur-xl text-[#1C1C1E] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href="/books"
            className="min-w-[40px] min-h-[40px] rounded-2xl flex items-center justify-center hover:bg-black/5 text-[#007AFF]"
            title="Volver a Libros"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <button
            type="button"
            onClick={() => setShowSidebar(true)}
            className="min-w-[40px] min-h-[40px] rounded-2xl flex items-center justify-center hover:bg-black/5"
            title="Índice, Notas y Marcadores"
          >
            <List className="w-5 h-5" />
          </button>
          <div className="min-w-0 hidden sm:block">
            <h1 className="text-sm font-semibold truncate">{book.title}</h1>
            <p className="text-[11px] text-[#8E8E93] truncate">
              {book.author || book.format}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowSearch(!showSearch)}
            className={`min-w-[40px] min-h-[40px] rounded-2xl flex items-center justify-center transition-colors ${
              showSearch ? "bg-[#007AFF]/10 text-[#007AFF]" : "hover:bg-black/5"
            }`}
            title="Buscar en el libro"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleAddBookmark}
            className="min-w-[40px] min-h-[40px] rounded-2xl flex items-center justify-center hover:bg-black/5"
            title="Guardar marcador"
          >
            <Bookmark className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setTtsText(engineRef.current?.getVisibleText() || "");
              setShowTts(!showTts);
            }}
            className={`min-w-[40px] min-h-[40px] rounded-2xl flex items-center justify-center transition-colors ${
              showTts ? "bg-[#007AFF]/10 text-[#007AFF]" : "hover:bg-black/5"
            }`}
            title="Escuchar en voz alta"
          >
            <Volume2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowAppearance(!showAppearance)}
            className={`min-w-[44px] min-h-[40px] px-2.5 rounded-2xl text-sm font-serif font-bold transition-colors ${
              showAppearance ? "bg-[#007AFF] text-white" : "hover:bg-black/5"
            }`}
            title="Apariencia y lectura"
          >
            Aa
          </button>
        </div>
      </header>

      {/* Barra de búsqueda desplegable */}
      {showSearch && (
        <div className="bg-white/95 backdrop-blur-xl border-b border-black/10 px-4 py-2.5 text-[#1C1C1E] shrink-0">
          <form onSubmit={handleSearch} className="max-w-2xl mx-auto flex gap-2">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar palabra o frase en este libro..."
              className="flex-1 min-h-[40px] px-3.5 rounded-2xl bg-[#F2F2F7] text-sm outline-none"
              autoFocus
            />
            <button
              type="submit"
              disabled={isSearching}
              className="min-h-[40px] px-4 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold"
            >
              {isSearching ? "Buscando..." : "Buscar"}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSearch(false);
                setSearchHits([]);
              }}
              className="p-2 rounded-2xl text-[#8E8E93] hover:bg-black/5"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
          {searchHits.length > 0 && (
            <div className="max-w-2xl mx-auto mt-2 max-h-44 overflow-y-auto space-y-1">
              {searchHits.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => {
                    engineRef.current?.goToTarget(hit.target, hit.pageNumber);
                    setShowSearch(false);
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#F2F2F7] text-xs flex items-center justify-between gap-2"
                >
                  <span className="truncate">&hellip;{hit.excerpt}&hellip;</span>
                  {hit.pageNumber && (
                    <span className="text-[10px] font-semibold text-[#007AFF] shrink-0">
                      Pág. {hit.pageNumber}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Área central del motor de lectura */}
      {loadingFile ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 text-[#007AFF] animate-spin" />
          <p className="text-sm text-[#8E8E93]">Abriendo {book.title}...</p>
        </div>
      ) : loadError || !blob ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
          <p className="text-sm font-semibold text-[#FF3B30]">
            {loadError || "No se pudo cargar el archivo."}
          </p>
          <Link
            href="/books"
            className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] text-white text-sm font-semibold inline-flex items-center"
          >
            Volver a Libros
          </Link>
        </div>
      ) : (
        <div
          className="flex-1 min-h-0 flex flex-col relative"
          onMouseMove={(e) => {
            if (!prefs.focusLine) return;
            const rect = e.currentTarget.getBoundingClientRect();
            setFocusY(Math.max(48, Math.min(rect.height - 48, e.clientY - rect.top)));
          }}
          onTouchStart={(e) => {
            if (e.touches.length === 1) {
              touchStartRef.current = {
                x: e.touches[0].clientX,
                y: e.touches[0].clientY,
              };
            }
          }}
          onTouchEnd={(e) => {
            if (!touchStartRef.current || prefs.layout === "scroll") return;
            const t = e.changedTouches[0];
            if (!t) return;
            const dx = t.clientX - touchStartRef.current.x;
            const dy = t.clientY - touchStartRef.current.y;
            touchStartRef.current = null;
            const activeSel = window.getSelection()?.toString().trim();
            if (activeSel) return;
            if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
              if (dx < 0) handleNextPage();
              else handlePrevPage();
            }
          }}
        >
          {isPdf ? (
            <DynamicPdfEngine
              ref={engineRef}
              blob={blob}
              prefs={prefs}
              initialPage={book.currentPage || 1}
              highlights={highlights}
              onPrefsChange={handlePrefsChange}
              onProgressChange={handleProgressChange}
              onTocLoaded={setToc}
              onThumbnailsUpdate={setThumbnails}
              onTextSelect={(sel) => {
                if (sel) setEditingHighlight(null);
                setSelection(sel);
              }}
              onHighlightClick={(item, rect) => {
                setSelection(null);
                setEditingHighlight({ item, rect });
              }}
            />
          ) : isFoliate ? (
            <DynamicFoliateEngine
              ref={engineRef}
              blob={blob}
              fileName={book.fileName}
              format={book.format}
              prefs={prefs}
              initialLocation={book.lastLocation}
              highlights={highlights}
              onProgressChange={handleProgressChange}
              onTocLoaded={setToc}
              onTextSelect={(sel) => {
                if (sel) setEditingHighlight(null);
                setSelection(sel);
              }}
              onHighlightClick={(item, rect) => {
                setSelection(null);
                setEditingHighlight({ item, rect });
              }}
            />
          ) : (
            <DynamicDocumentEngine
              ref={engineRef}
              blob={blob}
              format={book.format}
              prefs={prefs}
              initialLocation={book.lastLocation}
              highlights={highlights}
              onProgressChange={handleProgressChange}
              onTocLoaded={setToc}
              onTextSelect={(sel) => {
                if (sel) setEditingHighlight(null);
                setSelection(sel);
              }}
              onHighlightClick={(item, rect) => {
                setSelection(null);
                setEditingHighlight({ item, rect });
              }}
            />
          )}

          {/* Zonas laterales de clic suave para pasar de página como en un libro */}
          {prefs.layout !== "scroll" && (
            <>
              <button
                type="button"
                onClick={handlePrevPage}
                aria-label="Pasar a página anterior"
                className="hidden sm:flex items-center justify-start pl-2 absolute inset-y-4 left-0 w-12 z-10 opacity-0 hover:opacity-100 transition-opacity group"
              >
                <span className="w-8 h-12 rounded-full bg-black/15 backdrop-blur-xs text-white flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
                  <ChevronLeft className="w-5 h-5" />
                </span>
              </button>
              <button
                type="button"
                onClick={handleNextPage}
                aria-label="Pasar a página siguiente"
                className="hidden sm:flex items-center justify-end pr-2 absolute inset-y-4 right-0 w-12 z-10 opacity-0 hover:opacity-100 transition-opacity group"
              >
                <span className="w-8 h-12 rounded-full bg-black/15 backdrop-blur-xs text-white flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
                  <ChevronRight className="w-5 h-5" />
                </span>
              </button>
            </>
          )}

          {/* Hoja 3D física de paso de página */}
          {pageTurnAnim && (
            <div
              key={pageTurnAnim.key}
              data-testid="book-page-turn-overlay"
              className="pointer-events-none absolute inset-0 z-30 overflow-hidden"
            >
              <div className="animate-book-leaf-shadow absolute inset-0 bg-black/25" />
              <div
                className={`absolute inset-y-2 ${
                  pageTurnAnim.dir === "next"
                    ? "right-2 left-1/2 sm:left-[18%] animate-book-leaf-next"
                    : "left-2 right-1/2 sm:right-[18%] animate-book-leaf-prev"
                } rounded-2xl shadow-2xl border border-black/10`}
                style={{
                  background:
                    pageTurnAnim.dir === "next"
                      ? `linear-gradient(90deg, rgba(0,0,0,0.08) 0%, ${theme.bg} 14%, ${theme.bg} 88%, rgba(0,0,0,0.12) 100%)`
                      : `linear-gradient(270deg, rgba(0,0,0,0.08) 0%, ${theme.bg} 14%, ${theme.bg} 88%, rgba(0,0,0,0.12) 100%)`,
                }}
              />
            </div>
          )}

          {prefs.focusLine && (
            <div
              data-testid="focus-line-overlay"
              className="pointer-events-none absolute inset-0 z-20 transition-opacity duration-150"
            >
              <div
                className="absolute inset-x-0 top-0 bg-black/25 backdrop-blur-[0.5px]"
                style={{ height: Math.max(0, focusY - 34) }}
              />
              <div
                className="absolute inset-x-0 border-y border-[#007AFF]/35 bg-[#007AFF]/[0.03]"
                style={{ top: Math.max(0, focusY - 34), height: 68 }}
              />
              <div
                className="absolute inset-x-0 bottom-0 bg-black/25 backdrop-blur-[0.5px]"
                style={{ top: focusY + 34 }}
              />
            </div>
          )}
        </div>
      )}

      {/* Barra inferior de progreso */}
      <footer className="h-14 px-4 sm:px-6 flex items-center justify-between gap-4 border-t border-black/10 bg-white/80 backdrop-blur-xl text-[#1C1C1E] shrink-0">
        <button
          type="button"
          onClick={handlePrevPage}
          className="min-w-[40px] min-h-[40px] rounded-2xl flex items-center justify-center hover:bg-black/5"
          aria-label="Página anterior"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div className="flex-1 flex flex-col gap-1 max-w-xl mx-auto">
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(progressPercent)}
            onChange={(e) => engineRef.current?.goToPercent(Number(e.target.value))}
            className="w-full accent-[#007AFF] cursor-pointer"
          />
          <div className="flex items-center justify-between text-[11px] text-[#8E8E93]">
            <span>
              Pág. {currentPage} de {totalPages}
            </span>
            <span>
              {Math.round(progressPercent)}% · ~{estMinutesLeft} min restantes
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleNextPage}
          className="min-w-[40px] min-h-[40px] rounded-2xl flex items-center justify-center hover:bg-black/5"
          aria-label="Página siguiente"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </footer>

      {/* Popovers y Barras Flotantes */}
      <ReaderAppearancePopover
        isOpen={showAppearance}
        onClose={() => setShowAppearance(false)}
        prefs={prefs}
        onChange={handlePrefsChange}
        format={book.format}
      />

      <ReaderSidebar
        isOpen={showSidebar}
        onClose={() => setShowSidebar(false)}
        format={book.format}
        toc={toc}
        highlights={highlights}
        bookmarks={bookmarks}
        totalPages={totalPages}
        currentPage={currentPage}
        thumbnails={thumbnails}
        onNavigateTarget={(target, pageNum) =>
          engineRef.current?.goToTarget(target, pageNum)
        }
        onDeleteHighlight={async (id) => {
          const res = await deleteBookHighlightAction(id);
          if (res.success) {
            setHighlights((prev) => prev.filter((h) => h.id !== id));
          }
        }}
        onUpdateHighlightNote={async (id, note) => {
          const res = await updateBookHighlightAction(id, { note });
          if (res.success) {
            setHighlights((prev) =>
              prev.map((h) => (h.id === id ? { ...h, note } : h))
            );
          }
        }}
        onAddBookmark={handleAddBookmark}
        onDeleteBookmark={async (id) => {
          const res = await deleteBookBookmarkAction(id);
          if (res.success) {
            setBookmarks((prev) => prev.filter((b) => b.id !== id));
          }
        }}
        onExportHighlightsMarkdown={handleExportMarkdown}
        onExportHighlightsToNote={() => {
          setNoteModalMode("all");
          setNoteTitle(`Subrayados de ${book.title}`);
          setNoteQuote(`${highlights.length} subrayados listos para exportar a Apuntes`);
          setNoteModalOpen(true);
          setShowSidebar(false);
        }}
        onShareHighlightImage={(h) => {
          setQuoteImageState({ quote: h.quote, pageNumber: h.pageNumber });
          setShowSidebar(false);
        }}
      />

      <SelectionActionBar
        selection={selection}
        editingHighlight={editingHighlight}
        onClose={() => {
          setSelection(null);
          setEditingHighlight(null);
        }}
        onHighlight={handleHighlight}
        onUpdateHighlight={handleUpdateHighlight}
        onDeleteHighlight={handleDeleteHighlight}
        onLookupMeaning={handleLookupMeaning}
        onShareQuoteImage={handleShareQuoteImage}
        onSendToNote={() => {
          if (!selection) return;
          setNoteModalMode("single");
          setNoteTitle(`Citas de ${book.title}`);
          setNoteQuote(selection.quote);
          setNoteModalOpen(true);
          setSelection(null);
        }}
        onCreateFlashcard={handleCreateFlashcard}
        onAskGemini={handleAskGemini}
        onSpeakSelection={() => {
          if (!selection) return;
          setTtsText(selection.quote);
          setShowTts(true);
          setSelection(null);
        }}
      />

      <ReaderTtsBar
        isOpen={showTts}
        onClose={() => setShowTts(false)}
        textToRead={ttsText}
      />

      <DictionaryModal
        isOpen={dictionaryOpen}
        onClose={() => setDictionaryOpen(false)}
        queryText={dictionaryQuery}
        loading={dictionaryLoading}
        result={dictionaryResult}
        error={dictionaryError}
        onSaveAsFlashcard={async (term, definition) => {
          const res = await createFlashcardFromBookAction(book.id, term, definition);
          if (res.success) {
            setDictionaryOpen(false);
            showToast("Término guardado en Tarjetas");
          } else {
            showToast(res.error);
          }
        }}
      />

      <QuoteImageModal
        isOpen={Boolean(quoteImageState)}
        onClose={() => setQuoteImageState(null)}
        quote={quoteImageState?.quote || ""}
        bookTitle={book.title}
        bookAuthor={book.author}
        pageNumber={quoteImageState?.pageNumber}
      />

      {/* Modal Preguntar a Gemini */}
      {geminiOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            onClick={() => setGeminiOpen(false)}
          />
          <div className="relative z-10 w-full max-w-lg bg-white rounded-3xl p-6 shadow-2xl border border-black/5 text-[#1C1C1E] space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#AF52DE]" />
                <h3 className="text-base font-semibold">Tutor Gemini</h3>
              </div>
              <button
                type="button"
                onClick={() => setGeminiOpen(false)}
                className="p-1.5 rounded-xl text-[#8E8E93] hover:bg-black/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <blockquote className="p-3 rounded-2xl bg-[#F2F2F7] text-xs italic text-[#3A3A3C] max-h-28 overflow-y-auto">
              &ldquo;{geminiQuote}&rdquo;
            </blockquote>

            <div className="min-h-[100px] max-h-60 overflow-y-auto text-sm leading-relaxed whitespace-pre-wrap">
              {geminiLoading ? (
                <div className="flex items-center gap-2 text-[#8E8E93] py-4">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analizando fragmento...</span>
                </div>
              ) : (
                geminiAnswer
              )}
            </div>

            <form onSubmit={handleSendGeminiFollowup} className="flex gap-2">
              <input
                type="text"
                value={geminiQuestion}
                onChange={(e) => setGeminiQuestion(e.target.value)}
                placeholder="Haz una pregunta específica sobre esta cita..."
                className="flex-1 min-h-[40px] px-3.5 rounded-2xl bg-[#F2F2F7] text-xs outline-none"
              />
              <button
                type="submit"
                disabled={geminiLoading || !geminiQuestion.trim()}
                className="min-h-[40px] px-4 rounded-2xl bg-[#AF52DE] text-white text-xs font-semibold disabled:opacity-50"
              >
                Preguntar
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Enviar a Apuntes */}
      {noteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            onClick={() => setNoteModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-black/5 text-[#1C1C1E] space-y-4">
            <h3 className="text-base font-semibold">Enviar cita a Apuntes</h3>
            <blockquote className="p-3 rounded-2xl bg-[#F2F2F7] text-xs italic text-[#3A3A3C] max-h-28 overflow-y-auto">
              &ldquo;{noteQuote}&rdquo;
            </blockquote>
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#3A3A3C]">Materia</label>
                <select
                  value={noteSubjectId}
                  onChange={(e) => setNoteSubjectId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] text-sm outline-none"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.emoji} {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#3A3A3C]">
                  Título del apunte nuevo
                </label>
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] text-sm outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNoteModalOpen(false)}
                className="min-h-[44px] px-4 rounded-2xl text-sm font-medium text-[#3A3A3C]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={noteSaving || !noteSubjectId}
                onClick={handleSaveQuoteToNote}
                className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] text-white text-sm font-semibold disabled:opacity-50"
              >
                {noteSaving ? "Guardando..." : "Guardar en Apuntes"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toastMsg && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-[#1C1C1E] text-white text-xs font-semibold px-4 py-2.5 rounded-full shadow-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#34C759]" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
