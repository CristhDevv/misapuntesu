"use client";

import { useMemo, useState } from "react";
import {
  Flame,
  ShieldAlert,
  Sparkles,
  CheckCircle2,
  Loader2,
  Clock,
  AlertCircle,
  Layers,
  ClipboardCheck,
} from "lucide-react";
import {
  evaluateRemediationThresholdAction,
  type CohortFrictionHeatmapData,
  type CohortFrictionRubricRow,
  type CohortFrictionSubtopicRow,
} from "@/server/telemetry-actions";

export interface CohortFrictionHeatmapViewProps {
  cohortId: string;
  cohortName: string;
  initialData: CohortFrictionHeatmapData;
}

type HeatmapFilter = "ALL" | "SUBTOPIC" | "RUBRIC_CRITERION";

type NormalizedHeatmapRow =
  | {
      kind: "SUBTOPIC";
      rowKey: string;
      title: string;
      subtitle: string;
      frictionPct: number;
      uniqueAffectedCount: number;
      thresholdExceeded: boolean;
      isSuppressed: boolean;
      subtopic: CohortFrictionSubtopicRow;
    }
  | {
      kind: "RUBRIC_CRITERION";
      rowKey: string;
      title: string;
      subtitle: string;
      frictionPct: number;
      uniqueAffectedCount: number;
      thresholdExceeded: boolean;
      isSuppressed: boolean;
      rubric: CohortFrictionRubricRow;
    };

export function CohortFrictionHeatmapView({
  cohortId,
  cohortName,
  initialData,
}: CohortFrictionHeatmapViewProps) {
  const [data, setData] = useState<CohortFrictionHeatmapData>(initialData);
  const [filter, setFilter] = useState<HeatmapFilter>("ALL");
  const [generatingSubtopicId, setGeneratingSubtopicId] = useState<string | null>(
    null
  );
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const rankedRows = useMemo<NormalizedHeatmapRow[]>(() => {
    const subtopicRows: NormalizedHeatmapRow[] = (data.subtopics || []).map((st) => ({
      kind: "SUBTOPIC",
      rowKey: `subtopic:${st.subtopicId}`,
      title: st.title,
      subtitle: st.sessionTitle,
      frictionPct: st.frictionPct,
      uniqueAffectedCount: st.uniqueAffectedCount,
      thresholdExceeded: st.thresholdExceeded,
      isSuppressed: st.isGranularSignalSuppressed,
      subtopic: st,
    }));

    const rubricRows: NormalizedHeatmapRow[] = (data.rubricCriteria || []).map(
      (rc) => ({
        kind: "RUBRIC_CRITERION",
        rowKey: `rubric:${rc.taskId}:${rc.criterionId}`,
        title: rc.criterionTitle,
        subtitle: rc.taskTitle,
        frictionPct: rc.frictionPct,
        uniqueAffectedCount: rc.uniqueAffectedCount,
        thresholdExceeded: rc.thresholdExceeded,
        isSuppressed: rc.isGranularSignalSuppressed,
        rubric: rc,
      })
    );

    const combined =
      filter === "SUBTOPIC"
        ? subtopicRows
        : filter === "RUBRIC_CRITERION"
          ? rubricRows
          : [...subtopicRows, ...rubricRows];

    return combined.sort((a, b) => b.frictionPct - a.frictionPct);
  }, [data.subtopics, data.rubricCriteria, filter]);

  const handleGenerateCapsule = async (subtopic: CohortFrictionSubtopicRow) => {
    if (generatingSubtopicId) return;
    setGeneratingSubtopicId(subtopic.subtopicId);
    setErrorMsg(null);
    setActionMsg(null);

    try {
      const res = await evaluateRemediationThresholdAction({
        cohortId,
        subtopicId: subtopic.subtopicId,
        force: true,
      });

      if (!res?.success) {
        throw new Error(
          res && !res.success
            ? res.error
            : "No se pudo generar la Cápsula de Nivelación."
        );
      }

      const generatedCapsule = res.data.capsule;
      setData((prev) => ({
        ...prev,
        subtopics: prev.subtopics.map((item) =>
          item.subtopicId === subtopic.subtopicId
            ? {
                ...item,
                remediationCapsule: generatedCapsule
                  ? {
                      id: generatedCapsule.id,
                      title: generatedCapsule.title,
                      status: generatedCapsule.status,
                      generatedAt: generatedCapsule.generatedAt,
                    }
                  : item.remediationCapsule,
              }
            : item
        ),
      }));
      setActionMsg(`Cápsula de Nivelación lista para "${subtopic.title}".`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : "No se pudo generar la cápsula de refuerzo."
      );
    } finally {
      setGeneratingSubtopicId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-black/10 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-[#B25E00] dark:bg-amber-500/15 dark:text-amber-300">
              <Flame className="h-5 w-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#636366]">
                Termómetro académico del grupo
              </span>
              <h2 className="text-lg font-bold text-[#1C1C1E]">
                {cohortName || data.cohortName}
              </h2>
              <p className="mt-0.5 text-xs text-[#636366]">
                Subtemas de clase y criterios de rúbrica donde el grupo reporta mayor dificultad.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-[#F2F2F7] px-3 py-1 text-xs font-semibold text-[#3A3A3C]">
              {data.cohortActiveCount} estudiantes en el grupo
            </span>
            <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-[#B25E00] dark:bg-amber-500/15 dark:text-amber-300">
              Alerta desde {data.frictionThresholdPct}%
            </span>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-blue-200/80 bg-blue-50 p-3.5 text-xs leading-relaxed text-[#1C1C1E] dark:border-blue-500/30">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#007AFF] dark:text-blue-300" />
          <p className="min-w-0 flex-1">
            <span className="font-bold">Privacidad garantizada: </span>
            Todas las señales son 100% anónimas. Para evitar identificar estudiantes, las cifras solo se muestran cuando hay al menos {data.frictionMinSamples} participantes en el grupo y 3 señales en el tema.
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {(
            [
              { id: "ALL", label: "Todo" },
              { id: "SUBTOPIC", label: "Temas de clase" },
              { id: "RUBRIC_CRITERION", label: "Criterios de entregas" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[40px] rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                filter === tab.id
                  ? "bg-[#1C1C1E] text-white dark:bg-[#0A84FF]"
                  : "border border-black/10 bg-[#F2F2F7] text-[#3A3A3C] hover:bg-black/5"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {actionMsg && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-[#248A3D] dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{actionMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-[#D70015] dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!data.isCohortKAnonymous ? (
        <div className="rounded-3xl border border-black/10 bg-white p-6 text-center shadow-sm">
          <p className="text-sm font-semibold text-[#1C1C1E]">
            Aún no hay suficientes participantes para mostrar el mapa de dificultad
          </p>
          <p className="mt-1 text-xs text-[#636366]">
            Se requieren al menos {data.frictionMinSamples} estudiantes en el grupo para proteger el anonimato.
          </p>
        </div>
      ) : rankedRows.length === 0 ? (
        <div className="rounded-3xl border border-black/10 bg-white p-6 text-center shadow-sm">
          <p className="text-sm font-semibold text-[#1C1C1E]">
            Sin señales acumuladas por ahora
          </p>
          <p className="mt-1 text-xs text-[#636366]">
            Cuando el grupo use el botón &ldquo;Aquí me perdí&rdquo; o falle preguntas rápidas, verás aquí los puntos críticos.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {rankedRows.map((entry) => {
            const pct = Math.min(100, Math.max(0, Math.round(entry.frictionPct)));
            const isSubtopic = entry.kind === "SUBTOPIC";
            const capsule = isSubtopic ? entry.subtopic.remediationCapsule : null;
            const isGenerating =
              isSubtopic &&
              (generatingSubtopicId === entry.subtopic.subtopicId ||
                capsule?.status === "GENERATING");
            const isPublished = capsule?.status === "PUBLISHED";

            return (
              <article
                key={entry.rowKey}
                className="rounded-3xl border border-black/10 bg-white p-4 shadow-sm sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F2F7] px-2.5 py-0.5 text-[11px] font-semibold text-[#3A3A3C]">
                        {isSubtopic ? (
                          <Layers className="h-3 w-3 shrink-0" />
                        ) : (
                          <ClipboardCheck className="h-3 w-3 shrink-0" />
                        )}
                        <span>{isSubtopic ? "Subtema" : "Criterio de rúbrica"}</span>
                      </span>
                      {entry.subtitle && (
                        <span className="text-[11px] font-medium text-[#636366]">
                          {entry.subtitle}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1.5 break-words text-sm font-bold text-[#1C1C1E]">
                      {entry.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {entry.isSuppressed ? (
                      <span className="rounded-full bg-[#F2F2F7] px-3 py-1 text-xs font-semibold text-[#636366]">
                        Pocas señales (oculto por privacidad)
                      </span>
                    ) : (
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          entry.thresholdExceeded
                            ? "bg-red-50 text-[#D70015] dark:bg-red-500/15 dark:text-red-300"
                            : "bg-amber-50 text-[#B25E00] dark:bg-amber-500/15 dark:text-amber-300"
                        }`}
                      >
                        {pct}% · {entry.uniqueAffectedCount} estudiantes
                      </span>
                    )}
                  </div>
                </div>

                {!entry.isSuppressed && (
                  <>
                    <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#F2F2F7]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          entry.thresholdExceeded ? "bg-[#FF3B30]" : "bg-[#FF9F0A]"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    {isSubtopic && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-[#636366]">
                        <span>
                          &ldquo;Aquí me perdí&rdquo;:{" "}
                          <strong className="text-[#1C1C1E]">
                            {entry.subtopic.signalsByType.LOST_HERE}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          Fallos en repaso rápido:{" "}
                          <strong className="text-[#1C1C1E]">
                            {entry.subtopic.signalsByType.MICROCHECK_MISS}
                          </strong>
                        </span>
                      </div>
                    )}
                  </>
                )}

                {isSubtopic && (
                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {isPublished && capsule ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-[#248A3D] dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Cápsula publicada: {capsule.title}</span>
                        </span>
                      ) : isGenerating ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-50 px-3 py-1 text-xs font-semibold text-[#6D28D9] dark:bg-purple-500/15 dark:text-purple-300">
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          <span>Generando cápsula...</span>
                        </span>
                      ) : (
                        <span className="text-xs text-[#636366]">
                          {entry.thresholdExceeded
                            ? "Superó el umbral del grupo"
                            : "Por debajo del umbral automático"}
                        </span>
                      )}
                    </div>

                    {!isPublished && (
                      <button
                        type="button"
                        onClick={() => handleGenerateCapsule(entry.subtopic)}
                        disabled={isGenerating}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl bg-[#1C1C1E] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 active:scale-[0.98] disabled:opacity-60 dark:bg-[#0A84FF]"
                      >
                        {isGenerating ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>Generar Cápsula de Nivelación</span>
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
