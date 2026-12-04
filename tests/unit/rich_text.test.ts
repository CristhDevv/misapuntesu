import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isHtmlContent,
  normalizeInlineLatexSymbols,
  plainTextOrMarkdownToHtml,
  richHtmlToPlainText,
  sanitizeRichHtml,
} from "../../src/lib/rich-text";
import {
  combineNoteFieldsForLinks,
  extractHashtags,
  extractWikiLinks,
} from "../../src/lib/note-links";

test("Unit - RichText: sanitiza XSS y conserva estilos seguros", () => {
  const dirty = `
    <h1 style="text-align: center; color: #007AFF">Título</h1>
    <p style="font-family: Georgia; font-size: 18px; background: url(javascript:alert(1))">
      <strong onclick="alert(1)">Negrita</strong>
      <mark style="background-color: #FEF08A">Resaltado</mark>
      <a href="javascript:alert(1)">Malo</a>
      <a href="https://example.com">Bueno</a>
      <img src="data:image/svg+xml;base64,PHN2Zz4=" />
      <img src="https://example.com/foto.png" alt="ok" />
    </p>
    <script>alert("xss")</script>
  `;
  const clean = sanitizeRichHtml(dirty);
  assert.ok(!clean.includes("<script"));
  assert.ok(!clean.includes("onclick"));
  assert.ok(!clean.includes("javascript:"));
  assert.ok(!clean.includes("data:image/svg+xml"));
  assert.ok(clean.includes("text-align: center"));
  assert.ok(clean.includes("font-size: 18px"));
  assert.ok(clean.includes("background-color: #FEF08A"));
  assert.ok(clean.includes('href="https://example.com"'));
  assert.ok(clean.includes('src="https://example.com/foto.png"'));
});

test("Unit - RichText: convierte apuntes antiguos en texto plano/Markdown sin perder contenido", () => {
  const legacy = `# Clase 1\n\nTexto con **negrita** y *cursiva*.\n- Punto A\n- Punto B\n> Cita clave`;
  assert.equal(isHtmlContent(legacy), false);
  const html = plainTextOrMarkdownToHtml(legacy);
  assert.equal(isHtmlContent(html), true);
  assert.ok(html.includes("<h1>Clase 1</h1>"));
  assert.ok(html.includes("<strong>negrita</strong>"));
  assert.ok(html.includes("<em>cursiva</em>"));
  assert.ok(html.includes("<ul><li><p>Punto A</p></li><li><p>Punto B</p></li></ul>"));
  assert.ok(html.includes("<blockquote><p>Cita clave</p></blockquote>"));
});

test("Unit - RichText: extrae texto plano, #etiquetas y [[enlaces]] desde HTML enriquecido", () => {
  const html = `<h2>Resumen</h2><p>Repasar #parcial-1 y [[Derivadas]] antes del examen.</p>`;
  const plain = richHtmlToPlainText(html);
  assert.ok(!plain.includes("<h2>"));
  assert.ok(plain.includes("Resumen"));

  const combined = combineNoteFieldsForLinks({ freeContent: html });
  assert.deepEqual(extractHashtags(combined), ["parcial-1"]);
  assert.deepEqual(extractWikiLinks(combined), ["Derivadas"]);
});

test("Unit - RichText: normaliza símbolos LaTeX inline como $\\rightarrow$ a flechas limpias", () => {
  const raw = 'Una pregunta ("¿Lloverá hoy?" $\\rightarrow$ no es ni verdad ni mentira) y A $\\approx$ B $\\neq$ C.';
  const normalized = normalizeInlineLatexSymbols(raw);
  assert.ok(normalized.includes("→"));
  assert.ok(normalized.includes("≈"));
  assert.ok(normalized.includes("≠"));
  assert.ok(!normalized.includes("$\\rightarrow$"));
});
