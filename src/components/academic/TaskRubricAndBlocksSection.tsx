"use client";

import { useMemo, useState, useTransition } from "react";
import {
  Check,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Clock,
  FileEdit,
  Laptop,
  ListChecks,
  Sparkles,
} from "lucide-react";
import {
  estimateTotalSurvivalMinutes,
  parseRubricJson,
  parseSurvivalBlocksJson,
  type RubricCriterion,
  type SurvivalBlock,
  type SurvivalBlockMode,
} from "@/lib/academic/survival-blocks";
import { reinforceTopicInDailyDoseAction } from "@/server/career-actions";

export interface TaskRubricAndBlocksSectionProps {
  taskId: string;
  subjectId: string;
  cohortId?: string | null;
  rubricJson: string | RubricCriterion[] | null | undefined;
  survivalBlocksJson: string | SurvivalBlock[] | null | undefined;
  completedBlockIds?: string[];
  onToggleBlock?: (blockId: string) => void;
}

type BlockFilterMode = "ALL" | SurvivalBlockMode;

export function TaskRubricAndBlocksSection({
  taskId: _taskId,
  subjectId,
  cohortId: _cohortId = null,
  rubricJson,
  survivalBlocksJson,
  completedBlockIds = [],
  onToggleBlock,
}: TaskRubricAndBlocksSectionProps) {
  const [filterMode, setFilterMode] = useState<BlockFilterMode>("ALL");
  const [reinforcedKeys, setReinforcedKeys] = useState<Record<string, boolean>>({});
  const [, startReinforceTransition] = useTransition();

  const handleReinforceInDose = (
    key: string,
    title: string,
    plainExplanation: string
  ) => {
    if (reinforcedKeys[key]) return;
    setReinforcedKeys((prev) => ({ ...prev, [key]: true }));
    startReinforceTransition(async () => {
      const res = await reinforceTopicInDailyDoseAction({
        subjectId,
        title,
        plainExplanation,
      }).catch(() => null);
      if (!res?.success) {
        setReinforcedKeys((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
    });
  };

  const criteria = useMemo(() => {
    if (Array.isArray(rubricJson)) return rubricJson;
    return parseRubricJson(rubricJson);
  }, [rubricJson]);

  const blocks = useMemo(() => {
    if (Array.isArray(survivalBlocksJson)) return survivalBlocksJson;
    return parseSurvivalBlocksJson(survivalBlocksJson);
  }, [survivalBlocksJson]);

  const filteredBlocks = useMemo(() => {
    if (filterMode === "ALL") return blocks;
    return blocks.filter((b) => b.mode === filterMode);
  }, [blocks, filterMode]);

  const totalMinutes = useMemo(() => estimateTotalSurvivalMinutes(blocks), [blocks]);

  if (criteria.length === 0 && blocks.length === 0) {
    return null;
  }

  return (
    <div className="space-y-5">
      {criteria.length > 0 && (
        <section aria-label="Qué te van a calificar" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 shrink-0 text-[#007AFF]" />
              <h4 className="text-sm font-bold text-[#1C1C1E]">
                ¿Qué te van a calificar?
              </h4>
            </div>
            <span className="rounded-full bg-[#F2F2F7] px-2.5 py-0.5 text-xs font-semibold text-[#636366]">
              {criteria.length} {criteria.length === 1 ? "criterio" : "criterios"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {criteria.map((crit) => (
              <div
                key={crit.id}
                className="rounded-2xl border border-black/10 bg-white p-3.5 shadow-sm sm:p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h5 className="min-w-0 flex-1 break-words text-sm font-bold text-[#1C1C1E]">
                    {crit.title}
                  </h5>
                  {crit.weightPct > 0 && (
                    <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-[#007AFF] dark:bg-blue-500/15 dark:text-blue-300">
                      {crit.weightPct}% de la nota
                    </span>
                  )}
                </div>

                {crit.plainMeaning && (
                  <p className="mt-1.5 break-words text-sm leading-relaxed text-[#3A3A3C]">
                    {crit.plainMeaning}
                  </p>
                )}

                {crit.mustHaveChecklist.length > 0 && (
                  <ul className="mt-2.5 space-y-1.5 border-t border-black/5 pt-2.5">
                    {crit.mustHaveChecklist.map((item, idx) => (
                      <li
                        key={`${crit.id}-item-${idx}`}
                        className="flex items-start gap-2 text-xs leading-relaxed text-[#3A3A3C]"
                      >
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#007AFF]" />
                        <span className="min-w-0 flex-1 break-words">{item}</span>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-end">
                  {(() => {
                    const key = `crit-${crit.id}`;
                    const isAdded = Boolean(reinforcedKeys[key]);
                    return (
                      <button
                        type="button"
                        onClick={() =>
                          handleReinforceInDose(
                            key,
                            crit.title,
                            crit.plainMeaning ||
                              crit.mustHaveChecklist.join(" · ") ||
                              crit.title
                          )
                        }
                        className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all active:scale-95 ${
                          isAdded
                            ? "bg-emerald-50 text-[#248A3D] border border-emerald-200"
                            : "bg-[#F2F2F7] text-[#007AFF] hover:bg-[#007AFF]/10 border border-black/5"
                        }`}
                      >
                        {isAdded ? (
                          <Check className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>
                          {isAdded
                            ? "✓ Agregado a tu Dosis"
                            : "Reforzar en Dosis Diaria"}
                        </span>
                      </button>
                    );
                  })()}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {blocks.length > 0 && (
        <section aria-label="Bloques cortos para avanzar" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 shrink-0 text-[#007AFF]" />
              <h4 className="text-sm font-bold text-[#1C1C1E]">
                Bloques cortos de avance (15–30 min)
              </h4>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F2F7] px-2.5 py-0.5 text-xs font-semibold text-[#636366]">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>~{totalMinutes} min en total</span>
            </span>
          </div>

          <div
            role="group"
            aria-label="Filtrar bloques por modalidad"
            className="flex flex-wrap items-center gap-2"
          >
            {(
              [
                { id: "ALL", label: "Todos" },
                { id: "OFFLINE_PAPEL", label: "En papel (sin luz)" },
                { id: "ONLINE_PC", label: "Con PC" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`min-h-[40px] rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  filterMode === tab.id
                    ? "bg-[#1C1C1E] text-white dark:bg-[#0A84FF]"
                    : "border border-black/10 bg-[#F2F2F7] text-[#3A3A3C] hover:bg-black/5"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {filteredBlocks.length === 0 ? (
            <div className="rounded-2xl border border-black/10 bg-[#F2F2F7] p-4 text-center text-xs font-medium text-[#636366]">
              No hay bloques en esta modalidad para esta entrega.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {filteredBlocks.map((block) => {
                const isDone = completedBlockIds.includes(block.id);
                const isPaper = block.mode === "OFFLINE_PAPEL";

                return (
                  <div
                    key={block.id}
                    className={`rounded-2xl border p-3.5 transition-colors sm:p-4 ${
                      isDone
                        ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-500/30 dark:bg-emerald-500/10"
                        : "border-black/10 bg-white shadow-sm"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleBlock?.(block.id)}
                        disabled={!onToggleBlock}
                        className="flex min-h-[44px] min-w-0 flex-1 items-start gap-2.5 text-left disabled:cursor-default"
                      >
                        {isDone ? (
                          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#248A3D] dark:text-emerald-400" />
                        ) : (
                          <Circle className="mt-0.5 h-5 w-5 shrink-0 text-[#8E8E93]" />
                        )}
                        <span
                          className={`min-w-0 flex-1 break-words text-sm font-bold ${
                            isDone ? "text-[#636366] line-through" : "text-[#1C1C1E]"
                          }`}
                        >
                          {block.title}
                        </span>
                      </button>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[#F2F2F7] px-2.5 py-1 text-[11px] font-semibold text-[#3A3A3C]">
                          {block.minutes} min
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                            isPaper
                              ? "bg-amber-50 text-[#B25E00] dark:bg-amber-500/15 dark:text-amber-300"
                              : "bg-blue-50 text-[#007AFF] dark:bg-blue-500/15 dark:text-blue-300"
                          }`}
                        >
                          {isPaper ? (
                            <FileEdit className="h-3 w-3 shrink-0" />
                          ) : (
                            <Laptop className="h-3 w-3 shrink-0" />
                          )}
                          <span>{isPaper ? "En papel" : "Con PC"}</span>
                        </span>
                      </div>
                    </div>

                    {block.materials.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-7">
                        <span className="text-[11px] font-semibold text-[#636366]">
                          Necesitas:
                        </span>
                        {block.materials.map((mat, idx) => (
                          <span
                            key={`${block.id}-mat-${idx}`}
                            className="rounded-lg bg-[#F2F2F7] px-2 py-0.5 text-[11px] text-[#3A3A3C]"
                          >
                            {mat}
                          </span>
                        ))}
                      </div>
                    )}

                    {block.checklist.length > 0 && (
                      <ul className="mt-2.5 space-y-1 pl-7">
                        {block.checklist.map((step, idx) => (
                          <li
                            key={`${block.id}-chk-${idx}`}
                            className="flex items-start gap-2 text-xs leading-relaxed text-[#3A3A3C]"
                          >
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#8E8E93]" />
                            <span className="min-w-0 flex-1 break-words">{step}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-end pl-7">
                      {(() => {
                        const key = `block-${block.id}`;
                        const isAdded = Boolean(reinforcedKeys[key]);
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              handleReinforceInDose(
                                key,
                                block.title,
                                block.checklist.join(" · ") || block.title
                              )
                            }
                            className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all active:scale-95 ${
                              isAdded
                                ? "bg-emerald-50 text-[#248A3D] border border-emerald-200"
                                : "bg-[#F2F2F7] text-[#007AFF] hover:bg-[#007AFF]/10 border border-black/5"
                            }`}
                          >
                            {isAdded ? (
                              <Check className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <Sparkles className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span>
                              {isAdded
                                ? "✓ Agregado a tu Dosis"
                                : "Reforzar en Dosis Diaria"}
                            </span>
                          </button>
                        );
                      })()}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
