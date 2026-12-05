"use client";

import { useEffect, useRef, useState, useCallback, forwardRef, useImperativeHandle } from "react";
import { ZoomIn, ZoomOut, RotateCw, Maximize2, MoveHorizontal } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  ReaderPrefs,
  TOCItem,
  SearchHit,
  HighlightItem,
  SelectionPayload,
  HIGHLIGHT_COLOR_HEX,
  THEME_STYLES,
} from "./types";

export interface ReaderEngineHandle {
  goToTarget: (target: string, pageNumber?: number | null) => void;
  goToPercent: (percent: number) => void;
  prevPage: () => void;
  nextPage: () => void;
  search: (query: string) => Promise<SearchHit[]>;
  getVisibleText: () => string;
}

interface PdfHighlightLoc {
  pageNumber: number;
  rects: Array<{ x: number; y: number; w: number; h: number }>;
}

interface PdfReaderEngineProps {
  blob: Blob;
  prefs: ReaderPrefs;
  initialPage: number;
  highlights: HighlightItem[];
  onPrefsChange: (patch: Partial<ReaderPrefs>) => void;
  onProgressChange: (info: {
    currentPage: number;
    totalPages: number;
    progressPercent: number;
    lastLocation: string;
  }) => void;
  onTocLoaded: (toc: TOCItem[]) => void;
  onThumbnailsUpdate: (thumbs: Record<number, string>) => void;
  onTextSelect: (sel: SelectionPayload | null) => void;
  onHighlightClick?: (item: HighlightItem, rect: { top: number; left: number }) => void;
}

function parsePdfHighlightLoc(loc: string): PdfHighlightLoc | null {
  try {
    const parsed = JSON.parse(loc);
    if (parsed && typeof parsed.pageNumber === "number" && Array.isArray(parsed.rects)) {
      return parsed as PdfHighlightLoc;
    }
  } catch {
    // Ignore
  }
  return null;
}

interface PdfPageCanvasProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  rotation: number;
  highlights: HighlightItem[];
  onSelect: (sel: SelectionPayload) => void;
  onHighlightClick?: (item: HighlightItem, rect: { top: number; left: number }) => void;
  onThumbnail?: (pageNum: number, dataUrl: string) => void;
}

function PdfPageCanvas({
  pdf,
  pageNumber,
  scale,
  rotation,
  highlights,
  onSelect,
  onHighlightClick,
  onThumbnail,
}: PdfPageCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState<{ width: number; height: number }>({
    width: 600,
    height: 820,
  });

  useEffect(() => {
    let cancelled = false;
    let renderTask: { promise: Promise<void>; cancel: () => void } | null = null;

    async function render() {
      const page = await pdf.getPage(pageNumber);
      if (cancelled) return;

      const viewport = page.getViewport({ scale, rotation });
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const canvas = canvasRef.current;
      const textLayerDiv = textLayerRef.current;
      if (!canvas || !textLayerDiv) return;

      setDims({ width: viewport.width, height: viewport.height });

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      renderTask = page.render({
        canvasContext: ctx,
        viewport,
        canvas,
      });

      try {
        await renderTask.promise;
      } catch {
        return;
      }
      if (cancelled) return;

      // Generar miniatura ligera si se solicita
      if (onThumbnail) {
        try {
          const thumbCanvas = document.createElement("canvas");
          const thumbScale = 120 / Math.max(1, viewport.width);
          thumbCanvas.width = 120;
          thumbCanvas.height = Math.max(1, Math.round(viewport.height * thumbScale));
          const tCtx = thumbCanvas.getContext("2d");
          if (tCtx) {
            tCtx.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
            onThumbnail(pageNumber, thumbCanvas.toDataURL("image/jpeg", 0.6));
          }
        } catch {
          // Ignore thumbnail error
        }
      }

      // Renderizar TextLayer seleccionable
      textLayerDiv.innerHTML = "";
      textLayerDiv.style.width = `${viewport.width}px`;
      textLayerDiv.style.height = `${viewport.height}px`;
      textLayerDiv.style.setProperty("--scale-factor", String(scale));

      try {
        const pdfjs = await import("pdfjs-dist");
        const textContent = await page.getTextContent();
        if (cancelled) return;
        const textLayer = new pdfjs.TextLayer({
          textContentSource: textContent,
          container: textLayerDiv,
          viewport,
        });
        await textLayer.render();
      } catch {
        // Ignore text layer errors on scanned PDFs
      }
    }

    render();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, scale, rotation, onThumbnail]);

  const extractSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !containerRef.current) return;
    const text = sel.toString().trim();
    if (!text) return;

    const range = sel.getRangeAt(0);
    if (!containerRef.current.contains(range.commonAncestorContainer)) return;

    const containerRect = containerRef.current.getBoundingClientRect();
    const clientRects = Array.from(range.getClientRects()).filter(
      (r) => r.width > 1 && r.height > 1
    );
    if (clientRects.length === 0) return;

    const normRects = clientRects.map((r) => ({
      x: (r.left - containerRect.left) / containerRect.width,
      y: (r.top - containerRect.top) / containerRect.height,
      w: r.width / containerRect.width,
      h: r.height / containerRect.height,
    }));

    const first = clientRects[0];
    onSelect({
      quote: text,
      location: JSON.stringify({ pageNumber, rects: normRects }),
      pageNumber,
      rect: { top: first.top, left: first.left + first.width / 2 },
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

  const pageHighlights = highlights
    .map((h) => ({ item: h, parsed: parsePdfHighlightLoc(h.location) }))
    .filter((x) => x.parsed && x.parsed.pageNumber === pageNumber);

  return (
    <div
      ref={containerRef}
      onMouseUp={extractSelection}
      onTouchEnd={handleTouchEnd}
      onContextMenu={handleContextMenu}
      style={{ width: dims.width, height: dims.height }}
      className="relative bg-white shadow-lg rounded-lg overflow-hidden select-text mx-auto my-2"
    >
      <canvas ref={canvasRef} className="block" />

      {/* Capa de subrayados normalizados (interactivos) */}
      <div className="absolute inset-0 pointer-events-none z-[3]">
        {pageHighlights.map(({ item, parsed }) =>
          parsed!.rects.map((r, idx) => (
            <div
              key={`${item.id}_${idx}`}
              onClick={(e) => {
                e.stopPropagation();
                if (onHighlightClick) {
                  const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  onHighlightClick(item, { top: box.top, left: box.left + box.width / 2 });
                }
              }}
              style={{
                left: `${r.x * 100}%`,
                top: `${r.y * 100}%`,
                width: `${r.w * 100}%`,
                height: `${r.h * 100}%`,
                backgroundColor:
                  HIGHLIGHT_COLOR_HEX[item.color]?.bg || "rgba(255,214,10,0.38)",
              }}
              className="absolute rounded-xs mix-blend-multiply pointer-events-auto cursor-pointer hover:opacity-80 transition-opacity"
              title={item.note || "Clic para editar o quitar subrayado"}
            />
          ))
        )}
      </div>

      {/* Capa de texto seleccionable */}
      <div
        ref={textLayerRef}
        className="pdf-text-layer absolute inset-0 overflow-hidden leading-none"
      />
    </div>
  );
}

export const PdfReaderEngine = forwardRef<ReaderEngineHandle, PdfReaderEngineProps>(
  function PdfReaderEngine(
    {
      blob,
      prefs,
      initialPage,
      highlights,
      onPrefsChange,
      onProgressChange,
      onTocLoaded,
      onThumbnailsUpdate,
      onTextSelect,
      onHighlightClick,
    },
    ref
  ) {
    const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
    const [numPages, setNumPages] = useState(1);
    const [currentPage, setCurrentPage] = useState(Math.max(1, initialPage));
    const [pageDirection, setPageDirection] = useState<"next" | "prev">("next");
    const prevPageRef = useRef(Math.max(1, initialPage));
    const [computedScale, setComputedScale] = useState(prefs.pdfZoom || 1.15);
    const [error, setError] = useState<string | null>(null);
    const [flipSnapshot, setFlipSnapshot] = useState<{
      key: number;
      imageUrl: string;
      dir: "next" | "prev";
      width: number;
      height: number;
    } | null>(null);
    const flipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const wrapperRef = useRef<HTMLDivElement>(null);
    const thumbsRef = useRef<Record<number, string>>({});

    useEffect(() => {
      let cancelled = false;
      let loadedPdf: PDFDocumentProxy | null = null;

      async function load() {
        try {
          const pdfjs = await import("pdfjs-dist");
          pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
          const buffer = await blob.arrayBuffer();
          const task = pdfjs.getDocument({ data: new Uint8Array(buffer) });
          loadedPdf = await task.promise;
          if (cancelled) {
            await (loadedPdf as unknown as { destroy?: () => Promise<void> }).destroy?.();
            return;
          }
          setPdf(loadedPdf);
          setNumPages(loadedPdf.numPages);
          const safeInitial = Math.min(Math.max(1, initialPage), loadedPdf.numPages);
          setCurrentPage(safeInitial);

          // Cargar TOC
          try {
            const outline = await loadedPdf.getOutline();
            if (outline && outline.length > 0) {
              const items: TOCItem[] = [];
              const walk = async (nodes: typeof outline, level: number) => {
                for (let i = 0; i < nodes.length; i++) {
                  const n = nodes[i];
                  let pageNum = 1;
                  try {
                    if (typeof n.dest === "string") {
                      const dest = await loadedPdf!.getDestination(n.dest);
                      if (dest?.[0]) {
                        pageNum = (await loadedPdf!.getPageIndex(dest[0])) + 1;
                      }
                    } else if (Array.isArray(n.dest) && n.dest[0]) {
                      pageNum = (await loadedPdf!.getPageIndex(n.dest[0])) + 1;
                    }
                  } catch {
                    pageNum = 1;
                  }
                  items.push({
                    id: `toc_${level}_${i}_${n.title}`,
                    label: n.title || `Sección ${i + 1}`,
                    target: String(pageNum),
                    level,
                  });
                  if (n.items?.length) {
                    await walk(n.items, level + 1);
                  }
                }
              };
              await walk(outline, 0);
              onTocLoaded(items);
            } else {
              onTocLoaded([]);
            }
          } catch {
            onTocLoaded([]);
          }
        } catch (err: unknown) {
          if (!cancelled) {
            setError((err as Error).message || "No se pudo abrir este PDF.");
          }
        }
      }

      load();

      return () => {
        cancelled = true;
        (loadedPdf as unknown as { destroy?: () => Promise<void> })?.destroy?.();
      };
    }, [blob, initialPage, onTocLoaded]);

    // Calcular zoom según fitMode
    useEffect(() => {
      if (!pdf || !wrapperRef.current) return;
      let active = true;
      async function calc() {
        if (prefs.pdfFitMode === "custom") {
          setComputedScale(prefs.pdfZoom);
          return;
        }
        const page = await pdf!.getPage(currentPage);
        if (!active || !wrapperRef.current) return;
        const base = page.getViewport({ scale: 1, rotation: prefs.pdfRotation });
        const availW = Math.max(300, wrapperRef.current.clientWidth - 48);
        const availH = Math.max(400, wrapperRef.current.clientHeight - 48);
        const factor = prefs.layout === "spread" ? 0.48 : 1;
        if (prefs.pdfFitMode === "width") {
          setComputedScale(Math.min(3, Math.max(0.5, (availW * factor) / base.width)));
        } else {
          const sW = (availW * factor) / base.width;
          const sH = availH / base.height;
          setComputedScale(Math.min(3, Math.max(0.5, Math.min(sW, sH))));
        }
      }
      calc();
      return () => {
        active = false;
      };
    }, [pdf, currentPage, prefs.pdfFitMode, prefs.pdfZoom, prefs.pdfRotation, prefs.layout]);

    // Reportar progreso
    useEffect(() => {
      if (!pdf) return;
      const pct = Math.round((currentPage / Math.max(1, numPages)) * 100);
      onProgressChange({
        currentPage,
        totalPages: numPages,
        progressPercent: pct,
        lastLocation: String(currentPage),
      });
    }, [pdf, currentPage, numPages, onProgressChange]);

    const handleThumb = useCallback(
      (pageNum: number, dataUrl: string) => {
        if (thumbsRef.current[pageNum]) return;
        thumbsRef.current[pageNum] = dataUrl;
        onThumbnailsUpdate({ ...thumbsRef.current });
      },
      [onThumbnailsUpdate]
    );

    const step = prefs.layout === "spread" ? 2 : 1;

    useImperativeHandle(ref, () => ({
      goToTarget(target, pageNumber) {
        const p = pageNumber || Number(target);
        if (!Number.isNaN(p) && p >= 1 && p <= numPages) {
          setCurrentPage(p);
        }
      },
      goToPercent(percent) {
        const p = Math.max(1, Math.min(numPages, Math.round((percent / 100) * numPages)));
        setCurrentPage(p);
      },
      prevPage() {
        if (currentPage <= 1) return;
        if (prefs.layout !== "scroll" && (prefs.pageTransition || "flip") === "flip") {
          try {
            const c = wrapperRef.current?.querySelector("canvas");
            if (c && c.width > 0 && c.height > 0) {
              if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
              setFlipSnapshot({
                key: Date.now(),
                imageUrl: c.toDataURL("image/jpeg", 0.88),
                dir: "prev",
                width: c.clientWidth || c.width,
                height: c.clientHeight || c.height,
              });
              flipTimerRef.current = setTimeout(() => setFlipSnapshot(null), 660);
            }
          } catch {
            // Ignore canvas capture errors
          }
        }
        setCurrentPage((p) => Math.max(1, p - step));
      },
      nextPage() {
        if (currentPage >= numPages) return;
        if (prefs.layout !== "scroll" && (prefs.pageTransition || "flip") === "flip") {
          try {
            const c = wrapperRef.current?.querySelector("canvas");
            if (c && c.width > 0 && c.height > 0) {
              if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
              setFlipSnapshot({
                key: Date.now(),
                imageUrl: c.toDataURL("image/jpeg", 0.88),
                dir: "next",
                width: c.clientWidth || c.width,
                height: c.clientHeight || c.height,
              });
              flipTimerRef.current = setTimeout(() => setFlipSnapshot(null), 660);
            }
          } catch {
            // Ignore canvas capture errors
          }
        }
        setCurrentPage((p) => Math.min(numPages, p + step));
      },
      async search(query) {
        if (!pdf || !query.trim()) return [];
        const q = query.trim().toLowerCase();
        const hits: SearchHit[] = [];
        for (let p = 1; p <= numPages; p++) {
          const page = await pdf.getPage(p);
          const content = await page.getTextContent();
          const fullText = content.items
            .map((it) => ("str" in it ? it.str : ""))
            .join(" ");
          const idx = fullText.toLowerCase().indexOf(q);
          if (idx !== -1) {
            const start = Math.max(0, idx - 40);
            const end = Math.min(fullText.length, idx + q.length + 60);
            hits.push({
              id: `pdf_hit_${p}_${idx}`,
              excerpt: fullText.slice(start, end),
              target: String(p),
              pageNumber: p,
            });
          }
          if (hits.length >= 40) break;
        }
        return hits;
      },
      getVisibleText() {
        return wrapperRef.current?.innerText || "";
      },
    }));

    useEffect(() => {
      if (currentPage !== prevPageRef.current) {
        setPageDirection(currentPage > prevPageRef.current ? "next" : "prev");
        prevPageRef.current = currentPage;
      }
    }, [currentPage]);

    const theme = THEME_STYLES[prefs.theme];

    if (error) {
      return (
        <div className="flex-1 flex items-center justify-center p-8 text-center text-sm text-[#FF3B30]">
          {error}
        </div>
      );
    }

    if (!pdf) {
      return (
        <div className="flex-1 flex items-center justify-center p-8 text-sm text-[#8E8E93]">
          Cargando documento PDF...
        </div>
      );
    }

    // Virtualización ±2 páginas en modo scroll
    const visiblePages: number[] = [];
    if (prefs.layout === "scroll") {
      const start = Math.max(1, currentPage - 2);
      const end = Math.min(numPages, currentPage + 2);
      for (let p = start; p <= end; p++) visiblePages.push(p);
    } else if (prefs.layout === "spread") {
      visiblePages.push(currentPage);
      if (currentPage + 1 <= numPages) visiblePages.push(currentPage + 1);
    } else {
      visiblePages.push(currentPage);
    }

    return (
      <div className="flex-1 flex flex-col overflow-hidden" style={{ backgroundColor: theme.surface }}>
        {/* Barra secundaria PDF */}
        <div className="flex items-center justify-center gap-2 py-2 px-4 border-b border-black/5 bg-white/60 backdrop-blur-md text-xs">
          <button
            type="button"
            onClick={() =>
              onPrefsChange({
                pdfFitMode: "custom",
                pdfZoom: Math.max(0.5, Number((computedScale - 0.15).toFixed(2))),
              })
            }
            className="p-1.5 rounded-xl hover:bg-black/5 text-[#3A3A3C]"
            title="Alejar"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="font-semibold text-[#1C1C1E] w-12 text-center">
            {Math.round(computedScale * 100)}%
          </span>
          <button
            type="button"
            onClick={() =>
              onPrefsChange({
                pdfFitMode: "custom",
                pdfZoom: Math.min(3.0, Number((computedScale + 0.15).toFixed(2))),
              })
            }
            className="p-1.5 rounded-xl hover:bg-black/5 text-[#3A3A3C]"
            title="Acercar"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <div className="w-px h-4 bg-black/10 mx-1" />
          <button
            type="button"
            onClick={() => onPrefsChange({ pdfFitMode: "width" })}
            className={`px-2.5 py-1 rounded-xl font-medium inline-flex items-center gap-1 ${
              prefs.pdfFitMode === "width"
                ? "bg-[#007AFF] text-white"
                : "text-[#3A3A3C] hover:bg-black/5"
            }`}
          >
            <MoveHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Ancho</span>
          </button>
          <button
            type="button"
            onClick={() => onPrefsChange({ pdfFitMode: "page" })}
            className={`px-2.5 py-1 rounded-xl font-medium inline-flex items-center gap-1 ${
              prefs.pdfFitMode === "page"
                ? "bg-[#007AFF] text-white"
                : "text-[#3A3A3C] hover:bg-black/5"
            }`}
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Página</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onPrefsChange({ pdfRotation: (prefs.pdfRotation + 90) % 360 })
            }
            className="p-1.5 rounded-xl hover:bg-black/5 text-[#3A3A3C]"
            title="Rotar 90°"
          >
            <RotateCw className="w-4 h-4" />
          </button>
        </div>

        {/* Canvas area */}
        <div
          ref={wrapperRef}
          onClick={(e) => {
            if (window.getSelection()?.isCollapsed) {
              if ((e.target as HTMLElement).tagName !== "SPAN") {
                onTextSelect(null);
              }
            }
          }}
          className="flex-1 overflow-auto p-4 sm:p-6"
        >
          <style>{`
            .pdf-text-layer span, .pdf-text-layer br {
              color: transparent;
              position: absolute;
              white-space: pre;
              cursor: text;
              transform-origin: 0% 0%;
            }
            .pdf-text-layer ::selection {
              background: rgba(0, 122, 255, 0.28);
            }
          `}</style>
          <div
            key={prefs.layout === "scroll" ? "scroll" : `page_${currentPage}_${prefs.layout}`}
            className={`relative flex ${
              prefs.layout === "spread"
                ? "flex-row flex-wrap items-start justify-center gap-0"
                : "flex-col items-center gap-4"
            } ${
              prefs.layout !== "scroll" && (prefs.pageTransition || "flip") === "slide"
                ? pageDirection === "next"
                  ? "animate-book-slide-next"
                  : "animate-book-slide-prev"
                : ""
            }`}
          >
            {visiblePages.map((pageNum, idx) => (
              <div key={pageNum} className="relative flex items-start">
                {prefs.layout === "spread" && idx === 1 && (
                  <div className="hidden md:block w-5 self-stretch my-2 book-spine-shadow pointer-events-none" />
                )}
                <PdfPageCanvas
                  pdf={pdf}
                  pageNumber={pageNum}
                  scale={computedScale}
                  rotation={prefs.pdfRotation}
                  highlights={highlights}
                  onSelect={onTextSelect}
                  onHighlightClick={onHighlightClick}
                  onThumbnail={handleThumb}
                />
              </div>
            ))}

            {/* Hoja 3D real con el contenido capturado de la página anterior */}
            {flipSnapshot && (
              <div
                key={flipSnapshot.key}
                data-testid="real-pdf-page-flip"
                style={{
                  width: flipSnapshot.width,
                  height: flipSnapshot.height,
                }}
                className="real-page-flip-stage pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-30 overflow-visible"
              >
                <div
                  className={`absolute inset-0 rounded-lg pointer-events-none ${
                    flipSnapshot.dir === "next"
                      ? "animate-real-page-shadow-next bg-gradient-to-r from-black/35 via-black/15 to-transparent"
                      : "animate-real-page-shadow-prev bg-gradient-to-l from-black/35 via-black/15 to-transparent"
                  }`}
                />
                <div
                  className={`relative w-full h-full ${
                    flipSnapshot.dir === "next"
                      ? "real-page-leaf-next"
                      : "real-page-leaf-prev"
                  }`}
                >
                  {/* Cara frontal: página exacta que se estaba leyendo */}
                  <div className="real-page-face-front absolute inset-0 rounded-lg overflow-hidden shadow-2xl bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={flipSnapshot.imageUrl}
                      alt=""
                      className="w-full h-full object-contain block"
                    />
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          flipSnapshot.dir === "next"
                            ? "linear-gradient(90deg, rgba(0,0,0,0.08) 0%, transparent 18%, rgba(255,255,255,0.22) 78%, rgba(0,0,0,0.14) 100%)"
                            : "linear-gradient(270deg, rgba(0,0,0,0.08) 0%, transparent 18%, rgba(255,255,255,0.22) 78%, rgba(0,0,0,0.14) 100%)",
                      }}
                    />
                  </div>

                  {/* Cara posterior: papel cálido con traslucidez invertida */}
                  <div className="real-page-face-back absolute inset-0 rounded-lg overflow-hidden shadow-2xl bg-[#FAF6EE]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={flipSnapshot.imageUrl}
                      alt=""
                      className="w-full h-full object-contain block scale-x-[-1] opacity-[0.14]"
                    />
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          flipSnapshot.dir === "next"
                            ? "linear-gradient(270deg, rgba(0,0,0,0.12) 0%, transparent 25%, rgba(0,0,0,0.06) 100%)"
                            : "linear-gradient(90deg, rgba(0,0,0,0.12) 0%, transparent 25%, rgba(0,0,0,0.06) 100%)",
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
);
