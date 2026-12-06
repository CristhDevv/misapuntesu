import { getCurrentUser } from "@/lib/auth";
import { getTodayOverview } from "@/server/queries";
import {
  getCohortContextForUser,
  getCohortManagementData,
  getGuidedTodayOverview,
} from "@/server/cohort-queries";
import { TodayView } from "@/components/home/TodayView";
import { GuidedTodayView } from "@/components/cohort/GuidedTodayView";
import { LandingPage } from "@/components/landing/LandingPage";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) {
    return <LandingPage />;
  }

  const cohortContext = await getCohortContextForUser(user.id);
  const managementData = cohortContext?.activeCohort
    ? await getCohortManagementData(cohortContext.activeCohort.cohortId, user.id)
    : null;

  if (cohortContext?.uiMode === "SIMPLE") {
    const guidedData = await getGuidedTodayOverview(user.id);
    if (guidedData) {
      return <GuidedTodayView data={guidedData} managementData={managementData} />;
    }
  }

  const data = await getTodayOverview(user.id);
  return <TodayView data={data} cohortManagementData={managementData} />;
}
