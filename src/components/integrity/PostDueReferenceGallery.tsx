"use client";

import { useEffect, useState } from "react";
import {
  Lock,
  Unlock,
  BookOpenCheck,
  Clock,
  Loader2,
  AlertCircle,
  UserCheck,
} from "lucide-react";

export interface ReferenceGalleryItem {
  id: string;
  attributionLabel: string;
  approachSummary: string;
  contentText: string;
  submittedAt?: string | null;
}

export interface PostDueReferenceGalleryProps {
  taskId: string;
  unlocksAtIso?: string | null;
  isUnlocked: boolean;
}

export function PostDueReferenceGallery({
  taskId,
  unlocksAtIso = null,
  isUnlocked,
}: PostDueReferenceGalleryProps) {
  const [opened, setOpened] = useState(false);
  const [loading, setLoading] = useState(false);
  const [serverLocked, setServerLocked] = useState(!isUnlocked);
  const [serverUnlocksAt, setServerUnlocksAt] = useState<string | null>(unlocksAtIso);
  const [formattedUnlock, setFormattedUnlock] = useState<string | null>(null);
  const [items, setItems] = useState<ReferenceGalleryItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setServerLocked(!isUnlocked);
    setServerUnlocksAt(unlocksAtIso);
  }, [isUnlocked, unlocksAtIso]);

  useEffect(() => {
    if (!serverUnlocksAt) {
      setFormattedUnlock(null);
      return;
    }
    try {
      const date = new Date(serverUnlocksAt);
      if (!Number.isNaN(date.getTime())) {
        setFormattedUnlock(
          new Intl.DateTimeFormat("es-CO", {
            dateStyle: "medium",
            timeStyle: "short",
          }).format(date)
        );
      }
    } catch {
      setFormattedUnlock(null);
    }
  }, [serverUnlocksAt]);

  const fetchGallery = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/tasks/${encodeURIComponent(taskId)}/reference-gallery`
      );
      const json = await res.json().catch(() => null);

      if (res.status === 403 || json?.locked) {
        setServerLocked(true);
        if (json?.unlocksAtIso) {
          setServerUnlocksAt(json.unlocksAtIso);
        }
        setItems([]);
        return;
      }

      if (!res.ok) {
        throw new Error(json?.error || "No se pudo cargar la galería de referencia.");
      }

      setServerLocked(false);
      setItems(Array.isArray(json?.items) ? json.items : []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : "No se pudo abrir la galería en este momento."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleToggleOpen = () => {
    const next = !opened;
    setOpened(next);
    if (next && !serverLocked && items.length === 0) {
      void fetchGallery();
    }
  };

  if (serverLocked) {
    return (
      <section
        aria-label="Galería de referencia bloqueada"
        className="rounded-3xl border border-black/10 bg-white p-4 shadow-sm sm:p-5"
      >
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#F2F2F7] text-[#636366]">
            <Lock className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-base font-bold text-[#1C1C1E]">
                Galería de referencia post-cierre
              </h4>
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#B25E00] dark:bg-amber-500/15 dark:text-amber-300">
                <Clock className="h-3 w-3 shrink-0" />
                <span>Bloqueada hasta el cierre</span>
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#636366]">
              Para cuidar el trabajo propio de cada estudiante, las soluciones autorizadas por compañeros solo se desbloquean cuando vence el plazo de entrega
              {formattedUnlock ? ` (${formattedUnlock})` : ""}.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Galería de referencia"
      className="rounded-3xl border border-black/10 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-[#248A3D] dark:bg-emerald-500/15 dark:text-emerald-300">
            <Unlock className="h-5 w-5" />
          </div>
          <div>
            <h4 className="text-base font-bold text-[#1C1C1E]">
              Galería de referencia del grupo
            </h4>
            <p className="mt-0.5 text-xs text-[#636366]">
              Entregas compartidas voluntariamente después de la fecha límite.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleToggleOpen}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-black/10 bg-[#F2F2F7] px-4 py-2 text-xs font-semibold text-[#1C1C1E] hover:bg-black/5"
        >
          <BookOpenCheck className="h-4 w-4 shrink-0 text-[#007AFF]" />
          <span>{opened ? "Ocultar galería" : "Ver soluciones de referencia"}</span>
        </button>
      </div>

      {opened && (
        <div className="mt-4 space-y-3 border-t border-black/5 pt-4">
          {loading ? (
            <div className="flex items-center gap-2 py-4 text-xs font-medium text-[#636366]">
              <Loader2 className="h-4 w-4 animate-spin text-[#007AFF]" />
              <span>Cargando entregas compartidas...</span>
            </div>
          ) : errorMsg ? (
            <div className="flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-[#D70015] dark:bg-red-500/15 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl bg-[#F2F2F7] p-4 text-xs text-[#636366]">
              Aún no hay entregas autorizadas para compartir en esta actividad.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {items.map((item) => (
                <article
                  key={item.id}
                  className="rounded-2xl border border-black/10 bg-[#F2F2F7] p-3.5 sm:p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[#1C1C1E]">
                      <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#007AFF]" />
                      <span>{item.attributionLabel || "Compañero anónimo"}</span>
                    </span>
                  </div>
                  {item.approachSummary && (
                    <p className="mt-2 break-words text-xs font-semibold text-[#3A3A3C]">
                      Enfoque: {item.approachSummary}
                    </p>
                  )}
                  <p className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-white p-3 text-xs leading-relaxed text-[#1C1C1E]">
                    {item.contentText}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
