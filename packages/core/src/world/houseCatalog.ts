import {
  BuildingFootprint,
  BuildingPalette,
  CHUNK_SIZE,
  EdgeKind,
  FurnitureProp,
  Poi,
  RoomKind,
  TileEdges,
  TileKind,
  tileKey,
} from './types.js';

export type HouseBlueprintId = 'compact_4x4' | 'rect_5x4' | 'standard_5x5';

export const HOUSE_BLUEPRINTS: ReadonlyArray<HouseBlueprintId> = [
  'compact_4x4',
  'rect_5x4',
  'standard_5x5',
];

export const HOUSE_PALETTES: ReadonlyArray<BuildingPalette> = ['terracotta', 'slate', 'brick'];

const BLUEPRINT_NAMES: Record<HouseBlueprintId, string> = {
  compact_4x4: 'Casa Compacta',
  rect_5x4: 'Casa de Bairro',
  standard_5x5: 'Residência',
};

function setEdge(
  edges: Record<string, TileEdges>,
  tx: number,
  ty: number,
  side: 'north' | 'west',
  kind: EdgeKind,
): void {
  const key = tileKey(tx, ty);
  const existing = edges[key] ?? { north: 'none', west: 'none' };
  existing[side] = kind;
  edges[key] = existing;
}

export interface StampNeighborHouseParams {
  originTx: number;
  originTy: number;
  /** Local block top-left inside chunk: 2 or 10 */
  blockLocalX: number;
  /** Local block top-left inside chunk: 2 or 10 */
  blockLocalY: number;
  blueprint: HouseBlueprintId;
  palette: BuildingPalette;
  tiles: TileKind[];
  edges: Record<string, TileEdges>;
  furniture: FurnitureProp[];
  buildings: BuildingFootprint[];
  rooms: Record<string, RoomKind>;
}

/**
 * Stamps a real-sized procedural neighbor house into a 5x5 city block slot inside a chunk.
 * Exterior front doors start as 'door_locked' (INV-BIZ-06).
 */
export function stampNeighborHouse(params: StampNeighborHouseParams): void {
  const {
    originTx,
    originTy,
    blockLocalX,
    blockLocalY,
    blueprint,
    palette,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
  } = params;

  const width = blueprint === 'compact_4x4' ? 4 : 5;
  const height = blueprint === 'standard_5x5' ? 5 : 4;

  const minLx = blockLocalX;
  const minLy = blockLocalY;
  const maxLx = minLx + width - 1;
  const maxLy = minLy + height - 1;

  const minTx = originTx + minLx;
  const minTy = originTy + minLy;
  const maxTx = originTx + maxLx;
  const maxTy = originTy + maxLy;

  const doorOffsetX = Math.floor(width / 2);
  const doorTx = minTx + doorOffsetX;
  const doorTy = maxTy + 1;

  const buildingId = `neighbor_house:${minTx},${minTy}`;

  buildings.push({
    id: buildingId,
    kind: 'neighbor_house',
    palette,
    name: BLUEPRINT_NAMES[blueprint],
    minTx,
    minTy,
    maxTx,
    maxTy,
    doorTile: { tx: doorTx, ty: doorTy },
  });

  // 1. Interior floors & rooms
  for (let ly = minLy; ly <= maxLy; ly += 1) {
    for (let lx = minLx; lx <= maxLx; lx += 1) {
      const tx = originTx + lx;
      const ty = originTy + ly;
      const rx = lx - minLx;
      const ry = ly - minLy;

      let room: RoomKind = 'living_room';
      let floor: TileKind = 'floor_wood';

      if (ry <= 1 && rx <= 1) {
        room = 'bedroom';
        floor = 'floor_wood';
      } else if (blueprint === 'standard_5x5' && ry <= 1 && rx === 2) {
        room = 'bathroom';
        floor = 'floor_tile';
      } else if (ry <= 1 && rx >= width - 2) {
        room = 'kitchen';
        floor = 'floor_tile';
      } else {
        room = 'living_room';
        floor = 'floor_wood';
      }

      tiles[ly * CHUNK_SIZE + lx] = floor;
      rooms[tileKey(tx, ty)] = room;
    }
  }

  // 2. Exterior walls
  for (let tx = minTx; tx <= maxTx; tx += 1) {
    const isWindowNorth = tx === minTx || tx === maxTx;
    setEdge(edges, tx, minTy, 'north', isWindowNorth ? 'window' : 'wall');

    let southEdge: EdgeKind = 'wall';
    if (tx === doorTx) {
      southEdge = 'door_locked';
    } else if (tx === minTx + 1 || tx === maxTx) {
      southEdge = 'window';
    }
    setEdge(edges, tx, maxTy + 1, 'north', southEdge);
  }

  for (let ty = minTy; ty <= maxTy; ty += 1) {
    const isMidY = ty === minTy + Math.floor(height / 2);
    setEdge(edges, minTx, ty, 'west', isMidY ? 'window' : 'wall');
    setEdge(edges, maxTx + 1, ty, 'west', isMidY ? 'window' : 'wall');
  }

  // 3. Interior partitions
  const partY = minTy + 2;
  setEdge(edges, minTx, partY, 'north', 'wall');
  setEdge(edges, minTx + 1, partY, 'north', 'door_closed');
  setEdge(edges, minTx + 2, minTy, 'west', 'wall');
  setEdge(edges, minTx + 2, minTy + 1, 'west', 'wall');

  if (blueprint === 'standard_5x5') {
    setEdge(edges, minTx + 3, minTy, 'west', 'wall');
    setEdge(edges, minTx + 3, minTy + 1, 'west', 'wall');
    setEdge(edges, minTx + 2, partY, 'north', 'door_closed');
  }

  // 4. Furniture props (non-interactive in neighbor houses)
  furniture.push(
    {
      id: `furniture:bed:${minTx},${minTy}`,
      kind: 'bed',
      name: 'Cama',
      tx: minTx,
      ty: minTy,
      buildingId,
      interactive: false,
    },
    {
      id: `furniture:fridge:${maxTx},${minTy}`,
      kind: 'fridge',
      name: 'Geladeira',
      tx: maxTx,
      ty: minTy,
      buildingId,
      interactive: false,
    },
    {
      id: `furniture:table:${maxTx - 1},${maxTy - 1}`,
      kind: 'table',
      name: 'Mesa',
      tx: maxTx - 1,
      ty: maxTy - 1,
      buildingId,
      interactive: false,
    },
  );

  if (blueprint !== 'compact_4x4') {
    furniture.push({
      id: `furniture:sofa:${minTx},${maxTy - 1}`,
      kind: 'sofa',
      name: 'Sofá',
      tx: minTx,
      ty: maxTy - 1,
      buildingId,
      interactive: false,
    });
  }

  if (blueprint === 'standard_5x5') {
    furniture.push({
      id: `furniture:shower:${minTx + 2},${minTy}`,
      kind: 'shower',
      name: 'Chuveiro',
      tx: minTx + 2,
      ty: minTy,
      buildingId,
      interactive: false,
    });
  }
}

export interface StampCommercialBuildingParams {
  originTx: number;
  originTy: number;
  slotLocalX: number;
  slotLocalY: number;
  kind: 'work_building' | 'market_building';
  name: string;
  tiles: TileKind[];
  edges: Record<string, TileEdges>;
  buildings: BuildingFootprint[];
  pois: Poi[];
}

/**
 * Stamps a small multi-tile commercial building (Workplace or Market) with NO interior view.
 * Characters enter through the front door and remain inside while working or shopping.
 */
export function stampCommercialBuilding(params: StampCommercialBuildingParams): void {
  const { originTx, originTy, slotLocalX, slotLocalY, kind, name, tiles, edges, buildings, pois } =
    params;

  const width = kind === 'work_building' ? 5 : 4;
  const height = 4;
  const palette: BuildingPalette = kind === 'work_building' ? 'slate' : 'brick';

  const minLx = slotLocalX;
  const minLy = slotLocalY;
  const maxLx = minLx + width - 1;
  const maxLy = minLy + height - 1;

  const minTx = originTx + minLx;
  const minTy = originTy + minLy;
  const maxTx = originTx + maxLx;
  const maxTy = originTy + maxLy;

  const doorTx = minTx + Math.floor(width / 2);
  const doorTy = maxTy + 1;
  const centerTx = Math.floor((minTx + maxTx) / 2);
  const centerTy = Math.floor((minTy + maxTy) / 2);

  const poiKind: 'work' | 'market' = kind === 'work_building' ? 'work' : 'market';
  const poiId = `${poiKind}:${centerTx},${centerTy}`;
  const buildingId = `${kind}:${minTx},${minTy}`;

  buildings.push({
    id: buildingId,
    kind,
    palette,
    name,
    minTx,
    minTy,
    maxTx,
    maxTy,
    doorTile: { tx: doorTx, ty: doorTy },
    poiId,
  });

  pois.push({
    id: poiId,
    kind: poiKind,
    name,
    tx: centerTx,
    ty: centerTy,
  });

  // Solid non-walkable building footprint (no interior view)
  for (let ly = minLy; ly <= maxLy; ly += 1) {
    for (let lx = minLx; lx <= maxLx; lx += 1) {
      tiles[ly * CHUNK_SIZE + lx] = 'building';
    }
  }

  // Exterior facade walls with front entrance door and display windows
  for (let tx = minTx; tx <= maxTx; tx += 1) {
    setEdge(edges, tx, minTy, 'north', tx === minTx + 1 || tx === maxTx - 1 ? 'window' : 'wall');
    let southEdge: EdgeKind = 'window';
    if (tx === doorTx) {
      southEdge = 'door_closed';
    } else if (tx === minTx || tx === maxTx) {
      southEdge = 'wall';
    }
    setEdge(edges, tx, maxTy + 1, 'north', southEdge);
  }

  for (let ty = minTy; ty <= maxTy; ty += 1) {
    const isWin = ty === minTy + 1 || ty === maxTy - 1;
    setEdge(edges, minTx, ty, 'west', isWin ? 'window' : 'wall');
    setEdge(edges, maxTx + 1, ty, 'west', isWin ? 'window' : 'wall');
  }
}
