import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPushNotificationForDoseItem,
  computeNextSpacedReview,
  isNonStudyableAnecdote,
  updateStreakCounter,
} from "../../src/lib/daily-dose";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";
import {
  getOrBuildDailyDoseForUser,
  submitDailyDoseAnswerAction,
} from "../../src/server/daily-dose-actions";
import { parseUnderstoodConceptIds } from "../../src/lib/study-plan";

test("Unit - DailyDose: repetición espaciada (1, 3, 7, 21, 45 días y reinicio en fallo)", () => {
  const s1 = computeNextSpacedReview({ currentStage: 0, wasCorrect: true, dateIso: "2026-12-10" });
  assert.equal(s1.masteryStage, 1);
  assert.equal(s1.intervalDays, 1);
  assert.equal(s1.nextReviewDate, "2026-12-11");

  const s2 = computeNextSpacedReview({ currentStage: 1, wasCorrect: true, dateIso: "2026-12-11" });
  assert.equal(s2.masteryStage, 2);
  assert.equal(s2.intervalDays, 3);
  assert.equal(s2.nextReviewDate, "2026-12-14");

  const s3 = computeNextSpacedReview({ currentStage: 2, wasCorrect: true, dateIso: "2026-12-14" });
  assert.equal(s3.masteryStage, 3);
  assert.equal(s3.intervalDays, 7);

  const s4 = computeNextSpacedReview({ currentStage: 3, wasCorrect: true, dateIso: "2026-12-21" });
  assert.equal(s4.masteryStage, 4);
  assert.equal(s4.intervalDays, 21);

  const s5 = computeNextSpacedReview({ currentStage: 4, wasCorrect: true, dateIso: "2027-01-11" });
  assert.equal(s5.masteryStage, 5);
  assert.equal(s5.intervalDays, 45);

  const reset = computeNextSpacedReview({ currentStage: 3, wasCorrect: false, dateIso: "2026-12-21" });
  assert.equal(reset.masteryStage, 0);
  assert.equal(reset.intervalDays, 1);
  assert.equal(reset.nextReviewDate, "2026-12-22");
});

test("Unit - DailyDose: racha diaria, escudo automático por pausa y premio cada 5 días", () => {
  // Día consecutivo
  const day2 = updateStreakCounter({
    currentStreak: 1,
    longestStreak: 1,
    streakShields: 1,
    lastCompletedDateIso: "2026-12-09",
    todayIso: "2026-12-10",
  });
  assert.equal(day2.currentStreak, 2);
  assert.equal(day2.usedShield, false);

  // Salto de 1 día con escudo disponible -> protege la racha y gasta 1 escudo
  const shielded = updateStreakCounter({
    currentStreak: 3,
    longestStreak: 3,
    streakShields: 1,
    lastCompletedDateIso: "2026-12-08",
    todayIso: "2026-12-10",
  });
  assert.equal(shielded.currentStreak, 4);
  assert.equal(shielded.streakShields, 0);
  assert.equal(shielded.usedShield, true);

  // Múltiplo de 5 días -> gana 1 escudo
  const fifth = updateStreakCounter({
    currentStreak: 4,
    longestStreak: 4,
    streakShields: 0,
    lastCompletedDateIso: "2026-12-09",
    todayIso: "2026-12-10",
  });
  assert.equal(fifth.currentStreak, 5);
  assert.equal(fifth.streakShields, 1);
});

test("Unit - DailyDose: construcción de notificación push Android", () => {
  const payload = buildPushNotificationForDoseItem(
    {
      id: "dose_123",
      conceptId: "c_prelectura",
      title: "Prelectura",
      plainExplanation: "Explorar títulos y subtítulos antes de leer el texto completo.",
      kind: "NEW",
    },
    1,
    3
  );
  assert.match(payload.title, /Píldora 1\/3 · Prelectura/);
  assert.match(payload.body, /Explorar títulos/);
  assert.equal(payload.url, "/dosis?dose=dose_123");

  assert.equal(
    isNonStudyableAnecdote(
      "Las historias de Jader y Alina",
      "Dos profesores invitados cuentan cómo les cambió la vida acceder a la educación superior."
    ),
    true
  );
  assert.equal(
    isNonStudyableAnecdote("Objetivos SMART", "Formular metas específicas y medibles."),
    false
  );
});

test("Integration - DailyDose: genera 3 conceptos nuevos + repaso vencido y sincroniza progreso", async () => {
  const suffix = Date.now().toString();
  const user = await prisma.user.create({
    data: {
      name: "Estudiante Dosis",
      email: `dose_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveDose123!"),
    },
  });

  try {
    const subject = await prisma.subject.create({
      data: { userId: user.id, name: `Lectura Dosis ${suffix}`, emoji: "🧠" },
    });

    const task = await prisma.taskAssignment.create({
      data: {
        subjectId: subject.id,
        title: `Taller Próximo ${suffix}`,
        dueDate: new Date("2026-12-14T23:59:00Z"),
      },
    });

    const topic = await prisma.studyTopic.create({
      data: {
        subjectId: subject.id,
        externalKey: `lectura-dosis-${suffix}`,
        title: "Lectura Crítica",
        conceptsJson: JSON.stringify([
          {
            id: "c_1",
            title: "Prelectura",
            plainExplanation: "Mirar títulos y subtítulos antes de leer.",
            everydayExample: "Ver el tráiler antes de la película.",
            technicalDefinition: "Fase exploratoria previa a la lectura analítica.",
          },
          {
            id: "c_2",
            title: "Lectura crítica",
            plainExplanation: "Cuestionar qué evidencia respalda cada afirmación.",
            everydayExample: "Verificar una noticia antes de compartirla.",
            technicalDefinition: "Evaluación inferencial y argumentativa del discurso.",
          },
          {
            id: "c_3",
            title: "Poslectura",
            plainExplanation: "Resumir la idea central con tus propias palabras.",
            everydayExample: "Explicarle el capítulo a un amigo en 1 minuto.",
            technicalDefinition: "Fase de síntesis metacognitiva posterior a la lectura.",
          },
          {
            id: "c_4",
            title: "Paráfrasis",
            plainExplanation: "Decir lo mismo con otras palabras sin cambiar el sentido.",
            everydayExample: "Traducir una regla difícil a lenguaje sencillo.",
            technicalDefinition: "Reformulacion semántica fiel al texto fuente.",
          },
        ]),
      },
    });

    await prisma.taskStudyTopic.create({
      data: {
        taskId: task.id,
        topicId: topic.id,
      },
    });

    // Simular un concepto ya visto antes y vencido para repaso hoy
    await prisma.conceptMemoryState.create({
      data: {
        userId: user.id,
        topicId: topic.id,
        subjectId: subject.id,
        conceptId: "c_4",
        title: "Paráfrasis",
        plainExplanation: "Decir lo mismo con otras palabras sin cambiar el sentido.",
        everydayExample: "Traducir una regla difícil a lenguaje sencillo.",
        technicalDefinition: "Reformulacion semántica fiel al texto fuente.",
        masteryStage: 1,
        intervalDays: 1,
        repetitions: 1,
        correctCount: 1,
        nextReviewDate: "2026-12-09",
      },
    });

    const dose = await getOrBuildDailyDoseForUser(user.id, "2026-12-10");
    assert.ok(dose);
    assert.equal(dose.newTargetCount, 3);
    assert.equal(dose.items.filter((i) => i.kind === "NEW").length, 3);
    assert.equal(dose.items.filter((i) => i.kind === "REVIEW").length, 1);

    const firstNew = dose.items.find((i) => i.kind === "NEW")!;
    const ans = await submitDailyDoseAnswerAction(
      firstNew.id,
      firstNew.quickQuiz.correctOptionId,
      user.id
    );
    assert.equal(ans.success, true);
    if (ans.success) {
      assert.equal(ans.data.wasCorrect, true);
      assert.equal(ans.data.masteryStage, 1);
      assert.equal(ans.data.currentStreak, 1);
    }

    const mem = await prisma.conceptMemoryState.findUnique({
      where: {
        userId_topicId_conceptId: {
          userId: user.id,
          topicId: topic.id,
          conceptId: firstNew.conceptId,
        },
      },
    });
    assert.ok(mem);
    assert.equal(mem.masteryStage, 1);

    const prog = await prisma.studentTopicProgress.findUnique({
      where: { userId_topicId: { userId: user.id, topicId: topic.id } },
    });
    assert.ok(prog);
    const understood = parseUnderstoodConceptIds(prog.understoodConceptIdsJson);
    assert.ok(understood.includes(firstNew.conceptId));
  } finally {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  }
});
