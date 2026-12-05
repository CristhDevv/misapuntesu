import { escapeNoteHtml } from "@/lib/books/quote-export";

export interface ClassSessionTopic {
  title: string;
  easyExplanation: string;
  teacherExamples: string;
  startMinute: number;
}

export interface SessionExamSignal {
  signal: string;
  quote?: string;
  startMinute?: number;
  importance: "high" | "medium";
}

export interface SessionDetectedTask {
  id: string;
  title: string;
  type: "HOMEWORK" | "EXAM" | "QUIZ" | "READING";
  dueHint?: string;
  details?: string;
  approvedTaskId?: string | null;
}

export interface SessionGlossaryItem {
  term: string;
  definition: string;
  teacherExample?: string;
}

export interface SessionMoment {
  id: string;
  tag: "exam" | "doubt" | "example";
  label: string;
  quote?: string;
  startMinute?: number;
  createdAt: string;
}

export interface SessionTranscriptSegment {
  startMinute: number;
  speaker?: string;
  text: string;
}

export interface SessionQuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  conceptLabel: string;
}

export interface SessionAiExtraction {
  summaryBullets: string[];
  topics: ClassSessionTopic[];
  examSignals: SessionExamSignal[];
  detectedTasks: SessionDetectedTask[];
  glossary: SessionGlossaryItem[];
}

export const EXAM_TASK_TYPES = ["EXAM", "QUIZ"] as const;
export const DELIVERABLE_TASK_TYPES = ["HOMEWORK", "READING"] as const;

export function isExamTaskType(type?: string | null): boolean {
  return type === "EXAM" || type === "QUIZ";
}

export function isDeliverableTaskType(type?: string | null): boolean {
  return !isExamTaskType(type);
}

function safeJsonArray(raw?: string | null): unknown[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function parseSessionTopics(topicsJson?: string | null): ClassSessionTopic[] {
  return safeJsonArray(topicsJson)
    .map((raw) => {
      const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      return {
        title: String(item.title || item.titulo || "Tema sin título").trim(),
        easyExplanation: String(item.easyExplanation || item.explicacion || "").trim(),
        teacherExamples: String(item.teacherExamples || item.ejemplos || "").trim(),
        startMinute: Number(item.startMinute ?? item.minuto ?? 0) || 0,
      };
    })
    .sort((a, b) => a.startMinute - b.startMinute);
}

export function parseSessionSummary(summaryBulletsJson?: string | null): string[] {
  return safeJsonArray(summaryBulletsJson)
    .map((s) => String(s ?? "").trim())
    .filter(Boolean);
}

export function parseSessionExamSignals(examSignalsJson?: string | null): SessionExamSignal[] {
  return safeJsonArray(examSignalsJson)
    .map((raw) => {
      const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const signal = String(item.signal || item.tema || "").trim();
      if (!signal) return null;
      const importance: "high" | "medium" = item.importance === "medium" ? "medium" : "high";
      const minRaw = item.startMinute ?? item.minuto;
      const startMinute =
        minRaw !== undefined && minRaw !== null && !Number.isNaN(Number(minRaw))
          ? Math.max(0, Number(minRaw))
          : undefined;
      return {
        signal,
        quote: item.quote ? String(item.quote).trim() : undefined,
        startMinute,
        importance,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

export function parseSessionDetectedTasks(detectedTasksJson?: string | null): SessionDetectedTask[] {
  return safeJsonArray(detectedTasksJson)
    .map((raw, idx) => {
      const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const title = String(item.title || "").trim();
      if (!title) return null;
      const rawType = String(item.type || "HOMEWORK").toUpperCase();
      const type: SessionDetectedTask["type"] =
        rawType === "EXAM" || rawType === "QUIZ" || rawType === "READING"
          ? rawType
          : "HOMEWORK";
      return {
        id: String(item.id || `det_task_${idx + 1}`),
        title,
        type,
        dueHint: item.dueHint ? String(item.dueHint).trim() : undefined,
        details: item.details ? String(item.details).trim() : undefined,
        approvedTaskId: item.approvedTaskId ? String(item.approvedTaskId) : null,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

export function parseSessionGlossary(glossaryJson?: string | null): SessionGlossaryItem[] {
  return safeJsonArray(glossaryJson)
    .map((raw) => {
      const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const term = String(item.term || item.termino || "").trim();
      const definition = String(item.definition || item.definicion || "").trim();
      if (!term || !definition) return null;
      return {
        term,
        definition,
        teacherExample: item.teacherExample ? String(item.teacherExample).trim() : undefined,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

export function parseSessionMoments(momentsJson?: string | null): SessionMoment[] {
  return safeJsonArray(momentsJson)
    .map((raw, idx) => {
      const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const label = String(item.label || "").trim();
      if (!label) return null;
      const rawTag = String(item.tag || "exam");
      const tag: SessionMoment["tag"] =
        rawTag === "doubt" || rawTag === "example" ? rawTag : "exam";
      const minRaw = item.startMinute;
      return {
        id: String(item.id || `mom_${idx + 1}`),
        tag,
        label,
        quote: item.quote ? String(item.quote).trim() : undefined,
        startMinute:
          minRaw !== undefined && minRaw !== null && !Number.isNaN(Number(minRaw))
            ? Math.max(0, Number(minRaw))
            : undefined,
        createdAt: String(item.createdAt || new Date().toISOString()),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

export function parseSessionSegments(segmentsJson?: string | null): SessionTranscriptSegment[] {
  return safeJsonArray(segmentsJson)
    .map((raw) => {
      const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const text = String(item.text || "").trim();
      if (!text) return null;
      return {
        startMinute: Math.max(0, Number(item.startMinute ?? 0) || 0),
        speaker: item.speaker ? String(item.speaker).trim() : undefined,
        text,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.startMinute - b.startMinute);
}

export function buildTranscriptSegments(
  transcript: string,
  segmentsJson?: string | null,
  durationSeconds = 0
): SessionTranscriptSegment[] {
  const existing = parseSessionSegments(segmentsJson);
  if (existing.length > 0) return existing;

  const clean = (transcript || "").trim();
  if (!clean) return [];

  const blocks = clean
    .split(/\n+/)
    .map((b) => b.trim())
    .filter(Boolean);

  // If transcript is one huge block without newlines, chunk by ~3 sentences for readable segments
  const lines: string[] =
    blocks.length >= 2
      ? blocks
      : clean
          .split(/(?<=[.!?])\s+/)
          .reduce<string[]>((acc, sentence) => {
            const last = acc[acc.length - 1];
            if (!last || last.length > 260) {
              acc.push(sentence);
            } else {
              acc[acc.length - 1] = `${last} ${sentence}`;
            }
            return acc;
          }, []);

  const totalMinutes = Math.max(lines.length, Math.round(durationSeconds / 60) || lines.length * 2);

  return lines.map((rawLine, idx) => {
    let text = rawLine;
    let startMinute = Math.round((idx / Math.max(1, lines.length)) * totalMinutes);
    let speaker: string | undefined;

    // Detect leading [mm:ss] or (hh:mm:ss) timestamps
    const tsMatch = text.match(/^(?:\[|\()?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\]|\))?\s*(.*)$/);
    if (tsMatch) {
      const first = Number(tsMatch[1]);
      const second = Number(tsMatch[2]);
      const hasHours = tsMatch[3] !== undefined;
      startMinute = hasHours ? first * 60 + second : first;
      text = tsMatch[4].trim() || text;
    }

    // Detect speaker prefix like "Profesor:" or "Estudiante:"
    const spkMatch = text.match(/^(Profesor|Docente|Estudiante|Alumno|Speaker\s*\d+)\s*:\s*(.*)$/i);
    if (spkMatch && spkMatch[2]) {
      speaker = spkMatch[1];
      text = spkMatch[2].trim();
    }

    return { startMinute, speaker, text };
  });
}

function stripJsonCodeFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

export function parseSessionExtractionJson(raw: string): SessionAiExtraction {
  const empty: SessionAiExtraction = {
    summaryBullets: [],
    topics: [],
    examSignals: [],
    detectedTasks: [],
    glossary: [],
  };

  try {
    const parsed = JSON.parse(stripJsonCodeFences(raw)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return empty;

    return {
      summaryBullets: Array.isArray(parsed.summaryBullets)
        ? parsed.summaryBullets.map((x) => String(x).trim()).filter(Boolean).slice(0, 8)
        : [],
      topics: Array.isArray(parsed.topics)
        ? parseSessionTopics(JSON.stringify(parsed.topics))
        : [],
      examSignals: Array.isArray(parsed.examSignals)
        ? parseSessionExamSignals(JSON.stringify(parsed.examSignals))
        : [],
      detectedTasks: Array.isArray(parsed.detectedTasks)
        ? parseSessionDetectedTasks(JSON.stringify(parsed.detectedTasks))
        : [],
      glossary: Array.isArray(parsed.glossary)
        ? parseSessionGlossary(JSON.stringify(parsed.glossary))
        : [],
    };
  } catch {
    return empty;
  }
}

export function parseSessionQuizJson(raw: string): SessionQuizQuestion[] {
  try {
    const parsed = JSON.parse(stripJsonCodeFences(raw));
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as Record<string, unknown>)?.questions)
      ? ((parsed as Record<string, unknown>).questions as unknown[])
      : [];

    return arr
      .map((item) => {
        const q = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
        const question = String(q.question || "").trim();
        const options = Array.isArray(q.options)
          ? q.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 4)
          : [];
        if (!question || options.length < 2) return null;
        const correctIndex = Math.min(
          options.length - 1,
          Math.max(0, Number(q.correctIndex ?? 0) || 0)
        );
        return {
          question,
          options,
          correctIndex,
          explanation: String(q.explanation || "").trim() || "Revisa este concepto en la sesión.",
          conceptLabel: String(q.conceptLabel || "Concepto de clase").trim(),
        };
      })
      .filter((x): x is SessionQuizQuestion => x !== null)
      .slice(0, 8);
  } catch {
    return [];
  }
}

export function formatSessionAsNoteHtml(
  title: string,
  summaryBullets: string[],
  topics: ClassSessionTopic[],
  glossary: SessionGlossaryItem[],
  examSignals: SessionExamSignal[]
): string {
  const parts: string[] = [`<h2>${escapeNoteHtml(title)}</h2>`];

  if (summaryBullets.length > 0) {
    parts.push("<h3>Resumen ejecutivo</h3>");
    parts.push(
      `<ul>${summaryBullets.map((b) => `<li>${escapeNoteHtml(b)}</li>`).join("")}</ul>`
    );
  }

  if (examSignals.length > 0) {
    parts.push("<h3>Señales de parcial</h3>");
    parts.push(
      `<ul>${examSignals
        .map(
          (s) =>
            `<li><strong>${escapeNoteHtml(s.signal)}</strong>${
              s.quote ? ` — <em>"${escapeNoteHtml(s.quote)}"</em>` : ""
            }</li>`
        )
        .join("")}</ul>`
    );
  }

  if (topics.length > 0) {
    parts.push("<h3>Temas explicados</h3>");
    for (const t of topics) {
      parts.push(`<h4>min ${t.startMinute} — ${escapeNoteHtml(t.title)}</h4>`);
      if (t.easyExplanation) parts.push(`<p>${escapeNoteHtml(t.easyExplanation)}</p>`);
      if (t.teacherExamples) {
        parts.push(
          `<blockquote><p><strong>Ejemplo del profesor:</strong> ${escapeNoteHtml(
            t.teacherExamples
          )}</p></blockquote>`
        );
      }
    }
  }

  if (glossary.length > 0) {
    parts.push("<h3>Glosario de la clase</h3>");
    parts.push(
      `<ul>${glossary
        .map(
          (g) =>
            `<li><strong>${escapeNoteHtml(g.term)}:</strong> ${escapeNoteHtml(g.definition)}${
              g.teacherExample ? ` <em>(${escapeNoteHtml(g.teacherExample)})</em>` : ""
            }</li>`
        )
        .join("")}</ul>`
    );
  }

  return parts.join("\n");
}

export function resolveSessionTopicsAfterAnalysis(
  existingTopics: ClassSessionTopic[],
  extractedTopics: ClassSessionTopic[]
): ClassSessionTopic[] {
  return existingTopics.length > 0 ? existingTopics : extractedTopics;
}

export function formatSessionDuration(durationSeconds?: number | null): string {
  const sec = Math.max(0, Number(durationSeconds) || 0);
  if (sec < 60) return `${sec}s`;
  const totalMin = Math.round(sec / 60);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}
