import { prisma } from "@/lib/prisma";
import {
  buildPushNotificationForDoseItem,
  getBogotaDateIso,
} from "@/lib/daily-dose";
import { getOrBuildDailyDoseForUser } from "@/server/daily-dose-actions";
import { sendWebPushToSubscription } from "@/lib/web-push";

export interface DailyDosePushDispatchResult {
  sent: number;
  title: string | null;
  reason?: "disabled" | "no_subscriptions" | "no_pending_item";
}

/**
 * Envía por Web Push la siguiente píldora pendiente de la dosis diaria del usuario.
 */
export async function dispatchNextDailyDosePushForUser(
  userId: string,
  dateIso: string = getBogotaDateIso()
): Promise<DailyDosePushDispatchResult> {
  const dose = await getOrBuildDailyDoseForUser(userId, dateIso);
  if (!dose || !dose.enabled) {
    return { sent: 0, title: null, reason: "disabled" };
  }

  const subs = await prisma.pushSubscription.findMany({
    where: { userId, isActive: true },
  });
  if (subs.length === 0) {
    return { sent: 0, title: null, reason: "no_subscriptions" };
  }

  const nextToSend = await prisma.dailyConceptDoseItem.findFirst({
    where: {
      userId,
      dateIso,
      status: "PENDING",
      pushSentAt: null,
    },
    orderBy: [{ slotIndex: "asc" }, { createdAt: "asc" }],
  });
  if (!nextToSend) {
    return { sent: 0, title: null, reason: "no_pending_item" };
  }

  const payload = buildPushNotificationForDoseItem(
    nextToSend,
    nextToSend.slotIndex + 1,
    dose.items.length || 3
  );

  let sentCount = 0;
  for (const sub of subs) {
    const res = await sendWebPushToSubscription(sub, payload);
    if (res.ok) {
      sentCount += 1;
      await prisma.pushSubscription.update({
        where: { id: sub.id },
        data: { lastSentAt: new Date() },
      });
    } else if (res.expired) {
      await prisma.pushSubscription.update({
        where: { id: sub.id },
        data: { isActive: false },
      });
    }
  }

  if (sentCount > 0) {
    await prisma.dailyConceptDoseItem.update({
      where: { id: nextToSend.id },
      data: { pushSentAt: new Date() },
    });
  }

  return {
    sent: sentCount,
    title: payload.title,
  };
}
