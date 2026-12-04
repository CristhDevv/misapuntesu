"use client";

import { openDB, type IDBPDatabase } from "idb";

const DB_NAME = "misapuntesu-books";
const DB_VERSION = 1;
const STORE_NAME = "files";

export const SUPABASE_MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB

export interface CachedBookFile {
  blob: Blob;
  fileName: string;
  mimeType: string;
  cachedAt: number;
}

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> | null {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return null;
  }
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      },
    });
  }
  return dbPromise;
}

export async function saveBookFileToCache(
  bookId: string,
  file: Blob | ArrayBuffer,
  fileName: string,
  mimeType = "application/octet-stream"
): Promise<void> {
  const db = getDb();
  if (!db) return;
  const conn = await db;
  const blob = file instanceof Blob ? file : new Blob([file], { type: mimeType });
  const record: CachedBookFile = {
    blob,
    fileName,
    mimeType: blob.type || mimeType,
    cachedAt: Date.now(),
  };
  await conn.put(STORE_NAME, record, bookId);
}

export async function getBookFileFromCache(
  bookId: string
): Promise<CachedBookFile | null> {
  const db = getDb();
  if (!db) return null;
  const conn = await db;
  const result = (await conn.get(STORE_NAME, bookId)) as CachedBookFile | undefined;
  return result || null;
}

export async function hasBookFileInCache(bookId: string): Promise<boolean> {
  const cached = await getBookFileFromCache(bookId);
  return Boolean(cached?.blob);
}

export async function deleteBookFileFromCache(bookId: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  const conn = await db;
  await conn.delete(STORE_NAME, bookId);
}

export async function resolveBookFileBlob(book: {
  id: string;
  fileName: string;
  storageMode: string;
  storagePath: string | null;
}): Promise<{ blob: Blob; source: "cache" | "cloud" }> {
  const cached = await getBookFileFromCache(book.id);
  if (cached?.blob) {
    return { blob: cached.blob, source: "cache" };
  }

  if (book.storageMode === "LOCAL_INDEXEDDB" || !book.storagePath) {
    throw new Error(
      "Este libro está guardado solo en el almacenamiento local de este dispositivo y no se encontró en la caché del navegador."
    );
  }

  const urlRes = await fetch(`/api/books/${encodeURIComponent(book.id)}/file-url`, {
    method: "GET",
    cache: "no-store",
  });

  if (!urlRes.ok) {
    const err = await urlRes.json().catch(() => ({}));
    throw new Error(err.error || "No se pudo obtener el enlace seguro del libro.");
  }

  const { signedUrl } = (await urlRes.json()) as { signedUrl?: string | null };
  if (!signedUrl) {
    throw new Error("El archivo no está disponible en la nube.");
  }

  const fileRes = await fetch(signedUrl);
  if (!fileRes.ok) {
    throw new Error("No se pudo descargar el archivo desde Supabase Storage.");
  }

  const blob = await fileRes.blob();
  await saveBookFileToCache(book.id, blob, book.fileName, blob.type);
  return { blob, source: "cloud" };
}
