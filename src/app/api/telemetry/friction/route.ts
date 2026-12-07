import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { recordFrictionSignalAction } from "@/server/telemetry-actions";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      cohortId?: string | null;
      subjectId?: string;
      sessionId?: string | null;
      subtopicId?: string | null;
      taskId?: string | null;
      rubricCriterionId?: string | null;
      signalType?: string;
      targetKey?: string | null;
      clientEventId?: string | null;
    };

    const res = await recordFrictionSignalAction({
      cohortId: body.cohortId ?? null,
      subjectId: String(body.subjectId || ""),
      sessionId: body.sessionId ?? null,
      subtopicId: body.subtopicId ?? null,
      taskId: body.taskId ?? null,
      rubricCriterionId: body.rubricCriterionId ?? null,
      signalType: String(body.signalType || ""),
      targetKey: body.targetKey ?? null,
      clientEventId: body.clientEventId ?? null,
    });

    if (!res.success) {
      return NextResponse.json(
        { error: res.error },
        { status: res.status ?? 400 }
      );
    }

    return NextResponse.json(res.data, { status: 200 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "No se pudo registrar la señal." },
      { status: 500 }
    );
  }
}
