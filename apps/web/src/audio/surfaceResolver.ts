import {
  CHUNK_SIZE,
  FIXED_RIVER_SPLINES,
  type Chunk,
  type GameSnapshot,
  type TileKind,
} from '@precious/core';
import type { FootstepSurface, ResolvedSurfaceContext } from './types';

/**
 * Maps a tile kind to a footstep surface profile.
 * Keeps 100% backwards compatibility with existing 2-argument callers (`'forest' -> 'grass'`).
 * When `isHighwayShoulder` is true outdoors on grass/sidewalk next to a rural road, returns `'gravel'`.
 */
export function resolveFootstepSurface(
  tileKind?: TileKind | null,
  isIndoors = false,
  isHighwayShoulder = false,
): FootstepSurface {
  if (isHighwayShoulder && !isIndoors && (tileKind === 'grass' || tileKind === 'sidewalk')) {
    return 'gravel';
  }
  switch (tileKind) {
    case 'road':
    case 'bridge':
      return 'asphalt';
    case 'sidewalk':
    case 'floor_concrete':
      return 'concrete';
    case 'grass':
    case 'park':
    case 'forest':
      return 'grass';
    case 'floor_wood':
    case 'floor_parquet':
      return 'wood';
    case 'floor_tile':
    case 'floor_checkered':
      return 'tile';
    case 'floor_carpet':
      return 'carpet';
    default:
      return isIndoors ? 'wood' : 'concrete';
  }
}

export function distancePointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq <= 1e-8) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLenSq));
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
}

function lookupTileInChunks(
  chunks: ReadonlyArray<Chunk> | undefined,
  tx: number,
  ty: number,
): TileKind | null {
  if (!chunks || chunks.length === 0) return null;
  const cx = Math.floor(tx / CHUNK_SIZE);
  const cy = Math.floor(ty / CHUNK_SIZE);
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i]!;
    if (chunk.cx === cx && chunk.cy === cy) {
      const lx = tx - cx * CHUNK_SIZE;
      const ly = ty - cy * CHUNK_SIZE;
      if (lx < 0 || ly < 0 || lx >= CHUNK_SIZE || ly >= CHUNK_SIZE) return null;
      return chunk.tiles[ly * CHUNK_SIZE + lx] ?? null;
    }
  }
  return null;
}

function findNearestRiverDistTiles(px: number, py: number): number {
  let minDist = Number.POSITIVE_INFINITY;
  for (let s = 0; s < FIXED_RIVER_SPLINES.length; s += 1) {
    const spline = FIXED_RIVER_SPLINES[s]!;
    const pts = spline.points;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const centerDist = distancePointToSegment(px, py, a.x, a.y, b.x, b.y);
      const bankDist = Math.max(0, centerDist - spline.halfWidth);
      if (bankDist < minDist) {
        minDist = bankDist;
      }
    }
  }
  return minDist;
}

/**
 * Resolves rich surface & spatial proximity metrics (highway gravel shoulder, puddle splash,
 * nearest river/fountain/pond water source, nearest broken fire hydrant) with zero core edits.
 */
export function resolveAcousticSurfaceContext(
  snapshot: GameSnapshot,
  visibleChunks: ReadonlyArray<Chunk> | undefined,
  surfaceTile: TileKind | null | undefined,
  wetness: number,
): ResolvedSurfaceContext {
  const isIndoors = snapshot.player.currentBuildingId !== null;
  const isRaining = snapshot.weather.kind === 'rain' || snapshot.weather.kind === 'storm';
  const px = snapshot.player.x;
  const py = snapshot.player.y;
  const ptx = snapshot.player.tileX;
  const pty = snapshot.player.tileY;

  let isHighwayShoulder = false;
  if (
    !isIndoors &&
    snapshot.currentContainingCityId === null &&
    (surfaceTile === 'grass' || surfaceTile === 'sidewalk') &&
    visibleChunks &&
    visibleChunks.length > 0
  ) {
    const neighbors = [
      lookupTileInChunks(visibleChunks, ptx + 1, pty),
      lookupTileInChunks(visibleChunks, ptx - 1, pty),
      lookupTileInChunks(visibleChunks, ptx, pty + 1),
      lookupTileInChunks(visibleChunks, ptx, pty - 1),
    ];
    isHighwayShoulder = neighbors.some((t) => t === 'road' || t === 'bridge');
  }

  let isNearPuddle =
    !isIndoors &&
    isRaining &&
    (surfaceTile === 'road' || surfaceTile === 'sidewalk' || surfaceTile === 'bridge');

  let nearestWaterDistTiles = findNearestRiverDistTiles(px, py);

  if (visibleChunks && visibleChunks.length > 0) {
    for (let i = 0; i < visibleChunks.length; i += 1) {
      const chunk = visibleChunks[i]!;
      const chunkMinTx = chunk.cx * CHUNK_SIZE;
      const chunkMinTy = chunk.cy * CHUNK_SIZE;
      // Fast reject chunks farther than our max audible range (20 tiles)
      if (
        px < chunkMinTx - 20 ||
        px > chunkMinTx + CHUNK_SIZE + 20 ||
        py < chunkMinTy - 20 ||
        py > chunkMinTy + CHUNK_SIZE + 20
      ) {
        continue;
      }

      if (!isNearPuddle && !isIndoors && (isRaining || wetness > 0.25)) {
        for (let d = 0; d < chunk.decals.length; d += 1) {
          const decal = chunk.decals[d]!;
          if (decal.kind === 'puddle' && Math.hypot(px - (decal.tx + 0.5), py - (decal.ty + 0.5)) <= 0.9) {
            isNearPuddle = true;
            break;
          }
        }
      }

      for (let p = 0; p < chunk.streetProps.length; p += 1) {
        const prop = chunk.streetProps[p]!;
        if (prop.kind === 'fountain' || prop.kind === 'pond') {
          const dist = Math.hypot(px - (prop.tx + 0.5), py - (prop.ty + 0.5));
          if (dist < nearestWaterDistTiles) nearestWaterDistTiles = dist;
        } else if (prop.kind === 'water_fountain') {
          const dist = Math.hypot(px - (prop.tx + 0.5), py - (prop.ty + 0.5)) + 5;
          if (dist < nearestWaterDistTiles) nearestWaterDistTiles = dist;
        }
      }
    }
  }

  let nearestHydrantDistTiles = Number.POSITIVE_INFINITY;
  for (let i = 0; i < snapshot.brokenProps.length; i += 1) {
    const bp = snapshot.brokenProps[i]!;
    if (bp.kind === 'fire_hydrant') {
      const dist = Math.hypot(px - (bp.tx + 0.5), py - (bp.ty + 0.5));
      if (dist < nearestHydrantDistTiles) nearestHydrantDistTiles = dist;
    }
  }

  const effectiveSurface = resolveFootstepSurface(surfaceTile, isIndoors, isHighwayShoulder);

  return {
    surface: effectiveSurface,
    isForest: surfaceTile === 'forest',
    isHighwayShoulder,
    isNearPuddle,
    nearestWaterDistTiles,
    nearestHydrantDistTiles,
  };
}
