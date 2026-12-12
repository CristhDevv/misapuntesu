import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSolarPlanets,
  calendarDaysUntilBogota,
  computeMasteryPct,
  computeSolarSunSummary,
  describeMastery,
  formatNextDue,
  type SolarSubjectInput,
} from "../../src/lib/solar-system";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";
import { getSolarSubjectStats } from "../../src/server/solar-queries";

test("Unit - SolarSystem: dominio, etiquetas y formato de próxima entrega", () => {
  assert.equal(computeMasteryPct(0, 0), 0);
  assert.equal(computeMasteryPct(9, 45), 20);
  assert.equal(computeMasteryPct(50, 45), 100);
  assert.equal(describeMastery(0), "Sin empezar");
  assert.equal(describeMastery(25), "En progreso");
  assert.equal(describeMastery(60), "Casi dominada");
  assert.equal(describeMastery(95), "Dominada");
  assert.equal(formatNextDue(null), "Sin entregas");
  assert.equal(formatNextDue(0), "hoy");
  assert.equal(formatNextDue(1), "mañana");
  assert.equal(formatNextDue(5), "en 5 d");
});

test("Unit - SolarSystem: días calendario en hora Bogotá (no por horas corridas)", () => {
  // 2026-12-11 23:30 Bogotá = 2026-12-12 04:30 UTC
  const now = new Date("2026-12-12T04:30:00Z");
  // Mañana 08:00 Bogotá = 13:00 UTC, solo ~8,5 h después pero es día siguiente
  assert.equal(calendarDaysUntilBogota(now, new Date("2026-12-12T13:00:00Z")), 1);
  // Hoy 23:59 Bogotá = 04:59 UTC del 12
  assert.equal(calendarDaysUntilBogota(now, new Date("2026-12-12T04:59:00Z")), 0);
  assert.equal(calendarDaysUntilBogota(now, new Date("2026-12-18T13:00:00Z")), 7);
});

test("Unit - SolarSystem: planetas con órbitas, lunas, cometa y ángulos distintos", () => {
  assert.deepEqual(buildSolarPlanets([]), []);

  const subjects: SolarSubjectInput[] = [
    {
      id: "a",
      name: "Lectura y escritura",
      emoji: "📖",
      color: "#007AFF",
      credits: 3,
      currentAverage: 4.2,
      topicsTotal: 45,
      topicsMastered: 9,
      pendingTasks: 7,
      nextDueDays: 2,
      nextDueTitle: "Foro semana 3",
    },
    {
      id: "b",
      name: "Técnicas de Aprendizaje Autónomo",
      emoji: "🧠",
      color: "#34C759",
      credits: 6,
      currentAverage: 0,
      topicsTotal: 0,
      pendingTasks: 0,
      nextDueDays: 12,
    },
  ];

  const planets = buildSolarPlanets(subjects);
  assert.equal(planets.length, 2);
  assert.equal(planets[0].masteryPct, 20);
  assert.equal(planets[0].moonCount, 4); // tope de lunas
  assert.equal(planets[0].hasComet, true);
  assert.equal(planets[1].masteryPct, 0);
  assert.equal(planets[1].moonCount, 0);
  assert.equal(planets[1].hasComet, false); // 12 días > ventana de 7
  assert.ok(planets[1].orbitDiameterPct > planets[0].orbitDiameterPct);
  assert.ok(planets[1].planetSizePct > planets[0].planetSizePct); // más créditos = más grande
  assert.notEqual(planets[0].startAngleDeg, planets[1].startAngleDeg);
  assert.ok(planets[1].orbitSeconds > planets[0].orbitSeconds);

  const single = buildSolarPlanets([subjects[0]]);
  assert.equal(single[0].orbitDiameterPct, 60);

  const sun = computeSolarSunSummary(subjects);
  assert.equal(sun.average, 4.2); // solo materias con nota
  assert.equal(sun.subjectCount, 2);
  assert.equal(sun.totalCredits, 9);
  assert.equal(computeSolarSunSummary([]).average, null);
});

test("Integration - SolarSystem: estadísticas de dominio, lunas y cometa por materia", async () => {
  const suffix = Date.now().toString();
  const user = await prisma.user.create({
    data: {
      name: "Estudiante Solar QA",
      email: `solar_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveSolar123!"),
    },
  });

  try {
    const subject = await prisma.subject.create({
      data: { userId: user.id, name: `Solar QA ${suffix}`, emoji: "🪐" },
    });
    const emptySubject = await prisma.subject.create({
      data: { userId: user.id, name: `Solar vacío ${suffix}`, emoji: "🌑" },
    });

    const topics = await Promise.all(
      [1, 2, 3, 4].map((n) =>
        prisma.studyTopic.create({
          data: {
            subjectId: subject.id,
            userId: user.id,
            externalKey: `solar_topic_${n}_${suffix}`,
            title: `Tema ${n}`,
          },
        })
      )
    );
    await prisma.studentTopicProgress.create({
      data: { userId: user.id, topicId: topics[0].id, masteryStatus: "MASTERED" },
    });
    await prisma.studentTopicProgress.create({
      data: { userId: user.id, topicId: topics[1].id, masteryStatus: "IN_PROGRESS" },
    });

    const now = new Date("2026-12-11T15:00:00Z"); // 10:00 Bogotá
    const dueSoon = new Date("2026-12-13T16:00:00Z");
    const dueLater = new Date("2026-12-20T16:00:00Z");
    const duePast = new Date("2026-12-01T16:00:00Z");

    await prisma.taskAssignment.createMany({
      data: [
        { subjectId: subject.id, title: "Foro cercano", dueDate: dueSoon, dueAtUtc: dueSoon },
        { subjectId: subject.id, title: "Taller lejano", dueDate: dueLater, dueAtUtc: dueLater },
        { subjectId: subject.id, title: "Vencida", dueDate: duePast, dueAtUtc: duePast },
        {
          subjectId: subject.id,
          title: "Ya entregada",
          dueDate: dueSoon,
          dueAtUtc: dueSoon,
          isCompleted: true,
        },
      ],
    });

    const stats = await getSolarSubjectStats(user.id, [subject.id, emptySubject.id], now);
    const main = stats.get(subject.id)!;
    assert.equal(main.topicsTotal, 4);
    assert.equal(main.topicsMastered, 1);
    assert.equal(main.masteryPct, 25);
    assert.equal(main.pendingTasks, 2); // excluye vencida y entregada
    assert.equal(main.nextDueTitle, "Foro cercano");
    assert.equal(main.nextDueDays, 2);

    const empty = stats.get(emptySubject.id)!;
    assert.equal(empty.topicsTotal, 0);
    assert.equal(empty.masteryPct, 0);
    assert.equal(empty.pendingTasks, 0);
    assert.equal(empty.nextDueDays, null);

    const none = await getSolarSubjectStats(user.id, []);
    assert.equal(none.size, 0);
  } finally {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  }
});
