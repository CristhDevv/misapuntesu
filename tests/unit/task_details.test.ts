import test from "node:test";
import assert from "node:assert/strict";
import { formatDueTime } from "../../src/lib/utils";
import { prisma } from "../../src/lib/prisma";
import { createTaskAction, updateTaskAction } from "../../src/server/actions";
import { getSubjectDetail } from "../../src/server/queries";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";
import { generateMcpApiKey, parseScopes } from "../../src/lib/mcp-auth";
import { hashPassword } from "../../src/lib/auth";

test("Unit - TaskDetails: formatDueTime formatea 23:59 y 12:00 correctamente", () => {
  assert.equal(formatDueTime("23:59"), "11:59 p. m.");
  assert.equal(formatDueTime("12:00"), "12:00 m.");
  assert.equal(formatDueTime("08:30"), "8:30 a. m.");
});

test("Integration/Unit - TaskDetails & MCP: crea, actualiza guía/recursos/hora/apunte y expone en MCP", async () => {
  const suffix = Date.now().toString();
  const user = await prisma.user.create({
    data: {
      name: "Estudiante Tareas",
      email: `tasks_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveTasks123!"),
    },
  });

  const subject = await prisma.subject.create({
    data: { userId: user.id, name: `Algoritmos ${suffix}`, emoji: "🧮" },
  });

  const guideNote = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Guía Grafos ${suffix}`,
      attachmentsJson: JSON.stringify([{ id: "a1", title: "Diapositivas", url: "https://example.com/slides", type: "link" }]),
    },
  });

  const { keyHash, keyPrefix } = generateMcpApiKey();
  const keyRow = await prisma.mcpApiKey.create({
    data: {
      userId: user.id,
      name: "Task MCP Test",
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
    const created = await createTaskAction({
      subjectId: subject.id,
      title: `Taller Grafos ${suffix}`,
      type: "HOMEWORK",
      dueDate: new Date("2026-12-10T12:00:00Z"),
      dueTime: "23:59",
      description: "Resolver ejercicios 1 al 5",
      resourcesJson: JSON.stringify([{ id: "r1", title: "Enunciado", url: "https://example.com/taller" }]),
      guideNoteId: guideNote.id,
    });
    assert.equal(created.success, true);
    if (!created.success) return;

    const updated = await updateTaskAction(created.data.id, {
      dueTime: "12:00",
      description: "Resolver ejercicios 1 al 6",
    });
    assert.equal(updated.success, true);

    const detail = await getSubjectDetail(subject.id, user.id);
    assert.ok(detail);
    const task = detail.tasks.find((t) => t.id === created.data.id);
    assert.ok(task);
    assert.equal(task.dueTime, "12:00");
    assert.equal(task.description, "Resolver ejercicios 1 al 6");
    assert.equal(task.guideNote?.id, guideNote.id);

    // Verificar en MCP: get_task & update_task
    const mcpGet = await handleMcpJsonRpc(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_task", arguments: { taskId: task.id } } },
      auth
    );
    const mcpTask = JSON.parse(((mcpGet?.result as { content: Array<{ text: string }> }).content[0]).text);
    assert.equal(mcpTask.dueTime, "12:00");
    assert.equal(mcpTask.guideNote.title, `Guía Grafos ${suffix}`);

    const mcpUpdate = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "update_task",
          arguments: {
            taskId: task.id,
            dueTime: "23:59",
            resources: [{ title: "Guía MCP", url: "https://example.com/mcp-guide" }],
          },
        },
      },
      auth
    );
    const updatedViaMcp = JSON.parse(((mcpUpdate?.result as { content: Array<{ text: string }> }).content[0]).text);
    assert.equal(updatedViaMcp.dueTime, "23:59");
    assert.ok(updatedViaMcp.resourcesJson.includes("Guía MCP"));
  } finally {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  }
});
