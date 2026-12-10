import test from "node:test";
import assert from "node:assert/strict";
import {
  buildConceptSlugId,
  buildConceptTutorPrompt,
  computeTaskConceptReadiness,
  deriveTopicMasteryFromConcepts,
  mergeTopicAndTaskConcepts,
  parseStudyConcepts,
  serializeStudyConcepts,
  toggleUnderstoodConceptId,
} from "../../src/lib/study-plan";
import { generateStudyConceptsAI } from "../../src/lib/ai/study-concepts-ai";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";
import { generateMcpApiKey, McpAuthContext, parseScopes } from "../../src/lib/mcp-auth";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";
import { getLinkedTopicsForTasks } from "../../src/server/study-plan-queries";
import { toggleConceptUnderstoodAction } from "../../src/server/study-plan-actions";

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

test("Unit - StudyConcepts: serialización, fusión tema+tarea, dominio derivado y readiness", () => {
  const rawJson = serializeStudyConcepts([
    {
      title: "Prelectura",
      plainExplanation: "Revisar títulos y subtítulos antes de leer.",
      everydayExample: "Mirar el menú antes de pedir.",
    },
    {
      title: "Poslectura",
      plainExplanation: "Resumir con tus palabras al terminar.",
      everydayExample: "Contarle la película a un amigo.",
    },
  ]);

  const parsed = parseStudyConcepts(rawJson);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].id, buildConceptSlugId("Prelectura"));

  const merged = mergeTopicAndTaskConcepts(parsed, [
    {
      id: parsed[0].id,
      title: "Prelectura",
      plainExplanation: "Revisar títulos y subtítulos antes de leer.",
      everydayExample: "Mirar el menú antes de pedir.",
      howUsedInTask: "Explica cómo haces prelectura en tu guía Canva.",
    },
  ]);
  assert.equal(merged[0].howUsedInTask, "Explica cómo haces prelectura en tu guía Canva.");
  assert.equal(merged.length, 2);

  let understood: string[] = [];
  understood = toggleUnderstoodConceptId(understood, parsed[0].id, true);
  assert.equal(deriveTopicMasteryFromConcepts(merged, understood), "IN_PROGRESS");

  understood = toggleUnderstoodConceptId(understood, parsed[1].id, true);
  assert.equal(deriveTopicMasteryFromConcepts(merged, understood), "MASTERED");

  const readiness = computeTaskConceptReadiness([
    {
      topicId: "t1",
      title: "Lectura estratégica",
      concepts: merged,
      understoodConceptIds: [parsed[0].id],
    },
  ]);
  assert.equal(readiness.totalConcepts, 2);
  assert.equal(readiness.understoodCount, 1);
  assert.equal(readiness.pendingCount, 1);
  assert.equal(readiness.pendingConcepts[0].concept.title, "Poslectura");

  const prompt = buildConceptTutorPrompt({
    conceptTitle: "Organización del tiempo",
    subjectName: "Técnicas de Aprendizaje Autónomo",
    taskContext: "Pomodoro o matriz Eisenhower",
  });
  assert.match(prompt, /1\. Definición técnica/);
  assert.match(prompt, /2\. Definición fácil de entender/);
  assert.match(prompt, /3\. Ejemplos reales y fáciles de entender/);
  assert.match(prompt, /4\. Ejercicios prácticos/);
  assert.match(prompt, /darlo por finalizado/);
});

test("Unit - StudyConcepts AI: parsea JSON de Gemini y usa fallback determinista si falla", async () => {
  const aiOk = await generateStudyConceptsAI(
    {
      subjectName: "Lectura y escritura",
      topicTitle: "Guía interactiva: técnicas de lectura",
      taskTitle: "Guía Canva",
    },
    async () =>
      JSON.stringify({
        concepts: [
          {
            title: "Prelectura",
            plainExplanation: "Explorar el texto antes de leer.",
            everydayExample: "Ver el tráiler de una película.",
            howUsedInTask: "Inclúyelo como primer paso de tu guía.",
          },
          {
            title: "Lectura analítica",
            plainExplanation: "Subrayar ideas principales y conectores.",
            everydayExample: "Resaltar lo clave de una receta.",
            howUsedInTask: "Muéstralo con un ejemplo corto.",
          },
          {
            title: "Poslectura",
            plainExplanation: "Sintetizar lo aprendido en tus palabras.",
            everydayExample: "Hacer un resumen de voz de 30 segundos.",
            howUsedInTask: "Cierras la guía con este paso.",
          },
        ],
      })
  );
  assert.equal(aiOk.usedAI, true);
  assert.equal(aiOk.concepts.length, 3);

  const fallback = await generateStudyConceptsAI(
    {
      subjectName: "Lectura",
      topicTitle: "Prelectura, Lectura y Poslectura",
      taskTitle: "Taller 1",
    },
    async () => {
      throw new Error("timeout simulado");
    }
  );
  assert.equal(fallback.usedAI, false);
  assert.ok(fallback.concepts.length >= 2);
});

test("Integration - StudyConcepts & MCP: conceptos aterrizados en tema/tarea y progreso automático", async () => {
  const suffix = Date.now().toString();
  const user = await prisma.user.create({
    data: {
      name: "Estudiante Conceptos",
      email: `concepts_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveConcepts123!"),
    },
  });

  const subject = await prisma.subject.create({
    data: { userId: user.id, name: `Lectura ${suffix}`, emoji: "📖" },
  });

  const task = await prisma.taskAssignment.create({
    data: {
      subjectId: subject.id,
      title: `Guía interactiva ${suffix}`,
      dueDate: new Date("2026-12-12T12:00:00Z"),
    },
  });

  const { keyHash, keyPrefix } = generateMcpApiKey();
  const keyRow = await prisma.mcpApiKey.create({
    data: {
      userId: user.id,
      name: "Concepts MCP Test",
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

  try {
    const topicRes = await callMcp(auth, "upsert_study_topic", {
      subjectId: subject.id,
      externalKey: "sem2_lectura_estrategica",
      unitLabel: "Semana 2",
      title: "Lectura estratégica",
      concepts: [
        {
          id: "c_prelectura",
          title: "Prelectura",
          plainExplanation: "Explorar títulos y gráficos antes de leer todo.",
          everydayExample: "Leer el índice de un libro antes de empezar.",
        },
        {
          id: "c_poslectura",
          title: "Poslectura",
          plainExplanation: "Verificar qué entendiste con un resumen propio.",
          everydayExample: "Explicar el tema sin mirar la hoja.",
        },
      ],
    });

    await callMcp(auth, "link_topics_to_task", {
      taskId: task.id,
      topics: [
        {
          externalKey: "sem2_lectura_estrategica",
          reason: "La guía pide explicar las 3 etapas de lectura.",
          requiredConcepts: [
            {
              id: "c_prelectura",
              title: "Prelectura",
              plainExplanation: "Explorar títulos y gráficos antes de leer todo.",
              howUsedInTask: "Dedica 1 diapositiva a qué hace el estudiante antes de leer.",
            },
          ],
        },
      ],
    });

    const linkedMap = await getLinkedTopicsForTasks([task.id], user.id);
    const linked = linkedMap[task.id]?.[0];
    assert.ok(linked);
    assert.equal(linked.concepts?.length, 2);
    assert.equal(
      linked.concepts?.find((c) => c.id === "c_prelectura")?.howUsedInTask,
      "Dedica 1 diapositiva a qué hace el estudiante antes de leer."
    );

    const step1 = await toggleConceptUnderstoodAction(
      topicRes.topic.id,
      "c_prelectura",
      true,
      user.id
    );
    assert.equal(step1.success, true);
    if (step1.success) {
      assert.equal(step1.data.masteryStatus, "IN_PROGRESS");
    }

    const step2 = await toggleConceptUnderstoodAction(
      topicRes.topic.id,
      "c_poslectura",
      true,
      user.id
    );
    assert.equal(step2.success, true);
    if (step2.success) {
      assert.equal(step2.data.masteryStatus, "MASTERED");
    }
  } finally {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  }
});
