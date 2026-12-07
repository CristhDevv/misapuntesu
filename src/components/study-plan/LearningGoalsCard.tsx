"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Target,
  Sparkles,
  Check,
  X,
  Plus,
  CheckCircle2,
  Circle,
  SlidersHorizontal,
  Trash2,
  Calendar,
} from "lucide-react";
import type { LearningGoalMetricType, LearningGoalViewItem } from "@/lib/study-plan";
import { GOAL_METRIC_LABELS } from "@/lib/study-plan";
import { formatDate, toCalendarDateIso } from "@/lib/utils";
import {
  acceptSuggestedGoalAction,
  createLearningGoalAction,
  deleteLearningGoalAction,
  dismissSuggestedGoalAction,
  toggleLearningGoalCriterionAction,
  updateLearningGoalProgressAction,
} from "@/server/study-plan-actions";

interface LearningGoalsCardProps {
  goals: {
    suggested: LearningGoalViewItem[];
    active: LearningGoalViewItem[];
    completed: LearningGoalViewItem[];
  };
  subjects?: Array<{ id: string; name: string; emoji: string }>;
  scopedSubjectId?: string;
  title?: string;
}

export function LearningGoalsCard({
  goals,
  subjects = [],
  scopedSubjectId,
  title = "Mis metas formativas",
}: LearningGoalsCardProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [isCreating, setIsCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newSubjectId, setNewSubjectId] = useState(scopedSubjectId || "");
  const [newMetricType, setNewMetricType] = useState<LearningGoalMetricType>("MANUAL");
  const [newTarget, setNewTarget] = useState("3");
  const [newUnit, setNewUnit] = useState("criterios");
  const [newCriteriaText, setNewCriteriaText] = useState("");
  const [newDueDate, setNewDueDate] = useState("");

  const [adjustingGoalId, setAdjustingGoalId] = useState<string | null>(null);
  const [adjTitle, setAdjTitle] = useState("");
  const [adjTarget, setAdjTarget] = useState("");
  const [adjUnit, setAdjUnit] = useState("");
  const [adjDueDate, setAdjDueDate] = useState("");

  const [showCompleted, setShowCompleted] = useState(false);

  const openAdjust = (goal: LearningGoalViewItem) => {
    setAdjustingGoalId(goal.id);
    setAdjTitle(goal.title);
    setAdjTarget(String(goal.targetValue));
    setAdjUnit(goal.unit);
    setAdjDueDate(goal.dueDate ? toCalendarDateIso(goal.dueDate) : "");
  };

  const handleAccept = (goalId: string, withAdjustments = false) => {
    startTransition(async () => {
      await acceptSuggestedGoalAction(
        goalId,
        withAdjustments
          ? {
              title: adjTitle,
              targetValue: Number(adjTarget) || undefined,
              unit: adjUnit,
              dueDate: adjDueDate || null,
            }
          : undefined
      );
      setAdjustingGoalId(null);
      router.refresh();
    });
  };

  const handleDismiss = (goalId: string) => {
    startTransition(async () => {
      await dismissSuggestedGoalAction(goalId);
      router.refresh();
    });
  };

  const handleToggleCriterion = (goalId: string, criterionId: string) => {
    startTransition(async () => {
      await toggleLearningGoalCriterionAction(goalId, criterionId);
      router.refresh();
    });
  };

  const handleStepProgress = (goal: LearningGoalViewItem, delta: number) => {
    startTransition(async () => {
      const next = Math.max(0, goal.currentValue + delta);
      await updateLearningGoalProgressAction(goal.id, next);
      router.refresh();
    });
  };

  const handleDelete = (goalId: string) => {
    startTransition(async () => {
      await deleteLearningGoalAction(goalId);
      router.refresh();
    });
  };

  const handleCreateGoal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const criteria = newCriteriaText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    startTransition(async () => {
      const res = await createLearningGoalAction({
        subjectId: scopedSubjectId || newSubjectId || null,
        title: newTitle.trim(),
        description: newDesc.trim(),
        metricType: newMetricType,
        targetValue: Number(newTarget) || (criteria.length > 0 ? criteria.length : 1),
        unit: newUnit.trim() || "logros",
        criteria,
        dueDate: newDueDate || null,
      });
      if (res.success) {
        setNewTitle("");
        setNewDesc("");
        setNewCriteriaText("");
        setNewDueDate("");
        setIsCreating(false);
        router.refresh();
      }
    });
  };

  return (
    <section
      className="apple-card p-4 sm:p-5 rounded-3xl border border-black/5 bg-white space-y-4"
      data-testid="learning-goals-section"
    >
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-2xl bg-[#5856D6]/10 text-[#5856D6] flex items-center justify-center shrink-0">
            <Target className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#1C1C1E] truncate">
              {title}
            </h2>
            <p className="text-[11px] text-[#636366]">
              Metas medibles y sugerencias propuestas por tu agente del campus
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsCreating((v) => !v)}
          data-testid="new-goal-toggle-btn"
          className="min-h-[40px] px-3.5 rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-[#1C1C1E] inline-flex items-center gap-1.5 transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-[#007AFF]" />
          <span>Nueva meta</span>
        </button>
      </div>

      {/* Formulario crear meta manual */}
      {isCreating && (
        <form
          onSubmit={handleCreateGoal}
          className="p-3.5 sm:p-4 rounded-2xl bg-[#F2F2F7] space-y-3"
        >
          <input
            type="text"
            required
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Ej. Dominar 3 temas de la Semana 2 antes del viernes"
            className="w-full min-h-[42px] px-3.5 rounded-xl bg-white text-xs sm:text-sm text-[#1C1C1E] outline-none border border-black/5"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {!scopedSubjectId && subjects.length > 0 && (
              <select
                value={newSubjectId}
                onChange={(e) => setNewSubjectId(e.target.value)}
                className="min-h-[40px] px-3 rounded-xl bg-white text-xs font-medium text-[#1C1C1E] border border-black/5"
              >
                <option value="">Todas las materias (general)</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.emoji} {s.name}
                  </option>
                ))}
              </select>
            )}

            <select
              value={newMetricType}
              onChange={(e) => setNewMetricType(e.target.value as LearningGoalMetricType)}
              className="min-h-[40px] px-3 rounded-xl bg-white text-xs font-medium text-[#1C1C1E] border border-black/5"
            >
              {(Object.entries(GOAL_METRIC_LABELS) as Array<[LearningGoalMetricType, string]>).map(
                ([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                )
              )}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[10px] font-semibold text-[#636366] block mb-1">
                Meta numérica
              </label>
              <input
                type="number"
                min={1}
                value={newTarget}
                onChange={(e) => setNewTarget(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl bg-white text-xs text-[#1C1C1E] border border-black/5"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-[#636366] block mb-1">
                Unidad
              </label>
              <input
                type="text"
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value)}
                placeholder="temas, ejercicios..."
                className="w-full min-h-[40px] px-3 rounded-xl bg-white text-xs text-[#1C1C1E] border border-black/5"
              />
            </div>
            <div>
              <label className="text-[10px] font-semibold text-[#636366] block mb-1">
                Fecha límite
              </label>
              <input
                type="date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                className="w-full min-h-[40px] px-2.5 rounded-xl bg-white text-xs text-[#1C1C1E] border border-black/5"
              />
            </div>
          </div>

          <textarea
            rows={2}
            value={newCriteriaText}
            onChange={(e) => setNewCriteriaText(e.target.value)}
            placeholder="Criterios opcionales (uno por línea): Ej. Resolver 3 ejercicios sin mirar notas"
            className="w-full p-3 rounded-xl bg-white text-xs text-[#1C1C1E] outline-none border border-black/5 resize-none"
          />

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsCreating(false)}
              className="min-h-[38px] px-3 rounded-xl text-xs font-semibold text-[#636366]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending || !newTitle.trim()}
              className="min-h-[38px] px-4 rounded-xl bg-[#007AFF] text-white text-xs font-semibold disabled:opacity-50"
            >
              Guardar meta
            </button>
          </div>
        </form>
      )}

      {/* 1. Sugerencias pendientes del agente del campus */}
      {goals.suggested.length > 0 && (
        <div className="space-y-2.5" data-testid="agent-goal-suggestions">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#5856D6]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Sugerencias de tu agente ({goals.suggested.length})</span>
          </div>

          {goals.suggested.map((goal) => {
            const isAdj = adjustingGoalId === goal.id;
            return (
              <div
                key={goal.id}
                data-testid={`suggested-goal-${goal.id}`}
                className="p-3.5 sm:p-4 rounded-2xl bg-[#5856D6]/[0.06] border border-[#5856D6]/20 space-y-2.5"
              >
                {!isAdj ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#5856D6]/15 text-[#5856D6]">
                        <Sparkles className="w-3 h-3" />
                        Propuesta del agente
                      </span>
                      {goal.subjectName && (
                        <span className="text-[11px] font-semibold text-[#636366]">
                          {goal.subjectEmoji} {goal.subjectName}
                        </span>
                      )}
                    </div>

                    <p className="text-sm font-bold text-[#1C1C1E]">{goal.title}</p>
                    {goal.description && (
                      <p className="text-xs text-[#3A3A3C] leading-relaxed">
                        {goal.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#636366]">
                      <span className="px-2.5 py-1 rounded-xl bg-white border border-black/5 text-[#1C1C1E]">
                        Meta: {goal.targetValue} {goal.unit}
                      </span>
                      {goal.dueDate && (
                        <span
                          suppressHydrationWarning
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white border border-black/5"
                        >
                          <Calendar className="w-3 h-3 text-[#007AFF]" />
                          {formatDate(goal.dueDate)}
                        </span>
                      )}
                    </div>

                    {goal.criteria.length > 0 && (
                      <ul className="space-y-1 text-xs text-[#3A3A3C] pl-1">
                        {goal.criteria.map((c) => (
                          <li key={c.id} className="flex items-start gap-1.5">
                            <span className="text-[#5856D6] font-bold">•</span>
                            <span>{c.label}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleAccept(goal.id, false)}
                        data-testid={`accept-goal-btn-${goal.id}`}
                        className="min-h-[40px] px-4 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Aceptar meta</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openAdjust(goal)}
                        className="min-h-[40px] px-3.5 rounded-2xl bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E] inline-flex items-center gap-1.5"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Ajustar</span>
                      </button>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleDismiss(goal.id)}
                        className="min-h-[40px] px-3 rounded-2xl text-xs font-semibold text-[#636366] hover:text-[#FF3B30] inline-flex items-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Descartar</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={adjTitle}
                      onChange={(e) => setAdjTitle(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl bg-white text-xs font-semibold text-[#1C1C1E] border border-black/10"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="number"
                        min={1}
                        value={adjTarget}
                        onChange={(e) => setAdjTarget(e.target.value)}
                        className="min-h-[38px] px-2.5 rounded-xl bg-white text-xs border border-black/10"
                      />
                      <input
                        type="text"
                        value={adjUnit}
                        onChange={(e) => setAdjUnit(e.target.value)}
                        className="min-h-[38px] px-2.5 rounded-xl bg-white text-xs border border-black/10"
                      />
                      <input
                        type="date"
                        value={adjDueDate}
                        onChange={(e) => setAdjDueDate(e.target.value)}
                        className="min-h-[38px] px-2 rounded-xl bg-white text-xs border border-black/10"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleAccept(goal.id, true)}
                        className="min-h-[38px] px-4 rounded-xl bg-[#007AFF] text-white text-xs font-semibold"
                      >
                        Guardar y aceptar
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdjustingGoalId(null)}
                        className="min-h-[38px] px-3 rounded-xl text-xs font-semibold text-[#636366]"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 2. Metas formativas activas */}
      {goals.active.length === 0 && goals.suggested.length === 0 ? (
        <div className="p-4 rounded-2xl bg-[#F2F2F7]/70 text-center text-xs text-[#636366]">
          Aún no tienes metas formativas activas. Crea una o deja que tu agente del campus te proponga metas semanales medibles.
        </div>
      ) : (
        goals.active.length > 0 && (
          <div className="space-y-2.5" data-testid="active-goals-list">
            {goals.active.map((goal) => (
              <div
                key={goal.id}
                data-testid={`active-goal-${goal.id}`}
                className="p-3.5 sm:p-4 rounded-2xl bg-[#F2F2F7]/65 border border-black/5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#636366]">
                      {goal.subjectName && (
                        <span>
                          {goal.subjectEmoji} {goal.subjectName}
                        </span>
                      )}
                      {goal.metricType !== "MANUAL" && (
                        <span className="px-2 py-0.5 rounded-full bg-[#007AFF]/10 text-[#007AFF] text-[10px] font-bold">
                          Medición automática
                        </span>
                      )}
                      {goal.dueDate && (
                        <span suppressHydrationWarning>· {formatDate(goal.dueDate)}</span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-[#1C1C1E]">{goal.title}</h3>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs font-bold text-[#007AFF]">
                      {goal.currentValue}/{goal.targetValue} {goal.unit}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDelete(goal.id)}
                      title="Eliminar meta"
                      className="p-1.5 rounded-lg text-[#8E8E93] hover:text-[#FF3B30]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Barra de progreso */}
                <div className="w-full h-2 rounded-full bg-black/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#34C759] transition-all duration-300"
                    style={{ width: `${goal.progressPercent}%` }}
                  />
                </div>

                {/* Criterios verificables o controles manuales */}
                {goal.criteria.length > 0 ? (
                  <div className="space-y-1.5 pt-1">
                    {goal.criteria.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        disabled={isPending}
                        onClick={() => handleToggleCriterion(goal.id, c.id)}
                        className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl bg-white border border-black/5 flex items-center gap-2 text-left text-xs hover:bg-black/[0.02]"
                      >
                        {c.done ? (
                          <CheckCircle2 className="w-4 h-4 text-[#34C759] shrink-0" />
                        ) : (
                          <Circle className="w-4 h-4 text-[#8E8E93] shrink-0" />
                        )}
                        <span className={c.done ? "line-through text-[#8E8E93]" : "text-[#1C1C1E]"}>
                          {c.label}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  goal.metricType === "MANUAL" && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={isPending || goal.currentValue <= 0}
                        onClick={() => handleStepProgress(goal, -1)}
                        className="min-h-[36px] px-3 rounded-xl bg-white border border-black/10 text-xs font-bold text-[#1C1C1E] disabled:opacity-40"
                      >
                        -1
                      </button>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleStepProgress(goal, 1)}
                        className="min-h-[36px] px-3.5 rounded-xl bg-[#007AFF]/10 text-xs font-bold text-[#007AFF]"
                      >
                        +1 {goal.unit}
                      </button>
                    </div>
                  )
                )}
              </div>
            ))}
          </div>
        )
      )}

      {/* 3. Metas cumplidas */}
      {goals.completed.length > 0 && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowCompleted((v) => !v)}
            className="text-xs font-semibold text-[#34C759] hover:underline"
          >
            {showCompleted
              ? "Ocultar metas cumplidas"
              : `Ver ${goals.completed.length} ${
                  goals.completed.length === 1 ? "meta cumplida" : "metas cumplidas"
                }`}
          </button>

          {showCompleted && (
            <div className="mt-2 space-y-1.5">
              {goals.completed.map((g) => (
                <div
                  key={g.id}
                  className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-semibold text-emerald-900 flex items-center gap-1.5 truncate">
                    <CheckCircle2 className="w-4 h-4 text-[#34C759] shrink-0" />
                    <span className="truncate">{g.title}</span>
                  </span>
                  <span className="text-[11px] font-bold text-emerald-700 shrink-0">
                    100%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
