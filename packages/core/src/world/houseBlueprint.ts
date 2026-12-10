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
  minTx: 2,
  minTy: 2,
  maxTx: 6,
  maxTy: 6,
  doorTile: { tx: 4, ty: 7 },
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
 * Layout (tiles x=2..6, y=2..6, surrounded by sidewalks at x=1,7 and y=1,7):
 * - Bedroom (x=2..3, y=2..3): wood floor, Bed at (2, 2), door to living room at (3, 4) north edge
 * - Bathroom (x=4, y=2..3): ceramic tile, Shower at (4, 2), door to living room at (4, 4) north edge
 * - Kitchen (x=5..6, y=2..3): ceramic tile, Fridge at (6, 2), open archway to living room
 * - Living Room (x=2..6, y=4..6): wood floor, Sofa at (2, 5), Table at (5, 5), front door at (4, 7) north edge
 */
export function stampPlayerHome(
  tiles: TileKind[],
  edges: Record<string, TileEdges>,
  furniture: FurnitureProp[],
  buildings: BuildingFootprint[],
  rooms: Record<string, RoomKind>,
): void {
  buildings.push({ ...PLAYER_HOME_FOOTPRINT });

  // 1. Interior floors & room assignment
  for (let ty = 2; ty <= 6; ty += 1) {
    for (let tx = 2; tx <= 6; tx += 1) {
      let room: RoomKind = 'living_room';
      let floor: TileKind = 'floor_wood';

      if (ty <= 3 && tx <= 3) {
        room = 'bedroom';
        floor = 'floor_wood';
      } else if (ty <= 3 && tx === 4) {
        room = 'bathroom';
        floor = 'floor_tile';
      } else if (ty <= 3 && tx >= 5) {
        room = 'kitchen';
        floor = 'floor_tile';
      } else {
        room = 'living_room';
        floor = 'floor_wood';
      }

      tiles[ty * CHUNK_SIZE + tx] = floor;
      rooms[tileKey(tx, ty)] = room;
    }
  }

  // 2. Exterior walls
  // North wall (y=2 north edges, x=2..6) with windows at (2,2) and (6,2)
  for (let tx = 2; tx <= 6; tx += 1) {
    const kind: EdgeKind = tx === 2 || tx === 6 ? 'window' : 'wall';
    setEdge(edges, tx, 2, 'north', kind);
  }

  // South wall (y=7 north edges, x=2..6) with front door at (4,7) and windows at (3,7) & (6,7)
  for (let tx = 2; tx <= 6; tx += 1) {
    let kind: EdgeKind = 'wall';
    if (tx === 4) {
      kind = 'door_closed';
    } else if (tx === 3 || tx === 6) {
      kind = 'window';
    }
    setEdge(edges, tx, 7, 'north', kind);
  }

  // West wall (x=2 west edges, y=2..6) with living room window at (2,5)
  for (let ty = 2; ty <= 6; ty += 1) {
    const kind: EdgeKind = ty === 5 ? 'window' : 'wall';
    setEdge(edges, 2, ty, 'west', kind);
  }

  // East wall (x=7 west edges, y=2..6) with kitchen/living window at (7,5)
  for (let ty = 2; ty <= 6; ty += 1) {
    const kind: EdgeKind = ty === 5 ? 'window' : 'wall';
    setEdge(edges, 7, ty, 'west', kind);
  }

  // 3. Interior partitions
  // Between Bedroom (x=2..3) and Bathroom (x=4): west edge of (4, 2) and (4, 3)
  setEdge(edges, 4, 2, 'west', 'wall');
  setEdge(edges, 4, 3, 'west', 'wall');

  // Between Bathroom (x=4) and Kitchen (x=5..6): west edge of (5, 2) and (5, 3)
  setEdge(edges, 5, 2, 'west', 'wall');
  setEdge(edges, 5, 3, 'west', 'wall');

  // Between upper rooms (y=2..3) and Living Room (y=4..6): north edges of y=4
  setEdge(edges, 2, 4, 'north', 'wall');
  setEdge(edges, 3, 4, 'north', 'door_closed'); // Bedroom door
  setEdge(edges, 4, 4, 'north', 'door_closed'); // Bathroom door
  // Kitchen (x=5, 6 at y=4) is an open archway (no wall)

  // 4. Furniture props
  furniture.push(
    {
      id: 'furniture:bed:2,2',
      kind: 'bed',
      name: 'Cama',
      tx: 2,
      ty: 2,
      buildingId: PLAYER_HOME_ID,
      interactive: true,
    },
    {
      id: 'furniture:shower:4,2',
      kind: 'shower',
      name: 'Chuveiro',
      tx: 4,
      ty: 2,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
    {
      id: 'furniture:fridge:6,2',
      kind: 'fridge',
      name: 'Geladeira',
      tx: 6,
      ty: 2,
      buildingId: PLAYER_HOME_ID,
      interactive: true,
    },
    {
      id: 'furniture:sofa:2,5',
      kind: 'sofa',
      name: 'Sofá',
      tx: 2,
      ty: 5,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
    {
      id: 'furniture:table:5,5',
      kind: 'table',
      name: 'Mesa',
      tx: 5,
      ty: 5,
      buildingId: PLAYER_HOME_ID,
      interactive: false,
    },
  );
}
