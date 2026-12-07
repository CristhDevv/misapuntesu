"use client";

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Users,
  CheckCircle2,
  AlertTriangle,
  Lightbulb,
  RefreshCw,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { normalizeInlineLatexSymbols } from "@/lib/rich-text";
import { generateTaskGroupSynthesisAction } from "@/server/antiplagiarism-actions";

export interface AnonymousSynthesisViewData {
  sourceDraftCount: number;
  commonApproaches: string[];
  commonMistakes: string[];
  analogousExampleMarkdown: string;
  synthesisMarkdown: string;
}

export interface AnonymousSynthesisBoardProps {
  taskId: string;
  canManage?: boolean;
  initialSynthesis?: AnonymousSynthesisViewData | null;
}

export function AnonymousSynthesisBoard({
  taskId,
  canManage = false,
  initialSynthesis = null,
}: AnonymousSynthesisBoardProps) {
  const [synthesis, setSynthesis] = useState<AnonymousSynthesisViewData | null>(
    initialSynthesis
  );
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleRefreshSynthesis = async () => {
    if (loading) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await generateTaskGroupSynthesisAction({ taskId });
      if (!res?.success || !res.data) {
        throw new Error(
          res && !res.success
            ? res.error
            : "Aún no se pudo generar la síntesis del grupo."
        );
      }
      setSynthesis(res.data.synthesis);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : "No se pudo actualizar la síntesis anónima."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      aria-label="Síntesis anónima del grupo"
      className="rounded-3xl border border-black/10 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-[#007AFF] dark:bg-indigo-500/15 dark:text-indigo-300">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h4 className="text-base font-bold text-[#1C1C1E]">
              Síntesis anónima del grupo
            </h4>
            <p className="mt-0.5 text-xs text-[#636366]">
              Patrones generales del curso para orientarte, sin nombres ni textos literales de compañeros.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {synthesis && (
            <span className="rounded-full bg-[#F2F2F7] px-3 py-1 text-xs font-semibold text-[#3A3A3C]">
              {synthesis.sourceDraftCount} borradores analizados
            </span>
          )}
          {canManage && (
            <button
              type="button"
              onClick={handleRefreshSynthesis}
              disabled={loading}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-black/10 bg-[#F2F2F7] px-3 py-1.5 text-xs font-semibold text-[#1C1C1E] hover:bg-black/5 disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{synthesis ? "Actualizar síntesis" : "Generar síntesis"}</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-[#D70015] dark:bg-red-500/15 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!synthesis ? (
        <div className="mt-4 rounded-2xl border border-black/5 bg-[#F2F2F7] p-4 text-xs leading-relaxed text-[#636366]">
          Cuando varios compañeros guarden sus borradores, aquí verás los enfoques válidos más comunes, errores frecuentes y un ejemplo diferente para inspirarte sin copiar.
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {synthesis.synthesisMarkdown && (
            <div className="prose prose-sm max-w-none break-words rounded-2xl bg-[#F2F2F7] p-3.5 text-sm leading-relaxed text-[#1C1C1E]">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {normalizeInlineLatexSymbols(synthesis.synthesisMarkdown)}
              </ReactMarkdown>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {synthesis.commonApproaches.length > 0 && (
              <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50 p-3.5 dark:border-emerald-500/30">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#248A3D] dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Enfoques que funcionan</span>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {synthesis.commonApproaches.map((item, idx) => (
                    <li
                      key={`approach-${idx}`}
                      className="flex items-start gap-2 text-xs leading-relaxed text-[#1C1C1E]"
                    >
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#248A3D] dark:bg-emerald-400" />
                      <span className="min-w-0 flex-1 break-words">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {synthesis.commonMistakes.length > 0 && (
              <div className="rounded-2xl border border-amber-200/80 bg-amber-50 p-3.5 dark:border-amber-500/30">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#B25E00] dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Errores frecuentes a evitar</span>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {synthesis.commonMistakes.map((item, idx) => (
                    <li
                      key={`mistake-${idx}`}
                      className="flex items-start gap-2 text-xs leading-relaxed text-[#1C1C1E]"
                    >
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B25E00] dark:bg-amber-400" />
                      <span className="min-w-0 flex-1 break-words">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {synthesis.analogousExampleMarkdown && (
            <div className="rounded-2xl border border-blue-200/80 bg-blue-50 p-3.5 dark:border-blue-500/30">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#007AFF] dark:text-blue-300">
                <Lightbulb className="h-4 w-4 shrink-0" />
                <span>Ejemplo parecido (otro caso)</span>
              </div>
              <div className="prose prose-sm mt-2 max-w-none break-words text-xs leading-relaxed text-[#1C1C1E]">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {normalizeInlineLatexSymbols(synthesis.analogousExampleMarkdown)}
                </ReactMarkdown>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
