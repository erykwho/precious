import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { FurnitureKind, FurnitureProp } from '@precious/core';
import type { SpriteAtlas } from '../assets/spriteRegistry';
import { tileToWorld } from './isoMath';
import { drawIsoPrism, isoLocal, shadeHex } from './streetscapeRenderer';

export interface FurnitureVisual {
  prop: FurnitureProp;
  /** Root display object mounted to rugLayer (if isFloorLevel) or depthLayer */
  root: Container | Sprite | Graphics;
  /** Target that receives 3-state FoW tint (TINT_VISIBLE / TINT_EXPLORED) */
  tintTarget: Sprite | Graphics;
  /** Floating label for interactive props only */
  label: Text | null;
  /** True for flat floor props like 'rug' that render beneath actors/walls */
  isFloorLevel: boolean;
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
): Graphics {
  const p0 = isoLocal(cx, cy, u0, v0, z);
  const p1 = isoLocal(cx, cy, u1, v0, z);
  const p2 = isoLocal(cx, cy, u1, v1, z);
  const p3 = isoLocal(cx, cy, u0, v1, z);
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
): void {
  // Outer soft penumbra shifted slightly SE
  drawQuad(g, cx, cy, u0 - 0.04, v0 - 0.04, u1 + 0.08, v1 + 0.08, 0).fill({
    color: 0x020617,
    alpha: 0.12,
  });
  // Tight contact AO directly beneath base
  drawQuad(g, cx, cy, u0, v0, u1, v1, 0).fill({
    color: 0x020617,
    alpha: 0.25,
  });
}

function drawRoundContactShadow(
  g: Graphics,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): void {
  g.ellipse(cx + 1.5, cy + 1, rx + 2.5, ry + 1.2).fill({ color: 0x020617, alpha: 0.12 });
  g.ellipse(cx, cy + 0.5, rx, ry).fill({ color: 0x020617, alpha: 0.26 });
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
  );

  // NW sunlit highlight sub-quad on top face
  const du = u1 - u0;
  const dv = v1 - v0;
  drawQuad(g, cx, cy, u0, v0, u0 + du * 0.55, v0 + dv * 0.55, z1 + 0.05).fill({
    color: shadeHex(baseColor, 1.14),
    alpha: material === 'ceramic' || material === 'metal' ? 0.42 : 0.28,
  });

  // Top rim highlight bevel (NW sunlit edges + front ridge catch-light)
  const pNW = isoLocal(cx, cy, u0, v0, z1);
  const pNE = isoLocal(cx, cy, u1, v0, z1);
  const pSE = isoLocal(cx, cy, u1, v1, z1);
  const pSW = isoLocal(cx, cy, u0, v1, z1);
  const rimAlpha = material === 'ceramic' ? 0.40 : material === 'metal' ? 0.34 : 0.22;
  g.moveTo(pSW[0], pSW[1])
    .lineTo(pNW[0], pNW[1])
    .lineTo(pNE[0], pNE[1])
    .stroke({ color: 0xffffff, width: 0.85, alpha: rimAlpha });
  g.moveTo(pSW[0], pSW[1])
    .lineTo(pSE[0], pSE[1])
    .lineTo(pNE[0], pNE[1])
    .stroke({ color: shadeHex(baseColor, 1.24), width: 0.85, alpha: 0.45 });

  // Lower-third base AO band on vertical faces
  const zAo = z0 + (z1 - z0) * 0.32;
  if (z1 - z0 >= 3.5) {
    const l0 = isoLocal(cx, cy, u0, v1, zAo);
    const l1 = isoLocal(cx, cy, u1, v1, zAo);
    const l2 = isoLocal(cx, cy, u1, v1, z0);
    const l3 = isoLocal(cx, cy, u0, v1, z0);
    g.poly([...l0, ...l1, ...l2, ...l3]).fill({ color: 0x020617, alpha: 0.13 });

    const r0 = isoLocal(cx, cy, u1, v0, zAo);
    const r1 = isoLocal(cx, cy, u1, v1, zAo);
    const r2 = isoLocal(cx, cy, u1, v1, z0);
    const r3 = isoLocal(cx, cy, u1, v0, z0);
    g.poly([...r0, ...r1, ...r2, ...r3]).fill({ color: 0x020617, alpha: 0.17 });
  }

  // Crisp vertical corner crease
  const cBot = isoLocal(cx, cy, u1, v1, z0);
  g.moveTo(pSE[0], pSE[1])
    .lineTo(cBot[0], cBot[1])
    .stroke({ color: 0x020617, width: 0.8, alpha: 0.24 });

  // Material micro-strokes
  if (material === 'wood') {
    const grainCol = shadeHex(baseColor, 0.70);
    for (const frac of [0.33, 0.67]) {
      const a = isoLocal(cx, cy, u0 + 0.02, v0 + dv * frac, z1 + 0.08);
      const b = isoLocal(cx, cy, u1 - 0.02, v0 + dv * frac, z1 + 0.08);
      g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: grainCol, width: 0.65, alpha: 0.30 });
    }
  } else if (material === 'metal') {
    const s0 = isoLocal(cx, cy, u0 + du * 0.15, v0 + dv * 0.2, z1 + 0.08);
    const s1 = isoLocal(cx, cy, u0 + du * 0.75, v0 + dv * 0.8, z1 + 0.08);
    g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0xffffff, width: 1.1, alpha: 0.24 });
  } else if (material === 'fabric') {
    const f0 = isoLocal(cx, cy, u0 + 0.04, v1 - 0.04, z1 + 0.08);
    const f1 = isoLocal(cx, cy, u1 - 0.04, v1 - 0.04, z1 + 0.08);
    g.moveTo(f0[0], f0[1]).lineTo(f1[0], f1[1]).stroke({ color: shadeHex(baseColor, 0.74), width: 0.75, alpha: 0.34 });
  } else if (material === 'glass') {
    const gl0 = isoLocal(cx, cy, u0 + du * 0.15, v1 + 0.005, z1 - 1.2);
    const gl1 = isoLocal(cx, cy, u0 + du * 0.55, v1 + 0.005, z0 + 1.2);
    g.moveTo(gl0[0], gl0[1]).lineTo(gl1[0], gl1[1]).stroke({ color: 0xffffff, width: 1.4, alpha: 0.36 });
  }
}

function drawProceduralFurniture(
  g: Graphics,
  kind: Exclude<FurnitureKind, 'bed' | 'fridge' | 'sofa' | 'table' | 'shower'>,
  cx: number,
  cy: number,
): void {
  switch (kind) {
    case 'rug': {
      // Subtle floor shadow rim + flat woven isometric rug with cross-hatch, border & fringe
      drawQuad(g, cx, cy, -0.46, -0.38, 0.47, 0.39, 0.1).fill({ color: 0x020617, alpha: 0.14 });
      drawQuad(g, cx, cy, -0.44, -0.36, 0.44, 0.36, 0.3)
        .fill(0x9f2d2d)
        .stroke({ color: 0x7f1d1d, width: 1.2 });
      drawQuad(g, cx, cy, -0.36, -0.28, 0.36, 0.28, 0.4)
        .fill(0xb93838)
        .stroke({ color: 0xfde68a, width: 1.1 });
      // Subtle woven cross-hatch lines
      for (const u of [-0.22, 0, 0.22]) {
        const a = isoLocal(cx, cy, u, -0.26, 0.45);
        const b = isoLocal(cx, cy, u, 0.26, 0.45);
        g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x7f1d1d, width: 0.6, alpha: 0.28 });
      }
      drawQuad(g, cx, cy, -0.18, -0.14, 0.18, 0.14, 0.5)
        .fill(0xd97706)
        .stroke({ color: 0xfef3c7, width: 0.7 });
      // Fringe ticks on left/right ends
      for (const v of [-0.28, -0.14, 0, 0.14, 0.28]) {
        const l0 = isoLocal(cx, cy, -0.44, v, 0.3);
        const l1 = isoLocal(cx, cy, -0.49, v, 0.3);
        g.moveTo(l0[0], l0[1]).lineTo(l1[0], l1[1]).stroke({ color: 0xfef3c7, width: 1 });
        const r0 = isoLocal(cx, cy, 0.44, v, 0.3);
        const r1 = isoLocal(cx, cy, 0.49, v, 0.3);
        g.moveTo(r0[0], r0[1]).lineTo(r1[0], r1[1]).stroke({ color: 0xfef3c7, width: 1 });
      }
      return;
    }

    case 'stove': {
      drawContactShadow(g, cx, cy, -0.3, -0.28, 0.3, 0.28);
      drawBox(g, cx, cy, -0.3, -0.28, 0.3, 0.28, 0, 14, 0xe2e8f0, 'metal');
      drawQuad(g, cx, cy, -0.27, -0.25, 0.27, 0.25, 14.2).fill(0x334155);
      for (const [bu, bv] of [
        [-0.12, -0.1],
        [0.12, -0.1],
        [-0.12, 0.1],
        [0.12, 0.1],
      ] as const) {
        const bp = isoLocal(cx, cy, bu, bv, 14.4);
        g.ellipse(bp[0], bp[1], 3.3, 1.8).fill(0x0f172a).stroke({ color: 0x64748b, width: 0.8 });
        g.ellipse(bp[0], bp[1], 1.5, 0.8).fill(0x475569);
      }
      // Oven door glass + reflection slash + chrome handle + 4 control knobs
      const g0 = isoLocal(cx, cy, -0.2, 0.285, 10);
      const g1 = isoLocal(cx, cy, 0.2, 0.285, 10);
      const g2 = isoLocal(cx, cy, 0.2, 0.285, 3);
      const g3 = isoLocal(cx, cy, -0.2, 0.285, 3);
      g.poly([...g0, ...g1, ...g2, ...g3]).fill(0x1e293b).stroke({ color: 0x475569, width: 0.7 });
      const gl0 = isoLocal(cx, cy, -0.14, 0.288, 9.2);
      const gl1 = isoLocal(cx, cy, 0.04, 0.288, 4.2);
      g.moveTo(gl0[0], gl0[1]).lineTo(gl1[0], gl1[1]).stroke({ color: 0x94a3b8, width: 1.1, alpha: 0.45 });
      const h0 = isoLocal(cx, cy, -0.18, 0.29, 11.4);
      const h1 = isoLocal(cx, cy, 0.18, 0.29, 11.4);
      g.moveTo(h0[0], h0[1]).lineTo(h1[0], h1[1]).stroke({ color: 0xf8fafc, width: 1.3 });
      for (const ku of [-0.18, -0.06, 0.06, 0.18]) {
        const kp = isoLocal(cx, cy, ku, 0.29, 13.1);
        g.circle(kp[0], kp[1], 0.9).fill(0x334155);
      }
      return;
    }

    case 'sink': {
      drawContactShadow(g, cx, cy, -0.28, -0.24, 0.28, 0.24);
      drawBox(g, cx, cy, -0.28, -0.24, 0.28, 0.24, 0, 12, 0xcbd5e1, 'matte');
      // Vanity door seam
      const s0 = isoLocal(cx, cy, 0, 0.245, 1.5);
      const s1 = isoLocal(cx, cy, 0, 0.245, 11);
      g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0x64748b, width: 0.9 });
      drawBox(g, cx, cy, -0.3, -0.26, 0.3, 0.26, 12, 14.2, 0xf8fafc, 'ceramic');
      drawQuad(g, cx, cy, -0.18, -0.14, 0.18, 0.14, 14.3)
        .fill(0x94a3b8)
        .stroke({ color: 0x64748b, width: 0.7 });
      const drain = isoLocal(cx, cy, 0, 0, 14.4);
      g.circle(drain[0], drain[1], 1.2).fill(0x334155);
      // Chrome faucet spout + specular highlight
      const fBase = isoLocal(cx, cy, 0, -0.18, 14);
      const fTop = isoLocal(cx, cy, 0, -0.18, 19);
      const fTip = isoLocal(cx, cy, 0, -0.05, 17.5);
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
      drawContactShadow(g, cx, cy, -0.22, -0.28, 0.22, 0.22);
      drawBox(g, cx, cy, -0.22, -0.28, 0.22, -0.1, 0, 16, 0xf1f5f9, 'ceramic');
      // Chrome flush lever
      const lv0 = isoLocal(cx, cy, 0.16, -0.095, 14.2);
      const lv1 = isoLocal(cx, cy, 0.22, -0.095, 14.2);
      g.moveTo(lv0[0], lv0[1]).lineTo(lv1[0], lv1[1]).stroke({ color: 0x94a3b8, width: 1.4 });
      drawBox(g, cx, cy, -0.18, -0.1, 0.18, 0.22, 0, 8, 0xe2e8f0, 'ceramic');
      const seat = isoLocal(cx, cy, 0, 0.06, 8.5);
      g.ellipse(seat[0], seat[1], 7.5, 4.4).fill(0xf8fafc).stroke({ color: 0x94a3b8, width: 1 });
      g.ellipse(seat[0], seat[1], 4.2, 2.4).fill(0x94a3b8);
      g.ellipse(seat[0] - 2.2, seat[1] - 1.2, 2.2, 0.9).fill({ color: 0xffffff, alpha: 0.6 });
      return;
    }

    case 'counter': {
      drawContactShadow(g, cx, cy, -0.34, -0.26, 0.34, 0.26);
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 0, 13, 0x8d5b34, 'wood');
      // Cabinet vertical door seams + recessed toe-kick shadow
      for (const u of [-0.11, 0.11]) {
        const a = isoLocal(cx, cy, u, 0.265, 2);
        const b = isoLocal(cx, cy, u, 0.265, 12.2);
        g.moveTo(a[0], a[1]).lineTo(b[0], b[1]).stroke({ color: 0x451a03, width: 0.85, alpha: 0.55 });
      }
      drawBox(g, cx, cy, -0.38, -0.3, 0.38, 0.3, 13, 15.5, 0xe2e8f0, 'ceramic');
      return;
    }

    case 'cabinet': {
      drawContactShadow(g, cx, cy, -0.3, -0.24, 0.3, 0.24);
      drawBox(g, cx, cy, -0.3, -0.24, 0.3, 0.24, 0, 20, 0x92400e, 'wood');
      // Recessed door panel bevels
      for (const [du0, du1] of [
        [-0.25, -0.04],
        [0.04, 0.25],
      ] as const) {
        const p0 = isoLocal(cx, cy, du0, 0.245, 3);
        const p1 = isoLocal(cx, cy, du1, 0.245, 3);
        const p2 = isoLocal(cx, cy, du1, 0.245, 17.5);
        const p3 = isoLocal(cx, cy, du0, 0.245, 17.5);
        g.poly([...p0, ...p1, ...p2, ...p3]).stroke({ color: 0x451a03, width: 0.8, alpha: 0.5 });
      }
      const s0 = isoLocal(cx, cy, 0, 0.246, 2);
      const s1 = isoLocal(cx, cy, 0, 0.246, 18.5);
      g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0x451a03, width: 1.2 });
      const h1 = isoLocal(cx, cy, -0.06, 0.25, 11);
      const h2 = isoLocal(cx, cy, 0.06, 0.25, 11);
      g.circle(h1[0], h1[1], 1.2).fill(0xfbbf24);
      g.circle(h2[0], h2[1], 1.2).fill(0xfbbf24);
      return;
    }

    case 'wardrobe': {
      drawContactShadow(g, cx, cy, -0.32, -0.24, 0.32, 0.24);
      drawBox(g, cx, cy, -0.32, -0.24, 0.32, 0.24, 0, 27, 0x78350f, 'wood');
      drawBox(g, cx, cy, -0.35, -0.27, 0.35, 0.27, 27, 29.2, 0x92400e, 'wood');
      for (const [du0, du1] of [
        [-0.27, -0.04],
        [0.04, 0.27],
      ] as const) {
        const p0 = isoLocal(cx, cy, du0, 0.245, 3.5);
        const p1 = isoLocal(cx, cy, du1, 0.245, 3.5);
        const p2 = isoLocal(cx, cy, du1, 0.245, 24.5);
        const p3 = isoLocal(cx, cy, du0, 0.245, 24.5);
        g.poly([...p0, ...p1, ...p2, ...p3]).stroke({ color: 0x451a03, width: 0.85, alpha: 0.5 });
      }
      const m0 = isoLocal(cx, cy, 0, 0.246, 2);
      const m1 = isoLocal(cx, cy, 0, 0.246, 26);
      g.moveTo(m0[0], m0[1]).lineTo(m1[0], m1[1]).stroke({ color: 0x451a03, width: 1.2 });
      const k1 = isoLocal(cx, cy, -0.06, 0.25, 14);
      const k2 = isoLocal(cx, cy, 0.06, 0.25, 14);
      g.circle(k1[0], k1[1], 1.3).fill(0xfacc15);
      g.circle(k2[0], k2[1], 1.3).fill(0xfacc15);
      return;
    }

    case 'bookshelf': {
      drawContactShadow(g, cx, cy, -0.32, -0.18, 0.32, 0.18);
      drawBox(g, cx, cy, -0.32, -0.18, 0.32, 0.18, 0, 26, 0x7c2d12, 'wood');
      const bookColors = [0xdc2626, 0x2563eb, 0x16a34a, 0xd97706, 0x7c3aed, 0xfef3c7];
      for (const [tierIdx, z] of [6, 13, 20].entries()) {
        // Recessed dark shelf niche backplate
        const n0 = isoLocal(cx, cy, -0.27, 0.186, z + 5.1);
        const n1 = isoLocal(cx, cy, 0.27, 0.186, z + 5.1);
        const n2 = isoLocal(cx, cy, 0.27, 0.186, z - 0.3);
        const n3 = isoLocal(cx, cy, -0.27, 0.186, z - 0.3);
        g.poly([...n0, ...n1, ...n2, ...n3]).fill(0x2e1005);

        for (let b = 0; b < 5; b += 1) {
          const u0 = -0.25 + b * 0.1;
          const u1 = u0 + 0.085;
          const bh = 3.8 + ((b + tierIdx) % 3) * 0.55;
          const p0 = isoLocal(cx, cy, u0, 0.19, z + bh);
          const p1 = isoLocal(cx, cy, u1, 0.19, z + bh);
          const p2 = isoLocal(cx, cy, u1, 0.19, z);
          const p3 = isoLocal(cx, cy, u0, 0.19, z);
          g.poly([...p0, ...p1, ...p2, ...p3]).fill(bookColors[(b + tierIdx * 2) % bookColors.length]!);
        }
        // Horizontal shelf ledge highlight
        const l0 = isoLocal(cx, cy, -0.28, 0.192, z - 0.3);
        const l1 = isoLocal(cx, cy, 0.28, 0.192, z - 0.3);
        g.moveTo(l0[0], l0[1]).lineTo(l1[0], l1[1]).stroke({ color: 0xb45309, width: 1.1 });
      }
      return;
    }

    case 'tv': {
      drawContactShadow(g, cx, cy, -0.32, -0.2, 0.32, 0.2);
      drawBox(g, cx, cy, -0.32, -0.2, 0.32, 0.2, 0, 9, 0x334155, 'matte');
      drawBox(g, cx, cy, -0.06, -0.05, 0.06, 0.05, 9, 12, 0x1e293b, 'metal');
      drawBox(g, cx, cy, -0.3, -0.06, 0.3, 0.06, 12, 24, 0x0f172a, 'metal');
      // Screen + diagonal glossy reflection + standby LED
      const s0 = isoLocal(cx, cy, -0.26, 0.065, 22.5);
      const s1 = isoLocal(cx, cy, 0.26, 0.065, 22.5);
      const s2 = isoLocal(cx, cy, 0.26, 0.065, 13.5);
      const s3 = isoLocal(cx, cy, -0.26, 0.065, 13.5);
      g.poly([...s0, ...s1, ...s2, ...s3]).fill(0x1e3a5f);
      const gl0 = isoLocal(cx, cy, -0.20, 0.068, 22);
      const gl1 = isoLocal(cx, cy, 0.04, 0.068, 14);
      g.moveTo(gl0[0], gl0[1]).lineTo(gl1[0], gl1[1]).stroke({ color: 0x7dd3fc, width: 2.2, alpha: 0.35 });
      const led = isoLocal(cx, cy, 0.24, 0.068, 12.8);
      g.circle(led[0], led[1], 0.8).fill(0x22c55e);
      return;
    }

    case 'radio': {
      drawContactShadow(g, cx, cy, -0.22, -0.2, 0.22, 0.2);
      drawBox(g, cx, cy, -0.22, -0.2, 0.22, 0.2, 0, 9, 0x92400e, 'wood');
      drawBox(g, cx, cy, -0.18, -0.12, 0.18, 0.12, 9, 16, 0xb45309, 'wood');
      // Speaker grille slats on left side of front face
      for (let i = 0; i < 3; i += 1) {
        const z = 11 + i * 1.6;
        const g0 = isoLocal(cx, cy, -0.14, 0.126, z);
        const g1 = isoLocal(cx, cy, -0.02, 0.126, z);
        g.moveTo(g0[0], g0[1]).lineTo(g1[0], g1[1]).stroke({ color: 0x451a03, width: 0.85 });
      }
      const dial = isoLocal(cx, cy, 0.08, 0.13, 12.5);
      g.circle(dial[0], dial[1], 1.9).fill(0xfef3c7).stroke({ color: 0x78350f, width: 0.6 });
      const a0 = isoLocal(cx, cy, -0.12, -0.08, 16);
      const a1 = isoLocal(cx, cy, -0.24, -0.16, 25);
      g.moveTo(a0[0], a0[1]).lineTo(a1[0], a1[1]).stroke({ color: 0xcbd5e1, width: 1.2 });
      g.circle(a1[0], a1[1], 1).fill(0xf8fafc);
      return;
    }

    case 'desk': {
      drawContactShadow(g, cx, cy, -0.36, -0.24, 0.34, 0.22);
      drawBox(g, cx, cy, -0.36, -0.24, -0.16, 0.22, 0, 12, 0x78350f, 'wood');
      // Drawer pulls on pedestal
      for (const z of [4, 8.5]) {
        const dp0 = isoLocal(cx, cy, -0.30, 0.226, z);
        const dp1 = isoLocal(cx, cy, -0.22, 0.226, z);
        g.moveTo(dp0[0], dp0[1]).lineTo(dp1[0], dp1[1]).stroke({ color: 0xfbbf24, width: 1 });
      }
      drawBox(g, cx, cy, 0.24, -0.22, 0.34, 0.22, 0, 12, 0x78350f, 'wood');
      drawBox(g, cx, cy, -0.38, -0.26, 0.38, 0.26, 12, 14, 0xb45309, 'wood');
      // Monitor + screen glare + keyboard + paper stack
      drawBox(g, cx, cy, -0.14, -0.14, 0.14, -0.06, 14, 21, 0x1e293b, 'metal');
      const m0 = isoLocal(cx, cy, -0.11, -0.056, 20);
      const m1 = isoLocal(cx, cy, 0.11, -0.056, 20);
      const m2 = isoLocal(cx, cy, 0.11, -0.056, 15.2);
      const m3 = isoLocal(cx, cy, -0.11, -0.056, 15.2);
      g.poly([...m0, ...m1, ...m2, ...m3]).fill(0x38bdf8);
      drawQuad(g, cx, cy, -0.12, 0.04, 0.10, 0.14, 14.3).fill(0x475569);
      drawQuad(g, cx, cy, 0.14, -0.04, 0.3, 0.14, 14.3).fill(0xf8fafc);
      return;
    }

    case 'cash_register': {
      drawContactShadow(g, cx, cy, -0.34, -0.26, 0.34, 0.26);
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 0, 13, 0x475569, 'matte');
      drawBox(g, cx, cy, -0.36, -0.28, 0.36, 0.28, 13, 15, 0x94a3b8, 'ceramic');
      drawBox(g, cx, cy, -0.16, -0.14, 0.16, 0.14, 15, 20, 0x1e293b, 'metal');
      drawBox(g, cx, cy, -0.1, -0.12, 0.1, -0.04, 20, 24, 0x38bdf8, 'glass');
      drawQuad(g, cx, cy, 0.08, -0.06, 0.15, 0.06, 20.5).fill(0xf8fafc);
      return;
    }

    case 'display_shelf': {
      drawContactShadow(g, cx, cy, -0.32, -0.2, 0.32, 0.2);
      drawBox(g, cx, cy, -0.32, -0.2, 0.32, 0.2, 0, 23, 0xe2e8f0, 'metal');
      const itemColors = [0xef4444, 0x22c55e, 0xf59e0b, 0x3b82f6, 0xec4899];
      for (const [row, z] of [5, 11, 17].entries()) {
        // Shadowed shelf backplate
        const b0 = isoLocal(cx, cy, -0.28, 0.205, z + 4.2);
        const b1 = isoLocal(cx, cy, 0.28, 0.205, z + 4.2);
        const b2 = isoLocal(cx, cy, 0.28, 0.205, z - 0.3);
        const b3 = isoLocal(cx, cy, -0.28, 0.205, z - 0.3);
        g.poly([...b0, ...b1, ...b2, ...b3]).fill({ color: 0x334155, alpha: 0.45 });

        for (let i = 0; i < 4; i += 1) {
          const u0 = -0.26 + i * 0.135;
          const u1 = u0 + 0.105;
          const p0 = isoLocal(cx, cy, u0, 0.21, z + 3.8);
          const p1 = isoLocal(cx, cy, u1, 0.21, z + 3.8);
          const p2 = isoLocal(cx, cy, u1, 0.21, z);
          const p3 = isoLocal(cx, cy, u0, 0.21, z);
          g.poly([...p0, ...p1, ...p2, ...p3]).fill(itemColors[(i + row) % itemColors.length]!);
        }
        // Shelf lip
        const s0 = isoLocal(cx, cy, -0.29, 0.212, z - 0.2);
        const s1 = isoLocal(cx, cy, 0.29, 0.212, z - 0.2);
        g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0xf8fafc, width: 1 });
      }
      return;
    }

    case 'chair': {
      drawContactShadow(g, cx, cy, -0.18, -0.18, 0.18, 0.18);
      for (const [lu, lv] of [
        [-0.16, -0.16],
        [0.14, -0.16],
        [-0.16, 0.14],
        [0.14, 0.14],
      ] as const) {
        drawBox(g, cx, cy, lu, lv, lu + 0.05, lv + 0.05, 0, 8, 0x78350f, 'wood');
      }
      drawBox(g, cx, cy, -0.18, -0.18, 0.18, 0.18, 8, 10.5, 0xb45309, 'fabric');
      drawBox(g, cx, cy, -0.18, -0.18, 0.18, -0.11, 10.5, 19, 0x92400e, 'wood');
      return;
    }

    case 'lamp': {
      drawRoundContactShadow(g, cx, cy, 6.5, 3.4);
      const base = isoLocal(cx, cy, 0, 0, 0.5);
      g.ellipse(base[0], base[1], 6, 3.2).fill(0x78350f).stroke({ color: 0xd97706, width: 0.7 });
      const p0 = isoLocal(cx, cy, 0, 0, 1);
      const p1 = isoLocal(cx, cy, 0, 0, 21);
      g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]).stroke({ color: 0xb45309, width: 2.3 });
      g.moveTo(p0[0] - 0.5, p0[1]).lineTo(p1[0] - 0.5, p1[1]).stroke({ color: 0xfde68a, width: 0.7, alpha: 0.65 });
      const sTop = isoLocal(cx, cy, 0, 0, 27);
      const sBot = isoLocal(cx, cy, 0, 0, 19.5);
      g.poly([
        sTop[0] - 5, sTop[1],
        sTop[0] + 5, sTop[1],
        sBot[0] + 8, sBot[1],
        sBot[0] - 8, sBot[1],
      ])
        .fill(0xfef3c7)
        .stroke({ color: 0xd97706, width: 1 });
      g.ellipse(sBot[0], sBot[1], 7.5, 2.2).fill({ color: 0xfde68a, alpha: 0.45 });
      g.circle(sTop[0], sTop[1] - 1.5, 1.3).fill(0xd97706);
      return;
    }

    case 'medical_bed': {
      drawContactShadow(g, cx, cy, -0.38, -0.24, 0.38, 0.24);
      drawBox(g, cx, cy, -0.38, -0.24, 0.38, 0.24, 0, 7, 0x94a3b8, 'metal');
      drawBox(g, cx, cy, -0.36, -0.22, 0.36, 0.22, 7, 11.5, 0xf8fafc, 'fabric');
      drawBox(g, cx, cy, -0.02, -0.22, 0.36, 0.22, 11.5, 12.8, 0x14b8a6, 'fabric');
      drawBox(g, cx, cy, -0.32, -0.14, -0.14, 0.14, 11.5, 13.8, 0xe2e8f0, 'fabric');
      drawBox(g, cx, cy, -0.39, -0.23, -0.34, 0.23, 7, 17, 0xcbd5e1, 'metal');
      return;
    }

    case 'coffee_machine': {
      drawContactShadow(g, cx, cy, -0.32, -0.24, 0.32, 0.24);
      drawBox(g, cx, cy, -0.32, -0.24, 0.32, 0.24, 0, 13, 0x78350f, 'wood');
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 13, 15, 0xd6d3d1, 'ceramic');
      drawBox(g, cx, cy, -0.22, -0.16, 0.2, 0.14, 15, 24, 0x94a3b8, 'metal');
      drawBox(g, cx, cy, -0.18, -0.12, 0.16, 0.1, 24, 25.5, 0x475569, 'metal');
      // Pressure gauge dot + espresso mugs
      const gauge = isoLocal(cx, cy, 0, 0.145, 21.5);
      g.circle(gauge[0], gauge[1], 1.3).fill(0xf8fafc).stroke({ color: 0x334155, width: 0.5 });
      for (const mu of [-0.08, 0.08]) {
        const mp = isoLocal(cx, cy, mu, 0.12, 16.5);
        g.circle(mp[0], mp[1], 1.8).fill(0xf8fafc).stroke({ color: 0x94a3b8, width: 0.5 });
      }
      return;
    }

    case 'pastry_case': {
      drawContactShadow(g, cx, cy, -0.34, -0.24, 0.34, 0.24);
      drawBox(g, cx, cy, -0.34, -0.24, 0.34, 0.24, 0, 11, 0xb45309, 'wood');
      drawBox(g, cx, cy, -0.32, -0.22, 0.32, 0.22, 11, 19, 0xbae6fd, 'glass');
      for (const [pu, pv] of [
        [-0.16, -0.04],
        [0, -0.02],
        [0.16, 0.04],
      ] as const) {
        const pp = isoLocal(cx, cy, pu, pv, 13.5);
        g.ellipse(pp[0], pp[1], 3.3, 2.0).fill(0xd97706);
        g.ellipse(pp[0] - 0.8, pp[1] - 0.5, 1.4, 0.8).fill(0xfde68a);
      }
      return;
    }

    case 'dining_table': {
      drawContactShadow(g, cx, cy, -0.3, -0.24, 0.3, 0.24);
      for (const [lu, lv] of [
        [-0.28, -0.22],
        [0.24, -0.22],
        [-0.28, 0.18],
        [0.24, 0.18],
      ] as const) {
        drawBox(g, cx, cy, lu, lv, lu + 0.05, lv + 0.05, 0, 11, 0x78350f, 'wood');
      }
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 11, 13.5, 0xb45309, 'wood');
      for (const [pu, pv] of [
        [-0.14, 0],
        [0.14, 0],
      ] as const) {
        const pp = isoLocal(cx, cy, pu, pv, 14);
        g.ellipse(pp[0], pp[1], 4.8, 2.6).fill({ color: 0xfef3c7, alpha: 0.45 });
        g.ellipse(pp[0], pp[1], 3.4, 1.8).fill(0xf8fafc).stroke({ color: 0xcbd5e1, width: 0.7 });
      }
      return;
    }

    case 'plant_pot': {
      drawRoundContactShadow(g, cx, cy, 7.5, 3.8);
      drawBox(g, cx, cy, -0.16, -0.16, 0.16, 0.16, 0, 10, 0xc2410c, 'ceramic');
      drawBox(g, cx, cy, -0.18, -0.18, 0.18, 0.18, 8.8, 10.4, 0xd95b26, 'ceramic');
      drawQuad(g, cx, cy, -0.14, -0.14, 0.14, 0.14, 10.5).fill(0x451a03);
      const c0 = isoLocal(cx, cy, 0, 0, 16);
      const c1 = isoLocal(cx, cy, -0.1, 0.05, 19);
      const c2 = isoLocal(cx, cy, 0.1, -0.05, 20);
      const c3 = isoLocal(cx, cy, 0, 0, 23);
      g.circle(c0[0], c0[1], 6.6).fill(0x14532d);
      g.circle(c1[0], c1[1], 5.3).fill(0x16a34a);
      g.circle(c2[0], c2[1], 5.3).fill(0x22c55e);
      g.circle(c3[0], c3[1], 4.3).fill(0x4ade80);
      g.circle(c3[0] - 1.5, c3[1] - 1.5, 2.1).fill(0x86efac);
      return;
    }

    default:
      assertNever(kind);
  }
}

/**
 * Builds the visual representation for any of the 25 FurnitureKind types.
 * Hybrid strategy: uses existing 2x HiDPI PNG sprites for the 5 original kinds
 * (bed, fridge, sofa, table, shower) and crisp 2:1 isometric Graphics for the 20 new M3 kinds.
 */
export function createFurnitureVisual(
  prop: FurnitureProp,
  atlas: SpriteAtlas,
  labelStyle: TextStyle,
): FurnitureVisual {
  const pos = tileToWorld(prop.tx, prop.ty);
  const legacyTex = atlas.getFurniture(prop.kind);

  let label: Text | null = null;
  if (prop.interactive) {
    label = new Text({ text: prop.name.toUpperCase(), style: labelStyle });
    label.anchor.set(0.5, 1);
    label.position.set(pos.x, pos.y - 26);
    label.zIndex = (prop.tx + prop.ty) * 10 + 8;
  }

  if (legacyTex) {
    const sprite = new Sprite(legacyTex);
    sprite.anchor.set(0.5, 48 / 64);
    sprite.width = 64;
    sprite.height = 64;
    sprite.position.set(pos.x, pos.y);
    sprite.zIndex = (prop.tx + prop.ty) * 10 + 4;
    return {
      prop,
      root: sprite,
      tintTarget: sprite,
      label,
      isFloorLevel: false,
    };
  }

  const g = new Graphics();
  drawProceduralFurniture(
    g,
    prop.kind as Exclude<FurnitureKind, 'bed' | 'fridge' | 'sofa' | 'table' | 'shower'>,
    pos.x,
    pos.y,
  );
  const isFloorLevel = prop.kind === 'rug';
  g.zIndex = isFloorLevel ? (prop.tx + prop.ty) * 10 : (prop.tx + prop.ty) * 10 + 4;

  return {
    prop,
    root: g,
    tintTarget: g,
    label,
    isFloorLevel,
  };
}
