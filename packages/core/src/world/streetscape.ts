import { hashCoords } from '../rng/prng.js';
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
  isInteriorFloorTile,
  isResidentialBuildingKind,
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
    minTx: 67,
    minTy: 13,
    maxTx: 70,
    maxTy: 16,
    apronTiles: [
      { tx: 67, ty: 17 },
      { tx: 68, ty: 17 },
      { tx: 69, ty: 17 },
      { tx: 70, ty: 17 },
    ],
    stallFacing: 'S',
  },
  {
    id: 'lot_mercado_porto',
    cityId: 'porto_sol',
    minTx: 66,
    minTy: 28,
    maxTx: 69,
    maxTy: 30,
    apronTiles: [
      { tx: 66, ty: 27 },
      { tx: 67, ty: 27 },
      { tx: 68, ty: 27 },
      { tx: 69, ty: 27 },
    ],
    stallFacing: 'N',
  },
  {
    id: 'lot_emporio_serra',
    cityId: 'serra_verde',
    minTx: 60,
    minTy: 64,
    maxTx: 63,
    maxTy: 67,
    apronTiles: [
      { tx: 60, ty: 63 },
      { tx: 61, ty: 63 },
      { tx: 62, ty: 63 },
      { tx: 63, ty: 63 },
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

function inBounds(tx: number, ty: number): boolean {
  return tx >= 0 && tx < WORLD_SIZE_TILES && ty >= 0 && ty < WORLD_SIZE_TILES;
}

function getTile(tiles: ReadonlyArray<TileKind>, tx: number, ty: number): TileKind | null {
  if (!inBounds(tx, ty)) {
    return null;
  }
  return tiles[ty * WORLD_SIZE_TILES + tx] ?? null;
}

function getCityId(cities: ReadonlyArray<CityRegion>, tx: number, ty: number): CityId {
  for (const c of cities) {
    if (tx >= c.minTx && tx <= c.maxTx && ty >= c.minTy && ty <= c.maxTy) {
      return c.id;
    }
  }
  return 'vila_aurora';
}

function getCityName(cities: ReadonlyArray<CityRegion>, cityId: CityId): string {
  return cities.find((c) => c.id === cityId)?.name ?? 'Vila Aurora';
}

function isTileWalkableBase(kind: TileKind | null): boolean {
  return kind !== null && kind !== 'building';
}

function buildProtectedTiles(
  buildings: ReadonlyArray<BuildingFootprint>,
  pois: ReadonlyArray<Poi>,
): Set<string> {
  const protectedTiles = new Set<string>();

  // 1. Player home spawn & front corridor: x in 4..9, y in 8..11
  for (let ty = 8; ty <= 11; ty += 1) {
    for (let tx = 4; tx <= 9; tx += 1) {
      protectedTiles.add(tileKey(tx, ty));
    }
  }

  // 2. Player car spawn & test zone: x in 4..18, y in 12..15
  for (let ty = 12; ty <= 15; ty += 1) {
    for (let tx = 4; tx <= 18; tx += 1) {
      protectedTiles.add(tileKey(tx, ty));
    }
  }

  // 3. Commercial entrance approaches
  for (let ty = 8; ty <= 10; ty += 1) {
    protectedTiles.add(tileKey(18, ty));
  }
  for (let ty = 16; ty <= 19; ty += 1) {
    protectedTiles.add(tileKey(64, ty));
  }
  for (let ty = 32; ty <= 33; ty += 1) {
    protectedTiles.add(tileKey(72, ty));
  }
  for (let ty = 68; ty <= 69; ty += 1) {
    protectedTiles.add(tileKey(58, ty));
  }
  // Posto Sol center drive-through lane
  for (let ty = 17; ty <= 19; ty += 1) {
    protectedTiles.add(tileKey(44, ty));
  }

  // 4. Every building's doorTile and immediate front/side clearance
  for (const b of buildings) {
    const { tx: dx, ty: dy } = b.doorTile;
    protectedTiles.add(tileKey(dx, dy));
    protectedTiles.add(tileKey(dx, dy + 1));
    protectedTiles.add(tileKey(dx - 1, dy));
    protectedTiles.add(tileKey(dx + 1, dy));
  }

  // 5. Every POI tile
  for (const p of pois) {
    protectedTiles.add(tileKey(p.tx, p.ty));
  }

  return protectedTiles;
}

/**
 * Pure deterministic streetscape generator for the fixed 96x96 3-city world.
 * Generates road markings, parking lots, driveways, rich city parks, street furniture,
 * perimeter fences/hedges with open front gates, ambient parked vehicles, and ground micro-details.
 */
export function generateStreetscape(input: StreetscapeInput): StreetscapeResult {
  const { tiles, buildings, pois, cities } = input;
  const streetProps: StreetProp[] = [];
  const decals: GroundDecal[] = [];
  const parkedVehicles: ParkedVehicle[] = [];

  const protectedTiles = buildProtectedTiles(buildings, pois);
  const occupiedPropTiles = new Set<string>();
  const occupiedVehicleTiles = new Set<string>();
  const crosswalkTiles = new Set<string>();
  const roadMarkedTiles = new Set<string>();
  const sidewalkMarkedTiles = new Set<string>();
  const groundPavedTiles = new Set<string>();
  const drivewayTiles = new Set<string>();
  const drivewayCandidates: Array<{ tx: number; ty: number; facing: CardinalFacing; cityId: CityId }> = [];

  const buildingOccupied = new Set<string>();
  for (const b of buildings) {
    for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
      for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
        buildingOccupied.add(tileKey(tx, ty));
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
    const key = tileKey(tx, ty);
    if (occupiedPropTiles.has(key) || occupiedVehicleTiles.has(key) || buildingOccupied.has(key)) {
      return false;
    }
    const tile = getTile(tiles, tx, ty);
    if (
      tile === null ||
      !isTileWalkableBase(tile) ||
      tile === 'road' ||
      isInteriorFloorTile(tile)
    ) {
      return false;
    }
    const blocksMovement = SOLID_PROP_KINDS.has(kind);
    if (protectedTiles.has(key)) {
      if (blocksMovement || !options?.allowProtectedIfNonBlocking) {
        return false;
      }
    }
    occupiedPropTiles.add(key);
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
    if (!inBounds(tx, ty)) {
      return false;
    }
    const key = tileKey(tx, ty);
    if (
      protectedTiles.has(key) ||
      occupiedPropTiles.has(key) ||
      occupiedVehicleTiles.has(key) ||
      buildingOccupied.has(key)
    ) {
      return false;
    }
    occupiedVehicleTiles.add(key);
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
          sidewalkMarkedTiles.add(tileKey(tx, ty));
          curbSidewalkTiles.push({ tx, ty, roadFacing: dir.facing, rot: dir.rot });
          break;
        }
      }
    }
  }

  // 1b. Zebra crosswalks & stop lines at key landmark road slices
  const horizontalCrosswalkXs = [18, 30, 54, 64, 72, 38, 50];
  for (const cx of horizontalCrosswalkXs) {
    let ty = 2;
    while (ty < WORLD_SIZE_TILES - 2) {
      if (getTile(tiles, cx, ty) !== 'road') {
        ty += 1;
        continue;
      }
      const startY = ty;
      while (ty < WORLD_SIZE_TILES - 2 && getTile(tiles, cx, ty) === 'road') {
        ty += 1;
      }
      const endY = ty - 1;
      const span = endY - startY + 1;
      if (span >= 3 && span <= 6) {
        for (let y = startY; y <= endY; y += 1) {
          const k = tileKey(cx, y);
          crosswalkTiles.add(k);
          roadMarkedTiles.add(k);
          decals.push({ kind: 'zebra_crosswalk', tx: cx, ty: y, rotation: 0 });
          // Stop line 1 tile west (approaching eastbound) if road
          if (getTile(tiles, cx - 1, y) === 'road' && !crosswalkTiles.has(tileKey(cx - 1, y))) {
            decals.push({ kind: 'stop_line', tx: cx - 1, ty: y, rotation: 0 });
            roadMarkedTiles.add(tileKey(cx - 1, y));
          }
        }
      }
    }
  }

  const verticalCrosswalkYs = [24, 38, 66];
  for (const cy of verticalCrosswalkYs) {
    let tx = 2;
    while (tx < WORLD_SIZE_TILES - 2) {
      if (getTile(tiles, tx, cy) !== 'road') {
        tx += 1;
        continue;
      }
      const startX = tx;
      while (tx < WORLD_SIZE_TILES - 2 && getTile(tiles, tx, cy) === 'road') {
        tx += 1;
      }
      const endX = tx - 1;
      const span = endX - startX + 1;
      if (span >= 3 && span <= 6) {
        for (let x = startX; x <= endX; x += 1) {
          const k = tileKey(x, cy);
          if (crosswalkTiles.has(k)) {
            continue;
          }
          crosswalkTiles.add(k);
          roadMarkedTiles.add(k);
          decals.push({ kind: 'zebra_crosswalk', tx: x, ty: cy, rotation: 90 });
          if (getTile(tiles, x, cy - 1) === 'road' && !crosswalkTiles.has(tileKey(x, cy - 1))) {
            decals.push({ kind: 'stop_line', tx: x, ty: cy - 1, rotation: 90 });
            roadMarkedTiles.add(tileKey(x, cy - 1));
          }
        }
      }
    }
  }

  // 1c. Dashed centerlines along roads
  for (let ty = 2; ty < WORLD_SIZE_TILES - 2; ty += 1) {
    for (let tx = 2; tx < WORLD_SIZE_TILES - 2; tx += 1) {
      if (getTile(tiles, tx, ty) !== 'road') {
        continue;
      }
      const k = tileKey(tx, ty);
      if (roadMarkedTiles.has(k)) {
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
        roadMarkedTiles.add(k);
      } else if (hSpan <= 5 && vSpan >= 6 && westDist === Math.floor((hSpan - 1) / 2) && ty % 2 === 0) {
        decals.push({ kind: 'dashed_centerline', tx, ty, rotation: 90, variant: 0 });
        roadMarkedTiles.add(k);
      }
    }
  }

  // 1d. Commercial parking lots (parking_stall decals)
  for (const lot of COMMERCIAL_PARKING_LOTS) {
    const stallRowY = lot.stallFacing === 'S' ? lot.minTy : lot.maxTy;
    const stallRot = lot.stallFacing === 'S' ? 180 : 0;
    for (let tx = lot.minTx; tx <= lot.maxTx; tx += 1) {
      decals.push({ kind: 'parking_stall', tx, ty: stallRowY, rotation: stallRot });
      sidewalkMarkedTiles.add(tileKey(tx, stallRowY));
      groundPavedTiles.add(tileKey(tx, stallRowY));
    }
    // Second stall row if lot is deep enough (4+ tiles tall)
    if (lot.maxTy - lot.minTy >= 3) {
      const secondY = lot.stallFacing === 'S' ? lot.minTy + 1 : lot.maxTy - 1;
      decals.push({ kind: 'parking_stall', tx: lot.maxTx, ty: secondY, rotation: 270 });
      sidewalkMarkedTiles.add(tileKey(lot.maxTx, secondY));
      groundPavedTiles.add(tileKey(lot.maxTx, secondY));
    }
  }

  // 1e. Residential driveways & front stone paths
  for (const b of buildings) {
    if (b.kind !== 'player_home' && b.kind !== 'neighbor_house') {
      continue;
    }
    const doorKey = tileKey(b.doorTile.tx, b.doorTile.ty);
    if (b.kind === 'player_home' || b.style?.gardenStyle === 'stone_path' || (b.minTx + b.minTy) % 3 === 0) {
      decals.push({ kind: 'stone_path', tx: b.doorTile.tx, ty: b.doorTile.ty });
      groundPavedTiles.add(doorKey);
      sidewalkMarkedTiles.add(doorKey);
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
        const k = tileKey(colX, ty);
        if (
          (t !== 'grass' && t !== 'sidewalk') ||
          buildingOccupied.has(k) ||
          buildingOccupied.has(tileKey(outerX, ty)) ||
          drivewayTiles.has(k)
        ) {
          valid = false;
          break;
        }
      }
      if (valid) {
        for (let ty = startY; ty <= endY; ty += 1) {
          const k = tileKey(colX, ty);
          decals.push({ kind: 'driveway', tx: colX, ty });
          drivewayTiles.add(k);
          groundPavedTiles.add(k);
          sidewalkMarkedTiles.add(k);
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
    const k = tileKey(tx, ty);
    decals.push({ kind, tx, ty });
    groundPavedTiles.add(k);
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

  // 2b. Mirante do Porto (Porto Sol, center 70, 34)
  for (let ty = 33; ty <= 35; ty += 1) {
    for (let tx = 68; tx <= 72; tx += 1) {
      addParkDecal('plaza_paving', tx, ty);
    }
  }
  for (const [px, py] of [
    [67, 34], [73, 34], [70, 32], [70, 36],
  ] as const) {
    addParkDecal('park_path', px, py);
  }
  addParkProp('fountain', 70, 34, 'S', 'Fonte do Mirante');
  addParkProp('bench', 68, 33, 'S', 'Banco do Mirante');
  addParkProp('bench', 72, 33, 'S', 'Banco do Mirante');
  addParkProp('bench', 68, 36, 'N', 'Banco do Mirante');
  addParkProp('bench', 72, 36, 'N', 'Banco do Mirante');
  addParkProp('lantern_post', 67, 33, 'S', 'Lanterna do Porto');
  addParkProp('lantern_post', 73, 33, 'S', 'Lanterna do Porto');
  addParkProp('lantern_post', 67, 36, 'N', 'Lanterna do Porto');
  addParkProp('lantern_post', 73, 36, 'N', 'Lanterna do Porto');
  addParkProp('planter', 69, 32, 'S', 'Floreira do Mirante');
  addParkProp('planter', 71, 32, 'S', 'Floreira do Mirante');
  addParkProp('park_tree', 66, 34, 'S', 'Árvore do Porto');
  addParkProp('flowering_tree', 74, 34, 'S', 'Árvore Florida');
  addParkProp('park_tree', 69, 37, 'S', 'Árvore do Porto');
  addParkProp('trash_bin', 71, 36, 'S', 'Lixeira do Mirante');

  // 2c. Parque da Serra (Serra Verde, center 38, 66)
  for (let tx = 36; tx <= 41; tx += 1) {
    addParkDecal('park_path', tx, 64);
    addParkDecal('park_path', tx, 68);
  }
  for (let ty = 65; ty <= 67; ty += 1) {
    addParkDecal('park_path', 36, ty);
    addParkDecal('park_path', 41, ty);
  }
  addParkProp('pond', 38, 66, 'S', 'Lago da Serra');
  addParkProp('pond', 39, 66, 'S', 'Lago da Serra');
  addParkProp('gazebo', 35, 65, 'E', 'Pavilhão da Serra');
  addParkProp('bench', 37, 64, 'S', 'Banco do Parque');
  addParkProp('bench', 40, 64, 'S', 'Banco do Parque');
  addParkProp('bench', 37, 68, 'N', 'Banco do Parque');
  addParkProp('bench', 40, 68, 'N', 'Banco do Parque');
  addParkProp('lantern_post', 36, 63, 'S', 'Lanterna da Serra');
  addParkProp('lantern_post', 41, 63, 'S', 'Lanterna da Serra');
  addParkProp('lantern_post', 36, 69, 'N', 'Lanterna da Serra');
  addParkProp('lantern_post', 41, 69, 'N', 'Lanterna da Serra');
  addParkProp('pine_tree', 34, 64, 'S', 'Pinheiro da Serra');
  addParkProp('pine_tree', 34, 67, 'S', 'Pinheiro da Serra');
  addParkProp('pine_tree', 42, 64, 'S', 'Pinheiro da Serra');
  addParkProp('pine_tree', 42, 67, 'S', 'Pinheiro da Serra');
  addParkProp('pine_tree', 38, 62, 'S', 'Pinheiro da Serra');
  addParkProp('pine_tree', 39, 70, 'S', 'Pinheiro da Serra');
  addParkProp('trash_bin', 35, 68, 'S', 'Lixeira da Serra');

  // =========================================================================
  // PASS 2.5: Gas Station Forecourt, City Welcome Signs, Street Signs & Notice Boards
  // =========================================================================

  // 2.5a. Posto Sol forecourt paving & fuel pumps
  for (let ty = 17; ty <= 19; ty += 1) {
    for (let tx = 41; tx <= 47; tx += 1) {
      const tk = tileKey(tx, ty);
      if (!groundPavedTiles.has(tk)) {
        decals.push({ kind: 'plaza_paving', tx, ty });
        groundPavedTiles.add(tk);
      }
    }
  }
  tryAddProp('fuel_pump', 42, 18, 'S', 'Bomba de Combustível 1', {
    metadata: { stationId: 'gas_station:42,14', pumpNumber: 1, fuelPrice: 2 },
  });
  tryAddProp('fuel_pump', 46, 18, 'S', 'Bomba de Combustível 2', {
    metadata: { stationId: 'gas_station:42,14', pumpNumber: 2, fuelPrice: 2 },
  });

  // 2.5b. City border welcome signs (all 3 cities, non-blocking)
  const welcomeSigns: ReadonlyArray<{
    tx: number;
    ty: number;
    facing: CardinalFacing;
    label: string;
    cityId: CityId;
    subtitle: string;
  }> = [
    {
      tx: 43,
      ty: 26,
      facing: 'E',
      label: 'Bem-vindo a Vila Aurora',
      cityId: 'vila_aurora',
      subtitle: 'Bairro Jardim',
    },
    {
      tx: 21,
      ty: 46,
      facing: 'S',
      label: 'Bem-vindo a Vila Aurora',
      cityId: 'vila_aurora',
      subtitle: 'Bairro Jardim',
    },
    {
      tx: 50,
      ty: 26,
      facing: 'W',
      label: 'Bem-vindo a Porto Sol',
      cityId: 'porto_sol',
      subtitle: 'Centro Comercial',
    },
    {
      tx: 22,
      ty: 49,
      facing: 'N',
      label: 'Bem-vindo a Serra Verde',
      cityId: 'serra_verde',
      subtitle: 'Cidade Serrana',
    },
    {
      tx: 85,
      ty: 49,
      facing: 'N',
      label: 'Bem-vindo a Serra Verde',
      cityId: 'serra_verde',
      subtitle: 'Cidade Serrana',
    },
  ];
  for (const ws of welcomeSigns) {
    tryAddProp('welcome_sign', ws.tx, ws.ty, ws.facing, ws.label, {
      allowProtectedIfNonBlocking: true,
      metadata: { cityId: ws.cityId, subtitle: ws.subtitle },
    });
  }

  // 2.5c. Named intersection street signs across all 3 cities (non-blocking)
  const streetSigns: ReadonlyArray<{
    tx: number;
    ty: number;
    facing: CardinalFacing;
    streetName: string;
  }> = [
    { tx: 11, ty: 11, facing: 'S', streetName: 'Av. Aurora' },
    { tx: 16, ty: 30, facing: 'S', streetName: 'Rua das Flores' },
    { tx: 37, ty: 29, facing: 'W', streetName: 'Alameda da Praça' },
    { tx: 57, ty: 19, facing: 'S', streetName: 'Av. do Porto' },
    { tx: 64, ty: 38, facing: 'S', streetName: 'Rua do Cais' },
    { tx: 77, ty: 16, facing: 'S', streetName: 'Av. Comercial' },
    { tx: 24, ty: 52, facing: 'S', streetName: 'Estrada da Serra' },
    { tx: 45, ty: 57, facing: 'N', streetName: 'Rua dos Pinheiros' },
    { tx: 54, ty: 75, facing: 'W', streetName: 'Av. do Mirante' },
  ];
  for (const ss of streetSigns) {
    tryAddProp('street_sign', ss.tx, ss.ty, ss.facing, ss.streetName, {
      allowProtectedIfNonBlocking: true,
      metadata: { streetName: ss.streetName },
    });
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
      tx: 70,
      ty: 36,
      facing: 'N',
      label: 'Mural Comunitário — Porto Sol',
      metadata: {
        title: 'Avisos de Porto Sol',
        notice1: 'Clínica Saúde Vital com atendimento ampliado na Av. Comercial.',
        notice2: 'Café do Cais serve expresso artesanal em frente ao Mirante.',
      },
    },
    {
      tx: 38,
      ty: 69,
      facing: 'N',
      label: 'Mural Comunitário — Serra Verde',
      metadata: {
        title: 'Avisos de Serra Verde',
        notice1: 'Clube do livro na Livraria da Serra toda sexta.',
        notice2: 'Trilha do Lago da Serra recém-sinalizada entre os pinheiros.',
      },
    },
    {
      tx: 64,
      ty: 56,
      facing: 'S',
      label: 'Quadro de Avisos — Serra Verde',
      metadata: {
        title: 'Centro Comunitário da Serra',
        notice1: 'Café da Serra e Empório abertos diariamente.',
        notice2: 'Atenção nas curvas da Estrada da Serra.',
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

  // Helper for spacing check
  const isFarEnough = (
    placed: ReadonlyArray<TileCoord>,
    tx: number,
    ty: number,
    minDist: number,
  ): boolean => {
    for (const p of placed) {
      if (Math.abs(p.tx - tx) + Math.abs(p.ty - ty) < minDist) {
        return false;
      }
    }
    return true;
  };

  // 3a. Bus stops (guaranteed >= 2 per city)
  const busStopPlaced: TileCoord[] = [];
  const busStopCountByCity: Record<CityId, number> = {
    vila_aurora: 0,
    porto_sol: 0,
    serra_verde: 0,
  };
  for (const curb of curbSidewalkTiles) {
    const cityId = getCityId(cities, curb.tx, curb.ty);
    if (busStopCountByCity[cityId] >= 2) {
      continue;
    }
    if (protectedTiles.has(tileKey(curb.tx, curb.ty))) {
      continue;
    }
    if (!isFarEnough(busStopPlaced, curb.tx, curb.ty, 18)) {
      continue;
    }
    // Verify at least 3 walkable cardinal neighbors so bus stop never pinches sidewalk
    let walkableNeighbors = 0;
    for (const d of CARDINALS) {
      const nt = getTile(tiles, curb.tx + d.dx, curb.ty + d.dy);
      if (isTileWalkableBase(nt) && !occupiedPropTiles.has(tileKey(curb.tx + d.dx, curb.ty + d.dy))) {
        walkableNeighbors += 1;
      }
    }
    if (walkableNeighbors < 3) {
      continue;
    }
    const cityName = getCityName(cities, cityId);
    if (tryAddProp('bus_stop', curb.tx, curb.ty, curb.roadFacing, `Ponto de Ônibus — ${cityName}`)) {
      busStopPlaced.push({ tx: curb.tx, ty: curb.ty });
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

  // 3b. Streetlamps along curb sidewalks
  const streetlampPlaced: TileCoord[] = [];
  for (const curb of curbSidewalkTiles) {
    if ((curb.tx + curb.ty) % 7 !== 0) {
      continue;
    }
    if (!isFarEnough(streetlampPlaced, curb.tx, curb.ty, 7)) {
      continue;
    }
    if (
      tryAddProp('streetlamp', curb.tx, curb.ty, curb.roadFacing, 'Poste de Iluminação', {
        allowProtectedIfNonBlocking: false,
      })
    ) {
      streetlampPlaced.push({ tx: curb.tx, ty: curb.ty });
    }
  }

  // 3c. Power poles (offset from streetlamps)
  const powerPolePlaced: TileCoord[] = [];
  for (const curb of curbSidewalkTiles) {
    if ((curb.tx + curb.ty) % 11 !== 3) {
      continue;
    }
    if (!isFarEnough(powerPolePlaced, curb.tx, curb.ty, 12)) {
      continue;
    }
    if (tryAddProp('power_pole', curb.tx, curb.ty, curb.roadFacing, 'Poste de Energia')) {
      powerPolePlaced.push({ tx: curb.tx, ty: curb.ty });
    }
  }

  // 3d. Fire hydrants along curb sidewalks
  const hydrantPlaced: TileCoord[] = [];
  for (const curb of curbSidewalkTiles) {
    if ((curb.tx * 3 + curb.ty * 5) % 13 !== 0) {
      continue;
    }
    if (!isFarEnough(hydrantPlaced, curb.tx, curb.ty, 14)) {
      continue;
    }
    if (tryAddProp('fire_hydrant', curb.tx, curb.ty, curb.roadFacing, 'Hidrante')) {
      hydrantPlaced.push({ tx: curb.tx, ty: curb.ty });
    }
  }

  // 3e. Traffic signs near crosswalks
  const signPlaced: TileCoord[] = [];
  for (const cwKey of crosswalkTiles) {
    const [sx, sy] = cwKey.split(',');
    const cx = Number(sx);
    const cy = Number(sy);
    for (const d of CARDINALS) {
      const nx = cx + d.dx;
      const ny = cy + d.dy;
      if (getTile(tiles, nx, ny) !== 'sidewalk') {
        continue;
      }
      if (!isFarEnough(signPlaced, nx, ny, 8)) {
        continue;
      }
      const isStop = (nx + ny) % 2 === 0;
      if (
        tryAddProp('traffic_sign', nx, ny, d.facing, isStop ? 'Placa de Pare' : 'Placa de Trânsito', {
          metadata: { signType: isStop ? 'stop' : 'warning' },
        })
      ) {
        signPlaced.push({ tx: nx, ty: ny });
      }
    }
  }

  // 3e-bis. Cycling traffic lights at major road intersections (non-blocking, strictly on sidewalks)
  const trafficLightPlaced: TileCoord[] = [];
  for (const curb of curbSidewalkTiles) {
    const hasRoadNS =
      getTile(tiles, curb.tx, curb.ty - 1) === 'road' ||
      getTile(tiles, curb.tx, curb.ty + 1) === 'road';
    const hasRoadEW =
      getTile(tiles, curb.tx - 1, curb.ty) === 'road' ||
      getTile(tiles, curb.tx + 1, curb.ty) === 'road';
    // Intersection corner: adjacent to road on one axis and within 2 tiles of road on the other
    const nearRoadNS =
      hasRoadNS ||
      getTile(tiles, curb.tx, curb.ty - 2) === 'road' ||
      getTile(tiles, curb.tx, curb.ty + 2) === 'road';
    const nearRoadEW =
      hasRoadEW ||
      getTile(tiles, curb.tx - 2, curb.ty) === 'road' ||
      getTile(tiles, curb.tx + 2, curb.ty) === 'road';
    if (!((hasRoadNS && nearRoadEW) || (hasRoadEW && nearRoadNS))) {
      continue;
    }
    if (!isFarEnough(trafficLightPlaced, curb.tx, curb.ty, 9)) {
      continue;
    }
    const axis: TrafficLightAxis =
      curb.roadFacing === 'N' || curb.roadFacing === 'S' ? 'ns' : 'ew';
    if (
      tryAddProp('traffic_light', curb.tx, curb.ty, curb.roadFacing, 'Semáforo', {
        metadata: { axis },
      })
    ) {
      trafficLightPlaced.push({ tx: curb.tx, ty: curb.ty });
    }
  }
  // Fallback near crosswalks if any city corner had tight spacing
  if (trafficLightPlaced.length < 4) {
    for (const cwKey of crosswalkTiles) {
      const [sx, sy] = cwKey.split(',');
      const cx = Number(sx);
      const cy = Number(sy);
      for (const d of CARDINALS) {
        const nx = cx + d.dx;
        const ny = cy + d.dy;
        if (getTile(tiles, nx, ny) !== 'sidewalk') {
          continue;
        }
        if (!isFarEnough(trafficLightPlaced, nx, ny, 7)) {
          continue;
        }
        const axis: TrafficLightAxis = d.facing === 'N' || d.facing === 'S' ? 'ns' : 'ew';
        if (
          tryAddProp('traffic_light', nx, ny, d.facing, 'Semáforo', {
            metadata: { axis },
          })
        ) {
          trafficLightPlaced.push({ tx: nx, ty: ny });
          break;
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

    // Bollards along commercial curb edge
    tryAddProp('bollard', b.minTx, b.doorTile.ty + 1, 'S', 'Balizador');
    tryAddProp('bollard', b.maxTx, b.doorTile.ty + 1, 'S', 'Balizador');
  }

  // 3h. M4 Urban Services: water fountains (1 per park), vending machines & ATMs (1 per city)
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
        [69, 34],
        [71, 34],
        [69, 35],
        [71, 35],
      ],
    },
    {
      kind: 'water_fountain',
      label: 'Bebedouro da Serra',
      facing: 'S',
      candidates: [
        [39, 65],
        [36, 65],
        [39, 67],
        [36, 67],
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
        [61, 15],
        [67, 12],
        [79, 15],
        [69, 31],
        [61, 16],
      ],
    },
    {
      kind: 'vending_machine',
      label: 'Máquina de Vendas',
      facing: 'S',
      candidates: [
        [55, 67],
        [60, 68],
        [27, 52],
        [60, 55],
        [55, 68],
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
        [66, 16],
        [78, 15],
        [86, 15],
        [74, 31],
        [73, 15],
      ],
    },
    {
      kind: 'atm',
      label: 'Caixa Eletrônico — Serra Verde',
      facing: 'S',
      candidates: [
        [65, 56],
        [61, 56],
        [55, 68],
        [32, 52],
        [59, 68],
      ],
    },
  ];

  for (const placement of urbanServicePlacements) {
    for (const [tx, ty] of placement.candidates) {
      if (tryAddProp(placement.kind, tx, ty, placement.facing, placement.label)) {
        break;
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
      fenceKind = (b.minTx + b.minTy) % 2 === 0 ? 'iron_fence' : 'brick_wall';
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
      if (getTile(tiles, tx, ty) === 'grass' && !drivewayTiles.has(tileKey(tx, ty))) {
        tryAddProp(fenceKind, tx, ty, 'N', fenceLabel);
      }
    }

    // West & East side edges (leave south front ty >= b.maxTy + 1 and narrow 1-tile alleys open!)
    for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
      if (
        getTile(tiles, b.minTx - 1, ty) === 'grass' &&
        !drivewayTiles.has(tileKey(b.minTx - 1, ty)) &&
        !buildingOccupied.has(tileKey(b.minTx - 2, ty))
      ) {
        tryAddProp(fenceKind, b.minTx - 1, ty, 'W', fenceLabel);
      }
      if (
        getTile(tiles, b.maxTx + 1, ty) === 'grass' &&
        !drivewayTiles.has(tileKey(b.maxTx + 1, ty)) &&
        !buildingOccupied.has(tileKey(b.maxTx + 2, ty))
      ) {
        tryAddProp(fenceKind, b.maxTx + 1, ty, 'E', fenceLabel);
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
    // Mercado da Esquina (lot_mercado_esquina: 20..22, 5..8)
    { kind: 'delivery_truck', tx: 20, ty: 5, facing: 'S', color: 0xe6eaee },
    { kind: 'sedan', tx: 22, ty: 5, facing: 'S', color: 0x2f527a },
    // Seu Trabalho (lot_work: 67..70, 13..16)
    { kind: 'sedan', tx: 67, ty: 13, facing: 'S', color: 0x8c2d38 },
    { kind: 'taxi', tx: 68, ty: 13, facing: 'S', color: 0xe2b72f },
    { kind: 'pickup', tx: 70, ty: 13, facing: 'S', color: 0x2f6b48 },
    // Mercado do Porto (lot_mercado_porto: 66..69, 28..30)
    { kind: 'van', tx: 66, ty: 30, facing: 'N', color: 0xb8c0c8 },
    { kind: 'sedan', tx: 68, ty: 30, facing: 'N', color: 0x3a404a },
    { kind: 'delivery_truck', tx: 69, ty: 30, facing: 'N', color: 0xd8cfb8 },
    // Empório da Serra (lot_emporio_serra: 60..63, 64..67)
    { kind: 'pickup', tx: 60, ty: 67, facing: 'N', color: 0x8c2d38 },
    { kind: 'van', tx: 62, ty: 67, facing: 'N', color: 0x2f527a },
    { kind: 'taxi', tx: 63, ty: 67, facing: 'N', color: 0xe2b72f },
  ];

  for (const v of commercialLotVehicles) {
    tryAddVehicle(v.kind, v.tx, v.ty, v.facing, v.color);
  }

  // 5b. Residential driveways (~35% deterministic, capped at 10)
  let drivewayVehicles = 0;
  for (const cand of drivewayCandidates) {
    if (drivewayVehicles >= 10) {
      break;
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

  // 5c. Roadside curb parking (capped at 10, strictly preserving >= 2 inner road lanes)
  const roadsidePlaced: TileCoord[] = [];
  const isNearCrosswalk = (tx: number, ty: number): boolean => {
    for (let dy = -3; dy <= 3; dy += 1) {
      for (let dx = -3; dx <= 3; dx += 1) {
        if (Math.abs(dx) + Math.abs(dy) <= 3 && crosswalkTiles.has(tileKey(tx + dx, ty + dy))) {
          return true;
        }
      }
    }
    return false;
  };

  for (let ty = 4; ty < WORLD_SIZE_TILES - 4 && roadsidePlaced.length < 10; ty += 1) {
    for (let tx = 4; tx < WORLD_SIZE_TILES - 4 && roadsidePlaced.length < 10; tx += 1) {
      if (getTile(tiles, tx, ty) !== 'road') {
        continue;
      }
      const k = tileKey(tx, ty);
      if (protectedTiles.has(k) || roadMarkedTiles.has(k) || isNearCrosswalk(tx, ty)) {
        continue;
      }
      if (!isFarEnough(roadsidePlaced, tx, ty, 16)) {
        continue;
      }

      // Find which cardinal side has a sidewalk curb, and verify >= 2 clear road tiles opposite
      let parkFacing: CardinalFacing | null = null;
      for (const dir of CARDINALS) {
        if (getTile(tiles, tx + dir.dx, ty + dir.dy) !== 'sidewalk') {
          continue;
        }
        const opp1 = getTile(tiles, tx - dir.dx, ty - dir.dy);
        const opp2 = getTile(tiles, tx - dir.dx * 2, ty - dir.dy * 2);
        if (opp1 === 'road' && opp2 === 'road') {
          // Align parallel to the curb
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
        roadsidePlaced.push({ tx, ty });
      }
    }
  }

  // =========================================================================
  // PASS 6: Ground Micro-Details & Urban Wear
  // =========================================================================

  for (let ty = 1; ty < WORLD_SIZE_TILES - 1; ty += 1) {
    for (let tx = 1; tx < WORLD_SIZE_TILES - 1; tx += 1) {
      const k = tileKey(tx, ty);
      if (occupiedPropTiles.has(k) || occupiedVehicleTiles.has(k) || buildingOccupied.has(k)) {
        continue;
      }
      const tile = getTile(tiles, tx, ty);
      const h = hashCoords(0x57a3e7, tx, ty);
      const r = (h % 1000) / 1000;
      const variant = (h >>> 10) % 4;

      if (tile === 'road' && !roadMarkedTiles.has(k)) {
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
      } else if (tile === 'sidewalk' && !sidewalkMarkedTiles.has(k) && !groundPavedTiles.has(k)) {
        if (r < 0.014) {
          decals.push({ kind: 'utility_box', tx, ty, variant });
        } else if (r < 0.034) {
          decals.push({ kind: 'litter', tx, ty, variant });
        } else if (r < 0.044) {
          decals.push({ kind: 'puddle', tx, ty, variant });
        }
      } else if ((tile === 'grass' || tile === 'park') && !groundPavedTiles.has(k)) {
        const leafThreshold = tile === 'park' ? 0.145 : 0.105;
        if (r < 0.065) {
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
