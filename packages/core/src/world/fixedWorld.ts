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
    centerTx: 20,
    centerTy: 20,
    minTx: 0,
    minTy: 0,
    maxTx: 47,
    maxTy: 47,
  },
  {
    id: 'porto_sol',
    name: 'Porto Sol',
    description: 'Centro comercial dinâmico com avenidas largas e escritórios.',
    centerTx: 72,
    centerTy: 22,
    minTx: 48,
    minTy: 0,
    maxTx: 95,
    maxTy: 47,
  },
  {
    id: 'serra_verde',
    name: 'Serra Verde',
    description: 'Cidade serrana de ruas sinuosas, parques e casas diversas.',
    centerTx: 48,
    centerTy: 72,
    minTx: 0,
    minTy: 48,
    maxTx: 95,
    maxTy: 95,
  },
];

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
  chunks: Map<string, Chunk>;
  streetProps: StreetProp[];
  decals: GroundDecal[];
  parkedVehicles: ParkedVehicle[];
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
}

export interface RoadSplinePoint {
  x: number;
  y: number;
}

export interface RoadSplineSpec {
  id: string;
  points: ReadonlyArray<RoadSplinePoint>;
  halfWidth: number;
}

/**
 * Single source of truth for the 7 winding Catmull-Rom road splines across the 3 cities.
 * Used both for deterministic tile rasterization and smooth vector road/curb/sidewalk rendering.
 */
export const FIXED_ROAD_SPLINES: ReadonlyArray<RoadSplineSpec> = [
  {
    id: 'main_east_west',
    halfWidth: 2,
    points: [
      { x: 2, y: 13 },
      { x: 18, y: 13 },
      { x: 34, y: 17 },
      { x: 48, y: 23 },
      { x: 64, y: 22 },
      { x: 80, y: 19 },
      { x: 93, y: 22 },
    ],
  },
  {
    id: 'west_south_highway',
    halfWidth: 2,
    points: [
      { x: 13, y: 14 },
      { x: 11, y: 30 },
      { x: 17, y: 46 },
      { x: 24, y: 60 },
      { x: 34, y: 74 },
      { x: 52, y: 80 },
      { x: 74, y: 76 },
    ],
  },
  {
    id: 'east_south_connector',
    halfWidth: 2,
    points: [
      { x: 74, y: 21 },
      { x: 82, y: 38 },
      { x: 80, y: 56 },
      { x: 73, y: 75 },
    ],
  },
  {
    id: 'vila_aurora_loop',
    halfWidth: 2,
    points: [
      { x: 12, y: 32 },
      { x: 28, y: 36 },
      { x: 42, y: 30 },
      { x: 47, y: 23 },
    ],
  },
  {
    id: 'porto_sol_diagonal',
    halfWidth: 2,
    points: [
      { x: 52, y: 4 },
      { x: 54, y: 22 },
      { x: 60, y: 40 },
      { x: 80, y: 42 },
    ],
  },
  {
    id: 'serra_verde_boulevard',
    halfWidth: 2,
    points: [
      { x: 22, y: 56 },
      { x: 42, y: 53 },
      { x: 60, y: 59 },
      { x: 79, y: 57 },
    ],
  },
  {
    id: 'serra_verde_cross',
    halfWidth: 2,
    points: [
      { x: 48, y: 54 },
      { x: 51, y: 70 },
      { x: 50, y: 92 },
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

/**
 * Evaluates a smooth polyline using Catmull-Rom spline interpolation and paints
 * a wide road ribbon (4+ tiles wide so two cars fit comfortably).
 */
function paintCurvedRoad(
  tiles: TileKind[],
  points: ReadonlyArray<RoadSplinePoint>,
  halfWidth = 2,
): void {
  const samples = sampleRoadSpline(points, 48);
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
            tiles[ty * WORLD_SIZE_TILES + tx] = 'road';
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

  // Require 1-tile clearance around house + front door row
  for (let ty = minTy - 1; ty <= minTy + height + 1; ty += 1) {
    for (let tx = minTx - 1; tx <= minTx + width; tx += 1) {
      const idx = ty * WORLD_SIZE_TILES + tx;
      if (occupiedMask[idx] === 1) {
        return false;
      }
      const kind = tiles[idx];
      if (ty >= minTy && ty <= minTy + height - 1 && tx >= minTx && tx <= minTx + width - 1) {
        if (
          kind === 'road' ||
          kind === 'building' ||
          kind === 'park' ||
          (kind !== undefined && isInteriorFloorTile(kind))
        ) {
          return false;
        }
      }
    }
  }

  // Front door row must not be on a building, interior floor, or road
  const doorTy = minTy + height;
  for (let tx = minTx; tx < minTx + width; tx += 1) {
    const kind = tiles[doorTy * WORLD_SIZE_TILES + tx];
    if (
      kind === 'road' ||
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

/**
 * Builds (and caches) the fixed 96x96 3-city world map:
 * - Vila Aurora (NW): Player Home, Mercado da Esquina, curved residential avenues
 * - Porto Sol (NE): Player Workplace, Mercado do Porto, wide commercial boulevards
 * - Serra Verde (S): Empório da Serra, winding mountain roads, central park
 * - 30 distinct house layouts distributed across all 3 cities with rich visual styles.
 */
export function getFixedWorld(): FixedWorldData {
  if (cachedFixedWorld) {
    return cachedFixedWorld;
  }

  const total = WORLD_SIZE_TILES * WORLD_SIZE_TILES;
  const tiles: TileKind[] = new Array<TileKind>(total).fill('grass');
  const edges: Record<string, TileEdges> = {};
  const furniture: FurnitureProp[] = [];
  const buildings: BuildingFootprint[] = [];
  const pois: Poi[] = [];
  const rooms: Record<string, RoomKind> = {};
  const occupiedMask = new Uint8Array(total);

  // 1. Paint wide (4-tile) curved & winding roads connecting the 3 cities + irregular blocks
  for (const spline of FIXED_ROAD_SPLINES) {
    paintCurvedRoad(tiles, spline.points, spline.halfWidth);
  }

  // 2. Paint 2-tile-wide sidewalks bordering every road
  const roadCoords: Array<[number, number]> = [];
  for (let ty = 0; ty < WORLD_SIZE_TILES; ty += 1) {
    for (let tx = 0; tx < WORLD_SIZE_TILES; tx += 1) {
      if (tiles[ty * WORLD_SIZE_TILES + tx] === 'road') {
        roadCoords.push([tx, ty]);
      }
    }
  }
  for (const [rx, ry] of roadCoords) {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const tx = rx + dx;
        const ty = ry + dy;
        if (tx >= 0 && tx < WORLD_SIZE_TILES && ty >= 0 && ty < WORLD_SIZE_TILES) {
          const idx = ty * WORLD_SIZE_TILES + tx;
          if (tiles[idx] === 'grass') {
            tiles[idx] = 'sidewalk';
          }
        }
      }
    }
  }

  // 3. Paint scenic parks in each city
  paintParkPatch(tiles, 30, 26, 5, 4); // Praça Aurora
  paintParkPatch(tiles, 70, 34, 5, 4); // Mirante do Porto
  paintParkPatch(tiles, 38, 66, 6, 5); // Parque da Serra

  // 4. Stamp Fixed Key Landmarks (Home, Work, and 3 City Markets)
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

  // Seu Trabalho in Porto Sol: (62..66, 12..15), door at (64, 16)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 62,
    slotLocalY: 12,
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
  markOccupied(occupiedMask, 61, 11, 67, 17);
  tiles[16 * WORLD_SIZE_TILES + 64] = 'sidewalk';
  tiles[17 * WORLD_SIZE_TILES + 64] = 'sidewalk';
  tiles[18 * WORLD_SIZE_TILES + 64] = 'sidewalk';

  // Mercado do Porto in Porto Sol: (70..73, 28..31), door at (72, 32)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 70,
    slotLocalY: 28,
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
  markOccupied(occupiedMask, 69, 27, 74, 33);
  tiles[32 * WORLD_SIZE_TILES + 72] = 'sidewalk';

  // Empório da Serra in Serra Verde: (56..59, 64..67), door at (58, 68)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 56,
    slotLocalY: 64,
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
  markOccupied(occupiedMask, 55, 63, 60, 69);
  tiles[68 * WORLD_SIZE_TILES + 58] = 'sidewalk';

  // 4a. M2 New Commercial & Civic Buildings across Vila Aurora, Porto Sol, Serra Verde & Highway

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

  // 4. Posto Sol (Vila Aurora highway border): (42..46, 14..16), door at (44, 17)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 42,
    slotLocalY: 14,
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
  markOccupied(occupiedMask, 41, 13, 47, 19);
  for (let ty = 17; ty <= 19; ty += 1) {
    for (let tx = 41; tx <= 47; tx += 1) {
      if (tiles[ty * WORLD_SIZE_TILES + tx] === 'grass') {
        tiles[ty * WORLD_SIZE_TILES + tx] = 'sidewalk';
      }
    }
  }

  // 5. Clínica Saúde Vital (Porto Sol): (73..77, 12..15), door at (75, 16)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 73,
    slotLocalY: 12,
    kind: 'clinic',
    name: 'Clínica Saúde Vital',
    width: 5,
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
  markOccupied(occupiedMask, 72, 11, 78, 17);
  tiles[16 * WORLD_SIZE_TILES + 75] = 'sidewalk';

  // 6. Centro Comercial Porto Sol (Porto Sol): (80..85, 11..14), door at (83, 15)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 80,
    slotLocalY: 11,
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
  markOccupied(occupiedMask, 79, 10, 86, 16);
  tiles[15 * WORLD_SIZE_TILES + 83] = 'sidewalk';
  tiles[16 * WORLD_SIZE_TILES + 83] = 'sidewalk';

  // 7. Café do Cais (Porto Sol): (61..64, 34..37), door at (63, 38)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 61,
    slotLocalY: 34,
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
  markOccupied(occupiedMask, 60, 33, 65, 39);
  tiles[38 * WORLD_SIZE_TILES + 63] = 'sidewalk';

  // 8. Livraria da Serra (Serra Verde): (28..31, 48..51), door at (30, 52)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 28,
    slotLocalY: 48,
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
  markOccupied(occupiedMask, 27, 47, 32, 53);
  tiles[52 * WORLD_SIZE_TILES + 30] = 'sidewalk';

  // 9. Café da Serra (Serra Verde): (56..59, 52..55), door at (58, 56)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 56,
    slotLocalY: 52,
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
  markOccupied(occupiedMask, 55, 51, 60, 57);
  tiles[56 * WORLD_SIZE_TILES + 58] = 'sidewalk';

  // 10. Centro Comunitário da Serra (Serra Verde): (64..68, 52..55), door at (66, 56)
  stampCommercialBuilding({
    originTx: 0,
    originTy: 0,
    slotLocalX: 64,
    slotLocalY: 52,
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
  markOccupied(occupiedMask, 63, 51, 69, 57);
  tiles[56 * WORLD_SIZE_TILES + 66] = 'sidewalk';

  // 4b. Stamp paved commercial parking lots & aprons before residential houses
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

  // 5. Place fixed, diverse neighbor houses using ALL 30 house layouts across the 3 cities!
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

  // Systematically populate buildable lots across Vila Aurora, Porto Sol, and Serra Verde
  // cycling through all 30 distinct layouts + city-specific architectural palettes.
  // Curated ~14 neighbor houses distributed across all 3 cities are enterable ('door_closed'),
  // while neighbor_house:10,4 and the remaining houses stay 'door_locked'.
  const cityHouseCounts: Record<CityId, number> = {
    vila_aurora: 0,
    porto_sol: 0,
    serra_verde: 0,
  };

  for (let ty = 3; ty <= WORLD_SIZE_TILES - 9; ty += 7) {
    for (let tx = 3; tx <= WORLD_SIZE_TILES - 9; tx += 7) {
      const layout = HOUSE_LAYOUTS[layoutCursor % HOUSE_LAYOUTS.length]!;
      if (!canPlaceHouse(tiles, occupiedMask, tx, ty, layout.width, layout.height)) {
        continue;
      }

      const cityId = getCityAtTile(tx, ty).id;
      const cityIdx = cityHouseCounts[cityId];
      cityHouseCounts[cityId] += 1;
      const isVisitable =
        (cityId === 'vila_aurora' && cityIdx % 3 === 0) ||
        (cityId === 'porto_sol' && cityIdx % 3 === 0) ||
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

  // 5b. Generate deterministic streetscape (road markings, parks, props, fences, parked vehicles, micro-details)
  const { streetProps, decals, parkedVehicles } = generateStreetscape({
    tiles,
    buildings,
    pois,
    rooms,
    cities: FIXED_CITIES,
  });
  const blockingPropTiles = new Set<string>(
    streetProps.filter((p) => p.blocksMovement).map((p) => tileKey(p.tx, p.ty)),
  );
  const parkedVehicleTiles = new Set<string>(
    parkedVehicles.map((v) => tileKey(v.tx, v.ty)),
  );

  // 6. Slice the 96x96 fixed world into 4x4 = 16 chunks of 24x24 for fast chunked rendering
  const chunks = new Map<string, Chunk>();
  for (let cy = 0; cy < WORLD_CHUNKS; cy += 1) {
    for (let cx = 0; cx < WORLD_CHUNKS; cx += 1) {
      const chunkTiles: TileKind[] = new Array<TileKind>(CHUNK_SIZE * CHUNK_SIZE);
      const chunkEdges: Record<string, TileEdges> = {};
      const chunkRooms: Record<string, RoomKind> = {};
      const originTx = cx * CHUNK_SIZE;
      const originTy = cy * CHUNK_SIZE;

      for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
        for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
          const tx = originTx + lx;
          const ty = originTy + ly;
          chunkTiles[ly * CHUNK_SIZE + lx] = tiles[ty * WORLD_SIZE_TILES + tx] ?? 'grass';
          const key = tileKey(tx, ty);
          if (edges[key]) {
            chunkEdges[key] = { ...edges[key]! };
          }
          if (rooms[key]) {
            chunkRooms[key] = rooms[key]!;
          }
        }
      }

      const chunkPois = pois.filter(
        (p) => tileToChunkCoord(p.tx) === cx && tileToChunkCoord(p.ty) === cy,
      );
      const chunkFurniture = furniture.filter(
        (f) => tileToChunkCoord(f.tx) === cx && tileToChunkCoord(f.ty) === cy,
      );
      // Include any building whose origin falls in this chunk
      const chunkBuildings = buildings.filter(
        (b) => tileToChunkCoord(b.minTx) === cx && tileToChunkCoord(b.minTy) === cy,
      );
      const chunkStreetProps = streetProps.filter(
        (p) => tileToChunkCoord(p.tx) === cx && tileToChunkCoord(p.ty) === cy,
      );
      const chunkDecals = decals.filter(
        (d) => tileToChunkCoord(d.tx) === cx && tileToChunkCoord(d.ty) === cy,
      );
      const chunkParkedVehicles = parkedVehicles.filter(
        (v) => tileToChunkCoord(v.tx) === cx && tileToChunkCoord(v.ty) === cy,
      );

      chunks.set(chunkKey(cx, cy), {
        cx,
        cy,
        tiles: chunkTiles,
        pois: chunkPois,
        edges: chunkEdges,
        furniture: chunkFurniture,
        buildings: chunkBuildings,
        rooms: chunkRooms,
        streetProps: chunkStreetProps,
        decals: chunkDecals,
        parkedVehicles: chunkParkedVehicles,
      });
    }
  }

  const totalTiles = WORLD_SIZE_TILES * WORLD_SIZE_TILES;
  const walkableGrid = new Uint8Array(totalTiles);
  const interiorGrid = new Uint8Array(totalTiles);
  const buildingGrid = new Array<BuildingFootprint | null>(totalTiles).fill(null);
  const streetPropGrid = new Array<StreetProp | null>(totalTiles).fill(null);

  for (let ty = 0; ty < WORLD_SIZE_TILES; ty += 1) {
    const rowOffset = ty * WORLD_SIZE_TILES;
    for (let tx = 0; tx < WORLD_SIZE_TILES; tx += 1) {
      const idx = rowOffset + tx;
      const key = tileKey(tx, ty);
      if (rooms[key] !== undefined) {
        interiorGrid[idx] = 1;
      }
      if (
        isWalkableTileKind(tiles[idx] ?? 'grass') &&
        !blockingPropTiles.has(key) &&
        !parkedVehicleTiles.has(key)
      ) {
        walkableGrid[idx] = 1;
      }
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
    chunks,
    streetProps,
    decals,
    parkedVehicles,
    blockingPropTiles,
    parkedVehicleTiles,
    walkableGrid,
    interiorGrid,
    buildingGrid,
    streetPropGrid,
  };

  return cachedFixedWorld;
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

export function cloneFixedChunk(cx: number, cy: number): Chunk {
  const fixed = getFixedWorld();
  const base = fixed.chunks.get(chunkKey(cx, cy));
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

export function getCityAtTile(tx: number, ty: number): CityRegion {
  for (const city of FIXED_CITIES) {
    if (tx >= city.minTx && tx <= city.maxTx && ty >= city.minTy && ty <= city.maxTy) {
      return city;
    }
  }
  return FIXED_CITIES[0]!;
}

export { tileToLocalCoord };
