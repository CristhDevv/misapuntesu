"use client";

import { AlignLeft, AlignJustify, Minus, Plus, X } from "lucide-react";
import {
  ReaderPrefs,
  ReaderTheme,
  ReaderFontFamily,
  ReaderLineHeight,
  ReaderMargins,
  ReaderLayout,
  ReaderPageTransition,
  THEME_STYLES,
} from "./types";

interface ReaderAppearancePopoverProps {
  isOpen: boolean;
  onClose: () => void;
  prefs: ReaderPrefs;
  onChange: (patch: Partial<ReaderPrefs>) => void;
  format: string;
}

export function ReaderAppearancePopover({
  isOpen,
  onClose,
  prefs,
  onChange,
  format,
}: ReaderAppearancePopoverProps) {
  if (!isOpen) return null;

  const isPdf = format === "PDF";
  const isCbz = format === "CBZ";

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-end p-4 pt-16">
      <div className="fixed inset-0" onClick={onClose} />
      <div className="relative z-10 w-80 bg-white/95 backdrop-blur-xl rounded-3xl shadow-2xl border border-black/10 p-5 space-y-5 text-[#1C1C1E] animate-in fade-in slide-in-from-top-2 duration-150">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Apariencia de lectura</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#8E8E93] hover:bg-black/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Temas */}
        <div className="space-y-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
            Tema de papel
          </span>
          <div className="grid grid-cols-4 gap-2">
            {(Object.keys(THEME_STYLES) as ReaderTheme[]).map((t) => {
              const info = THEME_STYLES[t];
              const active = prefs.theme === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => onChange({ theme: t })}
                  className={`flex flex-col items-center gap-1 p-2 rounded-2xl border transition-all ${
                    active
                      ? "border-[#007AFF] ring-2 ring-[#007AFF]/20"
                      : "border-black/10 hover:border-black/25"
                  }`}
                >
                  <span
                    className="w-7 h-7 rounded-full border border-black/10 shadow-2xs"
                    style={{ backgroundColor: info.bg }}
                  />
                  <span className="text-[10px] font-medium truncate w-full text-center">
                    {info.label.split(" ")[0]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Disposición */}
        {!isCbz && (
          <div className="space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
              Disposición
            </span>
            <div className="grid grid-cols-3 gap-1.5 bg-[#F2F2F7] p-1 rounded-2xl">
              {(
                [
                  { id: "single", label: "1 página" },
                  { id: "spread", label: "2 páginas" },
                  { id: "scroll", label: "Continuo" },
                ] as Array<{ id: ReaderLayout; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ layout: opt.id })}
                  className={`min-h-[36px] rounded-xl text-xs font-semibold transition-all ${
                    prefs.layout === opt.id
                      ? "bg-white text-[#1C1C1E] shadow-2xs"
                      : "text-[#8E8E93]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {prefs.layout !== "scroll" && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                    Paso de página
                  </span>
                  <button
                    type="button"
                    onClick={() => onChange({ pageSound: !prefs.pageSound })}
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border transition-colors ${
                      prefs.pageSound
                        ? "bg-[#007AFF]/10 text-[#007AFF] border-[#007AFF]/30"
                        : "bg-[#F2F2F7] text-[#8E8E93] border-transparent"
                    }`}
                  >
                    {prefs.pageSound ? "🔊 Sonido hoja" : "🔇 Silencio"}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5 bg-[#F2F2F7] p-1 rounded-2xl">
                  {(
                    [
                      { id: "flip", label: "Libro 3D" },
                      { id: "slide", label: "Deslizar" },
                      { id: "none", label: "Directo" },
                    ] as Array<{ id: ReaderPageTransition; label: string }>
                  ).map((tr) => (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => onChange({ pageTransition: tr.id })}
                      className={`min-h-[34px] rounded-xl text-xs font-semibold transition-all ${
                        (prefs.pageTransition || "flip") === tr.id
                          ? "bg-white text-[#1C1C1E] shadow-2xs"
                          : "text-[#8E8E93]"
                      }`}
                    >
                      {tr.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Controles de texto (no PDF/CBZ) */}
        {!isPdf && !isCbz && (
          <>
            <div className="space-y-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                Tipografía
              </span>
              <div className="grid grid-cols-3 gap-1.5 bg-[#F2F2F7] p-1 rounded-2xl">
                {(
                  [
                    { id: "sans", label: "Sans", cls: "font-sans" },
                    { id: "serif", label: "Serif", cls: "font-serif" },
                    { id: "mono", label: "Mono", cls: "font-mono" },
                  ] as Array<{ id: ReaderFontFamily; label: string; cls: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onChange({ fontFamily: f.id })}
                    className={`min-h-[36px] rounded-xl text-xs font-semibold ${f.cls} ${
                      prefs.fontFamily === f.id
                        ? "bg-white text-[#1C1C1E] shadow-2xs"
                        : "text-[#8E8E93]"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                  Tamaño de letra
                </span>
                <span className="text-xs font-semibold">{prefs.fontSize} px</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onChange({ fontSize: Math.max(13, prefs.fontSize - 1) })
                  }
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-[#F2F2F7] flex items-center justify-center hover:bg-black/10"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  type="range"
                  min={13}
                  max={26}
                  value={prefs.fontSize}
                  onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
                  className="flex-1 accent-[#007AFF]"
                />
                <button
                  type="button"
                  onClick={() =>
                    onChange({ fontSize: Math.min(26, prefs.fontSize + 1) })
                  }
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-[#F2F2F7] flex items-center justify-center hover:bg-black/10"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                  Interlineado
                </span>
                <div className="flex bg-[#F2F2F7] p-1 rounded-xl gap-1">
                  {(["compact", "normal", "relaxed"] as ReaderLineHeight[]).map(
                    (lh) => (
                      <button
                        key={lh}
                        type="button"
                        onClick={() => onChange({ lineHeight: lh })}
                        className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold ${
                          prefs.lineHeight === lh
                            ? "bg-white text-[#1C1C1E] shadow-2xs"
                            : "text-[#8E8E93]"
                        }`}
                      >
                        {lh === "compact" ? "1.4" : lh === "normal" ? "1.6" : "1.9"}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                  Alineación
                </span>
                <div className="flex bg-[#F2F2F7] p-1 rounded-xl gap-1">
                  <button
                    type="button"
                    onClick={() => onChange({ textAlign: "left" })}
                    className={`flex-1 py-1.5 rounded-lg flex items-center justify-center ${
                      prefs.textAlign === "left"
                        ? "bg-white text-[#1C1C1E] shadow-2xs"
                        : "text-[#8E8E93]"
                    }`}
                  >
                    <AlignLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ textAlign: "justify" })}
                    className={`flex-1 py-1.5 rounded-lg flex items-center justify-center ${
                      prefs.textAlign === "justify"
                        ? "bg-white text-[#1C1C1E] shadow-2xs"
                        : "text-[#8E8E93]"
                    }`}
                  >
                    <AlignJustify className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                Márgenes
              </span>
              <div className="grid grid-cols-3 gap-1.5 bg-[#F2F2F7] p-1 rounded-2xl">
                {(
                  [
                    { id: "narrow", label: "Estrecho" },
                    { id: "normal", label: "Normal" },
                    { id: "wide", label: "Amplio" },
                  ] as Array<{ id: ReaderMargins; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onChange({ margins: m.id })}
                    className={`py-1.5 rounded-xl text-xs font-semibold ${
                      prefs.margins === m.id
                        ? "bg-white text-[#1C1C1E] shadow-2xs"
                        : "text-[#8E8E93]"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Línea de enfoque (para todos los formatos) */}
        <div className="flex items-center justify-between pt-1 border-t border-black/5">
          <div>
            <span className="text-xs font-semibold block">Línea de enfoque</span>
            <span className="text-[10px] text-[#8E8E93]">Regla visual para leer sin perder el renglón</span>
          </div>
          <button
            type="button"
            data-testid="toggle-focus-line"
            onClick={() => onChange({ focusLine: !prefs.focusLine })}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
              prefs.focusLine
                ? "bg-[#007AFF] text-white"
                : "bg-[#F2F2F7] text-[#3A3A3C]"
            }`}
          >
            {prefs.focusLine ? "Activada" : "Desactivada"}
          </button>
        </div>

        {/* Modo Manga para CBZ */}
        {isCbz && (
          <div className="flex items-center justify-between pt-2">
            <span className="text-xs font-semibold">Modo Manga (Derecha a Izquierda)</span>
            <button
              type="button"
              onClick={() => onChange({ mangaMode: !prefs.mangaMode })}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                prefs.mangaMode
                  ? "bg-[#007AFF] text-white"
                  : "bg-[#F2F2F7] text-[#3A3A3C]"
              }`}
            >
              {prefs.mangaMode ? "Activado" : "Desactivado"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
