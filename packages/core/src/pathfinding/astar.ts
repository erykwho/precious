import { TileCoord } from '../world/types.js';

const CARDINAL_DIRS: ReadonlyArray<TileCoord> = [
  { tx: 1, ty: 0 },
  { tx: -1, ty: 0 },
  { tx: 0, ty: 1 },
  { tx: 0, ty: -1 },
];

function coordKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

function manhattan(a: TileCoord, b: TileCoord): number {
  return Math.abs(a.tx - b.tx) + Math.abs(a.ty - b.ty);
}

/**
 * Bounded 4-directional A* pathfinder on the infinite tile grid.
 * Returns a path of tiles EXCLUDING start and INCLUDING goal, or [] if unreachable.
 */
export function findPath(
  isWalkable: (tx: number, ty: number) => boolean,
  start: TileCoord,
  goal: TileCoord,
  maxExpanded = 450,
): TileCoord[] {
  if (start.tx === goal.tx && start.ty === goal.ty) {
    return [];
  }
  if (!isWalkable(goal.tx, goal.ty)) {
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
      if (closed.has(nKey) || !isWalkable(nx, ny)) {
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
 * Finds the shortest path from start to any walkable tile cardinally adjacent to target.
 * If start is already adjacent to target, returns { alreadyAdjacent: true, path: [] }.
 */
export function findPathToAdjacent(
  isWalkable: (tx: number, ty: number) => boolean,
  start: TileCoord,
  target: TileCoord,
  maxExpanded = 450,
): { alreadyAdjacent: boolean; path: TileCoord[] } {
  if (manhattan(start, target) <= 1) {
    return { alreadyAdjacent: true, path: [] };
  }

  const candidates: TileCoord[] = [];
  for (const dir of CARDINAL_DIRS) {
    const nx = target.tx + dir.tx;
    const ny = target.ty + dir.ty;
    if (isWalkable(nx, ny)) {
      candidates.push({ tx: nx, ty: ny });
    }
  }

  candidates.sort((a, b) => manhattan(start, a) - manhattan(start, b));

  let bestPath: TileCoord[] | null = null;
  for (const candidate of candidates) {
    const path = findPath(isWalkable, start, candidate, maxExpanded);
    if (path.length > 0 && (bestPath === null || path.length < bestPath.length)) {
      bestPath = path;
    }
  }

  return { alreadyAdjacent: false, path: bestPath ?? [] };
}
