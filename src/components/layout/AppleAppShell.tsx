"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { Search, Sparkles, PanelLeftOpen, SlidersHorizontal } from "lucide-react";
import { logoutUserAction } from "@/server/actions";
import { setUserUiModeAction } from "@/server/cohort-actions";
import type { UiMode } from "@/lib/cohort";
import { BottomTabBar } from "./BottomTabBar";
import { DesktopSidebar } from "./DesktopSidebar";
import { PomodoroWidget } from "../pomodoro/PomodoroWidget";
import { ThemeToggle } from "../theme/ThemeToggle";

const SpotlightSearchModal = dynamic(
  () => import("./SpotlightSearchModal").then((m) => m.SpotlightSearchModal),
  { ssr: false }
);
const CopilotDrawer = dynamic(
  () => import("../ai/CopilotDrawer").then((m) => m.CopilotDrawer),
  { ssr: false }
);
const AISettingsModal = dynamic(
  () => import("../ai/AISettingsModal").then((m) => m.AISettingsModal),
  { ssr: false }
);

// Silenciar falsos positivos de extensiones del navegador y boundary de metadata en Turbopack
if (typeof window !== "undefined") {
  const origError = console.error;
  const origWarn = console.warn;
  const shouldFilter = (args: unknown[]) => {
    const text = args
      .map((a) => (typeof a === "string" ? a : (a as { message?: string })?.message || ""))
      .join(" ");
    return (
      text.includes("hydrated") ||
      text.includes("hydration") ||
      text.includes("__next_metadata_boundary__") ||
      text.includes("didn't match the client") ||
      text.includes("hidden=[true]") ||
      text.includes("extra attributes from the server")
    );
  };

  console.error = function (...args: unknown[]) {
    if (shouldFilter(args)) return;
    return origError.apply(console, args);
  };
  console.warn = function (...args: unknown[]) {
    if (shouldFilter(args)) return;
    return origWarn.apply(console, args);
  };
}

interface ShellUser {
  id: string;
  name: string;
  email: string;
  career: string | null;
  semester: string | null;
}

interface AppleAppShellProps {
  children: React.ReactNode;
  subjects?: Array<{ id: string; name: string; emoji: string; color: string }>;
  user?: ShellUser | null;
}

export function AppleAppShell({ children, subjects = [], user = null }: AppleAppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const isBookReader = Boolean(
    pathname && ((pathname.startsWith("/books/") && pathname !== "/books") || pathname.startsWith("/live"))
  );
  const isNoteEditor = Boolean(pathname && pathname.includes("/notes/"));
  const isPublicView =
    pathname === "/login" ||
    pathname === "/register" ||
    (Boolean(pathname?.startsWith("/join")) && !user) ||
    (pathname === "/" && !user);

  const [searchOpen, setSearchOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [uiMode, setUiMode] = useState<UiMode>("FULL");
  const isSimpleMode = uiMode === "SIMPLE";

  useEffect(() => {
    try {
      const savedMode = localStorage.getItem("misapuntesu_ui_mode");
      if (savedMode === "SIMPLE" || savedMode === "FULL") {
        setUiMode(savedMode);
      }
    } catch {}

    const handleUiModeChanged = (e: Event) => {
      const next = (e as CustomEvent<UiMode>).detail;
      if (next === "SIMPLE" || next === "FULL") {
        setUiMode(next);
      }
    };
    window.addEventListener("misapuntesu:uimode-changed", handleUiModeChanged);
    return () => {
      window.removeEventListener("misapuntesu:uimode-changed", handleUiModeChanged);
    };
  }, []);

  const handleToggleUiMode = async () => {
    const nextMode: UiMode = uiMode === "SIMPLE" ? "FULL" : "SIMPLE";
    setUiMode(nextMode);
    try {
      localStorage.setItem("misapuntesu_ui_mode", nextMode);
    } catch {}
    window.dispatchEvent(new CustomEvent("misapuntesu:uimode-changed", { detail: nextMode }));
    await setUserUiModeAction(nextMode);
    router.refresh();
  };

  const updateSidebarCollapsed = (next: boolean) => {
    setSidebarCollapsed(next);
    try {
      localStorage.setItem("misapuntesu_sidebar_collapsed", next ? "1" : "0");
    } catch {}
    window.dispatchEvent(new CustomEvent("misapuntesu:focus-mode-changed", { detail: next }));
  };

  // Restaurar estado del sidebar y sincronizar Modo Enfoque + atajo Ctrl+\
  useEffect(() => {
    try {
      const saved = localStorage.getItem("misapuntesu_sidebar_collapsed");
      if (saved === "1") {
        setSidebarCollapsed(true);
        window.dispatchEvent(new CustomEvent("misapuntesu:focus-mode-changed", { detail: true }));
      }
    } catch {}
  }, []);

  useEffect(() => {
    const handleToggleFocus = () => {
      setSidebarCollapsed((prev) => {
        const next = !prev;
        try {
          localStorage.setItem("misapuntesu_sidebar_collapsed", next ? "1" : "0");
        } catch {}
        window.dispatchEvent(new CustomEvent("misapuntesu:focus-mode-changed", { detail: next }));
        return next;
      });
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isNoteEditor) {
        setSidebarCollapsed((prev) => {
          if (!prev) return false;
          try {
            localStorage.setItem("misapuntesu_sidebar_collapsed", "0");
          } catch {}
          window.dispatchEvent(new CustomEvent("misapuntesu:focus-mode-changed", { detail: false }));
          return false;
        });
      }
    };
    window.addEventListener("misapuntesu:toggle-focus-mode", handleToggleFocus);
    window.addEventListener("keydown", handleEsc);
    return () => {
      window.removeEventListener("misapuntesu:toggle-focus-mode", handleToggleFocus);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [isNoteEditor]);

  // Global Shortcuts: Cmd+K (Spotlight), Cmd+J (Copiloto) & Ctrl+\ (Sidebar)
  useEffect(() => {
    if (isPublicView) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setCopilotOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("misapuntesu:toggle-focus-mode"));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isPublicView]);

  if (isPublicView) {
    return <>{children}</>;
  }

  const handleMobileLogout = async () => {
    await logoutUserAction();
    router.push("/login");
    router.refresh();
  };

  return (
    <div
      className={`${
        isBookReader
          ? "h-[100dvh] max-h-[100dvh] overflow-hidden"
          : "min-h-screen overflow-x-clip"
      } w-full max-w-full bg-[#F2F2F7] flex flex-row text-[#1C1C1E] antialiased`}
    >
      {/* 1. Desktop Sidebar (iPadOS / macOS style) */}
      {!isBookReader && !sidebarCollapsed && (
        <DesktopSidebar
          onOpenSearch={() => setSearchOpen(true)}
          onOpenCopilot={() => setCopilotOpen(true)}
          onOpenAISettings={() => setAiSettingsOpen(true)}
          onCollapse={() => updateSidebarCollapsed(true)}
          onToggleUiMode={handleToggleUiMode}
          uiMode={uiMode}
          subjects={subjects}
          user={user}
        />
      )}

      {/* Botón flotante para volver a mostrar el sidebar en Desktop */}
      {!isBookReader && sidebarCollapsed && (
        <button
          type="button"
          onClick={() => updateSidebarCollapsed(false)}
          className="hidden md:inline-flex fixed top-3 left-3 z-30 items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/90 backdrop-blur-xl border border-black/10 shadow-sm text-xs font-semibold text-[#1C1C1E] hover:bg-white transition-all active:scale-95"
          title="Mostrar menú lateral (Ctrl+\)"
          aria-label="Mostrar menú lateral"
        >
          <PanelLeftOpen className="w-4 h-4 text-[#007AFF]" />
        </button>
      )}

      {/* 2. Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 ${
          isBookReader ? "h-[100dvh] max-h-[100dvh] overflow-hidden" : "min-h-screen"
        }`}
      >
        {/* Mobile Top Header (Glass Frost) - Only on regular pages */}
        {!isBookReader && (
          <header className="md:hidden sticky top-0 z-30 bg-white/80 backdrop-blur-xl border-b border-black/5 px-3 sm:px-4 h-13 flex items-center justify-between gap-2">
            <Link href="/" className="flex items-center gap-1.5 min-w-0">
              <span className="text-xl shrink-0">🎓</span>
              <span className="text-sm font-bold text-[#1C1C1E] tracking-tight truncate">
                El Cuaderno
              </span>
            </Link>

            <div className="flex items-center gap-1 shrink-0">
              {isSimpleMode ? (
                <>
                  <ThemeToggle variant="icon" />
                  <button
                    type="button"
                    onClick={handleToggleUiMode}
                    data-testid="mobile-header-toggle-uimode"
                    className="min-h-[36px] px-2.5 rounded-xl bg-[#007AFF]/10 text-[#007AFF] text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Completo</span>
                  </button>
                </>
              ) : (
                <>
                  <PomodoroWidget />
                  <ThemeToggle variant="icon" />
                  <button
                    onClick={() => setCopilotOpen(true)}
                    className="p-2 rounded-full text-indigo-600 hover:bg-black/5 transition-transform active:scale-90"
                    title="Copiloto Gemini AI (⌘J)"
                  >
                    <Sparkles className="w-5 h-5 text-indigo-600" />
                  </button>
                  <button
                    onClick={() => setSearchOpen(true)}
                    className="p-2 rounded-full text-[#1C1C1E] hover:bg-black/5 transition-transform active:scale-90"
                    title="Buscar (Spotlight ⌘K)"
                  >
                    <Search className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
          </header>
        )}

        {/* Page Content with bottom clearance on mobile for Tab Bar */}
        <main
          className={
            isBookReader
              ? "flex-1 w-full h-[100dvh] max-h-[100dvh] overflow-hidden p-0 max-w-none"
              : isNoteEditor
              ? `flex-1 w-full max-w-none min-w-0 overflow-x-clip p-3 sm:p-5 md:p-6 pb-28 md:pb-8 ${sidebarCollapsed ? "md:pl-14" : ""}`
              : `flex-1 w-full max-w-5xl min-w-0 mx-auto overflow-x-clip p-4 sm:p-6 md:p-8 pb-28 md:pb-12 ${sidebarCollapsed ? "md:pl-14" : ""}`
          }
        >
          {children}
        </main>
      </div>

      {/* 3. Mobile Bottom Tab Bar - Hidden during book reading */}
      {!isBookReader && (
        <BottomTabBar
          onOpenAISettings={() => setAiSettingsOpen(true)}
          onLogout={handleMobileLogout}
          user={user}
          subjects={subjects}
          uiMode={uiMode}
        />
      )}

      {/* 4. Global Spotlight Search Modal */}
      {searchOpen && (
        <SpotlightSearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
      )}

      {/* 5. Co-Piloto Flotante Gemini AI (Cmd+J / Drawer lateral) */}
      {copilotOpen && (
        <CopilotDrawer
          isOpen={copilotOpen}
          onClose={() => setCopilotOpen(false)}
          onOpenSettings={() => setAiSettingsOpen(true)}
        />
      )}

      {/* 6. Modal de Configuración Gemini AI & Notificaciones */}
      {aiSettingsOpen && (
        <AISettingsModal isOpen={aiSettingsOpen} onClose={() => setAiSettingsOpen(false)} />
      )}
    </div>
  );
}
