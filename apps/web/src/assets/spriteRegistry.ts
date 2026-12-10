import { Assets, Rectangle, Texture } from 'pixi.js';
import type { BuildingPalette, FacingDirection, FurnitureKind, TileKind } from '@precious/core';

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

type ProceduralFloorKind = 'floor_carpet' | 'floor_concrete' | 'floor_checkered' | 'floor_parquet';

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
  get(id: SpriteId): Texture;
  getFloor(kind: TileKind): Texture;
  getRoof(palette: BuildingPalette): Texture;
  /** Returns legacy PNG sprite texture for the 5 original props, or null for procedural M3 furniture */
  getFurniture(kind: FurnitureKind): Texture | null;
  getPlayer(dir: FacingDirection): Texture;
  /** frameIndex: 0 = idle, 1..8 = 8-frame walk cycle */
  getPlayerFrame(dir: FacingDirection, frameIndex: number): Texture;
}

const STATIC_FLOOR_MAP: Partial<Record<TileKind, SpriteId>> = {
  grass: 'floor_grass',
  park: 'floor_park',
  sidewalk: 'floor_sidewalk',
  road: 'floor_road',
  building: 'floor_sidewalk',
  floor_wood: 'floor_wood',
  floor_tile: 'floor_tile',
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

function hash2d(x: number, y: number, salt: number): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function isoCanvasPoint(u: number, v: number): [number, number] {
  // 128x64 2x HiDPI isometric diamond: (0,0)->(64,0), (1,0)->(128,32), (1,1)->(64,64), (0,1)->(0,32)
  return [64 + (u - v) * 64, (u + v) * 32];
}

function drawIsoSubDiamond(
  ctx: CanvasRenderingContext2D,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
): void {
  const [x0, y0] = isoCanvasPoint(u0, v0);
  const [x1, y1] = isoCanvasPoint(u1, v0);
  const [x2, y2] = isoCanvasPoint(u1, v1);
  const [x3, y3] = isoCanvasPoint(u0, v1);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.closePath();
}

/**
 * Generates a deterministic 2x HiDPI (128x64) isometric diamond floor Texture once at atlas load.
 * Zero Math.random() and zero per-frame allocations.
 */
function bakeProceduralFloorTexture(kind: ProceduralFloorKind): Texture {
  if (typeof document === 'undefined') {
    return Texture.WHITE;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Texture.WHITE;
  }

  // Clip to exact 128x64 isometric diamond
  ctx.save();
  drawIsoSubDiamond(ctx, 0, 0, 1, 1);
  ctx.clip();

  if (kind === 'floor_carpet') {
    ctx.fillStyle = '#8b7f74';
    ctx.fillRect(0, 0, 128, 64);

    // Subtle woven texture in isometric axes
    ctx.lineWidth = 1;
    for (let i = 1; i < 16; i += 1) {
      const t = i / 16;
      const [ax, ay] = isoCanvasPoint(t, 0);
      const [bx, by] = isoCanvasPoint(t, 1);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.07)';
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      const [cx, cy] = isoCanvasPoint(0, t);
      const [dx, dy] = isoCanvasPoint(1, t);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.05)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(dx, dy);
      ctx.stroke();
    }

    // Soft perimeter shading
    drawIsoSubDiamond(ctx, 0.02, 0.02, 0.98, 0.98);
    ctx.strokeStyle = 'rgba(30,27,24,0.22)';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else if (kind === 'floor_concrete') {
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 0, 128, 64);

    // Subtle deterministic aggregate speckles & blotches
    for (let py = 2; py < 62; py += 3) {
      for (let px = 4; px < 124; px += 4) {
        const h = hash2d(px, py, 71);
        if ((h & 7) === 0) {
          ctx.fillStyle = (h & 8) === 0 ? 'rgba(248,250,252,0.14)' : 'rgba(30,41,59,0.14)';
          ctx.fillRect(px, py, 2, 1.5);
        }
      }
    }

    // Smooth expansion joint lines along tile border
    drawIsoSubDiamond(ctx, 0.01, 0.01, 0.99, 0.99);
    ctx.strokeStyle = 'rgba(71,85,105,0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else if (kind === 'floor_checkered') {
    // 2x2 isometric diamond checkerboard
    for (let v = 0; v < 2; v += 1) {
      for (let u = 0; u < 2; u += 1) {
        const isLight = (u + v) % 2 === 0;
        drawIsoSubDiamond(ctx, u * 0.5, v * 0.5, (u + 1) * 0.5, (v + 1) * 0.5);
        ctx.fillStyle = isLight ? '#e2e8f0' : '#334155';
        ctx.fill();
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  } else {
    // floor_parquet: warm honey-oak herringbone/parquet blocks
    ctx.fillStyle = '#b6824c';
    ctx.fillRect(0, 0, 128, 64);

    const blocks = 4;
    const step = 1 / blocks;
    for (let bv = 0; bv < blocks; bv += 1) {
      for (let bu = 0; bu < blocks; bu += 1) {
        const alt = (bu + bv) % 2 === 0;
        drawIsoSubDiamond(ctx, bu * step, bv * step, (bu + 1) * step, (bv + 1) * step);
        ctx.fillStyle = alt ? '#c8945a' : '#9e6b38';
        ctx.fill();
        ctx.strokeStyle = 'rgba(92,56,24,0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Inner wood-grain plank split
        const [sx, sy] = alt
          ? isoCanvasPoint((bu + 0.5) * step, bv * step)
          : isoCanvasPoint(bu * step, (bv + 0.5) * step);
        const [ex, ey] = alt
          ? isoCanvasPoint((bu + 0.5) * step, (bv + 1) * step)
          : isoCanvasPoint((bu + 1) * step, (bv + 0.5) * step);
        ctx.strokeStyle = 'rgba(92,56,24,0.32)';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }
  }

  ctx.restore();

  const tex = Texture.from(canvas);
  tex.source.scaleMode = 'linear';
  return tex;
}

let cachedAtlas: SpriteAtlas | null = null;

/**
 * Loads all 2x HiDPI semi-realistic isometric sprites with linear filtering
 * and bakes the 4 procedural M3 interior floor textures once at startup.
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

  const proceduralFloors: Record<ProceduralFloorKind, Texture> = {
    floor_carpet: bakeProceduralFloorTexture('floor_carpet'),
    floor_concrete: bakeProceduralFloorTexture('floor_concrete'),
    floor_checkered: bakeProceduralFloorTexture('floor_checkered'),
    floor_parquet: bakeProceduralFloorTexture('floor_parquet'),
  };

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
    get(id: SpriteId): Texture {
      return textures.get(id) ?? Texture.WHITE;
    },
    getFloor(kind: TileKind): Texture {
      if (
        kind === 'floor_carpet' ||
        kind === 'floor_concrete' ||
        kind === 'floor_checkered' ||
        kind === 'floor_parquet'
      ) {
        return proceduralFloors[kind];
      }
      const id = STATIC_FLOOR_MAP[kind];
      return id ? (textures.get(id) ?? Texture.WHITE) : Texture.WHITE;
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
