"use client";

import type { BookFormat } from "@/lib/validations";

export interface ExtractedBookMetadata {
  title: string;
  author: string | null;
  format: BookFormat;
  totalPages: number | null;
  fileHash: string;
  coverDataUrl: string | null;
}

const EXTENSION_TO_FORMAT: Record<string, BookFormat> = {
  pdf: "PDF",
  epub: "EPUB",
  mobi: "MOBI",
  azw3: "AZW3",
  azw: "AZW3",
  fb2: "FB2",
  cbz: "CBZ",
  docx: "DOCX",
  md: "MD",
  markdown: "MD",
  txt: "TXT",
  html: "HTML",
  htm: "HTML",
};

export function detectBookFormat(fileName: string): BookFormat | null {
  const ext = fileName.split(".").pop()?.toLowerCase() || "";
  return EXTENSION_TO_FORMAT[ext] || null;
}

function cleanFileTitle(fileName: string): string {
  return fileName
    .replace(/\.[^/.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function computeSha256(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) return "";
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function resizeImageBlobToDataUrl(
  blob: Blob,
  maxWidth = 280
): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, maxWidth / bitmap.width);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.78);
  } catch {
    return null;
  }
}

async function extractPdfMetadata(
  buffer: ArrayBuffer,
  fallbackTitle: string
): Promise<{
  title: string;
  author: string | null;
  totalPages: number | null;
  coverDataUrl: string | null;
}> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages || null;

  let title = fallbackTitle;
  let author: string | null = null;

  try {
    const meta = await pdf.getMetadata();
    const info = meta?.info as Record<string, unknown> | undefined;
    if (info?.Title && typeof info.Title === "string" && info.Title.trim()) {
      title = info.Title.trim();
    }
    if (info?.Author && typeof info.Author === "string" && info.Author.trim()) {
      author = info.Author.trim();
    }
  } catch {
    // Ignore metadata parse errors
  }

  let coverDataUrl: string | null = null;
  try {
    const page = await pdf.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.min(1.5, 280 / Math.max(1, baseViewport.width));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext("2d");
    if (ctx) {
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      coverDataUrl = canvas.toDataURL("image/jpeg", 0.78);
    }
  } catch {
    // Ignore cover render failure
  }

  await (pdf as unknown as { destroy?: () => Promise<void> }).destroy?.();
  return { title, author, totalPages, coverDataUrl };
}

async function extractFoliateMetadata(
  file: File,
  fallbackTitle: string
): Promise<{
  title: string;
  author: string | null;
  totalPages: number | null;
  coverDataUrl: string | null;
}> {
  try {
    const { makeBook } = await import("foliate-js/view.js");
    const book = await makeBook(file);
    const metaTitle =
      typeof book.metadata?.title === "string"
        ? book.metadata.title
        : book.metadata?.title?.en || book.metadata?.title?.es || "";
    const metaAuthor =
      typeof book.metadata?.author === "string"
        ? book.metadata.author
        : Array.isArray(book.metadata?.author)
        ? book.metadata.author
            .map((a: unknown) => (typeof a === "string" ? a : (a as { name?: string })?.name))
            .filter(Boolean)
            .join(", ")
        : (book.metadata?.author as { name?: string } | undefined)?.name || null;

    let coverDataUrl: string | null = null;
    if (typeof book.getCover === "function") {
      try {
        const coverBlob = await book.getCover();
        if (coverBlob instanceof Blob) {
          coverDataUrl = await resizeImageBlobToDataUrl(coverBlob);
        }
      } catch {
        // Ignore cover error
      }
    }

    const totalPages = Array.isArray(book.sections) ? book.sections.length : null;
    book.destroy?.();

    return {
      title: metaTitle?.trim() || fallbackTitle,
      author: metaAuthor?.trim() || null,
      totalPages,
      coverDataUrl,
    };
  } catch {
    return {
      title: fallbackTitle,
      author: null,
      totalPages: null,
      coverDataUrl: null,
    };
  }
}

export async function extractBookMetadata(
  file: File
): Promise<ExtractedBookMetadata> {
  const format = detectBookFormat(file.name);
  if (!format) {
    throw new Error(
      `Formato no soportado (${file.name}). Usa PDF, EPUB, MOBI, AZW3, FB2, CBZ, DOCX, MD, TXT o HTML.`
    );
  }

  const fallbackTitle = cleanFileTitle(file.name) || file.name;
  const buffer = await file.arrayBuffer();
  const fileHash = await computeSha256(buffer);

  if (format === "PDF") {
    const pdfMeta = await extractPdfMetadata(buffer, fallbackTitle);
    return { ...pdfMeta, format, fileHash };
  }

  if (
    format === "EPUB" ||
    format === "MOBI" ||
    format === "AZW3" ||
    format === "FB2" ||
    format === "CBZ"
  ) {
    const foliateMeta = await extractFoliateMetadata(file, fallbackTitle);
    return { ...foliateMeta, format, fileHash };
  }

  // DOCX / MD / TXT / HTML
  let totalPages: number | null = 1;
  try {
    if (format === "DOCX") {
      const mammoth = await import("mammoth");
      const result = await mammoth.extractRawText({ arrayBuffer: buffer });
      totalPages = Math.max(1, Math.ceil((result.value || "").length / 2200));
    } else {
      const text = new TextDecoder().decode(buffer);
      totalPages = Math.max(1, Math.ceil(text.length / 2200));
    }
  } catch {
    totalPages = 1;
  }

  return {
    title: fallbackTitle,
    author: null,
    format,
    totalPages,
    fileHash,
    coverDataUrl: null,
  };
}
