import { prisma } from "../src/lib/prisma";
import { DEFAULT_COHORT_TIMEZONE, resolveEffectiveDueAtUtc } from "../src/lib/cohort-security";

async function main() {
  const tasksToBackfill = await prisma.taskAssignment.findMany({
    where: { dueAtUtc: null },
    select: {
      id: true,
      dueDate: true,
      dueTime: true,
      cohort: {
        select: { timezone: true },
      },
    },
  });

  let updatedTasks = 0;
  for (const task of tasksToBackfill) {
    const dueAtUtc = resolveEffectiveDueAtUtc({
      dueDate: task.dueDate,
      dueTime: task.dueTime,
      timezone: task.cohort?.timezone ?? DEFAULT_COHORT_TIMEZONE,
    });
    await prisma.taskAssignment.updateMany({
      where: { id: task.id, dueAtUtc: null },
      data: { dueAtUtc },
    });
    updatedTasks += 1;
  }

  const sessionsToBackfill = await prisma.classSession.findMany({
    where: {
      cohortId: null,
      subject: { cohortId: { not: null } },
    },
    select: {
      id: true,
      subject: {
        select: { cohortId: true },
      },
    },
  });

  let updatedSessions = 0;
  for (const session of sessionsToBackfill) {
    const cohortId = session.subject.cohortId;
    if (!cohortId) continue;
    await prisma.classSession.updateMany({
      where: { id: session.id, cohortId: null },
      data: { cohortId },
    });
    updatedSessions += 1;
  }

  console.log(
    JSON.stringify({
      backfilledTasksDueAtUtc: updatedTasks,
      backfilledSessionsCohortId: updatedSessions,
    })
  );
}

main()
  .catch((err) => {
    console.error("Wave 0 backfill failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
