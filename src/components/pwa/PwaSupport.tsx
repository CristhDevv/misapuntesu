"use client";

import { useEffect, useRef, useState } from "react";
import { Download, RefreshCw, Share, Sparkles, X } from "lucide-react";
import {
  OFFLINE_SYNC_COMPLETE_EVENT,
  emitOfflineStateChanged,
} from "@/lib/offline/db";
import { initOfflineSyncListeners } from "@/lib/offline/sync-queue";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function PwaSupport() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIosInstallable, setIsIosInstallable] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);

  // Detección de nuevas actualizaciones desplegadas
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const initialVersionRef = useRef<string | null>(null);
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let cancelled = false;

    const checkServerVersion = async () => {
      if (!navigator.onLine) return;
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { version?: string };
        const latest = data?.version;
        if (!latest || cancelled) return;

        if (!initialVersionRef.current) {
          initialVersionRef.current = latest;
        } else if (latest !== initialVersionRef.current) {
          setUpdateAvailable(true);
        }
      } catch {
        // Silencioso si no hay red
      }
    };

    checkServerVersion();

    // Registro único consolidado de /sw.js y escucha de mensajes de sincronización offline
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === "OFFLINE_SYNC_COMPLETE") {
        emitOfflineStateChanged();
        window.dispatchEvent(
          new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, { detail: event.data })
        );
      }
    };

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((reg) => {
          if (cancelled) return;
          swRegRef.current = reg;
          if (reg.waiting) {
            setUpdateAvailable(true);
          }
          reg.addEventListener("updatefound", () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener("statechange", () => {
              if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
                setUpdateAvailable(true);
              }
            });
          });
        })
        .catch(() => {
          // Silencioso si el entorno bloquea SW
        });
    }

    const cleanupOfflineSync = initOfflineSyncListeners();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        checkServerVersion();
        swRegRef.current?.update().catch(() => {});
      }
    };

    const interval = setInterval(() => {
      checkServerVersion();
      swRegRef.current?.update().catch(() => {});
    }, 60 * 1000);

    document.addEventListener("visibilitychange", handleVisibility);

    // Detección de instalación PWA (Chrome/Android e iOS Safari)
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;

    let listenersAttached = false;
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsDismissed(true);
    };

    if (!isStandalone) {
      let alreadyDismissed = false;
      try {
        if (sessionStorage.getItem("misapuntesu_pwa_dismissed") === "1") {
          alreadyDismissed = true;
          setIsDismissed(true);
        }
      } catch {
        // Ignore storage errors
      }

      if (!alreadyDismissed) {
        listenersAttached = true;
        window.addEventListener("beforeinstallprompt", handleBeforeInstall);
        window.addEventListener("appinstalled", handleAppInstalled);

        const ua = window.navigator.userAgent;
        const isIos = /iPad|iPhone|iPod/.test(ua);
        const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
        if (isIos && isSafari) {
          setIsIosInstallable(true);
        }
      }
    }

    return () => {
      cancelled = true;
      clearInterval(interval);
      cleanupOfflineSync();
      document.removeEventListener("visibilitychange", handleVisibility);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
      }
      if (listenersAttached) {
        window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
        window.removeEventListener("appinstalled", handleAppInstalled);
      }
    };
  }, []);

  const handleForceUpdate = async () => {
    setIsUpdating(true);
    try {
      if ("serviceWorker" in navigator) {
        const reg = swRegRef.current || (await navigator.serviceWorker.getRegistration());
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: "SKIP_WAITING" });
        }
      }
      // Borrar únicamente cachés de app shell y estáticos; NUNCA borrar misapuntesu-audio-*
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter(
              (k) =>
                k.startsWith("misapuntesu-static-") ||
                k.startsWith("misapuntesu-shell-")
            )
            .map((k) => caches.delete(k))
        );
      }
    } catch {
      // Continuar con recarga aunque falle limpieza
    }
    window.location.reload();
  };

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setDeferredPrompt(null);
    }
  };

  const handleDismiss = () => {
    setIsDismissed(true);
    try {
      sessionStorage.setItem("misapuntesu_pwa_dismissed", "1");
    } catch {
      // Ignore
    }
  };

  const showInstallBanner = !isDismissed && (Boolean(deferredPrompt) || isIosInstallable);

  if (!updateAvailable && !showInstallBanner) {
    return null;
  }

  return (
    <>
      {updateAvailable && (
        <div
          role="status"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-2rem)] max-w-md animate-in fade-in slide-in-from-top-3 duration-200"
        >
          <div className="bg-[#1C1C1E]/95 backdrop-blur-2xl text-white border border-white/15 rounded-2xl shadow-2xl px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-[#007AFF] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-white" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold leading-tight">
                  Nueva actualización disponible
                </p>
                <p className="text-[11px] text-white/75 leading-tight mt-0.5 truncate">
                  Hay mejoras nuevas listas en MisApuntesU.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleForceUpdate}
              disabled={isUpdating}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-all active:scale-95 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isUpdating ? "animate-spin" : ""}`} />
              <span>{isUpdating ? "Actualizando..." : "Actualizar ahora"}</span>
            </button>
          </div>
        </div>
      )}

      {showInstallBanner && (
        <div className="fixed bottom-20 md:bottom-5 right-4 z-50 max-w-xs sm:max-w-sm animate-in fade-in slide-in-from-bottom-3 duration-300">
          <div className="bg-white/90 backdrop-blur-xl border border-black/10 rounded-2xl shadow-lg p-3.5 flex items-center gap-3">
            <img
              src="/icons/icon-192.png"
              alt="MisApuntesU"
              className="w-10 h-10 rounded-xl shrink-0 shadow-2xs"
            />

            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#1C1C1E] truncate">Instalar MisApuntesU</p>
              {deferredPrompt ? (
                <p className="text-[11px] text-[#636366] leading-tight mt-0.5">
                  Úsala como aplicación directa en tu dispositivo.
                </p>
              ) : (
                <p className="text-[11px] text-[#636366] leading-tight mt-0.5 flex items-center gap-1 flex-wrap">
                  <span>Toca</span>
                  <Share className="w-3 h-3 text-[#007AFF] inline" />
                  <span>y luego «Añadir a inicio».</span>
                </p>
              )}
            </div>

            {deferredPrompt && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="min-h-[36px] px-3 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-all active:scale-95"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Instalar</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDismiss}
              className="p-1.5 rounded-lg text-[#8E8E93] hover:text-[#1C1C1E] hover:bg-black/5 shrink-0 transition-colors"
              aria-label="Cerrar aviso de instalación"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
