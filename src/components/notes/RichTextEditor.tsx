"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useEditor, useEditorState, EditorContent, Editor } from "@tiptap/react";
import { Extension } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import { TextStyle } from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import FontFamily from "@tiptap/extension-font-family";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import Placeholder from "@tiptap/extension-placeholder";
import {
  Undo2,
  Redo2,
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  ListOrdered,
  IndentIncrease,
  IndentDecrease,
  Quote,
  Minus,
  Link2,
  Image as ImageIcon,
  Table as TableIcon,
  Highlighter,
  Palette,
  Trash2,
  Plus,
  RemoveFormatting,
  Unlink,
  ChevronDown,
  SpellCheck,
} from "lucide-react";
import {
  normalizeInlineLatexSymbols,
  plainTextOrMarkdownToHtml,
  sanitizeRichHtml,
} from "@/lib/rich-text";
import {
  AUTOCORRECT_CHANGED_EVENT,
  addIgnoredAutocorrectWord,
  autocorrectSpanishWord,
  readAutocorrectEnabled,
  readIgnoredAutocorrectWords,
  writeAutocorrectEnabled,
} from "@/lib/spanish-autocorrect";

// Extensión de tamaño de fuente sobre TextStyle
const FontSizeExtension = Extension.create({
  name: "fontSize",
  addOptions() {
    return { types: ["textStyle"] };
  },
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (element) => element.style.fontSize || null,
            renderHTML: (attributes) => {
              if (!attributes.fontSize) return {};
              return { style: `font-size: ${attributes.fontSize}` };
            },
          },
        },
      },
    ];
  },
});

// Extensión de sangría para párrafos y encabezados
const IndentExtension = Extension.create({
  name: "indent",
  addOptions() {
    return {
      types: ["paragraph", "heading"],
      minLevel: 0,
      maxLevel: 6,
    };
  },
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element) => {
              const data = element.getAttribute("data-indent");
              if (data) return parseInt(data, 10) || 0;
              const ml = element.style.marginLeft;
              if (ml && ml.endsWith("rem")) {
                return Math.min(6, Math.max(0, Math.round(parseFloat(ml) / 1.5)));
              }
              return 0;
            },
            renderHTML: (attributes) => {
              const level = Number(attributes.indent || 0);
              if (level <= 0) return {};
              return {
                "data-indent": String(level),
                style: `margin-left: ${level * 1.5}rem`,
              };
            },
          },
        },
      },
    ];
  },
});

const FONT_FAMILIES = [
  { label: "Predeterminada", value: "" },
  { label: "Inter / Moderna", value: "Inter, system-ui, sans-serif" },
  { label: "Serif Editorial", value: "Georgia, Cambria, serif" },
  { label: "Monoespaciada", value: "ui-monospace, SFMono-Regular, Menlo, monospace" },
  { label: "Manuscrita", value: "'Segoe Print', 'Comic Sans MS', cursive" },
];

const FONT_SIZES = ["12px", "14px", "15px", "16px", "18px", "20px", "24px", "28px", "32px"];

const TEXT_COLORS = [
  "#1C1C1E",
  "#636366",
  "#007AFF",
  "#5856D6",
  "#AF52DE",
  "#FF2D55",
  "#FF3B30",
  "#FF9500",
  "#34C759",
  "#00875A",
];

const HIGHLIGHT_COLORS = [
  "#FEF08A",
  "#FED7AA",
  "#FECACA",
  "#BBF7D0",
  "#BFDBFE",
  "#E9D5FF",
  "#FBCFE8",
  "#E5E5EA",
];

export interface RichTextEditorHandle {
  insertWikiLink: (title: string) => void;
}

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeightClass?: string;
  onWikiTrigger?: (query: string | null) => void;
  editorRefOut?: React.MutableRefObject<RichTextEditorHandle | null>;
}

export function RichTextEditor({
  value,
  onChange,
  placeholder = "Escribe tus apuntes aquí...",
  minHeightClass = "min-h-[420px] sm:min-h-[520px]",
  onWikiTrigger,
  editorRefOut,
}: RichTextEditorProps) {
  const [activePopover, setActivePopover] = useState<
    "color" | "highlight" | "link" | "image" | null
  >(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [customTextColor, setCustomTextColor] = useState("#007AFF");
  const [customHighlightColor, setCustomHighlightColor] = useState("#FEF08A");
  const [linkUrl, setLinkUrl] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [, setToolbarTick] = useState(0);
  const handleToolbarSync = useCallback(() => {
    setToolbarTick((t) => (t + 1) % 10000);
  }, []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastEmittedRef = useRef<string>("");
  const [autocorrectEnabled, setAutocorrectEnabled] = useState(true);
  const [autocorrectFeedback, setAutocorrectFeedback] = useState<{
    original: string;
    corrected: string;
    from: number;
    to: number;
  } | null>(null);
  const autocorrectEnabledRef = useRef(true);
  const ignoredWordsRef = useRef<Set<string>>(new Set());
  const isApplyingAutocorrectRef = useRef(false);
  const lastCorrectionRef = useRef<{
    original: string;
    corrected: string;
    from: number;
    to: number;
  } | null>(null);

  useEffect(() => {
    const syncPrefs = () => {
      const en = readAutocorrectEnabled();
      autocorrectEnabledRef.current = en;
      setAutocorrectEnabled(en);
      ignoredWordsRef.current = readIgnoredAutocorrectWords();
    };
    syncPrefs();
    window.addEventListener(AUTOCORRECT_CHANGED_EVENT, syncPrefs);
    window.addEventListener("storage", syncPrefs);
    return () => {
      window.removeEventListener(AUTOCORRECT_CHANGED_EVENT, syncPrefs);
      window.removeEventListener("storage", syncPrefs);
    };
  }, []);

  const toggleAutocorrect = () => {
    const next = !autocorrectEnabledRef.current;
    autocorrectEnabledRef.current = next;
    setAutocorrectEnabled(next);
    lastCorrectionRef.current = null;
    setAutocorrectFeedback(null);
    writeAutocorrectEnabled(next);
  };

  const initialHtml = plainTextOrMarkdownToHtml(value);

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Underline,
      TextStyle,
      Color,
      FontFamily,
      FontSizeExtension,
      IndentExtension,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: {
          rel: "noopener noreferrer nofollow",
          target: "_blank",
        },
      }),
      Image.configure({
        allowBase64: true,
        inline: false,
      }),
      Table.configure({
        resizable: true,
      }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({
        placeholder,
      }),
    ],
    content: initialHtml,
    editorProps: {
      attributes: {
        class: `tiptap-editor-content ${minHeightClass} focus:outline-none`,
        lang: "es-CO",
        spellcheck: "true",
      },
      transformPastedText: (text) => normalizeInlineLatexSymbols(text),
      transformPastedHTML: (html) => normalizeInlineLatexSymbols(html),
      handleTextInput: (view, from, to, text) => {
        if (!autocorrectEnabledRef.current || from !== to || !/^[\s.,;:!?)\]]$/.test(text)) {
          lastCorrectionRef.current = null;
          setAutocorrectFeedback(null);
          return false;
        }

        const $from = view.state.doc.resolve(from);
        if (
          $from.parent.type.name === "codeBlock" ||
          Boolean(view.state.schema.marks.code?.isInSet($from.marks()))
        ) {
          return false;
        }

        const blockStart = $from.start();
        const textInBlock = view.state.doc.textBetween(blockStart, from, "\n", "\0");
        const match = textInBlock.match(/([a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]+)$/);
        if (!match) {
          lastCorrectionRef.current = null;
          setAutocorrectFeedback(null);
          return false;
        }

        const word = match[1];
        const wordFrom = from - word.length;
        const textBeforeWord = textInBlock.slice(0, textInBlock.length - word.length);
        const corrected = autocorrectSpanishWord(word, {
          textBeforeWord,
          ignoredWords: ignoredWordsRef.current,
          capitalizeSentence: true,
        });

        if (!corrected || corrected === word) {
          lastCorrectionRef.current = null;
          setAutocorrectFeedback(null);
          return false;
        }

        const activeMarks = $from.marks();
        const replacementNode = view.state.schema.text(`${corrected}${text}`, activeMarks);
        const tr = view.state.tr.replaceWith(wordFrom, to, replacementNode);
        tr.setSelection(TextSelection.create(tr.doc, wordFrom + corrected.length + text.length));
        if (view.state.storedMarks) {
          tr.setStoredMarks(view.state.storedMarks);
        }

        isApplyingAutocorrectRef.current = true;
        try {
          view.dispatch(tr);
        } finally {
          isApplyingAutocorrectRef.current = false;
        }

        const record = {
          original: word,
          corrected,
          from: wordFrom,
          to: wordFrom + corrected.length,
        };
        lastCorrectionRef.current = record;
        setAutocorrectFeedback(record);
        return true;
      },
      handleDOMEvents: {
        blur: (view) => {
          if (!autocorrectEnabledRef.current || isApplyingAutocorrectRef.current) {
            return false;
          }
          const { from, to } = view.state.selection;
          if (from !== to) return false;

          const $from = view.state.doc.resolve(from);
          if (
            $from.parent.type.name === "codeBlock" ||
            Boolean(view.state.schema.marks.code?.isInSet($from.marks()))
          ) {
            return false;
          }

          const blockStart = $from.start();
          const textInBlock = view.state.doc.textBetween(blockStart, from, "\n", "\0");
          const match = textInBlock.match(/([a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]+)$/);
          if (!match) return false;

          const word = match[1];
          const wordFrom = from - word.length;
          if (wordFrom < blockStart) return false;
          if (view.state.doc.textBetween(wordFrom, from, "\n", "\0") !== word) return false;

          const textBeforeWord = textInBlock.slice(0, textInBlock.length - word.length);
          const corrected = autocorrectSpanishWord(word, {
            textBeforeWord,
            ignoredWords: ignoredWordsRef.current,
            capitalizeSentence: true,
          });
          if (!corrected || corrected === word) return false;

          const marks = view.state.doc.resolve(from).marks();
          const tr = view.state.tr.replaceWith(
            wordFrom,
            from,
            view.state.schema.text(corrected, marks)
          );
          tr.setSelection(TextSelection.create(tr.doc, wordFrom + corrected.length));

          isApplyingAutocorrectRef.current = true;
          try {
            view.dispatch(tr);
          } finally {
            isApplyingAutocorrectRef.current = false;
          }

          const record = {
            original: word,
            corrected,
            from: wordFrom,
            to: wordFrom + corrected.length,
          };
          lastCorrectionRef.current = record;
          setAutocorrectFeedback(record);
          return false;
        },
      },
      handleKeyDown: (view, event) => {
        if (
          event.key === "Backspace" &&
          lastCorrectionRef.current &&
          autocorrectEnabledRef.current
        ) {
          const { from, to } = view.state.selection;
          const last = lastCorrectionRef.current;
          if (from === to && from === last.to + 1) {
            const currentWord = view.state.doc.textBetween(last.from, last.to, "\n");
            if (currentWord === last.corrected) {
              event.preventDefault();
              ignoredWordsRef.current = addIgnoredAutocorrectWord(last.original);
              lastCorrectionRef.current = null;
              setAutocorrectFeedback(null);
              const marks = view.state.doc.resolve(last.to).marks();
              const tr = view.state.tr.replaceWith(
                last.from,
                last.to,
                view.state.schema.text(last.original, marks)
              );
              tr.setSelection(TextSelection.create(tr.doc, last.from + last.original.length + 1));
              isApplyingAutocorrectRef.current = true;
              try {
                view.dispatch(tr);
              } finally {
                isApplyingAutocorrectRef.current = false;
              }
              return true;
            }
          }
        }

        if (
          event.key === "Enter" &&
          !event.shiftKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !event.isComposing &&
          autocorrectEnabledRef.current
        ) {
          const { from, to } = view.state.selection;
          if (from === to) {
            const $from = view.state.doc.resolve(from);
            if (
              $from.parent.type.name !== "codeBlock" &&
              !view.state.schema.marks.code?.isInSet($from.marks())
            ) {
              const blockStart = $from.start();
              const textInBlock = view.state.doc.textBetween(blockStart, from, "\n", "\0");
              const match = textInBlock.match(/([a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]+)$/);
              if (match) {
                const word = match[1];
                const wordFrom = from - word.length;
                const textBeforeWord = textInBlock.slice(0, textInBlock.length - word.length);
                const corrected = autocorrectSpanishWord(word, {
                  textBeforeWord,
                  ignoredWords: ignoredWordsRef.current,
                  capitalizeSentence: true,
                });
                if (corrected && corrected !== word) {
                  const marks = $from.marks();
                  const tr = view.state.tr.replaceWith(
                    wordFrom,
                    from,
                    view.state.schema.text(corrected, marks)
                  );
                  isApplyingAutocorrectRef.current = true;
                  try {
                    view.dispatch(tr);
                  } finally {
                    isApplyingAutocorrectRef.current = false;
                  }
                }
              }
            }
          }
        }

        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      if (
        autocorrectEnabledRef.current &&
        !isApplyingAutocorrectRef.current &&
        ed.state.selection.empty &&
        !ed.isActive("codeBlock") &&
        !ed.isActive("code")
      ) {
        const { $from } = ed.state.selection;
        const blockStart = $from.start();
        const textInBlock = ed.state.doc.textBetween(blockStart, $from.pos, "\n", "\0");
        const lastChar = textInBlock.slice(-1);
        if (textInBlock.length >= 2 && /^[\s.,;:!?)\]]$/.test(lastChar)) {
          const prefix = textInBlock.slice(0, -1);
          const match = prefix.match(/([a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]+)$/);
          if (match) {
            const word = match[1];
            const wordTo = $from.pos - 1;
            const wordFrom = wordTo - word.length;
            if (
              wordFrom >= blockStart &&
              ed.state.doc.textBetween(wordFrom, wordTo, "\n", "\0") === word
            ) {
              const textBeforeWord = prefix.slice(0, prefix.length - word.length);
              const corrected = autocorrectSpanishWord(word, {
                textBeforeWord,
                ignoredWords: ignoredWordsRef.current,
                capitalizeSentence: true,
              });
              if (corrected && corrected !== word) {
                const storedMarks = ed.state.storedMarks;
                const marks = ed.state.doc.resolve(wordTo).marks();
                const tr = ed.state.tr.replaceWith(
                  wordFrom,
                  wordTo,
                  ed.state.schema.text(corrected, marks)
                );
                tr.setSelection(TextSelection.create(tr.doc, wordFrom + corrected.length + 1));
                if (storedMarks) {
                  tr.setStoredMarks(storedMarks);
                }
                const record = {
                  original: word,
                  corrected,
                  from: wordFrom,
                  to: wordFrom + corrected.length,
                };
                lastCorrectionRef.current = record;
                setAutocorrectFeedback(record);

                isApplyingAutocorrectRef.current = true;
                try {
                  ed.view.dispatch(tr);
                } finally {
                  isApplyingAutocorrectRef.current = false;
                }
                return;
              }
            }
          }
        }
      }

      const cleanHtml = sanitizeRichHtml(ed.getHTML());
      lastEmittedRef.current = cleanHtml;
      onChange(cleanHtml);

      if (onWikiTrigger) {
        const { from } = ed.state.selection;
        const textBefore = ed.state.doc.textBetween(Math.max(0, from - 60), from, "\n");
        const match = textBefore.match(/\[\[([^[\]\n]*)$/);
        onWikiTrigger(match ? match[1] : null);
      }
    },
  });

  // Exponer inserción de wiki-links al componente padre
  useEffect(() => {
    if (!editorRefOut) return;
    editorRefOut.current = {
      insertWikiLink: (title: string) => {
        if (!editor) return;
        const { from } = editor.state.selection;
        const textBefore = editor.state.doc.textBetween(Math.max(0, from - 60), from, "\n");
        const match = textBefore.match(/\[\[([^[\]\n]*)$/);
        if (match) {
          const deleteFrom = from - match[0].length;
          editor
            .chain()
            .focus()
            .deleteRange({ from: deleteFrom, to: from })
            .insertContent(`[[${title}]] `)
            .run();
        } else {
          editor.chain().focus().insertContent(`[[${title}]] `).run();
        }
      },
    };
  }, [editor, editorRefOut]);

  // Sincronizar cambios externos (por ejemplo al recuperar borrador o estructurar con IA)
  useEffect(() => {
    if (!editor) return;
    const incomingHtml = plainTextOrMarkdownToHtml(value);
    if (incomingHtml === lastEmittedRef.current) return;
    if (editor.getHTML() !== incomingHtml) {
      lastEmittedRef.current = incomingHtml;
      editor.commands.setContent(incomingHtml, { emitUpdate: false });
    }
  }, [value, editor]);

  // Mantener selección continua cuando el usuario arrastra rápido fuera del borde del editor (ej. sobre el sidebar)
  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;
    let isDragging = false;

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button === 0) {
        isDragging = true;
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging || (e.buttons & 1) !== 1) return;
      const rect = dom.getBoundingClientRect();
      const outsideHorizontal = e.clientX < rect.left + 2 || e.clientX > rect.right - 2;
      const outsideVertical = e.clientY < rect.top + 2 || e.clientY > rect.bottom - 2;
      if (!outsideHorizontal && !outsideVertical) return;

      const clampedX = Math.max(rect.left + 2, Math.min(rect.right - 2, e.clientX));
      const clampedY = Math.max(rect.top + 2, Math.min(rect.bottom - 2, e.clientY));
      const coords = editor.view.posAtCoords({ left: clampedX, top: clampedY });
      if (!coords) return;

      const { anchor } = editor.state.selection;
      if (coords.pos !== editor.state.selection.head) {
        const nextSel = TextSelection.create(editor.state.doc, anchor, coords.pos);
        editor.view.dispatch(editor.state.tr.setSelection(nextSel));
      }
    };

    const handleMouseUp = () => {
      isDragging = false;
    };

    dom.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      dom.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [editor]);

  if (!editor) {
    return (
      <div
        className={`${minHeightClass} rounded-2xl bg-[#F2F2F7]/50 animate-pulse border border-black/5`}
      />
    );
  }

  const adjustIndent = (delta: 1 | -1) => {
    if (delta === 1 && editor.isActive("listItem")) {
      editor.chain().focus().sinkListItem("listItem").run();
      return;
    }
    if (delta === -1 && editor.isActive("listItem")) {
      editor.chain().focus().liftListItem("listItem").run();
      return;
    }
    const typeName = editor.isActive("heading") ? "heading" : "paragraph";
    const current = Number(editor.getAttributes(typeName).indent || 0);
    const next = Math.min(6, Math.max(0, current + delta));
    editor.chain().focus().updateAttributes(typeName, { indent: next }).run();
  };

  const currentHeadingValue = editor.isActive("heading", { level: 1 })
    ? "h1"
    : editor.isActive("heading", { level: 2 })
    ? "h2"
    : editor.isActive("heading", { level: 3 })
    ? "h3"
    : "p";

  const currentFontFamily = String(editor.getAttributes("textStyle").fontFamily || "");
  const currentFontSize = String(editor.getAttributes("textStyle").fontSize || "15px");

  const handleApplyLink = () => {
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      editor.chain().focus().unsetLink().run();
    } else {
      const normalized =
        /^(https?:\/\/|mailto:|\/|#)/i.test(trimmed) ? trimmed : `https://${trimmed}`;
      editor.chain().focus().extendMarkRange("link").setLink({ href: normalized }).run();
    }
    setLinkUrl("");
    setActivePopover(null);
  };

  const handleInsertImageUrl = () => {
    const trimmed = imageUrl.trim();
    if (!trimmed) return;
    const normalized = /^(https?:\/\/|\/|data:image\/)/i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    editor.chain().focus().setImage({ src: normalized }).run();
    setImageUrl("");
    setActivePopover(null);
  };

  const handleUploadImageFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|gif|webp)$/i.test(file.type)) {
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        editor.chain().focus().setImage({ src: reader.result, alt: file.name }).run();
        setActivePopover(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const toolBtn = (active: boolean) =>
    `p-1.5 rounded-lg text-xs transition-all shrink-0 inline-flex items-center justify-center min-w-[34px] min-h-[38px] md:min-w-[30px] md:min-h-[30px] ${
      active
        ? "bg-[#007AFF] text-white shadow-2xs"
        : "text-[#3A3A3C] hover:bg-black/5 hover:text-[#1C1C1E]"
    }`;

  const keepSelection = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  return (
    <div className="space-y-3">
      {/* Barra adaptable por grupos (0% scroll horizontal en escritorio y móvil) */}
      <div className="sticky top-[3.75rem] md:top-2 z-20 bg-[#F9F9FB]/95 backdrop-blur-xl border border-black/10 rounded-2xl p-2 shadow-xs space-y-1.5">
        {/* MÓVIL (< md): Fila esencial compacta + botón Más */}
        <div className="flex md:hidden items-center justify-between gap-1">
          <div className="flex items-center gap-0.5 min-w-0">
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().undo().run()}
              disabled={!editor.can().undo()}
              className={`${toolBtn(false)} disabled:opacity-35`}
              title="Deshacer"
              aria-label="Deshacer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().redo().run()}
              disabled={!editor.can().redo()}
              className={`${toolBtn(false)} disabled:opacity-35`}
              title="Rehacer"
              aria-label="Rehacer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <select
              aria-label="Estilo de texto"
              value={currentHeadingValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "p") editor.chain().focus().setParagraph().run();
                else if (v === "h1") editor.chain().focus().toggleHeading({ level: 1 }).run();
                else if (v === "h2") editor.chain().focus().toggleHeading({ level: 2 }).run();
                else if (v === "h3") editor.chain().focus().toggleHeading({ level: 3 }).run();
              }}
              className="h-[30px] px-1.5 rounded-lg bg-white border border-black/10 text-[11px] font-semibold text-[#1C1C1E] focus:outline-hidden max-w-[68px]"
            >
              <option value="p">Normal</option>
              <option value="h1">H1</option>
              <option value="h2">H2</option>
              <option value="h3">H3</option>
            </select>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().toggleBold().run()}
              className={toolBtn(editor.isActive("bold"))}
              title="Negrita (Ctrl+B)"
              aria-label="Negrita"
              aria-pressed={editor.isActive("bold")}
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().toggleItalic().run()}
              className={toolBtn(editor.isActive("italic"))}
              title="Cursiva (Ctrl+I)"
              aria-label="Cursiva"
              aria-pressed={editor.isActive("italic")}
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().toggleUnderline().run()}
              className={toolBtn(editor.isActive("underline"))}
              title="Subrayado (Ctrl+U)"
              aria-label="Subrayado"
              aria-pressed={editor.isActive("underline")}
            >
              <UnderlineIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onMouseDown={keepSelection}
            onClick={() => setMobileMoreOpen((prev) => !prev)}
            className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-0.5 shrink-0 ${
              mobileMoreOpen ? "bg-[#007AFF] text-white" : "bg-white border border-black/10 text-[#1C1C1E]"
            }`}
            aria-label="Más herramientas"
          >
            <span>Más</span>
            <ChevronDown className={`w-3 h-3 transition-transform ${mobileMoreOpen ? "rotate-180" : ""}`} />
          </button>
        </div>

        {/* MÓVIL (< md): Panel desplegable ordenado sin scroll horizontal */}
        {mobileMoreOpen && (
          <div className="flex md:hidden flex-wrap items-center gap-1 pt-1.5 border-t border-black/5">
            <select
              aria-label="Tipografía móvil"
              value={currentFontFamily}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) editor.chain().focus().unsetFontFamily().run();
                else editor.chain().focus().setFontFamily(val).run();
              }}
              className="h-[30px] px-2 rounded-lg bg-white border border-black/10 text-xs font-medium text-[#1C1C1E] max-w-[125px]"
            >
              {FONT_FAMILIES.map((f) => (
                <option key={f.label} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Tamaño móvil"
              value={FONT_SIZES.includes(currentFontSize) ? currentFontSize : "15px"}
              onChange={(e) => {
                const currentAttrs = editor.getAttributes("textStyle");
                editor
                  .chain()
                  .focus()
                  .setMark("textStyle", { ...currentAttrs, fontSize: e.target.value })
                  .run();
              }}
              className="h-[30px] px-1.5 rounded-lg bg-white border border-black/10 text-xs font-medium text-[#1C1C1E]"
            >
              {FONT_SIZES.map((sz) => (
                <option key={sz} value={sz}>
                  {sz.replace("px", "")}
                </option>
              ))}
            </select>
            <button type="button" onMouseDown={keepSelection} onClick={() => editor.chain().focus().toggleStrike().run()} className={toolBtn(editor.isActive("strike"))} title="Tachado"><Strikethrough className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => setActivePopover(activePopover === "color" ? null : "color")} className={toolBtn(activePopover === "color" || Boolean(editor.getAttributes("textStyle").color))} title="Color de texto"><Palette className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => setActivePopover(activePopover === "highlight" ? null : "highlight")} className={toolBtn(activePopover === "highlight" || editor.isActive("highlight"))} title="Resaltado"><Highlighter className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => editor.chain().focus().setTextAlign("left").run()} className={toolBtn(editor.isActive({ textAlign: "left" }))} title="Izquierda"><AlignLeft className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => editor.chain().focus().setTextAlign("center").run()} className={toolBtn(editor.isActive({ textAlign: "center" }))} title="Centrar"><AlignCenter className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => editor.chain().focus().setTextAlign("right").run()} className={toolBtn(editor.isActive({ textAlign: "right" }))} title="Derecha"><AlignRight className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => editor.chain().focus().setTextAlign("justify").run()} className={toolBtn(editor.isActive({ textAlign: "justify" }))} title="Justificar"><AlignJustify className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => editor.chain().focus().toggleBulletList().run()} className={toolBtn(editor.isActive("bulletList"))} title="Lista con viñetas"><List className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => editor.chain().focus().toggleOrderedList().run()} className={toolBtn(editor.isActive("orderedList"))} title="Lista numerada"><ListOrdered className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => adjustIndent(-1)} className={toolBtn(false)} title="Disminuir sangría"><IndentDecrease className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => adjustIndent(1)} className={toolBtn(false)} title="Aumentar sangría"><IndentIncrease className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => editor.chain().focus().toggleBlockquote().run()} className={toolBtn(editor.isActive("blockquote"))} title="Cita"><Quote className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => editor.chain().focus().setHorizontalRule().run()} className={toolBtn(false)} title="Separador"><Minus className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => { setLinkUrl(String(editor.getAttributes("link").href || "")); setActivePopover(activePopover === "link" ? null : "link"); }} className={toolBtn(activePopover === "link" || editor.isActive("link"))} title="Enlace"><Link2 className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => setActivePopover(activePopover === "image" ? null : "image")} className={toolBtn(activePopover === "image")} title="Imagen"><ImageIcon className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} className={toolBtn(editor.isActive("table"))} title="Tabla"><TableIcon className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()} className={toolBtn(false)} title="Limpiar formato"><RemoveFormatting className="w-3.5 h-3.5" /></button>
            <button type="button" onMouseDown={keepSelection} onClick={toggleAutocorrect} className={toolBtn(autocorrectEnabled)} title={autocorrectEnabled ? "Autocorrector español activado" : "Autocorrector español desactivado"} aria-pressed={autocorrectEnabled} aria-label="Autocorrector español"><SpellCheck className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {/* ESCRITORIO (>= md): 2 grupos ordenados sin scroll horizontal */}
        <div className="hidden md:flex flex-col gap-1.5">
          {/* Fila 1: Historial, Estilo, Tipografía, Tamaño, Formato y Colores */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().undo().run()}
              disabled={!editor.can().undo()}
              className={`${toolBtn(false)} disabled:opacity-35`}
              title="Deshacer (Ctrl+Z)"
              aria-label="Deshacer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().redo().run()}
              disabled={!editor.can().redo()}
              className={`${toolBtn(false)} disabled:opacity-35`}
              title="Rehacer (Ctrl+Y)"
              aria-label="Rehacer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-5 bg-black/10 mx-0.5 shrink-0" />

            <select
              aria-label="Estilo de texto"
              title="Encabezados y párrafo"
              value={currentHeadingValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "p") editor.chain().focus().setParagraph().run();
                else if (v === "h1") editor.chain().focus().toggleHeading({ level: 1 }).run();
                else if (v === "h2") editor.chain().focus().toggleHeading({ level: 2 }).run();
                else if (v === "h3") editor.chain().focus().toggleHeading({ level: 3 }).run();
              }}
              className="h-[30px] px-2 rounded-lg bg-white border border-black/10 text-xs font-semibold text-[#1C1C1E] focus:outline-hidden shrink-0"
            >
              <option value="p">Normal</option>
              <option value="h1">Título H1</option>
              <option value="h2">Subtítulo H2</option>
              <option value="h3">Sección H3</option>
            </select>

            <select
              aria-label="Tipografía"
              title="Familia tipográfica"
              value={currentFontFamily}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) editor.chain().focus().unsetFontFamily().run();
                else editor.chain().focus().setFontFamily(val).run();
              }}
              className="h-[30px] px-2 rounded-lg bg-white border border-black/10 text-xs font-medium text-[#1C1C1E] focus:outline-hidden shrink-0 max-w-[140px]"
            >
              {FONT_FAMILIES.map((f) => (
                <option key={f.label} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Tamaño de fuente"
              title="Tamaño de fuente"
              value={FONT_SIZES.includes(currentFontSize) ? currentFontSize : "15px"}
              onChange={(e) => {
                const currentAttrs = editor.getAttributes("textStyle");
                editor
                  .chain()
                  .focus()
                  .setMark("textStyle", { ...currentAttrs, fontSize: e.target.value })
                  .run();
              }}
              className="h-[30px] px-1.5 rounded-lg bg-white border border-black/10 text-xs font-medium text-[#1C1C1E] focus:outline-hidden shrink-0"
            >
              {FONT_SIZES.map((sz) => (
                <option key={sz} value={sz}>
                  {sz.replace("px", "")}
                </option>
              ))}
            </select>

            <span className="w-px h-5 bg-black/10 mx-0.5 shrink-0" />

            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().toggleBold().run()}
              className={toolBtn(editor.isActive("bold"))}
              title="Negrita (Ctrl+B)"
              aria-label="Negrita"
              aria-pressed={editor.isActive("bold")}
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().toggleItalic().run()}
              className={toolBtn(editor.isActive("italic"))}
              title="Cursiva (Ctrl+I)"
              aria-label="Cursiva"
              aria-pressed={editor.isActive("italic")}
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().toggleUnderline().run()}
              className={toolBtn(editor.isActive("underline"))}
              title="Subrayado (Ctrl+U)"
              aria-label="Subrayado"
              aria-pressed={editor.isActive("underline")}
            >
              <UnderlineIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().toggleStrike().run()}
              className={toolBtn(editor.isActive("strike"))}
              title="Tachado (Ctrl+Shift+S)"
              aria-label="Tachado"
              aria-pressed={editor.isActive("strike")}
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-5 bg-black/10 mx-0.5 shrink-0" />

            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => setActivePopover(activePopover === "color" ? null : "color")}
              className={toolBtn(activePopover === "color" || Boolean(editor.getAttributes("textStyle").color))}
              title="Color de texto"
              aria-label="Color de texto"
            >
              <Palette className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => setActivePopover(activePopover === "highlight" ? null : "highlight")}
              className={toolBtn(activePopover === "highlight" || editor.isActive("highlight"))}
              title="Color de resaltado"
              aria-label="Color de resaltado"
            >
              <Highlighter className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
              className={toolBtn(false)}
              title="Limpiar formato"
              aria-label="Limpiar formato"
            >
              <RemoveFormatting className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Fila 2: Alineación, Listas, Sangría y Elementos */}
          <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-black/5">
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().setTextAlign("left").run()}
              className={toolBtn(editor.isActive({ textAlign: "left" }))}
              title="Alinear a la izquierda"
              aria-label="Alinear a la izquierda"
            >
              <AlignLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().setTextAlign("center").run()}
              className={toolBtn(editor.isActive({ textAlign: "center" }))}
              title="Centrar"
              aria-label="Centrar"
            >
              <AlignCenter className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().setTextAlign("right").run()}
              className={toolBtn(editor.isActive({ textAlign: "right" }))}
              title="Alinear a la derecha"
              aria-label="Alinear a la derecha"
            >
              <AlignRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().setTextAlign("justify").run()}
              className={toolBtn(editor.isActive({ textAlign: "justify" }))}
              title="Justificar"
              aria-label="Justificar"
            >
              <AlignJustify className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-5 bg-black/10 mx-0.5 shrink-0" />

            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().toggleBulletList().run()}
              className={toolBtn(editor.isActive("bulletList"))}
              title="Lista con viñetas"
              aria-label="Lista con viñetas"
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().toggleOrderedList().run()}
              className={toolBtn(editor.isActive("orderedList"))}
              title="Lista numerada"
              aria-label="Lista numerada"
            >
              <ListOrdered className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => adjustIndent(-1)}
              className={toolBtn(false)}
              title="Disminuir sangría"
              aria-label="Disminuir sangría"
            >
              <IndentDecrease className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => adjustIndent(1)}
              className={toolBtn(false)}
              title="Aumentar sangría"
              aria-label="Aumentar sangría"
            >
              <IndentIncrease className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-5 bg-black/10 mx-0.5 shrink-0" />

            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().toggleBlockquote().run()}
              className={toolBtn(editor.isActive("blockquote"))}
              title="Bloque de cita"
              aria-label="Bloque de cita"
            >
              <Quote className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => editor.chain().focus().setHorizontalRule().run()}
              className={toolBtn(false)}
              title="Separador horizontal"
              aria-label="Separador horizontal"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => {
                setLinkUrl(String(editor.getAttributes("link").href || ""));
                setActivePopover(activePopover === "link" ? null : "link");
              }}
              className={toolBtn(activePopover === "link" || editor.isActive("link"))}
              title="Insertar enlace"
              aria-label="Insertar enlace"
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() => setActivePopover(activePopover === "image" ? null : "image")}
              className={toolBtn(activePopover === "image")}
              title="Insertar imagen"
              aria-label="Insertar imagen"
            >
              <ImageIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={keepSelection}
              onClick={() =>
                editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
              }
              className={toolBtn(editor.isActive("table"))}
              title="Insertar tabla (3x3)"
              aria-label="Insertar tabla"
            >
              <TableIcon className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-5 bg-black/10 mx-0.5 shrink-0" />

            <button
              type="button"
              data-testid="autocorrect-toggle"
              onMouseDown={keepSelection}
              onClick={toggleAutocorrect}
              aria-pressed={autocorrectEnabled}
              title={
                autocorrectEnabled
                  ? "Autocorrector español activado (clic para pausar)"
                  : "Autocorrector español desactivado (clic para activar)"
              }
              aria-label="Autocorrector en español"
              className={`px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 min-h-[30px] transition-all shrink-0 ${
                autocorrectEnabled
                  ? "bg-[#007AFF]/12 text-[#007AFF]"
                  : "text-[#8E8E93] hover:bg-black/5 hover:text-[#1C1C1E]"
              }`}
            >
              <SpellCheck className="w-3.5 h-3.5" />
              <span>Autocorrector</span>
            </button>
          </div>
        </div>

        {/* Micro-aviso discreto para deshacer o ignorar la última autocorrección */}
        {autocorrectFeedback && (
          <div
            data-testid="autocorrect-undo-bar"
            className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white border border-black/10 text-[11px] text-[#3A3A3C]"
          >
            <span className="truncate">
              Corregido: &ldquo;{autocorrectFeedback.original}&rdquo; →{" "}
              <strong className="text-[#1C1C1E]">{autocorrectFeedback.corrected}</strong>
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="autocorrect-undo-btn"
                onMouseDown={keepSelection}
                onClick={() => {
                  const last = autocorrectFeedback;
                  const textNow = editor.state.doc.textBetween(last.from, last.to, "\n");
                  if (textNow === last.corrected) {
                    editor.view.dispatch(
                      editor.state.tr.insertText(last.original, last.from, last.to)
                    );
                  }
                  ignoredWordsRef.current = addIgnoredAutocorrectWord(last.original);
                  lastCorrectionRef.current = null;
                  setAutocorrectFeedback(null);
                  editor.commands.focus();
                }}
                className="px-2 py-0.5 rounded-lg bg-[#F2F2F7] hover:bg-black/10 font-semibold text-[#007AFF]"
              >
                Deshacer
              </button>
              <button
                type="button"
                onMouseDown={keepSelection}
                onClick={() => {
                  ignoredWordsRef.current = addIgnoredAutocorrectWord(
                    autocorrectFeedback.original
                  );
                  lastCorrectionRef.current = null;
                  setAutocorrectFeedback(null);
                }}
                className="px-2 py-0.5 rounded-lg bg-[#F2F2F7] hover:bg-black/10 font-medium text-[#636366]"
              >
                Ignorar
              </button>
            </div>
          </div>
        )}

        {/* Sub-barra contextual de Popovers (Color, Resaltado, Enlace, Imagen) */}
        {activePopover === "color" && (
          <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 bg-white rounded-xl border border-black/10 text-xs">
            <span className="font-semibold text-[#8E8E93] mr-1">Texto:</span>
            {TEXT_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => {
                  editor.chain().focus().setColor(hex).run();
                  setActivePopover(null);
                }}
                className="w-5 h-5 rounded-full border border-black/15 transition-transform hover:scale-110"
                style={{ backgroundColor: hex }}
                title={`Color ${hex}`}
                aria-label={`Color ${hex}`}
              />
            ))}
            <label className="inline-flex items-center gap-1 ml-1 px-2 py-0.5 rounded-lg bg-[#F2F2F7] cursor-pointer">
              <span className="text-[11px] font-medium">Personalizado</span>
              <input
                type="color"
                value={customTextColor}
                onChange={(e) => {
                  setCustomTextColor(e.target.value);
                  editor.chain().focus().setColor(e.target.value).run();
                }}
                className="w-5 h-5 border-none bg-transparent cursor-pointer"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                editor.chain().focus().unsetColor().run();
                setActivePopover(null);
              }}
              className="ml-auto text-[11px] font-semibold text-[#8E8E93] hover:text-[#1C1C1E]"
            >
              Restablecer
            </button>
          </div>
        )}

        {activePopover === "highlight" && (
          <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 bg-white rounded-xl border border-black/10 text-xs">
            <span className="font-semibold text-[#8E8E93] mr-1">Resaltado:</span>
            {HIGHLIGHT_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => {
                  editor.chain().focus().toggleHighlight({ color: hex }).run();
                  setActivePopover(null);
                }}
                className="w-5 h-5 rounded-full border border-black/15 transition-transform hover:scale-110"
                style={{ backgroundColor: hex }}
                title={`Resaltar ${hex}`}
                aria-label={`Resaltar ${hex}`}
              />
            ))}
            <label className="inline-flex items-center gap-1 ml-1 px-2 py-0.5 rounded-lg bg-[#F2F2F7] cursor-pointer">
              <span className="text-[11px] font-medium">Personalizado</span>
              <input
                type="color"
                value={customHighlightColor}
                onChange={(e) => {
                  setCustomHighlightColor(e.target.value);
                  editor.chain().focus().setHighlight({ color: e.target.value }).run();
                }}
                className="w-5 h-5 border-none bg-transparent cursor-pointer"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                editor.chain().focus().unsetHighlight().run();
                setActivePopover(null);
              }}
              className="ml-auto text-[11px] font-semibold text-[#8E8E93] hover:text-[#1C1C1E]"
            >
              Quitar resaltado
            </button>
          </div>
        )}

        {activePopover === "link" && (
          <div className="flex flex-wrap items-center gap-2 px-2 py-1.5 bg-white rounded-xl border border-black/10 text-xs">
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleApplyLink();
                }
              }}
              placeholder="https://ejemplo.com"
              className="w-full sm:flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#F2F2F7] text-xs text-[#1C1C1E] focus:outline-hidden"
            />
            <button
              type="button"
              onClick={handleApplyLink}
              className="px-3 py-1.5 rounded-lg bg-[#007AFF] text-white font-semibold"
            >
              Aplicar
            </button>
            {editor.isActive("link") && (
              <button
                type="button"
                onClick={() => {
                  editor.chain().focus().unsetLink().run();
                  setActivePopover(null);
                }}
                className="p-1.5 rounded-lg text-red-500 hover:bg-red-50"
                title="Quitar enlace"
              >
                <Unlink className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {activePopover === "image" && (
          <div className="flex flex-wrap items-center gap-2 px-2 py-1.5 bg-white rounded-xl border border-black/10 text-xs">
            <input
              type="url"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleInsertImageUrl();
                }
              }}
              placeholder="Pega la URL de la imagen (https://...)"
              className="w-full sm:flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#F2F2F7] text-xs text-[#1C1C1E] focus:outline-hidden"
            />
            <button
              type="button"
              onClick={handleInsertImageUrl}
              className="px-3 py-1.5 rounded-lg bg-[#007AFF] text-white font-semibold"
            >
              Insertar URL
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg bg-[#F2F2F7] hover:bg-black/5 text-[#1C1C1E] font-semibold"
            >
              Subir archivo
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handleUploadImageFile}
              className="hidden"
            />
          </div>
        )}

        {/* Sub-barra contextual cuando el cursor está dentro de una Tabla */}
        {editor.isActive("table") && (
          <div className="flex flex-wrap items-center gap-1.5 px-2 py-1 bg-blue-50/80 rounded-xl border border-[#007AFF]/20 text-[11px] font-semibold text-[#1C1C1E]">
            <span className="text-[#007AFF] mr-1">Tabla:</span>
            <button
              type="button"
              onClick={() => editor.chain().focus().addRowAfter().run()}
              className="px-2 py-1 rounded-lg bg-white hover:bg-black/5 border border-black/10 inline-flex items-center gap-1"
            >
              <Plus className="w-3 h-3" /> Fila
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteRow().run()}
              className="px-2 py-1 rounded-lg bg-white hover:bg-black/5 border border-black/10"
            >
              - Fila
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().addColumnAfter().run()}
              className="px-2 py-1 rounded-lg bg-white hover:bg-black/5 border border-black/10 inline-flex items-center gap-1"
            >
              <Plus className="w-3 h-3" /> Columna
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteColumn().run()}
              className="px-2 py-1 rounded-lg bg-white hover:bg-black/5 border border-black/10"
            >
              - Columna
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteTable().run()}
              className="ml-auto px-2 py-1 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 inline-flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" /> Eliminar tabla
            </button>
          </div>
        )}
      </div>

      {/* Área Editable */}
      <EditorContent editor={editor} />
      <ToolbarStateBridge editor={editor} onSync={handleToolbarSync} />
    </div>
  );
}

function ToolbarStateBridge({ editor, onSync }: { editor: Editor; onSync: () => void }) {
  const snapshot = useEditorState({
    editor,
    selector: (ctx) => ({
      bold: ctx.editor.isActive("bold"),
      italic: ctx.editor.isActive("italic"),
      underline: ctx.editor.isActive("underline"),
      strike: ctx.editor.isActive("strike"),
      h1: ctx.editor.isActive("heading", { level: 1 }),
      h2: ctx.editor.isActive("heading", { level: 2 }),
      h3: ctx.editor.isActive("heading", { level: 3 }),
      fontFamily: String(ctx.editor.getAttributes("textStyle").fontFamily || ""),
      fontSize: String(ctx.editor.getAttributes("textStyle").fontSize || ""),
      color: String(ctx.editor.getAttributes("textStyle").color || ""),
      highlight: ctx.editor.isActive("highlight"),
      alignLeft: ctx.editor.isActive({ textAlign: "left" }),
      alignCenter: ctx.editor.isActive({ textAlign: "center" }),
      alignRight: ctx.editor.isActive({ textAlign: "right" }),
      alignJustify: ctx.editor.isActive({ textAlign: "justify" }),
      bulletList: ctx.editor.isActive("bulletList"),
      orderedList: ctx.editor.isActive("orderedList"),
      blockquote: ctx.editor.isActive("blockquote"),
      link: ctx.editor.isActive("link"),
      table: ctx.editor.isActive("table"),
      canUndo: ctx.editor.can().undo(),
      canRedo: ctx.editor.can().redo(),
    }),
  });

  const serialized = JSON.stringify(snapshot);
  const prevRef = useRef(serialized);
  useEffect(() => {
    if (prevRef.current !== serialized) {
      prevRef.current = serialized;
      onSync();
    }
  }, [serialized, onSync]);

  return null;
}
