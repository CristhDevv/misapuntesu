import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildTranscriptSegments,
  detectSegmentKind,
  formatTimestampLabel,
  parseSessionSegments,
  parseSessionTopics,
  stripLeadingTranscriptTimestamp,
} from "../../src/lib/sessions";

test("Unit - SessionsTranscript: limpia timestamps decimales de Whisper y formatea tiempo", () => {
  const clean = stripLeadingTranscriptTimestamp("[105.540 - 108.500]  Chicos, buenas tardes.");
  assert.equal(clean.startSeconds, 106);
  assert.equal(clean.text, "Chicos, buenas tardes.");

  assert.equal(formatTimestampLabel(1, 106), "01:46");
  assert.equal(formatTimestampLabel(65, 3905), "1:05:05");
});

test("Unit - SessionsTranscript: fusiona líneas rotas en párrafos y asigna capítulos y tipos", () => {
  const rawTranscript = [
    "[5.040 - 6.700]  Buenas tardes a todos.",
    "[10.920 - 15.000]  Por favor saludo en el chat para que quede registrado su ingreso.",
    "[300.000 - 305.000]  La falacia de falsa causa ocurre cuando",
    "[305.000 - 314.000]  asumimos que correlación implica causalidad directa sin pruebas.",
    "[620.000 - 630.000]  Ojo con esto porque es pregunta fija que sale en el parcial.",
  ].join("\n");

  const topics = parseSessionTopics(
    JSON.stringify([
      {
        title: "Falacias lógicas",
        startMinute: 4,
        endMinute: 12,
        easyExplanation: "Confundir coincidencia con causa.",
        teacherExamples: "Helados y calor.",
        keyTakeaways: ["Correlación no es causalidad", "Revisar fuentes"],
      },
    ])
  );

  assert.equal(topics[0].endMinute, 12);
  assert.deepEqual(topics[0].keyTakeaways, [
    "Correlación no es causalidad",
    "Revisar fuentes",
  ]);

  const segments = buildTranscriptSegments(rawTranscript, null, 700, topics);
  // Las líneas de Whisper partidas se fusionan en menos bloques limpios
  assert.ok(segments.length <= 3, `Expected merged segments <= 3, got ${segments.length}`);
  assert.equal(segments[0].kind, "LOGISTICS");
  assert.equal(segments[0].chapterIndex, null);

  const conceptSeg = segments.find((s) => s.text.includes("correlación implica causalidad"));
  assert.ok(conceptSeg, "Merged concept paragraph should exist");
  assert.equal(conceptSeg.chapterIndex, 0);
  assert.ok(!conceptSeg.text.includes("[300.000"));

  const examSeg = segments.find((s) => s.text.includes("pregunta fija"));
  assert.ok(examSeg);
  assert.equal(examSeg.kind, "EXAM_TIP");
  assert.equal(examSeg.chapterIndex, 0);
});

test("Unit - SessionsTranscript: parseSessionSegments conserva metadata estructurada del MCP", () => {
  const parsed = parseSessionSegments(
    JSON.stringify([
      {
        startSeconds: 425,
        speaker: "Profesor",
        chapterIndex: 1,
        kind: "EXAMPLE",
        text: "[425.0 - 430.0] Por ejemplo, un titular engañoso sin fuente primaria.",
      },
    ])
  );

  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].startMinute, 7);
  assert.equal(parsed[0].startSeconds, 425);
  assert.equal(parsed[0].speaker, "Profesor");
  assert.equal(parsed[0].chapterIndex, 1);
  assert.equal(parsed[0].kind, "EXAMPLE");
  assert.equal(
    parsed[0].text,
    "Por ejemplo, un titular engañoso sin fuente primaria."
  );

  assert.equal(detectSegmentKind("Recuerden subir sus tareas al módulo antes del viernes"), "TASK");
});
