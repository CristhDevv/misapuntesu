"use client";

import { useEffect, useRef, useState } from "react";
import {
  Lock,
  Save,
  CheckCircle2,
  CloudOff,
  Loader2,
  ShieldCheck,
  AlertCircle,
} from "lucide-react";
import { savePrivateDraftAction } from "@/server/antiplagiarism-actions";
import { enqueueOfflineMutation } from "@/lib/offline/sync-queue";
import {
  getLocalDraftOffline,
  saveLocalDraftOffline,
} from "@/lib/offline/pack-manager";

export interface PrivateDraftData {
  contentText: string;
  approachSummary: string;
  status: string;
  galleryOptIn: boolean;
  galleryAttribution: string;
}

export interface PrivateDraftEditorCardProps {
  taskId: string;
  dueAtUtc?: string | Date | null;
  initialDraft?: PrivateDraftData | null;
  onDraftSaved?: (draft: PrivateDraftData) => void;
}

function createDraftMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function PrivateDraftEditorCard({
  taskId,
  dueAtUtc = null,
  initialDraft = null,
  onDraftSaved,
}: PrivateDraftEditorCardProps) {
  const [contentText, setContentText] = useState(initialDraft?.contentText ?? "");
  const [approachSummary, setApproachSummary] = useState(
    initialDraft?.approachSummary ?? ""
  );
  const [status, setStatus] = useState<"DRAFT" | "SUBMITTED">(
    initialDraft?.status === "SUBMITTED" ? "SUBMITTED" : "DRAFT"
  );
  const [galleryOptIn, setGalleryOptIn] = useState(
    Boolean(initialDraft?.galleryOptIn)
  );
  const [galleryAttribution, setGalleryAttribution] = useState<
    "ANONYMOUS" | "FIRST_NAME"
  >(initialDraft?.galleryAttribution === "FIRST_NAME" ? "FIRST_NAME" : "ANONYMOUS");

  const [saving, setSaving] = useState(false);
  const [syncState, setSyncState] = useState<
    "idle" | "saving_local" | "saved_local" | "synced" | "error"
  >("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dueLabel, setDueLabel] = useState<string | null>(null);

  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hydratedRef = useRef(false);

  useEffect(() => {
    if (!dueAtUtc) {
      setDueLabel(null);
      return;
    }
    try {
      const date = dueAtUtc instanceof Date ? dueAtUtc : new Date(dueAtUtc);
      if (!Number.isNaN(date.getTime())) {
        setDueLabel(
          new Intl.DateTimeFormat("es-CO", {
            dateStyle: "medium",
            timeStyle: "short",
          }).format(date)
        );
      }
    } catch {
      setDueLabel(null);
    }
  }, [dueAtUtc]);

  // Recover unsynced offline draft from IndexedDB if present
  useEffect(() => {
    let cancelled = false;
    async function hydrateLocalDraft() {
      try {
        const local = await getLocalDraftOffline(taskId);
        if (!cancelled && local && local.pendingSync) {
          setContentText(local.content);
          if (local.approachSummary) setApproachSummary(local.approachSummary);
          if (local.status === "SUBMITTED" || local.status === "DRAFT") {
            setStatus(local.status);
          }
          if (typeof local.galleryOptIn === "boolean") {
            setGalleryOptIn(local.galleryOptIn);
          }
          if (
            local.galleryAttribution === "FIRST_NAME" ||
            local.galleryAttribution === "ANONYMOUS"
          ) {
            setGalleryAttribution(local.galleryAttribution);
          }
          setSyncState("saved_local");
        }
      } catch {
        // ignore IDB read failures
      } finally {
        if (!cancelled) {
          hydratedRef.current = true;
        }
      }
    }
    hydrateLocalDraft();
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  // Debounced local offline autosave
  useEffect(() => {
    if (!hydratedRef.current) return;
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = setTimeout(async () => {
      try {
        setSyncState("saving_local");
        await saveLocalDraftOffline({
          taskId,
          content: contentText,
          approachSummary,
          status,
          galleryOptIn,
          galleryAttribution,
        });
        setSyncState("saved_local");
      } catch {
        // ignore local autosave error
      }
    }, 900);

    return () => {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
      }
    };
  }, [taskId, contentText, approachSummary, status, galleryOptIn, galleryAttribution]);

  const handleSaveDraft = async () => {
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);

    const nextDraft: PrivateDraftData = {
      contentText,
      approachSummary,
      status,
      galleryOptIn,
      galleryAttribution,
    };

    try {
      await saveLocalDraftOffline({
        taskId,
        content: contentText,
        approachSummary,
        status,
        galleryOptIn,
        galleryAttribution,
      }).catch(() => undefined);

      const isOnline = typeof navigator === "undefined" ? true : navigator.onLine;
      if (!isOnline) {
        await enqueueOfflineMutation({
          idempotencyKey: createDraftMutationId(),
          type: "DRAFT_AUTOSAVE",
          payload: { taskId, ...nextDraft },
        });
        setSyncState("saved_local");
        onDraftSaved?.(nextDraft);
        return;
      }

      const res = await savePrivateDraftAction({
        taskId,
        contentText,
        approachSummary,
        status,
        galleryOptIn,
        galleryAttribution,
      });

      if (!res?.success) {
        throw new Error(res?.error || "No se pudo guardar el borrador.");
      }

      setSyncState("synced");
      onDraftSaved?.(nextDraft);
    } catch (err) {
      const isNetworkLike =
        typeof navigator !== "undefined" && !navigator.onLine;
      if (isNetworkLike) {
        await enqueueOfflineMutation({
          idempotencyKey: createDraftMutationId(),
          type: "DRAFT_AUTOSAVE",
          payload: { taskId, ...nextDraft },
        }).catch(() => undefined);
        setSyncState("saved_local");
        onDraftSaved?.(nextDraft);
      } else {
        setSyncState("error");
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : "No se pudo sincronizar el borrador."
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Mi borrador privado"
      className="rounded-3xl border border-black/10 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-base font-bold text-[#1C1C1E]">Mi borrador privado</h4>
          <p className="mt-0.5 text-xs text-[#636366]">
            Trabaja tu respuesta aquí antes de entregar o auditarla con la rúbrica.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-[#248A3D] dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>Solo tú puedes leer este borrador</span>
        </span>
      </div>

      <div className="mt-4 space-y-3.5">
        <div>
          <label
            htmlFor={`approach-${taskId}`}
            className="mb-1.5 block text-xs font-semibold text-[#3A3A3C]"
          >
            Tu enfoque o idea principal (resumen corto)
          </label>
          <input
            id={`approach-${taskId}`}
            type="text"
            value={approachSummary}
            onChange={(e) => setApproachSummary(e.target.value)}
            placeholder="Ej. Voy a plantear el sistema de ecuaciones y despejar primero la variable y..."
            className="min-h-[44px] w-full rounded-xl border border-black/10 bg-[#F2F2F7] px-3.5 py-2.5 text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:border-[#007AFF] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor={`draft-body-${taskId}`}
            className="mb-1.5 block text-xs font-semibold text-[#3A3A3C]"
          >
            Desarrollo de tu borrador
          </label>
          <textarea
            id={`draft-body-${taskId}`}
            rows={6}
            value={contentText}
            onChange={(e) => setContentText(e.target.value)}
            placeholder="Escribe aquí tu procedimiento, borrador de código, argumentos o notas de entrega..."
            className="w-full rounded-2xl border border-black/10 bg-[#F2F2F7] px-3.5 py-3 text-sm leading-relaxed text-[#1C1C1E] placeholder:text-[#8E8E93] focus:border-[#007AFF] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/5 bg-[#F2F2F7] p-3">
          <span className="text-xs font-semibold text-[#3A3A3C]">Estado de tu texto:</span>
          <div
            role="group"
            aria-label="Estado del borrador"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              onClick={() => setStatus("DRAFT")}
              className={`min-h-[40px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                status === "DRAFT"
                  ? "bg-[#1C1C1E] text-white dark:bg-[#0A84FF]"
                  : "bg-white text-[#3A3A3C] hover:bg-black/5"
              }`}
            >
              Borrador
            </button>
            <button
              type="button"
              onClick={() => setStatus("SUBMITTED")}
              className={`min-h-[40px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                status === "SUBMITTED"
                  ? "bg-[#248A3D] text-white dark:bg-emerald-600"
                  : "bg-white text-[#3A3A3C] hover:bg-black/5"
              }`}
            >
              Entrega final
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-black/5 bg-[#F2F2F7] p-3.5">
          <label className="flex min-h-[40px] cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={galleryOptIn}
              onChange={(e) => setGalleryOptIn(e.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 rounded accent-[#007AFF]"
            />
            <span className="min-w-0 flex-1 text-xs leading-relaxed text-[#1C1C1E]">
              <span className="font-semibold">
                Compartir en galería de referencia solo después del cierre
              </span>
              <span className="mt-0.5 block text-[#636366]">
                {dueLabel
                  ? `Nadie podrá verlo antes de la fecha límite (${dueLabel}).`
                  : "Tus compañeros solo podrán consultarlo cuando cierre la fecha límite."}
              </span>
            </span>
          </label>

          {galleryOptIn && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-6">
              <span className="text-[11px] font-semibold text-[#636366]">
                Mostrar como:
              </span>
              <button
                type="button"
                onClick={() => setGalleryAttribution("ANONYMOUS")}
                className={`min-h-[40px] rounded-xl px-3 py-1 text-xs font-semibold transition-colors ${
                  galleryAttribution === "ANONYMOUS"
                    ? "bg-[#007AFF] text-white"
                    : "bg-white text-[#3A3A3C]"
                }`}
              >
                Anónimo
              </button>
              <button
                type="button"
                onClick={() => setGalleryAttribution("FIRST_NAME")}
                className={`min-h-[40px] rounded-xl px-3 py-1 text-xs font-semibold transition-colors ${
                  galleryAttribution === "FIRST_NAME"
                    ? "bg-[#007AFF] text-white"
                    : "bg-white text-[#3A3A3C]"
                }`}
              >
                Con mi primer nombre
              </button>
            </div>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-[#D70015] dark:bg-red-500/15 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs text-[#636366]">
          {syncState === "synced" && (
            <>
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#248A3D] dark:text-emerald-400" />
              <span>Guardado y sincronizado en tu cuenta</span>
            </>
          )}
          {syncState === "saved_local" && (
            <>
              <CloudOff className="h-4 w-4 shrink-0 text-[#B25E00] dark:text-amber-300" />
              <span>Guardado en tu dispositivo (sin conexión)</span>
            </>
          )}
          {syncState === "saving_local" && <span>Guardando borrador local...</span>}
          {syncState === "idle" && <span>Autoguardado local activo</span>}
        </div>

        <button
          type="button"
          onClick={handleSaveDraft}
          disabled={saving}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl bg-[#007AFF] px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 active:scale-[0.98] disabled:opacity-60"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          ) : syncState === "synced" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <Save className="h-4 w-4 shrink-0" />
          )}
          <span>{saving ? "Guardando..." : "Guardar borrador"}</span>
        </button>
      </div>
    </section>
  );
}
