import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getClassSessionsList, getSubjectsList } from "@/server/queries";
import { SessionsListView } from "@/components/sessions/SessionsListView";

export const dynamic = "force-dynamic";

export default async function SessionsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [sessions, subjects] = await Promise.all([
    getClassSessionsList(undefined, user.id),
    getSubjectsList(user.id),
  ]);

  return <SessionsListView sessions={sessions} subjects={subjects} />;
}
