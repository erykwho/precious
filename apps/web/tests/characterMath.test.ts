import { describe, expect, it } from 'vitest';
import type { GaitState } from '@precious/core';
import {
  MAX_LOOK_OFFSET_RAD,
  type CharacterPoseInput,
  clampLookAngle,
  computeCharacterPose,
  computeCharacterPoseKey,
  projectBodyPoint,
  wrapAngle,
} from '../src/engine/characterMath';

function makeBaseInput(overrides: Partial<CharacterPoseInput> = {}): CharacterPoseInput {
  return {
    facingAngle: Math.PI / 4, // Facing directly toward camera
    lookAngle: Math.PI / 4,
    stridePhase: 0,
    bodyLean: 0,
    gait: 'idle',
    isSeated: false,
    hasUmbrella: false,
    hasShoppingBag: false,
    isDead: false,
    castShadowActive: true,
    speechMode: 'none',
    socialBobPhase: 0,
    ...overrides,
  };
}

describe('characterMath — 360° projection & kinematics', () => {
  it('projects tile-space isometric cardinals and camera cardinals accurately', () => {
    // 0 rad = SE (+x) -> screen down-right (+sx, +sy)
    const se = projectBodyPoint(10, 0, 0, 0);
    expect(se.sx).toBeGreaterThan(0);
    expect(se.sy).toBeGreaterThan(0);

    // +PI/2 = SW (+y) -> screen down-left (-sx, +sy)
    const sw = projectBodyPoint(10, 0, 0, Math.PI / 2);
    expect(sw.sx).toBeLessThan(0);
    expect(sw.sy).toBeGreaterThan(0);

    // PI = NW (-x) -> screen up-left (-sx, -sy)
    const nw = projectBodyPoint(10, 0, 0, Math.PI);
    expect(nw.sx).toBeLessThan(0);
    expect(nw.sy).toBeLessThan(0);

    // -PI/2 = NE (-y) -> screen up-right (+sx, -sy)
    const ne = projectBodyPoint(10, 0, 0, -Math.PI / 2);
    expect(ne.sx).toBeGreaterThan(0);
    expect(ne.sy).toBeLessThan(0);

    // +PI/4 = directly toward camera (front): sx ~ 0, depth > 0
    const front = projectBodyPoint(10, 0, 0, Math.PI / 4);
    expect(Math.abs(front.sx)).toBeLessThan(1e-6);
    expect(front.depth).toBeGreaterThan(0);

    // -3PI/4 = directly away from camera (back): sx ~ 0, depth < 0
    const back = projectBodyPoint(10, 0, 0, (-3 * Math.PI) / 4);
    expect(Math.abs(back.sx)).toBeLessThan(1e-6);
    expect(back.depth).toBeLessThan(0);
  });

  it('produces zero NaN/Infinity across full 360° sweep, all gaits, and malformed inputs', () => {
    const gaits: GaitState[] = ['idle', 'walk', 'jog', 'sprint', 'turn', 'seated'];
    for (let deg = 0; deg < 360; deg += 5) {
      const rad = (deg * Math.PI) / 180;
      for (const gait of gaits) {
        const pose = computeCharacterPose(
          makeBaseInput({
            facingAngle: rad,
            lookAngle: rad + 0.4,
            stridePhase: (deg / 360) * Math.PI * 2,
            bodyLean: Math.sin(rad),
            gait,
            isSeated: gait === 'seated',
            hasUmbrella: deg % 15 === 0,
            hasShoppingBag: deg % 20 === 0,
          }),
        );

        const pts = [
          pose.pelvis,
          pose.chest,
          pose.neck,
          pose.headCenter,
          pose.leftEye,
          pose.rightEye,
          pose.hairBack,
          pose.hairCrown,
          pose.hairFringe,
          pose.legLeft.origin,
          pose.legLeft.mid,
          pose.legLeft.end,
          pose.legRight.origin,
          pose.legRight.mid,
          pose.legRight.end,
          pose.armLeft.origin,
          pose.armLeft.mid,
          pose.armLeft.end,
          pose.armRight.origin,
          pose.armRight.mid,
          pose.armRight.end,
          pose.bagAnchor,
          pose.umbrellaHandle,
          pose.umbrellaTop,
        ];
        for (const p of pts) {
          expect(Number.isFinite(p.sx)).toBe(true);
          expect(Number.isFinite(p.sy)).toBe(true);
          expect(Number.isFinite(p.depth)).toBe(true);
        }
        expect(Number.isFinite(pose.torsoHalfW)).toBe(true);
        expect(pose.drawOrder.length).toBeGreaterThanOrEqual(6);
      }
    }

    // NaN / Infinity sanitization
    const sanitized = computeCharacterPose(
      makeBaseInput({
        facingAngle: Number.NaN,
        lookAngle: Number.POSITIVE_INFINITY,
        stridePhase: Number.NEGATIVE_INFINITY,
        bodyLean: Number.NaN,
        socialBobPhase: Number.NaN,
      }),
    );
    expect(Number.isFinite(sanitized.headCenter.sx)).toBe(true);
    expect(Number.isFinite(sanitized.headCenter.sy)).toBe(true);
    expect(Number.isFinite(sanitized.legLeft.end.sy)).toBe(true);
  });

  it('clamps lookAngle within ±65° of facingAngle safely across the -PI/+PI seam', () => {
    const facing = 0;
    expect(clampLookAngle(facing, Math.PI)).toBeCloseTo(MAX_LOOK_OFFSET_RAD, 5);
    expect(clampLookAngle(facing, -2.5)).toBeCloseTo(-MAX_LOOK_OFFSET_RAD, 5);
    expect(clampLookAngle(facing, 0.35)).toBeCloseTo(0.35, 5);

    // Wrap-around across -PI/+PI seam: facing = 3.1, look = -3.1 -> small positive delta (+0.083 rad)
    const seamLook = clampLookAngle(3.1, -3.1);
    const seamDelta = wrapAngle(seamLook - 3.1);
    expect(Math.abs(seamDelta)).toBeLessThan(0.15);
    expect(seamDelta).toBeGreaterThan(0);

    // Extreme opposite across seam: facing = 3.1, look = 0.0 -> clamped to +65° or -65°
    const extremeSeam = clampLookAngle(3.1, 0.0);
    const extremeDelta = Math.abs(wrapAngle(extremeSeam - 3.1));
    expect(extremeDelta).toBeCloseTo(MAX_LOOK_OFFSET_RAD, 5);
  });

  it('sorts limbs back-to-front across all 4 camera quadrants and tracks lookAngle face visibility', () => {
    // Facing East profile (-PI/4, screen-right): right side faces camera -> right arm & leg after torso
    const east = computeCharacterPose(makeBaseInput({ facingAngle: -Math.PI / 4, lookAngle: -Math.PI / 4 }));
    expect(east.drawOrder.indexOf('arm_right')).toBeGreaterThan(east.drawOrder.indexOf('torso'));
    expect(east.drawOrder.indexOf('arm_left')).toBeLessThan(east.drawOrder.indexOf('torso'));

    // Facing West profile (+3PI/4, screen-left): left side faces camera -> left arm & leg after torso
    const west = computeCharacterPose(makeBaseInput({ facingAngle: (3 * Math.PI) / 4, lookAngle: (3 * Math.PI) / 4 }));
    expect(west.drawOrder.indexOf('arm_left')).toBeGreaterThan(west.drawOrder.indexOf('torso'));
    expect(west.drawOrder.indexOf('arm_right')).toBeLessThan(west.drawOrder.indexOf('torso'));

    // Facing camera (+PI/4) vs facing away (-3PI/4)
    const front = computeCharacterPose(makeBaseInput({ facingAngle: Math.PI / 4, lookAngle: Math.PI / 4 }));
    const back = computeCharacterPose(makeBaseInput({ facingAngle: (-3 * Math.PI) / 4, lookAngle: (-3 * Math.PI) / 4 }));
    expect(front.faceFacingCam).toBeGreaterThan(0.95);
    expect(back.faceFacingCam).toBeLessThan(-0.95);

    // Independent lookAngle: body faces East (-PI/4), head looks 60° toward camera (+PI/12)
    const turnedHead = computeCharacterPose(
      makeBaseInput({ facingAngle: -Math.PI / 4, lookAngle: -Math.PI / 4 + 1.0 }),
    );
    expect(turnedHead.faceFacingCam).toBeGreaterThan(east.faceFacingCam + 0.5);
  });

  it('produces stable dirty-flag pose keys for stationary actors and detects meaningful changes', () => {
    const base = makeBaseInput();
    const k0 = computeCharacterPoseKey(base);
    // Identical input & sub-threshold micro-jitter produce identical key
    expect(computeCharacterPoseKey(makeBaseInput())).toBe(k0);
    expect(computeCharacterPoseKey(makeBaseInput({ facingAngle: Math.PI / 4 + 1e-5 }))).toBe(k0);
    // Idle collapses stridePhase to 0
    expect(computeCharacterPoseKey(makeBaseInput({ stridePhase: 2.3 }))).toBe(k0);

    // Meaningful changes produce distinct keys
    expect(computeCharacterPoseKey(makeBaseInput({ facingAngle: Math.PI / 4 + 0.25 }))).not.toBe(k0);
    expect(computeCharacterPoseKey(makeBaseInput({ lookAngle: Math.PI / 4 + 0.3 }))).not.toBe(k0);
    expect(computeCharacterPoseKey(makeBaseInput({ gait: 'walk', stridePhase: 1.5 }))).not.toBe(k0);
    expect(computeCharacterPoseKey(makeBaseInput({ bodyLean: 0.6 }))).not.toBe(k0);
    expect(computeCharacterPoseKey(makeBaseInput({ isSeated: true }))).not.toBe(k0);
    expect(computeCharacterPoseKey(makeBaseInput({ hasUmbrella: true }))).not.toBe(k0);
    expect(computeCharacterPoseKey(makeBaseInput({ hasShoppingBag: true }))).not.toBe(k0);
    expect(computeCharacterPoseKey(makeBaseInput({ isDead: true }))).not.toBe(k0);
    expect(computeCharacterPoseKey(makeBaseInput({ castShadowActive: false }))).not.toBe(k0);
    expect(computeCharacterPoseKey(makeBaseInput({ speechMode: 'talking' }))).not.toBe(k0);
  });

  it('handles seated posture drop and outdoor rain umbrellas correctly', () => {
    const standing = computeCharacterPose(makeBaseInput({ gait: 'idle', isSeated: false }));
    const seated = computeCharacterPose(makeBaseInput({ gait: 'seated', isSeated: true }));
    expect(seated.seatDrop).toBeGreaterThan(4);
    expect(seated.headCenter.sy).toBeGreaterThan(standing.headCenter.sy + 4);

    const umbrellaStanding = computeCharacterPose(makeBaseInput({ hasUmbrella: true }));
    expect(umbrellaStanding.drawOrder[umbrellaStanding.drawOrder.length - 1]).toBe('umbrella');
    expect(umbrellaStanding.umbrellaTop.sy).toBeLessThan(umbrellaStanding.headCenter.sy - 6);

    const umbrellaSeated = computeCharacterPose(makeBaseInput({ isSeated: true, hasUmbrella: true }));
    expect(umbrellaSeated.umbrellaTop.sy).toBeGreaterThan(umbrellaStanding.umbrellaTop.sy + 4);
  });

  it('maintains exact parity at default camera and rotates/tilts cleanly across 360° yaw & top-down pitch', () => {
    const defaultYaw = Math.PI / 4;
    const defaultPitch = Math.PI / 6;
    const minPitch = (18 * Math.PI) / 180;
    const maxPitch = Math.PI / 2;

    // Exact parity between omitted camera angles and explicit (DEFAULT_YAW, DEFAULT_PITCH)
    const implicitPose = computeCharacterPose(makeBaseInput({ facingAngle: 0.7, lookAngle: 0.9 }));
    const explicitPose = computeCharacterPose(
      makeBaseInput({ facingAngle: 0.7, lookAngle: 0.9, camYaw: defaultYaw, camPitch: defaultPitch }),
    );
    expect(explicitPose.headCenter.sx).toBeCloseTo(implicitPose.headCenter.sx, 9);
    expect(explicitPose.headCenter.sy).toBeCloseTo(implicitPose.headCenter.sy, 9);
    expect(explicitPose.bodyFacingCam).toBeCloseTo(implicitPose.bodyFacingCam, 9);
    expect(explicitPose.zScale).toBeCloseTo(1, 9);
    expect(explicitPose.topDownBlend).toBe(0);

    // Character facing +y (PI/2):
    // - At camYaw = 0 (camera looking from +y), bodyFacingCam === +1 (facing camera)
    // - At camYaw = PI (camera looking from -y), bodyFacingCam === -1 (facing away)
    // - At camYaw = PI/2 (camera looking from +x), bodyScreenX === -1 (screen left profile)
    // - At camYaw = 3PI/2 (camera looking from -x), bodyScreenX === +1 (screen right profile)
    const facingSouthAtYaw0 = computeCharacterPose(
      makeBaseInput({ facingAngle: Math.PI / 2, lookAngle: Math.PI / 2, camYaw: 0, camPitch: defaultPitch }),
    );
    expect(facingSouthAtYaw0.bodyFacingCam).toBeCloseTo(1, 6);

    const facingSouthAtYaw180 = computeCharacterPose(
      makeBaseInput({ facingAngle: Math.PI / 2, lookAngle: Math.PI / 2, camYaw: Math.PI, camPitch: defaultPitch }),
    );
    expect(facingSouthAtYaw180.bodyFacingCam).toBeCloseTo(-1, 6);

    const facingSouthAtYaw90 = computeCharacterPose(
      makeBaseInput({ facingAngle: Math.PI / 2, lookAngle: Math.PI / 2, camYaw: Math.PI / 2, camPitch: defaultPitch }),
    );
    expect(facingSouthAtYaw90.bodyScreenX).toBeCloseTo(-1, 6);

    const facingSouthAtYaw270 = computeCharacterPose(
      makeBaseInput({ facingAngle: Math.PI / 2, lookAngle: Math.PI / 2, camYaw: (3 * Math.PI) / 2, camPitch: defaultPitch }),
    );
    expect(facingSouthAtYaw270.bodyScreenX).toBeCloseTo(1, 6);

    // Pitch sweep including MIN_PITCH, DEFAULT_PITCH, and pure 90° top-down (MAX_PITCH)
    for (const camYaw of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
      for (const camPitch of [minPitch, defaultPitch, maxPitch]) {
        const pose = computeCharacterPose(
          makeBaseInput({
            facingAngle: 0.3,
            lookAngle: 0.5,
            gait: 'walk',
            stridePhase: 1.2,
            hasUmbrella: true,
            camYaw,
            camPitch,
          }),
        );
        expect(Number.isFinite(pose.headCenter.sx)).toBe(true);
        expect(Number.isFinite(pose.headCenter.sy)).toBe(true);
        expect(Number.isFinite(pose.torsoHalfW)).toBe(true);
        expect(pose.torsoHalfW).toBeGreaterThan(2);
      }
    }

    // Pure 90° top-down: zScale === 0, topDownBlend === 1, head sorts above torso/limbs, shoulders remain non-degenerate
    const topDown = computeCharacterPose(
      makeBaseInput({ facingAngle: 0, lookAngle: 0, camYaw: defaultYaw, camPitch: maxPitch }),
    );
    expect(topDown.zScale).toBeCloseTo(0, 9);
    expect(topDown.topDownBlend).toBeCloseTo(1, 6);
    expect(topDown.drawOrder.indexOf('head')).toBeGreaterThan(topDown.drawOrder.indexOf('torso'));
    const shoulderSpan = Math.hypot(
      topDown.armRight.origin.sx - topDown.armLeft.origin.sx,
      topDown.armRight.origin.sy - topDown.armLeft.origin.sy,
    );
    expect(shoulderSpan).toBeGreaterThan(8);

    // Pose key updates when camera yaw or pitch changes
    const kDefault = computeCharacterPoseKey(makeBaseInput({ camYaw: defaultYaw, camPitch: defaultPitch }));
    const kRotated = computeCharacterPoseKey(makeBaseInput({ camYaw: defaultYaw + 0.5, camPitch: defaultPitch }));
    const kTilted = computeCharacterPoseKey(makeBaseInput({ camYaw: defaultYaw, camPitch: maxPitch }));
    expect(kRotated).not.toBe(kDefault);
    expect(kTilted).not.toBe(kDefault);

    // Smooth pitch damping near 90° must not hit a stale cache from 85.35°
    const pitch8535 = (85.35 * Math.PI) / 180;
    const k8535 = computeCharacterPoseKey(makeBaseInput({ camYaw: defaultYaw, camPitch: pitch8535 }));
    const k90 = computeCharacterPoseKey(makeBaseInput({ camYaw: defaultYaw, camPitch: maxPitch }));
    expect(k90).not.toBe(k8535);

    // Continuous pitch sweep across [MIN_PITCH, MAX_PITCH] stays bounded (<= 32 distinct bins)
    const distinctPitchKeys = new Set<string>();
    for (let deg = 18; deg <= 90; deg += 0.5) {
      distinctPitchKeys.add(
        computeCharacterPoseKey(makeBaseInput({ camYaw: defaultYaw, camPitch: (deg * Math.PI) / 180 })),
      );
    }
    expect(distinctPitchKeys.size).toBeGreaterThanOrEqual(20);
    expect(distinctPitchKeys.size).toBeLessThanOrEqual(32);
  });
});
