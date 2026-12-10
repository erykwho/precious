import {
  BuildingFootprint,
  BuildingPalette,
  CHUNK_SIZE,
  DoorStyle,
  EdgeKind,
  FurnitureProp,
  GardenStyle,
  HouseVisualStyle,
  Poi,
  RoomKind,
  TileEdges,
  TileKind,
  WindowStyle,
  tileKey,
} from './types.js';

export type HouseBlueprintId = string;

export const HOUSE_PALETTES: ReadonlyArray<BuildingPalette> = ['terracotta', 'slate', 'brick'];

export const FACADE_COLORS: ReadonlyArray<number> = [
  0xfdf8f0, // creme clássico
  0xf5e6d3, // areia quente
  0xfae2d0, // pêssego suave
  0xe4ecf5, // azul névoa
  0xe2eee5, // verde sálvia claro
  0xf3e5dc, // terracota pastel
  0xebe6f2, // lavanda suave
  0xe8eaed, // cinza urbano claro
  0xf7edd4, // ocre claro
  0xeadcd1, // tijolo claro
];

export const ROOF_COLORS: ReadonlyArray<number> = [
  0xc9623f, // terracota clássica
  0x475569, // ardósia escura
  0x9a3412, // tijolo queimado
  0x3f6212, // verde musgo
  0x1e3a5f, // azul marinho
  0x64748b, // zinco claro
];

export const WINDOW_STYLES: ReadonlyArray<WindowStyle> = [
  'classic',
  'arched',
  'panoramic',
  'shuttered',
];

export const DOOR_STYLES: ReadonlyArray<DoorStyle> = ['wood', 'painted', 'glass', 'double'];

export const GARDEN_STYLES: ReadonlyArray<GardenStyle> = [
  'lawn',
  'flowerbed',
  'hedges',
  'stone_path',
  'trees',
];

export interface HouseLayoutSpec {
  id: string;
  name: string;
  width: number;
  height: number;
  /** ASCII grid of '#' (interior cell) and '.' (open yard/porch) */
  mask: ReadonlyArray<string>;
  /** Relative X of front door on south edge (row = height - 1) */
  doorRelX: number;
}

/**
 * 30 distinct house architectural layouts (rectangular, L-shaped, U-shaped, T-shaped,
 * townhouses, bungalows, corner villas, and stepped-porch homes).
 */
export const HOUSE_LAYOUTS: ReadonlyArray<HouseLayoutSpec> = [
  { id: 'layout_01', name: 'Casa Compacta', width: 4, height: 3, mask: ['####', '####', '####'], doorRelX: 1 },
  { id: 'layout_02', name: 'Chalé Pequeno', width: 3, height: 4, mask: ['###', '###', '###', '###'], doorRelX: 1 },
  { id: 'layout_03', name: 'Casa Quadrada', width: 4, height: 4, mask: ['####', '####', '####', '####'], doorRelX: 2 },
  { id: 'layout_04', name: 'Casa de Bairro', width: 5, height: 4, mask: ['#####', '#####', '#####', '#####'], doorRelX: 2 },
  { id: 'layout_05', name: 'Residência Padrão', width: 5, height: 5, mask: ['#####', '#####', '#####', '#####', '#####'], doorRelX: 2 },
  { id: 'layout_06', name: 'Bangalô Largo', width: 6, height: 4, mask: ['######', '######', '######', '######'], doorRelX: 3 },
  { id: 'layout_07', name: 'Sobrado Estreito', width: 4, height: 5, mask: ['####', '####', '####', '####', '####'], doorRelX: 1 },
  { id: 'layout_08', name: 'Casa em L Oeste', width: 5, height: 4, mask: ['###..', '###..', '#####', '#####'], doorRelX: 2 },
  { id: 'layout_09', name: 'Casa em L Leste', width: 5, height: 4, mask: ['..###', '..###', '#####', '#####'], doorRelX: 2 },
  { id: 'layout_10', name: 'Casa Varanda Esquerda', width: 5, height: 4, mask: ['#####', '#####', '#####', '.####'], doorRelX: 2 },
  { id: 'layout_11', name: 'Casa Varanda Direita', width: 5, height: 4, mask: ['#####', '#####', '#####', '####.'], doorRelX: 1 },
  { id: 'layout_12', name: 'Casa Pátio Central', width: 5, height: 4, mask: ['#####', '#####', '##.##', '#####'], doorRelX: 2 },
  { id: 'layout_13', name: 'Vila em U', width: 5, height: 5, mask: ['#####', '#####', '##.##', '#####', '#####'], doorRelX: 2 },
  { id: 'layout_14', name: 'Casa em T', width: 5, height: 4, mask: ['#####', '#####', '.###.', '.###.'], doorRelX: 2 },
  { id: 'layout_15', name: 'Chalé da Serra', width: 4, height: 4, mask: ['.###', '####', '####', '####'], doorRelX: 2 },
  { id: 'layout_16', name: 'Casa Recuo Norte', width: 5, height: 4, mask: ['.###.', '#####', '#####', '#####'], doorRelX: 2 },
  { id: 'layout_17', name: 'Casa Geminada A', width: 6, height: 3, mask: ['######', '######', '######'], doorRelX: 2 },
  { id: 'layout_18', name: 'Casa Geminada B', width: 6, height: 4, mask: ['######', '######', '######', '.####.'], doorRelX: 3 },
  { id: 'layout_19', name: 'Casa de Esquina L', width: 5, height: 5, mask: ['###..', '###..', '#####', '#####', '#####'], doorRelX: 3 },
  { id: 'layout_20', name: 'Casa de Esquina R', width: 5, height: 5, mask: ['..###', '..###', '#####', '#####', '#####'], doorRelX: 1 },
  { id: 'layout_21', name: 'Casa Terraço Sul', width: 4, height: 4, mask: ['####', '####', '####', '.##.'], doorRelX: 1 },
  { id: 'layout_22', name: 'Residência Jardim', width: 6, height: 5, mask: ['.####.', '######', '######', '######', '.####.'], doorRelX: 2 },
  { id: 'layout_23', name: 'Sobrado Moderno', width: 4, height: 5, mask: ['###.', '####', '####', '####', '####'], doorRelX: 2 },
  { id: 'layout_24', name: 'Casa Escalonada', width: 5, height: 5, mask: ['###..', '####.', '#####', '#####', '.####'], doorRelX: 2 },
  { id: 'layout_25', name: 'Bangalô Varanda', width: 6, height: 4, mask: ['######', '######', '#####.', '#####.'], doorRelX: 2 },
  { id: 'layout_26', name: 'Casa Estúdio', width: 3, height: 3, mask: ['###', '###', '###'], doorRelX: 1 },
  { id: 'layout_27', name: 'Casa Alpendre', width: 4, height: 4, mask: ['####', '####', '####', '###.'], doorRelX: 1 },
  { id: 'layout_28', name: 'Vila Colonial', width: 6, height: 5, mask: ['######', '######', '######', '######', '######'], doorRelX: 3 },
  { id: 'layout_29', name: 'Casa Pátio Sul', width: 5, height: 4, mask: ['#####', '#####', '#####', '##.##'], doorRelX: 1 },
  { id: 'layout_30', name: 'Residência Mirante', width: 5, height: 5, mask: ['.###.', '#####', '#####', '#####', '.###.'], doorRelX: 2 },
];

export const HOUSE_BLUEPRINTS: ReadonlyArray<string> = HOUSE_LAYOUTS.map((l) => l.id);

export function buildHouseVisualStyle(variantIndex: number): HouseVisualStyle {
  const safe = Math.abs(variantIndex);
  return {
    facadeColor: FACADE_COLORS[safe % FACADE_COLORS.length]!,
    roofColor: ROOF_COLORS[(safe * 5 + 1) % ROOF_COLORS.length]!,
    windowStyle: WINDOW_STYLES[(safe * 5 + 2) % WINDOW_STYLES.length]!,
    doorStyle: DOOR_STYLES[(safe * 7 + 1) % DOOR_STYLES.length]!,
    gardenStyle: GARDEN_STYLES[(safe * 2 + 3) % GARDEN_STYLES.length]!,
  };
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

export interface StampHouseOnGridParams {
  minTx: number;
  minTy: number;
  layout: HouseLayoutSpec;
  palette: BuildingPalette;
  style: HouseVisualStyle;
  gridWidth: number;
  tiles: TileKind[];
  edges: Record<string, TileEdges>;
  furniture: FurnitureProp[];
  buildings: BuildingFootprint[];
  rooms: Record<string, RoomKind>;
}

/**
 * Stamps any of the 30 architectural house layouts onto a flat world grid of width `gridWidth`.
 * Exterior walls automatically trace the exact silhouette of the layout mask (L, U, T, etc.).
 */
export function stampHouseLayoutOnGrid(params: StampHouseOnGridParams): BuildingFootprint {
  const {
    minTx,
    minTy,
    layout,
    palette,
    style,
    gridWidth,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
  } = params;

  const occupied = new Set<string>();
  const isCell = (rx: number, ry: number): boolean => {
    if (ry < 0 || ry >= layout.height || rx < 0 || rx >= layout.width) {
      return false;
    }
    return layout.mask[ry]?.[rx] === '#';
  };

  for (let ry = 0; ry < layout.height; ry += 1) {
    for (let rx = 0; rx < layout.width; rx += 1) {
      if (isCell(rx, ry)) {
        occupied.add(`${rx},${ry}`);
      }
    }
  }

  // Ensure front door cell on south edge is occupied
  const doorRelX = Math.min(layout.width - 1, Math.max(0, layout.doorRelX));
  let doorRelY = layout.height - 1;
  while (doorRelY > 0 && !isCell(doorRelX, doorRelY)) {
    doorRelY -= 1;
  }

  const maxTx = minTx + layout.width - 1;
  const maxTy = minTy + layout.height - 1;
  const doorTx = minTx + doorRelX;
  const doorTy = minTy + doorRelY + 1;
  const buildingId = `neighbor_house:${minTx},${minTy}`;

  const footprint: BuildingFootprint = {
    id: buildingId,
    kind: 'neighbor_house',
    palette,
    name: layout.name,
    minTx,
    minTy,
    maxTx,
    maxTy,
    doorTile: { tx: doorTx, ty: doorTy },
    layoutId: layout.id,
    style,
  };
  buildings.push(footprint);

  // 1. Interior floors & rooms
  for (let ry = 0; ry < layout.height; ry += 1) {
    for (let rx = 0; rx < layout.width; rx += 1) {
      if (!isCell(rx, ry)) {
        continue;
      }
      const tx = minTx + rx;
      const ty = minTy + ry;
      const isUpper = ry < Math.ceil(layout.height / 2);
      const isRight = rx >= Math.ceil(layout.width / 2);
      const room: RoomKind = isUpper ? (isRight ? 'kitchen' : 'bedroom') : 'living_room';
      const floor: TileKind = room === 'kitchen' ? 'floor_tile' : 'floor_wood';
      tiles[ty * gridWidth + tx] = floor;
      rooms[tileKey(tx, ty)] = room;
    }
  }

  // 2. Exterior perimeter walls tracing the exact silhouette
  for (let ry = 0; ry < layout.height; ry += 1) {
    for (let rx = 0; rx < layout.width; rx += 1) {
      if (!isCell(rx, ry)) {
        continue;
      }
      const tx = minTx + rx;
      const ty = minTy + ry;

      // North exterior edge
      if (!isCell(rx, ry - 1)) {
        const isWin = rx % 2 === 0 && layout.width >= 4;
        setEdge(edges, tx, ty, 'north', isWin ? 'window' : 'wall');
      }
      // South exterior edge (belongs to tile (tx, ty + 1) north edge)
      if (!isCell(rx, ry + 1)) {
        let kind: EdgeKind = 'wall';
        if (rx === doorRelX && ry === doorRelY) {
          kind = 'door_locked';
        } else if (rx % 2 === 1) {
          kind = 'window';
        }
        setEdge(edges, tx, ty + 1, 'north', kind);
      }
      // West exterior edge
      if (!isCell(rx - 1, ry)) {
        setEdge(edges, tx, ty, 'west', ry === Math.floor(layout.height / 2) ? 'window' : 'wall');
      }
      // East exterior edge (belongs to tile (tx + 1, ty) west edge)
      if (!isCell(rx + 1, ry)) {
        setEdge(
          edges,
          tx + 1,
          ty,
          'west',
          ry === Math.floor(layout.height / 2) ? 'window' : 'wall',
        );
      }
    }
  }

  // 3. Minimal interior furniture (non-interactive in neighbor houses)
  const firstCell = Array.from(occupied)[0];
  if (firstCell) {
    const [bx, by] = firstCell.split(',').map(Number);
    furniture.push({
      id: `furniture:bed:${minTx + (bx ?? 0)},${minTy + (by ?? 0)}`,
      kind: 'bed',
      name: 'Cama',
      tx: minTx + (bx ?? 0),
      ty: minTy + (by ?? 0),
      buildingId,
      interactive: false,
    });
  }

  return footprint;
}

export interface StampCommercialBuildingParams {
  originTx: number;
  originTy: number;
  slotLocalX: number;
  slotLocalY: number;
  kind: 'work_building' | 'market_building';
  name: string;
  gridWidth?: number;
  tiles: TileKind[];
  edges: Record<string, TileEdges>;
  buildings: BuildingFootprint[];
  pois: Poi[];
}

/**
 * Stamps a small multi-tile commercial building (Workplace or Market) with NO interior view.
 * Characters enter through the front door and remain inside while working or shopping.
 */
export function stampCommercialBuilding(params: StampCommercialBuildingParams): BuildingFootprint {
  const {
    originTx,
    originTy,
    slotLocalX,
    slotLocalY,
    kind,
    name,
    gridWidth = CHUNK_SIZE,
    tiles,
    edges,
    buildings,
    pois,
  } = params;

  const width = kind === 'work_building' ? 5 : 4;
  const height = 4;
  const palette: BuildingPalette = kind === 'work_building' ? 'slate' : 'brick';

  const minTx = originTx + slotLocalX;
  const minTy = originTy + slotLocalY;
  const maxTx = minTx + width - 1;
  const maxTy = minTy + height - 1;

  const doorTx = minTx + Math.floor(width / 2);
  const doorTy = maxTy + 1;
  const centerTx = Math.floor((minTx + maxTx) / 2);
  const centerTy = Math.floor((minTy + maxTy) / 2);

  const poiKind: 'work' | 'market' = kind === 'work_building' ? 'work' : 'market';
  const poiId = `${poiKind}:${centerTx},${centerTy}`;
  const buildingId = `${kind}:${minTx},${minTy}`;

  const footprint: BuildingFootprint = {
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
  };
  buildings.push(footprint);

  pois.push({
    id: poiId,
    kind: poiKind,
    name,
    tx: centerTx,
    ty: centerTy,
  });

  // Solid non-walkable building footprint (no interior view)
  for (let ty = minTy; ty <= maxTy; ty += 1) {
    for (let tx = minTx; tx <= maxTx; tx += 1) {
      tiles[ty * gridWidth + tx] = 'building';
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

  return footprint;
}
