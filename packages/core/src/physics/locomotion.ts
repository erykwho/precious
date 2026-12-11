import type { GaitState, LocomotionState } from '../entities/types.js';
import type { FacingDirection } from '../vision/visibility.js';
import type { TileCoord } from '../world/types.js';
import { PERSON_COLLISION_RADIUS, type PersonCollisionResult } from './collision.js';

export const LOCOMOTION_FIXED_SUBSTEP = 1 / 60;
export const LOCOMOTION_MAX_SUBSTEPS = 16;

export const PLAYER_WALK_SPEED = 2.6;
export const PLAYER_JOG_SPEED = 4.2;
export const PLAYER_SPRINT_SPEED = 6.2;
export const PLAYER_ACCEL = 11.5;
export const PLAYER_DECEL = 14.0;
export const PLAYER_MAX_TURN_RATE = 8.5;

export const NPC_ACCEL = 9.0;
export const NPC_DECEL = 12.0;
export const NPC_MAX_TURN_RATE = 6.5;

/** Maximum head-look offset from torso facingAngle (±65°). */
export const MAX_HEAD_LOOK_OFFSET_RAD = (65 * Math.PI) / 180;
/** Legacy constant retained for API compatibility; locomotion now uses computeStrideLengthTiles(). */
export const STRIDE_FREQ_RAD_PER_TILE = 3.4;
export const LOW_ENERGY_SPRINT_THRESHOLD = 15;

/** Biomechanical Alexander/Grieve speed-dependent stride-length constants (tiles per 2-step cycle). */
export const BASE_WALK_STRIDE_TILES = 0.85;
export const STRIDE_REF_SPEED = 1.5;
export const STRIDE_SPEED_EXPONENT = 0.45;
export const MIN_STRIDE_TILES = 0.72;
export const MAX_STRIDE_TILES = 1.4;

export interface PersonLocomotionInput {
  x: number;
  y: number;
  state: LocomotionState;
  desiredVx: number;
  desiredVy: number;
  accel: number;
  decel: number;
  maxTurnRate: number;
  isSeated?: boolean;
  isSprinting?: boolean;
  /** Optional explicit body facing target when stationary (e.g. sitting/talking) */
  desiredFacingAngle?: number;
  /** Optional point-of-interest head look angle (clamped ±65° from facingAngle) */
  lookTargetAngle?: number;
  /** Optional exact final waypoint for crisp sub-tile arrival snapping */
  arrivalTarget?: { tx: number; ty: number } | null;
  /** Optional per-substep steering callback (eliminates waypoint overshoot on large dt) */
  getDesiredVelocity?: (
    x: number,
    y: number,
    speed: number,
    h: number,
  ) => { desiredVx: number; desiredVy: number; arrivalTarget: { tx: number; ty: number } | null };
  /** Optional substep size override (default LOCOMOTION_FIXED_SUBSTEP = 1/60s) */
  maxSubstep?: number;
  /** Optional collision resolver invoked per substep */
  resolveCollision?: (nextX: number, nextY: number, vx: number, vy: number) => PersonCollisionResult;
}

export interface PersonLocomotionResult {
  x: number;
  y: number;
  state: LocomotionState;
  arrived: boolean;
  collided: boolean;
  distanceTraveled: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes biomechanical full-cycle stride length (2 steps, in tiles) for a given ground speed
 * using Alexander/Grieve sub-linear scaling (L ∝ v^0.45).
 */
export function computeStrideLengthTiles(speed: number): number {
  const s = Math.max(0.15, Number.isFinite(speed) ? speed : 0.15);
  return clamp(
    BASE_WALK_STRIDE_TILES * Math.pow(s / STRIDE_REF_SPEED, STRIDE_SPEED_EXPONENT),
    MIN_STRIDE_TILES,
    MAX_STRIDE_TILES,
  );
}

/**
 * Normalizes an angle in radians to (-PI, PI].
 */
export function wrapAngle(rad: number): number {
  if (!Number.isFinite(rad)) {
    return 0;
  }
  const twoPi = Math.PI * 2;
  const wrapped = ((((rad + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  return wrapped <= -Math.PI ? Math.PI : wrapped;
}

/**
 * Clamps `targetLookAngle` within ±`maxOffset` radians of `facingAngle`.
 */
export function clampLookAngle(
  facingAngle: number,
  targetLookAngle: number,
  maxOffset = MAX_HEAD_LOOK_OFFSET_RAD,
): number {
  const diff = wrapAngle(targetLookAngle - facingAngle);
  return wrapAngle(facingAngle + clamp(diff, -maxOffset, maxOffset));
}

export function facingVectorToAngle(fx: number, fy: number): number {
  if (!Number.isFinite(fx) || !Number.isFinite(fy) || Math.hypot(fx, fy) <= 1e-4) {
    return -Math.PI / 2;
  }
  return Math.atan2(fy, fx);
}

export function facingDirectionToAngle(dir: FacingDirection): number {
  switch (dir) {
    case 'SE':
      return 0;
    case 'SW':
      return Math.PI / 2;
    case 'NW':
      return Math.PI;
    case 'NE':
    default:
      return -Math.PI / 2;
  }
}

export function createLocomotionState(facingAngle = -Math.PI / 2): LocomotionState {
  const safeAngle = wrapAngle(facingAngle);
  return {
    vx: 0,
    vy: 0,
    speed: 0,
    facingAngle: safeAngle,
    angularVelocity: 0,
    lookAngle: safeAngle,
    gait: 'idle',
    stridePhase: 0,
    strideAmplitude: 0,
    bodyLean: 0,
    lateralLean: 0,
  };
}

export function selectGait(
  speed: number,
  angularVelocity: number,
  isSeated: boolean,
  isSprinting: boolean,
  walkThreshold = 2.95,
  jogThreshold = 4.9,
  prevGait?: GaitState,
): GaitState {
  if (isSeated) {
    return 'seated';
  }
  if (!Number.isFinite(speed)) {
    return 'idle';
  }
  const safeAngVel = Number.isFinite(angularVelocity) ? angularVelocity : 0;
  const safeWalkThreshold = Number.isFinite(walkThreshold) ? walkThreshold : 2.95;
  const safeJogThreshold = Number.isFinite(jogThreshold) ? jogThreshold : 4.9;
  const idleExit = prevGait === 'idle' || prevGait === 'turn' ? 0.15 : 0.1;
  if (speed < idleExit) {
    return Math.abs(safeAngVel) > 0.5 ? 'turn' : 'idle';
  }
  const sprintEnter = prevGait === 'sprint' ? safeJogThreshold - 0.4 : safeJogThreshold;
  if (isSprinting && speed >= sprintEnter) {
    return 'sprint';
  }
  const jogEnter =
    prevGait === 'jog' || prevGait === 'sprint' ? safeWalkThreshold - 0.4 : safeWalkThreshold;
  if (speed >= jogEnter) {
    return 'jog';
  }
  return 'walk';
}

export function getGaitEnergyMultiplier(gait: GaitState): number {
  switch (gait) {
    case 'sprint':
      return 2.2;
    case 'jog':
      return 1.0;
    case 'walk':
      return 0.7;
    case 'idle':
    case 'turn':
    case 'seated':
    default:
      return 0;
  }
}

/**
 * Computes desired velocity toward the front of a waypoint path, popping intermediate
 * waypoints smoothly and slowing smoothly into the final waypoint.
 */
export function computeWaypointDesiredVelocity(
  x: number,
  y: number,
  path: TileCoord[],
  maxSpeed: number,
  decel: number,
  currentSpeed: number,
  dt: number,
): { desiredVx: number; desiredVy: number; arrivalTarget: TileCoord | null } {
  // Pop reached intermediate waypoints smoothly
  while (path.length > 1) {
    const wp = path[0]!;
    const dist = Math.hypot(wp.tx - x, wp.ty - y);
    if (dist <= Math.max(0.18, currentSpeed * Math.min(dt, 0.05) * 1.1)) {
      path.shift();
    } else {
      break;
    }
  }

  if (path.length === 0) {
    return { desiredVx: 0, desiredVy: 0, arrivalTarget: null };
  }

  const next = path[0]!;
  const dx = next.tx - x;
  const dy = next.ty - y;
  const dist = Math.hypot(dx, dy);

  if (dist < 1e-5) {
    return {
      desiredVx: 0,
      desiredVy: 0,
      arrivalTarget: path.length === 1 ? next : null,
    };
  }

  const isFinal = path.length === 1;
  const brakeDecel = decel * 0.55;
  const targetSpeed = isFinal
    ? Math.min(maxSpeed, Math.max(0.12, Math.sqrt(2 * brakeDecel * dist)))
    : maxSpeed;

  return {
    desiredVx: (dx / dist) * targetSpeed,
    desiredVy: (dy / dist) * targetSpeed,
    arrivalTarget: isFinal ? next : null,
  };
}

/**
 * Fixed-substep continuous multi-DOF locomotion integrator for people (player and NPCs).
 */
export function stepPersonLocomotion(
  input: PersonLocomotionInput,
  dt: number,
): PersonLocomotionResult {
  const twoPi = Math.PI * 2;
  let x = Number.isFinite(input.x) ? input.x : 6;
  let y = Number.isFinite(input.y) ? input.y : 9;
  let vx = Number.isFinite(input.state.vx) ? input.state.vx : 0;
  let vy = Number.isFinite(input.state.vy) ? input.state.vy : 0;
  let facingAngle = wrapAngle(input.state.facingAngle);
  let angularVelocity = Number.isFinite(input.state.angularVelocity)
    ? input.state.angularVelocity
    : 0;
  let lookAngle = clampLookAngle(facingAngle, input.state.lookAngle);
  const rawPhase = Number.isFinite(input.state.stridePhase) ? input.state.stridePhase : 0;
  let stridePhase = ((rawPhase % twoPi) + twoPi) % twoPi;
  let strideAmplitude = Number.isFinite(input.state.strideAmplitude)
    ? clamp(input.state.strideAmplitude, 0, 1)
    : 0;
  let bodyLean = Number.isFinite(input.state.bodyLean)
    ? clamp(input.state.bodyLean, -1, 1)
    : 0;
  let lateralLean = Number.isFinite(input.state.lateralLean)
    ? clamp(input.state.lateralLean, -1, 1)
    : 0;
  let gait: GaitState = input.state.gait ?? 'idle';

  if (!Number.isFinite(dt) || dt <= 0) {
    return {
      x,
      y,
      state: {
        vx,
        vy,
        speed: Math.hypot(vx, vy),
        facingAngle,
        angularVelocity,
        lookAngle,
        gait,
        stridePhase,
        strideAmplitude,
        bodyLean,
        lateralLean,
      },
      arrived: false,
      collided: false,
      distanceTraveled: 0,
    };
  }

  const accel = Number.isFinite(input.accel) && input.accel > 0 ? input.accel : PLAYER_ACCEL;
  const decel = Number.isFinite(input.decel) && input.decel > 0 ? input.decel : PLAYER_DECEL;
  const maxTurnRate =
    Number.isFinite(input.maxTurnRate) && input.maxTurnRate > 0
      ? input.maxTurnRate
      : PLAYER_MAX_TURN_RATE;
  const maxSub =
    input.maxSubstep !== undefined && Number.isFinite(input.maxSubstep) && input.maxSubstep > 0
      ? input.maxSubstep
      : LOCOMOTION_FIXED_SUBSTEP;
  const substeps = Math.min(
    LOCOMOTION_MAX_SUBSTEPS,
    Math.max(1, Math.ceil(dt / maxSub)),
  );
  const h = dt / substeps;

  let arrived = false;
  let collided = false;
  let distanceTraveled = 0;

  for (let i = 0; i < substeps; i += 1) {
    const prevForwardSpeed = vx * Math.cos(facingAngle) + vy * Math.sin(facingAngle);
    const prevX = x;
    const prevY = y;

    const curSpeed = Math.hypot(vx, vy);
    let desiredVx = Number.isFinite(input.desiredVx) ? input.desiredVx : 0;
    let desiredVy = Number.isFinite(input.desiredVy) ? input.desiredVy : 0;
    let arrivalTarget = input.arrivalTarget ?? null;

    if (input.getDesiredVelocity) {
      const steer = input.getDesiredVelocity(x, y, curSpeed, h);
      desiredVx = Number.isFinite(steer.desiredVx) ? steer.desiredVx : 0;
      desiredVy = Number.isFinite(steer.desiredVy) ? steer.desiredVy : 0;
      arrivalTarget = steer.arrivalTarget;
    }
    const desiredSpeed = Math.hypot(desiredVx, desiredVy);

    // 1. Heading-coupled turning & turn-speed modulation (eliminates moonwalking/crab-sliding)
    let targetBodyAngle = facingAngle;
    let effDesiredVx = desiredVx;
    let effDesiredVy = desiredVy;

    if (desiredSpeed > 0.08) {
      const desiredAngle = Math.atan2(desiredVy, desiredVx);
      targetBodyAngle = desiredAngle;

      const rawAngleDiff = wrapAngle(desiredAngle - facingAngle);
      const headingError = Math.abs(rawAngleDiff);
      const turnSpeedFactor =
        headingError > 0.35 ? clamp(0.25 + 0.75 * Math.cos(headingError), 0.2, 1.0) : 1.0;

      // Clamp propulsion angle within ±81° of current facingAngle so the character
      // curves into sharp turns/reversals instead of accelerating backward (moonwalking).
      const maxPropulsionOffset = Math.PI * 0.45;
      const effAngle = facingAngle + clamp(rawAngleDiff, -maxPropulsionOffset, maxPropulsionOffset);
      const effSpeed = desiredSpeed * turnSpeedFactor;
      effDesiredVx = Math.cos(effAngle) * effSpeed;
      effDesiredVy = Math.sin(effAngle) * effSpeed;
    } else if (curSpeed > 0.15) {
      targetBodyAngle = Math.atan2(vy, vx);
    } else if (input.desiredFacingAngle !== undefined && Number.isFinite(input.desiredFacingAngle)) {
      targetBodyAngle = wrapAngle(input.desiredFacingAngle);
    }

    // 2. Smooth 360-degree facingAngle
    const angleDiff = wrapAngle(targetBodyAngle - facingAngle);
    const maxTurn = maxTurnRate * h;
    const stepAngle = clamp(angleDiff, -maxTurn, maxTurn);
    facingAngle = wrapAngle(facingAngle + stepAngle);
    angularVelocity = h > 0 ? stepAngle / h : 0;

    // 3. Velocity inertia toward heading-coupled desired velocity
    const effDesiredSpeed = Math.hypot(effDesiredVx, effDesiredVy);
    const dvx = effDesiredVx - vx;
    const dvy = effDesiredVy - vy;
    const dvLen = Math.hypot(dvx, dvy);
    const isAccelerating =
      effDesiredSpeed > curSpeed && vx * effDesiredVx + vy * effDesiredVy >= -1e-4;
    const rate = isAccelerating ? accel : decel;
    const maxDv = rate * h;

    if (dvLen <= maxDv) {
      vx = effDesiredVx;
      vy = effDesiredVy;
    } else if (dvLen > 1e-6) {
      vx += (dvx / dvLen) * maxDv;
      vy += (dvy / dvLen) * maxDv;
    }

    if (desiredSpeed < 1e-4 && Math.hypot(vx, vy) < 0.03) {
      vx = 0;
      vy = 0;
    }

    // 4. Exact fractional arrival check
    if (arrivalTarget) {
      const distToTarget = Math.hypot(arrivalTarget.tx - x, arrivalTarget.ty - y);
      const stepDist = Math.hypot(vx * h, vy * h);
      if (distToTarget <= Math.max(0.015, stepDist)) {
        const candX = arrivalTarget.tx;
        const candY = arrivalTarget.ty;
        if (input.resolveCollision) {
          const res = input.resolveCollision(candX, candY, 0, 0);
          x = res.x;
          y = res.y;
          collided = collided || res.collided;
        } else {
          x = candX;
          y = candY;
        }
        distanceTraveled += Math.hypot(x - prevX, y - prevY);
        vx = 0;
        vy = 0;
        arrived = true;
      }
    }

    // 5. Position integration + collision sliding
    if (!arrived) {
      const candX = x + vx * h;
      const candY = y + vy * h;
      if (input.resolveCollision) {
        const res = input.resolveCollision(candX, candY, vx, vy);
        x = res.x;
        y = res.y;
        vx = res.vx;
        vy = res.vy;
        collided = collided || res.collided;

        // Stall guard: if target is just inside a wall/obstacle and we can't get closer
        if (
          arrivalTarget &&
          res.collided &&
          Math.hypot(arrivalTarget.tx - x, arrivalTarget.ty - y) <=
            PERSON_COLLISION_RADIUS + 0.08 &&
          Math.hypot(x - prevX, y - prevY) < 0.002
        ) {
          vx = 0;
          vy = 0;
          arrived = true;
        }
      } else {
        x = candX;
        y = candY;
      }
      distanceTraveled += Math.hypot(x - prevX, y - prevY);
    }

    const speed = Math.hypot(vx, vy);

    // 6. Clamped head lookAngle (±65° from facingAngle), leading torso on turns
    const desiredHeadAngle =
      input.lookTargetAngle !== undefined && Number.isFinite(input.lookTargetAngle)
        ? wrapAngle(input.lookTargetAngle)
        : desiredSpeed > 0.08
          ? Math.atan2(desiredVy, desiredVx)
          : speed > 0.15
            ? Math.atan2(vy, vx)
            : facingAngle;
    const clampedTargetLook = clampLookAngle(facingAngle, desiredHeadAngle);
    const lookDiff = wrapAngle(clampedTargetLook - lookAngle);
    const maxLookTurn = maxTurnRate * 1.4 * h;
    lookAngle = clampLookAngle(facingAngle, lookAngle + clamp(lookDiff, -maxLookTurn, maxLookTurn));

    // 7. Biomechanical gait, displacement-coupled stridePhase, strideAmplitude, bodyLean & lateralLean
    gait = selectGait(
      speed,
      angularVelocity,
      Boolean(input.isSeated),
      Boolean(input.isSprinting),
      undefined,
      undefined,
      gait,
    );

    const ds = Math.hypot(x - prevX, y - prevY);
    if (ds > 1e-4) {
      const strideLen = computeStrideLengthTiles(speed);
      stridePhase = (((stridePhase + (ds / strideLen) * twoPi) % twoPi) + twoPi) % twoPi;
    } else if (gait === 'turn') {
      stridePhase = (((stridePhase + Math.abs(stepAngle) * 1.4) % twoPi) + twoPi) % twoPi;
    } else if (speed < 0.08) {
      // Settle smoothly forward to the next neutral stance (0 or PI, both have sin(phase) === 0)
      const eps = 1e-4;
      if (stridePhase === 0 || twoPi - stridePhase <= eps) {
        stridePhase = 0;
      } else if (
        stridePhase === Math.PI ||
        (stridePhase < Math.PI && Math.PI - stridePhase <= eps)
      ) {
        stridePhase = Math.PI;
      } else {
        const target = stridePhase < Math.PI ? Math.PI : twoPi;
        const distForward = target - stridePhase;
        const settleStep = 7.5 * h;
        if (distForward <= settleStep) {
          stridePhase = target === twoPi ? 0 : Math.PI;
        } else {
          stridePhase = (stridePhase + settleStep) % twoPi;
        }
      }
    }

    const targetStrideAmp =
      gait === 'seated'
        ? 0
        : gait === 'turn'
          ? 0.25
          : ds > 1e-4
            ? clamp(speed / PLAYER_WALK_SPEED, 0, 1)
            : 0;
    const ampRate = targetStrideAmp > strideAmplitude ? 7.0 : 10.0;
    strideAmplitude += (targetStrideAmp - strideAmplitude) * (1 - Math.exp(-ampRate * h));
    if (targetStrideAmp === 0 && strideAmplitude < 0.004) {
      strideAmplitude = 0;
    }

    const newForwardSpeed = vx * Math.cos(facingAngle) + vy * Math.sin(facingAngle);
    // Avoid artificial backward torso whip from the discrete arrival snap substep
    const forwardAccel = arrived ? 0 : (newForwardSpeed - prevForwardSpeed) / h;
    const gaitLeanBias = gait === 'sprint' ? 0.35 : gait === 'jog' ? 0.15 : 0;
    const targetLean = clamp(forwardAccel / 20 + gaitLeanBias, -1, 1);
    bodyLean += (targetLean - bodyLean) * (1 - Math.exp(-10 * h));
    if (speed === 0 && Math.abs(bodyLean) < 0.002) {
      bodyLean = 0;
    }

    const targetLatLean = gait === 'seated' ? 0 : clamp((speed * angularVelocity) / 14, -1, 1);
    lateralLean += (targetLatLean - lateralLean) * (1 - Math.exp(-8 * h));
    if (speed === 0 && Math.abs(lateralLean) < 0.002) {
      lateralLean = 0;
    }

    if (arrived) {
      break;
    }
  }

  const finalSpeed = Math.hypot(vx, vy);
  const finalGait = selectGait(
    finalSpeed,
    angularVelocity,
    Boolean(input.isSeated),
    Boolean(input.isSprinting),
    undefined,
    undefined,
    gait,
  );

  return {
    x,
    y,
    state: {
      vx,
      vy,
      speed: finalSpeed,
      facingAngle,
      angularVelocity,
      lookAngle: clampLookAngle(facingAngle, lookAngle),
      gait: finalGait,
      stridePhase,
      strideAmplitude,
      bodyLean,
      lateralLean,
    },
    arrived,
    collided,
    distanceTraveled,
  };
}
