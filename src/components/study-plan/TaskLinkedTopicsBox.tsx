"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Clock,
  ArrowRight,
  Play,
  ChevronDown,
  Check,
} from "lucide-react";
import { ConceptPromptButton } from "./ConceptPromptButton";
import {
  formatClipSeconds,
  type SessionVideoClipViewItem,
} from "@/lib/session-clips";
import { SessionClipPlayerModal } from "../sessions/SessionClipPlayerModal";
import {
  computeTaskConceptReadiness,
  computeTaskReadiness,
  deriveTopicMasteryFromConcepts,
  LinkedStudyTopicSummary,
  toggleUnderstoodConceptId,
  TOPIC_MASTERY_META,
  TopicMasteryStatus,
} from "@/lib/study-plan";
import {
  setStudentTopicMasteryAction,
  toggleConceptUnderstoodAction,
} from "@/server/study-plan-actions";
import { enqueueOfflineMutation } from "@/lib/offline/sync-queue";
import { FrictionLostButton } from "../telemetry/FrictionLostButton";

interface TaskLinkedTopicsBoxProps {
  taskId?: string;
  canManage?: boolean;
  topics?: LinkedStudyTopicSummary[];
}

const QUICK_ORDER: TopicMasteryStatus[] = ["NOT_STARTED", "IN_PROGRESS", "MASTERED"];

export function TaskLinkedTopicsBox({
  taskId,
  topics = [],
}: TaskLinkedTopicsBoxProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [localStatus, setLocalStatus] = useState<Record<string, TopicMasteryStatus>>({});
  const [localUnderstoodMap, setLocalUnderstoodMap] = useState<Record<string, string[]>>({});
  const [expandedTopics, setExpandedTopics] = useState<Record<string, boolean>>(() => {
    const firstWithConcepts = topics.find((t) => (t.concepts?.length ?? 0) > 0);
    return firstWithConcepts ? { [firstWithConcepts.topicId]: true } : {};
  });
  const [activeClip, setActiveClip] = useState<SessionVideoClipViewItem | null>(null);

  useEffect(() => {
    setLocalStatus({});
    setLocalUnderstoodMap({});
  }, [topics]);

  if (!topics || topics.length === 0) return null;

  const currentTopics = topics.map((t) => {
    const concepts = t.concepts ?? [];
    const understoodConceptIds = localUnderstoodMap[t.topicId] ?? t.understoodConceptIds ?? [];
    const derivedMastery =
      concepts.length > 0
        ? deriveTopicMasteryFromConcepts(concepts, understoodConceptIds, t.masteryStatus)
        : t.masteryStatus;
    return {
      ...t,
      concepts,
      understoodConceptIds,
      masteryStatus: localStatus[t.topicId] ?? derivedMastery,
    };
  });

  const readiness = computeTaskReadiness(currentTopics);
  const conceptReadiness = computeTaskConceptReadiness(currentTopics);

  const cycleMastery = (topic: (typeof currentTopics)[number]) => {
    const cur = topic.masteryStatus;
    const nextIdx = (QUICK_ORDER.indexOf(cur) + 1) % QUICK_ORDER.length;
    const next = QUICK_ORDER[nextIdx];
    setLocalStatus((prev) => ({ ...prev, [topic.topicId]: next }));
    startTransition(async () => {
      await setStudentTopicMasteryAction(topic.topicId, next);
      router.refresh();
    });
  };

  const handleToggleConcept = (topicId: string, conceptId: string) => {
    const targetTopic = currentTopics.find((t) => t.topicId === topicId);
    if (!targetTopic) return;
    const prevIds = targetTopic.understoodConceptIds;
    const nextIds = toggleUnderstoodConceptId(prevIds, conceptId);
    const nextUnderstood = nextIds.includes(conceptId);
    const nextMastery = deriveTopicMasteryFromConcepts(
      targetTopic.concepts,
      nextIds,
      targetTopic.masteryStatus
    );

    setLocalUnderstoodMap((prev) => ({ ...prev, [topicId]: nextIds }));
    setLocalStatus((prev) => ({ ...prev, [topicId]: nextMastery }));

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      void enqueueOfflineMutation({
        idempotencyKey: `concept_${topicId}_${conceptId}_${Date.now()}`,
        type: "CONCEPT_TOGGLE",
        payload: { topicId, conceptId, understood: nextUnderstood },
      });
      return;
    }

    startTransition(async () => {
      const res = await toggleConceptUnderstoodAction(topicId, conceptId, nextUnderstood);
      if (!res.success) {
        setLocalUnderstoodMap((prev) => ({ ...prev, [topicId]: prevIds }));
        return;
      }
      router.refresh();
    });
  };

  const handleStartFirstPending = () => {
    const first = conceptReadiness.pendingConcepts[0];
    if (!first) return;
    setExpandedTopics((prev) => ({ ...prev, [first.topicId]: true }));
    const el = document.getElementById(`concept-card-${first.topicId}-${first.concept.id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  return (
    <div
      className="bg-white rounded-3xl p-4 border border-black/5 shadow-2xs space-y-3"
      data-testid="task-linked-topics-box"
    >
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#1C1C1E] flex items-center gap-1.5">
          <BookOpen className="w-4 h-4 text-[#007AFF]" />
          <span>Lo que debes saber antes de empezar</span>
        </span>
        <span
          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
            conceptReadiness.totalConcepts > 0
              ? conceptReadiness.pendingCount === 0
                ? "bg-emerald-50 text-emerald-700"
                : "bg-amber-50 text-amber-800"
              : readiness.isReady
              ? "bg-emerald-50 text-emerald-700"
              : "bg-amber-50 text-amber-800"
          }`}
        >
          {conceptReadiness.totalConcepts > 0
            ? `${conceptReadiness.understoodCount}/${conceptReadiness.totalConcepts} conceptos listos`
            : `${readiness.mastered}/${readiness.total} temas dominados`}
        </span>
      </div>

      {/* Franja guía amigable si faltan conceptos */}
      {conceptReadiness.totalConcepts > 0 && conceptReadiness.pendingCount > 0 && (
        <div
          data-testid="concepts-readiness-banner"
          className="p-3 rounded-2xl bg-[#007AFF]/8 border border-[#007AFF]/15 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-xs font-bold text-[#1C1C1E]">
              Te {conceptReadiness.pendingCount === 1 ? "falta 1 concepto clave" : `faltan ${conceptReadiness.pendingCount} conceptos clave`} para hacer este trabajo sin enredarte:
            </p>
            <p className="text-[11px] text-[#3A3A3C] leading-snug">
              {conceptReadiness.pendingConcepts
                .slice(0, 4)
                .map((p) => p.concept.title)
                .join(", ")}
              {conceptReadiness.pendingCount > 4
                ? ` y ${conceptReadiness.pendingCount - 4} más`
                : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={handleStartFirstPending}
            className="min-h-[34px] px-3 rounded-xl bg-[#007AFF] text-white text-[11px] font-bold hover:bg-[#0062CC] shrink-0"
          >
            Empezar por el primero
          </button>
        </div>
      )}

      {conceptReadiness.totalConcepts > 0 && conceptReadiness.pendingCount === 0 && (
        <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200/70 text-xs font-semibold text-emerald-800">
          Ya dominas todos los conceptos clave de este trabajo. ¡Manos a la obra!
        </div>
      )}

      {/* Lista de temas y conceptos con prompt para tu IA */}
      <div className="space-y-2.5">
        {currentTopics.map((topic) => {
          const meta = TOPIC_MASTERY_META[topic.masteryStatus];
          const hasConcepts = topic.concepts.length > 0;
          const understoodCount = topic.concepts.filter((c) =>
            topic.understoodConceptIds.includes(c.id)
          ).length;
          const isExpanded = Boolean(expandedTopics[topic.topicId]);

          return (
            <div
              key={topic.topicId}
              className="p-3 rounded-2xl bg-[#F2F2F7] space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#8E8E93]">
                    <span>{topic.unitLabel}</span>
                    {topic.estimatedMinutes && (
                      <span className="inline-flex items-center gap-0.5">
                        · <Clock className="w-3 h-3" /> {topic.estimatedMinutes}m
                      </span>
                    )}
                    {hasConcepts && (
                      <span className="text-[#007AFF]">
                        · {understoodCount}/{topic.concepts.length} conceptos
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-[#1C1C1E]">{topic.title}</p>
                </div>

                <button
                  type="button"
                  disabled={isPending}
                  data-testid={`task-topic-cycle-${topic.topicId}`}
                  onClick={() => cycleMastery(topic)}
                  title="Toca para cambiar tu dominio"
                  className={`shrink-0 min-h-[32px] px-2.5 py-1 rounded-xl text-[11px] font-bold border inline-flex items-center gap-1.5 ${meta.badgeCls}`}
                >
                  <span className={`w-2 h-2 rounded-full ${meta.dotCls}`} />
                  <span>{meta.label}</span>
                </button>
              </div>

              {(topic.reason || topic.learningOutcome) && (
                <p className="text-[11px] text-[#3A3A3C] leading-snug">
                  {topic.reason || topic.learningOutcome}
                </p>
              )}

              {/* Prompt directo cuando el tema general no tiene sub-conceptos */}
              {!hasConcepts && (
                <div className="pt-0.5">
                  <ConceptPromptButton
                    conceptTitle={topic.title}
                    taskContext={topic.reason || topic.learningOutcome || undefined}
                    testId={`copy-topic-prompt-${topic.topicId}`}
                  />
                </div>
              )}

              {/* Toggle para ver los conceptos del tema */}
              {hasConcepts && (
                <button
                  type="button"
                  data-testid={`toggle-topic-concepts-${topic.topicId}`}
                  onClick={() =>
                    setExpandedTopics((prev) => ({
                      ...prev,
                      [topic.topicId]: !isExpanded,
                    }))
                  }
                  className="min-h-[34px] px-3 rounded-xl bg-white border border-black/10 text-[11px] font-bold text-[#007AFF] hover:bg-[#007AFF]/5 inline-flex items-center gap-1.5"
                >
                  <span>
                    {isExpanded
                      ? "Ocultar conceptos"
                      : `Ver ${topic.concepts.length} conceptos`}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                  />
                </button>
              )}

              {/* Conceptos generales con prompt copiable para tu IA */}
              {hasConcepts && isExpanded && (
                <div className="space-y-2 pt-1">
                  {topic.concepts.map((concept) => {
                    const understood = topic.understoodConceptIds.includes(concept.id);
                    return (
                      <div
                        key={concept.id}
                        id={`concept-card-${topic.topicId}-${concept.id}`}
                        data-testid={`concept-card-${concept.id}`}
                        className={`p-3 rounded-2xl border space-y-2.5 transition-colors ${
                          understood
                            ? "bg-emerald-50/70 border-emerald-200"
                            : "bg-white border-black/5"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h5 className="text-xs sm:text-sm font-bold text-[#1C1C1E] leading-snug">
                            {concept.title}
                          </h5>
                          <button
                            type="button"
                            disabled={isPending}
                            data-testid={`concept-toggle-${topic.topicId}-${concept.id}`}
                            onClick={() => handleToggleConcept(topic.topicId, concept.id)}
                            className={`shrink-0 min-h-[32px] px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 border transition-colors ${
                              understood
                                ? "bg-emerald-600 text-white border-emerald-600"
                                : "bg-[#F2F2F7] text-[#1C1C1E] border-black/10 hover:border-[#007AFF] hover:text-[#007AFF]"
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{understood ? "Entendido" : "Lo entiendo"}</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <ConceptPromptButton
                            conceptTitle={concept.title}
                            topicTitle={topic.title}
                            taskContext={
                              concept.howUsedInTask ||
                              topic.reason ||
                              topic.learningOutcome ||
                              undefined
                            }
                            customPrompt={concept.studyPrompt}
                            testId={`copy-prompt-${concept.id}`}
                          />
                          <FrictionLostButton
                            subjectId={topic.subjectId}
                            taskId={taskId}
                            targetKey={`concept:${topic.topicId}:${concept.id}`}
                            signalType="LOST_HERE"
                            label="Aquí me perdí"
                            compact={true}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {topic.videoClips && topic.videoClips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {topic.videoClips.map((clip) => (
                    <button
                      key={clip.id}
                      type="button"
                      data-testid="task-topic-clip-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveClip(clip);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#AF52DE]/15 text-[#8944AB] hover:bg-[#AF52DE]/25 text-[11px] font-bold transition-colors"
                    >
                      <Play className="w-3 h-3 fill-[#8944AB]" />
                      <span>
                        Ver explicación del profe ({formatClipSeconds(clip.durationSeconds)})
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex justify-end">
        <Link
          href={`/subjects/${topics[0].subjectId}?tab=roadmap`}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#007AFF] hover:underline"
        >
          <span>Ir al temario completo</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
      <SessionClipPlayerModal
        clip={activeClip}
        isOpen={Boolean(activeClip)}
        onClose={() => setActiveClip(null)}
        showSessionLink={true}
      />
    </div>
  );
}
