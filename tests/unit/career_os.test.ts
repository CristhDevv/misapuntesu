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
