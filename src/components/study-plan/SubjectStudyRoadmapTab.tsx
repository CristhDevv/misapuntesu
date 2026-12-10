"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Map as MapIcon,
  Plus,
  Clock,
  ExternalLink,
  CheckCircle2,
  Trash2,
  Briefcase,
  FileText,
  AudioLines,
  Play,
  ChevronDown,
  Check,
  Sparkles,
} from "lucide-react";
import { ConceptPromptButton } from "./ConceptPromptButton";
import {
  formatClipSeconds,
  type SessionVideoClipViewItem,
} from "@/lib/session-clips";
import { SessionClipPlayerModal } from "../sessions/SessionClipPlayerModal";
import {
  deriveTopicMasteryFromConcepts,
  groupTopicsByUnit,
  LearningGoalViewItem,
  StudyTopicViewItem,
  toggleUnderstoodConceptId,
  TOPIC_MASTERY_META,
  TopicMasteryStatus,
} from "@/lib/study-plan";
import { formatDate } from "@/lib/utils";
import {
  deleteStudyTopicAction,
  generateTopicConceptsAction,
  setStudentTopicMasteryAction,
  toggleConceptUnderstoodAction,
  upsertStudyTopicAction,
} from "@/server/study-plan-actions";
import { LearningGoalsCard } from "./LearningGoalsCard";
import { OfflinePackDownloadButton } from "../offline/OfflinePackDownloadButton";

interface SubjectStudyRoadmapTabProps {
  subjectId: string;
  canManage: boolean;
  topics: StudyTopicViewItem[];
  stats: {
    total: number;
    mastered: number;
    inProgress: number;
    notStarted: number;
    percent: number;
  };
  goals: {
    suggested: LearningGoalViewItem[];
    active: LearningGoalViewItem[];
    completed: LearningGoalViewItem[];
  };
  tasksOptions: Array<{ id: string; title: string }>;
}

const MASTERY_OPTIONS: TopicMasteryStatus[] = ["NOT_STARTED", "IN_PROGRESS", "MASTERED"];

export function SubjectStudyRoadmapTab({
  subjectId,
  canManage,
  topics,
  stats,
  goals,
  tasksOptions,
}: SubjectStudyRoadmapTabProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [optimisticMastery, setOptimisticMastery] = useState<Record<string, TopicMasteryStatus>>({});
  const [optimisticUnderstood, setOptimisticUnderstood] = useState<Record<string, string[]>>({});
  const [expandedConcepts, setExpandedConcepts] = useState<Record<string, boolean>>({});
  const [generatingTopicId, setGeneratingTopicId] = useState<string | null>(null);
  const [activeClip, setActiveClip] = useState<SessionVideoClipViewItem | null>(null);

  const [isAdding, setIsAdding] = useState(false);
  const [unitLabel, setUnitLabel] = useState("Semana 1");
  const [title, setTitle] = useState("");
  const [learningOutcome, setLearningOutcome] = useState("");
  const [description, setDescription] = useState("");
  const [estimatedMinutes, setEstimatedMinutes] = useState("30");
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);

  const groupedUnits = groupTopicsByUnit(topics);

  const handleSetMastery = (topicId: string, nextStatus: TopicMasteryStatus) => {
    setOptimisticMastery((prev) => ({ ...prev, [topicId]: nextStatus }));
    startTransition(async () => {
      const res = await setStudentTopicMasteryAction(topicId, nextStatus);
      if (!res.success) {
        setOptimisticMastery((prev) => {
          const copy = { ...prev };
          delete copy[topicId];
          return copy;
        });
        return;
      }
      router.refresh();
    });
  };

  const handleCreateTopic = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    startTransition(async () => {
      const res = await upsertStudyTopicAction({
        subjectId,
        unitLabel: unitLabel.trim() || "General",
        orderIndex: topics.length,
        title: title.trim(),
        learningOutcome: learningOutcome.trim(),
        description: description.trim(),
        estimatedMinutes: estimatedMinutes ? Number(estimatedMinutes) : null,
        linkedTaskIds: selectedTaskIds,
      });
      if (res.success) {
        setTitle("");
        setLearningOutcome("");
        setDescription("");
        setSelectedTaskIds([]);
        setIsAdding(false);
        router.refresh();
      }
    });
  };

  const handleDeleteTopic = (topicId: string) => {
    startTransition(async () => {
      await deleteStudyTopicAction(topicId);
      router.refresh();
    });
  };

  const handleToggleRoadmapConcept = (topic: StudyTopicViewItem, conceptId: string) => {
    const concepts = topic.concepts ?? [];
    const currentIds = optimisticUnderstood[topic.id] ?? topic.understoodConceptIds ?? [];
    const nextIds = toggleUnderstoodConceptId(currentIds, conceptId);
    const nextUnderstood = nextIds.includes(conceptId);
    const nextMastery = deriveTopicMasteryFromConcepts(
      concepts,
      nextIds,
      optimisticMastery[topic.id] ?? topic.masteryStatus
    );

    setOptimisticUnderstood((prev) => ({ ...prev, [topic.id]: nextIds }));
    setOptimisticMastery((prev) => ({ ...prev, [topic.id]: nextMastery }));

    startTransition(async () => {
      const res = await toggleConceptUnderstoodAction(topic.id, conceptId, nextUnderstood);
      if (!res.success) {
        setOptimisticUnderstood((prev) => ({ ...prev, [topic.id]: currentIds }));
        return;
      }
      router.refresh();
    });
  };

  const handleGenerateConceptsForTopic = async (topicId: string) => {
    setGeneratingTopicId(topicId);
    try {
      await generateTopicConceptsAction(topicId);
      setExpandedConcepts((prev) => ({ ...prev, [topicId]: true }));
      router.refresh();
    } finally {
      setGeneratingTopicId(null);
    }
  };

  return (
    <div className="space-y-5" data-testid="subject-roadmap-tab">
      {/* Metas formativas de esta materia y sugerencias del agente */}
      <LearningGoalsCard
        goals={goals}
        scopedSubjectId={subjectId}
        title="Metas de aprendizaje de esta materia"
      />

      {/* Resumen de dominio del temario */}
      <div className="apple-card p-4 sm:p-5 rounded-3xl border border-black/5 bg-white space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center shrink-0">
              <MapIcon className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[#1C1C1E]">
                Temario organizado de la materia
              </h3>
              <p className="text-xs text-[#636366]">
                {stats.total > 0
                  ? `${stats.mastered} de ${stats.total} temas dominados (${stats.percent}%)`
                  : "Aquí aparecerán los temas organizados por semana o unidad que suba tu agente del campus."}
              </p>
            </div>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={() => setIsAdding((v) => !v)}
              className="min-h-[40px] px-3.5 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Agregar tema</span>
            </button>
          )}
        </div>

        {stats.total > 0 && (
          <div className="w-full h-2.5 rounded-full bg-[#F2F2F7] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#34C759] transition-all duration-300"
              style={{ width: `${stats.percent}%` }}
            />
          </div>
        )}

        {isAdding && canManage && (
          <form
            onSubmit={handleCreateTopic}
            className="p-4 rounded-2xl bg-[#F2F2F7] space-y-3 border border-black/5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={unitLabel}
                onChange={(e) => setUnitLabel(e.target.value)}
                placeholder="Unidad o Semana (ej. Semana 2)"
                className="min-h-[40px] px-3 rounded-xl bg-white text-xs font-medium text-[#1C1C1E] border border-black/5"
              />
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Título del tema"
                className="sm:col-span-2 min-h-[40px] px-3 rounded-xl bg-white text-xs font-medium text-[#1C1C1E] border border-black/5"
              />
            </div>

            <input
              type="text"
              value={learningOutcome}
              onChange={(e) => setLearningOutcome(e.target.value)}
              placeholder="Qué quiere el profesor que sepas hacer (resultado esperado)"
              className="w-full min-h-[40px] px-3 rounded-xl bg-white text-xs text-[#1C1C1E] border border-black/5"
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Detalles, subtemas o lecturas del campus..."
                className="sm:col-span-2 p-3 rounded-xl bg-white text-xs text-[#1C1C1E] border border-black/5 resize-none"
              />
              <div>
                <label className="text-[10px] font-semibold text-[#636366] block mb-1">
                  Minutos estimados
                </label>
                <input
                  type="number"
                  min={5}
                  value={estimatedMinutes}
                  onChange={(e) => setEstimatedMinutes(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-white text-xs text-[#1C1C1E] border border-black/5"
                />
              </div>
            </div>

            {tasksOptions.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-[#636366] block">
                  Sirve para desarrollar estas entregas (opcional):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {tasksOptions.map((t) => {
                    const active = selectedTaskIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() =>
                          setSelectedTaskIds((prev) =>
                            active ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                          )
                        }
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                          active
                            ? "bg-[#007AFF] text-white border-[#007AFF]"
                            : "bg-white text-[#1C1C1E] border-black/10"
                        }`}
                      >
                        {t.title}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAdding(false)}
                className="min-h-[38px] px-3 rounded-xl text-xs font-semibold text-[#636366]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isPending || !title.trim()}
                className="min-h-[38px] px-4 rounded-xl bg-[#007AFF] text-white text-xs font-semibold"
              >
                Guardar tema
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Unidades y temas */}
      {groupedUnits.length === 0 ? (
        <div className="apple-card p-6 rounded-3xl border border-black/5 bg-white text-center text-xs text-[#8E8E93]">
          No hay temas cargados todavía. Cuando tu agente revise el campus o agregues uno arriba, verás aquí tu ruta ordenada por semanas.
        </div>
      ) : (
        <div className="space-y-4">
          {groupedUnits.map((unit) => (
            <div key={unit.unitLabel} className="space-y-2.5">
              <div className="px-1 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93]">
                    {unit.unitLabel}
                  </span>
                  <span className="text-[11px] font-semibold text-[#636366]">
                    {
                      unit.items.filter(
                        (i) => (optimisticMastery[i.id] ?? i.masteryStatus) === "MASTERED"
                      ).length
                    }
                    /{unit.items.length} listos
                  </span>
                </div>
                <OfflinePackDownloadButton
                  subjectId={subjectId}
                  unitLabel={unit.unitLabel}
                  compact
                />
              </div>

              <div className="space-y-2.5">
                {unit.items.map((topic) => {
                  const status = optimisticMastery[topic.id] ?? topic.masteryStatus;
                  return (
                    <div
                      key={topic.id}
                      data-testid={`study-topic-${topic.id}`}
                      className="apple-card p-4 rounded-3xl border border-black/5 bg-white space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm sm:text-base font-bold text-[#1C1C1E]">
                              {topic.title}
                            </h4>
                            {topic.estimatedMinutes && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F2F2F7] text-[11px] font-semibold text-[#636366]">
                                <Clock className="w-3 h-3" />
                                ~{topic.estimatedMinutes} min
                              </span>
                            )}
                          </div>

                          {topic.learningOutcome && (
                            <p className="text-xs text-[#007AFF] font-medium">
                              Objetivo del profe: {topic.learningOutcome}
                            </p>
                          )}

                          {topic.description && (
                            <p className="text-xs text-[#3A3A3C] leading-relaxed whitespace-pre-wrap">
                              {topic.description}
                            </p>
                          )}
                        </div>

                        {canManage && (
                          <button
                            type="button"
                            onClick={() => handleDeleteTopic(topic.id)}
                            title="Eliminar tema"
                            className="p-2 rounded-xl text-[#8E8E93] hover:text-[#FF3B30] shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {/* Selector de dominio personal */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {MASTERY_OPTIONS.map((opt) => {
                          const meta = TOPIC_MASTERY_META[opt];
                          const selected = status === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              disabled={isPending}
                              data-testid={`topic-mastery-${topic.id}-${opt}`}
                              onClick={() => handleSetMastery(topic.id, opt)}
                              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 transition-all ${
                                selected
                                  ? `${meta.badgeCls} ring-1 ring-black/10`
                                  : "bg-white text-[#636366] border-black/10 hover:bg-[#F2F2F7]"
                              }`}
                            >
                              <span className={`w-2 h-2 rounded-full ${meta.dotCls}`} />
                              <span>{meta.label}</span>
                            </button>
                          );
                        })}

                        {topic.concepts && topic.concepts.length > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedConcepts((prev) => ({
                                ...prev,
                                [topic.id]: !prev[topic.id],
                              }))
                            }
                            className="min-h-[38px] px-3 rounded-xl bg-[#007AFF]/10 text-[#007AFF] text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <span>
                              Conceptos (
                              {
                                topic.concepts.filter((c) =>
                                  (optimisticUnderstood[topic.id] ?? topic.understoodConceptIds ?? []).includes(c.id)
                                ).length
                              }
                              /{topic.concepts.length})
                            </span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 transition-transform ${
                                expandedConcepts[topic.id] ? "rotate-180" : ""
                              }`}
                            />
                          </button>
                        ) : canManage ? (
                          <button
                            type="button"
                            disabled={generatingTopicId === topic.id}
                            onClick={() => handleGenerateConceptsForTopic(topic.id)}
                            className="min-h-[38px] px-3 rounded-xl bg-[#AF52DE]/12 text-[#8944AB] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#AF52DE]/20"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>
                              {generatingTopicId === topic.id
                                ? "Aterrizando..."
                                : "Aterrizar conceptos"}
                            </span>
                          </button>
                        ) : null}
                      </div>

                      {(!topic.concepts || topic.concepts.length === 0) && (
                        <ConceptPromptButton
                          conceptTitle={topic.title}
                          taskContext={topic.learningOutcome || undefined}
                        />
                      )}

                      {/* Conceptos puntuales aterrizados del tema */}
                      {topic.concepts && topic.concepts.length > 0 && expandedConcepts[topic.id] && (
                        <div className="space-y-2 p-3 rounded-2xl bg-[#F2F2F7]/80">
                          {topic.concepts.map((concept) => {
                            const understoodList =
                              optimisticUnderstood[topic.id] ?? topic.understoodConceptIds ?? [];
                            const understood = understoodList.includes(concept.id);
                            return (
                              <div
                                key={concept.id}
                                className={`p-3 rounded-2xl border space-y-1.5 ${
                                  understood
                                    ? "bg-emerald-50/75 border-emerald-200"
                                    : "bg-white border-black/5"
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <p className="text-xs sm:text-sm font-bold text-[#1C1C1E]">
                                    {concept.title}
                                  </p>
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() => handleToggleRoadmapConcept(topic, concept.id)}
                                    className={`shrink-0 min-h-[32px] px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 border ${
                                      understood
                                        ? "bg-emerald-600 text-white border-emerald-600"
                                        : "bg-[#F2F2F7] text-[#1C1C1E] border-black/10"
                                    }`}
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>{understood ? "Entendido" : "Lo entiendo"}</span>
                                  </button>
                                </div>
                                <ConceptPromptButton
                                  conceptTitle={concept.title}
                                  topicTitle={topic.title}
                                  taskContext={concept.howUsedInTask || topic.learningOutcome || undefined}
                                  customPrompt={concept.studyPrompt}
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Tareas que requieren este tema */}
                      {topic.linkedTasks.length > 0 && (
                        <div className="p-3 rounded-2xl bg-[#F2F2F7]/75 space-y-1.5">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#636366] flex items-center gap-1.5">
                            <Briefcase className="w-3.5 h-3.5 text-[#007AFF]" />
                            <span>Necesario para estas actividades:</span>
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {topic.linkedTasks.map((lt) => (
                              <span
                                key={lt.taskId}
                                suppressHydrationWarning
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border ${
                                  lt.isCompleted
                                    ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                    : "bg-white border-black/10 text-[#1C1C1E]"
                                }`}
                              >
                                {lt.isCompleted && <CheckCircle2 className="w-3 h-3" />}
                                <span>{lt.title}</span>
                                <span className="text-[#8E8E93]">· {formatDate(lt.dueDate)}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Recursos del campus + clips del profe + enlaces a apunte/sesión */}
                      {((topic.videoClips && topic.videoClips.length > 0) ||
                        topic.resources.length > 0 ||
                        topic.linkedNoteId ||
                        topic.linkedSessionId) && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {topic.videoClips?.map((clip) => (
                            <button
                              key={clip.id}
                              type="button"
                              data-testid="roadmap-topic-clip-btn"
                              onClick={() => setActiveClip(clip)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#AF52DE] text-white text-xs font-semibold hover:bg-[#9B3CD0] transition-colors"
                            >
                              <Play className="w-3.5 h-3.5 fill-white" />
                              <span>
                                Clip del profe · {formatClipSeconds(clip.durationSeconds)}
                              </span>
                            </button>
                          ))}
                          {topic.linkedNoteId && (
                            <Link
                              href={`/subjects/${subjectId}/notes/${topic.linkedNoteId}`}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#007AFF]/10 text-[#007AFF] text-xs font-semibold"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Apunte: {topic.linkedNoteTitle || "Abrir"}</span>
                            </Link>
                          )}
                          {topic.linkedSessionId && (
                            <Link
                              href={`/sessions/${topic.linkedSessionId}`}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#AF52DE]/10 text-[#8944AB] text-xs font-semibold"
                            >
                              <AudioLines className="w-3.5 h-3.5" />
                              <span>Clase: {topic.linkedSessionTitle || "Ver"}</span>
                            </Link>
                          )}
                          {topic.resources.map((res) => (
                            <a
                              key={res.id}
                              href={res.url}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F2F2F7] text-[#1C1C1E] text-xs font-semibold hover:bg-[#E5E5EA]"
                            >
                              <ExternalLink className="w-3.5 h-3.5 text-[#007AFF]" />
                              <span>{res.title}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <SessionClipPlayerModal
        clip={activeClip}
        isOpen={Boolean(activeClip)}
        onClose={() => setActiveClip(null)}
        canDelete={canManage}
        showSessionLink={true}
      />
    </div>
  );
}
