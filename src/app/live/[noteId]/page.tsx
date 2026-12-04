import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getNoteById } from "@/server/queries";
import { LiveClassView } from "@/components/live/LiveClassView";

export default async function LiveClassNotePage({
  params,
}: {
  params: Promise<{ noteId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { noteId } = await params;
  const note = await getNoteById(noteId, user.id);

  if (!note) {
    notFound();
  }

  return (
    <LiveClassView
      note={{
        id: note.id,
        subjectId: note.subjectId,
        title: note.title,
        freeContent: note.freeContent,
        attachmentsJson: note.attachmentsJson,
        subject: {
          id: note.subject.id,
          name: note.subject.name,
          emoji: note.subject.emoji,
          color: note.subject.color,
        },
      }}
    />
  );
}
