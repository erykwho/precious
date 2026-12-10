import { FURNITURE_LABELS, stampCommercialInterior } from './commercialInteriors.js';
import {
  BuildingExteriorMeta,
  BuildingFootprint,
  BuildingPalette,
  CHUNK_SIZE,
  CityId,
  CommercialBuildingKind,
  DoorStyle,
  EdgeKind,
  FurnitureKind,
  FurnitureProp,
  GardenStyle,
  HouseVisualStyle,
  Poi,
  RoomKind,
  TileEdges,
  TileKind,
  WindowStyle,
  isFurnitureBlockingMovement,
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

export interface CityArchitecturalPalette {
  cityId: CityId;
  palettes: ReadonlyArray<BuildingPalette>;
  facadeColors: ReadonlyArray<number>;
  roofColors: ReadonlyArray<number>;
  windowStyles: ReadonlyArray<WindowStyle>;
  doorStyles: ReadonlyArray<DoorStyle>;
  gardenStyles: ReadonlyArray<GardenStyle>;
}

/**
 * Distinct architectural identity per city:
 * - Vila Aurora: warm suburban garden town (cream/sand/peach facades, terracotta roofs, shuttered/classic windows)
 * - Porto Sol: coastal commercial downtown (cool mist-blue/urban-gray facades, slate/navy roofs, panoramic/glass fronts)
 * - Serra Verde: mountain timber-chalet town (sage/stone/ochre/cedar facades, moss/cedar roofs, shuttered/arched windows, pines)
 */
export const CITY_ARCHITECTURAL_PALETTES: Record<CityId, CityArchitecturalPalette> = {
  vila_aurora: {
    cityId: 'vila_aurora',
    palettes: ['terracotta', 'brick'],
    facadeColors: [0xfdf8f0, 0xf5e6d3, 0xfae2d0, 0xf3e5dc],
    roofColors: [0xc9623f, 0x9a3412, 0xb45309],
    windowStyles: ['classic', 'shuttered'],
    doorStyles: ['painted', 'wood'],
    gardenStyles: ['flowerbed', 'hedges', 'lawn', 'stone_path'],
  },
  porto_sol: {
    cityId: 'porto_sol',
    palettes: ['slate'],
    facadeColors: [0xe4ecf5, 0xe8eaed, 0xdbeafe, 0xf1ebe1],
    roofColors: [0x475569, 0x1e3a5f, 0x64748b],
    windowStyles: ['panoramic', 'classic'],
    doorStyles: ['glass', 'double'],
    gardenStyles: ['stone_path', 'lawn', 'hedges'],
  },
  serra_verde: {
    cityId: 'serra_verde',
    palettes: ['terracotta', 'slate'],
    facadeColors: [0xe2eee5, 0xeadcd1, 0xf7edd4, 0xd6c3a5],
    roofColors: [0x3f6212, 0x475569, 0x5c3a21],
    windowStyles: ['shuttered', 'arched'],
    doorStyles: ['wood', 'painted'],
    gardenStyles: ['trees', 'stone_path', 'flowerbed', 'lawn'],
  },
};

export interface CommercialBuildingSpec {
  defaultWidth: number;
  defaultHeight: number;
  palette: BuildingPalette;
  style: HouseVisualStyle;
  exterior: BuildingExteriorMeta;
}

export const COMMERCIAL_BUILDING_SPECS: Record<CommercialBuildingKind, CommercialBuildingSpec> = {
  work_building: {
    defaultWidth: 5,
    defaultHeight: 4,
    palette: 'slate',
    style: {
      facadeColor: 0xdde3ea,
      roofColor: 0x334155,
      windowStyle: 'panoramic',
      doorStyle: 'glass',
      gardenStyle: 'stone_path',
    },
    exterior: {
      signText: 'ESCRITÓRIO',
      signColor: 0x1e3a5f,
      rooftopFeatures: ['ac_unit', 'ac_unit', 'vent'],
    },
  },
  market_building: {
    defaultWidth: 4,
    defaultHeight: 4,
    palette: 'brick',
    style: {
      facadeColor: 0xf3e5dc,
      roofColor: 0x9a3412,
      windowStyle: 'panoramic',
      doorStyle: 'double',
      gardenStyle: 'stone_path',
    },
    exterior: {
      awningColor: 0x16a34a,
      awningStripeColor: 0xf8fafc,
      signText: 'MERCADO',
      signColor: 0x15803d,
      rooftopFeatures: ['ac_unit', 'vent'],
    },
  },
  bakery: {
    defaultWidth: 4,
    defaultHeight: 4,
    palette: 'terracotta',
    style: {
      facadeColor: 0xfbf0de,
      roofColor: 0xc9623f,
      windowStyle: 'arched',
      doorStyle: 'painted',
      gardenStyle: 'flowerbed',
    },
    exterior: {
      awningColor: 0xd97706,
      awningStripeColor: 0xfffbeb,
      signText: 'PADARIA',
      signColor: 0x92400e,
      rooftopFeatures: ['chimney', 'vent'],
      hasPorch: true,
    },
  },
  cafe: {
    defaultWidth: 4,
    defaultHeight: 4,
    palette: 'terracotta',
    style: {
      facadeColor: 0xf5e6d3,
      roofColor: 0x7c2d12,
      windowStyle: 'panoramic',
      doorStyle: 'glass',
      gardenStyle: 'flowerbed',
    },
    exterior: {
      awningColor: 0xb91c1c,
      awningStripeColor: 0xfef3c7,
      signText: 'CAFÉ',
      signColor: 0x7f1d1d,
      rooftopFeatures: ['vent'],
      hasPorch: true,
    },
  },
  civic_hall: {
    defaultWidth: 6,
    defaultHeight: 4,
    palette: 'slate',
    style: {
      facadeColor: 0xf1f5f9,
      roofColor: 0x334155,
      windowStyle: 'arched',
      doorStyle: 'double',
      gardenStyle: 'stone_path',
    },
    exterior: {
      signText: 'CENTRO CÍVICO',
      signColor: 0x1e40af,
      rooftopFeatures: ['skylight', 'vent'],
      hasPorch: true,
    },
  },
  clinic: {
    defaultWidth: 5,
    defaultHeight: 4,
    palette: 'slate',
    style: {
      facadeColor: 0xf8fafc,
      roofColor: 0x475569,
      windowStyle: 'panoramic',
      doorStyle: 'glass',
      gardenStyle: 'stone_path',
    },
    exterior: {
      awningColor: 0x0284c7,
      awningStripeColor: 0xf8fafc,
      signText: 'CLÍNICA +',
      signColor: 0x0369a1,
      rooftopFeatures: ['ac_unit', 'vent', 'skylight'],
    },
  },
  office_plaza: {
    defaultWidth: 6,
    defaultHeight: 4,
    palette: 'slate',
    style: {
      facadeColor: 0xdbeafe,
      roofColor: 0x1e3a5f,
      windowStyle: 'panoramic',
      doorStyle: 'double',
      gardenStyle: 'stone_path',
    },
    exterior: {
      signText: 'PORTO PLAZA',
      signColor: 0x0f172a,
      rooftopFeatures: ['ac_unit', 'ac_unit', 'solar_panel'],
    },
  },
  bookstore: {
    defaultWidth: 4,
    defaultHeight: 4,
    palette: 'brick',
    style: {
      facadeColor: 0xeadcd1,
      roofColor: 0x5c3a21,
      windowStyle: 'shuttered',
      doorStyle: 'wood',
      gardenStyle: 'trees',
    },
    exterior: {
      awningColor: 0x1e40af,
      awningStripeColor: 0xf5f3ff,
      signText: 'LIVRARIA',
      signColor: 0x1e3a8a,
      rooftopFeatures: ['chimney'],
      hasPorch: true,
    },
  },
  gas_station: {
    defaultWidth: 5,
    defaultHeight: 3,
    palette: 'slate',
    style: {
      facadeColor: 0xf1f5f9,
      roofColor: 0x1e293b,
      windowStyle: 'panoramic',
      doorStyle: 'glass',
      gardenStyle: 'stone_path',
    },
    exterior: {
      awningColor: 0xeab308,
      awningStripeColor: 0xf8fafc,
      signText: 'POSTO SOL',
      signColor: 0xca8a04,
      rooftopFeatures: ['canopy_sign', 'vent'],
      hasCanopy: true,
    },
  },
};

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

export function buildCityHouseVisualStyle(cityId: CityId, variantIndex: number): HouseVisualStyle {
  const safe = Math.abs(variantIndex);
  const spec = CITY_ARCHITECTURAL_PALETTES[cityId];
  return {
    facadeColor: spec.facadeColors[safe % spec.facadeColors.length]!,
    roofColor: spec.roofColors[(safe * 2 + 1) % spec.roofColors.length]!,
    windowStyle: spec.windowStyles[safe % spec.windowStyles.length]!,
    doorStyle: spec.doorStyles[Math.floor(safe / 2) % spec.doorStyles.length]!,
    gardenStyle: spec.gardenStyles[(safe + 1) % spec.gardenStyles.length]!,
  };
}

export function pickCityBuildingPalette(cityId: CityId, variantIndex: number): BuildingPalette {
  const safe = Math.abs(variantIndex);
  const palettes = CITY_ARCHITECTURAL_PALETTES[cityId].palettes;
  return palettes[safe % palettes.length]!;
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
  cityId?: CityId;
  exterior?: BuildingExteriorMeta;
  /** Exterior front door state; defaults to 'door_locked' */
  doorKind?: 'door_locked' | 'door_closed';
  gridWidth: number;
  tiles: TileKind[];
  edges: Record<string, TileEdges>;
  furniture: FurnitureProp[];
  buildings: BuildingFootprint[];
  rooms: Record<string, RoomKind>;
}

const PORCH_LAYOUT_IDS = new Set(['layout_10', 'layout_11', 'layout_25', 'layout_27']);

/**
 * Stamps any of the 30 architectural house layouts onto a flat world grid of width `gridWidth`.
 * Exterior walls automatically trace the exact silhouette of the layout mask (L, U, T, etc.),
 * interior partitions divide rooms with guaranteed BFS reachability, and rooms are densely furnished.
 */
export function stampHouseLayoutOnGrid(params: StampHouseOnGridParams): BuildingFootprint {
  const {
    minTx,
    minTy,
    layout,
    palette,
    style,
    cityId,
    exterior,
    doorKind = 'door_locked',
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

  const defaultExterior: BuildingExteriorMeta | undefined =
    exterior ??
    (PORCH_LAYOUT_IDS.has(layout.id) || cityId === 'serra_verde'
      ? {
          hasPorch: PORCH_LAYOUT_IDS.has(layout.id) ? true : undefined,
          rooftopFeatures: cityId === 'serra_verde' ? ['chimney'] : undefined,
        }
      : undefined);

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
    cityId,
    exterior: defaultExterior,
  };
  buildings.push(footprint);

  // 1. Interior floors & multi-room assignment
  const splitY = Math.max(1, Math.floor(layout.height / 2));
  const splitX = Math.max(1, Math.floor(layout.width / 2));
  const cellRooms = new Map<string, RoomKind>();

  for (let ry = 0; ry < layout.height; ry += 1) {
    for (let rx = 0; rx < layout.width; rx += 1) {
      if (!isCell(rx, ry)) {
        continue;
      }
      const tx = minTx + rx;
      const ty = minTy + ry;
      let room: RoomKind = 'living_room';
      let floor: TileKind = cityId === 'vila_aurora' ? 'floor_parquet' : 'floor_wood';

      if (ry < splitY) {
        if (layout.width >= 5 && rx === splitX) {
          room = 'bathroom';
          floor = 'floor_tile';
        } else if (rx >= splitX) {
          room = 'kitchen';
          floor = cityId === 'porto_sol' ? 'floor_tile' : 'floor_checkered';
        } else {
          room = 'bedroom';
          floor = cityId === 'serra_verde' ? 'floor_wood' : 'floor_carpet';
        }
      }

      tiles[ty * gridWidth + tx] = floor;
      rooms[tileKey(tx, ty)] = room;
      cellRooms.set(`${rx},${ry}`, room);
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
          kind = doorKind;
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

  // 2b. Interior room partition walls with guaranteed BFS reachability across all 30 masks
  const getInnerEdge = (rx1: number, ry1: number, rx2: number, ry2: number): EdgeKind => {
    const dx = rx2 - rx1;
    const dy = ry2 - ry1;
    if (dy === -1) {
      return edges[tileKey(minTx + rx1, minTy + ry1)]?.north ?? 'none';
    }
    if (dy === 1) {
      return edges[tileKey(minTx + rx2, minTy + ry2)]?.north ?? 'none';
    }
    if (dx === -1) {
      return edges[tileKey(minTx + rx1, minTy + ry1)]?.west ?? 'none';
    }
    return edges[tileKey(minTx + rx2, minTy + ry2)]?.west ?? 'none';
  };

  const setInnerEdge = (rx1: number, ry1: number, rx2: number, ry2: number, kind: EdgeKind): void => {
    const dx = rx2 - rx1;
    const dy = ry2 - ry1;
    if (dy === -1) {
      setEdge(edges, minTx + rx1, minTy + ry1, 'north', kind);
    } else if (dy === 1) {
      setEdge(edges, minTx + rx2, minTy + ry2, 'north', kind);
    } else if (dx === -1) {
      setEdge(edges, minTx + rx1, minTy + ry1, 'west', kind);
    } else if (dx === 1) {
      setEdge(edges, minTx + rx2, minTy + ry2, 'west', kind);
    }
  };

  for (let ry = 0; ry < layout.height; ry += 1) {
    for (let rx = 0; rx < layout.width; rx += 1) {
      if (!isCell(rx, ry)) {
        continue;
      }
      const curRoom = cellRooms.get(`${rx},${ry}`);
      if (isCell(rx, ry - 1)) {
        const northRoom = cellRooms.get(`${rx},${ry - 1}`);
        if (
          northRoom &&
          curRoom &&
          northRoom !== curRoom &&
          !((northRoom === 'kitchen' && curRoom === 'living_room') ||
            (northRoom === 'living_room' && curRoom === 'kitchen'))
        ) {
          setEdge(edges, minTx + rx, minTy + ry, 'north', 'wall');
        }
      }
      if (isCell(rx - 1, ry)) {
        const westRoom = cellRooms.get(`${rx - 1},${ry}`);
        if (westRoom && curRoom && westRoom !== curRoom) {
          setEdge(edges, minTx + rx, minTy + ry, 'west', 'wall');
        }
      }
    }
  }

  const protectedCells = new Set<string>([`${doorRelX},${doorRelY}`]);
  const cardinalDirs: ReadonlyArray<[number, number]> = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];

  const computeReachable = (blocked: ReadonlySet<string>): Set<string> => {
    const startKey = `${doorRelX},${doorRelY}`;
    const visited = new Set<string>();
    if (!occupied.has(startKey) || blocked.has(startKey)) {
      return visited;
    }
    const queue: Array<[number, number]> = [[doorRelX, doorRelY]];
    visited.add(startKey);
    while (queue.length > 0) {
      const [cx, cy] = queue.shift()!;
      for (const [dx, dy] of cardinalDirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        const nKey = `${nx},${ny}`;
        if (!occupied.has(nKey) || visited.has(nKey) || blocked.has(nKey)) {
          continue;
        }
        const edge = getInnerEdge(cx, cy, nx, ny);
        if (edge === 'wall' || edge === 'window' || edge === 'door_locked') {
          continue;
        }
        visited.add(nKey);
        queue.push([nx, ny]);
      }
    }
    return visited;
  };

  // Carve interior doors until 100% of occupied cells are reachable from the front entrance
  const emptyBlocked = new Set<string>();
  for (let guard = 0; guard < occupied.size; guard += 1) {
    const visited = computeReachable(emptyBlocked);
    if (visited.size >= occupied.size) {
      break;
    }
    let carved = false;
    for (const cellKey of occupied) {
      if (visited.has(cellKey)) {
        continue;
      }
      const [ux, uy] = cellKey.split(',').map(Number);
      if (ux === undefined || uy === undefined) {
        continue;
      }
      for (const [dx, dy] of cardinalDirs) {
        const vx = ux + dx;
        const vy = uy + dy;
        const vKey = `${vx},${vy}`;
        if (!visited.has(vKey)) {
          continue;
        }
        if (getInnerEdge(ux, uy, vx, vy) === 'wall') {
          setInnerEdge(ux, uy, vx, vy, 'door_closed');
          protectedCells.add(cellKey);
          protectedCells.add(vKey);
          carved = true;
          break;
        }
      }
      if (carved) {
        break;
      }
    }
    if (!carved) {
      break;
    }
  }

  // 3. Dense non-blocking multi-room furnishing (non-interactive in neighbor houses)
  const roomPropQueues: Record<'bedroom' | 'bathroom' | 'kitchen' | 'living_room', ReadonlyArray<FurnitureKind>> = {
    bedroom: ['bed', 'wardrobe', 'lamp', 'rug'],
    bathroom: ['toilet', 'sink', 'shower'],
    kitchen: ['fridge', 'stove', 'counter', 'sink'],
    living_room: ['sofa', 'tv', 'table', 'bookshelf', 'radio', 'plant_pot', 'rug'],
  };
  const roomLimits: Record<'bedroom' | 'bathroom' | 'kitchen' | 'living_room', number> = {
    bedroom: 2,
    bathroom: 2,
    kitchen: 2,
    living_room: 3,
  };

  const blockedCells = new Set<string>();
  const usedPropCells = new Set<string>();
  const cellsByRoom: Record<'bedroom' | 'bathroom' | 'kitchen' | 'living_room', Array<[number, number]>> = {
    bedroom: [],
    bathroom: [],
    kitchen: [],
    living_room: [],
  };

  for (let ry = 0; ry < layout.height; ry += 1) {
    for (let rx = 0; rx < layout.width; rx += 1) {
      if (!isCell(rx, ry)) {
        continue;
      }
      const room = cellRooms.get(`${rx},${ry}`);
      if (
        room === 'bedroom' ||
        room === 'bathroom' ||
        room === 'kitchen' ||
        room === 'living_room'
      ) {
        cellsByRoom[room].push([rx, ry]);
      }
    }
  }

  const roomOrder: ReadonlyArray<'bedroom' | 'bathroom' | 'kitchen' | 'living_room'> = [
    'bedroom',
    'bathroom',
    'kitchen',
    'living_room',
  ];
  const presentRooms = new Set<RoomKind>(cellRooms.values());

  const seedOffset = Math.abs(minTx * 7 + minTy * 13);

  for (const room of roomOrder) {
    const candidates = cellsByRoom[room];
    if (candidates.length === 0) {
      continue;
    }
    const props = roomPropQueues[room];
    const limit = roomLimits[room];
    let placedInRoom = 0;

    for (let pIdx = 0; pIdx < props.length && placedInRoom < limit; pIdx += 1) {
      const propKind =
        pIdx === 0
          ? props[0]!
          : props[((pIdx - 1 + seedOffset) % (props.length - 1)) + 1]!;
      const blocks = isFurnitureBlockingMovement(propKind);

      for (const [rx, ry] of candidates) {
        const key = `${rx},${ry}`;
        if (usedPropCells.has(key)) {
          continue;
        }
        if (blocks) {
          if (protectedCells.has(key)) {
            continue;
          }
          blockedCells.add(key);
          const reachable = computeReachable(blockedCells);
          const expectedReachable = occupied.size - blockedCells.size;
          if (reachable.size < expectedReachable) {
            blockedCells.delete(key);
            continue;
          }
          // Ensure every room present in the house keeps at least 1 reachable walkable tile
          const reachableRooms = new Set<RoomKind>();
          for (const rKey of reachable) {
            const rKind = cellRooms.get(rKey);
            if (rKind) {
              reachableRooms.add(rKind);
            }
          }
          if (reachableRooms.size < presentRooms.size) {
            blockedCells.delete(key);
            continue;
          }
        } else if (rx === doorRelX && ry === doorRelY) {
          continue;
        }

        usedPropCells.add(key);
        const tx = minTx + rx;
        const ty = minTy + ry;
        furniture.push({
          id: `furniture:${propKind}:${tx},${ty}`,
          kind: propKind,
          name: FURNITURE_LABELS[propKind],
          tx,
          ty,
          buildingId,
          interactive: false,
          blocksMovement: blocks,
        });
        placedInRoom += 1;
        break;
      }
    }
  }

  return footprint;
}

export interface StampCommercialBuildingParams {
  originTx: number;
  originTy: number;
  slotLocalX: number;
  slotLocalY: number;
  kind: CommercialBuildingKind;
  name: string;
  width?: number;
  height?: number;
  cityId?: CityId;
  style?: HouseVisualStyle;
  exterior?: BuildingExteriorMeta;
  gridWidth?: number;
  tiles: TileKind[];
  edges: Record<string, TileEdges>;
  furniture: FurnitureProp[];
  buildings: BuildingFootprint[];
  rooms: Record<string, RoomKind>;
  pois: Poi[];
}

/**
 * Stamps a multi-tile enterable commercial or civic building with rich exterior metadata,
 * walkable room-typed interiors, interior partitions, and dense thematic furniture.
 * Only `work_building` and `market_building` register `work`/`market` POIs.
 */
export function stampCommercialBuilding(params: StampCommercialBuildingParams): BuildingFootprint {
  const {
    originTx,
    originTy,
    slotLocalX,
    slotLocalY,
    kind,
    name,
    width: customWidth,
    height: customHeight,
    cityId,
    style: customStyle,
    exterior: customExterior,
    gridWidth = CHUNK_SIZE,
    tiles,
    edges,
    furniture,
    buildings,
    rooms,
    pois,
  } = params;

  const spec = COMMERCIAL_BUILDING_SPECS[kind];
  const width = customWidth ?? spec.defaultWidth;
  const height = customHeight ?? spec.defaultHeight;
  const palette: BuildingPalette = spec.palette;
  const style: HouseVisualStyle = customStyle ? { ...customStyle } : { ...spec.style };
  const exterior: BuildingExteriorMeta = {
    ...spec.exterior,
    ...(customExterior ?? {}),
    rooftopFeatures: customExterior?.rooftopFeatures
      ? [...customExterior.rooftopFeatures]
      : spec.exterior.rooftopFeatures
        ? [...spec.exterior.rooftopFeatures]
        : undefined,
  };

  const minTx = originTx + slotLocalX;
  const minTy = originTy + slotLocalY;
  const maxTx = minTx + width - 1;
  const maxTy = minTy + height - 1;

  const doorTx = minTx + Math.floor(width / 2);
  const doorTy = maxTy + 1;
  const centerTx = Math.floor((minTx + maxTx) / 2);
  const centerTy = Math.floor((minTy + maxTy) / 2);

  const hasLegacyPoi = kind === 'work_building' || kind === 'market_building';
  const poiKind: 'work' | 'market' | undefined =
    kind === 'work_building' ? 'work' : kind === 'market_building' ? 'market' : undefined;
  const poiId = poiKind ? `${poiKind}:${centerTx},${centerTy}` : undefined;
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
    cityId,
    style,
    exterior,
  };
  buildings.push(footprint);

  if (hasLegacyPoi && poiKind && poiId) {
    pois.push({
      id: poiId,
      kind: poiKind,
      name,
      tx: centerTx,
      ty: centerTy,
    });
  }

  // Walkable multi-room interior floors, partitions & thematic furniture
  stampCommercialInterior({
    buildingId,
    kind,
    minTx,
    minTy,
    width,
    height,
    gridWidth,
    tiles,
    edges,
    furniture,
    rooms,
  });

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
