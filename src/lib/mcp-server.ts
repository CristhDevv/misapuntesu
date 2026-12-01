import { prisma } from "@/lib/prisma";
import { McpAuthContext, McpScope, hasScope } from "@/lib/mcp-auth";
import {
  getTodayOverview,
  getSubjectsList,
  getSubjectDetail,
  getNoteById,
  searchSpotlight,
  getScheduleWeekly,
  getGradesOverview,
  getCourseBooksList,
} from "@/server/queries";
import {
  buildMergedTagsJson,
  combineNoteFieldsForLinks,
  parseTagsJson,
} from "@/lib/note-links";
import {
  applySpacedRepetitionResult,
  getTodayIsoDate,
  normalizeFlashcard,
  SpacedOutcome,
} from "@/lib/spaced-repetition";

interface McpToolDef {
  name: string;
  description: string;
  scope: McpScope;
  inputSchema: Record<string, unknown>;
}

const MCP_TOOLS: McpToolDef[] = [
  {
    name: "get_today_overview",
    description: "Obtiene el resumen de hoy del estudiante: horario, tarjetas pendientes, próximos parciales y errores de repaso.",
    scope: "read",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_subjects",
    description: "Lista todas las materias del estudiante.",
    scope: "read",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_subject_detail",
    description: "Obtiene el detalle de una materia (apuntes, parciales, cortes de notas y bitácora Mis errores).",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: { subjectId: { type: "string" } },
      required: ["subjectId"],
    },
  },
  {
    name: "get_note",
    description: "Obtiene un apunte completo por ID, incluyendo sus tarjetas, etiquetas y backlinks (Mencionado en).",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: { noteId: { type: "string" } },
      required: ["noteId"],
    },
  },
  {
    name: "search_spotlight",
    description: "Busca en materias, apuntes, #etiquetas, tareas, libros y Mis errores.",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
  {
    name: "list_schedule",
    description: "Lista el horario semanal (clases, hábitos y estudio externo) del estudiante.",
    scope: "read",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_grades_overview",
    description: "Calcula promedios acumulados y nota necesaria para aprobar cada materia.",
    scope: "read",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_error_logs",
    description: "Lista los errores registrados en Mis errores (opcionalmente filtrado por materia).",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: { subjectId: { type: "string" } },
    },
  },
  {
    name: "list_tasks",
    description: "Lista las entregas y parciales del estudiante (con hora límite, descripción, recursos y apunte guía).",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        includeCompleted: { type: "boolean" },
      },
    },
  },
  {
    name: "get_task",
    description: "Obtiene el detalle completo de una entrega/parcial por ID, incluyendo recursos y su apunte guía vinculado.",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: { taskId: { type: "string" } },
      required: ["taskId"],
    },
  },
  {
    name: "list_books",
    description: "Lista los libros y cursos propios del estudiante.",
    scope: "read",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "create_subject",
    description: "Crea una nueva materia para el estudiante.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        emoji: { type: "string" },
        color: { type: "string" },
        teacherName: { type: "string" },
        defaultRoom: { type: "string" },
      },
      required: ["name"],
    },
  },
  {
    name: "create_note",
    description: "Crea un nuevo apunte en una materia del estudiante.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        title: { type: "string" },
        studyMethod: { type: "string", enum: ["FREE", "CORNELL", "FEYNMAN", "ACTIVE_RECALL"] },
        freeContent: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["subjectId", "title"],
    },
  },
  {
    name: "update_note",
    description: "Actualiza título, contenido, método, semáforo, tarjetas o etiquetas de un apunte.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        noteId: { type: "string" },
        title: { type: "string" },
        studyMethod: { type: "string", enum: ["FREE", "CORNELL", "FEYNMAN", "ACTIVE_RECALL"] },
        masteryLevel: { type: "string", enum: ["RED_HARD", "YELLOW_MEDIUM", "GREEN_READY"] },
        freeContent: { type: "string" },
        cornellCues: { type: "string" },
        cornellSummary: { type: "string" },
        feynmanSimple: { type: "string" },
        feynmanGaps: { type: "string" },
        feynmanExample: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["noteId"],
    },
  },
  {
    name: "create_task",
    description: "Crea un parcial, taller, quiz o lectura con fecha, hora límite, descripción, recursos y apunte guía opcional.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        title: { type: "string" },
        type: { type: "string", enum: ["EXAM", "HOMEWORK", "QUIZ", "READING"] },
        dueDate: { type: "string", description: "ISO date string (YYYY-MM-DD)" },
        dueTime: { type: "string", description: "Hora límite HH:mm (ej. 23:59 o 12:00)" },
        description: { type: "string" },
        resources: {
          type: "array",
          items: {
            type: "object",
            properties: { title: { type: "string" }, url: { type: "string" } },
          },
        },
        guideNoteId: { type: "string" },
      },
      required: ["subjectId", "title", "dueDate"],
    },
  },
  {
    name: "update_task",
    description: "Actualiza título, fecha, hora límite, descripción, recursos, apunte guía o estado de una entrega/parcial.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string" },
        title: { type: "string" },
        type: { type: "string", enum: ["EXAM", "HOMEWORK", "QUIZ", "READING"] },
        dueDate: { type: "string", description: "ISO date string (YYYY-MM-DD)" },
        dueTime: { type: "string", description: "Hora límite HH:mm (ej. 23:59 o 12:00)" },
        description: { type: "string" },
        resources: {
          type: "array",
          items: {
            type: "object",
            properties: { title: { type: "string" }, url: { type: "string" } },
          },
        },
        guideNoteId: { type: ["string", "null"] },
        isCompleted: { type: "boolean" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "toggle_task",
    description: "Marca o desmarca una entrega o parcial como completado.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string" },
        isCompleted: { type: "boolean" },
      },
      required: ["taskId", "isCompleted"],
    },
  },
  {
    name: "create_error_log",
    description: "Registra un fallo en la bitácora Mis errores de una materia.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        noteId: { type: "string" },
        conceptLabel: { type: "string" },
        whatIAnswered: { type: "string" },
        correctAnswer: { type: "string" },
        whyWrong: { type: "string" },
      },
      required: ["subjectId", "whatIAnswered", "correctAnswer", "whyWrong"],
    },
  },
  {
    name: "review_flashcard",
    description: "Aplica repaso espaciado (forgot, hesitated, knew) a una tarjeta de un apunte.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        noteId: { type: "string" },
        cardId: { type: "string" },
        outcome: { type: "string", enum: ["forgot", "hesitated", "knew"] },
      },
      required: ["noteId", "cardId", "outcome"],
    },
  },
  {
    name: "save_recall_attempt",
    description: "Guarda un intento de Recuerdo Activo (Probarme) y actualiza el semáforo de dominio.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        noteId: { type: "string" },
        recalledText: { type: "string" },
        outcome: { type: "string", enum: ["GOOD", "REGULAR", "BAD"] },
      },
      required: ["noteId", "recalledText", "outcome"],
    },
  },
  {
    name: "delete_note",
    description: "Elimina un apunte del estudiante.",
    scope: "delete",
    inputSchema: {
      type: "object",
      properties: { noteId: { type: "string" } },
      required: ["noteId"],
    },
  },
  {
    name: "delete_error_log",
    description: "Elimina un registro de Mis errores.",
    scope: "delete",
    inputSchema: {
      type: "object",
      properties: { errorLogId: { type: "string" } },
      required: ["errorLogId"],
    },
  },
  {
    name: "delete_task",
    description: "Elimina una entrega o parcial del estudiante.",
    scope: "delete",
    inputSchema: {
      type: "object",
      properties: { taskId: { type: "string" } },
      required: ["taskId"],
    },
  },
];

async function executeMcpTool(
  name: string,
  args: Record<string, unknown>,
  auth: McpAuthContext
): Promise<unknown> {
  const def = MCP_TOOLS.find((t) => t.name === name);
  if (!def) {
    throw new Error(`Herramienta MCP desconocida: ${name}`);
  }
  if (!hasScope(auth.scopes, def.scope)) {
    throw new Error(`Permiso insuficiente: esta clave requiere scope '${def.scope}'.`);
  }

  switch (name) {
    case "get_today_overview":
      return getTodayOverview(auth.userId);
    case "list_subjects":
      return getSubjectsList(auth.userId);
    case "get_subject_detail":
      return getSubjectDetail(String(args.subjectId), auth.userId);
    case "get_note":
      return getNoteById(String(args.noteId), auth.userId);
    case "search_spotlight":
      return searchSpotlight(String(args.query || ""), auth.userId);
    case "list_schedule":
      return getScheduleWeekly(auth.userId);
    case "get_grades_overview":
      return getGradesOverview(auth.userId);
    case "list_books":
      return getCourseBooksList(auth.userId);

    case "list_error_logs": {
      const subjectId = args.subjectId ? String(args.subjectId) : undefined;
      return prisma.errorLog.findMany({
        where: {
          subject: { userId: auth.userId },
          ...(subjectId ? { subjectId } : {}),
        },
        orderBy: { createdAt: "desc" },
        include: {
          subject: { select: { id: true, name: true, emoji: true } },
          note: { select: { id: true, title: true } },
        },
      });
    }

    case "list_tasks": {
      const subjectId = args.subjectId ? String(args.subjectId) : undefined;
      const includeCompleted = args.includeCompleted !== false;
      return prisma.taskAssignment.findMany({
        where: {
          subject: { userId: auth.userId },
          ...(subjectId ? { subjectId } : {}),
          ...(!includeCompleted ? { isCompleted: false } : {}),
        },
        orderBy: { dueDate: "asc" },
        include: {
          subject: { select: { id: true, name: true, emoji: true } },
          guideNote: {
            select: { id: true, title: true, attachmentsJson: true, studyMethod: true },
          },
        },
      });
    }

    case "get_task": {
      const task = await prisma.taskAssignment.findUnique({
        where: { id: String(args.taskId) },
        include: {
          subject: { select: { id: true, userId: true, name: true, emoji: true } },
          guideNote: {
            select: {
              id: true,
              title: true,
              studyMethod: true,
              attachmentsJson: true,
              freeContent: true,
            },
          },
        },
      });
      if (!task || task.subject.userId !== auth.userId) {
        throw new Error("Entrega no encontrada para este estudiante.");
      }
      return task;
    }

    case "create_subject":
      return prisma.subject.create({
        data: {
          userId: auth.userId,
          name: String(args.name).trim(),
          emoji: args.emoji ? String(args.emoji) : "📚",
          color: args.color ? String(args.color) : "#007AFF",
          teacherName: args.teacherName ? String(args.teacherName) : null,
          defaultRoom: args.defaultRoom ? String(args.defaultRoom) : null,
        },
      });

    case "create_note": {
      const subject = await prisma.subject.findFirst({
        where: { id: String(args.subjectId), userId: auth.userId },
      });
      if (!subject) throw new Error("Materia no encontrada para este estudiante.");
      const freeContent = args.freeContent ? String(args.freeContent) : "";
      const explicitTags = Array.isArray(args.tags) ? args.tags.map(String) : [];
      const tagsJson = buildMergedTagsJson(explicitTags, freeContent);
      return prisma.notePage.create({
        data: {
          subjectId: subject.id,
          title: String(args.title).trim(),
          studyMethod: args.studyMethod ? String(args.studyMethod) : "FREE",
          freeContent,
          tagsJson,
        },
      });
    }

    case "update_note": {
      const existing = await prisma.notePage.findUnique({
        where: { id: String(args.noteId) },
        include: { subject: { select: { userId: true } } },
      });
      if (!existing || existing.subject.userId !== auth.userId) {
        throw new Error("Apunte no encontrado para este estudiante.");
      }
      const nextFree = args.freeContent !== undefined ? String(args.freeContent) : existing.freeContent;
      const nextCues = args.cornellCues !== undefined ? String(args.cornellCues) : existing.cornellCues;
      const nextSummary = args.cornellSummary !== undefined ? String(args.cornellSummary) : existing.cornellSummary;
      const nextSimple = args.feynmanSimple !== undefined ? String(args.feynmanSimple) : existing.feynmanSimple;
      const nextGaps = args.feynmanGaps !== undefined ? String(args.feynmanGaps) : existing.feynmanGaps;
      const nextExample = args.feynmanExample !== undefined ? String(args.feynmanExample) : existing.feynmanExample;
      const baseTags = Array.isArray(args.tags)
        ? args.tags.map(String)
        : parseTagsJson(existing.tagsJson);
      const tagsJson = buildMergedTagsJson(
        baseTags,
        combineNoteFieldsForLinks({
          freeContent: nextFree,
          cornellCues: nextCues,
          cornellSummary: nextSummary,
          feynmanSimple: nextSimple,
          feynmanGaps: nextGaps,
          feynmanExample: nextExample,
        })
      );
      return prisma.notePage.update({
        where: { id: existing.id },
        data: {
          ...(args.title !== undefined ? { title: String(args.title).trim() } : {}),
          ...(args.studyMethod !== undefined ? { studyMethod: String(args.studyMethod) } : {}),
          ...(args.masteryLevel !== undefined ? { masteryLevel: String(args.masteryLevel) } : {}),
          freeContent: nextFree,
          cornellCues: nextCues,
          cornellSummary: nextSummary,
          feynmanSimple: nextSimple,
          feynmanGaps: nextGaps,
          feynmanExample: nextExample,
          tagsJson,
        },
      });
    }

    case "create_task": {
      const subject = await prisma.subject.findFirst({
        where: { id: String(args.subjectId), userId: auth.userId },
      });
      if (!subject) throw new Error("Materia no encontrada para este estudiante.");

      let validGuideNoteId: string | null = null;
      if (args.guideNoteId) {
        const note = await prisma.notePage.findUnique({
          where: { id: String(args.guideNoteId) },
          select: { id: true, subjectId: true },
        });
        if (note && note.subjectId === subject.id) {
          validGuideNoteId = note.id;
        }
      }

      const resourcesArr = Array.isArray(args.resources)
        ? args.resources.map((r, i) => ({
            id: `res_${Date.now()}_${i}`,
            title: String((r as { title?: unknown }).title || "Recurso"),
            url: String((r as { url?: unknown }).url || ""),
          }))
        : [];

      return prisma.taskAssignment.create({
        data: {
          subjectId: subject.id,
          title: String(args.title).trim(),
          type: args.type ? String(args.type) : "HOMEWORK",
          dueDate: new Date(String(args.dueDate)),
          dueTime: args.dueTime ? String(args.dueTime) : "23:59",
          description: args.description ? String(args.description) : "",
          resourcesJson: JSON.stringify(resourcesArr),
          guideNoteId: validGuideNoteId,
        },
      });
    }

    case "update_task": {
      const existing = await prisma.taskAssignment.findUnique({
        where: { id: String(args.taskId) },
        include: { subject: { select: { id: true, userId: true } } },
      });
      if (!existing || existing.subject.userId !== auth.userId) {
        throw new Error("Entrega no encontrada para este estudiante.");
      }

      let nextGuideNoteId: string | null | undefined = undefined;
      if (args.guideNoteId !== undefined) {
        if (args.guideNoteId === null || args.guideNoteId === "") {
          nextGuideNoteId = null;
        } else {
          const note = await prisma.notePage.findUnique({
            where: { id: String(args.guideNoteId) },
            select: { id: true, subjectId: true },
          });
          nextGuideNoteId = note && note.subjectId === existing.subjectId ? note.id : null;
        }
      }

      let nextResourcesJson: string | undefined = undefined;
      if (Array.isArray(args.resources)) {
        nextResourcesJson = JSON.stringify(
          args.resources.map((r, i) => ({
            id: `res_${Date.now()}_${i}`,
            title: String((r as { title?: unknown }).title || "Recurso"),
            url: String((r as { url?: unknown }).url || ""),
          }))
        );
      }

      return prisma.taskAssignment.update({
        where: { id: existing.id },
        data: {
          ...(args.title !== undefined ? { title: String(args.title).trim() } : {}),
          ...(args.type !== undefined ? { type: String(args.type) } : {}),
          ...(args.dueDate !== undefined ? { dueDate: new Date(String(args.dueDate)) } : {}),
          ...(args.dueTime !== undefined ? { dueTime: String(args.dueTime) } : {}),
          ...(args.description !== undefined ? { description: String(args.description) } : {}),
          ...(nextResourcesJson !== undefined ? { resourcesJson: nextResourcesJson } : {}),
          ...(nextGuideNoteId !== undefined ? { guideNoteId: nextGuideNoteId } : {}),
          ...(args.isCompleted !== undefined ? { isCompleted: Boolean(args.isCompleted) } : {}),
        },
      });
    }

    case "toggle_task": {
      const task = await prisma.taskAssignment.findUnique({
        where: { id: String(args.taskId) },
        include: { subject: { select: { userId: true } } },
      });
      if (!task || task.subject.userId !== auth.userId) {
        throw new Error("Entrega no encontrada para este estudiante.");
      }
      return prisma.taskAssignment.update({
        where: { id: task.id },
        data: { isCompleted: Boolean(args.isCompleted) },
      });
    }

    case "create_error_log": {
      const subject = await prisma.subject.findFirst({
        where: { id: String(args.subjectId), userId: auth.userId },
      });
      if (!subject) throw new Error("Materia no encontrada para este estudiante.");
      return prisma.errorLog.create({
        data: {
          userId: auth.userId,
          subjectId: subject.id,
          noteId: args.noteId ? String(args.noteId) : null,
          conceptLabel: args.conceptLabel ? String(args.conceptLabel) : null,
          whatIAnswered: String(args.whatIAnswered).trim(),
          correctAnswer: String(args.correctAnswer).trim(),
          whyWrong: String(args.whyWrong).trim(),
        },
      });
    }

    case "review_flashcard": {
      const note = await prisma.notePage.findUnique({
        where: { id: String(args.noteId) },
        include: { subject: { select: { userId: true } } },
      });
      if (!note || note.subject.userId !== auth.userId) {
        throw new Error("Apunte no encontrado para este estudiante.");
      }
      const todayIso = getTodayIsoDate();
      const parsed = JSON.parse(note.flashcardsJson || "[]");
      const cards = Array.isArray(parsed) ? parsed.map((c) => normalizeFlashcard(c, todayIso)) : [];
      const outcome = String(args.outcome) as SpacedOutcome;
      let updatedCard: ReturnType<typeof applySpacedRepetitionResult> | null = null;
      const nextCards = cards.map((c) => {
        if (c.id !== String(args.cardId)) return c;
        updatedCard = applySpacedRepetitionResult(c, outcome, todayIso);
        return updatedCard;
      });
      if (!updatedCard) throw new Error("Tarjeta no encontrada.");
      await prisma.notePage.update({
        where: { id: note.id },
        data: { flashcardsJson: JSON.stringify(nextCards) },
      });
      return updatedCard;
    }

    case "save_recall_attempt": {
      const note = await prisma.notePage.findUnique({
        where: { id: String(args.noteId) },
        include: { subject: { select: { userId: true } } },
      });
      if (!note || note.subject.userId !== auth.userId) {
        throw new Error("Apunte no encontrado para este estudiante.");
      }
      const outcome = String(args.outcome) as "GOOD" | "REGULAR" | "BAD";
      const masteryMap = {
        GOOD: "GREEN_READY",
        REGULAR: "YELLOW_MEDIUM",
        BAD: "RED_HARD",
      } as const;
      const [attempt] = await prisma.$transaction([
        prisma.recallAttempt.create({
          data: {
            noteId: note.id,
            recalledText: String(args.recalledText || "").trim(),
            outcome,
          },
        }),
        prisma.notePage.update({
          where: { id: note.id },
          data: { masteryLevel: masteryMap[outcome] },
        }),
      ]);
      return attempt;
    }

    case "delete_note": {
      const note = await prisma.notePage.findUnique({
        where: { id: String(args.noteId) },
        include: { subject: { select: { userId: true } } },
      });
      if (!note || note.subject.userId !== auth.userId) {
        throw new Error("Apunte no encontrado para este estudiante.");
      }
      await prisma.notePage.delete({ where: { id: note.id } });
      return { deleted: true, id: note.id };
    }

    case "delete_error_log": {
      const existing = await prisma.errorLog.findUnique({
        where: { id: String(args.errorLogId) },
        include: { subject: { select: { userId: true } } },
      });
      if (!existing || existing.subject.userId !== auth.userId) {
        throw new Error("Error no encontrado para este estudiante.");
      }
      await prisma.errorLog.delete({ where: { id: existing.id } });
      return { deleted: true, id: existing.id };
    }

    case "delete_task": {
      const existing = await prisma.taskAssignment.findUnique({
        where: { id: String(args.taskId) },
        include: { subject: { select: { userId: true } } },
      });
      if (!existing || existing.subject.userId !== auth.userId) {
        throw new Error("Entrega no encontrada para este estudiante.");
      }
      await prisma.taskAssignment.delete({ where: { id: existing.id } });
      return { deleted: true, id: existing.id };
    }

    default:
      throw new Error(`Herramienta no implementada: ${name}`);
  }
}

export async function handleMcpJsonRpc(
  payload: Record<string, unknown>,
  auth: McpAuthContext
): Promise<Record<string, unknown> | null> {
  const id = payload.id ?? null;
  const method = String(payload.method || "");
  const params = (payload.params || {}) as Record<string, unknown>;

  if (method === "notifications/initialized") {
    return null;
  }

  try {
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: {
            name: "misapuntesu-mcp",
            version: "1.0.0",
          },
        },
      };
    }

    if (method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }

    if (method === "tools/list") {
      const available = MCP_TOOLS.filter((t) => hasScope(auth.scopes, t.scope)).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      }));
      return {
        jsonrpc: "2.0",
        id,
        result: { tools: available },
      };
    }

    if (method === "tools/call") {
      const toolName = String(params.name || "");
      const toolArgs = (params.arguments || {}) as Record<string, unknown>;
      const data = await executeMcpTool(toolName, toolArgs, auth);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify(data, null, 2),
            },
          ],
        },
      };
    }

    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32601,
        message: `Método MCP no soportado: ${method}`,
      },
    };
  } catch (err: unknown) {
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32000,
        message: (err as Error).message || "Error interno en MCP",
      },
    };
  }
}
