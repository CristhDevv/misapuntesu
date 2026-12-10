import {
  findRelicByKey,
  HERO_CLASSES,
  HeroClassId,
  HunterRank,
  RELIC_CATALOG,
  RelicItemDef,
  RpgRarity,
  StatModifiers,
  WEEKLY_BOSS_CATALOG,
  WeeklyBossDef,
} from "./catalog";

export type ConceptMasteryTier = "LOCKED" | "BRONZE" | "SILVER" | "GOLD" | "DIAMOND";

export function getXpRequiredForLevel(level: number): number {
  return Math.round(100 * Math.pow(Math.max(1, level), 1.35));
}

export function getHunterRankForLevel(level: number): HunterRank {
  if (level >= 35) return "NACIONAL";
  if (level >= 25) return "S";
  if (level >= 17) return "A";
  if (level >= 11) return "B";
  if (level >= 6) return "C";
  if (level >= 3) return "D";
  return "E";
}

export function computeLevelFromTotalXp(totalXp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
  rank: HunterRank;
} {
  let remaining = Math.max(0, Math.floor(totalXp));
  let level = 1;
  while (level < 100) {
    const needed = getXpRequiredForLevel(level);
    if (remaining < needed) {
      return {
        level,
        currentLevelXp: remaining,
        nextLevelXp: needed,
        progressPct: Math.min(100, Math.round((remaining / Math.max(1, needed)) * 100)),
        rank: getHunterRankForLevel(level),
      };
    }
    remaining -= needed;
    level += 1;
  }
  const capNeeded = getXpRequiredForLevel(level);
  return {
    level,
    currentLevelXp: remaining,
    nextLevelXp: capNeeded,
    progressPct: 100,
    rank: "NACIONAL",
  };
}

export function getBogotaWeekStartIso(dateIso: string): string {
  const [y, m, d] = dateIso.split("-").map((n) => Number(n) || 1);
  const utc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const day = utc.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diffToMonday);
  return utc.toISOString().slice(0, 10);
}

export function pickWeeklyBossForWeek(weekIso: string): WeeklyBossDef {
  let hash = 0;
  for (let i = 0; i < weekIso.length; i += 1) {
    hash = (hash * 31 + weekIso.charCodeAt(i)) >>> 0;
  }
  return WEEKLY_BOSS_CATALOG[hash % WEEKLY_BOSS_CATALOG.length]!;
}

export function aggregateRelicBonuses(
  heroClass: string,
  equippedKeys: Array<string | null | undefined>
): StatModifiers {
  const acc: StatModifiers = {
    xpNewBonusPct: 0,
    xpReviewBonusPct: 0,
    creditsBonusPct: 0,
    bossDamageBonusPct: 0,
    speedCritBonusPct: 0,
  };

  const cls = HERO_CLASSES[heroClass as HeroClassId];
  if (cls) {
    acc.xpNewBonusPct += cls.modifiers.xpNewBonusPct;
    acc.xpReviewBonusPct += cls.modifiers.xpReviewBonusPct;
    acc.creditsBonusPct += cls.modifiers.creditsBonusPct;
    acc.bossDamageBonusPct += cls.modifiers.bossDamageBonusPct;
    acc.speedCritBonusPct += cls.modifiers.speedCritBonusPct;
  }

  for (const key of equippedKeys) {
    const relic = findRelicByKey(key);
    if (!relic) continue;
    acc.xpNewBonusPct += relic.modifiers.xpNewBonusPct ?? 0;
    acc.xpReviewBonusPct += relic.modifiers.xpReviewBonusPct ?? 0;
    acc.creditsBonusPct += relic.modifiers.creditsBonusPct ?? 0;
    acc.bossDamageBonusPct += relic.modifiers.bossDamageBonusPct ?? 0;
    acc.speedCritBonusPct += relic.modifiers.speedCritBonusPct ?? 0;
  }

  return acc;
}

export interface CombatRewardResult {
  xpEarned: number;
  creditsEarned: number;
  bossDamage: number;
  isCritical: boolean;
  isSpeedCrit: boolean;
  nextCombo: number;
  comboMultiplier: number;
}

export function computeCombatReward(input: {
  wasCorrect: boolean;
  responseTimeMs?: number;
  kind: "NEW" | "REVIEW";
  currentCombo: number;
  heroClass: string;
  equippedKeys: Array<string | null | undefined>;
  doubleXpActive: boolean;
}): CombatRewardResult {
  // Penalización Relajada: sin pérdida de vida; reinicia combo y otorga +5 XP de esfuerzo
  if (!input.wasCorrect) {
    return {
      xpEarned: 5,
      creditsEarned: 0,
      bossDamage: 0,
      isCritical: false,
      isSpeedCrit: false,
      nextCombo: 0,
      comboMultiplier: 1,
    };
  }

  const nextCombo = Math.max(1, input.currentCombo + 1);
  const comboMultiplier = Number((1 + Math.min(nextCombo - 1, 5) * 0.15).toFixed(2));
  const isSpeedCrit =
    typeof input.responseTimeMs === "number" &&
    input.responseTimeMs > 0 &&
    input.responseTimeMs <= 10_000;
  const isCritical = isSpeedCrit || nextCombo >= 3;

  const mods = aggregateRelicBonuses(input.heroClass, input.equippedKeys);
  const xpBase = input.kind === "REVIEW" ? 45 : 35;
  const xpClassPct =
    input.kind === "REVIEW" ? mods.xpReviewBonusPct : mods.xpNewBonusPct;
  const speedXpPct = isSpeedCrit ? 15 + mods.speedCritBonusPct : 0;

  const xpRaw =
    xpBase *
    comboMultiplier *
    (1 + (xpClassPct + speedXpPct) / 100) *
    (input.doubleXpActive ? 2 : 1);

  const creditsRaw = 20 * comboMultiplier * (1 + mods.creditsBonusPct / 100);
  const critDamageMult = isCritical ? 1.35 + mods.speedCritBonusPct / 200 : 1;
  const bossDamageRaw =
    135 * comboMultiplier * critDamageMult * (1 + mods.bossDamageBonusPct / 100);

  return {
    xpEarned: Math.max(10, Math.round(xpRaw)),
    creditsEarned: Math.max(5, Math.round(creditsRaw)),
    bossDamage: Math.max(50, Math.round(bossDamageRaw)),
    isCritical,
    isSpeedCrit,
    nextCombo,
    comboMultiplier,
  };
}

const RARITY_ORDER: RpgRarity[] = ["COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY"];

export function rollChestLoot(
  seed: number,
  minRarity: RpgRarity = "COMMON"
): { relic: RelicItemDef; bonusCredits: number } {
  const safeSeed = Math.abs(Math.floor(seed)) || Date.now();
  const minIdx = RARITY_ORDER.indexOf(minRarity);

  const roll = safeSeed % 100;
  let rolledRarity: RpgRarity = "COMMON";
  if (roll >= 93) rolledRarity = "LEGENDARY";
  else if (roll >= 78) rolledRarity = "EPIC";
  else if (roll >= 52) rolledRarity = "RARE";
  else if (roll >= 24) rolledRarity = "UNCOMMON";

  if (RARITY_ORDER.indexOf(rolledRarity) < minIdx) {
    rolledRarity = minRarity;
  }

  let pool = RELIC_CATALOG.filter((r) => r.rarity === rolledRarity);
  if (pool.length === 0) {
    pool = RELIC_CATALOG.filter((r) => RARITY_ORDER.indexOf(r.rarity) >= minIdx);
  }
  if (pool.length === 0) {
    pool = RELIC_CATALOG;
  }

  const relic = pool[safeSeed % pool.length]!;
  const rarityIdx = RARITY_ORDER.indexOf(relic.rarity);
  const bonusCredits = 20 + rarityIdx * 15;
  return { relic, bonusCredits };
}

export function getConceptMasteryTier(masteryStage: number): ConceptMasteryTier {
  if (masteryStage >= 5) return "DIAMOND";
  if (masteryStage >= 3) return "GOLD";
  if (masteryStage === 2) return "SILVER";
  if (masteryStage === 1) return "BRONZE";
  return "LOCKED";
}

const MILESTONE_TITLES: Array<{ minLevel: number; title: string }> = [
  { minLevel: 1, title: "Cazador Novato" },
  { minLevel: 3, title: "Rastreador de Datos" },
  { minLevel: 6, title: "Adeptus de Arena" },
  { minLevel: 11, title: "Cazador Élite" },
  { minLevel: 17, title: "Soberano del Temario" },
  { minLevel: 25, title: "Monarca del Semestre" },
];

export function computeTitlesForLevel(level: number, existingTitles: string[]): string[] {
  const merged = new Set(existingTitles.filter(Boolean));
  for (const m of MILESTONE_TITLES) {
    if (level >= m.minLevel) {
      merged.add(m.title);
    }
  }
  return Array.from(merged);
}

export function parseUnlockedTitles(rawJson: string | null | undefined): string[] {
  if (!rawJson) return ["Cazador Novato"];
  try {
    const parsed = JSON.parse(rawJson);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return Array.from(new Set(parsed.map((x) => String(x || "").trim()).filter(Boolean)));
    }
  } catch {
    // fallback
  }
  return ["Cazador Novato"];
}
