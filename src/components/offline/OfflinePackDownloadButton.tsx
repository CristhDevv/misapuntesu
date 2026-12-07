"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  HardDrive,
  Loader2,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { useOfflinePack } from "@/hooks/useOfflinePack";
import { useOfflineStatus } from "@/hooks/useOfflineStatus";
import { estimatePackBreakdown, formatBytesHuman } from "@/lib/offline/pack-estimator";

interface OfflinePackDownloadButtonProps {
  subjectId: string;
  unitLabel?: string | null;
  subjectTitle?: string;
  compact?: boolean;
  className?: string;
}

export function OfflinePackDownloadButton({
  subjectId,
  unitLabel = null,
  subjectTitle,
  compact = false,
  className = "",
}: OfflinePackDownloadButtonProps) {
  const { isOffline } = useOfflineStatus();
  const {
    mounted,
    isDownloaded,
    pack,
    isEstimating,
    isDownloading,
    progress,
    estimate,
    manifest,
    error,
    loadEstimate,
    download,
    cancelDownload,
    remove,
  } = useOfflinePack({ subjectId, unitLabel });

  const [panelOpen, setPanelOpen] = useState(false);
  const [textOnly, setTextOnly] = useState(false);

  const liveEstimate = useMemo(() => {
    if (!manifest) return estimate;
    const audioCapsules = manifest.sessions.flatMap((s) => s.audioCapsules);
    return estimatePackBreakdown({
      textBytes: manifest.estimatedTextBytes,
      audioCapsules,
      textOnly,
    });
  }, [manifest, estimate, textOnly]);

  if (!mounted) {
    return null;
  }

  const handleOpenPanel = async () => {
    const nextOpen = !panelOpen;
    setPanelOpen(nextOpen);
    if (nextOpen && !manifest && !isOffline) {
      await loadEstimate(textOnly);
    }
  };

  const handleDownload = async () => {
    const saved = await download({ textOnly });
    if (saved) {
      setPanelOpen(false);
    }
  };

  const progressText = (() => {
    if (!progress) return "Preparando descarga...";
    if (progress.phase === "audio" && progress.total > 0) {
      return `Descargando ${Math.min(progress.completed + 1, progress.total)}/${progress.total}: ${progress.currentTitle || "audio"}`;
    }
    return progress.currentTitle || "Guardando materiales...";
  })();

  return (
    <div className={`relative min-w-0 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleOpenPanel}
          disabled={isDownloading}
          data-testid="offline-pack-trigger"
          className={`min-h-[44px] px-3.5 py-2 rounded-2xl border text-xs font-semibold inline-flex items-center gap-2 transition-all active:scale-95 ${
            isDownloaded
              ? "bg-emerald-50 border-emerald-200 text-emerald-700"
              : "bg-white border-black/10 text-[#1C1C1E] hover:bg-black/5"
          } ${compact ? "px-3 py-1.5 text-[11px]" : ""}`}
        >
          {isDownloading ? (
            <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[#007AFF]" />
          ) : isDownloaded ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <Download className="w-4 h-4 shrink-0 text-[#007AFF]" />
          )}
          <span className="truncate">
            {isDownloading
              ? "Descargando..."
              : isDownloaded
                ? `Sin conexión (${formatBytesHuman(pack?.estimatedBytes || 0)})`
                : "Descargar para estudiar sin conexión"}
          </span>
        </button>

        {isDownloaded && !isDownloading && (
          <button
            type="button"
            onClick={() => remove()}
            data-testid="offline-pack-remove-btn"
            className="min-h-[44px] px-3 py-2 rounded-2xl border border-black/10 bg-white text-[#636366] hover:text-[#D70015] hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1.5 transition-all active:scale-95"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>Liberar espacio</span>
          </button>
        )}
      </div>

      {panelOpen && (
        <div
          data-testid="offline-pack-panel"
          className="mt-2.5 p-4 rounded-2xl bg-white border border-black/10 shadow-sm space-y-3 max-w-full"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1C1C1E] flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-[#007AFF] shrink-0" />
                <span className="truncate">
                  {subjectTitle
                    ? `Paquete sin conexión · ${subjectTitle}`
                    : unitLabel
                      ? `Paquete sin conexión · ${unitLabel}`
                      : "Paquete de estudio sin conexión"}
                </span>
              </p>
              <p className="text-[11px] text-[#636366] mt-0.5">
                Guarda temas, micro-checks, rúbricas y bloques de estudio en tu dispositivo.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              aria-label="Cerrar panel de descarga"
              className="p-1.5 rounded-lg text-[#8E8E93] hover:text-[#1C1C1E] hover:bg-black/5 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {isEstimating ? (
            <div className="flex items-center gap-2 text-xs text-[#636366] py-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#007AFF]" />
              <span>Calculando tamaño en KB/MB...</span>
            </div>
          ) : liveEstimate ? (
            <div className="p-3 rounded-xl bg-[#F2F2F7] space-y-2">
              <p className="text-xs font-semibold text-[#1C1C1E]">
                {liveEstimate.summaryLabel}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#636366]">
                <span>Textos: {liveEstimate.formattedText}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Volume2 className="w-3 h-3 shrink-0" />
                  <span>
                    {liveEstimate.audioCount}{" "}
                    {liveEstimate.audioCount === 1 ? "audio" : "audios"}:{" "}
                    {liveEstimate.formattedAudio}
                  </span>
                </span>
                <span>·</span>
                <span className="font-bold text-[#1C1C1E]">
                  Total: {liveEstimate.formattedTotal}
                </span>
              </div>
              {liveEstimate.exceedsQuota && (
                <p className="text-[11px] font-semibold text-[#D70015]">
                  El tamaño supera el espacio disponible. Activa «Solo texto (ahorro)» o libera espacio.
                </p>
              )}
            </div>
          ) : isOffline ? (
            <p className="text-xs text-[#B25E00]">
              Sin conexión ahora mismo. Conéctate brevemente para descargar o actualizar este paquete.
            </p>
          ) : null}

          <label className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-black/5 bg-white cursor-pointer select-none min-h-[44px]">
            <div className="min-w-0">
              <span className="text-xs font-semibold text-[#1C1C1E] block">
                Solo texto (ahorro)
              </span>
              <span className="text-[11px] text-[#636366] block">
                Omite las audio-cápsulas para ahorrar datos móviles y almacenamiento.
              </span>
            </div>
            <input
              type="checkbox"
              checked={textOnly}
              onChange={(e) => setTextOnly(e.target.checked)}
              disabled={isDownloading}
              className="w-5 h-5 accent-[#007AFF] rounded shrink-0"
            />
          </label>

          {isDownloading && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#007AFF]">
                <span className="truncate">{progressText}</span>
                {progress && progress.total > 0 && (
                  <span className="shrink-0">
                    {Math.round(
                      (Math.min(progress.completed, progress.total) / progress.total) *
                        100
                    )}
                    %
                  </span>
                )}
              </div>
              <div className="h-2 rounded-full bg-black/5 overflow-hidden">
                <div
                  className="h-full bg-[#007AFF] transition-all duration-300"
                  style={{
                    width:
                      progress && progress.total > 0
                        ? `${Math.min(100, Math.round(((progress.completed + (progress.phase === "done" ? 0 : 0.4)) / progress.total) * 100))}%`
                        : "30%",
                  }}
                />
              </div>
            </div>
          )}

          {error && (
            <p className="text-xs font-medium text-[#D70015] bg-red-50 px-3 py-2 rounded-xl">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {isDownloading ? (
              <button
                type="button"
                onClick={cancelDownload}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-red-50 text-[#D70015] text-xs font-semibold inline-flex items-center gap-1.5 transition-all active:scale-95"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancelar descarga</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleDownload}
                disabled={isOffline || isEstimating}
                data-testid="offline-pack-confirm-btn"
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {isDownloaded ? "Actualizar paquete offline" : "Descargar ahora"}
                </span>
              </button>
            )}

            {isDownloaded && !isDownloading && (
              <button
                type="button"
                onClick={async () => {
                  await remove();
                  setPanelOpen(false);
                }}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-black/10 text-[#636366] hover:text-[#D70015] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Liberar espacio</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
