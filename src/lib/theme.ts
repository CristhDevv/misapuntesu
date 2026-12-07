// ============================================================================
// MOTOR DE TEMA CLARO / MODO NOCHE / AHORRO OLED (APPLE HIG + ANTI-FOUC)
// ============================================================================

export const THEME_STORAGE_KEY = "misapuntesu_theme";
export const THEME_EVENT_NAME = "misapuntesu:theme-changed";

export type ThemePreference = "light" | "dark" | "oled-hc" | "system";
export type ResolvedTheme = "light" | "dark" | "oled-hc";

export function normalizeThemePreference(value: unknown): ThemePreference {
  if (value === "dark" || value === "light" || value === "oled-hc" || value === "system") {
    return value;
  }
  return "light";
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean
): ResolvedTheme {
  if (preference === "oled-hc") return "oled-hc";
  if (preference === "dark") return "dark";
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return "light";
}

export function getNextThemeToggle(currentResolved: ResolvedTheme): ResolvedTheme {
  if (currentResolved === "dark") return "light";
  if (currentResolved === "oled-hc") return "light";
  return "dark";
}

export function getNextThemeCycle(currentResolved: ResolvedTheme): ResolvedTheme {
  if (currentResolved === "light") return "dark";
  if (currentResolved === "dark") return "oled-hc";
  return "light";
}

export function buildThemeInitScript(): string {
  return `(function(){try{var k='${THEME_STORAGE_KEY}';var raw=localStorage.getItem(k);var pref=(raw==='dark'||raw==='light'||raw==='oled-hc'||raw==='system')?raw:'light';var sys=typeof window!=='undefined'&&window.matchMedia?window.matchMedia('(prefers-color-scheme: dark)').matches:false;var resolved=pref==='oled-hc'?'oled-hc':(pref==='dark'||(pref==='system'&&sys)?'dark':'light');var isDark=resolved==='dark'||resolved==='oled-hc';var root=document.documentElement;root.classList.toggle('dark',isDark);root.classList.toggle('oled-hc',resolved==='oled-hc');root.dataset.theme=resolved;root.style.colorScheme=isDark?'dark':'light';}catch(e){}})();`;
}
