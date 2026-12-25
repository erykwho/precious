import type { CityPopulationSummary, GaitState, LocomotionState } from '../entities/types.js';
import type { InjuryKind } from '../health/injuries.js';
import { findPath, smoothPath } from '../pathfinding/astar.js';
import { numericCoordKey } from '../pathfinding/minHeap.js';
import {
  WORLD_PERSON_MAX_COORD,
  WORLD_PERSON_MIN_COORD,
  resolvePersonWorldCollision,
} from '../physics/collision.js';
import {
  NPC_ACCEL,
  NPC_DECEL,
  NPC_MAX_TURN_RATE,
  clampLookAngle,
  computeWaypointDesiredVelocity,
  createLocomotionState,
  facingDirectionToAngle,
  stepPersonLocomotion,
  wrapAngle,
} from '../physics/locomotion.js';
import { createPrng, hashCoords, hashSeed } from '../rng/prng.js';
import { FacingDirection, vectorToFacingDirection } from '../vision/visibility.js';
import { WeatherState } from '../weather/weatherSystem.js';
import { WorldMap } from '../world/chunkGenerator.js';
import { getCityAtTile } from '../world/fixedWorld.js';
import {
  BuildingFootprint,
  BuildingKind,
  CardinalFacing,
  CityId,
  StreetProp,
  StreetPropKind,
  TileCoord,
  isInteriorFloorTile,
} from '../world/types.js';
import { NpcAppearance, NpcPersona, NpcProfile } from './personas.js';
import type { RelationshipTier } from './relationships.js';
import {
  CityPopulationCensus,
  ResidentRecord,
  buildCityPopulationCensus,
} from './population.js';

/** Calm, realistic strolling speed (tiles per real second at 1x) */
export const NPC_WALK_TILES_PER_REAL_SECOND = 1.05;
export const NPC_RAIN_HURRY_MULTIPLIER = 1.25;
export const NPC_STORM_HURRY_MULTIPLIER = 1.45;

export const MAX_ACTIVE_NPCS = 22;
export const NPC_SPAWN_RADIUS_TILES = 28;
export const NPC_DESPAWN_RADIUS_TILES = 36;
export const MAX_PATHFINDS_PER_STEP = 2;
export const NPC_SEP_CELL_SIZE = 1.0;
export const NPC_SEP_RADIUS = 0.9;
export const NPC_HARD_SEP_MIN_DIST = 0.56;
export const NPC_HARD_SEP_MAX_PUSH = 0.35;

export const NPC_STEP_COST_PREFERRED = 1.0;
export const NPC_STEP_COST_GRASS = 1.35;
export const NPC_STEP_COST_ROAD = 6.5;

/**
 * Pure deterministic step cost favoring sidewalks, parks, interiors, and zebra crosswalks
 * while strongly penalizing non-crosswalk asphalt lanes (keeping A* heuristic admissible >= 1.0).
 */
export function getNpcStepCost(
  world: WorldMap,
  _fromTx: number,
  _fromTy: number,
  toTx: number,
  toTy: number,
  crosswalkKeys?: ReadonlySet<number>,
): number {
  const tile = world.getTile(toTx, toTy);
  if (
    tile === 'sidewalk' ||
    tile === 'park' ||
    isInteriorFloorTile(tile) ||
    world.isInteriorTile(toTx, toTy)
  ) {
    return NPC_STEP_COST_PREFERRED;
  }
  if (tile === 'road' || tile === 'bridge') {
    const isCrosswalk = crosswalkKeys
      ? crosswalkKeys.has(numericCoordKey(toTx, toTy))
      : world.getDecalsAt(toTx, toTy).some((d) => d.kind === 'zebra_crosswalk');
    return isCrosswalk ? NPC_STEP_COST_PREFERRED : NPC_STEP_COST_ROAD;
  }
  if (tile === 'grass' || tile === 'forest') {
    return NPC_STEP_COST_GRASS;
  }
  return NPC_STEP_COST_PREFERRED;
}

const NPC_SEP_GRID_BIAS = 512;

export function npcSepCellKey(cx: number, cy: number): number {
  const bx = Math.max(0, Math.min(4095, cx + NPC_SEP_GRID_BIAS));
  const by = Math.max(0, Math.min(4095, cy + NPC_SEP_GRID_BIAS));
  return (bx << 12) | by;
}

/**
 * Pure deterministic O(N) spatial cell hash builder for NPC separation queries.
 * Reuses pooled bucket arrays to avoid per-tick GC allocations.
 */
export function buildNpcSeparationGrid(
  positions: ReadonlyArray<{ id: string; x: number; y: number }>,
  grid: Map<number, number[]>,
  bucketPool: number[][],
): void {
  for (const bucket of grid.values()) {
    bucket.length = 0;
    bucketPool.push(bucket);
  }
  grid.clear();

  for (let i = 0; i < positions.length; i += 1) {
    const p = positions[i]!;
    const cx = Math.floor(p.x / NPC_SEP_CELL_SIZE);
    const cy = Math.floor(p.y / NPC_SEP_CELL_SIZE);
    const key = npcSepCellKey(cx, cy);
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = bucketPool.pop() ?? [];
      grid.set(key, bucket);
    }
    bucket.push(i);
  }
}

/**
 * Queries the 3x3 spatial cell neighborhood for deterministic NPC-NPC separation.
 * Sorts candidate indices ascending so floating-point summation matches full linear scan order exactly.
 */
export function queryNpcSeparation(
  npcId: string,
  npcX: number,
  npcY: number,
  sepScale: number,
  positions: ReadonlyArray<{ id: string; x: number; y: number }>,
  grid: ReadonlyMap<number, ReadonlyArray<number>>,
  candidateScratch: number[],
): { vx: number; vy: number; checks: number } {
  if (sepScale <= 0) {
    return { vx: 0, vy: 0, checks: 0 };
  }
  const cx = Math.floor(npcX / NPC_SEP_CELL_SIZE);
  const cy = Math.floor(npcY / NPC_SEP_CELL_SIZE);
  candidateScratch.length = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const bucket = grid.get(npcSepCellKey(cx + dx, cy + dy));
      if (!bucket) continue;
      for (let bi = 0; bi < bucket.length; bi += 1) {
        candidateScratch.push(bucket[bi]!);
      }
    }
  }
  if (candidateScratch.length > 1) {
    candidateScratch.sort((a, b) => a - b);
  }

  let vx = 0;
  let vy = 0;
  const sepRadius = NPC_SEP_RADIUS;
  const sepRadiusSq = sepRadius * sepRadius;
  for (let ci = 0; ci < candidateScratch.length; ci += 1) {
    const other = positions[candidateScratch[ci]!]!;
    if (other.id === npcId) {
      continue;
    }
    const dx = npcX - other.x;
    const dy = npcY - other.y;
    const distSq = dx * dx + dy * dy;
    if (distSq < sepRadiusSq) {
      const dist = Math.sqrt(distSq);
      if (dist > 1e-4) {
        const weight = ((sepRadius - dist) / sepRadius) * 1.4 * sepScale;
        vx += (dx / dist) * weight;
        vy += (dy / dist) * weight;
      } else {
        const sign = npcId < other.id ? 1 : -1;
        vx += sign * 0.9 * sepScale;
      }
    }
  }
  return { vx, vy, checks: candidateScratch.length };
}

const ROAM_RADIUS_TILES = 14;
const ACTIVITY_SEARCH_RADIUS_TILES = 32;
const ACTIVITY_PATH_MAX_EXPANDED = 800;
const HOME_PATH_MAX_EXPANDED = 3000;

const SHOP_BUILDING_KINDS = new Set<BuildingKind>([
  'market_building',
  'cafe',
  'bakery',
  'bookstore',
  'clinic',
  'civic_hall',
  'office_plaza',
]);

const MORNING_SHOP_KINDS = new Set<BuildingKind>(['cafe', 'bakery']);
const MIDDAY_SHOP_KINDS = new Set<BuildingKind>(['cafe', 'bakery', 'market_building']);

const PLAZA_LANDMARK_KINDS = new Set<StreetPropKind>(['fountain', 'gazebo', 'pond']);

export interface NpcRoutineWeights {
  bench: number;
  shop: number;
  plaza: number;
  stroll: number;
  preferredShopKinds?: ReadonlySet<BuildingKind>;
  eveningHomewardBias: boolean;
  workShift?: boolean;
  lunchWindow?: boolean;
}

const OCCUPATION_BUILDING_RULES: ReadonlyArray<{
  keywords: ReadonlyArray<string>;
  kinds: ReadonlyArray<BuildingKind>;
}> = [
  { keywords: ['médic', 'enferm', 'farmac', 'dentist', 'psicól', 'fisiot', 'saúde'], kinds: ['clinic'] },
  { keywords: ['padeir', 'confeit', 'pão', 'boleir'], kinds: ['bakery'] },
  { keywords: ['barist', 'garç', 'café', 'chef', 'cozinh', 'restaur'], kinds: ['cafe', 'bakery'] },
  { keywords: ['livrei', 'bibliot', 'editor', 'escritor', 'prof', 'histori'], kinds: ['bookstore'] },
  { keywords: ['comerc', 'vend', 'caix', 'estoq', 'mercad', 'atendent'], kinds: ['market_building'] },
  {
    keywords: ['advog', 'contab', 'analist', 'engen', 'gerent', 'dev', 'adm', 'arquit', 'financ', 'corre', 'design'],
    kinds: ['work_building', 'office_plaza', 'civic_hall'],
  },
];

/**
 * Deterministically assigns a resident's workplace building inside their home city
 * based on occupation keywords with seeded fallback to local commercial buildings.
 */
export function assignWorkplaceBuildingId(
  occupation: string,
  cityShops: ReadonlyArray<BuildingFootprint>,
  seedHash: number,
  residentId: string,
): string | undefined {
  if (cityShops.length === 0) {
    return undefined;
  }
  const occLower = occupation.toLowerCase();
  for (const rule of OCCUPATION_BUILDING_RULES) {
    if (rule.keywords.some((kw) => occLower.includes(kw))) {
      const matched = cityShops.filter((b) => rule.kinds.includes(b.kind));
      if (matched.length > 0) {
        const pickIdx = hashSeed(`${seedHash}:work:${residentId}`) % matched.length;
        return matched[pickIdx]!.id;
      }
    }
  }
  const fallbackIdx = hashSeed(`${seedHash}:work:${residentId}`) % cityShops.length;
  return cityShops[fallbackIdx]!.id;
}

/**
 * Deterministic time-of-day routine weights (M5 + Epoch 8 workplace schedules):
 * - Morning (07:00–10:00): café & bakery rush (workShift from 08:00)
 * - Lunch / Midday (11:30–14:30): lunch, parks & shops (lunchWindow 12:00–13:30)
 * - Afternoon (13:30–17:00): balanced daytime weights with workShift commute bias
 * - Evening (18:00–21:30): calm benches, park strolls & drifting homeward
 * - Night (21:30–06:30): sheltered at_home
 */
export function getRoutineWeights(hour: number): NpcRoutineWeights {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 10;
  const lunchWindow = h >= 12 && h < 13.5;
  const workShift = h >= 8 && h < 17 && !lunchWindow;
  if (h >= 7 && h < 10) {
    return {
      bench: 0.14,
      shop: 0.5,
      plaza: 0.14,
      stroll: 0.22,
      preferredShopKinds: MORNING_SHOP_KINDS,
      eveningHomewardBias: false,
      workShift,
      lunchWindow: false,
    };
  }
  if (h >= 11.5 && h < 14.5) {
    return {
      bench: 0.28,
      shop: 0.3,
      plaza: 0.26,
      stroll: 0.16,
      preferredShopKinds: MIDDAY_SHOP_KINDS,
      eveningHomewardBias: false,
      workShift,
      lunchWindow,
    };
  }
  if (h >= 18 && h < 21.5) {
    return {
      bench: 0.24,
      shop: 0.12,
      plaza: 0.18,
      stroll: 0.46,
      eveningHomewardBias: true,
      workShift: false,
      lunchWindow: false,
    };
  }
  return {
    bench: 0.22,
    shop: 0.26,
    plaza: 0.2,
    stroll: 0.32,
    eveningHomewardBias: false,
    workShift,
    lunchWindow: false,
  };
}

export type NpcActivity =
  | 'walking'
  | 'idle'
  | 'at_home'
  | 'talking'
  | 'sitting'
  | 'visiting_shop'
  | 'plaza_social';

export interface TrafficCarAvoidanceItem {
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
}

export type NpcSocialCue = 'none' | 'wave' | 'nod' | 'avoid' | 'flinch' | 'shiver';

export interface NpcAvoidanceContext {
  playerX: number;
  playerY: number;
  playerInCar: boolean;
  carX: number;
  carY: number;
  carVx: number;
  carVy: number;
  carSpeed: number;
  carHeading?: number;
  trafficCars?: ReadonlyArray<TrafficCarAvoidanceItem>;
  playerArmed?: boolean;
  getRelationshipTier?: (personaId: string) => RelationshipTier | null;
}

export type NpcCombatState = 'calm' | 'fleeing' | 'fighting' | 'incapacitated';

export interface NpcCombatHitEvent {
  npcId: string;
  personaId: string;
  npcName: string;
  damage: number;
  injuryKind: InjuryKind;
  x: number;
  y: number;
}

export interface WitnessNpcInfo {
  id: string;
  personaId: string;
  name: string;
  occupation: string;
  profile: NpcProfile;
}

export interface PlayerMeleeAttackOutcome {
  target: WitnessNpcInfo;
  remainingHealth: number;
  incapacitated: boolean;
  reaction: NpcCombatState;
  x: number;
  y: number;
  witnesses: WitnessNpcInfo[];
}

export interface NpcSnapshot {
  id: string;
  personaId: string;
  name: string;
  age: number;
  occupation: string;
  profile: NpcProfile;
  profileLabel: string;
  appearance: NpcAppearance;
  homeBuildingId: string;
  homeDoorTile: TileCoord;
  workplaceBuildingId?: string;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  facingX: number;
  facingY: number;
  facingDir: FacingDirection;
  // M1 Multi-DOF locomotion fields
  vx: number;
  vy: number;
  speed: number;
  facingAngle: number;
  angularVelocity: number;
  lookAngle: number;
  gait: GaitState;
  stridePhase: number;
  strideAmplitude: number;
  bodyLean: number;
  lateralLean: number;
  activity: NpcActivity;
  isMoving: boolean;
  /** Bench facing when activity === 'sitting' (for seated pose rendering in apps/web) */
  seatFacing?: CardinalFacing;
  /** Optional target label (bench/shop/plaza name) */
  activityTarget?: string;
  /** Seconds remaining on active car-horn / startled alert reaction (> 0 when alerted) */
  alertTimer?: number;
  /** NPC health in [0, 100] (INV-BIZ-17) */
  health: number;
  /** Current combat/reaction state (INV-BIZ-17) */
  combatState: NpcCombatState;
  /** Subtle live body-language cue on the map (INV-BIZ-08 / INV-BIZ-13) */
  socialCue?: NpcSocialCue;
}

interface PendingNpcDestination {
  arrivalActivity: 'idle' | 'sitting' | 'visiting_shop' | 'plaza_social';
  facingDir?: FacingDirection;
  seatFacing?: CardinalFacing;
  targetLabel?: string;
  durationSec: number;
  goingHome?: boolean;
}

interface InternalNpc {
  id: string;
  censusIndex: number;
  householdSlot: number;
  persona: NpcPersona;
  homeBuildingId: string;
  homeDoorTile: TileCoord;
  homeCityId: CityId;
  workplaceBuildingId?: string;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  facingDir: FacingDirection;
  locomotion: LocomotionState;
  activity: NpcActivity;
  path: TileCoord[];
  idleRemainingSec: number;
  stuckTimerSec: number;
  decisionCounter: number;
  pendingDest: PendingNpcDestination | null;
  seatFacing?: CardinalFacing;
  targetFacingAngle?: number;
  activityTarget?: string;
  alertTimer: number;
  alertSourceX: number;
  alertSourceY: number;
  nodTimer: number;
  nodCooldown: number;
  health: number;
  combatState: NpcCombatState;
  combatTimer: number;
  attackCooldown: number;
  socialCue: NpcSocialCue;
}

interface DestinationPick {
  dest: TileCoord;
  pending: PendingNpcDestination;
}

function cardinalToFacingDirection(facing: CardinalFacing): FacingDirection {
  switch (facing) {
    case 'N':
      return 'NE';
    case 'S':
      return 'SW';
    case 'E':
      return 'SE';
    case 'W':
      return 'NW';
  }
}

function cardinalOffset(facing: CardinalFacing): readonly [number, number] {
  switch (facing) {
    case 'N':
      return [0, -1];
    case 'S':
      return [0, 1];
    case 'E':
      return [1, 0];
    case 'W':
      return [-1, 0];
  }
}

interface CityPoiIndex {
  benchesByCity: Record<CityId, StreetProp[]>;
  shopsByCity: Record<CityId, BuildingFootprint[]>;
  plazaLandmarksByCity: Record<CityId, StreetProp[]>;
  crosswalkKeys: Set<number>;
}

interface PathfindBudget {
  used: number;
  limit: number;
}

export class NpcManager {
  private readonly seedHash: number;
  private readonly npcs = new Map<string, InternalNpc>();
  private readonly outdoorPositionsScratch: Array<{ x: number; y: number }> = [];
  private readonly stepOutdoorPositionsScratch: Array<{ id: string; x: number; y: number }> = [];
  private readonly sepOutdoorNpcsScratch: InternalNpc[] = [];
  private readonly sepGrid = new Map<number, number[]>();
  private readonly sepBucketPool: number[][] = [];
  private readonly sepCandidateIndicesScratch: number[] = [];
  private census: CityPopulationCensus | null = null;
  private poiIndex: CityPoiIndex | null = null;
  private lastStepPathfinds = 0;
  private pendingCombatHits: NpcCombatHitEvent[] = [];

  constructor(seed: string) {
    this.seedHash = hashSeed(seed);
  }

  private ensureWorldIndex(world: WorldMap): { census: CityPopulationCensus; poiIndex: CityPoiIndex } {
    if (this.census && this.poiIndex) {
      return { census: this.census, poiIndex: this.poiIndex };
    }
    const fixed = world.getFixedWorldData();
    this.census = buildCityPopulationCensus(this.seedHash, fixed.buildings);

    const benchesByCity: Record<CityId, StreetProp[]> = {
      vila_aurora: [],
      porto_sol: [],
      serra_verde: [],
    };
    const shopsByCity: Record<CityId, BuildingFootprint[]> = {
      vila_aurora: [],
      porto_sol: [],
      serra_verde: [],
    };
    const plazaLandmarksByCity: Record<CityId, StreetProp[]> = {
      vila_aurora: [],
      porto_sol: [],
      serra_verde: [],
    };

    for (const prop of fixed.streetProps) {
      if (prop.kind === 'bench') {
        benchesByCity[prop.cityId].push(prop);
      } else if (PLAZA_LANDMARK_KINDS.has(prop.kind)) {
        plazaLandmarksByCity[prop.cityId].push(prop);
      }
    }

    for (const b of fixed.buildings) {
      if (SHOP_BUILDING_KINDS.has(b.kind)) {
        const cityId: CityId = b.cityId ?? getCityAtTile(b.doorTile.tx, b.doorTile.ty).id;
        shopsByCity[cityId].push(b);
      }
    }

    const crosswalkKeys = new Set<number>();
    for (const decal of fixed.decals) {
      if (decal.kind === 'zebra_crosswalk') {
        crosswalkKeys.add(numericCoordKey(decal.tx, decal.ty));
      }
    }

    this.poiIndex = { benchesByCity, shopsByCity, plazaLandmarksByCity, crosswalkKeys };
    return { census: this.census, poiIndex: this.poiIndex };
  }

  public getPopulationCensus(world: WorldMap): CityPopulationCensus {
    return this.ensureWorldIndex(world).census;
  }

  public getLastStepPathfindCount(): number {
    return this.lastStepPathfinds;
  }

  public getActiveNpcCount(): number {
    return this.npcs.size;
  }

  public getCityPopulations(
    world: WorldMap,
    activeDriversByCity?: Readonly<Record<CityId, number>>,
  ): CityPopulationSummary[] {
    const { census } = this.ensureWorldIndex(world);
    const activePedByCity: Record<CityId, number> = {
      vila_aurora: 0,
      porto_sol: 0,
      serra_verde: 0,
    };
    for (const npc of this.npcs.values()) {
      if (npc.activity !== 'at_home') {
        activePedByCity[npc.homeCityId] += 1;
      }
    }
    const cityOrder: ReadonlyArray<CityId> = ['vila_aurora', 'porto_sol', 'serra_verde'];
    return cityOrder.map((cityId) => ({
      cityId,
      totalResidents: census.totalByCity[cityId],
      activePedestrians: activePedByCity[cityId],
      activeDrivers: activeDriversByCity ? activeDriversByCity[cityId] : 0,
    }));
  }

  /**
   * Deterministic daytime wake scattering: spreads waking household members across
   * nearby walkable outdoor `sidewalk` / `park` tiles within 7 tiles of home and
   * safely inside `(NPC_DESPAWN_RADIUS_TILES - 2)` of the player so waking never
   * exceeds LOD hysteresis.
   */
  private pickWakeTile(
    world: WorldMap,
    record: ResidentRecord,
    hour: number,
    playerTx: number,
    playerTy: number,
    occupiedTiles: Set<string>,
  ): TileCoord {
    const door = record.homeDoorTile;
    const doorKey = `${door.tx},${door.ty}`;
    if (record.householdSlot === 0 && !occupiedTiles.has(doorKey)) {
      occupiedTiles.add(doorKey);
      return { tx: door.tx, ty: door.ty };
    }

    const hourBucket = Math.floor((Number.isFinite(hour) ? hour : 8) * 4);
    const rng = createPrng(
      hashCoords(this.seedHash ^ 0x51a3, record.censusIndex * 17 + hourBucket, door.tx * 31 + door.ty),
    );
    const scatterRadius = record.householdSlot === 0 ? 4 : 10;
    const maxPlayerDistSq = (NPC_DESPAWN_RADIUS_TILES - 2) * (NPC_DESPAWN_RADIUS_TILES - 2);

    for (let attempt = 0; attempt < 18; attempt += 1) {
      const ox = Math.floor((rng() * 2 - 1) * scatterRadius);
      const oy = Math.floor((rng() * 2 - 1) * scatterRadius);
      const tx = door.tx + ox;
      const ty = door.ty + oy;
      const pdx = tx - playerTx;
      const pdy = ty - playerTy;
      const pDistSq = pdx * pdx + pdy * pdy;
      if (pDistSq > maxPlayerDistSq || pDistSq < 16) {
        continue;
      }
      const key = `${tx},${ty}`;
      if (occupiedTiles.has(key)) {
        continue;
      }
      const tileKind = world.getTile(tx, ty);
      if (
        (tileKind === 'sidewalk' || tileKind === 'park') &&
        world.isWalkable(tx, ty) &&
        !world.isInteriorTile(tx, ty)
      ) {
        occupiedTiles.add(key);
        return { tx, ty };
      }
    }

    // Fallback before stacking on an occupied door: check immediate walkable outdoor neighbors (radius 1..2)
    for (let radius = 1; radius <= 2; radius += 1) {
      for (let oy = -radius; oy <= radius; oy += 1) {
        for (let ox = -radius; ox <= radius; ox += 1) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== radius) {
            continue;
          }
          const tx = door.tx + ox;
          const ty = door.ty + oy;
          const key = `${tx},${ty}`;
          if (occupiedTiles.has(key)) {
            continue;
          }
          const tileKind = world.getTile(tx, ty);
          if (
            tileKind !== 'road' &&
            tileKind !== 'bridge' &&
            world.isWalkable(tx, ty) &&
            !world.isInteriorTile(tx, ty)
          ) {
            occupiedTiles.add(key);
            return { tx, ty };
          }
        }
      }
    }

    occupiedTiles.add(doorKey);
    return { tx: door.tx, ty: door.ty };
  }

  /**
   * 2-tier proximity LOD with hysteresis:
   * - Tier 0 (Dormant): all 980 residents stored as compact metadata, zero per-frame CPU.
   * - Tier 1 (Active): capped at MAX_ACTIVE_NPCS (22), spawn radius 28 tiles, despawn radius 36 tiles.
   *   Never despawns an NPC currently in dialogue (`activity === 'talking'`).
   */
  public syncNearbyResidents(world: WorldMap, playerTx: number, playerTy: number, hour: number): void {
    const { census, poiIndex } = this.ensureWorldIndex(world);

    // 1. Hysteresis despawn: only drop active NPCs beyond DESPAWN_RADIUS_TILES (unless talking)
    const despawnSq = NPC_DESPAWN_RADIUS_TILES * NPC_DESPAWN_RADIUS_TILES;
    for (const [id, npc] of this.npcs.entries()) {
      if (npc.activity === 'talking') {
        continue;
      }
      const dx = npc.x - playerTx;
      const dy = npc.y - playerTy;
      if (dx * dx + dy * dy > despawnSq) {
        this.npcs.delete(id);
      }
    }

    if (this.npcs.size >= MAX_ACTIVE_NPCS) {
      return;
    }

    // 2. Gather dormant candidates whose homeDoorTile is within SPAWN_RADIUS_TILES
    const spawnSq = NPC_SPAWN_RADIUS_TILES * NPC_SPAWN_RADIUS_TILES;
    const candidates: Array<{ record: ResidentRecord; distSq: number }> = [];
    for (const record of census.residents) {
      if (this.npcs.has(record.residentId)) {
        continue;
      }
      const dx = record.homeDoorTile.tx - playerTx;
      const dy = record.homeDoorTile.ty - playerTy;
      const dSq = dx * dx + dy * dy;
      if (dSq <= spawnSq) {
        candidates.push({ record, distSq: dSq });
      }
    }

    if (candidates.length === 0) {
      return;
    }

    // Prioritize closer homes and lower household slots (so curated slot-0 neighbors appear first)
    candidates.sort((a, b) => {
      if (a.record.householdSlot !== b.record.householdSlot) {
        // Interleave slot 0 first, then closer distance
        const aSlotTier = a.record.householdSlot === 0 ? 0 : 1;
        const bSlotTier = b.record.householdSlot === 0 ? 0 : 1;
        if (aSlotTier !== bSlotTier) {
          return aSlotTier - bSlotTier;
        }
      }
      if (a.distSq !== b.distSq) {
        return a.distSq - b.distSq;
      }
      if (a.record.householdSlot !== b.record.householdSlot) {
        return a.record.householdSlot - b.record.householdSlot;
      }
      return a.record.censusIndex - b.record.censusIndex;
    });

    const occupiedTiles = new Set<string>();
    for (const npc of this.npcs.values()) {
      occupiedTiles.add(`${npc.tileX},${npc.tileY}`);
    }

    const isNight = hour >= 21.5 || hour < 6.5;
    const slotsToFill = MAX_ACTIVE_NPCS - this.npcs.size;

    for (let i = 0; i < candidates.length && i < slotsToFill; i += 1) {
      const record = candidates[i]!.record;
      const rng = createPrng(
        hashCoords(this.seedHash ^ 0x51a3, record.homeDoorTile.tx, record.homeDoorTile.ty + record.householdSlot * 13),
      );
      const wakeTile = isNight
        ? { tx: record.homeDoorTile.tx, ty: record.homeDoorTile.ty }
        : this.pickWakeTile(world, record, hour, playerTx, playerTy, occupiedTiles);
      const workplaceBuildingId = assignWorkplaceBuildingId(
        record.persona.occupation,
        poiIndex.shopsByCity[record.cityId],
        this.seedHash,
        record.residentId,
      );

      this.npcs.set(record.residentId, {
        id: record.residentId,
        censusIndex: record.censusIndex,
        householdSlot: record.householdSlot,
        persona: record.persona,
        homeBuildingId: record.homeBuildingId,
        homeDoorTile: { ...record.homeDoorTile },
        homeCityId: record.cityId,
        workplaceBuildingId,
        x: wakeTile.tx,
        y: wakeTile.ty,
        tileX: wakeTile.tx,
        tileY: wakeTile.ty,
        facingDir: 'SE',
        locomotion: createLocomotionState(facingDirectionToAngle('SE')),
        activity: isNight ? 'at_home' : 'idle',
        path: [],
        idleRemainingSec: 1.5 + rng() * 5,
        stuckTimerSec: 0,
        decisionCounter: 1,
        pendingDest: null,
        alertTimer: 0,
        alertSourceX: wakeTile.tx,
        alertSourceY: wakeTile.ty,
        nodTimer: 0,
        nodCooldown: 0,
        health: 100,
        combatState: 'calm',
        combatTimer: 0,
        attackCooldown: 0,
        socialCue: 'none',
      });
    }
  }

  public consumeCombatHits(): NpcCombatHitEvent[] {
    if (this.pendingCombatHits.length === 0) {
      return [];
    }
    const hits = this.pendingCombatHits;
    this.pendingCombatHits = [];
    return hits;
  }

  public findNearestConsciousNpc(x: number, y: number, maxRange: number): NpcSnapshot | null {
    let best: InternalNpc | null = null;
    let bestDistSq = maxRange * maxRange;
    for (const npc of this.npcs.values()) {
      if (npc.activity === 'at_home' || npc.combatState === 'incapacitated') {
        continue;
      }
      const dx = npc.x - x;
      const dy = npc.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = npc;
      }
    }
    return best ? this.toSnapshot(best) : null;
  }

  public hasNearbyConsciousNpc(
    x: number,
    y: number,
    maxRange: number,
    excludeHostile = true,
  ): boolean {
    const maxSq = maxRange * maxRange;
    for (const npc of this.npcs.values()) {
      if (npc.activity === 'at_home' || npc.combatState === 'incapacitated') {
        continue;
      }
      if (excludeHostile && npc.combatState === 'fighting') {
        continue;
      }
      const dx = npc.x - x;
      const dy = npc.y - y;
      if (dx * dx + dy * dy <= maxSq) {
        return true;
      }
    }
    return false;
  }

  public applyPlayerMeleeAttack(
    npcId: string,
    damage: number,
    playerX: number,
    playerY: number,
  ): PlayerMeleeAttackOutcome | null {
    const npc = this.npcs.get(npcId);
    if (!npc || npc.activity === 'at_home' || npc.combatState === 'incapacitated') {
      return null;
    }

    npc.health = Math.max(0, Math.round(npc.health - Math.max(1, damage)));
    npc.path = [];
    npc.pendingDest = null;
    npc.seatFacing = undefined;
    npc.activity = 'walking';

    if (npc.health <= 0) {
      npc.combatState = 'incapacitated';
      npc.combatTimer = 0;
      npc.locomotion.vx = 0;
      npc.locomotion.vy = 0;
      npc.locomotion.speed = 0;
      npc.locomotion.gait = 'idle';
      npc.locomotion.strideAmplitude = 0;
    } else {
      const profile = npc.persona.profile;
      let fightsBack = false;
      if (profile === 'pragmatico' || profile === 'estressado' || profile === 'desconfiado') {
        fightsBack = true;
      } else if (
        profile === 'extrovertido' ||
        profile === 'curioso' ||
        profile === 'bem_humorado'
      ) {
        fightsBack = (hashSeed(`${npc.id}:${this.seedHash}`) % 10) < 5;
      }
      npc.combatState = fightsBack ? 'fighting' : 'fleeing';
      npc.combatTimer = 18;
      npc.alertTimer = 4;
      npc.alertSourceX = playerX;
      npc.alertSourceY = playerY;
    }

    // Nearby conscious NPCs witness the assault and flee in panic
    const witnesses: WitnessNpcInfo[] = [];
    for (const other of this.npcs.values()) {
      if (
        other.id === npc.id ||
        other.activity === 'at_home' ||
        other.combatState === 'incapacitated'
      ) {
        continue;
      }
      const dist = Math.hypot(other.x - npc.x, other.y - npc.y);
      if (dist <= 10) {
        if (other.combatState === 'calm') {
          other.combatState = 'fleeing';
          other.combatTimer = 14;
          other.path = [];
          other.pendingDest = null;
          other.seatFacing = undefined;
          other.activity = 'walking';
        }
        other.alertTimer = 4;
        other.alertSourceX = playerX;
        other.alertSourceY = playerY;
        witnesses.push({
          id: other.id,
          personaId: other.persona.id,
          name: other.persona.name,
          occupation: other.persona.occupation,
          profile: other.persona.profile,
        });
      }
    }

    return {
      target: {
        id: npc.id,
        personaId: npc.persona.id,
        name: npc.persona.name,
        occupation: npc.persona.occupation,
        profile: npc.persona.profile,
      },
      remainingHealth: npc.health,
      incapacitated: npc.combatState === 'incapacitated',
      reaction: npc.combatState,
      x: npc.x,
      y: npc.y,
      witnesses,
    };
  }

  /**
   * Resolves a moving vehicle striking an active outdoor NPC pedestrian.
   * Knocks NPC back, reduces health / incapacitates on heavy hit, and panics witnesses within 10 tiles.
   */
  public applyVehiclePedestrianHit(
    carX: number,
    carY: number,
    carVx: number,
    carVy: number,
    carSpeed: number,
    world?: WorldMap,
  ): PlayerMeleeAttackOutcome | null {
    const absSpeed = Math.abs(carSpeed);
    if (absSpeed < 1.6) {
      return null;
    }

    let hitNpc: InternalNpc | null = null;
    let bestDistSq = 0.95 * 0.95;
    for (const npc of this.npcs.values()) {
      if (npc.activity === 'at_home' || npc.combatState === 'incapacitated') {
        continue;
      }
      if (npc.alertTimer > 1.2) {
        // Brief per-NPC hit cooldown so a single bump does not trigger every substep
        continue;
      }
      const dx = npc.x - carX;
      const dy = npc.y - carY;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        hitNpc = npc;
      }
    }

    if (!hitNpc) {
      return null;
    }

    const damage = Math.min(100, Math.round(absSpeed * 14));
    hitNpc.health = Math.max(0, hitNpc.health - damage);
    const vLen = Math.hypot(carVx, carVy) || 1;
    const targetX = hitNpc.x + (carVx / vLen) * 0.65;
    const targetY = hitNpc.y + (carVy / vLen) * 0.65;
    if (world) {
      const col = resolvePersonWorldCollision(world, targetX, targetY, carVx, carVy);
      hitNpc.x = col.x;
      hitNpc.y = col.y;
    } else {
      hitNpc.x = targetX;
      hitNpc.y = targetY;
    }
    hitNpc.tileX = Math.floor(hitNpc.x);
    hitNpc.tileY = Math.floor(hitNpc.y);
    hitNpc.path = [];
    hitNpc.pendingDest = null;
    hitNpc.seatFacing = undefined;
    hitNpc.alertTimer = 4.0;
    hitNpc.alertSourceX = carX;
    hitNpc.alertSourceY = carY;

    if (hitNpc.health <= 0 || damage >= 45) {
      hitNpc.health = 0;
      hitNpc.combatState = 'incapacitated';
      hitNpc.combatTimer = 0;
      hitNpc.activity = 'idle';
      hitNpc.locomotion.vx = 0;
      hitNpc.locomotion.vy = 0;
      hitNpc.locomotion.speed = 0;
    } else {
      hitNpc.combatState = 'fleeing';
      hitNpc.combatTimer = 16;
      hitNpc.activity = 'walking';
    }

    const witnesses: WitnessNpcInfo[] = [];
    for (const other of this.npcs.values()) {
      if (other.id === hitNpc.id || other.activity === 'at_home' || other.combatState === 'incapacitated') {
        continue;
      }
      const dist = Math.hypot(other.x - hitNpc.x, other.y - hitNpc.y);
      if (dist <= 10) {
        if (other.combatState === 'calm') {
          other.combatState = 'fleeing';
          other.combatTimer = 14;
          other.path = [];
          other.pendingDest = null;
          other.seatFacing = undefined;
          other.activity = 'walking';
        }
        other.alertTimer = 4;
        other.alertSourceX = carX;
        other.alertSourceY = carY;
        witnesses.push({
          id: other.id,
          personaId: other.persona.id,
          name: other.persona.name,
          occupation: other.persona.occupation,
          profile: other.persona.profile,
        });
      }
    }

    return {
      target: {
        id: hitNpc.id,
        personaId: hitNpc.persona.id,
        name: hitNpc.persona.name,
        occupation: hitNpc.persona.occupation,
        profile: hitNpc.persona.profile,
      },
      remainingHealth: hitNpc.health,
      incapacitated: hitNpc.combatState === 'incapacitated',
      reaction: hitNpc.combatState,
      x: hitNpc.x,
      y: hitNpc.y,
      witnesses,
    };
  }

  public step(
    world: WorldMap,
    effectiveDt: number,
    hour: number,
    weather?: WeatherState,
    avoidance?: NpcAvoidanceContext,
  ): void {
    this.ensureWorldIndex(world);
    this.pendingCombatHits = [];

    const isNight = hour >= 21.5 || hour < 6.5;
    const weatherKind = weather?.kind ?? 'clear';
    const isRain = weatherKind === 'rain';
    const isStorm = weatherKind === 'storm';
    const shouldShelter = isNight || isRain || isStorm;
    const pathBudget: PathfindBudget = { used: 0, limit: MAX_PATHFINDS_PER_STEP };

    // Pre-snapshot outdoor NPC positions into reusable scratch buffer for deterministic separation
    let outdoorCount = 0;
    for (const n of this.npcs.values()) {
      if (n.activity !== 'at_home') {
        const slot = this.stepOutdoorPositionsScratch[outdoorCount];
        if (slot) {
          slot.id = n.id;
          slot.x = n.x;
          slot.y = n.y;
        } else {
          this.stepOutdoorPositionsScratch.push({ id: n.id, x: n.x, y: n.y });
        }
        outdoorCount += 1;
      }
    }
    this.stepOutdoorPositionsScratch.length = outdoorCount;
    const outdoorPositions = this.stepOutdoorPositionsScratch;
    buildNpcSeparationGrid(outdoorPositions, this.sepGrid, this.sepBucketPool);

    for (const npc of this.npcs.values()) {
      if (npc.activity === 'talking') {
        continue;
      }

      if (npc.combatState === 'incapacitated') {
        npc.locomotion.vx = 0;
        npc.locomotion.vy = 0;
        npc.locomotion.speed = 0;
        npc.locomotion.gait = 'idle';
        npc.locomotion.strideAmplitude = 0;
        continue;
      }

      if (npc.combatState === 'fighting' || npc.combatState === 'fleeing') {
        npc.combatTimer = Math.max(0, npc.combatTimer - effectiveDt);
        npc.attackCooldown = Math.max(0, npc.attackCooldown - effectiveDt);
        const px = avoidance?.playerX ?? npc.alertSourceX;
        const py = avoidance?.playerY ?? npc.alertSourceY;
        const dx = px - npc.x;
        const dy = py - npc.y;
        const dist = Math.hypot(dx, dy);

        if (npc.combatTimer <= 0 || dist > 18 || avoidance?.playerInCar) {
          npc.combatState = 'calm';
          npc.activity = 'idle';
          npc.idleRemainingSec = 1.5;
          continue;
        }

        const dirX = dist > 1e-4 ? dx / dist : 1;
        const dirY = dist > 1e-4 ? dy / dist : 0;
        const isFighting = npc.combatState === 'fighting';
        const targetSpeed = isFighting ? 2.15 : 2.65;
        const desiredVx = isFighting
          ? dist > 0.95
            ? dirX * targetSpeed
            : 0
          : -dirX * targetSpeed;
        const desiredVy = isFighting
          ? dist > 0.95
            ? dirY * targetSpeed
            : 0
          : -dirY * targetSpeed;

        const combatLoc = stepPersonLocomotion(
          {
            x: npc.x,
            y: npc.y,
            state: npc.locomotion,
            desiredVx,
            desiredVy,
            accel: NPC_ACCEL * 1.4,
            decel: NPC_DECEL * 1.4,
            maxTurnRate: NPC_MAX_TURN_RATE * 1.4,
            isSprinting: !isFighting,
            desiredFacingAngle: isFighting ? Math.atan2(dy, dx) : Math.atan2(-dy, -dx),
            resolveCollision: (nx, ny, vx, vy) => resolvePersonWorldCollision(world, nx, ny, vx, vy),
          },
          Math.min(effectiveDt, 0.1),
        );

        npc.x = combatLoc.x;
        npc.y = combatLoc.y;
        npc.tileX = Math.round(npc.x);
        npc.tileY = Math.round(npc.y);
        npc.locomotion = combatLoc.state;
        npc.facingDir = vectorToFacingDirection(
          Math.cos(npc.locomotion.facingAngle),
          Math.sin(npc.locomotion.facingAngle),
        );

        if (isFighting && dist <= 1.38 && npc.attackCooldown <= 0 && !avoidance?.playerInCar) {
          npc.attackCooldown = 1.25;
          const dmgRoll = hashSeed(`${npc.id}:${Math.round(npc.combatTimer * 10)}:${this.seedHash}`);
          const damage = 11 + (dmgRoll % 7);
          const injuryKind: InjuryKind = dmgRoll % 3 === 0 ? 'cut' : 'bruise';
          this.pendingCombatHits.push({
            npcId: npc.id,
            personaId: npc.persona.id,
            npcName: npc.persona.name,
            damage,
            injuryKind,
            x: npc.x,
            y: npc.y,
          });
        }
        continue;
      }

      // Compute subtle live body-language cue for calm outdoor NPCs
      if (npc.activity !== 'at_home') {
        let nextCue: NpcSocialCue = isRain || isStorm ? 'shiver' : 'none';
        if (avoidance && !avoidance.playerInCar) {
          const distToPlayer = Math.hypot(avoidance.playerX - npc.x, avoidance.playerY - npc.y);
          if (distToPlayer <= 7.5) {
            const tier = avoidance.getRelationshipTier?.(npc.persona.id) ?? null;
            if (avoidance.playerArmed || tier === 'hostil') {
              nextCue = 'flinch';
            } else if (tier === 'desconfiado') {
              nextCue = 'avoid';
            } else if (tier === 'amigo' || tier === 'melhor_amigo') {
              nextCue = 'wave';
              npc.locomotion.lookAngle = clampLookAngle(
                npc.locomotion.facingAngle,
                Math.atan2(avoidance.playerY - npc.y, avoidance.playerX - npc.x),
              );
            } else if (tier === 'conhecido' && distToPlayer <= 5.0) {
              nextCue = 'nod';
            }
          }
        }
        npc.socialCue = nextCue;
      }

      if (npc.activity === 'at_home') {
        npc.socialCue = 'none';
        if (!shouldShelter) {
          // Morning or dry weather: step out of home and resume daytime activities
          npc.x = npc.homeDoorTile.tx;
          npc.y = npc.homeDoorTile.ty;
          npc.tileX = npc.homeDoorTile.tx;
          npc.tileY = npc.homeDoorTile.ty;
          npc.locomotion = createLocomotionState(facingDirectionToAngle('SE'));
          npc.facingDir = 'SE';
          npc.activity = 'idle';
          npc.idleRemainingSec = 2;
          npc.stuckTimerSec = 0;
          npc.pendingDest = null;
          npc.seatFacing = undefined;
          npc.activityTarget = undefined;
          npc.alertTimer = 0;
          npc.nodTimer = 0;
          npc.nodCooldown = 0;
        }
        continue;
      }

      // Decay M5 alert & proximity nod timers (frozen automatically when speed === 0)
      if (npc.alertTimer > 0) {
        npc.alertTimer = Math.max(0, npc.alertTimer - effectiveDt);
      }
      if (npc.nodTimer > 0) {
        npc.nodTimer = Math.max(0, npc.nodTimer - effectiveDt);
      }
      if (npc.nodCooldown > 0) {
        npc.nodCooldown = Math.max(0, npc.nodCooldown - effectiveDt);
      }
      if (avoidance && !avoidance.playerInCar && npc.alertTimer <= 0) {
        const pDist = Math.hypot(npc.x - avoidance.playerX, npc.y - avoidance.playerY);
        if (pDist < 2.6 && npc.nodCooldown <= 0) {
          npc.nodTimer = 0.65;
          npc.nodCooldown = 8.0;
        }
      }

      // Weather reaction: outdoor NPCs hurry home when rain or storm hits (budgeted)
      if (isRain || isStorm) {
        if (npc.path.length > 0 && !npc.pendingDest?.goingHome) {
          npc.seatFacing = undefined;
          npc.activityTarget = undefined;
          if (npc.tileX === npc.homeDoorTile.tx && npc.tileY === npc.homeDoorTile.ty) {
            npc.path = [];
            npc.pendingDest = null;
            npc.locomotion = createLocomotionState(npc.locomotion.facingAngle);
            npc.activity = 'at_home';
            continue;
          }
          if (pathBudget.used < pathBudget.limit) {
            pathBudget.used += 1;
            const pathHome = this.computeSmoothNpcPath(
              world,
              npc,
              npc.homeDoorTile,
              HOME_PATH_MAX_EXPANDED,
            );
            if (pathHome.length > 0) {
              npc.path = pathHome;
              npc.stuckTimerSec = 0;
              npc.activity = 'walking';
              npc.pendingDest = {
                arrivalActivity: 'idle',
                durationSec: 2,
                goingHome: true,
              };
            } else {
              npc.path = [];
              npc.pendingDest = null;
              npc.activity = 'idle';
              npc.idleRemainingSec = isStorm ? 0.25 : 0.75;
            }
          }
        } else if (npc.path.length === 0) {
          npc.idleRemainingSec = Math.min(npc.idleRemainingSec, isStorm ? 0.25 : 0.75);
        }
      }

      if (npc.path.length > 0) {
        const speedMultiplier =
          (isRain || isStorm) && npc.pendingDest?.goingHome
            ? isStorm
              ? NPC_STORM_HURRY_MULTIPLIER
              : NPC_RAIN_HURRY_MULTIPLIER
            : 1;
        this.advanceNpcMovement(
          world,
          npc,
          effectiveDt,
          speedMultiplier,
          outdoorPositions,
          avoidance,
          pathBudget,
        );
        if (npc.path.length === 0) {
          npc.stuckTimerSec = 0;
          if (
            shouldShelter &&
            npc.tileX === npc.homeDoorTile.tx &&
            npc.tileY === npc.homeDoorTile.ty
          ) {
            npc.activity = 'at_home';
            npc.locomotion = createLocomotionState(npc.locomotion.facingAngle);
            npc.pendingDest = null;
            npc.seatFacing = undefined;
            npc.targetFacingAngle = undefined;
            npc.activityTarget = undefined;
          } else if (npc.pendingDest && !npc.pendingDest.goingHome) {
            const dest = npc.pendingDest;
            npc.activity = dest.arrivalActivity;
            if (dest.facingDir) {
              npc.targetFacingAngle = facingDirectionToAngle(dest.facingDir);
            } else {
              npc.targetFacingAngle = undefined;
            }
            if (dest.arrivalActivity === 'sitting') {
              npc.locomotion.gait = 'seated';
            }
            npc.seatFacing = dest.seatFacing;
            npc.activityTarget = dest.targetLabel;
            npc.idleRemainingSec = dest.durationSec;
            npc.pendingDest = null;
          } else {
            npc.activity = 'idle';
            npc.pendingDest = null;
            npc.seatFacing = undefined;
            npc.targetFacingAngle = undefined;
            npc.activityTarget = undefined;
            const rng = createPrng(
              hashCoords(this.seedHash, npc.tileX + npc.decisionCounter, npc.tileY),
            );
            npc.idleRemainingSec = 3.5 + rng() * 6.5;
          }
        }
        continue;
      }

      // Stationary outdoor NPC: still apply smooth deceleration, car evasion, and seated/look pose
      this.stepStationaryNpc(world, npc, effectiveDt, avoidance);

      // Idle timer countdown before picking next destination
      npc.idleRemainingSec -= effectiveDt;
      if (npc.idleRemainingSec > 0) {
        continue;
      }

      // Respect per-step A* pathfinding budget so rain/city transitions never spike frames
      if (pathBudget.used >= pathBudget.limit) {
        npc.idleRemainingSec = 0.25;
        continue;
      }

      npc.decisionCounter += 1;
      npc.activity = 'idle';
      npc.seatFacing = undefined;
      npc.targetFacingAngle = undefined;
      npc.activityTarget = undefined;

      if (shouldShelter) {
        if (npc.tileX === npc.homeDoorTile.tx && npc.tileY === npc.homeDoorTile.ty) {
          npc.activity = 'at_home';
          npc.locomotion = createLocomotionState(npc.locomotion.facingAngle);
          npc.pendingDest = null;
        } else {
          pathBudget.used += 1;
          const pathHome = this.computeSmoothNpcPath(
            world,
            npc,
            npc.homeDoorTile,
            HOME_PATH_MAX_EXPANDED,
          );
          if (pathHome.length > 0) {
            npc.path = pathHome;
            npc.stuckTimerSec = 0;
            npc.activity = 'walking';
            npc.pendingDest = {
              arrivalActivity: 'idle',
              durationSec: 2,
              goingHome: true,
            };
          } else {
            // Safety net: if home is genuinely unreachable even with full budget, shelter cleanly
            npc.x = npc.homeDoorTile.tx;
            npc.y = npc.homeDoorTile.ty;
            npc.tileX = npc.homeDoorTile.tx;
            npc.tileY = npc.homeDoorTile.ty;
            npc.locomotion = createLocomotionState(npc.locomotion.facingAngle);
            npc.path = [];
            npc.pendingDest = null;
            npc.activity = 'at_home';
          }
        }
        continue;
      }

      // Daytime & dry: time-of-day weighted routine selection
      const rng = createPrng(
        hashCoords(
          this.seedHash ^ 0x6c4b,
          npc.homeDoorTile.tx * 37 + npc.decisionCounter * 13 + npc.censusIndex * 7,
          npc.homeDoorTile.ty * 23 + npc.tileX + npc.householdSlot * 29,
        ),
      );
      const weights = getRoutineWeights(hour);
      const roll = rng();

      let pick: DestinationPick | null = null;
      if (roll < weights.bench) {
        pick = this.pickBenchDestination(world, npc, rng);
      } else if (roll < weights.bench + weights.shop) {
        pick = this.pickShopDestination(
          world,
          npc,
          rng,
          weights.preferredShopKinds,
          Boolean(weights.workShift),
        );
      } else if (roll < weights.bench + weights.shop + weights.plaza) {
        pick = this.pickPlazaDestination(world, npc, rng);
      }

      if (pick) {
        pathBudget.used += 1;
        const path = this.computeSmoothNpcPath(
          world,
          npc,
          pick.dest,
          ACTIVITY_PATH_MAX_EXPANDED,
        );
        if (path.length > 0) {
          npc.path = path;
          npc.stuckTimerSec = 0;
          npc.pendingDest = pick.pending;
          npc.activity = 'walking';
          continue;
        }
      }

      // Fallback or stroll choice (with evening homeward bias)
      if (pathBudget.used >= pathBudget.limit) {
        npc.idleRemainingSec = 0.25;
        continue;
      }
      const dest = this.pickStrollDestination(world, npc, weights.eveningHomewardBias);
      if (dest) {
        pathBudget.used += 1;
        const path = this.computeSmoothNpcPath(world, npc, dest);
        if (path.length > 0) {
          npc.path = path;
          npc.stuckTimerSec = 0;
          npc.pendingDest = null;
          npc.activity = 'walking';
          continue;
        }
      }
      npc.idleRemainingSec = 4;
    }

    if (effectiveDt > 0) {
      this.resolveNpcOverlaps(world);
    }

    this.lastStepPathfinds = pathBudget.used;
  }

  /**
   * Hard deterministic positional separation for outdoor active NPCs using the O(N) spatial hash.
   * Processes each pair (aIdx < bIdx) once after sorting ascending by `id`.
   * Anchored NPCs (`talking` or `sitting`) stay pinned; wall/water clamping prevents clipping.
   */
  public resolveNpcOverlaps(world: WorldMap, minDist = NPC_HARD_SEP_MIN_DIST): void {
    const outdoorNpcs = this.sepOutdoorNpcsScratch;
    outdoorNpcs.length = 0;
    for (const n of this.npcs.values()) {
      if (n.activity !== 'at_home') {
        outdoorNpcs.push(n);
      }
    }
    if (outdoorNpcs.length < 2) {
      outdoorNpcs.length = 0;
      return;
    }

    outdoorNpcs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    const positions = this.stepOutdoorPositionsScratch;
    for (let i = 0; i < outdoorNpcs.length; i += 1) {
      const n = outdoorNpcs[i]!;
      const slot = positions[i];
      if (slot) {
        slot.id = n.id;
        slot.x = n.x;
        slot.y = n.y;
      } else {
        positions.push({ id: n.id, x: n.x, y: n.y });
      }
    }
    positions.length = outdoorNpcs.length;

    buildNpcSeparationGrid(positions, this.sepGrid, this.sepBucketPool);

    const minDistSq = minDist * minDist;
    const candidates = this.sepCandidateIndicesScratch;
    const CARDINAL_DIRS: ReadonlyArray<readonly [number, number]> = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ];

    for (let aIdx = 0; aIdx < outdoorNpcs.length; aIdx += 1) {
      const a = outdoorNpcs[aIdx]!;
      const snapA = positions[aIdx]!;
      const cx = Math.floor(snapA.x / NPC_SEP_CELL_SIZE);
      const cy = Math.floor(snapA.y / NPC_SEP_CELL_SIZE);

      candidates.length = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const bucket = this.sepGrid.get(npcSepCellKey(cx + dx, cy + dy));
          if (!bucket) continue;
          for (let bi = 0; bi < bucket.length; bi += 1) {
            candidates.push(bucket[bi]!);
          }
        }
      }
      if (candidates.length > 1) {
        candidates.sort((i, j) => i - j);
      }

      for (let ci = 0; ci < candidates.length; ci += 1) {
        const bIdx = candidates[ci]!;
        if (bIdx <= aIdx) {
          continue;
        }
        const b = outdoorNpcs[bIdx]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDistSq) {
          continue;
        }

        const aAnchored =
          a.activity === 'talking' || a.activity === 'sitting' || a.activity === 'visiting_shop';
        const bAnchored =
          b.activity === 'talking' || b.activity === 'sitting' || b.activity === 'visiting_shop';
        if (aAnchored && bAnchored) {
          continue;
        }

        const dist = Math.sqrt(distSq);
        let nx: number;
        let ny: number;
        if (dist > 1e-4) {
          nx = dx / dist;
          ny = dy / dist;
        } else {
          const dir = CARDINAL_DIRS[hashCoords(this.seedHash ^ 0x2c1b, a.censusIndex, b.censusIndex) & 3]!;
          nx = dir[0];
          ny = dir[1];
        }

        const overlap = minDist - dist;
        let pushA = 0;
        let pushB = 0;
        if (aAnchored) {
          pushB = Math.min(NPC_HARD_SEP_MAX_PUSH, overlap);
        } else if (bAnchored) {
          pushA = Math.min(NPC_HARD_SEP_MAX_PUSH, overlap);
        } else {
          const half = Math.min(NPC_HARD_SEP_MAX_PUSH, overlap * 0.5);
          pushA = half;
          pushB = half;
        }

        if (pushA > 0) {
          const colA = resolvePersonWorldCollision(world, a.x - nx * pushA, a.y - ny * pushA, 0, 0);
          a.x = colA.x;
          a.y = colA.y;
          a.tileX = Math.round(a.x);
          a.tileY = Math.round(a.y);
        }
        if (pushB > 0) {
          const colB = resolvePersonWorldCollision(world, b.x + nx * pushB, b.y + ny * pushB, 0, 0);
          b.x = colB.x;
          b.y = colB.y;
          b.tileX = Math.round(b.x);
          b.tileY = Math.round(b.y);
        }
      }
    }

    outdoorNpcs.length = 0;
  }

  /**
   * Alerts nearby outdoor NPCs when the player honks the car horn.
   * Never interrupts NPCs currently in dialogue (INV-BIZ-08).
   */
  public reactToCarHorn(carX: number, carY: number, radius = 8.5): number {
    let alertedCount = 0;
    for (const npc of this.npcs.values()) {
      if (npc.activity === 'at_home' || npc.activity === 'talking') {
        continue;
      }
      const dist = Math.hypot(npc.x - carX, npc.y - carY);
      if (dist > radius) {
        continue;
      }
      npc.alertTimer = 2.4;
      npc.alertSourceX = carX;
      npc.alertSourceY = carY;
      const angleToCar = Math.atan2(carY - npc.y, carX - npc.x);
      npc.locomotion.lookAngle = clampLookAngle(npc.locomotion.facingAngle, angleToCar);
      if (npc.activity === 'sitting' && dist <= 4.5) {
        npc.activity = 'idle';
        npc.seatFacing = undefined;
        npc.activityTarget = undefined;
        npc.locomotion.gait = 'idle';
      }
      alertedCount += 1;
    }
    return alertedCount;
  }

  private computeSmoothNpcPath(
    world: WorldMap,
    npc: InternalNpc,
    dest: TileCoord,
    maxExpanded?: number,
  ): TileCoord[] {
    const { poiIndex } = this.ensureWorldIndex(world);
    const canStep = (fx: number, fy: number, nx: number, ny: number) =>
      world.canStepBetween(fx, fy, nx, ny);
    const isWalkable = (tx: number, ty: number) => world.isWalkable(tx, ty);
    const stepCost = (fx: number, fy: number, nx: number, ny: number) =>
      getNpcStepCost(world, fx, fy, nx, ny, poiIndex.crosswalkKeys);
    const isSmoothableTile = (tx: number, ty: number) =>
      getNpcStepCost(world, tx, ty, tx, ty, poiIndex.crosswalkKeys) <= 1.5;
    const raw = findPath(canStep, { tx: npc.tileX, ty: npc.tileY }, dest, maxExpanded, stepCost);
    if (raw.length === 0) {
      return [];
    }
    return smoothPath(canStep, isWalkable, npc.x, npc.y, raw, dest, isSmoothableTile);
  }

  private computeLocalAvoidance(
    npc: InternalNpc,
    outdoorPositions: ReadonlyArray<{ id: string; x: number; y: number }>,
    avoidance: NpcAvoidanceContext | undefined,
    isWalking: boolean,
  ): {
    avoidVx: number;
    avoidVy: number;
    isEvadingCar: boolean;
    lookTargetAngle?: number;
    alertFacingAngle?: number;
  } {
    let avoidVx = 0;
    let avoidVy = 0;
    let isEvadingCar = false;
    let lookTargetAngle: number | undefined;
    let alertFacingAngle: number | undefined;

    // Fade out pedestrian separation near final destination so NPCs settle cleanly on benches/doors
    let sepScale = isWalking ? 1 : 0;
    if (isWalking && npc.path.length === 1) {
      const finalWp = npc.path[0]!;
      const distFinal = Math.hypot(finalWp.tx - npc.x, finalWp.ty - npc.y);
      if (distFinal < 0.8) {
        sepScale = 0;
      }
    }

    // 1. Deterministic O(N) spatial-hashed NPC-NPC Separation
    if (sepScale > 0) {
      const sep = queryNpcSeparation(
        npc.id,
        npc.x,
        npc.y,
        sepScale,
        outdoorPositions,
        this.sepGrid,
        this.sepCandidateIndicesScratch,
      );
      avoidVx += sep.vx;
      avoidVy += sep.vy;
    }

    if (avoidance) {
      // 2. NPC-Player Yielding & Head Look
      const pDx = npc.x - avoidance.playerX;
      const pDy = npc.y - avoidance.playerY;
      const pDistSq = pDx * pDx + pDy * pDy;
      if (pDistSq < 3.5 * 3.5) {
        const pDist = Math.sqrt(pDistSq);
        if (pDist > 1e-3) {
          lookTargetAngle = Math.atan2(avoidance.playerY - npc.y, avoidance.playerX - npc.x);
        }
        if (sepScale > 0 && !avoidance.playerInCar && pDist < 0.85) {
          if (pDist > 1e-4) {
            const weight = ((0.85 - pDist) / 0.85) * 1.15 * sepScale;
            avoidVx += (pDx / pDist) * weight;
            avoidVy += (pDy / pDist) * weight;
          } else {
            avoidVx += 0.8 * sepScale;
          }
        }
      }

      // 3. NPC-Car Projected Trajectory Evasion (player car + NPC-driven traffic cars)
      const trafficCars = avoidance.trafficCars;
      const totalCars = 1 + (trafficCars ? trafficCars.length : 0);
      for (let cIdx = 0; cIdx < totalCars; cIdx += 1) {
        let carX: number;
        let carY: number;
        let carVx: number;
        let carVy: number;
        let carSpeed: number;
        if (cIdx === 0) {
          carX = avoidance.carX;
          carY = avoidance.carY;
          carVx = avoidance.carVx;
          carVy = avoidance.carVy;
          carSpeed = avoidance.carSpeed;
        } else {
          const tc = trafficCars![cIdx - 1]!;
          carX = tc.x;
          carY = tc.y;
          carVx = tc.vx;
          carVy = tc.vy;
          carSpeed = tc.speed;
        }
        const carAbsSpeed = Math.abs(carSpeed);
        const relX = npc.x - carX;
        const relY = npc.y - carY;
        const distToCarSq = relX * relX + relY * relY;
        if (carAbsSpeed <= 0.5) {
          // Stationary OBB pushout keeps NPCs from clipping parked car doors (especially player sedan at spawn)
          if (cIdx === 0 && distToCarSq < 2.2 * 2.2 && (isWalking || npc.activity === 'idle')) {
            const halfL = 1.15;
            const halfW = 0.58;
            const clearance = 0.36;
            const h = avoidance.carHeading;
            if (typeof h === 'number' && Number.isFinite(h)) {
              const cosH = Math.cos(h);
              const sinH = Math.sin(h);
              const localF = relX * cosH + relY * sinH;
              const localR = -relX * sinH + relY * cosH;
              const clampedF = Math.max(-halfL, Math.min(halfL, localF));
              const clampedR = Math.max(-halfW, Math.min(halfW, localR));
              const diffF = localF - clampedF;
              const diffR = localR - clampedR;
              const outDist = Math.hypot(diffF, diffR);
              if (outDist < clearance) {
                let pushF = 0;
                let pushR = 0;
                if (outDist > 1e-4) {
                  pushF = diffF / outDist;
                  pushR = diffR / outDist;
                } else {
                  // Inside box: push out through the nearest side door/bumper
                  const penF = halfL - Math.abs(localF);
                  const penR = halfW - Math.abs(localR);
                  if (penR <= penF) {
                    pushR = localR >= 0 ? 1 : -1;
                  } else {
                    pushF = localF >= 0 ? 1 : -1;
                  }
                }
                const weight = (1 - outDist / clearance) * 2.2 + 0.85;
                avoidVx += (pushF * cosH - pushR * sinH) * weight;
                avoidVy += (pushF * sinH + pushR * cosH) * weight;
                isEvadingCar = true;
              }
            } else {
              const d = Math.sqrt(distToCarSq);
              const minR = 1.15;
              if (d < minR) {
                const weight = (1 - d / minR) * 2.2 + 0.85;
                const ax = d > 1e-4 ? relX / d : 0;
                const ay = d > 1e-4 ? relY / d : 1;
                avoidVx += ax * weight;
                avoidVy += ay * weight;
                isEvadingCar = true;
              }
            }
          }
          continue;
        }
        if (distToCarSq >= 25.0) {
          continue;
        }
        const cVelLen = Math.hypot(carVx, carVy);
        if (cVelLen <= 0.1) {
          continue;
        }
        const distToCar = Math.sqrt(distToCarSq);
        const cUx = carVx / cVelLen;
        const cUy = carVy / cVelLen;
        const lookahead = Math.min(4.5, carAbsSpeed * 1.2);
        const proj = Math.max(0, Math.min(lookahead, relX * cUx + relY * cUy));
        const closestX = carX + cUx * proj;
        const closestY = carY + cUy * proj;
        const offX = npc.x - closestX;
        const offY = npc.y - closestY;
        const distToSegSq = offX * offX + offY * offY;

        const canDisplace = isWalking || npc.activity === 'idle' || distToCar < 1.2;

        if (distToSegSq < 1.6 * 1.6 && canDisplace) {
          // Lateral normal pointing away from car centerline
          const cross = cUx * relY - cUy * relX;
          const sideSign = cross >= 0 ? 1 : -1;
          const latX = -cUy * sideSign;
          const latY = cUx * sideSign;
          const awayLen = distToCar > 1e-4 ? distToCar : 1;
          const awayX = relX / awayLen;
          const awayY = relY / awayLen;

          avoidVx = latX * 3.1 + awayX * 0.7;
          avoidVy = latY * 3.1 + awayY * 0.7;
          isEvadingCar = true;
          lookTargetAngle = Math.atan2(carY - npc.y, carX - npc.x);
          break;
        }
      }
    }

    // 4. M5 Car Horn Alert Reaction (face car & step aside if close)
    if (npc.alertTimer > 0) {
      const dxCar = npc.alertSourceX - npc.x;
      const dyCar = npc.alertSourceY - npc.y;
      const alertDist = Math.hypot(dxCar, dyCar);
      if (alertDist > 1e-3) {
        const angleToCar = Math.atan2(dyCar, dxCar);
        lookTargetAngle = angleToCar;
        alertFacingAngle = angleToCar;
        if (!isEvadingCar && alertDist < 4.8 && npc.activity !== 'sitting' && npc.alertTimer > 1.4) {
          avoidVx += (-dxCar / alertDist) * 1.6;
          avoidVy += (-dyCar / alertDist) * 1.6;
          isEvadingCar = true;
        }
      }
    }

    return { avoidVx, avoidVy, isEvadingCar, lookTargetAngle, alertFacingAngle };
  }

  private stepStationaryNpc(
    world: WorldMap,
    npc: InternalNpc,
    effectiveDt: number,
    avoidance: NpcAvoidanceContext | undefined,
  ): void {
    const { avoidVx, avoidVy, isEvadingCar, lookTargetAngle, alertFacingAngle } =
      this.computeLocalAvoidance(npc, [], avoidance, false);

    const isSeated = npc.activity === 'sitting' && !isEvadingCar;
    const desiredFacingAngle =
      isSeated && npc.seatFacing
        ? facingDirectionToAngle(cardinalToFacingDirection(npc.seatFacing))
        : alertFacingAngle !== undefined
          ? alertFacingAngle
          : npc.targetFacingAngle !== undefined
            ? npc.targetFacingAngle
            : npc.locomotion.facingAngle;

    const desiredVx = isEvadingCar ? avoidVx : 0;
    const desiredVy = isEvadingCar ? avoidVy : 0;

    // Fast path when completely settled and not evading/alerted/nodding
    const targetLook =
      lookTargetAngle !== undefined
        ? clampLookAngle(npc.locomotion.facingAngle, lookTargetAngle)
        : npc.locomotion.facingAngle;
    const lookSettled = Math.abs(wrapAngle(targetLook - npc.locomotion.lookAngle)) < 0.01;
    const facingSettled = Math.abs(wrapAngle(desiredFacingAngle - npc.locomotion.facingAngle)) < 0.01;
    const strideSettled =
      npc.locomotion.stridePhase === 0 || Math.abs(npc.locomotion.stridePhase - Math.PI) < 1e-4;

    if (
      !isEvadingCar &&
      npc.alertTimer <= 0 &&
      npc.nodTimer <= 0 &&
      npc.locomotion.speed === 0 &&
      Math.abs(npc.locomotion.angularVelocity) < 0.01 &&
      Math.abs(npc.locomotion.bodyLean) < 0.005 &&
      Math.abs(npc.locomotion.lateralLean) < 0.005 &&
      npc.locomotion.strideAmplitude < 0.005 &&
      strideSettled &&
      lookSettled &&
      facingSettled &&
      npc.locomotion.gait === (isSeated ? 'seated' : 'idle')
    ) {
      return;
    }

    const maxSubstep = isEvadingCar ? 0.05 : effectiveDt > 0.1 ? 0.125 : 1 / 30;
    const res = stepPersonLocomotion(
      {
        x: npc.x,
        y: npc.y,
        state: npc.locomotion,
        desiredVx,
        desiredVy,
        accel: isEvadingCar ? 14 : NPC_ACCEL,
        decel: NPC_DECEL,
        maxTurnRate: NPC_MAX_TURN_RATE,
        maxSubstep,
        isSeated,
        desiredFacingAngle,
        lookTargetAngle,
        resolveCollision: (nx, ny, vx, vy) => resolvePersonWorldCollision(world, nx, ny, vx, vy),
      },
      effectiveDt,
    );

    npc.x = res.x;
    npc.y = res.y;
    npc.tileX = Math.round(npc.x);
    npc.tileY = Math.round(npc.y);
    npc.locomotion = res.state;
    if (npc.nodTimer > 0 && npc.locomotion.speed < 0.15 && npc.activity !== 'sitting') {
      npc.locomotion.bodyLean = Math.sin((npc.nodTimer / 0.65) * Math.PI) * 0.22;
    }
    npc.facingDir = vectorToFacingDirection(
      Math.cos(res.state.facingAngle),
      Math.sin(res.state.facingAngle),
    );
  }

  private advanceNpcMovement(
    world: WorldMap,
    npc: InternalNpc,
    effectiveDt: number,
    speedMultiplier: number,
    outdoorPositions: ReadonlyArray<{ id: string; x: number; y: number }>,
    avoidance: NpcAvoidanceContext | undefined,
    pathBudget: PathfindBudget,
  ): void {
    const baseSpeed = NPC_WALK_TILES_PER_REAL_SECOND * speedMultiplier;
    const { avoidVx, avoidVy, isEvadingCar, lookTargetAngle } = this.computeLocalAvoidance(
      npc,
      outdoorPositions,
      avoidance,
      true,
    );

    const maxSpeed = isEvadingCar ? 3.3 : baseSpeed;
    const maxSubstep = isEvadingCar ? 0.05 : effectiveDt > 0.1 ? 0.125 : 1 / 30;

    // Pop intermediate waypoints along world-edge clamped border tiles (e.g. tx = 0 vs min coord 0.30)
    while (npc.path.length > 1) {
      const wp = npc.path[0]!;
      const clampedX = Math.max(WORLD_PERSON_MIN_COORD, Math.min(WORLD_PERSON_MAX_COORD, wp.tx));
      const clampedY = Math.max(WORLD_PERSON_MIN_COORD, Math.min(WORLD_PERSON_MAX_COORD, wp.ty));
      if (clampedX !== wp.tx || clampedY !== wp.ty) {
        if (Math.hypot(clampedX - npc.x, clampedY - npc.y) <= 0.25) {
          npc.path.shift();
          continue;
        }
      }
      break;
    }

    const res = stepPersonLocomotion(
      {
        x: npc.x,
        y: npc.y,
        state: npc.locomotion,
        desiredVx: isEvadingCar ? avoidVx : 0,
        desiredVy: isEvadingCar ? avoidVy : 0,
        accel: isEvadingCar ? 14 : NPC_ACCEL,
        decel: NPC_DECEL,
        maxTurnRate: NPC_MAX_TURN_RATE,
        maxSubstep,
        lookTargetAngle,
        getDesiredVelocity: isEvadingCar
          ? undefined
          : (cx, cy, cSpeed, h) => {
              const wp = computeWaypointDesiredVelocity(
                cx,
                cy,
                npc.path,
                baseSpeed,
                NPC_DECEL,
                cSpeed,
                h,
              );
              let dvx = wp.desiredVx + avoidVx;
              let dvy = wp.desiredVy + avoidVy;
              const len = Math.hypot(dvx, dvy);
              if (len > maxSpeed && len > 1e-6) {
                dvx = (dvx / len) * maxSpeed;
                dvy = (dvy / len) * maxSpeed;
              }
              return { desiredVx: dvx, desiredVy: dvy, arrivalTarget: wp.arrivalTarget };
            },
        resolveCollision: (nx, ny, vx, vy) => resolvePersonWorldCollision(world, nx, ny, vx, vy),
      },
      effectiveDt,
    );

    npc.x = res.x;
    npc.y = res.y;
    npc.tileX = Math.round(npc.x);
    npc.tileY = Math.round(npc.y);
    npc.locomotion = res.state;
    npc.facingDir = vectorToFacingDirection(
      Math.cos(res.state.facingAngle),
      Math.sin(res.state.facingAngle),
    );

    if (res.arrived && npc.path.length > 0) {
      npc.path.shift();
      npc.stuckTimerSec = 0;
      return;
    }

    // Stuck recovery if avoidance pushed NPC behind a corner (respects per-step A* budget)
    if (npc.path.length > 0 && !isEvadingCar) {
      if (res.distanceTraveled < 0.02 * effectiveDt) {
        npc.stuckTimerSec += effectiveDt;
        if (npc.stuckTimerSec > 1.5 && pathBudget.used < pathBudget.limit) {
          pathBudget.used += 1;
          const finalGoal = npc.path[npc.path.length - 1]!;
          const { poiIndex } = this.ensureWorldIndex(world);
          const canStep = (fx: number, fy: number, nx: number, ny: number) =>
            world.canStepBetween(fx, fy, nx, ny);
          const stepCost = (fx: number, fy: number, nx: number, ny: number) =>
            getNpcStepCost(world, fx, fy, nx, ny, poiIndex.crosswalkKeys);
          let startTile: TileCoord = { tx: npc.tileX, ty: npc.tileY };
          if (!world.isWalkable(startTile.tx, startTile.ty)) {
            const cands: TileCoord[] = [
              { tx: Math.floor(npc.x), ty: Math.floor(npc.y) },
              { tx: Math.ceil(npc.x), ty: Math.floor(npc.y) },
              { tx: Math.floor(npc.x), ty: Math.ceil(npc.y) },
              { tx: Math.ceil(npc.x), ty: Math.ceil(npc.y) },
            ];
            const valid = cands.find((c) => world.isWalkable(c.tx, c.ty));
            if (valid) startTile = valid;
          }
          const replanned = findPath(
            canStep,
            startTile,
            finalGoal,
            npc.pendingDest?.goingHome ? HOME_PATH_MAX_EXPANDED : ACTIVITY_PATH_MAX_EXPANDED,
            stepCost,
          );
          npc.path = replanned;
          npc.stuckTimerSec = 0;
        }
      } else {
        npc.stuckTimerSec = 0;
      }
    }
  }

  private pickBenchDestination(
    world: WorldMap,
    npc: InternalNpc,
    rng: () => number,
  ): DestinationPick | null {
    const { poiIndex } = this.ensureWorldIndex(world);
    const cityBenches = poiIndex.benchesByCity[npc.homeCityId];
    if (cityBenches.length === 0) {
      return null;
    }

    const occupiedSeats = new Set<string>();
    for (const other of this.npcs.values()) {
      if (other.id === npc.id) {
        continue;
      }
      if (other.activity === 'sitting') {
        occupiedSeats.add(`${other.tileX},${other.tileY}`);
      } else if (other.pendingDest?.arrivalActivity === 'sitting' && other.path.length > 0) {
        const last = other.path[other.path.length - 1]!;
        occupiedSeats.add(`${last.tx},${last.ty}`);
      }
    }

    const candidates: Array<{
      dest: TileCoord;
      facing: CardinalFacing;
      label?: string;
    }> = [];

    for (const prop of cityBenches) {
      if (
        Math.hypot(prop.tx - npc.homeDoorTile.tx, prop.ty - npc.homeDoorTile.ty) >
        ACTIVITY_SEARCH_RADIUS_TILES
      ) {
        continue;
      }

      const [fdx, fdy] = cardinalOffset(prop.facing);
      const preferred: TileCoord = { tx: prop.tx + fdx, ty: prop.ty + fdy };
      const fallbackDirs: ReadonlyArray<readonly [number, number]> = [
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
      ];

      let chosen: TileCoord | null = null;
      if (
        world.isWalkable(preferred.tx, preferred.ty) &&
        !world.isInteriorTile(preferred.tx, preferred.ty)
      ) {
        chosen = preferred;
      } else {
        for (const [ox, oy] of fallbackDirs) {
          const tx = prop.tx + ox;
          const ty = prop.ty + oy;
          if (world.isWalkable(tx, ty) && !world.isInteriorTile(tx, ty)) {
            chosen = { tx, ty };
            break;
          }
        }
      }

      if (!chosen) {
        continue;
      }
      if (chosen.tx === npc.tileX && chosen.ty === npc.tileY) {
        continue;
      }
      if (occupiedSeats.has(`${chosen.tx},${chosen.ty}`)) {
        continue;
      }
      candidates.push({ dest: chosen, facing: prop.facing, label: prop.label });
    }

    if (candidates.length === 0) {
      return null;
    }

    const picked = candidates[Math.floor(rng() * candidates.length)]!;
    return {
      dest: picked.dest,
      pending: {
        arrivalActivity: 'sitting',
        facingDir: cardinalToFacingDirection(picked.facing),
        seatFacing: picked.facing,
        targetLabel: picked.label ?? 'Banco da Praça',
        durationSec: 8 + rng() * 10,
      },
    };
  }

  private pickShopDestination(
    world: WorldMap,
    npc: InternalNpc,
    rng: () => number,
    preferredKinds?: ReadonlySet<BuildingKind>,
    preferWorkplace = false,
  ): DestinationPick | null {
    const { poiIndex } = this.ensureWorldIndex(world);
    const cityShops = poiIndex.shopsByCity[npc.homeCityId];
    if (cityShops.length === 0) {
      return null;
    }

    const candidates: BuildingFootprint[] = [];
    for (const b of cityShops) {
      const { tx, ty } = b.doorTile;
      if (tx === npc.tileX && ty === npc.tileY) {
        continue;
      }
      if (
        Math.hypot(tx - npc.homeDoorTile.tx, ty - npc.homeDoorTile.ty) >
        ACTIVITY_SEARCH_RADIUS_TILES
      ) {
        continue;
      }
      if (!world.isWalkable(tx, ty) || world.isInteriorTile(tx, ty)) {
        continue;
      }
      candidates.push(b);
    }

    if (candidates.length === 0) {
      return null;
    }

    let pool = candidates;
    if (preferWorkplace && npc.workplaceBuildingId && rng() < 0.72) {
      const workplace = candidates.find((b) => b.id === npc.workplaceBuildingId);
      if (workplace) {
        pool = [workplace];
      }
    } else if (preferredKinds && preferredKinds.size > 0) {
      const preferred = candidates.filter((b) => preferredKinds.has(b.kind));
      if (preferred.length > 0 && rng() < 0.75) {
        pool = preferred;
      }
    }

    const shop = pool[Math.floor(rng() * pool.length)]!;
    return {
      dest: { ...shop.doorTile },
      pending: {
        arrivalActivity: 'visiting_shop',
        facingDir: 'NE',
        targetLabel: shop.name,
        durationSec: 6 + rng() * 8,
      },
    };
  }

  private pickPlazaDestination(
    world: WorldMap,
    npc: InternalNpc,
    rng: () => number,
  ): DestinationPick | null {
    const { poiIndex } = this.ensureWorldIndex(world);
    const cityLandmarks = poiIndex.plazaLandmarksByCity[npc.homeCityId];
    const landmarks = cityLandmarks.filter(
      (p) =>
        Math.hypot(p.tx - npc.homeDoorTile.tx, p.ty - npc.homeDoorTile.ty) <=
        ACTIVITY_SEARCH_RADIUS_TILES,
    );

    if (landmarks.length === 0) {
      return null;
    }

    const landmark = landmarks[Math.floor(rng() * landmarks.length)]!;

    for (let attempt = 0; attempt < 12; attempt += 1) {
      const ox = Math.floor(rng() * 5) - 2;
      const oy = Math.floor(rng() * 5) - 2;
      if (ox === 0 && oy === 0) {
        continue;
      }
      const tx = landmark.tx + ox;
      const ty = landmark.ty + oy;
      if (tx === npc.tileX && ty === npc.tileY) {
        continue;
      }
      if (
        world.getTile(tx, ty) === 'park' &&
        world.isWalkable(tx, ty) &&
        !world.isInteriorTile(tx, ty)
      ) {
        const facingDir = vectorToFacingDirection(landmark.tx - tx, landmark.ty - ty);
        return {
          dest: { tx, ty },
          pending: {
            arrivalActivity: 'plaza_social',
            facingDir,
            targetLabel: landmark.label ?? 'Praça',
            durationSec: 6 + rng() * 9,
          },
        };
      }
    }

    return null;
  }

  private pickStrollDestination(
    world: WorldMap,
    npc: InternalNpc,
    eveningHomewardBias = false,
  ): TileCoord | null {
    const rng = createPrng(
      hashCoords(
        this.seedHash ^ 0x2f1d,
        npc.homeDoorTile.tx * 31 + npc.decisionCounter + npc.censusIndex * 11,
        npc.homeDoorTile.ty * 17 + npc.householdSlot * 23,
      ),
    );

    const homeChance = eveningHomewardBias ? 0.55 : 0.25;
    if (
      rng() < homeChance &&
      (npc.tileX !== npc.homeDoorTile.tx || npc.tileY !== npc.homeDoorTile.ty)
    ) {
      return { ...npc.homeDoorTile };
    }

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const ox = Math.floor((rng() * 2 - 1) * ROAM_RADIUS_TILES);
      const oy = Math.floor((rng() * 2 - 1) * ROAM_RADIUS_TILES);
      const tx = npc.homeDoorTile.tx + ox;
      const ty = npc.homeDoorTile.ty + oy;
      if (tx === npc.tileX && ty === npc.tileY) {
        continue;
      }
      const tileKind = world.getTile(tx, ty);
      if (
        (tileKind === 'sidewalk' || tileKind === 'park' || tileKind === 'grass') &&
        world.isWalkable(tx, ty) &&
        !world.isInteriorTile(tx, ty)
      ) {
        return { tx, ty };
      }
    }

    return null;
  }

  public getNpcById(npcId: string): { npc: NpcSnapshot; persona: NpcPersona } | null {
    const found = this.npcs.get(npcId);
    if (!found) {
      return null;
    }
    return { npc: this.toSnapshot(found), persona: found.persona };
  }

  public getVisibleNpcAtTile(tx: number, ty: number): NpcSnapshot | null {
    for (const npc of this.npcs.values()) {
      if (npc.activity === 'at_home') {
        continue;
      }
      if (npc.tileX === tx && npc.tileY === ty) {
        return this.toSnapshot(npc);
      }
    }
    return null;
  }

  public setTalking(npcId: string, talking: boolean, faceTarget?: TileCoord): void {
    const npc = this.npcs.get(npcId);
    if (!npc) {
      return;
    }
    if (talking) {
      npc.activity = 'talking';
      npc.path = [];
      npc.pendingDest = null;
      npc.seatFacing = undefined;
      npc.targetFacingAngle = undefined;
      npc.activityTarget = undefined;
      npc.locomotion.vx = 0;
      npc.locomotion.vy = 0;
      npc.locomotion.speed = 0;
      npc.locomotion.angularVelocity = 0;
      npc.locomotion.gait = 'idle';
      npc.locomotion.stridePhase = 0;
      npc.locomotion.strideAmplitude = 0;
      npc.locomotion.bodyLean = 0;
      npc.locomotion.lateralLean = 0;
      if (faceTarget) {
        const dx = faceTarget.tx - npc.x;
        const dy = faceTarget.ty - npc.y;
        if (Math.hypot(dx, dy) > 0.001) {
          const angle = Math.atan2(dy, dx);
          npc.locomotion.facingAngle = angle;
          npc.locomotion.lookAngle = angle;
          npc.facingDir = vectorToFacingDirection(dx, dy);
        }
      }
    } else if (npc.activity === 'talking') {
      npc.activity = 'idle';
      npc.idleRemainingSec = 2.5;
    }
  }

  /**
   * Returns a reusable scratch array of outdoor NPC positions (`{ x, y }`).
   * Zero per-call allocation — callers must consume before the next call.
   */
  public getOutdoorPositions(): ReadonlyArray<{ x: number; y: number }> {
    let count = 0;
    for (const npc of this.npcs.values()) {
      if (npc.activity === 'at_home') {
        continue;
      }
      const slot = this.outdoorPositionsScratch[count];
      if (slot) {
        slot.x = npc.x;
        slot.y = npc.y;
      } else {
        this.outdoorPositionsScratch.push({ x: npc.x, y: npc.y });
      }
      count += 1;
    }
    this.outdoorPositionsScratch.length = count;
    return this.outdoorPositionsScratch;
  }

  public getSnapshots(): NpcSnapshot[] {
    const list: NpcSnapshot[] = [];
    for (const npc of this.npcs.values()) {
      if (npc.activity !== 'at_home') {
        list.push(this.toSnapshot(npc));
      }
    }
    return list;
  }

  private toSnapshot(npc: InternalNpc): NpcSnapshot {
    const loc = npc.locomotion;
    return {
      id: npc.id,
      personaId: npc.persona.id,
      name: npc.persona.name,
      age: npc.persona.age,
      occupation: npc.persona.occupation,
      profile: npc.persona.profile,
      profileLabel: npc.persona.profileLabel,
      appearance: { ...npc.persona.appearance },
      homeBuildingId: npc.homeBuildingId,
      homeDoorTile: { ...npc.homeDoorTile },
      ...(npc.workplaceBuildingId ? { workplaceBuildingId: npc.workplaceBuildingId } : {}),
      x: npc.x,
      y: npc.y,
      tileX: npc.tileX,
      tileY: npc.tileY,
      facingX: Math.cos(loc.facingAngle),
      facingY: Math.sin(loc.facingAngle),
      facingDir: npc.facingDir,
      vx: loc.vx,
      vy: loc.vy,
      speed: loc.speed,
      facingAngle: loc.facingAngle,
      angularVelocity: loc.angularVelocity,
      lookAngle: loc.lookAngle,
      gait: loc.gait,
      stridePhase: loc.stridePhase,
      strideAmplitude: loc.strideAmplitude,
      bodyLean: loc.bodyLean,
      lateralLean: loc.lateralLean,
      activity: npc.activity,
      isMoving: loc.speed > 0.1 || (npc.activity === 'walking' && npc.path.length > 0),
      ...(npc.seatFacing ? { seatFacing: npc.seatFacing } : {}),
      ...(npc.activityTarget ? { activityTarget: npc.activityTarget } : {}),
      ...(npc.alertTimer > 0 ? { alertTimer: Math.round(npc.alertTimer * 100) / 100 } : {}),
      health: npc.health,
      combatState: npc.combatState,
      ...(npc.socialCue !== 'none' ? { socialCue: npc.socialCue } : {}),
    };
  }
}
