import type {
  CarState,
  TrafficDriverAppearance,
  TrafficVehicleSnapshot,
} from '../entities/types.js';
import type { ResidentRecord } from '../npcs/population.js';
import {
  applyDirectionalZoneDamage,
  clampCarHealth,
  computeZoneWeightedHealth,
  createDefaultCarDamageZones,
  type CarDamageZones,
} from '../physics/carCondition.js';
import {
  type DynamicVehicleCollider,
  resolveVehicleWorldCollision,
} from '../physics/collision.js';
import {
  cardinalFacingToHeading,
  getParkedVehicleCollider,
  getVehicleDimensions,
  getVehicleMass,
} from '../physics/colliders.js';
import type { VehicleTierId } from '../progression/upgrades.js';
import {
  PARKED_PLAYER_SPEED_THRESHOLD,
  STANDARD_HOLD_FORWARD_MARGIN,
  WIDE_HOLD_FORWARD_MARGIN,
  computePlayerCarLateralThreshold,
  computeWidePassSpeedCap,
  findClearBypassOffset,
  isWideTrafficVehicle,
  separateTrafficFromParkedPlayerCar,
} from './trafficBypassAndClearance.js';
import {
  VEHICLE_MAX_STEER_RAD,
  VEHICLE_WHEELBASE,
  VEHICLE_WHEEL_RADIUS,
  createDefaultCarState,
  wrapVehicleAngle,
} from '../physics/vehiclePhysics.js';
import { hashCoords, hashSeed } from '../rng/prng.js';
import type { WeatherState } from '../weather/weatherSystem.js';
import type { WorldMap } from '../world/chunkGenerator.js';
import type { StopLine } from '../world/crosswalks.js';
import {
  FIXED_ROAD_SPLINES,
  RoadSplineSpec,
  getCityAtTile,
  getCityContainingTile,
  sampleRoadSpline,
} from '../world/fixedWorld.js';
import { getTrafficLightPhase } from '../world/streetscape.js';
import {
  CityId,
  ParkedVehicle,
  ParkedVehicleKind,
  StreetProp,
  WORLD_SIZE_TILES,
  isDrivableRoadTile,
} from '../world/types.js';

export const MAX_ACTIVE_TRAFFIC_CARS = 12;
export const TRAFFIC_LANE_OFFSET = 1.0;
export const TRAFFIC_SPAWN_MIN_DIST = 24;
export const TRAFFIC_SPAWN_MAX_DIST = 52;
export const TRAFFIC_INITIAL_MIN_DIST = 12;
export const TRAFFIC_INITIAL_MAX_DIST = 42;
export const TRAFFIC_DESPAWN_DIST = 60;

const TRAFFIC_SAMPLE_STEP_S = 1.0;
const TRAFFIC_MIN_GAP_CAR = 2.8;
const TRAFFIC_MIN_GAP_PLAYER_CAR = 2.6;
const TRAFFIC_MIN_GAP_PLAYER_FOOT = 3.2;
const TRAFFIC_MIN_GAP_PEDESTRIAN = 2.8;
const TRAFFIC_MAX_ACCEL = 4.2;
const TRAFFIC_COMFORT_DECEL = 7.5;
const TRAFFIC_EMERGENCY_DECEL = 16.0;
const TRAFFIC_DEADLOCK_SECONDS = 12.0;
const TRAFFIC_TURN_BLEND_SECONDS = 0.25;
const TRAFFIC_RECOVERY_BLEND_SECONDS = 0.8;
const TRAFFIC_TURN_HIGH_CURVATURE = 0.14;
const TRAFFIC_TURN_MIN_LANE_OFFSET = 0.72;
const TRAFFIC_TURN_EXIT_LEAD_TILES = 2.6;
const TRAFFIC_JUNCTION_OCCUPANCY_RADIUS = 3.5;
const TRAFFIC_SIGNAL_LOOKAHEAD_S = 8.0;

const TRAFFIC_VEHICLE_KINDS: ReadonlyArray<ParkedVehicleKind> = [
  'sedan',
  'sedan',
  'sedan',
  'pickup',
  'van',
  'taxi',
  'delivery_truck',
];

const TRAFFIC_VEHICLE_COLORS: ReadonlyArray<number> = [
  0x2f527a, // Navy blue
  0x8c2d38, // Burgundy
  0xb8c0c8, // Silver
  0x2f6b48, // Forest green
  0xd8cfb8, // Sand beige
  0xe6eaee, // Pearl white
  0x3a404a, // Charcoal gray
  0x4b6584, // Slate blue
  0x9a5b32, // Copper brown
];

export interface RoadLaneSample {
  x: number;
  y: number;
  /** Unit forward tangent (for direction = +1) */
  tx: number;
  ty: number;
  /** Unit right-hand normal (for direction = +1): (-ty, tx) */
  nx: number;
  ny: number;
  /** Arc-length from spline start in tiles */
  s: number;
  /** Signed curvature d(theta)/ds */
  curvature: number;
}

export interface SplineJunctionLink {
  fromS: number;
  toSplineIndex: number;
  toS: number;
  toDir: 1 | -1;
}

export interface RoadLaneSpline {
  index: number;
  id: string;
  roadClass: RoadSplineSpec['roadClass'];
  halfWidth: number;
  totalLength: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  samples: RoadLaneSample[];
  junctions: SplineJunctionLink[];
}

export interface TrafficPedestrianItem {
  x: number;
  y: number;
}

export interface TrafficStepContext {
  elapsedMinutes: number;
  hour: number;
  weather: WeatherState;
  playerX: number;
  playerY: number;
  playerInCar: boolean;
  carX: number;
  carY: number;
  carHeading: number;
  carSpeed: number;
  carTierId?: VehicleTierId;
  pedestrians: ReadonlyArray<TrafficPedestrianItem>;
  residents: ReadonlyArray<ResidentRecord>;
}

interface InternalTrafficVehicle {
  id: string;
  numericId: number;
  kind: ParkedVehicleKind;
  color: number;
  driverPersonaId: string;
  driverName: string;
  driverAppearance: TrafficDriverAppearance;
  splineIndex: number;
  direction: 1 | -1;
  s: number;
  speed: number;
  cruiseFactor: number;
  x: number;
  y: number;
  heading: number;
  steeringAngle: number;
  vx: number;
  vy: number;
  angularVelocity: number;
  pitch: number;
  roll: number;
  wheelSpinPhase: number;
  brakeLightsOn: boolean;
  headlightsOn: boolean;
  stoppedTimer: number;
  junctionCooldown: number;
  turnBlendTimer: number;
  turnBlendDuration: number;
  blendOffsetX: number;
  blendOffsetY: number;
  turnArcActive: boolean;
  turnArcP0X: number;
  turnArcP0Y: number;
  turnArcP1X: number;
  turnArcP1Y: number;
  turnArcP2X: number;
  turnArcP2Y: number;
  turnArcStartS: number;
  turnArcEndS: number;
  turnArcLength: number;
  turnArcT: number;
  bypassOffset: number;
  accidentTimer?: number;
  knockVx?: number;
  knockVy?: number;
  health: number;
  damageZones: CarDamageZones;
  isCrashed: boolean;
  hazardLightsOn: boolean;
  turnSignal: 'none' | 'left' | 'right';
  skidIntensity: number;
}

/**
 * Clamps urban lane lateral offset slightly inward (±0.72) on high-curvature turns
 * (|dθ/ds| > 0.14) so outer rear corners never swing over sidewalk curbs while keeping
 * opposing traffic clearance (1.44 tiles = 2.88m > 2.18m truck width).
 */
export function computeEffectiveLaneOffset(
  roadClass: RoadSplineSpec['roadClass'],
  curvature: number,
): number {
  if (roadClass !== 'urban') {
    return TRAFFIC_LANE_OFFSET;
  }
  const absCurv = Math.abs(curvature);
  if (absCurv <= TRAFFIC_TURN_HIGH_CURVATURE) {
    return TRAFFIC_LANE_OFFSET;
  }
  const t = clamp((absCurv - TRAFFIC_TURN_HIGH_CURVATURE) / 0.16, 0, 1);
  return TRAFFIC_LANE_OFFSET + (TRAFFIC_TURN_MIN_LANE_OFFSET - TRAFFIC_LANE_OFFSET) * t;
}

export interface QuadraticTurnArc {
  p0x: number;
  p0y: number;
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
  endS: number;
  length: number;
  drivableScore: number;
  totalChecks: number;
}

export function evaluateQuadBezier(
  p0: number,
  p1: number,
  p2: number,
  t: number,
): number {
  const mt = 1 - t;
  return mt * mt * p0 + 2 * mt * t * p1 + t * t * p2;
}

export function evaluateQuadBezierDeriv(
  p0: number,
  p1: number,
  p2: number,
  t: number,
): number {
  return 2 * (1 - t) * (p1 - p0) + 2 * t * (p2 - p1);
}

/**
 * Constructs a deterministic 3-point quadratic Bezier turn arc routed through the
 * asphalt intersection center and validated against drivable road tiles (plus lateral
 * hull margin) so outer rear wheels never cut across sidewalk/grass corners.
 */
export function buildValidatedTurnArc(
  world: WorldMap,
  p0x: number,
  p0y: number,
  inFx: number,
  inFy: number,
  centerX: number,
  centerY: number,
  targetSpline: RoadLaneSpline,
  toS: number,
  toDir: 1 | -1,
): QuadraticTurnArc {
  const availableDist = toDir === 1 ? targetSpline.totalLength - 0.5 - toS : toS - 0.5;
  const exitLead = Math.max(0.4, Math.min(TRAFFIC_TURN_EXIT_LEAD_TILES, availableDist));
  const endS = clamp(toS + toDir * exitLead, 0.5, targetSpline.totalLength - 0.5);
  const endSample = evaluateRoadSplineAtS(targetSpline, endS);
  const outFx = endSample.tx * toDir;
  const outFy = endSample.ty * toDir;
  const outRx = -outFy;
  const outRy = outFx;
  const exitLaneOffset = computeEffectiveLaneOffset(targetSpline.roadClass, endSample.curvature);
  const p2x = clamp(endSample.x + outRx * exitLaneOffset, 1.0, WORLD_SIZE_TILES - 2.0);
  const p2y = clamp(endSample.y + outRy * exitLaneOffset, 1.0, WORLD_SIZE_TILES - 2.0);

  const candidates: Array<[number, number]> = [];

  // Candidate 1: exact asphalt intersection center (guaranteed road interior anchor)
  const clampedCenterX = clamp(centerX, 1.0, WORLD_SIZE_TILES - 2.0);
  const clampedCenterY = clamp(centerY, 1.0, WORLD_SIZE_TILES - 2.0);
  candidates.push([clampedCenterX, clampedCenterY]);

  // Candidate 2: intersection center nudged subtly toward outer turn chord for wider right turns
  const chordMidX = (p0x + p2x) * 0.5;
  const chordMidY = (p0y + p2y) * 0.5;
  candidates.push([
    clamp(clampedCenterX * 0.72 + chordMidX * 0.28, 1.0, WORLD_SIZE_TILES - 2.0),
    clamp(clampedCenterY * 0.72 + chordMidY * 0.28, 1.0, WORLD_SIZE_TILES - 2.0),
  ]);

  // Candidate 3: ray intersection of incoming & outgoing lanes (when turning crisply)
  const rayCross = inFx * outFy - inFy * outFx;
  if (Math.abs(rayCross) > 0.2) {
    const a = ((p2x - p0x) * outFy - (p2y - p0y) * outFx) / rayCross;
    const b = ((p2x - p0x) * inFy - (p2y - p0y) * inFx) / rayCross;
    if (a >= 0 && b >= 0 && a <= 6.5 && b <= 6.5) {
      candidates.push([
        clamp(p0x + inFx * a, 1.0, WORLD_SIZE_TILES - 2.0),
        clamp(p0y + inFy * a, 1.0, WORLD_SIZE_TILES - 2.0),
      ]);
    }
  }

  // Candidate 4: blended midpoint biased strongly toward asphalt center
  candidates.push([
    clamp(clampedCenterX * 0.5 + chordMidX * 0.5, 1.0, WORLD_SIZE_TILES - 2.0),
    clamp(clampedCenterY * 0.5 + chordMidY * 0.5, 1.0, WORLD_SIZE_TILES - 2.0),
  ]);

  // Candidate 5: pure straight-chord midpoint fallback (for straight-through links)
  candidates.push([
    clamp(chordMidX, 1.0, WORLD_SIZE_TILES - 2.0),
    clamp(chordMidY, 1.0, WORLD_SIZE_TILES - 2.0),
  ]);

  // Candidate 6 & 7: outward shifts away from inner non-road corners when tight turns clip curbs
  const turnSign = inFx * outRy - inFy * outRx >= 0 ? 1 : -1;
  const chordDx = p2x - p0x;
  const chordDy = p2y - p0y;
  const chordDist = Math.hypot(chordDx, chordDy);
  if (chordDist > 1e-3) {
    const outNx = (-chordDy / chordDist) * -turnSign;
    const outNy = (chordDx / chordDist) * -turnSign;
    for (const shift of [0.75, 1.4]) {
      candidates.push([
        clamp(clampedCenterX + outNx * shift, 1.0, WORLD_SIZE_TILES - 2.0),
        clamp(clampedCenterY + outNy * shift, 1.0, WORLD_SIZE_TILES - 2.0),
      ]);
    }
  }

  const SAMPLE_STEPS = 12;
  const OBB_HALF_FWD = 1.05;
  const OBB_HALF_LAT = 0.48;
  const totalChecks = (SAMPLE_STEPS + 1) * 5;
  let bestP1X = clampedCenterX;
  let bestP1Y = clampedCenterY;
  let bestScore = -1;

  for (let c = 0; c < candidates.length; c += 1) {
    const [cpX, cpY] = candidates[c]!;
    let score = 0;
    for (let k = 0; k <= SAMPLE_STEPS; k += 1) {
      const t = k / SAMPLE_STEPS;
      const bx = evaluateQuadBezier(p0x, cpX, p2x, t);
      const by = evaluateQuadBezier(p0y, cpY, p2y, t);
      if (isDrivableRoadTile(world.getTile(Math.round(bx), Math.round(by)))) {
        score += 1;
      }
      const dx = evaluateQuadBezierDeriv(p0x, cpX, p2x, t);
      const dy = evaluateQuadBezierDeriv(p0y, cpY, p2y, t);
      const dLen = Math.hypot(dx, dy);
      const fx = dLen > 1e-4 ? dx / dLen : inFx;
      const fy = dLen > 1e-4 ? dy / dLen : inFy;
      const nx = -fy;
      const ny = fx;
      // Validate 4-corner OBB footprint (±1.05 forward × ±0.48 lateral tiles) along arc tangent/normal
      for (const sF of [-1, 1] as const) {
        for (const sL of [-1, 1] as const) {
          const cx = bx + fx * (sF * OBB_HALF_FWD) + nx * (sL * OBB_HALF_LAT);
          const cy = by + fy * (sF * OBB_HALF_FWD) + ny * (sL * OBB_HALF_LAT);
          if (isDrivableRoadTile(world.getTile(Math.round(cx), Math.round(cy)))) {
            score += 1;
          }
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestP1X = cpX;
      bestP1Y = cpY;
      if (score === totalChecks) {
        break;
      }
    }
  }

  const polyLen = Math.hypot(bestP1X - p0x, bestP1Y - p0y) + Math.hypot(p2x - bestP1X, p2y - bestP1Y);
  const chordLen = Math.hypot(p2x - p0x, p2y - p0y);
  const length = Math.max(0.5, 0.5 * (polyLen + chordLen));

  return {
    p0x,
    p0y,
    p1x: bestP1X,
    p1y: bestP1Y,
    p2x,
    p2y,
    endS,
    length,
    drivableScore: bestScore,
    totalChecks,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

let cachedRoadLaneNetwork: ReadonlyArray<RoadLaneSpline> | null = null;

/**
 * Builds (and caches) the deterministic uniform arc-length road lane network
 * from `FIXED_ROAD_SPLINES`, accounting for `paintCurvedRoad`'s `+0.5` tile
 * center offset and precomputing spline-to-spline junctions.
 */
export function getRoadLaneNetwork(): ReadonlyArray<RoadLaneSpline> {
  if (cachedRoadLaneNetwork) {
    return cachedRoadLaneNetwork;
  }

  const splines: RoadLaneSpline[] = [];

  for (let splineIdx = 0; splineIdx < FIXED_ROAD_SPLINES.length; splineIdx += 1) {
    const spec = FIXED_ROAD_SPLINES[splineIdx]!;
    const raw = sampleRoadSpline(spec.points, 64);
    if (raw.length < 2) {
      continue;
    }

    // Offset by +0.5 to match paintCurvedRoad disc center in fixedWorld.ts
    const shifted = raw.map((p) => ({ x: p.x + 0.5, y: p.y + 0.5 }));

    // Compute cumulative arc length
    const cumS: number[] = [0];
    for (let i = 1; i < shifted.length; i += 1) {
      const dx = shifted[i]!.x - shifted[i - 1]!.x;
      const dy = shifted[i]!.y - shifted[i - 1]!.y;
      cumS.push(cumS[i - 1]! + Math.hypot(dx, dy));
    }
    const totalLength = cumS[cumS.length - 1]!;
    if (totalLength < 2) {
      continue;
    }

    // Resample to uniform arc-length steps (1.0 tile)
    const sampleCount = Math.max(2, Math.floor(totalLength / TRAFFIC_SAMPLE_STEP_S) + 1);
    const pts: Array<{ x: number; y: number; s: number }> = [];
    let rawCursor = 0;
    for (let k = 0; k < sampleCount; k += 1) {
      const targetS = k === sampleCount - 1 ? totalLength : k * TRAFFIC_SAMPLE_STEP_S;
      while (rawCursor < cumS.length - 2 && cumS[rawCursor + 1]! < targetS) {
        rawCursor += 1;
      }
      const s0 = cumS[rawCursor]!;
      const s1 = cumS[rawCursor + 1]!;
      const span = s1 - s0;
      const t = span > 1e-6 ? clamp((targetS - s0) / span, 0, 1) : 0;
      const p0 = shifted[rawCursor]!;
      const p1 = shifted[rawCursor + 1]!;
      pts.push({
        x: p0.x + (p1.x - p0.x) * t,
        y: p0.y + (p1.y - p0.y) * t,
        s: targetS,
      });
    }

    // Compute unit tangents, right-hand normals, and signed curvature
    const samples: RoadLaneSample[] = [];
    for (let i = 0; i < pts.length; i += 1) {
      const prev = pts[Math.max(0, i - 1)]!;
      const next = pts[Math.min(pts.length - 1, i + 1)]!;
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy);
      const tx = len > 1e-6 ? dx / len : 1;
      const ty = len > 1e-6 ? dy / len : 0;
      const nx = -ty;
      const ny = tx;
      samples.push({
        x: pts[i]!.x,
        y: pts[i]!.y,
        tx,
        ty,
        nx,
        ny,
        s: pts[i]!.s,
        curvature: 0,
      });
    }

    for (let i = 0; i < samples.length; i += 1) {
      const prev = samples[Math.max(0, i - 1)]!;
      const next = samples[Math.min(samples.length - 1, i + 1)]!;
      const ds = Math.max(0.5, next.s - prev.s);
      const a0 = Math.atan2(prev.ty, prev.tx);
      const a1 = Math.atan2(next.ty, next.tx);
      const dTheta = wrapVehicleAngle(a1 - a0);
      samples[i]!.curvature = clamp(dTheta / ds, -0.45, 0.45);
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < samples.length; i += 1) {
      const sPt = samples[i]!;
      if (sPt.x < minX) minX = sPt.x;
      if (sPt.x > maxX) maxX = sPt.x;
      if (sPt.y < minY) minY = sPt.y;
      if (sPt.y > maxY) maxY = sPt.y;
    }

    splines.push({
      index: splines.length,
      id: spec.id,
      roadClass: spec.roadClass,
      halfWidth: spec.halfWidth,
      totalLength,
      minX,
      maxX,
      minY,
      maxY,
      samples,
      junctions: [],
    });
  }

  // Precompute spline junctions (distinct spline sample pairs within 2.8 tiles)
  const junctionThresholdSq = 2.8 * 2.8;
  for (let aIdx = 0; aIdx < splines.length; aIdx += 1) {
    const spA = splines[aIdx]!;
    for (let bIdx = aIdx + 1; bIdx < splines.length; bIdx += 1) {
      const spB = splines[bIdx]!;
      let bestDistSq = Infinity;
      let bestIA = -1;
      let bestIB = -1;

      // Scan every 2nd sample for speed, refine locally
      for (let iA = 0; iA < spA.samples.length; iA += 2) {
        const sA = spA.samples[iA]!;
        for (let iB = 0; iB < spB.samples.length; iB += 2) {
          const sB = spB.samples[iB]!;
          const dx = sA.x - sB.x;
          const dy = sA.y - sB.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < junctionThresholdSq && dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIA = iA;
            bestIB = iB;
          }
        }
      }

      if (bestIA >= 0 && bestIB >= 0) {
        const sA = spA.samples[bestIA]!;
        const sB = spB.samples[bestIB]!;
        // Register links A -> B (both directions on B if not at dead end)
        if (sB.s < spB.totalLength - 4) {
          spA.junctions.push({ fromS: sA.s, toSplineIndex: spB.index, toS: sB.s, toDir: 1 });
        }
        if (sB.s > 4) {
          spA.junctions.push({ fromS: sA.s, toSplineIndex: spB.index, toS: sB.s, toDir: -1 });
        }
        // Register links B -> A
        if (sA.s < spA.totalLength - 4) {
          spB.junctions.push({ fromS: sB.s, toSplineIndex: spA.index, toS: sA.s, toDir: 1 });
        }
        if (sA.s > 4) {
          spB.junctions.push({ fromS: sB.s, toSplineIndex: spA.index, toS: sA.s, toDir: -1 });
        }
      }
    }
  }

  cachedRoadLaneNetwork = splines;
  return cachedRoadLaneNetwork;
}

/**
 * Zero-allocation spline evaluation into a caller-provided `RoadLaneSample` buffer.
 */
function evaluateRoadSplineInto(spline: RoadLaneSpline, s: number, out: RoadLaneSample): void {
  const clampedS = clamp(s, 0, spline.totalLength);
  const idxFloat = clampedS / TRAFFIC_SAMPLE_STEP_S;
  const i0 = clamp(Math.floor(idxFloat), 0, spline.samples.length - 1);
  const i1 = Math.min(spline.samples.length - 1, i0 + 1);
  const a = spline.samples[i0]!;
  const b = spline.samples[i1]!;
  const span = b.s - a.s;
  const t = span > 1e-6 ? clamp((clampedS - a.s) / span, 0, 1) : 0;

  const txRaw = a.tx + (b.tx - a.tx) * t;
  const tyRaw = a.ty + (b.ty - a.ty) * t;
  const tLen = Math.hypot(txRaw, tyRaw);
  const tx = tLen > 1e-6 ? txRaw / tLen : a.tx;
  const ty = tLen > 1e-6 ? tyRaw / tLen : a.ty;

  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.tx = tx;
  out.ty = ty;
  out.nx = -ty;
  out.ny = tx;
  out.s = clampedS;
  out.curvature = a.curvature + (b.curvature - a.curvature) * t;
}

/**
 * Evaluates a spline at continuous arc-length `s` by linearly interpolating adjacent samples.
 */
export function evaluateRoadSplineAtS(spline: RoadLaneSpline, s: number): RoadLaneSample {
  const out: RoadLaneSample = { x: 0, y: 0, tx: 1, ty: 0, nx: 0, ny: 1, s: 0, curvature: 0 };
  evaluateRoadSplineInto(spline, s, out);
  return out;
}

/**
 * Deterministic spline-based NPC traffic manager.
 * - Zero `Math.random()`, zero `Date.now()`, pure TypeScript (`INV-ARCH-01`, `INV-ARCH-02`).
 * - Transient traffic state is NOT persisted; reconstructed deterministically on start/load.
 */
export class TrafficManager {
  private readonly seedHash: number;
  private readonly vehicles: InternalTrafficVehicle[] = [];
  private readonly toRemoveIndices: number[] = [];
  private readonly sampleScratch: RoadLaneSample = {
    x: 0,
    y: 0,
    tx: 1,
    ty: 0,
    nx: 0,
    ny: 1,
    s: 0,
    curvature: 0,
  };
  private readonly linkSampleScratch: RoadLaneSample = {
    x: 0,
    y: 0,
    tx: 1,
    ty: 0,
    nx: 0,
    ny: 1,
    s: 0,
    curvature: 0,
  };
  private readonly avoidanceScratch: Array<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    speed: number;
  }> = [];
  private readonly dynamicCollidersScratch: DynamicVehicleCollider[] = [];
  private readonly proxyCarScratch: CarState = createDefaultCarState(0, 0, 0, true, 'road');
  private trafficLights: ReadonlyArray<StreetProp> | null = null;
  private stopLines: ReadonlyArray<StopLine> | null = null;
  private parkedVehicles: ReadonlyArray<ParkedVehicle> | null = null;
  private spawnCounter = 0;
  private spawnCooldownSec = 0;

  constructor(seed: string) {
    this.seedHash = hashSeed(seed);
  }

  private isLanePointOccupied(
    targetX: number,
    targetY: number,
    excludeIndex: number,
    minDist = TRAFFIC_JUNCTION_OCCUPANCY_RADIUS,
    playerCarX?: number,
    playerCarY?: number,
  ): boolean {
    const minDistSq = minDist * minDist;
    if (playerCarX !== undefined && playerCarY !== undefined) {
      const pdx = playerCarX - targetX;
      const pdy = playerCarY - targetY;
      if (pdx * pdx + pdy * pdy < minDistSq) {
        return true;
      }
    }
    for (let k = 0; k < this.vehicles.length; k += 1) {
      if (k === excludeIndex) continue;
      const other = this.vehicles[k]!;
      const dx = other.x - targetX;
      const dy = other.y - targetY;
      if (dx * dx + dy * dy < minDistSq) {
        return true;
      }
    }
    return false;
  }

  private computeStandoffGap(
    kindA: ParkedVehicleKind | VehicleTierId,
    kindB: ParkedVehicleKind | VehicleTierId,
  ): number {
    const dimsA = getVehicleDimensions(kindA);
    const dimsB = getVehicleDimensions(kindB);
    return Math.max(
      TRAFFIC_MIN_GAP_CAR,
      dimsA.axleOffset + dimsA.radius + dimsB.axleOffset + dimsB.radius + 1.25,
    );
  }

  private findClearBypassOffset(
    selfIndex: number,
    v: InternalTrafficVehicle,
    obsX: number,
    obsY: number,
    obsLatSigned: number,
    forward: number,
    fx: number,
    fy: number,
    rx: number,
    ry: number,
    world: WorldMap,
    obsKind: ParkedVehicleKind | VehicleTierId = 'compact_sedan',
    parkedList: ReadonlyArray<ParkedVehicle> = [],
  ): number | null {
    return findClearBypassOffset({
      selfIndex,
      v,
      vehicles: this.vehicles,
      obsX,
      obsY,
      obsLatSigned,
      forward,
      fx,
      fy,
      rx,
      ry,
      world,
      obsKind,
      parkedList,
    });
  }

  private shouldCommitJunctionTurn(
    numericId: number,
    link: SplineJunctionLink,
    nearEnd: boolean,
  ): boolean {
    if (nearEnd) return true;
    const turnRoll =
      hashCoords(
        this.seedHash ^ 0x3b91,
        numericId * 31 + Math.round(link.fromS),
        link.toSplineIndex * 17 + (link.toDir > 0 ? 1 : 2),
      ) % 100;
    return turnRoll < 42;
  }

  private separateTrafficVehicles(): void {
    const count = this.vehicles.length;
    for (let aIdx = 0; aIdx < count; aIdx += 1) {
      const a = this.vehicles[aIdx]!;
      const dimsA = getVehicleDimensions(a.kind);
      const mA = getVehicleMass(a.kind);
      const aCos = Math.cos(a.heading);
      const aSin = Math.sin(a.heading);

      for (let bIdx = aIdx + 1; bIdx < count; bIdx += 1) {
        const b = this.vehicles[bIdx]!;
        const dimsB = getVehicleDimensions(b.kind);
        const maxRange = dimsA.axleOffset + dimsA.radius + dimsB.axleOffset + dimsB.radius + 0.1;
        if (Math.abs(a.x - b.x) > maxRange || Math.abs(a.y - b.y) > maxRange) {
          continue;
        }
        const mB = getVehicleMass(b.kind);
        const shareA = mB / (mA + mB);
        const shareB = mA / (mA + mB);
        const minDist = dimsA.radius + dimsB.radius;
        const minDistSq = minDist * minDist;
        const bCos = Math.cos(b.heading);
        const bSin = Math.sin(b.heading);

        const aCircles = [
          { cx: a.x + aCos * dimsA.axleOffset, cy: a.y + aSin * dimsA.axleOffset },
          { cx: a.x - aCos * dimsA.axleOffset, cy: a.y - aSin * dimsA.axleOffset },
        ];
        const bCircles = [
          { cx: b.x + bCos * dimsB.axleOffset, cy: b.y + bSin * dimsB.axleOffset },
          { cx: b.x - bCos * dimsB.axleOffset, cy: b.y - bSin * dimsB.axleOffset },
        ];

        for (const ac of aCircles) {
          for (const bc of bCircles) {
            const dx = ac.cx - bc.cx;
            const dy = ac.cy - bc.cy;
            const dSq = dx * dx + dy * dy;
            if (dSq < minDistSq) {
              let nx = 1;
              let ny = 0;
              let pen = minDist;
              if (dSq > 1e-8) {
                const dist = Math.sqrt(dSq);
                nx = dx / dist;
                ny = dy / dist;
                pen = minDist - dist;
              } else {
                const cDx = a.x - b.x;
                const cDy = a.y - b.y;
                const cLen = Math.hypot(cDx, cDy);
                if (cLen > 1e-6) {
                  nx = cDx / cLen;
                  ny = cDy / cLen;
                }
              }
              a.x = clamp(a.x + nx * pen * shareA, 1, WORLD_SIZE_TILES - 2);
              a.y = clamp(a.y + ny * pen * shareA, 1, WORLD_SIZE_TILES - 2);
              b.x = clamp(b.x - nx * pen * shareB, 1, WORLD_SIZE_TILES - 2);
              b.y = clamp(b.y - ny * pen * shareB, 1, WORLD_SIZE_TILES - 2);
              a.speed *= 0.6;
              b.speed *= 0.6;
              a.brakeLightsOn = true;
              b.brakeLightsOn = true;
            }
          }
        }
      }
    }
  }

  private separateParkedVehicles(parkedList: ReadonlyArray<ParkedVehicle>): void {
    if (parkedList.length === 0 || this.vehicles.length === 0) return;
    for (let i = 0; i < this.vehicles.length; i += 1) {
      const v = this.vehicles[i]!;
      const dimsV = getVehicleDimensions(v.kind);
      const vCos = Math.cos(v.heading);
      const vSin = Math.sin(v.heading);
      for (let p = 0; p < parkedList.length; p += 1) {
        const pv = parkedList[p]!;
        if (Math.abs(v.x - pv.tx) > 4.2 || Math.abs(v.y - pv.ty) > 4.2) {
          continue;
        }
        const cap = getParkedVehicleCollider(pv);
        const minDist = dimsV.radius + cap.radius + 0.04;
        const minDistSq = minDist * minDist;
        const vCircles = [
          { cx: v.x + vCos * dimsV.axleOffset, cy: v.y + vSin * dimsV.axleOffset },
          { cx: v.x - vCos * dimsV.axleOffset, cy: v.y - vSin * dimsV.axleOffset },
        ];
        const pCircles = [
          { cx: cap.ax, cy: cap.ay },
          { cx: cap.bx, cy: cap.by },
        ];
        for (const vc of vCircles) {
          for (const pc of pCircles) {
            const dx = vc.cx - pc.cx;
            const dy = vc.cy - pc.cy;
            const dSq = dx * dx + dy * dy;
            if (dSq < minDistSq) {
              let nx = 1;
              let ny = 0;
              let pen = minDist;
              if (dSq > 1e-8) {
                const dist = Math.sqrt(dSq);
                nx = dx / dist;
                ny = dy / dist;
                pen = minDist - dist;
              } else {
                const cDx = v.x - pv.tx;
                const cDy = v.y - pv.ty;
                const cLen = Math.hypot(cDx, cDy);
                if (cLen > 1e-6) {
                  nx = cDx / cLen;
                  ny = cDy / cLen;
                }
              }
              v.x = clamp(v.x + nx * pen, 1, WORLD_SIZE_TILES - 2);
              v.y = clamp(v.y + ny * pen, 1, WORLD_SIZE_TILES - 2);
              v.speed *= 0.25;
              v.brakeLightsOn = true;
            }
          }
        }
      }
    }
  }

  private ensureTrafficLights(world: WorldMap): ReadonlyArray<StreetProp> {
    if (this.trafficLights) {
      return this.trafficLights;
    }
    const fixed = world.getFixedWorldData();
    this.trafficLights = fixed.streetProps.filter((p) => p.kind === 'traffic_light');
    return this.trafficLights;
  }

  private ensureStopLines(world: WorldMap): ReadonlyArray<StopLine> {
    if (this.stopLines) {
      return this.stopLines;
    }
    this.stopLines = world.getFixedWorldData().stopLines;
    return this.stopLines;
  }

  private ensureParkedVehicles(world: WorldMap): ReadonlyArray<ParkedVehicle> {
    if (this.parkedVehicles) {
      return this.parkedVehicles;
    }
    this.parkedVehicles = world.getFixedWorldData().parkedVehicles;
    return this.parkedVehicles;
  }

  /**
   * Clears existing traffic and seeds 3–5 initial cars within `[12, 42]` tiles of the player
   * so streets feel alive immediately on game start, deserialize, or fast-travel.
   */
  public seedInitialTraffic(
    world: WorldMap,
    residents: ReadonlyArray<ResidentRecord>,
    playerX: number,
    playerY: number,
    carX: number,
    carY: number,
    hour: number,
    weather: WeatherState,
  ): void {
    this.vehicles.length = 0;
    this.spawnCooldownSec = 0.5;
    this.ensureTrafficLights(world);

    const targetInitial = 4;
    for (let attempt = 0; attempt < 10 && this.vehicles.length < targetInitial; attempt += 1) {
      this.trySpawnVehicle(
        world,
        residents,
        playerX,
        playerY,
        carX,
        carY,
        hour,
        weather,
        TRAFFIC_INITIAL_MIN_DIST,
        TRAFFIC_INITIAL_MAX_DIST,
      );
    }
  }

  public step(world: WorldMap, dt: number, ctx: TrafficStepContext): void {
    if (!Number.isFinite(dt) || dt <= 0) {
      return;
    }
    const network = getRoadLaneNetwork();
    const lights = this.ensureTrafficLights(world);
    const stopLines = this.ensureStopLines(world);
    const parkedList = this.ensureParkedVehicles(world);
    const isNight = ctx.hour >= 19.5 || ctx.hour < 6.0;
    const headlightsOn =
      isNight || ctx.weather.kind === 'rain' || ctx.weather.kind === 'storm';
    const weatherSpeedMult =
      ctx.weather.kind === 'storm' ? 0.72 : ctx.weather.kind === 'rain' ? 0.85 : 1.0;
    const twoPi = Math.PI * 2;

    // 1. Proximity despawn (> 60 tiles) & deadlock cleanup
    const despawnSq = TRAFFIC_DESPAWN_DIST * TRAFFIC_DESPAWN_DIST;
    for (let i = this.vehicles.length - 1; i >= 0; i -= 1) {
      const v = this.vehicles[i]!;
      const dx = v.x - ctx.playerX;
      const dy = v.y - ctx.playerY;
      const distSq = dx * dx + dy * dy;
      if (distSq > despawnSq || (v.stoppedTimer > TRAFFIC_DEADLOCK_SECONDS && distSq > 26 * 26)) {
        this.vehicles.splice(i, 1);
      }
    }

    // 2. Maintain proximity traffic density in [24, 52] annulus
    this.spawnCooldownSec -= dt;
    if (this.vehicles.length < MAX_ACTIVE_TRAFFIC_CARS && this.spawnCooldownSec <= 0) {
      const spawned = this.trySpawnVehicle(
        world,
        ctx.residents,
        ctx.playerX,
        ctx.playerY,
        ctx.carX,
        ctx.carY,
        ctx.hour,
        ctx.weather,
        TRAFFIC_SPAWN_MIN_DIST,
        TRAFFIC_SPAWN_MAX_DIST,
      );
      this.spawnCooldownSec = spawned ? 0.75 : 1.5;
    }

    // 3. Advance each active traffic car with IDM-lite longitudinal braking & lane following
    this.toRemoveIndices.length = 0;

    for (let i = 0; i < this.vehicles.length; i += 1) {
      const v = this.vehicles[i]!;
      const spline = network[v.splineIndex];
      if (!spline) {
        this.toRemoveIndices.push(i);
        continue;
      }

      if (v.junctionCooldown > 0) {
        v.junctionCooldown = Math.max(0, v.junctionCooldown - dt);
      }

      // Disabled wrecks stay put with hazard lights flashing until despawned > 60 tiles
      if (v.isCrashed && (v.accidentTimer ?? 0) <= 0) {
        v.speed = 0;
        v.vx = 0;
        v.vy = 0;
        v.angularVelocity = 0;
        v.skidIntensity = 0;
        v.hazardLightsOn = true;
        v.brakeLightsOn = false;
        v.turnSignal = 'none';
        continue;
      }

      if ((v.accidentTimer ?? 0) > 0) {
        const prevAccTimer = v.accidentTimer!;
        v.accidentTimer = Math.max(0, prevAccTimer - dt);
        const prevX = v.x;
        const prevY = v.y;
        const kvx = v.knockVx ?? 0;
        const kvy = v.knockVy ?? 0;

        const proxy = this.proxyCarScratch;
        proxy.x = clamp(v.x + kvx * dt, 1, WORLD_SIZE_TILES - 2);
        proxy.y = clamp(v.y + kvy * dt, 1, WORLD_SIZE_TILES - 2);
        proxy.heading = wrapVehicleAngle(v.heading + v.angularVelocity * dt);
        proxy.vx = kvx;
        proxy.vy = kvy;
        proxy.speed = kvx * Math.cos(proxy.heading) + kvy * Math.sin(proxy.heading);
        proxy.lateralVelocity = -kvx * Math.sin(proxy.heading) + kvy * Math.cos(proxy.heading);
        proxy.angularVelocity = v.angularVelocity;
        proxy.yawSpinVelocity = v.angularVelocity;
        proxy.controlMode = 'manual';

        resolveVehicleWorldCollision(proxy, prevX, prevY, world, dt, undefined, v.kind);

        const damp = Math.exp(-3.4 * dt);
        v.x = proxy.x;
        v.y = proxy.y;
        v.knockVx = proxy.vx * damp;
        v.knockVy = proxy.vy * damp;
        v.heading = proxy.heading;
        v.angularVelocity = proxy.angularVelocity * Math.exp(-3.2 * dt);
        v.vx = v.knockVx;
        v.vy = v.knockVy;
        v.speed = 0;
        v.brakeLightsOn = true;
        v.hazardLightsOn = true;
        v.turnSignal = 'none';
        const slideSpeed = Math.hypot(proxy.lateralVelocity, proxy.speed * 0.35);
        v.skidIntensity = clamp((slideSpeed - 0.8) / 3.0, 0, 1);

        // Smooth recovery when accident timer finishes (NO instant spline teleport!)
        if (v.accidentTimer <= 0) {
          v.knockVx = undefined;
          v.knockVy = undefined;
          v.angularVelocity = 0;
          v.skidIntensity = 0;
          if (v.isCrashed || v.health <= 25) {
            v.isCrashed = true;
            v.hazardLightsOn = true;
          } else {
            // Find nearest point on current spline; stay disabled if knocked far off-road (> 4 tiles)
            let bestSample = spline.samples[0]!;
            let bestDistSq = Infinity;
            for (const spSample of spline.samples) {
              const ddx = spSample.x - v.x;
              const ddy = spSample.y - v.y;
              const dSq = ddx * ddx + ddy * ddy;
              if (dSq < bestDistSq) {
                bestDistSq = dSq;
                bestSample = spSample;
              }
            }
            if (bestDistSq > 16.0) {
              v.isCrashed = true;
              v.hazardLightsOn = true;
            } else {
              const rFx = bestSample.tx * v.direction;
              const rFy = bestSample.ty * v.direction;
              const rRx = -rFy;
              const rRy = rFx;
              const recTargetX = clamp(
                bestSample.x + rRx * TRAFFIC_LANE_OFFSET,
                1.0,
                WORLD_SIZE_TILES - 2.0,
              );
              const recTargetY = clamp(
                bestSample.y + rRy * TRAFFIC_LANE_OFFSET,
                1.0,
                WORLD_SIZE_TILES - 2.0,
              );
              v.s = bestSample.s;
              v.turnArcActive = false;
              v.blendOffsetX = v.x - recTargetX;
              v.blendOffsetY = v.y - recTargetY;
              v.turnBlendDuration = TRAFFIC_RECOVERY_BLEND_SECONDS;
              v.turnBlendTimer = TRAFFIC_RECOVERY_BLEND_SECONDS;
              v.hazardLightsOn = v.health < 70;
            }
          }
        }
        continue;
      }

      const sample = this.sampleScratch;
      evaluateRoadSplineInto(spline, v.s, sample);
      const fx = sample.tx * v.direction;
      const fy = sample.ty * v.direction;
      const rx = -fy;
      const ry = fx;

      // Determine urban vs highway speed limit
      const inCity = getCityContainingTile(Math.round(v.x), Math.round(v.y)) !== null;
      const isHighwayCorridor = spline.roadClass === 'highway' && !inCity;
      const baseCruise = isHighwayCorridor
        ? 8.0 + v.cruiseFactor * 2.0 // 8.0–10.0 tiles/s
        : 4.5 + v.cruiseFactor * 1.3; // 4.5–5.8 tiles/s
      const curveCap = Math.sqrt(4.2 / Math.max(Math.abs(sample.curvature), 1e-4));
      let targetSpeed = Math.min(baseCruise * weatherSpeedMult, curveCap);

      // Forward obstacle scan along travel corridor
      const scanDist = 3.2 + v.speed * 0.95;
      let mustStopDist = Infinity;
      let emergencyBrake = false;
      let yieldToAheadSpeed = targetSpeed;
      let desiredBypassOffset = 0;

      // 3a. Other traffic cars ahead (size-aware standoff + safe bypass around wrecks/stalled cars)
      const selfDims = getVehicleDimensions(v.kind);
      const carScanLimit = scanDist + TRAFFIC_MIN_GAP_CAR + 3.0;
      for (let j = 0; j < this.vehicles.length; j += 1) {
        if (j === i) {
          continue;
        }
        const other = this.vehicles[j]!;
        const otherDims = getVehicleDimensions(other.kind);
        const dx = other.x - v.x;
        const dy = other.y - v.y;
        const forward = dx * fx + dy * fy;
        if (forward <= 0.1 || forward > carScanLimit) {
          continue;
        }
        const lateralSigned = dx * rx + dy * ry;
        const obsLaneLat = lateralSigned + v.bypassOffset;
        const latLimit = Math.max(1.35, selfDims.radius + otherDims.radius + 0.35);
        if (Math.abs(lateralSigned) > latLimit && (v.bypassOffset === 0 || Math.abs(obsLaneLat) > latLimit)) {
          continue;
        }
        const standoff = this.computeStandoffGap(v.kind, other.kind);
        const otherStationary =
          other.isCrashed || (Math.abs(other.speed) < 0.15 && other.stoppedTimer > 2.0);
        if (otherStationary && forward <= scanDist + standoff + 4.0) {
          const bypass = this.findClearBypassOffset(
            i,
            v,
            other.x,
            other.y,
            lateralSigned,
            forward,
            fx,
            fy,
            rx,
            ry,
            world,
            other.kind,
            parkedList,
          );
          if (bypass !== null) {
            desiredBypassOffset = bypass;
            const isWide = isWideTrafficVehicle(v.kind);
            const obsLaneLat = lateralSigned + v.bypassOffset;
            const predictedLatGap = Math.abs(bypass - obsLaneLat);
            targetSpeed = computeWidePassSpeedCap(
              v.kind,
              selfDims,
              otherDims,
              predictedLatGap,
              Math.min(targetSpeed, 3.6),
              Math.abs(v.bypassOffset - bypass) > 0.25,
            );
            const holdMargin = isWide ? WIDE_HOLD_FORWARD_MARGIN : STANDARD_HOLD_FORWARD_MARGIN;
            if (Math.abs(v.bypassOffset - bypass) > 0.25 && forward < standoff + holdMargin) {
              const gap = forward - standoff;
              if (gap <= 0) {
                mustStopDist = 0;
              } else if (gap < mustStopDist) {
                mustStopDist = gap;
                yieldToAheadSpeed = Math.min(yieldToAheadSpeed, 0.8);
              }
            }
            continue;
          }
        }
        const gap = forward - standoff;
        if (gap <= 0) {
          mustStopDist = 0;
          emergencyBrake = other.isCrashed || emergencyBrake;
        } else {
          if (gap < mustStopDist) mustStopDist = gap;
          const otherFwdSpeed = Math.max(0, other.vx * fx + other.vy * fy);
          if (otherFwdSpeed < yieldToAheadSpeed) {
            yieldToAheadSpeed = otherFwdSpeed;
          }
        }
      }

      // 3b. Player car (size-aware bi-directional bypass & wide-vehicle clearance speed cap)
      {
        const dx = ctx.carX - v.x;
        const dy = ctx.carY - v.y;
        const forward = dx * fx + dy * fy;
        const lateralSigned = dx * rx + dy * ry;
        const obsLaneLat = lateralSigned + v.bypassOffset;
        const absLateral = Math.abs(lateralSigned);
        const playerParked = Math.abs(ctx.carSpeed) < PARKED_PLAYER_SPEED_THRESHOLD;
        const playerTierKind: VehicleTierId = ctx.carTierId ?? 'compact_sedan';
        const playerDims = getVehicleDimensions(playerTierKind);
        const playerLatThreshold = computePlayerCarLateralThreshold(selfDims, playerDims);
        const movingPlayerLatThreshold = Math.max(1.35, selfDims.radius + playerDims.radius + 0.35);
        const playerStandoff = Math.max(
          TRAFFIC_MIN_GAP_PLAYER_CAR,
          this.computeStandoffGap(v.kind, playerTierKind),
        );
        const isWide = isWideTrafficVehicle(v.kind);
        const holdMargin = isWide ? WIDE_HOLD_FORWARD_MARGIN : STANDARD_HOLD_FORWARD_MARGIN;
        const holdBypassDiff = isWide ? 0.35 : 0.55;
        const playerBlocksLane =
          absLateral <= playerLatThreshold ||
          (v.bypassOffset !== 0 && Math.abs(obsLaneLat) <= playerLatThreshold);

        if (
          playerParked &&
          forward > -2.4 &&
          forward <= scanDist + playerStandoff + 5.5 &&
          playerBlocksLane
        ) {
          const bypass = this.findClearBypassOffset(
            i,
            v,
            ctx.carX,
            ctx.carY,
            lateralSigned,
            forward,
            fx,
            fy,
            rx,
            ry,
            world,
            playerTierKind,
            parkedList,
          );
          if (bypass !== null) {
            desiredBypassOffset = bypass;
            const obsLaneLat = lateralSigned + v.bypassOffset;
            const predictedLatGap = Math.abs(bypass - obsLaneLat);
            targetSpeed = computeWidePassSpeedCap(
              v.kind,
              selfDims,
              playerDims,
              predictedLatGap,
              Math.min(targetSpeed, 3.8),
              Math.abs(v.bypassOffset - bypass) > 0.25,
            );
            // Hold safely before nosing into the stopped player vehicle while shifting laterally
            if (
              Math.abs(v.bypassOffset - bypass) > holdBypassDiff &&
              forward > 0.1 &&
              forward < playerStandoff + holdMargin
            ) {
              const gap = forward - playerStandoff;
              if (gap <= 0) {
                mustStopDist = 0;
              } else if (gap < mustStopDist) {
                mustStopDist = gap;
                yieldToAheadSpeed = Math.min(yieldToAheadSpeed, 0.8);
              }
            }
          } else if (forward > 0.1 && forward <= scanDist + playerStandoff) {
            const gap = forward - playerStandoff;
            if (gap <= 0) {
              mustStopDist = 0;
              emergencyBrake = true;
            } else {
              if (gap < mustStopDist) mustStopDist = gap;
              yieldToAheadSpeed = 0;
            }
          }
        } else if (
          forward > 0.1 &&
          forward <= scanDist + playerStandoff &&
          absLateral <= movingPlayerLatThreshold
        ) {
          const gap = forward - playerStandoff;
          if (gap <= 0) {
            mustStopDist = 0;
            emergencyBrake = true;
          } else {
            if (gap < mustStopDist) mustStopDist = gap;
            const playerCarFwdSpeed = Math.max(
              0,
              Math.cos(ctx.carHeading) * ctx.carSpeed * fx +
                Math.sin(ctx.carHeading) * ctx.carSpeed * fy,
            );
            if (playerCarFwdSpeed < yieldToAheadSpeed) {
              yieldToAheadSpeed = playerCarFwdSpeed;
            }
          }
        }
      }

      // 3b-bis. Curb-parked vehicles (size-aware lateral/longitudinal clearance — zero box-truck bumper clipping!)
      {
        const parkedScanBox = scanDist + 8.5;
        for (let pIdx = 0; pIdx < parkedList.length; pIdx += 1) {
          const pv = parkedList[pIdx]!;
          const dx = pv.tx - v.x;
          const dy = pv.ty - v.y;
          if (Math.abs(dx) > parkedScanBox || Math.abs(dy) > parkedScanBox) {
            continue;
          }
          const pvDims = getVehicleDimensions(pv.kind);
          const pvHeading = cardinalFacingToHeading(pv.facing);
          const cosDiff = Math.abs(Math.cos(pvHeading) * fx + Math.sin(pvHeading) * fy);
          const sinDiff = Math.abs(-Math.sin(pvHeading) * fx + Math.cos(pvHeading) * fy);
          const pvHalfFwd = pvDims.axleOffset * cosDiff + pvDims.radius;
          const pvHalfLat = pvDims.axleOffset * sinDiff + pvDims.radius;
          const pvStandoff = Math.max(
            TRAFFIC_MIN_GAP_CAR,
            selfDims.axleOffset + selfDims.radius + pvHalfFwd + 0.9,
          );
          const pvLatThreshold = selfDims.radius + pvHalfLat + 0.32;

          const forward = dx * fx + dy * fy;
          if (forward <= -(selfDims.axleOffset + pvHalfFwd + 0.6) || forward > scanDist + pvStandoff + 5.5) {
            continue;
          }
          const lateralSigned = dx * rx + dy * ry;
          const obsLaneLat = lateralSigned + v.bypassOffset;
          if (
            Math.abs(lateralSigned) > pvLatThreshold &&
            (v.bypassOffset === 0 || Math.abs(obsLaneLat) > pvLatThreshold)
          ) {
            continue;
          }

          const bypass = this.findClearBypassOffset(
            i,
            v,
            pv.tx,
            pv.ty,
            lateralSigned,
            forward,
            fx,
            fy,
            rx,
            ry,
            world,
            pv.kind,
            parkedList,
          );
          if (bypass !== null) {
            desiredBypassOffset = bypass;
            const isWide = isWideTrafficVehicle(v.kind);
            const obsLaneLat = lateralSigned + v.bypassOffset;
            const predictedLatGap = Math.abs(bypass - obsLaneLat);
            targetSpeed = computeWidePassSpeedCap(
              v.kind,
              selfDims,
              pvDims,
              predictedLatGap,
              Math.min(targetSpeed, 3.6),
              Math.abs(v.bypassOffset - bypass) > 0.25,
            );
            const holdMargin = isWide ? WIDE_HOLD_FORWARD_MARGIN : STANDARD_HOLD_FORWARD_MARGIN;
            const holdBypassDiff = isWide ? 0.3 : 0.45;
            if (
              Math.abs(v.bypassOffset - bypass) > holdBypassDiff &&
              forward > 0.05 &&
              forward < pvStandoff + holdMargin
            ) {
              const gap = forward - pvStandoff;
              if (gap <= 0) {
                mustStopDist = 0;
              } else if (gap < mustStopDist) {
                mustStopDist = gap;
                yieldToAheadSpeed = Math.min(yieldToAheadSpeed, 0.7);
              }
            }
          } else if (forward > 0.05 && forward <= scanDist + pvStandoff) {
            const gap = forward - pvStandoff;
            if (gap <= 0) {
              mustStopDist = 0;
              emergencyBrake = true;
            } else {
              if (gap < mustStopDist) mustStopDist = gap;
              yieldToAheadSpeed = 0;
            }
          }
        }
      }

      // 3c. Player on foot (brake early >= 3.2 tiles so NPC cars NEVER hit the player — INV-BIZ-04)
      if (!ctx.playerInCar) {
        const dx = ctx.playerX - v.x;
        const dy = ctx.playerY - v.y;
        const forward = dx * fx + dy * fy;
        if (forward > 0.1 && forward <= scanDist + TRAFFIC_MIN_GAP_PLAYER_FOOT) {
          const lateral = Math.abs(dx * rx + dy * ry);
          if (lateral <= 1.55) {
            const gap = forward - TRAFFIC_MIN_GAP_PLAYER_FOOT;
            if (gap <= 0) {
              mustStopDist = 0;
              emergencyBrake = true;
            } else {
              if (gap < mustStopDist) mustStopDist = gap;
              yieldToAheadSpeed = 0;
            }
          }
        }
      }

      // 3d. Pedestrians on/near the road ahead (< 2.8 tiles)
      const pedScanLimit = scanDist + TRAFFIC_MIN_GAP_PEDESTRIAN;
      for (let pIdx = 0; pIdx < ctx.pedestrians.length; pIdx += 1) {
        const ped = ctx.pedestrians[pIdx]!;
        const dx = ped.x - v.x;
        const dy = ped.y - v.y;
        if (Math.abs(dx) > pedScanLimit + 2 || Math.abs(dy) > pedScanLimit + 2) {
          continue;
        }
        const forward = dx * fx + dy * fy;
        if (forward <= 0.1 || forward > pedScanLimit) {
          continue;
        }
        const lateral = Math.abs(dx * rx + dy * ry);
        if (lateral > 1.25) {
          continue;
        }
        const gap = forward - TRAFFIC_MIN_GAP_PEDESTRIAN;
        if (gap <= 0) {
          mustStopDist = 0;
          emergencyBrake = true;
        } else {
          if (gap < mustStopDist) mustStopDist = gap;
          yieldToAheadSpeed = 0;
        }
      }

      // 3e. Pre-indexed canonical stop-lines & traffic lights ahead (never brake mid-turn inside intersection)
      const axis: 'ew' | 'ns' = Math.abs(fx) >= Math.abs(fy) ? 'ew' : 'ns';
      const lightPhase = getTrafficLightPhase(ctx.elapsedMinutes, axis);
      if (!v.turnArcActive && lightPhase !== 'green') {
        const lightLookahead = scanDist + 2.0;
        const lightBox = Math.max(lightLookahead + 4.0, 10.0);
        let matchedStopLine = false;
        let passedRecentStopLine = false;
        for (let slIdx = 0; slIdx < stopLines.length; slIdx += 1) {
          const sl = stopLines[slIdx]!;
          if (sl.signalAxis !== axis) {
            continue;
          }
          // Only stop for approaching-side stop lines pointing into the intersection along travel dir
          if (sl.approachDirX * fx + sl.approachDirY * fy <= 0.5) {
            continue;
          }
          const dx = sl.centerX - v.x;
          const dy = sl.centerY - v.y;
          if (Math.abs(dx) > lightBox || Math.abs(dy) > lightBox) {
            continue;
          }
          const forward = dx * fx + dy * fy;
          const lateral = Math.abs(dx * rx + dy * ry);
          if (lateral <= 2.6) {
            if (forward >= 0.45 && forward <= lightLookahead) {
              const stopGap = Math.max(0, forward - (selfDims.axleOffset + selfDims.radius + 0.15));
              if (stopGap <= mustStopDist) {
                mustStopDist = stopGap;
                yieldToAheadSpeed = 0;
              }
              matchedStopLine = true;
            } else if (forward >= -9.0 && forward < 0.45) {
              // Vehicle already lawfully crossed its approaching stop line and entered the junction;
              // commit to clearing the intersection cleanly instead of stopping at the far-side pole.
              passedRecentStopLine = true;
            }
          }
        }
        if (!matchedStopLine && !passedRecentStopLine) {
          for (let lIdx = 0; lIdx < lights.length; lIdx += 1) {
            const light = lights[lIdx]!;
            const dx = light.tx - v.x;
            const dy = light.ty - v.y;
            if (Math.abs(dx) > lightBox || Math.abs(dy) > lightBox) {
              continue;
            }
            const forward = dx * fx + dy * fy;
            if (forward >= 1.2 && forward <= lightLookahead) {
              const lateral = Math.abs(dx * rx + dy * ry);
              if (lateral <= 3.8) {
                const stopGap = Math.max(0, forward - 2.0);
                if (stopGap <= mustStopDist) {
                  mustStopDist = stopGap;
                  yieldToAheadSpeed = 0;
                }
              }
            }
          }
        }
      }

      // IDM-lite longitudinal acceleration control
      const prevSpeed = v.speed;
      if (mustStopDist <= 0.05) {
        const decel = emergencyBrake ? TRAFFIC_EMERGENCY_DECEL : TRAFFIC_COMFORT_DECEL * 1.4;
        v.speed = Math.max(0, v.speed - decel * dt);
      } else if (mustStopDist < scanDist) {
        // Compute safe approach speed v_safe = sqrt(2 * a_comfort * gap)
        const safeApproach = Math.sqrt(2 * (TRAFFIC_COMFORT_DECEL * 0.65) * mustStopDist);
        targetSpeed = Math.min(targetSpeed, Math.max(yieldToAheadSpeed * 0.85, safeApproach));
        if (v.speed > targetSpeed) {
          const neededDecel = clamp(
            ((v.speed * v.speed - targetSpeed * targetSpeed) / Math.max(0.4, 2 * mustStopDist)),
            TRAFFIC_COMFORT_DECEL * 0.5,
            TRAFFIC_EMERGENCY_DECEL,
          );
          v.speed = Math.max(targetSpeed, v.speed - neededDecel * dt);
        } else {
          v.speed = Math.min(targetSpeed, v.speed + TRAFFIC_MAX_ACCEL * 0.7 * dt);
        }
      } else {
        if (v.speed < targetSpeed) {
          v.speed = Math.min(targetSpeed, v.speed + TRAFFIC_MAX_ACCEL * dt);
        } else if (v.speed > targetSpeed) {
          v.speed = Math.max(targetSpeed, v.speed - TRAFFIC_COMFORT_DECEL * 0.6 * dt);
        }
      }

      if (v.speed < 0.03) {
        v.speed = 0;
      }

      // Track deadlock timer
      if (v.speed < 0.15) {
        v.stoppedTimer += dt;
      } else {
        v.stoppedTimer = 0;
      }

      // Advance arc-length position (paused along spline when riding a quadratic Bezier turn arc)
      const prevS = v.s;
      if (!v.turnArcActive) {
        v.s += v.direction * v.speed * dt;
      }

      // Smoothly update lateral bypass offset around stopped/parked obstacles (deferred during junction turn arcs/blends)
      if (v.turnArcActive || v.turnBlendTimer > 0) {
        v.bypassOffset = 0;
      } else {
        const bypassAlpha = 1 - Math.exp(-3.6 * dt);
        const maxBypassStep = 1.65 * dt;
        const rawDelta = (desiredBypassOffset - v.bypassOffset) * bypassAlpha;
        v.bypassOffset += clamp(rawDelta, -maxBypassStep, maxBypassStep);
        if (Math.abs(v.bypassOffset) < 0.01 && desiredBypassOffset === 0) {
          v.bypassOffset = 0;
        }
      }

      // Check upcoming junction turn signal (8 tiles ahead)
      let upcomingSignal: 'none' | 'left' | 'right' = 'none';
      if (v.junctionCooldown <= 0 && spline.junctions.length > 0) {
        for (let jIdx = 0; jIdx < spline.junctions.length; jIdx += 1) {
          const link = spline.junctions[jIdx]!;
          const aheadDist = (link.fromS - v.s) * v.direction;
          if (aheadDist > 0 && aheadDist <= TRAFFIC_SIGNAL_LOOKAHEAD_S) {
            const targetSpline = network[link.toSplineIndex];
            if (!targetSpline) continue;
            evaluateRoadSplineInto(targetSpline, link.toS, this.linkSampleScratch);
            const toFx = this.linkSampleScratch.tx * link.toDir;
            const toFy = this.linkSampleScratch.ty * link.toDir;
            const alignDot = fx * toFx + fy * toFy;
            if (alignDot < -0.25) continue;
            const nearEnd =
              (v.direction === 1 && spline.totalLength - link.fromS < 5.0) ||
              (v.direction === -1 && link.fromS < 5.0);
            if (this.shouldCommitJunctionTurn(v.numericId, link, nearEnd)) {
              const cross = fx * toFy - fy * toFx;
              if (cross > 0.25) upcomingSignal = 'right';
              else if (cross < -0.25) upcomingSignal = 'left';
              break;
            }
          }
        }
      }
      v.turnSignal = upcomingSignal;

      // Check spline junction transitions with target-lane occupancy check
      let transitioned = false;
      if (!v.turnArcActive && v.junctionCooldown <= 0 && spline.junctions.length > 0) {
        for (let jIdx = 0; jIdx < spline.junctions.length; jIdx += 1) {
          const link = spline.junctions[jIdx]!;
          const crossed =
            (v.direction === 1 && prevS <= link.fromS && v.s >= link.fromS) ||
            (v.direction === -1 && prevS >= link.fromS && v.s <= link.fromS);
          if (!crossed) {
            continue;
          }
          const targetSpline = network[link.toSplineIndex];
          if (!targetSpline) {
            continue;
          }
          evaluateRoadSplineInto(targetSpline, link.toS, this.linkSampleScratch);
          const toFx = this.linkSampleScratch.tx * link.toDir;
          const toFy = this.linkSampleScratch.ty * link.toDir;
          const alignDot = fx * toFx + fy * toFy;
          // Reject U-turns
          if (alignDot < -0.25) {
            continue;
          }
          const nearEnd =
            (v.direction === 1 && spline.totalLength - v.s < 5.0) ||
            (v.direction === -1 && v.s < 5.0);
          if (this.shouldCommitJunctionTurn(v.numericId, link, nearEnd)) {
            const toRx = -toFy;
            const toRy = toFx;
            const newTargetX = clamp(
              this.linkSampleScratch.x + toRx * TRAFFIC_LANE_OFFSET,
              1.0,
              WORLD_SIZE_TILES - 2.0,
            );
            const newTargetY = clamp(
              this.linkSampleScratch.y + toRy * TRAFFIC_LANE_OFFSET,
              1.0,
              WORLD_SIZE_TILES - 2.0,
            );
            // Abort turn cleanly if destination lane is occupied by traffic or the player car
            if (
              this.isLanePointOccupied(
                newTargetX,
                newTargetY,
                i,
                TRAFFIC_JUNCTION_OCCUPANCY_RADIUS,
                ctx.carX,
                ctx.carY,
              )
            ) {
              continue;
            }
            const arc = buildValidatedTurnArc(
              world,
              v.x,
              v.y,
              fx,
              fy,
              (sample.x + this.linkSampleScratch.x) * 0.5,
              (sample.y + this.linkSampleScratch.y) * 0.5,
              targetSpline,
              link.toS,
              link.toDir,
            );
            v.splineIndex = link.toSplineIndex;
            v.direction = link.toDir;
            v.s = link.toS;
            v.junctionCooldown = 2.5;
            v.blendOffsetX = 0;
            v.blendOffsetY = 0;
            v.turnBlendDuration = TRAFFIC_TURN_BLEND_SECONDS;
            v.turnBlendTimer = 0;
            v.turnArcActive = true;
            v.turnArcP0X = arc.p0x;
            v.turnArcP0Y = arc.p0y;
            v.turnArcP1X = arc.p1x;
            v.turnArcP1Y = arc.p1y;
            v.turnArcP2X = arc.p2x;
            v.turnArcP2Y = arc.p2y;
            v.turnArcStartS = link.toS;
            v.turnArcEndS = arc.endS;
            v.turnArcLength = arc.length;
            v.turnArcT = 0;
            v.bypassOffset = 0;
            transitioned = true;
            break;
          }
        }
      }

      // Handle spline endpoints cleanly with alignment, proximity, and occupancy filtering
      const activeSpline = network[v.splineIndex]!;
      if (!v.turnArcActive && !transitioned && (v.s <= 0.5 || v.s >= activeSpline.totalLength - 0.5)) {
        let bestEndLink: SplineJunctionLink | null = null;
        let bestAlignDot = -Infinity;
        let sawOccupiedLink = false;
        for (let jIdx = 0; jIdx < activeSpline.junctions.length; jIdx += 1) {
          const l = activeSpline.junctions[jIdx]!;
          if (Math.abs(l.fromS - v.s) > 2.5) {
            continue;
          }
          const targetSpline = network[l.toSplineIndex];
          if (!targetSpline) {
            continue;
          }
          evaluateRoadSplineInto(targetSpline, l.toS, this.linkSampleScratch);
          const toFx = this.linkSampleScratch.tx * l.toDir;
          const toFy = this.linkSampleScratch.ty * l.toDir;
          const alignDot = fx * toFx + fy * toFy;
          if (alignDot < -0.25) {
            continue;
          }
          const toRx = -toFy;
          const toRy = toFx;
          const endTargetX = clamp(
            this.linkSampleScratch.x + toRx * TRAFFIC_LANE_OFFSET,
            1.0,
            WORLD_SIZE_TILES - 2.0,
          );
          const endTargetY = clamp(
            this.linkSampleScratch.y + toRy * TRAFFIC_LANE_OFFSET,
            1.0,
            WORLD_SIZE_TILES - 2.0,
          );
          const targetDistSq =
            (endTargetX - v.x) * (endTargetX - v.x) + (endTargetY - v.y) * (endTargetY - v.y);
          if (targetDistSq > 3.5 * 3.5) {
            continue;
          }
          if (
            this.isLanePointOccupied(
              endTargetX,
              endTargetY,
              i,
              TRAFFIC_JUNCTION_OCCUPANCY_RADIUS,
              ctx.carX,
              ctx.carY,
            )
          ) {
            sawOccupiedLink = true;
            continue;
          }
          if (alignDot > bestAlignDot) {
            bestAlignDot = alignDot;
            bestEndLink = l;
          }
        }
        if (bestEndLink) {
          const targetSpline = network[bestEndLink.toSplineIndex]!;
          evaluateRoadSplineInto(targetSpline, bestEndLink.toS, this.linkSampleScratch);
          const arc = buildValidatedTurnArc(
            world,
            v.x,
            v.y,
            fx,
            fy,
            (sample.x + this.linkSampleScratch.x) * 0.5,
            (sample.y + this.linkSampleScratch.y) * 0.5,
            targetSpline,
            bestEndLink.toS,
            bestEndLink.toDir,
          );
          v.splineIndex = bestEndLink.toSplineIndex;
          v.direction = bestEndLink.toDir;
          v.s = bestEndLink.toS;
          v.junctionCooldown = 2.5;
          v.blendOffsetX = 0;
          v.blendOffsetY = 0;
          v.turnBlendDuration = TRAFFIC_TURN_BLEND_SECONDS;
          v.turnBlendTimer = 0;
          v.turnArcActive = true;
          v.turnArcP0X = arc.p0x;
          v.turnArcP0Y = arc.p0y;
          v.turnArcP1X = arc.p1x;
          v.turnArcP1Y = arc.p1y;
          v.turnArcP2X = arc.p2x;
          v.turnArcP2Y = arc.p2y;
          v.turnArcStartS = bestEndLink.toS;
          v.turnArcEndS = arc.endS;
          v.turnArcLength = arc.length;
          v.turnArcT = 0;
          v.bypassOffset = 0;
          transitioned = true;
        } else if (sawOccupiedLink) {
          // Wait cleanly at the end of the lane until destination lane clears
          v.s = clamp(v.s, 0.5, activeSpline.totalLength - 0.5);
          v.speed = 0;
          v.brakeLightsOn = true;
        } else {
          // Despawn cleanly at world-edge dead end
          this.toRemoveIndices.push(i);
          continue;
        }
      }

      // Update world position & visual kinematics
      const finalSpline = network[v.splineIndex]!;
      let desiredHeading = v.heading;
      if (v.turnArcActive) {
        const arcStep = (Math.max(0, v.speed) * dt) / Math.max(0.5, v.turnArcLength);
        v.turnArcT = Math.min(1, v.turnArcT + arcStep);
        const t = v.turnArcT;
        v.x = clamp(evaluateQuadBezier(v.turnArcP0X, v.turnArcP1X, v.turnArcP2X, t), 1.0, WORLD_SIZE_TILES - 2.0);
        v.y = clamp(evaluateQuadBezier(v.turnArcP0Y, v.turnArcP1Y, v.turnArcP2Y, t), 1.0, WORLD_SIZE_TILES - 2.0);
        v.s = v.turnArcStartS + (v.turnArcEndS - v.turnArcStartS) * t;
        evaluateRoadSplineInto(finalSpline, v.s, sample);
        const tx = evaluateQuadBezierDeriv(v.turnArcP0X, v.turnArcP1X, v.turnArcP2X, t);
        const ty = evaluateQuadBezierDeriv(v.turnArcP0Y, v.turnArcP1Y, v.turnArcP2Y, t);
        if (tx * tx + ty * ty > 1e-6) {
          desiredHeading = Math.atan2(ty, tx);
        } else {
          desiredHeading = Math.atan2(sample.ty * v.direction, sample.tx * v.direction);
        }
        if (t >= 1.0 - 1e-4) {
          v.turnArcActive = false;
          v.s = v.turnArcEndS;
          v.x = v.turnArcP2X;
          v.y = v.turnArcP2Y;
        }
      } else {
        evaluateRoadSplineInto(finalSpline, v.s, sample);
        const nextFx = sample.tx * v.direction;
        const nextFy = sample.ty * v.direction;
        const nextRx = -nextFy;
        const nextRy = nextFx;

        const baseLaneOffset = computeEffectiveLaneOffset(finalSpline.roadClass, sample.curvature);
        const laneOffset = baseLaneOffset + v.bypassOffset;
        const targetX = clamp(sample.x + nextRx * laneOffset, 1.0, WORLD_SIZE_TILES - 2.0);
        const targetY = clamp(sample.y + nextRy * laneOffset, 1.0, WORLD_SIZE_TILES - 2.0);

        // Monotonically decay post-recovery offset superimposed on exact spline lane position
        if (v.turnBlendTimer > 0 || v.blendOffsetX !== 0 || v.blendOffsetY !== 0) {
          const offLen = Math.hypot(v.blendOffsetX, v.blendOffsetY);
          const activeDuration = v.turnBlendDuration || TRAFFIC_TURN_BLEND_SECONDS;
          if (dt >= activeDuration || offLen <= 1e-4) {
            v.blendOffsetX = 0;
            v.blendOffsetY = 0;
            v.turnBlendTimer = 0;
          } else {
            const maxOffsetStep = Math.min(0.65, 16.0 * dt);
            const desiredReduce = v.turnBlendTimer > dt ? offLen * (dt / v.turnBlendTimer) : offLen;
            const reduceLen = Math.min(offLen, desiredReduce, maxOffsetStep);
            if (offLen - reduceLen <= 1e-4) {
              v.blendOffsetX = 0;
              v.blendOffsetY = 0;
              v.turnBlendTimer = 0;
            } else {
              const remainScale = (offLen - reduceLen) / offLen;
              v.blendOffsetX *= remainScale;
              v.blendOffsetY *= remainScale;
              v.turnBlendTimer = Math.max(0, v.turnBlendTimer - dt);
            }
          }
          v.x = clamp(targetX + v.blendOffsetX, 1.0, WORLD_SIZE_TILES - 2.0);
          v.y = clamp(targetY + v.blendOffsetY, 1.0, WORLD_SIZE_TILES - 2.0);
        } else {
          v.x = targetX;
          v.y = targetY;
        }
        desiredHeading = Math.atan2(nextFy, nextFx);
      }

      const prevHeading = v.heading;
      const headingDiff = wrapVehicleAngle(desiredHeading - v.heading);
      const headingAlpha = 1 - Math.exp(-10 * dt);
      v.heading = wrapVehicleAngle(v.heading + headingDiff * headingAlpha);
      v.angularVelocity = dt > 1e-5 ? wrapVehicleAngle(v.heading - prevHeading) / dt : 0;

      v.vx = Math.cos(v.heading) * v.speed;
      v.vy = Math.sin(v.heading) * v.speed;

      v.steeringAngle = clamp(
        Math.atan(VEHICLE_WHEELBASE * sample.curvature * v.direction),
        -VEHICLE_MAX_STEER_RAD,
        VEHICLE_MAX_STEER_RAD,
      );
      v.wheelSpinPhase =
        (((v.wheelSpinPhase + (v.speed * dt) / VEHICLE_WHEEL_RADIUS) % twoPi) + twoPi) % twoPi;

      const longAccel = dt > 1e-5 ? (v.speed - prevSpeed) / dt : 0;
      const targetPitch = clamp(longAccel / 14, -1, 1);
      const targetRoll = clamp((v.speed * v.angularVelocity) / 10, -1, 1);
      const suspAlpha = 1 - Math.exp(-9 * dt);
      v.pitch += (targetPitch - v.pitch) * suspAlpha;
      v.roll += (targetRoll - v.roll) * suspAlpha;
      if (v.speed === 0) {
        if (Math.abs(v.pitch) < 0.002) v.pitch = 0;
        if (Math.abs(v.roll) < 0.002) v.roll = 0;
      }

      v.brakeLightsOn = longAccel < -1.2 || v.speed < 0.2;
      v.headlightsOn = headlightsOn;
      v.skidIntensity =
        longAccel < -10.5 && v.speed > 1.5 ? clamp((-longAccel - 10.5) / 6.0, 0, 1) : 0;
    }

    for (let r = this.toRemoveIndices.length - 1; r >= 0; r -= 1) {
      this.vehicles.splice(this.toRemoveIndices[r]!, 1);
    }

    // Physical dual-circle separation pass guarantees zero overlapping/ghosting traffic cars
    this.separateTrafficVehicles();
    this.separateParkedVehicles(parkedList);
    separateTrafficFromParkedPlayerCar(
      this.vehicles,
      ctx.carX,
      ctx.carY,
      ctx.carHeading,
      ctx.carSpeed,
      ctx.carTierId ?? 'compact_sedan',
    );
  }

  private trySpawnVehicle(
    world: WorldMap,
    residents: ReadonlyArray<ResidentRecord>,
    playerX: number,
    playerY: number,
    carX: number,
    carY: number,
    hour: number,
    weather: WeatherState,
    minDist: number,
    maxDist: number,
  ): boolean {
    const network = getRoadLaneNetwork();
    if (network.length === 0) {
      return false;
    }

    const fixed = world.getFixedWorldData();
    const minDistSq = minDist * minDist;
    const maxDistSq = maxDist * maxDist;
    const minClearanceSq = 6.0 * 6.0;
    const boundMinX = playerX - maxDist;
    const boundMaxX = playerX + maxDist;
    const boundMinY = playerY - maxDist;
    const boundMaxY = playerY + maxDist;

    // Collect deterministic candidate spawn points in the annulus [minDist, maxDist]
    const candidates: Array<{
      splineIndex: number;
      direction: 1 | -1;
      s: number;
      x: number;
      y: number;
      heading: number;
    }> = [];

    for (let spIdx = 0; spIdx < network.length; spIdx += 1) {
      const spline = network[spIdx]!;
      // O(1) AABB cull: skip splines outside [playerX ± maxDist, playerY ± maxDist]
      if (
        spline.maxX < boundMinX ||
        spline.minX > boundMaxX ||
        spline.maxY < boundMinY ||
        spline.minY > boundMaxY
      ) {
        continue;
      }
      // Step every 6 tiles along the spline for fast deterministic sampling
      const maxSampleIdx = spline.samples.length - 7;
      for (let sIdx = 6; sIdx <= maxSampleIdx; sIdx += 6) {
        const sample = spline.samples[sIdx]!;
        const dxP = sample.x - playerX;
        const dyP = sample.y - playerY;
        const dSq = dxP * dxP + dyP * dyP;
        if (dSq < minDistSq || dSq > maxDistSq) {
          continue;
        }
        for (const direction of [1, -1] as const) {
          const fx = sample.tx * direction;
          const fy = sample.ty * direction;
          const rx = -fy;
          const ry = fx;
          const lx = sample.x + rx * TRAFFIC_LANE_OFFSET;
          const ly = sample.y + ry * TRAFFIC_LANE_OFFSET;
          const tx = Math.round(lx);
          const ty = Math.round(ly);
          if (!isDrivableRoadTile(world.getTile(tx, ty))) {
            continue;
          }
          // Check 4-corner OBB footprint (±1.05 forward × ±0.48 lateral) stays strictly on drivable asphalt
          let obbClear = true;
          for (const sF of [-1, 1] as const) {
            for (const sL of [-1, 1] as const) {
              const cx = lx + fx * (sF * 1.05) + rx * (sL * 0.48);
              const cy = ly + fy * (sF * 1.05) + ry * (sL * 0.48);
              if (!isDrivableRoadTile(world.getTile(Math.round(cx), Math.round(cy)))) {
                obbClear = false;
                break;
              }
            }
            if (!obbClear) break;
          }
          if (!obbClear) {
            continue;
          }
          if (fixed.parkedVehicleTiles.has(`${tx},${ty}`) || fixed.blockingPropTiles.has(`${tx},${ty}`)) {
            continue;
          }
          // Check clearance from player, player car (wider along same lane!), and existing traffic cars
          if ((lx - playerX) * (lx - playerX) + (ly - playerY) * (ly - playerY) < minClearanceSq) {
            continue;
          }
          const cdx = lx - carX;
          const cdy = ly - carY;
          const cDistSq = cdx * cdx + cdy * cdy;
          const cLat = Math.abs(cdx * rx + cdy * ry);
          if (cDistSq < 6.5 * 6.5 || (cLat < 1.8 && cDistSq < 10.0 * 10.0)) {
            continue;
          }
          let tooClose = false;
          for (const existing of this.vehicles) {
            const ex = lx - existing.x;
            const ey = ly - existing.y;
            if (ex * ex + ey * ey < minClearanceSq) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) {
            continue;
          }
          candidates.push({
            splineIndex: spIdx,
            direction,
            s: sample.s,
            x: lx,
            y: ly,
            heading: Math.atan2(fy, fx),
          });
        }
      }
    }

    if (candidates.length === 0) {
      return false;
    }

    const pickHash = hashCoords(
      this.seedHash ^ 0x7c31,
      (this.spawnCounter + 1) * 29,
      Math.round(playerX) * 13 + Math.round(playerY) * 7,
    );
    const pick = candidates[pickHash % candidates.length]!;
    this.spawnVehicleOnSpline(
      pick.splineIndex,
      pick.direction,
      pick.s,
      residents,
      hour,
      weather,
      pickHash,
    );
    return true;
  }

  /**
   * Spawns a deterministic traffic vehicle at a specific spline arc-length `s` and direction.
   * Returns the spawned vehicle's ID, or `null` if the spline index is invalid.
   */
  public spawnVehicleOnSpline(
    splineIndex: number,
    direction: 1 | -1,
    s: number,
    residents: ReadonlyArray<ResidentRecord>,
    hour: number,
    weather: WeatherState,
    seedRoll?: number,
    initialSpeedOverride?: number,
  ): string | null {
    const network = getRoadLaneNetwork();
    const spline = network[splineIndex];
    if (!spline) {
      return null;
    }

    const clampedS = clamp(s, 0, spline.totalLength);
    const sample = evaluateRoadSplineAtS(spline, clampedS);
    const fx = sample.tx * direction;
    const fy = sample.ty * direction;
    const rx = -fy;
    const ry = fx;
    const lx = clamp(sample.x + rx * TRAFFIC_LANE_OFFSET, 1.0, WORLD_SIZE_TILES - 2.0);
    const ly = clamp(sample.y + ry * TRAFFIC_LANE_OFFSET, 1.0, WORLD_SIZE_TILES - 2.0);
    const heading = Math.atan2(fy, fx);

    this.spawnCounter += 1;
    const h =
      seedRoll !== undefined
        ? seedRoll
        : hashCoords(
            this.seedHash ^ 0x7c31,
            this.spawnCounter * 29,
            splineIndex * 37 + Math.round(clampedS),
          );

    // Assign driver deterministically from the world's resident census
    let driverPersonaId = `npc_driver_${this.spawnCounter}`;
    let driverName = 'Motorista Local';
    let driverAppearance: TrafficDriverAppearance = {
      skinHex: 0xd49b72,
      hairHex: 0x3b2416,
      shirtHex: 0x2563eb,
    };

    if (residents.length > 0) {
      const residentIdx =
        hashCoords(this.seedHash ^ 0x4e19, this.spawnCounter, splineIndex * 37 + Math.round(clampedS)) %
        residents.length;
      const resident = residents[residentIdx]!;
      driverPersonaId = resident.persona.id;
      driverName = resident.persona.name;
      driverAppearance = {
        skinHex: resident.persona.appearance.skinHex,
        hairHex: resident.persona.appearance.hairHex,
        shirtHex: resident.persona.appearance.shirtHex,
      };
    }

    const kind = TRAFFIC_VEHICLE_KINDS[(h >>> 4) % TRAFFIC_VEHICLE_KINDS.length]!;
    const color =
      kind === 'taxi'
        ? 0xe2b72f
        : TRAFFIC_VEHICLE_COLORS[(h >>> 8) % TRAFFIC_VEHICLE_COLORS.length]!;
    const cruiseFactor = ((h >>> 12) % 100) / 100;
    const isNight = hour >= 19.5 || hour < 6.0;
    const headlightsOn = isNight || weather.kind === 'rain' || weather.kind === 'storm';

    const inCity = getCityContainingTile(Math.round(lx), Math.round(ly)) !== null;
    const initialSpeed =
      initialSpeedOverride !== undefined
        ? Math.max(0, initialSpeedOverride)
        : spline.roadClass === 'highway' && !inCity
          ? 6.5
          : 3.5;

    const id = `traffic_${this.spawnCounter}`;
    this.vehicles.push({
      id,
      numericId: this.spawnCounter,
      kind,
      color,
      driverPersonaId,
      driverName,
      driverAppearance,
      splineIndex,
      direction,
      s: clampedS,
      speed: initialSpeed,
      cruiseFactor,
      x: lx,
      y: ly,
      heading,
      steeringAngle: 0,
      vx: Math.cos(heading) * initialSpeed,
      vy: Math.sin(heading) * initialSpeed,
      angularVelocity: 0,
      pitch: 0,
      roll: 0,
      wheelSpinPhase: 0,
      brakeLightsOn: false,
      headlightsOn,
      stoppedTimer: 0,
      junctionCooldown: 0,
      turnBlendTimer: 0,
      turnBlendDuration: TRAFFIC_TURN_BLEND_SECONDS,
      blendOffsetX: 0,
      blendOffsetY: 0,
      turnArcActive: false,
      turnArcP0X: 0,
      turnArcP0Y: 0,
      turnArcP1X: 0,
      turnArcP1Y: 0,
      turnArcP2X: 0,
      turnArcP2Y: 0,
      turnArcStartS: 0,
      turnArcEndS: 0,
      turnArcLength: 1,
      turnArcT: 0,
      bypassOffset: 0,
      health: 100,
      damageZones: createDefaultCarDamageZones(100),
      isCrashed: false,
      hazardLightsOn: false,
      turnSignal: 'none',
      skidIntensity: 0,
    });

    return id;
  }

  public getSnapshots(): TrafficVehicleSnapshot[] {
    return this.vehicles.map((v) => ({
      id: v.id,
      kind: v.kind,
      color: v.color,
      driverPersonaId: v.driverPersonaId,
      driverName: v.driverName,
      driverAppearance: { ...v.driverAppearance },
      x: v.x,
      y: v.y,
      heading: v.heading,
      speed: v.speed,
      steeringAngle: v.steeringAngle,
      wheelSpinPhase: v.wheelSpinPhase,
      pitch: v.pitch,
      roll: v.roll,
      headlightsOn: v.headlightsOn,
      brakeLightsOn: v.brakeLightsOn,
      health: Math.round(v.health),
      damageZones: { ...v.damageZones },
      isCrashed: v.isCrashed,
      hazardLightsOn: v.hazardLightsOn,
      turnSignal: v.turnSignal,
      skidIntensity: v.skidIntensity,
    }));
  }

  public getAvoidanceList(): ReadonlyArray<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    speed: number;
  }> {
    const len = this.vehicles.length;
    for (let i = 0; i < len; i += 1) {
      const v = this.vehicles[i]!;
      const slot = this.avoidanceScratch[i];
      if (slot) {
        slot.x = v.x;
        slot.y = v.y;
        slot.vx = v.vx;
        slot.vy = v.vy;
        slot.speed = v.speed;
      } else {
        this.avoidanceScratch.push({
          x: v.x,
          y: v.y,
          vx: v.vx,
          vy: v.vy,
          speed: v.speed,
        });
      }
    }
    this.avoidanceScratch.length = len;
    return this.avoidanceScratch;
  }

  public getDynamicColliders(): ReadonlyArray<DynamicVehicleCollider> {
    const len = this.vehicles.length;
    for (let i = 0; i < len; i += 1) {
      const v = this.vehicles[i]!;
      const mass = getVehicleMass(v.kind);
      const slot = this.dynamicCollidersScratch[i];
      if (slot) {
        slot.id = v.id;
        slot.mass = mass;
        slot.kind = v.kind;
        slot.x = v.x;
        slot.y = v.y;
        slot.heading = v.heading;
        slot.vx = v.vx;
        slot.vy = v.vy;
      } else {
        this.dynamicCollidersScratch.push({
          id: v.id,
          mass,
          kind: v.kind,
          x: v.x,
          y: v.y,
          heading: v.heading,
          vx: v.vx,
          vy: v.vy,
        });
      }
    }
    this.dynamicCollidersScratch.length = len;
    return this.dynamicCollidersScratch;
  }

  /**
   * Applies real rigid-body momentum transfer, positional pushout, directional damage,
   * hazard lights, and wreck state to a struck traffic vehicle.
   */
  public applyCollisionImpulse(
    vehicleId: string,
    dvx: number,
    dvy: number,
    dOmega: number,
    options?: {
      pushX?: number;
      pushY?: number;
      damage?: number;
      zone?: 'front' | 'rear' | 'left' | 'right';
    },
  ): boolean {
    const v = this.vehicles.find((item) => item.id === vehicleId);
    if (!v) return false;

    if (options?.pushX) {
      v.x = clamp(v.x + options.pushX, 1, WORLD_SIZE_TILES - 2);
    }
    if (options?.pushY) {
      v.y = clamp(v.y + options.pushY, 1, WORLD_SIZE_TILES - 2);
    }

    const freshCrash = (v.accidentTimer ?? 0) <= 0;
    const baseVx = freshCrash ? v.vx : (v.knockVx ?? v.vx);
    const baseVy = freshCrash ? v.vy : (v.knockVy ?? v.vy);
    const hasVelocityDelta = Math.abs(dvx) > 1e-4 || Math.abs(dvy) > 1e-4 || Math.abs(dOmega) > 1e-4;
    if (hasVelocityDelta) {
      v.knockVx = clamp(baseVx + dvx, -10, 10);
      v.knockVy = clamp(baseVy + dvy, -10, 10);
      v.angularVelocity = clamp(v.angularVelocity + dOmega, -4.0, 4.0);
      v.accidentTimer = Math.max(v.accidentTimer ?? 0, 4.5);
      v.brakeLightsOn = true;
      v.hazardLightsOn = true;
      v.speed = 0;
    }

    const dmg = options?.damage ?? 0;
    if (dmg > 0) {
      applyDirectionalZoneDamage(v.damageZones, options?.zone ?? 'front', dmg);
      v.health = clampCarHealth(computeZoneWeightedHealth(v.damageZones));
      if (v.health < 70) {
        v.hazardLightsOn = true;
      }
      if (v.health <= 25) {
        v.isCrashed = true;
      }
    }
    return true;
  }

  public getActiveCountByCity(): Record<CityId, number> {
    const counts: Record<CityId, number> = {
      vila_aurora: 0,
      porto_sol: 0,
      serra_verde: 0,
    };
    for (const v of this.vehicles) {
      const city = getCityAtTile(Math.round(v.x), Math.round(v.y));
      counts[city.id] += 1;
    }
    return counts;
  }
}
