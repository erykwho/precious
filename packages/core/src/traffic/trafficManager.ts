import type {
  TrafficDriverAppearance,
  TrafficVehicleSnapshot,
} from '../entities/types.js';
import type { ResidentRecord } from '../npcs/population.js';
import type { DynamicVehicleCollider } from '../physics/collision.js';
import {
  VEHICLE_MAX_STEER_RAD,
  VEHICLE_WHEELBASE,
  VEHICLE_WHEEL_RADIUS,
  wrapVehicleAngle,
} from '../physics/vehiclePhysics.js';
import { hashCoords, hashSeed } from '../rng/prng.js';
import type { WeatherState } from '../weather/weatherSystem.js';
import type { WorldMap } from '../world/chunkGenerator.js';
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
  ParkedVehicleKind,
  StreetProp,
  WORLD_SIZE_TILES,
  isDrivableRoadTile,
} from '../world/types.js';

export const MAX_ACTIVE_TRAFFIC_CARS = 12;
export const TRAFFIC_LANE_OFFSET = 0.95;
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

    splines.push({
      index: splines.length,
      id: spec.id,
      roadClass: spec.roadClass,
      halfWidth: spec.halfWidth,
      totalLength,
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
 * Evaluates a spline at continuous arc-length `s` by linearly interpolating adjacent samples.
 */
export function evaluateRoadSplineAtS(spline: RoadLaneSpline, s: number): RoadLaneSample {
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

  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    tx,
    ty,
    nx: -ty,
    ny: tx,
    s: clampedS,
    curvature: a.curvature + (b.curvature - a.curvature) * t,
  };
}

/**
 * Deterministic spline-based NPC traffic manager.
 * - Zero `Math.random()`, zero `Date.now()`, pure TypeScript (`INV-ARCH-01`, `INV-ARCH-02`).
 * - Transient traffic state is NOT persisted; reconstructed deterministically on start/load.
 */
export class TrafficManager {
  private readonly seedHash: number;
  private readonly vehicles: InternalTrafficVehicle[] = [];
  private trafficLights: ReadonlyArray<StreetProp> | null = null;
  private spawnCounter = 0;
  private spawnCooldownSec = 0;

  constructor(seed: string) {
    this.seedHash = hashSeed(seed);
  }

  private ensureTrafficLights(world: WorldMap): ReadonlyArray<StreetProp> {
    if (this.trafficLights) {
      return this.trafficLights;
    }
    const fixed = world.getFixedWorldData();
    this.trafficLights = fixed.streetProps.filter((p) => p.kind === 'traffic_light');
    return this.trafficLights;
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
    const toRemove = new Set<number>();

    for (let i = 0; i < this.vehicles.length; i += 1) {
      const v = this.vehicles[i]!;
      const spline = network[v.splineIndex];
      if (!spline) {
        toRemove.add(i);
        continue;
      }

      if (v.junctionCooldown > 0) {
        v.junctionCooldown = Math.max(0, v.junctionCooldown - dt);
      }

      const sample = evaluateRoadSplineAtS(spline, v.s);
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

      const checkObstacle = (
        ox: number,
        oy: number,
        minGap: number,
        lateralTol: number,
        obstacleForwardSpeed: number,
        isEmergencyVulnerable: boolean,
      ): void => {
        const dx = ox - v.x;
        const dy = oy - v.y;
        const forward = dx * fx + dy * fy;
        if (forward <= 0.1 || forward > scanDist + minGap) {
          return;
        }
        const lateral = Math.abs(dx * rx + dy * ry);
        if (lateral > lateralTol) {
          return;
        }
        const gap = forward - minGap;
        if (gap <= 0) {
          mustStopDist = Math.min(mustStopDist, 0);
          if (isEmergencyVulnerable) {
            emergencyBrake = true;
          }
        } else {
          mustStopDist = Math.min(mustStopDist, gap);
          if (obstacleForwardSpeed < yieldToAheadSpeed) {
            yieldToAheadSpeed = Math.max(0, obstacleForwardSpeed);
          }
        }
      };

      // 3a. Other traffic cars ahead (with deterministic deadlock right-of-way by numericId)
      for (let j = 0; j < this.vehicles.length; j += 1) {
        if (j === i) {
          continue;
        }
        const other = this.vehicles[j]!;
        // If both cars are deadlocked > 12s, higher numericId yields while lower numericId creeps through
        if (
          v.stoppedTimer > TRAFFIC_DEADLOCK_SECONDS &&
          other.stoppedTimer > TRAFFIC_DEADLOCK_SECONDS &&
          v.numericId < other.numericId
        ) {
          continue;
        }
        const otherFwdSpeed = other.vx * fx + other.vy * fy;
        checkObstacle(other.x, other.y, TRAFFIC_MIN_GAP_CAR, 1.15, Math.max(0, otherFwdSpeed), false);
      }

      // 3b. Player car (brake smoothly to >= 2.6 tiles)
      const playerCarFwdSpeed = Math.cos(ctx.carHeading) * ctx.carSpeed * fx +
        Math.sin(ctx.carHeading) * ctx.carSpeed * fy;
      checkObstacle(
        ctx.carX,
        ctx.carY,
        TRAFFIC_MIN_GAP_PLAYER_CAR,
        1.25,
        Math.max(0, playerCarFwdSpeed),
        true,
      );

      // 3c. Player on foot (brake early >= 3.2 tiles so NPC cars NEVER hit the player — INV-BIZ-04)
      if (!ctx.playerInCar) {
        checkObstacle(ctx.playerX, ctx.playerY, TRAFFIC_MIN_GAP_PLAYER_FOOT, 1.55, 0, true);
      }

      // 3d. Pedestrians on/near the road ahead (< 2.8 tiles)
      for (const ped of ctx.pedestrians) {
        checkObstacle(ped.x, ped.y, TRAFFIC_MIN_GAP_PEDESTRIAN, 1.25, 0, true);
      }

      // 3e. Pre-indexed traffic lights ahead
      const axis: 'ew' | 'ns' = Math.abs(fx) >= Math.abs(fy) ? 'ew' : 'ns';
      const lightPhase = getTrafficLightPhase(ctx.elapsedMinutes, axis);
      if (lightPhase !== 'green') {
        for (const light of lights) {
          const dx = light.tx - v.x;
          const dy = light.ty - v.y;
          const forward = dx * fx + dy * fy;
          if (forward >= 1.2 && forward <= 5.0) {
            const lateral = Math.abs(dx * rx + dy * ry);
            if (lateral <= 3.8) {
              const stopGap = Math.max(0, forward - 2.0);
              mustStopDist = Math.min(mustStopDist, stopGap);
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

      // Advance arc-length position
      const prevS = v.s;
      v.s += v.direction * v.speed * dt;

      // Check spline junction transitions
      let transitioned = false;
      if (v.junctionCooldown <= 0 && spline.junctions.length > 0) {
        for (const link of spline.junctions) {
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
          const targetSample = evaluateRoadSplineAtS(targetSpline, link.toS);
          const toFx = targetSample.tx * link.toDir;
          const toFy = targetSample.ty * link.toDir;
          const alignDot = fx * toFx + fy * toFy;
          // Reject U-turns
          if (alignDot < -0.25) {
            continue;
          }
          const nearEnd =
            (v.direction === 1 && spline.totalLength - v.s < 5.0) ||
            (v.direction === -1 && v.s < 5.0);
          const turnRoll = hashCoords(
            this.seedHash ^ 0x3b91,
            v.numericId * 31 + Math.round(link.fromS),
            link.toSplineIndex * 17 + (link.toDir > 0 ? 1 : 2),
          ) % 100;
          if (nearEnd || turnRoll < 42) {
            v.splineIndex = link.toSplineIndex;
            v.direction = link.toDir;
            v.s = link.toS;
            v.junctionCooldown = 2.5;
            transitioned = true;
            break;
          }
        }
      }

      // Handle spline endpoints cleanly
      const activeSpline = network[v.splineIndex]!;
      if (!transitioned && (v.s <= 0.5 || v.s >= activeSpline.totalLength - 0.5)) {
        // Look for any junction within 5 tiles of this endpoint
        const endLink = activeSpline.junctions.find(
          (l) => Math.abs(l.fromS - v.s) <= 5.0,
        );
        if (endLink) {
          v.splineIndex = endLink.toSplineIndex;
          v.direction = endLink.toDir;
          v.s = endLink.toS;
          v.junctionCooldown = 2.5;
        } else {
          // Despawn cleanly at world-edge dead end
          toRemove.add(i);
          continue;
        }
      }

      // Update world position & visual kinematics
      const finalSpline = network[v.splineIndex]!;
      const nextSample = evaluateRoadSplineAtS(finalSpline, v.s);
      const nextFx = nextSample.tx * v.direction;
      const nextFy = nextSample.ty * v.direction;
      const nextRx = -nextFy;
      const nextRy = nextFx;

      const targetX = clamp(
        nextSample.x + nextRx * TRAFFIC_LANE_OFFSET,
        1.0,
        WORLD_SIZE_TILES - 2.0,
      );
      const targetY = clamp(
        nextSample.y + nextRy * TRAFFIC_LANE_OFFSET,
        1.0,
        WORLD_SIZE_TILES - 2.0,
      );

      // Smoothly blend position on junction turns to avoid visual snapping
      const posAlpha = transitioned ? 0.35 : 1.0;
      v.x += (targetX - v.x) * posAlpha;
      v.y += (targetY - v.y) * posAlpha;

      const prevHeading = v.heading;
      const desiredHeading = Math.atan2(nextFy, nextFx);
      const headingDiff = wrapVehicleAngle(desiredHeading - v.heading);
      const headingAlpha = 1 - Math.exp(-10 * dt);
      v.heading = wrapVehicleAngle(v.heading + headingDiff * headingAlpha);
      v.angularVelocity = dt > 1e-5 ? wrapVehicleAngle(v.heading - prevHeading) / dt : 0;

      v.vx = Math.cos(v.heading) * v.speed;
      v.vy = Math.sin(v.heading) * v.speed;

      v.steeringAngle = clamp(
        Math.atan(VEHICLE_WHEELBASE * nextSample.curvature * v.direction),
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
    }

    if (toRemove.size > 0) {
      for (let i = this.vehicles.length - 1; i >= 0; i -= 1) {
        if (toRemove.has(i)) {
          this.vehicles.splice(i, 1);
        }
      }
    }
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
      // Step every 6 tiles along the spline for fast deterministic sampling
      for (let s = 6; s < spline.totalLength - 6; s += 6) {
        const sample = evaluateRoadSplineAtS(spline, s);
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
          if (fixed.parkedVehicleTiles.has(`${tx},${ty}`) || fixed.blockingPropTiles.has(`${tx},${ty}`)) {
            continue;
          }
          // Check clearance from player, player car, and existing traffic cars
          if ((lx - playerX) * (lx - playerX) + (ly - playerY) * (ly - playerY) < minClearanceSq) {
            continue;
          }
          if ((lx - carX) * (lx - carX) + (ly - carY) * (ly - carY) < minClearanceSq) {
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
            s,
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

    this.spawnCounter += 1;
    const h = hashCoords(
      this.seedHash ^ 0x7c31,
      this.spawnCounter * 29,
      Math.round(playerX) * 13 + Math.round(playerY) * 7,
    );
    const pick = candidates[h % candidates.length]!;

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
        hashCoords(this.seedHash ^ 0x4e19, this.spawnCounter, pick.splineIndex * 37 + Math.round(pick.s)) %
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

    const spline = network[pick.splineIndex]!;
    const inCity = getCityContainingTile(Math.round(pick.x), Math.round(pick.y)) !== null;
    const initialSpeed =
      spline.roadClass === 'highway' && !inCity ? 6.5 : 3.5;

    this.vehicles.push({
      id: `traffic_${this.spawnCounter}`,
      numericId: this.spawnCounter,
      kind,
      color,
      driverPersonaId,
      driverName,
      driverAppearance,
      splineIndex: pick.splineIndex,
      direction: pick.direction,
      s: pick.s,
      speed: initialSpeed,
      cruiseFactor,
      x: pick.x,
      y: pick.y,
      heading: pick.heading,
      steeringAngle: 0,
      vx: Math.cos(pick.heading) * initialSpeed,
      vy: Math.sin(pick.heading) * initialSpeed,
      angularVelocity: 0,
      pitch: 0,
      roll: 0,
      wheelSpinPhase: 0,
      brakeLightsOn: false,
      headlightsOn,
      stoppedTimer: 0,
      junctionCooldown: 1.0,
    });

    return true;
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
    }));
  }

  public getAvoidanceList(): Array<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    speed: number;
  }> {
    return this.vehicles.map((v) => ({
      x: v.x,
      y: v.y,
      vx: v.vx,
      vy: v.vy,
      speed: v.speed,
    }));
  }

  public getDynamicColliders(): DynamicVehicleCollider[] {
    return this.vehicles.map((v) => ({
      x: v.x,
      y: v.y,
      heading: v.heading,
      vx: v.vx,
      vy: v.vy,
    }));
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
