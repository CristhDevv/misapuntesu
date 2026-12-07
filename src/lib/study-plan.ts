import type { SessionVideoClipViewItem } from "./session-clips";

export type TopicMasteryStatus = "NOT_STARTED" | "IN_PROGRESS" | "MASTERED";

export type LearningGoalSource = "AGENT" | "MANUAL";
export type LearningGoalStatus = "SUGGESTED" | "ACTIVE" | "COMPLETED" | "DISMISSED";
export type LearningGoalMetricType =
  | "MANUAL"
  | "TOPICS_MASTERED"
  | "TASKS_COMPLETED"
  | "FLASHCARDS_MASTERED"
  | "RECALL_GREEN";

export interface StudyTopicResource {
  id: string;
  title: string;
  url: string;
  type?: string;
}

export interface GoalCriterionItem {
  id: string;
  label: string;
  done: boolean;
}

export interface LinkedStudyTopicSummary {
  topicId: string;
  title: string;
  unitLabel: string;
  learningOutcome: string;
  reason: string;
  masteryStatus: TopicMasteryStatus;
  estimatedMinutes: number | null;
  subjectId: string;
  videoClips?: SessionVideoClipViewItem[];
}

export interface StudyTopicViewItem {
  id: string;
  subjectId: string;
  cohortId: string | null;
  externalKey: string | null;
  unitLabel: string;
  orderIndex: number;
  title: string;
  learningOutcome: string;
  description: string;
  estimatedMinutes: number | null;
  resources: StudyTopicResource[];
  linkedNoteId: string | null;
  linkedNoteTitle: string | null;
  linkedSessionId: string | null;
  linkedSessionTitle: string | null;
  masteryStatus: TopicMasteryStatus;
  videoClips?: SessionVideoClipViewItem[];
  linkedTasks: Array<{
    taskId: string;
    title: string;
    type: string;
    dueDate: Date | string;
    dueTime: string;
    reason: string;
    isCompleted: boolean;
  }>;
}

export interface LearningGoalViewItem {
  id: string;
  subjectId: string | null;
  subjectName: string | null;
  subjectEmoji: string | null;
  subjectColor: string | null;
  externalKey: string | null;
  title: string;
  description: string;
  source: LearningGoalSource;
  status: LearningGoalStatus;
  metricType: LearningGoalMetricType;
  targetValue: number;
  currentValue: number;
  progressPercent: number;
  unit: string;
  criteria: GoalCriterionItem[];
  dueDate: Date | string | null;
}

export const TOPIC_MASTERY_META: Record<
  TopicMasteryStatus,
  { label: string; shortLabel: string; badgeCls: string; dotCls: string }
> = {
  NOT_STARTED: {
    label: "Por empezar",
    shortLabel: "Pendiente",
    badgeCls: "bg-[#F2F2F7] text-[#636366] border-black/5",
    dotCls: "bg-[#8E8E93]",
  },
  IN_PROGRESS: {
    label: "Estudiando",
    shortLabel: "Estudiando",
    badgeCls: "bg-amber-50 text-amber-800 border-amber-200",
    dotCls: "bg-amber-500",
  },
  MASTERED: {
    label: "Dominado",
    shortLabel: "Dominado",
    badgeCls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotCls: "bg-emerald-500",
  },
};

export const GOAL_METRIC_LABELS: Record<LearningGoalMetricType, string> = {
  MANUAL: "Criterios o conteo manual",
  TOPICS_MASTERED: "Automática: temas dominados",
  TASKS_COMPLETED: "Automática: entregas completadas",
  FLASHCARDS_MASTERED: "Automática: flashcards dominadas",
  RECALL_GREEN: "Automática: apuntes listos (Verde)",
};

export function normalizeExternalKey(raw?: string | null): string | null {
  if (!raw) return null;
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_\-:.]/g, "")
    .slice(0, 120);
  return clean || null;
}

export function normalizeTopicMastery(raw?: string | null): TopicMasteryStatus {
  if (raw === "IN_PROGRESS" || raw === "MASTERED") return raw;
  return "NOT_STARTED";
}

export function normalizeGoalStatus(raw?: string | null): LearningGoalStatus {
  if (raw === "SUGGESTED" || raw === "COMPLETED" || raw === "DISMISSED") return raw;
  return "ACTIVE";
}

export function normalizeGoalMetricType(raw?: string | null): LearningGoalMetricType {
  if (
    raw === "TOPICS_MASTERED" ||
    raw === "TASKS_COMPLETED" ||
    raw === "FLASHCARDS_MASTERED" ||
    raw === "RECALL_GREEN"
  ) {
    return raw;
  }
  return "MANUAL";
}

export function parseTopicResources(raw?: string | null): StudyTopicResource[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item, idx) => {
        if (!item || typeof item !== "object") return null;
        const obj = item as Record<string, unknown>;
        const title = String(obj.title || "Recurso").trim();
        const url = String(obj.url || "").trim();
        if (!url) return null;
        return {
          id: String(obj.id || `res_${idx + 1}`),
          title,
          url,
          type: obj.type ? String(obj.type) : undefined,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  } catch {
    return [];
  }
}

export function parseGoalCriteria(raw?: string | null): GoalCriterionItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item, idx) => {
        if (typeof item === "string") {
          const label = item.trim();
          return label ? { id: `crit_${idx + 1}`, label, done: false } : null;
        }
        if (!item || typeof item !== "object") return null;
        const obj = item as Record<string, unknown>;
        const label = String(obj.label || obj.title || "").trim();
        if (!label) return null;
        return {
          id: String(obj.id || `crit_${idx + 1}`),
          label,
          done: Boolean(obj.done),
        };
      })
      .filter((x): x is GoalCriterionItem => x !== null);
  } catch {
    return [];
  }
}

export function toggleGoalCriterion(
  criteria: GoalCriterionItem[],
  criterionId: string
): GoalCriterionItem[] {
  return criteria.map((c) => (c.id === criterionId ? { ...c, done: !c.done } : c));
}

export function computeGoalProgressPercent(currentValue: number, targetValue: number): number {
  const target = Math.max(0.0001, Number(targetValue) || 1);
  const current = Math.max(0, Number(currentValue) || 0);
  return Math.min(100, Math.round((current / target) * 100));
}

export function groupTopicsByUnit<T extends { unitLabel: string; orderIndex: number }>(
  topics: T[]
): Array<{ unitLabel: string; items: T[] }> {
  const ordered = [...topics].sort((a, b) => a.orderIndex - b.orderIndex);
  const map = new Map<string, T[]>();
  for (const t of ordered) {
    const label = (t.unitLabel || "General").trim() || "General";
    const list = map.get(label) ?? [];
    list.push(t);
    map.set(label, list);
  }
  return Array.from(map.entries()).map(([unitLabel, items]) => ({ unitLabel, items }));
}

export function computeTaskReadiness(
  linkedTopics: Array<{ masteryStatus: TopicMasteryStatus }>
): {
  total: number;
  mastered: number;
  inProgress: number;
  notStarted: number;
  percent: number;
  isReady: boolean;
} {
  const total = linkedTopics.length;
  const mastered = linkedTopics.filter((t) => t.masteryStatus === "MASTERED").length;
  const inProgress = linkedTopics.filter((t) => t.masteryStatus === "IN_PROGRESS").length;
  const notStarted = total - mastered - inProgress;
  const percent = total === 0 ? 100 : Math.round((mastered / total) * 100);
  return {
    total,
    mastered,
    inProgress,
    notStarted,
    percent,
    isReady: total === 0 || mastered === total,
  };
}
