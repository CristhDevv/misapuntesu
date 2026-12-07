import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";
import { generateMcpApiKey, McpAuthContext, parseScopes } from "../../src/lib/mcp-auth";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";
import { AUDIO_CAPSULES_BUCKET, MAX_AUDIO_CAPSULE_BYTES } from "../../src/lib/audio-capsules";
import { computeAnonVoterHash } from "../../src/lib/cohort-security";
import { buildSubtopicTargetKey } from "../../src/lib/telemetry";

async function callMcp(auth: McpAuthContext, name: string, args: Record<string, unknown>) {
  const res = await handleMcpJsonRpc(
    { jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name, arguments: args } },
    auth
  );
  if (res?.error) {
    const errObj = res.error as { message?: string };
    throw new Error(errObj.message || JSON.stringify(res.error));
  }
  const text = (res?.result as { content: Array<{ text: string }> }).content[0].text;
  return JSON.parse(text);
}

test("Integration - MCP Learning Pipeline: 12 herramientas nuevas, get_session, delete_session y guardas de rol", async () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  let cohortId = "";
  const userIds: string[] = [];

  const deletedObjects: { audio: string[]; video: string[] } = { audio: [], video: [] };
  const originalFetch = globalThis.fetch;
  const prevSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://mock-project.supabase.co";
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "mock-service-role-key";
  }

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    if (urlStr.includes("/storage/v1/object/upload/sign/")) {
      return new Response(
        JSON.stringify({
          url: "/object/upload/sign/audio-capsules/mock/path.ogg?token=mock_upload_tok",
          token: "mock_upload_tok",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (urlStr.includes("/storage/v1/object/sign/")) {
      return new Response(
        JSON.stringify({
          signedURL: "/object/sign/audio-capsules/mock/path.ogg?token=mock_dl_tok",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (urlStr.includes("/storage/v1/object/audio-capsules") && init?.method === "DELETE") {
      try {
        const body = JSON.parse(String(init.body || "{}")) as { prefixes?: string[] };
        if (Array.isArray(body.prefixes)) {
          deletedObjects.audio.push(...body.prefixes);
        }
      } catch {
        // ignore parse errors
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (urlStr.includes("/storage/v1/object/session-clips") && init?.method === "DELETE") {
      try {
        const body = JSON.parse(String(init.body || "{}")) as { prefixes?: string[] };
        if (Array.isArray(body.prefixes)) {
          deletedObjects.video.push(...body.prefixes);
        }
      } catch {
        // ignore parse errors
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (urlStr.includes("generativelanguage.googleapis.com")) {
      const bodyStr = String(init?.body || "");
      let textPayload = JSON.stringify({
        commonApproaches: [
          "Evaluar límites laterales paso a paso",
          "Factorizar expresiones indeterminadas",
        ],
        commonMistakes: ["Dividir por cero sin simplificar el factor común"],
        analogousExampleMarkdown:
          "Ejemplo análogo: si comparas dos rampas que llegan a la misma altura por izquierda y derecha, ambas coinciden en el punto de encuentro.",
        synthesisMarkdown:
          "El grupo está explorando tanto el enfoque algebraico como la verificación numérica cercana al punto crítico.",
      });

      if (bodyStr.includes("Cápsula de Nivelación") || bodyStr.includes("workedAnalogy")) {
        textPayload = JSON.stringify({
          title: "Cápsula de Nivelación: Límites Laterales",
          explanationMarkdown:
            "Para que exista el límite en un punto, el acercamiento por la izquierda y por la derecha debe tender al mismo número.",
          workedAnalogy:
            "Imagina dos buses del MIO en Cali acercándose a la misma estación desde sentidos opuestos: solo se encuentran si apuntan al mismo andén.",
          quickCheck: [
            {
              prompt: "¿Cuándo existe el límite bilateral en x = c?",
              options: [
                { id: "a", text: "Cuando ambos límites laterales existen y son iguales" },
                { id: "b", text: "Cuando f(c) siempre está definida" },
              ],
              correctOptionId: "a",
              explanation: "La coincidencia lateral define la existencia del límite.",
            },
          ],
        });
      }

      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: textPayload }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    return originalFetch(input, init);
  }) as typeof fetch;

  try {
    const pw = hashPassword("McpWave3Test!");
    const [monitor, student1, student2, student3] = await Promise.all([
      prisma.user.create({
        data: {
          name: `Monitor MCP ${suffix}`,
          email: `mcp_mon_${suffix}@test.local`,
          passwordHash: pw,
        },
      }),
      prisma.user.create({
        data: {
          name: `Estudiante Uno ${suffix}`,
          email: `mcp_s1_${suffix}@test.local`,
          passwordHash: pw,
        },
      }),
      prisma.user.create({
        data: {
          name: `Estudiante Dos ${suffix}`,
          email: `mcp_s2_${suffix}@test.local`,
          passwordHash: pw,
        },
      }),
      prisma.user.create({
        data: {
          name: `Estudiante Tres ${suffix}`,
          email: `mcp_s3_${suffix}@test.local`,
          passwordHash: pw,
        },
      }),
    ]);
    userIds.push(monitor.id, student1.id, student2.id, student3.id);

    const cohort = await prisma.cohortGroup.create({
      data: {
        name: `Cohorte MCP ${suffix}`,
        inviteCode: `MC-${suffix.slice(-5).toUpperCase()}`,
        createdById: monitor.id,
        timezone: "America/Bogota",
        frictionThresholdPct: 25,
        frictionMinSamples: 3,
        synthesisMinDrafts: 3,
        socraticMaxReviewsPerTask: 3,
      },
    });
    cohortId = cohort.id;

    await prisma.cohortMember.createMany({
      data: [
        { cohortId, userId: monitor.id, role: "MONITOR" },
        { cohortId, userId: student1.id, role: "STUDENT" },
        { cohortId, userId: student2.id, role: "STUDENT" },
        { cohortId, userId: student3.id, role: "STUDENT" },
      ],
    });

    const subject = await prisma.subject.create({
      data: {
        cohortId,
        userId: monitor.id,
        name: `Cálculo Vectorial ${suffix}`,
        emoji: "📐",
      },
    });

    const studyTopic = await prisma.studyTopic.create({
      data: {
        subjectId: subject.id,
        externalKey: "sem1_derivadas",
        unitLabel: "Semana 1",
        title: "Derivadas parciales",
      },
    });

    const session = await prisma.classSession.create({
      data: {
        subjectId: subject.id,
        cohortId,
        userId: monitor.id,
        title: `Sesión Parciales ${suffix}`,
        transcript: "Hoy trabajamos derivadas parciales y planos tangentes.",
      },
    });

    const monKey = generateMcpApiKey();
    const stuKey = generateMcpApiKey();
    const [monKeyRow, stuKeyRow] = await Promise.all([
      prisma.mcpApiKey.create({
        data: {
          userId: monitor.id,
          name: "Monitor Key",
          keyPrefix: monKey.keyPrefix,
          keyHash: monKey.keyHash,
          scopes: "read,write,delete",
        },
      }),
      prisma.mcpApiKey.create({
        data: {
          userId: student1.id,
          name: "Student Key",
          keyPrefix: stuKey.keyPrefix,
          keyHash: stuKey.keyHash,
          scopes: "read,write,delete",
        },
      }),
    ]);

    const monAuth: McpAuthContext = {
      userId: monitor.id,
      keyId: monKeyRow.id,
      scopes: parseScopes("read,write,delete"),
    };
    const stuAuth: McpAuthContext = {
      userId: student1.id,
      keyId: stuKeyRow.id,
      scopes: parseScopes("read,write,delete"),
    };

    // 1. upsert_session_subtopics (idempotente + vincula studyTopicExternalKey + microChecks)
    const subtopicsRes = await callMcp(monAuth, "upsert_session_subtopics", {
      sessionId: session.id,
      subtopics: [
        {
          externalKey: "sub_parciales",
          studyTopicExternalKey: "sem1_derivadas",
          orderIndex: 0,
          title: "Definición geométrica",
          plainSummary: "Congelas una variable y derivas respecto a la otra.",
          keyTakeaways: ["Fijar y para derivar en x", "Pendiente direccional"],
          startSeconds: 0,
          endSeconds: 420,
          estimatedMinutes: 7,
          microChecks: [
            {
              externalKey: "mc_1",
              prompt: "Al derivar respecto a x, ¿qué ocurre con y?",
              options: ["Se trata como constante", "Se deriva también"],
              correctIndex: 0,
              explanation: "Las demás variables se mantienen constantes.",
            },
            {
              externalKey: "mc_2",
              prompt: "¿Qué mide ∂f/∂x en un punto?",
              options: ["Pendiente en dirección x", "Área bajo la superficie"],
              correctIndex: 0,
              explanation: "Es la razón de cambio en el eje x.",
            },
            {
              externalKey: "mc_3",
              prompt: "Verdadero o falso: f_xy puede existir aunque f no sea continua.",
              options: ["Verdadero", "Falso"],
              correctIndex: 0,
              explanation: "La existencia de parciales no garantiza diferenciabilidad.",
            },
          ],
        },
      ],
    });

    assert.equal(subtopicsRes.subtopics.length, 1);
    assert.equal(subtopicsRes.subtopics[0].studyTopicId, studyTopic.id);
    assert.equal(subtopicsRes.subtopics[0].microChecks.length, 3);
    assert.ok(subtopicsRes.packVersion >= 2);
    const subtopicId = subtopicsRes.subtopics[0].id as string;

    // 2. request_audio_capsule_upload (valida MIME, tamaño y retorna URL firmada)
    await assert.rejects(() =>
      callMcp(monAuth, "request_audio_capsule_upload", {
        sessionId: session.id,
        fileName: "malware.exe",
        contentType: "application/octet-stream",
        fileSizeBytes: 1024,
      })
    );

    await assert.rejects(() =>
      callMcp(monAuth, "request_audio_capsule_upload", {
        sessionId: session.id,
        fileName: "huge.ogg",
        contentType: "audio/ogg",
        fileSizeBytes: MAX_AUDIO_CAPSULE_BYTES + 10,
      })
    );

    const uploadReq = await callMcp(monAuth, "request_audio_capsule_upload", {
      sessionId: session.id,
      fileName: "capsula_parciales.ogg",
      contentType: "audio/ogg; codecs=opus",
      fileSizeBytes: 42_000,
      externalKey: "cap_parciales_1",
    });
    assert.equal(uploadReq.bucket, AUDIO_CAPSULES_BUCKET);
    assert.equal(uploadReq.method, "PUT");
    assert.ok(String(uploadReq.uploadUrl).includes("token="));

    // 3. upsert_audio_capsule (crea + reemplazo limpia objeto anterior)
    const cap1 = await callMcp(monAuth, "upsert_audio_capsule", {
      sessionId: session.id,
      externalKey: "cap_parciales_1",
      subtopicExternalKey: "sub_parciales",
      title: "Audio repaso parciales",
      summary: "Explicación en 90 segundos",
      storagePath: uploadReq.storagePath,
      mimeType: "audio/ogg; codecs=opus",
      durationSeconds: 90,
      fileSizeBytes: 42_000,
    });
    assert.equal(cap1.subtopicId, subtopicId);

    const secondPath = `${cohortId}/${session.id}/cap_parciales_1_v2.ogg`;
    const cap1Updated = await callMcp(monAuth, "upsert_audio_capsule", {
      sessionId: session.id,
      externalKey: "cap_parciales_1",
      subtopicExternalKey: "sub_parciales",
      title: "Audio repaso parciales v2",
      storagePath: secondPath,
      mimeType: "audio/ogg",
      durationSeconds: 95,
      fileSizeBytes: 44_000,
    });
    assert.equal(cap1Updated.id, cap1.id);
    assert.ok(deletedObjects.audio.includes(uploadReq.storagePath));

    // Crear segunda cápsula que permanecerá para probar delete_session storage cleanup
    const cap2Path = `${cohortId}/${session.id}/cap_keep_until_delete_session.ogg`;
    const cap2 = await callMcp(monAuth, "upsert_audio_capsule", {
      sessionId: session.id,
      externalKey: "cap_parciales_2",
      subtopicId,
      title: "Audio repaso ejemplos",
      storagePath: cap2Path,
      mimeType: "audio/mpeg",
      durationSeconds: 60,
      fileSizeBytes: 30_000,
    });

    // También agregar un video clip para verificar que delete_session borra ambos buckets
    await prisma.sessionVideoClip.create({
      data: {
        sessionId: session.id,
        subjectId: subject.id,
        externalKey: "clip_cleanup_check",
        title: "Clip temporal",
        storagePath: `${monitor.id}/${session.id}/clip_cleanup.mp4`,
        thumbnailPath: `${monitor.id}/${session.id}/thumb_cleanup.jpg`,
      },
    });

    // 4. list_audio_capsules
    const listedCapsules = await callMcp(stuAuth, "list_audio_capsules", {
      sessionId: session.id,
    });
    assert.equal(listedCapsules.length, 2);

    // 5. delete_audio_capsule
    const delCapRes = await callMcp(monAuth, "delete_audio_capsule", {
      capsuleId: cap1.id,
    });
    assert.equal(delCapRes.deleted, true);
    assert.ok(deletedObjects.audio.includes(secondPath));

    // 6. upsert_task_rubric_and_blocks (no borra StudentTaskProgress!)
    const futureDue = new Date(Date.now() + 86_400_000);
    const task = await prisma.taskAssignment.create({
      data: {
        subjectId: subject.id,
        cohortId,
        title: `Taller Parciales ${suffix}`,
        dueDate: futureDue,
        dueTime: "23:59",
        dueAtUtc: futureDue,
        stepsJson: JSON.stringify([{ id: "step-1", title: "Leer guía" }]),
      },
    });

    await prisma.studentTaskProgress.create({
      data: {
        userId: student1.id,
        taskId: task.id,
        completedStepsJson: JSON.stringify(["step-1"]),
        isCompleted: false,
      },
    });

    const rubricRes = await callMcp(monAuth, "upsert_task_rubric_and_blocks", {
      taskId: task.id,
      officialRubricRaw: "40% planteamiento, 60% cálculo correcto.",
      criteria: [
        {
          id: "crit-1",
          title: "Planteamiento de variables",
          weightPct: 40,
          plainMeaning: "Deja claro qué representa cada letra.",
          mustHaveChecklist: ["Definir x e y"],
        },
        {
          id: "crit-2",
          title: "Cálculo de derivadas",
          weightPct: 60,
          plainMeaning: "Aplica regla de la cadena sin errores de signo.",
          mustHaveChecklist: ["Mostrar pasos"],
        },
      ],
      survivalBlocks: [
        {
          id: "blk-1",
          title: "Bosquejo en hoja",
          minutes: 5, // debe ajustarse al mínimo de 15 min
          mode: "OFFLINE_PAPEL",
          materials: ["Cuaderno", "Lápiz"],
          checklist: ["Escribir hipótesis"],
          criterionIds: ["crit-1"],
        },
        {
          id: "blk-2",
          title: "Validación digital",
          minutes: 45, // debe ajustarse al máximo de 30 min
          mode: "ONLINE_PC",
          materials: ["Computador"],
          checklist: ["Verificar signos"],
          criterionIds: ["crit-2"],
        },
      ],
    });

    assert.equal(rubricRes.criteria.length, 2);
    assert.equal(rubricRes.survivalBlocks[0].minutes, 15);
    assert.equal(rubricRes.survivalBlocks[0].mode, "OFFLINE_PAPEL");
    assert.equal(rubricRes.survivalBlocks[1].minutes, 30);
    assert.equal(rubricRes.survivalBlocks[1].mode, "ONLINE_PC");
    assert.ok(rubricRes.packVersion >= 2);

    const progressAfter = await prisma.studentTaskProgress.findUnique({
      where: { userId_taskId: { userId: student1.id, taskId: task.id } },
    });
    assert.equal(progressAfter?.completedStepsJson, JSON.stringify(["step-1"]));

    // 7 & 8. run_task_group_synthesis & get_task_group_synthesis
    await prisma.studentTaskDraft.createMany({
      data: [
        {
          taskId: task.id,
          userId: student1.id,
          cohortId,
          contentText: "Primero identifiqué la variable independiente x manteniendo y constante.",
          status: "DRAFT",
        },
        {
          taskId: task.id,
          userId: student2.id,
          cohortId,
          contentText: "Apliqué la regla de la cadena para el término compuesto exponencial.",
          status: "SUBMITTED",
          submittedAt: new Date(),
        },
      ],
    });

    const synthEarly = await callMcp(monAuth, "run_task_group_synthesis", { taskId: task.id });
    assert.equal(synthEarly.insufficientDrafts, true);
    assert.equal(synthEarly.generated, false);

    await prisma.studentTaskDraft.create({
      data: {
        taskId: task.id,
        userId: student3.id,
        cohortId,
        contentText: "Comprobé el gradiente evaluando un punto de prueba numérico en el plano.",
        status: "SUBMITTED",
        submittedAt: new Date(),
      },
    });

    const synthOk = await callMcp(monAuth, "run_task_group_synthesis", { taskId: task.id });
    assert.equal(synthOk.generated, true);
    assert.ok(synthOk.synthesis?.analogousExampleMarkdown);

    const synthRead = await callMcp(stuAuth, "get_task_group_synthesis", { taskId: task.id });
    assert.equal(synthRead.ready, true);
    assert.equal(synthRead.currentDraftCount, 3);
    assert.ok(synthRead.synthesis);

    // 9. get_rubric_audit_summary (COHORT_AGGREGATED para monitor, SELF para estudiante)
    await prisma.socraticRubricReview.create({
      data: {
        taskId: task.id,
        userId: student1.id,
        attemptNumber: 1,
        draftSnapshotHash: "hash_s1_1",
        criteriaResultsJson: JSON.stringify([
          {
            criterionId: "crit-1",
            criterionTitle: "Planteamiento de variables",
            status: "CUMPLIDO",
            gapExplanation: "Bien",
            guidingQuestion: "¿Qué pasa si cambias escala?",
          },
          {
            criterionId: "crit-2",
            criterionTitle: "Cálculo de derivadas",
            status: "FALTANTE",
            gapExplanation: "Falta regla de la cadena",
            guidingQuestion: "¿Cuál es la derivada interna?",
          },
        ]),
        summaryFeedback: "Buen inicio, revisa el criterio 2.",
      },
    });

    const monAudit = await callMcp(monAuth, "get_rubric_audit_summary", { taskId: task.id });
    assert.equal(monAudit.mode, "COHORT_AGGREGATED");
    assert.equal(monAudit.totalReviews, 1);
    assert.equal(monAudit.totals.CUMPLIDO, 1);
    assert.equal(monAudit.totals.FALTANTE, 1);
    assert.equal(JSON.stringify(monAudit).includes(student1.email), false);

    const stuAudit = await callMcp(stuAuth, "get_rubric_audit_summary", { taskId: task.id });
    assert.equal(stuAudit.mode, "SELF");
    assert.equal(stuAudit.reviews.length, 1);
    assert.equal(stuAudit.quota.maxReviews, 3);
    assert.equal(stuAudit.quota.remainingReviews, 2);

    // 10. get_cohort_friction_heatmap (STUDENT rechazado con 403/error; MONITOR ve mapa cero PII)
    const targetKey = buildSubtopicTargetKey(subtopicId);
    await prisma.frictionTelemetryEvent.createMany({
      data: [
        {
          cohortId,
          subjectId: subject.id,
          sessionId: session.id,
          subtopicId,
          signalType: "LOST_HERE",
          targetKey,
          anonVoterHash: computeAnonVoterHash({ cohortId, targetKey, userId: student1.id }),
        },
        {
          cohortId,
          subjectId: subject.id,
          sessionId: session.id,
          subtopicId,
          signalType: "LOST_HERE",
          targetKey,
          anonVoterHash: computeAnonVoterHash({ cohortId, targetKey, userId: student2.id }),
        },
        {
          cohortId,
          subjectId: subject.id,
          sessionId: session.id,
          subtopicId,
          signalType: "MICROCHECK_MISS",
          targetKey,
          anonVoterHash: computeAnonVoterHash({ cohortId, targetKey, userId: student3.id }),
        },
      ],
    });

    await assert.rejects(
      () => callMcp(stuAuth, "get_cohort_friction_heatmap", { cohortId }),
      /Monitor|Co-Monitor|permisos/i
    );

    const heatmap = await callMcp(monAuth, "get_cohort_friction_heatmap", { cohortId });
    assert.equal(heatmap.cohortId, cohortId);
    assert.equal(heatmap.isCohortKAnonymous, true);
    assert.ok(heatmap.subtopics.length >= 1);
    assert.equal(heatmap.subtopics[0].thresholdExceeded, true);
    const heatmapStr = JSON.stringify(heatmap);
    assert.equal(heatmapStr.includes(student1.email), false);
    assert.equal(heatmapStr.includes(student1.id), false);

    // 11. generate_or_get_remediation_capsule (STUDENT rechazado; MONITOR genera)
    await assert.rejects(
      () =>
        callMcp(stuAuth, "generate_or_get_remediation_capsule", {
          cohortId,
          subtopicId,
        }),
      /Monitor|Co-Monitor|permisos/i
    );

    const remRes = await callMcp(monAuth, "generate_or_get_remediation_capsule", {
      cohortId,
      subtopicId,
    });
    assert.equal(remRes.status, "PUBLISHED");
    assert.ok(remRes.capsuleId);

    // 12. upsert_remediation_capsule (STUDENT rechazado; MONITOR actualiza idempotente)
    await assert.rejects(
      () =>
        callMcp(stuAuth, "upsert_remediation_capsule", {
          cohortId,
          subtopicId,
          title: "Intento no autorizado",
        }),
      /permisos|Monitor/i
    );

    const upsertedCap = await callMcp(monAuth, "upsert_remediation_capsule", {
      cohortId,
      subtopicId,
      title: "Cápsula Editada por Monitor",
      explanationMarkdown: "Explicación clara editada.",
      workedAnalogy: "Analogía editada.",
      triggerFrictionPct: 75,
    });
    assert.equal(upsertedCap.title, "Cápsula Editada por Monitor");
    assert.equal(upsertedCap.status, "PUBLISHED");

    // 13. get_session incluye subtopics + microChecks, audioCapsules y remediationCapsules
    const fullSession = await callMcp(stuAuth, "get_session", { sessionId: session.id });
    assert.equal(fullSession.subtopics.length, 1);
    assert.equal(fullSession.subtopics[0].microChecks.length, 3);
    assert.equal(fullSession.audioCapsules.length, 1);
    assert.equal(fullSession.audioCapsules[0].id, cap2.id);
    assert.equal(fullSession.remediationCapsules.length, 1);

    // 14. delete_session borra objetos de audio-capsules Y session-clips en Supabase Storage
    const delSessionRes = await callMcp(monAuth, "delete_session", { sessionId: session.id });
    assert.equal(delSessionRes.deleted, true);
    assert.ok(deletedObjects.audio.includes(cap2Path));
    assert.ok(deletedObjects.video.includes(`${monitor.id}/${session.id}/clip_cleanup.mp4`));
    assert.ok(deletedObjects.video.includes(`${monitor.id}/${session.id}/thumb_cleanup.jpg`));
  } finally {
    globalThis.fetch = originalFetch;
    if (prevSupabaseUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevSupabaseUrl;
    if (prevServiceKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceKey;

    if (cohortId) {
      await prisma.cohortGroup.delete({ where: { id: cohortId } }).catch(() => {});
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
    }
  }
});
