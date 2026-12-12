"use client";

import { useMemo, useState, useTransition } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, Plus, MapPin, User, ArrowRight, Award, Archive, SlidersHorizontal } from "lucide-react";
import { APPLE_COLORS } from "@/lib/validations";
import { createSubjectAction } from "@/server/actions";
import { updateSubjectCareerMetaAction } from "@/server/career-actions";
import { formatGrade } from "@/lib/utils";
import { SubjectsSolarSystem } from "./SubjectsSolarSystem";

interface SubjectListItem {
  id: string;
  name: string;
  emoji: string;
  color: string;
  teacherName: string | null;
  defaultRoom: string | null;
  passingGrade: number;
  currentAverage: number;
  hardCount: number;
  readyCount: number;
  semesterLabel?: string;
  credits?: number;
  targetGrade?: number;
  isArchived?: boolean;
  topicsTotal?: number;
  topicsMastered?: number;
  masteryPct?: number;
  pendingTasks?: number;
  nextDueDays?: number | null;
  nextDueTitle?: string | null;
  _count: {
    notes: number;
    tasks: number;
    schedules: number;
  };
}

interface SubjectsListProps {
  subjects: SubjectListItem[];
}

export function SubjectsListView({ subjects }: SubjectsListProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [isCreating, setIsCreating] = useState(false);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("📚");
  const [color, setColor] = useState("#007AFF");
  const [teacherName, setTeacherName] = useState("");
  const [defaultRoom, setDefaultRoom] = useState("");
  const [passingGrade, setPassingGrade] = useState("3.0");

  // Filtro de Semestre / Archivo
  const [selectedFilter, setSelectedFilter] = useState<string>("ALL");

  // Modal de edición de metadatos de carrera (semestre, créditos, meta, archivo)
  const [editingMetaSubject, setEditingMetaSubject] = useState<SubjectListItem | null>(null);
  const [metaSemester, setMetaSemester] = useState("Semestre Actual");
  const [metaCredits, setMetaCredits] = useState("3");
  const [metaTargetGrade, setMetaTargetGrade] = useState("4.3");
  const [metaArchived, setMetaArchived] = useState(false);

  const distinctSemesters = useMemo(() => {
    const set = new Set<string>();
    for (const sub of subjects) {
      if (!sub.isArchived) {
        set.add((sub.semesterLabel || "Semestre Actual").trim() || "Semestre Actual");
      }
    }
    return Array.from(set);
  }, [subjects]);

  const filteredSubjects = useMemo(() => {
    if (selectedFilter === "ARCHIVED") {
      return subjects.filter((s) => Boolean(s.isArchived));
    }
    if (selectedFilter === "ALL") {
      return subjects.filter((s) => !s.isArchived);
    }
    return subjects.filter(
      (s) => !s.isArchived && (s.semesterLabel || "Semestre Actual") === selectedFilter
    );
  }, [subjects, selectedFilter]);

  const solarSubjects = useMemo(
    () =>
      filteredSubjects.map((s) => ({
        id: s.id,
        name: s.name,
        emoji: s.emoji,
        color: s.color,
        credits: s.credits,
        currentAverage: s.currentAverage,
        topicsTotal: s.topicsTotal,
        topicsMastered: s.topicsMastered,
        masteryPct: s.masteryPct,
        pendingTasks: s.pendingTasks,
        nextDueDays: s.nextDueDays,
        nextDueTitle: s.nextDueTitle,
      })),
    [filteredSubjects]
  );

  const openMetaModal = (sub: SubjectListItem) => {
    setEditingMetaSubject(sub);
    setMetaSemester(sub.semesterLabel || "Semestre Actual");
    setMetaCredits(String(sub.credits ?? 3));
    setMetaTargetGrade(String(sub.targetGrade ?? 4.3));
    setMetaArchived(Boolean(sub.isArchived));
  };

  const handleSaveCareerMeta = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMetaSubject) return;
    startTransition(async () => {
      await updateSubjectCareerMetaAction(editingMetaSubject.id, {
        semesterLabel: metaSemester.trim() || "Semestre Actual",
        credits: Math.max(0, Math.min(20, Math.round(Number(metaCredits) || 3))),
        targetGrade: Math.max(0, Math.min(5, Number(metaTargetGrade) || 4.3)),
        isArchived: metaArchived,
      });
      setEditingMetaSubject(null);
      router.refresh();
    });
  };

  const handleToggleArchive = (sub: SubjectListItem) => {
    startTransition(async () => {
      await updateSubjectCareerMetaAction(sub.id, {
        isArchived: !sub.isArchived,
      });
      router.refresh();
    });
  };

  const emojiList = ["📐", "🔬", "🗣️", "🎨", "🧠", "💻", "⚖️", "🏥", "📊", "🚀", "🎸", "📚"];

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    startTransition(async () => {
      const res = await createSubjectAction({
        name: name.trim(),
        emoji,
        color,
        teacherName: teacherName.trim() || null,
        defaultRoom: defaultRoom.trim() || null,
        passingGrade: Number(passingGrade) || 3.0,
      });

      if (res.success && res.data) {
        setIsCreating(false);
        setName("");
        setTeacherName("");
        setDefaultRoom("");
        router.push(`/subjects/${res.data.id}`);
      }
    });
  };

  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-200">
      {/* 1. Header Apple Large Title */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider">
            Tus Cuadernos de Estudio
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#1C1C1E]">
            Mis Materias
          </h1>
        </div>

        <button
          onClick={() => setIsCreating(true)}
          className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-blue-600 transition-all shadow-xs active:scale-95"
        >
          <Plus className="w-4 h-4" />
          <span>Nueva Materia</span>
        </button>
      </div>

      {/* Selector de Semestre / Archivo */}
      {subjects.length > 0 && (
        <div
          data-testid="semester-filter-pills"
          className="flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            onClick={() => setSelectedFilter("ALL")}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
              selectedFilter === "ALL"
                ? "bg-[#1C1C1E] text-white shadow-xs"
                : "bg-white text-[#1C1C1E] border border-black/10 hover:bg-black/5"
            }`}
          >
            Todos
          </button>
          {distinctSemesters.map((sem) => (
            <button
              key={sem}
              type="button"
              onClick={() => setSelectedFilter(sem)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                selectedFilter === sem
                  ? "bg-[#007AFF] text-white shadow-xs"
                  : "bg-white text-[#1C1C1E] border border-black/10 hover:bg-black/5"
              }`}
            >
              {sem}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSelectedFilter("ARCHIVED")}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all inline-flex items-center gap-1.5 ${
              selectedFilter === "ARCHIVED"
                ? "bg-slate-700 text-white shadow-xs"
                : "bg-white text-[#8E8E93] border border-black/10 hover:bg-black/5"
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Archivadas</span>
          </button>
        </div>
      )}

      {/* 2. Cuadrícula de Cuadernos */}
      {subjects.length === 0 ? (
        <div className="apple-card p-12 rounded-3xl text-center border border-black/5 space-y-3">
          <BookOpen className="w-10 h-10 text-[#8E8E93] mx-auto opacity-50" />
          <h3 className="text-base font-bold text-[#1C1C1E]">Aún no tienes materias registradas</h3>
          <p className="text-xs text-[#8E8E93] max-w-sm mx-auto">
            Crea tu primer cuaderno universitario para organizar tus apuntes con métodos Cornell, Feynman y Active Recall.
          </p>
          <button
            onClick={() => setIsCreating(true)}
            className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-blue-600 transition-all shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Crear Primera Materia</span>
          </button>
        </div>
      ) : filteredSubjects.length === 0 ? (
        <div className="apple-card p-10 rounded-3xl text-center border border-black/5 space-y-2">
          <Archive className="w-8 h-8 text-[#8E8E93] mx-auto opacity-50" />
          <h3 className="text-sm font-bold text-[#1C1C1E]">
            No hay materias en esta vista
          </h3>
          <p className="text-xs text-[#8E8E93]">
            Prueba seleccionando otro semestre o &quot;Todos&quot;.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          <SubjectsSolarSystem
            subjects={solarSubjects}
            semesterLabel={
              selectedFilter === "ALL"
                ? undefined
                : selectedFilter === "ARCHIVED"
                  ? "Archivadas"
                  : selectedFilter
            }
          />

          {/* Hangar: acceso rápido y gestión de cada materia */}
          <div className="space-y-2.5" data-testid="subjects-hangar">
            <p className="text-xs font-bold uppercase tracking-wider text-[#8E8E93] px-1">
              Hangar de materias
            </p>
            {filteredSubjects.map((sub, idx) => (
              <div
                key={sub.id}
                data-testid="subject-hangar-row"
                style={{ "--stagger": idx } as CSSProperties}
                className="episode-cascade-in apple-card p-4 rounded-3xl border border-black/5 hover:shadow-md transition-all flex flex-col md:flex-row md:items-center justify-between gap-3 relative overflow-hidden"
              >
                <div
                  className="absolute top-0 bottom-0 left-0 w-1.5"
                  style={{ backgroundColor: sub.color }}
                />

                <Link
                  href={`/subjects/${sub.id}`}
                  className="flex items-center gap-3 min-w-0 flex-1 pl-2"
                >
                  <span className="text-2xl p-2 rounded-2xl bg-white shadow-2xs border border-black/5 shrink-0">
                    {sub.emoji}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm sm:text-base font-bold text-[#1C1C1E] tracking-tight truncate">
                        {sub.name}
                      </h3>
                      {sub.currentAverage > 0 && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#F2F2F7] text-[#1C1C1E]"
                        >
                          <Award className="w-3 h-3" />
                          <span>{formatGrade(sub.currentAverage)}</span>
                        </span>
                      )}
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F2F2F7] text-[#48484A]">
                        {sub.semesterLabel || "Semestre Actual"} · {sub.credits ?? 3} cr.
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-full max-w-[220px] rounded-full bg-black/10 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${sub.masteryPct ?? 0}%`,
                            backgroundColor: sub.color,
                          }}
                        />
                      </div>
                      <span className="text-[11px] font-semibold text-[#3A3A3C]">
                        {sub.masteryPct ?? 0}% del temario
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#48484A]">
                      <span>
                        {sub._count.notes} {sub._count.notes === 1 ? "apunte" : "apuntes"}
                      </span>
                      <span>
                        {sub.pendingTasks ?? 0}{" "}
                        {(sub.pendingTasks ?? 0) === 1 ? "entrega pendiente" : "entregas pendientes"}
                      </span>
                      {sub.teacherName && (
                        <span className="inline-flex items-center gap-1 truncate">
                          <User className="w-3 h-3 shrink-0" />
                          <span className="truncate">{sub.teacherName}</span>
                        </span>
                      )}
                      {sub.defaultRoom && (
                        <span className="inline-flex items-center gap-1 truncate">
                          <MapPin className="w-3 h-3 shrink-0" />
                          <span className="truncate">{sub.defaultRoom}</span>
                        </span>
                      )}
                      {sub.hardCount > 0 && (
                        <span className="font-semibold text-red-600">🔴 {sub.hardCount}</span>
                      )}
                      {sub.readyCount > 0 && (
                        <span className="font-semibold text-emerald-600">🟢 {sub.readyCount}</span>
                      )}
                    </div>
                  </div>
                </Link>

                <div className="flex flex-wrap items-center gap-1.5 md:justify-end pl-2 md:pl-0">
                  <Link
                    href={`/subjects/${sub.id}`}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#007AFF]/10 text-[#0055B8] text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#007AFF]/15 transition-colors"
                  >
                    <span>Abrir</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => openMetaModal(sub)}
                    className="min-h-[40px] inline-flex items-center gap-1 text-[11px] font-semibold text-[#48484A] hover:text-[#1C1C1E] px-2.5 rounded-xl hover:bg-black/5 transition-colors"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>Semestre y créditos</span>
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleToggleArchive(sub)}
                    className="min-h-[40px] inline-flex items-center gap-1 text-[11px] font-semibold text-[#48484A] hover:text-[#1C1C1E] px-2.5 rounded-xl hover:bg-black/5 transition-colors disabled:opacity-50"
                  >
                    <Archive className="w-3 h-3" />
                    <span>{sub.isArchived ? "Restaurar" : "Archivar"}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal / Bottom Sheet: Editar Semestre y Créditos */}
      {editingMetaSubject && (
        <div
          onClick={() => setEditingMetaSubject(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl p-6 space-y-4 animate-in slide-in-from-bottom-8 sm:zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between border-b border-black/5 pb-3">
              <h3 className="text-base font-bold text-[#1C1C1E] truncate">
                {editingMetaSubject.emoji} {editingMetaSubject.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingMetaSubject(null)}
                className="text-xs font-semibold text-[#8E8E93] hover:text-[#1C1C1E]"
              >
                Cerrar
              </button>
            </div>

            <form onSubmit={handleSaveCareerMeta} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                  Semestre
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. 2026-1, Semestre Actual..."
                  value={metaSemester}
                  onChange={(e) => setMetaSemester(e.target.value)}
                  className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7] text-[#1C1C1E]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                    Créditos
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="20"
                    value={metaCredits}
                    onChange={(e) => setMetaCredits(e.target.value)}
                    className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7] text-[#1C1C1E]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                    Meta de nota (0–5)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="5"
                    value={metaTargetGrade}
                    onChange={(e) => setMetaTargetGrade(e.target.value)}
                    className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7] text-[#1C1C1E]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs font-semibold text-[#1C1C1E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={metaArchived}
                  onChange={(e) => setMetaArchived(e.target.checked)}
                  className="rounded border-black/20"
                />
                <span>Archivar esta materia (semestre terminado)</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingMetaSubject(null)}
                  className="px-4 py-2.5 rounded-xl text-xs font-medium text-[#8E8E93] hover:bg-black/5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#007AFF] text-white hover:bg-blue-600 transition-all shadow-xs disabled:opacity-50"
                >
                  Guardar cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal / Bottom Sheet: Crear Materia */}
      {isCreating && (
        <div
          onClick={() => setIsCreating(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl p-6 space-y-4 animate-in slide-in-from-bottom-8 sm:zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between border-b border-black/5 pb-3">
              <h3 className="text-base font-bold text-[#1C1C1E]">
                Nuevo Cuaderno de Materia
              </h3>
              <button
                type="button"
                onClick={() => setIsCreating(false)}
                className="text-xs font-semibold text-[#8E8E93] hover:text-[#1C1C1E]"
              >
                Cerrar
              </button>
            </div>

            <form onSubmit={handleCreateSubject} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-[#8E8E93] block mb-1.5">
                  Emoji de la Materia
                </label>
                <div className="flex flex-wrap gap-2">
                  {emojiList.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setEmoji(item)}
                      className={`w-9 h-9 rounded-xl text-lg flex items-center justify-center border transition-all ${
                        emoji === item
                          ? "border-[#007AFF] bg-[#007AFF]/10 scale-105"
                          : "border-black/5 hover:bg-black/5"
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[#8E8E93] block mb-1.5">
                  Color de Acento
                </label>
                <div className="flex items-center gap-2">
                  {APPLE_COLORS.map((item) => (
                    <button
                      key={item.hex}
                      type="button"
                      onClick={() => setColor(item.hex)}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        color === item.hex ? "border-black scale-110 shadow-xs" : "border-transparent"
                      }`}
                      style={{ backgroundColor: item.hex }}
                      title={item.name}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                  Nombre de la Materia
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Ej. Cálculo Diferencial, Derecho Romano, Finanzas..."
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7] text-[#1C1C1E] focus:outline-hidden focus:border-[#007AFF]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                    Profesor (Opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Dr. Restrepo"
                    value={teacherName}
                    onChange={(e) => setTeacherName(e.target.value)}
                    className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7] text-[#1C1C1E] focus:outline-hidden focus:border-[#007AFF]"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                    Salón habitual
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Bloque B - 204"
                    value={defaultRoom}
                    onChange={(e) => setDefaultRoom(e.target.value)}
                    className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7] text-[#1C1C1E] focus:outline-hidden focus:border-[#007AFF]"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[#8E8E93] block mb-1">
                  Nota mínima para pasar (Por defecto 3.0)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="10"
                  value={passingGrade}
                  onChange={(e) => setPassingGrade(e.target.value)}
                  className="w-full text-xs sm:text-sm px-3 py-2.5 rounded-xl border border-black/10 bg-[#F2F2F7] text-[#1C1C1E] focus:outline-hidden focus:border-[#007AFF]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-medium text-[#8E8E93] hover:bg-black/5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isPending || !name.trim()}
                  className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#007AFF] text-white hover:bg-blue-600 transition-all shadow-xs disabled:opacity-50 active:scale-95"
                >
                  Crear Cuaderno
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
