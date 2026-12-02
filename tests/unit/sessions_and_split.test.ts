import test from "node:test";
import assert from "node:assert/strict";
import {
  formatSessionDuration,
  isDeliverableTaskType,
  isExamTaskType,
  parseSessionTopics,
} from "../../src/lib/sessions";
import { prisma } from "../../src/lib/prisma";
import { createTaskAction } from "../../src/server/actions";
import { getTodayOverview, searchSpotlight } from "../../src/server/queries";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";
import { generateMcpApiKey, parseScopes } from "../../src/lib/mcp-auth";
import { hashPassword } from "../../src/lib/auth";

test("Unit - Sessions & TaskSplit: helpers puros de duración, temas y clasificación", () => {
  assert.equal(formatSessionDuration(3720), "1h 2m");
  assert.equal(formatSessionDuration(900), "15 min");
  assert.equal(isExamTaskType("EXAM"), true);
  assert.equal(isExamTaskType("QUIZ"), true);
  assert.equal(isExamTaskType("HOMEWORK"), false);
  assert.equal(isDeliverableTaskType("HOMEWORK"), true);
  assert.equal(isDeliverableTaskType("READING"), true);
  assert.equal(isDeliverableTaskType("EXAM"), false);

  const topics = parseSessionTopics(
    JSON.stringify([
      { title: "Tema B", easyExplanation: "Exp B", teacherExamples: "Ej B", startMinute: 20 },
      { title: "Tema A", easyExplanation: "Exp A", teacherExamples: "Ej A", startMinute: 5 },
    ])
  );
  assert.equal(topics[0].title, "Tema A");
  assert.equal(topics[1].title, "Tema B");
});

test("Integration/Unit - Sessions & Entregas/Parciales: MCP CRUD, Spotlight y separación en Hoy", async () => {
  const suffix = Date.now().toString();
  const user = await prisma.user.create({
    data: {
      name: "Estudiante Sesiones",
      email: `sess_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveSess123!"),
    },
  });

  const subject = await prisma.subject.create({
    data: { userId: user.id, name: `Comunicación ${suffix}`, emoji: "🎙️" },
  });

  const { keyHash, keyPrefix } = generateMcpApiKey();
  const keyRow = await prisma.mcpApiKey.create({
    data: {
      userId: user.id,
      name: "Sessions MCP",
      keyPrefix,
      keyHash,
      scopes: "read,write,delete",
    },
  });
  const auth = {
    userId: user.id,
    keyId: keyRow.id,
    scopes: parseScopes("read,write,delete"),
  };

  try {
    // 1. Crear una entrega (HOMEWORK) y un parcial (EXAM)
    await createTaskAction({
      subjectId: subject.id,
      title: `Taller Entrega ${suffix}`,
      type: "HOMEWORK",
      dueDate: new Date("2026-12-10T12:00:00Z"),
      dueTime: "23:59",
    });
    await createTaskAction({
      subjectId: subject.id,
      title: `Examen Parcial ${suffix}`,
      type: "EXAM",
      dueDate: new Date("2026-12-11T12:00:00Z"),
      dueTime: "12:00",
    });

    const today = await getTodayOverview(user.id);
    assert.ok(today.upcomingDeliverables.some((t) => t.title === `Taller Entrega ${suffix}`));
    assert.equal(today.upcomingDeliverables.some((t) => t.title === `Examen Parcial ${suffix}`), false);
    assert.ok(today.upcomingExams.some((t) => t.title === `Examen Parcial ${suffix}`));
    assert.equal(today.upcomingExams.some((t) => t.title === `Taller Entrega ${suffix}`), false);

    // 2. MCP list_deliverables & list_exams
    const mcpDeliv = await handleMcpJsonRpc(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_deliverables", arguments: {} } },
      auth
    );
    const delivText = ((mcpDeliv?.result as { content: Array<{ text: string }> }).content[0]).text;
    assert.ok(delivText.includes(`Taller Entrega ${suffix}`));
    assert.equal(delivText.includes(`Examen Parcial ${suffix}`), false);

    const mcpExams = await handleMcpJsonRpc(
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_exams", arguments: {} } },
      auth
    );
    const examsText = ((mcpExams?.result as { content: Array<{ text: string }> }).content[0]).text;
    assert.ok(examsText.includes(`Examen Parcial ${suffix}`));
    assert.equal(examsText.includes(`Taller Entrega ${suffix}`), false);

    // 3. MCP create_session, get_session, update_session, Spotlight & delete_session
    const createSess = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "create_session",
          arguments: {
            subjectId: subject.id,
            title: `Sesión Prueba ${suffix}`,
            durationSeconds: 1800,
            transcript: `Texto completo de transcripción con palabra_clave_${suffix}.`,
            topics: [
              {
                title: "Introducción",
                easyExplanation: "Resumen fácil",
                teacherExamples: "Ejemplo real",
                startMinute: 2,
              },
            ],
            status: "READY",
          },
        },
      },
      auth
    );
    const session = JSON.parse(((createSess?.result as { content: Array<{ text: string }> }).content[0]).text);
    assert.equal(session.title, `Sesión Prueba ${suffix}`);

    const spotlight = await searchSpotlight(`palabra_clave_${suffix}`, user.id);
    assert.ok(spotlight.sessions.some((s) => s.id === session.id));

    await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "delete_session", arguments: { sessionId: session.id } },
      },
      auth
    );
  } finally {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  }
});
