"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Bell,
  BellOff,
  BookOpen,
  CheckCircle2,
  Flame,
  GraduationCap,
  Lightbulb,
  RefreshCw,
  Send,
  Shield,
  Sparkles,
  XCircle,
} from "lucide-react";
import type {
  DailyDoseDeliveryMode,
  DailyDoseItemView,
  DailyDoseSummaryView,
} from "@/lib/daily-dose";
import {
  submitDailyDoseAnswerAction,
  updateDailyDosePreferenceAction,
} from "@/server/daily-dose-actions";

interface DailyDoseCardProps {
  initialDose: DailyDoseSummaryView | null;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

export function DailyDoseCard({ initialDose }: DailyDoseCardProps) {
  const [dose, setDose] = useState<DailyDoseSummaryView | null>(initialDose);
  const [activeIndex, setActiveIndex] = useState<number>(() => {
    if (!initialDose || initialDose.items.length === 0) return 0;
    const firstPending = initialDose.items.findIndex((item) => item.status === "PENDING");
    return firstPending >= 0 ? firstPending : 0;
  });
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    itemId: string;
    correct: boolean;
    message: string;
  } | null>(null);

  // Estado de notificaciones Web Push (siempre hidratado en useEffect)
  const [pushState, setPushState] = useState<
    "checking" | "unsupported" | "default" | "granted" | "denied"
  >("checking");
  const [pushSubscribed, setPushSubscribed] = useState<boolean>(
    initialDose?.hasPushSubscription ?? false
  );
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNotice, setPushNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    setDose(initialDose);
  }, [initialDose]);

  useEffect(() => {
    let cancelled = false;
    async function inspectPushSupport() {
      if (
        typeof window === "undefined" ||
        !("Notification" in window) ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window)
      ) {
        if (!cancelled) setPushState("unsupported");
        return;
      }

      const perm = Notification.permission;
      if (!cancelled) {
        setPushState(perm === "granted" ? "granted" : perm === "denied" ? "denied" : "default");
      }

      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && !cancelled) {
          const existing = await reg.pushManager.getSubscription();
          if (existing) {
            setPushSubscribed(true);
          }
        }
      } catch {
        // Ignorar errores de inspección en navegadores restringidos
      }
    }

    void inspectPushSupport();
    return () => {
      cancelled = true;
    };
  }, []);

  const currentItem: DailyDoseItemView | null = useMemo(() => {
    if (!dose || dose.items.length === 0) return null;
    return dose.items[activeIndex] ?? dose.items[0] ?? null;
  }, [dose, activeIndex]);

  if (!dose) return null;

  const totalItems = dose.items.length;
  const completedAll = totalItems > 0 && dose.completedCount >= totalItems;

  async function handleAnswerQuiz(item: DailyDoseItemView, optionId: string) {
    if (submittingId) return;
    setSubmittingId(item.id);
    setFeedback(null);
    try {
      const res = await submitDailyDoseAnswerAction(item.id, optionId);
      if (!res.success) {
        throw new Error(res.error);
      }
      const { wasCorrect, explanation, currentStreak } = res.data;

      setDose((prev) => {
        if (!prev) return prev;
        const nextItems = prev.items.map((entry) =>
          entry.id === item.id
            ? {
                ...entry,
                status: (wasCorrect ? "COMPLETED" : "RETRY_TOMORROW") as DailyDoseItemView["status"],
                wasCorrect,
              }
            : entry
        );
        const completedCount = nextItems.filter((entry) => entry.status === "COMPLETED").length;
        const newCompletedCount = nextItems.filter(
          (entry) => entry.kind === "NEW" && entry.status === "COMPLETED"
        ).length;
        const reviewCompletedCount = nextItems.filter(
          (entry) => entry.kind === "REVIEW" && entry.status === "COMPLETED"
        ).length;
        return {
          ...prev,
          currentStreak,
          longestStreak: Math.max(prev.longestStreak, currentStreak),
          completedCount,
          newCompletedCount,
          reviewCompletedCount,
          items: nextItems,
        };
      });

      setFeedback({
        itemId: item.id,
        correct: wasCorrect,
        message: wasCorrect
          ? explanation ||
            "¡Eso es! Lo entendiste súper bien. Lo repasaremos en el momento justo para que no se te olvide."
          : `Casi — ${explanation || "revisa la explicación arriba y mañana lo repasamos otra vez sin perder tu racha."}`,
      });

      if (wasCorrect && dose && dose.items.length > 1) {
        const nextPendingIdx = dose.items.findIndex(
          (candidate) => candidate.id !== item.id && candidate.status === "PENDING"
        );
        if (nextPendingIdx >= 0) {
          setTimeout(() => {
            setActiveIndex(nextPendingIdx);
          }, 1100);
        }
      }
    } catch (err) {
      setFeedback({
        itemId: item.id,
        correct: false,
        message:
          err instanceof Error
            ? err.message
            : "No pudimos guardar tu respuesta. Revisa tu conexión.",
      });
    } finally {
      setSubmittingId(null);
    }
  }

  async function handleEnablePush() {
    if (!dose || pushBusy) return;
    if (!dose.vapidPublicKey) {
      setPushNotice({
        type: "error",
        text: "El servidor aún no tiene configuradas las llaves de notificación.",
      });
      return;
    }

    setPushBusy(true);
    setPushNotice(null);
    try {
      const permission = await Notification.requestPermission();
      setPushState(
        permission === "granted" ? "granted" : permission === "denied" ? "denied" : "default"
      );

      if (permission !== "granted") {
        setPushNotice({
          type: "error",
          text: "Permiso no concedido. Activa las notificaciones en los ajustes del navegador para recibir tus 3 conceptos diarios.",
        });
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        const appServerKey = urlBase64ToUint8Array(dose.vapidPublicKey);
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey.buffer as ArrayBuffer,
        });
      }

      const p256dh = arrayBufferToBase64(subscription.getKey("p256dh"));
      const auth = arrayBufferToBase64(subscription.getKey("auth"));

      const response = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: subscription.endpoint,
          keys: { p256dh, auth },
          userAgent: navigator.userAgent,
        }),
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "No pudimos registrar tu celular.");
      }

      setPushSubscribed(true);
      setPushNotice({
        type: "ok",
        text: "¡Celular conectado! Ya puedes recibir tus 3 dosis diarias directo en Android.",
      });
    } catch (err) {
      setPushNotice({
        type: "error",
        text: err instanceof Error ? err.message : "No se pudo activar las notificaciones.",
      });
    } finally {
      setPushBusy(false);
    }
  }

  async function handleDisablePush() {
    if (pushBusy) return;
    setPushBusy(true);
    setPushNotice(null);
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = registration ? await registration.pushManager.getSubscription() : null;
      const endpoint = subscription?.endpoint;
      if (subscription) {
        await subscription.unsubscribe();
      }

      await fetch("/api/push/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });

      setPushSubscribed(false);
      setPushNotice({
        type: "ok",
        text: "Notificaciones pausadas en este dispositivo.",
      });
    } catch {
      setPushNotice({
        type: "error",
        text: "No pudimos desconectar este dispositivo.",
      });
    } finally {
      setPushBusy(false);
    }
  }

  async function handleSendTestPush() {
    if (pushBusy) return;
    setPushBusy(true);
    setPushNotice(null);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string; sent?: number };
      if (!res.ok) {
        throw new Error(data.error || "No se pudo enviar la prueba.");
      }
      setPushNotice({
        type: "ok",
        text: "¡Listo! Enviamos un concepto de prueba a tu celular.",
      });
    } catch (err) {
      setPushNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Error enviando notificación de prueba.",
      });
    } finally {
      setPushBusy(false);
    }
  }

  async function handleChangeDeliveryMode(mode: DailyDoseDeliveryMode) {
    if (!dose || pushBusy) return;
    setPushBusy(true);
    setPushNotice(null);
    try {
      const slots = mode === "THREE_TIMES_DAY" ? ["08:00", "13:00", "19:00"] : ["08:00"];
      const res = await updateDailyDosePreferenceAction({
        deliveryMode: mode,
        slots,
      });
      if (!res.success) {
        throw new Error(res.error);
      }
      setDose((prev) =>
        prev
          ? {
              ...prev,
              deliveryMode: mode,
              slots,
            }
          : prev
      );
      setPushNotice({
        type: "ok",
        text:
          mode === "THREE_TIMES_DAY"
            ? "Frecuencia cambiada a 3 momentos al día (8:00 a.m., 1:00 p.m. y 7:00 p.m.)."
            : "Frecuencia cambiada a 1 resumen diario (8:00 a.m.).",
      });
    } catch {
      setPushNotice({
        type: "error",
        text: "No pudimos actualizar tu horario.",
      });
    } finally {
      setPushBusy(false);
    }
  }

  return (
    <section
      className="bg-white rounded-3xl p-4 sm:p-5 border border-black/5 shadow-2xs space-y-4"
      data-testid="daily-dose-card"
    >
      {/* Cabecera: Dosis Diaria + Racha + Escudos */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#007AFF]/10 text-[#007AFF]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Dosis Diaria</span>
            </span>
            <span className="text-xs font-medium text-[#8E8E93]">
              {dose.newCompletedCount}/{dose.newTargetCount} nuevos · {dose.reviewCompletedCount}{" "}
              repasos
            </span>
          </div>
          <h2 className="text-base sm:text-lg font-bold text-[#1C1C1E] tracking-tight">
            {completedAll
              ? "¡Completaste tu dosis de hoy!"
              : "Memoriza 3 conceptos clave en 3 minutos"}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-[#FF9500]/10 text-[#C93400] text-xs font-bold"
            data-testid="daily-dose-streak"
            title="Días seguidos practicando"
          >
            <Flame className="w-4 h-4 text-[#FF9500]" />
            <span>
              {dose.currentStreak} {dose.currentStreak === 1 ? "día" : "días"}
            </span>
          </span>
          <span
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-2xl bg-[#F2F2F7] text-[#3A3A3C] text-xs font-semibold"
            title="Escudos automáticos por si algún día no puedes entrar"
          >
            <Shield className="w-3.5 h-3.5 text-[#5856D6]" />
            <span>{dose.streakShields}</span>
          </span>
        </div>
      </div>

      {/* Selector de píldoras de la dosis de hoy */}
      {totalItems > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {dose.items.map((item, idx) => {
              const isActive = currentItem?.id === item.id;
              const isDone = item.status === "COMPLETED";
              const isRetry = item.status === "RETRY_TOMORROW";
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveIndex(idx);
                    setFeedback(null);
                  }}
                  data-testid={`daily-dose-pill-${idx}`}
                  className={`min-h-[44px] px-3 py-2 rounded-2xl text-xs font-semibold transition-all flex items-center gap-1.5 border ${
                    isActive
                      ? "bg-[#1C1C1E] text-white border-[#1C1C1E] shadow-xs"
                      : isDone
                      ? "bg-[#34C759]/10 text-[#1D8A38] border-[#34C759]/25"
                      : isRetry
                      ? "bg-[#FF9500]/10 text-[#B25E00] border-[#FF9500]/25"
                      : "bg-[#F2F2F7] text-[#3A3A3C] border-transparent hover:bg-[#E5E5EA]"
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : isRetry ? (
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <span className="w-4 h-4 rounded-full bg-current/15 inline-flex items-center justify-center text-[11px] font-bold">
                      {idx + 1}
                    </span>
                  )}
                  <span className="truncate max-w-[140px]">{item.title}</span>
                </button>
              );
            })}
          </div>

          {/* Tarjeta del concepto activo */}
          {currentItem && (
            <div
              className="rounded-2xl bg-[#F2F2F7]/75 p-4 space-y-3.5 border border-black/5"
              data-testid="daily-dose-active-item"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide ${
                    currentItem.kind === "REVIEW"
                      ? "bg-[#5856D6]/15 text-[#434190]"
                      : "bg-[#007AFF]/15 text-[#005BBF]"
                  }`}
                >
                  {currentItem.kind === "REVIEW" ? "Repaso activo" : "Concepto nuevo"}
                </span>
                {currentItem.status === "COMPLETED" && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D8A38]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Dominado hoy</span>
                  </span>
                )}
              </div>

              <h3 className="text-base sm:text-lg font-bold text-[#1C1C1E] leading-snug">
                {currentItem.title}
              </h3>

              {/* 1. Significado fácil */}
              <div className="bg-white rounded-2xl p-3.5 border border-black/5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#007AFF]">
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>En palabras simples</span>
                </div>
                <p className="text-sm text-[#1C1C1E] leading-relaxed">
                  {currentItem.plainExplanation}
                </p>
              </div>

              {/* 2. Ejemplo cotidiano + 3. Definición técnica corta */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="bg-white rounded-2xl p-3.5 border border-black/5 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#FF9500]">
                    <Lightbulb className="w-3.5 h-3.5" />
                    <span>Ejemplo de la vida real</span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#3A3A3C] leading-relaxed">
                    {currentItem.everydayExample}
                  </p>
                </div>

                <div className="bg-white rounded-2xl p-3.5 border border-black/5 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#5856D6]">
                    <GraduationCap className="w-3.5 h-3.5" />
                    <span>Para usar en parciales</span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#3A3A3C] leading-relaxed">
                    {currentItem.technicalDefinition}
                  </p>
                </div>
              </div>

              {/* 4. Chequeo rápido (15s) */}
              <div className="bg-white rounded-2xl p-3.5 border border-black/5 space-y-2.5">
                <div className="text-xs font-bold text-[#1C1C1E]">
                  Pruébame (15 segundos): {currentItem.quickQuiz.prompt}
                </div>

                <div className="grid grid-cols-1 gap-2">
                  {currentItem.quickQuiz.options.map((opt) => {
                    const isAnswered = currentItem.status !== "PENDING";
                    const isCorrectOption = opt.id === currentItem.quickQuiz.correctOptionId;
                    const disabled = isAnswered || submittingId === currentItem.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => handleAnswerQuiz(currentItem, opt.id)}
                        data-testid={`daily-dose-option-${opt.id}`}
                        className={`min-h-[44px] w-full text-left px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium border transition-all flex items-center justify-between gap-2 ${
                          isAnswered && isCorrectOption
                            ? "bg-[#34C759]/12 border-[#34C759]/40 text-[#1D8A38]"
                            : "bg-[#F9F9FB] border-black/8 text-[#1C1C1E] hover:bg-[#F2F2F7] disabled:opacity-80"
                        }`}
                      >
                        <span>{opt.text}</span>
                        {isAnswered && isCorrectOption && (
                          <CheckCircle2 className="w-4 h-4 text-[#34C759] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {feedback && feedback.itemId === currentItem.id && (
                  <div
                    data-testid="daily-dose-feedback"
                    className={`rounded-xl p-3 text-xs font-medium flex items-start gap-2 ${
                      feedback.correct
                        ? "bg-[#34C759]/12 text-[#1D8A38]"
                        : "bg-[#FF9500]/12 text-[#9A4D00]"
                    }`}
                  >
                    {feedback.correct ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{feedback.message}</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="rounded-2xl bg-[#F2F2F7]/80 p-4 text-xs sm:text-sm text-[#3A3A3C]">
          Aún no tienes conceptos registrados en tus materias. Cuando agregues temas de estudio o tu
          agente sincronice el mapa de aprendizaje, aquí te aparecerán 3 conceptos diarios para
          memorizar paso a paso.
        </div>
      )}

      {/* Barra de Notificaciones Android PWA */}
      <div className="rounded-2xl bg-[#F2F2F7]/70 p-3.5 border border-black/5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {pushSubscribed ? (
              <Bell className="w-4 h-4 text-[#34C759] shrink-0" />
            ) : (
              <BellOff className="w-4 h-4 text-[#8E8E93] shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1C1C1E]">
                Notificaciones al celular (Android)
              </p>
              <p className="text-[11px] text-[#6E6E73]">
                {pushState === "unsupported"
                  ? "Instala la app en tu Android (Chrome → Agregar a pantalla de inicio) para recibir avisos."
                  : pushSubscribed
                  ? dose.deliveryMode === "THREE_TIMES_DAY"
                    ? "Activas: 3 avisos diarios (8:00 a.m., 1:00 p.m. y 7:00 p.m.)."
                    : "Activas: 1 aviso diario (8:00 a.m.)."
                  : "Recibe 1 concepto fácil cada vez sin abrir la app."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {pushState !== "unsupported" && (
              <>
                {!pushSubscribed ? (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={handleEnablePush}
                    data-testid="enable-push-btn"
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-[#0066D6] transition-colors disabled:opacity-50"
                  >
                    {pushBusy ? "Conectando..." : "Activar avisos en mi celular"}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleSendTestPush}
                      data-testid="test-push-btn"
                      className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-black/10 text-[#1C1C1E] text-xs font-semibold hover:bg-[#F2F2F7] transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5 text-[#007AFF]" />
                      <span>Enviar prueba al celular</span>
                    </button>
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleDisablePush}
                      className="min-h-[44px] px-3 py-2 rounded-xl bg-transparent text-[#8E8E93] text-xs font-medium hover:text-[#1C1C1E]"
                    >
                      Pausar
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {/* Selector de frecuencia */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-black/5">
          <span className="text-[11px] font-medium text-[#6E6E73]">Frecuencia:</span>
          <button
            type="button"
            disabled={pushBusy}
            onClick={() => handleChangeDeliveryMode("THREE_TIMES_DAY")}
            className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
              dose.deliveryMode === "THREE_TIMES_DAY"
                ? "bg-[#1C1C1E] text-white"
                : "bg-white text-[#3A3A3C] border border-black/8"
            }`}
          >
            3 al día (8am · 1pm · 7pm)
          </button>
          <button
            type="button"
            disabled={pushBusy}
            onClick={() => handleChangeDeliveryMode("ONCE_DAILY")}
            className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
              dose.deliveryMode === "ONCE_DAILY"
                ? "bg-[#1C1C1E] text-white"
                : "bg-white text-[#3A3A3C] border border-black/8"
            }`}
          >
            1 al día (8am)
          </button>
        </div>

        {pushNotice && (
          <p
            className={`text-xs font-medium px-3 py-2 rounded-xl ${
              pushNotice.type === "ok"
                ? "bg-[#34C759]/12 text-[#1D8A38]"
                : "bg-[#FF3B30]/10 text-[#C62828]"
            }`}
          >
            {pushNotice.text}
          </p>
        )}
      </div>
    </section>
  );
}
