import type { CarState, PlayerState } from '@precious/core';
import { getFixedWorld, isEdgeBlockingMovement, isInsideFixedWorld } from '@precious/core';
import {
  CameraMode,
  CameraPreferences,
  DEFAULT_CAMERA_PREFERENCES,
  VehicleCameraMode,
} from './types';
import {
  TILE_WORLD_SIZE,
  Vec3,
  coreHeadingToForwardXZ,
  coreHeadingToRightXZ,
  lerpAngleRad,
  tileToWorld3D,
  world3DToTile,
  wrapAngleRad,
} from './worldCoords';

export const ISO_DEFAULT_YAW = Math.PI / 4;
export const ISO_DEFAULT_PITCH = (35 * Math.PI) / 180;
export const ISO_MIN_PITCH = (20 * Math.PI) / 180;
export const ISO_MAX_PITCH = (80 * Math.PI) / 180;
export const ISO_MIN_DIST = 16;
export const ISO_MAX_DIST = 54;
export const ISO_DEFAULT_DIST = 30;

export const THIRD_PERSON_FOOT_DIST = 4.6;
export const THIRD_PERSON_FOOT_HEIGHT = 1.65;
export const THIRD_PERSON_SHOULDER_OFFSET = 0.38;

export const FIRST_PERSON_BASE_EYE_HEIGHT = 1.62;
export const LOOK_MIN_PITCH = -0.52;
export const LOOK_MAX_PITCH = 0.72;

export const VEHICLE_CHASE_BASE_DIST = 6.6;
export const VEHICLE_CHASE_HEIGHT = 2.65;
export const VEHICLE_COCKPIT_LOCAL = {
  forward: -0.34,
  right: -0.34,
  up: 1.24,
};

/**
 * Resolves the active camera mode strictly honoring the rule:
 * - On foot (`inCar === false`): isometric | third_person | first_person
 * - Inside vehicle (`inCar === true`): ONLY third_person | first_person (isometric is LOCKED OUT)
 */
export function resolveEffectiveCameraMode(
  inCar: boolean,
  prefs: CameraPreferences,
): CameraMode {
  if (inCar) {
    return prefs.vehicleMode === 'first_person' ? 'first_person' : 'third_person';
  }
  return prefs.footMode;
}

/**
 * Cycles camera mode cleanly:
 * - On foot: isometric -> third_person -> first_person -> isometric
 * - In car: third_person <-> first_person (never isometric)
 */
export function cycleCameraMode(
  inCar: boolean,
  prefs: CameraPreferences,
): CameraPreferences {
  if (inCar) {
    const nextVehicle: VehicleCameraMode =
      prefs.vehicleMode === 'third_person' ? 'first_person' : 'third_person';
    return { ...prefs, vehicleMode: nextVehicle };
  }
  let nextFoot: CameraMode = 'third_person';
  if (prefs.footMode === 'isometric') nextFoot = 'third_person';
  else if (prefs.footMode === 'third_person') nextFoot = 'first_person';
  else nextFoot = 'isometric';
  return { ...prefs, footMode: nextFoot };
}

/**
 * Attempts to set a camera mode explicitly. Rejects/ignores 'isometric' when `inCar === true`.
 */
export function setCameraMode(
  mode: CameraMode,
  inCar: boolean,
  prefs: CameraPreferences,
): CameraPreferences {
  if (inCar) {
    if (mode === 'isometric') {
      return { ...prefs };
    }
    return { ...prefs, vehicleMode: mode };
  }
  return { ...prefs, footMode: mode };
}

/**
 * Maps camera-relative (forward, right) input in [-1, 1] to core tile movement vector (dx, dy).
 * Works identically for isometric, third-person, and first-person look angles.
 */
export function cameraForwardRightToTileVector(
  forwardInput: number,
  rightInput: number,
  cameraLookHeading: number,
): { dx: number; dy: number } {
  if (forwardInput === 0 && rightInput === 0) {
    return { dx: 0, dy: 0 };
  }
  const fx = Math.cos(cameraLookHeading);
  const fy = Math.sin(cameraLookHeading);
  const rx = -fy;
  const ry = fx;
  const dx = fx * forwardInput + rx * rightInput;
  const dy = fy * forwardInput + ry * rightInput;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { dx: 0, dy: 0 };
  return { dx: dx / len, dy: dy / len };
}

export interface CameraWallCheckFn {
  (tx: number, ty: number, prevTx: number, prevTy: number): boolean;
}

/**
 * Default wall/building occlusion checker using @precious/core's FixedWorldData.
 */
export function defaultIsCameraSegmentBlocked(
  tx: number,
  ty: number,
  prevTx: number,
  prevTy: number,
): boolean {
  const fixed = getFixedWorld();
  const ix = Math.round(tx);
  const iy = Math.round(ty);
  if (!isInsideFixedWorld(ix, iy)) {
    return false;
  }
  const tile = fixed.tiles[iy * fixed.width + ix];
  if (tile === 'building') {
    return true;
  }
  const pIx = Math.round(prevTx);
  const pIy = Math.round(prevTy);
  if (ix === pIx && iy === pIy) {
    return false;
  }
  if (Math.abs(ix - pIx) === 1 && iy === pIy) {
    const eastTx = Math.max(ix, pIx);
    const key = `${eastTx},${iy}`;
    const edge = fixed.edges[key];
    if (edge && isEdgeBlockingMovement(edge.west)) {
      return true;
    }
  }
  if (Math.abs(iy - pIy) === 1 && ix === pIx) {
    const southTy = Math.max(iy, pIy);
    const key = `${ix},${southTy}`;
    const edge = fixed.edges[key];
    if (edge && isEdgeBlockingMovement(edge.north)) {
      return true;
    }
  }
  return false;
}

/**
 * Ray-marches from origin to desired camera position in 3D world space, clamping
 * distance inward when hitting a solid building tile or wall edge so the camera never clips.
 */
export function clampCameraDistanceAgainstWalls(
  origin: Vec3,
  desired: Vec3,
  wallMarginMeters = 0.35,
  isBlocked: CameraWallCheckFn = defaultIsCameraSegmentBlocked,
): Vec3 {
  const dx = desired.x - origin.x;
  const dy = desired.y - origin.y;
  const dz = desired.z - origin.z;
  const totalDist = Math.hypot(dx, dy, dz);
  if (totalDist < 0.1) {
    return { ...desired };
  }
  const stepMeters = 0.32; // ~0.16 tiles
  const steps = Math.ceil(totalDist / stepMeters);
  let prevTile = world3DToTile(origin.x, origin.z);

  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const cx = origin.x + dx * t;
    const cz = origin.z + dz * t;
    const currTile = world3DToTile(cx, cz);
    if (isBlocked(currTile.tx, currTile.ty, prevTile.tx, prevTile.ty)) {
      const safeDist = Math.max(0.55, totalDist * t - wallMarginMeters);
      const scale = safeDist / totalDist;
      return {
        x: origin.x + dx * scale,
        y: origin.y + dy * scale,
        z: origin.z + dz * scale,
      };
    }
    prevTile = currTile;
  }
  return { ...desired };
}

export interface ComputedCameraPose {
  position: Vec3;
  target: Vec3;
  fov: number;
  mode: CameraMode;
  lookHeading: number;
}

export interface CameraUpdateInput {
  player: PlayerState;
  car: CarState;
  dt: number;
  simTime: number;
  isSpeedPaused: boolean;
  isWallBlocked?: CameraWallCheckFn;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class CameraController {
  private prefs: CameraPreferences;
  private isoYaw = ISO_DEFAULT_YAW;
  private isoPitch = ISO_DEFAULT_PITCH;
  private isoDist = ISO_DEFAULT_DIST;
  private isoPanOffsetX = 0;
  private isoPanOffsetZ = 0;

  private lookYaw = 0;
  private lookPitch = 0.14;
  private vehicleHeadYawOffset = 0;
  private vehicleHeadPitchOffset = 0;
  private reverseHoldTime = 0;
  private chaseYaw = 0;

  private initialized = false;
  private lastInCar = false;
  private lastEffectiveMode: CameraMode = 'isometric';

  private currentPos: Vec3 = { x: 12, y: 18, z: 24 };
  private currentTarget: Vec3 = { x: 12, y: 1, z: 18 };
  private currentFov = 36;
  private transitionTimer = 0;
  private readonly transitionDuration = 0.35;
  private startPos: Vec3 = { ...this.currentPos };
  private startTarget: Vec3 = { ...this.currentTarget };
  private startFov = 36;

  private shakeIntensity = 0;
  private shakeTimer = 0;
  private shakeDuration = 0;
  private hitStopTimer = 0;

  constructor(initialPrefs: Partial<CameraPreferences> = {}) {
    this.prefs = {
      footMode: initialPrefs.footMode ?? DEFAULT_CAMERA_PREFERENCES.footMode,
      vehicleMode: initialPrefs.vehicleMode ?? DEFAULT_CAMERA_PREFERENCES.vehicleMode,
    };
  }

  public getPreferences(): CameraPreferences {
    return { ...this.prefs };
  }

  public getEffectiveMode(inCar: boolean): CameraMode {
    return resolveEffectiveCameraMode(inCar, this.prefs);
  }

  public setMode(mode: CameraMode, inCar: boolean): CameraMode {
    const prev = this.getEffectiveMode(inCar);
    this.prefs = setCameraMode(mode, inCar, this.prefs);
    const next = this.getEffectiveMode(inCar);
    if (next !== prev) {
      this.beginTransition();
    }
    return next;
  }

  public cycleMode(inCar: boolean): CameraMode {
    const prev = this.getEffectiveMode(inCar);
    this.prefs = cycleCameraMode(inCar, this.prefs);
    const next = this.getEffectiveMode(inCar);
    if (next !== prev) {
      this.beginTransition();
    }
    return next;
  }

  public getIsoAngles(): { yaw: number; pitch: number; dist: number } {
    return { yaw: this.isoYaw, pitch: this.isoPitch, dist: this.isoDist };
  }

  public getLookYaw(): number {
    return this.lookYaw;
  }

  public getLookPitch(): number {
    return this.lookPitch;
  }

  public getPanOffsetTiles(): { tx: number; ty: number } {
    return {
      tx: this.isoPanOffsetX / TILE_WORLD_SIZE,
      ty: this.isoPanOffsetZ / TILE_WORLD_SIZE,
    };
  }

  public rotateBy(deltaYaw: number, deltaPitch: number, inCar: boolean): void {
    const mode = this.getEffectiveMode(inCar);
    if (mode === 'isometric') {
      this.isoYaw = wrapAngleRad(this.isoYaw + deltaYaw);
      this.isoPitch = clamp(this.isoPitch + deltaPitch, ISO_MIN_PITCH, ISO_MAX_PITCH);
    } else if (inCar && mode === 'first_person') {
      this.vehicleHeadYawOffset = clamp(this.vehicleHeadYawOffset + deltaYaw, -1.05, 1.05);
      this.vehicleHeadPitchOffset = clamp(this.vehicleHeadPitchOffset + deltaPitch, -0.35, 0.35);
    } else {
      this.lookYaw = wrapAngleRad(this.lookYaw + deltaYaw);
      this.lookPitch = clamp(this.lookPitch + deltaPitch, LOOK_MIN_PITCH, LOOK_MAX_PITCH);
    }
  }

  public setIsoAngles(yaw: number, pitch: number): void {
    if (Number.isFinite(yaw)) this.isoYaw = wrapAngleRad(yaw);
    if (Number.isFinite(pitch)) this.isoPitch = clamp(pitch, ISO_MIN_PITCH, ISO_MAX_PITCH);
  }

  public resetIsoView(): void {
    this.isoYaw = ISO_DEFAULT_YAW;
    this.isoPitch = ISO_DEFAULT_PITCH;
    this.isoDist = ISO_DEFAULT_DIST;
    this.isoPanOffsetX = 0;
    this.isoPanOffsetZ = 0;
  }

  public panIsoByScreenPixels(dxPx: number, dyPx: number): void {
    const scale = this.isoDist * 0.0018;
    const rightX = Math.sin(this.isoYaw);
    const rightZ = -Math.cos(this.isoYaw);
    const fwdX = -Math.cos(this.isoYaw);
    const fwdZ = -Math.sin(this.isoYaw);
    this.isoPanOffsetX += (-dxPx * rightX + dyPx * fwdX) * scale;
    this.isoPanOffsetZ += (-dxPx * rightZ + dyPx * fwdZ) * scale;
    const maxPan = 42;
    this.isoPanOffsetX = clamp(this.isoPanOffsetX, -maxPan, maxPan);
    this.isoPanOffsetZ = clamp(this.isoPanOffsetZ, -maxPan, maxPan);
  }

  public zoomByFactor(factor: number): void {
    this.isoDist = clamp(this.isoDist * factor, ISO_MIN_DIST, ISO_MAX_DIST);
  }

  public recenter(): void {
    this.isoPanOffsetX = 0;
    this.isoPanOffsetZ = 0;
  }

  public triggerShake(intensity: number, durationSeconds = 0.3): void {
    const safeIntensity = clamp(intensity, 0, 1.5);
    if (safeIntensity >= this.shakeIntensity || this.shakeTimer <= 0) {
      this.shakeIntensity = safeIntensity;
      this.shakeDuration = Math.max(0.05, durationSeconds);
      this.shakeTimer = this.shakeDuration;
    }
  }

  public triggerHitStop(seconds: number): void {
    this.hitStopTimer = Math.max(this.hitStopTimer, clamp(seconds, 0, 0.12));
  }

  public consumeHitStop(dt: number): number {
    if (this.hitStopTimer <= 0) return dt;
    this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
    return dt * 0.15;
  }

  private beginTransition(): void {
    this.startPos = { ...this.currentPos };
    this.startTarget = { ...this.currentTarget };
    this.startFov = this.currentFov;
    this.transitionTimer = this.transitionDuration;
  }

  /**
   * Returns the heading on the core XZ tile plane that corresponds to pressing "Forward" (W / Up).
   */
  public getMovementHeading(inCar: boolean): number {
    const mode = this.getEffectiveMode(inCar);
    if (mode === 'isometric') {
      // Looking from (+cos(yaw), +sin(yaw)) toward origin means screen-up is (-cos(yaw), -sin(yaw))
      return wrapAngleRad(this.isoYaw + Math.PI);
    }
    return this.lookYaw;
  }

  public update(input: CameraUpdateInput): ComputedCameraPose {
    const { player, car, dt, simTime, isSpeedPaused } = input;
    const wallCheck = input.isWallBlocked ?? defaultIsCameraSegmentBlocked;
    const inCar = car.inCar;
    const mode = this.getEffectiveMode(inCar);

    if (!this.initialized) {
      this.initialized = true;
      this.lastInCar = inCar;
      this.lastEffectiveMode = mode;
      this.lookYaw = player.facingAngle;
      this.chaseYaw = car.heading;
    } else if (inCar !== this.lastInCar) {
      this.lastInCar = inCar;
      this.lastEffectiveMode = mode;
      if (inCar) {
        this.chaseYaw = car.heading;
        this.vehicleHeadYawOffset = 0;
        this.vehicleHeadPitchOffset = 0;
      } else {
        this.lookYaw = player.facingAngle;
        this.lookPitch = 0.1;
      }
      this.beginTransition();
    } else if (mode !== this.lastEffectiveMode) {
      if (mode === 'first_person' || mode === 'third_person') {
        if (!inCar && this.lastEffectiveMode === 'isometric') {
          this.lookYaw = player.facingAngle;
          this.lookPitch = mode === 'first_person' ? 0 : 0.14;
        }
      }
      this.lastEffectiveMode = mode;
      this.beginTransition();
    }

    let desiredPos: Vec3;
    let desiredTarget: Vec3;
    let desiredFov: number;

    const pWorld = tileToWorld3D(player.x, player.y, 0);
    const cWorld = tileToWorld3D(car.x, car.y, 0);

    if (mode === 'isometric') {
      const targetX = pWorld.x + this.isoPanOffsetX;
      const targetZ = pWorld.z + this.isoPanOffsetZ;
      const cosP = Math.cos(this.isoPitch);
      const sinP = Math.sin(this.isoPitch);
      desiredTarget = { x: targetX, y: 0.75, z: targetZ };
      desiredPos = {
        x: targetX + Math.cos(this.isoYaw) * cosP * this.isoDist,
        y: 0.75 + sinP * this.isoDist,
        z: targetZ + Math.sin(this.isoYaw) * cosP * this.isoDist,
      };
      desiredFov = 32;
    } else if (!inCar && mode === 'third_person') {
      const eyeOrigin: Vec3 = {
        x: pWorld.x,
        y: THIRD_PERSON_FOOT_HEIGHT * player.appearance.heightScale,
        z: pWorld.z,
      };
      const fwd = coreHeadingToForwardXZ(this.lookYaw);
      const right = coreHeadingToRightXZ(this.lookYaw);
      const cosP = Math.cos(this.lookPitch);
      const sinP = Math.sin(this.lookPitch);
      const rawDesired: Vec3 = {
        x: eyeOrigin.x - fwd.x * cosP * THIRD_PERSON_FOOT_DIST + right.x * THIRD_PERSON_SHOULDER_OFFSET,
        y: Math.max(0.65, eyeOrigin.y + sinP * THIRD_PERSON_FOOT_DIST + 0.35),
        z: eyeOrigin.z - fwd.z * cosP * THIRD_PERSON_FOOT_DIST + right.z * THIRD_PERSON_SHOULDER_OFFSET,
      };
      desiredPos = clampCameraDistanceAgainstWalls(eyeOrigin, rawDesired, 0.35, wallCheck);
      desiredTarget = {
        x: eyeOrigin.x + fwd.x * 2.4 + right.x * (THIRD_PERSON_SHOULDER_OFFSET * 0.45),
        y: eyeOrigin.y - Math.sin(this.lookPitch) * 0.85,
        z: eyeOrigin.z + fwd.z * 2.4 + right.z * (THIRD_PERSON_SHOULDER_OFFSET * 0.45),
      };
      desiredFov = 58;
    } else if (!inCar && mode === 'first_person') {
      const heightScale = player.appearance.heightScale ?? 1.0;
      const isMoving = player.strideAmplitude > 0.08 && !isSpeedPaused;
      const bobY = isMoving ? Math.sin(player.stridePhase * 2) * 0.042 * player.strideAmplitude : 0;
      const swayX = isMoving ? Math.cos(player.stridePhase) * 0.022 * player.strideAmplitude : 0;
      const fwd = coreHeadingToForwardXZ(this.lookYaw);
      const right = coreHeadingToRightXZ(this.lookYaw);
      const baseEye =
        (player.posture === 'lying' ? 0.65 : player.posture === 'seated' ? 1.18 : FIRST_PERSON_BASE_EYE_HEIGHT) *
        heightScale;
      desiredPos = {
        x: pWorld.x + right.x * swayX + fwd.x * 0.14,
        y: baseEye + bobY,
        z: pWorld.z + right.z * swayX + fwd.z * 0.14,
      };
      const cosP = Math.cos(-this.lookPitch);
      const sinP = Math.sin(-this.lookPitch);
      desiredTarget = {
        x: desiredPos.x + fwd.x * cosP * 10,
        y: desiredPos.y + sinP * 10,
        z: desiredPos.z + fwd.z * cosP * 10,
      };
      desiredFov = 72;
    } else if (inCar && mode === 'third_person') {
      // Dynamic Chase Cam with curve anticipation and reverse look-back
      if (car.speed < -0.5) {
        this.reverseHoldTime += dt;
      } else {
        this.reverseHoldTime = 0;
      }
      const targetChaseYaw =
        this.reverseHoldTime > 0.45
          ? wrapAngleRad(car.heading + Math.PI)
          : wrapAngleRad(car.heading + car.steeringAngle * 0.16);
      const chaseAlpha = 1 - Math.exp(-6.2 * Math.min(0.2, Math.max(0.001, dt)));
      this.chaseYaw = lerpAngleRad(this.chaseYaw, targetChaseYaw, chaseAlpha);

      const speedRatio = clamp(Math.abs(car.speed) / 11.4, 0, 1);
      const dist = VEHICLE_CHASE_BASE_DIST + speedRatio * 1.45;
      const fwd = coreHeadingToForwardXZ(this.chaseYaw);
      const carOrigin: Vec3 = { x: cWorld.x, y: 1.35, z: cWorld.z };
      const rawDesired: Vec3 = {
        x: cWorld.x - fwd.x * dist,
        y: VEHICLE_CHASE_HEIGHT + speedRatio * 0.25,
        z: cWorld.z - fwd.z * dist,
      };
      desiredPos = clampCameraDistanceAgainstWalls(carOrigin, rawDesired, 0.45, wallCheck);
      desiredTarget = {
        x: cWorld.x + fwd.x * (2.6 + speedRatio * 2.0),
        y: 1.12,
        z: cWorld.z + fwd.z * (2.6 + speedRatio * 2.0),
      };
      desiredFov = 58 + speedRatio * 13;
    } else {
      // First-person cockpit camera strictly inside the player's car
      if (Math.abs(car.speed) > 0.6) {
        const recenterAlpha = 1 - Math.exp(-2.8 * dt);
        this.vehicleHeadYawOffset *= 1 - recenterAlpha;
        this.vehicleHeadPitchOffset *= 1 - recenterAlpha;
      }
      const carFwd = coreHeadingToForwardXZ(car.heading);
      const carRight = coreHeadingToRightXZ(car.heading);
      const suspY = car.pitch * 0.035;
      const suspRight = car.roll * 0.03;

      desiredPos = {
        x:
          cWorld.x +
          carFwd.x * VEHICLE_COCKPIT_LOCAL.forward +
          carRight.x * (VEHICLE_COCKPIT_LOCAL.right + suspRight),
        y: VEHICLE_COCKPIT_LOCAL.up + suspY,
        z:
          cWorld.z +
          carFwd.z * VEHICLE_COCKPIT_LOCAL.forward +
          carRight.z * (VEHICLE_COCKPIT_LOCAL.right + suspRight),
      };
      const lookYawTotal = wrapAngleRad(car.heading + this.vehicleHeadYawOffset);
      const lookFwd = coreHeadingToForwardXZ(lookYawTotal);
      const pitchLook = -0.06 - car.pitch * 0.04 + this.vehicleHeadPitchOffset;
      desiredTarget = {
        x: desiredPos.x + lookFwd.x * 16,
        y: desiredPos.y + Math.sin(pitchLook) * 16,
        z: desiredPos.z + lookFwd.z * 16,
      };
      const speedRatio = clamp(Math.abs(car.speed) / 11.4, 0, 1);
      desiredFov = 70 + speedRatio * 5;
    }

    // Smooth transition interpolation across camera mode switches / car board & exit
    if (this.transitionTimer > 0) {
      this.transitionTimer = Math.max(0, this.transitionTimer - dt);
      const rawT = 1 - this.transitionTimer / this.transitionDuration;
      const eased = 1 - Math.pow(1 - rawT, 3);
      this.currentPos = {
        x: this.startPos.x + (desiredPos.x - this.startPos.x) * eased,
        y: this.startPos.y + (desiredPos.y - this.startPos.y) * eased,
        z: this.startPos.z + (desiredPos.z - this.startPos.z) * eased,
      };
      this.currentTarget = {
        x: this.startTarget.x + (desiredTarget.x - this.startTarget.x) * eased,
        y: this.startTarget.y + (desiredTarget.y - this.startTarget.y) * eased,
        z: this.startTarget.z + (desiredTarget.z - this.startTarget.z) * eased,
      };
      this.currentFov = this.startFov + (desiredFov - this.startFov) * eased;
    } else if (mode === 'isometric' || (inCar && mode === 'third_person')) {
      const followAlpha = 1 - Math.exp(-10 * Math.min(0.2, Math.max(0.001, dt)));
      this.currentPos = {
        x: this.currentPos.x + (desiredPos.x - this.currentPos.x) * followAlpha,
        y: this.currentPos.y + (desiredPos.y - this.currentPos.y) * followAlpha,
        z: this.currentPos.z + (desiredPos.z - this.currentPos.z) * followAlpha,
      };
      this.currentTarget = {
        x: this.currentTarget.x + (desiredTarget.x - this.currentTarget.x) * followAlpha,
        y: this.currentTarget.y + (desiredTarget.y - this.currentTarget.y) * followAlpha,
        z: this.currentTarget.z + (desiredTarget.z - this.currentTarget.z) * followAlpha,
      };
      this.currentFov += (desiredFov - this.currentFov) * followAlpha;
    } else {
      this.currentPos = desiredPos;
      this.currentTarget = desiredTarget;
      this.currentFov = desiredFov;
    }

    // Apply camera shake offset deterministically using simTime/phase
    let shakeX = 0;
    let shakeY = 0;
    let shakeZ = 0;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = this.shakeDuration > 0 ? this.shakeTimer / this.shakeDuration : 0;
      const amp = this.shakeIntensity * decay * decay;
      shakeX = Math.sin(simTime * 57.3) * amp * 0.25;
      shakeY = Math.cos(simTime * 63.1) * amp * 0.2;
      shakeZ = Math.sin(simTime * 49.7 + 1.1) * amp * 0.25;
      if (this.shakeTimer === 0) {
        this.shakeIntensity = 0;
      }
    }

    return {
      position: {
        x: this.currentPos.x + shakeX,
        y: this.currentPos.y + shakeY,
        z: this.currentPos.z + shakeZ,
      },
      target: {
        x: this.currentTarget.x + shakeX * 0.35,
        y: this.currentTarget.y + shakeY * 0.35,
        z: this.currentTarget.z + shakeZ * 0.35,
      },
      fov: this.currentFov,
      mode,
      lookHeading: this.getMovementHeading(inCar),
    };
  }
}
