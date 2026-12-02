"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,
  Trash2,
  Edit2,
  Eye,
  EyeOff,
  Zap,
  Check,
  X,
  FileText,
  Loader2,
} from "lucide-react";
import {
  createFlashcardAction,
  updateFlashcardAction,
  deleteFlashcardAction,
  reviewStandaloneFlashcardAction,
} from "@/server/actions";
import { getTodayIsoDate, SpacedOutcome } from "@/lib/spaced-repetition";
import { SpacedReviewModal, DueFlashcardItem } from "../home/SpacedReviewModal";

export interface SubjectFlashcardItem {
  id: string;
  subjectId: string;
  noteId: string | null;
  topic: string | null;
  question: string;
  answer: string;
  proximaFechaRepaso: string;
  intervaloEnDias: number;
  note?: { id: string; title: string } | null;
}

interface SubjectFlashcardsTabProps {
  subject: {
    id: string;
    name: string;
    emoji: string;
    color: string;
  };
  flashcards: SubjectFlashcardItem[];
  notes: Array<{ id: string; title: string }>;
}

export function SubjectFlashcardsTab({
  subject,
  flashcards,
  notes,
}: SubjectFlashcardsTabProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [topic, setTopic] = useState("");
  const [noteId, setNoteId] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [isReviewOpen, setIsReviewOpen] = useState(false);

  const todayIso = getTodayIsoDate();
  const dueCards: DueFlashcardItem[] = flashcards
    .filter((c) => c.proximaFechaRepaso <= todayIso)
    .map((c) => ({
      id: c.id,
      noteId: c.noteId || "",
      noteTitle: c.note?.title || c.topic || "Tarjeta de materia",
      subjectId: subject.id,
      subjectName: subject.name,
      subjectEmoji: subject.emoji,
      subjectColor: subject.color,
      question: c.question,
      answer: c.answer,
      proxima_fecha_repaso: c.proximaFechaRepaso,
      intervalo_en_dias: c.intervaloEnDias,
    }));

  const resetForm = () => {
    setTopic("");
    setNoteId("");
    setQuestion("");
    setAnswer("");
    setIsAdding(false);
    setEditingId(null);
  };

  const handleStartEdit = (card: SubjectFlashcardItem) => {
    setEditingId(card.id);
    setTopic(card.topic || "");
    setNoteId(card.noteId || "");
    setQuestion(card.question);
    setAnswer(card.answer);
    setIsAdding(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || !answer.trim()) return;

    startTransition(async () => {
      if (editingId) {
        const res = await updateFlashcardAction(editingId, {
          topic: topic.trim() || null,
          noteId: noteId || null,
          question: question.trim(),
          answer: answer.trim(),
        });
        if (res.success) {
          resetForm();
          router.refresh();
        }
      } else {
        const res = await createFlashcardAction({
          subjectId: subject.id,
          noteId: noteId || null,
          topic: topic.trim() || undefined,
          question: question.trim(),
          answer: answer.trim(),
        });
        if (res.success && res.data) {
          try {
            const backupKey = `misapuntesu_flashcards_${subject.id}`;
            const prev = JSON.parse(localStorage.getItem(backupKey) || "[]");
            localStorage.setItem(
              backupKey,
              JSON.stringify([res.data, ...(Array.isArray(prev) ? prev : [])].slice(0, 100))
            );
          } catch {
            // ignore storage errors
          }
          resetForm();
          router.refresh();
        }
      }
    });
  };

  const handleReviewInline = (cardId: string, outcome: SpacedOutcome) => {
    startTransition(async () => {
      await reviewStandaloneFlashcardAction(cardId, outcome);
      router.refresh();
    });
  };

  const handleDelete = (cardId: string) => {
    startTransition(async () => {
      await deleteFlashcardAction(cardId);
      router.refresh();
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93]">
            Tarjetas de {subject.name} ({flashcards.length})
          </span>
          <p className="text-[11px] text-[#8E8E93]">
            Crea tus propias preguntas y respuestas cuando quieras · {dueCards.length} pendientes hoy
          </p>
        </div>

        <div className="flex items-center gap-2">
          {dueCards.length > 0 && (
            <button
              type="button"
              onClick={() => setIsReviewOpen(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#1C1C1E] text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-black transition-colors"
            >
              <Zap className="w-3.5 h-3.5 text-amber-300" />
              <span>Repasar pendientes ({dueCards.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (isAdding) {
                resetForm();
              } else {
                setIsAdding(true);
              }
            }}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#007AFF] text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-[#0062CC] transition-colors shadow-xs"
          >
            {isAdding ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{isAdding ? "Cancelar" : "Nueva tarjeta"}</span>
          </button>
        </div>
      </div>

      {isAdding && (
        <form
          onSubmit={handleSubmit}
          className="apple-card p-4 sm:p-5 rounded-3xl border border-black/10 bg-white space-y-3 animate-in fade-in duration-150"
        >
          <h4 className="text-xs sm:text-sm font-bold text-[#1C1C1E]">
            {editingId ? "Editar tarjeta" : "Crear tarjeta manual"}
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#8E8E93]">
                Tema o grupo (opcional)
              </label>
              <input
                type="text"
                placeholder="Ej. Parcial 1, Conceptos clave..."
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#F2F2F7] text-xs sm:text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#8E8E93]">
                Apunte relacionado (opcional)
              </label>
              <select
                value={noteId}
                onChange={(e) => setNoteId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#F2F2F7] text-xs sm:text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
              >
                <option value="">Sin apunte vinculado</option>
                {notes.map((n) => (
                  <option key={n.id} value={n.id}>
                    📝 {n.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#8E8E93]">Pregunta</label>
            <input
              type="text"
              required
              autoFocus
              placeholder="Escribe tu pregunta..."
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#8E8E93]">Respuesta</label>
            <textarea
              rows={3}
              required
              placeholder="Escribe la respuesta correcta..."
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20 resize-y"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={resetForm}
              className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-[#8E8E93] hover:bg-black/5"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#007AFF] hover:bg-[#0062CC] text-white text-xs font-semibold flex items-center gap-1.5"
            >
              {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>{editingId ? "Guardar cambios" : "Guardar tarjeta"}</span>
            </button>
          </div>
        </form>
      )}

      {flashcards.length === 0 ? (
        <div className="apple-card p-8 rounded-3xl text-center text-xs text-[#8E8E93] border border-black/5 space-y-2">
          <Zap className="w-8 h-8 text-[#007AFF] mx-auto opacity-50" />
          <p className="font-semibold text-[#1C1C1E]">Sin tarjetas en esta materia todavía</p>
          <p>Pulsa &quot;Nueva tarjeta&quot; para crear tus propias preguntas de repaso espaciado.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {flashcards.map((card) => {
            const isRevealed = Boolean(revealed[card.id]);
            const isDue = card.proximaFechaRepaso <= todayIso;

            return (
              <div
                key={card.id}
                className="apple-card p-4 sm:p-5 rounded-3xl border border-black/5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {card.topic && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#F2F2F7] text-[#1C1C1E] font-semibold">
                        {card.topic}
                      </span>
                    )}
                    {card.note && (
                      <Link
                        href={`/subjects/${subject.id}/notes/${card.note.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-50 text-[#007AFF] font-semibold hover:underline"
                      >
                        <FileText className="w-3 h-3" />
                        <span>{card.note.title}</span>
                      </Link>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-full font-semibold ${
                        isDue
                          ? "bg-amber-50 text-amber-700 border border-amber-200"
                          : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {isDue ? "Para repasar hoy" : `Próximo: ${card.proximaFechaRepaso}`} · {card.intervaloEnDias}d
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setRevealed((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
                      }
                      className="p-1.5 rounded-xl text-[#007AFF] hover:bg-blue-50"
                      title={isRevealed ? "Ocultar respuesta" : "Revelar respuesta"}
                    >
                      {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartEdit(card)}
                      className="p-1.5 rounded-xl text-[#8E8E93] hover:text-[#1C1C1E] hover:bg-black/5"
                      title="Editar tarjeta"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(card.id)}
                      className="p-1.5 rounded-xl text-[#8E8E93] hover:text-red-500 hover:bg-red-50"
                      title="Eliminar tarjeta"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <p className="text-sm sm:text-base font-bold text-[#1C1C1E]">{card.question}</p>

                <div
                  onClick={() =>
                    setRevealed((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
                  }
                  className={`p-3.5 rounded-2xl cursor-pointer transition-all relative select-none ${
                    isRevealed
                      ? "bg-[#F2F2F7] text-[#1C1C1E]"
                      : "bg-[#E5E5EA]/80 text-transparent hover:bg-[#E5E5EA]"
                  }`}
                >
                  <p className={`text-xs sm:text-sm leading-relaxed ${!isRevealed ? "blur-xs" : ""}`}>
                    {card.answer}
                  </p>
                  {!isRevealed && (
                    <div className="absolute inset-0 flex items-center justify-center text-xs font-bold text-[#007AFF] bg-white/40 rounded-2xl">
                      Toca para ver la respuesta
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleReviewInline(card.id, "forgot")}
                    className="min-h-[40px] px-2.5 py-2 rounded-xl font-semibold bg-[#FF3B30]/10 hover:bg-[#FF3B30]/15 text-[#D70015] transition-all active:scale-95"
                  >
                    No me acordé
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleReviewInline(card.id, "hesitated")}
                    className="min-h-[40px] px-2.5 py-2 rounded-xl font-semibold bg-[#FF9500]/12 hover:bg-[#FF9500]/20 text-[#B25E00] transition-all active:scale-95"
                  >
                    Dudé
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleReviewInline(card.id, "knew")}
                    className="min-h-[40px] px-2.5 py-2 rounded-xl font-semibold bg-[#34C759]/12 hover:bg-[#34C759]/20 text-[#1E7E34] transition-all active:scale-95"
                  >
                    Lo sabía
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <SpacedReviewModal
        cards={dueCards}
        isOpen={isReviewOpen}
        onClose={() => {
          setIsReviewOpen(false);
          router.refresh();
        }}
        onCardReviewed={() => {
          router.refresh();
        }}
      />
    </div>
  );
}
