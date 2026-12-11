import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSubjectSessionAlbums,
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

test("Unit - SessionsMedia: buildSubjectSessionAlbums separa materias, numera episodios y resume totales", () => {
  assert.deepEqual(buildSubjectSessionAlbums([], []), []);

  const subjects = [
    { id: "sub_tec", name: "Técnicas de Aprendizaje Autónomo", emoji: "🧠", color: "#AF52DE" },
    { id: "sub_lec", name: "Lectura y Escritura", emoji: "📖", color: "#007AFF" },
  ];

  const sessions = [
    {
      id: "s_tec_old",
      subjectId: "sub_tec",
      title: "Clase 1 dic — Toma de apuntes",
      date: new Date("2026-12-01T18:00:00Z"),
      audioCapsules: [makeAudio({ id: "aud_t1", durationSeconds: 300 })],
      videoClipsCount: 6,
    },
    {
      id: "s_lec_only",
      subjectId: "sub_lec",
      title: "Clase 9 dic — Minería de evidencia",
      date: new Date("2026-12-09T18:00:00Z"),
      audioCapsules: [],
      videoClipsCount: 4,
    },
    {
      id: "s_tec_new",
      subjectId: "sub_tec",
      title: "Clase 10 dic — Aprendizaje colaborativo",
      date: new Date("2026-12-10T18:00:00Z"),
      audioCapsules: [makeAudio({ id: "aud_t2", durationSeconds: 275 })],
      videoClipsCount: 7,
    },
  ];

  const albums = buildSubjectSessionAlbums(sessions, subjects);
  assert.equal(albums.length, 2);

  // Ordenados por clase más reciente primero (10 dic antes de 9 dic)
  assert.equal(albums[0].subjectId, "sub_tec");
  assert.equal(albums[0].subjectName, "Técnicas de Aprendizaje Autónomo");
  assert.equal(albums[0].sessionCount, 2);
  assert.equal(albums[0].audioCount, 2);
  assert.equal(albums[0].clipsCount, 13);
  assert.equal(albums[0].totalAudioSeconds, 575);
  assert.equal(albums[0].latestSessionTitle, "Clase 10 dic — Aprendizaje colaborativo");

  // Más reciente primero en despliegue, pero episodeNumber cronológico (2 = nueva, 1 = antigua)
  assert.equal(albums[0].sessions[0].id, "s_tec_new");
  assert.equal(albums[0].sessions[0].episodeNumber, 2);
  assert.equal(albums[0].sessions[1].id, "s_tec_old");
  assert.equal(albums[0].sessions[1].episodeNumber, 1);

  assert.equal(albums[1].subjectId, "sub_lec");
  assert.equal(albums[1].sessionCount, 1);
  assert.equal(albums[1].audioCount, 0);
  assert.equal(albums[1].clipsCount, 4);
  assert.equal(albums[1].sessions[0].episodeNumber, 1);
});
