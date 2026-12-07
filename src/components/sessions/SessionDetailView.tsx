"use client";

import { useState, useMemo, useTransition } from "react";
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
  Sparkles,
  Flame,
  CalendarCheck2,
  BookOpen,
  BookmarkPlus,
  ClipboardCheck,
  Loader2,
  Check,
  MessageSquare,
  Play,
  Film,
  Volume2,
} from "lucide-react";
import { formatDate } from "@/lib/utils";
import {
  formatClipRange,
  formatClipSeconds,
  matchClipsForSessionTopic,
  type SessionVideoClipViewItem,
} from "@/lib/session-clips";
import type { SessionAudioCapsuleViewItem } from "@/lib/audio-capsules";
import type { SessionSubtopicViewItem } from "@/lib/academic/micro-checks";
import { buildSubtopicTargetKey } from "@/lib/telemetry";
import { generateSessionSubtopicsAndChecksAction } from "@/server/learning-pack-actions";
import { AudioCapsulePlayer } from "@/components/academic/AudioCapsulePlayer";
import { SubtopicMicroCheckCard } from "@/components/academic/SubtopicMicroCheckCard";
import { FrictionLostButton } from "@/components/telemetry/FrictionLostButton";
import { RemediationCapsuleBanner } from "@/components/telemetry/RemediationCapsuleBanner";
import { SessionClipPlayerModal } from "./SessionClipPlayerModal";
import {
  formatSessionDuration,
  formatTimestampLabel,
  parseSessionTopics,
  parseSessionSummary,
  parseSessionExamSignals,
  parseSessionDetectedTasks,
  parseSessionGlossary,
  parseSessionMoments,
  buildTranscriptSegments,
  type SessionMoment,
  type SessionQuizQuestion,
  type SessionSegmentKind,
  type SessionTranscriptSegment,
} from "@/lib/sessions";
import {
  deleteClassSessionAction,
  analyzeClassSessionAction,
  approveDetectedSessionTaskAction,
  addSessionMomentAction,
  deleteSessionMomentAction,
  generateNoteFromSessionAction,
  generateSessionMiniExamAction,
  askSessionsCopilotAction,
  lookupSelectionMeaningAction,
} from "@/server/actions";
import type { MeaningResult } from "@/lib/books/quote-export";
import { DictionaryModal } from "@/components/books/reader/DictionaryModal";
import { SessionMiniExamModal } from "./SessionMiniExamModal";

interface SessionDetailViewProps {
  session: {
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
    cohortId?: string | null;
    effectiveCohortId?: string | null;
    canManage?: boolean;
    videoClips?: SessionVideoClipViewItem[];
    subtopics?: SessionSubtopicViewItem[];
    microCheckAttemptsBySubtopic?: Record<
      string,
      Record<string, { selectedOptionId: string; isCorrect: boolean }>
    >;
    audioCapsules?: SessionAudioCapsuleViewItem[];
    remediationCapsules?: Array<{
      id: string;
      subtopicId?: string | null;
      title: string;
      explanationMarkdown: string;
      workedAnalogy: string;
      quickCheckJson?: string;
      triggerFrictionPct: number;
    }>;
  };
}

type DetailTab = "summary" | "topics" | "transcript" | "ask";

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const MOMENT_META: Record<
  SessionMoment["tag"],
  { label: string; badgeCls: string }
> = {
  exam: { label: "Sale en parcial", badgeCls: "bg-red-50 text-[#FF3B30] border-red-200" },
  doubt: { label: "Duda", badgeCls: "bg-amber-50 text-amber-800 border-amber-200" },
  example: { label: "Ejemplo clave", badgeCls: "bg-blue-50 text-[#007AFF] border-blue-200" },
};

const SEGMENT_KIND_META: Record<
  SessionSegmentKind,
  { label: string; badgeCls: string }
> = {
  CONCEPT: { label: "Concepto", badgeCls: "bg-[#F2F2F7] text-[#3A3A3C] border-black/5" },
  EXAMPLE: { label: "Ejemplo", badgeCls: "bg-blue-50 text-[#007AFF] border-blue-200" },
  EXAM_TIP: { label: "Ojo parcial", badgeCls: "bg-red-50 text-[#FF3B30] border-red-200" },
  TASK: { label: "Tarea", badgeCls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  QA: { label: "Pregunta", badgeCls: "bg-amber-50 text-amber-800 border-amber-200" },
  LOGISTICS: { label: "Logística", badgeCls: "bg-black/5 text-[#8E8E93] border-transparent" },
};

export function SessionDetailView({ session }: SessionDetailViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [activeTab, setActiveTab] = useState<DetailTab>("summary");
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Estado reactivo enriquecido
  const [topics, setTopics] = useState(() => parseSessionTopics(session.topicsJson));
  const [summaryBullets, setSummaryBullets] = useState(() =>
    parseSessionSummary(session.summaryBulletsJson)
  );
  const [examSignals, setExamSignals] = useState(() =>
    parseSessionExamSignals(session.examSignalsJson)
  );
  const [detectedTasks, setDetectedTasks] = useState(() =>
    parseSessionDetectedTasks(session.detectedTasksJson)
  );
  const [glossary, setGlossary] = useState(() =>
    parseSessionGlossary(session.glossaryJson)
  );
  const [moments, setMoments] = useState(() =>
    parseSessionMoments(session.momentsJson)
  );
  const [linkedNote, setLinkedNote] = useState(session.sourceNote || null);
  const [localClips, setLocalClips] = useState<SessionVideoClipViewItem[]>(
    () => session.videoClips ?? []
  );
  const [activeClip, setActiveClip] = useState<SessionVideoClipViewItem | null>(null);
  const subtopics = session.subtopics ?? [];
  const audioCapsules = session.audioCapsules ?? [];
  const remediationCapsules = session.remediationCapsules ?? [];
  const effectiveCohortId = session.effectiveCohortId ?? session.cohortId ?? null;
  const [showHeaderAudio, setShowHeaderAudio] = useState(false);
  const [generatingSubtopics, setGeneratingSubtopics] = useState(false);
  const [openSubtopicIds, setOpenSubtopicIds] = useState<Record<string, boolean>>(() =>
    subtopics.length > 0 ? { [subtopics[0].id]: true } : {}
  );

  // Temas acordeón + salto a minuto
  const [openTopicIndices, setOpenTopicIndices] = useState<Record<number, boolean>>(() =>
    topics.length > 0 ? { 0: true } : ({} as Record<number, boolean>)
  );
  const [highlightedMinute, setHighlightedMinute] = useState<number | null>(null);

  // Transcripción interactiva y digerible
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [hideLogistics, setHideLogistics] = useState(true);
  const [kindFilter, setKindFilter] = useState<"ALL" | SessionSegmentKind>("ALL");
  const [openChapterIds, setOpenChapterIds] = useState<Record<string, boolean>>({
    "ch-0": true,
    "ch-all": true,
  });
  const [momentFilter, setMomentFilter] = useState<"ALL" | SessionMoment["tag"]>("ALL");
  const [selectedQuote, setSelectedQuote] = useState<{
    text: string;
    minute: number;
    rect: { top: number; left: number };
  } | null>(null);
  const [newMomentOpen, setNewMomentOpen] = useState(false);
  const [momentTag, setMomentTag] = useState<SessionMoment["tag"]>("exam");
  const [momentLabel, setMomentLabel] = useState("");

  // Operaciones IA / Fábrica 1 clic
  const [analyzing, setAnalyzing] = useState(false);
  const [approvingTaskId, setApprovingTaskId] = useState<string | null>(null);
  const [creatingNoteMode, setCreatingNoteMode] = useState<string | null>(null);

  // Diccionario instantáneo
  const [dictOpen, setDictOpen] = useState(false);
  const [dictQuery, setDictQuery] = useState("");
  const [dictLoading, setDictLoading] = useState(false);
  const [dictResult, setDictResult] = useState<MeaningResult | null>(null);
  const [dictError, setDictError] = useState<string | null>(null);

  // Mini-Parcial
  const [examOpen, setExamOpen] = useState(false);
  const [examLoading, setExamLoading] = useState(false);
  const [examError, setExamError] = useState<string | null>(null);
  const [examQuestions, setExamQuestions] = useState<SessionQuizQuestion[]>([]);

  // Chat Copiloto
  const [askScope, setAskScope] = useState<"session" | "subject">("session");
  const [askQuestion, setAskQuestion] = useState("");
  const [askLoading, setAskLoading] = useState(false);
  const [askAnswer, setAskAnswer] = useState<string | null>(null);
  const [askSources, setAskSources] = useState<
    Array<{ sessionId: string; title: string; subjectName: string; date: string }>
  >([]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2800);
  };

  const segments = useMemo(
    () =>
      buildTranscriptSegments(
        session.transcript,
        session.segmentsJson,
        session.durationSeconds,
        topics
      ),
    [session.transcript, session.segmentsJson, session.durationSeconds, topics]
  );

  const logisticsCount = useMemo(
    () => segments.filter((s) => s.kind === "LOGISTICS").length,
    [segments]
  );

  const cleanQuery = transcriptQuery.trim();

  const filteredSegments = useMemo(() => {
    return segments.filter((seg) => {
      if (kindFilter !== "ALL") {
        if (seg.kind !== kindFilter) return false;
      } else if (hideLogistics && seg.kind === "LOGISTICS" && !cleanQuery) {
        return false;
      }
      if (cleanQuery && !seg.text.toLowerCase().includes(cleanQuery.toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [segments, kindFilter, hideLogistics, cleanQuery]);

  const chapterGroups = useMemo(() => {
    if (topics.length === 0) {
      return [
        {
          id: "ch-all",
          title: "Transcripción limpia de la clase",
          rawTopicTitle: "",
          topicIndex: -1,
          startMinute: 0,
          endMinute: undefined as number | undefined,
          timeRange:
            filteredSegments.length > 0
              ? formatTimestampLabel(
                  filteredSegments[0].startMinute,
                  filteredSegments[0].startSeconds
                )
              : "00:00",
          segments: filteredSegments,
        },
      ];
    }

    const groups: Array<{
      id: string;
      title: string;
      rawTopicTitle: string;
      topicIndex: number;
      startMinute: number;
      endMinute?: number;
      timeRange: string;
      segments: SessionTranscriptSegment[];
    }> = [];

    const unmapped = filteredSegments.filter(
      (s) => s.chapterIndex === null || s.chapterIndex === undefined
    );
    if (unmapped.length > 0) {
      groups.push({
        id: "ch-intro",
        title: "Inicio y contexto general",
        rawTopicTitle: "",
        topicIndex: -1,
        startMinute: unmapped[0].startMinute,
        endMinute: undefined,
        timeRange: formatTimestampLabel(unmapped[0].startMinute, unmapped[0].startSeconds),
        segments: unmapped,
      });
    }

    topics.forEach((t, idx) => {
      const chSegs = filteredSegments.filter((s) => s.chapterIndex === idx);
      if (chSegs.length === 0 && cleanQuery) return;
      if (chSegs.length === 0 && kindFilter !== "ALL") return;
      const startStr = formatTimestampLabel(t.startMinute);
      const endStr = t.endMinute !== undefined ? ` – ${formatTimestampLabel(t.endMinute)}` : "";
      groups.push({
        id: `ch-${idx}`,
        title: `Cap. ${idx + 1}: ${t.title}`,
        rawTopicTitle: t.title,
        topicIndex: idx,
        startMinute: t.startMinute,
        endMinute: t.endMinute,
        timeRange: `${startStr}${endStr}`,
        segments: chSegs,
      });
    });

    return groups;
  }, [topics, filteredSegments, cleanQuery, kindFilter]);

  const matchCount = cleanQuery
    ? filteredSegments.reduce(
        (acc, seg) =>
          acc + (seg.text.match(new RegExp(escapeRegExp(cleanQuery), "gi")) || []).length,
        0
      )
    : 0;

  const jumpToMinute = (minute: number) => {
    setActiveTab("transcript");
    setHighlightedMinute(minute);
    const matchedGroup = chapterGroups.find((g) =>
      g.segments.some((s) => s.startMinute === minute)
    );
    if (matchedGroup) {
      setOpenChapterIds((prev) => ({ ...prev, [matchedGroup.id]: true }));
    }
    setTimeout(() => {
      const target = document.getElementById(`seg-min-${minute}`);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 90);
  };

  const handleAnalyzeWithGemini = async () => {
    setAnalyzing(true);
    const res = await analyzeClassSessionAction(session.id);
    setAnalyzing(false);
    if (res.success) {
      setSummaryBullets(res.data.summaryBullets);
      setTopics(res.data.topics);
      setExamSignals(res.data.examSignals);
      setDetectedTasks(res.data.detectedTasks);
      setGlossary(res.data.glossary);
      showToast("Clase analizada con Gemini");
      router.refresh();
    } else {
      showToast(res.error);
    }
  };

  const handleApproveDetectedTask = async (taskId: string) => {
    setApprovingTaskId(taskId);
    const res = await approveDetectedSessionTaskAction(session.id, taskId);
    setApprovingTaskId(null);
    if (res.success) {
      setDetectedTasks(parseSessionDetectedTasks(res.data.detectedTasksJson));
      showToast("Agendado en tus entregas y parciales");
      router.refresh();
    } else {
      showToast(res.error);
    }
  };

  const handleCreateNote = async (mode: "CORNELL" | "FEYNMAN" | "FREE") => {
    setCreatingNoteMode(mode);
    const res = await generateNoteFromSessionAction(session.id, mode);
    setCreatingNoteMode(null);
    if (res.success) {
      setLinkedNote({ id: res.data.noteId, title: res.data.title });
      showToast(`Apunte ${mode} creado y vinculado`);
      router.refresh();
    } else {
      showToast(res.error);
    }
  };

  const handleOpenMiniExam = async () => {
    setExamOpen(true);
    if (examQuestions.length > 0) return;
    setExamLoading(true);
    setExamError(null);
    const res = await generateSessionMiniExamAction(session.id);
    setExamLoading(false);
    if (res.success) {
      setExamQuestions(res.data);
    } else {
      setExamError(res.error);
    }
  };

  const handleSaveMoment = async (
    tag: SessionMoment["tag"],
    label: string,
    quote?: string,
    minute?: number
  ) => {
    const res = await addSessionMomentAction(session.id, {
      tag,
      label,
      quote,
      startMinute: minute,
    });
    if (res.success) {
      setMoments(res.data);
      setNewMomentOpen(false);
      setMomentLabel("");
      setSelectedQuote(null);
      showToast("Momento clave guardado");
    } else {
      showToast(res.error);
    }
  };

  const handleDeleteMoment = async (momentId: string) => {
    const res = await deleteSessionMomentAction(session.id, momentId);
    if (res.success) {
      setMoments(res.data);
    }
  };

  const handleLookupMeaning = async () => {
    if (!selectedQuote) return;
    const text = selectedQuote.text;
    setSelectedQuote(null);
    setDictQuery(text);
    setDictResult(null);
    setDictError(null);
    setDictOpen(true);
    setDictLoading(true);
    const res = await lookupSelectionMeaningAction(session.title, text, session.subject.name);
    setDictLoading(false);
    if (res.success) {
      setDictResult(res.data);
    } else {
      setDictError(res.error);
    }
  };

  const handleAsk = async (e?: React.FormEvent, overrideQ?: string) => {
    e?.preventDefault();
    const q = (overrideQ ?? askQuestion).trim();
    if (!q) return;
    setAskLoading(true);
    const res = await askSessionsCopilotAction({
      question: q,
      sessionId: askScope === "session" ? session.id : undefined,
      subjectId: askScope === "subject" ? session.subjectId : undefined,
    });
    setAskLoading(false);
    if (res.success) {
      setAskAnswer(res.data.answer);
      setAskSources(res.data.sources);
    } else {
      showToast(res.error);
    }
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

  const renderSegmentText = (text: string) => {
    if (!cleanQuery) return text;
    const regex = new RegExp(`(${escapeRegExp(cleanQuery)})`, "gi");
    const parts = text.split(regex);
    return parts.map((part, i) =>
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
    );
  };

  const filteredMoments =
    momentFilter === "ALL"
      ? moments
      : moments.filter((m) => m.tag === momentFilter);

  return (
    <div className="space-y-5 max-w-5xl mx-auto animate-in fade-in duration-150 pb-12">
      {/* Toast flotante */}
      {toastMsg && (
        <div className="fixed bottom-20 sm:bottom-6 right-4 z-50 px-4 py-2.5 rounded-2xl bg-[#1C1C1E] text-white text-xs font-semibold shadow-xl">
          {toastMsg}
        </div>
      )}

      {/* Cabecera + Fábrica 1 clic */}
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
                  ? "bg-amber-50 text-amber-700 border border-amber-200 animate-pulse"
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
              <span suppressHydrationWarning>{formatDate(session.date)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              <span>{formatSessionDuration(session.durationSeconds)}</span>
            </span>
            {localClips.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#AF52DE]/10 text-[#8944AB] font-semibold">
                <Film className="w-3.5 h-3.5" />
                <span>
                  {localClips.length}{" "}
                  {localClips.length === 1 ? "clip de video" : "clips de video"}
                </span>
              </span>
            )}
            {audioCapsules.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#007AFF]/10 text-[#007AFF] font-semibold">
                <Volume2 className="w-3.5 h-3.5" />
                <span>
                  {audioCapsules.length}{" "}
                  {audioCapsules.length === 1 ? "audio-cápsula" : "audio-cápsulas"}
                </span>
              </span>
            )}
            {linkedNote && (
              <Link
                href={`/subjects/${session.subject.id}/notes/${linkedNote.id}`}
                className="inline-flex items-center gap-1.5 text-[#007AFF] font-semibold hover:underline"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Apunte: {linkedNote.title}</span>
              </Link>
            )}
          </div>
        </div>

        {/* Barra de acciones de inteligencia en 1 clic */}
        <div className="pt-3 border-t border-black/5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="analyze-session-btn"
            disabled={analyzing}
            onClick={handleAnalyzeWithGemini}
            className="min-h-[38px] px-3.5 rounded-2xl bg-[#AF52DE] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#9B3CD0] disabled:opacity-60"
          >
            {analyzing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{analyzing ? "Analizando clase..." : "Procesar con Gemini"}</span>
          </button>

          <button
            type="button"
            disabled={Boolean(creatingNoteMode)}
            onClick={() => handleCreateNote("CORNELL")}
            className="min-h-[38px] px-3 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E] hover:bg-[#F2F2F7] inline-flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5 text-[#007AFF]" />
            <span>{creatingNoteMode === "CORNELL" ? "Creando..." : "Apunte Cornell"}</span>
          </button>

          <button
            type="button"
            disabled={Boolean(creatingNoteMode)}
            onClick={() => handleCreateNote("FEYNMAN")}
            className="min-h-[38px] px-3 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E] hover:bg-[#F2F2F7] inline-flex items-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#5856D6]" />
            <span>{creatingNoteMode === "FEYNMAN" ? "Creando..." : "Apunte Feynman"}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenMiniExam}
            className="min-h-[38px] px-3 rounded-2xl bg-[#1C1C1E] text-white text-xs font-semibold hover:bg-black inline-flex items-center gap-1.5"
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>Mini-Parcial</span>
          </button>

          {audioCapsules.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHeaderAudio((prev) => !prev)}
              data-testid="toggle-header-audio-btn"
              className="min-h-[38px] px-3 rounded-2xl bg-[#007AFF]/10 text-[#007AFF] text-xs font-semibold hover:bg-[#007AFF]/15 inline-flex items-center gap-1.5"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{showHeaderAudio ? "Ocultar audio-cápsula" : "Escuchar audio-cápsula"}</span>
            </button>
          )}
        </div>

        {showHeaderAudio && audioCapsules.length > 0 && (
          <div className="pt-3 border-t border-black/5 space-y-2.5">
            {audioCapsules.map((cap) => (
              <AudioCapsulePlayer key={`header-audio-${cap.id}`} capsule={cap} />
            ))}
          </div>
        )}
      </div>

      {/* Pestañas segmentadas Apple HIG */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-white p-1.5 rounded-2xl border border-black/5 shadow-2xs">
        {(
          [
            { id: "summary", label: "Resumen y Parcial" },
            {
              id: "topics",
              label: `Temas (${subtopics.length > 0 ? subtopics.length : topics.length})`,
            },
            { id: "transcript", label: "Transcripción" },
            { id: "ask", label: "Preguntar" },
          ] as Array<{ id: DetailTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            data-testid={`session-tab-${tab.id}`}
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-[40px] px-2 rounded-xl text-xs sm:text-sm font-semibold transition-all truncate ${
              activeTab === tab.id
                ? "bg-[#1C1C1E] text-white shadow-xs"
                : "text-[#8E8E93] hover:text-[#1C1C1E]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: RESUMEN Y PARCIAL */}
      {activeTab === "summary" && (
        <div className="space-y-5">
          {/* Entregas / Parciales detectados */}
          <section className="apple-card p-5 rounded-3xl border border-black/5 bg-white space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#1C1C1E] flex items-center gap-2">
                <CalendarCheck2 className="w-4 h-4 text-[#007AFF]" />
                <span>Entregas y parciales detectados ({detectedTasks.length})</span>
              </h2>
            </div>

            {detectedTasks.length === 0 ? (
              <p className="text-xs text-[#8E8E93]">
                Pulsa &ldquo;Procesar con Gemini&rdquo; para detectar talleres, quizzes o parciales que el profesor haya mencionado.
              </p>
            ) : (
              <div className="space-y-2.5">
                {detectedTasks.map((t) => (
                  <div
                    key={t.id}
                    className="p-3.5 rounded-2xl bg-[#F2F2F7] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white text-[#1C1C1E]">
                          {t.type}
                        </span>
                        <span className="text-sm font-semibold text-[#1C1C1E]">
                          {t.title}
                        </span>
                      </div>
                      {(t.dueHint || t.details) && (
                        <p className="text-xs text-[#3A3A3C]">
                          {[t.dueHint, t.details].filter(Boolean).join(" · ")}
                        </p>
                      )}
                    </div>

                    {t.approvedTaskId ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl shrink-0">
                        <Check className="w-3.5 h-3.5" />
                        <span>Agendado</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-testid="approve-detected-task"
                        disabled={approvingTaskId === t.id}
                        onClick={() => handleApproveDetectedTask(t.id)}
                        className="min-h-[38px] px-4 rounded-xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-[#0066D6] shrink-0"
                      >
                        {approvingTaskId === t.id ? "Agendando..." : "Agendar en 1 clic"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Radar de Señales de Parcial */}
          <section className="apple-card p-5 rounded-3xl border border-black/5 bg-white space-y-3">
            <h2 className="text-sm font-bold text-[#1C1C1E] flex items-center gap-2">
              <Flame className="w-4 h-4 text-[#FF3B30]" />
              <span>Radar de señales de parcial ({examSignals.length})</span>
            </h2>

            {examSignals.length === 0 ? (
              <p className="text-xs text-[#8E8E93]">
                Aún no hay señales de parcial extraídas para esta sesión.
              </p>
            ) : (
              <div className="space-y-2">
                {examSignals.map((sig, i) => (
                  <div
                    key={i}
                    className="p-3.5 rounded-2xl bg-red-50/60 border border-red-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-1">
                      <p className="text-xs sm:text-sm font-semibold text-[#1C1C1E]">
                        {sig.signal}
                      </p>
                      {sig.quote && (
                        <p className="text-xs italic text-[#3A3A3C]">
                          &ldquo;{sig.quote}&rdquo;
                        </p>
                      )}
                    </div>
                    {sig.startMinute !== undefined && (
                      <button
                        type="button"
                        onClick={() => jumpToMinute(sig.startMinute!)}
                        className="px-2.5 py-1 rounded-xl bg-white text-[#FF3B30] text-[11px] font-bold border border-red-200 shrink-0 self-start sm:self-center"
                      >
                        Ir a min {sig.startMinute}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Resumen de 60 segundos + Glosario */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="apple-card p-5 rounded-3xl border border-black/5 bg-white space-y-3">
              <h2 className="text-sm font-bold text-[#1C1C1E]">
                Resumen ejecutivo (60s)
              </h2>
              {summaryBullets.length === 0 ? (
                <p className="text-xs text-[#8E8E93]">
                  Usa &ldquo;Procesar con Gemini&rdquo; para sintetizar las ideas clave de la clase.
                </p>
              ) : (
                <ul className="space-y-2">
                  {summaryBullets.map((b, i) => (
                    <li
                      key={i}
                      className="text-xs sm:text-sm text-[#1C1C1E] flex items-start gap-2"
                    >
                      <span className="w-5 h-5 rounded-full bg-[#007AFF]/10 text-[#007AFF] text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {i + 1}
                      </span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="apple-card p-5 rounded-3xl border border-black/5 bg-white space-y-3">
              <h2 className="text-sm font-bold text-[#1C1C1E]">
                Glosario de clase ({glossary.length})
              </h2>
              {glossary.length === 0 ? (
                <p className="text-xs text-[#8E8E93]">
                  Sin términos en el glosario todavía.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {glossary.map((g, i) => (
                    <div key={i} className="p-3 rounded-2xl bg-[#F2F2F7] space-y-1">
                      <p className="text-xs font-bold text-[#1C1C1E]">{g.term}</p>
                      <p className="text-xs text-[#3A3A3C]">{g.definition}</p>
                      {g.teacherExample && (
                        <p className="text-[11px] italic text-[#007AFF]">
                          Ej: {g.teacherExample}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: TEMAS DESGLOSADOS POR MINUTO, SUBTEMAS, MICRO-CHECKS Y AUDIO-CÁPSULAS */}
      {activeTab === "topics" && (
        <section className="space-y-4">
          {/* Cápsulas de nivelación a nivel de sesión (o todas si no hay subtemas) */}
          {remediationCapsules
            .filter((cap) => subtopics.length === 0 || !cap.subtopicId)
            .map((cap) => (
              <RemediationCapsuleBanner key={cap.id} capsule={cap} defaultExpanded />
            ))}

          {/* Audio-cápsulas generales de la sesión */}
          {audioCapsules
            .filter((cap) => subtopics.length === 0 || !cap.subtopicId)
            .map((cap) => (
              <AudioCapsulePlayer key={cap.id} capsule={cap} />
            ))}

          {/* Subtemas estructurados con micro-checks y telemetría "Aquí me perdí" */}
          {subtopics.length > 0 && (
            <div className="space-y-3">
              {subtopics.map((st, sIdx) => {
                const isOpen = Boolean(openSubtopicIds[st.id]);
                const stAudios = audioCapsules.filter((c) => c.subtopicId === st.id);
                const stRemediations = remediationCapsules.filter((r) => r.subtopicId === st.id);
                return (
                  <div
                    key={st.id}
                    data-testid={`session-subtopic-${st.id}`}
                    className="apple-card rounded-3xl border border-black/5 bg-white overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setOpenSubtopicIds((prev) => ({ ...prev, [st.id]: !prev[st.id] }))
                      }
                      className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.02]"
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        {st.startSeconds !== null && st.endSeconds !== null ? (
                          <span className="px-2.5 py-1 rounded-xl bg-[#007AFF]/10 text-[#007AFF] text-[11px] font-bold shrink-0">
                            {formatClipRange(st.startSeconds, st.endSeconds)}
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-xl bg-[#F2F2F7] text-[#3A3A3C] text-[11px] font-bold shrink-0">
                            Subtema {sIdx + 1}
                          </span>
                        )}
                        <h3 className="text-sm sm:text-base font-bold text-[#1C1C1E] break-words">
                          {st.title}
                        </h3>
                        {st.estimatedMinutes && (
                          <span className="px-2 py-0.5 rounded-full bg-[#F2F2F7] text-[11px] font-semibold text-[#636366] shrink-0">
                            ~{st.estimatedMinutes} min
                          </span>
                        )}
                        {stAudios.length > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-[#007AFF] text-[11px] font-bold shrink-0">
                            <Volume2 className="w-3 h-3" />
                            <span>{stAudios.length} audio</span>
                          </span>
                        )}
                        {st.microChecks.length > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold shrink-0">
                            {st.microChecks.length} preguntas
                          </span>
                        )}
                      </div>
                      <ChevronDown
                        className={`w-4 h-4 text-[#8E8E93] shrink-0 transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    {isOpen && (
                      <div className="px-4 sm:px-5 pb-5 pt-3 space-y-3.5 border-t border-black/5">
                        {stRemediations.map((cap) => (
                          <RemediationCapsuleBanner key={cap.id} capsule={cap} defaultExpanded />
                        ))}

                        {st.plainSummary && (
                          <div className="p-3.5 rounded-2xl bg-[#F2F2F7] space-y-1">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-[#007AFF] block">
                              En palabras simples
                            </span>
                            <p className="text-xs sm:text-sm text-[#1C1C1E] leading-relaxed whitespace-pre-wrap">
                              {st.plainSummary}
                            </p>
                          </div>
                        )}

                        {st.keyTakeaways.length > 0 && (
                          <div className="p-3.5 rounded-2xl bg-emerald-50/60 border border-emerald-200/70 space-y-1.5">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 block">
                              Ideas clave
                            </span>
                            <ul className="space-y-1">
                              {st.keyTakeaways.map((idea, kIdx) => (
                                <li
                                  key={kIdx}
                                  className="text-xs sm:text-sm text-[#1C1C1E] flex items-start gap-2"
                                >
                                  <span className="text-emerald-600 font-bold">•</span>
                                  <span>{idea}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {stAudios.map((cap) => (
                          <AudioCapsulePlayer key={cap.id} capsule={cap} />
                        ))}

                        {st.microChecks.length > 0 && (
                          <SubtopicMicroCheckCard
                            subtopicId={st.id}
                            subjectId={session.subjectId}
                            cohortId={effectiveCohortId}
                            microChecks={st.microChecks}
                            initialAttempts={session.microCheckAttemptsBySubtopic?.[st.id]}
                          />
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <FrictionLostButton
                            subjectId={session.subjectId}
                            cohortId={effectiveCohortId}
                            sessionId={session.id}
                            subtopicId={st.id}
                            signalType="LOST_HERE"
                            targetKey={buildSubtopicTargetKey(st.id)}
                          />

                          {st.startSeconds !== null && (
                            <button
                              type="button"
                              onClick={() => jumpToMinute(Math.floor(st.startSeconds! / 60))}
                              className="text-xs font-semibold text-[#007AFF] hover:underline"
                            >
                              Ver en transcripción (min {Math.floor(st.startSeconds / 60)}) →
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {session.canManage && subtopics.length === 0 && (topics.length > 0 || session.transcript.trim().length > 0) && (
            <div className="apple-card p-4 rounded-3xl border border-black/5 bg-white flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#1C1C1E]">
                  Micro-cápsulas y preguntas rápidas
                </p>
                <p className="text-[11px] text-[#636366]">
                  Divide esta clase en subtemas cortos con 3–4 preguntas rápidas para estudiar sin conexión.
                </p>
              </div>
              <button
                type="button"
                disabled={generatingSubtopics}
                onClick={async () => {
                  setGeneratingSubtopics(true);
                  const res = await generateSessionSubtopicsAndChecksAction({
                    sessionId: session.id,
                  });
                  setGeneratingSubtopics(false);
                  if (res.success) {
                    showToast("Subtemas y preguntas rápidas generados");
                    router.refresh();
                  } else {
                    showToast(res.error);
                  }
                }}
                className="min-h-[40px] px-4 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {generatingSubtopics ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{generatingSubtopics ? "Generando..." : "Generar subtemas y preguntas"}</span>
              </button>
            </div>
          )}

          {subtopics.length === 0 && topics.length === 0 && localClips.length === 0 && audioCapsules.length === 0 ? (
            <div className="apple-card p-8 rounded-3xl border border-black/5 bg-white text-center text-xs text-[#8E8E93]">
              No hay temas desglosados todavía. Pulsa &ldquo;Procesar con Gemini&rdquo; para extraerlos automáticamente.
            </div>
          ) : (
            <>
              {subtopics.length > 0 && topics.length > 0 && (
                <p className="text-xs font-bold uppercase tracking-wider text-[#8E8E93] px-1 pt-2">
                  Capítulos y clips del profesor
                </p>
              )}
              {topics.map((topic, idx) => {
                const isOpen = Boolean(openTopicIndices[idx]);
                const topicClips = matchClipsForSessionTopic(
                  localClips,
                  idx,
                  topic.title,
                  topic.startMinute,
                  topic.endMinute
                );
                return (
                  <div
                    key={idx}
                    className="apple-card rounded-3xl border border-black/5 bg-white overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setOpenTopicIndices((prev) => ({ ...prev, [idx]: !prev[idx] }))
                      }
                      className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.02]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="px-2.5 py-1 rounded-xl bg-[#007AFF]/10 text-[#007AFF] text-[11px] font-bold shrink-0">
                          {formatTimestampLabel(topic.startMinute)}
                          {topic.endMinute !== undefined
                            ? ` – ${formatTimestampLabel(topic.endMinute)}`
                            : ""}
                        </span>
                        <h3 className="text-sm sm:text-base font-bold text-[#1C1C1E] truncate">
                          {topic.title}
                        </h3>
                        {topicClips.length > 0 && (
                          <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#AF52DE]/10 text-[#8944AB] text-[11px] font-bold shrink-0">
                            <Film className="w-3 h-3" />
                            <span>
                              {topicClips.length} {topicClips.length === 1 ? "clip" : "clips"}
                            </span>
                          </span>
                        )}
                      </div>
                      <ChevronDown
                        className={`w-4 h-4 text-[#8E8E93] shrink-0 transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    {isOpen && (
                      <div className="px-4 sm:px-5 pb-5 pt-1 space-y-3 border-t border-black/5">
                        {topicClips.length > 0 && (
                          <div className="space-y-2 pt-2">
                            {topicClips.map((clip) => (
                              <button
                                key={clip.id}
                                type="button"
                                data-testid="session-topic-clip-btn"
                                onClick={() => setActiveClip(clip)}
                                className="w-full p-3.5 rounded-2xl bg-[#AF52DE]/8 hover:bg-[#AF52DE]/14 border border-[#AF52DE]/20 flex items-center justify-between gap-3 text-left transition-colors group"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <span className="w-9 h-9 rounded-2xl bg-[#AF52DE] text-white inline-flex items-center justify-center shrink-0 shadow-2xs group-hover:scale-105 transition-transform">
                                    <Play className="w-4 h-4 fill-white" />
                                  </span>
                                  <div className="min-w-0 space-y-0.5">
                                    <p className="text-xs sm:text-sm font-bold text-[#1C1C1E] truncate">
                                      Ver clip del profe: {clip.title}
                                    </p>
                                    <p className="text-[11px] text-[#636366] truncate">
                                      Fragmento {formatClipRange(clip.startSeconds, clip.endSeconds)} ·{" "}
                                      {formatClipSeconds(clip.durationSeconds)}
                                      {clip.summary ? ` · ${clip.summary}` : ""}
                                    </p>
                                  </div>
                                </div>
                                <span className="px-2.5 py-1 rounded-xl bg-white text-[#8944AB] text-[11px] font-bold border border-[#AF52DE]/20 shrink-0">
                                  Reproducir
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                        {topic.keyTakeaways && topic.keyTakeaways.length > 0 && (
                          <div className="p-3.5 rounded-2xl bg-emerald-50/60 border border-emerald-200/70 space-y-1.5">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 block">
                              Ideas clave del capítulo
                            </span>
                            <ul className="space-y-1">
                              {topic.keyTakeaways.map((idea, kIdx) => (
                                <li
                                  key={kIdx}
                                  className="text-xs sm:text-sm text-[#1C1C1E] flex items-start gap-2"
                                >
                                  <span className="text-emerald-600 font-bold">•</span>
                                  <span>{idea}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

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

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <FrictionLostButton
                            subjectId={session.subjectId}
                            cohortId={effectiveCohortId}
                            sessionId={session.id}
                            signalType="LOST_HERE"
                            targetKey={`session:${session.id}:topic:${idx}`}
                          />
                          <button
                            type="button"
                            onClick={() => jumpToMinute(topic.startMinute)}
                            className="text-xs font-semibold text-[#007AFF] hover:underline"
                          >
                            Ver en transcripción (min {topic.startMinute}) →
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {(() => {
                const matchedIds = new Set<string>();
                topics.forEach((t, idx) => {
                  matchClipsForSessionTopic(
                    localClips,
                    idx,
                    t.title,
                    t.startMinute,
                    t.endMinute
                  ).forEach((c) => matchedIds.add(c.id));
                });
                const unmatchedClips = localClips.filter((c) => !matchedIds.has(c.id));
                if (unmatchedClips.length === 0) return null;
                return (
                  <div className="apple-card p-4 sm:p-5 rounded-3xl border border-black/5 bg-white space-y-2.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93] flex items-center gap-1.5">
                      <Film className="w-3.5 h-3.5 text-[#AF52DE]" />
                      <span>Clips de video de esta clase</span>
                    </span>
                    <div className="space-y-2">
                      {unmatchedClips.map((clip) => (
                        <button
                          key={clip.id}
                          type="button"
                          data-testid="session-topic-clip-btn"
                          onClick={() => setActiveClip(clip)}
                          className="w-full p-3 rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-between gap-3 text-left transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-8 h-8 rounded-xl bg-[#AF52DE] text-white inline-flex items-center justify-center shrink-0">
                              <Play className="w-3.5 h-3.5 fill-white" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#1C1C1E] truncate">
                                {clip.title}
                              </p>
                              <p className="text-[11px] text-[#636366] truncate">
                                {formatClipRange(clip.startSeconds, clip.endSeconds)} ·{" "}
                                {formatClipSeconds(clip.durationSeconds)}
                              </p>
                            </div>
                          </div>
                          <span className="text-xs font-semibold text-[#8944AB] shrink-0">
                            Ver clip
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </>
          )}
        </section>
      )}

      {/* TAB 3: TRANSCRIPCIÓN INTERACTIVA */}
      {activeTab === "transcript" && (
        <section className="space-y-4">
          {/* Controles + Buscador + Ocultar relleno + Marcar momento */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 bg-white px-3 py-2 rounded-2xl border border-black/10 flex-1">
              <Search className="w-4 h-4 text-[#8E8E93] shrink-0" />
              <input
                type="text"
                value={transcriptQuery}
                onChange={(e) => setTranscriptQuery(e.target.value)}
                placeholder="Buscar dentro de la transcripción..."
                className="flex-1 bg-transparent text-xs text-[#1C1C1E] outline-none"
              />
              {cleanQuery && (
                <span className="text-[10px] font-bold text-[#007AFF]">
                  {matchCount}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {logisticsCount > 0 && (
                <button
                  type="button"
                  data-testid="toggle-hide-logistics-btn"
                  onClick={() => setHideLogistics((v) => !v)}
                  className={`min-h-[40px] px-3.5 rounded-2xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                    hideLogistics
                      ? "bg-[#007AFF]/10 border-[#007AFF]/20 text-[#007AFF]"
                      : "bg-white border-black/10 text-[#1C1C1E]"
                  }`}
                >
                  <span>
                    {hideLogistics
                      ? `Relleno oculto (${logisticsCount})`
                      : "Mostrando todo"}
                  </span>
                </button>
              )}

              <button
                type="button"
                data-testid="add-moment-toggle"
                onClick={() => setNewMomentOpen((v) => !v)}
                className="min-h-[40px] px-3.5 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E] inline-flex items-center gap-1.5 hover:bg-[#F2F2F7]"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>Marcar momento clave</span>
              </button>
            </div>
          </div>

          {/* Filtro por tipo de bloque (sin scroll horizontal) */}
          {segments.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "ALL", label: "Todos" },
                  { id: "CONCEPT", label: "Conceptos" },
                  { id: "EXAMPLE", label: "Ejemplos" },
                  { id: "EXAM_TIP", label: "Ojo parcial" },
                  { id: "TASK", label: "Tareas" },
                  { id: "QA", label: "Preguntas" },
                ] as Array<{ id: "ALL" | SessionSegmentKind; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setKindFilter(f.id)}
                  className={`min-h-[34px] px-3 rounded-full text-xs font-semibold transition-colors ${
                    kindFilter === f.id
                      ? "bg-[#1C1C1E] text-white"
                      : "bg-white text-[#636366] border border-black/5 hover:text-[#1C1C1E]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {newMomentOpen && (
            <div className="p-4 rounded-2xl bg-white border border-black/10 space-y-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(["exam", "doubt", "example"] as SessionMoment["tag"][]).map((tg) => (
                  <button
                    key={tg}
                    type="button"
                    onClick={() => setMomentTag(tg)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                      momentTag === tg
                        ? MOMENT_META[tg].badgeCls
                        : "bg-[#F2F2F7] text-[#8E8E93] border-transparent"
                    }`}
                  >
                    {MOMENT_META[tg].label}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  data-testid="moment-label-input"
                  value={momentLabel}
                  onChange={(e) => setMomentLabel(e.target.value)}
                  placeholder="¿Qué pasó aquí? Ej: El profe dio fórmula fija del parcial"
                  className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#F2F2F7] text-xs outline-none"
                />
                <button
                  type="button"
                  data-testid="save-moment-btn"
                  disabled={!momentLabel.trim()}
                  onClick={() =>
                    handleSaveMoment(momentTag, momentLabel, undefined, highlightedMinute ?? 0)
                  }
                  className="px-4 rounded-xl bg-[#007AFF] text-white text-xs font-semibold disabled:opacity-50"
                >
                  Guardar
                </button>
              </div>
            </div>
          )}

          {/* Lista de momentos marcados */}
          {moments.length > 0 && (
            <div className="apple-card p-4 rounded-3xl border border-black/5 bg-white space-y-2.5">
              <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                <button
                  type="button"
                  onClick={() => setMomentFilter("ALL")}
                  className={`px-2.5 py-1 rounded-full font-semibold ${
                    momentFilter === "ALL"
                      ? "bg-[#1C1C1E] text-white"
                      : "bg-[#F2F2F7] text-[#3A3A3C]"
                  }`}
                >
                  Momentos ({moments.length})
                </button>
                {(["exam", "doubt", "example"] as SessionMoment["tag"][]).map((tg) => (
                  <button
                    key={tg}
                    type="button"
                    onClick={() => setMomentFilter(tg)}
                    className={`px-2.5 py-1 rounded-full font-semibold border ${
                      momentFilter === tg
                        ? MOMENT_META[tg].badgeCls
                        : "bg-[#F2F2F7] text-[#8E8E93] border-transparent"
                    }`}
                  >
                    {MOMENT_META[tg].label}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                {filteredMoments.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#F2F2F7]/70 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                          MOMENT_META[m.tag].badgeCls
                        }`}
                      >
                        {MOMENT_META[m.tag].label}
                      </span>
                      <span className="font-semibold text-[#1C1C1E] truncate">
                        {m.label}
                      </span>
                      {m.startMinute !== undefined && (
                        <button
                          type="button"
                          onClick={() => jumpToMinute(m.startMinute!)}
                          className="text-[10px] font-bold text-[#007AFF] hover:underline shrink-0"
                        >
                          min {m.startMinute}
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteMoment(m.id)}
                      className="p-1 text-[#8E8E93] hover:text-[#FF3B30]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Transcripción agrupada por capítulos colapsables y párrafos limpios */}
          {segments.length === 0 ? (
            <div className="apple-card p-6 rounded-3xl border border-black/5 bg-white">
              <p className="text-xs text-[#8E8E93] italic">
                Esta sesión aún no tiene transcripción disponible.
              </p>
            </div>
          ) : filteredSegments.length === 0 ? (
            <div className="apple-card p-6 rounded-3xl border border-black/5 bg-white text-center space-y-2">
              <p className="text-xs text-[#636366]">
                No hay fragmentos que coincidan con el filtro actual.
              </p>
              <button
                type="button"
                onClick={() => {
                  setKindFilter("ALL");
                  setTranscriptQuery("");
                  setHideLogistics(false);
                }}
                className="text-xs font-semibold text-[#007AFF] hover:underline"
              >
                Mostrar toda la transcripción
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {chapterGroups.map((group) => {
                const isOpen = Boolean(openChapterIds[group.id] || cleanQuery);
                const chapterClips =
                  group.topicIndex >= 0
                    ? matchClipsForSessionTopic(
                        localClips,
                        group.topicIndex,
                        group.rawTopicTitle,
                        group.startMinute,
                        group.endMinute
                      )
                    : [];
                return (
                  <div
                    key={group.id}
                    className="apple-card rounded-3xl border border-black/5 bg-white overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2 hover:bg-black/[0.02]">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenChapterIds((prev) => ({
                            ...prev,
                            [group.id]: !isOpen,
                          }))
                        }
                        className="flex-1 min-w-0 p-4 sm:p-5 flex items-center gap-2.5 text-left"
                      >
                        <span className="px-2.5 py-1 rounded-xl bg-[#007AFF]/10 text-[#007AFF] text-[11px] font-bold shrink-0">
                          {group.timeRange}
                        </span>
                        <h3 className="text-sm font-bold text-[#1C1C1E] truncate">
                          {group.title}
                        </h3>
                        <span className="text-[11px] font-semibold text-[#8E8E93] shrink-0">
                          ({group.segments.length})
                        </span>
                      </button>

                      <div className="flex items-center gap-2 pr-4 sm:pr-5 shrink-0">
                        {chapterClips[0] && (
                          <button
                            type="button"
                            data-testid="transcript-chapter-clip-btn"
                            onClick={() => setActiveClip(chapterClips[0])}
                            className="min-h-[32px] px-2.5 py-1 rounded-xl bg-[#AF52DE]/12 text-[#8944AB] hover:bg-[#AF52DE]/20 text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                          >
                            <Play className="w-3 h-3 fill-[#8944AB]" />
                            <span>
                              Ver clip ({formatClipSeconds(chapterClips[0].durationSeconds)})
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={isOpen ? "Contraer capítulo" : "Expandir capítulo"}
                          onClick={() =>
                            setOpenChapterIds((prev) => ({
                              ...prev,
                              [group.id]: !isOpen,
                            }))
                          }
                          className="p-1 text-[#8E8E93] hover:text-[#1C1C1E]"
                        >
                          <ChevronDown
                            className={`w-4 h-4 transition-transform ${
                              isOpen ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="px-3 sm:px-5 pb-4 sm:pb-5 pt-1 space-y-2.5 border-t border-black/5">
                        {group.segments.length === 0 ? (
                          <p className="text-xs text-[#8E8E93] italic py-2 px-1">
                            Sin párrafos en este capítulo con el filtro actual.
                          </p>
                        ) : (
                          group.segments.map((seg, i) => {
                            const isTarget = highlightedMinute === seg.startMinute;
                            const kindMeta = seg.kind
                              ? SEGMENT_KIND_META[seg.kind]
                              : SEGMENT_KIND_META.CONCEPT;
                            return (
                              <div
                                key={`${group.id}-${i}`}
                                id={`seg-min-${seg.startMinute}`}
                                onMouseUp={() => {
                                  const sel = window.getSelection();
                                  const text = sel?.toString().trim() || "";
                                  if (!text) {
                                    setSelectedQuote(null);
                                    return;
                                  }
                                  const rect = sel!.getRangeAt(0).getBoundingClientRect();
                                  setSelectedQuote({
                                    text,
                                    minute: seg.startMinute,
                                    rect: { top: rect.top, left: rect.left + rect.width / 2 },
                                  });
                                }}
                                onTouchEnd={() => {
                                  setTimeout(() => {
                                    const sel = window.getSelection();
                                    const text = sel?.toString().trim() || "";
                                    if (!text) return;
                                    const rect = sel!.getRangeAt(0).getBoundingClientRect();
                                    setSelectedQuote({
                                      text,
                                      minute: seg.startMinute,
                                      rect: { top: rect.top, left: rect.left + rect.width / 2 },
                                    });
                                  }, 80);
                                }}
                                className={`p-3 sm:p-3.5 rounded-2xl transition-colors flex flex-col gap-1.5 ${
                                  isTarget
                                    ? "bg-[#007AFF]/10 ring-1 ring-[#007AFF]/30"
                                    : "bg-[#F2F2F7]/45 hover:bg-[#F2F2F7]"
                                }`}
                              >
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="px-2 py-0.5 rounded-lg bg-white text-[10px] font-bold text-[#007AFF] border border-black/5">
                                    {formatTimestampLabel(seg.startMinute, seg.startSeconds)}
                                  </span>
                                  {seg.speaker && (
                                    <span className="px-2 py-0.5 rounded-lg bg-[#AF52DE]/10 text-[10px] font-semibold text-[#8944AB]">
                                      {seg.speaker}
                                    </span>
                                  )}
                                  <span
                                    className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border ${kindMeta.badgeCls}`}
                                  >
                                    {kindMeta.label}
                                  </span>
                                </div>
                                <p className="text-xs sm:text-sm text-[#1C1C1E] leading-relaxed select-text">
                                  {renderSegmentText(seg.text)}
                                </p>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: PREGUNTAR A LA CLASE */}
      {activeTab === "ask" && (
        <section className="apple-card p-5 sm:p-6 rounded-3xl border border-black/5 bg-white space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#1C1C1E] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#AF52DE]" />
              <span>Pregúntale a tus clases</span>
            </h2>

            <div className="flex bg-[#F2F2F7] p-1 rounded-xl text-xs">
              <button
                type="button"
                onClick={() => setAskScope("session")}
                className={`px-3 py-1.5 rounded-lg font-semibold ${
                  askScope === "session" ? "bg-white text-[#1C1C1E] shadow-2xs" : "text-[#8E8E93]"
                }`}
              >
                Esta clase
              </button>
              <button
                type="button"
                onClick={() => setAskScope("subject")}
                className={`px-3 py-1.5 rounded-lg font-semibold ${
                  askScope === "subject" ? "bg-white text-[#1C1C1E] shadow-2xs" : "text-[#8E8E93]"
                }`}
              >
                Toda la materia
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              "¿Qué ejemplos concretos dio el profesor?",
              "¿Qué enfatizó que puede salir en el parcial?",
              "Explícame el concepto más difícil en términos simples",
            ].map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  setAskQuestion(chip);
                  handleAsk(undefined, chip);
                }}
                className="px-3 py-1.5 rounded-full bg-[#F2F2F7] hover:bg-[#007AFF]/10 hover:text-[#007AFF] text-[11px] font-medium text-[#3A3A3C]"
              >
                {chip}
              </button>
            ))}
          </div>

          <form onSubmit={(e) => handleAsk(e)} className="flex gap-2">
            <input
              type="text"
              value={askQuestion}
              onChange={(e) => setAskQuestion(e.target.value)}
              placeholder="Haz una pregunta sobre lo que explicó el profesor..."
              className="flex-1 min-h-[42px] px-4 rounded-2xl bg-[#F2F2F7] text-xs sm:text-sm outline-none"
            />
            <button
              type="submit"
              disabled={askLoading || !askQuestion.trim()}
              className="min-h-[42px] px-5 rounded-2xl bg-[#AF52DE] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {askLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>Preguntar</span>
            </button>
          </form>

          {askAnswer && (
            <div className="p-4 rounded-2xl bg-[#F2F2F7] space-y-3">
              <div className="text-xs sm:text-sm text-[#1C1C1E] leading-relaxed whitespace-pre-wrap">
                {askAnswer}
              </div>
              {askSources.length > 0 && (
                <div className="pt-2 border-t border-black/5 flex flex-wrap gap-1.5">
                  {askSources.map((src) => (
                    <Link
                      key={src.sessionId}
                      href={`/sessions/${src.sessionId}`}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white text-[#007AFF]"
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

      {/* Barra contextual flotante al seleccionar texto en la transcripción */}
      {selectedQuote && (
        <div
          style={{
            top: Math.max(68, selectedQuote.rect.top - 56),
            left: Math.max(12, Math.min(window.innerWidth - 310, selectedQuote.rect.left - 140)),
          }}
          className="fixed z-50 bg-white/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-black/10 p-2 flex items-center gap-1 flex-wrap max-w-[calc(100vw-24px)] sm:max-w-[350px]"
        >
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              handleSaveMoment(
                "exam",
                selectedQuote.text.slice(0, 70),
                selectedQuote.text,
                selectedQuote.minute
              )
            }
            className="px-2.5 py-1.5 rounded-xl bg-red-50 text-[#FF3B30] text-[11px] font-semibold"
          >
            Sale en parcial
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleLookupMeaning}
            className="px-2.5 py-1.5 rounded-xl bg-[#007AFF]/10 text-[#007AFF] text-[11px] font-semibold"
          >
            Significado
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setAskQuestion(`Explica este fragmento del min ${selectedQuote.minute}: "${selectedQuote.text.slice(0, 220)}"`);
              setSelectedQuote(null);
              setActiveTab("ask");
            }}
            className="px-2.5 py-1.5 rounded-xl bg-[#AF52DE]/10 text-[#8944AB] text-[11px] font-semibold"
          >
            Preguntar
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setSelectedQuote(null)}
            className="p-1.5 rounded-xl text-[#8E8E93] hover:bg-black/5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <DictionaryModal
        isOpen={dictOpen}
        onClose={() => setDictOpen(false)}
        queryText={dictQuery}
        loading={dictLoading}
        result={dictResult}
        error={dictError}
      />

      <SessionMiniExamModal
        isOpen={examOpen}
        onClose={() => setExamOpen(false)}
        sessionId={session.id}
        sessionTitle={session.title}
        loading={examLoading}
        error={examError}
        questions={examQuestions}
      />

      <SessionClipPlayerModal
        clip={activeClip}
        isOpen={Boolean(activeClip)}
        onClose={() => setActiveClip(null)}
        canDelete={true}
        onDeleted={(clipId) =>
          setLocalClips((prev) => prev.filter((c) => c.id !== clipId))
        }
        showSessionLink={false}
      />
    </div>
  );
}
