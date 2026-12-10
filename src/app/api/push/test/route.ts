import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { buildPushNotificationForDoseItem } from "@/lib/daily-dose";
import { getOrBuildDailyDoseForUser } from "@/server/daily-dose-actions";
import { sendWebPushToSubscription } from "@/lib/web-push";

export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const subs = await prisma.pushSubscription.findMany({
      where: { userId: user.id, isActive: true },
    });

    if (subs.length === 0) {
      return NextResponse.json(
        { error: "Primero activa las notificaciones en este dispositivo." },
        { status: 400 }
      );
    }

    const dose = await getOrBuildDailyDoseForUser(user.id);
    const firstItem = dose?.items.find((i) => i.status === "PENDING") ?? dose?.items[0];

    const payload = firstItem
      ? buildPushNotificationForDoseItem(firstItem, 1, dose?.items.length || 3)
      : {
          title: "MisApuntesU · Prueba exitosa",
          body: "Tus notificaciones diarias de aprendizaje activo ya están funcionando en tu celular.",
          url: "/?dose=1",
          tag: "misapuntesu-test-push",
        };

    let sent = 0;
    let lastError: string | undefined;

    for (const sub of subs) {
      const res = await sendWebPushToSubscription(sub, payload);
      if (res.ok) {
        sent += 1;
        await prisma.pushSubscription.update({
          where: { id: sub.id },
          data: { lastSentAt: new Date() },
        });
      } else {
        lastError = res.error;
        if (res.expired) {
          await prisma.pushSubscription.update({
            where: { id: sub.id },
            data: { isActive: false },
          });
        }
      }
    }

    if (sent === 0) {
      return NextResponse.json(
        { error: lastError || "No se pudo entregar la notificación al dispositivo." },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true, sent, title: payload.title });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "Error enviando prueba push." },
      { status: 500 }
    );
  }
}
