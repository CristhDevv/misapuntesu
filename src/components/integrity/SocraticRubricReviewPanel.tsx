"use client";

import { useState } from "react";
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  HelpCircle,
  AlertCircle,
} from "lucide-react";
import { auditDraftAgainstRubricAction } from "@/server/rubric-audit-actions";

export interface SocraticCriterionResultItem {
  criterionId: string;
  criterionTitle?: string;
  status: "CUMPLIDO" | "PARCIAL" | "FALTANTE" | string;
  gapExplanation?: string;
  hint?: string;
  guidingQuestion?: string;
  socraticQuestion?: string;
}

export interface SocraticReviewViewItem {
  id: string;
  attemptNumber: number;
  createdAt?: string | Date;
  overallStatus?: string;
  priorityGap?: string;
  summaryFeedback: string;
  criteriaResults: SocraticCriterionResultItem[];
}

export interface SocraticRubricReviewPanelProps {
  taskId: string;
  hasDraft: boolean;
  initialReviews?: SocraticReviewViewItem[];
  quotaRemaining?: number;
  maxQuota?: number;
  onReviewCompleted?: (
    review: SocraticReviewViewItem,
    quotaRemaining: number
  ) => void;
}

function normalizeStatusBadge(raw: string): {
  key: "CUMPLIDO" | "PARCIAL" | "FALTANTE";
  label: string;
  cls: string;
} {
  const upper = raw.trim().toUpperCase();
  if (upper === "CUMPLIDO") {
    return {
      key: "CUMPLIDO",
      label: "Cumplido",
      cls: "border-emerald-200 bg-emerald-50 text-[#248A3D] dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300",
    };
  }
  if (upper === "PARCIAL") {
    return {
      key: "PARCIAL",
      label: "Parcial",
      cls: "border-amber-200 bg-amber-50 text-[#B25E00] dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300",
    };
  }
  return {
    key: "FALTANTE",
    label: "Faltante",
    cls: "border-red-200 bg-red-50 text-[#D70015] dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300",
  };
}

export function SocraticRubricReviewPanel({
  taskId,
  hasDraft,
  initialReviews = [],
  quotaRemaining = 3,
  maxQuota = 3,
  onReviewCompleted,
}: SocraticRubricReviewPanelProps) {
  const [reviews, setReviews] = useState<SocraticReviewViewItem[]>(initialReviews);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [remaining, setRemaining] = useState(quotaRemaining);
  const [totalQuota, setTotalQuota] = useState(maxQuota);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dedupedNotice, setDedupedNotice] = useState<string | null>(null);

  const activeReview = reviews[selectedIdx] ?? reviews[0] ?? null;

  const handleRunAudit = async () => {
    if (loading || !hasDraft) return;
    setLoading(true);
    setErrorMsg(null);
    setDedupedNotice(null);

    try {
      const res = await auditDraftAgainstRubricAction({ taskId });
      if (!res?.success || !res.data) {
        throw new Error(
          res && !res.success ? res.error : "No se pudo auditar tu borrador."
        );
      }

      const nextReview: SocraticReviewViewItem = res.data.review;
      const nextRemaining = res.data.quota.remainingReviews;
      const nextMax = res.data.quota.maxReviews;

      setRemaining(nextRemaining);
      setTotalQuota(nextMax);
      setReviews((prev) => {
        const exists = prev.some((r) => r.id === nextReview.id);
        if (exists) {
          return prev.map((r) => (r.id === nextReview.id ? nextReview : r));
        }
        return [nextReview, ...prev];
      });
      setSelectedIdx(0);

      if (res.data.deduplicated) {
        setDedupedNotice(
          "Tu borrador no cambió desde la última revisión; mostramos el resultado sin descontar tu cupo."
        );
      }

      onReviewCompleted?.(nextReview, nextRemaining);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : "No se pudo completar la auditoría con la rúbrica."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      aria-label="Revisión guiada contra la rúbrica"
      className="rounded-3xl border border-black/10 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-base font-bold text-[#1C1C1E]">
            Auditoría Socrática con la Rúbrica
          </h4>
          <p className="mt-0.5 text-xs text-[#636366]">
            Revisa qué criterios ya cumples y qué te falta mejorar, con preguntas guía (sin reescribir tu trabajo).
          </p>
        </div>

        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            remaining > 0
              ? "bg-blue-50 text-[#007AFF] dark:bg-blue-500/15 dark:text-blue-300"
              : "bg-red-50 text-[#D70015] dark:bg-red-500/15 dark:text-red-300"
          }`}
        >
          Te quedan {remaining} de {totalQuota} revisiones
        </span>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleRunAudit}
          disabled={loading || !hasDraft || (remaining <= 0 && reviews.length === 0)}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl bg-[#1C1C1E] px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#0A84FF]"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4 shrink-0" />
          )}
          <span>
            {loading ? "Analizando tu borrador..." : "Auditar mi borrador contra la rúbrica"}
          </span>
        </button>

        {!hasDraft && (
          <span className="text-xs font-medium text-[#636366]">
            Primero escribe y guarda tu borrador para poder revisarlo.
          </span>
        )}
      </div>

      {dedupedNotice && (
        <div className="mt-3 rounded-xl bg-blue-50 px-3 py-2 text-xs font-medium text-[#007AFF] dark:bg-blue-500/15 dark:text-blue-300">
          {dedupedNotice}
        </div>
      )}

      {errorMsg && (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-[#D70015] dark:bg-red-500/15 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {reviews.length > 1 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {reviews.map((rev, idx) => (
            <button
              key={rev.id}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              className={`min-h-[40px] rounded-xl px-3 py-1 text-xs font-semibold transition-colors ${
                selectedIdx === idx
                  ? "bg-[#1C1C1E] text-white dark:bg-[#0A84FF]"
                  : "bg-[#F2F2F7] text-[#3A3A3C] hover:bg-black/5"
              }`}
            >
              Revisión #{rev.attemptNumber}
            </button>
          ))}
        </div>
      )}

      {activeReview && (
        <div className="mt-4 space-y-3 border-t border-black/5 pt-4">
          {activeReview.summaryFeedback && (
            <div className="rounded-2xl bg-[#F2F2F7] p-3.5 text-sm leading-relaxed text-[#1C1C1E]">
              <p className="font-semibold">Resumen de tu borrador</p>
              <p className="mt-1 break-words text-xs leading-relaxed text-[#3A3A3C]">
                {activeReview.summaryFeedback}
              </p>
              {activeReview.priorityGap && (
                <p className="mt-2 break-words text-xs font-semibold text-[#B25E00] dark:text-amber-300">
                  Prioridad ahora: {activeReview.priorityGap}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3">
            {activeReview.criteriaResults.map((item, idx) => {
              const badge = normalizeStatusBadge(item.status);
              const explanation = item.gapExplanation || item.hint || "";
              const question = item.guidingQuestion || item.socraticQuestion || "";

              return (
                <div
                  key={`${item.criterionId}-${idx}`}
                  className="rounded-2xl border border-black/10 bg-white p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h5 className="min-w-0 flex-1 break-words text-sm font-bold text-[#1C1C1E]">
                      {item.criterionTitle || `Criterio ${idx + 1}`}
                    </h5>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.cls}`}
                    >
                      {badge.key === "CUMPLIDO" && (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      )}
                      {badge.key === "PARCIAL" && (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      )}
                      {badge.key === "FALTANTE" && (
                        <XCircle className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{badge.label}</span>
                    </span>
                  </div>

                  {explanation && (
                    <p className="mt-2 break-words text-xs leading-relaxed text-[#3A3A3C]">
                      {explanation}
                    </p>
                  )}

                  {question && (
                    <div className="mt-2.5 flex items-start gap-2 rounded-xl bg-[#F2F2F7] p-2.5 text-xs leading-relaxed text-[#1C1C1E]">
                      <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#007AFF]" />
                      <span className="min-w-0 flex-1 break-words font-medium">
                        {question}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
