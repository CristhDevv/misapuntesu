"use client";

import { useState, useEffect, useRef, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  Share2,
  Check,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Paperclip,
  ExternalLink,
  Sparkles,
  HelpCircle,
  Lightbulb,
  Brain,
  History,
  Columns2,
  Link2,
  Hash,
  X,
  Maximize2,
  Minimize2,
} from "lucide-react";
import {
  extractHashtags,
  extractWikiLinks,
  parseTagsJson,
} from "@/lib/note-links";
import { richHtmlToPlainText } from "@/lib/rich-text";
import { RichTextEditor, RichTextEditorHandle } from "./RichTextEditor";
import {
  ConceptTemplateFields,
  hasConceptTemplate,
  parseConceptTemplate,
  serializeConceptTemplate,
} from "@/lib/concept-template";
import {
  STUDY_METHODS,
  MASTERY_LEVELS,
  StudyMethodKey,
  MasteryLevelKey,
} from "@/lib/validations";
import {
  updateNotePageAction,
  updateNoteMasteryAction,
  structureCornellAction,
  evaluateFeynmanAction,
  saveRecallAttemptAction,
  createFlashcardAction,
  deleteNotePageAction,
} from "@/server/actions";
import { ShareNoteModal } from "./ShareNoteModal";
import { ConfirmModal } from "../ui/ConfirmModal";
import {
  SpacedFlashcard,
  SpacedOutcome,
  normalizeFlashcard,
  applySpacedRepetitionResult,
  getTodayIsoDate,
  isFlashcardDueToday,
} from "@/lib/spaced-repetition";

type Flashcard = SpacedFlashcard;

interface Attachment {
  id: string;
  title: string;
  url: string;
  type: string;
}

interface AdaptiveNotebookProps {
  note: {
    id: string;
    subjectId: string;
    title: string;
    studyMethod: string;
    masteryLevel: string;
    isFavorite: boolean;
    freeContent: string;
    cornellCues: string;
    cornellSummary: string;
    feynmanSimple: string;
    feynmanGaps: string;
    feynmanExample: string;
    flashcardsJson: string;
    attachmentsJson: string;
    tagsJson?: string;
    recallAttempts?: Array<{
      id: string;
      recalledText: string;
      outcome: string;
      createdAt: Date | string;
    }>;
    backlinks?: Array<{
      id: string;
      title: string;
      subjectId: string;
      subject: { id: string; name: string; emoji: string; color: string };
    }>;
    allUserNotes?: Array<{
      id: string;
      title: string;
      subjectId: string;
      subject: { id: string; name: string; emoji: string; color: string };
    }>;
    subject: {
      id: string;
      name: string;
      emoji: string;
      color: string;
    };
  };
  isSplitView?: boolean;
  allUserNotes?: Array<{
    id: string;
    title: string;
    subjectId: string;
    subject: { id: string; name: string; emoji: string; color: string };
  }>;
}

export function AdaptiveNotebookView({
  note,
  isSplitView = false,
  allUserNotes: allUserNotesProp,
}: AdaptiveNotebookProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // Estado del apunte
  const [title, setTitle] = useState(note.title);
  const [studyMethod, setStudyMethod] = useState<StudyMethodKey>(() => {
    const m = (note.studyMethod as StudyMethodKey) || "FREE";
    return m === "ACTIVE_RECALL" ? "FREE" : m;
  });
  const [masteryLevel, setMasteryLevel] = useState<MasteryLevelKey>(
    (note.masteryLevel as MasteryLevelKey) || "YELLOW_MEDIUM"
  );

  // Campos de contenido
  const [freeContent, setFreeContent] = useState(note.freeContent || "");
  const [cornellCues, setCornellCues] = useState(note.cornellCues || "");
  const [cornellSummary, setCornellSummary] = useState(note.cornellSummary || "");
  const [feynmanSimple, setFeynmanSimple] = useState(note.feynmanSimple || "");
  const [feynmanGaps, setFeynmanGaps] = useState(note.feynmanGaps || "");
  const [feynmanExample, setFeynmanExample] = useState(note.feynmanExample || "");

  // Flashcards y Enlaces
  const [flashcards, setFlashcards] = useState<Flashcard[]>(() => {
    try {
      const parsed = JSON.parse(note.flashcardsJson || "[]");
      return Array.isArray(parsed) ? parsed.map((c) => normalizeFlashcard(c)) : [];
    } catch {
      return [];
    }
  });

  const [attachments, setAttachments] = useState<Attachment[]>(() => {
    try {
      return JSON.parse(note.attachmentsJson || "[]");
    } catch {
      return [];
    }
  });

  // Etiquetas libres (#etiqueta) y autocompletado [[apunte]]
  const [tags, setTags] = useState<string[]>(() => parseTagsJson(note.tagsJson));
  const [isAddingTag, setIsAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState("");
  const [isConceptTemplate, setIsConceptTemplate] = useState<boolean>(() =>
    hasConceptTemplate(note.freeContent || "")
  );
  const [conceptFields, setConceptFields] = useState<ConceptTemplateFields>(() =>
    parseConceptTemplate(note.freeContent || "")
  );
  const [conceptCardCreated, setConceptCardCreated] = useState(false);
  const [wikiMenu, setWikiMenu] = useState<{
    field:
      | "freeContent"
      | "cornellCues"
      | "cornellSummary"
      | "feynmanSimple"
      | "feynmanGaps"
      | "feynmanExample";
    query: string;
    startIndex: number;
    endIndex: number;
  } | null>(null);

  const linkableNotes = (allUserNotesProp || note.allUserNotes || []).filter(
    (n) => n.id !== note.id
  );

  // Estado de autoguardado resiliente
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "offline_saved">("saved");
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Estado Modo "Recuerdo Activo" (Probarme)
  const [recallMode, setRecallMode] = useState<"idle" | "writing" | "comparing">("idle");
  const [recallText, setRecallText] = useState("");
  const [isSavingRecall, setIsSavingRecall] = useState(false);
  const [lastAttempt, setLastAttempt] = useState<{
    outcome: string;
    createdAt: Date | string;
  } | null>(() => note.recallAttempts?.[0] || null);

  // Helper para persistencia inmediata en LocalStorage ante apagón o caída de red
  const persistNoteDraft = (updatedFields: Record<string, unknown>, isSynced: boolean) => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(`note_draft_${note.id}`);
      const current = raw ? JSON.parse(raw) : {};
      const merged = {
        ...current,
        id: note.id,
        title,
        studyMethod,
        masteryLevel,
        freeContent,
        cornellCues,
        cornellSummary,
        feynmanSimple,
        feynmanGaps,
        feynmanExample,
        flashcards,
        attachments,
        ...updatedFields,
        updatedAt: Date.now(),
        synced: isSynced,
      };
      localStorage.setItem(`note_draft_${note.id}`, JSON.stringify(merged));
    } catch {
      // ignore
    }
  };

  // Restaurar borrador de LocalStorage si existe y tenía cambios pendientes
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`note_draft_${note.id}`);
      if (raw) {
        const draft = JSON.parse(raw);
        if (draft && draft.synced === false) {
          if (draft.title !== undefined) setTitle(draft.title);
          if (draft.freeContent !== undefined) setFreeContent(draft.freeContent);
          if (draft.cornellCues !== undefined) setCornellCues(draft.cornellCues);
          if (draft.cornellSummary !== undefined) setCornellSummary(draft.cornellSummary);
          if (draft.feynmanSimple !== undefined) setFeynmanSimple(draft.feynmanSimple);
          if (draft.feynmanGaps !== undefined) setFeynmanGaps(draft.feynmanGaps);
          if (draft.feynmanExample !== undefined) setFeynmanExample(draft.feynmanExample);
          if (Array.isArray(draft.flashcards)) setFlashcards(draft.flashcards);
          if (Array.isArray(draft.attachments)) setAttachments(draft.attachments);
        }
      }
    } catch {
      // ignore
    }
  }, [note.id]);

  // Sincronización automática al recuperar conexión
  useEffect(() => {
    const handleOnline = async () => {
      try {
        const raw = localStorage.getItem(`note_draft_${note.id}`);
        if (raw) {
          const draft = JSON.parse(raw);
          if (draft && draft.synced === false) {
            setSaveStatus("saving");
            const res = await updateNotePageAction(note.id, {
              title: draft.title,
              freeContent: draft.freeContent,
              cornellCues: draft.cornellCues,
              cornellSummary: draft.cornellSummary,
              feynmanSimple: draft.feynmanSimple,
              feynmanGaps: draft.feynmanGaps,
              feynmanExample: draft.feynmanExample,
              flashcardsJson: JSON.stringify(draft.flashcards || []),
              attachmentsJson: JSON.stringify(draft.attachments || []),
            });
            if (res.success) {
              setSaveStatus("saved");
              persistNoteDraft({}, true);
            }
          }
        }
      } catch {
        // ignore
      }
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [note.id]);

  // Modo "Recuerdo Activo" (Probarme)
  const handleOpenRecallTest = () => {
    try {
      const savedDraft = localStorage.getItem(`misapuntesu_recall_draft_${note.id}`);
      setRecallText(savedDraft || "");
    } catch {
      setRecallText("");
    }
    setRecallMode("writing");
  };

  const handleRecallTextChange = (val: string) => {
    setRecallText(val);
    try {
      localStorage.setItem(`misapuntesu_recall_draft_${note.id}`, val);
    } catch {
      // Ignore storage errors
    }
  };

  // Enlaces [[apunte]] y etiquetas #tag
  type NoteTextField =
    | "freeContent"
    | "cornellCues"
    | "cornellSummary"
    | "feynmanSimple"
    | "feynmanGaps"
    | "feynmanExample";

  const fieldValueMap: Record<NoteTextField, { value: string; setter: (v: string) => void }> = {
    freeContent: { value: freeContent, setter: setFreeContent },
    cornellCues: { value: cornellCues, setter: setCornellCues },
    cornellSummary: { value: cornellSummary, setter: setCornellSummary },
    feynmanSimple: { value: feynmanSimple, setter: setFeynmanSimple },
    feynmanGaps: { value: feynmanGaps, setter: setFeynmanGaps },
    feynmanExample: { value: feynmanExample, setter: setFeynmanExample },
  };

  const syncInlineTags = (updatedFieldValue: string, fieldName: NoteTextField) => {
    const mergedText = [
      fieldName === "freeContent" ? updatedFieldValue : freeContent,
      fieldName === "cornellCues" ? updatedFieldValue : cornellCues,
      fieldName === "cornellSummary" ? updatedFieldValue : cornellSummary,
      fieldName === "feynmanSimple" ? updatedFieldValue : feynmanSimple,
      fieldName === "feynmanGaps" ? updatedFieldValue : feynmanGaps,
      fieldName === "feynmanExample" ? updatedFieldValue : feynmanExample,
    ].join("\n");
    const inlineTags = extractHashtags(mergedText);
    if (inlineTags.length > 0) {
      setTags((prev) => Array.from(new Set([...prev, ...inlineTags])));
    }
  };

  const handleNoteTextChange = (
    field: NoteTextField,
    e: React.ChangeEvent<HTMLTextAreaElement>
  ) => {
    const val = e.target.value;
    const cursorPos = e.target.selectionStart ?? val.length;
    fieldValueMap[field].setter(val);
    syncInlineTags(val, field);
    triggerAutoSave({ [field]: val });

    const beforeCursor = val.slice(0, cursorPos);
    const match = /\[\[([^[\]\n]*)$/.exec(beforeCursor);
    if (match) {
      setWikiMenu({
        field,
        query: match[1],
        startIndex: match.index,
        endIndex: cursorPos,
      });
    } else if (wikiMenu?.field === field) {
      setWikiMenu(null);
    }
  };

  const richEditorRef = useRef<RichTextEditorHandle | null>(null);
  const handleRichContentChange = (html: string) => {
    setFreeContent(html);
    syncInlineTags(richHtmlToPlainText(html), "freeContent");
    triggerAutoSave({ freeContent: html });
  };

  const handleSelectWikiNote = (targetTitle: string) => {
    if (!wikiMenu) return;
    const { field, startIndex, endIndex } = wikiMenu;
    if (field === "freeContent" && !isConceptTemplate && richEditorRef.current) {
      richEditorRef.current.insertWikiLink(targetTitle);
      setWikiMenu(null);
      return;
    }
    const { value, setter } = fieldValueMap[field];
    const nextVal = `${value.slice(0, startIndex)}[[${targetTitle}]]${value.slice(endIndex)}`;
    setter(nextVal);
    triggerAutoSave({ [field]: nextVal });
    setWikiMenu(null);
  };

  const renderWikiAutocomplete = (field: NoteTextField) => {
    if (!wikiMenu || wikiMenu.field !== field) return null;
    const q = wikiMenu.query.trim().toLowerCase();
    const matches = linkableNotes
      .filter((n) => !q || n.title.toLowerCase().includes(q))
      .slice(0, 6);

    return (
      <div className="mt-2 p-2 rounded-2xl bg-white border border-black/10 shadow-lg space-y-1 z-20 animate-in fade-in duration-100">
        <div className="flex items-center justify-between px-2 py-1 text-[11px] font-semibold text-[#8E8E93]">
          <span>Vincular apunte ({matches.length})</span>
          <button
            type="button"
            onClick={() => setWikiMenu(null)}
            className="hover:text-[#1C1C1E]"
          >
            Cerrar
          </button>
        </div>
        {matches.length === 0 ? (
          <p className="px-2 py-1.5 text-xs text-[#8E8E93]">
            No hay apuntes que coincidan con &quot;{wikiMenu.query}&quot;.
          </p>
        ) : (
          matches.map((target) => (
            <button
              key={target.id}
              type="button"
              onClick={() => handleSelectWikiNote(target.title)}
              className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-[#F2F2F7] flex items-center justify-between gap-2 text-xs transition-colors"
            >
              <span className="font-semibold text-[#1C1C1E] truncate">[[{target.title}]]</span>
              <span className="text-[11px] text-[#8E8E93] shrink-0">
                {target.subject.emoji} {target.subject.name}
              </span>
            </button>
          ))
        )}
      </div>
    );
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTagInput.replace(/^#+/, "").trim().toLowerCase();
    if (!clean) return;
    const nextTags = Array.from(new Set([...tags, clean]));
    setTags(nextTags);
    setNewTagInput("");
    setIsAddingTag(false);
    triggerAutoSave({ tagsJson: JSON.stringify(nextTags) });
  };

  const handleRemoveTag = (tagToRemove: string) => {
    const nextTags = tags.filter((t) => t !== tagToRemove);
    setTags(nextTags);
    triggerAutoSave({ tagsJson: JSON.stringify(nextTags) });
  };

  const handleToggleConceptTemplate = (useTemplate: boolean) => {
    setIsConceptTemplate(useTemplate);
    if (useTemplate) {
      const parsed = hasConceptTemplate(freeContent)
        ? parseConceptTemplate(freeContent)
        : {
            ...conceptFields,
            whatIs: conceptFields.whatIs || freeContent.trim(),
          };
      setConceptFields(parsed);
      const serialized = serializeConceptTemplate(parsed);
      setFreeContent(serialized);
      triggerAutoSave({ freeContent: serialized });
    }
  };

  const handleConceptFieldChange = (
    field: keyof ConceptTemplateFields,
    value: string
  ) => {
    const next = { ...conceptFields, [field]: value };
    setConceptFields(next);
    const serialized = serializeConceptTemplate(next);
    setFreeContent(serialized);
    syncInlineTags(serialized, "freeContent");
    triggerAutoSave({ freeContent: serialized });
  };

  const handleConvertQuestionToCard = async () => {
    const q = conceptFields.reviewQuestion.trim();
    if (!q) return;
    const answerParts = [
      conceptFields.whatIs.trim(),
      conceptFields.ownExample.trim() ? `Ejemplo: ${conceptFields.ownExample.trim()}` : "",
    ].filter(Boolean);
    const answer = answerParts.join("\n") || "Revisa la definición en tu apunte.";

    const res = await createFlashcardAction({
      subjectId: note.subjectId,
      noteId: note.id,
      topic: title.trim() || undefined,
      question: q,
      answer,
    });

    if (res.success) {
      setConceptCardCreated(true);
      setTimeout(() => setConceptCardCreated(false), 3000);
      router.refresh();
    }
  };

  const outgoingWikiTitles = extractWikiLinks(
    [freeContent, cornellCues, cornellSummary, feynmanSimple, feynmanGaps, feynmanExample].join("\n")
  );
  const outgoingLinkedNotes = outgoingWikiTitles
    .map((wt) =>
      linkableNotes.find((n) => n.title.trim().toLowerCase() === wt.toLowerCase())
    )
    .filter((n): n is NonNullable<typeof n> => Boolean(n));

  const handleFinishRecallAttempt = async (outcome: "GOOD" | "REGULAR" | "BAD") => {
    if (isSavingRecall) return;
    setIsSavingRecall(true);

    const masteryMap: Record<"GOOD" | "REGULAR" | "BAD", MasteryLevelKey> = {
      GOOD: "GREEN_READY",
      REGULAR: "YELLOW_MEDIUM",
      BAD: "RED_HARD",
    };
    const nextMastery = masteryMap[outcome];
    const nowIso = new Date().toISOString();

    // Respaldo inmediato en localStorage
    try {
      const key = `misapuntesu_recall_history_${note.id}`;
      const prev = JSON.parse(localStorage.getItem(key) || "[]");
      prev.unshift({ outcome, recalledText: recallText, createdAt: nowIso });
      localStorage.setItem(key, JSON.stringify(prev.slice(0, 20)));
      localStorage.removeItem(`misapuntesu_recall_draft_${note.id}`);
    } catch {
      // Ignore storage errors
    }

    setMasteryLevel(nextMastery);
    setLastAttempt({ outcome, createdAt: nowIso });

    await saveRecallAttemptAction(note.id, recallText, outcome);
    setIsSavingRecall(false);
    setRecallMode("idle");
    setRecallText("");
    router.refresh();
  };

  const getOriginalNoteSections = () => {
    const sections: Array<{ label: string; text: string }> = [];
    const plainFree = richHtmlToPlainText(freeContent);
    if (plainFree) {
      sections.push({ label: "Apuntes", text: plainFree });
    }
    if (cornellCues.trim()) {
      sections.push({ label: "Ideas clave (Cornell)", text: cornellCues.trim() });
    }
    if (cornellSummary.trim()) {
      sections.push({ label: "Resumen", text: cornellSummary.trim() });
    }
    if (feynmanSimple.trim()) {
      sections.push({ label: "Explicación simple (Feynman)", text: feynmanSimple.trim() });
    }
    if (feynmanExample.trim()) {
      sections.push({ label: "Ejemplo / Analogía", text: feynmanExample.trim() });
    }
    if (flashcards.length > 0 && sections.length === 0) {
      sections.push({
        label: "Tarjetas Pregunta-Respuesta",
        text: flashcards.map((c) => `• ${c.question}\n  → ${c.answer}`).join("\n\n"),
      });
    }
    return sections;
  };

  const outcomeLabel = (outcome: string) => {
    if (outcome === "GOOD") return "Bien";
    if (outcome === "REGULAR") return "Regular";
    return "Mal";
  };

  const formatAttemptDate = (d: Date | string) => {
    try {
      return new Date(d).toLocaleDateString("es-ES", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    } catch {
      return "";
    }
  };

  // Estado de Active Recall (revelar respuestas)
  const [revealedCards, setRevealedCards] = useState<Record<string, boolean>>({});

  // Inputs para agregar flashcard rápida
  const [newQuestion, setNewQuestion] = useState("");
  const [newAnswer, setNewAnswer] = useState("");
  const [isAddingCard, setIsAddingCard] = useState(false);

  // Input para agregar enlace
  const [newAttachTitle, setNewAttachTitle] = useState("");
  const [newAttachUrl, setNewAttachUrl] = useState("");
  const [isAddingAttach, setIsAddingAttach] = useState(false);

  // Modal Compartir, Eliminar y Modo Enfoque
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [isConfirmDeleteNoteOpen, setIsConfirmDeleteNoteOpen] = useState(false);
  const [isDeletingNote, setIsDeletingNote] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);

  useEffect(() => {
    const handleFocusChanged = (e: Event) => {
      const custom = e as CustomEvent<boolean>;
      setIsFocusMode(Boolean(custom.detail));
    };
    window.addEventListener("misapuntesu:focus-mode-changed", handleFocusChanged);
    return () => window.removeEventListener("misapuntesu:focus-mode-changed", handleFocusChanged);
  }, []);

  const handleConfirmDeleteNote = async () => {
    if (isDeletingNote) return;
    setIsDeletingNote(true);
    const res = await deleteNotePageAction(note.id);
    setIsDeletingNote(false);
    if (res.success) {
      try {
        localStorage.removeItem(`note_draft_${note.id}`);
      } catch {}
      setIsConfirmDeleteNoteOpen(false);
      if (!isSplitView) {
        router.push(`/subjects/${note.subject.id}`);
      }
      router.refresh();
    }
  };

  // Gemini AI States
  const [isAiLoading, setIsAiLoading] = useState<string | null>(null);
  const [aiBannerMsg, setAiBannerMsg] = useState<string | null>(null);
  const [feynmanFeedback, setFeynmanFeedback] = useState<{
    feedbackWell: string;
    feedbackErrors: string;
    analogySuggestion: string;
  } | null>(null);

  const handleStructureCornell = async () => {
    if (isAiLoading !== null) return;
    setIsAiLoading("cornell");
    setAiBannerMsg(null);
    try {
      const res = await structureCornellAction(note.id);
      if (res.success) {
        setCornellCues(res.data.cornellCues);
        setCornellSummary(res.data.cornellSummary);
        setStudyMethod("CORNELL");
        setAiBannerMsg("✨ ¡Apunte estructurado en Preguntas Clave y Resumen Cornell!");
        router.refresh();
      } else {
        setAiBannerMsg(`⚠️ ${res.error || "No se pudo estructurar el método Cornell"}`);
      }
    } catch (err: unknown) {
      setAiBannerMsg(
        `⚠️ ${(err as Error)?.message || "Error de conexión al estructurar con Gemini."}`
      );
    } finally {
      setIsAiLoading(null);
    }
  };

  const handleEvaluateFeynman = async () => {
    if (isAiLoading !== null) return;
    setIsAiLoading("feynman");
    setAiBannerMsg(null);
    try {
      const res = await evaluateFeynmanAction(note.id);
      if (res.success) {
        setFeynmanFeedback(res.data);
        setStudyMethod("FEYNMAN");
      } else {
        setAiBannerMsg(`⚠️ ${res.error || "No se pudo evaluar con la técnica Feynman"}`);
      }
    } catch (err: unknown) {
      setAiBannerMsg(
        `⚠️ ${(err as Error)?.message || "Error de conexión al evaluar con Gemini."}`
      );
    } finally {
      setIsAiLoading(null);
    }
  };

  // Debounced auto-save resiliente con contingencia offline y sincronización
  const triggerAutoSave = (updatedFields: Record<string, unknown>) => {
    setSaveStatus("saving");
    persistNoteDraft(updatedFields, false);

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

    saveTimerRef.current = setTimeout(async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setSaveStatus("offline_saved");
        persistNoteDraft(updatedFields, false);
        return;
      }

      try {
        const res = await updateNotePageAction(note.id, updatedFields);
        if (res.success) {
          setSaveStatus("saved");
          persistNoteDraft(updatedFields, true);
        } else {
          setSaveStatus("offline_saved");
          persistNoteDraft(updatedFields, false);
        }
      } catch {
        setSaveStatus("offline_saved");
        persistNoteDraft(updatedFields, false);
      }
    }, 800);
  };

  // Manejar cambio de método
  const handleMethodChange = (newMethod: StudyMethodKey) => {
    setStudyMethod(newMethod);
    triggerAutoSave({ studyMethod: newMethod });
  };

  // Manejar cambio de semáforo de dominio
  const handleMasteryChange = (level: MasteryLevelKey) => {
    setMasteryLevel(level);
    startTransition(async () => {
      await updateNoteMasteryAction(note.id, level);
    });
  };

  // Guardado de flashcards
  const updateAndSaveFlashcards = (newCards: Flashcard[]) => {
    setFlashcards(newCards);
    triggerAutoSave({ flashcardsJson: JSON.stringify(newCards) });
  };

  const handleAddFlashcard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuestion.trim() || !newAnswer.trim()) return;

    const newCard: Flashcard = {
      id: "fc_" + Date.now(),
      question: newQuestion.trim(),
      answer: newAnswer.trim(),
      learned: false,
      proxima_fecha_repaso: getTodayIsoDate(),
      intervalo_en_dias: 1,
    };

    const updated = [...flashcards, newCard];
    updateAndSaveFlashcards(updated);
    setNewQuestion("");
    setNewAnswer("");
    setIsAddingCard(false);
  };

  const handleReviewCard = (cardId: string, outcome: SpacedOutcome) => {
    const today = getTodayIsoDate();
    const updated = flashcards.map((c) =>
      c.id === cardId ? applySpacedRepetitionResult(c, outcome, today) : c
    );
    updateAndSaveFlashcards(updated);
  };

  const handleDeleteCard = (cardId: string) => {
    const updated = flashcards.filter((c) => c.id !== cardId);
    updateAndSaveFlashcards(updated);
  };

  // Guardado de adjuntos
  const updateAndSaveAttachments = (newAttaches: Attachment[]) => {
    setAttachments(newAttaches);
    triggerAutoSave({ attachmentsJson: JSON.stringify(newAttaches) });
  };

  const handleAddAttachment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAttachTitle.trim() || !newAttachUrl.trim()) return;

    const newAttach: Attachment = {
      id: "att_" + Date.now(),
      title: newAttachTitle.trim(),
      url: newAttachUrl.trim(),
      type: newAttachUrl.includes("youtube") ? "VIDEO" : "LINK",
    };

    const updated = [...attachments, newAttach];
    updateAndSaveAttachments(updated);
    setNewAttachTitle("");
    setNewAttachUrl("");
    setIsAddingAttach(false);
  };

  const handleDeleteAttachment = (id: string) => {
    const updated = attachments.filter((a) => a.id !== id);
    updateAndSaveAttachments(updated);
  };

  // Progreso de Active Recall
  const learnedCardsCount = flashcards.filter((c) => c.learned).length;
  const activeRecallPercent =
    flashcards.length > 0 ? Math.round((learnedCardsCount / flashcards.length) * 100) : 0;

  const currentMastery = MASTERY_LEVELS[masteryLevel];

  return (
    <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-150">
      {/* 1. Barra Superior Apple: Navegación, Estado y Compartir */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-black/5">
        <div className="flex items-center gap-2">
          {!isSplitView && (
            <Link
              href={`/subjects/${note.subject.id}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#007AFF] hover:underline p-1.5 -ml-1 rounded-xl active:scale-95"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>{note.subject.name}</span>
            </Link>
          )}

          <div className="flex items-center gap-1.5 text-xs text-[#8E8E93]">
            <span
              className={`w-2 h-2 rounded-full ${
                saveStatus === "saving"
                  ? "bg-amber-400 animate-ping"
                  : saveStatus === "offline_saved"
                  ? "bg-emerald-500"
                  : "bg-[#34C759]"
              }`}
            />
            <span className="text-[11px] font-medium">
              {saveStatus === "saving"
                ? "Guardando..."
                : saveStatus === "offline_saved"
                ? "Guardado en dispositivo ⚡"
                : "Guardado"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Selector de Semáforo de Dominio (Apple Pill) */}
          <div className="flex items-center bg-[#E5E5EA] p-0.5 rounded-full text-[11px] font-semibold">
            {(["RED_HARD", "YELLOW_MEDIUM", "GREEN_READY"] as MasteryLevelKey[]).map((key) => {
              const cfg = MASTERY_LEVELS[key];
              const isSelected = masteryLevel === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleMasteryChange(key)}
                  className={`px-2.5 py-1 rounded-full transition-all flex items-center gap-1 ${
                    isSelected ? "bg-white shadow-xs font-bold text-[#1C1C1E]" : "text-[#8E8E93]"
                  }`}
                  title={cfg.label}
                >
                  <span className={`w-2 h-2 rounded-full ${cfg.dot}`} />
                  <span className="hidden sm:inline">{cfg.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Botón Modo Recuerdo Activo (Probarme) */}
          <button
            type="button"
            onClick={() => (recallMode === "idle" ? handleOpenRecallTest() : setRecallMode("idle"))}
            className={`min-h-[36px] flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all shadow-2xs active:scale-95 ${
              recallMode !== "idle"
                ? "bg-[#1C1C1E] text-white"
                : "bg-[#007AFF] hover:bg-[#0066D6] text-white"
            }`}
            title="Ocultar el apunte y probar cuánto recuerdas"
          >
            <Brain className="w-3.5 h-3.5" />
            <span>{recallMode !== "idle" ? "Salir de prueba" : "Probarme"}</span>
          </button>

          {/* Botón Modo Enfoque (solo en vista completa) */}
          {!isSplitView && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("misapuntesu:toggle-focus-mode"))}
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-all shadow-2xs active:scale-95 ${
                isFocusMode
                  ? "bg-[#1C1C1E] text-white border-[#1C1C1E]"
                  : "bg-white hover:bg-black/5 border-black/10 text-[#1C1C1E]"
              }`}
              title={isFocusMode ? "Mostrar barra lateral (Esc)" : "Expandir hoja al 100% (Modo Enfoque)"}
            >
              {isFocusMode ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Salir enfoque</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 text-[#007AFF]" />
                  <span>Enfoque</span>
                </>
              )}
            </button>
          )}

          {/* Botón Pasar el Apunte (Compartir) */}
          <button
            onClick={() => setShareModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-white hover:bg-black/5 border border-black/10 text-[#1C1C1E] transition-all shadow-2xs active:scale-95"
            title="Compartir para WhatsApp o Story"
          >
            <Share2 className="w-3.5 h-3.5 text-[#007AFF]" />
            <span className="hidden sm:inline">Compartir</span>
          </button>

          {/* Botón Eliminar Apunte */}
          <button
            type="button"
            onClick={() => setIsConfirmDeleteNoteOpen(true)}
            className="p-2 rounded-full text-[#8E8E93] hover:text-red-500 hover:bg-red-50 transition-colors"
            title="Eliminar apunte"
            aria-label="Eliminar apunte"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 2. Título Editable estilo Apple Notes */}
      <div className="space-y-1.5">
        <input
          type="text"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            triggerAutoSave({ title: e.target.value });
          }}
          placeholder="Título del apunte de clase..."
          className="w-full text-2xl sm:text-3xl font-bold text-[#1C1C1E] tracking-tight bg-transparent border-none p-0 focus:outline-hidden placeholder:text-[#8E8E93]/60"
        />

        {lastAttempt && (
          <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#636366] bg-[#F2F2F7] px-2.5 py-1 rounded-full">
            <History className="w-3.5 h-3.5 text-[#007AFF]" />
            <span suppressHydrationWarning>
              Último intento: {formatAttemptDate(lastAttempt.createdAt)} ·{" "}
              <strong className="text-[#1C1C1E]">{outcomeLabel(lastAttempt.outcome)}</strong>
            </span>
          </div>
        )}

        {/* Barra de etiquetas libres (#etiqueta) */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#007AFF]/10 text-[#007AFF] border border-[#007AFF]/20"
            >
              <span>#{tag}</span>
              <button
                type="button"
                onClick={() => handleRemoveTag(tag)}
                className="hover:text-[#1C1C1E]"
                title="Quitar etiqueta"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}

          {isAddingTag ? (
            <form onSubmit={handleAddTag} className="inline-flex items-center gap-1">
              <input
                type="text"
                autoFocus
                placeholder="lectura-crítica"
                value={newTagInput}
                onChange={(e) => setNewTagInput(e.target.value)}
                onBlur={() => {
                  if (!newTagInput.trim()) setIsAddingTag(false);
                }}
                className="w-32 px-2.5 py-0.5 rounded-full text-[11px] bg-[#F2F2F7] text-[#1C1C1E] border border-black/10 focus:outline-hidden"
              />
              <button
                type="submit"
                className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#007AFF] text-white"
              >
                +
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setIsAddingTag(true)}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium text-[#8E8E93] bg-[#F2F2F7] hover:text-[#1C1C1E] hover:bg-black/5 transition-colors"
            >
              <Hash className="w-3 h-3" />
              <span>Agregar etiqueta</span>
            </button>
          )}
        </div>
      </div>

      {/* MODO "RECUERDO ACTIVO" (PROBARME) */}
      {recallMode !== "idle" ? (
        <div className="space-y-5 animate-in fade-in duration-200">
          {recallMode === "writing" ? (
            <div className="bg-white rounded-3xl border border-black/10 shadow-xs p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#007AFF]">
                    Modo Recuerdo Activo
                  </p>
                  <p className="text-xs text-[#636366] mt-0.5">
                    El contenido del apunte está oculto. Escribe todo lo que recuerdas sobre este tema.
                  </p>
                </div>
              </div>

              <textarea
                rows={9}
                autoFocus
                value={recallText}
                onChange={(e) => handleRecallTextChange(e.target.value)}
                placeholder="Escribe aquí lo que recuerdas con tus propias palabras..."
                className="w-full p-4 rounded-2xl bg-[#F2F2F7] focus:bg-white border border-transparent focus:border-[#007AFF] outline-none text-sm leading-relaxed resize-y transition-all"
              />

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setRecallMode("idle")}
                  className="min-h-[44px] px-4 rounded-2xl bg-[#F2F2F7] text-xs font-semibold text-[#1C1C1E]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => setRecallMode("comparing")}
                  className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-2 shadow-xs transition-all active:scale-95"
                >
                  <Columns2 className="w-4 h-4" />
                  <span>Comparar</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white rounded-3xl border border-black/10 p-5 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#007AFF]">
                    Tu respuesta
                  </p>
                  <div className="text-sm text-[#1C1C1E] leading-relaxed whitespace-pre-wrap">
                    {recallText.trim() || "No escribiste respuesta en este intento."}
                  </div>
                </div>

                <div className="bg-white rounded-3xl border border-black/10 p-5 space-y-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#34C759]">
                    Apunte original
                  </p>
                  {getOriginalNoteSections().length === 0 ? (
                    <p className="text-xs text-[#8E8E93] italic">
                      Este apunte aún no tiene contenido escrito.
                    </p>
                  ) : (
                    getOriginalNoteSections().map((sec, idx) => (
                      <div key={idx} className="space-y-1">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#8E8E93]">
                          {sec.label}
                        </p>
                        <p className="text-sm text-[#1C1C1E] leading-relaxed whitespace-pre-wrap">
                          {sec.text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bg-white rounded-3xl border border-black/10 p-5 space-y-3 text-center">
                <p className="text-sm font-bold text-[#1C1C1E]">¿Cómo te fue?</p>
                <div className="grid grid-cols-3 gap-2.5 max-w-md mx-auto">
                  <button
                    type="button"
                    disabled={isSavingRecall}
                    onClick={() => handleFinishRecallAttempt("GOOD")}
                    className="min-h-[44px] px-3 rounded-2xl bg-[#34C759]/12 hover:bg-[#34C759]/20 text-[#1E7E34] text-xs font-bold transition-all active:scale-95"
                  >
                    Bien
                  </button>
                  <button
                    type="button"
                    disabled={isSavingRecall}
                    onClick={() => handleFinishRecallAttempt("REGULAR")}
                    className="min-h-[44px] px-3 rounded-2xl bg-[#FF9500]/12 hover:bg-[#FF9500]/20 text-[#B25E00] text-xs font-bold transition-all active:scale-95"
                  >
                    Regular
                  </button>
                  <button
                    type="button"
                    disabled={isSavingRecall}
                    onClick={() => handleFinishRecallAttempt("BAD")}
                    className="min-h-[44px] px-3 rounded-2xl bg-[#FF3B30]/10 hover:bg-[#FF3B30]/15 text-[#D70015] text-xs font-bold transition-all active:scale-95"
                  >
                    Mal
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>

      {/* 3. Selector de Método de Estudio (Apple Segmented Control Fijo) */}
      <div className="space-y-2">
        <div className="segmented-control flex items-center justify-between p-1 rounded-2xl bg-[#E5E5EA]">
          {(["FREE", "CORNELL", "FEYNMAN"] as StudyMethodKey[]).map((key) => {
            const m = STUDY_METHODS[key];
            const isSelected = studyMethod === key;

            return (
              <button
                key={key}
                type="button"
                onClick={() => handleMethodChange(key)}
                className={`flex-1 py-2 px-1 sm:px-3 rounded-xl text-xs transition-all duration-150 flex items-center justify-center gap-1.5 active:scale-95 ${
                  isSelected
                    ? "bg-white text-[#1C1C1E] shadow-xs font-bold"
                    : "text-[#8E8E93] hover:text-[#1C1C1E]"
                }`}
              >
                <span>{m.emoji}</span>
                <span className="hidden sm:inline">{m.shortName}</span>
              </button>
            );
          })}
        </div>

        {/* Píldora explicativa de 1 línea */}
        <p className="text-xs text-[#8E8E93] px-2 flex items-center gap-1.5">
          <Lightbulb className="w-3.5 h-3.5 text-[#FF9500] shrink-0" />
          <span>{STUDY_METHODS[studyMethod].tagline}</span>
        </p>
      </div>

      {/* 3.1 Barra de Magia Apple Intelligence (Gemini AI) */}
      <div className="p-3 rounded-2xl bg-gradient-to-r from-blue-500/10 via-purple-500/10 to-pink-500/10 border border-purple-500/20 backdrop-blur-xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <span className="p-1.5 rounded-xl bg-gradient-to-tr from-[#007AFF] to-[#AF52DE] text-white shadow-2xs">
            <Sparkles className="w-3.5 h-3.5 text-amber-200" />
          </span>
          <span className="text-xs font-bold text-[#1C1C1E]">
            Apple Intelligence
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleStructureCornell}
            disabled={isAiLoading !== null}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-black/5 text-[#1C1C1E] border border-black/5 shadow-2xs transition-all active:scale-95 disabled:opacity-50 flex items-center gap-1.5"
            title="Estructura las notas en formato Cornell: preguntas clave + resumen"
          >
            <span>{isAiLoading === "cornell" ? "⏳" : "🗂️"}</span>
            <span>{isAiLoading === "cornell" ? "Estructurando Cornell..." : "Estructurar Cornell"}</span>
          </button>

          <button
            type="button"
            onClick={handleEvaluateFeynman}
            disabled={isAiLoading !== null}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-black/5 text-[#1C1C1E] border border-black/5 shadow-2xs transition-all active:scale-95 disabled:opacity-50 flex items-center gap-1.5"
            title="Gemini evalúa si tu explicación se entiende como para un niño de 10 años"
          >
            <span>{isAiLoading === "feynman" ? "⏳" : "🧠"}</span>
            <span>{isAiLoading === "feynman" ? "Evaluando con Feynman..." : "Evaluar Feynman"}</span>
          </button>
        </div>
      </div>

      {aiBannerMsg && (
        <div className="px-4 py-2.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-xs font-semibold text-indigo-900 flex items-center justify-between animate-in fade-in">
          <span>{aiBannerMsg}</span>
          <button
            type="button"
            onClick={() => setAiBannerMsg(null)}
            className="p-1 rounded-full hover:bg-indigo-100 text-indigo-600"
          >
            ✕
          </button>
        </div>
      )}

      {/* 4. LIENZO DEL CUADERNO ADAPTATIVO */}

      {/* =====================================================================
          MÉTODO 1: MODO LIBRE (APUNTE CLÁSICO)
         ===================================================================== */}
      {studyMethod === "FREE" && (
        <div className="space-y-5 animate-in fade-in duration-150">
          <div className="apple-card p-5 sm:p-7 rounded-3xl border border-black/5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-black/5">
              <span className="text-xs font-semibold text-[#8E8E93]">
                Formato de Modo Libre
              </span>
              <div className="inline-flex items-center bg-[#F2F2F7] p-0.5 rounded-xl text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => handleToggleConceptTemplate(false)}
                  className={`px-3 py-1 rounded-lg transition-all ${
                    !isConceptTemplate ? "bg-white text-[#1C1C1E] shadow-2xs" : "text-[#8E8E93]"
                  }`}
                >
                  Texto libre
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleConceptTemplate(true)}
                  className={`px-3 py-1 rounded-lg transition-all ${
                    isConceptTemplate ? "bg-white text-[#1C1C1E] shadow-2xs" : "text-[#8E8E93]"
                  }`}
                >
                  Plantilla Concepto
                </button>
              </div>
            </div>

            {!isConceptTemplate ? (
              <>
                <RichTextEditor
                  value={freeContent}
                  onChange={handleRichContentChange}
                  placeholder={`Escribe tus apuntes de la clase aquí...\n\nUsa [[ para enlazar otro apunte y #etiqueta para clasificar.`}
                  minHeightClass="min-h-[420px] sm:min-h-[520px]"
                  editorRefOut={richEditorRef}
                  onWikiTrigger={(query) => {
                    if (query !== null) {
                      setWikiMenu({
                        field: "freeContent",
                        query,
                        startIndex: 0,
                        endIndex: 0,
                      });
                    } else if (wikiMenu?.field === "freeContent") {
                      setWikiMenu(null);
                    }
                  }}
                />
                {renderWikiAutocomplete("freeContent")}
              </>
            ) : (
              <div className="space-y-3.5">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#1C1C1E]">
                    Qué es (una frase)
                  </label>
                  <input
                    type="text"
                    value={conceptFields.whatIs}
                    onChange={(e) => handleConceptFieldChange("whatIs", e.target.value)}
                    placeholder="Define el concepto en una sola frase clara..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#1C1C1E]">
                    Ejemplo propio
                  </label>
                  <textarea
                    rows={2}
                    value={conceptFields.ownExample}
                    onChange={(e) => handleConceptFieldChange("ownExample", e.target.value)}
                    placeholder="Un ejemplo inventado por ti o de la vida real..."
                    className="w-full px-3.5 py-2 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20 resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-[#1C1C1E]">
                      Truco para recordarlo
                    </label>
                    <input
                      type="text"
                      value={conceptFields.memoryTrick}
                      onChange={(e) => handleConceptFieldChange("memoryTrick", e.target.value)}
                      placeholder="Mnemotecnia, acrónimo o pista visual..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-rose-700">
                      Error común
                    </label>
                    <input
                      type="text"
                      value={conceptFields.commonError}
                      onChange={(e) => handleConceptFieldChange("commonError", e.target.value)}
                      placeholder="En qué suele equivocarse la gente..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-rose-50/70 border border-rose-200/70 text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#1C1C1E]">
                    Conexiones (puedes usar [[apuntes]] o #etiquetas)
                  </label>
                  <input
                    type="text"
                    value={conceptFields.connections}
                    onChange={(e) => handleConceptFieldChange("connections", e.target.value)}
                    placeholder="Se relaciona con [[Otro apunte]]..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
                  />
                </div>

                <div className="p-3.5 rounded-2xl bg-[#007AFF]/5 border border-[#007AFF]/20 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#007AFF]">
                      Pregunta de repaso
                    </label>
                    <button
                      type="button"
                      onClick={handleConvertQuestionToCard}
                      disabled={!conceptFields.reviewQuestion.trim()}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#007AFF] hover:bg-[#0062CC] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      {conceptCardCreated ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Tarjeta creada</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          <span>Convertir en tarjeta</span>
                        </>
                      )}
                    </button>
                  </div>
                  <input
                    type="text"
                    value={conceptFields.reviewQuestion}
                    onChange={(e) => handleConceptFieldChange("reviewQuestion", e.target.value)}
                    placeholder="¿Qué pregunta te harías en el parcial sobre este concepto?"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-black/10 text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Adjuntos y Enlaces de la clase */}
          <div className="apple-card p-5 rounded-3xl border border-black/5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93] flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5" />
                <span>Materiales de esta clase (PDFs, Diapositivas, Videos)</span>
              </span>
              <button
                type="button"
                onClick={() => setIsAddingAttach((prev) => !prev)}
                className="text-xs font-semibold text-[#007AFF] hover:underline"
              >
                {isAddingAttach ? "Cancelar" : "+ Agregar Link"}
              </button>
            </div>

            {isAddingAttach && (
              <form onSubmit={handleAddAttachment} className="p-3 bg-[#F2F2F7] rounded-2xl space-y-2">
                <input
                  type="text"
                  required
                  placeholder="Título (ej. Diapositivas Clase 7)"
                  value={newAttachTitle}
                  onChange={(e) => setNewAttachTitle(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-black/10 bg-white"
                />
                <input
                  type="url"
                  required
                  placeholder="URL (https://...)"
                  value={newAttachUrl}
                  onChange={(e) => setNewAttachUrl(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-black/10 bg-white"
                />
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-[#007AFF] text-white text-xs font-semibold"
                >
                  Guardar Enlace
                </button>
              </form>
            )}

            {attachments.length === 0 ? (
              <p className="text-xs text-[#8E8E93] italic py-1">
                No has agregado links o diapositivas para este tema.
              </p>
            ) : (
              <div className="space-y-1.5">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-[#F2F2F7] text-xs group"
                  >
                    <a
                      href={att.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 text-[#007AFF] font-medium hover:underline truncate"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{att.title}</span>
                    </a>
                    <button
                      onClick={() => handleDeleteAttachment(att.id)}
                      className="text-[#8E8E93] hover:text-red-500 p-1 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          MÉTODO 2: MÉTODO CORNELL (IDEAS CLAVE + APUNTES + RESUMEN)
         ===================================================================== */}
      {studyMethod === "CORNELL" && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* Bloque Superior: En móvil apilado; en desktop 2 columnas (30% ideas, 70% apuntes) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            {/* Columna Izquierda: Ideas Clave y Preguntas (30%) */}
            <div className="md:col-span-4 apple-card p-5 rounded-3xl border border-black/5 space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#FF9500] flex items-center gap-1.5">
                <span>💡</span>
                <span>Ideas Clave & Preguntas</span>
              </span>
              <p className="text-[11px] text-[#8E8E93] leading-snug">
                Escribe palabras clave, dudas o preguntas que te harían en el parcial.
              </p>
              <textarea
                rows={12}
                value={cornellCues}
                onChange={(e) => handleNoteTextChange("cornellCues", e)}
                placeholder={`¿Qué es...?\n¿Cuál es la fórmula de...?\nDefinición principal:\nCasos especiales:`}
                className="w-full text-xs leading-relaxed text-[#1C1C1E] bg-transparent resize-y border-none focus:outline-hidden placeholder:text-[#8E8E93]/60 pt-2 font-mono"
              />
              {renderWikiAutocomplete("cornellCues")}
            </div>

            {/* Columna Derecha: Apuntes de la Clase (70%) */}
            <div className="md:col-span-8 apple-card p-5 sm:p-6 rounded-3xl border border-black/5 space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#007AFF] flex items-center gap-1.5">
                <span>📖</span>
                <span>Apuntes de la Clase</span>
              </span>
              <p className="text-[11px] text-[#8E8E93] leading-snug">
                Toma tus notas completas durante la clase aquí.
              </p>
              <RichTextEditor
                value={freeContent}
                onChange={handleRichContentChange}
                placeholder={`Desarrollo completo del tema...\nExplicaciones del profesor, demostraciones y teoremas.`}
                minHeightClass="min-h-[340px] sm:min-h-[420px]"
                editorRefOut={richEditorRef}
                onWikiTrigger={(query) => {
                  if (query !== null) {
                    setWikiMenu({
                      field: "freeContent",
                      query,
                      startIndex: 0,
                      endIndex: 0,
                    });
                  } else if (wikiMenu?.field === "freeContent") {
                    setWikiMenu(null);
                  }
                }}
              />
              {renderWikiAutocomplete("freeContent")}
            </div>
          </div>

          {/* Bloque Inferior: Resumen Final en 3 Líneas (100% ancho) */}
          <div className="apple-card p-5 rounded-3xl border border-black/5 bg-gradient-to-r from-amber-500/5 to-transparent space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#34C759] flex items-center gap-1.5">
              <span>✨</span>
              <span>Resumen Final en 3 Líneas</span>
            </span>
            <p className="text-[11px] text-[#8E8E93]">
              Sintetiza la conclusión más importante de toda la clase en una frase contundente.
            </p>
            <textarea
              rows={3}
              value={cornellSummary}
              onChange={(e) => handleNoteTextChange("cornellSummary", e)}
              placeholder="En conclusión: esta regla sirve para... y lo más importante a recordar es..."
              className="w-full text-xs sm:text-sm leading-relaxed text-[#1C1C1E] bg-transparent resize-none border-none focus:outline-hidden placeholder:text-[#8E8E93]/60 pt-1 font-medium"
            />
            {renderWikiAutocomplete("cornellSummary")}
          </div>
        </div>
      )}

      {/* =====================================================================
          MÉTODO 3: TÉCNICA FEYNMAN (EXPLÍCALO A UN NIÑO DE 12 AÑOS)
         ===================================================================== */}
      {studyMethod === "FEYNMAN" && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* Tarjeta 1: Explícaselo a alguien de 12 años */}
          <div className="apple-card p-5 sm:p-6 rounded-3xl border border-black/5 space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#5856D6] flex items-center gap-1.5">
              <span>🗣️</span>
              <span>1. Explícaselo a alguien de 12 años</span>
            </span>
            <p className="text-[11px] text-[#8E8E93]">
              Escribe el tema con tus propias palabras cotidianas, sin usar términos técnicos rebuscados ni copiar del libro.
            </p>
            <textarea
              rows={5}
              value={feynmanSimple}
              onChange={(e) => handleNoteTextChange("feynmanSimple", e)}
              placeholder="Imagínate que esto es como cuando vas al supermercado y..."
              className="w-full text-xs sm:text-sm leading-relaxed text-[#1C1C1E] bg-transparent resize-y border-none focus:outline-hidden placeholder:text-[#8E8E93]/60 pt-1"
            />
            {renderWikiAutocomplete("feynmanSimple")}
          </div>

          {/* Tarjeta 2: ¿Dónde me trabé o qué debo repasar? */}
          <div className="apple-card p-5 sm:p-6 rounded-3xl border border-black/5 bg-red-500/3 space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#FF2D55] flex items-center gap-1.5">
              <span>🚧</span>
              <span>2. ¿Dónde me trabé o qué me cuesta entender?</span>
            </span>
            <p className="text-[11px] text-[#8E8E93]">
              Identifica exactamente la parte que todavía te genera dudas para preguntarle al profesor o buscar un video.
            </p>
            <textarea
              rows={4}
              value={feynmanGaps}
              onChange={(e) => handleNoteTextChange("feynmanGaps", e)}
              placeholder="Entiendo la idea general, pero todavía me confundo cuando la función tiene una raíz cuadrada..."
              className="w-full text-xs sm:text-sm leading-relaxed text-[#1C1C1E] bg-transparent resize-y border-none focus:outline-hidden placeholder:text-[#8E8E93]/60 pt-1"
            />
            {renderWikiAutocomplete("feynmanGaps")}
          </div>

          {/* Tarjeta 3: Ejemplo de la vida real o analogía */}
          <div className="apple-card p-5 sm:p-6 rounded-3xl border border-black/5 space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#34C759] flex items-center gap-1.5">
              <span>🌍</span>
              <span>3. Ejemplo de la vida real o analogía cotidiana</span>
            </span>
            <p className="text-[11px] text-[#8E8E93]">
              Crea una conexión con algo que ya conoces para que tu cerebro nunca lo olvide durante el parcial.
            </p>
            <textarea
              rows={4}
              value={feynmanExample}
              onChange={(e) => handleNoteTextChange("feynmanExample", e)}
              placeholder="Es como una cadena de bicicletas: cada eslabón jala al siguiente con la misma fuerza..."
              className="w-full text-xs sm:text-sm leading-relaxed text-[#1C1C1E] bg-transparent resize-y border-none focus:outline-hidden placeholder:text-[#8E8E93]/60 pt-1"
            />
            {renderWikiAutocomplete("feynmanExample")}
          </div>
        </div>
      )}

      {/* =====================================================================
          MÉTODO 4: ACTIVE RECALL / PREGUNTA-RESPUESTA
         ===================================================================== */}
      {studyMethod === "ACTIVE_RECALL" && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* Barra de Dominio de Preguntas */}
          <div className="apple-card p-4 rounded-3xl border border-black/5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#1C1C1E] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>Dominio de Preguntas de Examen</span>
              </span>
              <span className="font-bold text-[#007AFF]">
                {learnedCardsCount} de {flashcards.length} dominadas ({activeRecallPercent}%)
              </span>
            </div>
            <div className="w-full bg-[#E5E5EA] rounded-full h-2 overflow-hidden">
              <div
                className="bg-[#34C759] h-2 rounded-full transition-all duration-300"
                style={{ width: `${activeRecallPercent}%` }}
              />
            </div>
          </div>

          {/* Botón Añadir Pregunta */}
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93]">
              Tarjetas de Autoevaluación
            </span>
            <button
              onClick={() => setIsAddingCard((prev) => !prev)}
              className="text-xs font-bold text-[#007AFF] hover:underline flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isAddingCard ? "Cancelar" : "Nueva Pregunta"}</span>
            </button>
          </div>

          {/* Formulario Nueva Pregunta */}
          {isAddingCard && (
            <form onSubmit={handleAddFlashcard} className="apple-card p-4 rounded-3xl border border-black/10 space-y-3 bg-white">
              <h4 className="text-xs font-bold text-[#1C1C1E]">Agregar Pregunta para el Parcial</h4>
              <div>
                <label className="text-[11px] font-semibold text-[#8E8E93] block mb-1">
                  Pregunta
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. ¿Cuál es la derivada de sen(x)?"
                  value={newQuestion}
                  onChange={(e) => setNewQuestion(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-black/10 bg-[#F2F2F7]"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[#8E8E93] block mb-1">
                  Respuesta Correcta
                </label>
                <textarea
                  rows={2}
                  required
                  placeholder="Ej. cos(x)"
                  value={newAnswer}
                  onChange={(e) => setNewAnswer(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-black/10 bg-[#F2F2F7]"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddingCard(false)}
                  className="px-3 py-1.5 rounded-xl text-xs text-[#8E8E93]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-[#007AFF] text-white text-xs font-semibold shadow-xs"
                >
                  Guardar Tarjeta
                </button>
              </div>
            </form>
          )}

          {/* Lista de Flashcards con efecto Vidrio Borroso */}
          {flashcards.length === 0 ? (
            <div className="apple-card p-8 rounded-3xl text-center text-xs text-[#8E8E93] border border-black/5 space-y-2">
              <p className="font-bold text-[#1C1C1E]">¡Sin preguntas de autoevaluación aún!</p>
              <p>Agrega preguntas clave para poner a prueba tu memoria antes del examen.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {flashcards.map((card, idx) => {
                const isRevealed = Boolean(revealedCards[card.id]);

                return (
                  <div
                    key={card.id}
                    className={`apple-card p-4 sm:p-5 rounded-3xl border transition-all duration-200 ${
                      card.learned ? "border-[#34C759]/30 bg-[#34C759]/2" : "border-black/5"
                    }`}
                  >
                    <div className="space-y-3">
                      {/* Cabecera Tarjeta */}
                      <div className="flex items-center justify-between text-xs gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-[#8E8E93] uppercase tracking-wider text-[10px]">
                            Pregunta {idx + 1}
                          </span>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F2F2F7] text-[#636366]">
                            {card.intervalo_en_dias === 1
                              ? "Cada 1 día"
                              : `Cada ${card.intervalo_en_dias} días`}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                              isFlashcardDueToday(card)
                                ? "bg-[#007AFF]/10 text-[#007AFF]"
                                : "bg-[#34C759]/10 text-[#1E7E34]"
                            }`}
                          >
                            {isFlashcardDueToday(card)
                              ? "Repasar hoy"
                              : `Próximo: ${card.proxima_fecha_repaso}`}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedCards((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
                            }
                            className="text-xs font-semibold text-[#007AFF] flex items-center gap-1 hover:underline"
                          >
                            {isRevealed ? (
                              <>
                                <EyeOff className="w-3.5 h-3.5" />
                                <span>Ocultar</span>
                              </>
                            ) : (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                <span>Revelar</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteCard(card.id)}
                            className="text-[#8E8E93] hover:text-red-500 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Pregunta */}
                      <p className="text-sm sm:text-base font-bold text-[#1C1C1E]">
                        {card.question}
                      </p>

                      {/* Respuesta con Efecto Vidrio Borroso */}
                      <div
                        onClick={() =>
                          setRevealedCards((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
                        }
                        className={`p-3.5 rounded-2xl cursor-pointer transition-all duration-300 relative select-none ${
                          isRevealed
                            ? "bg-[#F2F2F7] text-[#1C1C1E]"
                            : "bg-[#E5E5EA]/80 backdrop-blur-md text-transparent hover:bg-[#E5E5EA]"
                        }`}
                      >
                        <p className={`text-xs sm:text-sm font-medium leading-relaxed ${!isRevealed ? "blur-xs" : ""}`}>
                          {card.answer}
                        </p>

                        {!isRevealed && (
                          <div className="absolute inset-0 flex items-center justify-center text-xs font-bold text-[#007AFF] bg-white/40 rounded-2xl backdrop-blur-2xs">
                            👆 Toca para revelar respuesta
                          </div>
                        )}
                      </div>

                      {/* Botones de Repaso Espaciado */}
                      <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                        <button
                          type="button"
                          onClick={() => handleReviewCard(card.id, "forgot")}
                          className="min-h-[40px] px-2.5 py-2 rounded-xl font-semibold bg-[#FF3B30]/10 hover:bg-[#FF3B30]/15 text-[#D70015] transition-all active:scale-95"
                        >
                          No me acordé
                        </button>

                        <button
                          type="button"
                          onClick={() => handleReviewCard(card.id, "hesitated")}
                          className="min-h-[40px] px-2.5 py-2 rounded-xl font-semibold bg-[#FF9500]/12 hover:bg-[#FF9500]/20 text-[#B25E00] transition-all active:scale-95"
                        >
                          Dudé
                        </button>

                        <button
                          type="button"
                          onClick={() => handleReviewCard(card.id, "knew")}
                          className="min-h-[40px] px-2.5 py-2 rounded-xl font-semibold bg-[#34C759]/12 hover:bg-[#34C759]/20 text-[#1E7E34] transition-all active:scale-95"
                        >
                          Lo sabía
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal Pasar el Apunte */}
      <ShareNoteModal
        isOpen={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        note={{
          title,
          studyMethod,
          freeContent,
          cornellCues,
          cornellSummary,
          feynmanSimple,
          feynmanExample,
          flashcardsJson: JSON.stringify(flashcards),
          subject: note.subject,
        }}
      />

      {/* Modal: Evaluación Técnica Feynman con Gemini AI */}
      {feynmanFeedback && (
        <div
          onClick={() => setFeynmanFeedback(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90dvh] flex flex-col bg-white rounded-3xl border border-black/10 shadow-2xl p-6 space-y-4 animate-in zoom-in-95"
          >
            <div className="flex items-center justify-between border-b border-black/5 pb-3">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-xl bg-purple-600 text-white text-sm">
                  🧠
                </span>
                <div>
                  <h3 className="text-base font-bold text-[#1C1C1E]">
                    Evaluación Pedagógica Feynman
                  </h3>
                  <p className="text-[11px] text-[#8E8E93]">
                    Revisión de Gemini AI para dominar el tema
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFeynmanFeedback(null)}
                className="text-xs font-semibold text-[#8E8E93] hover:text-[#1C1C1E] p-1.5"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
              {/* Feedback general */}
              <div className="p-4 rounded-2xl bg-[#F2F2F7] space-y-1">
                <h4 className="text-xs font-bold text-[#1C1C1E] uppercase tracking-wider">
                  Lo que se explicó con claridad y simpleza
                </h4>
                <p className="text-xs text-[#1C1C1E] leading-relaxed whitespace-pre-line">
                  {feynmanFeedback.feedbackWell}
                </p>
              </div>

              {/* Puntos ciegos o tecnicismos detectados */}
              {feynmanFeedback.feedbackErrors && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200/60 space-y-2">
                  <h4 className="text-xs font-bold text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
                    <span>⚠️</span>
                    <span>Puntos Ciegos y Tecnicismos Detectados</span>
                  </h4>
                  <p className="text-xs text-amber-900 leading-relaxed whitespace-pre-line">
                    {feynmanFeedback.feedbackErrors}
                  </p>
                </div>
              )}

              {/* Analogía propuesta por Gemini */}
              {feynmanFeedback.analogySuggestion && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200/60 space-y-1">
                  <h4 className="text-xs font-bold text-emerald-900 uppercase tracking-wider flex items-center gap-1.5">
                    <span>💡</span>
                    <span>Analogía Sugerida de la Vida Real</span>
                  </h4>
                  <p className="text-xs text-emerald-950 leading-relaxed italic">
                    &quot;{feynmanFeedback.analogySuggestion}&quot;
                  </p>
                </div>
              )}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setFeynmanFeedback(null)}
                className="px-5 py-2.5 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold shadow-xs hover:bg-blue-600 active:scale-95 transition-all"
              >
                Entendido, voy a pulir mi apunte
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* 5. Enlaces entre apuntes y Sección "Mencionado en" (Backlinks) */}
      {recallMode === "idle" && (
        <div className="space-y-3 pt-2">
          {outgoingLinkedNotes.length > 0 && (
            <div className="apple-card p-4 sm:p-5 rounded-3xl border border-black/5 space-y-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93] flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>Apuntes enlazados desde aquí</span>
              </span>
              <div className="flex flex-wrap gap-2">
                {outgoingLinkedNotes.map((target) => (
                  <Link
                    key={target.id}
                    href={`/subjects/${target.subjectId}/notes/${target.id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-[#1C1C1E] transition-colors"
                  >
                    <span>{target.subject.emoji}</span>
                    <span>{target.title}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="apple-card p-4 sm:p-5 rounded-3xl border border-black/5 space-y-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8E8E93] flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-[#5856D6]" />
              <span>Mencionado en ({note.backlinks?.length || 0})</span>
            </span>

            {!note.backlinks || note.backlinks.length === 0 ? (
              <p className="text-xs text-[#8E8E93]">
                Ningún apunte enlaza a este todavía. Escribe [[{title || note.title}]] en otro apunte para conectarlo.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {note.backlinks.map((bl) => (
                  <Link
                    key={bl.id}
                    href={`/subjects/${bl.subjectId}/notes/${bl.id}`}
                    className="flex items-center justify-between p-3 rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] transition-colors group"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#1C1C1E] truncate group-hover:text-[#007AFF]">
                        {bl.title}
                      </p>
                      <p className="text-[11px] text-[#8E8E93] truncate">
                        {bl.subject.emoji} {bl.subject.name}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={isConfirmDeleteNoteOpen}
        onClose={() => setIsConfirmDeleteNoteOpen(false)}
        onConfirm={handleConfirmDeleteNote}
        title={`¿Eliminar "${title || note.title}"?`}
        message="Se eliminará este apunte de forma irreversible."
        confirmText="Eliminar Apunte"
        isDestructive={true}
        isLoading={isDeletingNote}
      />
    </div>
  );
}
