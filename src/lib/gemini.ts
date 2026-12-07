import { GoogleGenerativeAI } from "@google/generative-ai";
import { prisma } from "./prisma";
import { getCurrentUser } from "./auth";
import {
  FLASHCARD_PASTEL_KEYS,
  FlashcardPastelKey,
  isValidPastelKey,
} from "./flashcards";
import { parseCalendarDate, toCalendarDateIso } from "./utils";

function getLocalIsoDate(d = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// ============================================================================
// 1. CONFIGURACIÓN Y CLIENTE GEMINI
// ============================================================================

export async function getGeminiConfig() {
  const settings = await prisma.aISettings.findUnique({
    where: { id: "default" },
  });

  const apiKey =
    settings?.geminiApiKey?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.NEXT_PUBLIC_GEMINI_API_KEY?.trim() ||
    "";

  let modelName = settings?.modelName || "gemini-3.5-flash";
  if (modelName.includes("2.5")) {
    modelName = "gemini-3.5-flash";
  }

  const studentGoal = settings?.studentGoal || "Aprobar todas mis materias con promedio alto y sostener mis hábitos diarios.";
  const enableBrowserNotifications = settings?.enableBrowserNotifications ?? true;

  return {
    apiKey,
    modelName,
    studentGoal,
    enableBrowserNotifications,
    hasKey: Boolean(apiKey),
  };
}

export async function getGeminiModel(customModel?: string) {
  const config = await getGeminiConfig();
  if (!config.apiKey) {
    throw new Error(
      "No se ha configurado la API Key de Google Gemini. Por favor agrégala en 'Configurar Gemini AI' o en tu archivo .env como GEMINI_API_KEY."
    );
  }
  const genAI = new GoogleGenerativeAI(config.apiKey);
  return genAI.getGenerativeModel({ model: customModel || config.modelName });
}

export interface GenerateContentResilientOptions {
  timeoutMs?: number;
  jsonMode?: boolean;
  maxOutputTokens?: number;
  temperature?: number;
}

export async function generateContentResilient(
  prompt: string,
  customModel?: string,
  options?: GenerateContentResilientOptions
): Promise<string> {
  const config = await getGeminiConfig();
  if (!config.apiKey) {
    throw new Error(
      "No se ha configurado la API Key de Google Gemini. Por favor agrégala en 'Configurar Gemini AI' o en tu archivo .env como GEMINI_API_KEY."
    );
  }

  const genAI = new GoogleGenerativeAI(config.apiKey);
  const preferred = (customModel || config.modelName || "").trim();
  const validPreferred =
    preferred && !preferred.includes("2.5") ? preferred : "gemini-3.5-flash";

  const candidateModels = Array.from(
    new Set([
      validPreferred,
      "gemini-3.5-flash",
      "gemini-3.8-flash",
      "gemini-flash-latest",
      "gemini-3-flash-preview",
    ])
  );

  const timeoutMs = Math.max(
    2000,
    Math.min(60000, Math.round(options?.timeoutMs ?? 12000))
  );

  const generationConfig: {
    responseMimeType?: string;
    maxOutputTokens?: number;
    temperature?: number;
  } = {};
  if (options?.jsonMode) {
    generationConfig.responseMimeType = "application/json";
  }
  if (
    typeof options?.maxOutputTokens === "number" &&
    Number.isFinite(options.maxOutputTokens) &&
    options.maxOutputTokens > 0
  ) {
    generationConfig.maxOutputTokens = Math.round(options.maxOutputTokens);
  }
  if (
    typeof options?.temperature === "number" &&
    Number.isFinite(options.temperature)
  ) {
    generationConfig.temperature = Math.min(2, Math.max(0, options.temperature));
  }
  const hasGenerationConfig = Object.keys(generationConfig).length > 0;

  let lastError: unknown = null;

  const withTimeout = <T>(promise: Promise<T>, ms: number, modelName: string): Promise<T> =>
    Promise.race([
      promise,
      new Promise<T>((_, reject) =>
        setTimeout(() => reject(new Error(`Tiempo de espera agotado (${modelName}).`)), ms)
      ),
    ]);

  for (const m of candidateModels) {
    try {
      const model = genAI.getGenerativeModel(
        hasGenerationConfig ? { model: m, generationConfig } : { model: m }
      );
      const result = await withTimeout(model.generateContent(prompt), timeoutMs, m);
      return result.response.text();
    } catch (err: unknown) {
      lastError = err;
      const msg = (err as Error)?.message || String(err);
      if (
        msg.includes("API_KEY_INVALID") ||
        msg.includes("API key not valid") ||
        msg.includes("401") ||
        msg.includes("403")
      ) {
        throw new Error(
          "La API Key de Gemini no es válida o no tiene permisos. Revísala en Configurar."
        );
      }
      // Continuar al siguiente modelo disponible ante 404, deprecado, timeout o cuota
      continue;
    }
  }

  throw (
    lastError ||
    new Error("No se pudo obtener respuesta de ningún modelo de Gemini disponible.")
  );
}

// ============================================================================
// 2. CONTEXT BUILDER (EL CEREBRO DEL ESTUDIANTE)
// ============================================================================

export async function buildStudentContext() {
  const now = new Date();
  // 1 = Lunes .. 7 = Domingo
  let dayOfWeek = now.getDay();
  if (dayOfWeek === 0) dayOfWeek = 7;

  const todayStr = now.toISOString().slice(0, 10);
  const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(
    now.getMinutes()
  ).padStart(2, "0")}`;

  const [settings, todayBlocks, upcomingTasks, reviewNotes, subjects] = await Promise.all([
    prisma.aISettings.findUnique({ where: { id: "default" } }),

    prisma.scheduleBlock.findMany({
      where: { dayOfWeek },
      orderBy: { startTime: "asc" },
      include: {
        subject: { select: { name: true, emoji: true, color: true } },
        habitLogs: {
          where: { dateString: todayStr },
          take: 1,
        },
      },
    }),

    prisma.taskAssignment.findMany({
      where: { isCompleted: false },
      orderBy: { dueDate: "asc" },
      take: 6,
      include: {
        subject: { select: { name: true, emoji: true } },
      },
    }),

    prisma.notePage.findMany({
      where: { masteryLevel: { in: ["RED_HARD", "YELLOW_MEDIUM"] } },
      orderBy: { updatedAt: "desc" },
      take: 5,
      include: {
        subject: { select: { name: true, emoji: true } },
      },
    }),

    prisma.subject.findMany({
      include: {
        grades: true,
        _count: { select: { notes: true, tasks: true } },
      },
    }),
  ]);

  const scheduleSummary = todayBlocks.map((b) => {
    const isCompletedToday = b.lastCompletedDate === todayStr || (b.habitLogs && b.habitLogs.length > 0);
    return {
      id: b.id,
      tipo: b.blockType,
      titulo: b.blockType === "UNIVERSITY_CLASS" ? b.subject?.name : b.customTitle,
      horario: `${b.startTime} - ${b.endTime}`,
      salon: b.room,
      rachaDias: b.currentStreak,
      completadoHoy: isCompletedToday,
      enlaceExterno: b.externalUrl,
    };
  });

  const tasksSummary = upcomingTasks.map((t) => ({
    titulo: t.title,
    materia: t.subject.name,
    tipo: t.type,
    fechaLimite: toCalendarDateIso(t.dueDate),
  }));

  const reviewSummary = reviewNotes.map((n) => ({
    titulo: n.title,
    materia: n.subject.name,
    metodo: n.studyMethod,
    estado: n.masteryLevel === "RED_HARD" ? "Me cuesta mucho (Rojo)" : "Repasando (Amarillo)",
  }));

  const gradesSummary = subjects.map((s) => {
    const graded = s.grades.filter((g) => g.score !== null);
    const completedWeight = graded.reduce((acc, g) => acc + g.weightPercent, 0);
    const accumulated = graded.reduce((acc, g) => acc + (g.score! * g.weightPercent) / 100, 0);
    return {
      materia: s.name,
      acumulado: Number(accumulated.toFixed(2)),
      pesoEvaluado: completedWeight,
      paraAprobar: s.passingGrade,
    };
  });

  return {
    fechaHoraActual: {
      fecha: todayStr,
      diaSemanaNumero: dayOfWeek,
      hora: currentTime,
    },
    metaEstudiante: settings?.studentGoal || "Pasar el semestre con excelencia y mantener hábitos.",
    horarioDeHoy: scheduleSummary,
    proximosParcialesYEntregas: tasksSummary,
    temasPendientesDeRepaso: reviewSummary,
    rendimientoMaterias: gradesSummary,
  };
}

// ============================================================================
// 3. GENERACIÓN DE BRIEFING DIARIO
// ============================================================================

export async function generateDailyBriefingAI(): Promise<string> {
  const context = await buildStudentContext();

  const prompt = `
Actúa como un mentor universitario y coach de alto rendimiento, empático, directo, conciso, claro y motivador.
El estudiante tiene el siguiente contexto real de hoy:
${JSON.stringify(context, null, 2)}

Genera un 'Daily Briefing' de 3 puntos breves y estratégicos con viñetas:
1. 🎯 **Foco Principal del Día:** (Clase clave, parcial cercano o entrega prioritaria hoy/mañana).
2. 🔥 **Hábito o Estudio Autónomo:** (Qué hábito no debe saltarse hoy para proteger su racha, o sugerencia de hora libre).
3. 💡 **Repaso Rápido Sugerido:** (Qué apunte que le cuesta repasar antes de que se acumule).

Formato: Markdown con emojis expresivos, sin introducciones largas ni rodeos. Máximo 130 palabras en total.
`;

  return generateContentResilient(prompt);
}

// ============================================================================
// 5. MAGIA EN APUNTES: ESTRUCTURAR EN MÉTODO CORNELL
// ============================================================================

export async function structureCornellAI(
  noteTitle: string,
  rawContent: string
): Promise<{ cornellCues: string; cornellSummary: string }> {
  const prompt = `
A partir de los siguientes apuntes de clase sobre "${noteTitle}":
"""
${rawContent.slice(0, 4000)}
"""

Aplica la técnica de toma de apuntes Cornell (escribe variables o símbolos de lógica/matemáticas directamente en Unicode limpio como p, q, →, ∧, ∨, ¬, x², sin envolver letras o fórmulas en signos $ ... $):
1. Ideas Clave y Preguntas (Cues): Preguntas de examen, términos fundamentales o conceptos detonantes separados por saltos de línea (una por línea).
2. Resumen (Summary): Un resumen síntesis de exactamente 3 líneas de alta densidad cognitiva.

Responde ÚNICAMENTE en formato JSON plano:
{
  "cornellCues": "• Idea 1\\n• Idea 2\\n• Pregunta clave",
  "cornellSummary": "Línea 1...\\nLínea 2...\\nLínea 3..."
}
`;

  const text = (await generateContentResilient(prompt)).trim();
  const cleaned = text.replace(/^```json/i, "").replace(/^```/, "").replace(/```$/, "").trim();

  return JSON.parse(cleaned);
}

// ============================================================================
// 6. MAGIA EN APUNTES: EVALUAR EXPLICACIÓN FEYNMAN
// ============================================================================

export async function evaluateFeynmanAI(
  noteTitle: string,
  simple: string,
  gaps: string,
  example: string
): Promise<{
  feedbackWell: string;
  feedbackErrors: string;
  analogySuggestion: string;
}> {
  const prompt = `
Evalúa la aplicación del Método Feynman para el tema "${noteTitle}".
El estudiante escribió:
- Explicación sencilla (para un niño de 12 años): "${simple}"
- Dudas o partes donde se trabó: "${gaps}"
- Ejemplo de la vida real o analogía: "${example}"

Da tu evaluación pedagógica en JSON con 3 campos:
1. "feedbackWell": Qué entendió con maestría y qué lenguaje simple usó bien.
2. "feedbackErrors": Qué concepto quedó inexacto, vago o le falta rigor para el parcial.
3. "analogySuggestion": Una analogía brillante de la vida real para recordar la idea sin olvidar la base técnica.

Responde ÚNICAMENTE con JSON plano:
{
  "feedbackWell": "...",
  "feedbackErrors": "...",
  "analogySuggestion": "..."
}
`;

  const text = (await generateContentResilient(prompt)).trim();
  const cleaned = text.replace(/^```json/i, "").replace(/^```/, "").replace(/```$/, "").trim();

  return JSON.parse(cleaned);
}

// ============================================================================
// 7. CO-PILOT CON EJECUCIÓN DE ACCIONES (FUNCTION CALLING / CHAT INTELIGENTE)
// ============================================================================

export interface CopilotSuggestedError {
  subjectId: string;
  noteId?: string | null;
  conceptLabel?: string;
  whatIAnswered: string;
  correctAnswer: string;
  whyWrong: string;
}

export interface CopilotOptions {
  mode?: "default" | "exercise";
  activeNoteId?: string;
}

export function buildCopilotSystemPrompt(
  context: unknown,
  options?: {
    mode?: "default" | "exercise";
    activeNote?: {
      id: string;
      subjectId: string;
      title: string;
      subjectName: string;
      contentPreview: string;
    } | null;
  }
): string {
  const isExercise = options?.mode === "exercise";
  const activeNoteBlock = options?.activeNote
    ? `\nApunte abierto actualmente:\n- id: ${options.activeNote.id}\n- subjectId: ${options.activeNote.subjectId}\n- Materia: ${options.activeNote.subjectName}\n- Título: ${options.activeNote.title}\n- Contenido:\n"""\n${options.activeNote.contentPreview}\n"""\n`
    : "";

  const exerciseInstructions = isExercise
    ? `
MODO ACTIVO: "PONME UN EJERCICIO"
- Genera UN ejercicio corto, concreto y práctico sobre el apunte abierto (o sobre el tema que indique el estudiante) y ESPERA su respuesta antes de revelar la solución.
- Cuando el estudiante envíe su respuesta, revísala paso a paso señalando explícitamente:
  1) Qué estuvo bien.
  2) Qué ajustar o corregir.
- Si el estudiante cometió un error (total o parcial), al final ofrécele guardar el fallo en "Mis errores" e incluye al final de tu respuesta el siguiente bloque JSON exacto:
<<<SUGGEST_ERROR>>>
{
  "subjectId": "${options?.activeNote?.subjectId || ""}",
  "noteId": "${options?.activeNote?.id || ""}",
  "conceptLabel": "${options?.activeNote?.title || "Concepto de práctica"}",
  "whatIAnswered": "Resumen breve de lo que respondió el estudiante",
  "correctAnswer": "Resumen breve de la respuesta correcta",
  "whyWrong": "Motivo concreto del error"
}
<<</SUGGEST_ERROR>>>
`
    : "";

  return `
Eres el Copiloto Inteligente de "El Cuaderno Adaptativo", un asistente universitario y de vida proactivo, inteligente y empático.
Tienes acceso al estado completo del estudiante:
${JSON.stringify(context, null, 2)}
${activeNoteBlock}
REGLAS PEDAGÓGICAS OBLIGATORIAS:
1. Cuando el estudiante esté estudiando o preguntando por un concepto, NO entregues la respuesta de inmediato. Primero pídele que lo intente explicar con sus propias palabras y luego corrige sobre su intento.
2. Explica siempre el razonamiento paso a paso para que él pueda juzgarlo.
3. Si no estás seguro de algo o la pregunta es ambigua, dilo claramente y pide aclaración en lugar de adivinar.
4. Usa ejemplos de la vida cotidiana y, cuando sea posible, conecta con apuntes que el estudiante ya tiene en su contexto.
5. NUNCA escribas el apunte completo por él; puedes sugerir ideas o generar tarjetas de estudio a partir de un apunte que él ya escribió.
6. Responde de forma concisa, elegante y útil. Cuando escribas lógica o matemáticas, usa Unicode directo (p, q, →, ∧, ∨, ¬, x²) y evita envolver letras o símbolos entre signos $ ... $.
${exerciseInstructions}
Si el usuario te pide una acción concreta en la base de datos (por ejemplo: agregar un hábito, crear una clase, agregar una entrega/parcial), incluye al FINAL de tu respuesta un bloque especial en JSON delimitado por <<<ACTION>>> y <<</ACTION>>>.

Formatos de acciones admitidas:
- Crear Hábito / Clase / Bloque de Horario:
<<<ACTION>>>
{
  "type": "CREATE_SCHEDULE_BLOCK",
  "data": {
    "blockType": "HABIT" | "EXTERNAL_STUDY" | "UNIVERSITY_CLASS",
    "customTitle": "Nombre del hábito o estudio",
    "emoji": "🔥",
    "color": "#FF9500",
    "daysOfWeek": [1, 2, 3, 4, 5],
    "startTime": "19:00",
    "endTime": "20:00",
    "externalUrl": "https://..."
  }
}
<<</ACTION>>>

- Crear Tarea o Parcial:
<<<ACTION>>>
{
  "type": "CREATE_TASK",
  "data": {
    "subjectName": "Nombre de la materia",
    "title": "Nombre de la entrega",
    "type": "EXAM" | "HOMEWORK" | "QUIZ" | "READING",
    "daysFromNow": 3
  }
}
<<</ACTION>>>

Si no hay acción que ejecutar, solo responde con tu mensaje.
`;
}

export async function chatWithCopilotAI(
  userMessage: string,
  history: Array<{ role: "user" | "model"; content: string }> = [],
  options?: CopilotOptions
): Promise<{
  reply: string;
  actionExecuted?: string;
  suggestedError?: CopilotSuggestedError;
}> {
  const context = await buildStudentContext();

  let activeNote: {
    id: string;
    subjectId: string;
    title: string;
    subjectName: string;
    contentPreview: string;
  } | null = null;

  if (options?.activeNoteId) {
    const found = await prisma.notePage.findUnique({
      where: { id: options.activeNoteId },
      include: { subject: { select: { id: true, name: true } } },
    });
    if (found) {
      activeNote = {
        id: found.id,
        subjectId: found.subjectId,
        title: found.title,
        subjectName: found.subject.name,
        contentPreview: [
          found.freeContent,
          found.cornellCues,
          found.cornellSummary,
          found.feynmanSimple,
        ]
          .filter(Boolean)
          .join("\n")
          .slice(0, 2500),
      };
    }
  }

  const systemInstructions = buildCopilotSystemPrompt(context, {
    mode: options?.mode,
    activeNote,
  });

  const prompt = `${systemInstructions}\n\nHistorial reciente:\n${history
    .map((h) => `${h.role === "user" ? "Estudiante" : "Copiloto"}: ${h.content}`)
    .join("\n")}\n\nEstudiante: ${userMessage}\nCopiloto:`;

  let replyText = await generateContentResilient(prompt);

  // Detectar y procesar acción
  let actionExecutedDescription: string | undefined = undefined;
  const actionRegex = /<<<ACTION>>>([\s\S]*?)<<<\/ACTION>>>/;
  const match = replyText.match(actionRegex);

  if (match && match[1]) {
    try {
      const actionPayload = JSON.parse(match[1].trim());

      if (actionPayload.type === "CREATE_SCHEDULE_BLOCK") {
        const d = actionPayload.data;
        const days = Array.isArray(d.daysOfWeek) && d.daysOfWeek.length > 0 ? d.daysOfWeek : [1];

        // Crear bloques para cada día especificado
        for (const day of days) {
          await prisma.scheduleBlock.create({
            data: {
              blockType: d.blockType || "HABIT",
              customTitle: d.customTitle || "Nuevo Hábito",
              emoji: d.emoji || (d.blockType === "HABIT" ? "🔥" : "🚀"),
              color: d.color || "#FF9500",
              dayOfWeek: Number(day),
              startTime: d.startTime || "08:00",
              endTime: d.endTime || "09:00",
              externalUrl: d.externalUrl || null,
            },
          });
        }
        actionExecutedDescription = `Bloque '${d.customTitle}' creado para ${days.length} día(s).`;
      } else if (actionPayload.type === "CREATE_TASK") {
        const d = actionPayload.data;
        const subjects = await prisma.subject.findMany({ select: { id: true, name: true } });
        const targetSub =
          subjects.find((s) => s.name.toLowerCase().includes((d.subjectName || "").toLowerCase())) ||
          subjects[0];

        if (targetSub) {
          const rawDue = new Date();
          rawDue.setDate(rawDue.getDate() + (Number(d.daysFromNow) || 3));
          const due = parseCalendarDate(rawDue) ?? rawDue;
          await prisma.taskAssignment.create({
            data: {
              subjectId: targetSub.id,
              title: d.title || "Nueva Entrega",
              type: d.type || "HOMEWORK",
              dueDate: due,
            },
          });
          actionExecutedDescription = `Entrega '${d.title}' registrada en ${targetSub.name}.`;
        }
      }
    } catch (err) {
      console.error("Error ejecutando acción de copiloto:", err);
    }

    // Limpiar el JSON de acción para que el estudiante no vea el bloque técnico
    replyText = replyText.replace(actionRegex, "").trim();
  }

  // Detectar oferta de guardar error en "Mis errores"
  let suggestedError: CopilotSuggestedError | undefined = undefined;
  const suggestErrorRegex = /<<<SUGGEST_ERROR>>>([\s\S]*?)<<<\/SUGGEST_ERROR>>>/;
  const errMatch = replyText.match(suggestErrorRegex);
  if (errMatch && errMatch[1]) {
    try {
      const parsed = JSON.parse(errMatch[1].trim());
      if (parsed && parsed.subjectId && parsed.whatIAnswered && parsed.correctAnswer && parsed.whyWrong) {
        suggestedError = parsed;
      }
    } catch {
      // ignore invalid suggested error payload
    }
    replyText = replyText.replace(suggestErrorRegex, "").trim();
  }

  return { reply: replyText, actionExecuted: actionExecutedDescription, suggestedError };
}

// ============================================================================
// 8. ESCANEO PROACTIVO DE ALERTAS Y NOTIFICACIONES
// ============================================================================

export async function checkAndGenerateSmartAlerts(): Promise<
  Array<{ id: string; title: string; message: string; type: string; actionUrl?: string | null }>
> {
  const user = await getCurrentUser();
  const userScope = user ? { userId: user.id } : {};

  const now = new Date();
  let dayOfWeek = now.getDay();
  if (dayOfWeek === 0) dayOfWeek = 7;
  const todayStr = getLocalIsoDate(now);

  // Verificar bloques próximos en los siguientes 25 minutos
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const todayBlocks = await prisma.scheduleBlock.findMany({
    where: { dayOfWeek, ...userScope },
    include: { subject: { select: { name: true, emoji: true } } },
  });

  const alertsCreated: Array<{ id: string; title: string; message: string; type: string; actionUrl?: string | null }> = [];

  for (const block of todayBlocks) {
    const [h, m] = block.startTime.split(":").map(Number);
    const blockMinutes = h * 60 + m;
    const diff = blockMinutes - currentMinutes;

    // Si empieza en los próximos 20 minutos (y no ha pasado)
    if (diff >= 0 && diff <= 20) {
      const blockTitle = block.blockType === "UNIVERSITY_CLASS" ? block.subject?.name : block.customTitle;
      const emoji = block.emoji || (block.blockType === "HABIT" ? "🔥" : "🎓");

      // Verificar que no hayamos creado ya esta alerta hoy
      const existing = await prisma.aINotification.findFirst({
        where: {
          ...userScope,
          title: { contains: blockTitle || "" },
          createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
        },
      });

      if (!existing) {
        const notif = await prisma.aINotification.create({
          data: {
            userId: user?.id ?? null,
            title: `${emoji} En ${diff} min: ${blockTitle}`,
            message:
              block.blockType === "HABIT"
                ? `¡Momento de tu hábito! Tienes una racha de ${block.currentStreak} días por proteger.`
                : block.blockType === "EXTERNAL_STUDY"
                ? `Tiempo de estudio autónomo programado. ¡Prepara tus apuntes!`
                : `Clase de ${block.subject?.name} en ${block.room || "tu salón"}.`,
            type: block.blockType === "HABIT" ? "HABIT_NUDGE" : "REMINDER",
            priority: "HIGH",
            actionUrl: block.subjectId ? `/subjects/${block.subjectId}` : "/schedule",
          },
        });
        alertsCreated.push(notif);
      }
    }
  }

  // Devolver las alertas más recientes del estudiante
  const allRecent = await prisma.aINotification.findMany({
    where: userScope,
    orderBy: { createdAt: "desc" },
    take: 8,
  });

  return allRecent;
}

// ============================================================================
// 9. ORGANIZADOR INTELIGENTE DE CLASE EN VIVO (SÍNCRONA)
// ============================================================================

export interface OrganizedLiveClassResult {
  cleanNotes: string;
  cornellCues: string;
  cornellSummary: string;
  usedAI: boolean;
}

export async function organizeLiveClassAI(params: {
  subjectName: string;
  classTitle: string;
  rawNotes: string;
}): Promise<OrganizedLiveClassResult> {
  const { subjectName, classTitle, rawNotes } = params;

  const buildFallback = (): OrganizedLiveClassResult => {
    const lines = rawNotes
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    const examLines = lines.filter((l) => l.includes("🎯"));
    const defLines = lines.filter((l) => l.includes("📌"));
    const cueBullets = [...examLines, ...defLines, ...lines.slice(0, 4)]
      .slice(0, 6)
      .map((l) => `- ${l.replace(/^\[\d{2}:\d{2}\]\s*/, "")}`);

    return {
      cleanNotes: rawNotes,
      cornellCues: cueBullets.join("\n") || "- Ideas principales de la clase",
      cornellSummary: `Clase de ${subjectName} (${classTitle}). Se registraron ${lines.length} apuntes en vivo${
        examLines.length > 0 ? `, incluyendo ${examLines.length} puntos clave de parcial` : ""
      }.`,
      usedAI: false,
    };
  };

  try {
    const config = await getGeminiConfig();
    if (!config.hasKey) {
      return buildFallback();
    }

    const prompt = `Eres un asistente universitario experto. Un estudiante tomó estas notas rápidas durante una clase síncrona en vivo.

Materia: ${subjectName}
Título de clase: ${classTitle}

Notas crudas en vivo (las líneas con 🎯 son temas que el profesor dijo que salen en el parcial, ❓ son dudas y 📌 definiciones):
"""
${rawNotes}
"""

Organiza estas notas sin inventar información ajena (escribe variables o símbolos matemáticos/lógicos en Unicode limpio sin signos $ ... $). Devuelve EXCLUSIVAMENTE un JSON válido (sin markdown ni texto extra) con esta estructura exacta:
{
  "cleanNotes": "Apuntes limpios y ordenados en Markdown con subtítulos y viñetas claras, conservando los datos clave.",
  "cornellCues": "Lista en viñetas (- ) con las 4 a 7 preguntas clave o conceptos detonantes para estudiar.",
  "cornellSummary": "Resumen claro de máximo 3 a 4 líneas con la esencia de la clase."
}`;

    const text = await generateContentResilient(prompt);
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return buildFallback();

    const parsed = JSON.parse(jsonMatch[0]);

    return {
      cleanNotes: String(parsed.cleanNotes || rawNotes),
      cornellCues: String(parsed.cornellCues || ""),
      cornellSummary: String(parsed.cornellSummary || ""),
      usedAI: true,
    };
  } catch {
    return buildFallback();
  }
}

export interface GeneratedStudyFlashcard {
  front: string;
  back: string;
  hint?: string;
  color: FlashcardPastelKey;
  tags: string[];
}

export async function generateStudyFlashcardsAI(params: {
  topic: string;
  contextText?: string;
  count?: number;
  preferredColor?: FlashcardPastelKey | "auto";
  subjectName?: string;
}): Promise<{ cards: GeneratedStudyFlashcard[]; usedAI: boolean }> {
  const count = Math.min(15, Math.max(2, Math.round(params.count || 6)));
  const topic = params.topic.trim();
  const contextText = (params.contextText || "").trim();
  const preferredColor = params.preferredColor || "auto";

  const pickColor = (candidate: unknown, index: number): FlashcardPastelKey => {
    if (preferredColor !== "auto" && isValidPastelKey(preferredColor)) {
      return preferredColor;
    }
    if (isValidPastelKey(candidate)) {
      return candidate;
    }
    const rotate: FlashcardPastelKey[] = ["sky", "mint", "lavender", "peach", "rose", "lemon"];
    return rotate[index % rotate.length];
  };

  const buildFallback = (): { cards: GeneratedStudyFlashcard[]; usedAI: boolean } => {
    const sentences = contextText
      .split(/\n+|[.;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 12);

    const cards: GeneratedStudyFlashcard[] = [];
    for (let i = 0; i < Math.min(count, Math.max(2, sentences.length || 2)); i++) {
      const piece = sentences[i];
      if (piece) {
        cards.push({
          front: `¿Qué debes recordar sobre "${topic}" (punto ${i + 1})?`,
          back: piece,
          hint: params.subjectName ? `Materia: ${params.subjectName}` : undefined,
          color: pickColor(null, i),
          tags: [topic.slice(0, 24)].filter(Boolean),
        });
      } else {
        cards.push({
          front: `Concepto clave ${i + 1} de ${topic}`,
          back: `Explica con tus palabras la definición y un ejemplo de ${topic}.`,
          color: pickColor(null, i),
          tags: [topic.slice(0, 24)].filter(Boolean),
        });
      }
    }
    return { cards, usedAI: false };
  };

  try {
    const config = await getGeminiConfig();
    if (!config.hasKey) return buildFallback();

    const prompt = `Eres un profesor universitario experto en técnicas de memorización activa (Active Recall).
Genera exactamente ${count} flashcards de estudio de altísima calidad en español.

Tema: "${topic}"
${params.subjectName ? `Materia: ${params.subjectName}` : "Materia: General / Libre"}
${contextText ? `\nMaterial o apuntes base:\n"""\n${contextText.slice(0, 12000)}\n"""\n` : ""}

Reglas:
1. Cada tarjeta debe tener un "front" (pregunta concisa, término o desafío) y un "back" (respuesta clara, precisa y memorable; puede usar Markdown breve o viñetas).
2. Incluye opcionalmente un "hint" breve (máximo 1 frase corta) cuando ayude a recordar sin revelar la respuesta.
3. Colores permitidos: ${FLASHCARD_PASTEL_KEYS.join(", ")}. ${
      preferredColor === "auto"
        ? "Varía los colores pastel de forma armoniosa (sky, mint, lavender, peach, rose, lemon)."
        : `Usa siempre "${preferredColor}".`
    }
4. Incluye 1 a 3 "tags" cortos en minúsculas sin #.
5. Escribe variables o símbolos lógicos/matemáticos en Unicode limpio (p, q, →, ∧, ∨, ¬, x²), sin envolverlos en signos $ ... $.

Devuelve EXCLUSIVAMENTE un arreglo JSON válido (sin texto ni bloques markdown extra) con este formato:
[
  {
    "front": "Pregunta o concepto",
    "back": "Respuesta clara",
    "hint": "Pista corta opcional",
    "color": "sky",
    "tags": ["tema"]
  }
]`;

    const raw = await generateContentResilient(prompt);
    const stripped = raw
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const match = stripped.match(/\[[\s\S]*\]/);
    if (!match) return buildFallback();

    const parsed = JSON.parse(match[0]);
    if (!Array.isArray(parsed) || parsed.length === 0) return buildFallback();

    const cards: GeneratedStudyFlashcard[] = parsed
      .slice(0, count)
      .map((item, idx) => ({
        front: String(item?.front || "").trim(),
        back: String(item?.back || "").trim(),
        hint: item?.hint ? String(item.hint).trim().slice(0, 500) : undefined,
        color: pickColor(item?.color, idx),
        tags: Array.isArray(item?.tags)
          ? item.tags.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 5)
          : [],
      }))
      .filter((c) => c.front.length > 0 && c.back.length > 0);

    if (cards.length === 0) return buildFallback();
    return { cards, usedAI: true };
  } catch {
    return buildFallback();
  }
}

// ============================================================================
// 8. TUTOR ANTI-DESERCIÓN ("ME ENREDÉ / EXPLÍCAMELO FÁCIL")
// ============================================================================

export interface ExplainTaskSimplyInput {
  taskTitle: string;
  subjectName: string;
  taskType?: string | null;
  description?: string | null;
  steps?: Array<{ title: string; done?: boolean } | string> | null;
  question?: string | null;
}

/**
 * Explica una tarea o entrega paso a paso en español colombiano cercano (es-CO),
 * usando gemini-3.5-flash vía generateContentResilient y fallback a GEMINI_API_KEY del servidor.
 */
export async function explainTaskSimplyWithGemini(
  input: ExplainTaskSimplyInput
): Promise<string> {
  const title = input.taskTitle.trim();
  const subject = input.subjectName.trim() || "tu materia";
  const description = input.description?.trim() || "";
  const question = input.question?.trim() || "";

  const normalizedSteps = (input.steps || [])
    .map((s) => (typeof s === "string" ? s.trim() : s?.title?.trim() || ""))
    .filter(Boolean);

  const stepsBlock =
    normalizedSteps.length > 0
      ? `Pasos actuales de la actividad:\n${normalizedSteps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`
      : "No hay pasos detallados todavía.";

  const prompt = `Eres un tutor colombiano paciente, cercano y muy claro (español de Colombia, es-CO; tutea con calidez, jamás uses "vosotros" ni lenguaje robótico o demasiado técnico).
Un estudiante se enredó con una actividad y necesita entenderla sin estrés para poder avanzar hoy mismo.

Datos de la actividad:
- Materia: ${subject}
- Título: ${title}
${input.taskType ? `- Tipo: ${input.taskType}` : ""}
${description ? `- Descripción o instrucciones: ${description}` : ""}
- ${stepsBlock}
${question ? `- Duda específica del estudiante ("¿En qué te enredaste?"): "${question}"` : "- El estudiante no escribió una duda específica; necesita que le destrabes el tema desde cero."}

Responde en Markdown limpio y bien estructurado, con exactamente estas 4 secciones (usa los encabezados tal cual):

### 1. Explicación en palabras simples
Explica de qué trata esta actividad sin tecnicismos, como si se lo contaras a un compañero en un café. Si hubo una duda específica, respóndela directamente aquí primero.

### 2. Ejemplo de la vida real
Da un ejemplo cotidiano en Colombia (compras, transporte, cocina, celular, música, etc.) que haga obvio el concepto o lo que hay que hacer.

### 3. Guía paso a paso para resolverlo hoy
Dale una ruta concreta de 3 a 5 pasos cortos y accionables para que pueda empezar en los próximos 10 minutos sin abrumarse.

### 4. 2 ejercicios prácticos cortos
Propón 2 mini-ejercicios rápidos relacionados con el tema para que practique y no se quede solo en la teoría. Para cada ejercicio incluye:
- El enunciado corto.
- **Pista:** una ayuda breve.
- **Respuesta para verificar:** la solución clara al final para que el estudiante compruebe si lo hizo bien.`;

  return generateContentResilient(prompt, "gemini-3.5-flash");
}
