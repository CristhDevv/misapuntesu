import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getSubjectDetail } from "@/server/queries";
import {
  getLearningGoalsForUser,
  getLinkedTopicsForTasks,
  getStudyTopicsForSubject,
} from "@/server/study-plan-queries";
import { SubjectDetailView } from "@/components/subjects/SubjectDetailView";

export default async function SubjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ noteId?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { id } = await params;
  const { noteId } = await searchParams;

  const subject = await getSubjectDetail(id, user.id);
  if (!subject) {
    notFound();
  }

  const [studyRoadmap, subjectGoals, taskTopicsMap] = await Promise.all([
    getStudyTopicsForSubject(id, user.id),
    getLearningGoalsForUser(user.id, id),
    getLinkedTopicsForTasks(
      subject.tasks.map((t) => t.id),
      user.id
    ),
  ]);

  return (
    <SubjectDetailView
      subject={subject}
      initialNoteId={noteId}
      studyRoadmap={studyRoadmap}
      subjectGoals={subjectGoals}
      taskTopicsMap={taskTopicsMap}
    />
  );
}
