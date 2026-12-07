import test from "node:test";
import assert from "node:assert/strict";
import {
  AUDIO_CAPSULES_BUCKET,
  MAX_AUDIO_CAPSULE_BYTES,
} from "../../src/lib/supabase-storage";
import {
  CohortLeadershipError,
  computeAnonVoterHash,
  isTaskGalleryUnlocked,
  requireCohortLeader,
  resolveEffectiveDueAtUtc,
} from "../../src/lib/cohort-security";
import {
  clampSurvivalMinutes,
  estimateTotalSurvivalMinutes,
  normalizeSurvivalBlockMode,
  parseRubricJson,
  parseSurvivalBlocksJson,
  serializeRubricJson,
  serializeSurvivalBlocksJson,
} from "../../src/lib/academic/survival-blocks";
import {
  computeSubtopicMasterySummary,
  gradeMicroCheckAttempt,
  parseMicroCheckOptions,
  parseSubtopicTakeaways,
} from "../../src/lib/academic/micro-checks";
import {
  buildAudioCapsuleStoragePath,
  estimateAudioCapsulesDownloadBytes,
  formatAudioBytesCompact,
  isAllowedAudioCapsuleMime,
  isSafeAudioStoragePath,
  normalizeAudioCapsuleMimeType,
  validateAudioCapsuleSize,
} from "../../src/lib/audio-capsules";
import {
  checkSocraticNoSolutionGuard,
  extractWordShingles,
  findVerbatimShingleOverlap,
  normalizeDraftSnapshotHash,
  sha256Hex,
  validateGroupSynthesisIntegrity,
} from "../../src/lib/integrity";
import {
  buildRubricCriterionTargetKey,
  buildSubtopicTargetKey,
  evaluateFrictionThreshold,
  isRemediationLockStale,
  isValidFrictionSignalType,
} from "../../src/lib/telemetry";
import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/auth";
import { getCohortManagementData } from "../../src/server/cohort-queries";

test("Unit - Wave0 Storage & Audio Capsules: constantes, MIME allowlist, rutas y peso", () => {
  assert.equal(AUDIO_CAPSULES_BUCKET, "audio-capsules");
  assert.equal(MAX_AUDIO_CAPSULE_BYTES, 10_485_760);

  assert.equal(normalizeAudioCapsuleMimeType("audio/ogg; codecs=opus"), "audio/ogg; codecs=opus");
  assert.equal(isAllowedAudioCapsuleMime("audio/mpeg"), true);
  assert.equal(isAllowedAudioCapsuleMime("audio/webm; codecs=opus"), true);
  assert.equal(isAllowedAudioCapsuleMime("application/javascript"), false);

  assert.equal(validateAudioCapsuleSize(1024).ok, true);
  assert.equal(validateAudioCapsuleSize(0).ok, false);
  assert.equal(validateAudioCapsuleSize(MAX_AUDIO_CAPSULE_BYTES + 1).ok, false);

  const safePath = buildAudioCapsuleStoragePath({
    cohortId: "coh_1",
    sessionId: "ses_1",
    externalKey: "Intro Tema 1",
    fileName: "capsula final.ogg",
    timestampMs: 1700000000000,
  });
  assert.equal(isSafeAudioStoragePath(safePath, "ses_1"), true);
  assert.equal(isSafeAudioStoragePath("../secret/a.ogg"), false);
  assert.equal(isSafeAudioStoragePath("/abs/a.ogg"), false);

  assert.equal(formatAudioBytesCompact(512), "512 B");
  assert.equal(formatAudioBytesCompact(2048), "2 KB");
  const est = estimateAudioCapsulesDownloadBytes([{ fileSizeBytes: 524_288 }, { fileSizeBytes: 1_048_576 }]);
  assert.equal(est.count, 2);
  assert.equal(est.formatted, "1.5 MB");
});

test("Unit - Wave0 Cohort Security: timezone America/Bogota, gallery lock y anonVoterHash", () => {
  const dueUtc = resolveEffectiveDueAtUtc({
    dueDate: "2026-12-10",
    dueTime: "23:59",
    timezone: "America/Bogota",
  });
  // 23:59:59.999 America/Bogota (UTC-5) === 04:59:59.999Z del día siguiente
  assert.equal(dueUtc.toISOString(), "2026-12-11T04:59:59.999Z");

  const beforeDue = new Date("2026-12-11T04:59:59.000Z");
  const afterDue = new Date("2026-12-11T05:00:00.000Z");

  assert.equal(
    isTaskGalleryUnlocked({
      dueDate: "2026-12-10",
      dueTime: "23:59",
      timezone: "America/Bogota",
      postDueGalleryEnabled: true,
      now: beforeDue,
    }),
    false
  );
  assert.equal(
    isTaskGalleryUnlocked({
      dueDate: "2026-12-10",
      dueTime: "23:59",
      timezone: "America/Bogota",
      postDueGalleryEnabled: true,
      now: afterDue,
    }),
    true
  );
  assert.equal(
    isTaskGalleryUnlocked({
      dueDate: "2026-12-10",
      dueTime: "23:59",
      timezone: "America/Bogota",
      postDueGalleryEnabled: false,
      now: afterDue,
    }),
    false
  );

  // Scoped HMAC hashes prevent cross-target correlation
  const h1 = computeAnonVoterHash({
    cohortId: "c1",
    targetKey: "subtopic:s1",
    userId: "u1",
    secret: "test-secret",
  });
  const h2 = computeAnonVoterHash({
    cohortId: "c1",
    targetKey: "subtopic:s2",
    userId: "u1",
    secret: "test-secret",
  });
  assert.equal(h1.length, 64);
  assert.notEqual(h1, h2);
});

test("Unit - Wave0 Academic Survival Blocks & Micro-Checks", () => {
  assert.equal(normalizeSurvivalBlockMode("OFFLINE_PAPEL"), "OFFLINE_PAPEL");
  assert.equal(normalizeSurvivalBlockMode("ONLINE_PC"), "ONLINE_PC");
  assert.equal(clampSurvivalMinutes(5), 15);
  assert.equal(clampSurvivalMinutes(45), 30);

  const rubricJson = serializeRubricJson([
    {
      id: "c1",
      title: "Planteamiento formal",
      weightPct: 40,
      plainMeaning: "Escribir claramente hipótesis y variables",
      mustHaveChecklist: ["Definir variables", "Indicar supuestos"],
    },
  ]);
  const parsedRubric = parseRubricJson(rubricJson);
  assert.equal(parsedRubric.length, 1);
  assert.equal(parsedRubric[0].weightPct, 40);

  const blocksJson = serializeSurvivalBlocksJson([
    {
      id: "b1",
      title: "Bosquejo en hoja",
      minutes: 15,
      mode: "OFFLINE_PAPEL",
      materials: ["Hoja", "Lápiz"],
      checklist: ["Dibujar diagrama"],
      criterionIds: ["c1"],
    },
    {
      id: "b2",
      title: "Redacción final",
      minutes: 25,
      mode: "ONLINE_PC",
      materials: ["Documento"],
      checklist: ["Revisar rúbrica"],
      criterionIds: ["c1"],
    },
  ]);
  const parsedBlocks = parseSurvivalBlocksJson(blocksJson);
  assert.equal(parsedBlocks.length, 2);
  assert.equal(parsedBlocks[0].mode, "OFFLINE_PAPEL");
  assert.equal(estimateTotalSurvivalMinutes(parsedBlocks), 40);

  const options = parseMicroCheckOptions(
    JSON.stringify([
      { id: "a", text: "Primera" },
      { id: "b", text: "Segunda" },
    ])
  );
  assert.equal(options.length, 2);
  assert.deepEqual(parseSubtopicTakeaways('["Idea 1","Idea 2"]'), ["Idea 1", "Idea 2"]);

  const gradeOk = gradeMicroCheckAttempt(
    { options, correctOptionId: "b", explanation: "Porque..." },
    "b"
  );
  assert.equal(gradeOk.isValidOption, true);
  assert.equal(gradeOk.isCorrect, true);

  const summary = computeSubtopicMasterySummary(
    [{ id: "mc1" }, { id: "mc2" }],
    { mc1: { isCorrect: true }, mc2: { isCorrect: false } }
  );
  assert.equal(summary.accuracyPct, 50);
  assert.equal(summary.completed, true);
});

test("Unit - Wave0 Integrity & Telemetry: 6-word shingle, no-solution guard y k-anonymity", () => {
  assert.equal(sha256Hex("abc").length, 64);
  assert.equal(
    normalizeDraftSnapshotHash("Hola   mundo\r\n", " enfoque "),
    normalizeDraftSnapshotHash("Hola mundo", "enfoque")
  );

  const src = "La derivada mide la razón de cambio instantánea de una función continua";
  const shingles = extractWordShingles(src, 6);
  assert.ok(shingles.size > 0);

  const overlapBad = findVerbatimShingleOverlap(
    "En resumen, la derivada mide la razón de cambio en este problema.",
    [src],
    6
  );
  assert.equal(overlapBad.hasOverlap, true);

  const overlapClean = findVerbatimShingleOverlap(
    "El grupo analizó cómo varía una curva punto a punto usando límites.",
    [src],
    6
  );
  assert.equal(overlapClean.hasOverlap, false);

  const synthCheck = validateGroupSynthesisIntegrity(
    "El estudiante Mateo@uni.edu propuso usar el cambio instantáneo.",
    [{ contentText: src, authorName: "Mateo Pérez", authorEmail: "Mateo@uni.edu" }]
  );
  assert.equal(synthCheck.ok, false);

  assert.equal(checkSocraticNoSolutionGuard("¿Qué pasa si revisas el signo del límite?").safe, true);
  assert.equal(
    checkSocraticNoSolutionGuard("Copia y pega esto para entregar tu tarea.").safe,
    false
  );
  assert.equal(
    checkSocraticNoSolutionGuard("```ts\nconst a = 1;\nconst b = 2;\nconst c = 3;\nreturn a+b+c;\n```").safe,
    false
  );

  assert.equal(isValidFrictionSignalType("LOST_HERE"), true);
  assert.equal(isValidFrictionSignalType("OTHER"), false);
  assert.equal(buildSubtopicTargetKey("s1"), "subtopic:s1");
  assert.equal(buildRubricCriterionTargetKey("t1", "c1"), "task:t1:crit:c1");

  const smallCohort = evaluateFrictionThreshold({
    uniqueAffectedCount: 2,
    cohortActiveCount: 4,
    thresholdPct: 35,
    minSamples: 5,
  });
  assert.equal(smallCohort.isCohortKAnonymous, false);
  assert.equal(smallCohort.thresholdExceeded, false);

  const triggered = evaluateFrictionThreshold({
    uniqueAffectedCount: 4,
    cohortActiveCount: 10,
    thresholdPct: 35,
    minSamples: 5,
  });
  assert.equal(triggered.isCohortKAnonymous, true);
  assert.equal(triggered.isGranularSignalSuppressed, false);
  assert.equal(triggered.frictionPct, 40);
  assert.equal(triggered.thresholdExceeded, true);

  assert.equal(isRemediationLockStale(new Date(Date.now() - 65_000)), true);
  assert.equal(isRemediationLockStale(new Date(Date.now() - 5_000)), false);
});

test("Integration - Wave0 DB Security: requireCohortLeader y getCohortManagementData sin email para STUDENT", async () => {
  const suffix = Date.now();
  let cohortId = "";
  const userIds: string[] = [];

  try {
    const [leader, student] = await Promise.all([
      prisma.user.create({
        data: {
          name: `Leader ${suffix}`,
          email: `leader-${suffix}@test.local`,
          passwordHash: hashPassword("TestPass123!"),
        },
      }),
      prisma.user.create({
        data: {
          name: `Student ${suffix}`,
          email: `student-${suffix}@test.local`,
          passwordHash: hashPassword("TestPass123!"),
        },
      }),
    ]);
    userIds.push(leader.id, student.id);

    const cohort = await prisma.cohortGroup.create({
      data: {
        name: `Wave0 Cohort ${suffix}`,
        inviteCode: `W0-${String(suffix).slice(-6)}`,
        createdById: leader.id,
      },
    });
    cohortId = cohort.id;

    await prisma.cohortMember.createMany({
      data: [
        { cohortId, userId: leader.id, role: "MONITOR" },
        { cohortId, userId: student.id, role: "STUDENT" },
      ],
    });

    const leaderOk = await requireCohortLeader(leader.id, cohortId);
    assert.equal(leaderOk.role, "MONITOR");

    await assert.rejects(
      () => requireCohortLeader(student.id, cohortId),
      (err: unknown) => err instanceof CohortLeadershipError && err.status === 403
    );

    const monitorView = await getCohortManagementData(cohortId, leader.id);
    assert.ok(monitorView);
    assert.ok(monitorView.members.every((m) => typeof m.user.email === "string"));

    const studentView = await getCohortManagementData(cohortId, student.id);
    assert.ok(studentView);
    assert.ok(studentView.members.every((m) => m.user.email === undefined));
    assert.ok(studentView.members.every((m) => !("email" in m.user)));
  } finally {
    if (cohortId) {
      await prisma.cohortGroup.delete({ where: { id: cohortId } }).catch(() => {});
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
    }
  }
});
