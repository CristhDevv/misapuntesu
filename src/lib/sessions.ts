export interface ClassSessionTopic {
  title: string;
  easyExplanation: string;
  teacherExamples: string;
  startMinute: number;
}

export const EXAM_TASK_TYPES = ["EXAM", "QUIZ"] as const;
export const DELIVERABLE_TASK_TYPES = ["HOMEWORK", "READING"] as const;

export function isExamTaskType(type?: string | null): boolean {
  return type === "EXAM" || type === "QUIZ";
}

export function isDeliverableTaskType(type?: string | null): boolean {
  return !isExamTaskType(type);
}

export function parseSessionTopics(topicsJson?: string | null): ClassSessionTopic[] {
  if (!topicsJson) return [];
  try {
    const parsed = JSON.parse(topicsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => ({
        title: String(item?.title || item?.titulo || "Tema sin título").trim(),
        easyExplanation: String(
          item?.easyExplanation || item?.explicacion || ""
        ).trim(),
        teacherExamples: String(
          item?.teacherExamples || item?.ejemplos || ""
        ).trim(),
        startMinute: Number(item?.startMinute ?? item?.minuto ?? 0) || 0,
      }))
      .sort((a, b) => a.startMinute - b.startMinute);
  } catch {
    return [];
  }
}

export function formatSessionDuration(durationSeconds?: number | null): string {
  const sec = Math.max(0, Number(durationSeconds) || 0);
  if (sec < 60) return `${sec}s`;
  const totalMin = Math.round(sec / 60);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}
