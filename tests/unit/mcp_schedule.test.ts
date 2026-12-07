import { test } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/lib/prisma";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";

test("Integration/Unit - MCP Schedule: crea, lista, actualiza, elimina y aísla por estudiante", async () => {
  const userA = await prisma.user.create({
    data: {
      name: "Schedule MCP A",
      email: `sched_mcp_a_${Date.now()}@misapuntesu.test`,
      passwordHash: "hash",
    },
  });
  const userB = await prisma.user.create({
    data: {
      name: "Schedule MCP B",
      email: `sched_mcp_b_${Date.now()}@misapuntesu.test`,
      passwordHash: "hash",
    },
  });

  const subjectA = await prisma.subject.create({
    data: {
      userId: userA.id,
      name: "Lectura y Escritura",
      emoji: "📚",
      color: "#007AFF",
    },
  });

  const authA = { userId: userA.id, keyId: "key-a", scopes: ["read", "write", "delete"] as ("read" | "write" | "delete")[] };
  const authB = { userId: userB.id, keyId: "key-b", scopes: ["read", "write", "delete"] as ("read" | "write" | "delete")[] };

  try {
    // 1. Crear bloque con materia y enlace Meet
    const res1 = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "create_schedule_block",
          arguments: {
            subjectId: subjectA.id,
            title: "Lectura y Escritura",
            dayOfWeek: 1,
            startTime: "18:00",
            endTime: "20:00",
            room: "Meet",
            externalUrl: "https://meet.google.com/oyn-unym-nzc",
          },
        },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };

    const created1 = JSON.parse(res1.result.content[0].text);
    assert.equal(created1.dayOfWeek, 1);
    assert.equal(created1.startTime, "18:00");
    assert.equal(created1.endTime, "20:00");
    assert.equal(created1.externalUrl, "https://meet.google.com/oyn-unym-nzc");

    // 2. Crear bloque sin materia (ej. Coordinación del programa)
    const res2 = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "create_schedule_block",
          arguments: {
            title: "Coordinación del programa",
            dayOfWeek: 4,
            startTime: "08:00",
            endTime: "10:00",
            room: "Meet",
            externalUrl: "https://meet.google.com/hai-rhnk-aao",
          },
        },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };

    const created2 = JSON.parse(res2.result.content[0].text);
    assert.equal(created2.subjectId, null);
    assert.equal(created2.customTitle, "Coordinación del programa");

    // 3. list_schedule devuelve ambos bloques
    const listRes = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_schedule", arguments: {} },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };
    const schedule = JSON.parse(listRes.result.content[0].text);
    assert.equal(schedule.schedules.length, 2);

    // 4. update_schedule_block actualiza hora y salón
    const updRes = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "update_schedule_block",
          arguments: {
            blockId: created2.id,
            room: "Por Classroom",
            externalUrl: null,
          },
        },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };
    const updated = JSON.parse(updRes.result.content[0].text);
    assert.equal(updated.room, "Por Classroom");
    assert.equal(updated.externalUrl, null);

    // 5. Usuario B no puede modificar ni eliminar bloque de Usuario A
    const forbiddenRes = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "delete_schedule_block",
          arguments: { blockId: created1.id },
        },
      },
      authB
    )) as { error?: { message: string } };
    assert.ok(forbiddenRes.error?.message.includes("no encontrado"));

    // 6. Usuario A sí puede eliminar su bloque
    const delRes = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "delete_schedule_block",
          arguments: { blockId: created1.id },
        },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };
    const deleted = JSON.parse(delRes.result.content[0].text);
    assert.equal(deleted.deleted, true);
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
  }
});
