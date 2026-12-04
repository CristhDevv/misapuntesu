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
    onProgressChange,
    onTocLoaded,
    onTextSelect,
  },
  ref
) {
  const [html, setHtml] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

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

  const handleMouseUp = () => {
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
      el.scrollBy({ top: -el.clientHeight * 0.85, behavior: "smooth" });
    },
    nextPage() {
      const el = scrollRef.current;
      if (!el) return;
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

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      onMouseUp={handleMouseUp}
      className="flex-1 overflow-y-auto px-4 sm:px-8 py-8"
      style={{ backgroundColor: theme.bg, color: theme.text }}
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
            fontSize: `${prefs.fontSize}px`,
            lineHeight: lhStyle,
            textAlign: prefs.textAlign,
          }}
          className={`${maxWidthCls} mx-auto ${fontCls} prose prose-neutral max-w-none select-text [&>h1]:text-2xl [&>h1]:font-bold [&>h1]:my-4 [&>h2]:text-xl [&>h2]:font-semibold [&>h2]:my-3 [&>h3]:text-lg [&>h3]:font-semibold [&>h3]:my-2 [&>p]:my-3 [&>blockquote]:border-l-4 [&>blockquote]:border-[#007AFF] [&>blockquote]:pl-4 [&>blockquote]:italic [&>ul]:list-disc [&>ul]:pl-6 [&>ol]:list-decimal [&>ol]:pl-6`}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </div>
  );
});
