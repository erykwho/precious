import type {
  BuildingFootprint,
  CarState,
  EdgeKind,
  ParkedVehicle,
  ParkedVehicleKind,
  PlayerState,
  VehicleTierId,
} from '@precious/core';
import {
  cardinalFacingToHeading,
  edgeKey,
  getFixedWorld,
  isEdgeBlockingMovement,
  isInsideFixedWorld,
  isInteriorFloorTile,
} from '@precious/core';
import { computeBuildingRoofBounds } from './buildingBuilder';
import { computeCockpitSeatDeltaY } from './cockpitRig3d';
import {
  CameraMode,
  CameraPreferences,
  DEFAULT_CAMERA_PREFERENCES,
  VehicleCameraMode,
} from './types';
import { VEHICLE_SPECS } from './vehicleAssets3d';
import {
  ISO_DEFAULT_PITCH,
  ISO_DEFAULT_YAW,
  ISO_MAX_PITCH,
  ISO_MIN_PITCH,
  TILE_WORLD_SIZE,
  Vec3,
  coreHeadingToForwardXZ,
  coreHeadingToRightXZ,
  lerpAngleRad,
  tileToWorld3D,
  wrapAngleRad,
} from './worldCoords';

export { ISO_DEFAULT_PITCH, ISO_DEFAULT_YAW, ISO_MAX_PITCH, ISO_MIN_PITCH };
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
export const VEHICLE_COCKPIT_PORTRAIT_ASPECT_THRESHOLD = 0.72;
export const VEHICLE_COCKPIT_PORTRAIT_LOCAL = {
  forward: -0.54,
  right: -0.22,
  up: 1.24,
};

/**
 * Single source of truth for cockpit eye local offset.
 * On narrow portrait mobile viewports (aspect < 0.72), shifts slightly back and right toward
 * cabin center so the infotainment clock, cluster, rearview mirror, and wheel grips stay unclipped.
 */
export function resolveCockpitEyeLocal(aspect: number): {
  forward: number;
  right: number;
  up: number;
} {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  return safeAspect < VEHICLE_COCKPIT_PORTRAIT_ASPECT_THRESHOLD
    ? VEHICLE_COCKPIT_PORTRAIT_LOCAL
    : VEHICLE_COCKPIT_LOCAL;
}

/** Camera sphere/frustum safety constants derived from WALL_THICK=0.18m and near=0.12m */
export const CAMERA_MIN_WALL_MARGIN_M = 0.18 * 0.5 + 0.12 * 1.4; // 0.258m
export const CAMERA_MIN_SAFE_DIST_M = 0.16;
export const CAMERA_PROBE_RADIUS_M = 0.22;
export const CAMERA_CEILING_CLEARANCE_M = 0.245;
export const FIRST_PERSON_FWD_PROBE_M = 0.42;

let cachedBuildingById: Map<string, BuildingFootprint> | null = null;
function getBuildingById(id: string): BuildingFootprint | null {
  if (!cachedBuildingById) {
    cachedBuildingById = new Map();
    for (const b of getFixedWorld().buildings) {
      cachedBuildingById.set(b.id, b);
    }
  }
  return cachedBuildingById.get(id) ?? null;
}

/**
 * Computes responsive vertical FOV (degrees) ensuring at least `minHFovDeg` horizontal view
 * on narrow portrait mobile screens without exceeding `maxVFovDeg`.
 */
export function computeResponsiveVerticalFov(
  baseVFovDeg: number,
  minHFovDeg: number,
  aspect: number,
  maxVFovDeg = 96,
): number {
  const safeAspect = Math.max(0.25, Number.isFinite(aspect) ? aspect : 16 / 9);
  const neededV =
    (2 * Math.atan(Math.tan(((minHFovDeg * Math.PI) / 180) / 2) / safeAspect) * 180) / Math.PI;
  return Math.min(maxVFovDeg, Math.max(baseVFovDeg, neededV));
}

/**
 * Single source of truth for per-mode vertical FOV (used by CameraController and ResizeObserver).
 */
export function resolveModeVerticalFov(
  mode: CameraMode,
  inCar: boolean,
  aspect: number,
  speedRatio = 0,
): number {
  const s = clamp(Number.isFinite(speedRatio) ? speedRatio : 0, 0, 1);
  if (mode === 'isometric') return 32;
  if (inCar && mode === 'first_person') {
    return Math.min(89, computeResponsiveVerticalFov(66, 62, aspect, 86) + s * 3);
  }
  if (!inCar && mode === 'first_person') {
    return computeResponsiveVerticalFov(70, 62, aspect, 96);
  }
  if (inCar && mode === 'third_person') {
    return Math.min(88, computeResponsiveVerticalFov(58, 52, aspect, 88) + s * 10);
  }
  return computeResponsiveVerticalFov(58, 52, aspect, 88);
}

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

export interface CameraWallQueryOptions {
  openDoors?: ReadonlySet<string>;
  lockedDoors?: ReadonlySet<string>;
  activeBuildingId?: string | null;
}

/**
 * Live door/wall/window occlusion predicate for camera rays.
 * Closed and locked doors BLOCK camera rays unless the door edge key is in live `openDoors`.
 */
export function isEdgeBlockingCamera(
  edge: EdgeKind | undefined,
  key: string,
  openDoors?: ReadonlySet<string>,
  lockedDoors?: ReadonlySet<string>,
): boolean {
  if (!edge || edge === 'none') return false;
  if (edge === 'wall' || edge === 'window') return true;
  if (edge === 'door_locked' || edge === 'door_closed') {
    if (lockedDoors?.has(key)) return true;
    if (openDoors?.has(key)) return false;
    return true;
  }
  return false;
}

function isOrthogonalStepBlockedLive(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  opts?: CameraWallQueryOptions,
): boolean {
  const fixed = getFixedWorld();
  if (ax === bx && Math.abs(ay - by) === 1) {
    const southTy = Math.max(ay, by);
    const e = fixed.edges[`${ax},${southTy}`];
    if (isEdgeBlockingCamera(e?.north, edgeKey(ax, southTy, 'north'), opts?.openDoors, opts?.lockedDoors)) {
      return true;
    }
  } else if (ay === by && Math.abs(ax - bx) === 1) {
    const eastTx = Math.max(ax, bx);
    const e = fixed.edges[`${eastTx},${ay}`];
    if (isEdgeBlockingCamera(e?.west, edgeKey(eastTx, ay, 'west'), opts?.openDoors, opts?.lockedDoors)) {
      return true;
    }
  }
  return false;
}

function isCellBlockedLive(
  nx: number,
  ny: number,
  opts?: CameraWallQueryOptions,
): boolean {
  const fixed = getFixedWorld();
  if (!isInsideFixedWorld(nx, ny)) return false;
  const idx = ny * fixed.width + nx;
  const tile = fixed.tiles[idx];
  if (!tile) return false;
  if (tile === 'building') return true;
  if (!opts?.activeBuildingId) {
    // From outdoors, avoid poking into another building's closed interior floor tile
    if (isInteriorFloorTile(tile) && fixed.buildingGrid[idx] !== null) {
      return true;
    }
  }
  return false;
}

/**
 * Default wall/door/building occlusion checker using @precious/core's FixedWorldData
 * and optional live door/building state. Checks BOTH orthogonal edges on diagonal steps.
 */
export function defaultIsCameraSegmentBlocked(
  tx: number,
  ty: number,
  prevTx: number,
  prevTy: number,
  opts?: CameraWallQueryOptions,
): boolean {
  const ix = Math.floor(tx + 0.5);
  const iy = Math.floor(ty + 0.5);
  if (!isInsideFixedWorld(ix, iy)) {
    return false;
  }
  const pIx = Math.floor(prevTx + 0.5);
  const pIy = Math.floor(prevTy + 0.5);
  if (ix === pIx && iy === pIy) {
    return false;
  }
  if (Math.abs(ix - pIx) === 1 && iy === pIy) {
    if (isOrthogonalStepBlockedLive(pIx, pIy, ix, iy, opts)) return true;
  } else if (Math.abs(iy - pIy) === 1 && ix === pIx) {
    if (isOrthogonalStepBlockedLive(pIx, pIy, ix, iy, opts)) return true;
  } else if (Math.abs(ix - pIx) === 1 && Math.abs(iy - pIy) === 1) {
    // Check all 4 edges framing the crossed corner — zero diagonal blind spots!
    if (
      isOrthogonalStepBlockedLive(pIx, pIy, ix, pIy, opts) ||
      isOrthogonalStepBlockedLive(pIx, pIy, pIx, iy, opts) ||
      isOrthogonalStepBlockedLive(ix, pIy, ix, iy, opts) ||
      isOrthogonalStepBlockedLive(pIx, iy, ix, iy, opts)
    ) {
      return true;
    }
  }
  if (isCellBlockedLive(ix, iy, opts)) {
    return true;
  }
  // Keep backwards safety with movement-blocking fallback for direct callers
  const fixed = getFixedWorld();
  if (!opts && Math.abs(ix - pIx) === 1 && iy === pIy) {
    const eastTx = Math.max(ix, pIx);
    const edge = fixed.edges[`${eastTx},${iy}`];
    if (edge && isEdgeBlockingMovement(edge.west)) return true;
  }
  if (!opts && Math.abs(iy - pIy) === 1 && ix === pIx) {
    const southTy = Math.max(iy, pIy);
    const edge = fixed.edges[`${ix},${southTy}`];
    if (edge && isEdgeBlockingMovement(edge.north)) return true;
  }
  return false;
}

/**
 * Exact 2D Amanatides & Woo DDA raycast across half-integer tile edges ([ix-0.5, ix+0.5] x [iy-0.5, iy+0.5]).
 * On simultaneous corner crossing (|tMaxX - tMaxY| < 1e-6), tests BOTH orthogonal edges before advancing.
 * Returns normalized hit fraction t in [0, 1], or null if unblocked.
 */
export function traceCameraRayFractionDDA(
  origin: Vec3,
  target: Vec3,
  isBlocked?: CameraWallCheckFn,
  opts?: CameraWallQueryOptions,
): number | null {
  const x0 = origin.x / TILE_WORLD_SIZE;
  const y0 = origin.z / TILE_WORLD_SIZE;
  const x1 = target.x / TILE_WORLD_SIZE;
  const y1 = target.z / TILE_WORLD_SIZE;
  const dx = x1 - x0;
  const dy = y1 - y0;
  if (Math.hypot(dx, dy) < 1e-6) {
    return null;
  }

  let ix = Math.floor(x0 + 0.5);
  let iy = Math.floor(y0 + 0.5);
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;

  const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Number.POSITIVE_INFINITY;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Number.POSITIVE_INFINITY;
  const nextBX = stepX > 0 ? ix + 0.5 : ix - 0.5;
  const nextBY = stepY > 0 ? iy + 0.5 : iy - 0.5;
  let tMaxX = stepX !== 0 ? (nextBX - x0) / dx : Number.POSITIVE_INFINITY;
  let tMaxY = stepY !== 0 ? (nextBY - y0) / dy : Number.POSITIVE_INFINITY;

  const edgeBlocked = (ax: number, ay: number, bx: number, by: number): boolean => {
    if (isBlocked) return isBlocked(bx, by, ax, ay);
    return isOrthogonalStepBlockedLive(ax, ay, bx, by, opts);
  };
  const cellBlocked = (nx: number, ny: number, px: number, py: number): boolean => {
    if (isBlocked) return isBlocked(nx, ny, px, py);
    return isCellBlockedLive(nx, ny, opts);
  };

  const maxSteps = Math.ceil(Math.abs(dx) + Math.abs(dy)) + 8;
  for (let s = 0; s < maxSteps; s += 1) {
    const nextT = Math.min(tMaxX, tMaxY);
    if (nextT > 1.0) break;

    const hitT = Math.max(0, Math.min(1, nextT));
    if (Math.abs(tMaxX - tMaxY) < 1e-6) {
      // Simultaneous corner crossing — test ALL 4 edges radiating from corner
      const nx = ix + stepX;
      const ny = iy + stepY;
      if (
        edgeBlocked(ix, iy, nx, iy) ||
        edgeBlocked(ix, iy, ix, ny) ||
        edgeBlocked(nx, iy, nx, ny) ||
        edgeBlocked(ix, ny, nx, ny) ||
        cellBlocked(nx, ny, ix, iy)
      ) {
        return hitT;
      }
      ix = nx;
      iy = ny;
      tMaxX += tDeltaX;
      tMaxY += tDeltaY;
    } else if (tMaxX < tMaxY) {
      const nx = ix + stepX;
      if (edgeBlocked(ix, iy, nx, iy) || cellBlocked(nx, iy, ix, iy)) {
        return hitT;
      }
      ix = nx;
      tMaxX += tDeltaX;
    } else {
      const ny = iy + stepY;
      if (edgeBlocked(ix, iy, ix, ny) || cellBlocked(ix, ny, ix, iy)) {
        return hitT;
      }
      iy = ny;
      tMaxY += tDeltaY;
    }
  }
  return null;
}

/**
 * Returns the maximum indoor camera Y strictly below drywall ceiling (`ceilingY - 0.245m`).
 */
export function getIndoorCameraMaxY(activeBuildingId?: string | null): number | null {
  if (!activeBuildingId) return null;
  const fp = getBuildingById(activeBuildingId);
  if (!fp) return null;
  return computeBuildingRoofBounds(fp).ceilingY - CAMERA_CEILING_CLEARANCE_M;
}

/**
 * 5-ray sphere/frustum DDA collision clamp + indoor ceiling clamp.
 * Never over-pushes past walls closer than 0.90m (safeDist floor is 0.16m, NOT 0.55m!).
 */
export function clampCameraDistanceAgainstWalls(
  origin: Vec3,
  desired: Vec3,
  wallMarginMeters = 0.3,
  isBlocked?: CameraWallCheckFn,
  opts?: CameraWallQueryOptions,
): Vec3 {
  const dx = desired.x - origin.x;
  const dy = desired.y - origin.y;
  const dz = desired.z - origin.z;
  const totalDist = Math.hypot(dx, dy, dz);
  const maxIndoorY = getIndoorCameraMaxY(opts?.activeBuildingId);

  if (totalDist < 0.08) {
    return {
      x: desired.x,
      y: maxIndoorY !== null ? Math.min(desired.y, maxIndoorY) : desired.y,
      z: desired.z,
    };
  }

  // Build horizontal right vector orthogonal to ray XZ projection for frustum probe offsets
  const xzLen = Math.hypot(dx, dz);
  const rightX = xzLen > 1e-4 ? -dz / xzLen : 1;
  const rightZ = xzLen > 1e-4 ? dx / xzLen : 0;
  const r = CAMERA_PROBE_RADIUS_M;

  const probeTargets: Vec3[] = [
    desired,
    { x: desired.x + rightX * r, y: desired.y, z: desired.z + rightZ * r },
    { x: desired.x - rightX * r, y: desired.y, z: desired.z - rightZ * r },
    { x: desired.x, y: desired.y + r, z: desired.z },
    { x: desired.x, y: desired.y - r * 0.5, z: desired.z },
  ];

  let minT: number | null = null;
  for (const pt of probeTargets) {
    const hitT = traceCameraRayFractionDDA(origin, pt, isBlocked, opts);
    if (hitT !== null && (minT === null || hitT < minT)) {
      minT = hitT;
    }
  }

  let out: Vec3;
  if (minT !== null) {
    const wallMargin = Math.max(wallMarginMeters, CAMERA_MIN_WALL_MARGIN_M);
    const hitDist = totalDist * minT;
    const safeDist = Math.max(CAMERA_MIN_SAFE_DIST_M, hitDist - wallMargin);
    const scale = safeDist / totalDist;
    out = {
      x: origin.x + dx * scale,
      y: origin.y + dy * scale,
      z: origin.z + dz * scale,
    };
  } else {
    out = { ...desired };
  }

  if (maxIndoorY !== null) {
    out.y = Math.min(out.y, maxIndoorY);
  }
  return out;
}

/**
 * 2D slab segment-vs-OBB check avoiding parked player vehicle roof occlusion in on-foot 3P.
 * Pulls camera forward in front of car edge when >= 1.6m remains, otherwise lifts above roof cleanly.
 */
export function avoidVehicleRoofOcclusionForFoot3P(
  eyeOrigin: Vec3,
  desired: Vec3,
  car: Pick<CarState, 'x' | 'y' | 'heading'>,
  vehicleTierId: VehicleTierId = 'compact_sedan',
  maxIndoorY: number | null = null,
): Vec3 {
  const spec = VEHICLE_SPECS[vehicleTierId] ?? VEHICLE_SPECS.compact_sedan;
  const halfL = spec.len * 0.5 + 0.12;
  const halfW = spec.width * 0.5 + 0.12;
  const roofY = spec.roofY + 0.06;

  const cWorld = tileToWorld3D(car.x, car.y, 0);
  const cosH = Math.cos(car.heading);
  const sinH = Math.sin(car.heading);

  const toLocal = (wx: number, wz: number): { lx: number; lz: number } => {
    const rx = wx - cWorld.x;
    const rz = wz - cWorld.z;
    return {
      lx: rx * cosH + rz * sinH,
      lz: -rx * sinH + rz * cosH,
    };
  };

  const p0 = toLocal(eyeOrigin.x, eyeOrigin.z);
  const p1 = toLocal(desired.x, desired.z);
  const vx = p1.lx - p0.lx;
  const vz = p1.lz - p0.lz;

  let tMin = 0;
  let tMax = 1;
  const slabs: Array<[number, number, number]> = [
    [p0.lx, vx, halfL],
    [p0.lz, vz, halfW],
  ];
  for (const [orig, dir, half] of slabs) {
    if (Math.abs(dir) < 1e-6) {
      if (orig < -half || orig > half) return desired;
    } else {
      let t1 = (-half - orig) / dir;
      let t2 = (half - orig) / dir;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return desired;
    }
  }

  // Segment hits the car's horizontal footprint! Only intervene if ray dips low over roof.
  const hitT = Math.max(0, Math.min(1, tMin));
  const rayYAtHit = eyeOrigin.y + (desired.y - eyeOrigin.y) * hitT;
  if (rayYAtHit >= roofY + 1.15) {
    return desired;
  }

  const dx = desired.x - eyeOrigin.x;
  const dy = desired.y - eyeOrigin.y;
  const dz = desired.z - eyeOrigin.z;
  const totalDist = Math.hypot(dx, dy, dz);
  if (totalDist < 0.1) return desired;

  const pullDist = hitT * totalDist - 0.25;
  if (pullDist >= 1.6) {
    const scale = pullDist / totalDist;
    return {
      x: eyeOrigin.x + dx * scale,
      y: eyeOrigin.y + dy * scale,
      z: eyeOrigin.z + dz * scale,
    };
  }

  const liftedY = Math.max(desired.y, roofY + 1.65);
  return {
    x: desired.x,
    y: maxIndoorY !== null ? Math.min(maxIndoorY, liftedY) : liftedY,
    z: desired.z,
  };
}

export interface CameraObstacleVehicle {
  x: number;
  y: number;
  heading: number;
  kind?: ParkedVehicleKind | VehicleTierId;
}

export const CHASE_CAM_WALL_MARGIN_M = 0.52;
export const CHASE_CAM_PROBE_RADIUS_M = 0.40;
export const CHASE_CAM_MIN_DIST_M = 2.15;
export const CHASE_CAM_MIN_CABIN_CLEARANCE_M = 3.25;

/**
 * Returns the minimum safe radial chase-camera distance that stays strictly
 * outside the player vehicle's own cabin mesh.
 */
export function resolveChaseCamMinCabinDist(vehicleTierId?: VehicleTierId): number {
  const spec = VEHICLE_SPECS[vehicleTierId ?? 'compact_sedan'] ?? VEHICLE_SPECS.compact_sedan;
  return Math.max(CHASE_CAM_MIN_CABIN_CLEARANCE_M, spec.len * 0.5 + 1.05);
}

function intersectSegmentWithVehicleObb2D(
  origin: Vec3,
  desired: Vec3,
  obs: CameraObstacleVehicle,
  marginM = 0.34,
): { hitT: number; roofY: number } | null {
  const spec = VEHICLE_SPECS[obs.kind ?? 'sedan'] ?? VEHICLE_SPECS.sedan;
  const halfL = spec.len * 0.5 + marginM;
  const halfW = spec.width * 0.5 + marginM;
  const roofY = spec.roofY + 0.14;

  const cWorld = tileToWorld3D(obs.x, obs.y, 0);
  const cosH = Math.cos(obs.heading);
  const sinH = Math.sin(obs.heading);

  const toLocal = (wx: number, wz: number): { lx: number; lz: number } => {
    const rx = wx - cWorld.x;
    const rz = wz - cWorld.z;
    return {
      lx: rx * cosH + rz * sinH,
      lz: -rx * sinH + rz * cosH,
    };
  };

  const p0 = toLocal(origin.x, origin.z);
  const p1 = toLocal(desired.x, desired.z);
  const vx = p1.lx - p0.lx;
  const vz = p1.lz - p0.lz;

  let tMin = 0;
  let tMax = 1;
  const slabs: Array<[number, number, number]> = [
    [p0.lx, vx, halfL],
    [p0.lz, vz, halfW],
  ];
  for (const [orig, dir, half] of slabs) {
    if (Math.abs(dir) < 1e-6) {
      if (orig < -half || orig > half) return null;
    } else {
      let t1 = (-half - orig) / dir;
      let t2 = (half - orig) / dir;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }
  const hitT = Math.max(0, Math.min(1, tMin));
  const rayYAtHit = origin.y + (desired.y - origin.y) * hitT;
  if (rayYAtHit > roofY + 0.55) return null;
  return { hitT, roofY };
}

/**
 * Multi-ray (7-ray) building wall clamp + parked/traffic vehicle OBB collision probe
 * specifically tuned for the 3P vehicle Chase Cam so backing/turning next to MERCADO or a
 * box truck never clips the camera inside a wall or cargo box.
 */
export function clampVehicleChaseCameraAgainstObstacles(
  carOrigin: Vec3,
  desired: Vec3,
  obstacles: {
    parkedVehicles?: ReadonlyArray<ParkedVehicle>;
    trafficVehicles?: ReadonlyArray<CameraObstacleVehicle>;
    isBlocked?: CameraWallCheckFn;
    opts?: CameraWallQueryOptions;
    playerVehicleTierId?: VehicleTierId;
  } = {},
): Vec3 {
  const dx = desired.x - carOrigin.x;
  const dy = desired.y - carOrigin.y;
  const dz = desired.z - carOrigin.z;
  const totalDist = Math.hypot(dx, dy, dz);
  if (totalDist < 0.08) return { ...desired };

  const playerSpec =
    VEHICLE_SPECS[obstacles.playerVehicleTierId ?? 'compact_sedan'] ?? VEHICLE_SPECS.compact_sedan;
  const minCabinDist = resolveChaseCamMinCabinDist(obstacles.playerVehicleTierId);
  const carRoofLiftY = Math.max(3.85, playerSpec.roofY + 1.85);

  // 1. 7-ray DDA against solid walls/building tiles
  const xzLen = Math.hypot(dx, dz);
  const rightX = xzLen > 1e-4 ? -dz / xzLen : 1;
  const rightZ = xzLen > 1e-4 ? dx / xzLen : 0;
  const r = CHASE_CAM_PROBE_RADIUS_M;
  const rv = 0.30;
  const probeTargets: Vec3[] = [
    desired,
    { x: desired.x + rightX * r, y: desired.y, z: desired.z + rightZ * r },
    { x: desired.x - rightX * r, y: desired.y, z: desired.z - rightZ * r },
    { x: desired.x + rightX * (r * 0.65), y: desired.y + rv, z: desired.z + rightZ * (r * 0.65) },
    { x: desired.x - rightX * (r * 0.65), y: desired.y + rv, z: desired.z - rightZ * (r * 0.65) },
    { x: desired.x, y: desired.y + rv, z: desired.z },
    { x: desired.x, y: desired.y - rv * 0.6, z: desired.z },
  ];

  let minWallT: number | null = null;
  for (const pt of probeTargets) {
    const hitT = traceCameraRayFractionDDA(carOrigin, pt, obstacles.isBlocked, obstacles.opts);
    if (hitT !== null && (minWallT === null || hitT < minWallT)) {
      minWallT = hitT;
    }
  }

  let out: Vec3 = { ...desired };
  let liftedByObstacle = false;
  if (minWallT !== null) {
    const hitDist = totalDist * minWallT;
    const safeDist = hitDist - CHASE_CAM_WALL_MARGIN_M;
    if (safeDist >= minCabinDist) {
      const scale = safeDist / totalDist;
      out = {
        x: carOrigin.x + dx * scale,
        y: carOrigin.y + dy * scale,
        z: carOrigin.z + dz * scale,
      };
    } else {
      // Wall blocks close behind the car: keep XZ strictly in front of the wall and lift Y
      // along the minCabinDist sphere arc above the car roof (zero wall clip AND zero cabin collapse!).
      const clampedHoriz = Math.max(0.25, safeDist);
      const scale = clampedHoriz / totalDist;
      const liftedX = carOrigin.x + dx * scale;
      const liftedZ = carOrigin.z + dz * scale;
      const horizActual = Math.hypot(liftedX - carOrigin.x, liftedZ - carOrigin.z);
      const sphereLiftY =
        carOrigin.y + Math.sqrt(Math.max(0, minCabinDist * minCabinDist - horizActual * horizActual));
      out = {
        x: liftedX,
        y: Math.max(desired.y, carRoofLiftY, sphereLiftY),
        z: liftedZ,
      };
      liftedByObstacle = true;
    }
  }

  // 2. Ray-vs-OBB check against nearby parked & live traffic vehicles
  const parkedList = obstacles.parkedVehicles ?? getFixedWorld().parkedVehicles;
  const carTileX = carOrigin.x / TILE_WORLD_SIZE;
  const carTileY = carOrigin.z / TILE_WORLD_SIZE;
  let bestVehHit: { hitT: number; roofY: number } | null = null;

  const checkVeh = (obs: CameraObstacleVehicle) => {
    if (Math.abs(obs.x - carTileX) > 10 || Math.abs(obs.y - carTileY) > 10) return;
    const hit = intersectSegmentWithVehicleObb2D(carOrigin, out, obs, 0.34);
    if (hit && (!bestVehHit || hit.hitT < bestVehHit.hitT)) {
      bestVehHit = hit;
    }
  };

  for (let i = 0; i < parkedList.length; i += 1) {
    const pv = parkedList[i]!;
    checkVeh({ x: pv.tx, y: pv.ty, heading: cardinalFacingToHeading(pv.facing), kind: pv.kind });
  }
  if (obstacles.trafficVehicles) {
    for (let i = 0; i < obstacles.trafficVehicles.length; i += 1) {
      checkVeh(obstacles.trafficVehicles[i]!);
    }
  }

  if (bestVehHit) {
    const vehHit = bestVehHit as { hitT: number; roofY: number };
    const curDx = out.x - carOrigin.x;
    const curDy = out.y - carOrigin.y;
    const curDz = out.z - carOrigin.z;
    const curDist = Math.hypot(curDx, curDy, curDz);
    const pullDist = vehHit.hitT * curDist - 0.38;
    if (!liftedByObstacle && pullDist >= minCabinDist && curDist > 0.1) {
      const scale = pullDist / curDist;
      out = {
        x: carOrigin.x + curDx * scale,
        y: carOrigin.y + curDy * scale,
        z: carOrigin.z + curDz * scale,
      };
    } else {
      // Too close to pull in front of truck/van without entering the player's own cabin:
      // lift smoothly above BOTH the player car and obstacle roof lines!
      const liftY = Math.max(out.y, vehHit.roofY + 1.25, carRoofLiftY);
      const liftScale = curDist > 0.05 ? Math.max(minCabinDist / curDist, 1) : 1;
      const keepDist = Math.min(totalDist, curDist * Math.min(1, liftScale));
      const baseScale = curDist > 0.05 ? keepDist / curDist : 1;
      out = {
        x: carOrigin.x + curDx * baseScale,
        y: liftY,
        z: carOrigin.z + curDz * baseScale,
      };
    }
  }

  // Final hard radial floor guaranteeing camera stays strictly outside the player car cabin
  const outDx = out.x - carOrigin.x;
  const outDy = out.y - carOrigin.y;
  const outDz = out.z - carOrigin.z;
  const outDist = Math.hypot(outDx, outDy, outDz);
  if (outDist < minCabinDist && outDist > 1e-4) {
    const liftY = Math.max(out.y, carRoofLiftY);
    return {
      x: out.x,
      y: liftY,
      z: out.z,
    };
  }

  return out;
}

export interface ComputedCameraPose {
  position: Vec3;
  target: Vec3;
  fov: number;
  rollOffset?: number;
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
  aspect?: number;
  openDoors?: ReadonlySet<string>;
  lockedDoors?: ReadonlySet<string>;
  activeBuildingId?: string | null;
  vehicleTierId?: VehicleTierId;
  parkedVehicles?: ReadonlyArray<ParkedVehicle>;
  trafficVehicles?: ReadonlyArray<CameraObstacleVehicle>;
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
  private foot3pDist = THIRD_PERSON_FOOT_DIST;
  private foot3pNeedsReset = true;
  private vehicleChaseDist = VEHICLE_CHASE_BASE_DIST;
  private vehicleChaseNeedsReset = true;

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
  private shakeDirX = 0;
  private shakeDirZ = 0;
  private shakeRollAmp = 0;
  private shakeJoltAmp = 0;
  private shakeSimPhase = 0;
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

  public triggerShake(
    intensity: number,
    durationSeconds = 0.3,
    dirX = 0,
    dirZ = 0,
    options?: { isInCarCockpit?: boolean; seatbeltFastened?: boolean },
  ): void {
    const safeIntensity = clamp(intensity, 0, 1.5);
    if (safeIntensity >= this.shakeIntensity || this.shakeTimer <= 0) {
      this.shakeIntensity = safeIntensity;
      this.shakeDuration = Math.max(0.05, durationSeconds);
      this.shakeTimer = this.shakeDuration;
      const dLen = Math.hypot(dirX, dirZ);
      if (dLen > 1e-4) {
        this.shakeDirX = dirX / dLen;
        this.shakeDirZ = dirZ / dLen;
      } else {
        this.shakeDirX = 0;
        this.shakeDirZ = 0;
      }
      const beltDamp = options?.seatbeltFastened ? 0.45 : 1.0;
      this.shakeRollAmp = Math.min(0.038, safeIntensity * 0.028) * beltDamp;
      this.shakeJoltAmp = options?.isInCarCockpit ? Math.min(0.18, safeIntensity * 0.14) * beltDamp : 0;
      this.shakeSimPhase = 0;
    }
  }

  public triggerHitStop(seconds: number): void {
    // Crisp bounded hitstop (<= 0.058s) so slams feel heavy without feeling frozen
    this.hitStopTimer = Math.max(this.hitStopTimer, clamp(seconds, 0, 0.058));
  }

  public consumeHitStop(dt: number, paused = false): number {
    if (paused || this.hitStopTimer <= 0) return dt;
    this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
    return dt * 0.15;
  }

  private beginTransition(): void {
    this.startPos = { ...this.currentPos };
    this.startTarget = { ...this.currentTarget };
    this.startFov = this.currentFov;
    this.transitionTimer = this.transitionDuration;
    this.foot3pNeedsReset = true;
    this.vehicleChaseNeedsReset = true;
  }

  /**
   * Returns the heading on the core XZ tile plane that corresponds to pressing "Forward" (W / Up).
   */
  public getMovementHeading(inCar: boolean): number {
    const mode = this.getEffectiveMode(inCar);
    if (mode === 'isometric') {
      return wrapAngleRad(this.isoYaw + Math.PI);
    }
    return this.lookYaw;
  }

  public update(input: CameraUpdateInput): ComputedCameraPose {
    const { player, car, dt, simTime, isSpeedPaused } = input;
    const aspect = Number.isFinite(input.aspect) && (input.aspect ?? 0) > 0.2 ? input.aspect! : 16 / 9;
    const wallOpts: CameraWallQueryOptions = {
      openDoors: input.openDoors,
      lockedDoors: input.lockedDoors,
      activeBuildingId:
        input.activeBuildingId !== undefined ? input.activeBuildingId : player.currentBuildingId,
    };
    const inCar = car.inCar;
    const mode = this.getEffectiveMode(inCar);
    const vehicleTierId = input.vehicleTierId ?? 'compact_sedan';

    if (!this.initialized) {
      this.initialized = true;
      this.lastInCar = inCar;
      this.lastEffectiveMode = mode;
      this.lookYaw = player.facingAngle;
      this.chaseYaw = car.heading;
      this.foot3pNeedsReset = true;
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
    const safeDt = Math.min(0.2, Math.max(0.001, dt));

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
      desiredFov = resolveModeVerticalFov('isometric', false, aspect, 0);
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
      const maxIndoorY = getIndoorCameraMaxY(wallOpts.activeBuildingId);
      let clampedPos = clampCameraDistanceAgainstWalls(
        eyeOrigin,
        rawDesired,
        0.3,
        input.isWallBlocked,
        wallOpts,
      );
      // Avoid parked player car roof occlusion when standing on sidewalk next to the car
      clampedPos = avoidVehicleRoofOcclusionForFoot3P(
        eyeOrigin,
        clampedPos,
        car,
        vehicleTierId,
        maxIndoorY,
      );

      // Instant collision pull-in / smooth damped pull-out
      const dx = clampedPos.x - eyeOrigin.x;
      const dy = clampedPos.y - eyeOrigin.y;
      const dz = clampedPos.z - eyeOrigin.z;
      const targetDist = Math.hypot(dx, dy, dz);
      if (this.foot3pNeedsReset || targetDist < this.foot3pDist) {
        this.foot3pDist = targetDist;
        this.foot3pNeedsReset = false;
      } else if (targetDist > this.foot3pDist) {
        const pullOutAlpha = 1 - Math.exp(-8.5 * safeDt);
        this.foot3pDist += (targetDist - this.foot3pDist) * pullOutAlpha;
        if (Math.abs(targetDist - this.foot3pDist) < 0.002) {
          this.foot3pDist = targetDist;
        }
      }

      if (targetDist > 0.01 && Math.abs(this.foot3pDist - targetDist) > 1e-4) {
        const scale = this.foot3pDist / targetDist;
        desiredPos = {
          x: eyeOrigin.x + dx * scale,
          y: eyeOrigin.y + dy * scale,
          z: eyeOrigin.z + dz * scale,
        };
      } else {
        desiredPos = clampedPos;
      }
      if (maxIndoorY !== null) {
        desiredPos.y = Math.min(desiredPos.y, maxIndoorY);
      }

      desiredTarget = {
        x: eyeOrigin.x + fwd.x * 2.4 + right.x * (THIRD_PERSON_SHOULDER_OFFSET * 0.45),
        y: eyeOrigin.y - Math.sin(this.lookPitch) * 0.85,
        z: eyeOrigin.z + fwd.z * 2.4 + right.z * (THIRD_PERSON_SHOULDER_OFFSET * 0.45),
      };
      desiredFov = resolveModeVerticalFov('third_person', false, aspect, 0);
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
      const eyeCenter: Vec3 = {
        x: pWorld.x + right.x * swayX,
        y: baseEye + bobY,
        z: pWorld.z + right.z * swayX,
      };
      // Forward DDA door/wall probe prevents pushing eye into closed doors (e.g. m05 solid brown slab!)
      const isOutdoors = !wallOpts.activeBuildingId;
      const fwdProbeDist = isOutdoors ? 1.35 : FIRST_PERSON_FWD_PROBE_M;
      const probeEnd: Vec3 = {
        x: eyeCenter.x + fwd.x * fwdProbeDist,
        y: eyeCenter.y,
        z: eyeCenter.z + fwd.z * fwdProbeDist,
      };
      const hitT = traceCameraRayFractionDDA(eyeCenter, probeEnd, input.isWallBlocked, wallOpts);
      let fwdOffset = 0.14;
      if (hitT !== null) {
        if (isOutdoors) {
          const hitDist = hitT * fwdProbeDist;
          const desiredPull = Math.min(0.58, Math.max(0.08, 1.48 - hitDist));
          const backEnd: Vec3 = {
            x: eyeCenter.x - fwd.x * (desiredPull + CAMERA_MIN_WALL_MARGIN_M),
            y: eyeCenter.y,
            z: eyeCenter.z - fwd.z * (desiredPull + CAMERA_MIN_WALL_MARGIN_M),
          };
          const backHit = traceCameraRayFractionDDA(eyeCenter, backEnd, input.isWallBlocked, wallOpts);
          const safePull =
            backHit !== null
              ? Math.max(0, backHit * (desiredPull + CAMERA_MIN_WALL_MARGIN_M) - CAMERA_MIN_WALL_MARGIN_M)
              : desiredPull;
          fwdOffset = -safePull;
        } else {
          fwdOffset = clamp(hitT * FIRST_PERSON_FWD_PROBE_M - 0.36, -0.08, 0.14);
        }
      }
      const maxIndoorY = getIndoorCameraMaxY(wallOpts.activeBuildingId);
      desiredPos = {
        x: eyeCenter.x + fwd.x * fwdOffset,
        y: maxIndoorY !== null ? Math.min(eyeCenter.y, maxIndoorY) : eyeCenter.y,
        z: eyeCenter.z + fwd.z * fwdOffset,
      };
      const cosP = Math.cos(-this.lookPitch);
      const sinP = Math.sin(-this.lookPitch);
      desiredTarget = {
        x: desiredPos.x + fwd.x * cosP * 10,
        y: desiredPos.y + sinP * 10,
        z: desiredPos.z + fwd.z * cosP * 10,
      };
      desiredFov = resolveModeVerticalFov('first_person', false, aspect, 0);
    } else if (inCar && mode === 'third_person') {
      // Dynamic Chase Cam with curve anticipation and reverse look-back
      if (!isSpeedPaused && car.speed < -0.5) {
        this.reverseHoldTime += dt;
      } else if (!isSpeedPaused) {
        this.reverseHoldTime = 0;
      }
      const targetChaseYaw =
        this.reverseHoldTime > 0.45
          ? wrapAngleRad(car.heading + Math.PI)
          : wrapAngleRad(car.heading + car.steeringAngle * 0.16);
      const chaseAlpha = 1 - Math.exp(-6.2 * safeDt);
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
      const clampedChase = clampVehicleChaseCameraAgainstObstacles(carOrigin, rawDesired, {
        parkedVehicles: input.parkedVehicles,
        trafficVehicles: input.trafficVehicles,
        isBlocked: input.isWallBlocked,
        opts: { ...wallOpts, activeBuildingId: null },
        playerVehicleTierId: input.vehicleTierId,
      });

      // Instant collision pull-in / smooth damped pull-out so turning past walls/trucks never clips!
      const cdx = clampedChase.x - carOrigin.x;
      const cdy = clampedChase.y - carOrigin.y;
      const cdz = clampedChase.z - carOrigin.z;
      const minCabinDist = resolveChaseCamMinCabinDist(input.vehicleTierId);
      const chaseTargetDist = Math.max(minCabinDist, Math.hypot(cdx, cdy, cdz));
      let snappedChasePullIn = false;
      if (this.vehicleChaseNeedsReset || chaseTargetDist < this.vehicleChaseDist) {
        this.vehicleChaseDist = chaseTargetDist;
        this.vehicleChaseNeedsReset = false;
        snappedChasePullIn = true;
      } else if (chaseTargetDist > this.vehicleChaseDist) {
        const pullOutAlpha = 1 - Math.exp(-7.5 * safeDt);
        this.vehicleChaseDist += (chaseTargetDist - this.vehicleChaseDist) * pullOutAlpha;
        if (Math.abs(chaseTargetDist - this.vehicleChaseDist) < 0.004) {
          this.vehicleChaseDist = chaseTargetDist;
        }
      }
      if (chaseTargetDist > 0.01 && Math.abs(this.vehicleChaseDist - chaseTargetDist) > 1e-4) {
        const scale = this.vehicleChaseDist / chaseTargetDist;
        desiredPos = {
          x: carOrigin.x + cdx * scale,
          y: carOrigin.y + cdy * scale,
          z: carOrigin.z + cdz * scale,
        };
      } else {
        desiredPos = clampedChase;
      }
      if (snappedChasePullIn && this.transitionTimer <= 0) {
        this.currentPos = { ...desiredPos };
      }

      desiredTarget = {
        x: cWorld.x + fwd.x * (2.6 + speedRatio * 2.0),
        y: 1.12,
        z: cWorld.z + fwd.z * (2.6 + speedRatio * 2.0),
      };
      desiredFov = resolveModeVerticalFov('third_person', true, aspect, speedRatio);
    } else {
      // First-person cockpit camera strictly inside the player's car (tier seat height synced)
      if (!isSpeedPaused && Math.abs(car.speed) > 0.6) {
        const recenterAlpha = 1 - Math.exp(-2.8 * safeDt);
        this.vehicleHeadYawOffset *= 1 - recenterAlpha;
        this.vehicleHeadPitchOffset *= 1 - recenterAlpha;
      }
      const carFwd = coreHeadingToForwardXZ(car.heading);
      const carRight = coreHeadingToRightXZ(car.heading);
      const seatDeltaY = computeCockpitSeatDeltaY(vehicleTierId);
      const suspY = car.pitch * 0.035;
      const suspRight = car.roll * 0.03;

      const cockpitEye = resolveCockpitEyeLocal(aspect);
      desiredPos = {
        x:
          cWorld.x +
          carFwd.x * cockpitEye.forward +
          carRight.x * (cockpitEye.right + suspRight),
        y: cockpitEye.up + seatDeltaY + suspY,
        z:
          cWorld.z +
          carFwd.z * cockpitEye.forward +
          carRight.z * (cockpitEye.right + suspRight),
      };
      const lookYawTotal = wrapAngleRad(car.heading + this.vehicleHeadYawOffset);
      const lookFwd = coreHeadingToForwardXZ(lookYawTotal);
      const baseCockpitPitch = aspect < 0.85 ? -0.055 : -0.05;
      const pitchLook = baseCockpitPitch - car.pitch * 0.04 + this.vehicleHeadPitchOffset;
      desiredTarget = {
        x: desiredPos.x + lookFwd.x * 16,
        y: desiredPos.y + Math.sin(pitchLook) * 16,
        z: desiredPos.z + lookFwd.z * 16,
      };
      const speedRatio = clamp(Math.abs(car.speed) / 11.4, 0, 1);
      desiredFov = resolveModeVerticalFov('first_person', true, aspect, speedRatio);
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
      const followAlpha = 1 - Math.exp(-10 * safeDt);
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

    // Apply directional impulse camera shake + subtle roll kick + cockpit seatbelt jolt (FROZEN when paused: INV-SIM-01!)
    let shakeX = 0;
    let shakeY = 0;
    let shakeZ = 0;
    let rollOffset = 0;
    if (this.shakeTimer > 0 && !isSpeedPaused) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      this.shakeSimPhase += dt;
      const decay = this.shakeDuration > 0 ? this.shakeTimer / this.shakeDuration : 0;
      const env = decay * decay;
      const amp = this.shakeIntensity * env;
      const highOscX = Math.sin(simTime * 57.3 + this.shakeSimPhase * 22);
      const highOscY = Math.cos(simTime * 63.1 + this.shakeSimPhase * 19);
      const highOscZ = Math.sin(simTime * 49.7 + 1.1);

      // Initial directional impulse punch along impact normal + decaying chatter
      const punch = Math.sin(Math.min(1, this.shakeSimPhase / 0.045) * Math.PI) * amp * 0.34;
      shakeX = this.shakeDirX * punch + highOscX * amp * 0.22;
      shakeY = highOscY * amp * 0.18;
      shakeZ = this.shakeDirZ * punch + highOscZ * amp * 0.22;

      // Lateral roll kick relative to ACTUAL active camera view heading (cockpit uses car.heading!)
      const shakeBasisHeading =
        inCar && mode === 'first_person'
          ? wrapAngleRad(car.heading + this.vehicleHeadYawOffset)
          : inCar && mode === 'third_person'
            ? this.chaseYaw
            : this.getMovementHeading(inCar);
      const fwd = coreHeadingToForwardXZ(shakeBasisHeading);
      const right = coreHeadingToRightXZ(shakeBasisHeading);
      const latDot = this.shakeDirX * right.x + this.shakeDirZ * right.z;
      const fwdDot = this.shakeDirX * fwd.x + this.shakeDirZ * fwd.z;
      const latSign = Math.abs(latDot) > 0.08 ? latDot : highOscX * 0.4;
      rollOffset = latSign * this.shakeRollAmp * env;

      // Seatbelt-damped forward head jolt inside 1P cockpit
      if (this.shakeJoltAmp > 0 && inCar && mode === 'first_person') {
        const joltEnv = Math.sin(Math.min(1, this.shakeSimPhase / 0.08) * Math.PI * 0.5) * env;
        const joltPush = (Math.abs(fwdDot) > 0.15 ? -fwdDot : 0.7) * this.shakeJoltAmp * joltEnv;
        shakeX += fwd.x * joltPush;
        shakeZ += fwd.z * joltPush;
        shakeY -= Math.abs(joltPush) * 0.35;
      }

      if (this.shakeTimer === 0) {
        this.shakeIntensity = 0;
        this.shakeRollAmp = 0;
        this.shakeJoltAmp = 0;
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
      rollOffset,
      mode,
      lookHeading: this.getMovementHeading(inCar),
    };
  }
}
