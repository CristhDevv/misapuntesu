import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_QUOTE_THEME_ID,
  QUOTE_THEMES,
  computeCoverDrawRect,
  getCanvasDimensions,
  getQuoteTheme,
  getQuoteThemesByCategory,
} from "../../src/lib/books/quote-themes";

test("Unit - QuoteThemes: catálogo artístico completo, categorías y respaldo seguro", () => {
  assert.equal(QUOTE_THEMES.length, 18);
  assert.equal(getQuoteTheme(DEFAULT_QUOTE_THEME_ID).id, "principito_asteroid");
  assert.equal(getQuoteTheme("desconocido").id, DEFAULT_QUOTE_THEME_ID);

  assert.equal(getQuoteThemesByCategory("all").length, 18);
  assert.ok(getQuoteThemesByCategory("paintings").length >= 6);
  assert.ok(getQuoteThemesByCategory("storybook").length >= 5);
  assert.ok(getQuoteThemesByCategory("nature").length >= 3);
  assert.ok(getQuoteThemesByCategory("minimal").length >= 4);
});

test("Unit - QuoteThemes: archivos de pinturas reales existen en public/quote-backgrounds", () => {
  const withImages = QUOTE_THEMES.filter((t) => Boolean(t.imagePath));
  assert.equal(withImages.length, 14);

  for (const theme of withImages) {
    const cleanRel = theme.imagePath!.replace(/^\/+/, "");
    const absPath = path.resolve(process.cwd(), "public", cleanRel);
    assert.ok(fs.existsSync(absPath), `Falta archivo de fondo: ${absPath}`);
    const stat = fs.statSync(absPath);
    assert.ok(stat.size > 5000, `Archivo demasiado pequeño o corrupto: ${absPath}`);
  }
});

test("Unit - QuoteThemes: dimensiones WhatsApp y recorte cover exacto", () => {
  assert.deepEqual(getCanvasDimensions("4:5"), { width: 1080, height: 1350 });
  assert.deepEqual(getCanvasDimensions("9:16"), { width: 1080, height: 1920 });
  assert.deepEqual(getCanvasDimensions("1:1"), { width: 1080, height: 1080 });

  // Imagen ancha (1600x1200) sobre lienzo vertical 9:16 (1080x1920): recorta ancho horizontal
  const wideOnStory = computeCoverDrawRect(1600, 1200, 1080, 1920);
  assert.ok(Number.isFinite(wideOnStory.sx) && wideOnStory.sx > 0);
  assert.equal(wideOnStory.sy, 0);
  assert.equal(wideOnStory.sh, 1200);
  assert.ok(Math.abs(wideOnStory.sw / wideOnStory.sh - 1080 / 1920) < 0.001);

  // Imagen vertical (900x1200) sobre cuadrado 1:1 (1080x1080): recorta alto vertical
  const tallOnSquare = computeCoverDrawRect(900, 1200, 1080, 1080);
  assert.equal(tallOnSquare.sx, 0);
  assert.ok(Number.isFinite(tallOnSquare.sy) && tallOnSquare.sy > 0);
  assert.equal(tallOnSquare.sw, 900);
  assert.equal(tallOnSquare.sh, 900);
});
