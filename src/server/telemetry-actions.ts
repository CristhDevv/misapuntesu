"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  checkCohortLeaderAccess,
  CohortLeadershipError,
  computeAnonVoterHash,
  requireCohortLeader,
} from "@/lib/cohort-security";
import {
  buildRubricCriterionTargetKey,
  buildSubtopicTargetKey,
  DEFAULT_FRICTION_MIN_SAMPLES,
  DEFAULT_FRICTION_THRESHOLD_PCT,
  evaluateFrictionThreshold,
  FrictionSignalType,
  FrictionThresholdEvaluation,
  isRemediationLockStale,
  isValidFrictionSignalType,
} from "@/lib/telemetry";
import { parseRubricJson } from "@/lib/academic/survival-blocks";
import {
  generateRemediationCapsuleAI,
  RemediationQuickCheckItem,
} from "@/lib/ai/remediation-capsule";
import { resolveSubjectAccess } from "@/server/study-plan-queries";

export type TelemetryActionResponse<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: string; status?: 401 | 403 | 404 | 400 | 500 };

function safeRevalidate(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Safe outside Next.js HTTP context (unit tests)
  }
}

function isUniqueConstraintError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === "P2002";
}

function parseQuickCheckJson(raw: string | null | undefined): RemediationQuickCheckItem[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RemediationQuickCheckItem[]) : [];
  } catch {
    return [];
  }
}

export interface RecordAnonymousFrictionParams {
  cohortId: string;
  subjectId: string;
  userId: string;
  sessionId?: string | null;
  subtopicId?: string | null;
  taskId?: string | null;
  rubricCriterionId?: string | null;
  signalType: FrictionSignalType;
  targetKey: string;
  clientEventId?: string | null;
}

/**
 * Persiste una señal de fricción de manera 100% anónima (cero PII, sin userId en DB).
 * Idempotente tanto por `clientEventId` como por `(cohortId, signalType, targetKey, anonVoterHash)`.
 */
export async function recordAnonymousFrictionEventInternal(
  params: RecordAnonymousFrictionParams
): Promise<{ recorded: boolean; deduplicated: boolean; targetKey: string }> {
  const cleanTargetKey = params.targetKey.trim();
  const cleanClientEventId = params.clientEventId?.trim() || null;

  if (cleanClientEventId) {
    const existingByClientId = await prisma.frictionTelemetryEvent.findUnique({
      where: { clientEventId: cleanClientEventId },
      select: { id: true },
    });
    if (existingByClientId) {
      return { recorded: false, deduplicated: true, targetKey: cleanTargetKey };
    }
  }

  const anonVoterHash = computeAnonVoterHash({
    cohortId: params.cohortId,
    targetKey: cleanTargetKey,
    userId: params.userId,
  });

  const existingByTarget = await prisma.frictionTelemetryEvent.findUnique({
    where: {
      cohortId_signalType_targetKey_anonVoterHash: {
        cohortId: params.cohortId,
        signalType: params.signalType,
        targetKey: cleanTargetKey,
        anonVoterHash,
      },
    },
    select: { id: true },
  });

  if (existingByTarget) {
    return { recorded: false, deduplicated: true, targetKey: cleanTargetKey };
  }

  try {
    await prisma.frictionTelemetryEvent.create({
      data: {
        cohortId: params.cohortId,
        subjectId: params.subjectId,
        sessionId: params.sessionId ?? null,
        subtopicId: params.subtopicId ?? null,
        taskId: params.taskId ?? null,
        rubricCriterionId: params.rubricCriterionId ?? null,
        signalType: params.signalType,
        targetKey: cleanTargetKey,
        anonVoterHash,
        clientEventId: cleanClientEventId,
      },
    });
    return { recorded: true, deduplicated: false, targetKey: cleanTargetKey };
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return { recorded: false, deduplicated: true, targetKey: cleanTargetKey };
    }
    throw err;
  }
}

export interface RemediationEvaluationOutput {
  triggered: boolean;
  alreadyPublished?: boolean;
  inProgress?: boolean;
  status: string;
  capsuleId: string | null;
  title: string | null;
  evaluation: FrictionThresholdEvaluation;
  capsule: {
    id: string;
    cohortId: string;
    subjectId: string;
    subtopicId: string | null;
    triggerKey: string;
    title: string;
    explanationMarkdown: string;
    workedAnalogy: string;
    quickCheck: RemediationQuickCheckItem[];
    triggerFrictionPct: number;
    triggerSampleCount: number;
    modelUsed: string;
    status: string;
    generatedAt: Date;
  } | null;
}

function serializeCapsuleRow(row: {
  id: string;
  cohortId: string;
  subjectId: string;
  subtopicId: string | null;
  triggerKey: string;
  title: string;
  explanationMarkdown: string;
  workedAnalogy: string;
  quickCheckJson: string;
  triggerFrictionPct: number;
  triggerSampleCount: number;
  modelUsed: string;
  status: string;
  generatedAt: Date;
}) {
  return {
    id: row.id,
    cohortId: row.cohortId,
    subjectId: row.subjectId,
    subtopicId: row.subtopicId,
    triggerKey: row.triggerKey,
    title: row.title,
    explanationMarkdown: row.explanationMarkdown,
    workedAnalogy: row.workedAnalogy,
    quickCheck: parseQuickCheckJson(row.quickCheckJson),
    triggerFrictionPct: row.triggerFrictionPct,
    triggerSampleCount: row.triggerSampleCount,
    modelUsed: row.modelUsed,
    status: row.status,
    generatedAt: row.generatedAt,
  };
}

/**
 * Evalúa si la fricción anónima en un subtema supera el umbral de la cohorte (default 35%)
 * y ejecuta generación single-flight (`GENERATING -> PUBLISHED`) con `@@unique([cohortId, triggerKey])`.
 */
export async function evaluateRemediationThresholdInternal(params: {
  cohortId: string;
  subtopicId: string;
  force?: boolean;
}): Promise<RemediationEvaluationOutput> {
  const [cohort, subtopic, cohortActiveCount] = await Promise.all([
    prisma.cohortGroup.findUnique({
      where: { id: params.cohortId },
      select: {
        id: true,
        frictionThresholdPct: true,
        frictionMinSamples: true,
      },
    }),
    prisma.sessionSubtopic.findUnique({
      where: { id: params.subtopicId },
      select: {
        id: true,
        title: true,
        plainSummary: true,
        sessionId: true,
        subjectId: true,
        cohortId: true,
        studyTopicId: true,
        session: { select: { title: true } },
        studyTopic: { select: { title: true } },
      },
    }),
    prisma.cohortMember.count({ where: { cohortId: params.cohortId } }),
  ]);

  if (!cohort || !subtopic) {
    throw new Error("Cohorte o subtema no encontrado para evaluar nivelación.");
  }

  const triggerKey = buildSubtopicTargetKey(subtopic.id);

  // Contamos votantes únicos (anonVoterHash) para este subtema en la cohorte
  const events = await prisma.frictionTelemetryEvent.findMany({
    where: {
      cohortId: cohort.id,
      OR: [{ subtopicId: subtopic.id }, { targetKey: triggerKey }],
    },
    select: { anonVoterHash: true },
  });

  const uniqueAffectedCount = new Set(events.map((e) => e.anonVoterHash)).size;

  const evaluation = evaluateFrictionThreshold({
    uniqueAffectedCount,
    cohortActiveCount,
    thresholdPct: cohort.frictionThresholdPct ?? DEFAULT_FRICTION_THRESHOLD_PCT,
    minSamples: cohort.frictionMinSamples ?? DEFAULT_FRICTION_MIN_SAMPLES,
  });

  const existing = await prisma.remediationCapsule.findUnique({
    where: {
      cohortId_triggerKey: {
        cohortId: cohort.id,
        triggerKey,
      },
    },
  });

  if (existing && existing.status === "PUBLISHED" && !params.force) {
    const serialized = serializeCapsuleRow(existing);
    return {
      triggered: false,
      alreadyPublished: true,
      status: serialized.status,
      capsuleId: serialized.id,
      title: serialized.title,
      evaluation,
      capsule: serialized,
    };
  }

  if (!params.force && !evaluation.thresholdExceeded) {
    const existingPublished =
      existing && existing.status === "PUBLISHED" ? serializeCapsuleRow(existing) : null;
    return {
      triggered: false,
      status: existingPublished?.status ?? "NONE",
      capsuleId: existingPublished?.id ?? null,
      title: existingPublished?.title ?? null,
      evaluation,
      capsule: existingPublished,
    };
  }

  if (existing && existing.status === "GENERATING" && !isRemediationLockStale(existing.updatedAt)) {
    return {
      triggered: false,
      inProgress: true,
      status: "GENERATING",
      capsuleId: existing.id,
      title: existing.title,
      evaluation,
      capsule: null,
    };
  }

  let lockId = "";
  let createdNewLock = false;
  const previousStatus = existing?.status ?? null;

  if (!existing) {
    try {
      const created = await prisma.remediationCapsule.create({
        data: {
          cohortId: cohort.id,
          subjectId: subtopic.subjectId,
          sessionId: subtopic.sessionId,
          subtopicId: subtopic.id,
          studyTopicId: subtopic.studyTopicId,
          triggerKey,
          title: `Cápsula de Nivelación: ${subtopic.title}`,
          explanationMarkdown: "",
          workedAnalogy: "",
          quickCheckJson: "[]",
          triggerFrictionPct: evaluation.frictionPct,
          triggerSampleCount: uniqueAffectedCount,
          modelUsed: "gemini-3.5-flash",
          status: "GENERATING",
        },
        select: { id: true },
      });
      lockId = created.id;
      createdNewLock = true;
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return {
          triggered: false,
          inProgress: true,
          status: "GENERATING",
          capsuleId: null,
          title: null,
          evaluation,
          capsule: null,
        };
      }
      throw err;
    }
  } else {
    const acquired = await prisma.remediationCapsule.updateMany({
      where: {
        id: existing.id,
        updatedAt: existing.updatedAt,
      },
      data: {
        status: "GENERATING",
        triggerFrictionPct: evaluation.frictionPct,
        triggerSampleCount: uniqueAffectedCount,
      },
    });
    if (acquired.count === 0) {
      return {
        triggered: false,
        inProgress: true,
        status: "GENERATING",
        capsuleId: existing.id,
        title: existing.title,
        evaluation,
        capsule: null,
      };
    }
    lockId = existing.id;
  }

  try {
    const generated = await generateRemediationCapsuleAI({
      topicTitle: subtopic.studyTopic?.title || subtopic.session?.title || subtopic.title,
      subtopicTitle: subtopic.title,
      plainSummary: subtopic.plainSummary,
      frictionPct: evaluation.frictionPct,
    });

    const published = await prisma.remediationCapsule.update({
      where: { id: lockId },
      data: {
        title: generated.title,
        explanationMarkdown: generated.explanationMarkdown,
        workedAnalogy: generated.workedAnalogy,
        quickCheckJson: JSON.stringify(generated.quickCheck),
        triggerFrictionPct: evaluation.frictionPct,
        triggerSampleCount: uniqueAffectedCount,
        modelUsed: generated.modelUsed,
        status: "PUBLISHED",
        generatedAt: new Date(),
      },
    });

    safeRevalidate(`/sessions/${subtopic.sessionId}`);
    safeRevalidate(`/subjects/${subtopic.subjectId}`);

    const serialized = serializeCapsuleRow(published);
    return {
      triggered: true,
      status: serialized.status,
      capsuleId: serialized.id,
      title: serialized.title,
      evaluation,
      capsule: serialized,
    };
  } catch (err) {
    if (createdNewLock) {
      await prisma.remediationCapsule.delete({ where: { id: lockId } }).catch(() => {});
    } else if (previousStatus === "PUBLISHED") {
      await prisma.remediationCapsule
        .update({ where: { id: lockId }, data: { status: "PUBLISHED" } })
        .catch(() => {});
    } else {
      await prisma.remediationCapsule
        .update({ where: { id: lockId }, data: { status: "ARCHIVED" } })
        .catch(() => {});
    }
    throw err;
  }
}

/**
 * Registra una señal anónima de fricción estudiantil (`LOST_HERE`, `MICROCHECK_MISS`, `RUBRIC_MISS`)
 * sin almacenar PII ni `userId`. Si aplica a un subtema, evalúa el disparo de nivelación.
 */
export async function recordFrictionSignalAction(input: {
  cohortId?: string | null;
  subjectId: string;
  sessionId?: string | null;
  subtopicId?: string | null;
  taskId?: string | null;
  rubricCriterionId?: string | null;
  signalType: FrictionSignalType | string;
  targetKey?: string | null;
  clientEventId?: string | null;
}): Promise<
  TelemetryActionResponse<{
    recorded: boolean;
    deduplicated: boolean;
    targetKey: string;
    remediationTriggered: boolean;
    capsuleId?: string;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Debes iniciar sesión.", status: 401 };
    }

    const subjectId = typeof input?.subjectId === "string" ? input.subjectId.trim() : "";
    if (!subjectId) {
      return { success: false, error: "Materia no especificada.", status: 400 };
    }

    if (!isValidFrictionSignalType(input?.signalType)) {
      return { success: false, error: "Tipo de señal de fricción inválido.", status: 400 };
    }

    const access = await resolveSubjectAccess(subjectId, user.id);
    if (!access || !access.canView) {
      return { success: false, error: "No tienes acceso a esta materia.", status: 403 };
    }

    const cohortId = input.cohortId?.trim() || access.subject.cohortId || null;
    if (!cohortId) {
      return {
        success: true,
        data: {
          recorded: false,
          deduplicated: false,
          targetKey: "",
          remediationTriggered: false,
        },
      };
    }

    const subtopicId = input.subtopicId?.trim() || null;
    const taskId = input.taskId?.trim() || null;
    const rubricCriterionId = input.rubricCriterionId?.trim() || null;

    const targetKey = subtopicId
      ? buildSubtopicTargetKey(subtopicId)
      : taskId && rubricCriterionId
      ? buildRubricCriterionTargetKey(taskId, rubricCriterionId)
      : input.targetKey?.trim() || "";

    if (!targetKey) {
      return {
        success: false,
        error: "Debes indicar un subtema o criterio de rúbrica.",
        status: 400,
      };
    }

    const res = await recordAnonymousFrictionEventInternal({
      cohortId,
      subjectId,
      userId: user.id,
      sessionId: input.sessionId?.trim() || null,
      subtopicId,
      taskId,
      rubricCriterionId,
      signalType: input.signalType,
      targetKey,
      clientEventId: input.clientEventId ?? null,
    });

    let remediationTriggered = false;
    let capsuleId: string | undefined;

    if (res.recorded && subtopicId) {
      try {
        const evalResult = await evaluateRemediationThresholdInternal({
          cohortId,
          subtopicId,
          force: false,
        });
        remediationTriggered = evalResult.triggered;
        capsuleId = evalResult.capsule?.id;
      } catch {
        // Fail-soft so telemetry ingestion never fails if AI generation hiccups
      }
    }

    return {
      success: true,
      data: {
        ...res,
        remediationTriggered,
        ...(capsuleId ? { capsuleId } : {}),
      },
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudo registrar la señal de fricción.",
      status: 500,
    };
  }
}

export interface CohortFrictionSubtopicRow {
  subtopicId: string;
  sessionId: string;
  subjectId: string;
  title: string;
  sessionTitle: string;
  uniqueAffectedCount: number;
  frictionPct: number;
  thresholdExceeded: boolean;
  isGranularSignalSuppressed: boolean;
  signalsByType: {
    LOST_HERE: number;
    MICROCHECK_MISS: number;
  };
  remediationCapsule: {
    id: string;
    title: string;
    status: string;
    generatedAt: Date;
  } | null;
}

export interface CohortFrictionRubricRow {
  taskId: string;
  taskTitle: string;
  subjectId: string;
  criterionId: string;
  criterionTitle: string;
  uniqueAffectedCount: number;
  frictionPct: number;
  thresholdExceeded: boolean;
  isGranularSignalSuppressed: boolean;
}

export interface CohortFrictionHeatmapData {
  cohortId: string;
  cohortName: string;
  cohortActiveCount: number;
  frictionThresholdPct: number;
  frictionMinSamples: number;
  isCohortKAnonymous: boolean;
  subtopics: CohortFrictionSubtopicRow[];
  rubricCriteria: CohortFrictionRubricRow[];
}

/**
 * Devuelve el mapa de calor anónimo de fricción de la cohorte.
 * ESTRICTO: Solo `MONITOR` o `CO_MONITOR` (`requireCohortLeader`). Retorna 403 para `STUDENT`.
 * Aplica piso de k-anonimato (`frictionMinSamples`) y supresión granular.
 */
export async function getCohortFrictionHeatmapAction(input: {
  cohortId: string;
  subjectId?: string | null;
}): Promise<TelemetryActionResponse<CohortFrictionHeatmapData>> {
  try {
    const user = await getCurrentUser();
    const cohortId = typeof input?.cohortId === "string" ? input.cohortId.trim() : "";

    const leaderCheck = await checkCohortLeaderAccess(user?.id, cohortId);
    if (!leaderCheck.ok) {
      return {
        success: false,
        error: leaderCheck.error,
        status: leaderCheck.status,
      };
    }

    const subjectId = input.subjectId?.trim() || null;

    const [cohort, cohortActiveCount, subtopics, tasks, events, capsules] =
      await Promise.all([
        prisma.cohortGroup.findUnique({
          where: { id: cohortId },
          select: {
            id: true,
            name: true,
            frictionThresholdPct: true,
            frictionMinSamples: true,
          },
        }),
        prisma.cohortMember.count({ where: { cohortId } }),
        prisma.sessionSubtopic.findMany({
          where: {
            OR: [{ cohortId }, { session: { cohortId } }],
            ...(subjectId ? { subjectId } : {}),
          },
          select: {
            id: true,
            sessionId: true,
            subjectId: true,
            title: true,
            session: { select: { title: true } },
          },
          orderBy: [{ createdAt: "desc" }, { orderIndex: "asc" }],
        }),
        prisma.taskAssignment.findMany({
          where: {
            cohortId,
            ...(subjectId ? { subjectId } : {}),
          },
          select: {
            id: true,
            subjectId: true,
            title: true,
            rubricJson: true,
          },
        }),
        prisma.frictionTelemetryEvent.findMany({
          where: {
            cohortId,
            ...(subjectId ? { subjectId } : {}),
          },
          select: {
            subtopicId: true,
            taskId: true,
            rubricCriterionId: true,
            signalType: true,
            targetKey: true,
            anonVoterHash: true,
          },
        }),
        prisma.remediationCapsule.findMany({
          where: {
            cohortId,
            ...(subjectId ? { subjectId } : {}),
          },
          select: {
            id: true,
            subtopicId: true,
            triggerKey: true,
            title: true,
            status: true,
            generatedAt: true,
          },
        }),
      ]);

    if (!cohort) {
      return { success: false, error: "Grupo de carrera no encontrado.", status: 404 };
    }

    const thresholdPct = cohort.frictionThresholdPct ?? DEFAULT_FRICTION_THRESHOLD_PCT;
    const minSamples = cohort.frictionMinSamples ?? DEFAULT_FRICTION_MIN_SAMPLES;
    const isCohortKAnonymous = cohortActiveCount >= minSamples;

    const capsuleBySubtopicId = new Map<
      string,
      { id: string; title: string; status: string; generatedAt: Date }
    >();
    for (const c of capsules) {
      if (c.subtopicId) {
        capsuleBySubtopicId.set(c.subtopicId, {
          id: c.id,
          title: c.title,
          status: c.status,
          generatedAt: c.generatedAt,
        });
      }
    }

    const subtopicRows: CohortFrictionSubtopicRow[] = subtopics.map((st) => {
      const targetKey = buildSubtopicTargetKey(st.id);
      const matching = events.filter(
        (e) => e.subtopicId === st.id || e.targetKey === targetKey
      );
      const uniqueAll = new Set(matching.map((e) => e.anonVoterHash)).size;
      const lostUnique = new Set(
        matching.filter((e) => e.signalType === "LOST_HERE").map((e) => e.anonVoterHash)
      ).size;
      const missUnique = new Set(
        matching
          .filter((e) => e.signalType === "MICROCHECK_MISS")
          .map((e) => e.anonVoterHash)
      ).size;

      const evaluated = evaluateFrictionThreshold({
        uniqueAffectedCount: uniqueAll,
        cohortActiveCount,
        thresholdPct,
        minSamples,
      });

      return {
        subtopicId: st.id,
        sessionId: st.sessionId,
        subjectId: st.subjectId,
        title: st.title,
        sessionTitle: st.session.title,
        uniqueAffectedCount: evaluated.uniqueAffectedCount,
        frictionPct: evaluated.frictionPct,
        thresholdExceeded: evaluated.thresholdExceeded,
        isGranularSignalSuppressed: evaluated.isGranularSignalSuppressed,
        signalsByType: {
          LOST_HERE: evaluated.isGranularSignalSuppressed ? 0 : lostUnique,
          MICROCHECK_MISS: evaluated.isGranularSignalSuppressed ? 0 : missUnique,
        },
        remediationCapsule: capsuleBySubtopicId.get(st.id) ?? null,
      };
    });

    const rubricRows: CohortFrictionRubricRow[] = [];
    for (const task of tasks) {
      const criteria = parseRubricJson(task.rubricJson);
      for (const crit of criteria) {
        const critTargetKey = buildRubricCriterionTargetKey(task.id, crit.id);
        const matching = events.filter(
          (e) =>
            (e.taskId === task.id && e.rubricCriterionId === crit.id) ||
            e.targetKey === critTargetKey
        );
        const uniqueCount = new Set(matching.map((e) => e.anonVoterHash)).size;
        const evaluated = evaluateFrictionThreshold({
          uniqueAffectedCount: uniqueCount,
          cohortActiveCount,
          thresholdPct,
          minSamples,
        });

        if (uniqueCount > 0 || evaluated.thresholdExceeded) {
          rubricRows.push({
            taskId: task.id,
            taskTitle: task.title,
            subjectId: task.subjectId,
            criterionId: crit.id,
            criterionTitle: crit.title,
            uniqueAffectedCount: evaluated.uniqueAffectedCount,
            frictionPct: evaluated.frictionPct,
            thresholdExceeded: evaluated.thresholdExceeded,
            isGranularSignalSuppressed: evaluated.isGranularSignalSuppressed,
          });
        }
      }
    }

    return {
      success: true,
      data: {
        cohortId: cohort.id,
        cohortName: cohort.name,
        cohortActiveCount,
        frictionThresholdPct: thresholdPct,
        frictionMinSamples: minSamples,
        isCohortKAnonymous,
        subtopics: subtopicRows.sort((a, b) => b.frictionPct - a.frictionPct),
        rubricCriteria: rubricRows.sort((a, b) => b.frictionPct - a.frictionPct),
      },
    };
  } catch (err) {
    if (err instanceof CohortLeadershipError) {
      return { success: false, error: err.message, status: err.status };
    }
    return {
      success: false,
      error: (err as Error).message || "No se pudo cargar el mapa de calor de fricción.",
      status: 500,
    };
  }
}

/**
 * Lectura pura de DB de la Cápsula de Nivelación publicada para un subtema (cero llamadas LLM).
 */
export async function getSubtopicRemediationCapsuleAction(
  subtopicIdOrInput: string | { subtopicId: string }
): Promise<TelemetryActionResponse<RemediationEvaluationOutput["capsule"]>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Debes iniciar sesión.", status: 401 };
    }

    const subtopicId =
      typeof subtopicIdOrInput === "string"
        ? subtopicIdOrInput.trim()
        : subtopicIdOrInput?.subtopicId?.trim() || "";

    if (!subtopicId) {
      return { success: false, error: "Subtema no especificado.", status: 400 };
    }

    const subtopic = await prisma.sessionSubtopic.findUnique({
      where: { id: subtopicId },
      select: { id: true, subjectId: true, cohortId: true },
    });
    if (!subtopic) {
      return { success: false, error: "Subtema no encontrado.", status: 404 };
    }

    const access = await resolveSubjectAccess(subtopic.subjectId, user.id);
    if (!access || !access.canView) {
      return { success: false, error: "No tienes acceso a este subtema.", status: 403 };
    }

    const capsule = await prisma.remediationCapsule.findFirst({
      where: {
        status: "PUBLISHED",
        OR: [
          { subtopicId: subtopic.id },
          { triggerKey: buildSubtopicTargetKey(subtopic.id) },
        ],
      },
      orderBy: { updatedAt: "desc" },
    });

    return {
      success: true,
      data: capsule ? serializeCapsuleRow(capsule) : null,
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "Error consultando la cápsula de nivelación.",
      status: 500,
    };
  }
}

/**
 * Evalúa el umbral de fricción de un subtema y genera la Cápsula de Nivelación una sola vez
 * mediante el lock atómico `GENERATING -> PUBLISHED`.
 */
export async function evaluateRemediationThresholdAction(input: {
  cohortId: string;
  subtopicId?: string | null;
  subjectId?: string | null;
  targetKey?: string | null;
  taskId?: string | null;
  rubricCriterionId?: string | null;
  force?: boolean;
}): Promise<TelemetryActionResponse<RemediationEvaluationOutput>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Debes iniciar sesión.", status: 401 };
    }

    const cohortId = input.cohortId?.trim() || "";
    let subtopicId = input.subtopicId?.trim() || "";
    if (!subtopicId && input.targetKey?.startsWith("subtopic:")) {
      subtopicId = input.targetKey.slice("subtopic:".length).trim();
    }
    if (!cohortId || !subtopicId) {
      return { success: false, error: "cohortId y subtopicId son obligatorios.", status: 400 };
    }

    if (input.force) {
      await requireCohortLeader(user.id, cohortId);
    } else {
      const subtopic = await prisma.sessionSubtopic.findUnique({
        where: { id: subtopicId },
        select: { subjectId: true },
      });
      if (!subtopic) {
        return { success: false, error: "Subtema no encontrado.", status: 404 };
      }
      const access = await resolveSubjectAccess(subtopic.subjectId, user.id);
      if (!access || !access.canView) {
        return { success: false, error: "No tienes acceso a este subtema.", status: 403 };
      }
    }

    const result = await evaluateRemediationThresholdInternal({
      cohortId,
      subtopicId,
      force: Boolean(input.force),
    });

    return { success: true, data: result };
  } catch (err) {
    if (err instanceof CohortLeadershipError) {
      return { success: false, error: err.message, status: err.status };
    }
    return {
      success: false,
      error: (err as Error).message || "No se pudo evaluar la nivelación del grupo.",
      status: 500,
    };
  }
}
