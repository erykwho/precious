import { hashCoords } from '../rng/prng.js';
import {
  CrosswalkZone,
  StopLine,
  buildCanonicalCrosswalks,
  buildCanonicalStopLines,
} from './crosswalks.js';
import { stampPlayerHome } from './houseBlueprint.js';
import {
  HOUSE_LAYOUTS,
  buildCityHouseVisualStyle,
  pickCityBuildingPalette,
  stampCommercialBuilding,
  stampHouseLayoutOnGrid,
} from './houseCatalog.js';
import { COMMERCIAL_PARKING_LOTS, generateStreetscape } from './streetscape.js';
import {
  BuildingFootprint,
  CHUNK_SIZE,
  Chunk,
  CityId,
  CityRegion,
  FurnitureProp,
  GroundDecal,
  ParkedVehicle,
  Poi,
  RoomKind,
  StreetProp,
  TileEdges,
  TileKind,
  WORLD_CHUNKS,
  WORLD_SIZE_TILES,
  chunkKey,
  isFurnitureBlockingMovement,
  isInteriorFloorTile,
  isWalkableTileKind,
  tileKey,
  tileToChunkCoord,
  tileToLocalCoord,
} from './types.js';

export const FIXED_CITIES: ReadonlyArray<CityRegion> = [
  {
    id: 'vila_aurora',
    name: 'Vila Aurora',
    description: 'Bairro residencial arborizado e acolhedor, lar do personagem.',
    centerTx: 36,
    centerTy: 34,
    minTx: 0,
    minTy: 0,
    maxTx: 74,
    maxTy: 74,
  },
  {
    id: 'porto_sol',
    name: 'Porto Sol',
    description: 'Centro comercial dinâmico com avenidas largas e escritórios.',
    centerTx: 244,
    centerTy: 44,
    minTx: 204,
    minTy: 8,
    maxTx: 285,
    maxTy: 84,
  },
  {
    id: 'serra_verde',
    name: 'Serra Verde',
    description: 'Cidade serrana de ruas sinuosas, parques e casas diversas.',
    centerTx: 146,
    centerTy: 240,
    minTx: 104,
    minTy: 200,
    maxTx: 188,
    maxTy: 282,
  },
];

export interface RoadSplinePoint {
  x: number;
  y: number;
}

export interface RoadSplineSpec {
  id: string;
  roadClass: 'highway' | 'urban';
  points: ReadonlyArray<RoadSplinePoint>;
  halfWidth: number;
}

export interface RiverSplineSpec {
  id: string;
  name: string;
  points: ReadonlyArray<RoadSplinePoint>;
  halfWidth: number;
}

interface FixedWorldChunkBuckets {
  pois: Map<string, Poi[]>;
  furniture: Map<string, FurnitureProp[]>;
  buildings: Map<string, BuildingFootprint[]>;
  streetProps: Map<string, StreetProp[]>;
  decals: Map<string, GroundDecal[]>;
  parkedVehicles: Map<string, ParkedVehicle[]>;
  edges: Map<string, Array<[string, TileEdges]>>;
  rooms: Map<string, Array<[string, RoomKind]>>;
}

export interface FixedWorldData {
  width: number;
  height: number;
  tiles: TileKind[];
  edges: Record<string, TileEdges>;
  furniture: FurnitureProp[];
  buildings: BuildingFootprint[];
  pois: Poi[];
  rooms: Record<string, RoomKind>;
  cities: ReadonlyArray<CityRegion>;
  rivers: ReadonlyArray<RiverSplineSpec>;
  /** Lazily-populated base chunk cache keyed by chunkKey(cx, cy). */
  chunks: Map<string, Chunk>;
  streetProps: StreetProp[];
  decals: GroundDecal[];
  parkedVehicles: ParkedVehicle[];
  /** Canonical single-source-of-truth crosswalk zones shared across core & 3D rendering. */
  crosswalks: ReadonlyArray<CrosswalkZone>;
  /** Canonical stop-lines paired with intersection crosswalks. */
  stopLines: ReadonlyArray<StopLine>;
  blockingPropTiles: ReadonlySet<string>;
  parkedVehicleTiles: ReadonlySet<string>;
  /** Precomputed O(1) walkability grid (1 = walkable, 0 = blocked), indexed by ty * width + tx. */
  walkableGrid: Uint8Array;
  /** Precomputed O(1) interior room membership grid (1 = interior, 0 = outdoor), indexed by ty * width + tx. */
  interiorGrid: Uint8Array;
  /** Precomputed O(1) building footprint grid, indexed by ty * width + tx. */
  buildingGrid: ReadonlyArray<BuildingFootprint | null>;
  /** Precomputed O(1) street prop grid, indexed by ty * width + tx. */
  streetPropGrid: ReadonlyArray<StreetProp | null>;
  /** Precomputed O(1) blocking furniture grid, indexed by ty * width + tx. */
  furnitureGrid: ReadonlyArray<FurnitureProp | null>;
  /** Precomputed O(1) parked vehicle grid, indexed by ty * width + tx. */
  parkedVehicleGrid: ReadonlyArray<ParkedVehicle | null>;
}

/**
 * Single source of truth for the major winding Catmull-Rom rivers separating the 3 cities.
 */
export const FIXED_RIVER_SPLINES: ReadonlyArray<RiverSplineSpec> = [
  {
    id: 'rio_aurora',
    name: 'Rio Aurora',
    halfWidth: 3.5,
    points: [
      { x: 138, y: 0 },
      { x: 144, y: 34 },
      { x: 134, y: 68 },
      { x: 146, y: 104 },
      { x: 136, y: 138 },
      { x: 142, y: 158 },
    ],
  },
  {
    id: 'rio_serra',
    name: 'Rio da Serra',
    halfWidth: 3.5,
    points: [
      { x: 0, y: 142 },
      { x: 42, y: 152 },
      { x: 88, y: 138 },
      { x: 142, y: 156 },
      { x: 196, y: 144 },
      { x: 242, y: 158 },
      { x: 287, y: 148 },
    ],
  },
];

/**
 * Single source of truth for the Catmull-Rom road splines across the 288x288 3-city world:
 * 3 long scenic inter-city highways crossing rivers via bridges + 8 urban city avenues.
 */
export const FIXED_ROAD_SPLINES: ReadonlyArray<RoadSplineSpec> = [
  // Long inter-city highways
  {
    id: 'highway_north_aurora_porto',
    roadClass: 'highway',
    halfWidth: 2,
    points: [
      { x: 2, y: 13 },
      { x: 18, y: 13 },
      { x: 34, y: 17 },
      { x: 48, y: 24 },
      { x: 72, y: 28 },
      { x: 106, y: 38 },
      { x: 138, y: 42 },
      { x: 174, y: 46 },
      { x: 206, y: 40 },
      { x: 238, y: 36 },
      { x: 268, y: 34 },
      { x: 284, y: 36 },
    ],
  },
  {
    id: 'highway_west_aurora_serra',
    roadClass: 'highway',
    halfWidth: 2,
    points: [
      { x: 13, y: 14 },
      { x: 11, y: 30 },
      { x: 16, y: 48 },
      { x: 28, y: 68 },
      { x: 46, y: 94 },
      { x: 64, y: 118 },
      { x: 78, y: 144 },
      { x: 94, y: 174 },
      { x: 116, y: 204 },
      { x: 134, y: 224 },
      { x: 152, y: 232 },
    ],
  },
  {
    id: 'highway_east_porto_serra',
    roadClass: 'highway',
    halfWidth: 2,
    points: [
      { x: 244, y: 36 },
      { x: 254, y: 62 },
      { x: 248, y: 92 },
      { x: 232, y: 120 },
      { x: 214, y: 148 },
      { x: 200, y: 178 },
      { x: 184, y: 210 },
      { x: 168, y: 232 },
      { x: 152, y: 232 },
    ],
  },
  // Vila Aurora urban avenues
  {
    id: 'vila_aurora_loop',
    roadClass: 'urban',
    halfWidth: 2,
    points: [
      { x: 12, y: 32 },
      { x: 28, y: 36 },
      { x: 44, y: 32 },
      { x: 62, y: 30 },
      { x: 68, y: 28 },
    ],
  },
  {
    id: 'vila_aurora_south_ave',
    roadClass: 'urban',
    halfWidth: 2,
    points: [
      { x: 16, y: 52 },
      { x: 38, y: 56 },
      { x: 58, y: 52 },
      { x: 64, y: 30 },
    ],
  },
  // Porto Sol urban avenues
  {
    id: 'porto_sol_north_ave',
    roadClass: 'urban',
    halfWidth: 2,
    points: [
      { x: 212, y: 20 },
      { x: 238, y: 18 },
      { x: 266, y: 20 },
      { x: 278, y: 34 },
    ],
  },
  {
    id: 'porto_sol_south_ave',
    roadClass: 'urban',
    halfWidth: 2,
    points: [
      { x: 212, y: 40 },
      { x: 224, y: 64 },
      { x: 254, y: 66 },
      { x: 278, y: 60 },
    ],
  },
  {
    id: 'porto_sol_cross',
    roadClass: 'urban',
    halfWidth: 2,
    points: [
      { x: 224, y: 14 },
      { x: 224, y: 38 },
      { x: 226, y: 64 },
      { x: 228, y: 78 },
    ],
  },
  // Serra Verde urban avenues
  {
    id: 'serra_verde_north_ave',
    roadClass: 'urban',
    halfWidth: 2,
    points: [
      { x: 112, y: 214 },
      { x: 146, y: 210 },
      { x: 180, y: 214 },
    ],
  },
  {
    id: 'serra_verde_south_ave',
    roadClass: 'urban',
    halfWidth: 2,
    points: [
      { x: 114, y: 256 },
      { x: 148, y: 262 },
      { x: 180, y: 254 },
    ],
  },
  {
    id: 'serra_verde_cross',
    roadClass: 'urban',
    halfWidth: 2,
    points: [
      { x: 148, y: 204 },
      { x: 150, y: 232 },
      { x: 148, y: 262 },
      { x: 148, y: 278 },
    ],
  },
];

/**
 * Evaluates a smooth Catmull-Rom spline into evenly sampled 2D tile-space coordinates.
 */
export function sampleRoadSpline(
  points: ReadonlyArray<RoadSplinePoint>,
  samplesPerSegment = 48,
): RoadSplinePoint[] {
  const out: RoadSplinePoint[] = [];
  if (points.length < 2) {
    return out;
  }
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

export interface RoadIntersectionPoint {
  x: number;
  y: number;
  splineIds: readonly string[];
  isUrban: boolean;
}

let cachedRoadIntersections: ReadonlyArray<RoadIntersectionPoint> | null = null;
let cachedHighwayMask: Uint8Array | null = null;

function resampleTilePolyline(
  pts: ReadonlyArray<RoadSplinePoint>,
  stepTiles: number,
): RoadSplinePoint[] {
  const shifted = pts.map((p) => ({ x: p.x + 0.5, y: p.y + 0.5 }));
  if (shifted.length < 2) return [];
  const cumArc: number[] = [0];
  for (let i = 1; i < shifted.length; i += 1) {
    const a = shifted[i - 1]!;
    const b = shifted[i]!;
    cumArc.push(cumArc[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const totalLen = cumArc[cumArc.length - 1]!;
  if (totalLen < 0.2) return [];
  const count = Math.max(2, Math.ceil(totalLen / stepTiles));
  const out: RoadSplinePoint[] = [];
  let segIdx = 0;
  for (let i = 0; i <= count; i += 1) {
    const s = (i / count) * totalLen;
    while (segIdx < cumArc.length - 2 && cumArc[segIdx + 1]! < s) {
      segIdx += 1;
    }
    const s0 = cumArc[segIdx]!;
    const s1 = cumArc[segIdx + 1]!;
    const t = s1 > s0 ? (s - s0) / (s1 - s0) : 0;
    const p0 = shifted[segIdx]!;
    const p1 = shifted[segIdx + 1]!;
    out.push({ x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t });
  }
  return out;
}

/**
 * Single source of truth for spline road intersections in tile coordinates (matching
 * `paintCurvedRoad`'s `+0.5` offset, `trafficManager`, `streetscape` parking exclusions,
 * and `roadRibbonBuilder3d` zebra crosswalk placement).
 */
export function getRoadIntersectionPoints(): ReadonlyArray<RoadIntersectionPoint> {
  if (cachedRoadIntersections) {
    return cachedRoadIntersections;
  }

  const sampled = FIXED_ROAD_SPLINES.map((spec) => ({
    spec,
    pts: resampleTilePolyline(sampleRoadSpline(spec.points, 64), 1.5),
  }));

  const points: Array<{ x: number; y: number; splineIds: string[]; isUrban: boolean }> = [];
  for (let i = 0; i < sampled.length; i += 1) {
    for (let j = i + 1; j < sampled.length; j += 1) {
      const a = sampled[i]!;
      const b = sampled[j]!;
      let minDist = Infinity;
      let hitA: RoadSplinePoint | null = null;
      let hitB: RoadSplinePoint | null = null;
      for (let ai = 0; ai < a.pts.length; ai += 1) {
        const na = a.pts[ai]!;
        for (let bi = 0; bi < b.pts.length; bi += 1) {
          const nb = b.pts[bi]!;
          const d = Math.hypot(na.x - nb.x, na.y - nb.y);
          if (d < 2.75 && d < minDist) {
            minDist = d;
            hitA = na;
            hitB = nb;
          }
        }
      }
      if (hitA && hitB) {
        const ix = (hitA.x + hitB.x) * 0.5;
        const iy = (hitA.y + hitB.y) * 0.5;
        const urbanHere =
          a.spec.roadClass === 'urban' ||
          b.spec.roadClass === 'urban' ||
          getCityContainingTile(Math.round(ix), Math.round(iy)) !== null;
        const existing = points.find((p) => Math.hypot(p.x - ix, p.y - iy) < 4.5);
        if (existing) {
          if (!existing.splineIds.includes(a.spec.id)) existing.splineIds.push(a.spec.id);
          if (!existing.splineIds.includes(b.spec.id)) existing.splineIds.push(b.spec.id);
          if (urbanHere) {
            existing.isUrban = true;
          }
        } else {
          points.push({
            x: ix,
            y: iy,
            splineIds: [a.spec.id, b.spec.id],
            isUrban: urbanHere,
          });
        }
      }
    }
  }

  cachedRoadIntersections = points;
  return cachedRoadIntersections;
}

export function isNearRoadIntersection(x: number, y: number, minDistTiles = 8): boolean {
  const minSq = minDistTiles * minDistTiles;
  const pts = getRoadIntersectionPoints();
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i]!;
    const dx = x - p.x;
    const dy = y - p.y;
    if (dx * dx + dy * dy < minSq) {
      return true;
    }
  }
  return false;
}

function getHighwayTileMask(): Uint8Array {
  if (cachedHighwayMask) {
    return cachedHighwayMask;
  }
  const mask = new Uint8Array(WORLD_SIZE_TILES * WORLD_SIZE_TILES);
  for (const spec of FIXED_ROAD_SPLINES) {
    if (spec.roadClass !== 'highway') continue;
    const pts = sampleRoadSpline(spec.points, 64);
    const radius = spec.halfWidth + 0.75;
    const rCeil = Math.ceil(radius);
    const rSq = radius * radius;
    for (const p of pts) {
      const cx = p.x + 0.5;
      const cy = p.y + 0.5;
      const minX = Math.max(0, Math.floor(cx - rCeil));
      const maxX = Math.min(WORLD_SIZE_TILES - 1, Math.ceil(cx + rCeil));
      const minY = Math.max(0, Math.floor(cy - rCeil));
      const maxY = Math.min(WORLD_SIZE_TILES - 1, Math.ceil(cy + rCeil));
      for (let ty = minY; ty <= maxY; ty += 1) {
        for (let tx = minX; tx <= maxX; tx += 1) {
          const dx = tx - cx;
          const dy = ty - cy;
          if (dx * dx + dy * dy <= rSq) {
            mask[ty * WORLD_SIZE_TILES + tx] = 1;
          }
        }
      }
    }
  }
  cachedHighwayMask = mask;
  return cachedHighwayMask;
}

const FOREST_PATCHES: ReadonlyArray<{ cx: number; cy: number; rx: number; ry: number }> = [
  // Floresta do Norte (between Vila Aurora and Rio Aurora)
  { cx: 104, cy: 16, rx: 24, ry: 15 },
  { cx: 106, cy: 68, rx: 24, ry: 22 },
  { cx: 92, cy: 104, rx: 26, ry: 20 },
  // Mata do Leste (between Rio Aurora and Porto Sol)
  { cx: 174, cy: 20, rx: 24, ry: 17 },
  { cx: 176, cy: 84, rx: 26, ry: 24 },
  { cx: 186, cy: 118, rx: 22, ry: 18 },
  // Bosque do Oeste (south of Vila Aurora, west of western highway)
  { cx: 24, cy: 108, rx: 22, ry: 24 },
  { cx: 46, cy: 184, rx: 32, ry: 26 },
  { cx: 36, cy: 236, rx: 30, ry: 28 },
  { cx: 78, cy: 246, rx: 20, ry: 24 },
  // Reserva da Serra (central valley & foothills)
  { cx: 122, cy: 114, rx: 18, ry: 16 },
  { cx: 162, cy: 118, rx: 18, ry: 16 },
  { cx: 132, cy: 176, rx: 24, ry: 18 },
  { cx: 170, cy: 176, rx: 22, ry: 18 },
  // Pinheiral do Sudeste (southeast of Porto Sol & east of Serra Verde)
  { cx: 256, cy: 118, rx: 26, ry: 22 },
  { cx: 252, cy: 196, rx: 28, ry: 30 },
  { cx: 228, cy: 246, rx: 30, ry: 28 },
];

/**
 * Paints deterministic woodland ('forest') regions outside city bounds with organic edge jitter.
 */
function paintForestRegions(tiles: TileKind[]): void {
  for (const patch of FOREST_PATCHES) {
    const minY = Math.max(0, Math.floor(patch.cy - patch.ry - 3));
    const maxY = Math.min(WORLD_SIZE_TILES - 1, Math.ceil(patch.cy + patch.ry + 3));
    const minX = Math.max(0, Math.floor(patch.cx - patch.rx - 3));
    const maxX = Math.min(WORLD_SIZE_TILES - 1, Math.ceil(patch.cx + patch.rx + 3));

    for (let ty = minY; ty <= maxY; ty += 1) {
      const ny = (ty - patch.cy) / Math.max(1, patch.ry);
      const ny2 = ny * ny;
      const rowOffset = ty * WORLD_SIZE_TILES;
      for (let tx = minX; tx <= maxX; tx += 1) {
        if (getCityContainingTile(tx, ty) !== null) {
          continue;
        }
        const nx = (tx - patch.cx) / Math.max(1, patch.rx);
        const distSq = nx * nx + ny2;
        if (distSq > 1.22) {
          continue;
        }
        const jitter = ((hashCoords(0x3f8a1b, tx >> 1, ty >> 1) % 100) / 100 - 0.5) * 0.34;
        if (distSq + jitter <= 1.0 && tiles[rowOffset + tx] === 'grass') {
          tiles[rowOffset + tx] = 'forest';
        }
      }
    }
  }
}

/**
 * Evaluates a Catmull-Rom river spline and paints `'water'` tiles into `tiles` and `waterMask`.
 */
function paintCurvedRiver(
  tiles: TileKind[],
  waterMask: Uint8Array,
  points: ReadonlyArray<RoadSplinePoint>,
  halfWidth = 3.5,
): void {
  const samples = sampleRoadSpline(points, 72);
  const rCeil = Math.ceil(halfWidth + 0.5);

  for (const pt of samples) {
    const ix = Math.round(pt.x);
    const iy = Math.round(pt.y);

    for (let dy = -rCeil; dy <= rCeil; dy += 1) {
      for (let dx = -rCeil; dx <= rCeil; dx += 1) {
        const tx = ix + dx;
        const ty = iy + dy;
        if (tx >= 0 && tx < WORLD_SIZE_TILES && ty >= 0 && ty < WORLD_SIZE_TILES) {
          if (Math.hypot(tx - pt.x, ty - pt.y) <= halfWidth) {
            const idx = ty * WORLD_SIZE_TILES + tx;
            tiles[idx] = 'water';
            waterMask[idx] = 1;
          }
        }
      }
    }
  }
}

/**
 * Evaluates a smooth polyline using Catmull-Rom spline interpolation and paints
 * a wide road ribbon (4+ tiles wide so two cars fit comfortably).
 * Wherever a road crosses `'water'`, stamps `'bridge'` instead of `'road'`.
 */
function paintCurvedRoad(
  tiles: TileKind[],
  waterMask: Uint8Array,
  points: ReadonlyArray<RoadSplinePoint>,
  halfWidth = 2,
): void {
  const samples = sampleRoadSpline(points, 64);
  const minOff = -Math.floor(halfWidth - 0.5);
  const maxOff = Math.ceil(halfWidth);

  for (const pt of samples) {
    const ix = Math.round(pt.x);
    const iy = Math.round(pt.y);

    // Paint 4-tile-wide road disc (dx in -1..2, dy in -1..2 for halfWidth=2)
    for (let dy = minOff; dy <= maxOff; dy += 1) {
      for (let dx = minOff; dx <= maxOff; dx += 1) {
        const tx = ix + dx;
        const ty = iy + dy;
        if (tx >= 0 && tx < WORLD_SIZE_TILES && ty >= 0 && ty < WORLD_SIZE_TILES) {
          if (Math.hypot(dx - 0.5, dy - 0.5) <= halfWidth + 0.35) {
            const idx = ty * WORLD_SIZE_TILES + tx;
            tiles[idx] = waterMask[idx] === 1 ? 'bridge' : 'road';
          }
        }
      }
    }
  }
}

function paintParkPatch(
  tiles: TileKind[],
  centerX: number,
  centerY: number,
  rx: number,
  ry: number,
): void {
  for (let ty = Math.max(0, centerY - ry); ty <= Math.min(WORLD_SIZE_TILES - 1, centerY + ry); ty += 1) {
    for (
      let tx = Math.max(0, centerX - rx);
      tx <= Math.min(WORLD_SIZE_TILES - 1, centerX + rx);
      tx += 1
    ) {
      const nx = (tx - centerX) / Math.max(1, rx);
      const ny = (ty - centerY) / Math.max(1, ry);
      if (nx * nx + ny * ny <= 1 && tiles[ty * WORLD_SIZE_TILES + tx] === 'grass') {
        tiles[ty * WORLD_SIZE_TILES + tx] = 'park';
      }
    }
  }
}

function canPlaceHouse(
  tiles: TileKind[],
  occupiedMask: Uint8Array,
  roadSamplePoints: ReadonlyArray<{ x: number; y: number; clearance: number }>,
  minTx: number,
  minTy: number,
  width: number,
  height: number,
): boolean {
  if (
    minTx < 2 ||
    minTy < 2 ||
    minTx + width >= WORLD_SIZE_TILES - 2 ||
    minTy + height + 1 >= WORLD_SIZE_TILES - 2
  ) {
    return false;
  }

  // Require full house footprint + door row inside a single city bounding box
  const city = getCityContainingTile(minTx, minTy);
  if (!city) {
    return false;
  }
  if (
    minTx + width - 1 > city.maxTx ||
    minTy + height > city.maxTy ||
    minTx < city.minTx ||
    minTy < city.minTy
  ) {
    return false;
  }

  // Require 1-tile clearance around house + front door row
  for (let ty = minTy - 1; ty <= minTy + height + 1; ty += 1) {
    for (let tx = minTx - 1; tx <= minTx + width; tx += 1) {
      const idx = ty * WORLD_SIZE_TILES + tx;
      if (occupiedMask[idx] === 1) {
        return false;
      }
      const kind = tiles[idx];
      const inFootprint =
        ty >= minTy && ty <= minTy + height - 1 && tx >= minTx && tx <= minTx + width - 1;
      if (inFootprint) {
        if (
          kind === 'road' ||
          kind === 'bridge' ||
          kind === 'water' ||
          kind === 'forest' ||
          kind === 'building' ||
          kind === 'park' ||
          (kind !== undefined && isInteriorFloorTile(kind))
        ) {
          return false;
        }
      }
    }
  }

  // Ensure smooth curved road splines (including curb & shoulder clearance) never clip the house
  const fMinX = minTx - 0.5;
  const fMaxX = minTx + width - 0.5;
  const fMinY = minTy - 0.5;
  const fMaxY = minTy + height - 0.5;
  for (let i = 0; i < roadSamplePoints.length; i += 1) {
    const pt = roadSamplePoints[i]!;
    const cx = Math.max(fMinX, Math.min(fMaxX, pt.x));
    const cy = Math.max(fMinY, Math.min(fMaxY, pt.y));
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    if (dx * dx + dy * dy < pt.clearance * pt.clearance) {
      return false;
    }
  }

  // Front door row must not be on a building, interior floor, water, or road/bridge
  const doorTy = minTy + height;
  for (let tx = minTx; tx < minTx + width; tx += 1) {
    const kind = tiles[doorTy * WORLD_SIZE_TILES + tx];
    if (
      kind === 'road' ||
      kind === 'bridge' ||
      kind === 'water' ||
      kind === 'building' ||
      (kind !== undefined && isInteriorFloorTile(kind))
    ) {
      return false;
    }
  }

  return true;
}

function markOccupied(
  occupiedMask: Uint8Array,
  minTx: number,
  minTy: number,
  maxTx: number,
  maxTy: number,
): void {
  for (let ty = Math.max(0, minTy); ty <= Math.min(WORLD_SIZE_TILES - 1, maxTy); ty += 1) {
    for (let tx = Math.max(0, minTx); tx <= Math.min(WORLD_SIZE_TILES - 1, maxTx); tx += 1) {
      occupiedMask[ty * WORLD_SIZE_TILES + tx] = 1;
    }
  }
}

let cachedFixedWorld: FixedWorldData | null = null;
let cachedChunkBuckets: FixedWorldChunkBuckets | null = null;

function pushToChunkBucket<T>(map: Map<string, T[]>, cx: number, cy: number, item: T): void {
  const key = chunkKey(cx, cy);
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(item);
}

/**
 * Builds (and caches) the fixed 288x288 3-city world map:
 * - Vila Aurora (NW): Player Home anchored at (4..8, 4..8), Mercado da Esquina, residential avenues
 * - Porto Sol (NE): Player Workplace, Mercado do Porto, commercial boulevards
 * - Serra Verde (S): Empório da Serra, mountain avenues, Parque da Serra
 * - Separated by 110–170 tiles of forests, winding rivers with bridges, and long inter-city highways.
 * - Chunks are indexed in O(N) single-pass buckets and sliced lazily on demand.
 */
export function getFixedWorld(): FixedWorldData {
  if (cachedFixedWorld) {
    return cachedFixedWorld;
  }

  const total = WORLD_SIZE_TILES * WORLD_SIZE_TILES;
  const tiles: TileKind[] = new Array<TileKind>(total).fill('grass');
  const waterMask = new Uint8Array(total);
  const edges: Record<string, TileEdges> = {};
  const furniture: FurnitureProp[] = [];
  const buildings: BuildingFootprint[] = [];
  const pois: Poi[] = [];
  const rooms: Record<string, RoomKind> = {};
  const occupiedMask = new Uint8Array(total);

  // 1. Paint deterministic forest woodland regions outside city bounds
  paintForestRegions(tiles);

  // 2. Paint major winding rivers ('water')
  for (const river of FIXED_RIVER_SPLINES) {
    paintCurvedRiver(tiles, waterMask, river.points, river.halfWidth);
  }

  // 3. Paint wide (4-tile) curved highways & urban avenues; stamp 'bridge' over 'water'
  for (const spline of FIXED_ROAD_SPLINES) {
    paintCurvedRoad(tiles, waterMask, spline.points, spline.halfWidth);
  }

  // 3b. Stamp 1-tile 'bridge' approaches on road tiles cardinally adjacent to a bridge
  const bridgeApproaches: number[] = [];
  for (let ty = 1; ty < WORLD_SIZE_TILES - 1; ty += 1) {
    const row = ty * WORLD_SIZE_TILES;
    for (let tx = 1; tx < WORLD_SIZE_TILES - 1; tx += 1) {
      const idx = row + tx;
      if (tiles[idx] !== 'road') {
        continue;
      }
      if (
        tiles[idx - 1] === 'bridge' ||
        tiles[idx + 1] === 'bridge' ||
        tiles[idx - WORLD_SIZE_TILES] === 'bridge' ||
        tiles[idx + WORLD_SIZE_TILES] === 'bridge'
      ) {
        bridgeApproaches.push(idx);
      }
    }
  }
  for (const idx of bridgeApproaches) {
    tiles[idx] = 'bridge';
  }

  // 4. Paint 2-tile-wide sidewalks bordering urban roads ONLY inside city regions (never overwriting water/bridge)
  const urbanRoadCoords: Array<[number, number]> = [];
  for (let ty = 0; ty < WORLD_SIZE_TILES; ty += 1) {
    const row = ty * WORLD_SIZE_TILES;
    for (let tx = 0; tx < WORLD_SIZE_TILES; tx += 1) {
      if (tiles[row + tx] === 'road' && getCityContainingTile(tx, ty) !== null) {
        urbanRoadCoords.push([tx, ty]);
      }
    }
  }
  for (const [rx, ry] of urbanRoadCoords) {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        // Rounded Euclidean radius reduces diagonal corner sawtooth teeth cleanly
        if (dx * dx + dy * dy > 5) continue;
        const tx = rx + dx;
        const ty = ry + dy;
        if (
          tx >= 0 &&
          tx < WORLD_SIZE_TILES &&
          ty >= 0 &&
          ty < WORLD_SIZE_TILES &&
          getCityContainingTile(tx, ty) !== null
        ) {
          const idx = ty * WORLD_SIZE_TILES + tx;
          if (tiles[idx] === 'grass' || tiles[idx] === 'forest') {
            tiles[idx] = 'sidewalk';
          }
        }
      }
    }
  }

  // 4b. Pure deterministic cleanup: first remove the pinched Vila Aurora Y-junction median strip
  // (47..54, 28..29) strictly sandwiched N/S between converging roads, then iteratively remove any
  // lone sidewalk islands/peninsulas (roadN >= 3) so diagonal sidewalks flow cleanly.
  const medianToRoad: number[] = [];
  for (let ty = 2; ty < WORLD_SIZE_TILES - 2; ty += 1) {
    const row = ty * WORLD_SIZE_TILES;
    for (let tx = 2; tx < WORLD_SIZE_TILES - 2; tx += 1) {
      if (tx >= 4 && tx <= 8 && ty >= 4 && ty <= 10) continue; // protect player_home & porch apron
      const idx = row + tx;
      if (tiles[idx] !== 'sidewalk') continue;
      if (tx < 46 || tx > 56 || ty < 27 || ty > 30) continue;
      const roadNorth =
        tiles[(ty - 1) * WORLD_SIZE_TILES + tx] === 'road' ||
        tiles[(ty - 2) * WORLD_SIZE_TILES + tx] === 'road';
      const roadSouth =
        tiles[(ty + 1) * WORLD_SIZE_TILES + tx] === 'road' ||
        tiles[(ty + 2) * WORLD_SIZE_TILES + tx] === 'road';
      if (roadNorth && roadSouth) {
        medianToRoad.push(idx);
      }
    }
  }
  for (const idx of medianToRoad) tiles[idx] = 'road';
  for (let pass = 0; pass < 6; pass += 1) {
    const toRoad: number[] = [];
    for (let ty = 1; ty < WORLD_SIZE_TILES - 1; ty += 1) {
      const row = ty * WORLD_SIZE_TILES;
      for (let tx = 1; tx < WORLD_SIZE_TILES - 1; tx += 1) {
        if (tx >= 4 && tx <= 8 && ty >= 4 && ty <= 10) continue; // protect player_home & porch apron
        const idx = row + tx;
        if (tiles[idx] !== 'sidewalk') continue;
        let roadN = 0;
        if (tiles[idx - WORLD_SIZE_TILES] === 'road') roadN += 1;
        if (tiles[idx + WORLD_SIZE_TILES] === 'road') roadN += 1;
        if (tiles[idx - 1] === 'road') roadN += 1;
        if (tiles[idx + 1] === 'road') roadN += 1;
        if (roadN >= 3) toRoad.push(idx);
      }
    }
    if (toRoad.length === 0) break;
    for (const idx of toRoad) tiles[idx] = 'road';
  }
  const toSidewalk: number[] = [];
  const toGrass: number[] = [];
  for (let ty = 1; ty < WORLD_SIZE_TILES - 1; ty += 1) {
    const row = ty * WORLD_SIZE_TILES;
    for (let tx = 1; tx < WORLD_SIZE_TILES - 1; tx += 1) {
      if (tx >= 4 && tx <= 8 && ty >= 4 && ty <= 10) continue;
      const idx = row + tx;
      const cur = tiles[idx];
      if (cur !== 'sidewalk' && cur !== 'grass' && cur !== 'forest') continue;
      const n0 = tiles[idx - WORLD_SIZE_TILES]!;
      const n1 = tiles[idx + WORLD_SIZE_TILES]!;
      const n2 = tiles[idx - 1]!;
      const n3 = tiles[idx + 1]!;
      let roadN = 0;
      let swN = 0;
      let grassN = 0;
      for (const n of [n0, n1, n2, n3]) {
        if (n === 'road') roadN += 1;
        else if (n === 'sidewalk') swN += 1;
        else if (n === 'grass' || n === 'forest') grassN += 1;
      }
      if ((cur === 'grass' || cur === 'forest') && swN >= 3) {
        toSidewalk.push(idx);
      } else if (cur === 'sidewalk' && grassN >= 3 && roadN === 0) {
        toGrass.push(idx);
      }
    }
  }
  for (const idx of toSidewalk) tiles[idx] = 'sidewalk';
  for (const idx of toGrass) tiles[idx] = 'grass';

  // 5. Paint scenic parks in each city
  paintParkPatch(tiles, 30, 26, 5, 4); // Praça Aurora (Vila Aurora)
  paintParkPatch(tiles, 266, 48, 5, 4); // Mirante do Porto (Porto Sol)
  paintParkPatch(tiles, 130, 242, 6, 5); // Parque da Serra (Serra Verde)

  // 6. Stamp Fixed Key Landmarks (Home, Work, and 3 City Markets)
  // Player Home in Vila Aurora: (4..8, 4..8), door at (6, 9), Avenida Aurora right below at y=12..15
  stampPlayerHome(tiles, edges, furniture, buildings, rooms, WORLD_SIZE_TILES);
  markOccupied(occupiedMask, 3, 3, 9, 10);
  tiles[9 * WORLD_SIZE_TILES + 6] = 'sidewalk';
  tiles[10 * WORLD_SIZE_TILES + 6] = 'sidewalk';

  // Mercado da Esquina in Vila Aurora: (16..19, 4..7), door at (18, 8)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 16,
    slotLocalY: 4,
    kind: 'market_building',
    name: 'Mercado da Esquina',
    cityId: 'vila_aurora',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 15, 3, 20, 9);
  tiles[8 * WORLD_SIZE_TILES + 18] = 'sidewalk';
  tiles[9 * WORLD_SIZE_TILES + 18] = 'sidewalk';
  tiles[10 * WORLD_SIZE_TILES + 18] = 'sidewalk';

  // Seu Trabalho in Porto Sol: (232..236, 26..29), door at (234, 30)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 232,
    slotLocalY: 26,
    kind: 'work_building',
    name: 'Seu Trabalho',
    cityId: 'porto_sol',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 231, 25, 237, 31);
  tiles[30 * WORLD_SIZE_TILES + 234] = 'sidewalk';
  tiles[31 * WORLD_SIZE_TILES + 234] = 'sidewalk';
  tiles[32 * WORLD_SIZE_TILES + 234] = 'sidewalk';
  tiles[33 * WORLD_SIZE_TILES + 234] = 'sidewalk';

  // Mercado do Porto in Porto Sol: (232..235, 44..47), door at (234, 48)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 232,
    slotLocalY: 44,
    kind: 'market_building',
    name: 'Mercado do Porto',
    cityId: 'porto_sol',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 231, 43, 236, 49);
  tiles[48 * WORLD_SIZE_TILES + 234] = 'sidewalk';

  // Empório da Serra in Serra Verde: (158..161, 240..243), door at (160, 244)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 158,
    slotLocalY: 240,
    kind: 'market_building',
    name: 'Empório da Serra',
    cityId: 'serra_verde',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 157, 239, 162, 245);
  tiles[244 * WORLD_SIZE_TILES + 160] = 'sidewalk';

  // 6a. Commercial & Civic Buildings across Vila Aurora, Porto Sol, Serra Verde & Highways

  // 1. Padaria Pão Quente (Vila Aurora): (24..27, 6..9), door at (26, 10)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 24,
    slotLocalY: 6,
    kind: 'bakery',
    name: 'Padaria Pão Quente',
    cityId: 'vila_aurora',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 23, 5, 28, 11);
  tiles[10 * WORLD_SIZE_TILES + 26] = 'sidewalk';
  tiles[11 * WORLD_SIZE_TILES + 26] = 'sidewalk';

  // 2. Café Aurora (Vila Aurora): (18..21, 27..30), door at (20, 31)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 18,
    slotLocalY: 27,
    kind: 'cafe',
    name: 'Café Aurora',
    cityId: 'vila_aurora',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 17, 26, 22, 32);
  tiles[31 * WORLD_SIZE_TILES + 20] = 'sidewalk';

  // 3. Centro Cívico Aurora (Vila Aurora): (31..36, 7..10), door at (34, 11)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 31,
    slotLocalY: 7,
    kind: 'civic_hall',
    name: 'Centro Cívico Aurora',
    width: 6,
    height: 4,
    cityId: 'vila_aurora',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 30, 6, 37, 12);
  tiles[11 * WORLD_SIZE_TILES + 34] = 'sidewalk';
  tiles[12 * WORLD_SIZE_TILES + 34] = 'sidewalk';
  tiles[13 * WORLD_SIZE_TILES + 34] = 'sidewalk';

  // 4. Posto Sol (Vila Aurora highway corridor): (42..46, 11..13), door at (44, 14), forecourt (41..47, 14..16)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 42,
    slotLocalY: 11,
    kind: 'gas_station',
    name: 'Posto Sol',
    width: 5,
    height: 3,
    cityId: 'vila_aurora',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 41, 10, 47, 16);
  for (let ty = 14; ty <= 16; ty += 1) {
    for (let tx = 41; tx <= 47; tx += 1) {
      if (tiles[ty * WORLD_SIZE_TILES + tx] === 'grass') {
        tiles[ty * WORLD_SIZE_TILES + tx] = 'sidewalk';
      }
    }
  }

  // 4-bis. Posto da Serra (2nd highway gas station along Porto Sol <-> Serra Verde corridor):
  // (190..194, 174..176), door at (192, 177), forecourt (189..195, 177..179)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 190,
    slotLocalY: 174,
    kind: 'gas_station',
    name: 'Posto da Serra',
    width: 5,
    height: 3,
    cityId: 'serra_verde',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 189, 173, 196, 179);
  for (let ty = 177; ty <= 179; ty += 1) {
    for (let tx = 189; tx <= 198; tx += 1) {
      const idx = ty * WORLD_SIZE_TILES + tx;
      if (tiles[idx] === 'grass' || tiles[idx] === 'forest') {
        tiles[idx] = 'sidewalk';
      }
    }
  }

  // 5. Hospital Saúde Vital (Porto Sol): (249..255, 23..27), door at (252, 28)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 249,
    slotLocalY: 23,
    kind: 'clinic',
    name: 'Hospital Saúde Vital',
    width: 7,
    height: 5,
    cityId: 'porto_sol',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 249, 23, 255, 29);
  tiles[28 * WORLD_SIZE_TILES + 252] = 'sidewalk';
  tiles[29 * WORLD_SIZE_TILES + 252] = 'sidewalk';
  tiles[30 * WORLD_SIZE_TILES + 252] = 'sidewalk';

  // 6. Centro Comercial Porto Sol (Porto Sol): (258..263, 24..27), door at (261, 28)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 258,
    slotLocalY: 24,
    kind: 'office_plaza',
    name: 'Centro Comercial Porto Sol',
    width: 6,
    height: 4,
    cityId: 'porto_sol',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 257, 23, 264, 29);
  tiles[28 * WORLD_SIZE_TILES + 261] = 'sidewalk';
  tiles[29 * WORLD_SIZE_TILES + 261] = 'sidewalk';
  tiles[30 * WORLD_SIZE_TILES + 261] = 'sidewalk';

  // 7. Café do Cais (Porto Sol): (258..261, 56..59), door at (260, 60)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 258,
    slotLocalY: 56,
    kind: 'cafe',
    name: 'Café do Cais',
    cityId: 'porto_sol',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 257, 55, 262, 61);
  tiles[60 * WORLD_SIZE_TILES + 260] = 'sidewalk';
  tiles[61 * WORLD_SIZE_TILES + 260] = 'sidewalk';

  // 8. Livraria da Serra (Serra Verde): (122..125, 202..205), door at (124, 206)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 122,
    slotLocalY: 202,
    kind: 'bookstore',
    name: 'Livraria da Serra',
    cityId: 'serra_verde',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 121, 201, 126, 207);
  tiles[206 * WORLD_SIZE_TILES + 124] = 'sidewalk';
  tiles[207 * WORLD_SIZE_TILES + 124] = 'sidewalk';
  tiles[208 * WORLD_SIZE_TILES + 124] = 'sidewalk';

  // 9. Café da Serra (Serra Verde): (156..159, 218..221), door at (158, 222)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 156,
    slotLocalY: 218,
    kind: 'cafe',
    name: 'Café da Serra',
    cityId: 'serra_verde',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 155, 217, 160, 223);
  tiles[222 * WORLD_SIZE_TILES + 158] = 'sidewalk';

  // 10. Centro Comunitário da Serra (Serra Verde): (164..168, 218..221), door at (166, 222)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 164,
    slotLocalY: 218,
    kind: 'civic_hall',
    name: 'Centro Comunitário da Serra',
    width: 5,
    height: 4,
    cityId: 'serra_verde',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  });
  markOccupied(occupiedMask, 163, 217, 169, 223);
  tiles[222 * WORLD_SIZE_TILES + 166] = 'sidewalk';

  // 6b. Stamp paved commercial parking lots & aprons before residential houses
  for (const lot of COMMERCIAL_PARKING_LOTS) {
    for (let ty = lot.minTy; ty <= lot.maxTy; ty += 1) {
      for (let tx = lot.minTx; tx <= lot.maxTx; tx += 1) {
        const idx = ty * WORLD_SIZE_TILES + tx;
        if (tiles[idx] === 'grass') {
          tiles[idx] = 'sidewalk';
        }
      }
    }
    for (const apron of lot.apronTiles) {
      const idx = apron.ty * WORLD_SIZE_TILES + apron.tx;
      if (tiles[idx] === 'grass') {
        tiles[idx] = 'sidewalk';
      }
    }
    markOccupied(occupiedMask, lot.minTx, lot.minTy, lot.maxTx, lot.maxTy);
  }

  // 7. Place fixed, diverse neighbor houses using ALL 30 house layouts across the 3 cities!
  let layoutCursor = 0;

  // First guarantee a neighbor house right next door to the player in Vila Aurora
  const nextDoorLayout = HOUSE_LAYOUTS[3]!; // Casa de Bairro 5x4
  stampHouseLayoutOnGrid({
    minTx: 10,
    minTy: 4,
    layout: nextDoorLayout,
    palette: pickCityBuildingPalette('vila_aurora', 1),
    style: buildCityHouseVisualStyle('vila_aurora', 1),
    cityId: 'vila_aurora',
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
  });
  markOccupied(occupiedMask, 9, 3, 15, 9);
  tiles[8 * WORLD_SIZE_TILES + 12] = 'sidewalk';
  tiles[9 * WORLD_SIZE_TILES + 12] = 'sidewalk';

  // Systematically populate buildable lots inside each of the 3 city footprints
  // cycling through all 30 distinct layouts + city-specific architectural palettes.
  const cityHouseCounts: Record<CityId, number> = {
    vila_aurora: 0,
    porto_sol: 0,
    serra_verde: 0,
  };

  const roadSamplePoints: Array<{ x: number; y: number; clearance: number }> = [];
  for (const spline of FIXED_ROAD_SPLINES) {
    const sampled = sampleRoadSpline(spline.points, 24);
    const clearance = spline.halfWidth + 0.35;
    for (let i = 0; i < sampled.length; i += 1) {
      const pt = sampled[i]!;
      roadSamplePoints.push({ x: pt.x, y: pt.y, clearance });
    }
  }

  for (const city of FIXED_CITIES) {
    const startY = Math.max(3, city.minTy + 2);
    const endY = Math.min(WORLD_SIZE_TILES - 9, city.maxTy - 6);
    const startX = Math.max(3, city.minTx + 2);
    const endX = Math.min(WORLD_SIZE_TILES - 9, city.maxTx - 6);

    for (let ty = startY; ty <= endY; ty += 6) {
      for (let tx = startX; tx <= endX; tx += 6) {
        const layout = HOUSE_LAYOUTS[layoutCursor % HOUSE_LAYOUTS.length]!;
        if (
          !canPlaceHouse(
            tiles,
            occupiedMask,
            roadSamplePoints,
            tx,
            ty,
            layout.width,
            layout.height,
          )
        ) {
          continue;
        }

        const cityId = city.id;
        const cityIdx = cityHouseCounts[cityId];
        cityHouseCounts[cityId] += 1;
        const isVisitable =
          (cityId === 'vila_aurora' && cityIdx % 4 === 0 && cityIdx < 24) ||
          (cityId === 'porto_sol' && cityIdx % 5 === 0 && cityIdx < 30) ||
          (cityId === 'serra_verde' && cityIdx % 5 === 0 && cityIdx < 30);

        const palette = pickCityBuildingPalette(cityId, layoutCursor);
        const style = buildCityHouseVisualStyle(cityId, layoutCursor + 2);
        const fp = stampHouseLayoutOnGrid({
          minTx: tx,
          minTy: ty,
          layout,
          palette,
          style,
          cityId,
          doorKind: isVisitable ? 'door_closed' : 'door_locked',
          gridWidth: WORLD_SIZE_TILES,
          tiles,
          edges,
          furniture,
          buildings,
          rooms,
        });

        markOccupied(occupiedMask, tx - 1, ty - 1, tx + layout.width, ty + layout.height);

        // Pave front door walkway
        const dIdx = fp.doorTile.ty * WORLD_SIZE_TILES + fp.doorTile.tx;
        if (tiles[dIdx] === 'grass' || tiles[dIdx] === 'park') {
          tiles[dIdx] = 'sidewalk';
        }

        layoutCursor += 1;
      }
    }
  }

  // 7a-bis. Compute canonical crosswalk zones & stop-lines before streetscape generation (zero circular recursion)
  const roadIntersections = getRoadIntersectionPoints();
  const crosswalks = buildCanonicalCrosswalks(
    tiles,
    FIXED_ROAD_SPLINES,
    roadIntersections,
    FIXED_CITIES,
  );
  const stopLines = buildCanonicalStopLines(tiles, crosswalks);

  // 7b. Generate deterministic streetscape (road markings, parks, props, fences, parked vehicles, forests, micro-details)
  const { streetProps, decals, parkedVehicles } = generateStreetscape({
    tiles,
    buildings,
    pois,
    rooms,
    cities: FIXED_CITIES,
    roadIntersections,
    highwayMask: getHighwayTileMask(),
    crosswalks,
    stopLines,
  });
  const blockingPropTiles = new Set<string>(
    streetProps.filter((p) => p.blocksMovement).map((p) => tileKey(p.tx, p.ty)),
  );
  const parkedVehicleTiles = new Set<string>(
    parkedVehicles.map((v) => tileKey(v.tx, v.ty)),
  );

  // 8. Build single-pass O(N) spatial chunk buckets (chunks themselves are sliced lazily on demand)
  const buckets: FixedWorldChunkBuckets = {
    pois: new Map(),
    furniture: new Map(),
    buildings: new Map(),
    streetProps: new Map(),
    decals: new Map(),
    parkedVehicles: new Map(),
    edges: new Map(),
    rooms: new Map(),
  };

  for (const p of pois) {
    pushToChunkBucket(buckets.pois, tileToChunkCoord(p.tx), tileToChunkCoord(p.ty), p);
  }
  for (const f of furniture) {
    pushToChunkBucket(buckets.furniture, tileToChunkCoord(f.tx), tileToChunkCoord(f.ty), f);
  }
  for (const b of buildings) {
    pushToChunkBucket(buckets.buildings, tileToChunkCoord(b.minTx), tileToChunkCoord(b.minTy), b);
  }
  for (const prop of streetProps) {
    pushToChunkBucket(
      buckets.streetProps,
      tileToChunkCoord(prop.tx),
      tileToChunkCoord(prop.ty),
      prop,
    );
  }
  for (const d of decals) {
    pushToChunkBucket(buckets.decals, tileToChunkCoord(d.tx), tileToChunkCoord(d.ty), d);
  }
  for (const v of parkedVehicles) {
    pushToChunkBucket(buckets.parkedVehicles, tileToChunkCoord(v.tx), tileToChunkCoord(v.ty), v);
  }
  for (const [k, edge] of Object.entries(edges)) {
    const comma = k.indexOf(',');
    if (comma === -1) {
      continue;
    }
    const tx = Number(k.slice(0, comma));
    const ty = Number(k.slice(comma + 1));
    pushToChunkBucket(buckets.edges, tileToChunkCoord(tx), tileToChunkCoord(ty), [k, edge]);
  }
  for (const [k, room] of Object.entries(rooms)) {
    const comma = k.indexOf(',');
    if (comma === -1) {
      continue;
    }
    const tx = Number(k.slice(0, comma));
    const ty = Number(k.slice(comma + 1));
    pushToChunkBucket(buckets.rooms, tileToChunkCoord(tx), tileToChunkCoord(ty), [k, room]);
  }

  cachedChunkBuckets = buckets;
  const chunks = new Map<string, Chunk>();

  // 9. Precompute O(1) flat lookup grids
  const totalTiles = WORLD_SIZE_TILES * WORLD_SIZE_TILES;
  const walkableGrid = new Uint8Array(totalTiles);
  const interiorGrid = new Uint8Array(totalTiles);
  const buildingGrid = new Array<BuildingFootprint | null>(totalTiles).fill(null);
  const streetPropGrid = new Array<StreetProp | null>(totalTiles).fill(null);

  for (let idx = 0; idx < totalTiles; idx += 1) {
    if (isWalkableTileKind(tiles[idx] ?? 'grass')) {
      walkableGrid[idx] = 1;
    }
  }

  for (const k of Object.keys(rooms)) {
    const comma = k.indexOf(',');
    if (comma === -1) {
      continue;
    }
    const tx = Number(k.slice(0, comma));
    const ty = Number(k.slice(comma + 1));
    if (tx >= 0 && tx < WORLD_SIZE_TILES && ty >= 0 && ty < WORLD_SIZE_TILES) {
      interiorGrid[ty * WORLD_SIZE_TILES + tx] = 1;
    }
  }

  for (const prop of streetProps) {
    if (
      prop.blocksMovement &&
      prop.tx >= 0 &&
      prop.tx < WORLD_SIZE_TILES &&
      prop.ty >= 0 &&
      prop.ty < WORLD_SIZE_TILES
    ) {
      walkableGrid[prop.ty * WORLD_SIZE_TILES + prop.tx] = 0;
    }
  }

  for (const v of parkedVehicles) {
    if (v.tx >= 0 && v.tx < WORLD_SIZE_TILES && v.ty >= 0 && v.ty < WORLD_SIZE_TILES) {
      walkableGrid[v.ty * WORLD_SIZE_TILES + v.tx] = 0;
    }
  }

  for (const furn of furniture) {
    if (
      furn.tx >= 0 &&
      furn.tx < WORLD_SIZE_TILES &&
      furn.ty >= 0 &&
      furn.ty < WORLD_SIZE_TILES &&
      (furn.blocksMovement ?? isFurnitureBlockingMovement(furn.kind))
    ) {
      walkableGrid[furn.ty * WORLD_SIZE_TILES + furn.tx] = 0;
    }
  }

  for (const b of buildings) {
    const minTx = Math.max(0, b.minTx);
    const maxTx = Math.min(WORLD_SIZE_TILES - 1, b.maxTx);
    const minTy = Math.max(0, b.minTy);
    const maxTy = Math.min(WORLD_SIZE_TILES - 1, b.maxTy);
    for (let ty = minTy; ty <= maxTy; ty += 1) {
      const rowOffset = ty * WORLD_SIZE_TILES;
      for (let tx = minTx; tx <= maxTx; tx += 1) {
        if (buildingGrid[rowOffset + tx] === null) {
          buildingGrid[rowOffset + tx] = b;
        }
      }
    }
  }

  for (const prop of streetProps) {
    if (
      prop.tx >= 0 &&
      prop.tx < WORLD_SIZE_TILES &&
      prop.ty >= 0 &&
      prop.ty < WORLD_SIZE_TILES
    ) {
      const idx = prop.ty * WORLD_SIZE_TILES + prop.tx;
      if (streetPropGrid[idx] === null) {
        streetPropGrid[idx] = prop;
      }
    }
  }

  const furnitureGrid = new Array<FurnitureProp | null>(totalTiles).fill(null);
  for (const furn of furniture) {
    if (
      furn.tx >= 0 &&
      furn.tx < WORLD_SIZE_TILES &&
      furn.ty >= 0 &&
      furn.ty < WORLD_SIZE_TILES &&
      (furn.blocksMovement ?? isFurnitureBlockingMovement(furn.kind))
    ) {
      const idx = furn.ty * WORLD_SIZE_TILES + furn.tx;
      if (furnitureGrid[idx] === null) {
        furnitureGrid[idx] = furn;
      }
    }
  }

  const parkedVehicleGrid = new Array<ParkedVehicle | null>(totalTiles).fill(null);
  for (const vehicle of parkedVehicles) {
    if (
      vehicle.tx >= 0 &&
      vehicle.tx < WORLD_SIZE_TILES &&
      vehicle.ty >= 0 &&
      vehicle.ty < WORLD_SIZE_TILES
    ) {
      const idx = vehicle.ty * WORLD_SIZE_TILES + vehicle.tx;
      if (parkedVehicleGrid[idx] === null) {
        parkedVehicleGrid[idx] = vehicle;
      }
    }
  }

  cachedFixedWorld = {
    width: WORLD_SIZE_TILES,
    height: WORLD_SIZE_TILES,
    tiles,
    edges,
    furniture,
    buildings,
    pois,
    rooms,
    cities: FIXED_CITIES,
    rivers: FIXED_RIVER_SPLINES,
    chunks,
    streetProps,
    decals,
    parkedVehicles,
    crosswalks,
    stopLines,
    blockingPropTiles,
    parkedVehicleTiles,
    walkableGrid,
    interiorGrid,
    buildingGrid,
    streetPropGrid,
    furnitureGrid,
    parkedVehicleGrid,
  };

  return cachedFixedWorld;
}

/**
 * O(1) cached accessor for the world's single source of truth of canonical crosswalk zones.
 */
export function getCanonicalCrosswalks(): readonly CrosswalkZone[] {
  return getFixedWorld().crosswalks;
}

/**
 * O(1) cached accessor for the world's canonical stop-lines paired with intersection crosswalks.
 */
export function getCanonicalStopLines(): readonly StopLine[] {
  return getFixedWorld().stopLines;
}

export function createOutOfBoundsChunk(cx: number, cy: number): Chunk {
  return {
    cx,
    cy,
    tiles: new Array<TileKind>(CHUNK_SIZE * CHUNK_SIZE).fill('grass'),
    pois: [],
    edges: {},
    furniture: [],
    buildings: [],
    rooms: {},
    streetProps: [],
    decals: [],
    parkedVehicles: [],
  };
}

/**
 * Lazily slices and caches the base Chunk for (cx, cy) from the single-pass bucket maps.
 */
function getOrBuildBaseFixedChunk(cx: number, cy: number): Chunk | null {
  if (cx < 0 || cx >= WORLD_CHUNKS || cy < 0 || cy >= WORLD_CHUNKS) {
    return null;
  }
  const fixed = getFixedWorld();
  const key = chunkKey(cx, cy);
  const existing = fixed.chunks.get(key);
  if (existing) {
    return existing;
  }

  const buckets = cachedChunkBuckets!;
  const chunkTiles: TileKind[] = new Array<TileKind>(CHUNK_SIZE * CHUNK_SIZE);
  const originTx = cx * CHUNK_SIZE;
  const originTy = cy * CHUNK_SIZE;

  for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
    const srcRow = (originTy + ly) * WORLD_SIZE_TILES + originTx;
    const dstRow = ly * CHUNK_SIZE;
    for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
      chunkTiles[dstRow + lx] = fixed.tiles[srcRow + lx] ?? 'grass';
    }
  }

  const chunkEdges: Record<string, TileEdges> = {};
  const edgeEntries = buckets.edges.get(key);
  if (edgeEntries) {
    for (const [k, v] of edgeEntries) {
      chunkEdges[k] = { ...v };
    }
  }

  const chunkRooms: Record<string, RoomKind> = {};
  const roomEntries = buckets.rooms.get(key);
  if (roomEntries) {
    for (const [k, v] of roomEntries) {
      chunkRooms[k] = v;
    }
  }

  const built: Chunk = {
    cx,
    cy,
    tiles: chunkTiles,
    pois: buckets.pois.get(key) ?? [],
    edges: chunkEdges,
    furniture: buckets.furniture.get(key) ?? [],
    buildings: buckets.buildings.get(key) ?? [],
    rooms: chunkRooms,
    streetProps: buckets.streetProps.get(key) ?? [],
    decals: buckets.decals.get(key) ?? [],
    parkedVehicles: buckets.parkedVehicles.get(key) ?? [],
  };

  fixed.chunks.set(key, built);
  return built;
}

export function cloneFixedChunk(cx: number, cy: number): Chunk {
  const base = getOrBuildBaseFixedChunk(cx, cy);
  if (!base) {
    return createOutOfBoundsChunk(cx, cy);
  }
  const edgesCopy: Record<string, TileEdges> = {};
  for (const [k, v] of Object.entries(base.edges)) {
    edgesCopy[k] = { ...v };
  }
  return {
    cx: base.cx,
    cy: base.cy,
    tiles: [...base.tiles],
    pois: base.pois.map((p) => ({ ...p })),
    edges: edgesCopy,
    furniture: base.furniture.map((f) => ({ ...f })),
    buildings: base.buildings.map((b) => ({
      ...b,
      doorTile: { ...b.doorTile },
      style: b.style ? { ...b.style } : undefined,
      exterior: b.exterior
        ? {
            ...b.exterior,
            rooftopFeatures: b.exterior.rooftopFeatures
              ? [...b.exterior.rooftopFeatures]
              : undefined,
          }
        : undefined,
    })),
    rooms: { ...base.rooms },
    streetProps: base.streetProps.map((p) => ({
      ...p,
      metadata: p.metadata ? { ...p.metadata } : undefined,
    })),
    decals: base.decals.map((d) => ({ ...d })),
    parkedVehicles: base.parkedVehicles.map((v) => ({ ...v })),
  };
}

export function isInsideFixedWorld(tx: number, ty: number): boolean {
  return tx >= 0 && tx < WORLD_SIZE_TILES && ty >= 0 && ty < WORLD_SIZE_TILES;
}

/**
 * Returns the CityRegion whose urban bounding box contains (tx, ty), or null in rural/countryside areas.
 */
export function getCityContainingTile(tx: number, ty: number): CityRegion | null {
  for (const city of FIXED_CITIES) {
    if (tx >= city.minTx && tx <= city.maxTx && ty >= city.minTy && ty <= city.maxTy) {
      return city;
    }
  }
  return null;
}

/**
 * Returns the containing CityRegion if (tx, ty) is inside a city, otherwise the nearest city by center distance.
 */
export function getCityAtTile(tx: number, ty: number): CityRegion {
  const containing = getCityContainingTile(tx, ty);
  if (containing) {
    return containing;
  }
  let best = FIXED_CITIES[0]!;
  let bestDistSq = Infinity;
  for (const city of FIXED_CITIES) {
    const dx = tx - city.centerTx;
    const dy = ty - city.centerTy;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = city;
    }
  }
  return best;
}

export { tileToLocalCoord };
