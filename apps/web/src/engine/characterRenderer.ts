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
};

const HAIR_STYLES: ReadonlyArray<HairStyle> = ['short', 'parted', 'bob', 'bun'];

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
  const lum = Math.round((r * 0.3 + g * 0.59 + b * 0.11) * 0.65);
  return (lum << 16) | (lum << 8) | lum;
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

function drawLeg(
  g: Graphics,
  limb: Limb2Seg,
  pantsHex: number,
  shoeHex: number,
  isBack: boolean,
  bodyScreenX: number,
): void {
  const shadeMul = isBack ? 0.8 : 1.0;
  const thighColor = shadeHex(pantsHex, shadeMul * 0.98);
  const shinColor = shadeHex(pantsHex, shadeMul * 0.86);
  const shoeColor = shadeHex(shoeHex, isBack ? 0.82 : 1.0);

  // Thigh
  drawTaperedSegment(
    g,
    limb.origin.sx,
    limb.origin.sy,
    limb.mid.sx,
    limb.mid.sy,
    2.25,
    1.85,
    thighColor,
  );
  // Knee joint
  g.circle(limb.mid.sx, limb.mid.sy, 1.85).fill(thighColor);
  // Shin
  drawTaperedSegment(
    g,
    limb.mid.sx,
    limb.mid.sy,
    limb.end.sx,
    limb.end.sy,
    1.8,
    1.45,
    shinColor,
  );

  // 3D-projected tapered shoe reflecting heel-strike / flat-foot / toe-off pitch
  if (limb.foot) {
    const { heel, toe } = limb.foot;
    // Sole rim underneath
    drawTaperedSegment(
      g,
      heel.sx,
      heel.sy + 0.55,
      toe.sx,
      toe.sy + 0.55,
      1.55,
      1.35,
      0x0f172a,
    );
    g.circle(toe.sx, toe.sy + 0.55, 1.35).fill(0x0f172a);
    // Upper shoe body
    drawTaperedSegment(g, heel.sx, heel.sy, toe.sx, toe.sy, 1.45, 1.25, shoeColor);
    g.circle(heel.sx, heel.sy, 1.4).fill(shoeColor);
    g.circle(toe.sx, toe.sy, 1.25).fill(shoeColor);
  } else {
    // Fallback for lying posture without FootPose
    const toeX = limb.end.sx + bodyScreenX * 1.15;
    const toeY = limb.end.sy + 0.7;
    g.ellipse(toeX, toeY + 0.55, 2.65, 1.35).fill(0x0f172a);
    g.ellipse(toeX, toeY, 2.5, 1.25).fill(shoeColor);
  }
}

function drawArm(
  g: Graphics,
  limb: Limb2Seg,
  sleeveHex: number,
  skinHex: number,
  isBack: boolean,
): void {
  const shadeMul = isBack ? 0.82 : 1.0;
  const upperColor = shadeHex(sleeveHex, shadeMul * 1.02);
  const foreColor = shadeHex(sleeveHex, shadeMul * 0.9);
  const handColor = shadeHex(skinHex, isBack ? 0.86 : 1.0);

  // Shoulder cap
  g.circle(limb.origin.sx, limb.origin.sy, 1.9).fill(upperColor);
  // Upper arm
  drawTaperedSegment(
    g,
    limb.origin.sx,
    limb.origin.sy,
    limb.mid.sx,
    limb.mid.sy,
    1.85,
    1.55,
    upperColor,
  );
  // Elbow
  g.circle(limb.mid.sx, limb.mid.sy, 1.5).fill(foreColor);
  // Forearm
  drawTaperedSegment(
    g,
    limb.mid.sx,
    limb.mid.sy,
    limb.end.sx,
    limb.end.sy,
    1.5,
    1.25,
    foreColor,
  );
  // Hand
  g.circle(limb.end.sx, limb.end.sy, 1.55).fill(handColor);
}

function drawTorso(
  g: Graphics,
  pose: CharacterPose,
  shirtHex: number,
  jacketHex: number | undefined,
  accentHex: number,
): void {
  const top = pose.chest;
  const bot = pose.pelvis;
  const topW = pose.torsoHalfW;
  const botW = pose.torsoHalfW * 0.84;

  const baseColor = jacketHex ?? shirtHex;
  const sunlitColor = shadeHex(baseColor, 1.08);
  const shadedColor = shadeHex(baseColor, 0.8);

  if (pose.isLying) {
    const dx = top.sx - bot.sx;
    const dy = top.sy - bot.sy;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 4.6;
    const ny = (dx / len) * 4.6;
    g.poly([
      bot.sx - nx,
      bot.sy - ny,
      top.sx - nx,
      top.sy - ny,
      top.sx + nx,
      top.sy + ny,
      bot.sx + nx,
      bot.sy + ny,
    ]).fill(sunlitColor);
    g.poly([
      bot.sx,
      bot.sy,
      top.sx,
      top.sy,
      top.sx + nx,
      top.sy + ny,
      bot.sx + nx,
      bot.sy + ny,
    ]).fill(shadedColor);
    return;
  }

  // Top-down shoulder capsule when near pure top-down pitch (prevents 0px horizontal squash)
  if (pose.topDownBlend > 0.35) {
    const lS = pose.armLeft.origin;
    const rS = pose.armRight.origin;
    const shoulderThickness = 3.2 + pose.topDownBlend * 1.4;
    drawTaperedSegment(g, lS.sx, lS.sy, rS.sx, rS.sy, shoulderThickness, shoulderThickness, sunlitColor);
    g.circle(lS.sx, lS.sy, shoulderThickness).fill(sunlitColor);
    g.circle(rS.sx, rS.sy, shoulderThickness).fill(shadedColor);
    // Collar accent ring around neck from above
    g.circle(pose.neck.sx, pose.neck.sy, 2.7).fill(accentHex);
    if (pose.topDownBlend >= 0.85) {
      return;
    }
  }

  // Volumetric trapezoid torso (vertical extent foreshortens with zScale)
  const zs = Math.max(0.18, pose.zScale);
  const shoulderY = top.sy - 3.6 * zs;
  const hipY = bot.sy + 1.2 * zs;

  // Main torso body
  g.poly([
    top.sx - topW,
    shoulderY,
    top.sx + topW,
    shoulderY,
    bot.sx + botW,
    hipY,
    bot.sx - botW,
    hipY,
  ]).fill(sunlitColor);

  // Right-side (shadow-side) directional shading half
  g.poly([
    top.sx + topW * 0.08,
    shoulderY,
    top.sx + topW,
    shoulderY,
    bot.sx + botW,
    hipY,
    bot.sx + botW * 0.05,
    hipY,
  ]).fill(shadedColor);

  // Rounded shoulders cap
  g.ellipse(top.sx, shoulderY + 0.5 * zs, topW + 0.4, 2.1 * (0.5 + 0.5 * pose.sinPitch * 2)).fill(
    shadeHex(baseColor, 1.05),
  );

  // Collar / V-neck inner shirt reveal when facing toward camera
  if (pose.bodyFacingCam > -0.15) {
    const frontShift = pose.bodyScreenX * (topW * 0.28);
    const vW = Math.max(1.5, topW * 0.42);
    g.poly([
      top.sx + frontShift - vW,
      shoulderY - 0.3 * zs,
      top.sx + frontShift + vW,
      shoulderY - 0.3 * zs,
      top.sx + frontShift,
      shoulderY + 5.2 * zs,
    ]).fill(accentHex);

    // Subtle jacket lapel seam if jacket is worn
    if (jacketHex !== undefined && zs > 0.35) {
      g.moveTo(top.sx + frontShift, shoulderY + 5.0 * zs)
        .lineTo(bot.sx + frontShift * 0.7, hipY - 1.5 * zs)
        .stroke({ color: shadeHex(jacketHex, 0.62), width: 0.9, alpha: 0.7 });
    }
  } else {
    // Back collar trim
    g.ellipse(top.sx, shoulderY, topW * 0.48, Math.max(0.8, 1.2 * zs)).fill(shadeHex(accentHex, 0.85));
  }

  // Belt & subtle metallic buckle
  const beltY = hipY - 1.4 * zs;
  const beltHalfH = Math.max(0.55, 0.9 * zs);
  g.poly([
    bot.sx - botW,
    beltY - beltHalfH,
    bot.sx + botW,
    beltY - beltHalfH,
    bot.sx + botW,
    beltY + beltHalfH,
    bot.sx - botW,
    beltY + beltHalfH,
  ]).fill(0x1e293b);

  if (pose.bodyFacingCam > -0.1 && zs > 0.35) {
    const buckleX = bot.sx + pose.bodyScreenX * (botW * 0.32);
    g.rect(buckleX - 1.1, beltY - 0.8 * zs, 2.2, Math.max(0.8, 1.6 * zs)).fill(0xcbd5e1);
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
): void {
  const neckColor = shadeHex(skinHex, 0.86);
  const skinShadow = shadeHex(skinHex, 0.88);
  const hairHighlight = shadeHex(hairHex, 1.18);
  const hairDark = shadeHex(hairHex, 0.76);

  // Neck cylinder (shrinks naturally at high top-down pitch)
  if (pose.topDownBlend < 0.85) {
    drawTaperedSegment(
      g,
      pose.neck.sx,
      pose.neck.sy + 1.2 * pose.zScale,
      pose.headCenter.sx,
      pose.headCenter.sy + 2.8 * pose.zScale,
      1.75,
      1.6,
      neckColor,
    );
  }

  // Back hair volume (for bob/bun/long/curly or when looking away)
  if (hairStyle === 'bob') {
    g.ellipse(pose.hairBack.sx, pose.hairBack.sy + 1.6 * pose.zScale, 5.4, 4.4).fill(hairDark);
  } else if (hairStyle === 'long') {
    g.ellipse(pose.hairBack.sx, pose.hairBack.sy + 3.4 * pose.zScale, 5.5, 5.8).fill(hairDark);
  } else if (hairStyle === 'curly') {
    g.circle(pose.hairBack.sx - 2.2, pose.hairBack.sy + 0.8 * pose.zScale, 3.2).fill(hairDark);
    g.circle(pose.hairBack.sx + 2.2, pose.hairBack.sy + 0.8 * pose.zScale, 3.2).fill(hairDark);
    g.circle(pose.hairBack.sx, pose.hairBack.sy - 0.8 * pose.zScale, 3.5).fill(hairDark);
  } else if (hairStyle === 'bun') {
    g.circle(pose.hairBack.sx, pose.hairBack.sy - 0.6 * pose.zScale, 2.5).fill(hairDark);
  }

  // Head sphere
  const hx = pose.headCenter.sx;
  const hy = pose.headCenter.sy;
  g.circle(hx, hy, 5.05).fill(skinHex);

  // Subtle volumetric shadow crescent on right side of head
  g.ellipse(hx + 1.9, hy + 0.8, 2.8, 4.1).fill({ color: skinShadow, alpha: 0.45 });

  // Eyes, facial hair & glasses when head lookAngle faces camera
  const pitchFaceVisibility = 1 - pose.topDownBlend * 0.85;
  if (pose.faceFacingCam >= 0.08 && pitchFaceVisibility > 0.12) {
    const eyeAlpha = Math.min(1, (pose.faceFacingCam - 0.08) / 0.32) * pitchFaceVisibility;
    const lEye = pose.leftEye;
    const rEye = pose.rightEye;
    const midEyeX = (lEye.sx + rEye.sx) * 0.5;
    const midEyeY = (lEye.sy + rEye.sy) * 0.5;

    if (facialHair !== 'none') {
      const chinY = midEyeY + 2.4 * pose.zScale;
      if (facialHair === 'beard') {
        g.ellipse(midEyeX, chinY + 0.4 * pose.zScale, 3.1, 2.1 * Math.max(0.45, pose.zScale)).fill({
          color: hairDark,
          alpha: eyeAlpha * 0.88,
        });
      } else if (facialHair === 'stubble') {
        g.ellipse(midEyeX, chinY + 0.2 * pose.zScale, 2.7, 1.5 * Math.max(0.45, pose.zScale)).fill({
          color: hairDark,
          alpha: eyeAlpha * 0.38,
        });
      } else if (facialHair === 'mustache') {
        g.ellipse(midEyeX, midEyeY + 1.65 * pose.zScale, 1.8, 0.55).fill({
          color: hairDark,
          alpha: eyeAlpha * 0.88,
        });
      }
    }

    if (pose.isLying) {
      // Closed resting eyes
      g.moveTo(lEye.sx - 1.0, lEye.sy)
        .lineTo(lEye.sx + 1.0, lEye.sy + 0.2)
        .stroke({ color: 0x0f172a, width: 0.9, alpha: eyeAlpha });
      g.moveTo(rEye.sx - 1.0, rEye.sy + 0.2)
        .lineTo(rEye.sx + 1.0, rEye.sy)
        .stroke({ color: 0x0f172a, width: 0.9, alpha: eyeAlpha });
    } else {
      // Eyes
      g.circle(lEye.sx, lEye.sy, 0.78).fill({ color: 0x0f172a, alpha: eyeAlpha });
      g.circle(rEye.sx, rEye.sy, 0.78).fill({ color: 0x0f172a, alpha: eyeAlpha });
      // Subtle eyebrows
      g.moveTo(lEye.sx - 1.0, lEye.sy - 1.35 * pose.zScale)
        .lineTo(lEye.sx + 0.9, lEye.sy - 1.45 * pose.zScale)
        .stroke({ color: hairDark, width: 0.75, alpha: eyeAlpha * 0.72 });
      g.moveTo(rEye.sx - 0.9, rEye.sy - 1.45 * pose.zScale)
        .lineTo(rEye.sx + 1.0, rEye.sy - 1.35 * pose.zScale)
        .stroke({ color: hairDark, width: 0.75, alpha: eyeAlpha * 0.72 });
    }

    if (glasses !== 'none') {
      const frameColor = 0x1e293b;
      if (glasses === 'round') {
        g.circle(lEye.sx, lEye.sy, 1.35).stroke({ color: frameColor, width: 0.65, alpha: eyeAlpha });
        g.circle(rEye.sx, rEye.sy, 1.35).stroke({ color: frameColor, width: 0.65, alpha: eyeAlpha });
      } else {
        g.rect(lEye.sx - 1.4, lEye.sy - 1.15, 2.8, 2.3).stroke({
          color: frameColor,
          width: 0.65,
          alpha: eyeAlpha,
        });
        g.rect(rEye.sx - 1.4, rEye.sy - 1.15, 2.8, 2.3).stroke({
          color: frameColor,
          width: 0.65,
          alpha: eyeAlpha,
        });
      }
      g.moveTo(lEye.sx + 1.3, lEye.sy)
        .lineTo(rEye.sx - 1.3, rEye.sy)
        .stroke({ color: frameColor, width: 0.6, alpha: eyeAlpha });
    }
  }

  if (hairStyle === 'bald') {
    // Subtle sunlit scalp sheen for bald characters
    g.ellipse(pose.hairCrown.sx - 1.1, pose.hairCrown.sy - 0.6 * pose.zScale, 2.2, 1.1).fill({
      color: 0xffffff,
      alpha: 0.22,
    });
    return;
  }

  const hairCapAlpha = hairStyle === 'buzz' ? 0.75 : 1;

  // Hair crown & directional cap (blends smoothly to full top-down crown with directional forehead cue at 90°)
  if (pose.topDownBlend > 0.55) {
    g.circle(hx, hy, hairStyle === 'curly' ? 5.6 : 5.15).fill({
      color: hairHex,
      alpha: hairCapAlpha,
    });
    g.ellipse(pose.hairCrown.sx - 0.8, pose.hairCrown.sy - 0.6, 3.1, 2.2).fill({
      color: hairHighlight,
      alpha: 0.42,
    });
    g.circle(pose.hairFringe.sx, pose.hairFringe.sy, 1.85).fill({
      color: skinHex,
      alpha: 0.45 * pose.topDownBlend,
    });
  } else if (pose.faceFacingCam < 0.05) {
    g.circle(hx, hy - 0.4 * pose.zScale, hairStyle === 'curly' ? 5.7 : 5.25).fill({
      color: hairHex,
      alpha: hairCapAlpha,
    });
    g.ellipse(pose.hairCrown.sx - 0.6, pose.hairCrown.sy, 3.6, 1.9 + pose.topDownBlend * 1.4).fill({
      color: hairHighlight,
      alpha: 0.45,
    });
  } else {
    const capRy = (hairStyle === 'buzz' ? 2.4 : 3.1) + pose.topDownBlend * 1.9;
    g.ellipse(
      pose.hairCrown.sx,
      pose.hairCrown.sy + 0.4 * pose.zScale,
      hairStyle === 'curly' ? 5.7 : 5.25,
      capRy,
    ).fill({ color: hairHex, alpha: hairCapAlpha });
    if (hairStyle === 'parted' || hairStyle === 'bob' || hairStyle === 'long') {
      g.ellipse(pose.hairFringe.sx, pose.hairFringe.sy + 0.6 * pose.zScale, 3.2, 1.5).fill(hairHex);
    }
    g.ellipse(
      pose.hairCrown.sx - 1.2,
      pose.hairCrown.sy - 0.6 * pose.zScale,
      2.6,
      1.2 + pose.topDownBlend * 0.8,
    ).fill({
      color: hairHighlight,
      alpha: 0.42,
    });
  }
}

function drawShoppingBag(g: Graphics, pose: CharacterPose): void {
  const bx = pose.bagAnchor.sx;
  const by = pose.bagAnchor.sy;
  // Handle arc (explicit moveTo prevents PixiJS v8 connecting from origin)
  g.moveTo(bx - 1.9, by + 0.6)
    .arc(bx, by + 0.6, 1.9, Math.PI, 0)
    .stroke({ color: 0x78350f, width: 1.0 });
  // Kraft bag body + shaded side fold
  g.roundRect(bx - 2.7, by + 0.6, 5.4, 6.4, 1.0)
    .fill(0xd97706)
    .stroke({ color: 0x78350f, width: 0.85 });
  g.rect(bx + 1.0, by + 1.0, 1.4, 5.6).fill({ color: 0xb45309, alpha: 0.65 });
}

function drawUmbrella(g: Graphics, pose: CharacterPose, umbrellaHex: number): void {
  const h = pose.umbrellaHandle;
  const top = pose.umbrellaTop;
  const canopyColor = umbrellaHex;
  const canopyDark = shadeHex(umbrellaHex, 0.72);
  const canopyLight = shadeHex(umbrellaHex, 1.2);
  const pitchRyScale = pose.sinPitch / 0.5;
  const zs = pose.zScale;

  // Angled shaft from hand to canopy
  if (zs > 0.15) {
    g.moveTo(h.sx, h.sy)
      .lineTo(top.sx, top.sy + 2.0 * zs)
      .stroke({ color: 0x334155, width: 1.4 });
  }

  // Darker underside rim of canopy
  g.ellipse(top.sx, top.sy + 2.6 * zs, 12.2, 5.0 * pitchRyScale).fill(canopyDark);

  // Main 3D dome canopy
  g.ellipse(top.sx, top.sy + 1.1 * zs, 12.2, 5.2 * pitchRyScale)
    .fill(canopyColor)
    .stroke({ color: canopyDark, width: 0.9 });

  // Sunlit top-left dome highlight
  g.ellipse(top.sx - 3.2, top.sy - 0.4 * zs, 6.2, 2.4 * pitchRyScale).fill({
    color: canopyLight,
    alpha: 0.45,
  });

  // Radial canopy ribs
  for (const ribX of [-8.4, -3.2, 3.2, 8.4]) {
    g.moveTo(top.sx, top.sy - 1.2 * zs)
      .lineTo(top.sx + ribX, top.sy + 4.4 * pitchRyScale * 0.5 + 2.2 * zs)
      .stroke({ color: canopyDark, width: 0.75, alpha: 0.65 });
  }

  // Metallic ferrule tip
  if (zs > 0.15) {
    g.moveTo(top.sx, top.sy - 1.2 * zs)
      .lineTo(top.sx, top.sy - 3.2 * zs)
      .stroke({ color: 0xcbd5e1, width: 1.2 });
  } else {
    g.circle(top.sx, top.sy, 1.3).fill(0xcbd5e1);
  }
}

function drawSpeechBubble(g: Graphics, pose: CharacterPose): void {
  const elevScale = Math.max(0.38, pose.zScale);
  if (pose.speechMode === 'talking') {
    const y = (-58 + pose.seatDrop * 0.6) * elevScale;
    g.roundRect(-7, y, 14, 9, 4)
      .fill(0x38bdf8)
      .stroke({ color: 0x0f172a, width: 1.2 });
    g.circle(-3, y + 4.5, 1.1).fill(0xffffff);
    g.circle(0, y + 4.5, 1.1).fill(0xffffff);
    g.circle(3, y + 4.5, 1.1).fill(0xffffff);
  } else if (pose.speechMode === 'plaza_social') {
    const y = (-54 + pose.seatDrop * 0.6) * elevScale + pose.socialFloatY;
    g.roundRect(-6, y, 12, 7.5, 3.5)
      .fill({ color: 0xfef3c7, alpha: 0.88 })
      .stroke({ color: 0x92400e, width: 1 });
    g.circle(-2.2, y + 3.8, 0.95).fill(0x92400e);
    g.circle(2.2, y + 3.8, 0.95).fill(0x92400e);
  }
}

/**
 * Draws a full 360° articulated, shaded human character into a PixiJS Graphics object.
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

  // Ground contact AO: softer pelvis shadow + per-foot contact AO scaled by foot lift
  if (!pose.isLying) {
    const aoAlpha = options.castShadowActive ? 0.16 : 0.26;
    const pitchRatio = pose.sinPitch / 0.5;
    const aoX = pose.isSeated ? pose.bodyScreenX * 2.2 : 0;
    const aoRy = 2.7 * pitchRatio;
    g.ellipse(aoX, 0.8 * pose.zScale, 6.4, aoRy).fill({
      color: 0x020617,
      alpha: aoAlpha * 0.65,
    });

    const footBaseAlpha = options.castShadowActive ? 0.18 : 0.28;
    const drawFootShadow = (foot: Limb2Seg['foot']): void => {
      if (!foot) {
        return;
      }
      const liftRatio = Math.max(0, Math.min(0.85, foot.lift / 4.0));
      const alpha = footBaseAlpha * (1 - liftRatio);
      const scale = 1 - liftRatio * 0.28;
      g.ellipse(
        foot.groundShadow.sx,
        foot.groundShadow.sy,
        2.75 * scale,
        1.35 * pitchRatio * scale,
      ).fill({ color: 0x020617, alpha });
    };
    drawFootShadow(pose.legLeft.foot);
    drawFootShadow(pose.legRight.foot);
  }

  const torsoDepth = (pose.pelvis.depth + pose.chest.depth) * 0.5;
  const sleeveHex = jacketHex ?? shirtHex;

  for (let i = 0; i < pose.drawOrder.length; i += 1) {
    const part = pose.drawOrder[i]!;
    switch (part) {
      case 'leg_left':
        drawLeg(g, pose.legLeft, pantsHex, shoeHex, pose.legLeft.depth < torsoDepth, pose.bodyScreenX);
        break;
      case 'leg_right':
        drawLeg(
          g,
          pose.legRight,
          pantsHex,
          shoeHex,
          pose.legRight.depth < torsoDepth,
          pose.bodyScreenX,
        );
        break;
      case 'arm_left':
        drawArm(g, pose.armLeft, sleeveHex, skinHex, pose.armLeft.depth < torsoDepth);
        break;
      case 'arm_right':
        drawArm(g, pose.armRight, sleeveHex, skinHex, pose.armRight.depth < torsoDepth);
        break;
      case 'torso':
        drawTorso(g, pose, shirtHex, jacketHex, accentHex);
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

  if (options.equippedWeaponId && !pose.isLying && !pose.isSeated) {
    const hand = pose.armRight.end;
    const swingAngle = options.isSwinging ? -0.9 : 0.25;
    const dirX = Math.cos(swingAngle) * (pose.bodyScreenX >= 0 ? 1 : -1);
    const dirY = Math.sin(swingAngle) - 0.35;
    const weaponId = options.equippedWeaponId;
    if (weaponId === 'baseball_bat') {
      drawTaperedSegment(
        g,
        hand.sx,
        hand.sy,
        hand.sx + dirX * 11,
        hand.sy + dirY * 11,
        0.9,
        1.75,
        0xb45309,
      );
    } else if (weaponId === 'iron_pipe') {
      drawTaperedSegment(
        g,
        hand.sx,
        hand.sy,
        hand.sx + dirX * 10,
        hand.sy + dirY * 10,
        1.15,
        1.15,
        0x64748b,
      );
    } else {
      // pocket_knife / kitchen_knife
      const bladeLen = weaponId === 'kitchen_knife' ? 7.5 : 5.2;
      drawTaperedSegment(
        g,
        hand.sx,
        hand.sy,
        hand.sx + dirX * 2.2,
        hand.sy + dirY * 2.2,
        1.0,
        0.95,
        0x1e293b,
      );
      drawTaperedSegment(
        g,
        hand.sx + dirX * 2.0,
        hand.sy + dirY * 2.0,
        hand.sx + dirX * bladeLen,
        hand.sy + dirY * bladeLen,
        0.9,
        0.35,
        0xe2e8f0,
      );
    }
  }

  if (pose.speechMode !== 'none') {
    drawSpeechBubble(g, pose);
  } else if (options.socialCue === 'wave' && !pose.isLying) {
    // Subtle warm wave gesture arc above shoulder
    const hx = pose.headCenter.sx;
    const hy = pose.headCenter.sy - 8.5 * pose.zScale;
    g.circle(hx + 4.5, hy, 2.0).fill({ color: 0xfef08a, alpha: 0.85 });
    g.moveTo(hx + 3.6, hy + 0.2)
      .lineTo(hx + 5.4, hy - 0.8)
      .stroke({ color: 0x92400e, width: 0.85, alpha: 0.9 });
  } else if ((options.socialCue === 'flinch' || options.socialCue === 'avoid') && !pose.isLying) {
    // Subtle tension/avoidance cue
    const hx = pose.headCenter.sx;
    const hy = pose.headCenter.sy - 9.5 * pose.zScale;
    const cueColor = options.socialCue === 'flinch' ? 0xf87171 : 0xfbbf24;
    g.moveTo(hx, hy - 2.6)
      .lineTo(hx, hy + 0.5)
      .stroke({ color: cueColor, width: 1.4, alpha: 0.9 });
    g.circle(hx, hy + 2.1, 0.8).fill({ color: cueColor, alpha: 0.9 });
  }
}

/**
 * Dirty-flagged character updater: skips Graphics.clear() & redraw when quantized pose key is unchanged.
 * Returns true if redrawn, false on cache hit.
 */
export function updateArticulatedCharacter(
  state: ArticulatedCharacterState,
  appearance: CharacterAppearance,
  input: CharacterPoseInput,
  options: ArticulatedCharacterOptions,
): boolean {
  const sx = appearance.shoulderScale ? 0.5 + appearance.shoulderScale * 0.5 : 1;
  const sy = appearance.heightScale ?? 1;
  const appearanceKey = `${appearance.skinHex}:${appearance.hairHex}:${appearance.hairStyle ?? ''}:${appearance.facialHair ?? ''}:${appearance.glasses ?? ''}:${appearance.shirtHex}:${sx.toFixed(2)}:${sy.toFixed(2)}:${options.equippedWeaponId ?? ''}:${options.isSwinging ? 1 : 0}:${options.socialCue ?? ''}`;
  const poseKey = `${computeCharacterPoseKey(input)}|${appearanceKey}`;
  if (poseKey === state.lastPoseKey) {
    return false;
  }
  state.lastPoseKey = poseKey;
  state.graphics.scale.set(sx, sy);
  const pose = computeCharacterPose(input);
  drawArticulatedCharacter(state.graphics, appearance, pose, options);
  return true;
}
