import type {
  CarState,
  VehicleControlInput,
  VehicleSurface,
} from '../entities/types.js';
import { vectorToFacingDirection } from '../vision/visibility.js';
import type { WeatherState } from '../weather/weatherSystem.js';
import type { WorldMap } from '../world/chunkGenerator.js';
import { TileCoord, TileKind, WORLD_SIZE_TILES } from '../world/types.js';
import {
  BrokenPropHit,
  DynamicTrafficImpulse,
  DynamicVehicleCollider,
  VehicleCollisionEventData,
  isVehicleBlockedTile,
  resolveVehicleDynamicVehicleCollision,
  resolveVehicleWorldCollision,
} from './collision.js';
import {
  computeSteeringAlignmentPull,
  createDefaultCarDamageZones,
  getCarConditionModifiers,
  isEngineSputtering,
} from './carCondition.js';

export const VEHICLE_PHYSICS_MAX_SUBSTEP = 1 / 60;
export const VEHICLE_MAX_SUBSTEPS = 16;

export const VEHICLE_WHEELBASE = 1.15;
export const VEHICLE_MAX_STEER_RAD = 0.62;
export const VEHICLE_STEER_RATE = 4.8;
export const VEHICLE_STEER_RETURN_RATE = 6.0;

export const VEHICLE_MAX_FORWARD_SPEED = 11.4;
export const VEHICLE_AUTOPILOT_CRUISE_SPEED = 11.2;
export const VEHICLE_MAX_REVERSE_SPEED = -3.8;

export const VEHICLE_ACCEL_RATE = 9.8;
export const VEHICLE_REVERSE_ACCEL = 6.8;
export const VEHICLE_BRAKE_DECEL = 15.0;
export const VEHICLE_HANDBRAKE_DECEL = 11.5;
export const VEHICLE_COAST_DRAG = 2.1;
export const VEHICLE_ACTIVE_ROLLING_DRAG_FACTOR = 0.15;
export const VEHICLE_AERO_DRAG = 0.035;
export const VEHICLE_WHEEL_RADIUS = 0.18;

export interface VehicleTractionParams {
  lateralGrip: number;
  rollingDragMult: number;
  maxSpeedMult: number;
  accelMult: number;
}

export interface VehicleStepContext {
  world: WorldMap;
  weather: WeatherState;
  hasFuel: boolean;
  carHealth?: number;
  input: VehicleControlInput;
  maxForwardSpeedOverride?: number;
  dynamicVehicles?: ReadonlyArray<DynamicVehicleCollider>;
  brokenPropIds?: ReadonlySet<string>;
  simSeconds?: number;
}

export interface VehicleStepResult {
  distanceTraveled: number;
  collided: boolean;
  impactSpeed: number;
  events?: VehicleCollisionEventData[];
  brokenProps?: BrokenPropHit[];
  trafficImpulses?: DynamicTrafficImpulse[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Normalizes an angle in radians to (-PI, PI].
 */
export function wrapVehicleAngle(rad: number): number {
  if (!Number.isFinite(rad)) {
    return 0;
  }
  const twoPi = Math.PI * 2;
  const wrapped = ((((rad + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  return wrapped <= -Math.PI ? Math.PI : wrapped;
}

export function tileKindToVehicleSurface(kind: TileKind): VehicleSurface {
  if (kind === 'road' || kind === 'bridge') return 'road';
  if (kind === 'sidewalk') return 'sidewalk';
  if (kind === 'park') return 'park';
  return 'grass';
}

const SURFACE_BASE_TRACTION: Record<
  VehicleSurface,
  {
    clear: number;
    overcast: number;
    rain: number;
    storm: number;
    rollingDragMult: number;
    maxSpeedMult: number;
    accelMult: number;
  }
> = {
  road: {
    clear: 9.5,
    overcast: 9.0,
    rain: 6.2,
    storm: 4.8,
    rollingDragMult: 1.0,
    maxSpeedMult: 1.0,
    accelMult: 1.0,
  },
  sidewalk: {
    clear: 7.5,
    overcast: 7.1,
    rain: 5.5,
    storm: 4.2,
    rollingDragMult: 1.35,
    maxSpeedMult: 0.78,
    accelMult: 0.85,
  },
  grass: {
    clear: 4.5,
    overcast: 4.2,
    rain: 3.2,
    storm: 2.4,
    rollingDragMult: 2.1,
    maxSpeedMult: 0.58,
    accelMult: 0.65,
  },
  park: {
    clear: 4.5,
    overcast: 4.2,
    rain: 3.2,
    storm: 2.4,
    rollingDragMult: 2.0,
    maxSpeedMult: 0.6,
    accelMult: 0.68,
  },
};

/**
 * Deterministic 4x4 surface x weather traction lookup.
 */
export function getVehicleTraction(
  surface: VehicleSurface,
  weather: WeatherState,
): VehicleTractionParams {
  const row = SURFACE_BASE_TRACTION[surface];
  const intensity = clamp(Number.isFinite(weather.intensity) ? weather.intensity : 0.5, 0, 1);

  let lateralGrip = row.clear;
  let weatherDragMult = 1.0;
  let weatherAccelMult = 1.0;

  if (weather.kind === 'overcast') {
    lateralGrip = row.clear + (row.overcast - row.clear) * Math.max(0.5, intensity);
  } else if (weather.kind === 'rain') {
    lateralGrip = row.overcast + (row.rain - row.overcast) * (0.65 + 0.35 * intensity);
    weatherDragMult = 1.05;
    weatherAccelMult = 0.92;
  } else if (weather.kind === 'storm') {
    lateralGrip = row.rain + (row.storm - row.rain) * (0.65 + 0.35 * intensity);
    weatherDragMult = 1.12;
    weatherAccelMult = 0.85;
  }

  return {
    lateralGrip,
    rollingDragMult: row.rollingDragMult * weatherDragMult,
    maxSpeedMult: row.maxSpeedMult,
    accelMult: row.accelMult * weatherAccelMult,
  };
}

export function createNeutralVehicleInput(): VehicleControlInput {
  return { throttle: 0, brake: 0, steer: 0, handbrake: false };
}

export function sanitizeVehicleInput(
  input?: Partial<VehicleControlInput> | null,
): VehicleControlInput {
  if (!input) {
    return createNeutralVehicleInput();
  }
  const throttle =
    typeof input.throttle === 'number' && Number.isFinite(input.throttle)
      ? clamp(input.throttle, 0, 1)
      : 0;
  const brake =
    typeof input.brake === 'number' && Number.isFinite(input.brake)
      ? clamp(input.brake, 0, 1)
      : 0;
  const steer =
    typeof input.steer === 'number' && Number.isFinite(input.steer)
      ? clamp(input.steer, -1, 1)
      : 0;
  const handbrake = Boolean(input.handbrake);
  return { throttle, brake, steer, handbrake };
}

export function createDefaultCarState(
  tx: number,
  ty: number,
  heading = 0,
  inCar = false,
  surface: VehicleSurface = 'road',
): CarState {
  const safeHeading = wrapVehicleAngle(heading);
  const safeTx = Math.max(0, Math.min(WORLD_SIZE_TILES - 1, Math.round(tx)));
  const safeTy = Math.max(0, Math.min(WORLD_SIZE_TILES - 1, Math.round(ty)));
  return {
    x: tx,
    y: ty,
    tileX: safeTx,
    tileY: safeTy,
    facingDir: vectorToFacingDirection(Math.cos(safeHeading), Math.sin(safeHeading)),
    inCar,
    heading: safeHeading,
    steeringAngle: 0,
    speed: 0,
    lateralVelocity: 0,
    angularVelocity: 0,
    vx: 0,
    vy: 0,
    pitch: 0,
    roll: 0,
    brakeLightsOn: false,
    reverseLightsOn: false,
    wheelSpinPhase: 0,
    surface,
    controlMode: 'autopilot',
    headlightsOn: false,
    hornTimer: 0,
    seatbeltFastened: false,
    damageZones: createDefaultCarDamageZones(),
    handbrakeActive: false,
  };
}

export type CarGearLabel = 'P' | 'R' | 'N' | 'D';

/**
 * Single source of truth for HUD and 3D cockpit gear indicator ('P' | 'R' | 'N' | 'D').
 * Ensures parked/neutral/handbrake state matches identically across touch, keyboard Space, and 3D gauge cluster.
 */
export function deriveCarGearLabel(
  car: Pick<CarState, 'speed' | 'reverseLightsOn' | 'inCar' | 'handbrakeActive'>,
  handbrakeHeld = false,
): CarGearLabel {
  if (car.speed < -0.15 || car.reverseLightsOn) return 'R';
  if (car.speed > 0.15) return 'D';
  if (!car.inCar || car.handbrakeActive || handbrakeHeld) return 'P';
  return 'N';
}

/**
 * Advances continuous Multi-DOF Ackermann vehicle physics with fixed substeps (<= 1/60s),
 * surface x weather traction, reverse gear, handbrake drift, suspension pitch/roll,
 * and dual-circle scrape-and-slide world collision.
 */
export function stepVehiclePhysics(
  car: CarState,
  dt: number,
  ctx: VehicleStepContext,
): VehicleStepResult {
  if (!Number.isFinite(dt) || dt <= 0) {
    return { distanceTraveled: 0, collided: false, impactSpeed: 0 };
  }

  const input = sanitizeVehicleInput(ctx.input);
  car.handbrakeActive = input.handbrake;
  const substeps = Math.min(
    VEHICLE_MAX_SUBSTEPS,
    Math.max(1, Math.ceil(dt / VEHICLE_PHYSICS_MAX_SUBSTEP)),
  );
  const h = dt / substeps;
  const twoPi = Math.PI * 2;

  let totalDistance = 0;
  let anyCollided = false;
  let maxImpact = 0;
  const events: VehicleCollisionEventData[] = [];
  const brokenProps: BrokenPropHit[] = [];
  const trafficImpulses: DynamicTrafficImpulse[] = [];
  const simSeconds = ctx.simSeconds ?? 0;

  for (let i = 0; i < substeps; i += 1) {
    const sampleTx = clamp(Math.round(car.x), 0, WORLD_SIZE_TILES - 1);
    const sampleTy = clamp(Math.round(car.y), 0, WORLD_SIZE_TILES - 1);
    car.surface = tileKindToVehicleSurface(ctx.world.getTile(sampleTx, sampleTy));
    const traction = getVehicleTraction(car.surface, ctx.weather);

    const cond = getCarConditionModifiers(ctx.carHealth ?? 100);
    const sputtering = isEngineSputtering(car.damageZones, simSeconds + i * h);
    const canEngineDrive = ctx.hasFuel && cond.canDrive && !sputtering;
    const alignPull = computeSteeringAlignmentPull(car.damageZones);

    // 1. Steering angle with speed-sensitive damping (manual mode), alignment pull & self-centering
    const speedFactor =
      car.controlMode === 'manual' ? 1 / (1 + Math.abs(car.speed) * 0.065) : 1.0;
    const targetSteer = clamp(input.steer * VEHICLE_MAX_STEER_RAD * speedFactor + alignPull * (Math.abs(car.speed) > 0.4 ? 1 : 0), -VEHICLE_MAX_STEER_RAD, VEHICLE_MAX_STEER_RAD);
    if (Math.abs(input.steer) < 0.05 && Math.abs(alignPull) < 0.01) {
      const maxReturn = VEHICLE_STEER_RETURN_RATE * cond.steerResponseMult * h;
      if (Math.abs(car.steeringAngle) <= maxReturn) {
        car.steeringAngle = 0;
      } else {
        car.steeringAngle -= Math.sign(car.steeringAngle) * maxReturn;
      }
    } else {
      const steerDelta = targetSteer - car.steeringAngle;
      const maxStep = VEHICLE_STEER_RATE * cond.steerResponseMult * h;
      car.steeringAngle += clamp(steerDelta, -maxStep, maxStep);
    }
    car.steeringAngle = clamp(car.steeringAngle, -VEHICLE_MAX_STEER_RAD, VEHICLE_MAX_STEER_RAD);

    // 2. Longitudinal acceleration, braking & reverse gear
    const prevSpeed = car.speed;
    const effectiveThrottle = canEngineDrive ? input.throttle : 0;
    const maxFwd =
      (ctx.maxForwardSpeedOverride ?? VEHICLE_MAX_FORWARD_SPEED) *
      traction.maxSpeedMult *
      Math.max(0.1, cond.speedMult);
    const maxRev = VEHICLE_MAX_REVERSE_SPEED * traction.maxSpeedMult * Math.max(0.1, cond.speedMult);

    const wantsReverse =
      input.brake > 0.05 && car.speed <= 0.15 && effectiveThrottle < 0.05 && !input.handbrake;

    if (wantsReverse) {
      if (canEngineDrive) {
        if (car.speed > 0) {
          car.speed = Math.max(0, car.speed - input.brake * VEHICLE_BRAKE_DECEL * h);
        } else {
          car.speed -= input.brake * VEHICLE_REVERSE_ACCEL * traction.accelMult * cond.accelMult * h;
        }
      } else if (car.speed !== 0) {
        const stopStep = input.brake * VEHICLE_BRAKE_DECEL * h;
        car.speed = Math.abs(car.speed) <= stopStep ? 0 : car.speed - Math.sign(car.speed) * stopStep;
      }
      car.reverseLightsOn = true;
      car.brakeLightsOn = false;
    } else {
      car.reverseLightsOn = car.speed < -0.15;
      if (effectiveThrottle > 0.01) {
        if (car.speed < 0) {
          // Pressing gas while reversing brakes to 0 first
          car.speed = Math.min(0, car.speed + effectiveThrottle * VEHICLE_BRAKE_DECEL * h);
        } else {
          car.speed += effectiveThrottle * VEHICLE_ACCEL_RATE * traction.accelMult * cond.accelMult * h;
        }
      }
      if (input.brake > 0.05) {
        const brakeStep = input.brake * VEHICLE_BRAKE_DECEL * h;
        if (Math.abs(car.speed) <= brakeStep) {
          car.speed = 0;
        } else {
          car.speed -= Math.sign(car.speed) * brakeStep;
        }
      }
      if (input.handbrake) {
        const hbStep = VEHICLE_HANDBRAKE_DECEL * h;
        if (Math.abs(car.speed) <= hbStep) {
          car.speed = 0;
        } else {
          car.speed -= Math.sign(car.speed) * hbStep;
        }
      }
      car.brakeLightsOn = input.brake > 0.05 || input.handbrake;
    }

    // Rolling + aerodynamic drag (reduced rolling resistance under active drive torque so off-road forward/reverse never stalls)
    if (car.speed !== 0) {
      const activelyDriven =
        canEngineDrive &&
        ((wantsReverse && car.speed <= 0) || (effectiveThrottle > 0.05 && car.speed >= 0));
      const rollingDragFactor = activelyDriven ? VEHICLE_ACTIVE_ROLLING_DRAG_FACTOR : 1.0;
      const dragDecel =
        (VEHICLE_COAST_DRAG * traction.rollingDragMult * rollingDragFactor +
          VEHICLE_AERO_DRAG * car.speed * car.speed) *
        h;
      if (Math.abs(car.speed) <= dragDecel) {
        car.speed = 0;
      } else {
        car.speed -= Math.sign(car.speed) * dragDecel;
      }
    }

    car.speed = clamp(car.speed, maxRev, maxFwd);
    if (Math.abs(car.speed) < 0.02 && effectiveThrottle < 0.05 && input.brake < 0.05) {
      car.speed = 0;
    }

    // 3. Ackermann yaw + lateral drift slip
    const targetOmega = (car.speed / VEHICLE_WHEELBASE) * Math.tan(car.steeringAngle);
    const omegaAlpha = 1 - Math.exp(-14 * h);
    car.angularVelocity += (targetOmega - car.angularVelocity) * omegaAlpha;
    if (Math.abs(car.angularVelocity) < 0.001 && Math.abs(car.speed) < 0.02) {
      car.angularVelocity = 0;
    }
    car.heading = wrapVehicleAngle(car.heading + car.angularVelocity * h);

    // Centrifugal lateral slip impulse + tire grip damping
    car.lateralVelocity += car.speed * car.angularVelocity * 0.28 * h;
    const effectiveGrip = traction.lateralGrip * (input.handbrake ? 0.28 : 1.0);
    car.lateralVelocity *= Math.exp(-effectiveGrip * h);
    if (Math.abs(car.lateralVelocity) < 0.01) {
      car.lateralVelocity = 0;
    }

    // 4. World velocity & position integration
    const cosH = Math.cos(car.heading);
    const sinH = Math.sin(car.heading);
    car.vx = cosH * car.speed - sinH * car.lateralVelocity;
    car.vy = sinH * car.speed + cosH * car.lateralVelocity;

    const prevX = car.x;
    const prevY = car.y;
    car.x += car.vx * h;
    car.y += car.vy * h;

    // 5. Rigid-body dual-circle collision resolution (world + deformable props + dynamic NPC traffic)
    const col = resolveVehicleWorldCollision(car, prevX, prevY, ctx.world, h, ctx.brokenPropIds);
    if (col.collided) {
      anyCollided = true;
      if (col.impactSpeed > maxImpact) {
        maxImpact = col.impactSpeed;
      }
      if (col.event) {
        events.push(col.event);
      }
      if (col.brokenProps) {
        for (const bp of col.brokenProps) brokenProps.push(bp);
      }
    }
    if (ctx.dynamicVehicles && ctx.dynamicVehicles.length > 0) {
      const dynCol = resolveVehicleDynamicVehicleCollision(car, ctx.dynamicVehicles, h);
      if (dynCol.collided) {
        anyCollided = true;
        if (dynCol.impactSpeed > maxImpact) {
          maxImpact = dynCol.impactSpeed;
        }
        if (dynCol.event) {
          events.push(dynCol.event);
        }
        if (dynCol.trafficImpulses) {
          for (const imp of dynCol.trafficImpulses) trafficImpulses.push(imp);
        }
        const postWorldCol = resolveVehicleWorldCollision(car, prevX, prevY, ctx.world, h, ctx.brokenPropIds);
        if (postWorldCol.collided && postWorldCol.impactSpeed > maxImpact) {
          maxImpact = postWorldCol.impactSpeed;
        }
        if (postWorldCol.brokenProps) {
          for (const bp of postWorldCol.brokenProps) brokenProps.push(bp);
        }
      }
    }
    totalDistance += Math.hypot(car.x - prevX, car.y - prevY);

    // 6. Suspension pitch & roll + wheel spin phase
    const longAccel = (car.speed - prevSpeed) / h;
    const targetPitch = clamp(longAccel / 14, -1, 1);
    const targetRoll = clamp((car.speed * car.angularVelocity) / 10, -1, 1);
    const suspAlpha = 1 - Math.exp(-9 * h);
    car.pitch += (targetPitch - car.pitch) * suspAlpha;
    car.roll += (targetRoll - car.roll) * suspAlpha;
    if (car.speed === 0) {
      if (Math.abs(car.pitch) < 0.002) car.pitch = 0;
      if (Math.abs(car.roll) < 0.002) car.roll = 0;
    }

    car.wheelSpinPhase =
      (((car.wheelSpinPhase + (car.speed * h) / VEHICLE_WHEEL_RADIUS) % twoPi) + twoPi) % twoPi;
  }

  // Sync discrete legacy fields
  car.tileX = clamp(Math.round(car.x), 0, WORLD_SIZE_TILES - 1);
  car.tileY = clamp(Math.round(car.y), 0, WORLD_SIZE_TILES - 1);
  car.facingDir = vectorToFacingDirection(Math.cos(car.heading), Math.sin(car.heading));

  return {
    distanceTraveled: totalDistance,
    collided: anyCollided,
    impactSpeed: maxImpact,
    events: events.length > 0 ? events : undefined,
    brokenProps: brokenProps.length > 0 ? brokenProps : undefined,
    trafficImpulses: trafficImpulses.length > 0 ? trafficImpulses : undefined,
  };
}

/**
 * Pure-pursuit autopilot controller over a road tile path.
 * Smoothly curves around 90-degree tile staircases using a dynamic lookahead point
 * while keeping `path` strictly on `'road'` tiles.
 */
export function computeAutopilotInput(
  car: CarState,
  path: TileCoord[],
  world: WorldMap,
): { input: VehicleControlInput; arrived: boolean } {
  if (path.length === 0) {
    return { input: createNeutralVehicleInput(), arrived: true };
  }

  // Prune passed intermediate waypoints
  while (path.length > 1) {
    const wp = path[0]!;
    const distCurr = Math.hypot(wp.tx - car.x, wp.ty - car.y);
    if (distCurr < 1.35) {
      path.shift();
      continue;
    }
    const nextWp = path[1]!;
    const distNext = Math.hypot(nextWp.tx - car.x, nextWp.ty - car.y);
    if (distNext < distCurr && distNext < 2.5) {
      path.shift();
    } else {
      break;
    }
  }

  const finalGoal = path[path.length - 1]!;
  const distToFinal = Math.hypot(finalGoal.tx - car.x, finalGoal.ty - car.y);

  // Arrival check on final waypoint
  if (path.length === 1 && distToFinal < 0.45) {
    if (Math.abs(car.speed) < 0.9) {
      car.x = finalGoal.tx;
      car.y = finalGoal.ty;
      car.tileX = clamp(Math.round(car.x), 0, WORLD_SIZE_TILES - 1);
      car.tileY = clamp(Math.round(car.y), 0, WORLD_SIZE_TILES - 1);
      car.speed = 0;
      car.vx = 0;
      car.vy = 0;
      car.lateralVelocity = 0;
      car.angularVelocity = 0;
      car.brakeLightsOn = false;
      car.reverseLightsOn = false;
      path.shift();
      return { input: createNeutralVehicleInput(), arrived: true };
    }
    return {
      input: { throttle: 0, brake: 1, steer: 0, handbrake: false },
      arrived: false,
    };
  }

  // Pick lookahead point along the road polyline (with corner-cut safety check)
  const lookaheadDist = clamp(2.0 + Math.abs(car.speed) * 0.25, 2.0, 4.5);
  let targetX = path[0]!.tx;
  let targetY = path[0]!.ty;
  let accum = Math.hypot(targetX - car.x, targetY - car.y);

  for (let i = 0; i < path.length - 1 && accum < lookaheadDist; i += 1) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const segLen = Math.hypot(b.tx - a.tx, b.ty - a.ty);
    if (segLen < 1e-4) {
      continue;
    }
    const remaining = lookaheadDist - accum;
    const t = clamp(remaining / segLen, 0, 1);
    const candX = a.tx + (b.tx - a.tx) * t;
    const candY = a.ty + (b.ty - a.ty) * t;
    // Check midpoint from car to candidate so we never cut across a building corner
    const midTx = Math.round((car.x + candX) * 0.5);
    const midTy = Math.round((car.y + candY) * 0.5);
    if (isVehicleBlockedTile(world, midTx, midTy)) {
      break;
    }
    targetX = candX;
    targetY = candY;
    accum += segLen;
  }

  const dx = targetX - car.x;
  const dy = targetY - car.y;
  const distToTarget = Math.hypot(dx, dy);
  const angleToTarget = Math.atan2(dy, dx);
  const alpha = wrapVehicleAngle(angleToTarget - car.heading);

  // Sharp U-turn assist when facing away from route start
  if (Math.abs(alpha) > Math.PI * 0.72) {
    const turnSign = alpha >= 0 ? 1 : -1;
    // Check if tiles directly ahead or along the forward turning arc are blocked; if so, reverse-turn out
    const ahead1Tx = Math.round(car.x + Math.cos(car.heading) * 1.1);
    const ahead1Ty = Math.round(car.y + Math.sin(car.heading) * 1.1);
    const ahead2Tx = Math.round(car.x + Math.cos(car.heading) * 1.6);
    const ahead2Ty = Math.round(car.y + Math.sin(car.heading) * 1.6);
    const sideAngle = car.heading + turnSign * 0.7;
    const sideTx = Math.round(car.x + Math.cos(sideAngle) * 1.0);
    const sideTy = Math.round(car.y + Math.sin(sideAngle) * 1.0);
    if (
      isVehicleBlockedTile(world, ahead1Tx, ahead1Ty) ||
      isVehicleBlockedTile(world, ahead2Tx, ahead2Ty) ||
      isVehicleBlockedTile(world, sideTx, sideTy)
    ) {
      return {
        input: { throttle: 0, brake: 0.7, steer: -turnSign, handbrake: false },
        arrived: false,
      };
    }
    return {
      input: { throttle: 0.55, brake: 0, steer: turnSign, handbrake: false },
      arrived: false,
    };
  }

  // Pure pursuit steering
  const desiredSteer = Math.atan2(
    2 * VEHICLE_WHEELBASE * Math.sin(alpha),
    Math.max(1.2, distToTarget),
  );
  const steer = clamp(desiredSteer / VEHICLE_MAX_STEER_RAD, -1, 1);

  // Speed profile: corner slowdown + arrival slowdown
  const cornerSpeed = VEHICLE_AUTOPILOT_CRUISE_SPEED * clamp(1 - Math.abs(alpha) * 0.35, 0.58, 1.0);
  const arrivalSpeed =
    path.length <= 4 ? Math.sqrt(2 * 9.0 * Math.max(0, distToFinal - 0.12)) : Infinity;
  const targetSpeed = Math.min(cornerSpeed, arrivalSpeed);

  let throttle = 0;
  let brake = 0;
  if (car.speed < targetSpeed - 0.15) {
    throttle = clamp((targetSpeed - car.speed) / 2.5, 0.3, 1.0);
  } else if (car.speed > targetSpeed + 0.3) {
    brake = clamp((car.speed - targetSpeed) / 4.0, 0.2, 1.0);
  }

  return {
    input: { throttle, brake, steer, handbrake: false },
    arrived: false,
  };
}
