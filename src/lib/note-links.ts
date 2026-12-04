/**
 * Utilidades puras para enlaces entre apuntes ([[Título]]) y etiquetas libres (#etiqueta).
 */
import { richHtmlToPlainText } from "./rich-text";

export function extractWikiLinks(text: string): string[] {
  if (!text) return [];
  const regex = /\[\[([^[\]\n]+)\]\]/g;
  const seen = new Set<string>();
  const results: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const raw = match[1].split("|")[0].trim();
    if (raw && !seen.has(raw.toLowerCase())) {
      seen.add(raw.toLowerCase());
      results.push(raw);
    }
  }
  return results;
}

export function extractHashtags(text: string): string[] {
  if (!text) return [];
  // Coincide con #etiqueta al inicio o después de espacio/puntuación (evita hex colors #FFFFFF o ## headings)
  const regex = /(?:^|[\s(])#([\p{L}\p{N}_-]{2,40})/gu;
  const seen = new Set<string>();
  const results: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const tag = match[1].trim().toLowerCase();
    // Ignorar códigos hexadecimales puros de 3 o 6 caracteres si alguien los pega
    if (/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(tag)) {
      continue;
    }
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      results.push(tag);
    }
  }
  return results;
}

export function combineNoteFieldsForLinks(note: {
  freeContent?: string | null;
  cornellCues?: string | null;
  cornellSummary?: string | null;
  feynmanSimple?: string | null;
  feynmanGaps?: string | null;
  feynmanExample?: string | null;
}): string {
  return [
    richHtmlToPlainText(note.freeContent || ""),
    note.cornellCues || "",
    note.cornellSummary || "",
    note.feynmanSimple || "",
    note.feynmanGaps || "",
    note.feynmanExample || "",
  ].join("\n");
}

export function parseTagsJson(tagsJson?: string | null): string[] {
  if (!tagsJson) return [];
  try {
    const parsed = JSON.parse(tagsJson);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .map((t) => String(t).replace(/^#/, "").trim().toLowerCase())
          .filter(Boolean)
      )
    );
  } catch {
    return [];
  }
}

export function buildMergedTagsJson(
  explicitTags: string[],
  inlineContent: string
): string {
  const inlineTags = extractHashtags(inlineContent);
  const merged = Array.from(
    new Set(
      [...explicitTags, ...inlineTags]
        .map((t) => t.replace(/^#/, "").trim().toLowerCase())
        .filter(Boolean)
    )
  );
  return JSON.stringify(merged);
}
