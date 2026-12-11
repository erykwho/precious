import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import {
  CardinalFacing,
  GroundDecal,
  GroundDecalKind,
  ParkedVehicle,
  StreetProp,
  StreetPropKind,
  WeatherKind,
} from '@precious/core';
import type { BakedPropMaterials } from '../assets/proceduralMaterials';
import {
  type CameraProjection,
  DEFAULT_PROJECTION,
  drawBox3D,
  isNormalFacingCamera,
  projectTileDelta,
  tileDepth,
  tileToWorld,
} from './isoMath';
import { cardinalFacingToHeading } from './vehicleMath';
import { renderVehicle3D } from './vehicleRenderer';
import { computeTrafficLightLensYs } from './rendererHelpers';

function assertNever(value: never): never {
  throw new Error(`Unhandled streetscape variant: ${String(value)}`);
}

/**
 * Projects tile-local coordinates (u, v) in [-0.5, +0.5] and vertical elevation z (px up)
 * into world-space pixels under the active CameraProjection (defaults to 2:1 isometric).
 */
export function isoLocal(
  cx: number,
  cy: number,
  u: number,
  v: number,
  z = 0,
  proj: CameraProjection = DEFAULT_PROJECTION,
): [number, number] {
  const d = projectTileDelta(u, v, z, proj);
  return [cx + d.x, cy + d.y];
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
  proj: CameraProjection = DEFAULT_PROJECTION,
): Graphics {
  const p0 = isoLocal(cx, cy, u0, v0, z, proj);
  const p1 = isoLocal(cx, cy, u1, v0, z, proj);
  const p2 = isoLocal(cx, cy, u1, v1, z, proj);
  const p3 = isoLocal(cx, cy, u0, v1, z, proj);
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
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  drawBox3D(g, proj, cx, cy, u0, v0, u1, v1, z0, z1, {
    top: topColor,
    south: leftColor,
    east: rightColor,
  });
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
      const bx = cx + ox;
      const by = cy + oy;
      // Radial rotation-invariant tuft cluster (never flips upside-down at 180° yaw)
      g.ellipse(bx, by, 2.4, 1.4).fill({ color: 0x166534, alpha: 0.45 });
      const baseAngle = ((h >>> 8) % 60) * (Math.PI / 180);
      for (let i = 0; i < 6; i += 1) {
        const angle = baseAngle + (i * Math.PI) / 3;
        const len = 3.2 + ((h >>> (i * 2)) & 3) * 0.55;
        g.moveTo(bx, by).lineTo(bx + Math.cos(angle) * len, by + Math.sin(angle) * len * 0.65);
      }
      g.stroke({ color: 0x15803d, width: 1.2, alpha: 0.82 });
      for (let i = 0; i < 3; i += 1) {
        const angle = baseAngle + Math.PI / 6 + (i * 2 * Math.PI) / 3;
        const len = 2.6 + ((h >>> (i * 3 + 1)) & 3) * 0.45;
        g.moveTo(bx, by).lineTo(bx + Math.cos(angle) * len, by + Math.sin(angle) * len * 0.65);
      }
      g.stroke({ color: 0x22c55e, width: 0.95, alpha: 0.78 });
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

export function getStreetPropZIndex(
  prop: StreetProp,
  proj: CameraProjection = DEFAULT_PROJECTION,
): number {
  if (prop.kind === 'pond') {
    return tileDepth(prop.tx, prop.ty, proj, 0.5);
  }
  if (
    prop.kind === 'wood_fence' ||
    prop.kind === 'iron_fence' ||
    prop.kind === 'brick_wall' ||
    prop.kind === 'hedge'
  ) {
    const b = drawFenceBounds(prop.facing);
    const midU = (b.u0 + b.u1) * 0.5;
    const midV = (b.v0 + b.v1) * 0.5;
    return tileDepth(prop.tx + midU, prop.ty + midV, proj, 6.0);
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
    prop.kind === 'oak_tree' ||
    prop.kind === 'birch_tree' ||
    prop.kind === 'welcome_sign' ||
    prop.kind === 'street_sign' ||
    prop.kind === 'notice_board' ||
    prop.kind === 'fuel_pump' ||
    prop.kind === 'vending_machine' ||
    prop.kind === 'atm' ||
    prop.kind === 'traffic_light'
  ) {
    return tileDepth(prop.tx, prop.ty, proj, 5.2);
  }
  return tileDepth(prop.tx, prop.ty, proj, 4.5);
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
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  const g = prop.overlay;
  g.clear();
  const t = waterTime + prop.phase;
  const isRaining = weatherKind === 'rain' || weatherKind === 'storm';
  const ryScale = proj.sinPitch / 0.5;
  const zs = proj.zScale;

  if (prop.kind === 'pond') {
    // Sky-reflection sheen drifting gently across pond
    const driftX = Math.sin(t * 0.85) * 2.2;
    const driftY = Math.cos(t * 0.65) * 0.8 * ryScale;
    g.ellipse(-3 + driftX, -2 * ryScale + driftY, 13, 5.4 * ryScale).fill({
      color: palette.waterTint,
      alpha: palette.reflectionAlpha * 0.72,
    });

    // 3 drifting translucent caustic shimmer arcs
    for (let i = 0; i < 3; i += 1) {
      const caustPhase = t * 1.1 + i * 2.1;
      const sx = -11 + i * 9 + Math.sin(caustPhase) * 2.8;
      const sy = (-3 + (i % 2) * 3.2 + Math.cos(caustPhase * 0.8) * 1.1) * ryScale;
      const alpha = (0.20 + 0.16 * Math.sin(caustPhase * 1.4)) * (palette.reflectionAlpha / 0.42);
      g.moveTo(sx - 3.8, sy)
        .quadraticCurveTo(sx, sy - 1.3 * ryScale, sx + 3.8, sy)
        .stroke({ color: palette.shimmerColor, width: 1.1, alpha: Math.max(0.05, alpha) });
    }

    // Subtle expanding ripple ring
    const rip = (t * 0.35) % 1;
    g.ellipse(2, -1 * ryScale, 3 + rip * 11, (1.4 + rip * 5.2) * ryScale).stroke({
      color: palette.foamColor,
      width: 0.9,
      alpha: (1 - rip) * 0.28,
    });

    if (isRaining) {
      for (let r = 0; r < 2; r += 1) {
        const rp = (t * 1.4 + r * 0.5) % 1;
        const rx = r === 0 ? -7 : 8;
        const ry = (r === 0 ? 1.5 : -2.5) * ryScale;
        g.ellipse(rx, ry, 1.5 + rp * 5.5, (0.7 + rp * 2.6) * ryScale).stroke({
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
  const basinY = -3.2 * zs;
  g.ellipse(0, basinY, 13.5, 6.2 * ryScale).fill({
    color: palette.waterTint,
    alpha: palette.reflectionAlpha * 0.75,
  });

  // Concentric expanding ripples around jet landing points
  const landY = -5 * zs;
  for (const side of [-1, 1] as const) {
    const lx = side * 10;
    for (let k = 0; k < 2; k += 1) {
      const rp = (t * 1.25 + k * 0.5 + (side > 0 ? 0.25 : 0)) % 1;
      g.ellipse(lx, landY, 1.4 + rp * 5.2, (0.7 + rp * 2.4) * ryScale).stroke({
        color: palette.foamColor,
        width: 0.9,
        alpha: (1 - rp) * 0.58,
      });
    }
  }

  // Animated water jet arcs from top spout
  const apexY = (-24.5 - Math.sin(t * 5.2) * 0.9) * zs;
  g.moveTo(0, apexY)
    .quadraticCurveTo(-7, apexY + 1.2 * zs, -10, landY)
    .moveTo(0, apexY)
    .quadraticCurveTo(7, apexY + 1.2 * zs, 10, landY)
    .stroke({ color: palette.shimmerColor, width: 1.6, alpha: 0.82 * pulse });

  // Sparkling crown foam & droplet highlights
  g.circle(0, apexY, 2.3 * pulse).fill({ color: palette.foamColor, alpha: 0.92 });
  g.circle(-10, landY, 1.6 * pulse).fill({ color: palette.foamColor, alpha: 0.72 });
  g.circle(10, landY, 1.6 * pulse).fill({ color: palette.foamColor, alpha: 0.72 });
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

export interface RiverFlowAnchor {
  /** World X in DEFAULT_PROJECTION groundPlaneInner coordinates */
  x: number;
  /** World Y in DEFAULT_PROJECTION groundPlaneInner coordinates */
  y: number;
  /** Unit flow direction vector in groundPlaneInner coordinates */
  dirX: number;
  dirY: number;
  /** Deterministic phase offset in [0, 1) */
  phase: number;
  /** True when adjacent to a land riverbank (adds subtle shoreline shimmer) */
  isEdge: boolean;
}

/**
 * Draws drifting directional river current highlights & subtle rain ripples into `waterDecalLayer`
 * (inside groundPlaneInner, inheriting 360° yaw & 18°–90° pitch automatically).
 * Strictly driven by `timeSec` so `speed === 0` freezes all river motion (INV-SIM-01).
 */
export function drawAnimatedRiverFlowOverlay(
  g: Graphics,
  anchor: RiverFlowAnchor,
  timeSec: number,
  palette: WaterPalette,
  weatherKind: WeatherKind,
): void {
  const driftCycle = (timeSec * 0.24 + anchor.phase) % 1;
  const driftOffset = (driftCycle - 0.5) * 26;
  const fade = Math.sin(driftCycle * Math.PI);
  const cx = anchor.x + anchor.dirX * driftOffset;
  const cy = anchor.y + anchor.dirY * driftOffset;
  const perpX = -anchor.dirY;
  const perpY = anchor.dirX;

  // Primary sunlit/moonlit current streak
  const halfLen = anchor.isEdge ? 7.5 : 11.5;
  g.moveTo(cx - anchor.dirX * halfLen, cy - anchor.dirY * halfLen)
    .lineTo(cx + anchor.dirX * halfLen, cy + anchor.dirY * halfLen)
    .stroke({
      color: palette.shimmerColor,
      width: anchor.isEdge ? 1.3 : 1.7,
      alpha: (0.14 + fade * 0.30) * Math.max(0.45, palette.reflectionAlpha),
    });

  // Secondary parallel foam/ripple highlight
  const drift2 = (timeSec * 0.19 + anchor.phase + 0.47) % 1;
  const off2 = (drift2 - 0.5) * 24;
  const fade2 = Math.sin(drift2 * Math.PI);
  const s2x = anchor.x + anchor.dirX * off2 + perpX * 6.5;
  const s2y = anchor.y + anchor.dirY * off2 + perpY * 6.5;
  g.moveTo(s2x - anchor.dirX * 6.5, s2y - anchor.dirY * 6.5)
    .lineTo(s2x + anchor.dirX * 6.5, s2y + anchor.dirY * 6.5)
    .stroke({
      color: palette.foamColor,
      width: 1.1,
      alpha: 0.10 + fade2 * 0.22,
    });

  // Expanding raindrop ripples on open river surface during rain/storm
  if (weatherKind === 'rain' || weatherKind === 'storm') {
    const rp = (timeSec * (weatherKind === 'storm' ? 1.55 : 1.05) + anchor.phase * 3.7) % 1;
    g.ellipse(anchor.x + perpX * 4, anchor.y + perpY * 2, 1.8 + rp * 7.2, 0.9 + rp * 3.6).stroke({
      color: palette.foamColor,
      width: 0.9,
      alpha: (1 - rp) * 0.36,
    });
  }
}

export type BridgeParapetSide = 'N' | 'S' | 'E' | 'W';

/**
 * Draws a 3D-projected concrete & steel bridge parapet/guardrail segment along one outer edge
 * of a `'bridge'` tile bordering `'water'`, depth-sorted cleanly with vehicles & pedestrians
 * at any 360° camera yaw and 18°–90° pitch.
 */
export function drawBridgeParapetVisual(
  g: Graphics,
  side: BridgeParapetSide,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  g.clear();
  const bounds = drawFenceBounds(side);
  // Concrete low curb + steel guardrail posts + top beam
  drawBox3D(g, proj, 0, 0, bounds.u0, bounds.v0, bounds.u1, bounds.v1, 0, 6.5, {
    top: 0xcbd5e1,
    south: 0x94a3b8,
    east: 0x64748b,
  });

  // Two vertical guardrail stanchions + upper metallic rail
  const isHoriz = side === 'N' || side === 'S';
  const midV = (bounds.v0 + bounds.v1) * 0.5;
  const midU = (bounds.u0 + bounds.u1) * 0.5;
  const railZ = 14.5;

  const p0 = isHoriz
    ? isoLocal(0, 0, bounds.u0 + 0.12, midV, 6.5, proj)
    : isoLocal(0, 0, midU, bounds.v0 + 0.12, 6.5, proj);
  const p0Top = isHoriz
    ? isoLocal(0, 0, bounds.u0 + 0.12, midV, railZ, proj)
    : isoLocal(0, 0, midU, bounds.v0 + 0.12, railZ, proj);

  const p1 = isHoriz
    ? isoLocal(0, 0, bounds.u1 - 0.12, midV, 6.5, proj)
    : isoLocal(0, 0, midU, bounds.v1 - 0.12, 6.5, proj);
  const p1Top = isHoriz
    ? isoLocal(0, 0, bounds.u1 - 0.12, midV, railZ, proj)
    : isoLocal(0, 0, midU, bounds.v1 - 0.12, railZ, proj);

  const rStart = isHoriz
    ? isoLocal(0, 0, bounds.u0, midV, railZ, proj)
    : isoLocal(0, 0, midU, bounds.v0, railZ, proj);
  const rEnd = isHoriz
    ? isoLocal(0, 0, bounds.u1, midV, railZ, proj)
    : isoLocal(0, 0, midU, bounds.v1, railZ, proj);

  const rMidStart = isHoriz
    ? isoLocal(0, 0, bounds.u0, midV, 10.5, proj)
    : isoLocal(0, 0, midU, bounds.v0, 10.5, proj);
  const rMidEnd = isHoriz
    ? isoLocal(0, 0, bounds.u1, midV, 10.5, proj)
    : isoLocal(0, 0, midU, bounds.v1, 10.5, proj);

  if (proj.zScale > 0.06) {
    g.moveTo(p0[0], p0[1]).lineTo(p0Top[0], p0Top[1]).stroke({ color: 0x475569, width: 2.0 });
    g.moveTo(p1[0], p1[1]).lineTo(p1Top[0], p1Top[1]).stroke({ color: 0x475569, width: 2.0 });
  }
  g.moveTo(rMidStart[0], rMidStart[1]).lineTo(rMidEnd[0], rMidEnd[1]).stroke({ color: 0x94a3b8, width: 1.6 });
  g.moveTo(rStart[0], rStart[1]).lineTo(rEnd[0], rEnd[1]).stroke({ color: 0xe2e8f0, width: 2.4 });
}

export function getBridgeParapetZIndex(
  tx: number,
  ty: number,
  side: BridgeParapetSide,
  proj: CameraProjection = DEFAULT_PROJECTION,
): number {
  const b = drawFenceBounds(side);
  const midU = (b.u0 + b.u1) * 0.5;
  const midV = (b.v0 + b.v1) * 0.5;
  return tileDepth(tx + midU, ty + midV, proj, 6.3);
}

function facingToArmDelta(facing: CardinalFacing): [number, number] {
  switch (facing) {
    case 'N':
      return [0, -0.34];
    case 'S':
      return [0, 0.34];
    case 'W':
      return [-0.34, 0];
    case 'E':
      return [0.34, 0];
  }
}

/**
 * Returns true if the street prop uses a radially symmetric pre-baked 2× HiDPI billboard sprite
 * (trees, bushes & fire hydrant) which only needs position/zIndex/pitch-scale updates on camera orbit.
 */
export function isRadialBillboardStreetProp(kind: StreetPropKind): boolean {
  return (
    kind === 'park_tree' ||
    kind === 'pine_tree' ||
    kind === 'flowering_tree' ||
    kind === 'oak_tree' ||
    kind === 'birch_tree' ||
    kind === 'bush_cluster' ||
    kind === 'fire_hydrant'
  );
}

const FOLIAGE_TINTS: readonly number[] = [0xffffff, 0xf2fff2, 0xe6f9e6, 0xfff8e7];

/**
 * Deterministic organic scale variation for radial foliage billboards (0.86..1.16),
 * returning 1.0 for non-foliage props like fire hydrants.
 */
export function getRadialBillboardScale(prop: Pick<StreetProp, 'kind' | 'tx' | 'ty'>): number {
  if (prop.kind === 'fire_hydrant') {
    return 1.0;
  }
  const h = hash2(prop.tx, prop.ty, 73);
  return 0.86 + ((h % 31) / 30) * 0.3;
}

const WELCOME_SIGN_SUB_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 5.5,
  fontWeight: '700',
  fill: '#fef3c7',
});

const WELCOME_SIGN_TITLE_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 7.5,
  fontWeight: '800',
  fill: '#ffffff',
});

function drawPondLayers(
  baseG: Graphics,
  waterOverlay: Graphics,
  topG: Graphics,
  prop: StreetProp,
  pos: { x: number; y: number },
  outWaterProps: AnimatedWaterProp[] | undefined,
  proj: CameraProjection,
): void {
  const ryScale = proj.sinPitch / 0.5;
  const zs = proj.zScale;

  baseG.clear();
  // Shoreline pebble/stone bank
  baseG.ellipse(0, 0.5 * ryScale, 27.5, 13.8 * ryScale).fill(0x57534e);
  baseG.ellipse(0, 0, 26, 13 * ryScale).fill(0x78716c);
  for (let i = 0; i < 14; i += 1) {
    const h = hash2(prop.tx, prop.ty, 131 + i);
    const ang = (i / 14) * Math.PI * 2 + ((h & 15) / 16) * 0.25 + proj.deltaYaw;
    const px = Math.cos(ang) * 24.5;
    const py = Math.sin(ang) * 12.2 * ryScale;
    const pr = 2.0 + ((h >>> 4) & 3) * 0.55;
    baseG.ellipse(px, py, pr * 1.25, pr * 0.72 * ryScale).fill((h & 1) === 0 ? 0xa8a29e : 0x64748b);
  }
  // Shallow turquoise rim + soft shoreline foam ring + deep basin
  baseG.ellipse(0, -0.4 * ryScale, 23.2, 11.4 * ryScale).fill(0x0ea5e9);
  baseG.ellipse(0, -0.4 * ryScale, 22.4, 10.9 * ryScale).stroke({ color: 0xe0f2fe, width: 1.2, alpha: 0.45 });
  baseG.ellipse(0, -0.6 * ryScale, 20.5, 9.8 * ryScale).fill(0x0369a1);
  baseG.ellipse(-1.5, -1 * ryScale, 15.5, 7.2 * ryScale).fill(0x075985);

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
    proj,
  );
  if (outWaterProps) {
    outWaterProps.push(waterDescriptor);
  }

  topG.clear();
  // Lily pads + lotus flower above animated ripples
  const lp1 = isoLocal(0, 0, 0.18, -0.04, 0, proj);
  const lp2 = isoLocal(0, 0, -0.08, 0.2, 0, proj);
  topG.ellipse(lp1[0] + 0.5, lp1[1] + 0.5, 3.8, 1.9 * ryScale).fill({ color: 0x020617, alpha: 0.2 });
  topG.ellipse(lp1[0], lp1[1], 3.6, 1.8 * ryScale).fill(0x22c55e).stroke({ color: 0x15803d, width: 0.6 });
  topG.ellipse(lp2[0], lp2[1], 3.1, 1.6 * ryScale).fill(0x16a34a).stroke({ color: 0x14532d, width: 0.6 });
  topG.circle(lp1[0] + 0.5, lp1[1] - 0.6 * zs, 1.4).fill(0xf9a8d4);
  topG.circle(lp1[0] + 0.5, lp1[1] - 0.6 * zs, 0.6).fill(0xfef08a);
}

function drawFountainLayers(
  baseG: Graphics,
  waterOverlay: Graphics,
  prop: StreetProp,
  pos: { x: number; y: number },
  outWaterProps: AnimatedWaterProp[] | undefined,
  proj: CameraProjection,
): void {
  const ryScale = proj.sinPitch / 0.5;
  const zs = proj.zScale;

  baseG.clear();
  baseG.ellipse(0, 2.2 * ryScale, 22.5, 11.2 * ryScale).fill({ color: 0x020617, alpha: 0.30 });
  baseG.ellipse(0, 0, 21, 10.5 * ryScale).fill(0x94a3b8);
  baseG.ellipse(0, -2 * zs, 19.5, 9.5 * ryScale).fill(0xcbd5e1).stroke({ color: 0xe2e8f0, width: 0.9 });
  baseG.ellipse(0, -2.5 * zs, 16.2, 7.7 * ryScale).fill(0x0369a1);
  baseG.ellipse(0, -2.5 * zs, 15.8, 7.4 * ryScale).stroke({ color: 0xe0f2fe, width: 0.8, alpha: 0.35 });
  // Central stone pedestal & upper bowl
  if (zs > 0.08) {
    baseG.rect(-3.6, -18 * zs, 7.2, 15 * zs).fill(0x94a3b8);
    baseG.rect(-3.6, -18 * zs, 2.4, 15 * zs).fill(0xcbd5e1);
  }
  baseG.ellipse(0, -17 * zs, 9.2, 4.3 * ryScale).fill(0xcbd5e1).stroke({ color: 0x94a3b8, width: 0.8 });
  baseG.ellipse(0, -18 * zs, 6.6, 3.0 * ryScale).fill(0x0ea5e9);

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
    proj,
  );
  if (outWaterProps) {
    outWaterProps.push(waterDescriptor);
  }
}

function drawWelcomeSignLayers(
  sg: Graphics,
  subText: Text,
  titleText: Text,
  prop: StreetProp,
  proj: CameraProjection,
): void {
  const ryScale = proj.sinPitch / 0.5;
  const zs = proj.zScale;

  sg.clear();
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

  const signScaleZ = Math.max(0.32, zs);
  // Ground shadow & twin masonry/timber pillars
  sg.ellipse(0, 2 * ryScale, 22, 7.5 * ryScale).fill({ color: 0x020617, alpha: 0.3 });
  drawIsoPrism(sg, -17, 0, -0.1, -0.1, 0.1, 0.1, 0, 28, 0xd6d3d1, 0xa8a29e, 0x78716c, proj);
  drawIsoPrism(sg, 17, 0, -0.1, -0.1, 0.1, 0.1, 0, 28, 0xd6d3d1, 0xa8a29e, 0x78716c, proj);
  // Small flowerbed bases
  sg.ellipse(-17, 1 * ryScale, 5.5, 2.5 * ryScale).fill(0x166534);
  sg.circle(-18, -0.5 * zs, 1.5).fill(0xf43f5e);
  sg.ellipse(17, 1 * ryScale, 5.5, 2.5 * ryScale).fill(0x166534);
  sg.circle(18, -0.5 * zs, 1.5).fill(0xfbbf24);

  // Horizontal monument signboard + decorative gable cap
  const boardY = -36 * signScaleZ;
  const boardH = 19 * Math.max(0.55, signScaleZ);
  sg.roundRect(-25, boardY, 50, boardH, 3)
    .fill(headerColor)
    .stroke({ color: borderColor, width: 1.5 });
  sg.poly([0, boardY - 6 * signScaleZ, 27, boardY + 1, -27, boardY + 1]).fill(
    shadeHex(headerColor, 0.72),
  );

  subText.position.set(0, boardY + boardH * 0.28);
  titleText.position.set(0, boardY + boardH * 0.7);
}

/**
 * Re-projects an existing non-billboard street prop visual in-place under the active
 * CameraProjection without destroying/recreating Graphics or re-rasterizing PIXI.Text (RND-04).
 * Returns true if updated in-place, false if caller should fall back to recreating.
 */
export function updateStreetPropVisualInPlace(
  visual: Container | Sprite | Graphics,
  prop: StreetProp,
  outWaterProps?: AnimatedWaterProp[],
  proj: CameraProjection = DEFAULT_PROJECTION,
): boolean {
  const pos = tileToWorld(prop.tx, prop.ty, 0, proj);
  const zIndex = getStreetPropZIndex(prop, proj);
  visual.position.set(pos.x, pos.y);
  visual.zIndex = zIndex;

  if (prop.kind === 'pond') {
    if (visual instanceof Container && visual.children.length >= 3) {
      const baseG = visual.children[0];
      const waterOverlay = visual.children[1];
      const topG = visual.children[2];
      if (baseG instanceof Graphics && waterOverlay instanceof Graphics && topG instanceof Graphics) {
        drawPondLayers(baseG, waterOverlay, topG, prop, pos, outWaterProps, proj);
        return true;
      }
    }
    return false;
  }

  if (prop.kind === 'fountain') {
    if (visual instanceof Container && visual.children.length >= 2) {
      const baseG = visual.children[0];
      const waterOverlay = visual.children[1];
      if (baseG instanceof Graphics && waterOverlay instanceof Graphics) {
        drawFountainLayers(baseG, waterOverlay, prop, pos, outWaterProps, proj);
        return true;
      }
    }
    return false;
  }

  if (prop.kind === 'welcome_sign') {
    if (visual instanceof Container && visual.children.length >= 3) {
      const sg = visual.children[0];
      const subText = visual.children[1];
      const titleText = visual.children[2];
      if (sg instanceof Graphics && subText instanceof Text && titleText instanceof Text) {
        drawWelcomeSignLayers(sg, subText, titleText, prop, proj);
        return true;
      }
    }
    return false;
  }

  if (visual instanceof Graphics) {
    visual.clear();
    drawDirectionalStreetPropGraphics(visual, prop, prop.kind, proj);
    return true;
  }
  return false;
}

/**
 * Builds a depth-sorted 360°/pitch-aware PixiJS visual for any StreetPropKind.
 * Radially symmetric props (trees, fire hydrant) use pitch-scaled 2× HiDPI baked sprites;
 * directional 3D props (bench, bus_stop, dumpster, streetlamp, traffic_light, fuel_pump,
 * vending_machine, atm, fences, gazebo, etc.) render procedurally via CameraProjection & drawBox3D.
 */
export function createStreetPropVisual(
  prop: StreetProp,
  propMaterials?: BakedPropMaterials,
  outWaterProps?: AnimatedWaterProp[],
  proj: CameraProjection = DEFAULT_PROJECTION,
): Graphics | Container | Sprite {
  const pos = tileToWorld(prop.tx, prop.ty, 0, proj);
  const zIndex = getStreetPropZIndex(prop, proj);
  const zs = proj.zScale;

  // Radially symmetric pre-baked 2× HiDPI sprites (trees & fire hydrant) with pitch scaling
  if (propMaterials && isRadialBillboardStreetProp(prop.kind)) {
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
    } else if (prop.kind === 'oak_tree') {
      bakedTex = propMaterials.oak_tree[hash2(prop.tx, prop.ty, 37) & 1]!;
      anchorY = 64 / 76;
    } else if (prop.kind === 'birch_tree') {
      bakedTex = propMaterials.birch_tree[hash2(prop.tx, prop.ty, 41) & 1]!;
      anchorY = 61 / 72;
    } else if (prop.kind === 'bush_cluster') {
      bakedTex = propMaterials.bush_cluster[hash2(prop.tx, prop.ty, 43) & 1]!;
      anchorY = 27 / 36;
    } else if (prop.kind === 'fire_hydrant') {
      bakedTex = propMaterials.fire_hydrant;
      anchorY = 18 / 24;
    }

    if (bakedTex) {
      const sprite = new Sprite(bakedTex);
      sprite.anchor.set(anchorX, anchorY);
      const baseScale = getRadialBillboardScale(prop);
      // Trees keep full round crown footprint even at high pitch while foreshortening trunk height
      const pitchScaleY = 0.5 * (0.48 + 0.52 * zs);
      sprite.scale.set(0.5 * baseScale, pitchScaleY * baseScale);
      if (prop.kind !== 'fire_hydrant') {
        sprite.tint = FOLIAGE_TINTS[hash2(prop.tx, prop.ty, 89) & 3]!;
      }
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
    const waterOverlay = new Graphics();
    const topG = new Graphics();
    drawPondLayers(baseG, waterOverlay, topG, prop, pos, outWaterProps, proj);

    container.addChild(baseG, waterOverlay, topG);
    return container;
  }

  if (prop.kind === 'fountain') {
    const container = new Container();
    container.position.set(pos.x, pos.y);
    container.zIndex = zIndex;

    const baseG = new Graphics();
    const waterOverlay = new Graphics();
    drawFountainLayers(baseG, waterOverlay, prop, pos, outWaterProps, proj);

    container.addChild(baseG, waterOverlay);
    return container;
  }

  if (prop.kind === 'welcome_sign') {
    const container = new Container();
    container.position.set(pos.x, pos.y);
    container.zIndex = zIndex;

    const sg = new Graphics();
    const targetCity =
      typeof prop.metadata?.cityId === 'string' ? prop.metadata.cityId : prop.cityId;
    const cityDisplay =
      targetCity === 'porto_sol'
        ? 'PORTO SOL'
        : targetCity === 'serra_verde'
          ? 'SERRA VERDE'
          : 'VILA AURORA';

    const subText = new Text({
      text: 'BEM-VINDO A',
      style: WELCOME_SIGN_SUB_STYLE,
    });
    subText.anchor.set(0.5, 0.5);

    const titleText = new Text({
      text: cityDisplay,
      style: WELCOME_SIGN_TITLE_STYLE,
    });
    titleText.anchor.set(0.5, 0.5);

    drawWelcomeSignLayers(sg, subText, titleText, prop, proj);

    container.addChild(sg, subText, titleText);
    return container;
  }

  const g = new Graphics();
  g.position.set(pos.x, pos.y);
  g.zIndex = zIndex;

  return drawDirectionalStreetPropGraphics(g, prop, prop.kind, proj);
}

function drawDirectionalStreetPropGraphics(
  g: Graphics,
  prop: StreetProp,
  kind: Exclude<StreetPropKind, 'welcome_sign' | 'pond' | 'fountain'>,
  proj: CameraProjection,
): Graphics {
  const ryScale = proj.sinPitch / 0.5;
  const zs = proj.zScale;
  const southVisible = isNormalFacingCamera(0, 1, proj);
  const northVisible = isNormalFacingCamera(0, -1, proj);
  const eastVisible = isNormalFacingCamera(1, 0, proj);

  switch (kind) {
    case 'streetlamp': {
      g.ellipse(0, 1 * ryScale, 7, 3.2 * ryScale).fill({ color: 0x020617, alpha: 0.3 });
      g.ellipse(0, 0, 3.5, 1.8 * ryScale).fill(0x1e293b);
      const poleTop = isoLocal(0, 0, 0, 0, 44, proj);
      const [armU, armV] = facingToArmDelta(prop.facing);
      const armTip = isoLocal(0, 0, armU, armV, 46, proj);
      if (zs > 0.05) {
        g.moveTo(0, 0).lineTo(poleTop[0], poleTop[1]).stroke({ color: 0x334155, width: 2.8 });
        g.moveTo(-0.5, 0).lineTo(poleTop[0] - 0.5, poleTop[1]).stroke({ color: 0x64748b, width: 1.0 });
      }
      g.moveTo(poleTop[0], poleTop[1] + 1 * zs)
        .lineTo(armTip[0], armTip[1])
        .stroke({ color: 0x334155, width: 2.2 });
      g.circle(armTip[0], armTip[1] + 1 * zs, 5.5).fill({ color: 0xfef08a, alpha: 0.24 });
      g.ellipse(armTip[0], armTip[1], 3.0, Math.max(1.5, 2.2 * ryScale)).fill(0xfde68a);
      return g;
    }

    case 'lantern_post': {
      g.ellipse(0, 1 * ryScale, 6, 2.8 * ryScale).fill({ color: 0x020617, alpha: 0.28 });
      const top = isoLocal(0, 0, 0, 0, 32, proj);
      if (zs > 0.05) {
        g.moveTo(0, 0).lineTo(top[0], top[1]).stroke({ color: 0x292524, width: 2.6 });
      }
      g.circle(top[0], top[1] - 2 * zs, 6).fill({ color: 0xfef3c7, alpha: 0.25 });
      if (zs < 0.15) {
        g.circle(top[0], top[1], 4.2)
          .fill(0xfef3c7)
          .stroke({ color: 0x1c1917, width: 1.4 });
        g.circle(top[0], top[1], 1.8).fill(0x1c1917);
      } else {
        g.poly([
          top[0],
          top[1] - 7 * zs,
          top[0] + 3.5,
          top[1] - 3 * zs,
          top[0] + 2.5,
          top[1] + 1 * zs,
          top[0] - 2.5,
          top[1] + 1 * zs,
          top[0] - 3.5,
          top[1] - 3 * zs,
        ]).fill(0xfef3c7);
        g.poly([
          top[0],
          top[1] - 8 * zs,
          top[0] + 4.2,
          top[1] - 4 * zs,
          top[0] - 4.2,
          top[1] - 4 * zs,
        ]).fill(0x1c1917);
      }
      return g;
    }

    case 'fire_hydrant': {
      g.ellipse(0, 1 * ryScale, 4.5, 2.2 * ryScale).fill({ color: 0x020617, alpha: 0.28 });
      const h = 10 * zs;
      g.ellipse(0, 0, 4, 1.8 * ryScale).fill(0x7f1d1d);
      if (h > 0.5) {
        g.rect(-3, -h, 6, h).fill(0xdc2626);
        g.rect(-1.5, -h, 2, h).fill(0xef4444);
        g.rect(-4.6, -8 * zs, 9.2, Math.max(1.2, 2.4 * zs)).fill(0x991b1b);
      }
      g.circle(0, -h, 3.2).fill(0xb91c1c);
      return g;
    }

    case 'mailbox': {
      g.ellipse(0, 1 * ryScale, 4.5, 2 * ryScale).fill({ color: 0x020617, alpha: 0.26 });
      const postTop = isoLocal(0, 0, 0, 0, 15, proj);
      if (zs > 0.05) {
        g.moveTo(0, 0).lineTo(postTop[0], postTop[1]).stroke({ color: 0x78350f, width: 2.4 });
      }
      drawIsoPrism(g, 0, 0, -0.1, -0.14, 0.1, 0.14, 14, 20, 0x3b82f6, 0x1d4ed8, 0x1e40af, proj);
      if (eastVisible && zs > 0.08) {
        const flagBase = isoLocal(0, 0, 0.11, 0, 16, proj);
        const flagTip = isoLocal(0, 0, 0.11, 0, 20, proj);
        g.moveTo(flagBase[0], flagBase[1]).lineTo(flagTip[0], flagTip[1]).stroke({ color: 0xef4444, width: 1.6 });
      }
      return g;
    }

    case 'trash_bin': {
      g.ellipse(0, 1 * ryScale, 5.5, 2.6 * ryScale).fill({ color: 0x020617, alpha: 0.28 });
      drawIsoPrism(g, 0, 0, -0.16, -0.16, 0.16, 0.16, 0, 13, 0x475569, 0x334155, 0x1e293b, proj);
      drawIsoQuad(g, 0, 0, -0.11, -0.11, 0.11, 0.11, 13.2, proj).fill(0x0f172a);
      return g;
    }

    case 'dumpster': {
      g.ellipse(0, 2 * ryScale, 16, 7.5 * ryScale).fill({ color: 0x020617, alpha: 0.34 });
      drawIsoPrism(g, 0, 0, -0.36, -0.24, 0.36, 0.24, 0, 15, 0x1e293b, 0x166534, 0x14532d, proj);
      drawIsoQuad(g, 0, 0, -0.33, -0.21, 0.33, 0.21, 15.5, proj).fill(0x0f172a);
      // Split lid seam
      const s0 = isoLocal(0, 0, 0, -0.21, 15.6, proj);
      const s1 = isoLocal(0, 0, 0, 0.21, 15.6, proj);
      g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0x334155, width: 1.0 });
      return g;
    }

    case 'bench': {
      g.ellipse(0, 1.5 * ryScale, 11, 4.8 * ryScale).fill({ color: 0x020617, alpha: 0.26 });
      const alongU = prop.facing === 'N' || prop.facing === 'S';
      // Cast-iron legs
      const legCoords: ReadonlyArray<[number, number]> = alongU
        ? [[-0.28, -0.09], [0.28, -0.09], [-0.28, 0.09], [0.28, 0.09]]
        : [[-0.09, -0.28], [0.09, -0.28], [-0.09, 0.28], [0.09, 0.28]];
      for (const [lu, lv] of legCoords) {
        const lb = isoLocal(0, 0, lu, lv, 0, proj);
        const lt = isoLocal(0, 0, lu, lv, 3.5, proj);
        g.moveTo(lb[0], lb[1]).lineTo(lt[0], lt[1]).stroke({ color: 0x1e293b, width: 1.8 });
      }
      if (alongU) {
        const backV0 = prop.facing === 'N' ? 0.06 : -0.14;
        const backV1 = prop.facing === 'N' ? 0.14 : -0.06;
        // Backrest sits strictly above seat (z = 6.5..12.5 vs 3..6.5); draw lower seat first so
        // steep/top-down views never overwrite the backrest with the seat.
        drawIsoPrism(g, 0, 0, -0.34, -0.12, 0.34, 0.12, 3, 6.5, 0xb45309, 0x92400e, 0x78350f, proj);
        drawIsoPrism(g, 0, 0, -0.34, backV0, 0.34, backV1, 6.5, 12.5, 0xb45309, 0x92400e, 0x78350f, proj);
      } else {
        const backU0 = prop.facing === 'W' ? 0.06 : -0.14;
        const backU1 = prop.facing === 'W' ? 0.14 : -0.06;
        drawIsoPrism(g, 0, 0, -0.12, -0.34, 0.12, 0.34, 3, 6.5, 0xb45309, 0x92400e, 0x78350f, proj);
        drawIsoPrism(g, 0, 0, backU0, -0.34, backU1, 0.34, 6.5, 12.5, 0xb45309, 0x92400e, 0x78350f, proj);
      }
      return g;
    }

    case 'bus_stop': {
      g.ellipse(0, 2 * ryScale, 18, 9 * ryScale).fill({ color: 0x020617, alpha: 0.3 });
      // Concrete base pad
      drawIsoQuad(g, 0, 0, -0.44, -0.38, 0.44, 0.38, 0, proj).fill(0x94a3b8);
      // Steel frame posts
      for (const [u, v] of [
        [-0.38, -0.3],
        [0.38, -0.3],
        [-0.38, 0.28],
        [0.38, 0.28],
      ] as const) {
        const b = isoLocal(0, 0, u, v, 0, proj);
        const t = isoLocal(0, 0, u, v, 26, proj);
        g.moveTo(b[0], b[1]).lineTo(t[0], t[1]).stroke({ color: 0x334155, width: 2 });
      }
      // Glass rear panel (drawn before bench if north is behind, or after if viewing from behind)
      const drawGlassPanel = (): void => {
        if (zs <= 0.08) return;
        const g0 = isoLocal(0, 0, -0.38, -0.3, 3, proj);
        const g1 = isoLocal(0, 0, 0.38, -0.3, 3, proj);
        const g2 = isoLocal(0, 0, 0.38, -0.3, 24, proj);
        const g3 = isoLocal(0, 0, -0.38, -0.3, 24, proj);
        g.poly([...g0, ...g1, ...g2, ...g3]).fill({ color: 0x93c5fd, alpha: 0.45 });
      };
      if (southVisible) {
        drawGlassPanel();
        drawIsoPrism(g, 0, 0, -0.26, -0.18, 0.26, 0.02, 2, 6, 0xb45309, 0x92400e, 0x78350f, proj);
      } else {
        drawIsoPrism(g, 0, 0, -0.26, -0.18, 0.26, 0.02, 2, 6, 0xb45309, 0x92400e, 0x78350f, proj);
        drawGlassPanel();
      }
      // Depth-sort bus sign pole relative to canopy roof
      const drawBusSignPole = (): void => {
        const spB = isoLocal(0, 0, 0.42, 0.32, 0, proj);
        const spT = isoLocal(0, 0, 0.42, 0.32, 32, proj);
        if (zs > 0.05) {
          g.moveTo(spB[0], spB[1]).lineTo(spT[0], spT[1]).stroke({ color: 0x475569, width: 2 });
        }
        g.roundRect(spT[0] - 4, spT[1] - 3 * Math.max(0.4, zs), 8, 7 * Math.max(0.45, zs), 1.5).fill(0x2563eb);
      };
      const signInFront = tileDepth(0.42, 0.32, proj) >= tileDepth(0, 0, proj);
      if (!signInFront) {
        drawBusSignPole();
      }
      // Blue canopy roof
      drawIsoPrism(g, 0, 0, -0.44, -0.36, 0.44, 0.36, 25, 29, 0x3b82f6, 0x1d4ed8, 0x1e40af, proj);
      if (signInFront) {
        drawBusSignPole();
      }
      return g;
    }

    case 'traffic_sign': {
      g.ellipse(0, 1 * ryScale, 3.5, 1.6 * ryScale).fill({ color: 0x020617, alpha: 0.25 });
      const top = isoLocal(0, 0, 0, 0, 26, proj);
      if (zs > 0.05) {
        g.moveTo(0, 0).lineTo(top[0], top[1]).stroke({ color: 0x94a3b8, width: 1.8 });
      }
      const isStop = prop.metadata?.signType !== 'warning';
      const sy = Math.max(0.45, zs);
      if (isStop) {
        g.poly([
          top[0] - 2.4, top[1] - 5 * sy,
          top[0] + 2.4, top[1] - 5 * sy,
          top[0] + 5, top[1] - 2.4 * sy,
          top[0] + 5, top[1] + 2.4 * sy,
          top[0] + 2.4, top[1] + 5 * sy,
          top[0] - 2.4, top[1] + 5 * sy,
          top[0] - 5, top[1] + 2.4 * sy,
          top[0] - 5, top[1] - 2.4 * sy,
        ])
          .fill(0xdc2626)
          .stroke({ color: 0xf8fafc, width: 1 });
      } else {
        g.poly([
          top[0], top[1] - 5.5 * sy,
          top[0] + 5.2, top[1],
          top[0], top[1] + 5.5 * sy,
          top[0] - 5.2, top[1],
        ])
          .fill(0xfacc15)
          .stroke({ color: 0x1e293b, width: 1 });
      }
      return g;
    }

    case 'power_pole': {
      g.ellipse(0, 1 * ryScale, 6.5, 3 * ryScale).fill({ color: 0x020617, alpha: 0.3 });
      const top = isoLocal(0, 0, 0, 0, 52, proj);
      if (zs > 0.05) {
        g.moveTo(0, 0).lineTo(top[0], top[1]).stroke({ color: 0x78350f, width: 4 });
        g.moveTo(-0.7, 0).lineTo(top[0] - 0.7, top[1]).stroke({ color: 0x92400e, width: 1.4 });
      }
      // Crossarm oriented in tile space
      const c0 = isoLocal(0, 0, -0.28, 0, 46, proj);
      const c1 = isoLocal(0, 0, 0.28, 0, 46, proj);
      g.moveTo(c0[0], c0[1]).lineTo(c1[0], c1[1]).stroke({ color: 0x57534e, width: 2.6 });
      for (const iu of [-0.24, 0, 0.24]) {
        const ip = isoLocal(0, 0, iu, 0, 47.5, proj);
        g.circle(ip[0], ip[1], 1.7).fill(0xe2e8f0);
      }
      // Small transformer drum
      const tr = isoLocal(0, 0, 0.08, 0.04, 38, proj);
      g.roundRect(tr[0] - 2.5, tr[1] - 4 * Math.max(0.4, zs), 5.5, 8 * Math.max(0.4, zs), 1.5).fill(0x475569);
      return g;
    }

    case 'planter': {
      g.ellipse(0, 1.5 * ryScale, 11, 5 * ryScale).fill({ color: 0x020617, alpha: 0.25 });
      drawIsoPrism(g, 0, 0, -0.26, -0.26, 0.26, 0.26, 0, 8, 0x78350f, 0x94a3b8, 0x64748b, proj);
      const b1 = isoLocal(0, 0, -0.08, 0.04, 10, proj);
      const b2 = isoLocal(0, 0, 0.08, -0.04, 10.5, proj);
      const b3 = isoLocal(0, 0, 0, 0, 13, proj);
      g.circle(b1[0], b1[1], 5.5).fill(0x166534);
      g.circle(b2[0], b2[1], 5).fill(0x15803d);
      g.circle(b3[0], b3[1], 5.2).fill(0x22c55e);
      g.circle(b1[0] + 0.5, b1[1] - 2 * zs, 1.7).fill(0xf43f5e);
      g.circle(b2[0] - 0.3, b2[1] - 1.5 * zs, 1.7).fill(0xfbbf24);
      return g;
    }

    case 'bike_rack': {
      g.ellipse(0, 1 * ryScale, 11, 4.5 * ryScale).fill({ color: 0x020617, alpha: 0.24 });
      const b0 = isoLocal(0, 0, -0.34, 0, 0, proj);
      const b1 = isoLocal(0, 0, 0.34, 0, 0, proj);
      g.moveTo(b0[0], b0[1]).lineTo(b1[0], b1[1]).stroke({ color: 0x334155, width: 2 });
      for (const u of [-0.22, 0, 0.22]) {
        const pL0 = isoLocal(0, 0, u, -0.08, 0, proj);
        const pL1 = isoLocal(0, 0, u, -0.08, 7.5, proj);
        const pR1 = isoLocal(0, 0, u, 0.08, 7.5, proj);
        const pR0 = isoLocal(0, 0, u, 0.08, 0, proj);
        g.moveTo(pL0[0], pL0[1])
          .lineTo(pL1[0], pL1[1])
          .lineTo(pR1[0], pR1[1])
          .lineTo(pR0[0], pR0[1])
          .stroke({ color: 0x475569, width: 1.6 });
      }
      return g;
    }

    case 'bollard': {
      g.ellipse(0, 1 * ryScale, 3.8, 1.8 * ryScale).fill({ color: 0x020617, alpha: 0.26 });
      const h = 11 * zs;
      if (h > 0.4) {
        g.rect(-2, -h, 4, h).fill(0x475569);
        g.rect(-2, -9.5 * zs, 4, Math.max(1.0, 2.5 * zs)).fill(0xfacc15);
      }
      g.ellipse(0, -h, 2, 1 * ryScale).fill(0x64748b);
      return g;
    }

    case 'wood_fence': {
      const { u0, v0, u1, v1 } = drawFenceBounds(prop.facing);
      drawIsoPrism(g, 0, 0, u0, v0, u1, v1, 0, 14, 0xb45309, 0x92400e, 0x78350f, proj);
      return g;
    }

    case 'iron_fence': {
      const { u0, v0, u1, v1 } = drawFenceBounds(prop.facing);
      const p0 = isoLocal(0, 0, u0, v0, 0, proj);
      const p1 = isoLocal(0, 0, u1, v1, 0, proj);
      const top0 = isoLocal(0, 0, u0, v0, 15, proj);
      const top1 = isoLocal(0, 0, u1, v1, 15, proj);
      g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]).stroke({ color: 0x1e293b, width: 2 });
      g.moveTo(top0[0], top0[1]).lineTo(top1[0], top1[1]).stroke({ color: 0x334155, width: 1.8 });
      if (zs > 0.05) {
        const barH = 16 * zs;
        for (let i = 0; i <= 5; i += 1) {
          const t = i / 5;
          const bx = p0[0] + (p1[0] - p0[0]) * t;
          const by = p0[1] + (p1[1] - p0[1]) * t;
          g.moveTo(bx, by).lineTo(bx, by - barH).stroke({ color: 0x1e293b, width: 1.3 });
        }
      }
      return g;
    }

    case 'brick_wall': {
      const { u0, v0, u1, v1 } = drawFenceBounds(prop.facing);
      drawIsoPrism(g, 0, 0, u0, v0, u1, v1, 0, 14, 0xcbd5e1, 0x9a3412, 0x7c2d12, proj);
      return g;
    }

    case 'hedge': {
      const { u0, v0, u1, v1 } = drawFenceBounds(prop.facing);
      drawIsoPrism(g, 0, 0, u0, v0, u1, v1, 0, 12, 0x22c55e, 0x166534, 0x14532d, proj);
      return g;
    }

    case 'gazebo': {
      g.ellipse(0, 3 * ryScale, 24, 12 * ryScale).fill({ color: 0x020617, alpha: 0.3 });
      // Raised wood/stone deck
      drawIsoPrism(g, 0, 0, -0.46, -0.46, 0.46, 0.46, 0, 5, 0xd6d3d1, 0xa8a29e, 0x78716c, proj);
      // 4 columns
      if (zs > 0.05) {
        for (const [u, v] of [
          [-0.38, -0.38],
          [0.38, -0.38],
          [-0.38, 0.38],
          [0.38, 0.38],
        ] as const) {
          const b = isoLocal(0, 0, u, v, 5, proj);
          const t = isoLocal(0, 0, u, v, 28, proj);
          g.moveTo(b[0], b[1]).lineTo(t[0], t[1]).stroke({ color: 0xf8fafc, width: 2.4 });
        }
      }
      // Pitched gazebo roof — 4 facets depth-sorted by centroid camera depth
      const r0 = isoLocal(0, 0, -0.5, -0.5, 28, proj);
      const r1 = isoLocal(0, 0, 0.5, -0.5, 28, proj);
      const r2 = isoLocal(0, 0, 0.5, 0.5, 28, proj);
      const r3 = isoLocal(0, 0, -0.5, 0.5, 28, proj);
      const apex = isoLocal(0, 0, 0, 0, 44, proj);
      const facets = [
        { pts: [...r0, ...r1, ...apex], color: 0xb45309, depth: tileDepth(0, -0.35, proj) },
        { pts: [...r1, ...r2, ...apex], color: 0x9a3412, depth: tileDepth(0.35, 0, proj) },
        { pts: [...r2, ...r3, ...apex], color: 0x7c2d12, depth: tileDepth(0, 0.35, proj) },
        { pts: [...r3, ...r0, ...apex], color: 0x92400e, depth: tileDepth(-0.35, 0, proj) },
      ];
      facets.sort((a, b) => a.depth - b.depth);
      for (const f of facets) {
        g.poly(f.pts).fill(f.color);
      }
      g.circle(apex[0], apex[1] - 1.5 * zs, 2.2).fill(0xfbbf24);
      return g;
    }

    case 'park_tree': {
      g.ellipse(0, 2 * ryScale, 16, 7.5 * ryScale).fill({ color: 0x020617, alpha: 0.28 });
      if (zs > 0.08) {
        g.rect(-3, -22 * zs, 6, 22 * zs).fill(0x78350f);
      }
      g.circle(-7, -26 * zs, 12).fill(0x14532d);
      g.circle(7, -25 * zs, 11.5).fill(0x15803d);
      g.circle(0, -33 * zs, 13.5).fill(0x16a34a);
      g.circle(-3, -36 * zs, 9).fill(0x22c55e);
      return g;
    }

    case 'pine_tree': {
      g.ellipse(0, 2 * ryScale, 14, 6.5 * ryScale).fill({ color: 0x020617, alpha: 0.3 });
      if (zs > 0.08) {
        g.rect(-2.5, -14 * zs, 5, 14 * zs).fill(0x5c3a21);
      }
      if (zs < 0.22) {
        g.circle(0, 0, 14).fill(0x064e3b);
        g.circle(0, 0, 10).fill(0x065f46);
        g.circle(0, 0, 6).fill(0x15803d);
      } else {
        g.poly([0, -28 * zs, 15, -10 * zs, -15, -10 * zs]).fill(0x064e3b);
        g.poly([0, -38 * zs, 12.5, -20 * zs, -12.5, -20 * zs]).fill(0x065f46);
        g.poly([0, -47 * zs, 9, -31 * zs, -9, -31 * zs]).fill(0x15803d);
      }
      return g;
    }

    case 'flowering_tree': {
      g.ellipse(0, 2 * ryScale, 15, 7 * ryScale).fill({ color: 0x020617, alpha: 0.26 });
      if (zs > 0.08) {
        g.rect(-2.6, -21 * zs, 5.2, 21 * zs).fill(0x78350f);
      }
      g.circle(-6, -25 * zs, 11).fill(0x15803d);
      g.circle(6, -24 * zs, 10.5).fill(0x16a34a);
      g.circle(0, -32 * zs, 12.5).fill(0x22c55e);
      for (const [bx, by, c] of [
        [-6, -29, 0xf472b6],
        [4, -34, 0xf9a8d4],
        [0, -27, 0xfbbf24],
        [8, -24, 0xf472b6],
        [-9, -22, 0xf9a8d4],
        [-2, -37, 0xfbbf24],
      ] as const) {
        g.circle(bx, by * zs, 2.3).fill(c);
      }
      return g;
    }

    case 'oak_tree': {
      g.ellipse(0, 2 * ryScale, 17, 8 * ryScale).fill({ color: 0x020617, alpha: 0.28 });
      if (zs > 0.08) {
        g.rect(-3.2, -23 * zs, 6.4, 23 * zs).fill(0x5c3a21);
      }
      g.circle(-8, -27 * zs, 13).fill(0x14532d);
      g.circle(8, -26 * zs, 12.5).fill(0x166534);
      g.circle(0, -35 * zs, 14.5).fill(0x15803d);
      g.circle(-3, -38 * zs, 9.5).fill(0x22c55e);
      return g;
    }

    case 'birch_tree': {
      g.ellipse(0, 2 * ryScale, 13, 6 * ryScale).fill({ color: 0x020617, alpha: 0.24 });
      if (zs > 0.08) {
        g.rect(-2.2, -24 * zs, 4.4, 24 * zs).fill(0xe2e8f0);
      }
      g.circle(-5, -26 * zs, 10).fill(0x4d7c0f);
      g.circle(5, -25 * zs, 9.5).fill(0x65a30d);
      g.circle(0, -33 * zs, 11.5).fill(0x84cc16);
      return g;
    }

    case 'bush_cluster': {
      g.ellipse(0, 1.5 * ryScale, 11, 5.2 * ryScale).fill({ color: 0x020617, alpha: 0.2 });
      g.circle(-5, -4 * zs, 6.5).fill(0x14532d);
      g.circle(5, -3.5 * zs, 6).fill(0x166534);
      g.circle(0, -6.5 * zs, 7).fill(0x15803d);
      return g;
    }

    case 'street_sign': {
      g.ellipse(0, 1 * ryScale, 5.5, 2.5 * ryScale).fill({ color: 0x020617, alpha: 0.25 });
      const top = isoLocal(0, 0, 0, 0, 34, proj);
      if (zs > 0.05) {
        g.moveTo(0, 0).lineTo(top[0], top[1]).stroke({ color: 0x64748b, width: 2.2 });
      }
      g.circle(top[0], top[1] - 1 * zs, 2).fill(0x94a3b8);
      // Two crossed world-oriented green street-name blades
      const bh = Math.max(2.0, 4.0 * zs);
      const b1a = isoLocal(0, 0, -0.22, 0, 28, proj);
      const b1b = isoLocal(0, 0, 0.22, 0, 28, proj);
      g.poly([b1a[0], b1a[1] - bh * 0.5, b1b[0], b1b[1] - bh * 0.5, b1b[0], b1b[1] + bh * 0.5, b1a[0], b1a[1] + bh * 0.5])
        .fill(0x15803d)
        .stroke({ color: 0xf8fafc, width: 0.9 });
      const b2a = isoLocal(0, 0, 0, -0.22, 26, proj);
      const b2b = isoLocal(0, 0, 0, 0.22, 26, proj);
      g.poly([b2a[0], b2a[1] - bh * 0.5, b2b[0], b2b[1] - bh * 0.5, b2b[0], b2b[1] + bh * 0.5, b2a[0], b2a[1] + bh * 0.5])
        .fill(0x166534)
        .stroke({ color: 0xf8fafc, width: 0.9 });
      return g;
    }

    case 'notice_board': {
      g.ellipse(0, 2 * ryScale, 14, 5.5 * ryScale).fill({ color: 0x020617, alpha: 0.28 });
      const pL0 = isoLocal(0, 0, -0.24, 0, 0, proj);
      const pL1 = isoLocal(0, 0, -0.24, 0, 28, proj);
      const pR0 = isoLocal(0, 0, 0.24, 0, 0, proj);
      const pR1 = isoLocal(0, 0, 0.24, 0, 28, proj);
      if (zs > 0.05) {
        g.moveTo(pL0[0], pL0[1]).lineTo(pL1[0], pL1[1]).stroke({ color: 0x78350f, width: 2.6 });
        g.moveTo(pR0[0], pR0[1]).lineTo(pR1[0], pR1[1]).stroke({ color: 0x78350f, width: 2.6 });
      }
      // Framed 3D board box
      drawIsoPrism(g, 0, 0, -0.26, -0.05, 0.26, 0.05, 12, 28, 0x57534e, 0xb45309, 0x78350f, proj);
      if (southVisible && zs > 0.12) {
        const c0 = isoLocal(0, 0, -0.22, 0.055, 14, proj);
        const c1 = isoLocal(0, 0, 0.22, 0.055, 14, proj);
        const c2 = isoLocal(0, 0, 0.22, 0.055, 26, proj);
        const c3 = isoLocal(0, 0, -0.22, 0.055, 26, proj);
        g.poly([...c0, ...c1, ...c2, ...c3]).fill(0xd97706);
        const flyerColors = [0xfef08a, 0xf8fafc, 0xbae6fd, 0xfecdd3];
        for (let i = 0; i < 4; i += 1) {
          const fu = -0.15 + i * 0.1;
          const fz = i % 2 === 0 ? 21 : 17;
          const fp = isoLocal(0, 0, fu, 0.06, fz, proj);
          g.rect(fp[0] - 2.2, fp[1] - 2, 4.4, 4 * zs).fill(flyerColors[i]!);
        }
      }
      // Protective shingle cap
      drawIsoPrism(g, 0, 0, -0.3, -0.1, 0.3, 0.1, 28, 31, 0x57534e, 0x44403c, 0x292524, proj);
      return g;
    }

    case 'fuel_pump': {
      // Concrete island curb
      drawIsoPrism(g, 0, 0, -0.34, -0.22, 0.34, 0.22, 0, 3.5, 0xcbd5e1, 0x94a3b8, 0x64748b, proj);
      // Tall white fuel dispenser cabinet
      const drawFuelHose = (): void => {
        const hTop = isoLocal(0, 0, 0.22, 0.02, 22, proj);
        const hCtrl = isoLocal(0, 0, 0.38, 0.05, 12, proj);
        const hBot = isoLocal(0, 0, 0.22, 0.05, 11, proj);
        g.moveTo(hTop[0], hTop[1])
          .quadraticCurveTo(hCtrl[0], hCtrl[1], hBot[0], hBot[1])
          .stroke({ color: 0x1e293b, width: 1.8 });
      };
      if (!eastVisible) {
        drawFuelHose();
      }
      drawIsoPrism(g, 0, 0, -0.2, -0.14, 0.2, 0.14, 3.5, 28, 0xdc2626, 0xf8fafc, 0xe2e8f0, proj);
      if (zs > 0.1 && (southVisible || northVisible)) {
        const faceV = southVisible ? 0.142 : -0.142;
        const b0 = isoLocal(0, 0, -0.2, faceV, 24, proj);
        const b1 = isoLocal(0, 0, 0.2, faceV, 24, proj);
        const b2 = isoLocal(0, 0, 0.2, faceV, 28, proj);
        const b3 = isoLocal(0, 0, -0.2, faceV, 28, proj);
        g.poly([...b0, ...b1, ...b2, ...b3]).fill(0xdc2626);
        const y0 = isoLocal(0, 0, -0.2, faceV, 22.5, proj);
        const y1 = isoLocal(0, 0, 0.2, faceV, 22.5, proj);
        g.moveTo(y0[0], y0[1]).lineTo(y1[0], y1[1]).stroke({ color: 0xfacc15, width: 1.8 });
        // Digital price screen with green LED bar
        const s0 = isoLocal(0, 0, -0.14, faceV, 16, proj);
        const s1 = isoLocal(0, 0, 0.14, faceV, 16, proj);
        const s2 = isoLocal(0, 0, 0.14, faceV, 21, proj);
        const s3 = isoLocal(0, 0, -0.14, faceV, 21, proj);
        g.poly([...s0, ...s1, ...s2, ...s3]).fill(0x0f172a);
        const led0 = isoLocal(0, 0, -0.1, faceV, 18.5, proj);
        const led1 = isoLocal(0, 0, 0.08, faceV, 18.5, proj);
        g.moveTo(led0[0], led0[1]).lineTo(led1[0], led1[1]).stroke({ color: 0x22c55e, width: 1.5 });
      }
      if (eastVisible) {
        drawFuelHose();
      }
      return g;
    }

    case 'vending_machine': {
      // Crimson vending machine cabinet
      drawIsoPrism(g, 0, 0, -0.22, -0.18, 0.22, 0.18, 0, 27, 0xef4444, 0xdc2626, 0x991b1b, proj);
      if (southVisible && zs > 0.1) {
        // Illuminated glass snack window on south face
        const v0 = isoLocal(0, 0, -0.16, 0.185, 10, proj);
        const v1 = isoLocal(0, 0, 0.09, 0.185, 10, proj);
        const v2 = isoLocal(0, 0, 0.09, 0.185, 24, proj);
        const v3 = isoLocal(0, 0, -0.16, 0.185, 24, proj);
        g.poly([...v0, ...v1, ...v2, ...v3]).fill({ color: 0xbae6fd, alpha: 0.88 });
        // 3 rows of colorful snack/drink items
        const rowColors = [0xf59e0b, 0x22c55e, 0x38bdf8];
        for (let r = 0; r < 3; r += 1) {
          const rz = 21 - r * 4;
          for (let c = 0; c < 3; c += 1) {
            const rx = -0.11 + c * 0.075;
            const pt = isoLocal(0, 0, rx, 0.19, rz, proj);
            g.circle(pt[0], pt[1], 1.5).fill(rowColors[(r + c) % rowColors.length]!);
          }
        }
        // Dark dispense tray at bottom
        const d0 = isoLocal(0, 0, -0.15, 0.185, 3, proj);
        const d1 = isoLocal(0, 0, 0.12, 0.185, 3, proj);
        const d2 = isoLocal(0, 0, 0.12, 0.185, 7.5, proj);
        const d3 = isoLocal(0, 0, -0.15, 0.185, 7.5, proj);
        g.poly([...d0, ...d1, ...d2, ...d3]).fill(0x0f172a);
        // Coin/keypad strip
        const k0 = isoLocal(0, 0, 0.12, 0.188, 12, proj);
        const k1 = isoLocal(0, 0, 0.18, 0.188, 12, proj);
        const k2 = isoLocal(0, 0, 0.18, 0.188, 22, proj);
        const k3 = isoLocal(0, 0, 0.12, 0.188, 22, proj);
        g.poly([...k0, ...k1, ...k2, ...k3]).fill(0x1e293b);
      } else if (northVisible && zs > 0.1) {
        // Rear cooling vents
        for (const vz of [6, 9, 12]) {
          const a = isoLocal(0, 0, -0.14, -0.184, vz, proj);
          const b = isoLocal(0, 0, 0.14, -0.184, vz, proj);
          g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x450a0a, width: 1.0, alpha: 0.55 });
        }
      }
      return g;
    }

    case 'atm': {
      // Navy & slate bank ATM kiosk
      drawIsoPrism(g, 0, 0, -0.2, -0.18, 0.2, 0.18, 0, 25, 0x2563eb, 0x1e3a8a, 0x0f172a, proj);
      if (southVisible && zs > 0.1) {
        // Glowing cyan screen
        const sc0 = isoLocal(0, 0, -0.14, 0.185, 14, proj);
        const sc1 = isoLocal(0, 0, 0.14, 0.185, 14, proj);
        const sc2 = isoLocal(0, 0, 0.14, 0.185, 21.5, proj);
        const sc3 = isoLocal(0, 0, -0.14, 0.185, 21.5, proj);
        g.poly([...sc0, ...sc1, ...sc2, ...sc3]).fill(0x38bdf8);
        // Silver keypad
        const kp0 = isoLocal(0, 0, -0.12, 0.188, 9, proj);
        const kp1 = isoLocal(0, 0, 0.06, 0.188, 9, proj);
        const kp2 = isoLocal(0, 0, 0.06, 0.188, 12.5, proj);
        const kp3 = isoLocal(0, 0, -0.12, 0.188, 12.5, proj);
        g.poly([...kp0, ...kp1, ...kp2, ...kp3]).fill(0xcbd5e1);
        // Green card slot indicator
        const cs0 = isoLocal(0, 0, 0.1, 0.19, 10.5, proj);
        const cs1 = isoLocal(0, 0, 0.15, 0.19, 10.5, proj);
        g.moveTo(cs0[0], cs0[1]).lineTo(cs1[0], cs1[1]).stroke({ color: 0x22c55e, width: 1.8 });
      }
      return g;
    }

    case 'water_fountain': {
      // Stone/steel drinking fountain pedestal
      drawIsoPrism(g, 0, 0, -0.16, -0.16, 0.16, 0.16, 0, 14, 0xcbd5e1, 0x94a3b8, 0x64748b, proj);
      // Recessed chrome basin on top
      const top = isoLocal(0, 0, 0, 0, 14.5, proj);
      g.ellipse(top[0], top[1], 7, 3.6 * ryScale).fill(0xe2e8f0).stroke({ color: 0x475569, width: 1 });
      // Tiny arched spout & cyan water drop
      g.moveTo(top[0] - 4, top[1] - 1 * zs)
        .quadraticCurveTo(top[0] - 1, top[1] - 6 * zs, top[0] + 2, top[1] - 1 * zs)
        .stroke({ color: 0x38bdf8, width: 1.4 });
      g.circle(top[0] + 2, top[1], 1.4).fill(0x0ea5e9);
      return g;
    }

    case 'traffic_light': {
      // Steel traffic signal pole with world-oriented cantilever arm and 3-lens vertical housing
      g.ellipse(0, 1 * ryScale, 7, 3.2 * ryScale).fill({ color: 0x020617, alpha: 0.3 });
      g.ellipse(0, 0, 3.8, 1.9 * ryScale).fill(0x1e293b);
      const poleTop = isoLocal(0, 0, 0, 0, 46, proj);
      const [armU, armV] = facingToArmDelta(prop.facing);
      const headPos = isoLocal(0, 0, armU, armV, 46, proj);
      if (zs > 0.05) {
        g.moveTo(0, 0).lineTo(poleTop[0], poleTop[1]).stroke({ color: 0x334155, width: 3 });
        g.moveTo(-0.6, 0).lineTo(poleTop[0] - 0.6, poleTop[1]).stroke({ color: 0x64748b, width: 1.1 });
      }
      g.moveTo(poleTop[0], poleTop[1] + 2 * zs)
        .lineTo(headPos[0], headPos[1])
        .stroke({ color: 0x334155, width: 2.4 });
      const lens = computeTrafficLightLensYs(headPos[1], zs);
      g.roundRect(headPos[0] - 3.6, lens.boxTopY, 7.2, lens.boxHeight, 1.6)
        .fill(0x0f172a)
        .stroke({ color: 0x475569, width: 1 });
      // Dim unlit lens sockets (live emissive glows are drawn in IsometricRenderer lightingLayer)
      g.circle(headPos[0], lens.redY, 1.6).fill(0x450a0a);
      g.circle(headPos[0], lens.yellowY, 1.6).fill(0x422006);
      g.circle(headPos[0], lens.greenY, 1.6).fill(0x052e16);
      return g;
    }
  }
  return assertNever(kind);
}

/**
 * Re-renders an existing parked vehicle Graphics in-place under the active CameraProjection.
 */
export function updateParkedVehicleVisual(
  g: Graphics,
  vehicle: ParkedVehicle,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  const pos = tileToWorld(vehicle.tx, vehicle.ty, 0, proj);
  g.position.set(pos.x, pos.y);
  g.zIndex = tileDepth(vehicle.tx, vehicle.ty, proj, 6.2);
  g.clear();

  renderVehicle3D(g, {
    kind: vehicle.kind,
    heading: cardinalFacingToHeading(vehicle.facing),
    baseColor: vehicle.color,
    steeringAngle: 0,
    wheelSpinPhase: 0,
    pitch: 0,
    roll: 0,
    idleJitterZ: 0,
    headlightsOn: false,
    brakeLightsOn: false,
    reverseLightsOn: false,
    camYaw: proj.yaw,
    camPitch: proj.pitch,
  });
}

/**
 * Builds a depth-sorted 3D-projected PixiJS Graphics visual for any ParkedVehicleKind,
 * sharing the exact 360°/pitch chassis, wheel, and tinted-glass renderer with the player car.
 */
export function createParkedVehicleVisual(
  vehicle: ParkedVehicle,
  proj: CameraProjection = DEFAULT_PROJECTION,
): Graphics {
  const g = new Graphics();
  updateParkedVehicleVisual(g, vehicle, proj);
  return g;
}
