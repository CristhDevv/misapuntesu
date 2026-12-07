"use client";

import { useEffect, useState } from "react";
import { BatteryCharging, Moon, Sun } from "lucide-react";
import {
  THEME_EVENT_NAME,
  THEME_STORAGE_KEY,
  type ResolvedTheme,
  getNextThemeCycle,
  normalizeThemePreference,
  resolveTheme,
} from "@/lib/theme";

interface ThemeToggleProps {
  variant?: "pill" | "icon";
  className?: string;
}

const THEME_OPTIONS: Array<{
  id: ResolvedTheme;
  label: string;
  shortLabel: string;
}> = [
  { id: "light", label: "Claro", shortLabel: "Claro" },
  { id: "dark", label: "Noche", shortLabel: "Noche" },
  { id: "oled-hc", label: "Ahorro OLED", shortLabel: "OLED" },
];

function readResolvedThemeFromDom(): ResolvedTheme {
  const root = document.documentElement;
  if (root.classList.contains("oled-hc") || root.dataset.theme === "oled-hc") {
    return "oled-hc";
  }
  if (root.classList.contains("dark") || root.dataset.theme === "dark") {
    return "dark";
  }
  return "light";
}

function applyResolvedThemeToDom(nextResolved: ResolvedTheme) {
  const isDark = nextResolved === "dark" || nextResolved === "oled-hc";
  const isOled = nextResolved === "oled-hc";

  const root = document.documentElement;
  root.classList.toggle("dark", isDark);
  root.classList.toggle("oled-hc", isOled);
  root.dataset.theme = nextResolved;
  root.style.colorScheme = isDark ? "dark" : "light";

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute(
      "content",
      isOled ? "#000000" : isDark ? "#0B0B0F" : "#007AFF"
    );
  }
}

export function ThemeToggle({ variant = "pill", className = "" }: ThemeToggleProps) {
  const [mounted, setMounted] = useState(false);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>("light");

  useEffect(() => {
    const syncFromDom = () => {
      setResolvedTheme(readResolvedThemeFromDom());
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key !== THEME_STORAGE_KEY) return;
      const pref = normalizeThemePreference(e.newValue);
      const sysDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
      const nextResolved = resolveTheme(pref, sysDark);
      applyResolvedThemeToDom(nextResolved);
      setResolvedTheme(nextResolved);
    };

    syncFromDom();
    setMounted(true);

    window.addEventListener(THEME_EVENT_NAME, syncFromDom);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(THEME_EVENT_NAME, syncFromDom);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const selectTheme = (nextResolved: ResolvedTheme) => {
    applyResolvedThemeToDom(nextResolved);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, nextResolved);
    } catch {
      // ignore storage failures
    }
    setResolvedTheme(nextResolved);
    window.dispatchEvent(new CustomEvent(THEME_EVENT_NAME, { detail: nextResolved }));
  };

  const handleCycleToggle = () => {
    const currentResolved = readResolvedThemeFromDom();
    const nextResolved = getNextThemeCycle(currentResolved);
    selectTheme(nextResolved);
  };

  const activeTheme: ResolvedTheme = mounted ? resolvedTheme : "light";
  const activeOption =
    THEME_OPTIONS.find((opt) => opt.id === activeTheme) ?? THEME_OPTIONS[0];
  const nextTheme = getNextThemeCycle(activeTheme);
  const nextLabel =
    nextTheme === "oled-hc"
      ? "Activar Ahorro OLED"
      : nextTheme === "dark"
        ? "Activar modo noche"
        : "Activar modo claro";

  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={handleCycleToggle}
        data-testid="theme-toggle-btn"
        aria-label={nextLabel}
        title={`${activeOption.label} · ${nextLabel}`}
        className={`min-w-[40px] min-h-[40px] p-2 rounded-full hover:bg-black/5 inline-flex items-center justify-center transition-all active:scale-90 text-[#1C1C1E] ${className}`}
      >
        {activeTheme === "oled-hc" ? (
          <BatteryCharging className="w-4.5 h-4.5 text-[#30D158]" />
        ) : activeTheme === "dark" ? (
          <Sun className="w-4.5 h-4.5 text-[#FF9F0A]" />
        ) : (
          <Moon className="w-4.5 h-4.5" />
        )}
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Tema de pantalla"
      data-testid="theme-toggle-btn"
      className={`w-full rounded-xl bg-white/80 border border-black/5 p-1 grid grid-cols-3 gap-1 shadow-2xs ${className}`}
    >
      {THEME_OPTIONS.map((option) => {
        const isActive = activeTheme === option.id;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => selectTheme(option.id)}
            aria-pressed={isActive}
            data-testid={`theme-option-${option.id}`}
            title={option.label}
            className={`min-h-[36px] px-2 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-all active:scale-95 ${
              isActive
                ? option.id === "oled-hc"
                  ? "bg-black text-white border border-white/20"
                  : option.id === "dark"
                    ? "bg-[#1C1C1E] text-white"
                    : "bg-[#007AFF] text-white"
                : "text-[#636366] hover:text-[#1C1C1E] hover:bg-black/5"
            }`}
          >
            {option.id === "light" && <Sun className="w-3 h-3 shrink-0" />}
            {option.id === "dark" && <Moon className="w-3 h-3 shrink-0" />}
            {option.id === "oled-hc" && <BatteryCharging className="w-3 h-3 shrink-0" />}
            <span className="truncate">{option.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
}
