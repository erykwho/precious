import { TileCoord, TileKind, isDrivableRoadTile, tileKey } from '../world/types.js';
import { BinaryMinHeap, numericCoordKey } from './minHeap.js';

export const CAR_DRIVE_TILES_PER_REAL_SECOND = 9.5;

const CARDINAL_DIRS: ReadonlyArray<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

interface CarNode {
  tx: number;
  ty: number;
  key: number;
  g: number;
  f: number;
  parent: CarNode | null;
}

function manhattan(ax: number, ay: number, bx: number, by: number): number {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

function toNumericBlockedSet(blockedTiles: ReadonlySet<string>): Set<number> {
  const numeric = new Set<number>();
  for (const key of blockedTiles) {
    const comma = key.indexOf(',');
    if (comma === -1) {
      continue;
    }
    const tx = Number(key.slice(0, comma));
    const ty = Number(key.slice(comma + 1));
    if (Number.isInteger(tx) && Number.isInteger(ty)) {
      numeric.add(numericCoordKey(tx, ty));
    }
  }
  return numeric;
}

/**
 * Finds the closest collision-free road or bridge tile within `maxRadius` of (tx, ty).
 */
export function findNearestRoadTile(
  getTile: (x: number, y: number) => TileKind,
  blockedTiles: ReadonlySet<string>,
  tx: number,
  ty: number,
  maxRadius = 6,
): TileCoord | null {
  if (isDrivableRoadTile(getTile(tx, ty)) && !blockedTiles.has(tileKey(tx, ty))) {
    return { tx, ty };
  }

  let best: TileCoord | null = null;
  let bestDist = Infinity;

  for (let r = 1; r <= maxRadius; r += 1) {
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) {
          continue;
        }
        const cx = tx + dx;
        const cy = ty + dy;
        if (isDrivableRoadTile(getTile(cx, cy)) && !blockedTiles.has(tileKey(cx, cy))) {
          const d = Math.hypot(dx, dy);
          if (d < bestDist) {
            bestDist = d;
            best = { tx: cx, ty: cy };
          }
        }
      }
    }
    if (best) {
      return best;
    }
  }

  return null;
}

/**
 * Collision-avoiding A* pathfinder for driving on wide 4-tile roads and bridges.
 * - Strictly stays on `'road'` and `'bridge'` tiles (never collides with buildings, water, walls, or sidewalks).
 * - Avoids `blockedTiles` (pedestrian NPCs or parked vehicles currently on the road).
 * - Prefers center-of-road tiles with full 4-neighbor road clearance over road edges.
 */
export function findCarPath(
  getTile: (x: number, y: number) => TileKind,
  blockedTiles: ReadonlySet<string>,
  start: TileCoord,
  goal: TileCoord,
  maxExpanded = 16000,
): TileCoord[] {
  if (start.tx === goal.tx && start.ty === goal.ty) {
    return [];
  }

  const resolvedStart = isDrivableRoadTile(getTile(start.tx, start.ty))
    ? start
    : findNearestRoadTile(getTile, blockedTiles, start.tx, start.ty, 32);
  if (!resolvedStart) {
    return [];
  }

  const resolvedGoal = findNearestRoadTile(getTile, blockedTiles, goal.tx, goal.ty, 24);
  if (!resolvedGoal) {
    return [];
  }
  if (resolvedGoal.tx === resolvedStart.tx && resolvedGoal.ty === resolvedStart.ty) {
    return [];
  }

  const blockedNumeric = toNumericBlockedSet(blockedTiles);
  const startKey = numericCoordKey(resolvedStart.tx, resolvedStart.ty);

  const open = new BinaryMinHeap<CarNode>();
  open.push({
    tx: resolvedStart.tx,
    ty: resolvedStart.ty,
    key: startKey,
    g: 0,
    f: manhattan(resolvedStart.tx, resolvedStart.ty, resolvedGoal.tx, resolvedGoal.ty),
    parent: null,
  });
  const gScore = new Map<number, number>([[startKey, 0]]);
  const closed = new Set<number>();
  let expanded = 0;

  while (open.size > 0 && expanded < maxExpanded) {
    const current = open.pop()!;
    if (closed.has(current.key)) {
      continue;
    }
    closed.add(current.key);
    expanded += 1;

    if (current.tx === resolvedGoal.tx && current.ty === resolvedGoal.ty) {
      const result: TileCoord[] = [];
      let cursor: CarNode | null = current;
      while (cursor && cursor.parent) {
        result.push({ tx: cursor.tx, ty: cursor.ty });
        cursor = cursor.parent;
      }
      result.reverse();
      return result;
    }

    for (const [dx, dy] of CARDINAL_DIRS) {
      const nx = current.tx + dx;
      const ny = current.ty + dy;
      const nKey = numericCoordKey(nx, ny);
      if (closed.has(nKey)) {
        continue;
      }
      if (!isDrivableRoadTile(getTile(nx, ny))) {
        continue;
      }
      if (blockedNumeric.has(nKey)) {
        continue;
      }

      // Slight curb-avoidance penalty if adjacent to non-road so the car naturally keeps clearance
      let curbPenalty = 0;
      for (const [cx, cy] of CARDINAL_DIRS) {
        if (!isDrivableRoadTile(getTile(nx + cx, ny + cy))) {
          curbPenalty = 0.3;
          break;
        }
      }

      const tentativeG = current.g + 1 + curbPenalty;
      const existingG = gScore.get(nKey);
      if (existingG !== undefined && tentativeG >= existingG) {
        continue;
      }

      gScore.set(nKey, tentativeG);
      open.push({
        tx: nx,
        ty: ny,
        key: nKey,
        g: tentativeG,
        f: tentativeG + manhattan(nx, ny, resolvedGoal.tx, resolvedGoal.ty),
        parent: current,
      });
    }
  }

  return [];
}
