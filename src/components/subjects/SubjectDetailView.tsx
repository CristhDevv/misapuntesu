"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  Plus,
  Edit2,
  Trash2,
  FileText,
  Clock,
  Calendar,
  CheckCircle2,
  Circle,
  Award,
  ArrowRight,
  Sparkles,
  MapPin,
  User,
  Radio,
  AlertTriangle,
  AudioLines,
} from "lucide-react";
import {
  formatDate,
  formatDueTime,
  formatGrade,
  getCountdownBadge,
  parseCalendarDate,
  toCalendarDateIso,
} from "@/lib/utils";
import {
  formatSessionDuration,
  isDeliverableTaskType,
  isExamTaskType,
} from "@/lib/sessions";
import { SOLAR_WARP_STORAGE_KEY } from "@/lib/solar-system";
import {
  MASTERY_LEVELS,
  TASK_TYPES,
  APPLE_COLORS,
  MasteryLevelKey,
  TaskTypeKey,
} from "@/lib/validations";
import {
  createNotePageAction,
  updateSubjectAction,
  deleteSubjectAction,
  createTaskAction,
  toggleTaskAction,
  createGradeItemAction,
  deleteErrorLogAction,
  deleteNotePageAction,
} from "@/server/actions";
import { ConfirmModal } from "../ui/ConfirmModal";
import { QuickErrorModal } from "../errors/QuickErrorModal";
import { TaskDetailModal, TaskDetailItem } from "../tasks/TaskDetailModal";
import type {
  LearningGoalViewItem,
  LinkedStudyTopicSummary,
  StudyTopicViewItem,
} from "@/lib/study-plan";
import { SubjectStudyRoadmapTab } from "../study-plan/SubjectStudyRoadmapTab";
import { OfflinePackDownloadButton } from "../offline/OfflinePackDownloadButton";
import { RemediationCapsuleBanner } from "../telemetry/RemediationCapsuleBanner";

interface SubjectDetailProps {
  subject: {
    id: string;
    cohortId?: string | null;
    name: string;
    emoji: string;
    color: string;
    teacherName: string | null;
    defaultRoom: string | null;
    passingGrade: number;
    schedules: Array<{
      id: string;
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      room: string | null;
    }>;
    tasks: Array<{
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
      guideNote?: {
        id: string;
        title: string;
        attachmentsJson?: string | null;
        studyMethod?: string;
      } | null;
    }>;
    grades: Array<{
      id: string;
      name: string;
      weightPercent: number;
      score: number | null;
      maxScore: number;
    }>;
    notes: Array<{
      id: string;
      subjectId: string;
      title: string;
      studyMethod: string;
      masteryLevel: string;
      isFavorite: boolean;
      freeContent: string;
      cornellCues: string;
      cornellSummary: string;
      feynmanSimple: string;
      feynmanGaps: string;
      feynmanExample: string;
      attachmentsJson: string;
      tagsJson?: string;
      updatedAt: Date;
      recallAttempts?: Array<{
        id: string;
        recalledText: string;
        outcome: string;
        createdAt: Date | string;
      }>;
      backlinks?: Array<{
        id: string;
        title: string;
        subjectId: string;
        subject: { id: string; name: string; emoji: string; color: string };
      }>;
    }>;
    allUserNotes?: Array<{
      id: string;
      title: string;
      subjectId: string;
      subject: { id: string; name: string; emoji: string; color: string };
    }>;
    errorLogs?: Array<{
      id: string;
      subjectId: string;
      noteId: string | null;
      conceptLabel: string | null;
      whatIAnswered: string;
      correctAnswer: string;
      whyWrong: string;
      createdAt: Date | string;
      note?: { id: string; title: string } | null;
    }>;
    sessions?: Array<{
      id: string;
      subjectId: string;
      title: string;
      date: Date | string;
      durationSeconds: number;
      transcript: string;
      topicsJson: string;
      status: string;
      sourceNoteId?: string | null;
      sourceNote?: { id: string; title: string } | null;
    }>;
    remediationCapsules?: Array<{
      id: string;
      subtopicId?: string | null;
      sessionId?: string | null;
      title: string;
      explanationMarkdown: string;
      workedAnalogy: string;
      quickCheckJson?: string;
      triggerFrictionPct: number;
    }>;
  };
  initialNoteId?: string;
  studyRoadmap?: {
    topics: StudyTopicViewItem[];
    canManage: boolean;
    stats: {
      total: number;
      mastered: number;
      inProgress: number;
      notStarted: number;
      percent: number;
    };
  };
  subjectGoals?: {
    suggested: LearningGoalViewItem[];
    active: LearningGoalViewItem[];
    completed: LearningGoalViewItem[];
  };
  taskTopicsMap?: Record<string, LinkedStudyTopicSummary[]>;
}

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const DOCK_TAB_ORDER = [
  "notes",
  "roadmap",
  "deliverables",
  "tasks",
  "sessions",
  "grades",
  "errors",
] as const;

export function SubjectDetailView({
  subject,
  studyRoadmap,
  subjectGoals,
  taskTopicsMap,
}: SubjectDetailProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  // Tab interna: "notes" | "roadmap" | "deliverables" | "tasks" | "sessions" | "grades" | "errors"
  const tabParam = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState<
    "notes" | "roadmap" | "deliverables" | "tasks" | "sessions" | "grades" | "errors"
  >(
    tabParam === "roadmap"
      ? "roadmap"
      : tabParam === "deliverables"
      ? "deliverables"
      : tabParam === "sessions"
      ? "sessions"
      : tabParam === "errors"
      ? "errors"
      : tabParam === "tasks"
      ? "tasks"
      : tabParam === "grades"
      ? "grades"
      : "notes"
  );

  useEffect(() => {
    if (
      tabParam === "roadmap" ||
      tabParam === "deliverables" ||
      tabParam === "sessions" ||
      tabParam === "errors" ||
      tabParam === "tasks" ||
      tabParam === "grades" ||
      tabParam === "notes"
    ) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

  // Viaje warp desde el Sistema Solar + píldora deslizante del dock de pestañas
  const [warpColor, setWarpColor] = useState<string | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const [dockPill, setDockPill] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  useIsoLayoutEffect(() => {
    try {
      const stored = window.sessionStorage.getItem(SOLAR_WARP_STORAGE_KEY);
      if (stored) {
        window.sessionStorage.removeItem(SOLAR_WARP_STORAGE_KEY);
        setWarpColor(stored);
      }
    } catch {
      /* almacenamiento no disponible */
    }
  }, []);

  useIsoLayoutEffect(() => {
    const container = dockRef.current;
    if (!container) return;
    const measure = () => {
      const buttons = container.querySelectorAll<HTMLButtonElement>("button.dock-tab");
      const target = buttons[DOCK_TAB_ORDER.indexOf(activeTab)];
      if (!target) return;
      setDockPill({
        left: target.offsetLeft,
        top: target.offsetTop,
        width: target.offsetWidth,
        height: target.offsetHeight,
      });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [activeTab]);

  const [isAddingError, setIsAddingError] = useState(false);
  const [selectedTask, setSelectedTask] = useState<TaskDetailItem | null>(null);
  const [optimisticTaskCompletion, setOptimisticTaskCompletion] = useState<Record<string, boolean>>({});
  const [pendingTaskIds, setPendingTaskIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setOptimisticTaskCompletion({});
  }, [subject.tasks]);

  const handleToggleSubjectTask = async (taskId: string, currentCompleted: boolean) => {
    if (pendingTaskIds[taskId]) return;
    setPendingTaskIds((prev) => ({ ...prev, [taskId]: true }));
    setOptimisticTaskCompletion((prev) => ({ ...prev, [taskId]: !currentCompleted }));
    try {
      const res = await toggleTaskAction(taskId, !currentCompleted);
      if (!res?.success) {
        setOptimisticTaskCompletion((prev) => ({ ...prev, [taskId]: currentCompleted }));
        return;
      }
      startTransition(() => {
        router.refresh();
      });
    } catch {
      setOptimisticTaskCompletion((prev) => ({ ...prev, [taskId]: currentCompleted }));
    } finally {
      setPendingTaskIds((prev) => {
        const next = { ...prev };
        delete next[taskId];
        return next;
      });
    }
  };

  // Filtro de semáforo de dominio para apuntes
  const [masteryFilter, setMasteryFilter] = useState<"ALL" | MasteryLevelKey>("ALL");

  // Modal Crear Apunte Rápido
  const [isCreatingNote, setIsCreatingNote] = useState(false);
  const [noteToDelete, setNoteToDelete] = useState<{ id: string; title: string } | null>(null);
  const [isConfirmDeleteSubjectOpen, setIsConfirmDeleteSubjectOpen] = useState(false);
  const [newNoteTitle, setNewNoteTitle] = useState("");
  const [newNoteMethod, setNewNoteMethod] = useState<"FREE" | "CORNELL" | "FEYNMAN">("CORNELL");

  // Modal Editar Materia
  const [isEditingSubject, setIsEditingSubject] = useState(false);
  const [editName, setEditName] = useState(subject.name);
  const [editEmoji, setEditEmoji] = useState(subject.emoji);
  const [editColor, setEditColor] = useState(subject.color);
  const [editTeacher, setEditTeacher] = useState(subject.teacherName || "");
  const [editRoom, setEditRoom] = useState(subject.defaultRoom || "");

  // Modal Crear Tarea
  const [isAddingTask, setIsAddingTask] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskType, setTaskType] = useState<TaskTypeKey>("EXAM");
  const [taskDueTime, setTaskDueTime] = useState("23:59");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskGuideNoteId, setTaskGuideNoteId] = useState("");
  const [taskDueDate, setTaskDueDate] = useState("");

  useEffect(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    setTaskDueDate((prev) => prev || toCalendarDateIso(d));
  }, []);

  // Modal Crear Corte
  const [isAddingGrade, setIsAddingGrade] = useState(false);
  const [gradeName, setGradeName] = useState("");
  const [gradeWeight, setGradeWeight] = useState("30");
  const [gradeScore, setGradeScore] = useState("");

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteTitle.trim()) return;

    startTransition(async () => {
      const res = await createNotePageAction({
        subjectId: subject.id,
        title: newNoteTitle.trim(),
        studyMethod: newNoteMethod,
        masteryLevel: "YELLOW_MEDIUM",
      });

      if (res.success && res.data) {
        setNewNoteTitle("");
        setIsCreatingNote(false);
        router.push(`/subjects/${subject.id}/notes/${res.data.id}`);
      }
    });
  };

  const handleUpdateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) return;

    startTransition(async () => {
      await updateSubjectAction(subject.id, {
        name: editName.trim(),
        emoji: editEmoji,
        color: editColor,
        teacherName: editTeacher.trim() || null,
        defaultRoom: editRoom.trim() || null,
      });
      setIsEditingSubject(false);
      router.refresh();
    });
  };

  const handleDeleteSubject = () => {
    setIsConfirmDeleteSubjectOpen(true);
  };

  const confirmDeleteSubject = () => {
    startTransition(async () => {
      await deleteSubjectAction(subject.id);
      setIsConfirmDeleteSubjectOpen(false);
      router.push("/subjects");
    });
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;

    startTransition(async () => {
      await createTaskAction({
        subjectId: subject.id,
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

  const handleCreateGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gradeName.trim()) return;

    startTransition(async () => {
      await createGradeItemAction({
        subjectId: subject.id,
        name: gradeName.trim(),
        weightPercent: Number(gradeWeight),
        score: gradeScore ? Number(gradeScore) : null,
      });
      setGradeName("");
      setGradeScore("");
      setIsAddingGrade(false);
      router.refresh();
    });
  };

  // Filtrado de notas
  const filteredNotes = subject.notes.filter((n) => {
    if (masteryFilter === "ALL") return true;
    return n.masteryLevel === masteryFilter;
  });

  const deliverableTasks = subject.tasks.filter((t) => isDeliverableTaskType(t.type));
  const examTasks = subject.tasks.filter((t) => isExamTaskType(t.type));

  const renderSubjectTaskRow = (task: SubjectDetailProps["subject"]["tasks"][number]) => {
    const isCompleted = optimisticTaskCompletion[task.id] ?? task.isCompleted;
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
        onClick={() =>
          setSelectedTask({
            ...task,
            cohortId: task.cohortId ?? subject.cohortId ?? null,
            isCompleted,
            subject,
          })
        }
        className="apple-card p-4 rounded-2xl border border-black/5 flex items-start justify-between gap-3 cursor-pointer hover:shadow-xs hover:border-[#007AFF]/25 transition-all"
      >
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            disabled={isToggling}
            onClick={(e) => {
              e.stopPropagation();
              handleToggleSubjectTask(task.id, isCompleted);
            }}
            className="mt-0.5 p-1 -m-1 text-[#8E8E93] hover:text-[#007AFF] shrink-0 active:scale-90 disabled:opacity-50"
            title={isCompleted ? "Marcar como pendiente" : "Marcar como entregada"}
          >
            {isCompleted ? (
              <CheckCircle2 className="w-5 h-5 text-[#34C759] fill-[#34C759]/20" />
            ) : (
              <Circle className="w-5 h-5" />
            )}
          </button>

          <div className="min-w-0 space-y-1">
            <h4
              className={`text-sm font-bold text-[#1C1C1E] truncate ${
                isCompleted ? "line-through text-[#8E8E93]" : ""
              }`}
            >
              {typeConfig.emoji} {task.title}
            </h4>
            {task.description && (
              <p className="text-xs text-[#636366] line-clamp-1">{task.description}</p>
            )}
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#8E8E93]">
              <span>{typeConfig.label}</span>
              <span>· {formatDate(task.dueDate)}</span>
              {task.guideNote && (
                <span className="text-[#007AFF] font-medium truncate">
                  · 📝 {task.guideNote.title}
                </span>
              )}
              {resourcesCount > 0 && (
                <span className="text-[#007AFF] font-medium">
                  · 📎 {resourcesCount} {resourcesCount === 1 ? "enlace" : "enlaces"}
                </span>
              )}
            </div>
          </div>
        </div>

        <span
          suppressHydrationWarning
          className={`text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 ${
            countdown.isUrgent
              ? "bg-red-50 text-red-600 border border-red-200"
              : "bg-[#F2F2F7] text-[#8E8E93]"
          }`}
        >
          {countdown.label} · {formatDueTime(task.dueTime)}
        </span>
      </div>
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-150">
      {warpColor && (
        <div
          aria-hidden="true"
          data-testid="solar-warp-reveal"
          className="solar-warp-reveal fixed inset-0 z-[90] pointer-events-none"
          style={{ "--wc": warpColor } as CSSProperties}
          onAnimationEnd={() => setWarpColor(null)}
        />
      )}
      {/* 1. Header de la Materia con Banner y Color Apple */}
      <div
        className="subject-hero-in apple-card p-5 sm:p-6 rounded-3xl border border-black/5 relative overflow-hidden space-y-4"
        style={{
          background: `linear-gradient(135deg, ${subject.color}15 0%, #FFFFFF 100%)`,
        }}
      >
        <div
          className="absolute top-0 left-0 bottom-0 w-2.5"
          style={{ backgroundColor: subject.color }}
        />

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/subjects"
              className="p-1.5 -ml-1 rounded-xl text-[#007AFF] hover:bg-black/5 transition-transform active:scale-95"
              title="Volver a materias"
            >
              <ChevronLeft className="w-5 h-5" />
            </Link>

            <span className="text-3xl sm:text-4xl p-2 rounded-2xl bg-white shadow-xs border border-black/5">
              {subject.emoji}
            </span>

            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1C1C1E]">
                {subject.name}
              </h1>

              <div className="flex flex-wrap items-center gap-3 text-xs text-[#8E8E93] pt-0.5">
                {subject.teacherName && (
                  <span className="flex items-center gap-1">
                    <User className="w-3.5 h-3.5" />
                    <span>{subject.teacherName}</span>
                  </span>
                )}
                {subject.defaultRoom && (
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{subject.defaultRoom}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/live?subjectId=${subject.id}`}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-semibold bg-white text-[#1C1C1E] border border-black/10 hover:bg-white/90 transition-all shadow-2xs active:scale-95"
              title="Iniciar modo clase en vivo"
            >
              <Radio className="w-3.5 h-3.5 text-[#FF3B30]" />
              <span>Clase en vivo</span>
            </Link>

            <button
              onClick={() => setIsCreatingNote(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-semibold text-white transition-all shadow-xs active:scale-95"
              style={{ backgroundColor: subject.color }}
            >
              <Plus className="w-4 h-4" />
              <span>Nuevo Apunte</span>
            </button>

            <button
              onClick={() => setIsEditingSubject(true)}
              className="p-2 rounded-xl text-[#8E8E93] hover:text-[#1C1C1E] hover:bg-white/80 transition-colors"
              title="Editar materia"
            >
              <Edit2 className="w-4 h-4" />
            </button>

            <button
              onClick={handleDeleteSubject}
              className="p-2 rounded-xl text-[#8E8E93] hover:text-red-500 hover:bg-red-50 transition-colors"
              title="Eliminar materia"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Descarga explícita offline por materia con estimador KB/MB */}
        <div className="pt-1">
          <OfflinePackDownloadButton
            subjectId={subject.id}
            subjectTitle={subject.name}
          />
        </div>

        {/* Apple Segmented Control para Sub-pestañas (grid responsivo sin scroll horizontal) */}
        <div
          ref={dockRef}
          data-testid="subject-dock-tabs"
          className="dock-tabs segmented-control relative grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1 bg-[#E5E5EA] p-1 rounded-xl text-[11px] sm:text-xs font-semibold max-w-5xl"
        >
          <button
            onClick={() => setActiveTab("notes")}
            className={`dock-tab relative z-10 py-2 px-1.5 sm:px-2.5 rounded-lg truncate text-center ${
              activeTab === "notes" ? "text-[#1C1C1E]" : "text-[#8E8E93]"
            }`}
          >
            📝 Apuntes ({subject.notes.length})
          </button>
          <button
            onClick={() => setActiveTab("roadmap")}
            data-testid="tab-roadmap-btn"
            className={`dock-tab relative z-10 py-2 px-1.5 sm:px-2.5 rounded-lg truncate text-center ${
              activeTab === "roadmap" ? "text-[#1C1C1E]" : "text-[#8E8E93]"
            }`}
          >
            🗺️ Temario ({studyRoadmap?.topics.length || 0})
          </button>
          <button
            onClick={() => setActiveTab("deliverables")}
            className={`dock-tab relative z-10 py-2 px-1.5 sm:px-2.5 rounded-lg truncate text-center ${
              activeTab === "deliverables" ? "text-[#1C1C1E]" : "text-[#8E8E93]"
            }`}
          >
            💼 Entregas ({deliverableTasks.length})
          </button>
          <button
            onClick={() => setActiveTab("tasks")}
            className={`dock-tab relative z-10 py-2 px-1.5 sm:px-2.5 rounded-lg truncate text-center ${
              activeTab === "tasks" ? "text-[#1C1C1E]" : "text-[#8E8E93]"
            }`}
          >
            🎯 Parciales ({examTasks.length})
          </button>
          <button
            onClick={() => setActiveTab("sessions")}
            className={`dock-tab relative z-10 py-2 px-1.5 sm:px-2.5 rounded-lg truncate text-center ${
              activeTab === "sessions" ? "text-[#1C1C1E]" : "text-[#8E8E93]"
            }`}
          >
            🎙️ Sesiones ({subject.sessions?.length || 0})
          </button>
          <button
            onClick={() => setActiveTab("grades")}
            className={`dock-tab relative z-10 py-2 px-1.5 sm:px-2.5 rounded-lg truncate text-center ${
              activeTab === "grades" ? "text-[#1C1C1E]" : "text-[#8E8E93]"
            }`}
          >
            🧮 Notas ({subject.grades.length})
          </button>
          <button
            onClick={() => setActiveTab("errors")}
            className={`dock-tab relative z-10 py-2 px-1.5 sm:px-2.5 rounded-lg truncate text-center ${
              activeTab === "errors" ? "text-[#1C1C1E]" : "text-[#8E8E93]"
            }`}
          >
            ⚠️ Mis errores ({subject.errorLogs?.length || 0})
          </button>
          {dockPill && (
            <span
              aria-hidden="true"
              data-testid="dock-pill"
              className="dock-pill bg-white shadow-xs"
              style={{
                left: dockPill.left,
                top: dockPill.top,
                width: dockPill.width,
                height: dockPill.height,
              }}
            />
          )}
        </div>
      </div>

      {/* =====================================================================
          PESTAÑA 1: APUNTES (SPLIT VIEW EN DESKTOP / LISTA EN MÓVIL)
         ===================================================================== */}
      {activeTab === "notes" && (
        <div className="space-y-4">
          {/* Filtro por Semáforo de Dominio */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              onClick={() => setMasteryFilter("ALL")}
              className={`px-3 py-1 rounded-full font-semibold transition-all shrink-0 ${
                masteryFilter === "ALL"
                  ? "bg-[#1C1C1E] text-white shadow-xs"
                  : "bg-white text-[#8E8E93] border border-black/5 hover:bg-black/5"
              }`}
            >
              Todos ({subject.notes.length})
            </button>
            {(["RED_HARD", "YELLOW_MEDIUM", "GREEN_READY"] as MasteryLevelKey[]).map((key) => {
              const cfg = MASTERY_LEVELS[key];
              const count = subject.notes.filter((n) => n.masteryLevel === key).length;
              return (
                <button
                  key={key}
                  onClick={() => setMasteryFilter(key)}
                  className={`px-3 py-1 rounded-full font-semibold transition-all flex items-center gap-1 shrink-0 ${
                    masteryFilter === key
                      ? "bg-white text-[#1C1C1E] shadow-xs border border-black/15 font-bold"
                      : "bg-white text-[#8E8E93] border border-black/5 hover:bg-black/5"
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${cfg.dot}`} />
                  <span>{cfg.label}</span>
                  <span className="text-[10px] opacity-75">({count})</span>
                </button>
              );
            })}
          </div>

          {/* CUADRÍCULA COMPLETA DE APUNTES */}
          {filteredNotes.length === 0 ? (
            <div className="apple-card p-10 rounded-3xl text-center text-xs text-[#8E8E93] border border-black/5 bg-white">
              <FileText className="w-9 h-9 text-[#8E8E93] mx-auto opacity-40 mb-2" />
              <p className="font-semibold text-sm text-[#1C1C1E]">Sin apuntes en esta categoría</p>
              <button
                type="button"
                onClick={() => setIsCreatingNote(true)}
                className="mt-3 text-xs font-semibold text-[#007AFF] hover:underline"
              >
                + Crear primer apunte
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredNotes.map((note) => {
                const mastery =
                  MASTERY_LEVELS[note.masteryLevel as MasteryLevelKey] || MASTERY_LEVELS.YELLOW_MEDIUM;

                return (
                  <div
                    key={note.id}
                    onClick={() => router.push(`/subjects/${subject.id}/notes/${note.id}`)}
                    className="apple-card p-4 sm:p-5 rounded-2xl border border-black/5 bg-white hover:border-[#007AFF]/40 hover:shadow-md transition-all cursor-pointer group active:scale-[0.99] flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 ${mastery.bg} ${mastery.text} ${mastery.border}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${mastery.dot}`} />
                          <span>{mastery.shortLabel}</span>
                        </span>

                        <span className="text-[10px] text-[#8E8E93] uppercase font-semibold">
                          {note.studyMethod === "CORNELL"
                            ? "🗂️ Cornell"
                            : note.studyMethod === "FEYNMAN"
                            ? "🧠 Feynman"
                            : "📝 Libre"}
                        </span>
                      </div>

                      <h4 className="text-sm sm:text-base font-bold text-[#1C1C1E] group-hover:text-[#007AFF] transition-colors leading-snug line-clamp-2">
                        {note.title}
                      </h4>
                    </div>

                    <div className="pt-2.5 border-t border-black/5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setNoteToDelete({ id: note.id, title: note.title });
                        }}
                        className="p-1.5 rounded-xl text-[#8E8E93] hover:text-red-500 hover:bg-red-50 transition-colors"
                        title="Eliminar apunte"
                        aria-label={`Eliminar ${note.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      <Link
                        href={`/subjects/${subject.id}/notes/${note.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="text-xs font-semibold text-[#007AFF] hover:underline flex items-center gap-1"
                      >
                        <span>Abrir apunte</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 2A: ENTREGAS (TALLERES Y LECTURAS)
         ===================================================================== */}
      {activeTab === "deliverables" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93]">
              Entregas de {subject.name} ({deliverableTasks.length})
            </span>
            <button
              onClick={() => {
                setTaskType("HOMEWORK");
                setIsAddingTask(true);
              }}
              className="text-xs font-semibold text-[#007AFF] hover:underline flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nueva Entrega</span>
            </button>
          </div>

          {deliverableTasks.length === 0 ? (
            <div className="apple-card p-8 rounded-3xl text-center text-xs text-[#8E8E93] border border-black/5">
              🎉 ¡Sin entregas pendientes en esta materia!
            </div>
          ) : (
            <div className="space-y-2">{deliverableTasks.map(renderSubjectTaskRow)}</div>
          )}
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 2B: PARCIALES Y QUIZZES DE ESTA MATERIA
         ===================================================================== */}
      {activeTab === "tasks" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93]">
              Parciales y Quizzes de {subject.name} ({examTasks.length})
            </span>
            <button
              onClick={() => {
                setTaskType("EXAM");
                setIsAddingTask(true);
              }}
              className="text-xs font-semibold text-[#007AFF] hover:underline flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nuevo Parcial</span>
            </button>
          </div>

          {examTasks.length === 0 ? (
            <div className="apple-card p-8 rounded-3xl text-center text-xs text-[#8E8E93] border border-black/5">
              🎯 ¡Sin parciales ni quizzes registrados en esta materia!
            </div>
          ) : (
            <div className="space-y-2">{examTasks.map(renderSubjectTaskRow)}</div>
          )}

          {/* Repaso de errores antes de un parcial */}
          {subject.tasks.some((t) => t.type === "EXAM" && !t.isCompleted) &&
            (subject.errorLogs?.length || 0) > 0 && (
              <div className="apple-card p-4 sm:p-5 rounded-3xl border border-amber-200 bg-amber-50/40 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    <h4 className="text-xs sm:text-sm font-bold text-[#1C1C1E]">
                      Lista de repaso antes del parcial ({subject.errorLogs?.length})
                    </h4>
                  </div>
                  <button
                    onClick={() => setActiveTab("errors")}
                    className="text-xs font-semibold text-[#007AFF] hover:underline"
                  >
                    Ver todos
                  </button>
                </div>
                <div className="space-y-2">
                  {subject.errorLogs!.slice(0, 5).map((err) => (
                    <div
                      key={err.id}
                      className="p-3 rounded-2xl bg-white border border-black/5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#1C1C1E]">
                          {err.note?.title || err.conceptLabel || "Concepto general"}
                        </span>
                        {err.note && (
                          <Link
                            href={`/subjects/${subject.id}/notes/${err.note.id}`}
                            className="text-[11px] font-semibold text-[#007AFF] hover:underline"
                          >
                            Abrir apunte
                          </Link>
                        )}
                      </div>
                      <p className="text-emerald-700">
                        <span className="font-semibold">Lo correcto:</span> {err.correctAnswer}
                      </p>
                      <p className="text-[#8E8E93]">
                        <span className="font-semibold">Por qué fallé:</span> {err.whyWrong}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 2C: SESIONES DE CLASE DE ESTA MATERIA
         ===================================================================== */}
      {activeTab === "sessions" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93]">
              Cápsulas de audio y clips de {subject.name} ({subject.sessions?.length || 0})
            </span>
          </div>

          {!subject.sessions || subject.sessions.length === 0 ? (
            <div className="apple-card p-8 rounded-3xl text-center text-xs text-[#8E8E93] border border-black/5 space-y-2">
              <AudioLines className="w-8 h-8 text-[#007AFF] mx-auto opacity-50" />
              <p className="font-semibold text-[#1C1C1E]">Sin sesiones en esta materia todavía</p>
              <p>Las cápsulas de audio y clips de {subject.name} aparecerán aquí.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {subject.sessions.map((s) => (
                <Link
                  key={s.id}
                  href={`/sessions/${s.id}`}
                  className="apple-card p-4 rounded-2xl border border-black/5 bg-white hover:shadow-sm hover:border-[#007AFF]/30 transition-all space-y-2 group"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#8E8E93]" suppressHydrationWarning>
                      {formatDate(s.date)}
                    </span>
                    {s.durationSeconds > 0 && (
                      <span className="inline-flex items-center gap-1 text-[#8E8E93]">
                        <Clock className="w-3 h-3" />
                        <span>{formatSessionDuration(s.durationSeconds)}</span>
                      </span>
                    )}
                  </div>
                  <h4 className="text-sm font-bold text-[#1C1C1E] group-hover:text-[#007AFF] line-clamp-2">
                    {s.title}
                  </h4>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#007AFF]">
                    <span>Abrir audio y clips →</span>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 3: CORTES Y NOTAS (CALCULADORA DE ESTA MATERIA)
         ===================================================================== */}
      {activeTab === "grades" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93]">
              Evaluaciones y Cortes
            </span>
            <button
              onClick={() => setIsAddingGrade(true)}
              className="text-xs font-semibold text-[#007AFF] hover:underline flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Agregar Corte</span>
            </button>
          </div>

          {subject.grades.length === 0 ? (
            <div className="apple-card p-8 rounded-3xl text-center text-xs text-[#8E8E93] border border-black/5">
              Sin cortes registrados. Agrega tus porcentajes de examen para calcular tu nota.
            </div>
          ) : (
            <div className="space-y-2">
              {subject.grades.map((grade) => (
                <div
                  key={grade.id}
                  className="apple-card p-4 rounded-2xl border border-black/5 flex items-center justify-between"
                >
                  <div>
                    <h4 className="text-sm font-bold text-[#1C1C1E]">{grade.name}</h4>
                    <span className="text-xs text-[#8E8E93]">Peso: {grade.weightPercent}%</span>
                  </div>

                  <div className="text-right">
                    <span className="text-lg font-bold text-[#1C1C1E]">
                      {grade.score !== null ? formatGrade(grade.score) : "Pendiente"}
                    </span>
                    <span className="text-xs text-[#8E8E93] block">/ {grade.maxScore}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PESTAÑA: TEMARIO / RUTA DE ESTUDIO Y METAS */}
      {activeTab === "roadmap" && (
        <div className="space-y-4">
          {subject.remediationCapsules && subject.remediationCapsules.length > 0 && (
            <div className="space-y-3">
              {subject.remediationCapsules.map((cap) => (
                <RemediationCapsuleBanner key={cap.id} capsule={cap} />
              ))}
            </div>
          )}
          <SubjectStudyRoadmapTab
            subjectId={subject.id}
            canManage={studyRoadmap?.canManage ?? true}
            topics={studyRoadmap?.topics || []}
            stats={
              studyRoadmap?.stats || {
                total: 0,
                mastered: 0,
                inProgress: 0,
                notStarted: 0,
                percent: 0,
              }
            }
            goals={subjectGoals || { suggested: [], active: [], completed: [] }}
            tasksOptions={subject.tasks.map((t) => ({ id: t.id, title: t.title }))}
          />
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 4: BITÁCORA "MIS ERRORES"
         ===================================================================== */}
      {activeTab === "errors" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93]">
                Bitácora de errores de {subject.name}
              </span>
            </div>
            <button
              onClick={() => setIsAddingError(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#007AFF] text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-[#0062CC] transition-colors shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Registrar error</span>
            </button>
          </div>

          {subject.tasks.some((t) => t.type === "EXAM" && !t.isCompleted) &&
            (subject.errorLogs?.length || 0) > 0 && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center gap-2.5 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  Tienes un <strong>parcial pendiente</strong> en esta materia. Usa esta lista como repaso rápido para no repetir estos fallos.
                </span>
              </div>
            )}

          {!subject.errorLogs || subject.errorLogs.length === 0 ? (
            <div className="apple-card p-8 rounded-3xl text-center text-xs text-[#8E8E93] border border-black/5 space-y-2">
              <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto opacity-50" />
              <p className="font-semibold text-[#1C1C1E]">Sin errores registrados en esta materia</p>
              <p>Cuando falles en un ejercicio o parcial, anótalo aquí en 10 segundos para repasarlo antes del examen.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {subject.errorLogs.map((err) => (
                <div
                  key={err.id}
                  className="apple-card p-4 sm:p-5 rounded-3xl border border-black/5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {err.note ? (
                          <Link
                            href={`/subjects/${subject.id}/notes/${err.note.id}`}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#007AFF] bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-full hover:bg-blue-100 transition-colors"
                          >
                            <FileText className="w-3 h-3" />
                            <span>{err.note.title}</span>
                          </Link>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#1C1C1E] bg-[#F2F2F7] px-2.5 py-1 rounded-full">
                            {err.conceptLabel || "Concepto general"}
                          </span>
                        )}
                        <span className="text-[11px] text-[#8E8E93]">
                          {new Date(err.createdAt).toLocaleDateString("es-CO", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        startTransition(async () => {
                          await deleteErrorLogAction(err.id);
                          router.refresh();
                        });
                      }}
                      className="p-1.5 rounded-xl text-[#8E8E93] hover:text-red-500 hover:bg-red-50 transition-colors"
                      title="Eliminar registro"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="p-3 rounded-2xl bg-rose-50/70 border border-rose-200/70 space-y-1">
                      <span className="font-bold text-rose-700 block">Qué respondí</span>
                      <p className="text-[#1C1C1E] whitespace-pre-wrap">{err.whatIAnswered}</p>
                    </div>
                    <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200/70 space-y-1">
                      <span className="font-bold text-emerald-700 block">Cuál era lo correcto</span>
                      <p className="text-[#1C1C1E] whitespace-pre-wrap">{err.correctAnswer}</p>
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-[#F2F2F7] text-xs space-y-0.5">
                    <span className="font-bold text-[#1C1C1E]">Por qué me equivoqué: </span>
                    <span className="text-[#3A3A3C]">{err.whyWrong}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PESTAÑA: TEMARIO / RUTA DE ESTUDIO Y METAS */}
      {activeTab === "roadmap" && (
        <div className="space-y-4">
          {subject.remediationCapsules && subject.remediationCapsules.length > 0 && (
            <div className="space-y-3">
              {subject.remediationCapsules.map((cap) => (
                <RemediationCapsuleBanner key={cap.id} capsule={cap} />
              ))}
            </div>
          )}
          <SubjectStudyRoadmapTab
            subjectId={subject.id}
            canManage={studyRoadmap?.canManage ?? true}
            topics={studyRoadmap?.topics || []}
            stats={
              studyRoadmap?.stats || {
                total: 0,
                mastered: 0,
                inProgress: 0,
                notStarted: 0,
                percent: 0,
              }
            }
            goals={subjectGoals || { suggested: [], active: [], completed: [] }}
            tasksOptions={subject.tasks.map((t) => ({ id: t.id, title: t.title }))}
          />
        </div>
      )}

      {/* Modal / Bottom Sheet: Crear Apunte */}
      {isCreatingNote && (
        <div
          onClick={() => setIsCreatingNote(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl p-6 space-y-4 animate-in slide-in-from-bottom-8 sm:zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between border-b border-black/5 pb-3">
              <h3 className="text-base font-bold text-[#1C1C1E]">
                Nuevo Apunte en {subject.name}
              </h3>
              <button
                type="button"
                onClick={() => setIsCreatingNote(false)}
                className="text-xs font-semibold text-[#8E8E93] hover:text-[#1C1C1E]"
              >
                Cerrar
              </button>
            </div>

            <form onSubmit={handleCreateNote} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                  Título del Tema o Clase
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Ej. Clase 5: Teorema Fundamental del Cálculo..."
                  value={newNoteTitle}
                  onChange={(e) => setNewNoteTitle(e.target.value)}
                  className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7] text-[#1C1C1E] focus:outline-hidden focus:border-[#007AFF]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                  Método de Estudio Inicial
                </label>
                <select
                  value={newNoteMethod}
                  onChange={(e) =>
                    setNewNoteMethod(e.target.value as "FREE" | "CORNELL" | "FEYNMAN")
                  }
                  className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7] text-[#1C1C1E] focus:outline-hidden focus:border-[#007AFF]"
                >
                  <option value="CORNELL">🗂️ Método Cornell (Ideas + Apuntes + Resumen)</option>
                  <option value="FEYNMAN">🧠 Método Feynman (Explicación para niño de 12 años)</option>
                  <option value="FREE">📝 Modo Libre (Apunte fluido)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingNote(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-medium text-[#8E8E93] hover:bg-black/5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isPending || !newNoteTitle.trim()}
                  className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#007AFF] text-white hover:bg-blue-600 transition-all shadow-xs disabled:opacity-50 active:scale-95"
                >
                  Comenzar Apunte
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal / Bottom Sheet: Editar Materia */}
      {isEditingSubject && (
        <div
          onClick={() => setIsEditingSubject(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl p-6 space-y-4 animate-in slide-in-from-bottom-8 sm:zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between border-b border-black/5 pb-3">
              <h3 className="text-base font-bold text-[#1C1C1E]">Editar Materia</h3>
              <button
                type="button"
                onClick={() => setIsEditingSubject(false)}
                className="text-xs font-semibold text-[#8E8E93] hover:text-[#1C1C1E]"
              >
                Cerrar
              </button>
            </div>

            <form onSubmit={handleUpdateSubject} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                  Nombre de la Materia
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                    Profesor
                  </label>
                  <input
                    type="text"
                    value={editTeacher}
                    onChange={(e) => setEditTeacher(e.target.value)}
                    className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                    Salón habitual
                  </label>
                  <input
                    type="text"
                    value={editRoom}
                    onChange={(e) => setEditRoom(e.target.value)}
                    className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditingSubject(false)}
                  className="px-4 py-2 rounded-xl text-xs text-[#8E8E93]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#007AFF] text-white shadow-xs"
                >
                  Guardar Cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal / Bottom Sheet: Crear Tarea */}
      {isAddingTask && (
        <div
          onClick={() => setIsAddingTask(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl p-6 space-y-4 animate-in slide-in-from-bottom-8 sm:zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between border-b border-black/5 pb-3">
              <h3 className="text-base font-bold text-[#1C1C1E]">Nueva Entrega o Parcial</h3>
              <button
                type="button"
                onClick={() => setIsAddingTask(false)}
                className="text-xs font-semibold text-[#8E8E93]"
              >
                Cerrar
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                  Título
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Parcial 2 de Derivadas"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                    Tipo
                  </label>
                  <select
                    value={taskType}
                    onChange={(e) => setTaskType(e.target.value as TaskTypeKey)}
                    className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7]"
                  >
                    <option value="EXAM">🎯 Parcial</option>
                    <option value="HOMEWORK">💼 Taller</option>
                    <option value="QUIZ">⚡ Quiz</option>
                    <option value="READING">📖 Lectura</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                    Fecha límite
                  </label>
                  <input
                    type="date"
                    required
                    value={taskDueDate}
                    onChange={(e) => setTaskDueDate(e.target.value)}
                    className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                    Hora de cierre
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="time"
                      value={taskDueTime}
                      onChange={(e) => setTaskDueTime(e.target.value)}
                      className="flex-1 text-xs sm:text-sm px-3 py-2 rounded-xl border border-black/10 bg-[#F2F2F7]"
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

                <div>
                  <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                    Apunte guía (opcional)
                  </label>
                  <select
                    value={taskGuideNoteId}
                    onChange={(e) => setTaskGuideNoteId(e.target.value)}
                    className="w-full text-xs sm:text-sm px-3 py-2 rounded-xl border border-black/10 bg-[#F2F2F7]"
                  >
                    <option value="">Ninguno</option>
                    {subject.notes.map((n) => (
                      <option key={n.id} value={n.id}>
                        📝 {n.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                  Descripción o guía (opcional)
                </label>
                <textarea
                  rows={2}
                  placeholder="Temas, instrucciones o enlaces clave..."
                  value={taskDescription}
                  onChange={(e) => setTaskDescription(e.target.value)}
                  className="w-full text-xs sm:text-sm px-3 py-2 rounded-xl border border-black/10 bg-[#F2F2F7] resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddingTask(false)}
                  className="px-4 py-2 rounded-xl text-xs text-[#8E8E93]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#007AFF] text-white shadow-xs"
                >
                  Guardar Entrega
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal / Bottom Sheet: Crear Corte */}
      {isAddingGrade && (
        <div
          onClick={() => setIsAddingGrade(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl p-6 space-y-4 animate-in slide-in-from-bottom-8 sm:zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between border-b border-black/5 pb-3">
              <h3 className="text-base font-bold text-[#1C1C1E]">Nuevo Corte de Nota</h3>
              <button
                type="button"
                onClick={() => setIsAddingGrade(false)}
                className="text-xs font-semibold text-[#8E8E93]"
              >
                Cerrar
              </button>
            </div>

            <form onSubmit={handleCreateGrade} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                  Nombre de la Evaluación
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Parcial 1, Talleres prácticos..."
                  value={gradeName}
                  onChange={(e) => setGradeName(e.target.value)}
                  className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                    Porcentaje (%)
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    max="100"
                    placeholder="30"
                    value={gradeWeight}
                    onChange={(e) => setGradeWeight(e.target.value)}
                    className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                    Nota obtenida (Opcional)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="5.0"
                    placeholder="Ej. 4.2"
                    value={gradeScore}
                    onChange={(e) => setGradeScore(e.target.value)}
                    className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddingGrade(false)}
                  className="px-4 py-2 rounded-xl text-xs text-[#8E8E93]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#007AFF] text-white shadow-xs"
                >
                  Guardar Corte
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Registro Rápido de Error */}
      <QuickErrorModal
        isOpen={isAddingError}
        onClose={() => setIsAddingError(false)}
        subjects={[
          {
            id: subject.id,
            name: subject.name,
            emoji: subject.emoji,
            color: subject.color,
          },
        ]}
        notes={subject.notes.map((n) => ({
          id: n.id,
          title: n.title,
          subjectId: subject.id,
        }))}
        defaultSubjectId={subject.id}
      />

      {/* Modal de Detalle y Recursos de Tarea */}
      <TaskDetailModal
        task={selectedTask}
        isOpen={Boolean(selectedTask)}
        onClose={() => setSelectedTask(null)}
        subjectNotes={subject.notes.map((n) => ({
          id: n.id,
          title: n.title,
          subjectId: subject.id,
        }))}
        linkedTopics={selectedTask ? taskTopicsMap?.[selectedTask.id] : undefined}
        canManage={studyRoadmap?.canManage ?? true}
      />

      {/* Modal de Confirmación Estilizado */}
      <ConfirmModal
        isOpen={isConfirmDeleteSubjectOpen}
        onClose={() => setIsConfirmDeleteSubjectOpen(false)}
        onConfirm={confirmDeleteSubject}
        title={`¿Eliminar ${subject.name}?`}
        message="Se eliminará la materia junto con todos sus apuntes, tareas y cortes de notas de forma irreversible."
        confirmText="Eliminar Materia"
        isDestructive={true}
        isLoading={isPending}
      />

      <ConfirmModal
        isOpen={Boolean(noteToDelete)}
        onClose={() => setNoteToDelete(null)}
        onConfirm={() => {
          if (!noteToDelete) return;
          const targetId = noteToDelete.id;
          startTransition(async () => {
            const res = await deleteNotePageAction(targetId);
            if (res.success) {
              try {
                localStorage.removeItem(`note_draft_${targetId}`);
              } catch {}
              setNoteToDelete(null);
              router.refresh();
            }
          });
        }}
        title={`¿Eliminar "${noteToDelete?.title || "apunte"}"?`}
        message="Se eliminará el apunte y su historial de intentos de forma irreversible."
        confirmText="Eliminar Apunte"
        isDestructive={true}
        isLoading={isPending}
      />
    </div>
  );
}
