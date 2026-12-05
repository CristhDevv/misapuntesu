"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import {
  THEME_EVENT_NAME,
  THEME_STORAGE_KEY,
  getNextThemeToggle,
  normalizeThemePreference,
  resolveTheme,
} from "@/lib/theme";

interface ThemeToggleProps {
  variant?: "pill" | "icon";
  className?: string;
}

export function ThemeToggle({ variant = "pill", className = "" }: ThemeToggleProps) {
  const [mounted, setMounted] = useState(false);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const syncFromDom = () => {
      const root = document.documentElement;
      setIsDark(root.classList.contains("dark"));
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key !== THEME_STORAGE_KEY) return;
      const pref = normalizeThemePreference(e.newValue);
      const sysDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
      const nextResolved = resolveTheme(pref, sysDark);
      const dark = nextResolved === "dark";
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.dataset.theme = nextResolved;
      document.documentElement.style.colorScheme = nextResolved;
      setIsDark(dark);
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

  const handleToggle = () => {
    const currentResolved = document.documentElement.classList.contains("dark") ? "dark" : "light";
    const nextResolved = getNextThemeToggle(currentResolved);
    const nextDark = nextResolved === "dark";

    const root = document.documentElement;
    root.classList.toggle("dark", nextDark);
    root.dataset.theme = nextResolved;
    root.style.colorScheme = nextResolved;

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute("content", nextDark ? "#0B0B0F" : "#007AFF");
    }

    try {
      localStorage.setItem(THEME_STORAGE_KEY, nextResolved);
    } catch {
      // ignore storage failures
    }

    setIsDark(nextDark);
    window.dispatchEvent(new CustomEvent(THEME_EVENT_NAME, { detail: nextResolved }));
  };

  const activeDark = mounted ? isDark : false;
  const label = activeDark ? "Modo noche activo" : "Modo noche";
  const ariaLabel = activeDark ? "Activar modo claro" : "Activar modo noche";

  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={handleToggle}
        data-testid="theme-toggle-btn"
        aria-label={ariaLabel}
        title={ariaLabel}
        className={`min-w-[36px] min-h-[36px] p-2 rounded-full hover:bg-black/5 inline-flex items-center justify-center transition-all active:scale-90 text-[#1C1C1E] ${className}`}
      >
        {activeDark ? (
          <Sun className="w-4.5 h-4.5 text-[#FF9F0A]" />
        ) : (
          <Moon className="w-4.5 h-4.5" />
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      data-testid="theme-toggle-btn"
      aria-label={ariaLabel}
      aria-pressed={activeDark}
      title={ariaLabel}
      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl bg-white/80 hover:bg-white text-[#1C1C1E] border border-black/5 text-xs font-semibold transition-all active:scale-[0.98] shadow-2xs ${className}`}
    >
      <div className="flex items-center gap-2">
        <span
          className={`p-1 rounded-lg ${
            activeDark ? "bg-[#FF9F0A]/15 text-[#FF9F0A]" : "bg-black/5 text-[#636366]"
          }`}
        >
          {activeDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </span>
        <span>{label}</span>
      </div>

      {/* Interruptor estilo iOS */}
      <span
        className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center ${
          activeDark ? "bg-[#007AFF] justify-end" : "bg-black/15 justify-start"
        }`}
      >
        <span className="w-3.5 h-3.5 rounded-full bg-white shadow-xs" />
      </span>
    </button>
  );
}
