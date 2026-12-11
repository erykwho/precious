import type { GaitState } from '@precious/core';
import {
  type CameraProjection,
  DEFAULT_PITCH,
  DEFAULT_PROJECTION,
  DEFAULT_YAW,
  MAX_PITCH,
  createCameraProjection,
} from './isoMath';

export const MAX_LOOK_OFFSET_RAD = (65 * Math.PI) / 180;
const TWO_PI = Math.PI * 2;

export type CharacterPartId =
  | 'leg_left'
  | 'leg_right'
  | 'arm_left'
  | 'arm_right'
  | 'torso'
  | 'head'
  | 'bag'
  | 'umbrella';

export type SpeechMode = 'none' | 'talking' | 'plaza_social';

export interface ProjectedPoint {
  sx: number;
  sy: number;
  depth: number;
}

export interface Limb2Seg {
  origin: ProjectedPoint;
  mid: ProjectedPoint;
  end: ProjectedPoint;
  depth: number;
}

export type CharacterPosture = 'standing' | 'seated' | 'lying';

export interface CharacterPoseInput {
  facingAngle: number;
  lookAngle: number;
  stridePhase: number;
  bodyLean: number;
  gait: GaitState;
  isSeated: boolean;
  posture?: CharacterPosture;
  hasUmbrella: boolean;
  hasShoppingBag: boolean;
  isDead: boolean;
  castShadowActive: boolean;
  speechMode: SpeechMode;
  socialBobPhase?: number;
  /** Active camera yaw in radians (defaults to DEFAULT_YAW = π/4) */
  camYaw?: number;
  /** Active camera pitch in radians (defaults to DEFAULT_PITCH = π/6) */
  camPitch?: number;
}

export interface CharacterPose {
  facingAngle: number;
  lookAngle: number;
  camYaw: number;
  camPitch: number;
  sinPitch: number;
  zScale: number;
  /** Smooth 0..1 blend toward top-down crown silhouette as pitch approaches 90° */
  topDownBlend: number;
  gait: GaitState;
  isSeated: boolean;
  isLying: boolean;
  isDead: boolean;
  hasUmbrella: boolean;
  hasShoppingBag: boolean;
  speechMode: SpeechMode;
  socialFloatY: number;

  /** Camera-facing dot for body: +1 facing camera, -1 facing away */
  bodyFacingCam: number;
  /** Camera-facing dot for head: +1 facing camera, -1 facing away */
  faceFacingCam: number;
  /** Screen horizontal direction of body facing: +1 screen right, -1 screen left */
  bodyScreenX: number;
  /** Screen horizontal direction of head look: +1 screen right, -1 screen left */
  headScreenX: number;
  /** Torso half-width accounting for side-profile foreshortening */
  torsoHalfW: number;
  /** Vertical drop when seated (px) */
  seatDrop: number;
  /** Stride bounce (px upward) */
  bob: number;

  // Projected anchor points
  pelvis: ProjectedPoint;
  chest: ProjectedPoint;
  neck: ProjectedPoint;
  headCenter: ProjectedPoint;
  leftEye: ProjectedPoint;
  rightEye: ProjectedPoint;
  hairBack: ProjectedPoint;
  hairCrown: ProjectedPoint;
  hairFringe: ProjectedPoint;

  // Articulated 2-segment limbs
  legLeft: Limb2Seg;
  legRight: Limb2Seg;
  armLeft: Limb2Seg;
  armRight: Limb2Seg;

  // Accessories
  bagAnchor: ProjectedPoint;
  umbrellaHandle: ProjectedPoint;
  umbrellaTop: ProjectedPoint;

  // Continuous 360° back-to-front draw order
  drawOrder: ReadonlyArray<CharacterPartId>;
}

function safeFinite(v: number, fallback = 0): number {
  return Number.isFinite(v) ? v : fallback;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Wraps any angle in radians to (-PI, PI], sanitizing NaN/Infinity to 0.
 */
export function wrapAngle(rad: number): number {
  const safe = safeFinite(rad, 0);
  let a = (safe + Math.PI) % TWO_PI;
  if (a <= 0) {
    a += TWO_PI;
  }
  return a - Math.PI;
}

/**
 * Clamps lookAngle within ±65° of facingAngle safely across the -PI/+PI seam.
 */
export function clampLookAngle(facingAngle: number, lookAngle: number): number {
  const base = wrapAngle(facingAngle);
  const delta = wrapAngle(safeFinite(lookAngle, base) - base);
  const clampedDelta = clamp(delta, -MAX_LOOK_OFFSET_RAD, MAX_LOOK_OFFSET_RAD);
  return wrapAngle(base + clampedDelta);
}

function resolveCharacterProjection(
  camYaw?: number,
  camPitch?: number,
): CameraProjection {
  if (
    (camYaw === undefined || camYaw === DEFAULT_YAW) &&
    (camPitch === undefined || camPitch === DEFAULT_PITCH)
  ) {
    return DEFAULT_PROJECTION;
  }
  return createCameraProjection(camYaw ?? DEFAULT_YAW, camPitch ?? DEFAULT_PITCH);
}

/**
 * Projects a 3D body-local point (fwd, right, up) into orthographic screen space
 * under the active camera projection (defaults to exact 2:1 isometric at yaw=45°, pitch=30°).
 * Angle convention (tile space):
 *   0      = +x (default SE -> screen down-right)
 *   +PI/2  = +y (default SW -> screen down-left)
 *   ±PI    = -x (default NW -> screen up-left)
 *   -PI/2  = -y (default NE -> screen up-right)
 * Larger `depth` means closer to camera (drawn on top).
 */
function projectBodyPointProj(
  fwd: number,
  right: number,
  up: number,
  angleRad: number,
  proj: CameraProjection,
): ProjectedPoint {
  const f = safeFinite(fwd, 0);
  const r = safeFinite(right, 0);
  const u = safeFinite(up, 0);
  const a = safeFinite(angleRad, 0);
  const cosA = Math.cos(a);
  const sinA = Math.sin(a);

  const tx = f * cosA - r * sinA;
  const ty = f * sinA + r * cosA;

  const xRot = tx * proj.cosYaw - ty * proj.sinYaw;
  const yRot = tx * proj.sinYaw + ty * proj.cosYaw;

  return {
    sx: xRot,
    sy: yRot * proj.sinPitch - u * proj.zScale,
    depth: Math.SQRT2 * yRot,
  };
}

export function projectBodyPoint(
  fwd: number,
  right: number,
  up: number,
  angleRad: number,
  camYaw: number = DEFAULT_YAW,
  camPitch: number = DEFAULT_PITCH,
): ProjectedPoint {
  const proj = resolveCharacterProjection(camYaw, camPitch);
  return projectBodyPointProj(fwd, right, up, angleRad, proj);
}

/**
 * Projects a point offset relative to a body-local origin using an independent yaw (e.g. head lookAngle).
 */
function projectHeadOffset(
  origin: ProjectedPoint,
  fwd: number,
  right: number,
  up: number,
  lookAngle: number,
  proj: CameraProjection,
): ProjectedPoint {
  const local = projectBodyPointProj(fwd, right, up, lookAngle, proj);
  return {
    sx: origin.sx + local.sx,
    sy: origin.sy + local.sy,
    depth: origin.depth + local.depth,
  };
}

/**
 * Computes full 360° articulated character pose, joints, head visibility, and back-to-front drawOrder
 * for any camera (camYaw, camPitch).
 */
export function computeCharacterPose(input: CharacterPoseInput): CharacterPose {
  const facingAngle = wrapAngle(input.facingAngle);
  const lookAngle = clampLookAngle(facingAngle, input.lookAngle);
  const proj = resolveCharacterProjection(input.camYaw, input.camPitch);
  const camYaw = proj.yaw;
  const camPitch = proj.pitch;
  const topDownBlend = clamp((camPitch - 1.05) / (MAX_PITCH - 1.05), 0, 1);

  const isLying = input.posture === 'lying';
  const isSeated = !isLying && (input.posture === 'seated' || input.isSeated || input.gait === 'seated');
  const gait: GaitState = isLying ? 'idle' : isSeated ? 'seated' : input.gait;
  const rawPhase = safeFinite(input.stridePhase, 0);
  const phase = ((rawPhase % TWO_PI) + TWO_PI) % TWO_PI;
  const bodyLean = clamp(safeFinite(input.bodyLean, 0), -1, 1);

  const projBody = (fwd: number, right: number, up: number, ang: number): ProjectedPoint =>
    projectBodyPointProj(fwd, right, up, ang, proj);

  if (isLying) {
    const cosF = Math.cos(facingAngle);
    const sinF = Math.sin(facingAngle);
    const bodyFacingCam = cosF * proj.sinYaw + sinF * proj.cosYaw;
    const bodyScreenX = cosF * proj.cosYaw - sinF * proj.sinYaw;
    const pelvis = projBody(-1.5, 0, 10.5, facingAngle);
    const chest = projBody(6.8, 0, 11.2, facingAngle);
    const neck = projBody(10.2, 0, 11.8, facingAngle);
    const headCenter = projBody(13.8, 0, 12.6, facingAngle);
    const leftEye = projectHeadOffset(headCenter, 1.5, -1.7, 1.1, facingAngle, proj);
    const rightEye = projectHeadOffset(headCenter, 1.5, 1.7, 1.1, facingAngle, proj);
    const hairBack = projectHeadOffset(headCenter, -2.5, 0, 0.2, facingAngle, proj);
    const hairCrown = projectHeadOffset(headCenter, 0, 0, 2.2, facingAngle, proj);
    const hairFringe = projectHeadOffset(headCenter, 2.0, 0, 1.8, facingAngle, proj);

    const legLeftOrigin = projBody(-1.5, -2.1, 10.5, facingAngle);
    const legLeftMid = projBody(-7.5, -2.1, 10.4, facingAngle);
    const legLeftEnd = projBody(-13.5, -2.2, 9.8, facingAngle);
    const legRightOrigin = projBody(-1.5, 2.1, 10.5, facingAngle);
    const legRightMid = projBody(-7.5, 2.1, 10.4, facingAngle);
    const legRightEnd = projBody(-13.5, 2.2, 9.8, facingAngle);

    const armLeftOrigin = projBody(6.5, -4.5, 11.2, facingAngle);
    const armLeftMid = projBody(2.0, -5.0, 10.8, facingAngle);
    const armLeftEnd = projBody(-2.2, -4.2, 10.5, facingAngle);
    const armRightOrigin = projBody(6.5, 4.5, 11.2, facingAngle);
    const armRightMid = projBody(2.0, 5.0, 10.8, facingAngle);
    const armRightEnd = projBody(-2.2, 4.2, 10.5, facingAngle);

    const legLeft: Limb2Seg = {
      origin: legLeftOrigin,
      mid: legLeftMid,
      end: legLeftEnd,
      depth: (legLeftOrigin.depth + legLeftEnd.depth) * 0.5,
    };
    const legRight: Limb2Seg = {
      origin: legRightOrigin,
      mid: legRightMid,
      end: legRightEnd,
      depth: (legRightOrigin.depth + legRightEnd.depth) * 0.5,
    };
    const armLeft: Limb2Seg = {
      origin: armLeftOrigin,
      mid: armLeftMid,
      end: armLeftEnd,
      depth: (armLeftOrigin.depth + armLeftEnd.depth) * 0.5,
    };
    const armRight: Limb2Seg = {
      origin: armRightOrigin,
      mid: armRightMid,
      end: armRightEnd,
      depth: (armRightOrigin.depth + armRightEnd.depth) * 0.5,
    };

    const drawOrder: CharacterPartId[] = [
      'leg_left',
      'leg_right',
      'torso',
      'arm_left',
      'arm_right',
      'head',
    ];

    return {
      facingAngle,
      lookAngle: facingAngle,
      camYaw,
      camPitch,
      sinPitch: proj.sinPitch,
      zScale: proj.zScale,
      topDownBlend,
      gait,
      isSeated: false,
      isLying: true,
      isDead: input.isDead,
      hasUmbrella: false,
      hasShoppingBag: false,
      speechMode: 'none',
      socialFloatY: 0,
      bodyFacingCam,
      faceFacingCam: 0.7,
      bodyScreenX,
      headScreenX: bodyScreenX,
      torsoHalfW: 4.6,
      seatDrop: 0,
      bob: 0,
      pelvis,
      chest,
      neck,
      headCenter,
      leftEye,
      rightEye,
      hairBack,
      hairCrown,
      hairFringe,
      legLeft,
      legRight,
      armLeft,
      armRight,
      bagAnchor: armLeftEnd,
      umbrellaHandle: armRightEnd,
      umbrellaTop: headCenter,
      drawOrder,
    };
  }

  let strideAmp = 0;
  let armSwingAmp = 0;
  let bobAmp = 0;

  if (!isSeated && !input.isDead) {
    switch (gait) {
      case 'walk':
        strideAmp = 1.0;
        armSwingAmp = 0.85;
        bobAmp = 1.1;
        break;
      case 'jog':
        strideAmp = 1.35;
        armSwingAmp = 1.25;
        bobAmp = 1.75;
        break;
      case 'sprint':
        strideAmp = 1.65;
        armSwingAmp = 1.55;
        bobAmp = 2.25;
        break;
      case 'turn':
        strideAmp = 0.25;
        armSwingAmp = 0.2;
        bobAmp = 0.3;
        break;
      case 'idle':
      case 'seated':
      default:
        break;
    }
  }

  const sinP = Math.sin(phase);
  const cosP = Math.cos(phase);
  const bob = strideAmp > 0 ? Math.abs(sinP) * bobAmp : 0;
  const seatDrop = isSeated ? 5.6 : 0;
  const deadSlump = input.isDead ? 2.4 : 0;
  const leanFwd = isSeated ? 0.6 : bodyLean * 3.6 + (input.isDead ? 1.8 : 0);

  const cosF = Math.cos(facingAngle);
  const sinF = Math.sin(facingAngle);
  const cosL = Math.cos(lookAngle);
  const sinL = Math.sin(lookAngle);

  const bodyFacingCam = cosF * proj.sinYaw + sinF * proj.cosYaw;
  const faceFacingCam = cosL * proj.sinYaw + sinL * proj.cosYaw;
  const bodyScreenX = cosF * proj.cosYaw - sinF * proj.sinYaw;
  const headScreenX = cosL * proj.cosYaw - sinL * proj.sinYaw;

  // Torso narrows slightly in side profile (|bodyScreenX| near 1)
  const torsoHalfW = 5.5 - 1.35 * Math.abs(bodyScreenX);

  const basePelvisZ = 15.0 - seatDrop - deadSlump * 0.4 + bob;
  const baseChestZ = 25.5 - seatDrop - deadSlump * 0.8 + bob;
  const baseNeckZ = 29.8 - seatDrop - deadSlump + bob;
  const baseHeadZ = 34.4 - seatDrop - deadSlump + bob;

  const pelvis = projBody(leanFwd * 0.2, 0, basePelvisZ, facingAngle);
  const chest = projBody(leanFwd * 0.72, 0, baseChestZ, facingAngle);
  const neck = projBody(leanFwd * 0.92, 0, baseNeckZ, facingAngle);
  const headCenter = projBody(leanFwd, 0, baseHeadZ, facingAngle);

  // Head facial & hair features projected with independent lookAngle
  const leftEye = projectHeadOffset(headCenter, 4.4, -1.65, 0.35, lookAngle, proj);
  const rightEye = projectHeadOffset(headCenter, 4.4, 1.65, 0.35, lookAngle, proj);
  const hairBack = projectHeadOffset(headCenter, -2.1, 0, 1.4, lookAngle, proj);
  const hairCrown = projectHeadOffset(headCenter, -0.4, 0, 3.6, lookAngle, proj);
  const hairFringe = projectHeadOffset(headCenter, 2.7, 0, 2.8, lookAngle, proj);

  // Legs (2-segment: hip -> knee -> ankle/shoe)
  const buildLeg = (sideSign: -1 | 1, legSin: number, legCos: number): Limb2Seg => {
    const hipR = sideSign * 2.55;
    if (isSeated) {
      const origin = projBody(0.5, hipR, 15.0 - seatDrop, facingAngle);
      const mid = projBody(5.2, hipR * 1.08, 8.6, facingAngle);
      const end = projBody(6.6, hipR * 1.06, 0.9, facingAngle);
      const depth = (origin.depth + mid.depth + end.depth) / 3;
      return { origin, mid, end, depth };
    }

    const footLift = strideAmp > 0 ? Math.max(0, legCos) * 2.3 * Math.min(1.2, strideAmp) : 0;
    const strideF = legSin * 4.6 * strideAmp;
    const kneeFwd = strideF * 0.62 + (strideAmp > 0 ? Math.max(0, legCos) * 2.2 * strideAmp : 0.4);

    const origin = projBody(leanFwd * 0.15, hipR, basePelvisZ, facingAngle);
    const mid = projBody(kneeFwd, hipR, 8.2 + footLift * 0.65 + bob * 0.5, facingAngle);
    const end = projBody(strideF, hipR, 1.1 + footLift, facingAngle);
    const depth = (origin.depth + mid.depth + end.depth) / 3;
    return { origin, mid, end, depth };
  };

  // Left leg swings on +sinP, right leg opposite (-sinP)
  const legLeft = buildLeg(-1, sinP, cosP);
  const legRight = buildLeg(1, -sinP, -cosP);

  // Arms (2-segment: shoulder -> elbow -> hand)
  const buildArm = (sideSign: -1 | 1, armSin: number): Limb2Seg => {
    const shoulderR = sideSign * 5.0;
    const origin = projBody(leanFwd * 0.85, shoulderR, baseChestZ + 2.4, facingAngle);

    // Right arm holds umbrella when active
    if (sideSign === 1 && input.hasUmbrella) {
      const mid = projBody(leanFwd * 0.6 + 1.8, shoulderR + 0.6, baseChestZ - 3.6, facingAngle);
      const end = projBody(leanFwd * 0.5 + 3.4, shoulderR - 0.5, baseChestZ - 0.8, facingAngle);
      const depth = (origin.depth + mid.depth + end.depth) / 3;
      return { origin, mid, end, depth };
    }

    // Left arm carries shopping bag when visiting_shop and standing
    if (sideSign === -1 && input.hasShoppingBag && !isSeated) {
      const mid = projBody(leanFwd * 0.4 + 0.8, shoulderR - 0.5, baseChestZ - 5.2, facingAngle);
      const end = projBody(leanFwd * 0.3 + 1.5, shoulderR - 0.8, baseChestZ - 10.6, facingAngle);
      const depth = (origin.depth + mid.depth + end.depth) / 3;
      return { origin, mid, end, depth };
    }

    if (isSeated) {
      const mid = projBody(1.8, shoulderR * 1.02, baseChestZ - 4.4, facingAngle);
      const end = projBody(4.2, shoulderR * 0.72, baseChestZ - 8.2, facingAngle);
      const depth = (origin.depth + mid.depth + end.depth) / 3;
      return { origin, mid, end, depth };
    }

    const swingF = armSin * 4.4 * armSwingAmp;
    const elbowBend = Math.max(0, armSin) * 1.2 * armSwingAmp + 0.6;
    const mid = projBody(
      leanFwd * 0.5 + swingF * 0.52,
      shoulderR + sideSign * 0.35,
      baseChestZ - 4.2 + Math.abs(armSin) * 0.6 * armSwingAmp,
      facingAngle,
    );
    const end = projBody(
      leanFwd * 0.4 + swingF + elbowBend * 0.4,
      shoulderR + sideSign * 0.2,
      baseChestZ - 10.2 + Math.max(0, armSin) * 1.8 * armSwingAmp,
      facingAngle,
    );
    const depth = (origin.depth + mid.depth + end.depth) / 3;
    return { origin, mid, end, depth };
  };

  // Arms counter-swing opposite legs
  const armLeft = buildArm(-1, -sinP);
  const armRight = buildArm(1, sinP);

  // Accessories
  const bagAnchor = projBody(
    leanFwd * 0.3 + 1.5,
    -5.8,
    baseChestZ - 11.2,
    facingAngle,
  );
  const umbrellaHandle = armRight.end;
  const umbrellaTop = projBody(
    leanFwd * 0.4 + 1.2,
    1.2,
    46.5 - seatDrop + bob,
    facingAngle,
  );

  // Continuous 360° part depth sorting
  const torsoDepth = (pelvis.depth + chest.depth) * 0.5;
  // In high-pitch / top-down views, head & shoulders sit cleanly above legs/arms
  const topDownHeadBoost = topDownBlend * 40;
  const topDownTorsoBoost = topDownBlend * 15;
  const sortable: Array<{ id: CharacterPartId; depth: number; tie: number }> = [
    { id: 'leg_left', depth: legLeft.depth - 0.15, tie: 1 },
    { id: 'leg_right', depth: legRight.depth - 0.15, tie: 2 },
    { id: 'arm_left', depth: armLeft.depth + topDownTorsoBoost * 0.5, tie: 3 },
    { id: 'arm_right', depth: armRight.depth + topDownTorsoBoost * 0.5, tie: 4 },
    { id: 'torso', depth: torsoDepth + topDownTorsoBoost, tie: 5 },
    { id: 'head', depth: Math.max(torsoDepth + 0.35, headCenter.depth) + topDownHeadBoost, tie: 6 },
  ];

  if (input.hasShoppingBag && !isSeated) {
    sortable.push({ id: 'bag', depth: armLeft.depth + 0.25 + topDownTorsoBoost * 0.5, tie: 7 });
  }
  if (input.hasUmbrella) {
    sortable.push({ id: 'umbrella', depth: 1000, tie: 8 });
  }

  sortable.sort((a, b) => (a.depth !== b.depth ? a.depth - b.depth : a.tie - b.tie));
  const drawOrder = sortable.map((item) => item.id);

  const socialPhase = safeFinite(input.socialBobPhase ?? 0, 0);
  const socialFloatY = input.speechMode === 'plaza_social' ? Math.sin(socialPhase) * 1.2 : 0;

  return {
    facingAngle,
    lookAngle,
    camYaw,
    camPitch,
    sinPitch: proj.sinPitch,
    zScale: proj.zScale,
    topDownBlend,
    gait,
    isSeated,
    isLying: false,
    isDead: input.isDead,
    hasUmbrella: input.hasUmbrella,
    hasShoppingBag: input.hasShoppingBag && !isSeated,
    speechMode: input.speechMode,
    socialFloatY,
    bodyFacingCam,
    faceFacingCam,
    bodyScreenX,
    headScreenX,
    torsoHalfW,
    seatDrop,
    bob,
    pelvis,
    chest,
    neck,
    headCenter,
    leftEye,
    rightEye,
    hairBack,
    hairCrown,
    hairFringe,
    legLeft,
    legRight,
    armLeft,
    armRight,
    bagAnchor,
    umbrellaHandle,
    umbrellaTop,
    drawOrder,
  };
}

/**
 * Quantizes continuous character inputs (including camera yaw & pitch) into a compact string key
 * so stationary actors incur zero per-frame Graphics.clear() redraws while camera orbits refresh immediately.
 * - Facing / Look / CamYaw: 5° bins (72 bins across 360°)
 * - CamPitch: ~3° bins (24 bins across [MIN_PITCH, MAX_PITCH])
 * - Stride: 16 bins (collapsed to 0 when idle or seated)
 * - Lean: 11 bins ([-5..+5])
 */
export function computeCharacterPoseKey(input: CharacterPoseInput): string {
  const facing = wrapAngle(input.facingAngle);
  const look = clampLookAngle(facing, input.lookAngle);
  const proj = resolveCharacterProjection(input.camYaw, input.camPitch);
  const isLying = input.posture === 'lying';
  const isSeated = !isLying && (input.posture === 'seated' || input.isSeated || input.gait === 'seated');
  const gait: GaitState = isLying ? 'idle' : isSeated ? 'seated' : input.gait;

  // 72 bins (5 degrees per bin), normalized to [0..71]
  const facingBin = ((Math.round((facing + Math.PI) * (36 / Math.PI)) % 72) + 72) % 72;
  const lookBin = ((Math.round((look + Math.PI) * (36 / Math.PI)) % 72) + 72) % 72;
  const camYawBin = ((Math.round(proj.yaw * (36 / Math.PI)) % 72) + 72) % 72;
  const camPitchBin = Math.round(proj.pitch * (60 / Math.PI));

  const rawPhase = safeFinite(input.stridePhase, 0);
  const wrappedPhase = ((rawPhase % TWO_PI) + TWO_PI) % TWO_PI;
  const strideBin =
    gait === 'idle' || isSeated || isLying || input.isDead
      ? 0
      : Math.round((wrappedPhase / TWO_PI) * 16) & 15;

  const leanBin = Math.round(clamp(safeFinite(input.bodyLean, 0), -1, 1) * 5);

  const flags =
    (isSeated ? 1 : 0) |
    (input.hasUmbrella && !isLying ? 2 : 0) |
    (input.hasShoppingBag && !isSeated && !isLying ? 4 : 0) |
    (input.isDead ? 8 : 0) |
    (input.castShadowActive ? 16 : 0) |
    (isLying ? 32 : 0);

  const socialBin =
    input.speechMode === 'plaza_social' && !isLying
      ? Math.round((((safeFinite(input.socialBobPhase ?? 0, 0) % TWO_PI) + TWO_PI) % TWO_PI / TWO_PI) * 8) & 7
      : 0;

  return `${facingBin}|${lookBin}|${camYawBin}|${camPitchBin}|${strideBin}|${leanBin}|${gait}|${flags}|${input.speechMode}|${socialBin}`;
}
