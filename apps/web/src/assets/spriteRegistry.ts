import { Assets, Rectangle, Texture } from 'pixi.js';
import type { BuildingPalette, FacingDirection, FurnitureKind, TileKind } from '@precious/core';
import {
  bakeProceduralMaterialAtlas,
  selectFloorVariant,
  type BakedFloorKind,
  type FlatRoofVariant,
  type LightingTextureId,
  type ProceduralMaterialAtlas,
  type WallEdgeMode,
  type WallMaterialKind,
} from './proceduralMaterials';

export const PLAYER_WALK_FRAMES = 8;
const PLAYER_SHEET_URL = '/assets/sprites-v2/player_walk_sheet.png';
const PLAYER_CELL_W = 96;
const PLAYER_CELL_H = 128;
const SHEET_DIRECTION_ROWS: ReadonlyArray<FacingDirection> = ['NE', 'SE', 'SW', 'NW'];

export type SpriteId =
  | 'floor_grass'
  | 'floor_park'
  | 'floor_sidewalk'
  | 'floor_road'
  | 'floor_wood'
  | 'floor_tile'
  | 'wall_n'
  | 'wall_w'
  | 'wall_cut_n'
  | 'wall_cut_w'
  | 'window_n'
  | 'window_w'
  | 'door_closed_n'
  | 'door_closed_w'
  | 'door_open_n'
  | 'door_open_w'
  | 'roof_terracotta'
  | 'roof_slate'
  | 'roof_brick'
  | 'prop_bed'
  | 'prop_fridge'
  | 'prop_sofa'
  | 'prop_table'
  | 'prop_shower'
  | 'player_ne'
  | 'player_se'
  | 'player_sw'
  | 'player_nw'
  | 'npc_hostile';

const SPRITE_FILES: Record<SpriteId, string> = {
  floor_grass: '/assets/sprites-v2/floor_grass.png',
  floor_park: '/assets/sprites-v2/floor_park.png',
  floor_sidewalk: '/assets/sprites-v2/floor_sidewalk.png',
  floor_road: '/assets/sprites-v2/floor_road.png',
  floor_wood: '/assets/sprites-v2/floor_wood.png',
  floor_tile: '/assets/sprites-v2/floor_tile.png',
  wall_n: '/assets/sprites-v2/wall_n.png',
  wall_w: '/assets/sprites-v2/wall_w.png',
  wall_cut_n: '/assets/sprites-v2/wall_cut_n.png',
  wall_cut_w: '/assets/sprites-v2/wall_cut_w.png',
  window_n: '/assets/sprites-v2/window_n.png',
  window_w: '/assets/sprites-v2/window_w.png',
  door_closed_n: '/assets/sprites-v2/door_closed_n.png',
  door_closed_w: '/assets/sprites-v2/door_closed_w.png',
  door_open_n: '/assets/sprites-v2/door_open_n.png',
  door_open_w: '/assets/sprites-v2/door_open_w.png',
  roof_terracotta: '/assets/sprites-v2/roof_terracotta.png',
  roof_slate: '/assets/sprites-v2/roof_slate.png',
  roof_brick: '/assets/sprites-v2/roof_brick.png',
  prop_bed: '/assets/sprites-v2/prop_bed.png',
  prop_fridge: '/assets/sprites-v2/prop_fridge.png',
  prop_sofa: '/assets/sprites-v2/prop_sofa.png',
  prop_table: '/assets/sprites-v2/prop_table.png',
  prop_shower: '/assets/sprites-v2/prop_shower.png',
  player_ne: '/assets/sprites-v2/player_ne.png',
  player_se: '/assets/sprites-v2/player_se.png',
  player_sw: '/assets/sprites-v2/player_sw.png',
  player_nw: '/assets/sprites-v2/player_nw.png',
  npc_hostile: '/assets/sprites-v2/npc_hostile.png',
};

export interface SpriteAtlas {
  materials: ProceduralMaterialAtlas;
  get(id: SpriteId): Texture;
  getFloor(kind: TileKind, tx?: number, ty?: number): Texture;
  getWall(material: WallMaterialKind, mode: WallEdgeMode, side: 'n' | 'w'): Texture;
  getRectWall(material: WallMaterialKind, mode: WallEdgeMode): Texture;
  getFlatRoof(variant: FlatRoofVariant): Texture;
  getLight(id: LightingTextureId): Texture;
  getRoof(palette: BuildingPalette): Texture;
  /** Returns legacy PNG sprite texture for the 5 original props, or null for procedural M3 furniture */
  getFurniture(kind: FurnitureKind): Texture | null;
  getPlayer(dir: FacingDirection): Texture;
  /** frameIndex: 0 = idle, 1..8 = 8-frame walk cycle */
  getPlayerFrame(dir: FacingDirection, frameIndex: number): Texture;
}

const TILE_TO_BAKED_FLOOR: Record<TileKind, BakedFloorKind> = {
  grass: 'grass',
  park: 'park',
  sidewalk: 'sidewalk',
  road: 'road',
  water: 'water',
  bridge: 'bridge',
  forest: 'forest',
  building: 'sidewalk',
  floor_wood: 'floor_wood',
  floor_tile: 'floor_tile',
  floor_carpet: 'floor_carpet',
  floor_concrete: 'floor_concrete',
  floor_checkered: 'floor_checkered',
  floor_parquet: 'floor_parquet',
};

const ROOF_MAP: Record<BuildingPalette, SpriteId> = {
  terracotta: 'roof_terracotta',
  slate: 'roof_slate',
  brick: 'roof_brick',
};

const FURNITURE_MAP: Partial<Record<FurnitureKind, SpriteId>> = {
  bed: 'prop_bed',
  fridge: 'prop_fridge',
  sofa: 'prop_sofa',
  table: 'prop_table',
  shower: 'prop_shower',
};

const PLAYER_DIR_MAP: Record<FacingDirection, SpriteId> = {
  NE: 'player_ne',
  SE: 'player_se',
  SW: 'player_sw',
  NW: 'player_nw',
};

let cachedAtlas: SpriteAtlas | null = null;

export function getProceduralMaterials(): ProceduralMaterialAtlas | null {
  return cachedAtlas?.materials ?? null;
}

/**
 * Loads all 2x HiDPI semi-realistic isometric sprites with linear filtering
 * and bakes the deterministic M2 procedural material atlas once at startup.
 */
export async function loadSpriteAtlas(): Promise<SpriteAtlas> {
  if (cachedAtlas) {
    return cachedAtlas;
  }

  const entries = Object.entries(SPRITE_FILES) as Array<[SpriteId, string]>;
  const textures = new Map<SpriteId, Texture>();

  const [walkSheet] = await Promise.all([
    Assets.load<Texture>(PLAYER_SHEET_URL),
    ...entries.map(async ([id, url]) => {
      const tex = await Assets.load<Texture>(url);
      tex.source.scaleMode = 'linear';
      textures.set(id, tex);
    }),
  ]);

  const materials = bakeProceduralMaterialAtlas();

  walkSheet.source.scaleMode = 'linear';
  const playerFrames: Record<FacingDirection, Texture[]> = {
    NE: [],
    SE: [],
    SW: [],
    NW: [],
  };

  SHEET_DIRECTION_ROWS.forEach((dir, rowIdx) => {
    const frames: Texture[] = [];
    for (let col = 0; col <= PLAYER_WALK_FRAMES; col += 1) {
      frames.push(
        new Texture({
          source: walkSheet.source,
          frame: new Rectangle(
            col * PLAYER_CELL_W,
            rowIdx * PLAYER_CELL_H,
            PLAYER_CELL_W,
            PLAYER_CELL_H,
          ),
        }),
      );
    }
    playerFrames[dir] = frames;
  });

  cachedAtlas = {
    materials,
    get(id: SpriteId): Texture {
      return textures.get(id) ?? Texture.WHITE;
    },
    getFloor(kind: TileKind, tx = 0, ty = 0): Texture {
      const mapped = TILE_TO_BAKED_FLOOR[kind] ?? 'grass';
      const variant = selectFloorVariant(tx, ty);
      return materials.ground[mapped][variant] ?? Texture.WHITE;
    },
    getWall(material: WallMaterialKind, mode: WallEdgeMode, side: 'n' | 'w'): Texture {
      return materials.walls[material][mode][side] ?? Texture.WHITE;
    },
    getRectWall(material: WallMaterialKind, mode: WallEdgeMode): Texture {
      return materials.rectWalls[material][mode] ?? Texture.WHITE;
    },
    getFlatRoof(variant: FlatRoofVariant): Texture {
      return materials.flatRoofs[variant] ?? Texture.WHITE;
    },
    getLight(id: LightingTextureId): Texture {
      return materials.lighting[id] ?? Texture.WHITE;
    },
    getRoof(palette: BuildingPalette): Texture {
      return textures.get(ROOF_MAP[palette]) ?? Texture.WHITE;
    },
    getFurniture(kind: FurnitureKind): Texture | null {
      const id = FURNITURE_MAP[kind];
      if (!id) {
        return null;
      }
      return textures.get(id) ?? null;
    },
    getPlayer(dir: FacingDirection): Texture {
      return textures.get(PLAYER_DIR_MAP[dir]) ?? Texture.WHITE;
    },
    getPlayerFrame(dir: FacingDirection, frameIndex: number): Texture {
      const list = playerFrames[dir];
      const clamped = Math.max(0, Math.min(list.length - 1, frameIndex));
      return list[clamped] ?? textures.get(PLAYER_DIR_MAP[dir]) ?? Texture.WHITE;
    },
  };

  return cachedAtlas;
}
