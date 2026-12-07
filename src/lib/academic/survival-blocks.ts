import { z } from "zod";

export const SURVIVAL_BLOCK_MODES = ["OFFLINE_PAPEL", "ONLINE_PC"] as const;
export type SurvivalBlockMode = (typeof SURVIVAL_BLOCK_MODES)[number];

export const MIN_SURVIVAL_BLOCK_MINUTES = 15;
export const MAX_SURVIVAL_BLOCK_MINUTES = 30;
export const DEFAULT_SURVIVAL_BLOCK_MINUTES = 20;

export interface RubricCriterion {
  id: string;
  title: string;
  weightPct: number;
  plainMeaning: string;
  mustHaveChecklist: string[];
}

export interface SurvivalBlock {
  id: string;
  title: string;
  minutes: number;
  mode: SurvivalBlockMode;
  materials: string[];
  checklist: string[];
  criterionIds: string[];
}

export const rubricCriterionSchema = z.object({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(200),
  weightPct: z.coerce.number().min(0).max(100).default(0),
  plainMeaning: z.string().trim().max(1000).default(""),
  mustHaveChecklist: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
});

export const rubricCriteriaListSchema = z.array(rubricCriterionSchema).max(30);

export const survivalBlockSchema = z.object({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(200),
  minutes: z.coerce
    .number()
    .int()
    .min(MIN_SURVIVAL_BLOCK_MINUTES)
    .max(MAX_SURVIVAL_BLOCK_MINUTES)
    .default(DEFAULT_SURVIVAL_BLOCK_MINUTES),
  mode: z.enum(SURVIVAL_BLOCK_MODES).default("ONLINE_PC"),
  materials: z.array(z.string().trim().min(1).max(200)).max(15).default([]),
  checklist: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  criterionIds: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
});

export const survivalBlocksListSchema = z.array(survivalBlockSchema).max(30);

export function normalizeSurvivalBlockMode(raw: unknown): SurvivalBlockMode {
  if (typeof raw === "string") {
    const normalized = raw.trim().toUpperCase();
    if (normalized === "OFFLINE_PAPEL" || normalized === "OFFLINE" || normalized === "PAPEL") {
      return "OFFLINE_PAPEL";
    }
  }
  return "ONLINE_PC";
}

export function clampSurvivalMinutes(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_SURVIVAL_BLOCK_MINUTES;
  const rounded = Math.round(num);
  return Math.min(MAX_SURVIVAL_BLOCK_MINUTES, Math.max(MIN_SURVIVAL_BLOCK_MINUTES, rounded));
}

function normalizeStringArray(raw: unknown, maxItems = 20): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
}

/**
 * Parses `TaskAssignment.rubricJson` defensively into normalized `RubricCriterion[]`.
 */
export function parseRubricJson(raw: string | null | undefined): RubricCriterion[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const results: RubricCriterion[] = [];
    parsed.forEach((item, idx) => {
      if (!item || typeof item !== "object") return;
      const rec = item as Record<string, unknown>;
      const title = typeof rec.title === "string" ? rec.title.trim() : "";
      if (!title) return;
      const id =
        typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `crit-${idx + 1}`;
      const rawWeight = Number(rec.weightPct);
      const weightPct = Number.isFinite(rawWeight)
        ? Math.min(100, Math.max(0, Math.round(rawWeight * 10) / 10))
        : 0;
      const plainMeaning =
        typeof rec.plainMeaning === "string" ? rec.plainMeaning.trim() : "";
      const mustHaveChecklist = normalizeStringArray(rec.mustHaveChecklist);
      results.push({
        id,
        title,
        weightPct,
        plainMeaning,
        mustHaveChecklist,
      });
    });
    return results;
  } catch {
    return [];
  }
}

export function serializeRubricJson(criteria: RubricCriterion[]): string {
  const parsed = rubricCriteriaListSchema.parse(criteria);
  return JSON.stringify(parsed);
}

/**
 * Parses `TaskAssignment.survivalBlocksJson` defensively into normalized `SurvivalBlock[]`.
 */
export function parseSurvivalBlocksJson(raw: string | null | undefined): SurvivalBlock[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const results: SurvivalBlock[] = [];
    parsed.forEach((item, idx) => {
      if (!item || typeof item !== "object") return;
      const rec = item as Record<string, unknown>;
      const title = typeof rec.title === "string" ? rec.title.trim() : "";
      if (!title) return;
      const id =
        typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `block-${idx + 1}`;
      results.push({
        id,
        title,
        minutes: clampSurvivalMinutes(rec.minutes),
        mode: normalizeSurvivalBlockMode(rec.mode),
        materials: normalizeStringArray(rec.materials, 15),
        checklist: normalizeStringArray(rec.checklist, 20),
        criterionIds: normalizeStringArray(rec.criterionIds, 20),
      });
    });
    return results;
  } catch {
    return [];
  }
}

export function serializeSurvivalBlocksJson(blocks: SurvivalBlock[]): string {
  const normalized = blocks.map((b, idx) => ({
    ...b,
    id: b.id?.trim() || `block-${idx + 1}`,
    minutes: clampSurvivalMinutes(b.minutes),
    mode: normalizeSurvivalBlockMode(b.mode),
  }));
  const parsed = survivalBlocksListSchema.parse(normalized);
  return JSON.stringify(parsed);
}

export function estimateTotalSurvivalMinutes(blocks: SurvivalBlock[]): number {
  return blocks.reduce((acc, b) => acc + clampSurvivalMinutes(b.minutes), 0);
}
