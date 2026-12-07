export const FRICTION_SIGNAL_TYPES = [
  "LOST_HERE",
  "MICROCHECK_MISS",
  "RUBRIC_MISS",
] as const;

export type FrictionSignalType = (typeof FRICTION_SIGNAL_TYPES)[number];

export const DEFAULT_FRICTION_THRESHOLD_PCT = 35;
export const DEFAULT_FRICTION_MIN_SAMPLES = 5;
export const DEFAULT_GRANULAR_MIN_SIGNALS = 3;
export const STALE_GENERATING_LOCK_MS = 60_000;

export function isValidFrictionSignalType(raw: unknown): raw is FrictionSignalType {
  return (
    typeof raw === "string" &&
    FRICTION_SIGNAL_TYPES.includes(raw.trim() as FrictionSignalType)
  );
}

export function buildSubtopicTargetKey(subtopicId: string): string {
  return `subtopic:${subtopicId.trim()}`;
}

export function buildRubricCriterionTargetKey(taskId: string, criterionId: string): string {
  return `task:${taskId.trim()}:crit:${criterionId.trim()}`;
}

export interface FrictionThresholdInput {
  uniqueAffectedCount: number;
  cohortActiveCount: number;
  thresholdPct?: number;
  minSamples?: number;
  minGranularSignals?: number;
}

export interface FrictionThresholdEvaluation {
  uniqueAffectedCount: number;
  cohortActiveCount: number;
  frictionPct: number;
  thresholdPct: number;
  minSamples: number;
  isCohortKAnonymous: boolean;
  isGranularSignalSuppressed: boolean;
  thresholdExceeded: boolean;
}

/**
 * Evaluates cohort friction percentage and k-anonymity privacy floors without exposing PII.
 */
export function evaluateFrictionThreshold(
  input: FrictionThresholdInput
): FrictionThresholdEvaluation {
  const thresholdPct = Math.min(
    80,
    Math.max(15, Number(input.thresholdPct ?? DEFAULT_FRICTION_THRESHOLD_PCT) || DEFAULT_FRICTION_THRESHOLD_PCT)
  );
  const minSamples = Math.max(
    1,
    Math.floor(Number(input.minSamples ?? DEFAULT_FRICTION_MIN_SAMPLES) || DEFAULT_FRICTION_MIN_SAMPLES)
  );
  const minGranularSignals = Math.max(
    1,
    Math.floor(Number(input.minGranularSignals ?? DEFAULT_GRANULAR_MIN_SIGNALS) || DEFAULT_GRANULAR_MIN_SIGNALS)
  );

  const uniqueAffectedCount = Math.max(0, Math.floor(Number(input.uniqueAffectedCount) || 0));
  const cohortActiveCount = Math.max(0, Math.floor(Number(input.cohortActiveCount) || 0));

  const isCohortKAnonymous = cohortActiveCount >= minSamples;
  const isGranularSignalSuppressed =
    !isCohortKAnonymous || (uniqueAffectedCount > 0 && uniqueAffectedCount < minGranularSignals);

  const rawPct =
    cohortActiveCount > 0
      ? Math.min(100, Math.round((uniqueAffectedCount / cohortActiveCount) * 1000) / 10)
      : 0;

  const thresholdExceeded =
    isCohortKAnonymous &&
    uniqueAffectedCount >= Math.min(minSamples, minGranularSignals) &&
    rawPct >= thresholdPct;

  return {
    uniqueAffectedCount: isGranularSignalSuppressed ? 0 : uniqueAffectedCount,
    cohortActiveCount,
    frictionPct: isCohortKAnonymous ? rawPct : 0,
    thresholdPct,
    minSamples,
    isCohortKAnonymous,
    isGranularSignalSuppressed,
    thresholdExceeded,
  };
}

export function isRemediationLockStale(
  updatedAt: Date | string,
  now: Date = new Date(),
  staleMs = STALE_GENERATING_LOCK_MS
): boolean {
  const ts = updatedAt instanceof Date ? updatedAt.getTime() : new Date(updatedAt).getTime();
  if (Number.isNaN(ts)) return true;
  return now.getTime() - ts >= staleMs;
}
