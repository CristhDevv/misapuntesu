import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { toSessionVideoClipViewItem } from "@/lib/session-clips";
import {
  computeGoalProgressPercent,
  computeTaskReadiness,
  LearningGoalMetricType,
  LearningGoalViewItem,
  LinkedStudyTopicSummary,
  mergeTopicAndTaskConcepts,
  normalizeGoalMetricType,
  normalizeGoalStatus,
  normalizeTopicMastery,
  parseGoalCriteria,
  parseStudyConcepts,
  parseTopicResources,
  parseUnderstoodConceptIds,
  StudyTopicViewItem,
  TopicMasteryStatus,
} from "@/lib/study-plan";

async function resolveUserId(explicitUserId?: string): Promise<string | null> {
  if (explicitUserId) return explicitUserId;
  const user = await getCurrentUser();
  return user?.id ?? null;
}

export async function getUserCohortMemberships(userId: string) {
  return prisma.cohortMember.findMany({
    where: { userId },
    select: { cohortId: true, role: true },
  });
}

export async function resolveSubjectAccess(subjectId: string, userId: string) {
  const subject = await prisma.subject.findUnique({
    where: { id: subjectId },
    select: { id: true, userId: true, cohortId: true, name: true, emoji: true, color: true },
  });
  if (!subject) return null;

  if (subject.userId === userId) {
    return { subject, canView: true, canManage: true };
  }

  if (subject.cohortId) {
    const member = await prisma.cohortMember.findUnique({
      where: {
        cohortId_userId: { cohortId: subject.cohortId, userId },
      },
      select: { role: true },
    });
    if (member) {
      return {
        subject,
        canView: true,
        canManage: member.role === "MONITOR" || member.role === "CO_MONITOR",
      };
    }
  }

  return null;
}

export async function getStudyTopicsForSubject(
  subjectId: string,
  explicitUserId?: string
): Promise<{
  topics: StudyTopicViewItem[];
  canManage: boolean;
  stats: {
    total: number;
    mastered: number;
    inProgress: number;
    notStarted: number;
    percent: number;
  };
}> {
  const userId = await resolveUserId(explicitUserId);
  if (!userId) {
    return {
      topics: [],
      canManage: false,
      stats: { total: 0, mastered: 0, inProgress: 0, notStarted: 0, percent: 0 },
    };
  }

  const access = await resolveSubjectAccess(subjectId, userId);
  if (!access) {
    return {
      topics: [],
      canManage: false,
      stats: { total: 0, mastered: 0, inProgress: 0, notStarted: 0, percent: 0 },
    };
  }

  const rows = await prisma.studyTopic.findMany({
    where: { subjectId },
    orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
    include: {
      linkedNote: { select: { id: true, title: true } },
      linkedSession: { select: { id: true, title: true } },
      studentProgress: {
        where: { userId },
        select: { masteryStatus: true, understoodConceptIdsJson: true },
      },
      videoClips: {
        orderBy: [{ orderIndex: "asc" }, { startSeconds: "asc" }],
        include: {
          session: { select: { title: true } },
        },
      },
      taskLinks: {
        orderBy: { orderIndex: "asc" },
        include: {
          task: {
            select: {
              id: true,
              title: true,
              type: true,
              dueDate: true,
              dueTime: true,
              cohortId: true,
              isCompleted: true,
              studentProgress: {
                where: { userId },
                select: { isCompleted: true },
              },
            },
          },
        },
      },
    },
  });

  const topics: StudyTopicViewItem[] = rows.map((row) => {
    const masteryStatus = normalizeTopicMastery(row.studentProgress[0]?.masteryStatus);
    const concepts = parseStudyConcepts(row.conceptsJson);
    const understoodConceptIds = parseUnderstoodConceptIds(
      row.studentProgress[0]?.understoodConceptIdsJson
    );
    return {
      id: row.id,
      subjectId: row.subjectId,
      cohortId: row.cohortId,
      externalKey: row.externalKey,
      parentExternalKey: row.parentExternalKey ?? null,
      unitLabel: row.unitLabel,
      orderIndex: row.orderIndex,
      title: row.title,
      learningOutcome: row.learningOutcome,
      description: row.description,
      estimatedMinutes: row.estimatedMinutes,
      resources: parseTopicResources(row.resourcesJson),
      linkedNoteId: row.linkedNoteId,
      linkedNoteTitle: row.linkedNote?.title ?? null,
      linkedSessionId: row.linkedSessionId,
      linkedSessionTitle: row.linkedSession?.title ?? null,
      masteryStatus,
      concepts,
      understoodConceptIds,
      videoClips: row.videoClips.map((c) => toSessionVideoClipViewItem(c)),
      linkedTasks: row.taskLinks.map((tl) => {
        const taskDone = tl.task.cohortId
          ? Boolean(tl.task.studentProgress[0]?.isCompleted)
          : tl.task.isCompleted;
        return {
          taskId: tl.task.id,
          title: tl.task.title,
          type: tl.task.type,
          dueDate: tl.task.dueDate,
          dueTime: tl.task.dueTime,
          reason: tl.reason,
          isCompleted: taskDone,
        };
      }),
    };
  });

  const total = topics.length;
  const mastered = topics.filter((t) => t.masteryStatus === "MASTERED").length;
  const inProgress = topics.filter((t) => t.masteryStatus === "IN_PROGRESS").length;
  const notStarted = total - mastered - inProgress;
  const percent = total === 0 ? 0 : Math.round((mastered / total) * 100);

  return {
    topics,
    canManage: access.canManage,
    stats: { total, mastered, inProgress, notStarted, percent },
  };
}

export async function getLinkedTopicsForTasks(
  taskIds: string[],
  explicitUserId?: string
): Promise<Record<string, LinkedStudyTopicSummary[]>> {
  if (taskIds.length === 0) return {};
  const userId = await resolveUserId(explicitUserId);
  if (!userId) return {};

  const links = await prisma.taskStudyTopic.findMany({
    where: { taskId: { in: taskIds } },
    orderBy: { orderIndex: "asc" },
    include: {
      topic: {
        include: {
          studentProgress: {
            where: { userId },
            select: { masteryStatus: true, understoodConceptIdsJson: true },
          },
          videoClips: {
            orderBy: [{ orderIndex: "asc" }, { startSeconds: "asc" }],
            include: {
              session: { select: { title: true } },
            },
          },
        },
      },
    },
  });

  const result: Record<string, LinkedStudyTopicSummary[]> = {};
  for (const link of links) {
    const list = result[link.taskId] ?? [];
    const topicConcepts = parseStudyConcepts(link.topic.conceptsJson);
    const taskSpecificConcepts = parseStudyConcepts(link.requiredConceptsJson);
    const mergedConcepts = mergeTopicAndTaskConcepts(topicConcepts, taskSpecificConcepts);
    const understoodConceptIds = parseUnderstoodConceptIds(
      link.topic.studentProgress[0]?.understoodConceptIdsJson
    );
    list.push({
      topicId: link.topic.id,
      title: link.topic.title,
      unitLabel: link.topic.unitLabel,
      learningOutcome: link.topic.learningOutcome,
      reason: link.reason,
      masteryStatus: normalizeTopicMastery(link.topic.studentProgress[0]?.masteryStatus),
      estimatedMinutes: link.topic.estimatedMinutes,
      subjectId: link.topic.subjectId,
      videoClips: link.topic.videoClips.map((c) => toSessionVideoClipViewItem(c)),
      concepts: mergedConcepts,
      understoodConceptIds,
    });
    result[link.taskId] = list;
  }
  return result;
}

async function computeAutomaticMetricValue(
  userId: string,
  metricType: LearningGoalMetricType,
  subjectId: string | null
): Promise<number | null> {
  if (metricType === "MANUAL") return null;

  if (metricType === "TOPICS_MASTERED") {
    return prisma.studentTopicProgress.count({
      where: {
        userId,
        masteryStatus: "MASTERED",
        ...(subjectId ? { topic: { subjectId } } : {}),
      },
    });
  }

  if (metricType === "TASKS_COMPLETED") {
    const [ownCount, cohortProgressCount] = await Promise.all([
      prisma.taskAssignment.count({
        where: {
          cohortId: null,
          isCompleted: true,
          subject: { userId },
          ...(subjectId ? { subjectId } : {}),
        },
      }),
      prisma.studentTaskProgress.count({
        where: {
          userId,
          isCompleted: true,
          task: {
            cohortId: { not: null },
            ...(subjectId ? { subjectId } : {}),
          },
        },
      }),
    ]);
    return ownCount + cohortProgressCount;
  }

  if (metricType === "FLASHCARDS_MASTERED") {
    return prisma.flashcardItem.count({
      where: {
        userId,
        mastered: true,
        ...(subjectId ? { subjectId } : {}),
      },
    });
  }

  if (metricType === "RECALL_GREEN") {
    return prisma.notePage.count({
      where: {
        masteryLevel: "GREEN_READY",
        ...(subjectId ? { subjectId } : {}),
        OR: [{ userId }, { userId: null, subject: { userId } }],
      },
    });
  }

  return null;
}

export async function getLearningGoalsForUser(
  explicitUserId?: string,
  subjectId?: string
): Promise<{
  suggested: LearningGoalViewItem[];
  active: LearningGoalViewItem[];
  completed: LearningGoalViewItem[];
}> {
  const userId = await resolveUserId(explicitUserId);
  if (!userId) return { suggested: [], active: [], completed: [] };

  const goals = await prisma.learningGoal.findMany({
    where: {
      userId,
      status: { not: "DISMISSED" },
      ...(subjectId ? { subjectId } : {}),
    },
    include: {
      subject: { select: { id: true, name: true, emoji: true, color: true } },
    },
    orderBy: [{ status: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }],
  });

  const enriched: LearningGoalViewItem[] = await Promise.all(
    goals.map(async (g) => {
      const metricType = normalizeGoalMetricType(g.metricType);
      const criteria = parseGoalCriteria(g.criteriaJson);
      const autoValue = await computeAutomaticMetricValue(userId, metricType, g.subjectId);

      let currentValue = g.currentValue;
      let targetValue = Math.max(1, g.targetValue);

      if (autoValue !== null) {
        currentValue = autoValue;
      } else if (criteria.length > 0) {
        currentValue = criteria.filter((c) => c.done).length;
        targetValue = Math.max(targetValue, criteria.length);
      }

      const status = normalizeGoalStatus(g.status);
      const progressPercent = computeGoalProgressPercent(currentValue, targetValue);

      return {
        id: g.id,
        subjectId: g.subjectId,
        subjectName: g.subject?.name ?? null,
        subjectEmoji: g.subject?.emoji ?? null,
        subjectColor: g.subject?.color ?? null,
        externalKey: g.externalKey,
        title: g.title,
        description: g.description,
        source: g.source === "AGENT" ? "AGENT" : "MANUAL",
        status,
        metricType,
        targetValue,
        currentValue,
        progressPercent,
        unit: g.unit || "criterios",
        criteria,
        dueDate: g.dueDate,
      };
    })
  );

  return {
    suggested: enriched.filter((g) => g.status === "SUGGESTED"),
    active: enriched.filter((g) => g.status === "ACTIVE"),
    completed: enriched.filter((g) => g.status === "COMPLETED"),
  };
}

export async function getStudyReadinessOverview(
  explicitUserId?: string,
  subjectId?: string
) {
  const userId = await resolveUserId(explicitUserId);
  if (!userId) return null;

  const memberships = await getUserCohortMemberships(userId);
  const cohortIds = memberships.map((m) => m.cohortId);

  const subjects = await prisma.subject.findMany({
    where: {
      ...(subjectId ? { id: subjectId } : {}),
      OR: [
        { userId },
        ...(cohortIds.length > 0 ? [{ cohortId: { in: cohortIds } }] : []),
      ],
    },
    include: {
      studyTopics: {
        orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
        include: {
          studentProgress: {
            where: { userId },
            select: { masteryStatus: true, understoodConceptIdsJson: true },
          },
        },
      },
      tasks: {
        orderBy: { dueDate: "asc" },
        include: {
          studentProgress: {
            where: { userId },
            select: { isCompleted: true },
          },
          topicLinks: {
            orderBy: { orderIndex: "asc" },
            include: {
              topic: {
                include: {
                  studentProgress: {
                    where: { userId },
                    select: { masteryStatus: true },
                  },
                },
              },
            },
          },
        },
      },
      errorLogs: {
        where: { OR: [{ userId }, { userId: null }] },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, conceptLabel: true, whyWrong: true, createdAt: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const goals = await getLearningGoalsForUser(userId, subjectId);

  return {
    subjects: subjects.map((sub) => {
      const topics = sub.studyTopics.map((t) => ({
        topicId: t.id,
        externalKey: t.externalKey,
        unitLabel: t.unitLabel,
        title: t.title,
        learningOutcome: t.learningOutcome,
        estimatedMinutes: t.estimatedMinutes,
        masteryStatus: normalizeTopicMastery(t.studentProgress[0]?.masteryStatus) as TopicMasteryStatus,
      }));

      const upcomingTasks = sub.tasks
        .map((task) => {
          const isCompleted = task.cohortId
            ? Boolean(task.studentProgress[0]?.isCompleted)
            : task.isCompleted;
          const prerequisites = task.topicLinks.map((tl) => ({
            topicId: tl.topic.id,
            externalKey: tl.topic.externalKey,
            title: tl.topic.title,
            unitLabel: tl.topic.unitLabel,
            reason: tl.reason,
            masteryStatus: normalizeTopicMastery(tl.topic.studentProgress[0]?.masteryStatus),
          }));
          const readiness = computeTaskReadiness(prerequisites);
          return {
            taskId: task.id,
            title: task.title,
            type: task.type,
            dueDate: task.dueDate,
            dueTime: task.dueTime,
            isCompleted,
            readiness,
            prerequisites,
          };
        })
        .filter((t) => !t.isCompleted);

      const masteredCount = topics.filter((t) => t.masteryStatus === "MASTERED").length;
      return {
        subjectId: sub.id,
        name: sub.name,
        emoji: sub.emoji,
        cohortId: sub.cohortId,
        topicStats: {
          total: topics.length,
          mastered: masteredCount,
          pending: topics.length - masteredCount,
        },
        topics,
        upcomingTasks,
        recentErrors: sub.errorLogs,
      };
    }),
    goals,
  };
}
