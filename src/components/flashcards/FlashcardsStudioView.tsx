"use client";

import { useMemo, useState } from "react";
import {
  Layers,
  Plus,
  Sparkles,
  Play,
  Shuffle,
  Search,
  Star,
  Pencil,
  Copy,
  Trash2,
  FolderPlus,
  RotateCw,
  CheckCircle2,
  Clock,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  FLASHCARD_PASTEL_KEYS,
  FLASHCARD_PASTELS,
  FlashcardPastelKey,
  getFlashcardStatus,
  getPastelTheme,
  isFlashcardDue,
  parseFlashcardTags,
} from "@/lib/flashcards";
import { normalizeInlineLatexSymbols } from "@/lib/rich-text";
import {
  deleteFlashcardDeckAction,
  deleteFlashcardItemAction,
  duplicateFlashcardItemAction,
  toggleFlashcardFavoriteAction,
} from "@/server/actions";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import {
  FlashcardFormModal,
  StudioDeckSummary,
  StudioFlashcard,
  StudioSubjectOption,
} from "./FlashcardFormModal";
import { DeckFormModal } from "./DeckFormModal";
import { AiFlashcardGeneratorModal } from "./AiFlashcardGeneratorModal";
import { FlashcardStudyOverlay, StudyMode } from "./FlashcardStudyOverlay";

interface FlashcardsStudioViewProps {
  initialData: {
    decks: StudioDeckSummary[];
    cards: StudioFlashcard[];
    subjects: StudioSubjectOption[];
    stats: {
      total: number;
      dueToday: number;
      mastered: number;
      learning: number;
      favorites: number;
    };
    todayIso: string;
  };
}

export function FlashcardsStudioView({ initialData }: FlashcardsStudioViewProps) {
  const [decks, setDecks] = useState<StudioDeckSummary[]>(initialData.decks);
  const [cards, setCards] = useState<StudioFlashcard[]>(initialData.cards);
  const subjects = initialData.subjects;
  const todayIso = initialData.todayIso;

  // Filtros
  const [statusFilter, setStatusFilter] = useState<"ALL" | "DUE" | "FAVORITES" | "MASTERED">("ALL");
  const [subjectFilter, setSubjectFilter] = useState<string>("ALL"); // "ALL" | "NONE" | subjectId
  const [deckFilter, setDeckFilter] = useState<string>("ALL"); // "ALL" | deckId
  const [colorFilter, setColorFilter] = useState<FlashcardPastelKey | "ALL">("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Flip preview en tarjetas de la grilla
  const [flippedPreviewIds, setFlippedPreviewIds] = useState<Record<string, boolean>>({});

  // Modales
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<StudioFlashcard | null>(null);
  const [deckModalOpen, setDeckModalOpen] = useState(false);
  const [editingDeck, setEditingDeck] = useState<StudioDeckSummary | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);

  // Estudio inmersivo
  const [studyOpen, setStudyOpen] = useState(false);
  const [studyMode, setStudyMode] = useState<StudyMode>("spaced");
  const [studyCards, setStudyCards] = useState<StudioFlashcard[]>([]);
  const [studyTitle, setStudyTitle] = useState<string | undefined>(undefined);

  // Confirmación de borrado
  const [confirmTarget, setConfirmTarget] = useState<
    | { kind: "card"; item: StudioFlashcard }
    | { kind: "deck"; item: StudioDeckSummary }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  // Métricas en tiempo real
  const liveStats = useMemo(() => {
    const dueToday = cards.filter((c) => isFlashcardDue(c, todayIso)).length;
    const mastered = cards.filter((c) => c.mastered && !isFlashcardDue(c, todayIso)).length;
    const favorites = cards.filter((c) => c.isFavorite).length;
    return {
      total: cards.length,
      dueToday,
      mastered,
      favorites,
    };
  }, [cards, todayIso]);

  // Tarjetas filtradas
  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cards.filter((card) => {
      if (statusFilter === "DUE" && !isFlashcardDue(card, todayIso)) return false;
      if (statusFilter === "FAVORITES" && !card.isFavorite) return false;
      if (statusFilter === "MASTERED" && getFlashcardStatus(card, todayIso) !== "MASTERED") {
        return false;
      }

      if (subjectFilter === "NONE" && card.subjectId !== null) return false;
      if (subjectFilter !== "ALL" && subjectFilter !== "NONE" && card.subjectId !== subjectFilter) {
        return false;
      }

      if (deckFilter !== "ALL" && card.deckId !== deckFilter) return false;
      if (colorFilter !== "ALL" && card.color !== colorFilter) return false;

      if (q) {
        const haystack = [
          card.front,
          card.back,
          card.hint || "",
          parseFlashcardTags(card.tagsJson).join(" "),
          card.subject?.name || "",
          card.deck?.title || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [cards, statusFilter, subjectFilter, deckFilter, colorFilter, searchQuery, todayIso]);

  const filteredDueCards = useMemo(
    () => filteredCards.filter((c) => isFlashcardDue(c, todayIso)),
    [filteredCards, todayIso]
  );

  const deckCounts = useMemo(() => {
    const map: Record<string, { total: number; due: number }> = {};
    for (const c of cards) {
      if (!c.deckId) continue;
      if (!map[c.deckId]) map[c.deckId] = { total: 0, due: 0 };
      map[c.deckId].total += 1;
      if (isFlashcardDue(c, todayIso)) map[c.deckId].due += 1;
    }
    return map;
  }, [cards, todayIso]);

  const startStudySession = (
    targetCards: StudioFlashcard[],
    mode: StudyMode,
    sessionTitle?: string
  ) => {
    setStudyCards(targetCards);
    setStudyMode(mode);
    setStudyTitle(sessionTitle);
    setStudyOpen(true);
  };

  const handleCardSaved = (saved: StudioFlashcard, isEdit: boolean) => {
    setCards((prev) =>
      isEdit ? prev.map((c) => (c.id === saved.id ? saved : c)) : [saved, ...prev]
    );
    showToast(isEdit ? "Flashcard actualizada" : "Flashcard creada");
  };

  const handleDeckSaved = (saved: StudioDeckSummary, isEdit: boolean) => {
    setDecks((prev) =>
      isEdit ? prev.map((d) => (d.id === saved.id ? saved : d)) : [saved, ...prev]
    );
    if (isEdit) {
      setCards((prev) =>
        prev.map((c) =>
          c.deckId === saved.id
            ? {
                ...c,
                deck: {
                  id: saved.id,
                  title: saved.title,
                  emoji: saved.emoji,
                  color: saved.color,
                },
              }
            : c
        )
      );
    }
    showToast(isEdit ? "Mazo actualizado" : "Mazo creado");
  };

  const handleDuplicateCard = async (cardId: string) => {
    const res = await duplicateFlashcardItemAction(cardId);
    if (res.success) {
      setCards((prev) => [res.data as StudioFlashcard, ...prev]);
      showToast("Flashcard duplicada");
    } else {
      showToast(res.error);
    }
  };

  const handleToggleFavorite = async (cardId: string) => {
    const res = await toggleFlashcardFavoriteAction(cardId);
    if (res.success) {
      const updated = res.data as StudioFlashcard;
      setCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmTarget) return;
    setDeleting(true);
    if (confirmTarget.kind === "card") {
      const res = await deleteFlashcardItemAction(confirmTarget.item.id);
      if (res.success) {
        setCards((prev) => prev.filter((c) => c.id !== confirmTarget.item.id));
        showToast("Flashcard eliminada");
      } else {
        showToast(res.error);
      }
    } else {
      const targetDeckId = confirmTarget.item.id;
      const res = await deleteFlashcardDeckAction(targetDeckId, { deleteCards: false });
      if (res.success) {
        setDecks((prev) => prev.filter((d) => d.id !== targetDeckId));
        setCards((prev) =>
          prev.map((c) => (c.deckId === targetDeckId ? { ...c, deckId: null, deck: null } : c))
        );
        if (deckFilter === targetDeckId) setDeckFilter("ALL");
        showToast("Mazo eliminado (tarjetas movidas a Bandeja general)");
      } else {
        showToast(res.error);
      }
    }
    setDeleting(false);
    setConfirmTarget(null);
  };

  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-150">
      {/* 1. Cabecera Hero + Botones de Acción */}
      <header className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#007AFF] uppercase tracking-wider">
              <Layers className="w-3.5 h-3.5" />
              <span>Estudio Independiente</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#1C1C1E] tracking-tight">
              Flashcards
            </h1>
            <p className="text-xs sm:text-sm text-[#636366]">
              Tarjetas pastel con colores personalizables, mazos y asociación opcional a materias.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={filteredCards.length === 0}
              onClick={() =>
                startStudySession(
                  filteredDueCards.length > 0 ? filteredDueCards : filteredCards,
                  filteredDueCards.length > 0 ? "spaced" : "free",
                  deckFilter !== "ALL"
                    ? decks.find((d) => d.id === deckFilter)?.title
                    : undefined
                )
              }
              className="min-h-[44px] px-4 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-2 shadow-xs transition-transform active:scale-95 disabled:opacity-40"
            >
              <Play className="w-4 h-4" />
              <span>
                {filteredDueCards.length > 0
                  ? `Repasar (${filteredDueCards.length})`
                  : "Empezar repaso"}
              </span>
            </button>

            <button
              type="button"
              disabled={filteredCards.length === 0}
              onClick={() =>
                startStudySession(filteredCards, "free", "Estudio libre aleatorio")
              }
              className="min-h-[44px] px-4 rounded-2xl bg-white border border-black/10 text-[#1C1C1E] hover:bg-black/5 text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs disabled:opacity-40"
            >
              <Shuffle className="w-3.5 h-3.5 text-[#5856D6]" />
              <span>Estudio libre</span>
            </button>

            <button
              type="button"
              onClick={() => setAiModalOpen(true)}
              className="min-h-[44px] px-4 rounded-2xl bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] hover:bg-[#EDE9FE] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Generar con Gemini</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingDeck(null);
                setDeckModalOpen(true);
              }}
              className="min-h-[44px] px-4 rounded-2xl bg-white border border-black/10 text-[#1C1C1E] hover:bg-black/5 text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#007AFF]" />
              <span>Nuevo mazo</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingCard(null);
                setCardModalOpen(true);
              }}
              className="min-h-[44px] px-4 rounded-2xl bg-[#1C1C1E] hover:bg-black text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Nueva flashcard</span>
            </button>
          </div>
        </div>

        {/* Métricas discretas */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-white rounded-2xl p-3.5 border border-black/5 shadow-2xs">
            <p className="text-[11px] font-semibold text-[#8E8E93] uppercase tracking-wider">
              Pendientes hoy
            </p>
            <p className="text-xl sm:text-2xl font-bold text-[#007AFF] mt-0.5 tabular-nums">
              {liveStats.dueToday}
            </p>
          </div>
          <div className="bg-white rounded-2xl p-3.5 border border-black/5 shadow-2xs">
            <p className="text-[11px] font-semibold text-[#8E8E93] uppercase tracking-wider">
              Dominadas
            </p>
            <p className="text-xl sm:text-2xl font-bold text-[#34C759] mt-0.5 tabular-nums">
              {liveStats.mastered}
            </p>
          </div>
          <div className="bg-white rounded-2xl p-3.5 border border-black/5 shadow-2xs">
            <p className="text-[11px] font-semibold text-[#8E8E93] uppercase tracking-wider">
              Total
            </p>
            <p className="text-xl sm:text-2xl font-bold text-[#1C1C1E] mt-0.5 tabular-nums">
              {liveStats.total}
            </p>
          </div>
        </div>
      </header>

      {/* 2. Estante de Mazos */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93]">
            Mazos ({decks.length})
          </span>
        </div>

        <div className="flex items-stretch gap-3 overflow-x-auto pb-2">
          <button
            type="button"
            onClick={() => setDeckFilter("ALL")}
            className={`min-w-[140px] rounded-2xl p-3.5 border text-left transition-all shrink-0 flex flex-col justify-between ${
              deckFilter === "ALL"
                ? "bg-[#1C1C1E] text-white border-[#1C1C1E] shadow-sm"
                : "bg-white text-[#1C1C1E] border-black/5 hover:border-black/15"
            }`}
          >
            <span className="text-lg">📚</span>
            <div className="mt-2">
              <p className="text-xs font-bold">Todas</p>
              <p className={`text-[11px] ${deckFilter === "ALL" ? "text-white/75" : "text-[#8E8E93]"}`}>
                {cards.length} {cards.length === 1 ? "tarjeta" : "tarjetas"}
              </p>
            </div>
          </button>

          {decks.map((deck) => {
            const theme = getPastelTheme(deck.color);
            const active = deckFilter === deck.id;
            const counts = deckCounts[deck.id] || { total: deck._count?.cards || 0, due: 0 };

            return (
              <div
                key={deck.id}
                onClick={() => setDeckFilter(active ? "ALL" : deck.id)}
                role="button"
                tabIndex={0}
                className={`min-w-[210px] max-w-[240px] rounded-2xl p-3.5 border text-left transition-all cursor-pointer shrink-0 flex flex-col justify-between gap-2 ${
                  active ? "ring-2 ring-[#007AFF] shadow-sm" : "hover:shadow-xs"
                }`}
                style={{
                  backgroundColor: theme.bg,
                  borderColor: theme.border,
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-base shrink-0"
                    style={{ backgroundColor: theme.surface }}
                  >
                    {deck.emoji}
                  </span>
                  <div
                    className="flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDeck(deck);
                        setDeckModalOpen(true);
                      }}
                      className="p-1.5 rounded-lg text-[#636366] hover:bg-black/5 hover:text-[#1C1C1E]"
                      aria-label={`Editar mazo ${deck.title}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget({ kind: "deck", item: deck })}
                      className="p-1.5 rounded-lg text-[#636366] hover:bg-[#FF3B30]/10 hover:text-[#D70015]"
                      aria-label={`Eliminar mazo ${deck.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <p className="text-xs font-bold text-[#1C1C1E] truncate">{deck.title}</p>
                  <p className="text-[11px] text-[#636366] truncate">
                    {deck.subject ? `${deck.subject.emoji} ${deck.subject.name}` : "✨ General"}
                  </p>
                </div>

                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span style={{ color: theme.accent }}>
                    {counts.total} {counts.total === 1 ? "tarjeta" : "tarjetas"}
                  </span>
                  {counts.due > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-white/80 text-[#007AFF]">
                      {counts.due} hoy
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Barra de Filtros y Buscador */}
      <section className="bg-white rounded-3xl p-4 border border-black/5 shadow-2xs space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Segmented Control de Estado */}
          <div className="segmented-control inline-flex items-center gap-1 overflow-x-auto">
            {(
              [
                { key: "ALL", label: "Todas" },
                { key: "DUE", label: "Hoy" },
                { key: "FAVORITES", label: "Favoritas" },
                { key: "MASTERED", label: "Dominadas" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                  statusFilter === tab.key
                    ? "bg-white text-[#1C1C1E] shadow-2xs"
                    : "text-[#636366] hover:text-[#1C1C1E]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Buscador */}
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#8E8E93] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar pregunta, respuesta o etiqueta..."
              className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-[#F2F2F7] text-xs text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/25"
            />
          </div>
        </div>

        {/* Filtro por Materia (incluye Sin materia) y Colores Pastel */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-black/5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            <button
              type="button"
              onClick={() => setSubjectFilter("ALL")}
              className={`min-h-[32px] px-3 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors ${
                subjectFilter === "ALL"
                  ? "bg-[#007AFF] text-white border-[#007AFF]"
                  : "bg-[#F2F2F7] text-[#3A3A3C] border-transparent hover:bg-black/5"
              }`}
            >
              Todas las materias
            </button>
            <button
              type="button"
              onClick={() => setSubjectFilter("NONE")}
              className={`min-h-[32px] px-3 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors ${
                subjectFilter === "NONE"
                  ? "bg-[#007AFF] text-white border-[#007AFF]"
                  : "bg-[#F2F2F7] text-[#3A3A3C] border-transparent hover:bg-black/5"
              }`}
            >
              ✨ Sin materia
            </button>
            {subjects.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setSubjectFilter(subjectFilter === sub.id ? "ALL" : sub.id)}
                className={`min-h-[32px] px-3 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors ${
                  subjectFilter === sub.id
                    ? "bg-[#007AFF] text-white border-[#007AFF]"
                    : "bg-[#F2F2F7] text-[#3A3A3C] border-transparent hover:bg-black/5"
                }`}
              >
                {sub.emoji} {sub.name}
              </button>
            ))}
          </div>

          {/* Dots de Filtro Pastel */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] font-semibold text-[#8E8E93] mr-1">Color:</span>
            {FLASHCARD_PASTEL_KEYS.map((key) => {
              const t = FLASHCARD_PASTELS[key];
              const active = colorFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  title={`Filtrar por ${t.label}`}
                  aria-label={`Filtrar color ${t.label}`}
                  onClick={() => setColorFilter(active ? "ALL" : key)}
                  className={`w-6 h-6 rounded-full border transition-transform ${
                    active ? "ring-2 ring-[#007AFF] ring-offset-1 scale-110" : "hover:scale-110"
                  }`}
                  style={{
                    backgroundColor: t.swatch,
                    borderColor: "rgba(0,0,0,0.12)",
                  }}
                />
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. Cuadrícula de Flashcards Pastel */}
      {filteredCards.length === 0 ? (
        <div className="bg-white rounded-3xl p-10 text-center border border-black/5 shadow-2xs space-y-4">
          <div className="w-14 h-14 rounded-3xl bg-[#EFF6FF] text-[#007AFF] flex items-center justify-center mx-auto">
            <Layers className="w-7 h-7" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-base font-bold text-[#1C1C1E]">
              {cards.length === 0
                ? "Tu estudio de Flashcards está listo"
                : "No hay tarjetas con esos filtros"}
            </h3>
            <p className="text-xs text-[#636366]">
              {cards.length === 0
                ? "Crea tarjetas con tus colores pastel favoritos, organízalas en mazos o déjalas libres sin materia."
                : "Prueba limpiar los filtros de materia, color o búsqueda."}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2.5">
            {cards.length === 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => setAiModalOpen(true)}
                  className="min-h-[44px] px-4 rounded-2xl bg-[#F5F3FF] text-[#6D28D9] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Generar con Gemini</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingCard(null);
                    setCardModalOpen(true);
                  }}
                  className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Crear primera flashcard</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("ALL");
                  setSubjectFilter("ALL");
                  setDeckFilter("ALL");
                  setColorFilter("ALL");
                  setSearchQuery("");
                }}
                className="min-h-[44px] px-5 rounded-2xl bg-[#F2F2F7] text-[#1C1C1E] text-xs font-semibold"
              >
                Limpiar filtros
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredCards.map((card) => {
            const theme = getPastelTheme(card.color);
            const status = getFlashcardStatus(card, todayIso);
            const isFlipped = Boolean(flippedPreviewIds[card.id]);
            const tags = parseFlashcardTags(card.tagsJson);

            return (
              <article
                key={card.id}
                data-testid={`flashcard-tile-${card.id}`}
                className="rounded-3xl border p-4 sm:p-5 flex flex-col justify-between gap-3 transition-all hover:shadow-md min-h-[210px]"
                style={{
                  backgroundColor: theme.bg,
                  borderColor: theme.border,
                }}
              >
                {/* Header de tarjeta */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    <span
                      className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full truncate max-w-[160px]"
                      style={{
                        backgroundColor: theme.surface,
                        color: theme.accent,
                      }}
                    >
                      {card.subject
                        ? `${card.subject.emoji} ${card.subject.name}`
                        : "✨ General"}
                    </span>
                    {card.deck && (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-white/75 text-[#636366] truncate max-w-[130px]">
                        {card.deck.emoji} {card.deck.title}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleFavorite(card.id)}
                    aria-label={card.isFavorite ? "Quitar de favoritas" : "Marcar favorita"}
                    className={`p-1.5 rounded-full transition-colors shrink-0 ${
                      card.isFavorite
                        ? "text-[#FF9500] bg-white/80"
                        : "text-[#8E8E93] hover:text-[#FF9500]"
                    }`}
                  >
                    <Star
                      className="w-4 h-4"
                      fill={card.isFavorite ? "currentColor" : "none"}
                    />
                  </button>
                </div>

                {/* Contenido Frente / Reverso al tocar */}
                <div
                  onClick={() =>
                    setFlippedPreviewIds((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
                  }
                  role="button"
                  tabIndex={0}
                  className="flex-1 py-1 cursor-pointer space-y-2"
                >
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
                    <span style={{ color: theme.accent }}>
                      {isFlipped ? "Reverso" : "Frente"}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#8E8E93]">
                      <RotateCw className="w-3 h-3" />
                      <span>Toca para girar</span>
                    </span>
                  </div>

                  <div className="text-sm font-semibold text-[#1C1C1E] leading-relaxed prose prose-sm max-w-none line-clamp-5">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {normalizeInlineLatexSymbols(isFlipped ? card.back : card.front)}
                    </ReactMarkdown>
                  </div>

                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-white/70 text-[#636366]"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Footer con estado y acciones */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-black/5">
                  <span
                    className={`text-[11px] font-semibold inline-flex items-center gap-1 ${
                      status === "DUE"
                        ? "text-[#007AFF]"
                        : status === "MASTERED"
                        ? "text-[#1E7E34]"
                        : "text-[#636366]"
                    }`}
                  >
                    {status === "MASTERED" ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Clock className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {status === "DUE"
                        ? "Repasar hoy"
                        : status === "MASTERED"
                        ? "Dominada"
                        : `Próx: ${card.nextReviewDate}`}
                    </span>
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCard(card);
                        setCardModalOpen(true);
                      }}
                      className="p-2 rounded-xl text-[#636366] hover:bg-black/5 hover:text-[#1C1C1E]"
                      title="Editar"
                      aria-label="Editar flashcard"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicateCard(card.id)}
                      className="p-2 rounded-xl text-[#636366] hover:bg-black/5 hover:text-[#1C1C1E]"
                      title="Duplicar"
                      aria-label="Duplicar flashcard"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget({ kind: "card", item: card })}
                      className="p-2 rounded-xl text-[#636366] hover:bg-[#FF3B30]/10 hover:text-[#D70015]"
                      title="Eliminar"
                      aria-label="Eliminar flashcard"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modales */}
      <FlashcardFormModal
        isOpen={cardModalOpen}
        onClose={() => setCardModalOpen(false)}
        subjects={subjects}
        decks={decks}
        initialCard={editingCard}
        defaultDeckId={deckFilter !== "ALL" ? deckFilter : null}
        defaultSubjectId={
          subjectFilter !== "ALL" && subjectFilter !== "NONE" ? subjectFilter : null
        }
        onSaved={handleCardSaved}
      />

      <DeckFormModal
        isOpen={deckModalOpen}
        onClose={() => setDeckModalOpen(false)}
        subjects={subjects}
        initialDeck={editingDeck}
        onSaved={handleDeckSaved}
      />

      <AiFlashcardGeneratorModal
        isOpen={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        subjects={subjects}
        decks={decks}
        defaultDeckId={deckFilter !== "ALL" ? deckFilter : null}
        defaultSubjectId={
          subjectFilter !== "ALL" && subjectFilter !== "NONE" ? subjectFilter : null
        }
        onGenerated={(newCards, usedAI) => {
          setCards((prev) => [...newCards, ...prev]);
          showToast(
            `${newCards.length} flashcards creadas ${
              usedAI ? "con Gemini AI" : "en modo básico"
            }`
          );
        }}
      />

      <FlashcardStudyOverlay
        isOpen={studyOpen}
        onClose={() => setStudyOpen(false)}
        cards={studyCards}
        mode={studyMode}
        todayIso={todayIso}
        title={studyTitle}
        onCardUpdated={(updated) => {
          setCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        }}
      />

      <ConfirmModal
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        onConfirm={handleConfirmDelete}
        isLoading={deleting}
        title={
          confirmTarget?.kind === "deck" ? "Eliminar mazo" : "Eliminar flashcard"
        }
        message={
          confirmTarget?.kind === "deck"
            ? `¿Seguro que deseas eliminar el mazo "${confirmTarget.item.title}"? Sus tarjetas permanecerán seguras en tu bandeja general.`
            : "¿Seguro que deseas eliminar esta flashcard? Esta acción no se puede deshacer."
        }
      />

      {toast && (
        <div className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-[#1C1C1E] text-white text-xs font-semibold shadow-lg animate-in fade-in slide-in-from-bottom-2">
          {toast}
        </div>
      )}
    </div>
  );
}
