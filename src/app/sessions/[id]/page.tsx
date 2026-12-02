import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getClassSessionById } from "@/server/queries";
import { SessionDetailView } from "@/components/sessions/SessionDetailView";

export const dynamic = "force-dynamic";

export default async function SessionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { id } = await params;
  const session = await getClassSessionById(id, user.id);

  if (!session) {
    notFound();
  }

  return <SessionDetailView session={session} />;
}
