import { extractCalendarDateParts } from "./utils";

export type CohortRole = "MONITOR" | "CO_MONITOR" | "STUDENT";
export type UiMode = "SIMPLE" | "FULL";

export interface TaskStepItem {
  id: string;
  title: string;
}

export interface CohortTaskCandidate {
  id: string;
  title: string;
  type: string;
  dueDate: Date | string;
  dueTime?: string | null;
  estimatedMinutes?: number | null;
  isCompleted: boolean;
  stepsJson?: string | null;
  completedStepsJson?: string | null;
}

export interface WeeklyProgressSummary {
  completed: number;
  total: number;
  percent: number;
}

export interface RescuePlanItem<T extends CohortTaskCandidate = CohortTaskCandidate> {
  task: T;
  suggestedMinutes: number;
  reasonLabel: string;
}

/**
 * Normaliza un código de invitación de cohorte (mayúsculas, sin espacios ni caracteres inválidos).
 */
export function normalizeInviteCode(code: string): string {
  return code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "");
}

/**
 * Parsea el JSON de pasos de una misión/entrega en una lista limpia de { id, title }.
 */
export function parseTaskSteps(stepsJson: string | null | undefined): TaskStepItem[] {
  if (!stepsJson || !stepsJson.trim()) return [];
  try {
    const parsed = JSON.parse(stepsJson);
    if (!Array.isArray(parsed)) return [];
    const result: TaskStepItem[] = [];
    parsed.forEach((item, idx) => {
      if (typeof item === "string") {
        const title = item.trim();
        if (title) result.push({ id: `step-${idx + 1}`, title });
      } else if (item && typeof item === "object") {
        const rawTitle = typeof item.title === "string" ? item.title.trim() : "";
        if (!rawTitle) return;
        const rawId =
          typeof item.id === "string" && item.id.trim()
            ? item.id.trim()
            : `step-${idx + 1}`;
        result.push({ id: rawId, title: rawTitle });
      }
    });
    return result;
  } catch {
    return [];
  }
}

/**
 * Parsea el JSON de IDs de pasos completados por un estudiante.
 */
export function parseCompletedStepIds(completedStepsJson: string | null | undefined): string[] {
  if (!completedStepsJson || !completedStepsJson.trim()) return [];
  try {
    const parsed = JSON.parse(completedStepsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
  } catch {
    return [];
  }
}

/**
 * Alterna un paso dentro de la lista de pasos completados (función pura).
 */
export function toggleStepInList(completedIds: string[], stepId: string): string[] {
  const unique = Array.from(new Set(completedIds));
  if (unique.includes(stepId)) {
    return unique.filter((id) => id !== stepId);
  }
  return [...unique, stepId];
}

function toDayTimestamp(dateInput: Date | string): number {
  const parts = extractCalendarDateParts(dateInput);
  if (!parts) return Number.MAX_SAFE_INTEGER;
  return Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0);
}

function getTodayDayTimestamp(now: Date): number {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
}

function getTypeImpactRank(type: string): number {
  switch (type) {
    case "EXAM":
      return 0;
    case "QUIZ":
      return 1;
    case "HOMEWORK":
      return 2;
    case "READING":
      return 3;
    default:
      return 4;
  }
}

/**
 * Selecciona la siguiente misión urgente para la tarjeta principal "Tu siguiente paso ahora".
 * Prioriza entregas pendientes de hoy o próximas por fecha/hora, y si solo hay atrasadas,
 * sugiere la más corta para lograr un avance rápido sin abrumar.
 */
export function pickNextUrgentMission<T extends CohortTaskCandidate>(
  tasks: T[],
  now: Date = new Date()
): T | null {
  const pending = tasks.filter((t) => !t.isCompleted);
  if (pending.length === 0) return null;

  const todayTs = getTodayDayTimestamp(now);
  const upcoming = pending.filter((t) => toDayTimestamp(t.dueDate) >= todayTs);

  if (upcoming.length > 0) {
    return [...upcoming].sort((a, b) => {
      const dayDiff = toDayTimestamp(a.dueDate) - toDayTimestamp(b.dueDate);
      if (dayDiff !== 0) return dayDiff;

      const timeA = a.dueTime ?? "23:59";
      const timeB = b.dueTime ?? "23:59";
      if (timeA !== timeB) return timeA.localeCompare(timeB);

      const impactDiff = getTypeImpactRank(a.type) - getTypeImpactRank(b.type);
      if (impactDiff !== 0) return impactDiff;

      return (a.estimatedMinutes ?? 30) - (b.estimatedMinutes ?? 30);
    })[0];
  }

  // Solo hay entregas atrasadas: elegir la más corta / de mayor impacto para destrabar al estudiante
  return [...pending].sort((a, b) => {
    const minsA = a.estimatedMinutes ?? 30;
    const minsB = b.estimatedMinutes ?? 30;
    if (minsA !== minsB) return minsA - minsB;
    return getTypeImpactRank(a.type) - getTypeImpactRank(b.type);
  })[0];
}

/**
 * Calcula el progreso semanal (lunes a domingo de la semana actual) para la barra motivacional.
 */
export function computeWeeklyProgress(
  tasks: Array<{ dueDate: Date | string; isCompleted: boolean }>,
  now: Date = new Date()
): WeeklyProgressSummary {
  const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const jsDay = todayLocal.getDay(); // 0=Dom .. 6=Sab
  const offsetToMonday = jsDay === 0 ? -6 : 1 - jsDay;

  const monday = new Date(todayLocal);
  monday.setDate(todayLocal.getDate() + offsetToMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const mondayTs = Date.UTC(monday.getFullYear(), monday.getMonth(), monday.getDate(), 12, 0, 0);
  const sundayTs = Date.UTC(sunday.getFullYear(), sunday.getMonth(), sunday.getDate(), 12, 0, 0);

  const weekTasks = tasks.filter((t) => {
    const ts = toDayTimestamp(t.dueDate);
    return ts >= mondayTs && ts <= sundayTs;
  });

  const total = weekTasks.length;
  const completed = weekTasks.filter((t) => t.isCompleted).length;
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);

  return { completed, total, percent };
}

/**
 * Construye el plan de rescate "Ponerme al día sin estrés":
 * Ordena las tareas atrasadas priorizando las más cortas y de mayor impacto académico,
 * con mensajes tranquilos y accionables (sin lenguaje de pánico).
 */
export function buildRescuePlan<T extends CohortTaskCandidate>(
  overdueTasks: T[],
  now: Date = new Date()
): RescuePlanItem<T>[] {
  const todayTs = getTodayDayTimestamp(now);
  const candidates = overdueTasks.filter(
    (t) => !t.isCompleted && toDayTimestamp(t.dueDate) < todayTs
  );

  const sorted = [...candidates].sort((a, b) => {
    const minsA = a.estimatedMinutes ?? 30;
    const minsB = b.estimatedMinutes ?? 30;
    if (minsA !== minsB) return minsA - minsB;

    const impactDiff = getTypeImpactRank(a.type) - getTypeImpactRank(b.type);
    if (impactDiff !== 0) return impactDiff;

    // Más reciente primero (menos días de atraso = más fácil de retomar)
    return toDayTimestamp(b.dueDate) - toDayTimestamp(a.dueDate);
  });

  return sorted.map((task, index) => {
    const suggestedMinutes = task.estimatedMinutes ?? 25;
    let reasonLabel = `Paso corto · ~${suggestedMinutes} min`;
    if (index === 0 && suggestedMinutes <= 20) {
      reasonLabel = `Empieza aquí · victoria rápida (~${suggestedMinutes} min)`;
    } else if (task.type === "EXAM" || task.type === "QUIZ") {
      reasonLabel = `Alto impacto en nota · ~${suggestedMinutes} min`;
    }
    return {
      task,
      suggestedMinutes,
      reasonLabel,
    };
  });
}
