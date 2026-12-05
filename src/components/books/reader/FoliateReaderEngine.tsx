"use client";

import { useEffect, useRef, useState, forwardRef, useImperativeHandle } from "react";
import type { FoliateViewElement, FoliateTOCItem } from "foliate-js/view.js";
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

interface FoliateReaderEngineProps {
  blob: Blob;
  fileName: string;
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

function buildFoliateCss(prefs: ReaderPrefs): string {
  const theme = THEME_STYLES[prefs.theme];
  const fontMap = {
    sans: '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif',
    serif: 'Georgia, "Times New Roman", serif',
    mono: '"JetBrains Mono", ui-monospace, monospace',
  };
  const lhMap = { compact: "1.45", normal: "1.68", relaxed: "1.95" };
  return `
    html, body {
      background: ${theme.bg} !important;
      color: ${theme.text} !important;
      font-family: ${fontMap[prefs.fontFamily]} !important;
      font-size: ${prefs.fontSize}px !important;
      line-height: ${lhMap[prefs.lineHeight]} !important;
      text-align: ${prefs.textAlign} !important;
    }
    a { color: #007AFF !important; }
  `;
}

export const FoliateReaderEngine = forwardRef<
  ReaderEngineHandle,
  FoliateReaderEngineProps
>(function FoliateReaderEngine(
  {
    blob,
    fileName,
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
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<FoliateViewElement | null>(null);
  const highlightsRef = useRef<HighlightItem[]>(highlights);
  highlightsRef.current = highlights;
  const syncedHighlightsRef = useRef<Map<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [curlAnim, setCurlAnim] = useState<{ key: number; dir: "next" | "prev" } | null>(null);
  const curlTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerCurlSheen = (dir: "next" | "prev") => {
    if (prefs.layout === "scroll" || (prefs.pageTransition || "flip") !== "flip") return;
    if (curlTimerRef.current) clearTimeout(curlTimerRef.current);
    setCurlAnim({ key: Date.now(), dir });
    curlTimerRef.current = setTimeout(() => setCurlAnim(null), 400);
  };

  useEffect(() => {
    let cancelled = false;
    let viewEl: FoliateViewElement | null = null;

    async function mountBook() {
      try {
        setLoading(true);
        setError(null);
        const { makeBook } = await import("foliate-js/view.js");
        const { Overlayer } = await import("foliate-js/overlayer.js");
        const file = new File([blob], fileName, { type: blob.type });
        const book = await makeBook(file);
        if (cancelled || !hostRef.current) return;

        hostRef.current.innerHTML = "";
        viewEl = document.createElement("foliate-view") as FoliateViewElement;
        viewEl.style.width = "100%";
        viewEl.style.height = "100%";
        viewEl.style.display = "block";
        hostRef.current.appendChild(viewEl);
        viewRef.current = viewEl;

        await viewEl.open(book);

        // Flatten TOC
        const tocItems: TOCItem[] = [];
        const walk = (items: FoliateTOCItem[] | undefined, level: number) => {
          if (!items) return;
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            tocItems.push({
              id: `fol_toc_${level}_${i}`,
              label: it.label || `Capítulo ${i + 1}`,
              target: it.href,
              level,
            });
            walk(it.subitems, level + 1);
          }
        };
        walk(book.toc, 0);
        onTocLoaded(tocItems);

        // Escuchar cambios de ubicación
        viewEl.addEventListener("relocate", (e: Event) => {
          const detail = (e as CustomEvent).detail as {
            fraction?: number;
            cfi?: string;
            location?: { current?: number; total?: number };
          };
          const pct = Math.round((detail.fraction ?? 0) * 100);
          onProgressChange({
            currentPage: (detail.location?.current ?? 0) + 1,
            totalPages: Math.max(1, detail.location?.total ?? 100),
            progressPercent: pct,
            lastLocation: detail.cfi || String(detail.fraction ?? 0),
          });
        });

        // Pintado visual de subrayados en foliate-js
        viewEl.addEventListener("draw-annotation", (e: Event) => {
          const detail = (e as CustomEvent).detail as {
            draw?: (func: unknown, opts?: { color?: string }) => void;
            annotation?: { color?: string };
          };
          detail?.draw?.(Overlayer.highlight, {
            color: detail.annotation?.color || "#FFD60A",
          });
        });

        // Clic sobre un subrayado existente
        viewEl.addEventListener("show-annotation", (e: Event) => {
          const detail = (e as CustomEvent).detail as {
            value?: string;
            range?: Range;
          };
          if (!detail?.value || !onHighlightClick) return;
          const found = highlightsRef.current.find((h) => h.location === detail.value);
          if (!found) return;
          const rangeRect = detail.range?.getBoundingClientRect();
          const frameEl = viewEl?.shadowRoot?.querySelector("iframe");
          const frame = frameEl?.getBoundingClientRect();
          onHighlightClick(found, {
            top: (frame?.top || 80) + (rangeRect?.top || 120),
            left: (frame?.left || 120) + (rangeRect?.left || 200) + (rangeRect?.width || 0) / 2,
          });
        });

        // Escuchar carga de sección para inyectar estilos y detectar selección (Shadow DOM + Touch)
        viewEl.addEventListener("load", (e: Event) => {
          const detail = (e as CustomEvent).detail as {
            doc?: Document;
            index?: number;
          };
          if (!detail?.doc || detail.index === undefined) return;
          const doc = detail.doc;
          const secIndex = detail.index;

          const emitSelection = () => {
            const sel = doc.getSelection();
            if (!sel || sel.isCollapsed) {
              onTextSelect(null);
              return;
            }
            const quote = sel.toString().trim();
            if (!quote || !viewEl) return;
            const range = sel.getRangeAt(0);
            const cfi = viewEl.getCFI(secIndex, range);
            const rect = range.getBoundingClientRect();
            const frameEl =
              (doc.defaultView?.frameElement as HTMLElement | null) ||
              viewEl.shadowRoot?.querySelector("iframe");
            const frame = frameEl?.getBoundingClientRect();
            onTextSelect({
              quote,
              location: cfi,
              rect: {
                top: (frame?.top || 80) + rect.top,
                left: (frame?.left || 100) + rect.left + rect.width / 2,
              },
            });
          };

          doc.addEventListener("mouseup", emitSelection);
          doc.addEventListener("touchend", () => setTimeout(emitSelection, 80));
          doc.addEventListener("contextmenu", (ev) => {
            const sel = doc.getSelection();
            if (sel && !sel.isCollapsed && sel.toString().trim()) {
              ev.preventDefault();
              emitSelection();
            }
          });
        });

        await viewEl.init({
          lastLocation: initialLocation || undefined,
          showTextStart: !initialLocation,
        });

        // Aplicar estilos iniciales
        viewEl.renderer?.setStyles?.(buildFoliateCss(prefs));
        setLoading(false);
      } catch (err: unknown) {
        if (!cancelled) {
          setError((err as Error).message || `No se pudo abrir este archivo ${format}.`);
          setLoading(false);
        }
      }
    }

    mountBook();

    return () => {
      cancelled = true;
      viewEl?.close?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blob, fileName]);

  // Actualizar estilos en caliente cuando cambian las preferencias
  useEffect(() => {
    const viewEl = viewRef.current;
    if (!viewEl) return;
    viewEl.renderer?.setStyles?.(buildFoliateCss(prefs));
    if (prefs.layout === "scroll") {
      viewEl.setAttribute("flow", "scrolled");
    } else {
      viewEl.setAttribute("flow", "paginated");
      viewEl.setAttribute("max-column-count", prefs.layout === "spread" ? "2" : "1");
    }
    if ((prefs.pageTransition || "flip") === "none") {
      viewEl.removeAttribute("animated");
    } else {
      viewEl.setAttribute("animated", "");
    }
  }, [prefs]);

  // Sincronizar subrayados guardados (añadir, actualizar color y eliminar borrados)
  useEffect(() => {
    const viewEl = viewRef.current;
    if (!viewEl) return;

    const prevMap = syncedHighlightsRef.current;
    const nextMap = new Map<string, string>();
    for (const h of highlights) {
      if (h.location) nextMap.set(h.location, h.color);
    }

    for (const [loc] of prevMap.entries()) {
      if (!nextMap.has(loc)) {
        viewEl.deleteAnnotation?.({ value: loc }).catch(() => {});
        viewEl.addAnnotation?.({ value: loc }, true).catch(() => {});
      }
    }

    for (const h of highlights) {
      if (!h.location) continue;
      const prevColor = prevMap.get(h.location);
      if (prevColor !== h.color) {
        if (prevColor !== undefined) {
          viewEl.deleteAnnotation?.({ value: h.location }).catch(() => {});
        }
        viewEl
          .addAnnotation({
            value: h.location,
            color: HIGHLIGHT_COLOR_HEX[h.color]?.border || "#FFD60A",
            note: h.note || undefined,
          })
          .catch(() => {});
      }
    }

    syncedHighlightsRef.current = nextMap;

    // Limpiar selección nativa dentro de los iframes del Shadow DOM tras subrayar/borrar
    try {
      const contents = viewEl.renderer?.getContents?.() || [];
      for (const c of contents) {
        c.doc?.getSelection?.()?.removeAllRanges();
      }
    } catch {
      // Ignore cross-frame selection errors
    }
  }, [highlights]);

  useImperativeHandle(ref, () => ({
    goToTarget(target) {
      viewRef.current?.goTo(target).catch(() => {});
    },
    goToPercent(percent) {
      viewRef.current?.goToFraction(Math.min(1, Math.max(0, percent / 100))).catch(() => {});
    },
    prevPage() {
      triggerCurlSheen("prev");
      if (format === "CBZ" && prefs.mangaMode) {
        viewRef.current?.next().catch(() => {});
      } else {
        viewRef.current?.prev().catch(() => {});
      }
    },
    nextPage() {
      triggerCurlSheen("next");
      if (format === "CBZ" && prefs.mangaMode) {
        viewRef.current?.prev().catch(() => {});
      } else {
        viewRef.current?.next().catch(() => {});
      }
    },
    async search(query) {
      const viewEl = viewRef.current;
      if (!viewEl || !query.trim()) return [];
      const hits: SearchHit[] = [];
      try {
        for await (const item of viewEl.search({ query: query.trim() })) {
          if (item === "done") break;
          if ("cfi" in item && item.cfi) {
            hits.push({
              id: `fol_hit_${hits.length}`,
              excerpt: String(item.excerpt || query),
              target: item.cfi,
            });
          } else if ("subitems" in item && Array.isArray(item.subitems)) {
            for (const sub of item.subitems) {
              hits.push({
                id: `fol_hit_${hits.length}`,
                excerpt: String(sub.excerpt || query),
                target: sub.cfi,
              });
            }
          }
          if (hits.length >= 40) break;
        }
      } catch {
        // Ignore search errors
      }
      return hits;
    },
    getVisibleText() {
      const contents = viewRef.current?.renderer?.getContents?.() || [];
      return contents.map((c) => c.doc?.body?.innerText || "").join("\n");
    },
  }));

  const theme = THEME_STYLES[prefs.theme];

  return (
    <div
      className="flex-1 relative overflow-hidden p-2 sm:p-4 flex"
      style={{ backgroundColor: theme.surface }}
    >
      <div
        className="flex-1 relative overflow-hidden rounded-2xl shadow-lg border border-black/10"
        style={{ backgroundColor: theme.bg }}
      >
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center text-sm text-[#8E8E93]">
            Preparando lector {format}...
          </div>
        )}
        {error && (
          <div className="absolute inset-0 z-10 flex items-center justify-center p-8 text-center text-sm text-[#FF3B30]">
            {error}
          </div>
        )}
        <div ref={hostRef} className="w-full h-full" />

        {/* Sombra sutil del lomo central en vista de 2 páginas */}
        {prefs.layout === "spread" && (
          <div className="pointer-events-none hidden md:block absolute inset-y-0 left-1/2 -translate-x-1/2 w-6 book-spine-shadow z-10" />
        )}

        {/* Barrido translúcido de luz y sombra sobre la hoja real al pasar página */}
        {curlAnim && (
          <div
            key={curlAnim.key}
            className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
          >
            <div
              className={`absolute inset-y-0 w-[28%] ${
                curlAnim.dir === "next"
                  ? "right-0 animate-epub-curl-next"
                  : "left-0 animate-epub-curl-prev"
              }`}
              style={{
                background:
                  curlAnim.dir === "next"
                    ? "linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.14) 38%, rgba(255,255,255,0.28) 58%, rgba(0,0,0,0.08) 80%, transparent 100%)"
                    : "linear-gradient(270deg, transparent 0%, rgba(0,0,0,0.14) 38%, rgba(255,255,255,0.28) 58%, rgba(0,0,0,0.08) 80%, transparent 100%)",
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
});
