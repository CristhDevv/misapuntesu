"use client";

import { useState } from "react";
import { CheckCircle2, AlertTriangle, Loader2, X, Trophy } from "lucide-react";
import type { SessionQuizQuestion } from "@/lib/sessions";
import { logSessionExamMistakeAction } from "@/server/actions";

interface SessionMiniExamModalProps {
  isOpen: boolean;
  onClose: () => void;
  sessionId: string;
  sessionTitle: string;
  loading: boolean;
  error: string | null;
  questions: SessionQuizQuestion[];
}

export function SessionMiniExamModal({
  isOpen,
  onClose,
  sessionId,
  sessionTitle,
  loading,
  error,
  questions,
}: SessionMiniExamModalProps) {
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [loggedIndices, setLoggedIndices] = useState<Record<number, boolean>>({});
  const [loggingIdx, setLoggingIdx] = useState<number | null>(null);

  if (!isOpen) return null;

  const answeredCount = Object.keys(answers).length;
  const correctCount = questions.reduce(
    (acc, q, idx) => (answers[idx] === q.correctIndex ? acc + 1 : acc),
    0
  );

  const handleLogMistake = async (idx: number, q: SessionQuizQuestion) => {
    const pickedIdx = answers[idx];
    if (pickedIdx === undefined) return;
    setLoggingIdx(idx);
    const res = await logSessionExamMistakeAction(sessionId, {
      conceptLabel: q.conceptLabel || sessionTitle,
      whatIAnswered: q.options[pickedIdx] || "Respuesta incorrecta",
      correctAnswer: q.options[q.correctIndex] || "",
      whyWrong: q.explanation,
    });
    setLoggingIdx(null);
    if (res.success) {
      setLoggedIndices((prev) => ({ ...prev, [idx]: true }));
    }
  };

  return (
    <div
      data-testid="session-mini-exam-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-black/45 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-2xl bg-white rounded-3xl p-5 sm:p-6 shadow-2xl border border-black/5 text-[#1C1C1E] flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-black/5">
          <div>
            <h3 className="text-base sm:text-lg font-bold">Mini-Parcial de la clase</h3>
            <p className="text-xs text-[#8E8E93] line-clamp-1">{sessionTitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-[#8E8E93] hover:bg-black/5"
            aria-label="Cerrar mini-parcial"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-4 space-y-5">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-[#8E8E93]">
              <Loader2 className="w-6 h-6 text-[#007AFF] animate-spin" />
              <span>Generando preguntas basadas en lo que explicó el profesor...</span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-2xl bg-red-50 text-xs text-[#FF3B30]">{error}</div>
          ) : (
            <>
              {answeredCount === questions.length && questions.length > 0 && (
                <div className="p-4 rounded-2xl bg-[#007AFF]/10 border border-[#007AFF]/20 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Trophy className="w-5 h-5 text-[#007AFF]" />
                    <div>
                      <p className="text-sm font-bold text-[#1C1C1E]">
                        Resultado: {correctCount} de {questions.length} correctas
                      </p>
                      <p className="text-xs text-[#3A3A3C]">
                        Los fallos los puedes guardar directo en Mis Errores para repasarlos.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {questions.map((q, idx) => {
                const picked = answers[idx];
                const isAnswered = picked !== undefined;
                const isRight = isAnswered && picked === q.correctIndex;
                return (
                  <div
                    key={idx}
                    className="p-4 rounded-2xl bg-[#F2F2F7]/70 border border-black/5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-[#1C1C1E]">
                        {idx + 1}. {q.question}
                      </p>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white text-[#8E8E93] shrink-0">
                        {q.conceptLabel}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {q.options.map((opt, optIdx) => {
                        const chosen = picked === optIdx;
                        const isCorrectOpt = optIdx === q.correctIndex;
                        let optCls =
                          "bg-white border-black/5 hover:border-[#007AFF]/40 text-[#1C1C1E]";
                        if (isAnswered) {
                          if (isCorrectOpt) {
                            optCls =
                              "bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold";
                          } else if (chosen) {
                            optCls =
                              "bg-red-50 border-red-300 text-red-900 font-semibold";
                          } else {
                            optCls = "bg-white/60 border-black/5 text-[#8E8E93]";
                          }
                        }
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={isAnswered}
                            onClick={() =>
                              setAnswers((prev) => ({ ...prev, [idx]: optIdx }))
                            }
                            className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm transition-colors ${optCls}`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>

                    {isAnswered && (
                      <div className="pt-1 space-y-2">
                        <p
                          className={`text-xs flex items-start gap-1.5 ${
                            isRight ? "text-emerald-700" : "text-[#3A3A3C]"
                          }`}
                        >
                          {isRight ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-[#FF9500] shrink-0 mt-0.5" />
                          )}
                          <span>{q.explanation}</span>
                        </p>

                        {!isRight && (
                          <button
                            type="button"
                            disabled={loggedIndices[idx] || loggingIdx === idx}
                            onClick={() => handleLogMistake(idx, q)}
                            className="px-3 py-1.5 rounded-xl bg-white border border-black/10 text-[11px] font-semibold text-[#FF3B30] hover:bg-red-50 disabled:opacity-60"
                          >
                            {loggedIndices[idx]
                              ? "✓ Guardado en Mis Errores"
                              : loggingIdx === idx
                              ? "Guardando..."
                              : "Guardar fallo en Mis Errores"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>

        <div className="pt-3 border-t border-black/5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 rounded-2xl bg-[#1C1C1E] text-white text-xs font-semibold"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
