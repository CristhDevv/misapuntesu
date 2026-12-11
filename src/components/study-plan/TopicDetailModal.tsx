"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AudioLines,
  BookOpen,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  FileText,
  Flame,
  GitBranch,
  Play,
  X,
} from "lucide-react";
import {
  formatClipSeconds,
  type SessionVideoClipViewItem,
} from "@/lib/session-clips";
import {
  TOPIC_MASTERY_META,
  type StudyTopicViewItem,
  type TopicMasteryStatus,
} from "@/lib/study-plan";
import { formatDate } from "@/lib/utils";
import { reinforceTopicInDailyDoseAction } from "@/server/career-actions";

interface TopicDetailModalProps {
  topic: StudyTopicViewItem | null;
  masteryStatus: TopicMasteryStatus;
  understoodConceptIds: string[];
  parentTopicTitle?: string | null;
  isPending: boolean;
  onClose: () => void;
  onSetMastery: (topicId: string, nextStatus: TopicMasteryStatus) => void;
  onToggleConcept: (topic: StudyTopicViewItem, conceptId: string) => void;
  onOpenClip: (clip: SessionVideoClipViewItem) => void;
}

const MASTERY_BUTTONS: Array<{
  status: TopicMasteryStatus;
  label: string;
  activeCls: string;
  dotCls: string;
}> = [
  {
    status: "NOT_STARTED",
    label: "Por empezar",
    activeCls: "bg-[#1C1C1E] text-white border-[#1C1C1E]",
    dotCls: "bg-[#8E8E93]",
  },
  {
    status: "IN_PROGRESS",
    label: "En estudio",
    activeCls: "bg-amber-500 text-white border-amber-500 shadow-xs",
    dotCls: "bg-amber-400",
  },
  {
    status: "MASTERED",
    label: "Dominado",
    activeCls: "bg-emerald-600 text-white border-emerald-600 shadow-xs",
    dotCls: "bg-emerald-500",
  },
];

export function TopicDetailModal({
  topic,
  masteryStatus,
  understoodConceptIds,
  parentTopicTitle,
  isPending,
  onClose,
  onSetMastery,
  onToggleConcept,
  onOpenClip,
}: TopicDetailModalProps) {
  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});
  const [reinforceStatus, setReinforceStatus] = useState<"idle" | "saving" | "done" | "error">("idle");

  useEffect(() => {
    setExpandedDetails({});
    setReinforceStatus("idle");
  }, [topic?.id]);

  useEffect(() => {
    if (!topic) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [topic, onClose]);

  if (!topic) return null;

  const concepts = topic.concepts ?? [];
  const understoodCount = concepts.filter((c) => understoodConceptIds.includes(c.id)).length;
  const meta = TOPIC_MASTERY_META[masteryStatus];

  const handleReinforce = async () => {
    if (reinforceStatus === "saving" || reinforceStatus === "done") return;
    setReinforceStatus("saving");
    try {
      const res = await reinforceTopicInDailyDoseAction({
        subjectId: topic.subjectId,
        topicId: topic.id,
        title: topic.title,
        plainExplanation: topic.learningOutcome || topic.description,
      });
      setReinforceStatus(res.success ? "done" : "error");
    } catch {
      setReinforceStatus("error");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      data-testid="topic-tree-detail-modal"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl p-5 sm:p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera del tema */}
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#007AFF]/10 text-[#007AFF] text-[11px] font-bold uppercase tracking-wider">
                {topic.unitLabel}
              </span>
              {topic.estimatedMinutes && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#636366]">
                  <Clock className="w-3.5 h-3.5" />
                  <span>~{topic.estimatedMinutes} min</span>
                </span>
              )}
              <span
                data-testid="modal-current-status-badge"
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${meta.badgeCls}`}
              >
                <span className={`w-2 h-2 rounded-full ${meta.dotCls}`} />
                <span>{meta.label}</span>
              </span>
            </div>

            <h3 className="text-lg sm:text-xl font-bold text-[#1C1C1E] leading-snug">
              {topic.title}
            </h3>

            {parentTopicTitle && (
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5856D6] bg-[#5856D6]/10 px-2.5 py-1 rounded-xl">
                <GitBranch className="w-3.5 h-3.5 shrink-0" />
                <span>Viene de: {parentTopicTitle}</span>
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle del tema"
            className="min-h-[40px] min-w-[40px] rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-[#3A3A3C] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selector rápido de semáforo */}
        <div className="p-3 rounded-2xl bg-[#F2F2F7] space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#636366]">
            Tu avance en este tema
          </p>
          <div className="grid grid-cols-3 gap-2">
            {MASTERY_BUTTONS.map((btn) => {
              const selected = masteryStatus === btn.status;
              return (
                <button
                  key={btn.status}
                  type="button"
                  disabled={isPending}
                  data-testid={`modal-mastery-${btn.status}`}
                  onClick={() => onSetMastery(topic.id, btn.status)}
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 transition-all ${
                    selected
                      ? btn.activeCls
                      : "bg-white text-[#3A3A3C] border-black/10 hover:bg-black/5"
                  }`}
                >
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      selected ? "bg-white" : btn.dotCls
                    }`}
                  />
                  <span>{btn.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Conceptos internos del tema */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs sm:text-sm font-bold text-[#1C1C1E] inline-flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-[#007AFF]" />
              <span>Qué se aprende en este tema</span>
            </h4>
            {concepts.length > 0 && (
              <span className="text-xs font-bold text-[#007AFF]">
                {understoodCount}/{concepts.length} entendidos
              </span>
            )}
          </div>

          {concepts.length > 0 ? (
            <div className="space-y-2">
              {concepts.map((concept) => {
                const isUnderstood = understoodConceptIds.includes(concept.id);
                const isOpen = Boolean(expandedDetails[concept.id]);
                const hasExtra = Boolean(
                  concept.plainExplanation ||
                    concept.everydayExample ||
                    concept.technicalDefinition
                );

                return (
                  <div
                    key={concept.id}
                    data-testid={`modal-concept-row-${concept.id}`}
                    className={`p-3 rounded-2xl border transition-colors space-y-2 ${
                      isUnderstood
                        ? "bg-emerald-50/80 border-emerald-200"
                        : "bg-[#F9F9FB] border-black/8"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={isPending}
                        data-testid={`modal-concept-toggle-${concept.id}`}
                        onClick={() => onToggleConcept(topic, concept.id)}
                        className="flex-1 min-w-0 min-h-[38px] flex items-center gap-2.5 text-left"
                      >
                        <span
                          className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                            isUnderstood
                              ? "bg-emerald-600 border-emerald-600 text-white"
                              : "bg-white border-black/20 text-transparent"
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </span>
                        <span
                          className={`text-xs sm:text-sm font-bold leading-snug ${
                            isUnderstood ? "text-emerald-950" : "text-[#1C1C1E]"
                          }`}
                        >
                          {concept.title}
                        </span>
                      </button>

                      {hasExtra && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedDetails((prev) => ({
                              ...prev,
                              [concept.id]: !isOpen,
                            }))
                          }
                          className="shrink-0 min-h-[34px] px-2.5 rounded-xl text-[11px] font-semibold text-[#007AFF] hover:bg-[#007AFF]/10 inline-flex items-center gap-1"
                        >
                          <span>{isOpen ? "Ocultar" : "Ver detalle"}</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform ${
                              isOpen ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      )}
                    </div>

                    {isOpen && hasExtra && (
                      <div className="pl-8 space-y-1.5 text-xs text-[#3A3A3C] leading-relaxed">
                        {concept.plainExplanation && <p>{concept.plainExplanation}</p>}
                        {concept.everydayExample && (
                          <p className="text-[11px] text-[#636366]">
                            <strong className="text-[#1C1C1E]">Ejemplo: </strong>
                            {concept.everydayExample}
                          </p>
                        )}
                        {concept.technicalDefinition && (
                          <p className="text-[11px] text-[#5856D6]">
                            <strong>Definición técnica: </strong>
                            {concept.technicalDefinition}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-3.5 rounded-2xl bg-[#F2F2F7] text-xs sm:text-sm text-[#3A3A3C] leading-relaxed space-y-1.5">
              {topic.learningOutcome && (
                <p className="font-semibold text-[#007AFF]">{topic.learningOutcome}</p>
              )}
              <p>
                {topic.description ||
                  "Aún no hay subconceptos registrados dentro de este tema."}
              </p>
            </div>
          )}
        </div>

        {/* Contexto útil: enlaces, clips y entregas */}
        {(topic.resources.length > 0 ||
          (topic.videoClips && topic.videoClips.length > 0) ||
          topic.linkedTasks.length > 0 ||
          topic.linkedNoteId ||
          topic.linkedSessionId) && (
          <div className="p-3.5 rounded-2xl bg-[#F2F2F7] space-y-3">
            {topic.linkedTasks.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#636366] flex items-center gap-1.5">
                  <Briefcase className="w-3.5 h-3.5 text-[#007AFF]" />
                  <span>Se evalúa en:</span>
                </p>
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

            <div className="flex flex-wrap items-center gap-2">
              {topic.videoClips?.map((clip) => (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => onOpenClip(clip)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#AF52DE]/15 text-[#8944AB] hover:bg-[#AF52DE]/25 text-xs font-bold"
                >
                  <Play className="w-3.5 h-3.5 fill-[#8944AB]" />
                  <span>
                    Clip del profe · {formatClipSeconds(clip.durationSeconds)}
                  </span>
                </button>
              ))}

              {topic.resources.map((res) => (
                <a
                  key={res.id}
                  href={res.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-black/10 text-xs font-semibold text-[#007AFF] hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>{res.title}</span>
                </a>
              ))}

              {topic.linkedNoteId && (
                <Link
                  href={`/subjects/${topic.subjectId}/notes/${topic.linkedNoteId}`}
                  onClick={onClose}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E]"
                >
                  <FileText className="w-3.5 h-3.5 text-[#007AFF]" />
                  <span>{topic.linkedNoteTitle || "Ver apunte"}</span>
                </Link>
              )}

              {topic.linkedSessionId && (
                <Link
                  href={`/sessions/${topic.linkedSessionId}`}
                  onClick={onClose}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E]"
                >
                  <AudioLines className="w-3.5 h-3.5 text-[#5856D6]" />
                  <span>{topic.linkedSessionTitle || "Ver sesión"}</span>
                </Link>
              )}
            </div>
          </div>
        )}

        {/* Pie del modal: Reforzar en Dosis Diaria + Cerrar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/5">
          <button
            type="button"
            disabled={reinforceStatus === "saving" || reinforceStatus === "done"}
            onClick={handleReinforce}
            data-testid="modal-reinforce-dose-btn"
            className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
              reinforceStatus === "done"
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : "bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80"
            }`}
          >
            <Flame className="w-3.5 h-3.5 text-[#FF9500]" />
            <span>
              {reinforceStatus === "done"
                ? "✓ Agregado a tu Dosis Diaria"
                : reinforceStatus === "saving"
                ? "Agregando..."
                : "Reforzar en Dosis Diaria"}
            </span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[#1C1C1E] hover:bg-black text-white text-xs font-bold"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
