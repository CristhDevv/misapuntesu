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
          subject: { select: { id: true, userId: true, name: true, emoji: true } },
          sourceNote: { select: { id: true, title: true } },
        },
      });
      if (!session || session.subject.userId !== auth.userId) {
        throw new Error("Sesión no encontrada para este estudiante.");
      }
      return session;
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
        include: { subject: { select: { userId: true } } },
      });
      if (!existing || existing.subject.userId !== auth.userId) {
        throw new Error("Sesión no encontrada para este estudiante.");
      }
      await prisma.classSession.delete({ where: { id: existing.id } });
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
          dueDate: parseCalendarDate(String(args.dueDate)) ?? new Date(String(args.dueDate)),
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
          ...(args.dueDate !== undefined
            ? { dueDate: parseCalendarDate(String(args.dueDate)) ?? new Date(String(args.dueDate)) }
            : {}),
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
