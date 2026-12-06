import { test } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";
import {
  buildRescuePlan,
  CohortTaskCandidate,
  computeWeeklyProgress,
  normalizeInviteCode,
  parseCompletedStepIds,
  parseTaskSteps,
  pickNextUrgentMission,
  toggleStepInList,
} from "../../src/lib/cohort";
import {
  getCohortContextForUser,
  getCohortManagementData,
  getGuidedTodayOverview,
} from "../../src/server/cohort-queries";
import { getGradesOverview, getSubjectDetail } from "../../src/server/queries";
import {
  createCohortAction,
  createCohortAnnouncementAction,
  joinCohortByCodeAction,
} from "../../src/server/cohort-actions";
import { explainTaskEasyAction } from "../../src/server/tutor-actions";

test("Unit - Cohort Helpers: normalizeInviteCode, parseTaskSteps, toggleStepInList", () => {
  assert.equal(normalizeInviteCode("  u-ab12cd  "), "U-AB12CD");
  assert.equal(normalizeInviteCode("u-xy$9!1"), "U-XY91");

  const fromStrings = parseTaskSteps(JSON.stringify(["Leer guía", "  ", "Resolver taller"]));
  assert.deepEqual(fromStrings, [
    { id: "step-1", title: "Leer guía" },
    { id: "step-3", title: "Resolver taller" },
  ]);

  const fromObjects = parseTaskSteps(
    JSON.stringify([
      { id: "a1", title: "Paso A" },
      { title: "Paso B" },
      { id: "empty", title: "   " },
    ])
  );
  assert.deepEqual(fromObjects, [
    { id: "a1", title: "Paso A" },
    { id: "step-2", title: "Paso B" },
  ]);

  assert.deepEqual(parseTaskSteps("not-json"), []);
  assert.deepEqual(parseCompletedStepIds('["a1", 123, ""]'), ["a1"]);

  const added = toggleStepInList(["a1", "a1"], "b2");
  assert.deepEqual(added, ["a1", "b2"]);
  const removed = toggleStepInList(added, "a1");
  assert.deepEqual(removed, ["b2"]);
});

test("Unit - Cohort Helpers: pickNextUrgentMission, computeWeeklyProgress, buildRescuePlan", () => {
  // Miércoles 2026-05-13 12:00 local
  const now = new Date(2026, 4, 13, 12, 0, 0);

  const tasks: CohortTaskCandidate[] = [
    {
      id: "done-today",
      title: "Lectura completada",
      type: "READING",
      dueDate: "2026-05-13",
      dueTime: "08:00",
      estimatedMinutes: 15,
      isCompleted: true,
    },
    {
      id: "later-week",
      title: "Taller viernes",
      type: "HOMEWORK",
      dueDate: "2026-05-15",
      dueTime: "18:00",
      estimatedMinutes: 45,
      isCompleted: false,
    },
    {
      id: "today-quiz",
      title: "Quiz de hoy",
      type: "QUIZ",
      dueDate: "2026-05-13",
      dueTime: "14:00",
      estimatedMinutes: 20,
      isCompleted: false,
    },
    {
      id: "overdue-short",
      title: "Resumen atrasado corto",
      type: "READING",
      dueDate: "2026-05-11",
      dueTime: "23:59",
      estimatedMinutes: 15,
      isCompleted: false,
    },
    {
      id: "overdue-long",
      title: "Proyecto atrasado largo",
      type: "HOMEWORK",
      dueDate: "2026-05-10",
      dueTime: "23:59",
      estimatedMinutes: 90,
      isCompleted: false,
    },
  ];

  // Siguiente misión urgente: prioriza pendiente de hoy antes que viernes o atrasadas
  const next = pickNextUrgentMission(tasks, now);
  assert.equal(next?.id, "today-quiz");

  // Si solo quedan atrasadas, elige la más corta para destrabar sin estrés
  const onlyOverdue = tasks.filter((t) => t.id.startsWith("overdue"));
  const nextOverdue = pickNextUrgentMission(onlyOverdue, now);
  assert.equal(nextOverdue?.id, "overdue-short");

  // Si todas están completas, null
  assert.equal(
    pickNextUrgentMission(
      tasks.map((t) => ({ ...t, isCompleted: true })),
      now
    ),
    null
  );

  // Progreso semanal (lunes 2026-05-11 a domingo 2026-05-17):
  // done-today (ok), later-week (pending), today-quiz (pending), overdue-short (lunes, pending) -> 1 de 4 = 25%
  const weekly = computeWeeklyProgress(tasks, now);
  assert.deepEqual(weekly, { completed: 1, total: 4, percent: 25 });
  assert.deepEqual(computeWeeklyProgress([], now), { completed: 0, total: 0, percent: 0 });

  // Plan de rescate sin estrés: solo atrasadas incompletas, más corta primero, sin lenguaje de pánico
  const rescue = buildRescuePlan(tasks, now);
  assert.equal(rescue.length, 2);
  assert.equal(rescue[0].task.id, "overdue-short");
  assert.ok(rescue[0].reasonLabel.includes("victoria rápida"));
  assert.equal(rescue[1].task.id, "overdue-long");
});

test("Integration - Cohort Roles, Privacy Isolation (Steps/Tasks/Notes/Grades) & TutorUsageLog", async () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const passwordHash = hashPassword("ClaveCohort123");

  const monitor = await prisma.user.create({
    data: {
      name: "Monitor QA",
      email: `monitor_${suffix}@misapuntesu.test`,
      passwordHash,
      uiMode: "FULL",
    },
  });
  const studentA = await prisma.user.create({
    data: {
      name: "Estudiante A",
      email: `student_a_${suffix}@misapuntesu.test`,
      passwordHash,
      uiMode: "SIMPLE",
    },
  });
  const studentB = await prisma.user.create({
    data: {
      name: "Estudiante B",
      email: `student_b_${suffix}@misapuntesu.test`,
      passwordHash,
      uiMode: "SIMPLE",
    },
  });

  let cohortId = "";
  let subjectId = "";

  try {
    // 1. Crear cohorte con Monitor
    const inviteCode = `U-QA${suffix.slice(-4).toUpperCase()}`;
    const cohort = await prisma.cohortGroup.create({
      data: {
        name: `Ingeniería QA ${suffix}`,
        description: "Grupo de prueba aislado",
        inviteCode,
        createdById: monitor.id,
      },
    });
    cohortId = cohort.id;

    await prisma.cohortMember.createMany({
      data: [
        { cohortId, userId: monitor.id, role: "MONITOR" },
        { cohortId, userId: studentA.id, role: "STUDENT" },
        { cohortId, userId: studentB.id, role: "STUDENT" },
      ],
    });

    await prisma.user.updateMany({
      where: { id: { in: [monitor.id, studentA.id, studentB.id] } },
      data: { activeCohortId: cohortId },
    });

    // Verificar roles y acceso a gestión (MONITOR sí, STUDENT no, CO_MONITOR sí)
    const monitorCtx = await getCohortContextForUser(monitor.id);
    assert.equal(monitorCtx?.activeCohort?.role, "MONITOR");

    const monitorMgmt = await getCohortManagementData(cohortId, monitor.id);
    assert.ok(monitorMgmt);
    assert.equal(monitorMgmt.members.length, 3);

    const studentMgmtBefore = await getCohortManagementData(cohortId, studentA.id);
    assert.ok(studentMgmtBefore);
    assert.equal(studentMgmtBefore.myRole, "STUDENT");

    // Promover Estudiante A a CO_MONITOR y verificar que su rol se actualiza
    await prisma.cohortMember.update({
      where: { cohortId_userId: { cohortId, userId: studentA.id } },
      data: { role: "CO_MONITOR" },
    });
    const coMonitorMgmt = await getCohortManagementData(cohortId, studentA.id);
    assert.ok(coMonitorMgmt);
    assert.equal(coMonitorMgmt.myRole, "CO_MONITOR");

    // Degradar Estudiante A de vuelta a STUDENT
    await prisma.cohortMember.update({
      where: { cohortId_userId: { cohortId, userId: studentA.id } },
      data: { role: "STUDENT" },
    });
    const demotedMgmt = await getCohortManagementData(cohortId, studentA.id);
    assert.equal(demotedMgmt?.myRole, "STUDENT");

    // 2. Monitor crea materia compartida, anuncio fijado y tarea paso a paso
    const subject = await prisma.subject.create({
      data: {
        cohortId,
        userId: monitor.id,
        name: `Cálculo Diferencial ${suffix}`,
        emoji: "📐",
        color: "#007AFF",
      },
    });
    subjectId = subject.id;

    await prisma.cohortAnnouncement.create({
      data: {
        cohortId,
        authorId: monitor.id,
        title: "Bienvenida al semestre",
        body: "Revisen la guía de límites antes del viernes.",
        isPinned: true,
      },
    });

    const todayNoon = new Date();
    todayNoon.setHours(12, 0, 0, 0);

    const task = await prisma.taskAssignment.create({
      data: {
        cohortId,
        subjectId,
        title: "Taller 1: Límites",
        type: "HOMEWORK",
        dueDate: todayNoon,
        dueTime: "23:59",
        estimatedMinutes: 30,
        stepsJson: JSON.stringify([
          { id: "s1", title: "Leer páginas 10-14" },
          { id: "s2", title: "Resolver ejercicios 1 al 5" },
        ]),
      },
    });

    // 3. Aislamiento de privacidad: Student A completa pasos y marca tarea como lista
    await prisma.studentTaskProgress.create({
      data: {
        userId: studentA.id,
        taskId: task.id,
        completedStepsJson: JSON.stringify(["s1", "s2"]),
        isCompleted: true,
      },
    });

    const overviewA = await getGuidedTodayOverview(studentA.id);
    const overviewB = await getGuidedTodayOverview(studentB.id);

    assert.ok(overviewA);
    assert.ok(overviewB);
    assert.equal(overviewA.announcements.length, 1);
    assert.equal(overviewA.weeklyProgress.completed, 1);
    assert.equal(overviewA.weeklyProgress.total, 1);
    assert.equal(overviewA.completedTasks.length, 1);
    assert.equal(overviewA.nextMission, null);

    // Student B sigue viendo su tarea pendiente y 0 pasos completados
    assert.equal(overviewB.weeklyProgress.completed, 0);
    assert.equal(overviewB.weeklyProgress.total, 1);
    assert.equal(overviewB.nextMission?.id, task.id);
    assert.deepEqual(overviewB.nextMission?.completedStepIds, []);
    assert.equal(overviewB.completedTasks.length, 0);

    // 4. Aislamiento de notas personales y calificaciones en la materia compartida
    const noteA = await prisma.notePage.create({
      data: {
        subjectId,
        userId: studentA.id,
        title: "Apunte privado de A",
        freeContent: "<p>Contenido privado de A</p>",
      },
    });
    const gradeA = await prisma.gradeItem.create({
      data: {
        subjectId,
        userId: studentA.id,
        name: "Quiz privado A",
        weightPercent: 20,
        score: 4.8,
        maxScore: 5.0,
      },
    });

    const detailA = await getSubjectDetail(subjectId, studentA.id);
    const detailB = await getSubjectDetail(subjectId, studentB.id);
    assert.ok(detailA?.notes.some((n) => n.id === noteA.id));
    assert.equal(detailB?.notes.some((n) => n.id === noteA.id), false);

    const gradesA = await getGradesOverview(studentA.id);
    const gradesB = await getGradesOverview(studentB.id);
    const subGradesA = gradesA.find((s) => s.id === subjectId);
    const subGradesB = gradesB.find((s) => s.id === subjectId);
    assert.ok(subGradesA?.grades.some((g) => g.id === gradeA.id));
    assert.equal(subGradesB?.grades.some((g) => g.id === gradeA.id), false);

    // 5. Límite diario del tutor (TutorUsageLog)
    const todayIso = new Date().toISOString().slice(0, 10);
    const log = await prisma.tutorUsageLog.create({
      data: {
        userId: studentA.id,
        dateIso: todayIso,
        count: 15,
      },
    });
    assert.equal(log.count, 15);

    // 6. Acciones sin sesión activa fallan limpiamente
    const unauthCohort = await createCohortAction({ name: "Sin Sesión" });
    assert.equal(unauthCohort.success, false);
    const unauthJoin = await joinCohortByCodeAction(inviteCode);
    assert.equal(unauthJoin.success, false);
    const unauthAnn = await createCohortAnnouncementAction({
      cohortId,
      title: "No autorizado",
      body: "Sin sesión",
    });
    assert.equal(unauthAnn.success, false);
    const unauthTutor = await explainTaskEasyAction({ taskId: task.id });
    assert.equal(unauthTutor.success, false);
  } finally {
    if (subjectId) {
      await prisma.gradeItem.deleteMany({ where: { subjectId } });
      await prisma.notePage.deleteMany({ where: { subjectId } });
      await prisma.taskAssignment.deleteMany({ where: { subjectId } });
      await prisma.subject.deleteMany({ where: { id: subjectId } });
    }
    if (cohortId) {
      await prisma.cohortAnnouncement.deleteMany({ where: { cohortId } });
      await prisma.cohortMember.deleteMany({ where: { cohortId } });
      await prisma.cohortGroup.deleteMany({ where: { id: cohortId } });
    }
    await prisma.tutorUsageLog.deleteMany({
      where: { userId: { in: [monitor.id, studentA.id, studentB.id] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [monitor.id, studentA.id, studentB.id] } },
    });
  }
});
