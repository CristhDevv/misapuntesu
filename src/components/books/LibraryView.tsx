"use client";

import { useState, useMemo, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Plus,
  Search,
  LayoutGrid,
  List as ListIcon,
  Star,
  MoreHorizontal,
  Trash2,
  Download,
  Edit3,
  Clock,
  Cloud,
  HardDrive,
  Sparkles,
  Check,
  X,
} from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { ImportBookModal } from "./ImportBookModal";
import {
  deleteLibraryBookAction,
  updateLibraryBookAction,
  getBookHighlightsAction,
} from "@/server/actions";
import { deleteBookFileFromCache } from "@/lib/books/file-store";

export interface LibraryBookItem {
  id: string;
  title: string;
  author: string | null;
  format: string;
  fileName: string;
  fileSizeBytes: number;
  storageMode: string;
  coverDataUrl: string | null;
  status: string;
  isFavorite: boolean;
  collectionName: string | null;
  currentPage: number;
  totalPages: number | null;
  progressPercent: number;
  readingSeconds: number;
  lastOpenedAt: string | Date | null;
  subjectId: string | null;
  subject: {
    id: string;
    name: string;
    emoji: string;
    color: string;
  } | null;
  _count: {
    highlights: number;
    bookmarks: number;
  };
}

interface SubjectOption {
  id: string;
  name: string;
  emoji: string;
  color: string;
}

interface LibraryViewProps {
  initialBooks: LibraryBookItem[];
  subjects: SubjectOption[];
}

type StatusFilter = "ALL" | "READING" | "UNREAD" | "FINISHED" | "FAVORITES";

const FORMAT_BADGE_COLORS: Record<string, string> = {
  PDF: "bg-red-50 text-red-700 border-red-200",
  EPUB: "bg-blue-50 text-blue-700 border-blue-200",
  MOBI: "bg-amber-50 text-amber-700 border-amber-200",
  AZW3: "bg-amber-50 text-amber-700 border-amber-200",
  FB2: "bg-emerald-50 text-emerald-700 border-emerald-200",
  CBZ: "bg-purple-50 text-purple-700 border-purple-200",
  DOCX: "bg-indigo-50 text-indigo-700 border-indigo-200",
  MD: "bg-slate-100 text-slate-700 border-slate-200",
  TXT: "bg-zinc-100 text-zinc-700 border-zinc-200",
  HTML: "bg-cyan-50 text-cyan-700 border-cyan-200",
};

function formatReadingTime(seconds: number): string {
  if (!seconds || seconds < 60) return "< 1 min";
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

export function LibraryView({ initialBooks, subjects }: LibraryViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [books, setBooks] = useState<LibraryBookItem[]>(initialBooks);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [formatFilter, setFormatFilter] = useState<string>("ALL");
  const [subjectFilter, setSubjectFilter] = useState<string>("ALL");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  // Importación
  const [showImportModal, setShowImportModal] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<File[]>([]);
  const [isDraggingPage, setIsDraggingPage] = useState(false);

  // Menú contextual & Modales
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [bookToDelete, setBookToDelete] = useState<LibraryBookItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [editingBook, setEditingBook] = useState<LibraryBookItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editAuthor, setEditAuthor] = useState("");
  const [editSubjectId, setEditSubjectId] = useState("");
  const [editCollection, setEditCollection] = useState("");

  const availableFormats = useMemo(() => {
    const set = new Set(books.map((b) => b.format));
    return Array.from(set).sort();
  }, [books]);

  const continueBook = useMemo(() => {
    return (
      books.find((b) => b.status === "READING" && b.lastOpenedAt) ||
      books.find((b) => b.lastOpenedAt) ||
      books[0] ||
      null
    );
  }, [books]);

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return books.filter((book) => {
      if (statusFilter === "FAVORITES" && !book.isFavorite) return false;
      if (
        statusFilter !== "ALL" &&
        statusFilter !== "FAVORITES" &&
        book.status !== statusFilter
      ) {
        return false;
      }
      if (formatFilter !== "ALL" && book.format !== formatFilter) return false;
      if (subjectFilter !== "ALL") {
        if (subjectFilter === "NONE" && book.subjectId !== null) return false;
        if (subjectFilter !== "NONE" && book.subjectId !== subjectFilter) return false;
      }
      if (q) {
        const hay = `${book.title} ${book.author || ""} ${book.collectionName || ""} ${book.subject?.name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [books, searchQuery, statusFilter, formatFilter, subjectFilter]);

  const handleToggleFavorite = (book: LibraryBookItem) => {
    const next = !book.isFavorite;
    setBooks((prev) =>
      prev.map((b) => (b.id === book.id ? { ...b, isFavorite: next } : b))
    );
    startTransition(async () => {
      await updateLibraryBookAction(book.id, { isFavorite: next });
      router.refresh();
    });
  };

  const handleOpenEdit = (book: LibraryBookItem) => {
    setEditingBook(book);
    setEditTitle(book.title);
    setEditAuthor(book.author || "");
    setEditSubjectId(book.subjectId || "");
    setEditCollection(book.collectionName || "");
    setOpenMenuId(null);
  };

  const handleSaveEdit = () => {
    if (!editingBook || !editTitle.trim()) return;
    const target = editingBook;
    startTransition(async () => {
      const res = await updateLibraryBookAction(target.id, {
        title: editTitle.trim(),
        author: editAuthor.trim() || null,
        subjectId: editSubjectId || null,
        collectionName: editCollection.trim() || null,
      });
      if (res.success) {
        const subj = subjects.find((s) => s.id === editSubjectId) || null;
        setBooks((prev) =>
          prev.map((b) =>
            b.id === target.id
              ? {
                  ...b,
                  title: editTitle.trim(),
                  author: editAuthor.trim() || null,
                  subjectId: editSubjectId || null,
                  subject: subj,
                  collectionName: editCollection.trim() || null,
                }
              : b
          )
        );
        setEditingBook(null);
        router.refresh();
      }
    });
  };

  const handleConfirmDelete = async () => {
    if (!bookToDelete) return;
    setIsDeleting(true);
    const target = bookToDelete;
    const res = await deleteLibraryBookAction(target.id);
    if (res.success) {
      await deleteBookFileFromCache(target.id).catch(() => {});
      setBooks((prev) => prev.filter((b) => b.id !== target.id));
      setBookToDelete(null);
      router.refresh();
    }
    setIsDeleting(false);
  };

  const handleExportHighlights = async (book: LibraryBookItem) => {
    setOpenMenuId(null);
    const highlights = await getBookHighlightsAction(book.id);
    const lines = [
      `# Subrayados: ${book.title}`,
      book.author ? `**Autor:** ${book.author}` : "",
      book.subject ? `**Materia:** ${book.subject.emoji} ${book.subject.name}` : "",
      "",
      ...(highlights.length === 0
        ? ["_No hay subrayados registrados aún._"]
        : highlights.flatMap((h) => [
            `> "${h.quote}"`,
            `- **Color:** ${h.color}${h.pageNumber ? ` · **Página:** ${h.pageNumber}` : ""}${h.chapterLabel ? ` · **Capítulo:** ${h.chapterLabel}` : ""}`,
            h.note ? `- **Nota:** ${h.note}` : "",
            "",
          ])),
    ].filter((l) => l !== undefined);

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${book.title.replace(/[^a-zA-Z0-9_-]/g, "_")}_subrayados.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="min-h-screen bg-[#F2F2F7] pb-24"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setIsDraggingPage(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingPage(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingPage(false);
        if (e.dataTransfer.files?.length) {
          setDroppedFiles(Array.from(e.dataTransfer.files));
          setShowImportModal(true);
        }
      }}
    >
      {/* Overlay Drag & Drop global */}
      {isDraggingPage && (
        <div className="fixed inset-0 z-40 bg-[#007AFF]/10 backdrop-blur-xs border-4 border-dashed border-[#007AFF] flex items-center justify-center pointer-events-none">
          <div className="bg-white px-8 py-6 rounded-3xl shadow-xl text-center">
            <BookOpen className="w-10 h-10 text-[#007AFF] mx-auto mb-2" />
            <p className="text-base font-semibold text-[#1C1C1E]">
              Suelta tus libros para importarlos a tu biblioteca
            </p>
          </div>
        </div>
      )}

      {/* Cabecera Vidrio Esmerilado */}
      <header className="sticky top-0 z-20 bg-white/80 backdrop-blur-xl border-b border-black/5">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#1C1C1E]">
              Libros
            </h1>
            <p className="text-xs text-[#8E8E93]">
              Tu biblioteca universitaria universal · {books.length}{" "}
              {books.length === 1 ? "libro" : "libros"}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-[#8E8E93] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar título, autor o materia..."
                className="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-[#F2F2F7] text-sm text-[#1C1C1E] placeholder-[#8E8E93] outline-none focus:ring-2 focus:ring-[#007AFF]/30"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setDroppedFiles([]);
                setShowImportModal(true);
              }}
              className="min-h-[44px] px-4 rounded-2xl bg-[#007AFF] text-white text-sm font-semibold shadow-sm hover:bg-[#0066D6] transition-colors inline-flex items-center gap-1.5 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Importar libro</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Hero: Continuar leyendo */}
        {continueBook && (
          <section className="bg-white rounded-3xl p-5 sm:p-6 shadow-xs border border-black/5 flex flex-col sm:flex-row items-start sm:items-center gap-5">
            <Link
              href={`/books/${continueBook.id}`}
              className="w-24 h-34 sm:w-28 sm:h-40 rounded-2xl overflow-hidden shadow-md bg-gradient-to-br from-[#007AFF] to-[#5856D6] shrink-0 flex items-center justify-center relative group"
            >
              {continueBook.coverDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={continueBook.coverDataUrl}
                  alt={continueBook.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <div className="p-3 text-center text-white">
                  <BookOpen className="w-7 h-7 mx-auto mb-1 opacity-90" />
                  <span className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                    {continueBook.format}
                  </span>
                </div>
              )}
            </Link>

            <div className="flex-1 min-w-0 space-y-2.5 w-full">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#007AFF] bg-[#007AFF]/10 px-2.5 py-1 rounded-full">
                  <Sparkles className="w-3 h-3" />
                  Continuar leyendo
                </span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                    FORMAT_BADGE_COLORS[continueBook.format] ||
                    "bg-zinc-100 text-zinc-700 border-zinc-200"
                  }`}
                >
                  {continueBook.format}
                </span>
                {continueBook.subject && (
                  <span className="text-xs font-medium text-[#3A3A3C] bg-[#F2F2F7] px-2.5 py-0.5 rounded-full">
                    {continueBook.subject.emoji} {continueBook.subject.name}
                  </span>
                )}
              </div>

              <div>
                <h2 className="text-xl font-bold text-[#1C1C1E] truncate">
                  {continueBook.title}
                </h2>
                <p className="text-sm text-[#8E8E93] truncate">
                  {continueBook.author || "Autor desconocido"}
                </p>
              </div>

              <div className="space-y-1.5 max-w-md">
                <div className="flex items-center justify-between text-xs text-[#8E8E93]">
                  <span>{Math.round(continueBook.progressPercent)}% completado</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {formatReadingTime(continueBook.readingSeconds)}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#F2F2F7] overflow-hidden">
                  <div
                    className="h-full bg-[#007AFF] rounded-full transition-all"
                    style={{
                      width: `${Math.max(4, Math.min(100, continueBook.progressPercent))}%`,
                    }}
                  />
                </div>
              </div>

              <div className="pt-1">
                <Link
                  href={`/books/${continueBook.id}`}
                  className="min-h-[44px] px-5 rounded-2xl bg-[#1C1C1E] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-black transition-colors"
                >
                  <BookOpen className="w-4 h-4" />
                  <span>Abrir lector</span>
                </Link>
              </div>
            </div>
          </section>
        )}

        {/* Filtros y Vistas */}
        <section className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(
              [
                { id: "ALL", label: "Todos" },
                { id: "READING", label: "Leyendo" },
                { id: "UNREAD", label: "Por leer" },
                { id: "FINISHED", label: "Terminados" },
                { id: "FAVORITES", label: "Favoritos" },
              ] as Array<{ id: StatusFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`min-h-[40px] px-3.5 rounded-2xl text-xs font-semibold whitespace-nowrap transition-all ${
                  statusFilter === tab.id
                    ? "bg-[#1C1C1E] text-white shadow-xs"
                    : "bg-white text-[#3A3A3C] border border-black/5 hover:bg-white/70"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {availableFormats.length > 1 && (
              <select
                value={formatFilter}
                onChange={(e) => setFormatFilter(e.target.value)}
                className="min-h-[40px] px-3 rounded-2xl bg-white border border-black/5 text-xs font-semibold text-[#3A3A3C] outline-none"
              >
                <option value="ALL">Todos los formatos</option>
                {availableFormats.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt}
                  </option>
                ))}
              </select>
            )}

            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="min-h-[40px] px-3 rounded-2xl bg-white border border-black/5 text-xs font-semibold text-[#3A3A3C] outline-none"
            >
              <option value="ALL">Todas las materias</option>
              <option value="NONE">Sin materia</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.emoji} {s.name}
                </option>
              ))}
            </select>

            <div className="flex items-center bg-white rounded-2xl p-1 border border-black/5">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                className={`min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center transition-colors ${
                  viewMode === "grid"
                    ? "bg-[#F2F2F7] text-[#1C1C1E]"
                    : "text-[#8E8E93]"
                }`}
                aria-label="Vista estantería"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center transition-colors ${
                  viewMode === "list"
                    ? "bg-[#F2F2F7] text-[#1C1C1E]"
                    : "text-[#8E8E93]"
                }`}
                aria-label="Vista lista"
              >
                <ListIcon className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* Estado vacío */}
        {filteredBooks.length === 0 ? (
          <div className="bg-white rounded-3xl p-12 text-center border border-black/5 shadow-xs space-y-3">
            <div className="w-14 h-14 rounded-3xl bg-[#007AFF]/10 flex items-center justify-center mx-auto">
              <BookOpen className="w-7 h-7 text-[#007AFF]" />
            </div>
            <h3 className="text-lg font-semibold text-[#1C1C1E]">
              {books.length === 0
                ? "Tu biblioteca está vacía"
                : "No hay libros con estos filtros"}
            </h3>
            <p className="text-sm text-[#8E8E93] max-w-md mx-auto">
              {books.length === 0
                ? "Importa libros PDF, EPUB, MOBI, CBZ, Word o Markdown arrastrándolos aquí para leer, subrayar y enviar citas a tus apuntes."
                : "Prueba cambiando el filtro de estado, formato o término de búsqueda."}
            </p>
            {books.length === 0 && (
              <button
                type="button"
                onClick={() => setShowImportModal(true)}
                className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#0066D6]"
              >
                <Plus className="w-4 h-4" />
                <span>Importar primer libro</span>
              </button>
            )}
          </div>
        ) : viewMode === "grid" ? (
          <section className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {filteredBooks.map((book) => (
              <div
                key={book.id}
                className="group bg-white rounded-3xl p-3 border border-black/5 shadow-xs hover:shadow-md transition-all flex flex-col relative"
              >
                {/* Portada */}
                <Link
                  href={`/books/${book.id}`}
                  className="aspect-[2/3] rounded-2xl overflow-hidden bg-gradient-to-br from-[#007AFF] via-[#5856D6] to-[#AF52DE] relative mb-3 block"
                >
                  {book.coverDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={book.coverDataUrl}
                      alt={book.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full p-3 flex flex-col justify-between text-white">
                      <span className="text-[10px] font-bold uppercase tracking-wider bg-black/25 px-2 py-0.5 rounded-full self-start">
                        {book.format}
                      </span>
                      <div>
                        <p className="text-xs font-bold line-clamp-3 leading-snug">
                          {book.title}
                        </p>
                        {book.author && (
                          <p className="text-[10px] opacity-80 truncate mt-1">
                            {book.author}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Badge progreso */}
                  {book.progressPercent > 0 && (
                    <div className="absolute bottom-2 left-2 right-2 bg-black/60 backdrop-blur-sm rounded-full px-2 py-1">
                      <div className="h-1 bg-white/30 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-white rounded-full"
                          style={{ width: `${Math.min(100, book.progressPercent)}%` }}
                        />
                      </div>
                    </div>
                  )}
                </Link>

                {/* Info */}
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-start justify-between gap-1">
                    <Link
                      href={`/books/${book.id}`}
                      className="text-sm font-semibold text-[#1C1C1E] line-clamp-2 hover:text-[#007AFF] transition-colors"
                    >
                      {book.title}
                    </Link>
                  </div>
                  <p className="text-xs text-[#8E8E93] truncate">
                    {book.author || book.format}
                  </p>
                  {book.subject && (
                    <span className="inline-block text-[10px] font-medium text-[#3A3A3C] bg-[#F2F2F7] px-2 py-0.5 rounded-full truncate max-w-full">
                      {book.subject.emoji} {book.subject.name}
                    </span>
                  )}
                </div>

                {/* Acciones inferiores */}
                <div className="flex items-center justify-between pt-2 mt-2 border-t border-black/5">
                  <button
                    type="button"
                    onClick={() => handleToggleFavorite(book)}
                    className={`min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center transition-colors ${
                      book.isFavorite
                        ? "text-[#FF9500]"
                        : "text-[#8E8E93] hover:bg-black/5"
                    }`}
                    aria-label="Favorito"
                  >
                    <Star
                      className="w-4 h-4"
                      fill={book.isFavorite ? "currentColor" : "none"}
                    />
                  </button>

                  <span
                    className="text-[10px] text-[#8E8E93] inline-flex items-center gap-1"
                    title={
                      book.storageMode === "SUPABASE_CLOUD"
                        ? "Sincronizado en nube"
                        : "Solo en este dispositivo"
                    }
                  >
                    {book.storageMode === "SUPABASE_CLOUD" ? (
                      <Cloud className="w-3 h-3" />
                    ) : (
                      <HardDrive className="w-3 h-3" />
                    )}
                    {Math.round(book.progressPercent)}%
                  </span>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenMenuId(openMenuId === book.id ? null : book.id)
                      }
                      className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-[#8E8E93] hover:bg-black/5"
                      aria-label="Más opciones"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                    {openMenuId === book.id && (
                      <div className="absolute right-0 bottom-10 z-30 w-52 bg-white rounded-2xl shadow-xl border border-black/5 py-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(book)}
                          className="w-full px-3.5 py-2.5 text-left flex items-center gap-2 hover:bg-[#F2F2F7] text-[#1C1C1E]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Editar datos y materia</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportHighlights(book)}
                          className="w-full px-3.5 py-2.5 text-left flex items-center gap-2 hover:bg-[#F2F2F7] text-[#1C1C1E]"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Exportar subrayados (.md)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            setBookToDelete(book);
                          }}
                          className="w-full px-3.5 py-2.5 text-left flex items-center gap-2 hover:bg-red-50 text-[#FF3B30]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Eliminar libro</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </section>
        ) : (
          <section className="bg-white rounded-3xl border border-black/5 shadow-xs divide-y divide-black/5 overflow-hidden">
            {filteredBooks.map((book) => (
              <div
                key={book.id}
                className="flex items-center justify-between gap-4 p-4 hover:bg-[#F2F2F7]/50 transition-colors"
              >
                <Link
                  href={`/books/${book.id}`}
                  className="flex items-center gap-3.5 min-w-0 flex-1"
                >
                  <div className="w-11 h-16 rounded-xl overflow-hidden bg-gradient-to-br from-[#007AFF] to-[#5856D6] shrink-0 flex items-center justify-center text-white text-[10px] font-bold">
                    {book.coverDataUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={book.coverDataUrl}
                        alt={book.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      book.format
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-[#1C1C1E] truncate">
                      {book.title}
                    </h3>
                    <p className="text-xs text-[#8E8E93] truncate">
                      {book.author || "Sin autor"} · {book.format} ·{" "}
                      {Math.round(book.progressPercent)}% ·{" "}
                      {book._count.highlights} subrayados
                    </p>
                  </div>
                </Link>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleFavorite(book)}
                    className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center ${
                      book.isFavorite ? "text-[#FF9500]" : "text-[#8E8E93]"
                    }`}
                  >
                    <Star
                      className="w-4 h-4"
                      fill={book.isFavorite ? "currentColor" : "none"}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(book)}
                    className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[#8E8E93] hover:bg-black/5"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookToDelete(book)}
                    className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[#FF3B30] hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}
      </main>

      {/* Modal Importar */}
      {showImportModal && (
        <ImportBookModal
          isOpen={showImportModal}
          onClose={() => setShowImportModal(false)}
          subjects={subjects}
          initialFiles={droppedFiles}
          onImported={() => {
            router.refresh();
            window.location.reload();
          }}
        />
      )}

      {/* Modal Editar Metadatos */}
      {editingBook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            onClick={() => setEditingBook(null)}
          />
          <div className="relative z-10 w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-black/5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#1C1C1E]">
                Editar información del libro
              </h3>
              <button
                type="button"
                onClick={() => setEditingBook(null)}
                className="p-2 rounded-xl text-[#8E8E93] hover:bg-black/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#3A3A3C]">Título</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] text-sm outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#3A3A3C]">Autor</label>
                <input
                  type="text"
                  value={editAuthor}
                  onChange={(e) => setEditAuthor(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] text-sm outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#3A3A3C]">Materia</label>
                <select
                  value={editSubjectId}
                  onChange={(e) => setEditSubjectId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] text-sm outline-none"
                >
                  <option value="">Sin materia</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.emoji} {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#3A3A3C]">Colección</label>
                <input
                  type="text"
                  value={editCollection}
                  onChange={(e) => setEditCollection(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] text-sm outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingBook(null)}
                className="min-h-[44px] px-4 rounded-2xl text-sm font-medium text-[#3A3A3C] hover:bg-black/5"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isPending || !editTitle.trim()}
                onClick={handleSaveEdit}
                className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] text-white text-sm font-semibold inline-flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>Guardar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Confirmar Eliminación */}
      <ConfirmModal
        isOpen={Boolean(bookToDelete)}
        onClose={() => !isDeleting && setBookToDelete(null)}
        onConfirm={handleConfirmDelete}
        title="Eliminar libro de tu biblioteca"
        message={`¿Seguro que deseas eliminar "${bookToDelete?.title}"? Se borrarán también sus subrayados, marcadores y la copia almacenada.`}
        confirmText="Eliminar libro"
        isDestructive
        isLoading={isDeleting}
      />
    </div>
  );
}
