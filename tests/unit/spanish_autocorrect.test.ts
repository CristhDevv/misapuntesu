import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyAutocorrectAtEnd,
  applyAutocorrectToInputValue,
  autocorrectSpanishWord,
  preserveWordCase,
  shouldCapitalizeSentenceStart,
} from "../../src/lib/spanish-autocorrect";

test("Unit - SpanishAutocorrect: tildes inequívocas y vocabulario universitario", () => {
  assert.equal(autocorrectSpanishWord("tambien", { capitalizeSentence: false }), "también");
  assert.equal(autocorrectSpanishWord("despues", { capitalizeSentence: false }), "después");
  assert.equal(autocorrectSpanishWord("logica", { capitalizeSentence: false }), "lógica");
  assert.equal(autocorrectSpanishWord("matematicas", { capitalizeSentence: false }), "matemáticas");
  assert.equal(autocorrectSpanishWord("examenes", { capitalizeSentence: false }), "exámenes");
  assert.equal(autocorrectSpanishWord("facil", { capitalizeSentence: false }), "fácil");
  assert.equal(autocorrectSpanishWord("espanol", { capitalizeSentence: false }), "español");
  assert.equal(autocorrectSpanishWord("manana", { capitalizeSentence: false }), "mañana");
  assert.equal(autocorrectSpanishWord("ensenanza", { capitalizeSentence: false }), "enseñanza");
  assert.equal(autocorrectSpanishWord("diseno", { capitalizeSentence: false }), "diseño");
});

test("Unit - SpanishAutocorrect: reglas morfológicas (-ción, -sión, -ogía y esdrújulas)", () => {
  assert.equal(autocorrectSpanishWord("ecuacion", { capitalizeSentence: false }), "ecuación");
  assert.equal(autocorrectSpanishWord("proposicion", { capitalizeSentence: false }), "proposición");
  assert.equal(autocorrectSpanishWord("conclusion", { capitalizeSentence: false }), "conclusión");
  assert.equal(autocorrectSpanishWord("tecnologia", { capitalizeSentence: false }), "tecnología");
  assert.equal(autocorrectSpanishWord("automatico", { capitalizeSentence: false }), "automático");
  assert.equal(autocorrectSpanishWord("geometrico", { capitalizeSentence: false }), "geométrico");
});

test("Unit - SpanishAutocorrect: interrogativos, contexto determinista y typos", () => {
  assert.equal(
    autocorrectSpanishWord("que", { textBeforeWord: "¿", capitalizeSentence: true }),
    "Qué"
  );
  assert.equal(
    autocorrectSpanishWord("como", { textBeforeWord: "Hola, ¿", capitalizeSentence: true }),
    "cómo"
  );
  assert.equal(
    autocorrectSpanishWord("que", { textBeforeWord: "¿por ", capitalizeSentence: true }),
    "qué"
  );

  // Sustantivos académicos promovidos y reglas deterministas
  assert.equal(
    autocorrectSpanishWord("calculo", { textBeforeWord: "el ", capitalizeSentence: false }),
    "cálculo"
  );
  assert.equal(
    autocorrectSpanishWord("formula", { textBeforeWord: "la ", capitalizeSentence: false }),
    "fórmula"
  );
  assert.equal(
    autocorrectSpanishWord("limite", { textBeforeWord: "un ", capitalizeSentence: false }),
    "límite"
  );
  for (const academic of [
    ["linea", "línea"],
    ["lineas", "líneas"],
    ["coordinacion", "coordinación"],
    ["cooperacion", "cooperación"],
    ["numero", "número"],
    ["titulo", "título"],
    ["capitulo", "capítulo"],
    ["formula", "fórmula"],
    ["practica", "práctica"],
    ["logica", "lógica"],
    ["implicita", "implícita"],
  ] as const) {
    assert.equal(
      autocorrectSpanishWord(academic[0], { textBeforeWord: "la ", capitalizeSentence: false }),
      academic[1]
    );
  }

  // Typos frecuentes
  assert.equal(autocorrectSpanishWord("qeu", { capitalizeSentence: false }), "que");
  assert.equal(autocorrectSpanishWord("poruqe", { capitalizeSentence: false }), "porque");
  assert.equal(autocorrectSpanishWord("aputnes", { capitalizeSentence: false }), "apuntes");
});

test("Unit - SpanishAutocorrect: mayúsculas, protecciones y helper de inputs", () => {
  assert.equal(preserveWordCase("tambien", "también"), "también");
  assert.equal(preserveWordCase("Tambien", "también"), "También");
  assert.equal(preserveWordCase("TAMBIEN", "también"), "TAMBIÉN");

  assert.equal(shouldCapitalizeSentenceStart(""), true);
  assert.equal(shouldCapitalizeSentenceStart("Final de idea. "), true);
  assert.equal(shouldCapitalizeSentenceStart("Final "), false);

  // Uso latinoamericano/colombiano: no forzar tildes peninsulares ni cambiar "video"/"periodo"
  for (const safe of ["si", "esta", "como", "el", "mas", "que", "solo", "hacia", "video", "periodo"]) {
    assert.equal(
      autocorrectSpanishWord(safe, { textBeforeWord: "texto ", capitalizeSentence: false }),
      null
    );
  }
  assert.equal(
    autocorrectSpanishWord("tambien", { textBeforeWord: "#", capitalizeSentence: false }),
    null
  );
  assert.equal(
    autocorrectSpanishWord("tambien", { textBeforeWord: "[[", capitalizeSentence: false }),
    null
  );
  assert.equal(
    autocorrectSpanishWord("logica", { textBeforeWord: "https://", capitalizeSentence: false }),
    null
  );
  assert.equal(
    autocorrectSpanishWord("tambien", {
      textBeforeWord: "texto ",
      ignoredWords: new Set(["tambien"]),
      capitalizeSentence: false,
    }),
    null
  );

  // Helper completo en input/textarea
  const first = applyAutocorrectToInputValue("tambien ", 8);
  assert.equal(first.nextValue, "También ");
  assert.equal(first.nextCursor, 8);
  assert.deepEqual(first.correction, { original: "tambien", corrected: "También", start: 0 });

  const mid = applyAutocorrectToInputValue("La ecuacion, y ", 12);
  assert.equal(mid.nextValue, "La ecuación, y ");
  assert.equal(mid.nextCursor, 12);

  // Espacio no separable (\u00A0) de Chrome / TipTap en negrita + fin de línea sin delimitador
  const nbspLine = applyAutocorrectToInputValue("la linea\u00A0", 9);
  assert.equal(nbspLine.nextValue, "la línea\u00A0");
  assert.equal(nbspLine.nextCursor, 9);

  const nbspCoord = applyAutocorrectToInputValue("coordinacion\u00A0", 13);
  assert.equal(nbspCoord.nextValue, "Coordinación\u00A0");
  assert.equal(nbspCoord.nextCursor, 13);

  const endFix = applyAutocorrectAtEnd("la linea coordinacion");
  assert.equal(endFix.nextText, "la linea coordinación");
  assert.deepEqual(endFix.correction, {
    original: "coordinacion",
    corrected: "coordinación",
  });
});
