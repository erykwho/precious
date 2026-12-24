/**
 * Shared 3D coordinate system for Precious's Three.js renderer.
 * 1 tile in @precious/core equals TILE_WORLD_SIZE meters in 3D space.
 * Core (tx, ty) maps to Three.js (x, z) with Y as elevation up.
 */
export const TILE_WORLD_SIZE = 2.0;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function tileToWorld3D(tx: number, ty: number, elevation = 0): Vec3 {
  return {
    x: tx * TILE_WORLD_SIZE,
    y: elevation,
    z: ty * TILE_WORLD_SIZE,
  };
}

export function world3DToTile(x: number, z: number): { tx: number; ty: number } {
  return {
    tx: x / TILE_WORLD_SIZE,
    ty: z / TILE_WORLD_SIZE,
  };
}

/**
 * Converts a core heading angle (0 = +x, PI/2 = +y) to a Three.js rotation.y
 * for meshes whose local forward axis is +X.
 */
export function coreHeadingToYaw3D(heading: number): number {
  return -heading;
}

/**
 * Returns the unit 3D forward vector on the XZ plane for a core heading angle.
 */
export function coreHeadingToForwardXZ(heading: number): { x: number; z: number } {
  return {
    x: Math.cos(heading),
    z: Math.sin(heading),
  };
}

/**
 * Returns the unit 3D right vector (facing + 90 deg CW on screen from top-down) on the XZ plane.
 */
export function coreHeadingToRightXZ(heading: number): { x: number; z: number } {
  return {
    x: -Math.sin(heading),
    z: Math.cos(heading),
  };
}

export function wrapAngleRad(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  const twoPi = Math.PI * 2;
  const w = ((((angle + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  return w <= -Math.PI ? Math.PI : w;
}

export function lerpAngleRad(from: number, to: number, alpha: number): number {
  const delta = wrapAngleRad(to - from);
  return wrapAngleRad(from + delta * alpha);
}

/**
 * Single source of truth for default isometric camera angles and pitch limits
 * shared between the Three.js camera controller, React state, compass, and minimap.
 */
export const ISO_DEFAULT_YAW = Math.PI / 4; // 45°
export const ISO_DEFAULT_PITCH = (35 * Math.PI) / 180; // 35°
export const ISO_MIN_PITCH = (20 * Math.PI) / 180; // 20°
export const ISO_MAX_PITCH = (80 * Math.PI) / 180; // 80°

const TWO_PI = Math.PI * 2;

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Normalizes any yaw angle into [0, 2π). Non-finite inputs fall back to ISO_DEFAULT_YAW.
 */
export function normalizeYaw(yaw: number): number {
  if (!Number.isFinite(yaw)) {
    return ISO_DEFAULT_YAW;
  }
  const wrapped = ((yaw % TWO_PI) + TWO_PI) % TWO_PI;
  return wrapped >= TWO_PI ? 0 : wrapped;
}

/**
 * Shortest signed angular delta from `from` to `to` in (-π, π].
 */
export function shortestAngleDelta(from: number, to: number): number {
  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    return 0;
  }
  const diff = (((to - from + Math.PI) % TWO_PI) + TWO_PI) % TWO_PI - Math.PI;
  return diff === -Math.PI ? Math.PI : diff;
}

/**
 * Projects a world-tile delta (dx, dy) onto the 2D minimap radar plane rotated by camera yaw.
 */
export function projectDeltaToMinimap(
  dx: number,
  dy: number,
  yaw: number = ISO_DEFAULT_YAW,
): Point2D {
  const y = normalizeYaw(yaw);
  const cosY = Math.cos(y);
  const sinY = Math.sin(y);
  return {
    x: dx * cosY - dy * sinY,
    y: dx * sinY + dy * cosY,
  };
}

/**
 * Fallback mapping from 2D screen input (sx = right, sy = down) to a unit core tile direction
 * aligned with the given isometric yaw (used only before ThreeWorldRenderer mounts).
 */
export function screenVectorToTileDirection(
  sx: number,
  sy: number,
  yaw: number = ISO_DEFAULT_YAW,
): { dx: number; dy: number } {
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) {
    return { dx: 0, dy: 0 };
  }
  const y = normalizeYaw(yaw);
  const cosY = Math.cos(y);
  const sinY = Math.sin(y);
  const rawDx = sx * cosY + sy * sinY;
  const rawDy = -sx * sinY + sy * cosY;
  const len = Math.hypot(rawDx, rawDy);
  if (len < 1e-6) {
    return { dx: 0, dy: 0 };
  }
  return { dx: rawDx / len, dy: rawDy / len };
}
