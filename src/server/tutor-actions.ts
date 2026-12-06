"use server";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { parseTaskSteps } from "@/lib/cohort";
import { explainTaskSimplyWithGemini } from "@/lib/gemini";

export type ActionResponse<T = void> =
  | { success: true; data: T }
  | { success: false; error: string };

const DAILY_TUTOR_LIMIT = 15;

export interface ExplainTaskEasyInput {
  taskId: string;
  question?: string | null;
}

export interface ExplainTaskEasyResult {
  explanationMarkdown: string;
  remainingToday: number;
}

function getTodayDateIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Tutor anti-deserción ("Me enredé / Explícamelo fácil"):
 * Explica una tarea o entrega con gemini-3.5-flash en español colombiano (es-CO),
 * aplicando límite diario por estudiante mediante TutorUsageLog.
 */
export async function explainTaskEasyAction(
  input: ExplainTaskEasyInput
): Promise<ActionResponse<ExplainTaskEasyResult>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return {
        success: false,
        error: "Debes iniciar sesión para usar el tutor de estudio.",
      };
    }

    const taskId = typeof input?.taskId === "string" ? input.taskId.trim() : "";
    if (!taskId) {
      return { success: false, error: "No se indicó qué actividad explicar." };
    }

    const question =
      typeof input?.question === "string" ? input.question.trim().slice(0, 600) : "";

    const task = await prisma.taskAssignment.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        title: true,
        type: true,
        description: true,
        stepsJson: true,
        cohortId: true,
        subject: {
          select: {
            name: true,
            userId: true,
          },
        },
      },
    });

    if (!task) {
      return { success: false, error: "No encontramos esa actividad." };
    }

    const isOwner = task.subject.userId === user.id;
    let hasAccess = isOwner;

    if (!hasAccess && task.cohortId) {
      const membership = await prisma.cohortMember.findUnique({
        where: {
          cohortId_userId: {
            cohortId: task.cohortId,
            userId: user.id,
          },
        },
        select: { id: true },
      });
      hasAccess = Boolean(membership);
    }

    if (!hasAccess && task.subject.userId === null && !task.cohortId) {
      hasAccess = true;
    }

    if (!hasAccess) {
      return {
        success: false,
        error: "No tienes acceso a esta actividad.",
      };
    }

    const dateIso = getTodayDateIso();
    const existingLog = await prisma.tutorUsageLog.findUnique({
      where: {
        userId_dateIso: {
          userId: user.id,
          dateIso,
        },
      },
      select: { count: true },
    });

    if (existingLog && existingLog.count >= DAILY_TUTOR_LIMIT) {
      return {
        success: false,
        error: `Ya usaste tus ${DAILY_TUTOR_LIMIT} explicaciones del tutor por hoy. Mañana se recargan automáticamente.`,
      };
    }

    const steps = parseTaskSteps(task.stepsJson);

    const explanationMarkdown = await explainTaskSimplyWithGemini({
      taskTitle: task.title,
      subjectName: task.subject.name,
      taskType: task.type,
      description: task.description,
      steps,
      question: question || null,
    });

    const updatedLog = await prisma.tutorUsageLog.upsert({
      where: {
        userId_dateIso: {
          userId: user.id,
          dateIso,
        },
      },
      create: {
        userId: user.id,
        dateIso,
        count: 1,
      },
      update: {
        count: {
          increment: 1,
        },
      },
      select: { count: true },
    });

    return {
      success: true,
      data: {
        explanationMarkdown,
        remainingToday: Math.max(0, DAILY_TUTOR_LIMIT - updatedLog.count),
      },
    };
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : "No pudimos generar la explicación en este momento. Intenta de nuevo.";
    return { success: false, error: message };
  }
}
