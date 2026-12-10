"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Coins,
  Flame,
  GraduationCap,
  Lightbulb,
  Package,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Swords,
  Zap,
} from "lucide-react";
import type { DailyDoseItemView, DailyDoseSummaryView } from "@/lib/daily-dose";
import type {
  CombatRpgOutcome,
  DailyQuestView,
  HeroProfileView,
} from "@/lib/rpg/server-state";
import { playRpgSound } from "@/lib/rpg/sound-fx";
import { submitDailyDoseAnswerAction } from "@/server/daily-dose-actions";

interface CombatEncounterPanelProps {
  dose: DailyDoseSummaryView;
  quests: DailyQuestView[];
  hero: HeroProfileView;
  busyAction: boolean;
  onCombatSuccess: (input: {
    itemId: string;
    wasCorrect: boolean;
    outcome: CombatRpgOutcome;
    currentStreak: number;
  }) => Promise<void> | void;
  onClaimChest: () => Promise<void>;
  onClaimQuest: (questId: string) => Promise<void>;
}

export function CombatEncounterPanel({
  dose,
  quests,
  hero,
  busyAction,
  onCombatSuccess,
  onClaimChest,
  onClaimQuest,
}: CombatEncounterPanelProps) {
  const [activeIndex, setActiveIndex] = useState<number>(() => {
    const firstPending = dose.items.findIndex((i) => i.status === "PENDING");
    return firstPending >= 0 ? firstPending : 0;
  });
  const [phase, setPhase] = useState<"CARD" | "COMBAT">("CARD");
  const [combatStartedAt, setCombatStartedAt] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    itemId: string;
    correct: boolean;
    message: string;
    outcome: CombatRpgOutcome;
  } | null>(null);

  const currentItem: DailyDoseItemView | null = useMemo(() => {
    if (dose.items.length === 0) return null;
    return dose.items[activeIndex] ?? dose.items[0] ?? null;
  }, [dose.items, activeIndex]);

  useEffect(() => {
    if (phase !== "COMBAT" || combatStartedAt === null) {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((performance.now() - combatStartedAt) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, [phase, combatStartedAt]);

  function handleSelectEncounter(idx: number) {
    playRpgSound("click");
    setActiveIndex(idx);
    setFeedback(null);
    setPhase("CARD");
    setCombatStartedAt(null);
  }

  function handleEnterCombat() {
    playRpgSound("click");
    setFeedback(null);
    setCombatStartedAt(performance.now());
    setPhase("COMBAT");
  }

  async function handleSelectOption(item: DailyDoseItemView, optionId: string) {
    if (submittingId || item.status !== "PENDING") return;
    setSubmittingId(item.id);
    const responseTimeMs =
      combatStartedAt !== null
        ? Math.max(500, Math.round(performance.now() - combatStartedAt))
        : undefined;

    try {
      const res = await submitDailyDoseAnswerAction(
        item.id,
        optionId,
        undefined,
        responseTimeMs
      );
      if (!res.success) {
        throw new Error(res.error);
      }
      const { wasCorrect, explanation, currentStreak, rpg } = res.data;

      if (rpg.leveledUp) {
        playRpgSound("levelup");
      } else if (rpg.isCritical) {
        playRpgSound("crit");
      } else if (wasCorrect) {
        playRpgSound("hit");
      } else {
        playRpgSound("miss");
      }

      setFeedback({
        itemId: item.id,
        correct: wasCorrect,
        message: wasCorrect
          ? explanation || "¡Ataque directo acertado! Tu dominio quedó grabado."
          : `Fallaste — ${explanation || "revisa la explicación y mañana regresa como Revancha (+XP)."}`,
        outcome: rpg,
      });

      await onCombatSuccess({
        itemId: item.id,
        wasCorrect,
        outcome: rpg,
        currentStreak,
      });
    } catch (err) {
      playRpgSound("miss");
      setFeedback({
        itemId: item.id,
        correct: false,
        message:
          err instanceof Error
            ? err.message
            : "No se pudo registrar el combate. Revisa tu conexión.",
        outcome: {
          xpEarned: 0,
          creditsEarned: 0,
          bossDamage: 0,
          isCritical: false,
          isSpeedCrit: false,
          nextCombo: hero.comboCount,
          comboMultiplier: 1,
          leveledUp: false,
          newLevel: hero.level,
          newRank: hero.rank,
          bossDefeatedNow: false,
        },
      });
    } finally {
      setSubmittingId(null);
      setCombatStartedAt(null);
    }
  }

  const dailyTarget = Math.max(3, Math.min(3, dose.items.length || 3));
  const chestProgress = Math.min(dailyTarget, dose.completedCount);

  return (
    <div className="space-y-4">
      {/* Selector de Encuentros del Día */}
      {dose.items.length > 0 ? (
        <div className="rounded-3xl bg-[#0B1020] text-white border border-cyan-400/25 p-4 sm:p-5 space-y-4 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest text-cyan-300">
                Arena de Encuentros Diarios
              </p>
              <h2 className="text-base sm:text-lg font-extrabold text-white">
                {dose.completedCount}/{dose.items.length} objetivos vencidos hoy
              </h2>
            </div>

            {hero.comboCount > 0 && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-500/25 border border-purple-400/50 text-xs font-extrabold text-purple-200">
                <Flame className="w-3.5 h-3.5 text-amber-300" />
                <span>Combo x{hero.comboCount}</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {dose.items.map((item, idx) => {
              const isActive = currentItem?.id === item.id;
              const isDone = item.status === "COMPLETED";
              const isRetry = item.status === "RETRY_TOMORROW";
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectEncounter(idx)}
                  data-testid={`encounter-pill-${idx}`}
                  className={`min-h-[44px] px-3 py-2 rounded-2xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                    isActive
                      ? "bg-gradient-to-r from-cyan-500/30 to-purple-600/30 border-cyan-300 text-white shadow-[0_0_15px_rgba(0,229,255,0.22)]"
                      : isDone
                      ? "bg-emerald-500/15 border-emerald-400/35 text-emerald-200"
                      : isRetry
                      ? "bg-amber-500/15 border-amber-400/35 text-amber-200"
                      : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  ) : isRetry ? (
                    <RefreshCw className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  ) : (
                    <Swords className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  )}
                  <span className="truncate max-w-[155px]">{item.title}</span>
                </button>
              );
            })}
          </div>

          {currentItem && (
            <div className="rounded-2xl bg-[#121A33] border border-white/10 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider border ${
                    currentItem.kind === "REVIEW"
                      ? "bg-purple-500/20 text-purple-200 border-purple-400/40"
                      : "bg-cyan-500/20 text-cyan-200 border-cyan-400/40"
                  }`}
                >
                  {currentItem.kind === "REVIEW"
                    ? "Revancha Espaciada · +XP"
                    : "Objetivo Nuevo"}
                </span>

                {currentItem.status === "COMPLETED" ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Derrotado</span>
                  </span>
                ) : currentItem.status === "RETRY_TOMORROW" ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-300">
                    <RefreshCw className="w-4 h-4" />
                    <span>Regresa mañana (+50% XP)</span>
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-slate-300">
                    {phase === "CARD" ? "Fase 1 · Carta de Datos" : "Fase 2 · Duelo Activo"}
                  </span>
                )}
              </div>

              <h3 className="text-lg sm:text-xl font-extrabold text-white leading-snug">
                {currentItem.title}
              </h3>

              {/* FASE 1: Carta de Datos (Preparación antes de combatir) */}
              {phase === "CARD" && currentItem.status === "PENDING" ? (
                <div className="space-y-3" data-testid="encounter-phase-card">
                  <div className="rounded-2xl bg-white/5 border border-cyan-400/20 p-3.5 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Esencia simple</span>
                    </div>
                    <p className="text-sm text-slate-100 leading-relaxed">
                      {currentItem.plainExplanation}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-2xl bg-white/5 border border-amber-400/20 p-3.5 space-y-1">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                        <Lightbulb className="w-3.5 h-3.5" />
                        <span>Ejemplo real</span>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                        {currentItem.everydayExample || "Aplícalo en tu próxima clase."}
                      </p>
                    </div>

                    <div className="rounded-2xl bg-white/5 border border-purple-400/20 p-3.5 space-y-1">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-purple-300">
                        <GraduationCap className="w-3.5 h-3.5" />
                        <span>Para parciales</span>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                        {currentItem.technicalDefinition}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleEnterCombat}
                    data-testid="enter-combat-btn"
                    className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-cyan-500 to-purple-600 hover:brightness-110 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(0,229,255,0.3)] transition-all active:scale-[0.99]"
                  >
                    <Swords className="w-4 h-4" />
                    <span>Entrar a Combate (15s)</span>
                  </button>
                </div>
              ) : (
                /* FASE 2: Duelo Activo (o resumen ya respondido) */
                <div className="space-y-3.5" data-testid="encounter-phase-combat">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/30 border border-white/10 px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-200">
                      <ShieldAlert className="w-4 h-4 text-purple-300" />
                      <span>Guardián de la Duda</span>
                    </span>
                    {currentItem.status === "PENDING" && (
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-bold ${
                          elapsedSec <= 10 ? "text-cyan-300" : "text-slate-300"
                        }`}
                      >
                        <Zap className="w-3.5 h-3.5" />
                        <span>
                          {elapsedSec <= 10
                            ? `Crítico Relámpago (${10 - elapsedSec}s)`
                            : `${elapsedSec}s`}
                        </span>
                      </span>
                    )}
                  </div>

                  <p className="text-sm font-bold text-white leading-relaxed">
                    {currentItem.quickQuiz.prompt}
                  </p>

                  <div className="grid grid-cols-1 gap-2">
                    {currentItem.quickQuiz.options.map((opt) => {
                      const isAnswered = currentItem.status !== "PENDING";
                      const isCorrectOption =
                        opt.id === currentItem.quickQuiz.correctOptionId;
                      const disabled = isAnswered || submittingId === currentItem.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={disabled}
                          onClick={() => handleSelectOption(currentItem, opt.id)}
                          data-testid={`combat-option-${opt.id}`}
                          className={`min-h-[46px] w-full text-left px-4 py-3 rounded-2xl text-xs sm:text-sm font-semibold border transition-all flex items-center justify-between gap-2 ${
                            isAnswered && isCorrectOption
                              ? "bg-emerald-500/20 border-emerald-400 text-emerald-100"
                              : "bg-white/5 border-white/15 text-slate-100 hover:bg-cyan-500/15 hover:border-cyan-400/50 disabled:opacity-75"
                          }`}
                        >
                          <span>{opt.text}</span>
                          {isAnswered && isCorrectOption && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {feedback && feedback.itemId === currentItem.id && (
                    <div
                      data-testid="combat-feedback"
                      className={`rounded-2xl p-3.5 border space-y-2 ${
                        feedback.correct
                          ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-100"
                          : "bg-amber-500/15 border-amber-400/40 text-amber-100"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                        {feedback.outcome.isCritical && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-400/25 text-amber-200 border border-amber-300/40">
                            ⚡ ¡GOLPE CRÍTICO!
                          </span>
                        )}
                        <span className="text-cyan-300">
                          +{feedback.outcome.xpEarned} XP
                        </span>
                        {feedback.outcome.creditsEarned > 0 && (
                          <span className="text-amber-300">
                            +{feedback.outcome.creditsEarned} Créditos
                          </span>
                        )}
                        {feedback.outcome.bossDamage > 0 && (
                          <span className="text-purple-200">
                            -{feedback.outcome.bossDamage} HP al Jefe
                          </span>
                        )}
                      </div>
                      <p className="text-xs leading-relaxed">{feedback.message}</p>
                    </div>
                  )}

                  {currentItem.status === "PENDING" && (
                    <button
                      type="button"
                      onClick={() => setPhase("CARD")}
                      className="text-xs font-semibold text-cyan-300 hover:underline"
                    >
                      ← Repasar carta antes de responder
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Barra del Cofre Holográfico Diario */}
          <div className="rounded-2xl bg-gradient-to-r from-[#121A33] to-[#1A1438] border border-amber-400/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 rounded-xl overflow-hidden border border-amber-400/40 shrink-0">
                <img
                  src="/rpg/chest-holo.jpg"
                  alt="Cofre Diario"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-white">
                  Cofre Holográfico Diario ({chestProgress}/{dailyTarget})
                </p>
                <p className="text-[11px] text-slate-300">
                  {hero.dailyChestClaimedToday
                    ? "Botín diario reclamado. ¡Vuelve mañana por más reliquias!"
                    : hero.canClaimDailyChest
                    ? "¡Listo! Ábrelo para conseguir una reliquia y +50 XP."
                    : `Vence ${Math.max(1, dailyTarget - chestProgress)} encuentro(s) más para abrirlo.`}
                </p>
              </div>
            </div>

            {hero.canClaimDailyChest && (
              <button
                type="button"
                disabled={busyAction}
                onClick={onClaimChest}
                data-testid="claim-daily-chest-btn"
                className="min-h-[44px] px-4 py-2 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[0_0_20px_rgba(245,158,11,0.4)] hover:brightness-105 disabled:opacity-60"
              >
                <Package className="w-4 h-4" />
                <span>Abrir Cofre</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-3xl bg-[#0B1020] text-slate-200 border border-cyan-400/20 p-5 text-sm">
          Aún no tienes conceptos registrados en tus materias. Cuando agregues temas de estudio o
          se sincronice el mapa académico, aquí aparecerán tus combates diarios.
        </div>
      )}

      {/* Misiones Secundarias Diarias */}
      <div className="rounded-3xl bg-white border border-black/5 shadow-2xs p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-[#1C1C1E] inline-flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-purple-600" />
            <span>Misiones del Día</span>
          </span>
          <span className="text-[11px] font-semibold text-[#6E6E73]">
            {quests.filter((q) => q.claimed).length}/{quests.length} reclamadas
          </span>
        </div>

        <div className="space-y-2.5">
          {quests.map((q) => {
            const pct = Math.min(100, Math.round((q.progress / Math.max(1, q.target)) * 100));
            const readyToClaim = q.progress >= q.target && !q.claimed;
            return (
              <div
                key={q.id}
                className="p-3 rounded-2xl bg-[#F2F2F7] border border-black/5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex-1 min-w-[200px] space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#1C1C1E]">{q.title}</span>
                    <span className="font-semibold text-[#6E6E73]">
                      {Math.min(q.progress, q.target)}/{q.target}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-black/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-purple-600 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-[#6E6E73] font-medium inline-flex items-center gap-2">
                    <span>+{q.rewardXp} XP</span>
                    <span className="inline-flex items-center gap-0.5 text-amber-700 font-semibold">
                      <Coins className="w-3 h-3" /> +{q.rewardCredits}
                    </span>
                  </p>
                </div>

                {q.claimed ? (
                  <span className="px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-bold">
                    Reclamada
                  </span>
                ) : readyToClaim ? (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onClaimQuest(q.id)}
                    data-testid={`claim-quest-${q.questKey}`}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#007AFF] hover:bg-[#0062CC] text-white text-xs font-bold shadow-xs disabled:opacity-60"
                  >
                    Reclamar
                  </button>
                ) : (
                  <span className="text-[11px] font-semibold text-[#8E8E93]">En curso</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
