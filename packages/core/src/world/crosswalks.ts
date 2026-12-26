import {
  CityId,
  CityRegion,
  TileCoord,
  TileKind,
  TrafficLightAxis,
  WORLD_SIZE_TILES,
} from './types.js';

export interface CrosswalkSplinePoint {
  x: number;
  y: number;
}

export interface CrosswalkSplineInput {
  id: string;
  roadClass: 'highway' | 'urban';
  points: ReadonlyArray<CrosswalkSplinePoint>;
  halfWidth: number;
}

export interface CrosswalkIntersectionInput {
  x: number;
  y: number;
  splineIds: readonly string[];
  isUrban: boolean;
}

export interface CrosswalkZone {
  id: string;
  /** Continuous tile-space center X (matches paintCurvedRoad +0.5 offset and tileToWorld3D(centerX, centerY)). */
  centerX: number;
  /** Continuous tile-space center Y (matches paintCurvedRoad +0.5 offset and tileToWorld3D(centerX, centerY)). */
  centerY: number;
  /** Unit tangent along road centerline (tile space). */
  tangentX: number;
  tangentY: number;
  /** Unit normal perpendicular to road: (-tangentY, tangentX). */
  normalX: number;
  normalY: number;
  /** Width across the road along normal, in tiles (4.0 tiles = 8.0m). */
  widthTiles: number;
  /** Stripe length along road tangent, in tiles (1.2 tiles = 2.4m). */
  lengthTiles: number;
  /** 4-connected 'road' tiles forming a proven sidewalk-to-sidewalk crossing bridge (used by A* & decals). */
  tiles: Array<{ tx: number; ty: number }>;
  /** Signed tangent offset from crosswalk center to stop line in tiles (±1.175 = ±2.35m for intersection legs, 0 for mid-block). */
  stopLineOffsetTiles: number;
  /** Canonical intersection ID ('inter:<idx>') or mid-block ID ('midblock:<idx>'). */
  intersectionId: string;
  /** Traffic signal axis controlling vehicles crossing this crosswalk ('ew' | 'ns'), or null for mid-block crossings. */
  signalAxis: TrafficLightAxis | null;
  cityId: CityId;
  splineId: string;
  kind: 'intersection' | 'midblock';
  /** Walkable sidewalk/park curb tiles immediately bordering both sides of the crosswalk (consumed by F9 curb waiting). */
  curbTiles: Array<{ tx: number; ty: number }>;
}

export interface StopLine {
  id: string;
  crosswalkId: string;
  centerX: number;
  centerY: number;
  tangentX: number;
  tangentY: number;
  /** Unit vector pointing from stop-line toward the crosswalk / intersection (for approaching traffic). */
  approachDirX: number;
  approachDirY: number;
  normalX: number;
  normalY: number;
  widthTiles: number;
  tiles: Array<{ tx: number; ty: number }>;
  signalAxis: TrafficLightAxis | null;
  intersectionId: string;
  cityId: CityId;
}

export type CanonicalStopLine = StopLine;

interface SampledSplineNode {
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  s: number;
}

interface ResampledSpline {
  id: string;
  roadClass: 'highway' | 'urban';
  halfWidth: number;
  nodes: SampledSplineNode[];
  total: number;
}

interface MidBlockAnchor {
  splineId: string;
  x: number;
  y: number;
}

/**
 * Curated mid-block urban crossings along long city corridors (25-58 tiles between intersections)
 * so sidewalk-strict pedestrians never need excessive detours across main boulevards.
 */
const CURATED_MIDBLOCK_CROSSINGS: ReadonlyArray<MidBlockAnchor> = [
  // Vila Aurora
  { splineId: 'highway_north_aurora_porto', x: 32, y: 17 },
  { splineId: 'vila_aurora_loop', x: 30, y: 36 },
  { splineId: 'vila_aurora_south_ave', x: 38, y: 56 },
  // Porto Sol
  { splineId: 'highway_north_aurora_porto', x: 235, y: 37 },
  { splineId: 'highway_north_aurora_porto', x: 261, y: 35 },
  { splineId: 'porto_sol_north_ave', x: 252, y: 19 },
  { splineId: 'porto_sol_cross', x: 225, y: 51 },
  // Serra Verde
  { splineId: 'highway_west_aurora_serra', x: 137, y: 226 },
  { splineId: 'highway_east_porto_serra', x: 166, y: 229 },
  { splineId: 'serra_verde_cross', x: 149, y: 247 },
  { splineId: 'serra_verde_south_ave', x: 131, y: 260 },
  { splineId: 'serra_verde_south_ave', x: 162, y: 260 },
];

const CARDINALS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const INTERSECTION_LEG_OFFSETS: ReadonlyArray<number> = [3.8, 4.3, 4.8, 5.4, 6.0, 6.6, 7.2];
const MIDBLOCK_SCAN_DELTAS: ReadonlyArray<number> = [0, -1, 1, -2, 2, -3, 3, -4, 4];

export const CANONICAL_CROSSWALK_WIDTH_TILES = 4.0;
export const CANONICAL_CROSSWALK_LENGTH_TILES = 1.2;
export const CANONICAL_STOP_LINE_OFFSET_TILES = 1.175; // 2.35m in 3D

function getTileAt(tiles: ReadonlyArray<TileKind>, tx: number, ty: number): TileKind {
  if (tx < 0 || ty < 0 || tx >= WORLD_SIZE_TILES || ty >= WORLD_SIZE_TILES) {
    return 'grass';
  }
  return tiles[ty * WORLD_SIZE_TILES + tx] ?? 'grass';
}

function getContainingCityId(
  cities: ReadonlyArray<CityRegion>,
  tx: number,
  ty: number,
): CityId | null {
  for (let i = 0; i < cities.length; i += 1) {
    const c = cities[i]!;
    if (tx >= c.minTx && tx <= c.maxTx && ty >= c.minTy && ty <= c.maxTy) {
      return c.id;
    }
  }
  return null;
}

function sampleCatmullRom(
  points: ReadonlyArray<CrosswalkSplinePoint>,
  samplesPerSegment = 64,
): CrosswalkSplinePoint[] {
  const out: CrosswalkSplinePoint[] = [];
  if (points.length < 2) return out;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    const startS = i === 0 ? 0 : 1;
    for (let s = startS; s <= samplesPerSegment; s += 1) {
      const t = s / samplesPerSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push({ x, y });
    }
  }
  return out;
}

function resampleRoadSpline(spec: CrosswalkSplineInput, stepTiles = 0.5): ResampledSpline {
  const raw = sampleCatmullRom(spec.points, 64);
  const shifted = raw.map((p) => ({ x: p.x + 0.5, y: p.y + 0.5 }));
  if (shifted.length < 2) {
    return { id: spec.id, roadClass: spec.roadClass, halfWidth: spec.halfWidth, nodes: [], total: 0 };
  }

  const cumArc: number[] = [0];
  for (let i = 1; i < shifted.length; i += 1) {
    const a = shifted[i - 1]!;
    const b = shifted[i]!;
    cumArc.push(cumArc[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = cumArc[cumArc.length - 1]!;
  if (total < 0.2) {
    return { id: spec.id, roadClass: spec.roadClass, halfWidth: spec.halfWidth, nodes: [], total: 0 };
  }

  const count = Math.max(2, Math.ceil(total / stepTiles));
  const nodes: SampledSplineNode[] = [];
  let segIdx = 0;
  for (let i = 0; i <= count; i += 1) {
    const s = (i / count) * total;
    while (segIdx < cumArc.length - 2 && cumArc[segIdx + 1]! < s) {
      segIdx += 1;
    }
    const s0 = cumArc[segIdx]!;
    const s1 = cumArc[segIdx + 1]!;
    const t = s1 > s0 ? (s - s0) / (s1 - s0) : 0;
    const p0 = shifted[segIdx]!;
    const p1 = shifted[segIdx + 1]!;
    nodes.push({
      x: p0.x + (p1.x - p0.x) * t,
      y: p0.y + (p1.y - p0.y) * t,
      tx: 1,
      ty: 0,
      nx: 0,
      ny: 1,
      s,
    });
  }

  for (let i = 0; i < nodes.length; i += 1) {
    const prev = nodes[Math.max(0, i - 1)]!;
    const next = nodes[Math.min(nodes.length - 1, i + 1)]!;
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    nodes[i]!.tx = dx;
    nodes[i]!.ty = dy;
    nodes[i]!.nx = -dy;
    nodes[i]!.ny = dx;
  }

  return {
    id: spec.id,
    roadClass: spec.roadClass,
    halfWidth: spec.halfWidth,
    nodes,
    total,
  };
}

function sampleAtArcLength(sp: ResampledSpline, targetS: number): SampledSplineNode | null {
  const nodes = sp.nodes;
  if (nodes.length < 2 || sp.total <= 0) return null;
  const s = Math.max(0, Math.min(sp.total, targetS));
  const ratio = s / sp.total;
  const approxIdx = Math.min(nodes.length - 2, Math.max(0, Math.floor(ratio * (nodes.length - 1))));
  let idx = approxIdx;
  while (idx < nodes.length - 2 && nodes[idx + 1]!.s < s) idx += 1;
  while (idx > 0 && nodes[idx]!.s > s) idx -= 1;
  const a = nodes[idx]!;
  const b = nodes[idx + 1]!;
  const ds = b.s - a.s;
  const t = ds > 1e-6 ? (s - a.s) / ds : 0;
  let tx = a.tx + (b.tx - a.tx) * t;
  let ty = a.ty + (b.ty - a.ty) * t;
  const tLen = Math.hypot(tx, ty) || 1;
  tx /= tLen;
  ty /= tLen;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    tx,
    ty,
    nx: -ty,
    ny: tx,
    s,
  };
}

function coordIntKey(tx: number, ty: number): number {
  return ty * WORLD_SIZE_TILES + tx;
}

/**
 * Pure deterministic builder for the world's single source of truth of canonical crosswalk zones.
 * Consumed by both `@precious/core` (streetscape decals, A* pedestrian routing, curb waiting)
 * and `apps/web` (`roadRibbonBuilder3d.ts` 3D zebra stripes & `qaDiagnostics3d.ts` alignment check).
 */
export function buildCanonicalCrosswalks(
  tiles: ReadonlyArray<TileKind>,
  splines: ReadonlyArray<CrosswalkSplineInput>,
  intersections: ReadonlyArray<CrosswalkIntersectionInput>,
  cities: ReadonlyArray<CityRegion>,
): CrosswalkZone[] {
  const resampled = splines.map((spec) => resampleRoadSpline(spec, 0.5));
  const splineById = new Map<string, ResampledSpline>();
  for (const sp of resampled) {
    splineById.set(sp.id, sp);
  }

  const zones: CrosswalkZone[] = [];

  const tryBuildZone = (
    sp: ResampledSpline,
    p: SampledSplineNode,
    kind: 'intersection' | 'midblock',
    intersectionId: string,
    approachSign: 1 | -1 | 0,
  ): CrosswalkZone | null => {
    const rcx = Math.round(p.x);
    const rcy = Math.round(p.y);
    if (rcx < 2 || rcy < 2 || rcx >= WORLD_SIZE_TILES - 2 || rcy >= WORLD_SIZE_TILES - 2) {
      return null;
    }

    const cityId = getContainingCityId(cities, rcx, rcy);
    if (cityId === null) {
      return null;
    }

    // Zero bridge/water overlap in 5x5 neighborhood
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const tk = getTileAt(tiles, rcx + dx, rcy + dy);
        if (tk === 'bridge' || tk === 'water') {
          return null;
        }
      }
    }

    // Intersection center clearance (>= 3.0 tiles)
    for (let i = 0; i < intersections.length; i += 1) {
      const ip = intersections[i]!;
      if (Math.hypot(p.x - ip.x, p.y - ip.y) < 3.0) {
        return null;
      }
    }

    // Player spawn (6, 9) and car spawn (6, 12) clearance
    if (Math.hypot(p.x - 6, p.y - 12) < 3.2 || Math.hypot(p.x - 6, p.y - 9) < 2.5) {
      return null;
    }

    // Other-spline overlap check (avoids oblique intersection ribbon overlap)
    for (let sIdx = 0; sIdx < resampled.length; sIdx += 1) {
      const other = resampled[sIdx]!;
      if (other.id === sp.id) continue;
      const minClearSq = (other.halfWidth + 1.15) * (other.halfWidth + 1.15);
      for (let k = 0; k < other.nodes.length; k += 2) {
        const on = other.nodes[k]!;
        const dx = p.x - on.x;
        const dy = p.y - on.y;
        if (dx * dx + dy * dy < minClearSq) {
          return null;
        }
      }
    }

    // Pairwise crosswalk deduplication (>= 4.8 tiles = 9.6m center-to-center)
    for (let i = 0; i < zones.length; i += 1) {
      const existing = zones[i]!;
      if (Math.hypot(p.x - existing.centerX, p.y - existing.centerY) < 4.8) {
        return null;
      }
    }

    // 4-connected supercover rasterization across road normal
    const sweepHalf = sp.halfWidth + 0.8;
    const orderedTiles: TileCoord[] = [];
    const tileKeySet = new Set<number>();
    let prevRoad: TileCoord | null = null;

    const addRoadTile = (tx: number, ty: number): void => {
      if (tx < 1 || ty < 1 || tx >= WORLD_SIZE_TILES - 1 || ty >= WORLD_SIZE_TILES - 1) return;
      if (getTileAt(tiles, tx, ty) !== 'road') return;
      const k = coordIntKey(tx, ty);
      if (!tileKeySet.has(k)) {
        tileKeySet.add(k);
        orderedTiles.push({ tx, ty });
      }
    };

    for (let u = -sweepHalf; u <= sweepHalf + 1e-6; u += 0.2) {
      const tx = Math.round(p.x + p.nx * u);
      const ty = Math.round(p.y + p.ny * u);
      if (getTileAt(tiles, tx, ty) !== 'road') {
        continue;
      }
      if (prevRoad && prevRoad.tx === tx && prevRoad.ty === ty) {
        continue;
      }
      if (
        prevRoad &&
        Math.abs(tx - prevRoad.tx) === 1 &&
        Math.abs(ty - prevRoad.ty) === 1
      ) {
        // Fill cardinal corner tile closest to crosswalk centerline so 4-dir A* never leaves zebra
        const c1x = tx;
        const c1y = prevRoad.ty;
        const c2x = prevRoad.tx;
        const c2y = ty;
        const c1Road = getTileAt(tiles, c1x, c1y) === 'road';
        const c2Road = getTileAt(tiles, c2x, c2y) === 'road';
        if (c1Road && c2Road) {
          const d1 = Math.abs((c1x - p.x) * p.tx + (c1y - p.y) * p.ty);
          const d2 = Math.abs((c2x - p.x) * p.tx + (c2y - p.y) * p.ty);
          if (d1 <= d2) {
            addRoadTile(c1x, c1y);
          } else {
            addRoadTile(c2x, c2y);
          }
        } else if (c1Road) {
          addRoadTile(c1x, c1y);
        } else if (c2Road) {
          addRoadTile(c2x, c2y);
        }
      }
      addRoadTile(tx, ty);
      prevRoad = { tx, ty };
    }

    if (orderedTiles.length < 3 || orderedTiles.length > 10) {
      return null;
    }

    // Never touch player spawn (6,9) or car spawn (6,12)
    for (const t of orderedTiles) {
      if ((t.tx === 6 && t.ty === 9) || (t.tx === 6 && t.ty === 12)) {
        return null;
      }
    }

    // Proven 4-connected sidewalk/park bridge BFS from side A to side B strictly through zone.tiles
    const sideACurbs = new Map<number, TileCoord>();
    const sideBCurbs = new Map<number, TileCoord>();
    const startRoadKeys = new Set<number>();
    const goalRoadKeys = new Set<number>();

    for (const t of orderedTiles) {
      const tKey = coordIntKey(t.tx, t.ty);
      for (const [dx, dy] of CARDINALS) {
        const sx = t.tx + dx;
        const sy = t.ty + dy;
        const sk = getTileAt(tiles, sx, sy);
        if (sk !== 'sidewalk' && sk !== 'park') {
          continue;
        }
        const sideProj = (sx - p.x) * p.nx + (sy - p.y) * p.ny;
        const cKey = coordIntKey(sx, sy);
        if (sideProj < -0.5) {
          sideACurbs.set(cKey, { tx: sx, ty: sy });
          startRoadKeys.add(tKey);
        } else if (sideProj > 0.5) {
          sideBCurbs.set(cKey, { tx: sx, ty: sy });
          goalRoadKeys.add(tKey);
        }
      }
    }

    if (sideACurbs.size === 0 || sideBCurbs.size === 0) {
      return null;
    }

    // 4-directional BFS restricted strictly to tileKeySet
    const visited = new Set<number>();
    const queue: TileCoord[] = [];
    for (const t of orderedTiles) {
      const k = coordIntKey(t.tx, t.ty);
      if (startRoadKeys.has(k)) {
        visited.add(k);
        queue.push(t);
      }
    }

    let connected = false;
    for (let qi = 0; qi < queue.length; qi += 1) {
      const cur = queue[qi]!;
      const curKey = coordIntKey(cur.tx, cur.ty);
      if (goalRoadKeys.has(curKey)) {
        connected = true;
        break;
      }
      for (const [dx, dy] of CARDINALS) {
        const nx = cur.tx + dx;
        const ny = cur.ty + dy;
        const nk = coordIntKey(nx, ny);
        if (tileKeySet.has(nk) && !visited.has(nk)) {
          visited.add(nk);
          queue.push({ tx: nx, ty: ny });
        }
      }
    }

    if (!connected) {
      return null;
    }

    const curbTiles: TileCoord[] = [...sideACurbs.values(), ...sideBCurbs.values()].sort((a, b) =>
      a.ty !== b.ty ? a.ty - b.ty : a.tx - b.tx,
    );

    const signalAxis: TrafficLightAxis | null =
      kind === 'intersection' ? (Math.abs(p.tx) >= Math.abs(p.ty) ? 'ew' : 'ns') : null;
    const stopLineOffsetTiles =
      kind === 'intersection' ? approachSign * CANONICAL_STOP_LINE_OFFSET_TILES : 0;

    return {
      id: `cw:${zones.length}:${sp.id}:${intersectionId}`,
      centerX: p.x,
      centerY: p.y,
      tangentX: p.tx,
      tangentY: p.ty,
      normalX: p.nx,
      normalY: p.ny,
      widthTiles: CANONICAL_CROSSWALK_WIDTH_TILES,
      lengthTiles: CANONICAL_CROSSWALK_LENGTH_TILES,
      tiles: orderedTiles,
      stopLineOffsetTiles,
      intersectionId,
      signalAxis,
      cityId,
      splineId: sp.id,
      kind,
      curbTiles,
    };
  };

  // Pass 1: Intersection approach crosswalks across all urban intersections
  for (let iIdx = 0; iIdx < intersections.length; iIdx += 1) {
    const ip = intersections[iIdx]!;
    if (getContainingCityId(cities, Math.round(ip.x), Math.round(ip.y)) === null) {
      continue;
    }
    const intersectionId = `inter:${iIdx}`;
    for (let sIdx = 0; sIdx < resampled.length; sIdx += 1) {
      const sp = resampled[sIdx]!;
      let bestK = -1;
      let bestDist = Infinity;
      for (let k = 0; k < sp.nodes.length; k += 1) {
        const n = sp.nodes[k]!;
        const d = Math.hypot(n.x - ip.x, n.y - ip.y);
        if (d < bestDist) {
          bestDist = d;
          bestK = k;
        }
      }
      if (bestK === -1 || bestDist > 2.8) {
        continue;
      }
      const baseS = sp.nodes[bestK]!.s;
      for (const dir of [-1, 1] as const) {
        for (const off of INTERSECTION_LEG_OFFSETS) {
          const targetS = baseS + dir * off;
          if (targetS < 2.0 || targetS > sp.total - 2.0) {
            continue;
          }
          const sample = sampleAtArcLength(sp, targetS);
          if (!sample) continue;
          const zone = tryBuildZone(sp, sample, 'intersection', intersectionId, dir);
          if (zone) {
            zones.push(zone);
            break;
          }
        }
      }
    }
  }

  // Pass 2: Curated mid-block urban crossings
  for (let mIdx = 0; mIdx < CURATED_MIDBLOCK_CROSSINGS.length; mIdx += 1) {
    const anchor = CURATED_MIDBLOCK_CROSSINGS[mIdx]!;
    const sp = splineById.get(anchor.splineId);
    if (!sp || sp.nodes.length < 2) continue;

    let bestK = -1;
    let bestDist = Infinity;
    for (let k = 0; k < sp.nodes.length; k += 1) {
      const n = sp.nodes[k]!;
      const d = Math.hypot(n.x - anchor.x, n.y - anchor.y);
      if (d < bestDist) {
        bestDist = d;
        bestK = k;
      }
    }
    if (bestK === -1 || bestDist >= 5.0) {
      continue;
    }

    const baseS = sp.nodes[bestK]!.s;
    const midId = `midblock:${mIdx}`;
    for (const delta of MIDBLOCK_SCAN_DELTAS) {
      const targetS = baseS + delta;
      if (targetS < 2.0 || targetS > sp.total - 2.0) {
        continue;
      }
      const sample = sampleAtArcLength(sp, targetS);
      if (!sample) continue;
      const zone = tryBuildZone(sp, sample, 'midblock', midId, 0);
      if (zone) {
        zones.push(zone);
        break;
      }
    }
  }

  return zones;
}

/**
 * Pure deterministic builder for canonical stop-lines paired with intersection crosswalks.
 */
export function buildCanonicalStopLines(
  tiles: ReadonlyArray<TileKind>,
  crosswalks: ReadonlyArray<CrosswalkZone>,
): StopLine[] {
  const stopLines: StopLine[] = [];
  const allCrosswalkTiles = new Set<number>();
  for (const cw of crosswalks) {
    for (const t of cw.tiles) {
      allCrosswalkTiles.add(coordIntKey(t.tx, t.ty));
    }
  }

  for (let i = 0; i < crosswalks.length; i += 1) {
    const cw = crosswalks[i]!;
    if (Math.abs(cw.stopLineOffsetTiles) < 0.01) {
      continue;
    }
    const cx = cw.centerX + cw.tangentX * cw.stopLineOffsetTiles;
    const cy = cw.centerY + cw.tangentY * cw.stopLineOffsetTiles;

    // Skip if stop-line would overlap another crosswalk (5.2m = 2.6 tiles clearance matching 3D)
    const hitsOther = crosswalks.some(
      (other) => other !== cw && Math.hypot(cx - other.centerX, cy - other.centerY) < 2.6,
    );
    if (hitsOther) {
      continue;
    }

    const stopTiles: TileCoord[] = [];
    const seen = new Set<number>();
    const halfW = cw.widthTiles * 0.5;
    for (let u = -halfW; u <= halfW + 1e-6; u += 0.25) {
      const tx = Math.round(cx + cw.normalX * u);
      const ty = Math.round(cy + cw.normalY * u);
      if (getTileAt(tiles, tx, ty) !== 'road') continue;
      const k = coordIntKey(tx, ty);
      if (allCrosswalkTiles.has(k) || seen.has(k)) continue;
      seen.add(k);
      stopTiles.push({ tx, ty });
    }

    if (stopTiles.length === 0) {
      continue;
    }

    const approachSign = cw.stopLineOffsetTiles > 0 ? -1 : 1;
    stopLines.push({
      id: `sl:${stopLines.length}:${cw.id}`,
      crosswalkId: cw.id,
      centerX: cx,
      centerY: cy,
      tangentX: cw.tangentX,
      tangentY: cw.tangentY,
      approachDirX: cw.tangentX * approachSign,
      approachDirY: cw.tangentY * approachSign,
      normalX: cw.normalX,
      normalY: cw.normalY,
      widthTiles: cw.widthTiles,
      tiles: stopTiles,
      signalAxis: cw.signalAxis,
      intersectionId: cw.intersectionId,
      cityId: cw.cityId,
    });
  }

  return stopLines;
}

/**
 * Pure helper to look up the canonical CrosswalkZone containing a given tile coordinate.
 */
export function findCrosswalkAtTile(
  crosswalks: ReadonlyArray<CrosswalkZone>,
  tx: number,
  ty: number,
): CrosswalkZone | null {
  for (let i = 0; i < crosswalks.length; i += 1) {
    const cw = crosswalks[i]!;
    for (let j = 0; j < cw.tiles.length; j += 1) {
      const t = cw.tiles[j]!;
      if (t.tx === tx && t.ty === ty) {
        return cw;
      }
    }
  }
  return null;
}

/**
 * Pure helper building a fast Map keyed by `ty * WORLD_SIZE_TILES + tx` for O(1) tile lookup.
 */
export function buildCrosswalkTileLookup(
  crosswalks: ReadonlyArray<CrosswalkZone>,
): Map<number, CrosswalkZone> {
  const map = new Map<number, CrosswalkZone>();
  for (let i = 0; i < crosswalks.length; i += 1) {
    const cw = crosswalks[i]!;
    for (let j = 0; j < cw.tiles.length; j += 1) {
      const t = cw.tiles[j]!;
      const k = coordIntKey(t.tx, t.ty);
      if (!map.has(k)) {
        map.set(k, cw);
      }
    }
  }
  return map;
}
