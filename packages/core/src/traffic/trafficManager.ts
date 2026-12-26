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
  isVehicleObbOnDrivableRoad,
  isWideTrafficVehicle,
  planSafeOvertakeOffset,
  separateTrafficFromParkedPlayerCar,
} from './trafficBypassAndClearance.js';
import {
  VEHICLE_WHEEL_RADIUS,
  createDefaultCarState,
  wrapVehicleAngle,
} from '../physics/vehiclePhysics.js';
import { hashCoords, hashSeed } from '../rng/prng.js';
import type { WeatherState } from '../weather/weatherSystem.js';
import type { WorldMap } from '../world/chunkGenerator.js';
import type { CrosswalkZone, StopLine } from '../world/crosswalks.js';
import {
  FIXED_ROAD_SPLINES,
  type RoadIntersectionPoint,
  type RoadSplineSpec,
  getCityAtTile,
  getCityContainingTile,
  getRoadIntersectionPoints,
  isNearRoadIntersection,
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

const MAX_TRAFFIC_SUBSTEP = 1 / 20;
const TRAFFIC_MAX_STEER_RAD = 0.82; // ~47 deg urban wheel-cut (matches cab-over delivery trucks & city taxis)
const TRAFFIC_MAX_OMEGA = 2.4;
const TRAFFIC_STEER_RATE = 5.2;
const TRAFFIC_SAMPLE_STEP_S = 1.0;
const TRAFFIC_MIN_GAP_CAR = 2.8;
const TRAFFIC_MIN_GAP_PLAYER_CAR = 2.6;
const TRAFFIC_MIN_GAP_PLAYER_FOOT = 3.2;
const TRAFFIC_MIN_GAP_PEDESTRIAN = 2.8;
const TRAFFIC_MAX_ACCEL = 4.2;
const TRAFFIC_COMFORT_DECEL = 7.5;
const TRAFFIC_EMERGENCY_DECEL = 16.0;
const TRAFFIC_DEADLOCK_SECONDS = 7.6;
const TRAFFIC_RESERVATION_STALE_SECONDS = 4.2;
const TRAFFIC_TURN_HIGH_CURVATURE = 0.14;
const TRAFFIC_TURN_MIN_LANE_OFFSET = 0.72;
const TRAFFIC_TURN_EXIT_LEAD_TILES = 2.6;
const TRAFFIC_SIGNAL_LOOKAHEAD_S = 9.0;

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

export interface TrafficCadenceProfile {
  label: string;
  targetActiveCount: number;
  spawnIntervalSec: number;
  speedMult: number;
  minFollowTimeSec: number;
  /** Cumulative weights summing to 100 across [sedan, pickup, taxi, van, delivery_truck] */
  kindWeights: {
    sedan: number;
    pickup: number;
    taxi: number;
    van: number;
    delivery_truck: number;
  };
}

/**
 * Deterministic time-of-day urban traffic cadence:
 * morning/evening commuter peaks, daytime deliveries, late-night taxi-leaning lull.
 */
export function getTrafficCadenceForHour(hour: number): TrafficCadenceProfile {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 12;
  if (h >= 7.5 && h < 9.5) {
    return {
      label: 'morning_rush',
      targetActiveCount: 12,
      spawnIntervalSec: 0.35,
      speedMult: 0.92,
      minFollowTimeSec: 1.1,
      kindWeights: { sedan: 43, pickup: 12, taxi: 25, van: 12, delivery_truck: 8 },
    };
  }
  if (h >= 9.5 && h < 17.0) {
    return {
      label: 'daytime_business',
      targetActiveCount: 9,
      spawnIntervalSec: 0.65,
      speedMult: 1.0,
      minFollowTimeSec: 1.3,
      kindWeights: { sedan: 30, pickup: 12, taxi: 20, van: 20, delivery_truck: 18 },
    };
  }
  if (h >= 17.0 && h < 19.5) {
    return {
      label: 'evening_rush',
      targetActiveCount: 12,
      spawnIntervalSec: 0.35,
      speedMult: 0.9,
      minFollowTimeSec: 1.1,
      kindWeights: { sedan: 46, pickup: 12, taxi: 24, van: 12, delivery_truck: 6 },
    };
  }
  if (h >= 19.5 && h < 22.0) {
    return {
      label: 'evening',
      targetActiveCount: 7,
      spawnIntervalSec: 1.1,
      speedMult: 1.02,
      minFollowTimeSec: 1.5,
      kindWeights: { sedan: 35, pickup: 10, taxi: 35, van: 14, delivery_truck: 6 },
    };
  }
  if (h >= 5.5 && h < 7.5) {
    return {
      label: 'early_morning',
      targetActiveCount: 7,
      spawnIntervalSec: 0.85,
      speedMult: 1.0,
      minFollowTimeSec: 1.4,
      kindWeights: { sedan: 28, pickup: 12, taxi: 20, van: 20, delivery_truck: 20 },
    };
  }
  return {
    label: 'night_lull',
    targetActiveCount: 4,
    spawnIntervalSec: 2.0,
    speedMult: 1.05,
    minFollowTimeSec: 1.8,
    kindWeights: { sedan: 28, pickup: 7, taxi: 45, van: 12, delivery_truck: 8 },
  };
}

function rollVehicleKindForCadence(
  cadence: TrafficCadenceProfile,
  hashVal: number,
): ParkedVehicleKind {
  const roll = Math.abs(hashVal) % 100;
  const w = cadence.kindWeights;
  if (roll < w.sedan) return 'sedan';
  if (roll < w.sedan + w.pickup) return 'pickup';
  if (roll < w.sedan + w.pickup + w.taxi) return 'taxi';
  if (roll < w.sedan + w.pickup + w.taxi + w.van) return 'van';
  return 'delivery_truck';
}

export function getTrafficWheelbase(kind: ParkedVehicleKind): number {
  if (kind === 'delivery_truck') return 1.56;
  if (kind === 'pickup' || kind === 'van') return 1.32;
  return 1.15;
}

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
  intersectionId?: string;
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

type TrafficLaneMode = 'lane' | 'overtaking' | 'returning' | 'turning' | 'recovering';
type IntersectionManeuver = 'straight' | 'right' | 'left';

interface IntersectionReservation {
  vehicleId: string;
  numericId: number;
  axis: 'ew' | 'ns';
  dirSign: 1 | -1;
  maneuver: IntersectionManeuver;
  acquiredAtSec: number;
  centerX: number;
  centerY: number;
}

interface IndexedIntersection {
  id: string;
  x: number;
  y: number;
  isUrban: boolean;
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
  lateralSpeed: number;
  angularVelocity: number;
  pitch: number;
  roll: number;
  wheelSpinPhase: number;
  brakeLightsOn: boolean;
  headlightsOn: boolean;
  stoppedTimer: number;
  stuckSeconds: number;
  junctionCooldown: number;
  laneMode: TrafficLaneMode;
  targetLaneShift: number;
  overtakeEndS: number;
  overtakeWaitSec: number;
  reservedIntersectionId: string | null;
  intersectionWaitSec: number;
  followHeadwaySec: number;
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
  activeTurnDirection: 'none' | 'left' | 'right';
  curbCheckS: number;
  curbCheckSpline: number;
  cachedCurbLatOff: number;
  cachedCurbClips: boolean;
  cachedMaxAheadCurv: number;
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

function computeKindLaneOffset(
  roadClass: RoadSplineSpec['roadClass'],
  curvature: number,
  kind: ParkedVehicleKind,
  inCity = false,
): number {
  const base = computeEffectiveLaneOffset(roadClass, curvature);
  if (roadClass !== 'urban' && !inCity) {
    return base;
  }
  const absCurv = Math.abs(curvature);
  // Start easing inward gently on urban/in-city curves (|curv| > 0.04) so pure pursuit never cuts inside/outside curbs
  const curveRelief = absCurv > 0.04 ? clamp((absCurv - 0.04) * 2.5, 0, 0.36) : 0;
  if (kind === 'delivery_truck') {
    return Math.max(0.52, base - 0.28 - curveRelief * 0.5);
  }
  if (kind === 'van' || kind === 'pickup') {
    return Math.max(0.55, base - 0.2 - curveRelief * 0.6);
  }
  return Math.max(0.55, base - 0.16 - curveRelief * 0.75);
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
 * asphalt intersection center and validated against drivable road tiles (plus kind-matched
 * lateral/longitudinal OBB margin) so outer rear wheels never cut across sidewalk/grass corners.
 */
const _arcCandidateBuf = new Float64Array(16);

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
  vehicleKind?: ParkedVehicleKind | VehicleTierId,
): QuadraticTurnArc {
  const availableDist = toDir === 1 ? targetSpline.totalLength - 0.5 - toS : toS - 0.5;
  const exitLead = Math.max(0.4, Math.min(TRAFFIC_TURN_EXIT_LEAD_TILES, availableDist));
  const endS = clamp(toS + toDir * exitLead, 0.5, targetSpline.totalLength - 0.5);
  const endSample = evaluateRoadSplineAtS(targetSpline, endS);
  const outFx = endSample.tx * toDir;
  const outFy = endSample.ty * toDir;
  const outRx = -outFy;
  const outRy = outFx;
  const exitLaneOffset =
    vehicleKind &&
    (vehicleKind === 'sedan' ||
      vehicleKind === 'pickup' ||
      vehicleKind === 'van' ||
      vehicleKind === 'taxi' ||
      vehicleKind === 'delivery_truck')
      ? computeKindLaneOffset(targetSpline.roadClass, endSample.curvature, vehicleKind, true)
      : computeEffectiveLaneOffset(targetSpline.roadClass, endSample.curvature);
  const p2x = clamp(endSample.x + outRx * exitLaneOffset, 1.0, WORLD_SIZE_TILES - 2.0);
  const p2y = clamp(endSample.y + outRy * exitLaneOffset, 1.0, WORLD_SIZE_TILES - 2.0);

  let candCount = 0;
  const candBuf = _arcCandidateBuf;
  const pushCand = (x: number, y: number) => {
    candBuf[candCount * 2] = x;
    candBuf[candCount * 2 + 1] = y;
    candCount += 1;
  };

  // Candidate 1: exact asphalt intersection center (guaranteed road interior anchor)
  const clampedCenterX = clamp(centerX, 1.0, WORLD_SIZE_TILES - 2.0);
  const clampedCenterY = clamp(centerY, 1.0, WORLD_SIZE_TILES - 2.0);
  pushCand(clampedCenterX, clampedCenterY);

  // Candidate 2: intersection center nudged subtly toward outer turn chord for wider right turns
  const chordMidX = (p0x + p2x) * 0.5;
  const chordMidY = (p0y + p2y) * 0.5;
  pushCand(
    clamp(clampedCenterX * 0.72 + chordMidX * 0.28, 1.0, WORLD_SIZE_TILES - 2.0),
    clamp(clampedCenterY * 0.72 + chordMidY * 0.28, 1.0, WORLD_SIZE_TILES - 2.0),
  );

  // Candidate 3: ray intersection of incoming & outgoing lanes (when turning crisply)
  const rayCross = inFx * outFy - inFy * outFx;
  if (Math.abs(rayCross) > 0.2) {
    const a = ((p2x - p0x) * outFy - (p2y - p0y) * outFx) / rayCross;
    const b = ((p2x - p0x) * inFy - (p2y - p0y) * inFx) / rayCross;
    if (a >= 0 && b >= 0 && a <= 6.5 && b <= 6.5) {
      pushCand(
        clamp(p0x + inFx * a, 1.0, WORLD_SIZE_TILES - 2.0),
        clamp(p0y + inFy * a, 1.0, WORLD_SIZE_TILES - 2.0),
      );
    }
  }

  // Candidate 4: blended midpoint biased strongly toward asphalt center
  pushCand(
    clamp(clampedCenterX * 0.5 + chordMidX * 0.5, 1.0, WORLD_SIZE_TILES - 2.0),
    clamp(clampedCenterY * 0.5 + chordMidY * 0.5, 1.0, WORLD_SIZE_TILES - 2.0),
  );

  // Candidate 5: pure straight-chord midpoint fallback (for straight-through links)
  pushCand(
    clamp(chordMidX, 1.0, WORLD_SIZE_TILES - 2.0),
    clamp(chordMidY, 1.0, WORLD_SIZE_TILES - 2.0),
  );

  // Candidate 6 & 7: outward shifts away from inner non-road corners when tight turns clip curbs
  const turnSign = inFx * outRy - inFy * outRx >= 0 ? 1 : -1;
  const chordDx = p2x - p0x;
  const chordDy = p2y - p0y;
  const chordDist = Math.hypot(chordDx, chordDy);
  if (chordDist > 1e-3) {
    const outNx = (-chordDy / chordDist) * -turnSign;
    const outNy = (chordDx / chordDist) * -turnSign;
    pushCand(
      clamp(clampedCenterX + outNx * 0.75, 1.0, WORLD_SIZE_TILES - 2.0),
      clamp(clampedCenterY + outNy * 0.75, 1.0, WORLD_SIZE_TILES - 2.0),
    );
    pushCand(
      clamp(clampedCenterX + outNx * 1.4, 1.0, WORLD_SIZE_TILES - 2.0),
      clamp(clampedCenterY + outNy * 1.4, 1.0, WORLD_SIZE_TILES - 2.0),
    );
  }

  const SAMPLE_STEPS = 12;
  let obbHalfFwd = 1.05;
  let obbHalfLat = 0.48;
  if (vehicleKind) {
    const dims = getVehicleDimensions(vehicleKind);
    obbHalfFwd = Math.max(dims.axleOffset + dims.radius * 0.65, 1.05);
    obbHalfLat = Math.max(dims.radius, 0.48);
  }
  const fixed = world.getFixedWorldData();
  const tiles = fixed.tiles;
  const mapW = fixed.width;
  const mapH = fixed.height;
  const totalChecks = (SAMPLE_STEPS + 1) * 5;
  let bestP1X = clampedCenterX;
  let bestP1Y = clampedCenterY;
  let bestScore = -1;
  let bestMarginScore = -1;

  for (let c = 0; c < candCount; c += 1) {
    const cpX = candBuf[c * 2]!;
    const cpY = candBuf[c * 2 + 1]!;
    let score = 0;
    let marginScore = 0;
    for (let k = 0; k <= SAMPLE_STEPS; k += 1) {
      const remainingMax = (SAMPLE_STEPS - k + 1) * 5;
      if (score + remainingMax < bestScore) {
        break;
      }
      const t = k / SAMPLE_STEPS;
      const bx = evaluateQuadBezier(p0x, cpX, p2x, t);
      const by = evaluateQuadBezier(p0y, cpY, p2y, t);
      const rbx = Math.round(bx);
      const rby = Math.round(by);
      if (rbx >= 0 && rby >= 0 && rbx < mapW && rby < mapH) {
        const bt = tiles[rby * mapW + rbx];
        if (bt === 'road' || bt === 'bridge') score += 1;
      }
      const dx = evaluateQuadBezierDeriv(p0x, cpX, p2x, t);
      const dy = evaluateQuadBezierDeriv(p0y, cpY, p2y, t);
      const dLen = Math.hypot(dx, dy);
      const fx = dLen > 1e-4 ? dx / dLen : inFx;
      const fy = dLen > 1e-4 ? dy / dLen : inFy;
      const nx = -fy;
      const ny = fx;
      for (let sFi = 0; sFi < 2; sFi += 1) {
        const sF = sFi === 0 ? -1 : 1;
        for (let sLi = 0; sLi < 2; sLi += 1) {
          const sL = sLi === 0 ? -1 : 1;
          const rcx = Math.round(bx + fx * (sF * obbHalfFwd) + nx * (sL * obbHalfLat));
          const rcy = Math.round(by + fy * (sF * obbHalfFwd) + ny * (sL * obbHalfLat));
          if (rcx >= 0 && rcy >= 0 && rcx < mapW && rcy < mapH) {
            const ct = tiles[rcy * mapW + rcx];
            if (ct === 'road' || ct === 'bridge') score += 1;
          }
          if (vehicleKind) {
            const rmx = Math.round(bx + fx * (sF * (obbHalfFwd + 0.16)) + nx * (sL * (obbHalfLat + 0.24)));
            const rmy = Math.round(by + fy * (sF * (obbHalfFwd + 0.16)) + ny * (sL * (obbHalfLat + 0.24)));
            if (rmx >= 0 && rmy >= 0 && rmx < mapW && rmy < mapH) {
              const mt = tiles[rmy * mapW + rmx];
              if (mt === 'road' || mt === 'bridge') marginScore += 1;
            }
          }
        }
      }
    }
    if (score > bestScore || (score === bestScore && marginScore > bestMarginScore)) {
      bestScore = score;
      bestMarginScore = marginScore;
      bestP1X = cpX;
      bestP1Y = cpY;
      if (score === totalChecks && (!vehicleKind || marginScore === (SAMPLE_STEPS + 1) * 4)) {
        break;
      }
    }
  }

  const polyLen =
    Math.hypot(bestP1X - p0x, bestP1Y - p0y) + Math.hypot(p2x - bestP1X, p2y - bestP1Y);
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

function reservationsConflict(a: IntersectionReservation, b: IntersectionReservation): boolean {
  if (a.vehicleId === b.vehicleId) {
    return false;
  }
  // Opposing straight-through traffic on the same axis passes safely in right-hand lanes
  if (a.maneuver === 'straight' && b.maneuver === 'straight' && a.axis === b.axis) {
    return false;
  }
  return true;
}

function maneuverPriorityRank(m: IntersectionManeuver): number {
  if (m === 'straight') return 0;
  if (m === 'right') return 1;
  return 2;
}

let cachedRoadLaneNetwork: ReadonlyArray<RoadLaneSpline> | null = null;
let cachedIndexedIntersections: ReadonlyArray<IndexedIntersection> | null = null;

function getIndexedIntersections(): ReadonlyArray<IndexedIntersection> {
  if (cachedIndexedIntersections) {
    return cachedIndexedIntersections;
  }
  const raw: ReadonlyArray<RoadIntersectionPoint> = getRoadIntersectionPoints();
  cachedIndexedIntersections = raw.map((pt, idx) => ({
    id: `inter:${idx}`,
    x: pt.x,
    y: pt.y,
    isUrban: pt.isUrban,
  }));
  return cachedIndexedIntersections;
}

function findNearestIntersectionId(x: number, y: number, maxDist = 6.5): string {
  const inters = getIndexedIntersections();
  let bestId: string | null = null;
  let bestSq = maxDist * maxDist;
  for (let i = 0; i < inters.length; i += 1) {
    const it = inters[i]!;
    const dx = it.x - x;
    const dy = it.y - y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestSq) {
      bestSq = dSq;
      bestId = it.id;
    }
  }
  return bestId ?? `junc:${Math.round(x)}_${Math.round(y)}`;
}

/**
 * Builds (and caches) the deterministic uniform arc-length road lane network
 * from `FIXED_ROAD_SPLINES`, accounting for `paintCurvedRoad`'s `+0.5` tile
 * center offset and precomputing spline-to-spline junctions tagged with canonical intersection IDs.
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

    const shifted = raw.map((p) => ({ x: p.x + 0.5, y: p.y + 0.5 }));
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

  const junctionThresholdSq = 2.8 * 2.8;
  for (let aIdx = 0; aIdx < splines.length; aIdx += 1) {
    const spA = splines[aIdx]!;
    for (let bIdx = aIdx + 1; bIdx < splines.length; bIdx += 1) {
      const spB = splines[bIdx]!;
      let bestDistSq = Infinity;
      let bestIA = -1;
      let bestIB = -1;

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
        const interId = findNearestIntersectionId((sA.x + sB.x) * 0.5, (sA.y + sB.y) * 0.5);
        if (sB.s < spB.totalLength - 4) {
          spA.junctions.push({
            fromS: sA.s,
            toSplineIndex: spB.index,
            toS: sB.s,
            toDir: 1,
            intersectionId: interId,
          });
        }
        if (sB.s > 4) {
          spA.junctions.push({
            fromS: sA.s,
            toSplineIndex: spB.index,
            toS: sB.s,
            toDir: -1,
            intersectionId: interId,
          });
        }
        if (sA.s < spA.totalLength - 4) {
          spB.junctions.push({
            fromS: sB.s,
            toSplineIndex: spA.index,
            toS: sA.s,
            toDir: 1,
            intersectionId: interId,
          });
        }
        if (sA.s > 4) {
          spB.junctions.push({
            fromS: sB.s,
            toSplineIndex: spA.index,
            toS: sA.s,
            toDir: -1,
            intersectionId: interId,
          });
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
 * Projects a vehicle's world coordinates onto a local window along its road spline to update
 * arc-length `s` monotonically without ever snapping or mutating `(v.x, v.y)`.
 */
function projectVehicleOntoSpline(
  spline: RoadLaneSpline,
  currentS: number,
  direction: 1 | -1,
  x: number,
  y: number,
  allowBackwardCorrection = false,
): number {
  const centerIdx = clamp(Math.round(currentS / TRAFFIC_SAMPLE_STEP_S), 0, spline.samples.length - 1);
  const startIdx = Math.max(0, centerIdx - 4);
  const endIdx = Math.min(spline.samples.length - 2, centerIdx + 6);
  let bestS = currentS;
  let bestDistSq = Infinity;

  for (let i = startIdx; i <= endIdx; i += 1) {
    const a = spline.samples[i]!;
    const b = spline.samples[i + 1]!;
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abLenSq = abx * abx + aby * aby;
    const t = abLenSq > 1e-6 ? clamp(((x - a.x) * abx + (y - a.y) * aby) / abLenSq, 0, 1) : 0;
    const px = a.x + abx * t;
    const py = a.y + aby * t;
    const dx = x - px;
    const dy = y - py;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestS = a.s + (b.s - a.s) * t;
    }
  }

  if (!allowBackwardCorrection) {
    if (direction === 1 && bestS < currentS) {
      return currentS;
    }
    if (direction === -1 && bestS > currentS) {
      return currentS;
    }
  }
  return clamp(bestS, 0, spline.totalLength);
}

/**
 * Deterministic 2D Ackermann / Pure-Pursuit NPC traffic manager with intersection controller,
 * canonical crosswalk stop-line queueing, turn signals, road-clamped separation, and time-of-day cadence.
 * - Zero `Math.random()`, zero `Date.now()`, pure TypeScript (`INV-ARCH-01`, `INV-ARCH-02`).
 * - Transient traffic state is NOT persisted; reconstructed deterministically on start/load.
 */
export class TrafficManager {
  private readonly seedHash: number;
  private readonly vehicles: InternalTrafficVehicle[] = [];
  private readonly toRemoveIndices: number[] = [];
  private readonly intersectionReservations = new Map<string, IntersectionReservation[]>();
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
  private readonly lookSampleScratch: RoadLaneSample = {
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
  private crosswalks: ReadonlyArray<CrosswalkZone> | null = null;
  private parkedVehicles: ReadonlyArray<ParkedVehicle> | null = null;
  private cachedRegionX = Number.NaN;
  private cachedRegionY = Number.NaN;
  private readonly nearbyLights: StreetProp[] = [];
  private readonly nearbyStopLines: StopLine[] = [];
  private readonly nearbyCrosswalks: CrosswalkZone[] = [];
  private readonly occupiedCrosswalks: CrosswalkZone[] = [];
  private readonly nearbyParked: ParkedVehicle[] = [];
  private readonly nearbyParkedColliders: ReturnType<typeof getParkedVehicleCollider>[] = [];
  private readonly nearbyIntersections: IndexedIntersection[] = [];
  private spawnCounter = 0;
  private spawnCooldownSec = 0;
  private simElapsedSec = 0;

  constructor(seed: string) {
    this.seedHash = hashSeed(seed);
  }

  private refreshRegionalCaches(world: WorldMap, playerX: number, playerY: number): void {
    const dx = playerX - this.cachedRegionX;
    const dy = playerY - this.cachedRegionY;
    if (dx * dx + dy * dy <= 36.0) {
      return;
    }
    this.cachedRegionX = playerX;
    this.cachedRegionY = playerY;
    const radius = 80;

    const allLights = this.ensureTrafficLights(world);
    this.nearbyLights.length = 0;
    for (let i = 0; i < allLights.length; i += 1) {
      const l = allLights[i]!;
      if (Math.abs(l.tx - playerX) <= radius && Math.abs(l.ty - playerY) <= radius) {
        this.nearbyLights.push(l);
      }
    }

    const allStopLines = this.ensureStopLines(world);
    this.nearbyStopLines.length = 0;
    for (let i = 0; i < allStopLines.length; i += 1) {
      const sl = allStopLines[i]!;
      if (Math.abs(sl.centerX - playerX) <= radius && Math.abs(sl.centerY - playerY) <= radius) {
        this.nearbyStopLines.push(sl);
      }
    }

    const allCrosswalks = this.ensureCrosswalks(world);
    this.nearbyCrosswalks.length = 0;
    for (let i = 0; i < allCrosswalks.length; i += 1) {
      const cw = allCrosswalks[i]!;
      if (Math.abs(cw.centerX - playerX) <= radius && Math.abs(cw.centerY - playerY) <= radius) {
        this.nearbyCrosswalks.push(cw);
      }
    }

    const allParked = this.ensureParkedVehicles(world);
    this.nearbyParked.length = 0;
    this.nearbyParkedColliders.length = 0;
    for (let i = 0; i < allParked.length; i += 1) {
      const pv = allParked[i]!;
      if (Math.abs(pv.tx - playerX) <= radius && Math.abs(pv.ty - playerY) <= radius) {
        this.nearbyParked.push(pv);
        this.nearbyParkedColliders.push(getParkedVehicleCollider(pv));
      }
    }

    const allInters = getIndexedIntersections();
    this.nearbyIntersections.length = 0;
    for (let i = 0; i < allInters.length; i += 1) {
      const it = allInters[i]!;
      if (Math.abs(it.x - playerX) <= radius && Math.abs(it.y - playerY) <= radius) {
        this.nearbyIntersections.push(it);
      }
    }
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

  private isTurnArcClear(
    arc: QuadraticTurnArc,
    targetSpline: RoadLaneSpline,
    toDir: 1 | -1,
    selfKind: ParkedVehicleKind,
    excludeIndex: number,
    playerCarX: number,
    playerCarY: number,
    playerCarTierId: VehicleTierId,
    pedestrians: ReadonlyArray<TrafficPedestrianItem>,
    parkedList: ReadonlyArray<ParkedVehicle>,
  ): boolean {
    const selfDims = getVehicleDimensions(selfKind);
    const playerDims = getVehicleDimensions(playerCarTierId);
    const playerClearSq = Math.pow(selfDims.radius + playerDims.radius + 0.65, 2);
    const pedClearSq = Math.pow(selfDims.radius + 0.95, 2);

    // Zero-allocation check across 8 arc points + 2 exit-lane lookahead points (+1.25 / +2.5 tiles past P2)
    for (let sIdx = 0; sIdx < 10; sIdx += 1) {
      let px: number;
      let py: number;
      if (sIdx < 8) {
        const t = (sIdx + 1) / 8;
        px = evaluateQuadBezier(arc.p0x, arc.p1x, arc.p2x, t);
        py = evaluateQuadBezier(arc.p0y, arc.p1y, arc.p2y, t);
      } else {
        const extraS = sIdx === 8 ? 1.25 : 2.5;
        const sExt = clamp(arc.endS + toDir * extraS, 0.5, targetSpline.totalLength - 0.5);
        evaluateRoadSplineInto(targetSpline, sExt, this.lookSampleScratch);
        const exFx = this.lookSampleScratch.tx * toDir;
        const exFy = this.lookSampleScratch.ty * toDir;
        const exRx = -exFy;
        const exRy = exFx;
        const exOff = computeEffectiveLaneOffset(
          targetSpline.roadClass,
          this.lookSampleScratch.curvature,
        );
        px = clamp(this.lookSampleScratch.x + exRx * exOff, 1.0, WORLD_SIZE_TILES - 2.0);
        py = clamp(this.lookSampleScratch.y + exRy * exOff, 1.0, WORLD_SIZE_TILES - 2.0);
      }

      const pdx = playerCarX - px;
      const pdy = playerCarY - py;
      if (pdx * pdx + pdy * pdy < playerClearSq) {
        return false;
      }

      for (let k = 0; k < this.vehicles.length; k += 1) {
        if (k === excludeIndex) continue;
        const other = this.vehicles[k]!;
        const oDims = getVehicleDimensions(other.kind);
        const minDist = selfDims.radius + oDims.radius + 0.65;
        const dx = other.x - px;
        const dy = other.y - py;
        if (dx * dx + dy * dy < minDist * minDist) {
          return false;
        }
      }

      for (let p = 0; p < pedestrians.length; p += 1) {
        const ped = pedestrians[p]!;
        const dx = ped.x - px;
        const dy = ped.y - py;
        if (dx * dx + dy * dy < pedClearSq) {
          return false;
        }
      }

      for (let pvIdx = 0; pvIdx < parkedList.length; pvIdx += 1) {
        const pv = parkedList[pvIdx]!;
        if (Math.abs(pv.tx - px) > 3.2 || Math.abs(pv.ty - py) > 3.2) continue;
        const pvDims = getVehicleDimensions(pv.kind);
        const minDist = selfDims.radius + pvDims.radius + 0.45;
        const dx = pv.tx - px;
        const dy = pv.ty - py;
        if (dx * dx + dy * dy < minDist * minDist) {
          return false;
        }
      }
    }
    return true;
  }

  private isSplineOffsetCorridorClear(
    world: WorldMap,
    spline: RoadLaneSpline,
    s: number,
    direction: 1 | -1,
    testOff: number,
    kind: ParkedVehicleKind,
    margin: number,
  ): boolean {
    const maxS = spline.totalLength - 0.5;
    for (let idx = 0; idx < 3; idx += 1) {
      const probeS = idx === 0 ? 1.2 : idx === 1 ? 2.4 : 3.8;
      const sPr = clamp(s + direction * probeS, 0.5, maxS);
      evaluateRoadSplineInto(spline, sPr, this.lookSampleScratch);
      const pFx = this.lookSampleScratch.tx * direction;
      const pFy = this.lookSampleScratch.ty * direction;
      const pRx = -pFy;
      const pRy = pFx;
      const px = clamp(this.lookSampleScratch.x + pRx * testOff, 1.0, WORLD_SIZE_TILES - 2.0);
      const py = clamp(this.lookSampleScratch.y + pRy * testOff, 1.0, WORLD_SIZE_TILES - 2.0);
      if (!isVehicleObbOnDrivableRoad(world, px, py, Math.atan2(pFy, pFx), kind, margin)) {
        return false;
      }
    }
    return true;
  }

  private pruneIntersectionReservations(): void {
    if (this.intersectionReservations.size === 0) {
      return;
    }
    for (const [interId, list] of this.intersectionReservations.entries()) {
      for (let idx = list.length - 1; idx >= 0; idx -= 1) {
        const res = list[idx]!;
        let v: InternalTrafficVehicle | undefined;
        for (let vi = 0; vi < this.vehicles.length; vi += 1) {
          if (this.vehicles[vi]!.id === res.vehicleId) {
            v = this.vehicles[vi]!;
            break;
          }
        }
        const remove =
          !v ||
          v.isCrashed ||
          (v.accidentTimer ?? 0) > 0 ||
          Math.hypot(v.x - res.centerX, v.y - res.centerY) > 5.8 ||
          (this.simElapsedSec - res.acquiredAtSec > TRAFFIC_RESERVATION_STALE_SECONDS &&
            v.stuckSeconds > 2.6);
        if (remove) {
          if (v && v.reservedIntersectionId === interId) {
            v.reservedIntersectionId = null;
          }
          list.splice(idx, 1);
        }
      }
      if (list.length === 0) {
        this.intersectionReservations.delete(interId);
      }
    }
  }

  private releaseVehicleReservations(vehicleId: string): void {
    for (const [interId, list] of this.intersectionReservations.entries()) {
      for (let idx = list.length - 1; idx >= 0; idx -= 1) {
        if (list[idx]!.vehicleId === vehicleId) {
          list.splice(idx, 1);
        }
      }
      if (list.length === 0) {
        this.intersectionReservations.delete(interId);
      }
    }
  }

  private tryAcquireIntersectionReservation(
    v: InternalTrafficVehicle,
    interId: string,
    centerX: number,
    centerY: number,
    axis: 'ew' | 'ns',
    dirSign: 1 | -1,
    maneuver: IntersectionManeuver,
  ): boolean {
    let list = this.intersectionReservations.get(interId);
    if (list) {
      for (let i = 0; i < list.length; i += 1) {
        if (list[i]!.vehicleId === v.id) {
          return true;
        }
      }
    }

    const candidate: IntersectionReservation = {
      vehicleId: v.id,
      numericId: v.numericId,
      axis,
      dirSign,
      maneuver,
      acquiredAtSec: this.simElapsedSec,
      centerX,
      centerY,
    };

    if (list) {
      for (let i = 0; i < list.length; i += 1) {
        if (reservationsConflict(candidate, list[i]!)) {
          return false;
        }
      }
    }

    // Check physical box occupancy for perpendicular/turning safety even if a car entered unreserved
    for (let i = 0; i < this.vehicles.length; i += 1) {
      const other = this.vehicles[i]!;
      if (other.id === v.id || other.isCrashed) continue;
      const distSq =
        (other.x - centerX) * (other.x - centerX) + (other.y - centerY) * (other.y - centerY);
      if (distSq > 4.2 * 4.2) continue;
      const oCos = Math.cos(other.heading);
      const oSin = Math.sin(other.heading);
      const oAxis: 'ew' | 'ns' = Math.abs(oCos) >= Math.abs(oSin) ? 'ew' : 'ns';
      const sameAxisStraight =
        maneuver === 'straight' && !other.turnArcActive && oAxis === axis;
      if (sameAxisStraight) {
        continue;
      }
      // Anti-deadlock: if another car has been stationary > 2.5s and sits laterally clear of our path, don't lock mutually
      if (other.stuckSeconds > 2.5) {
        const vCos = Math.cos(v.heading);
        const vSin = Math.sin(v.heading);
        const latSep = Math.abs(-(other.x - v.x) * vSin + (other.y - v.y) * vCos);
        if (latSep > 1.35) {
          continue;
        }
      }
      return false;
    }

    // Deterministic priority check against other waiting vehicles at the same intersection
    const selfRank = maneuverPriorityRank(maneuver);
    for (let i = 0; i < this.vehicles.length; i += 1) {
      const other = this.vehicles[i]!;
      if (other.id === v.id || other.intersectionWaitSec <= 0.05) continue;
      const distSq =
        (other.x - centerX) * (other.x - centerX) + (other.y - centerY) * (other.y - centerY);
      if (distSq > 8.5 * 8.5) continue;
      const oCos = Math.cos(other.heading);
      const oSin = Math.sin(other.heading);
      const oAxis: 'ew' | 'ns' = Math.abs(oCos) >= Math.abs(oSin) ? 'ew' : 'ns';
      if (maneuver === 'straight' && oAxis === axis && other.turnSignal === 'none') {
        continue;
      }
      const oRank =
        other.turnSignal === 'left' ? 2 : other.turnSignal === 'right' ? 1 : 0;
      const otherHigherPriority =
        oRank < selfRank ||
        (oRank === selfRank && other.intersectionWaitSec > v.intersectionWaitSec + 0.15) ||
        (oRank === selfRank &&
          Math.abs(other.intersectionWaitSec - v.intersectionWaitSec) <= 0.15 &&
          other.numericId < v.numericId);
      if (otherHigherPriority) {
        return false;
      }
    }

    if (!list) {
      list = [];
      this.intersectionReservations.set(interId, list);
    }
    list.push(candidate);
    v.reservedIntersectionId = interId;
    return true;
  }

  private applyRoadSafePush(
    world: WorldMap,
    v: InternalTrafficVehicle,
    rawDx: number,
    rawDy: number,
  ): void {
    const vCos = Math.cos(v.heading);
    const vSin = Math.sin(v.heading);
    // Cars on rubber tires cannot be teleported sideways: project separation strictly onto longitudinal heading
    const longProj = rawDx * vCos + rawDy * vSin;
    const dx = vCos * longProj;
    const dy = vSin * longProj;

    const currentlyFullObbOnRoad = isVehicleObbOnDrivableRoad(
      world,
      v.x,
      v.y,
      v.heading,
      v.kind,
    );

    const tryCandidate = (tx: number, ty: number, requireFullObb: boolean): boolean => {
      const candX = clamp(v.x + tx, 1, WORLD_SIZE_TILES - 2);
      const candY = clamp(v.y + ty, 1, WORLD_SIZE_TILES - 2);
      const ok = requireFullObb
        ? isVehicleObbOnDrivableRoad(world, candX, candY, v.heading, v.kind)
        : isDrivableRoadTile(world.getTile(Math.round(candX), Math.round(candY)));
      if (ok) {
        v.x = candX;
        v.y = candY;
        return true;
      }
      return false;
    };

    if (tryCandidate(dx, dy, true)) return;
    if (tryCandidate(vCos * longProj, vSin * longProj, true)) return;
    if (tryCandidate(dx * 0.5, dy * 0.5, true)) return;
    if (tryCandidate(dx * 0.25, dy * 0.25, true)) return;
    // If vehicle was already placed/brushing curb (e.g. forced overlap), still separate safely on drivable road
    if (!currentlyFullObbOnRoad) {
      if (tryCandidate(dx, dy, false)) return;
      tryCandidate(vCos * longProj, vSin * longProj, false);
    }
  }

  private separateTrafficVehicles(world: WorldMap): void {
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
        const maxRange =
          dimsA.axleOffset + dimsA.radius + dimsB.axleOffset + dimsB.radius + 0.1;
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

        for (let sAi = 0; sAi < 2; sAi += 1) {
          const sA = sAi === 0 ? 1 : -1;
          for (let sBi = 0; sBi < 2; sBi += 1) {
            const sB = sBi === 0 ? 1 : -1;
            const acx = a.x + aCos * dimsA.axleOffset * sA;
            const acy = a.y + aSin * dimsA.axleOffset * sA;
            const bcx = b.x + bCos * dimsB.axleOffset * sB;
            const bcy = b.y + bSin * dimsB.axleOffset * sB;
            const dx = acx - bcx;
            const dy = acy - bcy;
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
              this.applyRoadSafePush(world, a, nx * pen * shareA, ny * pen * shareA);
              this.applyRoadSafePush(world, b, -nx * pen * shareB, -ny * pen * shareB);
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

  private separateParkedVehicles(
    world: WorldMap,
    parkedList: ReadonlyArray<ParkedVehicle>,
  ): void {
    if (parkedList.length === 0 || this.vehicles.length === 0) return;
    for (let i = 0; i < this.vehicles.length; i += 1) {
      const v = this.vehicles[i]!;
      const dimsV = getVehicleDimensions(v.kind);
      const vCos = Math.cos(v.heading);
      const vSin = Math.sin(v.heading);
      for (let p = 0; p < parkedList.length; p += 1) {
        const pv = parkedList[p]!;
        if (Math.abs(v.x - pv.tx) > 3.2 || Math.abs(v.y - pv.ty) > 3.2) {
          continue;
        }
        const cap =
          parkedList === this.nearbyParked
            ? this.nearbyParkedColliders[p]!
            : getParkedVehicleCollider(pv);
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
        let hitParked = false;
        let pushedLaterally = false;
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
              // Moving vehicles (>= 0.4 tiles/s) can be nudged out of immovable parked-vehicle capsules on drivable road;
              // stopped/crawling vehicles remain strictly longitudinal so they never slide sideways while stopped.
              if (Math.abs(v.speed) >= 0.4) {
                const candX = clamp(v.x + nx * pen, 1, WORLD_SIZE_TILES - 2);
                const candY = clamp(v.y + ny * pen, 1, WORLD_SIZE_TILES - 2);
                if (isVehicleObbOnDrivableRoad(world, candX, candY, v.heading, v.kind)) {
                  v.x = candX;
                  v.y = candY;
                  pushedLaterally = true;
                } else {
                  this.applyRoadSafePush(world, v, nx * pen, ny * pen);
                }
              } else {
                this.applyRoadSafePush(world, v, nx * pen, ny * pen);
              }
              hitParked = true;
            }
          }
        }
        if (hitParked) {
          v.speed = pushedLaterally ? Math.max(0.12, v.speed * 0.25) : v.speed * 0.25;
          v.vx = Math.cos(v.heading) * v.speed;
          v.vy = Math.sin(v.heading) * v.speed;
          v.brakeLightsOn = true;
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

  private ensureCrosswalks(world: WorldMap): ReadonlyArray<CrosswalkZone> {
    if (this.crosswalks) {
      return this.crosswalks;
    }
    this.crosswalks = world.getFixedWorldData().crosswalks;
    return this.crosswalks;
  }

  private ensureParkedVehicles(world: WorldMap): ReadonlyArray<ParkedVehicle> {
    if (this.parkedVehicles) {
      return this.parkedVehicles;
    }
    this.parkedVehicles = world.getFixedWorldData().parkedVehicles;
    return this.parkedVehicles;
  }

  /**
   * Clears existing traffic and seeds initial vehicles scaled by time-of-day cadence within
   * `[12, 42]` tiles of the player so streets feel alive immediately on start/load/fast-travel.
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
    this.intersectionReservations.clear();
    this.spawnCooldownSec = 0.5;
    this.ensureTrafficLights(world);
    this.ensureStopLines(world);
    this.ensureCrosswalks(world);

    const cadence = getTrafficCadenceForHour(hour);
    const targetInitial = Math.min(cadence.targetActiveCount, 4);
    for (let attempt = 0; attempt < 12 && this.vehicles.length < targetInitial; attempt += 1) {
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

  /**
   * Synchronizes active fleet count and headlights immediately with a time-of-day jump
   * (used by `devSetTimeOfDay` & `devAdvanceHour` so rush-hour vs night-lull density reflects instantly).
   */
  public syncTimeOfDayDensity(
    world: WorldMap,
    residents: ReadonlyArray<ResidentRecord>,
    playerX: number,
    playerY: number,
    carX: number,
    carY: number,
    hour: number,
    weather: WeatherState,
  ): void {
    const cadence = getTrafficCadenceForHour(hour);
    const isNight = hour >= 19.5 || hour < 6.0;
    const headlightsOn =
      isNight || weather.kind === 'rain' || weather.kind === 'storm';

    // Trim farthest vehicles if fleet exceeds target cadence (e.g., jumping to night lull)
    while (this.vehicles.length > cadence.targetActiveCount) {
      let farthestIdx = -1;
      let farthestDistSq = -1;
      for (let i = 0; i < this.vehicles.length; i += 1) {
        const v = this.vehicles[i]!;
        const dx = v.x - playerX;
        const dy = v.y - playerY;
        const dSq = dx * dx + dy * dy;
        if (dSq > farthestDistSq) {
          farthestDistSq = dSq;
          farthestIdx = i;
        }
      }
      if (farthestIdx < 0) break;
      const removed = this.vehicles[farthestIdx]!;
      this.releaseVehicleReservations(removed.id);
      this.vehicles.splice(farthestIdx, 1);
    }

    // Top up immediately when jumping into a denser period (e.g., 08:30 rush hour)
    const immediateTarget = Math.min(cadence.targetActiveCount, 8);
    for (let attempt = 0; attempt < 16 && this.vehicles.length < immediateTarget; attempt += 1) {
      const spawned = this.trySpawnVehicle(
        world,
        residents,
        playerX,
        playerY,
        carX,
        carY,
        hour,
        weather,
        14,
        46,
      );
      if (!spawned) break;
    }

    for (let i = 0; i < this.vehicles.length; i += 1) {
      this.vehicles[i]!.headlightsOn = headlightsOn;
    }
  }

  public step(world: WorldMap, dt: number, ctx: TrafficStepContext): void {
    if (!Number.isFinite(dt) || dt <= 0) {
      return;
    }
    this.simElapsedSec += dt;
    const network = getRoadLaneNetwork();
    this.refreshRegionalCaches(world, ctx.playerX, ctx.playerY);
    const intersections = this.nearbyIntersections;
    const lights = this.nearbyLights;
    const stopLines = this.nearbyStopLines;
    const crosswalks = this.nearbyCrosswalks;
    const parkedList = this.nearbyParked;
    // Precompute occupied crosswalks ONCE per step (O(crosswalks x peds) instead of O(cars x crosswalks x peds))
    const occupiedCrosswalks = this.occupiedCrosswalks;
    occupiedCrosswalks.length = 0;
    if (ctx.pedestrians.length > 0 || !ctx.playerInCar) {
      for (let cwIdx = 0; cwIdx < crosswalks.length; cwIdx += 1) {
        const zone = crosswalks[cwIdx]!;
        const halfAlong = zone.lengthTiles * 0.5 + 0.75;
        const halfAcross = zone.widthTiles * 0.5 + 0.75;
        let occupied = false;
        if (!ctx.playerInCar) {
          const pdx = ctx.playerX - zone.centerX;
          const pdy = ctx.playerY - zone.centerY;
          if (Math.abs(pdx) <= 5.0 && Math.abs(pdy) <= 5.0) {
            const along = Math.abs(pdx * zone.tangentX + pdy * zone.tangentY);
            const across = Math.abs(pdx * zone.normalX + pdy * zone.normalY);
            if (along <= halfAlong && across <= halfAcross) {
              occupied = true;
            }
          }
        }
        if (!occupied) {
          for (let pIdx = 0; pIdx < ctx.pedestrians.length; pIdx += 1) {
            const ped = ctx.pedestrians[pIdx]!;
            const pdx = ped.x - zone.centerX;
            const pdy = ped.y - zone.centerY;
            if (Math.abs(pdx) > 5.0 || Math.abs(pdy) > 5.0) continue;
            const along = Math.abs(pdx * zone.tangentX + pdy * zone.tangentY);
            const across = Math.abs(pdx * zone.normalX + pdy * zone.normalY);
            if (along <= halfAlong && across <= halfAcross) {
              occupied = true;
              break;
            }
          }
        }
        if (occupied) {
          occupiedCrosswalks.push(zone);
        }
      }
    }
    const cadence = getTrafficCadenceForHour(ctx.hour);
    const isNight = ctx.hour >= 19.5 || ctx.hour < 6.0;
    const headlightsOn =
      isNight || ctx.weather.kind === 'rain' || ctx.weather.kind === 'storm';
    const weatherSpeedMult =
      ctx.weather.kind === 'storm' ? 0.72 : ctx.weather.kind === 'rain' ? 0.85 : 1.0;
    const twoPi = Math.PI * 2;

    // 1. Proximity despawn (> 60 tiles), deadlock cleanup, & time-of-day density trimming
    const despawnSq = TRAFFIC_DESPAWN_DIST * TRAFFIC_DESPAWN_DIST;
    for (let i = this.vehicles.length - 1; i >= 0; i -= 1) {
      const v = this.vehicles[i]!;
      const dx = v.x - ctx.playerX;
      const dy = v.y - ctx.playerY;
      const distSq = dx * dx + dy * dy;
      if (
        distSq > despawnSq ||
        (v.stuckSeconds > TRAFFIC_DEADLOCK_SECONDS && distSq > 10 * 10) ||
        v.stuckSeconds > TRAFFIC_DEADLOCK_SECONDS + 0.3
      ) {
        this.releaseVehicleReservations(v.id);
        this.vehicles.splice(i, 1);
      }
    }

    if (this.vehicles.length > cadence.targetActiveCount) {
      const minTrimDistSq =
        this.vehicles.length > cadence.targetActiveCount + 2 ? 20 * 20 : 26 * 26;
      let farthestIdx = -1;
      let farthestDistSq = minTrimDistSq;
      for (let i = 0; i < this.vehicles.length; i += 1) {
        const v = this.vehicles[i]!;
        const dx = v.x - ctx.playerX;
        const dy = v.y - ctx.playerY;
        const dSq = dx * dx + dy * dy;
        if (dSq > farthestDistSq) {
          farthestDistSq = dSq;
          farthestIdx = i;
        }
      }
      if (farthestIdx >= 0) {
        this.releaseVehicleReservations(this.vehicles[farthestIdx]!.id);
        this.vehicles.splice(farthestIdx, 1);
      }
    }

    // 2. Maintain time-of-day proximity traffic density in [24, 52] annulus
    this.spawnCooldownSec -= dt;
    const activeTarget = Math.min(MAX_ACTIVE_TRAFFIC_CARS, cadence.targetActiveCount);
    if (this.vehicles.length < activeTarget && this.spawnCooldownSec <= 0) {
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
      this.spawnCooldownSec = spawned
        ? cadence.spawnIntervalSec
        : Math.max(2.0, cadence.spawnIntervalSec * 3.0);
    }

    this.pruneIntersectionReservations();

    // 3. Advance each active traffic car with IDM-lite longitudinal control + sub-stepped 2D Ackermann pure-pursuit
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
        v.lateralSpeed = 0;
        v.angularVelocity = 0;
        v.skidIntensity = 0;
        v.hazardLightsOn = true;
        v.brakeLightsOn = false;
        v.turnSignal = 'none';
        v.stuckSeconds = 0;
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
        v.lateralSpeed = -Math.sin(v.heading) * v.vx + Math.cos(v.heading) * v.vy;
        v.speed = 0;
        v.brakeLightsOn = true;
        v.hazardLightsOn = true;
        v.turnSignal = 'none';
        v.stuckSeconds = 0;
        const slideSpeed = Math.hypot(proxy.lateralVelocity, proxy.speed * 0.35);
        v.skidIntensity = clamp((slideSpeed - 0.8) / 3.0, 0, 1);

        // Smooth pure-pursuit recovery when accident timer finishes (ZERO blendOffset crabbing!)
        if (v.accidentTimer <= 0) {
          v.knockVx = undefined;
          v.knockVy = undefined;
          v.angularVelocity = 0;
          v.skidIntensity = 0;
          v.lateralSpeed = 0;
          if (v.isCrashed || v.health <= 25) {
            v.isCrashed = true;
            v.hazardLightsOn = true;
          } else {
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
            const laneHeading = Math.atan2(
              bestSample.ty * v.direction,
              bestSample.tx * v.direction,
            );
            const headingErr = Math.abs(wrapVehicleAngle(laneHeading - v.heading));
            if (
              !isVehicleObbOnDrivableRoad(world, v.x, v.y, v.heading, v.kind) ||
              bestDistSq > 12.0 ||
              headingErr > (80 * Math.PI) / 180
            ) {
              v.isCrashed = true;
              v.hazardLightsOn = true;
            } else {
              v.s = bestSample.s;
              v.turnArcActive = false;
              v.laneMode = 'recovering';
              v.targetLaneShift = 0;
              v.hazardLightsOn = v.health < 70;
            }
          }
        }
        continue;
      }

      const sample = this.sampleScratch;
      evaluateRoadSplineInto(spline, v.s, sample);
      const splineFx = sample.tx * v.direction;
      const splineFy = sample.ty * v.direction;
      const splineRx = -splineFy;
      const splineRy = splineFx;

      const headingFx = Math.cos(v.heading);
      const headingFy = Math.sin(v.heading);
      const headingRx = -headingFy;
      const headingRy = headingFx;

      // Heading-aligned frame used during turns, lane changes, and close-range obstacle scans
      const useHeadingScan = v.turnArcActive || v.laneMode !== 'lane';
      const scanFx = useHeadingScan ? headingFx : splineFx;
      const scanFy = useHeadingScan ? headingFy : splineFy;
      const scanRx = useHeadingScan ? headingRx : splineRx;
      const scanRy = useHeadingScan ? headingRy : splineRy;

      // Current vehicle lane center reference on spline (for overtake planning & return detection)
      const inCity = getCityContainingTile(Math.round(v.x), Math.round(v.y)) !== null;
      const baseLaneOffHere = computeKindLaneOffset(spline.roadClass, sample.curvature, v.kind, inCity);
      const laneCenterX = clamp(sample.x + splineRx * baseLaneOffHere, 1.0, WORLD_SIZE_TILES - 2.0);
      const laneCenterY = clamp(sample.y + splineRy * baseLaneOffHere, 1.0, WORLD_SIZE_TILES - 2.0);
      const currentLaneShift = (v.x - laneCenterX) * splineRx + (v.y - laneCenterY) * splineRy;

      // Update overtake / return / recovery mode transitions
      if (v.laneMode === 'overtaking') {
        const passedEnd = (v.s - v.overtakeEndS) * v.direction >= 0;
        if (passedEnd) {
          v.laneMode = 'returning';
          v.targetLaneShift = 0;
        }
      } else if (v.laneMode === 'returning' || v.laneMode === 'recovering') {
        if (Math.abs(currentLaneShift) < 0.24) {
          v.laneMode = 'lane';
          v.targetLaneShift = 0;
        }
      }

      // Determine urban vs highway speed limit scaled by time-of-day cadence
      const isHighwayCorridor = spline.roadClass === 'highway' && !inCity;
      const baseCruise = isHighwayCorridor
        ? 8.2 + v.cruiseFactor * 2.0
        : (4.5 + v.cruiseFactor * 1.3) * cadence.speedMult;
      const curveCap = Math.sqrt(4.2 / Math.max(Math.abs(sample.curvature), 1e-4));
      let targetSpeed = Math.min(baseCruise * weatherSpeedMult, curveCap);
      if (v.turnArcActive) {
        targetSpeed = Math.min(targetSpeed, 2.8);
      } else if (v.laneMode === 'overtaking' || v.laneMode === 'returning') {
        targetSpeed = Math.min(targetSpeed, 3.6);
      }

      const selfDims = getVehicleDimensions(v.kind);
      const selfFront = selfDims.axleOffset + selfDims.radius;
      const followTime = v.followHeadwaySec * (cadence.minFollowTimeSec / 1.3);
      const scanDist = 3.2 + v.speed * Math.max(0.85, Math.min(1.35, followTime));
      let mustStopDist = Infinity;
      let emergencyBrake = false;
      let yieldToAheadSpeed = targetSpeed;
      let wantsOvertakeSignal: 'none' | 'left' | 'right' = 'none';

      // 3a. Other traffic cars ahead (heading-aligned during turns/overtakes, verified opposing-lane overtake)
      const carScanLimit = scanDist + TRAFFIC_MIN_GAP_CAR + 4.5;
      for (let j = 0; j < this.vehicles.length; j += 1) {
        if (j === i) continue;
        const other = this.vehicles[j]!;
        const dx = other.x - v.x;
        const dy = other.y - v.y;
        const forward = dx * scanFx + dy * scanFy;
        if (forward <= 0.1 || forward > carScanLimit) {
          continue;
        }
        const otherDims = getVehicleDimensions(other.kind);
        const lateralSigned = dx * scanRx + dy * scanRy;
        const hFwd = dx * headingFx + dy * headingFy;
        const hLat = dx * headingRx + dy * headingRy;
        const hBlocked = Math.abs(hLat) < selfDims.radius + otherDims.radius + 0.35;
        const latLimit = Math.max(1.35, selfDims.radius + otherDims.radius + 0.35);

        // If overtaking, abort cleanly back to right lane if oncoming traffic appears in opposing lane
        const otherHeadingDot = Math.cos(other.heading) * splineFx + Math.sin(other.heading) * splineFy;
        const isOncoming = otherHeadingDot < -0.25;
        if (v.laneMode === 'overtaking' && isOncoming && forward < 14.0 && Math.abs(lateralSigned) < latLimit + 0.4) {
          if (forward > 4.0) {
            v.laneMode = 'returning';
            v.targetLaneShift = 0;
          }
        }

        const inCorridor =
          Math.abs(lateralSigned) <= latLimit || (forward < 5.0 && hFwd > 0.1 && hBlocked);
        if (!inCorridor) {
          continue;
        }

        const standoff = this.computeStandoffGap(v.kind, other.kind);
        const otherStationary =
          other.isCrashed || (Math.abs(other.speed) < 0.15 && other.stoppedTimer > 2.0);
        if (
          !v.turnArcActive &&
          !isOncoming &&
          otherStationary &&
          forward <= scanDist + standoff + 6.0
        ) {
          if (v.laneMode === 'lane') {
            const plan = planSafeOvertakeOffset({
              selfIndex: i,
              v,
              vehicles: this.vehicles,
              laneCenterX,
              laneCenterY,
              obsX: other.x,
              obsY: other.y,
              forward,
              fx: splineFx,
              fy: splineFy,
              rx: splineRx,
              ry: splineRy,
              world,
              obsKind: other.kind,
              parkedList,
            });
            if (plan) {
              v.laneMode = 'overtaking';
              v.targetLaneShift = plan.laneShift;
              v.overtakeEndS =
                v.s +
                v.direction *
                  (forward + otherDims.axleOffset + otherDims.radius + selfFront + 2.2);
              v.overtakeWaitSec = 0;
              targetSpeed = computeWidePassSpeedCap(
                v.kind,
                selfDims,
                otherDims,
                plan.predictedLatGap,
                Math.min(targetSpeed, 3.6),
                true,
              );
            } else {
              wantsOvertakeSignal = 'left';
              v.overtakeWaitSec += dt;
            }
          }
          if (v.laneMode === 'overtaking') {
            const isWide = isWideTrafficVehicle(v.kind);
            const holdMargin = isWide ? WIDE_HOLD_FORWARD_MARGIN : STANDARD_HOLD_FORWARD_MARGIN;
            const predictedLatGap = Math.abs(v.targetLaneShift - ((other.x - laneCenterX) * splineRx + (other.y - laneCenterY) * splineRy));
            targetSpeed = computeWidePassSpeedCap(
              v.kind,
              selfDims,
              otherDims,
              predictedLatGap,
              Math.min(targetSpeed, 3.6),
              Math.abs(currentLaneShift - v.targetLaneShift) > 0.3,
            );
            // If we have enough lateral clearance or room to curve around via Ackermann, keep rolling!
            if (hBlocked && forward < standoff + holdMargin && Math.abs(currentLaneShift - v.targetLaneShift) > 0.65 && forward < standoff - 0.2) {
              mustStopDist = 0;
            } else if (!hBlocked || forward >= standoff - 0.15) {
              continue;
            }
          }
        }

        const gap = forward - standoff;
        if (gap <= 0) {
          mustStopDist = 0;
          emergencyBrake = other.isCrashed || emergencyBrake;
        } else {
          if (gap < mustStopDist) mustStopDist = gap;
          const otherFwdSpeed = Math.max(0, other.vx * scanFx + other.vy * scanFy);
          if (otherFwdSpeed < yieldToAheadSpeed) {
            yieldToAheadSpeed = otherFwdSpeed;
          }
        }
      }

      // 3b. Player car (verified opposing-lane Ackermann overtake when parked + size-aware following when moving)
      {
        const dx = ctx.carX - v.x;
        const dy = ctx.carY - v.y;
        const forward = dx * scanFx + dy * scanFy;
        const lateralSigned = dx * scanRx + dy * scanRy;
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
        const playerLaneLat = (ctx.carX - laneCenterX) * splineRx + (ctx.carY - laneCenterY) * splineRy;
        const playerBlocksSplineLane = Math.abs(playerLaneLat) <= playerLatThreshold;
        const pHFwd = dx * headingFx + dy * headingFy;
        const pHLat = dx * headingRx + dy * headingRy;
        const pHBlocked = Math.abs(pHLat) < selfDims.radius + playerDims.radius + 0.3;

        if (
          !v.turnArcActive &&
          playerParked &&
          forward > -2.4 &&
          forward <= scanDist + playerStandoff + 7.5 &&
          (absLateral <= playerLatThreshold || playerBlocksSplineLane)
        ) {
          if (v.laneMode === 'lane' && forward > 0.2) {
            const plan = planSafeOvertakeOffset({
              selfIndex: i,
              v,
              vehicles: this.vehicles,
              laneCenterX,
              laneCenterY,
              obsX: ctx.carX,
              obsY: ctx.carY,
              forward,
              fx: splineFx,
              fy: splineFy,
              rx: splineRx,
              ry: splineRy,
              world,
              obsKind: playerTierKind,
              parkedList,
              allowNearIntersection: !isNearRoadIntersection(ctx.carX, ctx.carY, 4.0),
            });
            if (plan) {
              v.laneMode = 'overtaking';
              v.targetLaneShift = plan.laneShift;
              v.overtakeEndS =
                v.s +
                v.direction *
                  (forward + playerDims.axleOffset + playerDims.radius + selfFront + 2.2);
              v.overtakeWaitSec = 0;
            } else {
              wantsOvertakeSignal = 'left';
            }
          }

          if (v.laneMode === 'overtaking') {
            const predictedLatGap = Math.abs(v.targetLaneShift - playerLaneLat);
            targetSpeed = computeWidePassSpeedCap(
              v.kind,
              selfDims,
              playerDims,
              predictedLatGap,
              Math.min(targetSpeed, 3.6),
              Math.abs(currentLaneShift - v.targetLaneShift) > 0.25,
            );
            // If we are still on a direct collision course right behind the parked car, hold cleanly
            if (
              forward > 0.1 &&
              forward < playerStandoff - 0.35 &&
              pHBlocked &&
              Math.abs(currentLaneShift - v.targetLaneShift) > 0.8
            ) {
              mustStopDist = 0;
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
          (absLateral <= movingPlayerLatThreshold || (forward < 5.0 && pHFwd > 0.1 && pHBlocked))
        ) {
          const gap = forward - playerStandoff;
          if (gap <= 0) {
            mustStopDist = 0;
            emergencyBrake = true;
          } else {
            if (gap < mustStopDist) mustStopDist = gap;
            const playerCarFwdSpeed = Math.max(
              0,
              Math.cos(ctx.carHeading) * ctx.carSpeed * scanFx +
                Math.sin(ctx.carHeading) * ctx.carSpeed * scanFy,
            );
            if (playerCarFwdSpeed < yieldToAheadSpeed) {
              yieldToAheadSpeed = playerCarFwdSpeed;
            }
          }
        }
      }

      // 3b-bis. Curb-parked vehicles (size-aware lateral/longitudinal clearance + verified overtake)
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
          const cosDiff = Math.abs(Math.cos(pvHeading) * scanFx + Math.sin(pvHeading) * scanFy);
          const sinDiff = Math.abs(-Math.sin(pvHeading) * scanFx + Math.cos(pvHeading) * scanFy);
          const pvHalfFwd = pvDims.axleOffset * cosDiff + pvDims.radius;
          const pvHalfLat = pvDims.axleOffset * sinDiff + pvDims.radius;
          const pvStandoff = Math.max(
            TRAFFIC_MIN_GAP_CAR,
            selfFront + pvHalfFwd + 0.9,
          );
          const pvLatThreshold = selfDims.radius + pvHalfLat + 0.32;

          const forward = dx * scanFx + dy * scanFy;
          if (forward <= -(selfDims.axleOffset + pvHalfFwd + 0.6) || forward > scanDist + pvStandoff + 5.5) {
            continue;
          }
          const lateralSigned = dx * scanRx + dy * scanRy;
          const pvLaneLat = (pv.tx - laneCenterX) * splineRx + (pv.ty - laneCenterY) * splineRy;
          if (Math.abs(lateralSigned) > pvLatThreshold && Math.abs(pvLaneLat) > pvLatThreshold) {
            continue;
          }

          if (!v.turnArcActive && v.laneMode === 'lane' && forward > 0.2) {
            const plan = planSafeOvertakeOffset({
              selfIndex: i,
              v,
              vehicles: this.vehicles,
              laneCenterX,
              laneCenterY,
              obsX: pv.tx,
              obsY: pv.ty,
              forward,
              fx: splineFx,
              fy: splineFy,
              rx: splineRx,
              ry: splineRy,
              world,
              obsKind: pv.kind,
              parkedList,
            });
            if (plan) {
              v.laneMode = 'overtaking';
              v.targetLaneShift = plan.laneShift;
              v.overtakeEndS = v.s + v.direction * (forward + pvHalfFwd + selfFront + 2.2);
            }
          }

          if (v.laneMode === 'overtaking') {
            const predictedLatGap = Math.abs(v.targetLaneShift - pvLaneLat);
            targetSpeed = computeWidePassSpeedCap(
              v.kind,
              selfDims,
              pvDims,
              predictedLatGap,
              Math.min(targetSpeed, 3.6),
              Math.abs(currentLaneShift - v.targetLaneShift) > 0.25,
            );
            const pvHLat = dx * headingRx + dy * headingRy;
            const pvHBlocked = Math.abs(pvHLat) < selfDims.radius + pvHalfLat + 0.35;
            if (
              forward > 0.05 &&
              forward < pvStandoff &&
              pvHBlocked &&
              Math.abs(currentLaneShift - v.targetLaneShift) > 0.5
            ) {
              mustStopDist = 0;
              emergencyBrake = true;
            }
            continue;
          }

          if (forward > 0.05 && forward <= scanDist + pvStandoff && Math.abs(lateralSigned) <= pvLatThreshold) {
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
        const forward = dx * scanFx + dy * scanFy;
        if (forward > 0.1 && forward <= scanDist + TRAFFIC_MIN_GAP_PLAYER_FOOT) {
          const lateral = Math.abs(dx * scanRx + dy * scanRy);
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
        const forward = dx * scanFx + dy * scanFy;
        if (forward <= 0.1 || forward > pedScanLimit) {
          continue;
        }
        const lateral = Math.abs(dx * scanRx + dy * scanRy);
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

      // 3d-bis. Mid-turn swept-arc forward lookahead (yield smoothly if obstacle sits on remaining turn arc)
      if (v.turnArcActive) {
        const pedRadiusSq = Math.pow(selfDims.radius + 0.9, 2);
        const playerDims = getVehicleDimensions(ctx.carTierId ?? 'compact_sedan');
        const pCarRadiusSq = Math.pow(selfDims.radius + playerDims.radius + 0.55, 2);
        for (let k = 1; k <= 4; k += 1) {
          const tCheck = Math.min(1, v.turnArcT + 0.11 * k);
          const ax = evaluateQuadBezier(v.turnArcP0X, v.turnArcP1X, v.turnArcP2X, tCheck);
          const ay = evaluateQuadBezier(v.turnArcP0Y, v.turnArcP1Y, v.turnArcP2Y, tCheck);
          const arcDistAhead = Math.max(0.1, (tCheck - v.turnArcT) * v.turnArcLength - selfFront);

          const pcdx = ctx.carX - ax;
          const pcdy = ctx.carY - ay;
          if (pcdx * pcdx + pcdy * pcdy < pCarRadiusSq) {
            mustStopDist = Math.min(mustStopDist, Math.max(0, arcDistAhead - 0.5));
            yieldToAheadSpeed = 0;
            break;
          }
          let hitArc = false;
          for (let j = 0; j < this.vehicles.length; j += 1) {
            if (j === i) continue;
            const other = this.vehicles[j]!;
            const oDims = getVehicleDimensions(other.kind);
            const r = selfDims.radius + oDims.radius + 0.5;
            const odx = other.x - ax;
            const ody = other.y - ay;
            if (odx * odx + ody * ody < r * r) {
              mustStopDist = Math.min(mustStopDist, Math.max(0, arcDistAhead - 0.5));
              yieldToAheadSpeed = 0;
              hitArc = true;
              break;
            }
          }
          if (hitArc) break;
          for (let pIdx = 0; pIdx < ctx.pedestrians.length; pIdx += 1) {
            const ped = ctx.pedestrians[pIdx]!;
            const dx = ped.x - ax;
            const dy = ped.y - ay;
            if (dx * dx + dy * dy < pedRadiusSq) {
              mustStopDist = Math.min(mustStopDist, Math.max(0, arcDistAhead - 0.6));
              yieldToAheadSpeed = 0;
              hitArc = true;
              break;
            }
          }
          if (hitArc) break;
        }
      }

      // 3e. Canonical stop-lines, crosswalk pedestrian yielding, & traffic lights (preserving M2A passedRecentStopLine!)
      const axis: 'ew' | 'ns' = Math.abs(scanFx) >= Math.abs(scanFy) ? 'ew' : 'ns';
      const lightPhase = getTrafficLightPhase(ctx.elapsedMinutes, axis);
      let stoppedForRedLight = false;
      let passedRecentStopLine = false;
      if (!v.turnArcActive) {
        const lightLookahead = scanDist + 2.5;
        const lightBox = Math.max(lightLookahead + 4.0, 10.0);
        let matchedStopLine = false;

        // Check A: Traffic signals at canonical stop-lines (stop strictly behind line; clear if already passed)
        if (lightPhase !== 'green') {
          for (let slIdx = 0; slIdx < stopLines.length; slIdx += 1) {
            const sl = stopLines[slIdx]!;
            if (sl.signalAxis !== axis) {
              continue;
            }
            if (sl.approachDirX * scanFx + sl.approachDirY * scanFy <= 0.5) {
              continue;
            }
            const dx = sl.centerX - v.x;
            const dy = sl.centerY - v.y;
            if (Math.abs(dx) > lightBox || Math.abs(dy) > lightBox) {
              continue;
            }
            const forward = dx * scanFx + dy * scanFy;
            const lateral = Math.abs(dx * scanRx + dy * scanRy);
            if (lateral <= 2.6) {
              if (forward >= 0.45 && forward <= lightLookahead) {
                const stopGap = Math.max(0, forward - (selfFront + 0.15));
                if (stopGap <= mustStopDist) {
                  mustStopDist = stopGap;
                  yieldToAheadSpeed = 0;
                  stoppedForRedLight = true;
                }
                matchedStopLine = true;
              } else if (forward >= -9.0 && forward < 0.45) {
                // Vehicle already lawfully crossed its approaching stop-line; clear the junction cleanly!
                passedRecentStopLine = true;
              }
            }
          }

          // Fallback for legacy traffic_light props not linked to a canonical stop-line
          if (!matchedStopLine && !passedRecentStopLine) {
            for (let lIdx = 0; lIdx < lights.length; lIdx += 1) {
              const light = lights[lIdx]!;
              const dx = light.tx - v.x;
              const dy = light.ty - v.y;
              if (Math.abs(dx) > lightBox || Math.abs(dy) > lightBox) {
                continue;
              }
              const forward = dx * scanFx + dy * scanFy;
              if (forward >= 1.2 && forward <= lightLookahead) {
                const lateral = Math.abs(dx * scanRx + dy * scanRy);
                if (lateral <= 3.8) {
                  const stopGap = Math.max(0, forward - 2.0);
                  if (stopGap <= mustStopDist) {
                    mustStopDist = stopGap;
                    yieldToAheadSpeed = 0;
                    stoppedForRedLight = true;
                  }
                }
              }
            }
          }
        }

        // Check B: Yield behind canonical crosswalk stop-lines whenever a pedestrian occupies the crosswalk OBB
        if (occupiedCrosswalks.length > 0) {
          for (let cwIdx = 0; cwIdx < occupiedCrosswalks.length; cwIdx += 1) {
            const zone = occupiedCrosswalks[cwIdx]!;
            const zdx = zone.centerX - v.x;
            const zdy = zone.centerY - v.y;
            if (Math.abs(zdx) > lightBox || Math.abs(zdy) > lightBox) {
              continue;
            }
            const alignDot = scanFx * zone.tangentX + scanFy * zone.tangentY;
            if (Math.abs(alignDot) < 0.65) {
              continue;
            }
            const lateralToZone = Math.abs(zdx * scanRx + zdy * scanRy);
            if (lateralToZone > zone.widthTiles * 0.5 + 1.1) {
              continue;
            }
            const appDir = alignDot >= 0 ? 1 : -1;
            const stopOff =
              Math.abs(zone.stopLineOffsetTiles) > 0.1
                ? Math.abs(zone.stopLineOffsetTiles)
                : zone.lengthTiles * 0.5 + 1.1;
            const stopX = zone.centerX - appDir * zone.tangentX * stopOff;
            const stopY = zone.centerY - appDir * zone.tangentY * stopOff;
            const fwdToStop = (stopX - v.x) * scanFx + (stopY - v.y) * scanFy - selfFront;
            if (fwdToStop < 0.05 || fwdToStop > lightLookahead) {
              continue;
            }
            const stopGap = Math.max(0, fwdToStop);
            if (stopGap < mustStopDist) {
              mustStopDist = stopGap;
              yieldToAheadSpeed = 0;
            }
          }
        }
      }

      // 3f. Determine upcoming junction turn intent & turn signal (9 tiles ahead)
      let upcomingLink: SplineJunctionLink | null = null;
      let upcomingLinkDist = Infinity;
      let upcomingSignal: 'none' | 'left' | 'right' = 'none';
      if (
        !v.turnArcActive &&
        !passedRecentStopLine &&
        v.junctionCooldown <= 0 &&
        spline.junctions.length > 0
      ) {
        for (let jIdx = 0; jIdx < spline.junctions.length; jIdx += 1) {
          const link = spline.junctions[jIdx]!;
          const aheadDist = (link.fromS - v.s) * v.direction;
          if (aheadDist > -0.8 && aheadDist <= TRAFFIC_SIGNAL_LOOKAHEAD_S) {
            const targetSpline = network[link.toSplineIndex];
            if (!targetSpline) continue;
            evaluateRoadSplineInto(targetSpline, link.toS, this.linkSampleScratch);
            const toFx = this.linkSampleScratch.tx * link.toDir;
            const toFy = this.linkSampleScratch.ty * link.toDir;
            const alignDot = splineFx * toFx + splineFy * toFy;
            if (alignDot < -0.25) continue;
            const nearEnd =
              (v.direction === 1 && spline.totalLength - link.fromS < 5.0) ||
              (v.direction === -1 && link.fromS < 5.0);
            // Anti-gridlock: if waiting > 3.0s to turn (and not at spline end), cancel turn & go straight
            if (!nearEnd && v.intersectionWaitSec > 3.0) {
              continue;
            }
            if (this.shouldCommitJunctionTurn(v.numericId, link, nearEnd)) {
              if (aheadDist < upcomingLinkDist) {
                upcomingLinkDist = aheadDist;
                upcomingLink = link;
                const cross = splineFx * toFy - splineFy * toFx;
                if (cross > 0.25) upcomingSignal = 'right';
                else if (cross < -0.25) upcomingSignal = 'left';
                else upcomingSignal = 'none';
              }
            }
          }
        }
      }

      // 3g. Intersection Reservation Controller (right-of-way & anti-T-bone protection)
      let waitingAtIntersection = false;
      if (!v.turnArcActive && !stoppedForRedLight && !passedRecentStopLine) {
        const intendedManeuver: IntersectionManeuver =
          upcomingSignal === 'left'
            ? 'left'
            : upcomingSignal === 'right'
              ? 'right'
              : 'straight';
        for (let intIdx = 0; intIdx < intersections.length; intIdx += 1) {
          const inter = intersections[intIdx]!;
          const idxDx = inter.x - v.x;
          const idxDy = inter.y - v.y;
          if (Math.abs(idxDx) > 10.0 || Math.abs(idxDy) > 10.0) {
            continue;
          }
          const fwdToCenter = idxDx * scanFx + idxDy * scanFy;
          const latToCenter = Math.abs(idxDx * scanRx + idxDy * scanRy);
          if (latToCenter > 3.6) {
            continue;
          }
          const entryGap = fwdToCenter - 3.6 - selfFront;
          if (entryGap >= -0.8 && entryGap <= Math.max(2.6, v.speed * 0.55 + 1.0)) {
            const granted = this.tryAcquireIntersectionReservation(
              v,
              inter.id,
              inter.x,
              inter.y,
              axis,
              v.direction,
              intendedManeuver,
            );
            if (!granted) {
              waitingAtIntersection = true;
              v.intersectionWaitSec += dt;
              const holdGap = Math.max(0, entryGap);
              if (holdGap < mustStopDist) {
                mustStopDist = holdGap;
                yieldToAheadSpeed = 0;
              }
            } else {
              v.intersectionWaitSec = 0;
            }
            break;
          }
        }
      }
      if (!waitingAtIntersection && v.speed > 0.4) {
        v.intersectionWaitSec = 0;
      }

      // Brake smoothly to realistic urban cornering speed when approaching a 90-deg junction turn
      if (!v.turnArcActive && upcomingSignal !== 'none' && upcomingLinkDist < 3.0) {
        targetSpeed = Math.min(targetSpeed, 2.95);
      }

      // Update turnSignal: active turn > upcoming junction turn > overtaking lane-change > return merge
      if (v.turnArcActive) {
        v.turnSignal = v.turnArcT < 0.85 ? v.activeTurnDirection : 'none';
      } else if (upcomingSignal !== 'none') {
        v.turnSignal = upcomingSignal;
      } else if (v.laneMode === 'overtaking') {
        v.turnSignal =
          Math.abs(currentLaneShift - v.targetLaneShift) > 0.25
            ? v.targetLaneShift < 0
              ? 'left'
              : 'right'
            : 'none';
      } else if (v.laneMode === 'returning') {
        v.turnSignal = Math.abs(currentLaneShift) > 0.25 ? 'right' : 'none';
      } else {
        v.turnSignal = wantsOvertakeSignal;
      }

      // 4. IDM-lite longitudinal speed control
      const prevSpeed = v.speed;
      if (mustStopDist <= 0.05) {
        const decel = emergencyBrake ? TRAFFIC_EMERGENCY_DECEL : TRAFFIC_COMFORT_DECEL * 1.4;
        v.speed = Math.max(0, v.speed - decel * dt);
      } else if (mustStopDist < scanDist) {
        const safeApproach = Math.sqrt(2 * (TRAFFIC_COMFORT_DECEL * 0.65) * mustStopDist);
        targetSpeed = Math.min(targetSpeed, Math.max(yieldToAheadSpeed * 0.85, safeApproach));
        if (v.speed > targetSpeed) {
          const neededDecel = clamp(
            (v.speed * v.speed - targetSpeed * targetSpeed) / Math.max(0.4, 2 * mustStopDist),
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

      if (v.speed <= 0.02) {
        v.speed = 0;
      }

      // Track stopped & deadlock timers
      if (v.speed < 0.05) {
        v.stuckSeconds += dt;
      } else {
        v.stuckSeconds = 0;
      }
      if (v.speed < 0.15) {
        v.stoppedTimer += dt;
      } else {
        v.stoppedTimer = 0;
      }

      // 5. Commit junction turn transition smoothly upon entering intersection box (aheadDist <= 1.2) with swept-arc clearance
      const predictedNextS = v.s + v.direction * v.speed * dt;
      let transitioned = false;
      if (
        !v.turnArcActive &&
        !waitingAtIntersection &&
        !stoppedForRedLight &&
        v.speed > 0.05 &&
        v.junctionCooldown <= 0 &&
        upcomingLink !== null
      ) {
        const distToLink = (upcomingLink.fromS - v.s) * v.direction;
        const enteredTurnZone =
          (distToLink <= 1.2 && distToLink >= -0.8) ||
          (v.direction === 1 && v.s <= upcomingLink.fromS + 0.4 && predictedNextS >= upcomingLink.fromS - 0.6) ||
          (v.direction === -1 && v.s >= upcomingLink.fromS - 0.4 && predictedNextS <= upcomingLink.fromS + 0.6);
        if (enteredTurnZone) {
          const targetSpline = network[upcomingLink.toSplineIndex];
          if (targetSpline) {
            evaluateRoadSplineInto(targetSpline, upcomingLink.toS, this.linkSampleScratch);
            const arc = buildValidatedTurnArc(
              world,
              v.x,
              v.y,
              headingFx,
              headingFy,
              (sample.x + this.linkSampleScratch.x) * 0.5,
              (sample.y + this.linkSampleScratch.y) * 0.5,
              targetSpline,
              upcomingLink.toS,
              upcomingLink.toDir,
              v.kind,
            );
            const arcRoadSafe = arc.drivableScore === arc.totalChecks;
            const arcClear =
              arcRoadSafe &&
              this.isTurnArcClear(
                arc,
                targetSpline,
                upcomingLink.toDir,
                v.kind,
                i,
                ctx.carX,
                ctx.carY,
                ctx.carTierId ?? 'compact_sedan',
                ctx.pedestrians,
                parkedList,
              );
            if (arcClear) {
              v.splineIndex = upcomingLink.toSplineIndex;
              v.direction = upcomingLink.toDir;
              v.s = upcomingLink.toS;
              v.junctionCooldown = 2.5;
              v.laneMode = 'turning';
              v.targetLaneShift = 0;
              v.turnArcActive = true;
              v.turnArcP0X = arc.p0x;
              v.turnArcP0Y = arc.p0y;
              v.turnArcP1X = arc.p1x;
              v.turnArcP1Y = arc.p1y;
              v.turnArcP2X = arc.p2x;
              v.turnArcP2Y = arc.p2y;
              v.turnArcStartS = upcomingLink.toS;
              v.turnArcEndS = arc.endS;
              v.turnArcLength = arc.length;
              v.turnArcT = 0;
              v.activeTurnDirection = upcomingSignal;
              v.turnSignal = upcomingSignal;
              transitioned = true;
            }
          }
        }
      }

      // Handle spline endpoints cleanly (trigger at 2.0 tiles before dead-end so front bumpers never reach curbs!)
      const activeSpline = network[v.splineIndex]!;
      const nearSplineEnd =
        (v.direction === 1 && predictedNextS >= activeSpline.totalLength - 2.0) ||
        (v.direction === -1 && predictedNextS <= 2.0);
      if (!v.turnArcActive && !transitioned && nearSplineEnd) {
        let bestEndLink: SplineJunctionLink | null = null;
        let bestEndArc: QuadraticTurnArc | null = null;
        let bestAlignDot = -Infinity;
        let sawOccupiedLink = false;
        for (let jIdx = 0; jIdx < activeSpline.junctions.length; jIdx += 1) {
          const l = activeSpline.junctions[jIdx]!;
          if (Math.abs(l.fromS - v.s) > 4.2) {
            continue;
          }
          const targetSpline = network[l.toSplineIndex];
          if (!targetSpline) continue;
          evaluateRoadSplineInto(targetSpline, l.toS, this.linkSampleScratch);
          const toFx = this.linkSampleScratch.tx * l.toDir;
          const toFy = this.linkSampleScratch.ty * l.toDir;
          const alignDot = splineFx * toFx + splineFy * toFy;
          if (alignDot < -0.25) continue;

          const arc = buildValidatedTurnArc(
            world,
            v.x,
            v.y,
            headingFx,
            headingFy,
            (sample.x + this.linkSampleScratch.x) * 0.5,
            (sample.y + this.linkSampleScratch.y) * 0.5,
            targetSpline,
            l.toS,
            l.toDir,
            v.kind,
          );
          if (arc.drivableScore < arc.totalChecks) {
            continue;
          }
          if (
            !this.isTurnArcClear(
              arc,
              targetSpline,
              l.toDir,
              v.kind,
              i,
              ctx.carX,
              ctx.carY,
              ctx.carTierId ?? 'compact_sedan',
              ctx.pedestrians,
              parkedList,
            )
          ) {
            sawOccupiedLink = true;
            continue;
          }
          if (alignDot > bestAlignDot) {
            bestAlignDot = alignDot;
            bestEndLink = l;
            bestEndArc = arc;
          }
        }
        if (bestEndLink && bestEndArc) {
          const targetSpline = network[bestEndLink.toSplineIndex]!;
          evaluateRoadSplineInto(targetSpline, bestEndLink.toS, this.linkSampleScratch);
          const toFx = this.linkSampleScratch.tx * bestEndLink.toDir;
          const toFy = this.linkSampleScratch.ty * bestEndLink.toDir;
          const cross = splineFx * toFy - splineFy * toFx;
          const turnDir: 'none' | 'left' | 'right' =
            cross > 0.25 ? 'right' : cross < -0.25 ? 'left' : 'none';
          v.splineIndex = bestEndLink.toSplineIndex;
          v.direction = bestEndLink.toDir;
          v.s = bestEndLink.toS;
          v.junctionCooldown = 2.5;
          v.laneMode = 'turning';
          v.targetLaneShift = 0;
          v.turnArcActive = true;
          v.turnArcP0X = bestEndArc.p0x;
          v.turnArcP0Y = bestEndArc.p0y;
          v.turnArcP1X = bestEndArc.p1x;
          v.turnArcP1Y = bestEndArc.p1y;
          v.turnArcP2X = bestEndArc.p2x;
          v.turnArcP2Y = bestEndArc.p2y;
          v.turnArcStartS = bestEndLink.toS;
          v.turnArcEndS = bestEndArc.endS;
          v.turnArcLength = bestEndArc.length;
          v.turnArcT = 0;
          v.activeTurnDirection = turnDir;
          v.turnSignal = turnDir;
          transitioned = true;
        } else if (sawOccupiedLink) {
          v.speed = 0;
          v.brakeLightsOn = true;
        } else {
          this.releaseVehicleReservations(v.id);
          this.toRemoveIndices.push(i);
          continue;
        }
      }

      // 6. Sub-stepped 2D Ackermann / Pure-Pursuit Integration (ZERO crabbing, ZERO stopped drift!)
      const finalSpline = network[v.splineIndex]!;
      const wheelbase = getTrafficWheelbase(v.kind);
      if (v.speed <= 0.02) {
        v.speed = 0;
        v.vx = 0;
        v.vy = 0;
        v.lateralSpeed = 0;
        v.angularVelocity = 0;
      } else {
        const substeps = Math.min(8, Math.max(1, Math.ceil(dt / MAX_TRAFFIC_SUBSTEP)));
        let lastOmega = 0;

        // Cache curvature preview & 3-station proactive OBB curb-avoidance per 0.45 tiles of spline progress
        const isUrbanCurbed = finalSpline.roadClass === 'urban' || inCity;
        let stepMaxAheadCurv = v.cachedMaxAheadCurv;
        let stepResolvedLatOff = v.cachedCurbLatOff;
        let stepCurbClips = v.cachedCurbClips;

        if (!v.turnArcActive) {
          const needCurbRecheck =
            v.curbCheckSpline !== v.splineIndex ||
            v.laneMode !== 'lane' ||
            v.cachedCurbClips ||
            Math.abs(v.s - v.curbCheckS) >= 0.45;
          if (needCurbRecheck) {
            stepMaxAheadCurv = Math.abs(sample.curvature);
            if (isUrbanCurbed) {
              for (const probeDist of [2.0, 4.0]) {
                const sPr = clamp(
                  v.s + v.direction * probeDist,
                  0.5,
                  finalSpline.totalLength - 0.5,
                );
                evaluateRoadSplineInto(finalSpline, sPr, this.lookSampleScratch);
                const cAbs = Math.abs(this.lookSampleScratch.curvature);
                if (cAbs > stepMaxAheadCurv) stepMaxAheadCurv = cAbs;
              }
            }
            const baseOffHere = computeKindLaneOffset(
              finalSpline.roadClass,
              stepMaxAheadCurv,
              v.kind,
              inCity,
            );
            const shiftHere = v.laneMode === 'overtaking' ? v.targetLaneShift : 0;
            const desiredLatOff = baseOffHere + shiftHere;
            if (isUrbanCurbed || v.laneMode !== 'lane' || stepMaxAheadCurv > 0.03) {
              const probeMargin = 0.28;
              const probeNow1X = v.x + Math.cos(v.heading) * 1.2;
              const probeNow1Y = v.y + Math.sin(v.heading) * 1.2;
              const probeNow2X = v.x + Math.cos(v.heading) * 2.4;
              const probeNow2Y = v.y + Math.sin(v.heading) * 2.4;
              stepCurbClips =
                !isVehicleObbOnDrivableRoad(world, probeNow1X, probeNow1Y, v.heading, v.kind, probeMargin) ||
                !isVehicleObbOnDrivableRoad(world, probeNow2X, probeNow2Y, v.heading, v.kind, probeMargin) ||
                !this.isSplineOffsetCorridorClear(
                  world,
                  finalSpline,
                  v.s,
                  v.direction,
                  desiredLatOff,
                  v.kind,
                  probeMargin,
                );
              if (stepCurbClips) {
                if (v.speed > 2.6) {
                  v.speed = Math.max(2.6, v.speed - TRAFFIC_COMFORT_DECEL * dt);
                }
                const candidateOffs =
                  shiftHere !== 0
                    ? [desiredLatOff * 0.65, desiredLatOff * 0.35, 0.0]
                    : [baseOffHere * 0.4, 0.0, -0.35, -0.7];
                stepResolvedLatOff = 0.0;
                for (const easedOff of candidateOffs) {
                  if (
                    this.isSplineOffsetCorridorClear(
                      world,
                      finalSpline,
                      v.s,
                      v.direction,
                      easedOff,
                      v.kind,
                      probeMargin,
                    )
                  ) {
                    stepResolvedLatOff = easedOff;
                    break;
                  }
                }
              } else {
                stepResolvedLatOff = desiredLatOff;
              }
            } else {
              stepCurbClips = false;
              stepResolvedLatOff = desiredLatOff;
            }
            v.curbCheckS = v.s;
            v.curbCheckSpline = v.splineIndex;
            v.cachedCurbLatOff = stepResolvedLatOff;
            v.cachedCurbClips = stepCurbClips;
            v.cachedMaxAheadCurv = stepMaxAheadCurv;
          }
        }

        const needPerSubstepObbGuard =
          stepCurbClips || v.turnArcActive || v.laneMode !== 'lane' || stepMaxAheadCurv > 0.04;
        const effectiveSubsteps =
          needPerSubstepObbGuard || Math.abs(v.steeringAngle) >= 0.04
            ? substeps
            : 1;
        const stepH = dt / effectiveSubsteps;

        for (let sub = 0; sub < effectiveSubsteps; sub += 1) {
          if (v.speed <= 0.02) {
            v.speed = 0;
            lastOmega = 0;
            break;
          }

          let targetX: number;
          let targetY: number;

          if (v.turnArcActive) {
            const ld = clamp(1.5 + 0.3 * v.speed, 1.5, 2.8);
            const arcStep = (v.speed * stepH) / Math.max(0.5, v.turnArcLength);
            v.turnArcT = Math.min(1, v.turnArcT + arcStep);
            const tLook = v.turnArcT + ld / Math.max(1.0, v.turnArcLength);
            if (tLook <= 1.0) {
              targetX = evaluateQuadBezier(v.turnArcP0X, v.turnArcP1X, v.turnArcP2X, tLook);
              targetY = evaluateQuadBezier(v.turnArcP0Y, v.turnArcP1Y, v.turnArcP2Y, tLook);
            } else {
              const extraDist = (tLook - 1.0) * v.turnArcLength;
              const sExt = clamp(
                v.turnArcEndS + v.direction * extraDist,
                0.5,
                finalSpline.totalLength - 0.5,
              );
              evaluateRoadSplineInto(finalSpline, sExt, this.lookSampleScratch);
              const exFx = this.lookSampleScratch.tx * v.direction;
              const exFy = this.lookSampleScratch.ty * v.direction;
              const exRx = -exFy;
              const exRy = exFx;
              const exOff = computeKindLaneOffset(
                finalSpline.roadClass,
                this.lookSampleScratch.curvature,
                v.kind,
                true,
              );
              targetX = clamp(this.lookSampleScratch.x + exRx * exOff, 1.0, WORLD_SIZE_TILES - 2.0);
              targetY = clamp(this.lookSampleScratch.y + exRy * exOff, 1.0, WORLD_SIZE_TILES - 2.0);
            }
            const turnProbe1X = v.x + Math.cos(v.heading) * 1.25;
            const turnProbe1Y = v.y + Math.sin(v.heading) * 1.25;
            if (
              !isVehicleObbOnDrivableRoad(world, turnProbe1X, turnProbe1Y, v.heading, v.kind, 0.28) ||
              !isVehicleObbOnDrivableRoad(world, targetX, targetY, v.heading, v.kind, 0.22)
            ) {
              evaluateRoadSplineInto(
                finalSpline,
                clamp(v.turnArcEndS + v.direction * 1.5, 0.5, finalSpline.totalLength - 0.5),
                this.lookSampleScratch,
              );
              targetX = this.lookSampleScratch.x;
              targetY = this.lookSampleScratch.y;
            }
          } else {
            const rawLd =
              v.laneMode === 'overtaking' || v.laneMode === 'returning'
                ? clamp(2.1 + 0.36 * v.speed, 2.1, 4.2)
                : clamp(2.0 + 0.38 * v.speed - stepMaxAheadCurv * 6.5, 1.45, 4.5);
            const ld = isUrbanCurbed && stepMaxAheadCurv > 0.06 ? Math.min(rawLd, 2.1) : rawLd;
            const sLook = clamp(
              v.s + v.direction * ld,
              0.5,
              finalSpline.totalLength - 0.5,
            );
            evaluateRoadSplineInto(finalSpline, sLook, this.lookSampleScratch);
            const lFx = this.lookSampleScratch.tx * v.direction;
            const lFy = this.lookSampleScratch.ty * v.direction;
            const lRx = -lFy;
            const lRy = lFx;
            const useOff = stepResolvedLatOff ?? 0;
            targetX = clamp(
              this.lookSampleScratch.x + lRx * useOff,
              1.0,
              WORLD_SIZE_TILES - 2.0,
            );
            targetY = clamp(
              this.lookSampleScratch.y + lRy * useOff,
              1.0,
              WORLD_SIZE_TILES - 2.0,
            );
            if (
              stepCurbClips &&
              !isVehicleObbOnDrivableRoad(
                world,
                targetX,
                targetY,
                Math.atan2(lFy, lFx),
                v.kind,
                0.15,
              )
            ) {
              targetX = clamp(this.lookSampleScratch.x, 1.0, WORLD_SIZE_TILES - 2.0);
              targetY = clamp(this.lookSampleScratch.y, 1.0, WORLD_SIZE_TILES - 2.0);
            }
          }

          // Pure-pursuit steering law
          const alpha = wrapVehicleAngle(Math.atan2(targetY - v.y, targetX - v.x) - v.heading);
          const distToLook = Math.max(1.2, Math.hypot(targetX - v.x, targetY - v.y));
          const kappa = (2 * Math.sin(alpha)) / distToLook;
          const deltaDesired = clamp(
            Math.atan(wheelbase * kappa),
            -TRAFFIC_MAX_STEER_RAD,
            TRAFFIC_MAX_STEER_RAD,
          );
          if (v.speed > 0.05) {
            const maxSteerStep = TRAFFIC_STEER_RATE * stepH;
            v.steeringAngle += clamp(deltaDesired - v.steeringAngle, -maxSteerStep, maxSteerStep);
          }

          // Exact midpoint-heading integration (collinear chord => 0.0 exact lateral velocity)
          let omega = clamp((v.speed / wheelbase) * Math.tan(v.steeringAngle), -TRAFFIC_MAX_OMEGA, TRAFFIC_MAX_OMEGA);
          const dTheta = omega * stepH;
          const thetaMid = v.heading + 0.5 * dTheta;
          let nextX = clamp(v.x + Math.cos(thetaMid) * v.speed * stepH, 1.0, WORLD_SIZE_TILES - 2.0);
          let nextY = clamp(v.y + Math.sin(thetaMid) * v.speed * stepH, 1.0, WORLD_SIZE_TILES - 2.0);
          let nextHeading = wrapVehicleAngle(v.heading + dTheta);

          // Road-clamped OBB guard: steer smoothly inward toward road centerline before any corner touches a curb
          if (
            (needPerSubstepObbGuard || sub === effectiveSubsteps - 1) &&
            !isVehicleObbOnDrivableRoad(world, nextX, nextY, nextHeading, v.kind)
          ) {
            const sAheadCenter = clamp(
              v.s + v.direction * 1.4,
              0.5,
              finalSpline.totalLength - 0.5,
            );
            evaluateRoadSplineInto(finalSpline, sAheadCenter, this.lookSampleScratch);
            const cAlpha = wrapVehicleAngle(
              Math.atan2(this.lookSampleScratch.y - v.y, this.lookSampleScratch.x - v.x) - v.heading,
            );
            const signC = cAlpha >= 0 ? 1 : -1;
            const candidateDeltas = [
              clamp(cAlpha * 1.6, -TRAFFIC_MAX_STEER_RAD, TRAFFIC_MAX_STEER_RAD),
              clamp(cAlpha * 2.4, -TRAFFIC_MAX_STEER_RAD, TRAFFIC_MAX_STEER_RAD),
              signC * TRAFFIC_MAX_STEER_RAD,
              -signC * TRAFFIC_MAX_STEER_RAD,
            ];
            let foundFullSafe = false;
            const candidateSpeeds = [Math.min(v.speed, 2.6), Math.min(v.speed, 1.4)];
            for (const safeSpd of candidateSpeeds) {
              for (const dCand of candidateDeltas) {
                const omCand = clamp(
                  (safeSpd / wheelbase) * Math.tan(dCand),
                  -TRAFFIC_MAX_OMEGA,
                  TRAFFIC_MAX_OMEGA,
                );
                const dtCand = omCand * stepH;
                const tmCand = v.heading + 0.5 * dtCand;
                const cx = clamp(v.x + Math.cos(tmCand) * safeSpd * stepH, 1.0, WORLD_SIZE_TILES - 2.0);
                const cy = clamp(v.y + Math.sin(tmCand) * safeSpd * stepH, 1.0, WORLD_SIZE_TILES - 2.0);
                const ch = wrapVehicleAngle(v.heading + dtCand);
                if (isVehicleObbOnDrivableRoad(world, cx, cy, ch, v.kind)) {
                  v.steeringAngle = dCand;
                  v.speed = safeSpd;
                  omega = omCand;
                  nextX = cx;
                  nextY = cy;
                  nextHeading = ch;
                  foundFullSafe = true;
                  break;
                }
              }
              if (foundFullSafe) break;
            }
            if (!foundFullSafe) {
              const safeSpd = Math.min(v.speed, 1.8);
              const dSafe = candidateDeltas[2]!;
              const omSafe = clamp(
                (safeSpd / wheelbase) * Math.tan(dSafe),
                -TRAFFIC_MAX_OMEGA,
                TRAFFIC_MAX_OMEGA,
              );
              const dtSafe = omSafe * stepH;
              const tmSafe = v.heading + 0.5 * dtSafe;
              const sx = clamp(v.x + Math.cos(tmSafe) * safeSpd * stepH, 1.0, WORLD_SIZE_TILES - 2.0);
              const sy = clamp(v.y + Math.sin(tmSafe) * safeSpd * stepH, 1.0, WORLD_SIZE_TILES - 2.0);
              const sh = wrapVehicleAngle(v.heading + dtSafe);
              const currentlySafe = isVehicleObbOnDrivableRoad(world, v.x, v.y, v.heading, v.kind);
              const safeCenterDrivable = isDrivableRoadTile(
                world.getTile(Math.round(sx), Math.round(sy)),
              );
              const curDistCenterSq =
                (v.x - this.lookSampleScratch.x) * (v.x - this.lookSampleScratch.x) +
                (v.y - this.lookSampleScratch.y) * (v.y - this.lookSampleScratch.y);
              const safeDistCenterSq =
                (sx - this.lookSampleScratch.x) * (sx - this.lookSampleScratch.x) +
                (sy - this.lookSampleScratch.y) * (sy - this.lookSampleScratch.y);
              if (!currentlySafe && safeCenterDrivable && safeDistCenterSq < curDistCenterSq) {
                v.steeringAngle = dSafe;
                v.speed = safeSpd;
                omega = omSafe;
                nextX = sx;
                nextY = sy;
                nextHeading = sh;
              } else if (currentlySafe) {
                // Strictly refuse to step from a valid road pose onto a sidewalk corner
                v.steeringAngle = dSafe;
                v.speed = Math.max(0, v.speed - TRAFFIC_EMERGENCY_DECEL * stepH);
                omega = 0;
                nextX = v.x;
                nextY = v.y;
                nextHeading = v.heading;
              }
            }
          }

          v.x = nextX;
          v.y = nextY;
          v.heading = nextHeading;
          lastOmega = omega;

          if (v.turnArcActive) {
            v.s = v.turnArcStartS + (v.turnArcEndS - v.turnArcStartS) * v.turnArcT;
            if (
              v.turnArcT >= 0.96 ||
              Math.hypot(v.x - v.turnArcP2X, v.y - v.turnArcP2Y) < 0.75
            ) {
              v.turnArcActive = false;
              v.laneMode = 'lane';
              v.activeTurnDirection = 'none';
              v.s = projectVehicleOntoSpline(finalSpline, v.turnArcEndS, v.direction, v.x, v.y, true);
            }
          } else {
            v.s = clamp(v.s + v.direction * v.speed * stepH, 0, finalSpline.totalLength);
          }
        }

        if (!v.turnArcActive) {
          v.s = projectVehicleOntoSpline(
            finalSpline,
            v.s,
            v.direction,
            v.x,
            v.y,
            v.laneMode === 'recovering',
          );
        }

        v.angularVelocity = lastOmega;
        v.vx = Math.cos(v.heading) * v.speed;
        v.vy = Math.sin(v.heading) * v.speed;
        v.lateralSpeed = 0;
      }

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
      const idx = this.toRemoveIndices[r]!;
      const rem = this.vehicles[idx];
      if (rem) {
        this.releaseVehicleReservations(rem.id);
      }
      this.vehicles.splice(idx, 1);
    }

    // Road-clamped physical dual-circle separation passes (zero sidewalk climbs, zero sideways push when stopped)
    this.separateTrafficVehicles(world);
    this.separateParkedVehicles(world, parkedList);
    separateTrafficFromParkedPlayerCar(
      this.vehicles,
      ctx.carX,
      ctx.carY,
      ctx.carHeading,
      ctx.carSpeed,
      ctx.carTierId ?? 'compact_sedan',
      world,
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
    const cadence = getTrafficCadenceForHour(hour);
    const kindRollHash = hashCoords(
      this.seedHash ^ 0x5d47,
      (this.spawnCounter + 1) * 41,
      Math.round(hour * 10) * 19 + Math.round(playerX) * 7,
    );
    const rolledKind = rollVehicleKindForCadence(cadence, kindRollHash);
    const rolledDims = getVehicleDimensions(rolledKind);
    const minDistSq = minDist * minDist;
    const maxDistSq = maxDist * maxDist;
    const minClearanceSq = Math.pow(Math.max(6.0, rolledDims.axleOffset * 2 + 4.5), 2);
    const boundMinX = playerX - maxDist;
    const boundMaxX = playerX + maxDist;
    const boundMinY = playerY - maxDist;
    const boundMaxY = playerY + maxDist;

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
      if (
        spline.maxX < boundMinX ||
        spline.minX > boundMaxX ||
        spline.maxY < boundMinY ||
        spline.minY > boundMaxY
      ) {
        continue;
      }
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
          const laneOff = computeKindLaneOffset(spline.roadClass, sample.curvature, rolledKind);
          const lx = sample.x + rx * laneOff;
          const ly = sample.y + ry * laneOff;
          const heading = Math.atan2(fy, fx);
          const tx = Math.round(lx);
          const ty = Math.round(ly);

          // Fast O(1) distance/tile rejections first before OBB & intersection scans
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
          if (
            fixed.parkedVehicleTiles.has(`${tx},${ty}`) ||
            fixed.blockingPropTiles.has(`${tx},${ty}`)
          ) {
            continue;
          }
          // Reject spawning directly inside or immediately on top of an intersection box
          if (isNearRoadIntersection(lx, ly, 6.5)) {
            continue;
          }
          // Exact kind-matched OBB drivable road check (delivery_truck / van / sedan!)
          if (!isVehicleObbOnDrivableRoad(world, lx, ly, heading, rolledKind)) {
            continue;
          }

          // Check nearby curb-parked vehicles with capsule clearance (uses regional cache when available)
          const checkParked =
            this.nearbyParked.length > 0 ? this.nearbyParked : fixed.parkedVehicles;
          let parkedConflict = false;
          for (let p = 0; p < checkParked.length; p += 1) {
            const pv = checkParked[p]!;
            if (Math.abs(pv.tx - lx) > 3.5 || Math.abs(pv.ty - ly) > 3.5) continue;
            const pvDims = getVehicleDimensions(pv.kind);
            const minGap = rolledDims.radius + pvDims.radius + 1.2;
            const pdx = pv.tx - lx;
            const pdy = pv.ty - ly;
            if (pdx * pdx + pdy * pdy < minGap * minGap) {
              parkedConflict = true;
              break;
            }
          }
          if (parkedConflict) {
            continue;
          }
          candidates.push({
            splineIndex: spIdx,
            direction,
            s: sample.s,
            x: lx,
            y: ly,
            heading,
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
      undefined,
      rolledKind,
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
    kindOverride?: ParkedVehicleKind,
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

    this.spawnCounter += 1;
    const h =
      seedRoll !== undefined
        ? seedRoll
        : hashCoords(
            this.seedHash ^ 0x7c31,
            this.spawnCounter * 29,
            splineIndex * 37 + Math.round(clampedS),
          );

    // Preserve deterministic seedRoll kind indexing when kindOverride is omitted (backwards compatibility)
    const kind =
      kindOverride ?? TRAFFIC_VEHICLE_KINDS[(h >>> 4) % TRAFFIC_VEHICLE_KINDS.length]!;
    const laneOff = computeKindLaneOffset(spline.roadClass, sample.curvature, kind);
    const lx = clamp(sample.x + rx * laneOff, 1.0, WORLD_SIZE_TILES - 2.0);
    const ly = clamp(sample.y + ry * laneOff, 1.0, WORLD_SIZE_TILES - 2.0);
    const heading = Math.atan2(fy, fx);

    let driverPersonaId = `npc_driver_${this.spawnCounter}`;
    let driverName = 'Motorista Local';
    let driverAppearance: TrafficDriverAppearance = {
      skinHex: 0xd49b72,
      hairHex: 0x3b2416,
      shirtHex: 0x2563eb,
    };

    if (residents.length > 0) {
      const residentIdx =
        hashCoords(
          this.seedHash ^ 0x4e19,
          this.spawnCounter,
          splineIndex * 37 + Math.round(clampedS),
        ) % residents.length;
      const resident = residents[residentIdx]!;
      driverPersonaId = resident.persona.id;
      driverName = resident.persona.name;
      driverAppearance = {
        skinHex: resident.persona.appearance.skinHex,
        hairHex: resident.persona.appearance.hairHex,
        shirtHex: resident.persona.appearance.shirtHex,
      };
    }

    const color =
      kind === 'taxi'
        ? 0xe2b72f
        : TRAFFIC_VEHICLE_COLORS[(h >>> 8) % TRAFFIC_VEHICLE_COLORS.length]!;
    const cruiseFactor = ((h >>> 12) % 100) / 100;
    const followHeadwaySec = 0.9 + (((h >>> 16) % 80) / 100);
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
      lateralSpeed: 0,
      angularVelocity: 0,
      pitch: 0,
      roll: 0,
      wheelSpinPhase: 0,
      brakeLightsOn: false,
      headlightsOn,
      stoppedTimer: 0,
      stuckSeconds: 0,
      junctionCooldown: 0,
      laneMode: 'lane',
      targetLaneShift: 0,
      overtakeEndS: 0,
      overtakeWaitSec: 0,
      reservedIntersectionId: null,
      intersectionWaitSec: 0,
      followHeadwaySec,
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
      activeTurnDirection: 'none',
      curbCheckS: Number.NaN,
      curbCheckSpline: -1,
      cachedCurbLatOff: laneOff,
      cachedCurbClips: false,
      cachedMaxAheadCurv: 0,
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
      vx: v.vx,
      vy: v.vy,
      lateralSpeed: v.lateralSpeed,
      steeringAngle: v.steeringAngle,
      wheelSpinPhase: v.wheelSpinPhase,
      pitch: v.pitch,
      roll: v.roll,
      headlightsOn: v.headlightsOn,
      brakeLightsOn: v.brakeLightsOn,
      turnSignal: v.turnSignal,
      stuckSeconds: v.stuckSeconds,
      health: Math.round(v.health),
      damageZones: { ...v.damageZones },
      isCrashed: v.isCrashed,
      hazardLightsOn: v.hazardLightsOn,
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
   * Applies real rigid-body momentum transfer, road-aware positional pushout, directional damage,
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
      world?: WorldMap;
    },
  ): boolean {
    const v = this.vehicles.find((item) => item.id === vehicleId);
    if (!v) return false;

    const pushX = options?.pushX ?? 0;
    const pushY = options?.pushY ?? 0;
    const dmg = options?.damage ?? 0;
    const hasVelocityDelta =
      Math.abs(dvx) > 1e-4 || Math.abs(dvy) > 1e-4 || Math.abs(dOmega) > 1e-4;

    if (pushX !== 0 || pushY !== 0) {
      if (options?.world && (!hasVelocityDelta || dmg < 15)) {
        const candX = clamp(v.x + pushX, 1, WORLD_SIZE_TILES - 2);
        const candY = clamp(v.y + pushY, 1, WORLD_SIZE_TILES - 2);
        if (isVehicleObbOnDrivableRoad(options.world, candX, candY, v.heading, v.kind)) {
          v.x = candX;
          v.y = candY;
        } else {
          this.applyRoadSafePush(options.world, v, pushX, pushY);
        }
      } else {
        v.x = clamp(v.x + pushX, 1, WORLD_SIZE_TILES - 2);
        v.y = clamp(v.y + pushY, 1, WORLD_SIZE_TILES - 2);
      }
    }

    const freshCrash = (v.accidentTimer ?? 0) <= 0;
    const baseVx = freshCrash ? v.vx : (v.knockVx ?? v.vx);
    const baseVy = freshCrash ? v.vy : (v.knockVy ?? v.vy);
    if (hasVelocityDelta) {
      const recoverySec = dmg < 15 ? 2.2 : 4.5;
      v.knockVx = clamp(baseVx + dvx, -10, 10);
      v.knockVy = clamp(baseVy + dvy, -10, 10);
      v.angularVelocity = clamp(v.angularVelocity + dOmega, -4.0, 4.0);
      v.accidentTimer = Math.max(v.accidentTimer ?? 0, recoverySec);
      v.brakeLightsOn = true;
      v.hazardLightsOn = true;
      v.speed = 0;
      v.stuckSeconds = 0;
      this.releaseVehicleReservations(v.id);
    }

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
