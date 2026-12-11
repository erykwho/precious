import type { Graphics } from 'pixi.js';
import type { TileCoord } from '@precious/core';

export const TILE_W = 64;
export const TILE_H = 32;
export const HALF_TILE_W = TILE_W / 2;
export const HALF_TILE_H = TILE_H / 2;

/** Ground-plane pixels per 1 tile edge in unforeshortened top-down view (32 * sqrt(2) ≈ 45.254834). */
export const TILE_GROUND_SCALE = HALF_TILE_W * Math.SQRT2;

/** Default isometric camera angles reproducing exact 2:1 dimetric projection. */
export const DEFAULT_YAW = Math.PI / 4; // 45°
export const DEFAULT_PITCH = Math.PI / 6; // 30° (sin = 0.5)
export const COS_DEFAULT_PITCH = Math.cos(DEFAULT_PITCH); // sqrt(3) / 2 ≈ 0.8660254

/** Safe vertical tilt clamps: 18° low oblique to 90° pure top-down. */
export const MIN_PITCH = (18 * Math.PI) / 180;
export const MAX_PITCH = Math.PI / 2;

const TWO_PI = Math.PI * 2;

export interface Point2D {
  x: number;
  y: number;
}

export interface CameraProjection {
  readonly yaw: number; // normalized in [0, 2π)
  readonly pitch: number; // clamped in [MIN_PITCH, MAX_PITCH]
  readonly cosYaw: number;
  readonly sinYaw: number;
  readonly sinPitch: number;
  readonly cosPitch: number;
  readonly zScale: number; // cosPitch / COS_DEFAULT_PITCH
  readonly deltaYaw: number; // yaw - DEFAULT_YAW
}

/**
 * Normalizes any yaw angle into [0, 2π). Non-finite inputs fall back to DEFAULT_YAW.
 */
export function normalizeYaw(yaw: number): number {
  if (!Number.isFinite(yaw)) {
    return DEFAULT_YAW;
  }
  const wrapped = ((yaw % TWO_PI) + TWO_PI) % TWO_PI;
  return wrapped >= TWO_PI ? 0 : wrapped;
}

/**
 * Clamps vertical pitch into [MIN_PITCH, MAX_PITCH]. Non-finite inputs fall back to DEFAULT_PITCH.
 */
export function clampPitch(pitch: number): number {
  if (!Number.isFinite(pitch)) {
    return DEFAULT_PITCH;
  }
  if (pitch < MIN_PITCH) return MIN_PITCH;
  if (pitch > MAX_PITCH) return MAX_PITCH;
  return pitch;
}

/**
 * Shortest signed angular delta from `from` to `to` in [-π, π).
 */
export function shortestAngleDelta(from: number, to: number): number {
  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    return 0;
  }
  const diff = (((to - from + Math.PI) % TWO_PI) + TWO_PI) % TWO_PI - Math.PI;
  return diff === -Math.PI ? Math.PI : diff;
}

/**
 * Builds an immutable orthographic CameraProjection for any (yaw, pitch).
 */
export function createCameraProjection(
  yaw: number = DEFAULT_YAW,
  pitch: number = DEFAULT_PITCH,
): CameraProjection {
  const y = normalizeYaw(yaw);
  const p = clampPitch(pitch);
  const isTopDown = Math.abs(p - MAX_PITCH) < 1e-12;
  const sinPitch = isTopDown ? 1 : Math.sin(p);
  const cosPitch = isTopDown ? 0 : Math.cos(p);
  const zScale = cosPitch / COS_DEFAULT_PITCH;

  return {
    yaw: y,
    pitch: p,
    cosYaw: Math.cos(y),
    sinYaw: Math.sin(y),
    sinPitch,
    cosPitch,
    zScale,
    deltaYaw: y - DEFAULT_YAW,
  };
}

export const DEFAULT_PROJECTION: CameraProjection = createCameraProjection(
  DEFAULT_YAW,
  DEFAULT_PITCH,
);

/**
 * Projects tile coordinates (tx, ty) and vertical elevation zPx (in canonical 2:1 iso pixels)
 * to world-space pixels under the active camera projection.
 * At DEFAULT_PROJECTION, produces bit-for-bit identical values to legacy 2:1 isometric math.
 */
export function tileToWorld(
  tx: number,
  ty: number,
  zPx = 0,
  proj: CameraProjection = DEFAULT_PROJECTION,
): Point2D {
  if (proj === DEFAULT_PROJECTION) {
    return {
      x: (tx - ty) * HALF_TILE_W,
      y: (tx + ty) * HALF_TILE_H - zPx,
    };
  }
  const xRot = tx * proj.cosYaw - ty * proj.sinYaw;
  const yRot = tx * proj.sinYaw + ty * proj.cosYaw;
  return {
    x: TILE_GROUND_SCALE * xRot,
    y: TILE_GROUND_SCALE * proj.sinPitch * yRot - zPx * proj.zScale,
  };
}

/**
 * Projects a local tile-space delta (du, dv, dzPx) to world-space pixel offsets.
 */
export function projectTileDelta(
  du: number,
  dv: number,
  dzPx = 0,
  proj: CameraProjection = DEFAULT_PROJECTION,
): Point2D {
  return tileToWorld(du, dv, dzPx, proj);
}

/**
 * Inverse projection from ground-plane (z = 0) world-space pixels back to continuous tile coordinates.
 */
export function worldToTileFloat(
  wx: number,
  wy: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): Point2D {
  if (proj === DEFAULT_PROJECTION) {
    const u = wx / HALF_TILE_W;
    const v = wy / HALF_TILE_H;
    return {
      x: (u + v) / 2,
      y: (v - u) / 2,
    };
  }
  const a = wx / TILE_GROUND_SCALE;
  const b = wy / (TILE_GROUND_SCALE * proj.sinPitch);
  return {
    x: a * proj.cosYaw + b * proj.sinYaw,
    y: -a * proj.sinYaw + b * proj.cosYaw,
  };
}

/**
 * Inverse projection from ground-plane world-space pixels back to the nearest integer tile coordinate.
 */
export function worldToTile(
  wx: number,
  wy: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): TileCoord {
  const exact = worldToTileFloat(wx, wy, proj);
  return {
    tx: Math.round(exact.x),
    ty: Math.round(exact.y),
  };
}

/**
 * Converts a world-pixel pan delta (dx, dy) (already divided by camera zoom) into tile-space delta.
 */
export function screenDeltaToTileDelta(
  dx: number,
  dy: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): { dTx: number; dTy: number } {
  const delta = worldToTileFloat(dx, dy, proj);
  return { dTx: delta.x, dTy: delta.y };
}

/**
 * Generalized painter's depth key (larger = closer to camera = higher zIndex).
 * Normalized so that at DEFAULT_YAW, dGround === tx + ty.
 * Includes a tiny deterministic lateral tie-breaker to prevent Z-fighting at cardinal yaws.
 */
export function tileDepth(
  tx: number,
  ty: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
  bias = 0,
): number {
  const dGround = Math.SQRT2 * (tx * proj.sinYaw + ty * proj.cosYaw);
  const tieBreak = 1e-5 * (tx * proj.cosYaw - ty * proj.sinYaw);
  return dGround * 100 + bias + tieBreak;
}

/**
 * Tests whether a horizontal outward normal (nx, ny) faces toward the camera.
 */
export function isNormalFacingCamera(
  nx: number,
  ny: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
  eps = 0.001,
): boolean {
  return nx * proj.sinYaw + ny * proj.cosYaw > eps;
}

/**
 * Maps a 2D screen-space input vector (sx, sy) (e.g. WASD where W is (0, -1), D is (1, 0))
 * into a unit tile-space movement direction aligned with the current camera yaw.
 */
export function screenVectorToTileDirection(
  sx: number,
  sy: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): { dx: number; dy: number } {
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) {
    return { dx: 0, dy: 0 };
  }
  const rawDx = sx * proj.cosYaw + sy * proj.sinYaw;
  const rawDy = -sx * proj.sinYaw + sy * proj.cosYaw;
  const len = Math.hypot(rawDx, rawDy);
  if (len < 1e-6) {
    return { dx: 0, dy: 0 };
  }
  return { dx: rawDx / len, dy: rawDy / len };
}

/**
 * Projects a world-tile delta (dx, dy) onto the 2D minimap radar plane rotated by camera yaw.
 * At DEFAULT_YAW (π/4), reproduces exact legacy ((dx - dy) * SQRT1_2, (dx + dy) * SQRT1_2).
 */
export function projectDeltaToMinimap(
  dx: number,
  dy: number,
  yaw: number = DEFAULT_YAW,
): Point2D {
  const y = normalizeYaw(yaw);
  const cosY = Math.cos(y);
  const sinY = Math.sin(y);
  return {
    x: dx * cosY - dy * sinY,
    y: dx * sinY + dy * cosY,
  };
}

// ---------------------------------------------------------------------------
// Two-Finger Multi-Touch Gesture Math (Pinch Zoom + Twist Yaw + Vertical Pitch)
// ---------------------------------------------------------------------------

export interface TwoFingerState {
  p0: Point2D;
  p1: Point2D;
}

export interface TwoFingerGestureMemory {
  twistEngaged: boolean;
  pitchEngaged: boolean;
  accumulatedTwist: number;
  accumulatedMidY: number;
  accumulatedDy0: number;
  accumulatedDy1: number;
  accumulatedDist: number;
  twistPendingSign: number;
}

export interface TwoFingerDeltaResult {
  zoomFactor: number;
  deltaYaw: number;
  deltaPitch: number;
  memory: TwoFingerGestureMemory;
}

export const TWO_FINGER_TWIST_DEADZONE_RAD = 0.07; // ~4°
export const TWO_FINGER_PITCH_DEADZONE_PX = 10;
export const TWO_FINGER_PITCH_SENSITIVITY = 0.006; // rad per px (~0.34°/px)

export function createTwoFingerMemory(): TwoFingerGestureMemory {
  return {
    twistEngaged: false,
    pitchEngaged: false,
    accumulatedTwist: 0,
    accumulatedMidY: 0,
    accumulatedDy0: 0,
    accumulatedDy1: 0,
    accumulatedDist: 0,
    twistPendingSign: 0,
  };
}

/**
 * Computes incremental pinch-zoom factor, twist yaw delta, and two-finger vertical pitch delta
 * with deadzones and cross-axis isolation so pure pinch-to-zoom never wobbles camera angles.
 */
export function computeTwoFingerDelta(
  prev: TwoFingerState,
  curr: TwoFingerState,
  memory: TwoFingerGestureMemory = createTwoFingerMemory(),
): TwoFingerDeltaResult {
  let twistEngaged = memory.twistEngaged;
  let pitchEngaged = memory.pitchEngaged;
  let accumulatedTwist = Number.isFinite(memory.accumulatedTwist) ? memory.accumulatedTwist : 0;
  let accumulatedMidY = Number.isFinite(memory.accumulatedMidY) ? memory.accumulatedMidY : 0;
  let accumulatedDy0 = Number.isFinite(memory.accumulatedDy0) ? memory.accumulatedDy0 : 0;
  let accumulatedDy1 = Number.isFinite(memory.accumulatedDy1) ? memory.accumulatedDy1 : 0;
  let accumulatedDist = Number.isFinite(memory.accumulatedDist) ? memory.accumulatedDist : 0;
  let twistPendingSign =
    memory.twistPendingSign === 1 ? 1 : memory.twistPendingSign === -1 ? -1 : 0;

  if (
    !Number.isFinite(prev.p0.x) ||
    !Number.isFinite(prev.p0.y) ||
    !Number.isFinite(prev.p1.x) ||
    !Number.isFinite(prev.p1.y) ||
    !Number.isFinite(curr.p0.x) ||
    !Number.isFinite(curr.p0.y) ||
    !Number.isFinite(curr.p1.x) ||
    !Number.isFinite(curr.p1.y)
  ) {
    return {
      zoomFactor: 1,
      deltaYaw: 0,
      deltaPitch: 0,
      memory: {
        twistEngaged,
        pitchEngaged,
        accumulatedTwist,
        accumulatedMidY,
        accumulatedDy0,
        accumulatedDy1,
        accumulatedDist,
        twistPendingSign,
      },
    };
  }

  const prevDx = prev.p1.x - prev.p0.x;
  const prevDy = prev.p1.y - prev.p0.y;
  const currDx = curr.p1.x - curr.p0.x;
  const currDy = curr.p1.y - curr.p0.y;

  const prevDist = Math.hypot(prevDx, prevDy);
  const currDist = Math.hypot(currDx, currDy);

  let zoomFactor = 1;
  if (
    Number.isFinite(prevDist) &&
    Number.isFinite(currDist) &&
    prevDist > 1e-3 &&
    currDist > 1e-3
  ) {
    zoomFactor = currDist / prevDist;
  }

  const prevAngle = Math.atan2(prevDy, prevDx);
  const currAngle = Math.atan2(currDy, currDx);
  const rawTwist =
    prevDist > 8 && currDist > 8 ? shortestAngleDelta(prevAngle, currAngle) : 0;

  const dx0 = curr.p0.x - prev.p0.x;
  const dx1 = curr.p1.x - prev.p1.x;
  const dy0 = curr.p0.y - prev.p0.y;
  const dy1 = curr.p1.y - prev.p1.y;
  const dMidY = (dy0 + dy1) * 0.5;
  const dDist = currDist - prevDist;

  let deltaYaw = 0;

  if (twistEngaged) {
    deltaYaw = rawTwist;
  } else {
    accumulatedTwist += rawTwist;
    const absAccTwist = Math.abs(accumulatedTwist);
    if (absAccTwist >= TWO_FINGER_TWIST_DEADZONE_RAD) {
      const sign = accumulatedTwist > 0 ? 1 : -1;
      const bothMoved = (dx0 !== 0 || dy0 !== 0) && (dx1 !== 0 || dy1 !== 0);
      const opposingSimultaneous = bothMoved && dx0 * dx1 <= 0 && dy0 * dy1 <= 0;
      const sustainedTwist = twistPendingSign === sign;
      const largeInstantTwist = bothMoved && absAccTwist >= TWO_FINGER_TWIST_DEADZONE_RAD * 3;
      if (opposingSimultaneous || sustainedTwist || largeInstantTwist) {
        twistEngaged = true;
        twistPendingSign = 0;
        deltaYaw = accumulatedTwist - sign * TWO_FINGER_TWIST_DEADZONE_RAD;
      } else {
        twistPendingSign = sign;
      }
    } else {
      twistPendingSign = 0;
    }
  }

  let deltaPitch = 0;

  if (pitchEngaged) {
    // Once latched, emit midpoint vertical delta directly (mirroring twistEngaged) so
    // diagonal/vertical interleaved single-pointer moves never stall on per-half-step |dDist|.
    deltaPitch = dMidY * TWO_FINGER_PITCH_SENSITIVITY;
  } else {
    // Accumulate per-finger displacements so interleaved single-pointer PointerEvent streams
    // (where each pointermove updates only one finger) engage pitch smoothly while keeping
    // anchored-finger twists and asymmetric vertical pinches strictly blocked.
    accumulatedDy0 += dy0;
    accumulatedDy1 += dy1;
    accumulatedDist += dDist;
    accumulatedMidY += dMidY;

    const accAbsDy0 = Math.abs(accumulatedDy0);
    const accAbsDy1 = Math.abs(accumulatedDy1);
    const accumulatedParallelVertical =
      accumulatedDy0 * accumulatedDy1 > 0 &&
      Math.min(accAbsDy0, accAbsDy1) >= Math.max(accAbsDy0, accAbsDy1) * 0.35 &&
      Math.abs(accumulatedMidY) >= Math.abs(accumulatedDist) * 0.75;

    if (
      accumulatedParallelVertical &&
      Math.abs(accumulatedMidY) >= TWO_FINGER_PITCH_DEADZONE_PX
    ) {
      pitchEngaged = true;
      const sign = accumulatedMidY > 0 ? 1 : -1;
      const excessPx = Math.abs(accumulatedMidY) - TWO_FINGER_PITCH_DEADZONE_PX;
      const clampedExcessPx = Math.min(excessPx, Math.abs(dMidY));
      deltaPitch = sign * clampedExcessPx * TWO_FINGER_PITCH_SENSITIVITY;
    } else if (
      (Math.abs(accumulatedDist) > 12 &&
        Math.abs(accumulatedMidY) < Math.abs(accumulatedDist) * 0.4) ||
      (accumulatedDy0 * accumulatedDy1 < 0 &&
        Math.abs(accumulatedDy0 - accumulatedDy1) > 12 &&
        Math.abs(accumulatedMidY) < Math.abs(accumulatedDy0 - accumulatedDy1) * 0.4)
    ) {
      // Clear opposing-twist / pinch accumulation so transitioning smoothly from a twist or
      // pinch into a two-finger vertical drag engages pitch without deadlock or snap.
      accumulatedDy0 = 0;
      accumulatedDy1 = 0;
      accumulatedDist = 0;
      accumulatedMidY = 0;
    }
  }

  return {
    zoomFactor: Number.isFinite(zoomFactor) ? zoomFactor : 1,
    deltaYaw: Number.isFinite(deltaYaw) ? deltaYaw : 0,
    deltaPitch: Number.isFinite(deltaPitch) ? deltaPitch : 0,
    memory: {
      twistEngaged,
      pitchEngaged,
      accumulatedTwist: Number.isFinite(accumulatedTwist) ? accumulatedTwist : 0,
      accumulatedMidY: Number.isFinite(accumulatedMidY) ? accumulatedMidY : 0,
      accumulatedDy0: Number.isFinite(accumulatedDy0) ? accumulatedDy0 : 0,
      accumulatedDy1: Number.isFinite(accumulatedDy1) ? accumulatedDy1 : 0,
      accumulatedDist: Number.isFinite(accumulatedDist) ? accumulatedDist : 0,
      twistPendingSign,
    },
  };
}

// ---------------------------------------------------------------------------
// Shared 3D Geometry & Wall Affine Transform Helpers (M1 & M2)
// ---------------------------------------------------------------------------

function darkenHex(hex: number, factor: number): number {
  const r = Math.max(0, Math.min(255, Math.round(((hex >> 16) & 0xff) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((hex >> 8) & 0xff) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((hex & 0xff) * factor)));
  return (r << 16) | (g << 8) | b;
}

/**
 * Draws an arbitrary 3D quad in tile-local coordinates (u, v, zPx) relative to (originX, originY).
 */
export function drawQuad3D(
  g: Graphics,
  proj: CameraProjection,
  originX: number,
  originY: number,
  p0: readonly [number, number, number],
  p1: readonly [number, number, number],
  p2: readonly [number, number, number],
  p3: readonly [number, number, number],
  fillColor: number,
  alpha = 1,
): void {
  const q0 = projectTileDelta(p0[0], p0[1], p0[2], proj);
  const q1 = projectTileDelta(p1[0], p1[1], p1[2], proj);
  const q2 = projectTileDelta(p2[0], p2[1], p2[2], proj);
  const q3 = projectTileDelta(p3[0], p3[1], p3[2], proj);
  g.poly([
    originX + q0.x,
    originY + q0.y,
    originX + q1.x,
    originY + q1.y,
    originX + q2.x,
    originY + q2.y,
    originX + q3.x,
    originY + q3.y,
  ]).fill({ color: fillColor, alpha });
}

export interface Box3DColors {
  top: number;
  south: number;
  east: number;
  north?: number;
  west?: number;
}

/**
 * Draws an axis-aligned 3D prism in tile-local space [u0..u1] × [v0..v1] × [z0..z1]
 * with dot-product backface culling on all 4 vertical faces + world-anchored sun shading + top face.
 */
export function drawBox3D(
  g: Graphics,
  proj: CameraProjection,
  originX: number,
  originY: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  z0: number,
  z1: number,
  colors: Box3DColors,
  alpha = 1,
): void {
  const hasHeight = Math.abs(z1 - z0) * proj.zScale > 0.05;

  if (hasHeight) {
    // South face (v = v1, normal (0, +1))
    if (isNormalFacingCamera(0, 1, proj)) {
      drawQuad3D(
        g,
        proj,
        originX,
        originY,
        [u0, v1, z0],
        [u1, v1, z0],
        [u1, v1, z1],
        [u0, v1, z1],
        colors.south,
        alpha,
      );
    }
    // North face (v = v0, normal (0, -1))
    if (isNormalFacingCamera(0, -1, proj)) {
      const northColor = colors.north ?? darkenHex(colors.south, 0.84);
      drawQuad3D(
        g,
        proj,
        originX,
        originY,
        [u1, v0, z0],
        [u0, v0, z0],
        [u0, v0, z1],
        [u1, v0, z1],
        northColor,
        alpha,
      );
    }
    // East face (u = u1, normal (+1, 0))
    if (isNormalFacingCamera(1, 0, proj)) {
      drawQuad3D(
        g,
        proj,
        originX,
        originY,
        [u1, v0, z0],
        [u1, v1, z0],
        [u1, v1, z1],
        [u1, v0, z1],
        colors.east,
        alpha,
      );
    }
    // West face (u = u0, normal (-1, 0))
    if (isNormalFacingCamera(-1, 0, proj)) {
      const westColor = colors.west ?? darkenHex(colors.east, 0.92);
      drawQuad3D(
        g,
        proj,
        originX,
        originY,
        [u0, v1, z0],
        [u0, v0, z0],
        [u0, v0, z1],
        [u0, v1, z1],
        westColor,
        alpha,
      );
    }
  }

  // Top face (z = z1)
  drawQuad3D(
    g,
    proj,
    originX,
    originY,
    [u0, v0, z1],
    [u1, v0, z1],
    [u1, v1, z1],
    [u0, v1, z1],
    colors.top,
    alpha,
  );
}

export interface WallAffineTransform {
  readonly visible: boolean;
  readonly x: number;
  readonly y: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly skewY: number;
  /** Raw 2x3 affine entries (a, b, c=0, d, tx, ty) for matrix inspection/testing */
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly tx: number;
  readonly ty: number;
}

/**
 * Computes the exact zero-allocation PixiJS transform (position, scale, skewY) that maps
 * a flat rectangular wall texture of size (texW × texH) (with anchor (0, 0), bottom at y = texH,
 * top at y = 0) onto the projected vertical wall parallelogram between ground endpoints
 * (startTx, startTy) and (endTx, endTy) of canonical height `wallHeightPx`.
 *
 * Automatically orders projected endpoints left-to-right on screen (P0.x <= P1.x) to prevent
 * negative scale / horizontal mirroring, and returns `visible: false` cleanly when zScale ≈ 0
 * (pure top-down) or when the wall is completely edge-on.
 */
export function computeWallAffineTransform(
  startTx: number,
  startTy: number,
  endTx: number,
  endTy: number,
  wallHeightPx: number,
  texW: number,
  texH: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): WallAffineTransform {
  const hidden: WallAffineTransform = {
    visible: false,
    x: 0,
    y: 0,
    scaleX: 0,
    scaleY: 0,
    skewY: 0,
    a: 0,
    b: 0,
    c: 0,
    d: 0,
    tx: 0,
    ty: 0,
  };

  if (
    !Number.isFinite(startTx) ||
    !Number.isFinite(startTy) ||
    !Number.isFinite(endTx) ||
    !Number.isFinite(endTy) ||
    !Number.isFinite(wallHeightPx) ||
    !Number.isFinite(texW) ||
    !Number.isFinite(texH) ||
    !Number.isFinite(proj.zScale) ||
    !Number.isFinite(proj.cosYaw) ||
    !Number.isFinite(proj.sinYaw) ||
    !Number.isFinite(proj.sinPitch)
  ) {
    return hidden;
  }

  const hScreen = wallHeightPx * proj.zScale;
  if (!Number.isFinite(hScreen) || hScreen < 1e-3 || texW <= 0 || texH <= 0) {
    return hidden;
  }

  let p0 = tileToWorld(startTx, startTy, 0, proj);
  let p1 = tileToWorld(endTx, endTy, 0, proj);

  if (
    !Number.isFinite(p0.x) ||
    !Number.isFinite(p0.y) ||
    !Number.isFinite(p1.x) ||
    !Number.isFinite(p1.y)
  ) {
    return hidden;
  }

  // Order left-to-right on screen to avoid negative scale / horizontal mirroring
  if (p0.x > p1.x || (Math.abs(p0.x - p1.x) < 1e-6 && p0.y > p1.y)) {
    const tmp = p0;
    p0 = p1;
    p1 = tmp;
  }

  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const spanLen = Math.hypot(dx, dy);
  if (!Number.isFinite(spanLen) || spanLen < 1e-3) {
    return hidden;
  }

  const a = dx / texW;
  const b = dy / texW;
  const d = hScreen / texH;
  const tx = p0.x;
  const ty = p0.y - hScreen;
  const scaleX = spanLen / texW;
  const skewY = Math.atan2(b, a);

  if (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    !Number.isFinite(d) ||
    !Number.isFinite(tx) ||
    !Number.isFinite(ty) ||
    !Number.isFinite(scaleX) ||
    !Number.isFinite(skewY)
  ) {
    return hidden;
  }

  return {
    visible: true,
    x: tx,
    y: ty,
    scaleX,
    scaleY: d,
    skewY,
    a,
    b,
    c: 0,
    d,
    tx,
    ty,
  };
}
