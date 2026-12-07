import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getTaskReferenceGalleryAction } from "@/server/antiplagiarism-actions";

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
    const res = await getTaskReferenceGalleryAction(taskId);

    if (!res.success) {
      return NextResponse.json(
        { error: res.error },
        { status: res.status ?? 400 }
      );
    }

    if (res.data.locked) {
      return NextResponse.json(
        {
          error:
            "La galería de referencias se desbloqueará automáticamente después de la fecha límite de entrega.",
          locked: true,
          unlocksAtIso: res.data.unlocksAtIso,
        },
        { status: 403 }
      );
    }

    return NextResponse.json(res.data, { status: 200 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "Error consultando galería de referencias." },
      { status: 500 }
    );
  }
}
