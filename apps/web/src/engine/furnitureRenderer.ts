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
): void {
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
    shadeHex(baseColor, 0.82),
    shadeHex(baseColor, 0.66),
  );
}

function drawProceduralFurniture(g: Graphics, kind: Exclude<FurnitureKind, 'bed' | 'fridge' | 'sofa' | 'table' | 'shower'>, cx: number, cy: number): void {
  // Subtle contact shadow for non-rug props
  if (kind !== 'rug') {
    drawQuad(g, cx, cy, -0.34, -0.34, 0.34, 0.34, 0).fill({ color: 0x0f172a, alpha: 0.22 });
  }

  switch (kind) {
    case 'rug': {
      // Flat woven isometric rug with border frame, center diamond, and fringe ticks
      drawQuad(g, cx, cy, -0.44, -0.36, 0.44, 0.36, 0.3)
        .fill(0x9f2d2d)
        .stroke({ color: 0x7f1d1d, width: 1.2 });
      drawQuad(g, cx, cy, -0.36, -0.28, 0.36, 0.28, 0.4)
        .fill(0xb93838)
        .stroke({ color: 0xfde68a, width: 1.1 });
      drawQuad(g, cx, cy, -0.18, -0.14, 0.18, 0.14, 0.5).fill(0xd97706);
      // Fringe ticks on left/right ends
      for (const v of [-0.28, -0.14, 0, 0.14, 0.28]) {
        const l0 = isoLocal(cx, cy, -0.44, v, 0.3);
        const l1 = isoLocal(cx, cy, -0.48, v, 0.3);
        g.moveTo(l0[0], l0[1]).lineTo(l1[0], l1[1]).stroke({ color: 0xfef3c7, width: 1 });
        const r0 = isoLocal(cx, cy, 0.44, v, 0.3);
        const r1 = isoLocal(cx, cy, 0.48, v, 0.3);
        g.moveTo(r0[0], r0[1]).lineTo(r1[0], r1[1]).stroke({ color: 0xfef3c7, width: 1 });
      }
      return;
    }

    case 'stove': {
      // White/steel kitchen range with dark cooktop, 4 burners, oven glass & knobs
      drawBox(g, cx, cy, -0.3, -0.28, 0.3, 0.28, 0, 14, 0xe2e8f0);
      drawQuad(g, cx, cy, -0.27, -0.25, 0.27, 0.25, 14.2).fill(0x334155);
      for (const [bu, bv] of [
        [-0.12, -0.1],
        [0.12, -0.1],
        [-0.12, 0.1],
        [0.12, 0.1],
      ] as const) {
        const bp = isoLocal(cx, cy, bu, bv, 14.4);
        g.ellipse(bp[0], bp[1], 3.2, 1.7).fill(0x0f172a).stroke({ color: 0x64748b, width: 0.7 });
      }
      // Oven door glass on front-left face
      const g0 = isoLocal(cx, cy, -0.2, 0.285, 10);
      const g1 = isoLocal(cx, cy, 0.2, 0.285, 10);
      const g2 = isoLocal(cx, cy, 0.2, 0.285, 3);
      const g3 = isoLocal(cx, cy, -0.2, 0.285, 3);
      g.poly([...g0, ...g1, ...g2, ...g3]).fill(0x1e293b);
      return;
    }

    case 'sink': {
      // Vanity cabinet + ceramic white basin + chrome faucet
      drawBox(g, cx, cy, -0.28, -0.24, 0.28, 0.24, 0, 12, 0xcbd5e1);
      drawBox(g, cx, cy, -0.3, -0.26, 0.3, 0.26, 12, 14, 0xf8fafc);
      drawQuad(g, cx, cy, -0.18, -0.14, 0.18, 0.14, 14.2).fill(0x94a3b8);
      // Chrome faucet spout
      const fBase = isoLocal(cx, cy, 0, -0.18, 14);
      const fTop = isoLocal(cx, cy, 0, -0.18, 19);
      const fTip = isoLocal(cx, cy, 0, -0.05, 17.5);
      g.moveTo(fBase[0], fBase[1])
        .lineTo(fTop[0], fTop[1])
        .lineTo(fTip[0], fTip[1])
        .stroke({ color: 0x64748b, width: 2 });
      return;
    }

    case 'toilet': {
      // Ceramic cistern tank + rounded seat bowl
      drawBox(g, cx, cy, -0.22, -0.28, 0.22, -0.1, 0, 16, 0xf1f5f9);
      drawBox(g, cx, cy, -0.18, -0.1, 0.18, 0.22, 0, 8, 0xe2e8f0);
      const seat = isoLocal(cx, cy, 0, 0.06, 8.5);
      g.ellipse(seat[0], seat[1], 7.5, 4.4).fill(0xf8fafc).stroke({ color: 0x94a3b8, width: 1 });
      g.ellipse(seat[0], seat[1], 4.2, 2.4).fill(0x94a3b8);
      return;
    }

    case 'counter': {
      // Wood/slate base cabinet + overhanging countertop slab
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 0, 13, 0x8d5b34);
      drawBox(g, cx, cy, -0.38, -0.3, 0.38, 0.3, 13, 15.5, 0xe2e8f0);
      return;
    }

    case 'cabinet': {
      // Medium wooden storage cabinet with double door seam & handles
      drawBox(g, cx, cy, -0.3, -0.24, 0.3, 0.24, 0, 20, 0x92400e);
      const s0 = isoLocal(cx, cy, 0, 0.245, 2);
      const s1 = isoLocal(cx, cy, 0, 0.245, 18.5);
      g.moveTo(s0[0], s0[1]).lineTo(s1[0], s1[1]).stroke({ color: 0x451a03, width: 1.2 });
      const h1 = isoLocal(cx, cy, -0.06, 0.25, 11);
      const h2 = isoLocal(cx, cy, 0.06, 0.25, 11);
      g.circle(h1[0], h1[1], 1.1).fill(0xfbbf24);
      g.circle(h2[0], h2[1], 1.1).fill(0xfbbf24);
      return;
    }

    case 'wardrobe': {
      // Tall double-door armoire with crown molding & brass handles
      drawBox(g, cx, cy, -0.32, -0.24, 0.32, 0.24, 0, 27, 0x78350f);
      drawBox(g, cx, cy, -0.35, -0.27, 0.35, 0.27, 27, 29, 0x92400e);
      const m0 = isoLocal(cx, cy, 0, 0.245, 2);
      const m1 = isoLocal(cx, cy, 0, 0.245, 26);
      g.moveTo(m0[0], m0[1]).lineTo(m1[0], m1[1]).stroke({ color: 0x451a03, width: 1.2 });
      const k1 = isoLocal(cx, cy, -0.06, 0.25, 14);
      const k2 = isoLocal(cx, cy, 0.06, 0.25, 14);
      g.circle(k1[0], k1[1], 1.2).fill(0xfacc15);
      g.circle(k2[0], k2[1], 1.2).fill(0xfacc15);
      return;
    }

    case 'bookshelf': {
      // Tall wooden bookcase with 3 colorful book tiers
      drawBox(g, cx, cy, -0.32, -0.18, 0.32, 0.18, 0, 26, 0x7c2d12);
      const bookColors = [0xdc2626, 0x2563eb, 0x16a34a, 0xd97706, 0x7c3aed, 0xfef3c7];
      for (const [tierIdx, z] of [6, 13, 20].entries()) {
        for (let b = 0; b < 5; b += 1) {
          const u0 = -0.25 + b * 0.1;
          const u1 = u0 + 0.085;
          const p0 = isoLocal(cx, cy, u0, 0.19, z + 4.5);
          const p1 = isoLocal(cx, cy, u1, 0.19, z + 4.5);
          const p2 = isoLocal(cx, cy, u1, 0.19, z);
          const p3 = isoLocal(cx, cy, u0, 0.19, z);
          g.poly([...p0, ...p1, ...p2, ...p3]).fill(bookColors[(b + tierIdx * 2) % bookColors.length]!);
        }
      }
      return;
    }

    case 'tv': {
      // Low dark media console + slim flatscreen TV
      drawBox(g, cx, cy, -0.32, -0.2, 0.32, 0.2, 0, 9, 0x334155);
      drawBox(g, cx, cy, -0.06, -0.05, 0.06, 0.05, 9, 12, 0x1e293b);
      drawBox(g, cx, cy, -0.3, -0.06, 0.3, 0.06, 12, 24, 0x0f172a);
      // Subtle screen sheen
      const s0 = isoLocal(cx, cy, -0.26, 0.065, 22.5);
      const s1 = isoLocal(cx, cy, 0.26, 0.065, 22.5);
      const s2 = isoLocal(cx, cy, 0.26, 0.065, 13.5);
      const s3 = isoLocal(cx, cy, -0.26, 0.065, 13.5);
      g.poly([...s0, ...s1, ...s2, ...s3]).fill(0x38bdf8).fill({ color: 0x1e3a5f, alpha: 0.8 });
      return;
    }

    case 'radio': {
      // Small side stand + retro wooden/chrome radio + antenna
      drawBox(g, cx, cy, -0.22, -0.2, 0.22, 0.2, 0, 9, 0x92400e);
      drawBox(g, cx, cy, -0.18, -0.12, 0.18, 0.12, 9, 16, 0xb45309);
      const dial = isoLocal(cx, cy, 0.06, 0.13, 12.5);
      g.circle(dial[0], dial[1], 1.8).fill(0xfef3c7);
      const a0 = isoLocal(cx, cy, -0.12, -0.08, 16);
      const a1 = isoLocal(cx, cy, -0.24, -0.16, 25);
      g.moveTo(a0[0], a0[1]).lineTo(a1[0], a1[1]).stroke({ color: 0xcbd5e1, width: 1.2 });
      return;
    }

    case 'desk': {
      // Office desk with side drawer pedestal + monitor + paper stack
      drawBox(g, cx, cy, -0.36, -0.24, -0.16, 0.22, 0, 12, 0x78350f);
      drawBox(g, cx, cy, 0.24, -0.22, 0.34, 0.22, 0, 12, 0x78350f);
      drawBox(g, cx, cy, -0.38, -0.26, 0.38, 0.26, 12, 14, 0xb45309);
      // Monitor on desk
      drawBox(g, cx, cy, -0.14, -0.14, 0.14, -0.06, 14, 21, 0x1e293b);
      drawQuad(g, cx, cy, 0.14, -0.04, 0.3, 0.14, 14.3).fill(0xf8fafc);
      return;
    }

    case 'cash_register': {
      // Checkout counter + POS terminal + angled screen + white receipt
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 0, 13, 0x475569);
      drawBox(g, cx, cy, -0.36, -0.28, 0.36, 0.28, 13, 15, 0x94a3b8);
      drawBox(g, cx, cy, -0.16, -0.14, 0.16, 0.14, 15, 20, 0x1e293b);
      drawBox(g, cx, cy, -0.1, -0.12, 0.1, -0.04, 20, 24, 0x38bdf8);
      drawQuad(g, cx, cy, 0.08, -0.06, 0.15, 0.06, 20.5).fill(0xf8fafc);
      return;
    }

    case 'display_shelf': {
      // Retail gondola shelving stocked with colorful goods
      drawBox(g, cx, cy, -0.32, -0.2, 0.32, 0.2, 0, 23, 0xe2e8f0);
      const itemColors = [0xef4444, 0x22c55e, 0xf59e0b, 0x3b82f6, 0xec4899];
      for (const [row, z] of [5, 11, 17].entries()) {
        for (let i = 0; i < 4; i += 1) {
          const u0 = -0.26 + i * 0.135;
          const u1 = u0 + 0.105;
          const p0 = isoLocal(cx, cy, u0, 0.21, z + 3.8);
          const p1 = isoLocal(cx, cy, u1, 0.21, z + 3.8);
          const p2 = isoLocal(cx, cy, u1, 0.21, z);
          const p3 = isoLocal(cx, cy, u0, 0.21, z);
          g.poly([...p0, ...p1, ...p2, ...p3]).fill(itemColors[(i + row) % itemColors.length]!);
        }
      }
      return;
    }

    case 'chair': {
      // Isometric wooden chair with 4 legs, seat cushion, and backrest
      for (const [lu, lv] of [
        [-0.16, -0.16],
        [0.14, -0.16],
        [-0.16, 0.14],
        [0.14, 0.14],
      ] as const) {
        drawBox(g, cx, cy, lu, lv, lu + 0.05, lv + 0.05, 0, 8, 0x78350f);
      }
      drawBox(g, cx, cy, -0.18, -0.18, 0.18, 0.18, 8, 10.5, 0xb45309);
      drawBox(g, cx, cy, -0.18, -0.18, 0.18, -0.11, 10.5, 19, 0x92400e);
      return;
    }

    case 'lamp': {
      // Floor lamp with brass base, slender pole, and warm cream shade
      const base = isoLocal(cx, cy, 0, 0, 0.5);
      g.ellipse(base[0], base[1], 6, 3.2).fill(0x78350f);
      const p0 = isoLocal(cx, cy, 0, 0, 1);
      const p1 = isoLocal(cx, cy, 0, 0, 21);
      g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]).stroke({ color: 0xb45309, width: 2.2 });
      // Shade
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
      return;
    }

    case 'medical_bed': {
      // Hospital/clinic exam bed with steel frame, white mattress, teal blanket & pillow
      drawBox(g, cx, cy, -0.38, -0.24, 0.38, 0.24, 0, 7, 0x94a3b8);
      drawBox(g, cx, cy, -0.36, -0.22, 0.36, 0.22, 7, 11.5, 0xf8fafc);
      // Teal blanket fold
      drawBox(g, cx, cy, -0.02, -0.22, 0.36, 0.22, 11.5, 12.6, 0x14b8a6);
      // White pillow
      drawBox(g, cx, cy, -0.32, -0.14, -0.14, 0.14, 11.5, 13.8, 0xe2e8f0);
      // Metallic headboard
      drawBox(g, cx, cy, -0.39, -0.23, -0.34, 0.23, 7, 17, 0xcbd5e1);
      return;
    }

    case 'coffee_machine': {
      // Café bar counter + chrome espresso machine + ceramic mugs
      drawBox(g, cx, cy, -0.32, -0.24, 0.32, 0.24, 0, 13, 0x78350f);
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 13, 15, 0xd6d3d1);
      drawBox(g, cx, cy, -0.22, -0.16, 0.2, 0.14, 15, 24, 0x94a3b8);
      drawBox(g, cx, cy, -0.18, -0.12, 0.16, 0.1, 24, 25.5, 0x475569);
      // Two tiny white espresso mugs
      for (const mu of [-0.08, 0.08]) {
        const mp = isoLocal(cx, cy, mu, 0.12, 16.5);
        g.circle(mp[0], mp[1], 1.8).fill(0xf8fafc);
      }
      return;
    }

    case 'pastry_case': {
      // Bakery glass-fronted display case with golden pastries inside
      drawBox(g, cx, cy, -0.34, -0.24, 0.34, 0.24, 0, 11, 0xb45309);
      drawBox(g, cx, cy, -0.32, -0.22, 0.32, 0.22, 11, 19, 0xbae6fd);
      // Warm croissants/pastries inside glass
      for (const [pu, pv] of [
        [-0.16, -0.04],
        [0, -0.02],
        [0.16, 0.04],
      ] as const) {
        const pp = isoLocal(cx, cy, pu, pv, 13.5);
        g.ellipse(pp[0], pp[1], 3.2, 1.9).fill(0xd97706);
      }
      return;
    }

    case 'dining_table': {
      // Wide warm wood tabletop on 4 tapered legs with 2 placemats
      for (const [lu, lv] of [
        [-0.28, -0.22],
        [0.24, -0.22],
        [-0.28, 0.18],
        [0.24, 0.18],
      ] as const) {
        drawBox(g, cx, cy, lu, lv, lu + 0.05, lv + 0.05, 0, 11, 0x78350f);
      }
      drawBox(g, cx, cy, -0.34, -0.26, 0.34, 0.26, 11, 13.5, 0xb45309);
      // Two small plates on top
      for (const [pu, pv] of [
        [-0.14, 0],
        [0.14, 0],
      ] as const) {
        const pp = isoLocal(cx, cy, pu, pv, 14);
        g.ellipse(pp[0], pp[1], 3.4, 1.8).fill(0xf8fafc);
      }
      return;
    }

    case 'plant_pot': {
      // Terracotta planter pot + lush layered indoor foliage
      drawBox(g, cx, cy, -0.16, -0.16, 0.16, 0.16, 0, 10, 0xc2410c);
      drawQuad(g, cx, cy, -0.14, -0.14, 0.14, 0.14, 10.2).fill(0x451a03);
      const c0 = isoLocal(cx, cy, 0, 0, 16);
      const c1 = isoLocal(cx, cy, -0.1, 0.05, 19);
      const c2 = isoLocal(cx, cy, 0.1, -0.05, 20);
      const c3 = isoLocal(cx, cy, 0, 0, 23);
      g.circle(c0[0], c0[1], 6.5).fill(0x15803d);
      g.circle(c1[0], c1[1], 5.2).fill(0x16a34a);
      g.circle(c2[0], c2[1], 5.2).fill(0x22c55e);
      g.circle(c3[0], c3[1], 4.2).fill(0x4ade80);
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
