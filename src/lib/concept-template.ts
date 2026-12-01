export interface ConceptTemplateFields {
  whatIs: string;
  ownExample: string;
  memoryTrick: string;
  commonError: string;
  connections: string;
  reviewQuestion: string;
}

const HEADINGS = {
  whatIs: "## Qué es",
  ownExample: "## Ejemplo propio",
  memoryTrick: "## Truco para recordarlo",
  commonError: "## Error común",
  connections: "## Conexiones",
  reviewQuestion: "## Pregunta de repaso",
} as const;

export function hasConceptTemplate(markdown: string): boolean {
  if (!markdown) return false;
  return markdown.includes(HEADINGS.whatIs) && markdown.includes(HEADINGS.reviewQuestion);
}

export function parseConceptTemplate(markdown: string): ConceptTemplateFields {
  const empty: ConceptTemplateFields = {
    whatIs: "",
    ownExample: "",
    memoryTrick: "",
    commonError: "",
    connections: "",
    reviewQuestion: "",
  };
  if (!markdown) return empty;

  const extract = (heading: string, nextHeadings: string[]): string => {
    const startIdx = markdown.indexOf(heading);
    if (startIdx === -1) return "";
    const afterHeading = markdown.slice(startIdx + heading.length).replace(/^\r?\n/, "");
    let endIdx = afterHeading.length;
    for (const nh of nextHeadings) {
      const idx = afterHeading.indexOf(nh);
      if (idx !== -1 && idx < endIdx) {
        endIdx = idx;
      }
    }
    return afterHeading.slice(0, endIdx).trim();
  };

  return {
    whatIs: extract(HEADINGS.whatIs, [
      HEADINGS.ownExample,
      HEADINGS.memoryTrick,
      HEADINGS.commonError,
      HEADINGS.connections,
      HEADINGS.reviewQuestion,
    ]),
    ownExample: extract(HEADINGS.ownExample, [
      HEADINGS.memoryTrick,
      HEADINGS.commonError,
      HEADINGS.connections,
      HEADINGS.reviewQuestion,
    ]),
    memoryTrick: extract(HEADINGS.memoryTrick, [
      HEADINGS.commonError,
      HEADINGS.connections,
      HEADINGS.reviewQuestion,
    ]),
    commonError: extract(HEADINGS.commonError, [
      HEADINGS.connections,
      HEADINGS.reviewQuestion,
    ]),
    connections: extract(HEADINGS.connections, [HEADINGS.reviewQuestion]),
    reviewQuestion: extract(HEADINGS.reviewQuestion, []),
  };
}

export function serializeConceptTemplate(fields: ConceptTemplateFields): string {
  return [
    `${HEADINGS.whatIs}\n${fields.whatIs.trim()}`,
    `${HEADINGS.ownExample}\n${fields.ownExample.trim()}`,
    `${HEADINGS.memoryTrick}\n${fields.memoryTrick.trim()}`,
    `${HEADINGS.commonError}\n${fields.commonError.trim()}`,
    `${HEADINGS.connections}\n${fields.connections.trim()}`,
    `${HEADINGS.reviewQuestion}\n${fields.reviewQuestion.trim()}`,
  ].join("\n\n");
}
