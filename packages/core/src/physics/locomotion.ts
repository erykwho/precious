import type { GaitState, LocomotionState } from '../entities/types.js';
import type { FacingDirection } from '../vision/visibility.js';
import type { TileCoord } from '../world/types.js';
import { PERSON_COLLISION_RADIUS, type PersonCollisionResult } from './collision.js';

export const LOCOMOTION_FIXED_SUBSTEP = 1 / 60;
export const LOCOMOTION_MAX_SUBSTEPS = 16;

export const PLAYER_WALK_SPEED = 2.6;
export const PLAYER_JOG_SPEED = 4.2;
export const PLAYER_SPRINT_SPEED = 6.2;
export const PLAYER_ACCEL = 18.0;
export const PLAYER_DECEL = 22.0;
export const PLAYER_MAX_TURN_RATE = 10.5;

export const NPC_ACCEL = 9.0;
export const NPC_DECEL = 12.0;
export const NPC_MAX_TURN_RATE = 6.5;

/** Maximum head-look offset from torso facingAngle (±65°). */
export const MAX_HEAD_LOOK_OFFSET_RAD = (65 * Math.PI) / 180;
export const STRIDE_FREQ_RAD_PER_TILE = 3.4;
export const LOW_ENERGY_SPRINT_THRESHOLD = 15;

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
    bodyLean: 0,
  };
}

export function selectGait(
  speed: number,
  angularVelocity: number,
  isSeated: boolean,
  isSprinting: boolean,
  walkThreshold = 3.1,
  jogThreshold = 5.0,
): GaitState {
  if (isSeated) {
    return 'seated';
  }
  if (speed < 0.15) {
    return Math.abs(angularVelocity) > 0.5 ? 'turn' : 'idle';
  }
  if (isSprinting && speed >= jogThreshold) {
    return 'sprint';
  }
  if (speed >= walkThreshold) {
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
  const targetSpeed = isFinal
    ? Math.min(maxSpeed, Math.max(0.45, Math.sqrt(2 * decel * dist)))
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
  if (!Number.isFinite(dt) || dt <= 0) {
    return {
      x: input.x,
      y: input.y,
      state: { ...input.state },
      arrived: false,
      collided: false,
      distanceTraveled: 0,
    };
  }

  const maxSub = input.maxSubstep ?? LOCOMOTION_FIXED_SUBSTEP;
  const substeps = Math.min(
    LOCOMOTION_MAX_SUBSTEPS,
    Math.max(1, Math.ceil(dt / maxSub)),
  );
  const h = dt / substeps;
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
  let stridePhase = Number.isFinite(input.state.stridePhase) ? input.state.stridePhase : 0;
  let bodyLean = Number.isFinite(input.state.bodyLean) ? input.state.bodyLean : 0;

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

    // 1. Velocity inertia
    const dvx = desiredVx - vx;
    const dvy = desiredVy - vy;
    const dvLen = Math.hypot(dvx, dvy);
    const isAccelerating =
      desiredSpeed > curSpeed && vx * desiredVx + vy * desiredVy >= -1e-4;
    const rate = isAccelerating ? input.accel : input.decel;
    const maxDv = rate * h;

    if (dvLen <= maxDv) {
      vx = desiredVx;
      vy = desiredVy;
    } else if (dvLen > 1e-6) {
      vx += (dvx / dvLen) * maxDv;
      vy += (dvy / dvLen) * maxDv;
    }

    if (desiredSpeed < 1e-4 && Math.hypot(vx, vy) < 0.03) {
      vx = 0;
      vy = 0;
    }

    // 2. Exact fractional arrival check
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

    // 3. Position integration + collision sliding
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

    // 4. Smooth 360-degree facingAngle
    const speed = Math.hypot(vx, vy);
    let targetBodyAngle = facingAngle;
    if (speed > 0.15) {
      targetBodyAngle = Math.atan2(vy, vx);
    } else if (input.desiredFacingAngle !== undefined && Number.isFinite(input.desiredFacingAngle)) {
      targetBodyAngle = wrapAngle(input.desiredFacingAngle);
    }

    const angleDiff = wrapAngle(targetBodyAngle - facingAngle);
    const maxTurn = input.maxTurnRate * h;
    const stepAngle = clamp(angleDiff, -maxTurn, maxTurn);
    facingAngle = wrapAngle(facingAngle + stepAngle);
    angularVelocity = h > 0 ? stepAngle / h : 0;

    // 5. Clamped head lookAngle (±65° from facingAngle)
    const desiredHeadAngle =
      input.lookTargetAngle !== undefined && Number.isFinite(input.lookTargetAngle)
        ? wrapAngle(input.lookTargetAngle)
        : speed > 0.15
          ? Math.atan2(vy, vx)
          : facingAngle;
    const clampedTargetLook = clampLookAngle(facingAngle, desiredHeadAngle);
    const lookDiff = wrapAngle(clampedTargetLook - lookAngle);
    const maxLookTurn = input.maxTurnRate * 1.4 * h;
    lookAngle = clampLookAngle(facingAngle, lookAngle + clamp(lookDiff, -maxLookTurn, maxLookTurn));

    // 6. Stride phase & body lean
    const gait = selectGait(speed, angularVelocity, Boolean(input.isSeated), Boolean(input.isSprinting));
    if (speed >= 0.08) {
      stridePhase = (stridePhase + speed * h * STRIDE_FREQ_RAD_PER_TILE) % twoPi;
    } else {
      // Settle smoothly toward 0 along shortest mod-2PI arc
      const toZero = stridePhase > Math.PI ? twoPi - stridePhase : -stridePhase;
      const settleStep = 6.0 * h;
      if (Math.abs(toZero) <= settleStep) {
        stridePhase = 0;
      } else {
        stridePhase = (((stridePhase + Math.sign(toZero) * settleStep) % twoPi) + twoPi) % twoPi;
      }
    }

    const newForwardSpeed = vx * Math.cos(facingAngle) + vy * Math.sin(facingAngle);
    const forwardAccel = (newForwardSpeed - prevForwardSpeed) / h;
    const gaitLeanBias = gait === 'sprint' ? 0.35 : gait === 'jog' ? 0.15 : 0;
    const targetLean = clamp(forwardAccel / 20 + gaitLeanBias, -1, 1);
    bodyLean += (targetLean - bodyLean) * (1 - Math.exp(-10 * h));
    if (speed === 0 && Math.abs(bodyLean) < 0.002) {
      bodyLean = 0;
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
      bodyLean,
    },
    arrived,
    collided,
    distanceTraveled,
  };
}
