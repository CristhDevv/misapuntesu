import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getNoteById } from "@/server/queries";
import { AdaptiveNotebookView } from "@/components/notes/AdaptiveNotebookView";

export default async function NoteDetailPage({
  params,
}: {
  params: Promise<{ id: string; noteId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { noteId } = await params;
  const note = await getNoteById(noteId, user.id);

  if (!note) {
    notFound();
  }

  return (
    <div className="apple-card p-5 sm:p-8 rounded-3xl border border-black/5 bg-white shadow-xs w-full min-h-[calc(100dvh-3rem)]">
      <AdaptiveNotebookView note={note} isSplitView={false} />
    </div>
  );
}
