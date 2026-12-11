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
  serializeStudyConcepts,
} from "@/lib/study-plan";
import {
  getLearningGoalsForUser,
  getStudyReadinessOverview,
  getStudyTopicsForSubject,
  resolveSubjectAccess,
} from "@/server/study-plan-queries";
import { dispatchNextDailyDosePushForUser } from "@/lib/daily-dose-dispatcher";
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
import {
  AUDIO_CAPSULES_BUCKET,
  MAX_AUDIO_CAPSULE_BYTES,
  buildAudioCapsuleStoragePath,
  isAllowedAudioCapsuleMime,
  isSafeAudioStoragePath,
  normalizeAudioCapsuleExternalKey,
  normalizeAudioCapsuleMimeType,
  toSessionAudioCapsuleViewItem,
  validateAudioCapsuleSize,
} from "@/lib/audio-capsules";
import {
  parseMicroCheckOptions,
  parseSubtopicTakeaways,
  sessionSubtopicInputSchema,
} from "@/lib/academic/micro-checks";
import {
  parseRubricJson,
  parseSurvivalBlocksJson,
  RubricCriterion,
  serializeRubricJson,
  serializeSurvivalBlocksJson,
  SurvivalBlock,
} from "@/lib/academic/survival-blocks";
import { requireCohortLeader } from "@/lib/cohort-security";
import {
  buildRubricCriterionTargetKey,
  buildSubtopicTargetKey,
  DEFAULT_FRICTION_MIN_SAMPLES,
  DEFAULT_FRICTION_THRESHOLD_PCT,
  evaluateFrictionThreshold,
} from "@/lib/telemetry";
import { generateTaskGroupSynthesisInternal } from "@/server/antiplagiarism-actions";
import { evaluateRemediationThresholdInternal } from "@/server/telemetry-actions";
import { computeGradeSurvival } from "@/lib/grades-survival";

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
        semesterLabel: { type: "string" },
        credits: { type: "number" },
        targetGrade: { type: "number" },
        isArchived: { type: "boolean" },
      },
      required: ["name"],
    },
  },
  {
    name: "update_subject",
    description: "Actualiza datos y metadatos académicos (semestre, créditos, meta de nota, archivo) de una materia.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        name: { type: "string" },
        emoji: { type: "string" },
        color: { type: "string" },
        teacherName: { type: ["string", "null"] },
        defaultRoom: { type: ["string", "null"] },
        passingGrade: { type: "number" },
        semesterLabel: { type: "string" },
        credits: { type: "number" },
        targetGrade: { type: "number" },
        isArchived: { type: "boolean" },
      },
      required: ["subjectId"],
    },
  },
  {
    name: "delete_subject",
    description:
      "Elimina permanentemente una materia completa del estudiante (junto con sus temas, tareas, apuntes, notas, alertas y estados de memoria). Ideal para limpiar materias de prueba.",
    scope: "delete",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string", description: "ID de la materia a eliminar" },
        id: { type: "string", description: "Alias opcional de subjectId" },
      },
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
    description:
      "Crea o actualiza de forma idempotente (por externalKey) un tema académico evaluable del temario de una materia y opcionalmente lo vincula a entregas. NO registrar anécdotas personales, historias de vida de profesores/invitados, saludos o logística de clase como StudyTopic; eso va solo en la sesión.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        topicId: { type: "string" },
        externalKey: { type: "string", description: "Clave estable del campus (ej. sem2_falacias)" },
        parentExternalKey: {
          type: ["string", "null"],
          description: "Clave opcional (externalKey) de un tema previo del cual depende este nodo en el árbol",
        },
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
        concepts: {
          type: "array",
          description:
            "Conceptos generales clave (ideal 1 a 5 por tema/tarea). Usa studyPrompt con el prompt copiable de 4 pasos (definición técnica, fácil, ejemplos reales y ejercicios hasta dominar).",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              plainExplanation: { type: "string" },
              everydayExample: { type: "string" },
              howUsedInTask: { type: "string" },
              studyPrompt: {
                type: "string",
                description:
                  "Prompt listo para copiar y pegar en cualquier IA favorita (1. Definición técnica, 2. Definición fácil, 3. Ejemplos reales, 4. Ejercicios prácticos hasta dominar)",
              },
              technicalDefinition: {
                type: "string",
                description: "Definición técnica corta para parciales y entregas formales",
              },
              quickQuiz: {
                type: "object",
                description: "Pregunta rápida de 15 segundos para la Dosis Diaria",
                properties: {
                  prompt: { type: "string" },
                  options: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        id: { type: "string" },
                        text: { type: "string" },
                      },
                      required: ["id", "text"],
                    },
                  },
                  correctOptionId: { type: "string" },
                  explanation: { type: "string" },
                },
                required: ["prompt", "options", "correctOptionId"],
              },
            },
            required: ["title", "plainExplanation"],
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
    description:
      "Sincroniza en lote todo el temario académico evaluable de una materia usando externalKey sin duplicar ni borrar el progreso del estudiante. Excluye anécdotas, presentaciones personales o testimonios de profesores invitados.",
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
              parentExternalKey: { type: ["string", "null"] },
              unitLabel: { type: "string" },
              orderIndex: { type: "number" },
              title: { type: "string" },
              learningOutcome: { type: "string" },
              description: { type: "string" },
              estimatedMinutes: { type: "number" },
              resources: { type: "array", items: { type: "object" } },
              concepts: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    title: { type: "string" },
                    plainExplanation: { type: "string" },
                    everydayExample: { type: "string" },
                    howUsedInTask: { type: "string" },
                    studyPrompt: { type: "string" },
                    technicalDefinition: { type: "string" },
                    quickQuiz: {
                      type: "object",
                      properties: {
                        prompt: { type: "string" },
                        options: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              id: { type: "string" },
                              text: { type: "string" },
                            },
                            required: ["id", "text"],
                          },
                        },
                        correctOptionId: { type: "string" },
                        explanation: { type: "string" },
                      },
                    },
                  },
                },
              },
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
              requiredConcepts: {
                type: "array",
                description: "Conceptos puntuales aterrizados exigidos por este trabajo (ej. Prelectura, Poslectura)",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    title: { type: "string" },
                    plainExplanation: { type: "string" },
                    everydayExample: { type: "string" },
                    howUsedInTask: { type: "string" },
                    studyPrompt: { type: "string" },
                    technicalDefinition: { type: "string" },
                    quickQuiz: {
                      type: "object",
                      properties: {
                        prompt: { type: "string" },
                        options: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              id: { type: "string" },
                              text: { type: "string" },
                            },
                            required: ["id", "text"],
                          },
                        },
                        correctOptionId: { type: "string" },
                        explanation: { type: "string" },
                      },
                    },
                  },
                },
              },
              orderIndex: { type: "number" },
            },
          },
        },
      },
      required: ["taskId", "topics"],
    },
  },
  {
    name: "dispatch_daily_dose_push",
    description:
      "Envía al celular Android del estudiante (Web Push) el siguiente concepto pendiente de su Dosis Diaria de hoy.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {},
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
  {
    name: "upsert_session_subtopics",
    description:
      "Crea o actualiza de forma idempotente (por sessionId + externalKey) los subtemas micro-dosificados de una sesión y sus 3-4 micro-checks (por subtopicId + externalKey).",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        subtopics: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              externalKey: { type: ["string", "null"] },
              studyTopicId: { type: ["string", "null"] },
              studyTopicExternalKey: { type: ["string", "null"] },
              orderIndex: { type: "number" },
              title: { type: "string" },
              plainSummary: { type: "string" },
              keyTakeaways: { type: "array", items: { type: "string" } },
              startSeconds: { type: ["number", "null"] },
              endSeconds: { type: ["number", "null"] },
              startMinute: { type: ["number", "null"] },
              endMinute: { type: ["number", "null"] },
              estimatedMinutes: { type: ["number", "null"] },
              microChecks: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    externalKey: { type: ["string", "null"] },
                    orderIndex: { type: "number" },
                    prompt: { type: "string" },
                    question: { type: "string" },
                    options: {
                      type: "array",
                      items: { type: ["object", "string"] },
                    },
                    correctOptionId: { type: "string" },
                    correctIndex: { type: "number" },
                    explanation: { type: "string" },
                  },
                },
              },
            },
            required: ["title"],
          },
        },
      },
      required: ["sessionId", "subtopics"],
    },
  },
  {
    name: "request_audio_capsule_upload",
    description:
      "Genera una URL firmada (HTTP PUT) para subir una audio-cápsula comprimida (Opus/OGG/WebM/MP3/M4A, máx. 10 MB) al bucket privado audio-capsules antes de registrarla con upsert_audio_capsule.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        subtopicId: { type: ["string", "null"] },
        subtopicExternalKey: { type: ["string", "null"] },
        fileName: { type: "string", description: "Ej. capsula_subtema_1.ogg" },
        contentType: {
          type: "string",
          description: "MIME permitido: audio/ogg, audio/opus, audio/webm, audio/mpeg, audio/mp4",
        },
        fileSizeBytes: { type: "number", description: "Tamaño en bytes (máx. 10485760)" },
        externalKey: { type: "string", description: "Clave estable opcional de la audio-cápsula" },
      },
      required: ["sessionId", "fileName", "contentType", "fileSizeBytes"],
    },
  },
  {
    name: "upsert_audio_capsule",
    description:
      "Registra o actualiza de forma idempotente (por sessionId + externalKey) una audio-cápsula de repaso asociada a una sesión y opcionalmente a un subtema.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        externalKey: { type: "string" },
        subtopicId: { type: ["string", "null"] },
        subtopicExternalKey: { type: ["string", "null"] },
        title: { type: "string" },
        summary: { type: "string" },
        storagePath: { type: "string" },
        mimeType: { type: "string" },
        bitrateKbps: { type: ["number", "null"] },
        durationSeconds: { type: "number" },
        fileSizeBytes: { type: "number" },
        sha256Hash: { type: ["string", "null"] },
        orderIndex: { type: "number" },
      },
      required: ["sessionId", "title", "storagePath"],
    },
  },
  {
    name: "list_audio_capsules",
    description:
      "Lista las audio-cápsulas registradas para una sesión, materia o subtema accesible para el usuario.",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string" },
        subjectId: { type: "string" },
        subtopicId: { type: "string" },
      },
    },
  },
  {
    name: "delete_audio_capsule",
    description:
      "Elimina una audio-cápsula en DB y borra su objeto del bucket privado audio-capsules.",
    scope: "delete",
    inputSchema: {
      type: "object",
      properties: { capsuleId: { type: "string" } },
      required: ["capsuleId"],
    },
  },
  {
    name: "upsert_task_rubric_and_blocks",
    description:
      "Guarda la rúbrica oficial, criterios traducidos a lenguaje claro y bloques de supervivencia (15-30 min, OFFLINE_PAPEL o ONLINE_PC) de una entrega incrementando packVersion sin borrar pasos ni progreso de estudiantes.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string" },
        officialRubricRaw: { type: "string" },
        criteria: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              weightPct: { type: "number" },
              plainMeaning: { type: "string" },
              mustHaveChecklist: { type: "array", items: { type: "string" } },
            },
            required: ["title"],
          },
        },
        survivalBlocks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              minutes: { type: "number" },
              mode: { type: "string", enum: ["OFFLINE_PAPEL", "ONLINE_PC"] },
              materials: { type: "array", items: { type: "string" } },
              checklist: { type: "array", items: { type: "string" } },
              criterionIds: { type: "array", items: { type: "string" } },
            },
            required: ["title"],
          },
        },
      },
      required: ["taskId"],
    },
  },
  {
    name: "run_task_group_synthesis",
    description:
      "Ejecuta la generación de síntesis anónima del grupo (respetando mínimo de borradores y guardrail cero citas literales / cero PII).",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string" },
        forceRegenerate: { type: "boolean" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "get_task_group_synthesis",
    description:
      "Obtiene únicamente la síntesis grupal anónima cacheada en DB para una entrega (cero PII, cero borradores).",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: { taskId: { type: "string" } },
      required: ["taskId"],
    },
  },
  {
    name: "get_rubric_audit_summary",
    description:
      "Si el usuario gestiona la entrega de cohorte devuelve conteos anónimos agregados por criterio (CUMPLIDO/PARCIAL/FALTANTE); de lo contrario devuelve sus propias revisiones socráticas y cuota restante.",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: { taskId: { type: "string" } },
      required: ["taskId"],
    },
  },
  {
    name: "get_cohort_friction_heatmap",
    description:
      "Obtiene el mapa de calor anónimo de fricción de la cohorte (estrictamente solo MONITOR o CO_MONITOR, con piso de k-anonimato y cero PII).",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        cohortId: { type: "string" },
        subjectId: { type: "string" },
        windowDays: { type: "number" },
      },
      required: ["cohortId"],
    },
  },
  {
    name: "generate_or_get_remediation_capsule",
    description:
      "Evalúa el umbral de fricción o regenera con lock single-flight la Cápsula de Nivelación compartida de un subtema (solo MONITOR / CO_MONITOR).",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        cohortId: { type: "string" },
        subtopicId: { type: "string" },
        forceRegenerate: { type: "boolean" },
      },
      required: ["cohortId", "subtopicId"],
    },
  },
  {
    name: "upsert_remediation_capsule",
    description:
      "Publica o actualiza de forma idempotente (por cohortId + triggerKey) una Cápsula de Nivelación para un subtema, sesión o materia de la cohorte (solo MONITOR / CO_MONITOR).",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        cohortId: { type: "string" },
        subjectId: { type: "string" },
        sessionId: { type: ["string", "null"] },
        subtopicId: { type: ["string", "null"] },
        studyTopicId: { type: ["string", "null"] },
        triggerKey: { type: "string" },
        title: { type: "string" },
        explanationMarkdown: { type: "string" },
        workedAnalogy: { type: "string" },
        quickCheck: {
          type: "array",
          items: {
            type: "object",
            properties: {
              prompt: { type: "string" },
              options: { type: "array", items: { type: "object" } },
              correctOptionId: { type: "string" },
              explanation: { type: "string" },
            },
          },
        },
        triggerFrictionPct: { type: "number" },
        triggerSampleCount: { type: "number" },
        status: { type: "string", enum: ["PUBLISHED", "ARCHIVED"] },
      },
      required: ["cohortId", "title"],
    },
  },
  {
    name: "upsert_campus_alert",
    description: "Crea o actualiza idempotente (por externalKey) una alerta del campus universitario para el estudiante.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        externalKey: { type: "string" },
        subjectId: { type: ["string", "null"] },
        category: { type: "string" },
        title: { type: "string" },
        summary: { type: "string" },
        campusUrl: { type: ["string", "null"] },
      },
      required: ["externalKey", "title"],
    },
  },
  {
    name: "list_campus_alerts",
    description: "Lista las alertas del campus universitario del estudiante (opcionalmente solo no leídas).",
    scope: "read",
    inputSchema: {
      type: "object",
      properties: {
        unreadOnly: { type: "boolean" },
      },
    },
  },
  {
    name: "delete_campus_alert",
    description:
      "Elimina una alerta del campus por su id o externalKey y devuelve confirmación de la alerta eliminada.",
    scope: "delete",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "ID interno de la alerta" },
        externalKey: { type: "string", description: "Clave externa (externalKey) de la alerta" },
      },
    },
  },
  {
    name: "sync_subject_grades",
    description: "Sincroniza los cortes/ítems de evaluación de una materia en una transacción y calcula la supervivencia académica.",
    scope: "write",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string" },
        targetGrade: { type: "number" },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              weight: { type: "number" },
              score: { type: ["number", "null"] },
              maxScore: { type: "number" },
            },
            required: ["name", "weight"],
          },
        },
      },
      required: ["subjectId", "items"],
    },
  },
];

function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((x) => String(x ?? "").trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function parseJsonArrayOfObjects<T = Record<string, unknown>>(
  raw: string | null | undefined
): T[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function serializeRemediationCapsuleRow(row: {
  id: string;
  cohortId: string;
  subjectId: string;
  sessionId: string | null;
  subtopicId: string | null;
  studyTopicId: string | null;
  triggerKey: string;
  title: string;
  explanationMarkdown: string;
  workedAnalogy: string;
  quickCheckJson: string;
  triggerFrictionPct: number;
  triggerSampleCount: number;
  modelUsed: string;
  status: string;
  generatedAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    cohortId: row.cohortId,
    subjectId: row.subjectId,
    sessionId: row.sessionId,
    subtopicId: row.subtopicId,
    studyTopicId: row.studyTopicId,
    triggerKey: row.triggerKey,
    title: row.title,
    explanationMarkdown: row.explanationMarkdown,
    workedAnalogy: row.workedAnalogy,
    quickCheck: parseJsonArrayOfObjects(row.quickCheckJson),
    triggerFrictionPct: row.triggerFrictionPct,
    triggerSampleCount: row.triggerSampleCount,
    modelUsed: row.modelUsed,
    status: row.status,
    generatedAt: row.generatedAt,
    updatedAt: row.updatedAt,
  };
}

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
  entries: Array<{
    topicId?: string;
    externalKey?: string;
    reason?: string;
    requiredConcepts?: unknown;
    orderIndex?: number;
  }>
) {
  const resolved: Array<{
    topicId: string;
    reason: string;
    requiredConceptsJson: string;
    orderIndex: number;
  }> = [];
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
        requiredConceptsJson: Array.isArray(item.requiredConcepts)
          ? serializeStudyConcepts(item.requiredConcepts)
          : "[]",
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
        requiredConceptsJson: r.requiredConceptsJson,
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
  const parentExternalKey =
    input.parentExternalKey !== undefined
      ? normalizeExternalKey(input.parentExternalKey ? String(input.parentExternalKey) : null)
      : undefined;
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
    ...(parentExternalKey !== undefined ? { parentExternalKey } : {}),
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
    ...(input.concepts !== undefined
      ? { conceptsJson: serializeStudyConcepts(input.concepts) }
      : {}),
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
          subtopics: {
            orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
            include: {
              microChecks: {
                orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
              },
            },
          },
          audioCapsules: {
            orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
          },
        },
      });
      if (!session) {
        throw new Error("Sesión no encontrada para este estudiante.");
      }
      const access = await resolveSubjectAccess(session.subjectId, auth.userId);
      if (!access || !access.canView) {
        throw new Error("Sesión no encontrada para este estudiante.");
      }
      const subtopicIds = session.subtopics.map((s) => s.id);
      const matchingRemediationCapsules = await prisma.remediationCapsule.findMany({
        where: {
          status: "PUBLISHED",
          OR: [
            { sessionId: session.id },
            ...(subtopicIds.length > 0 ? [{ subtopicId: { in: subtopicIds } }] : []),
          ],
        },
        orderBy: { updatedAt: "desc" },
      });
      return {
        ...session,
        videoClips: session.videoClips.map((c) => toSessionVideoClipViewItem(c)),
        subtopics: session.subtopics.map((st) => ({
          id: st.id,
          sessionId: st.sessionId,
          subjectId: st.subjectId,
          cohortId: st.cohortId,
          studyTopicId: st.studyTopicId,
          externalKey: st.externalKey,
          orderIndex: st.orderIndex,
          title: st.title,
          plainSummary: st.plainSummary,
          keyTakeaways: parseSubtopicTakeaways(st.keyTakeawaysJson),
          startSeconds: st.startSeconds,
          endSeconds: st.endSeconds,
          estimatedMinutes: st.estimatedMinutes,
          microChecks: st.microChecks.map((mc) => ({
            id: mc.id,
            subtopicId: mc.subtopicId,
            externalKey: mc.externalKey,
            orderIndex: mc.orderIndex,
            prompt: mc.prompt,
            options: parseMicroCheckOptions(mc.optionsJson),
            correctOptionId: mc.correctOptionId,
            explanation: mc.explanation,
          })),
        })),
        audioCapsules: session.audioCapsules.map((c) => toSessionAudioCapsuleViewItem(c)),
        remediationCapsules: matchingRemediationCapsules.map(serializeRemediationCapsuleRow),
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
          audioCapsules: { select: { storagePath: true } },
        },
      });
      if (!existing) {
        throw new Error("Sesión no encontrada para este estudiante.");
      }
      const access = await resolveSubjectAccess(existing.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("Sesión no encontrada para este estudiante.");
      }
      await prisma.classSession.delete({ where: { id: existing.id } });
      await Promise.all([
        deleteStorageObjects(
          SESSION_CLIPS_BUCKET,
          existing.videoClips.flatMap((c) => [c.storagePath, c.thumbnailPath])
        ),
        deleteStorageObjects(
          AUDIO_CAPSULES_BUCKET,
          existing.audioCapsules.map((c) => c.storagePath)
        ),
      ]);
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
          ...(args.semesterLabel !== undefined && String(args.semesterLabel).trim()
            ? { semesterLabel: String(args.semesterLabel).trim() }
            : {}),
          ...(args.credits !== undefined && Number.isFinite(Number(args.credits))
            ? { credits: Math.max(0, Math.min(20, Math.round(Number(args.credits)))) }
            : {}),
          ...(args.targetGrade !== undefined && Number.isFinite(Number(args.targetGrade))
            ? { targetGrade: Math.max(0, Math.min(5, Number(args.targetGrade))) }
            : {}),
          ...(args.isArchived !== undefined
            ? { isArchived: Boolean(args.isArchived) }
            : {}),
        },
      });

    case "update_subject": {
      const subjectId = String(args.subjectId || "").trim();
      if (!subjectId) throw new Error("subjectId es obligatorio.");
      const access = await resolveSubjectAccess(subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("Materia no encontrada o sin permisos de edición.");
      }
      const data: Record<string, unknown> = {};
      if (args.name !== undefined && String(args.name).trim()) {
        data.name = String(args.name).trim();
      }
      if (args.emoji !== undefined && String(args.emoji).trim()) {
        data.emoji = String(args.emoji).trim();
      }
      if (args.color !== undefined && String(args.color).trim()) {
        data.color = String(args.color).trim();
      }
      if (args.teacherName !== undefined) {
        data.teacherName = args.teacherName ? String(args.teacherName) : null;
      }
      if (args.defaultRoom !== undefined) {
        data.defaultRoom = args.defaultRoom ? String(args.defaultRoom) : null;
      }
      if (args.passingGrade !== undefined && Number.isFinite(Number(args.passingGrade))) {
        data.passingGrade = Math.max(0, Math.min(5, Number(args.passingGrade)));
      }
      if (args.semesterLabel !== undefined && String(args.semesterLabel).trim()) {
        data.semesterLabel = String(args.semesterLabel).trim();
      }
      if (args.credits !== undefined && Number.isFinite(Number(args.credits))) {
        data.credits = Math.max(0, Math.min(20, Math.round(Number(args.credits))));
      }
      if (args.targetGrade !== undefined && Number.isFinite(Number(args.targetGrade))) {
        data.targetGrade = Math.max(0, Math.min(5, Number(args.targetGrade)));
      }
      if (args.isArchived !== undefined) {
        data.isArchived = Boolean(args.isArchived);
      }
      return prisma.subject.update({
        where: { id: subjectId },
        data,
      });
    }

    case "delete_subject": {
      const subjectId = String(args.subjectId || args.id || "").trim();
      if (!subjectId) throw new Error("subjectId es obligatorio.");
      const access = await resolveSubjectAccess(subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("Materia no encontrada o sin permisos para eliminar.");
      }

      const existing = await prisma.subject.findUnique({
        where: { id: subjectId },
        select: {
          id: true,
          name: true,
          semesterLabel: true,
          isArchived: true,
          _count: {
            select: {
              notes: true,
              tasks: true,
              studyTopics: true,
              grades: true,
              campusAlerts: true,
            },
          },
          videoClips: {
            select: { storagePath: true, thumbnailPath: true },
          },
          audioCapsules: {
            select: { storagePath: true },
          },
        },
      });
      if (!existing) {
        throw new Error("Materia no encontrada.");
      }

      const clipPaths = existing.videoClips.flatMap((c) => [
        c.storagePath,
        c.thumbnailPath,
      ]);
      const audioPaths = existing.audioCapsules.map((a) => a.storagePath);

      await Promise.all([
        deleteStorageObjects(SESSION_CLIPS_BUCKET, clipPaths),
        deleteStorageObjects(AUDIO_CAPSULES_BUCKET, audioPaths),
      ]);

      const [memoryDel, doseDel, alertDel] = await prisma.$transaction([
        prisma.conceptMemoryState.deleteMany({
          where: { userId: auth.userId, subjectId },
        }),
        prisma.dailyConceptDoseItem.deleteMany({
          where: { userId: auth.userId, subjectId },
        }),
        prisma.campusAlert.deleteMany({
          where: { userId: auth.userId, subjectId },
        }),
        prisma.subject.delete({
          where: { id: subjectId },
        }),
      ]);

      return {
        deleted: true,
        subject: {
          id: existing.id,
          name: existing.name,
          semesterLabel: existing.semesterLabel,
          isArchived: existing.isArchived,
        },
        deletedCounts: {
          notes: existing._count.notes,
          tasks: existing._count.tasks,
          studyTopics: existing._count.studyTopics,
          grades: existing._count.grades,
          campusAlerts: Math.max(existing._count.campusAlerts, alertDel.count),
          memoryStates: memoryDel.count,
          doseItems: doseDel.count,
        },
      };
    }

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

    case "dispatch_daily_dose_push": {
      return await dispatchNextDailyDosePushForUser(auth.userId);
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

    case "upsert_session_subtopics": {
      const sessionId = String(args.sessionId || "").trim();
      if (!sessionId) throw new Error("sessionId es obligatorio.");

      const session = await prisma.classSession.findUnique({
        where: { id: sessionId },
        select: { id: true, subjectId: true, cohortId: true },
      });
      if (!session) throw new Error("Sesión no encontrada.");

      const access = await resolveSubjectAccess(session.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("No tienes permisos para editar los subtemas de esta sesión.");
      }

      const rawSubtopics = Array.isArray(args.subtopics) ? args.subtopics : [];
      if (rawSubtopics.length === 0) {
        throw new Error("subtopics debe contener al menos un subtema.");
      }

      const cohortId = session.cohortId ?? access.subject.cohortId ?? null;

      const normalizedSubtopics: Array<{
        existingId: string | null;
        parsed: ReturnType<typeof sessionSubtopicInputSchema.parse>;
      }> = [];
      for (let idx = 0; idx < rawSubtopics.length; idx++) {
        const raw = (rawSubtopics[idx] || {}) as Record<string, unknown>;
        let resolvedStudyTopicId: string | null = null;
        if (raw.studyTopicId) {
          const st = await prisma.studyTopic.findUnique({
            where: { id: String(raw.studyTopicId).trim() },
            select: { id: true, subjectId: true },
          });
          if (st && st.subjectId === session.subjectId) {
            resolvedStudyTopicId = st.id;
          }
        } else if (raw.studyTopicExternalKey) {
          const normTopicKey =
            normalizeExternalKey(String(raw.studyTopicExternalKey)) ||
            String(raw.studyTopicExternalKey).trim();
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

        const startSeconds =
          raw.startSeconds !== undefined && raw.startSeconds !== null
            ? Math.max(0, Math.round(Number(raw.startSeconds)))
            : raw.startMinute !== undefined && raw.startMinute !== null
            ? Math.max(0, Math.round(Number(raw.startMinute) * 60))
            : null;
        const endSeconds =
          raw.endSeconds !== undefined && raw.endSeconds !== null
            ? Math.max(0, Math.round(Number(raw.endSeconds)))
            : raw.endMinute !== undefined && raw.endMinute !== null
            ? Math.max(0, Math.round(Number(raw.endMinute) * 60))
            : null;

        const rawChecks = Array.isArray(raw.microChecks) ? raw.microChecks : [];
        const formattedChecks = rawChecks.map((mcRaw, cIdx) => {
          const mc = (mcRaw || {}) as Record<string, unknown>;
          const rawOpts = Array.isArray(mc.options) ? mc.options : [];
          const options = rawOpts
            .map((opt, oIdx) => {
              if (typeof opt === "string") {
                const text = opt.trim();
                return text ? { id: `opt-${oIdx + 1}`, text } : null;
              }
              if (opt && typeof opt === "object") {
                const oRec = opt as Record<string, unknown>;
                const text = String(oRec.text ?? "").trim();
                if (!text) return null;
                const id =
                  typeof oRec.id === "string" && oRec.id.trim()
                    ? oRec.id.trim()
                    : `opt-${oIdx + 1}`;
                return { id, text };
              }
              return null;
            })
            .filter((o): o is { id: string; text: string } => o !== null);

          let correctOptionId =
            typeof mc.correctOptionId === "string" && mc.correctOptionId.trim()
              ? mc.correctOptionId.trim()
              : "";
          if (!correctOptionId && typeof mc.correctIndex === "number") {
            const idxOpt = options[Math.round(mc.correctIndex)];
            correctOptionId = idxOpt?.id ?? options[0]?.id ?? "opt-1";
          }
          if (!correctOptionId) {
            correctOptionId = options[0]?.id ?? "opt-1";
          }

          return {
            externalKey:
              typeof mc.externalKey === "string" && mc.externalKey.trim()
                ? mc.externalKey.trim()
                : `mc_${cIdx + 1}`,
            orderIndex:
              mc.orderIndex !== undefined && mc.orderIndex !== null
                ? Math.max(0, Math.round(Number(mc.orderIndex)))
                : cIdx,
            prompt: String(mc.prompt ?? mc.question ?? "").trim(),
            options,
            correctOptionId,
            explanation: typeof mc.explanation === "string" ? mc.explanation.trim() : "",
          };
        });

        const parsed = sessionSubtopicInputSchema.parse({
          externalKey:
            typeof raw.externalKey === "string" && raw.externalKey.trim()
              ? raw.externalKey.trim()
              : null,
          studyTopicId: resolvedStudyTopicId,
          orderIndex:
            raw.orderIndex !== undefined && raw.orderIndex !== null
              ? Math.max(0, Math.round(Number(raw.orderIndex)))
              : idx,
          title: String(raw.title ?? "").trim(),
          plainSummary: typeof raw.plainSummary === "string" ? raw.plainSummary.trim() : "",
          keyTakeaways: Array.isArray(raw.keyTakeaways)
            ? raw.keyTakeaways.map((k) => String(k ?? "").trim()).filter(Boolean)
            : [],
          startSeconds,
          endSeconds,
          estimatedMinutes:
            raw.estimatedMinutes !== undefined && raw.estimatedMinutes !== null
              ? Number(raw.estimatedMinutes)
              : null,
          microChecks: formattedChecks,
        });

        normalizedSubtopics.push({
          existingId: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : null,
          parsed,
        });
      }

      const txResult = await prisma.$transaction(async (tx) => {
        const subtopicIds: string[] = [];

        for (const { existingId, parsed } of normalizedSubtopics) {
          const cleanExternalKey = parsed.externalKey?.trim() || null;
          const subtopicPayload = {
            sessionId: session.id,
            subjectId: session.subjectId,
            cohortId,
            studyTopicId: parsed.studyTopicId || null,
            externalKey: cleanExternalKey,
            orderIndex: parsed.orderIndex,
            title: parsed.title,
            plainSummary: parsed.plainSummary,
            keyTakeawaysJson: JSON.stringify(parsed.keyTakeaways),
            startSeconds: parsed.startSeconds ?? null,
            endSeconds: parsed.endSeconds ?? null,
            estimatedMinutes: parsed.estimatedMinutes ?? null,
          };

          let subtopicId: string;
          if (existingId) {
            const target = await tx.sessionSubtopic.findUnique({
              where: { id: existingId },
              select: { id: true, sessionId: true },
            });
            if (!target || target.sessionId !== session.id) {
              throw new Error("Subtema no encontrado en esta sesión.");
            }
            const updated = await tx.sessionSubtopic.update({
              where: { id: existingId },
              data: subtopicPayload,
              select: { id: true },
            });
            subtopicId = updated.id;
          } else if (cleanExternalKey) {
            const upserted = await tx.sessionSubtopic.upsert({
              where: {
                sessionId_externalKey: {
                  sessionId: session.id,
                  externalKey: cleanExternalKey,
                },
              },
              update: subtopicPayload,
              create: subtopicPayload,
              select: { id: true },
            });
            subtopicId = upserted.id;
          } else {
            const created = await tx.sessionSubtopic.create({
              data: subtopicPayload,
              select: { id: true },
            });
            subtopicId = created.id;
          }

          subtopicIds.push(subtopicId);

          if (parsed.microChecks.length > 0) {
            const incomingKeys = parsed.microChecks
              .map((mc) => mc.externalKey?.trim() || null)
              .filter((k): k is string => Boolean(k));

            if (incomingKeys.length === parsed.microChecks.length) {
              await tx.subtopicMicroCheck.deleteMany({
                where: {
                  subtopicId,
                  externalKey: { notIn: incomingKeys },
                },
              });

              for (let cIdx = 0; cIdx < parsed.microChecks.length; cIdx++) {
                const mc = parsed.microChecks[cIdx];
                const mcKey = mc.externalKey!.trim();
                const validCorrect = mc.options.some((o) => o.id === mc.correctOptionId)
                  ? mc.correctOptionId
                  : mc.options[0].id;
                await tx.subtopicMicroCheck.upsert({
                  where: {
                    subtopicId_externalKey: {
                      subtopicId,
                      externalKey: mcKey,
                    },
                  },
                  update: {
                    orderIndex: mc.orderIndex ?? cIdx,
                    prompt: mc.prompt,
                    optionsJson: JSON.stringify(mc.options),
                    correctOptionId: validCorrect,
                    explanation: mc.explanation,
                  },
                  create: {
                    subtopicId,
                    externalKey: mcKey,
                    orderIndex: mc.orderIndex ?? cIdx,
                    prompt: mc.prompt,
                    optionsJson: JSON.stringify(mc.options),
                    correctOptionId: validCorrect,
                    explanation: mc.explanation,
                  },
                });
              }
            }
          }
        }

        const updatedSession = await tx.classSession.update({
          where: { id: session.id },
          data: { packVersion: { increment: 1 } },
          select: { packVersion: true },
        });

        const savedSubtopics = await tx.sessionSubtopic.findMany({
          where: { id: { in: subtopicIds } },
          orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
          include: {
            microChecks: {
              orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
            },
          },
        });

        return {
          subtopicIds,
          packVersion: updatedSession.packVersion,
          subtopics: savedSubtopics.map((st) => ({
            id: st.id,
            sessionId: st.sessionId,
            subjectId: st.subjectId,
            cohortId: st.cohortId,
            studyTopicId: st.studyTopicId,
            externalKey: st.externalKey,
            orderIndex: st.orderIndex,
            title: st.title,
            plainSummary: st.plainSummary,
            keyTakeaways: parseSubtopicTakeaways(st.keyTakeawaysJson),
            startSeconds: st.startSeconds,
            endSeconds: st.endSeconds,
            estimatedMinutes: st.estimatedMinutes,
            microChecks: st.microChecks.map((mc) => ({
              id: mc.id,
              subtopicId: mc.subtopicId,
              externalKey: mc.externalKey,
              orderIndex: mc.orderIndex,
              prompt: mc.prompt,
              options: parseMicroCheckOptions(mc.optionsJson),
              correctOptionId: mc.correctOptionId,
              explanation: mc.explanation,
            })),
          })),
        };
      });

      return {
        sessionId: session.id,
        subtopicIds: txResult.subtopicIds,
        packVersion: txResult.packVersion,
        subtopics: txResult.subtopics,
      };
    }

    case "request_audio_capsule_upload": {
      const sessionId = String(args.sessionId || "").trim();
      const fileName = String(args.fileName || "").trim();
      if (!sessionId || !fileName) {
        throw new Error("sessionId y fileName son obligatorios.");
      }

      const session = await prisma.classSession.findUnique({
        where: { id: sessionId },
        select: { id: true, subjectId: true, cohortId: true },
      });
      if (!session) throw new Error("Sesión no encontrada.");

      const access = await resolveSubjectAccess(session.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("No tienes permisos para subir audio-cápsulas en esta sesión.");
      }

      const rawMime = String(args.contentType ?? args.mimeType ?? "").trim();
      if (!isAllowedAudioCapsuleMime(rawMime)) {
        throw new Error(
          "Formato de audio no permitido. Usa audio/ogg, audio/opus, audio/webm, audio/mpeg o audio/mp4."
        );
      }
      const contentType = normalizeAudioCapsuleMimeType(rawMime)!;

      const fileSizeBytes = Number(args.fileSizeBytes ?? 0);
      const sizeCheck = validateAudioCapsuleSize(fileSizeBytes);
      if (!sizeCheck.ok) {
        throw new Error(sizeCheck.error || "Tamaño de audio-cápsula inválido (máx. 10 MB).");
      }

      const storagePath = buildAudioCapsuleStoragePath({
        cohortId: session.cohortId ?? access.subject.cohortId ?? null,
        userId: auth.userId,
        sessionId: session.id,
        externalKey: args.externalKey ? String(args.externalKey) : null,
        fileName,
      });

      if (!isSafeAudioStoragePath(storagePath, session.id)) {
        throw new Error("Ruta de almacenamiento inválida para esta sesión.");
      }

      const signed = await createSignedUploadUrl(AUDIO_CAPSULES_BUCKET, storagePath);

      return {
        bucket: AUDIO_CAPSULES_BUCKET,
        method: "PUT",
        maxFileSizeBytes: MAX_AUDIO_CAPSULE_BYTES,
        storagePath: signed.storagePath,
        uploadUrl: signed.signedUrl,
        uploadToken: signed.token,
        contentType,
      };
    }

    case "upsert_audio_capsule": {
      const sessionId = String(args.sessionId || "").trim();
      if (!sessionId) throw new Error("sessionId es obligatorio.");

      const session = await prisma.classSession.findUnique({
        where: { id: sessionId },
        select: { id: true, subjectId: true, cohortId: true },
      });
      if (!session) throw new Error("Sesión no encontrada.");

      const access = await resolveSubjectAccess(session.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("No tienes permisos para registrar audio-cápsulas en esta sesión.");
      }

      const storagePath = String(args.storagePath || "").trim();
      if (!isSafeAudioStoragePath(storagePath, session.id)) {
        throw new Error("storagePath inválido o inseguro para esta sesión.");
      }

      const rawMime = String(args.mimeType ?? args.contentType ?? "audio/ogg; codecs=opus").trim();
      const mimeType = normalizeAudioCapsuleMimeType(rawMime);
      if (!mimeType) {
        throw new Error(
          "mimeType no permitido. Usa audio/ogg, audio/opus, audio/webm, audio/mpeg o audio/mp4."
        );
      }

      if (args.fileSizeBytes !== undefined) {
        const sizeCheck = validateAudioCapsuleSize(Number(args.fileSizeBytes));
        if (!sizeCheck.ok) {
          throw new Error(sizeCheck.error || "La audio-cápsula excede el máximo de 10 MB.");
        }
      }

      let resolvedSubtopicId: string | null = null;
      if (args.subtopicId) {
        const subtopic = await prisma.sessionSubtopic.findUnique({
          where: { id: String(args.subtopicId).trim() },
          select: { id: true, sessionId: true },
        });
        if (!subtopic || subtopic.sessionId !== session.id) {
          throw new Error("subtopicId no pertenece a esta sesión.");
        }
        resolvedSubtopicId = subtopic.id;
      } else if (args.subtopicExternalKey) {
        const rawKey = String(args.subtopicExternalKey).trim();
        const normKey = normalizeExternalKey(rawKey);
        const subtopic =
          (rawKey
            ? await prisma.sessionSubtopic.findUnique({
                where: {
                  sessionId_externalKey: { sessionId: session.id, externalKey: rawKey },
                },
                select: { id: true },
              })
            : null) ??
          (normKey && normKey !== rawKey
            ? await prisma.sessionSubtopic.findUnique({
                where: {
                  sessionId_externalKey: { sessionId: session.id, externalKey: normKey },
                },
                select: { id: true },
              })
            : null);
        if (subtopic) resolvedSubtopicId = subtopic.id;
      }

      const externalKey = normalizeAudioCapsuleExternalKey(
        args.externalKey ? String(args.externalKey) : null
      );
      const title = String(args.title || "").trim();
      if (!title) throw new Error("title es obligatorio.");

      const commonData = {
        subtopicId: resolvedSubtopicId,
        title,
        summary: args.summary ? String(args.summary).trim() : "",
        storageBucket: AUDIO_CAPSULES_BUCKET,
        storagePath,
        mimeType,
        bitrateKbps:
          args.bitrateKbps !== undefined && args.bitrateKbps !== null
            ? Math.max(1, Math.round(Number(args.bitrateKbps)))
            : null,
        durationSeconds: Math.max(0, Math.round(Number(args.durationSeconds) || 0)),
        fileSizeBytes:
          args.fileSizeBytes !== undefined
            ? Math.max(0, Math.round(Number(args.fileSizeBytes)))
            : 0,
        sha256Hash: args.sha256Hash ? String(args.sha256Hash).trim() || null : null,
        orderIndex:
          args.orderIndex !== undefined && !Number.isNaN(Number(args.orderIndex))
            ? Math.max(0, Math.round(Number(args.orderIndex)))
            : 0,
      };

      if (externalKey) {
        const existing = await prisma.sessionAudioCapsule.findUnique({
          where: {
            sessionId_externalKey: { sessionId: session.id, externalKey },
          },
          select: { id: true, storageBucket: true, storagePath: true },
        });
        if (existing) {
          const [updated] = await prisma.$transaction([
            prisma.sessionAudioCapsule.update({
              where: { id: existing.id },
              data: commonData,
            }),
            prisma.classSession.update({
              where: { id: session.id },
              data: { packVersion: { increment: 1 } },
            }),
          ]);

          if (existing.storagePath && existing.storagePath !== storagePath) {
            await deleteStorageObjects(
              existing.storageBucket || AUDIO_CAPSULES_BUCKET,
              [existing.storagePath]
            );
          }

          return toSessionAudioCapsuleViewItem(updated);
        }
      }

      const [created] = await prisma.$transaction([
        prisma.sessionAudioCapsule.create({
          data: {
            sessionId: session.id,
            subjectId: session.subjectId,
            cohortId: session.cohortId ?? access.subject.cohortId ?? null,
            externalKey,
            ...commonData,
          },
        }),
        prisma.classSession.update({
          where: { id: session.id },
          data: { packVersion: { increment: 1 } },
        }),
      ]);

      return toSessionAudioCapsuleViewItem(created);
    }

    case "list_audio_capsules": {
      if (args.sessionId) {
        const session = await prisma.classSession.findUnique({
          where: { id: String(args.sessionId) },
          select: { id: true, subjectId: true },
        });
        if (!session) throw new Error("Sesión no encontrada.");
        const access = await resolveSubjectAccess(session.subjectId, auth.userId);
        if (!access || !access.canView) throw new Error("Sin acceso a esta sesión.");
      } else if (args.subjectId) {
        const access = await resolveSubjectAccess(String(args.subjectId), auth.userId);
        if (!access || !access.canView) throw new Error("Sin acceso a esta materia.");
      } else if (args.subtopicId) {
        const subtopic = await prisma.sessionSubtopic.findUnique({
          where: { id: String(args.subtopicId) },
          select: { id: true, subjectId: true },
        });
        if (!subtopic) throw new Error("Subtema no encontrado.");
        const access = await resolveSubjectAccess(subtopic.subjectId, auth.userId);
        if (!access || !access.canView) throw new Error("Sin acceso a este subtema.");
      }

      const memberships = await prisma.cohortMember.findMany({
        where: { userId: auth.userId },
        select: { cohortId: true },
      });
      const cohortIds = memberships.map((m) => m.cohortId);

      const rows = await prisma.sessionAudioCapsule.findMany({
        where: {
          ...(args.sessionId ? { sessionId: String(args.sessionId) } : {}),
          ...(args.subjectId ? { subjectId: String(args.subjectId) } : {}),
          ...(args.subtopicId ? { subtopicId: String(args.subtopicId) } : {}),
          subject:
            cohortIds.length > 0
              ? { OR: [{ userId: auth.userId }, { cohortId: { in: cohortIds } }] }
              : { userId: auth.userId },
        },
        orderBy: [{ sessionId: "asc" }, { orderIndex: "asc" }, { createdAt: "asc" }],
      });

      return rows.map((r) => toSessionAudioCapsuleViewItem(r));
    }

    case "delete_audio_capsule": {
      const existing = await prisma.sessionAudioCapsule.findUnique({
        where: { id: String(args.capsuleId) },
        select: {
          id: true,
          sessionId: true,
          subjectId: true,
          storageBucket: true,
          storagePath: true,
        },
      });
      if (!existing) throw new Error("Audio-cápsula no encontrada.");

      const access = await resolveSubjectAccess(existing.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("No tienes permisos para eliminar esta audio-cápsula.");
      }

      await prisma.sessionAudioCapsule.delete({ where: { id: existing.id } });
      await deleteStorageObjects(AUDIO_CAPSULES_BUCKET, [existing.storagePath]);
      return { deleted: true, id: existing.id };
    }

    case "upsert_task_rubric_and_blocks": {
      const taskId = String(args.taskId || "").trim();
      if (!taskId) throw new Error("taskId es obligatorio.");

      const task = await prisma.taskAssignment.findUnique({
        where: { id: taskId },
        select: {
          id: true,
          subjectId: true,
          officialRubricRaw: true,
          rubricJson: true,
          survivalBlocksJson: true,
        },
      });
      if (!task) throw new Error("Actividad no encontrada.");

      const access = await resolveSubjectAccess(task.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("No tienes permisos para editar la rúbrica de esta actividad.");
      }

      let nextRubricJson = task.rubricJson;
      if (Array.isArray(args.criteria)) {
        const normalizedCriteria: RubricCriterion[] = args.criteria.map((c, idx) => {
          const rec = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
          return {
            id:
              typeof rec.id === "string" && rec.id.trim()
                ? rec.id.trim()
                : `crit-${idx + 1}`,
            title: String(rec.title ?? "").trim(),
            weightPct: Number(rec.weightPct ?? 0) || 0,
            plainMeaning:
              typeof rec.plainMeaning === "string" ? rec.plainMeaning.trim() : "",
            mustHaveChecklist: Array.isArray(rec.mustHaveChecklist)
              ? rec.mustHaveChecklist.map((s) => String(s ?? "").trim()).filter(Boolean)
              : [],
          };
        });
        nextRubricJson = serializeRubricJson(normalizedCriteria);
      }

      let nextSurvivalBlocksJson = task.survivalBlocksJson;
      if (Array.isArray(args.survivalBlocks)) {
        const normalizedBlocks: SurvivalBlock[] = args.survivalBlocks.map((b, idx) => {
          const rec = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
          return {
            id:
              typeof rec.id === "string" && rec.id.trim()
                ? rec.id.trim()
                : `block-${idx + 1}`,
            title: String(rec.title ?? "").trim(),
            minutes: Number(rec.minutes ?? 20),
            mode: rec.mode as SurvivalBlock["mode"],
            materials: Array.isArray(rec.materials)
              ? rec.materials.map((s) => String(s ?? "").trim()).filter(Boolean)
              : [],
            checklist: Array.isArray(rec.checklist)
              ? rec.checklist.map((s) => String(s ?? "").trim()).filter(Boolean)
              : [],
            criterionIds: Array.isArray(rec.criterionIds)
              ? rec.criterionIds.map((s) => String(s ?? "").trim()).filter(Boolean)
              : [],
          };
        });
        nextSurvivalBlocksJson = serializeSurvivalBlocksJson(normalizedBlocks);
      }

      const updated = await prisma.taskAssignment.update({
        where: { id: task.id },
        data: {
          ...(args.officialRubricRaw !== undefined
            ? { officialRubricRaw: String(args.officialRubricRaw ?? "") }
            : {}),
          rubricJson: nextRubricJson,
          survivalBlocksJson: nextSurvivalBlocksJson,
          packVersion: { increment: 1 },
        },
        select: {
          id: true,
          officialRubricRaw: true,
          rubricJson: true,
          survivalBlocksJson: true,
          packVersion: true,
        },
      });

      return {
        taskId: updated.id,
        officialRubricRaw: updated.officialRubricRaw,
        criteria: parseRubricJson(updated.rubricJson),
        survivalBlocks: parseSurvivalBlocksJson(updated.survivalBlocksJson),
        packVersion: updated.packVersion,
      };
    }

    case "run_task_group_synthesis": {
      const taskId = String(args.taskId || "").trim();
      if (!taskId) throw new Error("taskId es obligatorio.");

      const task = await prisma.taskAssignment.findUnique({
        where: { id: taskId },
        select: { id: true, subjectId: true, cohortId: true },
      });
      if (!task) throw new Error("Actividad no encontrada.");

      const access = await resolveSubjectAccess(task.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("Solo el Monitor o Co-Monitor puede generar la síntesis del grupo.");
      }
      if (!task.cohortId) {
        throw new Error("Esta actividad no pertenece a un grupo de carrera.");
      }

      const result = await generateTaskGroupSynthesisInternal({
        taskId: task.id,
        forceRegenerate: Boolean(args.forceRegenerate),
      });

      return {
        generated: result.generated,
        cached: result.cached,
        insufficientDrafts: Boolean(result.insufficientDrafts),
        minDraftsRequired: result.minDraftsRequired,
        currentDraftCount: result.currentDraftCount,
        synthesis: result.synthesis,
      };
    }

    case "get_task_group_synthesis": {
      const taskId = String(args.taskId || "").trim();
      if (!taskId) throw new Error("taskId es obligatorio.");

      const task = await prisma.taskAssignment.findUnique({
        where: { id: taskId },
        select: {
          id: true,
          subjectId: true,
          cohort: { select: { synthesisMinDrafts: true } },
          groupSynthesis: true,
        },
      });
      if (!task) throw new Error("Actividad no encontrada.");

      const access = await resolveSubjectAccess(task.subjectId, auth.userId);
      if (!access || !access.canView) {
        throw new Error("No tienes acceso a esta actividad.");
      }

      const currentDraftCount = await prisma.studentTaskDraft.count({
        where: {
          taskId: task.id,
          contentText: { not: "" },
        },
      });

      const minDraftsRequired = task.cohort?.synthesisMinDrafts ?? 3;
      const row = task.groupSynthesis;

      return {
        ready: Boolean(row),
        minDraftsRequired,
        currentDraftCount,
        synthesis: row
          ? {
              id: row.id,
              taskId: row.taskId,
              cohortId: row.cohortId,
              sourceDraftCount: row.sourceDraftCount,
              commonApproaches: parseJsonStringArray(row.commonApproachesJson),
              commonMistakes: parseJsonStringArray(row.commonMistakesJson),
              analogousExampleMarkdown: row.analogousExampleMarkdown,
              synthesisMarkdown: row.synthesisMarkdown,
              modelUsed: row.modelUsed,
              generatedAt: row.generatedAt,
              updatedAt: row.updatedAt,
            }
          : null,
      };
    }

    case "get_rubric_audit_summary": {
      const taskId = String(args.taskId || "").trim();
      if (!taskId) throw new Error("taskId es obligatorio.");

      const task = await prisma.taskAssignment.findUnique({
        where: { id: taskId },
        select: {
          id: true,
          subjectId: true,
          cohortId: true,
          rubricJson: true,
          socraticMaxReviews: true,
          cohort: { select: { socraticMaxReviewsPerTask: true } },
        },
      });
      if (!task) throw new Error("Actividad no encontrada.");

      const access = await resolveSubjectAccess(task.subjectId, auth.userId);
      if (!access || !access.canView) {
        throw new Error("No tienes acceso a esta actividad.");
      }

      const effectiveCohortId = task.cohortId ?? access.subject.cohortId ?? null;

      if (access.canManage && effectiveCohortId) {
        const reviews = await prisma.socraticRubricReview.findMany({
          where: {
            taskId: task.id,
            summaryFeedback: { not: "__PENDING__" },
          },
          select: {
            criteriaResultsJson: true,
          },
        });

        const countsByCriterion = new Map<
          string,
          {
            criterionId: string;
            criterionTitle: string;
            CUMPLIDO: number;
            PARCIAL: number;
            FALTANTE: number;
          }
        >();

        for (const crit of parseRubricJson(task.rubricJson)) {
          countsByCriterion.set(crit.id, {
            criterionId: crit.id,
            criterionTitle: crit.title,
            CUMPLIDO: 0,
            PARCIAL: 0,
            FALTANTE: 0,
          });
        }

        const totals = { CUMPLIDO: 0, PARCIAL: 0, FALTANTE: 0 };

        for (const review of reviews) {
          const results = parseJsonArrayOfObjects<{
            criterionId?: string;
            criterionTitle?: string;
            status?: string;
          }>(review.criteriaResultsJson);

          for (const item of results) {
            const criterionId = String(item.criterionId || "").trim();
            if (!criterionId) continue;
            const entry = countsByCriterion.get(criterionId) ?? {
              criterionId,
              criterionTitle: String(item.criterionTitle || criterionId).trim(),
              CUMPLIDO: 0,
              PARCIAL: 0,
              FALTANTE: 0,
            };
            const status = String(item.status || "").toUpperCase();
            if (status === "CUMPLIDO") {
              entry.CUMPLIDO += 1;
              totals.CUMPLIDO += 1;
            } else if (status === "FALTANTE") {
              entry.FALTANTE += 1;
              totals.FALTANTE += 1;
            } else {
              entry.PARCIAL += 1;
              totals.PARCIAL += 1;
            }
            countsByCriterion.set(criterionId, entry);
          }
        }

        return {
          mode: "COHORT_AGGREGATED",
          taskId: task.id,
          cohortId: effectiveCohortId,
          totalReviews: reviews.length,
          criteriaSummary: Array.from(countsByCriterion.values()),
          totals,
        };
      }

      const [progress, ownReviews] = await Promise.all([
        prisma.studentTaskProgress.findUnique({
          where: { userId_taskId: { userId: auth.userId, taskId: task.id } },
          select: { socraticQuotaOverride: true },
        }),
        prisma.socraticRubricReview.findMany({
          where: {
            taskId: task.id,
            userId: auth.userId,
            summaryFeedback: { not: "__PENDING__" },
          },
          orderBy: { attemptNumber: "desc" },
          select: {
            id: true,
            taskId: true,
            attemptNumber: true,
            draftSnapshotHash: true,
            criteriaResultsJson: true,
            summaryFeedback: true,
            modelUsed: true,
            createdAt: true,
          },
        }),
      ]);

      const maxReviews = Math.max(
        0,
        Math.min(
          50,
          Math.floor(
            Number(
              progress?.socraticQuotaOverride ??
                task.socraticMaxReviews ??
                task.cohort?.socraticMaxReviewsPerTask ??
                3
            )
          )
        )
      );
      const usedReviews = ownReviews.length;
      const remainingReviews = Math.max(0, maxReviews - usedReviews);

      return {
        mode: "SELF",
        taskId: task.id,
        reviews: ownReviews.map((row) => {
          const criteriaResults = parseJsonArrayOfObjects<{
            criterionId: string;
            criterionTitle: string;
            status: string;
            gapExplanation?: string;
            guidingQuestion?: string;
          }>(row.criteriaResultsJson);
          const overallStatus =
            criteriaResults.length === 0
              ? "PARCIAL"
              : criteriaResults.every((r) => r.status === "CUMPLIDO")
              ? "CUMPLIDO"
              : criteriaResults.every((r) => r.status === "FALTANTE")
              ? "FALTANTE"
              : "PARCIAL";

          return {
            id: row.id,
            taskId: row.taskId,
            attemptNumber: row.attemptNumber,
            draftSnapshotHash: row.draftSnapshotHash,
            overallStatus,
            criteriaResults,
            summaryFeedback: row.summaryFeedback,
            modelUsed: row.modelUsed,
            createdAt: row.createdAt,
          };
        }),
        quota: {
          maxReviews,
          usedReviews,
          remainingReviews,
        },
        remainingQuota: remainingReviews,
      };
    }

    case "get_cohort_friction_heatmap": {
      const cohortId = String(args.cohortId || "").trim();
      await requireCohortLeader(auth.userId, cohortId);

      const subjectId = args.subjectId ? String(args.subjectId).trim() || null : null;
      const windowDays =
        args.windowDays !== undefined && Number(args.windowDays) > 0
          ? Math.floor(Number(args.windowDays))
          : null;
      const sinceDate = windowDays
        ? new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000)
        : null;

      const [cohort, cohortActiveCount, subtopics, tasks, events, capsules] =
        await Promise.all([
          prisma.cohortGroup.findUnique({
            where: { id: cohortId },
            select: {
              id: true,
              name: true,
              frictionThresholdPct: true,
              frictionMinSamples: true,
            },
          }),
          prisma.cohortMember.count({ where: { cohortId } }),
          prisma.sessionSubtopic.findMany({
            where: {
              OR: [{ cohortId }, { session: { cohortId } }],
              ...(subjectId ? { subjectId } : {}),
            },
            select: {
              id: true,
              sessionId: true,
              subjectId: true,
              title: true,
              session: { select: { title: true } },
            },
            orderBy: [{ createdAt: "desc" }, { orderIndex: "asc" }],
          }),
          prisma.taskAssignment.findMany({
            where: {
              cohortId,
              ...(subjectId ? { subjectId } : {}),
            },
            select: {
              id: true,
              subjectId: true,
              title: true,
              rubricJson: true,
            },
          }),
          prisma.frictionTelemetryEvent.findMany({
            where: {
              cohortId,
              ...(subjectId ? { subjectId } : {}),
              ...(sinceDate ? { createdAt: { gte: sinceDate } } : {}),
            },
            select: {
              subtopicId: true,
              taskId: true,
              rubricCriterionId: true,
              signalType: true,
              targetKey: true,
              anonVoterHash: true,
            },
          }),
          prisma.remediationCapsule.findMany({
            where: {
              cohortId,
              ...(subjectId ? { subjectId } : {}),
            },
            select: {
              id: true,
              subtopicId: true,
              triggerKey: true,
              title: true,
              status: true,
              generatedAt: true,
            },
          }),
        ]);

      if (!cohort) {
        throw new Error("Grupo de carrera no encontrado.");
      }

      const thresholdPct = cohort.frictionThresholdPct ?? DEFAULT_FRICTION_THRESHOLD_PCT;
      const minSamples = cohort.frictionMinSamples ?? DEFAULT_FRICTION_MIN_SAMPLES;
      const isCohortKAnonymous = cohortActiveCount >= minSamples;

      const capsuleBySubtopicId = new Map<
        string,
        { id: string; title: string; status: string; generatedAt: Date }
      >();
      for (const c of capsules) {
        if (c.subtopicId) {
          capsuleBySubtopicId.set(c.subtopicId, {
            id: c.id,
            title: c.title,
            status: c.status,
            generatedAt: c.generatedAt,
          });
        }
      }

      const subtopicRows = subtopics
        .map((st) => {
          const targetKey = buildSubtopicTargetKey(st.id);
          const matching = events.filter(
            (e) => e.subtopicId === st.id || e.targetKey === targetKey
          );
          const uniqueAll = new Set(matching.map((e) => e.anonVoterHash)).size;
          const lostUnique = new Set(
            matching
              .filter((e) => e.signalType === "LOST_HERE")
              .map((e) => e.anonVoterHash)
          ).size;
          const missUnique = new Set(
            matching
              .filter((e) => e.signalType === "MICROCHECK_MISS")
              .map((e) => e.anonVoterHash)
          ).size;

          const evaluated = evaluateFrictionThreshold({
            uniqueAffectedCount: uniqueAll,
            cohortActiveCount,
            thresholdPct,
            minSamples,
          });

          return {
            subtopicId: st.id,
            sessionId: st.sessionId,
            subjectId: st.subjectId,
            title: st.title,
            sessionTitle: st.session.title,
            uniqueAffectedCount: evaluated.uniqueAffectedCount,
            frictionPct: evaluated.frictionPct,
            thresholdExceeded: evaluated.thresholdExceeded,
            isGranularSignalSuppressed: evaluated.isGranularSignalSuppressed,
            signalsByType: {
              LOST_HERE: evaluated.isGranularSignalSuppressed ? 0 : lostUnique,
              MICROCHECK_MISS: evaluated.isGranularSignalSuppressed ? 0 : missUnique,
            },
            remediationCapsule: capsuleBySubtopicId.get(st.id) ?? null,
          };
        })
        .sort((a, b) => b.frictionPct - a.frictionPct);

      const rubricRows: Array<{
        taskId: string;
        taskTitle: string;
        subjectId: string;
        criterionId: string;
        criterionTitle: string;
        uniqueAffectedCount: number;
        frictionPct: number;
        thresholdExceeded: boolean;
        isGranularSignalSuppressed: boolean;
      }> = [];

      for (const task of tasks) {
        const criteria = parseRubricJson(task.rubricJson);
        for (const crit of criteria) {
          const critTargetKey = buildRubricCriterionTargetKey(task.id, crit.id);
          const matching = events.filter(
            (e) =>
              (e.taskId === task.id && e.rubricCriterionId === crit.id) ||
              e.targetKey === critTargetKey
          );
          const uniqueCount = new Set(matching.map((e) => e.anonVoterHash)).size;
          const evaluated = evaluateFrictionThreshold({
            uniqueAffectedCount: uniqueCount,
            cohortActiveCount,
            thresholdPct,
            minSamples,
          });

          if (uniqueCount > 0 || evaluated.thresholdExceeded) {
            rubricRows.push({
              taskId: task.id,
              taskTitle: task.title,
              subjectId: task.subjectId,
              criterionId: crit.id,
              criterionTitle: crit.title,
              uniqueAffectedCount: evaluated.uniqueAffectedCount,
              frictionPct: evaluated.frictionPct,
              thresholdExceeded: evaluated.thresholdExceeded,
              isGranularSignalSuppressed: evaluated.isGranularSignalSuppressed,
            });
          }
        }
      }

      return {
        cohortId: cohort.id,
        cohortName: cohort.name,
        cohortActiveCount,
        frictionThresholdPct: thresholdPct,
        frictionMinSamples: minSamples,
        isCohortKAnonymous,
        subtopics: subtopicRows,
        rubricCriteria: rubricRows.sort((a, b) => b.frictionPct - a.frictionPct),
      };
    }

    case "generate_or_get_remediation_capsule": {
      const cohortId = String(args.cohortId || "").trim();
      const subtopicId = String(args.subtopicId || "").trim();
      if (!cohortId || !subtopicId) {
        throw new Error("cohortId y subtopicId son obligatorios.");
      }

      await requireCohortLeader(auth.userId, cohortId);

      const subtopic = await prisma.sessionSubtopic.findUnique({
        where: { id: subtopicId },
        select: { id: true, subjectId: true },
      });
      if (!subtopic) {
        throw new Error("Subtema no encontrado.");
      }

      const access = await resolveSubjectAccess(subtopic.subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("No tienes permisos para gestionar la nivelación de este subtema.");
      }

      return evaluateRemediationThresholdInternal({
        cohortId,
        subtopicId,
        force: Boolean(args.forceRegenerate),
      });
    }

    case "upsert_remediation_capsule": {
      const subtopicId = args.subtopicId ? String(args.subtopicId).trim() || null : null;
      const sessionIdInput = args.sessionId ? String(args.sessionId).trim() || null : null;
      const subjectIdInput = args.subjectId ? String(args.subjectId).trim() || null : null;

      const [subtopicRow, sessionRow] = await Promise.all([
        subtopicId
          ? prisma.sessionSubtopic.findUnique({
              where: { id: subtopicId },
              select: {
                id: true,
                sessionId: true,
                subjectId: true,
                cohortId: true,
                studyTopicId: true,
              },
            })
          : null,
        sessionIdInput
          ? prisma.classSession.findUnique({
              where: { id: sessionIdInput },
              select: { id: true, subjectId: true, cohortId: true },
            })
          : null,
      ]);

      if (subtopicId && !subtopicRow) throw new Error("Subtema no encontrado.");
      if (sessionIdInput && !sessionRow) throw new Error("Sesión no encontrada.");

      const subjectId =
        subjectIdInput || subtopicRow?.subjectId || sessionRow?.subjectId || "";
      if (!subjectId) {
        throw new Error("subjectId es obligatorio (o indica subtopicId / sessionId).");
      }

      const access = await resolveSubjectAccess(subjectId, auth.userId);
      if (!access || !access.canManage) {
        throw new Error("No tienes permisos para publicar cápsulas en esta materia.");
      }

      const cohortId =
        (args.cohortId ? String(args.cohortId).trim() : "") ||
        subtopicRow?.cohortId ||
        sessionRow?.cohortId ||
        access.subject.cohortId ||
        "";
      if (!cohortId) {
        throw new Error("cohortId es obligatorio para publicar una Cápsula de Nivelación.");
      }

      await requireCohortLeader(auth.userId, cohortId);

      const resolvedSessionId = sessionIdInput ?? subtopicRow?.sessionId ?? null;
      const resolvedStudyTopicId = args.studyTopicId
        ? String(args.studyTopicId).trim() || null
        : subtopicRow?.studyTopicId ?? null;

      const triggerKey =
        (args.triggerKey ? String(args.triggerKey).trim() : "") ||
        (subtopicId
          ? buildSubtopicTargetKey(subtopicId)
          : resolvedSessionId
          ? `session:${resolvedSessionId}`
          : `subject:${subjectId}`);

      const title = String(args.title || "").trim();
      if (!title) throw new Error("title es obligatorio.");

      const status = args.status === "ARCHIVED" ? "ARCHIVED" : "PUBLISHED";
      const quickCheckJson = JSON.stringify(
        Array.isArray(args.quickCheck) ? args.quickCheck : []
      );
      const modelUsed =
        typeof args.modelUsed === "string" &&
        args.modelUsed.trim() &&
        !args.modelUsed.includes("2.5-flash")
          ? args.modelUsed.trim()
          : "gemini-3.5-flash";

      const dataPayload = {
        subjectId,
        sessionId: resolvedSessionId,
        subtopicId,
        studyTopicId: resolvedStudyTopicId,
        title,
        explanationMarkdown:
          args.explanationMarkdown !== undefined
            ? String(args.explanationMarkdown)
            : "",
        workedAnalogy:
          args.workedAnalogy !== undefined ? String(args.workedAnalogy) : "",
        quickCheckJson,
        triggerFrictionPct:
          args.triggerFrictionPct !== undefined
            ? Math.max(0, Math.min(100, Number(args.triggerFrictionPct) || 0))
            : 0,
        triggerSampleCount:
          args.triggerSampleCount !== undefined
            ? Math.max(0, Math.round(Number(args.triggerSampleCount) || 0))
            : 0,
        modelUsed,
        status,
        generatedAt: new Date(),
      };

      const saved = await prisma.remediationCapsule.upsert({
        where: {
          cohortId_triggerKey: {
            cohortId,
            triggerKey,
          },
        },
        update: dataPayload,
        create: {
          cohortId,
          triggerKey,
          ...dataPayload,
        },
      });

      return serializeRemediationCapsuleRow(saved);
    }

    case "upsert_campus_alert": {
      const externalKey = String(args.externalKey || "").trim();
      const title = String(args.title || "").trim();
      if (!externalKey || !title) {
        throw new Error("externalKey y title son obligatorios.");
      }

      const subjectId =
        args.subjectId !== undefined && args.subjectId !== null && String(args.subjectId).trim()
          ? String(args.subjectId).trim()
          : null;
      if (subjectId) {
        const access = await resolveSubjectAccess(subjectId, auth.userId);
        if (!access || !access.canView) {
          throw new Error("Materia no encontrada o sin acceso.");
        }
      }

      const category =
        args.category !== undefined && String(args.category).trim()
          ? String(args.category).trim()
          : "ANNOUNCEMENT";
      const summary =
        args.summary !== undefined ? String(args.summary) : "";
      const campusUrl =
        args.campusUrl !== undefined && args.campusUrl !== null && String(args.campusUrl).trim()
          ? String(args.campusUrl).trim()
          : null;

      const existing = await prisma.campusAlert.findUnique({
        where: {
          userId_externalKey: {
            userId: auth.userId,
            externalKey,
          },
        },
      });

      const contentChanged =
        !existing ||
        existing.title !== title ||
        existing.summary !== summary ||
        existing.category !== category ||
        existing.campusUrl !== campusUrl ||
        existing.subjectId !== subjectId;

      return prisma.campusAlert.upsert({
        where: {
          userId_externalKey: {
            userId: auth.userId,
            externalKey,
          },
        },
        update: {
          subjectId,
          category,
          title,
          summary,
          campusUrl,
          ...(contentChanged ? { isRead: false } : {}),
        },
        create: {
          userId: auth.userId,
          subjectId,
          externalKey,
          category,
          title,
          summary,
          campusUrl,
          isRead: false,
        },
      });
    }

    case "list_campus_alerts": {
      const unreadOnly = Boolean(args.unreadOnly);
      return prisma.campusAlert.findMany({
        where: {
          userId: auth.userId,
          ...(unreadOnly ? { isRead: false } : {}),
        },
        orderBy: [{ isRead: "asc" }, { createdAt: "desc" }],
        include: {
          subject: {
            select: {
              id: true,
              name: true,
              emoji: true,
              color: true,
            },
          },
        },
      });
    }

    case "delete_campus_alert": {
      const id = String(args.id || args.alertId || "").trim();
      const rawKey = String(args.externalKey || "").trim();
      if (!id && !rawKey) {
        throw new Error("Debes enviar id o externalKey de la alerta.");
      }

      const candidateKeys = rawKey
        ? Array.from(
            new Set([rawKey, normalizeExternalKey(rawKey)].filter(Boolean) as string[])
          )
        : [];

      const existing = id
        ? await prisma.campusAlert.findFirst({
            where: { id, userId: auth.userId },
          })
        : await prisma.campusAlert.findFirst({
            where: {
              userId: auth.userId,
              externalKey: { in: candidateKeys },
            },
          });

      if (!existing) {
        throw new Error("Alerta del campus no encontrada.");
      }

      await prisma.campusAlert.delete({ where: { id: existing.id } });

      return {
        deleted: true,
        alert: {
          id: existing.id,
          externalKey: existing.externalKey,
          title: existing.title,
          category: existing.category,
          subjectId: existing.subjectId,
        },
      };
    }

    case "sync_subject_grades": {
      const subjectId = String(args.subjectId || "").trim();
      if (!subjectId) throw new Error("subjectId es obligatorio.");
      const access = await resolveSubjectAccess(subjectId, auth.userId);
      if (!access || !access.canView) {
        throw new Error("Materia no encontrada o sin acceso.");
      }

      if (!Array.isArray(args.items)) {
        throw new Error("items debe ser un arreglo de evaluaciones.");
      }

      const normalizedItems = args.items.map((raw) => {
        const obj = (raw || {}) as Record<string, unknown>;
        const itemName = String(obj.name || "").trim();
        if (!itemName) throw new Error("Cada ítem debe tener name.");
        const weight = Number(obj.weight);
        if (!Number.isFinite(weight) || weight < 0) {
          throw new Error(`Peso inválido para ${itemName}.`);
        }
        const maxScore =
          obj.maxScore !== undefined && Number.isFinite(Number(obj.maxScore)) && Number(obj.maxScore) > 0
            ? Number(obj.maxScore)
            : 5.0;
        const score =
          obj.score !== undefined && obj.score !== null && Number.isFinite(Number(obj.score))
            ? Number(obj.score)
            : null;
        return {
          name: itemName,
          weight,
          score,
          maxScore,
        };
      });

      const hasTargetGrade =
        args.targetGrade !== undefined && Number.isFinite(Number(args.targetGrade));
      const currentSubject = hasTargetGrade
        ? null
        : await prisma.subject.findUnique({
            where: { id: subjectId },
            select: { targetGrade: true },
          });
      const nextTargetGrade = hasTargetGrade
        ? Math.max(0, Math.min(5, Number(args.targetGrade)))
        : (currentSubject?.targetGrade ?? 4.3);

      const createdItems = await prisma.$transaction(async (tx) => {
        if (hasTargetGrade) {
          await tx.subject.update({
            where: { id: subjectId },
            data: { targetGrade: nextTargetGrade },
          });
        }

        await tx.gradeItem.deleteMany({
          where: access.subject.cohortId
            ? { subjectId, userId: auth.userId }
            : { subjectId, OR: [{ userId: auth.userId }, { userId: null }] },
        });

        const rows = [];
        for (const item of normalizedItems) {
          const created = await tx.gradeItem.create({
            data: {
              userId: auth.userId,
              subjectId,
              name: item.name,
              weightPercent: item.weight,
              score: item.score,
              maxScore: item.maxScore,
            },
          });
          rows.push(created);
        }
        return rows;
      });

      const survival = computeGradeSurvival(
        createdItems.map((row) => ({
          id: row.id,
          name: row.name,
          weight: row.weightPercent,
          score: row.score,
          maxScore: row.maxScore,
        })),
        nextTargetGrade
      );

      return {
        subjectId,
        targetGrade: nextTargetGrade,
        itemsCount: createdItems.length,
        items: createdItems,
        survival,
      };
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
