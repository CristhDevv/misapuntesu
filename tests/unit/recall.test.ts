import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/lib/prisma";
import { saveRecallAttemptAction } from "../../src/server/actions";
import { getNoteById } from "../../src/server/queries";

test("Integration/Unit - RecallMode: actualiza semáforo y guarda historial con fecha", async () => {
  const suffix = Date.now().toString();
  const subject = await prisma.subject.create({
    data: { name: `Base de Datos ${suffix}`, emoji: "🗄️" },
  });
  const note = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Normalización ${suffix}`,
      freeContent: "1FN, 2FN y 3FN eliminan redundancias.",
      masteryLevel: "YELLOW_MEDIUM",
    },
  });

  try {
    const resGood = await saveRecallAttemptAction(note.id, "1FN, 2FN y 3FN", "GOOD");
    assert.equal(resGood.success, true);
    if (resGood.success) {
      assert.equal(resGood.data.masteryLevel, "GREEN_READY");
    }

    const resBad = await saveRecallAttemptAction(note.id, "No recordé 3FN", "BAD");
    assert.equal(resBad.success, true);
    if (resBad.success) {
      assert.equal(resBad.data.masteryLevel, "RED_HARD");
    }

    const fetched = await getNoteById(note.id);
    assert.ok(fetched);
    assert.equal(fetched.masteryLevel, "RED_HARD");
    assert.ok(fetched.recallAttempts.length >= 2);
    assert.equal(fetched.recallAttempts[0].outcome, "BAD");
  } finally {
    await prisma.subject.delete({ where: { id: subject.id } }).catch(() => {});
  }
});
