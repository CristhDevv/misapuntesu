import test from "node:test";
import assert from "node:assert/strict";
import {
  extractWikiLinks,
  extractHashtags,
  buildMergedTagsJson,
} from "../../src/lib/note-links";
import { prisma } from "../../src/lib/prisma";
import { updateNotePageAction } from "../../src/server/actions";
import { getNoteById, searchSpotlight } from "../../src/server/queries";

test("Unit - NoteLinks: extrae [[enlaces]] y #etiquetas con tildes y guiones", () => {
  const text = "Ver [[Teorema de Stokes]] y [[Cálculo Vectorial]] para #lectura-crítica y #parcial_1 (ignorar #FFFFFF).";
  assert.deepEqual(extractWikiLinks(text), ["Teorema de Stokes", "Cálculo Vectorial"]);
  assert.deepEqual(extractHashtags(text), ["lectura-crítica", "parcial_1"]);
  const merged = JSON.parse(buildMergedTagsJson(["otra-etiqueta"], text));
  assert.deepEqual(merged, ["otra-etiqueta", "lectura-crítica", "parcial_1"]);
});

test("Integration/Unit - Backlinks y Etiquetas: guarda tagsJson, calcula Mencionado en y busca en Spotlight", async () => {
  const suffix = Date.now().toString();
  const subjectA = await prisma.subject.create({
    data: { name: `Filosofía ${suffix}`, emoji: "📚" },
  });
  const subjectB = await prisma.subject.create({
    data: { name: `Derecho ${suffix}`, emoji: "⚖️" },
  });

  const targetNote = await prisma.notePage.create({
    data: {
      subjectId: subjectA.id,
      title: `Argumentación ${suffix}`,
      freeContent: "Base de la lógica.",
    },
  });

  const sourceNote = await prisma.notePage.create({
    data: {
      subjectId: subjectB.id,
      title: `Ensayo Jurídico ${suffix}`,
      freeContent: "",
    },
  });

  try {
    const res = await updateNotePageAction(sourceNote.id, {
      freeContent: `Apoyado en [[Argumentación ${suffix}]] #lectura-crítica-${suffix}`,
    });
    assert.equal(res.success, true);

    const fetchedTarget = await getNoteById(targetNote.id);
    assert.ok(fetchedTarget);
    assert.ok(fetchedTarget.backlinks.some((b) => b.id === sourceNote.id));

    const spotlight = await searchSpotlight(`#lectura-crítica-${suffix}`);
    assert.ok(spotlight.notes.some((n) => n.id === sourceNote.id));
  } finally {
    await prisma.subject.delete({ where: { id: subjectA.id } }).catch(() => {});
    await prisma.subject.delete({ where: { id: subjectB.id } }).catch(() => {});
  }
});
