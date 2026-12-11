import test from "node:test";
import assert from "node:assert/strict";
import {
  filterTranscriptSegmentsByQuery,
  formatCompactAudioDuration,
  getClipPlaylistNav,
  pickPrimaryAudioCapsule,
  sortSessionClips,
} from "../../src/lib/sessions-media";
import type { SessionAudioCapsuleViewItem } from "../../src/lib/audio-capsules";
import type { SessionVideoClipViewItem } from "../../src/lib/session-clips";
import type { SessionTranscriptSegment } from "../../src/lib/sessions";

function makeAudio(
  overrides: Partial<SessionAudioCapsuleViewItem> = {}
): SessionAudioCapsuleViewItem {
  return {
    id: overrides.id ?? "aud_1",
    sessionId: "sess_1",
    subtopicId: overrides.subtopicId ?? null,
    subjectId: "subj_1",
    cohortId: null,
    externalKey: null,
    title: overrides.title ?? "Resumen de la clase",
    summary: overrides.summary ?? "",
    storageBucket: "audio-capsules",
    storagePath: "users/u1/sessions/s1/cap.ogg",
    mimeType: "audio/ogg",
    bitrateKbps: 24,
    durationSeconds: overrides.durationSeconds ?? 180,
    fileSizeBytes: 512_000,
    sha256Hash: null,
    orderIndex: overrides.orderIndex ?? 0,
    streamUrl: "/api/audio-capsules/aud_1/stream",
  };
}

function makeClip(
  overrides: Partial<SessionVideoClipViewItem> = {}
): SessionVideoClipViewItem {
  return {
    id: overrides.id ?? "clip_1",
    sessionId: "sess_1",
    subjectId: "subj_1",
    studyTopicId: overrides.studyTopicId ?? null,
    externalKey: null,
    topicIndex: null,
    topicTitle: "Tema",
    title: overrides.title ?? "Clip",
    summary: overrides.summary ?? "",
    startSeconds: overrides.startSeconds ?? 0,
    endSeconds: overrides.endSeconds ?? 60,
    durationSeconds: overrides.durationSeconds ?? 60,
    orderIndex: overrides.orderIndex ?? 0,
    hasThumbnail: false,
    mimeType: "video/mp4",
    fileSizeBytes: 1_000_000,
  };
}

test("Unit - SessionsMedia: pickPrimaryAudioCapsule prioriza cápsula general y orden", () => {
  assert.equal(pickPrimaryAudioCapsule([]), null);
  assert.equal(pickPrimaryAudioCapsule(null), null);

  const subAudio = makeAudio({ id: "sub_0", subtopicId: "st_1", orderIndex: 0 });
  const genAudio2 = makeAudio({ id: "gen_2", subtopicId: null, orderIndex: 2 });
  const genAudio1 = makeAudio({ id: "gen_1", subtopicId: null, orderIndex: 1 });

  const picked = pickPrimaryAudioCapsule([subAudio, genAudio2, genAudio1]);
  assert.equal(picked?.id, "gen_1");

  const onlySubPicked = pickPrimaryAudioCapsule([
    makeAudio({ id: "sub_b", subtopicId: "st_2", orderIndex: 3 }),
    makeAudio({ id: "sub_a", subtopicId: "st_1", orderIndex: 1 }),
  ]);
  assert.equal(onlySubPicked?.id, "sub_a");
});

test("Unit - SessionsMedia: sortSessionClips ordena por startSeconds y desempata por orderIndex", () => {
  assert.deepEqual(sortSessionClips([]), []);

  const input = [
    makeClip({ id: "c3", startSeconds: 450, orderIndex: 0, title: "Cierre" }),
    makeClip({ id: "c2", startSeconds: 120, orderIndex: 2, title: "Ejemplo B" }),
    makeClip({ id: "c1", startSeconds: 120, orderIndex: 1, title: "Ejemplo A" }),
    makeClip({ id: "c0", startSeconds: 30, orderIndex: 5, title: "Intro" }),
  ];

  const sorted = sortSessionClips(input);
  assert.deepEqual(
    sorted.map((c) => c.id),
    ["c0", "c1", "c2", "c3"]
  );
  // No muta el arreglo original
  assert.deepEqual(
    input.map((c) => c.id),
    ["c3", "c2", "c1", "c0"]
  );
});

test("Unit - SessionsMedia: getClipPlaylistNav calcula inicio, medio, fin, único y ausente", () => {
  const clips = [
    makeClip({ id: "a", title: "A" }),
    makeClip({ id: "b", title: "B" }),
    makeClip({ id: "c", title: "C" }),
  ];

  const first = getClipPlaylistNav(clips, "a");
  assert.equal(first.currentIndex, 0);
  assert.equal(first.prevClip, null);
  assert.equal(first.nextClip?.id, "b");
  assert.equal(first.positionLabel, "Clip 1 de 3");

  const middle = getClipPlaylistNav(clips, "b");
  assert.equal(middle.currentIndex, 1);
  assert.equal(middle.prevClip?.id, "a");
  assert.equal(middle.nextClip?.id, "c");
  assert.equal(middle.positionLabel, "Clip 2 de 3");

  const last = getClipPlaylistNav(clips, "c");
  assert.equal(last.currentIndex, 2);
  assert.equal(last.prevClip?.id, "b");
  assert.equal(last.nextClip, null);
  assert.equal(last.positionLabel, "Clip 3 de 3");

  const single = getClipPlaylistNav([makeClip({ id: "only" })], "only");
  assert.equal(single.prevClip, null);
  assert.equal(single.nextClip, null);
  assert.equal(single.positionLabel, "Clip 1 de 1");

  const missing = getClipPlaylistNav(clips, "nope");
  assert.equal(missing.currentIndex, -1);
  assert.equal(missing.positionLabel, undefined);
});

test("Unit - SessionsMedia: formatCompactAudioDuration formatea segundos, minutos y bordes", () => {
  assert.equal(formatCompactAudioDuration(0), "Audio");
  assert.equal(formatCompactAudioDuration(-15), "Audio");
  assert.equal(formatCompactAudioDuration(Number.NaN), "Audio");
  assert.equal(formatCompactAudioDuration(42), "42 s");
  assert.equal(formatCompactAudioDuration(180), "3 min");
  assert.equal(formatCompactAudioDuration(190), "3 min");
  assert.equal(formatCompactAudioDuration(215), "3:35");
});

test("Unit - SessionsMedia: filterTranscriptSegmentsByQuery oculta LOGISTICS sin búsqueda y cuenta matches", () => {
  const segments: SessionTranscriptSegment[] = [
    { startMinute: 0, kind: "LOGISTICS", text: "Buenas noches muchachos, ¿me escuchan?" },
    { startMinute: 5, kind: "CONCEPT", text: "La lectura crítica evalúa argumentos y fuentes." },
    { startMinute: 12, kind: "EXAMPLE", text: "Otro ejemplo de lectura literal frente a lectura inferencial." },
  ];

  const defaultView = filterTranscriptSegmentsByQuery(segments, "");
  assert.equal(defaultView.matchCount, 0);
  assert.deepEqual(
    defaultView.segments.map((s) => s.startMinute),
    [5, 12]
  );

  const searchLectura = filterTranscriptSegmentsByQuery(segments, "LECTURA");
  assert.equal(searchLectura.matchCount, 3);
  assert.deepEqual(
    searchLectura.segments.map((s) => s.startMinute),
    [5, 12]
  );

  const searchLogistics = filterTranscriptSegmentsByQuery(segments, "escuchan");
  assert.equal(searchLogistics.matchCount, 1);
  assert.deepEqual(
    searchLogistics.segments.map((s) => s.startMinute),
    [0]
  );
});
