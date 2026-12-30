import type { CityPopulationSummary, GaitState, LocomotionState } from '../entities/types.js';
import type { InjuryKind } from '../health/injuries.js';
import { findPath, smoothPath } from '../pathfinding/astar.js';
import { numericCoordKey } from '../pathfinding/minHeap.js';
import {
  type PersonCollisionResult,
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
import type { CrosswalkZone } from '../world/crosswalks.js';
import { getCanonicalCrosswalks, getCityAtTile } from '../world/fixedWorld.js';
import { getTrafficLightPhase } from '../world/streetscape.js';
import {
  BuildingFootprint,
  BuildingKind,
  CardinalFacing,
  CityId,
  StreetProp,
  StreetPropKind,
  TileCoord,
  TrafficLightAxis,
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
export const NPC_STEP_COST_ROAD = 50.0;
export const NPC_STEP_COST_ROAD_EMERGENCY = 2.0;

/**
 * Pure deterministic step cost favoring sidewalks, parks, interiors, and canonical crosswalks
 * while heavily penalizing non-crosswalk asphalt lanes (keeping A* heuristic admissible >= 1.0).
 * Emergency override (`allowRoadEmergency = true`) is reserved strictly for fleeing/fighting states.
 */
export function getNpcStepCost(
  world: WorldMap,
  _fromTx: number,
  _fromTy: number,
  toTx: number,
  toTy: number,
  crosswalkKeys?: ReadonlySet<number>,
  allowRoadEmergency = false,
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
    return isCrosswalk
      ? NPC_STEP_COST_PREFERRED
      : allowRoadEmergency
        ? NPC_STEP_COST_ROAD_EMERGENCY
        : NPC_STEP_COST_ROAD;
  }
  if (tile === 'grass' || tile === 'forest') {
    return NPC_STEP_COST_GRASS;
  }
  return NPC_STEP_COST_PREFERRED;
}

/**
 * Pure helper returning true iff `(tx, ty)` is a drivable road/bridge tile outside any canonical crosswalk.
 */
export function isNonCrosswalkRoadTile(
  world: WorldMap,
  tx: number,
  ty: number,
  crosswalkKeys?: ReadonlySet<number>,
): boolean {
  const tile = world.getTile(tx, ty);
  if (tile !== 'road' && tile !== 'bridge') {
    return false;
  }
  const isCrosswalk = crosswalkKeys
    ? crosswalkKeys.has(numericCoordKey(tx, ty))
    : world.getDecalsAt(tx, ty).some((d) => d.kind === 'zebra_crosswalk');
  return !isCrosswalk;
}

function isForbiddenPedestrianTile(
  world: WorldMap,
  tx: number,
  ty: number,
  crosswalkKeys: ReadonlySet<number>,
  allowCrosswalk: boolean,
): boolean {
  const tile = world.getTile(tx, ty);
  if (tile !== 'road' && tile !== 'bridge') {
    return false;
  }
  if (!allowCrosswalk) {
    return true;
  }
  return !crosswalkKeys.has(numericCoordKey(tx, ty));
}

/**
 * Deterministically finds the closest walkable sidewalk (or park/grass fallback) tile around `(x, y)`
 * so a pedestrian accidentally displaced onto asphalt always retreats directly to the nearest curb.
 */
export function findNearestSidewalkDirection(
  world: WorldMap,
  x: number,
  y: number,
  maxRadius = 6,
): { dirX: number; dirY: number; targetTile: TileCoord } | null {
  const cx = Math.round(x);
  const cy = Math.round(y);
  let bestSidewalk: { tx: number; ty: number; distSq: number } | null = null;
  let bestFallback: { tx: number; ty: number; distSq: number } | null = null;

  for (let r = 1; r <= maxRadius; r += 1) {
    for (let oy = -r; oy <= r; oy += 1) {
      for (let ox = -r; ox <= r; ox += 1) {
        if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) {
          continue;
        }
        const tx = cx + ox;
        const ty = cy + oy;
        const tile = world.getTile(tx, ty);
        if (tile !== 'sidewalk' && tile !== 'park' && tile !== 'grass') {
          continue;
        }
        if (!world.isWalkable(tx, ty) || world.isInteriorTile(tx, ty)) {
          continue;
        }
        const dx = tx - x;
        const dy = ty - y;
        const distSq = dx * dx + dy * dy;
        if (tile === 'sidewalk') {
          if (
            bestSidewalk === null ||
            distSq < bestSidewalk.distSq ||
            (distSq === bestSidewalk.distSq &&
              (ty < bestSidewalk.ty || (ty === bestSidewalk.ty && tx < bestSidewalk.tx)))
          ) {
            bestSidewalk = { tx, ty, distSq };
          }
        } else if (
          bestFallback === null ||
          distSq < bestFallback.distSq ||
          (distSq === bestFallback.distSq &&
            (ty < bestFallback.ty || (ty === bestFallback.ty && tx < bestFallback.tx)))
        ) {
          bestFallback = { tx, ty, distSq };
        }
      }
    }
    if (bestSidewalk !== null) {
      break;
    }
  }

  const chosen = bestSidewalk ?? bestFallback;
  if (!chosen) {
    return null;
  }
  const dx = chosen.tx - x;
  const dy = chosen.ty - y;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-6) {
    return { dirX: 0, dirY: 0, targetTile: { tx: chosen.tx, ty: chosen.ty } };
  }
  return {
    dirX: dx / len,
    dirY: dy / len,
    targetTile: { tx: chosen.tx, ty: chosen.ty },
  };
}

function clampToCurbEdgeMargin(
  world: WorldMap,
  crosswalkKeys: ReadonlySet<number>,
  x: number,
  y: number,
  vx: number,
  vy: number,
  allowCrosswalk: boolean,
): { x: number; y: number; vx: number; vy: number } {
  let rx = x;
  let ry = y;
  let rvx = vx;
  let rvy = vy;
  const tx = Math.round(rx);
  const ty = Math.round(ry);
  const CURB_LIMIT = 0.45;
  if (isForbiddenPedestrianTile(world, tx + 1, ty, crosswalkKeys, allowCrosswalk) && rx > tx + CURB_LIMIT) {
    rx = tx + CURB_LIMIT;
    if (rvx > 0) rvx = 0;
  }
  if (isForbiddenPedestrianTile(world, tx - 1, ty, crosswalkKeys, allowCrosswalk) && rx < tx - CURB_LIMIT) {
    rx = tx - CURB_LIMIT;
    if (rvx < 0) rvx = 0;
  }
  if (isForbiddenPedestrianTile(world, tx, ty + 1, crosswalkKeys, allowCrosswalk) && ry > ty + CURB_LIMIT) {
    ry = ty + CURB_LIMIT;
    if (rvy > 0) rvy = 0;
  }
  if (isForbiddenPedestrianTile(world, tx, ty - 1, crosswalkKeys, allowCrosswalk) && ry < ty - CURB_LIMIT) {
    ry = ty - CURB_LIMIT;
    if (rvy < 0) rvy = 0;
  }
  return { x: rx, y: ry, vx: rvx, vy: rvy };
}

function resolvePedestrianCollisionWithCurbGuard(
  world: WorldMap,
  crosswalkKeys: ReadonlySet<number>,
  prevX: number,
  prevY: number,
  nextX: number,
  nextY: number,
  vx: number,
  vy: number,
  allowCrosswalk: boolean,
): PersonCollisionResult {
  const col = resolvePersonWorldCollision(world, nextX, nextY, vx, vy);
  const prevTx = Math.round(prevX);
  const prevTy = Math.round(prevY);

  // If already on a forbidden tile (e.g., exiting combat or bumped onto asphalt), never trap on road
  if (isForbiddenPedestrianTile(world, prevTx, prevTy, crosswalkKeys, allowCrosswalk)) {
    return col;
  }

  const candTx = Math.round(col.x);
  const candTy = Math.round(col.y);
  if (!isForbiddenPedestrianTile(world, candTx, candTy, crosswalkKeys, allowCrosswalk)) {
    const clamped = clampToCurbEdgeMargin(
      world,
      crosswalkKeys,
      col.x,
      col.y,
      col.vx,
      col.vy,
      allowCrosswalk,
    );
    return {
      ...clamped,
      collided: col.collided,
      normalX: col.normalX,
      normalY: col.normalY,
    };
  }

  // Project onto safe sidewalk tangential slide along offending axis/axes
  const CURB_LIMIT = 0.45;
  const safeX = candTx !== prevTx ? prevTx + Math.sign(candTx - prevTx) * CURB_LIMIT : col.x;
  const safeY = candTy !== prevTy ? prevTy + Math.sign(candTy - prevTy) * CURB_LIMIT : col.y;

  const candidates: Array<{ cx: number; cy: number; cvx: number; cvy: number; distSq: number }> = [];
  if (!isForbiddenPedestrianTile(world, Math.round(col.x), Math.round(safeY), crosswalkKeys, allowCrosswalk)) {
    const dy = safeY - col.y;
    candidates.push({ cx: col.x, cy: safeY, cvx: col.vx, cvy: 0, distSq: dy * dy });
  }
  if (!isForbiddenPedestrianTile(world, Math.round(safeX), Math.round(col.y), crosswalkKeys, allowCrosswalk)) {
    const dx = safeX - col.x;
    candidates.push({ cx: safeX, cy: col.y, cvx: 0, cvy: col.vy, distSq: dx * dx });
  }
  candidates.push({
    cx: safeX,
    cy: safeY,
    cvx: 0,
    cvy: 0,
    distSq: (safeX - col.x) * (safeX - col.x) + (safeY - col.y) * (safeY - col.y) + 1e-4,
  });
  candidates.sort((a, b) => a.distSq - b.distSq);

  for (const c of candidates) {
    const re = resolvePersonWorldCollision(world, c.cx, c.cy, c.cvx, c.cvy);
    if (!isForbiddenPedestrianTile(world, Math.round(re.x), Math.round(re.y), crosswalkKeys, allowCrosswalk)) {
      const clamped = clampToCurbEdgeMargin(
        world,
        crosswalkKeys,
        re.x,
        re.y,
        re.vx,
        re.vy,
        allowCrosswalk,
      );
      return {
        ...clamped,
        collided: true,
        normalX: re.normalX,
        normalY: re.normalY,
      };
    }
  }

  return { x: prevX, y: prevY, vx: 0, vy: 0, collided: true, normalX: 0, normalY: 0 };
}

export interface CrosswalkSafetyResult {
  mustWait: boolean;
  reason: 'clear' | 'red_light' | 'oncoming_vehicle' | 'vehicle_in_crosswalk' | 'look_check';
  threatX?: number;
  threatY?: number;
}

/**
 * Pure deterministic curb-safety evaluator for pedestrians about to step from a curb onto a canonical crosswalk.
 * Checks orthogonal traffic-light phase, crosswalk occupancy (with deadlock cap), oncoming moving vehicles,
 * and a brief look-before-crossing glance on unsignalized crossings when cars are nearby.
 */
export function evaluateCrosswalkCrossingSafety(
  cw: CrosswalkZone,
  _npcX: number,
  _npcY: number,
  avoidance: NpcAvoidanceContext | undefined,
  crosswalkWaitSec: number,
): CrosswalkSafetyResult {
  // 1. Signalized intersection phase check (derived directly from tangent to guarantee anti-inversion)
  if (cw.signalAxis !== null && typeof avoidance?.elapsedMinutes === 'number') {
    const vehicleAxis: TrafficLightAxis =
      Math.abs(cw.tangentX) >= Math.abs(cw.tangentY) ? 'ew' : 'ns';
    const pedWalkAxis: TrafficLightAxis = vehicleAxis === 'ew' ? 'ns' : 'ew';
    if (getTrafficLightPhase(avoidance.elapsedMinutes, pedWalkAxis) !== 'green') {
      return { mustWait: true, reason: 'red_light' };
    }
  }

  // 2. Check player car and active traffic vehicles for crosswalk occupancy or oncoming corridor
  if (avoidance) {
    const trafficCars = avoidance.trafficCars;
    const totalCars = 1 + (trafficCars ? trafficCars.length : 0);
    let anyVehicleNearby = false;
    let nearestThreatX: number | undefined;
    let nearestThreatY: number | undefined;
    let nearestThreatDistSq = Infinity;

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

      const relX = carX - cw.centerX;
      const relY = carY - cw.centerY;
      const distSq = relX * relX + relY * relY;
      if (distSq <= 16 * 16) {
        anyVehicleNearby = true;
        if (distSq < nearestThreatDistSq) {
          nearestThreatDistSq = distSq;
          nearestThreatX = carX;
          nearestThreatY = carY;
        }
      }
      if (Math.abs(relX) > 13 || Math.abs(relY) > 13) {
        continue;
      }

      const absSpeed = Math.abs(carSpeed);

      // 2a. Crosswalk occupancy check (alongRoad = tangent length, acrossRoad = normal width)
      const alongRoad = relX * cw.tangentX + relY * cw.tangentY;
      const acrossRoad = relX * cw.normalX + relY * cw.normalY;
      if (
        Math.abs(alongRoad) <= cw.lengthTiles * 0.5 + 1.15 &&
        Math.abs(acrossRoad) <= cw.widthTiles * 0.5 + 0.55
      ) {
        if (absSpeed >= 0.35 || crosswalkWaitSec < 6.0) {
          return {
            mustWait: true,
            reason: 'vehicle_in_crosswalk',
            threatX: carX,
            threatY: carY,
          };
        }
      }

      // 2b. Approaching moving vehicle check along travel vector
      const vLen = Math.hypot(carVx, carVy);
      if (absSpeed >= 0.35 && vLen > 0.1) {
        const vxDir = carVx / vLen;
        const vyDir = carVy / vLen;
        const toCwX = cw.centerX - carX;
        const toCwY = cw.centerY - carY;
        const forwardDist = toCwX * vxDir + toCwY * vyDir;
        const lateralDist = Math.abs(-toCwX * vyDir + toCwY * vxDir);
        const brakingDist = Math.min(10.5, Math.max(2.6, (absSpeed * absSpeed) / 7.0 + 1.8));
        const ttaDist = Math.min(10.5, absSpeed * 2.1);
        const threatRange = Math.max(brakingDist, ttaDist);
        const corridorHalfWidth = cw.widthTiles * 0.5 + 0.6;
        if (
          lateralDist <= corridorHalfWidth &&
          forwardDist >= -1.1 &&
          forwardDist <= threatRange
        ) {
          return {
            mustWait: true,
            reason: 'oncoming_vehicle',
            threatX: carX,
            threatY: carY,
          };
        }
      }
    }

    // 3. Brief look-before-crossing glance on unsignalized mid-block crossings when cars are nearby
    if (cw.signalAxis === null && crosswalkWaitSec < 0.35 && anyVehicleNearby) {
      return {
        mustWait: true,
        reason: 'look_check',
        threatX: nearestThreatX,
        threatY: nearestThreatY,
      };
    }
  }

  return { mustWait: false, reason: 'clear' };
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
const ACTIVITY_PATH_MAX_EXPANDED = 2400;
const HOME_PATH_MAX_EXPANDED = 4500;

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
  | 'plaza_social'
  | 'waiting_crosswalk';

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
  /** Current simulation clock elapsedMinutes for deterministic crosswalk traffic light checks */
  elapsedMinutes?: number;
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
  crosswalkWaitSec: number;
  prevStepX: number;
  prevStepY: number;
  walkedThisStep: boolean;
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
  crosswalkByTile: Map<number, CrosswalkZone>;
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
    const crosswalkByTile = new Map<number, CrosswalkZone>();
    const canonicalCrosswalks = fixed.crosswalks ?? getCanonicalCrosswalks();
    for (const cw of canonicalCrosswalks) {
      for (const t of cw.tiles) {
        const k = numericCoordKey(t.tx, t.ty);
        crosswalkKeys.add(k);
        if (!crosswalkByTile.has(k)) {
          crosswalkByTile.set(k, cw);
        }
      }
    }
    for (const decal of fixed.decals) {
      if (decal.kind === 'zebra_crosswalk') {
        crosswalkKeys.add(numericCoordKey(decal.tx, decal.ty));
      }
    }

    this.poiIndex = {
      benchesByCity,
      shopsByCity,
      plazaLandmarksByCity,
      crosswalkKeys,
      crosswalkByTile,
    };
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
        crosswalkWaitSec: 0,
        prevStepX: wakeTile.tx,
        prevStepY: wakeTile.ty,
        walkedThisStep: false,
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
      npc.prevStepX = npc.x;
      npc.prevStepY = npc.y;
      npc.walkedThisStep = false;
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
          npc.crosswalkWaitSec = 0;
          const { poiIndex } = this.ensureWorldIndex(world);
          if (isNonCrosswalkRoadTile(world, npc.tileX, npc.tileY, poiIndex.crosswalkKeys)) {
            const escape = findNearestSidewalkDirection(world, npc.x, npc.y);
            if (escape) {
              npc.path = [escape.targetTile];
              npc.activity = 'walking';
              npc.idleRemainingSec = 0;
            } else {
              npc.idleRemainingSec = 0.2;
            }
          } else {
            npc.idleRemainingSec = 1.5;
          }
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
          npc.crosswalkWaitSec = 0;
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
              npc.crosswalkWaitSec = 0;
              npc.activity = 'walking';
              npc.pendingDest = {
                arrivalActivity: 'idle',
                durationSec: 2,
                goingHome: true,
              };
            } else {
              npc.path = [];
              npc.pendingDest = null;
              npc.crosswalkWaitSec = 0;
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

      // Calm-on-road safety net: never let a calm stationary NPC idle on non-crosswalk asphalt
      {
        const { poiIndex } = this.ensureWorldIndex(world);
        if (
          npc.combatState === 'calm' &&
          isNonCrosswalkRoadTile(world, npc.tileX, npc.tileY, poiIndex.crosswalkKeys)
        ) {
          const escape = findNearestSidewalkDirection(world, npc.x, npc.y);
          if (escape) {
            npc.path = [escape.targetTile];
            npc.activity = 'walking';
            npc.crosswalkWaitSec = 0;
            npc.idleRemainingSec = 0;
            this.advanceNpcMovement(
              world,
              npc,
              effectiveDt,
              1,
              outdoorPositions,
              avoidance,
            );
            continue;
          }
        }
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
        const path = this.computeSmoothNpcPath(world, npc, dest, ACTIVITY_PATH_MAX_EXPANDED);
        if (path.length > 0) {
          npc.path = path;
          npc.stuckTimerSec = 0;
          npc.crosswalkWaitSec = 0;
          npc.pendingDest = null;
          npc.activity = 'walking';
          continue;
        }
      }
      npc.idleRemainingSec = 4;
    }

    if (effectiveDt > 0) {
      this.resolveNpcOverlaps(world);
      const { poiIndex } = this.ensureWorldIndex(world);
      for (const npc of this.npcs.values()) {
        if (!npc.walkedThisStep || npc.activity !== 'walking' || npc.path.length === 0) {
          continue;
        }
        const netDist = Math.hypot(npc.x - npc.prevStepX, npc.y - npc.prevStepY);
        if (netDist < 0.02 * effectiveDt) {
          npc.stuckTimerSec += effectiveDt;
          // Break symmetric sidewalk crowd clumps around a shared intermediate waypoint (never while on road asphalt!)
          const curTileNpc = world.getTile(Math.round(npc.x), Math.round(npc.y));
          const curIsRoad = curTileNpc === 'road' || curTileNpc === 'bridge';
          if (!curIsRoad && npc.path.length > 1 && npc.stuckTimerSec >= 0.45) {
            const wp0 = npc.path[0]!;
            const wp1 = npc.path[1]!;
            const distWp0 = Math.hypot(wp0.tx - npc.x, wp0.ty - npc.y);
            const nextTile = world.getTile(wp1.tx, wp1.ty);
            const nextIsRoad = nextTile === 'road' || nextTile === 'bridge';
            if (
              distWp0 <= 0.60 &&
              (!nextIsRoad || (Math.round(npc.x) === wp0.tx && Math.round(npc.y) === wp0.ty))
            ) {
              npc.path.shift();
              npc.stuckTimerSec = 0;
              continue;
            }
          }
          if (npc.stuckTimerSec > 1.5 && pathBudget.used < pathBudget.limit) {
            pathBudget.used += 1;
            const finalGoal = npc.path[npc.path.length - 1]!;
            const allowRoadEmergency =
              npc.combatState === 'fleeing' || npc.combatState === 'fighting';
            const canStep = (fx: number, fy: number, nx: number, ny: number) =>
              world.canStepBetween(fx, fy, nx, ny);
            const stepCost = (fx: number, fy: number, nx: number, ny: number) =>
              getNpcStepCost(world, fx, fy, nx, ny, poiIndex.crosswalkKeys, allowRoadEmergency);
            let startTile: TileCoord = { tx: npc.tileX, ty: npc.tileY };
            if (!world.isWalkable(startTile.tx, startTile.ty)) {
              const cands: TileCoord[] = [
                { tx: Math.floor(npc.x), ty: Math.floor(npc.y) },
                { tx: Math.ceil(npc.x), ty: Math.floor(npc.y) },
                { tx: Math.floor(npc.x), ty: Math.ceil(npc.y) },
                { tx: Math.ceil(npc.x), ty: Math.ceil(npc.y) },
              ];
              const safeNonRoad = cands.find(
                (c) =>
                  world.isWalkable(c.tx, c.ty) &&
                  !isNonCrosswalkRoadTile(world, c.tx, c.ty, poiIndex.crosswalkKeys),
              );
              const valid = safeNonRoad ?? cands.find((c) => world.isWalkable(c.tx, c.ty));
              if (valid) startTile = valid;
            }
            const replannedRaw = findPath(
              canStep,
              startTile,
              finalGoal,
              npc.pendingDest?.goingHome ? HOME_PATH_MAX_EXPANDED : ACTIVITY_PATH_MAX_EXPANDED,
              stepCost,
            );
            npc.path = replannedRaw;
            npc.stuckTimerSec = 0;
          }
        } else {
          npc.stuckTimerSec = 0;
        }
      }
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

    const { poiIndex } = this.ensureWorldIndex(world);
    const crosswalkKeys = poiIndex.crosswalkKeys;

    const applySafeOverlapPush = (
      target: InternalNpc,
      dxPush: number,
      dyPush: number,
    ): boolean => {
      const prevX = target.x;
      const prevY = target.y;
      const curTile = world.getTile(Math.round(prevX), Math.round(prevY));
      const alreadyOnRoad = curTile === 'road' || curTile === 'bridge';
      const allowCrosswalk =
        alreadyOnRoad && target.activity === 'walking' && target.combatState === 'calm';
      const wasForbidden = isForbiddenPedestrianTile(
        world,
        Math.round(prevX),
        Math.round(prevY),
        crosswalkKeys,
        allowCrosswalk,
      );
      if (wasForbidden) {
        const col = resolvePersonWorldCollision(world, prevX + dxPush, prevY + dyPush, 0, 0);
        target.x = col.x;
        target.y = col.y;
        target.tileX = Math.round(target.x);
        target.tileY = Math.round(target.y);
        return Math.hypot(target.x - prevX, target.y - prevY) > 1e-4;
      }
      const res = resolvePedestrianCollisionWithCurbGuard(
        world,
        crosswalkKeys,
        prevX,
        prevY,
        prevX + dxPush,
        prevY + dyPush,
        0,
        0,
        allowCrosswalk,
      );
      if (
        target.activity === 'plaza_social' &&
        world.getTile(Math.round(res.x), Math.round(res.y)) !== 'park'
      ) {
        return false;
      }
      target.x = res.x;
      target.y = res.y;
      target.tileX = Math.round(target.x);
      target.tileY = Math.round(target.y);
      return Math.hypot(target.x - prevX, target.y - prevY) > 1e-4;
    };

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

        const movedA = pushA > 0 ? applySafeOverlapPush(a, -nx * pushA, -ny * pushA) : false;
        const movedB = pushB > 0 ? applySafeOverlapPush(b, nx * pushB, ny * pushB) : false;

        // If one partner was curb-blocked, let the unanchored sidewalk-free partner absorb extra separation
        if (pushA > 0 && !movedA && !bAnchored) {
          const extra = Math.min(NPC_HARD_SEP_MAX_PUSH - pushB, pushA);
          if (extra > 0.01) {
            applySafeOverlapPush(b, nx * extra, ny * extra);
          }
        } else if (pushB > 0 && !movedB && !aAnchored) {
          const extra = Math.min(NPC_HARD_SEP_MAX_PUSH - pushA, pushB);
          if (extra > 0.01) {
            applySafeOverlapPush(a, -nx * extra, -ny * extra);
          }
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

  private smoothNpcPathRespectingCrosswalks(
    world: WorldMap,
    startX: number,
    startY: number,
    raw: ReadonlyArray<TileCoord>,
    dest: TileCoord,
    poiIndex: CityPoiIndex,
    allowRoadEmergency: boolean,
  ): TileCoord[] {
    if (raw.length === 0) {
      return [];
    }
    const canStep = (fx: number, fy: number, nx: number, ny: number) =>
      world.canStepBetween(fx, fy, nx, ny);
    const isWalkable = (tx: number, ty: number) => world.isWalkable(tx, ty);
    const isSmoothableTile = (tx: number, ty: number) =>
      getNpcStepCost(world, tx, ty, tx, ty, poiIndex.crosswalkKeys, allowRoadEmergency) <= 1.5;

    const isCwTile = (t: TileCoord): boolean =>
      poiIndex.crosswalkKeys.has(numericCoordKey(t.tx, t.ty));
    const isInterior = (t: TileCoord): boolean => world.isInteriorTile(t.tx, t.ty);

    // Split raw path at every sidewalk <-> crosswalk AND interior <-> outdoor doorway boundary
    // so string-pulling NEVER skips curb anchors or clips doorframe walls
    const out: TileCoord[] = [];
    let segStartX = startX;
    let segStartY = startY;
    let segTiles: TileCoord[] = [];
    const startCoord = { tx: Math.round(startX), ty: Math.round(startY) };
    let prevInCw = isCwTile(startCoord);
    let prevInInterior = isInterior(startCoord);

    const flushSegment = (exactEnd?: TileCoord): void => {
      if (segTiles.length === 0) return;
      const smoothed = smoothPath(
        canStep,
        isWalkable,
        segStartX,
        segStartY,
        segTiles,
        exactEnd,
        isSmoothableTile,
      );
      for (const wp of smoothed) {
        const last = out[out.length - 1];
        if (!last || last.tx !== wp.tx || last.ty !== wp.ty) {
          out.push(wp);
        }
      }
      const endPt = smoothed[smoothed.length - 1] ?? segTiles[segTiles.length - 1]!;
      segStartX = endPt.tx;
      segStartY = endPt.ty;
      segTiles = [];
    };

    for (let i = 0; i < raw.length; i += 1) {
      const curr = raw[i]!;
      const currInCw = isCwTile(curr);
      const currInInterior = isInterior(curr);
      if (i > 0 && currInCw !== prevInCw) {
        if (!prevInCw && currInCw) {
          // Entering crosswalk: close sidewalk segment at curb entry anchor (prev), then open crosswalk segment
          flushSegment();
          segTiles.push(curr);
        } else {
          // Exiting crosswalk: include far curb exit anchor (curr) at end of crosswalk segment, then open far-sidewalk segment
          segTiles.push(curr);
          flushSegment();
        }
      } else if (i > 0 && currInInterior !== prevInInterior) {
        // Crossing doorway threshold: anchor both sides squarely through the door tile
        flushSegment();
        segTiles.push(curr);
        flushSegment();
      } else {
        segTiles.push(curr);
      }
      prevInCw = currInCw;
      prevInInterior = currInInterior;
    }

    flushSegment(dest);
    return out;
  }

  private computeSmoothNpcPath(
    world: WorldMap,
    npc: InternalNpc,
    dest: TileCoord,
    maxExpanded?: number,
  ): TileCoord[] {
    const { poiIndex } = this.ensureWorldIndex(world);
    const allowRoadEmergency = npc.combatState === 'fleeing' || npc.combatState === 'fighting';
    const canStep = (fx: number, fy: number, nx: number, ny: number) =>
      world.canStepBetween(fx, fy, nx, ny);
    const stepCost = (fx: number, fy: number, nx: number, ny: number) =>
      getNpcStepCost(world, fx, fy, nx, ny, poiIndex.crosswalkKeys, allowRoadEmergency);
    const raw = findPath(canStep, { tx: npc.tileX, ty: npc.tileY }, dest, maxExpanded, stepCost);
    if (raw.length === 0) {
      return [];
    }
    return this.smoothNpcPathRespectingCrosswalks(
      world,
      npc.x,
      npc.y,
      raw,
      dest,
      poiIndex,
      allowRoadEmergency,
    );
  }

  private computeLocalAvoidance(
    world: WorldMap,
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
    const { poiIndex } = this.ensureWorldIndex(world);
    const crosswalkKeys = poiIndex.crosswalkKeys;
    const curTx = Math.round(npc.x);
    const curTy = Math.round(npc.y);
    const curTile = world.getTile(curTx, curTy);
    const curOnRoadOrBridge = curTile === 'road' || curTile === 'bridge';
    const curCrosswalk = curOnRoadOrBridge
      ? poiIndex.crosswalkByTile.get(numericCoordKey(curTx, curTy)) ?? null
      : null;
    const curOnNonCrosswalkRoad =
      curOnRoadOrBridge && !crosswalkKeys.has(numericCoordKey(curTx, curTy));

    let avoidVx = 0;
    let avoidVy = 0;
    let isEvadingCar = false;
    let lookTargetAngle: number | undefined;
    let alertFacingAngle: number | undefined;

    // Fade out pedestrian separation near final destination and soften on crosswalk asphalt so crossing groups clear briskly
    let sepScale = isWalking ? (curOnRoadOrBridge ? 0.35 : 1) : 0;
    if (isWalking && npc.path.length === 1) {
      const finalWp = npc.path[0]!;
      const distFinal = Math.hypot(finalWp.tx - npc.x, finalWp.ty - npc.y);
      if (distFinal < 0.8) {
        sepScale = 0;
      }
    }

    // 1. Deterministic O(N) spatial-hashed NPC-NPC Separation (queryNpcSeparation kept pure/unchanged)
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

        if (!curOnRoadOrBridge) {
          // Sidewalk/park/grass pedestrian: passing road cars only earn a glance; only evade if car mounts curb (<0.95)
          if (distToSegSq < 2.4 * 2.4) {
            lookTargetAngle = Math.atan2(carY - npc.y, carX - npc.x);
          }
          if (distToSegSq < 0.95 * 0.95 && canDisplace) {
            const awayLen = distToCar > 1e-4 ? distToCar : 1;
            avoidVx = (relX / awayLen) * 2.8;
            avoidVy = (relY / awayLen) * 2.8;
            isEvadingCar = true;
            lookTargetAngle = Math.atan2(carY - npc.y, carX - npc.x);
            break;
          }
          continue;
        }

        if (distToSegSq < 1.6 * 1.6 && canDisplace) {
          if (curOnNonCrosswalkRoad) {
            // Never push across into opposite lane: steer directly toward nearest sidewalk!
            const toSidewalk = findNearestSidewalkDirection(world, npc.x, npc.y);
            if (toSidewalk) {
              avoidVx = toSidewalk.dirX * 3.1;
              avoidVy = toSidewalk.dirY * 3.1;
            } else {
              const awayLen = distToCar > 1e-4 ? distToCar : 1;
              avoidVx = (relX / awayLen) * 2.8;
              avoidVy = (relY / awayLen) * 2.8;
            }
          } else if (curCrosswalk) {
            // On crosswalk: finish briskly along crosswalk normal toward destination/nearer curb, never sideways onto asphalt
            let sign = 1;
            if (npc.path.length > 0) {
              const wp = npc.path[0]!;
              const dotWp = (wp.tx - npc.x) * curCrosswalk.normalX + (wp.ty - npc.y) * curCrosswalk.normalY;
              sign = dotWp >= 0 ? 1 : -1;
            } else {
              const across = (npc.x - curCrosswalk.centerX) * curCrosswalk.normalX +
                (npc.y - curCrosswalk.centerY) * curCrosswalk.normalY;
              sign = across >= 0 ? 1 : -1;
            }
            avoidVx = curCrosswalk.normalX * sign * 3.0;
            avoidVy = curCrosswalk.normalY * sign * 3.0;
          } else {
            const toSidewalk = findNearestSidewalkDirection(world, npc.x, npc.y);
            if (toSidewalk) {
              avoidVx = toSidewalk.dirX * 3.1;
              avoidVy = toSidewalk.dirY * 3.1;
            }
          }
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

    // 5. Sidewalk-clamp avoidance vector so separation / player yielding / OBB pushout NEVER pushes off curb onto road
    if (!curOnNonCrosswalkRoad && npc.combatState === 'calm') {
      const allowCrosswalk = isWalking && npc.activity !== 'waiting_crosswalk';
      if (avoidVx > 0 && isForbiddenPedestrianTile(world, Math.round(npc.x + 0.55), curTy, crosswalkKeys, allowCrosswalk)) {
        avoidVx = 0;
      } else if (avoidVx < 0 && isForbiddenPedestrianTile(world, Math.round(npc.x - 0.55), curTy, crosswalkKeys, allowCrosswalk)) {
        avoidVx = 0;
      }
      if (avoidVy > 0 && isForbiddenPedestrianTile(world, curTx, Math.round(npc.y + 0.55), crosswalkKeys, allowCrosswalk)) {
        avoidVy = 0;
      } else if (avoidVy < 0 && isForbiddenPedestrianTile(world, curTx, Math.round(npc.y - 0.55), crosswalkKeys, allowCrosswalk)) {
        avoidVy = 0;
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
    const { poiIndex } = this.ensureWorldIndex(world);
    const { avoidVx, avoidVy, isEvadingCar, lookTargetAngle, alertFacingAngle } =
      this.computeLocalAvoidance(world, npc, [], avoidance, false);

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
    let subPrevX = npc.x;
    let subPrevY = npc.y;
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
        resolveCollision: (nx, ny, vx, vy) => {
          const out =
            npc.combatState === 'calm'
              ? resolvePedestrianCollisionWithCurbGuard(
                  world,
                  poiIndex.crosswalkKeys,
                  subPrevX,
                  subPrevY,
                  nx,
                  ny,
                  vx,
                  vy,
                  false,
                )
              : resolvePersonWorldCollision(world, nx, ny, vx, vy);
          subPrevX = out.x;
          subPrevY = out.y;
          return out;
        },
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
  ): void {
    const { poiIndex } = this.ensureWorldIndex(world);
    const curTx = Math.round(npc.x);
    const curTy = Math.round(npc.y);
    const curTile = world.getTile(curTx, curTy);
    const onRoadOrBridge = curTile === 'road' || curTile === 'bridge';

    // Brisk crosswalk clearing: pedestrians cross roadway lanes cleanly and step faster if signal flips off green
    let effectiveSpeedMult = speedMultiplier;
    if (onRoadOrBridge) {
      effectiveSpeedMult = Math.max(effectiveSpeedMult, 1.3);
      if (typeof avoidance?.elapsedMinutes === 'number') {
        const curCw = poiIndex.crosswalkByTile.get(numericCoordKey(curTx, curTy));
        if (curCw && curCw.signalAxis !== null) {
          const vehicleAxis: TrafficLightAxis =
            Math.abs(curCw.tangentX) >= Math.abs(curCw.tangentY) ? 'ew' : 'ns';
          const pedWalkAxis: TrafficLightAxis = vehicleAxis === 'ew' ? 'ns' : 'ew';
          if (getTrafficLightPhase(avoidance.elapsedMinutes, pedWalkAxis) !== 'green') {
            effectiveSpeedMult = Math.max(effectiveSpeedMult, 1.45);
          }
        }
      }
    }

    const baseSpeed = NPC_WALK_TILES_PER_REAL_SECOND * effectiveSpeedMult;
    let intendsCrosswalkEntry = false;

    // Curb waiting & look-before-crossing (ONLY while still on sidewalk/non-road, NEVER mid-crosswalk!)
    if (npc.combatState === 'calm' && !onRoadOrBridge && npc.path.length > 0) {
      const nextWp = npc.path[0]!;
      const dxWp = nextWp.tx - npc.x;
      const dyWp = nextWp.ty - npc.y;
      const distWp = Math.hypot(dxWp, dyWp);
      if (distWp > 1e-4) {
        const ux = dxWp / distWp;
        const uy = dyWp / distWp;
        const probeNear = Math.min(distWp, Math.max(0.55, baseSpeed * Math.min(effectiveDt, 0.25) + 0.35));
        let probeTx = Math.round(npc.x + ux * probeNear);
        let probeTy = Math.round(npc.y + uy * probeNear);
        if (probeTx === curTx && probeTy === curTy && distWp >= 0.9) {
          const probeFar = Math.min(distWp, 1.05);
          probeTx = Math.round(npc.x + ux * probeFar);
          probeTy = Math.round(npc.y + uy * probeFar);
        }
        let targetCw: CrosswalkZone | undefined;
        if (probeTx !== curTx || probeTy !== curTy) {
          const probeTile = world.getTile(probeTx, probeTy);
          if (probeTile === 'road' || probeTile === 'bridge') {
            targetCw = poiIndex.crosswalkByTile.get(numericCoordKey(probeTx, probeTy));
          }
        }
        if (!targetCw && distWp <= 1.25) {
          const wpTile = world.getTile(nextWp.tx, nextWp.ty);
          if (wpTile === 'road' || wpTile === 'bridge') {
            targetCw = poiIndex.crosswalkByTile.get(numericCoordKey(nextWp.tx, nextWp.ty));
          }
        }

        if (targetCw) {
          intendsCrosswalkEntry = true;
          const safety = evaluateCrosswalkCrossingSafety(
            targetCw,
            npc.x,
            npc.y,
            avoidance,
            npc.crosswalkWaitSec,
          );
          if (safety.mustWait) {
            npc.activity = 'waiting_crosswalk';
            npc.crosswalkWaitSec += effectiveDt;
            const crossFacingAngle = Math.atan2(uy, ux);
            const lookTargetAngle =
              safety.threatX !== undefined && safety.threatY !== undefined
                ? Math.atan2(safety.threatY - npc.y, safety.threatX - npc.x)
                : crossFacingAngle +
                  Math.sin(npc.crosswalkWaitSec * 2.2 + (npc.censusIndex % 7) * 0.9) * 0.72;
            let subPrevX = npc.x;
            let subPrevY = npc.y;
            const waitRes = stepPersonLocomotion(
              {
                x: npc.x,
                y: npc.y,
                state: npc.locomotion,
                desiredVx: 0,
                desiredVy: 0,
                accel: NPC_ACCEL,
                decel: NPC_DECEL * 1.4,
                maxTurnRate: NPC_MAX_TURN_RATE,
                maxSubstep: effectiveDt > 0.1 ? 0.125 : 1 / 30,
                desiredFacingAngle: crossFacingAngle,
                lookTargetAngle,
                resolveCollision: (nx, ny, vx, vy) => {
                  const out = resolvePedestrianCollisionWithCurbGuard(
                    world,
                    poiIndex.crosswalkKeys,
                    subPrevX,
                    subPrevY,
                    nx,
                    ny,
                    vx,
                    vy,
                    false,
                  );
                  subPrevX = out.x;
                  subPrevY = out.y;
                  return out;
                },
              },
              effectiveDt,
            );
            npc.x = waitRes.x;
            npc.y = waitRes.y;
            npc.tileX = Math.round(npc.x);
            npc.tileY = Math.round(npc.y);
            npc.locomotion = waitRes.state;
            npc.facingDir = vectorToFacingDirection(
              Math.cos(waitRes.state.facingAngle),
              Math.sin(waitRes.state.facingAngle),
            );
            // Preserve npc.path and do NOT increment stuckTimerSec while lawfully waiting at curb!
            return;
          }
          if (npc.activity === 'waiting_crosswalk') {
            npc.activity = 'walking';
            npc.crosswalkWaitSec = 0;
            npc.stuckTimerSec = 0;
          }
        } else if (npc.activity === 'waiting_crosswalk') {
          npc.activity = 'walking';
          npc.crosswalkWaitSec = 0;
        }
      }
    } else if (npc.activity === 'waiting_crosswalk') {
      npc.activity = 'walking';
      npc.crosswalkWaitSec = 0;
    }

    const { avoidVx, avoidVy, isEvadingCar, lookTargetAngle } = this.computeLocalAvoidance(
      world,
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

    let subPrevX = npc.x;
    let subPrevY = npc.y;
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
        resolveCollision: (nx, ny, vx, vy) => {
          const allowCrosswalkMove = onRoadOrBridge || intendsCrosswalkEntry;
          const out =
            npc.combatState === 'calm'
              ? resolvePedestrianCollisionWithCurbGuard(
                  world,
                  poiIndex.crosswalkKeys,
                  subPrevX,
                  subPrevY,
                  nx,
                  ny,
                  vx,
                  vy,
                  allowCrosswalkMove,
                )
              : resolvePersonWorldCollision(world, nx, ny, vx, vy);
          subPrevX = out.x;
          subPrevY = out.y;
          return out;
        },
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

    // Defer stuck measurement until after resolveNpcOverlaps so overlap pushback cannot hide deadlocked clumps
    if (npc.path.length > 0 && !isEvadingCar && npc.activity === 'walking') {
      npc.walkedThisStep = true;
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
      const prefTile = world.getTile(preferred.tx, preferred.ty);
      if (
        prefTile !== 'road' &&
        prefTile !== 'bridge' &&
        world.isWalkable(preferred.tx, preferred.ty) &&
        !world.isInteriorTile(preferred.tx, preferred.ty)
      ) {
        chosen = preferred;
      } else {
        for (const [ox, oy] of fallbackDirs) {
          const tx = prop.tx + ox;
          const ty = prop.ty + oy;
          const fbTile = world.getTile(tx, ty);
          if (
            fbTile !== 'road' &&
            fbTile !== 'bridge' &&
            world.isWalkable(tx, ty) &&
            !world.isInteriorTile(tx, ty)
          ) {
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
      const doorTileKind = world.getTile(tx, ty);
      if (
        doorTileKind === 'road' ||
        doorTileKind === 'bridge' ||
        !world.isWalkable(tx, ty) ||
        world.isInteriorTile(tx, ty)
      ) {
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
      npc.crosswalkWaitSec = 0;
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
