"use client";

import { useState, useMemo, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AudioLines,
  Clock,
  Calendar,
  ArrowRight,
  FileText,
  Layers,
  Search,
  Sparkles,
  Flame,
  CalendarCheck2,
  Plus,
  Loader2,
  X,
} from "lucide-react";
import { formatDate } from "@/lib/utils";
import {
  formatSessionDuration,
  parseSessionTopics,
  parseSessionExamSignals,
  parseSessionDetectedTasks,
} from "@/lib/sessions";
import {
  askSessionsCopilotAction,
  createClassSessionAction,
} from "@/server/actions";

export interface SessionListItem {
  id: string;
  subjectId: string;
  title: string;
  date: Date | string;
  durationSeconds: number;
  transcript: string;
  topicsJson: string;
  summaryBulletsJson?: string;
  examSignalsJson?: string;
  detectedTasksJson?: string;
  glossaryJson?: string;
  momentsJson?: string;
  segmentsJson?: string;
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
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [groupBySubject, setGroupBySubject] = useState(false);

  // Pregúntale a tus Clases (memoria del semestre)
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotQuestion, setCopilotQuestion] = useState("");
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotAnswer, setCopilotAnswer] = useState<string | null>(null);
  const [copilotSources, setCopilotSources] = useState<
    Array<{ sessionId: string; title: string; subjectName: string; date: string }>
  >([]);
  const [copilotError, setCopilotError] = useState<string | null>(null);

  // Modal creación manual / pegar transcripción
  const [createOpen, setCreateOpen] = useState(false);
  const [newSubjectId, setNewSubjectId] = useState(subjects[0]?.id || "");
  const [newTitle, setNewTitle] = useState("");
  const [newTranscript, setNewTranscript] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);

  const cleanQuery = searchQuery.trim().toLowerCase();

  const filtered = useMemo(() => {
    return sessions.filter((s) => {
      if (selectedSubjectId !== "ALL" && s.subjectId !== selectedSubjectId) {
        return false;
      }
      if (!cleanQuery) return true;
      const hay = `${s.title}\n${s.transcript}\n${s.topicsJson}\n${s.glossaryJson || ""}\n${s.summaryBulletsJson || ""}`.toLowerCase();
      return hay.includes(cleanQuery);
    });
  }, [sessions, selectedSubjectId, cleanQuery]);

  const groupedSections = useMemo(() => {
    if (!groupBySubject) {
      return [{ key: "all", label: "", emoji: "", items: filtered }];
    }
    const map = new Map<
      string,
      { key: string; label: string; emoji: string; items: SessionListItem[] }
    >();
    for (const s of filtered) {
      const key = s.subjectId;
      const label = s.subject?.name || "Materia";
      const emoji = s.subject?.emoji || "📚";
      const ex = map.get(key);
      if (ex) ex.items.push(s);
      else map.set(key, { key, label, emoji, items: [s] });
    }
    return Array.from(map.values());
  }, [filtered, groupBySubject]);

  const handleAskCopilot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!copilotQuestion.trim()) return;
    setCopilotLoading(true);
    setCopilotError(null);
    const res = await askSessionsCopilotAction({
      question: copilotQuestion,
      subjectId: selectedSubjectId === "ALL" ? undefined : selectedSubjectId,
    });
    setCopilotLoading(false);
    if (res.success) {
      setCopilotAnswer(res.data.answer);
      setCopilotSources(res.data.sources);
    } else {
      setCopilotError(res.error);
    }
  };

  const handleCreateManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubjectId || !newTitle.trim()) return;
    setCreateError(null);
    startTransition(async () => {
      const res = await createClassSessionAction({
        subjectId: newSubjectId,
        title: newTitle.trim(),
        transcript: newTranscript.trim(),
      });
      if (res.success) {
        setCreateOpen(false);
        setNewTitle("");
        setNewTranscript("");
        router.push(`/sessions/${res.data.id}`);
        router.refresh();
      } else {
        setCreateError(res.error);
      }
    });
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      {/* Cabecera */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1C1C1E] flex items-center gap-2">
            <AudioLines className="w-7 h-7 text-[#007AFF]" />
            <span>Sesiones de clase</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#8E8E93]">
            Estudio de inteligencia de clase conectado a tu agente transcriptor vía MCP.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            data-testid="toggle-sessions-copilot"
            onClick={() => setCopilotOpen((v) => !v)}
            className={`min-h-[40px] px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              copilotOpen
                ? "bg-[#AF52DE] text-white"
                : "bg-[#AF52DE]/10 text-[#8944AB] hover:bg-[#AF52DE]/20"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Preguntar a mis clases</span>
          </button>

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="min-h-[40px] px-3.5 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0066D6]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Pegar transcripción</span>
          </button>
        </div>
      </div>

      {/* Buscador global y controles */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#8E8E93] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            data-testid="sessions-global-search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar un tema o frase en todas tus clases grabadas..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-white border border-black/5 text-xs sm:text-sm text-[#1C1C1E] placeholder-[#8E8E93] outline-none focus:ring-2 focus:ring-[#007AFF]/25"
          />
        </div>

        <div className="flex items-center bg-white rounded-2xl p-1 border border-black/5 shrink-0 self-start">
          <button
            type="button"
            onClick={() => setGroupBySubject(false)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
              !groupBySubject ? "bg-[#F2F2F7] text-[#1C1C1E]" : "text-[#8E8E93]"
            }`}
          >
            Recientes
          </button>
          <button
            type="button"
            onClick={() => setGroupBySubject(true)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
              groupBySubject ? "bg-[#F2F2F7] text-[#1C1C1E]" : "text-[#8E8E93]"
            }`}
          >
            Por materia
          </button>
        </div>
      </div>

      {/* Panel Copiloto: Pregúntale a tus Clases */}
      {copilotOpen && (
        <section
          data-testid="sessions-copilot-panel"
          className="apple-card p-5 rounded-3xl border border-[#AF52DE]/25 bg-gradient-to-br from-[#AF52DE]/[0.04] to-white space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#AF52DE]" />
              <h2 className="text-sm font-bold text-[#1C1C1E]">
                Memoria del semestre — Pregúntale a tus clases
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setCopilotOpen(false)}
              className="p-1.5 rounded-xl text-[#8E8E93] hover:bg-black/5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleAskCopilot} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={copilotQuestion}
              onChange={(e) => setCopilotQuestion(e.target.value)}
              placeholder="Ej: ¿En qué clase explicó el profesor el teorema del valor medio o qué entra en el parcial?"
              className="flex-1 min-h-[42px] px-4 rounded-2xl bg-white border border-black/10 text-xs sm:text-sm outline-none focus:ring-2 focus:ring-[#AF52DE]/30"
            />
            <button
              type="submit"
              disabled={copilotLoading || !copilotQuestion.trim()}
              className="min-h-[42px] px-5 rounded-2xl bg-[#AF52DE] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {copilotLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>Consultar</span>
            </button>
          </form>

          {copilotError && (
            <p className="text-xs text-[#FF3B30]">{copilotError}</p>
          )}

          {copilotAnswer && (
            <div className="p-4 rounded-2xl bg-white border border-black/5 space-y-3">
              <div className="text-xs sm:text-sm text-[#1C1C1E] leading-relaxed whitespace-pre-wrap">
                {copilotAnswer}
              </div>
              {copilotSources.length > 0 && (
                <div className="pt-2 border-t border-black/5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#8E8E93]">
                    Fuentes:
                  </span>
                  {copilotSources.map((src) => (
                    <Link
                      key={src.sessionId}
                      href={`/sessions/${src.sessionId}`}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#F2F2F7] text-[#007AFF] hover:bg-[#007AFF]/10"
                    >
                      {src.subjectName} · {src.title}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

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

      {/* Lista de sesiones */}
      {filtered.length === 0 ? (
        <div className="apple-card p-10 rounded-3xl text-center border border-black/5 space-y-2">
          <AudioLines className="w-10 h-10 text-[#007AFF] mx-auto opacity-50" />
          <p className="text-sm font-bold text-[#1C1C1E]">
            {cleanQuery
              ? "Ninguna clase coincide con tu búsqueda"
              : "Sin sesiones registradas todavía"}
          </p>
          <p className="text-xs text-[#8E8E93] max-w-md mx-auto">
            {cleanQuery
              ? "Prueba con otro término o limpia el filtro de materia."
              : "Cuando tu agente transcriptor envíe una clase vía MCP o pegues una transcripción, aparecerá aquí lista para analizar."}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedSections.map((group) => (
            <div key={group.key} className="space-y-3">
              {groupBySubject && (
                <div className="flex items-center gap-2 px-1">
                  <span className="text-sm font-bold text-[#1C1C1E]">
                    {group.emoji} {group.label}
                  </span>
                  <span className="text-xs text-[#8E8E93]">({group.items.length})</span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {group.items.map((s) => {
                  const topics = parseSessionTopics(s.topicsJson);
                  const examSignals = parseSessionExamSignals(s.examSignalsJson);
                  const detectedTasks = parseSessionDetectedTasks(s.detectedTasksJson);
                  const pendingTasks = detectedTasks.filter((t) => !t.approvedTaskId).length;
                  const isTranscribing = s.status === "TRANSCRIBING";

                  let searchExcerpt: string | null = null;
                  if (cleanQuery && s.transcript) {
                    const idx = s.transcript.toLowerCase().indexOf(cleanQuery);
                    if (idx !== -1) {
                      searchExcerpt = `...${s.transcript.slice(
                        Math.max(0, idx - 35),
                        idx + cleanQuery.length + 75
                      )}...`;
                    }
                  }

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
                          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 ${
                            isTranscribing
                              ? "bg-amber-50 text-amber-700 border border-amber-200 animate-pulse"
                              : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          }`}
                        >
                          {isTranscribing ? "Transcribiendo en vivo..." : "Lista"}
                        </span>
                      </div>

                      <h3 className="text-sm sm:text-base font-bold text-[#1C1C1E] group-hover:text-[#007AFF] transition-colors line-clamp-2">
                        {s.title}
                      </h3>

                      {searchExcerpt && (
                        <p className="text-[11px] text-[#3A3A3C] bg-amber-50/80 border border-amber-200/70 px-2.5 py-1.5 rounded-xl line-clamp-2">
                          {searchExcerpt}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[#8E8E93]">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" />
                          <span suppressHydrationWarning>{formatDate(s.date)}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{formatSessionDuration(s.durationSeconds)}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Layers className="w-3.5 h-3.5" />
                          <span>
                            {topics.length} {topics.length === 1 ? "tema" : "temas"}
                          </span>
                        </span>
                        {examSignals.length > 0 && (
                          <span className="inline-flex items-center gap-1 text-[#FF3B30] font-semibold">
                            <Flame className="w-3 h-3" />
                            <span>{examSignals.length} parcial</span>
                          </span>
                        )}
                        {pendingTasks > 0 && (
                          <span className="inline-flex items-center gap-1 text-[#007AFF] font-semibold">
                            <CalendarCheck2 className="w-3 h-3" />
                            <span>{pendingTasks} por agendar</span>
                          </span>
                        )}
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
            </div>
          ))}
        </div>
      )}

      {/* Modal crear sesión manualmente */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            onClick={() => setCreateOpen(false)}
          />
          <form
            onSubmit={handleCreateManual}
            className="relative z-10 w-full max-w-lg bg-white rounded-3xl p-6 shadow-2xl border border-black/5 space-y-4 text-[#1C1C1E]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Nueva sesión desde transcripción</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-xl text-[#8E8E93] hover:bg-black/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <p className="text-xs text-[#FF3B30] bg-red-50 p-2.5 rounded-xl">
                {createError}
              </p>
            )}

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#3A3A3C]">Materia</label>
                <select
                  value={newSubjectId}
                  onChange={(e) => setNewSubjectId(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-2xl bg-[#F2F2F7] text-sm outline-none"
                  required
                >
                  {subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.emoji} {sub.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#3A3A3C]">
                  Título de la clase
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ej: Clase 8 — Regla de la cadena y derivación implícita"
                  className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F2F2F7] text-sm outline-none"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#3A3A3C]">
                  Transcripción
                </label>
                <textarea
                  value={newTranscript}
                  onChange={(e) => setNewTranscript(e.target.value)}
                  rows={6}
                  placeholder="Pega aquí la transcripción de la clase..."
                  className="w-full p-3.5 rounded-2xl bg-[#F2F2F7] text-xs outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="min-h-[40px] px-4 rounded-2xl text-xs font-semibold text-[#3A3A3C] hover:bg-black/5"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isPending || !newTitle.trim() || !newSubjectId}
                className="min-h-[40px] px-5 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Crear sesión</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
