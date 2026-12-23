import { describe, expect, it } from 'vitest';
import {
  CameraController,
  cameraForwardRightToTileVector,
  clampCameraDistanceAgainstWalls,
  cycleCameraMode,
  resolveEffectiveCameraMode,
  setCameraMode,
} from '../src/engine3d/cameraController';
import { tileToWorld3D, world3DToTile } from '../src/engine3d/worldCoords';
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
});
