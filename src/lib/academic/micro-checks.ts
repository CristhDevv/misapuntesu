import { z } from "zod";

export interface MicroCheckOption {
  id: string;
  text: string;
}

export interface MicroCheckViewItem {
  id: string;
  subtopicId: string;
  externalKey: string | null;
  orderIndex: number;
  prompt: string;
  options: MicroCheckOption[];
  correctOptionId: string;
  explanation: string;
}

export interface SessionSubtopicViewItem {
  id: string;
  sessionId: string;
  subjectId: string;
  cohortId: string | null;
  studyTopicId: string | null;
  externalKey: string | null;
  orderIndex: number;
  title: string;
  plainSummary: string;
  keyTakeaways: string[];
  startSeconds: number | null;
  endSeconds: number | null;
  estimatedMinutes: number | null;
  microChecks: MicroCheckViewItem[];
}

export const microCheckOptionSchema = z.object({
  id: z.string().trim().min(1).max(40),
  text: z.string().trim().min(1).max(400),
});

export const microCheckInputSchema = z.object({
  externalKey: z.string().trim().max(120).optional().nullable(),
  orderIndex: z.coerce.number().int().min(0).default(0),
  prompt: z.string().trim().min(3).max(600),
  options: z.array(microCheckOptionSchema).min(2).max(5),
  correctOptionId: z.string().trim().min(1).max(40),
  explanation: z.string().trim().max(1000).default(""),
});

export const sessionSubtopicInputSchema = z.object({
  externalKey: z.string().trim().max(120).optional().nullable(),
  studyTopicId: z.string().trim().optional().nullable(),
  orderIndex: z.coerce.number().int().min(0).default(0),
  title: z.string().trim().min(2).max(220),
  plainSummary: z.string().trim().max(2000).default(""),
  keyTakeaways: z.array(z.string().trim().min(1).max(300)).max(12).default([]),
  startSeconds: z.coerce.number().int().min(0).optional().nullable(),
  endSeconds: z.coerce.number().int().min(0).optional().nullable(),
  estimatedMinutes: z.coerce.number().int().min(1).max(180).optional().nullable(),
  microChecks: z.array(microCheckInputSchema).max(6).default([]),
});

export function parseMicroCheckOptions(raw: string | null | undefined): MicroCheckOption[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const options: MicroCheckOption[] = [];
    parsed.forEach((item, idx) => {
      if (typeof item === "string") {
        const text = item.trim();
        if (text) options.push({ id: `opt-${idx + 1}`, text });
      } else if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        const text = typeof rec.text === "string" ? rec.text.trim() : "";
        if (!text) return;
        const id =
          typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `opt-${idx + 1}`;
        options.push({ id, text });
      }
    });
    return options;
  } catch {
    return [];
  }
}

export function parseSubtopicTakeaways(raw: string | null | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter((item) => item.length > 0);
  } catch {
    return [];
  }
}

export function gradeMicroCheckAttempt(
  check: {
    options: MicroCheckOption[];
    correctOptionId: string;
    explanation: string;
  },
  selectedOptionId: string
): {
  isValidOption: boolean;
  isCorrect: boolean;
  correctOptionId: string;
  explanation: string;
} {
  const cleanSelected = selectedOptionId.trim();
  const isValidOption = check.options.some((opt) => opt.id === cleanSelected);
  return {
    isValidOption,
    isCorrect: isValidOption && cleanSelected === check.correctOptionId,
    correctOptionId: check.correctOptionId,
    explanation: check.explanation,
  };
}

export function computeSubtopicMasterySummary(
  checks: Array<{ id: string }>,
  attemptsByCheckId: Record<string, { isCorrect: boolean } | undefined>
): {
  total: number;
  answered: number;
  correct: number;
  accuracyPct: number;
  completed: boolean;
} {
  const total = checks.length;
  let answered = 0;
  let correct = 0;

  for (const check of checks) {
    const attempt = attemptsByCheckId[check.id];
    if (attempt) {
      answered += 1;
      if (attempt.isCorrect) correct += 1;
    }
  }

  const accuracyPct = total === 0 ? 0 : Math.round((correct / total) * 100);
  return {
    total,
    answered,
    correct,
    accuracyPct,
    completed: total > 0 && answered >= total,
  };
}
