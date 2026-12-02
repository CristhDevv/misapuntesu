"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronDown,
  Clock,
  Calendar,
  FileText,
  Search,
  Layers,
  AudioLines,
  Trash2,
  X,
} from "lucide-react";
import { formatDate } from "@/lib/utils";
import { formatSessionDuration, parseSessionTopics } from "@/lib/sessions";
import { deleteClassSessionAction } from "@/server/actions";

interface SessionDetailViewProps {
  session: {
    id: string;
    subjectId: string;
    title: string;
    date: Date | string;
    durationSeconds: number;
    transcript: string;
    topicsJson: string;
    status: string;
    sourceNoteId: string | null;
    subject: {
      id: string;
      name: string;
      emoji: string;
      color: string;
    };
    sourceNote?: {
      id: string;
      title: string;
    } | null;
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function SessionDetailView({ session }: SessionDetailViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const topics = parseSessionTopics(session.topicsJson);

  const [openTopicIndices, setOpenTopicIndices] = useState<Record<number, boolean>>(() =>
    topics.length > 0 ? { 0: true } : ({} as Record<number, boolean>)
  );
  const [transcriptQuery, setTranscriptQuery] = useState("");

  const toggleTopic = (idx: number) => {
    setOpenTopicIndices((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const handleDelete = () => {
    startTransition(async () => {
      const res = await deleteClassSessionAction(session.id);
      if (res.success) {
        router.push("/sessions");
        router.refresh();
      }
    });
  };

  const cleanQuery = transcriptQuery.trim();
  const matchCount = cleanQuery
    ? (session.transcript.match(new RegExp(escapeRegExp(cleanQuery), "gi")) || []).length
    : 0;

  const renderHighlightedTranscript = () => {
    if (!session.transcript) {
      return (
        <p className="text-xs text-[#8E8E93] italic">
          Esta sesión aún no tiene transcripción disponible.
        </p>
      );
    }

    if (!cleanQuery) {
      return (
        <div className="text-xs sm:text-sm text-[#1C1C1E] leading-relaxed whitespace-pre-wrap">
          {session.transcript}
        </div>
      );
    }

    const regex = new RegExp(`(${escapeRegExp(cleanQuery)})`, "gi");
    const parts = session.transcript.split(regex);
    return (
      <div className="text-xs sm:text-sm text-[#1C1C1E] leading-relaxed whitespace-pre-wrap">
        {parts.map((part, i) =>
          part.toLowerCase() === cleanQuery.toLowerCase() ? (
            <mark
              key={i}
              className="bg-amber-200 text-[#1C1C1E] px-0.5 rounded font-semibold"
            >
              {part}
            </mark>
          ) : (
            <span key={i}>{part}</span>
          )
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-in fade-in duration-150">
      {/* Cabecera */}
      <div
        className="apple-card p-5 sm:p-6 rounded-3xl border border-black/5 space-y-4 relative overflow-hidden"
        style={{
          background: `linear-gradient(135deg, ${session.subject.color}12 0%, #FFFFFF 100%)`,
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/sessions"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#007AFF] hover:underline"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Todas las sesiones</span>
          </Link>

          <div className="flex items-center gap-2">
            <span
              className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                session.status === "TRANSCRIBING"
                  ? "bg-amber-50 text-amber-700 border border-amber-200"
                  : "bg-emerald-50 text-emerald-700 border border-emerald-200"
              }`}
            >
              {session.status === "TRANSCRIBING" ? "Transcribiendo..." : "Lista"}
            </span>
            <button
              type="button"
              onClick={handleDelete}
              disabled={isPending}
              className="p-2 rounded-xl text-[#8E8E93] hover:text-red-500 hover:bg-red-50 transition-colors"
              title="Eliminar sesión"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <Link
            href={`/subjects/${session.subject.id}?tab=sessions`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-white border border-black/5 text-[#1C1C1E] hover:text-[#007AFF]"
          >
            <span>{session.subject.emoji}</span>
            <span>{session.subject.name}</span>
          </Link>

          <h1 className="text-xl sm:text-2xl font-bold text-[#1C1C1E] tracking-tight">
            {session.title}
          </h1>

          <div className="flex flex-wrap items-center gap-4 text-xs text-[#8E8E93]">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              <span>{formatDate(session.date)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              <span>{formatSessionDuration(session.durationSeconds)}</span>
            </span>
            {session.sourceNote && (
              <Link
                href={`/subjects/${session.subject.id}/notes/${session.sourceNote.id}`}
                className="inline-flex items-center gap-1.5 text-[#007AFF] font-semibold hover:underline"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Apunte vinculado: {session.sourceNote.title}</span>
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* 1. Temas desglosados (Acordeón) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93] flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#007AFF]" />
            <span>Temas de la clase ({topics.length})</span>
          </span>
        </div>

        {topics.length === 0 ? (
          <div className="apple-card p-6 rounded-3xl border border-black/5 text-center text-xs text-[#8E8E93]">
            No hay temas desglosados para esta sesión todavía.
          </div>
        ) : (
          <div className="space-y-2.5">
            {topics.map((topic, idx) => {
              const isOpen = Boolean(openTopicIndices[idx]);
              return (
                <div
                  key={idx}
                  className="apple-card rounded-3xl border border-black/5 bg-white overflow-hidden transition-all"
                >
                  <button
                    type="button"
                    onClick={() => toggleTopic(idx)}
                    className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.02] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="px-2.5 py-1 rounded-xl bg-[#007AFF]/10 text-[#007AFF] text-[11px] font-bold shrink-0">
                        min {topic.startMinute}
                      </span>
                      <h3 className="text-sm sm:text-base font-bold text-[#1C1C1E] truncate">
                        {topic.title}
                      </h3>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-[#8E8E93] shrink-0 transition-transform duration-200 ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {isOpen && (
                    <div className="px-4 sm:px-5 pb-5 pt-1 space-y-3 border-t border-black/5 animate-in fade-in duration-150">
                      {topic.easyExplanation && (
                        <div className="p-3.5 rounded-2xl bg-[#F2F2F7] space-y-1">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#007AFF] block">
                            Explicación en lenguaje fácil
                          </span>
                          <p className="text-xs sm:text-sm text-[#1C1C1E] leading-relaxed whitespace-pre-wrap">
                            {topic.easyExplanation}
                          </p>
                        </div>
                      )}

                      {topic.teacherExamples && (
                        <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/70 space-y-1">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 block">
                            Ejemplos del profesor
                          </span>
                          <p className="text-xs sm:text-sm text-[#1C1C1E] leading-relaxed whitespace-pre-wrap">
                            {topic.teacherExamples}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Transcripción completa con buscador dentro del texto */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
          <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93] flex items-center gap-1.5">
            <AudioLines className="w-3.5 h-3.5 text-[#5856D6]" />
            <span>Transcripción completa</span>
          </span>

          <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-2xl border border-black/10 shadow-2xs sm:w-72">
            <Search className="w-3.5 h-3.5 text-[#8E8E93] shrink-0" />
            <input
              type="text"
              value={transcriptQuery}
              onChange={(e) => setTranscriptQuery(e.target.value)}
              placeholder="Buscar en la transcripción..."
              className="flex-1 bg-transparent text-xs text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden"
            />
            {cleanQuery && (
              <>
                <span className="text-[10px] font-bold text-[#007AFF] shrink-0">
                  {matchCount}
                </span>
                <button
                  type="button"
                  onClick={() => setTranscriptQuery("")}
                  className="text-[#8E8E93] hover:text-[#1C1C1E]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        <div className="apple-card p-5 sm:p-6 rounded-3xl border border-black/5 bg-white">
          {renderHighlightedTranscript()}
        </div>
      </section>
    </div>
  );
}
