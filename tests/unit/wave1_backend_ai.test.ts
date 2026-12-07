import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";
import {
  generateSessionSubtopicsAndChecksAI,
  translateTaskRubricAndBlocksAI,
} from "../../src/lib/ai/learning-pack-ai";
import { generateAnonymousGroupSynthesisAI } from "../../src/lib/ai/group-synthesis";
import { auditDraftAgainstRubricAI } from "../../src/lib/ai/rubric-auditor";
import { generateRemediationCapsuleAI } from "../../src/lib/ai/remediation-capsule";
import {
  checkSocraticNoSolutionGuard,
  findVerbatimShingleOverlap,
  normalizeDraftSnapshotHash,
  validateGroupSynthesisIntegrity,
} from "../../src/lib/integrity";
import {
  isTaskGalleryUnlocked,
  requireCohortLeader,
  CohortLeadershipError,
} from "../../src/lib/cohort-security";
import {
  generateTaskGroupSynthesisInternal,
  getMyPrivateDraftAction,
  getTaskReferenceGalleryAction,
  savePrivateDraftAction,
} from "../../src/server/antiplagiarism-actions";
import {
  auditDraftAgainstRubricAction,
  getMySocraticReviewsAction,
} from "../../src/server/rubric-audit-actions";
import {
  evaluateRemediationThresholdInternal,
  getCohortFrictionHeatmapAction,
  recordAnonymousFrictionEventInternal,
  recordFrictionSignalAction,
} from "../../src/server/telemetry-actions";
import {
  generateSessionSubtopicsAndChecksAction,
  submitMicroCheckAttemptAction,
} from "../../src/server/learning-pack-actions";
import { buildSubtopicTargetKey } from "../../src/lib/telemetry";

test("Unit - Wave1 AI Learning Pack: subtemas con 3-4 micro-checks y bloques de supervivencia 15-30m", async () => {
  const subtopicsRes = await generateSessionSubtopicsAndChecksAI(
    {
      sessionTitle: "Lógica Proposicional y Tablas",
      subjectName: "Matemáticas Discretas",
      transcript:
        "Hoy vimos implicación lógica p → q. También analizamos el contrarrecíproco ¬q → ¬p y por qué la única fila falsa de p → q ocurre cuando p es verdadero y q es falso.",
    },
    async () =>
      JSON.stringify({
        subtopics: [
          {
            title: "Implicación lógica (p → q)",
            plainSummary: "Cuando el antecedente es verdadero, el consecuente no puede fallar.",
            keyTakeaways: ["Solo es falsa si V → F", "Equivale a ¬p ∨ q"],
            startSeconds: 0,
            endSeconds: 480,
            estimatedMinutes: 8,
            microChecks: [
              {
                prompt: "¿En qué caso p → q resulta falsa?",
                options: [
                  { id: "a", text: "Cuando p es verdadera y q es falsa" },
                  { id: "b", text: "Cuando p y q son falsas" },
                  { id: "c", text: "Cuando p es falsa y q verdadera" },
                ],
                correctOptionId: "a",
                explanation: "Una promesa solo se incumple si la condición se da y el resultado no.",
              },
              {
                prompt: "Verdadero o falso: ¬q → ¬p es equivalente a p → q.",
                options: [
                  { id: "v", text: "Verdadero" },
                  { id: "f", text: "Falso" },
                ],
                correctOptionId: "v",
                explanation: "El contrarrecíproco siempre conserva la misma tabla de verdad.",
              },
              {
                prompt: "¿Qué expresión equivale lógicamente a p → q?",
                options: [
                  { id: "a", text: "¬p ∨ q" },
                  { id: "b", text: "p ∧ ¬q" },
                ],
                correctOptionId: "a",
                explanation: "Por equivalencia condicional estándar.",
              },
            ],
          },
        ],
      })
  );

  assert.equal(subtopicsRes.usedAI, true);
  assert.equal(subtopicsRes.subtopics.length, 1);
  assert.equal(subtopicsRes.subtopics[0].microChecks.length, 3);
  assert.equal(subtopicsRes.subtopics[0].microChecks[0].correctOptionId, "a");

  const rubricRes = await translateTaskRubricAndBlocksAI(
    {
      taskTitle: "Taller 2: Demostraciones",
      subjectName: "Matemáticas Discretas",
      officialRubricRaw: "40% Rigor formal, 40% Casos base, 20% Claridad.",
    },
    async () =>
      JSON.stringify({
        criteria: [
          {
            id: "c1",
            title: "Rigor formal",
            weightPct: 60,
            plainMeaning: "Justificar cada paso con una regla explícita.",
            mustHaveChecklist: ["Nombrar la regla aplicada"],
          },
          {
            id: "c2",
            title: "Claridad",
            weightPct: 40,
            plainMeaning: "Ordenar los pasos de arriba hacia abajo.",
            mustHaveChecklist: ["Concluir explícitamente"],
          },
        ],
        survivalBlocks: [
          {
            id: "b1",
            title: "Bosquejo en hoja",
            minutes: 10, // Debe ajustarse al mínimo de 15 min
            mode: "OFFLINE_PAPEL",
            materials: ["Hoja", "Lápiz"],
            checklist: ["Anotar hipótesis"],
            criterionIds: ["c1"],
          },
          {
            id: "b2",
            title: "Digitación final",
            minutes: 45, // Debe ajustarse al máximo de 30 min
            mode: "ONLINE_PC",
            materials: ["PC"],
            checklist: ["Revisar PDF"],
            criterionIds: ["c2"],
          },
        ],
      })
  );

  assert.equal(rubricRes.usedAI, true);
  assert.equal(rubricRes.criteria.length, 2);
  assert.equal(rubricRes.survivalBlocks[0].minutes, 15);
  assert.equal(rubricRes.survivalBlocks[0].mode, "OFFLINE_PAPEL");
  assert.equal(rubricRes.survivalBlocks[1].minutes, 30);
  assert.equal(rubricRes.survivalBlocks[1].mode, "ONLINE_PC");
});

test("Unit - Wave1 Anti-Plagio Group Synthesis: reescritura ante shingle de 6+ palabras y fallback seguro sin PII", async () => {
  const sourceDrafts = [
    {
      contentText:
        "La derivada mide la razón de cambio instantánea de una función continua en un punto exacto.",
      approachSummary: "Definición por límites",
      authorName: "Camila Rodríguez",
      authorEmail: "camila.rodriguez@uni.edu.co",
    },
    {
      contentText:
        "Para calcular la pendiente tangente evaluamos el cociente incremental cuando h tiende a cero.",
      approachSummary: "Cociente incremental",
      authorName: "Mateo Vargas",
      authorEmail: "mateo@uni.edu.co",
    },
  ];

  // Caso 1: primera respuesta viola (cita 6+ palabras y filtra nombre/correo), segunda corrige limpiamente
  let callCount = 0;
  const rewritten = await generateAnonymousGroupSynthesisAI(
    {
      taskTitle: "Análisis de Razón de Cambio",
      drafts: sourceDrafts,
    },
    async () => {
      callCount += 1;
      if (callCount === 1) {
        return JSON.stringify({
          commonApproaches: [
            "Camila explicó que la derivada mide la razón de cambio instantánea de una función.",
          ],
          commonMistakes: ["Confundir el límite cuando h tiende a cero."],
          analogousExampleMarkdown: "Contacto camila.rodriguez@uni.edu.co para ver más.",
          synthesisMarkdown: "En resumen el grupo avanza bien.",
        });
      }
      return JSON.stringify({
        commonApproaches: [
          "Interpretar la variación local de una curva mediante aproximaciones sucesivas.",
        ],
        commonMistakes: ["Omitir la verificación de continuidad antes de evaluar límites."],
        analogousExampleMarkdown:
          "Piensa en el velocímetro de un bus en carretera: marca la rapidez en ese instante, no el promedio de todo el viaje.",
        synthesisMarkdown:
          "El grupo conecta el concepto geométrico con el límite paso a paso y debe cuidar las hipótesis iniciales.",
      });
    }
  );

  assert.equal(callCount, 2);
  assert.equal(rewritten.usedAI, true);
  assert.equal(rewritten.integrityAdjusted, true);

  const combinedRewritten = [
    ...rewritten.commonApproaches,
    ...rewritten.commonMistakes,
    rewritten.analogousExampleMarkdown,
    rewritten.synthesisMarkdown,
  ].join("\n");
  assert.equal(
    validateGroupSynthesisIntegrity(combinedRewritten, sourceDrafts, 6).ok,
    true
  );

  // Caso 2: si ambas respuestas violan la regla de 6 palabras, cae al respaldo determinista seguro
  const fallbackRes = await generateAnonymousGroupSynthesisAI(
    {
      taskTitle: "Análisis de Razón de Cambio",
      drafts: sourceDrafts,
    },
    async () =>
      JSON.stringify({
        commonApproaches: [
          "La derivada mide la razón de cambio instantánea de una función continua.",
        ],
        commonMistakes: [
          "Evaluamos el cociente incremental cuando h tiende a cero sin revisar.",
        ],
        analogousExampleMarkdown: "La derivada mide la razón de cambio instantánea en un punto.",
        synthesisMarkdown: "Mateo presentó la pendiente tangente evaluamos el cociente incremental cuando h tiende a cero.",
      })
  );

  assert.equal(fallbackRes.usedAI, false);
  assert.equal(fallbackRes.integrityAdjusted, true);
  const combinedFallback = [
    ...fallbackRes.commonApproaches,
    ...fallbackRes.commonMistakes,
    fallbackRes.analogousExampleMarkdown,
    fallbackRes.synthesisMarkdown,
  ].join("\n");
  assert.equal(
    findVerbatimShingleOverlap(
      combinedFallback,
      sourceDrafts.map((d) => d.contentText),
      6
    ).hasOverlap,
    false
  );
  assert.equal(
    validateGroupSynthesisIntegrity(combinedFallback, sourceDrafts, 6).ok,
    true
  );
});

test("Unit - Wave1 Socratic Rubric Auditor: rechaza soluciones completas y cae a preguntas guía seguras", async () => {
  const criteria = [
    {
      id: "crit-1",
      title: "Hipótesis y variables",
      weightPct: 50,
      plainMeaning: "Definir claramente las variables del problema.",
      mustHaveChecklist: ["Nombrar unidades"],
    },
    {
      id: "crit-2",
      title: "Justificación matemática",
      weightPct: 50,
      plainMeaning: "Explicar por qué aplica el teorema.",
      mustHaveChecklist: ["Verificar continuidad"],
    },
  ];

  // Si la IA intenta entregar código largo o "copia y pega esto", reintenta y usa fallback socrático seguro
  let attempts = 0;
  const res = await auditDraftAgainstRubricAI(
    {
      taskTitle: "Optimización de Costos",
      rubricCriteria: criteria,
      draftText: "Definí x como unidades producidas y derivé la función de costo total.",
    },
    async () => {
      attempts += 1;
      return JSON.stringify({
        overallStatus: "PARCIAL",
        criteriaResults: [
          {
            criterionId: "crit-1",
            criterionTitle: "Hipótesis y variables",
            status: "PARCIAL",
            gapExplanation: "Copia y pega esto para entregar tu tarea sin problemas.",
            guidingQuestion: "```ts\nconst a = 1;\nconst b = 2;\nconst c = 3;\nconst d = 4;\n```",
          },
        ],
        priorityGap: "Aquí tienes la solución completa:",
        summaryFeedback: "Copia y pega esto.",
      });
    }
  );

  assert.equal(attempts, 2);
  assert.equal(res.usedAI, false);
  assert.equal(res.criteriaResults.length, 2);
  const combined = [
    res.priorityGap,
    res.summaryFeedback,
    ...res.criteriaResults.flatMap((c) => [c.gapExplanation, c.guidingQuestion]),
  ].join("\n");
  assert.equal(checkSocraticNoSolutionGuard(combined).safe, true);
});

test("Unit - Wave1 Remediation Capsule AI: analogía colombiana y quickCheck en es-CO", async () => {
  const capsule = await generateRemediationCapsuleAI({
    topicTitle: "Regla de la Cadena",
    subtopicTitle: "Derivación de funciones compuestas",
    plainSummary: "Derivada externa evaluada en la interna por derivada interna.",
    frictionPct: 45,
  });

  assert.ok(capsule.title.includes("Cápsula de Nivelación"));
  assert.ok(capsule.workedAnalogy.length > 20);
  assert.ok(capsule.explanationMarkdown.length > 20);
  assert.ok(capsule.quickCheck.length >= 2);
});

test("Unit - Wave1 Auth Guards: acciones protegidas rechazan usuario sin sesión", async () => {
  const draftRead = await getMyPrivateDraftAction("task_x");
  assert.equal(draftRead.success, false);

  const draftSave = await savePrivateDraftAction({
    taskId: "task_x",
    contentText: "Mi avance",
  });
  assert.equal(draftSave.success, false);

  const gallery = await getTaskReferenceGalleryAction("task_x");
  assert.equal(gallery.success, false);

  const auditGet = await getMySocraticReviewsAction("task_x");
  assert.equal(auditGet.success, false);

  const auditPost = await auditDraftAgainstRubricAction({
    taskId: "task_x",
    draftText: "Borrador de prueba",
  });
  assert.equal(auditPost.success, false);

  const heatmap = await getCohortFrictionHeatmapAction({ cohortId: "coh_x" });
  assert.equal(heatmap.success, false);
  assert.equal(heatmap.status, 401);

  const friction = await recordFrictionSignalAction({
    subjectId: "sub_x",
    subtopicId: "st_x",
    signalType: "LOST_HERE",
  });
  assert.equal(friction.success, false);

  const mcSubmit = await submitMicroCheckAttemptAction({
    microCheckId: "mc_x",
    selectedOptionId: "a",
  });
  assert.equal(mcSubmit.success, false);

  const genSub = await generateSessionSubtopicsAndChecksAction({ sessionId: "ses_x" });
  assert.equal(genSub.success, false);
});

test("Integration - Wave1 DB: telemetría cero PII, umbral single-flight, síntesis minDrafts y cuota socrática", async () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  let cohortId = "";
  const userIds: string[] = [];

  try {
    const users = await Promise.all(
      ["Monitor", "Ana", "Luis", "Sofi", "Juan"].map((label, idx) =>
        prisma.user.create({
          data: {
            name: `${label} ${suffix}`,
            email: `w1_${label.toLowerCase()}_${suffix}@test.local`,
            passwordHash: hashPassword("TestPass123!"),
            activeCohortId: null,
          },
        })
      )
    );
    userIds.push(...users.map((u) => u.id));
    const [monitor, s1, s2, s3, s4] = users;

    const cohort = await prisma.cohortGroup.create({
      data: {
        name: `Wave1 Cohort ${suffix}`,
        inviteCode: `W1-${String(Date.now()).slice(-6)}`,
        createdById: monitor.id,
        timezone: "America/Bogota",
        frictionThresholdPct: 35,
        frictionMinSamples: 5,
        socraticMaxReviewsPerTask: 3,
        synthesisMinDrafts: 3,
      },
    });
    cohortId = cohort.id;

    await prisma.cohortMember.createMany({
      data: [
        { cohortId, userId: monitor.id, role: "MONITOR" },
        { cohortId, userId: s1.id, role: "STUDENT" },
        { cohortId, userId: s2.id, role: "STUDENT" },
        { cohortId, userId: s3.id, role: "STUDENT" },
        { cohortId, userId: s4.id, role: "STUDENT" },
      ],
    });

    // Verificar que STUDENT falla requireCohortLeader con 403
    await assert.rejects(
      () => requireCohortLeader(s1.id, cohortId),
      (err: unknown) => err instanceof CohortLeadershipError && err.status === 403
    );

    const subject = await prisma.subject.create({
      data: {
        name: `Cálculo ${suffix}`,
        cohortId,
        userId: null,
      },
    });

    const session = await prisma.classSession.create({
      data: {
        subjectId: subject.id,
        cohortId,
        title: "Sesión de Límites",
        transcript: "El límite lateral izquierdo debe coincidir con el límite lateral derecho.",
      },
    });

    const subtopic = await prisma.sessionSubtopic.create({
      data: {
        sessionId: session.id,
        subjectId: subject.id,
        cohortId,
        externalKey: "limites-laterales",
        title: "Límites laterales",
        plainSummary: "Acercarse por izquierda y derecha al mismo valor.",
      },
    });

    // 1. Telemetría anónima idempotente (2/5 = 40% >= 35%, pero <3 granular hasta llegar a 3/5)
    const targetKey = buildSubtopicTargetKey(subtopic.id);
    const ev1 = await recordAnonymousFrictionEventInternal({
      cohortId,
      subjectId: subject.id,
      userId: s1.id,
      sessionId: session.id,
      subtopicId: subtopic.id,
      signalType: "LOST_HERE",
      targetKey,
      clientEventId: `evt-1-${suffix}`,
    });
    assert.equal(ev1.recorded, true);

    // Repetir con mismo clientEventId -> deduplicated
    const ev1Dup = await recordAnonymousFrictionEventInternal({
      cohortId,
      subjectId: subject.id,
      userId: s1.id,
      sessionId: session.id,
      subtopicId: subtopic.id,
      signalType: "LOST_HERE",
      targetKey,
      clientEventId: `evt-1-${suffix}`,
    });
    assert.equal(ev1Dup.recorded, false);
    assert.equal(ev1Dup.deduplicated, true);

    // 2 más -> 3/5 = 60% >= 35% y >= 3 señales granulares
    await recordAnonymousFrictionEventInternal({
      cohortId,
      subjectId: subject.id,
      userId: s2.id,
      sessionId: session.id,
      subtopicId: subtopic.id,
      signalType: "LOST_HERE",
      targetKey,
    });
    await recordAnonymousFrictionEventInternal({
      cohortId,
      subjectId: subject.id,
      userId: s3.id,
      sessionId: session.id,
      subtopicId: subtopic.id,
      signalType: "MICROCHECK_MISS",
      targetKey,
    });

    // Single-flight lock ante llamadas concurrentes
    const [r1, r2] = await Promise.all([
      evaluateRemediationThresholdInternal({ cohortId, subtopicId: subtopic.id }),
      evaluateRemediationThresholdInternal({ cohortId, subtopicId: subtopic.id }),
    ]);

    const triggeredCount = [r1, r2].filter((r) => r.triggered).length;
    assert.equal(triggeredCount, 1);

    const capsulesInDb = await prisma.remediationCapsule.findMany({
      where: { cohortId, triggerKey: targetKey },
    });
    assert.equal(capsulesInDb.length, 1);
    assert.equal(capsulesInDb[0].status, "PUBLISHED");

    // 2. Anti-plagio: síntesis bloqueada con <3 borradores, generada con >=3 borradores
    const futureDue = new Date(Date.now() + 86_400_000);
    const task = await prisma.taskAssignment.create({
      data: {
        subjectId: subject.id,
        cohortId,
        title: "Taller 1 Límites",
        dueDate: futureDue,
        dueTime: "23:59",
        dueAtUtc: futureDue,
      },
    });

    assert.equal(
      isTaskGalleryUnlocked({
        dueDate: task.dueDate,
        dueTime: task.dueTime,
        dueAtUtc: task.dueAtUtc,
        timezone: "America/Bogota",
      }),
      false
    );

    await prisma.studentTaskDraft.create({
      data: {
        taskId: task.id,
        userId: s1.id,
        cohortId,
        contentText: "Evaluamos la continuidad lateral verificando ambos límites en el punto crítico.",
        status: "SUBMITTED",
        galleryOptIn: true,
        submittedAt: new Date(),
      },
    });
    await prisma.studentTaskDraft.create({
      data: {
        taskId: task.id,
        userId: s2.id,
        cohortId,
        contentText: "Factorizamos el numerador y simplificamos el término que indetermina el cociente.",
        status: "DRAFT",
        galleryOptIn: false,
      },
    });

    const tooFew = await generateTaskGroupSynthesisInternal({ taskId: task.id });
    assert.equal(tooFew.insufficientDrafts, true);
    assert.equal(tooFew.generated, false);

    await prisma.studentTaskDraft.create({
      data: {
        taskId: task.id,
        userId: s3.id,
        cohortId,
        contentText: "Analizamos una tabla numérica cercana al valor objetivo para intuir la tendencia.",
        status: "SUBMITTED",
        galleryOptIn: false,
        submittedAt: new Date(),
      },
    });

    const synthOk = await generateTaskGroupSynthesisInternal({ taskId: task.id });
    assert.equal(synthOk.generated, true);
    assert.ok(synthOk.synthesis);

    // Segunda llamada con mismos borradores devuelve caché sin regenerar
    const synthCached = await generateTaskGroupSynthesisInternal({ taskId: task.id });
    assert.equal(synthCached.cached, true);
    assert.equal(synthCached.generated, false);

    // 3. Snapshot hash dedupe check
    const h1 = normalizeDraftSnapshotHash("Hola  mundo\r\n", "Enfoque A");
    const h2 = normalizeDraftSnapshotHash("Hola mundo", "Enfoque A");
    assert.equal(h1, h2);
  } finally {
    if (cohortId) {
      await prisma.cohortGroup.delete({ where: { id: cohortId } }).catch(() => {});
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
    }
  }
});
