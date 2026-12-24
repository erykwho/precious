import { describe, expect, it } from 'vitest';
import {
  CameraController,
  ISO_DEFAULT_PITCH as CTRL_DEFAULT_PITCH,
  ISO_DEFAULT_YAW as CTRL_DEFAULT_YAW,
  ISO_MAX_PITCH as CTRL_MAX_PITCH,
  ISO_MIN_PITCH as CTRL_MIN_PITCH,
  cameraForwardRightToTileVector,
  clampCameraDistanceAgainstWalls,
  cycleCameraMode,
  resolveEffectiveCameraMode,
  setCameraMode,
} from '../src/engine3d/cameraController';
import {
  ISO_DEFAULT_PITCH,
  ISO_DEFAULT_YAW,
  ISO_MAX_PITCH,
  ISO_MIN_PITCH,
  normalizeYaw,
  projectDeltaToMinimap,
  screenVectorToTileDirection,
  shortestAngleDelta,
  tileToWorld3D,
  world3DToTile,
} from '../src/engine3d/worldCoords';
import type { CameraPreferences } from '../src/engine3d/types';

describe('engine3d — cameraController & strict in-car lock', () => {
  it('round-trips tile <-> 3D world coordinates accurately', () => {
    const p = tileToWorld3D(12.5, 44.25, 1.5);
    expect(p.x).toBeCloseTo(25.0);
    expect(p.y).toBeCloseTo(1.5);
    expect(p.z).toBeCloseTo(88.5);

    const t = world3DToTile(p.x, p.z);
    expect(t.tx).toBeCloseTo(12.5);
    expect(t.ty).toBeCloseTo(44.25);
  });

  it('cycles all 3 camera modes freely on foot: isometric -> third_person -> first_person -> isometric', () => {
    let prefs: CameraPreferences = { footMode: 'isometric', vehicleMode: 'third_person' };
    expect(resolveEffectiveCameraMode(false, prefs)).toBe('isometric');

    prefs = cycleCameraMode(false, prefs);
    expect(resolveEffectiveCameraMode(false, prefs)).toBe('third_person');

    prefs = cycleCameraMode(false, prefs);
    expect(resolveEffectiveCameraMode(false, prefs)).toBe('first_person');

    prefs = cycleCameraMode(false, prefs);
    expect(resolveEffectiveCameraMode(false, prefs)).toBe('isometric');
  });

  it('STRICT IN-CAR RULE: blocks isometric inside car and toggles only third_person <-> first_person', () => {
    let prefs: CameraPreferences = { footMode: 'isometric', vehicleMode: 'third_person' };

    // Entering car from isometric automatically switches to third_person Chase Cam
    expect(resolveEffectiveCameraMode(true, prefs)).toBe('third_person');

    // Attempting to force isometric inside car is rejected
    prefs = setCameraMode('isometric', true, prefs);
    expect(resolveEffectiveCameraMode(true, prefs)).toBe('third_person');
    expect(prefs.vehicleMode).toBe('third_person');

    // Cycling inside car toggles strictly to first_person Cockpit
    prefs = cycleCameraMode(true, prefs);
    expect(resolveEffectiveCameraMode(true, prefs)).toBe('first_person');

    // Cycling again inside car returns strictly to third_person (NEVER isometric)
    prefs = cycleCameraMode(true, prefs);
    expect(resolveEffectiveCameraMode(true, prefs)).toBe('third_person');

    // Exiting car restores the player's preferred on-foot camera (isometric)
    expect(resolveEffectiveCameraMode(false, prefs)).toBe('isometric');
  });

  it('CameraController enforces strict in-car lock via public API', () => {
    const ctrl = new CameraController({ footMode: 'isometric', vehicleMode: 'third_person' });
    expect(ctrl.getEffectiveMode(false)).toBe('isometric');
    expect(ctrl.getEffectiveMode(true)).toBe('third_person');

    expect(ctrl.setMode('isometric', true)).toBe('third_person');
    expect(ctrl.cycleMode(true)).toBe('first_person');
    expect(ctrl.cycleMode(true)).toBe('third_person');
    expect(ctrl.getEffectiveMode(false)).toBe('isometric');
  });

  it('clamps 3rd-person camera distance inward when a wall blocks the ray', () => {
    const origin = { x: 10, y: 1.6, z: 10 };
    const desired = { x: 2, y: 2.2, z: 10 }; // 8m away to the west (-X)

    const clamped = clampCameraDistanceAgainstWalls(
      origin,
      desired,
      0.35,
      (tx) => tx <= 3.0, // wall at x <= 6m (tile <= 3.0)
    );

    expect(clamped.x).toBeGreaterThan(6.0);
    expect(clamped.x).toBeLessThan(10.0);
  });

  it('maps camera-relative forward/right input cleanly across headings', () => {
    // Facing +X (heading = 0): forward=(1,0), right=(0,1)
    const f0 = cameraForwardRightToTileVector(1, 0, 0);
    expect(f0.dx).toBeCloseTo(1);
    expect(f0.dy).toBeCloseTo(0);

    const r0 = cameraForwardRightToTileVector(0, 1, 0);
    expect(r0.dx).toBeCloseTo(0);
    expect(r0.dy).toBeCloseTo(1);

    // Facing +Y (heading = PI/2): forward=(0,1), right=(-1,0)
    const f90 = cameraForwardRightToTileVector(1, 0, Math.PI / 2);
    expect(f90.dx).toBeCloseTo(0);
    expect(f90.dy).toBeCloseTo(1);

    const r90 = cameraForwardRightToTileVector(0, 1, Math.PI / 2);
    expect(r90.dx).toBeCloseTo(-1);
    expect(r90.dy).toBeCloseTo(0);
  });

  it('unifies isometric angle constants between worldCoords and CameraController', () => {
    expect(ISO_DEFAULT_YAW).toBeCloseTo(Math.PI / 4, 8);
    expect(ISO_DEFAULT_PITCH).toBeCloseTo((35 * Math.PI) / 180, 8);
    expect(ISO_MIN_PITCH).toBeCloseTo((20 * Math.PI) / 180, 8);
    expect(ISO_MAX_PITCH).toBeCloseTo((80 * Math.PI) / 180, 8);

    expect(CTRL_DEFAULT_YAW).toBe(ISO_DEFAULT_YAW);
    expect(CTRL_DEFAULT_PITCH).toBe(ISO_DEFAULT_PITCH);
    expect(CTRL_MIN_PITCH).toBe(ISO_MIN_PITCH);
    expect(CTRL_MAX_PITCH).toBe(ISO_MAX_PITCH);

    const ctrl = new CameraController();
    const angles = ctrl.getIsoAngles();
    expect(angles.yaw).toBe(ISO_DEFAULT_YAW);
    expect(angles.pitch).toBe(ISO_DEFAULT_PITCH);

    // Topo preset (ISO_MAX_PITCH) is preserved without clamping
    ctrl.setIsoAngles(ISO_DEFAULT_YAW, ISO_MAX_PITCH);
    expect(ctrl.getIsoAngles().pitch).toBeCloseTo(ISO_MAX_PITCH, 8);
  });

  it('normalizes yaw, computes shortest angle delta, and sanitizes non-finite inputs', () => {
    expect(normalizeYaw(0)).toBe(0);
    expect(normalizeYaw(-Math.PI / 2)).toBeCloseTo((3 * Math.PI) / 2, 8);
    expect(normalizeYaw(Math.PI * 2)).toBeCloseTo(0, 8);
    expect(normalizeYaw(Number.NaN)).toBe(ISO_DEFAULT_YAW);
    expect(normalizeYaw(Number.POSITIVE_INFINITY)).toBe(ISO_DEFAULT_YAW);

    expect(shortestAngleDelta(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2, 8);
    expect(shortestAngleDelta(0.1, Math.PI * 2 - 0.1)).toBeCloseTo(-0.2, 8);
    expect(shortestAngleDelta(Number.NaN, 0)).toBe(0);
    expect(shortestAngleDelta(0, Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it('projects minimap deltas and fallback screen vectors consistently at ISO_DEFAULT_YAW', () => {
    const north = projectDeltaToMinimap(0, -1, ISO_DEFAULT_YAW);
    expect(north.x).toBeCloseTo(Math.SQRT1_2, 6);
    expect(north.y).toBeCloseTo(-Math.SQRT1_2, 6);

    const east = projectDeltaToMinimap(1, 0, ISO_DEFAULT_YAW);
    expect(east.x).toBeCloseTo(Math.SQRT1_2, 6);
    expect(east.y).toBeCloseTo(Math.SQRT1_2, 6);

    const fallbackUp = screenVectorToTileDirection(0, -1);
    const ctrlHeading = new CameraController().getMovementHeading(false);
    const cameraUp = cameraForwardRightToTileVector(1, 0, ctrlHeading);
    expect(fallbackUp.dx).toBeCloseTo(cameraUp.dx, 6);
    expect(fallbackUp.dy).toBeCloseTo(cameraUp.dy, 6);

    const fallbackRight = screenVectorToTileDirection(1, 0);
    const cameraRight = cameraForwardRightToTileVector(0, 1, ctrlHeading);
    expect(fallbackRight.dx).toBeCloseTo(cameraRight.dx, 6);
    expect(fallbackRight.dy).toBeCloseTo(cameraRight.dy, 6);

    expect(screenVectorToTileDirection(0, 0)).toEqual({ dx: 0, dy: 0 });
    expect(screenVectorToTileDirection(Number.NaN, 1)).toEqual({ dx: 0, dy: 0 });
  });
});
