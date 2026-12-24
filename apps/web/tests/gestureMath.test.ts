import { describe, expect, it } from 'vitest';
import {
  TWO_FINGER_MAX_TWIST_PER_EVENT_RAD,
  TWO_FINGER_TILT_GAIN,
  TWO_FINGER_TWIST_GAIN,
  computeTwoFingerGestureDelta,
  snapshotTwoFingerGesture,
} from '../src/engine3d/gestureMath';

describe('engine3d — gestureMath (INV-ARCH-04 two-finger gestures)', () => {
  it('captures dist, angle, and midY from two touch points safely', () => {
    const snap = snapshotTwoFingerGesture({ x: 100, y: 200 }, { x: 200, y: 200 });
    expect(snap.dist).toBeCloseTo(100, 6);
    expect(snap.angle).toBeCloseTo(0, 6);
    expect(snap.midY).toBeCloseTo(200, 6);

    const bad = snapshotTwoFingerGesture({ x: Number.NaN, y: 0 }, { x: 10, y: 0 });
    expect(bad.dist).toBe(0);
    expect(bad.angle).toBe(0);
  });

  it('ignores sub-deadzone jitter across pinch, twist, and tilt', () => {
    const prev = { dist: 120, angle: 0.2, midY: 300 };
    const next = { dist: 121.5, angle: 0.21, midY: 301.5 };
    const delta = computeTwoFingerGestureDelta(prev, next);
    expect(delta.zoomFactor).toBe(1);
    expect(delta.deltaYaw).toBe(0);
    expect(delta.deltaPitch).toBe(0);
  });

  it('computes pinch zoom factor clamped to [0.7, 1.4]', () => {
    const prev = { dist: 100, angle: 0, midY: 300 };
    expect(computeTwoFingerGestureDelta(prev, { dist: 125, angle: 0, midY: 300 }).zoomFactor).toBeCloseTo(0.8, 5);
    expect(computeTwoFingerGestureDelta(prev, { dist: 20, angle: 0, midY: 300 }).zoomFactor).toBe(1.4);
    expect(computeTwoFingerGestureDelta(prev, { dist: 400, angle: 0, midY: 300 }).zoomFactor).toBe(0.7);
  });

  it('handles twist-yaw across ±π wrap-around and clamps extreme single-event jumps', () => {
    const wrapped = computeTwoFingerGestureDelta(
      { dist: 100, angle: Math.PI - 0.05, midY: 300 },
      { dist: 100, angle: -Math.PI + 0.05, midY: 300 },
    );
    expect(wrapped.deltaYaw).toBeCloseTo(0.1 * TWO_FINGER_TWIST_GAIN, 5);
    // |twist| = 0.1 >= 0.08 so tilt is suppressed during intentional twist
    expect(wrapped.deltaPitch).toBe(0);

    const extreme = computeTwoFingerGestureDelta(
      { dist: 100, angle: 0, midY: 300 },
      { dist: 100, angle: 1.2, midY: 340 },
    );
    expect(extreme.deltaYaw).toBeCloseTo(
      TWO_FINGER_MAX_TWIST_PER_EVENT_RAD * TWO_FINGER_TWIST_GAIN,
      5,
    );
    expect(extreme.deltaPitch).toBe(0);
  });

  it('applies vertical tilt on parallel vertical drags without suppressing clean gestures', () => {
    const tilt = computeTwoFingerGestureDelta(
      { dist: 100, angle: 0, midY: 300 },
      { dist: 100, angle: 0.02, midY: 324 },
    );
    expect(tilt.deltaPitch).toBeCloseTo(24 * TWO_FINGER_TILT_GAIN, 6);
    expect(tilt.deltaYaw).toBeCloseTo(0.02 * TWO_FINGER_TWIST_GAIN, 6);
  });
});
