// ============================================================================
// NAVEGACIÓN MÓVIL PERSONALIZABLE (4 PESTAÑAS FIJADAS + "MÁS" CON HOJA iOS)
// ============================================================================

export const MOBILE_NAV_STORAGE_KEY = "misapuntesu_mobile_tabs";
export const MAX_PINNED_MOBILE_TABS = 4;

export type MobileNavItemId =
  | "today"
  | "dosis"
  | "subjects"
  | "sessions"
  | "flashcards"
  | "books"
  | "schedule"
  | "grades";

export interface MobileNavItemMeta {
  id: MobileNavItemId;
  href: string;
  label: string;
  description: string;
}

export const ALL_MOBILE_NAV_ITEMS: readonly MobileNavItemMeta[] = [
  {
    id: "today",
    href: "/",
    label: "Hoy",
    description: "Resumen del día y entregas",
  },
  {
    id: "dosis",
    href: "/dosis",
    label: "Dosis Diaria",
    description: "3 conceptos clave al día",
  },
  {
    id: "subjects",
    href: "/subjects",
    label: "Materias",
    description: "Cuadernos y apuntes",
  },
  {
    id: "sessions",
    href: "/sessions",
    label: "Sesiones",
    description: "Clases transcritas y temas",
  },
  {
    id: "flashcards",
    href: "/flashcards",
    label: "Flashcards",
    description: "Tarjetas pastel y mazos",
  },
  {
    id: "books",
    href: "/books",
    label: "Libros",
    description: "Biblioteca y lector",
  },
  {
    id: "schedule",
    href: "/schedule",
    label: "Horario",
    description: "Clases y hábitos semanales",
  },
  {
    id: "grades",
    href: "/grades",
    label: "Promedio",
    description: "Cortes y simulador de notas",
  },
] as const;

export const DEFAULT_PINNED_MOBILE_TABS: readonly MobileNavItemId[] = [
  "today",
  "subjects",
  "books",
  "schedule",
];

const VALID_MOBILE_NAV_IDS = new Set<string>(ALL_MOBILE_NAV_ITEMS.map((item) => item.id));

export function isValidMobileNavId(value: unknown): value is MobileNavItemId {
  return typeof value === "string" && VALID_MOBILE_NAV_IDS.has(value);
}

export function getMobileNavItemById(id: MobileNavItemId): MobileNavItemMeta {
  return ALL_MOBILE_NAV_ITEMS.find((item) => item.id === id) || ALL_MOBILE_NAV_ITEMS[0];
}

export function normalizePinnedMobileTabs(raw: unknown): MobileNavItemId[] {
  const unique: MobileNavItemId[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (isValidMobileNavId(entry) && !unique.includes(entry)) {
        unique.push(entry);
        if (unique.length >= MAX_PINNED_MOBILE_TABS) break;
      }
    }
  }

  for (const fallbackId of DEFAULT_PINNED_MOBILE_TABS) {
    if (unique.length >= MAX_PINNED_MOBILE_TABS) break;
    if (!unique.includes(fallbackId)) {
      unique.push(fallbackId);
    }
  }

  for (const item of ALL_MOBILE_NAV_ITEMS) {
    if (unique.length >= MAX_PINNED_MOBILE_TABS) break;
    if (!unique.includes(item.id)) {
      unique.push(item.id);
    }
  }

  return unique.slice(0, MAX_PINNED_MOBILE_TABS);
}

export function getOverflowMobileNavItems(
  pinned: readonly MobileNavItemId[]
): MobileNavItemMeta[] {
  const pinnedSet = new Set(pinned);
  return ALL_MOBILE_NAV_ITEMS.filter((item) => !pinnedSet.has(item.id));
}

export function isMobileNavItemActive(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function toggleDraftPinnedTab(
  draft: readonly MobileNavItemId[],
  id: MobileNavItemId
): MobileNavItemId[] {
  if (draft.includes(id)) {
    return draft.filter((item) => item !== id);
  }
  if (draft.length >= MAX_PINNED_MOBILE_TABS) {
    return [...draft];
  }
  return [...draft, id];
}

export function moveDraftPinnedTab(
  draft: readonly MobileNavItemId[],
  id: MobileNavItemId,
  direction: "up" | "down"
): MobileNavItemId[] {
  const idx = draft.indexOf(id);
  if (idx === -1) return [...draft];
  const targetIdx = direction === "up" ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= draft.length) return [...draft];
  const next = [...draft];
  [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
  return next;
}
