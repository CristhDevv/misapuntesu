"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  CohortRole,
  normalizeInviteCode,
  parseCompletedStepIds,
  parseTaskSteps,
  toggleStepInList,
  UiMode,
} from "@/lib/cohort";
import {
  cohortAnnouncementSchema,
  cohortCreateSchema,
  cohortJoinSchema,
  cohortMemberRoleSchema,
  cohortScheduleBlockSchema,
  cohortSubjectSchema,
  cohortTaskSchema,
} from "@/lib/validations";

type ActionResponse<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: string };

function safeRevalidate(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Safe outside Next.js request context (e.g. unit tests)
  }
}

function generateInviteCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return `U-${code}`;
}

async function requireAuthUser() {
  const user = await getCurrentUser();
  if (!user) {
    return null;
  }
  return user;
}

async function getCohortMembership(userId: string, cohortId: string) {
  return prisma.cohortMember.findUnique({
    where: {
      cohortId_userId: { cohortId, userId },
    },
  });
}

function isLeaderRole(role: string | null | undefined): boolean {
  return role === "MONITOR" || role === "CO_MONITOR";
}

// ============================================================================
// 1. CREAR Y UNIRSE A GRUPO DE CARRERA (COHORTE)
// ============================================================================

export async function createCohortAction(rawData: {
  name: string;
  description?: string | null;
}): Promise<
  ActionResponse<{
    id: string;
    name: string;
    description: string | null;
    inviteCode: string;
    role: CohortRole;
  }>
> {
  try {
    const user = await requireAuthUser();
    if (!user) return { success: false, error: "Debes iniciar sesión para crear un grupo." };

    const validated = cohortCreateSchema.parse(rawData);

    let inviteCode = generateInviteCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await prisma.cohortGroup.findUnique({
        where: { inviteCode },
        select: { id: true },
      });
      if (!existing) break;
      inviteCode = generateInviteCode();
    }

    const cohort = await prisma.$transaction(async (tx) => {
      const created = await tx.cohortGroup.create({
        data: {
          name: validated.name,
          description: validated.description || null,
          inviteCode,
          createdById: user.id,
        },
      });

      await tx.cohortMember.create({
        data: {
          cohortId: created.id,
          userId: user.id,
          role: "MONITOR",
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { activeCohortId: created.id },
      });

      return created;
    });

    safeRevalidate("/");
    safeRevalidate("/subjects");
    safeRevalidate("/schedule");

    return {
      success: true,
      data: {
        id: cohort.id,
        name: cohort.name,
        description: cohort.description,
        inviteCode: cohort.inviteCode,
        role: "MONITOR",
      },
    };
  } catch (error) {
    console.error("Error createCohortAction:", error);
    return { success: false, error: "No pudimos crear el grupo de carrera." };
  }
}

export async function joinCohortByCodeAction(rawInviteCode: string): Promise<
  ActionResponse<{
    cohortId: string;
    cohortName: string;
    inviteCode: string;
    role: CohortRole;
    uiMode: UiMode;
  }>
> {
  try {
    const user = await requireAuthUser();
    if (!user) return { success: false, error: "Debes iniciar sesión para unirte al grupo." };

    const validated = cohortJoinSchema.parse({ inviteCode: rawInviteCode });
    const normalized = normalizeInviteCode(validated.inviteCode);

    const cohort = await prisma.cohortGroup.findUnique({
      where: { inviteCode: normalized },
      select: { id: true, name: true, inviteCode: true },
    });

    if (!cohort) {
      return {
        success: false,
        error: "Código de invitación no encontrado. Pídele a tu monitor que lo verifique.",
      };
    }

    const existingMember = await getCohortMembership(user.id, cohort.id);
    let role: CohortRole = "STUDENT";

    if (existingMember) {
      role =
        existingMember.role === "MONITOR" || existingMember.role === "CO_MONITOR"
          ? existingMember.role
          : "STUDENT";
    } else {
      await prisma.cohortMember.create({
        data: {
          cohortId: cohort.id,
          userId: user.id,
          role: "STUDENT",
        },
      });
    }

    const nextUiMode: UiMode = role === "STUDENT" ? "SIMPLE" : "FULL";
    await prisma.user.update({
      where: { id: user.id },
      data: {
        activeCohortId: cohort.id,
        ...(role === "STUDENT" ? { uiMode: "SIMPLE" } : {}),
      },
    });

    safeRevalidate("/");
    safeRevalidate("/subjects");
    safeRevalidate("/schedule");

    return {
      success: true,
      data: {
        cohortId: cohort.id,
        cohortName: cohort.name,
        inviteCode: cohort.inviteCode,
        role,
        uiMode: nextUiMode,
      },
    };
  } catch (error) {
    console.error("Error joinCohortByCodeAction:", error);
    return { success: false, error: "No pudimos unirte al grupo con ese código." };
  }
}

// ============================================================================
// 2. ROLES, CO-MONITORES Y ANUNCIOS DEL GRUPO
// ============================================================================

export async function setCohortMemberRoleAction(rawData: {
  cohortId: string;
  targetUserId: string;
  role: "CO_MONITOR" | "STUDENT";
}): Promise<
  ActionResponse<{ cohortId: string; targetUserId: string; role: CohortRole }>
> {
  try {
    const user = await requireAuthUser();
    if (!user) return { success: false, error: "Sesión requerida." };

    const validated = cohortMemberRoleSchema.parse(rawData);
    const actorMembership = await getCohortMembership(user.id, validated.cohortId);

    if (!actorMembership || actorMembership.role !== "MONITOR") {
      return {
        success: false,
        error: "Solo el Monitor principal puede nombrar o quitar Co-Monitores.",
      };
    }

    if (validated.targetUserId === user.id) {
      return {
        success: false,
        error: "No puedes cambiar tu propio rol de Monitor principal.",
      };
    }

    const targetMembership = await getCohortMembership(
      validated.targetUserId,
      validated.cohortId
    );
    if (!targetMembership) {
      return { success: false, error: "El estudiante no pertenece a este grupo." };
    }

    await prisma.cohortMember.update({
      where: { id: targetMembership.id },
      data: { role: validated.role },
    });

    safeRevalidate("/");
    return {
      success: true,
      data: {
        cohortId: validated.cohortId,
        targetUserId: validated.targetUserId,
        role: validated.role,
      },
    };
  } catch (error) {
    console.error("Error setCohortMemberRoleAction:", error);
    return { success: false, error: "No pudimos actualizar el rol del compañero." };
  }
}

export async function createCohortAnnouncementAction(rawData: {
  cohortId: string;
  title: string;
  body: string;
  isPinned?: boolean;
}): Promise<
  ActionResponse<{
    id: string;
    title: string;
    body: string;
    isPinned: boolean;
    createdAt: Date;
  }>
> {
  try {
    const user = await requireAuthUser();
    if (!user) return { success: false, error: "Sesión requerida." };

    const validated = cohortAnnouncementSchema.parse(rawData);
    const membership = await getCohortMembership(user.id, validated.cohortId);
    if (!membership || !isLeaderRole(membership.role)) {
      return {
        success: false,
        error: "Solo el Monitor o Co-Monitor pueden publicar avisos del grupo.",
      };
    }

    const created = await prisma.cohortAnnouncement.create({
      data: {
        cohortId: validated.cohortId,
        authorId: user.id,
        title: validated.title,
        body: validated.body,
        isPinned: validated.isPinned,
      },
      select: {
        id: true,
        title: true,
        body: true,
        isPinned: true,
        createdAt: true,
      },
    });

    safeRevalidate("/");
    return { success: true, data: created };
  } catch (error) {
    console.error("Error createCohortAnnouncementAction:", error);
    return { success: false, error: "No pudimos publicar el aviso." };
  }
}

// ============================================================================
// 3. PROGRESO PRIVADO DEL ESTUDIANTE Y MODO DE INTERFAZ
// ============================================================================

async function canAccessTask(userId: string, taskId: string) {
  const task = await prisma.taskAssignment.findUnique({
    where: { id: taskId },
    include: {
      subject: { select: { userId: true } },
    },
  });
  if (!task) return null;

  if (task.cohortId) {
    const member = await getCohortMembership(userId, task.cohortId);
    return member ? task : null;
  }

  return task.subject.userId === userId ? task : null;
}

export async function toggleStudentTaskStepAction(
  taskId: string,
  stepId: string
): Promise<
  ActionResponse<{
    taskId: string;
    completedStepIds: string[];
    isCompleted: boolean;
  }>
> {
  try {
    const user = await requireAuthUser();
    if (!user) return { success: false, error: "Sesión requerida." };

    const task = await canAccessTask(user.id, taskId);
    if (!task) {
      return { success: false, error: "No tienes acceso a esta actividad." };
    }

    const existing = await prisma.studentTaskProgress.findUnique({
      where: { userId_taskId: { userId: user.id, taskId } },
    });

    const currentIds = parseCompletedStepIds(existing?.completedStepsJson);
    const nextIds = toggleStepInList(currentIds, stepId);

    const saved = await prisma.studentTaskProgress.upsert({
      where: { userId_taskId: { userId: user.id, taskId } },
      create: {
        userId: user.id,
        taskId,
        completedStepsJson: JSON.stringify(nextIds),
        isCompleted: false,
      },
      update: {
        completedStepsJson: JSON.stringify(nextIds),
      },
    });

    safeRevalidate("/");
    return {
      success: true,
      data: {
        taskId,
        completedStepIds: nextIds,
        isCompleted: saved.isCompleted,
      },
    };
  } catch (error) {
    console.error("Error toggleStudentTaskStepAction:", error);
    return { success: false, error: "No pudimos guardar el progreso del paso." };
  }
}

export async function toggleStudentTaskDoneAction(
  taskId: string,
  forceCompleted?: boolean
): Promise<ActionResponse<{ taskId: string; isCompleted: boolean }>> {
  try {
    const user = await requireAuthUser();
    if (!user) return { success: false, error: "Sesión requerida." };

    const task = await canAccessTask(user.id, taskId);
    if (!task) {
      return { success: false, error: "No tienes acceso a esta actividad." };
    }

    const existing = await prisma.studentTaskProgress.findUnique({
      where: { userId_taskId: { userId: user.id, taskId } },
    });

    const currentDone = task.cohortId
      ? Boolean(existing?.isCompleted)
      : existing
        ? existing.isCompleted
        : task.isCompleted;
    const nextDone = typeof forceCompleted === "boolean" ? forceCompleted : !currentDone;

    await prisma.studentTaskProgress.upsert({
      where: { userId_taskId: { userId: user.id, taskId } },
      create: {
        userId: user.id,
        taskId,
        completedStepsJson: existing?.completedStepsJson ?? "[]",
        isCompleted: nextDone,
      },
      update: {
        isCompleted: nextDone,
      },
    });

    // Solo si es tarea personal (sin cohorte), sincronizamos TaskAssignment.isCompleted
    if (!task.cohortId) {
      await prisma.taskAssignment.update({
        where: { id: taskId },
        data: { isCompleted: nextDone },
      });
    }

    safeRevalidate("/");
    safeRevalidate("/subjects");
    return { success: true, data: { taskId, isCompleted: nextDone } };
  } catch (error) {
    console.error("Error toggleStudentTaskDoneAction:", error);
    return { success: false, error: "No pudimos actualizar el estado de la entrega." };
  }
}

export async function setUserUiModeAction(
  mode: UiMode
): Promise<ActionResponse<{ uiMode: UiMode }>> {
  try {
    const user = await requireAuthUser();
    if (!user) return { success: false, error: "Sesión requerida." };

    const normalizedMode: UiMode = mode === "SIMPLE" ? "SIMPLE" : "FULL";
    await prisma.user.update({
      where: { id: user.id },
      data: { uiMode: normalizedMode },
    });

    safeRevalidate("/");
    safeRevalidate("/subjects");
    safeRevalidate("/schedule");
    safeRevalidate("/notes");

    return { success: true, data: { uiMode: normalizedMode } };
  } catch (error) {
    console.error("Error setUserUiModeAction:", error);
    return { success: false, error: "No pudimos cambiar el modo de vista." };
  }
}

// ============================================================================
// 4. CONTENIDO OFICIAL DEL GRUPO (MATERIAS, HORARIO, TAREAS CON PASOS)
// ============================================================================

export async function createCohortSubjectAction(rawData: unknown): Promise<
  ActionResponse<{
    id: string;
    name: string;
    emoji: string;
    color: string;
    cohortId: string | null;
  }>
> {
  try {
    const user = await requireAuthUser();
    if (!user) return { success: false, error: "Sesión requerida." };

    const validated = cohortSubjectSchema.parse(rawData);
    const membership = await getCohortMembership(user.id, validated.cohortId);
    if (!membership || !isLeaderRole(membership.role)) {
      return {
        success: false,
        error: "Solo el Monitor o Co-Monitor pueden crear materias oficiales del grupo.",
      };
    }

    const subject = await prisma.subject.create({
      data: {
        cohortId: validated.cohortId,
        userId: null,
        name: validated.name,
        emoji: validated.emoji,
        color: validated.color,
        teacherName: validated.teacherName || null,
        defaultRoom: validated.defaultRoom || null,
        passingGrade: validated.passingGrade,
      },
      select: {
        id: true,
        name: true,
        emoji: true,
        color: true,
        cohortId: true,
      },
    });

    safeRevalidate("/");
    safeRevalidate("/subjects");
    return { success: true, data: subject };
  } catch (error) {
    console.error("Error createCohortSubjectAction:", error);
    return { success: false, error: "No pudimos crear la materia del grupo." };
  }
}

export async function createCohortScheduleBlockAction(rawData: unknown): Promise<
  ActionResponse<Array<{ id: string; dayOfWeek: number; startTime: string; endTime: string }>>
> {
  try {
    const user = await requireAuthUser();
    if (!user) return { success: false, error: "Sesión requerida." };

    const validated = cohortScheduleBlockSchema.parse(rawData);
    const membership = await getCohortMembership(user.id, validated.cohortId);
    if (!membership || !isLeaderRole(membership.role)) {
      return {
        success: false,
        error: "Solo el Monitor o Co-Monitor pueden editar el horario oficial del grupo.",
      };
    }

    if (validated.subjectId) {
      const subj = await prisma.subject.findFirst({
        where: { id: validated.subjectId, cohortId: validated.cohortId },
        select: { id: true },
      });
      if (!subj) {
        return { success: false, error: "La materia no pertenece a este grupo." };
      }
    }

    const days =
      validated.daysOfWeek && validated.daysOfWeek.length > 0
        ? Array.from(new Set(validated.daysOfWeek))
        : [validated.dayOfWeek ?? 1];

    const created = await prisma.$transaction(
      days.map((day) =>
        prisma.scheduleBlock.create({
          data: {
            cohortId: validated.cohortId,
            userId: null,
            subjectId: validated.subjectId || null,
            blockType: validated.blockType,
            customTitle: validated.customTitle || null,
            emoji: validated.emoji || null,
            color: validated.color || null,
            externalUrl: validated.externalUrl || null,
            resourceType: validated.resourceType || null,
            dayOfWeek: day,
            startTime: validated.startTime,
            endTime: validated.endTime,
            room: validated.room || null,
          },
          select: {
            id: true,
            dayOfWeek: true,
            startTime: true,
            endTime: true,
          },
        })
      )
    );

    safeRevalidate("/");
    safeRevalidate("/schedule");
    return { success: true, data: created };
  } catch (error) {
    console.error("Error createCohortScheduleBlockAction:", error);
    return { success: false, error: "No pudimos agregar la clase al horario del grupo." };
  }
}

export async function createOrUpdateCohortTaskAction(rawData: unknown): Promise<
  ActionResponse<{
    id: string;
    title: string;
    type: string;
    dueDate: Date;
    dueTime: string;
    stepsJson: string;
    estimatedMinutes: number | null;
  }>
> {
  try {
    const user = await requireAuthUser();
    if (!user) return { success: false, error: "Sesión requerida." };

    const validated = cohortTaskSchema.parse(rawData);
    const membership = await getCohortMembership(user.id, validated.cohortId);
    if (!membership || !isLeaderRole(membership.role)) {
      return {
        success: false,
        error: "Solo el Monitor o Co-Monitor pueden crear o editar entregas del grupo.",
      };
    }

    const subject = await prisma.subject.findFirst({
      where: { id: validated.subjectId, cohortId: validated.cohortId },
      select: { id: true },
    });
    if (!subject) {
      return { success: false, error: "La materia seleccionada no pertenece a este grupo." };
    }

    const normalizedSteps = validated.steps
      ? validated.steps
      : parseTaskSteps(validated.stepsJson);
    const stepsJson = JSON.stringify(normalizedSteps);

    if (validated.taskId) {
      const existing = await prisma.taskAssignment.findFirst({
        where: { id: validated.taskId, cohortId: validated.cohortId },
        select: { id: true },
      });
      if (!existing) {
        return { success: false, error: "No encontramos la entrega en este grupo." };
      }

      const updated = await prisma.taskAssignment.update({
        where: { id: existing.id },
        data: {
          subjectId: validated.subjectId,
          title: validated.title,
          type: validated.type,
          dueDate: validated.dueDate,
          dueTime: validated.dueTime,
          description: validated.description,
          resourcesJson: validated.resourcesJson,
          stepsJson,
          estimatedMinutes: validated.estimatedMinutes ?? null,
        },
        select: {
          id: true,
          title: true,
          type: true,
          dueDate: true,
          dueTime: true,
          stepsJson: true,
          estimatedMinutes: true,
        },
      });

      safeRevalidate("/");
      safeRevalidate("/subjects");
      return { success: true, data: updated };
    }

    const created = await prisma.taskAssignment.create({
      data: {
        cohortId: validated.cohortId,
        subjectId: validated.subjectId,
        title: validated.title,
        type: validated.type,
        dueDate: validated.dueDate,
        dueTime: validated.dueTime,
        description: validated.description,
        resourcesJson: validated.resourcesJson,
        stepsJson,
        estimatedMinutes: validated.estimatedMinutes ?? null,
        isCompleted: false,
      },
      select: {
        id: true,
        title: true,
        type: true,
        dueDate: true,
        dueTime: true,
        stepsJson: true,
        estimatedMinutes: true,
      },
    });

    safeRevalidate("/");
    safeRevalidate("/subjects");
    return { success: true, data: created };
  } catch (error) {
    console.error("Error createOrUpdateCohortTaskAction:", error);
    return { success: false, error: "No pudimos guardar la entrega del grupo." };
  }
}
