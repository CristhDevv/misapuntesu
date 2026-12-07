"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  buildMergedTagsJson,
  combineNoteFieldsForLinks,
  parseTagsJson,
} from "@/lib/note-links";
import { isHtmlContent, normalizeInlineLatexSymbols, sanitizeRichHtml } from "@/lib/rich-text";
import { parseCalendarDate } from "@/lib/utils";
import { generateMcpApiKey } from "@/lib/mcp-auth";
import {
  subjectSchema,
  updateSubjectSchema,
  scheduleBlockSchema,
  notePageSchema,
  updateNotePageSchema,
  taskAssignmentSchema,
  updateTaskAssignmentSchema,
  gradeItemSchema,
  updateGradeItemSchema,
  aiSettingsSchema,
  libraryBookCreateSchema,
  libraryBookUpdateSchema,
  readingProgressSchema,
  bookHighlightCreateSchema,
  bookBookmarkCreateSchema,
  BOOK_HIGHLIGHT_COLORS,
  loginSchema,
  registerSchema,
  flashcardDeckSchema,
  flashcardDeckUpdateSchema,
  flashcardItemSchema,
  flashcardItemUpdateSchema,
  flashcardReviewRatingSchema,
  flashcardPastelColorSchema,
} from "@/lib/validations";
import {
  computeNextReview,
  getLocalIsoDate,
  sanitizeBackgroundImageUrl,
  serializeFlashcardTags,
} from "@/lib/flashcards";
import {
  getCurrentUser,
  hashPassword,
  verifyPassword,
  createUserSession,
  destroyCurrentSession,
  claimOrphanAcademicDataForFirstUser,
  AuthenticatedUser,
} from "@/lib/auth";
import { searchSpotlight } from "./queries";
import { resolveSubjectAccess } from "./study-plan-queries";
import { deleteStorageObjects, SESSION_CLIPS_BUCKET } from "@/lib/supabase-storage";
import {
  generateDailyBriefingAI,
  structureCornellAI,
  evaluateFeynmanAI,
  chatWithCopilotAI,
  checkAndGenerateSmartAlerts,
  organizeLiveClassAI,
  generateStudyFlashcardsAI,
} from "@/lib/gemini";

type ActionResponse<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: string };

function safeRevalidate(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Safe for unit test environments
  }
}

// ============================================================================
// 0. AUTENTICACIÓN Y SESIÓN DE ESTUDIANTES
// ============================================================================

export async function getCurrentUserAction(): Promise<AuthenticatedUser | null> {
  return getCurrentUser();
}

export async function registerUserAction(
  rawData: unknown
): Promise<ActionResponse<AuthenticatedUser>> {
  try {
    const validated = registerSchema.parse(rawData);

    const existing = await prisma.user.findUnique({
      where: { email: validated.email },
      select: { id: true },
    });

    if (existing) {
      return {
        success: false,
        error: "Ya existe una cuenta registrada con ese correo electrónico.",
      };
    }

    const passwordHash = hashPassword(validated.password);
    const createdUser = await prisma.user.create({
      data: {
        name: validated.name,
        email: validated.email,
        passwordHash,
        career: validated.career || null,
        semester: validated.semester || null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        career: true,
        semester: true,
      },
    });

    // Preservar libros y materias existentes vinculándolos a la primera cuenta creada
    await claimOrphanAcademicDataForFirstUser(createdUser.id);
    await createUserSession(createdUser.id);

    safeRevalidate("/");
    safeRevalidate("/subjects");
    safeRevalidate("/books");
    safeRevalidate("/schedule");
    safeRevalidate("/grades");
    return { success: true, data: createdUser };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function loginUserAction(
  rawData: unknown
): Promise<ActionResponse<AuthenticatedUser>> {
  try {
    const validated = loginSchema.parse(rawData);

    const user = await prisma.user.findUnique({
      where: { email: validated.email },
    });

    if (!user || !verifyPassword(validated.password, user.passwordHash)) {
      return {
        success: false,
        error: "Correo electrónico o contraseña incorrectos.",
      };
    }

    await createUserSession(user.id);

    safeRevalidate("/");
    safeRevalidate("/subjects");
    safeRevalidate("/books");
    safeRevalidate("/schedule");
    safeRevalidate("/grades");

    return {
      success: true,
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        career: user.career,
        semester: user.semester,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function logoutUserAction(): Promise<ActionResponse<boolean>> {
  try {
    await destroyCurrentSession();
    safeRevalidate("/");
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 1. MATERIAS (SUBJECTS)
// ============================================================================

export async function getSidebarSubjectsAction(): Promise<
  Array<{ id: string; name: string; emoji: string; color: string }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return [];
    return await prisma.subject.findMany({
      where: { userId: user.id },
      select: { id: true, name: true, emoji: true, color: true },
      orderBy: { name: "asc" },
    });
  } catch {
    return [];
  }
}

export async function createSubjectAction(
  rawData: unknown
): Promise<ActionResponse<{ id: string }>> {
  try {
    const validated = subjectSchema.parse(rawData);
    const user = await getCurrentUser();
    const subject = await prisma.subject.create({
      data: {
        userId: user?.id ?? null,
        name: validated.name,
        emoji: validated.emoji || "📚",
        color: validated.color || "#007AFF",
        teacherName: validated.teacherName || null,
        defaultRoom: validated.defaultRoom || null,
        passingGrade: validated.passingGrade ?? 3.0,
      },
    });

    safeRevalidate("/");
    safeRevalidate("/subjects");
    safeRevalidate("/schedule");
    safeRevalidate("/grades");
    return { success: true, data: { id: subject.id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateSubjectAction(
  id: string,
  rawData: unknown
): Promise<ActionResponse<{ id: string }>> {
  try {
    const validated = updateSubjectSchema.parse(rawData);
    const subject = await prisma.subject.update({
      where: { id },
      data: validated,
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${id}`);
    safeRevalidate("/subjects");
    safeRevalidate("/grades");
    return { success: true, data: { id: subject.id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteSubjectAction(
  id: string
): Promise<ActionResponse<boolean>> {
  try {
    await prisma.subject.delete({ where: { id } });
    safeRevalidate("/");
    safeRevalidate("/subjects");
    safeRevalidate("/schedule");
    safeRevalidate("/grades");
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 2. HORARIO HÍBRIDO (CLASES U + HÁBITOS + ESTUDIO EXTERNO)
// ============================================================================

export async function createScheduleBlockAction(
  rawData: unknown
): Promise<ActionResponse<{ ids: string[] }>> {
  try {
    const validated = scheduleBlockSchema.parse(rawData);

    // Si viene una lista de días (ej. hábito de Lunes a Viernes), creamos un bloque por día
    const days =
      Array.isArray(validated.daysOfWeek) && validated.daysOfWeek.length > 0
        ? validated.daysOfWeek
        : [validated.dayOfWeek || 1];

    const createdIds: string[] = [];
    const user = await getCurrentUser();

    for (const d of days) {
      const block = await prisma.scheduleBlock.create({
        data: {
          userId: user?.id ?? null,
          subjectId: validated.subjectId || null,
          blockType: validated.blockType || "UNIVERSITY_CLASS",
          customTitle: validated.customTitle || null,
          emoji: validated.emoji || null,
          color: validated.color || null,
          externalUrl: validated.externalUrl || null,
          resourceType: validated.resourceType || null,
          dayOfWeek: d,
          startTime: validated.startTime,
          endTime: validated.endTime,
          room: validated.room || null,
        },
      });
      createdIds.push(block.id);
    }

    safeRevalidate("/");
    safeRevalidate("/schedule");
    if (validated.subjectId) {
      safeRevalidate(`/subjects/${validated.subjectId}`);
    }
    return { success: true, data: { ids: createdIds } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteScheduleBlockAction(
  id: string
): Promise<ActionResponse<boolean>> {
  try {
    await prisma.scheduleBlock.delete({ where: { id } });
    safeRevalidate("/");
    safeRevalidate("/schedule");
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// Alternar cumplimiento de hábito hoy
export async function toggleHabitCompletionAction(
  blockId: string
): Promise<ActionResponse<{ completedToday: boolean; currentStreak: number }>> {
  try {
    const todayStr = new Date().toISOString().slice(0, 10);

    const block = await prisma.scheduleBlock.findUnique({
      where: { id: blockId },
      include: {
        habitLogs: {
          where: { dateString: todayStr },
          take: 1,
        },
      },
    });

    if (!block) throw new Error("Bloque no encontrado");

    const alreadyDone = block.habitLogs.length > 0;

    let newStreak = block.currentStreak;
    let completedToday = false;

    if (alreadyDone) {
      // Desmarcar
      await prisma.habitLog.deleteMany({
        where: { scheduleBlockId: blockId, dateString: todayStr },
      });
      newStreak = Math.max(0, block.currentStreak - 1);
      await prisma.scheduleBlock.update({
        where: { id: blockId },
        data: {
          currentStreak: newStreak,
          lastCompletedDate: null,
        },
      });
      completedToday = false;
    } else {
      // Marcar cumplido hoy
      await prisma.habitLog.create({
        data: {
          scheduleBlockId: blockId,
          dateString: todayStr,
          completed: true,
        },
      });
      newStreak = block.currentStreak + 1;
      await prisma.scheduleBlock.update({
        where: { id: blockId },
        data: {
          currentStreak: newStreak,
          lastCompletedDate: todayStr,
        },
      });
      completedToday = true;
    }

    safeRevalidate("/");
    safeRevalidate("/schedule");
    return { success: true, data: { completedToday, currentStreak: newStreak } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 3. APUNTES ADAPTATIVOS (NOTE PAGES)
// ============================================================================

export async function createNotePageAction(
  rawData: unknown
): Promise<ActionResponse<{ id: string; subjectId: string }>> {
  try {
    const validated = notePageSchema.parse(rawData);
    const note = await prisma.notePage.create({
      data: validated,
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${validated.subjectId}`);
    safeRevalidate("/subjects");
    return { success: true, data: { id: note.id, subjectId: note.subjectId } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateNotePageAction(
  id: string,
  rawData: unknown
): Promise<ActionResponse<{ id: string }>> {
  try {
    const validated = updateNotePageSchema.parse(rawData);
    const existing = await prisma.notePage.findUnique({
      where: { id },
      select: {
        freeContent: true,
        cornellCues: true,
        cornellSummary: true,
        feynmanSimple: true,
        feynmanGaps: true,
        feynmanExample: true,
        tagsJson: true,
      },
    });

    const sanitizedData = {
      ...validated,
      ...(validated.freeContent !== undefined
        ? {
            freeContent: isHtmlContent(validated.freeContent)
              ? sanitizeRichHtml(validated.freeContent)
              : normalizeInlineLatexSymbols(validated.freeContent),
          }
        : {}),
    };

    const combinedText = combineNoteFieldsForLinks({
      freeContent: sanitizedData.freeContent ?? existing?.freeContent,
      cornellCues: sanitizedData.cornellCues ?? existing?.cornellCues,
      cornellSummary: sanitizedData.cornellSummary ?? existing?.cornellSummary,
      feynmanSimple: sanitizedData.feynmanSimple ?? existing?.feynmanSimple,
      feynmanGaps: sanitizedData.feynmanGaps ?? existing?.feynmanGaps,
      feynmanExample: sanitizedData.feynmanExample ?? existing?.feynmanExample,
    });

    const baseTags =
      sanitizedData.tagsJson !== undefined
        ? parseTagsJson(sanitizedData.tagsJson)
        : parseTagsJson(existing?.tagsJson);
    const mergedTagsJson = buildMergedTagsJson(baseTags, combinedText);

    const note = await prisma.notePage.update({
      where: { id },
      data: {
        ...sanitizedData,
        tagsJson: mergedTagsJson,
      },
    });

    // safeRevalidate para listas pero no para la vista activa del apunte para evitar recrear el árbol de React durante la escritura
    safeRevalidate(`/subjects/${note.subjectId}`);
    safeRevalidate("/");
    return { success: true, data: { id: note.id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateNoteMasteryAction(
  id: string,
  masteryLevel: "RED_HARD" | "YELLOW_MEDIUM" | "GREEN_READY"
): Promise<ActionResponse<boolean>> {
  try {
    const note = await prisma.notePage.update({
      where: { id },
      data: { masteryLevel },
    });

    safeRevalidate(`/subjects/${note.subjectId}/notes/${note.id}`);
    safeRevalidate(`/subjects/${note.subjectId}`);
    safeRevalidate("/");
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteNotePageAction(
  id: string
): Promise<ActionResponse<boolean>> {
  try {
    const user = await getCurrentUser();
    const existing = await prisma.notePage.findUnique({
      where: { id },
      include: { subject: { select: { id: true, userId: true } } },
    });

    if (!existing || (user && existing.subject.userId && existing.subject.userId !== user.id)) {
      return { success: false, error: "Apunte no encontrado." };
    }

    await prisma.notePage.delete({ where: { id } });
    safeRevalidate(`/subjects/${existing.subjectId}`);
    safeRevalidate("/sessions");
    safeRevalidate("/");
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 4. ENTREGAS, TALLERES Y PARCIALES (TASKS)
// ============================================================================

export async function createTaskAction(
  rawData: unknown
): Promise<ActionResponse<{ id: string }>> {
  try {
    const validated = taskAssignmentSchema.parse(rawData);
    let validGuideNoteId: string | null = null;
    if (validated.guideNoteId) {
      const note = await prisma.notePage.findUnique({
        where: { id: validated.guideNoteId },
        select: { id: true, subjectId: true },
      });
      if (note && note.subjectId === validated.subjectId) {
        validGuideNoteId = note.id;
      }
    }

    const task = await prisma.taskAssignment.create({
      data: {
        ...validated,
        guideNoteId: validGuideNoteId,
      },
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${validated.subjectId}`);
    return { success: true, data: { id: task.id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateTaskAction(
  id: string,
  rawData: unknown
): Promise<ActionResponse<{ id: string }>> {
  try {
    const user = await getCurrentUser();
    const existing = await prisma.taskAssignment.findUnique({
      where: { id },
      include: { subject: { select: { id: true, userId: true } } },
    });

    if (!existing || (user && existing.subject.userId && existing.subject.userId !== user.id)) {
      return { success: false, error: "Entrega no encontrada." };
    }

    const validated = updateTaskAssignmentSchema.parse(rawData);
    let validGuideNoteId: string | null | undefined = validated.guideNoteId;
    if (validated.guideNoteId) {
      const note = await prisma.notePage.findUnique({
        where: { id: validated.guideNoteId },
        select: { id: true, subjectId: true },
      });
      validGuideNoteId = note && note.subjectId === existing.subjectId ? note.id : null;
    }

    const updated = await prisma.taskAssignment.update({
      where: { id },
      data: {
        ...validated,
        ...(validated.guideNoteId !== undefined ? { guideNoteId: validGuideNoteId ?? null } : {}),
      },
    });

    if (user && validated.isCompleted !== undefined) {
      await prisma.studentTaskProgress.upsert({
        where: { userId_taskId: { userId: user.id, taskId: updated.id } },
        create: {
          userId: user.id,
          taskId: updated.id,
          completedStepsJson: "[]",
          isCompleted: validated.isCompleted,
        },
        update: {
          isCompleted: validated.isCompleted,
        },
      });
    }

    safeRevalidate("/");
    safeRevalidate("/subjects");
    safeRevalidate(`/subjects/${existing.subjectId}`);
    return { success: true, data: { id: updated.id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function toggleTaskAction(
  id: string,
  isCompleted: boolean
): Promise<ActionResponse<boolean>> {
  try {
    const user = await getCurrentUser();
    const existing = await prisma.taskAssignment.findUnique({
      where: { id },
      include: { subject: { select: { id: true, userId: true, cohortId: true } } },
    });

    if (!existing) {
      return { success: false, error: "Entrega no encontrada." };
    }

    if (user) {
      const isOwner = existing.subject.userId === user.id || existing.subject.userId === null;
      let isCohortMember = false;
      const cohortId = existing.cohortId ?? existing.subject.cohortId;
      if (!isOwner && cohortId) {
        const membership = await prisma.cohortMember.findUnique({
          where: { cohortId_userId: { cohortId, userId: user.id } },
          select: { id: true },
        });
        isCohortMember = Boolean(membership);
      }
      if (!isOwner && !isCohortMember) {
        return { success: false, error: "No tienes acceso a esta entrega." };
      }

      await prisma.studentTaskProgress.upsert({
        where: { userId_taskId: { userId: user.id, taskId: existing.id } },
        create: {
          userId: user.id,
          taskId: existing.id,
          completedStepsJson: "[]",
          isCompleted,
        },
        update: {
          isCompleted,
        },
      });
    }

    if (!existing.cohortId) {
      await prisma.taskAssignment.update({
        where: { id: existing.id },
        data: { isCompleted },
      });
    }

    safeRevalidate("/");
    safeRevalidate("/subjects");
    safeRevalidate(`/subjects/${existing.subjectId}`);
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteTaskAction(
  id: string
): Promise<ActionResponse<boolean>> {
  try {
    const task = await prisma.taskAssignment.delete({ where: { id } });
    safeRevalidate("/");
    safeRevalidate(`/subjects/${task.subjectId}`);
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 5. CORTES Y CALIFICACIONES (GRADES)
// ============================================================================

export async function createGradeItemAction(
  rawData: unknown
): Promise<ActionResponse<{ id: string }>> {
  try {
    const validated = gradeItemSchema.parse(rawData);
    const grade = await prisma.gradeItem.create({
      data: {
        subjectId: validated.subjectId,
        name: validated.name,
        weightPercent: validated.weightPercent,
        score: validated.score ?? null,
        maxScore: validated.maxScore ?? 5.0,
      },
    });

    safeRevalidate("/grades");
    safeRevalidate(`/subjects/${validated.subjectId}`);
    return { success: true, data: { id: grade.id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateGradeItemAction(
  id: string,
  rawData: unknown
): Promise<ActionResponse<{ id: string }>> {
  try {
    const validated = updateGradeItemSchema.parse(rawData);
    const grade = await prisma.gradeItem.update({
      where: { id },
      data: validated,
    });

    safeRevalidate("/grades");
    safeRevalidate(`/subjects/${grade.subjectId}`);
    return { success: true, data: { id: grade.id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteGradeItemAction(
  id: string
): Promise<ActionResponse<boolean>> {
  try {
    const grade = await prisma.gradeItem.delete({ where: { id } });
    safeRevalidate("/grades");
    safeRevalidate(`/subjects/${grade.subjectId}`);
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 6. BUSCADOR SPOTLIGHT
// ============================================================================

export async function searchSpotlightAction(query: string) {
  try {
    const results = await searchSpotlight(query);
    return { success: true, data: results };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 7. MOTOR GEMINI AI & MAGIA EN APUNTES
// ============================================================================

export async function updateAISettingsAction(rawData: unknown): Promise<ActionResponse<boolean>> {
  try {
    const validated = aiSettingsSchema.parse(rawData);

    await prisma.aISettings.upsert({
      where: { id: "default" },
      update: {
        geminiApiKey: validated.geminiApiKey || null,
        modelName:
          validated.modelName && !validated.modelName.includes("2.5")
            ? validated.modelName
            : "gemini-3.5-flash",
        enableBrowserNotifications: validated.enableBrowserNotifications,
        studentGoal: validated.studentGoal || null,
      },
      create: {
        id: "default",
        geminiApiKey: validated.geminiApiKey || null,
        modelName:
          validated.modelName && !validated.modelName.includes("2.5")
            ? validated.modelName
            : "gemini-3.5-flash",
        enableBrowserNotifications: validated.enableBrowserNotifications,
        studentGoal: validated.studentGoal || null,
      },
    });

    safeRevalidate("/");
    safeRevalidate("/schedule");
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function generateDailyBriefingAction(): Promise<ActionResponse<string>> {
  try {
    const briefing = await generateDailyBriefingAI();
    return { success: true, data: briefing };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function structureCornellAction(noteId: string): Promise<
  ActionResponse<{ cornellCues: string; cornellSummary: string }>
> {
  try {
    const note = await prisma.notePage.findUnique({ where: { id: noteId } });
    if (!note) throw new Error("Apunte no encontrado");

    const rawContent = note.freeContent || note.title;
    if (!rawContent.trim()) {
      throw new Error("Escribe algunos apuntes libres de clase primero para estructurarlos en Cornell.");
    }

    const structured = await structureCornellAI(note.title, rawContent);

    await prisma.notePage.update({
      where: { id: noteId },
      data: {
        cornellCues: structured.cornellCues,
        cornellSummary: structured.cornellSummary,
        studyMethod: "CORNELL",
      },
    });

    safeRevalidate(`/subjects/${note.subjectId}/notes/${note.id}`);
    return { success: true, data: structured };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function evaluateFeynmanAction(noteId: string): Promise<
  ActionResponse<{ feedbackWell: string; feedbackErrors: string; analogySuggestion: string }>
> {
  try {
    const note = await prisma.notePage.findUnique({ where: { id: noteId } });
    if (!note) throw new Error("Apunte no encontrado");

    if (!note.feynmanSimple?.trim()) {
      throw new Error("Completa al menos el campo 'Explícalo a alguien de 12 años' antes de pedir la evaluación de Gemini.");
    }

    const evaluation = await evaluateFeynmanAI(
      note.title,
      note.feynmanSimple,
      note.feynmanGaps || "",
      note.feynmanExample || ""
    );

    return { success: true, data: evaluation };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function chatCopilotAction(
  message: string,
  history: Array<{ role: "user" | "model"; content: string }> = [],
  options?: { mode?: "default" | "exercise"; activeNoteId?: string }
): Promise<
  ActionResponse<{
    reply: string;
    actionExecuted?: string;
    suggestedError?: {
      subjectId: string;
      noteId?: string | null;
      conceptLabel?: string;
      whatIAnswered: string;
      correctAnswer: string;
      whyWrong: string;
    };
  }>
> {
  try {
    const res = await chatWithCopilotAI(message, history, options);
    safeRevalidate("/");
    safeRevalidate("/schedule");
    safeRevalidate("/subjects");
    return { success: true, data: res };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function checkSmartAlertsAction() {
  try {
    const alerts = await checkAndGenerateSmartAlerts();
    return { success: true, data: alerts };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function markNotificationReadAction(id: string): Promise<ActionResponse<boolean>> {
  try {
    await prisma.aINotification.update({
      where: { id },
      data: { isRead: true },
    });
    safeRevalidate("/");
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function clearAllNotificationsAction(): Promise<ActionResponse<boolean>> {
  try {
    await prisma.aINotification.deleteMany();
    safeRevalidate("/");
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 8. BIBLIOTECA PERSONAL DE LIBROS (LIBRARY BOOKS)
// ============================================================================

async function resolveActionUserId(explicitUserId?: string): Promise<string | null> {
  if (explicitUserId) return explicitUserId;
  const user = await getCurrentUser();
  if (user) return user.id;
  const firstUser = await prisma.user.findFirst({ select: { id: true } });
  return firstUser?.id ?? null;
}

async function deleteSupabaseStorageObject(storagePath: string): Promise<void> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey || !storagePath) return;

  try {
    const encodedPath = storagePath
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
    await fetch(`${supabaseUrl}/storage/v1/object/books/${encodedPath}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
      },
    });
  } catch {
    // No bloquear el borrado en BD si el archivo ya no existe en Storage
  }
}

export async function createLibraryBookAction(
  rawInput: unknown,
  explicitUserId?: string
): Promise<ActionResponse<{ id: string; title: string; format: string }>> {
  try {
    const validated = libraryBookCreateSchema.parse(rawInput);
    const userId = await resolveActionUserId(explicitUserId);
    if (!userId) {
      return { success: false, error: "Debes iniciar sesión para importar libros." };
    }

    if (validated.subjectId) {
      const subject = await prisma.subject.findUnique({
        where: { id: validated.subjectId },
        select: { id: true, userId: true },
      });
      if (!subject || (subject.userId && subject.userId !== userId)) {
        return { success: false, error: "Materia no encontrada o sin acceso." };
      }
    }

    const book = await prisma.libraryBook.create({
      data: {
        ...(validated.id ? { id: validated.id } : {}),
        userId,
        subjectId: validated.subjectId || null,
        title: validated.title,
        author: validated.author || null,
        format: validated.format,
        fileName: validated.fileName,
        fileSizeBytes: validated.fileSizeBytes,
        fileHash: validated.fileHash || null,
        storagePath: validated.storagePath || null,
        storageMode: validated.storageMode,
        coverDataUrl: validated.coverDataUrl || null,
        collectionName: validated.collectionName || null,
        totalPages: validated.totalPages ?? null,
        status: "UNREAD",
      },
      select: { id: true, title: true, format: true },
    });

    safeRevalidate("/books");
    return { success: true, data: book };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateLibraryBookAction(
  bookId: string,
  rawInput: unknown,
  explicitUserId?: string
): Promise<ActionResponse<{ id: string }>> {
  try {
    const validated = libraryBookUpdateSchema.parse(rawInput);
    const userId = await resolveActionUserId(explicitUserId);
    const existing = await prisma.libraryBook.findUnique({
      where: { id: bookId },
      select: { id: true, userId: true },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false, error: "Libro no encontrado." };
    }

    await prisma.libraryBook.update({
      where: { id: bookId },
      data: {
        ...(validated.title !== undefined ? { title: validated.title } : {}),
        ...(validated.author !== undefined ? { author: validated.author } : {}),
        ...(validated.subjectId !== undefined ? { subjectId: validated.subjectId || null } : {}),
        ...(validated.status !== undefined ? { status: validated.status } : {}),
        ...(validated.isFavorite !== undefined ? { isFavorite: validated.isFavorite } : {}),
        ...(validated.collectionName !== undefined
          ? { collectionName: validated.collectionName }
          : {}),
        ...(validated.coverDataUrl !== undefined ? { coverDataUrl: validated.coverDataUrl } : {}),
      },
    });

    safeRevalidate("/books");
    safeRevalidate(`/books/${bookId}`);
    return { success: true, data: { id: bookId } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteLibraryBookAction(
  bookId: string,
  explicitUserId?: string
): Promise<ActionResponse<{ id: string }>> {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const existing = await prisma.libraryBook.findUnique({
      where: { id: bookId },
      select: { id: true, userId: true, storagePath: true, storageMode: true },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false, error: "Libro no encontrado." };
    }

    if (existing.storageMode === "SUPABASE_CLOUD" && existing.storagePath) {
      await deleteSupabaseStorageObject(existing.storagePath);
    }

    await prisma.libraryBook.delete({
      where: { id: bookId },
    });

    safeRevalidate("/books");
    return { success: true, data: { id: bookId } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateReadingProgressAction(
  bookId: string,
  rawInput: unknown,
  explicitUserId?: string
): Promise<
  ActionResponse<{
    id: string;
    progressPercent: number;
    currentPage: number;
    status: string;
  }>
> {
  try {
    const validated = readingProgressSchema.parse(rawInput);
    const userId = await resolveActionUserId(explicitUserId);
    const existing = await prisma.libraryBook.findUnique({
      where: { id: bookId },
      select: {
        id: true,
        userId: true,
        status: true,
        progressPercent: true,
        currentPage: true,
      },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false, error: "Libro no encontrado." };
    }

    const nextProgress =
      validated.progressPercent !== undefined
        ? Math.min(100, Math.max(0, validated.progressPercent))
        : existing.progressPercent;

    let nextStatus = validated.status || existing.status;
    if (!validated.status) {
      if (nextProgress >= 99) {
        nextStatus = "FINISHED";
      } else if (nextProgress > 0 && existing.status === "UNREAD") {
        nextStatus = "READING";
      }
    }

    const updated = await prisma.libraryBook.update({
      where: { id: bookId },
      data: {
        ...(validated.lastLocation !== undefined ? { lastLocation: validated.lastLocation } : {}),
        ...(validated.currentPage !== undefined ? { currentPage: validated.currentPage } : {}),
        ...(validated.totalPages !== undefined ? { totalPages: validated.totalPages } : {}),
        ...(validated.progressPercent !== undefined ? { progressPercent: nextProgress } : {}),
        ...(validated.prefsJson !== undefined ? { prefsJson: validated.prefsJson } : {}),
        ...(validated.readingSecondsDelta && validated.readingSecondsDelta > 0
          ? { readingSeconds: { increment: validated.readingSecondsDelta } }
          : {}),
        status: nextStatus,
        lastOpenedAt: new Date(),
      },
      select: {
        id: true,
        progressPercent: true,
        currentPage: true,
        status: true,
      },
    });

    if (
      (validated.readingSecondsDelta && validated.readingSecondsDelta > 0) ||
      (validated.pagesReadDelta && validated.pagesReadDelta > 0)
    ) {
      await prisma.bookReadingSession.create({
        data: {
          bookId,
          userId: existing.userId,
          durationSeconds: validated.readingSecondsDelta ?? 0,
          pagesRead: validated.pagesReadDelta ?? 0,
        },
      });
    }

    safeRevalidate("/books");
    return { success: true, data: updated };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function getBookHighlightsAction(
  bookId: string
): Promise<
  Array<{
    id: string;
    color: string;
    quote: string;
    note: string | null;
    chapterLabel: string | null;
    pageNumber: number | null;
  }>
> {
  const userId = await resolveActionUserId();
  const book = await prisma.libraryBook.findUnique({
    where: { id: bookId },
    select: { id: true, userId: true },
  });
  if (!book || (userId && book.userId !== userId)) return [];
  return prisma.bookHighlight.findMany({
    where: { bookId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      color: true,
      quote: true,
      note: true,
      chapterLabel: true,
      pageNumber: true,
    },
  });
}

export async function createBookHighlightAction(
  rawInput: unknown,
  explicitUserId?: string
): Promise<
  ActionResponse<{
    id: string;
    bookId: string;
    color: string;
    quote: string;
    note: string | null;
    location: string;
    chapterLabel: string | null;
    pageNumber: number | null;
    createdAt: Date;
  }>
> {
  try {
    const validated = bookHighlightCreateSchema.parse(rawInput);
    const userId = await resolveActionUserId(explicitUserId);
    const book = await prisma.libraryBook.findUnique({
      where: { id: validated.bookId },
      select: { id: true, userId: true },
    });
    if (!book || (userId && book.userId !== userId)) {
      return { success: false, error: "Libro no encontrado." };
    }

    const highlight = await prisma.bookHighlight.create({
      data: {
        bookId: validated.bookId,
        userId: book.userId,
        color: validated.color,
        quote: validated.quote,
        note: validated.note || null,
        location: validated.location,
        chapterLabel: validated.chapterLabel || null,
        pageNumber: validated.pageNumber ?? null,
      },
    });

    safeRevalidate(`/books/${validated.bookId}`);
    return { success: true, data: highlight };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateBookHighlightAction(
  highlightId: string,
  data: { note?: string | null; color?: string },
  explicitUserId?: string
): Promise<ActionResponse<{ id: string }>> {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const existing = await prisma.bookHighlight.findUnique({
      where: { id: highlightId },
      select: { id: true, bookId: true, userId: true },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false, error: "Subrayado no encontrado." };
    }

    const safeColor =
      data.color && (BOOK_HIGHLIGHT_COLORS as readonly string[]).includes(data.color)
        ? data.color
        : undefined;

    await prisma.bookHighlight.update({
      where: { id: highlightId },
      data: {
        ...(data.note !== undefined ? { note: data.note } : {}),
        ...(safeColor ? { color: safeColor } : {}),
      },
    });

    safeRevalidate(`/books/${existing.bookId}`);
    return { success: true, data: { id: highlightId } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteBookHighlightAction(
  highlightId: string,
  explicitUserId?: string
): Promise<ActionResponse<{ id: string }>> {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const existing = await prisma.bookHighlight.findUnique({
      where: { id: highlightId },
      select: { id: true, bookId: true, userId: true },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false, error: "Subrayado no encontrado." };
    }

    await prisma.bookHighlight.delete({ where: { id: highlightId } });
    safeRevalidate(`/books/${existing.bookId}`);
    return { success: true, data: { id: highlightId } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function createBookBookmarkAction(
  rawInput: unknown,
  explicitUserId?: string
): Promise<
  ActionResponse<{
    id: string;
    bookId: string;
    label: string;
    location: string;
    pageNumber: number | null;
    createdAt: Date;
  }>
> {
  try {
    const validated = bookBookmarkCreateSchema.parse(rawInput);
    const userId = await resolveActionUserId(explicitUserId);
    const book = await prisma.libraryBook.findUnique({
      where: { id: validated.bookId },
      select: { id: true, userId: true },
    });
    if (!book || (userId && book.userId !== userId)) {
      return { success: false, error: "Libro no encontrado." };
    }

    const bookmark = await prisma.bookBookmark.create({
      data: {
        bookId: validated.bookId,
        userId: book.userId,
        label: validated.label,
        location: validated.location,
        pageNumber: validated.pageNumber ?? null,
      },
    });

    safeRevalidate(`/books/${validated.bookId}`);
    return { success: true, data: bookmark };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteBookBookmarkAction(
  bookmarkId: string,
  explicitUserId?: string
): Promise<ActionResponse<{ id: string }>> {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const existing = await prisma.bookBookmark.findUnique({
      where: { id: bookmarkId },
      select: { id: true, bookId: true, userId: true },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false, error: "Marcador no encontrado." };
    }

    await prisma.bookBookmark.delete({ where: { id: bookmarkId } });
    safeRevalidate(`/books/${existing.bookId}`);
    return { success: true, data: { id: bookmarkId } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function sendQuoteToNoteAction(
  bookId: string,
  quote: string,
  options?: {
    targetNoteId?: string;
    newNoteTitle?: string;
    subjectId?: string;
    pageNumber?: number | null;
    chapterLabel?: string | null;
  },
  explicitUserId?: string
): Promise<ActionResponse<{ noteId: string; subjectId: string }>> {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const book = await prisma.libraryBook.findUnique({
      where: { id: bookId },
      select: { id: true, userId: true, title: true, subjectId: true },
    });
    if (!book || (userId && book.userId !== userId)) {
      return { success: false, error: "Libro no encontrado." };
    }

    const { formatSingleQuoteHtml } = await import("@/lib/books/quote-export");
    const quoteHtml = formatSingleQuoteHtml(book.title, quote, {
      pageNumber: options?.pageNumber,
      chapterLabel: options?.chapterLabel,
    });

    if (options?.targetNoteId) {
      const note = await prisma.notePage.findUnique({
        where: { id: options.targetNoteId },
        include: { subject: { select: { id: true, userId: true } } },
      });
      if (!note || (userId && note.subject.userId && note.subject.userId !== userId)) {
        return { success: false, error: "Apunte destino no encontrado." };
      }
      const nextContent = note.freeContent
        ? `${note.freeContent}\n${quoteHtml}`
        : quoteHtml;
      await prisma.notePage.update({
        where: { id: note.id },
        data: { freeContent: nextContent },
      });
      safeRevalidate(`/subjects/${note.subjectId}`);
      safeRevalidate(`/subjects/${note.subjectId}/notes/${note.id}`);
      return { success: true, data: { noteId: note.id, subjectId: note.subjectId } };
    }

    const targetSubjectId = options?.subjectId || book.subjectId;
    if (!targetSubjectId) {
      return {
        success: false,
        error: "Vincula el libro a una materia o selecciona un apunte destino.",
      };
    }

    const created = await prisma.notePage.create({
      data: {
        subjectId: targetSubjectId,
        title: options?.newNoteTitle?.trim() || `Citas de ${book.title}`,
        studyMethod: "FREE",
        freeContent: quoteHtml,
      },
      select: { id: true, subjectId: true },
    });

    safeRevalidate(`/subjects/${created.subjectId}`);
    return { success: true, data: { noteId: created.id, subjectId: created.subjectId } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function askGeminiAboutSelectionAction(
  bookTitle: string,
  selectedText: string,
  question?: string,
  bookAuthor?: string | null
): Promise<ActionResponse<{ answer: string }>> {
  try {
    const { generateContentResilient } = await import("@/lib/gemini");
    const prompt = `Eres un tutor universitario claro y conciso. El estudiante está leyendo el libro "${bookTitle}"${bookAuthor ? ` de ${bookAuthor}` : ""}.

Fragmento seleccionado:
"""
${selectedText.slice(0, 2500)}
"""

${question?.trim() ? `Pregunta del estudiante: ${question.trim()}` : "Explica este fragmento de forma clara, didáctica y universitaria en español, destacando la idea principal."}

Responde en español, de forma directa, estructurada y fácil de entender.`;

    const answer = await generateContentResilient(prompt);
    return { success: true, data: { answer } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function lookupSelectionMeaningAction(
  bookTitle: string,
  selectedText: string,
  bookAuthor?: string | null
): Promise<ActionResponse<import("@/lib/books/quote-export").MeaningResult>> {
  try {
    const cleanText = selectedText.trim().slice(0, 400);
    if (!cleanText) {
      return { success: false, error: "Selecciona una palabra o frase primero." };
    }
    const { generateContentResilient } = await import("@/lib/gemini");
    const { parseMeaningJson } = await import("@/lib/books/quote-export");

    const prompt = `Eres un diccionario académico universitario en español. El estudiante está leyendo "${bookTitle}"${bookAuthor ? ` de ${bookAuthor}` : ""} y seleccionó:
"${cleanText}"

Responde ÚNICAMENTE con un objeto JSON válido (sin texto adicional) con esta estructura exacta:
{
  "term": "término o frase limpia",
  "partOfSpeech": "categoría gramatical o tipo de concepto (ej. Sustantivo, Verbo, Concepto clave)",
  "definition": "definición precisa y clara en español (máximo 2 oraciones)",
  "contextMeaning": "qué aporta o significa específicamente en el contexto académico de este libro (1 oración)",
  "synonyms": ["sinónimo1", "sinónimo2", "sinónimo3"],
  "example": "un ejemplo breve y claro de uso en español"
}`;

    const raw = await generateContentResilient(prompt);
    const parsed = parseMeaningJson(raw, cleanText);
    return { success: true, data: parsed };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function sendAllHighlightsToNoteAction(
  bookId: string,
  options: {
    subjectId: string;
    newNoteTitle?: string;
  },
  explicitUserId?: string
): Promise<ActionResponse<{ noteId: string; subjectId: string; count: number }>> {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const book = await prisma.libraryBook.findUnique({
      where: { id: bookId },
      include: {
        highlights: {
          orderBy: [{ pageNumber: "asc" }, { createdAt: "asc" }],
        },
      },
    });
    if (!book || (userId && book.userId !== userId)) {
      return { success: false, error: "Libro no encontrado." };
    }
    if (book.highlights.length === 0) {
      return { success: false, error: "Este libro aún no tiene subrayados guardados." };
    }

    const { formatHighlightsAsNoteHtml } = await import("@/lib/books/quote-export");
    const html = formatHighlightsAsNoteHtml(book.title, book.highlights);

    const created = await prisma.notePage.create({
      data: {
        subjectId: options.subjectId,
        title: options.newNoteTitle?.trim() || `Subrayados de ${book.title}`,
        studyMethod: "FREE",
        freeContent: html,
      },
      select: { id: true, subjectId: true },
    });

    safeRevalidate(`/subjects/${created.subjectId}`);
    return {
      success: true,
      data: { noteId: created.id, subjectId: created.subjectId, count: book.highlights.length },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 8. MODO CLASE EN VIVO (SINCRONA)
// ============================================================================

export async function startLiveClassAction(
  subjectId: string,
  customTitle?: string
): Promise<ActionResponse<{ id: string; subjectId: string }>> {
  try {
    const user = await getCurrentUser();
    const subject = await prisma.subject.findUnique({
      where: { id: subjectId },
      select: { id: true, userId: true, name: true },
    });

    if (!subject || (user && subject.userId && subject.userId !== user.id)) {
      return { success: false, error: "No se encontró la materia seleccionada." };
    }

    const now = new Date();
    const dateLabel = now.toLocaleDateString("es-CO", {
      day: "numeric",
      month: "short",
    });
    const title = customTitle?.trim() || `Clase en vivo — ${dateLabel}`;

    const note = await prisma.notePage.create({
      data: {
        subjectId: subject.id,
        title,
        studyMethod: "FREE",
        masteryLevel: "YELLOW_MEDIUM",
        freeContent: "",
      },
      select: { id: true, subjectId: true },
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${subject.id}`);
    return { success: true, data: note };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function organizeLiveClassAction(
  noteId: string
): Promise<
  ActionResponse<{
    noteId: string;
    subjectId: string;
    usedAI: boolean;
  }>
> {
  try {
    const user = await getCurrentUser();
    const note = await prisma.notePage.findUnique({
      where: { id: noteId },
      include: {
        subject: { select: { id: true, name: true, userId: true } },
      },
    });

    if (!note || (user && note.subject.userId && note.subject.userId !== user.id)) {
      return { success: false, error: "No se encontró el apunte de clase." };
    }

    const rawNotes = note.freeContent?.trim() || note.title;
    const organized = await organizeLiveClassAI({
      subjectName: note.subject.name,
      classTitle: note.title,
      rawNotes,
    });

    await prisma.notePage.update({
      where: { id: note.id },
      data: {
        studyMethod: "CORNELL",
        freeContent: organized.cleanNotes,
        cornellCues: organized.cornellCues,
        cornellSummary: organized.cornellSummary,
      },
    });

    safeRevalidate(`/subjects/${note.subjectId}`);
    safeRevalidate(`/subjects/${note.subjectId}/notes/${note.id}`);

    return {
      success: true,
      data: {
        noteId: note.id,
        subjectId: note.subjectId,
        usedAI: organized.usedAI,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 9. MODO RECUERDO ACTIVO ("PROBARME")
// ============================================================================

export async function saveRecallAttemptAction(
  noteId: string,
  recalledText: string,
  outcome: "GOOD" | "REGULAR" | "BAD"
): Promise<
  ActionResponse<{
    id: string;
    outcome: "GOOD" | "REGULAR" | "BAD";
    masteryLevel: "GREEN_READY" | "YELLOW_MEDIUM" | "RED_HARD";
    createdAt: Date;
  }>
> {
  try {
    const user = await getCurrentUser();
    const note = await prisma.notePage.findUnique({
      where: { id: noteId },
      include: { subject: { select: { id: true, userId: true } } },
    });

    if (!note || (user && note.subject.userId && note.subject.userId !== user.id)) {
      return { success: false, error: "Apunte no encontrado." };
    }

    const masteryMap: Record<"GOOD" | "REGULAR" | "BAD", "GREEN_READY" | "YELLOW_MEDIUM" | "RED_HARD"> = {
      GOOD: "GREEN_READY",
      REGULAR: "YELLOW_MEDIUM",
      BAD: "RED_HARD",
    };
    const nextMastery = masteryMap[outcome];

    const [attempt] = await prisma.$transaction([
      prisma.recallAttempt.create({
        data: {
          noteId: note.id,
          recalledText: recalledText.trim(),
          outcome,
        },
      }),
      prisma.notePage.update({
        where: { id: note.id },
        data: { masteryLevel: nextMastery },
      }),
    ]);

    safeRevalidate("/");
    safeRevalidate(`/subjects/${note.subjectId}`);
    safeRevalidate(`/subjects/${note.subjectId}/notes/${note.id}`);

    return {
      success: true,
      data: {
        id: attempt.id,
        outcome,
        masteryLevel: nextMastery,
        createdAt: attempt.createdAt,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 10. BITÁCORA "MIS ERRORES"
// ============================================================================

export async function createErrorLogAction(input: {
  subjectId: string;
  noteId?: string | null;
  conceptLabel?: string;
  whatIAnswered: string;
  correctAnswer: string;
  whyWrong: string;
}): Promise<
  ActionResponse<{
    id: string;
    subjectId: string;
    noteId: string | null;
    conceptLabel: string | null;
    whatIAnswered: string;
    correctAnswer: string;
    whyWrong: string;
    createdAt: Date;
  }>
> {
  try {
    const user = await getCurrentUser();
    const subject = await prisma.subject.findUnique({
      where: { id: input.subjectId },
      select: { id: true, userId: true },
    });

    if (!subject || (user && subject.userId && subject.userId !== user.id)) {
      return { success: false, error: "Materia no encontrada." };
    }

    const whatIAnswered = input.whatIAnswered.trim();
    const correctAnswer = input.correctAnswer.trim();
    const whyWrong = input.whyWrong.trim();
    const conceptLabel = input.conceptLabel?.trim() || null;

    if (!whatIAnswered || !correctAnswer || !whyWrong) {
      return { success: false, error: "Completa qué respondiste, lo correcto y por qué te equivocaste." };
    }

    let validNoteId: string | null = null;
    if (input.noteId) {
      const note = await prisma.notePage.findUnique({
        where: { id: input.noteId },
        select: { id: true, subjectId: true },
      });
      if (note && note.subjectId === subject.id) {
        validNoteId = note.id;
      }
    }

    const created = await prisma.errorLog.create({
      data: {
        userId: user?.id ?? subject.userId ?? null,
        subjectId: subject.id,
        noteId: validNoteId,
        conceptLabel,
        whatIAnswered,
        correctAnswer,
        whyWrong,
      },
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${subject.id}`);

    return {
      success: true,
      data: {
        id: created.id,
        subjectId: created.subjectId,
        noteId: created.noteId,
        conceptLabel: created.conceptLabel,
        whatIAnswered: created.whatIAnswered,
        correctAnswer: created.correctAnswer,
        whyWrong: created.whyWrong,
        createdAt: created.createdAt,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteErrorLogAction(errorLogId: string): Promise<ActionResponse<null>> {
  try {
    const user = await getCurrentUser();
    const existing = await prisma.errorLog.findUnique({
      where: { id: errorLogId },
      include: { subject: { select: { id: true, userId: true } } },
    });

    if (!existing || (user && existing.subject.userId && existing.subject.userId !== user.id)) {
      return { success: false, error: "Registro de error no encontrado." };
    }

    await prisma.errorLog.delete({ where: { id: errorLogId } });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${existing.subjectId}`);

    return { success: true, data: null };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 11. CLAVES API PARA SERVIDOR MCP REMOTO (/api/mcp)
// ============================================================================

export async function listMcpKeysAction(): Promise<
  ActionResponse<
    Array<{
      id: string;
      name: string;
      keyPrefix: string;
      scopes: string;
      lastUsedAt: Date | null;
      createdAt: Date;
    }>
  >
> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Debes iniciar sesión para ver tus claves MCP." };
    }
    const keys = await prisma.mcpApiKey.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        scopes: true,
        lastUsedAt: true,
        createdAt: true,
      },
    });
    return { success: true, data: keys };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function createMcpKeyAction(
  name: string,
  scopes = "read,write"
): Promise<
  ActionResponse<{
    id: string;
    name: string;
    keyPrefix: string;
    scopes: string;
    rawToken: string;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Debes iniciar sesión para crear claves MCP." };
    }
    const cleanName = name.trim() || "Agente IA";
    const { rawToken, keyPrefix, keyHash } = generateMcpApiKey();

    const created = await prisma.mcpApiKey.create({
      data: {
        userId: user.id,
        name: cleanName,
        keyPrefix,
        keyHash,
        scopes,
      },
    });

    return {
      success: true,
      data: {
        id: created.id,
        name: created.name,
        keyPrefix: created.keyPrefix,
        scopes: created.scopes,
        rawToken,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function revokeMcpKeyAction(keyId: string): Promise<ActionResponse<null>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Debes iniciar sesión." };
    }
    const existing = await prisma.mcpApiKey.findUnique({
      where: { id: keyId },
      select: { id: true, userId: true },
    });
    if (!existing || existing.userId !== user.id) {
      return { success: false, error: "Clave MCP no encontrada." };
    }
    await prisma.mcpApiKey.delete({ where: { id: existing.id } });
    return { success: true, data: null };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// ============================================================================
// 13. SESIONES DE CLASE GRABADAS Y TRANSCRITAS (SOLO TEXTO)
// ============================================================================

export async function createClassSessionAction(input: {
  subjectId: string;
  title: string;
  date?: string | Date;
  durationSeconds?: number;
  transcript?: string;
  topics?: Array<{
    title: string;
    easyExplanation: string;
    teacherExamples: string;
    startMinute: number;
  }>;
  status?: "TRANSCRIBING" | "READY";
  sourceNoteId?: string | null;
}): Promise<ActionResponse<{ id: string }>> {
  try {
    const user = await getCurrentUser();
    const subject = await prisma.subject.findUnique({
      where: { id: input.subjectId },
      select: { id: true, userId: true },
    });

    if (!subject || (user && subject.userId && subject.userId !== user.id)) {
      return { success: false, error: "Materia no encontrada." };
    }

    let validSourceNoteId: string | null = null;
    if (input.sourceNoteId) {
      const note = await prisma.notePage.findUnique({
        where: { id: input.sourceNoteId },
        select: { id: true, subjectId: true },
      });
      if (note && note.subjectId === subject.id) {
        validSourceNoteId = note.id;
      }
    }

    const created = await prisma.classSession.create({
      data: {
        userId: user?.id ?? subject.userId ?? null,
        subjectId: subject.id,
        title: input.title.trim(),
        date: input.date ? new Date(input.date) : new Date(),
        durationSeconds: Math.max(0, Number(input.durationSeconds) || 0),
        transcript: input.transcript || "",
        topicsJson: JSON.stringify(Array.isArray(input.topics) ? input.topics : []),
        status: input.status === "TRANSCRIBING" ? "TRANSCRIBING" : "READY",
        sourceNoteId: validSourceNoteId,
      },
    });

    safeRevalidate("/sessions");
    safeRevalidate(`/subjects/${subject.id}`);
    return { success: true, data: { id: created.id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteClassSessionAction(id: string): Promise<ActionResponse<null>> {
  try {
    const user = await getCurrentUser();
    const existing = await prisma.classSession.findUnique({
      where: { id },
      include: {
        subject: { select: { id: true, userId: true } },
        videoClips: { select: { storagePath: true, thumbnailPath: true } },
      },
    });

    if (!existing || (user && existing.subject.userId && existing.subject.userId !== user.id)) {
      return { success: false, error: "Sesión no encontrada." };
    }

    await prisma.classSession.delete({ where: { id } });

    const pathsToDelete = existing.videoClips.flatMap((c) => [c.storagePath, c.thumbnailPath]);
    await deleteStorageObjects(SESSION_CLIPS_BUCKET, pathsToDelete);

    safeRevalidate("/sessions");
    safeRevalidate(`/subjects/${existing.subjectId}`);
    return { success: true, data: null };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteSessionClipAction(
  clipId: string
): Promise<ActionResponse<{ id: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Sesión requerida." };
    }

    const existing = await prisma.sessionVideoClip.findUnique({
      where: { id: clipId },
      select: {
        id: true,
        sessionId: true,
        subjectId: true,
        storagePath: true,
        thumbnailPath: true,
      },
    });

    if (!existing) {
      return { success: false, error: "Clip no encontrado." };
    }

    const access = await resolveSubjectAccess(existing.subjectId, user.id);
    if (!access || !access.canManage) {
      return { success: false, error: "No tienes permisos para eliminar este clip." };
    }

    await prisma.sessionVideoClip.delete({ where: { id: existing.id } });
    await deleteStorageObjects(SESSION_CLIPS_BUCKET, [
      existing.storagePath,
      existing.thumbnailPath,
    ]);

    safeRevalidate(`/sessions/${existing.sessionId}`);
    safeRevalidate("/sessions");
    safeRevalidate(`/subjects/${existing.subjectId}`);
    safeRevalidate("/");
    return { success: true, data: { id: existing.id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

async function resolveOwnedClassSession(sessionId: string, explicitUserId?: string) {
  const userId = await resolveActionUserId(explicitUserId);
  const session = await prisma.classSession.findUnique({
    where: { id: sessionId },
    include: { subject: { select: { id: true, userId: true, name: true, emoji: true } } },
  });
  if (!session || (userId && session.subject.userId && session.subject.userId !== userId)) {
    return null;
  }
  return session;
}

export async function analyzeClassSessionAction(
  sessionId: string,
  explicitUserId?: string
): Promise<ActionResponse<import("@/lib/sessions").SessionAiExtraction>> {
  try {
    const session = await resolveOwnedClassSession(sessionId, explicitUserId);
    if (!session) return { success: false, error: "Sesión no encontrada." };
    if (!session.transcript.trim()) {
      return { success: false, error: "La sesión aún no tiene transcripción para analizar." };
    }

    const { generateContentResilient } = await import("@/lib/gemini");
    const {
      parseSessionExtractionJson,
      parseSessionTopics,
      parseSessionDetectedTasks,
      resolveSessionTopicsAfterAnalysis,
    } = await import("@/lib/sessions");

    const existingTopics = parseSessionTopics(session.topicsJson);
    const hasExistingTopics = existingTopics.length > 0;

    const prompt = `Eres un asistente académico universitario experto en analizar clases grabadas.
Materia: "${session.subject.name}"
Título de la sesión: "${session.title}"

Transcripción:
"""
${session.transcript.slice(0, 45000)}
"""

Extrae y devuelve ÚNICAMENTE un objeto JSON válido (sin texto adicional) con esta estructura exacta:
{
  "summaryBullets": ["5 ideas clave de la clase en español claro"],
  "topics": ${
    hasExistingTopics
      ? "[]"
      : `[
    {
      "title": "Nombre del tema",
      "easyExplanation": "Explicación clara y didáctica en español",
      "teacherExamples": "Ejemplo concreto o analogía que dio el profesor",
      "startMinute": 0
    }
  ]`
  },
  "examSignals": [
    {
      "signal": "Tema o advertencia que el profesor enfatizó para parcial/quiz",
      "quote": "Frase literal aproximada si la dijo",
      "startMinute": 0,
      "importance": "high"
    }
  ],
  "detectedTasks": [
    {
      "id": "task_1",
      "title": "Taller / Parcial / Lectura mencionada",
      "type": "HOMEWORK",
      "dueHint": "ej. próximo jueves",
      "details": "Detalles mencionados por el profesor"
    }
  ],
  "glossary": [
    {
      "term": "Concepto o término clave",
      "definition": "Definición clara en español",
      "teacherExample": "Cómo lo ejemplificó el profesor"
    }
  ]
}
${hasExistingTopics ? "Nota: esta sesión ya tiene temas detallados; devuelve \"topics\": [] para no sobrescribirlos." : "Desglosa TODOS los temas relevantes cubiertos en la transcripción sin resumirlos en exceso."}
Valores permitidos para type en detectedTasks: "HOMEWORK", "EXAM", "QUIZ", "READING".
Valores permitidos para importance en examSignals: "high", "medium".`;

    const raw = await generateContentResilient(prompt);
    const extracted = parseSessionExtractionJson(raw);

    const finalTopics = resolveSessionTopicsAfterAnalysis(existingTopics, extracted.topics);

    // Preservar tareas ya aprobadas si existían previamente
    const prevTasks = parseSessionDetectedTasks(session.detectedTasksJson);
    const approvedMap = new Map(
      prevTasks.filter((t) => t.approvedTaskId).map((t) => [t.title.toLowerCase(), t.approvedTaskId])
    );
    const mergedTasks = extracted.detectedTasks.map((t, i) => ({
      ...t,
      id: t.id || `det_${Date.now()}_${i}`,
      approvedTaskId: approvedMap.get(t.title.toLowerCase()) ?? null,
    }));

    await prisma.classSession.update({
      where: { id: session.id },
      data: {
        topicsJson: JSON.stringify(finalTopics),
        summaryBulletsJson: JSON.stringify(extracted.summaryBullets),
        examSignalsJson: JSON.stringify(extracted.examSignals),
        detectedTasksJson: JSON.stringify(mergedTasks),
        glossaryJson: JSON.stringify(extracted.glossary),
      },
    });

    safeRevalidate("/sessions");
    safeRevalidate(`/sessions/${session.id}`);
    return {
      success: true,
      data: {
        ...extracted,
        topics: finalTopics,
        detectedTasks: mergedTasks,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function approveDetectedSessionTaskAction(
  sessionId: string,
  detectedTaskId: string,
  override?: { title?: string; type?: string; dueDate?: string },
  explicitUserId?: string
): Promise<ActionResponse<{ taskId: string; detectedTasksJson: string }>> {
  try {
    const session = await resolveOwnedClassSession(sessionId, explicitUserId);
    if (!session) return { success: false, error: "Sesión no encontrada." };

    const { parseSessionDetectedTasks } = await import("@/lib/sessions");
    const tasks = parseSessionDetectedTasks(session.detectedTasksJson);
    const target = tasks.find((t) => t.id === detectedTaskId);
    if (!target) return { success: false, error: "Entrega detectada no encontrada." };

    if (target.approvedTaskId) {
      return {
        success: true,
        data: { taskId: target.approvedTaskId, detectedTasksJson: session.detectedTasksJson },
      };
    }

    const rawDefaultDue = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const defaultDue = parseCalendarDate(rawDefaultDue) ?? rawDefaultDue;
    const dueDate = override?.dueDate
      ? parseCalendarDate(override.dueDate) ?? new Date(override.dueDate)
      : defaultDue;

    const createdTask = await prisma.taskAssignment.create({
      data: {
        subjectId: session.subjectId,
        title: override?.title?.trim() || target.title,
        type: override?.type || target.type || "HOMEWORK",
        dueDate: Number.isNaN(dueDate.getTime()) ? defaultDue : dueDate,
        description: [
          target.details || "",
          target.dueHint ? `Mencionado en clase: ${target.dueHint}` : "",
          `Sesión: ${session.title}`,
        ]
          .filter(Boolean)
          .join("\n"),
        guideNoteId: session.sourceNoteId || null,
      },
      select: { id: true },
    });

    const nextTasks = tasks.map((t) =>
      t.id === detectedTaskId ? { ...t, approvedTaskId: createdTask.id } : t
    );
    const nextJson = JSON.stringify(nextTasks);

    await prisma.classSession.update({
      where: { id: session.id },
      data: { detectedTasksJson: nextJson },
    });

    safeRevalidate("/");
    safeRevalidate("/sessions");
    safeRevalidate(`/sessions/${session.id}`);
    safeRevalidate(`/subjects/${session.subjectId}`);

    return {
      success: true,
      data: { taskId: createdTask.id, detectedTasksJson: nextJson },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function addSessionMomentAction(
  sessionId: string,
  input: {
    tag: "exam" | "doubt" | "example";
    label: string;
    quote?: string;
    startMinute?: number;
  },
  explicitUserId?: string
): Promise<ActionResponse<import("@/lib/sessions").SessionMoment[]>> {
  try {
    const session = await resolveOwnedClassSession(sessionId, explicitUserId);
    if (!session) return { success: false, error: "Sesión no encontrada." };
    const cleanLabel = input.label.trim();
    if (!cleanLabel) return { success: false, error: "Escribe una etiqueta para el momento." };

    const { parseSessionMoments } = await import("@/lib/sessions");
    const prev = parseSessionMoments(session.momentsJson);
    const next = [
      {
        id: `mom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        tag: input.tag,
        label: cleanLabel,
        quote: input.quote?.trim() || undefined,
        startMinute:
          input.startMinute !== undefined ? Math.max(0, Number(input.startMinute)) : undefined,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ];

    await prisma.classSession.update({
      where: { id: session.id },
      data: { momentsJson: JSON.stringify(next) },
    });

    safeRevalidate(`/sessions/${session.id}`);
    return { success: true, data: next };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteSessionMomentAction(
  sessionId: string,
  momentId: string,
  explicitUserId?: string
): Promise<ActionResponse<import("@/lib/sessions").SessionMoment[]>> {
  try {
    const session = await resolveOwnedClassSession(sessionId, explicitUserId);
    if (!session) return { success: false, error: "Sesión no encontrada." };

    const { parseSessionMoments } = await import("@/lib/sessions");
    const next = parseSessionMoments(session.momentsJson).filter((m) => m.id !== momentId);

    await prisma.classSession.update({
      where: { id: session.id },
      data: { momentsJson: JSON.stringify(next) },
    });

    safeRevalidate(`/sessions/${session.id}`);
    return { success: true, data: next };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function generateNoteFromSessionAction(
  sessionId: string,
  mode: "CORNELL" | "FEYNMAN" | "FREE",
  explicitUserId?: string
): Promise<ActionResponse<{ noteId: string; subjectId: string; title: string }>> {
  try {
    const session = await resolveOwnedClassSession(sessionId, explicitUserId);
    if (!session) return { success: false, error: "Sesión no encontrada." };

    const {
      parseSessionSummary,
      parseSessionTopics,
      parseSessionGlossary,
      parseSessionExamSignals,
      formatSessionAsNoteHtml,
    } = await import("@/lib/sessions");

    const summary = parseSessionSummary(session.summaryBulletsJson);
    const topics = parseSessionTopics(session.topicsJson);
    const glossary = parseSessionGlossary(session.glossaryJson);
    const examSignals = parseSessionExamSignals(session.examSignalsJson);

    const htmlBody =
      summary.length > 0 || topics.length > 0 || glossary.length > 0
        ? formatSessionAsNoteHtml(session.title, summary, topics, glossary, examSignals)
        : `<h2>${session.title}</h2><p>${session.transcript.slice(0, 6000)}</p>`;

    const noteTitle = `${session.title} (${mode === "CORNELL" ? "Cornell" : mode === "FEYNMAN" ? "Feynman" : "Apunte"})`;

    const cornellCues = topics.map((t) => `• ${t.title} (min ${t.startMinute})`).join("\n");
    const cornellSummary = summary.slice(0, 4).join(" • ") || `Resumen de ${session.title}`;
    const feynmanSimple =
      topics.map((t) => `${t.title}: ${t.easyExplanation}`).join("\n\n") ||
      summary.join("\n") ||
      session.transcript.slice(0, 2000);
    const feynmanGaps =
      examSignals.map((s) => `• ${s.signal}`).join("\n") ||
      "Puntos clave por reforzar antes del parcial.";
    const feynmanExample =
      topics
        .map((t) => t.teacherExamples)
        .filter(Boolean)
        .join("\n") || "";

    const created = await prisma.notePage.create({
      data: {
        subjectId: session.subjectId,
        title: noteTitle,
        studyMethod: mode,
        freeContent: htmlBody,
        cornellCues: mode === "CORNELL" ? cornellCues : "",
        cornellSummary: mode === "CORNELL" ? cornellSummary : "",
        feynmanSimple: mode === "FEYNMAN" ? feynmanSimple : "",
        feynmanGaps: mode === "FEYNMAN" ? feynmanGaps : "",
        feynmanExample: mode === "FEYNMAN" ? feynmanExample : "",
      },
      select: { id: true, subjectId: true, title: true },
    });

    await prisma.classSession.update({
      where: { id: session.id },
      data: { sourceNoteId: created.id },
    });

    safeRevalidate(`/sessions/${session.id}`);
    safeRevalidate(`/subjects/${session.subjectId}`);
    return {
      success: true,
      data: { noteId: created.id, subjectId: created.subjectId, title: created.title },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function generateSessionMiniExamAction(
  sessionId: string,
  explicitUserId?: string
): Promise<ActionResponse<import("@/lib/sessions").SessionQuizQuestion[]>> {
  try {
    const session = await resolveOwnedClassSession(sessionId, explicitUserId);
    if (!session) return { success: false, error: "Sesión no encontrada." };

    const { generateContentResilient } = await import("@/lib/gemini");
    const { parseSessionQuizJson, parseSessionTopics } = await import("@/lib/sessions");

    const topicsSummary = parseSessionTopics(session.topicsJson)
      .map((t) => `- ${t.title}: ${t.easyExplanation}`)
      .join("\n");

    const sourceMaterial = session.transcript.trim()
      ? session.transcript.slice(0, 20000)
      : topicsSummary;

    if (!sourceMaterial.trim()) {
      return {
        success: false,
        error: "Se necesita transcripción o temas para generar el mini-parcial.",
      };
    }

    const prompt = `Crea un mini-parcial universitario de 5 preguntas de opción múltiple (4 opciones cada una) en español, basado ESTRICTAMENTE en lo dictado en esta clase de "${session.subject.name}" ("${session.title}").

Contenido de la clase:
"""
${sourceMaterial}
"""

Responde ÚNICAMENTE con un array JSON válido:
[
  {
    "question": "Pregunta retadora de parcial",
    "options": ["Opción A", "Opción B", "Opción C", "Opción D"],
    "correctIndex": 0,
    "explanation": "Por qué es correcta según lo que explicó el profesor",
    "conceptLabel": "Concepto evaluado (corto)"
  }
]`;

    const raw = await generateContentResilient(prompt);
    const questions = parseSessionQuizJson(raw);
    if (questions.length === 0) {
      return { success: false, error: "No se pudieron generar preguntas válidas. Intenta de nuevo." };
    }
    return { success: true, data: questions };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function logSessionExamMistakeAction(
  sessionId: string,
  mistake: {
    conceptLabel: string;
    whatIAnswered: string;
    correctAnswer: string;
    whyWrong: string;
  },
  explicitUserId?: string
): Promise<ActionResponse<{ id: string }>> {
  try {
    const session = await resolveOwnedClassSession(sessionId, explicitUserId);
    if (!session) return { success: false, error: "Sesión no encontrada." };

    const created = await prisma.errorLog.create({
      data: {
        userId: session.userId || session.subject.userId || null,
        subjectId: session.subjectId,
        noteId: session.sourceNoteId || null,
        conceptLabel: mistake.conceptLabel.trim().slice(0, 120) || session.title,
        whatIAnswered: mistake.whatIAnswered.trim(),
        correctAnswer: mistake.correctAnswer.trim(),
        whyWrong: mistake.whyWrong.trim(),
      },
      select: { id: true },
    });

    safeRevalidate(`/subjects/${session.subjectId}`);
    return { success: true, data: { id: created.id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function askSessionsCopilotAction(
  input: { question: string; sessionId?: string; subjectId?: string },
  explicitUserId?: string
): Promise<
  ActionResponse<{
    answer: string;
    sources: Array<{ sessionId: string; title: string; subjectName: string; date: string }>;
  }>
> {
  try {
    const q = input.question.trim();
    if (!q) return { success: false, error: "Escribe una pregunta sobre tus clases." };

    const userId = await resolveActionUserId(explicitUserId);
    const { generateContentResilient } = await import("@/lib/gemini");

    let sessionsToSearch = [];
    if (input.sessionId) {
      const single = await resolveOwnedClassSession(input.sessionId, explicitUserId);
      if (!single) return { success: false, error: "Sesión no encontrada." };
      sessionsToSearch = [single];
    } else {
      const all = await prisma.classSession.findMany({
        where: {
          ...(userId ? { subject: { userId } } : {}),
          ...(input.subjectId && input.subjectId !== "ALL"
            ? { subjectId: input.subjectId }
            : {}),
        },
        orderBy: { date: "desc" },
        take: 25,
        include: {
          subject: { select: { id: true, userId: true, name: true, emoji: true } },
        },
      });
      const terms = q
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 3);
      sessionsToSearch = all
        .map((s) => {
          const hay = `${s.title} ${s.transcript} ${s.topicsJson} ${s.glossaryJson}`.toLowerCase();
          const score = terms.reduce((acc, t) => acc + (hay.includes(t) ? 1 : 0), 0);
          return { s, score };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 6)
        .map((x) => x.s);
    }

    if (sessionsToSearch.length === 0) {
      return { success: false, error: "No tienes sesiones registradas para consultar." };
    }

    const contextText = sessionsToSearch
      .map((s) => {
        const dateStr = new Date(s.date).toLocaleDateString("es-CO", {
          day: "numeric",
          month: "short",
          year: "numeric",
        });
        return `--- SESIÓN: "${s.title}" | Materia: ${s.subject.name} | Fecha: ${dateStr} ---\n${s.transcript.slice(0, input.sessionId ? 24000 : 4500)}`;
      })
      .join("\n\n");

    const prompt = `Eres el Copiloto de Clases de MisApuntesU. Responde en español claro y universitario basándote en las transcripciones de clase adjuntas.
Cuando respondas, cita explícitamente de qué clase/fecha (y minuto aproximado si aparece) proviene la información.

Pregunta del estudiante:
"${q}"

Clases disponibles:
${contextText}`;

    const answer = await generateContentResilient(prompt);
    const sources = sessionsToSearch.map((s) => ({
      sessionId: s.id,
      title: s.title,
      subjectName: `${s.subject.emoji} ${s.subject.name}`,
      date: new Date(s.date).toISOString(),
    }));

    return { success: true, data: { answer, sources } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

// ============================================================================
// 11. ESTUDIO INDEPENDIENTE DE FLASHCARDS (MAZOS, COLORES PASTEL Y SM-2)
// ============================================================================

async function validateOptionalSubjectOwnership(
  subjectId: string | null | undefined,
  userId: string | null
): Promise<string | null> {
  if (!subjectId) return null;
  const subject = await prisma.subject.findFirst({
    where: userId ? { id: subjectId, userId } : { id: subjectId },
    select: { id: true },
  });
  if (!subject) {
    throw new Error("Materia no encontrada o sin permiso.");
  }
  return subject.id;
}

async function validateOptionalDeckOwnership(
  deckId: string | null | undefined,
  userId: string | null
): Promise<string | null> {
  if (!deckId) return null;
  const deck = await prisma.flashcardDeck.findFirst({
    where: userId ? { id: deckId, userId } : { id: deckId },
    select: { id: true },
  });
  if (!deck) {
    throw new Error("Mazo no encontrado o sin permiso.");
  }
  return deck.id;
}

export async function createFlashcardDeckAction(
  rawData: unknown,
  explicitUserId?: string
) {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const validated = flashcardDeckSchema.parse(rawData);
    const subjectId = await validateOptionalSubjectOwnership(validated.subjectId, userId);

    const deck = await prisma.flashcardDeck.create({
      data: {
        userId,
        subjectId,
        title: validated.title,
        description: validated.description?.trim() || null,
        emoji: validated.emoji,
        color: validated.color,
      },
      include: {
        subject: { select: { id: true, name: true, emoji: true, color: true } },
        _count: { select: { cards: true } },
      },
    });

    safeRevalidate("/flashcards");
    safeRevalidate("/");
    return { success: true as const, data: deck };
  } catch (err: unknown) {
    return { success: false as const, error: (err as Error).message };
  }
}

export async function updateFlashcardDeckAction(
  deckId: string,
  rawData: unknown,
  explicitUserId?: string
) {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const existing = await prisma.flashcardDeck.findUnique({
      where: { id: deckId },
      select: { id: true, userId: true },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false as const, error: "Mazo no encontrado o sin permiso." };
    }

    const validated = flashcardDeckUpdateSchema.parse(rawData);
    const subjectId =
      validated.subjectId !== undefined
        ? await validateOptionalSubjectOwnership(validated.subjectId, userId)
        : undefined;

    const updated = await prisma.flashcardDeck.update({
      where: { id: deckId },
      data: {
        ...(validated.title !== undefined ? { title: validated.title } : {}),
        ...(validated.description !== undefined
          ? { description: validated.description?.trim() || null }
          : {}),
        ...(validated.emoji !== undefined ? { emoji: validated.emoji } : {}),
        ...(validated.color !== undefined ? { color: validated.color } : {}),
        ...(subjectId !== undefined ? { subjectId } : {}),
      },
      include: {
        subject: { select: { id: true, name: true, emoji: true, color: true } },
        _count: { select: { cards: true } },
      },
    });

    safeRevalidate("/flashcards");
    safeRevalidate("/");
    return { success: true as const, data: updated };
  } catch (err: unknown) {
    return { success: false as const, error: (err as Error).message };
  }
}

export async function deleteFlashcardDeckAction(
  deckId: string,
  options?: { deleteCards?: boolean },
  explicitUserId?: string
) {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const existing = await prisma.flashcardDeck.findUnique({
      where: { id: deckId },
      select: { id: true, userId: true },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false as const, error: "Mazo no encontrado o sin permiso." };
    }

    if (options?.deleteCards) {
      await prisma.flashcardItem.deleteMany({
        where: { deckId, ...(userId ? { userId } : {}) },
      });
    }

    await prisma.flashcardDeck.delete({ where: { id: deckId } });
    safeRevalidate("/flashcards");
    safeRevalidate("/");
    return { success: true as const, data: true };
  } catch (err: unknown) {
    return { success: false as const, error: (err as Error).message };
  }
}

export async function createFlashcardItemAction(
  rawData: unknown,
  explicitUserId?: string
) {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const validated = flashcardItemSchema.parse(rawData);
    const subjectId = await validateOptionalSubjectOwnership(validated.subjectId, userId);
    const deckId = await validateOptionalDeckOwnership(validated.deckId, userId);

    const card = await prisma.flashcardItem.create({
      data: {
        userId,
        subjectId,
        deckId,
        front: validated.front,
        back: validated.back,
        hint: validated.hint?.trim() || null,
        color: validated.color,
        backgroundStyle: validated.backgroundStyle,
        backgroundImageUrl: sanitizeBackgroundImageUrl(validated.backgroundImageUrl),
        tagsJson: serializeFlashcardTags(validated.tags || []),
        isFavorite: Boolean(validated.isFavorite),
        nextReviewDate: getLocalIsoDate(),
      },
      include: {
        subject: { select: { id: true, name: true, emoji: true, color: true } },
        deck: { select: { id: true, title: true, emoji: true, color: true } },
      },
    });

    safeRevalidate("/flashcards");
    safeRevalidate("/");
    return { success: true as const, data: card };
  } catch (err: unknown) {
    return { success: false as const, error: (err as Error).message };
  }
}

export async function updateFlashcardItemAction(
  cardId: string,
  rawData: unknown,
  explicitUserId?: string
) {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const existing = await prisma.flashcardItem.findUnique({
      where: { id: cardId },
      select: { id: true, userId: true },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false as const, error: "Tarjeta no encontrada o sin permiso." };
    }

    const validated = flashcardItemUpdateSchema.parse(rawData);
    const subjectId =
      validated.subjectId !== undefined
        ? await validateOptionalSubjectOwnership(validated.subjectId, userId)
        : undefined;
    const deckId =
      validated.deckId !== undefined
        ? await validateOptionalDeckOwnership(validated.deckId, userId)
        : undefined;

    const updated = await prisma.flashcardItem.update({
      where: { id: cardId },
      data: {
        ...(validated.front !== undefined ? { front: validated.front } : {}),
        ...(validated.back !== undefined ? { back: validated.back } : {}),
        ...(validated.hint !== undefined ? { hint: validated.hint?.trim() || null } : {}),
        ...(validated.color !== undefined ? { color: validated.color } : {}),
        ...(validated.backgroundStyle !== undefined
          ? { backgroundStyle: validated.backgroundStyle }
          : {}),
        ...(validated.backgroundImageUrl !== undefined
          ? { backgroundImageUrl: sanitizeBackgroundImageUrl(validated.backgroundImageUrl) }
          : {}),
        ...(subjectId !== undefined ? { subjectId } : {}),
        ...(deckId !== undefined ? { deckId } : {}),
        ...(validated.tags !== undefined
          ? { tagsJson: serializeFlashcardTags(validated.tags) }
          : {}),
        ...(validated.isFavorite !== undefined ? { isFavorite: validated.isFavorite } : {}),
      },
      include: {
        subject: { select: { id: true, name: true, emoji: true, color: true } },
        deck: { select: { id: true, title: true, emoji: true, color: true } },
      },
    });

    safeRevalidate("/flashcards");
    safeRevalidate("/");
    return { success: true as const, data: updated };
  } catch (err: unknown) {
    return { success: false as const, error: (err as Error).message };
  }
}

export async function deleteFlashcardItemAction(
  cardId: string,
  explicitUserId?: string
) {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const existing = await prisma.flashcardItem.findUnique({
      where: { id: cardId },
      select: { id: true, userId: true },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false as const, error: "Tarjeta no encontrada o sin permiso." };
    }

    await prisma.flashcardItem.delete({ where: { id: cardId } });
    safeRevalidate("/flashcards");
    safeRevalidate("/");
    return { success: true as const, data: true };
  } catch (err: unknown) {
    return { success: false as const, error: (err as Error).message };
  }
}

export async function duplicateFlashcardItemAction(
  cardId: string,
  explicitUserId?: string
) {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const existing = await prisma.flashcardItem.findUnique({
      where: { id: cardId },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false as const, error: "Tarjeta no encontrada o sin permiso." };
    }

    const copy = await prisma.flashcardItem.create({
      data: {
        userId: existing.userId,
        subjectId: existing.subjectId,
        deckId: existing.deckId,
        front: existing.front,
        back: existing.back,
        hint: existing.hint,
        color: existing.color,
        backgroundStyle: existing.backgroundStyle,
        backgroundImageUrl: existing.backgroundImageUrl,
        tagsJson: existing.tagsJson,
        isFavorite: existing.isFavorite,
        nextReviewDate: getLocalIsoDate(),
      },
      include: {
        subject: { select: { id: true, name: true, emoji: true, color: true } },
        deck: { select: { id: true, title: true, emoji: true, color: true } },
      },
    });

    safeRevalidate("/flashcards");
    safeRevalidate("/");
    return { success: true as const, data: copy };
  } catch (err: unknown) {
    return { success: false as const, error: (err as Error).message };
  }
}

export async function toggleFlashcardFavoriteAction(
  cardId: string,
  explicitUserId?: string
) {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const existing = await prisma.flashcardItem.findUnique({
      where: { id: cardId },
      select: { id: true, userId: true, isFavorite: true },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false as const, error: "Tarjeta no encontrada o sin permiso." };
    }

    const updated = await prisma.flashcardItem.update({
      where: { id: cardId },
      data: { isFavorite: !existing.isFavorite },
      include: {
        subject: { select: { id: true, name: true, emoji: true, color: true } },
        deck: { select: { id: true, title: true, emoji: true, color: true } },
      },
    });

    safeRevalidate("/flashcards");
    return { success: true as const, data: updated };
  } catch (err: unknown) {
    return { success: false as const, error: (err as Error).message };
  }
}

export async function reviewFlashcardItemAction(
  cardId: string,
  ratingRaw: unknown,
  explicitUserId?: string
) {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const rating = flashcardReviewRatingSchema.parse(ratingRaw);
    const existing = await prisma.flashcardItem.findUnique({
      where: { id: cardId },
    });
    if (!existing || (userId && existing.userId !== userId)) {
      return { success: false as const, error: "Tarjeta no encontrada o sin permiso." };
    }

    const next = computeNextReview(
      {
        easeFactor: existing.easeFactor,
        intervalDays: existing.intervalDays,
        repetitions: existing.repetitions,
      },
      rating,
      getLocalIsoDate()
    );

    const updated = await prisma.flashcardItem.update({
      where: { id: cardId },
      data: {
        easeFactor: next.easeFactor,
        intervalDays: next.intervalDays,
        repetitions: next.repetitions,
        nextReviewDate: next.nextReviewDate,
        mastered: next.mastered,
        lastReviewedAt: new Date(),
      },
      include: {
        subject: { select: { id: true, name: true, emoji: true, color: true } },
        deck: { select: { id: true, title: true, emoji: true, color: true } },
      },
    });

    safeRevalidate("/flashcards");
    safeRevalidate("/");
    return { success: true as const, data: updated };
  } catch (err: unknown) {
    return { success: false as const, error: (err as Error).message };
  }
}

export async function generateFlashcardsWithAIAction(
  input: {
    topic: string;
    contextText?: string;
    subjectId?: string | null;
    deckId?: string | null;
    color?: string;
    count?: number;
  },
  explicitUserId?: string
) {
  try {
    const userId = await resolveActionUserId(explicitUserId);
    const topic = String(input.topic || "").trim();
    if (!topic) {
      return { success: false as const, error: "Escribe un tema para generar las flashcards." };
    }

    const subjectId = await validateOptionalSubjectOwnership(
      input.subjectId?.trim() || null,
      userId
    );
    const deckId = await validateOptionalDeckOwnership(
      input.deckId?.trim() || null,
      userId
    );

    let subjectName: string | undefined;
    if (subjectId) {
      const s = await prisma.subject.findUnique({
        where: { id: subjectId },
        select: { name: true },
      });
      subjectName = s?.name;
    }

    const preferredColor =
      input.color && input.color !== "auto"
        ? flashcardPastelColorSchema.parse(input.color)
        : "auto";

    const aiResult = await generateStudyFlashcardsAI({
      topic,
      contextText: input.contextText,
      count: input.count || 6,
      preferredColor,
      subjectName,
    });

    const todayIso = getLocalIsoDate();
    const created = await Promise.all(
      aiResult.cards.map((c) =>
        prisma.flashcardItem.create({
          data: {
            userId,
            subjectId,
            deckId,
            front: c.front,
            back: c.back,
            hint: c.hint || null,
            color: c.color,
            tagsJson: serializeFlashcardTags(c.tags),
            nextReviewDate: todayIso,
          },
          include: {
            subject: { select: { id: true, name: true, emoji: true, color: true } },
            deck: { select: { id: true, title: true, emoji: true, color: true } },
          },
        })
      )
    );

    safeRevalidate("/flashcards");
    safeRevalidate("/");
    return {
      success: true as const,
      data: {
        cards: created,
        usedAI: aiResult.usedAI,
      },
    };
  } catch (err: unknown) {
    return { success: false as const, error: (err as Error).message };
  }
}
