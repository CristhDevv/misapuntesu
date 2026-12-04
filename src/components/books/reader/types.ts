export type ReaderTheme = "light" | "sepia" | "gray" | "dark";
export type ReaderFontFamily = "sans" | "serif" | "mono";
export type ReaderLineHeight = "compact" | "normal" | "relaxed";
export type ReaderMargins = "narrow" | "normal" | "wide";
export type ReaderAlign = "left" | "justify";
export type ReaderLayout = "single" | "spread" | "scroll";
export type ReaderPageTransition = "flip" | "slide" | "none";

export interface ReaderPrefs {
  theme: ReaderTheme;
  fontFamily: ReaderFontFamily;
  fontSize: number; // 14..24
  lineHeight: ReaderLineHeight;
  margins: ReaderMargins;
  textAlign: ReaderAlign;
  layout: ReaderLayout;
  pageTransition: ReaderPageTransition;
  pageSound: boolean;
  focusLine?: boolean;
  pdfZoom: number; // 0.5 .. 3.0
  pdfFitMode: "custom" | "width" | "page";
  pdfRotation: number; // 0 | 90 | 180 | 270
  mangaMode: boolean; // RTL for CBZ
}

export const DEFAULT_READER_PREFS: ReaderPrefs = {
  theme: "light",
  fontFamily: "serif",
  fontSize: 17,
  lineHeight: "normal",
  margins: "normal",
  textAlign: "left",
  layout: "single",
  pageTransition: "flip",
  pageSound: false,
  focusLine: false,
  pdfZoom: 1.15,
  pdfFitMode: "width",
  pdfRotation: 0,
  mangaMode: false,
};

export const THEME_STYLES: Record<
  ReaderTheme,
  { label: string; bg: string; surface: string; text: string; muted: string; border: string }
> = {
  light: {
    label: "Blanco Apple",
    bg: "#FFFFFF",
    surface: "#F2F2F7",
    text: "#1C1C1E",
    muted: "#8E8E93",
    border: "rgba(0,0,0,0.08)",
  },
  sepia: {
    label: "Papel Sepia",
    bg: "#FBF0D9",
    surface: "#F3E4C6",
    text: "#3B2E1E",
    muted: "#7E6B52",
    border: "rgba(59,46,30,0.12)",
  },
  gray: {
    label: "Gris Suave",
    bg: "#ECECED",
    surface: "#E0E0E2",
    text: "#1C1C1E",
    muted: "#636366",
    border: "rgba(0,0,0,0.08)",
  },
  dark: {
    label: "Negro OLED",
    bg: "#0D0D0F",
    surface: "#1C1C1E",
    text: "#F2F2F7",
    muted: "#8E8E93",
    border: "rgba(255,255,255,0.12)",
  },
};

export const HIGHLIGHT_COLOR_HEX: Record<string, { bg: string; border: string; label: string }> = {
  yellow: { bg: "rgba(255, 214, 10, 0.38)", border: "#FFD60A", label: "Amarillo" },
  green: { bg: "rgba(52, 199, 89, 0.30)", border: "#34C759", label: "Verde" },
  blue: { bg: "rgba(0, 122, 255, 0.25)", border: "#007AFF", label: "Azul" },
  pink: { bg: "rgba(255, 45, 85, 0.25)", border: "#FF2D55", label: "Rosa" },
  purple: { bg: "rgba(175, 82, 222, 0.28)", border: "#AF52DE", label: "Morado" },
};

export interface TOCItem {
  id: string;
  label: string;
  target: string; // href, cfi, page number string, or heading id
  level?: number;
}

export interface SearchHit {
  id: string;
  excerpt: string;
  target: string;
  pageNumber?: number;
}

export interface HighlightItem {
  id: string;
  bookId: string;
  color: string;
  quote: string;
  note: string | null;
  location: string;
  chapterLabel: string | null;
  pageNumber: number | null;
  createdAt: string;
}

export interface BookmarkItem {
  id: string;
  bookId: string;
  label: string;
  location: string;
  pageNumber: number | null;
  createdAt: string;
}

export interface SelectionPayload {
  quote: string;
  location: string;
  pageNumber?: number | null;
  chapterLabel?: string | null;
  rect: { top: number; left: number };
}
