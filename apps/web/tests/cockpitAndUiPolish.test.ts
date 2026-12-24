import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  createDefaultCarState,
  generatePlayerAppearance,
  type PlayerState,
} from '@precious/core';
import {
  CameraController,
  VEHICLE_COCKPIT_LOCAL,
  VEHICLE_COCKPIT_PORTRAIT_LOCAL,
  resolveCockpitEyeLocal,
  resolveModeVerticalFov,
} from '../src/engine3d/cameraController';
import {
  COCKPIT_METRICS,
  WIPER_PIVOTS_Z,
  computeWiperClearMask,
  computeWiperSweepState,
  createCarCockpitRig3D,
  resolveMirrorUpdateInterval,
  shouldRenderRearMirrorPass,
} from '../src/engine3d/cockpitRig3d';
import {
  computeThirdPersonDriverSightline,
  createVehicleAssetLibrary3D,
} from '../src/engine3d/vehicleAssets3d';

function makeTestPlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    x: 10,
    y: 12,
    tileX: 10,
    tileY: 12,
    facingX: 1,
    facingY: 0,
    facingDir: 'SE',
    vx: 0,
    vy: 0,
    speed: 0,
    facingAngle: 0,
    angularVelocity: 0,
    lookAngle: 0,
    gait: 'idle',
    stridePhase: 0,
    strideAmplitude: 0,
    bodyLean: 0,
    lateralLean: 0,
    posture: 'standing',
    consciousness: 'awake',
    appearance: generatePlayerAppearance('m09-cockpit'),
    equippedWeaponId: null,
    injuries: [],
    limpFactor: 0,
    attackCooldown: 0,
    attackSwingTimer: 0,
    wetness: 0,
    hasCold: false,
    currentBuildingId: null,
    insidePoiId: null,
    path: [],
    pendingPoiId: null,
    pendingFurnitureId: null,
    pendingNpcId: null,
    pendingBoardCar: false,
    activeAction: null,
    needs: { health: 100, energy: 100, hunger: 100, money: 50 },
    stepsTaken: 0,
    ...overrides,
  };
}

describe('Epoch 8 PR 8D — Cockpit 3D, 3P Driver Sightline, Mobile Framing & UI Polish', () => {
  it('frames infotainment clock, cluster, and rear-view mirror cleanly inside portrait 390x844 hFOV without clipping seats/pillars', () => {
    const aspect = 390 / 844;
    const eye = resolveCockpitEyeLocal(aspect);
    expect(eye).toEqual(VEHICLE_COCKPIT_PORTRAIT_LOCAL);
    expect(resolveCockpitEyeLocal(1280 / 720)).toEqual(VEHICLE_COCKPIT_LOCAL);

    // Eye sits forward of seatBack base front (-0.55m; top reclines back past -0.62m at y=0.96m) and B-pillar (-0.73m)
    expect(eye.forward).toBeGreaterThan(-0.55);
    expect(eye.forward).toBeGreaterThan(-0.7325 + 0.18);

    const vFovDeg = resolveModeVerticalFov('first_person', true, aspect, 0);
    const halfHFovDeg =
      (Math.atan(Math.tan(((vFovDeg * Math.PI) / 180) / 2) * aspect) * 180) / Math.PI;

    // Infotainment screen: x = 0.298, width = 0.184 -> z in [-0.092, +0.092]
    const infoDx = 0.298 - eye.forward;
    const infoLeftDeg = (Math.atan2(-0.092 - eye.right, infoDx) * 180) / Math.PI;
    const infoRightDeg = (Math.atan2(0.092 - eye.right, infoDx) * 180) / Math.PI;
    expect(infoLeftDeg).toBeGreaterThan(-halfHFovDeg);
    expect(infoRightDeg).toBeLessThan(halfHFovDeg - 1.5);

    // Rear-view mirror frame: x = 0.43, width = 0.224 -> z in [-0.112, +0.112]
    const mirrorDx = 0.43 - eye.forward;
    const mirrorLeftDeg = (Math.atan2(-0.112 - eye.right, mirrorDx) * 180) / Math.PI;
    const mirrorRightDeg = (Math.atan2(0.112 - eye.right, mirrorDx) * 180) / Math.PI;
    expect(mirrorLeftDeg).toBeGreaterThan(-halfHFovDeg);
    expect(mirrorRightDeg).toBeLessThan(halfHFovDeg - 2.0);

    // Gauge cluster: x = 0.40, width = 0.356 -> z in [-0.518, -0.162]
    const gaugeDx = COCKPIT_METRICS.gauge.centerX - eye.forward;
    const gaugeLeftDeg = (Math.atan2(-0.518 - eye.right, gaugeDx) * 180) / Math.PI;
    expect(gaugeLeftDeg).toBeGreaterThan(-halfHFovDeg + 1.5);

    // Verify CameraController applies portrait eye offset when in cockpit
    const car = createDefaultCarState(10, 12, 0, true, 'road');
    const player = makeTestPlayer();
    const deskCtrl = new CameraController({ footMode: 'isometric', vehicleMode: 'first_person' });
    const mobCtrl = new CameraController({ footMode: 'isometric', vehicleMode: 'first_person' });
    const deskPose = deskCtrl.update({
      player,
      car,
      dt: 0.016,
      simTime: 1,
      isSpeedPaused: false,
      aspect: 1280 / 720,
    });
    const mobPose = mobCtrl.update({
      player,
      car,
      dt: 0.016,
      simTime: 1,
      isSpeedPaused: false,
      aspect,
    });
    // Heading 0 -> car forward = +X, car right = +Z
    expect(mobPose.position.x).toBeLessThan(deskPose.position.x - 0.1);
    expect(mobPose.position.z).toBeGreaterThan(deskPose.position.z + 0.1);
  });

  it('guarantees unobstructed 3P rear-window sightline to driver head across compact_sedan, taxi, executive_sedan & city_hatch', () => {
    for (const modelId of ['compact_sedan', 'city_hatch', 'executive_sedan', 'taxi'] as const) {
      const s = computeThirdPersonDriverSightline(modelId);
      expect(s.frontHeadrestClearanceM).toBeGreaterThan(0.08);
      expect(s.rearHeadrestClearanceM).toBeGreaterThan(0.2);
      expect(s.roofHeaderClearanceM).toBeGreaterThan(0.0);
      expect(s.isDriverHeadVisible).toBe(true);
    }
    expect(computeThirdPersonDriverSightline('compact_sedan').roofHeaderClearanceM).toBeGreaterThan(0.05);
    expect(computeThirdPersonDriverSightline('taxi').roofHeaderClearanceM).toBeGreaterThan(0.05);

    const assets = createVehicleAssetLibrary3D();
    try {
      const glass = assets.glassMat as THREE.MeshPhysicalMaterial;
      expect(glass.opacity).toBeLessThanOrEqual(0.36);
      // PR 9F anti-glare glass tuning prevents midday sun bloom blowout
      expect(glass.roughness).toBeGreaterThanOrEqual(0.26);
      expect(glass.clearcoat).toBeLessThanOrEqual(0.4);
      expect(glass.envMapIntensity).toBeLessThanOrEqual(0.65);
    } finally {
      assets.dispose();
    }
  });

  it('throttles rear-view mirror RT by quality, enforces INV-SIM-01 pause freeze, mirrors horizontally, and avoids double-disposal', () => {
    expect(resolveMirrorUpdateInterval('high')).toBe(4);
    expect(resolveMirrorUpdateInterval('medium')).toBe(6);
    expect(resolveMirrorUpdateInterval('low')).toBe(0);

    // Disabled on low quality or outside FP car
    expect(shouldRenderRearMirrorPass({ quality: 'low', isFpCar: true, paused: false, frameIndex: 0, dirty: true })).toBe(false);
    expect(shouldRenderRearMirrorPass({ quality: 'high', isFpCar: false, paused: false, frameIndex: 0, dirty: true })).toBe(false);

    // Dirty initial capture still renders once when paused; subsequent paused frames stay strictly frozen
    expect(shouldRenderRearMirrorPass({ quality: 'high', isFpCar: true, paused: true, frameIndex: 0, dirty: true })).toBe(true);
    expect(shouldRenderRearMirrorPass({ quality: 'high', isFpCar: true, paused: true, frameIndex: 4, dirty: false })).toBe(false);
    expect(shouldRenderRearMirrorPass({ quality: 'medium', isFpCar: true, paused: true, frameIndex: 6, dirty: false })).toBe(false);

    // Unpaused throttle cadence
    expect(shouldRenderRearMirrorPass({ quality: 'high', isFpCar: true, paused: false, frameIndex: 0, dirty: false })).toBe(true);
    expect(shouldRenderRearMirrorPass({ quality: 'high', isFpCar: true, paused: false, frameIndex: 1, dirty: false })).toBe(false);
    expect(shouldRenderRearMirrorPass({ quality: 'high', isFpCar: true, paused: false, frameIndex: 3, dirty: false })).toBe(false);
    expect(shouldRenderRearMirrorPass({ quality: 'high', isFpCar: true, paused: false, frameIndex: 4, dirty: false })).toBe(true);
    expect(shouldRenderRearMirrorPass({ quality: 'medium', isFpCar: true, paused: false, frameIndex: 5, dirty: false })).toBe(false);
    expect(shouldRenderRearMirrorPass({ quality: 'medium', isFpCar: true, paused: false, frameIndex: 6, dirty: false })).toBe(true);

    // Verify mirror texture switching flips UVs horizontally and cockpit dispose does not dispose external RT texture
    const rig = createCarCockpitRig3D();
    const externalTex = new THREE.Texture();
    const extDisposeSpy = vi.spyOn(externalTex, 'dispose');
    try {
      expect(rig.isUsingLiveMirror()).toBe(false);
      rig.setLiveMirrorTexture(externalTex);
      expect(rig.isUsingLiveMirror()).toBe(true);
      expect(externalTex.repeat.x).toBe(-1);
      expect(externalTex.offset.x).toBe(1);
      rig.setLiveMirrorTexture(null);
      expect(rig.isUsingLiveMirror()).toBe(false);
      rig.setLiveMirrorTexture(externalTex);
    } finally {
      rig.dispose();
    }
    expect(extDisposeSpy).not.toHaveBeenCalled();
  });

  it('clears raindrop beads inside dual wiper sweep arc, regrows outside, and freezes strictly on paused simTime', () => {
    const dry = computeWiperSweepState('clear', 5.0);
    expect(dry.isWet).toBe(false);
    expect(dry.rainIntensity).toBe(0);

    const rainA = computeWiperSweepState('rain', 1.25);
    const rainB = computeWiperSweepState('rain', 1.25);
    expect(rainA).toEqual(rainB); // identical simTime => strictly frozen!
    const rainLater = computeWiperSweepState('rain', 2.0);
    expect(rainLater.angle).not.toBeCloseTo(rainA.angle, 3);

    // Sample a point inside the right wiper sweep arc at mid-sweep angle (~0.85 rad, r ≈ 0.34m from pivot +0.06)
    const testAngle = 0.85;
    const pivotZ = WIPER_PIVOTS_Z[1];
    const pivotY = -COCKPIT_METRICS.windshield.height * 0.5 + 0.015;
    const insideU = 0.5 + (pivotZ + Math.cos(testAngle - 0.04) * 0.34) / COCKPIT_METRICS.windshield.width;
    const insideV = 0.5 + (pivotY + Math.sin(testAngle - 0.04) * 0.34) / COCKPIT_METRICS.windshield.height;
    const outsideU = 0.96; // far upper-right corner outside wiper reach
    const outsideV = 0.92;

    const clearedFactor = computeWiperClearMask(insideU, insideV, testAngle, 0.7);
    const outsideFactor = computeWiperClearMask(outsideU, outsideV, testAngle, 0.7);
    expect(clearedFactor).toBeLessThan(0.25);
    expect(outsideFactor).toBe(1);

    // Verify rig wiper shader uniforms stay frozen when simTime stops advancing
    const rig = createCarCockpitRig3D();
    const car = createDefaultCarState(10, 12, 0, true, 'road');
    try {
      rig.update(car, 80, 100, 'storm', 3.5, true);
      const s1 = rig.getWiperState();
      rig.update(car, 80, 100, 'storm', 3.5, true);
      const s2 = rig.getWiperState();
      expect(s2).toEqual(s1);
      expect(s1.rainIntensity).toBeGreaterThan(0.9);
    } finally {
      rig.dispose();
    }
  });

  it('keeps UI micro-polish invariants in styles.css (no duplicate context-pill-primary, joystick/toast clearance, high contrast, zero new blur)', async () => {
    const fsModuleName = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsModuleName)) as {
      readFileSync: (path: URL, enc: string) => string;
    };
    const stylesUrl = new URL('../src/styles.css', import.meta.url);
    const stylesEntry = fs.readFileSync(stylesUrl, 'utf8');
    const importMatches = [...stylesEntry.matchAll(/^@import\s+['"](.+?)['"];/gm)];
    const stylesCss =
      importMatches.length > 0
        ? importMatches
            .map((m) => fs.readFileSync(new URL(m[1]!, stylesUrl), 'utf8'))
            .join('\n')
        : stylesEntry;
    // Only one consolidated .context-pill-primary definition
    const primaryMatches = stylesCss.match(/^\.context-pill-primary\s*\{/gm) ?? [];
    expect(primaryMatches.length).toBe(1);
    // Driving toast sits clear above 62px telemetry bar (bottom 14px + 62px = 76px)
    expect(stylesCss).toMatch(/\.hud-bottom-center\.desktop-driving\s*\{[\s\S]*?bottom:\s*max\(92px/);
    // VirtualJoystick sits clear above MiniMap (14..91px), mobile context action pills (108..204px), watch (201..226px), and 1P fingers (213..268px)
    expect(stylesCss).toMatch(/\.virtual-joystick\s*\{[\s\S]*?bottom:\s*calc\(env\(safe-area-inset-bottom,\s*0px\)\s*\+\s*278px\)/);
    // ChangelogModal title group has explicit flex gap
    expect(stylesCss).toMatch(/\.changelog-title-group\s*\{[\s\S]*?gap:\s*6px\s+10px/);
    // Main menu footer & version button have dark high-contrast surfaces without backdrop-filter blur
    const footerBlock = stylesCss.match(/\.main-menu-footer\s*\{[\s\S]*?\}/)?.[0] ?? '';
    expect(footerBlock).toContain('rgba(12, 14, 18, 0.74)');
    expect(footerBlock).not.toContain('backdrop-filter');
  });
});
