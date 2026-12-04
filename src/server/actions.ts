"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  buildMergedTagsJson,
  combineNoteFieldsForLinks,
  parseTagsJson,
} from "@/lib/note-links";
import { isHtmlContent, sanitizeRichHtml } from "@/lib/rich-text";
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
  courseBookSchema,
  updateCourseBookCustomizationSchema,
  updateBookPageSchema,
  loginSchema,
  registerSchema,
  NotionBlock,
} from "@/lib/validations";
import {
  getCurrentUser,
  hashPassword,
  verifyPassword,
  createUserSession,
  destroyCurrentSession,
  claimOrphanAcademicDataForFirstUser,
  AuthenticatedUser,
} from "@/lib/auth";
import {
  SpacedFlashcard,
  SpacedOutcome,
  applySpacedRepetitionResult,
  getTodayIsoDate,
  normalizeFlashcard,
} from "@/lib/spaced-repetition";
import { searchSpotlight } from "./queries";
import {
  generateDailyBriefingAI,
  generateFlashcardsAI,
  structureCornellAI,
  evaluateFeynmanAI,
  chatWithCopilotAI,
  checkAndGenerateSmartAlerts,
  organizeLiveClassAI,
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
              : validated.freeContent,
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

    safeRevalidate("/");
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
    const task = await prisma.taskAssignment.update({
      where: { id },
      data: { isCompleted },
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${task.subjectId}`);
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

export async function generateFlashcardsAction(noteId: string): Promise<
  ActionResponse<SpacedFlashcard[]>
> {
  try {
    const note = await prisma.notePage.findUnique({ where: { id: noteId } });
    if (!note) throw new Error("Apunte no encontrado");

    const rawContent = note.freeContent || note.cornellCues || note.feynmanSimple || note.title;
    if (!rawContent.trim()) {
      throw new Error("El apunte debe tener algún contenido escrito para que Gemini pueda generar preguntas.");
    }

    const rawNewCards = await generateFlashcardsAI(note.title, rawContent);
    const newCards = rawNewCards.map((c) => normalizeFlashcard(c));

    // Guardar en la base de datos
    let existingCards: SpacedFlashcard[] = [];
    try {
      const parsed = JSON.parse(note.flashcardsJson || "[]");
      existingCards = Array.isArray(parsed) ? parsed.map((c) => normalizeFlashcard(c)) : [];
    } catch {}

    const updated = [...existingCards, ...newCards];
    await prisma.notePage.update({
      where: { id: noteId },
      data: {
        flashcardsJson: JSON.stringify(updated),
        studyMethod: "ACTIVE_RECALL", // Cambiar a la vista de active recall
      },
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${note.subjectId}/notes/${note.id}`);
    return { success: true, data: updated };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function reviewFlashcardAction(
  noteId: string,
  cardId: string,
  outcome: SpacedOutcome
): Promise<ActionResponse<SpacedFlashcard>> {
  try {
    const user = await getCurrentUser();
    const note = await prisma.notePage.findUnique({
      where: { id: noteId },
      include: { subject: { select: { id: true, userId: true } } },
    });

    if (!note || (user && note.subject.userId && note.subject.userId !== user.id)) {
      return { success: false, error: "Apunte no encontrado." };
    }

    let cards: SpacedFlashcard[] = [];
    try {
      const parsed = JSON.parse(note.flashcardsJson || "[]");
      cards = Array.isArray(parsed) ? parsed.map((c) => normalizeFlashcard(c)) : [];
    } catch {
      cards = [];
    }

    let updatedCard: SpacedFlashcard | null = null;
    const nextCards = cards.map((card) => {
      if (card.id !== cardId) return card;
      updatedCard = applySpacedRepetitionResult(card, outcome);
      return updatedCard;
    });

    if (!updatedCard) {
      return { success: false, error: "Tarjeta no encontrada." };
    }

    await prisma.notePage.update({
      where: { id: note.id },
      data: { flashcardsJson: JSON.stringify(nextCards) },
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${note.subjectId}`);
    safeRevalidate(`/subjects/${note.subjectId}/notes/${note.id}`);
    return { success: true, data: updatedCard };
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
// 8. MIS CURSOS / BIBLIOTECA DE LIBROS (COURSEBOOKS)
// ============================================================================

export async function createCourseBookAction(
  rawInput: unknown
): Promise<ActionResponse<{ id: string; title: string }>> {
  try {
    const validated = courseBookSchema.parse(rawInput);
    const user = await getCurrentUser();

    const book = await prisma.courseBook.create({
      data: {
        userId: user?.id ?? null,
        title: validated.title,
        subtitle: validated.subtitle || null,
        description: validated.description || null,
        category: validated.category || "General",
        subjectId: validated.subjectId || null,
        coverColor: validated.coverColor || "#007AFF",
        coverGradient: validated.coverGradient || "from-blue-600 via-indigo-600 to-purple-700",
        coverIcon: validated.coverIcon || "📖",
        coverStyle: validated.coverStyle || "editorial",
        paperTexture: validated.paperTexture || "blank",
        fontFamily: validated.fontFamily || "sans",
        fontSize: validated.fontSize || "base",
        lineHeight: validated.lineHeight || "relaxed",
        pageLayout: validated.pageLayout || "spread",
        pageMargins: validated.pageMargins || "normal",
        pages: {
          create: {
            pageNumber: 1,
            title: "Capítulo 1: Introducción",
            blocksJson: JSON.stringify([
              {
                id: "b_" + Date.now() + "_1",
                type: "h1",
                content: validated.title,
              },
              {
                id: "b_" + Date.now() + "_2",
                type: "paragraph",
                content:
                  validated.description ||
                  "Bienvenido a este libro. Puedes editar el contenido bloque por bloque con formato enriquecido y hojear las páginas con animación 3D.",
              },
              {
                id: "b_" + Date.now() + "_3",
                type: "callout",
                content:
                  "Tip Pro: Escribe / para insertar encabezados, listas, código o notas destacadas. En pantallas grandes puedes cambiar a modo libro abierto a 2 páginas.",
                calloutIcon: "💡",
                calloutColor: "blue",
              },
            ]),
          },
        },
      },
      select: { id: true, title: true },
    });

    safeRevalidate("/books");
    return { success: true, data: book };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateCourseBookCustomizationAction(
  bookId: string,
  rawInput: unknown
): Promise<ActionResponse<boolean>> {
  try {
    const validated = updateCourseBookCustomizationSchema.parse(rawInput);

    await prisma.courseBook.update({
      where: { id: bookId },
      data: validated,
    });

    safeRevalidate("/books");
    safeRevalidate(`/books/${bookId}`);
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteCourseBookAction(
  bookId: string
): Promise<ActionResponse<{ id: string }>> {
  try {
    await prisma.courseBook.delete({
      where: { id: bookId },
    });

    safeRevalidate("/books");
    return { success: true, data: { id: bookId } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function createBookPageAction(
  bookId: string,
  insertAfterPageNumber?: number
): Promise<ActionResponse<{ id: string; pageNumber: number }>> {
  try {
    const existingPages = await prisma.courseBookPage.findMany({
      where: { bookId },
      orderBy: { pageNumber: "asc" },
      select: { id: true, pageNumber: true },
    });

    let targetPageNumber = 1;

    if (insertAfterPageNumber !== undefined && insertAfterPageNumber > 0) {
      targetPageNumber = insertAfterPageNumber + 1;
      // Desplazar páginas posteriores
      for (const p of existingPages) {
        if (p.pageNumber >= targetPageNumber) {
          await prisma.courseBookPage.update({
            where: { id: p.id },
            data: { pageNumber: p.pageNumber + 1 },
          });
        }
      }
    } else {
      const maxPage = existingPages.reduce((max, p) => Math.max(max, p.pageNumber), 0);
      targetPageNumber = maxPage + 1;
    }

    const defaultBlocks: NotionBlock[] = [
      {
        id: "b_" + Date.now() + "_1",
        type: "h2",
        content: `Página ${targetPageNumber}`,
      },
      {
        id: "b_" + Date.now() + "_2",
        type: "paragraph",
        content: "",
      },
    ];

    const newPage = await prisma.courseBookPage.create({
      data: {
        bookId,
        pageNumber: targetPageNumber,
        title: `Página ${targetPageNumber}`,
        blocksJson: JSON.stringify(defaultBlocks),
      },
      select: { id: true, pageNumber: true },
    });

    // Tocar fecha de actualización del libro
    await prisma.courseBook.update({
      where: { id: bookId },
      data: { updatedAt: new Date() },
    });

    safeRevalidate(`/books/${bookId}`);
    return { success: true, data: newPage };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateBookPageBlocksAction(
  pageId: string,
  rawInput: unknown
): Promise<ActionResponse<boolean>> {
  try {
    const validated = updateBookPageSchema.parse(rawInput);

    const dataToUpdate: Record<string, unknown> = {};

    if (validated.title !== undefined) {
      dataToUpdate.title = validated.title;
    }
    if (validated.isBookmarked !== undefined) {
      dataToUpdate.isBookmarked = validated.isBookmarked;
    }
    if (validated.blocks !== undefined) {
      dataToUpdate.blocksJson = JSON.stringify(validated.blocks);
    } else if (validated.blocksJson !== undefined) {
      dataToUpdate.blocksJson = validated.blocksJson;
    }

    const updated = await prisma.courseBookPage.update({
      where: { id: pageId },
      data: dataToUpdate,
      select: { bookId: true },
    });

    await prisma.courseBook.update({
      where: { id: updated.bookId },
      data: { updatedAt: new Date() },
    });

    // Guardado silencioso sin revalidación de ruta para no reiniciar el árbol ni robar foco al escribir
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function togglePageBookmarkAction(
  pageId: string
): Promise<ActionResponse<{ isBookmarked: boolean }>> {
  try {
    const page = await prisma.courseBookPage.findUnique({
      where: { id: pageId },
      select: { isBookmarked: true, bookId: true },
    });
    if (!page) throw new Error("Página no encontrada");

    const newStatus = !page.isBookmarked;
    await prisma.courseBookPage.update({
      where: { id: pageId },
      data: { isBookmarked: newStatus },
    });

    safeRevalidate(`/books/${page.bookId}`);
    return { success: true, data: { isBookmarked: newStatus } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteBookPageAction(
  pageId: string
): Promise<ActionResponse<boolean>> {
  try {
    const page = await prisma.courseBookPage.findUnique({
      where: { id: pageId },
      select: { bookId: true },
    });
    if (!page) throw new Error("Página no encontrada");

    const totalPages = await prisma.courseBookPage.count({
      where: { bookId: page.bookId },
    });

    if (totalPages <= 1) {
      throw new Error("El libro debe contener al menos una página.");
    }

    await prisma.courseBookPage.delete({
      where: { id: pageId },
    });

    // Reordenar páginas restantes (1..N)
    const remaining = await prisma.courseBookPage.findMany({
      where: { bookId: page.bookId },
      orderBy: { pageNumber: "asc" },
      select: { id: true },
    });

    for (let i = 0; i < remaining.length; i++) {
      await prisma.courseBookPage.update({
        where: { id: remaining[i].id },
        data: { pageNumber: i + 1 },
      });
    }

    safeRevalidate(`/books/${page.bookId}`);
    return { success: true, data: true };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function generateCourseBookStructureAIAction(
  bookId: string,
  topic: string
): Promise<ActionResponse<{ pagesCreated: number }>> {
  try {
    const book = await prisma.courseBook.findUnique({ where: { id: bookId } });
    if (!book) throw new Error("Libro no encontrado");

    let outline: Array<{ title: string; summary: string }> = [];

    try {
      const { generateContentResilient } = await import("@/lib/gemini");
      const prompt = `
Actúa como un autor editorial y profesor universitario estructurando un libro o curso titulado "${book.title}".
Tema o enfoque específico: "${topic || book.description || book.title}".

Genera exactamente 5 capítulos/páginas estructuradas para el libro.
Responde ÚNICAMENTE en JSON válido con este formato:
[
  { "title": "Capítulo 1: ...", "summary": "Explicación breve de lo que se cubre..." }
]
`;
      const resText = (await generateContentResilient(prompt)).trim();
      const cleaned = resText.replace(/^```json/i, "").replace(/^```/, "").replace(/```$/, "").trim();
      outline = JSON.parse(cleaned);
    } catch {
      // Fallback limpio sin IA
      outline = [
        { title: "Módulo 1: Fundamentos y Conceptos Clave", summary: "Introducción y bases teóricas de " + (topic || book.title) },
        { title: "Módulo 2: Arquitectura y Componentes", summary: "Estructura principal y funcionamiento" },
        { title: "Módulo 3: Práctica y Casos de Uso", summary: "Ejemplos aplicados paso a paso" },
        { title: "Módulo 4: Errores Comunes y Buenas Prácticas", summary: "Optimización y prevención de fallos" },
        { title: "Módulo 5: Proyecto Final y Conclusiones", summary: "Consolidación de todo lo aprendido" },
      ];
    }

    const currentPagesCount = await prisma.courseBookPage.count({ where: { bookId } });

    for (let i = 0; i < outline.length; i++) {
      const pageNum = currentPagesCount + i + 1;
      const item = outline[i];
      const blocks: NotionBlock[] = [
        { id: "b_" + Date.now() + "_" + i + "_1", type: "h1", content: item.title },
        { id: "b_" + Date.now() + "_" + i + "_2", type: "paragraph", content: item.summary },
        { id: "b_" + Date.now() + "_" + i + "_3", type: "callout", content: "Objetivo de aprendizaje: Dominar los principios de esta sección.", calloutIcon: "🎯", calloutColor: "purple" },
        { id: "b_" + Date.now() + "_" + i + "_4", type: "paragraph", content: "" },
      ];

      await prisma.courseBookPage.create({
        data: {
          bookId,
          pageNumber: pageNum,
          title: item.title,
          blocksJson: JSON.stringify(blocks),
        },
      });
    }

    safeRevalidate(`/books/${bookId}`);
    return { success: true, data: { pagesCreated: outline.length } };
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
    const dateLabel = now.toLocaleDateString("es-ES", {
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
  noteId: string,
  targetBookId?: string
): Promise<
  ActionResponse<{
    noteId: string;
    subjectId: string;
    flashcardsCount: number;
    usedAI: boolean;
    exportedBookId?: string;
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

    let exportedBookId: string | undefined;
    if (targetBookId) {
      const book = await prisma.courseBook.findUnique({
        where: { id: targetBookId },
        select: { id: true, userId: true },
      });

      if (book && (!user || !book.userId || book.userId === user.id)) {
        const currentCount = await prisma.courseBookPage.count({ where: { bookId: book.id } });
        const ts = Date.now();
        const bodyLines = organized.cleanNotes
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean);

        const blocks: NotionBlock[] = [
          { id: `b_${ts}_h1`, type: "h1", content: note.title },
          {
            id: `b_${ts}_sum`,
            type: "callout",
            content: organized.cornellSummary,
            calloutIcon: "✨",
            calloutColor: "blue",
          },
          ...bodyLines.slice(0, 18).map((line, i) => ({
            id: `b_${ts}_l_${i}`,
            type: (line.startsWith("- ") || line.startsWith("* ") ? "bullet" : "paragraph") as NotionBlock["type"],
            content: line.replace(/^[-*]\s+/, ""),
          })),
        ];

        await prisma.courseBookPage.create({
          data: {
            bookId: book.id,
            pageNumber: currentCount + 1,
            title: note.title,
            blocksJson: JSON.stringify(blocks),
          },
        });

        exportedBookId = book.id;
        safeRevalidate(`/books/${book.id}`);
      }
    }

    safeRevalidate(`/subjects/${note.subjectId}`);
    safeRevalidate(`/subjects/${note.subjectId}/notes/${note.id}`);

    return {
      success: true,
      data: {
        noteId: note.id,
        subjectId: note.subjectId,
        flashcardsCount: organized.flashcards.length,
        usedAI: organized.usedAI,
        exportedBookId,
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
// 12. TARJETAS DE ESTUDIO INDEPENDIENTES POR MATERIA (100% MANUALES)
// ============================================================================

export async function createFlashcardAction(input: {
  subjectId: string;
  noteId?: string | null;
  topic?: string;
  question: string;
  answer: string;
}): Promise<
  ActionResponse<{
    id: string;
    subjectId: string;
    noteId: string | null;
    topic: string | null;
    question: string;
    answer: string;
    proximaFechaRepaso: string;
    intervaloEnDias: number;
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

    const question = input.question.trim();
    const answer = input.answer.trim();
    if (!question || !answer) {
      return { success: false, error: "La pregunta y la respuesta son obligatorias." };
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

    const todayIso = getTodayIsoDate();
    const created = await prisma.flashcard.create({
      data: {
        userId: user?.id ?? subject.userId ?? null,
        subjectId: subject.id,
        noteId: validNoteId,
        topic: input.topic?.trim() || null,
        question,
        answer,
        proximaFechaRepaso: todayIso,
        intervaloEnDias: 1,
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
        topic: created.topic,
        question: created.question,
        answer: created.answer,
        proximaFechaRepaso: created.proximaFechaRepaso,
        intervaloEnDias: created.intervaloEnDias,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function updateFlashcardAction(
  id: string,
  input: {
    topic?: string | null;
    noteId?: string | null;
    question?: string;
    answer?: string;
  }
): Promise<ActionResponse<{ id: string }>> {
  try {
    const user = await getCurrentUser();
    const existing = await prisma.flashcard.findUnique({
      where: { id },
      include: { subject: { select: { id: true, userId: true } } },
    });

    if (!existing || (user && existing.subject.userId && existing.subject.userId !== user.id)) {
      return { success: false, error: "Tarjeta no encontrada." };
    }

    let nextNoteId: string | null | undefined = undefined;
    if (input.noteId !== undefined) {
      if (!input.noteId) {
        nextNoteId = null;
      } else {
        const note = await prisma.notePage.findUnique({
          where: { id: input.noteId },
          select: { id: true, subjectId: true },
        });
        nextNoteId = note && note.subjectId === existing.subjectId ? note.id : null;
      }
    }

    await prisma.flashcard.update({
      where: { id },
      data: {
        ...(input.topic !== undefined ? { topic: input.topic?.trim() || null } : {}),
        ...(nextNoteId !== undefined ? { noteId: nextNoteId } : {}),
        ...(input.question !== undefined ? { question: input.question.trim() } : {}),
        ...(input.answer !== undefined ? { answer: input.answer.trim() } : {}),
      },
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${existing.subjectId}`);

    return { success: true, data: { id } };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function deleteFlashcardAction(id: string): Promise<ActionResponse<null>> {
  try {
    const user = await getCurrentUser();
    const existing = await prisma.flashcard.findUnique({
      where: { id },
      include: { subject: { select: { id: true, userId: true } } },
    });

    if (!existing || (user && existing.subject.userId && existing.subject.userId !== user.id)) {
      return { success: false, error: "Tarjeta no encontrada." };
    }

    await prisma.flashcard.delete({ where: { id } });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${existing.subjectId}`);

    return { success: true, data: null };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

export async function reviewStandaloneFlashcardAction(
  id: string,
  outcome: SpacedOutcome
): Promise<ActionResponse<{ proximaFechaRepaso: string; intervaloEnDias: number }>> {
  try {
    const user = await getCurrentUser();
    const existing = await prisma.flashcard.findUnique({
      where: { id },
      include: { subject: { select: { id: true, userId: true } } },
    });

    if (!existing || (user && existing.subject.userId && existing.subject.userId !== user.id)) {
      return { success: false, error: "Tarjeta no encontrada." };
    }

    const updated = applySpacedRepetitionResult(
      {
        id: existing.id,
        question: existing.question,
        answer: existing.answer,
        learned: existing.intervaloEnDias >= 30,
        proxima_fecha_repaso: existing.proximaFechaRepaso,
        intervalo_en_dias: existing.intervaloEnDias,
      },
      outcome
    );

    await prisma.flashcard.update({
      where: { id },
      data: {
        proximaFechaRepaso: updated.proxima_fecha_repaso,
        intervaloEnDias: updated.intervalo_en_dias,
      },
    });

    safeRevalidate("/");
    safeRevalidate(`/subjects/${existing.subjectId}`);

    return {
      success: true,
      data: {
        proximaFechaRepaso: updated.proxima_fecha_repaso,
        intervaloEnDias: updated.intervalo_en_dias,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}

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
      include: { subject: { select: { id: true, userId: true } } },
    });

    if (!existing || (user && existing.subject.userId && existing.subject.userId !== user.id)) {
      return { success: false, error: "Sesión no encontrada." };
    }

    await prisma.classSession.delete({ where: { id } });

    safeRevalidate("/sessions");
    safeRevalidate(`/subjects/${existing.subjectId}`);
    return { success: true, data: null };
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message };
  }
}
