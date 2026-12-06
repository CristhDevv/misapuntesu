import { escapeNoteHtml } from "@/lib/books/quote-export";

export interface ClassSessionTopic {
  title: string;
  easyExplanation: string;
  teacherExamples: string;
  startMinute: number;
  endMinute?: number;
  keyTakeaways?: string[];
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

export type SessionSegmentKind =
  | "CONCEPT"
  | "EXAMPLE"
  | "EXAM_TIP"
  | "TASK"
  | "QA"
  | "LOGISTICS";

export interface SessionTranscriptSegment {
  startMinute: number;
  startSeconds?: number;
  speaker?: string;
  chapterIndex?: number | null;
  kind?: SessionSegmentKind;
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
      const startMinute = Math.max(0, Number(item.startMinute ?? item.minuto ?? 0) || 0);
      const endRaw = item.endMinute ?? item.finMinuto;
      const endMinute =
        endRaw !== undefined && endRaw !== null && !Number.isNaN(Number(endRaw))
          ? Math.max(startMinute, Number(endRaw))
          : undefined;
      const takeawaysRaw = item.keyTakeaways ?? item.ideasClave;
      const keyTakeaways = Array.isArray(takeawaysRaw)
        ? takeawaysRaw.map((k) => String(k ?? "").trim()).filter(Boolean).slice(0, 6)
        : undefined;

      return {
        title: String(item.title || item.titulo || "Tema sin título").trim(),
        easyExplanation: String(item.easyExplanation || item.explicacion || "").trim(),
        teacherExamples: String(item.teacherExamples || item.ejemplos || "").trim(),
        startMinute,
        ...(endMinute !== undefined ? { endMinute } : {}),
        ...(keyTakeaways && keyTakeaways.length > 0 ? { keyTakeaways } : {}),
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

const VALID_SEGMENT_KINDS = new Set<SessionSegmentKind>([
  "CONCEPT",
  "EXAMPLE",
  "EXAM_TIP",
  "TASK",
  "QA",
  "LOGISTICS",
]);

function normalizeSegmentKind(raw: unknown): SessionSegmentKind | undefined {
  if (typeof raw !== "string") return undefined;
  const upper = raw.trim().toUpperCase() as SessionSegmentKind;
  return VALID_SEGMENT_KINDS.has(upper) ? upper : undefined;
}

/**
 * Extrae marcas de tiempo de Whisper `[105.540 - 108.500]` o `[mm:ss]` / `(hh:mm:ss)`
 * devolviendo los segundos iniciales y el texto limpio sin la marca.
 */
export function stripLeadingTranscriptTimestamp(rawLine: string): {
  startSeconds?: number;
  text: string;
} {
  const trimmed = rawLine.trim();
  if (!trimmed) return { text: "" };

  // 1. Formato Whisper decimal en segundos: [105.540 - 108.500] texto
  const whisperMatch = trimmed.match(
    /^\[(\d+(?:\.\d+)?)\s*-\s*\d+(?:\.\d+)?\]\s*(.*)$/
  );
  if (whisperMatch) {
    const startSeconds = Math.max(0, Math.round(Number(whisperMatch[1]) || 0));
    return {
      startSeconds,
      text: (whisperMatch[2] || "").replace(/\s+/g, " ").trim(),
    };
  }

  // 2. Formato [mm:ss] o (hh:mm:ss) con rango opcional
  const clockMatch = trimmed.match(
    /^(?:\[|\()?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*-\s*\d{1,2}:\d{2}(?::\d{2})?)?(?:\]|\))?\s*(.*)$/
  );
  if (clockMatch) {
    const first = Number(clockMatch[1]);
    const second = Number(clockMatch[2]);
    const third = clockMatch[3] !== undefined ? Number(clockMatch[3]) : undefined;
    const startSeconds =
      third !== undefined ? first * 3600 + second * 60 + third : first * 60 + second;
    return {
      startSeconds: Math.max(0, startSeconds),
      text: (clockMatch[4] || "").replace(/\s+/g, " ").trim(),
    };
  }

  return { text: trimmed.replace(/\s+/g, " ") };
}

export function formatTimestampLabel(startMinute: number, startSeconds?: number): string {
  const totalSec =
    startSeconds !== undefined && !Number.isNaN(startSeconds)
      ? Math.max(0, Math.round(startSeconds))
      : Math.max(0, Math.round(startMinute * 60));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function detectSegmentKind(text: string, speaker?: string): SessionSegmentKind {
  const lower = text.toLowerCase();
  if (
    /(sale en el parcial|va para el parcial|en el parcial|en el examen|pregunta fija|ojo con esto|tengan muy en cuenta)/.test(
      lower
    )
  ) {
    return "EXAM_TIP";
  }
  if (
    /(subir sus tareas|para entregar|fecha l[íi]mite|en el foro|en el m[óo]dulo|taller para|actividad de la semana|les dejo la lectura)/.test(
      lower
    )
  ) {
    return "TASK";
  }
  if (
    /(por ejemplo|un ejemplo|imaginemos que|supongamos que|como cuando)/.test(lower)
  ) {
    return "EXAMPLE";
  }
  if (
    speaker?.toLowerCase().includes("estudiante") ||
    speaker?.toLowerCase().includes("alumno") ||
    /[¿?]/.test(text)
  ) {
    return "QA";
  }
  if (
    /(buenas tardes|buenas noches|buenos d[íi]as|saludo en el chat|me escuchan|levanten la mano|pantalla compartida|personas conectadas|damos unos minutos|c[áa]mara y el audio|quede registrado su ingreso)/.test(
      lower
    ) &&
    text.length < 380
  ) {
    return "LOGISTICS";
  }
  return "CONCEPT";
}

export function parseSessionSegments(segmentsJson?: string | null): SessionTranscriptSegment[] {
  return safeJsonArray(segmentsJson)
    .map<SessionTranscriptSegment | null>((raw) => {
      const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const cleaned = stripLeadingTranscriptTimestamp(String(item.text || ""));
      if (!cleaned.text) return null;

      const secRaw = item.startSeconds ?? cleaned.startSeconds;
      const startSeconds =
        secRaw !== undefined && secRaw !== null && !Number.isNaN(Number(secRaw))
          ? Math.max(0, Math.round(Number(secRaw)))
          : undefined;
      const startMinute =
        item.startMinute !== undefined && item.startMinute !== null && !Number.isNaN(Number(item.startMinute))
          ? Math.max(0, Number(item.startMinute))
          : startSeconds !== undefined
          ? Math.floor(startSeconds / 60)
          : 0;
      const speaker = item.speaker ? String(item.speaker).trim() : undefined;
      const kind = normalizeSegmentKind(item.kind) ?? detectSegmentKind(cleaned.text, speaker);
      const chapterIndex =
        item.chapterIndex === null
          ? null
          : item.chapterIndex !== undefined && !Number.isNaN(Number(item.chapterIndex))
          ? Math.max(0, Number(item.chapterIndex))
          : undefined;

      return {
        startMinute,
        ...(startSeconds !== undefined ? { startSeconds } : {}),
        ...(speaker ? { speaker } : {}),
        ...(chapterIndex !== undefined ? { chapterIndex } : {}),
        kind,
        text: cleaned.text,
      };
    })
    .filter((x): x is SessionTranscriptSegment => x !== null)
    .sort((a, b) => (a.startSeconds ?? a.startMinute * 60) - (b.startSeconds ?? b.startMinute * 60));
}

export function assignSegmentsToChapters(
  segments: SessionTranscriptSegment[],
  topics: ClassSessionTopic[]
): SessionTranscriptSegment[] {
  if (topics.length === 0) return segments;
  return segments.map((seg) => {
    if (seg.chapterIndex !== undefined) return seg;
    if (seg.kind === "LOGISTICS" && seg.startMinute < topics[0].startMinute) {
      return { ...seg, chapterIndex: null };
    }
    let matchedIndex: number | null = null;
    for (let i = 0; i < topics.length; i++) {
      const cur = topics[i];
      const next = topics[i + 1];
      const endMin = cur.endMinute ?? (next ? next.startMinute : Number.POSITIVE_INFINITY);
      if (seg.startMinute >= cur.startMinute && seg.startMinute <= endMin) {
        matchedIndex = i;
        break;
      }
    }
    if (matchedIndex === null && seg.startMinute >= topics[topics.length - 1].startMinute) {
      matchedIndex = topics.length - 1;
    }
    return { ...seg, chapterIndex: matchedIndex };
  });
}

export function buildTranscriptSegments(
  transcript: string,
  segmentsJson?: string | null,
  durationSeconds = 0,
  topics: ClassSessionTopic[] = []
): SessionTranscriptSegment[] {
  const existing = parseSessionSegments(segmentsJson);
  if (existing.length > 0) return assignSegmentsToChapters(existing, topics);

  const clean = (transcript || "").trim();
  if (!clean) return [];

  const rawBlocks = clean
    .split(/\n+/)
    .map((b) => b.trim())
    .filter(Boolean);

  // Si es un solo bloque largo sin saltos de línea, dividir en oraciones legibles
  const lines: string[] =
    rawBlocks.length >= 2
      ? rawBlocks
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

  const totalMinutes = Math.max(
    lines.length,
    Math.round(durationSeconds / 60) || lines.length * 2
  );

  // Paso 1: extraer timestamp limpio y hablante por línea
  const parsedLines = lines
    .map((rawLine, idx) => {
      const ts = stripLeadingTranscriptTimestamp(rawLine);
      let text = ts.text;
      let startSeconds = ts.startSeconds;
      let speaker: string | undefined;

      const spkMatch = text.match(/^(Profesor|Docente|Estudiante|Alumno|Speaker\s*\d+)\s*:\s*(.*)$/i);
      if (spkMatch && spkMatch[2]) {
        speaker = spkMatch[1];
        text = spkMatch[2].trim();
      }

      if (!text) return null;

      if (startSeconds === undefined) {
        const estMinute = Math.round((idx / Math.max(1, lines.length)) * totalMinutes);
        startSeconds = estMinute * 60;
      }
      const startMinute = Math.floor(startSeconds / 60);
      const kind = detectSegmentKind(text, speaker);

      return { startMinute, startSeconds, speaker, kind, text };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  // Paso 2: fusionar líneas cortas/partidas de Whisper en párrafos completos y digeribles
  const merged: SessionTranscriptSegment[] = [];
  for (const item of parsedLines) {
    const prev = merged[merged.length - 1];
    if (!prev) {
      merged.push({ ...item });
      continue;
    }

    const prevEndsSentence = /[.!?…]$/.test(prev.text);
    const sameSpeaker = (prev.speaker || "") === (item.speaker || "");
    const timeGap = (item.startSeconds ?? 0) - (prev.startSeconds ?? 0);
    const prevIsLogistics = prev.kind === "LOGISTICS";
    const curIsLogistics = item.kind === "LOGISTICS";

    const shouldMerge =
      sameSpeaker &&
      prevIsLogistics === curIsLogistics &&
      timeGap <= 90 &&
      prev.text.length < 360 &&
      (!prevEndsSentence || prev.text.length < 180);

    if (shouldMerge) {
      prev.text = `${prev.text} ${item.text}`.replace(/\s+/g, " ").trim();
      prev.kind = detectSegmentKind(prev.text, prev.speaker);
    } else {
      merged.push({ ...item });
    }
  }

  return assignSegmentsToChapters(merged, topics);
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
