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
export const THIGH_LEN = 7.6;
export const SHIN_LEN = 7.4;
export const UPPER_ARM_LEN = 6.4;
export const FOREARM_LEN = 6.0;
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

export interface FootPose {
  heel: ProjectedPoint;
  toe: ProjectedPoint;
  groundShadow: ProjectedPoint;
  lift: number;
  pitch: number;
}

export interface Limb2Seg {
  origin: ProjectedPoint;
  mid: ProjectedPoint;
  end: ProjectedPoint;
  depth: number;
  foot?: FootPose;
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
  /** Optional continuous ground speed in tiles/s for smooth gait blending */
  speed?: number;
  /** Optional body yaw rate in rad/s for turn-in-place stepping */
  angularVelocity?: number;
  /** Optional continuous normalized stride amplitude [0, 1] from core locomotion */
  strideAmplitude?: number;
  /** Optional centripetal lateral banking lean [-1, 1] on turns */
  lateralLean?: number;
  /** Optional deterministic idle breathing phase (radians, driven by simEffectTime) */
  idleBreathPhase?: number;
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

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function canonicalSpeedForGait(gait: GaitState): number {
  switch (gait) {
    case 'walk':
      return 2.2;
    case 'jog':
      return 3.8;
    case 'sprint':
      return 5.8;
    case 'turn':
      return 0.35;
    case 'idle':
    case 'seated':
    default:
      return 0;
  }
}

function resolveMotionBlends(
  input: CharacterPoseInput,
  gait: GaitState,
  isSeated: boolean,
  isLying: boolean,
): {
  effSpeed: number;
  moveBlend: number;
  runBlend: number;
  sprintBlend: number;
  stanceFrac: number;
} {
  if (isSeated || isLying || input.isDead) {
    return { effSpeed: 0, moveBlend: 0, runBlend: 0, sprintBlend: 0, stanceFrac: 0.6 };
  }

  const effSpeed =
    input.speed !== undefined
      ? Math.max(0, safeFinite(input.speed, 0))
      : canonicalSpeedForGait(gait);
  const angVel = Math.abs(safeFinite(input.angularVelocity ?? 0, 0));

  let moveBlend: number;
  if (input.strideAmplitude !== undefined && Number.isFinite(input.strideAmplitude)) {
    moveBlend = clamp(input.strideAmplitude, 0, 1);
  } else {
    const speedMove = smoothstep(0.04, 0.55, effSpeed);
    const turnMove =
      gait === 'turn' ? Math.max(0.25, smoothstep(0.05, 0.4, angVel * 0.25)) : 0;
    moveBlend = Math.max(speedMove, turnMove);
  }

  const runBlend = smoothstep(2.4, 4.2, effSpeed);
  const sprintBlend = smoothstep(4.2, 5.8, effSpeed);
  const stanceFrac = lerp(0.6, 0.36, runBlend);

  return { effSpeed, moveBlend, runBlend, sprintBlend, stanceFrac };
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

  const { moveBlend, runBlend, sprintBlend, stanceFrac } = resolveMotionBlends(
    input,
    gait,
    isSeated,
    false,
  );

  // Biomechanical CoM vertical bob:
  // - Walk (inverted pendulum): LOWEST at heel-strike (0, PI), HIGHEST at mid-stance (PI/2, 3PI/2)
  // - Jog/Sprint (spring-mass): lowest at mid-stance shock absorption, highest in flight
  const walkBob = -Math.cos(2 * phase) * 1.15 * moveBlend;
  const runBob = Math.cos(2 * phase - 0.4) * lerp(1.5, 2.0, sprintBlend) * moveBlend;
  const bob = lerp(walkBob, runBob, runBlend);

  // Subtle dynamic crouch during locomotion so rigid 2-bone legs reach cleanly without hyperextension
  // (strictly 0 when moveBlend === 0, preserving exact idle height for RND-14)
  const crouchDrop = moveBlend * lerp(0.85, 1.8, runBlend);

  // Deterministic idle breathing (strictly 0 when idleBreathPhase is omitted, preserving RND-14)
  const breathZ =
    input.idleBreathPhase !== undefined && !input.isDead
      ? Math.sin(safeFinite(input.idleBreathPhase, 0)) * 0.32 * (1 - moveBlend)
      : 0;

  // Lateral weight sway toward stance leg + centripetal turn banking
  const pelvisSway = -Math.sin(phase) * 0.72 * moveBlend * (1 - 0.45 * runBlend);
  const lateralLean =
    isSeated || input.isDead ? 0 : clamp(safeFinite(input.lateralLean ?? 0, 0), -1, 1);
  const latBank = lateralLean * 2.4;

  // Pelvic & shoulder counter-rotation (yaw twist)
  const pelvisTwist = Math.cos(phase) * lerp(0.14, 0.22, runBlend) * moveBlend;
  const shoulderTwist = -Math.cos(phase) * lerp(0.18, 0.28, runBlend) * moveBlend;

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

  const basePelvisZ = 15.0 - seatDrop - deadSlump * 0.4 - crouchDrop + bob;
  const baseChestZ = 25.5 - seatDrop - deadSlump * 0.8 - crouchDrop + bob + breathZ;
  const baseNeckZ = 29.8 - seatDrop - deadSlump - crouchDrop + bob + breathZ;
  const baseHeadZ = 34.4 - seatDrop - deadSlump - crouchDrop + bob + breathZ;

  const pelvis = projBody(leanFwd * 0.2, pelvisSway + latBank * 0.15, basePelvisZ, facingAngle);
  const chest = projBody(leanFwd * 0.72, pelvisSway * 0.4 + latBank * 0.7, baseChestZ, facingAngle);
  const neck = projBody(leanFwd * 0.92, pelvisSway * 0.2 + latBank * 0.9, baseNeckZ, facingAngle);
  const headCenter = projBody(leanFwd, latBank, baseHeadZ, facingAngle);

  // Head facial & hair features projected with independent lookAngle
  const leftEye = projectHeadOffset(headCenter, 4.4, -1.65, 0.35, lookAngle, proj);
  const rightEye = projectHeadOffset(headCenter, 4.4, 1.65, 0.35, lookAngle, proj);
  const hairBack = projectHeadOffset(headCenter, -2.1, 0, 1.4, lookAngle, proj);
  const hairCrown = projectHeadOffset(headCenter, -0.4, 0, 3.6, lookAngle, proj);
  const hairFringe = projectHeadOffset(headCenter, 2.7, 0, 2.8, lookAngle, proj);

  // Co-calibrated stride reach matching packages/core computeStrideLengthTiles
  const halfStride = lerp(lerp(8.0, 10.2, runBlend), 11.2, sprintBlend) * moveBlend;
  const maxLegReach = THIGH_LEN + SHIN_LEN - 0.05;

  // Asymmetric 60/40 stance-swing foot trajectory + rigid 2-bone analytic sagittal leg IK
  const buildLeg = (sideSign: -1 | 1, cycleU: number): Limb2Seg => {
    const hipR = sideSign * 2.55 + pelvisSway + latBank * 0.15;
    if (isSeated) {
      const origin = projBody(0.5, sideSign * 2.55, 15.0 - seatDrop, facingAngle);
      const mid = projBody(5.2, sideSign * 2.55 * 1.08, 8.6, facingAngle);
      const end = projBody(6.6, sideSign * 2.55 * 1.06, 0.9, facingAngle);
      const heel = projBody(5.4, sideSign * 2.55 * 1.06, 0.3, facingAngle);
      const toe = projBody(9.3, sideSign * 2.55 * 1.06, 0.3, facingAngle);
      const groundShadow = projBody(7.2, sideSign * 2.55 * 1.06, 0.1, facingAngle);
      const depth = (origin.depth + mid.depth + end.depth) / 3;
      return {
        origin,
        mid,
        end,
        depth,
        foot: { heel, toe, groundShadow, lift: 0, pitch: 0 },
      };
    }

    const hipFwd = leanFwd * 0.15 - sideSign * 2.55 * Math.sin(pelvisTwist);
    const hipTiltZ = -sideSign * Math.sin(phase) * 0.42 * moveBlend;
    const hipZ = basePelvisZ + hipTiltZ;

    let footFwd = 0;
    let ankleZ = 1.0;
    let footLift = 0;
    let footPitch = 0;

    if (moveBlend > 1e-4) {
      if (cycleU < stanceFrac) {
        // Stance phase: strictly linear ground sweep from +halfStride to -halfStride
        const t = cycleU / stanceFrac;
        footFwd = lerp(halfStride, -halfStride, t);
        const heelRise = t > 0.8 ? Math.pow((t - 0.8) / 0.2, 2) * 1.5 * moveBlend : 0;
        ankleZ = 1.0 + heelRise;
        footLift = heelRise;
        footPitch =
          (t < 0.14
            ? lerp(0.36, 0, t / 0.14)
            : t > 0.76
              ? lerp(0, -0.48, (t - 0.76) / 0.24)
              : 0) * moveBlend;
      } else {
        // Swing phase: smooth forward recovery with toe clearance (C0-continuous from toe-off heelRise)
        const s = (cycleU - stanceFrac) / Math.max(1e-4, 1 - stanceFrac);
        const swingEase = 0.5 - 0.5 * Math.cos(Math.PI * s);
        footFwd = lerp(-halfStride, halfStride, swingEase);
        const toeOffLift = 1.5 * moveBlend;
        const liftPeak = lerp(3.4, 6.2, runBlend) * moveBlend;
        const sinArc = Math.sin(Math.PI * s);
        footLift = lerp(toeOffLift, 0, s) * (1 - sinArc) + Math.pow(sinArc, 0.85) * liftPeak;
        ankleZ = 1.0 + footLift;
        footPitch =
          (s < 0.35
            ? lerp(-0.48, 0.05, s / 0.35)
            : lerp(0.05, 0.36, (s - 0.35) / 0.65)) * moveBlend;
      }
    }

    // Clamp ankle target strictly inside reachable 2-bone leg radius so bones NEVER stretch
    const rawDx = footFwd - hipFwd;
    const rawDz = ankleZ - hipZ;
    const rawDist = Math.hypot(rawDx, rawDz);
    let effFootFwd = footFwd;
    let effAnkleZ = ankleZ;

    if (rawDist > maxLegReach && rawDist > 1e-6) {
      const sReach = maxLegReach / rawDist;
      effFootFwd = hipFwd + rawDx * sReach;
      effAnkleZ = hipZ + rawDz * sReach;
    }

    const dx = effFootFwd - hipFwd;
    const dz = effAnkleZ - hipZ;
    const safeDist = Math.max(0.5, Math.hypot(dx, dz));
    const cosAlpha = clamp(
      (THIGH_LEN * THIGH_LEN + safeDist * safeDist - SHIN_LEN * SHIN_LEN) /
        (2 * THIGH_LEN * safeDist),
      -1,
      1,
    );
    const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));
    const ux = dx / safeDist;
    const uz = dz / safeDist;
    // (-uz, ux) always points +fwd when ankle is below hip (uz < 0) -> knee NEVER bends backward
    const kneeFwd = hipFwd + ux * (THIGH_LEN * cosAlpha) + -uz * (THIGH_LEN * sinAlpha);
    const kneeZ = hipZ + uz * (THIGH_LEN * cosAlpha) + ux * (THIGH_LEN * sinAlpha);

    const origin = projBody(hipFwd, hipR, hipZ, facingAngle);
    const mid = projBody(kneeFwd, hipR, kneeZ, facingAngle);
    const end = projBody(effFootFwd, hipR, effAnkleZ, facingAngle);

    // 3D-projected foot geometry (heel-strike dorsiflexion -> flat-foot -> toe-off plantarflexion)
    const cosPitch = Math.cos(footPitch);
    const sinPitchFoot = Math.sin(footPitch);
    const heelFwd = effFootFwd - cosPitch * 1.4;
    const heelZ = Math.max(0.2, effAnkleZ - 0.7 - sinPitchFoot * 1.1);
    const toeFwd = effFootFwd + cosPitch * 3.1;
    const toeZ = Math.max(0.2, effAnkleZ - 0.7 + sinPitchFoot * 2.4);

    const foot: FootPose = {
      heel: projBody(heelFwd, hipR, heelZ, facingAngle),
      toe: projBody(toeFwd, hipR, toeZ, facingAngle),
      groundShadow: projBody(effFootFwd + 0.6, hipR, 0.1, facingAngle),
      lift: Math.max(footLift, effAnkleZ - 1.0),
      pitch: footPitch,
    };

    const depth = (origin.depth + mid.depth + end.depth) / 3;
    return { origin, mid, end, depth, foot };
  };

  // Cycle phase u in [0, 1): u = 0 is heel-strike, u = 0.25 is mid-stance
  const uLeft = phase / TWO_PI;
  const uRight = (uLeft + 0.5) % 1;
  const legLeft = buildLeg(-1, uLeft);
  const legRight = buildLeg(1, uRight);

  // Arms (rigid 2-bone FK with contralateral phase lag & bent-arm jog/sprint mechanics)
  const buildArm = (sideSign: -1 | 1): Limb2Seg => {
    const shoulderR = sideSign * 5.0 + pelvisSway * 0.35 + latBank * 0.7;
    const shoulderFwd = leanFwd * 0.85 - sideSign * 5.0 * Math.sin(shoulderTwist);
    const shoulderZ = baseChestZ + 2.4;
    const origin = projBody(shoulderFwd, shoulderR, shoulderZ, facingAngle);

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
      const mid = projBody(1.8, sideSign * 5.0 * 1.02, baseChestZ - 4.4, facingAngle);
      const end = projBody(4.2, sideSign * 5.0 * 0.72, baseChestZ - 8.2, facingAngle);
      const depth = (origin.depth + mid.depth + end.depth) / 3;
      return { origin, mid, end, depth };
    }

    // Contralateral swing: right arm (+1) swings forward at left heel-strike (phase ≈ 0) with 0.18 rad lag
    const armSwing =
      sideSign * Math.cos(phase - 0.18) * lerp(0.42, 0.95, runBlend) * moveBlend;
    const walkFlex =
      lerp(0.2, 0.58, clamp(armSwing * 1.2 + 0.5, 0, 1)) * moveBlend + 0.12 * (1 - moveBlend);
    const runFlex = lerp(1.38, 1.72, clamp(armSwing + 0.5, 0, 1));
    const elbowFlex = lerp(walkFlex, runFlex, runBlend);

    const elbowFwd = shoulderFwd + Math.sin(armSwing) * UPPER_ARM_LEN;
    const elbowZ = shoulderZ - Math.cos(armSwing) * UPPER_ARM_LEN;
    const elbowR = shoulderR + sideSign * (0.3 + 0.25 * runBlend);

    const forearmAngle = armSwing + elbowFlex;
    const handFwd = elbowFwd + Math.sin(forearmAngle) * FOREARM_LEN;
    const handZ = elbowZ - Math.cos(forearmAngle) * FOREARM_LEN;
    const handR =
      elbowR - sideSign * (0.15 + Math.max(0, armSwing) * 0.9 * (0.4 + 0.6 * runBlend));

    const mid = projBody(elbowFwd, elbowR, elbowZ, facingAngle);
    const end = projBody(handFwd, handR, handZ, facingAngle);
    const depth = (origin.depth + mid.depth + end.depth) / 3;
    return { origin, mid, end, depth };
  };

  const armLeft = buildArm(-1);
  const armRight = buildArm(1);

  // Accessories
  const bagAnchor = projBody(
    leanFwd * 0.3 + 1.5,
    -5.8 + pelvisSway * 0.35 + latBank * 0.7,
    baseChestZ - 11.2,
    facingAngle,
  );
  const umbrellaHandle = armRight.end;
  const umbrellaTop = projBody(
    leanFwd * 0.4 + 1.2,
    1.2 + latBank * 0.8,
    46.5 - seatDrop - crouchDrop + bob + breathZ,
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
 * so stationary actors incur zero per-frame Graphics.clear() redraws while moving actors animate smoothly.
 * - Facing / Look: 2.5° bins (144 bins across 360°)
 * - CamYaw: 5° bins (72 bins across 360°)
 * - CamPitch: ~3° bins (24 bins across [MIN_PITCH, MAX_PITCH])
 * - Stride: 48 bins (7.5°/bin, collapsed to 0 when stationary/idle/seated/lying/dead)
 * - Speed / StrideAmp / Lean / LateralLean / Breath: compact quantized bins
 */
export function computeCharacterPoseKey(input: CharacterPoseInput): string {
  const facing = wrapAngle(input.facingAngle);
  const look = clampLookAngle(facing, input.lookAngle);
  const proj = resolveCharacterProjection(input.camYaw, input.camPitch);
  const isLying = input.posture === 'lying';
  const isSeated = !isLying && (input.posture === 'seated' || input.isSeated || input.gait === 'seated');
  const gait: GaitState = isLying ? 'idle' : isSeated ? 'seated' : input.gait;

  const { effSpeed, moveBlend } = resolveMotionBlends(input, gait, isSeated, isLying);

  // 144 bins (2.5 degrees per bin) for smooth character turning
  const facingBin = ((Math.round((facing + Math.PI) * (72 / Math.PI)) % 144) + 144) % 144;
  const lookBin = ((Math.round((look + Math.PI) * (72 / Math.PI)) % 144) + 144) % 144;
  // 72 bins (5 degrees per bin) for camera yaw, ~3 degrees per bin for camera pitch
  const camYawBin = ((Math.round(proj.yaw * (36 / Math.PI)) % 72) + 72) % 72;
  const camPitchBin = Math.round(proj.pitch * (60 / Math.PI));

  const rawPhase = safeFinite(input.stridePhase, 0);
  const wrappedPhase = ((rawPhase % TWO_PI) + TWO_PI) % TWO_PI;
  const isStationary =
    (gait === 'idle' && moveBlend < 0.02) || isSeated || isLying || input.isDead;
  const strideBin = isStationary
    ? 0
    : ((Math.round((wrappedPhase / TWO_PI) * 48) % 48) + 48) % 48;

  const speedBin = isStationary ? 0 : Math.round(clamp(effSpeed / 6.0, 0, 1) * 12);
  const ampBin = isStationary ? 0 : Math.round(moveBlend * 12);
  const leanBin = Math.round(clamp(safeFinite(input.bodyLean, 0), -1, 1) * 5);
  const latLeanBin =
    isSeated || isLying || input.isDead
      ? 0
      : Math.round(clamp(safeFinite(input.lateralLean ?? 0, 0), -1, 1) * 4);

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

  const breathBin =
    input.idleBreathPhase !== undefined && !isLying && !input.isDead && moveBlend < 0.05
      ? Math.round((((safeFinite(input.idleBreathPhase, 0) % TWO_PI) + TWO_PI) % TWO_PI / TWO_PI) * 8) & 7
      : 0;

  return `${facingBin}|${lookBin}|${camYawBin}|${camPitchBin}|${strideBin}|${speedBin}|${ampBin}|${leanBin}|${latLeanBin}|${gait}|${flags}|${input.speechMode}|${socialBin}|${breathBin}`;
}
