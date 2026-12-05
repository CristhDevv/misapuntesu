export type ShelfFinish = "gallery" | "oak" | "walnut";
export type ShelfGroupBy = "none" | "subject" | "status" | "collection";
export type LibraryViewMode = "shelf" | "spines" | "list";

export interface EditorialPalette {
  bg: string;
  bgSecondary: string;
  ink: string;
  accent: string;
  band: string;
}

const EDITORIAL_PALETTES: EditorialPalette[] = [
  {
    bg: "#1F2A44",
    bgSecondary: "#151D30",
    ink: "#F7F4EB",
    accent: "#D9B46F",
    band: "rgba(217, 180, 111, 0.25)",
  },
  {
    bg: "#26463B",
    bgSecondary: "#1B332A",
    ink: "#F4F1EA",
    accent: "#C8A96A",
    band: "rgba(200, 169, 106, 0.25)",
  },
  {
    bg: "#7A332D",
    bgSecondary: "#5A241F",
    ink: "#FAF3E8",
    accent: "#E5C384",
    band: "rgba(229, 195, 132, 0.25)",
  },
  {
    bg: "#2E3035",
    bgSecondary: "#1E2024",
    ink: "#F2F2F7",
    accent: "#8AB4F8",
    band: "rgba(138, 180, 248, 0.22)",
  },
  {
    bg: "#4A3548",
    bgSecondary: "#342433",
    ink: "#FBF5F3",
    accent: "#E6B89C",
    band: "rgba(230, 184, 156, 0.24)",
  },
  {
    bg: "#EAE3D2",
    bgSecondary: "#DDD2BB",
    ink: "#26211B",
    accent: "#9B6A3A",
    band: "rgba(155, 106, 58, 0.18)",
  },
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getDeterministicBookStyle(
  id: string,
  title: string,
  totalPages?: number | null,
  fileSizeBytes?: number | null
): {
  palette: EditorialPalette;
  spineHeightPx: number;
  spineWidthPx: number;
  pageEdgePx: number;
} {
  const hash = hashString(`${id}:${title}`);
  const palette = EDITORIAL_PALETTES[hash % EDITORIAL_PALETTES.length];
  const spineHeightPx = 198 + (hash % 36); // 198..233px

  const pages = totalPages && totalPages > 0 ? totalPages : null;
  const sizeMb = fileSizeBytes ? fileSizeBytes / (1024 * 1024) : 1;
  const weight = pages ? Math.min(1, pages / 650) : Math.min(1, sizeMb / 18);

  const spineWidthPx = Math.round(38 + weight * 18); // 38..56px
  const pageEdgePx = Math.round(6 + weight * 6); // 6..12px

  return { palette, spineHeightPx, spineWidthPx, pageEdgePx };
}

export interface ShelfGroup<T> {
  key: string;
  label: string;
  emoji?: string;
  books: T[];
}

export function groupBooksForShelves<
  T extends {
    status: string;
    collectionName: string | null;
    subject: { id: string; name: string; emoji: string } | null;
  },
>(books: T[], groupBy: ShelfGroupBy): ShelfGroup<T>[] {
  if (groupBy === "none") {
    return [{ key: "all", label: "Toda tu estantería", books }];
  }

  const map = new Map<string, ShelfGroup<T>>();

  for (const book of books) {
    let key = "other";
    let label = "Sin clasificar";
    let emoji: string | undefined;

    if (groupBy === "subject") {
      if (book.subject) {
        key = book.subject.id;
        label = book.subject.name;
        emoji = book.subject.emoji;
      } else {
        key = "no-subject";
        label = "Lectura libre";
        emoji = "📚";
      }
    } else if (groupBy === "status") {
      if (book.status === "READING") {
        key = "READING";
        label = "Leyendo ahora";
        emoji = "📖";
      } else if (book.status === "UNREAD") {
        key = "UNREAD";
        label = "Por leer";
        emoji = "🔖";
      } else {
        key = "FINISHED";
        label = "Terminados";
        emoji = "✅";
      }
    } else if (groupBy === "collection") {
      const col = book.collectionName?.trim();
      key = col || "general";
      label = col || "Estantería general";
      emoji = "🗂️";
    }

    const existing = map.get(key);
    if (existing) {
      existing.books.push(book);
    } else {
      map.set(key, { key, label, emoji, books: [book] });
    }
  }

  return Array.from(map.values());
}

export function chunkBooksIntoShelves<T>(books: T[], perShelf: number): T[][] {
  const safeSize = Math.max(1, perShelf);
  const rows: T[][] = [];
  for (let i = 0; i < books.length; i += safeSize) {
    rows.push(books.slice(i, i + safeSize));
  }
  return rows;
}
