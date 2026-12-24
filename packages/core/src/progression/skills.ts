export type SkillId = 'driving' | 'work' | 'social' | 'fitness' | 'survival';

export interface SkillProgress {
  xp: number;
  level: number;
}

export type PlayerSkills = Record<SkillId, SkillProgress>;

export type CareerRankId =
  | 'estagiario'
  | 'assistente'
  | 'analista'
  | 'coordenador'
  | 'gerente'
  | 'diretor';

export type CareerTrackId = 'escritorio' | 'logistica' | 'hospitalidade';

export interface CareerTrackDef {
  id: CareerTrackId;
  label: string;
  description: string;
  shiftMultiplier: number;
  deliveryMultiplier: number;
  shopExtraDiscount: number;
}

export const CAREER_TRACKS: ReadonlyArray<CareerTrackDef> = [
  {
    id: 'escritorio',
    label: 'Escritório',
    description: 'Foco em turnos corporativos em Porto Sol (+12% no salário de turno).',
    shiftMultiplier: 1.12,
    deliveryMultiplier: 1.0,
    shopExtraDiscount: 0,
  },
  {
    id: 'logistica',
    label: 'Logística',
    description: 'Foco em entregas intermunicipais (+18% no valor de contratos).',
    shiftMultiplier: 1.0,
    deliveryMultiplier: 1.18,
    shopExtraDiscount: 0,
  },
  {
    id: 'hospitalidade',
    label: 'Hospitalidade',
    description: 'Foco em relações e comércio local (+4% turno, +5% desconto em lojas e vínculos).',
    shiftMultiplier: 1.04,
    deliveryMultiplier: 1.0,
    shopExtraDiscount: 0.05,
  },
];

export function sanitizeCareerTrackId(raw: unknown): CareerTrackId {
  if (raw === 'logistica' || raw === 'hospitalidade' || raw === 'escritorio') {
    return raw;
  }
  return 'escritorio';
}

export function getCareerTrackDef(track: CareerTrackId): CareerTrackDef {
  return CAREER_TRACKS.find((t) => t.id === track) ?? CAREER_TRACKS[0]!;
}

/** Shift pay multiplier from career track: strictly 1.0 at work Level 1, active at Level 2+. */
export function getCareerTrackShiftMultiplier(track: CareerTrackId, workLevel: number): number {
  const lvl = Number.isFinite(workLevel) ? Math.max(1, Math.trunc(workLevel)) : 1;
  if (lvl <= 1) return 1.0;
  return getCareerTrackDef(track).shiftMultiplier;
}

/** Delivery pay multiplier from career track: strictly 1.0 at driving Level 1, active at Level 2+. */
export function getCareerTrackDeliveryMultiplier(track: CareerTrackId, drivingLevel: number): number {
  const lvl = Number.isFinite(drivingLevel) ? Math.max(1, Math.trunc(drivingLevel)) : 1;
  if (lvl <= 1) return 1.0;
  return getCareerTrackDef(track).deliveryMultiplier;
}

/** Extra shop discount from career track: strictly 0 at social Level 1, active at Level 2+. */
export function getCareerTrackShopExtraDiscount(track: CareerTrackId, socialLevel: number): number {
  const lvl = Number.isFinite(socialLevel) ? Math.max(1, Math.trunc(socialLevel)) : 1;
  if (lvl <= 1) return 0;
  return getCareerTrackDef(track).shopExtraDiscount;
}

export interface CareerRankDef {
  id: CareerRankId;
  label: string;
  minWorkLevel: number;
  salary: number;
}

export interface SkillMeta {
  id: SkillId;
  label: string;
  icon: string;
  description: string;
}

export const MAX_SKILL_LEVEL = 10;

export const SKILL_IDS: ReadonlyArray<SkillId> = [
  'driving',
  'work',
  'social',
  'fitness',
  'survival',
];

export const SKILL_CATALOG: ReadonlyArray<SkillMeta> = [
  {
    id: 'driving',
    label: 'Condução',
    icon: '🚗',
    description: 'Reduz o consumo de combustível e melhora o controle ao volante.',
  },
  {
    id: 'work',
    label: 'Ofício & Carreira',
    icon: '💼',
    description: 'Desbloqueia promoções e salários maiores por turno.',
  },
  {
    id: 'social',
    label: 'Comunicação',
    icon: '🗣️',
    description: 'Rende descontos progressivos em lojas e fortalece vínculos.',
  },
  {
    id: 'fitness',
    label: 'Preparo Físico',
    icon: '🏃',
    description: 'Reduz o gasto de energia ao caminhar e correr.',
  },
  {
    id: 'survival',
    label: 'Culinária & Sobrevivência',
    icon: '🍲',
    description: 'Aumenta o aproveitamento de refeições e curativos.',
  },
];

/** Total cumulative XP needed to reach each level 1..10. */
export const SKILL_XP_THRESHOLDS: ReadonlyArray<number> = [
  0, // level 1
  60, // level 2
  150, // level 3
  270, // level 4
  420, // level 5
  600, // level 6
  820, // level 7
  1080, // level 8
  1380, // level 9
  1750, // level 10
];

export const CAREER_RANKS: ReadonlyArray<CareerRankDef> = [
  { id: 'estagiario', label: 'Estagiário', minWorkLevel: 1, salary: 35 },
  { id: 'assistente', label: 'Assistente', minWorkLevel: 2, salary: 45 },
  { id: 'analista', label: 'Analista', minWorkLevel: 4, salary: 56 },
  { id: 'coordenador', label: 'Coordenador', minWorkLevel: 6, salary: 68 },
  { id: 'gerente', label: 'Gerente', minWorkLevel: 8, salary: 82 },
  { id: 'diretor', label: 'Diretor', minWorkLevel: 10, salary: 98 },
];

export function xpForLevel(level: number): number {
  const idx = Math.max(0, Math.min(MAX_SKILL_LEVEL - 1, Math.trunc(level) - 1));
  return SKILL_XP_THRESHOLDS[idx]!;
}

export function levelFromXp(xp: number): number {
  const safeXp = Number.isFinite(xp) ? Math.max(0, xp) : 0;
  let lvl = 1;
  for (let i = 1; i < SKILL_XP_THRESHOLDS.length; i += 1) {
    if (safeXp >= SKILL_XP_THRESHOLDS[i]!) {
      lvl = i + 1;
    } else {
      break;
    }
  }
  return lvl;
}

export function createInitialSkills(): PlayerSkills {
  return {
    driving: { xp: 0, level: 1 },
    work: { xp: 0, level: 1 },
    social: { xp: 0, level: 1 },
    fitness: { xp: 0, level: 1 },
    survival: { xp: 0, level: 1 },
  };
}

export function cloneSkills(skills: PlayerSkills): PlayerSkills {
  return {
    driving: { ...skills.driving },
    work: { ...skills.work },
    social: { ...skills.social },
    fitness: { ...skills.fitness },
    survival: { ...skills.survival },
  };
}

export function sanitizeSkills(raw: unknown): PlayerSkills {
  const out = createInitialSkills();
  if (!raw || typeof raw !== 'object') {
    return out;
  }
  const src = raw as Partial<Record<SkillId, Partial<SkillProgress>>>;
  for (const id of SKILL_IDS) {
    const entry = src[id];
    if (!entry || typeof entry !== 'object') continue;
    const xp =
      typeof entry.xp === 'number' && Number.isFinite(entry.xp)
        ? Math.max(0, Math.round(entry.xp * 100) / 100)
        : 0;
    out[id] = { xp, level: levelFromXp(xp) };
  }
  return out;
}

export function addSkillXp(
  skills: PlayerSkills,
  id: SkillId,
  amount: number,
): { leveledUp: boolean; previousLevel: number; newLevel: number } {
  const entry = skills[id];
  const previousLevel = entry.level;
  if (!Number.isFinite(amount) || amount <= 0) {
    return { leveledUp: false, previousLevel, newLevel: previousLevel };
  }
  entry.xp = Math.round((entry.xp + amount) * 100) / 100;
  entry.level = levelFromXp(entry.xp);
  return {
    leveledUp: entry.level > previousLevel,
    previousLevel,
    newLevel: entry.level,
  };
}

export function getCareerRank(workLevel: number): CareerRankDef {
  const lvl = Number.isFinite(workLevel) ? Math.max(1, Math.trunc(workLevel)) : 1;
  let current = CAREER_RANKS[0]!;
  for (const rank of CAREER_RANKS) {
    if (lvl >= rank.minWorkLevel) {
      current = rank;
    }
  }
  return current;
}

export function getNextCareerRank(workLevel: number): CareerRankDef | null {
  const lvl = Number.isFinite(workLevel) ? Math.max(1, Math.trunc(workLevel)) : 1;
  for (const rank of CAREER_RANKS) {
    if (lvl < rank.minWorkLevel) {
      return rank;
    }
  }
  return null;
}

/** Fuel multiplier: strictly 1.0 at level 1, down to ~0.73 at level 10. */
export function getDrivingFuelMultiplier(level: number): number {
  const lvl = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.trunc(level || 1)));
  return Math.max(0.7, 1 - (lvl - 1) * 0.03);
}

/** Shop discount fraction: strictly 0.0 at level 1, up to 0.18 (18%) at level 10. */
export function getSocialShopDiscount(level: number): number {
  const lvl = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.trunc(level || 1)));
  return Math.min(0.18, (lvl - 1) * 0.02);
}

/** Energy drain multiplier while moving on foot: strictly 1.0 at level 1, down to 0.73 at level 10. */
export function getFitnessEnergyDrainMultiplier(level: number): number {
  const lvl = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.trunc(level || 1)));
  return Math.max(0.7, 1 - (lvl - 1) * 0.03);
}

/** Recovery multiplier for nutritious food/medical items: strictly 1.0 at level 1, up to 1.36 at level 10. */
export function getSurvivalRecoveryMultiplier(level: number): number {
  const lvl = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.trunc(level || 1)));
  return Math.min(1.4, 1 + (lvl - 1) * 0.04);
}

/** Delivery tip multiplier from Driving skill: strictly 1.0 at level 1, up to 1.18 at level 10. */
export function getDrivingDeliveryTipMultiplier(level: number): number {
  const lvl = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.trunc(level || 1)));
  return Math.round((1 + (lvl - 1) * 0.02) * 100) / 100;
}

/** Extra speeding-fine cooldown minutes from Driving Lv.4+: 0 at Lv.1..3, up to +105 min at Lv.10. */
export function getDrivingFineCooldownBonusMinutes(level: number): number {
  const lvl = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.trunc(level || 1)));
  return lvl >= 4 ? (lvl - 3) * 15 : 0;
}

/** Starting NPC affinity bonus from Social Lv.3+: 0 at Lv.1..2, up to +16 at Lv.10. */
export function getSocialStartingAffinityBonus(level: number): number {
  const lvl = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.trunc(level || 1)));
  return lvl >= 3 ? (lvl - 2) * 2 : 0;
}

/** Fine-enforcement negotiation bonus probability: 0.0 at level 1, up to 0.36 at level 10. */
export function getSocialNegotiationBonus(level: number): number {
  const lvl = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.trunc(level || 1)));
  return Math.round((lvl - 1) * 0.04 * 100) / 100;
}
