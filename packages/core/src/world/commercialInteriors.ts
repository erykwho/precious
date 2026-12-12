import {
  CommercialBuildingKind,
  EdgeKind,
  FurnitureKind,
  FurnitureProp,
  RoomKind,
  TileEdges,
  TileKind,
  isFurnitureBlockingMovement,
  tileKey,
} from './types.js';

export const FURNITURE_LABELS: Record<FurnitureKind, string> = {
  bed: 'Cama',
  fridge: 'Geladeira',
  sofa: 'Sofá',
  table: 'Mesa',
  shower: 'Chuveiro',
  stove: 'Fogão',
  sink: 'Pia',
  toilet: 'Vaso Sanitário',
  counter: 'Balcão',
  cabinet: 'Armário',
  bookshelf: 'Estante',
  tv: 'TV',
  radio: 'Rádio',
  desk: 'Escrivaninha',
  cash_register: 'Caixa',
  display_shelf: 'Prateleira',
  chair: 'Cadeira',
  lamp: 'Abajur',
  rug: 'Tapete',
  wardrobe: 'Guarda-Roupa',
  medical_bed: 'Maca',
  coffee_machine: 'Cafeteira',
  pastry_case: 'Vitrine',
  dining_table: 'Mesa de Refeição',
  plant_pot: 'Vaso de Planta',
};

export interface StampCommercialInteriorParams {
  buildingId: string;
  kind: CommercialBuildingKind;
  minTx: number;
  minTy: number;
  width: number;
  height: number;
  gridWidth: number;
  tiles: TileKind[];
  edges: Record<string, TileEdges>;
  furniture: FurnitureProp[];
  rooms: Record<string, RoomKind>;
}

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

function addProp(
  furniture: FurnitureProp[],
  buildingId: string,
  minTx: number,
  minTy: number,
  rx: number,
  ry: number,
  kind: FurnitureKind,
  interactive = false,
): void {
  const tx = minTx + rx;
  const ty = minTy + ry;
  furniture.push({
    id: `furniture:${kind}:${tx},${ty}`,
    kind,
    name: FURNITURE_LABELS[kind],
    tx,
    ty,
    buildingId,
    interactive,
    blocksMovement: isFurnitureBlockingMovement(kind),
  });
}

function paintRect(
  tiles: TileKind[],
  rooms: Record<string, RoomKind>,
  gridWidth: number,
  minTx: number,
  minTy: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  room: RoomKind,
  floor: TileKind,
): void {
  for (let ry = y0; ry <= y1; ry += 1) {
    for (let rx = x0; rx <= x1; rx += 1) {
      const tx = minTx + rx;
      const ty = minTy + ry;
      tiles[ty * gridWidth + tx] = floor;
      rooms[tileKey(tx, ty)] = room;
    }
  }
}

/**
 * Stamps walkable, partitioned multi-room interiors with room-typed flooring
 * and dense thematic furniture for all 9 commercial & civic building archetypes.
 *
 * Guarantees:
 * - Every tile inside (minTx..minTx+width-1, minTy..minTy+height-1) receives an interior floor tile & RoomKind.
 * - Entry tile (Math.floor(width / 2), height - 1) is always walkable and unobstructed.
 * - Every interior room & walkable tile is BFS-reachable from the front entrance.
 */
export function stampCommercialInterior(params: StampCommercialInteriorParams): void {
  const { buildingId, kind, minTx, minTy, width, height, gridWidth, tiles, edges, furniture, rooms } =
    params;

  switch (kind) {
    case 'market_building': {
      // Back storage row (ry=0) + front retail floor (ry=1..height-1)
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 0, width - 1, 0, 'storage', 'floor_concrete');
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 1, width - 1, height - 1, 'retail', 'floor_tile');

      // Partition between storage and retail with interior door at rx=2
      for (let rx = 0; rx < width; rx += 1) {
        setEdge(edges, minTx + rx, minTy + 1, 'north', rx === 2 ? 'door_closed' : 'wall');
      }

      addProp(furniture, buildingId, minTx, minTy, 0, 0, 'cabinet');
      addProp(furniture, buildingId, minTx, minTy, 1, 0, 'fridge');
      addProp(furniture, buildingId, minTx, minTy, 3, 0, 'display_shelf');
      addProp(furniture, buildingId, minTx, minTy, 0, 1, 'display_shelf');
      addProp(furniture, buildingId, minTx, minTy, 0, 2, 'display_shelf');
      addProp(furniture, buildingId, minTx, minTy, 3, 1, 'cash_register', true);
      addProp(furniture, buildingId, minTx, minTy, 3, 2, 'counter');
      addProp(furniture, buildingId, minTx, minTy, 0, 3, 'plant_pot');
      break;
    }

    case 'work_building': {
      // Upper-left office (0..2, 0..1), upper-right storage/breakroom (3..4, 0..1), lower hallway/lobby (0..4, 2..3)
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 0, 2, 1, 'office', 'floor_carpet');
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 3, 0, width - 1, 1, 'storage', 'floor_concrete');
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 2, width - 1, height - 1, 'hallway', 'floor_tile');

      // Interior partitions
      for (let rx = 0; rx < width; rx += 1) {
        setEdge(edges, minTx + rx, minTy + 2, 'north', rx === 1 || rx === 3 ? 'door_closed' : 'wall');
      }
      setEdge(edges, minTx + 3, minTy + 0, 'west', 'wall');
      setEdge(edges, minTx + 3, minTy + 1, 'west', 'wall');

      addProp(furniture, buildingId, minTx, minTy, 0, 0, 'desk', true);
      addProp(furniture, buildingId, minTx, minTy, 2, 0, 'bookshelf');
      addProp(furniture, buildingId, minTx, minTy, 0, 1, 'chair');
      addProp(furniture, buildingId, minTx, minTy, 4, 0, 'cabinet');
      addProp(furniture, buildingId, minTx, minTy, 4, 1, 'coffee_machine');
      addProp(furniture, buildingId, minTx, minTy, 0, 2, 'counter');
      addProp(furniture, buildingId, minTx, minTy, 2, 2, 'rug');
      addProp(furniture, buildingId, minTx, minTy, 0, 3, 'plant_pot');
      addProp(furniture, buildingId, minTx, minTy, 4, 3, 'sofa');
      break;
    }

    case 'bakery': {
      // Back kitchen (ry=0) + checkered café/pastry floor (ry=1..3)
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 0, width - 1, 0, 'kitchen', 'floor_tile');
      paintRect(
        tiles,
        rooms,
        gridWidth,
        minTx,
        minTy,
        0,
        1,
        width - 1,
        height - 1,
        'cafe_floor',
        'floor_checkered',
      );

      for (let rx = 0; rx < width; rx += 1) {
        setEdge(edges, minTx + rx, minTy + 1, 'north', rx === 2 ? 'door_closed' : 'wall');
      }

      addProp(furniture, buildingId, minTx, minTy, 0, 0, 'stove');
      addProp(furniture, buildingId, minTx, minTy, 1, 0, 'counter');
      addProp(furniture, buildingId, minTx, minTy, 3, 0, 'cabinet');
      addProp(furniture, buildingId, minTx, minTy, 0, 1, 'pastry_case');
      addProp(furniture, buildingId, minTx, minTy, 1, 1, 'pastry_case');
      addProp(furniture, buildingId, minTx, minTy, 3, 1, 'cash_register');
      addProp(furniture, buildingId, minTx, minTy, 0, 3, 'dining_table');
      addProp(furniture, buildingId, minTx, minTy, 3, 3, 'coffee_machine');
      break;
    }

    case 'cafe': {
      // Back barista kitchen (ry=0) + warm parquet café seating (ry=1..3)
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 0, width - 1, 0, 'kitchen', 'floor_checkered');
      paintRect(
        tiles,
        rooms,
        gridWidth,
        minTx,
        minTy,
        0,
        1,
        width - 1,
        height - 1,
        'cafe_floor',
        'floor_parquet',
      );

      for (let rx = 0; rx < width; rx += 1) {
        setEdge(edges, minTx + rx, minTy + 1, 'north', rx === 2 ? 'door_closed' : 'wall');
      }

      addProp(furniture, buildingId, minTx, minTy, 0, 0, 'coffee_machine');
      addProp(furniture, buildingId, minTx, minTy, 1, 0, 'sink');
      addProp(furniture, buildingId, minTx, minTy, 3, 0, 'fridge');
      addProp(furniture, buildingId, minTx, minTy, 0, 1, 'counter');
      addProp(furniture, buildingId, minTx, minTy, 1, 1, 'cash_register');
      addProp(furniture, buildingId, minTx, minTy, 0, 3, 'dining_table');
      addProp(furniture, buildingId, minTx, minTy, 3, 2, 'dining_table');
      addProp(furniture, buildingId, minTx, minTy, 3, 3, 'plant_pot');
      break;
    }

    case 'civic_hall': {
      // Supports both 6x4 (Vila Aurora) and 5x4 (Serra Verde)
      const splitX = Math.floor(width / 2);
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 0, splitX - 1, 1, 'office', 'floor_carpet');
      paintRect(tiles, rooms, gridWidth, minTx, minTy, splitX, 0, width - 1, 1, 'library', 'floor_parquet');
      paintRect(
        tiles,
        rooms,
        gridWidth,
        minTx,
        minTy,
        0,
        2,
        width - 1,
        height - 1,
        'civic_lobby',
        'floor_tile',
      );

      for (let rx = 0; rx < width; rx += 1) {
        setEdge(edges, minTx + rx, minTy + 2, 'north', rx === 1 || rx === splitX ? 'door_closed' : 'wall');
      }
      setEdge(edges, minTx + splitX, minTy + 0, 'west', 'wall');
      setEdge(edges, minTx + splitX, minTy + 1, 'west', 'wall');

      addProp(furniture, buildingId, minTx, minTy, 0, 0, 'desk');
      addProp(furniture, buildingId, minTx, minTy, 0, 1, 'cabinet');
      addProp(furniture, buildingId, minTx, minTy, width - 2, 0, 'lamp');
      addProp(furniture, buildingId, minTx, minTy, width - 1, 0, 'bookshelf');
      addProp(furniture, buildingId, minTx, minTy, width - 1, 1, 'table');
      addProp(furniture, buildingId, minTx, minTy, 0, 2, 'counter');
      addProp(furniture, buildingId, minTx, minTy, splitX, 2, 'rug');
      addProp(furniture, buildingId, minTx, minTy, 0, 3, 'chair');
      addProp(furniture, buildingId, minTx, minTy, width - 1, 3, 'plant_pot');
      break;
    }

    case 'gas_station': {
      // 5x3: left storage (0..1, 0..1), rest convenience retail
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 0, width - 1, height - 1, 'retail', 'floor_tile');
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 0, 1, 1, 'storage', 'floor_concrete');

      setEdge(edges, minTx + 2, minTy + 0, 'west', 'wall');
      setEdge(edges, minTx + 2, minTy + 1, 'west', 'door_closed');
      setEdge(edges, minTx + 0, minTy + 2, 'north', 'wall');
      setEdge(edges, minTx + 1, minTy + 2, 'north', 'wall');

      addProp(furniture, buildingId, minTx, minTy, 0, 0, 'cabinet');
      addProp(furniture, buildingId, minTx, minTy, 0, 1, 'fridge');
      addProp(furniture, buildingId, minTx, minTy, 3, 0, 'display_shelf');
      addProp(furniture, buildingId, minTx, minTy, 4, 0, 'coffee_machine');
      addProp(furniture, buildingId, minTx, minTy, 4, 1, 'cash_register');
      addProp(furniture, buildingId, minTx, minTy, 0, 2, 'display_shelf');
      addProp(furniture, buildingId, minTx, minTy, 4, 2, 'plant_pot');
      break;
    }

    case 'clinic': {
      // Hospital 7x5 (or fallback 5x4):
      // Ward (clinic_room) with 2 medical beds, pharmacy/office (storage), waiting reception (civic_lobby)
      const splitX = width >= 7 ? 4 : 3;
      const lobbyY = height >= 5 ? 3 : 2;
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 0, splitX - 1, lobbyY - 1, 'clinic_room', 'floor_tile');
      paintRect(tiles, rooms, gridWidth, minTx, minTy, splitX, 0, width - 1, lobbyY - 1, 'storage', 'floor_tile');
      paintRect(
        tiles,
        rooms,
        gridWidth,
        minTx,
        minTy,
        0,
        lobbyY,
        width - 1,
        height - 1,
        'civic_lobby',
        'floor_tile',
      );

      for (let rx = 0; rx < width; rx += 1) {
        setEdge(
          edges,
          minTx + rx,
          minTy + lobbyY,
          'north',
          rx === 1 || rx === splitX ? 'door_closed' : 'wall',
        );
      }
      for (let ry = 0; ry < lobbyY; ry += 1) {
        setEdge(edges, minTx + splitX, minTy + ry, 'west', 'wall');
      }

      // Ward beds with clear bedside tiles for doctor & patient
      addProp(furniture, buildingId, minTx, minTy, 0, 0, 'medical_bed');
      if (width >= 7) {
        addProp(furniture, buildingId, minTx, minTy, 2, 0, 'medical_bed');
        addProp(furniture, buildingId, minTx, minTy, 3, 0, 'sink');
        addProp(furniture, buildingId, minTx, minTy, 0, 2, 'cabinet');
      } else {
        addProp(furniture, buildingId, minTx, minTy, 2, 0, 'sink');
        addProp(furniture, buildingId, minTx, minTy, 0, 1, 'cabinet');
      }
      // Pharmacy & doctor's office
      addProp(furniture, buildingId, minTx, minTy, width - 1, 0, 'cabinet');
      addProp(furniture, buildingId, minTx, minTy, width - 1, 1, 'desk');
      // Reception & waiting area (front entry at Math.floor(width / 2), height - 1 stays unobstructed)
      addProp(furniture, buildingId, minTx, minTy, 0, lobbyY, 'counter');
      addProp(furniture, buildingId, minTx, minTy, 0, height - 1, 'chair');
      addProp(furniture, buildingId, minTx, minTy, width - 1, height - 1, 'chair');
      addProp(furniture, buildingId, minTx, minTy, width - 2, height - 1, 'plant_pot');
      break;
    }

    case 'office_plaza': {
      // 6x4: upper-left office (0..2, 0..1), upper-right boutique retail (3..5, 0..1), lower hallway (0..5, 2..3)
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 0, 2, 1, 'office', 'floor_carpet');
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 3, 0, width - 1, 1, 'retail', 'floor_parquet');
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 2, width - 1, height - 1, 'hallway', 'floor_tile');

      for (let rx = 0; rx < width; rx += 1) {
        setEdge(edges, minTx + rx, minTy + 2, 'north', rx === 1 || rx === 4 ? 'door_closed' : 'wall');
      }
      setEdge(edges, minTx + 3, minTy + 0, 'west', 'wall');
      setEdge(edges, minTx + 3, minTy + 1, 'west', 'wall');

      addProp(furniture, buildingId, minTx, minTy, 0, 0, 'desk');
      addProp(furniture, buildingId, minTx, minTy, 2, 0, 'bookshelf');
      addProp(furniture, buildingId, minTx, minTy, 0, 1, 'chair');
      addProp(furniture, buildingId, minTx, minTy, 3, 0, 'display_shelf');
      addProp(furniture, buildingId, minTx, minTy, 5, 0, 'counter');
      addProp(furniture, buildingId, minTx, minTy, 5, 1, 'cash_register');
      addProp(furniture, buildingId, minTx, minTy, 0, 2, 'sofa');
      addProp(furniture, buildingId, minTx, minTy, 3, 2, 'rug');
      addProp(furniture, buildingId, minTx, minTy, 0, 3, 'plant_pot');
      addProp(furniture, buildingId, minTx, minTy, 5, 3, 'plant_pot');
      break;
    }

    case 'bookstore': {
      // 4x4: back reading alcove (ry=0, wood) + front library/shop (ry=1..3, parquet)
      paintRect(tiles, rooms, gridWidth, minTx, minTy, 0, 0, width - 1, 0, 'library', 'floor_wood');
      paintRect(
        tiles,
        rooms,
        gridWidth,
        minTx,
        minTy,
        0,
        1,
        width - 1,
        height - 1,
        'library',
        'floor_parquet',
      );

      for (let rx = 0; rx < width; rx += 1) {
        setEdge(edges, minTx + rx, minTy + 1, 'north', rx === 2 ? 'door_closed' : 'wall');
      }

      addProp(furniture, buildingId, minTx, minTy, 0, 0, 'bookshelf');
      addProp(furniture, buildingId, minTx, minTy, 1, 0, 'bookshelf');
      addProp(furniture, buildingId, minTx, minTy, 3, 0, 'lamp');
      addProp(furniture, buildingId, minTx, minTy, 0, 1, 'bookshelf');
      addProp(furniture, buildingId, minTx, minTy, 0, 2, 'bookshelf');
      addProp(furniture, buildingId, minTx, minTy, 3, 1, 'cash_register');
      addProp(furniture, buildingId, minTx, minTy, 1, 2, 'rug');
      addProp(furniture, buildingId, minTx, minTy, 0, 3, 'chair');
      addProp(furniture, buildingId, minTx, minTy, 3, 3, 'radio');
      break;
    }
  }
}
