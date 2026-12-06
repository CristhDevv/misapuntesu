"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Sparkles,
  BookOpen,
  AudioLines,
  Layers,
  Library,
  CalendarDays,
  Calculator,
  MoreHorizontal,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Check,
  RotateCcw,
  Settings,
  LogOut,
  X,
  Plus,
  Minus,
} from "lucide-react";
import {
  ALL_MOBILE_NAV_ITEMS,
  DEFAULT_PINNED_MOBILE_TABS,
  MAX_PINNED_MOBILE_TABS,
  MOBILE_NAV_STORAGE_KEY,
  MobileNavItemId,
  getMobileNavItemById,
  getOverflowMobileNavItems,
  isMobileNavItemActive,
  moveDraftPinnedTab,
  normalizePinnedMobileTabs,
  toggleDraftPinnedTab,
} from "@/lib/mobile-nav";
import { ThemeToggle } from "../theme/ThemeToggle";

const ICON_BY_ID: Record<MobileNavItemId, typeof Sparkles> = {
  today: Sparkles,
  subjects: BookOpen,
  sessions: AudioLines,
  flashcards: Layers,
  books: Library,
  schedule: CalendarDays,
  grades: Calculator,
};

import { UiMode } from "@/lib/cohort";

interface BottomTabBarProps {
  onOpenAISettings?: () => void;
  onLogout?: () => void;
  user?: { name: string; email: string; uiMode?: string } | null;
  subjects?: Array<{ id: string; name: string; emoji: string; color: string }>;
  uiMode?: UiMode;
}

const SIMPLE_MOBILE_TABS: Array<{
  id: MobileNavItemId;
  href: string;
  label: string;
}> = [
  { id: "today", href: "/", label: "Hoy" },
  { id: "subjects", href: "/subjects", label: "Materias" },
  { id: "schedule", href: "/schedule", label: "Horario" },
  { id: "grades", href: "/grades", label: "Notas" },
];

export function BottomTabBar({
  onOpenAISettings,
  onLogout,
  user = null,
  subjects = [],
  uiMode,
}: BottomTabBarProps) {
  const effectiveUiMode: UiMode =
    uiMode ?? (user?.uiMode === "SIMPLE" ? "SIMPLE" : "FULL");
  const isSimpleMode = effectiveUiMode === "SIMPLE";
  const pathname = usePathname() || "/";
  const [pinnedIds, setPinnedIds] = useState<MobileNavItemId[]>([
    ...DEFAULT_PINNED_MOBILE_TABS,
  ]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [draftIds, setDraftIds] = useState<MobileNavItemId[]>([
    ...DEFAULT_PINNED_MOBILE_TABS,
  ]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(MOBILE_NAV_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        setPinnedIds(normalizePinnedMobileTabs(parsed));
      }
    } catch {
      // keep default tabs
    }
  }, []);

  useEffect(() => {
    setMoreOpen(false);
    setIsCustomizing(false);
    setPendingHref(null);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreOpen(false);
        setIsCustomizing(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [moreOpen]);

  const pinnedItems = isSimpleMode
    ? SIMPLE_MOBILE_TABS
    : pinnedIds.map((id) => getMobileNavItemById(id));
  const overflowItems = isSimpleMode ? [] : getOverflowMobileNavItems(pinnedIds);
  const isOverflowRouteActive =
    !isSimpleMode &&
    overflowItems.some((item) => isMobileNavItemActive(item.href, pathname));

  const openCustomizeMode = () => {
    setDraftIds([...pinnedIds]);
    setIsCustomizing(true);
  };

  const handleSaveCustomTabs = () => {
    if (draftIds.length !== MAX_PINNED_MOBILE_TABS) return;
    const normalized = normalizePinnedMobileTabs(draftIds);
    setPinnedIds(normalized);
    try {
      localStorage.setItem(MOBILE_NAV_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage failures
    }
    setIsCustomizing(false);
  };

  const unpinnedDraftItems = ALL_MOBILE_NAV_ITEMS.filter(
    (item) => !draftIds.includes(item.id)
  );

  return (
    <>
      <nav
        aria-label="Barra de navegación principal"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/80 backdrop-blur-xl border-t border-black/5 pb-[env(safe-area-inset-bottom,8px)] pt-1 px-2 select-none"
      >
        <div className="flex items-center justify-around h-14 max-w-md mx-auto">
          {pinnedItems.map((tab) => {
            const Icon = ICON_BY_ID[tab.id];
            const effectivePath = pendingHref || pathname;
            const active = isMobileNavItemActive(tab.href, effectivePath);
            return (
              <Link
                key={tab.id}
                href={tab.href}
                prefetch={true}
                onClick={() => {
                  if (tab.href !== pathname) setPendingHref(tab.href);
                }}
                data-testid={`mobile-tab-${tab.id}`}
                className={`flex-1 min-h-[44px] flex flex-col items-center justify-center py-1 transition-all active:scale-90 ${
                  active ? "text-[#007AFF]" : "text-[#8E8E93] hover:text-[#1C1C1E]"
                }`}
              >
                <Icon
                  className={`w-6 h-6 transition-transform ${
                    active ? "scale-105 stroke-[2.2]" : "stroke-[1.7]"
                  }`}
                />
                <span
                  className={`text-[10px] mt-0.5 tracking-tight truncate max-w-[66px] ${
                    active ? "font-semibold" : "font-normal"
                  }`}
                >
                  {tab.label}
                </span>
              </Link>
            );
          })}

          {!isSimpleMode && (
            <button
              type="button"
              onClick={() => setMoreOpen((prev) => !prev)}
              data-testid="mobile-more-tab"
              aria-expanded={moreOpen}
              aria-label="Más secciones y personalización"
              className={`flex-1 min-h-[44px] flex flex-col items-center justify-center py-1 transition-all active:scale-95 ${
                moreOpen || isOverflowRouteActive
                  ? "text-[#007AFF]"
                  : "text-[#8E8E93] hover:text-[#1C1C1E]"
              }`}
            >
              <MoreHorizontal
                className={`w-6 h-6 transition-transform ${
                  moreOpen || isOverflowRouteActive ? "scale-105 stroke-[2.2]" : "stroke-[1.7]"
                }`}
              />
              <span
                className={`text-[10px] mt-0.5 tracking-tight ${
                  moreOpen || isOverflowRouteActive ? "font-semibold" : "font-normal"
                }`}
              >
                Más
              </span>
            </button>
          )}
        </div>
      </nav>

      {/* Hoja Deslizable iOS "Más" + Personalización de Pestañas */}
      {!isSimpleMode && moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Explorar secciones y personalizar barra móvil"
          data-testid="mobile-more-sheet"
        >
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            onClick={() => {
              setMoreOpen(false);
              setIsCustomizing(false);
            }}
          />

          <div className="relative z-10 bg-white rounded-t-3xl border-t border-black/10 shadow-2xl max-h-[86dvh] flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200 pb-[env(safe-area-inset-bottom,12px)]">
            {/* Indicador deslizable visual */}
            <div className="flex justify-center pt-2.5 pb-1">
              <span className="w-10 h-1 rounded-full bg-black/15" />
            </div>

            {!isCustomizing ? (
              <>
                <div className="px-5 py-3 flex items-center justify-between gap-3 border-b border-black/5">
                  <div>
                    <h2 className="text-base font-bold text-[#1C1C1E]">Explorar</h2>
                    <p className="text-[11px] text-[#636366]">
                      Todas tus herramientas de estudio
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={openCustomizeMode}
                      data-testid="customize-mobile-tabs-btn"
                      className="min-h-[38px] px-3 rounded-xl bg-[#007AFF]/10 text-[#007AFF] text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Personalizar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMoreOpen(false)}
                      aria-label="Cerrar menú Más"
                      className="min-w-[38px] min-h-[38px] rounded-full bg-[#F2F2F7] text-[#636366] inline-flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="p-5 space-y-5 overflow-y-auto">
                  {/* Secciones que no están fijadas abajo */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#8E8E93]">
                      Más secciones
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {overflowItems.map((item) => {
                        const Icon = ICON_BY_ID[item.id];
                        const active = isMobileNavItemActive(item.href, pendingHref || pathname);
                        return (
                          <Link
                            key={item.id}
                            href={item.href}
                            prefetch={true}
                            onClick={() => {
                              setPendingHref(item.href);
                              setMoreOpen(false);
                            }}
                            data-testid={`more-link-${item.id}`}
                            className={`min-h-[64px] p-3.5 rounded-2xl border flex items-center gap-3 transition-all active:scale-[0.98] ${
                              active
                                ? "bg-[#007AFF]/10 border-[#007AFF]/40 text-[#007AFF]"
                                : "bg-[#F2F2F7] border-black/5 text-[#1C1C1E]"
                            }`}
                          >
                            <span
                              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                active
                                  ? "bg-[#007AFF] text-white"
                                  : "bg-white text-[#007AFF] shadow-2xs"
                              }`}
                            >
                              <Icon className="w-5 h-5" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-bold truncate">{item.label}</p>
                              <p className="text-[11px] text-[#636366] truncate">
                                {item.description}
                              </p>
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  </div>

                  {/* Accesos fijados actualmente en la barra */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#8E8E93]">
                      En tu barra inferior
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {pinnedItems.map((item) => {
                        const Icon = ICON_BY_ID[item.id];
                        const active = isMobileNavItemActive(item.href, pathname);
                        return (
                          <Link
                            key={item.id}
                            href={item.href}
                            className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                              active
                                ? "bg-[#007AFF] text-white border-[#007AFF]"
                                : "bg-[#F2F2F7] text-[#1C1C1E] border-black/5"
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            <span>{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>

                  {/* Materias / Cuadernos rápidos */}
                  {subjects.length > 0 && (
                    <div className="space-y-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#8E8E93]">
                        Tus Materias
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {subjects.map((sub) => (
                          <Link
                            key={sub.id}
                            href={`/subjects/${sub.id}`}
                            className="min-h-[38px] px-3 rounded-xl bg-[#F2F2F7] border border-black/5 text-xs font-semibold text-[#1C1C1E] inline-flex items-center gap-1.5 max-w-full"
                          >
                            <span className="shrink-0">{sub.emoji}</span>
                            <span className="truncate">{sub.name}</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Preferencias y Cuenta */}
                  <div className="space-y-2.5 pt-2 border-t border-black/5">
                    <ThemeToggle variant="pill" />

                    <div className="flex items-center gap-2">
                      {onOpenAISettings && (
                        <button
                          type="button"
                          onClick={() => {
                            setMoreOpen(false);
                            onOpenAISettings();
                          }}
                          className="flex-1 min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-xs font-semibold text-[#1C1C1E] inline-flex items-center justify-center gap-2"
                        >
                          <Settings className="w-4 h-4 text-[#636366]" />
                          <span>Gemini y MCP</span>
                        </button>
                      )}
                      {user && onLogout && (
                        <button
                          type="button"
                          onClick={() => {
                            setMoreOpen(false);
                            onLogout();
                          }}
                          className="min-h-[44px] px-4 rounded-2xl bg-[#FF3B30]/10 text-[#D70015] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <LogOut className="w-4 h-4" />
                          <span>Salir</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="px-5 py-3 flex items-center justify-between gap-2 border-b border-black/5">
                  <div>
                    <h2 className="text-base font-bold text-[#1C1C1E]">
                      Personalizar barra ({draftIds.length}/{MAX_PINNED_MOBILE_TABS})
                    </h2>
                    <p className="text-[11px] text-[#636366]">
                      Elige tus 4 accesos más usados. «Más» queda fija al final.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDraftIds([...DEFAULT_PINNED_MOBILE_TABS])}
                    className="min-h-[36px] px-2.5 rounded-xl bg-[#F2F2F7] text-[#636366] text-xs font-semibold inline-flex items-center gap-1"
                    title="Restaurar orden predeterminado"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restaurar</span>
                  </button>
                </div>

                <div className="p-5 space-y-5 overflow-y-auto">
                  {/* Fijadas en barra */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#8E8E93]">
                      En tu barra inferior
                    </span>
                    {draftIds.length === 0 ? (
                      <p className="text-xs text-[#636366] p-3 rounded-2xl bg-[#F2F2F7]">
                        Toca 4 secciones abajo para fijarlas en tu barra.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {draftIds.map((id, idx) => {
                          const item = getMobileNavItemById(id);
                          const Icon = ICON_BY_ID[id];
                          return (
                            <div
                              key={id}
                              className="p-2.5 rounded-2xl bg-[#F2F2F7] border border-black/5 flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-6 h-6 rounded-full bg-[#007AFF] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                                  {idx + 1}
                                </span>
                                <Icon className="w-4 h-4 text-[#1C1C1E] shrink-0" />
                                <span className="text-xs font-bold text-[#1C1C1E] truncate">
                                  {item.label}
                                </span>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() =>
                                    setDraftIds((d) => moveDraftPinnedTab(d, id, "up"))
                                  }
                                  aria-label={`Subir ${item.label}`}
                                  className="min-w-[34px] min-h-[34px] rounded-xl bg-white border border-black/5 text-[#1C1C1E] inline-flex items-center justify-center disabled:opacity-30"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === draftIds.length - 1}
                                  onClick={() =>
                                    setDraftIds((d) => moveDraftPinnedTab(d, id, "down"))
                                  }
                                  aria-label={`Bajar ${item.label}`}
                                  className="min-w-[34px] min-h-[34px] rounded-xl bg-white border border-black/5 text-[#1C1C1E] inline-flex items-center justify-center disabled:opacity-30"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraftIds((d) => toggleDraftPinnedTab(d, id))
                                  }
                                  data-testid={`toggle-pin-${id}`}
                                  aria-label={`Quitar ${item.label}`}
                                  className="min-w-[34px] min-h-[34px] rounded-xl bg-[#FF3B30]/10 text-[#D70015] inline-flex items-center justify-center"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Disponibles para agregar */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#8E8E93]">
                      Disponibles en «Más»
                    </span>
                    <div className="space-y-2">
                      {unpinnedDraftItems.map((item) => {
                        const Icon = ICON_BY_ID[item.id];
                        const full = draftIds.length >= MAX_PINNED_MOBILE_TABS;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={full}
                            onClick={() =>
                              setDraftIds((d) => toggleDraftPinnedTab(d, item.id))
                            }
                            data-testid={`toggle-pin-${item.id}`}
                            className="w-full p-3 rounded-2xl bg-[#F2F2F7] border border-black/5 flex items-center justify-between gap-2 text-left disabled:opacity-50"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Icon className="w-4 h-4 text-[#007AFF] shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#1C1C1E] truncate">
                                  {item.label}
                                </p>
                                <p className="text-[11px] text-[#636366] truncate">
                                  {item.description}
                                </p>
                              </div>
                            </div>
                            <span className="min-h-[32px] px-2.5 rounded-xl bg-[#007AFF]/10 text-[#007AFF] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                              <Plus className="w-3.5 h-3.5" />
                              <span>Fijar</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="px-5 py-3.5 border-t border-black/5 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsCustomizing(false)}
                    className="min-h-[44px] px-4 rounded-2xl bg-[#F2F2F7] text-xs font-semibold text-[#3A3A3C]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={draftIds.length !== MAX_PINNED_MOBILE_TABS}
                    onClick={handleSaveCustomTabs}
                    data-testid="save-mobile-tabs-btn"
                    className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Check className="w-4 h-4" />
                    <span>Guardar barra</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
