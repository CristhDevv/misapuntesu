import test from "node:test";
import assert from "node:assert/strict";
import {
  computeCombatReward,
  computeLevelFromTotalXp,
  getConceptMasteryTier,
  getHunterRankForLevel,
  rollChestLoot,
} from "../../src/lib/rpg/engine";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";
import { getOrBuildDailyDoseForUser, submitDailyDoseAnswerAction } from "../../src/server/daily-dose-actions";
import {
  buyShopItemAction,
  claimDailyChestAction,
  claimDailyQuestAction,
  equipRelicAction,
  getHeroDashboardData,
  selectHeroClassAction,
} from "../../src/server/rpg-actions";

test("Unit - RPG Engine: niveles, rangos de cazador, recompensas de combate, críticos y loot", () => {
  const lvl1 = computeLevelFromTotalXp(0);
  assert.equal(lvl1.level, 1);
  assert.equal(lvl1.rank, "E");

  const lvlHigh = computeLevelFromTotalXp(3000);
  assert.ok(lvlHigh.level >= 6);
  assert.equal(getHunterRankForLevel(35), "NACIONAL");

  // Acierto rápido (<=10s) como SHADOW_HUNTER con combo previo x2 -> combo x3 + speed crit
  const hit = computeCombatReward({
    wasCorrect: true,
    responseTimeMs: 4500,
    kind: "NEW",
    currentCombo: 2,
    heroClass: "SHADOW_HUNTER",
    equippedKeys: [],
    doubleXpActive: false,
  });
  assert.equal(hit.nextCombo, 3);
  assert.equal(hit.isSpeedCrit, true);
  assert.equal(hit.isCritical, true);
  assert.ok(hit.xpEarned > 35);
  assert.ok(hit.bossDamage > 150);

  // Fallo en modo Relajado -> +5 XP esfuerzo, reinicia combo a 0, 0 daño
  const miss = computeCombatReward({
    wasCorrect: false,
    responseTimeMs: 8000,
    kind: "NEW",
    currentCombo: 4,
    heroClass: "SHADOW_HUNTER",
    equippedKeys: [],
    doubleXpActive: true,
  });
  assert.equal(miss.xpEarned, 5);
  assert.equal(miss.creditsEarned, 0);
  assert.equal(miss.bossDamage, 0);
  assert.equal(miss.nextCombo, 0);

  // Loot garantiza rareza mínima
  const epicDrop = rollChestLoot(1234567, "EPIC");
  assert.ok(["EPIC", "LEGENDARY"].includes(epicDrop.relic.rarity));

  assert.equal(getConceptMasteryTier(0), "LOCKED");
  assert.equal(getConceptMasteryTier(1), "BRONZE");
  assert.equal(getConceptMasteryTier(2), "SILVER");
  assert.equal(getConceptMasteryTier(3), "GOLD");
  assert.equal(getConceptMasteryTier(5), "DIAMOND");
});

test("Integration - RPG Arena: clase, combate x3, daño al jefe, misiones, cofre y tienda", async () => {
  const suffix = Date.now().toString();
  const user = await prisma.user.create({
    data: {
      name: "Cazador QA RPG",
      email: `rpg_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveRpg123!"),
    },
  });

  try {
    const subject = await prisma.subject.create({
      data: { userId: user.id, name: `Materia RPG ${suffix}`, emoji: "⚔️" },
    });

    await prisma.studyTopic.create({
      data: {
        subjectId: subject.id,
        externalKey: `rpg-topic-${suffix}`,
        title: "Fundamentos Cyber RPG",
        conceptsJson: JSON.stringify([
          {
            id: "r_1",
            title: "Concepto Alfa",
            plainExplanation: "Base uno.",
            everydayExample: "Ejemplo uno.",
            technicalDefinition: "Definición técnica uno.",
          },
          {
            id: "r_2",
            title: "Concepto Beta",
            plainExplanation: "Base dos.",
            everydayExample: "Ejemplo dos.",
            technicalDefinition: "Definición técnica dos.",
          },
          {
            id: "r_3",
            title: "Concepto Gamma",
            plainExplanation: "Base tres.",
            everydayExample: "Ejemplo tres.",
            technicalDefinition: "Definición técnica tres.",
          },
        ]),
      },
    });

    const classRes = await selectHeroClassAction("SHADOW_HUNTER", user.id);
    assert.equal(classRes.success, true);

    const dose = await getOrBuildDailyDoseForUser(user.id);
    assert.ok(dose);
    assert.equal(dose.items.length, 3);

    // Vencer los 3 encuentros en <=5 segundos cada uno
    for (const item of dose.items) {
      const ans = await submitDailyDoseAnswerAction(
        item.id,
        item.quickQuiz.correctOptionId,
        user.id,
        4500
      );
      assert.equal(ans.success, true);
      if (ans.success) {
        assert.ok(ans.data.rpg.xpEarned > 0);
        assert.ok(ans.data.rpg.bossDamage > 0);
      }
    }

    const dash = await getHeroDashboardData(user.id);
    assert.ok(dash);
    assert.equal(dash.hero.heroClass, "SHADOW_HUNTER");
    assert.equal(dash.hero.comboCount, 3);
    assert.ok(dash.hero.totalXp >= 150);
    assert.ok(dash.boss.totalDamageDealt >= 450);
    assert.equal(dash.hero.canClaimDailyChest, true);

    // Reclamar misión completada
    const questDone = dash.quests.find((q) => q.questKey === "FINISH_3_ENCOUNTERS");
    assert.ok(questDone);
    assert.ok(questDone.progress >= 3);
    const qClaim = await claimDailyQuestAction(questDone.id, user.id);
    assert.equal(qClaim.success, true);

    // Abrir Cofre Holográfico Diario y equipar reliquia
    const chestRes = await claimDailyChestAction(user.id);
    assert.equal(chestRes.success, true);
    if (chestRes.success) {
      const eqRes = await equipRelicAction(chestRes.data.relic.itemKey, user.id);
      assert.equal(eqRes.success, true);
    }

    // Comprar Escudo Cuántico de Racha en la tienda usando créditos ganados
    const buyRes = await buyShopItemAction("consumable_streak_shield", user.id);
    assert.equal(buyRes.success, true);

    const pref = await prisma.dailyDosePreference.findUnique({
      where: { userId: user.id },
    });
    assert.ok(pref);
    assert.ok(pref.streakShields >= 2);
  } finally {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  }
});
