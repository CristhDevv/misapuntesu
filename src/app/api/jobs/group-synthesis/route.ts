import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  CohortLeadershipError,
  requireCohortLeader,
} from "@/lib/cohort-security";
import { generateTaskGroupSynthesisInternal } from "@/server/antiplagiarism-actions";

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
      taskId?: string;
      cohortId?: string;
      forceRegenerate?: boolean;
    };

    const taskId = body.taskId?.trim() || null;
    let cohortId = body.cohortId?.trim() || null;
    const forceRegenerate = Boolean(body.forceRegenerate);

    if (!isCron) {
      const user = await getCurrentUser();
      if (!user) {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
      }

      if (taskId && !cohortId) {
        const task = await prisma.taskAssignment.findUnique({
          where: { id: taskId },
          select: { cohortId: true },
        });
        if (!task) {
          return NextResponse.json({ error: "Actividad no encontrada." }, { status: 404 });
        }
        cohortId = task.cohortId;
      }

      if (!cohortId) {
        return NextResponse.json(
          { error: "cohortId o taskId de cohorte es obligatorio." },
          { status: 400 }
        );
      }

      await requireCohortLeader(user.id, cohortId);
    }

    const targetTaskIds: string[] = [];
    if (taskId) {
      targetTaskIds.push(taskId);
    } else {
      const tasks = await prisma.taskAssignment.findMany({
        where: {
          cohortId: cohortId ?? { not: null },
          drafts: { some: {} },
        },
        select: { id: true },
        orderBy: { updatedAt: "desc" },
        take: 25,
      });
      targetTaskIds.push(...tasks.map((t) => t.id));
    }

    let generated = 0;
    let cached = 0;
    let skipped = 0;
    const errors: Array<{ taskId: string; error: string }> = [];

    for (const id of targetTaskIds) {
      try {
        const res = await generateTaskGroupSynthesisInternal({
          taskId: id,
          forceRegenerate,
        });
        if (res.generated) generated += 1;
        else if (res.cached) cached += 1;
        else skipped += 1;
      } catch (err) {
        errors.push({ taskId: id, error: (err as Error).message });
      }
    }

    return NextResponse.json({
      processed: targetTaskIds.length,
      generated,
      cached,
      skipped,
      errors,
    });
  } catch (err: unknown) {
    if (err instanceof CohortLeadershipError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: (err as Error).message || "Error ejecutando síntesis del grupo." },
      { status: 500 }
    );
  }
}
