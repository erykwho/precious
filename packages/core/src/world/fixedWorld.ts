import { stampPlayerHome } from './houseBlueprint.js';
import {
  HOUSE_LAYOUTS,
  HOUSE_PALETTES,
  buildHouseVisualStyle,
  stampCommercialBuilding,
  stampHouseLayoutOnGrid,
} from './houseCatalog.js';
import { COMMERCIAL_PARKING_LOTS, generateStreetscape } from './streetscape.js';
import {
  BuildingFootprint,
  CHUNK_SIZE,
  Chunk,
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
}

interface Point2D {
  x: number;
  y: number;
}

/**
 * Evaluates a smooth polyline using Catmull-Rom spline interpolation and paints
 * a wide road ribbon (4+ tiles wide so two cars fit comfortably).
 */
function paintCurvedRoad(tiles: TileKind[], points: ReadonlyArray<Point2D>, halfWidth = 2): void {
  if (points.length < 2) {
    return;
  }

  const samplesPerSegment = 48;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;

    for (let s = 0; s <= samplesPerSegment; s += 1) {
      const t = s / samplesPerSegment;
      const t2 = t * t;
      const t3 = t2 * t;

      const cx =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const cy =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);

      const ix = Math.round(cx);
      const iy = Math.round(cy);

      // Paint 4-tile-wide road disc (dx in -1..2, dy in -1..2 for halfWidth=2)
      const minOff = -Math.floor(halfWidth - 0.5);
      const maxOff = Math.ceil(halfWidth);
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
        if (kind === 'road' || kind === 'building' || kind === 'park') {
          return false;
        }
      }
    }
  }

  // Front door row must not be on a building or road
  const doorTy = minTy + height;
  for (let tx = minTx; tx < minTx + width; tx += 1) {
    const kind = tiles[doorTy * WORLD_SIZE_TILES + tx];
    if (kind === 'road' || kind === 'building') {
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
  // Main East-West Winding Boulevard: Vila Aurora <-> Porto Sol
  paintCurvedRoad(tiles, [
    { x: 2, y: 13 },
    { x: 18, y: 13 },
    { x: 34, y: 17 },
    { x: 48, y: 23 },
    { x: 64, y: 22 },
    { x: 80, y: 19 },
    { x: 93, y: 22 },
  ]);

  // West-South Winding Highway: Vila Aurora -> Serra Verde
  paintCurvedRoad(tiles, [
    { x: 13, y: 14 },
    { x: 11, y: 30 },
    { x: 17, y: 46 },
    { x: 24, y: 60 },
    { x: 34, y: 74 },
    { x: 52, y: 80 },
    { x: 74, y: 76 },
  ]);

  // East-South Curved Connector: Porto Sol -> Serra Verde
  paintCurvedRoad(tiles, [
    { x: 74, y: 21 },
    { x: 82, y: 38 },
    { x: 80, y: 56 },
    { x: 73, y: 75 },
  ]);

  // Vila Aurora curved inner loop (creates organic blocks)
  paintCurvedRoad(tiles, [
    { x: 12, y: 32 },
    { x: 28, y: 36 },
    { x: 42, y: 30 },
    { x: 47, y: 23 },
  ]);

  // Porto Sol diagonal avenue (creates trapezoidal/irregular blocks)
  paintCurvedRoad(tiles, [
    { x: 52, y: 4 },
    { x: 54, y: 22 },
    { x: 60, y: 40 },
    { x: 80, y: 42 },
  ]);

  // Serra Verde winding mountain boulevard & cross street
  paintCurvedRoad(tiles, [
    { x: 22, y: 56 },
    { x: 42, y: 53 },
    { x: 60, y: 59 },
    { x: 79, y: 57 },
  ]);
  paintCurvedRoad(tiles, [
    { x: 48, y: 54 },
    { x: 51, y: 70 },
    { x: 50, y: 92 },
  ]);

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
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    buildings,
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
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    buildings,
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
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    buildings,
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
    gridWidth: WORLD_SIZE_TILES,
    tiles,
    edges,
    buildings,
    pois,
  });
  markOccupied(occupiedMask, 55, 63, 60, 69);
  tiles[68 * WORLD_SIZE_TILES + 58] = 'sidewalk';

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
    palette: 'slate',
    style: buildHouseVisualStyle(1),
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
  // cycling through all 30 distinct layouts + diverse visual styles
  for (let ty = 3; ty <= WORLD_SIZE_TILES - 9; ty += 7) {
    for (let tx = 3; tx <= WORLD_SIZE_TILES - 9; tx += 7) {
      const layout = HOUSE_LAYOUTS[layoutCursor % HOUSE_LAYOUTS.length]!;
      if (!canPlaceHouse(tiles, occupiedMask, tx, ty, layout.width, layout.height)) {
        continue;
      }

      const palette = HOUSE_PALETTES[layoutCursor % HOUSE_PALETTES.length]!;
      const style = buildHouseVisualStyle(layoutCursor + 2);
      const fp = stampHouseLayoutOnGrid({
        minTx: tx,
        minTy: ty,
        layout,
        palette,
        style,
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
