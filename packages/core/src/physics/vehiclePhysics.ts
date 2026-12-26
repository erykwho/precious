import type {
  CarState,
  VehicleControlInput,
  VehicleSurface,
  WheelTelemetry,
} from '../entities/types.js';
import type { VehicleTierId } from '../progression/upgrades.js';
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
  syncCarLightDamageFlags,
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

export interface VehicleTierPhysicsParams {
  id: VehicleTierId;
  mass: number;
  wheelbase: number;
  accelRate: number;
  brakeDecel: number;
  gripMult: number;
  steerRate: number;
}

export interface AutopilotObstacles {
  traffic?: ReadonlyArray<{ x: number; y: number; vx: number; vy: number; heading: number }>;
  pedestrians?: ReadonlyArray<{ x: number; y: number }>;
  redLightAhead?: boolean;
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
  vehicleTier?: VehicleTierPhysicsParams;
}

export interface VehicleStepResult {
  distanceTraveled: number;
  collided: boolean;
  impactSpeed: number;
  events?: VehicleCollisionEventData[];
  brokenProps?: BrokenPropHit[];
  trafficImpulses?: DynamicTrafficImpulse[];
  /** Epoch 11B transient max speed (tiles/s) of any road<->curb transition during this step */
  curbBumpSpeed?: number;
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

/**
 * GTA-grade speed-sensitive steering attenuation for manual control:
 * preserves full parking lock at 0 km/h and nimble urban cornering while
 * capping highway yaw rates smoothly (~75–90 deg/s) instead of twitchy 211 deg/s snaps.
 */
export function computeMaxManualSteerRad(
  speed: number,
  maxSteerRad = VEHICLE_MAX_STEER_RAD,
): number {
  const absV = Number.isFinite(speed) ? Math.abs(speed) : 0;
  const baseMax = Number.isFinite(maxSteerRad) && maxSteerRad > 0 ? maxSteerRad : VEHICLE_MAX_STEER_RAD;
  return baseMax / (1 + 0.045 * absV + 0.022 * absV * absV);
}

/**
 * Non-linear steering shaping curve for digital WASD and mobile touch inputs:
 * gentle micro-corrections on brief taps (80-150ms), full authority on sustained holds.
 */
export function shapeProgressiveSteer(ramp: number): number {
  if (!Number.isFinite(ramp)) {
    return 0;
  }
  const clamped = clamp(ramp, -1, 1);
  const absR = Math.abs(clamped);
  return Math.sign(clamped) * (0.42 * absR + 0.58 * Math.pow(absR, 1.9));
}

/**
 * Deterministic progressive steering ramp integrator shared across Desktop WASD and Mobile touch:
 * - gentle start for micro-corrections
 * - snappy counter-steer boost when reversing steering direction
 * - speed-assisted caster self-centering when released
 */
export function stepProgressiveSteerRamp(
  currentRamp: number,
  rawSteer: number,
  speed: number,
  dt: number,
  condMult = 1,
): number {
  const cur = Number.isFinite(currentRamp) ? clamp(currentRamp, -1, 1) : 0;
  if (!Number.isFinite(dt) || dt <= 0) {
    return cur;
  }
  const raw = Number.isFinite(rawSteer) ? clamp(rawSteer, -1, 1) : 0;
  const absSpeed = Number.isFinite(speed) ? Math.abs(speed) : 0;
  const safeCond = Number.isFinite(condMult) ? Math.max(0.2, condMult) : 1;

  if (Math.abs(raw) >= 0.05) {
    const isCounterSteer = Math.sign(raw) !== Math.sign(cur) && Math.abs(cur) > 0.05;
    const rate = isCounterSteer
      ? 6.2 * safeCond
      : ((2.4 + 2.4 * Math.abs(cur)) / (1 + absSpeed * 0.065)) * safeCond;
    const step = clamp(raw - cur, -rate * dt, rate * dt);
    return clamp(cur + step, -1, 1);
  }

  const returnRate = (7.0 + absSpeed * 0.45) * safeCond;
  const decay = returnRate * dt;
  if (Math.abs(cur) <= decay) {
    return 0;
  }
  return cur - Math.sign(cur) * decay;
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
    steerInputRamp: 0,
    headlightsOn: false,
    hornTimer: 0,
    seatbeltFastened: false,
    damageZones: createDefaultCarDamageZones(),
    handbrakeActive: false,
    rpm: 820,
    rpmNormalized: 0.012,
    gearIndex: 0,
    throttle: 0,
    brake: 0,
    engineLoad: 0,
    shiftingTimer: 0,
    engineTemp: 82,
    tireHealth: [100, 100, 100, 100],
    wheels: [
      { slipRatio: 0, slipAngle: 0, compression: 0.5, skidIntensity: 0, isLocked: false, contactSurface: surface },
      { slipRatio: 0, slipAngle: 0, compression: 0.5, skidIntensity: 0, isLocked: false, contactSurface: surface },
      { slipRatio: 0, slipAngle: 0, compression: 0.5, skidIntensity: 0, isLocked: false, contactSurface: surface },
      { slipRatio: 0, slipAngle: 0, compression: 0.5, skidIntensity: 0, isLocked: false, contactSurface: surface },
    ],
    skidIntensity: 0,
    roadWetness: 0,
    headlightDamaged: [false, false],
    taillightDamaged: [false, false],
    yawSpinVelocity: 0,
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

  const tier = ctx.vehicleTier;
  const tierId: VehicleTierId = tier?.id ?? 'compact_sedan';
  const tierWheelbase = tier?.wheelbase ?? VEHICLE_WHEELBASE;
  const tierAccelRate = tier?.accelRate ?? VEHICLE_ACCEL_RATE;
  const tierBrakeDecel = tier?.brakeDecel ?? VEHICLE_BRAKE_DECEL;
  const tierGripMult = tier?.gripMult ?? 1.0;
  const tierSteerRate = tier?.steerRate ?? VEHICLE_STEER_RATE;

  if (!car.tireHealth) {
    car.tireHealth = [100, 100, 100, 100];
  }
  const tireHealth = car.tireHealth;
  let shiftingTimer = Number.isFinite(car.shiftingTimer) ? Math.max(0, car.shiftingTimer!) : 0;
  let prevGear = Number.isFinite(car.gearIndex) ? car.gearIndex! : 0;
  let engineTemp = Number.isFinite(car.engineTemp) ? car.engineTemp! : 82;
  let roadWetness = Number.isFinite(car.roadWetness) ? car.roadWetness! : 0;
  let steerRamp =
    car.controlMode === 'manual' && Number.isFinite(car.steerInputRamp)
      ? clamp(car.steerInputRamp!, -1, 1)
      : 0;
  let lastThrottle = 0;
  let lastBrake = 0;
  let lastEngineLoad = 0;
  let lastLongAccel = 0;
  let lastLocked = false;
  let maxSkidThisStep = 0;
  let curbBumpSpeed = 0;
  let prevSurface: VehicleSurface = car.surface;
  let lastWheels: [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry] =
    car.wheels ?? [
      { slipRatio: 0, slipAngle: 0, compression: 0.5, skidIntensity: 0, isLocked: false, contactSurface: car.surface },
      { slipRatio: 0, slipAngle: 0, compression: 0.5, skidIntensity: 0, isLocked: false, contactSurface: car.surface },
      { slipRatio: 0, slipAngle: 0, compression: 0.5, skidIntensity: 0, isLocked: false, contactSurface: car.surface },
      { slipRatio: 0, slipAngle: 0, compression: 0.5, skidIntensity: 0, isLocked: false, contactSurface: car.surface },
    ];

  const targetWetness =
    ctx.weather.kind === 'storm'
      ? 1.0
      : ctx.weather.kind === 'rain'
        ? clamp(0.25 + (Number.isFinite(ctx.weather.intensity) ? ctx.weather.intensity : 0.6) * 0.75, 0, 1)
        : 0;

  for (let i = 0; i < substeps; i += 1) {
    const sampleTx = clamp(Math.round(car.x), 0, WORLD_SIZE_TILES - 1);
    const sampleTy = clamp(Math.round(car.y), 0, WORLD_SIZE_TILES - 1);
    const nextSurface = tileKindToVehicleSurface(ctx.world.getTile(sampleTx, sampleTy));
    car.surface = nextSurface;
    const wasRoadLike = prevSurface === 'road';
    const isRoadLike = nextSurface === 'road';
    if (wasRoadLike !== isRoadLike && Math.abs(car.speed) > 1.8) {
      const bumpSpeed = Math.abs(car.speed);
      const climbing = wasRoadLike;
      const strength = clamp((bumpSpeed - 1.5) / 6.5, 0.18, 1.0);
      const speedSign = Math.sign(car.speed || 1);
      const steerSign =
        Math.abs(car.steeringAngle) > 0.04
          ? Math.sign(car.steeringAngle)
          : car.lateralVelocity !== 0
            ? Math.sign(car.lateralVelocity)
            : 1;
      const pitchKick = (climbing ? -1 : 1) * speedSign * strength * 0.42;
      const rollKick = steerSign * strength * 0.28;
      car.pitch = clamp(car.pitch + pitchKick, -1, 1);
      car.roll = clamp(car.roll + rollKick, -1, 1);
      car.lateralVelocity += steerSign * strength * 0.48;
      car.speed *= climbing ? 0.96 : 0.99;
      maxSkidThisStep = Math.max(maxSkidThisStep, clamp(0.28 + strength * 0.42, 0, 0.72));
      if (bumpSpeed > curbBumpSpeed) {
        curbBumpSpeed = bumpSpeed;
      }
    }
    prevSurface = nextSurface;
    const traction = getVehicleTraction(car.surface, ctx.weather);

    // Smooth road wetness drying lag (shared between VFX ribbons & audio wet hiss)
    if (roadWetness < targetWetness) {
      roadWetness = Math.min(targetWetness, roadWetness + 0.22 * h);
    } else if (roadWetness > targetWetness) {
      roadWetness = Math.max(targetWetness, roadWetness - 0.04 * h);
    }

    const cond = getCarConditionModifiers(ctx.carHealth ?? 100);
    const sputtering = isEngineSputtering(car.damageZones, simSeconds + i * h);
    const canEngineDrive = ctx.hasFuel && cond.canDrive && !sputtering;
    const alignPull = computeSteeringAlignmentPull(car.damageZones);
    const flatFrontLeft = tireHealth[0] <= 0 ? 1 : 0;
    const flatFrontRight = tireHealth[1] <= 0 ? 1 : 0;
    const flatCount =
      flatFrontLeft + flatFrontRight + (tireHealth[2] <= 0 ? 1 : 0) + (tireHealth[3] <= 0 ? 1 : 0);
    const flatTirePull = (flatFrontRight - flatFrontLeft) * 0.14;
    const flatDragMult = 1 + flatCount * 0.18;
    const flatSpeedMult = Math.max(0.55, 1 - flatCount * 0.12);

    // 1. Steering angle with GTA-grade progressive speed-sensitive ramp (manual) or direct pure-pursuit (autopilot)
    const totalPull = alignPull + flatTirePull;
    if (car.controlMode === 'manual') {
      const prevRamp = steerRamp;
      steerRamp = stepProgressiveSteerRamp(
        steerRamp,
        input.steer,
        car.speed,
        h,
        cond.steerResponseMult,
      );
      const isCounterSteering =
        Math.abs(input.steer) >= 0.05 &&
        Math.sign(input.steer) !== Math.sign(prevRamp) &&
        Math.abs(prevRamp) > 0.05;
      const maxManualSteer = computeMaxManualSteerRad(car.speed, VEHICLE_MAX_STEER_RAD);
      const shapedSteer = shapeProgressiveSteer(steerRamp);
      const targetSteer = clamp(
        shapedSteer * maxManualSteer + totalPull * (Math.abs(car.speed) > 0.4 ? 1 : 0),
        -VEHICLE_MAX_STEER_RAD,
        VEHICLE_MAX_STEER_RAD,
      );
      if (Math.abs(input.steer) < 0.05 && Math.abs(steerRamp) < 0.01 && Math.abs(totalPull) < 0.01) {
        const maxReturn =
          (VEHICLE_STEER_RETURN_RATE + Math.abs(car.speed) * 0.35) * cond.steerResponseMult * h;
        if (Math.abs(car.steeringAngle) <= maxReturn) {
          car.steeringAngle = 0;
        } else {
          car.steeringAngle -= Math.sign(car.steeringAngle) * maxReturn;
        }
      } else {
        const steerDelta = targetSteer - car.steeringAngle;
        const counterBoost = isCounterSteering ? 1.35 : 1.0;
        const maxStep = tierSteerRate * counterBoost * cond.steerResponseMult * h;
        car.steeringAngle += clamp(steerDelta, -maxStep, maxStep);
      }
    } else {
      steerRamp = 0;
      const targetSteer = clamp(
        input.steer * VEHICLE_MAX_STEER_RAD + totalPull * (Math.abs(car.speed) > 0.4 ? 1 : 0),
        -VEHICLE_MAX_STEER_RAD,
        VEHICLE_MAX_STEER_RAD,
      );
      if (Math.abs(input.steer) < 0.05 && Math.abs(totalPull) < 0.01) {
        const maxReturn = VEHICLE_STEER_RETURN_RATE * cond.steerResponseMult * h;
        if (Math.abs(car.steeringAngle) <= maxReturn) {
          car.steeringAngle = 0;
        } else {
          car.steeringAngle -= Math.sign(car.steeringAngle) * maxReturn;
        }
      } else {
        const steerDelta = targetSteer - car.steeringAngle;
        const maxStep = tierSteerRate * cond.steerResponseMult * h;
        car.steeringAngle += clamp(steerDelta, -maxStep, maxStep);
      }
    }
    car.steeringAngle = clamp(car.steeringAngle, -VEHICLE_MAX_STEER_RAD, VEHICLE_MAX_STEER_RAD);
    car.steerInputRamp = steerRamp;

    // 2. Longitudinal acceleration, braking & reverse gear (with crisp gear-shift torque dip)
    if (shiftingTimer > 0) {
      shiftingTimer = Math.max(0, shiftingTimer - h);
    }
    const shiftTorqueScale = shiftingTimer > 0 ? 0.55 : 1.0;
    const prevSpeed = car.speed;
    const effectiveThrottle = canEngineDrive ? input.throttle : 0;
    lastThrottle = effectiveThrottle;
    lastBrake = input.brake;
    const maxFwd =
      (ctx.maxForwardSpeedOverride ?? VEHICLE_MAX_FORWARD_SPEED) *
      traction.maxSpeedMult *
      flatSpeedMult *
      Math.max(0.1, cond.speedMult);
    const maxRev =
      VEHICLE_MAX_REVERSE_SPEED *
      traction.maxSpeedMult *
      flatSpeedMult *
      Math.max(0.1, cond.speedMult);

    const wantsReverse =
      input.brake > 0.05 && car.speed <= 0.15 && effectiveThrottle < 0.05 && !input.handbrake;

    if (wantsReverse) {
      if (canEngineDrive) {
        if (car.speed > 0) {
          car.speed = Math.max(0, car.speed - input.brake * tierBrakeDecel * h);
        } else {
          car.speed -= input.brake * VEHICLE_REVERSE_ACCEL * traction.accelMult * cond.accelMult * h;
        }
      } else if (car.speed !== 0) {
        const stopStep = input.brake * tierBrakeDecel * h;
        car.speed = Math.abs(car.speed) <= stopStep ? 0 : car.speed - Math.sign(car.speed) * stopStep;
      }
      car.reverseLightsOn = true;
      car.brakeLightsOn = false;
      lastLocked = false;
    } else {
      car.reverseLightsOn = car.speed < -0.15;
      if (effectiveThrottle > 0.01) {
        if (car.speed < 0) {
          car.speed = Math.min(0, car.speed + effectiveThrottle * tierBrakeDecel * h);
        } else {
          car.speed +=
            effectiveThrottle *
            tierAccelRate *
            shiftTorqueScale *
            traction.accelMult *
            cond.accelMult *
            h;
        }
      }
      if (input.brake > 0.05) {
        const brakeStep = input.brake * tierBrakeDecel * h;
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
      lastLocked = (input.handbrake || input.brake > 0.85) && Math.abs(car.speed) > 1.2;
    }

    // Rolling + aerodynamic drag
    if (car.speed !== 0) {
      const activelyDriven =
        canEngineDrive &&
        ((wantsReverse && car.speed <= 0) || (effectiveThrottle > 0.05 && car.speed >= 0));
      const rollingDragFactor = activelyDriven ? VEHICLE_ACTIVE_ROLLING_DRAG_FACTOR : 1.0;
      const dragDecel =
        (VEHICLE_COAST_DRAG * traction.rollingDragMult * flatDragMult * rollingDragFactor +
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

    // 3. Ackermann yaw decoupled from persistent collision yawSpinVelocity + CORRECTED outward centrifugal drift
    const targetOmega = (car.speed / tierWheelbase) * Math.tan(car.steeringAngle);
    let spinVel = Number.isFinite(car.yawSpinVelocity) ? car.yawSpinVelocity! : 0;
    let ackermannOmega = (car.angularVelocity || 0) - spinVel;
    const yawResponseRate =
      car.controlMode === 'manual' ? 9.5 + 3.5 * clamp(tierGripMult, 0.8, 1.3) : 14;
    const omegaAlpha = 1 - Math.exp(-yawResponseRate * h);
    ackermannOmega += (targetOmega - ackermannOmega) * omegaAlpha;
    if (Math.abs(ackermannOmega) < 0.001 && Math.abs(car.speed) < 0.02) {
      ackermannOmega = 0;
    }

    // Collision spin-out decays via tire grip (persists realistically on wet roads/handbrake!)
    const yawGripRate =
      traction.lateralGrip * tierGripMult * (input.handbrake ? 0.1 : 0.24);
    spinVel *= Math.exp(-yawGripRate * h);
    if (Math.abs(spinVel) < 0.015) {
      spinVel = 0;
    }

    const combinedOmega = ackermannOmega + spinVel;
    car.yawSpinVelocity = spinVel;
    car.angularVelocity = combinedOmega;
    car.heading = wrapVehicleAngle(car.heading + combinedOmega * h);

    // Y-down basis: f=(cosH, sinH), r=(-sinH, cosH). Right turn (speed>0, omega>0) slides OUTWARD (-r => dv_lat < 0).
    car.lateralVelocity -= car.speed * combinedOmega * 0.28 * h;
    const effectiveGrip = traction.lateralGrip * tierGripMult * (input.handbrake ? 0.28 : 1.0);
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
    const col = resolveVehicleWorldCollision(
      car,
      prevX,
      prevY,
      ctx.world,
      h,
      ctx.brokenPropIds,
      tierId,
    );
    if (col.collided) {
      anyCollided = true;
      if (col.impactSpeed > maxImpact) {
        maxImpact = col.impactSpeed;
      }
      if (col.events) {
        for (const ev of col.events) events.push(ev);
      } else if (col.event) {
        events.push(col.event);
      }
      if (col.brokenProps) {
        for (const bp of col.brokenProps) brokenProps.push(bp);
      }
    }
    if (ctx.dynamicVehicles && ctx.dynamicVehicles.length > 0) {
      const dynCol = resolveVehicleDynamicVehicleCollision(
        car,
        ctx.dynamicVehicles,
        h,
        tierId,
      );
      if (dynCol.collided) {
        anyCollided = true;
        if (dynCol.impactSpeed > maxImpact) {
          maxImpact = dynCol.impactSpeed;
        }
        if (dynCol.events) {
          for (const ev of dynCol.events) events.push(ev);
        } else if (dynCol.event) {
          events.push(dynCol.event);
        }
        if (dynCol.trafficImpulses) {
          for (const imp of dynCol.trafficImpulses) trafficImpulses.push(imp);
        }
        const postWorldCol = resolveVehicleWorldCollision(
          car,
          prevX,
          prevY,
          ctx.world,
          h,
          ctx.brokenPropIds,
          tierId,
        );
        if (postWorldCol.collided) {
          if (postWorldCol.impactSpeed > maxImpact) {
            maxImpact = postWorldCol.impactSpeed;
          }
          if (postWorldCol.events) {
            for (const ev of postWorldCol.events) events.push(ev);
          } else if (postWorldCol.event) {
            events.push(postWorldCol.event);
          }
        }
        if (postWorldCol.brokenProps) {
          for (const bp of postWorldCol.brokenProps) brokenProps.push(bp);
        }
      }
    }
    totalDistance += Math.hypot(car.x - prevX, car.y - prevY);

    // 6. Suspension pitch & roll + wheel spin phase
    const longAccel = (car.speed - prevSpeed) / h;
    lastLongAccel = longAccel;
    const targetPitch = clamp(longAccel / 14, -1, 1);
    const targetRoll = clamp((car.speed * combinedOmega) / 10, -1, 1);
    const suspAlpha = 1 - Math.exp(-9 * h);
    car.pitch += (targetPitch - car.pitch) * suspAlpha;
    car.roll += (targetRoll - car.roll) * suspAlpha;
    if (car.speed === 0) {
      if (Math.abs(car.pitch) < 0.002) car.pitch = 0;
      if (Math.abs(car.roll) < 0.002) car.roll = 0;
    }

    car.wheelSpinPhase =
      (((car.wheelSpinPhase + (car.speed * h) / VEHICLE_WHEEL_RADIUS) % twoPi) + twoPi) % twoPi;

    // 7. 5-speed+R drivetrain & wheel telemetry (FL, FR, RL, RR)
    const absSpd = Math.abs(car.speed);
    const gearIndex =
      car.speed < -0.15 || car.reverseLightsOn
        ? -1
        : !car.inCar || (absSpd <= 0.15 && effectiveThrottle < 0.05)
          ? 0
          : absSpd < 2.6
            ? 1
            : absSpd < 4.8
              ? 2
              : absSpd < 7.2
                ? 3
                : absSpd < 9.6
                  ? 4
                  : 5;

    if (gearIndex !== prevGear && gearIndex > 0 && prevGear > 0) {
      shiftingTimer = 0.09;
    }
    prevGear = gearIndex;

    lastEngineLoad = clamp(effectiveThrottle * 0.75 + Math.min(1, Math.abs(longAccel) / 12) * 0.25, 0, 1);
    const targetTemp = !car.inCar
      ? 22
      : car.damageZones.engine < 25
        ? 110 + lastEngineLoad * 8
        : 88 + lastEngineLoad * 7;
    engineTemp = clamp(engineTemp + (targetTemp - engineTemp) * (car.inCar ? 0.08 : 0.02) * h, 0, 120);

    const slipAngle =
      absSpd > 0.35 ? Math.atan2(car.lateralVelocity, Math.max(0.35, absSpd)) : 0;
    const latSlipSkid = clamp((Math.abs(car.lateralVelocity) - 0.55) / 2.2, 0, 1);
    const spinSlip =
      effectiveThrottle > 0.8 && absSpd < 2.2 && canEngineDrive
        ? clamp((effectiveThrottle - 0.65) * 1.4, 0, 0.75)
        : 0;
    const brakeSkid = lastLocked ? clamp(absSpd / 4.5, 0.25, 1) : 0;
    const frontSkid = clamp(
      Math.max(latSlipSkid * 0.6, spinSlip * 0.5, input.brake > 0.85 && absSpd > 1.2 ? brakeSkid : 0),
      0,
      1,
    );
    const rearSkid = clamp(
      Math.max(latSlipSkid, input.handbrake && absSpd > 0.8 ? clamp(absSpd / 3.2, 0.35, 1) : 0, brakeSkid * 0.8),
      0,
      1,
    );
    const flComp = clamp(0.5 - car.pitch * 0.25 - car.roll * 0.22, 0, 1);
    const frComp = clamp(0.5 - car.pitch * 0.25 + car.roll * 0.22, 0, 1);
    const rlComp = clamp(0.5 + car.pitch * 0.25 - car.roll * 0.22, 0, 1);
    const rrComp = clamp(0.5 + car.pitch * 0.25 + car.roll * 0.22, 0, 1);
    const longSlipRatio = lastLocked ? -0.9 : spinSlip > 0 ? spinSlip : 0;

    // Gentle tire wear under extreme slip/skidding
    if (rearSkid > 0.6 && car.surface === 'road') {
      const wearRate = rearSkid * 0.12 * h;
      tireHealth[2] = Math.max(0, Math.round((tireHealth[2] - wearRate) * 1000) / 1000);
      tireHealth[3] = Math.max(0, Math.round((tireHealth[3] - wearRate) * 1000) / 1000);
    }

    lastWheels = [
      { slipRatio: longSlipRatio, slipAngle, compression: flComp, skidIntensity: frontSkid, isLocked: input.brake > 0.85 && absSpd > 1.2, contactSurface: car.surface },
      { slipRatio: longSlipRatio, slipAngle, compression: frComp, skidIntensity: frontSkid, isLocked: input.brake > 0.85 && absSpd > 1.2, contactSurface: car.surface },
      { slipRatio: input.handbrake ? -1.0 : longSlipRatio, slipAngle, compression: rlComp, skidIntensity: rearSkid, isLocked: lastLocked, contactSurface: car.surface },
      { slipRatio: input.handbrake ? -1.0 : longSlipRatio, slipAngle, compression: rrComp, skidIntensity: rearSkid, isLocked: lastLocked, contactSurface: car.surface },
    ];
    maxSkidThisStep = Math.max(maxSkidThisStep, frontSkid, rearSkid);
  }

  // Finalize RPM readout from current gear band
  const absSpeedFinal = Math.abs(car.speed);
  const gearBands: ReadonlyArray<[number, number]> = [
    [0, 1],
    [0, 2.8],
    [2.1, 5.1],
    [4.2, 7.6],
    [6.4, 10.1],
    [8.8, Math.max(12.2, ctx.maxForwardSpeedOverride ?? VEHICLE_MAX_FORWARD_SPEED)],
  ];
  let rpm = 820;
  if (!car.inCar || !ctx.hasFuel || (ctx.carHealth ?? 100) <= 0) {
    rpm = 0;
  } else if (prevGear === -1) {
    rpm = 900 + clamp(absSpeedFinal / 3.8, 0, 1) * 3900;
  } else if (prevGear === 0) {
    rpm = 820 + lastThrottle * 2400;
  } else {
    const band = gearBands[prevGear] ?? [0, 12];
    const ratio = clamp((absSpeedFinal - band[0]) / Math.max(0.5, band[1] - band[0]), 0, 1);
    rpm = 1200 + ratio * 5200 + (shiftingTimer > 0 ? -700 : lastThrottle * 260);
  }
  const safeRpm = clamp(Math.round(rpm), 0, 6800);

  car.gearIndex = prevGear;
  car.rpm = safeRpm;
  car.rpmNormalized = clamp((safeRpm - 750) / (6800 - 750), 0, 1);
  car.throttle = lastThrottle;
  car.brake = lastBrake;
  car.engineLoad = lastEngineLoad;
  car.shiftingTimer = shiftingTimer;
  car.engineTemp = Math.round(engineTemp * 10) / 10;
  car.wheels = lastWheels;
  car.skidIntensity = Math.round(maxSkidThisStep * 1000) / 1000;
  car.roadWetness = Math.round(roadWetness * 1000) / 1000;
  syncCarLightDamageFlags(car);
  void lastLongAccel;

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
    curbBumpSpeed: curbBumpSpeed > 0 ? Math.round(curbBumpSpeed * 100) / 100 : undefined,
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
  obstacles?: AutopilotObstacles,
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

  // Nudge lookahead gently onto right-hand lane ONLY when the full right margin stays cleanly on asphalt
  if (path.length > 2) {
    const segDx = targetX - car.x;
    const segDy = targetY - car.y;
    const segLen = Math.hypot(segDx, segDy);
    if (segLen > 0.5) {
      const rNx = -segDy / segLen;
      const rNy = segDx / segLen;
      const laneX = targetX + rNx * 0.55;
      const laneY = targetY + rNy * 0.55;
      const outerX = targetX + rNx * 1.25;
      const outerY = targetY + rNy * 1.25;
      const laneTx = Math.round(laneX);
      const laneTy = Math.round(laneY);
      const outerTx = Math.round(outerX);
      const outerTy = Math.round(outerY);
      const laneTile = world.getTile(laneTx, laneTy);
      const outerTile = world.getTile(outerTx, outerTy);
      if (
        (laneTile === 'road' || laneTile === 'bridge') &&
        (outerTile === 'road' || outerTile === 'bridge') &&
        !isVehicleBlockedTile(world, laneTx, laneTy) &&
        !isVehicleBlockedTile(world, outerTx, outerTy)
      ) {
        targetX = laneX;
        targetY = laneY;
      }
    }
  }

  const dx = targetX - car.x;
  const dy = targetY - car.y;
  const distToTarget = Math.hypot(dx, dy);
  const angleToTarget = Math.atan2(dy, dx);
  const alpha = wrapVehicleAngle(angleToTarget - car.heading);

  // Reverse unstick with hysteresis & angled corner checks when nose faces a blocked wall/building tile
  const cosH = Math.cos(car.heading);
  const sinH = Math.sin(car.heading);
  const isAheadBlocked = (dist: number): boolean => {
    const cx = car.x + cosH * dist;
    const cy = car.y + sinH * dist;
    const lx = cx - sinH * 0.45;
    const ly = cy + cosH * 0.45;
    const rx = cx + sinH * 0.45;
    const ry = cy - cosH * 0.45;
    return (
      isVehicleBlockedTile(world, Math.round(cx), Math.round(cy)) ||
      isVehicleBlockedTile(world, Math.round(lx), Math.round(ly)) ||
      isVehicleBlockedTile(world, Math.round(rx), Math.round(ry))
    );
  };
  const backClearTx = Math.round(car.x - cosH * 1.1);
  const backClearTy = Math.round(car.y - sinH * 1.1);
  const noseBlocked =
    isAheadBlocked(1.2) ||
    ((car.speed < -0.1 || Math.abs(alpha) > 0.75) && isAheadBlocked(2.2));
  if (
    distToFinal > 1.5 &&
    noseBlocked &&
    !isVehicleBlockedTile(world, backClearTx, backClearTy)
  ) {
    const turnSign = alpha >= 0 ? 1 : -1;
    return {
      input: { throttle: 0, brake: 0.75, steer: -turnSign, handbrake: false },
      arrived: false,
    };
  }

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

  // Speed profile: tighter corner slowdown + upcoming bend braking + arrival slowdown + obstacle yielding
  let bendFactor = 1.0;
  if (path.length >= 3) {
    const lookIdx = Math.min(path.length - 1, 4);
    const farWp = path[lookIdx]!;
    const farAngle = Math.atan2(farWp.ty - car.y, farWp.tx - car.x);
    const farDelta = Math.abs(wrapVehicleAngle(farAngle - car.heading));
    if (farDelta > 0.55) {
      bendFactor = clamp(1 - (farDelta - 0.55) * 0.42, 0.55, 1.0);
    }
  }
  const cornerSpeed =
    VEHICLE_AUTOPILOT_CRUISE_SPEED *
    Math.min(clamp(1 - Math.abs(alpha) * 0.46, 0.46, 1.0), bendFactor);
  const arrivalSpeed =
    path.length <= 4 ? Math.sqrt(2 * 9.0 * Math.max(0, distToFinal - 0.12)) : Infinity;
  let targetSpeed = Math.min(cornerSpeed, arrivalSpeed);

  if (obstacles) {
    const fX = Math.cos(car.heading);
    const fY = Math.sin(car.heading);
    const rX = -fY;
    const rY = fX;
    const lookAhead = 3.2 + Math.abs(car.speed) * 0.55;
    if (obstacles.redLightAhead) {
      targetSpeed = Math.min(targetSpeed, 0.4);
    }
    if (obstacles.traffic) {
      for (const tv of obstacles.traffic) {
        // Ignore oncoming vehicles in the adjacent lane to prevent mutual standoffs
        const tvLen = Math.hypot(tv.vx, tv.vy);
        if (tvLen > 0.2) {
          const dirDot = (tv.vx / tvLen) * fX + (tv.vy / tvLen) * fY;
          if (dirDot < 0.25) {
            continue;
          }
        } else {
          const hDot = Math.cos(tv.heading) * fX + Math.sin(tv.heading) * fY;
          if (hDot < 0.25) {
            continue;
          }
        }
        const dx = tv.x - car.x;
        const dy = tv.y - car.y;
        const fwd = dx * fX + dy * fY;
        if (fwd > 0.2 && fwd <= lookAhead + 2.4) {
          const lat = Math.abs(dx * rX + dy * rY);
          if (lat < 1.05) {
            const gap = Math.max(0, fwd - 2.9);
            const safeSpd = gap <= 0.05 ? 0 : Math.sqrt(2 * 6.0 * gap);
            targetSpeed = Math.min(targetSpeed, safeSpd);
          }
        }
      }
    }
    if (obstacles.pedestrians) {
      for (const ped of obstacles.pedestrians) {
        const dx = ped.x - car.x;
        const dy = ped.y - car.y;
        const fwd = dx * fX + dy * fY;
        if (fwd > 0.2 && fwd <= lookAhead + 1.8) {
          const lat = Math.abs(dx * rX + dy * rY);
          if (lat < 1.25) {
            const gap = Math.max(0, fwd - 2.6);
            const safeSpd = gap <= 0.05 ? 0 : Math.sqrt(2 * 7.5 * gap);
            targetSpeed = Math.min(targetSpeed, safeSpd);
          }
        }
      }
    }
  }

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
