"use client";

import { useEffect, useRef, useState, forwardRef, useImperativeHandle } from "react";
import { plainTextOrMarkdownToHtml, sanitizeRichHtml } from "@/lib/rich-text";
import type { ReaderEngineHandle } from "./PdfReaderEngine";
import {
  ReaderPrefs,
  TOCItem,
  SearchHit,
  HighlightItem,
  SelectionPayload,
  THEME_STYLES,
  HIGHLIGHT_COLOR_HEX,
} from "./types";

interface DocumentReaderEngineProps {
  blob: Blob;
  format: string;
  prefs: ReaderPrefs;
  initialLocation: string | null;
  highlights: HighlightItem[];
  onProgressChange: (info: {
    currentPage: number;
    totalPages: number;
    progressPercent: number;
    lastLocation: string;
  }) => void;
  onTocLoaded: (toc: TOCItem[]) => void;
  onTextSelect: (sel: SelectionPayload | null) => void;
  onHighlightClick?: (item: HighlightItem, rect: { top: number; left: number }) => void;
}

export const DocumentReaderEngine = forwardRef<
  ReaderEngineHandle,
  DocumentReaderEngineProps
>(function DocumentReaderEngine(
  {
    blob,
    format,
    prefs,
    initialLocation,
    highlights,
    onProgressChange,
    onTocLoaded,
    onTextSelect,
    onHighlightClick,
  },
  ref
) {
  const [html, setHtml] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageAnim, setPageAnim] = useState<string>("");
  const [flipSnapshot, setFlipSnapshot] = useState<{
    key: number;
    html: string;
    scrollTop: number;
    dir: "next" | "prev";
    height: number;
    width: number;
  } | null>(null);
  const flipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const highlightsRef = useRef<HighlightItem[]>(highlights);
  highlightsRef.current = highlights;

  useEffect(() => {
    let cancelled = false;

    async function parseDoc() {
      try {
        setLoading(true);
        setError(null);
        let rawHtml = "";

        if (format === "DOCX") {
          const mammoth = await import("mammoth");
          const buffer = await blob.arrayBuffer();
          const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
          rawHtml = sanitizeRichHtml(result.value || "");
        } else {
          const text = await blob.text();
          if (format === "HTML") {
            rawHtml = sanitizeRichHtml(text);
          } else if (format === "MD") {
            rawHtml = plainTextOrMarkdownToHtml(text);
          } else {
            // TXT
            const escaped = text
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;");
            rawHtml = escaped
              .split(/\n{2,}/)
              .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
              .join("");
          }
        }

        if (cancelled) return;
        setHtml(rawHtml);
        setLoading(false);
      } catch (err: unknown) {
        if (!cancelled) {
          setError((err as Error).message || "No se pudo leer este documento.");
          setLoading(false);
        }
      }
    }

    parseDoc();
    return () => {
      cancelled = true;
    };
  }, [blob, format]);

  // Construir TOC desde encabezados H1-H3 y restaurar scroll
  useEffect(() => {
    if (loading || !contentRef.current) return;
    const headings = Array.from(
      contentRef.current.querySelectorAll("h1, h2, h3")
    );
    const toc: TOCItem[] = headings.map((el, idx) => {
      const id = `doc_h_${idx}`;
      el.id = id;
      const level = el.tagName === "H1" ? 0 : el.tagName === "H2" ? 1 : 2;
      return {
        id,
        label: el.textContent?.trim() || `Sección ${idx + 1}`,
        target: id,
        level,
      };
    });
    onTocLoaded(toc);

    if (initialLocation && scrollRef.current) {
      const ratio = Number(initialLocation);
      if (!Number.isNaN(ratio) && ratio > 0 && ratio <= 1) {
        const maxScroll =
          scrollRef.current.scrollHeight - scrollRef.current.clientHeight;
        scrollRef.current.scrollTop = maxScroll * ratio;
      }
    }
  }, [loading, html, initialLocation, onTocLoaded]);

  // Pintar visualmente los subrayados guardados sobre el texto del documento
  useEffect(() => {
    if (loading || !contentRef.current) return;
    const container = contentRef.current;

    // Limpiar marcas previas antes de repintar
    const oldMarks = container.querySelectorAll("mark[data-highlight-id]");
    oldMarks.forEach((m) => {
      const parent = m.parentNode;
      if (!parent) return;
      while (m.firstChild) {
        parent.insertBefore(m.firstChild, m);
      }
      parent.removeChild(m);
      parent.normalize();
    });

    for (const h of highlights) {
      const target = h.quote?.trim();
      if (!target || target.length < 2) continue;
      const snippet = target.slice(0, 120);
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      let node: Text | null;
      while ((node = walker.nextNode() as Text | null)) {
        const idx = node.textContent?.indexOf(snippet) ?? -1;
        if (idx !== -1 && node.parentElement && !node.parentElement.closest("mark[data-highlight-id]")) {
          const range = document.createRange();
          range.setStart(node, idx);
          range.setEnd(node, Math.min(node.textContent!.length, idx + target.length));
          const mark = document.createElement("mark");
          mark.setAttribute("data-highlight-id", h.id);
          mark.style.backgroundColor =
            HIGHLIGHT_COLOR_HEX[h.color]?.bg || "rgba(255, 214, 10, 0.38)";
          mark.style.borderRadius = "4px";
          mark.style.padding = "0 2px";
          mark.style.cursor = "pointer";
          mark.style.color = "inherit";
          if (h.note) mark.title = h.note;
          try {
            range.surroundContents(mark);
          } catch {
            // Si el rango cruza múltiples elementos, resaltar el fragmento del nodo actual
            const fallbackRange = document.createRange();
            fallbackRange.setStart(node, idx);
            fallbackRange.setEnd(node, Math.min(node.textContent!.length, idx + snippet.length));
            try {
              fallbackRange.surroundContents(mark);
            } catch {
              // Ignore complex cross-node edge case
            }
          }
          break;
        }
      }
    }
  }, [loading, html, highlights]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight);
    const ratio = Math.min(1, Math.max(0, el.scrollTop / maxScroll));
    const totalPages = Math.max(1, Math.ceil(el.scrollHeight / Math.max(1, el.clientHeight)));
    const currentPage = Math.min(totalPages, Math.max(1, Math.round(ratio * totalPages) || 1));
    onProgressChange({
      currentPage,
      totalPages,
      progressPercent: Math.round(ratio * 100),
      lastLocation: ratio.toFixed(4),
    });
  };

  const extractSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !contentRef.current) {
      onTextSelect(null);
      return;
    }
    const quote = sel.toString().trim();
    if (!quote) return;
    const range = sel.getRangeAt(0);
    if (!contentRef.current.contains(range.commonAncestorContainer)) return;
    const rect = range.getBoundingClientRect();
    onTextSelect({
      quote,
      location: `doc-quote:${quote.slice(0, 48)}`,
      rect: { top: rect.top, left: rect.left + rect.width / 2 },
    });
  };

  const handleTouchEnd = () => {
    setTimeout(extractSelection, 80);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) {
      e.preventDefault();
      extractSelection();
    }
  };

  const triggerPageAnim = (dir: "next" | "prev") => {
    const mode = prefs.pageTransition || "flip";
    if (mode === "none" || prefs.layout === "scroll") return;
    const cls =
      mode === "flip"
        ? dir === "next"
          ? "animate-book-flip-next"
          : "animate-book-flip-prev"
        : dir === "next"
        ? "animate-book-slide-next"
        : "animate-book-slide-prev";
    setPageAnim("");
    requestAnimationFrame(() => setPageAnim(cls));
  };

  useImperativeHandle(ref, () => ({
    goToTarget(target) {
      const el = document.getElementById(target);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    goToPercent(percent) {
      const el = scrollRef.current;
      if (!el) return;
      const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight);
      el.scrollTo({ top: (percent / 100) * maxScroll, behavior: "smooth" });
    },
    prevPage() {
      const el = scrollRef.current;
      if (!el) return;
      const mode = prefs.pageTransition || "flip";
      if (prefs.layout !== "scroll" && mode === "flip" && contentRef.current) {
        if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
        setFlipSnapshot({
          key: Date.now(),
          html: contentRef.current.innerHTML,
          scrollTop: el.scrollTop,
          dir: "prev",
          height: el.clientHeight,
          width: contentRef.current.clientWidth,
        });
        flipTimerRef.current = setTimeout(() => setFlipSnapshot(null), 660);
        el.scrollTo({
          top: Math.max(0, el.scrollTop - el.clientHeight * 0.88),
          behavior: "instant",
        });
        return;
      }
      triggerPageAnim("prev");
      el.scrollBy({ top: -el.clientHeight * 0.85, behavior: "smooth" });
    },
    nextPage() {
      const el = scrollRef.current;
      if (!el) return;
      const mode = prefs.pageTransition || "flip";
      if (prefs.layout !== "scroll" && mode === "flip" && contentRef.current) {
        if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
        setFlipSnapshot({
          key: Date.now(),
          html: contentRef.current.innerHTML,
          scrollTop: el.scrollTop,
          dir: "next",
          height: el.clientHeight,
          width: contentRef.current.clientWidth,
        });
        flipTimerRef.current = setTimeout(() => setFlipSnapshot(null), 660);
        el.scrollTo({
          top: Math.min(el.scrollHeight - el.clientHeight, el.scrollTop + el.clientHeight * 0.88),
          behavior: "instant",
        });
        return;
      }
      triggerPageAnim("next");
      el.scrollBy({ top: el.clientHeight * 0.85, behavior: "smooth" });
    },
    async search(query) {
      const text = contentRef.current?.innerText || "";
      if (!query.trim() || !text) return [];
      const q = query.trim().toLowerCase();
      const hits: SearchHit[] = [];
      let pos = 0;
      const lower = text.toLowerCase();
      while (hits.length < 30) {
        const idx = lower.indexOf(q, pos);
        if (idx === -1) break;
        const start = Math.max(0, idx - 35);
        const end = Math.min(text.length, idx + q.length + 55);
        hits.push({
          id: `doc_hit_${idx}`,
          excerpt: text.slice(start, end),
          target: String(idx / Math.max(1, text.length)),
        });
        pos = idx + q.length;
      }
      return hits;
    },
    getVisibleText() {
      return contentRef.current?.innerText || "";
    },
  }));

  const theme = THEME_STYLES[prefs.theme];
  const fontCls =
    prefs.fontFamily === "serif"
      ? "font-serif"
      : prefs.fontFamily === "mono"
      ? "font-mono"
      : "font-sans";
  const maxWidthCls =
    prefs.margins === "narrow"
      ? "max-w-4xl"
      : prefs.margins === "wide"
      ? "max-w-xl"
      : "max-w-2xl";
  const lhStyle =
    prefs.lineHeight === "compact" ? 1.45 : prefs.lineHeight === "relaxed" ? 1.95 : 1.7;

  const docCardCls = `${fontCls} rounded-2xl shadow-md border border-black/5 px-6 sm:px-10 py-8 sm:py-10 [&>h1]:text-2xl [&>h1]:font-bold [&>h1]:my-4 [&>h2]:text-xl [&>h2]:font-semibold [&>h2]:my-3 [&>h3]:text-lg [&>h3]:font-semibold [&>h3]:my-2 [&>p]:my-3 [&>blockquote]:border-l-4 [&>blockquote]:border-[#007AFF] [&>blockquote]:pl-4 [&>blockquote]:italic [&>ul]:list-disc [&>ul]:pl-6 [&>ol]:list-decimal [&>ol]:pl-6`;

  return (
    <div className="relative flex-1 flex flex-col overflow-hidden" style={{ backgroundColor: theme.surface, color: theme.text }}>
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onMouseUp={extractSelection}
        onTouchEnd={handleTouchEnd}
        onContextMenu={handleContextMenu}
        onClick={(e) => {
          const markEl = (e.target as HTMLElement).closest("mark[data-highlight-id]");
          if (markEl && onHighlightClick) {
            const id = markEl.getAttribute("data-highlight-id");
            const found = highlightsRef.current.find((h) => h.id === id);
            if (found) {
              e.stopPropagation();
              const box = markEl.getBoundingClientRect();
              onHighlightClick(found, { top: box.top, left: box.left + box.width / 2 });
            }
          }
        }}
        className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 sm:py-8"
      >
        {loading ? (
          <div className="py-20 text-center text-sm text-[#8E8E93]">
            Preparando documento {format}...
          </div>
        ) : error ? (
          <div className="py-20 text-center text-sm text-[#FF3B30]">{error}</div>
        ) : (
          <article
            ref={contentRef}
            style={{
              backgroundColor: theme.bg,
              color: theme.text,
              fontSize: `${prefs.fontSize}px`,
              lineHeight: lhStyle,
              textAlign: prefs.textAlign,
            }}
            className={`${maxWidthCls} ${pageAnim} mx-auto min-h-[75vh] select-text ${docCardCls}`}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
      </div>

      {/* Hoja 3D real con el contenido exacto congelado al pasar de página */}
      {flipSnapshot && (
        <div
          key={flipSnapshot.key}
          data-testid="real-doc-page-flip"
          className="real-page-flip-stage pointer-events-none absolute inset-0 z-30 flex justify-center overflow-hidden px-4 sm:px-8"
        >
          <div
            style={{
              width: flipSnapshot.width,
              maxWidth: "100%",
              height: flipSnapshot.height,
            }}
            className="relative"
          >
            <div
              className={`absolute inset-0 rounded-2xl pointer-events-none ${
                flipSnapshot.dir === "next"
                  ? "animate-real-page-shadow-next bg-gradient-to-r from-black/30 via-black/10 to-transparent"
                  : "animate-real-page-shadow-prev bg-gradient-to-l from-black/30 via-black/10 to-transparent"
              }`}
            />
            <div
              className={`relative w-full h-full ${
                flipSnapshot.dir === "next"
                  ? "real-page-leaf-next"
                  : "real-page-leaf-prev"
              }`}
            >
              {/* Cara frontal con el texto exacto que estaba leyendo */}
              <div
                className="real-page-face-front absolute inset-0 rounded-2xl overflow-hidden shadow-2xl border border-black/10"
                style={{ backgroundColor: theme.bg, color: theme.text }}
              >
                <div
                  style={{
                    transform: `translateY(${Math.max(-flipSnapshot.scrollTop, -flipSnapshot.scrollTop + 24)}px)`,
                    fontSize: `${prefs.fontSize}px`,
                    lineHeight: lhStyle,
                    textAlign: prefs.textAlign,
                  }}
                  className={docCardCls}
                  dangerouslySetInnerHTML={{ __html: flipSnapshot.html }}
                />
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      flipSnapshot.dir === "next"
                        ? "linear-gradient(90deg, rgba(0,0,0,0.08) 0%, transparent 18%, rgba(255,255,255,0.18) 80%, rgba(0,0,0,0.12) 100%)"
                        : "linear-gradient(270deg, rgba(0,0,0,0.08) 0%, transparent 18%, rgba(255,255,255,0.18) 80%, rgba(0,0,0,0.12) 100%)",
                  }}
                />
              </div>

              {/* Cara posterior de papel cálido con texto invertido tenue */}
              <div className="real-page-face-back absolute inset-0 rounded-2xl overflow-hidden shadow-2xl border border-black/10 bg-[#FAF6EE]">
                <div
                  style={{
                    transform: `translateY(${Math.max(-flipSnapshot.scrollTop, -flipSnapshot.scrollTop + 24)}px) scaleX(-1)`,
                    fontSize: `${prefs.fontSize}px`,
                    lineHeight: lhStyle,
                    textAlign: prefs.textAlign,
                    opacity: 0.12,
                  }}
                  className={docCardCls}
                  dangerouslySetInnerHTML={{ __html: flipSnapshot.html }}
                />
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      flipSnapshot.dir === "next"
                        ? "linear-gradient(270deg, rgba(0,0,0,0.12) 0%, transparent 28%, rgba(0,0,0,0.05) 100%)"
                        : "linear-gradient(90deg, rgba(0,0,0,0.12) 0%, transparent 28%, rgba(0,0,0,0.05) 100%)",
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
