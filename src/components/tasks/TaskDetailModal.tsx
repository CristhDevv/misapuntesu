"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  X,
  Clock,
  Calendar,
  FileText,
  ExternalLink,
  Plus,
  Trash2,
  Check,
  CheckCircle2,
  Circle,
  Loader2,
  BookOpen,
  Link2,
  Sparkles,
} from "lucide-react";
import { TASK_TYPES, TaskTypeKey } from "@/lib/validations";
import {
  formatDate,
  formatDueTime,
  getCountdownBadge,
  parseCalendarDate,
  toCalendarDateIso,
} from "@/lib/utils";
import { updateTaskAction, deleteTaskAction, toggleTaskAction } from "@/server/actions";
import { toggleStudentTaskStepAction } from "@/server/cohort-actions";
import {
  getMyPrivateDraftAction,
  getTaskGroupSynthesisAction,
} from "@/server/antiplagiarism-actions";
import { getMySocraticReviewsAction } from "@/server/rubric-audit-actions";
import { translateTaskRubricAction } from "@/server/learning-pack-actions";
import { enqueueOfflineMutation } from "@/lib/offline/sync-queue";
import { parseRubricJson, parseSurvivalBlocksJson } from "@/lib/academic/survival-blocks";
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

export interface TaskResourceItem {
  id: string;
  title: string;
  url: string;
}

export interface TaskDetailItem {
  id: string;
  subjectId: string;
  cohortId?: string | null;
  title: string;
  type: string;
  dueDate: Date | string;
  dueTime?: string | null;
  dueAtUtc?: Date | string | null;
  galleryUnlockAtUtc?: Date | string | null;
  rubricJson?: string | null;
  survivalBlocksJson?: string | null;
  socraticMaxReviews?: number | null;
  completedStepIds?: string[];
  isGalleryUnlocked?: boolean;
  galleryUnlockAtIso?: string | null;
  description?: string | null;
  resourcesJson?: string | null;
  guideNoteId?: string | null;
  isCompleted: boolean;
  subject?: {
    id: string;
    name: string;
    emoji: string;
    color: string;
  };
  guideNote?: {
    id: string;
    title: string;
    attachmentsJson?: string | null;
    studyMethod?: string;
  } | null;
}

interface TaskDetailModalProps {
  task: TaskDetailItem | null;
  isOpen: boolean;
  onClose: () => void;
  subjectNotes: Array<{ id: string; title: string; subjectId?: string }>;
  linkedTopics?: LinkedStudyTopicSummary[];
  canManage?: boolean;
}

type TaskModalTab = "details" | "guide" | "draft" | "group";

function parseResources(jsonStr?: string | null): TaskResourceItem[] {
  if (!jsonStr) return [];
  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function TaskDetailModal({
  task,
  isOpen,
  onClose,
  subjectNotes,
  linkedTopics,
  canManage = false,
}: TaskDetailModalProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [activeTab, setActiveTab] = useState<TaskModalTab>("details");
  const [title, setTitle] = useState("");
  const [type, setType] = useState<TaskTypeKey>("HOMEWORK");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("23:59");
  const [description, setDescription] = useState("");
  const [resources, setResources] = useState<TaskResourceItem[]>([]);
  const [guideNoteId, setGuideNoteId] = useState("");
  const [isAddingResource, setIsAddingResource] = useState(false);
  const [resTitle, setResTitle] = useState("");
  const [resUrl, setResUrl] = useState("");
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);

  const [localRubricJson, setLocalRubricJson] = useState<string>("[]");
  const [localSurvivalBlocksJson, setLocalSurvivalBlocksJson] = useState<string>("[]");
  const [completedBlockIds, setCompletedBlockIds] = useState<string[]>([]);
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
    setTitle(task.title);
    setType((task.type as TaskTypeKey) || "HOMEWORK");
    setDueDate(toCalendarDateIso(task.dueDate));
    setDueTime(task.dueTime || "23:59");
    setDescription(task.description || "");
    setResources(parseResources(task.resourcesJson));
    setGuideNoteId(task.guideNoteId || "");
    setIsCompleted(Boolean(task.isCompleted));
    setIsAddingResource(false);
    setSavedFeedback(false);
    setLocalRubricJson(task.rubricJson || "[]");
    setLocalSurvivalBlocksJson(task.survivalBlocksJson || "[]");
    setCompletedBlockIds(task.completedStepIds || []);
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

  const handleToggleCompleted = () => {
    if (!task) return;
    const nextCompleted = !isCompleted;
    setIsCompleted(nextCompleted);
    startTransition(async () => {
      const res = await toggleTaskAction(task.id, nextCompleted);
      if (!res?.success) {
        setIsCompleted(!nextCompleted);
        return;
      }
      router.refresh();
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !task) return null;

  const typeConfig = TASK_TYPES[type] || TASK_TYPES.HOMEWORK;
  const countdown = getCountdownBadge(task.dueDate, task.dueTime);
  const guideNoteAttachments = parseResources(task.guideNote?.attachmentsJson);
  const filteredNotes = subjectNotes.filter(
    (n) => !n.subjectId || n.subjectId === task.subjectId
  );

  const handleAddResource = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resTitle.trim() || !resUrl.trim()) return;
    const next = [
      ...resources,
      { id: `res_${Date.now()}`, title: resTitle.trim(), url: resUrl.trim() },
    ];
    setResources(next);
    setResTitle("");
    setResUrl("");
    setIsAddingResource(false);
  };

  const handleRemoveResource = (id: string) => {
    setResources((prev) => prev.filter((r) => r.id !== id));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    startTransition(async () => {
      const res = await updateTaskAction(task.id, {
        title: title.trim(),
        type,
        dueDate: parseCalendarDate(dueDate) ?? new Date(),
        dueTime: dueTime || "23:59",
        description: description.trim(),
        resourcesJson: JSON.stringify(resources),
        guideNoteId: guideNoteId || null,
      });

      if (res.success) {
        try {
          localStorage.setItem(
            `misapuntesu_task_${task.id}`,
            JSON.stringify({
              title: title.trim(),
              dueDate,
              dueTime,
              description: description.trim(),
              resources,
              guideNoteId: guideNoteId || null,
            })
          );
        } catch {
          // ignore storage errors
        }
        setSavedFeedback(true);
        router.refresh();
        setTimeout(() => {
          setSavedFeedback(false);
          onClose();
        }, 700);
      }
    });
  };

  const handleDelete = () => {
    startTransition(async () => {
      await deleteTaskAction(task.id);
      onClose();
      router.refresh();
    });
  };

  const effectiveCanManage = canManage || !task.cohortId;
  const parsedCriteria = parseRubricJson(localRubricJson);
  const parsedBlocks = parseSurvivalBlocksJson(localSurvivalBlocksJson);

  const handleToggleBlock = (blockId: string) => {
    const exists = completedBlockIds.includes(blockId);
    const nextCompleted = !exists;
    const optimistic = nextCompleted
      ? [...completedBlockIds, blockId]
      : completedBlockIds.filter((id) => id !== blockId);
    setCompletedBlockIds(optimistic);

    startTransition(async () => {
      try {
        const res = await toggleStudentTaskStepAction(task.id, blockId);
        if (res.success) {
          setCompletedBlockIds(res.data.completedStepIds);
          router.refresh();
          return;
        }
      } catch {
        // fallback offline queue below
      }
      await enqueueOfflineMutation({
        idempotencyKey: `step-${task.id}-${blockId}-${Date.now()}`,
        type: "TASK_STEP_TOGGLE",
        payload: { taskId: task.id, stepId: blockId, completed: nextCompleted },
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

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/35 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto animate-in slide-in-from-bottom-6 sm:zoom-in-95 duration-150"
      >
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-black/5">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {task.subject && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#F2F2F7] text-[#1C1C1E]">
                  {task.subject.emoji} {task.subject.name}
                </span>
              )}
              <span
                suppressHydrationWarning
                className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                  countdown.isUrgent
                    ? "bg-red-50 text-red-600 border border-red-200"
                    : "bg-[#F2F2F7] text-[#8E8E93]"
                }`}
              >
                {countdown.label} · {formatDate(task.dueDate)} · {formatDueTime(dueTime)}
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-bold text-[#1C1C1E] flex items-center gap-1.5">
              <span>{typeConfig.emoji}</span>
              <span className="truncate">{task.title}</span>
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#8E8E93] hover:text-[#1C1C1E] hover:bg-black/5 shrink-0"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pestañas segmentadas sin scroll horizontal */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 bg-[#F2F2F7] p-1 rounded-2xl">
          {(
            [
              { id: "details", label: "Detalles" },
              { id: "guide", label: "Guía y Bloques" },
              { id: "draft", label: "Mi Borrador y Auditoría" },
              { id: "group", label: "Grupo" },
            ] as Array<{ id: TaskModalTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              data-testid={`task-modal-tab-${tab.id}`}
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

        {activeTab === "guide" && (
          <div className="space-y-4">
            {parsedCriteria.length === 0 && parsedBlocks.length === 0 ? (
              <div className="p-5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-center space-y-3">
                <p className="text-xs font-semibold text-[#1C1C1E]">
                  Aún no hay criterios traducidos ni bloques cortos para esta entrega.
                </p>
                <p className="text-[11px] text-[#636366]">
                  Divide la entrega en pasos de 15–30 minutos para trabajar en papel o en PC.
                </p>
                {effectiveCanManage && (
                  <button
                    type="button"
                    disabled={translatingRubric}
                    onClick={handleTranslateRubric}
                    className="min-h-[40px] px-4 rounded-xl bg-[#007AFF] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {translatingRubric ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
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
                completedBlockIds={completedBlockIds}
                onToggleBlock={handleToggleBlock}
              />
            )}
          </div>
        )}

        {activeTab === "draft" && (
          <div className="space-y-4">
            {!draftLoaded ? (
              <div className="flex items-center gap-2 p-6 rounded-2xl bg-[#F2F2F7] text-xs font-semibold text-[#636366]">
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
              <div className="flex items-center gap-2 p-6 rounded-2xl bg-[#F2F2F7] text-xs font-semibold text-[#636366]">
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
        {/* Estado rápido de entrega */}
        <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#F2F2F7] border border-black/5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#1C1C1E]">
              {isCompleted ? "Actividad entregada" : "Pendiente por entregar"}
            </p>
            <p className="text-[11px] text-[#636366]">
              {isCompleted
                ? "Ya quedó marcada como realizada en tu plan."
                : "Márcala cuando la subas al campus o la termines."}
            </p>
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={handleToggleCompleted}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors active:scale-95 disabled:opacity-50 ${
              isCompleted
                ? "bg-[#34C759]/15 text-[#1f8b3c] border border-[#34C759]/30 hover:bg-[#34C759]/25"
                : "bg-white text-[#1C1C1E] border border-black/10 hover:border-[#007AFF]/40 hover:text-[#007AFF]"
            }`}
          >
            {isCompleted ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-[#34C759]" />
                <span>Entregada</span>
              </>
            ) : (
              <>
                <Circle className="w-4 h-4 text-[#8E8E93]" />
                <span>Marcar como entregada</span>
              </>
            )}
          </button>
        </div>

        {/* Temas que debes estudiar para esta actividad */}
        <TaskLinkedTopicsBox taskId={task.id} canManage={true} topics={linkedTopics} />

        {/* Formulario de detalle y edición */}
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 sm:col-span-2">
              <label className="text-xs font-semibold text-[#8E8E93]">Título</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#8E8E93] flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" />
                <span>Fecha límite</span>
              </label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#8E8E93] flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                <span>Hora de cierre</span>
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="time"
                  value={dueTime}
                  onChange={(e) => setDueTime(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
                />
                <button
                  type="button"
                  onClick={() => setDueTime("23:59")}
                  className={`px-2 py-2 rounded-xl text-[11px] font-semibold border transition-colors ${
                    dueTime === "23:59"
                      ? "bg-[#1C1C1E] text-white border-[#1C1C1E]"
                      : "bg-[#F2F2F7] text-[#1C1C1E] border-black/5"
                  }`}
                >
                  11:59p
                </button>
                <button
                  type="button"
                  onClick={() => setDueTime("12:00")}
                  className={`px-2 py-2 rounded-xl text-[11px] font-semibold border transition-colors ${
                    dueTime === "12:00"
                      ? "bg-[#1C1C1E] text-white border-[#1C1C1E]"
                      : "bg-[#F2F2F7] text-[#1C1C1E] border-black/5"
                  }`}
                >
                  12:00m
                </button>
              </div>
            </div>
          </div>

          {/* Descripción / Guía */}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#8E8E93] flex items-center gap-1">
              <BookOpen className="w-3.5 h-3.5" />
              <span>Descripción o guía de estudio</span>
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Temas que entran, instrucciones de entrega, rúbrica o notas clave..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#F2F2F7] text-xs sm:text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20 resize-y"
            />
          </div>

          {/* Apunte guía vinculado */}
          <div className="p-3.5 rounded-2xl bg-[#F2F2F7] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-[#1C1C1E] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>Apunte guía vinculado</span>
              </label>
              {guideNoteId && (
                <Link
                  href={`/subjects/${task.subjectId}/notes/${guideNoteId}`}
                  onClick={onClose}
                  className="text-xs font-semibold text-[#007AFF] hover:underline"
                >
                  Abrir apunte →
                </Link>
              )}
            </div>

            <select
              value={guideNoteId}
              onChange={(e) => setGuideNoteId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white border border-black/10 text-xs sm:text-sm text-[#1C1C1E]"
            >
              <option value="">Sin apunte guía vinculado</option>
              {filteredNotes.map((n) => (
                <option key={n.id} value={n.id}>
                  📝 {n.title}
                </option>
              ))}
            </select>

            {task.guideNote && guideNoteAttachments.length > 0 && (
              <div className="pt-1 space-y-1">
                <span className="text-[11px] font-semibold text-[#8E8E93] block">
                  Recursos del apunte guía:
                </span>
                {guideNoteAttachments.map((att) => (
                  <a
                    key={att.id}
                    href={att.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white text-xs font-medium text-[#007AFF] hover:underline"
                  >
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    <span className="truncate">{att.title}</span>
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Recursos y enlaces propios de la tarea */}
          <div className="p-3.5 rounded-2xl bg-[#F2F2F7] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#1C1C1E] flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-[#5856D6]" />
                <span>Enlaces de estudio de esta tarea ({resources.length})</span>
              </span>
              <button
                type="button"
                onClick={() => setIsAddingResource((p) => !p)}
                className="text-xs font-semibold text-[#007AFF] hover:underline flex items-center gap-0.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAddingResource ? "Cancelar" : "Agregar enlace"}</span>
              </button>
            </div>

            {isAddingResource && (
              <div className="p-2.5 rounded-xl bg-white border border-black/10 space-y-2">
                <input
                  type="text"
                  placeholder="Título (ej. Guía PDF del profe)"
                  value={resTitle}
                  onChange={(e) => setResTitle(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#F2F2F7] text-xs text-[#1C1C1E]"
                />
                <input
                  type="url"
                  placeholder="https://..."
                  value={resUrl}
                  onChange={(e) => setResUrl(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#F2F2F7] text-xs text-[#1C1C1E]"
                />
                <button
                  type="button"
                  onClick={handleAddResource}
                  className="px-3 py-1.5 rounded-lg bg-[#007AFF] text-white text-xs font-semibold"
                >
                  Añadir recurso
                </button>
              </div>
            )}

            {resources.length === 0 ? (
              <p className="text-[11px] text-[#8E8E93]">
                Sin enlaces añadidos todavía.
              </p>
            ) : (
              <div className="space-y-1.5">
                {resources.map((res) => (
                  <div
                    key={res.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white text-xs"
                  >
                    <a
                      href={res.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-[#007AFF] font-medium hover:underline truncate"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{res.title}</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleRemoveResource(res.id)}
                      className="p-1 text-[#8E8E93] hover:text-red-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Acciones inferiores */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-black/5">
            <button
              type="button"
              onClick={handleDelete}
              disabled={isPending}
              className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Eliminar</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-[#8E8E93] hover:bg-black/5"
              >
                Cerrar
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#007AFF] hover:bg-[#0062CC] text-white text-xs font-semibold flex items-center gap-1.5"
              >
                {isPending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : savedFeedback ? (
                  <Check className="w-3.5 h-3.5" />
                ) : null}
                <span>{savedFeedback ? "Guardado" : "Guardar cambios"}</span>
              </button>
            </div>
          </div>
        </form>
          </>
        )}
      </div>
    </div>
  );
}
