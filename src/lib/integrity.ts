import crypto from "node:crypto";

export const DEFAULT_VERBATIM_SHINGLE_SIZE = 6;

/**
 * Computes a lowercase hex SHA-256 digest of a UTF-8 string.
 */
export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * Produces a canonical SHA-256 snapshot hash for a student's draft so unchanged
 * resubmissions do not consume Socratic review quota.
 */
export function normalizeDraftSnapshotHash(contentText: string, approachSummary = ""): string {
  const normalizedContent = contentText.replace(/\r\n/g, "\n").trim().replace(/\s+/g, " ");
  const normalizedApproach = approachSummary.replace(/\r\n/g, "\n").trim().replace(/\s+/g, " ");
  return sha256Hex(`${normalizedApproach}\n---\n${normalizedContent}`);
}

/**
 * Normalizes text for shingle matching (lowercase, ASCII-folded, punctuation stripped).
 */
export function normalizeIntegrityText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts consecutive N-word shingles (default 6 words) from normalized text.
 */
export function extractWordShingles(
  text: string,
  shingleSize = DEFAULT_VERBATIM_SHINGLE_SIZE
): Set<string> {
  const safeSize = Math.max(2, Math.floor(shingleSize));
  const words = normalizeIntegrityText(text).split(" ").filter(Boolean);
  const shingles = new Set<string>();
  if (words.length < safeSize) return shingles;

  for (let i = 0; i <= words.length - safeSize; i++) {
    shingles.add(words.slice(i, i + safeSize).join(" "));
  }
  return shingles;
}

/**
 * Detects whether `candidateText` reproduces any 6-word (or `shingleSize`-word) verbatim
 * sequence from any of `sourceTexts`.
 */
export function findVerbatimShingleOverlap(
  candidateText: string,
  sourceTexts: string[],
  shingleSize = DEFAULT_VERBATIM_SHINGLE_SIZE
): {
  hasOverlap: boolean;
  matchedShingles: string[];
} {
  const candidateShingles = extractWordShingles(candidateText, shingleSize);
  if (candidateShingles.size === 0 || sourceTexts.length === 0) {
    return { hasOverlap: false, matchedShingles: [] };
  }

  const matched = new Set<string>();
  for (const src of sourceTexts) {
    if (!src) continue;
    const srcShingles = extractWordShingles(src, shingleSize);
    for (const shingle of srcShingles) {
      if (candidateShingles.has(shingle)) {
        matched.add(shingle);
      }
    }
  }

  const matchedShingles = Array.from(matched);
  return {
    hasOverlap: matchedShingles.length > 0,
    matchedShingles,
  };
}

/**
 * Strips emails and phone-like sequences from synthesized group text.
 */
export function stripPiiFromText(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[correo oculto]")
    .replace(/\b(?:\+?\d[\d\s-]{7,}\d)\b/g, "[número oculto]");
}

/**
 * Validates anonymous group synthesis output against PII leaks and 6-word verbatim quotes.
 */
export function validateGroupSynthesisIntegrity(
  candidateText: string,
  sourceDrafts: Array<{ contentText: string; authorName?: string | null; authorEmail?: string | null }>,
  shingleSize = DEFAULT_VERBATIM_SHINGLE_SIZE
): {
  ok: boolean;
  cleanedText: string;
  violations: string[];
} {
  const cleanedText = stripPiiFromText(candidateText);
  const violations: string[] = [];

  if (cleanedText !== candidateText) {
    violations.push("La síntesis contenía correos o números de contacto que fueron redactados.");
  }

  const overlap = findVerbatimShingleOverlap(
    cleanedText,
    sourceDrafts.map((d) => d.contentText),
    shingleSize
  );
  if (overlap.hasOverlap) {
    violations.push(
      `Se detectó coincidencia literal de ${shingleSize}+ palabras con un borrador fuente.`
    );
  }

  const normRaw = normalizeIntegrityText(candidateText);
  const normCandidate = normalizeIntegrityText(cleanedText);
  for (const draft of sourceDrafts) {
    if (draft.authorEmail) {
      const emailLower = draft.authorEmail.trim().toLowerCase();
      if (emailLower && candidateText.toLowerCase().includes(emailLower)) {
        violations.push("La síntesis contiene un correo electrónico de un estudiante.");
        break;
      }
    }
    if (draft.authorName) {
      const firstName = normalizeIntegrityText(draft.authorName).split(" ")[0] || "";
      if (
        firstName.length >= 4 &&
        (new RegExp(`\\b${firstName}\\b`, "i").test(normCandidate) ||
          new RegExp(`\\b${firstName}\\b`, "i").test(normRaw))
      ) {
        violations.push("La síntesis menciona el nombre de un estudiante.");
        break;
      }
    }
  }

  return {
    ok: violations.length === 0,
    cleanedText,
    violations: Array.from(new Set(violations)),
  };
}

const DIRECT_SOLUTION_PATTERNS: RegExp[] = [
  /\baqu[ií]\s+tienes\s+(?:la\s+soluci[oó]n|el\s+trabajo|tu\s+entrega)\s+complet[ao]\b/i,
  /\bcopia\s+y\s+pega\s+(?:esto|este\s+texto|la\s+respuesta)\b/i,
  /\bsoluci[oó]n\s+completa\s*:/i,
  /\brespuesta\s+lista\s+para\s+entregar\b/i,
];

/**
 * Guardrail ensuring Socratic rubric feedback guides with questions/hints without
 * emitting full copy-paste solutions or multi-line ready-made code dumps.
 */
export function checkSocraticNoSolutionGuard(
  feedbackText: string,
  maxCodeBlockLines = 4
): { safe: boolean; reason?: string } {
  if (!feedbackText || !feedbackText.trim()) {
    return { safe: true };
  }

  for (const pattern of DIRECT_SOLUTION_PATTERNS) {
    if (pattern.test(feedbackText)) {
      return {
        safe: false,
        reason: "La retroalimentación socrática no puede entregar soluciones listas para copiar y pegar.",
      };
    }
  }

  const fencedBlocks = feedbackText.match(/```[\s\S]*?```/g) ?? [];
  for (const block of fencedBlocks) {
    const lineCount = block.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith("```")).length;
    if (lineCount >= maxCodeBlockLines) {
      return {
        safe: false,
        reason: "La retroalimentación socrática no puede incluir bloques largos de código resuelto.",
      };
    }
  }

  return { safe: true };
}
