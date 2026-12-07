import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  updateTaskAssignmentSchema,
  updateNotePageSchema,
  updateSubjectSchema,
  updateGradeItemSchema,
} from "../../src/lib/validations";
import { prisma } from "../../src/lib/prisma";
import {
  createTaskAction,
  toggleTaskAction,
  updateTaskAction,
} from "../../src/server/actions";
import { getTodayOverview, getSubjectDetail } from "../../src/server/queries";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";
import { generateMcpApiKey, parseScopes } from "../../src/lib/mcp-auth";
import { hashPassword } from "../../src/lib/auth";

test("Unit - Validations: update schemas parciales no inyectan defaults destructivos", () => {
  const parsedTask = updateTaskAssignmentSchema.parse({ title: "Solo título" });
  assert.equal(parsedTask.title, "Solo título");
  assert.equal("isCompleted" in parsedTask, false);
  assert.equal("description" in parsedTask, false);
  assert.equal("dueTime" in parsedTask, false);
  assert.equal("type" in parsedTask, false);
  assert.equal("resourcesJson" in parsedTask, false);

  const parsedNote = updateNotePageSchema.parse({ title: "Solo apunte" });
  assert.equal(parsedNote.title, "Solo apunte");
  assert.equal("isFavorite" in parsedNote, false);
  assert.equal("freeContent" in parsedNote, false);
  assert.equal("masteryLevel" in parsedNote, false);
  assert.equal("studyMethod" in parsedNote, false);

  const parsedSubject = updateSubjectSchema.parse({ name: "Cálculo II" });
  assert.equal(parsedSubject.name, "Cálculo II");
  assert.equal("emoji" in parsedSubject, false);
  assert.equal("color" in parsedSubject, false);
  assert.equal("passingGrade" in parsedSubject, false);

  const parsedGrade = updateGradeItemSchema.parse({ score: 4.5 });
  assert.equal(parsedGrade.score, 4.5);
  assert.equal("maxScore" in parsedGrade, false);
});

test("Unit - NextConfig: staleTimes.dynamic debe ser 0 para evitar listas desactualizadas", () => {
  const nextConfig = fs.readFileSync(
    path.resolve(process.cwd(), "next.config.ts"),
    "utf8"
  );
  assert.match(nextConfig, /staleTimes:\s*\{[\s\S]*dynamic:\s*0/);
});

test("Integration/Unit - TaskPersistence: editar una tarea completada conserva isCompleted=true y no reaparece en Hoy", async () => {
  const suffix = Date.now().toString();
  const user = await prisma.user.create({
    data: {
      name: "Estudiante Persistencia",
      email: `persist_${suffix}@test.local`,
      passwordHash: hashPassword("ClavePersist123!"),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Física ${suffix}`,
      emoji: "⚛️",
    },
  });

  const { keyHash, keyPrefix } = generateMcpApiKey();
  const keyRow = await prisma.mcpApiKey.create({
    data: {
      userId: user.id,
      name: "Persist MCP Test",
      keyPrefix,
      keyHash,
      scopes: "read,write",
    },
  });

  const auth = {
    userId: user.id,
    keyId: keyRow.id,
    scopes: parseScopes("read,write"),
  };

  try {
    const created = await createTaskAction({
      subjectId: subject.id,
      title: `Taller Semana 1 ${suffix}`,
      type: "HOMEWORK",
      dueDate: new Date("2026-12-10T12:00:00Z"),
      dueTime: "23:59",
      description: "Descripción inicial",
    });
    assert.equal(created.success, true);
    if (!created.success) return;

    // 1. Marcar como completada
    const toggled = await toggleTaskAction(created.data.id, true);
    assert.equal(toggled.success, true);

    // Verificar que desaparece de getTodayOverview
    const todayAfterToggle = await getTodayOverview(user.id);
    assert.equal(
      todayAfterToggle.upcomingTasks.some((t) => t.id === created.data.id),
      false
    );

    // 2. Editar título sin enviar isCompleted -> debe conservar isCompleted=true
    const updated = await updateTaskAction(created.data.id, {
      title: `Taller Semana 1 Editado ${suffix}`,
      description: "Descripción actualizada",
    });
    assert.equal(updated.success, true);

    const detailAfterEdit = await getSubjectDetail(subject.id, user.id);
    const savedTask = detailAfterEdit?.tasks.find((t) => t.id === created.data.id);
    assert.ok(savedTask);
    assert.equal(savedTask.isCompleted, true);

    const todayAfterEdit = await getTodayOverview(user.id);
    assert.equal(
      todayAfterEdit.upcomingTasks.some((t) => t.id === created.data.id),
      false
    );

    // 3. Si StudentTaskProgress marca completada vía MCP toggle_task, Hoy tampoco la lista
    const created2 = await createTaskAction({
      subjectId: subject.id,
      title: `Taller MCP ${suffix}`,
      type: "HOMEWORK",
      dueDate: new Date("2026-12-11T12:00:00Z"),
    });
    assert.equal(created2.success, true);
    if (!created2.success) return;

    await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: {
          name: "toggle_task",
          arguments: { taskId: created2.data.id, isCompleted: true },
        },
      },
      auth
    );

    const todayAfterMcp = await getTodayOverview(user.id);
    assert.equal(
      todayAfterMcp.upcomingTasks.some((t) => t.id === created2.data.id),
      false
    );

    const progressRow = await prisma.studentTaskProgress.findUnique({
      where: {
        userId_taskId: { userId: user.id, taskId: created2.data.id },
      },
    });
    assert.equal(progressRow?.isCompleted, true);
  } finally {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  }
});
