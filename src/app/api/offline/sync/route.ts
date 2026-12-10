import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveSubjectAccess } from "@/server/study-plan-queries";
import { computeAnonVoterHash } from "@/lib/cohort-security";
import { parseCompletedStepIds, toggleStepInList } from "@/lib/cohort";
import {
  gradeMicroCheckAttempt,
  parseMicroCheckOptions,
} from "@/lib/academic/micro-checks";
import {
  buildSubtopicTargetKey,
  isValidFrictionSignalType,
} from "@/lib/telemetry";
import {
  deriveTopicMasteryFromConcepts,
  normalizeTopicMastery,
  parseStudyConcepts,
  parseUnderstoodConceptIds,
  toggleUnderstoodConceptId,
} from "@/lib/study-plan";

const offlineMutationSchema = z.object({
  clientMutationId: z.string().trim().min(1).max(160),
  type: z.enum([
    "TASK_STEP_TOGGLE",
    "MICROCHECK_ATTEMPT",
    "FRICTION_LOST",
    "DRAFT_AUTOSAVE",
    "CONCEPT_TOGGLE",
  ]),
  payload: z.record(z.string(), z.unknown()),
});

const syncRequestSchema = z.object({
  mutations: z.array(offlineMutationSchema).max(100),
});

function isPrismaUniqueError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: string }).code === "P2002"
  );
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = syncRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Formato inválido de mutaciones offline." },
        { status: 400 }
      );
    }

    let applied = 0;
    let deduplicated = 0;
    const errors: Array<{ clientMutationId: string; error: string }> = [];

    for (const mutation of parsed.data.mutations) {
      const { clientMutationId, type, payload } = mutation;

      try {
        if (type === "TASK_STEP_TOGGLE") {
          const taskId = typeof payload.taskId === "string" ? payload.taskId.trim() : "";
          const stepId = typeof payload.stepId === "string" ? payload.stepId.trim() : "";
          if (!taskId || !stepId) {
            errors.push({ clientMutationId, error: "Falta taskId o stepId." });
            continue;
          }

          const task = await prisma.taskAssignment.findUnique({
            where: { id: taskId },
            select: { id: true, subjectId: true },
          });
          if (!task) {
            errors.push({ clientMutationId, error: "Actividad no encontrada." });
            continue;
          }
          const access = await resolveSubjectAccess(task.subjectId, user.id);
          if (!access) {
            errors.push({ clientMutationId, error: "Sin acceso a la actividad." });
            continue;
          }

          const existing = await prisma.studentTaskProgress.findUnique({
            where: { userId_taskId: { userId: user.id, taskId } },
            select: { completedStepsJson: true },
          });
          const currentIds = parseCompletedStepIds(existing?.completedStepsJson);
          let nextIds: string[];

          if (typeof payload.completed === "boolean") {
            const set = new Set(currentIds);
            if (payload.completed) {
              set.add(stepId);
            } else {
              set.delete(stepId);
            }
            nextIds = Array.from(set);
          } else {
            nextIds = toggleStepInList(currentIds, stepId);
          }

          await prisma.studentTaskProgress.upsert({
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

          applied += 1;
          continue;
        }

        if (type === "MICROCHECK_ATTEMPT") {
          const microCheckId =
            typeof payload.microCheckId === "string" ? payload.microCheckId.trim() : "";
          const selectedOptionId =
            typeof payload.selectedOptionId === "string"
              ? payload.selectedOptionId.trim()
              : "";
          if (!microCheckId || !selectedOptionId) {
            errors.push({
              clientMutationId,
              error: "Falta microCheckId o selectedOptionId.",
            });
            continue;
          }

          const existingAttempt = await prisma.studentMicroCheckAttempt.findUnique({
            where: { clientEventId: clientMutationId },
            select: { id: true },
          });
          if (existingAttempt) {
            deduplicated += 1;
            continue;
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
                },
              },
            },
          });
          if (!check) {
            errors.push({ clientMutationId, error: "Micro-check no encontrado." });
            continue;
          }

          const access = await resolveSubjectAccess(check.subtopic.subjectId, user.id);
          if (!access) {
            errors.push({ clientMutationId, error: "Sin acceso al micro-check." });
            continue;
          }

          const options = parseMicroCheckOptions(check.optionsJson);
          const graded = gradeMicroCheckAttempt(
            {
              options,
              correctOptionId: check.correctOptionId,
              explanation: check.explanation,
            },
            selectedOptionId
          );

          if (!graded.isValidOption) {
            errors.push({ clientMutationId, error: "Opción seleccionada inválida." });
            continue;
          }

          try {
            await prisma.studentMicroCheckAttempt.create({
              data: {
                userId: user.id,
                microCheckId: check.id,
                selectedOptionId,
                isCorrect: graded.isCorrect,
                clientEventId: clientMutationId,
              },
            });
          } catch (err) {
            if (isPrismaUniqueError(err)) {
              deduplicated += 1;
              continue;
            }
            throw err;
          }

          // Emitir señal anónima MICROCHECK_MISS si falló y pertenece a una cohorte
          const effectiveCohortId =
            check.subtopic.cohortId || access.subject.cohortId || null;
          if (!graded.isCorrect && effectiveCohortId) {
            const targetKey = buildSubtopicTargetKey(check.subtopic.id);
            const anonVoterHash = computeAnonVoterHash({
              cohortId: effectiveCohortId,
              targetKey,
              userId: user.id,
            });
            try {
              await prisma.frictionTelemetryEvent.create({
                data: {
                  cohortId: effectiveCohortId,
                  subjectId: check.subtopic.subjectId,
                  sessionId: check.subtopic.sessionId,
                  subtopicId: check.subtopic.id,
                  signalType: "MICROCHECK_MISS",
                  targetKey,
                  anonVoterHash,
                  clientEventId: `${clientMutationId}:miss`,
                },
              });
            } catch (err) {
              if (!isPrismaUniqueError(err)) {
                throw err;
              }
            }
          }

          applied += 1;
          continue;
        }

        if (type === "FRICTION_LOST") {
          const subjectId =
            typeof payload.subjectId === "string" ? payload.subjectId.trim() : "";
          const targetKey =
            typeof payload.targetKey === "string" ? payload.targetKey.trim() : "";
          if (!subjectId || !targetKey) {
            errors.push({ clientMutationId, error: "Falta subjectId o targetKey." });
            continue;
          }

          const access = await resolveSubjectAccess(subjectId, user.id);
          if (!access) {
            errors.push({ clientMutationId, error: "Sin acceso a la materia." });
            continue;
          }

          const cohortId =
            (typeof payload.cohortId === "string" && payload.cohortId.trim()) ||
            access.subject.cohortId;
          if (!cohortId) {
            // Materia personal sin cohorte: no aplica mapa de calor grupal
            deduplicated += 1;
            continue;
          }

          const existingEvent = await prisma.frictionTelemetryEvent.findUnique({
            where: { clientEventId: clientMutationId },
            select: { id: true },
          });
          if (existingEvent) {
            deduplicated += 1;
            continue;
          }

          const signalType = isValidFrictionSignalType(payload.signalType)
            ? payload.signalType
            : "LOST_HERE";

          const anonVoterHash = computeAnonVoterHash({
            cohortId,
            targetKey,
            userId: user.id,
          });

          try {
            await prisma.frictionTelemetryEvent.create({
              data: {
                cohortId,
                subjectId,
                sessionId:
                  typeof payload.sessionId === "string" && payload.sessionId.trim()
                    ? payload.sessionId.trim()
                    : null,
                subtopicId:
                  typeof payload.subtopicId === "string" && payload.subtopicId.trim()
                    ? payload.subtopicId.trim()
                    : null,
                taskId:
                  typeof payload.taskId === "string" && payload.taskId.trim()
                    ? payload.taskId.trim()
                    : null,
                rubricCriterionId:
                  typeof payload.rubricCriterionId === "string" &&
                  payload.rubricCriterionId.trim()
                    ? payload.rubricCriterionId.trim()
                    : null,
                signalType,
                targetKey,
                anonVoterHash,
                clientEventId: clientMutationId,
              },
            });
            applied += 1;
          } catch (err) {
            if (isPrismaUniqueError(err)) {
              deduplicated += 1;
            } else {
              throw err;
            }
          }
          continue;
        }

        if (type === "DRAFT_AUTOSAVE") {
          const taskId = typeof payload.taskId === "string" ? payload.taskId.trim() : "";
          if (!taskId) {
            errors.push({ clientMutationId, error: "Falta taskId para el borrador." });
            continue;
          }

          const task = await prisma.taskAssignment.findUnique({
            where: { id: taskId },
            select: { id: true, subjectId: true, cohortId: true },
          });
          if (!task) {
            errors.push({ clientMutationId, error: "Actividad no encontrada." });
            continue;
          }

          const access = await resolveSubjectAccess(task.subjectId, user.id);
          if (!access) {
            errors.push({ clientMutationId, error: "Sin acceso a esta entrega." });
            continue;
          }

          const contentText =
            typeof payload.contentText === "string"
              ? payload.contentText
              : typeof payload.content === "string"
                ? payload.content
                : "";
          const approachSummary =
            typeof payload.approachSummary === "string" ? payload.approachSummary : "";
          const status = payload.status === "SUBMITTED" ? "SUBMITTED" : "DRAFT";
          const galleryOptIn = Boolean(payload.galleryOptIn);
          const galleryAttribution =
            payload.galleryAttribution === "FIRST_NAME" ? "FIRST_NAME" : "ANONYMOUS";

          // Estricto aislamiento: solo el dueño (user.id) puede escribir su propio borrador
          await prisma.studentTaskDraft.upsert({
            where: { taskId_userId: { taskId, userId: user.id } },
            create: {
              taskId,
              userId: user.id,
              cohortId: task.cohortId,
              contentText,
              approachSummary,
              status,
              galleryOptIn,
              galleryAttribution,
              submittedAt: status === "SUBMITTED" ? new Date() : null,
            },
            update: {
              contentText,
              approachSummary,
              status,
              galleryOptIn,
              galleryAttribution,
              submittedAt: status === "SUBMITTED" ? new Date() : undefined,
            },
          });

          applied += 1;
          continue;
        }

        if (type === "CONCEPT_TOGGLE") {
          const topicId = typeof payload.topicId === "string" ? payload.topicId.trim() : "";
          const conceptId = typeof payload.conceptId === "string" ? payload.conceptId.trim() : "";
          if (!topicId || !conceptId) {
            errors.push({ clientMutationId, error: "Falta topicId o conceptId." });
            continue;
          }

          const topic = await prisma.studyTopic.findUnique({
            where: { id: topicId },
            select: { id: true, subjectId: true, conceptsJson: true },
          });
          if (!topic) {
            errors.push({ clientMutationId, error: "Tema no encontrado." });
            continue;
          }
          const access = await resolveSubjectAccess(topic.subjectId, user.id);
          if (!access) {
            errors.push({ clientMutationId, error: "Sin acceso al tema." });
            continue;
          }

          const existing = await prisma.studentTopicProgress.findUnique({
            where: { userId_topicId: { userId: user.id, topicId } },
            select: { masteryStatus: true, understoodConceptIdsJson: true },
          });
          const currentIds = parseUnderstoodConceptIds(existing?.understoodConceptIdsJson);
          const nextIds = toggleUnderstoodConceptId(
            currentIds,
            conceptId,
            typeof payload.understood === "boolean" ? payload.understood : undefined
          );
          const nextMastery = deriveTopicMasteryFromConcepts(
            parseStudyConcepts(topic.conceptsJson),
            nextIds,
            normalizeTopicMastery(existing?.masteryStatus)
          );

          await prisma.studentTopicProgress.upsert({
            where: { userId_topicId: { userId: user.id, topicId } },
            create: {
              userId: user.id,
              topicId,
              understoodConceptIdsJson: JSON.stringify(nextIds),
              masteryStatus: nextMastery,
            },
            update: {
              understoodConceptIdsJson: JSON.stringify(nextIds),
              masteryStatus: nextMastery,
            },
          });

          applied += 1;
          continue;
        }
      } catch (itemErr) {
        errors.push({
          clientMutationId,
          error: (itemErr as Error).message || "Error procesando mutación offline.",
        });
      }
    }

    return NextResponse.json({
      applied,
      deduplicated,
      errors,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "Error sincronizando cambios offline." },
      { status: 500 }
    );
  }
}
