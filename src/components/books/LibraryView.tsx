"use client";

import { useState, useMemo, useTransition, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Plus,
  Search,
  LayoutGrid,
  List as ListIcon,
  Library,
  Star,
  Trash2,
  Edit3,
  Check,
  X,
} from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { ImportBookModal } from "./ImportBookModal";
import {
  BookVolume3D,
  BookShelfLabel,
  BookSpine3D,
  PhysicalShelfPlank,
  EmptyShelfBookSlot,
} from "./BookVolume3D";
import {
  chunkBooksIntoShelves,
  groupBooksForShelves,
  type LibraryViewMode,
  type ShelfFinish,
  type ShelfGroupBy,
} from "@/lib/books/shelf-layout";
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

export function LibraryView({ initialBooks, subjects }: LibraryViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [books, setBooks] = useState<LibraryBookItem[]>(initialBooks);
  const [searchQuery, setSearchQuery] = useState("");
  const [formatFilter, setFormatFilter] = useState<string>("ALL");
  const [subjectFilter, setSubjectFilter] = useState<string>("ALL");
  const [viewMode, setViewMode] = useState<LibraryViewMode>("shelf");
  const [shelfFinish, setShelfFinish] = useState<ShelfFinish>("oak");
  const [groupBy, setGroupBy] = useState<ShelfGroupBy>("none");
  const [perShelfCount, setPerShelfCount] = useState(5);
  const [openingBookId, setOpeningBookId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const savedFinish = localStorage.getItem("misapuntesu_shelf_finish") as ShelfFinish | null;
      if (savedFinish === "gallery" || savedFinish === "oak" || savedFinish === "walnut") {
        setShelfFinish(savedFinish);
      }
      const savedView = localStorage.getItem("misapuntesu_library_view") as LibraryViewMode | null;
      if (savedView === "shelf" || savedView === "spines" || savedView === "list") {
        setViewMode(savedView);
      }
    } catch {
      // Ignore storage failures
    }

    const updateCols = () => {
      const w = window.innerWidth;
      if (w < 640) setPerShelfCount(2);
      else if (w < 768) setPerShelfCount(3);
      else if (w < 1024) setPerShelfCount(4);
      else setPerShelfCount(5);
    };
    updateCols();
    window.addEventListener("resize", updateCols);
    return () => window.removeEventListener("resize", updateCols);
  }, []);

  const handleChangeShelfFinish = (finish: ShelfFinish) => {
    setShelfFinish(finish);
    try {
      localStorage.setItem("misapuntesu_shelf_finish", finish);
    } catch {
      // Ignore
    }
  };

  const handleChangeViewMode = (mode: LibraryViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem("misapuntesu_library_view", mode);
    } catch {
      // Ignore
    }
  };

  const handleOpenBook = (book: LibraryBookItem) => {
    if (openingBookId) return;
    setOpeningBookId(book.id);
    setTimeout(() => {
      router.push(`/books/${book.id}`);
    }, 230);
  };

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

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return books.filter((book) => {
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
  }, [books, searchQuery, formatFilter, subjectFilter]);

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

  const frameCls =
    shelfFinish === "walnut"
      ? "bookcase-frame-walnut"
      : shelfFinish === "gallery"
      ? "bookcase-frame-gallery"
      : "bookcase-frame-oak";

  const backCls =
    shelfFinish === "walnut"
      ? "bookcase-back-walnut"
      : shelfFinish === "gallery"
      ? "bookcase-back-gallery"
      : "bookcase-back-oak";

  return (
    <div
      className="min-h-[calc(100dvh-56px)] flex flex-col bg-[#F2F2F7] pb-16 sm:pb-0"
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

      {/* Cabecera compacta integrada sobre la estantería */}
      <header className="bg-white/85 backdrop-blur-xl border-b border-black/5 px-4 sm:px-6 py-3.5 shrink-0">
        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1C1C1E]">
                Mi Biblioteca
              </h1>
              <p className="text-xs text-[#8E8E93]">
                Estantería universitaria · {books.length}{" "}
                {books.length === 1 ? "libro" : "libros"}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setDroppedFiles([]);
                setShowImportModal(true);
              }}
              className="lg:hidden min-h-[42px] px-4 rounded-2xl bg-[#007AFF] text-white text-sm font-semibold shadow-sm hover:bg-[#0066D6] transition-colors inline-flex items-center gap-1.5 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Importar</span>
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative w-full sm:w-56 lg:flex-none min-w-0">
              <Search className="w-4 h-4 text-[#8E8E93] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar título, autor o materia..."
                className="w-full min-h-[40px] pl-9 pr-3 rounded-2xl bg-[#F2F2F7] text-xs sm:text-sm text-[#1C1C1E] placeholder-[#8E8E93] outline-none focus:ring-2 focus:ring-[#007AFF]/30"
              />
            </div>

            {availableFormats.length > 1 && (
              <select
                value={formatFilter}
                onChange={(e) => setFormatFilter(e.target.value)}
                className="min-h-[40px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-xs font-semibold text-[#3A3A3C] outline-none"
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
              className="min-h-[40px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-xs font-semibold text-[#3A3A3C] outline-none"
            >
              <option value="ALL">Todas las materias</option>
              <option value="NONE">Sin materia</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.emoji} {s.name}
                </option>
              ))}
            </select>

            <select
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as ShelfGroupBy)}
              className="min-h-[40px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-xs font-semibold text-[#3A3A3C] outline-none"
              aria-label="Agrupar repisas"
            >
              <option value="none">Estantería continua</option>
              <option value="subject">Repisas por materia</option>
              <option value="status">Repisas por estado</option>
              <option value="collection">Repisas por colección</option>
            </select>

            {viewMode !== "list" && (
              <div
                className="flex items-center gap-1.5 bg-[#F2F2F7] rounded-2xl px-2.5 py-2 border border-black/5"
                title="Acabado de estantería"
              >
                {(
                  [
                    { id: "oak", label: "Madera Roble", swatch: "#C69963" },
                    { id: "gallery", label: "Blanco Galería", swatch: "#FFFFFF" },
                    { id: "walnut", label: "Madera Nogal", swatch: "#513420" },
                  ] as Array<{ id: ShelfFinish; label: string; swatch: string }>
                ).map((fin) => (
                  <button
                    key={fin.id}
                    type="button"
                    data-testid={`shelf-finish-${fin.id}`}
                    onClick={() => handleChangeShelfFinish(fin.id)}
                    title={fin.label}
                    aria-label={fin.label}
                    className={`w-5 h-5 rounded-full border transition-transform ${
                      shelfFinish === fin.id
                        ? "ring-2 ring-[#007AFF] ring-offset-1 scale-110 border-black/30"
                        : "border-black/20 hover:scale-105"
                    }`}
                    style={{ backgroundColor: fin.swatch }}
                  />
                ))}
              </div>
            )}

            <div className="flex items-center bg-[#F2F2F7] rounded-2xl p-1 border border-black/5">
              <button
                type="button"
                data-testid="view-mode-shelf"
                onClick={() => handleChangeViewMode("shelf")}
                className={`min-w-[34px] min-h-[34px] rounded-xl flex items-center justify-center transition-colors ${
                  viewMode === "shelf"
                    ? "bg-white text-[#1C1C1E] shadow-2xs"
                    : "text-[#8E8E93]"
                }`}
                aria-label="Vista estantería"
                title="Vista estantería"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-testid="view-mode-spines"
                onClick={() => handleChangeViewMode("spines")}
                className={`min-w-[34px] min-h-[34px] rounded-xl flex items-center justify-center transition-colors ${
                  viewMode === "spines"
                    ? "bg-white text-[#1C1C1E] shadow-2xs"
                    : "text-[#8E8E93]"
                }`}
                aria-label="Vista lomos"
                title="Vista lomos"
              >
                <Library className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-testid="view-mode-list"
                onClick={() => handleChangeViewMode("list")}
                className={`min-w-[34px] min-h-[34px] rounded-xl flex items-center justify-center transition-colors ${
                  viewMode === "list"
                    ? "bg-white text-[#1C1C1E] shadow-2xs"
                    : "text-[#8E8E93]"
                }`}
                aria-label="Vista lista"
                title="Vista lista"
              >
                <ListIcon className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setDroppedFiles([]);
                setShowImportModal(true);
              }}
              className="hidden lg:inline-flex min-h-[40px] px-4 rounded-2xl bg-[#007AFF] text-white text-sm font-semibold shadow-sm hover:bg-[#0066D6] transition-colors items-center gap-1.5 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Importar libro</span>
            </button>
          </div>
        </div>
      </header>

      {/* Sección completa de la biblioteca */}
      <main className="flex-1 flex flex-col w-full">
        {viewMode === "list" ? (
          <div className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6">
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
                    ? "Importa libros PDF, EPUB, MOBI, CBZ, Word o Markdown arrastrándolos aquí."
                    : "Prueba cambiando el filtro de formato, materia o búsqueda."}
                </p>
              </div>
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
          </div>
        ) : (
          /* Estantería física a sección completa (cornisa + parales laterales + repisas de madera + zócalo) */
          <div className="flex-1 flex flex-col w-full">
            {/* Cornisa superior */}
            <div className={`h-3.5 sm:h-4 w-full shrink-0 ${frameCls}`} />

            <div className="flex-1 flex w-full min-h-0">
              {/* Paral izquierdo */}
              <div className={`w-3 sm:w-5 shrink-0 ${frameCls}`} />

              {/* Fondo interior de la estantería */}
              <section
                data-testid="physical-bookshelf"
                className={`flex-1 flex flex-col justify-between py-6 sm:py-8 ${backCls} space-y-8`}
              >
                {groupBooksForShelves(filteredBooks, groupBy).map((group) => {
                  const rowSize =
                    viewMode === "spines" ? perShelfCount * 3 : perShelfCount;
                  const baseRows = chunkBooksIntoShelves(group.books, rowSize);
                  const rows: LibraryBookItem[][] = [...baseRows];
                  if (groupBy === "none") {
                    while (rows.length < 3) {
                      rows.push([]);
                    }
                  } else if (rows.length === 0) {
                    rows.push([]);
                  }

                  const ghostRowIndex =
                    groupBy === "none"
                      ? Math.min(
                          rows.length - 1,
                          baseRows.length === 0
                            ? 0
                            : baseRows[baseRows.length - 1].length < rowSize
                            ? baseRows.length - 1
                            : baseRows.length
                        )
                      : -1;

                  return (
                    <div key={group.key} className="space-y-4">
                      {groupBy !== "none" && (
                        <div className="flex items-center gap-2 px-4 sm:px-7">
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/95 border border-black/10 shadow-xs text-xs font-semibold text-[#1C1C1E]">
                            {group.emoji && <span>{group.emoji}</span>}
                            <span>{group.label}</span>
                            <span className="text-[#8E8E93] font-normal">
                              ({group.books.length})
                            </span>
                          </span>
                        </div>
                      )}

                      <div className="space-y-7">
                        {rows.map((rowBooks, rowIdx) => {
                          const showGhost =
                            viewMode === "shelf" &&
                            groupBy === "none" &&
                            rowIdx === ghostRowIndex &&
                            searchQuery.trim() === "";
                          return (
                            <div key={`${group.key}_${rowIdx}`} className="relative">
                              {viewMode === "shelf" ? (
                                <>
                                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-x-5 sm:gap-x-7 px-4 sm:px-8 items-end min-h-[190px] sm:min-h-[225px]">
                                    {rowBooks.map((book, idx) => (
                                      <BookVolume3D
                                        key={book.id}
                                        book={book}
                                        isOpening={openingBookId === book.id}
                                        animIndex={rowIdx * rowSize + idx}
                                        openMenuId={openMenuId}
                                        setOpenMenuId={setOpenMenuId}
                                        onOpen={handleOpenBook}
                                        onToggleFavorite={handleToggleFavorite}
                                        onEdit={handleOpenEdit}
                                        onExportHighlights={handleExportHighlights}
                                        onDelete={setBookToDelete}
                                      />
                                    ))}
                                    {showGhost && (
                                      <EmptyShelfBookSlot
                                        finish={shelfFinish}
                                        onClick={() => {
                                          setDroppedFiles([]);
                                          setShowImportModal(true);
                                        }}
                                      />
                                    )}
                                  </div>
                                  <div className="relative z-10 pointer-events-none -mt-1">
                                    <PhysicalShelfPlank finish={shelfFinish} />
                                  </div>
                                  {rowBooks.length > 0 && (
                                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-x-5 sm:gap-x-7 px-4 sm:px-8 items-start">
                                      {rowBooks.map((book) => (
                                        <BookShelfLabel
                                          key={`${book.id}_lbl`}
                                          book={book}
                                          finish={shelfFinish}
                                          onOpen={handleOpenBook}
                                        />
                                      ))}
                                    </div>
                                  )}
                                </>
                              ) : (
                                <>
                                  <div className="flex flex-wrap items-end justify-start gap-x-1.5 gap-y-4 sm:gap-x-2 px-4 sm:px-8 pt-10 sm:pt-14 min-h-[245px]">
                                    {rowBooks.map((book, idx) => (
                                      <BookSpine3D
                                        key={book.id}
                                        book={book}
                                        isOpening={openingBookId === book.id}
                                        animIndex={rowIdx * rowSize + idx}
                                        onOpen={handleOpenBook}
                                      />
                                    ))}
                                  </div>
                                  <div className="relative z-10 pointer-events-none">
                                    <PhysicalShelfPlank finish={shelfFinish} />
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </section>

              {/* Paral derecho */}
              <div className={`w-3 sm:w-5 shrink-0 ${frameCls}`} />
            </div>

            {/* Zócalo inferior */}
            <div className={`h-5 sm:h-6 w-full shrink-0 ${frameCls}`} />
          </div>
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
