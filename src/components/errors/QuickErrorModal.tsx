"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, X, Loader2, Check } from "lucide-react";
import { createErrorLogAction } from "@/server/actions";
import { useSpanishAutocorrect } from "@/hooks/useSpanishAutocorrect";

export interface ErrorModalSubjectOption {
  id: string;
  name: string;
  emoji: string;
  color: string;
}

export interface ErrorModalNoteOption {
  id: string;
  title: string;
  subjectId: string;
}

interface QuickErrorModalProps {
  isOpen: boolean;
  onClose: () => void;
  subjects: ErrorModalSubjectOption[];
  notes: ErrorModalNoteOption[];
  defaultSubjectId?: string;
  defaultNoteId?: string;
  onCreated?: () => void;
}

const QUICK_REASONS = [
  "Confundí el concepto",
  "Error de fórmula o signo",
  "Leí rápido la pregunta",
  "Olvidé un paso clave",
];

export function QuickErrorModal({
  isOpen,
  onClose,
  subjects,
  notes,
  defaultSubjectId,
  defaultNoteId,
  onCreated,
}: QuickErrorModalProps) {
  const { createChangeHandler, createKeyDownHandler } = useSpanishAutocorrect();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const initialSubjectId = defaultSubjectId || subjects[0]?.id || "";
  const [subjectId, setSubjectId] = useState(initialSubjectId);
  const [noteId, setNoteId] = useState(defaultNoteId || "");
  const [conceptLabel, setConceptLabel] = useState("");
  const [whatIAnswered, setWhatIAnswered] = useState("");
  const [correctAnswer, setCorrectAnswer] = useState("");
  const [whyWrong, setWhyWrong] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const draftKey = `misapuntesu_error_draft_${defaultSubjectId || "today"}`;

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    if (defaultSubjectId) setSubjectId(defaultSubjectId);
    if (defaultNoteId) setNoteId(defaultNoteId);

    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (!defaultSubjectId && parsed.subjectId) setSubjectId(parsed.subjectId);
        if (!defaultNoteId && parsed.noteId) setNoteId(parsed.noteId);
        if (parsed.conceptLabel) setConceptLabel(parsed.conceptLabel);
        if (parsed.whatIAnswered) setWhatIAnswered(parsed.whatIAnswered);
        if (parsed.correctAnswer) setCorrectAnswer(parsed.correctAnswer);
        if (parsed.whyWrong) setWhyWrong(parsed.whyWrong);
      }
    } catch {
      // ignore invalid draft
    }
  }, [isOpen, defaultSubjectId, defaultNoteId, draftKey]);

  useEffect(() => {
    if (!isOpen) return;
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({
          subjectId,
          noteId,
          conceptLabel,
          whatIAnswered,
          correctAnswer,
          whyWrong,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [isOpen, draftKey, subjectId, noteId, conceptLabel, whatIAnswered, correctAnswer, whyWrong]);

  if (!isOpen) return null;

  const subjectNotes = notes.filter((n) => n.subjectId === subjectId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!subjectId) {
      setErrorMsg("Selecciona una materia primero.");
      return;
    }
    if (!whatIAnswered.trim() || !correctAnswer.trim() || !whyWrong.trim()) {
      setErrorMsg("Completa qué respondiste, lo correcto y por qué te equivocaste.");
      return;
    }

    startTransition(async () => {
      const res = await createErrorLogAction({
        subjectId,
        noteId: noteId || null,
        conceptLabel: conceptLabel.trim() || undefined,
        whatIAnswered: whatIAnswered.trim(),
        correctAnswer: correctAnswer.trim(),
        whyWrong: whyWrong.trim(),
      });

      if (!res.success) {
        setErrorMsg(res.error || "No se pudo guardar el error.");
        return;
      }

      try {
        localStorage.removeItem(draftKey);
        const backupKey = `misapuntesu_error_logs_${subjectId}`;
        const prev = JSON.parse(localStorage.getItem(backupKey) || "[]");
        const next = [res.data, ...(Array.isArray(prev) ? prev : [])].slice(0, 50);
        localStorage.setItem(backupKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }

      setWhatIAnswered("");
      setCorrectAnswer("");
      setWhyWrong("");
      setConceptLabel("");
      if (!defaultNoteId) setNoteId("");
      onCreated?.();
      onClose();
      router.refresh();
    });
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 pb-[calc(env(safe-area-inset-bottom,12px)+16px)] sm:pb-6 shadow-2xl border border-black/10 space-y-4 animate-in slide-in-from-bottom-6 sm:zoom-in-95 duration-200 max-h-[90dvh] overflow-y-auto"
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-black/15 mx-auto -mt-1 mb-1" aria-hidden="true" />
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <AlertTriangle className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-base font-bold text-[#1C1C1E]">Registrar error rápido</h3>
              <p className="text-[11px] text-[#8E8E93]">Guárdalo en menos de 10 segundos</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#8E8E93] hover:text-[#1C1C1E] hover:bg-black/5"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {!defaultSubjectId && (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#8E8E93]">Materia</label>
              <select
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setNoteId("");
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] border border-black/5 focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
              >
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.emoji} {sub.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#8E8E93]">
              Concepto relacionado (apunte)
            </label>
            <select
              value={noteId}
              onChange={(e) => setNoteId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] border border-black/5 focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
            >
              <option value="">Sin apunte específico (escribir concepto)</option>
              {subjectNotes.map((n) => (
                <option key={n.id} value={n.id}>
                  📝 {n.title}
                </option>
              ))}
            </select>
            {!noteId && (
              <input
                type="text"
                lang="es"
                spellCheck={true}
                placeholder="Ej: Regla de la cadena / Derivadas"
                value={conceptLabel}
                onChange={createChangeHandler(conceptLabel, setConceptLabel)}
                onKeyDown={createKeyDownHandler(conceptLabel, setConceptLabel)}
                className="w-full mt-1.5 px-3.5 py-2 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
              />
            )}
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-rose-600">¿Qué respondí?</label>
            <textarea
              rows={2}
              required
              lang="es"
              spellCheck={true}
              placeholder="Lo que escribiste o pensaste en el ejercicio/parcial..."
              value={whatIAnswered}
              onChange={createChangeHandler(whatIAnswered, setWhatIAnswered)}
              onKeyDown={createKeyDownHandler(whatIAnswered, setWhatIAnswered)}
              className="w-full px-3.5 py-2 rounded-xl bg-rose-50/50 border border-rose-200/70 text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden focus:ring-2 focus:ring-rose-500/20 resize-none"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-emerald-700">¿Cuál era lo correcto?</label>
            <textarea
              rows={2}
              required
              lang="es"
              spellCheck={true}
              placeholder="La respuesta o procedimiento correcto..."
              value={correctAnswer}
              onChange={createChangeHandler(correctAnswer, setCorrectAnswer)}
              onKeyDown={createKeyDownHandler(correctAnswer, setCorrectAnswer)}
              className="w-full px-3.5 py-2 rounded-xl bg-emerald-50/50 border border-emerald-200/70 text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 resize-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#8E8E93]">¿Por qué me equivoqué?</label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setWhyWrong(reason)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                    whyWrong === reason
                      ? "bg-[#1C1C1E] text-white border-[#1C1C1E]"
                      : "bg-[#F2F2F7] text-[#1C1C1E] border-black/5 hover:bg-black/5"
                  }`}
                >
                  {reason}
                </button>
              ))}
            </div>
            <input
              type="text"
              required
              lang="es"
              spellCheck={true}
              placeholder="Ej: Olvidé multiplicar por la derivada interna"
              value={whyWrong}
              onChange={createChangeHandler(whyWrong, setWhyWrong)}
              onKeyDown={createKeyDownHandler(whyWrong, setWhyWrong)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#F2F2F7] text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-hidden focus:ring-2 focus:ring-[#007AFF]/20"
            />
          </div>

          {errorMsg && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-[#8E8E93] hover:bg-black/5"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="min-h-[44px] flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-[#0062CC] disabled:opacity-60 transition-colors"
            >
              {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>{isPending ? "Guardando..." : "Guardar error"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
