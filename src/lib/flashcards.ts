// ============================================================================
// MOTOR DEL ESTUDIO DE FLASHCARDS (Paleta Pastel Apple HIG + Algoritmo SM-2)
// ============================================================================

export const FLASHCARD_PASTEL_KEYS = [
  "pearl",
  "sky",
  "mint",
  "lavender",
  "peach",
  "rose",
  "lemon",
] as const;

export type FlashcardPastelKey = (typeof FLASHCARD_PASTEL_KEYS)[number];

export interface FlashcardPastelTheme {
  key: FlashcardPastelKey;
  label: string;
  bg: string;
  surface: string;
  border: string;
  accent: string;
  swatch: string;
}

export const FLASHCARD_PASTELS: Record<FlashcardPastelKey, FlashcardPastelTheme> = {
  pearl: {
    key: "pearl",
    label: "Perla",
    bg: "#FFFFFF",
    surface: "#F9F9FB",
    border: "#E5E5EA",
    accent: "#636366",
    swatch: "#D1D1D6",
  },
  sky: {
    key: "sky",
    label: "Cielo",
    bg: "#EFF6FF",
    surface: "#E0EEFF",
    border: "#BFDBFE",
    accent: "#007AFF",
    swatch: "#93C5FD",
  },
  mint: {
    key: "mint",
    label: "Menta",
    bg: "#ECFDF5",
    surface: "#DCFCE7",
    border: "#A7F3D0",
    accent: "#15803D",
    swatch: "#6EE7B7",
  },
  lavender: {
    key: "lavender",
    label: "Lavanda",
    bg: "#F5F3FF",
    surface: "#EDE9FE",
    border: "#DDD6FE",
    accent: "#6D28D9",
    swatch: "#C4B5FD",
  },
  peach: {
    key: "peach",
    label: "Durazno",
    bg: "#FFF7ED",
    surface: "#FFEDD5",
    border: "#FED7AA",
    accent: "#C2410C",
    swatch: "#FDBA74",
  },
  rose: {
    key: "rose",
    label: "Rosa",
    bg: "#FFF1F2",
    surface: "#FFE4E6",
    border: "#FECDD3",
    accent: "#BE123C",
    swatch: "#FDA4AF",
  },
  lemon: {
    key: "lemon",
    label: "Limón",
    bg: "#FEFCE8",
    surface: "#FEF9C3",
    border: "#FDE68A",
    accent: "#A16207",
    swatch: "#FDE047",
  },
};

export const DECK_EMOJIS = ["🗂️", "🧠", "📐", "🧪", "💻", "⚖️", "🌍", "📖", "🎯", "✨"] as const;

export function isValidPastelKey(value: unknown): value is FlashcardPastelKey {
  return typeof value === "string" && (FLASHCARD_PASTEL_KEYS as readonly string[]).includes(value);
}

export function getPastelTheme(color?: string | null): FlashcardPastelTheme {
  if (isValidPastelKey(color)) {
    return FLASHCARD_PASTELS[color];
  }
  return FLASHCARD_PASTELS.pearl;
}

export function getLocalIsoDate(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const parts = isoDate.split("-").map(Number);
  const d =
    parts.length === 3 && !parts.some(Number.isNaN)
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date();
  d.setDate(d.getDate() + Math.max(0, Math.round(days)));
  return getLocalIsoDate(d);
}

export function isFlashcardDue(
  card: { nextReviewDate?: string | null },
  todayIso: string = getLocalIsoDate()
): boolean {
  if (!card.nextReviewDate) return true;
  return card.nextReviewDate <= todayIso;
}

export type FlashcardStatus = "DUE" | "LEARNING" | "MASTERED";

export function getFlashcardStatus(
  card: { mastered?: boolean; nextReviewDate?: string | null },
  todayIso: string = getLocalIsoDate()
): FlashcardStatus {
  if (isFlashcardDue(card, todayIso)) return "DUE";
  if (card.mastered) return "MASTERED";
  return "LEARNING";
}

export type FlashcardRating = "again" | "hard" | "good" | "easy";

export interface Sm2ReviewInput {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
}

export interface Sm2ReviewResult {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewDate: string;
  mastered: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Calcula la próxima programación de repaso basada en SM-2 adaptado.
 */
export function computeNextReview(
  card: Sm2ReviewInput,
  rating: FlashcardRating,
  todayIso: string = getLocalIsoDate()
): Sm2ReviewResult {
  const ef = Number.isFinite(card.easeFactor) ? Math.max(1.3, card.easeFactor) : 2.5;
  const interval = Math.max(0, Math.round(card.intervalDays || 0));
  const reps = Math.max(0, Math.round(card.repetitions || 0));

  if (rating === "again") {
    return {
      easeFactor: Math.max(1.3, round2(ef - 0.2)),
      intervalDays: 0,
      repetitions: 0,
      nextReviewDate: todayIso,
      mastered: false,
    };
  }

  let nextEase = ef;
  let nextInterval = 1;
  const nextReps = reps + 1;

  if (rating === "hard") {
    nextEase = Math.max(1.3, round2(ef - 0.15));
    nextInterval = reps === 0 ? 1 : Math.max(1, Math.round(interval * 1.2));
  } else if (rating === "good") {
    nextEase = round2(ef);
    if (reps === 0) nextInterval = 1;
    else if (reps === 1) nextInterval = 3;
    else nextInterval = Math.max(4, Math.round(interval * ef));
  } else {
    // "easy"
    nextEase = Math.min(3.0, round2(ef + 0.15));
    if (reps === 0) nextInterval = 4;
    else nextInterval = Math.max(6, Math.round(interval * ef * 1.3));
  }

  const mastered = nextInterval >= 14 || (nextReps >= 3 && nextInterval >= 7);

  return {
    easeFactor: nextEase,
    intervalDays: nextInterval,
    repetitions: nextReps,
    nextReviewDate: addDaysToIsoDate(todayIso, nextInterval),
    mastered,
  };
}

export function formatIntervalLabel(days: number): string {
  const d = Math.max(0, Math.round(days));
  if (d <= 0) return "Hoy";
  if (d === 1) return "1 día";
  if (d < 30) return `${d} días`;
  const months = Math.round(d / 30);
  return months === 1 ? "1 mes" : `${months} meses`;
}

export function previewReviewIntervals(
  card: Sm2ReviewInput,
  todayIso: string = getLocalIsoDate()
): Record<FlashcardRating, string> {
  return {
    again: formatIntervalLabel(computeNextReview(card, "again", todayIso).intervalDays),
    hard: formatIntervalLabel(computeNextReview(card, "hard", todayIso).intervalDays),
    good: formatIntervalLabel(computeNextReview(card, "good", todayIso).intervalDays),
    easy: formatIntervalLabel(computeNextReview(card, "easy", todayIso).intervalDays),
  };
}

export function parseFlashcardTags(tagsJson?: string | null): string[] {
  if (!tagsJson) return [];
  try {
    const parsed = JSON.parse(tagsJson);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of parsed) {
      if (typeof item !== "string") continue;
      const clean = item.trim().replace(/^#+/, "").slice(0, 32);
      const lower = clean.toLowerCase();
      if (clean && !seen.has(lower)) {
        seen.add(lower);
        result.push(clean);
        if (result.length >= 10) break;
      }
    }
    return result;
  } catch {
    return [];
  }
}

export function serializeFlashcardTags(tags: string[]): string {
  const seen = new Set<string>();
  const cleanList: string[] = [];
  for (const t of tags) {
    const clean = String(t || "").trim().replace(/^#+/, "").slice(0, 32);
    const lower = clean.toLowerCase();
    if (clean && !seen.has(lower)) {
      seen.add(lower);
      cleanList.push(clean);
      if (cleanList.length >= 10) break;
    }
  }
  return JSON.stringify(cleanList);
}

// ============================================================================
// TEXTURAS, FONDOS Y ACABADOS FÍSICOS POR TARJETA
// ============================================================================

export const FLASHCARD_BG_KEYS = [
  "solid",
  "lined",
  "dots",
  "grid",
  "sunset",
  "aurora",
  "breeze",
  "starry",
  "image",
] as const;

export type FlashcardBgKey = (typeof FLASHCARD_BG_KEYS)[number];

export interface FlashcardBgMeta {
  key: FlashcardBgKey;
  label: string;
  category: "paper" | "gradient" | "custom";
  isDarkSurface?: boolean;
}

export const FLASHCARD_BACKGROUNDS: Record<FlashcardBgKey, FlashcardBgMeta> = {
  solid: { key: "solid", label: "Liso", category: "paper" },
  lined: { key: "lined", label: "Ficha rayada", category: "paper" },
  dots: { key: "dots", label: "Puntos", category: "paper" },
  grid: { key: "grid", label: "Cuadrícula", category: "paper" },
  sunset: { key: "sunset", label: "Atardecer", category: "gradient" },
  aurora: { key: "aurora", label: "Aurora", category: "gradient" },
  breeze: { key: "breeze", label: "Brisa", category: "gradient" },
  starry: { key: "starry", label: "Noche estelar", category: "gradient", isDarkSurface: true },
  image: { key: "image", label: "Imagen", category: "custom" },
};

export function isValidBgKey(value: unknown): value is FlashcardBgKey {
  return typeof value === "string" && (FLASHCARD_BG_KEYS as readonly string[]).includes(value);
}

export function getFlashcardBgMeta(key?: string | null): FlashcardBgMeta {
  if (isValidBgKey(key)) return FLASHCARD_BACKGROUNDS[key];
  return FLASHCARD_BACKGROUNDS.solid;
}

export function sanitizeBackgroundImageUrl(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1_500_000) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}
