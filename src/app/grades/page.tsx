import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getGradesOverview } from "@/server/queries";
import { GradesCalculatorView } from "@/components/grades/GradesCalculatorView";

export default async function GradesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const subjects = await getGradesOverview(user.id);
  const subjectIds = subjects.map((s) => s.id);

  const metaRows =
    subjectIds.length > 0
      ? await prisma.subject.findMany({
          where: { id: { in: subjectIds } },
          select: {
            id: true,
            credits: true,
            semesterLabel: true,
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
      credits: meta?.credits ?? 3,
      semesterLabel: meta?.semesterLabel ?? "Semestre Actual",
      targetGrade: meta?.targetGrade ?? 4.3,
      isArchived: meta?.isArchived ?? false,
    };
  });

  return <GradesCalculatorView subjects={enrichedSubjects} />;
}
