"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { resolveSubjectAccess } from "@/server/study-plan-queries";
import {
  gradeMicroCheckAttempt,
  parseMicroCheckOptions,
  sessionSubtopicInputSchema,
} from "@/lib/academic/micro-checks";
import {
  parseRubricJson,
  parseSurvivalBlocksJson,
  RubricCriterion,
  serializeRubricJson,
  serializeSurvivalBlocksJson,
  SurvivalBlock,
} from "@/lib/academic/survival-blocks";
import {
  generateSessionSubtopicsAndChecksAI,
  translateTaskRubricAndBlocksAI,
} from "@/lib/ai/learning-pack-ai";
import { parseSessionTopics } from "@/lib/sessions";
import { parseTaskSteps } from "@/lib/cohort";
import {
  AUDIO_CAPSULES_BUCKET,
  deleteStorageObjects,
} from "@/lib/supabase-storage";
import { buildSubtopicTargetKey } from "@/lib/telemetry";
import {
  evaluateRemediationThresholdInternal,
  recordAnonymousFrictionEventInternal,
} from "@/server/telemetry-actions";

export type LearningPackActionResponse<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: string };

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

/**
 * Crea o actualiza subtemas y micro-checks de una sesión (solo owner / MONITOR / CO_MONITOR).
 */
export async function upsertSessionSubtopicsAction(input: {
  sessionId: string;
  subtopics: Array<{
    id?: string;
    externalKey?: string | null;
    studyTopicId?: string | null;
    orderIndex?: number;
    title: string;
    plainSummary?: string;
    keyTakeaways?: string[];
    startSeconds?: number | null;
    endSeconds?: number | null;
    estimatedMinutes?: number | null;
    microChecks?: Array<{
      externalKey?: string | null;
      orderIndex?: number;
      prompt: string;
      options: Array<{ id: string; text: string }>;
      correctOptionId: string;
      explanation?: string;
    }>;
  }>;
}): Promise<
  LearningPackActionResponse<{
    sessionId: string;
    subtopicIds: string[];
    packVersion: number;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const sessionId = typeof input?.sessionId === "string" ? input.sessionId.trim() : "";
    if (!sessionId) return { success: false, error: "Sesión no especificada." };

    const session = await prisma.classSession.findUnique({
      where: { id: sessionId },
      select: { id: true, subjectId: true, cohortId: true },
    });
    if (!session) return { success: false, error: "Sesión no encontrada." };

    const access = await resolveSubjectAccess(session.subjectId, user.id);
    if (!access || !access.canManage) {
      return {
        success: false,
        error: "No tienes permisos para editar los subtemas de esta sesión.",
      };
    }

    const validatedSubtopics = (input.subtopics || []).map((st, idx) => ({
      id: st.id,
      parsed: sessionSubtopicInputSchema.parse({
        ...st,
        orderIndex: st.orderIndex ?? idx,
      }),
    }));

    const cohortId = session.cohortId ?? access.subject.cohortId ?? null;

    const result = await prisma.$transaction(async (tx) => {
      const subtopicIds: string[] = [];

      for (const { id: existingId, parsed } of validatedSubtopics) {
        const cleanExternalKey = parsed.externalKey?.trim() || null;
        const subtopicPayload = {
          sessionId: session.id,
          subjectId: session.subjectId,
          cohortId,
          studyTopicId: parsed.studyTopicId || null,
          externalKey: cleanExternalKey,
          orderIndex: parsed.orderIndex,
          title: parsed.title,
          plainSummary: parsed.plainSummary,
          keyTakeawaysJson: JSON.stringify(parsed.keyTakeaways),
          startSeconds: parsed.startSeconds ?? null,
          endSeconds: parsed.endSeconds ?? null,
          estimatedMinutes: parsed.estimatedMinutes ?? null,
        };

        let subtopicId: string;
        if (existingId) {
          const updated = await tx.sessionSubtopic.update({
            where: { id: existingId },
            data: subtopicPayload,
            select: { id: true },
          });
          subtopicId = updated.id;
        } else if (cleanExternalKey) {
          const upserted = await tx.sessionSubtopic.upsert({
            where: {
              sessionId_externalKey: {
                sessionId: session.id,
                externalKey: cleanExternalKey,
              },
            },
            update: subtopicPayload,
            create: subtopicPayload,
            select: { id: true },
          });
          subtopicId = upserted.id;
        } else {
          const created = await tx.sessionSubtopic.create({
            data: subtopicPayload,
            select: { id: true },
          });
          subtopicId = created.id;
        }

        subtopicIds.push(subtopicId);

        if (parsed.microChecks.length > 0) {
          const incomingKeys = parsed.microChecks
            .map((mc) => mc.externalKey?.trim() || null)
            .filter((k): k is string => Boolean(k));

          if (incomingKeys.length === parsed.microChecks.length) {
            await tx.subtopicMicroCheck.deleteMany({
              where: {
                subtopicId,
                externalKey: { notIn: incomingKeys },
              },
            });
            for (let cIdx = 0; cIdx < parsed.microChecks.length; cIdx++) {
              const mc = parsed.microChecks[cIdx];
              const mcKey = mc.externalKey!.trim();
              const validCorrect = mc.options.some((o) => o.id === mc.correctOptionId)
                ? mc.correctOptionId
                : mc.options[0].id;
              await tx.subtopicMicroCheck.upsert({
                where: {
                  subtopicId_externalKey: {
                    subtopicId,
                    externalKey: mcKey,
                  },
                },
                update: {
                  orderIndex: mc.orderIndex ?? cIdx,
                  prompt: mc.prompt,
                  optionsJson: JSON.stringify(mc.options),
                  correctOptionId: validCorrect,
                  explanation: mc.explanation,
                },
                create: {
                  subtopicId,
                  externalKey: mcKey,
                  orderIndex: mc.orderIndex ?? cIdx,
                  prompt: mc.prompt,
                  optionsJson: JSON.stringify(mc.options),
                  correctOptionId: validCorrect,
                  explanation: mc.explanation,
                },
              });
            }
          } else {
            await tx.subtopicMicroCheck.deleteMany({ where: { subtopicId } });
            for (let cIdx = 0; cIdx < parsed.microChecks.length; cIdx++) {
              const mc = parsed.microChecks[cIdx];
              const validCorrect = mc.options.some((o) => o.id === mc.correctOptionId)
                ? mc.correctOptionId
                : mc.options[0].id;
              await tx.subtopicMicroCheck.create({
                data: {
                  subtopicId,
                  externalKey: mc.externalKey?.trim() || null,
                  orderIndex: mc.orderIndex ?? cIdx,
                  prompt: mc.prompt,
                  optionsJson: JSON.stringify(mc.options),
                  correctOptionId: validCorrect,
                  explanation: mc.explanation,
                },
              });
            }
          }
        }
      }

      const updatedSession = await tx.classSession.update({
        where: { id: session.id },
        data: { packVersion: { increment: 1 } },
        select: { packVersion: true },
      });

      return { subtopicIds, packVersion: updatedSession.packVersion };
    });

    safeRevalidate(`/sessions/${session.id}`);
    safeRevalidate(`/subjects/${session.subjectId}`);

    return {
      success: true,
      data: {
        sessionId: session.id,
        subtopicIds: result.subtopicIds,
        packVersion: result.packVersion,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudieron guardar los subtemas de la sesión.",
    };
  }
}

/**
 * Genera y cachea en DB subtemas + 3-4 micro-checks por subtema para una sesión.
 * Si ya existen en DB y `forceRegenerate` es falso, devuelve caché sin llamar a Gemini.
 */
export async function generateSessionSubtopicsAndChecksAction(input: {
  sessionId: string;
  forceRegenerate?: boolean;
}): Promise<
  LearningPackActionResponse<{
    sessionId: string;
    cached: boolean;
    usedAI: boolean;
    subtopicsCount: number;
    packVersion: number;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const sessionId = typeof input?.sessionId === "string" ? input.sessionId.trim() : "";
    if (!sessionId) return { success: false, error: "Sesión no especificada." };

    const session = await prisma.classSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        subjectId: true,
        cohortId: true,
        title: true,
        transcript: true,
        topicsJson: true,
        packVersion: true,
        subject: { select: { name: true, cohortId: true } },
        subtopics: {
          select: { id: true },
        },
      },
    });

    if (!session) return { success: false, error: "Sesión no encontrada." };

    const access = await resolveSubjectAccess(session.subjectId, user.id);
    if (!access || !access.canManage) {
      return {
        success: false,
        error: "No tienes permisos para generar micro-checks en esta sesión.",
      };
    }

    if (!input.forceRegenerate && session.subtopics.length > 0) {
      return {
        success: true,
        data: {
          sessionId: session.id,
          cached: true,
          usedAI: false,
          subtopicsCount: session.subtopics.length,
          packVersion: session.packVersion,
        },
      };
    }

    const existingTopics = parseSessionTopics(session.topicsJson);
    const generated = await generateSessionSubtopicsAndChecksAI({
      sessionTitle: session.title,
      subjectName: session.subject.name,
      transcript: session.transcript,
      existingTopics,
    });

    const saveRes = await upsertSessionSubtopicsAction({
      sessionId: session.id,
      subtopics: generated.subtopics,
    });

    if (!saveRes.success) {
      return { success: false, error: saveRes.error };
    }

    return {
      success: true,
      data: {
        sessionId: session.id,
        cached: false,
        usedAI: generated.usedAI,
        subtopicsCount: saveRes.data.subtopicIds.length,
        packVersion: saveRes.data.packVersion,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudieron generar los subtemas y micro-checks.",
    };
  }
}

/**
 * Califica un intento de micro-check (idempotente por `clientEventId` para sync offline).
 * Si el estudiante falla, emite automáticamente telemetría anónima `MICROCHECK_MISS`.
 */
export async function submitMicroCheckAttemptAction(input: {
  microCheckId: string;
  selectedOptionId: string;
  clientEventId?: string | null;
}): Promise<
  LearningPackActionResponse<{
    attemptId: string;
    microCheckId: string;
    selectedOptionId: string;
    isCorrect: boolean;
    correctOptionId: string;
    explanation: string;
    deduplicated: boolean;
    telemetryRecorded: boolean;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const microCheckId =
      typeof input?.microCheckId === "string" ? input.microCheckId.trim() : "";
    const selectedOptionId =
      typeof input?.selectedOptionId === "string" ? input.selectedOptionId.trim() : "";
    const clientEventId = input.clientEventId?.trim() || null;

    if (!microCheckId || !selectedOptionId) {
      return {
        success: false,
        error: "Debes indicar la pregunta y la opción seleccionada.",
      };
    }

    const check = await prisma.subtopicMicroCheck.findUnique({
      where: { id: microCheckId },
      include: {
        subtopic: {
          select: {
            id: true,
            sessionId: true,
            subjectId: true,
            cohortId: true,
            subject: { select: { cohortId: true } },
            session: { select: { cohortId: true } },
          },
        },
      },
    });

    if (!check) {
      return { success: false, error: "Micro-check no encontrado." };
    }

    const access = await resolveSubjectAccess(check.subtopic.subjectId, user.id);
    if (!access || !access.canView) {
      return { success: false, error: "No tienes acceso a esta actividad." };
    }

    const options = parseMicroCheckOptions(check.optionsJson);

    if (clientEventId) {
      const existing = await prisma.studentMicroCheckAttempt.findUnique({
        where: { clientEventId },
      });
      if (existing) {
        if (existing.userId !== user.id) {
          return { success: false, error: "Identificador de evento inválido." };
        }
        return {
          success: true,
          data: {
            attemptId: existing.id,
            microCheckId: existing.microCheckId,
            selectedOptionId: existing.selectedOptionId,
            isCorrect: existing.isCorrect,
            correctOptionId: check.correctOptionId,
            explanation: check.explanation,
            deduplicated: true,
            telemetryRecorded: false,
          },
        };
      }
    }

    const graded = gradeMicroCheckAttempt(
      {
        options,
        correctOptionId: check.correctOptionId,
        explanation: check.explanation,
      },
      selectedOptionId
    );

    if (!graded.isValidOption) {
      return { success: false, error: "La opción seleccionada no pertenece a este micro-check." };
    }

    let attemptId = "";
    let deduplicated = false;
    try {
      const created = await prisma.studentMicroCheckAttempt.create({
        data: {
          userId: user.id,
          microCheckId: check.id,
          selectedOptionId,
          isCorrect: graded.isCorrect,
          clientEventId,
        },
        select: { id: true },
      });
      attemptId = created.id;
    } catch (err) {
      if (clientEventId && isUniqueConstraintError(err)) {
        const existing = await prisma.studentMicroCheckAttempt.findUnique({
          where: { clientEventId },
          select: { id: true, isCorrect: true, selectedOptionId: true },
        });
        if (existing) {
          attemptId = existing.id;
          deduplicated = true;
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }

    let telemetryRecorded = false;
    const cohortId =
      check.subtopic.cohortId ??
      check.subtopic.session.cohortId ??
      check.subtopic.subject.cohortId ??
      null;

    if (!deduplicated && !graded.isCorrect && cohortId) {
      try {
        const telemetryRes = await recordAnonymousFrictionEventInternal({
          cohortId,
          subjectId: check.subtopic.subjectId,
          userId: user.id,
          sessionId: check.subtopic.sessionId,
          subtopicId: check.subtopic.id,
          signalType: "MICROCHECK_MISS",
          targetKey: buildSubtopicTargetKey(check.subtopic.id),
          clientEventId: clientEventId ? `mc-miss:${clientEventId}` : null,
        });
        telemetryRecorded = telemetryRes.recorded;

        if (telemetryRecorded) {
          await evaluateRemediationThresholdInternal({
            cohortId,
            subtopicId: check.subtopic.id,
            force: false,
          }).catch(() => {});
        }
      } catch {
        // Fail-soft so grading never breaks if telemetry fails
      }
    }

    return {
      success: true,
      data: {
        attemptId,
        microCheckId: check.id,
        selectedOptionId,
        isCorrect: graded.isCorrect,
        correctOptionId: graded.correctOptionId,
        explanation: graded.explanation,
        deduplicated,
        telemetryRecorded,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudo registrar tu respuesta.",
    };
  }
}

/**
 * Guarda manualmente criterios de rúbrica y bloques de supervivencia (15-30 min, OFFLINE_PAPEL | ONLINE_PC).
 */
export async function upsertTaskRubricAndBlocksAction(input: {
  taskId: string;
  criteria: RubricCriterion[];
  survivalBlocks: SurvivalBlock[];
}): Promise<
  LearningPackActionResponse<{
    taskId: string;
    criteria: RubricCriterion[];
    survivalBlocks: SurvivalBlock[];
    packVersion: number;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const taskId = typeof input?.taskId === "string" ? input.taskId.trim() : "";
    if (!taskId) return { success: false, error: "Actividad no especificada." };

    const task = await prisma.taskAssignment.findUnique({
      where: { id: taskId },
      select: { id: true, subjectId: true },
    });
    if (!task) return { success: false, error: "Actividad no encontrada." };

    const access = await resolveSubjectAccess(task.subjectId, user.id);
    if (!access || !access.canManage) {
      return {
        success: false,
        error: "No tienes permisos para editar la rúbrica de esta actividad.",
      };
    }

    const rubricJson = serializeRubricJson(input.criteria || []);
    const survivalBlocksJson = serializeSurvivalBlocksJson(input.survivalBlocks || []);

    const updated = await prisma.taskAssignment.update({
      where: { id: task.id },
      data: {
        rubricJson,
        survivalBlocksJson,
        packVersion: { increment: 1 },
      },
      select: {
        id: true,
        rubricJson: true,
        survivalBlocksJson: true,
        packVersion: true,
      },
    });

    safeRevalidate(`/subjects/${task.subjectId}`);

    return {
      success: true,
      data: {
        taskId: updated.id,
        criteria: parseRubricJson(updated.rubricJson),
        survivalBlocks: parseSurvivalBlocksJson(updated.survivalBlocksJson),
        packVersion: updated.packVersion,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudo guardar la rúbrica y bloques.",
    };
  }
}

/**
 * Traduce la rúbrica de una entrega a lenguaje cotidiano + bloques de supervivencia (15-30m)
 * con caché persistente en DB (cero llamadas repetidas si ya existe traducción).
 */
export async function translateTaskRubricAction(input: {
  taskId: string;
  officialRubricRaw?: string | null;
  forceRegenerate?: boolean;
}): Promise<
  LearningPackActionResponse<{
    taskId: string;
    cached: boolean;
    usedAI: boolean;
    criteria: RubricCriterion[];
    survivalBlocks: SurvivalBlock[];
    packVersion: number;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const taskId = typeof input?.taskId === "string" ? input.taskId.trim() : "";
    if (!taskId) return { success: false, error: "Actividad no especificada." };

    const task = await prisma.taskAssignment.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        subjectId: true,
        title: true,
        type: true,
        description: true,
        stepsJson: true,
        rubricJson: true,
        survivalBlocksJson: true,
        packVersion: true,
        subject: { select: { name: true } },
      },
    });
    if (!task) return { success: false, error: "Actividad no encontrada." };

    const access = await resolveSubjectAccess(task.subjectId, user.id);
    if (!access || !access.canManage) {
      return {
        success: false,
        error: "No tienes permisos para traducir la rúbrica de esta actividad.",
      };
    }

    const existingCriteria = parseRubricJson(task.rubricJson);
    const existingBlocks = parseSurvivalBlocksJson(task.survivalBlocksJson);
    if (!input.forceRegenerate && existingCriteria.length > 0 && existingBlocks.length > 0) {
      return {
        success: true,
        data: {
          taskId: task.id,
          cached: true,
          usedAI: false,
          criteria: existingCriteria,
          survivalBlocks: existingBlocks,
          packVersion: task.packVersion,
        },
      };
    }

    const generated = await translateTaskRubricAndBlocksAI({
      taskTitle: task.title,
      subjectName: task.subject.name,
      taskType: task.type,
      description: task.description,
      officialRubricRaw: input.officialRubricRaw,
      existingSteps: parseTaskSteps(task.stepsJson),
    });

    const saveRes = await upsertTaskRubricAndBlocksAction({
      taskId: task.id,
      criteria: generated.criteria,
      survivalBlocks: generated.survivalBlocks,
    });

    if (!saveRes.success) {
      return { success: false, error: saveRes.error };
    }

    return {
      success: true,
      data: {
        taskId: task.id,
        cached: false,
        usedAI: generated.usedAI,
        criteria: saveRes.data.criteria,
        survivalBlocks: saveRes.data.survivalBlocks,
        packVersion: saveRes.data.packVersion,
      },
    };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudo traducir la rúbrica.",
    };
  }
}

/**
 * Elimina una audio-cápsula en DB y borra su objeto privado en Supabase Storage (`audio-capsules`).
 */
export async function deleteAudioCapsuleAction(
  capsuleIdOrInput: string | { capsuleId: string }
): Promise<LearningPackActionResponse<{ deletedId: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const capsuleId =
      typeof capsuleIdOrInput === "string"
        ? capsuleIdOrInput.trim()
        : capsuleIdOrInput?.capsuleId?.trim() || "";

    if (!capsuleId) return { success: false, error: "Audio-cápsula no especificada." };

    const capsule = await prisma.sessionAudioCapsule.findUnique({
      where: { id: capsuleId },
      select: {
        id: true,
        sessionId: true,
        subjectId: true,
        storageBucket: true,
        storagePath: true,
      },
    });

    if (!capsule) return { success: false, error: "Audio-cápsula no encontrada." };

    const access = await resolveSubjectAccess(capsule.subjectId, user.id);
    if (!access || !access.canManage) {
      return {
        success: false,
        error: "No tienes permisos para eliminar esta audio-cápsula.",
      };
    }

    await prisma.sessionAudioCapsule.delete({ where: { id: capsule.id } });
    await deleteStorageObjects(capsule.storageBucket || AUDIO_CAPSULES_BUCKET, [
      capsule.storagePath,
    ]);

    safeRevalidate(`/sessions/${capsule.sessionId}`);
    safeRevalidate(`/subjects/${capsule.subjectId}`);

    return { success: true, data: { deletedId: capsule.id } };
  } catch (err) {
    return {
      success: false,
      error: (err as Error).message || "No se pudo eliminar la audio-cápsula.",
    };
  }
}
