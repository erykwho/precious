import { getStreetPropCollider, getVehicleDimensions } from '../physics/colliders.js';
import { hashCoords } from '../rng/prng.js';
import type { CrosswalkZone, StopLine } from './crosswalks.js';
import {
  BuildingFootprint,
  CardinalFacing,
  CityId,
  CityRegion,
  GroundDecal,
  ParkedVehicle,
  ParkedVehicleKind,
  Poi,
  RoomKind,
  StreetProp,
  StreetPropKind,
  TileCoord,
  TileKind,
  TrafficLightAxis,
  TrafficLightPhase,
  WORLD_SIZE_TILES,
  isDrivableRoadTile,
  isInteriorFloorTile,
  isResidentialBuildingKind,
  isWalkableTileKind,
  tileKey,
} from './types.js';

/** Full deterministic traffic light cycle in game minutes (4.0 min = 10s at 1x) */
export const TRAFFIC_LIGHT_CYCLE_MINUTES = 4.0;

/**
 * Pure deterministic traffic light phase calculator (INV-ARCH-01 / INV-ARCH-02).
 * Includes a 0.1-minute all-red clearance interval between orthogonal phases so
 * 'ns' and 'ew' are NEVER simultaneously 'green'.
 */
export function getTrafficLightPhase(
  elapsedMinutes: number,
  axis: TrafficLightAxis,
): TrafficLightPhase {
  if (!Number.isFinite(elapsedMinutes)) {
    return axis === 'ns' ? 'green' : 'red';
  }
  const t =
    ((elapsedMinutes % TRAFFIC_LIGHT_CYCLE_MINUTES) + TRAFFIC_LIGHT_CYCLE_MINUTES) %
    TRAFFIC_LIGHT_CYCLE_MINUTES;
  if (axis === 'ns') {
    if (t < 1.6) return 'green';
    if (t < 1.9) return 'yellow';
    return 'red';
  }
  if (t < 2.0) return 'red';
  if (t < 3.6) return 'green';
  if (t < 3.9) return 'yellow';
  return 'red';
}

export interface CommercialParkingLotDef {
  id: string;
  cityId: CityId;
  minTx: number;
  minTy: number;
  maxTx: number;
  maxTy: number;
  apronTiles: ReadonlyArray<TileCoord>;
  stallFacing: CardinalFacing;
}

export const COMMERCIAL_PARKING_LOTS: ReadonlyArray<CommercialParkingLotDef> = [
  {
    id: 'lot_mercado_esquina',
    cityId: 'vila_aurora',
    minTx: 20,
    minTy: 5,
    maxTx: 22,
    maxTy: 8,
    apronTiles: [
      { tx: 20, ty: 9 },
      { tx: 21, ty: 9 },
      { tx: 22, ty: 9 },
    ],
    stallFacing: 'S',
  },
  {
    id: 'lot_work',
    cityId: 'porto_sol',
    minTx: 237,
    minTy: 27,
    maxTx: 240,
    maxTy: 30,
    apronTiles: [
      { tx: 237, ty: 31 },
      { tx: 238, ty: 31 },
      { tx: 239, ty: 31 },
      { tx: 240, ty: 31 },
    ],
    stallFacing: 'S',
  },
  {
    id: 'lot_mercado_porto',
    cityId: 'porto_sol',
    minTx: 228,
    minTy: 44,
    maxTx: 231,
    maxTy: 46,
    apronTiles: [
      { tx: 228, ty: 43 },
      { tx: 229, ty: 43 },
      { tx: 230, ty: 43 },
      { tx: 231, ty: 43 },
    ],
    stallFacing: 'N',
  },
  {
    id: 'lot_emporio_serra',
    cityId: 'serra_verde',
    minTx: 162,
    minTy: 240,
    maxTx: 165,
    maxTy: 243,
    apronTiles: [
      { tx: 162, ty: 239 },
      { tx: 163, ty: 239 },
      { tx: 164, ty: 239 },
      { tx: 165, ty: 239 },
    ],
    stallFacing: 'N',
  },
];

export interface StreetscapeInput {
  tiles: ReadonlyArray<TileKind>;
  buildings: ReadonlyArray<BuildingFootprint>;
  pois: ReadonlyArray<Poi>;
  rooms: Readonly<Record<string, RoomKind>>;
  cities: ReadonlyArray<CityRegion>;
  roadIntersections?: ReadonlyArray<{ x: number; y: number }>;
  highwayMask?: Uint8Array;
  crosswalks?: ReadonlyArray<CrosswalkZone>;
  stopLines?: ReadonlyArray<StopLine>;
}

export interface StreetscapeResult {
  streetProps: StreetProp[];
  decals: GroundDecal[];
  parkedVehicles: ParkedVehicle[];
}

const SOLID_PROP_KINDS = new Set<StreetPropKind>([
  'dumpster',
  'bus_stop',
  'fountain',
  'gazebo',
  'pond',
  'park_tree',
  'pine_tree',
  'flowering_tree',
  'oak_tree',
  'birch_tree',
  'wood_fence',
  'iron_fence',
  'brick_wall',
  'hedge',
  'planter',
  'bench',
  'notice_board',
  'fuel_pump',
  'vending_machine',
  'atm',
  'water_fountain',
]);

const INTERACTIVE_PROP_KINDS = new Set<StreetPropKind>([
  'bench',
  'bus_stop',
  'mailbox',
  'trash_bin',
  'dumpster',
  'fountain',
  'notice_board',
  'fuel_pump',
  'vending_machine',
  'atm',
  'water_fountain',
]);

const FRONT_CLEARANCE_PROP_KINDS = new Set<StreetPropKind>([
  'vending_machine',
  'atm',
  'notice_board',
  'fuel_pump',
  'bench',
]);

const VEHICLE_COLORS: ReadonlyArray<number> = [
  0x2f527a, // Navy blue
  0x8c2d38, // Burgundy
  0xb8c0c8, // Silver
  0x2f6b48, // Forest green
  0xd8cfb8, // Sand beige
  0xe2b72f, // Taxi yellow
  0xe6eaee, // Pearl white
  0x3a404a, // Charcoal gray
];

const CARDINALS: ReadonlyArray<{ dx: number; dy: number; facing: CardinalFacing; rot: number }> = [
  { dx: 0, dy: -1, facing: 'N', rot: 0 },
  { dx: 1, dy: 0, facing: 'E', rot: 90 },
  { dx: 0, dy: 1, facing: 'S', rot: 180 },
  { dx: -1, dy: 0, facing: 'W', rot: 270 },
];

class SpatialPointGrid {
  private readonly cellSize: number;
  private readonly cells = new Map<number, TileCoord[]>();
  private count = 0;

  constructor(cellSize: number) {
    this.cellSize = Math.max(1, cellSize);
  }

  public get size(): number {
    return this.count;
  }

  private cellKey(cx: number, cy: number): number {
    return (cy + 1024) * 2048 + (cx + 1024);
  }

  public isFarEnough(tx: number, ty: number, minManhattanDist: number): boolean {
    const r = Math.ceil(minManhattanDist / this.cellSize);
    const cx = Math.floor(tx / this.cellSize);
    const cy = Math.floor(ty / this.cellSize);
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        const bucket = this.cells.get(this.cellKey(cx + dx, cy + dy));
        if (!bucket) {
          continue;
        }
        for (const p of bucket) {
          if (Math.abs(p.tx - tx) + Math.abs(p.ty - ty) < minManhattanDist) {
            return false;
          }
        }
      }
    }
    return true;
  }

  public isFarEnoughChebyshev(tx: number, ty: number, minChebyshevDist: number): boolean {
    const r = Math.ceil(minChebyshevDist / this.cellSize);
    const cx = Math.floor(tx / this.cellSize);
    const cy = Math.floor(ty / this.cellSize);
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        const bucket = this.cells.get(this.cellKey(cx + dx, cy + dy));
        if (!bucket) {
          continue;
        }
        for (const p of bucket) {
          if (Math.max(Math.abs(p.tx - tx), Math.abs(p.ty - ty)) < minChebyshevDist) {
            return false;
          }
        }
      }
    }
    return true;
  }

  public add(tx: number, ty: number): void {
    const cx = Math.floor(tx / this.cellSize);
    const cy = Math.floor(ty / this.cellSize);
    const key = this.cellKey(cx, cy);
    let bucket = this.cells.get(key);
    if (!bucket) {
      bucket = [];
      this.cells.set(key, bucket);
    }
    bucket.push({ tx, ty });
    this.count += 1;
  }
}

class TileBitMask {
  private readonly bits = new Uint8Array(WORLD_SIZE_TILES * WORLD_SIZE_TILES);

  public add(tx: number, ty: number): void {
    if (tx >= 0 && tx < WORLD_SIZE_TILES && ty >= 0 && ty < WORLD_SIZE_TILES) {
      this.bits[ty * WORLD_SIZE_TILES + tx] = 1;
    }
  }

  public has(tx: number, ty: number): boolean {
    if (tx < 0 || tx >= WORLD_SIZE_TILES || ty < 0 || ty >= WORLD_SIZE_TILES) {
      return false;
    }
    return this.bits[ty * WORLD_SIZE_TILES + tx] === 1;
  }

  public delete(tx: number, ty: number): void {
    if (tx >= 0 && tx < WORLD_SIZE_TILES && ty >= 0 && ty < WORLD_SIZE_TILES) {
      this.bits[ty * WORLD_SIZE_TILES + tx] = 0;
    }
  }
}

function inBounds(tx: number, ty: number): boolean {
  return tx >= 0 && tx < WORLD_SIZE_TILES && ty >= 0 && ty < WORLD_SIZE_TILES;
}

function getTile(tiles: ReadonlyArray<TileKind>, tx: number, ty: number): TileKind | null {
  if (!inBounds(tx, ty)) {
    return null;
  }
  return tiles[ty * WORLD_SIZE_TILES + tx] ?? null;
}

function getContainingCity(cities: ReadonlyArray<CityRegion>, tx: number, ty: number): CityRegion | null {
  for (const c of cities) {
    if (tx >= c.minTx && tx <= c.maxTx && ty >= c.minTy && ty <= c.maxTy) {
      return c;
    }
  }
  return null;
}

function getCityId(cities: ReadonlyArray<CityRegion>, tx: number, ty: number): CityId {
  const containing = getContainingCity(cities, tx, ty);
  if (containing) {
    return containing.id;
  }
  let best = cities[0];
  let bestDistSq = Infinity;
  for (const c of cities) {
    const dx = tx - c.centerTx;
    const dy = ty - c.centerTy;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = c;
    }
  }
  return best?.id ?? 'vila_aurora';
}

function getCityName(cities: ReadonlyArray<CityRegion>, cityId: CityId): string {
  return cities.find((c) => c.id === cityId)?.name ?? 'Vila Aurora';
}

function isTileWalkableBase(kind: TileKind | null): boolean {
  return kind !== null && isWalkableTileKind(kind);
}

function buildProtectedTiles(
  buildings: ReadonlyArray<BuildingFootprint>,
  pois: ReadonlyArray<Poi>,
): TileBitMask {
  const protectedTiles = new TileBitMask();

  // 1. Player home spawn & front corridor: x in 4..9, y in 8..11
  for (let ty = 8; ty <= 11; ty += 1) {
    for (let tx = 4; tx <= 9; tx += 1) {
      protectedTiles.add(tx, ty);
    }
  }

  // 2. Player car spawn & test zone: x in 4..18, y in 12..15
  for (let ty = 12; ty <= 15; ty += 1) {
    for (let tx = 4; tx <= 18; tx += 1) {
      protectedTiles.add(tx, ty);
    }
  }

  // 3. Commercial entrance approaches & gas station drive-through lanes
  for (const b of buildings) {
    if (b.kind === 'gas_station') {
      const cx = b.doorTile.tx;
      for (let ty = b.doorTile.ty; ty <= b.doorTile.ty + 2; ty += 1) {
        protectedTiles.add(cx, ty);
      }
    } else if (!isResidentialBuildingKind(b.kind)) {
      for (let dy = 0; dy <= 2; dy += 1) {
        protectedTiles.add(b.doorTile.tx, b.doorTile.ty + dy);
      }
    }
  }

  // 4. Every building's doorTile and immediate front/side clearance
  for (const b of buildings) {
    const { tx: dx, ty: dy } = b.doorTile;
    protectedTiles.add(dx, dy);
    protectedTiles.add(dx, dy + 1);
    protectedTiles.add(dx - 1, dy);
    protectedTiles.add(dx + 1, dy);
  }

  // 5. Every POI tile
  for (const p of pois) {
    protectedTiles.add(p.tx, p.ty);
  }

  return protectedTiles;
}

/**
 * Pure deterministic streetscape generator for the fixed 288x288 3-city world.
 * Generates road markings, parking lots, driveways, rich city parks, street furniture,
 * perimeter fences/hedges with open front gates, ambient parked vehicles, forest flora,
 * and ground micro-details.
 */
export function generateStreetscape(input: StreetscapeInput): StreetscapeResult {
  const { tiles, buildings, pois, cities } = input;
  const streetProps: StreetProp[] = [];
  const decals: GroundDecal[] = [];
  const parkedVehicles: ParkedVehicle[] = [];

  const protectedTiles = buildProtectedTiles(buildings, pois);
  const occupiedPropTiles = new TileBitMask();
  const occupiedSolidPropTiles = new TileBitMask();
  const interactiveFrontTiles = new TileBitMask();
  const occupiedVehicleTiles = new TileBitMask();
  const placedVehicles: Array<{ tx: number; ty: number; rx: number; ry: number }> = [];
  let propColliderMap: Map<number, StreetProp[]> | null = null;
  const ensurePropColliderMap = (): Map<number, StreetProp[]> => {
    if (propColliderMap) {
      return propColliderMap;
    }
    propColliderMap = new Map<number, StreetProp[]>();
    for (let i = 0; i < streetProps.length; i += 1) {
      const p = streetProps[i]!;
      if (p.kind === 'bush_cluster') continue;
      const k = p.ty * WORLD_SIZE_TILES + p.tx;
      const list = propColliderMap.get(k);
      if (list) {
        list.push(p);
      } else {
        propColliderMap.set(k, [p]);
      }
    }
    return propColliderMap;
  };
  const crosswalkTiles = new Set<string>();
  const crosswalkCurbTiles = new TileBitMask();
  const roadMarkedTiles = new TileBitMask();
  const sidewalkMarkedTiles = new TileBitMask();
  const groundPavedTiles = new TileBitMask();
  const drivewayTiles = new TileBitMask();
  const drivewayCandidates: Array<{ tx: number; ty: number; facing: CardinalFacing; cityId: CityId }> = [];

  const getFrontTile = (tx: number, ty: number, facing: CardinalFacing): { tx: number; ty: number } => {
    const d = CARDINALS.find((c) => c.facing === facing) ?? CARDINALS[2]!;
    return { tx: tx + d.dx, ty: ty + d.dy };
  };
  const reserveFrontTile = (tx: number, ty: number, facing: CardinalFacing): void => {
    const front = getFrontTile(tx, ty, facing);
    if (inBounds(front.tx, front.ty)) {
      interactiveFrontTiles.add(front.tx, front.ty);
    }
  };

  const buildingOccupied = new TileBitMask();
  for (const b of buildings) {
    for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
      for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
        buildingOccupied.add(tx, ty);
      }
    }
  }

  let propSeq = 0;
  let vehicleSeq = 0;

  const tryAddProp = (
    kind: StreetPropKind,
    tx: number,
    ty: number,
    facing: CardinalFacing,
    label: string,
    options?: { allowProtectedIfNonBlocking?: boolean; metadata?: Record<string, string | number | boolean> },
  ): boolean => {
    if (!inBounds(tx, ty)) {
      return false;
    }
    if (occupiedPropTiles.has(tx, ty) || occupiedVehicleTiles.has(tx, ty) || buildingOccupied.has(tx, ty)) {
      return false;
    }
    const tile = getTile(tiles, tx, ty);
    if (
      tile === null ||
      !isTileWalkableBase(tile) ||
      isDrivableRoadTile(tile) ||
      isInteriorFloorTile(tile)
    ) {
      return false;
    }
    const blocksMovement = SOLID_PROP_KINDS.has(kind);
    if (crosswalkCurbTiles.has(tx, ty)) {
      return false;
    }
    if (blocksMovement && interactiveFrontTiles.has(tx, ty)) {
      return false;
    }
    if (protectedTiles.has(tx, ty)) {
      if (blocksMovement || !options?.allowProtectedIfNonBlocking) {
        return false;
      }
    }
    occupiedPropTiles.add(tx, ty);
    if (blocksMovement) {
      occupiedSolidPropTiles.add(tx, ty);
    }
    if (FRONT_CLEARANCE_PROP_KINDS.has(kind)) {
      reserveFrontTile(tx, ty, facing);
    }
    propSeq += 1;
    streetProps.push({
      id: `prop:${kind}:${propSeq}`,
      kind,
      tx,
      ty,
      facing,
      cityId: getCityId(cities, tx, ty),
      blocksMovement,
      interactive: INTERACTIVE_PROP_KINDS.has(kind),
      label,
      metadata: options?.metadata,
    });
    return true;
  };

  const tryAddVehicle = (
    kind: ParkedVehicleKind,
    tx: number,
    ty: number,
    facing: CardinalFacing,
    color: number,
  ): boolean => {
    const dims = getVehicleDimensions(kind);
    const halfL = dims.axleOffset + dims.radius;
    const halfW = dims.radius;
    const isHoriz = facing === 'E' || facing === 'W';
    const rx = isHoriz ? halfL : halfW;
    const ry = isHoriz ? halfW : halfL;
    const fx = isHoriz ? 1 : 0;
    const fy = isHoriz ? 0 : 1;
    const lx = fy;
    const ly = fx;

    if (!inBounds(tx, ty)) {
      return false;
    }
    if (
      protectedTiles.has(tx, ty) ||
      interactiveFrontTiles.has(tx, ty) ||
      occupiedPropTiles.has(tx, ty) ||
      occupiedVehicleTiles.has(tx, ty) ||
      buildingOccupied.has(tx, ty)
    ) {
      return false;
    }
    // Check longitudinal overhang tiles so bumpers never clip buildings, props, doors, or interactive fronts
    for (const sign of [-1, 1] as const) {
      const ox = tx + sign * fx;
      const oy = ty + sign * fy;
      if (
        !inBounds(ox, oy) ||
        buildingOccupied.has(ox, oy) ||
        occupiedPropTiles.has(ox, oy) ||
        occupiedVehicleTiles.has(ox, oy) ||
        interactiveFrontTiles.has(ox, oy) ||
        protectedTiles.has(ox, oy)
      ) {
        return false;
      }
    }
    // Reject adjacent lateral props (catches bike_rack, streetlamp, power_pole even when blocksMovement === false)
    for (const sign of [-1, 1] as const) {
      const nx = tx + sign * lx;
      const ny = ty + sign * ly;
      if (inBounds(nx, ny) && occupiedPropTiles.has(nx, ny)) {
        return false;
      }
    }
    // Check diagonal / nearby prop colliders against padded vehicle AABB (catches curb poles/lamps kissing corners)
    const propMap = ensurePropColliderMap();
    const minVx = tx - rx - 0.05;
    const maxVx = tx + rx + 0.05;
    const minVy = ty - ry - 0.05;
    const maxVy = ty + ry + 0.05;
    for (let py = ty - 2; py <= ty + 2; py += 1) {
      for (let px = tx - 2; px <= tx + 2; px += 1) {
        if (!inBounds(px, py)) continue;
        const list = propMap.get(py * WORLD_SIZE_TILES + px);
        if (!list) continue;
        for (let i = 0; i < list.length; i += 1) {
          const col = getStreetPropCollider(list[i]!);
          if (!col) continue;
          if (col.shape === 'circle') {
            const nearX = Math.max(minVx, Math.min(col.cx, maxVx));
            const nearY = Math.max(minVy, Math.min(col.cy, maxVy));
            const dx = col.cx - nearX;
            const dy = col.cy - nearY;
            if (dx * dx + dy * dy < col.radius * col.radius) {
              return false;
            }
          } else if (col.shape === 'aabb') {
            if (maxVx > col.minX && minVx < col.maxX && maxVy > col.minY && minVy < col.maxY) {
              return false;
            }
          }
        }
      }
    }
    // Vehicle-vs-vehicle padded AABB clearance using real capsule dimensions
    for (let i = 0; i < placedVehicles.length; i += 1) {
      const pv = placedVehicles[i]!;
      if (Math.abs(tx - pv.tx) < rx + pv.rx + 0.25 && Math.abs(ty - pv.ty) < ry + pv.ry + 0.25) {
        return false;
      }
    }
    occupiedVehicleTiles.add(tx, ty);
    placedVehicles.push({ tx, ty, rx, ry });
    vehicleSeq += 1;
    parkedVehicles.push({
      id: `parked:${kind}:${vehicleSeq}`,
      kind,
      tx,
      ty,
      facing,
      color,
    });
    return true;
  };

  // =========================================================================
  // PASS 1: Road Markings, Curbs, Parking Stalls, Driveways & Walkways
  // =========================================================================

  // 1a. Curb lips on sidewalk tiles cardinally adjacent to road
  const curbSidewalkTiles: Array<{ tx: number; ty: number; roadFacing: CardinalFacing; rot: number }> = [];
  for (let ty = 1; ty < WORLD_SIZE_TILES - 1; ty += 1) {
    for (let tx = 1; tx < WORLD_SIZE_TILES - 1; tx += 1) {
      if (getTile(tiles, tx, ty) !== 'sidewalk') {
        continue;
      }
      for (const dir of CARDINALS) {
        if (getTile(tiles, tx + dir.dx, ty + dir.dy) === 'road') {
          decals.push({ kind: 'curb_lip', tx, ty, rotation: dir.rot });
          sidewalkMarkedTiles.add(tx, ty);
          curbSidewalkTiles.push({ tx, ty, roadFacing: dir.facing, rot: dir.rot });
          break;
        }
      }
    }
  }

  // 1b. Canonical zebra crosswalks & stop lines (single source of truth shared with 3D ribbons & A*)
  const canonicalCrosswalks = input.crosswalks ?? [];
  for (const zone of canonicalCrosswalks) {
    const rot = Math.abs(zone.tangentX) >= Math.abs(zone.tangentY) ? 0 : 90;
    for (const t of zone.tiles) {
      if (getTile(tiles, t.tx, t.ty) !== 'road') {
        continue;
      }
      const k = tileKey(t.tx, t.ty);
      if (crosswalkTiles.has(k)) {
        continue;
      }
      crosswalkTiles.add(k);
      roadMarkedTiles.add(t.tx, t.ty);
      decals.push({ kind: 'zebra_crosswalk', tx: t.tx, ty: t.ty, rotation: rot });
    }
    // Protect every canonical crosswalk curb entry tile from blocking props (e.g. planters,
    // benches, fences) and street furniture clutter so every crosswalk ramp stays walkable on both sides.
    for (const c of zone.curbTiles) {
      if (inBounds(c.tx, c.ty)) {
        crosswalkCurbTiles.add(c.tx, c.ty);
        interactiveFrontTiles.add(c.tx, c.ty);
        protectedTiles.add(c.tx, c.ty);
      }
    }
  }

  const canonicalStopLines = input.stopLines ?? [];
  for (const sl of canonicalStopLines) {
    const rot = Math.abs(sl.tangentX) >= Math.abs(sl.tangentY) ? 0 : 90;
    for (const t of sl.tiles) {
      if (getTile(tiles, t.tx, t.ty) !== 'road') {
        continue;
      }
      if (crosswalkTiles.has(tileKey(t.tx, t.ty))) {
        continue;
      }
      roadMarkedTiles.add(t.tx, t.ty);
      decals.push({ kind: 'stop_line', tx: t.tx, ty: t.ty, rotation: rot });
    }
  }

  // 1c. Dashed centerlines along roads
  for (let ty = 2; ty < WORLD_SIZE_TILES - 2; ty += 1) {
    for (let tx = 2; tx < WORLD_SIZE_TILES - 2; tx += 1) {
      if (getTile(tiles, tx, ty) !== 'road') {
        continue;
      }
      if (roadMarkedTiles.has(tx, ty)) {
        continue;
      }

      let northDist = 0;
      while (northDist < 7 && getTile(tiles, tx, ty - northDist - 1) === 'road') {
        northDist += 1;
      }
      let southDist = 0;
      while (southDist < 7 && getTile(tiles, tx, ty + southDist + 1) === 'road') {
        southDist += 1;
      }
      let westDist = 0;
      while (westDist < 7 && getTile(tiles, tx - westDist - 1, ty) === 'road') {
        westDist += 1;
      }
      let eastDist = 0;
      while (eastDist < 7 && getTile(tiles, tx + eastDist + 1, ty) === 'road') {
        eastDist += 1;
      }

      const vSpan = northDist + southDist + 1;
      const hSpan = westDist + eastDist + 1;

      if (vSpan <= 5 && hSpan >= 6 && northDist === Math.floor((vSpan - 1) / 2) && tx % 2 === 0) {
        decals.push({ kind: 'dashed_centerline', tx, ty, rotation: 0, variant: 0 });
        roadMarkedTiles.add(tx, ty);
      } else if (hSpan <= 5 && vSpan >= 6 && westDist === Math.floor((hSpan - 1) / 2) && ty % 2 === 0) {
        decals.push({ kind: 'dashed_centerline', tx, ty, rotation: 90, variant: 0 });
        roadMarkedTiles.add(tx, ty);
      }
    }
  }

  // 1d. Commercial parking lots (parking_stall decals)
  for (const lot of COMMERCIAL_PARKING_LOTS) {
    const stallRowY = lot.stallFacing === 'S' ? lot.minTy : lot.maxTy;
    const stallRot = lot.stallFacing === 'S' ? 180 : 0;
    for (let tx = lot.minTx; tx <= lot.maxTx; tx += 1) {
      decals.push({ kind: 'parking_stall', tx, ty: stallRowY, rotation: stallRot });
      sidewalkMarkedTiles.add(tx, stallRowY);
      groundPavedTiles.add(tx, stallRowY);
    }
    // Second stall row if lot is deep enough (4+ tiles tall)
    if (lot.maxTy - lot.minTy >= 3) {
      const secondY = lot.stallFacing === 'S' ? lot.minTy + 1 : lot.maxTy - 1;
      decals.push({ kind: 'parking_stall', tx: lot.maxTx, ty: secondY, rotation: 270 });
      sidewalkMarkedTiles.add(lot.maxTx, secondY);
      groundPavedTiles.add(lot.maxTx, secondY);
    }
  }

  // 1e. Residential driveways & front stone paths
  for (const b of buildings) {
    if (b.kind !== 'player_home' && b.kind !== 'neighbor_house') {
      continue;
    }
    if (b.kind === 'player_home' || b.style?.gardenStyle === 'stone_path' || (b.minTx + b.minTy) % 3 === 0) {
      decals.push({ kind: 'stone_path', tx: b.doorTile.tx, ty: b.doorTile.ty });
      groundPavedTiles.add(b.doorTile.tx, b.doorTile.ty);
      sidewalkMarkedTiles.add(b.doorTile.tx, b.doorTile.ty);
    }

    // Side-yard driveway candidate (prefer east side, fallback west side)
    const sideCols: ReadonlyArray<{ colX: number; outerX: number }> = [
      { colX: b.maxTx + 1, outerX: b.maxTx + 2 },
      { colX: b.minTx - 1, outerX: b.minTx - 2 },
    ];
    for (const { colX, outerX } of sideCols) {
      if (colX < 2 || colX >= WORLD_SIZE_TILES - 2) {
        continue;
      }
      const startY = b.minTy + 1;
      const endY = b.maxTy + 1;
      let valid = true;
      for (let ty = startY; ty <= endY; ty += 1) {
        const t = getTile(tiles, colX, ty);
        if (
          (t !== 'grass' && t !== 'sidewalk') ||
          buildingOccupied.has(colX, ty) ||
          buildingOccupied.has(outerX, ty) ||
          drivewayTiles.has(colX, ty)
        ) {
          valid = false;
          break;
        }
      }
      if (valid) {
        for (let ty = startY; ty <= endY; ty += 1) {
          decals.push({ kind: 'driveway', tx: colX, ty });
          drivewayTiles.add(colX, ty);
          groundPavedTiles.add(colX, ty);
          sidewalkMarkedTiles.add(colX, ty);
        }
        drivewayCandidates.push({
          tx: colX,
          ty: startY,
          facing: 'S',
          cityId: getCityId(cities, colX, startY),
        });
        break;
      }
    }
  }

  // =========================================================================
  // PASS 2: Rich City Parks & Plazas (Praça Aurora, Mirante do Porto, Parque da Serra)
  // =========================================================================

  const addParkDecal = (kind: 'park_path' | 'plaza_paving', tx: number, ty: number): void => {
    if (getTile(tiles, tx, ty) !== 'park') {
      return;
    }
    decals.push({ kind, tx, ty });
    groundPavedTiles.add(tx, ty);
  };

  const addParkProp = (
    kind: StreetPropKind,
    tx: number,
    ty: number,
    facing: CardinalFacing,
    label: string,
  ): void => {
    if (getTile(tiles, tx, ty) !== 'park') {
      return;
    }
    tryAddProp(kind, tx, ty, facing, label);
  };

  // 2a. Praça Aurora (Vila Aurora, center 30, 26)
  for (let ty = 25; ty <= 27; ty += 1) {
    for (let tx = 29; tx <= 31; tx += 1) {
      addParkDecal('plaza_paving', tx, ty);
    }
  }
  for (const [px, py] of [
    [26, 26], [27, 26], [28, 26], [32, 26], [33, 26], [34, 26],
    [30, 23], [30, 24], [30, 28], [30, 29],
  ] as const) {
    addParkDecal('park_path', px, py);
  }
  addParkProp('fountain', 30, 26, 'S', 'Fonte da Praça Aurora');
  addParkProp('gazebo', 27, 25, 'S', 'Coreto Aurora');
  addParkProp('bench', 28, 26, 'E', 'Banco da Praça');
  addParkProp('bench', 32, 26, 'W', 'Banco da Praça');
  addParkProp('bench', 30, 24, 'S', 'Banco da Praça');
  addParkProp('bench', 30, 28, 'N', 'Banco da Praça');
  addParkProp('lantern_post', 28, 24, 'S', 'Lanterna da Praça');
  addParkProp('lantern_post', 32, 24, 'S', 'Lanterna da Praça');
  addParkProp('lantern_post', 28, 28, 'N', 'Lanterna da Praça');
  addParkProp('lantern_post', 32, 28, 'N', 'Lanterna da Praça');
  addParkProp('flowering_tree', 26, 24, 'S', 'Árvore Florida');
  addParkProp('flowering_tree', 34, 25, 'S', 'Árvore Florida');
  addParkProp('park_tree', 26, 28, 'S', 'Árvore da Praça');
  addParkProp('park_tree', 33, 28, 'S', 'Árvore da Praça');
  addParkProp('trash_bin', 31, 29, 'S', 'Lixeira da Praça');

  // 2b. Mirante do Porto (Porto Sol, center 266, 48)
  for (let ty = 47; ty <= 49; ty += 1) {
    for (let tx = 264; tx <= 268; tx += 1) {
      addParkDecal('plaza_paving', tx, ty);
    }
  }
  for (const [px, py] of [
    [263, 48], [269, 48], [266, 46], [266, 50],
  ] as const) {
    addParkDecal('park_path', px, py);
  }
  addParkProp('fountain', 266, 48, 'S', 'Fonte do Mirante');
  addParkProp('bench', 264, 47, 'S', 'Banco do Mirante');
  addParkProp('bench', 268, 47, 'S', 'Banco do Mirante');
  addParkProp('bench', 264, 50, 'N', 'Banco do Mirante');
  addParkProp('bench', 268, 50, 'N', 'Banco do Mirante');
  addParkProp('lantern_post', 263, 47, 'S', 'Lanterna do Porto');
  addParkProp('lantern_post', 269, 47, 'S', 'Lanterna do Porto');
  addParkProp('lantern_post', 263, 50, 'N', 'Lanterna do Porto');
  addParkProp('lantern_post', 269, 50, 'N', 'Lanterna do Porto');
  addParkProp('planter', 265, 46, 'S', 'Floreira do Mirante');
  addParkProp('planter', 267, 46, 'S', 'Floreira do Mirante');
  addParkProp('park_tree', 262, 48, 'S', 'Árvore do Porto');
  addParkProp('flowering_tree', 270, 48, 'S', 'Árvore Florida');
  addParkProp('park_tree', 265, 51, 'S', 'Árvore do Porto');
  addParkProp('trash_bin', 267, 50, 'S', 'Lixeira do Mirante');

  // 2c. Parque da Serra (Serra Verde, center 130, 242)
  for (let tx = 128; tx <= 133; tx += 1) {
    addParkDecal('park_path', tx, 240);
    addParkDecal('park_path', tx, 244);
  }
  for (let ty = 241; ty <= 243; ty += 1) {
    addParkDecal('park_path', 128, ty);
    addParkDecal('park_path', 133, ty);
  }
  addParkProp('pond', 130, 242, 'S', 'Lago da Serra');
  addParkProp('pond', 131, 242, 'S', 'Lago da Serra');
  addParkProp('gazebo', 127, 241, 'E', 'Pavilhão da Serra');
  addParkProp('bench', 129, 240, 'S', 'Banco do Parque');
  addParkProp('bench', 132, 240, 'S', 'Banco do Parque');
  addParkProp('bench', 129, 244, 'N', 'Banco do Parque');
  addParkProp('bench', 132, 244, 'N', 'Banco do Parque');
  addParkProp('lantern_post', 128, 239, 'S', 'Lanterna da Serra');
  addParkProp('lantern_post', 133, 239, 'S', 'Lanterna da Serra');
  addParkProp('lantern_post', 128, 245, 'N', 'Lanterna da Serra');
  addParkProp('lantern_post', 133, 245, 'N', 'Lanterna da Serra');
  addParkProp('pine_tree', 126, 240, 'S', 'Pinheiro da Serra');
  addParkProp('pine_tree', 126, 243, 'S', 'Pinheiro da Serra');
  addParkProp('pine_tree', 134, 240, 'S', 'Pinheiro da Serra');
  addParkProp('pine_tree', 134, 243, 'S', 'Pinheiro da Serra');
  addParkProp('pine_tree', 130, 238, 'S', 'Pinheiro da Serra');
  addParkProp('pine_tree', 131, 246, 'S', 'Pinheiro da Serra');
  addParkProp('trash_bin', 127, 244, 'S', 'Lixeira da Serra');

  // =========================================================================
  // PASS 2.5: Gas Station Forecourts, City Welcome Signs, Street Signs & Notice Boards
  // =========================================================================

  // 2.5a. Posto Sol (Vila Aurora) forecourt paving & fuel pumps
  for (let ty = 14; ty <= 16; ty += 1) {
    for (let tx = 41; tx <= 47; tx += 1) {
      if (!groundPavedTiles.has(tx, ty)) {
        decals.push({ kind: 'plaza_paving', tx, ty });
        groundPavedTiles.add(tx, ty);
      }
    }
  }
  tryAddProp('fuel_pump', 42, 15, 'S', 'Bomba de Combustível 1', {
    metadata: { stationId: 'gas_station:42,11', pumpNumber: 1, fuelPrice: 2 },
  });
  tryAddProp('fuel_pump', 46, 15, 'S', 'Bomba de Combustível 2', {
    metadata: { stationId: 'gas_station:42,11', pumpNumber: 2, fuelPrice: 2 },
  });

  // 2.5a-bis. Posto da Serra (Southern/Eastern Highway) forecourt paving & fuel pumps
  for (let ty = 177; ty <= 179; ty += 1) {
    for (let tx = 189; tx <= 195; tx += 1) {
      if (!groundPavedTiles.has(tx, ty)) {
        decals.push({ kind: 'plaza_paving', tx, ty });
        groundPavedTiles.add(tx, ty);
      }
    }
  }
  tryAddProp('fuel_pump', 190, 178, 'S', 'Bomba de Combustível 1', {
    metadata: { stationId: 'gas_station:190,174', pumpNumber: 1, fuelPrice: 2 },
  });
  tryAddProp('fuel_pump', 194, 178, 'S', 'Bomba de Combustível 2', {
    metadata: { stationId: 'gas_station:190,174', pumpNumber: 2, fuelPrice: 2 },
  });

  // 2.5b. City border welcome signs (all 3 cities, non-blocking)
  const welcomeSigns: ReadonlyArray<{
    candidates: ReadonlyArray<[number, number]>;
    facing: CardinalFacing;
    label: string;
    cityId: CityId;
    subtitle: string;
  }> = [
    {
      candidates: [[72, 24], [73, 25], [70, 23]],
      facing: 'E',
      label: 'Bem-vindo a Vila Aurora',
      cityId: 'vila_aurora',
      subtitle: 'Bairro Jardim',
    },
    {
      candidates: [[34, 72], [32, 72], [36, 72]],
      facing: 'S',
      label: 'Bem-vindo a Vila Aurora',
      cityId: 'vila_aurora',
      subtitle: 'Bairro Jardim',
    },
    {
      candidates: [[206, 36], [206, 35], [207, 43]],
      facing: 'W',
      label: 'Bem-vindo a Porto Sol',
      cityId: 'porto_sol',
      subtitle: 'Centro Comercial',
    },
    {
      candidates: [[246, 82], [244, 82], [250, 82]],
      facing: 'S',
      label: 'Bem-vindo a Porto Sol',
      cityId: 'porto_sol',
      subtitle: 'Centro Comercial',
    },
    {
      candidates: [[108, 202], [112, 202], [116, 200], [118, 208], [108, 208]],
      facing: 'N',
      label: 'Bem-vindo a Serra Verde',
      cityId: 'serra_verde',
      subtitle: 'Cidade Serrana',
    },
    {
      candidates: [[180, 204], [186, 204], [176, 206], [182, 208], [184, 202]],
      facing: 'N',
      label: 'Bem-vindo a Serra Verde',
      cityId: 'serra_verde',
      subtitle: 'Cidade Serrana',
    },
  ];
  for (const ws of welcomeSigns) {
    for (const [tx, ty] of ws.candidates) {
      if (
        tryAddProp('welcome_sign', tx, ty, ws.facing, ws.label, {
          allowProtectedIfNonBlocking: true,
          metadata: { cityId: ws.cityId, subtitle: ws.subtitle },
        })
      ) {
        break;
      }
    }
  }

  // 2.5c. Named intersection street signs across all 3 cities (non-blocking)
  const streetSigns: ReadonlyArray<{
    candidates: ReadonlyArray<[number, number]>;
    facing: CardinalFacing;
    streetName: string;
  }> = [
    { candidates: [[11, 11], [10, 11]], facing: 'S', streetName: 'Av. Aurora' },
    { candidates: [[16, 30], [16, 29]], facing: 'S', streetName: 'Rua das Flores' },
    { candidates: [[37, 29], [37, 28]], facing: 'W', streetName: 'Alameda da Praça' },
    { candidates: [[221, 34], [220, 34], [221, 35]], facing: 'S', streetName: 'Av. do Porto' },
    { candidates: [[256, 54], [255, 54], [257, 55]], facing: 'S', streetName: 'Rua do Cais' },
    { candidates: [[255, 30], [256, 30], [254, 31]], facing: 'S', streetName: 'Av. Comercial' },
    { candidates: [[120, 210], [120, 209], [118, 210], [122, 209]], facing: 'S', streetName: 'Estrada da Serra' },
    { candidates: [[145, 228], [144, 228], [143, 228], [145, 226]], facing: 'N', streetName: 'Rua dos Pinheiros' },
    { candidates: [[152, 258], [153, 258], [152, 256], [154, 257]], facing: 'W', streetName: 'Av. do Mirante' },
  ];
  for (const ss of streetSigns) {
    for (const [tx, ty] of ss.candidates) {
      if (
        tryAddProp('street_sign', tx, ty, ss.facing, ss.streetName, {
          allowProtectedIfNonBlocking: true,
          metadata: { streetName: ss.streetName },
        })
      ) {
        break;
      }
    }
  }

  // 2.5d. Community notice boards (interactive, solid, city-specific lore & tips)
  const noticeBoards: ReadonlyArray<{
    tx: number;
    ty: number;
    facing: CardinalFacing;
    label: string;
    metadata: Record<string, string | number | boolean>;
  }> = [
    {
      tx: 29,
      ty: 29,
      facing: 'S',
      label: 'Mural Comunitário — Vila Aurora',
      metadata: {
        title: 'Avisos de Vila Aurora',
        notice1: 'Feira de flores aos domingos na Praça Aurora.',
        notice2: 'Pão fresco saindo cedo na Padaria Pão Quente.',
        notice3: 'Posto Sol na saída leste aberto 24h.',
      },
    },
    {
      tx: 32,
      ty: 11,
      facing: 'S',
      label: 'Quadro de Avisos — Centro Cívico',
      metadata: {
        title: 'Centro Cívico Aurora',
        notice1: 'Reunião de bairro toda quarta-feira às 18h.',
        notice2: 'Mantenha as calçadas limpas e bem iluminadas.',
      },
    },
    {
      tx: 266,
      ty: 50,
      facing: 'N',
      label: 'Mural Comunitário — Porto Sol',
      metadata: {
        title: 'Avisos de Porto Sol',
        notice1: 'Clínica Saúde Vital com atendimento ampliado na Av. Comercial.',
        notice2: 'Café do Cais serve expresso artesanal em frente ao Mirante.',
      },
    },
    {
      tx: 130,
      ty: 245,
      facing: 'N',
      label: 'Mural Comunitário — Serra Verde',
      metadata: {
        title: 'Avisos de Serra Verde',
        notice1: 'Clube do livro na Livraria da Serra toda sexta.',
        notice2: 'Trilha do Lago da Serra recém-sinalizada entre os pinheiros.',
      },
    },
    {
      tx: 164,
      ty: 222,
      facing: 'S',
      label: 'Quadro de Avisos — Serra Verde',
      metadata: {
        title: 'Centro Comunitário da Serra',
        notice1: 'Café da Serra e Empório abertos diariamente.',
        notice2: 'Atenção nas curvas da Estrada da Serra e nas pontes sobre o rio.',
      },
    },
  ];
  for (const nb of noticeBoards) {
    tryAddProp('notice_board', nb.tx, nb.ty, nb.facing, nb.label, {
      metadata: nb.metadata,
    });
  }

  // =========================================================================
  // PASS 3: Street Furniture & Civic Props
  // =========================================================================

  // 3a. Bus stops (guaranteed >= 2 per city)
  const busStopGrid = new SpatialPointGrid(18);
  const busStopCountByCity: Record<CityId, number> = {
    vila_aurora: 0,
    porto_sol: 0,
    serra_verde: 0,
  };
  for (const curb of curbSidewalkTiles) {
    const containing = getContainingCity(cities, curb.tx, curb.ty);
    if (!containing) {
      continue;
    }
    const cityId = containing.id;
    if (busStopCountByCity[cityId] >= 2) {
      continue;
    }
    if (protectedTiles.has(curb.tx, curb.ty)) {
      continue;
    }
    if (!busStopGrid.isFarEnough(curb.tx, curb.ty, 18)) {
      continue;
    }
    // Verify at least 3 walkable cardinal neighbors so bus stop never pinches sidewalk
    let walkableNeighbors = 0;
    for (const d of CARDINALS) {
      const nt = getTile(tiles, curb.tx + d.dx, curb.ty + d.dy);
      if (isTileWalkableBase(nt) && !occupiedPropTiles.has(curb.tx + d.dx, curb.ty + d.dy)) {
        walkableNeighbors += 1;
      }
    }
    if (walkableNeighbors < 3) {
      continue;
    }
    const cityName = getCityName(cities, cityId);
    if (tryAddProp('bus_stop', curb.tx, curb.ty, curb.roadFacing, `Ponto de Ônibus — ${cityName}`)) {
      busStopGrid.add(curb.tx, curb.ty);
      busStopCountByCity[cityId] += 1;
      // Place a trash bin beside the bus stop if free
      for (const d of CARDINALS) {
        const bx = curb.tx + d.dx;
        const by = curb.ty + d.dy;
        if (getTile(tiles, bx, by) === 'sidewalk') {
          if (tryAddProp('trash_bin', bx, by, curb.roadFacing, 'Lixeira Pública')) {
            break;
          }
        }
      }
    }
  }

  // 3a-bis. Cycling traffic lights at ALL clustered urban road intersection hubs
  // Placed BEFORE streetlamps/power poles/hydrants/signs so straight curb tiles are never lost!
  // Rejects convex 2-road chamfered corner sidewalk tiles (which terrainBuilder.ts bevels by cornerLeg=0.5)
  // and verifies the collider circle lies strictly inside the concrete sidewalk polygon.
  const isStraightSingleRoadCurbTile = (tx: number, ty: number): boolean => {
    if (getTile(tiles, tx, ty) !== 'sidewalk') {
      return false;
    }
    const rN = isDrivableRoadTile(getTile(tiles, tx, ty - 1) ?? 'grass');
    const rS = isDrivableRoadTile(getTile(tiles, tx, ty + 1) ?? 'grass');
    const rW = isDrivableRoadTile(getTile(tiles, tx - 1, ty) ?? 'grass');
    const rE = isDrivableRoadTile(getTile(tiles, tx + 1, ty) ?? 'grass');
    return (rN ? 1 : 0) + (rS ? 1 : 0) + (rW ? 1 : 0) + (rE ? 1 : 0) === 1;
  };
  const isPointInsideConcreteSidewalk = (
    tx: number,
    ty: number,
    px: number,
    py: number,
    margin: number,
  ): boolean => {
    if (getTile(tiles, tx, ty) !== 'sidewalk') {
      return false;
    }
    const u = px - tx;
    const v = py - ty;
    if (Math.abs(u) > 0.5 - margin || Math.abs(v) > 0.5 - margin) {
      return false;
    }
    const nKind = getTile(tiles, tx, ty - 1);
    const sKind = getTile(tiles, tx, ty + 1);
    const wKind = getTile(tiles, tx - 1, ty);
    const eKind = getTile(tiles, tx + 1, ty);
    const isRoad = (k: TileKind | null): boolean => k === 'road' || k === 'bridge';
    const isGreen = (k: TileKind | null): boolean => k === 'grass' || k === 'park' || k === 'forest';
    const rdN = isRoad(nKind);
    const rdS = isRoad(sKind);
    const rdW = isRoad(wKind);
    const rdE = isRoad(eKind);
    const chamferLimit = 0.5 - margin * Math.SQRT2;
    if (rdN && rdW && !rdS && !rdE && -u - v > chamferLimit) return false;
    if (rdN && rdE && !rdS && !rdW && u - v > chamferLimit) return false;
    if (rdS && rdW && !rdN && !rdE && -u + v > chamferLimit) return false;
    if (rdS && rdE && !rdN && !rdW && u + v > chamferLimit) return false;
    const hasRoadChamfer =
      (rdN && rdW && !rdS && !rdE) ||
      (rdN && rdE && !rdS && !rdW) ||
      (rdS && rdW && !rdN && !rdE) ||
      (rdS && rdE && !rdN && !rdW);
    if (!hasRoadChamfer) {
      const gN = isGreen(nKind);
      const gS = isGreen(sKind);
      const gW = isGreen(wKind);
      const gE = isGreen(eKind);
      if (gN && gW && !gS && !gE && -u - v > chamferLimit) return false;
      if (gN && gE && !gS && !gW && u - v > chamferLimit) return false;
      if (gS && gW && !gN && !gE && -u + v > chamferLimit) return false;
      if (gS && gE && !gN && !gW && u + v > chamferLimit) return false;
    }
    return true;
  };
  const urbanIntersections = (input.roadIntersections ?? []).filter(
    (ip) => getContainingCity(cities, Math.round(ip.x), Math.round(ip.y)) !== null,
  );
  const signalHubs: Array<{ id: string; x: number; y: number; count: number }> = [];
  for (let i = 0; i < urbanIntersections.length; i += 1) {
    const ip = urbanIntersections[i]!;
    const existing = signalHubs.find((h) => Math.hypot(h.x - ip.x, h.y - ip.y) <= 6.5);
    if (existing) {
      existing.x = (existing.x * existing.count + ip.x) / (existing.count + 1);
      existing.y = (existing.y * existing.count + ip.y) / (existing.count + 1);
      existing.count += 1;
    } else {
      signalHubs.push({ id: `hub:${signalHubs.length}`, x: ip.x, y: ip.y, count: 1 });
    }
  }
  const trafficLightGrid = new SpatialPointGrid(6);
  for (const hub of signalHubs) {
    const hubCurbs: Array<{
      tx: number;
      ty: number;
      roadFacing: CardinalFacing;
      axis: TrafficLightAxis;
      dist2: number;
    }> = [];
    for (const curb of curbSidewalkTiles) {
      const dx = curb.tx - hub.x;
      const dy = curb.ty - hub.y;
      const dist2 = dx * dx + dy * dy;
      if (dist2 > 81) {
        continue;
      }
      if (
        occupiedPropTiles.has(curb.tx, curb.ty) ||
        protectedTiles.has(curb.tx, curb.ty) ||
        crosswalkCurbTiles.has(curb.tx, curb.ty)
      ) {
        continue;
      }
      if (!isStraightSingleRoadCurbTile(curb.tx, curb.ty)) {
        continue;
      }
      const probeCol = getStreetPropCollider({
        id: 'probe:traffic_light',
        kind: 'traffic_light',
        tx: curb.tx,
        ty: curb.ty,
        facing: curb.roadFacing,
        cityId: 'vila_aurora',
        blocksMovement: false,
        interactive: false,
        label: 'Semáforo',
      });
      if (
        !probeCol ||
        probeCol.shape !== 'circle' ||
        !isPointInsideConcreteSidewalk(curb.tx, curb.ty, probeCol.cx, probeCol.cy, probeCol.radius)
      ) {
        continue;
      }
      if (!busStopGrid.isFarEnoughChebyshev(curb.tx, curb.ty, 3)) {
        continue;
      }
      const axis: TrafficLightAxis =
        curb.roadFacing === 'N' || curb.roadFacing === 'S' ? 'ns' : 'ew';
      hubCurbs.push({ tx: curb.tx, ty: curb.ty, roadFacing: curb.roadFacing, axis, dist2 });
    }
    hubCurbs.sort((a, b) =>
      a.dist2 !== b.dist2 ? a.dist2 - b.dist2 : a.ty !== b.ty ? a.ty - b.ty : a.tx - b.tx,
    );
    for (const wantAxis of ['ns', 'ew'] as const) {
      for (const c of hubCurbs) {
        if (c.axis !== wantAxis) {
          continue;
        }
        if (occupiedPropTiles.has(c.tx, c.ty) || protectedTiles.has(c.tx, c.ty)) {
          continue;
        }
        if (!trafficLightGrid.isFarEnough(c.tx, c.ty, 4.5)) {
          continue;
        }
        if (
          tryAddProp('traffic_light', c.tx, c.ty, c.roadFacing, 'Semáforo', {
            metadata: { axis: wantAxis, intersectionId: hub.id },
          })
        ) {
          trafficLightGrid.add(c.tx, c.ty);
          break;
        }
      }
    }
  }

  // 3b. Streetlamps along curb sidewalks (clear of bus stop shelters)
  const streetlampGrid = new SpatialPointGrid(8);
  for (const curb of curbSidewalkTiles) {
    if ((curb.tx + curb.ty) % 7 !== 0) {
      continue;
    }
    if (!busStopGrid.isFarEnoughChebyshev(curb.tx, curb.ty, 3)) {
      continue;
    }
    if (!streetlampGrid.isFarEnough(curb.tx, curb.ty, 7)) {
      continue;
    }
    if (
      tryAddProp('streetlamp', curb.tx, curb.ty, curb.roadFacing, 'Poste de Iluminação', {
        allowProtectedIfNonBlocking: false,
      })
    ) {
      streetlampGrid.add(curb.tx, curb.ty);
    }
  }

  // 3c. Power poles (offset from streetlamps and clear of bus stop shelters)
  const powerPoleGrid = new SpatialPointGrid(12);
  for (const curb of curbSidewalkTiles) {
    if ((curb.tx + curb.ty) % 11 !== 3) {
      continue;
    }
    if (!busStopGrid.isFarEnoughChebyshev(curb.tx, curb.ty, 3)) {
      continue;
    }
    if (!powerPoleGrid.isFarEnough(curb.tx, curb.ty, 12)) {
      continue;
    }
    if (tryAddProp('power_pole', curb.tx, curb.ty, curb.roadFacing, 'Poste de Energia')) {
      powerPoleGrid.add(curb.tx, curb.ty);
    }
  }

  // 3d. Fire hydrants along curb sidewalks (clear of bus stop shelters)
  const hydrantGrid = new SpatialPointGrid(14);
  for (const curb of curbSidewalkTiles) {
    if ((curb.tx * 3 + curb.ty * 5) % 13 !== 0) {
      continue;
    }
    if (!busStopGrid.isFarEnoughChebyshev(curb.tx, curb.ty, 3)) {
      continue;
    }
    if (!hydrantGrid.isFarEnough(curb.tx, curb.ty, 14)) {
      continue;
    }
    if (tryAddProp('fire_hydrant', curb.tx, curb.ty, curb.roadFacing, 'Hidrante')) {
      hydrantGrid.add(curb.tx, curb.ty);
    }
  }

  // 3e. Traffic signs on straight sidewalk curbs adjacent to canonical stop-lines
  // (keeps crosswalk pedestrian curb ramps uncluttered and clear of traffic light poles)
  const signGrid = new SpatialPointGrid(8);
  for (const sl of canonicalStopLines) {
    for (const t of sl.tiles) {
      for (const d of CARDINALS) {
        const nx = t.tx + d.dx;
        const ny = t.ty + d.dy;
        if (!isStraightSingleRoadCurbTile(nx, ny)) {
          continue;
        }
        if (crosswalkCurbTiles.has(nx, ny)) {
          continue;
        }
        if (!signGrid.isFarEnough(nx, ny, 8) || !trafficLightGrid.isFarEnough(nx, ny, 2.5)) {
          continue;
        }
        const isStop = (nx + ny) % 2 === 0;
        const roadFacing: CardinalFacing =
          d.facing === 'N' ? 'S' : d.facing === 'S' ? 'N' : d.facing === 'E' ? 'W' : 'E';
        if (
          tryAddProp('traffic_sign', nx, ny, roadFacing, isStop ? 'Placa de Pare' : 'Placa de Trânsito', {
            metadata: { signType: isStop ? 'stop' : 'warning' },
          })
        ) {
          signGrid.add(nx, ny);
        }
      }
    }
  }

  // 3f. Mailboxes for residential houses (slender non-blocking prop)
  for (const b of buildings) {
    if (b.kind !== 'player_home' && b.kind !== 'neighbor_house') {
      continue;
    }
    const candidates: ReadonlyArray<[number, number]> = [
      [b.doorTile.tx - 1, b.doorTile.ty],
      [b.doorTile.tx + 1, b.doorTile.ty],
    ];
    for (const [mx, my] of candidates) {
      if (
        tryAddProp('mailbox', mx, my, 'S', 'Caixa de Correio', {
          allowProtectedIfNonBlocking: true,
        })
      ) {
        break;
      }
    }
  }

  // 3h. M4 Urban Services: water fountains (1 per park), vending machines & ATMs (1 per city)
  // Run BEFORE 3g commercial exterior props so planters/dumpsters never block service front tiles.
  const urbanServicePlacements: ReadonlyArray<{
    kind: StreetPropKind;
    label: string;
    facing: CardinalFacing;
    candidates: ReadonlyArray<[number, number]>;
  }> = [
    // Water fountains in the 3 city parks
    {
      kind: 'water_fountain',
      label: 'Bebedouro da Praça',
      facing: 'S',
      candidates: [
        [29, 25],
        [31, 25],
        [29, 27],
        [28, 28],
      ],
    },
    {
      kind: 'water_fountain',
      label: 'Bebedouro do Mirante',
      facing: 'S',
      candidates: [
        [265, 48],
        [267, 48],
        [265, 49],
        [267, 49],
      ],
    },
    {
      kind: 'water_fountain',
      label: 'Bebedouro da Serra',
      facing: 'S',
      candidates: [
        [131, 241],
        [128, 241],
        [131, 243],
        [128, 243],
      ],
    },
    // Vending machines (1 per city)
    {
      kind: 'vending_machine',
      label: 'Máquina de Vendas',
      facing: 'S',
      candidates: [
        [15, 7],
        [20, 4],
        [30, 11],
        [23, 10],
        [15, 10],
      ],
    },
    {
      kind: 'vending_machine',
      label: 'Máquina de Vendas',
      facing: 'S',
      candidates: [
        [231, 29],
        [237, 26],
        [257, 28],
        [231, 47],
        [231, 30],
      ],
    },
    {
      kind: 'vending_machine',
      label: 'Máquina de Vendas',
      facing: 'S',
      candidates: [
        [157, 243],
        [162, 244],
        [121, 206],
        [160, 221],
        [157, 244],
      ],
    },
    // ATMs (1 per city)
    {
      kind: 'atm',
      label: 'Caixa Eletrônico — Vila Aurora',
      facing: 'S',
      candidates: [
        [34, 11],
        [26, 11],
        [16, 10],
        [36, 11],
        [31, 11],
      ],
    },
    {
      kind: 'atm',
      label: 'Caixa Eletrônico — Porto Sol',
      facing: 'S',
      candidates: [
        [236, 30],
        [255, 28],
        [264, 28],
        [236, 47],
        [250, 28],
      ],
    },
    {
      kind: 'atm',
      label: 'Caixa Eletrônico — Serra Verde',
      facing: 'S',
      candidates: [
        [165, 222],
        [161, 222],
        [157, 244],
        [126, 206],
        [161, 244],
      ],
    },
  ];

  for (const placement of urbanServicePlacements) {
    for (const [tx, ty] of placement.candidates) {
      if (FRONT_CLEARANCE_PROP_KINDS.has(placement.kind)) {
        const front = getFrontTile(tx, ty, placement.facing);
        const frontTile = getTile(tiles, front.tx, front.ty);
        if (
          !inBounds(front.tx, front.ty) ||
          frontTile === null ||
          !isTileWalkableBase(frontTile) ||
          buildingOccupied.has(front.tx, front.ty) ||
          occupiedVehicleTiles.has(front.tx, front.ty) ||
          occupiedSolidPropTiles.has(front.tx, front.ty)
        ) {
          continue;
        }
      }
      if (tryAddProp(placement.kind, tx, ty, placement.facing, placement.label)) {
        break;
      }
    }
  }

  // 3g. Commercial exterior props: dumpsters, trash bins, bike racks, planters, bollards
  for (const b of buildings) {
    if (isResidentialBuildingKind(b.kind) || b.kind === 'gas_station') {
      continue;
    }
    // Trash bin 2 tiles offset from door
    if (!tryAddProp('trash_bin', b.doorTile.tx - 2, b.doorTile.ty, 'S', 'Lixeira Comercial')) {
      tryAddProp('trash_bin', b.doorTile.tx + 2, b.doorTile.ty, 'S', 'Lixeira Comercial');
    }

    // Dumpster behind/beside building
    const dumpsterCandidates: ReadonlyArray<[number, number]> = [
      [b.minTx, b.minTy - 1],
      [b.maxTx, b.minTy - 1],
      [b.minTx - 1, b.minTy],
      [b.maxTx + 1, b.minTy],
    ];
    for (const [dx, dy] of dumpsterCandidates) {
      if (tryAddProp('dumpster', dx, dy, 'N', 'Caçamba de Lixo')) {
        break;
      }
    }

    // Bike rack near commercial front
    const bikeCandidates: ReadonlyArray<[number, number]> = [
      [b.minTx, b.doorTile.ty],
      [b.maxTx, b.doorTile.ty],
      [b.doorTile.tx + 2, b.doorTile.ty],
    ];
    for (const [bx, by] of bikeCandidates) {
      if (tryAddProp('bike_rack', bx, by, 'S', 'Bicicletário')) {
        break;
      }
    }

    // Planters flanking commercial entrance
    tryAddProp('planter', b.minTx - 1, b.doorTile.ty, 'S', 'Floreira');
    tryAddProp('planter', b.maxTx + 1, b.doorTile.ty, 'S', 'Floreira');

    // Bollards along commercial curb edge (sidewalk only — never grass yards like Serra Verde MERCADO)
    for (const bx of [b.minTx, b.maxTx]) {
      if (getTile(tiles, bx, b.doorTile.ty + 1) === 'sidewalk') {
        tryAddProp('bollard', bx, b.doorTile.ty + 1, 'S', 'Balizador');
      }
    }
  }

  // =========================================================================
  // PASS 4: Perimeter Fences & Hedges (Guaranteed Open Walkable Front Gates)
  // =========================================================================

  for (const b of buildings) {
    if (b.kind !== 'neighbor_house' && b.kind !== 'player_home') {
      continue;
    }
    const cityId = getCityId(cities, b.minTx, b.minTy);
    let fenceKind: StreetPropKind;
    if (b.style?.gardenStyle === 'hedges') {
      fenceKind = 'hedge';
    } else if (cityId === 'porto_sol') {
      fenceKind = ((b.minTx + b.minTy) >> 1) % 2 === 0 ? 'iron_fence' : 'brick_wall';
    } else if (cityId === 'serra_verde') {
      fenceKind = 'wood_fence';
    } else {
      fenceKind = (b.minTx + b.minTy) % 3 === 0 ? 'hedge' : 'wood_fence';
    }

    const fenceLabel =
      fenceKind === 'hedge'
        ? 'Cerca Viva'
        : fenceKind === 'iron_fence'
          ? 'Grade de Ferro'
          : fenceKind === 'brick_wall'
            ? 'Muro de Tijolos'
            : 'Cerca de Madeira';

    // North rear edge (ty = b.minTy - 1)
    for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
      const ty = b.minTy - 1;
      if (getTile(tiles, tx, ty) === 'grass' && !drivewayTiles.has(tx, ty)) {
        tryAddProp(fenceKind, tx, ty, 'N', fenceLabel);
      }
    }

    // West & East side edges (leave south front ty >= b.maxTy + 1 and narrow 1-tile alleys open!)
    for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
      if (
        getTile(tiles, b.minTx - 1, ty) === 'grass' &&
        !drivewayTiles.has(b.minTx - 1, ty) &&
        !buildingOccupied.has(b.minTx - 2, ty)
      ) {
        tryAddProp(fenceKind, b.minTx - 1, ty, 'W', fenceLabel);
      }
      if (
        getTile(tiles, b.maxTx + 1, ty) === 'grass' &&
        !drivewayTiles.has(b.maxTx + 1, ty) &&
        !buildingOccupied.has(b.maxTx + 2, ty)
      ) {
        tryAddProp(fenceKind, b.maxTx + 1, ty, 'E', fenceLabel);
      }
    }
  }

  // Post-pass: prune isolated 1-tile brick_wall / wood_fence / iron_fence stubs
  // (0 cardinal neighbors of the same perimeter category) so no lonely wall stubs remain.
  {
    const PRUNABLE_STUB_KINDS = new Set<StreetPropKind>(['brick_wall', 'wood_fence', 'iron_fence']);
    const fenceCoords = new Map<string, StreetPropKind>();
    for (const p of streetProps) {
      if (PRUNABLE_STUB_KINDS.has(p.kind)) {
        fenceCoords.set(`${p.tx},${p.ty}`, p.kind);
      }
    }
    if (fenceCoords.size > 0) {
      const removed = new Set<StreetProp>();
      for (const p of streetProps) {
        if (!PRUNABLE_STUB_KINDS.has(p.kind)) {
          continue;
        }
        const hasNeighbor = CARDINALS.some((d) =>
          fenceCoords.has(`${p.tx + d.dx},${p.ty + d.dy}`),
        );
        if (!hasNeighbor) {
          removed.add(p);
        }
      }
      if (removed.size > 0) {
        const kept = streetProps.filter((p) => !removed.has(p));
        streetProps.length = 0;
        for (const p of kept) {
          streetProps.push(p);
        }
        for (const p of removed) {
          occupiedPropTiles.delete(p.tx, p.ty);
        }
      }
    }
  }

  // =========================================================================
  // PASS 5: Ambient Parked Vehicles (5 Kinds, Non-Blocking for Routes & Doors)
  // =========================================================================

  // 5a. Commercial parking lots (guarantees all 5 kinds represented!)
  const commercialLotVehicles: ReadonlyArray<{
    kind: ParkedVehicleKind;
    tx: number;
    ty: number;
    facing: CardinalFacing;
    color: number;
  }> = [
    // Mercado da Esquina (lot_mercado_esquina: 20..22, 5..8 — spacious single-truck loading bay)
    { kind: 'delivery_truck', tx: 21, ty: 6, facing: 'S', color: 0xe6eaee },
    // Seu Trabalho (lot_work: 237..240, 27..30 — centered clear of work_building & east neighbor hedge@(241,28..31))
    { kind: 'sedan', tx: 238, ty: 28, facing: 'S', color: 0x8c2d38 },
    // Mercado do Porto (lot_mercado_porto: 228..231, 43..46 — 2-tile lateral spacing, surrounded by sidewalk)
    { kind: 'delivery_truck', tx: 228, ty: 45, facing: 'N', color: 0xd8cfb8 },
    { kind: 'taxi', tx: 230, ty: 45, facing: 'N', color: 0xe2b72f },
    // Empório da Serra (lot_emporio_serra: 162..165, 240..243 — clears bike_rack@(162,244))
    { kind: 'pickup', tx: 163, ty: 242, facing: 'N', color: 0x8c2d38 },
    { kind: 'van', tx: 165, ty: 242, facing: 'N', color: 0x2f527a },
  ];

  for (const v of commercialLotVehicles) {
    tryAddVehicle(v.kind, v.tx, v.ty, v.facing, v.color);
  }

  // 5b. Residential paved driveways (~35% deterministic, capped at 28 across 3 larger cities;
  // skip unpaved grass/forest/park tiles so zero parked vehicles sit on lawns like player_home (3,5))
  let drivewayVehicles = 0;
  for (const cand of drivewayCandidates) {
    if (drivewayVehicles >= 28) {
      break;
    }
    const baseTile = getTile(tiles, cand.tx, cand.ty);
    if (baseTile !== 'sidewalk' && baseTile !== 'road') {
      continue;
    }
    const h = hashCoords(0x4d2a9, cand.tx, cand.ty);
    if (h % 100 >= 35) {
      continue;
    }
    const kind: ParkedVehicleKind = h % 3 === 0 ? 'pickup' : 'sedan';
    const color = VEHICLE_COLORS[h % VEHICLE_COLORS.length]!;
    if (tryAddVehicle(kind, cand.tx, cand.ty, cand.facing, color)) {
      drivewayVehicles += 1;
    }
  }

  // 5c. Roadside curb parking (urban streets only; bans highways, intersections < 8, crosswalks < 5, doors < 4)
  const roadsideGrid = new SpatialPointGrid(16);
  const roadIntersections = input.roadIntersections ?? [];
  const highwayMask = input.highwayMask;
  const isNearCrosswalk = (tx: number, ty: number): boolean => {
    for (let dy = -5; dy <= 5; dy += 1) {
      for (let dx = -5; dx <= 5; dx += 1) {
        if (dx * dx + dy * dy < 25 && crosswalkTiles.has(tileKey(tx + dx, ty + dy))) {
          return true;
        }
      }
    }
    return false;
  };
  const isNearIntersection = (tx: number, ty: number): boolean => {
    for (let i = 0; i < roadIntersections.length; i += 1) {
      const ip = roadIntersections[i]!;
      const dx = tx - ip.x;
      const dy = ty - ip.y;
      if (dx * dx + dy * dy < 64) {
        return true;
      }
    }
    return false;
  };
  const isNearDoor = (tx: number, ty: number): boolean => {
    for (let i = 0; i < input.buildings.length; i += 1) {
      const d = input.buildings[i]!.doorTile;
      const dx = tx - d.tx;
      const dy = ty - d.ty;
      if (dx * dx + dy * dy < 16) {
        return true;
      }
    }
    return false;
  };

  for (let ty = 4; ty < WORLD_SIZE_TILES - 4 && roadsideGrid.size < 24; ty += 1) {
    for (let tx = 4; tx < WORLD_SIZE_TILES - 4 && roadsideGrid.size < 24; tx += 1) {
      if (getTile(tiles, tx, ty) !== 'road') {
        continue;
      }
      if (getContainingCity(cities, tx, ty) === null) {
        continue;
      }
      if (highwayMask && highwayMask[ty * WORLD_SIZE_TILES + tx] === 1) {
        continue;
      }
      if (
        protectedTiles.has(tx, ty) ||
        roadMarkedTiles.has(tx, ty) ||
        isNearIntersection(tx, ty) ||
        isNearCrosswalk(tx, ty) ||
        isNearDoor(tx, ty)
      ) {
        continue;
      }
      if (!roadsideGrid.isFarEnough(tx, ty, 16)) {
        continue;
      }

      // Find which cardinal side has a straight sidewalk curb with longitudinal continuity
      // (prevents parked vehicles like 4.86m pickups from intersecting chamfered diagonal corners)
      let parkFacing: CardinalFacing | null = null;
      for (const dir of CARDINALS) {
        if (getTile(tiles, tx + dir.dx, ty + dir.dy) !== 'sidewalk') {
          continue;
        }
        const opp1 = getTile(tiles, tx - dir.dx, ty - dir.dy);
        const opp2 = getTile(tiles, tx - dir.dx * 2, ty - dir.dy * 2);
        if (opp1 !== 'road' || opp2 !== 'road') {
          continue;
        }
        // Longitudinal axis is perpendicular to curb normal (dir)
        const ax = dir.dy !== 0 ? 1 : 0;
        const ay = dir.dx !== 0 ? 1 : 0;
        const hasStraightCurb =
          getTile(tiles, tx - ax, ty - ay) === 'road' &&
          getTile(tiles, tx + ax, ty + ay) === 'road' &&
          getTile(tiles, tx - ax * 2, ty - ay * 2) === 'road' &&
          getTile(tiles, tx + ax * 2, ty + ay * 2) === 'road' &&
          getTile(tiles, tx + dir.dx - ax, ty + dir.dy - ay) === 'sidewalk' &&
          getTile(tiles, tx + dir.dx + ax, ty + dir.dy + ay) === 'sidewalk' &&
          getTile(tiles, tx + dir.dx - ax * 2, ty + dir.dy - ay * 2) === 'sidewalk' &&
          getTile(tiles, tx + dir.dx + ax * 2, ty + dir.dy + ay * 2) === 'sidewalk';
        if (hasStraightCurb) {
          parkFacing = dir.dy !== 0 ? (dir.dy < 0 ? 'E' : 'W') : dir.dx < 0 ? 'S' : 'N';
          break;
        }
      }
      if (!parkFacing) {
        continue;
      }

      const h = hashCoords(0x91f3b, tx, ty);
      if (h % 7 !== 0) {
        continue;
      }
      const kinds: ReadonlyArray<ParkedVehicleKind> = ['sedan', 'van', 'pickup', 'taxi'];
      const kind = kinds[h % kinds.length]!;
      const color = kind === 'taxi' ? 0xe2b72f : VEHICLE_COLORS[(h >>> 4) % VEHICLE_COLORS.length]!;
      if (tryAddVehicle(kind, tx, ty, parkFacing, color)) {
        roadsideGrid.add(tx, ty);
      }
    }
  }

  // =========================================================================
  // PASS 5.5: Deterministic Forest & Countryside Trees + Undergrowth
  // =========================================================================
  // Uses hashCoords (zero Math.random()) and a SpatialPointGrid(2) with
  // minManhattanDist = 2 so solid trees NEVER form an impassable wall and
  // woodland paths remain comfortably walkable.

  const forestTreeGrid = new SpatialPointGrid(2);
  const isNearRoadOrWater = (tx: number, ty: number, radius: number): boolean => {
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        const nt = getTile(tiles, tx + dx, ty + dy);
        if (nt === 'road' || nt === 'bridge' || nt === 'water') {
          return true;
        }
      }
    }
    return false;
  };

  for (let ty = 2; ty < WORLD_SIZE_TILES - 2; ty += 1) {
    for (let tx = 2; tx < WORLD_SIZE_TILES - 2; tx += 1) {
      const tile = getTile(tiles, tx, ty);
      if (tile !== 'forest' && tile !== 'grass') {
        continue;
      }
      // Keep rural trees outside city footprints (city parks & yards already have curated flora)
      if (tile === 'grass' && getContainingCity(cities, tx, ty) !== null) {
        continue;
      }
      if (
        protectedTiles.has(tx, ty) ||
        occupiedPropTiles.has(tx, ty) ||
        occupiedVehicleTiles.has(tx, ty) ||
        buildingOccupied.has(tx, ty)
      ) {
        continue;
      }

      const h = hashCoords(0x6b2f1d, tx, ty);
      const roll = h % 1000;
      const isMountain = ty >= 145;

      if (tile === 'forest') {
        // Keep 1-tile clearance from roads/bridges/water so highway shoulders stay crisp
        if (isNearRoadOrWater(tx, ty, 1)) {
          continue;
        }
        // Solid canopy trees spaced >= 2 Chebyshev tiles (no 8-neighbor adjacency, zero 1-tile diamond pockets)
        if (roll < 220 && forestTreeGrid.isFarEnoughChebyshev(tx, ty, 2)) {
          const speciesRoll = (h >>> 10) % 100;
          let treeKind: StreetPropKind;
          let label: string;
          if (isMountain) {
            if (speciesRoll < 48) {
              treeKind = 'pine_tree';
              label = 'Pinheiro da Mata';
            } else if (speciesRoll < 78) {
              treeKind = 'oak_tree';
              label = 'Carvalho';
            } else if (speciesRoll < 94) {
              treeKind = 'birch_tree';
              label = 'Bétula';
            } else {
              treeKind = 'park_tree';
              label = 'Árvore da Floresta';
            }
          } else {
            if (speciesRoll < 42) {
              treeKind = 'oak_tree';
              label = 'Carvalho';
            } else if (speciesRoll < 70) {
              treeKind = 'birch_tree';
              label = 'Bétula';
            } else if (speciesRoll < 86) {
              treeKind = 'pine_tree';
              label = 'Pinheiro';
            } else if (speciesRoll < 96) {
              treeKind = 'park_tree';
              label = 'Árvore da Floresta';
            } else {
              treeKind = 'flowering_tree';
              label = 'Ipê Florido';
            }
          }
          if (tryAddProp(treeKind, tx, ty, 'S', label)) {
            forestTreeGrid.add(tx, ty);
          }
        } else if (roll >= 220 && roll < 285) {
          // Non-blocking decorative forest undergrowth
          tryAddProp('bush_cluster', tx, ty, 'S', 'Arbusto Silvestre');
        }
      } else {
        // Rural countryside grass: sparse scenic trees & bushes, >= 2 tiles from roads/water
        if (isNearRoadOrWater(tx, ty, 2)) {
          continue;
        }
        if (roll < 22 && forestTreeGrid.isFarEnoughChebyshev(tx, ty, 3)) {
          const speciesRoll = (h >>> 10) % 4;
          const treeKind: StreetPropKind =
            speciesRoll === 0
              ? 'oak_tree'
              : speciesRoll === 1
                ? 'birch_tree'
                : speciesRoll === 2
                  ? 'pine_tree'
                  : 'flowering_tree';
          const label =
            treeKind === 'oak_tree'
              ? 'Carvalho do Campo'
              : treeKind === 'birch_tree'
                ? 'Bétula do Campo'
                : treeKind === 'pine_tree'
                  ? 'Pinheiro do Campo'
                  : 'Árvore Florida';
          if (tryAddProp(treeKind, tx, ty, 'S', label)) {
            forestTreeGrid.add(tx, ty);
          }
        } else if (roll >= 22 && roll < 36) {
          tryAddProp('bush_cluster', tx, ty, 'S', 'Arbusto Campestre');
        }
      }
    }
  }

  // =========================================================================
  // PASS 6: Ground Micro-Details & Urban Wear
  // =========================================================================

  for (let ty = 1; ty < WORLD_SIZE_TILES - 1; ty += 1) {
    for (let tx = 1; tx < WORLD_SIZE_TILES - 1; tx += 1) {
      if (occupiedPropTiles.has(tx, ty) || occupiedVehicleTiles.has(tx, ty) || buildingOccupied.has(tx, ty)) {
        continue;
      }
      const tile = getTile(tiles, tx, ty);
      const h = hashCoords(0x57a3e7, tx, ty);
      const r = (h % 1000) / 1000;
      const variant = (h >>> 10) % 4;

      if (tile === 'road' && !roadMarkedTiles.has(tx, ty)) {
        const adjacentToSidewalk = CARDINALS.some(
          (d) => getTile(tiles, tx + d.dx, ty + d.dy) === 'sidewalk',
        );
        if (adjacentToSidewalk && r < 0.028) {
          const curbDir = CARDINALS.find((d) => getTile(tiles, tx + d.dx, ty + d.dy) === 'sidewalk');
          decals.push({ kind: 'storm_drain', tx, ty, rotation: curbDir?.rot ?? 0, variant });
        } else if (!adjacentToSidewalk && r < 0.015) {
          decals.push({ kind: 'manhole', tx, ty, variant });
        } else if (r < 0.055) {
          decals.push({ kind: 'asphalt_crack', tx, ty, variant });
        } else if (r < 0.072) {
          decals.push({ kind: 'puddle', tx, ty, variant });
        }
      } else if (tile === 'sidewalk' && !sidewalkMarkedTiles.has(tx, ty) && !groundPavedTiles.has(tx, ty)) {
        if (r < 0.014) {
          decals.push({ kind: 'utility_box', tx, ty, variant });
        } else if (r < 0.034) {
          decals.push({ kind: 'litter', tx, ty, variant });
        } else if (r < 0.044) {
          decals.push({ kind: 'puddle', tx, ty, variant });
        }
      } else if ((tile === 'grass' || tile === 'park' || tile === 'forest') && !groundPavedTiles.has(tx, ty)) {
        const leafThreshold = tile === 'forest' ? 0.16 : tile === 'park' ? 0.145 : 0.085;
        if (r < 0.055) {
          decals.push({ kind: 'grass_tuft', tx, ty, variant });
        } else if (r < leafThreshold) {
          decals.push({ kind: 'fallen_leaves', tx, ty, variant });
        }
      }
    }
  }

  return {
    streetProps,
    decals,
    parkedVehicles,
  };
}
