import { test } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";
import { generateMcpApiKey, McpAuthContext, parseScopes } from "../../src/lib/mcp-auth";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";
import {
  computeGoalProgressPercent,
  computeTaskReadiness,
  groupTopicsByUnit,
  normalizeExternalKey,
  toggleGoalCriterion,
} from "../../src/lib/study-plan";
import {
  getLearningGoalsForUser,
  getStudyTopicsForSubject,
} from "../../src/server/study-plan-queries";
import { setStudentTopicMasteryAction } from "../../src/server/study-plan-actions";

async function callTool(
  auth: McpAuthContext,
  name: string,
  args: Record<string, unknown>
) {
  const res = await handleMcpJsonRpc(
    {
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args },
    },
    auth
  );
  assert.ok(res && "result" in res && res.result, `Expected result for tool ${name}`);
  const text = ((res.result as { content: Array<{ text: string }> }).content[0]).text;
  return JSON.parse(text);
}

test("Unit - StudyPlan: helpers puros de claves, agrupación, disponibilidad y criterios", () => {
  assert.equal(normalizeExternalKey("  Sem2:Falacias!  "), "sem2:falacias");
  assert.equal(normalizeExternalKey("  Semana 2 Falacias!  "), "semana_2_falacias");
  assert.equal(normalizeExternalKey(""), null);

  const grouped = groupTopicsByUnit([
    { unitLabel: "Semana 2", orderIndex: 1, title: "B" },
    { unitLabel: "Semana 1", orderIndex: 0, title: "A" },
    { unitLabel: "Semana 2", orderIndex: 2, title: "C" },
  ]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].unitLabel, "Semana 1");
  assert.equal(grouped[1].items.length, 2);

  const readiness = computeTaskReadiness([
    { masteryStatus: "MASTERED" },
    { masteryStatus: "IN_PROGRESS" },
    { masteryStatus: "NOT_STARTED" },
  ]);
  assert.deepEqual(readiness, {
    total: 3,
    mastered: 1,
    inProgress: 1,
    notStarted: 1,
    percent: 33,
    isReady: false,
  });

  const toggled = toggleGoalCriterion(
    [
      { id: "c1", label: "Uno", done: false },
      { id: "c2", label: "Dos", done: true },
    ],
    "c1"
  );
  assert.equal(toggled[0].done, true);
  assert.equal(computeGoalProgressPercent(2, 3), 67);
});

test("Integration - StudyPlan & Campus MCP: temario idempotente, metas sugeridas y aislamiento en Grupo", async () => {
  const suffix = Date.now().toString();
  const monitor = await prisma.user.create({
    data: {
      name: "Monitor StudyPlan",
      email: `sp_mon_${suffix}@test.local`,
      passwordHash: hashPassword("Clave123!"),
    },
  });
  const classmate = await prisma.user.create({
    data: {
      name: "Compañero StudyPlan",
      email: `sp_stu_${suffix}@test.local`,
      passwordHash: hashPassword("Clave123!"),
    },
  });

  const cohort = await prisma.cohortGroup.create({
    data: {
      name: `Cohorte SP ${suffix}`,
      inviteCode: `U-SP${suffix.slice(-5)}`,
      createdById: monitor.id,
      members: {
        create: [
          { userId: monitor.id, role: "MONITOR" },
          { userId: classmate.id, role: "STUDENT" },
        ],
      },
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: monitor.id,
      cohortId: cohort.id,
      name: `Lógica Campus ${suffix}`,
      emoji: "🧠",
    },
  });

  const { keyHash, keyPrefix } = generateMcpApiKey();
  const keyRow = await prisma.mcpApiKey.create({
    data: {
      userId: monitor.id,
      name: "Campus Agent",
      keyPrefix,
      keyHash,
      scopes: "read,write,delete",
    },
  });

  const auth = {
    userId: monitor.id,
    keyId: keyRow.id,
    scopes: parseScopes("read,write,delete"),
  };

  try {
    // 1. Sincronización idempotente de temario vía MCP
    const sync1 = await callTool(auth, "sync_study_roadmap", {
      subjectId: subject.id,
      topics: [
        {
          externalKey: "sem1_proposiciones",
          unitLabel: "Semana 1",
          orderIndex: 0,
          title: "Proposiciones y conectivos",
          learningOutcome: "Traducir enunciados a lógica formal",
          estimatedMinutes: 35,
        },
        {
          externalKey: "sem2_falacias",
          unitLabel: "Semana 2",
          orderIndex: 1,
          title: "Falacias informales",
          learningOutcome: "Detectar errores argumentativos en noticias",
          estimatedMinutes: 40,
        },
      ],
    });
    assert.equal(sync1.createdCount, 2);
    assert.equal(sync1.updatedCount, 0);

    // Segunda sincronización: actualiza sin duplicar
    const sync2 = await callTool(auth, "sync_study_roadmap", {
      subjectId: subject.id,
      topics: [
        {
          externalKey: "sem1_proposiciones",
          unitLabel: "Semana 1",
          orderIndex: 0,
          title: "Proposiciones y tablas de verdad",
          learningOutcome: "Construir tablas de verdad",
          estimatedMinutes: 45,
        },
      ],
    });
    assert.equal(sync2.createdCount, 0);
    assert.equal(sync2.updatedCount, 1);

    // 2. Crear tarea con topicExternalKeys desde MCP y verificar vínculo
    const task = await callTool(auth, "create_task", {
      subjectId: subject.id,
      title: `Taller Falacias ${suffix}`,
      type: "HOMEWORK",
      dueDate: "2026-12-10",
      dueTime: "23:59",
      steps: ["Leer el artículo", "Identificar 3 falacias"],
      topicExternalKeys: ["sem2_falacias"],
    });
    assert.equal(task.cohortId, cohort.id);

    // 3. Compañero ve el temario oficial del grupo y marca su dominio de forma privada
    const classmateRoadmap = await getStudyTopicsForSubject(subject.id, classmate.id);
    assert.equal(classmateRoadmap.topics.length, 2);
    assert.equal(classmateRoadmap.canManage, false);
    const falaciasTopic = classmateRoadmap.topics.find((t) => t.externalKey === "sem2_falacias");
    assert.ok(falaciasTopic);
    assert.equal(falaciasTopic.linkedTasks.length, 1);
    assert.equal(falaciasTopic.masteryStatus, "NOT_STARTED");

    const stuMastery = await setStudentTopicMasteryAction(
      falaciasTopic.id,
      "MASTERED",
      classmate.id
    );
    assert.equal(stuMastery.success, true);

    // Monitor sigue teniendo NOT_STARTED (aislamiento total del progreso)
    const monitorRoadmap = await getStudyTopicsForSubject(subject.id, monitor.id);
    const monFalacias = monitorRoadmap.topics.find((t) => t.externalKey === "sem2_falacias");
    assert.equal(monFalacias?.masteryStatus, "NOT_STARTED");

    // 4. Meta propuesta por agente llega como SUGGESTED, no vuelve a SUGGESTED tras aceptarse
    const goal1 = await callTool(auth, "upsert_learning_goal", {
      externalKey: "meta_sem2_logica",
      subjectId: subject.id,
      title: "Dominar 2 temas de Lógica esta semana",
      metricType: "TOPICS_MASTERED",
      targetValue: 2,
      unit: "temas",
      dueDate: "2026-12-12",
    });
    assert.equal(goal1.source, "AGENT");
    assert.equal(goal1.status, "SUGGESTED");

    // Monitor domina 1 tema
    await setStudentTopicMasteryAction(monFalacias!.id, "MASTERED", monitor.id);
    // Simular aceptación de meta y re-sync del agente
    await prisma.learningGoal.update({
      where: { id: goal1.id },
      data: { status: "ACTIVE" },
    });
    const goal1Resynced = await callTool(auth, "upsert_learning_goal", {
      externalKey: "meta_sem2_logica",
      subjectId: subject.id,
      title: "Dominar 2 temas de Lógica esta semana (actualizada)",
      targetValue: 2,
      unit: "temas",
    });
    assert.equal(goal1Resynced.status, "ACTIVE");

    // Verificar medición automática de TOPICS_MASTERED y privacidad frente al compañero
    const monitorGoals = await getLearningGoalsForUser(monitor.id, subject.id);
    assert.equal(monitorGoals.suggested.length, 0);
    assert.equal(monitorGoals.active.length, 1);
    assert.equal(monitorGoals.active[0].currentValue, 1);
    assert.equal(monitorGoals.active[0].progressPercent, 50);

    const classmateGoals = await getLearningGoalsForUser(classmate.id, subject.id);
    assert.equal(classmateGoals.active.length, 0);
    assert.equal(classmateGoals.suggested.length, 0);

    // 5. Diagnóstico get_study_readiness_overview
    const overview = await callTool(auth, "get_study_readiness_overview", {
      subjectId: subject.id,
    });
    assert.equal(overview.subjects.length, 1);
    assert.equal(overview.subjects[0].topicStats.mastered, 1);
    assert.equal(overview.subjects[0].upcomingTasks[0].readiness.mastered, 1);
  } finally {
    await prisma.cohortGroup.delete({ where: { id: cohort.id } }).catch(() => {});
    await prisma.user
      .deleteMany({ where: { id: { in: [monitor.id, classmate.id] } } })
      .catch(() => {});
  }
});
