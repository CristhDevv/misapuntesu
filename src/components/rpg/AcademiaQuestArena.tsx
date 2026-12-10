"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Award,
  Bell,
  BellOff,
  BookMarked,
  CheckCircle2,
  Coins,
  Crown,
  Flame,
  Lock,
  Search,
  Send,
  Shield,
  ShoppingBag,
  Sparkles,
  Swords,
  UserCheck,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { DailyDoseDeliveryMode } from "@/lib/daily-dose";
import {
  findRelicByKey,
  HERO_CLASSES,
  HeroClassId,
  RANK_META,
  RARITY_META,
  SHOP_CATALOG,
} from "@/lib/rpg/catalog";
import type { ConceptMasteryTier } from "@/lib/rpg/engine";
import type {
  CombatRpgOutcome,
  LootDropResult,
} from "@/lib/rpg/server-state";
import {
  isRpgSoundMuted,
  playRpgSound,
  setRpgSoundMuted,
} from "@/lib/rpg/sound-fx";
import { updateDailyDosePreferenceAction } from "@/server/daily-dose-actions";
import {
  buyShopItemAction,
  claimDailyChestAction,
  claimDailyQuestAction,
  claimWeeklyBossRewardAction,
  equipHeroTitleAction,
  equipRelicAction,
  type HeroDashboardData,
  selectHeroClassAction,
} from "@/server/rpg-actions";
import { CombatEncounterPanel } from "./CombatEncounterPanel";
import { LootModal } from "./LootModal";

interface AcademiaQuestArenaProps {
  initialData: HeroDashboardData | null;
}

type ArenaTab = "combat" | "boss" | "hunter" | "grimoire";

const TIER_META: Record<
  ConceptMasteryTier,
  { label: string; borderCls: string; badgeCls: string }
> = {
  LOCKED: {
    label: "Sin explorar",
    borderCls: "border-black/10 bg-[#F2F2F7]/70",
    badgeCls: "bg-black/5 text-[#6E6E73]",
  },
  BRONZE: {
    label: "Bronce · 1d",
    borderCls: "border-amber-700/35 bg-amber-50/70",
    badgeCls: "bg-amber-700/15 text-amber-800",
  },
  SILVER: {
    label: "Plata · 3d",
    borderCls: "border-slate-400/50 bg-slate-50",
    badgeCls: "bg-slate-200 text-slate-800",
  },
  GOLD: {
    label: "Oro · 7-21d",
    borderCls: "border-amber-400/60 bg-amber-50",
    badgeCls: "bg-amber-400/20 text-amber-900",
  },
  DIAMOND: {
    label: "Diamante · 45d+",
    borderCls: "border-cyan-400/70 bg-cyan-50/70",
    badgeCls: "bg-cyan-500/20 text-cyan-900",
  },
};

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

export function AcademiaQuestArena({ initialData }: AcademiaQuestArenaProps) {
  const router = useRouter();
  const [data, setData] = useState<HeroDashboardData | null>(initialData);
  const [activeTab, setActiveTab] = useState<ArenaTab>("combat");
  const [busyAction, setBusyAction] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);
  const [activeLoot, setActiveLoot] = useState<{
    loot: LootDropResult;
    heading: string;
  } | null>(null);

  // Sonido (hidratado en useEffect)
  const [muted, setMuted] = useState(false);

  // Grimorio filtros
  const [grimoireSubjectId, setGrimoireSubjectId] = useState<string>("ALL");
  const [grimoireQuery, setGrimoireQuery] = useState<string>("");

  // Push Android (hidratado en useEffect)
  const [pushState, setPushState] = useState<
    "checking" | "unsupported" | "default" | "granted" | "denied"
  >("checking");
  const [pushSubscribed, setPushSubscribed] = useState<boolean>(
    initialData?.dose.hasPushSubscription ?? false
  );
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNotice, setPushNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    setData(initialData);
  }, [initialData]);

  useEffect(() => {
    setMuted(isRpgSoundMuted());

    let cancelled = false;
    async function inspectPush() {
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
          if (existing) setPushSubscribed(true);
        }
      } catch {
        // ignore
      }
    }
    void inspectPush();
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredGrimoire = useMemo(() => {
    if (!data) return [];
    const q = grimoireQuery.trim().toLowerCase();
    return data.grimoire.filter((item) => {
      if (grimoireSubjectId !== "ALL" && item.subjectId !== grimoireSubjectId) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.topicTitle.toLowerCase().includes(q) ||
        item.technicalDefinition.toLowerCase().includes(q)
      );
    });
  }, [data, grimoireSubjectId, grimoireQuery]);

  if (!data) {
    return (
      <div className="rounded-3xl bg-white p-6 border border-black/5 text-sm text-[#6E6E73]">
        No se pudo cargar tu campaña diaria en este momento.
      </div>
    );
  }

  const classDef = data.hero.heroClass
    ? HERO_CLASSES[data.hero.heroClass as HeroClassId]
    : HERO_CLASSES.CYBERMAGE;
  const rankMeta = RANK_META[data.hero.rank] ?? RANK_META.E;

  function handleToggleSound() {
    const nextMuted = !muted;
    setMuted(nextMuted);
    setRpgSoundMuted(nextMuted);
    if (!nextMuted) playRpgSound("click");
  }

  async function handleSelectClass(heroClass: HeroClassId) {
    if (busyAction) return;
    setBusyAction(true);
    setStatusNotice(null);
    try {
      const res = await selectHeroClassAction(heroClass);
      if (!res.success) throw new Error(res.error);
      playRpgSound("levelup");
      setData((prev) =>
        prev
          ? {
              ...prev,
              hero: { ...prev.hero, heroClass },
            }
          : prev
      );
      setStatusNotice({
        type: "ok",
        text: `¡Clase ${HERO_CLASSES[heroClass].name} activada!`,
      });
      router.refresh();
    } catch (err) {
      setStatusNotice({
        type: "error",
        text: err instanceof Error ? err.message : "No pudimos elegir tu clase.",
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleCombatSuccess(input: {
    itemId: string;
    wasCorrect: boolean;
    outcome: CombatRpgOutcome;
    currentStreak: number;
  }) {
    setData((prev) => {
      if (!prev) return prev;
      const nextItems = prev.dose.items.map((item) =>
        item.id === input.itemId
          ? {
              ...item,
              status: (input.wasCorrect ? "COMPLETED" : "RETRY_TOMORROW") as
                | "COMPLETED"
                | "RETRY_TOMORROW",
              wasCorrect: input.wasCorrect,
            }
          : item
      );
      const completedCount = nextItems.filter((i) => i.status === "COMPLETED").length;
      const newBossHp = Math.max(0, prev.boss.currentHp - input.outcome.bossDamage);

      return {
        ...prev,
        dose: {
          ...prev.dose,
          currentStreak: input.currentStreak,
          completedCount,
          items: nextItems,
        },
        hero: {
          ...prev.hero,
          level: input.outcome.newLevel,
          rank: input.outcome.newRank,
          totalXp: prev.hero.totalXp + input.outcome.xpEarned,
          credits: prev.hero.credits + input.outcome.creditsEarned,
          comboCount: input.outcome.nextCombo,
          bestCombo: Math.max(prev.hero.bestCombo, input.outcome.nextCombo),
          canClaimDailyChest: completedCount >= 3 && !prev.hero.dailyChestClaimedToday,
        },
        boss: {
          ...prev.boss,
          currentHp: newBossHp,
          totalDamageDealt: prev.boss.totalDamageDealt + input.outcome.bossDamage,
          hpPercent: Math.round((newBossHp / Math.max(1, prev.boss.maxHp)) * 100),
          isDefeated: newBossHp <= 0,
        },
      };
    });
    router.refresh();
  }

  async function handleClaimChest() {
    if (busyAction) return;
    setBusyAction(true);
    setStatusNotice(null);
    try {
      const res = await claimDailyChestAction();
      if (!res.success) throw new Error(res.error);
      playRpgSound("chest");
      setActiveLoot({ loot: res.data, heading: "¡Cofre Holográfico Diario!" });
      setData((prev) =>
        prev
          ? {
              ...prev,
              hero: {
                ...prev.hero,
                canClaimDailyChest: false,
                dailyChestClaimedToday: true,
                credits: prev.hero.credits + res.data.bonusCredits,
                totalXp: prev.hero.totalXp + res.data.bonusXp,
                level: res.data.newLevel,
                rank: res.data.newRank,
              },
            }
          : prev
      );
      router.refresh();
    } catch (err) {
      setStatusNotice({
        type: "error",
        text: err instanceof Error ? err.message : "No pudimos abrir tu cofre.",
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleClaimQuest(questId: string) {
    if (busyAction) return;
    setBusyAction(true);
    setStatusNotice(null);
    try {
      const res = await claimDailyQuestAction(questId);
      if (!res.success) throw new Error(res.error);
      playRpgSound(res.data.leveledUp ? "levelup" : "coin");
      setData((prev) =>
        prev
          ? {
              ...prev,
              hero: {
                ...prev.hero,
                credits: prev.hero.credits + res.data.creditsEarned,
                totalXp: prev.hero.totalXp + res.data.xpEarned,
                level: res.data.newLevel,
              },
              quests: prev.quests.map((q) =>
                q.id === questId ? { ...q, claimed: true } : q
              ),
            }
          : prev
      );
      setStatusNotice({
        type: "ok",
        text: `¡Misión reclamada! +${res.data.xpEarned} XP y +${res.data.creditsEarned} Créditos.`,
      });
      router.refresh();
    } catch (err) {
      setStatusNotice({
        type: "error",
        text: err instanceof Error ? err.message : "No pudimos reclamar la misión.",
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleClaimBossReward() {
    if (busyAction) return;
    setBusyAction(true);
    setStatusNotice(null);
    try {
      const res = await claimWeeklyBossRewardAction();
      if (!res.success) throw new Error(res.error);
      playRpgSound("levelup");
      setActiveLoot({ loot: res.data, heading: "¡Jefe Semanal Derrotado!" });
      router.refresh();
    } catch (err) {
      setStatusNotice({
        type: "error",
        text: err instanceof Error ? err.message : "No pudimos reclamar el botín.",
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleBuyShopItem(shopItemId: string) {
    if (busyAction) return;
    setBusyAction(true);
    setStatusNotice(null);
    try {
      const res = await buyShopItemAction(shopItemId);
      if (!res.success) throw new Error(res.error);
      playRpgSound(res.data.loot ? "chest" : "coin");
      if (res.data.loot) {
        setActiveLoot({ loot: res.data.loot, heading: "¡Cápsula Abierta!" });
      } else {
        setStatusNotice({ type: "ok", text: res.data.message });
      }
      router.refresh();
    } catch (err) {
      setStatusNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Compra rechazada.",
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleEquipRelic(itemKey: string) {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const res = await equipRelicAction(itemKey);
      if (!res.success) throw new Error(res.error);
      playRpgSound("click");
      setStatusNotice({ type: "ok", text: "Reliquia equipada en tu Cazador." });
      router.refresh();
    } catch (err) {
      setStatusNotice({
        type: "error",
        text: err instanceof Error ? err.message : "No pudimos equipar la reliquia.",
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleEquipTitle(title: string) {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const res = await equipHeroTitleAction(title);
      if (!res.success) throw new Error(res.error);
      playRpgSound("click");
      router.refresh();
    } catch (err) {
      setStatusNotice({
        type: "error",
        text: err instanceof Error ? err.message : "No pudimos cambiar tu título.",
      });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleEnablePush() {
    if (!data?.dose.vapidPublicKey || pushBusy) return;
    setPushBusy(true);
    setPushNotice(null);
    try {
      const perm = await Notification.requestPermission();
      setPushState(perm === "granted" ? "granted" : perm === "denied" ? "denied" : "default");
      if (perm !== "granted") {
        setPushNotice({
          type: "error",
          text: "Permiso denegado. Activa notificaciones en tu navegador Android.",
        });
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const key = urlBase64ToUint8Array(data.dose.vapidPublicKey);
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key.buffer as ArrayBuffer,
        });
      }
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: sub.endpoint,
          keys: {
            p256dh: arrayBufferToBase64(sub.getKey("p256dh")),
            auth: arrayBufferToBase64(sub.getKey("auth")),
          },
          userAgent: navigator.userAgent,
        }),
      });
      if (!res.ok) throw new Error("Error guardando suscripción en servidor.");
      setPushSubscribed(true);
      setPushNotice({
        type: "ok",
        text: "¡Alertas tácticas activadas en tu Android!",
      });
    } catch (err) {
      setPushNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Error activando avisos.",
      });
    } finally {
      setPushBusy(false);
    }
  }

  async function handleTestPush() {
    if (pushBusy) return;
    setPushBusy(true);
    setPushNotice(null);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || "No se pudo enviar la prueba.");
      }
      setPushNotice({ type: "ok", text: "¡Aviso de prueba enviado a tu celular!" });
    } catch (err) {
      setPushNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Error enviando prueba.",
      });
    } finally {
      setPushBusy(false);
    }
  }

  async function handleDisablePush() {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      const endpoint = sub?.endpoint;
      if (sub) await sub.unsubscribe();
      await fetch("/api/push/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });
      setPushSubscribed(false);
      setPushNotice({ type: "ok", text: "Notificaciones pausadas en este dispositivo." });
    } finally {
      setPushBusy(false);
    }
  }

  async function handleToggleDeliveryMode(mode: DailyDoseDeliveryMode) {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      const slots = mode === "THREE_TIMES_DAY" ? ["08:00", "13:00", "19:00"] : ["08:00"];
      const res = await updateDailyDosePreferenceAction({ deliveryMode: mode, slots });
      if (res.success) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                dose: { ...prev.dose, deliveryMode: mode, slots },
              }
            : prev
        );
      }
    } finally {
      setPushBusy(false);
    }
  }

  // =========================================================================
  // PANTALLA DE DESPERTAR (PRIMERA VEZ SIN CLASE)
  // =========================================================================
  if (!data.hero.heroClass) {
    return (
      <div
        className="rounded-3xl bg-[#0B1020] text-white border border-cyan-400/30 p-5 sm:p-7 space-y-6 shadow-2xl"
        data-testid="class-selection-screen"
      >
        <div className="space-y-2 text-center max-w-xl mx-auto">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-400/40">
            <Sparkles className="w-3.5 h-3.5" />
            <span>SISTEMA DE CAZADORES · DESPERTAR</span>
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Elige tu Especialización en la Academia
          </h2>
          <p className="text-xs sm:text-sm text-slate-300">
            Tu clase define tus bonos de XP, créditos y daño al Jefe Semanal. Podrás cambiarla más
            adelante desde tu ficha.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {Object.values(HERO_CLASSES).map((cls) => (
            <div
              key={cls.id}
              className="rounded-3xl bg-[#121A33] border border-white/10 hover:border-cyan-400/50 transition-all overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className="h-44 w-full overflow-hidden bg-[#080C18] relative">
                  <img
                    src={cls.imageUrl}
                    alt={cls.name}
                    className="w-full h-full object-cover object-top"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#121A33] via-transparent to-transparent" />
                </div>
                <div className="p-4 space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                    {cls.roleTag}
                  </p>
                  <h3 className="text-lg font-extrabold text-white">{cls.name}</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">{cls.description}</p>
                  <p className="text-[11px] font-bold text-purple-200 bg-purple-500/15 border border-purple-400/30 rounded-xl px-2.5 py-1.5 mt-2">
                    {cls.passiveLabel}
                  </p>
                </div>
              </div>

              <div className="p-4 pt-0">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => handleSelectClass(cls.id)}
                  data-testid={`select-class-${cls.id}`}
                  className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-cyan-500 to-purple-600 hover:brightness-110 text-white text-xs font-extrabold transition-all disabled:opacity-60"
                >
                  Despertar como {cls.name}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // =========================================================================
  // ARENA PRINCIPAL CYBER-ACADEMIA
  // =========================================================================
  return (
    <div className="space-y-5" data-testid="rpg-arena-root">
      <LootModal
        loot={activeLoot?.loot ?? null}
        heading={activeLoot?.heading}
        onClose={() => setActiveLoot(null)}
      />

      {/* HUD DEL CAZADOR */}
      <section className="rounded-3xl bg-[#0B1020] text-white border border-cyan-400/25 p-4 sm:p-5 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden border-2 border-cyan-400/60 shadow-[0_0_20px_rgba(0,229,255,0.25)] shrink-0">
              <img
                src={classDef.imageUrl}
                alt={classDef.name}
                className="w-full h-full object-cover object-top"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${rankMeta.badgeCls}`}
                >
                  {rankMeta.label}
                </span>
                <span className="text-xs font-bold text-cyan-300 truncate">
                  {classDef.name}
                </span>
                {data.hero.doubleXpActive && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-400/25 text-amber-200 border border-amber-300/50">
                    2x XP ACTIVO
                  </span>
                )}
              </div>
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight truncate">
                {data.hero.selectedTitle}
              </h2>
              <p className="text-xs text-slate-300" data-testid="rpg-hero-level">
                Nivel {data.hero.level} · {data.hero.currentLevelXp}/{data.hero.nextLevelXp} XP
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-amber-500/15 border border-amber-400/35 text-amber-200 text-xs font-extrabold"
              data-testid="rpg-credits"
            >
              <Coins className="w-4 h-4 text-amber-300" />
              <span>{data.hero.credits}</span>
            </span>

            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-orange-500/15 border border-orange-400/35 text-orange-200 text-xs font-extrabold">
              <Flame className="w-4 h-4 text-orange-400" />
              <span>
                {data.dose.currentStreak} {data.dose.currentStreak === 1 ? "día" : "días"}
              </span>
            </span>

            <span
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-2xl bg-white/10 border border-white/15 text-xs font-bold text-slate-200"
              title="Escudos de pausa disponibles"
            >
              <Shield className="w-3.5 h-3.5 text-cyan-300" />
              <span>{data.dose.streakShields}</span>
            </span>

            <button
              type="button"
              onClick={handleToggleSound}
              aria-label={muted ? "Activar sonidos RPG" : "Silenciar sonidos RPG"}
              data-testid="rpg-sound-toggle"
              className="min-h-[38px] min-w-[38px] px-2.5 py-2 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 text-slate-200 inline-flex items-center justify-center"
              title={muted ? "Activar sonidos RPG" : "Silenciar sonidos RPG"}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-cyan-300" />}
            </button>
          </div>
        </div>

        {/* Barra de XP */}
        <div className="space-y-1">
          <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-500 transition-all duration-500"
              style={{ width: `${data.hero.progressPct}%` }}
            />
          </div>
        </div>

        {/* Pestañas de Navegación (flex-wrap, cero scroll horizontal) */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(
            [
              { id: "combat", label: "Misión Diaria", icon: Swords },
              { id: "boss", label: "Jefe Semanal", icon: Crown },
              { id: "hunter", label: "Cazador y Tienda", icon: ShoppingBag },
              { id: "grimoire", label: `Grimorio (${data.grimoire.length})`, icon: BookMarked },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  playRpgSound("click");
                  setActiveTab(t.id);
                }}
                data-testid={`rpg-tab-${t.id}`}
                className={`min-h-[42px] px-3.5 py-2 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 border transition-all ${
                  active
                    ? "bg-gradient-to-r from-cyan-500 to-purple-600 text-white border-transparent shadow-md"
                    : "bg-white/5 text-slate-300 border-white/10 hover:bg-white/10"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {statusNotice && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-bold border ${
            statusNotice.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          {statusNotice.text}
        </div>
      )}

      {/* TAB 1: COMBATE DIARIO + ALERTAS ANDROID */}
      {activeTab === "combat" && (
        <div className="space-y-4">
          <CombatEncounterPanel
            dose={data.dose}
            quests={data.quests}
            hero={data.hero}
            busyAction={busyAction}
            onCombatSuccess={handleCombatSuccess}
            onClaimChest={handleClaimChest}
            onClaimQuest={handleClaimQuest}
          />

          {/* Alertas de Misión Android */}
          <section className="rounded-3xl bg-white border border-black/5 shadow-2xs p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {pushSubscribed ? (
                  <Bell className="w-4 h-4 text-[#34C759] shrink-0" />
                ) : (
                  <BellOff className="w-4 h-4 text-[#8E8E93] shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#1C1C1E]">
                    Alertas de Misión en Android
                  </p>
                  <p className="text-[11px] text-[#6E6E73]">
                    {pushState === "unsupported"
                      ? "Instala la app desde Chrome en tu Android para recibir misiones."
                      : pushSubscribed
                      ? data.dose.deliveryMode === "THREE_TIMES_DAY"
                        ? "Activas: 3 misiones diarias (8:00 a.m., 1:00 p.m. y 7:00 p.m.)."
                        : "Activas: 1 misión diaria (8:00 a.m.)."
                      : "Recibe cada encuentro directo en la barra de tu celular."}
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
                        className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-[#0066D6]"
                      >
                        {pushBusy ? "Conectando..." : "Activar avisos"}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={pushBusy}
                          onClick={handleTestPush}
                          className="min-h-[42px] px-3 py-2 rounded-xl bg-[#F2F2F7] text-[#1C1C1E] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Send className="w-3.5 h-3.5 text-[#007AFF]" />
                          <span>Enviar prueba</span>
                        </button>
                        <button
                          type="button"
                          disabled={pushBusy}
                          onClick={handleDisablePush}
                          className="min-h-[42px] px-3 py-2 rounded-xl text-xs font-medium text-[#8E8E93]"
                        >
                          Pausar
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-black/5">
              <span className="text-[11px] font-medium text-[#6E6E73]">Frecuencia:</span>
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => handleToggleDeliveryMode("THREE_TIMES_DAY")}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                  data.dose.deliveryMode === "THREE_TIMES_DAY"
                    ? "bg-[#1C1C1E] text-white"
                    : "bg-[#F2F2F7] text-[#3A3A3C]"
                }`}
              >
                3 al día (8am · 1pm · 7pm)
              </button>
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => handleToggleDeliveryMode("ONCE_DAILY")}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                  data.dose.deliveryMode === "ONCE_DAILY"
                    ? "bg-[#1C1C1E] text-white"
                    : "bg-[#F2F2F7] text-[#3A3A3C]"
                }`}
              >
                1 al día (8am)
              </button>
            </div>

            {pushNotice && (
              <p
                className={`text-xs font-medium px-3 py-2 rounded-xl ${
                  pushNotice.type === "ok"
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-red-50 text-red-700"
                }`}
              >
                {pushNotice.text}
              </p>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: JEFE SEMANAL */}
      {activeTab === "boss" && (
        <section
          className="rounded-3xl bg-[#0B1020] text-white border border-purple-400/35 overflow-hidden shadow-xl"
          data-testid="rpg-boss-panel"
        >
          <div className="h-52 sm:h-64 w-full relative bg-[#080C18]">
            <img
              src={data.boss.imageUrl}
              alt={data.boss.bossName}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B1020] via-[#0B1020]/30 to-transparent" />
            <div className="absolute bottom-3 left-4 right-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-purple-300">
                  {data.boss.subtitle}
                </p>
                <h2 className="text-xl sm:text-2xl font-extrabold">{data.boss.bossName}</h2>
              </div>
              <span className="px-3 py-1 rounded-full bg-black/60 border border-white/15 text-xs font-bold text-amber-200">
                Título: {data.boss.rewardTitle}
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{data.boss.lore}</p>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-purple-200">Vida del Jefe Semanal</span>
                <span>
                  {data.boss.currentHp} / {data.boss.maxHp} HP ({data.boss.hpPercent}%)
                </span>
              </div>
              <div className="h-3.5 rounded-full bg-white/10 overflow-hidden border border-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-rose-500 via-fuchsia-500 to-purple-500 transition-all duration-500"
                  style={{ width: `${data.boss.hpPercent}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400">
                Daño total acumulado esta semana: {data.boss.totalDamageDealt} HP
              </p>
            </div>

            {data.boss.isDefeated && !data.boss.rewardClaimed ? (
              <button
                type="button"
                disabled={busyAction}
                onClick={handleClaimBossReward}
                data-testid="claim-boss-reward-btn"
                className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 text-sm font-extrabold shadow-[0_0_24px_rgba(245,158,11,0.4)] hover:brightness-105"
              >
                🎁 Reclamar Botín de Raid (Épico+ Garantizado)
              </button>
            ) : data.boss.rewardClaimed ? (
              <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-bold text-emerald-200">
                ¡Jefe Semanal derrotado y botín reclamado! El próximo lunes aparecerá un nuevo
                titán.
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs text-slate-300">
                Consejo táctico: responde tus encuentros en ≤ 10 segundos o acumula un combo x3
                para lanzar Críticos Relámpago y derribar al Jefe antes del domingo.
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 3: CAZADOR, RELIQUIAS, MAESTRÍAS Y TIENDA */}
      {activeTab === "hunter" && (
        <div className="space-y-4" data-testid="rpg-hunter-panel">
          {/* Maestrías por Materia */}
          <section className="rounded-3xl bg-white border border-black/5 shadow-2xs p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-[#1C1C1E] flex items-center gap-2">
              <Award className="w-4 h-4 text-[#007AFF]" />
              <span>Maestrías por Materia</span>
            </h3>
            {data.subjectMasteries.length === 0 ? (
              <p className="text-xs text-[#6E6E73]">
                Aún no hay conceptos registrados por materia.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {data.subjectMasteries.map((s) => (
                  <div
                    key={s.subjectId}
                    className="p-3.5 rounded-2xl bg-[#F2F2F7] border border-black/5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#1C1C1E] truncate">
                        {s.emoji} {s.subjectName}
                      </span>
                      <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-[#1C1C1E] text-white shrink-0">
                        Nv. {s.subjectLevel}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-black/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-indigo-600"
                        style={{ width: `${s.masteryPct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-[#6E6E73]">
                      {s.masteredConcepts} dominados · {s.inProgressConcepts} en repaso ·{" "}
                      {s.totalConcepts} totales
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Equipo Activo & Títulos */}
          <section className="rounded-3xl bg-white border border-black/5 shadow-2xs p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-[#1C1C1E] flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-purple-600" />
                <span>Equipo, Título y Clase</span>
              </h3>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-bold text-[#6E6E73]">Títulos desbloqueados:</p>
              <div className="flex flex-wrap gap-2">
                {data.hero.unlockedTitles.map((t) => {
                  const selected = data.hero.selectedTitle === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      disabled={busyAction}
                      onClick={() => handleEquipTitle(t)}
                      className={`min-h-[36px] px-3 py-1 rounded-xl text-xs font-bold border ${
                        selected
                          ? "bg-[#1C1C1E] text-white border-[#1C1C1E]"
                          : "bg-[#F2F2F7] text-[#3A3A3C] border-black/5"
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  { slot: "ARMA", key: data.hero.equippedWeaponId },
                  { slot: "AMULETO", key: data.hero.equippedAmuletId },
                  { slot: "CAPA", key: data.hero.equippedCloakId },
                  { slot: "COMPAÑERO", key: data.hero.equippedCompanionId },
                ] as const
              ).map((entry) => {
                const rel = findRelicByKey(entry.key);
                return (
                  <div
                    key={entry.slot}
                    className="p-3 rounded-2xl bg-[#F2F2F7] border border-black/5 space-y-0.5"
                  >
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#6E6E73]">
                      {entry.slot}
                    </p>
                    <p className="text-xs font-extrabold text-[#1C1C1E]">
                      {rel ? rel.name : "Ranura vacía"}
                    </p>
                    {rel && (
                      <p className="text-[11px] text-[#3A3A3C]">{rel.description}</p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Inventario */}
            <div className="space-y-2 pt-2 border-t border-black/5">
              <p className="text-xs font-bold text-[#1C1C1E]">
                Reliquias conseguidas ({data.inventory.length})
              </p>
              {data.inventory.length === 0 ? (
                <p className="text-xs text-[#6E6E73]">
                  Completa tus 3 encuentros de hoy para abrir tu primer Cofre Holográfico.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {data.inventory.map((inv) => {
                    const rel = findRelicByKey(inv.itemKey);
                    if (!rel) return null;
                    const isEquipped =
                      data.hero.equippedWeaponId === rel.itemKey ||
                      data.hero.equippedAmuletId === rel.itemKey ||
                      data.hero.equippedCloakId === rel.itemKey ||
                      data.hero.equippedCompanionId === rel.itemKey;
                    const rarity = RARITY_META[rel.rarity];
                    return (
                      <div
                        key={inv.id}
                        className="p-3 rounded-2xl bg-[#0B1020] text-white border border-white/10 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <span
                            className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${rarity.badgeCls}`}
                          >
                            {rarity.label}
                          </span>
                          <p className="text-xs font-extrabold truncate">{rel.name}</p>
                          <p className="text-[11px] text-slate-300">{rel.description}</p>
                        </div>
                        <button
                          type="button"
                          disabled={busyAction || isEquipped}
                          onClick={() => handleEquipRelic(rel.itemKey)}
                          className={`min-h-[38px] px-3 rounded-xl text-xs font-bold shrink-0 ${
                            isEquipped
                              ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/40"
                              : "bg-cyan-500 text-slate-950 hover:bg-cyan-400"
                          }`}
                        >
                          {isEquipped ? "Equipada" : "Equipar"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Cambio rápido de Clase */}
            <div className="space-y-2 pt-2 border-t border-black/5">
              <p className="text-xs font-bold text-[#1C1C1E]">Cambiar especialización:</p>
              <div className="flex flex-wrap gap-2">
                {Object.values(HERO_CLASSES).map((cls) => (
                  <button
                    key={cls.id}
                    type="button"
                    disabled={busyAction || data.hero.heroClass === cls.id}
                    onClick={() => handleSelectClass(cls.id)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold border ${
                      data.hero.heroClass === cls.id
                        ? "bg-[#1C1C1E] text-white border-[#1C1C1E]"
                        : "bg-[#F2F2F7] text-[#3A3A3C] border-black/5 hover:bg-[#E5E5EA]"
                    }`}
                  >
                    {cls.name}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Tienda de Créditos */}
          <section className="rounded-3xl bg-[#0B1020] text-white border border-amber-400/30 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-amber-300" />
                <span>Tienda del Gremio (Solo Créditos Ganados)</span>
              </h3>
              <span className="text-xs font-extrabold text-amber-300 inline-flex items-center gap-1">
                <Coins className="w-3.5 h-3.5" />
                <span>{data.hero.credits} disponibles</span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {SHOP_CATALOG.map((item) => {
                const canAfford = data.hero.credits >= item.priceCredits;
                return (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-2xl bg-[#121A33] border border-white/10 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-200 border border-cyan-400/30">
                        {item.badge}
                      </span>
                      <h4 className="text-sm font-extrabold text-white">{item.name}</h4>
                      <p className="text-xs text-slate-300">{item.description}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction || !canAfford}
                      onClick={() => handleBuyShopItem(item.id)}
                      data-testid={`buy-shop-${item.id}`}
                      className="min-h-[42px] w-full rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-white/10 disabled:text-slate-400 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                    >
                      <Coins className="w-3.5 h-3.5" />
                      <span>Canjear por {item.priceCredits}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: GRIMORIO COLECCIONABLE */}
      {activeTab === "grimoire" && (
        <section
          className="rounded-3xl bg-white border border-black/5 shadow-2xs p-4 sm:p-5 space-y-4"
          data-testid="rpg-grimoire-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-[#1C1C1E]">
                Grimorio de Conceptos
              </h3>
              <p className="text-xs text-[#6E6E73]">
                {data.grimoire.filter((g) => g.tier !== "LOCKED").length} de{" "}
                {data.grimoire.length} desbloqueados en tu memoria espaciada
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#8E8E93] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={grimoireQuery}
                onChange={(e) => setGrimoireQuery(e.target.value)}
                placeholder="Buscar concepto..."
                className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-[#F2F2F7] text-xs text-[#1C1C1E] focus:outline-hidden"
              />
            </div>

            <button
              type="button"
              onClick={() => setGrimoireSubjectId("ALL")}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-bold ${
                grimoireSubjectId === "ALL"
                  ? "bg-[#1C1C1E] text-white"
                  : "bg-[#F2F2F7] text-[#3A3A3C]"
              }`}
            >
              Todas
            </button>
            {data.subjectMasteries.map((s) => (
              <button
                key={s.subjectId}
                type="button"
                onClick={() => setGrimoireSubjectId(s.subjectId)}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-bold ${
                  grimoireSubjectId === s.subjectId
                    ? "bg-[#1C1C1E] text-white"
                    : "bg-[#F2F2F7] text-[#3A3A3C]"
                }`}
              >
                {s.emoji} {s.subjectName}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {filteredGrimoire.slice(0, 60).map((entry) => {
              const tier = TIER_META[entry.tier];
              const isUnlocked = entry.tier !== "LOCKED";
              return (
                <div
                  key={`${entry.topicId}:${entry.conceptId}`}
                  className={`p-3.5 rounded-2xl border space-y-1.5 ${tier.borderCls}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#6E6E73] truncate">
                      {entry.subjectEmoji} {entry.subjectName}
                    </span>
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full inline-flex items-center gap-1 shrink-0 ${tier.badgeCls}`}
                    >
                      {isUnlocked ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : (
                        <Lock className="w-3 h-3" />
                      )}
                      <span>{tier.label}</span>
                    </span>
                  </div>
                  <h4 className="text-xs sm:text-sm font-extrabold text-[#1C1C1E]">
                    {entry.title}
                  </h4>
                  <p className="text-xs text-[#3A3A3C] leading-relaxed line-clamp-3">
                    {isUnlocked ? entry.technicalDefinition : entry.plainExplanation}
                  </p>
                </div>
              );
            })}
          </div>
          {filteredGrimoire.length > 60 && (
            <p className="text-center text-xs text-[#6E6E73]">
              Mostrando los primeros 60 de {filteredGrimoire.length} conceptos. Usa el buscador o
              filtra por materia para ver uno específico.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
