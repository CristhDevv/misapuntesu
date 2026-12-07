import { getCurrentUser } from "@/lib/auth";
import { getTodayOverview } from "@/server/queries";
import {
  getCohortContextForUser,
  getCohortManagementData,
  getGuidedTodayOverview,
} from "@/server/cohort-queries";
import {
  getLearningGoalsForUser,
  getLinkedTopicsForTasks,
} from "@/server/study-plan-queries";
import { TodayView } from "@/components/home/TodayView";
import { GuidedTodayView } from "@/components/cohort/GuidedTodayView";
import { LandingPage } from "@/components/landing/LandingPage";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) {
    return <LandingPage />;
  }

  const [cohortContext, learningGoals] = await Promise.all([
    getCohortContextForUser(user.id),
    getLearningGoalsForUser(user.id),
  ]);
  const managementData = cohortContext?.activeCohort
    ? await getCohortManagementData(cohortContext.activeCohort.cohortId, user.id)
    : null;

  if (cohortContext?.uiMode === "SIMPLE") {
    const guidedData = await getGuidedTodayOverview(user.id);
    if (guidedData) {
      const guidedTaskIds = Array.from(
        new Set([
          ...(guidedData.nextMission ? [guidedData.nextMission.id] : []),
          ...guidedData.todayTasks.map((t) => t.id),
          ...guidedData.weekTasks.map((t) => t.id),
          ...guidedData.rescuePlan.map((r) => r.task.id),
          ...guidedData.completedTasks.map((t) => t.id),
        ])
      );
      const taskTopicsMap = await getLinkedTopicsForTasks(guidedTaskIds, user.id);
      return (
        <GuidedTodayView
          data={guidedData}
          managementData={managementData}
          learningGoals={learningGoals}
          taskTopicsMap={taskTopicsMap}
        />
      );
    }
  }

  const data = await getTodayOverview(user.id);
  const taskTopicsMap = await getLinkedTopicsForTasks(
    data.upcomingTasks.map((t) => t.id),
    user.id
  );
  return (
    <TodayView
      data={data}
      cohortManagementData={managementData}
      learningGoals={learningGoals}
      taskTopicsMap={taskTopicsMap}
    />
  );
}
