import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getLocalIsoDate } from "@/lib/flashcards";
import { extractCalendarDateParts, formatDateFull } from "@/lib/utils";
import {
  buildRescuePlan,
  CohortRole,
  computeWeeklyProgress,
  parseCompletedStepIds,
  parseTaskSteps,
  pickNextUrgentMission,
  RescuePlanItem,
  TaskStepItem,
  UiMode,
  WeeklyProgressSummary,
} from "@/lib/cohort";

export interface CohortMembershipSummary {
  cohortId: string;
  cohortName: string;
  description: string | null;
  inviteCode: string;
  role: CohortRole;
  createdById: string;
  memberCount: number;
}

export interface CohortContext {
  userId: string;
  userName: string;
  uiMode: UiMode;
  activeCohort: CohortMembershipSummary | null;
  memberships: CohortMembershipSummary[];
}

export interface GuidedTaskItem {
  id: string;
  cohortId: string | null;
  subjectId: string;
  title: string;
  type: string;
  dueDate: Date;
  dueTime: string;
  description: string;
  resourcesJson: string;
  stepsJson: string;
  steps: TaskStepItem[];
  completedStepIds: string[];
  estimatedMinutes: number | null;
  isCompleted: boolean;
  isShared: boolean;
  guideNoteId: string | null;
  subject: {
    id: string;
    name: string;
    emoji: string;
    color: string;
  };
}

export interface GuidedAnnouncementItem {
  id: string;
  title: string;
  body: string;
  isPinned: boolean;
  createdAt: Date;
  authorName: string;
}

export interface GuidedScheduleBlockItem {
  id: string;
  cohortId: string | null;
  subjectId: string | null;
  blockType: string;
  customTitle: string | null;
  emoji: string | null;
  color: string | null;
  externalUrl: string | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room: string | null;
  isCompletedToday: boolean;
  subject: {
    id: string;
    name: string;
    emoji: string;
    color: string;
    teacherName: string | null;
    defaultRoom: string | null;
  } | null;
}

export interface GuidedTodayOverview {
  context: CohortContext;
  todayFormatted: string;
  announcements: GuidedAnnouncementItem[];
  nextMission: GuidedTaskItem | null;
  weeklyProgress: WeeklyProgressSummary;
  rescuePlan: RescuePlanItem<GuidedTaskItem>[];
  todayTasks: GuidedTaskItem[];
  weekTasks: GuidedTaskItem[];
  completedTasks: GuidedTaskItem[];
  todayClasses: GuidedScheduleBlockItem[];
  currentOrNextClass: GuidedScheduleBlockItem | null;
  isHappeningNow: boolean;
  subjects: Array<{
    id: string;
    name: string;
    emoji: string;
    color: string;
    cohortId: string | null;
    teacherName: string | null;
    defaultRoom: string | null;
  }>;
}

export interface CohortManagementData {
  cohort: {
    id: string;
    name: string;
    description: string | null;
    inviteCode: string;
    createdById: string;
  };
  myRole: CohortRole;
  members: Array<{
    id: string;
    userId: string;
    role: CohortRole;
    joinedAt: Date;
    user: {
      id: string;
      name: string;
      email?: string;
      uiMode: string;
    };
  }>;
  announcements: GuidedAnnouncementItem[];
  subjects: Array<{
    id: string;
    name: string;
    emoji: string;
    color: string;
    teacherName: string | null;
    defaultRoom: string | null;
  }>;
  scheduleBlocks: Array<{
    id: string;
    subjectId: string | null;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    room: string | null;
    externalUrl: string | null;
    subject: {
      id: string;
      name: string;
      emoji: string;
      color: string;
    } | null;
  }>;
  tasks: Array<{
    id: string;
    subjectId: string;
    title: string;
    type: string;
    dueDate: Date;
    dueTime: string;
    description: string;
    stepsJson: string;
    estimatedMinutes: number | null;
    subject: {
      id: string;
      name: string;
      emoji: string;
      color: string;
    };
  }>;
}

async function resolveUserId(explicitUserId?: string): Promise<string | null> {
  if (explicitUserId) return explicitUserId;
  const user = await getCurrentUser();
  return user?.id ?? null;
}

function normalizeUiMode(raw: string | null | undefined): UiMode {
  return raw === "SIMPLE" ? "SIMPLE" : "FULL";
}

function normalizeCohortRole(raw: string | null | undefined): CohortRole {
  if (raw === "MONITOR" || raw === "CO_MONITOR") return raw;
  return "STUDENT";
}

function getCalendarDayTs(dateInput: Date | string): number {
  const parts = extractCalendarDateParts(dateInput);
  if (!parts) return Number.MAX_SAFE_INTEGER;
  return Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0);
}

/**
 * Obtiene el contexto de cohorte y modo de interfaz (SIMPLE | FULL) para el estudiante.
 */
export async function getCohortContextForUser(
  explicitUserId?: string
): Promise<CohortContext | null> {
  const userId = await resolveUserId(explicitUserId);
  if (!userId) return null;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      uiMode: true,
      activeCohortId: true,
      cohortMemberships: {
        orderBy: { joinedAt: "asc" },
        include: {
          cohort: {
            include: {
              _count: { select: { members: true } },
            },
          },
        },
      },
    },
  });

  if (!user) return null;

  const memberships: CohortMembershipSummary[] = user.cohortMemberships.map((m) => ({
    cohortId: m.cohort.id,
    cohortName: m.cohort.name,
    description: m.cohort.description,
    inviteCode: m.cohort.inviteCode,
    role: normalizeCohortRole(m.role),
    createdById: m.cohort.createdById,
    memberCount: m.cohort._count.members,
  }));

  const activeCohort =
    (user.activeCohortId
      ? memberships.find((m) => m.cohortId === user.activeCohortId)
      : undefined) ??
    memberships[0] ??
    null;

  return {
    userId: user.id,
    userName: user.name,
    uiMode: normalizeUiMode(user.uiMode),
    activeCohort,
    memberships,
  };
}

/**
 * Resumen guiado "Hoy" para Modo Sencillo: fusiona materias, horarios y entregas
 * oficiales del Grupo de Carrera con el progreso 100% privado de cada estudiante.
 */
export async function getGuidedTodayOverview(
  explicitUserId?: string
): Promise<GuidedTodayOverview | null> {
  const context = await getCohortContextForUser(explicitUserId);
  if (!context) return null;

  const { userId, activeCohort } = context;
  const cohortId = activeCohort?.cohortId ?? null;

  const now = new Date();
  let dayOfWeek = now.getDay();
  if (dayOfWeek === 0) dayOfWeek = 7;
  const todayStr = getLocalIsoDate(now);
  const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(
    now.getMinutes()
  ).padStart(2, "0")}`;

  const subjectScope = cohortId
    ? { OR: [{ userId }, { cohortId }] }
    : { userId };

  const scheduleScope = cohortId
    ? { dayOfWeek, OR: [{ userId }, { cohortId }] }
    : { dayOfWeek, userId };

  const taskScope = cohortId
    ? { OR: [{ cohortId }, { cohortId: null, subject: { userId } }] }
    : { cohortId: null, subject: { userId } };

  const [subjects, todaySchedulesRaw, tasksRaw, announcementsRaw] = await Promise.all([
    prisma.subject.findMany({
      where: subjectScope,
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        emoji: true,
        color: true,
        cohortId: true,
        teacherName: true,
        defaultRoom: true,
      },
    }),
    prisma.scheduleBlock.findMany({
      where: scheduleScope,
      orderBy: { startTime: "asc" },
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
    prisma.taskAssignment.findMany({
      where: taskScope,
      orderBy: { dueDate: "asc" },
      include: {
        subject: {
          select: { id: true, name: true, emoji: true, color: true },
        },
        studentProgress: {
          where: { userId },
          take: 1,
        },
      },
    }),
    cohortId
      ? prisma.cohortAnnouncement.findMany({
          where: { cohortId },
          orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
          take: 5,
          include: {
            author: { select: { name: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  const todayClasses: GuidedScheduleBlockItem[] = todaySchedulesRaw.map((b) => ({
    id: b.id,
    cohortId: b.cohortId,
    subjectId: b.subjectId,
    blockType: b.blockType,
    customTitle: b.customTitle,
    emoji: b.emoji,
    color: b.color,
    externalUrl: b.externalUrl,
    dayOfWeek: b.dayOfWeek,
    startTime: b.startTime,
    endTime: b.endTime,
    room: b.room,
    isCompletedToday:
      b.lastCompletedDate === todayStr || (b.habitLogs && b.habitLogs.length > 0),
    subject: b.subject,
  }));

  let currentOrNextClass =
    todayClasses.find((s) => s.startTime <= currentTime && s.endTime >= currentTime) ??
    null;
  let isHappeningNow = Boolean(currentOrNextClass);
  if (!currentOrNextClass) {
    currentOrNextClass = todayClasses.find((s) => s.startTime > currentTime) ?? null;
    isHappeningNow = false;
  }

  const mergedTasks: GuidedTaskItem[] = tasksRaw.map((t) => {
    const progress = t.studentProgress[0];
    const isShared = Boolean(t.cohortId);
    const isCompleted = isShared
      ? Boolean(progress?.isCompleted)
      : progress
        ? progress.isCompleted
        : t.isCompleted;
    const completedStepIds = parseCompletedStepIds(progress?.completedStepsJson);

    return {
      id: t.id,
      cohortId: t.cohortId,
      subjectId: t.subjectId,
      title: t.title,
      type: t.type,
      dueDate: t.dueDate,
      dueTime: t.dueTime,
      description: t.description,
      resourcesJson: t.resourcesJson,
      stepsJson: t.stepsJson,
      steps: parseTaskSteps(t.stepsJson),
      completedStepIds,
      estimatedMinutes: t.estimatedMinutes,
      isCompleted,
      isShared,
      guideNoteId: isShared ? null : t.guideNoteId,
      subject: t.subject,
    };
  });

  const todayTs = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const weekEndTs = todayTs + 7 * 24 * 60 * 60 * 1000;

  const todayTasks = mergedTasks.filter(
    (t) => !t.isCompleted && getCalendarDayTs(t.dueDate) === todayTs
  );
  const weekTasks = mergedTasks.filter((t) => {
    if (t.isCompleted) return false;
    const ts = getCalendarDayTs(t.dueDate);
    return ts > todayTs && ts <= weekEndTs;
  });
  const completedTasks = mergedTasks.filter((t) => t.isCompleted);

  const nextMission = pickNextUrgentMission(mergedTasks, now);
  const weeklyProgress = computeWeeklyProgress(mergedTasks, now);
  const rescuePlan = buildRescuePlan(mergedTasks, now);

  const announcements: GuidedAnnouncementItem[] = announcementsRaw.map((a) => ({
    id: a.id,
    title: a.title,
    body: a.body,
    isPinned: a.isPinned,
    createdAt: a.createdAt,
    authorName: a.author.name,
  }));

  return {
    context,
    todayFormatted: formatDateFull(now),
    announcements,
    nextMission,
    weeklyProgress,
    rescuePlan,
    todayTasks,
    weekTasks,
    completedTasks,
    todayClasses,
    currentOrNextClass,
    isHappeningNow,
    subjects,
  };
}

/**
 * Datos completos de administración para Monitor / Co-Monitores de un Grupo de Carrera.
 */
export async function getCohortManagementData(
  cohortId?: string,
  explicitUserId?: string
): Promise<CohortManagementData | null> {
  const context = await getCohortContextForUser(explicitUserId);
  if (!context) return null;

  const targetCohortId = cohortId ?? context.activeCohort?.cohortId;
  if (!targetCohortId) return null;

  const membership = context.memberships.find((m) => m.cohortId === targetCohortId);
  if (!membership) return null;

  const isLeader = membership.role === "MONITOR" || membership.role === "CO_MONITOR";

  const [cohort, members, announcements, subjects, scheduleBlocks, tasks] =
    await Promise.all([
      prisma.cohortGroup.findUnique({
        where: { id: targetCohortId },
        select: {
          id: true,
          name: true,
          description: true,
          inviteCode: true,
          createdById: true,
        },
      }),
      prisma.cohortMember.findMany({
        where: { cohortId: targetCohortId },
        orderBy: [{ joinedAt: "asc" }],
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: isLeader,
              uiMode: true,
            },
          },
        },
      }),
      prisma.cohortAnnouncement.findMany({
        where: { cohortId: targetCohortId },
        orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
        take: 20,
        include: {
          author: { select: { name: true } },
        },
      }),
      prisma.subject.findMany({
        where: { cohortId: targetCohortId },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          emoji: true,
          color: true,
          teacherName: true,
          defaultRoom: true,
        },
      }),
      prisma.scheduleBlock.findMany({
        where: { cohortId: targetCohortId },
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        select: {
          id: true,
          subjectId: true,
          dayOfWeek: true,
          startTime: true,
          endTime: true,
          room: true,
          externalUrl: true,
          subject: {
            select: { id: true, name: true, emoji: true, color: true },
          },
        },
      }),
      prisma.taskAssignment.findMany({
        where: { cohortId: targetCohortId },
        orderBy: { dueDate: "asc" },
        select: {
          id: true,
          subjectId: true,
          title: true,
          type: true,
          dueDate: true,
          dueTime: true,
          description: true,
          stepsJson: true,
          estimatedMinutes: true,
          subject: {
            select: { id: true, name: true, emoji: true, color: true },
          },
        },
      }),
    ]);

  if (!cohort) return null;

  return {
    cohort,
    myRole: membership.role,
    members: members.map((m) => ({
      id: m.id,
      userId: m.userId,
      role: normalizeCohortRole(m.role),
      joinedAt: m.joinedAt,
      user: isLeader
        ? {
            id: m.user.id,
            name: m.user.name,
            email: m.user.email,
            uiMode: m.user.uiMode,
          }
        : {
            id: m.user.id,
            name: m.user.name,
            uiMode: m.user.uiMode,
          },
    })),
    announcements: announcements.map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      isPinned: a.isPinned,
      createdAt: a.createdAt,
      authorName: a.author.name,
    })),
    subjects,
    scheduleBlocks,
    tasks,
  };
}
