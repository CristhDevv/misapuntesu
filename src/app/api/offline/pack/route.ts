import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveSubjectAccess } from "@/server/study-plan-queries";
import { buildOfflinePackKey } from "@/lib/offline/pack-estimator";
import { sha256Hex } from "@/lib/integrity";
import {
  parseMicroCheckOptions,
  parseSubtopicTakeaways,
} from "@/lib/academic/micro-checks";
import {
  parseRubricJson,
  parseSurvivalBlocksJson,
} from "@/lib/academic/survival-blocks";
import {
  parseStudyConcepts,
  parseUnderstoodConceptIds,
} from "@/lib/study-plan";
import { parseCompletedStepIds, parseTaskSteps } from "@/lib/cohort";
import { toSessionAudioCapsuleViewItem } from "@/lib/audio-capsules";

function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((x) => (typeof x === "string" ? x.trim() : ""))
      .filter((x) => x.length > 0);
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const subjectId = req.nextUrl.searchParams.get("subjectId")?.trim() || "";
    const unitLabel = req.nextUrl.searchParams.get("unitLabel")?.trim() || null;

    if (!subjectId) {
      return NextResponse.json(
        { error: "Falta el parámetro subjectId" },
        { status: 400 }
      );
    }

    const access = await resolveSubjectAccess(subjectId, user.id);
    if (!access) {
      return NextResponse.json(
        { error: "Materia no encontrada o sin acceso" },
        { status: 404 }
      );
    }

    const subjectRow = await prisma.subject.findUnique({
      where: { id: subjectId },
      select: {
        id: true,
        name: true,
        emoji: true,
        color: true,
        teacherName: true,
        defaultRoom: true,
        cohortId: true,
        updatedAt: true,
      },
    });

    if (!subjectRow) {
      return NextResponse.json({ error: "Materia no encontrada" }, { status: 404 });
    }

    const topicRows = await prisma.studyTopic.findMany({
      where: {
        subjectId,
        ...(unitLabel ? { unitLabel } : {}),
      },
      orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        subjectId: true,
        unitLabel: true,
        orderIndex: true,
        title: true,
        learningOutcome: true,
        description: true,
        estimatedMinutes: true,
        conceptsJson: true,
        linkedSessionId: true,
        updatedAt: true,
        studentProgress: {
          where: { userId: user.id },
          select: { masteryStatus: true, understoodConceptIdsJson: true },
          take: 1,
        },
        taskLinks: {
          select: { taskId: true },
        },
      },
    });

    const linkedSessionIds = Array.from(
      new Set(
        topicRows
          .map((t) => t.linkedSessionId)
          .filter((id): id is string => Boolean(id))
      )
    );
    const linkedTaskIds = Array.from(
      new Set(topicRows.flatMap((t) => t.taskLinks.map((l) => l.taskId)))
    );

    const sessionRows = await prisma.classSession.findMany({
      where: unitLabel
        ? {
            subjectId,
            OR: [
              ...(linkedSessionIds.length > 0
                ? [{ id: { in: linkedSessionIds } }]
                : []),
              {
                subtopics: {
                  some: {
                    studyTopicId: { in: topicRows.map((t) => t.id) },
                  },
                },
              },
            ],
          }
        : { subjectId },
      orderBy: [{ date: "desc" }],
      take: 30,
      select: {
        id: true,
        subjectId: true,
        title: true,
        date: true,
        durationSeconds: true,
        summaryBulletsJson: true,
        packVersion: true,
        updatedAt: true,
        subtopics: {
          orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            sessionId: true,
            studyTopicId: true,
            orderIndex: true,
            title: true,
            plainSummary: true,
            keyTakeawaysJson: true,
            startSeconds: true,
            endSeconds: true,
            estimatedMinutes: true,
            microChecks: {
              orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
              select: {
                id: true,
                subtopicId: true,
                orderIndex: true,
                prompt: true,
                optionsJson: true,
                correctOptionId: true,
                explanation: true,
              },
            },
          },
        },
        audioCapsules: {
          orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            sessionId: true,
            subtopicId: true,
            subjectId: true,
            cohortId: true,
            externalKey: true,
            title: true,
            summary: true,
            storageBucket: true,
            storagePath: true,
            mimeType: true,
            bitrateKbps: true,
            durationSeconds: true,
            fileSizeBytes: true,
            sha256Hash: true,
            orderIndex: true,
          },
        },
        remediationCapsules: {
          where: { status: "PUBLISHED" },
          orderBy: [{ generatedAt: "desc" }],
          select: {
            id: true,
            subtopicId: true,
            studyTopicId: true,
            title: true,
            explanationMarkdown: true,
            workedAnalogy: true,
            quickCheckJson: true,
            triggerFrictionPct: true,
            updatedAt: true,
          },
        },
      },
    });

    // NUNCA incluir borradores de compañeros (StudentTaskDraft) en el paquete offline
    const taskRows = await prisma.taskAssignment.findMany({
      where: unitLabel
        ? {
            subjectId,
            ...(linkedTaskIds.length > 0
              ? {
                  OR: [{ id: { in: linkedTaskIds } }, { isCompleted: false }],
                }
              : {}),
          }
        : { subjectId },
      orderBy: [{ dueDate: "asc" }],
      take: 40,
      select: {
        id: true,
        subjectId: true,
        cohortId: true,
        title: true,
        type: true,
        dueDate: true,
        dueTime: true,
        dueAtUtc: true,
        description: true,
        estimatedMinutes: true,
        isCompleted: true,
        stepsJson: true,
        rubricJson: true,
        survivalBlocksJson: true,
        packVersion: true,
        updatedAt: true,
        studentProgress: {
          where: { userId: user.id },
          select: { completedStepsJson: true, isCompleted: true },
          take: 1,
        },
        groupSynthesis: {
          select: {
            sourceDraftCount: true,
            commonApproachesJson: true,
            commonMistakesJson: true,
            synthesisMarkdown: true,
            analogousExampleMarkdown: true,
            updatedAt: true,
          },
        },
      },
    });

    const subject = {
      id: subjectRow.id,
      name: subjectRow.name,
      emoji: subjectRow.emoji,
      color: subjectRow.color,
      teacherName: subjectRow.teacherName,
      defaultRoom: subjectRow.defaultRoom,
      cohortId: subjectRow.cohortId,
    };

    const topics = topicRows.map((t) => ({
      id: t.id,
      subjectId: t.subjectId,
      unitLabel: t.unitLabel,
      orderIndex: t.orderIndex,
      title: t.title,
      learningOutcome: t.learningOutcome,
      description: t.description,
      estimatedMinutes: t.estimatedMinutes,
      concepts: parseStudyConcepts(t.conceptsJson),
      understoodConceptIds: parseUnderstoodConceptIds(
        t.studentProgress[0]?.understoodConceptIdsJson
      ),
      masteryStatus: t.studentProgress[0]?.masteryStatus ?? "NOT_STARTED",
    }));

    const sessions = sessionRows.map((s) => ({
      id: s.id,
      subjectId: s.subjectId,
      title: s.title,
      date: s.date.toISOString(),
      durationSeconds: s.durationSeconds,
      summaryBullets: parseJsonStringArray(s.summaryBulletsJson),
      subtopics: s.subtopics.map((sub) => ({
        id: sub.id,
        sessionId: sub.sessionId,
        studyTopicId: sub.studyTopicId,
        orderIndex: sub.orderIndex,
        title: sub.title,
        plainSummary: sub.plainSummary,
        keyTakeaways: parseSubtopicTakeaways(sub.keyTakeawaysJson),
        startSeconds: sub.startSeconds,
        endSeconds: sub.endSeconds,
        estimatedMinutes: sub.estimatedMinutes,
        microChecks: sub.microChecks.map((mc) => ({
          id: mc.id,
          subtopicId: mc.subtopicId,
          orderIndex: mc.orderIndex,
          prompt: mc.prompt,
          options: parseMicroCheckOptions(mc.optionsJson),
          correctOptionId: mc.correctOptionId,
          explanation: mc.explanation,
        })),
      })),
      audioCapsules: s.audioCapsules.map((ac) => toSessionAudioCapsuleViewItem(ac)),
      remediationCapsules: s.remediationCapsules.map((rc) => ({
        id: rc.id,
        subtopicId: rc.subtopicId,
        studyTopicId: rc.studyTopicId,
        title: rc.title,
        explanationMarkdown: rc.explanationMarkdown,
        workedAnalogy: rc.workedAnalogy,
        quickCheckJson: rc.quickCheckJson,
        triggerFrictionPct: rc.triggerFrictionPct,
      })),
    }));

    const tasks = taskRows.map((task) => {
      const progress = task.studentProgress[0];
      const completed = task.cohortId
        ? Boolean(progress?.isCompleted)
        : progress
          ? progress.isCompleted
          : task.isCompleted;

      return {
        id: task.id,
        subjectId: task.subjectId,
        title: task.title,
        type: task.type,
        dueDate: task.dueDate.toISOString(),
        dueTime: task.dueTime,
        dueAtUtc: task.dueAtUtc ? task.dueAtUtc.toISOString() : null,
        description: task.description,
        estimatedMinutes: task.estimatedMinutes,
        isCompleted: completed,
        steps: parseTaskSteps(task.stepsJson),
        completedStepIds: parseCompletedStepIds(progress?.completedStepsJson),
        rubric: parseRubricJson(task.rubricJson),
        survivalBlocks: parseSurvivalBlocksJson(task.survivalBlocksJson),
        groupSynthesis: task.groupSynthesis
          ? {
              sourceDraftCount: task.groupSynthesis.sourceDraftCount,
              commonApproaches: parseJsonStringArray(
                task.groupSynthesis.commonApproachesJson
              ),
              commonMistakes: parseJsonStringArray(
                task.groupSynthesis.commonMistakesJson
              ),
              synthesisMarkdown: task.groupSynthesis.synthesisMarkdown,
              analogousExampleMarkdown:
                task.groupSynthesis.analogousExampleMarkdown,
            }
          : null,
      };
    });

    const packKey = buildOfflinePackKey(subjectId, unitLabel);
    const textPayload = { subject, topics, sessions, tasks };
    const estimatedTextBytes = Buffer.byteLength(JSON.stringify(textPayload), "utf8");

    const uniqueAudioBytes = new Map<string, number>();
    for (const session of sessions) {
      for (const audio of session.audioCapsules) {
        uniqueAudioBytes.set(audio.id, Math.max(0, audio.fileSizeBytes || 0));
      }
    }
    const estimatedAudioBytes = Array.from(uniqueAudioBytes.values()).reduce(
      (sum, size) => sum + size,
      0
    );
    const totalEstimatedBytes = estimatedTextBytes + estimatedAudioBytes;

    const versionInputs = [
      subjectRow.updatedAt.toISOString(),
      ...topicRows.map((t) => `${t.id}:${t.updatedAt.toISOString()}`),
      ...sessionRows.map(
        (s) => `${s.id}:${s.packVersion}:${s.updatedAt.toISOString()}`
      ),
      ...taskRows.map(
        (t) => `${t.id}:${t.packVersion}:${t.updatedAt.toISOString()}`
      ),
    ];
    const packVersionHash = sha256Hex(versionInputs.join("|")).slice(0, 16);

    return NextResponse.json({
      packKey,
      packVersionHash,
      estimatedTextBytes,
      estimatedAudioBytes,
      totalEstimatedBytes,
      subject,
      topics,
      sessions,
      tasks,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "Error al generar el paquete sin conexión." },
      { status: 500 }
    );
  }
}
