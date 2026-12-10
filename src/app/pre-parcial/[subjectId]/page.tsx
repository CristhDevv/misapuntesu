import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toSessionVideoClipViewItem } from "@/lib/session-clips";
import { parseStudyConcepts } from "@/lib/study-plan";
import { isNonStudyableAnecdote } from "@/lib/daily-dose";
import { isExamTaskType } from "@/lib/sessions";
import { PreExamView, type WeakConceptItem } from "@/components/exam/PreExamView";

export default async function PreExamPage({
  params,
}: {
  params: Promise<{ subjectId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { subjectId } = await params;

  const memberships = await prisma.cohortMember.findMany({
    where: { userId: user.id },
    select: { cohortId: true },
  });
  const cohortIds = memberships.map((m) => m.cohortId);

  const subject = await prisma.subject.findFirst({
    where: {
      id: subjectId,
      OR: [
        { userId: user.id },
        ...(cohortIds.length > 0 ? [{ cohortId: { in: cohortIds } }] : []),
      ],
    },
    select: {
      id: true,
      name: true,
      emoji: true,
      color: true,
      cohortId: true,
    },
  });

  if (!subject) {
    notFound();
  }

  const [clipsRows, errorLogsRows, studyTopicsRows, memoryStatesRows, tasksRows] =
    await Promise.all([
      prisma.sessionVideoClip.findMany({
        where: { subjectId: subject.id },
        orderBy: [{ orderIndex: "asc" }, { startSeconds: "asc" }],
        include: {
          session: { select: { title: true } },
        },
      }),
      prisma.errorLog.findMany({
        where: {
          subjectId: subject.id,
          ...(subject.cohortId ? { userId: user.id } : {}),
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          conceptLabel: true,
          whatIAnswered: true,
          correctAnswer: true,
          whyWrong: true,
          createdAt: true,
        },
      }),
      prisma.studyTopic.findMany({
        where: { subjectId: subject.id },
        orderBy: { orderIndex: "asc" },
        select: {
          id: true,
          title: true,
          description: true,
          conceptsJson: true,
        },
      }),
      prisma.conceptMemoryState.findMany({
        where: {
          userId: user.id,
          subjectId: subject.id,
        },
        select: {
          topicId: true,
          conceptId: true,
          title: true,
          plainExplanation: true,
          everydayExample: true,
          quickQuizJson: true,
          masteryStage: true,
          repetitions: true,
        },
      }),
      prisma.taskAssignment.findMany({
        where: {
          subjectId: subject.id,
          isCompleted: false,
        },
        orderBy: { dueDate: "asc" },
        select: {
          id: true,
          title: true,
          type: true,
          dueDate: true,
        },
      }),
    ]);

  const clips = clipsRows.map(toSessionVideoClipViewItem);

  const errorLogs = errorLogsRows.map((row) => ({
    id: row.id,
    conceptLabel: row.conceptLabel,
    whatIAnswered: row.whatIAnswered,
    correctAnswer: row.correctAnswer,
    whyWrong: row.whyWrong,
    createdAtIso: row.createdAt.toISOString(),
  }));

  const memoryByKey = new Map(
    memoryStatesRows.map((m) => [`${m.topicId}::${m.conceptId}`, m])
  );

  const weakConcepts: WeakConceptItem[] = [];
  const seenKeys = new Set<string>();

  for (const topic of studyTopicsRows) {
    if (isNonStudyableAnecdote(topic.title, topic.description)) {
      continue;
    }

    const concepts = parseStudyConcepts(topic.conceptsJson);
    for (const concept of concepts) {
      if (isNonStudyableAnecdote(concept.title, concept.plainExplanation)) {
        continue;
      }

      const key = `${topic.id}::${concept.id}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const mem = memoryByKey.get(key);
      const stage = mem?.masteryStage ?? 0;
      const reps = mem?.repetitions ?? 0;

      // LOCKED: not yet in memory state or 0 reps at stage 0; BRONZE: stage <= 1
      if (!mem || (stage === 0 && reps === 0)) {
        weakConcepts.push({
          id: key,
          topicId: topic.id,
          topicTitle: topic.title,
          conceptId: concept.id,
          title: concept.title,
          plainExplanation: concept.plainExplanation,
          everydayExample: concept.everydayExample || "",
          quickQuizJson: concept.quickQuiz ? JSON.stringify(concept.quickQuiz) : null,
          tier: "LOCKED",
          masteryStage: stage,
        });
      } else if (stage <= 1) {
        weakConcepts.push({
          id: key,
          topicId: topic.id,
          topicTitle: topic.title,
          conceptId: concept.id,
          title: concept.title,
          plainExplanation: concept.plainExplanation,
          everydayExample: concept.everydayExample || "",
          quickQuizJson: mem.quickQuizJson !== "null" ? mem.quickQuizJson : concept.quickQuiz ? JSON.stringify(concept.quickQuiz) : null,
          tier: "BRONZE",
          masteryStage: stage,
        });
      }
    }
  }

  // Also include any weak ConceptMemoryState rows not tied to a parsed StudyTopic concept
  for (const mem of memoryStatesRows) {
    const key = `${mem.topicId}::${mem.conceptId}`;
    if (seenKeys.has(key)) continue;
    if (isNonStudyableAnecdote(mem.title, mem.plainExplanation)) continue;
    if (mem.masteryStage <= 1) {
      seenKeys.add(key);
      weakConcepts.push({
        id: key,
        topicId: mem.topicId,
        topicTitle: "Repaso dirigido",
        conceptId: mem.conceptId,
        title: mem.title,
        plainExplanation: mem.plainExplanation,
        everydayExample: mem.everydayExample,
        quickQuizJson: mem.quickQuizJson,
        tier: mem.repetitions === 0 && mem.masteryStage === 0 ? "LOCKED" : "BRONZE",
        masteryStage: mem.masteryStage,
      });
    }
  }

  const nextExamTask = tasksRows.find((t) => isExamTaskType(t.type)) ?? null;
  let upcomingExam: {
    id: string;
    title: string;
    daysRemaining: number;
    dueDateIso: string;
  } | null = null;

  if (nextExamTask) {
    const now = new Date();
    const diffMs = nextExamTask.dueDate.getTime() - now.getTime();
    const daysRemaining = Math.max(0, Math.ceil(diffMs / 86_400_000));
    upcomingExam = {
      id: nextExamTask.id,
      title: nextExamTask.title,
      daysRemaining,
      dueDateIso: nextExamTask.dueDate.toISOString(),
    };
  }

  return (
    <PreExamView
      subject={{
        id: subject.id,
        name: subject.name,
        emoji: subject.emoji,
        color: subject.color,
      }}
      upcomingExam={upcomingExam}
      clips={clips}
      errorLogs={errorLogs}
      weakConcepts={weakConcepts}
    />
  );
}
