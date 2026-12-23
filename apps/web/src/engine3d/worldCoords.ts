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
