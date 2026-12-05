"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, ImagePlus, Share2, Sparkles, X } from "lucide-react";
import {
  DEFAULT_QUOTE_THEME_ID,
  QUOTE_ASPECT_RATIOS,
  QUOTE_THEME_CATEGORIES,
  computeCoverDrawRect,
  getCanvasDimensions,
  getQuoteTheme,
  getQuoteThemesByCategory,
  type QuoteAspectRatio,
  type QuoteCardLayout,
  type QuoteThemeCategory,
} from "@/lib/books/quote-themes";

const loadedImageCache = new Map<string, HTMLImageElement | null>();

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  if (loadedImageCache.has(src)) {
    return Promise.resolve(loadedImageCache.get(src) ?? null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      loadedImageCache.set(src, img);
      resolve(img);
    };
    img.onerror = () => {
      resolve(null);
    };
    img.src = src;
  });
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

interface QuoteImageModalProps {
  isOpen: boolean;
  onClose: () => void;
  quote: string;
  bookTitle: string;
  bookAuthor?: string | null;
  pageNumber?: number | null;
}

export function QuoteImageModal({
  isOpen,
  onClose,
  quote,
  bookTitle,
  bookAuthor,
  pageNumber,
}: QuoteImageModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [category, setCategory] = useState<QuoteThemeCategory>("all");
  const [themeId, setThemeId] = useState<string>(DEFAULT_QUOTE_THEME_ID);
  const [customImageUrl, setCustomImageUrl] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState<QuoteAspectRatio>("4:5");
  const [layout, setLayout] = useState<QuoteCardLayout>("framed");
  const [imageLoading, setImageLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const activeTheme = getQuoteTheme(themeId);
  const visibleThemes = getQuoteThemesByCategory(category);

  useEffect(() => {
    if (!isOpen || !canvasRef.current) return;
    let cancelled = false;

    const renderCanvas = async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const { width: W, height: H } = getCanvasDimensions(aspectRatio);
      canvas.width = W;
      canvas.height = H;

      const palette = activeTheme;
      const bgSource = customImageUrl || palette.imagePath || null;

      // 1. Fondo base degradado (visible al instante o como respaldo)
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, palette.bgStart);
      grad.addColorStop(1, palette.bgEnd);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      if (bgSource) {
        setImageLoading(true);
        const img = await loadImageSafe(bgSource);
        if (cancelled) return;
        setImageLoading(false);

        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
          const { sx, sy, sw, sh } = computeCoverDrawRect(
            img.naturalWidth,
            img.naturalHeight,
            W,
            H
          );
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
        }
      } else {
        setImageLoading(false);
      }

      const trimmedQuote =
        quote.trim().length > 440 ? `${quote.trim().slice(0, 437)}...` : quote.trim();
      const metaParts = [bookAuthor, pageNumber ? `Pág. ${pageNumber}` : null].filter(Boolean);

      if (layout === "framed") {
        // 2A. Modo Marco editorial dejando ver los bordes de la pintura
        const padX = aspectRatio === "1:1" ? 72 : 78;
        const padY = aspectRatio === "9:16" ? 136 : 78;
        const cardW = W - padX * 2;
        const cardH = H - padY * 2;

        ctx.save();
        ctx.shadowColor = "rgba(0, 0, 0, 0.24)";
        ctx.shadowBlur = 42;
        ctx.shadowOffsetY = 16;
        ctx.fillStyle = customImageUrl ? "rgba(15, 23, 42, 0.68)" : palette.cardBg;
        drawRoundedRect(ctx, padX, padY, cardW, cardH, 46);
        ctx.fill();
        ctx.restore();

        ctx.strokeStyle = customImageUrl ? "rgba(255,255,255,0.28)" : palette.border;
        ctx.lineWidth = 3;
        drawRoundedRect(ctx, padX, padY, cardW, cardH, 46);
        ctx.stroke();

        // Doble filete sutil de edición literaria en fondos ilustrados
        if (palette.category !== "minimal" || customImageUrl) {
          ctx.strokeStyle = customImageUrl
            ? "rgba(255,255,255,0.12)"
            : palette.isDark
            ? "rgba(255,255,255,0.10)"
            : "rgba(0,0,0,0.06)";
          ctx.lineWidth = 1.5;
          drawRoundedRect(ctx, padX + 16, padY + 16, cardW - 32, cardH - 32, 34);
          ctx.stroke();
        }

        const textColor = customImageUrl ? "#FFFFFF" : palette.text;
        const mutedColor = customImageUrl ? "#E2E8F0" : palette.muted;
        const accentColor = customImageUrl ? "#FBBF24" : palette.accent;

        // Comilla ornamental
        ctx.fillStyle = accentColor;
        ctx.font = '700 132px Georgia, "Times New Roman", serif';
        ctx.fillText("“", padX + 64, padY + 164);

        const maxTextWidth = cardW - 140;
        const maxQuoteHeight = cardH - 440;
        let fontSize =
          trimmedQuote.length < 110
            ? aspectRatio === "9:16"
              ? 56
              : 50
            : trimmedQuote.length < 230
            ? 42
            : 34;
        let lines: string[] = [];
        while (fontSize >= 24) {
          ctx.font = `500 ${fontSize}px Georgia, "Times New Roman", serif`;
          lines = wrapCanvasLines(ctx, trimmedQuote, maxTextWidth);
          if (lines.length * (fontSize * 1.48) <= maxQuoteHeight) break;
          fontSize -= 2;
        }

        const lineHeight = fontSize * 1.48;
        const blockHeight = lines.length * lineHeight;
        const availableTop = padY + 215;
        const availableBottom = padY + cardH - 220;
        let textY =
          availableTop + Math.max(0, (availableBottom - availableTop - blockHeight) / 2) + fontSize * 0.35;

        ctx.fillStyle = textColor;
        for (const line of lines) {
          ctx.fillText(line, padX + 70, textY);
          textY += lineHeight;
        }

        // Pie literario
        const footerY = padY + cardH - 178;
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(padX + 70, footerY - 36);
        ctx.lineTo(padX + 152, footerY - 36);
        ctx.stroke();

        ctx.fillStyle = textColor;
        ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        const titleLines = wrapCanvasLines(ctx, bookTitle, maxTextWidth).slice(0, 2);
        titleLines.forEach((tl, idx) => {
          ctx.fillText(tl, padX + 70, footerY + idx * 40);
        });

        if (metaParts.length > 0) {
          ctx.fillStyle = mutedColor;
          ctx.font = '500 25px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          ctx.fillText(metaParts.join(" · "), padX + 70, footerY + titleLines.length * 40 + 14);
        }

        ctx.fillStyle = mutedColor;
        ctx.font = '600 21px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.fillText("MisApuntesU", padX + 70, padY + cardH - 46);
      } else {
        // 2B. Modo Lienzo (pintura completa con velo armónico y tipografía centrada)
        const scrim = ctx.createLinearGradient(0, 0, 0, H);
        if (customImageUrl) {
          scrim.addColorStop(0, "rgba(10, 15, 30, 0.32)");
          scrim.addColorStop(0.5, "rgba(10, 15, 30, 0.58)");
          scrim.addColorStop(1, "rgba(10, 15, 30, 0.76)");
        } else {
          scrim.addColorStop(0, palette.fullBleedScrimTop);
          scrim.addColorStop(0.5, palette.fullBleedScrimMid);
          scrim.addColorStop(1, palette.fullBleedScrimBottom);
        }
        ctx.fillStyle = scrim;
        ctx.fillRect(0, 0, W, H);

        // Marco fino de museo
        const frameMargin = 44;
        ctx.strokeStyle = customImageUrl
          ? "rgba(255,255,255,0.28)"
          : palette.isDark
          ? "rgba(255,255,255,0.22)"
          : "rgba(0,0,0,0.12)";
        ctx.lineWidth = 2;
        drawRoundedRect(ctx, frameMargin, frameMargin, W - frameMargin * 2, H - frameMargin * 2, 32);
        ctx.stroke();

        const textColor = customImageUrl ? "#FFFFFF" : palette.fullBleedText;
        const mutedColor = customImageUrl ? "#E2E8F0" : palette.fullBleedMuted;
        const accentColor = customImageUrl ? "#FBBF24" : palette.accent;
        const useLightShadow = Boolean(customImageUrl || palette.isDark);

        ctx.save();
        ctx.textAlign = "center";
        if (useLightShadow) {
          ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
          ctx.shadowBlur = 18;
        }

        const maxTextWidth = W - 210;
        const maxQuoteHeight = H - (aspectRatio === "9:16" ? 640 : 480);
        let fontSize =
          trimmedQuote.length < 110
            ? aspectRatio === "9:16"
              ? 60
              : 54
            : trimmedQuote.length < 230
            ? 44
            : 36;
        let lines: string[] = [];
        while (fontSize >= 24) {
          ctx.font = `600 ${fontSize}px Georgia, "Times New Roman", serif`;
          lines = wrapCanvasLines(ctx, trimmedQuote, maxTextWidth);
          if (lines.length * (fontSize * 1.48) <= maxQuoteHeight) break;
          fontSize -= 2;
        }

        const lineHeight = fontSize * 1.48;
        const blockHeight = lines.length * lineHeight;
        const centerY = H * 0.46;
        const startY = centerY - blockHeight / 2 + fontSize * 0.35;

        ctx.fillStyle = accentColor;
        ctx.font = '700 120px Georgia, "Times New Roman", serif';
        ctx.fillText("“", W / 2, startY - fontSize * 0.95);

        ctx.fillStyle = textColor;
        ctx.font = `600 ${fontSize}px Georgia, "Times New Roman", serif`;
        lines.forEach((line, idx) => {
          ctx.fillText(line, W / 2, startY + idx * lineHeight);
        });

        const footerTop = Math.max(startY + blockHeight + 56, H - (aspectRatio === "9:16" ? 310 : 230));
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(W / 2 - 48, footerTop);
        ctx.lineTo(W / 2 + 48, footerTop);
        ctx.stroke();

        ctx.fillStyle = textColor;
        ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        const titleLines = wrapCanvasLines(ctx, bookTitle, maxTextWidth).slice(0, 2);
        titleLines.forEach((tl, idx) => {
          ctx.fillText(tl, W / 2, footerTop + 54 + idx * 40);
        });

        if (metaParts.length > 0) {
          ctx.fillStyle = mutedColor;
          ctx.font = '500 25px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          ctx.fillText(metaParts.join(" · "), W / 2, footerTop + 54 + titleLines.length * 40 + 12);
        }

        ctx.fillStyle = mutedColor;
        ctx.font = '600 20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.fillText("MisApuntesU", W / 2, H - 72);
        ctx.restore();
      }
    };

    renderCanvas();
    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    themeId,
    customImageUrl,
    aspectRatio,
    layout,
    quote,
    bookTitle,
    bookAuthor,
    pageNumber,
    activeTheme,
  ]);

  if (!isOpen) return null;

  const getCanvasBlob = (): Promise<Blob | null> =>
    new Promise((resolve) => {
      if (!canvasRef.current) return resolve(null);
      canvasRef.current.toBlob((blob) => resolve(blob), "image/png");
    });

  const handleDownload = async () => {
    const blob = await getCanvasBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cita-${bookTitle.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32)}.png`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyImage = async () => {
    const blob = await getCanvasBlob();
    if (!blob) return;
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
        return;
      }
    } catch {
      // Fallback to downloading if browser blocks binary clipboard
    }
    await handleDownload();
  };

  const handleShareWhatsApp = async () => {
    const blob = await getCanvasBlob();
    const shareText = `"${quote.trim()}"\n— ${bookTitle}${bookAuthor ? ` (${bookAuthor})` : ""}`;
    if (blob && typeof navigator !== "undefined" && navigator.share) {
      try {
        const file = new File([blob], "cita-misapuntesu.png", { type: "image/png" });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: bookTitle,
            text: shareText,
          });
          return;
        }
      } catch {
        // User cancelled or file share unsupported
      }
    }
    await handleDownload();
    window.open(
      `https://wa.me/?text=${encodeURIComponent(shareText)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const handleCustomFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCustomImageUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  return (
    <div
      data-testid="quote-image-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Tarjeta de cita para compartir"
    >
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 pb-[calc(env(safe-area-inset-bottom,12px)+16px)] sm:pb-5 shadow-2xl border border-black/5 text-[#1C1C1E] space-y-3.5 max-h-[92dvh] overflow-y-auto animate-in slide-in-from-bottom-6 sm:zoom-in-95 duration-200">
        <div className="sm:hidden w-10 h-1 rounded-full bg-black/15 mx-auto -mt-1 mb-1" aria-hidden="true" />
        {/* Cabecera */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-base font-semibold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#007AFF] shrink-0" />
              <span>Tarjeta de cita</span>
            </h3>
            <p className="text-[11px] text-[#8E8E93] truncate">
              Elige pintura, cuento o sube tu propio fondo para WhatsApp
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-[#8E8E93] hover:bg-black/5 shrink-0"
            aria-label="Cerrar tarjeta de cita"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Vista previa Canvas controlada */}
        <div className="relative rounded-2xl overflow-hidden border border-black/10 bg-[#F2F2F7] flex items-center justify-center p-2">
          <canvas
            ref={canvasRef}
            className="max-h-[270px] sm:max-h-[310px] w-auto max-w-full rounded-xl shadow-sm block"
          />
          {imageLoading && (
            <span className="absolute bottom-3 right-3 text-[10px] font-semibold px-2.5 py-1 rounded-full bg-black/60 text-white backdrop-blur-md">
              Pintando fondo...
            </span>
          )}
        </div>

        {/* Controles compactos de Formato (WhatsApp) y Composición */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 bg-[#F2F2F7] p-1 rounded-xl">
            {QUOTE_ASPECT_RATIOS.map((ratio) => (
              <button
                key={ratio.id}
                type="button"
                data-testid={`quote-ratio-${ratio.id}`}
                onClick={() => setAspectRatio(ratio.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                  aspectRatio === ratio.id
                    ? "bg-white text-[#1C1C1E] shadow-2xs"
                    : "text-[#636366] hover:text-[#1C1C1E]"
                }`}
              >
                {ratio.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-[#F2F2F7] p-1 rounded-xl">
            {(
              [
                { id: "framed", label: "Marco" },
                { id: "fullbleed", label: "Lienzo" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`quote-layout-${opt.id}`}
                onClick={() => setLayout(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                  layout === opt.id
                    ? "bg-white text-[#1C1C1E] shadow-2xs"
                    : "text-[#636366] hover:text-[#1C1C1E]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Categorías artísticas (flex-wrap sin scroll horizontal) */}
        <div className="flex flex-wrap items-center gap-1.5">
          {QUOTE_THEME_CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                data-testid={`quote-cat-${cat.id}`}
                onClick={() => setCategory(cat.id)}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-all border ${
                  active
                    ? "bg-[#007AFF] text-white border-[#007AFF] shadow-2xs"
                    : "bg-[#F2F2F7] text-[#636366] border-transparent hover:text-[#1C1C1E]"
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Galería visual de fondos artísticos + subida propia */}
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-[188px] overflow-y-auto pr-0.5 pt-0.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleCustomFileChange}
            className="hidden"
          />

          <button
            type="button"
            data-testid="quote-upload-custom"
            onClick={() => fileInputRef.current?.click()}
            className={`relative h-[74px] rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-1 px-1.5 text-center transition-all ${
              customImageUrl
                ? "border-[#007AFF] bg-[#007AFF]/5 text-[#007AFF]"
                : "border-black/15 bg-[#F2F2F7] text-[#636366] hover:border-[#007AFF]/50 hover:text-[#007AFF]"
            }`}
          >
            <ImagePlus className="w-4 h-4 shrink-0" />
            <span className="text-[10px] font-semibold leading-tight">
              {customImageUrl ? "Cambiar foto" : "Tu foto"}
            </span>
          </button>

          {visibleThemes.map((item) => {
            const active = !customImageUrl && themeId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`quote-theme-${item.id}`}
                onClick={() => {
                  setCustomImageUrl(null);
                  setThemeId(item.id);
                }}
                style={{
                  backgroundImage: `linear-gradient(135deg, ${item.bgStart}, ${item.bgEnd})`,
                }}
                className={`relative h-[74px] rounded-2xl overflow-hidden text-left transition-all ${
                  active
                    ? "ring-2 ring-[#007AFF] ring-offset-2"
                    : "border border-black/10 hover:scale-[1.02]"
                }`}
              >
                {item.imagePath && (
                  <img
                    src={item.imagePath}
                    alt={item.label}
                    loading="lazy"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                )}
                <div
                  className={`absolute inset-0 ${
                    item.isDark
                      ? "bg-gradient-to-t from-black/75 via-black/15 to-transparent"
                      : "bg-gradient-to-t from-black/65 via-black/10 to-transparent"
                  }`}
                />
                {active && (
                  <span className="absolute top-1.5 right-1.5 w-4.5 h-4.5 rounded-full bg-[#007AFF] text-white flex items-center justify-center shadow-xs">
                    <Check className="w-2.5 h-2.5" />
                  </span>
                )}
                <span className="relative z-10 flex h-full items-end p-2">
                  <span className="text-[10px] font-semibold text-white leading-tight drop-shadow-xs line-clamp-2">
                    {item.label}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Acciones finales */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          <button
            type="button"
            onClick={handleShareWhatsApp}
            className="min-h-[44px] px-3 rounded-2xl bg-[#25D366] hover:bg-[#20BD5A] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>WhatsApp</span>
          </button>
          <button
            type="button"
            onClick={handleCopyImage}
            className="min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] hover:bg-black/10 text-[#1C1C1E] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#34C759]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? "¡Copiada!" : "Copiar"}</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="min-h-[44px] px-3 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
}
