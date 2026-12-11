import test from "node:test";
import assert from "node:assert/strict";
import {
  extractUnitChronologicalOrder,
  groupTopicsByUnit,
} from "../../src/lib/study-plan";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";
import { generateMcpApiKey, McpAuthContext, parseScopes } from "../../src/lib/mcp-auth";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";
import { getStudyTopicsForSubject } from "../../src/server/study-plan-queries";
import {
  setStudentTopicMasteryAction,
  toggleConceptUnderstoodAction,
} from "../../src/server/study-plan-actions";

async function callMcp(auth: McpAuthContext, name: string, args: Record<string, unknown>) {
  const res = await handleMcpJsonRpc(
    { jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name, arguments: args } },
    auth
  );
  if (res?.error) {
    throw new Error((res.error as { message?: string }).message || JSON.stringify(res.error));
  }
  const text = ((res?.result as { content: Array<{ text: string }> }).content[0]).text;
  return JSON.parse(text);
}

test("Unit - KnowledgeTree: ordenamiento cronológico de semanas y unidades", () => {
  assert.equal(extractUnitChronologicalOrder("Semana 1"), 1);
  assert.equal(extractUnitChronologicalOrder("Semana 2"), 2);
  assert.equal(extractUnitChronologicalOrder("Semana 10"), 10);
  assert.equal(extractUnitChronologicalOrder("General"), 9999);

  const grouped = groupTopicsByUnit([
    { id: "d", unitLabel: "Semana 10", orderIndex: 0 },
    { id: "g", unitLabel: "General", orderIndex: 0 },
    { id: "b", unitLabel: "Semana 2", orderIndex: 0 },
    { id: "a", unitLabel: "Semana 1", orderIndex: 0 },
  ]);

  assert.deepEqual(
    grouped.map((g) => g.unitLabel),
    ["Semana 1", "Semana 2", "Semana 10", "General"]
  );
});

test("Integration - KnowledgeTree: parentExternalKey, conceptos dentro del tema y semáforo mixto", async () => {
  const suffix = Date.now().toString();
  const user = await prisma.user.create({
    data: {
      name: "Estudiante Árbol QA",
      email: `tree_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveTree123!"),
    },
  });

  try {
    const subject = await prisma.subject.create({
      data: { userId: user.id, name: `Lectura Árbol ${suffix}`, emoji: "🌳" },
    });

    const { keyHash, keyPrefix } = generateMcpApiKey();
    const keyRow = await prisma.mcpApiKey.create({
      data: {
        userId: user.id,
        name: "Tree MCP Test",
        keyPrefix,
        keyHash,
        scopes: "read,write,delete",
      },
    });
    const auth: McpAuthContext = {
      userId: user.id,
      keyId: keyRow.id,
      scopes: parseScopes("read,write,delete"),
    };

    await callMcp(auth, "upsert_study_topic", {
      subjectId: subject.id,
      externalKey: "sem1_bases",
      unitLabel: "Semana 1",
      orderIndex: 0,
      title: "Fundamentos de comprensión",
      concepts: [{ id: "c_base", title: "Idea principal", plainExplanation: "Núcleo del texto." }],
    });

    const childRes = await callMcp(auth, "upsert_study_topic", {
      subjectId: subject.id,
      externalKey: "sem2_tipos_lectura",
      parentExternalKey: "sem1_bases",
      unitLabel: "Semana 2",
      orderIndex: 1,
      title: "Tipos de lectura",
      concepts: [
        { id: "c_lit", title: "Lectura literal", plainExplanation: "Lo que dice el texto." },
        { id: "c_inf", title: "Lectura inferencial", plainExplanation: "Lo que se deduce." },
        { id: "c_cri", title: "Lectura crítica", plainExplanation: "Evaluar argumentos." },
      ],
    });

    const loaded = await getStudyTopicsForSubject(subject.id, user.id);
    assert.equal(loaded.topics.length, 2);

    const child = loaded.topics.find((t) => t.id === childRes.topic.id);
    assert.ok(child);
    assert.equal(child.parentExternalKey, "sem1_bases");
    assert.equal(child.concepts?.length, 3);
    assert.equal(child.masteryStatus, "NOT_STARTED");

    // 1 concepto -> automático a IN_PROGRESS (amarillo)
    const r1 = await toggleConceptUnderstoodAction(child.id, "c_lit", true, user.id);
    assert.equal(r1.success, true);
    if (r1.success) assert.equal(r1.data.masteryStatus, "IN_PROGRESS");

    // Todos los conceptos -> automático a MASTERED (verde)
    await toggleConceptUnderstoodAction(child.id, "c_inf", true, user.id);
    const r3 = await toggleConceptUnderstoodAction(child.id, "c_cri", true, user.id);
    assert.equal(r3.success, true);
    if (r3.success) assert.equal(r3.data.masteryStatus, "MASTERED");

    // Sobrescritura manual mixta -> vuelve a IN_PROGRESS (amarillo)
    const manual = await setStudentTopicMasteryAction(child.id, "IN_PROGRESS", user.id);
    assert.equal(manual.success, true);

    const afterManual = await getStudyTopicsForSubject(subject.id, user.id);
    assert.equal(
      afterManual.topics.find((t) => t.id === child.id)?.masteryStatus,
      "IN_PROGRESS"
    );
  } finally {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  }
});
