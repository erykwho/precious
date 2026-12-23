import type { Graphics } from 'pixi.js';
import type {
  BodyBuild,
  FacialHairStyle,
  FoodItemId,
  GlassesStyle,
  HairStyle,
  NpcAppearance,
  NpcSocialCue,
} from '@precious/core';
import {
  type CharacterPose,
  type CharacterPoseInput,
  HEAD_RADIUS_X,
  HEAD_RADIUS_Y,
  type Limb2Seg,
  computeCharacterPose,
  computeCharacterPoseKey,
} from './characterMath';
import { shadeHex } from './streetscapeRenderer';

export type { HairStyle };

export interface CharacterAppearance extends NpcAppearance {
  jacketHex?: number;
  shoeHex?: number;
  umbrellaHex?: number;
  hairStyle?: HairStyle;
  bodyBuild?: BodyBuild;
  heightScale?: number;
  shoulderScale?: number;
  facialHair?: FacialHairStyle;
  glasses?: GlassesStyle;
}

export interface ArticulatedCharacterOptions {
  castShadowActive: boolean;
  equippedWeaponId?: FoodItemId | null;
  isSwinging?: boolean;
  socialCue?: NpcSocialCue;
  ageYears?: number;
  wetness?: number;
  hasInjuries?: boolean;
}

export interface ArticulatedCharacterState {
  graphics: Graphics;
  lastPoseKey: string;
}

export const PLAYER_APPEARANCE: CharacterAppearance = {
  skinHex: 0xe8b896,
  hairHex: 0x3b2416,
  shirtHex: 0x2b4c7e,
  jacketHex: 0x1e3a5f,
  pantsHex: 0x1e293b,
  accentHex: 0xe2e8f0,
  shoeHex: 0x3f2e21,
  umbrellaHex: 0x0f766e,
  hairStyle: 'parted',
  bodyBuild: 'average',
  heightScale: 1.0,
  shoulderScale: 1.0,
  facialHair: 'none',
  glasses: 'none',
};

export const HOSTILE_NPC_APPEARANCE: CharacterAppearance = {
  skinHex: 0xd9a886,
  hairHex: 0x0f172a,
  shirtHex: 0x1f2937,
  jacketHex: 0x111827,
  pantsHex: 0x111827,
  accentHex: 0xdc2626,
  shoeHex: 0x0f172a,
  umbrellaHex: 0x334155,
  hairStyle: 'short',
  bodyBuild: 'broad',
  heightScale: 1.02,
  shoulderScale: 1.1,
  facialHair: 'stubble',
  glasses: 'none',
};

const HAIR_STYLES: ReadonlyArray<HairStyle> = ['short', 'parted', 'bob', 'bun', 'curly', 'buzz', 'long'];

/**
 * Deterministically derives a hair style from an NPC's personaId (zero Math.random).
 */
export function deriveNpcHairStyle(personaId: string): HairStyle {
  let h = 2166136261;
  for (let i = 0; i < personaId.length; i += 1) {
    h ^= personaId.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return HAIR_STYLES[h % HAIR_STYLES.length] ?? 'short';
}

function desaturateIfDead(hex: number, isDead: boolean): number {
  if (!isDead) return hex;
  const r = (hex >> 16) & 0xff;
  const g = (hex >> 8) & 0xff;
  const b = hex & 0xff;
  const lum = Math.round((r * 0.3 + g * 0.59 + b * 0.11) * 0.62);
  return (lum << 16) | (lum << 8) | lum;
}

function darkenForWetness(hex: number, wetness: number): number {
  if (wetness <= 10) return hex;
  const factor = 1 - Math.min(0.24, (wetness / 100) * 0.24);
  return shadeHex(hex, factor);
}

/**
 * Draws a tapered 2D segment (quad) between (x0, y0) and (x1, y1) with radii r0 and r1.
 */
function drawTaperedSegment(
  g: Graphics,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r0: number,
  r1: number,
  color: number,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) {
    g.circle(x0, y0, Math.max(r0, r1)).fill(color);
    return;
  }
  const nx = -dy / len;
  const ny = dx / len;
  g.poly([
    x0 + nx * r0,
    y0 + ny * r0,
    x1 + nx * r1,
    y1 + ny * r1,
    x1 - nx * r1,
    y1 - ny * r1,
    x0 - nx * r0,
    y0 - ny * r0,
  ]).fill(color);
}

/**
 * Draws an anatomically contoured limb segment with midpoint muscle bulge,
 * 3-tone directional volumetric shading (sunlit upper-left, midtone core, shaded right),
 * and subtle dark contour for crisp readability at isometric zoom.
 */
function drawSculptedLimbSegment(
  g: Graphics,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r0: number,
  rMid: number,
  r1: number,
  baseHex: number,
  midFrac = 0.42,
  shadeMul = 1.0,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 0.05) {
    g.circle(x0, y0, Math.max(r0, r1)).fill(shadeHex(baseHex, shadeMul));
    return;
  }
  const nx = -dy / len;
  const ny = dx / len;
  const mx = x0 + dx * midFrac;
  const my = y0 + dy * midFrac;

  const sideSign = nx >= 0 ? -1 : 1; // Sun from upper-left (-x, -y)
  const lx = nx * sideSign;
  const ly = ny * sideSign;

  const midColor = shadeHex(baseHex, shadeMul);
  const litColor = shadeHex(baseHex, shadeMul * 1.15);
  const shadowColor = shadeHex(baseHex, shadeMul * 0.76);
  const edgeColor = shadeHex(baseHex, shadeMul * 0.56);

  // Full contoured muscle silhouette
  g.poly([
    x0 + lx * r0,
    y0 + ly * r0,
    mx + lx * rMid,
    my + ly * rMid,
    x1 + lx * r1,
    y1 + ly * r1,
    x1 - lx * r1,
    y1 - ly * r1,
    mx - lx * rMid,
    my - ly * rMid,
    x0 - lx * r0,
    y0 - ly * r0,
  ])
    .fill(midColor)
    .stroke({ color: edgeColor, width: 0.45, alpha: 0.36 });

  // Sunlit highlight ridge along light-facing side
  g.poly([
    x0 + lx * (r0 * 0.85),
    y0 + ly * (r0 * 0.85),
    mx + lx * (rMid * 0.88),
    my + ly * (rMid * 0.88),
    x1 + lx * (r1 * 0.82),
    y1 + ly * (r1 * 0.82),
    x1 + lx * (r1 * 0.2),
    y1 + ly * (r1 * 0.2),
    mx + lx * (rMid * 0.22),
    my + ly * (rMid * 0.22),
    x0 + lx * (r0 * 0.22),
    y0 + ly * (r0 * 0.22),
  ]).fill({ color: litColor, alpha: 0.65 });

  // Core shadow strip along opposite side
  g.poly([
    x0 - lx * (r0 * 0.16),
    y0 - ly * (r0 * 0.16),
    mx - lx * (rMid * 0.14),
    my - ly * (rMid * 0.14),
    x1 - lx * (r1 * 0.14),
    y1 - ly * (r1 * 0.14),
    x1 - lx * (r1 * 0.96),
    y1 - ly * (r1 * 0.96),
    mx - lx * (rMid * 0.96),
    my - ly * (rMid * 0.96),
    x0 - lx * (r0 * 0.96),
    y0 - ly * (r0 * 0.96),
  ]).fill({ color: shadowColor, alpha: 0.72 });
}

function drawLeg(
  g: Graphics,
  limb: Limb2Seg,
  pantsHex: number,
  shoeHex: number,
  isBack: boolean,
  bodyScreenX: number,
  buildMul: number,
  showBandage: boolean,
): void {
  const shadeMul = isBack ? 0.79 : 1.0;
  const kneeCapColor = shadeHex(pantsHex, shadeMul * 0.92);
  const creaseColor = shadeHex(pantsHex, shadeMul * 0.58);
  const shoeColor = shadeHex(shoeHex, isBack ? 0.8 : 1.0);
  const shoeHighlight = shadeHex(shoeHex, isBack ? 1.02 : 1.28);
  const soleColor = 0x0f172a;

  // Sculpted thigh with quadriceps volume tapering toward knee
  drawSculptedLimbSegment(
    g,
    limb.origin.sx,
    limb.origin.sy,
    limb.mid.sx,
    limb.mid.sy,
    2.25 * buildMul,
    2.05 * buildMul,
    1.62 * buildMul,
    pantsHex,
    0.4,
    shadeMul,
  );

  // Articulated knee cap & fabric crease line
  g.circle(limb.mid.sx, limb.mid.sy, 1.56 * buildMul).fill(kneeCapColor);
  g.moveTo(limb.mid.sx - 1.1 * buildMul, limb.mid.sy + 0.35)
    .lineTo(limb.mid.sx + 1.05 * buildMul, limb.mid.sy + 0.25)
    .stroke({ color: creaseColor, width: 0.55, alpha: 0.5 });

  // Sculpted calf tapering to trouser cuff/ankle
  drawSculptedLimbSegment(
    g,
    limb.mid.sx,
    limb.mid.sy,
    limb.end.sx,
    limb.end.sy,
    1.56 * buildMul,
    1.68 * buildMul,
    1.16 * buildMul,
    pantsHex,
    0.34,
    shadeMul * 0.95,
  );

  // Subtle trouser hem cuff
  g.ellipse(limb.end.sx, limb.end.sy - 0.55, 1.28 * buildMul, 0.45).fill(
    shadeHex(pantsHex, shadeMul * 0.68),
  );

  // Optional medical bandage wrap on injured right shin
  if (showBandage) {
    const bx = limb.mid.sx + (limb.end.sx - limb.mid.sx) * 0.58;
    const by = limb.mid.sy + (limb.end.sy - limb.mid.sy) * 0.58;
    drawTaperedSegment(
      g,
      bx - (limb.end.sx - limb.mid.sx) * 0.16,
      by - (limb.end.sy - limb.mid.sy) * 0.16,
      bx + (limb.end.sx - limb.mid.sx) * 0.16,
      by + (limb.end.sy - limb.mid.sy) * 0.16,
      1.68 * buildMul,
      1.48 * buildMul,
      0xf1f5f9,
    );
    g.moveTo(bx - 1.3 * buildMul, by - 0.2)
      .lineTo(bx + 1.3 * buildMul, by + 0.35)
      .stroke({ color: 0xdc2626, width: 0.65, alpha: 0.72 });
  }

  // Sculpted 3D shoe reflecting heel-strike / flat-foot / toe-off pitch
  if (limb.foot) {
    const { heel, toe } = limb.foot;
    // Outsole base
    drawTaperedSegment(g, heel.sx, heel.sy + 0.6, toe.sx, toe.sy + 0.6, 1.32, 1.15, soleColor);
    g.circle(heel.sx, heel.sy + 0.55, 1.28).fill(soleColor);
    g.circle(toe.sx, toe.sy + 0.55, 1.12).fill(soleColor);

    // Midsole hairline
    drawTaperedSegment(g, heel.sx, heel.sy + 0.25, toe.sx, toe.sy + 0.25, 1.26, 1.08, 0x475569);

    // Leather/canvas upper body
    drawTaperedSegment(g, heel.sx, heel.sy - 0.05, toe.sx, toe.sy - 0.05, 1.22, 1.0, shoeColor);
    g.circle(heel.sx, heel.sy - 0.15, 1.22).fill(shadeHex(shoeColor, 0.88));
    g.circle(toe.sx, toe.sy - 0.08, 1.02).fill(shoeColor);

    // Sunlit vamp highlight
    const vampX = heel.sx + (toe.sx - heel.sx) * 0.55;
    const vampY = heel.sy + (toe.sy - heel.sy) * 0.55 - 0.4;
    g.ellipse(vampX, vampY, 0.9, 0.38).fill({ color: shoeHighlight, alpha: 0.55 });
  } else {
    const toeX = limb.end.sx + bodyScreenX * 1.1;
    const toeY = limb.end.sy + 0.6;
    g.ellipse(toeX, toeY + 0.55, 2.35, 1.1).fill(soleColor);
    g.ellipse(toeX, toeY - 0.05, 2.15, 0.95).fill(shoeColor);
  }
}

function drawArm(
  g: Graphics,
  limb: Limb2Seg,
  sleeveHex: number,
  skinHex: number,
  isBack: boolean,
  buildMul: number,
  showBandage: boolean,
): void {
  const shadeMul = isBack ? 0.8 : 1.0;
  const elbowColor = shadeHex(sleeveHex, shadeMul * 0.86);
  const cuffColor = shadeHex(sleeveHex, shadeMul * 0.66);
  const handColor = shadeHex(skinHex, isBack ? 0.86 : 1.0);
  const handShadow = shadeHex(skinHex, isBack ? 0.68 : 0.82);

  // Smooth deltoid shoulder cap integrated into torso
  g.circle(limb.origin.sx, limb.origin.sy, 1.85 * buildMul).fill(shadeHex(sleeveHex, shadeMul * 1.04));

  // Upper arm with subtle bicep/tricep volume
  drawSculptedLimbSegment(
    g,
    limb.origin.sx,
    limb.origin.sy,
    limb.mid.sx,
    limb.mid.sy,
    1.62 * buildMul,
    1.52 * buildMul,
    1.28 * buildMul,
    sleeveHex,
    0.45,
    shadeMul * 1.02,
  );

  // Elbow bend
  g.circle(limb.mid.sx, limb.mid.sy, 1.24 * buildMul).fill(elbowColor);

  // Forearm tapering to wrist cuff
  const wristX = limb.mid.sx + (limb.end.sx - limb.mid.sx) * 0.88;
  const wristY = limb.mid.sy + (limb.end.sy - limb.mid.sy) * 0.88;
  drawSculptedLimbSegment(
    g,
    limb.mid.sx,
    limb.mid.sy,
    wristX,
    wristY,
    1.24 * buildMul,
    1.22 * buildMul,
    0.92 * buildMul,
    sleeveHex,
    0.3,
    shadeMul * 0.94,
  );

  // Optional forearm bandage if injured
  if (showBandage) {
    const bx = limb.mid.sx + (wristX - limb.mid.sx) * 0.56;
    const by = limb.mid.sy + (wristY - limb.mid.sy) * 0.56;
    g.ellipse(bx, by, 1.35 * buildMul, 0.95).fill(0xf1f5f9);
    g.moveTo(bx - 0.9, by - 0.1)
      .lineTo(bx + 0.9, by + 0.25)
      .stroke({ color: 0xdc2626, width: 0.55, alpha: 0.65 });
  }

  // Sleeve cuff ring + exposed wrist
  g.ellipse(wristX, wristY, 0.98 * buildMul, 0.45).fill(cuffColor);
  drawTaperedSegment(g, wristX, wristY, limb.end.sx, limb.end.sy, 0.82, 0.78, handColor);

  // Shaped hand (palm ovoid + thumb hint, not a plain ball)
  const hdx = limb.end.sx - limb.mid.sx;
  const hdy = limb.end.sy - limb.mid.sy;
  const hLen = Math.hypot(hdx, hdy) || 1;
  const ux = hdx / hLen;
  const uy = hdy / hLen;
  const palmX = limb.end.sx + ux * 0.65;
  const palmY = limb.end.sy + uy * 0.65;
  g.ellipse(palmX, palmY, 1.15, 0.88).fill(handColor).stroke({ color: handShadow, width: 0.4, alpha: 0.55 });
  g.circle(limb.end.sx - uy * 0.65, limb.end.sy + ux * 0.65, 0.45).fill(handColor);
}

function drawTorso(
  g: Graphics,
  pose: CharacterPose,
  shirtHex: number,
  jacketHex: number | undefined,
  pantsHex: number,
  accentHex: number,
  wetness: number,
): void {
  const zs = Math.max(0.18, pose.zScale);
  const top = pose.chest;
  const mid = pose.waist;
  const bot = pose.pelvis;

  const hasDistinctJacket = jacketHex !== undefined && jacketHex !== shirtHex;
  const outerBase = darkenForWetness(jacketHex ?? shirtHex, wetness);
  const sunlitColor = shadeHex(outerBase, 1.13);
  const midColor = outerBase;
  const shadedColor = shadeHex(outerBase, 0.74);
  const seamColor = shadeHex(outerBase, 0.52);

  if (pose.isLying) {
    const dx = top.sx - bot.sx;
    const dy = top.sy - bot.sy;
    const len = Math.hypot(dx, dy) || 1;
    const halfW = 4.3 * pose.shoulderScale;
    const waistW = 3.55 * pose.shoulderScale;
    const nx = -dy / len;
    const ny = dx / len;
    g.poly([
      bot.sx - nx * waistW,
      bot.sy - ny * waistW,
      mid.sx - nx * (waistW * 0.94),
      mid.sy - ny * (waistW * 0.94),
      top.sx - nx * halfW,
      top.sy - ny * halfW,
      top.sx + nx * halfW,
      top.sy + ny * halfW,
      mid.sx + nx * (waistW * 0.94),
      mid.sy + ny * (waistW * 0.94),
      bot.sx + nx * waistW,
      bot.sy + ny * waistW,
    ])
      .fill(midColor)
      .stroke({ color: seamColor, width: 0.5, alpha: 0.45 });

    // Subtle shaded lower side
    g.poly([
      bot.sx,
      bot.sy,
      top.sx,
      top.sy,
      top.sx + nx * halfW,
      top.sy + ny * halfW,
      bot.sx + nx * waistW,
      bot.sy + ny * waistW,
    ]).fill({ color: shadedColor, alpha: 0.65 });

    // Belt line
    g.moveTo(bot.sx - nx * waistW, bot.sy - ny * waistW)
      .lineTo(bot.sx + nx * waistW, bot.sy + ny * waistW)
      .stroke({ color: 0x1e293b, width: 1.5 });
    return;
  }

  // Top-down shoulder capsule when near pure top-down pitch (prevents 0px horizontal squash)
  if (pose.topDownBlend > 0.35) {
    const lS = pose.shoulderLeft;
    const rS = pose.shoulderRight;
    const thick = 2.85 * pose.shoulderScale + pose.topDownBlend * 1.1;
    drawTaperedSegment(g, lS.sx, lS.sy, rS.sx, rS.sy, thick, thick, sunlitColor);
    g.circle(lS.sx, lS.sy, thick).fill(sunlitColor);
    g.circle(rS.sx, rS.sy, thick).fill(shadedColor);
    g.circle(pose.neck.sx, pose.neck.sy, 2.35).fill(accentHex);
    if (pose.topDownBlend >= 0.85) {
      return;
    }
  }

  const chestW = pose.torsoHalfW + pose.breathExpand;
  const waistW = chestW * 0.78;
  const hipW = chestW * 0.88;

  const trapTopY = pose.neck.sy + 0.5 * zs;
  const shoulderY = top.sy - 2.6 * zs;
  const waistY = mid.sy;
  const hipY = bot.sy + 1.0 * zs;

  const neckLeftX = pose.neck.sx - 1.55;
  const neckRightX = pose.neck.sx + 1.55;

  // Pelvis / hip seat bridge in pants color so legs connect seamlessly
  g.poly([
    bot.sx - hipW,
    hipY - 0.8 * zs,
    bot.sx + hipW,
    hipY - 0.8 * zs,
    bot.sx + hipW * 0.94,
    hipY + 2.2 * zs,
    bot.sx - hipW * 0.94,
    hipY + 2.2 * zs,
  ]).fill(shadeHex(pantsHex, 0.88));

  // Anatomically contoured torso silhouette: trapezius -> shoulders -> tapered waist -> hips
  g.poly([
    neckLeftX,
    trapTopY,
    top.sx - chestW,
    shoulderY,
    mid.sx - waistW,
    waistY,
    bot.sx - hipW,
    hipY,
    bot.sx + hipW,
    hipY,
    mid.sx + waistW,
    waistY,
    top.sx + chestW,
    shoulderY,
    neckRightX,
    trapTopY,
  ])
    .fill(midColor)
    .stroke({ color: seamColor, width: 0.45, alpha: 0.42 });

  // Volumetric sunlit left plane
  g.poly([
    neckLeftX,
    trapTopY,
    top.sx - chestW,
    shoulderY,
    mid.sx - waistW,
    waistY,
    bot.sx - hipW,
    hipY,
    bot.sx - hipW * 0.08,
    hipY,
    mid.sx - waistW * 0.1,
    waistY,
    top.sx - chestW * 0.08,
    shoulderY,
    pose.neck.sx - 0.1,
    trapTopY,
  ]).fill({ color: sunlitColor, alpha: 0.52 });

  // Volumetric shadow right plane
  g.poly([
    pose.neck.sx + 0.12,
    trapTopY,
    top.sx + chestW * 0.12,
    shoulderY,
    mid.sx + waistW * 0.12,
    waistY,
    bot.sx + hipW * 0.12,
    hipY,
    bot.sx + hipW,
    hipY,
    mid.sx + waistW,
    waistY,
    top.sx + chestW,
    shoulderY,
    neckRightX,
    trapTopY,
  ]).fill({ color: shadedColor, alpha: 0.68 });

  // Soft wet-shoulder sheen when rained on
  if (wetness >= 35 && zs > 0.35) {
    g.ellipse(top.sx - chestW * 0.38, shoulderY + 0.4 * zs, chestW * 0.42, 0.9 * zs).fill({
      color: 0xe0f2fe,
      alpha: Math.min(0.26, (wetness / 100) * 0.28),
    });
  }

  // Collar, inner shirt, lapels, drapery folds
  const frontShift = pose.bodyScreenX * (chestW * 0.26);
  if (pose.bodyFacingCam > -0.15 && zs > 0.3) {
    // Inner shirt / collar triangle
    const vW = Math.max(1.25, chestW * 0.34);
    g.poly([
      pose.neck.sx + frontShift * 0.5 - vW,
      trapTopY + 0.2 * zs,
      pose.neck.sx + frontShift * 0.5 + vW,
      trapTopY + 0.2 * zs,
      top.sx + frontShift * 0.85,
      shoulderY + 5.8 * zs,
    ]).fill(hasDistinctJacket ? darkenForWetness(shirtHex, wetness) : accentHex);

    // Subtle neck shadow inside collar V
    g.poly([
      pose.neck.sx + frontShift * 0.5 - vW * 0.62,
      trapTopY + 0.2 * zs,
      pose.neck.sx + frontShift * 0.5 + vW * 0.62,
      trapTopY + 0.2 * zs,
      pose.neck.sx + frontShift * 0.5,
      trapTopY + 2.3 * zs,
    ]).fill({ color: 0x0f172a, alpha: 0.24 });

    // Jacket front opening & lapels
    if (hasDistinctJacket) {
      const placketX = top.sx + frontShift * 0.85;
      g.moveTo(placketX - 0.55, shoulderY + 5.6 * zs)
        .lineTo(bot.sx + frontShift * 0.65 - 0.55, hipY - 0.8 * zs)
        .stroke({ color: seamColor, width: 0.65, alpha: 0.72 });
      // Crisp lapels
      g.moveTo(pose.neck.sx + frontShift * 0.5 - vW, trapTopY + 0.4 * zs)
        .lineTo(placketX - 0.9, shoulderY + 4.4 * zs)
        .stroke({ color: sunlitColor, width: 0.75, alpha: 0.78 });
      g.moveTo(pose.neck.sx + frontShift * 0.5 + vW, trapTopY + 0.4 * zs)
        .lineTo(placketX + 0.9, shoulderY + 4.4 * zs)
        .stroke({ color: shadedColor, width: 0.75, alpha: 0.82 });
      // Pocket welt hint on chest/hip
      g.moveTo(mid.sx - waistW * 0.72, waistY + 2.1 * zs)
        .lineTo(mid.sx - waistW * 0.34, waistY + 2.35 * zs)
        .stroke({ color: seamColor, width: 0.55, alpha: 0.6 });
    } else {
      // Subtle center chest drape line on shirt
      g.moveTo(top.sx + frontShift * 0.6, shoulderY + 2.2 * zs)
        .lineTo(mid.sx + frontShift * 0.4, waistY + 1.0 * zs)
        .stroke({ color: seamColor, width: 0.45, alpha: 0.35 });
    }

    // Diagonal fabric drapery folds near waist
    g.moveTo(mid.sx - waistW * 0.68, waistY - 1.2 * zs)
      .lineTo(mid.sx - waistW * 0.16, waistY + 0.9 * zs)
      .stroke({ color: seamColor, width: 0.45, alpha: 0.38 });
    g.moveTo(mid.sx + waistW * 0.62, waistY - 0.6 * zs)
      .lineTo(mid.sx + waistW * 0.14, waistY + 1.1 * zs)
      .stroke({ color: seamColor, width: 0.45, alpha: 0.34 });
  } else if (zs > 0.3) {
    // Back collar & center back seam
    g.ellipse(pose.neck.sx, trapTopY + 0.3 * zs, chestW * 0.36, 0.85 * zs).fill(
      shadeHex(hasDistinctJacket ? shirtHex : accentHex, 0.82),
    );
    g.moveTo(top.sx, shoulderY + 1.4 * zs)
      .lineTo(bot.sx, hipY - 1.4 * zs)
      .stroke({ color: seamColor, width: 0.5, alpha: 0.4 });
  }

  // Waist belt & subtle metallic buckle
  const beltY = hipY - 0.95 * zs;
  const beltHalfH = Math.max(0.45, 0.72 * zs);
  g.poly([
    bot.sx - hipW,
    beltY - beltHalfH,
    bot.sx + hipW,
    beltY - beltHalfH,
    bot.sx + hipW,
    beltY + beltHalfH,
    bot.sx - hipW,
    beltY + beltHalfH,
  ]).fill(0x1e293b);

  if (pose.bodyFacingCam > -0.1 && zs > 0.35) {
    const buckleX = bot.sx + pose.bodyScreenX * (hipW * 0.3);
    g.rect(buckleX - 0.95, beltY - 0.65 * zs, 1.9, Math.max(0.7, 1.3 * zs)).fill(0xcbd5e1);
  }
}

function drawHead(
  g: Graphics,
  pose: CharacterPose,
  skinHex: number,
  hairHex: number,
  hairStyle: HairStyle,
  facialHair: FacialHairStyle = 'none',
  glasses: GlassesStyle = 'none',
  ageYears = 25,
): void {
  const zs = Math.max(0.22, pose.zScale);
  const hx = pose.headCenter.sx;
  const hy = pose.headCenter.sy;
  const rx = HEAD_RADIUS_X;
  const ry = HEAD_RADIUS_Y;

  const neckBase = shadeHex(skinHex, 0.85);
  const neckShadow = shadeHex(skinHex, 0.66);
  const skinHighlight = shadeHex(skinHex, 1.12);
  const skinShadow = shadeHex(skinHex, 0.81);
  const hairHighlight = shadeHex(hairHex, 1.24);
  const hairDark = shadeHex(hairHex, 0.72);

  // Anatomical neck cylinder + cast shadow directly under jawline
  if (pose.topDownBlend < 0.85) {
    drawTaperedSegment(
      g,
      pose.neck.sx,
      pose.neck.sy + 0.9 * zs,
      hx,
      hy + 1.55 * zs,
      1.32,
      1.18,
      neckBase,
    );
    // Jawline cast shadow on upper neck
    g.ellipse(hx + pose.headScreenX * 0.25, hy + 2.25 * zs, 1.45, 0.85 * zs).fill({
      color: neckShadow,
      alpha: 0.58,
    });
  }

  // Back hair volume behind cranium/neck (bob / long / curly / bun)
  if (hairStyle === 'bob') {
    g.ellipse(pose.hairBack.sx, pose.hairBack.sy + 1.8 * zs, rx * 1.18, ry * 1.05).fill(hairDark);
  } else if (hairStyle === 'long') {
    g.ellipse(pose.hairBack.sx, pose.hairBack.sy + 3.4 * zs, rx * 1.2, ry * 1.42).fill(hairDark);
  } else if (hairStyle === 'curly') {
    g.circle(pose.hairBack.sx - 1.7, pose.hairBack.sy + 0.5 * zs, 2.05).fill(hairDark);
    g.circle(pose.hairBack.sx + 1.7, pose.hairBack.sy + 0.5 * zs, 2.05).fill(hairDark);
    g.circle(pose.hairBack.sx, pose.hairBack.sy - 0.8 * zs, 2.15).fill(hairDark);
  } else if (hairStyle === 'bun') {
    g.circle(pose.hairBack.sx, pose.hairBack.sy - 0.55 * zs, 1.55).fill(hairDark);
  }

  // Ears (drawn behind face plane when visible)
  const earVis = 1 - pose.topDownBlend * 0.8;
  if (earVis > 0.25 && !pose.isLying) {
    if (pose.earLeft.depth <= pose.headCenter.depth + 0.6) {
      g.ellipse(pose.earLeft.sx, pose.earLeft.sy, 0.55, 0.9 * zs).fill(skinShadow);
    }
    if (pose.earRight.depth <= pose.headCenter.depth + 0.6) {
      g.ellipse(pose.earRight.sx, pose.earRight.sy, 0.55, 0.9 * zs).fill(skinShadow);
    }
  }

  // Sculpted cranial + tapered jawline/chin silhouette (NOT a balloon circle!)
  if (pose.topDownBlend > 0.72) {
    g.ellipse(hx, hy, rx * 1.02, rx * 0.95).fill(skinHex);
  } else {
    const jawDir = pose.headScreenX * 0.55;
    g.poly([
      hx - rx * 0.92,
      hy - ry * 0.45 * zs,
      hx - rx * 0.55,
      hy - ry * 0.96 * zs,
      hx + rx * 0.55,
      hy - ry * 0.96 * zs,
      hx + rx * 0.92,
      hy - ry * 0.45 * zs,
      hx + rx * 0.88,
      hy + ry * 0.25 * zs,
      hx + jawDir + rx * 0.52,
      hy + ry * 0.72 * zs,
      hx + jawDir,
      hy + ry * 0.98 * zs,
      hx + jawDir - rx * 0.52,
      hy + ry * 0.72 * zs,
      hx - rx * 0.88,
      hy + ry * 0.25 * zs,
    ])
      .fill(skinHex)
      .stroke({ color: skinShadow, width: 0.35, alpha: 0.32 });
  }

  // Volumetric cheek/temple shading (warm sunlit left cheek, cool shadow right side)
  g.ellipse(hx - rx * 0.36, hy + 0.1 * zs, rx * 0.38, ry * 0.45 * zs).fill({
    color: skinHighlight,
    alpha: 0.34,
  });
  g.ellipse(hx + rx * 0.45, hy + 0.3 * zs, rx * 0.42, ry * 0.72 * zs).fill({
    color: skinShadow,
    alpha: 0.44,
  });

  // Facial features when facing toward camera
  const pitchFaceVisibility = 1 - pose.topDownBlend * 0.85;
  if (pose.faceFacingCam >= 0.08 && pitchFaceVisibility > 0.12) {
    const eyeAlpha = Math.min(1, (pose.faceFacingCam - 0.08) / 0.32) * pitchFaceVisibility;
    const lEye = pose.leftEye;
    const rEye = pose.rightEye;
    const midEyeX = (lEye.sx + rEye.sx) * 0.5;
    const midEyeY = (lEye.sy + rEye.sy) * 0.5;

    // Subtle brow ridge / eye-socket shadow
    g.ellipse(lEye.sx, lEye.sy - 0.15 * zs, 0.78, 0.55 * zs).fill({
      color: skinShadow,
      alpha: eyeAlpha * 0.35,
    });
    g.ellipse(rEye.sx, rEye.sy - 0.15 * zs, 0.78, 0.55 * zs).fill({
      color: skinShadow,
      alpha: eyeAlpha * 0.35,
    });

    // Sculpted nose bridge highlight + underside shadow
    const noseX = pose.nose.sx;
    const noseY = pose.nose.sy;
    g.moveTo(midEyeX, midEyeY + 0.1 * zs)
      .lineTo(noseX, noseY - 0.1 * zs)
      .stroke({ color: skinHighlight, width: 0.55, alpha: eyeAlpha * 0.65 });
    g.ellipse(noseX, noseY + 0.25 * zs, 0.42, 0.24 * zs).fill({
      color: skinShadow,
      alpha: eyeAlpha * 0.55,
    });

    // Facial hair (stubble / contoured beard / mustache)
    if (facialHair !== 'none') {
      const chinY = midEyeY + 1.85 * zs;
      if (facialHair === 'beard') {
        g.poly([
          lEye.sx - 0.65,
          midEyeY + 0.9 * zs,
          rEye.sx + 0.65,
          midEyeY + 0.9 * zs,
          midEyeX + 1.25,
          chinY + 0.25 * zs,
          midEyeX,
          chinY + 0.78 * zs,
          midEyeX - 1.25,
          chinY + 0.25 * zs,
        ]).fill({ color: hairDark, alpha: eyeAlpha * 0.88 });
      } else if (facialHair === 'stubble') {
        g.ellipse(midEyeX, chinY - 0.05 * zs, 1.65, 1.0 * Math.max(0.42, zs)).fill({
          color: hairDark,
          alpha: eyeAlpha * 0.34,
        });
      } else if (facialHair === 'mustache') {
        g.ellipse(midEyeX, noseY + 0.62 * zs, 1.05, 0.32).fill({
          color: hairDark,
          alpha: eyeAlpha * 0.88,
        });
      }
    }

    // Subtle natural mouth line (hidden under full beard)
    if (facialHair !== 'beard' && !pose.isLying) {
      const mouthY = noseY + 1.02 * zs;
      g.moveTo(midEyeX - 0.65, mouthY)
        .lineTo(midEyeX + 0.65, mouthY)
        .stroke({ color: shadeHex(skinHex, 0.58), width: 0.45, alpha: eyeAlpha * 0.65 });
    }

    // Subtle age lines for older characters
    if (ageYears >= 50 && !pose.isLying) {
      g.moveTo(midEyeX - 0.95, midEyeY - 1.15 * zs)
        .lineTo(midEyeX + 0.95, midEyeY - 1.15 * zs)
        .stroke({ color: skinShadow, width: 0.35, alpha: eyeAlpha * 0.4 });
    }

    if (pose.isLying) {
      // Closed resting eyes
      g.moveTo(lEye.sx - 0.55, lEye.sy)
        .lineTo(lEye.sx + 0.55, lEye.sy + 0.15)
        .stroke({ color: 0x0f172a, width: 0.6, alpha: eyeAlpha });
      g.moveTo(rEye.sx - 0.55, rEye.sy + 0.15)
        .lineTo(rEye.sx + 0.55, rEye.sy)
        .stroke({ color: 0x0f172a, width: 0.6, alpha: eyeAlpha });
    } else {
      // Realistic small eyes (subtle sclera + dark iris)
      g.ellipse(lEye.sx, lEye.sy, 0.52, 0.34).fill({ color: 0xf8fafc, alpha: eyeAlpha * 0.82 });
      g.ellipse(rEye.sx, rEye.sy, 0.52, 0.34).fill({ color: 0xf8fafc, alpha: eyeAlpha * 0.82 });
      g.circle(lEye.sx, lEye.sy, 0.34).fill({ color: 0x0f172a, alpha: eyeAlpha });
      g.circle(rEye.sx, rEye.sy, 0.34).fill({ color: 0x0f172a, alpha: eyeAlpha });
      // Natural eyebrows
      g.moveTo(lEye.sx - 0.62, lEye.sy - 0.78 * zs)
        .lineTo(lEye.sx + 0.55, lEye.sy - 0.86 * zs)
        .stroke({ color: hairDark, width: 0.52, alpha: eyeAlpha * 0.8 });
      g.moveTo(rEye.sx - 0.55, rEye.sy - 0.86 * zs)
        .lineTo(rEye.sx + 0.62, rEye.sy - 0.78 * zs)
        .stroke({ color: hairDark, width: 0.52, alpha: eyeAlpha * 0.8 });
    }

    // Framed glasses with subtle pale-blue lens sheen
    if (glasses !== 'none') {
      const frameColor = 0x1e293b;
      if (glasses === 'round') {
        g.circle(lEye.sx, lEye.sy, 0.85)
          .fill({ color: 0xe0f2fe, alpha: eyeAlpha * 0.16 })
          .stroke({ color: frameColor, width: 0.45, alpha: eyeAlpha });
        g.circle(rEye.sx, rEye.sy, 0.85)
          .fill({ color: 0xe0f2fe, alpha: eyeAlpha * 0.16 })
          .stroke({ color: frameColor, width: 0.45, alpha: eyeAlpha });
      } else {
        g.rect(lEye.sx - 0.9, lEye.sy - 0.68, 1.8, 1.36)
          .fill({ color: 0xe0f2fe, alpha: eyeAlpha * 0.16 })
          .stroke({ color: frameColor, width: 0.45, alpha: eyeAlpha });
        g.rect(rEye.sx - 0.9, rEye.sy - 0.68, 1.8, 1.36)
          .fill({ color: 0xe0f2fe, alpha: eyeAlpha * 0.16 })
          .stroke({ color: frameColor, width: 0.45, alpha: eyeAlpha });
      }
      g.moveTo(lEye.sx + 0.82, lEye.sy)
        .lineTo(rEye.sx - 0.82, rEye.sy)
        .stroke({ color: frameColor, width: 0.42, alpha: eyeAlpha });
    }
  }

  if (hairStyle === 'bald') {
    g.ellipse(pose.hairCrown.sx - 0.7, pose.hairCrown.sy - 0.3 * zs, 1.4, 0.68).fill({
      color: 0xffffff,
      alpha: 0.24,
    });
    return;
  }

  const hairCapAlpha = hairStyle === 'buzz' ? 0.72 : 1;

  // Layered volumetric hair crown & directional strands
  if (pose.topDownBlend > 0.55) {
    g.ellipse(hx, hy, hairStyle === 'curly' ? rx * 1.24 : rx * 1.06, rx * 1.08).fill({
      color: hairHex,
      alpha: hairCapAlpha,
    });
    g.ellipse(pose.hairCrown.sx - 0.55, pose.hairCrown.sy - 0.35, rx * 0.65, rx * 0.48).fill({
      color: hairHighlight,
      alpha: 0.42,
    });
    g.circle(pose.hairFringe.sx, pose.hairFringe.sy, 1.1).fill({
      color: skinHex,
      alpha: 0.42 * pose.topDownBlend,
    });
  } else if (pose.faceFacingCam < 0.05) {
    g.ellipse(
      hx,
      hy - 0.35 * zs,
      hairStyle === 'curly' ? rx * 1.26 : rx * 1.08,
      ry * 0.96,
    ).fill({ color: hairHex, alpha: hairCapAlpha });
    g.ellipse(pose.hairCrown.sx - 0.4, pose.hairCrown.sy, rx * 0.74, 1.2 + pose.topDownBlend).fill({
      color: hairHighlight,
      alpha: 0.42,
    });
  } else {
    const capRy = (hairStyle === 'buzz' ? 1.55 : 1.95) + pose.topDownBlend * 1.25;
    g.ellipse(
      pose.hairCrown.sx,
      pose.hairCrown.sy + 0.15 * zs,
      hairStyle === 'curly' ? rx * 1.25 : rx * 1.08,
      capRy,
    ).fill({ color: hairHex, alpha: hairCapAlpha });

    // Side temple tufts for natural hairline framing
    if (hairStyle !== 'buzz') {
      g.ellipse(hx - rx * 0.85, hy - 0.35 * zs, 0.7, 1.4 * zs).fill(hairDark);
      g.ellipse(hx + rx * 0.85, hy - 0.35 * zs, 0.7, 1.4 * zs).fill(hairDark);
    }

    if (hairStyle === 'parted' || hairStyle === 'bob' || hairStyle === 'long') {
      g.ellipse(pose.hairFringe.sx - 0.45, pose.hairFringe.sy + 0.45 * zs, 1.95, 0.95).fill(hairHex);
      // Hair part line
      g.moveTo(pose.hairCrown.sx - 0.65, pose.hairCrown.sy - 0.75 * zs)
        .lineTo(pose.hairFringe.sx - 0.35, pose.hairFringe.sy + 0.2 * zs)
        .stroke({ color: hairDark, width: 0.45, alpha: 0.65 });
    } else if (hairStyle === 'curly') {
      g.circle(pose.hairFringe.sx - 1.2, pose.hairFringe.sy + 0.15 * zs, 1.1).fill(hairHex);
      g.circle(pose.hairFringe.sx, pose.hairFringe.sy - 0.25 * zs, 1.2).fill(hairHex);
      g.circle(pose.hairFringe.sx + 1.2, pose.hairFringe.sy + 0.15 * zs, 1.1).fill(hairHex);
    }

    // Curved specular hair sheen
    g.ellipse(
      pose.hairCrown.sx - 0.75,
      pose.hairCrown.sy - 0.45 * zs,
      1.65,
      0.72 + pose.topDownBlend * 0.5,
    ).fill({ color: hairHighlight, alpha: 0.45 });
  }
}

function drawShoppingBag(g: Graphics, pose: CharacterPose): void {
  const bx = pose.bagAnchor.sx;
  const by = pose.bagAnchor.sy;
  // Explicit moveTo before arc (PixiJS v8 requirement)
  g.moveTo(bx - 1.8, by + 0.5)
    .arc(bx, by + 0.5, 1.8, Math.PI, 0)
    .stroke({ color: 0x78350f, width: 0.9 });
  g.roundRect(bx - 2.6, by + 0.5, 5.2, 6.2, 0.9)
    .fill(0xd97706)
    .stroke({ color: 0x78350f, width: 0.8 });
  g.rect(bx + 0.9, by + 0.9, 1.35, 5.4).fill({ color: 0xb45309, alpha: 0.65 });
}

function drawUmbrella(g: Graphics, pose: CharacterPose, umbrellaHex: number): void {
  const h = pose.umbrellaHandle;
  const top = pose.umbrellaTop;
  const canopyColor = umbrellaHex;
  const canopyDark = shadeHex(umbrellaHex, 0.72);
  const canopyLight = shadeHex(umbrellaHex, 1.24);
  const pitchRyScale = pose.sinPitch / 0.5;
  const zs = pose.zScale;

  if (zs > 0.15) {
    g.moveTo(h.sx, h.sy)
      .lineTo(top.sx, top.sy + 2.0 * zs)
      .stroke({ color: 0x334155, width: 1.3 });
  }

  g.ellipse(top.sx, top.sy + 2.5 * zs, 12.6, 5.1 * pitchRyScale).fill(canopyDark);
  g.ellipse(top.sx, top.sy + 1.1 * zs, 12.6, 5.3 * pitchRyScale)
    .fill(canopyColor)
    .stroke({ color: canopyDark, width: 0.85 });

  g.ellipse(top.sx - 3.3, top.sy - 0.35 * zs, 6.4, 2.5 * pitchRyScale).fill({
    color: canopyLight,
    alpha: 0.48,
  });

  for (const ribX of [-8.8, -3.3, 3.3, 8.8]) {
    g.moveTo(top.sx, top.sy - 1.2 * zs)
      .lineTo(top.sx + ribX, top.sy + 4.5 * pitchRyScale * 0.5 + 2.2 * zs)
      .stroke({ color: canopyDark, width: 0.75, alpha: 0.68 });
  }

  if (zs > 0.15) {
    g.moveTo(top.sx, top.sy - 1.2 * zs)
      .lineTo(top.sx, top.sy - 3.2 * zs)
      .stroke({ color: 0xcbd5e1, width: 1.15 });
  } else {
    g.circle(top.sx, top.sy, 1.25).fill(0xcbd5e1);
  }
}

function drawSpeechBubble(g: Graphics, pose: CharacterPose): void {
  const elevScale = Math.max(0.38, pose.zScale);
  const topY = pose.headCenter.sy - 13 * elevScale;
  if (pose.speechMode === 'talking') {
    const y = topY;
    g.roundRect(-7, y, 14, 9, 4)
      .fill(0x38bdf8)
      .stroke({ color: 0x0f172a, width: 1.2 });
    g.circle(-3, y + 4.5, 1.05).fill(0xffffff);
    g.circle(0, y + 4.5, 1.05).fill(0xffffff);
    g.circle(3, y + 4.5, 1.05).fill(0xffffff);
  } else if (pose.speechMode === 'plaza_social') {
    const y = topY + 3 * elevScale + pose.socialFloatY;
    g.roundRect(-6, y, 12, 7.5, 3.5)
      .fill({ color: 0xfef3c7, alpha: 0.9 })
      .stroke({ color: 0x92400e, width: 0.95 });
    g.circle(-2.2, y + 3.8, 0.9).fill(0x92400e);
    g.circle(2.2, y + 3.8, 0.9).fill(0x92400e);
  }
}

/**
 * Draws a full 360° articulated, volumetrically shaded 1:7.25 human character
 * into a PixiJS Graphics object.
 */
export function drawArticulatedCharacter(
  g: Graphics,
  appearance: CharacterAppearance,
  pose: CharacterPose,
  options: ArticulatedCharacterOptions,
): void {
  g.clear();

  const skinHex = desaturateIfDead(appearance.skinHex, pose.isDead);
  const hairHex = desaturateIfDead(appearance.hairHex, pose.isDead);
  const shirtHex = desaturateIfDead(appearance.shirtHex, pose.isDead);
  const jacketHex =
    appearance.jacketHex !== undefined
      ? desaturateIfDead(appearance.jacketHex, pose.isDead)
      : undefined;
  const pantsHex = desaturateIfDead(appearance.pantsHex, pose.isDead);
  const accentHex = desaturateIfDead(appearance.accentHex, pose.isDead);
  const shoeHex = desaturateIfDead(appearance.shoeHex ?? 0x1e293b, pose.isDead);
  const umbrellaHex = desaturateIfDead(appearance.umbrellaHex ?? appearance.accentHex, pose.isDead);
  const hairStyle: HairStyle = appearance.hairStyle ?? 'short';
  const buildMul = 0.9 + 0.1 * pose.shoulderScale;
  const wetness = options.wetness ?? 0;
  const hasInjuries = Boolean(options.hasInjuries);

  // Ground contact AO: pelvis anchor shadow + per-foot contact AO scaled by lift
  if (!pose.isLying) {
    const aoAlpha = options.castShadowActive ? 0.15 : 0.25;
    const pitchRatio = pose.sinPitch / 0.5;
    const aoX = pose.isSeated ? pose.bodyScreenX * 2.4 : 0;
    const aoRy = 2.6 * pitchRatio;
    g.ellipse(aoX, 0.8 * pose.zScale, 6.2 * buildMul, aoRy).fill({
      color: 0x020617,
      alpha: aoAlpha * 0.62,
    });

    const footBaseAlpha = options.castShadowActive ? 0.2 : 0.3;
    const drawFootShadow = (foot: Limb2Seg['foot']): void => {
      if (!foot) {
        return;
      }
      const liftRatio = Math.max(0, Math.min(0.85, foot.lift / 4.2));
      const alpha = footBaseAlpha * (1 - liftRatio);
      const scale = 1 - liftRatio * 0.28;
      g.ellipse(
        foot.groundShadow.sx,
        foot.groundShadow.sy,
        2.6 * scale,
        1.25 * pitchRatio * scale,
      ).fill({ color: 0x020617, alpha });
    };
    drawFootShadow(pose.legLeft.foot);
    drawFootShadow(pose.legRight.foot);
  }

  const torsoDepth = (pose.pelvis.depth + pose.chest.depth) * 0.5;
  const sleeveHex = darkenForWetness(jacketHex ?? shirtHex, wetness);
  const wetPantsHex = darkenForWetness(pantsHex, wetness * 0.7);

  for (let i = 0; i < pose.drawOrder.length; i += 1) {
    const part = pose.drawOrder[i]!;
    switch (part) {
      case 'leg_left':
        drawLeg(
          g,
          pose.legLeft,
          wetPantsHex,
          shoeHex,
          pose.legLeft.depth < torsoDepth,
          pose.bodyScreenX,
          buildMul,
          false,
        );
        break;
      case 'leg_right':
        drawLeg(
          g,
          pose.legRight,
          wetPantsHex,
          shoeHex,
          pose.legRight.depth < torsoDepth,
          pose.bodyScreenX,
          buildMul,
          hasInjuries && !pose.isDead,
        );
        break;
      case 'arm_left':
        drawArm(
          g,
          pose.armLeft,
          sleeveHex,
          skinHex,
          pose.armLeft.depth < torsoDepth,
          buildMul,
          hasInjuries && !pose.isDead,
        );
        break;
      case 'arm_right':
        drawArm(
          g,
          pose.armRight,
          sleeveHex,
          skinHex,
          pose.armRight.depth < torsoDepth,
          buildMul,
          false,
        );
        break;
      case 'torso':
        drawTorso(g, pose, shirtHex, jacketHex, wetPantsHex, accentHex, wetness);
        break;
      case 'head':
        drawHead(
          g,
          pose,
          skinHex,
          hairHex,
          hairStyle,
          appearance.facialHair ?? 'none',
          appearance.glasses ?? 'none',
          options.ageYears ?? 25,
        );
        break;
      case 'bag':
        drawShoppingBag(g, pose);
        break;
      case 'umbrella':
        drawUmbrella(g, pose, umbrellaHex);
        break;
    }
  }

  // Equipped melee weapon in right hand with wood/steel material highlights
  if (options.equippedWeaponId && !pose.isLying && !pose.isSeated) {
    const hand = pose.armRight.end;
    const swingAngle = options.isSwinging ? -0.9 : 0.25;
    const dirX = Math.cos(swingAngle) * (pose.bodyScreenX >= 0 ? 1 : -1);
    const dirY = Math.sin(swingAngle) - 0.35;
    const weaponId = options.equippedWeaponId;
    if (weaponId === 'baseball_bat') {
      // Taped grip
      drawTaperedSegment(
        g,
        hand.sx - dirX * 1.2,
        hand.sy - dirY * 1.2,
        hand.sx + dirX * 3.0,
        hand.sy + dirY * 3.0,
        0.9,
        0.95,
        0x1e293b,
      );
      // Wood-grained barrel
      drawTaperedSegment(
        g,
        hand.sx + dirX * 2.8,
        hand.sy + dirY * 2.8,
        hand.sx + dirX * 12.2,
        hand.sy + dirY * 12.2,
        0.95,
        1.78,
        0xb45309,
      );
      g.moveTo(hand.sx + dirX * 4.0, hand.sy + dirY * 4.0 - 0.4)
        .lineTo(hand.sx + dirX * 11.4, hand.sy + dirY * 11.4 - 0.6)
        .stroke({ color: 0xfde68a, width: 0.45, alpha: 0.45 });
    } else if (weaponId === 'iron_pipe') {
      drawTaperedSegment(
        g,
        hand.sx,
        hand.sy,
        hand.sx + dirX * 11,
        hand.sy + dirY * 11,
        1.1,
        1.1,
        0x64748b,
      );
      g.moveTo(hand.sx + dirX * 0.5, hand.sy + dirY * 0.5 - 0.35)
        .lineTo(hand.sx + dirX * 10.6, hand.sy + dirY * 10.6 - 0.35)
        .stroke({ color: 0xe2e8f0, width: 0.45, alpha: 0.6 });
    } else {
      const bladeLen = weaponId === 'kitchen_knife' ? 7.8 : 5.4;
      drawTaperedSegment(
        g,
        hand.sx,
        hand.sy,
        hand.sx + dirX * 2.4,
        hand.sy + dirY * 2.4,
        0.95,
        0.9,
        0x1e293b,
      );
      drawTaperedSegment(
        g,
        hand.sx + dirX * 2.2,
        hand.sy + dirY * 2.2,
        hand.sx + dirX * bladeLen,
        hand.sy + dirY * bladeLen,
        0.85,
        0.28,
        0xe2e8f0,
      );
    }
  }

  if (pose.speechMode !== 'none') {
    drawSpeechBubble(g, pose);
  } else if (options.socialCue === 'wave' && !pose.isLying) {
    const hx = pose.headCenter.sx;
    const hy = pose.headCenter.sy - 7.8 * pose.zScale;
    g.circle(hx + 4.4, hy, 1.9).fill({ color: 0xfef08a, alpha: 0.88 });
    g.moveTo(hx + 3.5, hy + 0.2)
      .lineTo(hx + 5.2, hy - 0.8)
      .stroke({ color: 0x92400e, width: 0.85, alpha: 0.9 });
  } else if ((options.socialCue === 'flinch' || options.socialCue === 'avoid') && !pose.isLying) {
    const hx = pose.headCenter.sx;
    const hy = pose.headCenter.sy - 8.6 * pose.zScale;
    const cueColor = options.socialCue === 'flinch' ? 0xf87171 : 0xfbbf24;
    g.moveTo(hx, hy - 2.4)
      .lineTo(hx, hy + 0.4)
      .stroke({ color: cueColor, width: 1.35, alpha: 0.92 });
    g.circle(hx, hy + 1.9, 0.78).fill({ color: cueColor, alpha: 0.92 });
  }
}

/**
 * Dirty-flagged character updater: skips Graphics.clear() & redraw when quantized pose key is unchanged.
 * Returns true if redrawn, false on cache hit.
 * Height and shoulder scales are baked anatomically in computeCharacterPose (no uniform distort!).
 */
export function updateArticulatedCharacter(
  state: ArticulatedCharacterState,
  appearance: CharacterAppearance,
  input: CharacterPoseInput,
  options: ArticulatedCharacterOptions,
): boolean {
  const effHeightScale = input.heightScale ?? appearance.heightScale ?? 1.0;
  const effShoulderScale = input.shoulderScale ?? appearance.shoulderScale ?? 1.0;
  const wetBin = Math.floor((options.wetness ?? 0) / 15);
  const ageBin = (options.ageYears ?? 25) >= 50 ? 1 : 0;

  const poseInput: CharacterPoseInput = {
    ...input,
    heightScale: effHeightScale,
    shoulderScale: effShoulderScale,
  };

  const appearanceKey = `${appearance.skinHex}:${appearance.hairHex}:${appearance.hairStyle ?? ''}:${appearance.facialHair ?? ''}:${appearance.glasses ?? ''}:${appearance.shirtHex}:${appearance.jacketHex ?? ''}:${appearance.pantsHex}:${appearance.shoeHex ?? ''}:${options.equippedWeaponId ?? ''}:${options.isSwinging ? 1 : 0}:${options.socialCue ?? ''}:${wetBin}:${ageBin}:${options.hasInjuries ? 1 : 0}`;
  const poseKey = `${computeCharacterPoseKey(poseInput)}|${appearanceKey}`;
  if (poseKey === state.lastPoseKey) {
    return false;
  }
  state.lastPoseKey = poseKey;
  state.graphics.scale.set(1, 1);
  const pose = computeCharacterPose(poseInput);
  drawArticulatedCharacter(state.graphics, appearance, pose, options);
  return true;
}
