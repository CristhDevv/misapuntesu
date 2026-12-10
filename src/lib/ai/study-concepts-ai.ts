import { generateContentResilient } from "@/lib/gemini";
import { normalizeStudyConceptsList, type StudyConceptItem } from "@/lib/study-plan";

export interface GenerateStudyConceptsInput {
  subjectName: string;
  topicTitle: string;
  learningOutcome?: string;
  description?: string;
  taskTitle?: string;
  taskDescription?: string;
  taskReason?: string;
}

type AiCaller = (prompt: string) => Promise<string>;

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : trimmed).trim();
}

function buildDeterministicFallbackConcepts(input: GenerateStudyConceptsInput): StudyConceptItem[] {
  const baseTitle = input.topicTitle.trim() || "Concepto central";
  const parts = baseTitle
    .split(/[:,;•\-–—]+|\s+y\s+/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 4 && !/^gu[ií]a\s+interactiva$/i.test(p));

  const candidates = (parts.length >= 2 ? parts : [baseTitle, `Aplicación práctica de ${baseTitle}`]).slice(0, 4);

  return candidates.map((name, idx) => ({
    id: `c_fallback_${idx + 1}`,
    title: name.charAt(0).toUpperCase() + name.slice(1),
    plainExplanation:
      input.learningOutcome?.trim() ||
      `Idea fundamental sobre ${name} que necesitas tener clara antes de empezar.`,
    everydayExample: `Piensa en cómo organizas o aplicas ${name.toLowerCase()} en una situación diaria paso a paso.`,
    technicalDefinition: `${name.charAt(0).toUpperCase() + name.slice(1)}: concepto o procedimiento metodológico clave dentro de ${input.subjectName}.`,
    howUsedInTask:
      input.taskReason?.trim() ||
      (input.taskTitle ? `Úsalo directamente al construir "${input.taskTitle}".` : "Aplícalo en tus ejercicios y entregas."),
    quickQuiz: {
      prompt: `¿Para qué te sirve principalmente "${name}" en ${input.subjectName}?`,
      options: [
        { id: "a", text: `Para aplicar ordenadamente ${name.toLowerCase()} en tus trabajos` },
        { id: "b", text: "Solo para decorar la portada sin análisis" },
        { id: "c", text: "No tiene relación con los entregables del curso" },
      ],
      correctOptionId: "a",
      explanation: `Correcto: ${name} te da base práctica para resolver actividades de ${input.subjectName}.`,
    },
  }));
}

export async function generateStudyConceptsAI(
  input: GenerateStudyConceptsInput,
  aiCaller?: AiCaller
): Promise<{ concepts: StudyConceptItem[]; usedAI: boolean }> {
  const prompt = [
    "Eres un tutor universitario colombiano experto en explicar sin enredos.",
    "Tu tarea es aterrizar un tema general del temario a los CONCEPTOS PUNTUALES que un estudiante realmente necesita saber antes de hacer su trabajo.",
    "Ejemplo de lo que debes hacer: si el tema dice 'Técnicas de lectura y escritura', NO repitas ese título genérico; desglósalo en conceptos concretos como 'Prelectura', 'Lectura analítica', 'Poslectura', 'Paráfrasis', etc.",
    "",
    `Materia: ${input.subjectName}`,
    `Tema general: ${input.topicTitle}`,
    input.learningOutcome ? `Objetivo del profesor: ${input.learningOutcome}` : "",
    input.description ? `Descripción: ${input.description}` : "",
    input.taskTitle ? `Trabajo/Actividad que exige este tema: ${input.taskTitle}` : "",
    input.taskReason ? `Por qué lo exige la actividad: ${input.taskReason}` : "",
    input.taskDescription ? `Consigna de la actividad: ${input.taskDescription.slice(0, 900)}` : "",
    "",
    "Devuelve ÚNICAMENTE un JSON válido con un arreglo `concepts` de 3 a 6 elementos.",
    "Cada elemento debe tener:",
    "- `title`: nombre concreto y corto del concepto (máx. 6 palabras).",
    "- `plainExplanation`: qué es en lenguaje muy fácil (máx. 2 frases claras).",
    "- `everydayExample`: un ejemplo cotidiano sencillo y cercano (1 frase).",
    "- `technicalDefinition`: definición técnica corta y formal lista para usar en parciales (1 frase).",
    "- `howUsedInTask`: cómo lo usa concretamente en este trabajo (1 frase corta).",
    "- `quickQuiz`: objeto `{ prompt, options: [{id:'a',text}, {id:'b',text}, {id:'c',text}], correctOptionId, explanation }` con 1 reto práctico corto de 15 segundos estilo Duolingo.",
    "Prohibido usar markdown dentro de los valores JSON o inventar código.",
  ]
    .filter(Boolean)
    .join("\n");

  const runPrompt: AiCaller =
    aiCaller ??
    ((p: string) =>
      generateContentResilient(p, "gemini-3.5-flash", {
        jsonMode: true,
        maxOutputTokens: 1536,
        temperature: 0.3,
        timeoutMs: 18000,
      }));

  try {
    const raw = await runPrompt(prompt);
    const parsed = JSON.parse(stripJsonFence(raw)) as { concepts?: unknown };
    const normalized = normalizeStudyConceptsList(parsed?.concepts);
    if (normalized.length > 0) {
      return { concepts: normalized, usedAI: true };
    }
  } catch {
    // Fallback determinista para nunca dejar el tema vacío
  }

  return {
    concepts: buildDeterministicFallbackConcepts(input),
    usedAI: false,
  };
}
