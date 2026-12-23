import { Graphics } from 'pixi.js';
import type { CarState, GameSnapshot, GlassesStyle, HairStyle, WeatherKind } from '@precious/core';
import {
  type CameraProjection,
  DEFAULT_PITCH,
  DEFAULT_PROJECTION,
  DEFAULT_YAW,
  tileToWorld,
} from './isoMath';
import {
  type DepthSortableFace,
  VEHICLE_SPECS,
  type VehicleBasis,
  type VehicleEffectsState,
  type VehicleSpec,
  type VehicleVisualKind,
  type VehicleWheelTransform,
  computeFaceShade,
  computeWheelTransforms,
  createVehicleBasis,
  createVehicleEffectsState,
  projectLocal3D,
  resetVehicleEffectsState,
  safeNum,
  sortFacesBackToFront,
  stepVehicleEffects,
} from './vehicleMath';

function shadeHex(hex: number, factor: number): number {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 0xff) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 0xff) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((hex & 0xff) * factor)));
  return (r << 16) | (g << 8) | b;
}

export interface VehicleDriverAppearance {
  skinHex: number;
  hairHex: number;
  shirtHex: number;
  jacketHex?: number;
  hairStyle?: HairStyle;
  glasses?: GlassesStyle;
}

export interface VehicleRenderOptions {
  kind: VehicleVisualKind;
  heading: number;
  baseColor: number;
  steeringAngle?: number;
  wheelSpinPhase?: number;
  pitch?: number;
  roll?: number;
  idleJitterZ?: number;
  headlightsOn?: boolean;
  brakeLightsOn?: boolean;
  reverseLightsOn?: boolean;
  camYaw?: number;
  camPitch?: number;
  driver?: VehicleDriverAppearance | null;
}

const DEFAULT_PLAYER_DRIVER: VehicleDriverAppearance = {
  skinHex: 0xf1c27d,
  hairHex: 0x3b2f2f,
  shirtHex: 0x2563eb,
};

const PLAYER_CAR_COLOR = 0x1d4ed8;

type Pt2 = [number, number];

function lerpPt(a: Pt2, b: Pt2, t: number): Pt2 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function insetQuad(p0: Pt2, p1: Pt2, p2: Pt2, p3: Pt2, uInset: number, vInset: number): [Pt2, Pt2, Pt2, Pt2] {
  const top0 = lerpPt(p0, p1, uInset);
  const top1 = lerpPt(p0, p1, 1 - uInset);
  const bot0 = lerpPt(p3, p2, uInset);
  const bot1 = lerpPt(p3, p2, 1 - uInset);
  return [
    lerpPt(top0, bot0, vInset),
    lerpPt(top1, bot1, vInset),
    lerpPt(bot1, top1, vInset),
    lerpPt(bot0, top0, vInset),
  ];
}

/**
 * Draws a 3D-projected wheel cylinder oriented by wheel.wheelBasis (including front steeringAngle)
 * with dark rubber tread, sidewall, alloy rim, and 2 rotating spoke ticks driven by wheel.spinPhase.
 */
function drawWheel3D(g: Graphics, wheel: VehicleWheelTransform, spec: VehicleSpec): void {
  const wb = wheel.wheelBasis;
  const r = spec.wheelRadius;
  const rZ = r * wb.zScale;
  const halfThick = spec.wheelWidth * 0.5;
  const cx = wheel.screenX;
  const cy = wheel.screenY;

  // Offset from wheel center along wheel's own lateral axis for inner/outer face
  const sideOut = wheel.sideSign;
  const outDx = sideOut * halfThick * wb.rightX;
  const outDy = sideOut * halfThick * wb.rightY;
  const inDx = -outDx;
  const inDy = -outDy;

  // In pure top-down (zScale ≈ 0), draw a clean top-down tire rectangle along the wheel axis
  if (wb.zScale < 0.08) {
    const fDx = r * wb.alongX;
    const fDy = r * wb.alongY;
    g.poly([
      cx + outDx + fDx,
      cy + outDy + fDy,
      cx + inDx + fDx,
      cy + inDy + fDy,
      cx + inDx - fDx,
      cy + inDy - fDy,
      cx + outDx - fDx,
      cy + outDy - fDy,
    ]).fill(0x0f172a);
    return;
  }

  // 8-point projected octagon for tire outer and inner faces
  const segs = 8;
  const outerPts: number[] = [];
  const innerPts: number[] = [];
  for (let i = 0; i < segs; i += 1) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a) * r;
    const sa = Math.sin(a) * rZ;
    const lx = ca * wb.alongX;
    const ly = ca * wb.alongY - sa;
    outerPts.push(cx + outDx + lx, cy + outDy + ly);
    innerPts.push(cx + inDx + lx, cy + inDy + ly);
  }

  // Tread silhouette (inner face + connecting band + outer face)
  g.poly(innerPts).fill(0x090d16);
  // Connect top & bottom extreme edges for solid tire width
  const topO: Pt2 = [cx + outDx, cy + outDy - rZ];
  const botO: Pt2 = [cx + outDx, cy + outDy + rZ];
  const topI: Pt2 = [cx + inDx, cy + inDy - rZ];
  const botI: Pt2 = [cx + inDx, cy + inDy + rZ];
  g.poly([...topI, ...topO, ...botO, ...botI]).fill(0x0f172a);

  // Outer rubber sidewall
  g.poly(outerPts).fill(0x1e293b).stroke({ color: 0x090d16, width: 0.7 });

  // Metallic alloy rim (inner 56% of radius)
  const rimR = r * 0.56;
  const rimRZ = rimR * wb.zScale;
  const rimPts: number[] = [];
  for (let i = 0; i < segs; i += 1) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a) * rimR;
    const sa = Math.sin(a) * rimRZ;
    rimPts.push(cx + outDx + ca * wb.alongX, cy + outDy + ca * wb.alongY - sa);
  }
  g.poly(rimPts).fill(0x94a3b8);

  // Rotating spoke ticks driven by wheel.spinPhase
  const sp1 = wheel.spinPhase;
  const sp2 = sp1 + Math.PI * 0.5;
  for (const ang of [sp1, sp2]) {
    const ca = Math.cos(ang) * rimR * 0.92;
    const sa = Math.sin(ang) * rimRZ * 0.92;
    const dx = ca * wb.alongX;
    const dy = ca * wb.alongY - sa;
    g.moveTo(cx + outDx - dx, cy + outDy - dy)
      .lineTo(cx + outDx + dx, cy + outDy + dy)
      .stroke({ color: 0x334155, width: 0.95 });
  }

  // Center hubcap dot
  g.circle(cx + outDx, cy + outDy, 1.0).fill(0xe2e8f0);
}

/**
 * Draws a tinted glass window quad with diagonal sky-reflection specular sheen.
 */
function drawGlassQuad(
  g: Graphics,
  q0: Pt2,
  q1: Pt2,
  q2: Pt2,
  q3: Pt2,
  glassColor: number,
  sheenAlpha: number,
  glassAlpha = 1,
): void {
  g.poly([...q0, ...q1, ...q2, ...q3]).fill({ color: glassColor, alpha: glassAlpha });

  // Diagonal sky-reflection specular streak inside the window
  const s0 = lerpPt(q0, q1, 0.16);
  const s1 = lerpPt(q0, q1, 0.36);
  const s2 = lerpPt(q3, q2, 0.58);
  const s3 = lerpPt(q3, q2, 0.38);
  g.poly([...s0, ...s1, ...s2, ...s3]).fill({ color: 0xbae6fd, alpha: sheenAlpha });

  // Secondary thinner glint
  const t0 = lerpPt(q0, q1, 0.46);
  const t1 = lerpPt(q0, q1, 0.54);
  const t2 = lerpPt(q3, q2, 0.74);
  const t3 = lerpPt(q3, q2, 0.66);
  g.poly([...t0, ...t1, ...t2, ...t3]).fill({ color: 0xe0f2fe, alpha: sheenAlpha * 0.65 });
}

interface ChassisFace extends DepthSortableFace {
  kind: 'front' | 'rear' | 'right' | 'left';
  pts: number[];
  color: number;
}

interface CabinFace extends DepthSortableFace {
  kind: 'front' | 'rear' | 'right' | 'left';
  p0: Pt2;
  p1: Pt2;
  p2: Pt2;
  p3: Pt2;
  frameColor: number;
}

function drawDeliveryCargoBox(
  g: Graphics,
  basis: VehicleBasis,
  spec: VehicleSpec,
  pt: (l: number, w: number, z: number) => Pt2,
): void {
  const fL = spec.cabinRearL - 0.8;
  const rL = -spec.halfL + 0.5;
  const w = spec.halfW * 0.98;
  const z0 = spec.bodyBottomZ + 2.5;
  const z1 = spec.roofZ;

  const b0 = pt(fL, w, z0);
  const b1 = pt(fL, -w, z0);
  const b2 = pt(rL, -w, z0);
  const b3 = pt(rL, w, z0);

  const t0 = pt(fL, w, z1);
  const t1 = pt(fL, -w, z1);
  const t2 = pt(rL, -w, z1);
  const t3 = pt(rL, w, z1);

  const boxBase = 0xe2e8f0;
  const faces: ChassisFace[] = [
    {
      kind: 'right',
      pts: [...b0, ...b3, ...t3, ...t0],
      color: shadeHex(boxBase, computeFaceShade(basis, 0, 1, 0.08)),
      depthY: ((fL + rL) * 0.5) * basis.alongY + w * basis.rightY,
      tieBreaker: 1,
    },
    {
      kind: 'left',
      pts: [...b1, ...b2, ...t2, ...t1],
      color: shadeHex(boxBase, computeFaceShade(basis, 0, -1, 0.08)),
      depthY: ((fL + rL) * 0.5) * basis.alongY - w * basis.rightY,
      tieBreaker: 2,
    },
    {
      kind: 'front',
      pts: [...b0, ...b1, ...t1, ...t0],
      color: shadeHex(boxBase, computeFaceShade(basis, 1, 0, 0.08)),
      depthY: fL * basis.alongY,
      tieBreaker: 3,
    },
    {
      kind: 'rear',
      pts: [...b2, ...b3, ...t3, ...t2],
      color: shadeHex(boxBase, computeFaceShade(basis, -1, 0, 0.08)),
      depthY: rL * basis.alongY,
      tieBreaker: 4,
    },
  ];
  sortFacesBackToFront(faces);

  for (const face of faces) {
    g.poly(face.pts).fill(face.color);
    if (face.kind === 'right' || face.kind === 'left') {
      const sideW = face.kind === 'right' ? w : -w;
      // Corrugated vertical panel ribs
      for (const frac of [0.22, 0.44, 0.66, 0.84]) {
        const rl = rL + (fL - rL) * frac;
        const pA = pt(rl, sideW, z0 + 1.0);
        const pB = pt(rl, sideW, z1 - 1.0);
        g.moveTo(pA[0], pA[1])
          .lineTo(pB[0], pB[1])
          .stroke({ color: 0x94a3b8, width: 0.85, alpha: 0.55 });
      }
    } else if (face.kind === 'rear') {
      // Rear roll-up door slats
      for (const zf of [0.25, 0.5, 0.75]) {
        const rz = z0 + (z1 - z0) * zf;
        const pA = pt(rL, -w * 0.82, rz);
        const pB = pt(rL, w * 0.82, rz);
        g.moveTo(pA[0], pA[1])
          .lineTo(pB[0], pB[1])
          .stroke({ color: 0x64748b, width: 0.9, alpha: 0.65 });
      }
    }
  }

  // Cargo box roof + clearance markers
  const roofColor = shadeHex(0xf1f5f9, computeFaceShade(basis, 0, 0, 1));
  g.poly([...t0, ...t1, ...t2, ...t3]).fill(roofColor);
  const m1 = pt(fL - 0.6, -w * 0.6, z1 + 0.4);
  const m2 = pt(fL - 0.6, w * 0.6, z1 + 0.4);
  g.circle(m1[0], m1[1], 1.1).fill(0xf59e0b);
  g.circle(m2[0], m2[1], 1.1).fill(0xf59e0b);
}

/**
 * Draws the 4 perimeter pillar frame strips around an inset window quad so the interior
 * remains genuinely visible through semi-transparent glass.
 */
function drawHollowWindowFrame(
  g: Graphics,
  p0: Pt2,
  p1: Pt2,
  p2: Pt2,
  p3: Pt2,
  g0: Pt2,
  g1: Pt2,
  g2: Pt2,
  g3: Pt2,
  frameColor: number,
): void {
  // Top header strip
  g.poly([...p0, ...p1, ...g1, ...g0]).fill(frameColor);
  // Bottom sill strip
  g.poly([...g3, ...g2, ...p2, ...p3]).fill(frameColor);
  // Left pillar strip
  g.poly([...p0, ...g0, ...g3, ...p3]).fill(frameColor);
  // Right pillar strip
  g.poly([...g1, ...p1, ...p2, ...g2]).fill(frameColor);
}

/**
 * Draws a compact 3D-projected driver bust (seatback, shoulders/shirt, steering wheel,
 * head & hair cap) inside the cabin at the driver's seat position.
 */
function drawCabinDriver(
  g: Graphics,
  basis: VehicleBasis,
  spec: VehicleSpec,
  cBaseW: number,
  zBase: number,
  zTop: number,
  driver: VehicleDriverAppearance,
  pt: (l: number, w: number, z: number) => Pt2,
): void {
  const cabinH = Math.max(4, zTop - zBase);
  const driverL =
    (spec.cabinFrontL + spec.cabinRearL) * 0.5 +
    (spec.hasCargoBox || spec.hasVanWindowStrip ? 1.4 : 0.85);
  const driverW = -cBaseW * 0.36;

  // Subtle dark cabin interior backing floor at beltline
  const floor0 = pt(spec.cabinFrontL - 0.6, cBaseW * 0.82, zBase + 0.2);
  const floor1 = pt(spec.cabinFrontL - 0.6, -cBaseW * 0.82, zBase + 0.2);
  const floor2 = pt(spec.cabinRearL + 0.6, -cBaseW * 0.82, zBase + 0.2);
  const floor3 = pt(spec.cabinRearL + 0.6, cBaseW * 0.82, zBase + 0.2);
  g.poly([...floor0, ...floor1, ...floor2, ...floor3]).fill({ color: 0x0f172a, alpha: 0.72 });

  // Headrest / seatback behind driver
  const seatPos = pt(driverL - 1.65, driverW, zBase + cabinH * 0.43);
  g.roundRect(seatPos[0] - 2.3, seatPos[1] - 2.2, 4.6, 4.4, 1.2).fill(0x1e293b);

  // Steering wheel rim slightly forward of driver
  const wheelCenter = pt(driverL + 2.35, driverW, zBase + cabinH * 0.35);
  g.ellipse(wheelCenter[0], wheelCenter[1], 2.0, 1.4).stroke({
    color: 0x0f172a,
    width: 1.2,
    alpha: 0.92,
  });

  // Arms reaching forward to grip steering wheel
  const shoulderL = pt(driverL, driverW - 1.85, zBase + cabinH * 0.26);
  const shoulderR = pt(driverL, driverW + 1.85, zBase + cabinH * 0.26);
  const outerHex = driver.jacketHex ?? driver.shirtHex;
  const jacketShade = shadeHex(outerHex, computeFaceShade(basis, 0.2, -0.2, 0.95));
  const jacketLight = shadeHex(outerHex, computeFaceShade(basis, 0.2, -0.2, 1.12));
  const handL = pt(driverL + 2.0, driverW - 1.0, zBase + cabinH * 0.35);
  const handR = pt(driverL + 2.0, driverW + 1.0, zBase + cabinH * 0.35);

  g.moveTo(shoulderL[0], shoulderL[1])
    .lineTo(handL[0], handL[1])
    .stroke({ color: jacketShade, width: 1.8 });
  g.moveTo(shoulderR[0], shoulderR[1])
    .lineTo(handR[0], handR[1])
    .stroke({ color: jacketShade, width: 1.8 });
  g.circle(handL[0], handL[1], 0.65).fill(driver.skinHex);
  g.circle(handR[0], handR[1], 0.65).fill(driver.skinHex);

  // Driver shoulders / torso / collar
  const chestTop = pt(driverL + 0.15, driverW, zBase + cabinH * 0.44);
  const chestBot = pt(driverL - 0.3, driverW, zBase + cabinH * 0.08);
  g.poly([
    shoulderL[0],
    shoulderL[1],
    chestTop[0],
    chestTop[1],
    shoulderR[0],
    shoulderR[1],
    chestBot[0],
    chestBot[1],
  ]).fill(jacketShade);
  g.ellipse(
    (shoulderL[0] + shoulderR[0]) * 0.5,
    (shoulderL[1] + shoulderR[1]) * 0.5,
    2.9,
    1.85,
  ).fill(jacketLight);
  // Inner shirt collar V
  g.circle(chestTop[0], chestTop[1] + 0.4, 0.85).fill(driver.shirtHex);

  // Neck + sculpted driver head + hair volume
  const neckPos = pt(driverL + 0.05, driverW, zBase + cabinH * 0.49);
  g.ellipse(neckPos[0], neckPos[1], 0.95, 1.05).fill(shadeHex(driver.skinHex, 0.82));

  const headCenter = pt(driverL + 0.12, driverW, zBase + cabinH * 0.63);
  g.ellipse(headCenter[0], headCenter[1], 1.95, 2.25).fill(driver.skinHex);
  // Subtle facial shadow side
  g.ellipse(headCenter[0] + 0.65, headCenter[1] + 0.15, 0.9, 1.75).fill({
    color: shadeHex(driver.skinHex, 0.78),
    alpha: 0.45,
  });

  if (driver.glasses && driver.glasses !== 'none') {
    const eyePos = pt(driverL + 0.9, driverW, zBase + cabinH * 0.64);
    g.ellipse(eyePos[0], eyePos[1], 1.05, 0.45).stroke({
      color: 0x0f172a,
      width: 0.45,
      alpha: 0.85,
    });
  }

  if (driver.hairStyle !== 'bald') {
    const hairCenter = pt(driverL - 0.12, driverW, zBase + cabinH * 0.73);
    const hairRx = driver.hairStyle === 'curly' ? 2.25 : 2.0;
    const hairRy = driver.hairStyle === 'long' || driver.hairStyle === 'bob' ? 2.05 : 1.4;
    g.ellipse(hairCenter[0], hairCenter[1], hairRx, hairRy).fill(driver.hairHex);
    g.ellipse(hairCenter[0] - 0.5, hairCenter[1] - 0.45, 0.9, 0.5).fill({
      color: shadeHex(driver.hairHex, 1.28),
      alpha: 0.42,
    });
  }
}

function drawCabinGreenhouse(
  g: Graphics,
  basis: VehicleBasis,
  spec: VehicleSpec,
  baseColor: number,
  pt: (l: number, w: number, z: number) => Pt2,
  driver?: VehicleDriverAppearance | null,
): void {
  const cBaseW = spec.halfW * 0.92;
  const cTopW = Math.max(2, spec.halfW - spec.roofInsetW);
  const zBase = spec.beltZ;
  const zTop = spec.hasCargoBox ? 18.0 : spec.roofZ;

  // Base corners of greenhouse
  const cb0 = pt(spec.cabinFrontL, cBaseW, zBase);
  const cb1 = pt(spec.cabinFrontL, -cBaseW, zBase);
  const cb2 = pt(spec.cabinRearL, -cBaseW, zBase);
  const cb3 = pt(spec.cabinRearL, cBaseW, zBase);

  // Roof corners of greenhouse
  const ct0 = pt(spec.roofFrontL, cTopW, zTop);
  const ct1 = pt(spec.roofFrontL, -cTopW, zTop);
  const ct2 = pt(spec.roofRearL, -cTopW, zTop);
  const ct3 = pt(spec.roofRearL, cTopW, zTop);

  const midL = (spec.cabinFrontL + spec.cabinRearL) * 0.5;
  const faces: CabinFace[] = [
    {
      kind: 'front',
      p0: ct0,
      p1: ct1,
      p2: cb1,
      p3: cb0,
      frameColor: shadeHex(baseColor, computeFaceShade(basis, 0.78, 0, 0.62)),
      depthY: ((spec.cabinFrontL + spec.roofFrontL) * 0.5) * basis.alongY,
      tieBreaker: 1,
    },
    {
      kind: 'rear',
      p0: ct2,
      p1: ct3,
      p2: cb3,
      p3: cb2,
      frameColor: shadeHex(baseColor, computeFaceShade(basis, -0.78, 0, 0.62)),
      depthY: ((spec.cabinRearL + spec.roofRearL) * 0.5) * basis.alongY,
      tieBreaker: 2,
    },
    {
      kind: 'right',
      p0: ct0,
      p1: ct3,
      p2: cb3,
      p3: cb0,
      frameColor: shadeHex(baseColor, computeFaceShade(basis, 0, 0.92, 0.38)),
      depthY: midL * basis.alongY + cBaseW * basis.rightY,
      tieBreaker: 3,
    },
    {
      kind: 'left',
      p0: ct1,
      p1: ct2,
      p2: cb2,
      p3: cb1,
      frameColor: shadeHex(baseColor, computeFaceShade(basis, 0, -0.92, 0.38)),
      depthY: midL * basis.alongY - cBaseW * basis.rightY,
      tieBreaker: 4,
    },
  ];
  sortFacesBackToFront(faces);

  // Far-side mirror drawn before cabin
  const farMirrorSign = basis.rightY >= 0 ? -1 : 1;
  const nearMirrorSign = -farMirrorSign;
  const drawMirror = (sideSign: number): void => {
    const mRoot = pt(spec.cabinFrontL - 1.2, sideSign * spec.halfW, zBase + 1.0);
    const mTip = pt(spec.cabinFrontL - 1.5, sideSign * (spec.halfW + 1.8), zBase + 1.4);
    g.moveTo(mRoot[0], mRoot[1])
      .lineTo(mTip[0], mTip[1])
      .stroke({ color: 0x0f172a, width: 1.3 });
    g.circle(mTip[0], mTip[1], 1.5).fill(shadeHex(baseColor, 0.85));
  };

  drawMirror(farMirrorSign);

  const drawCabinFace = (face: CabinFace, translucent: boolean): void => {
    const glassAlpha = translucent ? 0.62 : 1.0;

    if (face.kind === 'front') {
      const [g0, g1, g2, g3] = insetQuad(face.p0, face.p1, face.p2, face.p3, 0.1, 0.12);
      if (translucent) {
        drawHollowWindowFrame(g, face.p0, face.p1, face.p2, face.p3, g0, g1, g2, g3, face.frameColor);
      } else {
        g.poly([...face.p0, ...face.p1, ...face.p2, ...face.p3]).fill(face.frameColor);
      }
      drawGlassQuad(g, g0, g1, g2, g3, 0x0f172a, 0.32, glassAlpha);
    } else if (face.kind === 'rear') {
      const [g0, g1, g2, g3] = insetQuad(face.p0, face.p1, face.p2, face.p3, 0.12, 0.15);
      if (translucent) {
        drawHollowWindowFrame(g, face.p0, face.p1, face.p2, face.p3, g0, g1, g2, g3, face.frameColor);
      } else {
        g.poly([...face.p0, ...face.p1, ...face.p2, ...face.p3]).fill(face.frameColor);
      }
      drawGlassQuad(g, g0, g1, g2, g3, 0x172554, 0.22, glassAlpha);
    } else {
      // Side windows (van has continuous dark strip, sedan/pickup have B-pillar divider)
      if (spec.hasVanWindowStrip) {
        const [g0, g1, g2, g3] = insetQuad(face.p0, face.p1, face.p2, face.p3, 0.08, 0.22);
        if (translucent) {
          drawHollowWindowFrame(g, face.p0, face.p1, face.p2, face.p3, g0, g1, g2, g3, face.frameColor);
        } else {
          g.poly([...face.p0, ...face.p1, ...face.p2, ...face.p3]).fill(face.frameColor);
        }
        drawGlassQuad(g, g0, g1, g2, g3, 0x0f172a, 0.24, glassAlpha);
      } else {
        const [g0, g1, g2, g3] = insetQuad(face.p0, face.p1, face.p2, face.p3, 0.1, 0.16);
        if (translucent) {
          drawHollowWindowFrame(g, face.p0, face.p1, face.p2, face.p3, g0, g1, g2, g3, face.frameColor);
        } else {
          g.poly([...face.p0, ...face.p1, ...face.p2, ...face.p3]).fill(face.frameColor);
        }
        drawGlassQuad(g, g0, g1, g2, g3, 0x1e293b, 0.24, glassAlpha);
        // Subtle B-pillar bar on sedans/taxis
        if (!spec.hasCargoBed && !spec.hasCargoBox) {
          const bTop = lerpPt(g0, g1, 0.48);
          const bBot = lerpPt(g3, g2, 0.48);
          g.moveTo(bTop[0], bTop[1])
            .lineTo(bBot[0], bBot[1])
            .stroke({ color: face.frameColor, width: 1.6 });
        }
      }
    }
  };

  if (driver) {
    const driverL =
      (spec.cabinFrontL + spec.cabinRearL) * 0.5 +
      (spec.hasCargoBox || spec.hasVanWindowStrip ? 1.4 : 0.85);
    const driverW = -cBaseW * 0.36;
    const driverDepthY = driverL * basis.alongY + driverW * basis.rightY;

    // 1. Far-side cabin faces behind the driver
    for (const face of faces) {
      if (face.depthY < driverDepthY) {
        drawCabinFace(face, false);
      }
    }
    // 2. 3D-projected driver bust seated inside the cabin
    drawCabinDriver(g, basis, spec, cBaseW, zBase, zTop, driver, pt);
    // 3. Near-side cabin faces with semi-transparent tinted glass + hollow pillar frame
    for (const face of faces) {
      if (face.depthY >= driverDepthY) {
        drawCabinFace(face, true);
      }
    }
  } else {
    for (const face of faces) {
      drawCabinFace(face, false);
    }
  }

  // Sunlit metallic roof panel + clearcoat edge highlight + longitudinal specular strip
  const roofColor = shadeHex(baseColor, computeFaceShade(basis, 0, 0, 1) * 1.05);
  g.poly([...ct0, ...ct1, ...ct2, ...ct3]).fill(roofColor);
  const [h0, h1, h2, h3] = insetQuad(ct0, ct1, ct2, ct3, 0.14, 0.14);
  g.poly([...h0, ...h1, ...h2, ...h3]).fill({ color: 0xffffff, alpha: 0.14 });
  const rSpec0 = pt(spec.roofFrontL - 0.8, -cTopW * 0.56, zTop + 0.15);
  const rSpec1 = pt(spec.roofRearL + 0.8, -cTopW * 0.56, zTop + 0.15);
  g.moveTo(rSpec0[0], rSpec0[1])
    .lineTo(rSpec1[0], rSpec1[1])
    .stroke({ color: 0xf8fafc, width: 1.25, alpha: 0.34 });

  // Taxi roof sign
  if (spec.hasTaxiSign) {
    const signCenter = pt((spec.roofFrontL + spec.roofRearL) * 0.5, 0, zTop + 2.0);
    g.roundRect(signCenter[0] - 4.2, signCenter[1] - 2.3, 8.4, 4.6, 1.1)
      .fill(0xfef08a)
      .stroke({ color: 0x0f172a, width: 0.9 });
  }

  // Near-side mirror drawn on top of cabin
  drawMirror(nearMirrorSign);
}

/**
 * Renders any 360° 3D-projected vehicle (player car or parked archetype) into a PixiJS Graphics.
 */
export function renderVehicle3D(g: Graphics, options: VehicleRenderOptions): void {
  const spec = VEHICLE_SPECS[options.kind];
  const basis = createVehicleBasis(
    options.heading,
    options.camYaw ?? DEFAULT_YAW,
    options.camPitch ?? DEFAULT_PITCH,
  );
  const pitch = safeNum(options.pitch ?? 0, 0);
  const roll = safeNum(options.roll ?? 0, 0);
  const steeringAngle = safeNum(options.steeringAngle ?? 0, 0);
  const wheelSpinPhase = safeNum(options.wheelSpinPhase ?? 0, 0);
  const idleJitterZ = safeNum(options.idleJitterZ ?? 0, 0);
  const baseColor = options.baseColor;

  const pt = (l: number, w: number, z: number): Pt2 =>
    projectLocal3D(basis, l, w, z, pitch, roll, spec.halfL, spec.halfW, idleJitterZ);
  const groundPt = (l: number, w: number): Pt2 =>
    projectLocal3D(basis, l, w, 0, 0, 0, spec.halfL, spec.halfW, 0);

  // Pass 0: Dual-pass grounded contact AO shadow (outer soft penumbra + deep tight underbody core)
  const shL = spec.halfL + 3.0;
  const shW = spec.halfW + 2.3;
  const shC = 3.4;
  const outerShadowPoly: Pt2[] = [
    groundPt(shL, shW - shC),
    groundPt(shL - shC, shW),
    groundPt(-shL + shC, shW),
    groundPt(-shL, shW - shC),
    groundPt(-shL, -shW + shC),
    groundPt(-shL + shC, -shW),
    groundPt(shL - shC, -shW),
    groundPt(shL, -shW + shC),
  ];
  g.poly(outerShadowPoly.flat()).fill({ color: 0x020617, alpha: 0.28 });

  const inL = spec.halfL + 0.6;
  const inW = spec.halfW + 0.3;
  const inC = 2.4;
  const innerShadowPoly: Pt2[] = [
    groundPt(inL, inW - inC),
    groundPt(inL - inC, inW),
    groundPt(-inL + inC, inW),
    groundPt(-inL, inW - inC),
    groundPt(-inL, -inW + inC),
    groundPt(-inL + inC, -inW),
    groundPt(inL - inC, -inW),
    groundPt(inL, -inW + inC),
  ];
  g.poly(innerShadowPoly.flat()).fill({ color: 0x020617, alpha: 0.52 });

  // Compute 4 wheel transforms (FL, FR, RL, RR)
  const wheels = computeWheelTransforms(basis, spec, steeringAngle, wheelSpinPhase, pitch, roll);

  // Pass 1: Far-side wheels (drawn behind lower chassis)
  const farWheels = wheels.filter((w) => !w.isNearSide).sort((a, b) => a.depthY - b.depthY);
  for (const w of farWheels) {
    drawWheel3D(g, w, spec);
  }

  // Pass 2: Lower metallic chassis & dark bumpers
  const L = spec.halfL;
  const W = spec.halfW;
  const zBot = spec.bodyBottomZ;
  const zBelt = spec.beltZ;

  const b0 = pt(L, W, zBot);
  const b1 = pt(L, -W, zBot);
  const b2 = pt(-L, -W, zBot);
  const b3 = pt(-L, W, zBot);

  const t0 = pt(L, W, zBelt);
  const t1 = pt(L, -W, zBelt);
  const t2 = pt(-L, -W, zBelt);
  const t3 = pt(-L, W, zBelt);

  const chassisFaces: ChassisFace[] = [
    {
      kind: 'right',
      pts: [...b0, ...b3, ...t3, ...t0],
      color: shadeHex(baseColor, computeFaceShade(basis, 0, 1, 0.12)),
      depthY: W * basis.rightY,
      tieBreaker: 1,
    },
    {
      kind: 'left',
      pts: [...b1, ...b2, ...t2, ...t1],
      color: shadeHex(baseColor, computeFaceShade(basis, 0, -1, 0.12)),
      depthY: -W * basis.rightY,
      tieBreaker: 2,
    },
    {
      kind: 'front',
      pts: [...b0, ...b1, ...t1, ...t0],
      color: shadeHex(baseColor, computeFaceShade(basis, 1, 0, 0.12)),
      depthY: L * basis.alongY,
      tieBreaker: 3,
    },
    {
      kind: 'rear',
      pts: [...b2, ...b3, ...t3, ...t2],
      color: shadeHex(baseColor, computeFaceShade(basis, -1, 0, 0.12)),
      depthY: -L * basis.alongY,
      tieBreaker: 4,
    },
  ];
  sortFacesBackToFront(chassisFaces);

  for (const face of chassisFaces) {
    g.poly(face.pts).fill(face.color);

    // Lower dark graphite bumper / rocker sill trim
    const zBumper = zBot + 2.1;
    if (face.kind === 'right' || face.kind === 'left') {
      const sideW = face.kind === 'right' ? W : -W;
      const r0 = pt(L, sideW, zBot);
      const r1 = pt(-L, sideW, zBot);
      const r2 = pt(-L, sideW, zBumper);
      const r3 = pt(L, sideW, zBumper);
      g.poly([...r0, ...r1, ...r2, ...r3]).fill(0x1e293b);

      // Only detail camera-facing side when side height is visible
      if (face.depthY >= -0.5 && basis.zScale > 0.12) {
        // Dark semicircular wheel-arch cutouts around front & rear axles
        for (const axleL of [spec.wheelBaseHalf, -spec.wheelBaseHalf]) {
          const archC = pt(axleL, sideW, spec.wheelRadius + 0.2);
          g.ellipse(archC[0], archC[1], spec.wheelRadius + 1.0, (spec.wheelRadius + 1.0) * basis.zScale).fill(
            0x0b1120,
          );
        }

        // Subtle horizontal character crease + vertical door seams
        const cr0 = pt(L * 0.85, sideW, zBelt - 1.8);
        const cr1 = pt(-L * 0.85, sideW, zBelt - 1.8);
        g.moveTo(cr0[0], cr0[1])
          .lineTo(cr1[0], cr1[1])
          .stroke({ color: 0xffffff, width: 0.7, alpha: 0.22 });

        for (const seamL of [spec.cabinFrontL * 0.7, 0, spec.cabinRearL * 0.7]) {
          const s0 = pt(seamL, sideW, zBumper + 0.4);
          const s1 = pt(seamL, sideW, zBelt - 0.5);
          g.moveTo(s0[0], s0[1])
            .lineTo(s1[0], s1[1])
            .stroke({ color: 0x0f172a, width: 0.8, alpha: 0.34 });
        }

        // Taxi checkered side stripe
        if (spec.hasTaxiSign) {
          for (let ci = -3; ci <= 3; ci += 1) {
            const seg0 = pt(ci * 2.2 - 1.0, sideW, zBelt - 3.6);
            const seg1 = pt(ci * 2.2 + 1.0, sideW, zBelt - 3.6);
            g.moveTo(seg0[0], seg0[1])
              .lineTo(seg1[0], seg1[1])
              .stroke({ color: ci % 2 === 0 ? 0x0f172a : 0xf8fafc, width: 2.0 });
          }
        }
      }
    } else if (face.kind === 'front') {
      const fb0 = pt(L, W, zBot);
      const fb1 = pt(L, -W, zBot);
      const fb2 = pt(L, -W, zBumper + 0.5);
      const fb3 = pt(L, W, zBumper + 0.5);
      g.poly([...fb0, ...fb1, ...fb2, ...fb3]).fill(0x1e293b);

      const pitchNorm = basis.sinPitch / 0.5;
      if (basis.alongY > -0.2 * pitchNorm) {
        // Dark recessed front grille + 2 horizontal metallic slats
        const gr0 = pt(L + 0.1, -W * 0.44, zBelt - 1.6);
        const gr1 = pt(L + 0.1, W * 0.44, zBelt - 1.6);
        const gr2 = pt(L + 0.1, W * 0.44, zBumper + 0.8);
        const gr3 = pt(L + 0.1, -W * 0.44, zBumper + 0.8);
        g.poly([...gr0, ...gr1, ...gr2, ...gr3]).fill(0x0f172a);

        for (const zf of [0.35, 0.68]) {
          const gz = zBumper + 0.8 + (zBelt - 1.6 - (zBumper + 0.8)) * zf;
          const sl0 = pt(L + 0.2, -W * 0.38, gz);
          const sl1 = pt(L + 0.2, W * 0.38, gz);
          g.moveTo(sl0[0], sl0[1])
            .lineTo(sl1[0], sl1[1])
            .stroke({ color: 0x94a3b8, width: 0.9, alpha: 0.75 });
        }

        // Front license plate pip
        const lp0 = pt(L + 0.2, -W * 0.2, zBumper + 0.2);
        const lp1 = pt(L + 0.2, W * 0.2, zBumper + 0.2);
        g.moveTo(lp0[0], lp0[1])
          .lineTo(lp1[0], lp1[1])
          .stroke({ color: 0xe2e8f0, width: 1.6 });
      }
    } else if (face.kind === 'rear') {
      const rb0 = pt(-L, W, zBot);
      const rb1 = pt(-L, -W, zBot);
      const rb2 = pt(-L, -W, zBumper + 0.5);
      const rb3 = pt(-L, W, zBumper + 0.5);
      g.poly([...rb0, ...rb1, ...rb2, ...rb3]).fill(0x1e293b);

      const pitchNorm = basis.sinPitch / 0.5;
      if (-basis.alongY > -0.2 * pitchNorm) {
        // Rear license plate
        const lp0 = pt(-L - 0.15, -W * 0.22, zBelt - 3.6);
        const lp1 = pt(-L - 0.15, W * 0.22, zBelt - 3.6);
        g.moveTo(lp0[0], lp0[1])
          .lineTo(lp1[0], lp1[1])
          .stroke({ color: 0xe2e8f0, width: 1.8 });

        // Tailpipe tip
        const tp = pt(-L - 0.5, -W * 0.44, zBot + 0.8);
        g.circle(tp[0], tp[1], 1.35).fill(0x475569).stroke({ color: 0x0f172a, width: 0.6 });
      }
    }
  }

  // Top hood & trunk deck surface
  const deckColor = shadeHex(baseColor, computeFaceShade(basis, 0, 0, 1));
  g.poly([...t0, ...t1, ...t2, ...t3]).fill(deckColor);

  // Subtle hood clearcoat reflection & longitudinal metallic specular crease lines
  const hc0 = pt(L * 0.88, -W * 0.58, zBelt + 0.1);
  const hc1 = pt(spec.cabinFrontL + 0.4, -W * 0.52, zBelt + 0.1);
  const hc2 = pt(spec.cabinFrontL + 0.4, W * 0.52, zBelt + 0.1);
  const hc3 = pt(L * 0.88, W * 0.58, zBelt + 0.1);
  g.poly([...hc0, ...hc1, ...hc2, ...hc3]).fill({ color: 0xffffff, alpha: 0.13 });
  const hs0 = pt(L * 0.86, -W * 0.44, zBelt + 0.18);
  const hs1 = pt(spec.cabinFrontL + 0.5, -W * 0.4, zBelt + 0.18);
  g.moveTo(hs0[0], hs0[1])
    .lineTo(hs1[0], hs1[1])
    .stroke({ color: 0xf8fafc, width: 1.15, alpha: 0.32 });

  // Pickup open ribbed cargo bed
  if (spec.hasCargoBed) {
    const bedF = spec.cabinRearL - 0.6;
    const bedR = -L + 1.4;
    const bedW = W * 0.82;
    const bd0 = pt(bedF, -bedW, zBelt - 0.8);
    const bd1 = pt(bedF, bedW, zBelt - 0.8);
    const bd2 = pt(bedR, bedW, zBelt - 0.8);
    const bd3 = pt(bedR, -bedW, zBelt - 0.8);
    g.poly([...bd0, ...bd1, ...bd2, ...bd3]).fill(0x1e293b);
    for (const wf of [-0.5, 0, 0.5]) {
      const rA = pt(bedF - 0.6, bedW * wf, zBelt - 0.7);
      const rB = pt(bedR + 0.6, bedW * wf, zBelt - 0.7);
      g.moveTo(rA[0], rA[1])
        .lineTo(rB[0], rB[1])
        .stroke({ color: 0x334155, width: 0.9 });
    }
  }

  // Pass 3: Near-side wheels (drawn in wheel wells over lower chassis)
  const nearWheels = wheels.filter((w) => w.isNearSide).sort((a, b) => a.depthY - b.depthY);
  for (const w of nearWheels) {
    drawWheel3D(g, w, spec);
  }

  // Pass 4: Upper cabin & (for delivery truck) cargo box sorted back-to-front
  if (spec.hasCargoBox) {
    // Draw whichever is further back first (alongY >= 0 -> rear box behind cab; alongY < 0 -> cab behind box)
    if (basis.alongY >= 0) {
      drawDeliveryCargoBox(g, basis, spec, pt);
      drawCabinGreenhouse(g, basis, spec, baseColor, pt, options.driver);
    } else {
      drawCabinGreenhouse(g, basis, spec, baseColor, pt, options.driver);
      drawDeliveryCargoBox(g, basis, spec, pt);
    }
  } else {
    drawCabinGreenhouse(g, basis, spec, baseColor, pt, options.driver);
  }

  // Pass 5: Emissive headlights, taillights, brake lights (+ CHMSL), reverse lights
  const lampZ = zBelt * 0.62;
  const headlightsOn = options.headlightsOn ?? false;
  const brakeLightsOn = options.brakeLightsOn ?? false;
  const reverseLightsOn = options.reverseLightsOn ?? false;

  const lampPitchNorm = basis.sinPitch / 0.5;
  if (basis.alongY > -0.35 * lampPitchNorm) {
    const hl1 = pt(L + 0.3, W * 0.58, lampZ);
    const hl2 = pt(L + 0.3, -W * 0.58, lampZ);
    const hlColor = headlightsOn ? 0xfef9c3 : 0xcbd5e1;
    if (headlightsOn) {
      g.circle(hl1[0], hl1[1], 3.4).fill({ color: 0xfef9c3, alpha: 0.35 });
      g.circle(hl2[0], hl2[1], 3.4).fill({ color: 0xfef9c3, alpha: 0.35 });
    }
    g.circle(hl1[0], hl1[1], 2.0).fill(hlColor);
    g.circle(hl2[0], hl2[1], 2.0).fill(hlColor);
    if (headlightsOn) {
      g.circle(hl1[0], hl1[1], 1.0).fill(0xffffff);
      g.circle(hl2[0], hl2[1], 1.0).fill(0xffffff);
    }
  }

  if (-basis.alongY > -0.35 * lampPitchNorm) {
    const tl1 = pt(-L - 0.3, W * 0.58, lampZ + 0.2);
    const tl2 = pt(-L - 0.3, -W * 0.58, lampZ + 0.2);
    if (brakeLightsOn) {
      g.circle(tl1[0], tl1[1], 4.2).fill({ color: 0xff1f4b, alpha: 0.45 });
      g.circle(tl2[0], tl2[1], 4.2).fill({ color: 0xff1f4b, alpha: 0.45 });
      // Center high-mount brake light (CHMSL) on rear window
      if (!spec.hasCargoBox) {
        const chmsl = pt(spec.cabinRearL, 0, zBelt + 1.0);
        g.circle(chmsl[0], chmsl[1], 1.6).fill(0xff2e55);
      }
    }
    const tailColor = brakeLightsOn ? 0xff2e55 : 0xdc2626;
    g.circle(tl1[0], tl1[1], 1.9).fill(tailColor);
    g.circle(tl2[0], tl2[1], 1.9).fill(tailColor);

    if (reverseLightsOn) {
      const rl1 = pt(-L - 0.3, W * 0.28, lampZ);
      const rl2 = pt(-L - 0.3, -W * 0.28, lampZ);
      g.circle(rl1[0], rl1[1], 2.6).fill({ color: 0xf8fafc, alpha: 0.35 });
      g.circle(rl2[0], rl2[1], 2.6).fill({ color: 0xf8fafc, alpha: 0.35 });
      g.circle(rl1[0], rl1[1], 1.4).fill(0xffffff);
      g.circle(rl2[0], rl2[1], 1.4).fill(0xffffff);
    }
  }
}

export interface PlayerCarRenderKeyInput {
  heading: number;
  steeringAngle: number;
  wheelSpinPhase: number;
  pitch: number;
  roll: number;
  idleJitterZ: number;
  headlightsOn: boolean;
  brakeLightsOn: boolean;
  reverseLightsOn: boolean;
  camYaw?: number;
  camPitch?: number;
  hasDriver?: boolean;
  driverHash?: number;
}

export interface VehicleRenderKeyInput extends PlayerCarRenderKeyInput {
  kind: VehicleVisualKind;
  baseColor: number;
}

export function hashDriverAppearance(driver: VehicleDriverAppearance | null | undefined): number {
  if (!driver) {
    return 0;
  }
  const hairCode = driver.hairStyle ? driver.hairStyle.charCodeAt(0) : 0;
  const glassCode = driver.glasses ? driver.glasses.charCodeAt(0) : 0;
  return (
    ((driver.skinHex & 0xffffff) * 31) ^
    ((driver.hairHex & 0xffffff) * 17) ^
    (driver.shirtHex & 0xffffff) ^
    (((driver.jacketHex ?? 0) & 0xffffff) * 7) ^
    (hairCode * 131) ^
    (glassCode * 53)
  ) >>> 0;
}

const TWO_PI = Math.PI * 2;

function wrapAngleRad(angle: number): number {
  const safe = Number.isFinite(angle) ? angle : 0;
  return ((safe % TWO_PI) + TWO_PI) % TWO_PI;
}

/**
 * Quantizes any vehicle's visual state (kind, color, driver, lights, kinematics) + camera
 * orientation into a compact cache key so stationary/stopped traffic cars skip Graphics.clear().
 */
export function computeVehicleRenderKey(input: VehicleRenderKeyInput): string {
  const headingBin = Math.round(wrapAngleRad(input.heading) * 60);
  const steerBin = Math.round((Number.isFinite(input.steeringAngle) ? input.steeringAngle : 0) * 30);
  const spinBin = Math.round(wrapAngleRad(input.wheelSpinPhase) * 16);
  const pitchBin = Math.round((Number.isFinite(input.pitch) ? input.pitch : 0) * 100);
  const rollBin = Math.round((Number.isFinite(input.roll) ? input.roll : 0) * 100);
  const jitterBin = Math.round((Number.isFinite(input.idleJitterZ) ? input.idleJitterZ : 0) * 40);
  const flags =
    (input.headlightsOn ? 1 : 0) |
    (input.brakeLightsOn ? 2 : 0) |
    (input.reverseLightsOn ? 4 : 0) |
    (input.hasDriver ? 8 : 0);
  const camYawBin = Math.round(
    wrapAngleRad(input.camYaw ?? DEFAULT_PROJECTION.yaw) * 180,
  );
  const camPitchBin = Math.round(
    (Number.isFinite(input.camPitch) ? input.camPitch! : DEFAULT_PROJECTION.pitch) * 180,
  );
  const driverHash = input.hasDriver ? (input.driverHash ?? 1) : 0;
  return `${input.kind}|${input.baseColor >>> 0}|${headingBin}|${steerBin}|${spinBin}|${pitchBin}|${rollBin}|${jitterBin}|${flags}|${driverHash}|${camYawBin}|${camPitchBin}`;
}

/**
 * Quantizes player car visual state + camera orientation into a compact cache key so
 * stationary or paused cars skip Graphics.clear() and full 3D tessellation (RND-08).
 */
export function computePlayerCarRenderKey(input: PlayerCarRenderKeyInput): string {
  return computeVehicleRenderKey({
    ...input,
    kind: 'player_sedan',
    baseColor: PLAYER_CAR_COLOR,
  });
}

const playerCarRenderKeyCache = new WeakMap<Graphics, string>();

/**
 * Clears the cached dirty-key for a player car Graphics instance (e.g. on seed reset).
 */
export function invalidatePlayerCarRenderCache(g: Graphics): void {
  playerCarRenderKeyCache.delete(g);
}

/**
 * Convenience wrapper for rendering the player's multi-DOF sedan with quantized dirty-key caching.
 * Returns true if redrawn, false on cache hit (skipping Graphics.clear() & full tessellation).
 */
export function renderPlayerCar3D(
  g: Graphics,
  car: CarState,
  options: {
    headlightsOn?: boolean;
    idleJitterZ: number;
    camYaw?: number;
    camPitch?: number;
    forceRedraw?: boolean;
    driver?: VehicleDriverAppearance | null;
  },
): boolean {
  const headlightsOn = options.headlightsOn ?? Boolean(car.headlightsOn);
  const driver = car.inCar ? (options.driver ?? DEFAULT_PLAYER_DRIVER) : null;
  const renderKey = computePlayerCarRenderKey({
    heading: car.heading,
    steeringAngle: car.steeringAngle,
    wheelSpinPhase: car.wheelSpinPhase,
    pitch: car.pitch,
    roll: car.roll,
    idleJitterZ: options.idleJitterZ,
    headlightsOn,
    brakeLightsOn: car.brakeLightsOn,
    reverseLightsOn: car.reverseLightsOn,
    camYaw: options.camYaw,
    camPitch: options.camPitch,
    hasDriver: driver !== null,
    driverHash: hashDriverAppearance(driver),
  });

  if (!options.forceRedraw && playerCarRenderKeyCache.get(g) === renderKey) {
    return false;
  }
  playerCarRenderKeyCache.set(g, renderKey);

  g.clear();
  renderVehicle3D(g, {
    kind: 'player_sedan',
    heading: car.heading,
    baseColor: PLAYER_CAR_COLOR,
    steeringAngle: car.steeringAngle,
    wheelSpinPhase: car.wheelSpinPhase,
    pitch: car.pitch,
    roll: car.roll,
    idleJitterZ: options.idleJitterZ,
    headlightsOn,
    brakeLightsOn: car.brakeLightsOn,
    reverseLightsOn: car.reverseLightsOn,
    camYaw: options.camYaw,
    camPitch: options.camPitch,
    driver,
  });
  return true;
}

/**
 * Draws an expanding deterministic sound-wave ripple around the car
 * while `car.hornTimer > 0`. Automatically freezes when paused because `hornTimer`
 * only decays in GameEngine.step() when speed > 0 (INV-SIM-01).
 */
export function drawCarHornRipple(
  g: Graphics,
  hornTimer: number,
  maxHornTimer: number,
  heading: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): void {
  g.clear();
  if (hornTimer <= 0) {
    return;
  }
  const denom = Math.max(0.15, maxHornTimer);
  const progress = 1 - Math.max(0, Math.min(1, hornTimer / denom));
  const basis = createVehicleBasis(heading, proj.yaw, proj.pitch);
  const ox = basis.alongX * 8;
  const oy = basis.alongY * 8 - 10 * proj.zScale;

  for (let i = 0; i < 3; i += 1) {
    const rp = progress * 1.55 - i * 0.25;
    if (rp <= 0 || rp >= 1) {
      continue;
    }
    const rx = 18 + rp * 58;
    const ry = rx * proj.sinPitch;
    const alpha = (1 - rp) * Math.min(1, rp * 5) * 0.76;
    g.ellipse(ox, oy, rx, ry).stroke({
      color: i === 1 ? 0x38bdf8 : 0xfef08a,
      width: Math.max(0.8, 2.3 - rp * 1.2),
      alpha,
    });
  }
}

/**
 * World-space pooled particle renderer for vehicle exhaust, off-road dust, wet spray & drift smoke.
 * Zero per-frame heap allocations; strictly pauses when snapshot.speed === 0 (INV-SIM-01).
 * Projects particles from tile-space (tx, ty, z) through the active CameraProjection.
 */
export class VehicleEffectsRenderer {
  public readonly graphics = new Graphics();
  private readonly state: VehicleEffectsState = createVehicleEffectsState();
  private hasDrawnParticles = false;
  private lastPausedKey = '';

  public update(
    snapshot: GameSnapshot,
    dtSeconds: number,
    proj: CameraProjection = DEFAULT_PROJECTION,
  ): void {
    const car = snapshot.car;
    const pos = tileToWorld(car.x, car.y, 0, proj);
    const weatherKind: WeatherKind = snapshot.weather?.kind ?? 'clear';

    stepVehicleEffects(
      this.state,
      {
        car,
        carWorldX: pos.x,
        carWorldY: pos.y,
        carFuel: snapshot.carFuel,
        carHealth: snapshot.carHealth,
        weatherKind,
        simSpeed: snapshot.speed,
        isAlive: snapshot.status === 'alive',
      },
      dtSeconds,
    );

    const particles = this.state.particles;
    let hasActive = false;
    for (let i = 0; i < particles.length; i += 1) {
      if (particles[i]!.active) {
        hasActive = true;
        break;
      }
    }

    const g = this.graphics;
    if (!hasActive) {
      if (this.hasDrawnParticles) {
        g.clear();
        this.hasDrawnParticles = false;
      }
      this.lastPausedKey = '';
      return;
    }

    // When paused/dead, particles are frozen in tile-space; only redraw if camera yaw/pitch changed
    const isFrozen = snapshot.speed === 0 || snapshot.status !== 'alive';
    if (isFrozen) {
      const pausedKey = `${Math.round(proj.yaw * 180)}|${Math.round(proj.pitch * 180)}`;
      if (this.hasDrawnParticles && pausedKey === this.lastPausedKey) {
        return;
      }
      this.lastPausedKey = pausedKey;
    } else {
      this.lastPausedKey = '';
    }

    g.clear();
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i]!;
      if (!p.active) continue;
      const lifeFrac = Math.min(1, p.age / Math.max(0.001, p.maxAge));
      const fade = (1 - lifeFrac) * p.alpha;
      if (fade <= 0.01) continue;
      const r = p.radius * (1 + lifeFrac * (p.kind === 'spray' ? 0.45 : 1.15));
      const screen = tileToWorld(p.tx, p.ty, p.z, proj);
      g.circle(screen.x, screen.y, r).fill({ color: p.color, alpha: fade });
    }
    this.hasDrawnParticles = true;
  }

  public reset(seed?: number): void {
    resetVehicleEffectsState(this.state, seed);
    this.graphics.clear();
    this.hasDrawnParticles = false;
    this.lastPausedKey = '';
  }

  public clearReferences(): void {
    resetVehicleEffectsState(this.state);
    this.hasDrawnParticles = false;
    this.lastPausedKey = '';
  }
}
