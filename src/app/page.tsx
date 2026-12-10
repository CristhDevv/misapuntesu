import { getCurrentUser } from "@/lib/auth";
import { getTasksAdaptiveDetailsMap, getTodayOverview } from "@/server/queries";
import {
  getCohortContextForUser,
  getCohortManagementData,
  getGuidedTodayOverview,
} from "@/server/cohort-queries";
import {
  getLearningGoalsForUser,
  getLinkedTopicsForTasks,
} from "@/server/study-plan-queries";
import { getOrBuildDailyDoseForUser } from "@/server/daily-dose-actions";
import { TodayView } from "@/components/home/TodayView";
import { GuidedTodayView } from "@/components/cohort/GuidedTodayView";
import { LandingPage } from "@/components/landing/LandingPage";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) {
    return <LandingPage />;
  }

  const [cohortContext, learningGoals, dailyDose] = await Promise.all([
    getCohortContextForUser(user.id),
    getLearningGoalsForUser(user.id),
    getOrBuildDailyDoseForUser(user.id).catch(() => null),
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
      const [taskTopicsMap, taskAdaptiveMap] = await Promise.all([
        getLinkedTopicsForTasks(guidedTaskIds, user.id),
        getTasksAdaptiveDetailsMap(guidedTaskIds, user.id),
      ]);
      const attachAdaptive = <T extends { id: string }>(task: T) => {
        const extra = taskAdaptiveMap[task.id];
        return extra ? { ...task, ...extra } : task;
      };
      const enrichedGuidedData = {
        ...guidedData,
        nextMission: guidedData.nextMission ? attachAdaptive(guidedData.nextMission) : null,
        todayTasks: guidedData.todayTasks.map(attachAdaptive),
        weekTasks: guidedData.weekTasks.map(attachAdaptive),
        completedTasks: guidedData.completedTasks.map(attachAdaptive),
        rescuePlan: guidedData.rescuePlan.map((item) => ({
          ...item,
          task: attachAdaptive(item.task),
        })),
      };
      return (
        <GuidedTodayView
          data={enrichedGuidedData}
          managementData={managementData}
          learningGoals={learningGoals}
          taskTopicsMap={taskTopicsMap}
          dailyDose={dailyDose}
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
      dailyDose={dailyDose}
    />
  );
}
