import { getCurrentUser } from "@/lib/auth";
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

  const [cohortContext, learningGoals] = await Promise.all([
    getCohortContextForUser(user.id),
    getLearningGoalsForUser(user.id),
  ]);
  const managementData = cohortContext?.activeCohort
    ? await getCohortManagementData(cohortContext.activeCohort.cohortId, user.id)
    : null;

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
