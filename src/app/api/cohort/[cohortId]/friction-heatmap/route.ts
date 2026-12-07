import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getCohortFrictionHeatmapAction } from "@/server/telemetry-actions";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ cohortId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { cohortId } = await context.params;
    const subjectId = req.nextUrl.searchParams.get("subjectId");

    const res = await getCohortFrictionHeatmapAction({
      cohortId,
      subjectId,
    });

    if (!res.success) {
      return NextResponse.json(
        { error: res.error },
        { status: res.status ?? 403 }
      );
    }

    return NextResponse.json(res.data, { status: 200 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "Error cargando mapa de calor." },
      { status: 500 }
    );
  }
}
