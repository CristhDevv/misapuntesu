import { generateContentResilient, getGeminiConfig } from "@/lib/gemini";
import { RubricCriterion } from "@/lib/academic/survival-blocks";
import { checkSocraticNoSolutionGuard } from "@/lib/integrity";

const DEFAULT_MODEL = "gemini-3.5-flash";

export type SocraticCriterionStatus = "CUMPLIDO" | "PARCIAL" | "FALTANTE";

export interface SocraticCriterionResult {
  criterionId: string;
  criterionTitle: string;
  status: SocraticCriterionStatus;
  gapExplanation: string;
  guidingQuestion: string;
}

export interface AuditDraftAgainstRubricInput {
  taskTitle: string;
  rubricCriteria: RubricCriterion[];
  draftText: string;
}

export interface AuditDraftAgainstRubricResult {
  overallStatus: SocraticCriterionStatus;
  criteriaResults: SocraticCriterionResult[];
  priorityGap: string;
  summaryFeedback: string;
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

function normalizeStatus(raw: unknown): SocraticCriterionStatus {
  const upper = String(raw ?? "").trim().toUpperCase();
  if (upper === "CUMPLIDO") return "CUMPLIDO";
  if (upper === "PARCIAL") return "PARCIAL";
  return "FALTANTE";
}

function computeOverallStatus(
  results: SocraticCriterionResult[]
): SocraticCriterionStatus {
  if (results.length === 0) return "PARCIAL";
  if (results.every((r) => r.status === "CUMPLIDO")) return "CUMPLIDO";
  if (results.every((r) => r.status === "FALTANTE")) return "FALTANTE";
  return "PARCIAL";
}

function verifySocraticSafety(result: {
  criteriaResults: SocraticCriterionResult[];
  priorityGap: string;
  summaryFeedback: string;
}): { safe: boolean; reason?: string } {
  const combined = [
    result.priorityGap,
    result.summaryFeedback,
    ...result.criteriaResults.flatMap((c) => [c.gapExplanation, c.guidingQuestion]),
  ]
    .filter(Boolean)
    .join("\n");

  const guard = checkSocraticNoSolutionGuard(combined, 4);
  if (!guard.safe) {
    return guard;
  }

  for (const c of result.criteriaResults) {
    const wordCount = c.gapExplanation.trim().split(/\s+/).filter(Boolean).length;
    if (wordCount > 110) {
      return {
        safe: false,
        reason: "La explicación del criterio es demasiado extensa y podría estar reescribiendo párrafos.",
      };
    }
  }

  return { safe: true };
}

function buildSafeSocraticFallback(
  input: AuditDraftAgainstRubricInput
): AuditDraftAgainstRubricResult {
  const criteria =
    input.rubricCriteria.length > 0
      ? input.rubricCriteria
      : [
          {
            id: "crit-general",
            title: "Claridad, desarrollo y justificación",
            weightPct: 100,
            plainMeaning: "Justificar cada idea de forma ordenada y completa.",
            mustHaveChecklist: [],
          },
        ];

  const normalizedDraft = input.draftText.toLowerCase();
  const draftLength = input.draftText.trim().length;

  const criteriaResults: SocraticCriterionResult[] = criteria.map((c) => {
    const keywords = `${c.title} ${c.plainMeaning}`
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 5);
    const hits = keywords.filter((kw) => normalizedDraft.includes(kw)).length;

    const status: SocraticCriterionStatus =
      draftLength > 180 && hits >= 2
        ? "PARCIAL"
        : draftLength > 60 && hits >= 1
        ? "PARCIAL"
        : "FALTANTE";

    return {
      criterionId: c.id,
      criterionTitle: c.title,
      status,
      gapExplanation:
        status === "PARCIAL"
          ? `Tu borrador aborda ideas relacionadas con "${c.title}", pero aún conviene verificar si todos sus requisitos están explícitamente justificados.`
          : `En tu borrador actual todavía no se distingue con claridad el desarrollo correspondiente a "${c.title}".`,
      guidingQuestion: `¿Qué evidencia, cálculo o argumento concreto agregarías para demostrar que cumples con "${c.title}"?`,
    };
  });

  const overallStatus = computeOverallStatus(criteriaResults);
  const firstGap =
    criteriaResults.find((r) => r.status !== "CUMPLIDO")?.criterionTitle ||
    criteria[0].title;

  return {
    overallStatus,
    criteriaResults,
    priorityGap: `Fortalecer la justificación y evidencia en "${firstGap}".`,
    summaryFeedback:
      "Buen punto de partida. Revisa cada pregunta guía por criterio y fortalece tus argumentos con tus propias palabras antes de entregar.",
    usedAI: false,
    modelUsed: DEFAULT_MODEL,
  };
}

function normalizeAuditCandidate(
  parsed: Record<string, unknown>,
  criteria: RubricCriterion[]
): Omit<AuditDraftAgainstRubricResult, "usedAI" | "modelUsed"> {
  const rawResults = Array.isArray(parsed.criteriaResults)
    ? parsed.criteriaResults
    : [];

  const criteriaResults: SocraticCriterionResult[] = criteria.map((crit, idx) => {
    const matched = rawResults.find((item) => {
      if (!item || typeof item !== "object") return false;
      const rec = item as Record<string, unknown>;
      return (
        String(rec.criterionId ?? "").trim() === crit.id ||
        String(rec.criterionTitle ?? "").trim().toLowerCase() ===
          crit.title.trim().toLowerCase()
      );
    }) as Record<string, unknown> | undefined;

    const fallbackAtIdx =
      !matched && rawResults[idx] && typeof rawResults[idx] === "object"
        ? (rawResults[idx] as Record<string, unknown>)
        : undefined;
    const rec = matched ?? fallbackAtIdx;

    const status = normalizeStatus(rec?.status);
    const gapExplanation =
      String(rec?.gapExplanation ?? "").trim().slice(0, 500) ||
      `Revisa cómo estás sustentando "${crit.title}" en tu borrador.`;
    const guidingQuestion =
      String(rec?.guidingQuestion ?? "").trim().slice(0, 350) ||
      `¿Qué paso o evidencia te falta explicar para cubrir "${crit.title}"?`;

    return {
      criterionId: crit.id,
      criterionTitle: crit.title,
      status,
      gapExplanation,
      guidingQuestion,
    };
  });

  const overallStatus = parsed.overallStatus
    ? normalizeStatus(parsed.overallStatus)
    : computeOverallStatus(criteriaResults);

  const priorityGap =
    String(parsed.priorityGap ?? "").trim().slice(0, 300) ||
    criteriaResults.find((r) => r.status !== "CUMPLIDO")?.criterionTitle ||
    "Ninguna brecha crítica detectada.";

  const summaryFeedback =
    String(parsed.summaryFeedback ?? "").trim().slice(0, 700) ||
    "Revisa las preguntas guía de los criterios marcados como PARCIAL o FALTANTE.";

  return {
    overallStatus,
    criteriaResults,
    priorityGap,
    summaryFeedback,
  };
}

/**
 * Auditor Socrático contra rúbrica (es-CO):
 * Evalúa cada criterio como CUMPLIDO / PARCIAL / FALTANTE y entrega preguntas guía
 * SIN reescribir párrafos ni entregar soluciones o código completo (`checkSocraticNoSolutionGuard`).
 */
export async function auditDraftAgainstRubricAI(
  input: AuditDraftAgainstRubricInput,
  aiCaller?: (prompt: string) => Promise<string>
): Promise<AuditDraftAgainstRubricResult> {
  const criteria =
    input.rubricCriteria.length > 0
      ? input.rubricCriteria
      : [
          {
            id: "crit-general",
            title: "Desarrollo y sustentación",
            weightPct: 100,
            plainMeaning: "Responder lo solicitado con justificación clara.",
            mustHaveChecklist: [],
          },
        ];

  const draftText = input.draftText.trim().slice(0, 12000);
  if (!draftText) {
    return buildSafeSocraticFallback(input);
  }

  if (!aiCaller) {
    const config = await getGeminiConfig();
    if (!config.hasKey) {
      return buildSafeSocraticFallback(input);
    }
  }

  const criteriaPrompt = criteria
    .map(
      (c) =>
        `- id: "${c.id}", título: "${c.title}" (${c.weightPct}%). Significado: ${c.plainMeaning}${
          c.mustHaveChecklist.length > 0
            ? `. Lista: ${c.mustHaveChecklist.join("; ")}`
            : ""
        }`
    )
    .join("\n");

  const basePrompt = `Eres un auditor pedagógico SOCRÁTICO en español de Colombia (es-CO).
Evalúa el borrador del estudiante contra la rúbrica de "${input.taskTitle}".

Criterios de rúbrica:
${criteriaPrompt}

Borrador del estudiante:
"""
${draftText}
"""

REGLAS PEDAGÓGICAS E INTEGRIDAD ESTRICTAS:
1. PROHIBIDO reescribir párrafos por el estudiante, redactar su respuesta o entregar soluciones/código completo para copiar y pegar.
2. En cada criterio, indica el estado exacto: "CUMPLIDO", "PARCIAL" o "FALTANTE".
3. En "gapExplanation" (máx. 2 frases cortas), describe qué falta o qué está débil sin resolverlo por él.
4. En "guidingQuestion", haz UNA pregunta socrática concreta que lo haga pensar qué corregir o comprobar.
5. Usa Unicode directo para símbolos matemáticos/lógicos, sin $ ... $.

Devuelve ÚNICAMENTE JSON válido con esta estructura exacta:
{
  "overallStatus": "CUMPLIDO" | "PARCIAL" | "FALTANTE",
  "criteriaResults": [
    {
      "criterionId": "id exacto del criterio",
      "criterionTitle": "título del criterio",
      "status": "CUMPLIDO" | "PARCIAL" | "FALTANTE",
      "gapExplanation": "Breve diagnóstico de máximo 2 frases.",
      "guidingQuestion": "¿Pregunta guía socrática?"
    }
  ],
  "priorityGap": "Cuál es el criterio o brecha prioritaria para mejorar primero.",
  "summaryFeedback": "Mensaje corto y alentador con el foco inmediato."
}`;

  const callGemini = async (prompt: string) =>
    aiCaller
      ? aiCaller(prompt)
      : generateContentResilient(prompt, DEFAULT_MODEL, {
          jsonMode: true,
          timeoutMs: 20000,
          maxOutputTokens: 1024,
          temperature: 0.25,
        });

  try {
    const firstRaw = await callGemini(basePrompt);
    const firstJson = extractJsonObject(firstRaw);
    if (!firstJson) {
      return buildSafeSocraticFallback(input);
    }

    const firstCandidate = normalizeAuditCandidate(firstJson, criteria);
    const firstSafety = verifySocraticSafety(firstCandidate);
    if (firstSafety.safe) {
      return {
        ...firstCandidate,
        usedAI: true,
        modelUsed: DEFAULT_MODEL,
      };
    }

    // 1 reintento estricto si violó la regla socrática de cero soluciones
    const retryPrompt = `Tu respuesta anterior violó la regla socrática (${firstSafety.reason || "entregó texto/código resuelto"}).
Reformula la auditoría de "${input.taskTitle}" usando EXCLUSIVAMENTE diagnósticos breves (<= 2 frases) y preguntas guía socráticas.
PROHIBIDO incluir bloques de código de 4+ líneas, frases de "copia y pega" o respuestas listas.

Devuelve ÚNICAMENTE el JSON válido con "overallStatus", "criteriaResults", "priorityGap" y "summaryFeedback".`;

    const secondRaw = await callGemini(retryPrompt);
    const secondJson = extractJsonObject(secondRaw);
    if (!secondJson) {
      return buildSafeSocraticFallback(input);
    }

    const secondCandidate = normalizeAuditCandidate(secondJson, criteria);
    const secondSafety = verifySocraticSafety(secondCandidate);
    if (secondSafety.safe) {
      return {
        ...secondCandidate,
        usedAI: true,
        modelUsed: DEFAULT_MODEL,
      };
    }

    return buildSafeSocraticFallback(input);
  } catch {
    return buildSafeSocraticFallback(input);
  }
}
