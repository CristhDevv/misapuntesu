import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  CohortLeadershipError,
  requireCohortLeader,
} from "@/lib/cohort-security";
import { evaluateRemediationThresholdInternal } from "@/server/telemetry-actions";

function hasValidCronSecret(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerSecret = req.headers.get("x-cron-secret")?.trim() || "";
  const candidate = bearer || headerSecret;
  if (!candidate) return false;

  const a = Buffer.from(secret, "utf8");
  const b = Buffer.from(candidate, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  try {
    const isCron = hasValidCronSecret(req);
    const body = (await req.json().catch(() => ({}))) as {
      cohortId?: string;
      subtopicId?: string;
      force?: boolean;
    };

    const cohortId = body.cohortId?.trim() || null;
    const subtopicId = body.subtopicId?.trim() || null;
    const force = Boolean(body.force);

    if (!isCron) {
      const user = await getCurrentUser();
      if (!user) {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
      }

      let resolvedCohortId = cohortId;
      if (!resolvedCohortId && subtopicId) {
        const subtopic = await prisma.sessionSubtopic.findUnique({
          where: { id: subtopicId },
          select: { cohortId: true, session: { select: { cohortId: true } } },
        });
        resolvedCohortId = subtopic?.cohortId ?? subtopic?.session.cohortId ?? null;
      }

      if (!resolvedCohortId) {
        return NextResponse.json(
          { error: "cohortId es obligatorio." },
          { status: 400 }
        );
      }

      await requireCohortLeader(user.id, resolvedCohortId);
    }

    const targets: Array<{ cohortId: string; subtopicId: string }> = [];

    if (cohortId && subtopicId) {
      targets.push({ cohortId, subtopicId });
    } else {
      const frictionGroups = await prisma.frictionTelemetryEvent.findMany({
        where: {
          ...(cohortId ? { cohortId } : {}),
          subtopicId: { not: null },
        },
        select: { cohortId: true, subtopicId: true },
        distinct: ["cohortId", "subtopicId"],
        take: 40,
      });

      for (const item of frictionGroups) {
        if (item.subtopicId) {
          targets.push({ cohortId: item.cohortId, subtopicId: item.subtopicId });
        }
      }
    }

    let triggered = 0;
    let alreadyPublished = 0;
    let skipped = 0;
    const errors: Array<{ cohortId: string; subtopicId: string; error: string }> = [];

    for (const target of targets) {
      try {
        const res = await evaluateRemediationThresholdInternal({
          cohortId: target.cohortId,
          subtopicId: target.subtopicId,
          force,
        });
        if (res.triggered) triggered += 1;
        else if (res.alreadyPublished) alreadyPublished += 1;
        else skipped += 1;
      } catch (err) {
        errors.push({
          cohortId: target.cohortId,
          subtopicId: target.subtopicId,
          error: (err as Error).message,
        });
      }
    }

    return NextResponse.json({
      evaluated: targets.length,
      triggered,
      alreadyPublished,
      skipped,
      errors,
    });
  } catch (err: unknown) {
    if (err instanceof CohortLeadershipError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: (err as Error).message || "Error evaluando nivelación de cohorte." },
      { status: 500 }
    );
  }
}
