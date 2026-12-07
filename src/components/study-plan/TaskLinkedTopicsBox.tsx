"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, Clock, ArrowRight } from "lucide-react";
import {
  computeTaskReadiness,
  LinkedStudyTopicSummary,
  TOPIC_MASTERY_META,
  TopicMasteryStatus,
} from "@/lib/study-plan";
import { setStudentTopicMasteryAction } from "@/server/study-plan-actions";

interface TaskLinkedTopicsBoxProps {
  topics?: LinkedStudyTopicSummary[];
}

const QUICK_ORDER: TopicMasteryStatus[] = ["NOT_STARTED", "IN_PROGRESS", "MASTERED"];

export function TaskLinkedTopicsBox({ topics = [] }: TaskLinkedTopicsBoxProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [localStatus, setLocalStatus] = useState<Record<string, TopicMasteryStatus>>({});

  useEffect(() => {
    setLocalStatus({});
  }, [topics]);

  if (!topics || topics.length === 0) return null;

  const currentTopics = topics.map((t) => ({
    ...t,
    masteryStatus: localStatus[t.topicId] ?? t.masteryStatus,
  }));
  const readiness = computeTaskReadiness(currentTopics);

  const cycleMastery = (topic: LinkedStudyTopicSummary) => {
    const cur = localStatus[topic.topicId] ?? topic.masteryStatus;
    const nextIdx = (QUICK_ORDER.indexOf(cur) + 1) % QUICK_ORDER.length;
    const next = QUICK_ORDER[nextIdx];
    setLocalStatus((prev) => ({ ...prev, [topic.topicId]: next }));
    startTransition(async () => {
      await setStudentTopicMasteryAction(topic.topicId, next);
      router.refresh();
    });
  };

  return (
    <div
      className="bg-white rounded-3xl p-4 border border-black/5 shadow-2xs space-y-2.5"
      data-testid="task-linked-topics-box"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#1C1C1E] flex items-center gap-1.5">
          <BookOpen className="w-4 h-4 text-[#007AFF]" />
          <span>Temas que debes estudiar para esta actividad</span>
        </span>
        <span
          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
            readiness.isReady
              ? "bg-emerald-50 text-emerald-700"
              : "bg-amber-50 text-amber-800"
          }`}
        >
          {readiness.mastered}/{readiness.total} dominados
        </span>
      </div>

      <div className="space-y-2">
        {currentTopics.map((topic) => {
          const meta = TOPIC_MASTERY_META[topic.masteryStatus];
          return (
            <div
              key={topic.topicId}
              className="p-3 rounded-2xl bg-[#F2F2F7] space-y-1.5"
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
    </div>
  );
}
