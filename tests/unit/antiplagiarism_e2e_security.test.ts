import "./_setup_als";
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { workAsyncStorage } from "next/dist/server/app-render/work-async-storage.external";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";
import { RequestCookiesAdapter } from "next/dist/server/web/spec-extension/adapters/request-cookies";
import { RequestCookies } from "next/dist/server/web/spec-extension/cookies";
import { prisma } from "../../src/lib/prisma";
import { hashPassword, SESSION_COOKIE_NAME } from "../../src/lib/auth";
import {
  getMyPrivateDraftAction,
  getTaskReferenceGalleryAction,
  savePrivateDraftAction,
} from "../../src/server/antiplagiarism-actions";
import {
  auditDraftAgainstRubricAction,
  getMySocraticReviewsAction,
} from "../../src/server/rubric-audit-actions";
import { recordFrictionSignalAction } from "../../src/server/telemetry-actions";
import { GET as getReferenceGalleryRoute } from "../../src/app/api/tasks/[taskId]/reference-gallery/route";
import { GET as getCohortHeatmapRoute } from "../../src/app/api/cohort/[cohortId]/friction-heatmap/route";
import { buildSubtopicTargetKey } from "../../src/lib/telemetry";

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

async function createSessionTokenForUser(userId: string): Promise<string> {
  const rawToken = crypto.randomBytes(24).toString("hex");
  await prisma.userSession.create({
    data: {
      userId,
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(Date.now() + 3600_000),
    },
  });
  return rawToken;
}

async function runAsSessionUser<T>(rawToken: string, fn: () => Promise<T>): Promise<T> {
  const headers = new Headers({
    cookie: `${SESSION_COOKIE_NAME}=${rawToken}`,
  });
  const sealedCookies = RequestCookiesAdapter.seal(new RequestCookies(headers));

  const mockWorkStore = {
    route: "/test-security",
    forceStatic: false,
    dynamicShouldError: false,
  } as unknown as Parameters<typeof workAsyncStorage.run>[0];

  const mockWorkUnitStore = {
    type: "request",
    phase: "action",
    cookies: sealedCookies,
    mutableCookies: sealedCookies,
    userspaceMutableCookies: sealedCookies,
  } as unknown as Parameters<typeof workUnitAsyncStorage.run>[0];

  return workAsyncStorage.run(mockWorkStore, () =>
    workUnitAsyncStorage.run(mockWorkUnitStore, fn)
  );
}

test("Integration - Anti-Plagiarism & E2E Security: gallery lock 403/200, draft isolation from MONITOR, Socratic quota=3 + hash dedupe, zero-PII telemetry", async () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  let cohortId = "";
  const userIds: string[] = [];

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    if (urlStr.includes("generativelanguage.googleapis.com")) {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      overallStatus: "PARCIAL",
                      criteriaResults: [
                        {
                          criterionId: "crit-1",
                          criterionTitle: "Hipótesis y variables",
                          status: "CUMPLIDO",
                          gapExplanation: "Las variables quedaron bien definidas.",
                          guidingQuestion: "¿Cómo validarías el rango de validez en el borde?",
                        },
                        {
                          criterionId: "crit-2",
                          criterionTitle: "Justificación matemática",
                          status: "PARCIAL",
                          gapExplanation: "Falta mencionar la condición de continuidad.",
                          guidingQuestion: "¿Qué requisito previo pide el teorema antes de derivar?",
                        },
                      ],
                      priorityGap: "Justificar continuidad en el intervalo.",
                      summaryFeedback: "Vas por buen camino; refuerza la hipótesis de continuidad.",
                    }),
                  },
                ],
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
    const pw = hashPassword("SecurityWave3!");
    const [monitor, studentA, studentB, studentC] = await Promise.all([
      prisma.user.create({
        data: {
          name: `Monitor Sec ${suffix}`,
          email: `sec_mon_${suffix}@test.local`,
          passwordHash: pw,
        },
      }),
      prisma.user.create({
        data: {
          name: `EstA Sec ${suffix}`,
          email: `sec_a_${suffix}@test.local`,
          passwordHash: pw,
        },
      }),
      prisma.user.create({
        data: {
          name: `EstB Sec ${suffix}`,
          email: `sec_b_${suffix}@test.local`,
          passwordHash: pw,
        },
      }),
      prisma.user.create({
        data: {
          name: `EstC Sec ${suffix}`,
          email: `sec_c_${suffix}@test.local`,
          passwordHash: pw,
        },
      }),
    ]);
    userIds.push(monitor.id, studentA.id, studentB.id, studentC.id);

    const cohort = await prisma.cohortGroup.create({
      data: {
        name: `Cohorte Sec ${suffix}`,
        inviteCode: `SC-${suffix.slice(-5).toUpperCase()}`,
        createdById: monitor.id,
        timezone: "America/Bogota",
        frictionThresholdPct: 30,
        frictionMinSamples: 3,
        socraticMaxReviewsPerTask: 3,
        postDueGalleryEnabled: true,
      },
    });
    cohortId = cohort.id;

    await prisma.cohortMember.createMany({
      data: [
        { cohortId, userId: monitor.id, role: "MONITOR" },
        { cohortId, userId: studentA.id, role: "STUDENT" },
        { cohortId, userId: studentB.id, role: "STUDENT" },
        { cohortId, userId: studentC.id, role: "STUDENT" },
      ],
    });

    const subject = await prisma.subject.create({
      data: {
        cohortId,
        userId: monitor.id,
        name: `Análisis Real ${suffix}`,
      },
    });

    const session = await prisma.classSession.create({
      data: {
        subjectId: subject.id,
        cohortId,
        userId: monitor.id,
        title: `Sesión Continuidad ${suffix}`,
      },
    });

    const subtopic = await prisma.sessionSubtopic.create({
      data: {
        sessionId: session.id,
        subjectId: subject.id,
        cohortId,
        externalKey: "sub_cont_1",
        title: "Teorema del Valor Intermedio",
        plainSummary: "Si es continua en [a,b] y cambia de signo, cruza el eje.",
      },
    });

    const futureDue = new Date(Date.now() + 72 * 3600_000);
    const task = await prisma.taskAssignment.create({
      data: {
        subjectId: subject.id,
        cohortId,
        title: `Entrega Seguridad ${suffix}`,
        dueDate: futureDue,
        dueTime: "23:59",
        dueAtUtc: futureDue,
        rubricJson: JSON.stringify([
          {
            id: "crit-1",
            title: "Hipótesis y variables",
            weightPct: 50,
            plainMeaning: "Identifica variables e hipótesis.",
            mustHaveChecklist: ["Variables explícitas"],
          },
          {
            id: "crit-2",
            title: "Justificación matemática",
            weightPct: 50,
            plainMeaning: "Explica la continuidad antes de aplicar el teorema.",
            mustHaveChecklist: ["Probar continuidad"],
          },
        ]),
      },
    });

    const [monToken, aToken, bToken, cToken] = await Promise.all([
      createSessionTokenForUser(monitor.id),
      createSessionTokenForUser(studentA.id),
      createSessionTokenForUser(studentB.id),
      createSessionTokenForUser(studentC.id),
    ]);

    // 1. Aislamiento estricto de borradores privados (ni STUDENT B ni MONITOR pueden leer el borrador de STUDENT A)
    const savedA = await runAsSessionUser(aToken, () =>
      savePrivateDraftAction({
        taskId: task.id,
        contentText: "Borrador privado secreto de EstA sobre el teorema.",
        approachSummary: "Uso de continuidad en [0, 1]",
        status: "SUBMITTED",
        galleryOptIn: true,
        galleryAttribution: "FIRST_NAME",
      })
    );
    assert.equal(savedA.success, true);

    await runAsSessionUser(bToken, () =>
      savePrivateDraftAction({
        taskId: task.id,
        contentText: "Borrador de EstB sin opt-in a galería.",
        status: "SUBMITTED",
        galleryOptIn: false,
      })
    );

    await runAsSessionUser(cToken, () =>
      savePrivateDraftAction({
        taskId: task.id,
        contentText: "Borrador en progreso de EstC aún en DRAFT aunque opt-in sea true.",
        status: "DRAFT",
        galleryOptIn: true,
      })
    );

    const readByB = await runAsSessionUser(bToken, () => getMyPrivateDraftAction(task.id));
    assert.equal(readByB.success, true);
    if (readByB.success) {
      assert.ok(readByB.data);
      assert.ok(!readByB.data?.contentText.includes("secreto de EstA"));
    }

    const readByMonitor = await runAsSessionUser(monToken, () => getMyPrivateDraftAction(task.id));
    assert.equal(readByMonitor.success, true);
    if (readByMonitor.success) {
      assert.equal(readByMonitor.data, null);
    }

    // 2. Bloqueo pre-cierre (403) vs desbloqueo post-cierre (200) en Galería de Referencias
    const preDueAction = await runAsSessionUser(bToken, () =>
      getTaskReferenceGalleryAction(task.id)
    );
    assert.equal(preDueAction.success, true);
    if (preDueAction.success) {
      assert.equal(preDueAction.data.locked, true);
      assert.equal(preDueAction.data.items.length, 0);
    }

    const preDueHttp = await runAsSessionUser(bToken, () =>
      getReferenceGalleryRoute(
        new NextRequest(`http://localhost/api/tasks/${task.id}/reference-gallery`),
        { params: Promise.resolve({ taskId: task.id }) }
      )
    );
    assert.equal(preDueHttp.status, 403);
    const preDueBody = (await preDueHttp.json()) as { locked?: boolean };
    assert.equal(preDueBody.locked, true);

    // Probar desbloqueo con reloj posterior en acción y en ruta HTTP
    const afterDue = new Date(futureDue.getTime() + 60_000);
    const postDueAction = await runAsSessionUser(bToken, () =>
      getTaskReferenceGalleryAction(task.id, { now: afterDue })
    );
    assert.equal(postDueAction.success, true);
    if (postDueAction.success) {
      assert.equal(postDueAction.data.locked, false);
      assert.equal(postDueAction.data.items.length, 1);
      assert.equal(postDueAction.data.items[0].attributionLabel, "EstA");
      const jsonStr = JSON.stringify(postDueAction.data);
      assert.equal(jsonStr.includes(studentA.id), false);
      assert.equal(jsonStr.includes(studentA.email), false);
    }

    const pastDue = new Date(Date.now() - 3600_000);
    await prisma.taskAssignment.update({
      where: { id: task.id },
      data: { dueDate: pastDue, dueAtUtc: pastDue, galleryUnlockAtUtc: pastDue },
    });

    const postDueHttp = await runAsSessionUser(bToken, () =>
      getReferenceGalleryRoute(
        new NextRequest(`http://localhost/api/tasks/${task.id}/reference-gallery`),
        { params: Promise.resolve({ taskId: task.id }) }
      )
    );
    assert.equal(postDueHttp.status, 200);
    const postDueBody = (await postDueHttp.json()) as {
      locked: boolean;
      items: Array<{ contentText: string }>;
    };
    assert.equal(postDueBody.locked, false);
    assert.equal(postDueBody.items.length, 1);
    assert.ok(postDueBody.items[0].contentText.includes("EstA"));

    // 3. Cuota Socrática default = 3 + deduplicación por draftSnapshotHash
    const initialReviews = await runAsSessionUser(aToken, () =>
      getMySocraticReviewsAction(task.id)
    );
    assert.equal(initialReviews.success, true);
    if (initialReviews.success) {
      assert.equal(initialReviews.data.quota.maxReviews, 3);
      assert.equal(initialReviews.data.quota.remainingReviews, 3);
    }

    const audit1 = await runAsSessionUser(aToken, () =>
      auditDraftAgainstRubricAction({
        taskId: task.id,
        draftText: "Intento 1: Definí x en [0, 1] y calculé f(0) < 0 y f(1) > 0.",
        approachSummary: "Enfoque 1",
      })
    );
    assert.equal(audit1.success, true);
    if (audit1.success) {
      assert.equal(audit1.data.fromCache, false);
      assert.equal(audit1.data.quotaRemaining, 2);
    }

    // Repetir con espacios/saltos equivalentes -> deduce caché sin gastar cuota
    const audit1Dup = await runAsSessionUser(aToken, () =>
      auditDraftAgainstRubricAction({
        taskId: task.id,
        draftText: "Intento 1:   Definí x en [0, 1] y calculé f(0) < 0 y f(1) > 0.  \r\n",
        approachSummary: "Enfoque 1",
      })
    );
    assert.equal(audit1Dup.success, true);
    if (audit1Dup.success) {
      assert.equal(audit1Dup.data.deduplicated, true);
      assert.equal(audit1Dup.data.fromCache, true);
      assert.equal(audit1Dup.data.quotaRemaining, 2);
    }

    const audit2 = await runAsSessionUser(aToken, () =>
      auditDraftAgainstRubricAction({
        taskId: task.id,
        draftText: "Intento 2: Agregué verificación de polinomio continuo en todo R.",
      })
    );
    assert.equal(audit2.success, true);
    if (audit2.success) assert.equal(audit2.data.quotaRemaining, 1);

    const audit3 = await runAsSessionUser(aToken, () =>
      auditDraftAgainstRubricAction({
        taskId: task.id,
        draftText: "Intento 3: Concluí la existencia de raíz c en el intervalo abierto.",
      })
    );
    assert.equal(audit3.success, true);
    if (audit3.success) assert.equal(audit3.data.quotaRemaining, 0);

    const audit4 = await runAsSessionUser(aToken, () =>
      auditDraftAgainstRubricAction({
        taskId: task.id,
        draftText: "Intento 4: Debería rechazarse por cuota agotada.",
      })
    );
    assert.equal(audit4.success, false);
    if (!audit4.success) assert.equal(audit4.status, 429);

    // 4. FrictionTelemetryEvent cero PII + bloqueo 403 a STUDENT en /api/cohort/[cohortId]/friction-heatmap
    const targetKey = buildSubtopicTargetKey(subtopic.id);
    const sigRes = await runAsSessionUser(aToken, () =>
      recordFrictionSignalAction({
        cohortId,
        subjectId: subject.id,
        sessionId: session.id,
        subtopicId: subtopic.id,
        signalType: "LOST_HERE",
        targetKey,
        clientEventId: `sec-lost-${suffix}`,
      })
    );
    assert.equal(sigRes.success, true);

    const telemetryRows = await prisma.frictionTelemetryEvent.findMany({
      where: { cohortId, targetKey },
    });
    assert.ok(telemetryRows.length >= 1);
    for (const row of telemetryRows) {
      const serialized = JSON.stringify(row);
      assert.equal("userId" in row, false);
      assert.equal(serialized.includes(studentA.id), false);
      assert.equal(serialized.includes(studentA.email), false);
      assert.equal(serialized.includes(studentA.name), false);
      assert.match(row.anonVoterHash, /^[a-f0-9]{64}$/);
    }

    const stuHeatmapRes = await runAsSessionUser(aToken, () =>
      getCohortHeatmapRoute(
        new NextRequest(`http://localhost/api/cohort/${cohortId}/friction-heatmap`),
        { params: Promise.resolve({ cohortId }) }
      )
    );
    assert.equal(stuHeatmapRes.status, 403);

    const monHeatmapRes = await runAsSessionUser(monToken, () =>
      getCohortHeatmapRoute(
        new NextRequest(`http://localhost/api/cohort/${cohortId}/friction-heatmap`),
        { params: Promise.resolve({ cohortId }) }
      )
    );
    assert.equal(monHeatmapRes.status, 200);
    const monHeatmapText = await monHeatmapRes.text();
    assert.equal(monHeatmapText.includes(studentA.email), false);
    assert.equal(monHeatmapText.includes(studentA.id), false);
  } finally {
    globalThis.fetch = originalFetch;
    if (cohortId) {
      await prisma.cohortGroup.delete({ where: { id: cohortId } }).catch(() => {});
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
    }
  }
});
