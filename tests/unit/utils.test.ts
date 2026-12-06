import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cn,
  formatDate,
  formatDateFull,
  getCountdownBadge,
  formatGrade,
  parseCalendarDate,
  toCalendarDateIso,
} from "../../src/lib/utils";

test("Unit - Utils: cn (clsx + tailwind-merge)", () => {
  assert.equal(cn("bg-white", "text-black"), "bg-white text-black");
  assert.equal(cn("p-4", "p-2"), "p-2");
  assert.equal(cn("text-red-500", false && "hidden", "font-bold"), "text-red-500 font-bold");
});

test("Unit - Utils: formatDate, formatDateFull y calendario sin desplazamiento UTC", () => {
  const d = new Date("2026-11-10T12:00:00Z");
  assert.ok(formatDate(d).length > 0);
  assert.ok(formatDateFull(d).length > 0);
  assert.equal(formatDate(null), "-");

  // Medianoche UTC nunca retrocede al día anterior en UTC-5 (Bogotá)
  assert.equal(formatDate("2026-12-06T00:00:00.000Z"), "6 de dic");
  assert.equal(formatDate(new Date("2026-12-06T00:00:00.000Z")), "6 de dic");
  assert.equal(toCalendarDateIso("2026-12-06T00:00:00.000Z"), "2026-12-06");
  assert.equal(parseCalendarDate("2026-12-06")?.toISOString(), "2026-12-06T12:00:00.000Z");
});

test("Unit - Utils: getCountdownBadge con dueTime en hora local", () => {
  const today = new Date();
  const bToday = getCountdownBadge(today);
  assert.equal(bToday.label, "¡Hoy!");
  assert.equal(bToday.isUrgent, true);

  const future = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
  const bFuture = getCountdownBadge(future);
  assert.equal(bFuture.label, "En 5 días");
  assert.equal(bFuture.isUrgent, false);

  const nowMorning = new Date(2026, 11, 6, 10, 30, 0, 0);

  const dueTonight = getCountdownBadge("2026-12-06T00:00:00.000Z", "23:59", nowMorning);
  assert.deepEqual(dueTonight, { label: "¡Hoy!", isUrgent: true, isOverdue: false });

  const dueMidnight = getCountdownBadge("2026-12-06T00:00:00.000Z", "00:00", nowMorning);
  assert.deepEqual(dueMidnight, { label: "Venció hoy", isUrgent: true, isOverdue: true });

  const dueEarlierToday = getCountdownBadge("2026-12-06T00:00:00.000Z", "10:00", nowMorning);
  assert.deepEqual(dueEarlierToday, { label: "Venció hoy", isUrgent: true, isOverdue: true });

  const dueYesterday = getCountdownBadge("2026-12-05T00:00:00.000Z", "23:59", nowMorning);
  assert.deepEqual(dueYesterday, { label: "Venció hace 1d", isUrgent: true, isOverdue: true });
});

test("Unit - Utils: formatGrade", () => {
  assert.equal(formatGrade(3.8), "3.8");
  assert.equal(formatGrade(4), "4.0");
  assert.equal(formatGrade(null), "-");
});
