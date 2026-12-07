import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { extractCalendarDateParts } from "@/lib/utils";

export type CohortLeaderRole = "MONITOR" | "CO_MONITOR";

export const DEFAULT_COHORT_TIMEZONE = "America/Bogota";

export class CohortLeadershipError extends Error {
  public readonly status: 401 | 403;
  public readonly code: "UNAUTHORIZED" | "FORBIDDEN";

  constructor(
    message: string,
    status: 401 | 403 = 403,
    code: "UNAUTHORIZED" | "FORBIDDEN" = status === 401 ? "UNAUTHORIZED" : "FORBIDDEN"
  ) {
    super(message);
    this.name = "CohortLeadershipError";
    this.status = status;
    this.code = code;
  }
}

export function isCohortLeaderRole(role: string | null | undefined): role is CohortLeaderRole {
  return role === "MONITOR" || role === "CO_MONITOR";
}

export interface CohortLeaderContext {
  cohortId: string;
  userId: string;
  role: CohortLeaderRole;
}

/**
 * Verifies in the database that `userId` holds MONITOR or CO_MONITOR in `cohortId`.
 * Throws `CohortLeadershipError` (401/403) when unauthenticated or unauthorized.
 */
export async function requireCohortLeader(
  userId: string | null | undefined,
  cohortId: string | null | undefined
): Promise<CohortLeaderContext> {
  if (!userId) {
    throw new CohortLeadershipError("Debes iniciar sesión.", 401, "UNAUTHORIZED");
  }
  if (!cohortId) {
    throw new CohortLeadershipError("Grupo de carrera no especificado.", 403, "FORBIDDEN");
  }

  const membership = await prisma.cohortMember.findUnique({
    where: {
      cohortId_userId: { cohortId, userId },
    },
    select: { role: true },
  });

  if (!membership || !isCohortLeaderRole(membership.role)) {
    throw new CohortLeadershipError(
      "Solo el Monitor o Co-Monitor del grupo puede realizar esta acción.",
      403,
      "FORBIDDEN"
    );
  }

  return {
    cohortId,
    userId,
    role: membership.role,
  };
}

/**
 * Non-throwing variant of `requireCohortLeader` for Server Actions and Route Handlers.
 */
export async function checkCohortLeaderAccess(
  userId: string | null | undefined,
  cohortId: string | null | undefined
): Promise<
  | { ok: true; context: CohortLeaderContext }
  | { ok: false; status: 401 | 403; error: string }
> {
  try {
    const context = await requireCohortLeader(userId, cohortId);
    return { ok: true, context };
  } catch (err) {
    if (err instanceof CohortLeadershipError) {
      return { ok: false, status: err.status, error: err.message };
    }
    throw err;
  }
}

function parseDueTimeParts(dueTime?: string | null): { hours: number; minutes: number } {
  const match = typeof dueTime === "string" ? dueTime.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/) : null;
  if (!match) {
    return { hours: 23, minutes: 59 };
  }
  return {
    hours: Number(match[1]),
    minutes: Number(match[2]),
  };
}

function getZonedWallTimestampMs(utcMs: number, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = Number(part.value);
    }
  }

  const hour = map.hour === 24 ? 0 : (map.hour ?? 0);
  return Date.UTC(
    map.year ?? 1970,
    (map.month ?? 1) - 1,
    map.day ?? 1,
    hour,
    map.minute ?? 0,
    map.second ?? 0,
    utcMs % 1000
  );
}

/**
 * Converts a calendar `dueDate` + `dueTime` (`HH:mm`) in `timezone` (default `America/Bogota`)
 * to a canonical UTC `Date` (`dueAtUtc`). Uses stored `dueAtUtc` directly when valid.
 */
export function resolveEffectiveDueAtUtc(params: {
  dueDate: Date | string;
  dueTime?: string | null;
  dueAtUtc?: Date | string | null;
  timezone?: string | null;
}): Date {
  if (params.dueAtUtc) {
    const existing = params.dueAtUtc instanceof Date ? params.dueAtUtc : new Date(params.dueAtUtc);
    if (!Number.isNaN(existing.getTime())) {
      return existing;
    }
  }

  const dateParts = extractCalendarDateParts(params.dueDate);
  if (!dateParts) {
    const fallback = params.dueDate instanceof Date ? params.dueDate : new Date(params.dueDate);
    return Number.isNaN(fallback.getTime()) ? new Date() : fallback;
  }

  const { hours, minutes } = parseDueTimeParts(params.dueTime);
  const tz = (params.timezone || DEFAULT_COHORT_TIMEZONE).trim() || DEFAULT_COHORT_TIMEZONE;
  const targetWallMs = Date.UTC(
    dateParts.year,
    dateParts.month - 1,
    dateParts.day,
    hours,
    minutes,
    59,
    999
  );

  try {
    // Two-pass offset resolution accurately handles DST transitions in any IANA zone
    let utcMs = targetWallMs;
    for (let i = 0; i < 2; i++) {
      const zonedMs = getZonedWallTimestampMs(utcMs, tz);
      const diff = zonedMs - targetWallMs;
      utcMs -= diff;
    }
    return new Date(utcMs);
  } catch {
    // Fallback to Colombia standard time (UTC-5, no DST) if an invalid TZ string is passed
    return new Date(targetWallMs + 5 * 60 * 60 * 1000);
  }
}

/**
 * Resolves the effective gallery unlock timestamp (`max(effectiveDueAtUtc, galleryUnlockAtUtc)`).
 */
export function resolveGalleryUnlockAtUtc(params: {
  dueDate: Date | string;
  dueTime?: string | null;
  dueAtUtc?: Date | string | null;
  galleryUnlockAtUtc?: Date | string | null;
  timezone?: string | null;
}): Date {
  const effectiveDue = resolveEffectiveDueAtUtc(params);
  if (!params.galleryUnlockAtUtc) return effectiveDue;

  const override =
    params.galleryUnlockAtUtc instanceof Date
      ? params.galleryUnlockAtUtc
      : new Date(params.galleryUnlockAtUtc);
  if (Number.isNaN(override.getTime())) return effectiveDue;

  return override.getTime() > effectiveDue.getTime() ? override : effectiveDue;
}

/**
 * Strict server-clock check controlling whether a task's post-due peer gallery is unlocked.
 */
export function isTaskGalleryUnlocked(params: {
  dueDate: Date | string;
  dueTime?: string | null;
  dueAtUtc?: Date | string | null;
  galleryUnlockAtUtc?: Date | string | null;
  timezone?: string | null;
  postDueGalleryEnabled?: boolean | null;
  now?: Date;
}): boolean {
  if (params.postDueGalleryEnabled === false) {
    return false;
  }
  const unlockAt = resolveGalleryUnlockAtUtc(params);
  const nowMs = (params.now ?? new Date()).getTime();
  return nowMs >= unlockAt.getTime();
}

function getTelemetryHmacSecret(): string {
  return (
    process.env.TELEMETRY_HMAC_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "misapuntesu-dev-telemetry-hmac-secret"
  );
}

/**
 * Computes a non-reversible, per-target anonymous voter hash using HMAC-SHA256.
 * Scoping by `(cohortId, targetKey, userId)` prevents cross-topic student profiling.
 */
export function computeAnonVoterHash(params: {
  cohortId: string;
  targetKey: string;
  userId: string;
  secret?: string;
}): string {
  const key = params.secret || getTelemetryHmacSecret();
  return crypto
    .createHmac("sha256", key)
    .update(`${params.cohortId}:${params.targetKey}:${params.userId}`)
    .digest("hex");
}
