import test from "node:test";
import assert from "node:assert/strict";
import { buildCopilotSystemPrompt } from "../../src/lib/gemini";
import {
  hasConceptTemplate,
  parseConceptTemplate,
  serializeConceptTemplate,
} from "../../src/lib/concept-template";
import { generateMcpApiKey, hashMcpToken, parseScopes } from "../../src/lib/mcp-auth";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";

test("Unit - Phase 5: Copiloto incluye reglas socráticas y modo Ponme un ejercicio", () => {
  const defaultPrompt = buildCopilotSystemPrompt({ subjects: [] });
  assert.ok(defaultPrompt.includes("NO entregues la respuesta de inmediato"));
  assert.ok(defaultPrompt.includes("paso a paso"));
  assert.ok(defaultPrompt.includes("NUNCA escribas el apunte completo por él"));

  const exercisePrompt = buildCopilotSystemPrompt(
    { subjects: [] },
    {
      mode: "exercise",
      activeNote: {
        id: "n1",
        subjectId: "s1",
        title: "Derivadas",
        subjectName: "Cálculo",
        contentPreview: "Regla de la cadena",
      },
    }
  );
  assert.ok(exercisePrompt.includes('PONME UN EJERCICIO'));
  assert.ok(exercisePrompt.includes("SUGGEST_ERROR"));
  assert.ok(exercisePrompt.includes("Derivadas"));
});

test("Unit - Phase 6: Plantilla Concepto serializa y parsea los 6 campos", () => {
  const fields = {
    whatIs: "Tasa de cambio instantánea",
    ownExample: "Velocímetro de un carro",
    memoryTrick: "Pendiente en un punto",
    commonError: "Olvidar la derivada interna",
    connections: "[[Regla de la cadena]]",
    reviewQuestion: "¿Qué representa geométricamente la derivada?",
  };

  const md = serializeConceptTemplate(fields);
  assert.equal(hasConceptTemplate(md), true);
  assert.deepEqual(parseConceptTemplate(md), fields);
});

test("Integration/Unit - Phase 7: MCP JSON-RPC autentica, respeta scopes y aísla por estudiante", async () => {
  const suffix = Date.now().toString();
  const userA = await prisma.user.create({
    data: {
      name: "Estudiante MCP A",
      email: `mcp_a_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveMcp123!"),
    },
  });
  const userB = await prisma.user.create({
    data: {
      name: "Estudiante MCP B",
      email: `mcp_b_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveMcp123!"),
    },
  });

  const subB = await prisma.subject.create({
    data: { userId: userB.id, name: `Secreto B ${suffix}`, emoji: "🔒" },
  });

  const { rawToken, keyHash, keyPrefix } = generateMcpApiKey();
  assert.equal(hashMcpToken(rawToken), keyHash);

  const keyRow = await prisma.mcpApiKey.create({
    data: {
      userId: userA.id,
      name: "Test Agent",
      keyPrefix,
      keyHash,
      scopes: "read,write",
    },
  });

  try {
    const auth = {
      userId: userA.id,
      keyId: keyRow.id,
      scopes: parseScopes("read,write"),
    };

    const initRes = await handleMcpJsonRpc({ jsonrpc: "2.0", id: 1, method: "initialize" }, auth);
    assert.ok(initRes && "result" in initRes);

    const listRes = await handleMcpJsonRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, auth);
    const tools = (listRes?.result as { tools: Array<{ name: string }> }).tools;
    assert.ok(tools.some((t) => t.name === "create_subject"));
    assert.equal(tools.some((t) => t.name === "delete_note"), false);

    const createSubRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "create_subject", arguments: { name: `MCP Física ${suffix}` } },
      },
      auth
    );
    const createdSub = JSON.parse(
      ((createSubRes?.result as { content: Array<{ text: string }> }).content[0]).text
    );
    assert.equal(createdSub.userId, userA.id);

    const listSubsRes = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "list_subjects", arguments: {} },
      },
      auth
    );
    const listedSubs = JSON.parse(
      ((listSubsRes?.result as { content: Array<{ text: string }> }).content[0]).text
    ) as Array<{ id: string }>;
    assert.ok(listedSubs.some((s) => s.id === createdSub.id));
    assert.equal(listedSubs.some((s) => s.id === subB.id), false);
  } finally {
    await prisma.user.delete({ where: { id: userA.id } }).catch(() => {});
    await prisma.user.delete({ where: { id: userB.id } }).catch(() => {});
  }
});
