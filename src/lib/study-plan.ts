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

export interface ConceptQuickQuiz {
  prompt: string;
  options: Array<{ id: string; text: string }>;
  correctOptionId: string;
  explanation: string;
}

export interface StudyConceptItem {
  id: string;
  title: string;
  plainExplanation: string;
  everydayExample: string;
  technicalDefinition?: string;
  howUsedInTask?: string;
  studyPrompt?: string;
  quickQuiz?: ConceptQuickQuiz;
}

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
  concepts?: StudyConceptItem[];
  understoodConceptIds?: string[];
}

export interface StudyTopicViewItem {
  id: string;
  subjectId: string;
  cohortId: string | null;
  externalKey: string | null;
  parentExternalKey?: string | null;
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
  concepts?: StudyConceptItem[];
  understoodConceptIds?: string[];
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

export function extractUnitChronologicalOrder(unitLabel: string): number {
  const clean = (unitLabel || "").trim().toLowerCase();
  if (!clean || clean === "general" || clean === "otros") return 9999;
  const match = clean.match(/(?:semana|sem\.?|unidad|m[oó]dulo|corte|tema|bloque)\s*#?\s*(\d+)/i);
  if (match) return Number(match[1]) || 0;
  const anyNum = clean.match(/(\d+)/);
  if (anyNum) return 100 + (Number(anyNum[1]) || 0);
  return 5000;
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
  return Array.from(map.entries())
    .map(([unitLabel, items]) => ({
      unitLabel,
      items,
      sortKey: extractUnitChronologicalOrder(unitLabel),
      minOrder: Math.min(...items.map((i) => i.orderIndex)),
    }))
    .sort((a, b) => {
      if (a.sortKey !== b.sortKey) return a.sortKey - b.sortKey;
      return a.minOrder - b.minOrder;
    })
    .map(({ unitLabel, items }) => ({ unitLabel, items }));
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

export function buildConceptSlugId(title: string, fallbackIndex = 0): string {
  const slug = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return slug ? `c_${slug}` : `c_concepto_${fallbackIndex + 1}`;
}

export function normalizeStudyConceptsList(rawItems: unknown): StudyConceptItem[] {
  if (!Array.isArray(rawItems)) return [];
  const seen = new Set<string>();
  const result: StudyConceptItem[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const title = String(obj.title || obj.nombre || "").trim();
    if (!title) continue;
    const rawId = typeof obj.id === "string" ? obj.id.trim() : "";
    const id = rawId || buildConceptSlugId(title, i);
    if (seen.has(id)) continue;
    seen.add(id);

    const plainExplanation = String(
      obj.plainExplanation || obj.whatIs || obj.queEs || obj.explanation || ""
    ).trim();
    const everydayExample = String(
      obj.everydayExample || obj.example || obj.ejemplo || ""
    ).trim();
    const howUsedInTask = String(
      obj.howUsedInTask || obj.taskApplication || obj.comoSeUsa || ""
    ).trim();
    const technicalDefinition = String(
      obj.technicalDefinition || obj.definicionTecnica || obj.formalDefinition || ""
    ).trim();
    const studyPrompt = String(
      obj.studyPrompt || obj.promptParaIA || obj.aiPrompt || obj.prompt || ""
    ).trim();

    let quickQuiz: ConceptQuickQuiz | undefined;
    if (obj.quickQuiz && typeof obj.quickQuiz === "object") {
      const q = obj.quickQuiz as Record<string, unknown>;
      const prompt = String(q.prompt || q.question || "").trim();
      const rawOpts = Array.isArray(q.options) ? q.options : [];
      const options = rawOpts
        .map((opt, oIdx) => {
          if (typeof opt === "string") {
            const text = opt.trim();
            return text ? { id: String.fromCharCode(97 + oIdx), text } : null;
          }
          if (opt && typeof opt === "object") {
            const o = opt as Record<string, unknown>;
            const text = String(o.text || o.label || "").trim();
            const optId = String(o.id || String.fromCharCode(97 + oIdx)).trim();
            return text ? { id: optId, text } : null;
          }
          return null;
        })
        .filter((x): x is { id: string; text: string } => x !== null)
        .slice(0, 4);
      const correctOptionId = String(q.correctOptionId || options[0]?.id || "a").trim();
      const explanation = String(q.explanation || "").trim();
      if (prompt && options.length >= 2) {
        quickQuiz = { prompt, options, correctOptionId, explanation };
      }
    }

    result.push({
      id,
      title,
      plainExplanation: plainExplanation || "Concepto clave necesario para desarrollar este tema.",
      everydayExample,
      ...(technicalDefinition ? { technicalDefinition } : {}),
      ...(howUsedInTask ? { howUsedInTask } : {}),
      ...(studyPrompt ? { studyPrompt } : {}),
      ...(quickQuiz ? { quickQuiz } : {}),
    });
  }

  return result.slice(0, 12);
}

export function parseStudyConcepts(raw?: string | null): StudyConceptItem[] {
  if (!raw || !raw.trim()) return [];
  try {
    return normalizeStudyConceptsList(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function serializeStudyConcepts(rawItems: unknown): string {
  return JSON.stringify(normalizeStudyConceptsList(rawItems));
}

export function mergeTopicAndTaskConcepts(
  topicConcepts: StudyConceptItem[],
  taskSpecificConcepts: StudyConceptItem[]
): StudyConceptItem[] {
  if (taskSpecificConcepts.length === 0) return topicConcepts;
  if (topicConcepts.length === 0) return taskSpecificConcepts;

  const byKey = new Map<string, StudyConceptItem>();
  for (const c of topicConcepts) {
    byKey.set(c.id, c);
  }
  for (const tc of taskSpecificConcepts) {
    const existing = byKey.get(tc.id);
    byKey.set(
      tc.id,
      existing
        ? {
            ...existing,
            ...tc,
            plainExplanation: tc.plainExplanation || existing.plainExplanation,
            everydayExample: tc.everydayExample || existing.everydayExample,
            howUsedInTask: tc.howUsedInTask || existing.howUsedInTask,
            studyPrompt: tc.studyPrompt || existing.studyPrompt,
          }
        : tc
    );
  }
  return Array.from(byKey.values()).slice(0, 12);
}

/**
 * Construye un prompt listo para copiar y pegar en cualquier IA externa (ChatGPT, Gemini, Claude)
 * para dominar un concepto general en 4 pasos (definición técnica, fácil, ejemplos y ejercicios).
 */
export function buildConceptTutorPrompt(input: {
  conceptTitle: string;
  topicTitle?: string;
  subjectName?: string;
  taskContext?: string;
  customPrompt?: string;
}): string {
  const custom = (input.customPrompt || "").trim();
  if (custom) return custom;

  const title = input.conceptTitle.trim() || "este concepto";
  const topic = (input.topicTitle || "").trim();
  const subject = (input.subjectName || "").trim();
  const context = (input.taskContext || "").trim();

  const headerParts = [`Explícame el concepto "${title}"`];
  if (topic && topic.toLowerCase() !== title.toLowerCase()) {
    headerParts.push(`del tema "${topic}"`);
  }
  if (subject) {
    headerParts.push(`de la materia "${subject}"`);
  }
  if (context) {
    headerParts.push(`(enfocado en: ${context})`);
  }

  return `${headerParts.join(" ")}.

Por favor enséñamelo paso a paso con esta estructura exacta:
1. Definición técnica: precisa y formal para usar en trabajos y parciales.
2. Definición fácil de entender: explicada en lenguaje sencillo y cotidiano, sin enredos.
3. Ejemplos reales y fáciles de entender: casos prácticos de la vida diaria y aplicados a esta actividad.
4. Ejercicios prácticos interactivos: hazme preguntas o ejercicios prácticos uno a la vez, espera mi respuesta, dame retroalimentación y dime explícitamente cuando consideres que ya domino el concepto para darlo por finalizado.`;
}

export function parseUnderstoodConceptIds(raw?: string | null): string[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean))
    );
  } catch {
    return [];
  }
}

export function toggleUnderstoodConceptId(
  currentIds: string[],
  conceptId: string,
  forceUnderstood?: boolean
): string[] {
  const cleanId = conceptId.trim();
  if (!cleanId) return currentIds;
  const set = new Set(currentIds);
  const nextValue = typeof forceUnderstood === "boolean" ? forceUnderstood : !set.has(cleanId);
  if (nextValue) {
    set.add(cleanId);
  } else {
    set.delete(cleanId);
  }
  return Array.from(set);
}

export function deriveTopicMasteryFromConcepts(
  concepts: Array<{ id: string }>,
  understoodIds: string[],
  fallbackMastery: TopicMasteryStatus = "NOT_STARTED"
): TopicMasteryStatus {
  if (!concepts || concepts.length === 0) return fallbackMastery;
  const understoodSet = new Set(understoodIds);
  const doneCount = concepts.filter((c) => understoodSet.has(c.id)).length;
  if (doneCount === 0) return "NOT_STARTED";
  if (doneCount >= concepts.length) return "MASTERED";
  return "IN_PROGRESS";
}

export function computeTaskConceptReadiness(
  linkedTopics: Array<{
    topicId: string;
    title: string;
    concepts?: StudyConceptItem[];
    understoodConceptIds?: string[];
  }>
): {
  totalConcepts: number;
  understoodCount: number;
  pendingCount: number;
  pendingConcepts: Array<{ topicId: string; topicTitle: string; concept: StudyConceptItem }>;
} {
  let totalConcepts = 0;
  let understoodCount = 0;
  const pendingConcepts: Array<{ topicId: string; topicTitle: string; concept: StudyConceptItem }> = [];

  for (const topic of linkedTopics) {
    const concepts = topic.concepts ?? [];
    const understoodSet = new Set(topic.understoodConceptIds ?? []);
    totalConcepts += concepts.length;
    for (const concept of concepts) {
      if (understoodSet.has(concept.id)) {
        understoodCount += 1;
      } else {
        pendingConcepts.push({
          topicId: topic.topicId,
          topicTitle: topic.title,
          concept,
        });
      }
    }
  }

  return {
    totalConcepts,
    understoodCount,
    pendingCount: Math.max(0, totalConcepts - understoodCount),
    pendingConcepts,
  };
}
