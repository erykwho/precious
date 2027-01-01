import type { CityPopulationSummary, GaitState, LocomotionState } from '../entities/types.js';
import type { InjuryKind } from '../health/injuries.js';
import { findPath, smoothPath } from '../pathfinding/astar.js';
import { numericCoordKey } from '../pathfinding/minHeap.js';
import {
  type PersonCollisionOptions,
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
import { WeatherKind, WeatherState } from '../weather/weatherSystem.js';
import { WorldMap } from '../world/chunkGenerator.js';
import type { CrosswalkZone } from '../world/crosswalks.js';
import { getCanonicalCrosswalks, getCityAtTile } from '../world/fixedWorld.js';
import {
  InteriorStation,
  NpcActivity,
  NpcBuildingRole,
  NpcCarriedProp,
  getBuildingStationCatalog,
} from '../world/interiorStations.js';
import { getTrafficLightPhase } from '../world/streetscape.js';
import {
  BuildingFootprint,
  BuildingKind,
  CardinalFacing,
  CityId,
  EdgeSide,
  RoomKind,
  StreetProp,
  StreetPropKind,
  TileCoord,
  TrafficLightAxis,
  edgeKey,
  getEdgeKeyBetween,
  isInteriorFloorTile,
  isResidentialBuildingKind,
  roomKey,
} from '../world/types.js';
import { NpcAppearance, NpcPersona, NpcProfile } from './personas.js';
import type { RelationshipTier } from './relationships.js';
import {
  CityPopulationCensus,
  ResidentRecord,
  buildCityPopulationCensus,
} from './population.js';
import {
  MacroScheduleIndex,
  buildMacroScheduleIndex,
  evaluateResidentMacroSchedule,
  isShiftActiveAtHour,
  isVenueOpenAtHour,
  normalizeHourOfDay,
} from './schedule.js';
import {
  SocialConversationGroup,
  areNpcsFriends,
  buildSocialCircleSlots,
  findNearestSafeSocialAnchor,
  isSafeOutdoorSocialAnchor,
} from './socialGroups.js';

export type { NpcActivity, NpcBuildingRole, NpcCarriedProp };

/** Calm, realistic strolling speed (tiles per real second at 1x) */
export const NPC_WALK_TILES_PER_REAL_SECOND = 1.05;
export const NPC_RAIN_HURRY_MULTIPLIER = 1.25;
export const NPC_STORM_HURRY_MULTIPLIER = 1.45;

export const MAX_ACTIVE_NPCS = 34;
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
  collisionOptions?: PersonCollisionOptions,
): PersonCollisionResult {
  const col = resolvePersonWorldCollision(world, nextX, nextY, vx, vy, collisionOptions);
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
    const re = resolvePersonWorldCollision(world, c.cx, c.cy, c.cvx, c.cvy, collisionOptions);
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
  positions: ReadonlyArray<{ id: string; x: number; y: number; buildingId?: string | null }>,
  grid: ReadonlyMap<number, ReadonlyArray<number>>,
  candidateScratch: number[],
  npcBuildingId?: string | null,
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
  const filterBySpace = npcBuildingId !== undefined;
  const targetSpace = npcBuildingId ?? null;
  for (let ci = 0; ci < candidateScratch.length; ci += 1) {
    const other = positions[candidateScratch[ci]!]!;
    if (other.id === npcId) {
      continue;
    }
    if (filterBySpace && (other.buildingId ?? null) !== targetSpace) {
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
  'work_building',
  'cafe',
  'bakery',
  'bookstore',
  'clinic',
  'civic_hall',
  'office_plaza',
  'gas_station',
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
    keywords: ['frentist', 'mecân', 'motorist', 'posto', 'combust', 'entreg', 'logíst', 'taxist', 'caminh'],
    kinds: ['gas_station'],
  },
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
  /** Current simulation day (1-indexed) for Living City macro-schedule evaluation */
  day?: number;
  /** Optional NPC door auto-open hook (transient auto-close managed by GameEngine) */
  onAutoOpenDoor?: (eKey: string, tx: number, ty: number, side: EdgeSide) => void;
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

export interface HouseResidentKnockInfo {
  residentId: string;
  name: string;
  occupation: string;
  isHome: boolean;
  isSleeping: boolean;
  activity: NpcActivity;
}

export interface HouseResidentsStatus {
  buildingId: string;
  buildingName: string;
  residents: HouseResidentKnockInfo[];
  anyHome: boolean;
  anyAwakeHome: boolean;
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
  speedTilesPerSec: number;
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
  buildingId: string | null;
  roomKind: RoomKind | null;
  roleInBuilding: NpcBuildingRole | null;
  carriedProp: NpcCarriedProp;
  conversingPartnerId?: string;
  /** Bench or chair facing when seated (for seated pose rendering in apps/web) */
  seatFacing?: CardinalFacing;
  /** Optional target label (bench/shop/plaza/building name) */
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
  arrivalActivity: NpcActivity;
  facingDir?: FacingDirection;
  targetFacingAngle?: number;
  seatFacing?: CardinalFacing;
  targetLabel?: string;
  durationSec: number;
  goingHome?: boolean;
  targetBuildingId?: string | null;
  targetRoomKind?: RoomKind | null;
  targetRole?: NpcBuildingRole | null;
  targetCarriedProp?: NpcCarriedProp;
  stationPropId?: string | null;
  isCityVenueStaff?: boolean;
}

interface PreTalkSavedState {
  activity: NpcActivity;
  activityTarget?: string;
  seatFacing?: CardinalFacing;
  targetFacingAngle?: number;
  facingAngle: number;
  buildingId: string | null;
  roomKind: RoomKind | null;
  roleInBuilding: NpcBuildingRole | null;
  carriedProp: NpcCarriedProp;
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
  buildingId: string | null;
  roomKind: RoomKind | null;
  roleInBuilding: NpcBuildingRole | null;
  carriedProp: NpcCarriedProp;
  stationPropId: string | null;
  isCityVenueStaff: boolean;
  conversingGroupId: string | null;
  conversingPartnerId?: string;
  socialCooldownSec: number;
  socialGreetCooldownSec: number;
  scheduleReevalTimerSec: number;
  preTalkState?: PreTalkSavedState;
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
  crosswalkCurbKeys: Set<number>;
  buildingDoorKeys: Set<number>;
}

interface PathfindBudget {
  used: number;
  limit: number;
}

export interface SyncNearbyResidentsOptions {
  day?: number;
  weather?: WeatherState;
  rehydrateForTimeJump?: boolean;
}

const ANCHORED_NPC_ACTIVITIES = new Set<NpcActivity>([
  'talking',
  'sitting',
  'visiting_shop',
  'working_counter',
  'working_desk',
  'cooking',
  'sitting_table',
  'sleeping',
  'browsing_shop',
  'conversing_npc',
  'home_routine',
]);

export class NpcManager {
  private readonly seedHash: number;
  private readonly npcs = new Map<string, InternalNpc>();
  private readonly outdoorPositionsScratch: Array<{ x: number; y: number }> = [];
  private readonly stepOutdoorPositionsScratch: Array<{
    id: string;
    x: number;
    y: number;
    buildingId?: string | null;
  }> = [];
  private readonly sepOutdoorNpcsScratch: InternalNpc[] = [];
  private readonly sepGrid = new Map<number, number[]>();
  private readonly sepBucketPool: number[][] = [];
  private readonly sepCandidateIndicesScratch: number[] = [];
  private readonly socialGroups = new Map<string, SocialConversationGroup>();
  private census: CityPopulationCensus | null = null;
  private poiIndex: CityPoiIndex | null = null;
  private macroIndex: MacroScheduleIndex | null = null;
  private lastStepPathfinds = 0;
  private lastPlayerTx = 6;
  private lastPlayerTy = 9;
  private lastSyncedHalfHourSlot: number | null = null;
  private lastSyncedWeatherKind: WeatherKind | null = null;
  private lastSyncedIsNight: boolean | null = null;
  private socialGroupCounter = 0;
  private socialScanTimerSec = 0;
  private pendingCombatHits: NpcCombatHitEvent[] = [];

  constructor(seed: string) {
    this.seedHash = hashSeed(seed);
  }

  private ensureWorldIndex(world: WorldMap): {
    census: CityPopulationCensus;
    poiIndex: CityPoiIndex;
    macroIndex: MacroScheduleIndex;
  } {
    if (this.census && this.poiIndex && this.macroIndex) {
      return { census: this.census, poiIndex: this.poiIndex, macroIndex: this.macroIndex };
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

    const buildingDoorKeys = new Set<number>();
    for (const b of fixed.buildings) {
      buildingDoorKeys.add(numericCoordKey(b.doorTile.tx, b.doorTile.ty));
      if (SHOP_BUILDING_KINDS.has(b.kind)) {
        const cityId: CityId = b.cityId ?? getCityAtTile(b.doorTile.tx, b.doorTile.ty).id;
        shopsByCity[cityId].push(b);
      }
    }

    const crosswalkKeys = new Set<number>();
    const crosswalkByTile = new Map<number, CrosswalkZone>();
    const crosswalkCurbKeys = new Set<number>();
    const canonicalCrosswalks = fixed.crosswalks ?? getCanonicalCrosswalks();
    for (const cw of canonicalCrosswalks) {
      for (const t of cw.tiles) {
        const k = numericCoordKey(t.tx, t.ty);
        crosswalkKeys.add(k);
        if (!crosswalkByTile.has(k)) {
          crosswalkByTile.set(k, cw);
        }
      }
      for (const curb of cw.curbTiles) {
        crosswalkCurbKeys.add(numericCoordKey(curb.tx, curb.ty));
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
      crosswalkCurbKeys,
      buildingDoorKeys,
    };
    this.macroIndex = buildMacroScheduleIndex(world, this.census, this.seedHash);
    return { census: this.census, poiIndex: this.poiIndex, macroIndex: this.macroIndex };
  }

  public getMacroScheduleIndex(world: WorldMap): MacroScheduleIndex {
    return this.ensureWorldIndex(world).macroIndex;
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

  private detachFromSocialGroup(npcId: string, resetActivity = false): void {
    const npc = this.npcs.get(npcId);
    const groupId = npc?.conversingGroupId ?? null;
    if (!groupId) {
      if (npc) {
        npc.conversingPartnerId = undefined;
      }
      return;
    }
    const group = this.socialGroups.get(groupId);
    if (npc) {
      npc.conversingGroupId = null;
      npc.conversingPartnerId = undefined;
      if (resetActivity && npc.activity === 'conversing_npc') {
        npc.activity = 'idle';
        npc.idleRemainingSec = 2.0;
        npc.socialCooldownSec = 10;
      }
    }
    if (!group) {
      return;
    }
    group.memberIds = group.memberIds.filter((id) => id !== npcId);
    delete group.memberTimers[npcId];
    if (group.memberIds.length < 2) {
      for (const remId of group.memberIds) {
        const rem = this.npcs.get(remId);
        if (rem) {
          rem.conversingGroupId = null;
          rem.conversingPartnerId = undefined;
          if (rem.activity === 'conversing_npc') {
            rem.activity = 'idle';
            rem.idleRemainingSec = 1.8;
            rem.socialCooldownSec = 10;
          }
        }
      }
      this.socialGroups.delete(groupId);
    } else {
      group.activeSpeakerIndex = group.activeSpeakerIndex % group.memberIds.length;
      const speakerId = group.memberIds[group.activeSpeakerIndex]!;
      for (const mId of group.memberIds) {
        const m = this.npcs.get(mId);
        if (m) {
          m.conversingPartnerId =
            mId === speakerId
              ? group.memberIds[(group.activeSpeakerIndex + 1) % group.memberIds.length]
              : speakerId;
        }
      }
    }
  }

  private updateNpcSpaceState(world: WorldMap, npc: InternalNpc): void {
    const inside =
      world.isInteriorTile(npc.tileX, npc.tileY) &&
      isInteriorFloorTile(world.getTile(npc.tileX, npc.tileY));
    if (inside) {
      const b = world.getBuildingAt(npc.tileX, npc.tileY);
      npc.buildingId = b ? b.id : null;
      npc.roomKind = b ? world.getRoomAt(npc.tileX, npc.tileY) : null;
      if (!b) {
        npc.roleInBuilding = null;
      } else if (npc.roleInBuilding === null) {
        npc.roleInBuilding = b.id === npc.homeBuildingId ? 'resident' : 'customer';
      }
    } else {
      npc.buildingId = null;
      npc.roomKind = null;
      npc.roleInBuilding = null;
      npc.stationPropId = null;
    }
  }

  private pickUnoccupiedInteriorTile(
    world: WorldMap,
    buildingId: string,
    preferred: TileCoord,
    occupiedTiles: Set<string>,
    playerTx: number,
    playerTy: number,
  ): TileCoord {
    const prefKey = `${preferred.tx},${preferred.ty}`;
    if (
      !(preferred.tx === playerTx && preferred.ty === playerTy) &&
      !occupiedTiles.has(prefKey) &&
      world.isWalkable(preferred.tx, preferred.ty) &&
      world.isInteriorTile(preferred.tx, preferred.ty)
    ) {
      occupiedTiles.add(prefKey);
      return { tx: preferred.tx, ty: preferred.ty };
    }
    const catalog = getBuildingStationCatalog(world, buildingId);
    if (catalog) {
      for (const tile of catalog.reachableInteriorTiles) {
        if (
          tile.tx === catalog.entryInteriorTile.tx &&
          tile.ty === catalog.entryInteriorTile.ty
        ) {
          continue;
        }
        if (tile.tx === playerTx && tile.ty === playerTy) {
          continue;
        }
        const k = `${tile.tx},${tile.ty}`;
        if (!occupiedTiles.has(k)) {
          occupiedTiles.add(k);
          return { tx: tile.tx, ty: tile.ty };
        }
      }
    }
    occupiedTiles.add(prefKey);
    return { tx: preferred.tx, ty: preferred.ty };
  }

  private createHydratedNpc(
    world: WorldMap,
    record: ResidentRecord,
    poiIndex: CityPoiIndex,
    spawnX: number,
    spawnY: number,
    opts: {
      activity: NpcActivity;
      facingAngle: number;
      buildingId: string | null;
      roomKind: RoomKind | null;
      roleInBuilding: NpcBuildingRole | null;
      carriedProp: NpcCarriedProp;
      stationPropId?: string | null;
      seatFacing?: CardinalFacing;
      seated?: boolean;
      targetLabel?: string;
      isCityVenueStaff?: boolean;
      idleRemainingSec: number;
    },
  ): InternalNpc {
    const workplaceBuildingId = assignWorkplaceBuildingId(
      record.persona.occupation,
      poiIndex.shopsByCity[record.cityId],
      this.seedHash,
      record.residentId,
    );
    const tileX = Math.round(spawnX);
    const tileY = Math.round(spawnY);
    const loc = createLocomotionState(opts.facingAngle);
    if (opts.seated) {
      loc.gait = 'seated';
    }
    const facingDir = vectorToFacingDirection(
      Math.cos(opts.facingAngle),
      Math.sin(opts.facingAngle),
    );
    const isActuallyInside =
      opts.buildingId !== null &&
      world.isInteriorTile(tileX, tileY) &&
      isInteriorFloorTile(world.getTile(tileX, tileY));

    return {
      id: record.residentId,
      censusIndex: record.censusIndex,
      householdSlot: record.householdSlot,
      persona: record.persona,
      homeBuildingId: record.homeBuildingId,
      homeDoorTile: { ...record.homeDoorTile },
      homeCityId: record.cityId,
      workplaceBuildingId,
      x: spawnX,
      y: spawnY,
      tileX,
      tileY,
      facingDir,
      locomotion: loc,
      activity: opts.activity,
      buildingId: isActuallyInside ? opts.buildingId : null,
      roomKind: isActuallyInside ? (opts.roomKind ?? world.getRoomAt(tileX, tileY)) : null,
      roleInBuilding: isActuallyInside ? opts.roleInBuilding : null,
      carriedProp: opts.carriedProp,
      stationPropId: isActuallyInside ? (opts.stationPropId ?? null) : null,
      isCityVenueStaff: Boolean(opts.isCityVenueStaff),
      conversingGroupId: null,
      conversingPartnerId: undefined,
      socialCooldownSec: 0,
      socialGreetCooldownSec: 0,
      scheduleReevalTimerSec: 12 + (record.censusIndex % 9),
      path: [],
      idleRemainingSec: opts.idleRemainingSec,
      stuckTimerSec: 0,
      decisionCounter: 1,
      pendingDest: null,
      seatFacing: opts.seatFacing,
      targetFacingAngle: opts.facingAngle,
      activityTarget: opts.targetLabel,
      alertTimer: 0,
      alertSourceX: spawnX,
      alertSourceY: spawnY,
      nodTimer: 0,
      nodCooldown: 0,
      health: 100,
      combatState: 'calm',
      combatTimer: 0,
      attackCooldown: 0,
      socialCue: 'none',
      crosswalkWaitSec: 0,
      prevStepX: spawnX,
      prevStepY: spawnY,
      walkedThisStep: false,
    };
  }

  /**
   * 2-Layer Living City Active-Bubble Hydration with Hysteresis:
   * - Layer 1 (Macro-Schedule): all 980 residents evaluated deterministically by (day, hour, weather).
   * - Layer 2 (Active Bubble): capped at MAX_ACTIVE_NPCS (34) across 4 priority tiers:
   *   1. Mandatory on-duty workers for ALL open commercial/civic venues in currentCityId (+ nearby bubble)
   *   2. Interior customers inside nearby open commercial/civic venues
   *   3. Real home residents physically inside nearby neighbor_house rooms (eliminating at_home vanishing)
   *   4. Outdoor pedestrians & deterministic park/plaza conversing_npc social groups
   */
  public syncNearbyResidents(
    world: WorldMap,
    playerTx: number,
    playerTy: number,
    hour: number,
    options?: SyncNearbyResidentsOptions,
  ): void {
    const { census, poiIndex, macroIndex } = this.ensureWorldIndex(world);
    this.lastPlayerTx = playerTx;
    this.lastPlayerTy = playerTy;

    const day = options?.day ?? 1;
    const weatherKind = options?.weather?.kind ?? 'clear';
    const normalizedHour = normalizeHourOfDay(hour);
    const halfHourSlot = day * 48 + Math.floor(normalizedHour * 2);
    const isNight = normalizedHour >= 21.5 || normalizedHour < 6.5;
    this.lastSyncedHalfHourSlot = halfHourSlot;
    this.lastSyncedWeatherKind = weatherKind;
    this.lastSyncedIsNight = isNight;

    const currentCityId = getCityAtTile(playerTx, playerTy).id;
    const spawnSq = NPC_SPAWN_RADIUS_TILES * NPC_SPAWN_RADIUS_TILES;
    const despawnSq = NPC_DESPAWN_RADIUS_TILES * NPC_DESPAWN_RADIUS_TILES;

    // 0. Optional full rehydration on dev time-jump / save load
    if (options?.rehydrateForTimeJump) {
      for (const [id, npc] of this.npcs.entries()) {
        if (npc.activity === 'talking' || npc.combatState !== 'calm') {
          continue;
        }
        this.detachFromSocialGroup(id, false);
        this.npcs.delete(id);
      }
      this.socialGroups.clear();
    }

    // 0b. Clear stale isCityVenueStaff protection on outgoing workers whose shift ended or venue closed
    for (const npc of this.npcs.values()) {
      if (!npc.isCityVenueStaff) {
        continue;
      }
      const shift = macroIndex.workerShiftsByResident.get(npc.id);
      const venue = npc.buildingId ? macroIndex.buildingsById.get(npc.buildingId) : undefined;
      const stillOnDuty =
        Boolean(shift) &&
        Boolean(venue) &&
        npc.buildingId === shift!.buildingId &&
        npc.roleInBuilding === 'worker' &&
        isVenueOpenAtHour(venue!.kind, normalizedHour) &&
        isShiftActiveAtHour(shift!.startHour, shift!.endHour, normalizedHour, shift!.lunchBreak);
      if (!stillOnDuty) {
        npc.isCityVenueStaff = false;
      }
    }

    // 1. Hysteresis despawn: drop non-talking NPCs > 36 tiles UNLESS mandatory active-city venue staff
    for (const [id, npc] of this.npcs.entries()) {
      if (npc.activity === 'talking') {
        continue;
      }
      if (
        npc.isCityVenueStaff &&
        npc.homeCityId === currentCityId &&
        npc.buildingId !== null
      ) {
        const venue = macroIndex.buildingsById.get(npc.buildingId);
        if (venue && isVenueOpenAtHour(venue.kind, normalizedHour)) {
          continue;
        }
      }
      const dx = npc.x - playerTx;
      const dy = npc.y - playerTy;
      if (dx * dx + dy * dy > despawnSq) {
        this.detachFromSocialGroup(id, false);
        this.npcs.delete(id);
      }
    }

    const occupiedTiles = new Set<string>();
    const buildingOccupants = new Map<string, number>();
    for (const npc of this.npcs.values()) {
      occupiedTiles.add(`${npc.tileX},${npc.tileY}`);
      if (npc.buildingId) {
        buildingOccupants.set(npc.buildingId, (buildingOccupants.get(npc.buildingId) ?? 0) + 1);
      }
    }

    // Collect open commercial venues in currentCityId plus any open commercial venue within spawn radius
    const activeVenues: Array<{ venue: BuildingFootprint; distSq: number }> = [];
    const seenVenueIds = new Set<string>();
    for (const venue of macroIndex.allCommercialBuildings) {
      if (!isVenueOpenAtHour(venue.kind, normalizedHour)) {
        continue;
      }
      const vCity =
        venue.cityId ??
        getCityAtTile(
          Math.floor((venue.minTx + venue.maxTx) / 2),
          Math.floor((venue.minTy + venue.maxTy) / 2),
        ).id;
      const dx = venue.doorTile.tx - playerTx;
      const dy = venue.doorTile.ty - playerTy;
      const dSq = dx * dx + dy * dy;
      if (vCity === currentCityId || dSq <= spawnSq) {
        activeVenues.push({ venue, distSq: dSq });
        seenVenueIds.add(venue.id);
      }
    }
    activeVenues.sort((a, b) => a.distSq - b.distSq || a.venue.id.localeCompare(b.venue.id));

    // TIER 1: Mandatory Open-Venue Workers (all 5 active-city venues + nearby open venues)
    const ensureWorkerHydrated = (
      shift: {
        residentId: string;
        buildingId: string;
        buildingName: string;
        station: InteriorStation;
      },
      isMandatory: boolean,
    ): boolean => {
      const existing = this.npcs.get(shift.residentId);
      if (existing) {
        if (existing.buildingId === shift.buildingId && existing.roleInBuilding === 'worker') {
          existing.isCityVenueStaff = isMandatory;
          return true;
        }
        // If this resident is already hydrated elsewhere (e.g., at home sleeping before 07:00
        // or walking outdoors before 19:00) and is now mandatory staff for an open venue,
        // transition them seamlessly onto their shift station unless talking or in combat.
        if (!isMandatory || existing.activity === 'talking' || existing.combatState !== 'calm') {
          return false;
        }
        occupiedTiles.delete(`${existing.tileX},${existing.tileY}`);
        if (existing.buildingId) {
          buildingOccupants.set(
            existing.buildingId,
            Math.max(0, (buildingOccupants.get(existing.buildingId) ?? 1) - 1),
          );
        }
        this.detachFromSocialGroup(existing.id, false);
        this.npcs.delete(existing.id);
      }
      if (this.npcs.size >= MAX_ACTIVE_NPCS) {
        // If mandatory active-city staff needs a slot, evict one non-mandatory farthest outdoor/resident/off-duty NPC
        if (!isMandatory) {
          return false;
        }
        let evictId: string | null = null;
        let evictDistSq = -1;
        for (const [cid, candidate] of this.npcs.entries()) {
          if (candidate.activity === 'talking' || candidate.isCityVenueStaff) {
            continue;
          }
          const dSq =
            (candidate.x - playerTx) * (candidate.x - playerTx) +
            (candidate.y - playerTy) * (candidate.y - playerTy);
          if (dSq > evictDistSq) {
            evictDistSq = dSq;
            evictId = cid;
          }
        }
        if (!evictId) {
          return false;
        }
        const evicted = this.npcs.get(evictId);
        if (evicted) {
          occupiedTiles.delete(`${evicted.tileX},${evicted.tileY}`);
          if (evicted.buildingId) {
            buildingOccupants.set(
              evicted.buildingId,
              Math.max(0, (buildingOccupants.get(evicted.buildingId) ?? 1) - 1),
            );
          }
        }
        this.detachFromSocialGroup(evictId, false);
        this.npcs.delete(evictId);
      }
      const record = census.byId.get(shift.residentId);
      if (!record) {
        return false;
      }
      const stand = this.pickUnoccupiedInteriorTile(
        world,
        shift.buildingId,
        { tx: shift.station.tx, ty: shift.station.ty },
        occupiedTiles,
        playerTx,
        playerTy,
      );
      const npc = this.createHydratedNpc(world, record, poiIndex, stand.tx, stand.ty, {
        activity: shift.station.activity,
        facingAngle: shift.station.facingAngle,
        buildingId: shift.buildingId,
        roomKind: shift.station.roomKind,
        roleInBuilding: 'worker',
        carriedProp: shift.station.carriedProp,
        stationPropId: shift.station.propId ?? null,
        seatFacing: shift.station.seatFacing,
        seated: shift.station.seated,
        targetLabel: shift.buildingName,
        isCityVenueStaff: isMandatory,
        idleRemainingSec: 20 + (record.censusIndex % 15),
      });
      this.npcs.set(record.residentId, npc);
      buildingOccupants.set(shift.buildingId, (buildingOccupants.get(shift.buildingId) ?? 0) + 1);
      return true;
    };

    // Pass 1a: Ensure at least 1 active on-duty worker in EVERY open commercial/civic venue in active city
    for (const { venue } of activeVenues) {
      const shifts = macroIndex.workerShiftsByBuilding.get(venue.id) ?? [];
      const activeShifts = shifts.filter((sh) =>
        isShiftActiveAtHour(sh.startHour, sh.endHour, normalizedHour, sh.lunchBreak),
      );
      if (activeShifts.length === 0) {
        continue;
      }
      // Prefer day_primary / night / evening, falling back to any other active shift if primary is busy/talking
      const orderedShifts = [...activeShifts].sort((a, b) => {
        const rank = (s: typeof a.shift) =>
          s === 'day_primary' ? 0 : s === 'night' ? 1 : s === 'evening' ? 2 : 3;
        return rank(a.shift) - rank(b.shift);
      });
      for (const candidateShift of orderedShifts) {
        if (ensureWorkerHydrated(candidateShift, true)) {
          break;
        }
      }
    }

    // Pass 1b: Add secondary workers in nearby multi-station venues (<= spawn radius)
    let secondaryAdded = 0;
    for (const { venue, distSq } of activeVenues) {
      if (secondaryAdded >= 3 || this.npcs.size >= MAX_ACTIVE_NPCS) {
        break;
      }
      if (distSq > spawnSq) {
        continue;
      }
      const shifts = macroIndex.workerShiftsByBuilding.get(venue.id) ?? [];
      for (const sh of shifts) {
        if (sh.shift === 'day_primary') continue;
        if (!isShiftActiveAtHour(sh.startHour, sh.endHour, normalizedHour, sh.lunchBreak)) continue;
        if (this.npcs.has(sh.residentId)) continue;
        const catalog = macroIndex.catalogByBuilding.get(venue.id);
        const curOcc = buildingOccupants.get(venue.id) ?? 0;
        if (catalog && curOcc >= catalog.maxOccupants) continue;
        if (ensureWorkerHydrated(sh, false)) {
          secondaryAdded += 1;
          break;
        }
      }
    }

    if (this.npcs.size >= MAX_ACTIVE_NPCS) {
      return;
    }

    const isRainOrStorm = weatherKind === 'rain' || weatherKind === 'storm';

    // TIER 2: Interior Customers inside open venues in active city (up to 6 slots during open hours)
    let currentCustomerCount = 0;
    for (const n of this.npcs.values()) {
      if (n.buildingId !== null && n.roleInBuilding === 'customer') {
        currentCustomerCount += 1;
      }
    }
    const targetCustomerSlots = isNight ? 0 : Math.min(6, Math.max(2, activeVenues.length));
    if (currentCustomerCount < targetCustomerSlots && activeVenues.length > 0) {
      const cityResidents = census.byCity[currentCityId];
      for (const { venue } of activeVenues) {
        if (currentCustomerCount >= targetCustomerSlots || this.npcs.size >= MAX_ACTIVE_NPCS) {
          break;
        }
        const catalog = macroIndex.catalogByBuilding.get(venue.id);
        if (!catalog || catalog.customerStations.length === 0) {
          continue;
        }
        const curOcc = buildingOccupants.get(venue.id) ?? 0;
        if (curOcc >= catalog.maxOccupants) {
          continue;
        }
        // Check if venue already has a customer
        let hasCustomerHere = false;
        for (const n of this.npcs.values()) {
          if (n.buildingId === venue.id && n.roleInBuilding === 'customer') {
            hasCustomerHere = true;
            break;
          }
        }
        if (hasCustomerHere) {
          continue;
        }

        // Find a deterministic same-city resident whose schedule puts them shopping (or non-worker fallback)
        let chosenRecord: ResidentRecord | null = null;
        let fallbackRecord: ResidentRecord | null = null;
        const startIdx = hashSeed(`${this.seedHash}:cust:${venue.id}:${day}:${Math.floor(hour)}`) % Math.max(1, cityResidents.length);
        for (let step = 0; step < cityResidents.length; step += 1) {
          const r = cityResidents[(startIdx + step) % cityResidents.length]!;
          if (this.npcs.has(r.residentId) || macroIndex.workerShiftsByResident.has(r.residentId)) {
            continue;
          }
          const slot = evaluateResidentMacroSchedule(r, day, hour, weatherKind, macroIndex, this.seedHash);
          if (slot.roleInBuilding === 'customer' && slot.buildingId === venue.id) {
            chosenRecord = r;
            break;
          }
          if (!fallbackRecord && slot.roleInBuilding === 'customer') {
            fallbackRecord = r;
          } else if (!fallbackRecord && !slot.isIndoors) {
            fallbackRecord = r;
          }
        }
        const picked = chosenRecord ?? fallbackRecord;
        if (!picked) {
          continue;
        }
        const station =
          catalog.customerStations[
            hashSeed(`${this.seedHash}:csta:${picked.residentId}:${Math.floor(hour)}`) %
              catalog.customerStations.length
          ]!;
        const stand = this.pickUnoccupiedInteriorTile(
          world,
          venue.id,
          { tx: station.tx, ty: station.ty },
          occupiedTiles,
          playerTx,
          playerTy,
        );
        const npc = this.createHydratedNpc(world, picked, poiIndex, stand.tx, stand.ty, {
          activity: station.activity,
          facingAngle: station.facingAngle,
          buildingId: venue.id,
          roomKind: station.roomKind,
          roleInBuilding: 'customer',
          carriedProp: station.carriedProp,
          stationPropId: station.propId ?? null,
          seatFacing: station.seatFacing,
          seated: station.seated,
          targetLabel: venue.name,
          idleRemainingSec: 12 + (picked.censusIndex % 10),
        });
        this.npcs.set(picked.residentId, npc);
        buildingOccupants.set(venue.id, curOcc + 1);
        currentCustomerCount += 1;
      }
    }

    if (this.npcs.size >= MAX_ACTIVE_NPCS) {
      return;
    }

    // Gather dormant nearby residents whose homeDoorTile is within NPC_SPAWN_RADIUS_TILES
    const nearbyCandidates: Array<{
      record: ResidentRecord;
      distSq: number;
      isVisitableHome: boolean;
    }> = [];
    for (const record of census.residents) {
      if (this.npcs.has(record.residentId)) {
        continue;
      }
      // Do not spawn on-duty workers of other cities or off-station workers outdoors during their active shift
      const shift = macroIndex.workerShiftsByResident.get(record.residentId);
      if (shift && isShiftActiveAtHour(shift.startHour, shift.endHour, hour, shift.lunchBreak)) {
        continue;
      }
      const dx = record.homeDoorTile.tx - playerTx;
      const dy = record.homeDoorTile.ty - playerTy;
      const dSq = dx * dx + dy * dy;
      if (dSq <= spawnSq) {
        const homeAssign = macroIndex.homeAssignmentByResident.get(record.residentId);
        nearbyCandidates.push({
          record,
          distSq: dSq,
          isVisitableHome: Boolean(homeAssign?.isVisitableHome),
        });
      }
    }

    // TIER 3: Real Home Residents physically inside nearby neighbor_house rooms (zero at_home vanishing!)
    let currentResidentCount = 0;
    for (const n of this.npcs.values()) {
      if (n.buildingId !== null && n.roleInBuilding === 'resident') {
        currentResidentCount += 1;
      }
    }
    const targetResidentSlots = isNight ? 14 : isRainOrStorm ? 12 : 4;
    if (currentResidentCount < targetResidentSlots && nearbyCandidates.length > 0) {
      const homeOrdered = [...nearbyCandidates].sort((a, b) => {
        // Prioritize visitable houses first, then slot 0, then closest distance
        if (a.isVisitableHome !== b.isVisitableHome) {
          return a.isVisitableHome ? -1 : 1;
        }
        const aSlot0 = a.record.householdSlot === 0 ? 0 : 1;
        const bSlot0 = b.record.householdSlot === 0 ? 0 : 1;
        if (aSlot0 !== bSlot0) return aSlot0 - bSlot0;
        if (a.distSq !== b.distSq) return a.distSq - b.distSq;
        return a.record.censusIndex - b.record.censusIndex;
      });

      for (const cand of homeOrdered) {
        if (currentResidentCount >= targetResidentSlots || this.npcs.size >= MAX_ACTIVE_NPCS) {
          break;
        }
        const record = cand.record;
        const homeCatalog = macroIndex.catalogByBuilding.get(record.homeBuildingId);
        if (!homeCatalog || homeCatalog.residentStations.length === 0) {
          continue;
        }
        const curOcc = buildingOccupants.get(record.homeBuildingId) ?? 0;
        if (curOcc >= Math.min(2, homeCatalog.maxOccupants)) {
          continue;
        }
        const slot = evaluateResidentMacroSchedule(
          record,
          day,
          hour,
          weatherKind,
          macroIndex,
          this.seedHash,
        );
        const shouldPlaceInHome =
          isNight || isRainOrStorm || (slot.isIndoors && slot.roleInBuilding === 'resident');
        if (!shouldPlaceInHome) {
          continue;
        }
        const homeAssign = macroIndex.homeAssignmentByResident.get(record.residentId);
        const station = isNight
          ? (homeAssign?.sleepStation ?? homeCatalog.residentStations[0]!)
          : hour < 10.5
            ? (homeAssign?.morningStation ?? homeCatalog.residentStations[0]!)
            : (homeAssign?.eveningStation ?? homeCatalog.residentStations[0]!);
        const stand = this.pickUnoccupiedInteriorTile(
          world,
          record.homeBuildingId,
          { tx: station.tx, ty: station.ty },
          occupiedTiles,
          playerTx,
          playerTy,
        );
        const activity: NpcActivity = isNight
          ? 'sleeping'
          : slot.roleInBuilding === 'resident'
            ? slot.activity
            : station.activity;
        const homeBldg = macroIndex.buildingsById.get(record.homeBuildingId);
        const npc = this.createHydratedNpc(world, record, poiIndex, stand.tx, stand.ty, {
          activity,
          facingAngle: station.facingAngle,
          buildingId: record.homeBuildingId,
          roomKind: station.roomKind,
          roleInBuilding: 'resident',
          carriedProp: activity === 'sleeping' ? 'none' : station.carriedProp,
          stationPropId: station.propId ?? null,
          seatFacing: activity === 'sleeping' ? undefined : station.seatFacing,
          seated: activity !== 'sleeping' && station.seated,
          targetLabel: homeBldg?.name ?? 'Residência',
          idleRemainingSec: isNight ? 30 + (record.censusIndex % 20) : 14 + (record.censusIndex % 10),
        });
        this.npcs.set(record.residentId, npc);
        buildingOccupants.set(record.homeBuildingId, curOcc + 1);
        currentResidentCount += 1;
      }
    }

    if (this.npcs.size >= MAX_ACTIVE_NPCS) {
      return;
    }

    // TIER 4: Nearby Outdoor Pedestrians & Emergent Social Pairs (dry daytime/evening only)
    if (!isNight && !isRainOrStorm && nearbyCandidates.length > 0) {
      const outdoorOrdered = nearbyCandidates
        .filter((c) => !this.npcs.has(c.record.residentId))
        .sort((a, b) => {
          const aSlotTier = a.record.householdSlot === 0 ? 0 : 1;
          const bSlotTier = b.record.householdSlot === 0 ? 0 : 1;
          if (aSlotTier !== bSlotTier) return aSlotTier - bSlotTier;
          if (a.distSq !== b.distSq) return a.distSq - b.distSq;
          if (a.record.householdSlot !== b.record.householdSlot) {
            return a.record.householdSlot - b.record.householdSlot;
          }
          return a.record.censusIndex - b.record.censusIndex;
        });

      const slotsToFill = MAX_ACTIVE_NPCS - this.npcs.size;
      for (let i = 0; i < outdoorOrdered.length && i < slotsToFill; i += 1) {
        const record = outdoorOrdered[i]!.record;
        const rng = createPrng(
          hashCoords(
            this.seedHash ^ 0x51a3,
            record.homeDoorTile.tx,
            record.homeDoorTile.ty + record.householdSlot * 13,
          ),
        );
        const wakeTile = this.pickWakeTile(world, record, hour, playerTx, playerTy, occupiedTiles);
        const npc = this.createHydratedNpc(world, record, poiIndex, wakeTile.tx, wakeTile.ty, {
          activity: 'idle',
          facingAngle: facingDirectionToAngle('SE'),
          buildingId: null,
          roomKind: null,
          roleInBuilding: null,
          carriedProp: 'none',
          idleRemainingSec: 1.5 + rng() * 5,
        });
        this.npcs.set(record.residentId, npc);
      }

      // Deterministically seed a park/plaza conversing_npc group during daytime/evening (07:30..20:30)
      if (hour >= 7.5 && hour <= 20.5) {
        this.seedHydratedSocialGroupNearPlayer(world, poiIndex, playerTx, playerTy, occupiedTiles);
      }
    }
  }

  private seedHydratedSocialGroupNearPlayer(
    world: WorldMap,
    poiIndex: CityPoiIndex,
    playerTx: number,
    playerTy: number,
    occupiedTiles: Set<string>,
  ): void {
    // Check if an active outdoor social group already exists within 20 tiles of player
    for (const group of this.socialGroups.values()) {
      if (group.buildingId === null && group.memberIds.length >= 2) {
        const d = Math.hypot(group.anchorX - playerTx, group.anchorY - playerTy);
        if (d <= 20) {
          return;
        }
      }
    }

    const candidates: InternalNpc[] = [];
    for (const npc of this.npcs.values()) {
      if (
        npc.buildingId !== null ||
        npc.combatState !== 'calm' ||
        npc.conversingGroupId !== null ||
        (npc.activity !== 'idle' && npc.activity !== 'walking' && npc.activity !== 'plaza_social')
      ) {
        continue;
      }
      const d = Math.hypot(npc.x - playerTx, npc.y - playerTy);
      if (d <= 24) {
        candidates.push(npc);
      }
    }
    if (candidates.length < 2) {
      return;
    }

    // Snap search origin to an 8-tile neighborhood grid so nearby positions resolve to the exact same plaza/park anchor
    const maxAnchorCoord = Math.floor(WORLD_PERSON_MAX_COORD) - 4;
    const anchorSearchX = Math.max(4, Math.min(maxAnchorCoord, Math.floor(playerTx / 8) * 8 + 4));
    const anchorSearchY = Math.max(4, Math.min(maxAnchorCoord, Math.floor(playerTy / 8) * 8 + 4));
    const anchor = findNearestSafeSocialAnchor(
      world,
      anchorSearchX,
      anchorSearchY,
      poiIndex.crosswalkCurbKeys,
      poiIndex.buildingDoorKeys,
      16,
      this.seedHash,
    );
    if (!anchor) {
      return;
    }

    const groupSize = candidates.length >= 3 ? 3 : 2;
    const slots = buildSocialCircleSlots(
      world,
      anchor.tx,
      anchor.ty,
      groupSize,
      null,
      poiIndex.crosswalkCurbKeys,
      poiIndex.buildingDoorKeys,
      this.seedHash,
    );
    if (slots.length < 2) {
      return;
    }

    // Pick closest compatible candidates (never overlapping player tile)
    candidates.sort((a, b) => {
      const da = Math.hypot(a.x - anchor.tx, a.y - anchor.ty);
      const db = Math.hypot(b.x - anchor.tx, b.y - anchor.ty);
      return da - db || a.censusIndex - b.censusIndex;
    });
    const members = candidates.slice(0, slots.length);
    this.socialGroupCounter += 1;
    const groupId = `social_grp_${this.socialGroupCounter}`;
    const memberIds = members.map((m) => m.id);
    const memberTimers: Record<string, number> = {};

    for (let i = 0; i < members.length; i += 1) {
      const m = members[i]!;
      const slot = slots[i]!;
      const faceAngle = Math.atan2(anchor.ty - slot.y, anchor.tx - slot.x);
      m.x = slot.x;
      m.y = slot.y;
      m.tileX = Math.round(slot.x);
      m.tileY = Math.round(slot.y);
      m.path = [];
      m.pendingDest = null;
      m.activity = 'conversing_npc';
      m.conversingGroupId = groupId;
      m.conversingPartnerId = memberIds[(i + 1) % memberIds.length];
      m.targetFacingAngle = faceAngle;
      m.locomotion = createLocomotionState(faceAngle);
      m.facingDir = vectorToFacingDirection(Math.cos(faceAngle), Math.sin(faceAngle));
      m.activityTarget = anchor.venueKind === 'park' ? 'Praça' : 'Calçadão';
      m.socialCue = i === 0 ? 'wave' : 'nod';
      m.idleRemainingSec = 16 + (m.censusIndex % 8);
      memberTimers[m.id] = 16 + (m.censusIndex % 10);
      occupiedTiles.add(`${m.tileX},${m.tileY}`);
    }

    this.socialGroups.set(groupId, {
      id: groupId,
      anchorX: anchor.tx,
      anchorY: anchor.ty,
      buildingId: null,
      venueKind: anchor.venueKind,
      memberIds,
      slots,
      activeSpeakerIndex: 0,
      speakerTurnTimerSec: 3.4,
      groupRemainingSec: 22,
      targetLabel: anchor.venueKind === 'park' ? 'Praça' : 'Calçadão',
      memberTimers,
    });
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
      if (
        npc.activity === 'at_home' ||
        npc.activity === 'sleeping' ||
        npc.combatState === 'incapacitated'
      ) {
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
      if (
        npc.activity === 'at_home' ||
        npc.activity === 'sleeping' ||
        npc.combatState === 'incapacitated'
      ) {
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

    this.detachFromSocialGroup(npc.id, false);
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
      if (
        npc.activity === 'at_home' ||
        npc.buildingId !== null ||
        npc.combatState === 'incapacitated'
      ) {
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
    this.detachFromSocialGroup(hitNpc.id, false);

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

  private getNpcOwnLockedDoorEdgeKey(world: WorldMap, npc: InternalNpc): string | undefined {
    const key = edgeKey(npc.homeDoorTile.tx, npc.homeDoorTile.ty, 'north');
    return world.getEdgeByKey(key) === 'door_locked' ? key : undefined;
  }

  private buildNpcCollisionOptions(
    world: WorldMap,
    npc: InternalNpc,
    avoidance: NpcAvoidanceContext | undefined,
  ): PersonCollisionOptions | undefined {
    // Pure outdoor sidewalk walkers not entering or exiting any building never cross door edges
    if (npc.buildingId === null && !npc.pendingDest?.targetBuildingId) {
      return undefined;
    }
    const passableLockedEdgeKey = this.getNpcOwnLockedDoorEdgeKey(world, npc);
    const onAutoOpenDoor = avoidance?.onAutoOpenDoor;
    if (!onAutoOpenDoor && !passableLockedEdgeKey) {
      return undefined;
    }
    return {
      ...(onAutoOpenDoor ? { onAutoOpenDoor } : {}),
      ...(passableLockedEdgeKey ? { passableLockedEdgeKey } : {}),
    };
  }

  private stepSocialGroupsAndGreetings(
    world: WorldMap,
    effectiveDt: number,
    hour: number,
    isRainOrStorm: boolean,
  ): void {
    if (effectiveDt <= 0) {
      return;
    }
    const isNight = hour >= 21.5 || hour < 6.5;
    const { poiIndex } = this.ensureWorldIndex(world);

    // 1. Step existing conversation groups
    for (const [groupId, group] of this.socialGroups.entries()) {
      const disbandOutdoor = group.buildingId === null && (isRainOrStorm || isNight);
      group.groupRemainingSec -= effectiveDt;
      if (disbandOutdoor || group.groupRemainingSec <= 0) {
        for (const mId of [...group.memberIds]) {
          this.detachFromSocialGroup(mId, true);
        }
        this.socialGroups.delete(groupId);
        continue;
      }

      // Check member health/combat/timer validity
      for (const mId of [...group.memberIds]) {
        const m = this.npcs.get(mId);
        if (!m || m.combatState !== 'calm' || m.activity !== 'conversing_npc') {
          this.detachFromSocialGroup(mId, false);
          continue;
        }
        const rem = (group.memberTimers[mId] ?? 12) - effectiveDt;
        group.memberTimers[mId] = rem;
        if (rem <= 0) {
          this.detachFromSocialGroup(mId, true);
        }
      }

      if (!this.socialGroups.has(groupId) || group.memberIds.length < 2) {
        continue;
      }

      // Rotate active speaker & coordinate gazes + listener nods
      group.speakerTurnTimerSec -= effectiveDt;
      if (group.speakerTurnTimerSec <= 0) {
        group.activeSpeakerIndex = (group.activeSpeakerIndex + 1) % group.memberIds.length;
        group.speakerTurnTimerSec = 2.8 + ((this.seedHash + group.activeSpeakerIndex * 7) % 20) * 0.1;
      }
      const speakerId = group.memberIds[group.activeSpeakerIndex]!;
      const speaker = this.npcs.get(speakerId);
      for (let i = 0; i < group.memberIds.length; i += 1) {
        const mId = group.memberIds[i]!;
        const m = this.npcs.get(mId);
        if (!m) continue;
        const partnerId =
          mId === speakerId
            ? group.memberIds[(group.activeSpeakerIndex + 1) % group.memberIds.length]!
            : speakerId;
        m.conversingPartnerId = partnerId;
        const lookTarget = mId === speakerId ? this.npcs.get(partnerId) : speaker;
        if (lookTarget) {
          const angle = Math.atan2(lookTarget.y - m.y, lookTarget.x - m.x);
          m.targetFacingAngle = angle;
          m.locomotion.lookAngle = clampLookAngle(m.locomotion.facingAngle, angle);
        }
        if (mId !== speakerId && group.speakerTurnTimerSec < 1.2) {
          m.socialCue = 'nod';
        }
      }
    }

    // 2. Organic nearby pair formation & passing-friend greetings (throttled every 1.5s sim for O(1) fast-forward perf)
    if (isRainOrStorm || isNight || hour < 7.5 || hour > 20.5) {
      return;
    }
    this.socialScanTimerSec -= effectiveDt;
    if (this.socialScanTimerSec > 0) {
      return;
    }
    const elapsedScanDt = 1.5 - this.socialScanTimerSec;
    this.socialScanTimerSec = 1.5;

    const activeList = Array.from(this.npcs.values()).filter(
      (n) => n.activity !== 'at_home' && n.combatState === 'calm',
    );
    activeList.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    for (let i = 0; i < activeList.length; i += 1) {
      const a = activeList[i]!;
      if (a.socialCooldownSec > 0) {
        a.socialCooldownSec = Math.max(0, a.socialCooldownSec - elapsedScanDt);
      }
      if (a.socialGreetCooldownSec > 0) {
        a.socialGreetCooldownSec = Math.max(0, a.socialGreetCooldownSec - elapsedScanDt);
      }
    }

    for (let i = 0; i < activeList.length; i += 1) {
      const a = activeList[i]!;
      if (a.activity === 'talking' || a.activity === 'sleeping' || a.activity === 'waiting_crosswalk') {
        continue;
      }
      for (let j = i + 1; j < activeList.length; j += 1) {
        const b = activeList[j]!;
        if ((a.buildingId ?? null) !== (b.buildingId ?? null)) {
          continue;
        }
        if (b.activity === 'talking' || b.activity === 'sleeping' || b.activity === 'waiting_crosswalk') {
          continue;
        }
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist > 2.4 || dist < 0.45) {
          continue;
        }
        const bond = areNpcsFriends(
          this.seedHash,
          a.id,
          b.id,
          a.homeBuildingId,
          b.homeBuildingId,
          a.workplaceBuildingId,
          b.workplaceBuildingId,
        );
        // Passing friend greeting (wave/nod)
        if (bond !== null && a.socialGreetCooldownSec <= 0 && b.socialGreetCooldownSec <= 0) {
          a.socialCue = bond === 'family' || bond === 'friend' ? 'wave' : 'nod';
          b.socialCue = bond === 'family' || bond === 'friend' ? 'wave' : 'nod';
          a.socialGreetCooldownSec = 14;
          b.socialGreetCooldownSec = 14;
        }
        // Form organic conversation pair on safe outdoor park/plaza anchor (never on road/curb/door)
        if (
          this.socialGroups.size < 3 &&
          a.buildingId === null &&
          a.conversingGroupId === null &&
          b.conversingGroupId === null &&
          a.socialCooldownSec <= 0 &&
          b.socialCooldownSec <= 0 &&
          dist <= 1.8 &&
          (a.activity === 'idle' || a.activity === 'plaza_social') &&
          (b.activity === 'idle' || b.activity === 'plaza_social')
        ) {
          const midTx = Math.round((a.x + b.x) * 0.5);
          const midTy = Math.round((a.y + b.y) * 0.5);
          if (
            isSafeOutdoorSocialAnchor(
              world,
              midTx,
              midTy,
              poiIndex.crosswalkCurbKeys,
              poiIndex.buildingDoorKeys,
            )
          ) {
            const roll = hashCoords(this.seedHash ^ 0x3b17, a.censusIndex, b.censusIndex) % 100;
            if (bond !== null || roll < 35) {
              this.socialGroupCounter += 1;
              const gid = `social_grp_${this.socialGroupCounter}`;
              const angleA = Math.atan2(b.y - a.y, b.x - a.x);
              const angleB = Math.atan2(a.y - b.y, a.x - b.x);
              a.activity = 'conversing_npc';
              b.activity = 'conversing_npc';
              a.conversingGroupId = gid;
              b.conversingGroupId = gid;
              a.conversingPartnerId = b.id;
              b.conversingPartnerId = a.id;
              a.targetFacingAngle = angleA;
              b.targetFacingAngle = angleB;
              a.path = [];
              b.path = [];
              a.pendingDest = null;
              b.pendingDest = null;
              a.socialCue = 'wave';
              b.socialCue = 'nod';
              a.idleRemainingSec = 14;
              b.idleRemainingSec = 14;
              this.socialGroups.set(gid, {
                id: gid,
                anchorX: (a.x + b.x) * 0.5,
                anchorY: (a.y + b.y) * 0.5,
                buildingId: null,
                venueKind: world.getTile(midTx, midTy) === 'park' ? 'park' : 'sidewalk_plaza',
                memberIds: [a.id, b.id],
                slots: [
                  { x: a.x, y: a.y, seated: false },
                  { x: b.x, y: b.y, seated: false },
                ],
                activeSpeakerIndex: 0,
                speakerTurnTimerSec: 3.2,
                groupRemainingSec: 14,
                targetLabel: world.getTile(midTx, midTy) === 'park' ? 'Praça' : 'Calçadão',
                memberTimers: { [a.id]: 14, [b.id]: 14 },
              });
            }
          }
        }
      }
    }
  }

  private createHomeShelterDestination(
    world: WorldMap,
    npc: InternalNpc,
    isNight: boolean,
  ): { dest: TileCoord; pending: PendingNpcDestination } {
    const { macroIndex } = this.ensureWorldIndex(world);
    const homeAssign = macroIndex.homeAssignmentByResident.get(npc.id);
    const homeCatalog = macroIndex.catalogByBuilding.get(npc.homeBuildingId);
    const station = isNight
      ? (homeAssign?.sleepStation ?? homeCatalog?.residentStations[0])
      : (homeAssign?.eveningStation ?? homeCatalog?.residentStations[0]);
    const homeBldg = macroIndex.buildingsById.get(npc.homeBuildingId);
    const dest = station
      ? { tx: station.tx, ty: station.ty }
      : { tx: npc.homeDoorTile.tx, ty: npc.homeDoorTile.ty - 1 };
    const arrivalActivity: NpcActivity = isNight ? 'sleeping' : (station?.activity ?? 'home_routine');
    return {
      dest,
      pending: {
        arrivalActivity,
        targetFacingAngle: station?.facingAngle ?? Math.PI * 0.5,
        seatFacing: arrivalActivity === 'sleeping' ? undefined : station?.seatFacing,
        targetLabel: homeBldg?.name ?? 'Residência',
        durationSec: isNight ? 30 : 18,
        goingHome: true,
        targetBuildingId: npc.homeBuildingId,
        targetRoomKind: station?.roomKind ?? 'living_room',
        targetRole: 'resident',
        targetCarriedProp: arrivalActivity === 'sleeping' ? 'none' : (station?.carriedProp ?? 'none'),
        stationPropId: station?.propId ?? null,
      },
    };
  }

  private placeNpcInsideHomeShelter(world: WorldMap, npc: InternalNpc, isNight: boolean): void {
    const shelter = this.createHomeShelterDestination(world, npc, isNight);
    this.detachFromSocialGroup(npc.id, false);
    npc.x = shelter.dest.tx;
    npc.y = shelter.dest.ty;
    npc.tileX = shelter.dest.tx;
    npc.tileY = shelter.dest.ty;
    const face = shelter.pending.targetFacingAngle ?? Math.PI * 0.5;
    npc.locomotion = createLocomotionState(face);
    if (shelter.pending.seatFacing && shelter.pending.arrivalActivity !== 'sleeping') {
      npc.locomotion.gait = 'seated';
    }
    npc.facingDir = vectorToFacingDirection(Math.cos(face), Math.sin(face));
    npc.path = [];
    npc.pendingDest = null;
    npc.activity = shelter.pending.arrivalActivity;
    npc.buildingId = npc.homeBuildingId;
    npc.roomKind = shelter.pending.targetRoomKind ?? world.getRoomAt(npc.tileX, npc.tileY);
    npc.roleInBuilding = 'resident';
    npc.carriedProp = shelter.pending.targetCarriedProp ?? 'none';
    npc.stationPropId = shelter.pending.stationPropId ?? null;
    npc.seatFacing = shelter.pending.seatFacing;
    npc.targetFacingAngle = face;
    npc.activityTarget = shelter.pending.targetLabel;
    npc.idleRemainingSec = shelter.pending.durationSec;
  }

  public step(
    world: WorldMap,
    effectiveDt: number,
    hour: number,
    weather?: WeatherState,
    avoidance?: NpcAvoidanceContext,
  ): void {
    const { census, poiIndex, macroIndex } = this.ensureWorldIndex(world);
    this.pendingCombatHits = [];

    const day = avoidance?.day ?? 1;
    const normalizedHour = normalizeHourOfDay(hour);
    const currentHalfHourSlot = day * 48 + Math.floor(normalizedHour * 2);
    const isNight = normalizedHour >= 21.5 || normalizedHour < 6.5;
    const weatherKind = weather?.kind ?? 'clear';

    // Natural clock-boundary, weather, and day/night active-bubble hydration:
    // Strictly gated on effectiveDt > 0 (bit-exact INV-SIM-01 pause freeze) and executed BEFORE
    // stepping active NPCs / departing outgoing shift workers so shift handovers & venue openings
    // never produce 0-worker gaps even while the player is stationary.
    if (
      effectiveDt > 0 &&
      (this.lastSyncedHalfHourSlot !== currentHalfHourSlot ||
        this.lastSyncedWeatherKind !== weatherKind ||
        this.lastSyncedIsNight !== isNight)
    ) {
      const syncTx =
        avoidance?.playerX !== undefined && Number.isFinite(avoidance.playerX)
          ? Math.round(avoidance.playerX)
          : this.lastPlayerTx;
      const syncTy =
        avoidance?.playerY !== undefined && Number.isFinite(avoidance.playerY)
          ? Math.round(avoidance.playerY)
          : this.lastPlayerTy;
      this.syncNearbyResidents(world, syncTx, syncTy, normalizedHour, { day, weather });
    }

    const isRain = weatherKind === 'rain';
    const isStorm = weatherKind === 'storm';
    const isRainOrStorm = isRain || isStorm;
    const shouldShelter = isNight || isRainOrStorm;
    const pathBudget: PathfindBudget = { used: 0, limit: MAX_PATHFINDS_PER_STEP };

    // Pre-snapshot active NPC positions WITH buildingId for space-partitioned deterministic separation
    let activeCount = 0;
    for (const n of this.npcs.values()) {
      if (n.activity !== 'at_home') {
        const slot = this.stepOutdoorPositionsScratch[activeCount];
        if (slot) {
          slot.id = n.id;
          slot.x = n.x;
          slot.y = n.y;
          slot.buildingId = n.buildingId;
        } else {
          this.stepOutdoorPositionsScratch.push({
            id: n.id,
            x: n.x,
            y: n.y,
            buildingId: n.buildingId,
          });
        }
        activeCount += 1;
      }
    }
    this.stepOutdoorPositionsScratch.length = activeCount;
    const activePositions = this.stepOutdoorPositionsScratch;
    buildNpcSeparationGrid(activePositions, this.sepGrid, this.sepBucketPool);

    // Step emergent NPC-to-NPC conversation groups & passing-friend greetings
    this.stepSocialGroupsAndGreetings(world, effectiveDt, hour, isRainOrStorm);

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
        const colOpts = this.buildNpcCollisionOptions(world, npc, avoidance);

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
            resolveCollision: (nx, ny, vx, vy) =>
              resolvePersonWorldCollision(world, nx, ny, vx, vy, colOpts),
          },
          Math.min(effectiveDt, 0.1),
        );

        npc.x = combatLoc.x;
        npc.y = combatLoc.y;
        npc.tileX = Math.round(npc.x);
        npc.tileY = Math.round(npc.y);
        this.updateNpcSpaceState(world, npc);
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

      // Compute subtle live body-language cue (armed/hostile flinch ALWAYS overrides chatting; indoor NPCs never shiver!)
      if (npc.activity !== 'at_home' && npc.activity !== 'sleeping') {
        const isOutdoors = npc.buildingId === null;
        let nextCue: NpcSocialCue =
          npc.activity === 'conversing_npc'
            ? npc.socialCue
            : isOutdoors && isRainOrStorm
              ? 'shiver'
              : 'none';
        if (avoidance && !avoidance.playerInCar) {
          const distToPlayer = Math.hypot(avoidance.playerX - npc.x, avoidance.playerY - npc.y);
          const sameSpace =
            (npc.buildingId ?? null) ===
            (world.isInteriorTile(Math.round(avoidance.playerX), Math.round(avoidance.playerY))
              ? (world.getBuildingAt(Math.round(avoidance.playerX), Math.round(avoidance.playerY))
                  ?.id ?? null)
              : null);
          if (sameSpace && distToPlayer <= 7.5) {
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
      } else {
        npc.socialCue = 'none';
      }

      // Legacy at_home recovery if ever present from a synthetic test: move inside home or wake up
      if (npc.activity === 'at_home') {
        if (!shouldShelter) {
          npc.x = npc.homeDoorTile.tx;
          npc.y = npc.homeDoorTile.ty;
          npc.tileX = npc.homeDoorTile.tx;
          npc.tileY = npc.homeDoorTile.ty;
          npc.buildingId = null;
          npc.roomKind = null;
          npc.roleInBuilding = null;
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
        } else {
          this.placeNpcInsideHomeShelter(world, npc, isNight);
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
      if (
        avoidance &&
        !avoidance.playerInCar &&
        npc.alertTimer <= 0 &&
        npc.activity !== 'sleeping' &&
        npc.activity !== 'conversing_npc'
      ) {
        const pDist = Math.hypot(npc.x - avoidance.playerX, npc.y - avoidance.playerY);
        if (pDist < 2.6 && npc.nodCooldown <= 0) {
          npc.nodTimer = 0.65;
          npc.nodCooldown = 8.0;
        }
      }

      // Indoor on-duty workers stay at their stations during open hours (INCLUDING rain/storm!)
      const activeShift = macroIndex.workerShiftsByResident.get(npc.id);
      const isOnDutyWorker =
        Boolean(activeShift) &&
        isShiftActiveAtHour(
          activeShift!.startHour,
          activeShift!.endHour,
          hour,
          activeShift!.lunchBreak,
        );

      if (
        isOnDutyWorker &&
        npc.buildingId === activeShift!.buildingId &&
        npc.roleInBuilding === 'worker' &&
        npc.path.length === 0
      ) {
        this.stepStationaryNpc(world, npc, effectiveDt, avoidance);
        continue;
      }

      // Already sheltered indoors during rain/storm or night (stay comfortably indoors!)
      if (shouldShelter && npc.buildingId !== null && npc.path.length === 0) {
        if (isNight && npc.buildingId === npc.homeBuildingId && npc.activity !== 'sleeping') {
          const homeAssign = macroIndex.homeAssignmentByResident.get(npc.id);
          if (homeAssign) {
            npc.activity = 'sleeping';
            npc.carriedProp = 'none';
            npc.seatFacing = undefined;
            npc.locomotion.gait = 'idle';
          }
        } else if (!isNight && npc.buildingId === npc.homeBuildingId && npc.activity === 'sleeping') {
          npc.activity = 'home_routine';
        }
        this.stepStationaryNpc(world, npc, effectiveDt, avoidance);
        continue;
      }

      // Wake sleeping indoor residents promptly once morning arrives (!isNight)
      if (!isNight && npc.activity === 'sleeping' && npc.path.length === 0) {
        npc.idleRemainingSec = Math.min(npc.idleRemainingSec, 0.5);
      }

      // Weather reaction: ONLY outdoor non-worker NPCs hurry into their home shelter when rain or storm hits
      if (isRainOrStorm && npc.buildingId === null) {
        if (npc.path.length > 0 && !npc.pendingDest?.goingHome) {
          npc.seatFacing = undefined;
          npc.activityTarget = undefined;
          const shelter = this.createHomeShelterDestination(world, npc, isNight);
          if (npc.tileX === npc.homeDoorTile.tx && npc.tileY === npc.homeDoorTile.ty) {
            this.placeNpcInsideHomeShelter(world, npc, isNight);
            continue;
          }
          if (pathBudget.used < pathBudget.limit) {
            pathBudget.used += 1;
            const pathHome = this.computeSmoothNpcPath(
              world,
              npc,
              shelter.dest,
              HOME_PATH_MAX_EXPANDED,
              npc.homeBuildingId,
            );
            if (pathHome.length > 0) {
              npc.path = pathHome;
              npc.stuckTimerSec = 0;
              npc.crosswalkWaitSec = 0;
              npc.activity = 'walking';
              npc.pendingDest = shelter.pending;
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
          isRainOrStorm && npc.pendingDest?.goingHome
            ? isStorm
              ? NPC_STORM_HURRY_MULTIPLIER
              : NPC_RAIN_HURRY_MULTIPLIER
            : 1;
        this.advanceNpcMovement(
          world,
          npc,
          effectiveDt,
          speedMultiplier,
          activePositions,
          avoidance,
        );
        if (npc.path.length === 0) {
          npc.stuckTimerSec = 0;
          this.updateNpcSpaceState(world, npc);
          if (npc.pendingDest) {
            const dest = npc.pendingDest;
            npc.activity = dest.arrivalActivity;
            if (dest.targetFacingAngle !== undefined) {
              npc.targetFacingAngle = dest.targetFacingAngle;
            } else if (dest.facingDir) {
              npc.targetFacingAngle = facingDirectionToAngle(dest.facingDir);
            } else {
              npc.targetFacingAngle = undefined;
            }
            if (
              dest.arrivalActivity === 'sitting' ||
              dest.arrivalActivity === 'sitting_table' ||
              (dest.seatFacing !== undefined && dest.arrivalActivity !== 'sleeping')
            ) {
              npc.locomotion.gait = 'seated';
            }
            npc.seatFacing = dest.seatFacing;
            npc.activityTarget = dest.targetLabel;
            npc.carriedProp = dest.targetCarriedProp ?? 'none';
            if (dest.targetBuildingId && npc.buildingId === dest.targetBuildingId) {
              npc.roleInBuilding = dest.targetRole ?? npc.roleInBuilding;
              npc.roomKind = dest.targetRoomKind ?? npc.roomKind;
              npc.stationPropId = dest.stationPropId ?? null;
              if (dest.isCityVenueStaff !== undefined) {
                npc.isCityVenueStaff = dest.isCityVenueStaff;
              }
            }
            npc.idleRemainingSec = dest.durationSec;
            npc.pendingDest = null;
          } else if (shouldShelter && npc.buildingId === null) {
            this.placeNpcInsideHomeShelter(world, npc, isNight);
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
      if (
        npc.buildingId === null &&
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
            activePositions,
            avoidance,
          );
          continue;
        }
      }

      // Stationary NPC: apply smooth deceleration, pose settlement, and outdoor avoidance
      this.stepStationaryNpc(world, npc, effectiveDt, avoidance);

      // Keep active conversation group members focused until their group timer ends
      if (npc.activity === 'conversing_npc' && npc.conversingGroupId !== null) {
        continue;
      }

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

      // If indoor resident during morning/day dry weather and macro-schedule says go out, step out naturally
      if (!shouldShelter && npc.buildingId !== null && npc.roleInBuilding === 'resident') {
        const rec = census.byId.get(npc.id);
        if (rec) {
          const slot = evaluateResidentMacroSchedule(
            rec,
            day,
            hour,
            weatherKind,
            macroIndex,
            this.seedHash,
          );
          if (slot.isIndoors && slot.buildingId === npc.homeBuildingId) {
            npc.activity = slot.activity;
            npc.carriedProp = slot.carriedProp;
            npc.seatFacing = slot.seatFacing;
            npc.idleRemainingSec = 14;
            continue;
          }
        }
      }

      // If worker whose shift ended, walk home
      if (!isOnDutyWorker && npc.roleInBuilding === 'worker' && npc.buildingId !== null) {
        npc.isCityVenueStaff = false;
        const shelter = this.createHomeShelterDestination(world, npc, isNight);
        pathBudget.used += 1;
        const pathHome = this.computeSmoothNpcPath(
          world,
          npc,
          shelter.dest,
          HOME_PATH_MAX_EXPANDED,
          npc.homeBuildingId,
        );
        if (pathHome.length > 0) {
          npc.path = pathHome;
          npc.stuckTimerSec = 0;
          npc.activity = 'walking';
          npc.pendingDest = shelter.pending;
          continue;
        }
      }

      npc.activity = 'idle';
      npc.seatFacing = undefined;
      npc.targetFacingAngle = undefined;
      npc.activityTarget = undefined;
      npc.carriedProp = 'none';

      if (shouldShelter) {
        const shelter = this.createHomeShelterDestination(world, npc, isNight);
        if (npc.buildingId === npc.homeBuildingId) {
          this.placeNpcInsideHomeShelter(world, npc, isNight);
        } else {
          pathBudget.used += 1;
          const pathHome = this.computeSmoothNpcPath(
            world,
            npc,
            shelter.dest,
            HOME_PATH_MAX_EXPANDED,
            npc.homeBuildingId,
          );
          if (pathHome.length > 0) {
            npc.path = pathHome;
            npc.stuckTimerSec = 0;
            npc.activity = 'walking';
            npc.pendingDest = shelter.pending;
          } else {
            this.placeNpcInsideHomeShelter(world, npc, isNight);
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
          hour,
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
          pick.pending.targetBuildingId ?? undefined,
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
      for (const npc of this.npcs.values()) {
        if (!npc.walkedThisStep || npc.activity !== 'walking' || npc.path.length === 0) {
          continue;
        }
        const netDist = Math.hypot(npc.x - npc.prevStepX, npc.y - npc.prevStepY);
        if (netDist < 0.02 * effectiveDt) {
          npc.stuckTimerSec += effectiveDt;
          // Break symmetric sidewalk crowd clumps around a shared intermediate waypoint
          // NEVER on road asphalt and NEVER across a doorway / interior boundary!
          const curTileNpc = world.getTile(Math.round(npc.x), Math.round(npc.y));
          const curIsRoad = curTileNpc === 'road' || curTileNpc === 'bridge';
          if (!curIsRoad && npc.path.length > 1 && npc.stuckTimerSec >= 0.45) {
            const wp0 = npc.path[0]!;
            const wp1 = npc.path[1]!;
            const distWp0 = Math.hypot(wp0.tx - npc.x, wp0.ty - npc.y);
            const nextTile = world.getTile(wp1.tx, wp1.ty);
            const nextIsRoad = nextTile === 'road' || nextTile === 'bridge';
            const crossesInteriorBoundary =
              world.isInteriorTile(wp0.tx, wp0.ty) !== world.isInteriorTile(wp1.tx, wp1.ty);
            const edgeBetween = world.getEdgeBetween(wp0.tx, wp0.ty, wp1.tx, wp1.ty);
            const crossesDoor =
              edgeBetween === 'door_closed' ||
              edgeBetween === 'door_open' ||
              edgeBetween === 'door_locked';
            if (
              !crossesInteriorBoundary &&
              !crossesDoor &&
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
            const targetBldg = npc.pendingDest?.targetBuildingId ?? undefined;
            const replanned = this.computeSmoothNpcPath(
              world,
              npc,
              finalGoal,
              npc.pendingDest?.goingHome ? HOME_PATH_MAX_EXPANDED : ACTIVITY_PATH_MAX_EXPANDED,
              targetBldg,
            );
            npc.path = replanned;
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
   * Hard deterministic positional separation for active NPCs using the O(N) spatial hash.
   * Strictly partitioned by `(a.buildingId ?? null) === (b.buildingId ?? null)` so indoor NPCs
   * never push outdoor sidewalk pedestrians toward asphalt (KS-C protection).
   */
  public resolveNpcOverlaps(world: WorldMap, minDist = NPC_HARD_SEP_MIN_DIST): void {
    const activeNpcs = this.sepOutdoorNpcsScratch;
    activeNpcs.length = 0;
    for (const n of this.npcs.values()) {
      if (n.activity !== 'at_home') {
        activeNpcs.push(n);
      }
    }
    if (activeNpcs.length < 2) {
      activeNpcs.length = 0;
      return;
    }

    activeNpcs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    const resolveSpaceId = (n: InternalNpc): string | null => {
      const rtx = Math.round(n.x);
      const rty = Math.round(n.y);
      return world.isInteriorTile(rtx, rty)
        ? (world.getBuildingAt(rtx, rty)?.id ?? n.buildingId ?? null)
        : null;
    };

    const positions = this.stepOutdoorPositionsScratch;
    for (let i = 0; i < activeNpcs.length; i += 1) {
      const n = activeNpcs[i]!;
      const spaceId = resolveSpaceId(n);
      const slot = positions[i];
      if (slot) {
        slot.id = n.id;
        slot.x = n.x;
        slot.y = n.y;
        slot.buildingId = spaceId;
      } else {
        positions.push({ id: n.id, x: n.x, y: n.y, buildingId: spaceId });
      }
    }
    positions.length = activeNpcs.length;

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
      const prevBldg = resolveSpaceId(target);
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
      // Never push an indoor NPC out through a wall or an outdoor NPC inside a building
      const nextBldg = world.isInteriorTile(Math.round(res.x), Math.round(res.y))
        ? (world.getBuildingAt(Math.round(res.x), Math.round(res.y))?.id ?? null)
        : null;
      if (prevBldg !== null && nextBldg !== prevBldg) {
        return false;
      }
      target.x = res.x;
      target.y = res.y;
      target.tileX = Math.round(target.x);
      target.tileY = Math.round(target.y);
      return Math.hypot(target.x - prevX, target.y - prevY) > 1e-4;
    };

    for (let aIdx = 0; aIdx < activeNpcs.length; aIdx += 1) {
      const a = activeNpcs[aIdx]!;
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
        const b = activeNpcs[bIdx]!;
        const snapB = positions[bIdx]!;
        // Strictly partition separation by actual physical building space so indoor NPCs never push sidewalk pedestrians
        if ((snapA.buildingId ?? null) !== (snapB.buildingId ?? null)) {
          continue;
        }
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDistSq) {
          continue;
        }

        const aAnchored = ANCHORED_NPC_ACTIVITIES.has(a.activity);
        const bAnchored = ANCHORED_NPC_ACTIVITIES.has(b.activity);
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

    activeNpcs.length = 0;
  }

  /**
   * Alerts nearby outdoor NPCs when the player honks the car horn.
   * Never interrupts NPCs currently in dialogue or sheltered indoors (INV-BIZ-08).
   */
  public reactToCarHorn(carX: number, carY: number, radius = 8.5): number {
    let alertedCount = 0;
    for (const npc of this.npcs.values()) {
      if (npc.activity === 'at_home' || npc.activity === 'talking' || npc.buildingId !== null) {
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

  private buildNpcCanStep(
    world: WorldMap,
    npc: InternalNpc,
    targetBuildingId?: string,
  ): (fx: number, fy: number, nx: number, ny: number) => boolean {
    const allowedBuildings = new Set<string>();
    if (npc.buildingId) {
      allowedBuildings.add(npc.buildingId);
    }
    if (targetBuildingId) {
      allowedBuildings.add(targetBuildingId);
    }
    const ownHomeDoorEdgeKey = this.getNpcOwnLockedDoorEdgeKey(world, npc);

    return (fx: number, fy: number, nx: number, ny: number): boolean => {
      if (!world.isWalkable(nx, ny)) {
        return false;
      }
      if (world.isInteriorTile(nx, ny)) {
        const b = world.getBuildingAt(nx, ny);
        if (!b || !allowedBuildings.has(b.id)) {
          return false;
        }
      }
      if (world.canStepBetween(fx, fy, nx, ny)) {
        return true;
      }
      if (ownHomeDoorEdgeKey !== undefined) {
        const stepKey = getEdgeKeyBetween(fx, fy, nx, ny);
        if (stepKey === ownHomeDoorEdgeKey) {
          return true;
        }
      }
      return false;
    };
  }

  private smoothNpcPathRespectingCrosswalks(
    world: WorldMap,
    startX: number,
    startY: number,
    raw: ReadonlyArray<TileCoord>,
    dest: TileCoord,
    poiIndex: CityPoiIndex,
    allowRoadEmergency: boolean,
    canStepOverride?: (fx: number, fy: number, nx: number, ny: number) => boolean,
  ): TileCoord[] {
    if (raw.length === 0) {
      return [];
    }
    const canStep =
      canStepOverride ??
      ((fx: number, fy: number, nx: number, ny: number) => world.canStepBetween(fx, fy, nx, ny));
    const isWalkable = (tx: number, ty: number) => world.isWalkable(tx, ty);
    const isSmoothableTile = (tx: number, ty: number) =>
      world.isWalkable(tx, ty) &&
      !world.isInteriorTile(tx, ty) &&
      getNpcStepCost(world, tx, ty, tx, ty, poiIndex.crosswalkKeys, allowRoadEmergency) <= 1.5;

    const isCwTile = (t: TileCoord): boolean =>
      poiIndex.crosswalkKeys.has(numericCoordKey(t.tx, t.ty));
    const isInterior = (t: TileCoord): boolean => world.isInteriorTile(t.tx, t.ty);
    const isDoorEdge = (a: TileCoord, b: TileCoord): boolean => {
      const e = world.getEdgeBetween(a.tx, a.ty, b.tx, b.ty);
      return e === 'door_closed' || e === 'door_open' || e === 'door_locked';
    };

    const out: TileCoord[] = [];
    let segStartX = startX;
    let segStartY = startY;
    let segTiles: TileCoord[] = [];
    let segIsInterior = false;
    const startCoord = { tx: Math.round(startX), ty: Math.round(startY) };
    let prevCoord = startCoord;
    let prevInCw = isCwTile(startCoord);
    let prevInInterior = isInterior(startCoord);

    const pushUnique = (wp: TileCoord): void => {
      const last = out[out.length - 1];
      if (!last || last.tx !== wp.tx || last.ty !== wp.ty) {
        out.push(wp);
      }
    };

    const flushSegment = (exactEnd?: TileCoord): void => {
      if (segTiles.length === 0) return;
      if (segIsInterior) {
        // Pure interior segments use orthogonal waypoints (collinear runs merged) to never clip furniture AABBs
        let runPrev = { tx: Math.round(segStartX), ty: Math.round(segStartY) };
        for (let k = 0; k < segTiles.length; k += 1) {
          const cur = segTiles[k]!;
          const next = segTiles[k + 1];
          if (next) {
            const dx1 = Math.sign(cur.tx - runPrev.tx);
            const dy1 = Math.sign(cur.ty - runPrev.ty);
            const dx2 = Math.sign(next.tx - cur.tx);
            const dy2 = Math.sign(next.ty - cur.ty);
            if (dx1 === dx2 && dy1 === dy2 && !isDoorEdge(cur, next)) {
              runPrev = cur;
              continue;
            }
          }
          pushUnique(cur);
          runPrev = cur;
        }
        const endPt = segTiles[segTiles.length - 1]!;
        segStartX = endPt.tx;
        segStartY = endPt.ty;
        segTiles = [];
        return;
      }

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
        pushUnique(wp);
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
      const crossedDoor = isDoorEdge(prevCoord, curr);

      if (i > 0 && currInCw !== prevInCw) {
        if (!prevInCw && currInCw) {
          flushSegment();
          segIsInterior = currInInterior;
          segTiles.push(curr);
        } else {
          segTiles.push(curr);
          flushSegment();
          segIsInterior = currInInterior;
        }
      } else if (currInInterior !== prevInInterior || crossedDoor) {
        // Anchor EVERY doorway threshold (including i === 0 and interior partition doors)
        flushSegment();
        segIsInterior = currInInterior;
        segTiles.push(curr);
        flushSegment();
      } else {
        if (segTiles.length === 0) {
          segIsInterior = currInInterior;
        }
        segTiles.push(curr);
      }
      prevCoord = curr;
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
    targetBuildingId?: string,
  ): TileCoord[] {
    const { poiIndex } = this.ensureWorldIndex(world);
    const allowRoadEmergency = npc.combatState === 'fleeing' || npc.combatState === 'fighting';
    const destBldgId =
      targetBuildingId ??
      (world.isInteriorTile(dest.tx, dest.ty) ? world.getBuildingAt(dest.tx, dest.ty)?.id : undefined);
    const canStep = this.buildNpcCanStep(world, npc, destBldgId);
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
      if (valid) {
        startTile = valid;
      }
    }

    const raw = findPath(canStep, startTile, dest, maxExpanded, stepCost);
    if (raw.length === 0) {
      return [];
    }

    // Post-A* zero-jaywalk filter: reject calm paths containing non-crosswalk road tiles
    const startsOnBadRoad = isNonCrosswalkRoadTile(
      world,
      startTile.tx,
      startTile.ty,
      poiIndex.crosswalkKeys,
    );
    if (!allowRoadEmergency && !startsOnBadRoad) {
      for (let i = 0; i < raw.length; i += 1) {
        const pt = raw[i]!;
        if (isNonCrosswalkRoadTile(world, pt.tx, pt.ty, poiIndex.crosswalkKeys)) {
          return [];
        }
      }
    }

    return this.smoothNpcPathRespectingCrosswalks(
      world,
      npc.x,
      npc.y,
      raw,
      dest,
      poiIndex,
      allowRoadEmergency,
      canStep,
    );
  }

  private computeLocalAvoidance(
    world: WorldMap,
    npc: InternalNpc,
    outdoorPositions: ReadonlyArray<{ id: string; x: number; y: number; buildingId?: string | null }>,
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

    // 1. Deterministic O(N) spatial-hashed NPC-NPC Separation (strictly partitioned by buildingId)
    if (sepScale > 0) {
      const sep = queryNpcSeparation(
        npc.id,
        npc.x,
        npc.y,
        sepScale,
        outdoorPositions,
        this.sepGrid,
        this.sepCandidateIndicesScratch,
        npc.buildingId,
      );
      avoidVx += sep.vx;
      avoidVy += sep.vy;
    }

    if (avoidance) {
      const playerBldgId = world.isInteriorTile(
        Math.round(avoidance.playerX),
        Math.round(avoidance.playerY),
      )
        ? (world.getBuildingAt(Math.round(avoidance.playerX), Math.round(avoidance.playerY))?.id ??
          null)
        : null;
      const sameSpaceAsPlayer = (npc.buildingId ?? null) === playerBldgId;

      // 2. NPC-Player Yielding & Head Look (only in same interior/outdoor space, never overriding sleep/social gaze)
      if (sameSpaceAsPlayer && npc.activity !== 'sleeping') {
        const pDx = npc.x - avoidance.playerX;
        const pDy = npc.y - avoidance.playerY;
        const pDistSq = pDx * pDx + pDy * pDy;
        if (pDistSq < 3.5 * 3.5) {
          const pDist = Math.sqrt(pDistSq);
          if (pDist > 1e-3 && npc.activity !== 'conversing_npc') {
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
      }

      // 3. NPC-Car Projected Trajectory Evasion (strictly outdoors — indoor NPCs behind walls never evade street cars!)
      const trafficCars = avoidance.trafficCars;
      const totalCars = npc.buildingId !== null ? 0 : 1 + (trafficCars ? trafficCars.length : 0);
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

        const canDisplace =
          isWalking ||
          npc.activity === 'idle' ||
          npc.activity === 'conversing_npc' ||
          npc.activity === 'plaza_social' ||
          distToCar < 1.2;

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
    const isIndoorsSettled = npc.buildingId !== null && npc.alertTimer <= 0;
    const { avoidVx, avoidVy, isEvadingCar, lookTargetAngle, alertFacingAngle } = isIndoorsSettled
      ? {
          avoidVx: 0,
          avoidVy: 0,
          isEvadingCar: false,
          lookTargetAngle: undefined,
          alertFacingAngle: undefined,
        }
      : this.computeLocalAvoidance(world, npc, [], avoidance, false);
    const { poiIndex } = this.ensureWorldIndex(world);

    const isSeated =
      !isEvadingCar &&
      npc.activity !== 'sleeping' &&
      (npc.activity === 'sitting' ||
        npc.activity === 'sitting_table' ||
        (npc.seatFacing !== undefined &&
          (npc.activity === 'working_desk' ||
            npc.activity === 'home_routine' ||
            npc.activity === 'conversing_npc')));
    const desiredFacingAngle =
      isSeated && npc.seatFacing && npc.targetFacingAngle === undefined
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

    const colOpts = this.buildNpcCollisionOptions(world, npc, avoidance);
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
                  colOpts,
                )
              : resolvePersonWorldCollision(world, nx, ny, vx, vy, colOpts);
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
    if (
      npc.nodTimer > 0 &&
      npc.locomotion.speed < 0.15 &&
      !isSeated &&
      npc.activity !== 'sleeping'
    ) {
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
    outdoorPositions: ReadonlyArray<{ id: string; x: number; y: number; buildingId?: string | null }>,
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
    const allowCrosswalkMove = onRoadOrBridge || intendsCrosswalkEntry;
    const colOpts = this.buildNpcCollisionOptions(world, npc, avoidance);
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
                  colOpts,
                )
              : resolvePersonWorldCollision(world, nx, ny, vx, vy, colOpts);
          subPrevX = out.x;
          subPrevY = out.y;
          return out;
        },
      },
      effectiveDt,
    );

    const prevDiscreteX = npc.tileX;
    const prevDiscreteY = npc.tileY;
    npc.x = res.x;
    npc.y = res.y;
    npc.tileX = Math.round(npc.x);
    npc.tileY = Math.round(npc.y);

    // Belt-and-suspenders NPC door auto-open on discrete tile crossing
    if (
      avoidance?.onAutoOpenDoor &&
      (npc.tileX !== prevDiscreteX || npc.tileY !== prevDiscreteY) &&
      Math.abs(npc.tileX - prevDiscreteX) + Math.abs(npc.tileY - prevDiscreteY) === 1
    ) {
      const edge = world.getEdgeBetween(prevDiscreteX, prevDiscreteY, npc.tileX, npc.tileY);
      const eKey = getEdgeKeyBetween(prevDiscreteX, prevDiscreteY, npc.tileX, npc.tileY);
      const ownLocked = this.getNpcOwnLockedDoorEdgeKey(world, npc);
      if (
        eKey &&
        (edge === 'door_closed' ||
          edge === 'door_open' ||
          (edge === 'door_locked' && ownLocked === eKey))
      ) {
        const dx = npc.tileX - prevDiscreteX;
        const dy = npc.tileY - prevDiscreteY;
        const side: EdgeSide = dy !== 0 ? 'north' : 'west';
        const etx = dx === 1 ? npc.tileX : prevDiscreteX;
        const ety = dy === 1 ? npc.tileY : prevDiscreteY;
        avoidance.onAutoOpenDoor(eKey, etx, ety, side);
      }
    }

    this.updateNpcSpaceState(world, npc);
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
    hour: number,
    preferredKinds?: ReadonlySet<BuildingKind>,
    preferWorkplace = false,
  ): DestinationPick | null {
    const { poiIndex, macroIndex } = this.ensureWorldIndex(world);
    const cityShops = poiIndex.shopsByCity[npc.homeCityId];
    if (cityShops.length === 0) {
      return null;
    }

    const occupiedInterior = new Set<string>();
    const occupantsByBldg = new Map<string, number>();
    for (const other of this.npcs.values()) {
      if (other.id === npc.id) continue;
      if (other.buildingId) {
        occupiedInterior.add(`${other.tileX},${other.tileY}`);
        occupantsByBldg.set(other.buildingId, (occupantsByBldg.get(other.buildingId) ?? 0) + 1);
      } else if (other.pendingDest?.targetBuildingId && other.path.length > 0) {
        const last = other.path[other.path.length - 1]!;
        occupiedInterior.add(`${last.tx},${last.ty}`);
        occupantsByBldg.set(
          other.pendingDest.targetBuildingId,
          (occupantsByBldg.get(other.pendingDest.targetBuildingId) ?? 0) + 1,
        );
      }
    }

    const candidates: BuildingFootprint[] = [];
    for (const b of cityShops) {
      if (!isVenueOpenAtHour(b.kind, hour)) {
        continue;
      }
      const { tx, ty } = b.doorTile;
      if (
        Math.hypot(tx - npc.homeDoorTile.tx, ty - npc.homeDoorTile.ty) >
        ACTIVITY_SEARCH_RADIUS_TILES
      ) {
        continue;
      }
      const catalog = macroIndex.catalogByBuilding.get(b.id);
      if (!catalog || catalog.customerStations.length === 0) {
        continue;
      }
      const curOcc = occupantsByBldg.get(b.id) ?? 0;
      if (curOcc >= catalog.maxOccupants) {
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
    const catalog = macroIndex.catalogByBuilding.get(shop.id);
    if (!catalog) {
      return null;
    }

    const freeStations = catalog.customerStations.filter(
      (st) =>
        !(st.tx === npc.tileX && st.ty === npc.tileY) &&
        !occupiedInterior.has(`${st.tx},${st.ty}`),
    );
    const chosenStation =
      freeStations.length > 0
        ? freeStations[Math.floor(rng() * freeStations.length)]!
        : catalog.customerStations[0];
    if (!chosenStation) {
      return null;
    }

    return {
      dest: { tx: chosenStation.tx, ty: chosenStation.ty },
      pending: {
        arrivalActivity: chosenStation.activity,
        targetFacingAngle: chosenStation.facingAngle,
        seatFacing: chosenStation.seatFacing,
        targetLabel: shop.name,
        durationSec: 10 + rng() * 12,
        targetBuildingId: shop.id,
        targetRoomKind: chosenStation.roomKind,
        targetRole: 'customer',
        targetCarriedProp: chosenStation.carriedProp,
        stationPropId: chosenStation.propId ?? null,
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
      this.detachFromSocialGroup(npcId, false);
      if (npc.activity !== 'talking') {
        npc.preTalkState = {
          activity: npc.activity,
          activityTarget: npc.activityTarget,
          seatFacing: npc.seatFacing,
          targetFacingAngle: npc.targetFacingAngle,
          facingAngle: npc.locomotion.facingAngle,
          buildingId: npc.buildingId,
          roomKind: npc.roomKind,
          roleInBuilding: npc.roleInBuilding,
          carriedProp: npc.carriedProp,
        };
      }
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
      const saved = npc.preTalkState;
      npc.preTalkState = undefined;
      if (
        saved &&
        (saved.activity === 'working_counter' ||
          saved.activity === 'working_desk' ||
          saved.activity === 'cooking' ||
          saved.activity === 'sitting_table' ||
          saved.activity === 'browsing_shop' ||
          saved.activity === 'home_routine' ||
          saved.activity === 'sleeping')
      ) {
        npc.activity = saved.activity;
        npc.activityTarget = saved.activityTarget;
        npc.seatFacing = saved.seatFacing;
        npc.targetFacingAngle = saved.targetFacingAngle ?? saved.facingAngle;
        npc.carriedProp = saved.carriedProp;
        npc.locomotion.facingAngle = saved.facingAngle;
        npc.locomotion.lookAngle = saved.facingAngle;
        npc.facingDir = vectorToFacingDirection(
          Math.cos(saved.facingAngle),
          Math.sin(saved.facingAngle),
        );
        if (
          saved.activity === 'sitting_table' ||
          (saved.seatFacing !== undefined && saved.activity !== 'sleeping')
        ) {
          npc.locomotion.gait = 'seated';
        }
        npc.idleRemainingSec = saved.roleInBuilding === 'worker' ? 20 : 8;
      } else {
        npc.activity = 'idle';
        npc.idleRemainingSec = 2.5;
      }
    }
  }

  /**
   * Zero-allocation proximity check used for NPC door auto-close clearance.
   */
  public isAnyNpcNear(x: number, y: number, radius: number): boolean {
    const rSq = radius * radius;
    for (const npc of this.npcs.values()) {
      if (npc.activity === 'at_home') {
        continue;
      }
      const dx = npc.x - x;
      const dy = npc.y - y;
      if (dx * dx + dy * dy < rSq) {
        return true;
      }
    }
    return false;
  }

  /**
   * Returns a reusable scratch array of strictly OUTDOOR NPC positions (`{ x, y }`).
   * Indoor NPCs behind walls are excluded so street traffic never brakes for shop workers or residents.
   */
  public getOutdoorPositions(world?: WorldMap): ReadonlyArray<{ x: number; y: number }> {
    let count = 0;
    for (const npc of this.npcs.values()) {
      if (
        npc.activity === 'at_home' ||
        npc.buildingId !== null ||
        (world && world.isInteriorTile(npc.tileX, npc.tileY))
      ) {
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

  /**
   * Returns deterministic status of residents living at `buildingId` (for realistic `door_knock` responses).
   */
  public getHouseResidentsStatus(
    world: WorldMap,
    buildingId: string,
    hour: number,
    day = 1,
    weather?: WeatherState,
  ): HouseResidentsStatus {
    const { census, macroIndex } = this.ensureWorldIndex(world);
    const bldg = macroIndex.buildingsById.get(buildingId);
    const weatherKind = weather?.kind ?? 'clear';
    const residents: HouseResidentKnockInfo[] = [];

    for (const rec of census.residents) {
      if (rec.homeBuildingId !== buildingId) {
        continue;
      }
      const active = this.npcs.get(rec.residentId);
      if (active) {
        const isHome = active.buildingId === buildingId;
        const isSleeping = isHome && active.activity === 'sleeping';
        residents.push({
          residentId: rec.residentId,
          name: rec.persona.name,
          occupation: rec.persona.occupation,
          isHome,
          isSleeping,
          activity: active.activity,
        });
      } else {
        const slot = evaluateResidentMacroSchedule(
          rec,
          day,
          hour,
          weatherKind,
          macroIndex,
          this.seedHash,
        );
        const isHome = slot.isIndoors && slot.buildingId === buildingId;
        residents.push({
          residentId: rec.residentId,
          name: rec.persona.name,
          occupation: rec.persona.occupation,
          isHome,
          isSleeping: isHome && slot.activity === 'sleeping',
          activity: slot.activity,
        });
      }
      if (residents.length >= 4) {
        break;
      }
    }

    const anyHome = residents.some((r) => r.isHome);
    const anyAwakeHome = residents.some((r) => r.isHome && !r.isSleeping);
    return {
      buildingId,
      buildingName: bldg?.name ?? 'Residência',
      residents,
      anyHome,
      anyAwakeHome,
    };
  }

  /**
   * Computes transient ambient room lighting (`${buildingId}:${roomKind}`) for open commercial
   * venues and occupied awake neighbor homes without polluting player-owned `litRooms`.
   */
  public getAmbientLitRooms(world: WorldMap, hour: number, weather?: WeatherState): string[] {
    const { macroIndex } = this.ensureWorldIndex(world);
    const h = ((hour % 24) + 24) % 24;
    const isDimWeather =
      weather?.kind === 'rain' || weather?.kind === 'storm' || weather?.kind === 'overcast';
    const isDarkOrDusk = h >= 17.5 || h < 7.0;
    const result = new Set<string>();

    // Awake occupants light their current room when it's dusk/night/dim (commercial venues lit whenever open)
    for (const npc of this.npcs.values()) {
      if (npc.buildingId === null || npc.roomKind === null || npc.activity === 'sleeping') {
        continue;
      }
      const b = macroIndex.buildingsById.get(npc.buildingId);
      if (!b || b.kind === 'player_home') {
        continue;
      }
      if (!isResidentialBuildingKind(b.kind)) {
        if (isVenueOpenAtHour(b.kind, h)) {
          result.add(roomKey(b.id, npc.roomKind));
        }
      } else if (isDarkOrDusk || isDimWeather) {
        result.add(roomKey(b.id, npc.roomKind));
      }
    }

    return Array.from(result).sort();
  }

  /**
   * Computes transient active appliance prop IDs currently operated by hydrated NPCs
   * without polluting player-owned `activeAppliances`.
   */
  public getAmbientActiveAppliances(world: WorldMap): string[] {
    this.ensureWorldIndex(world);
    const result = new Set<string>();
    for (const npc of this.npcs.values()) {
      if (
        npc.buildingId !== null &&
        npc.stationPropId !== null &&
        (npc.activity === 'cooking' ||
          npc.activity === 'working_counter' ||
          npc.activity === 'home_routine')
      ) {
        result.add(npc.stationPropId);
      }
    }
    return Array.from(result).sort();
  }

  /**
   * Zero-clone spatial query of collidable NPCs near the player in the same building space.
   * Avoids allocating/sorting full NpcSnapshot objects inside hot movement substeps.
   */
  public getCollidableNpcPositions(
    playerX: number,
    playerY: number,
    playerSpaceId: string | null,
    skipNpcId: string | null,
    ignorePath: ReadonlyArray<TileCoord> | null,
    finalInteractionWp: TileCoord | null,
  ): Array<{ x: number; y: number; radius?: number }> {
    const out: Array<{ x: number; y: number; radius?: number }> = [];
    for (const npc of this.npcs.values()) {
      if (
        npc.activity === 'at_home' ||
        npc.activity === 'sitting' ||
        npc.activity === 'sitting_table' ||
        npc.activity === 'sleeping'
      ) {
        continue;
      }
      if ((npc.buildingId ?? null) !== playerSpaceId) {
        continue;
      }
      if (skipNpcId && npc.id === skipNpcId) {
        continue;
      }
      if (Math.abs(npc.x - playerX) >= 2.2 || Math.abs(npc.y - playerY) >= 2.2) {
        continue;
      }
      if (
        ignorePath &&
        ignorePath.length > 0 &&
        ignorePath.some((wp) => Math.hypot(npc.x - wp.tx, npc.y - wp.ty) < 0.85)
      ) {
        continue;
      }
      if (
        finalInteractionWp &&
        Math.hypot(npc.x - finalInteractionWp.tx, npc.y - finalInteractionWp.ty) < 0.85
      ) {
        continue;
      }
      out.push({ x: npc.x, y: npc.y, radius: 0.24 });
    }
    return out;
  }

  public getSnapshots(): NpcSnapshot[] {
    const active: InternalNpc[] = [];
    for (const npc of this.npcs.values()) {
      if (npc.activity !== 'at_home') {
        active.push(npc);
      }
    }
    // Order nearby outdoor NPCs FIRST so legacy callers picking npcs[0] get a reachable outdoor neighbor
    const px = this.lastPlayerTx;
    const py = this.lastPlayerTy;
    active.sort((a, b) => {
      const aOutdoor = a.buildingId === null ? 0 : 1;
      const bOutdoor = b.buildingId === null ? 0 : 1;
      if (aOutdoor !== bOutdoor) {
        return aOutdoor - bOutdoor;
      }
      const da = (a.x - px) * (a.x - px) + (a.y - py) * (a.y - py);
      const db = (b.x - px) * (b.x - px) + (b.y - py) * (b.y - py);
      if (Math.abs(da - db) > 1e-6) {
        return da - db;
      }
      return a.censusIndex - b.censusIndex;
    });
    return active.map((npc) => this.toSnapshot(npc));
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
      speedTilesPerSec: loc.speed,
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
      buildingId: npc.buildingId,
      roomKind: npc.roomKind,
      roleInBuilding: npc.roleInBuilding,
      carriedProp: npc.carriedProp,
      ...(npc.conversingPartnerId ? { conversingPartnerId: npc.conversingPartnerId } : {}),
      ...(npc.seatFacing ? { seatFacing: npc.seatFacing } : {}),
      ...(npc.activityTarget ? { activityTarget: npc.activityTarget } : {}),
      ...(npc.alertTimer > 0 ? { alertTimer: Math.round(npc.alertTimer * 100) / 100 } : {}),
      health: npc.health,
      combatState: npc.combatState,
      ...(npc.socialCue !== 'none' ? { socialCue: npc.socialCue } : {}),
    };
  }
}
