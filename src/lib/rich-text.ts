const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "strike",
  "del",
  "h1",
  "h2",
  "h3",
  "h4",
  "ul",
  "ol",
  "li",
  "blockquote",
  "hr",
  "a",
  "img",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "colgroup",
  "col",
  "span",
  "div",
  "mark",
  "code",
  "pre",
]);

const VOID_TAGS = new Set(["br", "hr", "img", "col"]);
const STRIP_WITH_CONTENT_TAGS = new Set(["script", "style", "svg", "math", "iframe", "object", "embed"]);

const ALLOWED_ATTR = new Set([
  "href",
  "target",
  "rel",
  "src",
  "alt",
  "title",
  "width",
  "height",
  "colspan",
  "rowspan",
  "style",
  "class",
  "data-color",
  "data-indent",
]);

const SAFE_STYLE_PROPS = new Set([
  "color",
  "background-color",
  "font-family",
  "font-size",
  "text-align",
  "margin-left",
  "padding-left",
  "min-width",
  "width",
]);

function filterSafeStyle(styleValue: string): string {
  if (!styleValue) return "";
  const safeParts: string[] = [];
  for (const decl of styleValue.split(";")) {
    const colonIdx = decl.indexOf(":");
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    const valLower = val.toLowerCase();
    if (
      valLower.includes("url(") ||
      valLower.includes("expression(") ||
      valLower.includes("javascript:") ||
      valLower.includes("vbscript:") ||
      valLower.includes("@import")
    ) {
      continue;
    }
    if (SAFE_STYLE_PROPS.has(prop) && val && !/[<>]/.test(val)) {
      safeParts.push(`${prop}: ${val}`);
    }
  }
  return safeParts.join("; ");
}

function isSafeHref(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("#")
  );
}

function isSafeImageSrc(src: string): boolean {
  const trimmed = src.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("https://") ||
    lower.startsWith("http://") ||
    lower.startsWith("/")
  ) {
    return true;
  }
  return /^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=]+$/i.test(trimmed);
}

function escapeAttrValue(val: string): string {
  return val.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function sanitizeAttributes(tagName: string, rawAttrs: string): string {
  if (!rawAttrs.trim()) return "";
  const attrs: string[] = [];
  const attrRegex = /([a-zA-Z0-9_-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  let hasExternalHref = false;

  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    const name = match[1].toLowerCase();
    if (name.startsWith("on") || !ALLOWED_ATTR.has(name)) {
      continue;
    }
    const val = (match[2] ?? match[3] ?? match[4] ?? "").trim();

    if (name === "style") {
      const safeStyle = filterSafeStyle(val);
      if (safeStyle) attrs.push(`style="${escapeAttrValue(safeStyle)}"`);
      continue;
    }

    if (name === "href") {
      if (tagName !== "a" || !isSafeHref(val)) continue;
      if (val.toLowerCase().startsWith("http://") || val.toLowerCase().startsWith("https://")) {
        hasExternalHref = true;
      }
      attrs.push(`href="${escapeAttrValue(val)}"`);
      continue;
    }

    if (name === "src") {
      if (tagName !== "img" || !isSafeImageSrc(val)) continue;
      attrs.push(`src="${escapeAttrValue(val)}"`);
      continue;
    }

    if (name === "target" || name === "rel") {
      continue;
    }

    attrs.push(`${name}="${escapeAttrValue(val)}"`);
  }

  if (tagName === "a" && hasExternalHref) {
    attrs.push(`target="_blank"`, `rel="noopener noreferrer nofollow"`);
  }

  return attrs.length > 0 ? " " + attrs.join(" ") : "";
}

export function isHtmlContent(value: string): boolean {
  if (!value) return false;
  return /<(p|h[1-6]|ul|ol|li|blockquote|table|hr|img|strong|em|u|s|span|div|a|br|mark)\b[^>]*>/i.test(
    value
  );
}

const LATEX_SYMBOL_MAP: Record<string, string> = {
  rightarrow: "→",
  to: "→",
  leftarrow: "←",
  leftrightarrow: "↔",
  Rightarrow: "⇒",
  implies: "⇒",
  Leftarrow: "⇐",
  Leftrightarrow: "⇔",
  iff: "⇔",
  approx: "≈",
  neq: "≠",
  leq: "≤",
  geq: "≥",
  times: "×",
  div: "÷",
  pm: "±",
  cdot: "·",
  infty: "∞",
  in: "∈",
  notin: "∉",
  subset: "⊂",
  subseteq: "⊆",
  forall: "∀",
  exists: "∃",
  land: "∧",
  wedge: "∧",
  lor: "∨",
  vee: "∨",
  neg: "¬",
  lnot: "¬",
  therefore: "∴",
  sim: "∼",
  equiv: "≡",
  cup: "∪",
  cap: "∩",
  emptyset: "∅",
  le: "≤",
  ge: "≥",
  ne: "≠",
  vdash: "⊢",
  models: "⊨",
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  Delta: "Δ",
  epsilon: "ε",
  theta: "θ",
  lambda: "λ",
  mu: "μ",
  pi: "π",
  sigma: "σ",
  Sigma: "Σ",
  omega: "ω",
  Omega: "Ω",
};

const SUPERSCRIPT_CHAR_MAP: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  n: "ⁿ",
  i: "ⁱ",
  "+": "⁺",
  "-": "⁻",
};

const SUBSCRIPT_CHAR_MAP: Record<string, string> = {
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
  i: "ᵢ",
  j: "ⱼ",
  k: "ₖ",
  n: "ₙ",
  "+": "₊",
  "-": "₋",
};

function formatLatexMathExpression(expr: string): string {
  let out = expr.trim();
  out = out.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]+)\}/g, "$1");
  out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "$1/$2");
  out = out.replace(/\\sqrt\{([^{}]+)\}/g, "√($1)");

  out = out.replace(/\\([a-zA-Z]+)\b/g, (full, cmd: string) => {
    return LATEX_SYMBOL_MAP[cmd] ?? full;
  });

  out = out.replace(/\^\{([0-9ni+\-])\}/g, (full, ch: string) => SUPERSCRIPT_CHAR_MAP[ch] ?? full);
  out = out.replace(/\^([0-9ni+\-])\b/g, (full, ch: string) => SUPERSCRIPT_CHAR_MAP[ch] ?? full);
  out = out.replace(/_\{([0-9ijkn+\-])\}/g, (full, ch: string) => SUBSCRIPT_CHAR_MAP[ch] ?? full);
  out = out.replace(/_([0-9ijkn])\b/g, (full, ch: string) => SUBSCRIPT_CHAR_MAP[ch] ?? full);

  out = out.replace(/<->/g, "↔").replace(/->/g, "→").replace(/=>/g, "⇒");
  out = out.replace(/\{([^{}]+)\}/g, "$1");
  out = out.replace(/¬\s+([a-zA-Z0-9(])/g, "¬$1");
  out = out.replace(/\s{2,}/g, " ");
  return out.trim();
}

function isLikelyInlineLatexMath(expr: string): boolean {
  if (!expr) return false;
  if (/[\n<>]/.test(expr)) return false;
  if (expr.length > 120) return false;
  if (/^\s|\s$/.test(expr)) return false;

  // Proteger montos reales en dinero ($50, $20.000, "Pasó de $20 a $50")
  if (/^\d/.test(expr)) {
    if (/^\d[\d.,]*$/.test(expr)) return false;
    if (/^\d[\d.,]*\s+[a-zA-ZáéíóúñÁÉÍÓÚÑ]/.test(expr)) return false;
    return /[\\^_=+\-*/×÷→←↔⇒⇔∧∨¬]/.test(expr);
  }

  // Variables simples o indexadas ($p$, $q$, $r$, $x^2$, $a_1$, $f'$)
  if (/^[a-zA-Z](?:_[a-zA-Z0-9{}]+|\^[a-zA-Z0-9{}]+)?'?$/.test(expr)) {
    return true;
  }

  // Comandos LaTeX explícitos (\land, \neg, \frac, \alpha, etc.)
  if (/\\[a-zA-Z]+/.test(expr)) {
    return true;
  }

  // Expresiones matemáticas/lógicas con operadores explícitos
  const hasMathOperator = /[=+\-*/^_×÷≤≥≠≈→←↔⇒⇔∧∨¬∀∃∈∉⊂⊆]/.test(expr);
  if (!hasMathOperator) return false;

  const plainWords = expr.match(/[a-zA-ZáéíóúñÁÉÍÓÚÑ]{3,}/g) || [];
  if (plainWords.length >= 4 && !expr.includes("\\")) return false;

  return true;
}

export function normalizeInlineLatexSymbols(text: string): string {
  if (!text || (!text.includes("\\") && !text.includes("$"))) return text;

  // 1. Bloques $$...$$ en una o pocas líneas
  let out = text.replace(/\$\$([^\n<>]{1,200}?)\$\$/g, (full, expr: string) => {
    const trimmed = expr.trim();
    if (!trimmed) return full;
    return formatLatexMathExpression(trimmed);
  });

  // 2. Comandos simples con o sin espacios internos ($ \rightarrow $)
  out = out.replace(/\$\s*\\([a-zA-Z]+)\s*\$/g, (full, cmd: string) => {
    return LATEX_SYMBOL_MAP[cmd] ?? full;
  });

  // 3. Expresiones inline $...$ ($p$, $q$, $p \land q$, $x^2$) protegiendo precios
  out = out.replace(/\$([^\n$<>]{1,120}?)\$/g, (full, expr: string) => {
    return isLikelyInlineLatexMath(expr) ? formatLatexMathExpression(expr) : full;
  });

  // 4. Comandos LaTeX sueltos sin delimitadores
  out = out.replace(/\\([a-zA-Z]+)\b/g, (full, cmd: string) => {
    return LATEX_SYMBOL_MAP[cmd] ?? full;
  });

  return out;
}

export function sanitizeRichHtml(html: string): string {
  if (!html || !html.trim()) return "";

  // 1. Eliminar comentarios HTML y etiquetas peligrosas junto con su contenido
  let cleaned = normalizeInlineLatexSymbols(html).replace(/<!--[\s\S]*?-->/g, "");
  for (const dangerous of STRIP_WITH_CONTENT_TAGS) {
    const blockRe = new RegExp(`<${dangerous}\\b[^>]*>[\\s\\S]*?<\\/${dangerous}>`, "gi");
    const selfRe = new RegExp(`<${dangerous}\\b[^>]*\\/?>`, "gi");
    cleaned = cleaned.replace(blockRe, "").replace(selfRe, "");
  }

  // 2. Filtrar etiquetas y atributos por lista blanca estricta
  cleaned = cleaned.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (full, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return "";
    }
    const isClosing = full.startsWith("</");
    if (isClosing) {
      return VOID_TAGS.has(tag) ? "" : `</${tag}>`;
    }
    const safeAttrs = sanitizeAttributes(tag, rawAttrs || "");
    return `<${tag}${safeAttrs}>`;
  });

  return cleaned.trim();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function applyInlineMarkdown(line: string): string {
  let out = escapeHtml(line);
  out = out.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*(.+?)\*/g, "<em>$1</em>");
  out = out.replace(/~~(.+?)~~/g, "<s>$1</s>");
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  return out;
}

export function plainTextOrMarkdownToHtml(raw: string): string {
  if (!raw || !raw.trim()) return "";
  if (isHtmlContent(raw)) {
    return sanitizeRichHtml(raw);
  }

  const lines = normalizeInlineLatexSymbols(raw).replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) {
      blocks.push("</ul>");
      inUl = false;
    }
    if (inOl) {
      blocks.push("</ol>");
      inOl = false;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      closeLists();
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      closeLists();
      blocks.push("<hr>");
      continue;
    }

    if (trimmed.startsWith("### ")) {
      closeLists();
      blocks.push(`<h3>${applyInlineMarkdown(trimmed.slice(4))}</h3>`);
      continue;
    }
    if (trimmed.startsWith("## ")) {
      closeLists();
      blocks.push(`<h2>${applyInlineMarkdown(trimmed.slice(3))}</h2>`);
      continue;
    }
    if (trimmed.startsWith("# ")) {
      closeLists();
      blocks.push(`<h1>${applyInlineMarkdown(trimmed.slice(2))}</h1>`);
      continue;
    }
    if (trimmed.startsWith("> ")) {
      closeLists();
      blocks.push(`<blockquote><p>${applyInlineMarkdown(trimmed.slice(2))}</p></blockquote>`);
      continue;
    }

    const ulMatch = trimmed.match(/^[-*•]\s+(.*)$/);
    if (ulMatch) {
      if (inOl) {
        blocks.push("</ol>");
        inOl = false;
      }
      if (!inUl) {
        blocks.push("<ul>");
        inUl = true;
      }
      blocks.push(`<li><p>${applyInlineMarkdown(ulMatch[1])}</p></li>`);
      continue;
    }

    const olMatch = trimmed.match(/^\d+[.)]\s+(.*)$/);
    if (olMatch) {
      if (inUl) {
        blocks.push("</ul>");
        inUl = false;
      }
      if (!inOl) {
        blocks.push("<ol>");
        inOl = true;
      }
      blocks.push(`<li><p>${applyInlineMarkdown(olMatch[1])}</p></li>`);
      continue;
    }

    closeLists();
    blocks.push(`<p>${applyInlineMarkdown(line)}</p>`);
  }

  closeLists();
  return sanitizeRichHtml(blocks.join(""));
}

export function richHtmlToPlainText(value: string): string {
  if (!value) return "";
  if (!isHtmlContent(value)) return value.trim();

  return value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|h1|h2|h3|h4|h5|h6|li|blockquote|div|tr)>/gi, "\n")
    .replace(/<hr\s*\/?>/gi, "\n---\n")
    .replace(/<t[dh][^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
