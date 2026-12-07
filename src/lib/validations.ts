import { z } from "zod";
import { FLASHCARD_BG_KEYS, FLASHCARD_PASTEL_KEYS } from "./flashcards";
import { parseCalendarDate } from "./utils";

// ============================================================================
// CONSTANTES DE DISEÑO APPLE HIG
// ============================================================================

export const APPLE_COLORS = [
  { name: "Azul iOS", hex: "#007AFF" },
  { name: "Índigo", hex: "#5856D6" },
  { name: "Esmeralda", hex: "#34C759" },
  { name: "Naranja", hex: "#FF9500" },
  { name: "Rosa / Rojo", hex: "#FF2D55" },
  { name: "Morado", hex: "#AF52DE" },
  { name: "Turquesa", hex: "#5AC8FA" },
] as const;

export const MASTERY_LEVELS = {
  RED_HARD: {
    key: "RED_HARD",
    label: "Me cuesta",
    shortLabel: "Cuesta",
    emoji: "🔴",
    bg: "bg-[#FF3B30]/10",
    text: "text-[#FF3B30]",
    border: "border-[#FF3B30]/20",
    dot: "bg-[#FF3B30]",
  },
  YELLOW_MEDIUM: {
    key: "YELLOW_MEDIUM",
    label: "Repasando",
    shortLabel: "Repasando",
    emoji: "🟡",
    bg: "bg-[#FF9500]/10",
    text: "text-[#FF9500]",
    border: "border-[#FF9500]/20",
    dot: "bg-[#FF9500]",
  },
  GREEN_READY: {
    key: "GREEN_READY",
    label: "Listo para el parcial",
    shortLabel: "Listo",
    emoji: "🟢",
    bg: "bg-[#34C759]/10",
    text: "text-[#34C759]",
    border: "border-[#34C759]/20",
    dot: "bg-[#34C759]",
  },
} as const;

export type MasteryLevelKey = keyof typeof MASTERY_LEVELS;

export const STUDY_METHODS = {
  FREE: {
    id: "FREE",
    name: "Modo Libre",
    shortName: "Libre",
    emoji: "📝",
    tagline: "Apunte clásico y flexible con listas, tareas y enlaces.",
  },
  CORNELL: {
    id: "CORNELL",
    name: "Método Cornell",
    shortName: "Cornell",
    emoji: "🗂️",
    tagline: "Divide tu estudio en Ideas Clave, Apuntes de clase y un Resumen final.",
  },
  FEYNMAN: {
    id: "FEYNMAN",
    name: "Método Feynman",
    shortName: "Feynman",
    emoji: "🧠",
    tagline: "La mejor forma de entender algo es explicarlo con tus palabras sin enredos.",
  },
} as const;

export type StudyMethodKey = keyof typeof STUDY_METHODS;

export const TASK_TYPES = {
  EXAM: { label: "Parcial / Examen", shortLabel: "Parcial", emoji: "🎯", color: "bg-red-50 text-red-700" },
  HOMEWORK: { label: "Taller / Entrega", shortLabel: "Taller", emoji: "💼", color: "bg-blue-50 text-blue-700" },
  QUIZ: { label: "Quiz", shortLabel: "Quiz", emoji: "⚡", color: "bg-amber-50 text-amber-700" },
  READING: { label: "Lectura", shortLabel: "Lectura", emoji: "📖", color: "bg-purple-50 text-purple-700" },
} as const;

export type TaskTypeKey = keyof typeof TASK_TYPES;

export const BLOCK_TYPES = {
  UNIVERSITY_CLASS: {
    id: "UNIVERSITY_CLASS",
    label: "Clase U",
    emoji: "🎓",
    description: "Materia de tu carrera universitaria",
  },
  HABIT: {
    id: "HABIT",
    label: "Hábito Diario",
    emoji: "🔥",
    description: "Rutina personal con racha de días",
  },
  EXTERNAL_STUDY: {
    id: "EXTERNAL_STUDY",
    label: "Estudio Externo",
    emoji: "🚀",
    description: "Cursos, proyectos y roadmaps autónomos",
  },
} as const;

export type BlockTypeKey = keyof typeof BLOCK_TYPES;

export const RESOURCE_TYPES = [
  { id: "VIDEO", label: "Video / Playlist", emoji: "📺" },
  { id: "COURSE", label: "Curso Online", emoji: "💻" },
  { id: "BOOK", label: "Libro / Documento", emoji: "📖" },
  { id: "PROJECT", label: "Proyecto / Práctica", emoji: "🛠️" },
  { id: "HABIT_ROUTINE", label: "Rutina de Hábito", emoji: "⚡" },
] as const;

export const DAYS_OF_WEEK = [
  { id: 1, name: "Lunes", short: "Lun" },
  { id: 2, name: "Martes", short: "Mar" },
  { id: 3, name: "Miércoles", short: "Mié" },
  { id: 4, name: "Jueves", short: "Jue" },
  { id: 5, name: "Viernes", short: "Vie" },
  { id: 6, name: "Sábado", short: "Sáb" },
  { id: 7, name: "Domingo", short: "Dom" },
] as const;

// ============================================================================
// ESQUEMAS DE VALIDACIÓN ZOD
// ============================================================================

export const subjectSchema = z.object({
  name: z.string().trim().min(1, "El nombre de la materia es obligatorio"),
  emoji: z.string().default("📚"),
  color: z.string().default("#007AFF"),
  teacherName: z.string().optional().nullable(),
  defaultRoom: z.string().optional().nullable(),
  passingGrade: z.coerce.number().min(0).max(10).default(3.0),
});

export const updateSubjectSchema = z.object({
  name: z.string().trim().min(1, "El nombre de la materia es obligatorio").optional(),
  emoji: z.string().optional(),
  color: z.string().optional(),
  teacherName: z.string().optional().nullable(),
  defaultRoom: z.string().optional().nullable(),
  passingGrade: z.coerce.number().min(0).max(10).optional(),
});

export const scheduleBlockSchema = z.object({
  subjectId: z.string().optional().nullable(),
  blockType: z.enum(["UNIVERSITY_CLASS", "HABIT", "EXTERNAL_STUDY"]).default("UNIVERSITY_CLASS"),
  customTitle: z.string().optional().nullable(),
  emoji: z.string().optional().nullable(),
  color: z.string().optional().nullable(),
  externalUrl: z.string().optional().nullable(),
  resourceType: z.string().optional().nullable(),
  dayOfWeek: z.coerce.number().int().min(1).max(7).optional(),
  daysOfWeek: z.array(z.coerce.number().int().min(1).max(7)).optional(),
  startTime: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, "Formato HH:MM inválido"),
  endTime: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, "Formato HH:MM inválido"),
  room: z.string().optional().nullable(),
});

export const notePageSchema = z.object({
  subjectId: z.string().min(1),
  title: z.string().trim().min(1, "El título del apunte es obligatorio"),
  studyMethod: z.enum(["FREE", "CORNELL", "FEYNMAN"]).default("FREE"),
  masteryLevel: z.enum(["RED_HARD", "YELLOW_MEDIUM", "GREEN_READY"]).default("YELLOW_MEDIUM"),
  isFavorite: z.boolean().default(false),
  freeContent: z.string().default(""),
  cornellCues: z.string().default(""),
  cornellSummary: z.string().default(""),
  feynmanSimple: z.string().default(""),
  feynmanGaps: z.string().default(""),
  feynmanExample: z.string().default(""),
  attachmentsJson: z.string().default("[]"),
  tagsJson: z.string().default("[]"),
});

export const updateNotePageSchema = z.object({
  subjectId: z.string().min(1).optional(),
  title: z.string().trim().min(1, "El título del apunte es obligatorio").optional(),
  studyMethod: z.enum(["FREE", "CORNELL", "FEYNMAN"]).optional(),
  masteryLevel: z.enum(["RED_HARD", "YELLOW_MEDIUM", "GREEN_READY"]).optional(),
  isFavorite: z.boolean().optional(),
  freeContent: z.string().optional(),
  cornellCues: z.string().optional(),
  cornellSummary: z.string().optional(),
  feynmanSimple: z.string().optional(),
  feynmanGaps: z.string().optional(),
  feynmanExample: z.string().optional(),
  attachmentsJson: z.string().optional(),
  tagsJson: z.string().optional(),
});

export const taskAssignmentSchema = z.object({
  subjectId: z.string().min(1),
  title: z.string().trim().min(1, "El título de la entrega es obligatorio"),
  type: z.enum(["EXAM", "HOMEWORK", "QUIZ", "READING"]).default("HOMEWORK"),
  dueDate: z.preprocess((val) => parseCalendarDate(val) ?? val, z.date()),
  dueTime: z
    .string()
    .regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, "Formato HH:MM inválido")
    .default("23:59"),
  description: z.string().default(""),
  resourcesJson: z.string().default("[]"),
  guideNoteId: z.string().optional().nullable(),
  isCompleted: z.boolean().default(false),
});

export const updateTaskAssignmentSchema = z.object({
  subjectId: z.string().min(1).optional(),
  title: z.string().trim().min(1, "El título de la entrega es obligatorio").optional(),
  type: z.enum(["EXAM", "HOMEWORK", "QUIZ", "READING"]).optional(),
  dueDate: z.preprocess((val) => parseCalendarDate(val) ?? val, z.date()).optional(),
  dueTime: z
    .string()
    .regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, "Formato HH:MM inválido")
    .optional(),
  description: z.string().optional(),
  resourcesJson: z.string().optional(),
  guideNoteId: z.string().optional().nullable(),
  isCompleted: z.boolean().optional(),
});

export const gradeItemSchema = z.object({
  subjectId: z.string().min(1),
  name: z.string().trim().min(1, "El nombre del corte es obligatorio"),
  weightPercent: z.coerce.number().min(1).max(100),
  score: z.coerce.number().min(0).max(10).optional().nullable(),
  maxScore: z.coerce.number().default(5.0),
});

export const updateGradeItemSchema = z.object({
  subjectId: z.string().min(1).optional(),
  name: z.string().trim().min(1, "El nombre del corte es obligatorio").optional(),
  weightPercent: z.coerce.number().min(1).max(100).optional(),
  score: z.coerce.number().min(0).max(10).optional().nullable(),
  maxScore: z.coerce.number().optional(),
});

export const GEMINI_AVAILABLE_MODELS = [
  { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash", tagline: "Recomendado: Ultrarrápido, inteligente y estable" },
  { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", tagline: "Última generación: Máxima capacidad de razonamiento" },
  { id: "gemini-flash-latest", name: "Gemini Flash (Latest)", tagline: "Siempre la versión Flash más reciente" },
] as const;

export const aiSettingsSchema = z.object({
  geminiApiKey: z.string().trim().optional(),
  modelName: z.string().default("gemini-3.5-flash"),
  enableBrowserNotifications: z.boolean().default(true),
  studentGoal: z.string().optional().nullable(),
});

// ============================================================================
// ============================================================================
// CONSTANTES Y ESQUEMAS: BIBLIOTECA DE LIBROS (LIBRARY BOOKS)
// ============================================================================

export const BOOK_FORMATS = [
  "PDF",
  "EPUB",
  "MOBI",
  "AZW3",
  "FB2",
  "CBZ",
  "DOCX",
  "MD",
  "TXT",
  "HTML",
] as const;

export type BookFormat = (typeof BOOK_FORMATS)[number];

export const BOOK_STATUSES = ["UNREAD", "READING", "FINISHED"] as const;
export type BookStatus = (typeof BOOK_STATUSES)[number];

export const BOOK_HIGHLIGHT_COLORS = ["yellow", "green", "blue", "pink", "purple"] as const;
export type BookHighlightColor = (typeof BOOK_HIGHLIGHT_COLORS)[number];

export const BOOK_STORAGE_MODES = ["SUPABASE_CLOUD", "LOCAL_INDEXEDDB"] as const;
export type BookStorageMode = (typeof BOOK_STORAGE_MODES)[number];

export const libraryBookCreateSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  title: z.string().trim().min(1, "El título del libro es obligatorio").max(200),
  author: z.string().trim().max(160).optional().nullable(),
  format: z.enum(BOOK_FORMATS),
  fileName: z.string().trim().min(1).max(260),
  fileSizeBytes: z.number().int().min(1),
  fileHash: z.string().trim().max(128).optional().nullable(),
  storagePath: z.string().trim().max(500).optional().nullable(),
  storageMode: z.enum(BOOK_STORAGE_MODES).default("SUPABASE_CLOUD"),
  coverDataUrl: z.string().max(400_000).optional().nullable(),
  subjectId: z.string().trim().optional().nullable(),
  collectionName: z.string().trim().max(80).optional().nullable(),
  totalPages: z.number().int().min(1).optional().nullable(),
});

export const libraryBookUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  author: z.string().trim().max(160).optional().nullable(),
  subjectId: z.string().trim().optional().nullable(),
  status: z.enum(BOOK_STATUSES).optional(),
  isFavorite: z.boolean().optional(),
  collectionName: z.string().trim().max(80).optional().nullable(),
  coverDataUrl: z.string().max(400_000).optional().nullable(),
});

export const readingProgressSchema = z.object({
  lastLocation: z.string().max(2000).optional().nullable(),
  currentPage: z.number().int().min(1).optional(),
  totalPages: z.number().int().min(1).optional().nullable(),
  progressPercent: z.number().min(0).max(100).optional(),
  readingSecondsDelta: z.number().int().min(0).max(86400).optional(),
  pagesReadDelta: z.number().int().min(0).max(5000).optional(),
  prefsJson: z.string().max(4000).optional(),
  status: z.enum(BOOK_STATUSES).optional(),
});

export const bookHighlightCreateSchema = z.object({
  bookId: z.string().min(1),
  color: z.enum(BOOK_HIGHLIGHT_COLORS).default("yellow"),
  quote: z.string().trim().min(1, "El texto subrayado es obligatorio").max(10000),
  note: z.string().trim().max(4000).optional().nullable(),
  location: z.string().min(1).max(2000),
  chapterLabel: z.string().trim().max(200).optional().nullable(),
  pageNumber: z.number().int().min(1).optional().nullable(),
});

export const bookBookmarkCreateSchema = z.object({
  bookId: z.string().min(1),
  label: z.string().trim().min(1).max(200),
  location: z.string().min(1).max(2000),
  pageNumber: z.number().int().min(1).optional().nullable(),
});

// ============================================================================
// AUTENTICACIÓN Y CUENTAS DE ESTUDIANTES
// ============================================================================

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Ingresa un correo electrónico válido"),
  password: z.string().min(1, "Ingresa tu contraseña"),
});

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Tu nombre debe tener al menos 2 caracteres")
    .max(80, "Tu nombre es demasiado largo"),
  email: z.string().trim().toLowerCase().email("Ingresa un correo electrónico válido"),
  password: z
    .string()
    .min(8, "La contraseña debe tener al menos 8 caracteres")
    .max(100, "La contraseña es demasiado larga"),
  career: z.string().trim().max(100).optional().nullable(),
  semester: z.string().trim().max(40).optional().nullable(),
  inviteCode: z.string().trim().max(32).optional().nullable(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;

// ============================================================================
// ESTUDIO DE FLASHCARDS (MAZOS Y TARJETAS PASTEL)
// ============================================================================

const optionalNullableIdSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (typeof val !== "string") return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  });

export const flashcardPastelColorSchema = z.enum(FLASHCARD_PASTEL_KEYS);
export const flashcardBgStyleSchema = z.enum(FLASHCARD_BG_KEYS);

export const flashcardDeckSchema = z.object({
  title: z.string().trim().min(1, "El nombre del mazo es obligatorio").max(120),
  description: z.string().trim().max(400).optional().nullable(),
  emoji: z.string().trim().min(1).max(8).default("🗂️"),
  color: flashcardPastelColorSchema.default("pearl"),
  subjectId: optionalNullableIdSchema.optional(),
});

export const flashcardDeckUpdateSchema = z.object({
  title: z.string().trim().min(1, "El nombre del mazo es obligatorio").max(120).optional(),
  description: z.string().trim().max(400).optional().nullable(),
  emoji: z.string().trim().min(1).max(8).optional(),
  color: flashcardPastelColorSchema.optional(),
  subjectId: optionalNullableIdSchema.optional(),
});

export const flashcardItemSchema = z.object({
  front: z.string().trim().min(1, "El frente de la tarjeta es obligatorio").max(2000),
  back: z.string().trim().min(1, "El reverso de la tarjeta es obligatorio").max(4000),
  hint: z.string().trim().max(500).optional().nullable(),
  color: flashcardPastelColorSchema.default("pearl"),
  backgroundStyle: flashcardBgStyleSchema.default("solid"),
  backgroundImageUrl: z.union([z.string().max(1_500_000), z.null(), z.undefined()]).optional(),
  subjectId: optionalNullableIdSchema.optional(),
  deckId: optionalNullableIdSchema.optional(),
  tags: z.array(z.string().trim().max(32)).max(10).optional(),
  isFavorite: z.boolean().optional(),
});

export const flashcardItemUpdateSchema = z.object({
  front: z.string().trim().min(1, "El frente de la tarjeta es obligatorio").max(2000).optional(),
  back: z.string().trim().min(1, "El reverso de la tarjeta es obligatorio").max(4000).optional(),
  hint: z.string().trim().max(500).optional().nullable(),
  color: flashcardPastelColorSchema.optional(),
  backgroundStyle: flashcardBgStyleSchema.optional(),
  backgroundImageUrl: z.union([z.string().max(1_500_000), z.null(), z.undefined()]).optional(),
  subjectId: optionalNullableIdSchema.optional(),
  deckId: optionalNullableIdSchema.optional(),
  tags: z.array(z.string().trim().max(32)).max(10).optional(),
  isFavorite: z.boolean().optional(),
});

export const flashcardReviewRatingSchema = z.enum(["again", "hard", "good", "easy"]);

// ============================================================================
// GRUPOS DE CARRERA (COHORTES) Y MODO SENCILLO
// ============================================================================

export const COHORT_ROLES = ["MONITOR", "CO_MONITOR", "STUDENT"] as const;
export const UI_MODES = ["SIMPLE", "FULL"] as const;

export const cohortCreateSchema = z.object({
  name: z.string().trim().min(2, "El nombre del grupo es obligatorio").max(120),
  description: z.string().trim().max(400).optional().nullable(),
});

export const cohortJoinSchema = z.object({
  inviteCode: z.string().trim().min(3, "Ingresa un código de invitación válido").max(32),
});

export const cohortMemberRoleSchema = z.object({
  cohortId: z.string().min(1),
  targetUserId: z.string().min(1),
  role: z.enum(["CO_MONITOR", "STUDENT"]),
});

export const cohortAnnouncementSchema = z.object({
  cohortId: z.string().min(1),
  title: z.string().trim().min(2, "El título del aviso es obligatorio").max(160),
  body: z.string().trim().min(2, "El mensaje del aviso es obligatorio").max(2000),
  isPinned: z.boolean().default(true),
});

export const cohortSubjectSchema = subjectSchema.extend({
  cohortId: z.string().min(1),
});

export const cohortScheduleBlockSchema = scheduleBlockSchema.extend({
  cohortId: z.string().min(1),
});

export const cohortTaskSchema = taskAssignmentSchema.extend({
  cohortId: z.string().min(1),
  taskId: z.string().optional(),
  steps: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().trim().min(1).max(240),
      })
    )
    .optional(),
  stepsJson: z.string().optional(),
  estimatedMinutes: z.coerce.number().int().min(1).max(600).optional().nullable(),
});
