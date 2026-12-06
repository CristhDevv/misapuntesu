import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export interface CalendarDateParts {
  year: number;
  month: number;
  day: number;
}

/**
 * Extrae el año, mes y día calendario (1-12, 1-31) sin desplazamiento por zona horaria
 * cuando proviene de strings `YYYY-MM-DD` o medianoches UTC serializadas (`T00:00:00.000Z`).
 */
export function extractCalendarDateParts(
  input: Date | string | null | undefined
): CalendarDateParts | null {
  if (!input) return null;

  if (typeof input === "string") {
    const trimmed = input.trim();
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      const year = Number(isoMatch[1]);
      const month = Number(isoMatch[2]);
      const day = Number(isoMatch[3]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return { year, month, day };
      }
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return extractCalendarDateParts(parsed);
  }

  if (!(input instanceof Date) || Number.isNaN(input.getTime())) {
    return null;
  }

  if (
    input.getUTCHours() === 0 &&
    input.getUTCMinutes() === 0 &&
    input.getUTCSeconds() === 0 &&
    input.getUTCMilliseconds() === 0
  ) {
    return {
      year: input.getUTCFullYear(),
      month: input.getUTCMonth() + 1,
      day: input.getUTCDate(),
    };
  }

  return {
    year: input.getFullYear(),
    month: input.getMonth() + 1,
    day: input.getDate(),
  };
}

/** Convierte una fecha de calendario en `YYYY-MM-DD` sin corrimiento de zona horaria. */
export function toCalendarDateIso(input: Date | string | null | undefined): string {
  const parts = extractCalendarDateParts(input);
  if (!parts) return "";
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

/**
 * Normaliza cualquier fecha calendario (`YYYY-MM-DD` o `Date`) a mediodía UTC (`12:00:00Z`)
 * para preservar el mismo día en todas las zonas horarias (UTC-11 a UTC+11).
 */
export function parseCalendarDate(input: unknown): Date | undefined {
  if (typeof input !== "string" && !(input instanceof Date)) return undefined;
  const parts = extractCalendarDateParts(input);
  if (!parts) return undefined;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0));
}

export function formatDate(date: Date | string | null | undefined): string {
  const parts = extractCalendarDateParts(date);
  if (!parts) return "-";
  const localNoon = new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0);
  return new Intl.DateTimeFormat("es-CO", {
    day: "numeric",
    month: "short",
  }).format(localNoon);
}

export function formatDateFull(date: Date | string = new Date()): string {
  const parts = extractCalendarDateParts(date);
  const target = parts
    ? new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0)
    : new Date(date);
  return new Intl.DateTimeFormat("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(target);
}

export function getCountdownBadge(
  dueDate: Date | string,
  dueTime?: string | null,
  nowInput?: Date
): {
  label: string;
  isUrgent: boolean;
  isOverdue: boolean;
} {
  const parts = extractCalendarDateParts(dueDate);
  if (!parts) {
    return { label: "-", isUrgent: false, isOverdue: false };
  }

  const now = nowInput ?? new Date();
  const targetDay = new Date(parts.year, parts.month - 1, parts.day, 0, 0, 0, 0);
  const todayDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const diffDays = Math.round((targetDay.getTime() - todayDay.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      label: `Venció hace ${Math.abs(diffDays)}d`,
      isUrgent: true,
      isOverdue: true,
    };
  }

  if (diffDays === 0) {
    let hh = 23;
    let mm = 59;
    const timeMatch = typeof dueTime === "string" ? dueTime.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/) : null;
    if (timeMatch) {
      hh = Number(timeMatch[1]);
      mm = Number(timeMatch[2]);
    }
    const deadlineLocal = new Date(parts.year, parts.month - 1, parts.day, hh, mm, 59, 999);
    if (now.getTime() > deadlineLocal.getTime()) {
      return { label: "Venció hoy", isUrgent: true, isOverdue: true };
    }
    return { label: "¡Hoy!", isUrgent: true, isOverdue: false };
  }

  if (diffDays === 1) {
    return { label: "Mañana", isUrgent: true, isOverdue: false };
  }
  if (diffDays <= 3) {
    return { label: `En ${diffDays} días`, isUrgent: true, isOverdue: false };
  }
  return { label: `En ${diffDays} días`, isUrgent: false, isOverdue: false };
}

export function formatGrade(grade: number | null | undefined): string {
  if (grade === null || grade === undefined || isNaN(grade)) return "-";
  return grade % 1 === 0 ? `${grade}.0` : grade.toFixed(1);
}

export function formatDueTime(dueTime?: string | null): string {
  if (!dueTime) return "11:59 p. m.";
  const [hStr, mStr] = dueTime.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (isNaN(h) || isNaN(m)) return dueTime;
  const padM = String(m).padStart(2, "0");
  if (h === 12 && m === 0) return "12:00 m.";
  if (h === 0) return `12:${padM} a. m.`;
  if (h < 12) return `${h}:${padM} a. m.`;
  if (h === 12) return `12:${padM} p. m.`;
  return `${h - 12}:${padM} p. m.`;
}
