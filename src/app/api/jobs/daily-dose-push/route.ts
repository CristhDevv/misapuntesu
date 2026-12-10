import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getBogotaDateIso } from "@/lib/daily-dose";
import { dispatchNextDailyDosePushForUser } from "@/lib/daily-dose-dispatcher";

async function handleDispatch(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const cronSecret = process.env.CRON_SECRET?.trim();
    const isCronAuth = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

    let targetUserIds: string[] = [];
    if (!isCronAuth) {
      const user = await getCurrentUser();
      if (!user) {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
      }
      targetUserIds = [user.id];
    } else {
      const activeUsers = await prisma.pushSubscription.findMany({
        where: { isActive: true },
        select: { userId: true },
        distinct: ["userId"],
      });
      targetUserIds = activeUsers.map((u) => u.userId);
    }

    const dateIso = getBogotaDateIso();
    let notificationsSent = 0;

    for (const userId of targetUserIds) {
      const result = await dispatchNextDailyDosePushForUser(userId, dateIso);
      notificationsSent += result.sent;
    }

    return NextResponse.json({
      ok: true,
      dateIso,
      usersChecked: targetUserIds.length,
      notificationsSent,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "Error ejecutando envío de dosis diaria." },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleDispatch(req);
}

export async function POST(req: NextRequest) {
  return handleDispatch(req);
}
