"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getBogotaDateIso } from "@/lib/daily-dose";
import { resolveSubjectAccess } from "@/server/study-plan-queries";

function safeRevalidate(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Safe outside HTTP request lifecycle
  }
}

function slugifyConceptId(title: string): string {
  const normalized = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return normalized || "concepto";
}

export async function markCampusAlertReadAction(
  alertId: string,
  explicitUserId?: string
): Promise<{ success: boolean; error?: string }> {
  const userId = explicitUserId || (await getCurrentUser())?.id;
  if (!userId) {
    return { success: false, error: "No autenticado." };
  }

  const id = String(alertId || "").trim();
  if (!id) {
    return { success: false, error: "ID de alerta inválido." };
  }

  const existing = await prisma.campusAlert.findUnique({
    where: { id },
    select: { id: true, userId: true },
  });

  if (!existing || existing.userId !== userId) {
    return { success: false, error: "Alerta no encontrada." };
  }

  await prisma.campusAlert.update({
    where: { id: existing.id },
    data: { isRead: true },
  });

  safeRevalidate("/");
  safeRevalidate("/hoy");
  return { success: true };
}

export async function reinforceTopicInDailyDoseAction(input: {
  subjectId: string;
  topicId?: string | null;
  title: string;
  plainExplanation?: string;
  explicitUserId?: string;
}): Promise<{ success: boolean; message: string; error?: string }> {
  const userId = input.explicitUserId || (await getCurrentUser())?.id;
  if (!userId) {
    return {
      success: false,
      message: "No autenticado.",
      error: "No autenticado.",
    };
  }

  const subjectId = String(input.subjectId || "").trim();
  const title = String(input.title || "").trim();
  if (!subjectId || !title) {
    return {
      success: false,
      message: "Materia y título son obligatorios.",
      error: "Materia y título son obligatorios.",
    };
  }

  const access = await resolveSubjectAccess(subjectId, userId);
  if (!access || !access.canView) {
    return {
      success: false,
      message: "Materia no encontrada o sin acceso.",
      error: "Materia no encontrada o sin acceso.",
    };
  }

  const topicId =
    input.topicId && String(input.topicId).trim()
      ? String(input.topicId).trim()
      : "manual";
  const slug = slugifyConceptId(title);
  const todayIso = getBogotaDateIso();
  const plainExplanation =
    (input.plainExplanation || "").trim() ||
    `Repaso prioritario de ${title} para reforzar tu dominio.`;

  await prisma.conceptMemoryState.upsert({
    where: {
      userId_topicId_conceptId: {
        userId,
        topicId,
        conceptId: slug,
      },
    },
    update: {
      subjectId,
      title,
      plainExplanation,
      nextReviewDate: todayIso,
      masteryStage: 0,
      intervalDays: 0,
    },
    create: {
      userId,
      topicId,
      subjectId,
      conceptId: slug,
      title,
      plainExplanation,
      nextReviewDate: todayIso,
      masteryStage: 0,
      intervalDays: 0,
    },
  });

  safeRevalidate("/");
  safeRevalidate("/hoy");
  safeRevalidate("/materias");

  return {
    success: true,
    message: `"${title}" agregado a tu Dosis Diaria de hoy.`,
  };
}

export async function updateSubjectCareerMetaAction(
  subjectId: string,
  input: {
    semesterLabel?: string;
    credits?: number;
    targetGrade?: number;
    isArchived?: boolean;
  },
  explicitUserId?: string
): Promise<{ success: boolean; error?: string }> {
  const userId = explicitUserId || (await getCurrentUser())?.id;
  if (!userId) {
    return { success: false, error: "No autenticado." };
  }

  const cleanSubjectId = String(subjectId || "").trim();
  if (!cleanSubjectId) {
    return { success: false, error: "ID de materia inválido." };
  }

  const access = await resolveSubjectAccess(cleanSubjectId, userId);
  if (!access || !access.canManage) {
    return { success: false, error: "Materia no encontrada o sin acceso." };
  }

  const data: {
    semesterLabel?: string;
    credits?: number;
    targetGrade?: number;
    isArchived?: boolean;
  } = {};

  if (input.semesterLabel !== undefined) {
    const trimmed = String(input.semesterLabel).trim();
    if (trimmed) data.semesterLabel = trimmed;
  }
  if (input.credits !== undefined && Number.isFinite(Number(input.credits))) {
    data.credits = Math.max(0, Math.min(20, Math.round(Number(input.credits))));
  }
  if (
    input.targetGrade !== undefined &&
    Number.isFinite(Number(input.targetGrade))
  ) {
    data.targetGrade = Math.max(0, Math.min(5, Number(input.targetGrade)));
  }
  if (input.isArchived !== undefined) {
    data.isArchived = Boolean(input.isArchived);
  }

  await prisma.subject.update({
    where: { id: cleanSubjectId },
    data,
  });

  safeRevalidate("/materias");
  safeRevalidate("/notas");
  safeRevalidate(`/materias/${cleanSubjectId}`);
  return { success: true };
}
