import { CityId } from '../world/types.js';
import { NpcRelationshipMemory } from '../npcs/relationships.js';

export type MilestoneId =
  | 'first_shift'
  | 'steady_worker'
  | 'savings_100'
  | 'savings_500'
  | 'first_friend'
  | 'social_circle'
  | 'three_cities'
  | 'road_trip'
  | 'city_explorer'
  | 'week_survivor'
  | 'steady_hands'
  | 'good_neighbor'
  | 'three_horizons';

export type MilestoneCategory = 'survival' | 'career' | 'social' | 'exploration' | 'wealth';

export interface LifeMilestoneDef {
  id: MilestoneId;
  title: string;
  description: string;
  icon: string;
  category: MilestoneCategory;
  target: number;
}

export interface LifeMilestoneState extends LifeMilestoneDef {
  unlocked: boolean;
  unlockedDay: number | null;
  progress: number;
}

export interface LifeProgressStats {
  shiftsCompleted: number;
  visitedCityIds: CityId[];
  carTilesDriven: number;
  visitedBuildingIds: string[];
  eventsResolved: number;
  deliveriesHighIntegrity?: number;
  followUpsResolved?: number;
  deliveriesCompleted?: number;
}

export interface MilestoneEvalInput {
  day: number;
  money: number;
  relationships: ReadonlyArray<NpcRelationshipMemory>;
  stats: LifeProgressStats;
}

export const MILESTONE_CATALOG: ReadonlyArray<LifeMilestoneDef> = [
  {
    id: 'first_shift',
    title: 'Primeiro Salário',
    description: 'Conclua seu primeiro turno de trabalho.',
    icon: '💼',
    category: 'career',
    target: 1,
  },
  {
    id: 'steady_worker',
    title: 'Rotina Firme',
    description: 'Complete 5 turnos de trabalho.',
    icon: '🏗️',
    category: 'career',
    target: 5,
  },
  {
    id: 'savings_100',
    title: 'Primeira Reserva',
    description: 'Junte $100 no bolso.',
    icon: '💵',
    category: 'wealth',
    target: 100,
  },
  {
    id: 'savings_500',
    title: 'Estabilidade Financeira',
    description: 'Alcance $500 acumulados.',
    icon: '💰',
    category: 'wealth',
    target: 500,
  },
  {
    id: 'first_friend',
    title: 'Amizade Verdadeira',
    description: 'Conquiste seu primeiro amigo na cidade.',
    icon: '🤝',
    category: 'social',
    target: 1,
  },
  {
    id: 'social_circle',
    title: 'Círculo Social',
    description: 'Conheça 5 moradores diferentes.',
    icon: '👥',
    category: 'social',
    target: 5,
  },
  {
    id: 'three_cities',
    title: 'Viajante do Vale',
    description: 'Visite Vila Aurora, Porto Sol e Serra Verde.',
    icon: '🗺️',
    category: 'exploration',
    target: 3,
  },
  {
    id: 'road_trip',
    title: 'Pé na Estrada',
    description: 'Dirija 40 tiles com seu carro.',
    icon: '🚗',
    category: 'exploration',
    target: 40,
  },
  {
    id: 'city_explorer',
    title: 'Explorador Urbano',
    description: 'Entre em 3 edificações diferentes.',
    icon: '🏛️',
    category: 'exploration',
    target: 3,
  },
  {
    id: 'week_survivor',
    title: 'Primeira Semana',
    description: 'Chegue vivo ao Dia 8.',
    icon: '🌅',
    category: 'survival',
    target: 8,
  },
  {
    id: 'steady_hands',
    title: 'Mão Firme',
    description: 'Conclua 3 entregas com integridade igual ou superior a 90%.',
    icon: '📦',
    category: 'career',
    target: 3,
  },
  {
    id: 'good_neighbor',
    title: 'Bom Vizinho',
    description: 'Conclua 3 encontros de retorno ou gestos comunitários.',
    icon: '🤝',
    category: 'social',
    target: 3,
  },
  {
    id: 'three_horizons',
    title: 'Três Horizontes',
    description: 'Visite as 3 cidades e conclua ao menos 1 entrega.',
    icon: '🧭',
    category: 'exploration',
    target: 4,
  },
];

const VALID_CITY_IDS = new Set<string>(['vila_aurora', 'porto_sol', 'serra_verde']);
const VALID_MILESTONE_IDS = new Set<string>(MILESTONE_CATALOG.map((m) => m.id));

export function createInitialLifeProgressStats(initialCityId?: CityId | null): LifeProgressStats {
  return {
    shiftsCompleted: 0,
    visitedCityIds: initialCityId && VALID_CITY_IDS.has(initialCityId) ? [initialCityId] : [],
    carTilesDriven: 0,
    visitedBuildingIds: [],
    eventsResolved: 0,
  };
}

export function sanitizeLifeProgressStats(
  raw: unknown,
  fallbackCityId?: CityId | null,
): LifeProgressStats {
  const base = createInitialLifeProgressStats(fallbackCityId);
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  const src = raw as Partial<Record<keyof LifeProgressStats, unknown>>;

  const shiftsCompleted =
    typeof src.shiftsCompleted === 'number' && Number.isFinite(src.shiftsCompleted)
      ? Math.max(0, Math.trunc(src.shiftsCompleted))
      : 0;
  const carTilesDriven =
    typeof src.carTilesDriven === 'number' && Number.isFinite(src.carTilesDriven)
      ? Math.max(0, Math.round(src.carTilesDriven * 100) / 100)
      : 0;
  const eventsResolved =
    typeof src.eventsResolved === 'number' && Number.isFinite(src.eventsResolved)
      ? Math.max(0, Math.trunc(src.eventsResolved))
      : 0;

  const citySet = new Set<CityId>(base.visitedCityIds);
  if (Array.isArray(src.visitedCityIds)) {
    for (const item of src.visitedCityIds) {
      if (typeof item === 'string' && VALID_CITY_IDS.has(item)) {
        citySet.add(item as CityId);
      }
    }
  }

  const buildingSet = new Set<string>();
  if (Array.isArray(src.visitedBuildingIds)) {
    for (const item of src.visitedBuildingIds) {
      if (typeof item === 'string' && item.trim().length > 0 && buildingSet.size < 64) {
        buildingSet.add(item.trim());
      }
    }
  }

  const deliveriesHighIntegrity =
    typeof src.deliveriesHighIntegrity === 'number' && Number.isFinite(src.deliveriesHighIntegrity)
      ? Math.max(0, Math.trunc(src.deliveriesHighIntegrity))
      : 0;
  const followUpsResolved =
    typeof src.followUpsResolved === 'number' && Number.isFinite(src.followUpsResolved)
      ? Math.max(0, Math.trunc(src.followUpsResolved))
      : 0;
  const deliveriesCompleted =
    typeof src.deliveriesCompleted === 'number' && Number.isFinite(src.deliveriesCompleted)
      ? Math.max(0, Math.trunc(src.deliveriesCompleted))
      : 0;

  return {
    shiftsCompleted,
    visitedCityIds: Array.from(citySet),
    carTilesDriven,
    visitedBuildingIds: Array.from(buildingSet),
    eventsResolved,
    ...(deliveriesHighIntegrity > 0 ? { deliveriesHighIntegrity } : {}),
    ...(followUpsResolved > 0 ? { followUpsResolved } : {}),
    ...(deliveriesCompleted > 0 ? { deliveriesCompleted } : {}),
  };
}

export function sanitizeUnlockedMilestones(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') {
    return out;
  }
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!VALID_MILESTONE_IDS.has(key)) {
      continue;
    }
    if (typeof val === 'number' && Number.isFinite(val) && val >= 1) {
      out[key] = Math.trunc(val);
    }
  }
  return out;
}

function computeProgress(def: LifeMilestoneDef, input: MilestoneEvalInput): number {
  switch (def.id) {
    case 'first_shift':
    case 'steady_worker':
      return input.stats.shiftsCompleted;
    case 'savings_100':
    case 'savings_500':
      return Math.max(0, Math.floor(Number.isFinite(input.money) ? input.money : 0));
    case 'first_friend':
      return input.relationships.filter((r) => r.tier === 'amigo' || r.tier === 'melhor_amigo')
        .length;
    case 'social_circle':
      return input.relationships.length;
    case 'three_cities':
      return input.stats.visitedCityIds.length;
    case 'road_trip':
      return Math.floor(input.stats.carTilesDriven);
    case 'city_explorer':
      return input.stats.visitedBuildingIds.length;
    case 'week_survivor':
      return Math.max(1, Math.trunc(input.day));
    case 'steady_hands':
      return Math.max(0, Math.trunc(input.stats.deliveriesHighIntegrity ?? 0));
    case 'good_neighbor':
      return Math.max(0, Math.trunc(input.stats.followUpsResolved ?? 0));
    case 'three_horizons': {
      const cities = Math.min(3, input.stats.visitedCityIds.length);
      const delivered = (input.stats.deliveriesCompleted ?? 0) >= 1 ? 1 : 0;
      return cities + delivered;
    }
  }
}

export function evaluateLifeMilestones(
  unlockedDays: Readonly<Record<string, number>>,
  input: MilestoneEvalInput,
): { milestones: LifeMilestoneState[]; newlyUnlocked: LifeMilestoneState[] } {
  const milestones: LifeMilestoneState[] = [];
  const newlyUnlocked: LifeMilestoneState[] = [];
  const currentDay = Math.max(1, Math.trunc(Number.isFinite(input.day) ? input.day : 1));

  for (const def of MILESTONE_CATALOG) {
    const rawProgress = computeProgress(def, input);
    const alreadyUnlockedDay = unlockedDays[def.id];
    const isAlreadyUnlocked = typeof alreadyUnlockedDay === 'number' && alreadyUnlockedDay >= 1;
    const meetsNow = rawProgress >= def.target;
    const unlocked = isAlreadyUnlocked || meetsNow;
    const unlockedDay = isAlreadyUnlocked ? alreadyUnlockedDay : meetsNow ? currentDay : null;

    const state: LifeMilestoneState = {
      ...def,
      unlocked,
      unlockedDay,
      progress: unlocked ? def.target : Math.max(0, Math.min(def.target, rawProgress)),
    };
    milestones.push(state);
    if (!isAlreadyUnlocked && meetsNow) {
      newlyUnlocked.push(state);
    }
  }

  return { milestones, newlyUnlocked };
}
