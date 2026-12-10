import {
  BuildingFootprint,
  CHUNK_SIZE,
  EdgeKind,
  FurnitureProp,
  RoomKind,
  TileEdges,
  TileKind,
  tileKey,
} from './types.js';

export const PLAYER_HOME_ID = 'player_home';

export const PLAYER_HOME_FOOTPRINT: BuildingFootprint = {
  id: PLAYER_HOME_ID,
  kind: 'player_home',
  palette: 'terracotta',
  name: 'Sua Casa',
  minTx: 4,
  minTy: 4,
  maxTx: 8,
  maxTy: 8,
  doorTile: { tx: 6, ty: 9 },
  cityId: 'vila_aurora',
  style: {
    facadeColor: 0xfdf8f0,
    roofColor: 0xc9623f,
    windowStyle: 'shuttered',
    doorStyle: 'wood',
    gardenStyle: 'flowerbed',
  },
  exterior: {
    hasPorch: true,
    rooftopFeatures: ['chimney'],
  },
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

/**
 * Stamps the player's real-sized 5x5 multi-room house into chunk (0, 0).
 *
 * Layout (tiles x=4..8, y=4..8, bordered by wide sidewalks at x=2..3, y=2..3 and walkway y=9..10):
 * - Bedroom (x=4..5, y=4..5): wood floor, Bed at (4, 4), door to living room at (5, 6) north edge
 * - Bathroom (x=6, y=4..5): ceramic tile, Shower at (6, 4), door to living room at (6, 6) north edge
 * - Kitchen (x=7..8, y=4..5): ceramic tile, Fridge at (8, 4), open archway to living room
 * - Living Room (x=4..8, y=6..8): wood floor, Sofa at (4, 7), Table at (7, 7), front door at (6, 9) north edge
 */
export function stampPlayerHome(
  tiles: TileKind[],
  edges: Record<string, TileEdges>,
  furniture: FurnitureProp[],
  buildings: BuildingFootprint[],
  rooms: Record<string, RoomKind>,
  gridWidth = CHUNK_SIZE,
): void {
  buildings.push({
    ...PLAYER_HOME_FOOTPRINT,
    doorTile: { ...PLAYER_HOME_FOOTPRINT.doorTile },
    style: PLAYER_HOME_FOOTPRINT.style ? { ...PLAYER_HOME_FOOTPRINT.style } : undefined,
    exterior: PLAYER_HOME_FOOTPRINT.exterior
      ? {
          ...PLAYER_HOME_FOOTPRINT.exterior,
          rooftopFeatures: PLAYER_HOME_FOOTPRINT.exterior.rooftopFeatures
            ? [...PLAYER_HOME_FOOTPRINT.exterior.rooftopFeatures]
            : undefined,
        }
      : undefined,
  });

  // 1. Interior floors & room assignment
  for (let ty = 4; ty <= 8; ty += 1) {
    for (let tx = 4; tx <= 8; tx += 1) {
      let room: RoomKind = 'living_room';
      let floor: TileKind = 'floor_parquet';

      if (ty <= 5 && tx <= 5) {
        room = 'bedroom';
        floor = 'floor_wood';
      } else if (ty <= 5 && tx === 6) {
        room = 'bathroom';
        floor = 'floor_tile';
      } else if (ty <= 5 && tx >= 7) {
        room = 'kitchen';
        floor = 'floor_checkered';
      } else {
        room = 'living_room';
        floor = 'floor_parquet';
      }

      tiles[ty * gridWidth + tx] = floor;
      rooms[tileKey(tx, ty)] = room;
    }
  }

  // 2. Exterior walls
  // North wall (y=4 north edges, x=4..8) with windows at (4,4) and (8,4)
  for (let tx = 4; tx <= 8; tx += 1) {
    const kind: EdgeKind = tx === 4 || tx === 8 ? 'window' : 'wall';
    setEdge(edges, tx, 4, 'north', kind);
  }

  // South wall (y=9 north edges, x=4..8) with front door at (6,9) and windows at (5,9) & (8,9)
  for (let tx = 4; tx <= 8; tx += 1) {
    let kind: EdgeKind = 'wall';
    if (tx === 6) {
      kind = 'door_closed';
    } else if (tx === 5 || tx === 8) {
      kind = 'window';
    }
    setEdge(edges, tx, 9, 'north', kind);
  }

  // West wall (x=4 west edges, y=4..8) with living room window at (4,7)
  for (let ty = 4; ty <= 8; ty += 1) {
    const kind: EdgeKind = ty === 7 ? 'window' : 'wall';
    setEdge(edges, 4, ty, 'west', kind);
  }

  // East wall (x=9 west edges, y=4..8) with kitchen/living window at (9,7)
  for (let ty = 4; ty <= 8; ty += 1) {
    const kind: EdgeKind = ty === 7 ? 'window' : 'wall';
    setEdge(edges, 9, ty, 'west', kind);
  }

  // 3. Interior partitions
  // Between Bedroom (x=4..5) and Bathroom (x=6): west edge of (6, 4) and (6, 5)
  setEdge(edges, 6, 4, 'west', 'wall');
  setEdge(edges, 6, 5, 'west', 'wall');

  // Between Bathroom (x=6) and Kitchen (x=7..8): west edge of (7, 4) and (7, 5)
  setEdge(edges, 7, 4, 'west', 'wall');
  setEdge(edges, 7, 5, 'west', 'wall');

  // Between upper rooms (y=4..5) and Living Room (y=6..8): north edges of y=6
  setEdge(edges, 4, 6, 'north', 'wall');
  setEdge(edges, 5, 6, 'north', 'door_closed'); // Bedroom door
  setEdge(edges, 6, 6, 'north', 'door_closed'); // Bathroom door
  // Kitchen (x=7, 8 at y=6) is an open archway (no wall)

  // 4. Furniture props (13 props across 4 rooms; all doorway/test-asserted tiles remain unobstructed)
  furniture.push(
    {
      id: 'furniture:bed:4,4',
      kind: 'bed',
      name: 'Cama',
      tx: 4,
      ty: 4,
      buildingId: PLAYER_HOME_ID,
      interactive: true,
    },
    {
      id: 'furniture:wardrobe:4,5',
      kind: 'wardrobe',
      name: 'Guarda-Roupa',
      tx: 4,
      ty: 5,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
    {
      id: 'furniture:shower:6,4',
      kind: 'shower',
      name: 'Chuveiro',
      tx: 6,
      ty: 4,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
    {
      id: 'furniture:fridge:8,4',
      kind: 'fridge',
      name: 'Geladeira',
      tx: 8,
      ty: 4,
      buildingId: PLAYER_HOME_ID,
      interactive: true,
    },
    {
      id: 'furniture:stove:8,5',
      kind: 'stove',
      name: 'Fogão',
      tx: 8,
      ty: 5,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
    {
      id: 'furniture:tv:4,6',
      kind: 'tv',
      name: 'TV',
      tx: 4,
      ty: 6,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
    {
      id: 'furniture:counter:8,6',
      kind: 'counter',
      name: 'Balcão',
      tx: 8,
      ty: 6,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
    {
      id: 'furniture:sofa:4,7',
      kind: 'sofa',
      name: 'Sofá',
      tx: 4,
      ty: 7,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
    {
      id: 'furniture:rug:5,7',
      kind: 'rug',
      name: 'Tapete',
      tx: 5,
      ty: 7,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
      blocksMovement: false,
    },
    {
      id: 'furniture:table:7,7',
      kind: 'table',
      name: 'Mesa',
      tx: 7,
      ty: 7,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
    {
      id: 'furniture:lamp:4,8',
      kind: 'lamp',
      name: 'Abajur',
      tx: 4,
      ty: 8,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
    {
      id: 'furniture:bookshelf:5,8',
      kind: 'bookshelf',
      name: 'Estante',
      tx: 5,
      ty: 8,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
    {
      id: 'furniture:plant_pot:8,8',
      kind: 'plant_pot',
      name: 'Vaso de Planta',
      tx: 8,
      ty: 8,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
  );
}
