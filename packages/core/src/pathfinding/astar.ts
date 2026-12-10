import { TileCoord } from '../world/types.js';

const CARDINAL_DIRS: ReadonlyArray<TileCoord> = [
  { tx: 1, ty: 0 },
  { tx: -1, ty: 0 },
  { tx: 0, ty: 1 },
  { tx: 0, ty: -1 },
];

export type CanStepFn = (fromTx: number, fromTy: number, toTx: number, toTy: number) => boolean;

function coordKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

function manhattan(a: TileCoord, b: TileCoord): number {
  return Math.abs(a.tx - b.tx) + Math.abs(a.ty - b.ty);
}

/**
 * Bounded 4-directional edge-aware A* pathfinder on the infinite tile grid.
 * Returns a path of tiles EXCLUDING start and INCLUDING goal, or [] if unreachable.
 */
export function findPath(
  canStep: CanStepFn,
  start: TileCoord,
  goal: TileCoord,
  maxExpanded = 500,
): TileCoord[] {
  if (start.tx === goal.tx && start.ty === goal.ty) {
    return [];
  }

  const startKey = coordKey(start.tx, start.ty);
  const goalKey = coordKey(goal.tx, goal.ty);

  const open: Array<{ coord: TileCoord; key: string; f: number; g: number }> = [
    { coord: start, key: startKey, f: manhattan(start, goal), g: 0 },
  ];
  const gScore = new Map<string, number>([[startKey, 0]]);
  const cameFrom = new Map<string, TileCoord>();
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
    if (current.key === goalKey) {
      const path: TileCoord[] = [];
      let trace: TileCoord | undefined = current.coord;
      while (trace && !(trace.tx === start.tx && trace.ty === start.ty)) {
        path.push(trace);
        trace = cameFrom.get(coordKey(trace.tx, trace.ty));
      }
      path.reverse();
      return path;
    }

    if (closed.has(current.key)) {
      continue;
    }
    closed.add(current.key);
    expanded += 1;

    for (const dir of CARDINAL_DIRS) {
      const nx = current.coord.tx + dir.tx;
      const ny = current.coord.ty + dir.ty;
      const nKey = coordKey(nx, ny);
      if (closed.has(nKey) || !canStep(current.coord.tx, current.coord.ty, nx, ny)) {
        continue;
      }

      const tentativeG = current.g + 1;
      const prevG = gScore.get(nKey);
      if (prevG === undefined || tentativeG < prevG) {
        cameFrom.set(nKey, current.coord);
        gScore.set(nKey, tentativeG);
        const f = tentativeG + manhattan({ tx: nx, ty: ny }, goal);
        open.push({ coord: { tx: nx, ty: ny }, key: nKey, f, g: tentativeG });
      }
    }
  }

  return [];
}

/**
 * Finds the shortest path from start to any walkable tile cardinally adjacent to target
 * (and not separated from target by a blocking wall, when canInteractThrough is provided).
 */
export function findPathToAdjacent(
  canStep: CanStepFn,
  isWalkable: (tx: number, ty: number) => boolean,
  start: TileCoord,
  target: TileCoord,
  canReachTargetFrom?: (adjTx: number, adjTy: number) => boolean,
  maxExpanded = 500,
): { alreadyAdjacent: boolean; path: TileCoord[] } {
  const isValidAdjacency = (tx: number, ty: number) =>
    manhattan({ tx, ty }, target) === 1 && (canReachTargetFrom ? canReachTargetFrom(tx, ty) : true);

  if (isValidAdjacency(start.tx, start.ty)) {
    return { alreadyAdjacent: true, path: [] };
  }

  const candidates: TileCoord[] = [];
  for (const dir of CARDINAL_DIRS) {
    const nx = target.tx + dir.tx;
    const ny = target.ty + dir.ty;
    if (isWalkable(nx, ny) && (!canReachTargetFrom || canReachTargetFrom(nx, ny))) {
      candidates.push({ tx: nx, ty: ny });
    }
  }

  candidates.sort((a, b) => manhattan(start, a) - manhattan(start, b));

  let bestPath: TileCoord[] | null = null;
  for (const candidate of candidates) {
    const path = findPath(canStep, start, candidate, maxExpanded);
    if (path.length > 0 && (bestPath === null || path.length < bestPath.length)) {
      bestPath = path;
    }
  }

  return { alreadyAdjacent: false, path: bestPath ?? [] };
}

/**
 * Checks whether a straight continuous line from (startX, startY) to (endX, endY)
 * stays strictly within walkable tiles and never crosses a blocking wall/door/corner.
 */
export function hasClearWalkableLine(
  canStep: CanStepFn,
  isWalkable: (tx: number, ty: number) => boolean,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): boolean {
  const endTx = Math.round(endX);
  const endTy = Math.round(endY);
  if (!isWalkable(endTx, endTy)) {
    return false;
  }

  const dist = Math.hypot(endX - startX, endY - startY);
  if (dist < 0.001) {
    return true;
  }

  const steps = Math.max(2, Math.ceil(dist / 0.15));
  let prevTx = Math.round(startX);
  let prevTy = Math.round(startY);

  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const sx = startX + (endX - startX) * t;
    const sy = startY + (endY - startY) * t;
    const currTx = Math.round(sx);
    const currTy = Math.round(sy);

    if (currTx === prevTx && currTy === prevTy) {
      continue;
    }

    const dx = currTx - prevTx;
    const dy = currTy - prevTy;

    if (Math.abs(dx) + Math.abs(dy) === 1) {
      if (!canStep(prevTx, prevTy, currTx, currTy)) {
        return false;
      }
    } else if (Math.abs(dx) === 1 && Math.abs(dy) === 1) {
      // Prevent diagonal corner-cutting through walls or unwalkable obstacles
      const viaX = canStep(prevTx, prevTy, currTx, prevTy) && canStep(currTx, prevTy, currTx, currTy);
      const viaY = canStep(prevTx, prevTy, prevTx, currTy) && canStep(prevTx, currTy, currTx, currTy);
      if (!viaX || !viaY) {
        return false;
      }
    } else {
      if (!isWalkable(currTx, currTy)) {
        return false;
      }
    }

    prevTx = currTx;
    prevTy = currTy;
  }

  return true;
}

/**
 * Smooths a grid A* path using greedy line-of-sight string-pulling and optionally
 * lands on the exact continuous sub-tile point `exactGoal`.
 */
export function smoothPath(
  canStep: CanStepFn,
  isWalkable: (tx: number, ty: number) => boolean,
  startX: number,
  startY: number,
  rawPath: ReadonlyArray<TileCoord>,
  exactGoal?: TileCoord,
): TileCoord[] {
  if (
    exactGoal &&
    hasClearWalkableLine(canStep, isWalkable, startX, startY, exactGoal.tx, exactGoal.ty)
  ) {
    return [{ tx: exactGoal.tx, ty: exactGoal.ty }];
  }

  if (rawPath.length === 0) {
    return [];
  }

  const waypoints: TileCoord[] = rawPath.map((p) => ({ tx: p.tx, ty: p.ty }));
  if (exactGoal) {
    waypoints[waypoints.length - 1] = { tx: exactGoal.tx, ty: exactGoal.ty };
  }

  const smoothed: TileCoord[] = [];
  let anchorX = startX;
  let anchorY = startY;
  let idx = 0;

  while (idx < waypoints.length) {
    let furthest = idx;
    for (let j = waypoints.length - 1; j > idx; j -= 1) {
      const cand = waypoints[j]!;
      if (hasClearWalkableLine(canStep, isWalkable, anchorX, anchorY, cand.tx, cand.ty)) {
        furthest = j;
        break;
      }
    }
    const chosen = waypoints[furthest]!;
    smoothed.push(chosen);
    anchorX = chosen.tx;
    anchorY = chosen.ty;
    idx = furthest + 1;
  }

  return smoothed;
}
