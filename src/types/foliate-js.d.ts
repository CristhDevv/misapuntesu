declare module "foliate-js/overlayer.js" {
  export class Overlayer {
    static highlight(rects: DOMRectList | DOMRect[], options?: { color?: string }): SVGElement;
    static underline(rects: DOMRectList | DOMRect[], options?: { color?: string }): SVGElement;
    static outline(rects: DOMRectList | DOMRect[], options?: { color?: string }): SVGElement;
  }
}

declare module "foliate-js/view.js" {
  export interface FoliateTOCItem {
    label: string;
    href: string;
    subitems?: FoliateTOCItem[];
  }

  export interface FoliateBook {
    metadata?: {
      title?: string | Record<string, string>;
      author?: string | { name?: string } | Array<string | { name?: string }>;
      language?: string | string[];
    };
    toc?: FoliateTOCItem[];
    sections?: Array<{ id?: string; linear?: string; cfi?: string }>;
    dir?: "ltr" | "rtl";
    getCover?: () => Promise<Blob | null>;
    destroy?: () => void;
  }

  export interface FoliateViewElement extends HTMLElement {
    book: FoliateBook;
    renderer: {
      setStyles?: (css: string) => void;
      getContents?: () => Array<{ doc: Document; index: number; overlayer?: unknown }>;
      setAttribute?: (name: string, value: string) => void;
      removeAttribute?: (name: string) => void;
    };
    open: (book: unknown) => Promise<void>;
    init: (opts: { lastLocation?: string; showTextStart?: boolean }) => Promise<void>;
    goTo: (target: string | number | { index: number }) => Promise<unknown>;
    goToFraction: (frac: number) => Promise<void>;
    prev: (distance?: number) => Promise<void>;
    next: (distance?: number) => Promise<void>;
    goLeft: () => Promise<void>;
    goRight: () => Promise<void>;
    addAnnotation: (
      annotation: { value: string; color?: string; note?: string },
      remove?: boolean
    ) => Promise<unknown>;
    deleteAnnotation: (annotation: { value: string }) => Promise<unknown>;
    getCFI: (index: number, range: Range) => string;
    search: (opts: { query: string; matchCase?: boolean; index?: number }) => AsyncGenerator<
      | { label?: string; subitems?: Array<{ cfi: string; excerpt: unknown }> }
      | { cfi: string; excerpt: unknown }
      | "done",
      void,
      unknown
    >;
    clearSearch: () => void;
    close?: () => void;
  }

  export function makeBook(file: File | Blob | string): Promise<FoliateBook>;
}

declare module "foliate-js/overlayer.js" {
  export class Overlayer {
    static highlight(
      rects: DOMRectList | DOMRect[],
      options?: { color?: string }
    ): SVGElement;
  }
}
