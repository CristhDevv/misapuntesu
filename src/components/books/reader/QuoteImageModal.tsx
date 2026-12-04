"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Share2, X } from "lucide-react";

type QuoteCardTheme = "ivory" | "apple" | "oled" | "indigo";

const CARD_THEMES: Record<
  QuoteCardTheme,
  {
    label: string;
    bgStart: string;
    bgEnd: string;
    cardBg: string;
    text: string;
    muted: string;
    accent: string;
    border: string;
  }
> = {
  ivory: {
    label: "Marfil",
    bgStart: "#F7F1E3",
    bgEnd: "#EFE4CC",
    cardBg: "rgba(255,255,255,0.72)",
    text: "#2C241B",
    muted: "#7B6B58",
    accent: "#B7791F",
    border: "rgba(44,36,27,0.10)",
  },
  apple: {
    label: "Blanco",
    bgStart: "#F2F2F7",
    bgEnd: "#E5E5EA",
    cardBg: "#FFFFFF",
    text: "#1C1C1E",
    muted: "#636366",
    accent: "#007AFF",
    border: "rgba(0,0,0,0.08)",
  },
  oled: {
    label: "Noche",
    bgStart: "#0B0B0E",
    bgEnd: "#1C1C22",
    cardBg: "rgba(255,255,255,0.06)",
    text: "#F5F5F7",
    muted: "#A1A1AA",
    accent: "#0A84FF",
    border: "rgba(255,255,255,0.12)",
  },
  indigo: {
    label: "Estudio",
    bgStart: "#1E3A8A",
    bgEnd: "#4338CA",
    cardBg: "rgba(255,255,255,0.12)",
    text: "#FFFFFF",
    muted: "#DBEAFE",
    accent: "#93C5FD",
    border: "rgba(255,255,255,0.22)",
  },
};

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
  const [theme, setTheme] = useState<QuoteCardTheme>("ivory");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 1080;
    const H = 1350;
    canvas.width = W;
    canvas.height = H;

    const palette = CARD_THEMES[theme];
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, palette.bgStart);
    grad.addColorStop(1, palette.bgEnd);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Tarjeta interior
    const pad = 72;
    const cardW = W - pad * 2;
    const cardH = H - pad * 2;
    ctx.fillStyle = palette.cardBg;
    drawRoundedRect(ctx, pad, pad, cardW, cardH, 48);
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Comilla decorativa
    ctx.fillStyle = palette.accent;
    ctx.font = '700 130px Georgia, "Times New Roman", serif';
    ctx.fillText("“", pad + 64, pad + 168);

    // Texto de la cita con ajuste dinámico de tamaño
    const trimmedQuote =
      quote.trim().length > 420 ? `${quote.trim().slice(0, 417)}...` : quote.trim();
    const maxTextWidth = cardW - 140;
    let fontSize = trimmedQuote.length < 130 ? 50 : trimmedQuote.length < 240 ? 42 : 34;
    let lines: string[] = [];
    while (fontSize >= 26) {
      ctx.font = `500 ${fontSize}px Georgia, "Times New Roman", serif`;
      lines = wrapCanvasLines(ctx, trimmedQuote, maxTextWidth);
      if (lines.length * (fontSize * 1.45) <= 680) break;
      fontSize -= 2;
    }

    ctx.fillStyle = palette.text;
    const lineHeight = fontSize * 1.45;
    let textY = pad + 245;
    for (const line of lines) {
      ctx.fillText(line, pad + 70, textY);
      textY += lineHeight;
    }

    // Separador y metadatos del libro
    const footerY = H - pad - 180;
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(pad + 70, footerY - 36);
    ctx.lineTo(pad + 150, footerY - 36);
    ctx.stroke();

    ctx.fillStyle = palette.text;
    ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const titleLines = wrapCanvasLines(ctx, bookTitle, maxTextWidth).slice(0, 2);
    titleLines.forEach((tl, idx) => {
      ctx.fillText(tl, pad + 70, footerY + idx * 40);
    });

    const metaParts = [bookAuthor, pageNumber ? `Pág. ${pageNumber}` : null].filter(Boolean);
    if (metaParts.length > 0) {
      ctx.fillStyle = palette.muted;
      ctx.font = '500 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(metaParts.join(" · "), pad + 70, footerY + titleLines.length * 40 + 14);
    }

    // Marca sutil MisApuntesU
    ctx.fillStyle = palette.muted;
    ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText("MisApuntesU", pad + 70, H - pad - 48);
  }, [isOpen, theme, quote, bookTitle, bookAuthor, pageNumber]);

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
    window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, "_blank", "noopener,noreferrer");
  };

  return (
    <div
      data-testid="quote-image-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-black/45 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-md bg-white rounded-3xl p-5 shadow-2xl border border-black/5 text-[#1C1C1E] space-y-4 max-h-[92vh] overflow-y-auto animate-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold">Tarjeta de cita</h3>
            <p className="text-[11px] text-[#8E8E93]">
              Lista para compartir en WhatsApp o guardar
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-[#8E8E93] hover:bg-black/5"
            aria-label="Cerrar tarjeta de cita"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selector de estilo */}
        <div className="grid grid-cols-4 gap-1.5 bg-[#F2F2F7] p-1 rounded-2xl">
          {(Object.keys(CARD_THEMES) as QuoteCardTheme[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTheme(t)}
              className={`py-1.5 rounded-xl text-xs font-semibold transition-all ${
                theme === t
                  ? "bg-white text-[#1C1C1E] shadow-2xs"
                  : "text-[#8E8E93]"
              }`}
            >
              {CARD_THEMES[t].label}
            </button>
          ))}
        </div>

        {/* Vista previa Canvas */}
        <div className="rounded-2xl overflow-hidden border border-black/10 bg-[#F2F2F7] flex justify-center">
          <canvas
            ref={canvasRef}
            className="w-full max-w-[300px] h-auto aspect-[4/5] block"
          />
        </div>

        {/* Acciones */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleShareWhatsApp}
            className="min-h-[42px] px-3 rounded-2xl bg-[#25D366] hover:bg-[#20BD5A] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>WhatsApp</span>
          </button>
          <button
            type="button"
            onClick={handleCopyImage}
            className="min-h-[42px] px-3 rounded-2xl bg-[#F2F2F7] hover:bg-black/10 text-[#1C1C1E] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#34C759]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? "¡Copiada!" : "Copiar"}</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="min-h-[42px] px-3 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
}
