"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  Play,
  Clock,
  CheckCircle2,
  Circle,
  Megaphone,
  Users,
  SlidersHorizontal,
  ExternalLink,
  BookOpen,
  HeartHandshake,
  CalendarDays,
  X,
  MapPin,
  ArrowRight,
  PartyPopper,
  Flame,
} from "lucide-react";
import type {
  CohortManagementData,
  GuidedTaskItem,
  GuidedTodayOverview,
} from "@/server/cohort-queries";
import {
  setUserUiModeAction,
  toggleStudentTaskDoneAction,
} from "@/server/cohort-actions";
import { formatDate, formatDueTime, getCountdownBadge } from "@/lib/utils";
import { TASK_TYPES, TaskTypeKey } from "@/lib/validations";
import { CohortManagerModal } from "./CohortManagerModal";
import { GuidedTaskMissionModal, type GuidedTaskViewItem } from "./GuidedTaskMissionModal";
import type { LearningGoalViewItem, LinkedStudyTopicSummary } from "@/lib/study-plan";
import { LearningGoalsCard } from "@/components/study-plan/LearningGoalsCard";
import type { DailyDoseSummaryView } from "@/lib/daily-dose";
import { DailyDoseCard } from "@/components/study-plan/DailyDoseCard";
import { OfflineStatusBadge } from "@/components/offline/OfflineStatusBadge";

interface GuidedTodayViewProps {
  data: GuidedTodayOverview & {
    nextMission: GuidedTaskViewItem | null;
    todayTasks: GuidedTaskViewItem[];
    weekTasks: GuidedTaskViewItem[];
    completedTasks: GuidedTaskViewItem[];
    rescuePlan: Array<{ task: GuidedTaskViewItem; reasonLabel: string }>;
  };
  managementData: CohortManagementData | null;
  learningGoals?: {
    suggested: LearningGoalViewItem[];
    active: LearningGoalViewItem[];
    completed: LearningGoalViewItem[];
  };
  taskTopicsMap?: Record<string, LinkedStudyTopicSummary[]>;
  dailyDose?: DailyDoseSummaryView | null;
}

const WELCOME_DISMISSED_KEY = "misapuntesu_guided_welcome_dismissed";

export function GuidedTodayView({
  data,
  managementData,
  learningGoals,
  taskTopicsMap,
  dailyDose = null,
}: GuidedTodayViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [showWelcome, setShowWelcome] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<GuidedTaskViewItem | null>(null);
  const [optimisticDone, setOptimisticDone] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setOptimisticDone({});
  }, [data]);

  // Sincronizar Modo Sencillo con AppleAppShell sin desajuste de hidratación
  useEffect(() => {
    try {
      localStorage.setItem("misapuntesu_ui_mode", "SIMPLE");
      const dismissed = localStorage.getItem(WELCOME_DISMISSED_KEY);
      if (dismissed !== "1") {
        setShowWelcome(true);
      }
    } catch {
      // ignore storage failures
    }
    window.dispatchEvent(
      new CustomEvent("misapuntesu:uimode-changed", { detail: "SIMPLE" })
    );
  }, []);

  const handleDismissWelcome = () => {
    setShowWelcome(false);
    try {
      localStorage.setItem(WELCOME_DISMISSED_KEY, "1");
    } catch {
      // ignore
    }
  };

  const handleSwitchToFullMode = () => {
    startTransition(async () => {
      const res = await setUserUiModeAction("FULL");
      if (res.success) {
        try {
          localStorage.setItem("misapuntesu_ui_mode", "FULL");
        } catch {
          // ignore
        }
        window.dispatchEvent(
          new CustomEvent("misapuntesu:uimode-changed", { detail: "FULL" })
        );
        router.refresh();
      }
    });
  };

  const handleQuickToggleDone = (task: GuidedTaskItem) => {
    const current = optimisticDone[task.id] ?? task.isCompleted;
    const next = !current;
    setOptimisticDone((prev) => ({ ...prev, [task.id]: next }));
    startTransition(async () => {
      const res = await toggleStudentTaskDoneAction(task.id, next);
      if (!res.success) {
        setOptimisticDone((prev) => ({ ...prev, [task.id]: current }));
        return;
      }
      router.refresh();
    });
  };

  const pinnedAnnouncements = data.announcements.filter((a) => a.isPinned);
  const activeClass = data.currentOrNextClass || data.todayClasses[0] || null;
  const activeCohort = data.context.activeCohort;
  const isCohortLeader =
    Boolean(
      activeCohort &&
        (activeCohort.role === "MONITOR" || activeCohort.role === "CO_MONITOR")
    ) ||
    managementData?.myRole === "MONITOR" ||
    managementData?.myRole === "CO_MONITOR";
  const canManageCohort = !activeCohort || isCohortLeader;

  const nextMission = data.nextMission;
  const weekly = data.weeklyProgress;
  const rescuePlan = data.rescuePlan;

  return (
    <div
      className="space-y-5 sm:space-y-6 animate-in fade-in duration-200"
      data-testid="guided-today-view"
    >
      {/* 1. Cabecera limpia con saludo, grupo y selector de modo */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p
              suppressHydrationWarning
              className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider capitalize"
            >
              {data.todayFormatted}
            </p>
            <OfflineStatusBadge showWhenOnline />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1C1C1E]">
            ¿Qué hago hoy?
          </h1>
          {activeCohort && (
            <p className="text-xs text-[#636366] truncate">
              Grupo: <strong className="text-[#1C1C1E]">{activeCohort.cohortName}</strong>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isCohortLeader && (
            <Link
              href="/cohort/insights"
              data-testid="cohort-insights-link"
              className="min-h-[44px] px-3.5 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200/80 text-xs font-semibold text-[#B25E00] shadow-2xs inline-flex items-center gap-2 active:scale-95 transition-all"
            >
              <Flame className="w-4 h-4" />
              <span>Mapa de calor del grupo</span>
            </Link>
          )}

          {canManageCohort && (
            <button
              type="button"
              onClick={() => setManagerOpen(true)}
              data-testid="open-cohort-manager-btn"
              className="min-h-[44px] px-3.5 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E] shadow-2xs inline-flex items-center gap-2 hover:bg-white/90 active:scale-95 transition-all"
            >
              <Users className="w-4 h-4 text-[#007AFF]" />
              <span>{activeCohort ? "Gestionar grupo" : "Crear o unirme a grupo"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSwitchToFullMode}
            disabled={isPending}
            data-testid="switch-to-full-mode-btn"
            className="min-h-[44px] px-3.5 rounded-2xl bg-white/80 backdrop-blur-xl border border-black/10 text-xs font-semibold text-[#1C1C1E] shadow-2xs inline-flex items-center gap-2 hover:bg-white active:scale-95 transition-all"
          >
            <SlidersHorizontal className="w-4 h-4 text-[#007AFF]" />
            <span>Modo Completo</span>
          </button>
        </div>
      </div>

      {/* 2. Tarjeta de bienvenida opcional (descartable en 1 toque) */}
      {showWelcome && (
        <section
          className="bg-white rounded-3xl p-4 sm:p-5 border border-[#007AFF]/20 shadow-xs flex items-start justify-between gap-3"
          data-testid="guided-welcome-card"
        >
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </span>
            <div className="space-y-1 min-w-0">
              <h2 className="text-sm font-bold text-[#1C1C1E]">
                ¡Bienvenido al Modo Sencillo, {data.context.userName.split(" ")[0]}!
              </h2>
              <p className="text-xs text-[#636366] leading-relaxed">
                Aquí ves solo lo importante de hoy sin enredos: tu siguiente entrega, tus clases del día y un botón de ayuda si te enredas con algún tema.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismissWelcome}
            aria-label="Cerrar bienvenida"
            className="min-w-[44px] min-h-[44px] rounded-full bg-[#F2F2F7] text-[#636366] inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </section>
      )}

      {/* 3. Avisos fijados del Monitor / Co-Monitor */}
      {pinnedAnnouncements.length > 0 && (
        <section className="space-y-2" data-testid="cohort-announcements-banner">
          {pinnedAnnouncements.map((ann) => (
            <div
              key={ann.id}
              className="bg-white rounded-2xl p-4 border border-[#FF9500]/30 shadow-2xs flex items-start gap-3"
            >
              <span className="w-9 h-9 rounded-xl bg-[#FF9500]/15 text-[#B25E00] flex items-center justify-center shrink-0">
                <Megaphone className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-[#1C1C1E]">{ann.title}</h3>
                  <span className="text-[11px] font-medium text-[#8E8E93]">
                    · {ann.authorName}
                  </span>
                </div>
                <p className="text-xs text-[#3A3A3C] mt-0.5 whitespace-pre-wrap">
                  {ann.body}
                </p>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* 4. Tarjeta Hero Principal: "Tu siguiente paso ahora" */}
      <section
        className="bg-white rounded-3xl p-5 sm:p-6 border border-black/5 shadow-sm space-y-4"
        data-testid="next-step-hero-card"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[#007AFF]">
            Tu siguiente paso ahora
          </span>
          {nextMission && (
            <span className="px-2.5 py-1 rounded-full bg-[#F2F2F7] text-xs font-semibold text-[#1C1C1E] inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-[#007AFF]" />
              <span>~{nextMission.estimatedMinutes ?? 30} min</span>
            </span>
          )}
        </div>

        {nextMission ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg">{nextMission.subject.emoji}</span>
                <span className="text-xs font-semibold text-[#636366]">
                  {nextMission.subject.name}
                </span>
                <span className="text-xs font-semibold text-[#007AFF]">
                  · {getCountdownBadge(nextMission.dueDate).label}
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-[#1C1C1E] leading-snug">
                {nextMission.title}
              </h2>
              {nextMission.steps.length > 0 && (
                <p className="text-xs text-[#636366]">
                  {nextMission.completedStepIds.length} de {nextMission.steps.length} pasos listos
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSelectedTask(nextMission)}
              data-testid="hero-start-mission-btn"
              className="min-h-[48px] px-6 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-sm font-bold shadow-xs inline-flex items-center justify-center gap-2 shrink-0 active:scale-95 transition-all"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Empezar</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-3 py-2">
            <span className="w-11 h-11 rounded-2xl bg-[#34C759]/15 text-[#1B7A34] flex items-center justify-center shrink-0">
              <PartyPopper className="w-6 h-6" />
            </span>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[#1C1C1E]">
                ¡Estás al día por ahora!
              </h2>
              <p className="text-xs text-[#636366]">
                No tienes entregas pendientes urgentes. Puedes repasar tus materias o descansar tranquilo.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* 5. Barra de progreso semanal motivacional */}
      <section
        className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs space-y-2.5"
        data-testid="weekly-progress-card"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-bold text-[#1C1C1E]">
            {weekly.total > 0
              ? `Llevas ${weekly.completed} de ${weekly.total} actividades esta semana, ¡vas muy bien!`
              : "Tu semana está despejada por ahora"}
          </p>
          <span className="text-xs font-bold text-[#007AFF] shrink-0">
            {weekly.percent}%
          </span>
        </div>
        <div className="w-full h-3 rounded-full bg-[#F2F2F7] overflow-hidden">
          <div
            className="h-full rounded-full bg-[#34C759] transition-all duration-500"
            style={{ width: `${weekly.percent}%` }}
          />
        </div>
      </section>

      {/* 5.4 Dosis Diaria (aprendizaje activo + notificaciones Android) */}
      <DailyDoseCard initialDose={dailyDose} />

      {/* 5.5 Metas formativas y sugerencias de tu agente */}
      {learningGoals &&
        (learningGoals.suggested.length > 0 ||
          learningGoals.active.length > 0 ||
          learningGoals.completed.length > 0) && (
          <LearningGoalsCard
            goals={learningGoals}
            subjects={data.subjects.map((s) => ({ id: s.id, name: s.name, emoji: s.emoji }))}
          />
        )}

      {/* 6. Tarjeta directa "Entrar a mi clase" si hay clase hoy */}
      {activeClass && (
        <section
          className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          data-testid="today-class-card"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-11 h-11 rounded-2xl flex items-center justify-center text-xl shrink-0"
              style={{
                backgroundColor: `${activeClass.subject?.color || activeClass.color || "#007AFF"}18`,
              }}
            >
              {activeClass.subject?.emoji || activeClass.emoji || "🎓"}
            </span>
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#007AFF]">
                {data.isHappeningNow ? "En clase ahora" : "Tu clase de hoy"}
              </span>
              <h3 className="text-base font-bold text-[#1C1C1E] truncate">
                {activeClass.subject?.name || activeClass.customTitle || "Clase del día"}
              </h3>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#636366]">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {activeClass.startTime} - {activeClass.endTime}
                </span>
                {(activeClass.room || activeClass.subject?.defaultRoom) && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {activeClass.room || activeClass.subject?.defaultRoom}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeClass.externalUrl ? (
              <a
                href={activeClass.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <span>Entrar a mi clase</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : activeClass.subject ? (
              <Link
                href={`/subjects/${activeClass.subject.id}`}
                className="min-h-[44px] px-4 rounded-2xl bg-[#F2F2F7] hover:bg-black/5 text-[#1C1C1E] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <BookOpen className="w-4 h-4 text-[#007AFF]" />
                <span>Ver cuaderno</span>
              </Link>
            ) : null}
          </div>
        </section>
      )}

      {/* 7. Sección anti-deserción: "Ponerme al día sin estrés" */}
      {rescuePlan.length > 0 && (
        <section
          className="bg-white rounded-3xl p-5 border border-[#34C759]/30 shadow-2xs space-y-3"
          data-testid="stress-free-rescue-section"
        >
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#34C759]/15 text-[#1B7A34] flex items-center justify-center shrink-0">
              <HeartHandshake className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#1C1C1E]">
                Ponerme al día sin estrés
              </h2>
              <p className="text-xs text-[#636366]">
                No pasa nada si se acumularon entregas. Empieza por la más corta para tomar impulso hoy:
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {rescuePlan.slice(0, 3).map((item) => (
              <button
                key={item.task.id}
                type="button"
                onClick={() => setSelectedTask(item.task)}
                className="w-full min-h-[52px] p-3.5 rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA]/70 border border-black/5 flex items-center justify-between gap-3 text-left transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#1C1C1E] truncate">
                    {item.task.subject.emoji} {item.task.title}
                  </p>
                  <p className="text-xs text-[#1B7A34] font-semibold">
                    {item.reasonLabel}
                  </p>
                </div>
                <span className="min-h-[36px] px-3 rounded-xl bg-white text-xs font-bold text-[#007AFF] inline-flex items-center gap-1 shrink-0">
                  <span>Hacer</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 8. Lista limpia en 3 grupos: Para hoy, Esta semana, Ya entregado */}
      <div className="space-y-4">
        <TaskGroupSection
          title="Para hoy"
          emptyText="No tienes entregas pendientes para hoy."
          tasks={data.todayTasks}
          optimisticDone={optimisticDone}
          onSelectTask={setSelectedTask}
          onToggleDone={handleQuickToggleDone}
        />

        <TaskGroupSection
          title="Esta semana"
          emptyText="Nada más programado para esta semana."
          tasks={data.weekTasks}
          optimisticDone={optimisticDone}
          onSelectTask={setSelectedTask}
          onToggleDone={handleQuickToggleDone}
        />

        {data.completedTasks.length > 0 && (
          <TaskGroupSection
            title="Ya entregado"
            emptyText=""
            tasks={data.completedTasks}
            optimisticDone={optimisticDone}
            onSelectTask={setSelectedTask}
            onToggleDone={handleQuickToggleDone}
          />
        )}
      </div>

      {/* Modales */}
      <CohortManagerModal
        isOpen={managerOpen}
        onClose={() => setManagerOpen(false)}
        managementData={managementData}
      />

      <GuidedTaskMissionModal
        task={selectedTask}
        isOpen={Boolean(selectedTask)}
        onClose={() => setSelectedTask(null)}
        linkedTopics={selectedTask ? taskTopicsMap?.[selectedTask.id] : undefined}
        canManage={!selectedTask?.cohortId || isCohortLeader}
      />
    </div>
  );
}

interface TaskGroupSectionProps {
  title: string;
  emptyText: string;
  tasks: GuidedTaskViewItem[];
  optimisticDone: Record<string, boolean>;
  onSelectTask: (task: GuidedTaskViewItem) => void;
  onToggleDone: (task: GuidedTaskViewItem) => void;
}

function TaskGroupSection({
  title,
  emptyText,
  tasks,
  optimisticDone,
  onSelectTask,
  onToggleDone,
}: TaskGroupSectionProps) {
  return (
    <section className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-[#1C1C1E] flex items-center gap-2">
          <CalendarDays className="w-4 h-4 text-[#007AFF]" />
          <span>{title}</span>
        </h2>
        <span className="text-xs font-semibold text-[#8E8E93]">{tasks.length}</span>
      </div>

      {tasks.length === 0 ? (
        <p className="text-xs text-[#636366] py-1">{emptyText}</p>
      ) : (
        <div className="space-y-2">
          {tasks.map((task) => {
            const done = optimisticDone[task.id] ?? task.isCompleted;
            const typeMeta = TASK_TYPES[task.type as TaskTypeKey] || TASK_TYPES.HOMEWORK;
            return (
              <div
                key={task.id}
                className="p-3 rounded-2xl bg-[#F2F2F7] border border-black/5 flex items-center gap-3"
              >
                <button
                  type="button"
                  onClick={() => onToggleDone(task)}
                  aria-label={
                    done ? `Marcar ${task.title} como pendiente` : `Marcar ${task.title} como lista`
                  }
                  className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center shrink-0 text-[#007AFF] hover:bg-white transition-colors"
                >
                  {done ? (
                    <CheckCircle2 className="w-6 h-6 text-[#34C759]" />
                  ) : (
                    <Circle className="w-6 h-6 text-[#8E8E93]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onSelectTask(task)}
                  className="flex-1 min-w-0 text-left py-1"
                >
                  <p
                    className={`text-sm font-bold truncate ${
                      done ? "line-through text-[#8E8E93]" : "text-[#1C1C1E]"
                    }`}
                  >
                    {task.subject.emoji} {task.title}
                  </p>
                  <p className="text-xs text-[#636366] truncate">
                    {task.subject.name} · {typeMeta.label} · {formatDate(task.dueDate)}{" "}
                    {formatDueTime(task.dueTime)}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectTask(task)}
                  className="min-h-[44px] px-3 rounded-xl bg-white border border-black/5 text-xs font-semibold text-[#007AFF] shrink-0"
                >
                  Abrir
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
