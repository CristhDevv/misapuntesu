import test from "node:test";
import assert from "node:assert/strict";
import {
  formatSessionDuration,
  isDeliverableTaskType,
  isExamTaskType,
  parseSessionTopics,
  buildTranscriptSegments,
  parseSessionExtractionJson,
  parseSessionQuizJson,
  formatSessionAsNoteHtml,
  resolveSessionTopicsAfterAnalysis,
} from "../../src/lib/sessions";
import { prisma } from "../../src/lib/prisma";
import {
  createTaskAction,
  approveDetectedSessionTaskAction,
  addSessionMomentAction,
  deleteSessionMomentAction,
  generateNoteFromSessionAction,
  logSessionExamMistakeAction,
} from "../../src/server/actions";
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

test("Unit - Sessions Intelligence: segmentos, extracción IA, mini-parcial y formato HTML", () => {
  const segs = buildTranscriptSegments(
    "[05:12] Profesor: Hoy veremos la derivada.\n[12:30] Estudiante: ¿Entra en el parcial?",
    null,
    1800
  );
  assert.equal(segs.length, 2);
  assert.equal(segs[0].startMinute, 5);
  assert.equal(segs[0].speaker, "Profesor");
  assert.equal(segs[1].startMinute, 12);
  assert.equal(segs[1].speaker, "Estudiante");

  const extracted = parseSessionExtractionJson(
    '```json\n{"summaryBullets":["Idea 1"],"topics":[{"title":"Derivadas","easyExplanation":"Tasa de cambio","teacherExamples":"Velocidad","startMinute":3}],"examSignals":[{"signal":"Entra regla de la cadena","importance":"high","startMinute":15}],"detectedTasks":[{"id":"dt1","title":"Taller 3","type":"HOMEWORK","dueHint":"jueves"}],"glossary":[{"term":"Límite","definition":"Valor de aproximación"}]}\n```'
  );
  assert.equal(extracted.summaryBullets[0], "Idea 1");
  assert.equal(extracted.examSignals[0].signal, "Entra regla de la cadena");
  assert.equal(extracted.detectedTasks[0].type, "HOMEWORK");
  assert.equal(extracted.glossary[0].term, "Límite");

  const quiz = parseSessionQuizJson(
    '[{"question":"¿Qué mide la derivada?","options":["Pendiente","Área","Volumen","Masa"],"correctIndex":0,"explanation":"Es la pendiente tangente","conceptLabel":"Derivada"}]'
  );
  assert.equal(quiz.length, 1);
  assert.equal(quiz[0].correctIndex, 0);

  const html = formatSessionAsNoteHtml(
    "Clase <1>",
    extracted.summaryBullets,
    extracted.topics,
    extracted.glossary,
    extracted.examSignals
  );
  assert.ok(html.includes("Clase &lt;1&gt;"));
  assert.ok(html.includes("Entra regla de la cadena"));
  assert.ok(html.includes("Límite"));

  // Preservar temas existentes del agente frente a temas resumidos por Gemini
  const preserved = resolveSessionTopicsAfterAnalysis(
    [
      { title: "T1", easyExplanation: "E1", teacherExamples: "", startMinute: 0 },
      { title: "T2", easyExplanation: "E2", teacherExamples: "", startMinute: 5 },
    ],
    [{ title: "Macro", easyExplanation: "Resumen", teacherExamples: "", startMinute: 0 }]
  );
  assert.equal(preserved.length, 2);
  assert.equal(preserved[0].title, "T1");

  const filled = resolveSessionTopicsAfterAnalysis(
    [],
    [{ title: "Nuevo", easyExplanation: "Exp", teacherExamples: "", startMinute: 0 }]
  );
  assert.equal(filled.length, 1);
  assert.equal(filled[0].title, "Nuevo");
});

test("Integration/Unit - Sessions Studio & Agent MCP: horario activo, append, search y acciones en 1 clic", async () => {
  const suffix = Date.now().toString();
  const user = await prisma.user.create({
    data: {
      name: "Estudiante Studio",
      email: `studio_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveStudio123!"),
    },
  });
  const subject = await prisma.subject.create({
    data: { userId: user.id, name: `Cálculo ${suffix}`, emoji: "📐" },
  });
  await prisma.scheduleBlock.create({
    data: {
      userId: user.id,
      subjectId: subject.id,
      blockType: "UNIVERSITY_CLASS",
      dayOfWeek: 3,
      startTime: "10:00",
      endTime: "12:00",
      room: "Salón 302",
    },
  });

  const { keyHash, keyPrefix } = generateMcpApiKey();
  const keyRow = await prisma.mcpApiKey.create({
    data: {
      userId: user.id,
      name: "Agent MCP",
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
    // 1. get_active_class_from_schedule
    const activeRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: {
          name: "get_active_class_from_schedule",
          arguments: { dayOfWeek: 3, time: "10:30" },
        },
      },
      auth
    );
    const activeJson = JSON.parse(
      ((activeRes?.result as { content: Array<{ text: string }> }).content[0]).text
    );
    assert.equal(activeJson.activeClass.subjectId, subject.id);

    // 2. create_session + append_session_transcript + search_sessions
    const createdRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "create_session",
          arguments: {
            subjectId: subject.id,
            title: `Clase Integrales ${suffix}`,
            transcript: "Inicio de clase.",
            status: "TRANSCRIBING",
            detectedTasks: [
              { id: "det_1", title: `Taller Integrales ${suffix}`, type: "HOMEWORK", dueHint: "viernes" },
            ],
          },
        },
      },
      auth
    );
    const sess = JSON.parse(
      ((createdRes?.result as { content: Array<{ text: string }> }).content[0]).text
    );

    const appRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: {
          name: "append_session_transcript",
          arguments: {
            sessionId: sess.id,
            text: `Teorema clave_${suffix} explicado al minuto 18.`,
            segments: [{ startMinute: 18, speaker: "Profesor", text: `Teorema clave_${suffix}` }],
            durationSeconds: 2400,
            status: "READY",
          },
        },
      },
      auth
    );
    const appended = JSON.parse(
      ((appRes?.result as { content: Array<{ text: string }> }).content[0]).text
    );
    assert.equal(appended.status, "READY");
    assert.ok(appended.transcript.includes(`Teorema clave_${suffix}`));

    const searchRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: { name: "search_sessions", arguments: { query: `clave_${suffix}` } },
      },
      auth
    );
    const found = JSON.parse(
      ((searchRes?.result as { content: Array<{ text: string }> }).content[0]).text
    );
    assert.equal(found.length, 1);
    assert.equal(found[0].id, sess.id);

    // 3. Acciones de estudio: aprobar entrega, marcar/borrar momento, generar apunte y loguear error
    const approveRes = await approveDetectedSessionTaskAction(sess.id, "det_1", undefined, user.id);
    assert.equal(approveRes.success, true);

    const momRes = await addSessionMomentAction(
      sess.id,
      { tag: "exam", label: "Sale seguro", startMinute: 18 },
      user.id
    );
    assert.equal(momRes.success, true);
    if (momRes.success) {
      assert.equal(momRes.data.length, 1);
      const delMom = await deleteSessionMomentAction(sess.id, momRes.data[0].id, user.id);
      assert.equal(delMom.success, true);
      if (delMom.success) assert.equal(delMom.data.length, 0);
    }

    const noteRes = await generateNoteFromSessionAction(sess.id, "CORNELL", user.id);
    assert.equal(noteRes.success, true);

    const errRes = await logSessionExamMistakeAction(
      sess.id,
      {
        conceptLabel: "Teorema",
        whatIAnswered: "Opción B",
        correctAnswer: "Opción A",
        whyWrong: "Confusión de signo",
      },
      user.id
    );
    assert.equal(errRes.success, true);
  } finally {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  }
});
