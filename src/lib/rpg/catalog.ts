export type HeroClassId = "CYBERMAGE" | "SENTINEL" | "SHADOW_HUNTER" | "SYNTHESIZER";
export type RpgRarity = "COMMON" | "UNCOMMON" | "RARE" | "EPIC" | "LEGENDARY";
export type RelicSlot = "WEAPON" | "AMULET" | "CLOAK" | "COMPANION";
export type HunterRank = "E" | "D" | "C" | "B" | "A" | "S" | "NACIONAL";

export interface StatModifiers {
  xpNewBonusPct: number;
  xpReviewBonusPct: number;
  creditsBonusPct: number;
  bossDamageBonusPct: number;
  speedCritBonusPct: number;
}

export interface HeroClassDef {
  id: HeroClassId;
  name: string;
  roleTag: string;
  description: string;
  passiveLabel: string;
  accentHex: string;
  imageUrl: string;
  modifiers: StatModifiers;
}

export const HERO_CLASSES: Record<HeroClassId, HeroClassDef> = {
  CYBERMAGE: {
    id: "CYBERMAGE",
    name: "Mago Cibernético",
    roleTag: "Especialista en Conceptos Nuevos",
    description:
      "Decodifica temas inéditos con runas holográficas y acelera tu subida de nivel.",
    passiveLabel: "+20% XP en conceptos nuevos · +10% Daño al Jefe",
    accentHex: "#00E5FF",
    imageUrl: "/rpg/class-cybermage.jpg",
    modifiers: {
      xpNewBonusPct: 20,
      xpReviewBonusPct: 0,
      creditsBonusPct: 0,
      bossDamageBonusPct: 10,
      speedCritBonusPct: 0,
    },
  },
  SENTINEL: {
    id: "SENTINEL",
    name: "Centinela Cuántico",
    roleTag: "Vanguardia de Disciplina",
    description:
      "Resiste semanas pesadas con estabilidad inquebrantable y golpes demoledores.",
    passiveLabel: "+20% Daño al Jefe Semanal · +15% Créditos diarios",
    accentHex: "#F59E0B",
    imageUrl: "/rpg/class-sentinel.jpg",
    modifiers: {
      xpNewBonusPct: 0,
      xpReviewBonusPct: 5,
      creditsBonusPct: 15,
      bossDamageBonusPct: 20,
      speedCritBonusPct: 0,
    },
  },
  SHADOW_HUNTER: {
    id: "SHADOW_HUNTER",
    name: "Cazador Sombrío",
    roleTag: "Asesino de Respuesta Rápida",
    description:
      "Casta los aciertos antes de 10s para desatar críticos relámpago de altísimo daño.",
    passiveLabel: "+30% Bono por Crítico Relámpago · +15% Daño al Jefe",
    accentHex: "#A855F7",
    imageUrl: "/rpg/class-hunter.jpg",
    modifiers: {
      xpNewBonusPct: 5,
      xpReviewBonusPct: 5,
      creditsBonusPct: 5,
      bossDamageBonusPct: 15,
      speedCritBonusPct: 30,
    },
  },
  SYNTHESIZER: {
    id: "SYNTHESIZER",
    name: "Sintetizador Neural",
    roleTag: "Alquimista de Memoria",
    description:
      "Transforma cada repaso espaciado en oro puro y dominio permanente.",
    passiveLabel: "+25% XP en repasos · +20% Créditos ganados",
    accentHex: "#10B981",
    imageUrl: "/rpg/class-synthesizer.jpg",
    modifiers: {
      xpNewBonusPct: 0,
      xpReviewBonusPct: 25,
      creditsBonusPct: 20,
      bossDamageBonusPct: 0,
      speedCritBonusPct: 5,
    },
  },
};

export interface RelicItemDef {
  itemKey: string;
  name: string;
  slot: RelicSlot;
  rarity: RpgRarity;
  description: string;
  modifiers: Partial<StatModifiers>;
}

export const RELIC_CATALOG: RelicItemDef[] = [
  // WEAPON
  {
    itemKey: "weapon_stylus_common",
    name: "Estilete de Datos Mk.I",
    slot: "WEAPON",
    rarity: "COMMON",
    description: "Puntero básico de academia. +5% daño al Jefe Semanal.",
    modifiers: { bossDamageBonusPct: 5 },
  },
  {
    itemKey: "weapon_blade_uncommon",
    name: "Filo de Sintaxis",
    slot: "WEAPON",
    rarity: "UNCOMMON",
    description: "Hoja de plasma azul. +10% daño al Jefe y +5% XP nueva.",
    modifiers: { bossDamageBonusPct: 10, xpNewBonusPct: 5 },
  },
  {
    itemKey: "weapon_codex_rare",
    name: "Códice Holográfico",
    slot: "WEAPON",
    rarity: "RARE",
    description: "Compila argumentos en tiempo real. +15% XP nueva y +10% daño.",
    modifiers: { xpNewBonusPct: 15, bossDamageBonusPct: 10 },
  },
  {
    itemKey: "weapon_eclipse_legendary",
    name: "Katana del Monarca S-Rank",
    slot: "WEAPON",
    rarity: "LEGENDARY",
    description: "Arma legendaria de rango nacional. +25% daño al Jefe y +20% Crítico.",
    modifiers: { bossDamageBonusPct: 25, speedCritBonusPct: 20, xpNewBonusPct: 10 },
  },

  // AMULET
  {
    itemKey: "amulet_chip_common",
    name: "Chip de Enfoque",
    slot: "AMULET",
    rarity: "COMMON",
    description: "Estabiliza tu lectura. +5% XP en repasos.",
    modifiers: { xpReviewBonusPct: 5 },
  },
  {
    itemKey: "amulet_prism_uncommon",
    name: "Prisma de Síntesis",
    slot: "AMULET",
    rarity: "UNCOMMON",
    description: "Conecta ideas clave. +10% XP en repasos y +5% créditos.",
    modifiers: { xpReviewBonusPct: 10, creditsBonusPct: 5 },
  },
  {
    itemKey: "amulet_chrono_rare",
    name: "Cronómetro Neural",
    slot: "AMULET",
    rarity: "RARE",
    description: "Afila tus reflejos en combate. +15% Crítico Relámpago.",
    modifiers: { speedCritBonusPct: 15, xpReviewBonusPct: 10 },
  },
  {
    itemKey: "amulet_singularity_epic",
    name: "Núcleo de Singularidad",
    slot: "AMULET",
    rarity: "EPIC",
    description: "Amplifica todo aprendizaje activo. +18% XP nueva y repasos.",
    modifiers: { xpNewBonusPct: 18, xpReviewBonusPct: 18 },
  },

  // CLOAK
  {
    itemKey: "cloak_kevlar_common",
    name: "Capa de Fibra Nocturna",
    slot: "CLOAK",
    rarity: "COMMON",
    description: "Te protege del cansancio nocturno. +5% créditos.",
    modifiers: { creditsBonusPct: 5 },
  },
  {
    itemKey: "cloak_neon_uncommon",
    name: "Manto de Neón Violeta",
    slot: "CLOAK",
    rarity: "UNCOMMON",
    description: "Desliza entre tareas. +10% créditos y +5% daño al Jefe.",
    modifiers: { creditsBonusPct: 10, bossDamageBonusPct: 5 },
  },
  {
    itemKey: "cloak_phantom_epic",
    name: "Abrigo del Cazador Fantasma",
    slot: "CLOAK",
    rarity: "EPIC",
    description: "Acelera duelos nocturnos. +15% Crítico y +15% créditos.",
    modifiers: { speedCritBonusPct: 15, creditsBonusPct: 15 },
  },
  {
    itemKey: "cloak_sovereign_legendary",
    name: "Capa del Soberano Académico",
    slot: "CLOAK",
    rarity: "LEGENDARY",
    description: "Insignia de élite. +25% créditos, +15% daño y +15% XP.",
    modifiers: { creditsBonusPct: 25, bossDamageBonusPct: 15, xpNewBonusPct: 15 },
  },

  // COMPANION
  {
    itemKey: "companion_drone_common",
    name: "Mini-Dron Spark",
    slot: "COMPANION",
    rarity: "COMMON",
    description: "Escanea apuntes por ti. +5% daño al Jefe Semanal.",
    modifiers: { bossDamageBonusPct: 5 },
  },
  {
    itemKey: "companion_owl_rare",
    name: "Búho Cibernético Athena",
    slot: "COMPANION",
    rarity: "RARE",
    description: "Te recuerda repasos en el instante exacto. +15% XP en repasos.",
    modifiers: { xpReviewBonusPct: 15, creditsBonusPct: 10 },
  },
  {
    itemKey: "companion_wolf_epic",
    name: "Lobo de Sombras Fenrir",
    slot: "COMPANION",
    rarity: "EPIC",
    description: "Ataca en manada contra jefes. +20% daño al Jefe Semanal.",
    modifiers: { bossDamageBonusPct: 20, speedCritBonusPct: 10 },
  },
  {
    itemKey: "companion_phoenix_legendary",
    name: "Fénix Cuántico Ignis",
    slot: "COMPANION",
    rarity: "LEGENDARY",
    description: "Compañero mítico. +20% XP global, +20% créditos y +20% daño.",
    modifiers: {
      xpNewBonusPct: 20,
      xpReviewBonusPct: 20,
      creditsBonusPct: 20,
      bossDamageBonusPct: 20,
    },
  },
];

export interface ShopItemDef {
  id: string;
  name: string;
  description: string;
  priceCredits: number;
  kind: "DOUBLE_XP" | "STREAK_SHIELD" | "CRATE_STANDARD" | "CRATE_EPIC";
  badge: string;
}

export const SHOP_CATALOG: ShopItemDef[] = [
  {
    id: "consumable_double_xp",
    name: "Elixir Neural 2x XP",
    description: "Duplica toda la XP que ganes en combates hoy.",
    priceCredits: 120,
    kind: "DOUBLE_XP",
    badge: "Buff 2x XP",
  },
  {
    id: "consumable_streak_shield",
    name: "Escudo Cuántico de Racha",
    description: "Añade +1 Escudo automático para proteger tu racha (máx. 3).",
    priceCredits: 150,
    kind: "STREAK_SHIELD",
    badge: "+1 Escudo",
  },
  {
    id: "loot_crate_standard",
    name: "Cápsula Holográfica",
    description: "Abre una reliquia aleatoria para equipar a tu Cazador.",
    priceCredits: 100,
    kind: "CRATE_STANDARD",
    badge: "Reliquia",
  },
  {
    id: "loot_crate_epic",
    name: "Bóveda de Élite (Raro+)",
    description: "Garantiza una reliquia Rara, Épica o Legendaria.",
    priceCredits: 240,
    kind: "CRATE_EPIC",
    badge: "Raro+ Garantizado",
  },
];

export interface WeeklyBossDef {
  bossKey: string;
  name: string;
  subtitle: string;
  lore: string;
  imageUrl: string;
  maxHp: number;
  rewardTitle: string;
}

export const WEEKLY_BOSS_CATALOG: WeeklyBossDef[] = [
  {
    bossKey: "OBLIVION_CORE",
    name: "Titán del Olvido",
    subtitle: "Jefe Semanal · Sector Memoria",
    lore: "Borra los apuntes que no repasas. Cada concepto vencido destruye su coraza.",
    imageUrl: "/rpg/boss-oblivion.jpg",
    maxHp: 1000,
    rewardTitle: "Destructor del Olvido",
  },
  {
    bossKey: "DISTRACTION_HYDRA",
    name: "Hidra de la Procrastinación",
    subtitle: "Jefe Semanal · Sector Enfoque",
    lore: "Multiplica excusas cuando pospones tus entregas. Un combo x3 corta sus cabezas.",
    imageUrl: "/rpg/boss-hydra.jpg",
    maxHp: 1000,
    rewardTitle: "Domador de Hidras",
  },
  {
    bossKey: "EXAM_LEVIATHAN",
    name: "Leviatán del Parcial",
    subtitle: "Jefe Semanal · Sector Evaluación",
    lore: "Guardián blindado contra definiciones vagas. Atácalo con definiciones técnicas exactas.",
    imageUrl: "/rpg/boss-oblivion.jpg",
    maxHp: 1200,
    rewardTitle: "Vencedor de Parciales",
  },
];

export interface DailyQuestTemplate {
  questKey: string;
  title: string;
  target: number;
  rewardXp: number;
  rewardCredits: number;
}

export const DAILY_QUEST_TEMPLATES: DailyQuestTemplate[] = [
  {
    questKey: "FINISH_3_ENCOUNTERS",
    title: "Vence 3 encuentros de Dosis Diaria",
    target: 3,
    rewardXp: 60,
    rewardCredits: 45,
  },
  {
    questKey: "COMBO_3_HITS",
    title: "Encadena un combo de 3 aciertos",
    target: 3,
    rewardXp: 45,
    rewardCredits: 35,
  },
  {
    questKey: "DEAL_350_BOSS_DMG",
    title: "Inflige 350 de daño al Jefe Semanal",
    target: 350,
    rewardXp: 50,
    rewardCredits: 40,
  },
];

export const RARITY_META: Record<
  RpgRarity,
  { label: string; borderCls: string; badgeCls: string; glowCls: string }
> = {
  COMMON: {
    label: "Común",
    borderCls: "border-slate-500/40",
    badgeCls: "bg-slate-500/20 text-slate-200 border-slate-400/30",
    glowCls: "",
  },
  UNCOMMON: {
    label: "Poco común",
    borderCls: "border-emerald-400/50",
    badgeCls: "bg-emerald-500/20 text-emerald-300 border-emerald-400/40",
    glowCls: "shadow-[0_0_15px_rgba(16,185,129,0.2)]",
  },
  RARE: {
    label: "Raro",
    borderCls: "border-cyan-400/60",
    badgeCls: "bg-cyan-500/20 text-cyan-200 border-cyan-400/40",
    glowCls: "shadow-[0_0_20px_rgba(0,229,255,0.25)]",
  },
  EPIC: {
    label: "Épico",
    borderCls: "border-purple-400/70",
    badgeCls: "bg-purple-500/25 text-purple-200 border-purple-400/50",
    glowCls: "shadow-[0_0_24px_rgba(168,85,247,0.35)]",
  },
  LEGENDARY: {
    label: "Legendario",
    borderCls: "border-amber-400/80",
    badgeCls: "bg-amber-500/25 text-amber-200 border-amber-400/60",
    glowCls: "shadow-[0_0_28px_rgba(245,158,11,0.4)]",
  },
};

export const RANK_META: Record<HunterRank, { label: string; badgeCls: string }> = {
  E: { label: "RANGO E", badgeCls: "bg-slate-600/40 text-slate-200 border-slate-400/40" },
  D: { label: "RANGO D", badgeCls: "bg-emerald-600/30 text-emerald-200 border-emerald-400/50" },
  C: { label: "RANGO C", badgeCls: "bg-cyan-500/25 text-cyan-200 border-cyan-400/60" },
  B: { label: "RANGO B", badgeCls: "bg-blue-500/30 text-blue-200 border-blue-400/60" },
  A: { label: "RANGO A", badgeCls: "bg-purple-500/30 text-purple-200 border-purple-400/60" },
  S: { label: "RANGO S", badgeCls: "bg-amber-500/30 text-amber-200 border-amber-400/70" },
  NACIONAL: {
    label: "RANGO NACIONAL",
    badgeCls: "bg-gradient-to-r from-amber-500/40 to-fuchsia-500/40 text-amber-100 border-amber-300/80",
  },
};

export function findRelicByKey(key: string | null | undefined): RelicItemDef | null {
  if (!key) return null;
  return RELIC_CATALOG.find((item) => item.itemKey === key) ?? null;
}

export function findShopItemById(id: string): ShopItemDef | null {
  return SHOP_CATALOG.find((item) => item.id === id) ?? null;
}
