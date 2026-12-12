import { prisma } from "@/lib/prisma";
import { calendarDaysUntilBogota, computeMasteryPct } from "@/lib/solar-system";

export interface SolarSubjectStats {
  topicsTotal: number;
  topicsMastered: number;
  masteryPct: number;
  pendingTasks: number;
  nextDueDays: number | null;
  nextDueTitle: string | null;
}

/**
 * Estadísticas por materia para el Sistema Solar Académico:
 * dominio del temario (anillo), entregas pendientes (lunas) y próxima entrega (cometa).
 */
export async function getSolarSubjectStats(
  userId: string,
  subjectIds: string[],
  now: Date = new Date()
): Promise<Map<string, SolarSubjectStats>> {
  const result = new Map<string, SolarSubjectStats>();
  for (const id of subjectIds) {
    result.set(id, {
      topicsTotal: 0,
      topicsMastered: 0,
      masteryPct: 0,
      pendingTasks: 0,
      nextDueDays: null,
      nextDueTitle: null,
    });
  }
  if (subjectIds.length === 0) return result;

  const [topics, tasks] = await Promise.all([
    prisma.studyTopic.findMany({
      where: { subjectId: { in: subjectIds } },
      select: { id: true, subjectId: true },
    }),
    prisma.taskAssignment.findMany({
      where: { subjectId: { in: subjectIds }, isCompleted: false },
      select: { subjectId: true, title: true, dueDate: true, dueAtUtc: true },
    }),
  ]);

  const topicSubject = new Map<string, string>();
  for (const t of topics) {
    topicSubject.set(t.id, t.subjectId);
    const stats = result.get(t.subjectId);
    if (stats) stats.topicsTotal += 1;
  }

  if (topics.length > 0) {
    const mastered = await prisma.studentTopicProgress.findMany({
      where: {
        userId,
        masteryStatus: "MASTERED",
        topicId: { in: topics.map((t) => t.id) },
      },
      select: { topicId: true },
    });
    for (const row of mastered) {
      const subjectId = topicSubject.get(row.topicId);
      const stats = subjectId ? result.get(subjectId) : undefined;
      if (stats) stats.topicsMastered += 1;
    }
  }

  const upcoming = new Map<string, { due: Date; title: string }>();
  for (const task of tasks) {
    const due = task.dueAtUtc ?? task.dueDate;
    if (due.getTime() < now.getTime()) continue;
    const stats = result.get(task.subjectId);
    if (!stats) continue;
    stats.pendingTasks += 1;
    const current = upcoming.get(task.subjectId);
    if (!current || due.getTime() < current.due.getTime()) {
      upcoming.set(task.subjectId, { due, title: task.title });
    }
  }

  for (const [subjectId, stats] of result.entries()) {
    stats.masteryPct = computeMasteryPct(stats.topicsMastered, stats.topicsTotal);
    const next = upcoming.get(subjectId);
    if (next) {
      stats.nextDueDays = Math.max(0, calendarDaysUntilBogota(now, next.due));
      stats.nextDueTitle = next.title;
    }
  }

  return result;
}
