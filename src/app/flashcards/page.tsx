import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getFlashcardsStudioData } from "@/server/queries";
import { FlashcardsStudioView } from "@/components/flashcards/FlashcardsStudioView";

export const dynamic = "force-dynamic";

export default async function FlashcardsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const data = await getFlashcardsStudioData(user.id);
  return <FlashcardsStudioView initialData={data} />;
}
