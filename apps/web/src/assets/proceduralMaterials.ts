import { Graphics, Texture } from 'pixi.js';
import { CHUNK_SIZE, type Chunk, type TileKind } from '@precious/core';
import { HALF_TILE_H, HALF_TILE_W, tileToWorld } from '../engine/isoMath';

export const GROUND_VARIANT_COUNT = 4;

export type BakedFloorKind =
  | 'road'
  | 'sidewalk'
  | 'grass'
  | 'park'
  | 'water'
  | 'bridge'
  | 'forest'
  | 'floor_wood'
  | 'floor_tile'
  | 'floor_carpet'
  | 'floor_concrete'
  | 'floor_checkered'
  | 'floor_parquet';

export type BakedGroundTextures = Record<
  BakedFloorKind,
  readonly [Texture, Texture, Texture, Texture]
>;

export const WALL_RECT_TEX_W = 128;
export const WALL_RECT_TEX_H = 192;

export type WallMaterialKind = 'stucco' | 'brick' | 'clapboard' | 'stone';
export type WallEdgeMode = 'wall' | 'wall_cut' | 'window' | 'door_closed' | 'door_open';
export type BakedWallTextures = Record<
  WallMaterialKind,
  Record<WallEdgeMode, { n: Texture; w: Texture }>
>;
export type BakedRectWallTextures = Record<WallMaterialKind, Record<WallEdgeMode, Texture>>;

export type FlatRoofVariant = 'tar_dark' | 'tar_warm';
export type BakedFlatRoofTextures = Record<FlatRoofVariant, Texture>;

export interface BakedPropMaterials {
  park_tree: readonly [Texture, Texture];
  pine_tree: readonly [Texture, Texture];
  flowering_tree: readonly [Texture, Texture];
  oak_tree: readonly [Texture, Texture];
  birch_tree: readonly [Texture, Texture];
  bush_cluster: readonly [Texture, Texture];
  streetlamp: { left: Texture; right: Texture };
  bench: { u: Texture; v: Texture };
  bus_stop: Texture;
  dumpster: Texture;
  fire_hydrant: Texture;
}

export type LightingTextureId =
  | 'light_radial_soft'
  | 'light_cone_down'
  | 'light_headlight_beam'
  | 'light_window_spill'
  | 'light_wet_reflection'
  | 'vignette_radial'
  | 'cloud_shadow_soft'
  | 'mist_band_soft';

export type BakedLightingTextures = Record<LightingTextureId, Texture>;

export interface ProceduralMaterialAtlas {
  ground: BakedGroundTextures;
  walls: BakedWallTextures;
  rectWalls: BakedRectWallTextures;
  flatRoofs: BakedFlatRoofTextures;
  props: BakedPropMaterials;
  lighting: BakedLightingTextures;
}

// ---------------------------------------------------------------------------
// Deterministic PRNG / Noise / Isometric Canvas Helpers (Zero Math.random())
// ---------------------------------------------------------------------------

export function hash2d(x: number, y: number, salt: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(salt | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

export function hash01(x: number, y: number, salt: number): number {
  return hash2d(x, y, salt) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise2d(x: number, y: number, salt: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);
  const n00 = hash01(ix, iy, salt);
  const n10 = hash01(ix + 1, iy, salt);
  const n01 = hash01(ix, iy + 1, salt);
  const n11 = hash01(ix + 1, iy + 1, salt);
  const nx0 = n00 + (n10 - n00) * fx;
  const nx1 = n01 + (n11 - n01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

export function fbm2d(x: number, y: number, salt: number): number {
  let value = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let oct = 0; oct < 3; oct += 1) {
    value += valueNoise2d(x * freq, y * freq, salt + oct * 97) * amp;
    norm += amp;
    amp *= 0.48;
    freq *= 2.05;
  }
  return value / norm;
}

export function selectFloorVariant(tx: number, ty: number): number {
  return hash2d(tx, ty, 0x517cc1b7) & 3;
}

export function isoCanvasPoint(u: number, v: number): [number, number] {
  // 128x64 2x HiDPI isometric diamond: (0,0)->(64,0), (1,0)->(128,32), (1,1)->(64,64), (0,1)->(0,32)
  return [64 + (u - v) * 64, (u + v) * 32];
}

export function drawIsoSubDiamond(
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

function createBakingCanvas(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  return { canvas, ctx };
}

function canvasToLinearTexture(canvas: HTMLCanvasElement): Texture {
  const tex = Texture.from(canvas);
  tex.source.scaleMode = 'linear';
  return tex;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbStr(r: number, g: number, b: number, a = 1): string {
  if (a >= 0.999) {
    return `rgb(${clampByte(r)},${clampByte(g)},${clampByte(b)})`;
  }
  return `rgba(${clampByte(r)},${clampByte(g)},${clampByte(b)},${a.toFixed(3)})`;
}

// ---------------------------------------------------------------------------
// 1. 4-Variant Tileable Ground & Interior Floor Textures (128x64, 2x HiDPI)
// ---------------------------------------------------------------------------

function bakeSingleFloorTexture(kind: BakedFloorKind, variant: number): Texture {
  const surface = createBakingCanvas(128, 64);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;
  const salt = 1009 + variant * 313;

  ctx.save();
  // Slight bleed on seamless outdoor surfaces prevents anti-aliased 50% alpha seams between isometric diamonds
  const isSeamlessOutdoor =
    kind === 'grass' ||
    kind === 'park' ||
    kind === 'road' ||
    kind === 'water' ||
    kind === 'forest';
  if (isSeamlessOutdoor) {
    drawIsoSubDiamond(ctx, -0.025, -0.025, 1.025, 1.025);
  } else {
    drawIsoSubDiamond(ctx, 0, 0, 1, 1);
  }
  ctx.clip();

  if (kind === 'road') {
    // Deep charcoal asphalt with mineral aggregate, tire-wear tracks & subtle tar cracks
    const baseR = 52 + (variant % 2) * 2;
    const baseG = 58 + (variant % 2) * 2;
    const baseB = 67 + (variant % 2) * 2;
    ctx.fillStyle = rgbStr(baseR, baseG, baseB);
    ctx.fillRect(0, 0, 128, 64);

    // Subtle tonal asphalt variation via fBm blotches
    for (let py = 0; py < 64; py += 4) {
      for (let px = 0; px < 128; px += 4) {
        const n = fbm2d(px * 0.06, py * 0.09, salt);
        const delta = (n - 0.5) * 18;
        ctx.fillStyle = rgbStr(baseR + delta, baseG + delta, baseB + delta + 1, 0.55);
        ctx.fillRect(px, py, 4, 4);
      }
    }

    // Subtle dual tire-wear sheen bands along isometric travel axis
    for (const band of [0.28, 0.72]) {
      const [ax, ay] = isoCanvasPoint(band, 0);
      const [bx, by] = isoCanvasPoint(band, 1);
      ctx.strokeStyle = 'rgba(148,163,184,0.065)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }

    // Coarse aggregate mineral speckles
    for (let i = 0; i < 165; i += 1) {
      const px = Math.floor(hash01(i, 1, salt) * 126);
      const py = Math.floor(hash01(i, 2, salt) * 62);
      const bright = (hash2d(i, 3, salt) & 3) === 0;
      ctx.fillStyle = bright ? 'rgba(203,213,225,0.19)' : 'rgba(15,23,42,0.26)';
      ctx.fillRect(px, py, 1.4, 1.2);
    }

    // Occasional hairline tar-sealed crack & weathered patch on variants 1 and 3
    if (variant === 1 || variant === 3) {
      const [px0, py0] = isoCanvasPoint(0.28 + (variant === 3 ? 0.14 : 0), 0.3);
      ctx.fillStyle = 'rgba(30,36,46,0.34)';
      ctx.beginPath();
      ctx.ellipse(px0, py0, 14, 6.2, 0.32, 0, Math.PI * 2);
      ctx.fill();

      const uStart = 0.22 + variant * 0.11;
      const [sx, sy] = isoCanvasPoint(uStart, 0.18);
      const [mx, my] = isoCanvasPoint(uStart + 0.14, 0.48);
      const [ex, ey] = isoCanvasPoint(uStart + 0.06, 0.82);
      ctx.strokeStyle = 'rgba(15,23,42,0.54)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(mx, my);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
    // Fine granite glint micro-speckles for realistic wet/dry asphalt sparkle
    for (let i = 0; i < 24; i += 1) {
      const gx = Math.floor(hash01(i, 7, salt + 19) * 124) + 2;
      const gy = Math.floor(hash01(i, 8, salt + 19) * 60) + 2;
      ctx.fillStyle = 'rgba(226,232,240,0.16)';
      ctx.fillRect(gx, gy, 1.1, 1.0);
    }
  } else if (kind === 'sidewalk') {
    // Weathered concrete slabs with beveled expansion joints & micro-cracks
    const baseR = 166 + (variant - 1.5) * 3;
    const baseG = 174 + (variant - 1.5) * 3;
    const baseB = 184 + (variant - 1.5) * 3;
    ctx.fillStyle = rgbStr(baseR, baseG, baseB);
    ctx.fillRect(0, 0, 128, 64);

    // Concrete troweled value variation
    for (let py = 0; py < 64; py += 4) {
      for (let px = 0; px < 128; px += 4) {
        const n = fbm2d(px * 0.07, py * 0.1, salt + 17);
        const d = (n - 0.5) * 18;
        ctx.fillStyle = rgbStr(baseR + d, baseG + d, baseB + d, 0.42);
        ctx.fillRect(px, py, 4, 4);
      }
    }

    // Fine concrete aggregate grain
    for (let i = 0; i < 120; i += 1) {
      const px = Math.floor(hash01(i, 4, salt) * 126);
      const py = Math.floor(hash01(i, 5, salt) * 62);
      const light = (hash2d(i, 6, salt) & 1) === 0;
      ctx.fillStyle = light ? 'rgba(248,250,252,0.18)' : 'rgba(51,65,85,0.17)';
      ctx.fillRect(px, py, 1.3, 1.1);
    }

    // Slab expansion joints (center cross + perimeter) with sunlit upper-left bevel
    const joints: ReadonlyArray<[[number, number], [number, number]]> = [
      [
        [0.5, 0],
        [0.5, 1],
      ],
      [
        [0, 0.5],
        [1, 0.5],
      ],
    ];
    for (const [[u0, v0], [u1, v1]] of joints) {
      const [ax, ay] = isoCanvasPoint(u0, v0);
      const [bx, by] = isoCanvasPoint(u1, v1);
      ctx.strokeStyle = 'rgba(71,85,105,0.42)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(248,250,252,0.26)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(ax + 1, ay + 0.8);
      ctx.lineTo(bx + 1, by + 0.8);
      ctx.stroke();
    }

    // Subtle perimeter expansion groove
    drawIsoSubDiamond(ctx, 0.015, 0.015, 0.985, 0.985);
    ctx.strokeStyle = 'rgba(71,85,105,0.34)';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Subtle grime/moss fleck in slab joint corners on variants 2 & 3
    if (variant >= 2) {
      const [cx, cy] = isoCanvasPoint(0.5, 0.5);
      ctx.fillStyle = variant === 2 ? 'rgba(77,124,15,0.22)' : 'rgba(51,65,85,0.20)';
      ctx.beginPath();
      ctx.ellipse(cx + (variant - 2.5) * 4, cy, 4.5, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (variant === 1 || variant === 3) {
      const [cx0, cy0] = isoCanvasPoint(0.24, 0.52);
      const [cx1, cy1] = isoCanvasPoint(0.39, 0.72);
      ctx.strokeStyle = 'rgba(51,65,85,0.34)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(cx0, cy0);
      ctx.lineTo(cx1, cy1);
      ctx.stroke();
    }
  } else if (kind === 'grass' || kind === 'park') {
    const isPark = kind === 'park';
    const baseR = isPark ? 74 : 88;
    const baseG = isPark ? 142 : 134;
    const baseB = isPark ? 72 : 66;
    ctx.fillStyle = rgbStr(baseR, baseG, baseB);
    ctx.fillRect(0, 0, 128, 64);

    // Layered multi-tone fBm turf patches (attenuated near tile edges for seamless tiling)
    for (let py = 0; py < 64; py += 3) {
      for (let px = 0; px < 128; px += 3) {
        const dx = Math.abs((px + 1.5) / 64 - 1);
        const dy = Math.abs((py + 1.5) / 32 - 1);
        const edgeFade = Math.max(0, Math.min(1, (1 - (dx + dy)) * 2.6));
        const n = fbm2d(px * 0.065 + variant * 3.1, py * 0.095 + variant * 1.7, salt + 31);
        const d = (n - 0.5) * 20 * (0.25 + 0.75 * edgeFade);
        ctx.fillStyle = rgbStr(baseR + d * 0.85, baseG + d * 1.05, baseB + d * 0.65, 0.58);
        ctx.fillRect(px, py, 3, 3);
      }
    }

    // Subtle clover / soil micro-patches
    const patchCount = isPark ? 5 : 7;
    for (let i = 0; i < patchCount; i += 1) {
      const u = 0.14 + hash01(i, 10, salt) * 0.72;
      const v = 0.14 + hash01(i, 11, salt) * 0.72;
      const [px, py] = isoCanvasPoint(u, v);
      const isSoil = !isPark && (hash2d(i, 12, salt) & 3) === 0;
      ctx.fillStyle = isSoil ? 'rgba(101,80,54,0.20)' : 'rgba(132,204,22,0.14)';
      ctx.beginPath();
      ctx.ellipse(px, py, 5.5, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Directional curved grass blades
    const bladeCount = isPark ? 76 : 64;
    for (let i = 0; i < bladeCount; i += 1) {
      const u = 0.06 + hash01(i, 20, salt) * 0.88;
      const v = 0.06 + hash01(i, 21, salt) * 0.88;
      const [bx, by] = isoCanvasPoint(u, v);
      const lean = (hash01(i, 22, salt) - 0.45) * 3.4;
      const bh = 2.6 + hash01(i, 23, salt) * 3.4;
      const lightBlade = (hash2d(i, 24, salt) & 2) === 0;
      ctx.strokeStyle = lightBlade
        ? isPark
          ? 'rgba(134,239,172,0.34)'
          : 'rgba(163,230,53,0.30)'
        : 'rgba(20,83,45,0.34)';
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + lean * 0.5, by - bh * 0.6, bx + lean, by - bh);
      ctx.stroke();
    }

    // Subtle wildflower micro-blossoms on park turf (variants 0 & 2)
    if (isPark && (variant === 0 || variant === 2)) {
      const flowerColors = [
        'rgba(254,243,199,0.72)',
        'rgba(253,224,71,0.68)',
        'rgba(233,213,255,0.62)',
      ];
      for (let i = 0; i < 6; i += 1) {
        const u = 0.16 + hash01(i, 31, salt + 7) * 0.68;
        const v = 0.16 + hash01(i, 32, salt + 7) * 0.68;
        const [fx, fy] = isoCanvasPoint(u, v);
        ctx.fillStyle = flowerColors[i % flowerColors.length]!;
        ctx.beginPath();
        ctx.arc(fx, fy, 1.05, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (kind === 'water') {
    // Deep blue-teal river base with subtle fBm depth variation & sunlit caustic streaks
    const baseR = 20 + (variant % 2) * 3;
    const baseG = 86 + (variant - 1.5) * 3;
    const baseB = 128 + (variant - 1.5) * 4;
    ctx.fillStyle = rgbStr(baseR, baseG, baseB);
    ctx.fillRect(0, 0, 128, 64);

    for (let py = 0; py < 64; py += 4) {
      for (let px = 0; px < 128; px += 4) {
        const n = fbm2d(px * 0.055, py * 0.09, salt + 19);
        const delta = (n - 0.5) * 26;
        ctx.fillStyle = rgbStr(
          baseR + delta * 0.65,
          baseG + delta * 1.05,
          baseB + delta * 1.15,
          0.55,
        );
        ctx.fillRect(px, py, 4, 4);
      }
    }

    // Subtle flowing directional ripple streaks
    for (let i = 0; i < 14; i += 1) {
      const u = 0.08 + hash01(i, 1, salt + 37) * 0.72;
      const v = 0.08 + hash01(i, 2, salt + 37) * 0.84;
      const len = 0.14 + hash01(i, 3, salt + 37) * 0.18;
      const [ax, ay] = isoCanvasPoint(u, v);
      const [bx, by] = isoCanvasPoint(Math.min(0.98, u + len), v);
      ctx.strokeStyle =
        (i & 1) === 0 ? 'rgba(125,211,252,0.22)' : 'rgba(12,74,110,0.28)';
      ctx.lineWidth = (i & 1) === 0 ? 1.2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
  } else if (kind === 'bridge') {
    // Weathered concrete & asphalt bridge deck with transverse expansion joints
    const baseR = 76 + (variant % 2) * 3;
    const baseG = 84 + (variant % 2) * 3;
    const baseB = 96 + (variant % 2) * 3;
    ctx.fillStyle = rgbStr(baseR, baseG, baseB);
    ctx.fillRect(0, 0, 128, 64);

    for (let py = 0; py < 64; py += 4) {
      for (let px = 0; px < 128; px += 4) {
        const n = fbm2d(px * 0.07, py * 0.09, salt + 61);
        const delta = (n - 0.5) * 16;
        ctx.fillStyle = rgbStr(baseR + delta, baseG + delta, baseB + delta, 0.52);
        ctx.fillRect(px, py, 4, 4);
      }
    }

    // Transverse deck slab expansion seams
    for (const frac of [0.25, 0.5, 0.75]) {
      const [ax, ay] = isoCanvasPoint(0.04, frac);
      const [bx, by] = isoCanvasPoint(0.96, frac);
      ctx.strokeStyle = 'rgba(30,41,59,0.34)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(203,213,225,0.16)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(ax, ay + 1);
      ctx.lineTo(bx, by + 1);
      ctx.stroke();
    }

    // Mineral grit speckles
    for (let i = 0; i < 90; i += 1) {
      const px = Math.floor(hash01(i, 4, salt + 61) * 126);
      const py = Math.floor(hash01(i, 5, salt + 61) * 62);
      ctx.fillStyle = (i & 3) === 0 ? 'rgba(226,232,240,0.18)' : 'rgba(15,23,42,0.22)';
      ctx.fillRect(px, py, 1.4, 1.2);
    }
  } else if (kind === 'forest') {
    // Rich dappled woodland floor: deep mossy turf, canopy shade, humus & fallen needles/leaves
    const baseR = 46 + (variant - 1.5) * 2.5;
    const baseG = 86 + (variant - 1.5) * 3;
    const baseB = 42 + (variant - 1.5) * 2;
    ctx.fillStyle = rgbStr(baseR, baseG, baseB);
    ctx.fillRect(0, 0, 128, 64);

    // Organic mossy canopy-dapple patches
    for (let py = 0; py < 64; py += 4) {
      for (let px = 0; px < 128; px += 4) {
        const n = fbm2d(px * 0.06, py * 0.085, salt + 97);
        const delta = (n - 0.5) * 28;
        ctx.fillStyle = rgbStr(
          baseR + delta * 0.75,
          baseG + delta * 1.1,
          baseB + delta * 0.55,
          0.62,
        );
        ctx.fillRect(px, py, 4, 4);
      }
    }

    // Soft dappled canopy shadow & sunlit mossy clearings
    for (let i = 0; i < 5; i += 1) {
      const px = 14 + hash01(i, 1, salt + 109) * 100;
      const py = 10 + hash01(i, 2, salt + 109) * 44;
      const rx = 10 + hash01(i, 3, salt + 109) * 12;
      const sunlit = (i & 1) === 0;
      ctx.fillStyle = sunlit ? 'rgba(132,204,22,0.12)' : 'rgba(12,34,18,0.22)';
      ctx.beginPath();
      ctx.ellipse(px, py, rx, rx * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fallen leaves, pine needles & earth humus flecks
    for (let i = 0; i < 65; i += 1) {
      const px = hash01(i, 4, salt + 113) * 126;
      const py = hash01(i, 5, salt + 113) * 62;
      const pick = hash2d(i, 6, salt + 113) & 3;
      ctx.fillStyle =
        pick === 0
          ? 'rgba(120,83,46,0.34)'
          : pick === 1
            ? 'rgba(161,98,7,0.24)'
            : pick === 2
              ? 'rgba(22,101,52,0.36)'
              : 'rgba(101,163,13,0.26)';
      ctx.fillRect(px, py, 2.2, 1.3);
    }
  } else if (kind === 'floor_wood') {
    // Warm oak floorboards with staggered plank seams, wood-grain streaks & specular variation
    ctx.fillStyle = '#a87646';
    ctx.fillRect(0, 0, 128, 64);

    const plankCount = 6;
    for (let p = 0; p < plankCount; p += 1) {
      const v0 = p / plankCount;
      const v1 = (p + 1) / plankCount;
      const shade = (hash01(p, variant, salt + 41) - 0.5) * 24;
      drawIsoSubDiamond(ctx, 0, v0, 1, v1);
      ctx.fillStyle = rgbStr(172 + shade, 122 + shade * 0.82, 74 + shade * 0.65);
      ctx.fill();

      // Wood grain streaks along plank length
      for (let g = 0; g < 3; g += 1) {
        const vg = v0 + ((g + 0.5) / 3) * (v1 - v0);
        const [gx0, gy0] = isoCanvasPoint(0, vg);
        const [gx1, gy1] = isoCanvasPoint(1, vg);
        ctx.strokeStyle = g === 1 ? 'rgba(254,243,199,0.11)' : 'rgba(92,56,24,0.18)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(gx0, gy0);
        ctx.lineTo(gx1, gy1);
        ctx.stroke();
      }

      // Plank edge seam
      const [sx0, sy0] = isoCanvasPoint(0, v1);
      const [sx1, sy1] = isoCanvasPoint(1, v1);
      ctx.strokeStyle = 'rgba(69,39,14,0.42)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(sx1, sy1);
      ctx.stroke();

      // Staggered butt joint
      const jointU = ((p * 0.37 + variant * 0.23) % 0.72) + 0.14;
      const [jx0, jy0] = isoCanvasPoint(jointU, v0);
      const [jx1, jy1] = isoCanvasPoint(jointU, v1);
      ctx.strokeStyle = 'rgba(69,39,14,0.36)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(jx0, jy0);
      ctx.lineTo(jx1, jy1);
      ctx.stroke();
    }

    // Subtle interior wall-edge AO frame
    drawIsoSubDiamond(ctx, 0.015, 0.015, 0.985, 0.985);
    ctx.strokeStyle = 'rgba(30,20,10,0.14)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  } else if (kind === 'floor_tile') {
    // 3x3 glazed ceramic tiles with recessed grout and upper-left specular highlight
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 128, 64);

    const grid = 3;
    const step = 1 / grid;
    for (let bv = 0; bv < grid; bv += 1) {
      for (let bu = 0; bu < grid; bu += 1) {
        const delta = (hash01(bu + variant * 5, bv, salt + 53) - 0.5) * 14;
        drawIsoSubDiamond(ctx, bu * step, bv * step, (bu + 1) * step, (bv + 1) * step);
        ctx.fillStyle = rgbStr(216 + delta, 222 + delta, 228 + delta);
        ctx.fill();
        ctx.strokeStyle = 'rgba(100,116,139,0.50)';
        ctx.lineWidth = 1.15;
        ctx.stroke();

        // Glaze highlight along NW inner corner
        const [hx0, hy0] = isoCanvasPoint(bu * step + 0.04, bv * step + 0.22);
        const [hx1, hy1] = isoCanvasPoint(bu * step + 0.04, bv * step + 0.04);
        const [hx2, hy2] = isoCanvasPoint(bu * step + 0.22, bv * step + 0.04);
        ctx.strokeStyle = 'rgba(255,255,255,0.42)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(hx0, hy0);
        ctx.lineTo(hx1, hy1);
        ctx.lineTo(hx2, hy2);
        ctx.stroke();
      }
    }
  } else if (kind === 'floor_carpet') {
    // Tightly woven carpet fibers with soft pile variation
    const toneShift = (variant - 1.5) * 4;
    ctx.fillStyle = rgbStr(140 + toneShift, 128 + toneShift, 117 + toneShift);
    ctx.fillRect(0, 0, 128, 64);

    for (let py = 0; py < 64; py += 4) {
      for (let px = 0; px < 128; px += 4) {
        const n = fbm2d(px * 0.08 + variant * 2, py * 0.11, salt + 61);
        const d = (n - 0.5) * 14;
        ctx.fillStyle = rgbStr(140 + d, 128 + d, 117 + d, 0.35);
        ctx.fillRect(px, py, 4, 4);
      }
    }

    ctx.lineWidth = 0.9;
    for (let i = 1; i < 16; i += 1) {
      const t = i / 16;
      const [ax, ay] = isoCanvasPoint(t, 0);
      const [bx, by] = isoCanvasPoint(t, 1);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.08)';
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      const [cx, cy] = isoCanvasPoint(0, t);
      const [dx, dy] = isoCanvasPoint(1, t);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(15,23,42,0.07)' : 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(dx, dy);
      ctx.stroke();
    }

    drawIsoSubDiamond(ctx, 0.02, 0.02, 0.98, 0.98);
    ctx.strokeStyle = 'rgba(30,27,24,0.20)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  } else if (kind === 'floor_concrete') {
    // Industrial troweled concrete with blotchy fBm value variation & beveled seam
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 0, 128, 64);

    for (let py = 0; py < 64; py += 4) {
      for (let px = 0; px < 128; px += 4) {
        const n = fbm2d(px * 0.06 + variant * 1.9, py * 0.09, salt + 71);
        const d = (n - 0.5) * 20;
        ctx.fillStyle = rgbStr(148 + d, 163 + d, 184 + d, 0.5);
        ctx.fillRect(px, py, 4, 4);
      }
    }

    for (let i = 0; i < 95; i += 1) {
      const px = Math.floor(hash01(i, 30, salt) * 124) + 2;
      const py = Math.floor(hash01(i, 31, salt) * 60) + 2;
      const light = (hash2d(i, 32, salt) & 1) === 0;
      ctx.fillStyle = light ? 'rgba(248,250,252,0.16)' : 'rgba(30,41,59,0.16)';
      ctx.fillRect(px, py, 1.6, 1.2);
    }

    drawIsoSubDiamond(ctx, 0.015, 0.015, 0.985, 0.985);
    ctx.strokeStyle = 'rgba(71,85,105,0.44)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else if (kind === 'floor_checkered') {
    // 2x2 glossy checkerboard with subtle tile sheen & grout lines
    for (let v = 0; v < 2; v += 1) {
      for (let u = 0; u < 2; u += 1) {
        const isLight = (u + v) % 2 === 0;
        const wear = (hash01(u + variant * 3, v, salt + 83) - 0.5) * 10;
        drawIsoSubDiamond(ctx, u * 0.5, v * 0.5, (u + 1) * 0.5, (v + 1) * 0.5);
        ctx.fillStyle = isLight
          ? rgbStr(226 + wear, 232 + wear, 240 + wear)
          : rgbStr(51 + wear, 65 + wear, 85 + wear);
        ctx.fill();
        ctx.strokeStyle = 'rgba(100,116,139,0.65)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Subtle gloss sheen on upper corner
        const [gx0, gy0] = isoCanvasPoint(u * 0.5 + 0.06, v * 0.5 + 0.06);
        const [gx1, gy1] = isoCanvasPoint(u * 0.5 + 0.28, v * 0.5 + 0.06);
        ctx.strokeStyle = isLight ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(gx0, gy0);
        ctx.lineTo(gx1, gy1);
        ctx.stroke();
      }
    }
  } else {
    // floor_parquet: warm honey-oak 4x4 herringbone/parquet blocks with grain & specular variation
    ctx.fillStyle = '#b6824c';
    ctx.fillRect(0, 0, 128, 64);

    const blocks = 4;
    const step = 1 / blocks;
    for (let bv = 0; bv < blocks; bv += 1) {
      for (let bu = 0; bu < blocks; bu += 1) {
        const alt = (bu + bv) % 2 === 0;
        const delta = (hash01(bu + variant * 7, bv, salt + 97) - 0.5) * 18;
        drawIsoSubDiamond(ctx, bu * step, bv * step, (bu + 1) * step, (bv + 1) * step);
        ctx.fillStyle = alt
          ? rgbStr(200 + delta, 148 + delta * 0.85, 90 + delta * 0.65)
          : rgbStr(158 + delta, 107 + delta * 0.85, 56 + delta * 0.65);
        ctx.fill();
        ctx.strokeStyle = 'rgba(92,56,24,0.44)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Inner wood-grain plank split + highlight
        const [sx, sy] = alt
          ? isoCanvasPoint((bu + 0.5) * step, bv * step)
          : isoCanvasPoint(bu * step, (bv + 0.5) * step);
        const [ex, ey] = alt
          ? isoCanvasPoint((bu + 0.5) * step, (bv + 1) * step)
          : isoCanvasPoint((bu + 1) * step, (bv + 0.5) * step);
        ctx.strokeStyle = 'rgba(92,56,24,0.30)';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }
  }

  ctx.restore();
  return canvasToLinearTexture(canvas);
}

export function bakeGroundMaterialSet(): BakedGroundTextures {
  const kinds: ReadonlyArray<BakedFloorKind> = [
    'road',
    'sidewalk',
    'grass',
    'park',
    'water',
    'bridge',
    'forest',
    'floor_wood',
    'floor_tile',
    'floor_carpet',
    'floor_concrete',
    'floor_checkered',
    'floor_parquet',
  ];
  const result = {} as Record<BakedFloorKind, readonly [Texture, Texture, Texture, Texture]>;
  for (const kind of kinds) {
    result[kind] = [
      bakeSingleFloorTexture(kind, 0),
      bakeSingleFloorTexture(kind, 1),
      bakeSingleFloorTexture(kind, 2),
      bakeSingleFloorTexture(kind, 3),
    ] as const;
  }
  return result;
}

/**
 * Softens grass/park/forest borders adjacent to sidewalk/road tiles and bakes sloped earthen/sandy
 * riverbanks + shallow turquoise shoreline foam along water-to-land edges inside the chunk's
 * baked outdoorGroundContainer (zero per-frame cost).
 */
export function drawGroundEdgeTransitions(
  g: Graphics,
  chunk: Chunk,
  getNeighborTile: (tx: number, ty: number) => TileKind | null,
): void {
  const originTx = chunk.cx * CHUNK_SIZE;
  const originTy = chunk.cy * CHUNK_SIZE;

  const isPaved = (k: TileKind | null): boolean =>
    k === 'sidewalk' || k === 'road' || k === 'bridge';
  const isRiverBankLand = (k: TileKind | null): boolean =>
    k !== null && k !== 'water' && k !== 'bridge';

  // Edge definitions matching tileToWorld:
  // 0: North (ty - 1) -> (0,-16) to (32,0), inward normal toward center
  // 1: East  (tx + 1) -> (32,0) to (0,16)
  // 2: South (ty + 1) -> (0,16) to (-32,0)
  // 3: West  (tx - 1) -> (-32,0) to (0,-16)
  const edges: ReadonlyArray<{
    dx: number;
    dy: number;
    ax: number;
    ay: number;
    bx: number;
    by: number;
    ix: number;
    iy: number;
  }> = [
    { dx: 0, dy: -1, ax: 0, ay: -HALF_TILE_H, bx: HALF_TILE_W, by: 0, ix: -4.2, iy: 2.1 },
    { dx: 1, dy: 0, ax: HALF_TILE_W, ay: 0, bx: 0, by: HALF_TILE_H, ix: -4.2, iy: -2.1 },
    { dx: 0, dy: 1, ax: 0, ay: HALF_TILE_H, bx: -HALF_TILE_W, by: 0, ix: 4.2, iy: -2.1 },
    { dx: -1, dy: 0, ax: -HALF_TILE_W, ay: 0, bx: 0, by: -HALF_TILE_H, ix: 4.2, iy: 2.1 },
  ];

  for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
    for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
      const kind = chunk.tiles[ly * CHUNK_SIZE + lx] ?? 'grass';
      const tx = originTx + lx;
      const ty = originTy + ly;

      // Baked riverbanks & shallow turquoise shoreline along water-to-land edges
      if (kind === 'water') {
        const pos = tileToWorld(tx, ty);
        for (let edgeIdx = 0; edgeIdx < 4; edgeIdx += 1) {
          const e = edges[edgeIdx]!;
          const neighbor = getNeighborTile(tx + e.dx, ty + e.dy);
          if (!isRiverBankLand(neighbor)) {
            continue;
          }
          const x0 = pos.x + e.ax;
          const y0 = pos.y + e.ay;
          const x1 = pos.x + e.bx;
          const y1 = pos.y + e.by;

          // Shallow turquoise water shelf extending inward into the river
          g.poly([
            x0,
            y0,
            x1,
            y1,
            x1 + e.ix * 2.1,
            y1 + e.iy * 2.1,
            x0 + e.ix * 2.1,
            y0 + e.iy * 2.1,
          ]).fill({ color: 0x38bdf8, alpha: 0.24 });

          // Sloped sandy/earthen riverbank lip along the water's edge
          g.poly([
            x0 - e.ix * 0.6,
            y0 - e.iy * 0.6,
            x1 - e.ix * 0.6,
            y1 - e.iy * 0.6,
            x1 + e.ix * 0.95,
            y1 + e.iy * 0.95,
            x0 + e.ix * 0.95,
            y0 + e.iy * 0.95,
          ]).fill({ color: neighbor === 'forest' ? 0x6b563c : 0x9c825e, alpha: 0.86 });

          // Subtle wet-sand foam line at water contact
          g.moveTo(x0 + e.ix * 0.95, y0 + e.iy * 0.95)
            .lineTo(x1 + e.ix * 0.95, y1 + e.iy * 0.95)
            .stroke({ color: 0xbae6fd, width: 1.2, alpha: 0.44 });

          // Deterministic riverbank pebbles / reed tufts
          for (let pIdx = 0; pIdx < 3; pIdx += 1) {
            const h = hash2d(tx, ty, 919 + edgeIdx * 29 + pIdx * 11);
            const frac = 0.18 + (pIdx + ((h & 15) / 16) * 0.45) * 0.26;
            const px = x0 + (x1 - x0) * frac + e.ix * 0.15;
            const py = y0 + (y1 - y0) * frac + e.iy * 0.15;
            g.ellipse(px, py, 2.2 + ((h >>> 4) & 1) * 0.8, 1.2).fill({
              color: (h & 3) === 0 ? 0x4d7c0f : 0x78716c,
              alpha: 0.68,
            });
          }
        }
        continue;
      }

      if (kind !== 'grass' && kind !== 'park' && kind !== 'forest') {
        continue;
      }
      const pos = tileToWorld(tx, ty);
      const bladeColor =
        kind === 'forest' ? 0x2f6b36 : kind === 'park' ? 0x3f8f47 : 0x528d40;
      const tipColor =
        kind === 'forest' ? 0x4d8c46 : kind === 'park' ? 0x65b868 : 0x7cb342;

      for (let edgeIdx = 0; edgeIdx < 4; edgeIdx += 1) {
        const e = edges[edgeIdx]!;
        const neighbor = getNeighborTile(tx + e.dx, ty + e.dy);
        if (!isPaved(neighbor)) {
          continue;
        }

        const x0 = pos.x + e.ax;
        const y0 = pos.y + e.ay;
        const x1 = pos.x + e.bx;
        const y1 = pos.y + e.by;

        // Soft curb shadow & soil transition strip along the grass edge
        g.poly([
          x0,
          y0,
          x1,
          y1,
          x1 + e.ix,
          y1 + e.iy,
          x0 + e.ix,
          y0 + e.iy,
        ]).fill({ color: neighbor === 'road' ? 0x1e293b : 0x64748b, alpha: 0.22 });

        // Crisp subtle curb bevel rim
        g.moveTo(x0, y0)
          .lineTo(x1, y1)
          .stroke({ color: neighbor === 'road' ? 0x334155 : 0xcbd5e1, width: 1.1, alpha: 0.42 });

        // 4 deterministic organic turf/blade overlap tufts feathering the border
        for (let tIdx = 0; tIdx < 4; tIdx += 1) {
          const h = hash2d(tx, ty, 701 + edgeIdx * 31 + tIdx * 7);
          const frac = 0.14 + (tIdx + ((h & 15) / 16) * 0.45) * 0.21;
          const bx = x0 + (x1 - x0) * frac;
          const by = y0 + (y1 - y0) * frac;
          const rx = 2.6 + ((h >>> 4) & 3) * 0.55;
          const ry = rx * 0.5;
          g.ellipse(bx + e.ix * 0.25, by + e.iy * 0.25, rx, ry).fill({
            color: (h & 1) === 0 ? bladeColor : tipColor,
            alpha: 0.72,
          });
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 2. 4 Architectural Facade Materials (128x192, neutral luminance for tinting)
// ---------------------------------------------------------------------------

function bakeSingleWallTexture(
  material: WallMaterialKind,
  mode: WallEdgeMode,
  side: 'n' | 'w',
): Texture {
  const surface = createBakingCanvas(128, 192);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;

  // Exact isometric wall segment coordinates matching existing 128x192 sprites (tile center 64,160)
  const x0 = side === 'n' ? 64 : 0;
  const y0 = side === 'n' ? 128 : 160;
  const x1 = side === 'n' ? 128 : 64;
  const y1 = side === 'n' ? 160 : 128;

  const isCut = mode === 'wall_cut';
  const wallH = isCut ? 24 : 96;
  const dirMul = side === 'n' ? 0.86 : 1.0; // 'w' sunlit SE, 'n' shaded SW
  const salt = (side === 'n' ? 401 : 809) + material.length * 73;

  const pt = (t: number, elev: number): [number, number] => [
    x0 + (x1 - x0) * t,
    y0 + (y1 - y0) * t - elev,
  ];

  const drawWallQuad = (t0: number, t1: number, e0: number, e1: number): void => {
    const [a0, b0] = pt(t0, e0);
    const [a1, b1] = pt(t1, e0);
    const [a2, b2] = pt(t1, e1);
    const [a3, b3] = pt(t0, e1);
    ctx.beginPath();
    ctx.moveTo(a0, b0);
    ctx.lineTo(a1, b1);
    ctx.lineTo(a2, b2);
    ctx.lineTo(a3, b3);
    ctx.closePath();
  };

  ctx.save();
  drawWallQuad(0, 1, 0, wallH);
  ctx.clip();

  // Neutral high-value base gradient so sprite.tint = facadeColor multiplies cleanly
  const topVal = Math.round(240 * dirMul);
  const botVal = Math.round(218 * dirMul);
  const baseGrad = ctx.createLinearGradient(0, y0 - wallH, 0, y1);
  baseGrad.addColorStop(0, rgbStr(topVal, topVal - 2, topVal - 5));
  baseGrad.addColorStop(1, rgbStr(botVal, botVal - 3, botVal - 6));
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, 128, 192);

  if (material === 'stucco') {
    // Plaster grain + subtle horizontal trowel bands
    for (let e = 2; e < wallH; e += 4) {
      for (let i = 0; i < 16; i += 1) {
        const t = i / 16;
        const n = hash01(i, e, salt) - 0.5;
        const [px, py] = pt(t, e);
        ctx.fillStyle = n > 0 ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';
        ctx.fillRect(px, py - 2, 4.5, 3.5);
      }
    }
    // Smooth plaster plinth
    drawWallQuad(0, 1, 0, 13);
    ctx.fillStyle = 'rgba(30,41,59,0.12)';
    ctx.fill();
    const [pl0, pl1] = pt(0, 13);
    const [pr0, pr1] = pt(1, 13);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(pl0, pl1);
    ctx.lineTo(pr0, pr1);
    ctx.stroke();
  } else if (material === 'brick') {
    // Running-bond brick courses (neutral high-value luminance for clean facade tinting)
    const courseH = 9.5;
    const courses = Math.ceil((wallH - 12) / courseH);
    const bricksPerRow = 3.5;

    for (let r = 0; r < courses; r += 1) {
      const e0 = 12 + r * courseH;
      const e1 = Math.min(wallH, e0 + courseH);
      const stagger = (r % 2) * (0.5 / bricksPerRow);
      for (let c = -1; c <= 4; c += 1) {
        const t0 = Math.max(0, c / bricksPerRow + stagger);
        const t1 = Math.min(1, (c + 1) / bricksPerRow + stagger);
        if (t1 <= t0) continue;
        const jitter = (hash01(c + 10, r, salt + 19) - 0.5) * 26;
        const v = clampByte(226 * dirMul + jitter);
        drawWallQuad(t0, t1, e0, e1);
        ctx.fillStyle = rgbStr(v, v - 4, v - 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(71,85,105,0.34)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
    }
    // Soldier-course darker stone/brick plinth
    drawWallQuad(0, 1, 0, 12);
    ctx.fillStyle = 'rgba(30,41,59,0.18)';
    ctx.fill();
    const [p0x, p0y] = pt(0, 12);
    const [p1x, p1y] = pt(1, 12);
    ctx.strokeStyle = 'rgba(255,255,255,0.30)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(p0x, p0y);
    ctx.lineTo(p1x, p1y);
    ctx.stroke();
  } else if (material === 'clapboard') {
    // 10 overlapping horizontal wood siding planks + corner trim boards + stone foundation
    const plankH = 7.8;
    const planks = Math.ceil((wallH - 14) / plankH);
    for (let p = 0; p < planks; p += 1) {
      const e0 = 14 + p * plankH;
      const e1 = Math.min(wallH, e0 + plankH);
      const jitter = (hash01(p, 2, salt + 37) - 0.5) * 14;
      const v = clampByte(232 * dirMul + jitter);
      drawWallQuad(0, 1, e0, e1);
      ctx.fillStyle = rgbStr(v, v - 2, v - 5);
      ctx.fill();

      // Top bevel highlight
      const [h0x, h0y] = pt(0, e1 - 0.6);
      const [h1x, h1y] = pt(1, e1 - 0.6);
      ctx.strokeStyle = 'rgba(255,255,255,0.20)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(h0x, h0y);
      ctx.lineTo(h1x, h1y);
      ctx.stroke();

      // Dark underside lap shadow
      const [s0x, s0y] = pt(0, e0 + 0.5);
      const [s1x, s1y] = pt(1, e0 + 0.5);
      ctx.strokeStyle = 'rgba(15,23,42,0.28)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(s0x, s0y);
      ctx.lineTo(s1x, s1y);
      ctx.stroke();
    }

    // Vertical corner trim boards
    drawWallQuad(0, 0.055, 14, wallH);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fill();
    drawWallQuad(0.945, 1, 14, wallH);
    ctx.fillStyle = 'rgba(15,23,42,0.12)';
    ctx.fill();

    // Stone foundation blocks
    drawWallQuad(0, 1, 0, 14);
    ctx.fillStyle = 'rgba(51,65,85,0.20)';
    ctx.fill();
    for (let b = 1; b < 4; b += 1) {
      const [fx0, fy0] = pt(b / 4, 0);
      const [fx1, fy1] = pt(b / 4, 14);
      ctx.strokeStyle = 'rgba(15,23,42,0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(fx0, fy0);
      ctx.lineTo(fx1, fy1);
      ctx.stroke();
    }
  } else {
    // 'stone': dressed ashlar stone / architectural concrete panels with chamfered seams & cornice
    const courseH = 16;
    const courses = Math.ceil((wallH - 14) / courseH);
    for (let r = 0; r < courses; r += 1) {
      const e0 = 14 + r * courseH;
      const e1 = Math.min(wallH, e0 + courseH);
      const split = r % 2 === 0 ? 0.5 : 0.32;
      const spans: ReadonlyArray<[number, number]> =
        r % 2 === 0 ? [[0, 0.5], [0.5, 1]] : [[0, split], [split, 0.82], [0.82, 1]];
      for (let s = 0; s < spans.length; s += 1) {
        const [t0, t1] = spans[s]!;
        const jitter = (hash01(s, r, salt + 59) - 0.5) * 14;
        const v = clampByte(228 * dirMul + jitter);
        drawWallQuad(t0, t1, e0, e1);
        ctx.fillStyle = rgbStr(v, v, v + 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(51,65,85,0.32)';
        ctx.lineWidth = 1.25;
        ctx.stroke();

        // Chamfered top highlight
        const [c0x, c0y] = pt(t0 + 0.02, e1 - 1.2);
        const [c1x, c1y] = pt(t1 - 0.02, e1 - 1.2);
        ctx.strokeStyle = 'rgba(255,255,255,0.26)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(c0x, c0y);
        ctx.lineTo(c1x, c1y);
        ctx.stroke();
      }
    }

    // Fine stone aggregate speckle
    for (let i = 0; i < 65; i += 1) {
      const t = hash01(i, 7, salt);
      const e = 14 + hash01(i, 8, salt) * (wallH - 16);
      const [sx, sy] = pt(t, e);
      ctx.fillStyle = (i & 1) === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)';
      ctx.fillRect(sx, sy, 1.5, 1.5);
    }

    // Chamfered stone plinth + stepped top cornice
    drawWallQuad(0, 1, 0, 14);
    ctx.fillStyle = 'rgba(30,41,59,0.20)';
    ctx.fill();
    if (!isCut) {
      drawWallQuad(0, 1, 86, 96);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fill();
      const [cn0x, cn0y] = pt(0, 86);
      const [cn1x, cn1y] = pt(1, 86);
      ctx.strokeStyle = 'rgba(15,23,42,0.28)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(cn0x, cn0y);
      ctx.lineTo(cn1x, cn1y);
      ctx.stroke();
    }
  }

  // Universal Architectural Grounding: soft base-wall ground AO (elev 0..22)
  const aoSteps = 6;
  for (let i = 0; i < aoSteps; i += 1) {
    const e0 = (i / aoSteps) * 22;
    const e1 = ((i + 1) / aoSteps) * 22;
    const alpha = 0.32 * (1 - i / aoSteps) * (1 - i / aoSteps);
    drawWallQuad(0, 1, e0, e1);
    ctx.fillStyle = `rgba(10,16,28,${alpha.toFixed(3)})`;
    ctx.fill();
  }

  // Universal Top Eave Shadow Band (elev 76..96 on full-height walls)
  if (!isCut) {
    const eaveSteps = 5;
    for (let i = 0; i < eaveSteps; i += 1) {
      const e0 = 76 + (i / eaveSteps) * 20;
      const e1 = 76 + ((i + 1) / eaveSteps) * 20;
      const t = (i + 1) / eaveSteps;
      const alpha = 0.30 * t * t;
      drawWallQuad(0, 1, e0, e1);
      ctx.fillStyle = `rgba(10,16,28,${alpha.toFixed(3)})`;
      ctx.fill();
    }
  } else {
    // Cutaway top architectural cap with cross-section core line
    drawWallQuad(0, 1, 20.5, 24);
    ctx.fillStyle = 'rgba(241,245,249,0.75)';
    ctx.fill();
    const [cap0x, cap0y] = pt(0, 23);
    const [cap1x, cap1y] = pt(1, 23);
    ctx.strokeStyle = 'rgba(51,65,85,0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cap0x, cap0y);
    ctx.lineTo(cap1x, cap1y);
    ctx.stroke();
  }

  // Aperture rendering (pixel-accurate alignment with createEdgeStyleOverlay & drawEdgeStateOverlay)
  if (mode === 'window') {
    // Outer frame recess: t in [0.18..0.82], elev in [26..68]
    drawWallQuad(0.18, 0.82, 26, 68);
    ctx.fillStyle = 'rgba(248,250,252,0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(51,65,85,0.65)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Inner glass pane: t in [0.22..0.78], elev in [30..64]
    drawWallQuad(0.22, 0.78, 30, 64);
    const glassGrad = ctx.createLinearGradient(0, y0 - 64, 0, y1 - 30);
    glassGrad.addColorStop(0, '#5b9bd5');
    glassGrad.addColorStop(0.55, '#3b6ea5');
    glassGrad.addColorStop(1, '#1e3a5f');
    ctx.fillStyle = glassGrad;
    ctx.fill();

    // Diagonal sky reflection slash
    const [r0x, r0y] = pt(0.28, 60);
    const [r1x, r1y] = pt(0.52, 34);
    ctx.strokeStyle = 'rgba(224,242,254,0.42)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(r0x, r0y);
    ctx.lineTo(r1x, r1y);
    ctx.stroke();

    // Mullion cross
    const [mv0x, mv0y] = pt(0.5, 30);
    const [mv1x, mv1y] = pt(0.5, 64);
    const [mh0x, mh0y] = pt(0.22, 47);
    const [mh1x, mh1y] = pt(0.78, 47);
    ctx.strokeStyle = 'rgba(241,245,249,0.88)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(mv0x, mv0y);
    ctx.lineTo(mv1x, mv1y);
    ctx.moveTo(mh0x, mh0y);
    ctx.lineTo(mh1x, mh1y);
    ctx.stroke();

    // Sill shadow
    const [sl0x, sl0y] = pt(0.16, 25);
    const [sl1x, sl1y] = pt(0.84, 25);
    ctx.strokeStyle = 'rgba(15,23,42,0.38)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(sl0x, sl0y);
    ctx.lineTo(sl1x, sl1y);
    ctx.stroke();
  } else if (mode === 'door_closed') {
    // Door frame: t in [0.16..0.84], elev in [0..78]
    drawWallQuad(0.16, 0.84, 0, 78);
    ctx.fillStyle = 'rgba(71,85,105,0.85)';
    ctx.fill();

    // Solid paneled wood door leaf: t in [0.20..0.80], elev in [0..74]
    drawWallQuad(0.20, 0.80, 0, 74);
    ctx.fillStyle = side === 'n' ? '#6d4423' : '#7f512b';
    ctx.fill();

    // Recessed door panels
    drawWallQuad(0.27, 0.73, 40, 66);
    ctx.strokeStyle = 'rgba(45,24,10,0.55)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    drawWallQuad(0.27, 0.73, 8, 32);
    ctx.stroke();

    // Brass doorknob
    const [kx, ky] = pt(0.70, 34);
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(kx, ky, 2.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (mode === 'door_open') {
    // Open doorway frame with dark interior threshold & swung-in door leaf edge
    drawWallQuad(0.16, 0.84, 0, 78);
    ctx.fillStyle = 'rgba(71,85,105,0.85)';
    ctx.fill();

    // Cut out open portal interior so player/floor shows clearly
    drawWallQuad(0.21, 0.79, 0, 73);
    ctx.fillStyle = 'rgba(15,23,42,0.42)';
    ctx.fill();

    // Narrow swung-open door edge on hinge side
    drawWallQuad(0.21, 0.30, 0, 73);
    ctx.fillStyle = '#5c381a';
    ctx.fill();
  }

  // Crisp subtle vertical corner edge stroke
  const [le0x, le0y] = pt(0, 0);
  const [le1x, le1y] = pt(0, wallH);
  const [re0x, re0y] = pt(1, 0);
  const [re1x, re1y] = pt(1, wallH);
  ctx.strokeStyle = 'rgba(15,23,42,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(le0x, le0y);
  ctx.lineTo(le1x, le1y);
  ctx.moveTo(re0x, re0y);
  ctx.lineTo(re1x, re1y);
  ctx.stroke();

  ctx.restore();
  return canvasToLinearTexture(canvas);
}

export function bakeWallMaterialTextures(): BakedWallTextures {
  const materials: ReadonlyArray<WallMaterialKind> = ['stucco', 'brick', 'clapboard', 'stone'];
  const modes: ReadonlyArray<WallEdgeMode> = [
    'wall',
    'wall_cut',
    'window',
    'door_closed',
    'door_open',
  ];
  const result = {} as BakedWallTextures;
  for (const mat of materials) {
    const modeMap = {} as Record<WallEdgeMode, { n: Texture; w: Texture }>;
    for (const mode of modes) {
      modeMap[mode] = {
        n: bakeSingleWallTexture(mat, mode, 'n'),
        w: bakeSingleWallTexture(mat, mode, 'w'),
      };
    }
    result[mat] = modeMap;
  }
  return result;
}

/**
 * Bakes a flat rectangular 128x192 neutral-luminance wall texture for arbitrary 360-degree
 * affine projection. Horizontal t in [0..1] maps to x in [0..128], and canonical elevation
 * elev in [0..96] (0..48 world px) maps to y = 192 - elev * 2 (bottom = ground, top = roof).
 */
function bakeSingleRectWallTexture(material: WallMaterialKind, mode: WallEdgeMode): Texture {
  const surface = createBakingCanvas(WALL_RECT_TEX_W, WALL_RECT_TEX_H);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;

  const isCut = mode === 'wall_cut';
  const wallH = isCut ? 24 : 96; // canonical 2x elev units (12 or 48 world px)
  const salt = 809 + material.length * 73;

  const pt = (t: number, elev: number): [number, number] => [
    t * WALL_RECT_TEX_W,
    WALL_RECT_TEX_H - elev * 2,
  ];

  const drawWallRect = (t0: number, t1: number, e0: number, e1: number): void => {
    const x = t0 * WALL_RECT_TEX_W;
    const w = (t1 - t0) * WALL_RECT_TEX_W;
    const yTop = WALL_RECT_TEX_H - e1 * 2;
    const h = (e1 - e0) * 2;
    ctx.beginPath();
    ctx.rect(x, yTop, w, h);
  };

  ctx.save();
  drawWallRect(0, 1, 0, wallH);
  ctx.clip();

  // Neutral high-value base gradient so sprite.tint applies both facadeColor & directional shading
  const baseGrad = ctx.createLinearGradient(0, WALL_RECT_TEX_H - wallH * 2, 0, WALL_RECT_TEX_H);
  baseGrad.addColorStop(0, rgbStr(240, 238, 235));
  baseGrad.addColorStop(1, rgbStr(218, 215, 212));
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, WALL_RECT_TEX_W, WALL_RECT_TEX_H);

  if (material === 'stucco') {
    for (let e = 2; e < wallH; e += 4) {
      for (let i = 0; i < 16; i += 1) {
        const t = i / 16;
        const n = hash01(i, e, salt) - 0.5;
        const [px, py] = pt(t, e);
        ctx.fillStyle = n > 0 ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';
        ctx.fillRect(px, py - 4, 9, 7);
      }
    }
    drawWallRect(0, 1, 0, 13);
    ctx.fillStyle = 'rgba(30,41,59,0.12)';
    ctx.fill();
    const [pl0, pl1] = pt(0, 13);
    const [pr0, pr1] = pt(1, 13);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(pl0, pl1);
    ctx.lineTo(pr0, pr1);
    ctx.stroke();
  } else if (material === 'brick') {
    const courseH = 9.5;
    const courses = Math.ceil((wallH - 12) / courseH);
    const bricksPerRow = 3.5;

    for (let r = 0; r < courses; r += 1) {
      const e0 = 12 + r * courseH;
      const e1 = Math.min(wallH, e0 + courseH);
      const stagger = (r % 2) * (0.5 / bricksPerRow);
      for (let c = -1; c <= 4; c += 1) {
        const t0 = Math.max(0, c / bricksPerRow + stagger);
        const t1 = Math.min(1, (c + 1) / bricksPerRow + stagger);
        if (t1 <= t0) continue;
        const jitter = (hash01(c + 10, r, salt + 19) - 0.5) * 26;
        const v = clampByte(226 + jitter);
        drawWallRect(t0, t1, e0, e1);
        ctx.fillStyle = rgbStr(v, v - 4, v - 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(71,85,105,0.34)';
        ctx.lineWidth = 2.0;
        ctx.stroke();
      }
    }
    drawWallRect(0, 1, 0, 12);
    ctx.fillStyle = 'rgba(30,41,59,0.18)';
    ctx.fill();
    const [p0x, p0y] = pt(0, 12);
    const [p1x, p1y] = pt(1, 12);
    ctx.strokeStyle = 'rgba(255,255,255,0.30)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(p0x, p0y);
    ctx.lineTo(p1x, p1y);
    ctx.stroke();
  } else if (material === 'clapboard') {
    const plankH = 7.8;
    const planks = Math.ceil((wallH - 14) / plankH);
    for (let p = 0; p < planks; p += 1) {
      const e0 = 14 + p * plankH;
      const e1 = Math.min(wallH, e0 + plankH);
      const jitter = (hash01(p, 2, salt + 37) - 0.5) * 14;
      const v = clampByte(232 + jitter);
      drawWallRect(0, 1, e0, e1);
      ctx.fillStyle = rgbStr(v, v - 2, v - 5);
      ctx.fill();

      const [h0x, h0y] = pt(0, e1 - 0.6);
      const [h1x, h1y] = pt(1, e1 - 0.6);
      ctx.strokeStyle = 'rgba(255,255,255,0.20)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(h0x, h0y);
      ctx.lineTo(h1x, h1y);
      ctx.stroke();

      const [s0x, s0y] = pt(0, e0 + 0.5);
      const [s1x, s1y] = pt(1, e0 + 0.5);
      ctx.strokeStyle = 'rgba(15,23,42,0.28)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(s0x, s0y);
      ctx.lineTo(s1x, s1y);
      ctx.stroke();
    }

    drawWallRect(0, 0.055, 14, wallH);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fill();
    drawWallRect(0.945, 1, 14, wallH);
    ctx.fillStyle = 'rgba(15,23,42,0.12)';
    ctx.fill();

    drawWallRect(0, 1, 0, 14);
    ctx.fillStyle = 'rgba(51,65,85,0.20)';
    ctx.fill();
    for (let b = 1; b < 4; b += 1) {
      const [fx0, fy0] = pt(b / 4, 0);
      const [fx1, fy1] = pt(b / 4, 14);
      ctx.strokeStyle = 'rgba(15,23,42,0.24)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(fx0, fy0);
      ctx.lineTo(fx1, fy1);
      ctx.stroke();
    }
  } else {
    const courseH = 16;
    const courses = Math.ceil((wallH - 14) / courseH);
    for (let r = 0; r < courses; r += 1) {
      const e0 = 14 + r * courseH;
      const e1 = Math.min(wallH, e0 + courseH);
      const split = r % 2 === 0 ? 0.5 : 0.32;
      const spans: ReadonlyArray<[number, number]> =
        r % 2 === 0 ? [[0, 0.5], [0.5, 1]] : [[0, split], [split, 0.82], [0.82, 1]];
      for (let s = 0; s < spans.length; s += 1) {
        const [t0, t1] = spans[s]!;
        const jitter = (hash01(s, r, salt + 59) - 0.5) * 14;
        const v = clampByte(228 + jitter);
        drawWallRect(t0, t1, e0, e1);
        ctx.fillStyle = rgbStr(v, v, v + 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(51,65,85,0.32)';
        ctx.lineWidth = 2.0;
        ctx.stroke();

        const [c0x, c0y] = pt(t0 + 0.02, e1 - 1.2);
        const [c1x, c1y] = pt(t1 - 0.02, e1 - 1.2);
        ctx.strokeStyle = 'rgba(255,255,255,0.26)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(c0x, c0y);
        ctx.lineTo(c1x, c1y);
        ctx.stroke();
      }
    }

    for (let i = 0; i < 65; i += 1) {
      const t = hash01(i, 7, salt);
      const e = 14 + hash01(i, 8, salt) * (wallH - 16);
      const [sx, sy] = pt(t, e);
      ctx.fillStyle = (i & 1) === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)';
      ctx.fillRect(sx, sy, 2.5, 2.5);
    }

    drawWallRect(0, 1, 0, 14);
    ctx.fillStyle = 'rgba(30,41,59,0.20)';
    ctx.fill();
    if (!isCut) {
      drawWallRect(0, 1, 86, 96);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fill();
      const [cn0x, cn0y] = pt(0, 86);
      const [cn1x, cn1y] = pt(1, 86);
      ctx.strokeStyle = 'rgba(15,23,42,0.28)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(cn0x, cn0y);
      ctx.lineTo(cn1x, cn1y);
      ctx.stroke();
    }
  }

  // Base-wall ground AO (elev 0..22)
  const aoSteps = 6;
  for (let i = 0; i < aoSteps; i += 1) {
    const e0 = (i / aoSteps) * 22;
    const e1 = ((i + 1) / aoSteps) * 22;
    const alpha = 0.32 * (1 - i / aoSteps) * (1 - i / aoSteps);
    drawWallRect(0, 1, e0, e1);
    ctx.fillStyle = `rgba(10,16,28,${alpha.toFixed(3)})`;
    ctx.fill();
  }

  // Top eave shadow band or cutaway cap
  if (!isCut) {
    const eaveSteps = 5;
    for (let i = 0; i < eaveSteps; i += 1) {
      const e0 = 76 + (i / eaveSteps) * 20;
      const e1 = 76 + ((i + 1) / eaveSteps) * 20;
      const t = (i + 1) / eaveSteps;
      const alpha = 0.30 * t * t;
      drawWallRect(0, 1, e0, e1);
      ctx.fillStyle = `rgba(10,16,28,${alpha.toFixed(3)})`;
      ctx.fill();
    }
  } else {
    drawWallRect(0, 1, 20.5, 24);
    ctx.fillStyle = 'rgba(241,245,249,0.75)';
    ctx.fill();
    const [cap0x, cap0y] = pt(0, 23);
    const [cap1x, cap1y] = pt(1, 23);
    ctx.strokeStyle = 'rgba(51,65,85,0.85)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cap0x, cap0y);
    ctx.lineTo(cap1x, cap1y);
    ctx.stroke();
  }

  // Aperture rendering (aligned to exact same t and elev spans)
  if (mode === 'window') {
    drawWallRect(0.18, 0.82, 26, 68);
    ctx.fillStyle = 'rgba(248,250,252,0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(51,65,85,0.65)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    drawWallRect(0.22, 0.78, 30, 64);
    const glassGrad = ctx.createLinearGradient(0, WALL_RECT_TEX_H - 64 * 2, 0, WALL_RECT_TEX_H - 30 * 2);
    glassGrad.addColorStop(0, '#5b9bd5');
    glassGrad.addColorStop(0.55, '#3b6ea5');
    glassGrad.addColorStop(1, '#1e3a5f');
    ctx.fillStyle = glassGrad;
    ctx.fill();

    const [r0x, r0y] = pt(0.28, 60);
    const [r1x, r1y] = pt(0.52, 34);
    ctx.strokeStyle = 'rgba(224,242,254,0.42)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(r0x, r0y);
    ctx.lineTo(r1x, r1y);
    ctx.stroke();

    const [mv0x, mv0y] = pt(0.5, 30);
    const [mv1x, mv1y] = pt(0.5, 64);
    const [mh0x, mh0y] = pt(0.22, 47);
    const [mh1x, mh1y] = pt(0.78, 47);
    ctx.strokeStyle = 'rgba(241,245,249,0.88)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(mv0x, mv0y);
    ctx.lineTo(mv1x, mv1y);
    ctx.moveTo(mh0x, mh0y);
    ctx.lineTo(mh1x, mh1y);
    ctx.stroke();

    const [sl0x, sl0y] = pt(0.16, 25);
    const [sl1x, sl1y] = pt(0.84, 25);
    ctx.strokeStyle = 'rgba(15,23,42,0.38)';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(sl0x, sl0y);
    ctx.lineTo(sl1x, sl1y);
    ctx.stroke();
  } else if (mode === 'door_closed') {
    drawWallRect(0.16, 0.84, 0, 78);
    ctx.fillStyle = 'rgba(71,85,105,0.85)';
    ctx.fill();

    drawWallRect(0.20, 0.80, 0, 74);
    ctx.fillStyle = '#7f512b';
    ctx.fill();

    drawWallRect(0.27, 0.73, 40, 66);
    ctx.strokeStyle = 'rgba(45,24,10,0.55)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    drawWallRect(0.27, 0.73, 8, 32);
    ctx.stroke();

    const [kx, ky] = pt(0.70, 34);
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(kx, ky, 4.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (mode === 'door_open') {
    drawWallRect(0.16, 0.84, 0, 78);
    ctx.fillStyle = 'rgba(71,85,105,0.85)';
    ctx.fill();

    drawWallRect(0.21, 0.79, 0, 73);
    ctx.fillStyle = 'rgba(15,23,42,0.42)';
    ctx.fill();

    drawWallRect(0.21, 0.30, 0, 73);
    ctx.fillStyle = '#5c381a';
    ctx.fill();
  }

  // Subtle vertical corner edge strokes
  ctx.strokeStyle = 'rgba(15,23,42,0.18)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(1, WALL_RECT_TEX_H);
  ctx.lineTo(1, WALL_RECT_TEX_H - wallH * 2);
  ctx.moveTo(WALL_RECT_TEX_W - 1, WALL_RECT_TEX_H);
  ctx.lineTo(WALL_RECT_TEX_W - 1, WALL_RECT_TEX_H - wallH * 2);
  ctx.stroke();

  ctx.restore();
  return canvasToLinearTexture(canvas);
}

export function bakeRectWallMaterialTextures(): BakedRectWallTextures {
  const materials: ReadonlyArray<WallMaterialKind> = ['stucco', 'brick', 'clapboard', 'stone'];
  const modes: ReadonlyArray<WallEdgeMode> = [
    'wall',
    'wall_cut',
    'window',
    'door_closed',
    'door_open',
  ];
  const result = {} as BakedRectWallTextures;
  for (const mat of materials) {
    const modeMap = {} as Record<WallEdgeMode, Texture>;
    for (const mode of modes) {
      modeMap[mode] = bakeSingleRectWallTexture(mat, mode);
    }
    result[mat] = modeMap;
  }
  return result;
}

// ---------------------------------------------------------------------------
// 3. Weathered Commercial Flat Roof Textures (tar_dark, tar_warm — 128x64)
// ---------------------------------------------------------------------------

function bakeSingleFlatRoofTexture(variant: FlatRoofVariant): Texture {
  const surface = createBakingCanvas(128, 64);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;
  const isDark = variant === 'tar_dark';
  const salt = isDark ? 1409 : 1721;

  ctx.save();
  drawIsoSubDiamond(ctx, 0, 0, 1, 1);
  ctx.clip();

  const baseR = isDark ? 60 : 104;
  const baseG = isDark ? 70 : 108;
  const baseB = isDark ? 84 : 114;
  ctx.fillStyle = rgbStr(baseR, baseG, baseB);
  ctx.fillRect(0, 0, 128, 64);

  // Weathered bituminous/gravel tonal pooling
  for (let py = 0; py < 64; py += 4) {
    for (let px = 0; px < 128; px += 4) {
      const n = fbm2d(px * 0.065, py * 0.09, salt);
      const d = (n - 0.5) * 24;
      ctx.fillStyle = rgbStr(baseR + d, baseG + d, baseB + d, 0.58);
      ctx.fillRect(px, py, 4, 4);
    }
  }

  // Parallel rolled-tar membrane seam lines
  for (const v of [0.25, 0.5, 0.75]) {
    const [ax, ay] = isoCanvasPoint(0, v);
    const [bx, by] = isoCanvasPoint(1, v);
    ctx.strokeStyle = isDark ? 'rgba(15,23,42,0.42)' : 'rgba(51,65,85,0.34)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(226,232,240,0.12)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(ax, ay + 1);
    ctx.lineTo(bx, by + 1);
    ctx.stroke();
  }

  // Coarse gravel aggregate grit speckles
  for (let i = 0; i < 180; i += 1) {
    const px = Math.floor(hash01(i, 40, salt) * 126);
    const py = Math.floor(hash01(i, 41, salt) * 62);
    const bright = (hash2d(i, 42, salt) & 3) === 0;
    ctx.fillStyle = bright ? 'rgba(226,232,240,0.22)' : 'rgba(15,23,42,0.26)';
    ctx.fillRect(px, py, 1.5, 1.2);
  }

  ctx.restore();
  return canvasToLinearTexture(canvas);
}

export function bakeFlatRoofTextures(): BakedFlatRoofTextures {
  return {
    tar_dark: bakeSingleFlatRoofTexture('tar_dark'),
    tar_warm: bakeSingleFlatRoofTexture('tar_warm'),
  };
}

// ---------------------------------------------------------------------------
// 4. Pre-baked 2x HiDPI Textured Foliage & Street Prop Sprites
// ---------------------------------------------------------------------------

function bakeParkTreeTexture(variant: number, flowering: boolean): Texture {
  const surface = createBakingCanvas(128, 144);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;
  const cx = 64;
  const cy = 116; // anchor (0.5, 58/72) -> logical (32, 58) -> 2x (64, 116)
  const salt = (flowering ? 3109 : 2309) + variant * 193;

  // Soft radial ground shadow
  const shadowGrad = ctx.createRadialGradient(cx + 4, cy + 4, 4, cx + 4, cy + 4, 34);
  shadowGrad.addColorStop(0, 'rgba(2,6,23,0.34)');
  shadowGrad.addColorStop(0.65, 'rgba(2,6,23,0.18)');
  shadowGrad.addColorStop(1, 'rgba(2,6,23,0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(cx + 4, cy + 4, 34, 15, 0, 0, Math.PI * 2);
  ctx.fill();

  // Tapered root flare & textured bark trunk
  const trunkW = flowering ? 10 : 12;
  const trunkH = flowering ? 42 : 44;
  const barkGrad = ctx.createLinearGradient(cx - trunkW / 2, cy, cx + trunkW / 2, cy);
  barkGrad.addColorStop(0, '#92542b');
  barkGrad.addColorStop(0.45, '#783f1d');
  barkGrad.addColorStop(1, '#4a2511');
  ctx.fillStyle = barkGrad;
  ctx.beginPath();
  ctx.moveTo(cx - trunkW * 0.72, cy + 2);
  ctx.quadraticCurveTo(cx - trunkW * 0.48, cy - 12, cx - trunkW * 0.42, cy - trunkH);
  ctx.lineTo(cx + trunkW * 0.42, cy - trunkH);
  ctx.quadraticCurveTo(cx + trunkW * 0.50, cy - 12, cx + trunkW * 0.78, cy + 2);
  ctx.closePath();
  ctx.fill();

  // Vertical bark striations
  ctx.strokeStyle = 'rgba(30,15,6,0.45)';
  ctx.lineWidth = 1.2;
  for (let i = -1; i <= 1; i += 1) {
    ctx.beginPath();
    ctx.moveTo(cx + i * 2.6, cy);
    ctx.lineTo(cx + i * 2.1, cy - trunkH + 4);
    ctx.stroke();
  }

  // Deep underside canopy shadow clusters
  const lobes: ReadonlyArray<[number, number, number]> =
    variant === 0
      ? [
          [-16, -50, 24],
          [16, -48, 23],
          [0, -64, 27],
          [-8, -70, 20],
          [10, -62, 19],
        ]
      : [
          [-18, -48, 22],
          [14, -52, 24],
          [-2, -66, 26],
          [8, -70, 20],
          [-10, -60, 19],
        ];

  for (const [lx, ly, lr] of lobes) {
    ctx.fillStyle = '#113e22';
    ctx.beginPath();
    ctx.arc(cx + lx + 2, cy + ly + 5, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Rich mid-tone foliage clusters
  for (let i = 0; i < lobes.length; i += 1) {
    const [lx, ly, lr] = lobes[i]!;
    const grad = ctx.createRadialGradient(
      cx + lx - lr * 0.35,
      cy + ly - lr * 0.35,
      2,
      cx + lx,
      cy + ly,
      lr,
    );
    if (flowering) {
      grad.addColorStop(0, '#4ade80');
      grad.addColorStop(0.55, '#22a055');
      grad.addColorStop(1, '#145a32');
    } else {
      grad.addColorStop(0, variant === 0 ? '#34b358' : '#43b853');
      grad.addColorStop(0.58, variant === 0 ? '#1b7f3e' : '#1f873c');
      grad.addColorStop(1, '#114d28');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx + lx, cy + ly, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Deterministic individual leaf-dapple strokes across canopy
  for (let i = 0; i < 95; i += 1) {
    const angle = hash01(i, 1, salt) * Math.PI * 2;
    const rad = Math.sqrt(hash01(i, 2, salt)) * 34;
    const dx = Math.cos(angle) * rad * 1.05;
    const dy = Math.sin(angle) * rad * 0.85 - 59;
    const isSunlit = dx < 8 && dy < -56;
    ctx.fillStyle = isSunlit
      ? 'rgba(134,239,172,0.52)'
      : dy > -48
        ? 'rgba(10,46,24,0.45)'
        : 'rgba(34,197,94,0.38)';
    ctx.beginPath();
    ctx.ellipse(cx + dx, cy + dy, 3.6, 2.2, angle, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sunlit upper-left crown rim highlight
  const crownGrad = ctx.createRadialGradient(cx - 12, cy - 78, 2, cx - 8, cy - 72, 22);
  crownGrad.addColorStop(0, 'rgba(187,247,208,0.45)');
  crownGrad.addColorStop(1, 'rgba(187,247,208,0)');
  ctx.fillStyle = crownGrad;
  ctx.beginPath();
  ctx.arc(cx - 8, cy - 72, 22, 0, Math.PI * 2);
  ctx.fill();

  // Flowering blossoms
  if (flowering) {
    const palette =
      variant === 0
        ? ['#f472b6', '#f9a8d4', '#fbcfe8', '#fde68a']
        : ['#fbbf24', '#fde047', '#fda4af', '#fef3c7'];
    for (let i = 0; i < 24; i += 1) {
      const angle = hash01(i, 10, salt) * Math.PI * 2;
      const rad = Math.sqrt(hash01(i, 11, salt)) * 30;
      const bx = cx + Math.cos(angle) * rad;
      const by = cy - 58 + Math.sin(angle) * rad * 0.82;
      const r = 3.2 + hash01(i, 12, salt) * 2.0;
      ctx.fillStyle = 'rgba(15,23,42,0.22)';
      ctx.beginPath();
      ctx.arc(bx + 1, by + 1.5, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette[i % palette.length]!;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fffbeb';
      ctx.beginPath();
      ctx.arc(bx - 0.6, by - 0.6, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return canvasToLinearTexture(canvas);
}

function bakePineTreeTexture(variant: number): Texture {
  const surface = createBakingCanvas(112, 144);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;
  const cx = 56;
  const cy = 120; // anchor (0.5, 60/72) -> 2x (56, 120)
  const salt = 4111 + variant * 211;

  // Ground shadow
  const shadowGrad = ctx.createRadialGradient(cx + 3, cy + 4, 3, cx + 3, cy + 4, 30);
  shadowGrad.addColorStop(0, 'rgba(2,6,23,0.36)');
  shadowGrad.addColorStop(1, 'rgba(2,6,23,0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(cx + 3, cy + 4, 30, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  // Dark cedar trunk
  const barkGrad = ctx.createLinearGradient(cx - 6, cy, cx + 6, cy);
  barkGrad.addColorStop(0, '#6d452a');
  barkGrad.addColorStop(1, '#3b2112');
  ctx.fillStyle = barkGrad;
  ctx.fillRect(cx - 5, cy - 30, 10, 32);

  // 4 scalloped pine needle tiers
  const tiers: ReadonlyArray<{ topY: number; botY: number; halfW: number; hue: number }> = [
    { topY: cy - 58, botY: cy - 18, halfW: 32, hue: 0 },
    { topY: cy - 76, botY: cy - 38, halfW: 27, hue: 1 },
    { topY: cy - 92, botY: cy - 58, halfW: 21, hue: 2 },
    { topY: cy - 106, botY: cy - 76, halfW: 14, hue: 3 },
  ];

  for (const tier of tiers) {
    // Underside shadow
    ctx.fillStyle = '#042f24';
    ctx.beginPath();
    ctx.moveTo(cx, tier.topY + 4);
    ctx.lineTo(cx + tier.halfW, tier.botY + 3);
    ctx.quadraticCurveTo(cx, tier.botY + 9, cx - tier.halfW, tier.botY + 3);
    ctx.closePath();
    ctx.fill();

    // Main sunlit-left / shaded-right gradient cone
    const grad = ctx.createLinearGradient(cx - tier.halfW, tier.topY, cx + tier.halfW, tier.botY);
    grad.addColorStop(0, variant === 0 ? '#1f8a5b' : '#2d8f5e');
    grad.addColorStop(0.52, '#0d6343');
    grad.addColorStop(1, '#063d2b');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx, tier.topY);
    ctx.lineTo(cx + tier.halfW, tier.botY);
    // Scalloped bottom edge
    const scallops = 5;
    for (let s = scallops - 1; s >= 0; s -= 1) {
      const sx = cx - tier.halfW + ((s + 0.5) / scallops) * (tier.halfW * 2);
      const ex = cx - tier.halfW + (s / scallops) * (tier.halfW * 2);
      ctx.quadraticCurveTo(sx, tier.botY + 5, ex, tier.botY);
    }
    ctx.closePath();
    ctx.fill();

    // Diagonal pine needle strokes
    for (let i = 0; i < 16; i += 1) {
      const t = hash01(i, tier.hue, salt);
      const y = tier.topY + 5 + t * (tier.botY - tier.topY - 6);
      const span = ((y - tier.topY) / (tier.botY - tier.topY)) * tier.halfW * 0.85;
      const x = cx + (hash01(i, tier.hue + 10, salt) * 2 - 1) * span;
      ctx.strokeStyle = x < cx ? 'rgba(110,231,183,0.34)' : 'rgba(4,47,36,0.40)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (x < cx ? -3.5 : 3.5), y + 4.5);
      ctx.stroke();
    }
  }

  return canvasToLinearTexture(canvas);
}

function bakeOakTreeTexture(variant: number): Texture {
  const surface = createBakingCanvas(128, 152);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;
  const cx = 64;
  const cy = 128; // anchor (0.5, 64/76) -> 2x (64, 128)
  const salt = 4391 + variant * 233;

  // Ground root shadow
  const shadowGrad = ctx.createRadialGradient(cx + 3, cy + 4, 4, cx + 3, cy + 4, 38);
  shadowGrad.addColorStop(0, 'rgba(2,6,23,0.38)');
  shadowGrad.addColorStop(1, 'rgba(2,6,23,0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(cx + 3, cy + 4, 38, 16, 0, 0, Math.PI * 2);
  ctx.fill();

  // Broad gnarled oak trunk with flared roots
  const barkGrad = ctx.createLinearGradient(cx - 10, cy, cx + 10, cy);
  barkGrad.addColorStop(0, '#784c2c');
  barkGrad.addColorStop(0.5, '#59361d');
  barkGrad.addColorStop(1, '#3b2110');
  ctx.fillStyle = barkGrad;
  ctx.beginPath();
  ctx.moveTo(cx - 11, cy + 2);
  ctx.quadraticCurveTo(cx - 7, cy - 16, cx - 7, cy - 42);
  ctx.lineTo(cx + 7, cy - 42);
  ctx.quadraticCurveTo(cx + 7, cy - 16, cx + 11, cy + 2);
  ctx.closePath();
  ctx.fill();

  // Wide multi-lobed oak canopy
  const lobes: ReadonlyArray<[number, number, number]> = [
    [-22, -56, 23],
    [22, -54, 22],
    [-12, -74, 24],
    [13, -72, 23],
    [0, -82, 25],
    [0, -56, 24],
  ];
  for (const [lx, ly, lr] of lobes) {
    const grad = ctx.createRadialGradient(
      cx + lx - lr * 0.3,
      cy + ly - lr * 0.3,
      2,
      cx + lx,
      cy + ly,
      lr,
    );
    grad.addColorStop(0, variant === 0 ? '#3f8f45' : '#4f9c42');
    grad.addColorStop(0.58, variant === 0 ? '#1d6630' : '#246b31');
    grad.addColorStop(1, '#0e3c1c');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx + lx, cy + ly, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Leaf cluster dapple strokes
  for (let i = 0; i < 110; i += 1) {
    const angle = hash01(i, 1, salt) * Math.PI * 2;
    const rad = Math.sqrt(hash01(i, 2, salt)) * 40;
    const dx = Math.cos(angle) * rad * 1.1;
    const dy = Math.sin(angle) * rad * 0.78 - 66;
    const isSunlit = dx < 10 && dy < -64;
    ctx.fillStyle = isSunlit
      ? 'rgba(134,239,172,0.44)'
      : dy > -54
        ? 'rgba(8,36,18,0.48)'
        : 'rgba(34,139,64,0.40)';
    ctx.beginPath();
    ctx.ellipse(cx + dx, cy + dy, 4.0, 2.5, angle, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvasToLinearTexture(canvas);
}

function bakeBirchTreeTexture(variant: number): Texture {
  const surface = createBakingCanvas(104, 144);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;
  const cx = 52;
  const cy = 122; // anchor (0.5, 61/72) -> 2x (52, 122)
  const salt = 4637 + variant * 241;

  // Soft ground shadow
  const shadowGrad = ctx.createRadialGradient(cx + 2, cy + 3, 3, cx + 2, cy + 3, 26);
  shadowGrad.addColorStop(0, 'rgba(2,6,23,0.32)');
  shadowGrad.addColorStop(1, 'rgba(2,6,23,0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 3, 26, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  // Slender white-silver birch trunk with dark horizontal lenticel markings
  const barkGrad = ctx.createLinearGradient(cx - 5, cy, cx + 5, cy);
  barkGrad.addColorStop(0, '#f8fafc');
  barkGrad.addColorStop(0.55, '#e2e8f0');
  barkGrad.addColorStop(1, '#94a3b8');
  ctx.fillStyle = barkGrad;
  ctx.fillRect(cx - 4.5, cy - 48, 9, 50);

  ctx.fillStyle = '#334155';
  for (let i = 0; i < 9; i += 1) {
    const by = cy - 6 - i * 4.6;
    const w = 3.5 + (hash2d(i, 3, salt) & 3);
    const ox = (i & 1) === 0 ? -3.5 : 0.2;
    ctx.fillRect(cx + ox, by, w, 1.3);
  }

  // Airy, tall bright-emerald / golden-green birch crown
  const lobes: ReadonlyArray<[number, number, number]> = [
    [-14, -56, 17],
    [14, -58, 16],
    [-9, -76, 18],
    [10, -75, 17],
    [0, -90, 17],
    [0, -64, 19],
  ];
  for (const [lx, ly, lr] of lobes) {
    const grad = ctx.createRadialGradient(
      cx + lx - lr * 0.28,
      cy + ly - lr * 0.3,
      2,
      cx + lx,
      cy + ly,
      lr,
    );
    grad.addColorStop(0, variant === 0 ? '#a3e635' : '#bef264');
    grad.addColorStop(0.55, variant === 0 ? '#65a30d' : '#84cc16');
    grad.addColorStop(1, '#365314');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx + lx, cy + ly, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Airy leaf-flutter flecks
  for (let i = 0; i < 85; i += 1) {
    const angle = hash01(i, 1, salt) * Math.PI * 2;
    const rad = Math.sqrt(hash01(i, 2, salt)) * 28;
    const dx = Math.cos(angle) * rad * 0.95;
    const dy = Math.sin(angle) * rad * 1.15 - 70;
    ctx.fillStyle =
      dx < 6 && dy < -68
        ? 'rgba(236,252,203,0.52)'
        : 'rgba(63,98,18,0.40)';
    ctx.beginPath();
    ctx.ellipse(cx + dx, cy + dy, 3.0, 1.9, angle, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvasToLinearTexture(canvas);
}

function bakeBushClusterTexture(variant: number): Texture {
  const surface = createBakingCanvas(88, 72);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;
  const cx = 44;
  const cy = 54; // anchor (0.5, 27/36) -> 2x (44, 54)
  const salt = 4813 + variant * 179;

  // Ground shadow
  const shadowGrad = ctx.createRadialGradient(cx + 2, cy + 3, 2, cx + 2, cy + 3, 26);
  shadowGrad.addColorStop(0, 'rgba(2,6,23,0.34)');
  shadowGrad.addColorStop(1, 'rgba(2,6,23,0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 3, 26, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  const mounds: ReadonlyArray<[number, number, number]> = [
    [-14, -8, 15],
    [13, -7, 14],
    [0, -14, 17],
    [-4, -6, 13],
    [6, -11, 13],
  ];
  for (const [mx, my, mr] of mounds) {
    const grad = ctx.createRadialGradient(
      cx + mx - mr * 0.3,
      cy + my - mr * 0.3,
      1.5,
      cx + mx,
      cy + my,
      mr,
    );
    grad.addColorStop(0, variant === 0 ? '#4ade80' : '#84cc16');
    grad.addColorStop(0.55, variant === 0 ? '#15803d' : '#3f6212');
    grad.addColorStop(1, '#0f3f22');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx + mx, cy + my, mr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Leaf & occasional berry/flower flecks
  for (let i = 0; i < 42; i += 1) {
    const angle = hash01(i, 1, salt) * Math.PI * 2;
    const rad = Math.sqrt(hash01(i, 2, salt)) * 22;
    const dx = Math.cos(angle) * rad;
    const dy = Math.sin(angle) * rad * 0.65 - 10;
    const isBerry = variant === 1 && i < 6;
    ctx.fillStyle = isBerry
      ? 'rgba(251,191,36,0.85)'
      : dy < -10
        ? 'rgba(134,239,172,0.48)'
        : 'rgba(10,46,24,0.42)';
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, isBerry ? 2.1 : 2.4, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvasToLinearTexture(canvas);
}

function bakeStreetlampTexture(armDir: -1 | 1): Texture {
  const surface = createBakingCanvas(80, 128);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;
  const cx = 40;
  const cy = 112; // anchor (0.5, 56/64) -> logical (20, 56) -> 2x (40, 112)

  // Ground shadow
  ctx.fillStyle = 'rgba(2,6,23,0.30)';
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 2, 14, 6.4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Fluted cast-iron base pedestal
  const baseGrad = ctx.createLinearGradient(cx - 8, cy, cx + 8, cy);
  baseGrad.addColorStop(0, '#475569');
  baseGrad.addColorStop(0.45, '#334155');
  baseGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = baseGrad;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 8, 3.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(cx - 4.5, cy - 12, 9, 12);

  // Cylindrical shaded steel pole
  const poleGrad = ctx.createLinearGradient(cx - 3, cy, cx + 3, cy);
  poleGrad.addColorStop(0, '#64748b');
  poleGrad.addColorStop(0.35, '#94a3b8');
  poleGrad.addColorStop(0.7, '#334155');
  poleGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = poleGrad;
  ctx.fillRect(cx - 2.8, cy - 88, 5.6, 78);

  // Decorative collar ring
  ctx.fillStyle = '#475569';
  ctx.fillRect(cx - 4.5, cy - 14, 9, 3);
  ctx.fillRect(cx - 4, cy - 84, 8, 2.5);

  // Curved gooseneck arm reaching (armDir * 18, -90) in 2x px (= armDir * 9, -45 logical)
  const headX = cx + armDir * 18;
  const headY = cy - 90;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 84);
  ctx.quadraticCurveTo(cx + armDir * 6, cy - 98, headX, headY - 3);
  ctx.stroke();

  // Specular highlight on gooseneck
  ctx.strokeStyle = 'rgba(203,213,225,0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx - 0.5, cy - 85);
  ctx.quadraticCurveTo(cx + armDir * 5.5, cy - 98.5, headX - armDir * 1, headY - 4);
  ctx.stroke();

  // Soft warm ambient halo + hooded luminaire + warm glass diffuser
  const glow = ctx.createRadialGradient(headX, headY + 1, 2, headX, headY + 1, 13);
  glow.addColorStop(0, 'rgba(254,240,138,0.42)');
  glow.addColorStop(1, 'rgba(254,240,138,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(headX, headY + 1, 13, 0, Math.PI * 2);
  ctx.fill();

  // Luminaire hood
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.ellipse(headX, headY - 2.5, 7.2, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#64748b';
  ctx.beginPath();
  ctx.ellipse(headX - 1, headY - 3.2, 4.5, 1.6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Warm glass diffuser
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.ellipse(headX, headY + 0.5, 5.2, 2.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fefce8';
  ctx.beginPath();
  ctx.ellipse(headX - 0.8, headY, 2.4, 1.2, 0, 0, Math.PI * 2);
  ctx.fill();

  return canvasToLinearTexture(canvas);
}

function drawCanvasIsoPrism(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  z0: number,
  z1: number,
  topStyle: string,
  leftStyle: string,
  rightStyle: string,
  scale = 2,
): void {
  const p = (u: number, v: number, z: number): [number, number] => [
    cx + (u - v) * HALF_TILE_W * scale,
    cy + (u + v) * HALF_TILE_H * scale - z * scale,
  ];
  const poly = (pts: ReadonlyArray<[number, number]>, fill: string): void => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i += 1) {
      ctx.lineTo(pts[i]![0], pts[i]![1]);
    }
    ctx.closePath();
    ctx.fill();
  };
  poly([p(u0, v0, z1), p(u1, v0, z1), p(u1, v1, z1), p(u0, v1, z1)], topStyle);
  poly([p(u0, v1, z1), p(u1, v1, z1), p(u1, v1, z0), p(u0, v1, z0)], leftStyle);
  poly([p(u1, v0, z1), p(u1, v1, z1), p(u1, v1, z0), p(u1, v0, z0)], rightStyle);
}

function bakeBenchTexture(alongU: boolean): Texture {
  const surface = createBakingCanvas(88, 72);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;
  const cx = 44;
  const cy = 48; // anchor (0.5, 24/36) -> logical (22, 24) -> 2x (44, 48)

  // Soft contact shadow
  ctx.fillStyle = 'rgba(2,6,23,0.28)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 3, 22, 9.6, 0, 0, Math.PI * 2);
  ctx.fill();

  const p = (u: number, v: number, z: number): [number, number] => [
    cx + (u - v) * HALF_TILE_W * 2,
    cy + (u + v) * HALF_TILE_H * 2 - z * 2,
  ];

  // Cast-iron legs & side armrests
  const legPositions: ReadonlyArray<[number, number]> = alongU
    ? [
        [-0.30, -0.10],
        [0.30, -0.10],
        [-0.30, 0.10],
        [0.30, 0.10],
      ]
    : [
        [-0.10, -0.30],
        [-0.10, 0.30],
        [0.10, -0.30],
        [0.10, 0.30],
      ];

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 3.2;
  for (const [lu, lv] of legPositions) {
    const [bx, by] = p(lu, lv, 0);
    const [tx, ty] = p(lu, lv, 6.2);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(tx, ty);
    ctx.stroke();
  }

  // Individual wooden seat slats (3 planks)
  if (alongU) {
    for (let s = 0; s < 3; s += 1) {
      const v0 = -0.12 + s * 0.082;
      const v1 = v0 + 0.068;
      drawCanvasIsoPrism(ctx, cx, cy, -0.34, v0, 0.34, v1, 4.2, 6.2, '#c56b1f', '#9a4d12', '#78350f');
    }
    // Backrest wooden slats (2 planks)
    for (let b = 0; b < 2; b += 1) {
      const z0 = 7.4 + b * 2.7;
      drawCanvasIsoPrism(ctx, cx, cy, -0.34, -0.14, 0.34, -0.07, z0, z0 + 2.2, '#d47926', '#a35214', '#7c360f');
    }
  } else {
    for (let s = 0; s < 3; s += 1) {
      const u0 = -0.12 + s * 0.082;
      const u1 = u0 + 0.068;
      drawCanvasIsoPrism(ctx, cx, cy, u0, -0.34, u1, 0.34, 4.2, 6.2, '#c56b1f', '#9a4d12', '#78350f');
    }
    for (let b = 0; b < 2; b += 1) {
      const z0 = 7.4 + b * 2.7;
      drawCanvasIsoPrism(ctx, cx, cy, -0.14, -0.34, -0.07, 0.34, z0, z0 + 2.2, '#d47926', '#a35214', '#7c360f');
    }
  }

  // Iron side armrests & bolt highlights
  ctx.fillStyle = '#94a3b8';
  for (const end of [-0.28, 0.28]) {
    const [bx, by] = alongU ? p(end, 0, 6.3) : p(0, end, 6.3);
    ctx.beginPath();
    ctx.arc(bx, by, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvasToLinearTexture(canvas);
}

function bakeBusStopTexture(): Texture {
  const surface = createBakingCanvas(136, 136);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;
  const cx = 68;
  const cy = 100; // anchor (0.5, 50/68) -> logical (34, 50) -> 2x (68, 100)

  const p = (u: number, v: number, z: number): [number, number] => [
    cx + (u - v) * HALF_TILE_W * 2,
    cy + (u + v) * HALF_TILE_H * 2 - z * 2,
  ];

  // Ground shadow
  ctx.fillStyle = 'rgba(2,6,23,0.30)';
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 4, 38, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  // Concrete pad with expansion seam
  drawCanvasIsoPrism(ctx, cx, cy, -0.44, -0.38, 0.44, 0.38, 0, 1.4, '#cbd5e1', '#94a3b8', '#64748b');
  const [sm0, sm1] = p(0, -0.38, 1.5);
  const [sm2, sm3] = p(0, 0.38, 1.5);
  ctx.strokeStyle = 'rgba(71,85,105,0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(sm0, sm1);
  ctx.lineTo(sm2, sm3);
  ctx.stroke();

  // Rear brushed-steel posts
  for (const [u, v] of [
    [-0.38, -0.3],
    [0.38, -0.3],
  ] as const) {
    const [bx, by] = p(u, v, 1.4);
    const [tx, ty] = p(u, v, 26);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(tx, ty);
    ctx.stroke();
  }

  // Translucent tempered glass rear panel with sky reflection + route map poster
  const g0 = p(-0.37, -0.3, 3);
  const g1 = p(0.37, -0.3, 3);
  const g2 = p(0.37, -0.3, 24);
  const g3 = p(-0.37, -0.3, 24);
  ctx.fillStyle = 'rgba(147,197,253,0.44)';
  ctx.beginPath();
  ctx.moveTo(g0[0], g0[1]);
  ctx.lineTo(g1[0], g1[1]);
  ctx.lineTo(g2[0], g2[1]);
  ctx.lineTo(g3[0], g3[1]);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(226,232,240,0.7)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Diagonal reflection slash on glass
  const r0 = p(-0.24, -0.3, 22);
  const r1 = p(0.06, -0.3, 5);
  ctx.strokeStyle = 'rgba(248,250,252,0.45)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(r0[0], r0[1]);
  ctx.lineTo(r1[0], r1[1]);
  ctx.stroke();

  // Route map poster mounted on right half of glass
  const m0 = p(0.04, -0.29, 8);
  const m1 = p(0.30, -0.29, 8);
  const m2 = p(0.30, -0.29, 20);
  const m3 = p(0.04, -0.29, 20);
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(m0[0], m0[1]);
  ctx.lineTo(m1[0], m1[1]);
  ctx.lineTo(m2[0], m2[1]);
  ctx.lineTo(m3[0], m3[1]);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#0284c7';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Slatted interior bench
  drawCanvasIsoPrism(ctx, cx, cy, -0.28, -0.18, 0.28, 0.02, 2.5, 6.2, '#c56b1f', '#9a4d12', '#78350f');

  // Front steel posts
  for (const [u, v] of [
    [-0.38, 0.28],
    [0.38, 0.28],
  ] as const) {
    const [bx, by] = p(u, v, 1.4);
    const [tx, ty] = p(u, v, 26);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(tx, ty);
    ctx.stroke();
  }

  // Beveled blue canopy roof with metallic fascia trim
  drawCanvasIsoPrism(ctx, cx, cy, -0.45, -0.37, 0.45, 0.37, 25, 29.5, '#3b82f6', '#1d4ed8', '#1e40af');
  const c0 = p(-0.45, 0.37, 29.5);
  const c1 = p(0.45, 0.37, 29.5);
  const c2 = p(0.45, -0.37, 29.5);
  ctx.strokeStyle = '#93c5fd';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(c0[0], c0[1]);
  ctx.lineTo(c1[0], c1[1]);
  ctx.lineTo(c2[0], c2[1]);
  ctx.stroke();

  // Bus sign pole + crisp bus icon plaque
  const [spx, spy] = p(0.42, 0.32, 0);
  ctx.fillStyle = '#475569';
  ctx.fillRect(spx - 2, spy - 64, 4, 64);
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(spx - 8, spy - 70, 16, 14);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(spx - 8, spy - 70, 16, 14);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(spx - 4.5, spy - 66, 9, 5.5);

  return canvasToLinearTexture(canvas);
}

function bakeDumpsterTexture(): Texture {
  const surface = createBakingCanvas(96, 84);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;
  const cx = 48;
  const cy = 60; // anchor (0.5, 30/42) -> logical (24, 30) -> 2x (48, 60)

  const p = (u: number, v: number, z: number): [number, number] => [
    cx + (u - v) * HALF_TILE_W * 2,
    cy + (u + v) * HALF_TILE_H * 2 - z * 2,
  ];

  // Ground contact shadow
  ctx.fillStyle = 'rgba(2,6,23,0.34)';
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 4, 32, 15, 0, 0, Math.PI * 2);
  ctx.fill();

  // Corrugated dark-green steel body
  drawCanvasIsoPrism(ctx, cx, cy, -0.36, -0.24, 0.36, 0.24, 0, 15, '#1e293b', '#166534', '#14532d');

  // Vertical steel reinforcement ribs on front-left face
  ctx.strokeStyle = 'rgba(15,23,42,0.42)';
  ctx.lineWidth = 2;
  for (const u of [-0.22, -0.07, 0.08, 0.23]) {
    const [b0, b1] = p(u, 0.242, 1);
    const [t0, t1] = p(u, 0.242, 14);
    ctx.beginPath();
    ctx.moveTo(b0, b1);
    ctx.lineTo(t0, t1);
    ctx.stroke();
  }

  // Forklift side pocket on east face
  drawCanvasIsoPrism(ctx, cx, cy, 0.34, -0.09, 0.39, 0.09, 4.5, 8.5, '#15803d', '#14532d', '#052e16');

  // Subtle base grime/rust weathering band
  const g0 = p(-0.36, 0.242, 0);
  const g1 = p(0.36, 0.242, 0);
  const g2 = p(0.36, 0.242, 3.2);
  const g3 = p(-0.36, 0.242, 3.2);
  ctx.fillStyle = 'rgba(69,26,3,0.32)';
  ctx.beginPath();
  ctx.moveTo(g0[0], g0[1]);
  ctx.lineTo(g1[0], g1[1]);
  ctx.lineTo(g2[0], g2[1]);
  ctx.lineTo(g3[0], g3[1]);
  ctx.closePath();
  ctx.fill();

  // Beveled split black plastic lids with highlight ridges
  drawCanvasIsoPrism(ctx, cx, cy, -0.35, -0.23, -0.01, 0.23, 15, 16.8, '#334155', '#1e293b', '#0f172a');
  drawCanvasIsoPrism(ctx, cx, cy, 0.01, -0.23, 0.35, 0.23, 15, 16.8, '#2b3648', '#1e293b', '#0f172a');

  // Lid highlight ridge
  const [lr0, lr1] = p(-0.32, 0, 17);
  const [lr2, lr3] = p(0.32, 0, 17);
  ctx.strokeStyle = 'rgba(148,163,184,0.40)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(lr0, lr1);
  ctx.lineTo(lr2, lr3);
  ctx.stroke();

  return canvasToLinearTexture(canvas);
}

function bakeFireHydrantTexture(): Texture {
  const surface = createBakingCanvas(40, 48);
  if (!surface) {
    return Texture.WHITE;
  }
  const { canvas, ctx } = surface;
  const cx = 20;
  const cy = 36; // anchor (0.5, 18/24) -> logical (10, 18) -> 2x (20, 36)

  // Ground shadow
  ctx.fillStyle = 'rgba(2,6,23,0.30)';
  ctx.beginPath();
  ctx.ellipse(cx + 1, cy + 2, 9.5, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Flanged base ring
  ctx.fillStyle = '#7f1d1d';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 8.2, 3.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cylindrical shaded crimson barrel
  const barGrad = ctx.createLinearGradient(cx - 6, cy, cx + 6, cy);
  barGrad.addColorStop(0, '#f87171');
  barGrad.addColorStop(0.32, '#dc2626');
  barGrad.addColorStop(0.75, '#b91c1c');
  barGrad.addColorStop(1, '#7f1d1d');
  ctx.fillStyle = barGrad;
  ctx.fillRect(cx - 6, cy - 20, 12, 20);

  // Side hose nozzle caps with hex bolts
  ctx.fillStyle = '#991b1b';
  ctx.fillRect(cx - 9.5, cy - 16.5, 19, 4.8);
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.arc(cx - 8.5, cy - 14.1, 1.5, 0, Math.PI * 2);
  ctx.arc(cx + 8.5, cy - 14.1, 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Domed bonnet cap + top pentagon nut
  const capGrad = ctx.createRadialGradient(cx - 2, cy - 22, 1, cx, cy - 20, 7.5);
  capGrad.addColorStop(0, '#f87171');
  capGrad.addColorStop(0.6, '#b91c1c');
  capGrad.addColorStop(1, '#7f1d1d');
  ctx.fillStyle = capGrad;
  ctx.beginPath();
  ctx.arc(cx, cy - 20, 6.8, Math.PI, 0);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(cx - 2.2, cy - 29, 4.4, 2.8);

  return canvasToLinearTexture(canvas);
}

export function bakePropMaterialSet(): BakedPropMaterials {
  return {
    park_tree: [bakeParkTreeTexture(0, false), bakeParkTreeTexture(1, false)] as const,
    pine_tree: [bakePineTreeTexture(0), bakePineTreeTexture(1)] as const,
    flowering_tree: [bakeParkTreeTexture(0, true), bakeParkTreeTexture(1, true)] as const,
    oak_tree: [bakeOakTreeTexture(0), bakeOakTreeTexture(1)] as const,
    birch_tree: [bakeBirchTreeTexture(0), bakeBirchTreeTexture(1)] as const,
    bush_cluster: [bakeBushClusterTexture(0), bakeBushClusterTexture(1)] as const,
    streetlamp: {
      left: bakeStreetlampTexture(-1),
      right: bakeStreetlampTexture(1),
    },
    bench: {
      u: bakeBenchTexture(true),
      v: bakeBenchTexture(false),
    },
    bus_stop: bakeBusStopTexture(),
    dumpster: bakeDumpsterTexture(),
    fire_hydrant: bakeFireHydrantTexture(),
  };
}

// ---------------------------------------------------------------------------
// M3 Pre-Baked Soft Radial, Volumetric Light & Atmosphere Textures
// ---------------------------------------------------------------------------

function bakeLightRadialSoft(): Texture {
  const surface = createBakingCanvas(128, 128);
  if (!surface) return Texture.WHITE;
  const { canvas, ctx } = surface;

  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.14, 'rgba(255,255,255,0.72)');
  grad.addColorStop(0.34, 'rgba(255,255,255,0.34)');
  grad.addColorStop(0.62, 'rgba(255,255,255,0.10)');
  grad.addColorStop(0.84, 'rgba(255,255,255,0.025)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  return canvasToLinearTexture(canvas);
}

function bakeLightConeDown(): Texture {
  const surface = createBakingCanvas(96, 128);
  if (!surface) return Texture.WHITE;
  const { canvas, ctx } = surface;

  const img = ctx.createImageData(96, 128);
  const data = img.data;
  for (let py = 0; py < 128; py += 1) {
    const v = py / 127; // 0 at lamp apex -> 1 at ground
    const halfWidth = 4.5 + v * 42.0;
    const verticalFalloff = Math.pow(1 - v, 1.35) * smoothstep(Math.min(1, v * 14));
    for (let px = 0; px < 96; px += 1) {
      const dx = Math.abs(px - 47.5) / halfWidth;
      if (dx >= 1) continue;
      const radialFeather = Math.pow(1 - dx * dx, 1.7);
      const innerCore = Math.pow(Math.max(0, 1 - (dx * 1.9) * (dx * 1.9)), 2.2) * 0.36;
      const alpha = Math.min(1, verticalFalloff * (radialFeather * 0.72 + innerCore));
      const idx = (py * 96 + px) * 4;
      data[idx] = 255;
      data[idx + 1] = 248;
      data[idx + 2] = 230;
      data[idx + 3] = clampByte(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  return canvasToLinearTexture(canvas);
}

function bakeLightHeadlightBeam(): Texture {
  const surface = createBakingCanvas(192, 96);
  if (!surface) return Texture.WHITE;
  const { canvas, ctx } = surface;

  const img = ctx.createImageData(192, 96);
  const data = img.data;
  for (let px = 0; px < 192; px += 1) {
    const u = (px - 6) / 182;
    if (u < 0 || u > 1) continue;
    const halfWidth = 6.5 + u * 40.0;
    const longFade = Math.pow(1 - u, 1.48) * smoothstep(Math.min(1, u * 18));
    for (let py = 0; py < 96; py += 1) {
      const dy = Math.abs(py - 47.5) / halfWidth;
      if (dy >= 1) continue;
      // Outer soft cone + brighter inner halogen beam
      const outer = Math.pow(1 - dy * dy, 1.7) * 0.56;
      const inner = Math.pow(Math.max(0, 1 - (dy * 1.75) * (dy * 1.75)), 2.1) * 0.58;
      const alpha = Math.min(1, longFade * (outer + inner));
      const idx = (py * 192 + px) * 4;
      data[idx] = 255;
      data[idx + 1] = 252;
      data[idx + 2] = 238;
      data[idx + 3] = clampByte(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  return canvasToLinearTexture(canvas);
}

function bakeLightWindowSpill(): Texture {
  const surface = createBakingCanvas(128, 64);
  if (!surface) return Texture.WHITE;
  const { canvas, ctx } = surface;

  ctx.save();
  ctx.translate(64, 32);
  ctx.scale(1, 0.5);
  const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 58);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.88)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.48)');
  grad.addColorStop(0.62, 'rgba(255,255,255,0.16)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Subtle soft nested isometric pane highlight core
  for (const [rx, ry, a] of [
    [28, 14, 0.14],
    [20, 10, 0.11],
    [12, 6, 0.08],
  ] as const) {
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath();
    ctx.ellipse(64, 32, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvasToLinearTexture(canvas);
}

function bakeLightWetReflection(): Texture {
  const surface = createBakingCanvas(64, 128);
  if (!surface) return Texture.WHITE;
  const { canvas, ctx } = surface;

  const img = ctx.createImageData(64, 128);
  const data = img.data;
  for (let py = 0; py < 128; py += 1) {
    const v = py / 127;
    const vertEnv = smoothstep(Math.min(1, v * 10)) * Math.pow(1 - v, 1.35);
    const sigma = 6.5 + v * 9.5;
    // Horizontal wet asphalt ripple modulation
    const waveBand = 0.72 + 0.28 * Math.sin(py * 0.42 + v * 4.0);
    for (let px = 0; px < 64; px += 1) {
      const dx = (px - 31.5) / sigma;
      const horiz = Math.exp(-dx * dx);
      if (horiz < 0.01) continue;
      const n = fbm2d(px * 0.14, py * 0.26, 4099);
      const ripple = 0.65 + 0.35 * n;
      const alpha = Math.min(1, vertEnv * horiz * waveBand * ripple * 0.85);
      const idx = (py * 64 + px) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = clampByte(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  return canvasToLinearTexture(canvas);
}

function bakeVignetteRadial(): Texture {
  const surface = createBakingCanvas(256, 256);
  if (!surface) return Texture.WHITE;
  const { canvas, ctx } = surface;

  const grad = ctx.createRadialGradient(128, 128, 64, 128, 128, 178);
  grad.addColorStop(0.0, 'rgba(4,8,20,0.0)');
  grad.addColorStop(0.48, 'rgba(4,8,20,0.0)');
  grad.addColorStop(0.74, 'rgba(4,8,20,0.28)');
  grad.addColorStop(0.90, 'rgba(4,8,20,0.62)');
  grad.addColorStop(1.0, 'rgba(4,8,20,0.92)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  return canvasToLinearTexture(canvas);
}

function bakeCloudShadowSoft(): Texture {
  const surface = createBakingCanvas(256, 128);
  if (!surface) return Texture.WHITE;
  const { canvas, ctx } = surface;

  const img = ctx.createImageData(256, 128);
  const data = img.data;
  for (let py = 0; py < 128; py += 1) {
    const dy = (py - 63.5) / 60;
    for (let px = 0; px < 256; px += 1) {
      const dx = (px - 127.5) / 120;
      const r2 = dx * dx + dy * dy;
      if (r2 >= 1) continue;
      const env = smoothstep(1 - r2);
      const n = fbm2d((px / 256) * 3.4, (py / 128) * 2.2, 6101);
      const cloud = smoothstep(Math.max(0, Math.min(1, (n - 0.28) / 0.55)));
      const alpha = env * (0.35 + 0.65 * cloud) * 0.85;
      const idx = (py * 256 + px) * 4;
      data[idx] = 12;
      data[idx + 1] = 20;
      data[idx + 2] = 38;
      data[idx + 3] = clampByte(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  return canvasToLinearTexture(canvas);
}

function bakeMistBandSoft(): Texture {
  const surface = createBakingCanvas(256, 96);
  if (!surface) return Texture.WHITE;
  const { canvas, ctx } = surface;

  const img = ctx.createImageData(256, 96);
  const data = img.data;
  for (let py = 0; py < 96; py += 1) {
    const dy = (py - 47.5) / 46;
    const envY = smoothstep(Math.max(0, 1 - dy * dy));
    for (let px = 0; px < 256; px += 1) {
      const dx = (px - 127.5) / 125;
      const envX = smoothstep(Math.max(0, 1 - dx * dx));
      const n = fbm2d((px / 256) * 2.8, (py / 96) * 4.5, 7307);
      const alpha = envX * envY * (0.45 + 0.55 * n) * 0.82;
      const idx = (py * 256 + px) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = clampByte(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  return canvasToLinearTexture(canvas);
}

export function bakeLightingMaterialSet(): BakedLightingTextures {
  return {
    light_radial_soft: bakeLightRadialSoft(),
    light_cone_down: bakeLightConeDown(),
    light_headlight_beam: bakeLightHeadlightBeam(),
    light_window_spill: bakeLightWindowSpill(),
    light_wet_reflection: bakeLightWetReflection(),
    vignette_radial: bakeVignetteRadial(),
    cloud_shadow_soft: bakeCloudShadowSoft(),
    mist_band_soft: bakeMistBandSoft(),
  };
}

export function bakeProceduralMaterialAtlas(): ProceduralMaterialAtlas {
  return {
    ground: bakeGroundMaterialSet(),
    walls: bakeWallMaterialTextures(),
    rectWalls: bakeRectWallMaterialTextures(),
    flatRoofs: bakeFlatRoofTextures(),
    props: bakePropMaterialSet(),
    lighting: bakeLightingMaterialSet(),
  };
}
