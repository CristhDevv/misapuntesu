"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { DailyDoseSummaryView, getBogotaDateIso } from "@/lib/daily-dose";
import {
  DAILY_QUEST_TEMPLATES,
  findRelicByKey,
  findShopItemById,
  HERO_CLASSES,
  HeroClassId,
  RpgRarity,
} from "@/lib/rpg/catalog";
import {
  computeLevelFromTotalXp,
  computeTitlesForLevel,
  parseUnlockedTitles,
} from "@/lib/rpg/engine";
import {
  DailyQuestView,
  ensureHeroStateForUser,
  formatHeroProfileView,
  formatWeeklyBossView,
  getUserSubjectsAndGrimoire,
  grantRelicDrop,
  GrimoireConceptItem,
  HeroInventoryView,
  HeroProfileView,
  LootDropResult,
  SubjectMasterySummary,
  WeeklyBossView,
} from "@/lib/rpg/server-state";
import { getOrBuildDailyDoseForUser } from "@/server/daily-dose-actions";

export interface HeroDashboardData {
  dose: DailyDoseSummaryView;
  hero: HeroProfileView;
  boss: WeeklyBossView;
  quests: DailyQuestView[];
  inventory: HeroInventoryView[];
  subjectMasteries: SubjectMasterySummary[];
  grimoire: GrimoireConceptItem[];
}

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

export async function getHeroDashboardData(
  userId: string
): Promise<HeroDashboardData | null> {
  const dateIso = getBogotaDateIso();
  const [dose, state, invRows, grimoireData] = await Promise.all([
    getOrBuildDailyDoseForUser(userId, dateIso),
    ensureHeroStateForUser(userId, dateIso),
    prisma.heroInventoryItem.findMany({
      where: { userId },
      orderBy: [{ obtainedAt: "desc" }],
    }),
    getUserSubjectsAndGrimoire(userId),
  ]);

  if (!dose) return null;

  const questTitleMap = new Map(DAILY_QUEST_TEMPLATES.map((q) => [q.questKey, q.title]));

  return {
    dose,
    hero: formatHeroProfileView(state.hero, dose.completedCount, dateIso),
    boss: formatWeeklyBossView(state.boss),
    quests: state.quests.map((q) => ({
      id: q.id,
      questKey: q.questKey,
      title: questTitleMap.get(q.questKey) || q.questKey,
      progress: q.progress,
      target: q.target,
      rewardXp: q.rewardXp,
      rewardCredits: q.rewardCredits,
      claimed: q.claimed,
    })),
    inventory: invRows.map((row) => ({
      id: row.id,
      itemKey: row.itemKey,
      slot: row.slot,
      rarity: row.rarity as RpgRarity,
      quantity: row.quantity,
    })),
    subjectMasteries: grimoireData.subjectMasteries,
    grimoire: grimoireData.grimoire,
  };
}

export async function selectHeroClassAction(
  heroClass: HeroClassId,
  explicitUserId?: string
): Promise<ActionResponse<{ heroClass: HeroClassId }>> {
  try {
    const userId = explicitUserId || (await getCurrentUser())?.id;
    if (!userId) return { success: false, error: "Debes iniciar sesión." };
    if (!(heroClass in HERO_CLASSES)) {
      return { success: false, error: "Clase de Cazador no válida." };
    }

    const { hero } = await ensureHeroStateForUser(userId);
    await prisma.heroProfile.update({
      where: { id: hero.id },
      data: { heroClass },
    });

    safeRevalidate("/dosis");
    return { success: true, data: { heroClass } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function equipHeroTitleAction(
  title: string,
  explicitUserId?: string
): Promise<ActionResponse<{ selectedTitle: string }>> {
  try {
    const userId = explicitUserId || (await getCurrentUser())?.id;
    if (!userId) return { success: false, error: "Debes iniciar sesión." };

    const { hero } = await ensureHeroStateForUser(userId);
    const unlocked = parseUnlockedTitles(hero.unlockedTitlesJson);
    if (!unlocked.includes(title)) {
      return { success: false, error: "Aún no has desbloqueado este título." };
    }

    await prisma.heroProfile.update({
      where: { id: hero.id },
      data: { selectedTitle: title },
    });

    safeRevalidate("/dosis");
    return { success: true, data: { selectedTitle: title } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function equipRelicAction(
  itemKey: string,
  explicitUserId?: string
): Promise<ActionResponse<{ itemKey: string; slot: string }>> {
  try {
    const userId = explicitUserId || (await getCurrentUser())?.id;
    if (!userId) return { success: false, error: "Debes iniciar sesión." };

    const relic = findRelicByKey(itemKey);
    if (!relic) return { success: false, error: "Reliquia no encontrada." };

    const owned = await prisma.heroInventoryItem.findUnique({
      where: { userId_itemKey: { userId, itemKey } },
    });
    if (!owned || owned.quantity < 1) {
      return { success: false, error: "No tienes esta reliquia en tu inventario." };
    }

    const { hero } = await ensureHeroStateForUser(userId);
    const fieldBySlot: Record<string, string> = {
      WEAPON: "equippedWeaponId",
      AMULET: "equippedAmuletId",
      CLOAK: "equippedCloakId",
      COMPANION: "equippedCompanionId",
    };
    const field = fieldBySlot[relic.slot];
    if (!field) return { success: false, error: "Ranura de equipo no válida." };

    await prisma.heroProfile.update({
      where: { id: hero.id },
      data: { [field]: itemKey },
    });

    safeRevalidate("/dosis");
    return { success: true, data: { itemKey, slot: relic.slot } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function claimDailyQuestAction(
  questId: string,
  explicitUserId?: string
): Promise<
  ActionResponse<{
    xpEarned: number;
    creditsEarned: number;
    newLevel: number;
    leveledUp: boolean;
  }>
> {
  try {
    const userId = explicitUserId || (await getCurrentUser())?.id;
    if (!userId) return { success: false, error: "Debes iniciar sesión." };

    const quest = await prisma.dailyQuestProgress.findUnique({
      where: { id: questId },
    });
    if (!quest || quest.userId !== userId) {
      return { success: false, error: "Misión no encontrada." };
    }
    if (quest.claimed) {
      return { success: false, error: "Ya reclamaste esta misión hoy." };
    }
    if (quest.progress < quest.target) {
      return { success: false, error: "Aún no completas el objetivo de esta misión." };
    }

    const { hero } = await ensureHeroStateForUser(userId, quest.dateIso);
    const prevLevel = computeLevelFromTotalXp(hero.totalXp).level;
    const nextTotalXp = hero.totalXp + quest.rewardXp;
    const nextLevelInfo = computeLevelFromTotalXp(nextTotalXp);
    const titles = computeTitlesForLevel(
      nextLevelInfo.level,
      parseUnlockedTitles(hero.unlockedTitlesJson)
    );

    await prisma.$transaction([
      prisma.dailyQuestProgress.update({
        where: { id: quest.id },
        data: { claimed: true },
      }),
      prisma.heroProfile.update({
        where: { id: hero.id },
        data: {
          totalXp: nextTotalXp,
          level: nextLevelInfo.level,
          credits: { increment: quest.rewardCredits },
          unlockedTitlesJson: JSON.stringify(titles),
        },
      }),
    ]);

    safeRevalidate("/dosis");
    return {
      success: true,
      data: {
        xpEarned: quest.rewardXp,
        creditsEarned: quest.rewardCredits,
        newLevel: nextLevelInfo.level,
        leveledUp: nextLevelInfo.level > prevLevel,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function claimDailyChestAction(
  explicitUserId?: string
): Promise<ActionResponse<LootDropResult>> {
  try {
    const userId = explicitUserId || (await getCurrentUser())?.id;
    if (!userId) return { success: false, error: "Debes iniciar sesión." };

    const dateIso = getBogotaDateIso();
    const { hero } = await ensureHeroStateForUser(userId, dateIso);
    if (hero.lastChestClaimedDateIso === dateIso) {
      return { success: false, error: "Ya abriste tu Cofre Holográfico hoy." };
    }

    const completedToday = await prisma.dailyConceptDoseItem.count({
      where: { userId, dateIso, status: "COMPLETED" },
    });
    if (completedToday < 3) {
      return {
        success: false,
        error: "Completa al menos 3 encuentros hoy para desbloquear el cofre.",
      };
    }

    await prisma.heroProfile.update({
      where: { id: hero.id },
      data: { lastChestClaimedDateIso: dateIso },
    });

    const loot = await grantRelicDrop({
      userId,
      minRarity: "UNCOMMON",
      bonusXp: 50,
    });

    safeRevalidate("/dosis");
    return { success: true, data: loot };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function claimWeeklyBossRewardAction(
  explicitUserId?: string
): Promise<ActionResponse<LootDropResult>> {
  try {
    const userId = explicitUserId || (await getCurrentUser())?.id;
    if (!userId) return { success: false, error: "Debes iniciar sesión." };

    const dateIso = getBogotaDateIso();
    const { boss, bossDef } = await ensureHeroStateForUser(userId, dateIso);
    if (boss.currentHp > 0) {
      return { success: false, error: "Primero debes derrotar al Jefe Semanal." };
    }
    if (boss.rewardClaimed) {
      return { success: false, error: "Ya reclamaste el botín de este Jefe Semanal." };
    }

    await prisma.weeklyBossEncounter.update({
      where: { id: boss.id },
      data: { rewardClaimed: true },
    });

    const loot = await grantRelicDrop({
      userId,
      minRarity: "EPIC",
      bonusXp: 250,
      unlockTitle: bossDef.rewardTitle,
    });

    safeRevalidate("/dosis");
    return { success: true, data: loot };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function buyShopItemAction(
  shopItemId: string,
  explicitUserId?: string
): Promise<
  ActionResponse<{
    shopItemId: string;
    creditsLeft: number;
    loot?: LootDropResult;
    message: string;
  }>
> {
  try {
    const userId = explicitUserId || (await getCurrentUser())?.id;
    if (!userId) return { success: false, error: "Debes iniciar sesión." };

    const shopItem = findShopItemById(shopItemId);
    if (!shopItem) return { success: false, error: "Artículo no encontrado." };

    const dateIso = getBogotaDateIso();
    const { hero } = await ensureHeroStateForUser(userId, dateIso);
    if (hero.credits < shopItem.priceCredits) {
      return {
        success: false,
        error: `Necesitas ${shopItem.priceCredits} créditos (tienes ${hero.credits}).`,
      };
    }

    if (shopItem.kind === "DOUBLE_XP") {
      if (hero.doubleXpUntilDateIso === dateIso) {
        return { success: false, error: "Ya tienes activo el Elixir Neural 2x XP hoy." };
      }
      const updated = await prisma.heroProfile.update({
        where: { id: hero.id },
        data: {
          credits: { decrement: shopItem.priceCredits },
          doubleXpUntilDateIso: dateIso,
        },
      });
      safeRevalidate("/dosis");
      return {
        success: true,
        data: {
          shopItemId,
          creditsLeft: updated.credits,
          message: "¡Elixir Neural 2x XP activado por todo el día!",
        },
      };
    }

    if (shopItem.kind === "STREAK_SHIELD") {
      const pref = await prisma.dailyDosePreference.upsert({
        where: { userId },
        create: { userId, streakShields: 1 },
        update: {},
      });
      if (pref.streakShields >= 3) {
        return { success: false, error: "Ya tienes el máximo de 3 Escudos de Racha." };
      }
      const [updatedHero] = await prisma.$transaction([
        prisma.heroProfile.update({
          where: { id: hero.id },
          data: { credits: { decrement: shopItem.priceCredits } },
        }),
        prisma.dailyDosePreference.update({
          where: { userId },
          data: { streakShields: { increment: 1 } },
        }),
      ]);
      safeRevalidate("/dosis");
      return {
        success: true,
        data: {
          shopItemId,
          creditsLeft: updatedHero.credits,
          message: "¡Escudo Cuántico equipado! Tu racha queda protegida.",
        },
      };
    }

    // Loot crates
    await prisma.heroProfile.update({
      where: { id: hero.id },
      data: { credits: { decrement: shopItem.priceCredits } },
    });

    const loot = await grantRelicDrop({
      userId,
      minRarity: shopItem.kind === "CRATE_EPIC" ? "RARE" : "COMMON",
      bonusXp: 25,
    });
    const freshHero = await prisma.heroProfile.findUnique({ where: { id: hero.id } });

    safeRevalidate("/dosis");
    return {
      success: true,
      data: {
        shopItemId,
        creditsLeft: freshHero?.credits ?? hero.credits - shopItem.priceCredits,
        loot,
        message: `Obtuviste ${loot.relic.name}!`,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}
