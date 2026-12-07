"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  DEFAULT_COHORT_TIMEZONE,
  isTaskGalleryUnlocked,
  resolveGalleryUnlockAtUtc,
} from "@/lib/cohort-security";
import { parseRubricJson } from "@/lib/academic/survival-blocks";
import { generateAnonymousGroupSynthesisAI } from "@/lib/ai/group-synthesis";
import { sha256Hex } from "@/lib/integrity";
import { resolveSubjectAccess } from "@/server/study-plan-queries";

export type AntiPlagiarismActionResponse<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: string; status?: 401 | 403 | 404 | 400 | 500 };

function safeRevalidate(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Safe outside Next.js HTTP context (unit tests)
  }
}

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((x) => String(x ?? "").trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

export interface PrivateDraftView {
  id: string;
  taskId: string;
  contentText: string;
  approachSummary: string;
  status: "DRAFT" | "SUBMITTED";
  galleryOptIn: boolean;
  galleryAttribution: "ANONYMOUS" | "FIRST_NAME";
  submittedAt: Date | null;
  updatedAt: Date;
}

/**
 * Guarda o envía el borrador privado del estudiante.
 * ESTRICTO: Aislado por `userId` del usuario autenticado (`taskId_userId`).
 */
export async function savePrivateDraftAction(input: {
  taskId: string;
  contentText: string;
  approachSummary?: string | null;
  status?: "DRAFT" | "SUBMITTED";
  galleryOptIn?: boolean;
  galleryAttribution?: "ANONYMOUS" | "FIRST_NAME";
}): Promise<AntiPlagiarismActionResponse<PrivateDraftView>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Debes iniciar sesión.", status: 401 };
    }

    const taskId = typeof input?.taskId === "string" ? input.taskId.trim() : "";
    if (!taskId) {
      return { success: false, error: "Actividad no especificada.", status: 400 };
    }

    const task = await prisma.taskAssignment.findUnique({
      where: { id: taskId },
      select: { id: true, subjectId: true, cohortId: true },
    });
    if (!task) {
      return { success: false, error: "Actividad no encontrada.", status: 404 };
    }

    const access = await resolveSubjectAccess(task.subjectId, user.id);
    if (!access || !access.canView) {
      return { success: false, error: "No tienes acceso a esta actividad.", status: 403 };
    }

    const contentText = String(input.contentText ?? "").slice(0, 40000);
    const approachSummary = String(input.approachSummary ?? "").trim().slice(0, 1000);
    const status = input.status === "SUBMITTED" ? "SUBMITTED" : "DRAFT";
    const galleryOptIn = Boolean(input.galleryOptIn);
    const galleryAttribution =
      input.galleryAttribution === "FIRST_NAME" ? "FIRST_NAME" : "ANONYMOUS";

    const existing = await prisma.studentTaskDraft.findUnique({
      where: {
        taskId_userId: { taskId: task.id, userId: user.id },
      },
      select: { id: true, submittedAt: true },
    });

    const submittedAt =
      status === "SUBMITTED" ? existing?.submittedAt ?? new Date() : null;

    const saved = await prisma.studentTaskDraft.upsert({
      where: {
        taskId_userId: { taskId: task.id, userId: user.id },
      },
      create: {
        taskId: task.id,
        userId: user.id,
        cohortId: task.cohortId ?? access.subject.cohortId ?? null,
        contentText,
        approachSummary,
        status,
        galleryOptIn,
        galleryAttribution,
        submittedAt,
      },
      update: {
        contentText,
        approachSummary,
        status,
        galleryOptIn,
        galleryAttribution,
        submittedAt,
      },
    });

    safeRevalidate(`/subjects/${task.subjectId}`);

    return {
      success: true,
      data: {
        id: saved.id,
        taskId: saved.taskId,
        contentText: saved.contentText,
        approachSummary: saved.approachSummary,
        status: saved.status === "SUBMITTED" ? "SUBMITTED" : "DRAFT",
        galleryOptIn: saved.galleryOptIn,
        galleryAttribution:
          saved.galleryAttribution === "FIRST_NAME" ? "FIRST_NAME" : "ANONYMOUS",
        submittedAt: saved.submittedAt,
        updatedAt: saved.updatedAt,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudo guardar tu borrador privado.",
      status: 500,
    };
  }
}

/**
 * Lee únicamente el borrador privado del usuario autenticado (`user.id`).
 * ESTRICTO: Incluso un `MONITOR` o `CO_MONITOR` NO puede leer borradores de otros estudiantes.
 */
export async function getMyPrivateDraftAction(
  taskIdOrInput: string | { taskId: string }
): Promise<AntiPlagiarismActionResponse<PrivateDraftView | null>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Debes iniciar sesión.", status: 401 };
    }

    const taskId =
      typeof taskIdOrInput === "string"
        ? taskIdOrInput.trim()
        : taskIdOrInput?.taskId?.trim() || "";
    if (!taskId) {
      return { success: false, error: "Actividad no especificada.", status: 400 };
    }

    const task = await prisma.taskAssignment.findUnique({
      where: { id: taskId },
      select: { id: true, subjectId: true },
    });
    if (!task) {
      return { success: false, error: "Actividad no encontrada.", status: 404 };
    }

    const access = await resolveSubjectAccess(task.subjectId, user.id);
    if (!access || !access.canView) {
      return { success: false, error: "No tienes acceso a esta actividad.", status: 403 };
    }

    const draft = await prisma.studentTaskDraft.findUnique({
      where: {
        taskId_userId: { taskId: task.id, userId: user.id },
      },
    });

    if (!draft) {
      return { success: true, data: null };
    }

    return {
      success: true,
      data: {
        id: draft.id,
        taskId: draft.taskId,
        contentText: draft.contentText,
        approachSummary: draft.approachSummary,
        status: draft.status === "SUBMITTED" ? "SUBMITTED" : "DRAFT",
        galleryOptIn: draft.galleryOptIn,
        galleryAttribution:
          draft.galleryAttribution === "FIRST_NAME" ? "FIRST_NAME" : "ANONYMOUS",
        submittedAt: draft.submittedAt,
        updatedAt: draft.updatedAt,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudo consultar tu borrador.",
      status: 500,
    };
  }
}

export interface TaskGroupSynthesisView {
  ready: boolean;
  minDraftsRequired: number;
  currentDraftCount: number;
  synthesis: {
    id: string;
    taskId: string;
    cohortId: string;
    sourceDraftCount: number;
    commonApproaches: string[];
    commonMistakes: string[];
    analogousExampleMarkdown: string;
    synthesisMarkdown: string;
    modelUsed: string;
    generatedAt: Date;
    updatedAt: Date;
  } | null;
}

/**
 * Lectura pura en caché de DB de la síntesis anónima del grupo (cero llamadas LLM).
 */
export async function getTaskGroupSynthesisAction(
  taskIdOrInput: string | { taskId: string }
): Promise<AntiPlagiarismActionResponse<TaskGroupSynthesisView>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Debes iniciar sesión.", status: 401 };
    }

    const taskId =
      typeof taskIdOrInput === "string"
        ? taskIdOrInput.trim()
        : taskIdOrInput?.taskId?.trim() || "";
    if (!taskId) {
      return { success: false, error: "Actividad no especificada.", status: 400 };
    }

    const task = await prisma.taskAssignment.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        subjectId: true,
        cohort: { select: { synthesisMinDrafts: true } },
        groupSynthesis: true,
      },
    });
    if (!task) {
      return { success: false, error: "Actividad no encontrada.", status: 404 };
    }

    const access = await resolveSubjectAccess(task.subjectId, user.id);
    if (!access || !access.canView) {
      return { success: false, error: "No tienes acceso a esta actividad.", status: 403 };
    }

    const currentDraftCount = await prisma.studentTaskDraft.count({
      where: {
        taskId: task.id,
        contentText: { not: "" },
      },
    });

    const minDraftsRequired = task.cohort?.synthesisMinDrafts ?? 3;
    const row = task.groupSynthesis;

    return {
      success: true,
      data: {
        ready: Boolean(row),
        minDraftsRequired,
        currentDraftCount,
        synthesis: row
          ? {
              id: row.id,
              taskId: row.taskId,
              cohortId: row.cohortId,
              sourceDraftCount: row.sourceDraftCount,
              commonApproaches: parseStringArray(row.commonApproachesJson),
              commonMistakes: parseStringArray(row.commonMistakesJson),
              analogousExampleMarkdown: row.analogousExampleMarkdown,
              synthesisMarkdown: row.synthesisMarkdown,
              modelUsed: row.modelUsed,
              generatedAt: row.generatedAt,
              updatedAt: row.updatedAt,
            }
          : null,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudo consultar la síntesis del grupo.",
      status: 500,
    };
  }
}

/**
 * Núcleo interno de generación de síntesis anónima (reutilizado por Server Action y Cron Job).
 */
export async function generateTaskGroupSynthesisInternal(params: {
  taskId: string;
  forceRegenerate?: boolean;
}): Promise<{
  generated: boolean;
  cached: boolean;
  insufficientDrafts?: boolean;
  minDraftsRequired: number;
  currentDraftCount: number;
  synthesis: TaskGroupSynthesisView["synthesis"];
}> {
  const task = await prisma.taskAssignment.findUnique({
    where: { id: params.taskId },
    select: {
      id: true,
      title: true,
      subjectId: true,
      cohortId: true,
      rubricJson: true,
      cohort: { select: { id: true, synthesisMinDrafts: true } },
      groupSynthesis: true,
    },
  });

  if (!task || !task.cohortId) {
    throw new Error("Esta actividad no pertenece a un grupo de carrera.");
  }

  const minDraftsRequired = Math.max(2, task.cohort?.synthesisMinDrafts ?? 3);

  const drafts = await prisma.studentTaskDraft.findMany({
    where: { taskId: task.id },
    select: {
      id: true,
      contentText: true,
      approachSummary: true,
      updatedAt: true,
      user: { select: { name: true, email: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 40,
  });

  const validDrafts = drafts.filter((d) => d.contentText.trim().length >= 15);
  if (validDrafts.length < minDraftsRequired) {
    return {
      generated: false,
      cached: false,
      insufficientDrafts: true,
      minDraftsRequired,
      currentDraftCount: validDrafts.length,
      synthesis: null,
    };
  }

  const snapshotMaterial = validDrafts
    .map((d) => `${d.id}:${d.updatedAt.toISOString()}`)
    .sort()
    .join("|");
  const contentHash = sha256Hex(`${task.id}::${task.rubricJson}::${snapshotMaterial}`);

  if (
    !params.forceRegenerate &&
    task.groupSynthesis &&
    task.groupSynthesis.contentHash === contentHash
  ) {
    const existing = task.groupSynthesis;
    return {
      generated: false,
      cached: true,
      minDraftsRequired,
      currentDraftCount: validDrafts.length,
      synthesis: {
        id: existing.id,
        taskId: existing.taskId,
        cohortId: existing.cohortId,
        sourceDraftCount: existing.sourceDraftCount,
        commonApproaches: parseStringArray(existing.commonApproachesJson),
        commonMistakes: parseStringArray(existing.commonMistakesJson),
        analogousExampleMarkdown: existing.analogousExampleMarkdown,
        synthesisMarkdown: existing.synthesisMarkdown,
        modelUsed: existing.modelUsed,
        generatedAt: existing.generatedAt,
        updatedAt: existing.updatedAt,
      },
    };
  }

  const rubricCriteria = parseRubricJson(task.rubricJson);
  const generated = await generateAnonymousGroupSynthesisAI({
    taskTitle: task.title,
    rubricCriteria,
    drafts: validDrafts.map((d) => ({
      contentText: d.contentText,
      approachSummary: d.approachSummary,
      authorName: d.user?.name ?? null,
      authorEmail: d.user?.email ?? null,
    })),
  });

  const saved = await prisma.taskGroupSynthesis.upsert({
    where: { taskId: task.id },
    create: {
      taskId: task.id,
      cohortId: task.cohortId,
      sourceDraftCount: validDrafts.length,
      commonApproachesJson: JSON.stringify(generated.commonApproaches),
      commonMistakesJson: JSON.stringify(generated.commonMistakes),
      analogousExampleMarkdown: generated.analogousExampleMarkdown,
      synthesisMarkdown: generated.synthesisMarkdown,
      modelUsed: generated.modelUsed,
      contentHash,
      generatedAt: new Date(),
    },
    update: {
      sourceDraftCount: validDrafts.length,
      commonApproachesJson: JSON.stringify(generated.commonApproaches),
      commonMistakesJson: JSON.stringify(generated.commonMistakes),
      analogousExampleMarkdown: generated.analogousExampleMarkdown,
      synthesisMarkdown: generated.synthesisMarkdown,
      modelUsed: generated.modelUsed,
      contentHash,
      generatedAt: new Date(),
    },
  });

  safeRevalidate(`/subjects/${task.subjectId}`);

  return {
    generated: true,
    cached: false,
    minDraftsRequired,
    currentDraftCount: validDrafts.length,
    synthesis: {
      id: saved.id,
      taskId: saved.taskId,
      cohortId: saved.cohortId,
      sourceDraftCount: saved.sourceDraftCount,
      commonApproaches: parseStringArray(saved.commonApproachesJson),
      commonMistakes: parseStringArray(saved.commonMistakesJson),
      analogousExampleMarkdown: saved.analogousExampleMarkdown,
      synthesisMarkdown: saved.synthesisMarkdown,
      modelUsed: saved.modelUsed,
      generatedAt: saved.generatedAt,
      updatedAt: saved.updatedAt,
    },
  };
}

/**
 * Genera la síntesis anónima del grupo respetando el mínimo de borradores (`synthesisMinDrafts`)
 * y el guardrail anti-plagio de cero citas de 6+ palabras y cero PII.
 */
export async function generateTaskGroupSynthesisAction(input: {
  taskId: string;
  forceRegenerate?: boolean;
}): Promise<
  AntiPlagiarismActionResponse<
    NonNullable<TaskGroupSynthesisView["synthesis"]> & {
      cached: boolean;
      minDraftsRequired: number;
      currentDraftCount: number;
      synthesis: NonNullable<TaskGroupSynthesisView["synthesis"]>;
    }
  >
> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Debes iniciar sesión.", status: 401 };
    }

    const taskId = typeof input?.taskId === "string" ? input.taskId.trim() : "";
    if (!taskId) {
      return { success: false, error: "Actividad no especificada.", status: 400 };
    }

    const task = await prisma.taskAssignment.findUnique({
      where: { id: taskId },
      select: { id: true, subjectId: true, cohortId: true },
    });
    if (!task) {
      return { success: false, error: "Actividad no encontrada.", status: 404 };
    }

    const access = await resolveSubjectAccess(task.subjectId, user.id);
    if (!access || !access.canManage) {
      return {
        success: false,
        error: "Solo el Monitor o Co-Monitor puede generar la síntesis del grupo.",
        status: 403,
      };
    }

    if (!task.cohortId) {
      return {
        success: false,
        error: "Esta actividad no pertenece a un grupo de carrera.",
        status: 400,
      };
    }

    const result = await generateTaskGroupSynthesisInternal({
      taskId: task.id,
      forceRegenerate: Boolean(input.forceRegenerate),
    });

    if (result.insufficientDrafts || !result.synthesis) {
      return {
        success: false,
        error: `Aún se necesitan al menos ${result.minDraftsRequired} avances del grupo para generar la síntesis anónima (actualmente hay ${result.currentDraftCount}).`,
        status: 400,
      };
    }

    return {
      success: true,
      data: {
        ...result.synthesis,
        cached: result.cached,
        minDraftsRequired: result.minDraftsRequired,
        currentDraftCount: result.currentDraftCount,
        synthesis: result.synthesis,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudo generar la síntesis del grupo.",
      status: 500,
    };
  }
}

export interface ReferenceGalleryItem {
  id: string;
  approachSummary: string;
  contentText: string;
  attributionLabel: string;
  submittedAt: Date | null;
}

export interface TaskReferenceGalleryResult {
  locked: boolean;
  unlocksAtIso: string;
  postDueGalleryEnabled: boolean;
  items: ReferenceGalleryItem[];
}

/**
 * Galería post-cierre de referencias de compañeros:
 * - Reloj estricto del servidor (`isTaskGalleryUnlocked`). Antes del cierre retorna `{ locked: true, unlocksAtIso, items: [] }`.
 * - Después del cierre retorna ÚNICAMENTE entregas con `galleryOptIn = true` y `status = "SUBMITTED"`,
 *   eliminando `userId` y `email`.
 */
export async function getTaskReferenceGalleryAction(
  taskIdOrInput: string | { taskId: string },
  options?: { now?: Date }
): Promise<AntiPlagiarismActionResponse<TaskReferenceGalleryResult>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Debes iniciar sesión.", status: 401 };
    }

    const taskId =
      typeof taskIdOrInput === "string"
        ? taskIdOrInput.trim()
        : taskIdOrInput?.taskId?.trim() || "";
    if (!taskId) {
      return { success: false, error: "Actividad no especificada.", status: 400 };
    }

    const task = await prisma.taskAssignment.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        subjectId: true,
        dueDate: true,
        dueTime: true,
        dueAtUtc: true,
        galleryUnlockAtUtc: true,
        cohort: {
          select: {
            timezone: true,
            postDueGalleryEnabled: true,
          },
        },
      },
    });
    if (!task) {
      return { success: false, error: "Actividad no encontrada.", status: 404 };
    }

    const access = await resolveSubjectAccess(task.subjectId, user.id);
    if (!access || !access.canView) {
      return { success: false, error: "No tienes acceso a esta actividad.", status: 403 };
    }

    const timezone = task.cohort?.timezone || DEFAULT_COHORT_TIMEZONE;
    const postDueGalleryEnabled = task.cohort?.postDueGalleryEnabled ?? true;

    const unlocksAt = resolveGalleryUnlockAtUtc({
      dueDate: task.dueDate,
      dueTime: task.dueTime,
      dueAtUtc: task.dueAtUtc,
      galleryUnlockAtUtc: task.galleryUnlockAtUtc,
      timezone,
    });

    const unlocked = isTaskGalleryUnlocked({
      dueDate: task.dueDate,
      dueTime: task.dueTime,
      dueAtUtc: task.dueAtUtc,
      galleryUnlockAtUtc: task.galleryUnlockAtUtc,
      timezone,
      postDueGalleryEnabled,
      now: options?.now,
    });

    if (!unlocked) {
      return {
        success: true,
        data: {
          locked: true,
          unlocksAtIso: unlocksAt.toISOString(),
          postDueGalleryEnabled,
          items: [],
        },
      };
    }

    const submittedRows = await prisma.studentTaskDraft.findMany({
      where: {
        taskId: task.id,
        galleryOptIn: true,
        status: "SUBMITTED",
      },
      select: {
        id: true,
        approachSummary: true,
        contentText: true,
        galleryAttribution: true,
        submittedAt: true,
        user: { select: { name: true } },
      },
      orderBy: { submittedAt: "desc" },
      take: 40,
    });

    // Cero userId y cero email en el payload de salida
    const items: ReferenceGalleryItem[] = submittedRows.map((row) => {
      const firstName =
        row.galleryAttribution === "FIRST_NAME"
          ? (row.user?.name || "").trim().split(/\s+/)[0] || "Compañero"
          : "Compañero anónimo";
      return {
        id: row.id,
        approachSummary: row.approachSummary,
        contentText: row.contentText,
        attributionLabel: firstName,
        submittedAt: row.submittedAt,
      };
    });

    return {
      success: true,
      data: {
        locked: false,
        unlocksAtIso: unlocksAt.toISOString(),
        postDueGalleryEnabled,
        items,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudo consultar la galería de referencia.",
      status: 500,
    };
  }
}
