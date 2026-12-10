import type { ConceptQuickQuiz } from "./study-plan";

export const DEFAULT_DOSE_SLOTS_THREE = ["08:00", "13:00", "19:00"] as const;
export const DEFAULT_DOSE_SLOTS_ONCE = ["08:00"] as const;
export const SPACED_INTERVALS_DAYS = [1, 3, 7, 21, 45] as const;

export type DailyDoseDeliveryMode = "THREE_TIMES_DAY" | "ONCE_DAILY";

export interface DailyDoseItemView {
  id: string;
  dateIso: string;
  slotIndex: number;
  kind: "NEW" | "REVIEW";
  topicId: string;
  subjectId: string;
  conceptId: string;
  title: string;
  plainExplanation: string;
  everydayExample: string;
  technicalDefinition: string;
  quickQuiz: ConceptQuickQuiz;
  status: "PENDING" | "COMPLETED" | "RETRY_TOMORROW";
  wasCorrect: boolean | null;
}

export interface DailyDoseSummaryView {
  dateIso: string;
  enabled: boolean;
  newPerDay: number;
  reviewsPerDay: number;
  deliveryMode: DailyDoseDeliveryMode;
  slots: string[];
  currentStreak: number;
  longestStreak: number;
  streakShields: number;
  completedCount: number;
  newCompletedCount: number;
  newTargetCount: number;
  reviewCompletedCount: number;
  items: DailyDoseItemView[];
  hasPushSubscription: boolean;
  pushConfigured: boolean;
  vapidPublicKey: string | null;
}

export function getBogotaDateIso(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value || "2026";
  const month = parts.find((p) => p.type === "month")?.value || "01";
  const day = parts.find((p) => p.type === "day")?.value || "01";
  return `${year}-${month}-${day}`;
}

export function getBogotaTimeHm(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Bogota",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === "hour")?.value || "08";
  const minute = parts.find((p) => p.type === "minute")?.value || "00";
  return `${hour}:${minute}`;
}

export function addDaysToIsoDate(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split("-").map((n) => Number(n) || 1);
  const utc = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return utc.toISOString().slice(0, 10);
}

export function diffDaysBetweenIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split("-").map((n) => Number(n) || 1);
  const [y2, m2, d2] = toIso.split("-").map((n) => Number(n) || 1);
  const t1 = Date.UTC(y1, m1 - 1, d1, 12, 0, 0);
  const t2 = Date.UTC(y2, m2 - 1, d2, 12, 0, 0);
  return Math.round((t2 - t1) / 86_400_000);
}

export function computeNextSpacedReview(input: {
  currentStage: number;
  wasCorrect: boolean;
  dateIso: string;
}): {
  masteryStage: number;
  intervalDays: number;
  nextReviewDate: string;
} {
  if (!input.wasCorrect) {
    return {
      masteryStage: 0,
      intervalDays: 1,
      nextReviewDate: addDaysToIsoDate(input.dateIso, 1),
    };
  }
  const safeStage = Math.max(0, Math.min(4, Math.floor(input.currentStage)));
  const nextStage = Math.min(5, safeStage + 1);
  const intervalDays = SPACED_INTERVALS_DAYS[safeStage] ?? 45;
  return {
    masteryStage: nextStage,
    intervalDays,
    nextReviewDate: addDaysToIsoDate(input.dateIso, intervalDays),
  };
}

export function updateStreakCounter(input: {
  currentStreak: number;
  longestStreak: number;
  streakShields: number;
  lastCompletedDateIso: string | null | undefined;
  todayIso: string;
}): {
  currentStreak: number;
  longestStreak: number;
  streakShields: number;
  lastCompletedDateIso: string;
  usedShield: boolean;
} {
  if (input.lastCompletedDateIso === input.todayIso) {
    return {
      currentStreak: input.currentStreak,
      longestStreak: Math.max(input.longestStreak, input.currentStreak),
      streakShields: input.streakShields,
      lastCompletedDateIso: input.todayIso,
      usedShield: false,
    };
  }

  let nextStreak = 1;
  let nextShields = input.streakShields;
  let usedShield = false;

  if (input.lastCompletedDateIso) {
    const gapDays = diffDaysBetweenIso(input.lastCompletedDateIso, input.todayIso);
    if (gapDays === 1) {
      nextStreak = Math.max(1, input.currentStreak + 1);
    } else if (gapDays === 2 && input.streakShields > 0) {
      // Escudo de pausa automático por corte de luz o jornada larga (1 día perdido)
      nextStreak = Math.max(1, input.currentStreak + 1);
      nextShields = input.streakShields - 1;
      usedShield = true;
    } else if (gapDays <= 0) {
      nextStreak = Math.max(1, input.currentStreak);
    }
  }

  // Premio: gana 1 escudo al completar múltiplos de 5 días (máximo 2 escudos)
  if (nextStreak % 5 === 0 && nextShields < 2 && !usedShield) {
    nextShields += 1;
  }

  return {
    currentStreak: nextStreak,
    longestStreak: Math.max(input.longestStreak, nextStreak),
    streakShields: nextShields,
    lastCompletedDateIso: input.todayIso,
    usedShield,
  };
}

export function buildFallbackQuizForConcept(input: {
  title: string;
  plainExplanation: string;
  everydayExample?: string;
}): ConceptQuickQuiz {
  const cleanTitle = input.title.trim() || "Este concepto";
  const cleanSummary =
    input.plainExplanation.trim() ||
    `Idea clave sobre ${cleanTitle} para aplicar en tus actividades.`;

  return {
    prompt: `¿Cuál descripción explica mejor "${cleanTitle}"?`,
    options: [
      { id: "a", text: cleanSummary },
      { id: "b", text: "Es un paso opcional que no aporta al análisis ni al parcial." },
      { id: "c", text: "Consiste en copiar un texto literal sin revisar el contenido." },
    ],
    correctOptionId: "a",
    explanation: input.everydayExample
      ? `¡Bien! Por ejemplo: ${input.everydayExample}`
      : `Exacto: ${cleanSummary}`,
  };
}

export function parseDoseQuickQuiz(
  rawJson: string | null | undefined,
  fallbackInput: { title: string; plainExplanation: string; everydayExample?: string }
): ConceptQuickQuiz {
  if (rawJson && rawJson !== "null") {
    try {
      const parsed = JSON.parse(rawJson) as Partial<ConceptQuickQuiz>;
      if (
        parsed &&
        typeof parsed.prompt === "string" &&
        Array.isArray(parsed.options) &&
        parsed.options.length >= 2 &&
        typeof parsed.correctOptionId === "string"
      ) {
        return {
          prompt: parsed.prompt,
          options: parsed.options,
          correctOptionId: parsed.correctOptionId,
          explanation: parsed.explanation || fallbackInput.plainExplanation,
        };
      }
    } catch {
      // Fall back below
    }
  }
  return buildFallbackQuizForConcept(fallbackInput);
}

export function parseDoseSlots(
  rawJson: string | null | undefined,
  deliveryMode: DailyDoseDeliveryMode
): string[] {
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const clean = parsed.map((s) => String(s || "").trim()).filter(Boolean);
        if (clean.length > 0) return clean;
      }
    } catch {
      // ignore
    }
  }
  return deliveryMode === "ONCE_DAILY"
    ? [...DEFAULT_DOSE_SLOTS_ONCE]
    : [...DEFAULT_DOSE_SLOTS_THREE];
}

export function buildPushNotificationForDoseItem(
  item: {
    id: string;
    conceptId: string;
    title: string;
    plainExplanation: string;
    kind: string;
  },
  slotNumber: number,
  totalSlots: number
): {
  title: string;
  body: string;
  url: string;
  tag: string;
} {
  const prefix =
    item.kind === "REVIEW"
      ? `Repaso rápido`
      : `Píldora ${slotNumber}/${Math.max(1, totalSlots)}`;
  const shortMeaning =
    item.plainExplanation.length > 125
      ? `${item.plainExplanation.slice(0, 122).trim()}...`
      : item.plainExplanation;

  return {
    title: `${prefix} · ${item.title}`,
    body: `${shortMeaning} Toca para ver ejemplo, definición técnica y reto de 15s.`,
    url: `/dosis?dose=${encodeURIComponent(item.id)}`,
    tag: `misapuntesu-dose-${item.id}`,
  };
}

const NON_STUDYABLE_PATTERNS = [
  /^las historias de\b/i,
  /^historia personal de\b/i,
  /\bprofesores invitados cuentan\b/i,
  /\bexperiencia personal en la universidad\b/i,
  /\bpresentaci[oó]n del profesor\b/i,
  /\btestimonio de vida\b/i,
  /\bsaludo inicial\b/i,
  /\bllamado a lista\b/i,
];

/**
 * Filtra anécdotas personales, presentaciones de invitados o logística de clase
 * que no corresponden a contenido académico estudiable en Dosis Diaria.
 */
export function isNonStudyableAnecdote(title: string, description?: string | null): boolean {
  const combined = `${title || ""} ${description || ""}`.trim();
  if (!combined) return false;
  return NON_STUDYABLE_PATTERNS.some((rx) => rx.test(combined));
}
