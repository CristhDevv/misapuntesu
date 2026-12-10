"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  Clock,
  MapPin,
  User,
  ArrowRight,
  CheckCircle2,
  Circle,
  Plus,
  Calendar,
  AlertCircle,
  BookOpen,
  ExternalLink,
  Flame,
  Check,
  X,
  Loader2,
  Radio,
  AlertTriangle,
  ClipboardList,
  Layers,
  Users,
  SlidersHorizontal,
} from "lucide-react";
import { QuickErrorModal } from "@/components/errors/QuickErrorModal";
import { TaskDetailModal, TaskDetailItem } from "@/components/tasks/TaskDetailModal";
import { CohortManagerModal } from "@/components/cohort/CohortManagerModal";
import type { CohortManagementData } from "@/server/cohort-queries";
import type { LearningGoalViewItem, LinkedStudyTopicSummary } from "@/lib/study-plan";
import { LearningGoalsCard } from "@/components/study-plan/LearningGoalsCard";
import type { DailyDoseSummaryView } from "@/lib/daily-dose";
import { DailyDoseCard } from "@/components/study-plan/DailyDoseCard";
import { setUserUiModeAction } from "@/server/cohort-actions";
import {
  formatDate,
  formatDateFull,
  formatDueTime,
  getCountdownBadge,
  parseCalendarDate,
  toCalendarDateIso,
} from "@/lib/utils";
import { isDeliverableTaskType, isExamTaskType } from "@/lib/sessions";
import { MASTERY_LEVELS, TASK_TYPES, TaskTypeKey, MasteryLevelKey } from "@/lib/validations";
import {
  toggleTaskAction,
  createTaskAction,
  toggleHabitCompletionAction,
  generateDailyBriefingAction,
} from "@/server/actions";
import { AINotificationsBell } from "@/components/ai/AINotificationsBell";
import { OfflineStatusBadge } from "@/components/offline/OfflineStatusBadge";
import { normalizeInlineLatexSymbols } from "@/lib/rich-text";
import { useSpanishAutocorrect } from "@/hooks/useSpanishAutocorrect";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface TodayViewProps {
  data: {
    dayOfWeek: number;
    todayDateLabel?: string;
    currentTime: string;
    currentOrNextClass?: {
      id: string;
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      room: string | null;
      blockType?: string;
      customTitle?: string | null;
      emoji?: string | null;
      color?: string | null;
      externalUrl?: string | null;
      resourceType?: string | null;
      currentStreak?: number;
      lastCompletedDate?: string | null;
      isCompletedToday?: boolean;
      subject?: {
        id: string;
        name: string;
        emoji: string;
        color: string;
        teacherName: string | null;
        defaultRoom: string | null;
      } | null;
    } | null;
    isHappeningNow: boolean;
    todaySchedules: Array<{
      id: string;
      startTime: string;
      endTime: string;
      room: string | null;
      blockType?: string;
      customTitle?: string | null;
      emoji?: string | null;
      color?: string | null;
      externalUrl?: string | null;
      resourceType?: string | null;
      currentStreak?: number;
      isCompletedToday?: boolean;
      subject?: {
        id: string;
        name: string;
        emoji: string;
        color: string;
        teacherName: string | null;
        defaultRoom: string | null;
      } | null;
    }>;
    upcomingTasks: Array<{
      id: string;
      subjectId: string;
      cohortId?: string | null;
      title: string;
      type: string;
      dueDate: Date;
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
      subject: {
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
    }>;
    upcomingDeliverables?: TodayViewProps["data"]["upcomingTasks"];
    upcomingExams?: TodayViewProps["data"]["upcomingTasks"];
    reviewNotes: Array<{
      id: string;
      title: string;
      studyMethod: string;
      masteryLevel: string;
      subject: {
        id: string;
        name: string;
        emoji: string;
        color: string;
      };
    }>;
    allSubjects: Array<{
      id: string;
      name: string;
      emoji: string;
      color: string;
      _count: { notes: number; tasks: number };
    }>;
    unreadNotificationsCount?: number;
    subjectNotesOptions?: Array<{
      id: string;
      title: string;
      subjectId: string;
    }>;
    upcomingExamErrorLogs?: Array<{
      id: string;
      subjectId: string;
      noteId: string | null;
      conceptLabel: string | null;
      whatIAnswered: string;
      correctAnswer: string;
      whyWrong: string;
      subject: { id: string; name: string; emoji: string; color: string };
      note: { id: string; title: string } | null;
    }>;
    flashcardsSummary?: {
      total: number;
      dueToday: number;
    };
  };
  cohortManagementData?: CohortManagementData | null;
  learningGoals?: {
    suggested: LearningGoalViewItem[];
    active: LearningGoalViewItem[];
    completed: LearningGoalViewItem[];
  };
  taskTopicsMap?: Record<string, LinkedStudyTopicSummary[]>;
  dailyDose?: DailyDoseSummaryView | null;
}

export function TodayView({
  data,
  cohortManagementData = null,
  learningGoals,
  taskTopicsMap,
  dailyDose = null,
}: TodayViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // AI Briefing State
  const [briefing, setBriefing] = useState<string | null>(null);
  const [isBriefingLoading, setIsBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  // Bitácora rápida de errores y detalle de tarea
  const [isQuickErrorOpen, setIsQuickErrorOpen] = useState(false);
  const [isCohortManagerOpen, setIsCohortManagerOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<TaskDetailItem | null>(null);
  const [optimisticTasks, setOptimisticTasks] = useState<Record<string, boolean>>({});
  const [pendingTaskIds, setPendingTaskIds] = useState<Record<string, boolean>>({});
  const [taskToggleError, setTaskToggleError] = useState<string | null>(null);
  const [optimisticHabits, setOptimisticHabits] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      localStorage.setItem("misapuntesu_ui_mode", "FULL");
    } catch {}
    window.dispatchEvent(new CustomEvent("misapuntesu:uimode-changed", { detail: "FULL" }));
  }, []);

  const handleSwitchToSimpleMode = () => {
    startTransition(async () => {
      const res = await setUserUiModeAction("SIMPLE");
      if (res.success) {
        try {
          localStorage.setItem("misapuntesu_ui_mode", "SIMPLE");
        } catch {}
        window.dispatchEvent(
          new CustomEvent("misapuntesu:uimode-changed", { detail: "SIMPLE" })
        );
        router.refresh();
      }
    });
  };

  useEffect(() => {
    setOptimisticTasks({});
    setOptimisticHabits({});
  }, [data]);

  // Modal para agregar tarea rápida
  const [isAddingTask, setIsAddingTask] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskSubjectId, setTaskSubjectId] = useState(data.allSubjects[0]?.id || "");
  const [taskType, setTaskType] = useState<TaskTypeKey>("HOMEWORK");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskDueTime, setTaskDueTime] = useState("23:59");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskGuideNoteId, setTaskGuideNoteId] = useState("");
  const { createChangeHandler, createKeyDownHandler, createBlurHandler } =
    useSpanishAutocorrect();

  useEffect(() => {
    setTaskDueDate((prev) => prev || toCalendarDateIso(new Date()));
  }, []);

  const handleGenerateBriefing = async () => {
    setIsBriefingLoading(true);
    setBriefingError(null);
    try {
      const res = await generateDailyBriefingAction();
      if (res.success) {
        setBriefing(res.data);
      } else {
        setBriefingError(res.error || "No se pudo generar el briefing con Gemini.");
      }
    } catch (err: unknown) {
      setBriefingError((err as Error)?.message || "No se pudo generar el briefing con Gemini.");
    } finally {
      setIsBriefingLoading(false);
    }
  };

  const handleToggleHabit = async (blockId: string, currentDone: boolean) => {
    setOptimisticHabits((prev) => ({ ...prev, [blockId]: !currentDone }));
    const res = await toggleHabitCompletionAction(blockId);
    if (!res?.success) {
      setOptimisticHabits((prev) => ({ ...prev, [blockId]: currentDone }));
      return;
    }
    startTransition(() => {
      router.refresh();
    });
  };

  const handleToggleTask = async (id: string, currentStatus: boolean) => {
    if (pendingTaskIds[id]) return;
    setPendingTaskIds((prev) => ({ ...prev, [id]: true }));
    setTaskToggleError(null);
    setOptimisticTasks((prev) => ({ ...prev, [id]: !currentStatus }));
    try {
      const res = await toggleTaskAction(id, !currentStatus);
      if (!res?.success) {
        setOptimisticTasks((prev) => ({ ...prev, [id]: currentStatus }));
        setTaskToggleError(
          res?.error || "No se pudo guardar el estado de la entrega. Intenta de nuevo."
        );
        return;
      }
      startTransition(() => {
        router.refresh();
      });
    } catch {
      setOptimisticTasks((prev) => ({ ...prev, [id]: currentStatus }));
      setTaskToggleError("No se pudo guardar el estado de la entrega. Revisa tu conexión.");
    } finally {
      setPendingTaskIds((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim() || !taskSubjectId) return;

    startTransition(async () => {
      await createTaskAction({
        subjectId: taskSubjectId,
        title: taskTitle.trim(),
        type: taskType,
        dueDate:
          parseCalendarDate(taskDueDate || toCalendarDateIso(new Date())) ?? new Date(),
        dueTime: taskDueTime || "23:59",
        description: taskDescription.trim(),
        guideNoteId: taskGuideNoteId || null,
      });
      setTaskTitle("");
      setTaskDescription("");
      setTaskGuideNoteId("");
      setTaskDueTime("23:59");
      setIsAddingTask(false);
      router.refresh();
    });
  };

  const active = data.currentOrNextClass;
  const isHabitOrExternal =
    active && (active.blockType === "HABIT" || active.blockType === "EXTERNAL_STUDY");

  const title = active
    ? isHabitOrExternal
      ? active.customTitle || (active.blockType === "HABIT" ? "Hábito Diario" : "Estudio Externo")
      : active.subject?.name || "Clase Universitaria"
    : null;

  const emoji = active
    ? isHabitOrExternal
      ? active.emoji || (active.blockType === "HABIT" ? "🔥" : "🚀")
    : active.subject?.emoji || "🎓"
    : "🎓";

  const color = active
    ? isHabitOrExternal
      ? active.color || (active.blockType === "HABIT" ? "#FF9500" : "#5856D6")
    : active.subject?.color || "#007AFF"
    : "#007AFF";

  const isCohortLeader =
    cohortManagementData?.myRole === "MONITOR" ||
    cohortManagementData?.myRole === "CO_MONITOR";

  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-200">
      {/* 1. Header estilo Apple Large Title con Acciones IA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p
              suppressHydrationWarning
              className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider capitalize"
            >
              {data.todayDateLabel || formatDateFull()}
            </p>
            <OfflineStatusBadge showWhenOnline />
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#1C1C1E] flex items-center gap-2">
            <span>Hoy</span>
            <span className="text-2xl animate-pulse">👋</span>
          </h1>
        </div>

        {/* Botones de Cabecera: Grupo + Mapa de calor (solo líderes) + Modo Sencillo + Registrar Error + Clase en Vivo + Briefing Gemini + Campana */}
        <div className="flex flex-wrap items-center gap-2">
          {isCohortLeader && (
            <Link
              href="/cohort/insights"
              data-testid="cohort-insights-link"
              className="min-h-[40px] flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-amber-50 hover:bg-amber-100 text-[#B25E00] border border-amber-200/80 text-xs font-semibold shadow-2xs transition-all active:scale-95"
              title="Ver mapa de calor de temas difíciles del grupo"
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Mapa de calor del grupo</span>
            </Link>
          )}

          <button
            type="button"
            onClick={() => setIsCohortManagerOpen(true)}
            data-testid="open-cohort-manager-btn"
            className="min-h-[40px] flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-white hover:bg-white/90 text-[#1C1C1E] border border-black/10 text-xs font-semibold shadow-2xs transition-all active:scale-95"
            title="Crear o gestionar tu grupo de carrera"
          >
            <Users className="w-3.5 h-3.5 text-[#007AFF]" />
            <span>{cohortManagementData ? "Mi grupo" : "Grupo"}</span>
          </button>

          <button
            type="button"
            onClick={handleSwitchToSimpleMode}
            disabled={isPending}
            data-testid="switch-to-simple-mode-btn"
            className="min-h-[40px] flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-white hover:bg-white/90 text-[#1C1C1E] border border-black/10 text-xs font-semibold shadow-2xs transition-all active:scale-95"
            title="Cambiar a Modo Sencillo (¿Qué hago hoy?)"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#007AFF]" />
            <span>Modo Sencillo</span>
          </button>

          <button
            type="button"
            onClick={() => setIsQuickErrorOpen(true)}
            className="min-h-[40px] flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-white hover:bg-white/90 text-[#1C1C1E] border border-black/10 text-xs font-semibold shadow-2xs transition-all active:scale-95"
            title="Registrar un error rápido en menos de 10 segundos"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
            <span>Registrar error</span>
          </button>

          <Link
            href="/live"
            className="min-h-[40px] flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-white hover:bg-white/90 text-[#1C1C1E] border border-black/10 text-xs font-semibold shadow-2xs transition-all active:scale-95"
            title="Abrir modo rápido para tomar apuntes durante una clase en vivo"
          >
            <Radio className="w-3.5 h-3.5 text-[#FF3B30]" />
            <span>Clase en vivo</span>
          </Link>

          <button
            onClick={handleGenerateBriefing}
            disabled={isBriefingLoading}
            className="flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white text-xs font-semibold shadow-xs hover:shadow-md transition-all active:scale-95 disabled:opacity-60"
            title="Genera un resumen estratégico de tu día con Gemini AI"
          >
            {isBriefingLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            )}
            <span>{isBriefingLoading ? "Consultando Gemini..." : "Briefing IA"}</span>
          </button>

          <AINotificationsBell initialCount={data.unreadNotificationsCount || 0} />
        </div>
      </div>

      {/* 2. Tarjeta de Briefing IA Diario (Apple Intelligence Frosted Card) */}
      {(briefing || briefingError) && (
        <section className="relative overflow-hidden rounded-3xl p-5 sm:p-6 bg-gradient-to-br from-indigo-50/90 via-purple-50/80 to-white border border-indigo-100/80 shadow-xs animate-in slide-in-from-top-4 duration-300">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-xl bg-indigo-600 text-white shadow-xs">
                <Sparkles className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[#1C1C1E]">Briefing Inteligente de Hoy</h3>
                <p className="text-[11px] text-[#8E8E93]">Generado por Gemini AI según tu horario y notas</p>
              </div>
            </div>
            <button
              onClick={() => {
                setBriefing(null);
                setBriefingError(null);
              }}
              className="p-1 rounded-full text-[#8E8E93] hover:text-[#1C1C1E] hover:bg-black/5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {briefing && (
            <div className="text-[#1C1C1E] text-xs sm:text-sm leading-relaxed pl-3 border-l-2 border-indigo-500/50 space-y-2 [&>p]:leading-relaxed [&>ul]:list-disc [&>ul]:pl-4 [&>ol]:list-decimal [&>ol]:pl-4 [&>ul]:space-y-1 [&>ol]:space-y-1">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  strong: ({ children }) => (
                    <strong className="font-bold text-[#1C1C1E] bg-indigo-50 px-1 py-0.5 rounded">
                      {children}
                    </strong>
                  ),
                  p: ({ children }) => <p className="mb-1.5 last:mb-0 leading-relaxed">{children}</p>,
                }}
              >
                {normalizeInlineLatexSymbols(briefing)}
              </ReactMarkdown>
            </div>
          )}

          {briefingError && (
            <p className="text-xs text-red-600 bg-red-50 p-3 rounded-xl border border-red-200">
              {briefingError}
            </p>
          )}
        </section>
      )}

      {/* 3.4 Dosis Diaria (aprendizaje activo + notificaciones Android) */}
      <DailyDoseCard initialDose={dailyDose} />

      {/* 3.5 Metas formativas medibles y sugerencias del agente */}
      {learningGoals && (
        <LearningGoalsCard
          goals={learningGoals}
          subjects={data.allSubjects.map((s) => ({ id: s.id, name: s.name, emoji: s.emoji }))}
        />
      )}

      {/* 3. Tarjeta Destacada: En Clase Ahora / Próxima Actividad (Híbrida) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#007AFF]" />
            <span>
              {data.isHappeningNow
                ? "En Curso Ahora"
                : isHabitOrExternal
                ? "Tu Próxima Rutina / Estudio"
                : "Tu Próxima Clase"}
            </span>
          </span>
          {active && (
            <span className="text-xs font-medium text-[#8E8E93]">
              {active.startTime} - {active.endTime}
            </span>
          )}
        </div>

        {active ? (
          <div
            className="apple-card p-5 sm:p-6 rounded-3xl relative overflow-hidden transition-all duration-200 border border-black/5 hover:shadow-md"
            style={{
              background: `linear-gradient(135deg, ${color}0D 0%, #FFFFFF 100%)`,
            }}
          >
            {/* Indicador de color lateral */}
            <div
              className="absolute top-0 left-0 bottom-0 w-2"
              style={{ backgroundColor: color }}
            />

            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <span className="text-3xl sm:text-4xl inline-block mb-1">{emoji}</span>
                  <h2 className="text-xl sm:text-2xl font-bold text-[#1C1C1E] tracking-tight truncate">
                    {title}
                  </h2>

                  {/* Metadatos según el tipo de bloque */}
                  {isHabitOrExternal ? (
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#8E8E93] pt-1">
                      <span className="flex items-center gap-1 font-semibold text-orange-600 bg-orange-50 px-2 py-0.5 rounded-full border border-orange-200/60">
                        <Flame className="w-3.5 h-3.5 fill-current" />
                        <span>{active.currentStreak || 0} días de racha</span>
                      </span>
                      {active.blockType === "HABIT" ? (
                        <span className="text-stone-500 font-medium">Hábito Diario</span>
                      ) : (
                        <span className="text-purple-600 font-medium">
                          {active.resourceType ? `Recurso: ${active.resourceType}` : "Estudio Externo"}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#8E8E93] pt-1">
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>
                          {active.room || active.subject?.defaultRoom || "Salón por definir"}
                        </span>
                      </span>
                      {active.subject?.teacherName && (
                        <span className="flex items-center gap-1">
                          <User className="w-3.5 h-3.5" />
                          <span>{active.subject.teacherName}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div
                  className="px-3 py-1 rounded-full text-xs font-semibold shrink-0"
                  style={{
                    backgroundColor: `${color}1A`,
                    color: color,
                  }}
                >
                  {data.isHappeningNow ? "En curso" : "Hoy"}
                </div>
              </div>

              {/* Botones de Acción según tipo */}
              <div className="flex flex-col sm:flex-row items-center gap-2 pt-2">
                {isHabitOrExternal ? (
                  <>
                    {(() => {
                      const habitDone = optimisticHabits[active.id] ?? Boolean(active.isCompletedToday);
                      return (
                        <button
                          onClick={() => handleToggleHabit(active.id, habitDone)}
                          className={`w-full sm:flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-2xl text-sm font-semibold transition-all active:scale-[0.98] ${
                            habitDone
                              ? "bg-emerald-500 text-white shadow-xs"
                              : "bg-orange-500 text-white hover:bg-orange-600 shadow-xs"
                          }`}
                        >
                          {habitDone ? (
                            <>
                              <Check className="w-4 h-4 stroke-[3]" />
                              <span>¡Cumplido Hoy! 🎉</span>
                            </>
                          ) : (
                            <>
                              <Flame className="w-4 h-4" />
                              <span>Completar Rutina de Hoy</span>
                            </>
                          )}
                        </button>
                      );
                    })()}

                    {active.externalUrl && (
                      <a
                        href={active.externalUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-black/5 hover:bg-black/10 text-[#1C1C1E] text-sm font-semibold transition-all active:scale-95"
                      >
                        <ExternalLink className="w-4 h-4 text-purple-600" />
                        <span>Abrir recurso</span>
                      </a>
                    )}
                  </>
                ) : (
                  active.subject && (
                    <div className="w-full flex flex-col sm:flex-row items-center gap-2">
                      <Link
                        href={`/live?subjectId=${active.subject.id}`}
                        className="w-full sm:flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-2xl text-sm font-semibold text-white transition-all shadow-sm active:scale-[0.98]"
                        style={{ backgroundColor: color }}
                      >
                        <Radio className="w-4 h-4" />
                        <span>Tomar notas en vivo</span>
                      </Link>
                      <Link
                        href={`/subjects/${active.subject.id}`}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-black/5 hover:bg-black/10 text-[#1C1C1E] text-sm font-semibold transition-all active:scale-95"
                      >
                        <span>Abrir cuaderno</span>
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="apple-card p-6 rounded-3xl text-center text-xs text-[#8E8E93] border border-black/5">
            🎉 ¡No tienes actividades pendientes en este momento! Aprovecha para repasar tus apuntes.
          </div>
        )}
      </section>

      {/* 3.5 Estudio de Flashcards (acceso directo móvil y escritorio) */}
      <section className="space-y-2.5">
        <Link
          href="/flashcards"
          className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 hover:border-[#007AFF]/25 transition-all group"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#1C1C1E] group-hover:text-[#007AFF] transition-colors truncate">
                {data.flashcardsSummary && data.flashcardsSummary.dueToday > 0
                  ? `${data.flashcardsSummary.dueToday} ${
                      data.flashcardsSummary.dueToday === 1
                        ? "flashcard pendiente"
                        : "flashcards pendientes"
                    } por repasar hoy`
                  : data.flashcardsSummary && data.flashcardsSummary.total > 0
                  ? `Estudio de Flashcards · ${data.flashcardsSummary.total} tarjetas listas`
                  : "Estudio de Flashcards"}
              </p>
              <p className="text-xs text-[#636366] truncate">
                Repasa con tarjetas pastel, mazos opcionales y repaso espaciado.
              </p>
            </div>
          </div>
          <span className="self-start sm:self-auto min-h-[38px] px-4 rounded-2xl bg-[#007AFF]/10 text-[#007AFF] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 group-hover:bg-[#007AFF] group-hover:text-white transition-colors">
            <span>Abrir estudio</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </Link>
      </section>

      {/* 3.6 Repaso de errores antes del parcial */}
      {data.upcomingExamErrorLogs && data.upcomingExamErrorLogs.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
              <span>Repaso de errores antes del parcial</span>
            </span>
          </div>

          <div className="bg-white rounded-3xl p-4 sm:p-5 border border-amber-200/80 shadow-2xs space-y-2.5">
            {data.upcomingExamErrorLogs.slice(0, 4).map((err) => (
              <Link
                key={err.id}
                href={`/subjects/${err.subject.id}?tab=errors`}
                className="flex items-start justify-between gap-3 p-3 rounded-2xl bg-amber-50/50 hover:bg-amber-50 border border-amber-200/60 transition-colors group"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#8E8E93]">
                    <span>{err.subject.emoji}</span>
                    <span>{err.subject.name}</span>
                  </div>
                  <p className="text-xs font-bold text-[#1C1C1E] truncate group-hover:text-[#007AFF]">
                    {err.note?.title || err.conceptLabel || "Concepto general"}
                  </p>
                  <p className="text-[11px] text-emerald-700 truncate">
                    Correcto: {err.correctAnswer}
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-[#8E8E93] group-hover:text-[#007AFF] shrink-0 mt-1" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 4. Próximas Entregas (Talleres y Lecturas) */}
      {(() => {
        const deliverablesList = (
          data.upcomingDeliverables ||
          data.upcomingTasks.filter((t) => isDeliverableTaskType(t.type))
        ).filter((t) => optimisticTasks[t.id] !== true);
        const examsList = (
          data.upcomingExams ||
          data.upcomingTasks.filter((t) => isExamTaskType(t.type))
        ).filter((t) => optimisticTasks[t.id] !== true);

        const renderTaskCard = (task: TodayViewProps["data"]["upcomingTasks"][number]) => {
          const isCompleted = optimisticTasks[task.id] ?? task.isCompleted;
          const isToggling = Boolean(pendingTaskIds[task.id]);
          const countdown = getCountdownBadge(task.dueDate, task.dueTime);
          const typeConfig = TASK_TYPES[task.type as TaskTypeKey] || TASK_TYPES.HOMEWORK;
          let resourcesCount = 0;
          try {
            const parsed = JSON.parse(task.resourcesJson || "[]");
            if (Array.isArray(parsed)) resourcesCount = parsed.length;
          } catch {}

          return (
            <div
              key={task.id}
              onClick={() => setSelectedTask(task)}
              className="apple-card p-3.5 sm:p-4 rounded-2xl border border-black/5 bg-white flex items-start gap-3 transition-all duration-150 hover:shadow-sm hover:border-[#007AFF]/25 group cursor-pointer"
            >
              <button
                type="button"
                disabled={isToggling}
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleTask(task.id, isCompleted);
                }}
                className="mt-0.5 p-1 -m-1 text-[#8E8E93] hover:text-[#007AFF] transition-colors shrink-0 active:scale-90 disabled:opacity-50"
                title={isCompleted ? "Marcar como pendiente" : "Marcar como completada"}
              >
                {isCompleted ? (
                  <CheckCircle2 className="w-5 h-5 text-[#34C759] fill-[#34C759]/20" />
                ) : (
                  <Circle className="w-5 h-5" />
                )}
              </button>

              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#8E8E93] flex items-center gap-1 truncate">
                    <span>{task.subject.emoji}</span>
                    <span className="truncate">{task.subject.name}</span>
                  </span>

                  <span
                    suppressHydrationWarning
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                      countdown.isUrgent
                        ? "bg-red-50 text-red-600 border border-red-200"
                        : "bg-[#F2F2F7] text-[#8E8E93]"
                    }`}
                  >
                    {countdown.label} · {formatDate(task.dueDate)} · {formatDueTime(task.dueTime)}
                  </span>
                </div>

                <h4
                  className={`text-xs sm:text-sm font-semibold text-[#1C1C1E] leading-snug truncate group-hover:text-[#007AFF] transition-colors ${
                    isCompleted ? "line-through text-[#8E8E93]" : ""
                  }`}
                >
                  {typeConfig.emoji} {task.title}
                </h4>

                {task.description && (
                  <p className="text-[11px] text-[#636366] line-clamp-1">
                    {task.description}
                  </p>
                )}

                {(task.guideNote || resourcesCount > 0) && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#007AFF] font-medium">
                    {task.guideNote && (
                      <span className="truncate">📝 Guía: {task.guideNote.title}</span>
                    )}
                    {resourcesCount > 0 && (
                      <span>📎 {resourcesCount} {resourcesCount === 1 ? "enlace" : "enlaces"}</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        };

        return (
          <div className="space-y-6">
            {taskToggleError && (
              <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 flex items-center justify-between gap-2">
                <span>{taskToggleError}</span>
                <button
                  type="button"
                  onClick={() => setTaskToggleError(null)}
                  className="text-red-700 hover:text-red-900 font-semibold shrink-0"
                >
                  Cerrar
                </button>
              </div>
            )}
            {/* Sección Entregas */}
            <section className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider flex items-center gap-1.5">
                    <ClipboardList className="w-3.5 h-3.5 text-[#007AFF]" />
                    <span>Próximas Entregas</span>
                  </span>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#007AFF]/10 text-[#007AFF]">
                    {deliverablesList.length}
                  </span>
                </div>
                <button
                  onClick={() => {
                    setTaskType("HOMEWORK");
                    setIsAddingTask(true);
                  }}
                  className="text-xs font-semibold text-[#007AFF] hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agregar</span>
                </button>
              </div>

              {deliverablesList.length === 0 ? (
                <div className="apple-card p-5 rounded-2xl text-center text-xs text-[#8E8E93] border border-black/5">
                  ✨ ¡Al día! No tienes talleres ni lecturas pendientes.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {deliverablesList.map(renderTaskCard)}
                </div>
              )}
            </section>

            {/* Sección Parciales */}
            <section className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#FF3B30]" />
                    <span>Próximos Parciales</span>
                  </span>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FF3B30]/10 text-[#FF3B30]">
                    {examsList.length}
                  </span>
                </div>
                <button
                  onClick={() => {
                    setTaskType("EXAM");
                    setIsAddingTask(true);
                  }}
                  className="text-xs font-semibold text-[#007AFF] hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agregar</span>
                </button>
              </div>

              {examsList.length === 0 ? (
                <div className="apple-card p-5 rounded-2xl text-center text-xs text-[#8E8E93] border border-black/5">
                  🎯 Sin parciales ni quizzes próximos registrados.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {examsList.map(renderTaskCard)}
                </div>
              )}
            </section>
          </div>
        );
      })()}

      {/* 5. Para Repasar Hoy (Semáforo de Estudio) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 text-[#FF2D55]" />
            <span>Para Repasar Hoy (Semáforo de Estudio)</span>
          </span>
          <span className="text-xs text-[#8E8E93]">
            {data.reviewNotes.length} temas clave
          </span>
        </div>

        {data.reviewNotes.length === 0 ? (
          <div className="apple-card p-5 rounded-2xl text-center text-xs text-[#8E8E93] border border-black/5">
            🟢 ¡Excelente! No tienes apuntes marcados como &quot;Me cuesta&quot; o &quot;Repasando&quot;.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {data.reviewNotes.map((note) => {
              const mastery =
                MASTERY_LEVELS[note.masteryLevel as MasteryLevelKey] || MASTERY_LEVELS.YELLOW_MEDIUM;

              return (
                <Link
                  key={note.id}
                  href={`/subjects/${note.subject.id}/notes/${note.id}`}
                  className="apple-card p-4 rounded-2xl border border-black/5 hover:shadow-sm transition-all flex flex-col justify-between group active:scale-[0.99]"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[11px] font-medium text-[#8E8E93] flex items-center gap-1 truncate max-w-[180px]">
                        <span>{note.subject.emoji}</span>
                        <span className="truncate">{note.subject.name}</span>
                      </span>

                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 ${mastery.bg} ${mastery.text} ${mastery.border}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${mastery.dot}`} />
                        <span>{mastery.label}</span>
                      </span>
                    </div>

                    <h3 className="text-sm font-bold text-[#1C1C1E] group-hover:text-[#007AFF] transition-colors line-clamp-2">
                      {note.title}
                    </h3>
                  </div>

                  <div className="pt-3 mt-2 border-t border-black/5 flex items-center justify-between text-[11px] text-[#8E8E93]">
                    <span className="uppercase text-[10px] tracking-wider font-semibold">
                      {note.studyMethod === "CORNELL"
                        ? "🗂️ Cornell"
                        : note.studyMethod === "FEYNMAN"
                        ? "🧠 Feynman"
                        : "📝 Modo Libre"}
                    </span>
                    <span className="flex items-center gap-1 font-semibold text-[#007AFF] group-hover:translate-x-0.5 transition-transform">
                      <span>Repasar</span>
                      <ArrowRight className="w-3 h-3" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* 6. Accesos Directos a Cuadernos */}
      <section className="space-y-3 pt-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 text-[#34C759]" />
            <span>Tus Cuadernos de Estudio</span>
          </span>
          <Link href="/subjects" className="text-xs font-semibold text-[#007AFF] hover:underline">
            Ver todas ({data.allSubjects.length})
          </Link>
        </div>

        {data.allSubjects.length === 0 ? (
          <div className="apple-card p-8 rounded-3xl border border-black/5 text-center space-y-3">
            <BookOpen className="w-10 h-10 text-[#007AFF] mx-auto opacity-50" />
            <h3 className="text-base font-bold text-[#1C1C1E]">
              ¡Bienvenido a tu Cuaderno Universitario!
            </h3>
            <p className="text-xs text-[#8E8E93] max-w-sm mx-auto">
              Aún no tienes materias registradas. Agrega tus materias del semestre para comenzar a tomar apuntes adaptativos, organizar tus horarios y calcular tus notas de salvación.
            </p>
            <Link
              href="/subjects"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-blue-600 transition-all shadow-xs active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>Registrar mi primera materia</span>
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {data.allSubjects.map((sub) => (
              <Link
                key={sub.id}
                href={`/subjects/${sub.id}`}
                className="apple-card p-4 rounded-2xl border border-black/5 hover:shadow-xs transition-all flex flex-col justify-between group active:scale-[0.98]"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-2xl">{sub.emoji}</span>
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: sub.color }}
                    />
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-[#1C1C1E] group-hover:text-[#007AFF] transition-colors truncate">
                    {sub.name}
                  </h4>
                </div>
                <p className="text-[11px] text-[#8E8E93] pt-2 mt-1 border-t border-black/5">
                  {sub._count.notes} {sub._count.notes === 1 ? "apunte" : "apuntes"}
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Modal / Bottom Sheet: Agregar Entrega Rápida */}
      {isAddingTask && (
        <div
          onClick={() => setIsAddingTask(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl p-6 pb-[calc(env(safe-area-inset-bottom,12px)+16px)] sm:pb-6 space-y-4 animate-in slide-in-from-bottom-8 sm:zoom-in-95 duration-200"
          >
            <div className="sm:hidden w-10 h-1 rounded-full bg-black/15 mx-auto -mt-2 mb-1" aria-hidden="true" />
            <div className="flex items-center justify-between border-b border-black/5 pb-3">
              <h3 className="text-base font-bold text-[#1C1C1E]">
                Nueva Entrega o Parcial
              </h3>
              <button
                type="button"
                onClick={() => setIsAddingTask(false)}
                className="text-xs font-semibold text-[#8E8E93] hover:text-[#1C1C1E]"
              >
                Cerrar
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#8E8E93]">Materia</label>
                <select
                  value={taskSubjectId}
                  onChange={(e) => setTaskSubjectId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#F2F2F7] text-sm font-medium text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]"
                  required
                >
                  {data.allSubjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.emoji} {sub.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#8E8E93]">Título o Tema</label>
                <input
                  type="text"
                  lang="es"
                  spellCheck={true}
                  placeholder="Ej. Parcial 1 Capítulos 1 al 4, Taller en grupo..."
                  value={taskTitle}
                  onChange={createChangeHandler(taskTitle, setTaskTitle)}
                  onKeyDown={createKeyDownHandler(taskTitle, setTaskTitle)}
                  onBlur={createBlurHandler(setTaskTitle)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]"
                  required
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#8E8E93]">Tipo</label>
                  <select
                    value={taskType}
                    onChange={(e) => setTaskType(e.target.value as TaskTypeKey)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F2F2F7] text-sm font-medium text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]"
                  >
                    {Object.entries(TASK_TYPES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.emoji} {v.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#8E8E93]">Fecha límite</label>
                  <input
                    type="date"
                    value={taskDueDate}
                    onChange={(e) => setTaskDueDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#8E8E93]">Hora límite</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="time"
                      value={taskDueTime}
                      onChange={(e) => setTaskDueTime(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E]"
                    />
                    <button
                      type="button"
                      onClick={() => setTaskDueTime("23:59")}
                      className="px-2 py-2 rounded-xl text-[11px] font-semibold bg-[#F2F2F7] text-[#1C1C1E]"
                    >
                      11:59p
                    </button>
                    <button
                      type="button"
                      onClick={() => setTaskDueTime("12:00")}
                      className="px-2 py-2 rounded-xl text-[11px] font-semibold bg-[#F2F2F7] text-[#1C1C1E]"
                    >
                      12:00m
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#8E8E93]">Apunte guía (opcional)</label>
                  <select
                    value={taskGuideNoteId}
                    onChange={(e) => setTaskGuideNoteId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E]"
                  >
                    <option value="">Ninguno</option>
                    {(data.subjectNotesOptions || [])
                      .filter((n) => n.subjectId === taskSubjectId)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          📝 {n.title}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#8E8E93]">Descripción o guía (opcional)</label>
                <textarea
                  rows={2}
                  lang="es"
                  spellCheck={true}
                  placeholder="Instrucciones, temas o enlaces clave..."
                  value={taskDescription}
                  onChange={createChangeHandler(taskDescription, setTaskDescription)}
                  onKeyDown={createKeyDownHandler(taskDescription, setTaskDescription)}
                  onBlur={createBlurHandler(setTaskDescription)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] resize-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddingTask(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold text-[#8E8E93] hover:bg-black/5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isPending || !taskTitle.trim() || !taskSubjectId}
                  className="px-5 py-2.5 rounded-xl bg-[#007AFF] text-white text-xs font-semibold shadow-xs hover:bg-blue-600 transition-all disabled:opacity-50"
                >
                  {isPending ? "Guardando..." : "Crear Entrega"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <QuickErrorModal
        isOpen={isQuickErrorOpen}
        onClose={() => setIsQuickErrorOpen(false)}
        subjects={data.allSubjects.map((s) => ({
          id: s.id,
          name: s.name,
          emoji: s.emoji,
          color: s.color,
        }))}
        notes={data.subjectNotesOptions || []}
      />

      <TaskDetailModal
        task={selectedTask}
        isOpen={Boolean(selectedTask)}
        onClose={() => setSelectedTask(null)}
        subjectNotes={data.subjectNotesOptions || []}
        linkedTopics={selectedTask ? taskTopicsMap?.[selectedTask.id] : undefined}
        canManage={!selectedTask?.cohortId || isCohortLeader}
      />

      <CohortManagerModal
        isOpen={isCohortManagerOpen}
        onClose={() => setIsCohortManagerOpen(false)}
        managementData={cohortManagementData}
      />

      {data.allSubjects.length > 0 && (
        <button
          type="button"
          data-testid="mobile-fab-today"
          aria-label="Nueva entrega o parcial"
          onClick={() => {
            setTaskType("HOMEWORK");
            setIsAddingTask(true);
          }}
          className="md:hidden fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom,8px))] z-30 w-13 h-13 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white shadow-lg shadow-[#007AFF]/30 flex items-center justify-center active:scale-90 transition-transform"
        >
          <Plus className="w-6 h-6" />
        </button>
      )}
    </div>
  );
}
