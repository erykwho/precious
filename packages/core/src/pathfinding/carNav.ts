import { TileCoord, TileKind, tileKey } from '../world/types.js';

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
  g: number;
  f: number;
  parent: CarNode | null;
}

function manhattan(ax: number, ay: number, bx: number, by: number): number {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

/**
 * Finds the closest collision-free road tile within `maxRadius` of (tx, ty).
 */
export function findNearestRoadTile(
  getTile: (x: number, y: number) => TileKind,
  blockedTiles: ReadonlySet<string>,
  tx: number,
  ty: number,
  maxRadius = 6,
): TileCoord | null {
  if (getTile(tx, ty) === 'road' && !blockedTiles.has(tileKey(tx, ty))) {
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
        if (getTile(cx, cy) === 'road' && !blockedTiles.has(tileKey(cx, cy))) {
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
 * Collision-avoiding A* pathfinder for driving on wide 4-tile roads.
 * - Strictly stays on `'road'` tiles (never collides with buildings, walls, or sidewalks).
 * - Avoids `blockedTiles` (pedestrian NPCs currently on the road).
 * - Prefers center-of-road tiles with full 4-neighbor road clearance over road edges.
 */
export function findCarPath(
  getTile: (x: number, y: number) => TileKind,
  blockedTiles: ReadonlySet<string>,
  start: TileCoord,
  goal: TileCoord,
  maxExpanded = 4500,
): TileCoord[] {
  if (start.tx === goal.tx && start.ty === goal.ty) {
    return [];
  }

  const resolvedStart =
    getTile(start.tx, start.ty) === 'road'
      ? start
      : findNearestRoadTile(getTile, blockedTiles, start.tx, start.ty, 32);
  if (!resolvedStart) {
    return [];
  }

  const resolvedGoal = findNearestRoadTile(getTile, blockedTiles, goal.tx, goal.ty, 6);
  if (!resolvedGoal) {
    return [];
  }
  if (resolvedGoal.tx === resolvedStart.tx && resolvedGoal.ty === resolvedStart.ty) {
    return [];
  }

  const open: CarNode[] = [
    {
      tx: resolvedStart.tx,
      ty: resolvedStart.ty,
      g: 0,
      f: manhattan(resolvedStart.tx, resolvedStart.ty, resolvedGoal.tx, resolvedGoal.ty),
      parent: null,
    },
  ];
  const gScore = new Map<string, number>([[tileKey(resolvedStart.tx, resolvedStart.ty), 0]]);
  const closed = new Set<string>();
  let expanded = 0;

  while (open.length > 0 && expanded < maxExpanded) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i += 1) {
      if (open[i]!.f < open[bestIdx]!.f) {
        bestIdx = i;
      }
    }

    const current = open.splice(bestIdx, 1)[0]!;
    const currentKey = tileKey(current.tx, current.ty);
    if (closed.has(currentKey)) {
      continue;
    }
    closed.add(currentKey);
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
      const nKey = tileKey(nx, ny);
      if (closed.has(nKey)) {
        continue;
      }
      if (getTile(nx, ny) !== 'road') {
        continue;
      }
      if (blockedTiles.has(nKey)) {
        continue;
      }

      // Slight curb-avoidance penalty if adjacent to non-road so the car naturally keeps clearance
      let curbPenalty = 0;
      for (const [cx, cy] of CARDINAL_DIRS) {
        if (getTile(nx + cx, ny + cy) !== 'road') {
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
        g: tentativeG,
        f: tentativeG + manhattan(nx, ny, resolvedGoal.tx, resolvedGoal.ty),
        parent: current,
      });
    }
  }

  return [];
}
