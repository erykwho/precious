import { wrapAngleRad } from './worldCoords';

export interface TouchPoint2D {
  x: number;
  y: number;
}

export interface TwoFingerGestureSnapshot {
  dist: number;
  angle: number;
  midY: number;
}

export interface TwoFingerGestureDelta {
  zoomFactor: number;
  deltaYaw: number;
  deltaPitch: number;
}

export const TWO_FINGER_PINCH_DEADZONE_PX = 2;
export const TWO_FINGER_TWIST_DEADZONE_RAD = 0.015;
export const TWO_FINGER_TILT_DEADZONE_PX = 2;
export const TWO_FINGER_MAX_TWIST_PER_EVENT_RAD = 0.25;
export const TWO_FINGER_TWIST_GAIN = 1.15;
export const TWO_FINGER_TILT_GAIN = 0.005;
/** Suppress vertical tilt jitter during intentional rapid 2-finger twist */
export const TWO_FINGER_TILT_SUPPRESS_TWIST_RAD = 0.08;

/**
 * Captures the geometric invariants of a two-finger touch gesture.
 */
export function snapshotTwoFingerGesture(
  p0: TouchPoint2D,
  p1: TouchPoint2D,
): TwoFingerGestureSnapshot {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const rawDist = Math.hypot(dx, dy);
  const rawAngle = Math.atan2(dy, dx);
  const rawMidY = (p0.y + p1.y) * 0.5;
  return {
    dist: Number.isFinite(rawDist) ? rawDist : 0,
    angle: Number.isFinite(rawAngle) ? rawAngle : 0,
    midY: Number.isFinite(rawMidY) ? rawMidY : 0,
  };
}

/**
 * Computes pure deadzoned pinch-zoom, twist-yaw, and parallel-vertical-tilt deltas
 * from consecutive two-finger gesture snapshots (INV-ARCH-04).
 */
export function computeTwoFingerGestureDelta(
  prev: TwoFingerGestureSnapshot,
  next: TwoFingerGestureSnapshot,
): TwoFingerGestureDelta {
  let zoomFactor = 1;
  if (
    Number.isFinite(prev.dist) &&
    Number.isFinite(next.dist) &&
    prev.dist > 4 &&
    next.dist > 4 &&
    Math.abs(next.dist - prev.dist) > TWO_FINGER_PINCH_DEADZONE_PX
  ) {
    zoomFactor = Math.max(0.7, Math.min(1.4, prev.dist / next.dist));
  }

  let rawTwist = 0;
  if (Number.isFinite(prev.angle) && Number.isFinite(next.angle)) {
    rawTwist = wrapAngleRad(next.angle - prev.angle);
  }
  const absTwist = Math.abs(rawTwist);
  const clampedTwist =
    absTwist > TWO_FINGER_TWIST_DEADZONE_RAD
      ? Math.max(
          -TWO_FINGER_MAX_TWIST_PER_EVENT_RAD,
          Math.min(TWO_FINGER_MAX_TWIST_PER_EVENT_RAD, rawTwist),
        )
      : 0;
  const deltaYaw = clampedTwist * TWO_FINGER_TWIST_GAIN;

  let deltaPitch = 0;
  if (
    Number.isFinite(prev.midY) &&
    Number.isFinite(next.midY) &&
    absTwist < TWO_FINGER_TILT_SUPPRESS_TWIST_RAD
  ) {
    const tiltDy = next.midY - prev.midY;
    if (Math.abs(tiltDy) > TWO_FINGER_TILT_DEADZONE_PX) {
      deltaPitch = tiltDy * TWO_FINGER_TILT_GAIN;
    }
  }

  return { zoomFactor, deltaYaw, deltaPitch };
}
