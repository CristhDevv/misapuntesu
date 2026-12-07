"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Check, Loader2 } from "lucide-react";
import { enqueueOfflineMutation } from "@/lib/offline/sync-queue";
import type { FrictionSignalType } from "@/lib/telemetry";

export interface FrictionLostButtonProps {
  subjectId: string;
  cohortId?: string | null;
  sessionId?: string | null;
  subtopicId?: string | null;
  taskId?: string | null;
  rubricCriterionId?: string | null;
  signalType?: FrictionSignalType;
  targetKey: string;
  label?: string;
  compact?: boolean;
  onSent?: () => void;
}

const COOLDOWN_MS = 5 * 60 * 1000;

function createClientEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `evt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getCooldownStorageKey(signalType: FrictionSignalType, targetKey: string): string {
  return `misapuntesu_friction_cd_${signalType}_${targetKey}`;
}

export function FrictionLostButton({
  subjectId,
  cohortId = null,
  sessionId = null,
  subtopicId = null,
  taskId = null,
  rubricCriterionId = null,
  signalType = "LOST_HERE",
  targetKey,
  label = "Aquí me perdí",
  compact = false,
  onSent,
}: FrictionLostButtonProps) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [queuedOffline, setQueuedOffline] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(getCooldownStorageKey(signalType, targetKey));
      if (!raw) {
        setSent(false);
        return;
      }
      const expiresAt = Number(raw);
      if (Number.isFinite(expiresAt) && Date.now() < expiresAt) {
        setSent(true);
      } else {
        localStorage.removeItem(getCooldownStorageKey(signalType, targetKey));
        setSent(false);
      }
    } catch {
      setSent(false);
    }
  }, [signalType, targetKey]);

  const markSentWithCooldown = (offline: boolean) => {
    setSent(true);
    setQueuedOffline(offline);
    setErrorMsg(null);
    try {
      localStorage.setItem(
        getCooldownStorageKey(signalType, targetKey),
        String(Date.now() + COOLDOWN_MS)
      );
    } catch {
      // ignore storage errors
    }
    onSent?.();
  };

  const handlePress = async () => {
    if (sending || sent) return;
    setSending(true);
    setErrorMsg(null);

    const clientEventId = createClientEventId();
    const payload = {
      subjectId,
      cohortId: cohortId ?? undefined,
      sessionId: sessionId ?? undefined,
      subtopicId: subtopicId ?? undefined,
      taskId: taskId ?? undefined,
      rubricCriterionId: rubricCriterionId ?? undefined,
      signalType,
      targetKey,
      clientEventId,
    };

    try {
      const isOnline = typeof navigator === "undefined" ? true : navigator.onLine;
      if (!isOnline) {
        await enqueueOfflineMutation({
          idempotencyKey: clientEventId,
          type: "FRICTION_LOST",
          payload,
        });
        markSentWithCooldown(true);
        return;
      }

      const res = await fetch("/api/telemetry/friction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        if (res.status >= 500) {
          await enqueueOfflineMutation({
            idempotencyKey: clientEventId,
            type: "FRICTION_LOST",
            payload,
          });
          markSentWithCooldown(true);
          return;
        }
        const json = await res.json().catch(() => null);
        throw new Error(json?.error || "No se pudo enviar la señal.");
      }

      markSentWithCooldown(false);
    } catch (err) {
      try {
        await enqueueOfflineMutation({
          idempotencyKey: clientEventId,
          type: "FRICTION_LOST",
          payload,
        });
        markSentWithCooldown(true);
      } catch {
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : "No se pudo registrar tu señal. Intenta de nuevo."
        );
      }
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <div className="inline-flex flex-wrap items-center gap-1.5">
        <span
          role="status"
          className={`inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 font-medium text-[#248A3D] dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300 ${
            compact ? "min-h-[40px] px-3 py-1 text-xs" : "min-h-[44px] px-3.5 py-2 text-xs"
          }`}
        >
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span>
            {queuedOffline
              ? "Señal anónima guardada sin conexión"
              : "Señal anónima enviada"}
          </span>
        </span>
      </div>
    );
  }

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={handlePress}
        disabled={sending}
        aria-label={`${label} (anónimo)`}
        className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 font-semibold text-[#B25E00] transition-colors hover:bg-amber-100/80 active:scale-[0.98] disabled:opacity-60 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25 ${
          compact ? "min-h-[40px] px-3 py-1.5 text-xs" : "min-h-[44px] px-4 py-2 text-sm"
        }`}
      >
        {sending ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        ) : (
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{sending ? "Enviando..." : label}</span>
      </button>
      {errorMsg && (
        <span className="text-[11px] font-medium text-[#D70015] dark:text-red-400">
          {errorMsg}
        </span>
      )}
    </div>
  );
}
