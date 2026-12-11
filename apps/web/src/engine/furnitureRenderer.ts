import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { FurnitureKind, FurnitureProp } from '@precious/core';
import type { SpriteAtlas } from '../assets/spriteRegistry';
import {
  type CameraProjection,
  DEFAULT_PROJECTION,
  isNormalFacingCamera,
  tileDepth,
  tileToWorld,
} from './isoMath';
import { drawIsoPrism, isoLocal, shadeHex } from './streetscapeRenderer';

export interface FurnitureVisual {
  prop: FurnitureProp;
  /** Root display object mounted to rugLayer (if isFloorLevel) or depthLayer */
  root: Container | Sprite | Graphics;
  /** Target that receives 3-state FoW tint (TINT_VISIBLE / TINT_EXPLORED) */
  tintTarget: Sprite | Graphics;
  /** Floating label for interactive props only */
  label: Text | null;
  /** Optional live deterministic M5 appliance effect overlay (depth-sorted just above furniture) */
  effectOverlay: Graphics | null;
  /** Quantized dirty-key for skipping redundant appliance effect redraws when paused/unchanged (RND-08) */
  lastEffectKey?: string;
  /** True for flat floor props like 'rug' that render beneath actors/walls on groundPlaneContainer */
  isFloorLevel: boolean;
}

export function isAnimatedApplianceKind(kind: FurnitureKind): boolean {
  return (
    kind === 'tv' ||
    kind === 'stove' ||
    kind === 'coffee_machine' ||
    kind === 'lamp' ||
    kind === 'radio' ||
    kind === 'sink' ||
    kind === 'shower'
  );
}

/**
 * Draws deterministic live M5 appliance visual effects (TV flicker, stove glow+steam,
 * coffee steam, lamp shade glow, radio wave arcs, sink/shower water+mist) under CameraProjection.
 * Driven exclusively by `simTime` so effects freeze cleanly when paused (INV-SIM-01).
 */
export function drawApplianceEffect(
  g: Graphics,
  kind: FurnitureKind,
  simTime: number,
  seedPhase: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  g.clear();
  const ryScale = proj.sinPitch / 0.5;
  const zs = proj.zScale;
  const southVisible = isNormalFacingCamera(0, 1, proj);

  switch (kind) {
    case 'tv': {
      if (!southVisible || zs <= 0.1) break;
      const flicker =
        0.72 +
        0.16 * Math.sin(simTime * 7.3 + seedPhase) +
        0.12 * Math.sin(simTime * 19.1 + seedPhase * 2.1);
      const s0 = isoLocal(0, 0, -0.255, 0.068, 13.6, proj);
      const s1 = isoLocal(0, 0, 0.255, 0.068, 13.6, proj);
      const s2 = isoLocal(0, 0, 0.255, 0.068, 22.4, proj);
      const s3 = isoLocal(0, 0, -0.255, 0.068, 22.4, proj);
      g.poly([...s0, ...s1, ...s2, ...s3]).fill({ color: 0xbae6fd, alpha: 0.58 * flicker });

      const f0 = isoLocal(0, 0, -0.2, 0.07, 15.0, proj);
      const f1 = isoLocal(0, 0, 0.2, 0.07, 15.0, proj);
      const f2 = isoLocal(0, 0, 0.2, 0.07, 21.0, proj);
      const f3 = isoLocal(0, 0, -0.2, 0.07, 21.0, proj);
      g.poly([...f0, ...f1, ...f2, ...f3]).fill({ color: 0xe0f2fe, alpha: 0.25 * flicker });

      const scanZ = 22.0 - (((simTime * 10 + seedPhase) % 8.0) + 8.0) % 8.0;
      const l0 = isoLocal(0, 0, -0.24, 0.072, scanZ, proj);
      const l1 = isoLocal(0, 0, 0.24, 0.072, scanZ, proj);
      g.moveTo(l0[0], l0[1]).lineTo(l1[0], l1[1]).stroke({ color: 0xffffff, width: 1.1, alpha: 0.28 });

      const led = isoLocal(0, 0, 0.24, 0.07, 12.8, proj);
      g.circle(led[0], led[1], 1.1).fill(0x4ade80);
      break;
    }

    case 'stove': {
      const pulse = 0.78 + 0.22 * Math.sin(simTime * 5.2 + seedPhase);
      for (const bu of [-0.12, 0.12]) {
        const bp = isoLocal(0, 0, bu, 0.1, 14.5, proj);
        g.ellipse(bp[0], bp[1], 4.0, 2.2 * ryScale).fill({ color: 0xf97316, alpha: 0.65 * pulse });
        g.ellipse(bp[0], bp[1], 2.2, 1.2 * ryScale).fill({ color: 0xfef08a, alpha: 0.85 * pulse });
      }
      for (let i = 0; i < 4; i += 1) {
        const p = (((simTime * 0.7 + seedPhase + i * 0.25) % 1) + 1) % 1;
        const base = isoLocal(0, 0, i % 2 === 0 ? -0.1 : 0.1, 0.08, 15.5 + p * 18.0, proj);
        const sway = Math.sin(simTime * 2.8 + i * 1.9 + seedPhase) * 2.4;
        const alpha = (1 - p) * Math.min(1, p * 4) * 0.42;
        g.circle(base[0] + sway, base[1], 1.8 + p * 3.0).fill({ color: 0xf8fafc, alpha });
      }
      break;
    }

    case 'coffee_machine': {
      if (southVisible && zs > 0.1) {
        const led = isoLocal(0, 0, -0.1, 0.148, 22, proj);
        g.circle(led[0], led[1], 1.2).fill(0x22c55e);
      }
      const mugUs = [-0.08, 0, 0.08];
      for (let i = 0; i < 3; i += 1) {
        const p = (((simTime * 0.88 + seedPhase + i * 0.33) % 1) + 1) % 1;
        const base = isoLocal(0, 0, mugUs[i]!, 0.12, 17.5 + p * 15.0, proj);
        const sway = Math.sin(simTime * 2.5 + i * 2.1 + seedPhase) * 1.6;
        const alpha = (1 - p) * Math.min(1, p * 4) * 0.4;
        g.circle(base[0] + sway, base[1], 1.3 + p * 2.4).fill({ color: 0xf8fafc, alpha });
      }
      break;
    }

    case 'lamp': {
      const sBot = isoLocal(0, 0, 0, 0, 19.5, proj);
      g.ellipse(sBot[0], sBot[1], 8.2, 2.8 * ryScale).fill({ color: 0xfef08a, alpha: 0.58 });
      g.ellipse(sBot[0], sBot[1] - 3.5 * zs, 5.5, 3.2 * ryScale).fill({ color: 0xfffbeb, alpha: 0.32 });
      break;
    }

    case 'radio': {
      if (southVisible && zs > 0.1) {
        const dial = isoLocal(0, 0, 0.08, 0.132, 12.5, proj);
        g.circle(dial[0], dial[1], 1.4).fill({ color: 0xfbbf24, alpha: 0.78 });
      }
      const spk = isoLocal(0, 0, -0.1, 0.05, 18, proj);
      for (let i = 0; i < 3; i += 1) {
        const p = (((simTime * 0.9 + seedPhase + i * 0.33) % 1) + 1) % 1;
        const arcCx = spk[0];
        const arcCy = spk[1] - p * 14 * Math.max(0.25, zs);
        const arcR = 3 + p * 7;
        const startA = -Math.PI * 0.85;
        g.moveTo(arcCx + Math.cos(startA) * arcR, arcCy + Math.sin(startA) * arcR)
          .arc(arcCx, arcCy, arcR, startA, -Math.PI * 0.15)
          .stroke({
            color: i % 2 === 0 ? 0x38bdf8 : 0xfde68a,
            width: 1.2,
            alpha: (1 - p) * 0.72,
          });
      }
      break;
    }

    case 'sink': {
      const tip = isoLocal(0, 0, 0, -0.05, 17.5, proj);
      const drain = isoLocal(0, 0, 0, 0, 14.4, proj);
      g.moveTo(tip[0], tip[1])
        .lineTo(drain[0], drain[1])
        .stroke({ color: 0x38bdf8, width: 1.6, alpha: 0.85 });
      const p = (((simTime * 1.8 + seedPhase) % 1) + 1) % 1;
      g.ellipse(drain[0], drain[1], 1.4 + p * 4.5, (0.7 + p * 2.2) * ryScale).stroke({
        color: 0xe0f2fe,
        width: 1.0,
        alpha: (1 - p) * 0.8,
      });
      for (let i = 0; i < 3; i += 1) {
        const mp = (((simTime * 1.5 + seedPhase + i * 0.33) % 1) + 1) % 1;
        g.circle(drain[0] + (i - 1) * 2.2, drain[1] - (2 + mp * 7) * zs, 1.0).fill({
          color: 0xbae6fd,
          alpha: (1 - mp) * 0.55,
        });
      }
      break;
    }

    case 'shower': {
      for (let i = 0; i < 4; i += 1) {
        const p = (((simTime * 2.3 + seedPhase + i * 0.25) % 1) + 1) % 1;
        const u = -0.14 + i * 0.09;
        const v = -0.04 + (i % 2) * 0.08;
        const zTop = 31 - p * 24;
        const zBot = Math.max(3, zTop - 5.5);
        const a = isoLocal(0, 0, u, v, zTop, proj);
        const b = isoLocal(0, 0, u, v, zBot, proj);
        g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x7dd3fc, width: 1.1, alpha: 0.65 });
      }
      for (let i = 0; i < 3; i += 1) {
        const mp = (((simTime * 0.65 + seedPhase + i * 0.33) % 1) + 1) % 1;
        const u = -0.1 + i * 0.1 + Math.sin(simTime * 2.1 + i * 1.8) * 0.04;
        const base = isoLocal(0, 0, u, 0.02, 8 + mp * 22, proj);
        g.circle(base[0], base[1], 2.2 + mp * 2.6).fill({
          color: 0xe0f2fe,
          alpha: (1 - mp) * Math.min(1, mp * 4) * 0.32,
        });
      }
      break;
    }

    default:
      break;
  }
}

function assertNever(value: never): never {
  throw new Error(`Unhandled furniture kind: ${String(value)}`);
}

function drawQuad(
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

type BoxMaterial = 'wood' | 'metal' | 'ceramic' | 'fabric' | 'glass' | 'matte';

function drawContactShadow(
  g: Graphics,
  cx: number,
  cy: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  // Outer soft penumbra shifted slightly SE
  drawQuad(g, cx, cy, u0 - 0.05, v0 - 0.05, u1 + 0.09, v1 + 0.09, 0, proj).fill({
    color: 0x0f172a,
    alpha: 0.16,
  });
  // Tight contact AO directly beneath base
  drawQuad(g, cx, cy, u0, v0, u1, v1, 0, proj).fill({
    color: 0x020617,
    alpha: 0.32,
  });
}

function drawRoundContactShadow(
  g: Graphics,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  const ryScale = proj.sinPitch / 0.5;
  g.ellipse(cx + 1.5, cy + 1 * ryScale, rx + 2.8, (ry + 1.4) * ryScale).fill({
    color: 0x0f172a,
    alpha: 0.16,
  });
  g.ellipse(cx, cy + 0.5 * ryScale, rx, ry * ryScale).fill({ color: 0x020617, alpha: 0.32 });
}

function drawBox(
  g: Graphics,
  cx: number,
  cy: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  z0: number,
  z1: number,
  baseColor: number,
  material: BoxMaterial = 'matte',
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  const leftShade = material === 'metal' ? 0.78 : 0.82;
  const rightShade = material === 'metal' ? 0.58 : 0.64;

  drawIsoPrism(
    g,
    cx,
    cy,
    u0,
    v0,
    u1,
    v1,
    z0,
    z1,
    baseColor,
    shadeHex(baseColor, leftShade),
    shadeHex(baseColor, rightShade),
    proj,
  );

  // NW sunlit highlight sub-quad on top face
  const du = u1 - u0;
  const dv = v1 - v0;
  drawQuad(g, cx, cy, u0, v0, u0 + du * 0.55, v0 + dv * 0.55, z1 + 0.05, proj).fill({
    color: shadeHex(baseColor, 1.14),
    alpha: material === 'ceramic' || material === 'metal' ? 0.42 : 0.28,
  });

  // Top rim highlight bevel
  const pNW = isoLocal(cx, cy, u0, v0, z1, proj);
  const pNE = isoLocal(cx, cy, u1, v0, z1, proj);
  const pSE = isoLocal(cx, cy, u1, v1, z1, proj);
  const pSW = isoLocal(cx, cy, u0, v1, z1, proj);
  const rimAlpha = material === 'ceramic' ? 0.40 : material === 'metal' ? 0.34 : 0.22;
  g.moveTo(pSW[0], pSW[1])
    .lineTo(pNW[0], pNW[1])
    .lineTo(pNE[0], pNE[1])
    .stroke({ color: 0xffffff, width: 0.85, alpha: rimAlpha });
  g.moveTo(pSW[0], pSW[1])
    .lineTo(pSE[0], pSE[1])
    .lineTo(pNE[0], pNE[1])
    .stroke({ color: shadeHex(baseColor, 1.24), width: 0.85, alpha: 0.45 });

  // Lower-third base AO band on whichever vertical faces are visible
  const hasHeight = (z1 - z0) * proj.zScale >= 2.2;
  const southVis = isNormalFacingCamera(0, 1, proj);
  const northVis = isNormalFacingCamera(0, -1, proj);
  const eastVis = isNormalFacingCamera(1, 0, proj);
  const westVis = isNormalFacingCamera(-1, 0, proj);

  if (hasHeight) {
    const zAo = z0 + (z1 - z0) * 0.32;
    if (southVis) {
      const l0 = isoLocal(cx, cy, u0, v1, zAo, proj);
      const l1 = isoLocal(cx, cy, u1, v1, zAo, proj);
      const l2 = isoLocal(cx, cy, u1, v1, z0, proj);
      const l3 = isoLocal(cx, cy, u0, v1, z0, proj);
      g.poly([...l0, ...l1, ...l2, ...l3]).fill({ color: 0x020617, alpha: 0.13 });
    }
    if (northVis) {
      const n0 = isoLocal(cx, cy, u1, v0, zAo, proj);
      const n1 = isoLocal(cx, cy, u0, v0, zAo, proj);
      const n2 = isoLocal(cx, cy, u0, v0, z0, proj);
      const n3 = isoLocal(cx, cy, u1, v0, z0, proj);
      g.poly([...n0, ...n1, ...n2, ...n3]).fill({ color: 0x020617, alpha: 0.14 });
    }
    if (eastVis) {
      const r0 = isoLocal(cx, cy, u1, v0, zAo, proj);
      const r1 = isoLocal(cx, cy, u1, v1, zAo, proj);
      const r2 = isoLocal(cx, cy, u1, v1, z0, proj);
      const r3 = isoLocal(cx, cy, u1, v0, z0, proj);
      g.poly([...r0, ...r1, ...r2, ...r3]).fill({ color: 0x020617, alpha: 0.17 });
    }
    if (westVis) {
      const w0 = isoLocal(cx, cy, u0, v1, zAo, proj);
      const w1 = isoLocal(cx, cy, u0, v0, zAo, proj);
      const w2 = isoLocal(cx, cy, u0, v0, z0, proj);
      const w3 = isoLocal(cx, cy, u0, v1, z0, proj);
      g.poly([...w0, ...w1, ...w2, ...w3]).fill({ color: 0x020617, alpha: 0.15 });
    }

    // Crisp vertical corner crease on the front-most visible corner
    const cornerU = eastVis ? u1 : u0;
    const cornerV = southVis ? v1 : v0;
    const cTop = isoLocal(cx, cy, cornerU, cornerV, z1, proj);
    const cBot = isoLocal(cx, cy, cornerU, cornerV, z0, proj);
    g.moveTo(cTop[0], cTop[1])
      .lineTo(cBot[0], cBot[1])
      .stroke({ color: 0x020617, width: 0.8, alpha: 0.24 });
  }

  // Material micro-strokes
  if (material === 'wood') {
    const grainCol = shadeHex(baseColor, 0.70);
    for (const frac of [0.33, 0.67]) {
      const a = isoLocal(cx, cy, u0 + 0.02, v0 + dv * frac, z1 + 0.08, proj);
      const b = isoLocal(cx, cy, u1 - 0.02, v0 + dv * frac, z1 + 0.08, proj);
      g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: grainCol, width: 0.65, alpha: 0.30 });
    }
  } else if (material === 'metal') {
    const s0 = isoLocal(cx, cy, u0 + du * 0.15, v0 + dv * 0.2, z1 + 0.08, proj);
    const s1 = isoLocal(cx, cy, u0 + du * 0.75, v0 + dv * 0.8, z1 + 0.08, proj);
    g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0xffffff, width: 1.1, alpha: 0.24 });
  } else if (material === 'fabric') {
    const f0 = isoLocal(cx, cy, u0 + 0.04, v1 - 0.04, z1 + 0.08, proj);
    const f1 = isoLocal(cx, cy, u1 - 0.04, v1 - 0.04, z1 + 0.08, proj);
    g.moveTo(f0[0], f0[1]).lineTo(f1[0], f1[1]).stroke({ color: shadeHex(baseColor, 0.74), width: 0.75, alpha: 0.34 });
  } else if (material === 'glass' && hasHeight) {
    if (southVis) {
      const gl0 = isoLocal(cx, cy, u0 + du * 0.15, v1 + 0.005, z1 - 1.2, proj);
      const gl1 = isoLocal(cx, cy, u0 + du * 0.55, v1 + 0.005, z0 + 1.2, proj);
      g.moveTo(gl0[0], gl0[1]).lineTo(gl1[0], gl1[1]).stroke({ color: 0xffffff, width: 1.4, alpha: 0.36 });
    } else if (northVis) {
      const gl0 = isoLocal(cx, cy, u0 + du * 0.15, v0 - 0.005, z1 - 1.2, proj);
      const gl1 = isoLocal(cx, cy, u0 + du * 0.55, v0 - 0.005, z0 + 1.2, proj);
      g.moveTo(gl0[0], gl0[1]).lineTo(gl1[0], gl1[1]).stroke({ color: 0xffffff, width: 1.4, alpha: 0.30 });
    }
  }
}

function drawProceduralFurniture(
  g: Graphics,
  kind: FurnitureKind,
  cx: number,
  cy: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  const southVis = isNormalFacingCamera(0, 1, proj);
  const northVis = isNormalFacingCamera(0, -1, proj);
  const eastVis = isNormalFacingCamera(1, 0, proj);
  const westVis = isNormalFacingCamera(-1, 0, proj);
  const ryScale = proj.sinPitch / 0.5;
  const zs = proj.zScale;

  switch (kind) {
    case 'rug': {
      // Flat floor rug (always rendered in DEFAULT_PROJECTION on groundPlaneContainer)
      drawQuad(g, cx, cy, -0.46, -0.38, 0.47, 0.39, 0.1, proj).fill({ color: 0x020617, alpha: 0.14 });
      drawQuad(g, cx, cy, -0.44, -0.36, 0.44, 0.36, 0.3, proj)
        .fill(0x9f2d2d)
        .stroke({ color: 0x7f1d1d, width: 1.2 });
      drawQuad(g, cx, cy, -0.36, -0.28, 0.36, 0.28, 0.4, proj)
        .fill(0xb93838)
        .stroke({ color: 0xfde68a, width: 1.1 });
      for (const u of [-0.22, 0, 0.22]) {
        const a = isoLocal(cx, cy, u, -0.26, 0.45, proj);
        const b = isoLocal(cx, cy, u, 0.26, 0.45, proj);
        g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x7f1d1d, width: 0.6, alpha: 0.28 });
      }
      drawQuad(g, cx, cy, -0.18, -0.14, 0.18, 0.14, 0.5, proj)
        .fill(0xd97706)
        .stroke({ color: 0xfef3c7, width: 0.7 });
      for (const v of [-0.28, -0.14, 0, 0.14, 0.28]) {
        const l0 = isoLocal(cx, cy, -0.44, v, 0.3, proj);
        const l1 = isoLocal(cx, cy, -0.49, v, 0.3, proj);
        g.moveTo(l0[0], l0[1]).lineTo(l1[0], l1[1]).stroke({ color: 0xfef3c7, width: 1 });
        const r0 = isoLocal(cx, cy, 0.44, v, 0.3, proj);
        const r1 = isoLocal(cx, cy, 0.49, v, 0.3, proj);
        g.moveTo(r0[0], r0[1]).lineTo(r1[0], r1[1]).stroke({ color: 0xfef3c7, width: 1 });
      }
      return;
    }

    // --- 5 procedural 3D replacements for legacy fixed-angle PNGs ---
    case 'bed': {
      drawContactShadow(g, cx, cy, -0.36, -0.4, 0.36, 0.4, proj);
      // Wooden bed frame & footboard/headboard sorted cleanly
      const headBehind = tileDepth(0, -0.36, proj) <= tileDepth(0, 0.1, proj);
      const drawHeadboard = (): void => {
        drawBox(g, cx, cy, -0.37, -0.4, 0.37, -0.32, 0, 19, 0x78350f, 'wood', proj);
        drawBox(g, cx, cy, -0.33, -0.39, 0.33, -0.33, 19, 20.5, 0x92400e, 'wood', proj);
      };
      const drawBedBody = (): void => {
        // Wood base frame
        drawBox(g, cx, cy, -0.36, -0.34, 0.36, 0.38, 0, 6.5, 0x78350f, 'wood', proj);
        // White mattress
        drawBox(g, cx, cy, -0.33, -0.31, 0.33, 0.35, 6.5, 11.2, 0xf8fafc, 'fabric', proj);
        // Cozy blue duvet over lower 62% of bed + folded light-blue cuff
        drawBox(g, cx, cy, -0.34, -0.06, 0.34, 0.36, 10.6, 12.6, 0x2563eb, 'fabric', proj);
        drawBox(g, cx, cy, -0.34, -0.1, 0.34, -0.02, 11.2, 13.0, 0x93c5fd, 'fabric', proj);
        // Twin plump pillows
        drawBox(g, cx, cy, -0.28, -0.29, -0.03, -0.14, 11.2, 13.8, 0xf1f5f9, 'fabric', proj);
        drawBox(g, cx, cy, 0.03, -0.29, 0.28, -0.14, 11.2, 13.8, 0xf1f5f9, 'fabric', proj);
      };
      if (headBehind) {
        drawHeadboard();
        drawBedBody();
      } else {
        drawBedBody();
        drawHeadboard();
      }
      return;
    }

    case 'fridge': {
      drawContactShadow(g, cx, cy, -0.26, -0.24, 0.26, 0.24, proj);
      drawBox(g, cx, cy, -0.26, -0.24, 0.26, 0.24, 0, 27, 0xf1f5f9, 'metal', proj);
      if (southVis && zs > 0.1) {
        // Horizontal freezer/fridge split seam
        const s0 = isoLocal(cx, cy, -0.25, 0.244, 18.5, proj);
        const s1 = isoLocal(cx, cy, 0.25, 0.244, 18.5, proj);
        g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0x64748b, width: 1.1 });
        // Brushed chrome vertical handles (freezer + main door)
        const fh0 = isoLocal(cx, cy, 0.16, 0.248, 20.5, proj);
        const fh1 = isoLocal(cx, cy, 0.16, 0.248, 24.5, proj);
        g.moveTo(fh0[0], fh0[1]).lineTo(fh1[0], fh1[1]).stroke({ color: 0x475569, width: 1.6 });
        const mh0 = isoLocal(cx, cy, 0.16, 0.248, 10.0, proj);
        const mh1 = isoLocal(cx, cy, 0.16, 0.248, 16.8, proj);
        g.moveTo(mh0[0], mh0[1]).lineTo(mh1[0], mh1[1]).stroke({ color: 0x475569, width: 1.6 });
      } else if (northVis && zs > 0.1) {
        // Subtle rear condenser grille slats
        for (const vz of [6, 10, 14, 18]) {
          const a = isoLocal(cx, cy, -0.18, -0.244, vz, proj);
          const b = isoLocal(cx, cy, 0.18, -0.244, vz, proj);
          g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x475569, width: 0.9, alpha: 0.55 });
        }
      }
      return;
    }

    case 'sofa': {
      drawContactShadow(g, cx, cy, -0.38, -0.24, 0.38, 0.24, proj);
      const sofaParts: Array<{ depth: number; draw: () => void }> = [
        {
          depth: tileDepth(0, -0.19, proj),
          draw: () => drawBox(g, cx, cy, -0.38, -0.24, 0.38, -0.12, 2, 17.5, 0x334155, 'fabric', proj),
        },
        {
          depth: tileDepth(0, 0.04, proj),
          draw: () => {
            drawBox(g, cx, cy, -0.32, -0.12, 0.32, 0.22, 2, 7.2, 0x475569, 'fabric', proj);
            // Twin plush seat cushions
            drawBox(g, cx, cy, -0.31, -0.11, -0.01, 0.21, 7.2, 10.0, 0x64748b, 'fabric', proj);
            drawBox(g, cx, cy, 0.01, -0.11, 0.31, 0.21, 7.2, 10.0, 0x64748b, 'fabric', proj);
          },
        },
        {
          depth: tileDepth(-0.34, 0.04, proj),
          draw: () => drawBox(g, cx, cy, -0.39, -0.16, -0.30, 0.23, 2, 13.2, 0x334155, 'fabric', proj),
        },
        {
          depth: tileDepth(0.34, 0.04, proj),
          draw: () => drawBox(g, cx, cy, 0.30, -0.16, 0.39, 0.23, 2, 13.2, 0x334155, 'fabric', proj),
        },
      ];
      sofaParts.sort((a, b) => a.depth - b.depth);
      for (const p of sofaParts) {
        p.draw();
      }
      return;
    }

    case 'table': {
      drawContactShadow(g, cx, cy, -0.32, -0.24, 0.32, 0.24, proj);
      for (const [lu, lv] of [
        [-0.28, -0.2],
        [0.23, -0.2],
        [-0.28, 0.16],
        [0.23, 0.16],
      ] as const) {
        drawBox(g, cx, cy, lu, lv, lu + 0.05, lv + 0.05, 0, 11, 0x78350f, 'wood', proj);
      }
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 11, 13.8, 0xb45309, 'wood', proj);
      // Warm woven table runner accent
      drawQuad(g, cx, cy, -0.1, -0.24, 0.1, 0.24, 14.0, proj).fill({ color: 0xfef3c7, alpha: 0.65 });
      return;
    }

    case 'shower': {
      drawContactShadow(g, cx, cy, -0.34, -0.34, 0.34, 0.34, proj);
      // White ceramic shower tray + dark drain
      drawBox(g, cx, cy, -0.34, -0.34, 0.34, 0.34, 0, 3.2, 0xf8fafc, 'ceramic', proj);
      drawQuad(g, cx, cy, -0.28, -0.28, 0.28, 0.28, 3.3, proj).fill(0xe2e8f0);
      const drain = isoLocal(cx, cy, 0, 0, 3.4, proj);
      g.circle(drain[0], drain[1], 1.6).fill(0x475569);
      // Chrome riser pipe & overhead showerhead
      if (zs > 0.05) {
        const rBot = isoLocal(cx, cy, 0, -0.26, 3.2, proj);
        const rTop = isoLocal(cx, cy, 0, -0.26, 33, proj);
        const rHead = isoLocal(cx, cy, 0, -0.08, 32, proj);
        g.moveTo(rBot[0], rBot[1])
          .lineTo(rTop[0], rTop[1])
          .lineTo(rHead[0], rHead[1])
          .stroke({ color: 0x94a3b8, width: 2.0 });
        g.ellipse(rHead[0], rHead[1], 3.4, 1.8 * ryScale).fill(0xcbd5e1).stroke({ color: 0x475569, width: 0.8 });
      }
      // Glass enclosure front/side panes drawn in depth order
      if (zs > 0.08) {
        const glassPanes: Array<{ depth: number; draw: () => void }> = [];
        if (southVis) {
          glassPanes.push({
            depth: tileDepth(0, 0.32, proj),
            draw: () => {
              const p0 = isoLocal(cx, cy, -0.32, 0.32, 3.2, proj);
              const p1 = isoLocal(cx, cy, 0.32, 0.32, 3.2, proj);
              const p2 = isoLocal(cx, cy, 0.32, 0.32, 32, proj);
              const p3 = isoLocal(cx, cy, -0.32, 0.32, 32, proj);
              g.poly([...p0, ...p1, ...p2, ...p3])
                .fill({ color: 0xbae6fd, alpha: 0.28 })
                .stroke({ color: 0x94a3b8, width: 0.9, alpha: 0.7 });
            },
          });
        }
        if (eastVis) {
          glassPanes.push({
            depth: tileDepth(0.32, 0, proj),
            draw: () => {
              const p0 = isoLocal(cx, cy, 0.32, -0.32, 3.2, proj);
              const p1 = isoLocal(cx, cy, 0.32, 0.32, 3.2, proj);
              const p2 = isoLocal(cx, cy, 0.32, 0.32, 32, proj);
              const p3 = isoLocal(cx, cy, 0.32, -0.32, 32, proj);
              g.poly([...p0, ...p1, ...p2, ...p3])
                .fill({ color: 0xbae6fd, alpha: 0.24 })
                .stroke({ color: 0x94a3b8, width: 0.9, alpha: 0.7 });
            },
          });
        }
        if (westVis) {
          glassPanes.push({
            depth: tileDepth(-0.32, 0, proj),
            draw: () => {
              const p0 = isoLocal(cx, cy, -0.32, -0.32, 3.2, proj);
              const p1 = isoLocal(cx, cy, -0.32, 0.32, 3.2, proj);
              const p2 = isoLocal(cx, cy, -0.32, 0.32, 32, proj);
              const p3 = isoLocal(cx, cy, -0.32, -0.32, 32, proj);
              g.poly([...p0, ...p1, ...p2, ...p3])
                .fill({ color: 0xbae6fd, alpha: 0.24 })
                .stroke({ color: 0x94a3b8, width: 0.9, alpha: 0.7 });
            },
          });
        }
        glassPanes.sort((a, b) => a.depth - b.depth);
        for (const pane of glassPanes) {
          pane.draw();
        }
      }
      return;
    }

    case 'stove': {
      drawContactShadow(g, cx, cy, -0.3, -0.28, 0.3, 0.28, proj);
      drawBox(g, cx, cy, -0.3, -0.28, 0.3, 0.28, 0, 14, 0xe2e8f0, 'metal', proj);
      drawQuad(g, cx, cy, -0.27, -0.25, 0.27, 0.25, 14.2, proj).fill(0x334155);
      for (const [bu, bv] of [
        [-0.12, -0.1],
        [0.12, -0.1],
        [-0.12, 0.1],
        [0.12, 0.1],
      ] as const) {
        const bp = isoLocal(cx, cy, bu, bv, 14.4, proj);
        g.ellipse(bp[0], bp[1], 3.3, 1.8 * ryScale).fill(0x0f172a).stroke({ color: 0x64748b, width: 0.8 });
        g.ellipse(bp[0], bp[1], 1.5, 0.8 * ryScale).fill(0x475569);
      }
      if (southVis && zs > 0.1) {
        const g0 = isoLocal(cx, cy, -0.2, 0.285, 10, proj);
        const g1 = isoLocal(cx, cy, 0.2, 0.285, 10, proj);
        const g2 = isoLocal(cx, cy, 0.2, 0.285, 3, proj);
        const g3 = isoLocal(cx, cy, -0.2, 0.285, 3, proj);
        g.poly([...g0, ...g1, ...g2, ...g3]).fill(0x1e293b).stroke({ color: 0x475569, width: 0.7 });
        const gl0 = isoLocal(cx, cy, -0.14, 0.288, 9.2, proj);
        const gl1 = isoLocal(cx, cy, 0.04, 0.288, 4.2, proj);
        g.moveTo(gl0[0], gl0[1]).lineTo(gl1[0], gl1[1]).stroke({ color: 0x94a3b8, width: 1.1, alpha: 0.45 });
        const h0 = isoLocal(cx, cy, -0.18, 0.29, 11.4, proj);
        const h1 = isoLocal(cx, cy, 0.18, 0.29, 11.4, proj);
        g.moveTo(h0[0], h0[1]).lineTo(h1[0], h1[1]).stroke({ color: 0xf8fafc, width: 1.3 });
        for (const ku of [-0.18, -0.06, 0.06, 0.18]) {
          const kp = isoLocal(cx, cy, ku, 0.29, 13.1, proj);
          g.circle(kp[0], kp[1], 0.9).fill(0x334155);
        }
      }
      return;
    }

    case 'sink': {
      drawContactShadow(g, cx, cy, -0.28, -0.24, 0.28, 0.24, proj);
      drawBox(g, cx, cy, -0.28, -0.24, 0.28, 0.24, 0, 12, 0xcbd5e1, 'matte', proj);
      if (southVis && zs > 0.1) {
        const s0 = isoLocal(cx, cy, 0, 0.245, 1.5, proj);
        const s1 = isoLocal(cx, cy, 0, 0.245, 11, proj);
        g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0x64748b, width: 0.9 });
      }
      drawBox(g, cx, cy, -0.3, -0.26, 0.3, 0.26, 12, 14.2, 0xf8fafc, 'ceramic', proj);
      drawQuad(g, cx, cy, -0.18, -0.14, 0.18, 0.14, 14.3, proj)
        .fill(0x94a3b8)
        .stroke({ color: 0x64748b, width: 0.7 });
      const drain = isoLocal(cx, cy, 0, 0, 14.4, proj);
      g.circle(drain[0], drain[1], 1.2).fill(0x334155);
      const fBase = isoLocal(cx, cy, 0, -0.18, 14, proj);
      const fTop = isoLocal(cx, cy, 0, -0.18, 19, proj);
      const fTip = isoLocal(cx, cy, 0, -0.05, 17.5, proj);
      g.moveTo(fBase[0], fBase[1])
        .lineTo(fTop[0], fTop[1])
        .lineTo(fTip[0], fTip[1])
        .stroke({ color: 0x64748b, width: 2.1 });
      g.moveTo(fBase[0] - 0.5, fBase[1])
        .lineTo(fTop[0] - 0.5, fTop[1])
        .stroke({ color: 0xf8fafc, width: 0.8, alpha: 0.7 });
      return;
    }

    case 'toilet': {
      drawContactShadow(g, cx, cy, -0.22, -0.28, 0.22, 0.22, proj);
      const tankBehind = tileDepth(0, -0.19, proj) <= tileDepth(0, 0.06, proj);
      const drawTank = (): void => {
        drawBox(g, cx, cy, -0.22, -0.28, 0.22, -0.1, 0, 16, 0xf1f5f9, 'ceramic', proj);
        if (southVis && zs > 0.1) {
          const lv0 = isoLocal(cx, cy, 0.16, -0.095, 14.2, proj);
          const lv1 = isoLocal(cx, cy, 0.22, -0.095, 14.2, proj);
          g.moveTo(lv0[0], lv0[1]).lineTo(lv1[0], lv1[1]).stroke({ color: 0x94a3b8, width: 1.4 });
        }
      };
      const drawBowl = (): void => {
        drawBox(g, cx, cy, -0.18, -0.1, 0.18, 0.22, 0, 8, 0xe2e8f0, 'ceramic', proj);
        const seat = isoLocal(cx, cy, 0, 0.06, 8.5, proj);
        g.ellipse(seat[0], seat[1], 7.5, 4.4 * ryScale).fill(0xf8fafc).stroke({ color: 0x94a3b8, width: 1 });
        g.ellipse(seat[0], seat[1], 4.2, 2.4 * ryScale).fill(0x94a3b8);
        g.ellipse(seat[0] - 2.2, seat[1] - 1.2 * ryScale, 2.2, 0.9 * ryScale).fill({
          color: 0xffffff,
          alpha: 0.6,
        });
      };
      if (tankBehind) {
        drawTank();
        drawBowl();
      } else {
        drawBowl();
        drawTank();
      }
      return;
    }

    case 'counter': {
      drawContactShadow(g, cx, cy, -0.34, -0.26, 0.34, 0.26, proj);
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 0, 13, 0x8d5b34, 'wood', proj);
      if (southVis && zs > 0.1) {
        for (const u of [-0.11, 0.11]) {
          const a = isoLocal(cx, cy, u, 0.265, 2, proj);
          const b = isoLocal(cx, cy, u, 0.265, 12.2, proj);
          g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x451a03, width: 0.85, alpha: 0.55 });
        }
      }
      drawBox(g, cx, cy, -0.38, -0.3, 0.38, 0.3, 13, 15.5, 0xe2e8f0, 'ceramic', proj);
      return;
    }

    case 'cabinet': {
      drawContactShadow(g, cx, cy, -0.3, -0.24, 0.3, 0.24, proj);
      drawBox(g, cx, cy, -0.3, -0.24, 0.3, 0.24, 0, 20, 0x92400e, 'wood', proj);
      if (southVis && zs > 0.1) {
        for (const [du0, du1] of [
          [-0.25, -0.04],
          [0.04, 0.25],
        ] as const) {
          const p0 = isoLocal(cx, cy, du0, 0.245, 3, proj);
          const p1 = isoLocal(cx, cy, du1, 0.245, 3, proj);
          const p2 = isoLocal(cx, cy, du1, 0.245, 17.5, proj);
          const p3 = isoLocal(cx, cy, du0, 0.245, 17.5, proj);
          g.poly([...p0, ...p1, ...p2, ...p3]).stroke({ color: 0x451a03, width: 0.8, alpha: 0.5 });
        }
        const s0 = isoLocal(cx, cy, 0, 0.246, 2, proj);
        const s1 = isoLocal(cx, cy, 0, 0.246, 18.5, proj);
        g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0x451a03, width: 1.2 });
        const h1 = isoLocal(cx, cy, -0.06, 0.25, 11, proj);
        const h2 = isoLocal(cx, cy, 0.06, 0.25, 11, proj);
        g.circle(h1[0], h1[1], 1.2).fill(0xfbbf24);
        g.circle(h2[0], h2[1], 1.2).fill(0xfbbf24);
      } else if (northVis && zs > 0.1) {
        const b0 = isoLocal(cx, cy, -0.24, -0.244, 3, proj);
        const b1 = isoLocal(cx, cy, 0.24, -0.244, 3, proj);
        const b2 = isoLocal(cx, cy, 0.24, -0.244, 17, proj);
        const b3 = isoLocal(cx, cy, -0.24, -0.244, 17, proj);
        g.poly([...b0, ...b1, ...b2, ...b3]).stroke({ color: 0x451a03, width: 0.75, alpha: 0.4 });
      }
      return;
    }

    case 'wardrobe': {
      drawContactShadow(g, cx, cy, -0.32, -0.24, 0.32, 0.24, proj);
      drawBox(g, cx, cy, -0.32, -0.24, 0.32, 0.24, 0, 27, 0x78350f, 'wood', proj);
      drawBox(g, cx, cy, -0.35, -0.27, 0.35, 0.27, 27, 29.2, 0x92400e, 'wood', proj);
      if (southVis && zs > 0.1) {
        for (const [du0, du1] of [
          [-0.27, -0.04],
          [0.04, 0.27],
        ] as const) {
          const p0 = isoLocal(cx, cy, du0, 0.245, 3.5, proj);
          const p1 = isoLocal(cx, cy, du1, 0.245, 3.5, proj);
          const p2 = isoLocal(cx, cy, du1, 0.245, 24.5, proj);
          const p3 = isoLocal(cx, cy, du0, 0.245, 24.5, proj);
          g.poly([...p0, ...p1, ...p2, ...p3]).stroke({ color: 0x451a03, width: 0.85, alpha: 0.5 });
        }
        const m0 = isoLocal(cx, cy, 0, 0.246, 2, proj);
        const m1 = isoLocal(cx, cy, 0, 0.246, 26, proj);
        g.moveTo(m0[0], m0[1]).lineTo(m1[0], m1[1]).stroke({ color: 0x451a03, width: 1.2 });
        const k1 = isoLocal(cx, cy, -0.06, 0.25, 14, proj);
        const k2 = isoLocal(cx, cy, 0.06, 0.25, 14, proj);
        g.circle(k1[0], k1[1], 1.3).fill(0xfacc15);
        g.circle(k2[0], k2[1], 1.3).fill(0xfacc15);
      } else if (northVis && zs > 0.1) {
        const s0 = isoLocal(cx, cy, 0, -0.244, 2, proj);
        const s1 = isoLocal(cx, cy, 0, -0.244, 25, proj);
        g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0x451a03, width: 0.8, alpha: 0.45 });
      }
      return;
    }

    case 'bookshelf': {
      drawContactShadow(g, cx, cy, -0.32, -0.18, 0.32, 0.18, proj);
      drawBox(g, cx, cy, -0.32, -0.18, 0.32, 0.18, 0, 26, 0x7c2d12, 'wood', proj);
      if (southVis && zs > 0.1) {
        const bookColors = [0xdc2626, 0x2563eb, 0x16a34a, 0xd97706, 0x7c3aed, 0xfef3c7];
        for (const [tierIdx, z] of [6, 13, 20].entries()) {
          const n0 = isoLocal(cx, cy, -0.27, 0.186, z + 5.1, proj);
          const n1 = isoLocal(cx, cy, 0.27, 0.186, z + 5.1, proj);
          const n2 = isoLocal(cx, cy, 0.27, 0.186, z - 0.3, proj);
          const n3 = isoLocal(cx, cy, -0.27, 0.186, z - 0.3, proj);
          g.poly([...n0, ...n1, ...n2, ...n3]).fill(0x2e1005);

          for (let b = 0; b < 5; b += 1) {
            const u0 = -0.25 + b * 0.1;
            const u1 = u0 + 0.085;
            const bh = 3.8 + ((b + tierIdx) % 3) * 0.55;
            const p0 = isoLocal(cx, cy, u0, 0.19, z + bh, proj);
            const p1 = isoLocal(cx, cy, u1, 0.19, z + bh, proj);
            const p2 = isoLocal(cx, cy, u1, 0.19, z, proj);
            const p3 = isoLocal(cx, cy, u0, 0.19, z, proj);
            g.poly([...p0, ...p1, ...p2, ...p3]).fill(bookColors[(b + tierIdx * 2) % bookColors.length]!);
          }
          const l0 = isoLocal(cx, cy, -0.28, 0.192, z - 0.3, proj);
          const l1 = isoLocal(cx, cy, 0.28, 0.192, z - 0.3, proj);
          g.moveTo(l0[0], l0[1]).lineTo(l1[0], l1[1]).stroke({ color: 0xb45309, width: 1.1 });
        }
      } else if (northVis && zs > 0.1) {
        const b0 = isoLocal(cx, cy, -0.26, -0.184, 3, proj);
        const b1 = isoLocal(cx, cy, 0.26, -0.184, 3, proj);
        const b2 = isoLocal(cx, cy, 0.26, -0.184, 23, proj);
        const b3 = isoLocal(cx, cy, -0.26, -0.184, 23, proj);
        g.poly([...b0, ...b1, ...b2, ...b3]).stroke({ color: 0x451a03, width: 0.8, alpha: 0.45 });
      }
      return;
    }

    case 'tv': {
      drawContactShadow(g, cx, cy, -0.32, -0.2, 0.32, 0.2, proj);
      drawBox(g, cx, cy, -0.32, -0.2, 0.32, 0.2, 0, 9, 0x334155, 'matte', proj);
      drawBox(g, cx, cy, -0.06, -0.05, 0.06, 0.05, 9, 12, 0x1e293b, 'metal', proj);
      drawBox(g, cx, cy, -0.3, -0.06, 0.3, 0.06, 12, 24, 0x0f172a, 'metal', proj);
      if (southVis && zs > 0.1) {
        const s0 = isoLocal(cx, cy, -0.26, 0.065, 22.5, proj);
        const s1 = isoLocal(cx, cy, 0.26, 0.065, 22.5, proj);
        const s2 = isoLocal(cx, cy, 0.26, 0.065, 13.5, proj);
        const s3 = isoLocal(cx, cy, -0.26, 0.065, 13.5, proj);
        g.poly([...s0, ...s1, ...s2, ...s3]).fill(0x1e3a5f);
        const gl0 = isoLocal(cx, cy, -0.20, 0.068, 22, proj);
        const gl1 = isoLocal(cx, cy, 0.04, 0.068, 14, proj);
        g.moveTo(gl0[0], gl0[1]).lineTo(gl1[0], gl1[1]).stroke({ color: 0x7dd3fc, width: 2.2, alpha: 0.35 });
        const led = isoLocal(cx, cy, 0.24, 0.068, 12.8, proj);
        g.circle(led[0], led[1], 0.8).fill(0x22c55e);
      } else if (northVis && zs > 0.1) {
        for (const vz of [15, 18, 21]) {
          const a = isoLocal(cx, cy, -0.18, -0.064, vz, proj);
          const b = isoLocal(cx, cy, 0.18, -0.064, vz, proj);
          g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x334155, width: 0.85, alpha: 0.7 });
        }
      }
      return;
    }

    case 'radio': {
      drawContactShadow(g, cx, cy, -0.22, -0.2, 0.22, 0.2, proj);
      drawBox(g, cx, cy, -0.22, -0.2, 0.22, 0.2, 0, 9, 0x92400e, 'wood', proj);
      drawBox(g, cx, cy, -0.18, -0.12, 0.18, 0.12, 9, 16, 0xb45309, 'wood', proj);
      if (southVis && zs > 0.1) {
        for (let i = 0; i < 3; i += 1) {
          const z = 11 + i * 1.6;
          const g0 = isoLocal(cx, cy, -0.14, 0.126, z, proj);
          const g1 = isoLocal(cx, cy, -0.02, 0.126, z, proj);
          g.moveTo(g0[0], g0[1]).lineTo(g1[0], g1[1]).stroke({ color: 0x451a03, width: 0.85 });
        }
        const dial = isoLocal(cx, cy, 0.08, 0.13, 12.5, proj);
        g.circle(dial[0], dial[1], 1.9).fill(0xfef3c7).stroke({ color: 0x78350f, width: 0.6 });
      }
      const a0 = isoLocal(cx, cy, -0.12, -0.08, 16, proj);
      const a1 = isoLocal(cx, cy, -0.24, -0.16, 25, proj);
      g.moveTo(a0[0], a0[1]).lineTo(a1[0], a1[1]).stroke({ color: 0xcbd5e1, width: 1.2 });
      g.circle(a1[0], a1[1], 1).fill(0xf8fafc);
      return;
    }

    case 'desk': {
      drawContactShadow(g, cx, cy, -0.36, -0.24, 0.34, 0.22, proj);
      drawBox(g, cx, cy, -0.36, -0.24, -0.16, 0.22, 0, 12, 0x78350f, 'wood', proj);
      if (southVis && zs > 0.1) {
        for (const z of [4, 8.5]) {
          const dp0 = isoLocal(cx, cy, -0.30, 0.226, z, proj);
          const dp1 = isoLocal(cx, cy, -0.22, 0.226, z, proj);
          g.moveTo(dp0[0], dp0[1]).lineTo(dp1[0], dp1[1]).stroke({ color: 0xfbbf24, width: 1 });
        }
      }
      drawBox(g, cx, cy, 0.24, -0.22, 0.34, 0.22, 0, 12, 0x78350f, 'wood', proj);
      drawBox(g, cx, cy, -0.38, -0.26, 0.38, 0.26, 12, 14, 0xb45309, 'wood', proj);
      const drawMonitor = (): void => {
        drawBox(g, cx, cy, -0.14, -0.14, 0.14, -0.06, 14, 21, 0x1e293b, 'metal', proj);
        if (southVis && zs > 0.1) {
          const m0 = isoLocal(cx, cy, -0.11, -0.056, 20, proj);
          const m1 = isoLocal(cx, cy, 0.11, -0.056, 20, proj);
          const m2 = isoLocal(cx, cy, 0.11, -0.056, 15.2, proj);
          const m3 = isoLocal(cx, cy, -0.11, -0.056, 15.2, proj);
          g.poly([...m0, ...m1, ...m2, ...m3]).fill(0x38bdf8);
        }
      };
      const drawDeskAccessories = (): void => {
        drawQuad(g, cx, cy, -0.12, 0.04, 0.10, 0.14, 14.3, proj).fill(0x475569);
        drawQuad(g, cx, cy, 0.14, -0.04, 0.3, 0.14, 14.3, proj).fill(0xf8fafc);
      };
      const monitorBehindAccessories = tileDepth(0, -0.10, proj) <= tileDepth(0, 0.08, proj);
      if (monitorBehindAccessories) {
        drawMonitor();
        drawDeskAccessories();
      } else {
        drawDeskAccessories();
        drawMonitor();
      }
      return;
    }

    case 'cash_register': {
      drawContactShadow(g, cx, cy, -0.34, -0.26, 0.34, 0.26, proj);
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 0, 13, 0x475569, 'matte', proj);
      drawBox(g, cx, cy, -0.36, -0.28, 0.36, 0.28, 13, 15, 0x94a3b8, 'ceramic', proj);
      drawBox(g, cx, cy, -0.16, -0.14, 0.16, 0.14, 15, 20, 0x1e293b, 'metal', proj);
      drawBox(g, cx, cy, -0.1, -0.12, 0.1, -0.04, 20, 24, 0x38bdf8, 'glass', proj);
      drawQuad(g, cx, cy, 0.08, -0.06, 0.15, 0.06, 20.5, proj).fill(0xf8fafc);
      return;
    }

    case 'display_shelf': {
      drawContactShadow(g, cx, cy, -0.32, -0.2, 0.32, 0.2, proj);
      drawBox(g, cx, cy, -0.32, -0.2, 0.32, 0.2, 0, 23, 0xe2e8f0, 'metal', proj);
      if (southVis && zs > 0.1) {
        const itemColors = [0xef4444, 0x22c55e, 0xf59e0b, 0x3b82f6, 0xec4899];
        for (const [row, z] of [5, 11, 17].entries()) {
          const b0 = isoLocal(cx, cy, -0.28, 0.205, z + 4.2, proj);
          const b1 = isoLocal(cx, cy, 0.28, 0.205, z + 4.2, proj);
          const b2 = isoLocal(cx, cy, 0.28, 0.205, z - 0.3, proj);
          const b3 = isoLocal(cx, cy, -0.28, 0.205, z - 0.3, proj);
          g.poly([...b0, ...b1, ...b2, ...b3]).fill({ color: 0x334155, alpha: 0.45 });

          for (let i = 0; i < 4; i += 1) {
            const u0 = -0.26 + i * 0.135;
            const u1 = u0 + 0.105;
            const p0 = isoLocal(cx, cy, u0, 0.21, z + 3.8, proj);
            const p1 = isoLocal(cx, cy, u1, 0.21, z + 3.8, proj);
            const p2 = isoLocal(cx, cy, u1, 0.21, z, proj);
            const p3 = isoLocal(cx, cy, u0, 0.21, z, proj);
            g.poly([...p0, ...p1, ...p2, ...p3]).fill(itemColors[(i + row) % itemColors.length]!);
          }
          const s0 = isoLocal(cx, cy, -0.29, 0.212, z - 0.2, proj);
          const s1 = isoLocal(cx, cy, 0.29, 0.212, z - 0.2, proj);
          g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0xf8fafc, width: 1 });
        }
      }
      return;
    }

    case 'chair': {
      drawContactShadow(g, cx, cy, -0.18, -0.18, 0.18, 0.18, proj);
      for (const [lu, lv] of [
        [-0.16, -0.16],
        [0.14, -0.16],
        [-0.16, 0.14],
        [0.14, 0.14],
      ] as const) {
        drawBox(g, cx, cy, lu, lv, lu + 0.05, lv + 0.05, 0, 8, 0x78350f, 'wood', proj);
      }
      // Backrest sits strictly above the seat (z = 10.5..19 vs 8..10.5), so drawing the lower
      // seat first prevents seat-over-backrest occlusion at steep/top-down pitches (zScale -> 0).
      drawBox(g, cx, cy, -0.18, -0.18, 0.18, 0.18, 8, 10.5, 0xb45309, 'fabric', proj);
      drawBox(g, cx, cy, -0.18, -0.18, 0.18, -0.11, 10.5, 19, 0x92400e, 'wood', proj);
      return;
    }

    case 'lamp': {
      drawRoundContactShadow(g, cx, cy, 6.5, 3.4, proj);
      const base = isoLocal(cx, cy, 0, 0, 0.5, proj);
      g.ellipse(base[0], base[1], 6, 3.2 * ryScale).fill(0x78350f).stroke({ color: 0xd97706, width: 0.7 });
      const p0 = isoLocal(cx, cy, 0, 0, 1, proj);
      const p1 = isoLocal(cx, cy, 0, 0, 21, proj);
      if (zs > 0.05) {
        g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]).stroke({ color: 0xb45309, width: 2.3 });
        g.moveTo(p0[0] - 0.5, p0[1]).lineTo(p1[0] - 0.5, p1[1]).stroke({ color: 0xfde68a, width: 0.7, alpha: 0.65 });
      }
      const sTop = isoLocal(cx, cy, 0, 0, 27, proj);
      const sBot = isoLocal(cx, cy, 0, 0, 19.5, proj);
      if (zs > 0.15) {
        g.poly([
          sTop[0] - 5, sTop[1],
          sTop[0] + 5, sTop[1],
          sBot[0] + 8, sBot[1],
          sBot[0] - 8, sBot[1],
        ])
          .fill(0xfef3c7)
          .stroke({ color: 0xd97706, width: 1 });
        g.ellipse(sBot[0], sBot[1], 7.5, 2.2 * ryScale).fill({ color: 0xfde68a, alpha: 0.45 });
        g.circle(sTop[0], sTop[1] - 1.5 * zs, 1.3).fill(0xd97706);
      } else {
        g.circle(sTop[0], sTop[1], 7.8).fill(0xfef3c7).stroke({ color: 0xd97706, width: 1 });
        g.circle(sTop[0], sTop[1], 2.2).fill(0xd97706);
      }
      return;
    }

    case 'medical_bed': {
      drawContactShadow(g, cx, cy, -0.38, -0.24, 0.38, 0.24, proj);
      const headBehind = zs > 0.12 && tileDepth(-0.365, 0, proj) <= tileDepth(0, 0, proj);
      const drawHead = (): void => {
        drawBox(g, cx, cy, -0.39, -0.23, -0.34, 0.23, 7, 17, 0xcbd5e1, 'metal', proj);
      };
      const drawBody = (): void => {
        drawBox(g, cx, cy, -0.38, -0.24, 0.38, 0.24, 0, 7, 0x94a3b8, 'metal', proj);
        drawBox(g, cx, cy, -0.36, -0.22, 0.36, 0.22, 7, 11.5, 0xf8fafc, 'fabric', proj);
        drawBox(g, cx, cy, -0.02, -0.22, 0.36, 0.22, 11.5, 12.8, 0x14b8a6, 'fabric', proj);
        drawBox(g, cx, cy, -0.32, -0.14, -0.14, 0.14, 11.5, 13.8, 0xe2e8f0, 'fabric', proj);
      };
      if (headBehind) {
        drawHead();
        drawBody();
      } else {
        drawBody();
        drawHead();
      }
      return;
    }

    case 'coffee_machine': {
      drawContactShadow(g, cx, cy, -0.32, -0.24, 0.32, 0.24, proj);
      drawBox(g, cx, cy, -0.32, -0.24, 0.32, 0.24, 0, 13, 0x78350f, 'wood', proj);
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 13, 15, 0xd6d3d1, 'ceramic', proj);
      drawBox(g, cx, cy, -0.22, -0.16, 0.2, 0.14, 15, 24, 0x94a3b8, 'metal', proj);
      drawBox(g, cx, cy, -0.18, -0.12, 0.16, 0.1, 24, 25.5, 0x475569, 'metal', proj);
      if (southVis && zs > 0.1) {
        const gauge = isoLocal(cx, cy, 0, 0.145, 21.5, proj);
        g.circle(gauge[0], gauge[1], 1.3).fill(0xf8fafc).stroke({ color: 0x334155, width: 0.5 });
        for (const mu of [-0.08, 0.08]) {
          const mp = isoLocal(cx, cy, mu, 0.12, 16.5, proj);
          g.circle(mp[0], mp[1], 1.8).fill(0xf8fafc).stroke({ color: 0x94a3b8, width: 0.5 });
        }
      }
      return;
    }

    case 'pastry_case': {
      drawContactShadow(g, cx, cy, -0.34, -0.24, 0.34, 0.24, proj);
      drawBox(g, cx, cy, -0.34, -0.24, 0.34, 0.24, 0, 11, 0xb45309, 'wood', proj);
      drawBox(g, cx, cy, -0.32, -0.22, 0.32, 0.22, 11, 19, 0xbae6fd, 'glass', proj);
      for (const [pu, pv] of [
        [-0.16, -0.04],
        [0, -0.02],
        [0.16, 0.04],
      ] as const) {
        const pp = isoLocal(cx, cy, pu, pv, 13.5, proj);
        g.ellipse(pp[0], pp[1], 3.3, 2.0 * ryScale).fill(0xd97706);
        g.ellipse(pp[0] - 0.8, pp[1] - 0.5 * ryScale, 1.4, 0.8 * ryScale).fill(0xfde68a);
      }
      return;
    }

    case 'dining_table': {
      drawContactShadow(g, cx, cy, -0.3, -0.24, 0.3, 0.24, proj);
      for (const [lu, lv] of [
        [-0.28, -0.22],
        [0.24, -0.22],
        [-0.28, 0.18],
        [0.24, 0.18],
      ] as const) {
        drawBox(g, cx, cy, lu, lv, lu + 0.05, lv + 0.05, 0, 11, 0x78350f, 'wood', proj);
      }
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 11, 13.5, 0xb45309, 'wood', proj);
      for (const [pu, pv] of [
        [-0.14, 0],
        [0.14, 0],
      ] as const) {
        const pp = isoLocal(cx, cy, pu, pv, 14, proj);
        g.ellipse(pp[0], pp[1], 4.8, 2.6 * ryScale).fill({ color: 0xfef3c7, alpha: 0.45 });
        g.ellipse(pp[0], pp[1], 3.4, 1.8 * ryScale).fill(0xf8fafc).stroke({ color: 0xcbd5e1, width: 0.7 });
      }
      return;
    }

    case 'plant_pot': {
      drawRoundContactShadow(g, cx, cy, 7.5, 3.8, proj);
      drawBox(g, cx, cy, -0.16, -0.16, 0.16, 0.16, 0, 10, 0xc2410c, 'ceramic', proj);
      drawBox(g, cx, cy, -0.18, -0.18, 0.18, 0.18, 8.8, 10.4, 0xd95b26, 'ceramic', proj);
      drawQuad(g, cx, cy, -0.14, -0.14, 0.14, 0.14, 10.5, proj).fill(0x451a03);
      const c0 = isoLocal(cx, cy, 0, 0, 16, proj);
      const c1 = isoLocal(cx, cy, -0.1, 0.05, 19, proj);
      const c2 = isoLocal(cx, cy, 0.1, -0.05, 20, proj);
      const c3 = isoLocal(cx, cy, 0, 0, 23, proj);
      g.circle(c0[0], c0[1], 6.6).fill(0x14532d);
      g.circle(c1[0], c1[1], 5.3).fill(0x16a34a);
      g.circle(c2[0], c2[1], 5.3).fill(0x22c55e);
      g.circle(c3[0], c3[1], 4.3).fill(0x4ade80);
      g.circle(c3[0] - 1.5, c3[1] - 1.5 * zs, 2.1).fill(0x86efac);
      return;
    }

    default:
      assertNever(kind);
  }
}

/**
 * Re-projects a non-floor-level furniture visual in-place when camera yaw/pitch changes.
 */
export function updateFurnitureVisual(
  visual: FurnitureVisual,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  if (visual.isFloorLevel) {
    // Rugs live on groundPlaneContainer (O(1) GPU transform) — zero redraw needed
    return;
  }
  const { prop } = visual;
  const pos = tileToWorld(prop.tx, prop.ty, 0, proj);
  if (visual.root instanceof Graphics) {
    visual.root.clear();
    drawProceduralFurniture(visual.root, prop.kind, 0, 0, proj);
    visual.root.position.set(pos.x, pos.y);
    visual.root.zIndex = tileDepth(prop.tx, prop.ty, proj, 4);
  }
  if (visual.label) {
    visual.label.position.set(pos.x, pos.y - 26 * Math.max(0.35, proj.zScale));
    visual.label.zIndex = tileDepth(prop.tx, prop.ty, proj, 8);
  }
  if (visual.effectOverlay) {
    visual.effectOverlay.position.set(pos.x, pos.y);
    visual.effectOverlay.zIndex = tileDepth(prop.tx, prop.ty, proj, 4.5);
  }
}

/**
 * Builds the 360°/pitch-aware procedural 3D visual representation for all 25 FurnitureKind types.
 */
export function createFurnitureVisual(
  prop: FurnitureProp,
  _atlas: SpriteAtlas,
  labelStyle: TextStyle,
  proj: CameraProjection = DEFAULT_PROJECTION,
): FurnitureVisual {
  const isFloorLevel = prop.kind === 'rug';
  const activeProj = isFloorLevel ? DEFAULT_PROJECTION : proj;
  const pos = tileToWorld(prop.tx, prop.ty, 0, activeProj);

  let label: Text | null = null;
  if (prop.interactive) {
    label = new Text({ text: prop.name.toUpperCase(), style: labelStyle });
    label.anchor.set(0.5, 1);
    label.position.set(pos.x, pos.y - 26 * Math.max(0.35, proj.zScale));
    label.zIndex = tileDepth(prop.tx, prop.ty, proj, 8);
  }

  let effectOverlay: Graphics | null = null;
  if (isAnimatedApplianceKind(prop.kind)) {
    effectOverlay = new Graphics();
    effectOverlay.position.set(pos.x, pos.y);
    effectOverlay.zIndex = tileDepth(prop.tx, prop.ty, proj, 4.5);
    effectOverlay.visible = false;
  }

  const g = new Graphics();
  if (isFloorLevel) {
    drawProceduralFurniture(g, prop.kind, pos.x, pos.y, DEFAULT_PROJECTION);
    g.zIndex = tileDepth(prop.tx, prop.ty, DEFAULT_PROJECTION, 0);
  } else {
    drawProceduralFurniture(g, prop.kind, 0, 0, proj);
    g.position.set(pos.x, pos.y);
    g.zIndex = tileDepth(prop.tx, prop.ty, proj, 4);
  }

  return {
    prop,
    root: g,
    tintTarget: g,
    label,
    effectOverlay,
    isFloorLevel,
  };
}
