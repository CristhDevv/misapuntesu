"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { parseCalendarDate } from "@/lib/utils";
import {
  deriveTopicMasteryFromConcepts,
  normalizeExternalKey,
  normalizeGoalMetricType,
  normalizeGoalStatus,
  normalizeTopicMastery,
  parseGoalCriteria,
  parseStudyConcepts,
  parseUnderstoodConceptIds,
  serializeStudyConcepts,
  toggleGoalCriterion,
  toggleUnderstoodConceptId,
  TopicMasteryStatus,
} from "@/lib/study-plan";
import { generateStudyConceptsAI } from "@/lib/ai/study-concepts-ai";
import { resolveSubjectAccess } from "@/server/study-plan-queries";

type ActionResponse<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: string };

function safeRevalidate(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Safe outside Next.js HTTP context (unit tests)
  }
}

export async function upsertStudyTopicAction(rawData: {
  id?: string;
  subjectId: string;
  externalKey?: string | null;
  unitLabel?: string;
  orderIndex?: number;
  title: string;
  learningOutcome?: string;
  description?: string;
  estimatedMinutes?: number | null;
  resources?: Array<{ id?: string; title: string; url: string; type?: string }>;
  concepts?: unknown;
  linkedNoteId?: string | null;
  linkedSessionId?: string | null;
  linkedTaskIds?: string[];
}): Promise<ActionResponse<{ id: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const access = await resolveSubjectAccess(rawData.subjectId, user.id);
    if (!access || !access.canManage) {
      return { success: false, error: "No tienes permisos para editar el temario de esta materia." };
    }

    const title = String(rawData.title || "").trim();
    if (!title) return { success: false, error: "El título del tema es obligatorio." };

    const externalKey = normalizeExternalKey(rawData.externalKey);
    const unitLabel = String(rawData.unitLabel || "General").trim() || "General";
    const resourcesJson = JSON.stringify(
      (rawData.resources || [])
        .filter((r) => r && r.url)
        .map((r, i) => ({
          id: r.id || `res_${Date.now()}_${i}`,
          title: String(r.title || "Recurso").trim(),
          url: String(r.url).trim(),
          ...(r.type ? { type: r.type } : {}),
        }))
    );

    const payload = {
      subjectId: access.subject.id,
      cohortId: access.subject.cohortId ?? null,
      userId: access.subject.cohortId ? null : user.id,
      ...(externalKey ? { externalKey } : {}),
      unitLabel,
      orderIndex: Math.max(0, Number(rawData.orderIndex ?? 0) || 0),
      title,
      learningOutcome: String(rawData.learningOutcome || "").trim(),
      description: String(rawData.description || "").trim(),
      estimatedMinutes:
        rawData.estimatedMinutes && Number(rawData.estimatedMinutes) > 0
          ? Math.round(Number(rawData.estimatedMinutes))
          : null,
      resourcesJson,
      ...(rawData.concepts !== undefined
        ? { conceptsJson: serializeStudyConcepts(rawData.concepts) }
        : {}),
      linkedNoteId: rawData.linkedNoteId || null,
      linkedSessionId: rawData.linkedSessionId || null,
    };

    let topicId: string;
    if (rawData.id) {
      const updated = await prisma.studyTopic.update({
        where: { id: rawData.id },
        data: payload,
        select: { id: true },
      });
      topicId = updated.id;
    } else if (externalKey) {
      const upserted = await prisma.studyTopic.upsert({
        where: {
          subjectId_externalKey: {
            subjectId: access.subject.id,
            externalKey,
          },
        },
        update: payload,
        create: payload,
        select: { id: true },
      });
      topicId = upserted.id;
    } else {
      const created = await prisma.studyTopic.create({
        data: payload,
        select: { id: true },
      });
      topicId = created.id;
    }

    if (Array.isArray(rawData.linkedTaskIds)) {
      await prisma.taskStudyTopic.deleteMany({ where: { topicId } });
      if (rawData.linkedTaskIds.length > 0) {
        await prisma.taskStudyTopic.createMany({
          data: rawData.linkedTaskIds.map((taskId, idx) => ({
            taskId,
            topicId,
            orderIndex: idx,
          })),
          skipDuplicates: true,
        });
      }
    }

    safeRevalidate("/");
    safeRevalidate(`/subjects/${access.subject.id}`);
    return { success: true, data: { id: topicId } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteStudyTopicAction(
  topicId: string
): Promise<ActionResponse<boolean>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const topic = await prisma.studyTopic.findUnique({
      where: { id: topicId },
      select: { id: true, subjectId: true },
    });
    if (!topic) return { success: false, error: "Tema no encontrado." };

    const access = await resolveSubjectAccess(topic.subjectId, user.id);
    if (!access || !access.canManage) {
      return { success: false, error: "No tienes permisos para eliminar este tema." };
    }

    await prisma.studyTopic.delete({ where: { id: topic.id } });
    safeRevalidate("/");
    safeRevalidate(`/subjects/${topic.subjectId}`);
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function setStudentTopicMasteryAction(
  topicId: string,
  masteryStatus: TopicMasteryStatus,
  explicitUserId?: string
): Promise<ActionResponse<{ topicId: string; masteryStatus: TopicMasteryStatus }>> {
  try {
    const userId = explicitUserId || (await getCurrentUser())?.id;
    if (!userId) return { success: false, error: "Debes iniciar sesión." };

    const topic = await prisma.studyTopic.findUnique({
      where: { id: topicId },
      select: { id: true, subjectId: true },
    });
    if (!topic) return { success: false, error: "Tema no encontrado." };

    const access = await resolveSubjectAccess(topic.subjectId, userId);
    if (!access || !access.canView) {
      return { success: false, error: "No tienes acceso a esta materia." };
    }

    const nextMastery = normalizeTopicMastery(masteryStatus);
    await prisma.studentTopicProgress.upsert({
      where: { userId_topicId: { userId, topicId: topic.id } },
      update: { masteryStatus: nextMastery },
      create: { userId, topicId: topic.id, masteryStatus: nextMastery },
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${topic.subjectId}`);
    return { success: true, data: { topicId: topic.id, masteryStatus: nextMastery } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function toggleConceptUnderstoodAction(
  topicId: string,
  conceptId: string,
  understood?: boolean,
  explicitUserId?: string
): Promise<
  ActionResponse<{
    topicId: string;
    understoodConceptIds: string[];
    masteryStatus: TopicMasteryStatus;
  }>
> {
  try {
    const userId = explicitUserId || (await getCurrentUser())?.id;
    if (!userId) return { success: false, error: "Debes iniciar sesión." };

    const topic = await prisma.studyTopic.findUnique({
      where: { id: topicId },
      select: { id: true, subjectId: true, conceptsJson: true },
    });
    if (!topic) return { success: false, error: "Tema no encontrado." };

    const access = await resolveSubjectAccess(topic.subjectId, userId);
    if (!access || !access.canView) {
      return { success: false, error: "No tienes acceso a esta materia." };
    }

    const existing = await prisma.studentTopicProgress.findUnique({
      where: { userId_topicId: { userId, topicId: topic.id } },
      select: { masteryStatus: true, understoodConceptIdsJson: true },
    });

    const currentIds = parseUnderstoodConceptIds(existing?.understoodConceptIdsJson);
    const nextIds = toggleUnderstoodConceptId(currentIds, conceptId, understood);
    const concepts = parseStudyConcepts(topic.conceptsJson);
    const nextMastery = deriveTopicMasteryFromConcepts(
      concepts,
      nextIds,
      normalizeTopicMastery(existing?.masteryStatus)
    );

    await prisma.studentTopicProgress.upsert({
      where: { userId_topicId: { userId, topicId: topic.id } },
      update: {
        understoodConceptIdsJson: JSON.stringify(nextIds),
        masteryStatus: nextMastery,
      },
      create: {
        userId,
        topicId: topic.id,
        understoodConceptIdsJson: JSON.stringify(nextIds),
        masteryStatus: nextMastery,
      },
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${topic.subjectId}`);
    return {
      success: true,
      data: { topicId: topic.id, understoodConceptIds: nextIds, masteryStatus: nextMastery },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function generateTopicConceptsAction(
  topicId: string,
  taskId?: string,
  forceRegenerate = false
): Promise<ActionResponse<{ topicId: string; count: number }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const topic = await prisma.studyTopic.findUnique({
      where: { id: topicId },
      include: {
        subject: { select: { id: true, name: true } },
      },
    });
    if (!topic) return { success: false, error: "Tema no encontrado." };

    const access = await resolveSubjectAccess(topic.subjectId, user.id);
    if (!access || !access.canManage) {
      return { success: false, error: "No tienes permisos para aterrizar este tema." };
    }

    const existingConcepts = parseStudyConcepts(topic.conceptsJson);
    if (existingConcepts.length > 0 && !forceRegenerate) {
      return { success: true, data: { topicId: topic.id, count: existingConcepts.length } };
    }

    let taskContext: { title?: string; description?: string; reason?: string } = {};
    if (taskId) {
      const link = await prisma.taskStudyTopic.findUnique({
        where: { taskId_topicId: { taskId, topicId: topic.id } },
        include: {
          task: { select: { title: true, description: true } },
        },
      });
      if (link) {
        taskContext = {
          title: link.task.title,
          description: link.task.description,
          reason: link.reason,
        };
      }
    }

    const generated = await generateStudyConceptsAI({
      subjectName: topic.subject.name,
      topicTitle: topic.title,
      learningOutcome: topic.learningOutcome,
      description: topic.description,
      taskTitle: taskContext.title,
      taskDescription: taskContext.description,
      taskReason: taskContext.reason,
    });

    await prisma.studyTopic.update({
      where: { id: topic.id },
      data: { conceptsJson: JSON.stringify(generated.concepts) },
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${topic.subjectId}`);
    return { success: true, data: { topicId: topic.id, count: generated.concepts.length } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function generateTaskMissingConceptsAction(
  taskId: string
): Promise<ActionResponse<{ updatedTopics: number }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const task = await prisma.taskAssignment.findUnique({
      where: { id: taskId },
      include: {
        subject: { select: { id: true, name: true } },
        topicLinks: {
          orderBy: { orderIndex: "asc" },
          include: {
            topic: true,
          },
        },
      },
    });
    if (!task) return { success: false, error: "Actividad no encontrada." };

    const access = await resolveSubjectAccess(task.subjectId, user.id);
    if (!access || !access.canManage) {
      return { success: false, error: "No tienes permisos para aterrizar esta actividad." };
    }

    let updatedTopics = 0;
    for (const link of task.topicLinks) {
      if (parseStudyConcepts(link.topic.conceptsJson).length > 0) continue;
      const generated = await generateStudyConceptsAI({
        subjectName: task.subject.name,
        topicTitle: link.topic.title,
        learningOutcome: link.topic.learningOutcome,
        description: link.topic.description,
        taskTitle: task.title,
        taskDescription: task.description,
        taskReason: link.reason,
      });
      await prisma.studyTopic.update({
        where: { id: link.topic.id },
        data: { conceptsJson: JSON.stringify(generated.concepts) },
      });
      updatedTopics += 1;
    }

    safeRevalidate("/");
    safeRevalidate(`/subjects/${task.subjectId}`);
    return { success: true, data: { updatedTopics } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function linkTopicsToTaskAction(
  taskId: string,
  links: Array<{ topicId: string; reason?: string; requiredConcepts?: unknown }>
): Promise<ActionResponse<boolean>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const task = await prisma.taskAssignment.findUnique({
      where: { id: taskId },
      select: { id: true, subjectId: true },
    });
    if (!task) return { success: false, error: "Actividad no encontrada." };

    const access = await resolveSubjectAccess(task.subjectId, user.id);
    if (!access || !access.canManage) {
      return { success: false, error: "No tienes permisos para vincular temas a esta actividad." };
    }

    await prisma.taskStudyTopic.deleteMany({ where: { taskId: task.id } });
    if (links.length > 0) {
      await prisma.taskStudyTopic.createMany({
        data: links.map((l, idx) => ({
          taskId: task.id,
          topicId: l.topicId,
          orderIndex: idx,
          reason: String(l.reason || "").trim(),
          ...(l.requiredConcepts !== undefined
            ? { requiredConceptsJson: serializeStudyConcepts(l.requiredConcepts) }
            : {}),
        })),
        skipDuplicates: true,
      });
    }

    safeRevalidate("/");
    safeRevalidate(`/subjects/${task.subjectId}`);
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function createLearningGoalAction(rawData: {
  subjectId?: string | null;
  title: string;
  description?: string;
  metricType?: string;
  targetValue?: number;
  unit?: string;
  criteria?: string[];
  dueDate?: string | Date | null;
}): Promise<ActionResponse<{ id: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const title = String(rawData.title || "").trim();
    if (!title) return { success: false, error: "El título de la meta es obligatorio." };

    const criteria = (rawData.criteria || [])
      .map((c, idx) => ({ id: `crit_${idx + 1}`, label: String(c).trim(), done: false }))
      .filter((c) => c.label.length > 0);

    const targetValue = Math.max(
      1,
      Number(rawData.targetValue) || (criteria.length > 0 ? criteria.length : 1)
    );

    const parsedDue = rawData.dueDate ? parseCalendarDate(rawData.dueDate) ?? null : null;

    const goal = await prisma.learningGoal.create({
      data: {
        userId: user.id,
        subjectId: rawData.subjectId || null,
        title,
        description: String(rawData.description || "").trim(),
        source: "MANUAL",
        status: "ACTIVE",
        metricType: normalizeGoalMetricType(rawData.metricType),
        targetValue,
        currentValue: 0,
        unit: String(rawData.unit || (criteria.length > 0 ? "criterios" : "logros")).trim(),
        criteriaJson: JSON.stringify(criteria),
        dueDate: parsedDue,
      },
      select: { id: true },
    });

    safeRevalidate("/");
    if (rawData.subjectId) safeRevalidate(`/subjects/${rawData.subjectId}`);
    return { success: true, data: { id: goal.id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function acceptSuggestedGoalAction(
  goalId: string,
  adjustments?: {
    title?: string;
    targetValue?: number;
    unit?: string;
    dueDate?: string | null;
  }
): Promise<ActionResponse<{ id: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const goal = await prisma.learningGoal.findUnique({
      where: { id: goalId },
      select: { id: true, userId: true, subjectId: true },
    });
    if (!goal || goal.userId !== user.id) {
      return { success: false, error: "Meta no encontrada." };
    }

    const updated = await prisma.learningGoal.update({
      where: { id: goal.id },
      data: {
        status: "ACTIVE",
        ...(adjustments?.title?.trim() ? { title: adjustments.title.trim() } : {}),
        ...(adjustments?.targetValue && adjustments.targetValue > 0
          ? { targetValue: adjustments.targetValue }
          : {}),
        ...(adjustments?.unit?.trim() ? { unit: adjustments.unit.trim() } : {}),
        ...(adjustments?.dueDate !== undefined
          ? { dueDate: adjustments.dueDate ? parseCalendarDate(adjustments.dueDate) ?? null : null }
          : {}),
      },
      select: { id: true },
    });

    safeRevalidate("/");
    if (goal.subjectId) safeRevalidate(`/subjects/${goal.subjectId}`);
    return { success: true, data: { id: updated.id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function dismissSuggestedGoalAction(
  goalId: string
): Promise<ActionResponse<boolean>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const goal = await prisma.learningGoal.findUnique({
      where: { id: goalId },
      select: { id: true, userId: true, subjectId: true },
    });
    if (!goal || goal.userId !== user.id) {
      return { success: false, error: "Meta no encontrada." };
    }

    await prisma.learningGoal.update({
      where: { id: goal.id },
      data: { status: "DISMISSED" },
    });

    safeRevalidate("/");
    if (goal.subjectId) safeRevalidate(`/subjects/${goal.subjectId}`);
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function toggleLearningGoalCriterionAction(
  goalId: string,
  criterionId: string
): Promise<ActionResponse<{ currentValue: number; status: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const goal = await prisma.learningGoal.findUnique({
      where: { id: goalId },
      select: {
        id: true,
        userId: true,
        subjectId: true,
        criteriaJson: true,
        targetValue: true,
      },
    });
    if (!goal || goal.userId !== user.id) {
      return { success: false, error: "Meta no encontrada." };
    }

    const criteria = parseGoalCriteria(goal.criteriaJson);
    const updatedCriteria = toggleGoalCriterion(criteria, criterionId);
    const doneCount = updatedCriteria.filter((c) => c.done).length;
    const effectiveTarget = Math.max(goal.targetValue, updatedCriteria.length);
    const nextStatus = doneCount >= effectiveTarget ? "COMPLETED" : "ACTIVE";

    await prisma.learningGoal.update({
      where: { id: goal.id },
      data: {
        criteriaJson: JSON.stringify(updatedCriteria),
        currentValue: doneCount,
        status: nextStatus,
      },
    });

    safeRevalidate("/");
    if (goal.subjectId) safeRevalidate(`/subjects/${goal.subjectId}`);
    return { success: true, data: { currentValue: doneCount, status: nextStatus } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateLearningGoalProgressAction(
  goalId: string,
  nextCurrentValue: number,
  nextStatus?: string
): Promise<ActionResponse<{ currentValue: number; status: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const goal = await prisma.learningGoal.findUnique({
      where: { id: goalId },
      select: { id: true, userId: true, subjectId: true, targetValue: true },
    });
    if (!goal || goal.userId !== user.id) {
      return { success: false, error: "Meta no encontrada." };
    }

    const currentValue = Math.max(0, Number(nextCurrentValue) || 0);
    const status = nextStatus
      ? normalizeGoalStatus(nextStatus)
      : currentValue >= goal.targetValue
      ? "COMPLETED"
      : "ACTIVE";

    await prisma.learningGoal.update({
      where: { id: goal.id },
      data: { currentValue, status },
    });

    safeRevalidate("/");
    if (goal.subjectId) safeRevalidate(`/subjects/${goal.subjectId}`);
    return { success: true, data: { currentValue, status } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteLearningGoalAction(
  goalId: string
): Promise<ActionResponse<boolean>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const goal = await prisma.learningGoal.findUnique({
      where: { id: goalId },
      select: { id: true, userId: true, subjectId: true },
    });
    if (!goal || goal.userId !== user.id) {
      return { success: false, error: "Meta no encontrada." };
    }

    await prisma.learningGoal.delete({ where: { id: goal.id } });
    safeRevalidate("/");
    if (goal.subjectId) safeRevalidate(`/subjects/${goal.subjectId}`);
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}
