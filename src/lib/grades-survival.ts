export interface GradeEvalItemInput {
  id?: string;
  name: string;
  weight: number;
  score: number | null;
  maxScore: number;
}

export interface GradeSurvivalResult {
  currentWeightedScore: number;
  evaluatedWeight: number;
  remainingWeight: number;
  currentAverageOn5: number | null;
  neededToPass30: number | null;
  neededForTarget: number | null;
  targetGrade: number;
  status: "SAFE" | "ON_TRACK" | "AT_RISK" | "IMPOSSIBLE" | "COMPLETED";
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function computeGradeSurvival(
  items: GradeEvalItemInput[],
  targetGrade = 4.3
): GradeSurvivalResult {
  const safeTarget = Number.isFinite(targetGrade)
    ? clamp(targetGrade, 0, 5)
    : 4.3;

  let evaluatedWeight = 0;
  let currentWeightedScore = 0;

  for (const item of items) {
    const weight = Number(item.weight);
    if (!Number.isFinite(weight) || weight <= 0) continue;

    if (
      item.score !== null &&
      item.score !== undefined &&
      Number.isFinite(Number(item.score))
    ) {
      const maxScore =
        Number.isFinite(Number(item.maxScore)) && Number(item.maxScore) > 0
          ? Number(item.maxScore)
          : 5.0;
      const normalizedOn5 = clamp((Number(item.score) / maxScore) * 5, 0, 5);
      evaluatedWeight += weight;
      currentWeightedScore += normalizedOn5 * (weight / 100);
    }
  }

  const remainingWeight = Math.max(0, 100 - evaluatedWeight);
  const currentAverageOn5 =
    evaluatedWeight > 0
      ? round2(currentWeightedScore / (evaluatedWeight / 100))
      : null;

  if (remainingWeight <= 0) {
    return {
      currentWeightedScore: round2(currentWeightedScore),
      evaluatedWeight: round2(evaluatedWeight),
      remainingWeight: 0,
      currentAverageOn5,
      neededToPass30: null,
      neededForTarget: null,
      targetGrade: round2(safeTarget),
      status: "COMPLETED",
    };
  }

  const remainingFraction = remainingWeight / 100;
  const rawNeededToPass = (3.0 - currentWeightedScore) / remainingFraction;
  const rawNeededForTarget =
    (safeTarget - currentWeightedScore) / remainingFraction;

  const neededToPass30 = round2(Math.max(0, rawNeededToPass));
  const neededForTarget = round2(Math.max(0, rawNeededForTarget));

  let status: GradeSurvivalResult["status"];
  if (neededToPass30 > 5.0) {
    status = "IMPOSSIBLE";
  } else if (neededToPass30 <= 0) {
    status = "SAFE";
  } else if (
    neededToPass30 >= 3.8 ||
    (currentAverageOn5 !== null && currentAverageOn5 < 3.0)
  ) {
    status = "AT_RISK";
  } else {
    status = "ON_TRACK";
  }

  return {
    currentWeightedScore: round2(currentWeightedScore),
    evaluatedWeight: round2(evaluatedWeight),
    remainingWeight: round2(remainingWeight),
    currentAverageOn5,
    neededToPass30,
    neededForTarget,
    targetGrade: round2(safeTarget),
    status,
  };
}

export interface CareerSubjectSummaryInput {
  id: string;
  name: string;
  semesterLabel: string;
  credits: number;
  isArchived: boolean;
  currentAverageOn5: number | null;
}

export interface CareerSummaryResult {
  totalCredits: number;
  activeCredits: number;
  historicalGpa: number | null;
  semesters: Array<{
    semesterLabel: string;
    subjectsCount: number;
    credits: number;
    gpa: number | null;
  }>;
}

function computeWeightedGpa(
  subjects: CareerSubjectSummaryInput[]
): number | null {
  const graded = subjects.filter(
    (s) =>
      s.currentAverageOn5 !== null &&
      s.currentAverageOn5 !== undefined &&
      Number.isFinite(s.currentAverageOn5)
  );
  if (graded.length === 0) return null;

  let weightedSum = 0;
  let totalCredits = 0;
  for (const sub of graded) {
    const credits = Math.max(0, Math.round(Number(sub.credits) || 0));
    weightedSum += (sub.currentAverageOn5 as number) * credits;
    totalCredits += credits;
  }

  if (totalCredits > 0) {
    return round2(weightedSum / totalCredits);
  }

  const simpleSum = graded.reduce(
    (acc, s) => acc + (s.currentAverageOn5 as number),
    0
  );
  return round2(simpleSum / graded.length);
}

export function computeCareerSummary(
  subjects: CareerSubjectSummaryInput[]
): CareerSummaryResult {
  let totalCredits = 0;
  let activeCredits = 0;

  const bySemester = new Map<string, CareerSubjectSummaryInput[]>();

  for (const sub of subjects) {
    const credits = Math.max(0, Math.round(Number(sub.credits) || 0));
    totalCredits += credits;
    if (!sub.isArchived) {
      activeCredits += credits;
    }

    const label = (sub.semesterLabel || "").trim() || "Semestre Actual";
    const group = bySemester.get(label);
    if (group) {
      group.push(sub);
    } else {
      bySemester.set(label, [sub]);
    }
  }

  const semesters: CareerSummaryResult["semesters"] = [];
  for (const [semesterLabel, group] of bySemester.entries()) {
    const credits = group.reduce(
      (acc, s) => acc + Math.max(0, Math.round(Number(s.credits) || 0)),
      0
    );
    semesters.push({
      semesterLabel,
      subjectsCount: group.length,
      credits,
      gpa: computeWeightedGpa(group),
    });
  }

  return {
    totalCredits,
    activeCredits,
    historicalGpa: computeWeightedGpa(subjects),
    semesters,
  };
}
