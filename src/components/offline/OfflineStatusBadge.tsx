"use client";

import Link from "next/link";
import { CloudOff, RefreshCw, CheckCircle2, WifiOff } from "lucide-react";
import { useOfflineStatus } from "@/hooks/useOfflineStatus";

interface OfflineStatusBadgeProps {
  showWhenOnline?: boolean;
  className?: string;
}

export function OfflineStatusBadge({
  showWhenOnline = false,
  className = "",
}: OfflineStatusBadgeProps) {
  const { mounted, isOffline, pendingCount, isSyncing, syncNow } = useOfflineStatus();

  if (!mounted) {
    return null;
  }

  if (!isOffline && pendingCount === 0 && !isSyncing) {
    if (!showWhenOnline) return null;
    return (
      <span
        data-testid="offline-status-badge"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80 ${className}`}
      >
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>En línea</span>
      </span>
    );
  }

  if (isOffline) {
    return (
      <div
        data-testid="offline-status-badge"
        className={`inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-2xl bg-amber-50 border border-amber-200/80 text-[#B25E00] text-xs font-semibold ${className}`}
      >
        <span className="inline-flex items-center gap-1.5">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Sin conexión</span>
        </span>
        {pendingCount > 0 && (
          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-[11px]">
            {pendingCount} {pendingCount === 1 ? "cambio guardado" : "cambios guardados"}
          </span>
        )}
        <Link
          href="/offline"
          className="underline underline-offset-2 text-[11px] font-bold hover:opacity-80"
        >
          Ver descargados
        </Link>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => syncNow()}
      disabled={isSyncing}
      data-testid="offline-status-badge"
      className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#EFF6FF] border border-[#007AFF]/20 text-[#007AFF] text-xs font-semibold transition-all active:scale-95 disabled:opacity-70 ${className}`}
    >
      {isSyncing ? (
        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
      ) : (
        <CloudOff className="w-3.5 h-3.5 shrink-0" />
      )}
      <span>
        {isSyncing
          ? "Sincronizando cambios..."
          : `Sincronizar ${pendingCount} ${pendingCount === 1 ? "cambio" : "cambios"}`}
      </span>
    </button>
  );
}
