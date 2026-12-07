"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { parseRubricJson } from "@/lib/academic/survival-blocks";
import {
  auditDraftAgainstRubricAI,
  SocraticCriterionResult,
  SocraticCriterionStatus,
} from "@/lib/ai/rubric-auditor";
import { normalizeDraftSnapshotHash } from "@/lib/integrity";
import { buildRubricCriterionTargetKey } from "@/lib/telemetry";
import { resolveSubjectAccess } from "@/server/study-plan-queries";
import { recordAnonymousFrictionEventInternal } from "@/server/telemetry-actions";

export type RubricAuditActionResponse<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: string; status?: 400 | 401 | 403 | 404 | 429 | 500 };

function safeRevalidate(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Safe outside Next.js HTTP context (unit tests)
  }
}

function isUniqueConstraintError(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === "P2002";
}

function parseCriteriaResultsJson(raw: string | null | undefined): SocraticCriterionResult[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SocraticCriterionResult[]) : [];
  } catch {
    return [];
  }
}

function computeOverallFromCriteria(
  results: SocraticCriterionResult[]
): SocraticCriterionStatus {
  if (results.length === 0) return "PARCIAL";
  if (results.every((r) => r.status === "CUMPLIDO")) return "CUMPLIDO";
  if (results.every((r) => r.status === "FALTANTE")) return "FALTANTE";
  return "PARCIAL";
}

export interface SocraticReviewItemView {
  id: string;
  taskId: string;
  attemptNumber: number;
  draftSnapshotHash: string;
  overallStatus: SocraticCriterionStatus;
  criteriaResults: SocraticCriterionResult[];
  summaryFeedback: string;
  modelUsed: string;
  createdAt: Date;
}

export interface SocraticQuotaSummary {
  maxReviews: number;
  usedReviews: number;
  remainingReviews: number;
}

function resolveEffectiveSocraticQuota(params: {
  progressOverride?: number | null;
  taskMax?: number | null;
  cohortDefault?: number | null;
}): number {
  const resolved =
    params.progressOverride ?? params.taskMax ?? params.cohortDefault ?? 3;
  return Math.max(0, Math.min(50, Math.floor(Number(resolved))));
}

function toReviewView(row: {
  id: string;
  taskId: string;
  attemptNumber: number;
  draftSnapshotHash: string;
  criteriaResultsJson: string;
  summaryFeedback: string;
  modelUsed: string;
  createdAt: Date;
}): SocraticReviewItemView {
  const criteriaResults = parseCriteriaResultsJson(row.criteriaResultsJson);
  return {
    id: row.id,
    taskId: row.taskId,
    attemptNumber: row.attemptNumber,
    draftSnapshotHash: row.draftSnapshotHash,
    overallStatus: computeOverallFromCriteria(criteriaResults),
    criteriaResults,
    summaryFeedback: row.summaryFeedback,
    modelUsed: row.modelUsed,
    createdAt: row.createdAt,
  };
}

/**
 * Obtiene únicamente las revisiones socráticas del autor autenticado y su cuota restante.
 */
export async function getMySocraticReviewsAction(
  taskIdOrInput: string | { taskId: string }
): Promise<
  RubricAuditActionResponse<{
    reviews: SocraticReviewItemView[];
    quota: SocraticQuotaSummary;
  }>
> {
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
        socraticMaxReviews: true,
        cohort: { select: { socraticMaxReviewsPerTask: true } },
      },
    });
    if (!task) {
      return { success: false, error: "Actividad no encontrada.", status: 404 };
    }

    const access = await resolveSubjectAccess(task.subjectId, user.id);
    if (!access || !access.canView) {
      return { success: false, error: "No tienes acceso a esta actividad.", status: 403 };
    }

    const [progress, reviews] = await Promise.all([
      prisma.studentTaskProgress.findUnique({
        where: { userId_taskId: { userId: user.id, taskId: task.id } },
        select: { socraticQuotaOverride: true },
      }),
      prisma.socraticRubricReview.findMany({
        where: {
          taskId: task.id,
          userId: user.id,
          summaryFeedback: { not: "__PENDING__" },
        },
        orderBy: { attemptNumber: "desc" },
      }),
    ]);

    const maxReviews = resolveEffectiveSocraticQuota({
      progressOverride: progress?.socraticQuotaOverride,
      taskMax: task.socraticMaxReviews,
      cohortDefault: task.cohort?.socraticMaxReviewsPerTask,
    });

    const usedReviews = reviews.length;
    return {
      success: true,
      data: {
        reviews: reviews.map(toReviewView),
        quota: {
          maxReviews,
          usedReviews,
          remainingReviews: Math.max(0, maxReviews - usedReviews),
        },
      },
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudo consultar tu historial socrático.",
      status: 500,
    };
  }
}

class QuotaExceededError extends Error {
  public readonly maxReviews: number;
  constructor(maxReviews: number) {
    super(
      `Ya utilizaste tus ${maxReviews} revisiones socráticas para esta entrega.`
    );
    this.maxReviews = maxReviews;
  }
}

class ConcurrentSlotConflictError extends Error {
  constructor() {
    super("Ya hay una revisión socrática en curso para este borrador. Intenta en un momento.");
  }
}

/**
 * Audita el borrador privado del estudiante contra la rúbrica de la entrega:
 * - Solo el autor puede auditar su propio borrador.
 * - Deduplicación por `draftSnapshotHash`: un borrador idéntico retorna caché sin consumir cuota.
 * - Reserva atómica de cuota dentro de `prisma.$transaction` usando `@@unique([userId, taskId, attemptNumber])`.
 * - Reembolso automático del cupo reservado solo si ocurre un error de infraestructura antes de guardar.
 * - Emite telemetría anónima `RUBRIC_MISS` para criterios en estado `FALTANTE` o `PARCIAL`.
 */
export async function auditDraftAgainstRubricAction(input: {
  taskId: string;
  draftText?: string | null;
  approachSummary?: string | null;
}): Promise<
  RubricAuditActionResponse<{
    review: SocraticReviewItemView;
    quota: SocraticQuotaSummary;
    deduplicated: boolean;
    quotaRemaining: number;
    fromCache: boolean;
  }>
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
      select: {
        id: true,
        title: true,
        subjectId: true,
        cohortId: true,
        rubricJson: true,
        socraticMaxReviews: true,
        cohort: { select: { socraticMaxReviewsPerTask: true } },
      },
    });
    if (!task) {
      return { success: false, error: "Actividad no encontrada.", status: 404 };
    }

    const access = await resolveSubjectAccess(task.subjectId, user.id);
    if (!access || !access.canView) {
      return { success: false, error: "No tienes acceso a esta actividad.", status: 403 };
    }

    const ownDraft = await prisma.studentTaskDraft.findUnique({
      where: { taskId_userId: { taskId: task.id, userId: user.id } },
      select: { id: true, contentText: true, approachSummary: true },
    });

    const draftText = (
      typeof input.draftText === "string" && input.draftText.trim().length > 0
        ? input.draftText
        : ownDraft?.contentText ?? ""
    ).trim();

    if (draftText.length < 10) {
      return {
        success: false,
        error: "Escribe al menos unas líneas de tu borrador antes de pedir la auditoría.",
        status: 400,
      };
    }

    const approachSummary =
      typeof input.approachSummary === "string"
        ? input.approachSummary
        : ownDraft?.approachSummary ?? "";

    const draftSnapshotHash = normalizeDraftSnapshotHash(draftText, approachSummary);

    // Transacción atómica para deduplicar por hash o reservar el siguiente attemptNumber único
    const reservation = await prisma.$transaction(async (tx) => {
      const [progress, existingReviews] = await Promise.all([
        tx.studentTaskProgress.findUnique({
          where: { userId_taskId: { userId: user.id, taskId: task.id } },
          select: { socraticQuotaOverride: true },
        }),
        tx.socraticRubricReview.findMany({
          where: { taskId: task.id, userId: user.id },
          orderBy: { attemptNumber: "asc" },
        }),
      ]);

      const maxReviews = resolveEffectiveSocraticQuota({
        progressOverride: progress?.socraticQuotaOverride,
        taskMax: task.socraticMaxReviews,
        cohortDefault: task.cohort?.socraticMaxReviewsPerTask,
      });

      const cachedHit = existingReviews.find(
        (r) =>
          r.draftSnapshotHash === draftSnapshotHash &&
          r.summaryFeedback !== "__PENDING__"
      );
      if (cachedHit) {
        const completedCount = existingReviews.filter(
          (r) => r.summaryFeedback !== "__PENDING__"
        ).length;
        return {
          kind: "CACHED" as const,
          review: cachedHit,
          maxReviews,
          usedReviews: completedCount,
        };
      }

      if (existingReviews.length >= maxReviews) {
        throw new QuotaExceededError(maxReviews);
      }

      const nextAttemptNumber =
        existingReviews.length > 0
          ? Math.max(...existingReviews.map((r) => r.attemptNumber)) + 1
          : 1;

      try {
        const reserved = await tx.socraticRubricReview.create({
          data: {
            taskId: task.id,
            userId: user.id,
            draftId: ownDraft?.id ?? null,
            attemptNumber: nextAttemptNumber,
            draftSnapshotHash,
            criteriaResultsJson: "[]",
            summaryFeedback: "__PENDING__",
            modelUsed: "gemini-3.5-flash",
          },
        });
        return {
          kind: "RESERVED" as const,
          review: reserved,
          maxReviews,
          usedReviews: existingReviews.length + 1,
        };
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          throw new ConcurrentSlotConflictError();
        }
        throw err;
      }
    });

    if (reservation.kind === "CACHED") {
      const remainingReviews = Math.max(
        0,
        reservation.maxReviews - reservation.usedReviews
      );
      return {
        success: true,
        data: {
          review: toReviewView(reservation.review),
          quota: {
            maxReviews: reservation.maxReviews,
            usedReviews: reservation.usedReviews,
            remainingReviews,
          },
          deduplicated: true,
          quotaRemaining: remainingReviews,
          fromCache: true,
        },
      };
    }

    const rubricCriteria = parseRubricJson(task.rubricJson);

    try {
      const audited = await auditDraftAgainstRubricAI({
        taskTitle: task.title,
        rubricCriteria,
        draftText,
      });

      const updated = await prisma.socraticRubricReview.update({
        where: { id: reservation.review.id },
        data: {
          criteriaResultsJson: JSON.stringify(audited.criteriaResults),
          summaryFeedback: audited.summaryFeedback,
          modelUsed: audited.modelUsed,
        },
      });

      // Emitir telemetría anónima RUBRIC_MISS para criterios FALTANTE o PARCIAL
      const cohortId = task.cohortId ?? access.subject.cohortId ?? null;
      if (cohortId) {
        for (const crit of audited.criteriaResults) {
          if (crit.status === "FALTANTE" || crit.status === "PARCIAL") {
            await recordAnonymousFrictionEventInternal({
              cohortId,
              subjectId: task.subjectId,
              userId: user.id,
              taskId: task.id,
              rubricCriterionId: crit.criterionId,
              signalType: "RUBRIC_MISS",
              targetKey: buildRubricCriterionTargetKey(task.id, crit.criterionId),
            }).catch(() => {});
          }
        }
      }

      safeRevalidate(`/subjects/${task.subjectId}`);

      const remainingReviews = Math.max(
        0,
        reservation.maxReviews - reservation.usedReviews
      );
      return {
        success: true,
        data: {
          review: {
            ...toReviewView(updated),
            overallStatus: audited.overallStatus,
          },
          quota: {
            maxReviews: reservation.maxReviews,
            usedReviews: reservation.usedReviews,
            remainingReviews,
          },
          deduplicated: false,
          quotaRemaining: remainingReviews,
          fromCache: false,
        },
      };
    } catch (infraErr) {
      // Reembolso automático de cuota reservada ante error de infraestructura
      await prisma.socraticRubricReview
        .delete({ where: { id: reservation.review.id } })
        .catch(() => {});
      throw infraErr;
    }
  } catch (err) {
    if (err instanceof QuotaExceededError) {
      return { success: false, error: err.message, status: 429 };
    }
    if (err instanceof ConcurrentSlotConflictError) {
      return { success: false, error: err.message, status: 429 };
    }
    return {
      success: false,
      error: (err as Error).message || "No se pudo ejecutar la auditoría socrática.",
      status: 500,
    };
  }
}
