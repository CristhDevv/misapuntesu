/**
 * Sistema Solar Académico: utilidades puras (sin Date.now ni efectos) para
 * convertir las materias del estudiante en planetas con órbita, anillo de
 * dominio, lunas (entregas pendientes) y cometa (próxima entrega).
 */

export const SOLAR_WARP_STORAGE_KEY = "misapuntesu:solar-warp";
export const SOLAR_COMET_WINDOW_DAYS = 7;
export const SOLAR_MAX_MOONS = 4;

export interface SolarSubjectInput {
  id: string;
  name: string;
  emoji: string;
  color: string;
  credits?: number;
  currentAverage?: number;
  topicsTotal?: number;
  topicsMastered?: number;
  masteryPct?: number;
  pendingTasks?: number;
  nextDueDays?: number | null;
  nextDueTitle?: string | null;
}

export interface SolarPlanet {
  id: string;
  name: string;
  emoji: string;
  color: string;
  credits: number;
  average: number;
  masteryPct: number;
  topicsTotal: number;
  topicsMastered: number;
  pendingTasks: number;
  nextDueDays: number | null;
  nextDueTitle: string | null;
  orbitIndex: number;
  /** Diámetro de la órbita como % del ancho del escenario. */
  orbitDiameterPct: number;
  /** Diámetro del planeta como % del ancho del escenario. */
  planetSizePct: number;
  startAngleDeg: number;
  orbitSeconds: number;
  moonCount: number;
  hasComet: boolean;
}

export interface SolarSunSummary {
  average: number | null;
  subjectCount: number;
  totalCredits: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function computeMasteryPct(mastered: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.round(clamp((mastered / total) * 100, 0, 100));
}

export function describeMastery(pct: number): string {
  if (pct <= 0) return "Sin empezar";
  if (pct < 40) return "En progreso";
  if (pct < 80) return "Casi dominada";
  return "Dominada";
}

export function formatNextDue(days: number | null | undefined): string {
  if (days === null || days === undefined || !Number.isFinite(days)) return "Sin entregas";
  if (days <= 0) return "hoy";
  if (days === 1) return "mañana";
  return `en ${days} d`;
}

function bogotaDateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * Días calendario (hora Bogotá) desde `now` hasta `due`. 0 = hoy, 1 = mañana.
 */
export function calendarDaysUntilBogota(now: Date, due: Date): number {
  const [ny, nm, nd] = bogotaDateKey(now).split("-").map(Number);
  const [dy, dm, dd] = bogotaDateKey(due).split("-").map(Number);
  const diffMs = Date.UTC(dy, dm - 1, dd) - Date.UTC(ny, nm - 1, nd);
  return Math.round(diffMs / 86_400_000);
}

export function buildSolarPlanets(subjects: SolarSubjectInput[]): SolarPlanet[] {
  const total = subjects.length;
  if (total === 0) return [];

  const innerDiameter = 48;
  const outerDiameter = 70;
  const step = total > 1 ? (outerDiameter - innerDiameter) / (total - 1) : 0;

  return subjects.map((sub, index) => {
    const credits = clamp(Math.round(sub.credits ?? 3), 1, 6);
    const topicsTotal = Math.max(0, Math.round(sub.topicsTotal ?? 0));
    const topicsMastered = Math.max(0, Math.round(sub.topicsMastered ?? 0));
    const masteryPct =
      sub.masteryPct !== undefined
        ? Math.round(clamp(sub.masteryPct, 0, 100))
        : computeMasteryPct(topicsMastered, topicsTotal);
    const pendingTasks = Math.max(0, Math.round(sub.pendingTasks ?? 0));
    const nextDueDays =
      sub.nextDueDays === null || sub.nextDueDays === undefined ? null : sub.nextDueDays;

    return {
      id: sub.id,
      name: sub.name,
      emoji: sub.emoji || "📚",
      color: sub.color || "#007AFF",
      credits,
      average: Math.max(0, sub.currentAverage ?? 0),
      masteryPct,
      topicsTotal,
      topicsMastered,
      pendingTasks,
      nextDueDays,
      nextDueTitle: sub.nextDueTitle ?? null,
      orbitIndex: index,
      orbitDiameterPct: total === 1 ? 60 : Math.round((innerDiameter + step * index) * 10) / 10,
      planetSizePct: Math.round((11 + credits * 0.9) * 10) / 10,
      startAngleDeg: Math.round((360 / total) * index + 24) % 360,
      orbitSeconds: 48 + index * 17,
      moonCount: Math.min(SOLAR_MAX_MOONS, pendingTasks),
      hasComet:
        nextDueDays !== null && nextDueDays >= 0 && nextDueDays <= SOLAR_COMET_WINDOW_DAYS,
    };
  });
}

export function computeSolarSunSummary(subjects: SolarSubjectInput[]): SolarSunSummary {
  const graded = subjects.filter((s) => (s.currentAverage ?? 0) > 0);
  const average =
    graded.length > 0
      ? graded.reduce((acc, s) => acc + (s.currentAverage ?? 0), 0) / graded.length
      : null;
  return {
    average,
    subjectCount: subjects.length,
    totalCredits: subjects.reduce((acc, s) => acc + Math.max(0, s.credits ?? 3), 0),
  };
}
