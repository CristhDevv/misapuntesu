"use client";

import { useState, useEffect, useRef } from "react";
import { X, Check, Loader2, Sparkles, RotateCw, Upload, Image as ImageIcon } from "lucide-react";
import {
  FLASHCARD_BACKGROUNDS,
  FLASHCARD_BG_KEYS,
  FLASHCARD_PASTEL_KEYS,
  FLASHCARD_PASTELS,
  FlashcardBgKey,
  FlashcardPastelKey,
  getFlashcardBgMeta,
  getPastelTheme,
  parseFlashcardTags,
  sanitizeBackgroundImageUrl,
} from "@/lib/flashcards";
import { useSpanishAutocorrect } from "@/hooks/useSpanishAutocorrect";
import {
  createFlashcardItemAction,
  updateFlashcardItemAction,
} from "@/server/actions";
import { getCardSurfaceClass } from "./PhysicalFlashcardTile";

export interface StudioSubjectOption {
  id: string;
  name: string;
  emoji: string;
  color: string;
}

export interface StudioDeckSummary {
  id: string;
  title: string;
  description: string | null;
  emoji: string;
  color: string;
  subjectId: string | null;
  subject: StudioSubjectOption | null;
  _count?: { cards: number };
}

export interface StudioFlashcard {
  id: string;
  front: string;
  back: string;
  hint: string | null;
  color: string;
  backgroundStyle?: string;
  backgroundImageUrl?: string | null;
  tagsJson: string;
  subjectId: string | null;
  deckId: string | null;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewDate: string;
  mastered: boolean;
  isFavorite: boolean;
  subject: StudioSubjectOption | null;
  deck: { id: string; title: string; emoji: string; color: string } | null;
}

interface FlashcardFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  subjects: StudioSubjectOption[];
  decks: StudioDeckSummary[];
  initialCard?: StudioFlashcard | null;
  defaultDeckId?: string | null;
  defaultSubjectId?: string | null;
  onSaved: (card: StudioFlashcard, isEdit: boolean) => void;
}

export function FlashcardFormModal({
  isOpen,
  onClose,
  subjects,
  decks,
  initialCard = null,
  defaultDeckId = null,
  defaultSubjectId = null,
  onSaved,
}: FlashcardFormModalProps) {
  const isEdit = Boolean(initialCard);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [hint, setHint] = useState("");
  const [color, setColor] = useState<FlashcardPastelKey>("sky");
  const [backgroundStyle, setBackgroundStyle] = useState<FlashcardBgKey>("solid");
  const [backgroundImageUrl, setBackgroundImageUrl] = useState("");
  const [previewFlipped, setPreviewFlipped] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [subjectId, setSubjectId] = useState<string>("");
  const [deckId, setDeckId] = useState<string>("");
  const [tagsInput, setTagsInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { createChangeHandler, createKeyDownHandler, createBlurHandler } =
    useSpanishAutocorrect();

  useEffect(() => {
    if (!isOpen) return;
    setPreviewFlipped(false);
    if (initialCard) {
      setFront(initialCard.front);
      setBack(initialCard.back);
      setHint(initialCard.hint || "");
      setColor(getPastelTheme(initialCard.color).key);
      setBackgroundStyle(getFlashcardBgMeta(initialCard.backgroundStyle).key);
      setBackgroundImageUrl(initialCard.backgroundImageUrl || "");
      setSubjectId(initialCard.subjectId || "");
      setDeckId(initialCard.deckId || "");
      setTagsInput(parseFlashcardTags(initialCard.tagsJson).join(", "));
    } else {
      setFront("");
      setBack("");
      setHint("");
      const preDeck = decks.find((d) => d.id === defaultDeckId);
      setColor(preDeck ? getPastelTheme(preDeck.color).key : "sky");
      setBackgroundStyle("solid");
      setBackgroundImageUrl("");
      setSubjectId(defaultSubjectId || preDeck?.subjectId || "");
      setDeckId(defaultDeckId || "");
      setTagsInput("");
    }
    setError(null);
  }, [isOpen, initialCard, defaultDeckId, defaultSubjectId, decks]);

  if (!isOpen) return null;

  const previewTheme = getPastelTheme(color);
  const previewBgMeta = getFlashcardBgMeta(backgroundStyle);
  const previewBgImage =
    previewBgMeta.key === "image" ? sanitizeBackgroundImageUrl(backgroundImageUrl) : null;
  const previewSurfaceCls = getCardSurfaceClass(previewBgMeta.key);
  const isDarkPreview = Boolean(previewBgMeta.isDarkSurface);
  const selectedSubject = subjects.find((s) => s.id === subjectId) || null;
  const selectedDeck = decks.find((d) => d.id === deckId) || null;

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 900;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setBackgroundImageUrl(canvas.toDataURL("image/jpeg", 0.82));
          setBackgroundStyle("image");
        }
      };
      if (typeof reader.result === "string") {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!front.trim() || !back.trim()) {
      setError("Completa el frente y el reverso de la tarjeta.");
      return;
    }

    setSaving(true);
    setError(null);
    const tags = tagsInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const payload = {
      front: front.trim(),
      back: back.trim(),
      hint: hint.trim() || null,
      color,
      backgroundStyle,
      backgroundImageUrl:
        backgroundStyle === "image" ? sanitizeBackgroundImageUrl(backgroundImageUrl) : null,
      subjectId: subjectId || null,
      deckId: deckId || null,
      tags,
    };

    const res =
      isEdit && initialCard
        ? await updateFlashcardItemAction(initialCard.id, payload)
        : await createFlashcardItemAction(payload);

    setSaving(false);
    if (!res.success) {
      setError(res.error);
      return;
    }

    onSaved(res.data as StudioFlashcard, isEdit);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isEdit ? "Editar flashcard" : "Nueva flashcard"}
    >
      <div className="fixed inset-0 bg-black/40 backdrop-blur-xs" onClick={onClose} />

      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full sm:max-w-xl max-h-[92dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-black/10 shadow-2xl p-5 sm:p-6 pb-[calc(env(safe-area-inset-bottom,12px)+16px)] sm:pb-6 space-y-4 animate-in fade-in slide-in-from-bottom-6 sm:zoom-in-95 duration-200"
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-black/15 mx-auto -mt-1 mb-1" aria-hidden="true" />
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#1C1C1E]">
              {isEdit ? "Editar Flashcard" : "Nueva Flashcard"}
            </h2>
            <p className="text-xs text-[#636366]">
              Personaliza el color pastel y asocia una materia o mazo si lo deseas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-full bg-[#F2F2F7] text-[#636366] hover:text-[#1C1C1E] inline-flex items-center justify-center"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Vista previa 3D interactiva con fondo y color pastel */}
        <div className="fc-card-stage h-[142px] w-full">
          <div
            data-pastel={previewTheme.key}
            onClick={() => setPreviewFlipped((f) => !f)}
            role="button"
            tabIndex={0}
            aria-label="Voltear vista previa"
            className={`fc-card-3d cursor-pointer select-none ${previewFlipped ? "is-flipped" : ""}`}
          >
            <div
              className={`fc-card-face rounded-2xl border p-4 flex flex-col justify-between ${previewSurfaceCls}`}
            >
              {previewBgImage && (
                <>
                  <img
                    src={previewBgImage}
                    alt=""
                    className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                  />
                  <div className="absolute inset-0 bg-black/15 pointer-events-none" />
                </>
              )}
              <div className="relative z-10 flex items-center justify-between gap-2 text-[11px] font-semibold">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full ${
                    isDarkPreview
                      ? "bg-white/15 text-white"
                      : previewBgImage
                      ? "bg-white/85 text-[#1C1C1E]"
                      : "fc-pastel-surface fc-pastel-accent"
                  }`}
                >
                  {selectedSubject ? (
                    <>
                      <span>{selectedSubject.emoji}</span>
                      <span>{selectedSubject.name}</span>
                    </>
                  ) : (
                    <span>✨ General</span>
                  )}
                </span>
                <span
                  className={`inline-flex items-center gap-1 ${
                    isDarkPreview ? "text-white/80" : previewBgImage ? "text-white" : "text-[#636366]"
                  }`}
                >
                  <RotateCw className="w-3 h-3" />
                  <span>{selectedDeck ? `${selectedDeck.emoji} ${selectedDeck.title}` : "Toca para girar"}</span>
                </span>
              </div>
              <p
                className={`relative z-10 text-sm font-semibold line-clamp-2 min-h-[20px] px-2 py-1 rounded-xl ${
                  isDarkPreview
                    ? "text-white"
                    : previewBgImage
                    ? "bg-white/80 backdrop-blur-xs text-[#1C1C1E]"
                    : "text-[#1C1C1E]"
                }`}
              >
                {front.trim() || "Vista previa de tu pregunta o concepto..."}
              </p>
            </div>

            <div
              className={`fc-card-face fc-card-face-back rounded-2xl border p-4 flex flex-col justify-between ${previewSurfaceCls}`}
            >
              {previewBgImage && (
                <>
                  <img
                    src={previewBgImage}
                    alt=""
                    className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                  />
                  <div className="absolute inset-0 bg-black/25 pointer-events-none" />
                </>
              )}
              <span
                className={`relative z-10 text-[10px] font-bold uppercase tracking-wider ${
                  isDarkPreview ? "text-white/80" : previewBgImage ? "text-white" : "fc-pastel-accent"
                }`}
              >
                Reverso (Respuesta)
              </span>
              <p
                className={`relative z-10 text-sm font-medium line-clamp-3 px-2 py-1 rounded-xl ${
                  isDarkPreview
                    ? "text-white"
                    : previewBgImage
                    ? "bg-white/85 backdrop-blur-xs text-[#1C1C1E]"
                    : "text-[#1C1C1E]"
                }`}
              >
                {back.trim() || "Vista previa de tu respuesta..."}
              </p>
            </div>
          </div>
        </div>

        {/* Selector de color pastel */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Color pastel ({previewTheme.label})
          </label>
          <div className="flex flex-wrap items-center gap-2.5">
            {FLASHCARD_PASTEL_KEYS.map((key) => {
              const t = FLASHCARD_PASTELS[key];
              const active = color === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setColor(key)}
                  title={t.label}
                  aria-label={`Color ${t.label}`}
                  className={`min-w-[40px] min-h-[40px] rounded-2xl border flex items-center justify-center transition-all active:scale-95 ${
                    active ? "ring-2 ring-[#007AFF] ring-offset-2 scale-105" : "hover:scale-105"
                  }`}
                  style={{
                    backgroundColor: t.bg,
                    borderColor: t.border,
                  }}
                >
                  <span
                    className="w-5 h-5 rounded-full flex items-center justify-center border border-black/10"
                    style={{ backgroundColor: t.swatch }}
                  >
                    {active && <Check className="w-3 h-3 text-[#1C1C1E]" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selector de Fondo y Textura física */}
        <div className="space-y-2">
          <label className="text-xs font-semibold text-[#636366] block">
            Fondo de la tarjeta ({previewBgMeta.label})
          </label>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {FLASHCARD_BG_KEYS.map((key) => {
              const meta = FLASHCARD_BACKGROUNDS[key];
              const active = backgroundStyle === key;
              const thumbClass = getCardSurfaceClass(key);
              return (
                <button
                  key={key}
                  type="button"
                  data-pastel={previewTheme.key}
                  data-testid={`bg-option-${key}`}
                  onClick={() => setBackgroundStyle(key)}
                  className={`min-h-[54px] rounded-2xl border p-1.5 flex flex-col items-center justify-between gap-1 text-center transition-all ${
                    active ? "ring-2 ring-[#007AFF] ring-offset-1 scale-[1.03]" : "hover:scale-[1.02]"
                  } ${thumbClass}`}
                >
                  <span className="w-full h-4 rounded-lg flex items-center justify-center">
                    {key === "image" && (
                      <ImageIcon className="w-3.5 h-3.5 text-[#007AFF]" />
                    )}
                  </span>
                  <span
                    className={`text-[10px] font-semibold leading-tight truncate w-full ${
                      meta.isDarkSurface ? "text-white" : "text-[#1C1C1E]"
                    }`}
                  >
                    {meta.label}
                  </span>
                </button>
              );
            })}
          </div>

          {backgroundStyle === "image" && (
            <div className="p-3 rounded-2xl bg-[#F2F2F7] border border-black/5 space-y-2">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={backgroundImageUrl.startsWith("data:") ? "" : backgroundImageUrl}
                  onChange={(e) => setBackgroundImageUrl(e.target.value)}
                  placeholder="Pega una URL (https://...) o sube una foto"
                  className="flex-1 min-w-0 min-h-[38px] px-3 rounded-xl bg-white border border-black/10 text-xs text-[#1C1C1E] focus:outline-hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#007AFF] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Subir foto</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleUploadImage}
                  className="hidden"
                />
              </div>
              {backgroundImageUrl && (
                <div className="flex items-center justify-between text-[11px] text-[#636366]">
                  <span>✓ Imagen lista (con cristal legible encima)</span>
                  <button
                    type="button"
                    onClick={() => setBackgroundImageUrl("")}
                    className="text-[#FF3B30] font-semibold hover:underline"
                  >
                    Quitar
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Frente */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Frente (Pregunta o Concepto) *
          </label>
          <textarea
            rows={2}
            required
            lang="es"
            spellCheck={true}
            value={front}
            onChange={createChangeHandler(front, setFront)}
            onKeyDown={createKeyDownHandler(front, setFront)}
            onBlur={createBlurHandler(setFront)}
            placeholder="Ej. ¿Qué establece el Teorema Fundamental del Cálculo?"
            className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
          />
        </div>

        {/* Reverso */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Reverso (Respuesta o Explicación) *
          </label>
          <textarea
            rows={3}
            required
            lang="es"
            spellCheck={true}
            value={back}
            onChange={createChangeHandler(back, setBack)}
            onKeyDown={createKeyDownHandler(back, setBack)}
            onBlur={createBlurHandler(setBack)}
            placeholder="Ej. Conecta derivación e integración: ∫ₐᵇ f(x)dx = F(b) - F(a)."
            className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
          />
        </div>

        {/* Pista opcional */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Pista opcional (se revela antes de voltear)
          </label>
          <input
            type="text"
            lang="es"
            spellCheck={true}
            value={hint}
            onChange={createChangeHandler(hint, setHint)}
            onKeyDown={createKeyDownHandler(hint, setHint)}
            onBlur={createBlurHandler(setHint)}
            placeholder="Ej. Relaciona la antiderivada F en los extremos a y b"
            className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
          />
        </div>

        {/* Materia opcional y Mazo opcional */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#636366] block">
              Materia (opcional)
            </label>
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
            >
              <option value="">Sin materia (General)</option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.emoji} {sub.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#636366] block">
              Mazo (opcional)
            </label>
            <select
              value={deckId}
              onChange={(e) => setDeckId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
            >
              <option value="">Sin mazo (Bandeja general)</option>
              {decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.emoji} {d.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Etiquetas */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[#636366] block">
            Etiquetas (separadas por coma, opcional)
          </label>
          <input
            type="text"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="Ej. parcial, integrales, fórmula"
            className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 text-sm text-[#1C1C1E] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/30"
          />
        </div>

        {error && (
          <p className="text-xs font-semibold text-[#D70015] bg-[#FF3B30]/10 px-3.5 py-2.5 rounded-xl">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-black/5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-2xl bg-[#F2F2F7] text-xs font-semibold text-[#3A3A3C] hover:bg-black/10"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-2 shadow-xs disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Guardando...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>{isEdit ? "Guardar cambios" : "Crear Flashcard"}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
