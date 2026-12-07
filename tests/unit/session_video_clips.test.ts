import test from "node:test";
import assert from "node:assert/strict";
import {
  formatClipRange,
  formatClipSeconds,
  isSafeExternalClipUrl,
  matchClipsForSessionTopic,
  normalizeClipExternalKey,
  validateClipMimeType,
  validateThumbnailMimeType,
  type SessionVideoClipViewItem,
} from "../../src/lib/session-clips";
import { MAX_SESSION_CLIP_BYTES } from "../../src/lib/supabase-storage";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";
import { generateMcpApiKey, McpAuthContext, parseScopes } from "../../src/lib/mcp-auth";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";
import { getClassSessionById } from "../../src/server/queries";
import {
  getLinkedTopicsForTasks,
  getStudyTopicsForSubject,
} from "../../src/server/study-plan-queries";

async function callMcp(auth: McpAuthContext, name: string, args: Record<string, unknown>) {
  const res = await handleMcpJsonRpc(
    { jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name, arguments: args } },
    auth
  );
  if (res?.error) {
    const errObj = res.error as { message?: string };
    throw new Error(errObj.message || JSON.stringify(res.error));
  }
  const text = ((res?.result as { content: Array<{ text: string }> }).content[0]).text;
  return JSON.parse(text);
}

test("Unit - SessionClips: helpers puros de tiempo, MIME, URL segura y emparejamiento por tema", () => {
  assert.equal(formatClipSeconds(165), "2:45");
  assert.equal(formatClipSeconds(3661), "1:01:01");
  assert.equal(formatClipRange(860, 1025), "14:20 – 17:05");
  assert.equal(normalizeClipExternalKey("  Clip Tema #1 (Tablas) "), "clip_tema_1_tablas");
  assert.equal(validateClipMimeType("video/webm"), "video/webm");
  assert.equal(validateClipMimeType("video/quicktime"), "video/mp4");
  assert.equal(validateThumbnailMimeType("image/webp"), "image/webp");
  assert.equal(validateThumbnailMimeType("unknown"), "image/jpeg");
  assert.equal(isSafeExternalClipUrl("https://cdn.example.com/clip.mp4"), true);
  assert.equal(isSafeExternalClipUrl("javascript:alert(1)"), false);

  const clips: SessionVideoClipViewItem[] = [
    {
      id: "c1",
      sessionId: "s1",
      subjectId: "sub1",
      studyTopicId: null,
      externalKey: "clip_1",
      topicIndex: 0,
      topicTitle: "Tablas de verdad",
      title: "Explicación de conectivos",
      summary: "",
      startSeconds: 120,
      endSeconds: 300,
      durationSeconds: 180,
      orderIndex: 0,
      hasThumbnail: true,
      mimeType: "video/mp4",
      fileSizeBytes: 5_000_000,
    },
    {
      id: "c2",
      sessionId: "s1",
      subjectId: "sub1",
      studyTopicId: null,
      externalKey: "clip_2",
      topicIndex: null,
      topicTitle: "Falacias en medios colombianos",
      title: "Ejemplo ad hominem",
      summary: "",
      startSeconds: 900,
      endSeconds: 1080,
      durationSeconds: 180,
      orderIndex: 1,
      hasThumbnail: false,
      mimeType: "video/mp4",
      fileSizeBytes: 4_000_000,
    },
  ];

  const matchByIndex = matchClipsForSessionTopic(clips, 0, "Otro título");
  assert.deepEqual(
    matchByIndex.map((c) => c.id),
    ["c1"]
  );

  const matchByTitle = matchClipsForSessionTopic(clips, 1, "Falacias en medios");
  assert.deepEqual(
    matchByTitle.map((c) => c.id),
    ["c2"]
  );

  const matchByTimestamp = matchClipsForSessionTopic(clips, 2, "Tema distinto", 15, 19);
  assert.deepEqual(
    matchByTimestamp.map((c) => c.id),
    ["c2"]
  );
});

test("Integration - SessionClips & MCP: subida firmada, upsert idempotente, Temario, Tareas y aislamiento", async () => {
  const suffix = Date.now().toString();
  const userA = await prisma.user.create({
    data: {
      name: "Estudiante Clips A",
      email: `clips_a_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveClips123!"),
    },
  });
  const userB = await prisma.user.create({
    data: {
      name: "Estudiante Clips B",
      email: `clips_b_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveClips123!"),
    },
  });

  const subject = await prisma.subject.create({
    data: { userId: userA.id, name: `Argumentación ${suffix}`, emoji: "🎬" },
  });

  const session = await prisma.classSession.create({
    data: {
      userId: userA.id,
      subjectId: subject.id,
      title: `Clase Falacias ${suffix}`,
      durationSeconds: 2400,
      topicsJson: JSON.stringify([
        {
          title: "Falacias informales en debate",
          easyExplanation: "Errores comunes al argumentar",
          teacherExamples: "Ataque personal en redes",
          startMinute: 10,
          endMinute: 14,
        },
      ]),
    },
  });

  const keyA = generateMcpApiKey();
  const rowA = await prisma.mcpApiKey.create({
    data: {
      userId: userA.id,
      name: "Clips Agent A",
      keyPrefix: keyA.keyPrefix,
      keyHash: keyA.keyHash,
      scopes: "read,write,delete",
    },
  });
  const authA: McpAuthContext = {
    userId: userA.id,
    keyId: rowA.id,
    scopes: parseScopes("read,write,delete"),
  };

  const keyB = generateMcpApiKey();
  const rowB = await prisma.mcpApiKey.create({
    data: {
      userId: userB.id,
      name: "Clips Agent B",
      keyPrefix: keyB.keyPrefix,
      keyHash: keyB.keyHash,
      scopes: "read,write,delete",
    },
  });
  const authB: McpAuthContext = {
    userId: userB.id,
    keyId: rowB.id,
    scopes: parseScopes("read,write,delete"),
  };

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.includes("/storage/v1/object/upload/sign/")) {
      return new Response(
        JSON.stringify({ url: "/object/upload/sign/session-clips/mock?token=test_tok", token: "test_tok" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (urlStr.includes("/storage/v1/object/")) {
      return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  try {
    // 1. Crear tema en Temario + tarea vinculada
    await callMcp(authA, "upsert_study_topic", {
      subjectId: subject.id,
      externalKey: "sem2_falacias",
      unitLabel: "Semana 2",
      title: "Falacias informales en debate",
      linkedSessionId: session.id,
    });

    const createdTask = await callMcp(authA, "create_task", {
      subjectId: subject.id,
      title: `Foro Semana 2 ${suffix}`,
      dueDate: "2026-12-12",
      topicExternalKeys: ["sem2_falacias"],
    });

    // 2. Solicitar URL firmada de subida para clip + miniatura
    const uploadReq = await callMcp(authA, "request_session_clip_upload", {
      sessionId: session.id,
      fileName: "falacias_debate.mp4",
      contentType: "video/mp4",
      thumbnailFileName: "falacias_thumb.jpg",
      thumbnailContentType: "image/jpeg",
      externalKey: "clip_sem2_falacias",
    });

    assert.equal(uploadReq.bucket, "session-clips");
    assert.equal(uploadReq.method, "PUT");
    assert.equal(uploadReq.maxFileSizeBytes, MAX_SESSION_CLIP_BYTES);
    assert.ok(String(uploadReq.uploadUrl).includes("token="));
    assert.ok(String(uploadReq.storagePath).includes(`/${session.id}/`));
    assert.ok(String(uploadReq.thumbnailUploadUrl).includes("token="));
    assert.ok(String(uploadReq.thumbnailPath).includes(`/${session.id}/`));

    // 3. Registrar clip por MCP vinculado al tema (idempotente)
    const upserted1 = await callMcp(authA, "upsert_session_clip", {
      sessionId: session.id,
      externalKey: "clip_sem2_falacias",
      title: "Cómo identificar falacias en debates",
      summary: "El profe explica ad hominem y hombre de paja con noticias reales.",
      topicIndex: 0,
      topicTitle: "Falacias informales en debate",
      studyTopicExternalKey: "sem2_falacias",
      startSeconds: 600,
      endSeconds: 825,
      storagePath: uploadReq.storagePath,
      thumbnailPath: uploadReq.thumbnailPath,
      mimeType: "video/mp4",
      fileSizeBytes: 6_200_000,
    });

    assert.equal(upserted1.durationSeconds, 225);
    assert.equal(upserted1.hasThumbnail, true);
    assert.ok(upserted1.studyTopicId);

    // Segundo upsert con mismo externalKey debe actualizar sin duplicar
    const upserted2 = await callMcp(authA, "upsert_session_clip", {
      sessionId: session.id,
      externalKey: "clip_sem2_falacias",
      title: "Cómo identificar falacias en debates (v2)",
      summary: "Actualizado",
      topicIndex: 0,
      topicTitle: "Falacias informales en debate",
      studyTopicExternalKey: "sem2_falacias",
      startSeconds: 605,
      endSeconds: 825,
      storagePath: uploadReq.storagePath,
      thumbnailPath: uploadReq.thumbnailPath,
      mimeType: "video/mp4",
    });
    assert.equal(upserted2.id, upserted1.id);
    assert.equal(upserted2.durationSeconds, 220);

    // 4. Verificar que aparece en list_session_clips, get_session, getClassSessionById, Temario y Tareas
    const listed = await callMcp(authA, "list_session_clips", { sessionId: session.id });
    assert.equal(listed.length, 1);

    const mcpSession = await callMcp(authA, "get_session", { sessionId: session.id });
    assert.equal(mcpSession.videoClips.length, 1);

    const detailSession = await getClassSessionById(session.id, userA.id);
    assert.equal(detailSession?.videoClips.length, 1);

    const roadmap = await getStudyTopicsForSubject(subject.id, userA.id);
    assert.equal(roadmap.topics[0].videoClips?.length, 1);
    assert.equal(roadmap.topics[0].videoClips?.[0].title, "Cómo identificar falacias en debates (v2)");

    const taskTopics = await getLinkedTopicsForTasks([createdTask.id], userA.id);
    assert.equal(taskTopics[createdTask.id]?.[0]?.videoClips?.length, 1);

    // 5. Aislamiento: Usuario B no puede subir, modificar ni borrar clips de Usuario A
    await assert.rejects(
      () =>
        callMcp(authB, "request_session_clip_upload", {
          sessionId: session.id,
          fileName: "intruso.mp4",
        }),
      /permisos/i
    );
    await assert.rejects(
      () =>
        callMcp(authB, "delete_session_clip", {
          clipId: upserted1.id,
        }),
      /permisos/i
    );

    // 6. Borrado limpio vía MCP
    const deleted = await callMcp(authA, "delete_session_clip", {
      clipId: upserted1.id,
    });
    assert.equal(deleted.deleted, true);

    const listedAfterDelete = await callMcp(authA, "list_session_clips", {
      sessionId: session.id,
    });
    assert.equal(listedAfterDelete.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } }).catch(() => {});
  }
});
