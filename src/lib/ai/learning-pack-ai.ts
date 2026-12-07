import { generateContentResilient, getGeminiConfig } from "@/lib/gemini";
import {
  clampSurvivalMinutes,
  normalizeSurvivalBlockMode,
  RubricCriterion,
  SurvivalBlock,
} from "@/lib/academic/survival-blocks";

const DEFAULT_MODEL = "gemini-3.5-flash";

export interface GeneratedSubtopicCheck {
  externalKey: string;
  orderIndex: number;
  prompt: string;
  options: Array<{ id: string; text: string }>;
  correctOptionId: string;
  explanation: string;
}

export interface GeneratedSessionSubtopic {
  externalKey: string;
  orderIndex: number;
  title: string;
  plainSummary: string;
  keyTakeaways: string[];
  startSeconds: number | null;
  endSeconds: number | null;
  estimatedMinutes: number;
  microChecks: GeneratedSubtopicCheck[];
}

export interface GenerateSessionSubtopicsInput {
  sessionTitle: string;
  subjectName?: string | null;
  transcript?: string | null;
  existingTopics?: Array<{
    title: string;
    easyExplanation?: string | null;
    teacherExamples?: string | null;
    startMinute?: number | null;
    endMinute?: number | null;
    keyTakeaways?: string[] | null;
  }>;
}

export interface GeneratedSessionSubtopicsResult {
  subtopics: GeneratedSessionSubtopic[];
  usedAI: boolean;
  modelUsed: string;
}

export interface TranslateTaskRubricInput {
  taskTitle: string;
  subjectName?: string | null;
  taskType?: string | null;
  description?: string | null;
  officialRubricRaw?: string | null;
  existingSteps?: Array<{ id?: string; title: string } | string>;
}

export interface TranslatedTaskRubricResult {
  criteria: RubricCriterion[];
  survivalBlocks: SurvivalBlock[];
  usedAI: boolean;
  modelUsed: string;
}

function stripJsonFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = stripJsonFences(raw);
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function slugifyKey(raw: string, fallback: string): string {
  const clean = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return clean || fallback;
}

function normalizeCheckOptions(rawOptions: unknown): Array<{ id: string; text: string }> {
  if (!Array.isArray(rawOptions)) return [];
  const options: Array<{ id: string; text: string }> = [];
  rawOptions.forEach((opt, idx) => {
    const fallbackId = `opt-${idx + 1}`;
    if (typeof opt === "string") {
      const text = opt.trim();
      if (text) options.push({ id: fallbackId, text: text.slice(0, 380) });
    } else if (opt && typeof opt === "object") {
      const rec = opt as Record<string, unknown>;
      const text = String(rec.text ?? rec.label ?? "").trim();
      if (!text) return;
      const id =
        typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim().slice(0, 40)
          : fallbackId;
      options.push({ id, text: text.slice(0, 380) });
    }
  });
  return options.slice(0, 4);
}

function buildFallbackMicroChecks(
  subtopicTitle: string,
  plainSummary: string,
  takeaways: string[],
  subtopicSlug: string
): GeneratedSubtopicCheck[] {
  const focusIdea = takeaways[0] || plainSummary || subtopicTitle;
  const secondIdea = takeaways[1] || subtopicTitle;

  return [
    {
      externalKey: `${subtopicSlug}-mc-1`,
      orderIndex: 0,
      prompt: `¿Cuál es el propósito principal de "${subtopicTitle}" según lo trabajado en clase?`,
      options: [
        { id: "a", text: focusIdea.slice(0, 220) },
        { id: "b", text: "Memorizar datos sueltos sin entender cómo se aplican." },
        { id: "c", text: "Omitir las condiciones iniciales del problema." },
      ],
      correctOptionId: "a",
      explanation: `La idea central de "${subtopicTitle}" es comprender y aplicar: ${focusIdea.slice(0, 180)}.`,
    },
    {
      externalKey: `${subtopicSlug}-mc-2`,
      orderIndex: 1,
      prompt: `Verdadero o falso: Al estudiar "${subtopicTitle}", basta con leer la definición una vez sin relacionarla con "${secondIdea.slice(0, 90)}".`,
      options: [
        { id: "v", text: "Verdadero" },
        { id: "f", text: "Falso" },
      ],
      correctOptionId: "f",
      explanation:
        "Falso: conectar la definición con ejemplos y condiciones concretas evita errores típicos en el parcial.",
    },
    {
      externalKey: `${subtopicSlug}-mc-3`,
      orderIndex: 2,
      prompt: `Si te enredas resolviendo un ejercicio de "${subtopicTitle}", ¿qué paso te destraba primero?`,
      options: [
        { id: "a", text: "Identificar qué datos te dan y qué te piden verificar." },
        { id: "b", text: "Aplicar una fórmula al azar esperando que coincida." },
        { id: "c", text: "Cambiar los supuestos del enunciado sin justificación." },
      ],
      correctOptionId: "a",
      explanation:
        "Ordenar primero los datos conocidos y la meta del ejercicio permite elegir la herramienta correcta sin adivinar.",
    },
  ];
}

function buildFallbackSubtopics(
  input: GenerateSessionSubtopicsInput
): GeneratedSessionSubtopicsResult {
  const existing = (input.existingTopics ?? []).filter((t) => t.title?.trim());
  if (existing.length > 0) {
    const subtopics: GeneratedSessionSubtopic[] = existing.slice(0, 6).map((t, idx) => {
      const title = t.title.trim();
      const slug = slugifyKey(`${title}-${idx + 1}`, `subtopic-${idx + 1}`);
      const plainSummary =
        t.easyExplanation?.trim() ||
        `Explicación sencilla y directa sobre ${title} dentro de ${input.sessionTitle}.`;
      const takeaways = (t.keyTakeaways ?? [])
        .map((k) => k.trim())
        .filter(Boolean)
        .slice(0, 4);
      if (takeaways.length === 0 && t.teacherExamples?.trim()) {
        takeaways.push(`Ejemplo trabajado: ${t.teacherExamples.trim().slice(0, 180)}`);
      }
      if (takeaways.length === 0) {
        takeaways.push(`Comprende qué resuelve ${title} antes de memorizar pasos.`);
      }
      const startSeconds =
        typeof t.startMinute === "number" && t.startMinute >= 0
          ? Math.round(t.startMinute * 60)
          : null;
      const endSeconds =
        typeof t.endMinute === "number" && t.endMinute >= 0
          ? Math.round(t.endMinute * 60)
          : null;
      const estimatedMinutes =
        startSeconds !== null && endSeconds !== null && endSeconds > startSeconds
          ? Math.min(30, Math.max(3, Math.round((endSeconds - startSeconds) / 60)))
          : 8;

      return {
        externalKey: slug,
        orderIndex: idx,
        title,
        plainSummary,
        keyTakeaways: takeaways,
        startSeconds,
        endSeconds,
        estimatedMinutes,
        microChecks: buildFallbackMicroChecks(title, plainSummary, takeaways, slug),
      };
    });

    return { subtopics, usedAI: false, modelUsed: DEFAULT_MODEL };
  }

  const rawTranscript = (input.transcript ?? "").trim();
  const sentences = rawTranscript
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);

  const chunks: string[] = [];
  for (let i = 0; i < sentences.length && chunks.length < 3; i += Math.max(1, Math.ceil(sentences.length / 3))) {
    chunks.push(sentences.slice(i, i + 3).join(" "));
  }

  const baseTitles =
    chunks.length > 0
      ? chunks.map((_, idx) => `${input.sessionTitle} — Bloque ${idx + 1}`)
      : [input.sessionTitle || "Conceptos clave de la sesión"];

  const subtopics: GeneratedSessionSubtopic[] = baseTitles.map((title, idx) => {
    const slug = slugifyKey(`sub-${idx + 1}-${title}`, `subtopic-${idx + 1}`);
    const plainSummary =
      chunks[idx]?.slice(0, 450) ||
      `Resumen claro de los conceptos centrales abordados en ${input.sessionTitle}.`;
    const takeaways = [
      chunks[idx]?.slice(0, 160) || `Idea principal de ${title}`,
      "Verifica cada definición con un ejemplo corto antes de pasar al siguiente tema.",
    ];
    return {
      externalKey: slug,
      orderIndex: idx,
      title: title.slice(0, 180),
      plainSummary,
      keyTakeaways: takeaways,
      startSeconds: null,
      endSeconds: null,
      estimatedMinutes: 8,
      microChecks: buildFallbackMicroChecks(title, plainSummary, takeaways, slug),
    };
  });

  return { subtopics, usedAI: false, modelUsed: DEFAULT_MODEL };
}

/**
 * Genera subtemas micro-dosificados y 3-4 micro-checks conceptuales (MC/VF) por subtema
 * en español colombiano cercano (es-CO), usando `gemini-3.5-flash`.
 */
export async function generateSessionSubtopicsAndChecksAI(
  input: GenerateSessionSubtopicsInput,
  aiCaller?: (prompt: string) => Promise<string>
): Promise<GeneratedSessionSubtopicsResult> {
  const sessionTitle = input.sessionTitle.trim() || "Sesión de clase";
  const subjectName = input.subjectName?.trim() || "Materia universitaria";
  const transcript = (input.transcript ?? "").trim().slice(0, 18000);
  const existingTopics = (input.existingTopics ?? []).slice(0, 8);

  if (!aiCaller) {
    const config = await getGeminiConfig();
    if (!config.hasKey) {
      return buildFallbackSubtopics(input);
    }
  }

  const topicsContext =
    existingTopics.length > 0
      ? `Temas ya detectados en la sesión:\n${existingTopics
          .map(
            (t, i) =>
              `${i + 1}. ${t.title} (min ${t.startMinute ?? 0}${
                t.endMinute ? `-${t.endMinute}` : ""
              }): ${t.easyExplanation || ""}`
          )
          .join("\n")}`
      : "";

  const prompt = `Eres un mentor académico colombiano cercano y claro (español de Colombia es-CO, tuteo cálido, cero lenguaje robótico).
Convierte esta clase en 2 a 5 subtemas micro-dosificados para estudiar incluso sin internet, y crea entre 3 y 4 micro-checks conceptuales (opción múltiple de 3-4 opciones o Verdadero/Falso) por cada subtema.

Materia: ${subjectName}
Sesión: ${sessionTitle}
${topicsContext}
${transcript ? `\nTranscripción o notas base:\n"""\n${transcript}\n"""` : ""}

Reglas estrictas:
1. Cada subtema debe incluir "title", "plainSummary" (explicación sin tecnicismos innecesarios), "keyTakeaways" (2 a 4 viñetas cortas), "startSeconds" (número o null), "endSeconds" (número o null), "estimatedMinutes" (entre 3 y 20) y "microChecks" (exactamente 3 o 4 preguntas).
2. Cada micro-check evalúa comprensión conceptual real (no memoria mecánica), con "prompt", "options" (arreglo de 2 a 4 objetos { "id": "a"|"b"|"c"|"d", "text": "..." }), "correctOptionId" (debe coincidir exactamente con un id en "options") y "explanation" (por qué es correcta y por qué fallan las otras).
3. Escribe símbolos matemáticos/lógicos directamente en Unicode limpio (p, q, →, ∧, ∨, ¬, x²), sin envolverlos en $ ... $.

Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta:
{
  "subtopics": [
    {
      "title": "Nombre corto del subtema",
      "plainSummary": "Explicación clara en 2-4 frases.",
      "keyTakeaways": ["Idea clave 1", "Idea clave 2"],
      "startSeconds": 0,
      "endSeconds": 420,
      "estimatedMinutes": 7,
      "microChecks": [
        {
          "prompt": "Pregunta conceptual",
          "options": [
            { "id": "a", "text": "Opción A" },
            { "id": "b", "text": "Opción B" },
            { "id": "c", "text": "Opción C" }
          ],
          "correctOptionId": "a",
          "explanation": "Explicación breve y clara."
        }
      ]
    }
  ]
}`;

  try {
    const raw = aiCaller
      ? await aiCaller(prompt)
      : await generateContentResilient(prompt, DEFAULT_MODEL, {
          jsonMode: true,
          timeoutMs: 20000,
          maxOutputTokens: 2048,
          temperature: 0.3,
        });

    const parsed = extractJsonObject(raw);
    const rawList = parsed && Array.isArray(parsed.subtopics) ? parsed.subtopics : [];
    if (rawList.length === 0) {
      return buildFallbackSubtopics(input);
    }

    const subtopics: GeneratedSessionSubtopic[] = [];
    rawList.slice(0, 6).forEach((item, idx) => {
      if (!item || typeof item !== "object") return;
      const rec = item as Record<string, unknown>;
      const title = String(rec.title ?? "").trim().slice(0, 200);
      if (!title) return;

      const subSlug = slugifyKey(`${idx + 1}-${title}`, `subtopic-${idx + 1}`);
      const plainSummary = String(rec.plainSummary ?? "").trim().slice(0, 1800);
      const keyTakeaways = Array.isArray(rec.keyTakeaways)
        ? rec.keyTakeaways.map((k) => String(k ?? "").trim()).filter(Boolean).slice(0, 6)
        : [];
      const startSeconds =
        rec.startSeconds !== null && rec.startSeconds !== undefined && Number.isFinite(Number(rec.startSeconds))
          ? Math.max(0, Math.round(Number(rec.startSeconds)))
          : null;
      const endSeconds =
        rec.endSeconds !== null && rec.endSeconds !== undefined && Number.isFinite(Number(rec.endSeconds))
          ? Math.max(startSeconds ?? 0, Math.round(Number(rec.endSeconds)))
          : null;
      const estimatedMinutes = Math.min(
        45,
        Math.max(3, Math.round(Number(rec.estimatedMinutes ?? 8) || 8))
      );

      const checks: GeneratedSubtopicCheck[] = [];
      const rawChecks = Array.isArray(rec.microChecks) ? rec.microChecks : [];
      rawChecks.slice(0, 4).forEach((chk, cIdx) => {
        if (!chk || typeof chk !== "object") return;
        const cRec = chk as Record<string, unknown>;
        const checkPrompt = String(cRec.prompt ?? "").trim().slice(0, 580);
        const options = normalizeCheckOptions(cRec.options);
        if (!checkPrompt || options.length < 2) return;

        const candidateCorrect = String(cRec.correctOptionId ?? "").trim();
        const matchedOpt =
          options.find((o) => o.id === candidateCorrect) ?? options[0];

        checks.push({
          externalKey: `${subSlug}-mc-${cIdx + 1}`,
          orderIndex: cIdx,
          prompt: checkPrompt,
          options,
          correctOptionId: matchedOpt.id,
          explanation:
            String(cRec.explanation ?? "").trim().slice(0, 950) ||
            "Revisa la idea clave de este subtema.",
        });
      });

      const fallbackChecks = buildFallbackMicroChecks(
        title,
        plainSummary,
        keyTakeaways,
        subSlug
      );
      while (checks.length < 3 && fallbackChecks.length > 0) {
        const nextFallback = fallbackChecks[checks.length];
        if (!nextFallback) break;
        checks.push({
          ...nextFallback,
          externalKey: `${subSlug}-mc-${checks.length + 1}`,
          orderIndex: checks.length,
        });
      }

      subtopics.push({
        externalKey: subSlug,
        orderIndex: idx,
        title,
        plainSummary: plainSummary || `Resumen práctico de ${title}.`,
        keyTakeaways:
          keyTakeaways.length > 0 ? keyTakeaways : [`Concepto central: ${title}`],
        startSeconds,
        endSeconds,
        estimatedMinutes,
        microChecks: checks.slice(0, 4),
      });
    });

    if (subtopics.length === 0) {
      return buildFallbackSubtopics(input);
    }

    return { subtopics, usedAI: true, modelUsed: DEFAULT_MODEL };
  } catch {
    return buildFallbackSubtopics(input);
  }
}

function buildFallbackRubricAndBlocks(
  input: TranslateTaskRubricInput
): TranslatedTaskRubricResult {
  const title = input.taskTitle.trim() || "Entrega académica";
  const rawSteps = (input.existingSteps ?? [])
    .map((s) => (typeof s === "string" ? s.trim() : s?.title?.trim() || ""))
    .filter(Boolean);

  const criteria: RubricCriterion[] = [
    {
      id: "crit-1",
      title: "Comprensión y planteamiento del problema",
      weightPct: 40,
      plainMeaning: `Explica claramente qué pide "${title}", qué datos tienes y cómo vas a abordarlo.`,
      mustHaveChecklist: [
        "Identificar objetivo principal de la entrega",
        "Definir variables, conceptos o supuestos clave",
      ],
    },
    {
      id: "crit-2",
      title: "Desarrollo riguroso y justificación",
      weightPct: 40,
      plainMeaning: "Muestra el procedimiento paso a paso justificando cada decisión sin saltar pasos.",
      mustHaveChecklist: [
        "Conectar cada resultado con el argumento o cálculo que lo respalda",
        "Incluir ejemplo o verificación propia",
      ],
    },
    {
      id: "crit-3",
      title: "Presentación clara y revisión final",
      weightPct: 20,
      plainMeaning: "Entrega ordenada, legible y revisada contra las instrucciones del docente.",
      mustHaveChecklist: [
        "Revisar ortografía, formato y referencias",
        "Confirmar que respondiste todos los puntos solicitados",
      ],
    },
  ];

  const survivalBlocks: SurvivalBlock[] = [
    {
      id: "block-1",
      title: `Mapa de ideas y bosquejo en papel (${title.slice(0, 45)})`,
      minutes: 20,
      mode: "OFFLINE_PAPEL",
      materials: ["Hojas o cuaderno", "Lápiz y resaltador"],
      checklist: [
        rawSteps[0] || "Anotar qué te pide exactamente cada punto",
        "Dibujar un esquema o resolver el primer borrador a mano sin distracciones",
      ],
      criterionIds: ["crit-1"],
    },
    {
      id: "block-2",
      title: "Desarrollo central de argumentos o ejercicios",
      minutes: 25,
      mode: "OFFLINE_PAPEL",
      materials: ["Apuntes de clase descargados", "Cuaderno de trabajo"],
      checklist: [
        rawSteps[1] || "Redactar la solución paso a paso en limpio",
        "Verificar cada paso con un ejemplo numérico o conceptual",
      ],
      criterionIds: ["crit-2"],
    },
    {
      id: "block-3",
      title: "Digitación, formato y chequeo final contra rúbrica",
      minutes: 20,
      mode: "ONLINE_PC",
      materials: ["Computador o celular", "Lista de criterios"],
      checklist: [
        rawSteps[2] || "Pasar el borrador a formato digital limpio",
        "Marcar cada criterio de la rúbrica antes de enviar",
      ],
      criterionIds: ["crit-2", "crit-3"],
    },
  ];

  return {
    criteria,
    survivalBlocks,
    usedAI: false,
    modelUsed: DEFAULT_MODEL,
  };
}

/**
 * Traduce una rúbrica oficial o enunciado denso a criterios en lenguaje cotidiano (es-CO)
 * y genera bloques de supervivencia de 15-30 minutos etiquetados `OFFLINE_PAPEL` o `ONLINE_PC`.
 */
export async function translateTaskRubricAndBlocksAI(
  input: TranslateTaskRubricInput,
  aiCaller?: (prompt: string) => Promise<string>
): Promise<TranslatedTaskRubricResult> {
  const title = input.taskTitle.trim() || "Actividad";
  const subjectName = input.subjectName?.trim() || "Materia universitaria";
  const description = (input.description ?? "").trim().slice(0, 4000);
  const officialRubricRaw = (input.officialRubricRaw ?? "").trim().slice(0, 6000);

  if (!aiCaller) {
    const config = await getGeminiConfig();
    if (!config.hasKey) {
      return buildFallbackRubricAndBlocks(input);
    }
  }

  const prompt = `Eres un tutor universitario colombiano práctico y empático (español es-CO).
Un estudiante tiene una entrega y necesita dos cosas:
1. Traducir la rúbrica oficial a criterios clarísimos en lenguaje cotidiano ("plainMeaning" + "mustHaveChecklist").
2. Dividir el trabajo en bloques de supervivencia accionables de 15 a 30 minutos cada uno, etiquetados exactamente como "OFFLINE_PAPEL" (se puede hacer a mano sin internet ni PC) o "ONLINE_PC" (requiere computador o plataforma).

Materia: ${subjectName}
Actividad: ${title} (${input.taskType || "HOMEWORK"})
${description ? `Instrucciones:\n"""\n${description}\n"""` : ""}
${officialRubricRaw ? `Rúbrica oficial / criterios del profesor:\n"""\n${officialRubricRaw}\n"""` : ""}

Reglas estrictas:
- "criteria": entre 2 y 6 criterios. Suma aproximada de "weightPct" = 100.
- "survivalBlocks": entre 2 y 5 bloques. Cada bloque DEBE tener "minutes" entre 15 y 30, y "mode" estrictamente "OFFLINE_PAPEL" o "ONLINE_PC". Incluye al menos un bloque "OFFLINE_PAPEL" cuando sea posible planear o esquematizar en papel.
- Usa Unicode directo para símbolos (p, q, →, x²), sin $ ... $.

Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta:
{
  "criteria": [
    {
      "id": "crit-1",
      "title": "Nombre del criterio",
      "weightPct": 40,
      "plainMeaning": "Qué significa en palabras simples para lograr la máxima nota.",
      "mustHaveChecklist": ["Requisito concreto 1", "Requisito concreto 2"]
    }
  ],
  "survivalBlocks": [
    {
      "id": "block-1",
      "title": "Bloque concreto de avance",
      "minutes": 20,
      "mode": "OFFLINE_PAPEL",
      "materials": ["Hoja", "Lápiz"],
      "checklist": ["Acción 1", "Acción 2"],
      "criterionIds": ["crit-1"]
    }
  ]
}`;

  try {
    const raw = aiCaller
      ? await aiCaller(prompt)
      : await generateContentResilient(prompt, DEFAULT_MODEL, {
          jsonMode: true,
          timeoutMs: 20000,
          maxOutputTokens: 2048,
          temperature: 0.3,
        });

    const parsed = extractJsonObject(raw);
    if (!parsed) return buildFallbackRubricAndBlocks(input);

    const rawCriteria = Array.isArray(parsed.criteria) ? parsed.criteria : [];
    const criteria: RubricCriterion[] = [];
    rawCriteria.slice(0, 10).forEach((item, idx) => {
      if (!item || typeof item !== "object") return;
      const rec = item as Record<string, unknown>;
      const cTitle = String(rec.title ?? "").trim().slice(0, 180);
      if (!cTitle) return;
      const id =
        typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim().slice(0, 60)
          : `crit-${idx + 1}`;
      const rawWeight = Number(rec.weightPct ?? 0);
      const weightPct = Number.isFinite(rawWeight)
        ? Math.min(100, Math.max(0, Math.round(rawWeight * 10) / 10))
        : 0;
      const plainMeaning = String(rec.plainMeaning ?? "").trim().slice(0, 900);
      const mustHaveChecklist = Array.isArray(rec.mustHaveChecklist)
        ? rec.mustHaveChecklist
            .map((m) => String(m ?? "").trim())
            .filter(Boolean)
            .slice(0, 10)
        : [];
      criteria.push({
        id,
        title: cTitle,
        weightPct,
        plainMeaning: plainMeaning || `Cumplir con ${cTitle}.`,
        mustHaveChecklist:
          mustHaveChecklist.length > 0 ? mustHaveChecklist : [`Verificar ${cTitle}`],
      });
    });

    const validCriterionIds = new Set(criteria.map((c) => c.id));
    const rawBlocks = Array.isArray(parsed.survivalBlocks) ? parsed.survivalBlocks : [];
    const survivalBlocks: SurvivalBlock[] = [];
    rawBlocks.slice(0, 10).forEach((item, idx) => {
      if (!item || typeof item !== "object") return;
      const rec = item as Record<string, unknown>;
      const bTitle = String(rec.title ?? "").trim().slice(0, 180);
      if (!bTitle) return;
      const id =
        typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim().slice(0, 60)
          : `block-${idx + 1}`;
      const materials = Array.isArray(rec.materials)
        ? rec.materials.map((m) => String(m ?? "").trim()).filter(Boolean).slice(0, 10)
        : [];
      const checklist = Array.isArray(rec.checklist)
        ? rec.checklist.map((c) => String(c ?? "").trim()).filter(Boolean).slice(0, 10)
        : [];
      const criterionIds = Array.isArray(rec.criterionIds)
        ? rec.criterionIds
            .map((cid) => String(cid ?? "").trim())
            .filter((cid) => validCriterionIds.has(cid))
            .slice(0, 10)
        : [];

      survivalBlocks.push({
        id,
        title: bTitle,
        minutes: clampSurvivalMinutes(rec.minutes),
        mode: normalizeSurvivalBlockMode(rec.mode),
        materials: materials.length > 0 ? materials : ["Apuntes de clase"],
        checklist: checklist.length > 0 ? checklist : [`Completar: ${bTitle}`],
        criterionIds,
      });
    });

    if (criteria.length === 0 || survivalBlocks.length === 0) {
      return buildFallbackRubricAndBlocks(input);
    }

    return {
      criteria,
      survivalBlocks,
      usedAI: true,
      modelUsed: DEFAULT_MODEL,
    };
  } catch {
    return buildFallbackRubricAndBlocks(input);
  }
}
