"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  X,
  Clock,
  Calendar,
  CheckCircle2,
  Circle,
  ExternalLink,
  BookOpen,
  Sparkles,
  Loader2,
  Lock,
  HelpCircle,
} from "lucide-react";
import type { GuidedTaskItem } from "@/server/cohort-queries";
import {
  toggleStudentTaskDoneAction,
  toggleStudentTaskStepAction,
} from "@/server/cohort-actions";
import { explainTaskEasyAction } from "@/server/tutor-actions";
import {
  getMyPrivateDraftAction,
  getTaskGroupSynthesisAction,
} from "@/server/antiplagiarism-actions";
import { getMySocraticReviewsAction } from "@/server/rubric-audit-actions";
import { translateTaskRubricAction } from "@/server/learning-pack-actions";
import { enqueueOfflineMutation } from "@/lib/offline/sync-queue";
import { parseRubricJson, parseSurvivalBlocksJson } from "@/lib/academic/survival-blocks";
import { formatDate, formatDueTime, getCountdownBadge } from "@/lib/utils";
import { TASK_TYPES, TaskTypeKey } from "@/lib/validations";
import type { LinkedStudyTopicSummary } from "@/lib/study-plan";
import { TaskLinkedTopicsBox } from "@/components/study-plan/TaskLinkedTopicsBox";
import { TaskRubricAndBlocksSection } from "@/components/academic/TaskRubricAndBlocksSection";
import {
  PrivateDraftEditorCard,
  type PrivateDraftData,
} from "@/components/integrity/PrivateDraftEditorCard";
import {
  SocraticRubricReviewPanel,
  type SocraticReviewViewItem,
} from "@/components/integrity/SocraticRubricReviewPanel";
import {
  AnonymousSynthesisBoard,
  type AnonymousSynthesisViewData,
} from "@/components/integrity/AnonymousSynthesisBoard";
import { PostDueReferenceGallery } from "@/components/integrity/PostDueReferenceGallery";

export type GuidedTaskViewItem = GuidedTaskItem & {
  rubricJson?: string | null;
  survivalBlocksJson?: string | null;
  dueAtUtc?: Date | string | null;
  galleryUnlockAtUtc?: Date | string | null;
  socraticMaxReviews?: number | null;
  isGalleryUnlocked?: boolean;
  galleryUnlockAtIso?: string | null;
};

interface GuidedTaskMissionModalProps {
  task: GuidedTaskViewItem | null;
  isOpen: boolean;
  onClose: () => void;
  linkedTopics?: LinkedStudyTopicSummary[];
  canManage?: boolean;
}

type MissionModalTab = "details" | "guide" | "draft" | "group";

interface ParsedResource {
  id?: string;
  title: string;
  url: string;
}

function parseResources(jsonStr: string): ParsedResource[] {
  if (!jsonStr) return [];
  try {
    const parsed = JSON.parse(jsonStr);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ParsedResource =>
        Boolean(item) && typeof item.title === "string" && typeof item.url === "string"
    );
  } catch {
    return [];
  }
}

export function GuidedTaskMissionModal({
  task,
  isOpen,
  onClose,
  linkedTopics,
  canManage = false,
}: GuidedTaskMissionModalProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [activeTab, setActiveTab] = useState<MissionModalTab>("details");
  const [completedStepIds, setCompletedStepIds] = useState<string[]>([]);
  const [isCompleted, setIsCompleted] = useState(false);

  // Tutor IA "Me enredé / Explícamelo fácil"
  const [question, setQuestion] = useState("");
  const [tutorLoading, setTutorLoading] = useState(false);
  const [tutorMarkdown, setTutorMarkdown] = useState<string | null>(null);
  const [tutorError, setTutorError] = useState<string | null>(null);
  const [remainingToday, setRemainingToday] = useState<number | null>(null);

  const [localRubricJson, setLocalRubricJson] = useState<string>("[]");
  const [localSurvivalBlocksJson, setLocalSurvivalBlocksJson] = useState<string>("[]");
  const [translatingRubric, setTranslatingRubric] = useState(false);

  const [draftLoaded, setDraftLoaded] = useState(false);
  const [draftState, setDraftState] = useState<PrivateDraftData | null>(null);
  const [reviewsState, setReviewsState] = useState<SocraticReviewViewItem[]>([]);
  const [quotaRemaining, setQuotaRemaining] = useState(3);
  const [maxQuota, setMaxQuota] = useState(3);
  const [synthesisLoaded, setSynthesisLoaded] = useState(false);
  const [synthesisState, setSynthesisState] = useState<AnonymousSynthesisViewData | null>(null);

  useEffect(() => {
    if (!task || !isOpen) return;
    setActiveTab("details");
    setCompletedStepIds(task.completedStepIds || []);
    setIsCompleted(task.isCompleted);
    setQuestion("");
    setTutorMarkdown(null);
    setTutorError(null);
    setRemainingToday(null);
    setLocalRubricJson(task.rubricJson || "[]");
    setLocalSurvivalBlocksJson(task.survivalBlocksJson || "[]");
    setDraftLoaded(false);
    setDraftState(null);
    setReviewsState([]);
    setQuotaRemaining(task.socraticMaxReviews ?? 3);
    setMaxQuota(task.socraticMaxReviews ?? 3);
    setSynthesisLoaded(false);
    setSynthesisState(null);

    let cancelled = false;
    Promise.all([
      getMyPrivateDraftAction(task.id).catch(() => null),
      getMySocraticReviewsAction(task.id).catch(() => null),
      getTaskGroupSynthesisAction(task.id).catch(() => null),
    ]).then(([draftRes, reviewsRes, synthRes]) => {
      if (cancelled) return;
      if (draftRes && draftRes.success && draftRes.data) {
        setDraftState({
          contentText: draftRes.data.contentText,
          approachSummary: draftRes.data.approachSummary,
          status: draftRes.data.status,
          galleryOptIn: draftRes.data.galleryOptIn,
          galleryAttribution: draftRes.data.galleryAttribution,
        });
      }
      if (reviewsRes && reviewsRes.success && reviewsRes.data) {
        setReviewsState(reviewsRes.data.reviews);
        setQuotaRemaining(reviewsRes.data.quota.remainingReviews);
        setMaxQuota(reviewsRes.data.quota.maxReviews);
      }
      setDraftLoaded(true);

      if (synthRes && synthRes.success && synthRes.data) {
        setSynthesisState(synthRes.data.synthesis);
      }
      setSynthesisLoaded(true);
    });

    return () => {
      cancelled = true;
    };
  }, [task, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !task) return null;

  const resources = parseResources(task.resourcesJson);
  const typeMeta = TASK_TYPES[task.type as TaskTypeKey] || TASK_TYPES.HOMEWORK;
  const effectiveCanManage = canManage || !task.cohortId;
  const parsedCriteria = parseRubricJson(localRubricJson);
  const parsedBlocks = parseSurvivalBlocksJson(localSurvivalBlocksJson);

  const handleToggleStep = (stepId: string) => {
    const prevSteps = completedStepIds;
    const exists = prevSteps.includes(stepId);
    const nextCompleted = !exists;
    const optimistic = nextCompleted
      ? [...prevSteps, stepId]
      : prevSteps.filter((id) => id !== stepId);
    setCompletedStepIds(optimistic);

    startTransition(async () => {
      try {
        const res = await toggleStudentTaskStepAction(task.id, stepId);
        if (res.success) {
          setCompletedStepIds(res.data.completedStepIds);
          setIsCompleted(res.data.isCompleted);
          router.refresh();
          return;
        }
      } catch {
        // fallback offline queue below
      }
      await enqueueOfflineMutation({
        idempotencyKey: `step-${task.id}-${stepId}-${Date.now()}`,
        type: "TASK_STEP_TOGGLE",
        payload: { taskId: task.id, stepId, completed: nextCompleted },
      }).catch(() => undefined);
    });
  };

  const handleTranslateRubric = async () => {
    if (translatingRubric) return;
    setTranslatingRubric(true);
    try {
      const res = await translateTaskRubricAction({ taskId: task.id });
      if (res.success && res.data) {
        setLocalRubricJson(JSON.stringify(res.data.criteria));
        setLocalSurvivalBlocksJson(JSON.stringify(res.data.survivalBlocks));
        router.refresh();
      }
    } finally {
      setTranslatingRubric(false);
    }
  };

  const handleToggleDone = () => {
    const prev = isCompleted;
    const next = !prev;
    setIsCompleted(next);

    startTransition(async () => {
      const res = await toggleStudentTaskDoneAction(task.id, next);
      if (!res.success) {
        setIsCompleted(prev);
        return;
      }
      setIsCompleted(res.data.isCompleted);
      router.refresh();
    });
  };

  const handleExplainEasy = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setTutorLoading(true);
    setTutorError(null);
    try {
      const res = await explainTaskEasyAction({
        taskId: task.id,
        question: question.trim() || undefined,
      });
      if (!res.success) {
        setTutorError(res.error || "No pudimos generar la explicación ahora.");
        return;
      }
      setTutorMarkdown(res.data.explanationMarkdown);
      setRemainingToday(res.data.remainingToday);
    } catch (err: unknown) {
      setTutorError((err as Error)?.message || "Ocurrió un error al consultar al tutor.");
    } finally {
      setTutorLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Misión: ${task.title}`}
      data-testid="guided-mission-modal"
    >
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full sm:max-w-2xl bg-[#F2F2F7] rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden">
        {/* Cabecera */}
        <div className="bg-white/80 backdrop-blur-xl border-b border-black/5 px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg">{task.subject.emoji}</span>
              <span className="text-xs font-bold text-[#007AFF]">
                {task.subject.name}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#F2F2F7] text-[11px] font-semibold text-[#636366]">
                {typeMeta.label}
              </span>
              {task.isShared && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#34C759]/15 text-[#1B7A34] text-[11px] font-semibold">
                  <Lock className="w-3 h-3" />
                  <span>Del grupo</span>
                </span>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-[#1C1C1E] leading-snug">
              {task.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar misión"
            className="min-w-[44px] min-h-[44px] rounded-full bg-[#F2F2F7] text-[#636366] hover:text-[#1C1C1E] inline-flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Pestañas segmentadas Apple HIG sin scroll horizontal */}
        <div className="bg-white/90 border-b border-black/5 px-4 sm:px-5 py-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 bg-[#E5E5EA]/70 p-1 rounded-2xl">
            {(
              [
                { id: "details", label: "Detalles" },
                { id: "guide", label: "Guía y Bloques" },
                { id: "draft", label: "Mi Borrador y Auditoría" },
                { id: "group", label: "Grupo" },
              ] as Array<{ id: MissionModalTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`mission-modal-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[38px] px-2 rounded-xl text-[11px] sm:text-xs font-semibold transition-all truncate text-center ${
                  activeTab === tab.id
                    ? "bg-white text-[#1C1C1E] shadow-2xs"
                    : "text-[#636366] hover:text-[#1C1C1E]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Contenido */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {activeTab === "guide" && (
            <div className="space-y-4">
              {parsedCriteria.length === 0 && parsedBlocks.length === 0 ? (
                <div className="bg-white rounded-3xl p-5 border border-black/5 text-center space-y-3">
                  <p className="text-sm font-bold text-[#1C1C1E]">
                    Aún no hay criterios traducidos ni bloques cortos
                  </p>
                  <p className="text-xs text-[#636366]">
                    Cuando se configure la rúbrica, verás aquí qué te califican y bloques cortos de 15–30 minutos para avanzar sin conexión o con PC.
                  </p>
                  {effectiveCanManage && (
                    <button
                      type="button"
                      disabled={translatingRubric}
                      onClick={handleTranslateRubric}
                      className="min-h-[44px] px-4 rounded-2xl bg-[#007AFF] text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-60"
                    >
                      {translatingRubric ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Sparkles className="w-4 h-4" />
                      )}
                      <span>
                        {translatingRubric
                          ? "Generando guía..."
                          : "Traducir rúbrica y crear bloques"}
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                <TaskRubricAndBlocksSection
                  taskId={task.id}
                  subjectId={task.subjectId}
                  cohortId={task.cohortId ?? null}
                  rubricJson={localRubricJson}
                  survivalBlocksJson={localSurvivalBlocksJson}
                  completedBlockIds={completedStepIds}
                  onToggleBlock={handleToggleStep}
                />
              )}
            </div>
          )}

          {activeTab === "draft" && (
            <div className="space-y-4">
              {!draftLoaded ? (
                <div className="flex items-center gap-2 p-6 rounded-3xl bg-white border border-black/5 text-xs font-semibold text-[#636366]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#007AFF]" />
                  <span>Cargando tu borrador privado y auditoría...</span>
                </div>
              ) : (
                <>
                  <PrivateDraftEditorCard
                    key={`draft-${task.id}`}
                    taskId={task.id}
                    dueAtUtc={task.dueAtUtc ?? null}
                    initialDraft={draftState}
                    onDraftSaved={(saved) => setDraftState(saved)}
                  />
                  <SocraticRubricReviewPanel
                    key={`socratic-${task.id}`}
                    taskId={task.id}
                    hasDraft={Boolean(draftState?.contentText?.trim())}
                    initialReviews={reviewsState}
                    quotaRemaining={quotaRemaining}
                    maxQuota={maxQuota}
                    onReviewCompleted={(review, remaining) => {
                      setQuotaRemaining(remaining);
                      setReviewsState((prev) =>
                        prev.some((r) => r.id === review.id)
                          ? prev.map((r) => (r.id === review.id ? review : r))
                          : [review, ...prev]
                      );
                    }}
                  />
                </>
              )}
            </div>
          )}

          {activeTab === "group" && (
            <div className="space-y-4">
              {!synthesisLoaded ? (
                <div className="flex items-center gap-2 p-6 rounded-3xl bg-white border border-black/5 text-xs font-semibold text-[#636366]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#007AFF]" />
                  <span>Cargando síntesis anónima del grupo...</span>
                </div>
              ) : (
                <AnonymousSynthesisBoard
                  key={`synth-${task.id}`}
                  taskId={task.id}
                  canManage={effectiveCanManage}
                  initialSynthesis={synthesisState}
                />
              )}
              <PostDueReferenceGallery
                key={`gallery-${task.id}`}
                taskId={task.id}
                unlocksAtIso={
                  task.galleryUnlockAtIso ??
                  (task.dueAtUtc ? new Date(task.dueAtUtc).toISOString() : null)
                }
                isUnlocked={Boolean(task.isGalleryUnlocked)}
              />
            </div>
          )}

          {activeTab === "details" && (
            <>
          {/* Fecha, hora y tiempo estimado (solo lectura) */}
          <div className="bg-white rounded-3xl p-4 border border-black/5 shadow-2xs space-y-2.5">
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[#1C1C1E]">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#F2F2F7]">
                <Calendar className="w-3.5 h-3.5 text-[#007AFF]" />
                {formatDate(task.dueDate)} · {formatDueTime(task.dueTime)}
              </span>
              <span
                suppressHydrationWarning
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#007AFF]/10 text-[#007AFF]"
              >
                {getCountdownBadge(task.dueDate, task.dueTime).label}
              </span>
              {task.estimatedMinutes && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#F2F2F7] text-[#636366]">
                  <Clock className="w-3.5 h-3.5" />
                  ~{task.estimatedMinutes} min
                </span>
              )}
            </div>

            {task.description && (
              <p className="text-sm text-[#3A3A3C] leading-relaxed whitespace-pre-wrap">
                {task.description}
              </p>
            )}
          </div>

          {/* Temas que debes estudiar antes de empezar */}
          <TaskLinkedTopicsBox taskId={task.id} topics={linkedTopics} />

          {/* Lista de pasos interactiva */}
          {task.steps.length > 0 && (
            <div
              className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs space-y-3"
              data-testid="mission-steps-checklist"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1C1C1E]">
                  Paso a paso para completarla
                </h3>
                <span className="text-xs font-semibold text-[#007AFF]">
                  {completedStepIds.length}/{task.steps.length} listos
                </span>
              </div>

              <div className="space-y-2">
                {task.steps.map((step, idx) => {
                  const checked = completedStepIds.includes(step.id);
                  return (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => handleToggleStep(step.id)}
                      data-testid={`mission-step-${step.id}`}
                      className={`w-full min-h-[48px] p-3 rounded-2xl border flex items-center gap-3 text-left transition-colors ${
                        checked
                          ? "bg-[#34C759]/10 border-[#34C759]/30"
                          : "bg-[#F2F2F7] border-black/5 hover:bg-[#E5E5EA]/70"
                      }`}
                    >
                      {checked ? (
                        <CheckCircle2 className="w-5 h-5 text-[#34C759] shrink-0" />
                      ) : (
                        <Circle className="w-5 h-5 text-[#8E8E93] shrink-0" />
                      )}
                      <span className="text-xs font-bold text-[#8E8E93] shrink-0">
                        {idx + 1}.
                      </span>
                      <span
                        className={`text-sm font-medium flex-1 ${
                          checked ? "line-through text-[#636366]" : "text-[#1C1C1E]"
                        }`}
                      >
                        {step.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Enlaces de la materia / apuntes personales */}
          <div className="bg-white rounded-3xl p-4 border border-black/5 shadow-2xs space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#8E8E93]">
              Materiales y tus apuntes
            </h3>
            <div className="flex flex-wrap gap-2">
              <Link
                href={
                  task.guideNoteId
                    ? `/subjects/${task.subjectId}/notes/${task.guideNoteId}`
                    : `/subjects/${task.subjectId}`
                }
                className="min-h-[44px] px-4 rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-[#1C1C1E] inline-flex items-center gap-2"
              >
                <BookOpen className="w-4 h-4 text-[#007AFF]" />
                <span>
                  {task.guideNoteId ? "Abrir apunte guía" : "Ir a mis apuntes de esta materia"}
                </span>
              </Link>

              {resources.map((res, idx) => (
                <a
                  key={res.id || `${res.url}-${idx}`}
                  href={res.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-4 rounded-2xl bg-[#007AFF]/10 hover:bg-[#007AFF]/15 text-xs font-semibold text-[#007AFF] inline-flex items-center gap-1.5"
                >
                  <span>{res.title}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ))}
            </div>
          </div>

          {/* Tutor anti-deserción: "Me enredé / Explícamelo fácil" */}
          <div
            className="bg-white rounded-3xl p-4 sm:p-5 border border-[#007AFF]/20 shadow-2xs space-y-3"
            data-testid="mission-easy-tutor-card"
          >
            <div className="flex items-start gap-2.5">
              <span className="w-9 h-9 rounded-2xl bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center shrink-0">
                <HelpCircle className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#1C1C1E]">
                  ¿Te enredaste con este tema?
                </h3>
                <p className="text-xs text-[#636366]">
                  Te lo explico en palabras simples, con ejemplo de la vida real y 2 ejercicios cortos.
                </p>
              </div>
            </div>

            <form onSubmit={handleExplainEasy} className="space-y-2.5">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Opcional: ¿En qué parte te enredaste? (ej. no entiendo el paso 2)"
                className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/30"
              />
              <button
                type="submit"
                disabled={tutorLoading}
                data-testid="explain-task-easy-btn"
                className="w-full min-h-[44px] px-4 rounded-2xl bg-[#007AFF]/10 hover:bg-[#007AFF]/15 text-[#007AFF] text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
              >
                {tutorLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Preparando explicación fácil...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Me enredé / Explícamelo fácil</span>
                  </>
                )}
              </button>
            </form>

            {tutorError && (
              <div className="p-3 rounded-2xl bg-[#FF3B30]/10 text-[#D70015] text-xs font-semibold">
                {tutorError}
              </div>
            )}

            {tutorMarkdown && (
              <div
                className="p-4 rounded-2xl bg-[#F2F2F7] border border-black/5 space-y-2"
                data-testid="tutor-explanation-output"
              >
                <div className="prose prose-sm max-w-none text-[#1C1C1E] prose-headings:text-[#1C1C1E] prose-strong:text-[#1C1C1E]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {tutorMarkdown}
                  </ReactMarkdown>
                </div>
                {remainingToday !== null && (
                  <p className="text-[11px] text-[#636366] pt-1 border-t border-black/5">
                    Te quedan {remainingToday} explicaciones disponibles hoy.
                  </p>
                )}
              </div>
            )}
          </div>
            </>
          )}
        </div>

        {/* Footer: Botón principal para marcar entrega como lista */}
        <div className="bg-white/80 backdrop-blur-xl border-t border-black/5 px-5 py-3.5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-2xl bg-[#F2F2F7] text-xs font-semibold text-[#3A3A3C]"
          >
            Cerrar
          </button>

          <button
            type="button"
            onClick={handleToggleDone}
            disabled={isPending}
            data-testid="toggle-mission-done-btn"
            className={`flex-1 min-h-[48px] px-5 rounded-2xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-all active:scale-95 ${
              isCompleted
                ? "bg-[#34C759]/15 text-[#1B7A34] border border-[#34C759]/30"
                : "bg-[#007AFF] hover:bg-[#0066D6] text-white shadow-xs"
            }`}
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>
              {isCompleted ? "Entrega lista (tocar para reabrir)" : "Marcar entrega como lista"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
