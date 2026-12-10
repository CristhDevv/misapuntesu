"use client";

import { useState, useTransition } from "react";
import { BellRing, Check, ExternalLink, Radio } from "lucide-react";
import { markCampusAlertReadAction } from "@/server/career-actions";

export interface CampusAlertViewItem {
  id: string;
  title: string;
  summary: string;
  category: string;
  campusUrl: string | null;
  subjectName?: string | null;
  subjectEmoji?: string | null;
  createdAtIso: string;
}

interface CampusRadarCardProps {
  initialAlerts: CampusAlertViewItem[];
}

const CATEGORY_MAP: Array<{
  keys: string[];
  label: string;
  badgeClass: string;
}> = [
  {
    keys: ["FORO", "FORUM"],
    label: "Foro",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200/80",
  },
  {
    keys: ["CAMBIO", "FECHA", "DEADLINE", "DATE_CHANGE"],
    label: "Cambio de fecha",
    badgeClass: "bg-red-50 text-[#D70015] border-red-200/80",
  },
  {
    keys: ["NOTA", "GRADE", "CALIFICACION"],
    label: "Nota",
    badgeClass: "bg-emerald-50 text-[#248A3D] border-emerald-200/80",
  },
  {
    keys: ["MATERIAL", "ARCHIVO", "LECTURA"],
    label: "Material",
    badgeClass: "bg-blue-50 text-[#007AFF] border-blue-200/80",
  },
];

function resolveCategoryBadge(rawCategory: string): {
  label: string;
  badgeClass: string;
} {
  const normalized = rawCategory.trim().toUpperCase();
  const match = CATEGORY_MAP.find((entry) =>
    entry.keys.some((k) => normalized.includes(k))
  );
  if (match) {
    return { label: match.label, badgeClass: match.badgeClass };
  }
  return {
    label: "Aviso",
    badgeClass: "bg-amber-50 text-[#B25E00] border-amber-200/80",
  };
}

export function CampusRadarCard({ initialAlerts }: CampusRadarCardProps) {
  const [alerts, setAlerts] = useState<CampusAlertViewItem[]>(initialAlerts);
  const [, startTransition] = useTransition();

  if (alerts.length === 0) {
    return null;
  }

  const handleMarkRead = (alert: CampusAlertViewItem) => {
    setAlerts((prev) => prev.filter((item) => item.id !== alert.id));
    startTransition(async () => {
      const res = await markCampusAlertReadAction(alert.id).catch(() => null);
      if (!res?.success) {
        setAlerts((prev) =>
          prev.some((item) => item.id === alert.id) ? prev : [alert, ...prev]
        );
      }
    });
  };

  return (
    <section
      data-testid="campus-radar-card"
      aria-label="Novedades del Campus"
      className="apple-card rounded-3xl border border-black/5 bg-white p-4 sm:p-5 shadow-xs space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="p-1.5 rounded-xl bg-[#007AFF]/10 text-[#007AFF]">
            <Radio className="w-4 h-4" />
          </span>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#1C1C1E]">
              Novedades del Campus
            </h2>
            <p className="text-[11px] text-[#8E8E93]">
              Avisos recientes de tus materias sin leer
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-[#007AFF]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#007AFF]">
          <BellRing className="w-3 h-3" />
          <span>{alerts.length}</span>
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5">
        {alerts.map((alert) => {
          const badge = resolveCategoryBadge(alert.category);
          return (
            <div
              key={alert.id}
              className="rounded-2xl border border-black/5 bg-[#F2F2F7]/70 p-3.5 space-y-2 transition-colors hover:bg-[#F2F2F7]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.badgeClass}`}
                  >
                    {badge.label}
                  </span>
                  {alert.subjectName && (
                    <span className="rounded-full bg-white border border-black/5 px-2 py-0.5 text-[11px] font-semibold text-[#3A3A3C] truncate max-w-[200px]">
                      {alert.subjectEmoji || "📚"} {alert.subjectName}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  data-testid={`mark-alert-read-${alert.id}`}
                  onClick={() => handleMarkRead(alert)}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1C1E] border border-black/10 hover:border-[#34C759]/50 hover:text-[#248A3D] transition-all active:scale-95 shrink-0"
                >
                  <Check className="w-3.5 h-3.5 text-[#34C759]" />
                  <span>Visto</span>
                </button>
              </div>

              <div className="space-y-1">
                <h3 className="text-xs sm:text-sm font-bold text-[#1C1C1E] break-words">
                  {alert.title}
                </h3>
                {alert.summary && (
                  <p className="text-xs text-[#3A3A3C] leading-relaxed break-words">
                    {alert.summary}
                  </p>
                )}
              </div>

              {alert.campusUrl && (
                <div className="pt-0.5">
                  <a
                    href={alert.campusUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#007AFF] hover:underline"
                  >
                    <span>Abrir en campus</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
