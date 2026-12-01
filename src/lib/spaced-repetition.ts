export const SPACED_INTERVALS = [1, 3, 7, 14, 30] as const;

export type SpacedOutcome = "forgot" | "hesitated" | "knew";

export interface SpacedFlashcard {
  id: string;
  question: string;
  answer: string;
  learned: boolean;
  proxima_fecha_repaso: string; // YYYY-MM-DD
  intervalo_en_dias: number;
}

export function getTodayIsoDate(referenceDate: Date = new Date()): string {
  const year = referenceDate.getFullYear();
  const month = String(referenceDate.getMonth() + 1).padStart(2, "0");
  const day = String(referenceDate.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function normalizeFlashcard(
  raw: Partial<SpacedFlashcard> & { id: string; question: string; answer: string },
  today: string = getTodayIsoDate()
): SpacedFlashcard {
  const rawInterval = Number(raw.intervalo_en_dias);
  const intervalo =
    Number.isFinite(rawInterval) && rawInterval >= 1 ? Math.round(rawInterval) : 1;

  return {
    id: raw.id,
    question: raw.question,
    answer: raw.answer,
    learned: Boolean(raw.learned),
    proxima_fecha_repaso:
      typeof raw.proxima_fecha_repaso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.proxima_fecha_repaso)
        ? raw.proxima_fecha_repaso
        : today,
    intervalo_en_dias: intervalo,
  };
}

export function isFlashcardDueToday(
  card: Partial<SpacedFlashcard>,
  today: string = getTodayIsoDate()
): boolean {
  if (!card.proxima_fecha_repaso || !/^\d{4}-\d{2}-\d{2}$/.test(card.proxima_fecha_repaso)) {
    return true;
  }
  return card.proxima_fecha_repaso <= today;
}

export function getNextSpacedInterval(currentInterval: number): number {
  for (const step of SPACED_INTERVALS) {
    if (step > currentInterval) {
      return step;
    }
  }
  return SPACED_INTERVALS[SPACED_INTERVALS.length - 1];
}

export function applySpacedRepetitionResult(
  rawCard: Partial<SpacedFlashcard> & { id: string; question: string; answer: string },
  outcome: SpacedOutcome,
  today: string = getTodayIsoDate()
): SpacedFlashcard {
  const card = normalizeFlashcard(rawCard, today);

  if (outcome === "forgot") {
    return {
      ...card,
      learned: false,
      intervalo_en_dias: 1,
      proxima_fecha_repaso: addDaysToIsoDate(today, 1),
    };
  }

  if (outcome === "hesitated") {
    const keptInterval = card.intervalo_en_dias >= 1 ? card.intervalo_en_dias : 1;
    return {
      ...card,
      learned: false,
      intervalo_en_dias: keptInterval,
      proxima_fecha_repaso: addDaysToIsoDate(today, keptInterval),
    };
  }

  // "knew" -> secuencia 1, 3, 7, 14, 30 días
  const nextInterval = getNextSpacedInterval(card.intervalo_en_dias);
  return {
    ...card,
    learned: true,
    intervalo_en_dias: nextInterval,
    proxima_fecha_repaso: addDaysToIsoDate(today, nextInterval),
  };
}
