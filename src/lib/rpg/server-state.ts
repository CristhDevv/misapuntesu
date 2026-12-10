import { prisma } from "@/lib/prisma";
import {
  DAILY_QUEST_TEMPLATES,
  HERO_CLASSES,
  HeroClassId,
  HunterRank,
  RelicItemDef,
  RpgRarity,
  WEEKLY_BOSS_CATALOG,
} from "@/lib/rpg/catalog";
import {
  computeCombatReward,
  computeLevelFromTotalXp,
  computeTitlesForLevel,
  ConceptMasteryTier,
  getBogotaWeekStartIso,
  getConceptMasteryTier,
  parseUnlockedTitles,
  pickWeeklyBossForWeek,
  rollChestLoot,
} from "@/lib/rpg/engine";
import { getBogotaDateIso, isNonStudyableAnecdote } from "@/lib/daily-dose";
import { parseStudyConcepts } from "@/lib/study-plan";

export interface CombatRpgOutcome {
  xpEarned: number;
  creditsEarned: number;
  bossDamage: number;
  isCritical: boolean;
  isSpeedCrit: boolean;
  nextCombo: number;
  comboMultiplier: number;
  leveledUp: boolean;
  newLevel: number;
  newRank: HunterRank;
  bossDefeatedNow: boolean;
}

export interface LootDropResult {
  relic: RelicItemDef;
  bonusCredits: number;
  bonusXp: number;
  leveledUp: boolean;
  newLevel: number;
  newRank: HunterRank;
  unlockedTitle?: string;
  isDuplicate: boolean;
}

export interface HeroProfileView {
  heroClass: string;
  selectedTitle: string;
  unlockedTitles: string[];
  level: number;
  totalXp: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
  rank: HunterRank;
  credits: number;
  comboCount: number;
  bestCombo: number;
  doubleXpActive: boolean;
  equippedWeaponId: string | null;
  equippedAmuletId: string | null;
  equippedCloakId: string | null;
  equippedCompanionId: string | null;
  canClaimDailyChest: boolean;
  dailyChestClaimedToday: boolean;
}

export interface WeeklyBossView {
  weekIso: string;
  bossKey: string;
  bossName: string;
  subtitle: string;
  lore: string;
  imageUrl: string;
  maxHp: number;
  currentHp: number;
  totalDamageDealt: number;
  hpPercent: number;
  isDefeated: boolean;
  rewardClaimed: boolean;
  rewardTitle: string;
}

export interface DailyQuestView {
  id: string;
  questKey: string;
  title: string;
  progress: number;
  target: number;
  rewardXp: number;
  rewardCredits: number;
  claimed: boolean;
}

export interface HeroInventoryView {
  id: string;
  itemKey: string;
  slot: string;
  rarity: RpgRarity;
  quantity: number;
}

export interface SubjectMasterySummary {
  subjectId: string;
  subjectName: string;
  emoji: string;
  color: string;
  totalConcepts: number;
  masteredConcepts: number;
  inProgressConcepts: number;
  masteryPct: number;
  subjectLevel: number;
}

export interface GrimoireConceptItem {
  topicId: string;
  topicTitle: string;
  subjectId: string;
  subjectName: string;
  subjectEmoji: string;
  conceptId: string;
  title: string;
  plainExplanation: string;
  technicalDefinition: string;
  everydayExample: string;
  masteryStage: number;
  tier: ConceptMasteryTier;
  nextReviewDate: string | null;
}

export async function ensureHeroStateForUser(
  userId: string,
  dateIso: string = getBogotaDateIso()
) {
  const weekIso = getBogotaWeekStartIso(dateIso);
  const bossDef = pickWeeklyBossForWeek(weekIso);

  const [hero, boss] = await Promise.all([
    prisma.heroProfile.upsert({
      where: { userId },
      create: {
        userId,
        heroClass: "",
        selectedTitle: "Cazador Novato",
        unlockedTitlesJson: JSON.stringify(["Cazador Novato"]),
        level: 1,
        totalXp: 0,
        credits: 50,
      },
      update: {},
    }),
    prisma.weeklyBossEncounter.upsert({
      where: { userId_weekIso: { userId, weekIso } },
      create: {
        userId,
        weekIso,
        bossKey: bossDef.bossKey,
        bossName: bossDef.name,
        maxHp: bossDef.maxHp,
        currentHp: bossDef.maxHp,
        totalDamageDealt: 0,
      },
      update: {},
    }),
  ]);

  await prisma.dailyQuestProgress.createMany({
    data: DAILY_QUEST_TEMPLATES.map((q) => ({
      userId,
      dateIso,
      questKey: q.questKey,
      progress: 0,
      target: q.target,
      rewardXp: q.rewardXp,
      rewardCredits: q.rewardCredits,
      claimed: false,
    })),
    skipDuplicates: true,
  });

  const quests = await prisma.dailyQuestProgress.findMany({
    where: { userId, dateIso },
    orderBy: { questKey: "asc" },
  });

  return { hero, boss, quests, weekIso, bossDef };
}

export async function applyCombatOutcomeToHero(input: {
  userId: string;
  dateIso: string;
  wasCorrect: boolean;
  kind: "NEW" | "REVIEW";
  responseTimeMs?: number;
}): Promise<CombatRpgOutcome> {
  const { hero, boss } = await ensureHeroStateForUser(input.userId, input.dateIso);

  const equippedKeys = [
    hero.equippedWeaponId,
    hero.equippedAmuletId,
    hero.equippedCloakId,
    hero.equippedCompanionId,
  ];
  const doubleXpActive = hero.doubleXpUntilDateIso === input.dateIso;

  const reward = computeCombatReward({
    wasCorrect: input.wasCorrect,
    responseTimeMs: input.responseTimeMs,
    kind: input.kind,
    currentCombo: hero.comboCount,
    heroClass: hero.heroClass,
    equippedKeys,
    doubleXpActive,
  });

  const prevLevelInfo = computeLevelFromTotalXp(hero.totalXp);
  const nextTotalXp = hero.totalXp + reward.xpEarned;
  const nextLevelInfo = computeLevelFromTotalXp(nextTotalXp);
  const leveledUp = nextLevelInfo.level > prevLevelInfo.level;

  const existingTitles = parseUnlockedTitles(hero.unlockedTitlesJson);
  const updatedTitles = computeTitlesForLevel(nextLevelInfo.level, existingTitles);

  await prisma.heroProfile.update({
    where: { id: hero.id },
    data: {
      totalXp: nextTotalXp,
      level: nextLevelInfo.level,
      credits: { increment: reward.creditsEarned },
      comboCount: reward.nextCombo,
      bestCombo: Math.max(hero.bestCombo, reward.nextCombo),
      unlockedTitlesJson: JSON.stringify(updatedTitles),
    },
  });

  let bossDefeatedNow = false;
  if (reward.bossDamage > 0) {
    const prevHp = boss.currentHp;
    const nextHp = Math.max(0, prevHp - reward.bossDamage);
    bossDefeatedNow = prevHp > 0 && nextHp === 0;
    await prisma.weeklyBossEncounter.update({
      where: { id: boss.id },
      data: {
        currentHp: nextHp,
        totalDamageDealt: { increment: reward.bossDamage },
        ...(bossDefeatedNow && !boss.defeatedAt ? { defeatedAt: new Date() } : {}),
      },
    });
  }

  // Actualizar misiones diarias
  if (input.wasCorrect) {
    const completedToday = await prisma.dailyConceptDoseItem.count({
      where: { userId: input.userId, dateIso: input.dateIso, status: "COMPLETED" },
    });

    const todayQuests = await prisma.dailyQuestProgress.findMany({
      where: { userId: input.userId, dateIso: input.dateIso },
    });

    for (const q of todayQuests) {
      let nextProg = q.progress;
      if (q.questKey === "FINISH_3_ENCOUNTERS") {
        nextProg = Math.min(q.target, completedToday);
      } else if (q.questKey === "COMBO_3_HITS") {
        nextProg = Math.min(q.target, Math.max(q.progress, reward.nextCombo));
      } else if (q.questKey === "DEAL_350_BOSS_DMG") {
        nextProg = Math.min(q.target, q.progress + reward.bossDamage);
      }
      if (nextProg !== q.progress) {
        await prisma.dailyQuestProgress.update({
          where: { id: q.id },
          data: { progress: nextProg },
        });
      }
    }
  }

  return {
    ...reward,
    leveledUp,
    newLevel: nextLevelInfo.level,
    newRank: nextLevelInfo.rank,
    bossDefeatedNow,
  };
}

export async function getUserSubjectsAndGrimoire(userId: string) {
  const memberships = await prisma.cohortMember.findMany({
    where: { userId },
    select: { cohortId: true },
  });
  const cohortIds = memberships.map((m) => m.cohortId);

  const [subjects, memories] = await Promise.all([
    prisma.subject.findMany({
      where:
        cohortIds.length > 0
          ? { OR: [{ userId }, { cohortId: { in: cohortIds } }] }
          : { userId },
      orderBy: { name: "asc" },
      include: {
        studyTopics: {
          orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
        },
      },
    }),
    prisma.conceptMemoryState.findMany({
      where: { userId },
      select: {
        topicId: true,
        conceptId: true,
        masteryStage: true,
        nextReviewDate: true,
      },
    }),
  ]);

  const memMap = new Map(
    memories.map((m) => [`${m.topicId}:${m.conceptId}`, m])
  );

  const subjectMasteries: SubjectMasterySummary[] = [];
  const grimoire: GrimoireConceptItem[] = [];

  for (const subj of subjects) {
    let totalConcepts = 0;
    let masteredConcepts = 0;
    let inProgressConcepts = 0;

    for (const topic of subj.studyTopics) {
      if (isNonStudyableAnecdote(topic.title, topic.description)) continue;
      const concepts = parseStudyConcepts(topic.conceptsJson);
      for (const c of concepts) {
        if (isNonStudyableAnecdote(c.title, c.plainExplanation)) continue;
        totalConcepts += 1;
        const mem = memMap.get(`${topic.id}:${c.id}`);
        const stage = mem?.masteryStage ?? 0;
        if (stage >= 3) masteredConcepts += 1;
        else if (stage >= 1) inProgressConcepts += 1;

        grimoire.push({
          topicId: topic.id,
          topicTitle: topic.title,
          subjectId: subj.id,
          subjectName: subj.name,
          subjectEmoji: subj.emoji,
          conceptId: c.id,
          title: c.title,
          plainExplanation: c.plainExplanation,
          technicalDefinition:
            c.technicalDefinition ||
            `${c.title}: concepto clave de ${subj.name}.`,
          everydayExample: c.everydayExample || "",
          masteryStage: stage,
          tier: getConceptMasteryTier(stage),
          nextReviewDate: mem?.nextReviewDate ?? null,
        });
      }
    }

    const masteryPct =
      totalConcepts > 0
        ? Math.min(
            100,
            Math.round(((masteredConcepts + inProgressConcepts * 0.5) / totalConcepts) * 100)
          )
        : 0;
    const subjectLevel = Math.max(1, 1 + Math.floor((masteredConcepts * 2 + inProgressConcepts) / 4));

    subjectMasteries.push({
      subjectId: subj.id,
      subjectName: subj.name,
      emoji: subj.emoji,
      color: subj.color,
      totalConcepts,
      masteredConcepts,
      inProgressConcepts,
      masteryPct,
      subjectLevel,
    });
  }

  return { subjectMasteries, grimoire };
}

export async function grantRelicDrop(input: {
  userId: string;
  minRarity: RpgRarity;
  bonusXp: number;
  unlockTitle?: string;
}): Promise<LootDropResult> {
  const { hero } = await ensureHeroStateForUser(input.userId);
  const seed = Date.now() + hero.totalXp * 17 + hero.credits * 13;
  const { relic, bonusCredits } = rollChestLoot(seed, input.minRarity);

  const existingInv = await prisma.heroInventoryItem.findUnique({
    where: { userId_itemKey: { userId: input.userId, itemKey: relic.itemKey } },
  });
  const isDuplicate = Boolean(existingInv);

  await prisma.heroInventoryItem.upsert({
    where: { userId_itemKey: { userId: input.userId, itemKey: relic.itemKey } },
    create: {
      userId: input.userId,
      itemKey: relic.itemKey,
      slot: relic.slot,
      rarity: relic.rarity,
      quantity: 1,
    },
    update: {
      quantity: { increment: 1 },
    },
  });

  const duplicateCompensationCredits = isDuplicate ? 35 : 0;
  const totalCreditsGain = bonusCredits + duplicateCompensationCredits;

  const prevLevel = computeLevelFromTotalXp(hero.totalXp).level;
  const nextTotalXp = hero.totalXp + input.bonusXp;
  const nextLevelInfo = computeLevelFromTotalXp(nextTotalXp);

  const titles = parseUnlockedTitles(hero.unlockedTitlesJson);
  if (input.unlockTitle && !titles.includes(input.unlockTitle)) {
    titles.push(input.unlockTitle);
  }
  const mergedTitles = computeTitlesForLevel(nextLevelInfo.level, titles);

  await prisma.heroProfile.update({
    where: { id: hero.id },
    data: {
      totalXp: nextTotalXp,
      level: nextLevelInfo.level,
      credits: { increment: totalCreditsGain },
      unlockedTitlesJson: JSON.stringify(mergedTitles),
    },
  });

  return {
    relic,
    bonusCredits: totalCreditsGain,
    bonusXp: input.bonusXp,
    leveledUp: nextLevelInfo.level > prevLevel,
    newLevel: nextLevelInfo.level,
    newRank: nextLevelInfo.rank,
    ...(input.unlockTitle ? { unlockedTitle: input.unlockTitle } : {}),
    isDuplicate,
  };
}

export function formatHeroProfileView(
  hero: {
    heroClass: string;
    selectedTitle: string;
    unlockedTitlesJson: string;
    totalXp: number;
    credits: number;
    comboCount: number;
    bestCombo: number;
    doubleXpUntilDateIso: string | null;
    equippedWeaponId: string | null;
    equippedAmuletId: string | null;
    equippedCloakId: string | null;
    equippedCompanionId: string | null;
    lastChestClaimedDateIso: string | null;
  },
  completedTodayCount: number,
  dateIso: string
): HeroProfileView {
  const levelInfo = computeLevelFromTotalXp(hero.totalXp);
  const dailyChestClaimedToday = hero.lastChestClaimedDateIso === dateIso;
  const canClaimDailyChest = completedTodayCount >= 3 && !dailyChestClaimedToday;

  return {
    heroClass:
      hero.heroClass && hero.heroClass in HERO_CLASSES ? (hero.heroClass as HeroClassId) : "",
    selectedTitle: hero.selectedTitle,
    unlockedTitles: parseUnlockedTitles(hero.unlockedTitlesJson),
    level: levelInfo.level,
    totalXp: hero.totalXp,
    currentLevelXp: levelInfo.currentLevelXp,
    nextLevelXp: levelInfo.nextLevelXp,
    progressPct: levelInfo.progressPct,
    rank: levelInfo.rank,
    credits: hero.credits,
    comboCount: hero.comboCount,
    bestCombo: hero.bestCombo,
    doubleXpActive: hero.doubleXpUntilDateIso === dateIso,
    equippedWeaponId: hero.equippedWeaponId,
    equippedAmuletId: hero.equippedAmuletId,
    equippedCloakId: hero.equippedCloakId,
    equippedCompanionId: hero.equippedCompanionId,
    canClaimDailyChest,
    dailyChestClaimedToday,
  };
}

export function formatWeeklyBossView(boss: {
  weekIso: string;
  bossKey: string;
  bossName: string;
  maxHp: number;
  currentHp: number;
  totalDamageDealt: number;
  rewardClaimed: boolean;
}): WeeklyBossView {
  const catalogDef =
    WEEKLY_BOSS_CATALOG.find((b) => b.bossKey === boss.bossKey) ?? WEEKLY_BOSS_CATALOG[0]!;
  return {
    weekIso: boss.weekIso,
    bossKey: boss.bossKey,
    bossName: boss.bossName,
    subtitle: catalogDef.subtitle,
    lore: catalogDef.lore,
    imageUrl: catalogDef.imageUrl,
    maxHp: boss.maxHp,
    currentHp: boss.currentHp,
    totalDamageDealt: boss.totalDamageDealt,
    hpPercent: Math.max(0, Math.min(100, Math.round((boss.currentHp / Math.max(1, boss.maxHp)) * 100))),
    isDefeated: boss.currentHp <= 0,
    rewardClaimed: boss.rewardClaimed,
    rewardTitle: catalogDef.rewardTitle,
  };
}
