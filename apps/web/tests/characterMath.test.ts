import { describe, expect, it } from 'vitest';
import type { GaitState } from '@precious/core';
import {
  HEAD_RADIUS_Y,
  MAX_LOOK_OFFSET_RAD,
  SHIN_LEN,
  THIGH_LEN,
  TOTAL_STAND_HEIGHT,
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

  it('uses inverted-pendulum CoM vertical bob in walk (highest at mid-stance, lowest at heel-strike)', () => {
    const heelStrike0 = computeCharacterPose(
      makeBaseInput({ gait: 'walk', speed: 2.0, stridePhase: 0 }),
    );
    const midStance1 = computeCharacterPose(
      makeBaseInput({ gait: 'walk', speed: 2.0, stridePhase: Math.PI / 2 }),
    );
    const heelStrikePi = computeCharacterPose(
      makeBaseInput({ gait: 'walk', speed: 2.0, stridePhase: Math.PI }),
    );
    const midStance2 = computeCharacterPose(
      makeBaseInput({ gait: 'walk', speed: 2.0, stridePhase: (3 * Math.PI) / 2 }),
    );

    // Smaller screen sy = higher in world space
    expect(midStance1.pelvis.sy).toBeLessThan(heelStrike0.pelvis.sy - 1.5);
    expect(midStance2.pelvis.sy).toBeLessThan(heelStrikePi.pelvis.sy - 1.5);
    expect(midStance1.bob).toBeGreaterThan(heelStrike0.bob + 1.5);
  });

  it('produces 60/40 stance-swing double-support and strictly linear stance foot sweep', () => {
    // Just after left heel-strike (uL ~ 0.01, uR ~ 0.51 < 0.60): BOTH feet are grounded!
    const doubleSupport = computeCharacterPose(
      makeBaseInput({ gait: 'walk', speed: 2.0, stridePhase: 0.05 }),
    );
    expect(doubleSupport.legLeft.foot).toBeDefined();
    expect(doubleSupport.legRight.foot).toBeDefined();
    expect(doubleSupport.legLeft.foot!.lift).toBeLessThanOrEqual(0.25);
    expect(doubleSupport.legRight.foot!.lift).toBeLessThanOrEqual(0.25);

    // Pure side profile (facingAngle = -PI/4 -> bodyScreenX = +1, so sx = forward coordinate)
    const sampleFwd = (u: number): number => {
      const pose = computeCharacterPose(
        makeBaseInput({
          facingAngle: -Math.PI / 4,
          lookAngle: -Math.PI / 4,
          gait: 'walk',
          speed: 2.0,
          stridePhase: u * Math.PI * 2,
        }),
      );
      return pose.legLeft.end.sx;
    };

    const f1 = sampleFwd(0.1);
    const f2 = sampleFwd(0.2);
    const f3 = sampleFwd(0.3);
    const f4 = sampleFwd(0.4);
    const f5 = sampleFwd(0.5);
    const d12 = f2 - f1;
    const d23 = f3 - f2;
    const d34 = f4 - f3;
    const d45 = f5 - f4;

    expect(d12).toBeLessThan(-1.5); // moving backward relative to pelvis during stance
    expect(d23).toBeCloseTo(d12, 3);
    expect(d34).toBeCloseTo(d12, 3);
    expect(d45).toBeCloseTo(d12, 3);
  });

  it('preserves rigid 2-bone leg lengths and never hyperextends knees backward across all gaits', () => {
    // Pure side profile: facingAngle = -PI/4, camYaw = PI/4, camPitch = PI/6 (zScale = 1)
    // In this view, screen (+sx, -sy) maps 1:1 to sagittal (fwd, up) for constant right-offset!
    const gaits: Array<{ gait: GaitState; speed: number }> = [
      { gait: 'walk', speed: 2.0 },
      { gait: 'jog', speed: 3.8 },
      { gait: 'sprint', speed: 5.8 },
    ];

    for (const { gait, speed } of gaits) {
      for (let i = 0; i < 48; i += 1) {
        const phase = (i / 48) * Math.PI * 2;
        const pose = computeCharacterPose(
          makeBaseInput({
            facingAngle: -Math.PI / 4,
            lookAngle: -Math.PI / 4,
            gait,
            speed,
            stridePhase: phase,
          }),
        );

        for (const leg of [pose.legLeft, pose.legRight]) {
          // Rigid thigh and shin lengths in sagittal plane
          const thighLen = Math.hypot(leg.mid.sx - leg.origin.sx, leg.mid.sy - leg.origin.sy);
          const shinLen = Math.hypot(leg.end.sx - leg.mid.sx, leg.end.sy - leg.mid.sy);
          expect(Math.abs(thighLen - THIGH_LEN)).toBeLessThan(0.1);
          expect(Math.abs(shinLen - SHIN_LEN)).toBeLessThan(0.1);

          // Knee must ALWAYS be forward of (or on) the hip->ankle chord:
          // In sagittal (+fwd = +sx, +up = -sy): hip->ankle = (ax, az), hip->knee = (kx, kz).
          // Forward bend means cross(hip->ankle, hip->knee) = ax*kz - az*kx >= 0 (when az < 0, kx >= chord_x)
          const ax = leg.end.sx - leg.origin.sx;
          const az = -(leg.end.sy - leg.origin.sy);
          const kx = leg.mid.sx - leg.origin.sx;
          const kz = -(leg.mid.sy - leg.origin.sy);
          const cross = ax * kz - az * kx;
          expect(cross).toBeGreaterThanOrEqual(-1e-4);
        }
      }
    }
  });

  it('ramps pose smoothly across the 0.15 tiles/s speed threshold with zero discrete gait pop', () => {
    const below = computeCharacterPose(
      makeBaseInput({
        facingAngle: -Math.PI / 4,
        lookAngle: -Math.PI / 4,
        gait: 'idle',
        speed: 0.14,
        stridePhase: 0.6,
      }),
    );
    const above = computeCharacterPose(
      makeBaseInput({
        facingAngle: -Math.PI / 4,
        lookAngle: -Math.PI / 4,
        gait: 'walk',
        speed: 0.16,
        stridePhase: 0.6,
      }),
    );

    const footDelta = Math.hypot(
      above.legLeft.end.sx - below.legLeft.end.sx,
      above.legLeft.end.sy - below.legLeft.end.sy,
    );
    expect(footDelta).toBeLessThan(0.5);
  });

  it('bends arms to >= 70 deg in sprint and counter-rotates shoulders opposite hips', () => {
    // Side profile for exact sagittal elbow angle measurement
    const sprintPose = computeCharacterPose(
      makeBaseInput({
        facingAngle: -Math.PI / 4,
        lookAngle: -Math.PI / 4,
        gait: 'sprint',
        speed: 5.8,
        stridePhase: 0.4,
      }),
    );
    const arm = sprintPose.armRight;
    // Upper arm vector (shoulder -> elbow) and forearm vector (elbow -> hand)
    const uax = arm.mid.sx - arm.origin.sx;
    const uay = arm.mid.sy - arm.origin.sy;
    const fax = arm.end.sx - arm.mid.sx;
    const fay = arm.end.sy - arm.mid.sy;
    const dot = (uax * fax + uay * fay) / (Math.hypot(uax, uay) * Math.hypot(fax, fay));
    const flexionDeg = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
    expect(flexionDeg).toBeGreaterThanOrEqual(70);

    // Torso counter-rotation at phase = 0 (left hip forward, right shoulder forward)
    const walkPhase0 = computeCharacterPose(
      makeBaseInput({
        facingAngle: -Math.PI / 4,
        lookAngle: -Math.PI / 4,
        gait: 'walk',
        speed: 2.2,
        stridePhase: 0,
      }),
    );
    // In East side profile (+sx = forward): left hip > right hip, while right shoulder > left shoulder
    expect(walkPhase0.legLeft.origin.sx).toBeGreaterThan(walkPhase0.legRight.origin.sx);
    expect(walkPhase0.armRight.origin.sx).toBeGreaterThan(walkPhase0.armLeft.origin.sx);
  });

  it('exposes 48 distinct stride pose-cache bins when walking and remains constant when stationary', () => {
    const walkKeys = new Set<string>();
    for (let i = 0; i < 48; i += 1) {
      walkKeys.add(
        computeCharacterPoseKey(
          makeBaseInput({
            gait: 'walk',
            speed: 2.2,
            stridePhase: (i / 48) * Math.PI * 2,
          }),
        ),
      );
    }
    expect(walkKeys.size).toBe(48);

    // Stationary without idleBreathPhase produces 1 constant key across any stridePhase
    const idleKeys = new Set<string>();
    for (let i = 0; i < 16; i += 1) {
      idleKeys.add(
        computeCharacterPoseKey(
          makeBaseInput({
            gait: 'idle',
            speed: 0,
            stridePhase: (i / 16) * Math.PI * 2,
          }),
        ),
      );
    }
    expect(idleKeys.size).toBe(1);
  });

  it('maintains C0 ankle and knee continuity across toe-off (u = stanceFrac ± 1e-4) in walk, jog, and sprint', () => {
    const cases: Array<{ gait: GaitState; speed: number; stanceFrac: number }> = [
      { gait: 'walk', speed: 2.0, stanceFrac: 0.6 },
      { gait: 'jog', speed: 4.2, stanceFrac: 0.36 },
      { gait: 'sprint', speed: 6.2, stanceFrac: 0.36 },
    ];
    const eps = 1e-4;

    for (const { gait, speed, stanceFrac } of cases) {
      const before = computeCharacterPose(
        makeBaseInput({
          facingAngle: -Math.PI / 4,
          lookAngle: -Math.PI / 4,
          gait,
          speed,
          stridePhase: (stanceFrac - eps) * Math.PI * 2,
        }),
      );
      const after = computeCharacterPose(
        makeBaseInput({
          facingAngle: -Math.PI / 4,
          lookAngle: -Math.PI / 4,
          gait,
          speed,
          stridePhase: (stanceFrac + eps) * Math.PI * 2,
        }),
      );

      const ankleJumpPx = Math.hypot(
        after.legLeft.end.sx - before.legLeft.end.sx,
        after.legLeft.end.sy - before.legLeft.end.sy,
      );
      const kneeJumpPx = Math.hypot(
        after.legLeft.mid.sx - before.legLeft.mid.sx,
        after.legLeft.mid.sy - before.legLeft.mid.sy,
      );
      expect(ankleJumpPx).toBeLessThan(0.05);
      expect(kneeJumpPx).toBeLessThan(0.05);
    }
  });

  it('maintains realistic 1:7 to 1:7.5 adult human head-to-body proportions', () => {
    const headHeight = HEAD_RADIUS_Y * 2;
    const ratio = TOTAL_STAND_HEIGHT / headHeight;
    expect(ratio).toBeGreaterThanOrEqual(7.0);
    expect(ratio).toBeLessThanOrEqual(7.5);
  });

  it('scales stature via heightScale, torso breadth via shoulderScale, and induces limp asymmetry', () => {
    const shortPose = computeCharacterPose(makeBaseInput({ heightScale: 0.92 }));
    const tallPose = computeCharacterPose(makeBaseInput({ heightScale: 1.08 }));
    expect(tallPose.headCenter.sy).toBeLessThan(shortPose.headCenter.sy - 5);

    const slimPose = computeCharacterPose(makeBaseInput({ shoulderScale: 0.88 }));
    const broadPose = computeCharacterPose(makeBaseInput({ shoulderScale: 1.14 }));
    expect(broadPose.torsoHalfW).toBeGreaterThan(slimPose.torsoHalfW + 0.9);
    expect(
      Math.hypot(
        broadPose.shoulderRight.sx - broadPose.shoulderLeft.sx,
        broadPose.shoulderRight.sy - broadPose.shoulderLeft.sy,
      ),
    ).toBeGreaterThan(
      Math.hypot(
        slimPose.shoulderRight.sx - slimPose.shoulderLeft.sx,
        slimPose.shoulderRight.sy - slimPose.shoulderLeft.sy,
      ) + 1.2,
    );

    const normalWalk = computeCharacterPose(
      makeBaseInput({ gait: 'walk', speed: 2.2, stridePhase: Math.PI * 0.5, limpFactor: 0 }),
    );
    const limpWalk = computeCharacterPose(
      makeBaseInput({
        gait: 'walk',
        speed: 2.2,
        stridePhase: Math.PI * 0.5,
        limpFactor: 0.4,
        isInjured: true,
      }),
    );
    expect(Number.isFinite(limpWalk.pelvis.sy)).toBe(true);
    // Right stance under limp drops pelvis lower than normal walk
    expect(limpWalk.pelvis.sy).toBeGreaterThan(normalWalk.pelvis.sy + 0.8);
    expect(computeCharacterPoseKey(makeBaseInput({ gait: 'walk', speed: 2.2, limpFactor: 0.4 }))).not.toBe(
      computeCharacterPoseKey(makeBaseInput({ gait: 'walk', speed: 2.2, limpFactor: 0 })),
    );
  });
});
