import { generateContentResilient, getGeminiConfig } from "@/lib/gemini";

const DEFAULT_MODEL = "gemini-3.5-flash";

export interface GenerateRemediationCapsuleInput {
  topicTitle: string;
  subtopicTitle?: string | null;
  plainSummary?: string | null;
  frictionPct?: number | null;
}

export interface RemediationQuickCheckItem {
  prompt: string;
  options: Array<{ id: string; text: string }>;
  correctOptionId: string;
  explanation: string;
}

export interface GeneratedRemediationCapsuleResult {
  title: string;
  explanationMarkdown: string;
  workedAnalogy: string;
  quickCheck: RemediationQuickCheckItem[];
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

function buildFallbackRemediationCapsule(
  input: GenerateRemediationCapsuleInput
): GeneratedRemediationCapsuleResult {
  const focus = input.subtopicTitle?.trim() || input.topicTitle.trim() || "Tema clave";
  const summary = input.plainSummary?.trim();

  return {
    title: `Cápsula de Nivelación: ${focus}`,
    explanationMarkdown: [
      `### ¿Por qué este tema suele enredar?`,
      `Cuando pasamos rápido por **${focus}**, es común intentar aplicar reglas de memoria sin revisar qué representa cada dato.`,
      summary
        ? `### Idea central desde cero\n${summary}`
        : `### Idea central desde cero\nDivide **${focus}** en tres pasos: (1) identifica qué cambia o qué te preguntan, (2) verifica las condiciones que deben cumplirse y (3) comprueba tu resultado con un caso sencillo.`,
    ].join("\n\n"),
    workedAnalogy: `Imagina que tomas TransMilenio o un bus intermunicipal en Colombia: antes de subirte verificas hacia qué portal va y qué paradas hace. En "${focus}" pasa igual: primero ubicas el punto de partida y la regla de parada antes de avanzar.`,
    quickCheck: [
      {
        prompt: `Antes de aplicar una fórmula o regla en "${focus}", ¿qué debes revisar primero?`,
        options: [
          { id: "a", text: "Qué datos tienes disponibles y qué condiciones exige el tema." },
          { id: "b", text: "Elegir el camino más largo sin leer el contexto." },
          { id: "c", text: "Suponer que todas las condiciones siempre se cumplen." },
        ],
        correctOptionId: "a",
        explanation:
          "Validar datos y condiciones iniciales evita el error más frecuente en este subtema.",
      },
      {
        prompt: `Verdadero o falso: Una buena forma de validar si entendiste "${focus}" es probar tu idea con un ejemplo pequeño.`,
        options: [
          { id: "v", text: "Verdadero" },
          { id: "f", text: "Falso" },
        ],
        correctOptionId: "v",
        explanation:
          "Verdadero: los casos pequeños permiten detectar inconsistencias en segundos.",
      },
    ],
    usedAI: false,
    modelUsed: DEFAULT_MODEL,
  };
}

/**
 * Genera una "Cápsula de Nivelación" compartida desde cero en español colombiano (es-CO)
 * con analogía cotidiana colombiana y mini-chequeo rápido de verificación.
 */
export async function generateRemediationCapsuleAI(
  input: GenerateRemediationCapsuleInput,
  aiCaller?: (prompt: string) => Promise<string>
): Promise<GeneratedRemediationCapsuleResult> {
  const topicTitle = input.topicTitle.trim() || "Tema de clase";
  const subtopicTitle = input.subtopicTitle?.trim() || "";
  const plainSummary = input.plainSummary?.trim().slice(0, 2000) || "";
  const frictionPct =
    typeof input.frictionPct === "number" && Number.isFinite(input.frictionPct)
      ? Math.round(input.frictionPct * 10) / 10
      : undefined;

  if (!aiCaller) {
    const config = await getGeminiConfig();
    if (!config.hasKey) {
      return buildFallbackRemediationCapsule(input);
    }
  }

  const prompt = `Eres un tutor universitario colombiano cercano, paciente y brillante (es-CO).
Un porcentaje importante del grupo (${frictionPct ?? "varios"}%) reportó dificultad o falló preguntas sobre este punto, así que debemos crear una "Cápsula de Nivelación" compartida desde cero.

Tema principal: ${topicTitle}
${subtopicTitle ? `Subtema con fricción: ${subtopicTitle}` : ""}
${plainSummary ? `Resumen de clase:\n"""\n${plainSummary}\n"""` : ""}

Reglas estrictas:
1. "title": Empieza con "Cápsula de Nivelación:" seguido del concepto clave.
2. "explanationMarkdown": Explica el concepto desde cero en Markdown claro y amable (máx. 260 palabras), atacando confusiones comunes sin tono regañón.
3. "workedAnalogy": Una analogía cotidiana 100% colombiana (café/tinto, TransMilenio, plaza de mercado, Nequi, factura de servicios, cocina, etc.) que conecte paso a paso con la lógica real del tema.
4. "quickCheck": 2 o 3 preguntas cortas de comprobación ("prompt", "options" [{ "id": "a", "text": "..." }], "correctOptionId", "explanation").
5. Usa Unicode limpio para símbolos matemáticos/lógicos (p, q, →, ∧, ∨, ¬, x²), sin $ ... $.

Devuelve ÚNICAMENTE un JSON válido:
{
  "title": "Cápsula de Nivelación: ...",
  "explanationMarkdown": "### Desde cero\\n...",
  "workedAnalogy": "Analogía cotidiana colombiana conectada al concepto...",
  "quickCheck": [
    {
      "prompt": "Pregunta rápida",
      "options": [
        { "id": "a", "text": "Opción A" },
        { "id": "b", "text": "Opción B" }
      ],
      "correctOptionId": "a",
      "explanation": "Por qué es correcta."
    }
  ]
}`;

  try {
    const raw = aiCaller
      ? await aiCaller(prompt)
      : await generateContentResilient(prompt, DEFAULT_MODEL, {
          jsonMode: true,
          timeoutMs: 20000,
          maxOutputTokens: 1536,
          temperature: 0.35,
        });

    const parsed = extractJsonObject(raw);
    if (!parsed) {
      return buildFallbackRemediationCapsule(input);
    }

    const title =
      String(parsed.title ?? "").trim().slice(0, 180) ||
      `Cápsula de Nivelación: ${subtopicTitle || topicTitle}`;
    const explanationMarkdown = String(parsed.explanationMarkdown ?? "").trim().slice(0, 3500);
    const workedAnalogy = String(parsed.workedAnalogy ?? "").trim().slice(0, 1500);

    const quickCheck: RemediationQuickCheckItem[] = [];
    const rawChecks = Array.isArray(parsed.quickCheck) ? parsed.quickCheck : [];
    rawChecks.slice(0, 3).forEach((item) => {
      if (!item || typeof item !== "object") return;
      const rec = item as Record<string, unknown>;
      const qPrompt = String(rec.prompt ?? "").trim().slice(0, 500);
      const rawOpts = Array.isArray(rec.options) ? rec.options : [];
      const options: Array<{ id: string; text: string }> = [];
      rawOpts.slice(0, 4).forEach((opt, idx) => {
        if (typeof opt === "string" && opt.trim()) {
          options.push({ id: `opt-${idx + 1}`, text: opt.trim().slice(0, 300) });
        } else if (opt && typeof opt === "object") {
          const oRec = opt as Record<string, unknown>;
          const text = String(oRec.text ?? "").trim();
          if (text) {
            options.push({
              id: String(oRec.id ?? `opt-${idx + 1}`).trim().slice(0, 40) || `opt-${idx + 1}`,
              text: text.slice(0, 300),
            });
          }
        }
      });

      if (!qPrompt || options.length < 2) return;
      const candidateCorrect = String(rec.correctOptionId ?? "").trim();
      const matched = options.find((o) => o.id === candidateCorrect) ?? options[0];

      quickCheck.push({
        prompt: qPrompt,
        options,
        correctOptionId: matched.id,
        explanation:
          String(rec.explanation ?? "").trim().slice(0, 700) ||
          "Revisa la analogía y la explicación desde cero.",
      });
    });

    if (!explanationMarkdown || !workedAnalogy) {
      return buildFallbackRemediationCapsule(input);
    }

    const fallback = buildFallbackRemediationCapsule(input);
    return {
      title,
      explanationMarkdown,
      workedAnalogy,
      quickCheck: quickCheck.length > 0 ? quickCheck : fallback.quickCheck,
      usedAI: true,
      modelUsed: DEFAULT_MODEL,
    };
  } catch {
    return buildFallbackRemediationCapsule(input);
  }
}
