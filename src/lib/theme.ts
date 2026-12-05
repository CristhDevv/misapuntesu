// ============================================================================
// MOTOR DE TEMA CLARO / MODO NOCHE (APPLE HIG + ANTI-FOUC)
// ============================================================================

export const THEME_STORAGE_KEY = "misapuntesu_theme";
export const THEME_EVENT_NAME = "misapuntesu:theme-changed";

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export function normalizeThemePreference(value: unknown): ThemePreference {
  if (value === "dark" || value === "light" || value === "system") {
    return value;
  }
  return "light";
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean
): ResolvedTheme {
  if (preference === "dark") return "dark";
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return "light";
}

export function getNextThemeToggle(currentResolved: ResolvedTheme): ResolvedTheme {
  return currentResolved === "dark" ? "light" : "dark";
}

export function buildThemeInitScript(): string {
  return `(function(){try{var k='${THEME_STORAGE_KEY}';var raw=localStorage.getItem(k);var pref=(raw==='dark'||raw==='light'||raw==='system')?raw:'light';var sys=typeof window!=='undefined'&&window.matchMedia?window.matchMedia('(prefers-color-scheme: dark)').matches:false;var isDark=pref==='dark'||(pref==='system'&&sys);var root=document.documentElement;root.classList.toggle('dark',isDark);root.dataset.theme=isDark?'dark':'light';root.style.colorScheme=isDark?'dark':'light';}catch(e){}})();`;
}
