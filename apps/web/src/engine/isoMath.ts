import type { TileCoord } from '@precious/core';

export const TILE_W = 64;
export const TILE_H = 32;
export const HALF_TILE_W = TILE_W / 2;
export const HALF_TILE_H = TILE_H / 2;

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Projects tile coordinates (tx, ty) to world-space pixel center of the isometric diamond.
 */
export function tileToWorld(tx: number, ty: number): Point2D {
  return {
    x: (tx - ty) * HALF_TILE_W,
    y: (tx + ty) * HALF_TILE_H,
  };
}

/**
 * Inverse projection from world-space pixels back to the exact diamond tile coordinate.
 */
export function worldToTile(wx: number, wy: number): TileCoord {
  const u = wx / HALF_TILE_W;
  const v = wy / HALF_TILE_H;
  return {
    tx: Math.round((u + v) / 2),
    ty: Math.round((v - u) / 2),
  };
}
