"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  GitBranch,
  Layers,
  Play,
  Sprout,
} from "lucide-react";
import type { SessionVideoClipViewItem } from "@/lib/session-clips";
import {
  groupTopicsByUnit,
  TOPIC_MASTERY_META,
  type StudyTopicViewItem,
  type TopicMasteryStatus,
} from "@/lib/study-plan";
import { TopicDetailModal } from "./TopicDetailModal";

interface SubjectKnowledgeTreeProps {
  topics: StudyTopicViewItem[];
  optimisticMastery: Record<string, TopicMasteryStatus>;
  optimisticUnderstood: Record<string, string[]>;
  isPending: boolean;
  onSetMastery: (topicId: string, nextStatus: TopicMasteryStatus) => void;
  onToggleConcept: (topic: StudyTopicViewItem, conceptId: string) => void;
  onOpenClip: (clip: SessionVideoClipViewItem) => void;
}

type TreeFilter = "ALL" | TopicMasteryStatus;

const CYCLE_ORDER: TopicMasteryStatus[] = ["NOT_STARTED", "IN_PROGRESS", "MASTERED"];

const NODE_STYLE_BY_STATUS: Record<
  TopicMasteryStatus,
  {
    cardCls: string;
    strokeHex: string;
    dotOuterCls: string;
  }
> = {
  MASTERED: {
    cardCls:
      "border-emerald-300 bg-emerald-50/45 shadow-[0_6px_22px_rgba(16,185,129,0.12)]",
    strokeHex: "#10B981",
    dotOuterCls: "bg-emerald-500 ring-4 ring-emerald-500/20",
  },
  IN_PROGRESS: {
    cardCls:
      "border-amber-300 bg-amber-50/45 shadow-[0_6px_22px_rgba(245,158,11,0.12)]",
    strokeHex: "#F59E0B",
    dotOuterCls: "bg-amber-500 ring-4 ring-amber-500/20",
  },
  NOT_STARTED: {
    cardCls: "border-black/10 bg-white shadow-2xs hover:border-[#007AFF]/40",
    strokeHex: "#CBD5E1",
    dotOuterCls: "bg-[#C7C7CC] ring-4 ring-black/5",
  },
};

export function SubjectKnowledgeTree({
  topics,
  optimisticMastery,
  optimisticUnderstood,
  isPending,
  onSetMastery,
  onToggleConcept,
  onOpenClip,
}: SubjectKnowledgeTreeProps) {
  const [filter, setFilter] = useState<TreeFilter>("ALL");
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);

  const titleByExternalKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of topics) {
      if (t.externalKey) {
        map.set(t.externalKey, t.title);
      }
    }
    return map;
  }, [topics]);

  const effectiveTopics = useMemo(
    () =>
      topics.map((t) => ({
        ...t,
        effectiveMastery: optimisticMastery[t.id] ?? t.masteryStatus,
        effectiveUnderstood: optimisticUnderstood[t.id] ?? t.understoodConceptIds ?? [],
      })),
    [topics, optimisticMastery, optimisticUnderstood]
  );

  const filteredTopics = useMemo(() => {
    if (filter === "ALL") return effectiveTopics;
    return effectiveTopics.filter((t) => t.effectiveMastery === filter);
  }, [effectiveTopics, filter]);

  const unitGroups = useMemo(() => groupTopicsByUnit(filteredTopics), [filteredTopics]);

  const selectedTopic = useMemo(
    () => effectiveTopics.find((t) => t.id === selectedTopicId) ?? null,
    [effectiveTopics, selectedTopicId]
  );

  const counts = useMemo(() => {
    const mastered = effectiveTopics.filter((t) => t.effectiveMastery === "MASTERED").length;
    const inProgress = effectiveTopics.filter((t) => t.effectiveMastery === "IN_PROGRESS").length;
    const notStarted = effectiveTopics.length - mastered - inProgress;
    return {
      all: effectiveTopics.length,
      mastered,
      inProgress,
      notStarted,
    };
  }, [effectiveTopics]);

  const cycleTopicStatus = (topicId: string, current: TopicMasteryStatus) => {
    const nextIdx = (CYCLE_ORDER.indexOf(current) + 1) % CYCLE_ORDER.length;
    onSetMastery(topicId, CYCLE_ORDER[nextIdx]!);
  };

  if (topics.length === 0) {
    return (
      <div
        className="apple-card p-6 rounded-3xl border border-black/5 bg-white text-center space-y-2"
        data-testid="subject-knowledge-tree"
      >
        <Sprout className="w-8 h-8 text-emerald-500 mx-auto" />
        <p className="text-sm font-bold text-[#1C1C1E]">Tu árbol de la materia está listo para brotar</p>
        <p className="text-xs text-[#636366] max-w-md mx-auto">
          A medida que pasen las semanas y clases, aquí aparecerán en orden cronológico todos los
          temas para que marques cuáles estás estudiando y cuáles ya dominas.
        </p>
      </div>
    );
  }

  let globalNodeIndex = 0;

  return (
    <div className="space-y-4" data-testid="subject-knowledge-tree">
      {/* Filtros de semáforo */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: "ALL", label: `Todos (${counts.all})`, dotCls: "bg-[#007AFF]" },
            { id: "IN_PROGRESS", label: `En estudio (${counts.inProgress})`, dotCls: "bg-amber-500" },
            { id: "NOT_STARTED", label: `Por empezar (${counts.notStarted})`, dotCls: "bg-[#8E8E93]" },
            { id: "MASTERED", label: `Dominados (${counts.mastered})`, dotCls: "bg-emerald-500" },
          ] as const
        ).map((pill) => {
          const active = filter === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => setFilter(pill.id)}
              data-testid={`tree-filter-${pill.id}`}
              className={`min-h-[38px] px-3 py-1.5 rounded-2xl text-xs font-bold border inline-flex items-center gap-1.5 transition-all ${
                active
                  ? "bg-[#1C1C1E] text-white border-[#1C1C1E]"
                  : "bg-white text-[#3A3A3C] border-black/10 hover:bg-[#F2F2F7]"
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${pill.dotCls}`} />
              <span>{pill.label}</span>
            </button>
          );
        })}
      </div>

      {/* Árbol Cronológico */}
      {unitGroups.length === 0 ? (
        <div className="apple-card p-6 rounded-3xl border border-black/5 bg-white text-center text-xs text-[#636366]">
          No hay temas en este estado todavía. Prueba cambiando el filtro arriba.
        </div>
      ) : (
        <div className="relative pl-6 md:pl-0 py-2 space-y-8">
          {/* Tronco vertical continuo: izquierda en móvil, centro en desktop */}
          <div
            aria-hidden="true"
            className="absolute top-4 bottom-8 left-3 md:left-1/2 md:-translate-x-1/2 w-1 rounded-full bg-gradient-to-b from-[#007AFF]/35 via-amber-400/35 to-emerald-500/45"
          />

          {unitGroups.map((group) => {
            const weekMastered = group.items.filter(
              (i) => i.effectiveMastery === "MASTERED"
            ).length;
            const weekInProgress = group.items.some(
              (i) => i.effectiveMastery === "IN_PROGRESS"
            );
            const weekAllMastered =
              group.items.length > 0 && weekMastered === group.items.length;

            return (
              <div
                key={group.unitLabel}
                className="relative space-y-4"
                data-testid={`tree-week-${group.unitLabel}`}
              >
                {/* Hito de Semana sobre el tronco */}
                <div className="relative flex items-center md:justify-center">
                  <div
                    className={`relative z-10 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-extrabold border shadow-xs ${
                      weekAllMastered
                        ? "bg-emerald-600 text-white border-emerald-500"
                        : weekInProgress || weekMastered > 0
                        ? "bg-amber-50 text-amber-900 border-amber-300"
                        : "bg-white text-[#1C1C1E] border-black/10"
                    }`}
                  >
                    {weekAllMastered && <CheckCircle2 className="w-3.5 h-3.5" />}
                    <span>{group.unitLabel}</span>
                    <span className="opacity-80 text-[11px]">
                      · {weekMastered}/{group.items.length}
                    </span>
                  </div>
                </div>

                {/* Ramas / Nodos de la semana */}
                <div className="space-y-4">
                  {group.items.map((topic) => {
                    const isLeftDesktop = globalNodeIndex % 2 === 0;
                    globalNodeIndex += 1;

                    const status = topic.effectiveMastery;
                    const style = NODE_STYLE_BY_STATUS[status];
                    const meta = TOPIC_MASTERY_META[status];
                    const concepts = topic.concepts ?? [];
                    const understoodCount = concepts.filter((c) =>
                      topic.effectiveUnderstood.includes(c.id)
                    ).length;
                    const parentTitle = topic.parentExternalKey
                      ? titleByExternalKey.get(topic.parentExternalKey) ?? null
                      : null;

                    return (
                      <div
                        key={topic.id}
                        className="relative md:grid md:grid-cols-2 md:gap-10 items-center"
                      >
                        {/* Conector curvo SVG en móvil hacia el tronco izquierdo */}
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="md:hidden absolute -left-3.5 top-6 w-4 h-6 overflow-visible pointer-events-none"
                        >
                          <path
                            d="M 2 12 C 10 12, 14 12, 22 12"
                            fill="none"
                            stroke={style.strokeHex}
                            strokeWidth="2.5"
                            strokeLinecap="round"
                          />
                        </svg>

                        {/* Punto de anclaje sobre el tronco en desktop */}
                        <span
                          aria-hidden="true"
                          className={`hidden md:block absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full z-10 transition-colors ${style.dotOuterCls}`}
                        />

                        {/* Conector curvo SVG en desktop (izquierda o derecha) */}
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 40 24"
                          className={`hidden md:block absolute top-1/2 -translate-y-1/2 w-8 h-6 pointer-events-none ${
                            isLeftDesktop ? "left-1/2 -translate-x-full" : "left-1/2"
                          }`}
                        >
                          <path
                            d={
                              isLeftDesktop
                                ? "M 40 12 C 25 12, 18 12, 0 12"
                                : "M 0 12 C 15 12, 22 12, 40 12"
                            }
                            fill="none"
                            stroke={style.strokeHex}
                            strokeWidth="2.5"
                            strokeLinecap="round"
                          />
                        </svg>

                        {/* Tarjeta del Nodo (alternando columna en desktop) */}
                        <div
                          className={
                            isLeftDesktop ? "md:col-start-1 md:pr-2" : "md:col-start-2 md:pl-2"
                          }
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            data-testid={`tree-node-${topic.id}`}
                            onClick={() => setSelectedTopicId(topic.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSelectedTopicId(topic.id);
                              }
                            }}
                            className={`w-full text-left p-4 rounded-3xl border-2 transition-all cursor-pointer space-y-2.5 ${style.cardCls}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-[#636366]">
                                  <span className="uppercase tracking-wider text-[#007AFF]">
                                    {topic.unitLabel}
                                  </span>
                                  {topic.estimatedMinutes && (
                                    <span className="inline-flex items-center gap-0.5">
                                      · <Clock className="w-3 h-3" /> {topic.estimatedMinutes}m
                                    </span>
                                  )}
                                </div>
                                <h4 className="text-sm sm:text-base font-bold text-[#1C1C1E] leading-snug">
                                  {topic.title}
                                </h4>
                              </div>

                              <button
                                type="button"
                                disabled={isPending}
                                data-testid={`tree-node-cycle-${topic.id}`}
                                title="Toca para cambiar entre Por empezar, En estudio y Dominado"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  cycleTopicStatus(topic.id, status);
                                }}
                                className={`shrink-0 min-h-[34px] px-2.5 py-1 rounded-xl text-[11px] font-bold border inline-flex items-center gap-1.5 transition-transform active:scale-95 ${meta.badgeCls}`}
                              >
                                <span className={`w-2 h-2 rounded-full ${meta.dotCls}`} />
                                <span>{meta.label}</span>
                              </button>
                            </div>

                            {parentTitle && (
                              <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5856D6]">
                                <GitBranch className="w-3 h-3 shrink-0" />
                                <span>Basado en: {parentTitle}</span>
                              </p>
                            )}

                            {/* Meta compacta de conceptos / clips / enlaces */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#636366]">
                                {concepts.length > 0 && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-black/[0.04] text-[#1C1C1E]">
                                    <Layers className="w-3 h-3 text-[#007AFF]" />
                                    <span>
                                      {understoodCount > 0
                                        ? `${understoodCount}/${concepts.length} conceptos`
                                        : `${concepts.length} conceptos`}
                                    </span>
                                  </span>
                                )}
                                {topic.resources.length > 0 && (
                                  <span className="inline-flex items-center gap-1 text-[#007AFF]">
                                    <ExternalLink className="w-3 h-3" />
                                    <span>{topic.resources.length} enlace(s)</span>
                                  </span>
                                )}
                                {topic.videoClips && topic.videoClips.length > 0 && (
                                  <span className="inline-flex items-center gap-1 text-[#8944AB]">
                                    <Play className="w-3 h-3 fill-[#8944AB]" />
                                    <span>Clip</span>
                                  </span>
                                )}
                              </div>

                              <span className="text-[11px] font-bold text-[#007AFF]">
                                Ver tema →
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Brote final del árbol en crecimiento */}
          <div className="relative flex items-center md:justify-center pt-2">
            <div className="relative z-10 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-dashed border-emerald-400/70 text-[11px] font-semibold text-[#636366]">
              <Sprout className="w-3.5 h-3.5 text-emerald-500" />
              <span>El árbol crece automáticamente con cada nueva clase</span>
            </div>
          </div>
        </div>
      )}

      {/* Modal del tema seleccionado */}
      <TopicDetailModal
        topic={selectedTopic}
        masteryStatus={
          selectedTopic
            ? optimisticMastery[selectedTopic.id] ?? selectedTopic.masteryStatus
            : "NOT_STARTED"
        }
        understoodConceptIds={
          selectedTopic
            ? optimisticUnderstood[selectedTopic.id] ??
              selectedTopic.understoodConceptIds ??
              []
            : []
        }
        parentTopicTitle={
          selectedTopic?.parentExternalKey
            ? titleByExternalKey.get(selectedTopic.parentExternalKey) ?? null
            : null
        }
        isPending={isPending}
        onClose={() => setSelectedTopicId(null)}
        onSetMastery={onSetMastery}
        onToggleConcept={onToggleConcept}
        onOpenClip={onOpenClip}
      />
    </div>
  );
}
