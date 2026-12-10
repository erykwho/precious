import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import {
  CardinalFacing,
  GroundDecal,
  GroundDecalKind,
  ParkedVehicle,
  ParkedVehicleKind,
  StreetProp,
  StreetPropKind,
  WeatherKind,
} from '@precious/core';
import type { BakedPropMaterials } from '../assets/proceduralMaterials';
import { HALF_TILE_H, HALF_TILE_W, tileToWorld } from './isoMath';

function assertNever(value: never): never {
  throw new Error(`Unhandled streetscape variant: ${String(value)}`);
}

/**
 * Projects tile-local coordinates (u, v) in [-0.5, +0.5] and vertical elevation z (px up)
 * into world-space pixels aligned with the 2:1 isometric grid.
 */
export function isoLocal(
  cx: number,
  cy: number,
  u: number,
  v: number,
  z = 0,
): [number, number] {
  return [cx + (u - v) * HALF_TILE_W, cy + (u + v) * HALF_TILE_H - z];
}

function drawIsoQuad(
  g: Graphics,
  cx: number,
  cy: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  z = 0,
): Graphics {
  const p0 = isoLocal(cx, cy, u0, v0, z);
  const p1 = isoLocal(cx, cy, u1, v0, z);
  const p2 = isoLocal(cx, cy, u1, v1, z);
  const p3 = isoLocal(cx, cy, u0, v1, z);
  return g.poly([...p0, ...p1, ...p2, ...p3]);
}

export function drawIsoPrism(
  g: Graphics,
  cx: number,
  cy: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  z0: number,
  z1: number,
  topColor: number,
  leftColor: number,
  rightColor: number,
): void {
  drawIsoQuad(g, cx, cy, u0, v0, u1, v1, z1).fill(topColor);
  const sw0 = isoLocal(cx, cy, u0, v1, z1);
  const sw1 = isoLocal(cx, cy, u1, v1, z1);
  const sw2 = isoLocal(cx, cy, u1, v1, z0);
  const sw3 = isoLocal(cx, cy, u0, v1, z0);
  g.poly([...sw0, ...sw1, ...sw2, ...sw3]).fill(leftColor);

  const se0 = isoLocal(cx, cy, u1, v0, z1);
  const se1 = isoLocal(cx, cy, u1, v1, z1);
  const se2 = isoLocal(cx, cy, u1, v1, z0);
  const se3 = isoLocal(cx, cy, u1, v0, z0);
  g.poly([...se0, ...se1, ...se2, ...se3]).fill(rightColor);
}

export function shadeHex(color: number, factor: number): number {
  const r = Math.min(255, Math.max(0, Math.round(((color >> 16) & 0xff) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((color >> 8) & 0xff) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((color & 0xff) * factor)));
  return (r << 16) | (g << 8) | b;
}

function hash2(tx: number, ty: number, salt: number): number {
  let h = (tx * 374761393 + ty * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function isBaseDecal(kind: GroundDecalKind): boolean {
  return (
    kind === 'driveway' ||
    kind === 'stone_path' ||
    kind === 'park_path' ||
    kind === 'plaza_paving' ||
    kind === 'curb_lip'
  );
}

function drawDecal(g: Graphics, decal: GroundDecal): void {
  const { x: cx, y: cy } = tileToWorld(decal.tx, decal.ty);
  const rot = ((decal.rotation ?? 0) % 360 + 360) % 360;
  const variant = decal.variant ?? 0;

  switch (decal.kind) {
    case 'dashed_centerline': {
      const color = variant === 1 ? 0xe2e8f0 : 0xfacc15;
      if (rot === 90 || rot === 270) {
        // Vertical N-S road centerline
        drawIsoQuad(g, cx, cy, -0.04, -0.42, 0.04, -0.08).fill({ color, alpha: 0.78 });
        drawIsoQuad(g, cx, cy, -0.04, 0.08, 0.04, 0.42).fill({ color, alpha: 0.78 });
      } else {
        // Horizontal E-W road centerline
        drawIsoQuad(g, cx, cy, -0.42, -0.04, -0.08, 0.04).fill({ color, alpha: 0.78 });
        drawIsoQuad(g, cx, cy, 0.08, -0.04, 0.42, 0.04).fill({ color, alpha: 0.78 });
      }
      return;
    }

    case 'zebra_crosswalk': {
      const stripes = [-0.36, -0.14, 0.08, 0.30];
      if (rot === 90 || rot === 270) {
        for (const u of stripes) {
          drawIsoQuad(g, cx, cy, u, -0.41, u + 0.12, 0.41).fill({ color: 0xf8fafc, alpha: 0.82 });
        }
      } else {
        for (const v of stripes) {
          drawIsoQuad(g, cx, cy, -0.41, v, 0.41, v + 0.12).fill({ color: 0xf8fafc, alpha: 0.82 });
        }
      }
      return;
    }

    case 'stop_line': {
      if (rot === 90 || rot === 270) {
        drawIsoQuad(g, cx, cy, -0.45, 0.30, 0.45, 0.44).fill({ color: 0xf8fafc, alpha: 0.85 });
      } else {
        drawIsoQuad(g, cx, cy, 0.30, -0.45, 0.44, 0.45).fill({ color: 0xf8fafc, alpha: 0.85 });
      }
      return;
    }

    case 'curb_lip': {
      // Concrete bevel along edge adjacent to road + dark gutter shadow
      if (rot === 0) {
        // Road is North (v = -0.5)
        drawIsoQuad(g, cx, cy, -0.5, -0.5, 0.5, -0.39).fill({ color: 0x94a3b8, alpha: 0.85 });
        drawIsoQuad(g, cx, cy, -0.5, -0.5, 0.5, -0.46).fill({ color: 0x0f172a, alpha: 0.32 });
      } else if (rot === 90) {
        // Road is East (u = +0.5)
        drawIsoQuad(g, cx, cy, 0.39, -0.5, 0.5, 0.5).fill({ color: 0x94a3b8, alpha: 0.85 });
        drawIsoQuad(g, cx, cy, 0.46, -0.5, 0.5, 0.5).fill({ color: 0x0f172a, alpha: 0.35 });
      } else if (rot === 180) {
        // Road is South (v = +0.5)
        drawIsoQuad(g, cx, cy, -0.5, 0.39, 0.5, 0.5).fill({ color: 0x94a3b8, alpha: 0.85 });
        drawIsoQuad(g, cx, cy, -0.5, 0.46, 0.5, 0.5).fill({ color: 0x0f172a, alpha: 0.35 });
      } else {
        // Road is West (u = -0.5)
        drawIsoQuad(g, cx, cy, -0.5, -0.5, -0.39, 0.5).fill({ color: 0x94a3b8, alpha: 0.85 });
        drawIsoQuad(g, cx, cy, -0.5, -0.5, -0.46, 0.5).fill({ color: 0x0f172a, alpha: 0.32 });
      }
      return;
    }

    case 'parking_stall': {
      // Dark asphalt patch + crisp white U-shaped stall lines
      drawIsoQuad(g, cx, cy, -0.48, -0.48, 0.48, 0.48).fill({ color: 0x334155, alpha: 0.52 });
      const stroke = { color: 0xe2e8f0, width: 1.4, alpha: 0.78 };
      const nw = isoLocal(cx, cy, -0.44, -0.44);
      const ne = isoLocal(cx, cy, 0.44, -0.44);
      const se = isoLocal(cx, cy, 0.44, 0.44);
      const sw = isoLocal(cx, cy, -0.44, 0.44);
      if (rot === 180) {
        // Open South
        g.moveTo(sw[0], sw[1]).lineTo(nw[0], nw[1]).lineTo(ne[0], ne[1]).lineTo(se[0], se[1]).stroke(stroke);
      } else if (rot === 270) {
        // Open West
        g.moveTo(nw[0], nw[1]).lineTo(ne[0], ne[1]).lineTo(se[0], se[1]).lineTo(sw[0], sw[1]).stroke(stroke);
      } else {
        // Open North
        g.moveTo(nw[0], nw[1]).lineTo(sw[0], sw[1]).lineTo(se[0], se[1]).lineTo(ne[0], ne[1]).stroke(stroke);
      }
      return;
    }

    case 'driveway': {
      drawIsoQuad(g, cx, cy, -0.46, -0.46, 0.46, 0.46).fill({ color: 0x94a3b8, alpha: 0.62 });
      const m0 = isoLocal(cx, cy, -0.44, 0);
      const m1 = isoLocal(cx, cy, 0.44, 0);
      g.moveTo(m0[0], m0[1]).lineTo(m1[0], m1[1]).stroke({ color: 0x475569, width: 1, alpha: 0.35 });
      return;
    }

    case 'stone_path': {
      drawIsoQuad(g, cx, cy, -0.42, -0.42, 0.42, 0.42).fill({ color: 0xd6d3d1, alpha: 0.56 });
      const p1 = isoLocal(cx, cy, -0.18, -0.15);
      const p2 = isoLocal(cx, cy, 0.16, 0.05);
      const p3 = isoLocal(cx, cy, -0.05, 0.22);
      g.ellipse(p1[0], p1[1], 5, 2.5).fill({ color: 0xa8a29e, alpha: 0.7 });
      g.ellipse(p2[0], p2[1], 5.5, 2.6).fill({ color: 0xa8a29e, alpha: 0.65 });
      g.ellipse(p3[0], p3[1], 4.2, 2.1).fill({ color: 0x78716c, alpha: 0.55 });
      return;
    }

    case 'park_path': {
      drawIsoQuad(g, cx, cy, -0.46, -0.46, 0.46, 0.46).fill({ color: 0xd6cfc2, alpha: 0.66 });
      drawIsoQuad(g, cx, cy, -0.36, -0.36, 0.36, 0.36).fill({ color: 0xe7e0d3, alpha: 0.45 });
      return;
    }

    case 'plaza_paving': {
      drawIsoQuad(g, cx, cy, -0.48, -0.48, 0.48, 0.48).fill({ color: 0xcbd5e1, alpha: 0.72 });
      const a0 = isoLocal(cx, cy, -0.48, 0);
      const a1 = isoLocal(cx, cy, 0.48, 0);
      const b0 = isoLocal(cx, cy, 0, -0.48);
      const b1 = isoLocal(cx, cy, 0, 0.48);
      g.moveTo(a0[0], a0[1])
        .lineTo(a1[0], a1[1])
        .moveTo(b0[0], b0[1])
        .lineTo(b1[0], b1[1])
        .stroke({ color: 0x64748b, width: 1, alpha: 0.35 });
      return;
    }

    case 'manhole': {
      g.ellipse(cx, cy, 6.8, 3.4).fill(0x334155);
      g.ellipse(cx, cy, 5.2, 2.6).fill(0x475569);
      g.ellipse(cx, cy, 6.8, 3.4).stroke({ color: 0x1e293b, width: 1, alpha: 0.8 });
      g.moveTo(cx - 3.5, cy).lineTo(cx + 3.5, cy).stroke({ color: 0x1e293b, width: 0.9, alpha: 0.7 });
      g.moveTo(cx, cy - 1.8).lineTo(cx, cy + 1.8).stroke({ color: 0x1e293b, width: 0.9, alpha: 0.7 });
      return;
    }

    case 'storm_drain': {
      const u = rot === 90 ? 0.32 : rot === 270 ? -0.32 : 0;
      const v = rot === 180 ? 0.32 : rot === 0 ? -0.32 : 0;
      const c = isoLocal(cx, cy, u, v);
      drawIsoQuad(g, c[0], c[1], -0.14, -0.1, 0.14, 0.1).fill(0x0f172a);
      for (const offset of [-0.07, 0, 0.07]) {
        const s0 = isoLocal(c[0], c[1], offset, -0.09);
        const s1 = isoLocal(c[0], c[1], offset, 0.09);
        g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0x64748b, width: 1.1, alpha: 0.9 });
      }
      return;
    }

    case 'asphalt_crack': {
      const s = variant % 2 === 0 ? 1 : -1;
      g.moveTo(cx - 8 * s, cy - 2)
        .lineTo(cx - 2 * s, cy + 1)
        .lineTo(cx + 3 * s, cy - 1.5)
        .lineTo(cx + 9 * s, cy + 2.5)
        .stroke({ color: 0x0f172a, width: 1.1, alpha: 0.55 });
      g.moveTo(cx - 2 * s, cy + 1)
        .lineTo(cx - 4 * s, cy + 4)
        .stroke({ color: 0x0f172a, width: 0.9, alpha: 0.45 });
      return;
    }

    case 'puddle': {
      // Grounded wet-asphalt darkened rim + static base water body (animated shimmer overlays in waterDecalLayer)
      g.ellipse(cx - 1.5, cy + 1, 11.2, 5.4).fill({ color: 0x0f172a, alpha: 0.18 });
      g.ellipse(cx + 4, cy - 0.8, 7.2, 3.5).fill({ color: 0x0f172a, alpha: 0.15 });
      g.ellipse(cx - 2, cy + 1, 9.4, 4.4).fill({ color: 0x0369a1, alpha: 0.22 });
      g.ellipse(cx + 4, cy - 1, 6.0, 2.9).fill({ color: 0x0284c7, alpha: 0.20 });
      return;
    }

    case 'fallen_leaves': {
      const leafColors = [0xd97706, 0xb45309, 0xf59e0b, 0x65a30d];
      const h = hash2(decal.tx, decal.ty, 71);
      for (let i = 0; i < 6; i += 1) {
        const angle = ((h + i * 97) % 360) * (Math.PI / 180);
        const dist = 3 + ((h >>> (i * 3)) % 11);
        const lx = cx + Math.cos(angle) * dist * 1.25;
        const ly = cy + Math.sin(angle) * dist * 0.6;
        g.ellipse(lx, ly, 2.2, 1.2).fill({ color: leafColors[i % leafColors.length]!, alpha: 0.78 });
      }
      return;
    }

    case 'grass_tuft': {
      const h = hash2(decal.tx, decal.ty, 37);
      const ox = ((h % 11) - 5) * 1.4;
      const oy = (((h >>> 4) % 7) - 3) * 1.1;
      g.moveTo(cx + ox, cy + oy)
        .lineTo(cx + ox - 3, cy + oy - 4.5)
        .moveTo(cx + ox, cy + oy)
        .lineTo(cx + ox + 0.5, cy + oy - 5.5)
        .moveTo(cx + ox, cy + oy)
        .lineTo(cx + ox + 3.5, cy + oy - 4)
        .stroke({ color: 0x15803d, width: 1.3, alpha: 0.85 });
      g.moveTo(cx + ox + 1, cy + oy)
        .lineTo(cx + ox + 2.2, cy + oy - 4.5)
        .stroke({ color: 0x22c55e, width: 1.0, alpha: 0.8 });
      return;
    }

    case 'utility_box': {
      drawIsoQuad(g, cx, cy, -0.22, -0.22, 0.22, 0.22).fill({ color: 0x64748b, alpha: 0.85 });
      drawIsoQuad(g, cx, cy, -0.15, -0.15, 0.15, 0.15).fill({ color: 0x475569, alpha: 0.9 });
      drawIsoQuad(g, cx, cy, -0.15, -0.15, 0.15, 0.15).stroke({ color: 0x1e293b, width: 0.9, alpha: 0.7 });
      return;
    }

    case 'litter': {
      const h = hash2(decal.tx, decal.ty, 113);
      const specks = [0xe2e8f0, 0xfde68a, 0x94a3b8];
      for (let i = 0; i < 3; i += 1) {
        const dx = (((h >>> (i * 5)) % 15) - 7) * 1.3;
        const dy = (((h >>> (i * 5 + 3)) % 9) - 4) * 0.9;
        g.rect(cx + dx, cy + dy, 2.6, 1.5).fill({ color: specks[i]!, alpha: 0.68 });
      }
      return;
    }
  }
  assertNever(decal.kind);
}

/**
 * Bakes all static ground decals for a chunk into ONE PixiJS Graphics object
 * (zero per-frame allocations for 60fps mobile performance).
 */
export function bakeChunkDecals(decals: ReadonlyArray<GroundDecal>): Graphics {
  const g = new Graphics();
  // Sub-pass 1: base paving & curbs
  for (const d of decals) {
    if (isBaseDecal(d.kind)) {
      drawDecal(g, d);
    }
  }
  // Sub-pass 2: painted road markings & micro-details
  for (const d of decals) {
    if (!isBaseDecal(d.kind)) {
      drawDecal(g, d);
    }
  }
  return g;
}

function getStreetPropZIndex(prop: StreetProp): number {
  const base = (prop.tx + prop.ty) * 10;
  if (prop.kind === 'pond') {
    return base + 0.5;
  }
  if (
    prop.kind === 'wood_fence' ||
    prop.kind === 'iron_fence' ||
    prop.kind === 'brick_wall' ||
    prop.kind === 'hedge'
  ) {
    return prop.facing === 'N' || prop.facing === 'W' ? base - 1.5 : base + 7.5;
  }
  if (
    prop.kind === 'streetlamp' ||
    prop.kind === 'power_pole' ||
    prop.kind === 'bus_stop' ||
    prop.kind === 'lantern_post' ||
    prop.kind === 'fountain' ||
    prop.kind === 'gazebo' ||
    prop.kind === 'park_tree' ||
    prop.kind === 'pine_tree' ||
    prop.kind === 'flowering_tree' ||
    prop.kind === 'welcome_sign' ||
    prop.kind === 'street_sign' ||
    prop.kind === 'notice_board' ||
    prop.kind === 'fuel_pump' ||
    prop.kind === 'vending_machine' ||
    prop.kind === 'atm'
  ) {
    return base + 5.2;
  }
  return base + 4.5;
}

function drawFenceBounds(facing: CardinalFacing): { u0: number; v0: number; u1: number; v1: number } {
  if (facing === 'N') {
    return { u0: -0.48, v0: -0.48, u1: 0.48, v1: -0.36 };
  }
  if (facing === 'S') {
    return { u0: -0.48, v0: 0.36, u1: 0.48, v1: 0.48 };
  }
  if (facing === 'W') {
    return { u0: -0.48, v0: -0.48, u1: -0.36, v1: 0.48 };
  }
  return { u0: 0.36, v0: -0.48, u1: 0.48, v1: 0.48 };
}

export interface WaterPalette {
  waterTint: number;
  shimmerColor: number;
  foamColor: number;
  reflectionAlpha: number;
}

export interface AnimatedWaterProp {
  kind: 'pond' | 'fountain';
  x: number;
  y: number;
  phase: number;
  overlay: Graphics;
}

function lerpHexColor(a: number, b: number, t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * clamped);
  const g = Math.round(ag + (bg - ag) * clamped);
  const bl = Math.round(ab + (bb - ab) * clamped);
  return (r << 16) | (g << 8) | bl;
}

export function computeWaterPalette(
  nightFactor: number,
  goldenFactor: number,
  goldenColor: number,
  weatherKind: WeatherKind,
): WaterPalette {
  let waterTint = 0x38bdf8;
  let shimmerColor = 0xe0f2fe;
  let foamColor = 0xf0f9ff;
  let reflectionAlpha = 0.42;

  if (weatherKind === 'overcast' || weatherKind === 'rain' || weatherKind === 'storm') {
    const wetBlend = weatherKind === 'overcast' ? 0.55 : 0.78;
    waterTint = lerpHexColor(waterTint, 0x64748b, wetBlend);
    shimmerColor = lerpHexColor(shimmerColor, 0xcbd5e1, wetBlend);
    reflectionAlpha = weatherKind === 'storm' ? 0.30 : 0.34;
  }

  if (goldenFactor > 0.01) {
    waterTint = lerpHexColor(waterTint, goldenColor, goldenFactor * 0.65);
    shimmerColor = lerpHexColor(shimmerColor, 0xfef3c7, goldenFactor * 0.72);
    foamColor = lerpHexColor(foamColor, 0xffedd5, goldenFactor * 0.5);
  }

  if (nightFactor > 0.01) {
    waterTint = lerpHexColor(waterTint, 0x1e3a8a, nightFactor * 0.82);
    shimmerColor = lerpHexColor(shimmerColor, 0x93c5fd, nightFactor * 0.72);
    foamColor = lerpHexColor(foamColor, 0xbfdbfe, nightFactor * 0.55);
    reflectionAlpha = reflectionAlpha * (1 - nightFactor * 0.38);
  }

  return { waterTint, shimmerColor, foamColor, reflectionAlpha };
}

export function renderAnimatedWaterPropOverlay(
  prop: AnimatedWaterProp,
  waterTime: number,
  palette: WaterPalette,
  weatherKind: WeatherKind,
): void {
  const g = prop.overlay;
  g.clear();
  const t = waterTime + prop.phase;
  const isRaining = weatherKind === 'rain' || weatherKind === 'storm';

  if (prop.kind === 'pond') {
    // Sky-reflection sheen drifting gently across pond
    const driftX = Math.sin(t * 0.85) * 2.2;
    const driftY = Math.cos(t * 0.65) * 0.8;
    g.ellipse(-3 + driftX, -2 + driftY, 13, 5.4).fill({
      color: palette.waterTint,
      alpha: palette.reflectionAlpha * 0.72,
    });

    // 3 drifting translucent caustic shimmer arcs
    for (let i = 0; i < 3; i += 1) {
      const caustPhase = t * 1.1 + i * 2.1;
      const sx = -11 + i * 9 + Math.sin(caustPhase) * 2.8;
      const sy = -3 + (i % 2) * 3.2 + Math.cos(caustPhase * 0.8) * 1.1;
      const alpha = (0.20 + 0.16 * Math.sin(caustPhase * 1.4)) * (palette.reflectionAlpha / 0.42);
      g.moveTo(sx - 3.8, sy)
        .quadraticCurveTo(sx, sy - 1.3, sx + 3.8, sy)
        .stroke({ color: palette.shimmerColor, width: 1.1, alpha: Math.max(0.05, alpha) });
    }

    // Subtle expanding ripple ring
    const rip = (t * 0.35) % 1;
    g.ellipse(2, -1, 3 + rip * 11, 1.4 + rip * 5.2).stroke({
      color: palette.foamColor,
      width: 0.9,
      alpha: (1 - rip) * 0.28,
    });

    if (isRaining) {
      for (let r = 0; r < 2; r += 1) {
        const rp = (t * 1.4 + r * 0.5) % 1;
        const rx = r === 0 ? -7 : 8;
        const ry = r === 0 ? 1.5 : -2.5;
        g.ellipse(rx, ry, 1.5 + rp * 5.5, 0.7 + rp * 2.6).stroke({
          color: palette.foamColor,
          width: 0.85,
          alpha: (1 - rp) * 0.42,
        });
      }
    }
    return;
  }

  // 'fountain': shimmering basin reflection + concentric jet landing ripples + pulsing water arcs
  const pulse = 0.82 + 0.18 * Math.sin(t * 4.5);
  g.ellipse(0, -3.2, 13.5, 6.2).fill({
    color: palette.waterTint,
    alpha: palette.reflectionAlpha * 0.75,
  });

  // Concentric expanding ripples around jet landing points (-10, -5) and (+10, -5)
  for (const side of [-1, 1] as const) {
    const lx = side * 10;
    const ly = -5;
    for (let k = 0; k < 2; k += 1) {
      const rp = (t * 1.25 + k * 0.5 + (side > 0 ? 0.25 : 0)) % 1;
      g.ellipse(lx, ly, 1.4 + rp * 5.2, 0.7 + rp * 2.4).stroke({
        color: palette.foamColor,
        width: 0.9,
        alpha: (1 - rp) * 0.58,
      });
    }
  }

  // Animated water jet arcs from top spout (0, -24)
  const apexY = -24.5 - Math.sin(t * 5.2) * 0.9;
  g.moveTo(0, apexY)
    .quadraticCurveTo(-7, apexY + 1.2, -10, -5)
    .moveTo(0, apexY)
    .quadraticCurveTo(7, apexY + 1.2, 10, -5)
    .stroke({ color: palette.shimmerColor, width: 1.6, alpha: 0.82 * pulse });

  // Sparkling crown foam & droplet highlights
  g.circle(0, apexY, 2.3 * pulse).fill({ color: palette.foamColor, alpha: 0.92 });
  g.circle(-10, -5, 1.6 * pulse).fill({ color: palette.foamColor, alpha: 0.72 });
  g.circle(10, -5, 1.6 * pulse).fill({ color: palette.foamColor, alpha: 0.72 });
}

export function drawAnimatedPuddleOverlay(
  g: Graphics,
  x: number,
  y: number,
  phase: number,
  variant: number,
  waterTime: number,
  palette: WaterPalette,
  weatherKind: WeatherKind,
  alphaScale = 1,
  radiusScale = 1,
): void {
  if (alphaScale <= 0.01) {
    return;
  }
  const t = waterTime + phase;
  const shift = Math.sin(t * 1.15) * 1.2 * radiusScale;
  const shimmerAlpha =
    (0.24 + 0.14 * Math.sin(t * 1.8 + variant)) * (palette.reflectionAlpha / 0.42) * alphaScale;

  // Sky-tinted reflection crescent
  g.ellipse(x - 2 * radiusScale + shift * 0.4, y + 0.6, 8.2 * radiusScale, 3.6 * radiusScale).fill({
    color: palette.waterTint,
    alpha: palette.reflectionAlpha * 0.52 * alphaScale,
  });
  g.ellipse(x - 3.2 * radiusScale + shift, y - 0.1, 4.2 * radiusScale, 1.5 * radiusScale).fill({
    color: palette.shimmerColor,
    alpha: Math.max(0.02, shimmerAlpha),
  });

  if (weatherKind === 'rain' || weatherKind === 'storm') {
    const rp = (t * 1.65) % 1;
    g.ellipse(
      x + (variant % 2 === 0 ? -1.5 : 2.5) * radiusScale,
      y + 0.5,
      (1.4 + rp * 5.6) * radiusScale,
      (0.7 + rp * 2.6) * radiusScale,
    ).stroke({
      color: palette.foamColor,
      width: 0.85,
      alpha: (1 - rp) * 0.46 * alphaScale,
    });
  }
}

/**
 * Builds a Y-sorted isometric PixiJS visual for any StreetPropKind.
 * Uses pre-baked 2x HiDPI canvas sprites for foliage & high-frequency street props when provided.
 */
export function createStreetPropVisual(
  prop: StreetProp,
  propMaterials?: BakedPropMaterials,
  outWaterProps?: AnimatedWaterProp[],
): Graphics | Container | Sprite {
  const pos = tileToWorld(prop.tx, prop.ty);
  const zIndex = getStreetPropZIndex(prop);

  // Pre-baked 2x HiDPI textured sprites for trees & high-frequency street props
  if (propMaterials) {
    let bakedTex: import('pixi.js').Texture | null = null;
    const anchorX = 0.5;
    let anchorY = 0.5;

    if (prop.kind === 'park_tree') {
      bakedTex = propMaterials.park_tree[hash2(prop.tx, prop.ty, 19) & 1]!;
      anchorY = 58 / 72;
    } else if (prop.kind === 'pine_tree') {
      bakedTex = propMaterials.pine_tree[hash2(prop.tx, prop.ty, 23) & 1]!;
      anchorY = 60 / 72;
    } else if (prop.kind === 'flowering_tree') {
      bakedTex = propMaterials.flowering_tree[hash2(prop.tx, prop.ty, 29) & 1]!;
      anchorY = 58 / 72;
    } else if (prop.kind === 'streetlamp') {
      const armDir = prop.facing === 'W' || prop.facing === 'S' ? 'left' : 'right';
      bakedTex = propMaterials.streetlamp[armDir];
      anchorY = 56 / 64;
    } else if (prop.kind === 'bench') {
      const alongU = prop.facing === 'N' || prop.facing === 'S';
      bakedTex = alongU ? propMaterials.bench.u : propMaterials.bench.v;
      anchorY = 24 / 36;
    } else if (prop.kind === 'bus_stop') {
      bakedTex = propMaterials.bus_stop;
      anchorY = 50 / 68;
    } else if (prop.kind === 'dumpster') {
      bakedTex = propMaterials.dumpster;
      anchorY = 30 / 42;
    } else if (prop.kind === 'fire_hydrant') {
      bakedTex = propMaterials.fire_hydrant;
      anchorY = 18 / 24;
    }

    if (bakedTex) {
      const sprite = new Sprite(bakedTex);
      sprite.anchor.set(anchorX, anchorY);
      sprite.scale.set(0.5);
      sprite.position.set(pos.x, pos.y);
      sprite.zIndex = zIndex;
      return sprite;
    }
  }

  // Animated water props: pond & fountain
  if (prop.kind === 'pond') {
    const container = new Container();
    container.position.set(pos.x, pos.y);
    container.zIndex = zIndex;

    const baseG = new Graphics();
    // Shoreline pebble/stone bank
    baseG.ellipse(0, 0.5, 27.5, 13.8).fill(0x57534e);
    baseG.ellipse(0, 0, 26, 13).fill(0x78716c);
    for (let i = 0; i < 14; i += 1) {
      const h = hash2(prop.tx, prop.ty, 131 + i);
      const ang = (i / 14) * Math.PI * 2 + ((h & 15) / 16) * 0.25;
      const px = Math.cos(ang) * 24.5;
      const py = Math.sin(ang) * 12.2;
      const pr = 2.0 + ((h >>> 4) & 3) * 0.55;
      baseG.ellipse(px, py, pr * 1.25, pr * 0.72).fill((h & 1) === 0 ? 0xa8a29e : 0x64748b);
    }
    // Shallow turquoise rim + soft shoreline foam ring + deep basin
    baseG.ellipse(0, -0.4, 23.2, 11.4).fill(0x0ea5e9);
    baseG.ellipse(0, -0.4, 22.4, 10.9).stroke({ color: 0xe0f2fe, width: 1.2, alpha: 0.45 });
    baseG.ellipse(0, -0.6, 20.5, 9.8).fill(0x0369a1);
    baseG.ellipse(-1.5, -1, 15.5, 7.2).fill(0x075985);

    const waterOverlay = new Graphics();
    const waterDescriptor: AnimatedWaterProp = {
      kind: 'pond',
      x: pos.x,
      y: pos.y,
      phase: (hash2(prop.tx, prop.ty, 311) % 628) / 100,
      overlay: waterOverlay,
    };
    renderAnimatedWaterPropOverlay(
      waterDescriptor,
      0,
      computeWaterPalette(0, 0, 0xf97316, 'clear'),
      'clear',
    );
    if (outWaterProps) {
      outWaterProps.push(waterDescriptor);
    }

    const topG = new Graphics();
    // Lily pads + lotus flower above animated ripples
    topG.ellipse(7.5, 2.5, 3.8, 1.9).fill({ color: 0x020617, alpha: 0.2 });
    topG.ellipse(7, 2, 3.6, 1.8).fill(0x22c55e).stroke({ color: 0x15803d, width: 0.6 });
    topG.ellipse(-9, 3, 3.1, 1.6).fill(0x16a34a).stroke({ color: 0x14532d, width: 0.6 });
    topG.circle(7.5, 1.4, 1.4).fill(0xf9a8d4);
    topG.circle(7.5, 1.4, 0.6).fill(0xfef08a);

    container.addChild(baseG, waterOverlay, topG);
    return container;
  }

  if (prop.kind === 'fountain') {
    const container = new Container();
    container.position.set(pos.x, pos.y);
    container.zIndex = zIndex;

    const baseG = new Graphics();
    baseG.ellipse(0, 2.2, 22.5, 11.2).fill({ color: 0x020617, alpha: 0.30 });
    baseG.ellipse(0, 0, 21, 10.5).fill(0x94a3b8);
    baseG.ellipse(0, -2, 19.5, 9.5).fill(0xcbd5e1).stroke({ color: 0xe2e8f0, width: 0.9 });
    baseG.ellipse(0, -2.5, 16.2, 7.7).fill(0x0369a1);
    baseG.ellipse(0, -2.5, 15.8, 7.4).stroke({ color: 0xe0f2fe, width: 0.8, alpha: 0.35 });
    // Central stone pedestal & upper bowl
    baseG.rect(-3.6, -18, 7.2, 15).fill(0x94a3b8);
    baseG.rect(-3.6, -18, 2.4, 15).fill(0xcbd5e1);
    baseG.ellipse(0, -17, 9.2, 4.3).fill(0xcbd5e1).stroke({ color: 0x94a3b8, width: 0.8 });
    baseG.ellipse(0, -18, 6.6, 3.0).fill(0x0ea5e9);

    const waterOverlay = new Graphics();
    const waterDescriptor: AnimatedWaterProp = {
      kind: 'fountain',
      x: pos.x,
      y: pos.y,
      phase: (hash2(prop.tx, prop.ty, 353) % 628) / 100,
      overlay: waterOverlay,
    };
    renderAnimatedWaterPropOverlay(
      waterDescriptor,
      0,
      computeWaterPalette(0, 0, 0xf97316, 'clear'),
      'clear',
    );
    if (outWaterProps) {
      outWaterProps.push(waterDescriptor);
    }

    container.addChild(baseG, waterOverlay);
    return container;
  }

  if (prop.kind === 'welcome_sign') {
    const container = new Container();
    container.position.set(pos.x, pos.y);
    container.zIndex = getStreetPropZIndex(prop);

    const sg = new Graphics();
    const targetCity =
      typeof prop.metadata?.cityId === 'string' ? prop.metadata.cityId : prop.cityId;
    const headerColor =
      targetCity === 'porto_sol'
        ? 0x0284c7
        : targetCity === 'serra_verde'
          ? 0x92400e
          : 0x15803d;
    const borderColor =
      targetCity === 'porto_sol'
        ? 0x7dd3fc
        : targetCity === 'serra_verde'
          ? 0xfcd34d
          : 0x86efac;

    // Ground shadow & twin masonry/timber pillars
    sg.ellipse(0, 2, 22, 7.5).fill({ color: 0x020617, alpha: 0.3 });
    drawIsoPrism(sg, -17, 0, -0.1, -0.1, 0.1, 0.1, 0, 28, 0xd6d3d1, 0xa8a29e, 0x78716c);
    drawIsoPrism(sg, 17, 0, -0.1, -0.1, 0.1, 0.1, 0, 28, 0xd6d3d1, 0xa8a29e, 0x78716c);
    // Small flowerbed bases
    sg.ellipse(-17, 1, 5.5, 2.5).fill(0x166534);
    sg.circle(-18, -0.5, 1.5).fill(0xf43f5e);
    sg.ellipse(17, 1, 5.5, 2.5).fill(0x166534);
    sg.circle(18, -0.5, 1.5).fill(0xfbbf24);

    // Horizontal monument signboard + decorative gable cap
    sg.roundRect(-25, -36, 50, 19, 3)
      .fill(headerColor)
      .stroke({ color: borderColor, width: 1.5 });
    sg.poly([0, -42, 27, -35, -27, -35]).fill(shadeHex(headerColor, 0.72));

    const cityDisplay =
      targetCity === 'porto_sol'
        ? 'PORTO SOL'
        : targetCity === 'serra_verde'
          ? 'SERRA VERDE'
          : 'VILA AURORA';

    const subText = new Text({
      text: 'BEM-VINDO A',
      style: new TextStyle({
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: 5.5,
        fontWeight: '700',
        fill: '#fef3c7',
      }),
    });
    subText.anchor.set(0.5, 0.5);
    subText.position.set(0, -31);

    const titleText = new Text({
      text: cityDisplay,
      style: new TextStyle({
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: 7.5,
        fontWeight: '800',
        fill: '#ffffff',
      }),
    });
    titleText.anchor.set(0.5, 0.5);
    titleText.position.set(0, -22.5);

    container.addChild(sg, subText, titleText);
    return container;
  }

  const g = new Graphics();
  g.position.set(pos.x, pos.y);
  g.zIndex = getStreetPropZIndex(prop);

  const kind: Exclude<StreetPropKind, 'welcome_sign' | 'pond' | 'fountain'> = prop.kind;
  switch (kind) {
    case 'streetlamp': {
      g.ellipse(0, 1, 7, 3.2).fill({ color: 0x020617, alpha: 0.3 });
      g.ellipse(0, 0, 3.5, 1.8).fill(0x1e293b);
      g.rect(-1.4, -44, 2.8, 44).fill(0x334155);
      const armDir = prop.facing === 'W' || prop.facing === 'S' ? -1 : 1;
      g.moveTo(0, -43)
        .lineTo(armDir * 8, -46)
        .stroke({ color: 0x334155, width: 2.2 });
      g.circle(armDir * 9, -45, 5.5).fill({ color: 0xfef08a, alpha: 0.24 });
      g.rect(armDir * 9 - 2.5, -46.5, 5, 3).fill(0xfde68a);
      return g;
    }

    case 'lantern_post': {
      g.ellipse(0, 1, 6, 2.8).fill({ color: 0x020617, alpha: 0.28 });
      g.rect(-1.3, -32, 2.6, 32).fill(0x292524);
      g.circle(0, -34, 6).fill({ color: 0xfef3c7, alpha: 0.25 });
      g.poly([0, -39, 3.5, -35, 2.5, -31, -2.5, -31, -3.5, -35]).fill(0xfef3c7);
      g.poly([0, -40, 4.2, -36, -4.2, -36]).fill(0x1c1917);
      return g;
    }

    case 'fire_hydrant': {
      g.ellipse(0, 1, 4.5, 2.2).fill({ color: 0x020617, alpha: 0.28 });
      g.rect(-3, -10, 6, 10).fill(0xdc2626);
      g.rect(-1.5, -10, 2, 10).fill(0xef4444);
      g.circle(0, -10, 3.2).fill(0xb91c1c);
      g.rect(-4.6, -8, 9.2, 2.4).fill(0x991b1b);
      g.ellipse(0, 0, 4, 1.8).fill(0x7f1d1d);
      return g;
    }

    case 'mailbox': {
      g.ellipse(0, 1, 4.5, 2).fill({ color: 0x020617, alpha: 0.26 });
      g.rect(-1.2, -15, 2.4, 15).fill(0x78350f);
      g.roundRect(-4.5, -20, 9, 6, 2).fill(0x1d4ed8);
      g.rect(-3.5, -19, 7, 1.5).fill(0x60a5fa);
      g.rect(4.2, -19, 1.6, 4).fill(0xef4444);
      return g;
    }

    case 'trash_bin': {
      g.ellipse(0, 1, 5.5, 2.6).fill({ color: 0x020617, alpha: 0.28 });
      drawIsoPrism(g, 0, 0, -0.16, -0.16, 0.16, 0.16, 0, 13, 0x475569, 0x334155, 0x1e293b);
      drawIsoQuad(g, 0, 0, -0.11, -0.11, 0.11, 0.11, 13.2).fill(0x0f172a);
      return g;
    }

    case 'dumpster': {
      g.ellipse(0, 2, 16, 7.5).fill({ color: 0x020617, alpha: 0.34 });
      drawIsoPrism(g, 0, 0, -0.36, -0.24, 0.36, 0.24, 0, 15, 0x1e293b, 0x166534, 0x14532d);
      drawIsoQuad(g, 0, 0, -0.33, -0.21, 0.33, 0.21, 15.5).fill(0x0f172a);
      return g;
    }

    case 'bench': {
      g.ellipse(0, 1.5, 11, 4.8).fill({ color: 0x020617, alpha: 0.26 });
      const alongU = prop.facing === 'N' || prop.facing === 'S';
      if (alongU) {
        drawIsoPrism(g, 0, 0, -0.34, -0.12, 0.34, 0.12, 3, 6.5, 0xb45309, 0x92400e, 0x78350f);
        drawIsoPrism(g, 0, 0, -0.34, -0.14, 0.34, -0.06, 6.5, 12.5, 0xb45309, 0x92400e, 0x78350f);
      } else {
        drawIsoPrism(g, 0, 0, -0.12, -0.34, 0.12, 0.34, 3, 6.5, 0xb45309, 0x92400e, 0x78350f);
        drawIsoPrism(g, 0, 0, -0.14, -0.34, -0.06, 0.34, 6.5, 12.5, 0xb45309, 0x92400e, 0x78350f);
      }
      return g;
    }

    case 'bus_stop': {
      g.ellipse(0, 2, 18, 9).fill({ color: 0x020617, alpha: 0.3 });
      // Concrete base pad
      drawIsoQuad(g, 0, 0, -0.44, -0.38, 0.44, 0.38, 0).fill(0x94a3b8);
      // Steel frame posts
      for (const [u, v] of [
        [-0.38, -0.3],
        [0.38, -0.3],
        [-0.38, 0.28],
        [0.38, 0.28],
      ] as const) {
        const b = isoLocal(0, 0, u, v, 0);
        const t = isoLocal(0, 0, u, v, 26);
        g.moveTo(b[0], b[1]).lineTo(t[0], t[1]).stroke({ color: 0x334155, width: 2 });
      }
      // Glass rear panel
      const g0 = isoLocal(0, 0, -0.38, -0.3, 3);
      const g1 = isoLocal(0, 0, 0.38, -0.3, 3);
      const g2 = isoLocal(0, 0, 0.38, -0.3, 24);
      const g3 = isoLocal(0, 0, -0.38, -0.3, 24);
      g.poly([...g0, ...g1, ...g2, ...g3]).fill({ color: 0x93c5fd, alpha: 0.45 });
      // Bench inside shelter
      drawIsoPrism(g, 0, 0, -0.26, -0.18, 0.26, 0.02, 2, 6, 0xb45309, 0x92400e, 0x78350f);
      // Blue canopy roof
      drawIsoPrism(g, 0, 0, -0.44, -0.36, 0.44, 0.36, 25, 29, 0x3b82f6, 0x1d4ed8, 0x1e40af);
      // Bus sign pole
      const sp = isoLocal(0, 0, 0.42, 0.32, 0);
      g.rect(sp[0] - 1, sp[1] - 32, 2, 32).fill(0x475569);
      g.roundRect(sp[0] - 4, sp[1] - 35, 8, 7, 1.5).fill(0x2563eb);
      return g;
    }

    case 'traffic_sign': {
      g.ellipse(0, 1, 3.5, 1.6).fill({ color: 0x020617, alpha: 0.25 });
      g.rect(-0.9, -25, 1.8, 25).fill(0x94a3b8);
      const isStop = prop.metadata?.signType !== 'warning';
      if (isStop) {
        g.poly([
          -2.4, -31, 2.4, -31, 5, -28.4, 5, -23.6, 2.4, -21, -2.4, -21, -5, -23.6, -5, -28.4,
        ])
          .fill(0xdc2626)
          .stroke({ color: 0xf8fafc, width: 1 });
      } else {
        g.poly([0, -32, 5.2, -26.5, 0, -21, -5.2, -26.5])
          .fill(0xfacc15)
          .stroke({ color: 0x1e293b, width: 1 });
      }
      return g;
    }

    case 'power_pole': {
      g.ellipse(0, 1, 6.5, 3).fill({ color: 0x020617, alpha: 0.3 });
      g.rect(-2, -52, 4, 52).fill(0x78350f);
      g.rect(-1.2, -52, 1.4, 52).fill(0x92400e);
      // Crossarm & ceramic insulators
      g.rect(-12, -46, 24, 2.6).fill(0x57534e);
      for (const ix of [-10, 0, 10]) {
        g.circle(ix, -47.5, 1.7).fill(0xe2e8f0);
      }
      // Small transformer drum
      g.roundRect(2, -41, 5.5, 8, 1.5).fill(0x475569);
      return g;
    }

    case 'planter': {
      g.ellipse(0, 1.5, 11, 5).fill({ color: 0x020617, alpha: 0.25 });
      drawIsoPrism(g, 0, 0, -0.26, -0.26, 0.26, 0.26, 0, 8, 0x78350f, 0x94a3b8, 0x64748b);
      g.circle(-3, -10, 5.5).fill(0x166534);
      g.circle(3, -10.5, 5).fill(0x15803d);
      g.circle(0, -13, 5.2).fill(0x22c55e);
      g.circle(-2.5, -13, 1.7).fill(0xf43f5e);
      g.circle(2.8, -12, 1.7).fill(0xfbbf24);
      return g;
    }

    case 'bike_rack': {
      g.ellipse(0, 1, 11, 4.5).fill({ color: 0x020617, alpha: 0.24 });
      const b0 = isoLocal(0, 0, -0.34, 0);
      const b1 = isoLocal(0, 0, 0.34, 0);
      g.moveTo(b0[0], b0[1]).lineTo(b1[0], b1[1]).stroke({ color: 0x334155, width: 2 });
      for (const u of [-0.22, 0, 0.22]) {
        const p = isoLocal(0, 0, u, 0);
        g.moveTo(p[0] - 2.5, p[1])
          .lineTo(p[0] - 2.5, p[1] - 7.5)
          .lineTo(p[0] + 2.5, p[1] - 7.5)
          .lineTo(p[0] + 2.5, p[1])
          .stroke({ color: 0x475569, width: 1.6 });
      }
      return g;
    }

    case 'bollard': {
      g.ellipse(0, 1, 3.8, 1.8).fill({ color: 0x020617, alpha: 0.26 });
      g.rect(-2, -11, 4, 11).fill(0x475569);
      g.rect(-2, -9.5, 4, 2.5).fill(0xfacc15);
      g.ellipse(0, -11, 2, 1).fill(0x64748b);
      return g;
    }

    case 'wood_fence': {
      const { u0, v0, u1, v1 } = drawFenceBounds(prop.facing);
      drawIsoPrism(g, 0, 0, u0, v0, u1, v1, 0, 14, 0xb45309, 0x92400e, 0x78350f);
      return g;
    }

    case 'iron_fence': {
      const { u0, v0, u1, v1 } = drawFenceBounds(prop.facing);
      const p0 = isoLocal(0, 0, u0, v0, 0);
      const p1 = isoLocal(0, 0, u1, v1, 0);
      const top0 = isoLocal(0, 0, u0, v0, 15);
      const top1 = isoLocal(0, 0, u1, v1, 15);
      g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]).stroke({ color: 0x1e293b, width: 2 });
      g.moveTo(top0[0], top0[1]).lineTo(top1[0], top1[1]).stroke({ color: 0x334155, width: 1.8 });
      for (let i = 0; i <= 5; i += 1) {
        const t = i / 5;
        const bx = p0[0] + (p1[0] - p0[0]) * t;
        const by = p0[1] + (p1[1] - p0[1]) * t;
        g.moveTo(bx, by).lineTo(bx, by - 16).stroke({ color: 0x1e293b, width: 1.3 });
      }
      return g;
    }

    case 'brick_wall': {
      const { u0, v0, u1, v1 } = drawFenceBounds(prop.facing);
      drawIsoPrism(g, 0, 0, u0, v0, u1, v1, 0, 14, 0xcbd5e1, 0x9a3412, 0x7c2d12);
      return g;
    }

    case 'hedge': {
      const { u0, v0, u1, v1 } = drawFenceBounds(prop.facing);
      drawIsoPrism(g, 0, 0, u0, v0, u1, v1, 0, 12, 0x22c55e, 0x166534, 0x14532d);
      return g;
    }

    case 'gazebo': {
      g.ellipse(0, 3, 24, 12).fill({ color: 0x020617, alpha: 0.3 });
      // Raised wood/stone deck
      drawIsoPrism(g, 0, 0, -0.46, -0.46, 0.46, 0.46, 0, 5, 0xd6d3d1, 0xa8a29e, 0x78716c);
      // 4 columns
      for (const [u, v] of [
        [-0.38, -0.38],
        [0.38, -0.38],
        [-0.38, 0.38],
        [0.38, 0.38],
      ] as const) {
        const b = isoLocal(0, 0, u, v, 5);
        const t = isoLocal(0, 0, u, v, 28);
        g.moveTo(b[0], b[1]).lineTo(t[0], t[1]).stroke({ color: 0xf8fafc, width: 2.4 });
      }
      // Pitched gazebo roof
      const r0 = isoLocal(0, 0, -0.5, -0.5, 28);
      const r1 = isoLocal(0, 0, 0.5, -0.5, 28);
      const r2 = isoLocal(0, 0, 0.5, 0.5, 28);
      const r3 = isoLocal(0, 0, -0.5, 0.5, 28);
      const apex: [number, number] = [0, -44];
      g.poly([...r0, ...r1, ...apex]).fill(0xb45309);
      g.poly([...r1, ...r2, ...apex]).fill(0x9a3412);
      g.poly([...r2, ...r3, ...apex]).fill(0x7c2d12);
      g.poly([...r3, ...r0, ...apex]).fill(0x92400e);
      g.circle(apex[0], apex[1] - 1.5, 2.2).fill(0xfbbf24);
      return g;
    }

    case 'park_tree': {
      g.ellipse(0, 2, 16, 7.5).fill({ color: 0x020617, alpha: 0.28 });
      g.rect(-3, -22, 6, 22).fill(0x78350f);
      g.circle(-7, -26, 12).fill(0x14532d);
      g.circle(7, -25, 11.5).fill(0x15803d);
      g.circle(0, -33, 13.5).fill(0x16a34a);
      g.circle(-3, -36, 9).fill(0x22c55e);
      return g;
    }

    case 'pine_tree': {
      g.ellipse(0, 2, 14, 6.5).fill({ color: 0x020617, alpha: 0.3 });
      g.rect(-2.5, -14, 5, 14).fill(0x5c3a21);
      g.poly([0, -28, 15, -10, -15, -10]).fill(0x064e3b);
      g.poly([0, -38, 12.5, -20, -12.5, -20]).fill(0x065f46);
      g.poly([0, -47, 9, -31, -9, -31]).fill(0x15803d);
      return g;
    }

    case 'flowering_tree': {
      g.ellipse(0, 2, 15, 7).fill({ color: 0x020617, alpha: 0.26 });
      g.rect(-2.6, -21, 5.2, 21).fill(0x78350f);
      g.circle(-6, -25, 11).fill(0x15803d);
      g.circle(6, -24, 10.5).fill(0x16a34a);
      g.circle(0, -32, 12.5).fill(0x22c55e);
      for (const [bx, by, c] of [
        [-6, -29, 0xf472b6],
        [4, -34, 0xf9a8d4],
        [0, -27, 0xfbbf24],
        [8, -24, 0xf472b6],
        [-9, -22, 0xf9a8d4],
        [-2, -37, 0xfbbf24],
      ] as const) {
        g.circle(bx, by, 2.3).fill(c);
      }
      return g;
    }

    case 'street_sign': {
      g.ellipse(0, 1, 5.5, 2.5).fill({ color: 0x020617, alpha: 0.25 });
      g.rect(-1.1, -34, 2.2, 34).fill(0x64748b);
      g.circle(0, -35, 2).fill(0x94a3b8);
      // Two crossed isometric green street-name blades
      g.poly([-12, -31, 10, -25.5, 10, -21.5, -12, -27])
        .fill(0x15803d)
        .stroke({ color: 0xf8fafc, width: 0.9 });
      g.moveTo(-8, -28.2).lineTo(6, -24.7).stroke({ color: 0xf8fafc, width: 1.1, alpha: 0.85 });

      g.poly([-10, -25.5, 12, -31, 12, -27, -10, -21.5])
        .fill(0x166534)
        .stroke({ color: 0xf8fafc, width: 0.9 });
      g.moveTo(-6, -24.7).lineTo(8, -28.2).stroke({ color: 0xf8fafc, width: 1.1, alpha: 0.85 });
      return g;
    }

    case 'notice_board': {
      g.ellipse(0, 2, 14, 5.5).fill({ color: 0x020617, alpha: 0.28 });
      // Twin wooden posts
      g.rect(-11, -28, 2.6, 28).fill(0x78350f);
      g.rect(8.4, -28, 2.6, 28).fill(0x78350f);
      // Framed corkboard
      g.roundRect(-12.5, -28, 25, 16, 1.5)
        .fill(0xb45309)
        .stroke({ color: 0x78350f, width: 1.4 });
      g.rect(-10.5, -26, 21, 12).fill(0xd97706);
      // Small protective pitched shingle roof cap
      g.poly([0, -34, 15, -27.5, -15, -27.5]).fill(0x57534e);
      // Colorful pinned community flyers with tiny pushpins
      const flyers: ReadonlyArray<[number, number, number, number, number, number]> = [
        [-9, -24.5, 5.5, 4.5, 0xfef08a, 0xef4444],
        [-2.5, -25, 5, 5.5, 0xf8fafc, 0x2563eb],
        [4, -24.5, 5, 4.5, 0xbae6fd, 0xef4444],
        [-8.5, -19, 5, 4, 0xfecdd3, 0x2563eb],
        [2.5, -19, 6, 4, 0xbbf7d0, 0xef4444],
      ];
      for (const [fx, fy, fw, fh, fc, pin] of flyers) {
        g.rect(fx, fy, fw, fh).fill(fc);
        g.circle(fx + fw / 2, fy + 0.8, 0.9).fill(pin);
      }
      return g;
    }

    case 'fuel_pump': {
      // Concrete island curb
      drawIsoPrism(g, 0, 0, -0.34, -0.22, 0.34, 0.22, 0, 3.5, 0xcbd5e1, 0x94a3b8, 0x64748b);
      // Tall white fuel dispenser cabinet
      drawIsoPrism(g, 0, 0, -0.2, -0.14, 0.2, 0.14, 3.5, 28, 0xdc2626, 0xf8fafc, 0xe2e8f0);
      // Yellow/red brand stripe at top
      const b0 = isoLocal(0, 0, -0.2, 0.14, 24);
      const b1 = isoLocal(0, 0, 0.2, 0.14, 24);
      const b2 = isoLocal(0, 0, 0.2, 0.14, 28);
      const b3 = isoLocal(0, 0, -0.2, 0.14, 28);
      g.poly([...b0, ...b1, ...b2, ...b3]).fill(0xdc2626);
      const y0 = isoLocal(0, 0, -0.2, 0.14, 22.5);
      const y1 = isoLocal(0, 0, 0.2, 0.14, 22.5);
      g.moveTo(y0[0], y0[1]).lineTo(y1[0], y1[1]).stroke({ color: 0xfacc15, width: 1.8 });
      // Dark digital price screen with green LED bar
      const s0 = isoLocal(0, 0, -0.14, 0.145, 16);
      const s1 = isoLocal(0, 0, 0.14, 0.145, 16);
      const s2 = isoLocal(0, 0, 0.14, 0.145, 21);
      const s3 = isoLocal(0, 0, -0.14, 0.145, 21);
      g.poly([...s0, ...s1, ...s2, ...s3]).fill(0x0f172a);
      const led0 = isoLocal(0, 0, -0.1, 0.15, 18.5);
      const led1 = isoLocal(0, 0, 0.08, 0.15, 18.5);
      g.moveTo(led0[0], led0[1]).lineTo(led1[0], led1[1]).stroke({ color: 0x22c55e, width: 1.5 });
      // Curved black fuel hose + nozzle
      const hTop = isoLocal(0, 0, 0.22, 0.02, 22);
      const hCtrl = isoLocal(0, 0, 0.38, 0.05, 12);
      const hBot = isoLocal(0, 0, 0.22, 0.05, 11);
      g.moveTo(hTop[0], hTop[1])
        .quadraticCurveTo(hCtrl[0], hCtrl[1], hBot[0], hBot[1])
        .stroke({ color: 0x1e293b, width: 1.8 });
      return g;
    }

    case 'vending_machine': {
      // Crimson vending machine cabinet
      drawIsoPrism(g, 0, 0, -0.22, -0.18, 0.22, 0.18, 0, 27, 0xef4444, 0xdc2626, 0x991b1b);
      // Illuminated glass snack window on south face
      const v0 = isoLocal(0, 0, -0.16, 0.185, 10);
      const v1 = isoLocal(0, 0, 0.09, 0.185, 10);
      const v2 = isoLocal(0, 0, 0.09, 0.185, 24);
      const v3 = isoLocal(0, 0, -0.16, 0.185, 24);
      g.poly([...v0, ...v1, ...v2, ...v3]).fill({ color: 0xbae6fd, alpha: 0.88 });
      // 3 rows of colorful snack/drink items
      const rowColors = [0xf59e0b, 0x22c55e, 0x38bdf8];
      for (let r = 0; r < 3; r += 1) {
        const rz = 21 - r * 4;
        for (let c = 0; c < 3; c += 1) {
          const rx = -0.11 + c * 0.075;
          const pt = isoLocal(0, 0, rx, 0.19, rz);
          g.circle(pt[0], pt[1], 1.5).fill(rowColors[(r + c) % rowColors.length]!);
        }
      }
      // Dark dispense tray at bottom
      const d0 = isoLocal(0, 0, -0.15, 0.185, 3);
      const d1 = isoLocal(0, 0, 0.12, 0.185, 3);
      const d2 = isoLocal(0, 0, 0.12, 0.185, 7.5);
      const d3 = isoLocal(0, 0, -0.15, 0.185, 7.5);
      g.poly([...d0, ...d1, ...d2, ...d3]).fill(0x0f172a);
      // Coin/keypad strip
      const k0 = isoLocal(0, 0, 0.12, 0.188, 12);
      const k1 = isoLocal(0, 0, 0.18, 0.188, 12);
      const k2 = isoLocal(0, 0, 0.18, 0.188, 22);
      const k3 = isoLocal(0, 0, 0.12, 0.188, 22);
      g.poly([...k0, ...k1, ...k2, ...k3]).fill(0x1e293b);
      return g;
    }

    case 'atm': {
      // Navy & slate bank ATM kiosk
      drawIsoPrism(g, 0, 0, -0.2, -0.18, 0.2, 0.18, 0, 25, 0x2563eb, 0x1e3a8a, 0x0f172a);
      // Glowing cyan screen
      const sc0 = isoLocal(0, 0, -0.14, 0.185, 14);
      const sc1 = isoLocal(0, 0, 0.14, 0.185, 14);
      const sc2 = isoLocal(0, 0, 0.14, 0.185, 21.5);
      const sc3 = isoLocal(0, 0, -0.14, 0.185, 21.5);
      g.poly([...sc0, ...sc1, ...sc2, ...sc3]).fill(0x38bdf8);
      // Silver keypad
      const kp0 = isoLocal(0, 0, -0.12, 0.188, 9);
      const kp1 = isoLocal(0, 0, 0.06, 0.188, 9);
      const kp2 = isoLocal(0, 0, 0.06, 0.188, 12.5);
      const kp3 = isoLocal(0, 0, -0.12, 0.188, 12.5);
      g.poly([...kp0, ...kp1, ...kp2, ...kp3]).fill(0xcbd5e1);
      // Green card slot indicator
      const cs0 = isoLocal(0, 0, 0.1, 0.19, 10.5);
      const cs1 = isoLocal(0, 0, 0.15, 0.19, 10.5);
      g.moveTo(cs0[0], cs0[1]).lineTo(cs1[0], cs1[1]).stroke({ color: 0x22c55e, width: 1.8 });
      return g;
    }

    case 'water_fountain': {
      // Stone/steel drinking fountain pedestal
      drawIsoPrism(g, 0, 0, -0.16, -0.16, 0.16, 0.16, 0, 14, 0xcbd5e1, 0x94a3b8, 0x64748b);
      // Recessed chrome basin on top
      const top = isoLocal(0, 0, 0, 0, 14.5);
      g.ellipse(top[0], top[1], 7, 3.6).fill(0xe2e8f0).stroke({ color: 0x475569, width: 1 });
      // Tiny arched spout & cyan water drop
      g.moveTo(top[0] - 4, top[1] - 1)
        .quadraticCurveTo(top[0] - 1, top[1] - 6, top[0] + 2, top[1] - 1)
        .stroke({ color: 0x38bdf8, width: 1.4 });
      g.circle(top[0] + 2, top[1], 1.4).fill(0x0ea5e9);
      return g;
    }
  }
  return assertNever(kind);
}

/**
 * Builds a Y-sorted isometric PixiJS Graphics visual for any ParkedVehicleKind,
 * matching the player car visual language in IsometricRenderer.
 */
export function createParkedVehicleVisual(vehicle: ParkedVehicle): Graphics {
  const g = new Graphics();
  const pos = tileToWorld(vehicle.tx, vehicle.ty);
  g.position.set(pos.x, pos.y);
  g.zIndex = (vehicle.tx + vehicle.ty) * 10 + 6.2;

  // Isometric cardinal basis vectors
  let ax = 1;
  let ay = 0.5;
  let px = -0.55;
  let py = 0.55;
  if (vehicle.facing === 'W') {
    ax = -1;
    ay = -0.5;
    px = 0.55;
    py = -0.55;
  } else if (vehicle.facing === 'N') {
    ax = 1;
    ay = -0.5;
    px = 0.55;
    py = 0.55;
  } else if (vehicle.facing === 'S') {
    ax = -1;
    ay = 0.5;
    px = -0.55;
    py = -0.55;
  }

  const pt = (along: number, side: number, z = 0): [number, number] => [
    ax * along + px * side,
    ay * along + py * side - z,
  ];

  const kind: ParkedVehicleKind = vehicle.kind;
  const topColor = shadeHex(vehicle.color, 1.12);
  const sideLeft = shadeHex(vehicle.color, 0.82);
  const sideRight = shadeHex(vehicle.color, 0.68);
  const roofColor = shadeHex(vehicle.color, 1.22);

  let halfL = 16;
  let halfW = 8.5;
  let bodyH = 9;
  let cabinH = 16;
  if (kind === 'pickup') {
    halfL = 17.5;
    halfW = 9;
    bodyH = 10;
    cabinH = 17.5;
  } else if (kind === 'van') {
    halfL = 17.5;
    halfW = 9.2;
    bodyH = 11;
    cabinH = 19.5;
  } else if (kind === 'delivery_truck') {
    halfL = 19;
    halfW = 9.5;
    bodyH = 10;
    cabinH = 22.5;
  }

  // 1. Ground contact shadow
  const sh0 = pt(halfL + 2, -halfW - 2, -1);
  const sh1 = pt(halfL + 2, halfW + 2, -1);
  const sh2 = pt(-halfL - 2, halfW + 2, -1);
  const sh3 = pt(-halfL - 2, -halfW - 2, -1);
  g.poly([...sh0, ...sh1, ...sh2, ...sh3]).fill({ color: 0x020617, alpha: 0.38 });

  // 2. Wheels on camera-facing side
  for (const wAlong of [-halfL * 0.58, halfL * 0.58]) {
    const wc = pt(wAlong, halfW + 0.5, 2.5);
    g.circle(wc[0], wc[1], 3.4).fill(0x0f172a);
    g.circle(wc[0], wc[1], 1.5).fill(0x94a3b8);
  }

  // 3. Lower chassis box
  const fl0 = pt(halfL, -halfW, 2);
  const fr0 = pt(halfL, halfW, 2);
  const br0 = pt(-halfL, halfW, 2);

  const fl1 = pt(halfL, -halfW, bodyH);
  const fr1 = pt(halfL, halfW, bodyH);
  const br1 = pt(-halfL, halfW, bodyH);
  const bl1 = pt(-halfL, -halfW, bodyH);

  g.poly([...fl1, ...fr1, ...br1, ...bl1]).fill(topColor);
  g.poly([...fr1, ...br1, ...br0, ...fr0]).fill(sideLeft);
  g.poly([...fl1, ...fr1, ...fr0, ...fl0]).fill(sideRight);

  // 4. Upper cabin / cargo body per vehicle kind
  switch (kind) {
    case 'sedan':
    case 'taxi': {
      const cfl = pt(halfL * 0.38, -halfW * 0.82, cabinH);
      const cfr = pt(halfL * 0.38, halfW * 0.82, cabinH);
      const cbr = pt(-halfL * 0.45, halfW * 0.82, cabinH);
      const cbl = pt(-halfL * 0.45, -halfW * 0.82, cabinH);
      const bfl = pt(halfL * 0.55, -halfW * 0.88, bodyH);
      const bfr = pt(halfL * 0.55, halfW * 0.88, bodyH);
      const bbr = pt(-halfL * 0.62, halfW * 0.88, bodyH);

      g.poly([...cfl, ...cfr, ...cbr, ...cbl]).fill(roofColor);
      g.poly([...cfl, ...cfr, ...bfr, ...bfl]).fill(0x1e293b); // Windshield
      g.poly([...cfr, ...cbr, ...bbr, ...bfr]).fill(0x0f172a); // Side windows

      if (kind === 'taxi') {
        // Taxi roof sign & checkered accent
        const sign = pt(0, 0, cabinH + 2.2);
        g.roundRect(sign[0] - 4, sign[1] - 2.2, 8, 4.4, 1).fill(0xfef08a);
        const s0 = pt(-halfL * 0.5, halfW, bodyH * 0.55);
        const s1 = pt(halfL * 0.5, halfW, bodyH * 0.55);
        g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0x0f172a, width: 1.8 });
      }
      break;
    }

    case 'pickup': {
      // Forward cab
      const cfl = pt(halfL * 0.42, -halfW * 0.84, cabinH);
      const cfr = pt(halfL * 0.42, halfW * 0.84, cabinH);
      const cbr = pt(-halfL * 0.08, halfW * 0.84, cabinH);
      const cbl = pt(-halfL * 0.08, -halfW * 0.84, cabinH);
      const bfl = pt(halfL * 0.56, -halfW * 0.88, bodyH);
      const bfr = pt(halfL * 0.56, halfW * 0.88, bodyH);
      const bbr = pt(-halfL * 0.1, halfW * 0.88, bodyH);

      g.poly([...cfl, ...cfr, ...cbr, ...cbl]).fill(roofColor);
      g.poly([...cfl, ...cfr, ...bfr, ...bfl]).fill(0x1e293b);
      g.poly([...cfr, ...cbr, ...bbr, ...bfr]).fill(0x0f172a);

      // Dark recessed rear cargo bed
      const bed0 = pt(-halfL * 0.16, -halfW * 0.78, bodyH - 1);
      const bed1 = pt(-halfL * 0.16, halfW * 0.78, bodyH - 1);
      const bed2 = pt(-halfL * 0.9, halfW * 0.78, bodyH - 1);
      const bed3 = pt(-halfL * 0.9, -halfW * 0.78, bodyH - 1);
      g.poly([...bed0, ...bed1, ...bed2, ...bed3]).fill(0x1e293b);
      break;
    }

    case 'van': {
      const cfl = pt(halfL * 0.65, -halfW * 0.88, cabinH);
      const cfr = pt(halfL * 0.65, halfW * 0.88, cabinH);
      const cbr = pt(-halfL * 0.88, halfW * 0.88, cabinH);
      const cbl = pt(-halfL * 0.88, -halfW * 0.88, cabinH);
      const bfl = pt(halfL * 0.82, -halfW * 0.92, bodyH);
      const bfr = pt(halfL * 0.82, halfW * 0.92, bodyH);
      const bbr = pt(-halfL * 0.92, halfW * 0.92, bodyH);

      g.poly([...cfl, ...cfr, ...cbr, ...cbl]).fill(roofColor);
      g.poly([...cfl, ...cfr, ...bfr, ...bfl]).fill(0x1e293b);
      g.poly([...cfr, ...cbr, ...bbr, ...bfr]).fill(sideLeft);
      // Tinted side window strip
      const w0 = pt(halfL * 0.55, halfW * 0.91, cabinH - 2.5);
      const w1 = pt(-halfL * 0.45, halfW * 0.91, cabinH - 2.5);
      const w2 = pt(-halfL * 0.45, halfW * 0.91, bodyH + 1.5);
      const w3 = pt(halfL * 0.55, halfW * 0.91, bodyH + 1.5);
      g.poly([...w0, ...w1, ...w2, ...w3]).fill(0x0f172a);
      break;
    }

    case 'delivery_truck': {
      // Tall white/silver box container in rear
      const kfl = pt(halfL * 0.25, -halfW * 0.96, cabinH);
      const kfr = pt(halfL * 0.25, halfW * 0.96, cabinH);
      const kbr = pt(-halfL * 0.96, halfW * 0.96, cabinH);
      const kbl = pt(-halfL * 0.96, -halfW * 0.96, cabinH);
      const kbfr = pt(halfL * 0.25, halfW * 0.96, bodyH - 1);
      const kbbr = pt(-halfL * 0.96, halfW * 0.96, bodyH - 1);
      const kbfl = pt(halfL * 0.25, -halfW * 0.96, bodyH - 1);

      g.poly([...kfl, ...kfr, ...kbr, ...kbl]).fill(0xf1f5f9);
      g.poly([...kfr, ...kbr, ...kbbr, ...kbfr]).fill(0xcbd5e1);
      g.poly([...kfl, ...kfr, ...kbfr, ...kbfl]).fill(0xe2e8f0);

      // Forward truck cab
      const cabH = 17.5;
      const cfl = pt(halfL * 0.85, -halfW * 0.84, cabH);
      const cfr = pt(halfL * 0.85, halfW * 0.84, cabH);
      const cbr = pt(halfL * 0.3, halfW * 0.84, cabH);
      const cbl = pt(halfL * 0.3, -halfW * 0.84, cabH);
      const bfl = pt(halfL * 0.95, -halfW * 0.88, bodyH);
      const bfr = pt(halfL * 0.95, halfW * 0.88, bodyH);
      g.poly([...cfl, ...cfr, ...cbr, ...cbl]).fill(roofColor);
      g.poly([...cfl, ...cfr, ...bfr, ...bfl]).fill(0x1e293b);
      break;
    }

    default:
      assertNever(kind);
  }

  // 5. Headlights & taillights
  const hl1 = pt(halfL, -halfW * 0.55, bodyH * 0.6);
  const hl2 = pt(halfL, halfW * 0.55, bodyH * 0.6);
  g.circle(hl1[0], hl1[1], 1.5).fill(0xe2e8f0);
  g.circle(hl2[0], hl2[1], 1.5).fill(0xe2e8f0);

  const tl1 = pt(-halfL, halfW * 0.55, bodyH * 0.6);
  g.circle(tl1[0], tl1[1], 1.5).fill(0xdc2626);

  return g;
}
