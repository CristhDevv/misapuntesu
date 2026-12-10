import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSubjectsList } from "@/server/queries";
import { SubjectsListView } from "@/components/subjects/SubjectsListView";

export default async function SubjectsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const subjects = await getSubjectsList(user.id);
  const subjectIds = subjects.map((s) => s.id);

  const metaRows =
    subjectIds.length > 0
      ? await prisma.subject.findMany({
          where: { id: { in: subjectIds } },
          select: {
            id: true,
            semesterLabel: true,
            credits: true,
            targetGrade: true,
            isArchived: true,
          },
        })
      : [];

  const metaMap = new Map(metaRows.map((m) => [m.id, m]));

  const enrichedSubjects = subjects.map((sub) => {
    const meta = metaMap.get(sub.id);
    return {
      ...sub,
      semesterLabel: meta?.semesterLabel ?? "Semestre Actual",
      credits: meta?.credits ?? 3,
      targetGrade: meta?.targetGrade ?? 4.3,
      isArchived: meta?.isArchived ?? false,
    };
  });

  return <SubjectsListView subjects={enrichedSubjects} />;
}
