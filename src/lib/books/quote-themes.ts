export type QuoteThemeCategory = "all" | "paintings" | "storybook" | "nature" | "minimal";

export type QuoteAspectRatio = "4:5" | "9:16" | "1:1";

export type QuoteCardLayout = "framed" | "fullbleed";

export type QuoteThemeId =
  | "starry_night"
  | "monet_lilies"
  | "golden_sunset_oil"
  | "sakura_watercolor"
  | "botanical_oil"
  | "coastal_gouache"
  | "principito_asteroid"
  | "principito_desert"
  | "principito_twilight"
  | "storybook_clouds"
  | "enchanted_library"
  | "misty_mountains"
  | "aurora_sky"
  | "antique_parchment"
  | "ivory"
  | "apple"
  | "oled"
  | "indigo";

export interface QuoteThemeDefinition {
  id: QuoteThemeId;
  label: string;
  subtitle: string;
  category: Exclude<QuoteThemeCategory, "all">;
  imagePath?: string;
  bgStart: string;
  bgEnd: string;
  cardBg: string;
  fullBleedScrimTop: string;
  fullBleedScrimMid: string;
  fullBleedScrimBottom: string;
  text: string;
  fullBleedText: string;
  muted: string;
  fullBleedMuted: string;
  accent: string;
  border: string;
  isDark: boolean;
}

export const QUOTE_THEME_CATEGORIES: ReadonlyArray<{
  id: QuoteThemeCategory;
  label: string;
}> = [
  { id: "all", label: "Todas" },
  { id: "paintings", label: "Pinturas" },
  { id: "storybook", label: "Cuentos" },
  { id: "nature", label: "Naturaleza" },
  { id: "minimal", label: "Clásicos" },
];

export const QUOTE_ASPECT_RATIOS: ReadonlyArray<{
  id: QuoteAspectRatio;
  label: string;
  width: number;
  height: number;
}> = [
  { id: "4:5", label: "Post 4:5", width: 1080, height: 1350 },
  { id: "9:16", label: "Estado WA", width: 1080, height: 1920 },
  { id: "1:1", label: "Cuadrado", width: 1080, height: 1080 },
];

export const DEFAULT_QUOTE_THEME_ID: QuoteThemeId = "principito_asteroid";

export const QUOTE_THEMES: ReadonlyArray<QuoteThemeDefinition> = [
  // ==================== CUENTOS / ESTILO EL PRINCIPITO ====================
  {
    id: "principito_asteroid",
    label: "Asteroide B-612",
    subtitle: "Acuarela nocturna y rosa",
    category: "storybook",
    imagePath: "/quote-backgrounds/principito_asteroid.jpg",
    bgStart: "#0E1B3D",
    bgEnd: "#1E295B",
    cardBg: "rgba(11, 17, 38, 0.70)",
    fullBleedScrimTop: "rgba(9, 14, 34, 0.34)",
    fullBleedScrimMid: "rgba(9, 14, 34, 0.56)",
    fullBleedScrimBottom: "rgba(9, 14, 34, 0.72)",
    text: "#F8FAFC",
    fullBleedText: "#FFFFFF",
    muted: "#CBD5E1",
    fullBleedMuted: "#E2E8F0",
    accent: "#FBBF24",
    border: "rgba(251, 191, 36, 0.35)",
    isDark: true,
  },
  {
    id: "principito_desert",
    label: "Dunas de Oro",
    subtitle: "Desierto y luna creciente",
    category: "storybook",
    imagePath: "/quote-backgrounds/principito_desert.jpg",
    bgStart: "#F3D9C6",
    bgEnd: "#D9C3E6",
    cardBg: "rgba(255, 252, 247, 0.80)",
    fullBleedScrimTop: "rgba(255, 250, 242, 0.32)",
    fullBleedScrimMid: "rgba(255, 249, 239, 0.62)",
    fullBleedScrimBottom: "rgba(255, 248, 235, 0.50)",
    text: "#2A2018",
    fullBleedText: "#1F1711",
    muted: "#6B5848",
    fullBleedMuted: "#4E3F33",
    accent: "#C07A28",
    border: "rgba(192, 122, 40, 0.25)",
    isDark: false,
  },
  {
    id: "principito_twilight",
    label: "Zorro y Estrellas",
    subtitle: "Colina dorada al atardecer",
    category: "storybook",
    imagePath: "/quote-backgrounds/principito_twilight.jpg",
    bgStart: "#13314A",
    bgEnd: "#1E1B4B",
    cardBg: "rgba(14, 24, 46, 0.68)",
    fullBleedScrimTop: "rgba(12, 20, 42, 0.30)",
    fullBleedScrimMid: "rgba(12, 20, 42, 0.56)",
    fullBleedScrimBottom: "rgba(12, 20, 42, 0.72)",
    text: "#F8FAFC",
    fullBleedText: "#FFFFFF",
    muted: "#CBD5E1",
    fullBleedMuted: "#E2E8F0",
    accent: "#F59E0B",
    border: "rgba(245, 158, 11, 0.32)",
    isDark: true,
  },
  {
    id: "storybook_clouds",
    label: "Nubes de Cuento",
    subtitle: "Gouache rosa y luna",
    category: "storybook",
    imagePath: "/quote-backgrounds/storybook_clouds.jpg",
    bgStart: "#FCE7F3",
    bgEnd: "#DCE8FF",
    cardBg: "rgba(255, 253, 254, 0.80)",
    fullBleedScrimTop: "rgba(255, 252, 254, 0.35)",
    fullBleedScrimMid: "rgba(255, 252, 254, 0.62)",
    fullBleedScrimBottom: "rgba(255, 252, 254, 0.52)",
    text: "#252136",
    fullBleedText: "#1E1A2E",
    muted: "#645C7A",
    fullBleedMuted: "#47405E",
    accent: "#9D5CE6",
    border: "rgba(157, 92, 230, 0.22)",
    isDark: false,
  },
  {
    id: "enchanted_library",
    label: "Biblioteca Mágica",
    subtitle: "Luz cálida nocturna",
    category: "storybook",
    imagePath: "/quote-backgrounds/enchanted_library.jpg",
    bgStart: "#1C1624",
    bgEnd: "#2B2118",
    cardBg: "rgba(20, 16, 22, 0.74)",
    fullBleedScrimTop: "rgba(16, 13, 18, 0.36)",
    fullBleedScrimMid: "rgba(16, 13, 18, 0.62)",
    fullBleedScrimBottom: "rgba(16, 13, 18, 0.76)",
    text: "#FAF7F2",
    fullBleedText: "#FFFFFF",
    muted: "#D6CEC2",
    fullBleedMuted: "#E7DFD3",
    accent: "#FBBF24",
    border: "rgba(251, 191, 36, 0.28)",
    isDark: true,
  },

  // ==================== PINTURAS CLÁSICAS Y MODERNAS ====================
  {
    id: "starry_night",
    label: "Noche Estrellada",
    subtitle: "Óleo impasto azul cobalto",
    category: "paintings",
    imagePath: "/quote-backgrounds/starry_night.jpg",
    bgStart: "#0B1D48",
    bgEnd: "#17326D",
    cardBg: "rgba(9, 20, 48, 0.70)",
    fullBleedScrimTop: "rgba(8, 17, 42, 0.34)",
    fullBleedScrimMid: "rgba(8, 17, 42, 0.58)",
    fullBleedScrimBottom: "rgba(8, 17, 42, 0.74)",
    text: "#F8FAFC",
    fullBleedText: "#FFFFFF",
    muted: "#CBD5E1",
    fullBleedMuted: "#E2E8F0",
    accent: "#FACC15",
    border: "rgba(250, 204, 21, 0.34)",
    isDark: true,
  },
  {
    id: "monet_lilies",
    label: "Nenúfares",
    subtitle: "Impresionismo pastel",
    category: "paintings",
    imagePath: "/quote-backgrounds/monet_lilies.jpg",
    bgStart: "#D5E6DF",
    bgEnd: "#D6DDF2",
    cardBg: "rgba(255, 255, 255, 0.80)",
    fullBleedScrimTop: "rgba(255, 255, 255, 0.34)",
    fullBleedScrimMid: "rgba(255, 255, 255, 0.64)",
    fullBleedScrimBottom: "rgba(255, 255, 255, 0.54)",
    text: "#1B2A26",
    fullBleedText: "#12211D",
    muted: "#4F645E",
    fullBleedMuted: "#364A44",
    accent: "#2A7B6F",
    border: "rgba(42, 123, 111, 0.22)",
    isDark: false,
  },
  {
    id: "golden_sunset_oil",
    label: "Ocaso al Óleo",
    subtitle: "Trazos dorados y rosa",
    category: "paintings",
    imagePath: "/quote-backgrounds/golden_sunset_oil.jpg",
    bgStart: "#FDE2C8",
    bgEnd: "#E9C5D5",
    cardBg: "rgba(255, 251, 246, 0.80)",
    fullBleedScrimTop: "rgba(255, 250, 245, 0.30)",
    fullBleedScrimMid: "rgba(255, 250, 245, 0.60)",
    fullBleedScrimBottom: "rgba(255, 248, 240, 0.50)",
    text: "#2F1D19",
    fullBleedText: "#231411",
    muted: "#73534C",
    fullBleedMuted: "#543B35",
    accent: "#C2593F",
    border: "rgba(194, 89, 63, 0.24)",
    isDark: false,
  },
  {
    id: "sakura_watercolor",
    label: "Acuarela Sakura",
    subtitle: "Cerezos en papel washi",
    category: "paintings",
    imagePath: "/quote-backgrounds/sakura_watercolor.jpg",
    bgStart: "#FBF5F0",
    bgEnd: "#F9E2E8",
    cardBg: "rgba(255, 253, 251, 0.82)",
    fullBleedScrimTop: "rgba(255, 252, 250, 0.28)",
    fullBleedScrimMid: "rgba(255, 252, 250, 0.58)",
    fullBleedScrimBottom: "rgba(255, 252, 250, 0.48)",
    text: "#2C1E24",
    fullBleedText: "#22161B",
    muted: "#745963",
    fullBleedMuted: "#563F47",
    accent: "#C94A70",
    border: "rgba(201, 74, 112, 0.22)",
    isDark: false,
  },
  {
    id: "botanical_oil",
    label: "Óleo Botánico",
    subtitle: "Verde esmeralda clásico",
    category: "paintings",
    imagePath: "/quote-backgrounds/botanical_oil.jpg",
    bgStart: "#0F2922",
    bgEnd: "#17382F",
    cardBg: "rgba(12, 29, 24, 0.74)",
    fullBleedScrimTop: "rgba(10, 24, 20, 0.34)",
    fullBleedScrimMid: "rgba(10, 24, 20, 0.60)",
    fullBleedScrimBottom: "rgba(10, 24, 20, 0.74)",
    text: "#F5F7F4",
    fullBleedText: "#FFFFFF",
    muted: "#C8D5CE",
    fullBleedMuted: "#E0EBE5",
    accent: "#E2B86B",
    border: "rgba(226, 184, 107, 0.30)",
    isDark: true,
  },
  {
    id: "coastal_gouache",
    label: "Gouache Marino",
    subtitle: "Brisa y cielo pastel",
    category: "paintings",
    imagePath: "/quote-backgrounds/coastal_gouache.jpg",
    bgStart: "#DCEEFF",
    bgEnd: "#CDECE8",
    cardBg: "rgba(255, 255, 255, 0.80)",
    fullBleedScrimTop: "rgba(255, 255, 255, 0.30)",
    fullBleedScrimMid: "rgba(255, 255, 255, 0.62)",
    fullBleedScrimBottom: "rgba(255, 255, 255, 0.50)",
    text: "#152635",
    fullBleedText: "#101E2B",
    muted: "#4A657A",
    fullBleedMuted: "#344C5E",
    accent: "#0284C7",
    border: "rgba(2, 132, 199, 0.22)",
    isDark: false,
  },

  // ==================== NATURALEZA Y ATMÓSFERA ====================
  {
    id: "misty_mountains",
    label: "Niebla Andina",
    subtitle: "Montañas en acuarela",
    category: "nature",
    imagePath: "/quote-backgrounds/misty_mountains.jpg",
    bgStart: "#E9EFF4",
    bgEnd: "#CBD7E3",
    cardBg: "rgba(255, 255, 255, 0.80)",
    fullBleedScrimTop: "rgba(248, 251, 253, 0.32)",
    fullBleedScrimMid: "rgba(248, 251, 253, 0.62)",
    fullBleedScrimBottom: "rgba(248, 251, 253, 0.54)",
    text: "#182430",
    fullBleedText: "#121C26",
    muted: "#536577",
    fullBleedMuted: "#394959",
    accent: "#3B6998",
    border: "rgba(59, 105, 152, 0.20)",
    isDark: false,
  },
  {
    id: "aurora_sky",
    label: "Aurora Boreal",
    subtitle: "Cielo menta y violeta",
    category: "nature",
    imagePath: "/quote-backgrounds/aurora_sky.jpg",
    bgStart: "#091829",
    bgEnd: "#17143A",
    cardBg: "rgba(9, 20, 36, 0.68)",
    fullBleedScrimTop: "rgba(7, 16, 30, 0.30)",
    fullBleedScrimMid: "rgba(7, 16, 30, 0.56)",
    fullBleedScrimBottom: "rgba(7, 16, 30, 0.72)",
    text: "#F5FAFF",
    fullBleedText: "#FFFFFF",
    muted: "#BEE3DB",
    fullBleedMuted: "#D9F5EE",
    accent: "#5EEAD4",
    border: "rgba(94, 234, 212, 0.30)",
    isDark: true,
  },
  {
    id: "antique_parchment",
    label: "Pergamino Real",
    subtitle: "Papel clásico artesanal",
    category: "nature",
    imagePath: "/quote-backgrounds/antique_parchment.jpg",
    bgStart: "#F6EBD8",
    bgEnd: "#EAD7B7",
    cardBg: "rgba(255, 251, 243, 0.78)",
    fullBleedScrimTop: "rgba(253, 248, 238, 0.25)",
    fullBleedScrimMid: "rgba(253, 248, 238, 0.52)",
    fullBleedScrimBottom: "rgba(253, 248, 238, 0.44)",
    text: "#2C2217",
    fullBleedText: "#231A10",
    muted: "#705D47",
    fullBleedMuted: "#544432",
    accent: "#A16207",
    border: "rgba(161, 98, 7, 0.22)",
    isDark: false,
  },

  // ==================== CLÁSICOS MINIMALISTAS ====================
  {
    id: "ivory",
    label: "Marfil",
    subtitle: "Papel editorial cálido",
    category: "minimal",
    bgStart: "#F7F1E3",
    bgEnd: "#EFE4CC",
    cardBg: "rgba(255, 255, 255, 0.76)",
    fullBleedScrimTop: "rgba(255, 255, 255, 0.05)",
    fullBleedScrimMid: "rgba(255, 255, 255, 0.14)",
    fullBleedScrimBottom: "rgba(255, 255, 255, 0.08)",
    text: "#2C241B",
    fullBleedText: "#2C241B",
    muted: "#7B6B58",
    fullBleedMuted: "#6B5B49",
    accent: "#B7791F",
    border: "rgba(44, 36, 27, 0.10)",
    isDark: false,
  },
  {
    id: "apple",
    label: "Blanco Puro",
    subtitle: "Minimalismo universitario",
    category: "minimal",
    bgStart: "#F2F2F7",
    bgEnd: "#E5E5EA",
    cardBg: "#FFFFFF",
    fullBleedScrimTop: "rgba(255, 255, 255, 0.10)",
    fullBleedScrimMid: "rgba(255, 255, 255, 0.25)",
    fullBleedScrimBottom: "rgba(255, 255, 255, 0.12)",
    text: "#1C1C1E",
    fullBleedText: "#1C1C1E",
    muted: "#636366",
    fullBleedMuted: "#48484A",
    accent: "#007AFF",
    border: "rgba(0, 0, 0, 0.08)",
    isDark: false,
  },
  {
    id: "oled",
    label: "Noche OLED",
    subtitle: "Contraste oscuro profundo",
    category: "minimal",
    bgStart: "#0B0B0E",
    bgEnd: "#1C1C22",
    cardBg: "rgba(255, 255, 255, 0.06)",
    fullBleedScrimTop: "rgba(0, 0, 0, 0.10)",
    fullBleedScrimMid: "rgba(0, 0, 0, 0.22)",
    fullBleedScrimBottom: "rgba(0, 0, 0, 0.15)",
    text: "#F5F5F7",
    fullBleedText: "#FFFFFF",
    muted: "#A1A1AA",
    fullBleedMuted: "#D4D4D8",
    accent: "#0A84FF",
    border: "rgba(255, 255, 255, 0.12)",
    isDark: true,
  },
  {
    id: "indigo",
    label: "Azul Estudio",
    subtitle: "Degradado académico",
    category: "minimal",
    bgStart: "#1E3A8A",
    bgEnd: "#4338CA",
    cardBg: "rgba(255, 255, 255, 0.12)",
    fullBleedScrimTop: "rgba(15, 23, 66, 0.15)",
    fullBleedScrimMid: "rgba(15, 23, 66, 0.28)",
    fullBleedScrimBottom: "rgba(15, 23, 66, 0.22)",
    text: "#FFFFFF",
    fullBleedText: "#FFFFFF",
    muted: "#DBEAFE",
    fullBleedMuted: "#EFF6FF",
    accent: "#93C5FD",
    border: "rgba(255, 255, 255, 0.22)",
    isDark: true,
  },
];

export function getQuoteTheme(id: string): QuoteThemeDefinition {
  return (
    QUOTE_THEMES.find((theme) => theme.id === id) ||
    QUOTE_THEMES.find((theme) => theme.id === DEFAULT_QUOTE_THEME_ID) ||
    QUOTE_THEMES[0]
  );
}

export function getQuoteThemesByCategory(
  category: QuoteThemeCategory
): QuoteThemeDefinition[] {
  if (category === "all") return [...QUOTE_THEMES];
  return QUOTE_THEMES.filter((theme) => theme.category === category);
}

export function getCanvasDimensions(ratio: QuoteAspectRatio): {
  width: number;
  height: number;
} {
  const found = QUOTE_ASPECT_RATIOS.find((item) => item.id === ratio);
  return found
    ? { width: found.width, height: found.height }
    : { width: 1080, height: 1350 };
}

export function computeCoverDrawRect(
  imgW: number,
  imgH: number,
  canvasW: number,
  canvasH: number
): { sx: number; sy: number; sw: number; sh: number } {
  const safeImgW = Math.max(1, imgW);
  const safeImgH = Math.max(1, imgH);
  const safeCanvasW = Math.max(1, canvasW);
  const safeCanvasH = Math.max(1, canvasH);

  const imgRatio = safeImgW / safeImgH;
  const canvasRatio = safeCanvasW / safeCanvasH;

  if (Math.abs(imgRatio - canvasRatio) < 0.0001) {
    return { sx: 0, sy: 0, sw: safeImgW, sh: safeImgH };
  }

  if (imgRatio > canvasRatio) {
    // Imagen más ancha que el lienzo: recortar lados horizontales
    const sw = safeImgH * canvasRatio;
    const sx = (safeImgW - sw) / 2;
    return { sx, sy: 0, sw, sh: safeImgH };
  }

  // Imagen más alta que el lienzo: recortar arriba/abajo
  const sh = safeImgW / canvasRatio;
  const sy = (safeImgH - sh) / 2;
  return { sx: 0, sy, sw: safeImgW, sh };
}
