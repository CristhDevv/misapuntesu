"use client";

import { Coins, Crown, Sparkles, X } from "lucide-react";
import { RARITY_META } from "@/lib/rpg/catalog";
import type { LootDropResult } from "@/lib/rpg/server-state";

interface LootModalProps {
  loot: LootDropResult | null;
  heading?: string;
  onClose: () => void;
}

const SLOT_LABELS: Record<string, string> = {
  WEAPON: "Arma / Códice",
  AMULET: "Amuleto Neural",
  CLOAK: "Capa Táctica",
  COMPANION: "Compañero",
};

export function LootModal({
  loot,
  heading = "¡Botín Holográfico Desbloqueado!",
  onClose,
}: LootModalProps) {
  if (!loot) return null;

  const rarity = RARITY_META[loot.relic.rarity];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      data-testid="rpg-loot-modal"
    >
      <div
        className={`relative w-full max-w-md rounded-3xl bg-[#0B1020] text-white border ${rarity.borderCls} ${rarity.glowCls} p-5 space-y-4 shadow-2xl`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar recompensa"
          className="absolute top-3.5 right-3.5 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex flex-col items-center text-center space-y-2.5 pt-1">
          <div className="w-24 h-24 rounded-2xl overflow-hidden border border-cyan-400/40 shadow-[0_0_25px_rgba(0,229,255,0.28)]">
            <img
              src="/rpg/chest-holo.jpg"
              alt="Cofre Holográfico"
              className="w-full h-full object-cover"
            />
          </div>

          <p className="text-[11px] font-bold uppercase tracking-widest text-cyan-300">
            {heading}
          </p>

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${rarity.badgeCls}`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{rarity.label} · {SLOT_LABELS[loot.relic.slot] || loot.relic.slot}</span>
          </span>

          <h3 className="text-xl font-extrabold text-white tracking-tight">
            {loot.relic.name}
          </h3>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            {loot.relic.description}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3 text-center">
            <p className="text-[11px] text-slate-400 font-semibold">Créditos</p>
            <p className="text-base font-extrabold text-amber-300 inline-flex items-center gap-1 mt-0.5">
              <Coins className="w-4 h-4" />
              <span>+{loot.bonusCredits}</span>
            </p>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3 text-center">
            <p className="text-[11px] text-slate-400 font-semibold">Experiencia</p>
            <p className="text-base font-extrabold text-cyan-300 mt-0.5">
              +{loot.bonusXp} XP
            </p>
          </div>
        </div>

        {loot.isDuplicate && (
          <p className="text-[11px] text-center text-amber-200 bg-amber-500/15 border border-amber-400/30 rounded-xl px-3 py-2">
            Reliquia repetida convertida en +35 Créditos adicionales.
          </p>
        )}

        {loot.unlockedTitle && (
          <div className="rounded-2xl bg-purple-500/20 border border-purple-400/40 p-3 text-center space-y-0.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-purple-200">
              Nuevo Título Desbloqueado
            </p>
            <p className="text-sm font-extrabold text-white">{loot.unlockedTitle}</p>
          </div>
        )}

        {loot.leveledUp && (
          <div className="rounded-2xl bg-gradient-to-r from-cyan-500/25 to-purple-500/25 border border-cyan-300/50 p-3 flex items-center justify-center gap-2 text-xs font-bold text-white">
            <Crown className="w-4 h-4 text-amber-300 shrink-0" />
            <span>
              ¡Ascendiste a Nivel {loot.newLevel} · Rango {loot.newRank}!
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-cyan-500 to-purple-600 hover:opacity-95 text-white text-sm font-bold shadow-lg transition-opacity"
        >
          Continuar Misión
        </button>
      </div>
    </div>
  );
}
