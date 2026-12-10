"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowRight, Clock, Sparkles } from "lucide-react";
import { parseSurvivalBlocksJson } from "@/lib/academic/survival-blocks";
import { formatDate } from "@/lib/utils";

export interface DailyTimePlanTaskInput {
  id: string;
  title: string;
  dueDate: Date | string;
  subjectName: string;
  subjectEmoji: string;
  survivalBlocksJson?: string | null;
  isCompleted: boolean;
}

interface DailyTimePlanCardProps {
  tasks: DailyTimePlanTaskInput[];
  onOpenTask?: (taskId: string) => void;
}

interface PlanBlockItem {
  key: string;
  taskId: string;
  taskTitle: string;
  blockTitle: string;
  subjectName: string;
  subjectEmoji: string;
  dueDate: Date | string;
  minutes: number;
}

export function DailyTimePlanCard({
  tasks,
  onOpenTask,
}: DailyTimePlanCardProps) {
  const planItems = useMemo<PlanBlockItem[]>(() => {
    const pending = tasks.filter((t) => !t.isCompleted);
    const selected: PlanBlockItem[] = [];

    for (const task of pending) {
      if (selected.length >= 2) break;
      const blocks = parseSurvivalBlocksJson(task.survivalBlocksJson);
      if (blocks.length > 0) {
        for (const block of blocks) {
          if (selected.length >= 2) break;
          selected.push({
            key: `${task.id}-${block.id}`,
            taskId: task.id,
            taskTitle: task.title,
            blockTitle: block.title,
            subjectName: task.subjectName,
            subjectEmoji: task.subjectEmoji,
            dueDate: task.dueDate,
            minutes: block.minutes,
          });
        }
      } else {
        selected.push({
          key: task.id,
          taskId: task.id,
          taskTitle: task.title,
          blockTitle: task.title,
          subjectName: task.subjectName,
          subjectEmoji: task.subjectEmoji,
          dueDate: task.dueDate,
          minutes: 25,
        });
      }
    }

    return selected;
  }, [tasks]);

  if (planItems.length === 0) {
    return null;
  }

  const totalMinutes = planItems.reduce((sum, item) => sum + item.minutes, 0);

  return (
    <section
      data-testid="daily-time-plan-card"
      aria-label="Tu Plan Realista de Hoy"
      className="apple-card rounded-3xl border border-black/5 bg-white p-4 sm:p-5 shadow-xs space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="p-1.5 rounded-xl bg-emerald-50 text-[#248A3D]">
            <Sparkles className="w-4 h-4" />
          </span>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#1C1C1E]">
              Tu Plan Realista de Hoy (30–60 min)
            </h2>
            <p className="text-[11px] text-[#8E8E93]">
              Dos pasos concretos para avanzar sin saturarte
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F2F7] px-2.5 py-1 text-xs font-bold text-[#1C1C1E]">
          <Clock className="w-3.5 h-3.5 text-[#007AFF]" />
          <span>~{totalMinutes} min</span>
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {planItems.map((item) => (
          <div
            key={item.key}
            className="rounded-2xl border border-black/5 bg-[#F2F2F7]/70 p-3.5 flex flex-col justify-between gap-3"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#636366] truncate">
                  {item.subjectEmoji} {item.subjectName}
                </span>
                <span className="shrink-0 rounded-full bg-white border border-black/5 px-2 py-0.5 text-[11px] font-bold text-[#007AFF]">
                  {item.minutes} min
                </span>
              </div>

              <h3 className="text-xs sm:text-sm font-bold text-[#1C1C1E] leading-snug break-words">
                {item.blockTitle}
              </h3>

              {item.blockTitle !== item.taskTitle && (
                <p className="text-[11px] text-[#636366] truncate">
                  De: {item.taskTitle}
                </p>
              )}
              <p
                suppressHydrationWarning
                className="text-[11px] text-[#8E8E93]"
              >
                Entrega: {formatDate(item.dueDate)}
              </p>
            </div>

            {onOpenTask ? (
              <button
                type="button"
                onClick={() => onOpenTask(item.taskId)}
                className="min-h-[40px] w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-white border border-black/10 px-3 py-2 text-xs font-semibold text-[#007AFF] hover:border-[#007AFF]/40 transition-all active:scale-95"
              >
                <span>Abrir bloque</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <Link
                href="/calendar"
                className="min-h-[40px] w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-white border border-black/10 px-3 py-2 text-xs font-semibold text-[#007AFF] hover:border-[#007AFF]/40 transition-all active:scale-95"
              >
                <span>Abrir bloque</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
