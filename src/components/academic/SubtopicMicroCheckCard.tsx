"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, XCircle, HelpCircle, Sparkles } from "lucide-react";
import {
  computeSubtopicMasterySummary,
  gradeMicroCheckAttempt,
  type MicroCheckViewItem,
} from "@/lib/academic/micro-checks";
import { submitMicroCheckAttemptAction } from "@/server/learning-pack-actions";
import { enqueueOfflineMutation } from "@/lib/offline/sync-queue";

export interface SubtopicMicroCheckAttemptState {
  selectedOptionId: string;
  isCorrect: boolean;
}

export interface SubtopicMicroCheckCardProps {
  subtopicId: string;
  subjectId: string;
  cohortId?: string | null;
  microChecks: MicroCheckViewItem[];
  initialAttempts?: Record<string, SubtopicMicroCheckAttemptState>;
  onMasteryChange?: (summary: {
    total: number;
    answered: number;
    correct: number;
    accuracyPct: number;
    completed: boolean;
  }) => void;
}

function createAttemptEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function SubtopicMicroCheckCard({
  subtopicId,
  subjectId,
  cohortId = null,
  microChecks,
  initialAttempts = {},
  onMasteryChange,
}: SubtopicMicroCheckCardProps) {
  const [attempts, setAttempts] =
    useState<Record<string, SubtopicMicroCheckAttemptState>>(initialAttempts);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const summary = useMemo(
    () => computeSubtopicMasterySummary(microChecks, attempts),
    [microChecks, attempts]
  );

  if (microChecks.length === 0) {
    return null;
  }

  const handleSelectOption = async (check: MicroCheckViewItem, optionId: string) => {
    const graded = gradeMicroCheckAttempt(check, optionId);
    if (!graded.isValidOption) return;

    const nextAttempts: Record<string, SubtopicMicroCheckAttemptState> = {
      ...attempts,
      [check.id]: {
        selectedOptionId: optionId,
        isCorrect: graded.isCorrect,
      },
    };
    setAttempts(nextAttempts);
    onMasteryChange?.(computeSubtopicMasterySummary(microChecks, nextAttempts));

    const clientEventId = createAttemptEventId();
    const isOnline = typeof navigator === "undefined" ? true : navigator.onLine;

    if (!isOnline) {
      try {
        await enqueueOfflineMutation({
          idempotencyKey: clientEventId,
          type: "MICROCHECK_ATTEMPT",
          payload: {
            microCheckId: check.id,
            subtopicId,
            subjectId,
            cohortId: cohortId ?? undefined,
            selectedOptionId: optionId,
            isCorrect: graded.isCorrect,
            clientEventId,
          },
        });
        setSyncNotice("Respuestas guardadas sin conexión; se sincronizarán al volver la red.");
      } catch {
        // ignore offline storage error
      }
      return;
    }

    try {
      const res = await submitMicroCheckAttemptAction({
        microCheckId: check.id,
        selectedOptionId: optionId,
        clientEventId,
      });
      if (!res?.success) {
        await enqueueOfflineMutation({
          idempotencyKey: clientEventId,
          type: "MICROCHECK_ATTEMPT",
          payload: {
            microCheckId: check.id,
            subtopicId,
            subjectId,
            cohortId: cohortId ?? undefined,
            selectedOptionId: optionId,
            isCorrect: graded.isCorrect,
            clientEventId,
          },
        });
        setSyncNotice("Guardado localmente para sincronizar luego.");
      } else {
        setSyncNotice(null);
      }
    } catch {
      try {
        await enqueueOfflineMutation({
          idempotencyKey: clientEventId,
          type: "MICROCHECK_ATTEMPT",
          payload: {
            microCheckId: check.id,
            subtopicId,
            subjectId,
            cohortId: cohortId ?? undefined,
            selectedOptionId: optionId,
            isCorrect: graded.isCorrect,
            clientEventId,
          },
        });
        setSyncNotice("Guardado localmente para sincronizar luego.");
      } catch {
        // ignore
      }
    }
  };

  return (
    <div className="rounded-2xl border border-black/10 bg-[#F2F2F7] p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-4 w-4 shrink-0 text-[#007AFF]" />
          <h4 className="text-sm font-bold text-[#1C1C1E]">
            Preguntas rápidas de repaso
          </h4>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
            summary.completed
              ? "bg-emerald-50 text-[#248A3D] dark:bg-emerald-500/15 dark:text-emerald-300"
              : "bg-white text-[#3A3A3C]"
          }`}
        >
          {summary.completed && <Sparkles className="h-3.5 w-3.5 shrink-0" />}
          <span>
            {summary.answered}/{summary.total} respondidas
            {summary.answered > 0 ? ` · ${summary.accuracyPct}%` : ""}
          </span>
        </span>
      </div>

      <div className="mt-3 space-y-3">
        {microChecks.map((check, idx) => {
          const attempt = attempts[check.id];
          const isAnswered = Boolean(attempt);
          const isCorrect = attempt?.isCorrect ?? false;

          return (
            <div
              key={check.id}
              className="rounded-2xl border border-black/5 bg-white p-3.5 shadow-sm"
            >
              <p className="break-words text-sm font-semibold text-[#1C1C1E]">
                {idx + 1}. {check.prompt}
              </p>

              <div className="mt-2.5 grid grid-cols-1 gap-2">
                {check.options.map((opt) => {
                  const isSelected = attempt?.selectedOptionId === opt.id;
                  const isRightOpt = opt.id === check.correctOptionId;

                  let style =
                    "border-black/10 bg-[#F2F2F7] text-[#1C1C1E] hover:bg-black/5";
                  if (isAnswered) {
                    if (isRightOpt) {
                      style =
                        "border-emerald-300 bg-emerald-50 text-[#248A3D] dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300";
                    } else if (isSelected) {
                      style =
                        "border-red-300 bg-red-50 text-[#D70015] dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300";
                    } else {
                      style = "border-black/5 bg-[#F2F2F7]/70 text-[#8E8E93]";
                    }
                  }

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectOption(check, opt.id)}
                      className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors active:scale-[0.99] ${style}`}
                    >
                      <span className="min-w-0 flex-1 break-words">{opt.text}</span>
                      {isAnswered && isRightOpt && (
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                      )}
                      {isAnswered && isSelected && !isRightOpt && (
                        <XCircle className="h-4 w-4 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>

              {isAnswered && (
                <div
                  className={`mt-2.5 rounded-xl px-3 py-2 text-xs leading-relaxed ${
                    isCorrect
                      ? "bg-emerald-50 text-[#248A3D] dark:bg-emerald-500/15 dark:text-emerald-300"
                      : "bg-amber-50 text-[#B25E00] dark:bg-amber-500/15 dark:text-amber-300"
                  }`}
                >
                  <span className="font-bold">
                    {isCorrect ? "¡Correcto! " : "No exactamente: "}
                  </span>
                  <span>
                    {check.explanation ||
                      (isCorrect
                        ? "Dominas este punto."
                        : "Revisa la idea clave del subtema e inténtalo de nuevo.")}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {syncNotice && (
        <p className="mt-2.5 text-xs font-medium text-[#636366]">{syncNotice}</p>
      )}
    </div>
  );
}
