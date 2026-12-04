export interface MeaningResult {
  term: string;
  partOfSpeech: string;
  definition: string;
  contextMeaning: string;
  synonyms: string[];
  example: string;
}

export function escapeNoteHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function formatSingleQuoteHtml(
  bookTitle: string,
  quote: string,
  options?: {
    pageNumber?: number | null;
    chapterLabel?: string | null;
    note?: string | null;
  }
): string {
  const locText = [
    options?.chapterLabel ? options.chapterLabel : null,
    options?.pageNumber ? `Pág. ${options.pageNumber}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const notePart = options?.note?.trim()
    ? `<p><strong>Nota:</strong> ${escapeNoteHtml(options.note.trim())}</p>`
    : "";

  return `<blockquote><p>${escapeNoteHtml(quote)}</p></blockquote><p><em>— ${escapeNoteHtml(bookTitle)}${locText ? ` (${escapeNoteHtml(locText)})` : ""}</em></p>${notePart}`;
}

export function formatHighlightsAsNoteHtml(
  bookTitle: string,
  highlights: Array<{
    quote: string;
    note?: string | null;
    pageNumber?: number | null;
    chapterLabel?: string | null;
  }>
): string {
  const header = `<h2>Subrayados de ${escapeNoteHtml(bookTitle)}</h2><p>${highlights.length} ${highlights.length === 1 ? "cita guardada" : "citas guardadas"}</p>`;
  const items = highlights.map((h) =>
    formatSingleQuoteHtml(bookTitle, h.quote, {
      pageNumber: h.pageNumber,
      chapterLabel: h.chapterLabel,
      note: h.note,
    })
  );
  return [header, ...items].join("\n<hr />\n");
}

export function parseMeaningJson(raw: string, fallbackTerm: string): MeaningResult {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(cleaned) as Partial<MeaningResult>;
    if (parsed && typeof parsed.definition === "string" && parsed.definition.trim()) {
      return {
        term: (parsed.term || fallbackTerm).trim(),
        partOfSpeech: (parsed.partOfSpeech || "Término").trim(),
        definition: parsed.definition.trim(),
        contextMeaning: (parsed.contextMeaning || "").trim(),
        synonyms: Array.isArray(parsed.synonyms)
          ? parsed.synonyms.filter((s): s is string => typeof s === "string" && s.trim().length > 0).slice(0, 6)
          : [],
        example: (parsed.example || "").trim(),
      };
    }
  } catch {
    // Fallback to plain text if model didn't emit strict JSON
  }

  return {
    term: fallbackTerm.trim(),
    partOfSpeech: "Concepto",
    definition: cleaned || "No se pudo obtener una definición.",
    contextMeaning: "",
    synonyms: [],
    example: "",
  };
}
