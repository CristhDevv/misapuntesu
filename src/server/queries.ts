import { prisma } from "@/lib/prisma";
import { formatDateFull } from "@/lib/utils";
import { getCurrentUser } from "@/lib/auth";
import { combineNoteFieldsForLinks, extractWikiLinks } from "@/lib/note-links";
import { isDeliverableTaskType, isExamTaskType } from "@/lib/sessions";
import { getLocalIsoDate, isFlashcardDue } from "@/lib/flashcards";
import { getBogotaNowParts, pickUpcomingScheduleBlock } from "@/lib/schedule";
import { toSessionVideoClipViewItem } from "@/lib/session-clips";
import { toSessionAudioCapsuleViewItem } from "@/lib/audio-capsules";
import {
  parseMicroCheckOptions,
  parseSubtopicTakeaways,
  type SessionSubtopicViewItem,
} from "@/lib/academic/micro-checks";
import { isTaskGalleryUnlocked, resolveGalleryUnlockAtUtc } from "@/lib/cohort-security";
import { parseCompletedStepIds } from "@/lib/cohort";

async function resolveScopeUserId(explicitUserId?: string): Promise<string | null> {
  if (explicitUserId) return explicitUserId;
  const user = await getCurrentUser();
  return user?.id ?? null;
}

async function getUserCohortIds(userId: string | null): Promise<string[]> {
  if (!userId) return [];
  const memberships = await prisma.cohortMember.findMany({
    where: { userId },
    select: { cohortId: true },
  });
  return memberships.map((m) => m.cohortId);
}

function buildSubjectAccessWhere(userId: string | null, cohortIds: string[]) {
  if (!userId) return {};
  if (cohortIds.length === 0) return { userId };
  return { OR: [{ userId }, { cohortId: { in: cohortIds } }] };
}

// ============================================================================
// 1. PANTALLA "HOY" (RESUMEN INTELIGENTE DEL DÍA)
// ============================================================================

export async function getTodayOverview(explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  const cohortIds = await getUserCohortIds(userId);
  const userScope = userId ? { userId } : {};
  const subjectRelationScope = userId ? { subject: { userId } } : {};
  const taskSubjectScope =
    userId && cohortIds.length > 0
      ? { subject: buildSubjectAccessWhere(userId, cohortIds) }
      : subjectRelationScope;

  const now = new Date();
  const bogotaNow = getBogotaNowParts(now);
  const dayOfWeek = bogotaNow.dayOfWeek;
  const todayStr = bogotaNow.dateIso;
  const currentTime = bogotaNow.currentTime;

  const [allWeeklySchedules, rawUpcomingTasks, reviewNotes, allSubjects, unreadNotificationsCount, subjectNotesOptions, upcomingExamErrorLogs, flashcardTotalCount, flashcardDueCount] = await Promise.all([
    // Todo el horario semanal para calcular siempre la próxima clase o asesoría
    prisma.scheduleBlock.findMany({
      where: userScope,
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
      include: {
        subject: {
          select: {
            id: true,
            name: true,
            emoji: true,
            color: true,
            teacherName: true,
            defaultRoom: true,
          },
        },
        habitLogs: {
          where: { dateString: todayStr },
          take: 1,
        },
      },
    }),

    // Próximos parciales y entregas (sincronizado con StudentTaskProgress)
    prisma.taskAssignment.findMany({
      where: {
        ...taskSubjectScope,
        OR: [{ cohortId: null, isCompleted: false }, { cohortId: { not: null } }],
      },
      orderBy: { dueDate: "asc" },
      take: 60,
      include: {
        subject: {
          select: { id: true, name: true, emoji: true, color: true },
        },
        guideNote: {
          select: { id: true, title: true, attachmentsJson: true, studyMethod: true },
        },
        cohort: {
          select: { timezone: true, postDueGalleryEnabled: true },
        },
        ...(userId
          ? {
              studentProgress: {
                where: { userId },
                take: 1,
                select: { isCompleted: true, completedStepsJson: true },
              },
            }
          : {}),
      },
    }),

    // Para repasar hoy (Semáforo: Rojo o Amarillo)
    prisma.notePage.findMany({
      where: {
        masteryLevel: { in: ["RED_HARD", "YELLOW_MEDIUM"] },
        ...subjectRelationScope,
      },
      orderBy: { updatedAt: "desc" },
      take: 6,
      include: {
        subject: {
          select: { id: true, name: true, emoji: true, color: true },
        },
      },
    }),

    // Lista de materias para accesos rápidos
    prisma.subject.findMany({
      where: userScope,
      orderBy: { name: "asc" },
      include: {
        _count: { select: { notes: true, tasks: true } },
      },
    }),

    // Notificaciones no leídas
    prisma.aINotification.count({
      where: { isRead: false, ...userScope },
    }),

    // Lista ligera de apuntes para vincular rápido en Bitácora "Mis errores"
    prisma.notePage.findMany({
      where: subjectRelationScope,
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        subjectId: true,
      },
    }),

    // Errores recientes de materias con parciales pendientes
    prisma.errorLog.findMany({
      where: {
        ...(userId ? { userId } : {}),
        subject: {
          tasks: {
            some: {
              type: "EXAM",
              isCompleted: false,
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: {
        subject: { select: { id: true, name: true, emoji: true, color: true } },
        note: { select: { id: true, title: true } },
      },
    }),

    prisma.flashcardItem.count({
      where: userScope,
    }),

    prisma.flashcardItem.count({
      where: {
        ...userScope,
        nextReviewDate: { lte: todayStr },
      },
    }),
  ]);

  // Formatear todos los bloques semanales y los de hoy
  const formattedWeeklyBlocks = allWeeklySchedules.map((block) => {
    const isCompletedToday =
      block.lastCompletedDate === todayStr || (block.habitLogs && block.habitLogs.length > 0);
    return {
      ...block,
      isCompletedToday,
    };
  });

  const formattedTodayBlocks = formattedWeeklyBlocks.filter(
    (block) => block.dayOfWeek === dayOfWeek
  );

  // Determinar siempre la clase en curso, la siguiente de hoy, o la primera del próximo día con clase
  const upcomingSchedule = pickUpcomingScheduleBlock(formattedWeeklyBlocks, now);
  const currentOrNextClass = upcomingSchedule.block ?? undefined;
  const isHappeningNow = upcomingSchedule.isHappeningNow;
  const nextClassMeta = {
    dayLabel: upcomingSchedule.dayLabel,
    dayOffset: upcomingSchedule.dayOffset,
    minutesUntilStart: upcomingSchedule.minutesUntilStart,
    countdownLabel: upcomingSchedule.countdownLabel,
  };

  const upcomingTasks = rawUpcomingTasks
    .filter((task) => {
      const progress = Array.isArray((task as { studentProgress?: Array<{ isCompleted: boolean }> }).studentProgress)
        ? (task as { studentProgress?: Array<{ isCompleted: boolean }> }).studentProgress![0]
        : undefined;
      const effectiveCompleted = task.cohortId
        ? Boolean(progress?.isCompleted)
        : progress !== undefined
        ? progress.isCompleted
        : task.isCompleted;
      return !effectiveCompleted;
    })
    .slice(0, 24)
    .map((task) => {
      const progress = Array.isArray(
        (task as { studentProgress?: Array<{ isCompleted: boolean; completedStepsJson?: string }> }).studentProgress
      )
        ? (task as { studentProgress?: Array<{ isCompleted: boolean; completedStepsJson?: string }> }).studentProgress![0]
        : undefined;
      const unlockAt = resolveGalleryUnlockAtUtc({
        dueDate: task.dueDate,
        dueTime: task.dueTime,
        dueAtUtc: task.dueAtUtc,
        galleryUnlockAtUtc: task.galleryUnlockAtUtc,
        timezone: task.cohort?.timezone,
      });
      const isGalleryUnlocked = isTaskGalleryUnlocked({
        dueDate: task.dueDate,
        dueTime: task.dueTime,
        dueAtUtc: task.dueAtUtc,
        galleryUnlockAtUtc: task.galleryUnlockAtUtc,
        timezone: task.cohort?.timezone,
        postDueGalleryEnabled: task.cohort?.postDueGalleryEnabled,
        now,
      });
      const cleanTask = { ...task };
      delete (cleanTask as { studentProgress?: unknown }).studentProgress;
      delete (cleanTask as { cohort?: unknown }).cohort;
      return {
        ...cleanTask,
        isCompleted: false,
        completedStepIds: parseCompletedStepIds(progress?.completedStepsJson),
        isGalleryUnlocked,
        galleryUnlockAtIso: unlockAt.toISOString(),
      };
    });

  const upcomingDeliverables = upcomingTasks
    .filter((t) => isDeliverableTaskType(t.type))
    .slice(0, 8);
  const upcomingExams = upcomingTasks
    .filter((t) => isExamTaskType(t.type))
    .slice(0, 8);

  return {
    dayOfWeek,
    todayDateLabel: formatDateFull(now),
    currentTime,
    currentOrNextClass,
    isHappeningNow,
    nextClassMeta,
    todaySchedules: formattedTodayBlocks,
    upcomingTasks,
    upcomingDeliverables,
    upcomingExams,
    reviewNotes,
    subjectsCount: allSubjects.length,
    allSubjects,
    unreadNotificationsCount,
    subjectNotesOptions,
    upcomingExamErrorLogs,
    flashcardsSummary: {
      total: flashcardTotalCount,
      dueToday: flashcardDueCount,
    },
  };
}

// ============================================================================
// 2. HORARIO SEMANAL (HÍBRIDO: CLASES + HÁBITOS + ESTUDIO EXTERNO)
// ============================================================================

export async function getScheduleWeekly(explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  const cohortIds = await getUserCohortIds(userId);
  const scheduleScope = !userId
    ? {}
    : cohortIds.length > 0
      ? { OR: [{ userId }, { cohortId: { in: cohortIds } }] }
      : { userId };
  const subjectScope = buildSubjectAccessWhere(userId, cohortIds);

  const now = new Date();
  let dayOfWeek = now.getDay();
  if (dayOfWeek === 0) dayOfWeek = 7;
  const todayStr = now.toISOString().slice(0, 10);

  const [schedulesRaw, subjects] = await Promise.all([
    prisma.scheduleBlock.findMany({
      where: scheduleScope,
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
      include: {
        subject: {
          select: {
            id: true,
            name: true,
            emoji: true,
            color: true,
            teacherName: true,
            defaultRoom: true,
          },
        },
        habitLogs: {
          where: { dateString: todayStr },
          take: 1,
        },
      },
    }),

    prisma.subject.findMany({
      where: subjectScope,
      select: { id: true, name: true, emoji: true, color: true, defaultRoom: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const schedules = schedulesRaw.map((block) => ({
    ...block,
    isCompletedToday:
      block.lastCompletedDate === todayStr || (block.habitLogs && block.habitLogs.length > 0),
  }));

  return { schedules, subjects, currentDayOfWeek: dayOfWeek };
}

// ============================================================================
// 3. MIS MATERIAS (LISTA Y DETALLE)
// ============================================================================

export async function getSubjectsList(explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  const cohortIds = await getUserCohortIds(userId);
  const subjects = await prisma.subject.findMany({
    where: buildSubjectAccessWhere(userId, cohortIds),
    orderBy: { name: "asc" },
    include: {
      grades: {
        select: {
          id: true,
          userId: true,
          weightPercent: true,
          score: true,
        },
      },
      notes: {
        select: { id: true, userId: true, masteryLevel: true },
      },
      _count: {
        select: {
          notes: true,
          tasks: true,
          schedules: true,
        },
      },
    },
  });

  return subjects.map((sub) => {
    const isSharedCohort = Boolean(sub.cohortId);
    const visibleGrades =
      userId && isSharedCohort
        ? sub.grades.filter((g) => g.userId === userId)
        : sub.grades;
    const visibleNotes =
      userId && isSharedCohort
        ? sub.notes.filter((n) => n.userId === userId)
        : sub.notes;

    const gradedItems = visibleGrades.filter((g) => g.score !== null);
    const totalCompletedWeight = gradedItems.reduce((acc, g) => acc + g.weightPercent, 0);
    const accumulatedScore = gradedItems.reduce(
      (acc, g) => acc + (g.score! * g.weightPercent) / 100,
      0
    );
    const currentAverage =
      totalCompletedWeight > 0 ? (accumulatedScore / totalCompletedWeight) * 100 : 0;

    const hardCount = visibleNotes.filter((n) => n.masteryLevel === "RED").length;
    const readyCount = visibleNotes.filter((n) => n.masteryLevel === "GREEN").length;

    return {
      ...sub,
      grades: visibleGrades,
      notes: visibleNotes,
      _count: {
        ...sub._count,
        notes: visibleNotes.length,
      },
      currentAverage: Number(currentAverage.toFixed(2)),
      accumulatedScore: Number(accumulatedScore.toFixed(2)),
      completedWeight: totalCompletedWeight,
      hardCount,
      readyCount,
    };
  });
}

export async function getSubjectDetail(id: string, explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  const cohortIds = await getUserCohortIds(userId);
  const subject = await prisma.subject.findUnique({
    where: { id },
    include: {
      notes: {
        orderBy: [{ isFavorite: "desc" }, { updatedAt: "desc" }],
        include: {
          recallAttempts: {
            orderBy: { createdAt: "desc" },
            take: 5,
          },
        },
      },
      tasks: {
        orderBy: { dueDate: "asc" },
        include: {
          guideNote: {
            select: { id: true, title: true, attachmentsJson: true, studyMethod: true },
          },
          cohort: {
            select: { timezone: true, postDueGalleryEnabled: true },
          },
          studentProgress: userId
            ? {
                where: { userId },
                take: 1,
              }
            : false,
        },
      },
      schedules: {
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
      },
      grades: {
        orderBy: { createdAt: "asc" },
      },
      errorLogs: {
        orderBy: { createdAt: "desc" },
        include: {
          note: {
            select: { id: true, title: true },
          },
        },
      },
      sessions: {
        orderBy: { date: "desc" },
        include: {
          sourceNote: {
            select: { id: true, title: true },
          },
        },
      },
    },
  });

  if (!subject) return null;
  if (userId) {
    const isOwner = subject.userId === userId;
    const isCohortMember = subject.cohortId ? cohortIds.includes(subject.cohortId) : false;
    if (!isOwner && !isCohortMember) return null;
  }

  const isSharedCohort = Boolean(subject.cohortId);
  const scopedNotes =
    userId && isSharedCohort
      ? subject.notes.filter((n) => n.userId === userId)
      : subject.notes;
  const scopedGrades =
    userId && isSharedCohort
      ? subject.grades.filter((g) => g.userId === userId)
      : subject.grades;
  const scopedErrorLogs =
    userId && isSharedCohort
      ? subject.errorLogs.filter((e) => e.userId === userId)
      : subject.errorLogs;
  const scopedSessions =
    userId && isSharedCohort
      ? subject.sessions.filter((s) => s.userId === userId)
      : subject.sessions;
  const now = new Date();
  const scopedTasks = subject.tasks.map((t) => {
    const progress = Array.isArray(t.studentProgress) ? t.studentProgress[0] : undefined;
    const isCompleted = t.cohortId
      ? Boolean(progress?.isCompleted)
      : progress
        ? progress.isCompleted
        : t.isCompleted;
    const unlockAt = resolveGalleryUnlockAtUtc({
      dueDate: t.dueDate,
      dueTime: t.dueTime,
      dueAtUtc: t.dueAtUtc,
      galleryUnlockAtUtc: t.galleryUnlockAtUtc,
      timezone: t.cohort?.timezone,
    });
    const isGalleryUnlocked = isTaskGalleryUnlocked({
      dueDate: t.dueDate,
      dueTime: t.dueTime,
      dueAtUtc: t.dueAtUtc,
      galleryUnlockAtUtc: t.galleryUnlockAtUtc,
      timezone: t.cohort?.timezone,
      postDueGalleryEnabled: t.cohort?.postDueGalleryEnabled,
      now,
    });
    const cleanTask = { ...t };
    delete (cleanTask as { cohort?: unknown }).cohort;
    return {
      ...cleanTask,
      isCompleted,
      completedStepIds: parseCompletedStepIds(progress?.completedStepsJson),
      dueAtUtc: t.dueAtUtc ?? null,
      galleryUnlockAtUtc: t.galleryUnlockAtUtc ?? null,
      rubricJson: t.rubricJson ?? "[]",
      survivalBlocksJson: t.survivalBlocksJson ?? "[]",
      socraticMaxReviews: t.socraticMaxReviews ?? null,
      isGalleryUnlocked,
      galleryUnlockAtIso: unlockAt.toISOString(),
    };
  });

  const remediationCohortFilter = subject.cohortId
    ? { cohortId: subject.cohortId }
    : cohortIds.length > 0
      ? { cohortId: { in: cohortIds } }
      : null;

  const remediationCapsules = remediationCohortFilter
    ? await prisma.remediationCapsule.findMany({
        where: {
          subjectId: subject.id,
          status: "PUBLISHED",
          ...remediationCohortFilter,
        },
        orderBy: { generatedAt: "desc" },
        select: {
          id: true,
          cohortId: true,
          subjectId: true,
          sessionId: true,
          subtopicId: true,
          studyTopicId: true,
          triggerKey: true,
          title: true,
          explanationMarkdown: true,
          workedAnalogy: true,
          quickCheckJson: true,
          triggerFrictionPct: true,
          triggerSampleCount: true,
          status: true,
          generatedAt: true,
        },
      })
    : [];

  const effectiveUserId = userId ?? subject.userId;
  const allUserNotesRaw = await prisma.notePage.findMany({
    where: effectiveUserId
      ? {
          OR: [
            { userId: effectiveUserId },
            { userId: null, subject: { userId: effectiveUserId } },
          ],
        }
      : {},
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      subjectId: true,
      freeContent: true,
      cornellCues: true,
      cornellSummary: true,
      feynmanSimple: true,
      feynmanGaps: true,
      feynmanExample: true,
      subject: {
        select: { id: true, name: true, emoji: true, color: true },
      },
    },
  });

  const noteLinksMap = allUserNotesRaw.map((n) => ({
    id: n.id,
    title: n.title,
    subjectId: n.subjectId,
    subject: n.subject,
    links: extractWikiLinks(combineNoteFieldsForLinks(n)).map((l) => l.toLowerCase()),
  }));

  const notesWithBacklinks = scopedNotes.map((n) => {
    const targetTitle = n.title.trim().toLowerCase();
    const backlinks = noteLinksMap
      .filter((other) => other.id !== n.id && other.links.includes(targetTitle))
      .map((other) => ({
        id: other.id,
        title: other.title,
        subjectId: other.subjectId,
        subject: other.subject,
      }));
    return {
      ...n,
      backlinks,
    };
  });

  const allUserNotes = allUserNotesRaw.map((n) => ({
    id: n.id,
    title: n.title,
    subjectId: n.subjectId,
    subject: n.subject,
  }));

  const gradedItems = scopedGrades.filter((g) => g.score !== null);
  const totalCompletedWeight = gradedItems.reduce((acc, g) => acc + g.weightPercent, 0);
  const accumulatedScore = gradedItems.reduce(
    (acc, g) => acc + (g.score! * g.weightPercent) / 100,
    0
  );

  return {
    ...subject,
    notes: notesWithBacklinks,
    tasks: scopedTasks,
    grades: scopedGrades,
    errorLogs: scopedErrorLogs,
    sessions: scopedSessions,
    remediationCapsules,
    allUserNotes,
    accumulatedScore: Number(accumulatedScore.toFixed(2)),
    completedWeight: totalCompletedWeight,
  };
}

export async function getNoteById(id: string, explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  const cohortIds = await getUserCohortIds(userId);
  const note = await prisma.notePage.findUnique({
    where: { id },
    include: {
      subject: {
        select: {
          id: true,
          userId: true,
          cohortId: true,
          name: true,
          emoji: true,
          color: true,
        },
      },
      recallAttempts: {
        orderBy: { createdAt: "desc" },
        take: 5,
      },
    },
  });
  if (!note) return null;
  if (userId) {
    if (note.subject.cohortId) {
      if (!cohortIds.includes(note.subject.cohortId) || note.userId !== userId) {
        return null;
      }
    } else if (note.subject.userId !== userId) {
      return null;
    }
  }

  const effectiveNoteUserId = userId ?? note.subject.userId;
  const allUserNotesRaw = await prisma.notePage.findMany({
    where: effectiveNoteUserId
      ? {
          OR: [
            { userId: effectiveNoteUserId },
            { userId: null, subject: { userId: effectiveNoteUserId } },
          ],
        }
      : {},
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      subjectId: true,
      freeContent: true,
      cornellCues: true,
      cornellSummary: true,
      feynmanSimple: true,
      feynmanGaps: true,
      feynmanExample: true,
      subject: {
        select: { id: true, name: true, emoji: true, color: true },
      },
    },
  });

  const targetTitle = note.title.trim().toLowerCase();
  const backlinks = allUserNotesRaw
    .filter(
      (other) =>
        other.id !== note.id &&
        extractWikiLinks(combineNoteFieldsForLinks(other))
          .map((l) => l.toLowerCase())
          .includes(targetTitle)
    )
    .map((other) => ({
      id: other.id,
      title: other.title,
      subjectId: other.subjectId,
      subject: other.subject,
    }));

  const allUserNotes = allUserNotesRaw.map((n) => ({
    id: n.id,
    title: n.title,
    subjectId: n.subjectId,
    subject: n.subject,
  }));

  return {
    ...note,
    backlinks,
    allUserNotes,
  };
}

// ============================================================================
// 4. CALCULADORA "¿CUÁNTO NECESITO PARA PASAR?"
// ============================================================================

export interface SubjectGradeCalculation {
  id: string;
  name: string;
  emoji: string;
  color: string;
  passingGrade: number;
  completedWeight: number;
  remainingWeight: number;
  accumulatedScore: number;
  currentAverageOverGraded: number;
  neededScoreOnRemaining: number | null;
  statusType: "ALREADY_PASSED" | "ON_TRACK" | "ATTENTION" | "CRITICAL" | "IMPOSSIBLE";
  statusBadge: string;
  statusMessage: string;
  grades: Array<{
    id: string;
    name: string;
    weightPercent: number;
    score: number | null;
    maxScore: number;
  }>;
}

export async function getGradesOverview(explicitUserId?: string): Promise<SubjectGradeCalculation[]> {
  const userId = await resolveScopeUserId(explicitUserId);
  const cohortIds = await getUserCohortIds(userId);
  const subjects = await prisma.subject.findMany({
    where: buildSubjectAccessWhere(userId, cohortIds),
    orderBy: { name: "asc" },
    include: {
      grades: {
        orderBy: { createdAt: "asc" },
      },
      errorLogs: {
        orderBy: { createdAt: "desc" },
        include: {
          note: {
            select: { id: true, title: true },
          },
        },
      },
      sessions: {
        orderBy: { date: "desc" },
        include: {
          sourceNote: {
            select: { id: true, title: true },
          },
        },
      },
    },
  });

  return subjects.map((sub) => {
    const scopedGrades =
      userId && sub.cohortId
        ? sub.grades.filter((g) => g.userId === userId)
        : sub.grades;
    const graded = scopedGrades.filter((g) => g.score !== null);
    const completedWeight = graded.reduce((acc, g) => acc + g.weightPercent, 0);
    const remainingWeight = Math.max(0, 100 - completedWeight);

    const accumulatedScore = graded.reduce(
      (acc, g) => acc + (g.score! * g.weightPercent) / 100,
      0
    );

    const currentAverageOverGraded =
      completedWeight > 0 ? (accumulatedScore / completedWeight) * 100 : 0;

    let neededScoreOnRemaining: number | null = null;
    let statusType: SubjectGradeCalculation["statusType"] = "ON_TRACK";
    let statusBadge = "En Camino";
    let statusMessage = "";

    const passingGrade = sub.passingGrade;

    if (accumulatedScore >= passingGrade) {
      statusType = "ALREADY_PASSED";
      statusBadge = "¡Materia Asegurada!";
      statusMessage = `🎉 Ya tienes ${accumulatedScore.toFixed(2)} acumulado. ¡Has superado la nota mínima de ${passingGrade.toFixed(1)} sin importar lo que falte!`;
    } else if (remainingWeight <= 0) {
      statusType = "IMPOSSIBLE";
      statusBadge = "Reprobada";
      statusMessage = `Semestre cerrado. Tu nota final acumulada es ${accumulatedScore.toFixed(2)} (Mínima requerida: ${passingGrade.toFixed(1)}).`;
    } else {
      const scoreGap = passingGrade - accumulatedScore;
      neededScoreOnRemaining = (scoreGap / remainingWeight) * 100;

      if (neededScoreOnRemaining <= 3.0) {
        statusType = "ON_TRACK";
        statusBadge = "Vas bien 🟢";
        statusMessage = `Necesitas sacar mínimo ${neededScoreOnRemaining.toFixed(2)} en el ${remainingWeight}% restante para pasar con ${passingGrade.toFixed(1)}.`;
      } else if (neededScoreOnRemaining <= 4.0) {
        statusType = "ATTENTION";
        statusBadge = "Apretar el paso 🟡";
        statusMessage = `Necesitas sacar ${neededScoreOnRemaining.toFixed(2)} en el ${remainingWeight}% restante. ¡Concéntrate en el próximo parcial!`;
      } else if (neededScoreOnRemaining <= 5.0) {
        statusType = "CRITICAL";
        statusBadge = "Zona de Riesgo 🔴";
        statusMessage = `¡Atención! Necesitas un ${neededScoreOnRemaining.toFixed(2)} sobre 5.0 en lo que falta para salvar la materia.`;
      } else {
        statusType = "IMPOSSIBLE";
        statusBadge = "Matemáticamente Imposible ❌";
        statusMessage = `Requerirías sacar ${neededScoreOnRemaining.toFixed(2)} en el ${remainingWeight}% restante (supera el 5.0 máximo).`;
      }
    }

    return {
      id: sub.id,
      name: sub.name,
      emoji: sub.emoji,
      color: sub.color,
      passingGrade,
      completedWeight,
      remainingWeight,
      accumulatedScore: Number(accumulatedScore.toFixed(2)),
      currentAverageOverGraded: Number(currentAverageOverGraded.toFixed(2)),
      neededScoreOnRemaining:
        neededScoreOnRemaining !== null ? Number(neededScoreOnRemaining.toFixed(2)) : null,
      statusType,
      statusBadge,
      statusMessage,
      grades: scopedGrades,
    };
  });
}

// ============================================================================
// 5. BÚSQUEDA SPOTLIGHT (CMD + K)
// ============================================================================

export async function searchSpotlight(query: string, explicitUserId?: string) {
  const clean = query.trim().toLowerCase();
  if (!clean) {
    return {
      subjects: [],
      notes: [],
      tasks: [],
      books: [],
      bookHighlights: [],
      errorLogs: [],
      sessions: [],
    };
  }

  const userId = await resolveScopeUserId(explicitUserId);
  const userScope = userId ? { userId } : {};
  const subjectRelationScope = userId ? { subject: { userId } } : {};

  const tagClean = clean.replace(/^#+/, "");

  const [subjects, notes, tasks, books, bookHighlights, errorLogs, sessions] = await Promise.all([
    prisma.subject.findMany({
      where: {
        ...userScope,
        OR: [
          { name: { contains: clean } },
          { teacherName: { contains: clean } },
          { defaultRoom: { contains: clean } },
        ],
      },
      take: 5,
    }),

    prisma.notePage.findMany({
      where: {
        ...subjectRelationScope,
        OR: [
          { title: { contains: clean, mode: "insensitive" } },
          { freeContent: { contains: clean, mode: "insensitive" } },
          { cornellCues: { contains: clean, mode: "insensitive" } },
          { cornellSummary: { contains: clean, mode: "insensitive" } },
          { feynmanSimple: { contains: clean, mode: "insensitive" } },
          ...(tagClean
            ? [{ tagsJson: { contains: tagClean, mode: "insensitive" as const } }]
            : []),
        ],
      },
      take: 8,
      include: {
        subject: {
          select: { id: true, name: true, emoji: true, color: true },
        },
      },
    }),

    prisma.taskAssignment.findMany({
      where: {
        ...subjectRelationScope,
        title: { contains: clean },
      },
      take: 5,
      include: {
        subject: {
          select: { id: true, name: true, emoji: true, color: true },
        },
      },
    }),

    prisma.libraryBook.findMany({
      where: {
        ...userScope,
        OR: [
          { title: { contains: clean, mode: "insensitive" } },
          { author: { contains: clean, mode: "insensitive" } },
          { collectionName: { contains: clean, mode: "insensitive" } },
          { fileName: { contains: clean, mode: "insensitive" } },
        ],
      },
      take: 5,
      include: {
        subject: {
          select: { id: true, name: true, emoji: true, color: true },
        },
      },
    }),

    prisma.bookHighlight.findMany({
      where: {
        ...userScope,
        OR: [
          { quote: { contains: clean, mode: "insensitive" } },
          { note: { contains: clean, mode: "insensitive" } },
          { chapterLabel: { contains: clean, mode: "insensitive" } },
        ],
      },
      take: 5,
      include: {
        book: {
          select: { id: true, title: true, format: true, author: true },
        },
      },
    }),

    prisma.errorLog.findMany({
      where: {
        ...subjectRelationScope,
        OR: [
          { conceptLabel: { contains: clean, mode: "insensitive" } },
          { whatIAnswered: { contains: clean, mode: "insensitive" } },
          { correctAnswer: { contains: clean, mode: "insensitive" } },
          { whyWrong: { contains: clean, mode: "insensitive" } },
          { note: { title: { contains: clean, mode: "insensitive" } } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: {
        subject: {
          select: { id: true, name: true, emoji: true, color: true },
        },
        note: {
          select: { id: true, title: true },
        },
      },
    }),

    prisma.classSession.findMany({
      where: {
        ...subjectRelationScope,
        OR: [
          { title: { contains: clean, mode: "insensitive" } },
          { transcript: { contains: clean, mode: "insensitive" } },
          { topicsJson: { contains: clean, mode: "insensitive" } },
        ],
      },
      orderBy: { date: "desc" },
      take: 5,
      include: {
        subject: {
          select: { id: true, name: true, emoji: true, color: true },
        },
      },
    }),
  ]);

  return { subjects, notes, tasks, books, bookHighlights, errorLogs, sessions };
}

// ============================================================================
// 6. CONSULTAS DE GEMINI AI & NOTIFICACIONES
// ============================================================================

export async function getAISettingsQuery(explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  const settings = userId
    ? await prisma.aISettings.findUnique({ where: { userId } })
    : await prisma.aISettings.findUnique({ where: { id: "default" } });

  return {
    geminiApiKey: settings?.geminiApiKey || "",
    modelName:
      settings?.modelName && !settings.modelName.includes("2.5")
        ? settings.modelName
        : "gemini-3.5-flash",
    enableBrowserNotifications: settings?.enableBrowserNotifications ?? true,
    studentGoal: settings?.studentGoal || "",
    hasEnvKey: Boolean(process.env.GEMINI_API_KEY || process.env.NEXT_PUBLIC_GEMINI_API_KEY),
  };
}

export async function getAINotificationsQuery(explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  return prisma.aINotification.findMany({
    where: userId ? { userId } : {},
    orderBy: { createdAt: "desc" },
    take: 12,
  });
}

// ============================================================================
// 7. BIBLIOTECA PERSONAL DE LIBROS (LIBRARY BOOKS)
// ============================================================================

export async function getLibraryBooksList(explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  const books = await prisma.libraryBook.findMany({
    where: userId ? { userId } : {},
    orderBy: [{ lastOpenedAt: "desc" }, { updatedAt: "desc" }],
    include: {
      subject: {
        select: { id: true, name: true, emoji: true, color: true },
      },
      _count: {
        select: { highlights: true, bookmarks: true },
      },
    },
  });

  return books;
}

export async function getLibraryBookById(bookId: string, explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  const book = await prisma.libraryBook.findUnique({
    where: { id: bookId },
    include: {
      subject: {
        select: { id: true, name: true, emoji: true, color: true },
      },
      highlights: {
        orderBy: { createdAt: "desc" },
      },
      bookmarks: {
        orderBy: { createdAt: "desc" },
      },
      readingSessions: {
        orderBy: { startedAt: "desc" },
        take: 20,
      },
    },
  });

  if (!book) return null;
  if (userId && book.userId !== userId) return null;

  return book;
}

export async function getBookHighlightsList(bookId: string, explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  const book = await prisma.libraryBook.findUnique({
    where: { id: bookId },
    select: { id: true, userId: true },
  });
  if (!book) return [];
  if (userId && book.userId !== userId) return [];

  return prisma.bookHighlight.findMany({
    where: { bookId },
    orderBy: { createdAt: "desc" },
  });
}

// ============================================================================
// 8. SESIONES DE CLASE GRABADAS Y TRANSCRITAS
// ============================================================================

export async function getClassSessionsList(subjectId?: string, explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  const cohortIds = await getUserCohortIds(userId);
  const subjectWhere = buildSubjectAccessWhere(userId, cohortIds);
  const rows = await prisma.classSession.findMany({
    where: {
      ...(userId
        ? cohortIds.length > 0
          ? { OR: [{ subject: subjectWhere }, { cohortId: { in: cohortIds } }] }
          : { subject: subjectWhere }
        : {}),
      ...(subjectId ? { subjectId } : {}),
    },
    orderBy: { date: "desc" },
    include: {
      subject: {
        select: { id: true, name: true, emoji: true, color: true },
      },
      sourceNote: {
        select: { id: true, title: true },
      },
      audioCapsules: {
        orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
      },
      _count: {
        select: { videoClips: true, audioCapsules: true },
      },
    },
  });

  return rows.map((row) => ({
    ...row,
    audioCapsules: row.audioCapsules.map((c) => toSessionAudioCapsuleViewItem(c)),
    videoClipsCount: row._count.videoClips,
  }));
}

export async function getClassSessionById(id: string, explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  const cohortIds = await getUserCohortIds(userId);
  const session = await prisma.classSession.findUnique({
    where: { id },
    include: {
      subject: {
        select: { id: true, userId: true, cohortId: true, name: true, emoji: true, color: true },
      },
      sourceNote: {
        select: { id: true, title: true },
      },
      videoClips: {
        orderBy: [{ orderIndex: "asc" }, { startSeconds: "asc" }],
      },
      subtopics: {
        orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
        include: {
          microChecks: {
            orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
            include: {
              attempts: userId
                ? {
                    where: { userId },
                    orderBy: { answeredAt: "desc" },
                    take: 1,
                    select: {
                      microCheckId: true,
                      selectedOptionId: true,
                      isCorrect: true,
                    },
                  }
                : false,
            },
          },
        },
      },
      audioCapsules: {
        orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
      },
    },
  });

  if (!session) return null;
  const effectiveCohortId = session.cohortId ?? session.subject.cohortId ?? null;
  let canManage = true;
  if (userId) {
    const isOwner = session.subject.userId === userId || session.userId === userId;
    const isCohortMember = effectiveCohortId ? cohortIds.includes(effectiveCohortId) : false;
    if (!isOwner && !isCohortMember) return null;

    if (!isOwner && effectiveCohortId) {
      const membership = await prisma.cohortMember.findUnique({
        where: { cohortId_userId: { cohortId: effectiveCohortId, userId } },
        select: { role: true },
      });
      canManage = membership?.role === "MONITOR" || membership?.role === "CO_MONITOR";
    }
  }

  const subtopics: SessionSubtopicViewItem[] = session.subtopics.map((st) => ({
    id: st.id,
    sessionId: st.sessionId,
    subjectId: st.subjectId,
    cohortId: st.cohortId ?? effectiveCohortId,
    studyTopicId: st.studyTopicId,
    externalKey: st.externalKey,
    orderIndex: st.orderIndex,
    title: st.title,
    plainSummary: st.plainSummary,
    keyTakeaways: parseSubtopicTakeaways(st.keyTakeawaysJson),
    startSeconds: st.startSeconds,
    endSeconds: st.endSeconds,
    estimatedMinutes: st.estimatedMinutes,
    microChecks: st.microChecks.map((mc) => ({
      id: mc.id,
      subtopicId: mc.subtopicId,
      externalKey: mc.externalKey,
      orderIndex: mc.orderIndex,
      prompt: mc.prompt,
      options: parseMicroCheckOptions(mc.optionsJson),
      correctOptionId: mc.correctOptionId,
      explanation: mc.explanation,
    })),
  }));

  const microCheckAttemptsBySubtopic: Record<
    string,
    Record<string, { selectedOptionId: string; isCorrect: boolean }>
  > = {};
  for (const st of session.subtopics) {
    const attemptsMap: Record<string, { selectedOptionId: string; isCorrect: boolean }> = {};
    for (const mc of st.microChecks) {
      const latest = Array.isArray((mc as { attempts?: Array<{ selectedOptionId: string; isCorrect: boolean }> }).attempts)
        ? (mc as { attempts?: Array<{ selectedOptionId: string; isCorrect: boolean }> }).attempts![0]
        : undefined;
      if (latest) {
        attemptsMap[mc.id] = {
          selectedOptionId: latest.selectedOptionId,
          isCorrect: latest.isCorrect,
        };
      }
    }
    microCheckAttemptsBySubtopic[st.id] = attemptsMap;
  }

  const subtopicIds = session.subtopics.map((s) => s.id);
  const remediationCapsules = effectiveCohortId
    ? await prisma.remediationCapsule.findMany({
        where: {
          cohortId: effectiveCohortId,
          status: "PUBLISHED",
          OR: [
            { sessionId: session.id },
            ...(subtopicIds.length > 0 ? [{ subtopicId: { in: subtopicIds } }] : []),
          ],
        },
        orderBy: { generatedAt: "desc" },
        select: {
          id: true,
          cohortId: true,
          subjectId: true,
          sessionId: true,
          subtopicId: true,
          studyTopicId: true,
          triggerKey: true,
          title: true,
          explanationMarkdown: true,
          workedAnalogy: true,
          quickCheckJson: true,
          triggerFrictionPct: true,
          triggerSampleCount: true,
          status: true,
          generatedAt: true,
        },
      })
    : [];

  return {
    ...session,
    effectiveCohortId,
    canManage,
    videoClips: session.videoClips.map((c) => toSessionVideoClipViewItem(c)),
    subtopics,
    microCheckAttemptsBySubtopic,
    audioCapsules: session.audioCapsules.map((c) => toSessionAudioCapsuleViewItem(c)),
    remediationCapsules,
  };
}

export interface TaskAdaptiveDetails {
  cohortId: string | null;
  rubricJson: string;
  survivalBlocksJson: string;
  dueAtUtc: Date | null;
  galleryUnlockAtUtc: Date | null;
  socraticMaxReviews: number | null;
  isGalleryUnlocked: boolean;
  galleryUnlockAtIso: string;
}

export async function getTasksAdaptiveDetailsMap(
  taskIds: string[],
  explicitUserId?: string
): Promise<Record<string, TaskAdaptiveDetails>> {
  const uniqueIds = Array.from(new Set(taskIds.filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  const userId = await resolveScopeUserId(explicitUserId);
  const cohortIds = await getUserCohortIds(userId);
  const subjectWhere = buildSubjectAccessWhere(userId, cohortIds);

  const tasks = await prisma.taskAssignment.findMany({
    where: {
      id: { in: uniqueIds },
      ...(userId
        ? cohortIds.length > 0
          ? { OR: [{ subject: subjectWhere }, { cohortId: { in: cohortIds } }] }
          : { subject: subjectWhere }
        : {}),
    },
    select: {
      id: true,
      cohortId: true,
      dueDate: true,
      dueTime: true,
      dueAtUtc: true,
      galleryUnlockAtUtc: true,
      rubricJson: true,
      survivalBlocksJson: true,
      socraticMaxReviews: true,
      cohort: {
        select: {
          timezone: true,
          postDueGalleryEnabled: true,
        },
      },
    },
  });

  const now = new Date();
  const map: Record<string, TaskAdaptiveDetails> = {};
  for (const t of tasks) {
    const unlockAt = resolveGalleryUnlockAtUtc({
      dueDate: t.dueDate,
      dueTime: t.dueTime,
      dueAtUtc: t.dueAtUtc,
      galleryUnlockAtUtc: t.galleryUnlockAtUtc,
      timezone: t.cohort?.timezone,
    });
    const isGalleryUnlocked = isTaskGalleryUnlocked({
      dueDate: t.dueDate,
      dueTime: t.dueTime,
      dueAtUtc: t.dueAtUtc,
      galleryUnlockAtUtc: t.galleryUnlockAtUtc,
      timezone: t.cohort?.timezone,
      postDueGalleryEnabled: t.cohort?.postDueGalleryEnabled,
      now,
    });
    map[t.id] = {
      cohortId: t.cohortId,
      rubricJson: t.rubricJson ?? "[]",
      survivalBlocksJson: t.survivalBlocksJson ?? "[]",
      dueAtUtc: t.dueAtUtc ?? null,
      galleryUnlockAtUtc: t.galleryUnlockAtUtc ?? null,
      socraticMaxReviews: t.socraticMaxReviews ?? null,
      isGalleryUnlocked,
      galleryUnlockAtIso: unlockAt.toISOString(),
    };
  }
  return map;
}

// ============================================================================
// 9. ESTUDIO INDEPENDIENTE DE FLASHCARDS
// ============================================================================

export async function getFlashcardsStudioData(explicitUserId?: string) {
  const userId = await resolveScopeUserId(explicitUserId);
  const userScope = userId ? { userId } : {};
  const todayIso = getLocalIsoDate();

  const [decks, cards, subjects] = await Promise.all([
    prisma.flashcardDeck.findMany({
      where: userScope,
      orderBy: { updatedAt: "desc" },
      include: {
        subject: { select: { id: true, name: true, emoji: true, color: true } },
        _count: { select: { cards: true } },
      },
    }),
    prisma.flashcardItem.findMany({
      where: userScope,
      orderBy: [{ nextReviewDate: "asc" }, { updatedAt: "desc" }],
      include: {
        subject: { select: { id: true, name: true, emoji: true, color: true } },
        deck: { select: { id: true, title: true, emoji: true, color: true } },
      },
    }),
    prisma.subject.findMany({
      where: userScope,
      orderBy: { name: "asc" },
      select: { id: true, name: true, emoji: true, color: true },
    }),
  ]);

  const dueToday = cards.filter((c) => isFlashcardDue(c, todayIso)).length;
  const mastered = cards.filter((c) => c.mastered && !isFlashcardDue(c, todayIso)).length;
  const favorites = cards.filter((c) => c.isFavorite).length;
  const learning = Math.max(0, cards.length - dueToday - mastered);

  return {
    decks,
    cards,
    subjects,
    stats: {
      total: cards.length,
      dueToday,
      mastered,
      learning,
      favorites,
    },
    todayIso,
  };
}
