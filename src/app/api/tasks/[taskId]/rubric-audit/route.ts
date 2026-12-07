import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  auditDraftAgainstRubricAction,
  getMySocraticReviewsAction,
} from "@/server/rubric-audit-actions";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ taskId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { taskId } = await context.params;
    const res = await getMySocraticReviewsAction(taskId);

    if (!res.success) {
      return NextResponse.json(
        { error: res.error },
        { status: res.status ?? 400 }
      );
    }

    return NextResponse.json(res.data, { status: 200 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "Error cargando revisiones socráticas." },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ taskId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { taskId } = await context.params;
    const body = (await req.json().catch(() => ({}))) as {
      draftText?: string;
      approachSummary?: string;
    };

    const res = await auditDraftAgainstRubricAction({
      taskId,
      draftText: body.draftText,
      approachSummary: body.approachSummary,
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
      { error: (err as Error).message || "No se pudo ejecutar la auditoría socrática." },
      { status: 500 }
    );
  }
}
