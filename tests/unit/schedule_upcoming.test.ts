import test from "node:test";
import assert from "node:assert/strict";
import {
  formatTimeUntilClass,
  getEnterClassButtonLabel,
  pickUpcomingScheduleBlock,
} from "../../src/lib/schedule";

test("Unit - Schedule: calcula clase en curso, siguiente de hoy y próximo día con clase en hora Bogotá", () => {
  assert.equal(formatTimeUntilClass(0, true), "En curso ahora");
  assert.equal(formatTimeUntilClass(45, false), "en 45 min");
  assert.equal(formatTimeUntilClass(135, false), "en 2 h 15 min");
  assert.equal(getEnterClassButtonLabel("Asesoría de Lectura"), "Entrar a asesoría");
  assert.equal(getEnterClassButtonLabel("Asesoria Coordinación"), "Entrar a asesoría");
  assert.equal(getEnterClassButtonLabel("Técnicas de Aprendizaje"), "Entrar a la clase");

  const blocks = [
    { id: "mon", dayOfWeek: 1, startTime: "18:00", endTime: "20:00", customTitle: "Lectura" },
    { id: "fri1", dayOfWeek: 5, startTime: "13:00", endTime: "14:00", customTitle: "Asesoría Classroom" },
    { id: "fri2", dayOfWeek: 5, startTime: "18:00", endTime: "20:00", customTitle: "Técnicas" },
  ];

  // Viernes 2026-12-11 13:20 Bogotá (18:20 UTC) -> fri1 (13:00-14:00) está en curso ahora
  const fridayNow = new Date("2026-12-11T18:20:00Z");
  const during = pickUpcomingScheduleBlock(blocks, fridayNow);
  assert.equal(during.block?.id, "fri1");
  assert.equal(during.isHappeningNow, true);
  assert.equal(during.dayLabel, "Hoy");
  assert.equal(during.countdownLabel, "En curso ahora");

  // Viernes 2026-12-11 15:45 Bogotá (20:45 UTC) -> falta 2 h 15 min para fri2 (18:00)
  const fridayAfternoon = new Date("2026-12-11T20:45:00Z");
  const laterToday = pickUpcomingScheduleBlock(blocks, fridayAfternoon);
  assert.equal(laterToday.block?.id, "fri2");
  assert.equal(laterToday.isHappeningNow, false);
  assert.equal(laterToday.dayLabel, "Hoy");
  assert.equal(laterToday.minutesUntilStart, 135);
  assert.equal(laterToday.countdownLabel, "en 2 h 15 min");

  // Viernes 2026-12-11 21:00 Bogotá (2026-12-12 02:00 UTC) -> ya no hay más hoy, salta al Lunes
  const fridayNight = new Date("2026-12-12T02:00:00Z");
  const nextWeek = pickUpcomingScheduleBlock(blocks, fridayNight);
  assert.equal(nextWeek.block?.id, "mon");
  assert.equal(nextWeek.isHappeningNow, false);
  assert.equal(nextWeek.dayOffset, 3);
  assert.equal(nextWeek.dayLabel, "Lunes");
  assert.match(nextWeek.countdownLabel, /^en 2 d/);
});
