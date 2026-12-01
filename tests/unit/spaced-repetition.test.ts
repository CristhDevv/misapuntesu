import test from "node:test";
import assert from "node:assert/strict";
import {
  applySpacedRepetitionResult,
  isFlashcardDueToday,
  normalizeFlashcard,
} from "../../src/lib/spaced-repetition";

test("Unit - SpacedRepetition: tarjeta nueva se repasa el mismo día con intervalo 1", () => {
  const card = normalizeFlashcard(
    { id: "c1", question: "¿Qué es DHCP?", answer: "Protocolo de asignación de IP" },
    "2026-12-01"
  );
  assert.equal(card.proxima_fecha_repaso, "2026-12-01");
  assert.equal(card.intervalo_en_dias, 1);
  assert.equal(isFlashcardDueToday(card, "2026-12-01"), true);
});

test("Unit - SpacedRepetition: secuencia Lo sabía (1 -> 3 -> 7 -> 14 -> 30)", () => {
  const today = "2026-12-01";
  let card = normalizeFlashcard(
    { id: "c2", question: "P", answer: "R" },
    today
  );

  card = applySpacedRepetitionResult(card, "knew", today);
  assert.equal(card.intervalo_en_dias, 3);
  assert.equal(card.proxima_fecha_repaso, "2026-12-04");

  card = applySpacedRepetitionResult(card, "knew", "2026-12-04");
  assert.equal(card.intervalo_en_dias, 7);
  assert.equal(card.proxima_fecha_repaso, "2026-12-11");

  card = applySpacedRepetitionResult(card, "knew", "2026-12-11");
  assert.equal(card.intervalo_en_dias, 14);
  assert.equal(card.proxima_fecha_repaso, "2026-12-25");

  card = applySpacedRepetitionResult(card, "knew", "2026-12-25");
  assert.equal(card.intervalo_en_dias, 30);
  assert.equal(card.proxima_fecha_repaso, "2027-01-24");

  card = applySpacedRepetitionResult(card, "knew", "2027-01-24");
  assert.equal(card.intervalo_en_dias, 30);
});

test("Unit - SpacedRepetition: Dudé mantiene intervalo y No me acordé reinicia a 1 día", () => {
  let card = normalizeFlashcard(
    {
      id: "c3",
      question: "P",
      answer: "R",
      intervalo_en_dias: 7,
      proxima_fecha_repaso: "2026-12-01",
    },
    "2026-12-01"
  );

  card = applySpacedRepetitionResult(card, "hesitated", "2026-12-01");
  assert.equal(card.intervalo_en_dias, 7);
  assert.equal(card.proxima_fecha_repaso, "2026-12-08");
  assert.equal(isFlashcardDueToday(card, "2026-12-01"), false);

  card = applySpacedRepetitionResult(card, "forgot", "2026-12-08");
  assert.equal(card.intervalo_en_dias, 1);
  assert.equal(card.proxima_fecha_repaso, "2026-12-09");
  assert.equal(card.learned, false);
});
