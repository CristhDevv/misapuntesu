"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  buildFallbackQuizForConcept,
  computeNextSpacedReview,
  DailyDoseDeliveryMode,
  DailyDoseItemView,
  DailyDoseSummaryView,
  DEFAULT_DOSE_SLOTS_ONCE,
  DEFAULT_DOSE_SLOTS_THREE,
  getBogotaDateIso,
  isNonStudyableAnecdote,
  parseDoseQuickQuiz,
  parseDoseSlots,
  updateStreakCounter,
} from "@/lib/daily-dose";
import {
  deriveTopicMasteryFromConcepts,
  normalizeTopicMastery,
  parseStudyConcepts,
  parseUnderstoodConceptIds,
  StudyConceptItem,
  toggleUnderstoodConceptId,
} from "@/lib/study-plan";
import { getPublicVapidKey, isWebPushConfigured } from "@/lib/web-push";
import { applyCombatOutcomeToHero, type CombatRpgOutcome } from "@/lib/rpg/server-state";

type ActionResponse<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: string };

function safeRevalidate(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Safe outside HTTP request lifecycle
  }
}

async function getUserAccessibleSubjectIds(userId: string): Promise<string[]> {
  const memberships = await prisma.cohortMember.findMany({
    where: { userId },
    select: { cohortId: true },
  });
  const cohortIds = memberships.map((m) => m.cohortId);
  const subjects = await prisma.subject.findMany({
    where:
      cohortIds.length > 0
        ? { OR: [{ userId }, { cohortId: { in: cohortIds } }] }
        : { userId },
    select: { id: true },
  });
  return subjects.map((s) => s.id);
}

function mapDoseRowToView(row: {
  id: string;
  dateIso: string;
  slotIndex: number;
  kind: string;
  topicId: string;
  subjectId: string;
  conceptId: string;
  title: string;
  plainExplanation: string;
  everydayExample: string;
  technicalDefinition: string;
  quickQuizJson: string;
  status: string;
  wasCorrect: boolean | null;
}): DailyDoseItemView {
  return {
    id: row.id,
    dateIso: row.dateIso,
    slotIndex: row.slotIndex,
    kind: row.kind === "REVIEW" ? "REVIEW" : "NEW",
    topicId: row.topicId,
    subjectId: row.subjectId,
    conceptId: row.conceptId,
    title: row.title,
    plainExplanation: row.plainExplanation,
    everydayExample: row.everydayExample,
    technicalDefinition:
      row.technicalDefinition ||
      `${row.title}: concepto académico fundamental aplicado a tus actividades universitarias.`,
    quickQuiz: parseDoseQuickQuiz(row.quickQuizJson, {
      title: row.title,
      plainExplanation: row.plainExplanation,
      everydayExample: row.everydayExample,
    }),
    status:
      row.status === "COMPLETED"
        ? "COMPLETED"
        : row.status === "RETRY_TOMORROW"
          ? "RETRY_TOMORROW"
          : "PENDING",
    wasCorrect: row.wasCorrect,
  };
}

export async function getOrBuildDailyDoseForUser(
  explicitUserId?: string,
  explicitDateIso?: string
): Promise<DailyDoseSummaryView | null> {
  const userId = explicitUserId || (await getCurrentUser())?.id;
  if (!userId) return null;

  const dateIso = explicitDateIso || getBogotaDateIso();

  const pref = await prisma.dailyDosePreference.upsert({
    where: { userId },
    update: {},
    create: {
      userId,
      enabled: true,
      newPerDay: 3,
      reviewsPerDay: 2,
      deliveryMode: "THREE_TIMES_DAY",
      slotsJson: JSON.stringify(DEFAULT_DOSE_SLOTS_THREE),
      timezone: "America/Bogota",
    },
  });

  const existingItems = await prisma.dailyConceptDoseItem.findMany({
    where: { userId, dateIso },
    orderBy: [{ slotIndex: "asc" }, { createdAt: "asc" }],
  });

  const existingKeys = new Set(
    existingItems.map((i) => `${i.topicId}:${i.conceptId}`)
  );
  let nextSlotIndex =
    existingItems.length > 0
      ? Math.max(...existingItems.map((i) => i.slotIndex)) + 1
      : 0;

  const existingNewCount = existingItems.filter((i) => i.kind === "NEW").length;
  const existingReviewCount = existingItems.filter((i) => i.kind === "REVIEW").length;

  const neededNew = Math.max(0, pref.newPerDay - existingNewCount);
  const neededReviews = Math.max(0, pref.reviewsPerDay - existingReviewCount);

  if (neededNew > 0 || neededReviews > 0) {
    const subjectIds = await getUserAccessibleSubjectIds(userId);
    const toCreate: Array<{
      userId: string;
      dateIso: string;
      slotIndex: number;
      kind: string;
      topicId: string;
      subjectId: string;
      conceptId: string;
      title: string;
      plainExplanation: string;
      everydayExample: string;
      technicalDefinition: string;
      quickQuizJson: string;
      status: string;
    }> = [];

    // 1. Repasos espaciados vencidos (<= hoy)
    if (neededReviews > 0) {
      const dueMemories = await prisma.conceptMemoryState.findMany({
        where: {
          userId,
          nextReviewDate: { lte: dateIso },
          ...(subjectIds.length > 0 ? { subjectId: { in: subjectIds } } : {}),
        },
        orderBy: [{ nextReviewDate: "asc" }, { masteryStage: "asc" }],
        take: neededReviews + 5,
      });

      let addedReviews = 0;
      for (const mem of dueMemories) {
        if (addedReviews >= neededReviews) break;
        const key = `${mem.topicId}:${mem.conceptId}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);

        const quiz = parseDoseQuickQuiz(mem.quickQuizJson, {
          title: mem.title,
          plainExplanation: mem.plainExplanation,
          everydayExample: mem.everydayExample,
        });

        toCreate.push({
          userId,
          dateIso,
          slotIndex: Math.max(3, nextSlotIndex++),
          kind: "REVIEW",
          topicId: mem.topicId,
          subjectId: mem.subjectId,
          conceptId: mem.conceptId,
          title: mem.title,
          plainExplanation: mem.plainExplanation,
          everydayExample: mem.everydayExample,
          technicalDefinition:
            mem.technicalDefinition ||
            `${mem.title}: concepto clave repasado dentro de tu plan académico.`,
          quickQuizJson: JSON.stringify(quiz),
          status: "PENDING",
        });
        addedReviews += 1;
      }
    }

    // 2. Hasta 3 conceptos nuevos priorizando tareas más cercanas
    if (neededNew > 0 && subjectIds.length > 0) {
      const [memories, topics] = await Promise.all([
        prisma.conceptMemoryState.findMany({
          where: { userId },
          select: { topicId: true, conceptId: true },
        }),
        prisma.studyTopic.findMany({
          where: { subjectId: { in: subjectIds } },
          orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
          include: {
            subject: { select: { name: true } },
            taskLinks: {
              include: {
                task: {
                  select: { dueDate: true, dueAtUtc: true, isCompleted: true },
                },
              },
            },
          },
        }),
      ]);

      const seenMemoryKeys = new Set(
        memories.map((m) => `${m.topicId}:${m.conceptId}`)
      );

      // Ordenar temas: primero los vinculados a tareas pendientes próximas
      const sortedTopics = [...topics].sort((a, b) => {
        const aSoon = a.taskLinks
          .filter((l) => !l.task.isCompleted)
          .map((l) => (l.task.dueAtUtc ?? l.task.dueDate).getTime())
          .sort((x, y) => x - y)[0];
        const bSoon = b.taskLinks
          .filter((l) => !l.task.isCompleted)
          .map((l) => (l.task.dueAtUtc ?? l.task.dueDate).getTime())
          .sort((x, y) => x - y)[0];
        if (aSoon !== undefined && bSoon !== undefined) return aSoon - bSoon;
        if (aSoon !== undefined) return -1;
        if (bSoon !== undefined) return 1;
        return a.orderIndex - b.orderIndex;
      });

      let addedNew = 0;
      for (const topic of sortedTopics) {
        if (addedNew >= neededNew) break;
        if (isNonStudyableAnecdote(topic.title, topic.description)) continue;
        const concepts = parseStudyConcepts(topic.conceptsJson);
        for (const concept of concepts) {
          if (addedNew >= neededNew) break;
          if (isNonStudyableAnecdote(concept.title, concept.plainExplanation)) continue;
          const key = `${topic.id}:${concept.id}`;
          if (seenMemoryKeys.has(key) || existingKeys.has(key)) continue;
          existingKeys.add(key);

          const quiz =
            concept.quickQuiz ??
            buildFallbackQuizForConcept({
              title: concept.title,
              plainExplanation: concept.plainExplanation,
              everydayExample: concept.everydayExample,
            });

          const techDef =
            concept.technicalDefinition?.trim() ||
            `${concept.title}: categoría o procedimiento técnico propio de ${topic.subject.name}.`;

          toCreate.push({
            userId,
            dateIso,
            slotIndex: addedNew,
            kind: "NEW",
            topicId: topic.id,
            subjectId: topic.subjectId,
            conceptId: concept.id,
            title: concept.title,
            plainExplanation: concept.plainExplanation,
            everydayExample: concept.everydayExample,
            technicalDefinition: techDef,
            quickQuizJson: JSON.stringify(quiz),
            status: "PENDING",
          });
          addedNew += 1;
        }
      }
    }

    if (toCreate.length > 0) {
      await prisma.dailyConceptDoseItem.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
    }
  }

  const [finalItems, activeSubsCount] = await Promise.all([
    prisma.dailyConceptDoseItem.findMany({
      where: { userId, dateIso },
      orderBy: [{ slotIndex: "asc" }, { createdAt: "asc" }],
    }),
    prisma.pushSubscription.count({
      where: { userId, isActive: true },
    }),
  ]);

  const items = finalItems.map(mapDoseRowToView);
  const completedCount = items.filter((i) => i.status === "COMPLETED").length;
  const newItems = items.filter((i) => i.kind === "NEW");
  const newCompletedCount = newItems.filter((i) => i.status === "COMPLETED").length;
  const reviewCompletedCount = items.filter(
    (i) => i.kind === "REVIEW" && i.status === "COMPLETED"
  ).length;
  const deliveryMode: DailyDoseDeliveryMode =
    pref.deliveryMode === "ONCE_DAILY" ? "ONCE_DAILY" : "THREE_TIMES_DAY";

  return {
    dateIso,
    enabled: pref.enabled,
    newPerDay: pref.newPerDay,
    reviewsPerDay: pref.reviewsPerDay,
    deliveryMode,
    slots: parseDoseSlots(pref.slotsJson, deliveryMode),
    currentStreak: pref.currentStreak,
    longestStreak: pref.longestStreak,
    streakShields: pref.streakShields,
    completedCount,
    newCompletedCount,
    newTargetCount: newItems.length > 0 ? newItems.length : pref.newPerDay,
    reviewCompletedCount,
    items,
    hasPushSubscription: activeSubsCount > 0,
    pushConfigured: isWebPushConfigured(),
    vapidPublicKey: getPublicVapidKey(),
  };
}

export async function submitDailyDoseAnswerAction(
  doseItemId: string,
  selectedOptionId: string,
  explicitUserId?: string,
  responseTimeMs?: number
): Promise<
  ActionResponse<{
    wasCorrect: boolean;
    explanation: string;
    nextReviewDate: string;
    masteryStage: number;
    currentStreak: number;
    usedShield: boolean;
    rpg: CombatRpgOutcome;
  }>
> {
  try {
    const userId = explicitUserId || (await getCurrentUser())?.id;
    if (!userId) return { success: false, error: "Debes iniciar sesión." };

    const item = await prisma.dailyConceptDoseItem.findUnique({
      where: { id: doseItemId },
    });
    if (!item || item.userId !== userId) {
      return { success: false, error: "Píldora no encontrada." };
    }

    const quiz = parseDoseQuickQuiz(item.quickQuizJson, {
      title: item.title,
      plainExplanation: item.plainExplanation,
      everydayExample: item.everydayExample,
    });
    const wasCorrect = selectedOptionId.trim() === quiz.correctOptionId;

    const existingMem = await prisma.conceptMemoryState.findUnique({
      where: {
        userId_topicId_conceptId: {
          userId,
          topicId: item.topicId,
          conceptId: item.conceptId,
        },
      },
    });

    const schedule = computeNextSpacedReview({
      currentStage: existingMem?.masteryStage ?? 0,
      wasCorrect,
      dateIso: item.dateIso,
    });

    await prisma.conceptMemoryState.upsert({
      where: {
        userId_topicId_conceptId: {
          userId,
          topicId: item.topicId,
          conceptId: item.conceptId,
        },
      },
      create: {
        userId,
        topicId: item.topicId,
        subjectId: item.subjectId,
        conceptId: item.conceptId,
        title: item.title,
        plainExplanation: item.plainExplanation,
        everydayExample: item.everydayExample,
        technicalDefinition: item.technicalDefinition,
        quickQuizJson: item.quickQuizJson,
        masteryStage: schedule.masteryStage,
        intervalDays: schedule.intervalDays,
        repetitions: 1,
        correctCount: wasCorrect ? 1 : 0,
        wrongCount: wasCorrect ? 0 : 1,
        nextReviewDate: schedule.nextReviewDate,
        lastReviewedAt: new Date(),
      },
      update: {
        masteryStage: schedule.masteryStage,
        intervalDays: schedule.intervalDays,
        repetitions: { increment: 1 },
        ...(wasCorrect
          ? { correctCount: { increment: 1 } }
          : { wrongCount: { increment: 1 } }),
        nextReviewDate: schedule.nextReviewDate,
        lastReviewedAt: new Date(),
      },
    });

    await prisma.dailyConceptDoseItem.update({
      where: { id: item.id },
      data: {
        status: wasCorrect ? "COMPLETED" : "RETRY_TOMORROW",
        wasCorrect,
        completedAt: new Date(),
      },
    });

    // Si acertó, sincronizar "Lo entiendo" en StudentTopicProgress del Temario
    if (wasCorrect) {
      const topic = await prisma.studyTopic.findUnique({
        where: { id: item.topicId },
        select: { id: true, conceptsJson: true },
      });
      if (topic) {
        const prevProg = await prisma.studentTopicProgress.findUnique({
          where: { userId_topicId: { userId, topicId: topic.id } },
          select: { masteryStatus: true, understoodConceptIdsJson: true },
        });
        const nextIds = toggleUnderstoodConceptId(
          parseUnderstoodConceptIds(prevProg?.understoodConceptIdsJson),
          item.conceptId,
          true
        );
        const concepts: StudyConceptItem[] = parseStudyConcepts(topic.conceptsJson);
        const nextMastery = deriveTopicMasteryFromConcepts(
          concepts,
          nextIds,
          normalizeTopicMastery(prevProg?.masteryStatus)
        );
        await prisma.studentTopicProgress.upsert({
          where: { userId_topicId: { userId, topicId: topic.id } },
          create: {
            userId,
            topicId: topic.id,
            understoodConceptIdsJson: JSON.stringify(nextIds),
            masteryStatus: nextMastery,
          },
          update: {
            understoodConceptIdsJson: JSON.stringify(nextIds),
            masteryStatus: nextMastery,
          },
        });
      }
    }

    // Actualizar racha diaria
    const pref = await prisma.dailyDosePreference.findUnique({
      where: { userId },
    });
    let currentStreak = pref?.currentStreak ?? 0;
    let usedShield = false;
    if (pref && wasCorrect) {
      const streakUpdate = updateStreakCounter({
        currentStreak: pref.currentStreak,
        longestStreak: pref.longestStreak,
        streakShields: pref.streakShields,
        lastCompletedDateIso: pref.lastCompletedDateIso,
        todayIso: item.dateIso,
      });
      currentStreak = streakUpdate.currentStreak;
      usedShield = streakUpdate.usedShield;
      await prisma.dailyDosePreference.update({
        where: { userId },
        data: {
          currentStreak: streakUpdate.currentStreak,
          longestStreak: streakUpdate.longestStreak,
          streakShields: streakUpdate.streakShields,
          lastCompletedDateIso: streakUpdate.lastCompletedDateIso,
        },
      });
    }

    const rpg = await applyCombatOutcomeToHero({
      userId,
      dateIso: item.dateIso,
      wasCorrect,
      kind: item.kind === "REVIEW" ? "REVIEW" : "NEW",
      responseTimeMs,
    });

    safeRevalidate("/");
    safeRevalidate("/dosis");
    safeRevalidate(`/subjects/${item.subjectId}`);

    return {
      success: true,
      data: {
        wasCorrect,
        explanation: quiz.explanation,
        nextReviewDate: schedule.nextReviewDate,
        masteryStage: schedule.masteryStage,
        currentStreak,
        usedShield,
        rpg,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateDailyDosePreferenceAction(input: {
  enabled?: boolean;
  deliveryMode?: DailyDoseDeliveryMode;
  slots?: string[];
}): Promise<ActionResponse<boolean>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Debes iniciar sesión." };

    const deliveryMode: DailyDoseDeliveryMode =
      input.deliveryMode === "ONCE_DAILY" ? "ONCE_DAILY" : "THREE_TIMES_DAY";
    const slots =
      Array.isArray(input.slots) && input.slots.length > 0
        ? input.slots.slice(0, 3)
        : deliveryMode === "ONCE_DAILY"
          ? [...DEFAULT_DOSE_SLOTS_ONCE]
          : [...DEFAULT_DOSE_SLOTS_THREE];

    await prisma.dailyDosePreference.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        enabled: input.enabled ?? true,
        deliveryMode,
        slotsJson: JSON.stringify(slots),
      },
      update: {
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.deliveryMode !== undefined ? { deliveryMode } : {}),
        ...(input.deliveryMode !== undefined || input.slots !== undefined
          ? { slotsJson: JSON.stringify(slots) }
          : {}),
      },
    });

    safeRevalidate("/");
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}
