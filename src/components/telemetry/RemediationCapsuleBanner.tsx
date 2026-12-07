"use client";

import { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Sparkles,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  CheckCircle2,
  XCircle,
  HelpCircle,
} from "lucide-react";
import { normalizeInlineLatexSymbols } from "@/lib/rich-text";

export interface RemediationQuickCheckOption {
  id: string;
  text: string;
}

export interface RemediationQuickCheckQuestion {
  id?: string;
  prompt: string;
  options: RemediationQuickCheckOption[];
  correctOptionId: string;
  explanation?: string;
}

export interface RemediationCapsuleBannerItem {
  id: string;
  title: string;
  explanationMarkdown: string;
  workedAnalogy: string;
  quickCheckJson?: string | RemediationQuickCheckQuestion[];
  quickCheck?: RemediationQuickCheckQuestion[];
  triggerFrictionPct: number;
}

export interface RemediationCapsuleBannerProps {
  capsule: RemediationCapsuleBannerItem;
  defaultExpanded?: boolean;
}

function parseQuickCheckQuestions(
  raw: string | RemediationQuickCheckQuestion[] | null | undefined
): RemediationQuickCheckQuestion[] {
  if (!raw) return [];
  let source: unknown = raw;
  if (typeof raw === "string") {
    try {
      source = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(source)) return [];

  const questions: RemediationQuickCheckQuestion[] = [];
  source.forEach((item, idx) => {
    if (!item || typeof item !== "object") return;
    const rec = item as Record<string, unknown>;
    const prompt = typeof rec.prompt === "string" ? rec.prompt.trim() : "";
    const correctOptionId =
      typeof rec.correctOptionId === "string" ? rec.correctOptionId.trim() : "";
    const explanation =
      typeof rec.explanation === "string" ? rec.explanation.trim() : "";
    const rawOpts = Array.isArray(rec.options) ? rec.options : [];
    const options: RemediationQuickCheckOption[] = rawOpts
      .map((opt, optIdx) => {
        if (typeof opt === "string" && opt.trim()) {
          return { id: `opt-${optIdx + 1}`, text: opt.trim() };
        }
        if (opt && typeof opt === "object") {
          const optRec = opt as Record<string, unknown>;
          const text = typeof optRec.text === "string" ? optRec.text.trim() : "";
          const id =
            typeof optRec.id === "string" && optRec.id.trim()
              ? optRec.id.trim()
              : `opt-${optIdx + 1}`;
          if (text) return { id, text };
        }
        return null;
      })
      .filter((opt): opt is RemediationQuickCheckOption => opt !== null);

    if (prompt && options.length >= 2 && correctOptionId) {
      questions.push({
        id: typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `qc-${idx + 1}`,
        prompt,
        options,
        correctOptionId,
        explanation,
      });
    }
  });

  return questions.slice(0, 4);
}

export function RemediationCapsuleBanner({
  capsule,
  defaultExpanded = false,
}: RemediationCapsuleBannerProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});

  const questions = useMemo(
    () => parseQuickCheckQuestions(capsule.quickCheck ?? capsule.quickCheckJson),
    [capsule.quickCheck, capsule.quickCheckJson]
  );

  const normalizedExplanation = useMemo(
    () => normalizeInlineLatexSymbols(capsule.explanationMarkdown || ""),
    [capsule.explanationMarkdown]
  );

  const frictionRounded = Math.max(0, Math.round(Number(capsule.triggerFrictionPct) || 0));

  return (
    <section
      aria-label="Cápsula de Nivelación"
      className="rounded-3xl border border-[#DDD6FE] bg-white p-4 shadow-sm transition-colors sm:p-5 dark:border-purple-500/30"
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex min-h-[44px] w-full items-center justify-between gap-3 text-left"
      >
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#F5F3FF] text-[#6D28D9] dark:bg-purple-500/20 dark:text-purple-300">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#6D28D9] dark:text-purple-300">
                Cápsula de Nivelación · Refuerzo del grupo
              </span>
              {frictionRounded > 0 && (
                <span className="rounded-full bg-[#F5F3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#6D28D9] dark:bg-purple-500/20 dark:text-purple-200">
                  {frictionRounded}% pidió repaso
                </span>
              )}
            </div>
            <h3 className="mt-1 break-words text-base font-bold text-[#1C1C1E]">
              {capsule.title}
            </h3>
          </div>
        </div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F2F2F7] text-[#3A3A3C]">
          {expanded ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
        </span>
      </button>

      {expanded && (
        <div className="mt-4 space-y-4 border-t border-black/5 pt-4">
          {normalizedExplanation && (
            <div className="prose prose-sm max-w-none break-words text-sm leading-relaxed text-[#1C1C1E]">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {normalizedExplanation}
              </ReactMarkdown>
            </div>
          )}

          {capsule.workedAnalogy && (
            <div className="rounded-2xl border border-amber-200/80 bg-amber-50 p-3.5 sm:p-4 dark:border-amber-500/30">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#B25E00] dark:text-amber-300">
                <Lightbulb className="h-4 w-4 shrink-0" />
                <span>Ejemplo cotidiano para aterrizarlo</span>
              </div>
              <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#1C1C1E]">
                {capsule.workedAnalogy}
              </p>
            </div>
          )}

          {questions.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#636366]">
                <HelpCircle className="h-4 w-4 shrink-0 text-[#007AFF]" />
                <span>Comprueba en 1 minuto ({questions.length} preguntas)</span>
              </div>

              <div className="grid grid-cols-1 gap-3">
                {questions.map((q, qIdx) => {
                  const qKey = q.id || `q-${qIdx}`;
                  const selectedId = selectedAnswers[qKey];
                  const isAnswered = Boolean(selectedId);
                  const isCorrect = selectedId === q.correctOptionId;

                  return (
                    <div
                      key={qKey}
                      className="rounded-2xl border border-black/10 bg-[#F2F2F7] p-3.5"
                    >
                      <p className="break-words text-sm font-semibold text-[#1C1C1E]">
                        {qIdx + 1}. {q.prompt}
                      </p>

                      <div className="mt-2.5 grid grid-cols-1 gap-2">
                        {q.options.map((opt) => {
                          const isSelected = selectedId === opt.id;
                          const isRightOption = opt.id === q.correctOptionId;

                          let btnStyle =
                            "border-black/10 bg-white text-[#1C1C1E] hover:bg-black/5";
                          if (isAnswered) {
                            if (isRightOption) {
                              btnStyle =
                                "border-emerald-300 bg-emerald-50 text-[#248A3D] dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300";
                            } else if (isSelected) {
                              btnStyle =
                                "border-red-300 bg-red-50 text-[#D70015] dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300";
                            } else {
                              btnStyle = "border-black/5 bg-white/70 text-[#8E8E93]";
                            }
                          }

                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setSelectedAnswers((prev) => ({
                                  ...prev,
                                  [qKey]: opt.id,
                                }))
                              }
                              className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors ${btnStyle}`}
                            >
                              <span className="min-w-0 flex-1 break-words">{opt.text}</span>
                              {isAnswered && isRightOption && (
                                <CheckCircle2 className="h-4 w-4 shrink-0" />
                              )}
                              {isAnswered && isSelected && !isRightOption && (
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
                            {isCorrect ? "¡Bien! " : "Ojo con esto: "}
                          </span>
                          <span>
                            {q.explanation ||
                              (isCorrect
                                ? "Acertaste el concepto base."
                                : "Revisa la explicación y vuelve a intentarlo.")}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
