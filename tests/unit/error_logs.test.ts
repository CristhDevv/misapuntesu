import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/lib/prisma";
import { createErrorLogAction, deleteErrorLogAction } from "../../src/server/actions";
import { getSubjectDetail, searchSpotlight } from "../../src/server/queries";

test("Integration/Unit - Mis Errores: crea, vincula apunte, aparece en Spotlight y se elimina", async () => {
  const suffix = Date.now().toString();
  const subject = await prisma.subject.create({
    data: { name: `Física ${suffix}`, emoji: "⚛️" },
  });
  const note = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Leyes de Newton ${suffix}`,
      freeContent: "F = m * a",
    },
  });

  try {
    const created = await createErrorLogAction({
      subjectId: subject.id,
      noteId: note.id,
      whatIAnswered: `F = m / a ${suffix}`,
      correctAnswer: "F = m * a",
      whyWrong: "Despejé mal la aceleración",
    });

    assert.equal(created.success, true);
    if (!created.success) return;

    const detail = await getSubjectDetail(subject.id);
    assert.ok(detail);
    assert.equal(detail.errorLogs.length, 1);
    assert.equal(detail.errorLogs[0].note?.id, note.id);
    assert.equal(detail.errorLogs[0].whyWrong, "Despejé mal la aceleración");

    const spotlight = await searchSpotlight(`aceleración`);
    assert.ok(spotlight.errorLogs.some((e) => e.id === created.data.id));

    const deleted = await deleteErrorLogAction(created.data.id);
    assert.equal(deleted.success, true);

    const detailAfter = await getSubjectDetail(subject.id);
    assert.equal(detailAfter?.errorLogs.length, 0);
  } finally {
    await prisma.subject.delete({ where: { id: subject.id } }).catch(() => {});
  }
});
