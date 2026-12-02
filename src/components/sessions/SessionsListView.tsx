"use client";

import { useState } from "react";
import Link from "next/link";
import { AudioLines, Clock, Calendar, ArrowRight, FileText, Layers } from "lucide-react";
import { formatDate } from "@/lib/utils";
import { formatSessionDuration, parseSessionTopics } from "@/lib/sessions";

export interface SessionListItem {
  id: string;
  subjectId: string;
  title: string;
  date: Date | string;
  durationSeconds: number;
  transcript: string;
  topicsJson: string;
  status: string;
  sourceNoteId?: string | null;
  subject?: {
    id: string;
    name: string;
    emoji: string;
    color: string;
  };
  sourceNote?: {
    id: string;
    title: string;
  } | null;
}

interface SessionsListViewProps {
  sessions: SessionListItem[];
  subjects: Array<{ id: string; name: string; emoji: string; color: string }>;
}

export function SessionsListView({ sessions, subjects }: SessionsListViewProps) {
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("ALL");

  const filtered =
    selectedSubjectId === "ALL"
      ? sessions
      : sessions.filter((s) => s.subjectId === selectedSubjectId);

  return (
    <div className="space-y-6 animate-in fade-in duration-150">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1C1C1E] flex items-center gap-2">
            <AudioLines className="w-7 h-7 text-[#007AFF]" />
            <span>Sesiones de clase</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#8E8E93]">
            Clases grabadas, temas desglosados y transcripción completa para repasar.
          </p>
        </div>

        <span className="text-xs font-semibold px-3 py-1.5 rounded-full bg-white border border-black/5 text-[#1C1C1E] self-start">
          {filtered.length} {filtered.length === 1 ? "sesión" : "sesiones"}
        </span>
      </div>

      {/* Filtro por materia */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
        <button
          type="button"
          onClick={() => setSelectedSubjectId("ALL")}
          className={`px-3.5 py-1.5 rounded-full font-semibold transition-all shrink-0 ${
            selectedSubjectId === "ALL"
              ? "bg-[#1C1C1E] text-white shadow-xs"
              : "bg-white text-[#8E8E93] border border-black/5 hover:bg-black/5"
          }`}
        >
          Todas ({sessions.length})
        </button>
        {subjects.map((sub) => {
          const count = sessions.filter((s) => s.subjectId === sub.id).length;
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => setSelectedSubjectId(sub.id)}
              className={`px-3.5 py-1.5 rounded-full font-semibold transition-all flex items-center gap-1.5 shrink-0 ${
                selectedSubjectId === sub.id
                  ? "bg-white text-[#1C1C1E] shadow-xs border border-black/15"
                  : "bg-white text-[#8E8E93] border border-black/5 hover:bg-black/5"
              }`}
            >
              <span>{sub.emoji}</span>
              <span>{sub.name}</span>
              <span className="text-[10px] opacity-75">({count})</span>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="apple-card p-10 rounded-3xl text-center border border-black/5 space-y-2">
          <AudioLines className="w-10 h-10 text-[#007AFF] mx-auto opacity-50" />
          <p className="text-sm font-bold text-[#1C1C1E]">Sin sesiones registradas todavía</p>
          <p className="text-xs text-[#8E8E93] max-w-md mx-auto">
            Cuando transcribas una clase desde tu agente o por MCP, aparecerá aquí organizada con sus temas y texto completo.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filtered.map((s) => {
            const topics = parseSessionTopics(s.topicsJson);
            const isTranscribing = s.status === "TRANSCRIBING";

            return (
              <Link
                key={s.id}
                href={`/sessions/${s.id}`}
                className="apple-card p-4 sm:p-5 rounded-3xl border border-black/5 bg-white hover:shadow-md hover:border-[#007AFF]/30 transition-all group space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  {s.subject && (
                    <span
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold"
                      style={{
                        backgroundColor: `${s.subject.color}15`,
                        color: s.subject.color,
                      }}
                    >
                      <span>{s.subject.emoji}</span>
                      <span>{s.subject.name}</span>
                    </span>
                  )}
                  <span
                    className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                      isTranscribing
                        ? "bg-amber-50 text-amber-700 border border-amber-200"
                        : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    }`}
                  >
                    {isTranscribing ? "Transcribiendo..." : "Lista"}
                  </span>
                </div>

                <h3 className="text-sm sm:text-base font-bold text-[#1C1C1E] group-hover:text-[#007AFF] transition-colors line-clamp-2">
                  {s.title}
                </h3>

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#8E8E93]">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>{formatDate(s.date)}</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{formatSessionDuration(s.durationSeconds)}</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5" />
                    <span>{topics.length} {topics.length === 1 ? "tema" : "temas"}</span>
                  </span>
                </div>

                {s.sourceNote && (
                  <div className="pt-2 border-t border-black/5 flex items-center justify-between text-xs text-[#007AFF]">
                    <span className="inline-flex items-center gap-1 truncate">
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Apunte: {s.sourceNote.title}</span>
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
