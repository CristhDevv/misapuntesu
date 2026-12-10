import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getTodayOverview } from "@/server/queries";
import {
  getCohortContextForUser,
  getCohortManagementData,
} from "@/server/cohort-queries";
import {
  getLearningGoalsForUser,
  getLinkedTopicsForTasks,
} from "@/server/study-plan-queries";
import { TodayView } from "@/components/home/TodayView";
import { LandingPage } from "@/components/landing/LandingPage";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) {
    return <LandingPage />;
  }

  const [cohortContext, learningGoals, campusAlertsRaw, data] = await Promise.all([
    getCohortContextForUser(user.id),
    getLearningGoalsForUser(user.id),
    prisma.campusAlert.findMany({
      where: { userId: user.id, isRead: false },
      include: { subject: { select: { name: true, emoji: true } } },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
    getTodayOverview(user.id),
  ]);
  const managementData = cohortContext?.activeCohort
    ? await getCohortManagementData(cohortContext.activeCohort.cohortId, user.id)
    : null;

  const taskTopicsMap = await getLinkedTopicsForTasks(
    data.upcomingTasks.map((t) => t.id),
    user.id
  );
  const campusAlerts = campusAlertsRaw.map((alert) => ({
    id: alert.id,
    title: alert.title,
    summary: alert.summary,
    category: alert.category,
    campusUrl: alert.campusUrl,
    subjectName: alert.subject?.name ?? null,
    subjectEmoji: alert.subject?.emoji ?? null,
    createdAtIso: alert.createdAt.toISOString(),
  }));

  return (
    <TodayView
      data={data}
      cohortManagementData={managementData}
      learningGoals={learningGoals}
      taskTopicsMap={taskTopicsMap}
      campusAlerts={campusAlerts}
    />
  );
}
