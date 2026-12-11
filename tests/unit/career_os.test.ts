import test from "node:test";
import assert from "node:assert/strict";
import {
  computeCareerSummary,
  computeGradeSurvival,
} from "../../src/lib/grades-survival";
import { getBogotaDateIso } from "../../src/lib/daily-dose";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";
import { McpAuthContext, parseScopes } from "../../src/lib/mcp-auth";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";
import {
  markCampusAlertReadAction,
  reinforceTopicInDailyDoseAction,
  updateSubjectCareerMetaAction,
} from "../../src/server/career-actions";

async function callMcp(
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
  if (res?.error) {
    const errObj = res.error as { message?: string };
    throw new Error(errObj.message || JSON.stringify(res.error));
  }
  const text = (res?.result as { content: Array<{ text: string }> }).content[0]
    .text;
  return JSON.parse(text);
}

test("Unit - Career OS: computeGradeSurvival estados SAFE, ON_TRACK, AT_RISK, IMPOSSIBLE y COMPLETED", () => {
  const safe = computeGradeSurvival(
    [
      { name: "Parcial 1", weight: 70, score: 4.5, maxScore: 5.0 },
      { name: "Final", weight: 30, score: null, maxScore: 5.0 },
    ],
    4.3
  );
  assert.equal(safe.status, "SAFE");
  assert.equal(safe.currentWeightedScore, 3.15);
  assert.equal(safe.neededToPass30, 0);
  assert.equal(safe.neededForTarget, 3.83);

  const onTrack = computeGradeSurvival(
    [
      { name: "Parcial 1", weight: 40, score: 3.5, maxScore: 5.0 },
      { name: "Final", weight: 60, score: null, maxScore: 5.0 },
    ],
    4.3
  );
  assert.equal(onTrack.status, "ON_TRACK");
  assert.equal(onTrack.currentAverageOn5, 3.5);
  assert.equal(onTrack.neededToPass30, 2.67);
  assert.equal(onTrack.neededForTarget, 4.83);

  const atRisk = computeGradeSurvival(
    [
      { name: "Parcial 1", weight: 50, score: 40, maxScore: 100 },
      { name: "Final", weight: 50, score: null, maxScore: 100 },
    ],
    4.0
  );
  assert.equal(atRisk.status, "AT_RISK");
  assert.equal(atRisk.currentAverageOn5, 2);
  assert.equal(atRisk.neededToPass30, 4);
  assert.equal(atRisk.neededForTarget, 6);

  const impossible = computeGradeSurvival(
    [
      { name: "Parcial 1", weight: 70, score: 1.5, maxScore: 5.0 },
      { name: "Final", weight: 30, score: null, maxScore: 5.0 },
    ],
    4.3
  );
  assert.equal(impossible.status, "IMPOSSIBLE");
  assert.equal(impossible.neededToPass30, 6.5);

  const completed = computeGradeSurvival(
    [
      { name: "Parcial 1", weight: 50, score: 4.0, maxScore: 5.0 },
      { name: "Final", weight: 50, score: 4.2, maxScore: 5.0 },
    ],
    4.3
  );
  assert.equal(completed.status, "COMPLETED");
  assert.equal(completed.remainingWeight, 0);
  assert.equal(completed.neededToPass30, null);
  assert.equal(completed.neededForTarget, null);
  assert.equal(completed.currentAverageOn5, 4.1);
});

test("Unit - Career OS: computeCareerSummary créditos multi-semestre y GPA histórico ponderado", () => {
  const summary = computeCareerSummary([
    {
      id: "s1",
      name: "Cálculo I",
      semesterLabel: "2026-1",
      credits: 4,
      isArchived: true,
      currentAverageOn5: 4.0,
    },
    {
      id: "s2",
      name: "Álgebra",
      semesterLabel: "2026-1",
      credits: 2,
      isArchived: true,
      currentAverageOn5: 4.6,
    },
    {
      id: "s3",
      name: "Cálculo II",
      semesterLabel: "2026-2",
      credits: 4,
      isArchived: false,
      currentAverageOn5: 4.5,
    },
    {
      id: "s4",
      name: "Electiva",
      semesterLabel: "2026-2",
      credits: 2,
      isArchived: false,
      currentAverageOn5: null,
    },
  ]);

  assert.equal(summary.totalCredits, 12);
  assert.equal(summary.activeCredits, 6);
  // Weighted GPA across graded subjects: (4*4.0 + 2*4.6 + 4*4.5) / (4+2+4) = 43.2 / 10 = 4.32
  assert.equal(summary.historicalGpa, 4.32);
  assert.equal(summary.semesters.length, 2);

  const sem1 = summary.semesters.find((s) => s.semesterLabel === "2026-1");
  assert.ok(sem1);
  assert.equal(sem1.subjectsCount, 2);
  assert.equal(sem1.credits, 6);
  // (4*4.0 + 2*4.6) / 6 = 25.2 / 6 = 4.2
  assert.equal(sem1.gpa, 4.2);

  const sem2 = summary.semesters.find((s) => s.semesterLabel === "2026-2");
  assert.ok(sem2);
  assert.equal(sem2.subjectsCount, 2);
  assert.equal(sem2.credits, 6);
  assert.equal(sem2.gpa, 4.5);
});

test("Integration - Career OS: MCP alerts/grades/subject + acciones servidor y limpieza completa", async () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const user = await prisma.user.create({
    data: {
      name: "QA Career OS",
      email: `qa_career_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveCareerQA123!"),
    },
  });

  try {
    const subject = await prisma.subject.create({
      data: {
        userId: user.id,
        name: `Ecuaciones ${suffix}`,
        emoji: "📐",
        semesterLabel: "2026-2",
        credits: 3,
        targetGrade: 4.3,
      },
    });

    const auth: McpAuthContext = {
      userId: user.id,
      keyId: `qa-key-${suffix}`,
      scopes: parseScopes("read,write"),
    };

    const alert = (await callMcp(auth, "upsert_campus_alert", {
      externalKey: `campus-alert-${suffix}`,
      subjectId: subject.id,
      category: "EXAM",
      title: "Parcial reprogramado al viernes",
      summary: "El salón cambió al bloque 20, aula 304.",
      campusUrl: "https://campus.example.edu/alert/1",
    })) as { id: string; isRead: boolean; title: string };
    assert.ok(alert.id);
    assert.equal(alert.isRead, false);

    const listedAll = (await callMcp(auth, "list_campus_alerts", {
      unreadOnly: false,
    })) as Array<{ id: string }>;
    assert.equal(
      listedAll.some((a) => a.id === alert.id),
      true
    );

    const readRes = await markCampusAlertReadAction(alert.id, user.id);
    assert.equal(readRes.success, true);

    const listedUnread = (await callMcp(auth, "list_campus_alerts", {
      unreadOnly: true,
    })) as Array<{ id: string }>;
    assert.equal(
      listedUnread.some((a) => a.id === alert.id),
      false
    );

    const synced = (await callMcp(auth, "sync_subject_grades", {
      subjectId: subject.id,
      targetGrade: 4.4,
      items: [
        { name: "Parcial 1", weight: 40, score: 3.6, maxScore: 5.0 },
        { name: "Parcial 2", weight: 60, score: null, maxScore: 5.0 },
      ],
    })) as {
      itemsCount: number;
      targetGrade: number;
      survival: { status: string; neededToPass30: number };
    };
    assert.equal(synced.itemsCount, 2);
    assert.equal(synced.targetGrade, 4.4);
    assert.equal(synced.survival.status, "ON_TRACK");

    const mcpUpdated = (await callMcp(auth, "update_subject", {
      subjectId: subject.id,
      semesterLabel: "2026-1",
      credits: 4,
      targetGrade: 4.5,
      isArchived: true,
    })) as {
      semesterLabel: string;
      credits: number;
      targetGrade: number;
      isArchived: boolean;
    };
    assert.equal(mcpUpdated.semesterLabel, "2026-1");
    assert.equal(mcpUpdated.credits, 4);
    assert.equal(mcpUpdated.targetGrade, 4.5);
    assert.equal(mcpUpdated.isArchived, true);

    const metaRes = await updateSubjectCareerMetaAction(
      subject.id,
      {
        semesterLabel: "2026-2",
        credits: 5,
        targetGrade: 4.2,
        isArchived: false,
      },
      user.id
    );
    assert.equal(metaRes.success, true);

    const dbSubject = await prisma.subject.findUnique({
      where: { id: subject.id },
      select: {
        semesterLabel: true,
        credits: true,
        targetGrade: true,
        isArchived: true,
      },
    });
    assert.deepEqual(dbSubject, {
      semesterLabel: "2026-2",
      credits: 5,
      targetGrade: 4.2,
      isArchived: false,
    });

    const reinforceRes = await reinforceTopicInDailyDoseAction({
      subjectId: subject.id,
      title: "Transformada de Laplace",
      plainExplanation: "Convierte ecuaciones diferenciales en algebraicas.",
      explicitUserId: user.id,
    });
    assert.equal(reinforceRes.success, true);

    const todayIso = getBogotaDateIso();
    const memory = await prisma.conceptMemoryState.findUnique({
      where: {
        userId_topicId_conceptId: {
          userId: user.id,
          topicId: "manual",
          conceptId: "transformada-de-laplace",
        },
      },
    });
    assert.ok(memory);
    assert.equal(memory.nextReviewDate, todayIso);
    assert.equal(memory.subjectId, subject.id);
  } finally {
    await prisma.user.delete({ where: { id: user.id } });
  }
});

test("Integration - MCP Cleanup Tools: delete_campus_alert y delete_subject con scope y aislamiento", async () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const owner = await prisma.user.create({
    data: {
      name: "QA Cleanup Owner",
      email: `qa_cleanup_owner_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveOwner123!"),
    },
  });
  const intruder = await prisma.user.create({
    data: {
      name: "QA Cleanup Intruder",
      email: `qa_cleanup_intruder_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveIntruder123!"),
    },
  });

  try {
    const ownerWriteOnly: McpAuthContext = {
      userId: owner.id,
      keyId: `qa-write-${suffix}`,
      scopes: parseScopes("read,write"),
    };
    const ownerFull: McpAuthContext = {
      userId: owner.id,
      keyId: `qa-full-${suffix}`,
      scopes: parseScopes("read,write,delete"),
    };
    const intruderFull: McpAuthContext = {
      userId: intruder.id,
      keyId: `qa-intruder-${suffix}`,
      scopes: parseScopes("read,write,delete"),
    };

    const subject = await prisma.subject.create({
      data: {
        userId: owner.id,
        name: `[PRUEBA] Jarvis Temp ${suffix}`,
        emoji: "🧪",
        isArchived: true,
      },
    });

    await prisma.notePage.create({
      data: { subjectId: subject.id, title: "Apunte Temp", freeContent: "Contenido" },
    });
    await prisma.taskAssignment.create({
      data: { subjectId: subject.id, title: "Entrega Temp", dueDate: new Date("2026-12-20T00:00:00Z") },
    });
    const topic = await prisma.studyTopic.create({
      data: { subjectId: subject.id, externalKey: `tmp_${suffix}`, title: "Tema Temp" },
    });
    await prisma.gradeItem.create({
      data: { subjectId: subject.id, name: "Corte 1 Temp", weightPercent: 50, score: 4.0, maxScore: 5.0 },
    });
    await prisma.conceptMemoryState.create({
      data: {
        userId: owner.id,
        topicId: topic.id,
        subjectId: subject.id,
        conceptId: "c_temp",
        title: "Concepto Temp",
        plainExplanation: "Temp",
        nextReviewDate: "2026-12-11",
      },
    });

    const a1 = (await callMcp(ownerFull, "upsert_campus_alert", {
      externalKey: `test_alert_key_${suffix}`,
      subjectId: subject.id,
      category: "ANNOUNCEMENT",
      title: "Alerta por externalKey",
    })) as { id: string; externalKey: string };

    const a2 = (await callMcp(ownerFull, "upsert_campus_alert", {
      externalKey: `test_alert_id_${suffix}`,
      subjectId: subject.id,
      category: "FORUM",
      title: "Alerta por id",
    })) as { id: string; externalKey: string };

    // Rechaza sin scope "delete"
    await assert.rejects(() =>
      callMcp(ownerWriteOnly, "delete_campus_alert", { externalKey: a1.externalKey })
    );
    await assert.rejects(() =>
      callMcp(ownerWriteOnly, "delete_subject", { subjectId: subject.id })
    );

    // Rechaza aislamiento entre usuarios
    await assert.rejects(() =>
      callMcp(intruderFull, "delete_campus_alert", { id: a1.id })
    );
    await assert.rejects(() =>
      callMcp(intruderFull, "delete_subject", { subjectId: subject.id })
    );

    // Borrar alerta por externalKey
    const del1 = (await callMcp(ownerFull, "delete_campus_alert", {
      externalKey: `test_alert_key_${suffix}`,
    })) as { deleted: boolean; alert: { id: string; externalKey: string; title: string } };
    assert.equal(del1.deleted, true);
    assert.equal(del1.alert.id, a1.id);
    assert.equal(del1.alert.title, "Alerta por externalKey");

    // Borrar alerta por id
    const del2 = (await callMcp(ownerFull, "delete_campus_alert", {
      id: a2.id,
    })) as { deleted: boolean; alert: { id: string } };
    assert.equal(del2.deleted, true);
    assert.equal(del2.alert.id, a2.id);

    assert.equal(
      await prisma.campusAlert.count({ where: { id: { in: [a1.id, a2.id] } } }),
      0
    );

    // Volver a crear una alerta ligada a la materia para verificar limpieza en delete_subject
    await callMcp(ownerFull, "upsert_campus_alert", {
      externalKey: `linked_alert_${suffix}`,
      subjectId: subject.id,
      title: "Alerta ligada",
    });

    const delSubj = (await callMcp(ownerFull, "delete_subject", {
      subjectId: subject.id,
    })) as {
      deleted: boolean;
      subject: { id: string; name: string };
      deletedCounts: {
        notes: number;
        tasks: number;
        studyTopics: number;
        grades: number;
        campusAlerts: number;
        memoryStates: number;
      };
    };
    assert.equal(delSubj.deleted, true);
    assert.equal(delSubj.subject.id, subject.id);
    assert.equal(delSubj.deletedCounts.notes, 1);
    assert.equal(delSubj.deletedCounts.tasks, 1);
    assert.equal(delSubj.deletedCounts.studyTopics, 1);
    assert.equal(delSubj.deletedCounts.grades, 1);
    assert.equal(delSubj.deletedCounts.campusAlerts, 1);
    assert.equal(delSubj.deletedCounts.memoryStates, 1);

    assert.equal(await prisma.subject.count({ where: { id: subject.id } }), 0);
    assert.equal(await prisma.campusAlert.count({ where: { subjectId: subject.id } }), 0);
    assert.equal(await prisma.conceptMemoryState.count({ where: { subjectId: subject.id } }), 0);
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: [owner.id, intruder.id] } } });
  }
});
