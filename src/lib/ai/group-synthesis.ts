import { generateContentResilient, getGeminiConfig } from "@/lib/gemini";
import { RubricCriterion } from "@/lib/academic/survival-blocks";
import {
  stripPiiFromText,
  validateGroupSynthesisIntegrity,
} from "@/lib/integrity";

const DEFAULT_MODEL = "gemini-3.5-flash";

export interface GroupSynthesisDraftInput {
  contentText: string;
  approachSummary?: string | null;
  authorName?: string | null;
  authorEmail?: string | null;
}

export interface GenerateAnonymousGroupSynthesisInput {
  taskTitle: string;
  rubricCriteria?: RubricCriterion[];
  drafts: GroupSynthesisDraftInput[];
}

export interface GeneratedGroupSynthesisResult {
  commonApproaches: string[];
  commonMistakes: string[];
  analogousExampleMarkdown: string;
  synthesisMarkdown: string;
  usedAI: boolean;
  integrityAdjusted: boolean;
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

function sanitizeDraftForPrompt(draft: GroupSynthesisDraftInput): string {
  let text = stripPiiFromText(draft.contentText || "");
  if (draft.authorEmail) {
    const escapedEmail = draft.authorEmail
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (escapedEmail) {
      text = text.replace(new RegExp(escapedEmail, "gi"), "[autor]");
    }
  }
  if (draft.authorName) {
    const parts = draft.authorName
      .trim()
      .split(/\s+/)
      .filter((p) => p.length >= 3);
    for (const part of parts) {
      const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      text = text.replace(new RegExp(`\\b${escaped}\\b`, "gi"), "[autor]");
    }
  }
  return text.replace(/\s+/g, " ").trim().slice(0, 600);
}

function parseSynthesisCandidate(
  parsed: Record<string, unknown>
): Omit<GeneratedGroupSynthesisResult, "usedAI" | "integrityAdjusted" | "modelUsed"> {
  const commonApproaches = Array.isArray(parsed.commonApproaches)
    ? parsed.commonApproaches
        .map((x) => stripPiiFromText(String(x ?? "").trim()))
        .filter(Boolean)
        .slice(0, 6)
    : [];
  const commonMistakes = Array.isArray(parsed.commonMistakes)
    ? parsed.commonMistakes
        .map((x) => stripPiiFromText(String(x ?? "").trim()))
        .filter(Boolean)
        .slice(0, 6)
    : [];
  const analogousExampleMarkdown = stripPiiFromText(
    String(parsed.analogousExampleMarkdown ?? "").trim()
  ).slice(0, 2200);
  const synthesisMarkdown = stripPiiFromText(
    String(parsed.synthesisMarkdown ?? "").trim()
  ).slice(0, 2500);

  return {
    commonApproaches,
    commonMistakes,
    analogousExampleMarkdown,
    synthesisMarkdown,
  };
}

function checkResultIntegrity(
  candidate: Omit<
    GeneratedGroupSynthesisResult,
    "usedAI" | "integrityAdjusted" | "modelUsed"
  >,
  drafts: GroupSynthesisDraftInput[]
) {
  const combined = [
    ...candidate.commonApproaches,
    ...candidate.commonMistakes,
    candidate.analogousExampleMarkdown,
    candidate.synthesisMarkdown,
  ]
    .filter(Boolean)
    .join("\n\n");

  const fullCheck = validateGroupSynthesisIntegrity(combined, drafts, 6);
  const cleanedApproaches = candidate.commonApproaches.map(
    (item) => validateGroupSynthesisIntegrity(item, drafts, 6).cleanedText
  );
  const cleanedMistakes = candidate.commonMistakes.map(
    (item) => validateGroupSynthesisIntegrity(item, drafts, 6).cleanedText
  );
  const cleanedAnalogy = validateGroupSynthesisIntegrity(
    candidate.analogousExampleMarkdown,
    drafts,
    6
  ).cleanedText;
  const cleanedSynthesis = validateGroupSynthesisIntegrity(
    candidate.synthesisMarkdown,
    drafts,
    6
  ).cleanedText;

  return {
    ok: fullCheck.ok,
    violations: fullCheck.violations,
    sanitized: {
      commonApproaches: cleanedApproaches,
      commonMistakes: cleanedMistakes,
      analogousExampleMarkdown: cleanedAnalogy,
      synthesisMarkdown: cleanedSynthesis,
    },
  };
}

function buildSafeFallbackSynthesis(
  input: GenerateAnonymousGroupSynthesisInput,
  integrityAdjusted: boolean
): GeneratedGroupSynthesisResult {
  const criteriaTitles = (input.rubricCriteria ?? [])
    .map((c) => c.title.trim())
    .filter(Boolean)
    .slice(0, 3);

  const safeDrafts = input.drafts.map((d) => ({
    contentText: d.contentText,
    authorName: d.authorName,
    authorEmail: d.authorEmail,
  }));

  const candidate = {
    commonApproaches: [
      `Estructurar el avance por bloques cortos conectados con ${criteriaTitles[0] || "los objetivos clave de la entrega"}.`,
      "Definir supuestos iniciales y comprobar cada paso intermedio antes de redactar el cierre.",
    ],
    commonMistakes: [
      "Omitir la justificación intermedia al pasar del planteamiento a la conclusión final.",
      `Dejar sin verificar alguno de los criterios evaluados (${criteriaTitles[1] || "rigor y claridad"}).`,
    ],
    analogousExampleMarkdown:
      "### Ejemplo análogo cotidiano\nPiensa en armar un presupuesto semanal antes de ir al mercado: primero anotas cuánto dinero tienes y las categorías prioritarias; luego revisas que cada gasto tenga soporte. En tu entrega pasa igual: primero fija tus supuestos y luego justifica cada paso.",
    synthesisMarkdown: `### Panorama anónimo del grupo (${input.drafts.length} avances analizados)\nEl grupo está priorizando ordenar las ideas principales antes de pulir la redacción final. Conviene revisar que cada afirmación quede respaldada paso a paso y validar los requisitos de la rúbrica sin omitir casos borde.`,
  };

  // Garantiza cumplimiento absoluto de validateGroupSynthesisIntegrity incluso ante entradas atípicas
  const verified = checkResultIntegrity(candidate, safeDrafts);
  return {
    ...verified.sanitized,
    usedAI: false,
    integrityAdjusted,
    modelUsed: DEFAULT_MODEL,
  };
}

/**
 * Genera una síntesis anónima del grupo para una tarea:
 * - Cero PII (sin nombres, correos ni teléfonos).
 * - Cero coincidencias literales de 6+ palabras con los borradores fuente.
 * - Ejecuta 1 reescritura restringida si `validateGroupSynthesisIntegrity` detecta violaciones,
 *   y cae a un resumen abstracto seguro si persiste el solapamiento.
 */
export async function generateAnonymousGroupSynthesisAI(
  input: GenerateAnonymousGroupSynthesisInput,
  aiCaller?: (prompt: string) => Promise<string>
): Promise<GeneratedGroupSynthesisResult> {
  const drafts = input.drafts.slice(0, 40);
  if (drafts.length === 0) {
    return buildSafeFallbackSynthesis(input, false);
  }

  if (!aiCaller) {
    const config = await getGeminiConfig();
    if (!config.hasKey) {
      return buildSafeFallbackSynthesis(input, false);
    }
  }

  const anonymizedSnippets = drafts
    .map((d, idx) => {
      const approach = d.approachSummary
        ? stripPiiFromText(d.approachSummary).slice(0, 180)
        : "";
      const excerpt = sanitizeDraftForPrompt(d);
      return `Avance #${idx + 1}${approach ? ` (enfoque: ${approach})` : ""}: ${excerpt}`;
    })
    .join("\n");

  const criteriaSummary = (input.rubricCriteria ?? [])
    .map((c) => `- ${c.title} (${c.weightPct}%): ${c.plainMeaning}`)
    .join("\n");

  const basePrompt = `Eres un tutor universitario colombiano experto en aprendizaje colaborativo e integridad académica (es-CO).
Analiza de forma ANÓNIMA y ABSTRACCIÓN PURA los patrones de ${drafts.length} avances estudiantiles para la actividad "${input.taskTitle}".

${criteriaSummary ? `Criterios de rúbrica:\n${criteriaSummary}\n` : ""}
Extractos anónimos (PROHIBIDO citar frases literales de 6 o más palabras):
"""
${anonymizedSnippets}
"""

REGLAS ANTI-PLAGIO Y PRIVACIDAD OBLIGATORIAS:
1. JAMÁS reproduzcas frases textuales de ningún estudiante (ni siquiera fragmentos de 5-6 palabras). Parafrasea todo a nivel de patrón conceptual.
2. JAMÁS menciones nombres propios, correos, teléfonos ni identifiques autores.
3. NO entregues la solución resuelta de la actividad; ofrece un ejemplo ANÁLOGO de otro dominio cotidiano.
4. Responde en JSON válido con exactamente estas claves:
{
  "commonApproaches": ["Patrón de enfoque 1", "Patrón de enfoque 2"],
  "commonMistakes": ["Error frecuente 1", "Error frecuente 2"],
  "analogousExampleMarkdown": "Un ejemplo análogo breve en Markdown de un contexto distinto (colombiano cotidiano).",
  "synthesisMarkdown": "Síntesis breve en Markdown sobre el progreso conceptual general y qué vigilar."
}`;

  const callGemini = async (prompt: string) =>
    aiCaller
      ? aiCaller(prompt)
      : generateContentResilient(prompt, DEFAULT_MODEL, {
          jsonMode: true,
          timeoutMs: 25000,
          maxOutputTokens: 1536,
          temperature: 0.35,
        });

  try {
    const firstRaw = await callGemini(basePrompt);
    const firstJson = extractJsonObject(firstRaw);
    if (!firstJson) {
      return buildSafeFallbackSynthesis(input, false);
    }

    const firstCandidate = parseSynthesisCandidate(firstJson);
    if (
      !firstCandidate.synthesisMarkdown &&
      firstCandidate.commonApproaches.length === 0
    ) {
      return buildSafeFallbackSynthesis(input, false);
    }

    const firstIntegrity = checkResultIntegrity(firstCandidate, drafts);
    if (firstIntegrity.ok) {
      return {
        ...firstIntegrity.sanitized,
        usedAI: true,
        integrityAdjusted: false,
        modelUsed: DEFAULT_MODEL,
      };
    }

    // 1 reescritura restringida cuando se detecta solapamiento literal de 6+ palabras o PII
    const rewritePrompt = `Tu respuesta anterior violó las reglas de integridad académica por las siguientes razones:
${firstIntegrity.violations.map((v) => `- ${v}`).join("\n")}

Reescribe COMPLETAMENTE la síntesis para "${input.taskTitle}" usando vocabulario totalmente distinto y abstracto.
PROHIBIDO repetir cualquier secuencia de 5+ palabras de los avances originales, y PROHIBIDO incluir nombres, correos o números de contacto.

Borrador anterior a reformular:
${JSON.stringify(firstIntegrity.sanitized)}

Devuelve ÚNICAMENTE el JSON válido con las mismas 4 claves: "commonApproaches", "commonMistakes", "analogousExampleMarkdown", "synthesisMarkdown".`;

    const secondRaw = await callGemini(rewritePrompt);
    const secondJson = extractJsonObject(secondRaw);
    if (!secondJson) {
      return buildSafeFallbackSynthesis(input, true);
    }

    const secondCandidate = parseSynthesisCandidate(secondJson);
    const secondIntegrity = checkResultIntegrity(secondCandidate, drafts);
    if (secondIntegrity.ok) {
      return {
        ...secondIntegrity.sanitized,
        usedAI: true,
        integrityAdjusted: true,
        modelUsed: DEFAULT_MODEL,
      };
    }

    // Respaldo seguro garantizado cuando la segunda pasada aún viola integridad
    return buildSafeFallbackSynthesis(input, true);
  } catch {
    return buildSafeFallbackSynthesis(input, false);
  }
}
