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
  getLibraryBooksList,
  getBookHighlightsList,
} from "@/server/queries";
import {
  buildMergedTagsJson,
  combineNoteFieldsForLinks,
  parseTagsJson,
} from "@/lib/note-links";
import {
  isHtmlContent,
  normalizeInlineLatexSymbols,
  richHtmlToPlainText,
  sanitizeRichHtml,
} from "@/lib/rich-text";
import {
  FLASHCARD_BG_KEYS,
  FLASHCARD_PASTEL_KEYS,
  getLocalIsoDate,
  isFlashcardDue,
  isValidBgKey,
  isValidPastelKey,
  sanitizeBackgroundImageUrl,
  serializeFlashcardTags,
} from "@/lib/flashcards";
import { parseCalendarDate } from "@/lib/utils";
import { parseSessionSegments, parseSessionTopics } from "@/lib/sessions";
import {
  normalizeExternalKey,
  normalizeGoalMetricType,
  normalizeGoalStatus,
  parseGoalCriteria,
} from "@/lib/study-plan";
import {
  getLearningGoalsForUser,
  getStudyReadinessOverview,
  getStudyTopicsForSubject,
  resolveSubjectAccess,
} from "@/server/study-plan-queries";
import {
  MAX_SESSION_CLIP_BYTES,
  SESSION_CLIPS_BUCKET,
  createSignedUploadUrl,
  deleteStorageObjects,
  sanitizeStorageFileName,
} from "@/lib/supabase-storage";
import {
  isSafeExternalClipUrl,
  normalizeClipExternalKey,
  toSessionVideoClipViewItem,
  validateClipMimeType,
  validateThumbnailMimeType,
} from "@/lib/session-clips";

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
    description: "Lista las entregas y parciales del estudiante (filtrable por category: ALL, DELIVERABLES o EXAMS).",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        includeCompleted: { type: "boolean" },
        category: { type: "string", enum: ["ALL", "DELIVERABLES", "EXAMS"] },
      },
    },
  },
  {
    name: "list_deliverables",
    description: "Lista únicamente las Entregas (HOMEWORK y READING) del estudiante.",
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
    name: "list_exams",
    description: "Lista únicamente los Parciales y Quizzes (EXAM y QUIZ) del estudiante.",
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
    name: "list_sessions",
    description: "Lista las sesiones de clase grabadas/transcritas (con filtro opcional por subjectId).",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
      },
    },
  },
  {
    name: "get_session",
    description: "Obtiene una sesión de clase completa por ID (temas desglosados y transcripción íntegra).",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: { sessionId: { type: "string" } },
      required: ["sessionId"],
    },
  },
  {
    name: "create_session",
    description: "Crea una sesión de clase con transcripción, segmentos con timestamp, resumen, señales de parcial, tareas detectadas, glosario y temas desglosados (solo texto).",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        title: { type: "string" },
        date: { type: "string", description: "Fecha ISO de la clase" },
        durationSeconds: { type: "number" },
        transcript: { type: "string" },
        status: { type: "string", enum: ["TRANSCRIBING", "READY"] },
        sourceNoteId: { type: "string" },
        topics: {
          type: "array",
          description: "Entre 4 y 8 capítulos temáticos (evitar decenas de micro-temas).",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              easyExplanation: { type: "string" },
              teacherExamples: { type: "string" },
              startMinute: { type: "number" },
              endMinute: { type: "number" },
              keyTakeaways: { type: "array", items: { type: "string" } },
            },
          },
        },
        segments: {
          type: "array",
          description: "Párrafos limpios (sin timestamps dentro del texto) agrupados por idea o cada 2-4 minutos.",
          items: {
            type: "object",
            properties: {
              startMinute: { type: "number" },
              startSeconds: { type: "number" },
              speaker: { type: "string", description: "Ej. Profesor o Estudiante" },
              chapterIndex: { type: ["number", "null"] },
              kind: {
                type: "string",
                enum: ["CONCEPT", "EXAMPLE", "EXAM_TIP", "TASK", "QA", "LOGISTICS"],
              },
              text: { type: "string" },
            },
          },
        },
        summaryBullets: { type: "array", items: { type: "string" } },
        examSignals: {
          type: "array",
          items: {
            type: "object",
            properties: {
              signal: { type: "string" },
              quote: { type: "string" },
              startMinute: { type: "number" },
              importance: { type: "string", enum: ["high", "medium"] },
            },
          },
        },
        detectedTasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              type: { type: "string", enum: ["HOMEWORK", "EXAM", "QUIZ", "READING"] },
              dueHint: { type: "string" },
              details: { type: "string" },
            },
          },
        },
        glossary: {
          type: "array",
          items: {
            type: "object",
            properties: {
              term: { type: "string" },
              definition: { type: "string" },
              teacherExample: { type: "string" },
            },
          },
        },
        moments: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              tag: { type: "string", enum: ["exam", "doubt", "example"] },
              label: { type: "string" },
              quote: { type: "string" },
              startMinute: { type: "number" },
              createdAt: { type: "string" },
            },
          },
        },
      },
      required: ["subjectId", "title"],
    },
  },
  {
    name: "update_session",
    description: "Actualiza título, fecha, duración, transcripción, segmentos, resumen, señales de parcial, tareas detectadas, glosario, temas, estado o apunte vinculado de una sesión.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        title: { type: "string" },
        date: { type: "string" },
        durationSeconds: { type: "number" },
        transcript: { type: "string" },
        status: { type: "string", enum: ["TRANSCRIBING", "READY"] },
        sourceNoteId: { type: ["string", "null"] },
        topics: { type: "array", items: { type: "object" } },
        segments: { type: "array", items: { type: "object" } },
        summaryBullets: { type: "array", items: { type: "string" } },
        examSignals: { type: "array", items: { type: "object" } },
        detectedTasks: { type: "array", items: { type: "object" } },
        glossary: { type: "array", items: { type: "object" } },
        moments: { type: "array", items: { type: "object" } },
      },
      required: ["sessionId"],
    },
  },
  {
    name: "delete_session",
    description: "Elimina una sesión de clase del estudiante.",
    scope: "delete",
    inputSchema: {
      type: "object",
      properties: { sessionId: { type: "string" } },
      required: ["sessionId"],
    },
  },
  {
    name: "get_active_class_from_schedule",
    description: "Detecta qué clase universitaria tiene activa el estudiante según su horario en el día/hora indicados (o actuales) para vincular automáticamente la transcripción a la materia correcta.",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        dayOfWeek: { type: "number", description: "Día ISO 1=Lunes..7=Domingo (opcional)" },
        time: { type: "string", description: "Hora HH:mm en formato 24h (opcional)" },
      },
    },
  },
  {
    name: "append_session_transcript",
    description: "Agrega progresivamente bloques o segmentos de transcripción con marcas de tiempo a una sesión existente sin reenviar todo el texto previo.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        text: { type: "string" },
        segments: {
          type: "array",
          items: {
            type: "object",
            properties: {
              startMinute: { type: "number" },
              startSeconds: { type: "number" },
              speaker: { type: "string" },
              chapterIndex: { type: ["number", "null"] },
              kind: {
                type: "string",
                enum: ["CONCEPT", "EXAMPLE", "EXAM_TIP", "TASK", "QA", "LOGISTICS"],
              },
              text: { type: "string" },
            },
          },
        },
        durationSeconds: { type: "number" },
        status: { type: "string", enum: ["TRANSCRIBING", "READY"] },
      },
      required: ["sessionId"],
    },
  },
  {
    name: "search_sessions",
    description: "Busca palabras o conceptos a través de todas las transcripciones, temas, resúmenes y glosarios de sesiones del estudiante.",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        subjectId: { type: "string" },
      },
      required: ["query"],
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
    name: "list_library_books",
    description: "Lista los libros de la biblioteca digital del estudiante con su progreso y formato.",
    scope: "read",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_book_highlights",
    description: "Lista los subrayados y notas de un libro específico del estudiante.",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: { bookId: { type: "string" } },
      required: ["bookId"],
    },
  },
  {
    name: "add_book_highlight",
    description: "Agrega un subrayado con nota opcional a un libro del estudiante.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        bookId: { type: "string" },
        quote: { type: "string" },
        note: { type: "string" },
        color: { type: "string", enum: ["yellow", "green", "blue", "pink", "purple"] },
        location: { type: "string" },
        chapterLabel: { type: "string" },
        pageNumber: { type: "number" },
      },
      required: ["bookId", "quote"],
    },
  },
  {
    name: "update_reading_progress",
    description: "Actualiza el progreso de lectura (página, porcentaje y ubicación) de un libro del estudiante.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        bookId: { type: "string" },
        currentPage: { type: "number" },
        totalPages: { type: "number" },
        progressPercent: { type: "number" },
        lastLocation: { type: "string" },
        readingSecondsDelta: { type: "number" },
      },
      required: ["bookId"],
    },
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
        studyMethod: { type: "string", enum: ["FREE", "CORNELL", "FEYNMAN"] },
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
        studyMethod: { type: "string", enum: ["FREE", "CORNELL", "FEYNMAN"] },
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
        estimatedMinutes: { type: "number" },
        steps: {
          type: "array",
          description: "Pasos concretos del checklist (strings u objetos { id?, title }).",
          items: { type: ["string", "object"] },
        },
        topicIds: {
          type: "array",
          description: "IDs de StudyTopic que el estudiante debe dominar para hacer esta actividad.",
          items: { type: "string" },
        },
        topicExternalKeys: {
          type: "array",
          description: "externalKey de los StudyTopic requeridos para esta actividad.",
          items: { type: "string" },
        },
      },
      required: ["subjectId", "title", "dueDate"],
    },
  },
  {
    name: "update_task",
    description: "Actualiza título, fecha, hora límite, descripción, recursos, pasos, temas vinculados, apunte guía o estado de una entrega/parcial.",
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
        estimatedMinutes: { type: ["number", "null"] },
        steps: {
          type: "array",
          items: { type: ["string", "object"] },
        },
        topicIds: { type: "array", items: { type: "string" } },
        topicExternalKeys: { type: "array", items: { type: "string" } },
        isCompleted: {
          type: "boolean",
          description:
            "Solo enviar si quieres cambiar explícitamente el estado completado; omitir al sincronizar fechas o descripciones para no desmarcar tareas que el estudiante ya completó.",
        },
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
  {
    name: "create_schedule_block",
    description:
      "Crea un bloque semanal recurrente en el horario del estudiante (clase, asesoría, hábito o estudio externo) con materia opcional, día (1=Lunes..7=Domingo), hora de inicio/fin, título y enlace o salón.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string", description: "ID de la materia (opcional)" },
        blockType: { type: "string", enum: ["UNIVERSITY_CLASS", "HABIT", "EXTERNAL_STUDY"] },
        title: { type: "string", description: "Título del bloque (ej. Asesoría o Coordinación del programa)" },
        customTitle: { type: "string", description: "Alias de title" },
        dayOfWeek: { type: "integer", minimum: 1, maximum: 7, description: "1=Lunes, 2=Martes, 3=Miércoles, 4=Jueves, 5=Viernes, 6=Sábado, 7=Domingo" },
        startTime: { type: "string", description: "Hora de inicio HH:mm (ej. 18:00)" },
        endTime: { type: "string", description: "Hora de fin HH:mm (ej. 20:00)" },
        room: { type: "string", description: "Salón, plataforma o medio (ej. Por Classroom, Meet, Salón 302)" },
        externalUrl: { type: "string", description: "Enlace directo de reunión o recurso (ej. https://meet.google.com/...)" },
        emoji: { type: "string" },
        color: { type: "string" },
      },
      required: ["dayOfWeek", "startTime", "endTime"],
    },
  },
  {
    name: "update_schedule_block",
    description: "Actualiza un bloque existente del horario semanal (materia, día, horas, título, salón o enlace).",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        blockId: { type: "string" },
        subjectId: { type: ["string", "null"] },
        blockType: { type: "string", enum: ["UNIVERSITY_CLASS", "HABIT", "EXTERNAL_STUDY"] },
        title: { type: "string" },
        customTitle: { type: "string" },
        dayOfWeek: { type: "integer", minimum: 1, maximum: 7 },
        startTime: { type: "string" },
        endTime: { type: "string" },
        room: { type: ["string", "null"] },
        externalUrl: { type: ["string", "null"] },
        emoji: { type: "string" },
        color: { type: "string" },
      },
      required: ["blockId"],
    },
  },
  {
    name: "delete_schedule_block",
    description: "Elimina un bloque del horario semanal del estudiante.",
    scope: "delete",
    inputSchema: {
      type: "object",
      properties: { blockId: { type: "string" } },
      required: ["blockId"],
    },
  },
  {
    name: "list_flashcard_decks",
    description: "Lista los mazos de flashcards del estudiante (con materia opcional y conteo de tarjetas).",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string", description: "Filtrar por ID de materia (opcional)" },
      },
    },
  },
  {
    name: "create_flashcard_deck",
    description: "Crea un nuevo mazo de flashcards con color pastel y asociación opcional a una materia.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        emoji: { type: "string" },
        color: { type: "string", enum: [...FLASHCARD_PASTEL_KEYS] },
        subjectId: { type: ["string", "null"], description: "ID de materia opcional" },
      },
      required: ["title"],
    },
  },
  {
    name: "list_flashcards",
    description: "Lista las flashcards del estudiante filtrando opcionalmente por materia, mazo, color pastel o pendientes de hoy.",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        deckId: { type: "string" },
        color: { type: "string", enum: [...FLASHCARD_PASTEL_KEYS] },
        dueOnly: { type: "boolean" },
        limit: { type: "integer", minimum: 1, maximum: 100 },
      },
    },
  },
  {
    name: "create_flashcard",
    description: "Crea una flashcard independiente con color pastel, pista opcional, etiquetas y asociación opcional a materia o mazo.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        front: { type: "string" },
        back: { type: "string" },
        hint: { type: "string" },
        color: { type: "string", enum: [...FLASHCARD_PASTEL_KEYS] },
        backgroundStyle: { type: "string", enum: [...FLASHCARD_BG_KEYS] },
        backgroundImageUrl: { type: "string" },
        subjectId: { type: ["string", "null"] },
        deckId: { type: ["string", "null"] },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["front", "back"],
    },
  },
  {
    name: "create_flashcards_batch",
    description: "Crea hasta 25 flashcards en lote con color pastel, materia y mazo opcionales.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: ["string", "null"] },
        deckId: { type: ["string", "null"] },
        defaultColor: { type: "string", enum: [...FLASHCARD_PASTEL_KEYS] },
        cards: {
          type: "array",
          items: {
            type: "object",
            properties: {
              front: { type: "string" },
              back: { type: "string" },
              hint: { type: "string" },
              color: { type: "string", enum: [...FLASHCARD_PASTEL_KEYS] },
              backgroundStyle: { type: "string", enum: [...FLASHCARD_BG_KEYS] },
              backgroundImageUrl: { type: "string" },
              tags: { type: "array", items: { type: "string" } },
            },
            required: ["front", "back"],
          },
        },
      },
      required: ["cards"],
    },
  },
  {
    name: "update_flashcard",
    description: "Actualiza frente, reverso, pista, color pastel, materia, mazo o favorito de una flashcard.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        cardId: { type: "string" },
        front: { type: "string" },
        back: { type: "string" },
        hint: { type: ["string", "null"] },
        color: { type: "string", enum: [...FLASHCARD_PASTEL_KEYS] },
        backgroundStyle: { type: "string", enum: [...FLASHCARD_BG_KEYS] },
        backgroundImageUrl: { type: ["string", "null"] },
        subjectId: { type: ["string", "null"] },
        deckId: { type: ["string", "null"] },
        tags: { type: "array", items: { type: "string" } },
        isFavorite: { type: "boolean" },
      },
      required: ["cardId"],
    },
  },
  {
    name: "delete_flashcard",
    description: "Elimina una flashcard del estudiante.",
    scope: "delete",
    inputSchema: {
      type: "object",
      properties: { cardId: { type: "string" } },
      required: ["cardId"],
    },
  },
  {
    name: "get_study_readiness_overview",
    description: "Diagnóstico completo en una llamada: temario por materia, dominio actual del estudiante, entregas próximas con brechas de estudio, errores recientes y metas formativas.",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string", description: "Opcional: filtrar a una materia específica" },
      },
    },
  },
  {
    name: "list_study_topics",
    description: "Lista los temas organizados de una materia con el dominio del estudiante y las actividades vinculadas.",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        unitLabel: { type: "string", description: "Opcional: filtrar por unidad o semana" },
      },
      required: ["subjectId"],
    },
  },
  {
    name: "upsert_study_topic",
    description: "Crea o actualiza de forma idempotente (por externalKey) un tema del temario de una materia y opcionalmente lo vincula a entregas.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        topicId: { type: "string" },
        externalKey: { type: "string", description: "Clave estable del campus (ej. sem2_falacias)" },
        unitLabel: { type: "string", description: "Ej. Semana 2 / Unidad 1" },
        orderIndex: { type: "number" },
        title: { type: "string" },
        learningOutcome: { type: "string", description: "Qué espera el profesor que el estudiante logre" },
        description: { type: "string" },
        estimatedMinutes: { type: "number" },
        resources: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              url: { type: "string" },
              type: { type: "string" },
            },
          },
        },
        linkedNoteId: { type: ["string", "null"] },
        linkedSessionId: { type: ["string", "null"] },
        linkedTaskIds: { type: "array", items: { type: "string" } },
      },
      required: ["subjectId", "title"],
    },
  },
  {
    name: "sync_study_roadmap",
    description: "Sincroniza en lote todo el temario semanal/por unidades de una materia usando externalKey sin duplicar ni borrar el progreso del estudiante.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        pruneMissing: { type: "boolean", description: "Por defecto false" },
        topics: {
          type: "array",
          items: {
            type: "object",
            properties: {
              externalKey: { type: "string" },
              unitLabel: { type: "string" },
              orderIndex: { type: "number" },
              title: { type: "string" },
              learningOutcome: { type: "string" },
              description: { type: "string" },
              estimatedMinutes: { type: "number" },
              resources: { type: "array", items: { type: "object" } },
              linkedTaskIds: { type: "array", items: { type: "string" } },
            },
            required: ["externalKey", "title"],
          },
        },
      },
      required: ["subjectId", "topics"],
    },
  },
  {
    name: "delete_study_topic",
    description: "Elimina un tema del temario de la materia.",
    scope: "delete",
    inputSchema: {
      type: "object",
      properties: { topicId: { type: "string" } },
      required: ["topicId"],
    },
  },
  {
    name: "link_topics_to_task",
    description: "Asocia qué temas concretos debe estudiar el estudiante para resolver una tarea, taller o parcial.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string" },
        topics: {
          type: "array",
          items: {
            type: "object",
            properties: {
              topicId: { type: "string" },
              externalKey: { type: "string" },
              reason: { type: "string", description: "Por qué se necesita este tema en la actividad" },
              orderIndex: { type: "number" },
            },
          },
        },
      },
      required: ["taskId", "topics"],
    },
  },
  {
    name: "list_learning_goals",
    description: "Lista las metas formativas medibles del estudiante (sugerencias pendientes del agente, activas y completadas).",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        status: { type: "string", enum: ["SUGGESTED", "ACTIVE", "COMPLETED", "DISMISSED"] },
      },
    },
  },
  {
    name: "upsert_learning_goal",
    description: "Propone (como SUGERENCIA aprobable por el estudiante) o actualiza de forma idempotente por externalKey una meta formativa medible.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        externalKey: { type: "string" },
        subjectId: { type: ["string", "null"] },
        title: { type: "string" },
        description: { type: "string" },
        metricType: {
          type: "string",
          enum: [
            "MANUAL",
            "TOPICS_MASTERED",
            "TASKS_COMPLETED",
            "FLASHCARDS_MASTERED",
            "RECALL_GREEN",
          ],
        },
        targetValue: { type: "number" },
        unit: { type: "string", description: "Ej. temas, ejercicios, flashcards, criterios" },
        criteria: {
          type: "array",
          description: "Criterios verificables para medir el logro",
          items: { type: ["string", "object"] },
        },
        dueDate: { type: ["string", "null"], description: "Fecha objetivo YYYY-MM-DD" },
      },
      required: ["title"],
    },
  },
  {
    name: "update_learning_goal_progress",
    description: "Actualiza manualmente el avance o criterios de una meta formativa.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        goalId: { type: "string" },
        currentValue: { type: "number" },
        status: { type: "string", enum: ["SUGGESTED", "ACTIVE", "COMPLETED", "DISMISSED"] },
      },
      required: ["goalId", "currentValue"],
    },
  },
  {
    name: "delete_learning_goal",
    description: "Elimina una meta formativa del estudiante.",
    scope: "delete",
    inputSchema: {
      type: "object",
      properties: { goalId: { type: "string" } },
      required: ["goalId"],
    },
  },
  {
    name: "request_session_clip_upload",
    description:
      "Genera URLs firmadas (HTTP PUT) para subir un clip de video MP4/WebM (máx. 50 MB) y una miniatura opcional directo a Supabase Storage antes de registrarlo con upsert_session_clip.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        fileName: { type: "string", description: "Ej. tema_1_tablas_verdad.mp4" },
        contentType: { type: "string", enum: ["video/mp4", "video/webm"] },
        thumbnailFileName: { type: "string", description: "Opcional: ej. tema_1_thumb.jpg" },
        thumbnailContentType: {
          type: "string",
          enum: ["image/jpeg", "image/webp", "image/png"],
        },
        externalKey: { type: "string", description: "Clave estable opcional del clip" },
      },
      required: ["sessionId", "fileName"],
    },
  },
  {
    name: "upsert_session_clip",
    description:
      "Registra o actualiza de forma idempotente (por sessionId + externalKey) un clip corto de video que respalda un tema o capítulo de una clase.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        externalKey: { type: "string", description: "Clave estable ej. clip_tema_1" },
        title: { type: "string" },
        summary: { type: "string", description: "Cita o resumen breve de lo que explica el profe" },
        topicIndex: { type: ["number", "null"], description: "Índice 0-based del capítulo/tema" },
        topicTitle: { type: "string", description: "Título del capítulo/tema en la sesión" },
        studyTopicId: { type: ["string", "null"], description: "Opcional: ID directo en StudyTopic" },
        studyTopicExternalKey: {
          type: ["string", "null"],
          description: "Opcional: externalKey del tema en el Temario (StudyTopic)",
        },
        startSeconds: { type: "number" },
        endSeconds: { type: "number" },
        durationSeconds: { type: "number" },
        orderIndex: { type: "number" },
        storagePath: { type: "string", description: "Ruta devuelta por request_session_clip_upload" },
        thumbnailPath: { type: ["string", "null"], description: "Ruta de miniatura opcional" },
        externalUrl: { type: ["string", "null"], description: "URL HTTPS opcional de respaldo" },
        mimeType: { type: "string", enum: ["video/mp4", "video/webm"] },
        fileSizeBytes: { type: "number" },
      },
      required: ["sessionId", "title"],
    },
  },
  {
    name: "list_session_clips",
    description: "Lista los clips de video registrados para una sesión, materia o tema del Temario.",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        subjectId: { type: "string" },
        studyTopicId: { type: "string" },
      },
    },
  },
  {
    name: "delete_session_clip",
    description: "Elimina un clip de video y borra sus archivos del almacenamiento.",
    scope: "delete",
    inputSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
    },
  },
];

function parseTaskStepsForMcp(raw: unknown): string | undefined {
  if (!Array.isArray(raw)) return undefined;
  const formatted = raw
    .map((item, idx) => {
      if (typeof item === "string") {
        const title = item.trim();
        return title ? { id: `step-${idx + 1}`, title } : null;
      }
      if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        const title = String(obj.title || obj.label || "").trim();
        if (!title) return null;
        return { id: String(obj.id || `step-${idx + 1}`), title };
      }
      return null;
    })
    .filter((x): x is { id: string; title: string } => x !== null);
  return JSON.stringify(formatted);
}

async function resolveAndLinkTopicsToTask(
  taskId: string,
  subjectId: string,
  entries: Array<{ topicId?: string; externalKey?: string; reason?: string; orderIndex?: number }>
) {
  const resolved: Array<{ topicId: string; reason: string; orderIndex: number }> = [];
  for (let i = 0; i < entries.length; i++) {
    const item = entries[i];
    let targetId = item.topicId ? String(item.topicId).trim() : "";
    if (!targetId && item.externalKey) {
      const extKey = normalizeExternalKey(String(item.externalKey));
      if (extKey) {
        const found = await prisma.studyTopic.findUnique({
          where: { subjectId_externalKey: { subjectId, externalKey: extKey } },
          select: { id: true },
        });
        if (found) targetId = found.id;
      }
    }
    if (targetId) {
      resolved.push({
        topicId: targetId,
        reason: String(item.reason || "").trim(),
        orderIndex: item.orderIndex !== undefined ? Number(item.orderIndex) || i : i,
      });
    }
  }

  await prisma.taskStudyTopic.deleteMany({ where: { taskId } });
  if (resolved.length > 0) {
    await prisma.taskStudyTopic.createMany({
      data: resolved.map((r) => ({
        taskId,
        topicId: r.topicId,
        reason: r.reason,
        orderIndex: r.orderIndex,
      })),
      skipDuplicates: true,
    });
  }
  return resolved.length;
}

async function upsertSingleStudyTopicForMcp(
  subject: { id: string; cohortId: string | null },
  userId: string,
  input: Record<string, unknown>
): Promise<{ topic: Awaited<ReturnType<typeof prisma.studyTopic.create>>; created: boolean }> {
  const externalKey = normalizeExternalKey(
    input.externalKey ? String(input.externalKey) : null
  );
  const resourcesJson = JSON.stringify(
    Array.isArray(input.resources)
      ? input.resources
          .filter((r) => r && typeof r === "object" && (r as { url?: unknown }).url)
          .map((r, i) => {
            const obj = r as Record<string, unknown>;
            return {
              id: String(obj.id || `res_${Date.now()}_${i}`),
              title: String(obj.title || "Recurso").trim(),
              url: String(obj.url).trim(),
              ...(obj.type ? { type: String(obj.type) } : {}),
            };
          })
      : []
  );

  const data = {
    subjectId: subject.id,
    cohortId: subject.cohortId ?? null,
    userId: subject.cohortId ? null : userId,
    ...(externalKey ? { externalKey } : {}),
    unitLabel: String(input.unitLabel || "General").trim() || "General",
    orderIndex: Math.max(0, Number(input.orderIndex ?? 0) || 0),
    title: String(input.title).trim(),
    learningOutcome: String(input.learningOutcome || "").trim(),
    description: String(input.description || "").trim(),
    estimatedMinutes:
      input.estimatedMinutes && Number(input.estimatedMinutes) > 0
        ? Math.round(Number(input.estimatedMinutes))
        : null,
    resourcesJson,
    ...(input.linkedNoteId !== undefined
      ? { linkedNoteId: input.linkedNoteId ? String(input.linkedNoteId) : null }
      : {}),
    ...(input.linkedSessionId !== undefined
      ? { linkedSessionId: input.linkedSessionId ? String(input.linkedSessionId) : null }
      : {}),
  };

  let created = false;
  let topic: Awaited<ReturnType<typeof prisma.studyTopic.create>>;
  if (input.topicId) {
    topic = await prisma.studyTopic.update({
      where: { id: String(input.topicId) },
      data,
    });
  } else if (externalKey) {
    const existing = await prisma.studyTopic.findUnique({
      where: { subjectId_externalKey: { subjectId: subject.id, externalKey } },
      select: { id: true },
    });
    created = !existing;
    topic = await prisma.studyTopic.upsert({
      where: { subjectId_externalKey: { subjectId: subject.id, externalKey } },
      update: data,
      create: data,
    });
  } else {
    created = true;
    topic = await prisma.studyTopic.create({ data });
  }

  if (Array.isArray(input.linkedTaskIds)) {
    const taskIds = input.linkedTaskIds.map((id) => String(id).trim()).filter(Boolean);
    await prisma.taskStudyTopic.deleteMany({ where: { topicId: topic.id } });
    if (taskIds.length > 0) {
      await prisma.taskStudyTopic.createMany({
        data: taskIds.map((taskId, idx) => ({
          taskId,
          topicId: topic.id,
          orderIndex: idx,
        })),
        skipDuplicates: true,
      });
    }
  }

  return { topic, created };
}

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
    case "list_library_books":
      return getLibraryBooksList(auth.userId);
    case "get_book_highlights":
      return getBookHighlightsList(String(args.bookId), auth.userId);
    case "add_book_highlight": {
      const bookId = String(args.bookId);
      const book = await prisma.libraryBook.findUnique({
        where: { id: bookId },
        select: { id: true, userId: true },
      });
      if (!book || book.userId !== auth.userId) {
        throw new Error("Libro no encontrado o sin acceso.");
      }
      const allowedColors = ["yellow", "green", "blue", "pink", "purple"];
      const color =
        args.color && allowedColors.includes(String(args.color))
          ? String(args.color)
          : "yellow";
      return prisma.bookHighlight.create({
        data: {
          bookId,
          userId: auth.userId,
          quote: String(args.quote || "").trim(),
          note: args.note ? String(args.note).trim() : null,
          color,
          location: args.location ? String(args.location) : "mcp-highlight",
          chapterLabel: args.chapterLabel ? String(args.chapterLabel) : null,
          pageNumber: args.pageNumber !== undefined ? Number(args.pageNumber) : null,
        },
      });
    }
    case "update_reading_progress": {
      const bookId = String(args.bookId);
      const book = await prisma.libraryBook.findUnique({
        where: { id: bookId },
        select: { id: true, userId: true, status: true, progressPercent: true },
      });
      if (!book || book.userId !== auth.userId) {
        throw new Error("Libro no encontrado o sin acceso.");
      }
      const progressPercent =
        args.progressPercent !== undefined
          ? Math.min(100, Math.max(0, Number(args.progressPercent)))
          : book.progressPercent;
      const nextStatus =
        progressPercent >= 99
          ? "FINISHED"
          : progressPercent > 0 && book.status === "UNREAD"
          ? "READING"
          : book.status;

      return prisma.libraryBook.update({
        where: { id: bookId },
        data: {
          ...(args.currentPage !== undefined ? { currentPage: Number(args.currentPage) } : {}),
          ...(args.totalPages !== undefined ? { totalPages: Number(args.totalPages) } : {}),
          ...(args.progressPercent !== undefined ? { progressPercent } : {}),
          ...(args.lastLocation !== undefined ? { lastLocation: String(args.lastLocation) } : {}),
          ...(args.readingSecondsDelta && Number(args.readingSecondsDelta) > 0
            ? { readingSeconds: { increment: Number(args.readingSecondsDelta) } }
            : {}),
          status: nextStatus,
          lastOpenedAt: new Date(),
        },
      });
    }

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
      const category = args.category ? String(args.category) : "ALL";
      const typeFilter =
        category === "DELIVERABLES"
          ? { type: { in: ["HOMEWORK", "READING"] } }
          : category === "EXAMS"
          ? { type: { in: ["EXAM", "QUIZ"] } }
          : {};
      return prisma.taskAssignment.findMany({
        where: {
          subject: { userId: auth.userId },
          ...(subjectId ? { subjectId } : {}),
          ...(!includeCompleted ? { isCompleted: false } : {}),
          ...typeFilter,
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

    case "list_deliverables": {
      const subjectId = args.subjectId ? String(args.subjectId) : undefined;
      const includeCompleted = args.includeCompleted !== false;
      return prisma.taskAssignment.findMany({
        where: {
          subject: { userId: auth.userId },
          type: { in: ["HOMEWORK", "READING"] },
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

    case "list_exams": {
      const subjectId = args.subjectId ? String(args.subjectId) : undefined;
      const includeCompleted = args.includeCompleted !== false;
      return prisma.taskAssignment.findMany({
        where: {
          subject: { userId: auth.userId },
          type: { in: ["EXAM", "QUIZ"] },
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

    case "list_sessions": {
      const subjectId = args.subjectId ? String(args.subjectId) : undefined;
      return prisma.classSession.findMany({
        where: {
          subject: { userId: auth.userId },
          ...(subjectId ? { subjectId } : {}),
        },
        orderBy: { date: "desc" },
        include: {
          subject: { select: { id: true, name: true, emoji: true } },
          sourceNote: { select: { id: true, title: true } },
        },
      });
    }

    case "get_session": {
      const session = await prisma.classSession.findUnique({
        where: { id: String(args.sessionId) },
        include: {
          subject: { select: { id: true, userId: true, cohortId: true, name: true, emoji: true } },
          sourceNote: { select: { id: true, title: true } },
          videoClips: { orderBy: [{ orderIndex: "asc" }, { startSeconds: "asc" }] },
        },
      });
      if (!session) {
        throw new Error("Sesión no encontrada para este estudiante.");
      }
      const access = await resolveSubjectAccess(session.subjectId, auth.userId);
      if (!access) {
        throw new Error("Sesión no encontrada para este estudiante.");
      }
      return {
        ...session,
        videoClips: session.videoClips.map((c) => toSessionVideoClipViewItem(c)),
      };
    }

    case "create_session": {
      const subject = await prisma.subject.findFirst({
        where: { id: String(args.subjectId), userId: auth.userId },
      });
      if (!subject) throw new Error("Materia no encontrada para este estudiante.");

      let validSourceNoteId: string | null = null;
      if (args.sourceNoteId) {
        const note = await prisma.notePage.findUnique({
          where: { id: String(args.sourceNoteId) },
          select: { id: true, subjectId: true },
        });
        if (note && note.subjectId === subject.id) validSourceNoteId = note.id;
      }

      const normalizedTopics = Array.isArray(args.topics)
        ? parseSessionTopics(JSON.stringify(args.topics))
        : [];
      const normalizedSegments = Array.isArray(args.segments)
        ? parseSessionSegments(JSON.stringify(args.segments))
        : [];

      return prisma.classSession.create({
        data: {
          userId: auth.userId,
          subjectId: subject.id,
          title: String(args.title).trim(),
          date: args.date ? new Date(String(args.date)) : new Date(),
          durationSeconds: Math.max(0, Number(args.durationSeconds) || 0),
          transcript: args.transcript ? String(args.transcript) : "",
          topicsJson: JSON.stringify(normalizedTopics),
          segmentsJson: JSON.stringify(normalizedSegments),
          summaryBulletsJson: JSON.stringify(
            Array.isArray(args.summaryBullets) ? args.summaryBullets : []
          ),
          examSignalsJson: JSON.stringify(
            Array.isArray(args.examSignals) ? args.examSignals : []
          ),
          detectedTasksJson: JSON.stringify(
            Array.isArray(args.detectedTasks) ? args.detectedTasks : []
          ),
          glossaryJson: JSON.stringify(Array.isArray(args.glossary) ? args.glossary : []),
          momentsJson: JSON.stringify(Array.isArray(args.moments) ? args.moments : []),
          status: args.status === "TRANSCRIBING" ? "TRANSCRIBING" : "READY",
          sourceNoteId: validSourceNoteId,
        },
      });
    }

    case "update_session": {
      const existing = await prisma.classSession.findUnique({
        where: { id: String(args.sessionId) },
        include: { subject: { select: { id: true, userId: true } } },
      });
      if (!existing || existing.subject.userId !== auth.userId) {
        throw new Error("Sesión no encontrada para este estudiante.");
      }

      let nextSourceNoteId: string | null | undefined = undefined;
      if (args.sourceNoteId !== undefined) {
        if (args.sourceNoteId === null || args.sourceNoteId === "") {
          nextSourceNoteId = null;
        } else {
          const note = await prisma.notePage.findUnique({
            where: { id: String(args.sourceNoteId) },
            select: { id: true, subjectId: true },
          });
          nextSourceNoteId = note && note.subjectId === existing.subjectId ? note.id : null;
        }
      }

      return prisma.classSession.update({
        where: { id: existing.id },
        data: {
          ...(args.title !== undefined ? { title: String(args.title).trim() } : {}),
          ...(args.date !== undefined ? { date: new Date(String(args.date)) } : {}),
          ...(args.durationSeconds !== undefined
            ? { durationSeconds: Math.max(0, Number(args.durationSeconds) || 0) }
            : {}),
          ...(args.transcript !== undefined ? { transcript: String(args.transcript) } : {}),
          ...(Array.isArray(args.topics)
            ? { topicsJson: JSON.stringify(parseSessionTopics(JSON.stringify(args.topics))) }
            : {}),
          ...(Array.isArray(args.segments)
            ? { segmentsJson: JSON.stringify(parseSessionSegments(JSON.stringify(args.segments))) }
            : {}),
          ...(Array.isArray(args.summaryBullets)
            ? { summaryBulletsJson: JSON.stringify(args.summaryBullets) }
            : {}),
          ...(Array.isArray(args.examSignals)
            ? { examSignalsJson: JSON.stringify(args.examSignals) }
            : {}),
          ...(Array.isArray(args.detectedTasks)
            ? { detectedTasksJson: JSON.stringify(args.detectedTasks) }
            : {}),
          ...(Array.isArray(args.glossary)
            ? { glossaryJson: JSON.stringify(args.glossary) }
            : {}),
          ...(Array.isArray(args.moments)
            ? { momentsJson: JSON.stringify(args.moments) }
            : {}),
          ...(args.status !== undefined
            ? { status: args.status === "TRANSCRIBING" ? "TRANSCRIBING" : "READY" }
            : {}),
          ...(nextSourceNoteId !== undefined ? { sourceNoteId: nextSourceNoteId } : {}),
        },
      });
    }

    case "delete_session": {
      const existing = await prisma.classSession.findUnique({
        where: { id: String(args.sessionId) },
        include: {
          subject: { select: { userId: true } },
          videoClips: { select: { storagePath: true, thumbnailPath: true } },
        },
      });
      if (!existing || existing.subject.userId !== auth.userId) {
        throw new Error("Sesión no encontrada para este estudiante.");
      }
      await prisma.classSession.delete({ where: { id: existing.id } });
      await deleteStorageObjects(
        SESSION_CLIPS_BUCKET,
        existing.videoClips.flatMap((c) => [c.storagePath, c.thumbnailPath])
      );
      return { deleted: true, id: existing.id };
    }

    case "get_active_class_from_schedule": {
      const now = new Date();
      const isoDay = now.getDay() === 0 ? 7 : now.getDay();
      const dayOfWeek =
        args.dayOfWeek !== undefined ? Number(args.dayOfWeek) || isoDay : isoDay;
      const currentTime = args.time
        ? String(args.time).trim()
        : `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

      const blocks = await prisma.scheduleBlock.findMany({
        where: {
          userId: auth.userId,
          blockType: "UNIVERSITY_CLASS",
          dayOfWeek,
        },
        include: {
          subject: { select: { id: true, name: true, emoji: true, color: true } },
        },
        orderBy: { startTime: "asc" },
      });

      const formatted = blocks.map((b) => ({
        blockId: b.id,
        subjectId: b.subjectId,
        subjectName: b.subject?.name || b.customTitle || "Clase",
        emoji: b.subject?.emoji || b.emoji || "📚",
        startTime: b.startTime,
        endTime: b.endTime,
        room: b.room,
      }));

      const activeClass =
        formatted.find(
          (b) => b.startTime <= currentTime && currentTime <= b.endTime
        ) || null;

      return { dayOfWeek, currentTime, activeClass, todayClasses: formatted };
    }

    case "append_session_transcript": {
      const existing = await prisma.classSession.findUnique({
        where: { id: String(args.sessionId) },
        include: { subject: { select: { userId: true } } },
      });
      if (!existing || existing.subject.userId !== auth.userId) {
        throw new Error("Sesión no encontrada para este estudiante.");
      }

      const incomingText = args.text ? String(args.text).trim() : "";
      const nextTranscript = incomingText
        ? existing.transcript
          ? `${existing.transcript.trim()}\n${incomingText}`
          : incomingText
        : existing.transcript;

      let prevSegments: unknown[] = [];
      try {
        const parsed = JSON.parse(existing.segmentsJson || "[]");
        if (Array.isArray(parsed)) prevSegments = parsed;
      } catch {
        prevSegments = [];
      }
      const nextSegments = Array.isArray(args.segments)
        ? parseSessionSegments(JSON.stringify([...prevSegments, ...args.segments]))
        : prevSegments;

      return prisma.classSession.update({
        where: { id: existing.id },
        data: {
          transcript: nextTranscript,
          segmentsJson: JSON.stringify(nextSegments),
          ...(args.durationSeconds !== undefined
            ? { durationSeconds: Math.max(0, Number(args.durationSeconds) || 0) }
            : {}),
          ...(args.status !== undefined
            ? { status: args.status === "TRANSCRIBING" ? "TRANSCRIBING" : "READY" }
            : {}),
        },
      });
    }

    case "search_sessions": {
      const query = String(args.query || "").trim().toLowerCase();
      if (!query) return [];
      const subjectId = args.subjectId ? String(args.subjectId) : undefined;
      const rows = await prisma.classSession.findMany({
        where: {
          subject: { userId: auth.userId },
          ...(subjectId ? { subjectId } : {}),
        },
        orderBy: { date: "desc" },
        include: {
          subject: { select: { id: true, name: true, emoji: true } },
        },
      });

      return rows
        .filter((s) => {
          const hay = `${s.title}\n${s.transcript}\n${s.topicsJson}\n${s.glossaryJson}\n${s.summaryBulletsJson}`.toLowerCase();
          return hay.includes(query);
        })
        .slice(0, 15)
        .map((s) => {
          const lower = s.transcript.toLowerCase();
          const idx = lower.indexOf(query);
          const excerpt =
            idx !== -1
              ? s.transcript.slice(Math.max(0, idx - 60), idx + query.length + 120)
              : s.title;
          return {
            id: s.id,
            title: s.title,
            date: s.date,
            subject: s.subject,
            excerpt,
          };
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
      const rawFree = args.freeContent ? String(args.freeContent) : "";
      const freeContent = isHtmlContent(rawFree)
        ? sanitizeRichHtml(rawFree)
        : normalizeInlineLatexSymbols(rawFree);
      const explicitTags = Array.isArray(args.tags) ? args.tags.map(String) : [];
      const tagsJson = buildMergedTagsJson(explicitTags, richHtmlToPlainText(freeContent));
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
      const rawNextFree = args.freeContent !== undefined ? String(args.freeContent) : existing.freeContent;
      const nextFree = isHtmlContent(rawNextFree)
        ? sanitizeRichHtml(rawNextFree)
        : normalizeInlineLatexSymbols(rawNextFree);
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
      const access = await resolveSubjectAccess(String(args.subjectId), auth.userId);
      if (!access || !access.canManage) {
        throw new Error("Materia no encontrada o sin permisos de edición para este estudiante.");
      }

      let validGuideNoteId: string | null = null;
      if (args.guideNoteId) {
        const note = await prisma.notePage.findUnique({
          where: { id: String(args.guideNoteId) },
          select: { id: true, subjectId: true },
        });
        if (note && note.subjectId === access.subject.id) {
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
      const stepsJson = parseTaskStepsForMcp(args.steps);

      const createdTask = await prisma.taskAssignment.create({
        data: {
          subjectId: access.subject.id,
          cohortId: access.subject.cohortId ?? null,
          title: String(args.title).trim(),
          type: args.type ? String(args.type) : "HOMEWORK",
          dueDate: parseCalendarDate(String(args.dueDate)) ?? new Date(String(args.dueDate)),
          dueTime: args.dueTime ? String(args.dueTime) : "23:59",
          description: args.description ? String(args.description) : "",
          resourcesJson: JSON.stringify(resourcesArr),
          ...(stepsJson !== undefined ? { stepsJson } : {}),
          ...(args.estimatedMinutes !== undefined
            ? {
                estimatedMinutes:
                  args.estimatedMinutes && Number(args.estimatedMinutes) > 0
                    ? Math.round(Number(args.estimatedMinutes))
                    : null,
              }
            : {}),
          guideNoteId: validGuideNoteId,
        },
      });

      const linkEntries: Array<{ topicId?: string; externalKey?: string }> = [];
      if (Array.isArray(args.topicIds)) {
        for (const id of args.topicIds) linkEntries.push({ topicId: String(id) });
      }
      if (Array.isArray(args.topicExternalKeys)) {
        for (const key of args.topicExternalKeys) linkEntries.push({ externalKey: String(key) });
      }
      if (linkEntries.length > 0) {
        await resolveAndLinkTopicsToTask(createdTask.id, access.subject.id, linkEntries);
      }

      return createdTask;
    }

    case "update_task": {
      const existing = await prisma.taskAssignment.findUnique({
        where: { id: String(args.taskId) },
        select: { id: true, subjectId: true },
      });
      if (!existing) throw new Error("Entrega no encontrada para este estudiante.");
      const access = await resolveSubjectAccess(existing.subjectId, auth.userId);
      if (!access || !access.canManage) {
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
      const stepsJson = parseTaskStepsForMcp(args.steps);

      const updatedTask = await prisma.taskAssignment.update({
        where: { id: existing.id },
        data: {
          ...(args.title !== undefined ? { title: String(args.title).trim() } : {}),
          ...(args.type !== undefined ? { type: String(args.type) } : {}),
          ...(args.dueDate !== undefined
            ? { dueDate: parseCalendarDate(String(args.dueDate)) ?? new Date(String(args.dueDate)) }
            : {}),
          ...(args.dueTime !== undefined ? { dueTime: String(args.dueTime) } : {}),
          ...(args.description !== undefined ? { description: String(args.description) } : {}),
          ...(nextResourcesJson !== undefined ? { resourcesJson: nextResourcesJson } : {}),
          ...(stepsJson !== undefined ? { stepsJson } : {}),
          ...(args.estimatedMinutes !== undefined
            ? {
                estimatedMinutes:
                  args.estimatedMinutes && Number(args.estimatedMinutes) > 0
                    ? Math.round(Number(args.estimatedMinutes))
                    : null,
              }
            : {}),
          ...(nextGuideNoteId !== undefined ? { guideNoteId: nextGuideNoteId } : {}),
          ...(args.isCompleted !== undefined ? { isCompleted: Boolean(args.isCompleted) } : {}),
        },
      });

      if (args.isCompleted !== undefined) {
        await prisma.studentTaskProgress.upsert({
          where: { userId_taskId: { userId: auth.userId, taskId: updatedTask.id } },
          create: {
            userId: auth.userId,
            taskId: updatedTask.id,
            completedStepsJson: "[]",
            isCompleted: Boolean(args.isCompleted),
          },
          update: {
            isCompleted: Boolean(args.isCompleted),
          },
        });
      }

      if (Array.isArray(args.topicIds) || Array.isArray(args.topicExternalKeys)) {
        const linkEntries: Array<{ topicId?: string; externalKey?: string }> = [];
        if (Array.isArray(args.topicIds)) {
          for (const id of args.topicIds) linkEntries.push({ topicId: String(id) });
        }
        if (Array.isArray(args.topicExternalKeys)) {
          for (const key of args.topicExternalKeys) linkEntries.push({ externalKey: String(key) });
        }
        await resolveAndLinkTopicsToTask(updatedTask.id, existing.subjectId, linkEntries);
      }

      return updatedTask;
    }

    case "toggle_task": {
      const task = await prisma.taskAssignment.findUnique({
        where: { id: String(args.taskId) },
        select: { id: true, subjectId: true, cohortId: true },
      });
      if (!task) {
        throw new Error("Entrega no encontrada para este estudiante.");
      }
      const access = await resolveSubjectAccess(task.subjectId, auth.userId);
      if (!access) {
        throw new Error("Entrega no encontrada para este estudiante.");
      }
      const nextCompleted = Boolean(args.isCompleted);
      await prisma.studentTaskProgress.upsert({
        where: { userId_taskId: { userId: auth.userId, taskId: task.id } },
        create: {
          userId: auth.userId,
          taskId: task.id,
          completedStepsJson: "[]",
          isCompleted: nextCompleted,
        },
        update: {
          isCompleted: nextCompleted,
        },
      });
      if (!task.cohortId && access.canManage) {
        return prisma.taskAssignment.update({
          where: { id: task.id },
          data: { isCompleted: nextCompleted },
        });
      }
      return { id: task.id, isCompleted: nextCompleted };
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

    case "create_schedule_block": {
      const dayOfWeek = Number(args.dayOfWeek);
      if (!Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7) {
        throw new Error("dayOfWeek debe ser un entero entre 1 (Lunes) y 7 (Domingo).");
      }
      const startTime = String(args.startTime || "").trim();
      const endTime = String(args.endTime || "").trim();
      if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
        throw new Error("startTime y endTime deben tener formato HH:mm.");
      }

      const subjectId = args.subjectId ? String(args.subjectId) : null;
      let subjectRecord: { id: string; emoji: string; color: string } | null = null;
      if (subjectId) {
        subjectRecord = await prisma.subject.findFirst({
          where: { id: subjectId, userId: auth.userId },
          select: { id: true, emoji: true, color: true },
        });
        if (!subjectRecord) {
          throw new Error("Materia no encontrada para este estudiante.");
        }
      }

      const rawTitle = args.customTitle ?? args.title;
      const customTitle = rawTitle ? String(rawTitle).trim() : null;
      const blockType = args.blockType ? String(args.blockType) : "UNIVERSITY_CLASS";

      return prisma.scheduleBlock.create({
        data: {
          userId: auth.userId,
          subjectId: subjectRecord ? subjectRecord.id : null,
          blockType,
          customTitle,
          emoji: args.emoji ? String(args.emoji) : subjectRecord?.emoji || "📅",
          color: args.color ? String(args.color) : subjectRecord?.color || "#007AFF",
          dayOfWeek,
          startTime,
          endTime,
          room: args.room ? String(args.room).trim() : null,
          externalUrl: args.externalUrl ? String(args.externalUrl).trim() : null,
        },
        include: {
          subject: { select: { id: true, name: true, emoji: true, color: true } },
        },
      });
    }

    case "update_schedule_block": {
      const existing = await prisma.scheduleBlock.findUnique({
        where: { id: String(args.blockId) },
        include: { subject: { select: { userId: true } } },
      });
      const ownerId = existing?.userId ?? existing?.subject?.userId;
      if (!existing || ownerId !== auth.userId) {
        throw new Error("Bloque de horario no encontrado para este estudiante.");
      }

      const data: Record<string, unknown> = {};

      if (args.subjectId !== undefined) {
        if (args.subjectId === null || args.subjectId === "") {
          data.subjectId = null;
        } else {
          const subject = await prisma.subject.findFirst({
            where: { id: String(args.subjectId), userId: auth.userId },
            select: { id: true },
          });
          if (!subject) throw new Error("Materia no encontrada para este estudiante.");
          data.subjectId = subject.id;
        }
      }

      if (args.blockType !== undefined) data.blockType = String(args.blockType);
      if (args.customTitle !== undefined || args.title !== undefined) {
        const val = args.customTitle ?? args.title;
        data.customTitle = val ? String(val).trim() : null;
      }
      if (args.dayOfWeek !== undefined) {
        const day = Number(args.dayOfWeek);
        if (!Number.isInteger(day) || day < 1 || day > 7) {
          throw new Error("dayOfWeek debe ser un entero entre 1 (Lunes) y 7 (Domingo).");
        }
        data.dayOfWeek = day;
      }
      if (args.startTime !== undefined) {
        const st = String(args.startTime).trim();
        if (!/^\d{2}:\d{2}$/.test(st)) throw new Error("startTime debe tener formato HH:mm.");
        data.startTime = st;
      }
      if (args.endTime !== undefined) {
        const et = String(args.endTime).trim();
        if (!/^\d{2}:\d{2}$/.test(et)) throw new Error("endTime debe tener formato HH:mm.");
        data.endTime = et;
      }
      if (args.room !== undefined) {
        data.room = args.room ? String(args.room).trim() : null;
      }
      if (args.externalUrl !== undefined) {
        data.externalUrl = args.externalUrl ? String(args.externalUrl).trim() : null;
      }
      if (args.emoji !== undefined) data.emoji = String(args.emoji);
      if (args.color !== undefined) data.color = String(args.color);

      return prisma.scheduleBlock.update({
        where: { id: existing.id },
        data,
        include: {
          subject: { select: { id: true, name: true, emoji: true, color: true } },
        },
      });
    }

    case "delete_schedule_block": {
      const existing = await prisma.scheduleBlock.findUnique({
        where: { id: String(args.blockId) },
        include: { subject: { select: { userId: true } } },
      });
      const ownerId = existing?.userId ?? existing?.subject?.userId;
      if (!existing || ownerId !== auth.userId) {
        throw new Error("Bloque de horario no encontrado para este estudiante.");
      }
      await prisma.scheduleBlock.delete({ where: { id: existing.id } });
      return { deleted: true, id: existing.id };
    }

    case "list_flashcard_decks": {
      const subjectId = args.subjectId ? String(args.subjectId) : undefined;
      return prisma.flashcardDeck.findMany({
        where: {
          userId: auth.userId,
          ...(subjectId ? { subjectId } : {}),
        },
        orderBy: { updatedAt: "desc" },
        include: {
          subject: { select: { id: true, name: true, emoji: true, color: true } },
          _count: { select: { cards: true } },
        },
      });
    }

    case "create_flashcard_deck": {
      const title = String(args.title || "").trim();
      if (!title) throw new Error("title es obligatorio.");

      const subjectId = args.subjectId ? String(args.subjectId).trim() : null;
      if (subjectId) {
        const sub = await prisma.subject.findFirst({
          where: { id: subjectId, userId: auth.userId },
          select: { id: true },
        });
        if (!sub) throw new Error("Materia no encontrada para este estudiante.");
      }

      const color = isValidPastelKey(args.color) ? args.color : "pearl";
      return prisma.flashcardDeck.create({
        data: {
          userId: auth.userId,
          subjectId,
          title,
          description: args.description ? String(args.description).trim() : null,
          emoji: args.emoji ? String(args.emoji).trim().slice(0, 8) : "🗂️",
          color,
        },
        include: {
          subject: { select: { id: true, name: true, emoji: true, color: true } },
          _count: { select: { cards: true } },
        },
      });
    }

    case "list_flashcards": {
      const subjectId = args.subjectId ? String(args.subjectId) : undefined;
      const deckId = args.deckId ? String(args.deckId) : undefined;
      const color = isValidPastelKey(args.color) ? args.color : undefined;
      const dueOnly = Boolean(args.dueOnly);
      const limit = Math.min(100, Math.max(1, Number(args.limit) || 50));
      const todayIso = getLocalIsoDate();

      const cards = await prisma.flashcardItem.findMany({
        where: {
          userId: auth.userId,
          ...(subjectId ? { subjectId } : {}),
          ...(deckId ? { deckId } : {}),
          ...(color ? { color } : {}),
        },
        orderBy: [{ nextReviewDate: "asc" }, { updatedAt: "desc" }],
        take: limit,
        include: {
          subject: { select: { id: true, name: true, emoji: true, color: true } },
          deck: { select: { id: true, title: true, emoji: true, color: true } },
        },
      });

      return dueOnly ? cards.filter((c) => isFlashcardDue(c, todayIso)) : cards;
    }

    case "create_flashcard": {
      const front = String(args.front || "").trim();
      const back = String(args.back || "").trim();
      if (!front || !back) throw new Error("front y back son obligatorios.");

      const subjectId = args.subjectId ? String(args.subjectId).trim() : null;
      if (subjectId) {
        const sub = await prisma.subject.findFirst({
          where: { id: subjectId, userId: auth.userId },
          select: { id: true },
        });
        if (!sub) throw new Error("Materia no encontrada para este estudiante.");
      }

      const deckId = args.deckId ? String(args.deckId).trim() : null;
      if (deckId) {
        const deck = await prisma.flashcardDeck.findFirst({
          where: { id: deckId, userId: auth.userId },
          select: { id: true },
        });
        if (!deck) throw new Error("Mazo no encontrado para este estudiante.");
      }

      const color = isValidPastelKey(args.color) ? args.color : "pearl";
      const backgroundStyle = isValidBgKey(args.backgroundStyle) ? args.backgroundStyle : "solid";
      const backgroundImageUrl = sanitizeBackgroundImageUrl(
        args.backgroundImageUrl ? String(args.backgroundImageUrl) : null
      );
      const tags = Array.isArray(args.tags) ? args.tags.map((t) => String(t)) : [];

      return prisma.flashcardItem.create({
        data: {
          userId: auth.userId,
          subjectId,
          deckId,
          front,
          back,
          hint: args.hint ? String(args.hint).trim() : null,
          color,
          backgroundStyle,
          backgroundImageUrl,
          tagsJson: serializeFlashcardTags(tags),
          nextReviewDate: getLocalIsoDate(),
        },
        include: {
          subject: { select: { id: true, name: true, emoji: true, color: true } },
          deck: { select: { id: true, title: true, emoji: true, color: true } },
        },
      });
    }

    case "create_flashcards_batch": {
      const rawCards = Array.isArray(args.cards) ? args.cards.slice(0, 25) : [];
      if (rawCards.length === 0) throw new Error("cards debe contener al menos una flashcard.");

      const subjectId = args.subjectId ? String(args.subjectId).trim() : null;
      if (subjectId) {
        const sub = await prisma.subject.findFirst({
          where: { id: subjectId, userId: auth.userId },
          select: { id: true },
        });
        if (!sub) throw new Error("Materia no encontrada para este estudiante.");
      }

      const deckId = args.deckId ? String(args.deckId).trim() : null;
      if (deckId) {
        const deck = await prisma.flashcardDeck.findFirst({
          where: { id: deckId, userId: auth.userId },
          select: { id: true },
        });
        if (!deck) throw new Error("Mazo no encontrado para este estudiante.");
      }

      const defaultColor = isValidPastelKey(args.defaultColor) ? args.defaultColor : "pearl";
      const todayIso = getLocalIsoDate();

      const created = [];
      for (const item of rawCards) {
        const row = item as Record<string, unknown>;
        const front = String(row.front || "").trim();
        const back = String(row.back || "").trim();
        if (!front || !back) continue;
        const color = isValidPastelKey(row.color) ? row.color : defaultColor;
        const backgroundStyle = isValidBgKey(row.backgroundStyle) ? row.backgroundStyle : "solid";
        const backgroundImageUrl = sanitizeBackgroundImageUrl(
          row.backgroundImageUrl ? String(row.backgroundImageUrl) : null
        );
        const tags = Array.isArray(row.tags) ? row.tags.map((t) => String(t)) : [];
        const card = await prisma.flashcardItem.create({
          data: {
            userId: auth.userId,
            subjectId,
            deckId,
            front,
            back,
            hint: row.hint ? String(row.hint).trim() : null,
            color,
            backgroundStyle,
            backgroundImageUrl,
            tagsJson: serializeFlashcardTags(tags),
            nextReviewDate: todayIso,
          },
        });
        created.push(card);
      }
      return { count: created.length, cards: created };
    }

    case "update_flashcard": {
      const existing = await prisma.flashcardItem.findUnique({
        where: { id: String(args.cardId) },
        select: { id: true, userId: true },
      });
      if (!existing || existing.userId !== auth.userId) {
        throw new Error("Flashcard no encontrada para este estudiante.");
      }

      let subjectIdUpdate: string | null | undefined = undefined;
      if (args.subjectId !== undefined) {
        if (args.subjectId === null || args.subjectId === "") {
          subjectIdUpdate = null;
        } else {
          const sub = await prisma.subject.findFirst({
            where: { id: String(args.subjectId), userId: auth.userId },
            select: { id: true },
          });
          if (!sub) throw new Error("Materia no encontrada para este estudiante.");
          subjectIdUpdate = sub.id;
        }
      }

      let deckIdUpdate: string | null | undefined = undefined;
      if (args.deckId !== undefined) {
        if (args.deckId === null || args.deckId === "") {
          deckIdUpdate = null;
        } else {
          const deck = await prisma.flashcardDeck.findFirst({
            where: { id: String(args.deckId), userId: auth.userId },
            select: { id: true },
          });
          if (!deck) throw new Error("Mazo no encontrado para este estudiante.");
          deckIdUpdate = deck.id;
        }
      }

      return prisma.flashcardItem.update({
        where: { id: existing.id },
        data: {
          ...(args.front !== undefined ? { front: String(args.front).trim() } : {}),
          ...(args.back !== undefined ? { back: String(args.back).trim() } : {}),
          ...(args.hint !== undefined
            ? { hint: args.hint === null ? null : String(args.hint).trim() || null }
            : {}),
          ...(args.color !== undefined && isValidPastelKey(args.color) ? { color: args.color } : {}),
          ...(args.backgroundStyle !== undefined && isValidBgKey(args.backgroundStyle)
            ? { backgroundStyle: args.backgroundStyle }
            : {}),
          ...(args.backgroundImageUrl !== undefined
            ? {
                backgroundImageUrl: sanitizeBackgroundImageUrl(
                  args.backgroundImageUrl === null ? null : String(args.backgroundImageUrl)
                ),
              }
            : {}),
          ...(subjectIdUpdate !== undefined ? { subjectId: subjectIdUpdate } : {}),
          ...(deckIdUpdate !== undefined ? { deckId: deckIdUpdate } : {}),
          ...(Array.isArray(args.tags)
            ? { tagsJson: serializeFlashcardTags(args.tags.map((t) => String(t))) }
            : {}),
          ...(args.isFavorite !== undefined ? { isFavorite: Boolean(args.isFavorite) } : {}),
        },
        include: {
          subject: { select: { id: true, name: true, emoji: true, color: true } },
          deck: { select: { id: true, title: true, emoji: true, color: true } },
        },
      });
    }

    case "delete_flashcard": {
      const existing = await prisma.flashcardItem.findUnique({
        where: { id: String(args.cardId) },
        select: { id: true, userId: true },
      });
      if (!existing || existing.userId !== auth.userId) {
        throw new Error("Flashcard no encontrada para este estudiante.");
      }
      await prisma.flashcardItem.delete({ where: { id: existing.id } });
      return { deleted: true, id: existing.id };
    }

    case "get_study_readiness_overview": {
      const subjectId = args.subjectId ? String(args.subjectId) : undefined;
      return getStudyReadinessOverview(auth.userId, subjectId);
    }

    case "list_study_topics": {
      const subjectId = String(args.subjectId);
      const data = await getStudyTopicsForSubject(subjectId, auth.userId);
      const unitFilter = args.unitLabel ? String(args.unitLabel).trim().toLowerCase() : null;
      return {
        ...data,
        topics: unitFilter
          ? data.topics.filter((t) => t.unitLabel.toLowerCase() === unitFilter)
          : data.topics,
      };
    }

    case "upsert_study_topic": {
      const access = await resolveSubjectAccess(String(args.subjectId), auth.userId);
      if (!access || !access.canManage) {
        throw new Error("Materia no encontrada o sin permisos para modificar el temario.");
      }
      const res = await upsertSingleStudyTopicForMcp(access.subject, auth.userId, args);
      return res;
    }

    case "sync_study_roadmap": {
      const access = await resolveSubjectAccess(String(args.subjectId), auth.userId);
      if (!access || !access.canManage) {
        throw new Error("Materia no encontrada o sin permisos para sincronizar el temario.");
      }
      const rawTopics = Array.isArray(args.topics) ? args.topics : [];
      let createdCount = 0;
      let updatedCount = 0;
      const syncedIds: string[] = [];

      for (let i = 0; i < rawTopics.length; i++) {
        const item = rawTopics[i] as Record<string, unknown>;
        if (!item?.title) continue;
        const { topic, created } = await upsertSingleStudyTopicForMcp(access.subject, auth.userId, {
          ...item,
          orderIndex: item.orderIndex ?? i,
        });
        if (created) createdCount += 1;
        else updatedCount += 1;
        syncedIds.push(topic.id);
      }

      if (args.pruneMissing === true && syncedIds.length > 0) {
        await prisma.studyTopic.deleteMany({
          where: {
            subjectId: access.subject.id,
            externalKey: { not: null },
            id: { notIn: syncedIds },
          },
        });
      }

      const roadmap = await getStudyTopicsForSubject(access.subject.id, auth.userId);
      return { createdCount, updatedCount, ...roadmap };
    }

    case "delete_study_topic": {
      const topic = await prisma.studyTopic.findUnique({
        where: { id: String(args.topicId) },
        select: { id: true, subjectId: true },
      });
      if (!topic) throw new Error("Tema no encontrado.");
      const access = await resolveSubjectAccess(topic.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("Sin permisos para eliminar este tema.");
      }
      await prisma.studyTopic.delete({ where: { id: topic.id } });
      return { deleted: true, id: topic.id };
    }

    case "link_topics_to_task": {
      const task = await prisma.taskAssignment.findUnique({
        where: { id: String(args.taskId) },
        select: { id: true, subjectId: true },
      });
      if (!task) throw new Error("Actividad no encontrada.");
      const access = await resolveSubjectAccess(task.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("Sin permisos para vincular temas a esta actividad.");
      }
      const rawList = Array.isArray(args.topics) ? args.topics : [];
      const count = await resolveAndLinkTopicsToTask(
        task.id,
        task.subjectId,
        rawList as Array<{ topicId?: string; externalKey?: string; reason?: string; orderIndex?: number }>
      );
      return { taskId: task.id, linkedCount: count };
    }

    case "list_learning_goals": {
      const subjectId = args.subjectId ? String(args.subjectId) : undefined;
      const goals = await getLearningGoalsForUser(auth.userId, subjectId);
      if (args.status) {
        const status = normalizeGoalStatus(String(args.status));
        if (status === "SUGGESTED") return goals.suggested;
        if (status === "COMPLETED") return goals.completed;
        if (status === "ACTIVE") return goals.active;
      }
      return goals;
    }

    case "upsert_learning_goal": {
      const title = String(args.title || "").trim();
      if (!title) throw new Error("El título de la meta es obligatorio.");

      const subjectId = args.subjectId ? String(args.subjectId).trim() : null;
      if (subjectId) {
        const access = await resolveSubjectAccess(subjectId, auth.userId);
        if (!access || !access.canView) {
          throw new Error("Materia no encontrada para este estudiante.");
        }
      }

      const externalKey = normalizeExternalKey(
        args.externalKey ? String(args.externalKey) : null
      );
      const criteriaParsed = Array.isArray(args.criteria)
        ? parseGoalCriteria(JSON.stringify(args.criteria))
        : [];
      const targetValue = Math.max(
        1,
        Number(args.targetValue) || (criteriaParsed.length > 0 ? criteriaParsed.length : 1)
      );
      const dueDate = args.dueDate ? parseCalendarDate(String(args.dueDate)) ?? null : null;

      if (externalKey) {
        const existing = await prisma.learningGoal.findUnique({
          where: { userId_externalKey: { userId: auth.userId, externalKey } },
        });
        if (existing) {
          // Conservar checks ya marcados en criterios existentes si comparten label/id
          const prevCriteria = parseGoalCriteria(existing.criteriaJson);
          const mergedCriteria =
            criteriaParsed.length > 0
              ? criteriaParsed.map((c) => {
                  const matched = prevCriteria.find(
                    (p) => p.id === c.id || p.label.toLowerCase() === c.label.toLowerCase()
                  );
                  return matched ? { ...c, done: matched.done } : c;
                })
              : prevCriteria;

          return prisma.learningGoal.update({
            where: { id: existing.id },
            data: {
              subjectId,
              title,
              description:
                args.description !== undefined
                  ? String(args.description).trim()
                  : existing.description,
              metricType: args.metricType
                ? normalizeGoalMetricType(String(args.metricType))
                : existing.metricType,
              targetValue,
              unit: args.unit ? String(args.unit).trim() : existing.unit,
              criteriaJson: JSON.stringify(mergedCriteria),
              dueDate: args.dueDate !== undefined ? dueDate : existing.dueDate,
              // NUNCA sobreescribir status si el estudiante ya la aceptó, completó o descartó
            },
          });
        }
      }

      return prisma.learningGoal.create({
        data: {
          userId: auth.userId,
          subjectId,
          externalKey,
          title,
          description: String(args.description || "").trim(),
          source: "AGENT",
          status: "SUGGESTED",
          metricType: normalizeGoalMetricType(
            args.metricType ? String(args.metricType) : undefined
          ),
          targetValue,
          currentValue: 0,
          unit: String(args.unit || (criteriaParsed.length > 0 ? "criterios" : "logros")).trim(),
          criteriaJson: JSON.stringify(criteriaParsed),
          dueDate,
        },
      });
    }

    case "update_learning_goal_progress": {
      const existing = await prisma.learningGoal.findUnique({
        where: { id: String(args.goalId) },
      });
      if (!existing || existing.userId !== auth.userId) {
        throw new Error("Meta formativa no encontrada para este estudiante.");
      }
      const currentValue = Math.max(0, Number(args.currentValue) || 0);
      const nextStatus = args.status
        ? normalizeGoalStatus(String(args.status))
        : currentValue >= existing.targetValue
        ? "COMPLETED"
        : existing.status;

      return prisma.learningGoal.update({
        where: { id: existing.id },
        data: { currentValue, status: nextStatus },
      });
    }

    case "delete_learning_goal": {
      const existing = await prisma.learningGoal.findUnique({
        where: { id: String(args.goalId) },
        select: { id: true, userId: true },
      });
      if (!existing || existing.userId !== auth.userId) {
        throw new Error("Meta formativa no encontrada para este estudiante.");
      }
      await prisma.learningGoal.delete({ where: { id: existing.id } });
      return { deleted: true, id: existing.id };
    }

    case "request_session_clip_upload": {
      const session = await prisma.classSession.findUnique({
        where: { id: String(args.sessionId) },
        select: { id: true, subjectId: true },
      });
      if (!session) throw new Error("Sesión no encontrada.");
      const access = await resolveSubjectAccess(session.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("No tienes permisos para subir clips en esta sesión.");
      }

      const keyPrefix = normalizeClipExternalKey(
        args.externalKey ? String(args.externalKey) : null
      );
      const stamp = keyPrefix ? `${keyPrefix}_${Date.now()}` : `clip_${Date.now()}`;
      const safeFile = sanitizeStorageFileName(String(args.fileName || "clip.mp4"));
      const storagePath = `${auth.userId}/${session.id}/${stamp}_${safeFile}`;
      const contentType = validateClipMimeType(
        args.contentType ? String(args.contentType) : undefined
      );

      const signedVideo = await createSignedUploadUrl(SESSION_CLIPS_BUCKET, storagePath);

      let thumbnailPayload: {
        thumbnailPath: string;
        thumbnailUploadUrl: string;
        thumbnailUploadToken: string | null;
        thumbnailContentType: string;
      } | null = null;

      if (args.thumbnailFileName && String(args.thumbnailFileName).trim()) {
        const safeThumb = sanitizeStorageFileName(String(args.thumbnailFileName));
        const thumbnailPath = `${auth.userId}/${session.id}/thumbs/${stamp}_${safeThumb}`;
        const signedThumb = await createSignedUploadUrl(SESSION_CLIPS_BUCKET, thumbnailPath);
        thumbnailPayload = {
          thumbnailPath: signedThumb.storagePath,
          thumbnailUploadUrl: signedThumb.signedUrl,
          thumbnailUploadToken: signedThumb.token,
          thumbnailContentType: validateThumbnailMimeType(
            args.thumbnailContentType ? String(args.thumbnailContentType) : undefined
          ),
        };
      }

      return {
        bucket: SESSION_CLIPS_BUCKET,
        method: "PUT",
        maxFileSizeBytes: MAX_SESSION_CLIP_BYTES,
        storagePath: signedVideo.storagePath,
        uploadUrl: signedVideo.signedUrl,
        uploadToken: signedVideo.token,
        contentType,
        ...(thumbnailPayload || {}),
      };
    }

    case "upsert_session_clip": {
      const session = await prisma.classSession.findUnique({
        where: { id: String(args.sessionId) },
        select: { id: true, subjectId: true },
      });
      if (!session) throw new Error("Sesión no encontrada.");
      const access = await resolveSubjectAccess(session.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("No tienes permisos para registrar clips en esta sesión.");
      }

      const rawStoragePath = args.storagePath ? String(args.storagePath).trim() : null;
      const rawThumbPath = args.thumbnailPath ? String(args.thumbnailPath).trim() : null;
      const rawExternalUrl = args.externalUrl ? String(args.externalUrl).trim() : null;

      if (rawStoragePath) {
        if (rawStoragePath.includes("..") || !rawStoragePath.includes(`/${session.id}/`)) {
          throw new Error("storagePath inválido para esta sesión.");
        }
      }
      if (rawThumbPath) {
        if (rawThumbPath.includes("..") || !rawThumbPath.includes(`/${session.id}/`)) {
          throw new Error("thumbnailPath inválido para esta sesión.");
        }
      }
      if (rawExternalUrl && !isSafeExternalClipUrl(rawExternalUrl)) {
        throw new Error("externalUrl debe ser un enlace HTTP/HTTPS válido.");
      }
      if (!rawStoragePath && !rawExternalUrl) {
        throw new Error("Debes enviar storagePath o externalUrl.");
      }

      if (
        args.fileSizeBytes !== undefined &&
        Number(args.fileSizeBytes) > MAX_SESSION_CLIP_BYTES
      ) {
        throw new Error("El clip excede el límite máximo de 50 MB.");
      }

      let resolvedStudyTopicId: string | null = null;
      if (args.studyTopicId) {
        const st = await prisma.studyTopic.findUnique({
          where: { id: String(args.studyTopicId) },
          select: { id: true, subjectId: true },
        });
        if (st && st.subjectId === session.subjectId) {
          resolvedStudyTopicId = st.id;
        }
      } else if (args.studyTopicExternalKey) {
        const normTopicKey = normalizeExternalKey(String(args.studyTopicExternalKey));
        if (normTopicKey) {
          const st = await prisma.studyTopic.findUnique({
            where: {
              subjectId_externalKey: {
                subjectId: session.subjectId,
                externalKey: normTopicKey,
              },
            },
            select: { id: true },
          });
          if (st) resolvedStudyTopicId = st.id;
        }
      }

      const externalKey = normalizeClipExternalKey(
        args.externalKey ? String(args.externalKey) : null
      );
      const startSeconds = Math.max(0, Math.round(Number(args.startSeconds) || 0));
      const endSeconds = Math.max(startSeconds, Math.round(Number(args.endSeconds) || startSeconds));
      const durationSeconds =
        args.durationSeconds !== undefined && Number(args.durationSeconds) > 0
          ? Math.round(Number(args.durationSeconds))
          : Math.max(0, endSeconds - startSeconds);
      const topicIndex =
        args.topicIndex !== undefined && args.topicIndex !== null && !Number.isNaN(Number(args.topicIndex))
          ? Math.max(0, Math.round(Number(args.topicIndex)))
          : null;
      const orderIndex =
        args.orderIndex !== undefined && !Number.isNaN(Number(args.orderIndex))
          ? Math.max(0, Math.round(Number(args.orderIndex)))
          : topicIndex ?? 0;

      const commonData = {
        studyTopicId: resolvedStudyTopicId,
        topicIndex,
        topicTitle: args.topicTitle ? String(args.topicTitle).trim() : "",
        title: String(args.title).trim(),
        summary: args.summary ? String(args.summary).trim() : "",
        startSeconds,
        endSeconds,
        durationSeconds,
        orderIndex,
        storagePath: rawStoragePath,
        ...(args.thumbnailPath !== undefined ? { thumbnailPath: rawThumbPath } : {}),
        ...(args.externalUrl !== undefined ? { externalUrl: rawExternalUrl } : {}),
        mimeType: validateClipMimeType(args.mimeType ? String(args.mimeType) : undefined),
        ...(args.fileSizeBytes !== undefined
          ? { fileSizeBytes: Math.max(0, Math.round(Number(args.fileSizeBytes))) }
          : {}),
      };

      if (externalKey) {
        const existingClip = await prisma.sessionVideoClip.findUnique({
          where: {
            sessionId_externalKey: { sessionId: session.id, externalKey },
          },
          select: { id: true, storagePath: true, thumbnailPath: true },
        });
        if (existingClip) {
          const updated = await prisma.sessionVideoClip.update({
            where: { id: existingClip.id },
            data: commonData,
          });
          const stalePaths: string[] = [];
          if (
            existingClip.storagePath &&
            rawStoragePath &&
            existingClip.storagePath !== rawStoragePath
          ) {
            stalePaths.push(existingClip.storagePath);
          }
          if (
            existingClip.thumbnailPath &&
            args.thumbnailPath !== undefined &&
            existingClip.thumbnailPath !== rawThumbPath
          ) {
            stalePaths.push(existingClip.thumbnailPath);
          }
          if (stalePaths.length > 0) {
            await deleteStorageObjects(SESSION_CLIPS_BUCKET, stalePaths);
          }
          return toSessionVideoClipViewItem(updated);
        }
      }

      const created = await prisma.sessionVideoClip.create({
        data: {
          sessionId: session.id,
          subjectId: session.subjectId,
          userId: auth.userId,
          cohortId: access.subject.cohortId ?? null,
          externalKey,
          ...commonData,
        },
      });
      return toSessionVideoClipViewItem(created);
    }

    case "list_session_clips": {
      if (args.sessionId) {
        const session = await prisma.classSession.findUnique({
          where: { id: String(args.sessionId) },
          select: { id: true, subjectId: true },
        });
        if (!session) throw new Error("Sesión no encontrada.");
        const access = await resolveSubjectAccess(session.subjectId, auth.userId);
        if (!access) throw new Error("Sin acceso a esta sesión.");
      } else if (args.subjectId) {
        const access = await resolveSubjectAccess(String(args.subjectId), auth.userId);
        if (!access) throw new Error("Sin acceso a esta materia.");
      }

      const memberships = await prisma.cohortMember.findMany({
        where: { userId: auth.userId },
        select: { cohortId: true },
      });
      const cohortIds = memberships.map((m) => m.cohortId);

      const rows = await prisma.sessionVideoClip.findMany({
        where: {
          ...(args.sessionId ? { sessionId: String(args.sessionId) } : {}),
          ...(args.subjectId ? { subjectId: String(args.subjectId) } : {}),
          ...(args.studyTopicId ? { studyTopicId: String(args.studyTopicId) } : {}),
          subject:
            cohortIds.length > 0
              ? { OR: [{ userId: auth.userId }, { cohortId: { in: cohortIds } }] }
              : { userId: auth.userId },
        },
        orderBy: [{ sessionId: "asc" }, { orderIndex: "asc" }, { startSeconds: "asc" }],
        include: {
          session: { select: { title: true } },
        },
      });

      return rows.map((r) => toSessionVideoClipViewItem(r));
    }

    case "delete_session_clip": {
      const existing = await prisma.sessionVideoClip.findUnique({
        where: { id: String(args.clipId) },
        select: {
          id: true,
          subjectId: true,
          storagePath: true,
          thumbnailPath: true,
        },
      });
      if (!existing) throw new Error("Clip no encontrado.");
      const access = await resolveSubjectAccess(existing.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("No tienes permisos para eliminar este clip.");
      }

      await prisma.sessionVideoClip.delete({ where: { id: existing.id } });
      await deleteStorageObjects(SESSION_CLIPS_BUCKET, [
        existing.storagePath,
        existing.thumbnailPath,
      ]);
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
