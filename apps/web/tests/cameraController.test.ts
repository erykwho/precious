import { describe, expect, it } from 'vitest';
import {
  createDefaultCarState,
  generatePlayerAppearance,
  getFixedWorld,
  type PlayerState,
} from '@precious/core';
import { computeBuildingRoofBounds } from '../src/engine3d/buildingBuilder';
import {
  CAMERA_CEILING_CLEARANCE_M,
  CAMERA_MIN_WALL_MARGIN_M,
  CameraController,
  ISO_DEFAULT_PITCH as CTRL_DEFAULT_PITCH,
  ISO_DEFAULT_YAW as CTRL_DEFAULT_YAW,
  ISO_MAX_PITCH as CTRL_MAX_PITCH,
  ISO_MIN_PITCH as CTRL_MIN_PITCH,
  avoidVehicleRoofOcclusionForFoot3P,
  cameraForwardRightToTileVector,
  clampCameraDistanceAgainstWalls,
  computeResponsiveVerticalFov,
  cycleCameraMode,
  isEdgeBlockingCamera,
  resolveEffectiveCameraMode,
  resolveModeVerticalFov,
  setCameraMode,
  traceCameraRayFractionDDA,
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

function makeTestPlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    x: 6,
    y: 7,
    tileX: 6,
    tileY: 7,
    facingX: 0,
    facingY: -1,
    facingDir: 'NE',
    vx: 0,
    vy: 0,
    speed: 0,
    facingAngle: -Math.PI / 2,
    angularVelocity: 0,
    lookAngle: 0,
    gait: 'idle',
    stridePhase: 0,
    strideAmplitude: 0,
    bodyLean: 0,
    lateralLean: 0,
    posture: 'standing',
    consciousness: 'awake',
    appearance: generatePlayerAppearance('cam-test-player'),
    equippedWeaponId: null,
    injuries: [],
    limpFactor: 0,
    attackCooldown: 0,
    attackSwingTimer: 0,
    wetness: 0,
    hasCold: false,
    currentBuildingId: null,
    insidePoiId: null,
    path: [],
    pendingPoiId: null,
    pendingFurnitureId: null,
    pendingNpcId: null,
    pendingBoardCar: false,
    activeAction: null,
    needs: { health: 100, energy: 100, hunger: 100, money: 50 },
    stepsTaken: 0,
    ...overrides,
  };
}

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

  it('catches diagonal corner crossings in 2D Amanatides & Woo DDA without blind spots', () => {
    // Diagonal ray from (6,9) to (7,8) passes straight through corner (6.5, 8.5)
    // player_home south door edge (6,9):north sits directly on that corner!
    const origin = tileToWorld3D(6, 9, 1.6);
    const target = tileToWorld3D(7, 8, 1.6);
    const hitClosed = traceCameraRayFractionDDA(origin, target, undefined, {
      openDoors: new Set(),
      lockedDoors: new Set(),
      activeBuildingId: null,
    });
    expect(hitClosed).not.toBeNull();
    expect(hitClosed!).toBeCloseTo(0.5, 3);

    // Custom callback diagonal corner check where an orthogonal wall guards the corner
    const customHit = traceCameraRayFractionDDA(
      tileToWorld3D(10, 10, 1.5),
      tileToWorld3D(11, 9, 1.5),
      (nx, ny, px, py) => nx === 10 && ny === 9 && px === 10 && py === 10,
    );
    expect(customHit).toBeCloseTo(0.5, 3);
  });

  it('d10b regression: closed door blocks interior 3P camera inside player_home unless in openDoors', () => {
    const playerHome = getFixedWorld().buildings.find((b) => b.kind === 'player_home')!;
    expect(playerHome).toBeDefined();

    // Closed door blocks camera strictly inside z < 17.0 - 0.09 (16.91m)
    expect(isEdgeBlockingCamera('door_closed', '6,9:north', new Set(), new Set())).toBe(true);
    expect(isEdgeBlockingCamera('door_closed', '6,9:north', new Set(['6,9:north']), new Set())).toBe(
      false,
    );
    expect(
      isEdgeBlockingCamera(
        'door_closed',
        '6,9:north',
        new Set(['6,9:north']),
        new Set(['6,9:north']),
      ),
    ).toBe(true);

    const player = makeTestPlayer({
      x: 6,
      y: 7,
      tileX: 6,
      tileY: 7,
      facingAngle: -Math.PI / 2,
      currentBuildingId: playerHome.id,
    });
    const car = createDefaultCarState(6, 12, 0, false, 'road');
    const ctrl = new CameraController({ footMode: 'third_person', vehicleMode: 'third_person' });

    const closedPose = ctrl.update({
      player,
      car,
      dt: 0.016,
      simTime: 1,
      isSpeedPaused: false,
      activeBuildingId: playerHome.id,
      openDoors: new Set(),
      lockedDoors: new Set(),
    });
    expect(closedPose.position.z).toBeLessThan(16.91);
    const maxIndoorY = computeBuildingRoofBounds(playerHome).ceilingY - CAMERA_CEILING_CLEARANCE_M;
    expect(closedPose.position.y).toBeLessThanOrEqual(maxIndoorY + 1e-4);

    // Opening front door allows 3P ray to extend cleanly outside
    const openCtrl = new CameraController({ footMode: 'third_person', vehicleMode: 'third_person' });
    const openPose = openCtrl.update({
      player,
      car,
      dt: 0.016,
      simTime: 1,
      isSpeedPaused: false,
      activeBuildingId: playerHome.id,
      openDoors: new Set(['6,9:north']),
      lockedDoors: new Set(),
    });
    expect(openPose.position.z).toBeGreaterThan(17.1);
  });

  it('does NOT over-push camera past walls closer than 0.90m (no 0.55m floor bug)', () => {
    // Player standing at z = 16.4m (ty = 8.2), closed door at z = 17.0m (0.60m behind!)
    const origin = { x: 12.0, y: 1.6, z: 16.4 };
    const desired = { x: 12.0, y: 2.2, z: 20.0 };
    const clamped = clampCameraDistanceAgainstWalls(origin, desired, 0.3, undefined, {
      openDoors: new Set(),
      lockedDoors: new Set(),
      activeBuildingId: 'player_home',
    });
    // Must stay strictly inside the interior wall face (17.0 - 0.09 = 16.91m)
    expect(clamped.z).toBeLessThan(17.0 - CAMERA_MIN_WALL_MARGIN_M + 0.01);
    expect(clamped.z).toBeGreaterThan(16.4);
  });

  it('pulls 1P eye back from closed doors within 0.42m (m05 regression)', () => {
    const player = makeTestPlayer({
      x: 6,
      y: 8.38, // 0.12 tiles (0.24m) north of closed door edge at ty = 8.5 (z = 17.0m)
      tileX: 6,
      tileY: 8,
      facingAngle: Math.PI / 2, // Facing south directly into closed front door
      currentBuildingId: 'player_home',
    });
    const car = createDefaultCarState(6, 12, 0, false, 'road');
    const ctrl = new CameraController({ footMode: 'first_person', vehicleMode: 'first_person' });
    const pose = ctrl.update({
      player,
      car,
      dt: 0.016,
      simTime: 1,
      isSpeedPaused: false,
      activeBuildingId: 'player_home',
      openDoors: new Set(),
      lockedDoors: new Set(),
    });
    // Must pull back toward -0.08m offset (z < player.z * 2 = 16.76m), never push into 17.0m door
    expect(pose.position.z).toBeLessThan(16.76);
  });

  it('avoids parked player car roof occlusion in on-foot 3P (d03/d06/d07/d08/m07)', () => {
    const car = createDefaultCarState(6, 12, 0, false, 'road'); // centered at (12, 24), width 1.84m -> Z [23.08, 24.92]
    const eyeOrigin = { x: 12.0, y: 1.65, z: 20.0 }; // player on ty = 10 facing north
    const rawDesired = { x: 12.38, y: 2.64, z: 24.55 }; // directly behind/over sedan roof!

    const adjusted = avoidVehicleRoofOcclusionForFoot3P(eyeOrigin, rawDesired, car, 'compact_sedan');
    // Must pull forward right over the curb (z < 23.0m) cleanly in front of the sedan
    expect(adjusted.z).toBeLessThan(23.0);
    expect(adjusted.z).toBeGreaterThan(21.5);

    // When standing right next to the car (pull < 1.6m), lifts smoothly above roof
    const closeOrigin = { x: 12.0, y: 1.65, z: 22.3 };
    const closeDesired = { x: 12.38, y: 2.1, z: 25.4 };
    const lifted = avoidVehicleRoofOcclusionForFoot3P(closeOrigin, closeDesired, car, 'compact_sedan');
    expect(lifted.y).toBeGreaterThan(2.9);
  });

  it('computes responsive portrait FOV for desktop 1280x720 and mobile 390x844', () => {
    const desktopAspect = 1280 / 720;
    const mobileAspect = 390 / 844;

    expect(computeResponsiveVerticalFov(66, 62, desktopAspect, 96)).toBeCloseTo(66, 3);
    expect(computeResponsiveVerticalFov(70, 62, desktopAspect, 96)).toBeCloseTo(70, 3);
    expect(computeResponsiveVerticalFov(58, 52, desktopAspect, 88)).toBeCloseTo(58, 3);

    const mobCockpitV = resolveModeVerticalFov('first_person', true, mobileAspect, 0);
    const mobFoot1pV = resolveModeVerticalFov('first_person', false, mobileAspect, 0);
    const mobFoot3pV = resolveModeVerticalFov('third_person', false, mobileAspect, 0);
    expect(mobCockpitV).toBeCloseTo(86, 3);
    expect(mobFoot1pV).toBeCloseTo(96, 3);
    expect(mobFoot3pV).toBeCloseTo(88, 3);

    // Verify horizontal FOV stays generous (> 46° cockpit, > 54° foot 1P) while cutting ceiling band
    const mobCockpitH =
      (2 * Math.atan(Math.tan(((mobCockpitV * Math.PI) / 180) / 2) * mobileAspect) * 180) / Math.PI;
    const mobFoot1pH =
      (2 * Math.atan(Math.tan(((mobFoot1pV * Math.PI) / 180) / 2) * mobileAspect) * 180) / Math.PI;
    expect(mobCockpitH).toBeGreaterThan(46);
    expect(mobFoot1pH).toBeGreaterThan(54);
  });

  it('tilts portrait mobile cockpit eye pitch slightly downward (-0.055 rad) vs desktop (-0.05 rad) keeping sleeves above pedals', () => {
    const player = makeTestPlayer({ x: 10, y: 12 });
    const car = createDefaultCarState(10, 12, 0, true, 'road');
    const deskCtrl = new CameraController({ footMode: 'isometric', vehicleMode: 'first_person' });
    const mobCtrl = new CameraController({ footMode: 'isometric', vehicleMode: 'first_person' });

    const deskPose = deskCtrl.update({
      player,
      car,
      dt: 0.016,
      simTime: 1,
      isSpeedPaused: false,
      aspect: 1280 / 720,
    });
    const mobPose = mobCtrl.update({
      player,
      car,
      dt: 0.016,
      simTime: 1,
      isSpeedPaused: false,
      aspect: 390 / 844,
    });

    expect(mobPose.target.y).toBeLessThan(deskPose.target.y);
    expect(mobPose.target.y).toBeGreaterThan(deskPose.target.y - 0.15);
  });

  it('pulls outdoor 1P eye back safely from closed front door (m05 slab regression)', () => {
    // Player standing outdoors at (6, 9) facing north into player_home front door at z = 17.0m
    const player = makeTestPlayer({
      x: 6,
      y: 9,
      tileX: 6,
      tileY: 9,
      facingAngle: -Math.PI / 2,
      currentBuildingId: null,
    });
    const car = createDefaultCarState(6, 12, 0, false, 'road');
    const ctrl = new CameraController({ footMode: 'first_person', vehicleMode: 'first_person' });
    const pose = ctrl.update({
      player,
      car,
      dt: 0.016,
      simTime: 1,
      isSpeedPaused: false,
      activeBuildingId: null,
      openDoors: new Set(),
      lockedDoors: new Set(),
      aspect: 390 / 844,
    });
    // Must pull safely south (z > 18.3m) so door frame & handles stay visible instead of brown slab
    expect(pose.position.z).toBeGreaterThan(18.3);
  });

  it('shifts cockpit camera eye vertically to match vehicle tier seat height', () => {
    const player = makeTestPlayer({ x: 10, y: 12 });
    const car = createDefaultCarState(10, 12, 0, true, 'road');
    const sedanCtrl = new CameraController({ footMode: 'isometric', vehicleMode: 'first_person' });
    const pickupCtrl = new CameraController({ footMode: 'isometric', vehicleMode: 'first_person' });
    const coupeCtrl = new CameraController({ footMode: 'isometric', vehicleMode: 'first_person' });

    const sedanPose = sedanCtrl.update({
      player,
      car,
      dt: 0.016,
      simTime: 1,
      isSpeedPaused: false,
      vehicleTierId: 'compact_sedan',
    });
    const pickupPose = pickupCtrl.update({
      player,
      car,
      dt: 0.016,
      simTime: 1,
      isSpeedPaused: false,
      vehicleTierId: 'utility_pickup',
    });
    const coupePose = coupeCtrl.update({
      player,
      car,
      dt: 0.016,
      simTime: 1,
      isSpeedPaused: false,
      vehicleTierId: 'sport_coupe',
    });

    expect(pickupPose.position.y - sedanPose.position.y).toBeCloseTo(0.28, 3);
    expect(coupePose.position.y - sedanPose.position.y).toBeCloseTo(-0.1, 3);
  });

  it('applies directional impulse shake, roll kick, seatbelt damping, bounded hitstop, and INV-SIM-01 pause freeze', () => {
    const player = makeTestPlayer({ x: 10, y: 12 });
    const car = createDefaultCarState(10, 12, 0, true, 'road');

    const ctrlBeltOff = new CameraController({ footMode: 'isometric', vehicleMode: 'first_person' });
    const ctrlBeltOn = new CameraController({ footMode: 'isometric', vehicleMode: 'first_person' });

    const basePose = ctrlBeltOff.update({ player, car, dt: 0.016, simTime: 1, isSpeedPaused: false });
    ctrlBeltOn.update({ player, car, dt: 0.016, simTime: 1, isSpeedPaused: false });

    // Lateral right-side T-bone impulse (dirX=0, dirZ=1)
    ctrlBeltOff.triggerShake(1.0, 0.34, 0, 1, { isInCarCockpit: true, seatbeltFastened: false });
    ctrlBeltOn.triggerShake(1.0, 0.34, 0, 1, { isInCarCockpit: true, seatbeltFastened: true });

    // Paused frame must freeze shake & hitstop completely (INV-SIM-01!)
    ctrlBeltOff.triggerHitStop(0.2); // capped <= 0.058s
    expect(ctrlBeltOff.consumeHitStop(0.016, true)).toBeCloseTo(0.016, 5); // untouched when paused
    const pausedPose = ctrlBeltOff.update({ player, car, dt: 0.016, simTime: 1, isSpeedPaused: true });
    expect(pausedPose.position.x).toBeCloseTo(basePose.position.x, 5);
    expect(pausedPose.position.y).toBeCloseTo(basePose.position.y, 5);
    expect(pausedPose.position.z).toBeCloseTo(basePose.position.z, 5);
    expect(pausedPose.rollOffset ?? 0).toBe(0);

    // Unpaused frame kicks camera along impact normal + rollOffset; seatbelt damps roll & jolt!
    expect(ctrlBeltOff.consumeHitStop(0.016, false)).toBeLessThan(0.016);
    const hitOff = ctrlBeltOff.update({ player, car, dt: 0.02, simTime: 1.02, isSpeedPaused: false });
    const hitOn = ctrlBeltOn.update({ player, car, dt: 0.02, simTime: 1.02, isSpeedPaused: false });

    expect(Math.abs(hitOff.position.z - basePose.position.z)).toBeGreaterThan(0.05);
    expect(Math.abs(hitOff.rollOffset ?? 0)).toBeGreaterThan(0.01);
    expect(Math.abs(hitOn.rollOffset ?? 0)).toBeLessThan(Math.abs(hitOff.rollOffset ?? 0));

    // Advance past capped hitstop (0.058s): must return full unscaled dt
    expect(ctrlBeltOff.consumeHitStop(0.06, false)).toBeLessThan(0.06);
    expect(ctrlBeltOff.consumeHitStop(0.016, false)).toBeCloseTo(0.016, 5);
  });
});
