"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  Users,
  Copy,
  Check,
  Megaphone,
  BookOpen,
  CalendarDays,
  ClipboardList,
  Plus,
  Trash2,
  ShieldCheck,
  UserPlus,
  Loader2,
  Link2,
  Sparkles,
} from "lucide-react";
import type { CohortManagementData } from "@/server/cohort-queries";
import {
  createCohortAction,
  joinCohortByCodeAction,
  setCohortMemberRoleAction,
  createCohortAnnouncementAction,
  createCohortSubjectAction,
  createCohortScheduleBlockAction,
  createOrUpdateCohortTaskAction,
} from "@/server/cohort-actions";
import { toCalendarDateIso } from "@/lib/utils";
import { TASK_TYPES, TaskTypeKey } from "@/lib/validations";

interface CohortManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  managementData: CohortManagementData | null;
}

type ManagerTab = "team" | "announcements" | "subjects" | "tasks";

const SUBJECT_COLORS = [
  "#007AFF",
  "#34C759",
  "#FF9500",
  "#AF52DE",
  "#FF3B30",
  "#5856D6",
  "#00C7BE",
];

const SUBJECT_EMOJIS = ["📚", "🧮", "🧪", "💻", "⚖️", "🧬", "🏛️", "🎨"];

const DAYS_OF_WEEK = [
  { value: 1, label: "Lunes" },
  { value: 2, label: "Martes" },
  { value: 3, label: "Miércoles" },
  { value: 4, label: "Jueves" },
  { value: 5, label: "Viernes" },
  { value: 6, label: "Sábado" },
  { value: 7, label: "Domingo" },
];

export function CohortManagerModal({
  isOpen,
  onClose,
  managementData,
}: CohortManagerModalProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [activeTab, setActiveTab] = useState<ManagerTab>("team");
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Crear o unirse a cohorte (cuando no hay grupo activo)
  const [newCohortName, setNewCohortName] = useState("");
  const [newCohortDesc, setNewCohortDesc] = useState("");
  const [joinCode, setJoinCode] = useState("");

  // Avisos
  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [annPinned, setAnnPinned] = useState(true);

  // Materia compartida
  const [subName, setSubName] = useState("");
  const [subEmoji, setSubEmoji] = useState("📚");
  const [subColor, setSubColor] = useState("#007AFF");
  const [subTeacher, setSubTeacher] = useState("");
  const [subRoom, setSubRoom] = useState("");

  // Bloque de horario compartido
  const [schedSubjectId, setSchedSubjectId] = useState("");
  const [schedDay, setSchedDay] = useState(1);
  const [schedStart, setSchedStart] = useState("08:00");
  const [schedEnd, setSchedEnd] = useState("10:00");
  const [schedRoom, setSchedRoom] = useState("");
  const [schedUrl, setSchedUrl] = useState("");

  // Entrega paso a paso compartida
  const [taskSubjectId, setTaskSubjectId] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskType, setTaskType] = useState<TaskTypeKey>("HOMEWORK");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskDueTime, setTaskDueTime] = useState("23:59");
  const [taskMinutes, setTaskMinutes] = useState("30");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskSteps, setTaskSteps] = useState<string[]>([
    "Leer las instrucciones completas",
    "Resolver los ejercicios principales",
    "Revisar y subir la entrega",
  ]);
  const [newStepText, setNewStepText] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    setTaskDueDate((prev) => prev || toCalendarDateIso(new Date()));
    if (managementData?.subjects.length) {
      setSchedSubjectId((prev) => prev || managementData.subjects[0].id);
      setTaskSubjectId((prev) => prev || managementData.subjects[0].id);
    }
  }, [isOpen, managementData]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const showMessage = (type: "ok" | "err", text: string) => {
    setFeedback({ type, text });
  };

  const handleCopyInviteLink = async () => {
    if (!managementData) return;
    const relativePath = `/join/${managementData.cohort.inviteCode}`;
    const fullUrl =
      typeof window !== "undefined" ? `${window.location.origin}${relativePath}` : relativePath;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      showMessage("err", `Copia este enlace: ${fullUrl}`);
    }
  };

  const handleCreateCohort = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCohortName.trim()) return;
    startTransition(async () => {
      const res = await createCohortAction({
        name: newCohortName.trim(),
        description: newCohortDesc.trim() || undefined,
      });
      if (!res.success) {
        showMessage("err", res.error);
        return;
      }
      setNewCohortName("");
      setNewCohortDesc("");
      showMessage("ok", `¡Grupo "${res.data.name}" creado! Ya puedes invitar a tu salón.`);
      router.refresh();
    });
  };

  const handleJoinCohort = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    startTransition(async () => {
      const res = await joinCohortByCodeAction(joinCode.trim());
      if (!res.success) {
        showMessage("err", res.error);
        return;
      }
      setJoinCode("");
      showMessage("ok", `Te uniste a "${res.data.cohortName}".`);
      router.refresh();
    });
  };

  const handleToggleMemberRole = (targetUserId: string, currentRole: string) => {
    if (!managementData) return;
    const nextRole = currentRole === "CO_MONITOR" ? "STUDENT" : "CO_MONITOR";
    startTransition(async () => {
      const res = await setCohortMemberRoleAction({
        cohortId: managementData.cohort.id,
        targetUserId,
        role: nextRole,
      });
      if (!res.success) {
        showMessage("err", res.error);
        return;
      }
      showMessage(
        "ok",
        nextRole === "CO_MONITOR"
          ? "Compañero nombrado como Co-Monitor."
          : "Rol actualizado a Estudiante."
      );
      router.refresh();
    });
  };

  const handleCreateAnnouncement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!managementData || !annTitle.trim() || !annBody.trim()) return;
    startTransition(async () => {
      const res = await createCohortAnnouncementAction({
        cohortId: managementData.cohort.id,
        title: annTitle.trim(),
        body: annBody.trim(),
        isPinned: annPinned,
      });
      if (!res.success) {
        showMessage("err", res.error);
        return;
      }
      setAnnTitle("");
      setAnnBody("");
      showMessage("ok", "Aviso publicado para todo el grupo.");
      router.refresh();
    });
  };

  const handleCreateSubject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!managementData || !subName.trim()) return;
    startTransition(async () => {
      const res = await createCohortSubjectAction({
        cohortId: managementData.cohort.id,
        name: subName.trim(),
        emoji: subEmoji,
        color: subColor,
        teacherName: subTeacher.trim() || null,
        defaultRoom: subRoom.trim() || null,
      });
      if (!res.success) {
        showMessage("err", res.error);
        return;
      }
      setSubName("");
      setSubTeacher("");
      setSubRoom("");
      showMessage("ok", `Materia "${subName.trim()}" agregada al grupo.`);
      router.refresh();
    });
  };

  const handleCreateSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!managementData || !schedSubjectId) return;
    startTransition(async () => {
      const res = await createCohortScheduleBlockAction({
        cohortId: managementData.cohort.id,
        subjectId: schedSubjectId,
        dayOfWeek: schedDay,
        startTime: schedStart,
        endTime: schedEnd,
        room: schedRoom.trim() || null,
        externalUrl: schedUrl.trim() || null,
      });
      if (!res.success) {
        showMessage("err", res.error);
        return;
      }
      setSchedRoom("");
      setSchedUrl("");
      showMessage("ok", "Clase agregada al horario del grupo.");
      router.refresh();
    });
  };

  const handleAddStep = () => {
    const clean = newStepText.trim();
    if (!clean) return;
    setTaskSteps((prev) => [...prev, clean]);
    setNewStepText("");
  };

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!managementData || !taskSubjectId || !taskTitle.trim()) return;
    const cleanSteps = taskSteps
      .map((s) => s.trim())
      .filter(Boolean)
      .map((title, idx) => ({ id: `step-${idx + 1}`, title }));
    startTransition(async () => {
      const res = await createOrUpdateCohortTaskAction({
        cohortId: managementData.cohort.id,
        subjectId: taskSubjectId,
        title: taskTitle.trim(),
        type: taskType,
        dueDate: taskDueDate || toCalendarDateIso(new Date()),
        dueTime: taskDueTime || "23:59",
        description: taskDescription.trim(),
        steps: cleanSteps,
        estimatedMinutes: Number(taskMinutes) || 30,
      });
      if (!res.success) {
        showMessage("err", res.error);
        return;
      }
      setTaskTitle("");
      setTaskDescription("");
      showMessage("ok", "Entrega publicada con sus pasos para todo el grupo.");
      router.refresh();
    });
  };

  const isMonitor = managementData?.myRole === "MONITOR";
  const canManageContent =
    managementData?.myRole === "MONITOR" || managementData?.myRole === "CO_MONITOR";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Gestionar grupo de carrera"
      data-testid="cohort-manager-modal"
    >
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full sm:max-w-2xl bg-[#F2F2F7] rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-white/80 backdrop-blur-xl border-b border-black/5 px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-[#1C1C1E] truncate">
                {managementData ? managementData.cohort.name : "Grupo de Carrera"}
              </h2>
              <p className="text-xs text-[#636366] truncate">
                {managementData
                  ? isMonitor
                    ? "Eres el Monitor del grupo · Control total"
                    : canManageContent
                    ? "Eres Co-Monitor · Puedes publicar materias, entregas y avisos"
                    : "Miembro del grupo"
                  : "Crea un grupo para tu salón o únete con un código"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar gestor de grupo"
            className="min-w-[44px] min-h-[44px] rounded-full bg-[#F2F2F7] text-[#636366] hover:text-[#1C1C1E] inline-flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {feedback && (
            <div
              className={`px-4 py-3 rounded-2xl text-xs font-semibold ${
                feedback.type === "ok"
                  ? "bg-[#34C759]/15 text-[#1B7A34]"
                  : "bg-[#FF3B30]/15 text-[#D70015]"
              }`}
            >
              {feedback.text}
            </div>
          )}

          {!managementData ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Crear grupo */}
              <form
                onSubmit={handleCreateCohort}
                className="bg-white rounded-3xl p-5 border border-black/5 shadow-2xs space-y-3"
              >
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#007AFF]" />
                  <h3 className="text-sm font-bold text-[#1C1C1E]">
                    Crear grupo para mi salón
                  </h3>
                </div>
                <p className="text-xs text-[#636366]">
                  Carga las materias, horarios y entregas una sola vez para tus compañeros.
                </p>
                <input
                  type="text"
                  required
                  value={newCohortName}
                  onChange={(e) => setNewCohortName(e.target.value)}
                  placeholder="Ej. Ingeniería Sistemas - Semestre 3"
                  className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/30"
                />
                <input
                  type="text"
                  value={newCohortDesc}
                  onChange={(e) => setNewCohortDesc(e.target.value)}
                  placeholder="Descripción corta (opcional)"
                  className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/30"
                />
                <button
                  type="submit"
                  disabled={isPending || !newCohortName.trim()}
                  className="w-full min-h-[44px] rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>Crear grupo y generar enlace</span>
                </button>
              </form>

              {/* Unirse con código */}
              <form
                onSubmit={handleJoinCohort}
                className="bg-white rounded-3xl p-5 border border-black/5 shadow-2xs space-y-3"
              >
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-[#34C759]" />
                  <h3 className="text-sm font-bold text-[#1C1C1E]">
                    Tengo un código de invitación
                  </h3>
                </div>
                <p className="text-xs text-[#636366]">
                  Pídele el código o enlace de WhatsApp al monitor de tu carrera o salón.
                </p>
                <input
                  type="text"
                  required
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Ej. U-ABC123"
                  className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm font-mono uppercase text-[#1C1C1E] focus:outline-none focus:ring-2 focus:ring-[#34C759]/30"
                />
                <button
                  type="submit"
                  disabled={isPending || !joinCode.trim()}
                  className="w-full min-h-[44px] rounded-2xl bg-[#34C759] hover:bg-[#28B44A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                  <span>Unirme al grupo</span>
                </button>
              </form>
            </div>
          ) : (
            <>
              {/* Tarjeta de invitación por WhatsApp */}
              <div className="bg-white rounded-3xl p-4 border border-black/5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-[#007AFF] shrink-0" />
                    <span className="text-xs font-bold text-[#1C1C1E]">
                      Enlace para invitar por WhatsApp
                    </span>
                  </div>
                  <p className="text-xs text-[#636366] mt-0.5 truncate">
                    Código: <strong className="font-mono text-[#1C1C1E]">{managementData.cohort.inviteCode}</strong> · Ruta{" "}
                    <span className="font-mono">/join/{managementData.cohort.inviteCode}</span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleCopyInviteLink}
                  data-testid="copy-cohort-invite-btn"
                  className="min-h-[44px] px-4 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 active:scale-95 transition-transform"
                >
                  {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedLink ? "¡Enlace copiado!" : "Copiar enlace"}</span>
                </button>
              </div>

              {/* Pestañas del gestor */}
              <div className="flex flex-wrap gap-2">
                {[
                  { id: "team" as const, label: "Equipo", icon: Users },
                  { id: "announcements" as const, label: "Avisos", icon: Megaphone },
                  { id: "subjects" as const, label: "Materias y Horario", icon: BookOpen },
                  { id: "tasks" as const, label: "Entregas", icon: ClipboardList },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`min-h-[44px] px-3.5 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all ${
                        active
                          ? "bg-[#007AFF] text-white shadow-xs"
                          : "bg-white text-[#1C1C1E] border border-black/5 hover:bg-white/80"
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: EQUIPO Y CO-MONITORES */}
              {activeTab === "team" && (
                <div className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#1C1C1E]">
                      Compañeros en el grupo ({managementData.members.length})
                    </h3>
                    {isMonitor && (
                      <span className="text-[11px] text-[#636366]">
                        Puedes nombrar Co-Monitores para que te ayuden
                      </span>
                    )}
                  </div>

                  <div className="space-y-2">
                    {managementData.members.map((member) => {
                      const roleLabel =
                        member.role === "MONITOR"
                          ? "Monitor"
                          : member.role === "CO_MONITOR"
                          ? "Co-Monitor"
                          : "Estudiante";

                      return (
                        <div
                          key={member.id}
                          className="p-3 rounded-2xl bg-[#F2F2F7] border border-black/5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#1C1C1E] truncate">
                              {member.user.name}
                            </p>
                            <p className="text-xs text-[#636366] truncate">
                              {member.user.email}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                member.role === "MONITOR"
                                  ? "bg-[#007AFF]/15 text-[#007AFF]"
                                  : member.role === "CO_MONITOR"
                                  ? "bg-[#AF52DE]/15 text-[#8944AB]"
                                  : "bg-white text-[#636366] border border-black/5"
                              }`}
                            >
                              {roleLabel}
                            </span>

                            {isMonitor && member.role !== "MONITOR" && (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() =>
                                  handleToggleMemberRole(member.userId, member.role)
                                }
                                data-testid={`toggle-role-${member.userId}`}
                                className="min-h-[44px] px-3 rounded-xl bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E] hover:bg-black/5 inline-flex items-center gap-1.5"
                              >
                                <ShieldCheck className="w-3.5 h-3.5 text-[#AF52DE]" />
                                <span>
                                  {member.role === "CO_MONITOR"
                                    ? "Pasar a Estudiante"
                                    : "Hacer Co-Monitor"}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 2: AVISOS DEL MONITOR */}
              {activeTab === "announcements" && (
                <div className="space-y-4">
                  {canManageContent && (
                    <form
                      onSubmit={handleCreateAnnouncement}
                      className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs space-y-3"
                    >
                      <h3 className="text-sm font-bold text-[#1C1C1E]">
                        Publicar aviso para el salón
                      </h3>
                      <input
                        type="text"
                        required
                        value={annTitle}
                        onChange={(e) => setAnnTitle(e.target.value)}
                        placeholder="Ej. Cambio de salón para Cálculo"
                        className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                      />
                      <textarea
                        required
                        rows={3}
                        value={annBody}
                        onChange={(e) => setAnnBody(e.target.value)}
                        placeholder="Escribe el mensaje claro para tus compañeros..."
                        className="w-full p-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                      />
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1C1C1E] min-h-[44px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={annPinned}
                            onChange={(e) => setAnnPinned(e.target.checked)}
                            className="w-4 h-4 rounded accent-[#007AFF]"
                          />
                          <span>Fijar arriba en la pantalla Hoy</span>
                        </label>
                        <button
                          type="submit"
                          disabled={isPending}
                          className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <Megaphone className="w-4 h-4" />
                          <span>Publicar aviso</span>
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs space-y-2.5">
                    <h3 className="text-sm font-bold text-[#1C1C1E]">Avisos recientes</h3>
                    {managementData.announcements.length === 0 ? (
                      <p className="text-xs text-[#636366] py-2">
                        Aún no hay avisos publicados en este grupo.
                      </p>
                    ) : (
                      managementData.announcements.map((a) => (
                        <div
                          key={a.id}
                          className="p-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-bold text-[#1C1C1E]">{a.title}</p>
                            {a.isPinned && (
                              <span className="px-2 py-0.5 rounded-full bg-[#FF9500]/15 text-[#B25E00] text-[10px] font-bold">
                                Fijado
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#3A3A3C] whitespace-pre-wrap">{a.body}</p>
                          <p className="text-[11px] text-[#8E8E93]">Por {a.authorName}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: MATERIAS Y HORARIO */}
              {activeTab === "subjects" && (
                <div className="space-y-4">
                  {canManageContent && (
                    <>
                      <form
                        onSubmit={handleCreateSubject}
                        className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs space-y-3"
                      >
                        <h3 className="text-sm font-bold text-[#1C1C1E]">
                          Agregar materia compartida
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            required
                            value={subName}
                            onChange={(e) => setSubName(e.target.value)}
                            placeholder="Nombre de la materia"
                            className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                          />
                          <input
                            type="text"
                            value={subTeacher}
                            onChange={(e) => setSubTeacher(e.target.value)}
                            placeholder="Profe (opcional)"
                            className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                          />
                        </div>
                        <input
                          type="text"
                          value={subRoom}
                          onChange={(e) => setSubRoom(e.target.value)}
                          placeholder="Salón habitual (opcional, ej. Bloque B - 204)"
                          className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {SUBJECT_EMOJIS.map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => setSubEmoji(em)}
                                className={`min-w-[36px] min-h-[36px] rounded-xl text-base inline-flex items-center justify-center ${
                                  subEmoji === em
                                    ? "bg-[#007AFF]/15 ring-2 ring-[#007AFF]"
                                    : "bg-[#F2F2F7]"
                                }`}
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {SUBJECT_COLORS.map((c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => setSubColor(c)}
                                className={`w-7 h-7 rounded-full border-2 ${
                                  subColor === c ? "border-[#1C1C1E] scale-110" : "border-transparent"
                                }`}
                                style={{ backgroundColor: c }}
                                aria-label={`Color ${c}`}
                              />
                            ))}
                          </div>
                        </div>
                        <button
                          type="submit"
                          disabled={isPending}
                          className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Guardar materia</span>
                        </button>
                      </form>

                      {managementData.subjects.length > 0 && (
                        <form
                          onSubmit={handleCreateSchedule}
                          className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs space-y-3"
                        >
                          <div className="flex items-center gap-2">
                            <CalendarDays className="w-4 h-4 text-[#007AFF]" />
                            <h3 className="text-sm font-bold text-[#1C1C1E]">
                              Agregar clase al horario
                            </h3>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <select
                              value={schedSubjectId}
                              onChange={(e) => setSchedSubjectId(e.target.value)}
                              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                            >
                              {managementData.subjects.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.emoji} {s.name}
                                </option>
                              ))}
                            </select>
                            <select
                              value={schedDay}
                              onChange={(e) => setSchedDay(Number(e.target.value))}
                              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                            >
                              {DAYS_OF_WEEK.map((d) => (
                                <option key={d.value} value={d.value}>
                                  {d.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                            <input
                              type="time"
                              value={schedStart}
                              onChange={(e) => setSchedStart(e.target.value)}
                              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                            />
                            <input
                              type="time"
                              value={schedEnd}
                              onChange={(e) => setSchedEnd(e.target.value)}
                              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                            />
                            <input
                              type="text"
                              value={schedRoom}
                              onChange={(e) => setSchedRoom(e.target.value)}
                              placeholder="Salón"
                              className="col-span-2 sm:col-span-1 w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                            />
                          </div>
                          <input
                            type="url"
                            value={schedUrl}
                            onChange={(e) => setSchedUrl(e.target.value)}
                            placeholder="Enlace de clase virtual (Meet / Zoom / Teams, opcional)"
                            className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                          />
                          <button
                            type="submit"
                            disabled={isPending}
                            className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Agregar al horario</span>
                          </button>
                        </form>
                      )}
                    </>
                  )}

                  <div className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs space-y-2">
                    <h3 className="text-sm font-bold text-[#1C1C1E]">
                      Materias del grupo ({managementData.subjects.length})
                    </h3>
                    {managementData.subjects.length === 0 ? (
                      <p className="text-xs text-[#636366]">Aún no hay materias compartidas.</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {managementData.subjects.map((s) => (
                          <div
                            key={s.id}
                            className="p-3 rounded-2xl bg-[#F2F2F7] border border-black/5 flex items-center gap-2.5"
                          >
                            <span className="text-lg">{s.emoji}</span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#1C1C1E] truncate">{s.name}</p>
                              {(s.teacherName || s.defaultRoom) && (
                                <p className="text-[11px] text-[#636366] truncate">
                                  {[s.teacherName, s.defaultRoom].filter(Boolean).join(" · ")}
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: ENTREGAS PASO A PASO */}
              {activeTab === "tasks" && (
                <div className="space-y-4">
                  {canManageContent && (
                    <form
                      onSubmit={handleCreateTask}
                      className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs space-y-3"
                    >
                      <h3 className="text-sm font-bold text-[#1C1C1E]">
                        Nueva entrega con lista de pasos
                      </h3>
                      {managementData.subjects.length === 0 ? (
                        <p className="text-xs text-[#636366]">
                          Primero agrega al menos una materia en la pestaña «Materias y Horario».
                        </p>
                      ) : (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <select
                              value={taskSubjectId}
                              onChange={(e) => setTaskSubjectId(e.target.value)}
                              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                            >
                              {managementData.subjects.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.emoji} {s.name}
                                </option>
                              ))}
                            </select>
                            <select
                              value={taskType}
                              onChange={(e) => setTaskType(e.target.value as TaskTypeKey)}
                              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                            >
                              {Object.entries(TASK_TYPES).map(([k, v]) => (
                                <option key={k} value={k}>
                                  {v.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <input
                            type="text"
                            required
                            value={taskTitle}
                            onChange={(e) => setTaskTitle(e.target.value)}
                            placeholder="Ej. Taller 2: Derivadas paso a paso"
                            className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                          />

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <input
                              type="date"
                              required
                              value={taskDueDate}
                              onChange={(e) => setTaskDueDate(e.target.value)}
                              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                            />
                            <input
                              type="time"
                              value={taskDueTime}
                              onChange={(e) => setTaskDueTime(e.target.value)}
                              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                            />
                            <input
                              type="number"
                              min={5}
                              max={360}
                              value={taskMinutes}
                              onChange={(e) => setTaskMinutes(e.target.value)}
                              placeholder="Minutos aprox."
                              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                            />
                          </div>

                          <textarea
                            rows={2}
                            value={taskDescription}
                            onChange={(e) => setTaskDescription(e.target.value)}
                            placeholder="¿Qué hay que entregar y cómo se califica?"
                            className="w-full p-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E]"
                          />

                          {/* Constructor de pasos */}
                          <div className="space-y-2 p-3 rounded-2xl bg-[#F2F2F7] border border-black/5">
                            <span className="text-xs font-bold text-[#1C1C1E] block">
                              Pasos sugeridos para el estudiante
                            </span>
                            <div className="space-y-1.5">
                              {taskSteps.map((step, idx) => (
                                <div key={`${step}-${idx}`} className="flex items-center gap-2">
                                  <span className="w-6 h-6 rounded-full bg-[#007AFF] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                                    {idx + 1}
                                  </span>
                                  <span className="flex-1 text-xs text-[#1C1C1E]">{step}</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setTaskSteps((prev) => prev.filter((_, i) => i !== idx))
                                    }
                                    aria-label="Quitar paso"
                                    className="min-w-[36px] min-h-[36px] rounded-xl text-[#D70015] hover:bg-[#FF3B30]/10 inline-flex items-center justify-center"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                            <div className="flex items-center gap-2 pt-1">
                              <input
                                type="text"
                                value={newStepText}
                                onChange={(e) => setNewStepText(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    handleAddStep();
                                  }
                                }}
                                placeholder="Agregar otro paso..."
                                className="flex-1 min-h-[44px] px-3 rounded-xl bg-white border border-black/5 text-xs text-[#1C1C1E]"
                              />
                              <button
                                type="button"
                                onClick={handleAddStep}
                                className="min-h-[44px] px-3.5 rounded-xl bg-white border border-black/10 text-xs font-semibold text-[#007AFF]"
                              >
                                Agregar
                              </button>
                            </div>
                          </div>

                          <button
                            type="submit"
                            disabled={isPending}
                            className="w-full min-h-[44px] rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Publicar entrega para el grupo</span>
                          </button>
                        </>
                      )}
                    </form>
                  )}

                  <div className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs space-y-2">
                    <h3 className="text-sm font-bold text-[#1C1C1E]">
                      Entregas compartidas ({managementData.tasks.length})
                    </h3>
                    {managementData.tasks.length === 0 ? (
                      <p className="text-xs text-[#636366]">
                        Todavía no hay entregas publicadas en el grupo.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {managementData.tasks.map((t) => (
                          <div
                            key={t.id}
                            className="p-3 rounded-2xl bg-[#F2F2F7] border border-black/5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#1C1C1E] truncate">
                                {t.subject.emoji} {t.title}
                              </p>
                              <p className="text-[11px] text-[#636366]">
                                {t.subject.name} · Entrega {toCalendarDateIso(t.dueDate)}
                              </p>
                            </div>
                            <span className="text-[11px] font-semibold text-[#007AFF] shrink-0">
                              ~{t.estimatedMinutes ?? 30} min
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
