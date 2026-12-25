import { createPrng, hashCoords, hashSeed } from '../rng/prng.js';
import { getFixedWorld } from '../world/fixedWorld.js';
import type { BuildingFootprint, CityId } from '../world/types.js';
import type { SkillId } from './skills.js';

export type DailyObjectiveKind =
  | 'work_shift'
  | 'talk_npcs'
  | 'drive_tiles'
  | 'complete_delivery'
  | 'eat_nutritious';

export interface DailyObjective {
  id: string;
  kind: DailyObjectiveKind;
  title: string;
  icon: string;
  target: number;
  progress: number;
  completed: boolean;
  rewardMoney: number;
  rewardSkill: SkillId;
  rewardXp: number;
}

export interface DeliveryContract {
  id: string;
  day: number;
  title: string;
  cargoLabel: string;
  fromBuildingId: string;
  fromName: string;
  fromCityId: CityId;
  fromCityName: string;
  fromDoorTx?: number;
  fromDoorTy?: number;
  toBuildingId: string;
  toName: string;
  toCityId: CityId;
  toCityName: string;
  toDoorTx: number;
  toDoorTy: number;
  distanceTiles: number;
  payout: number;
  fragile: boolean;
  fragileBonus: number;
}

export interface ActiveDelivery extends DeliveryContract {
  acceptedAtCarHealth: number;
  damagedDuringTrip: boolean;
  pickedUp?: boolean;
  deadlineMinute?: number;
  cargoIntegrity?: number;
}

export const WEATHER_HAZARD_DELIVERY_BONUS = 12;
export const LATE_DELIVERY_PAYOUT_FACTOR = 0.7;

export function computeDeliveryDeadlineMinute(acceptedAtMinute: number, distanceTiles: number): number {
  const safeStart = Number.isFinite(acceptedAtMinute) ? Math.max(0, acceptedAtMinute) : 0;
  const safeDist = Number.isFinite(distanceTiles) ? Math.max(0, distanceTiles) : 0;
  return Math.round(safeStart + 180 + safeDist * 2.5);
}

export function computeDeliveryIntegrityFactor(cargoIntegrity: number): number {
  const pct = Math.max(0, Math.min(100, Number.isFinite(cargoIntegrity) ? cargoIntegrity : 100));
  return Math.round((0.75 + (pct / 100) * 0.25) * 100) / 100;
}

export function computeDeliveryFragileBonus(
  fragile: boolean,
  fragileBonus: number,
  cargoIntegrity: number,
  damagedDuringTrip: boolean,
): number {
  if (!fragile) return 0;
  const pct = Math.max(0, Math.min(100, Number.isFinite(cargoIntegrity) ? cargoIntegrity : damagedDuringTrip ? 60 : 100));
  if (pct >= 85) return fragileBonus;
  if (pct >= 50) return Math.round(fragileBonus * 0.5);
  return 0;
}

export function sanitizeCompletedDeliveryIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= 128) break;
  }
  return out;
}

const CITY_LABELS: Record<CityId, string> = {
  vila_aurora: 'Vila Aurora',
  porto_sol: 'Porto Sol',
  serra_verde: 'Serra Verde',
};

const CARGO_LABELS: ReadonlyArray<string> = [
  'Caixa de suprimentos médicos',
  'Encomenda de pães artesanais',
  'Lote de livros e documentos',
  'Peças automotivas urgentes',
  'Cesta de café especial',
  'Documentos contábeis lacrados',
];

const DAILY_POOL: ReadonlyArray<{
  kind: DailyObjectiveKind;
  title: string;
  icon: string;
  target: number;
  rewardMoney: number;
  rewardSkill: SkillId;
  rewardXp: number;
}> = [
  {
    kind: 'work_shift',
    title: 'Concluir 1 turno de trabalho',
    icon: '💼',
    target: 1,
    rewardMoney: 20,
    rewardSkill: 'work',
    rewardXp: 25,
  },
  {
    kind: 'talk_npcs',
    title: 'Conversar com 2 moradores',
    icon: '🗣️',
    target: 2,
    rewardMoney: 15,
    rewardSkill: 'social',
    rewardXp: 22,
  },
  {
    kind: 'drive_tiles',
    title: 'Dirigir 25 tiles pelas vias',
    icon: '🚗',
    target: 25,
    rewardMoney: 18,
    rewardSkill: 'driving',
    rewardXp: 22,
  },
  {
    kind: 'eat_nutritious',
    title: 'Consumir 1 refeição nutritiva',
    icon: '🥗',
    target: 1,
    rewardMoney: 15,
    rewardSkill: 'survival',
    rewardXp: 20,
  },
  {
    kind: 'complete_delivery',
    title: 'Realizar 1 entrega intermunicipal',
    icon: '📦',
    target: 1,
    rewardMoney: 35,
    rewardSkill: 'driving',
    rewardXp: 35,
  },
];

export function generateDailyObjectives(seed: string, day: number): DailyObjective[] {
  const safeDay = Math.max(1, Math.trunc(day || 1));
  const rng = createPrng(hashCoords(hashSeed(seed), safeDay, 913));
  const indices: number[] = DAILY_POOL.map((_, idx) => idx);
  for (let i = indices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = indices[i]!;
    indices[i] = indices[j]!;
    indices[j] = tmp;
  }
  return indices.slice(0, 3).map((poolIdx, slot) => {
    const def = DAILY_POOL[poolIdx]!;
    return {
      id: `daily:${safeDay}:${slot}:${def.kind}`,
      kind: def.kind,
      title: def.title,
      icon: def.icon,
      target: def.target,
      progress: 0,
      completed: false,
      rewardMoney: def.rewardMoney,
      rewardSkill: def.rewardSkill,
      rewardXp: def.rewardXp,
    };
  });
}

export function sanitizeDailyObjectives(
  raw: unknown,
  seed: string,
  day: number,
): DailyObjective[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return generateDailyObjectives(seed, day);
  }
  const fallback = generateDailyObjectives(seed, day);
  const out: DailyObjective[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<DailyObjective>;
    if (typeof obj.id !== 'string' || typeof obj.kind !== 'string') continue;
    const def = DAILY_POOL.find((d) => d.kind === obj.kind);
    if (!def) continue;
    const target =
      typeof obj.target === 'number' && Number.isFinite(obj.target) && obj.target > 0
        ? Math.trunc(obj.target)
        : def.target;
    const progress =
      typeof obj.progress === 'number' && Number.isFinite(obj.progress)
        ? Math.max(0, Math.min(target, Math.round(obj.progress * 100) / 100))
        : 0;
    out.push({
      id: obj.id,
      kind: def.kind,
      title: def.title,
      icon: def.icon,
      target,
      progress,
      completed: Boolean(obj.completed) || progress >= target,
      rewardMoney: def.rewardMoney,
      rewardSkill: def.rewardSkill,
      rewardXp: def.rewardXp,
    });
  }
  return out.length > 0 ? out.slice(0, 3) : fallback;
}

function getCommercialBuildings(): BuildingFootprint[] {
  const fixed = getFixedWorld();
  return fixed.buildings.filter(
    (b) => b.kind !== 'player_home' && b.kind !== 'neighbor_house' && b.cityId !== undefined,
  );
}

export function generateDeliveryContracts(seed: string, day: number): DeliveryContract[] {
  const safeDay = Math.max(1, Math.trunc(day || 1));
  const commercials = getCommercialBuildings();
  if (commercials.length < 2) {
    return [];
  }

  const rng = createPrng(hashCoords(hashSeed(seed), safeDay, 1217));
  const contracts: DeliveryContract[] = [];
  const usedPairs = new Set<string>();
  const usedDestIds = new Set<string>();
  const usedPayouts = new Set<number>();

  // Shuffle cargo pool without replacement so the 3 daily contracts always carry distinct cargoes
  const shuffledCargos = [...CARGO_LABELS];
  for (let idx = shuffledCargos.length - 1; idx > 0; idx -= 1) {
    const j = Math.floor(rng() * (idx + 1));
    const tmp = shuffledCargos[idx]!;
    shuffledCargos[idx] = shuffledCargos[j]!;
    shuffledCargos[j] = tmp;
  }

  for (let i = 0; i < 3; i += 1) {
    let from = commercials[Math.floor(rng() * commercials.length)]!;
    let to = commercials[Math.floor(rng() * commercials.length)]!;

    // Prefer inter-city pairs with distinct destinations for variety across the 3 cities
    let found = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const a = commercials[Math.floor(rng() * commercials.length)]!;
      const b = commercials[Math.floor(rng() * commercials.length)]!;
      const key = `${a.id}->${b.id}`;
      if (a.id !== b.id && a.cityId !== b.cityId && !usedPairs.has(key) && !usedDestIds.has(b.id)) {
        from = a;
        to = b;
        usedPairs.add(key);
        usedDestIds.add(b.id);
        found = true;
        break;
      }
    }
    if (!found) {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const a = commercials[Math.floor(rng() * commercials.length)]!;
        const b = commercials[Math.floor(rng() * commercials.length)]!;
        const key = `${a.id}->${b.id}`;
        if (a.id !== b.id && a.cityId !== b.cityId && !usedPairs.has(key)) {
          from = a;
          to = b;
          usedPairs.add(key);
          usedDestIds.add(b.id);
          found = true;
          break;
        }
      }
    }
    if (from.id === to.id) {
      to = commercials[(commercials.indexOf(from) + 1 + i) % commercials.length]!;
    }

    const fromCityId: CityId = from.cityId ?? 'vila_aurora';
    const toCityId: CityId = to.cityId ?? 'porto_sol';
    const dist = Math.round(
      Math.hypot(to.doorTile.tx - from.doorTile.tx, to.doorTile.ty - from.doorTile.ty),
    );
    const fragile = i === 1 ? true : i === 2 ? false : rng() < 0.5;
    // Calibrated across the real 288x288 inter-city band (~140..280 tiles) inside [40, 90]
    let payout = Math.max(
      40,
      Math.min(90, Math.round(40 + Math.max(0, dist - 100) * 0.16 + i * 8 + (fragile ? 5 : 0))),
    );
    while (usedPayouts.has(payout) && payout > 40) {
      payout -= 2;
    }
    while (usedPayouts.has(payout) && payout < 90) {
      payout += 2;
    }
    usedPayouts.add(payout);
    const cargoLabel = shuffledCargos[i % shuffledCargos.length]!;

    contracts.push({
      id: `delivery:${safeDay}:${i}:${to.id}`,
      day: safeDay,
      title: `${CITY_LABELS[fromCityId]} → ${CITY_LABELS[toCityId]}`,
      cargoLabel,
      fromBuildingId: from.id,
      fromName: from.name,
      fromCityId,
      fromCityName: CITY_LABELS[fromCityId],
      fromDoorTx: from.doorTile.tx,
      fromDoorTy: from.doorTile.ty,
      toBuildingId: to.id,
      toName: to.name,
      toCityId,
      toCityName: CITY_LABELS[toCityId],
      toDoorTx: to.doorTile.tx,
      toDoorTy: to.doorTile.ty,
      distanceTiles: dist,
      payout,
      fragile,
      fragileBonus: fragile ? 15 : 0,
    });
  }

  return contracts;
}

export function sanitizeActiveDelivery(raw: unknown): ActiveDelivery | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const d = raw as Partial<ActiveDelivery>;
  if (
    typeof d.id !== 'string' ||
    typeof d.toBuildingId !== 'string' ||
    typeof d.toDoorTx !== 'number' ||
    !Number.isFinite(d.toDoorTx) ||
    typeof d.toDoorTy !== 'number' ||
    !Number.isFinite(d.toDoorTy) ||
    typeof d.payout !== 'number' ||
    !Number.isFinite(d.payout)
  ) {
    return null;
  }
  const fromCityId: CityId =
    d.fromCityId === 'porto_sol' || d.fromCityId === 'serra_verde' ? d.fromCityId : 'vila_aurora';
  const toCityId: CityId =
    d.toCityId === 'porto_sol' || d.toCityId === 'serra_verde' ? d.toCityId : 'vila_aurora';
  return {
    id: d.id,
    day: typeof d.day === 'number' && Number.isFinite(d.day) ? Math.max(1, Math.trunc(d.day)) : 1,
    title: typeof d.title === 'string' ? d.title : `${CITY_LABELS[fromCityId]} → ${CITY_LABELS[toCityId]}`,
    cargoLabel: typeof d.cargoLabel === 'string' ? d.cargoLabel : 'Encomenda local',
    fromBuildingId: typeof d.fromBuildingId === 'string' ? d.fromBuildingId : '',
    fromName: typeof d.fromName === 'string' ? d.fromName : CITY_LABELS[fromCityId],
    fromCityId,
    fromCityName: CITY_LABELS[fromCityId],
    fromDoorTx:
      typeof d.fromDoorTx === 'number' && Number.isFinite(d.fromDoorTx) ? d.fromDoorTx : undefined,
    fromDoorTy:
      typeof d.fromDoorTy === 'number' && Number.isFinite(d.fromDoorTy) ? d.fromDoorTy : undefined,
    toBuildingId: d.toBuildingId,
    toName: typeof d.toName === 'string' ? d.toName : CITY_LABELS[toCityId],
    toCityId,
    toCityName: CITY_LABELS[toCityId],
    toDoorTx: d.toDoorTx,
    toDoorTy: d.toDoorTy,
    distanceTiles:
      typeof d.distanceTiles === 'number' && Number.isFinite(d.distanceTiles)
        ? Math.max(0, Math.round(d.distanceTiles))
        : 0,
    payout: Math.max(20, Math.min(200, Math.round(d.payout))),
    fragile: Boolean(d.fragile),
    fragileBonus: d.fragile ? 15 : 0,
    acceptedAtCarHealth:
      typeof d.acceptedAtCarHealth === 'number' && Number.isFinite(d.acceptedAtCarHealth)
        ? Math.max(0, Math.min(100, d.acceptedAtCarHealth))
        : 100,
    damagedDuringTrip: Boolean(d.damagedDuringTrip),
    pickedUp: Boolean(d.pickedUp),
    deadlineMinute:
      typeof d.deadlineMinute === 'number' && Number.isFinite(d.deadlineMinute) && d.deadlineMinute >= 0
        ? Math.round(d.deadlineMinute)
        : undefined,
    cargoIntegrity:
      typeof d.cargoIntegrity === 'number' && Number.isFinite(d.cargoIntegrity)
        ? Math.max(0, Math.min(100, Math.round(d.cargoIntegrity * 10) / 10))
        : d.damagedDuringTrip
          ? 60
          : 100,
  };
}

/**
 * Formats a contract stop label without repeating the city name when it is already
 * embedded inside the building name (e.g. "Centro Comercial Porto Sol" + "Porto Sol").
 */
export function formatContractStop(
  name: string,
  cityName: string,
  sep: 'paren' | 'dot' = 'paren',
): string {
  const p = name.trim();
  const c = cityName.trim();
  if (!c) return p;
  if (!p) return c;
  if (p.toLowerCase().includes(c.toLowerCase())) return p;
  return sep === 'dot' ? `${p} · ${c}` : `${p} (${c})`;
}

