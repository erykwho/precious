import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { generateChunk } from '@precious/core';
import {
  LightingAtmosphere3D,
  evaluateLightningEnvelope,
} from '../src/engine3d/lightingAtmosphere3d';
import { Particles3D } from '../src/engine3d/particles3d';
import {
  CALIBRATED_BLOOM_RADIUS,
  CALIBRATED_BLOOM_THRESHOLD,
  PostProcessing3D,
  ViewmodelRenderPass,
  disposeComposerPasses,
  resolveGraphicsQualityBloomConfig,
} from '../src/engine3d/postProcessing3d';
import {
  computeEnvBucketKey,
  createSkyMood,
  evaluateSkyMood,
} from '../src/engine3d/skyDome3d';
import {
  buildChunkStreetscape3D,
  syncBrokenProps3D,
  updateStreetscapeAtmosphere,
} from '../src/engine3d/streetscapeBuilder3d';
import { createVehicleAssetLibrary3D } from '../src/engine3d/vehicleAssets3d';
import {
  createVehicleRig3D,
  disposeVehicleRig3D,
  updateVehicleRig3D,
} from '../src/engine3d/vehicleBuilder3d';
import { WetWeather3D, collectChunkPuddles } from '../src/engine3d/wetWeather3d';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';

describe('engine3d — PR 3B Sky Dome, PMREM Bucket, Bloom/Viewmodel Pass, Wet Weather, Particles & Headlight Beams', () => {
  it('transitions sky mood smoothly across dawn (06:00), midday (12:00), golden hour (17:30), night (23:15), and storm', () => {
    const mood = createSkyMood();

    evaluateSkyMood(mood, 6, 0, 'clear', 0, 0);
    expect(mood.dawnFactor).toBeGreaterThan(0.5);
    expect(mood.nightFactor).toBeLessThan(0.4);
    expect(mood.mieStrength).toBeGreaterThan(0.5);
    const dawnHorizonR = mood.horizonColor.r;

    evaluateSkyMood(mood, 12, 0, 'clear', 0, 0);
    expect(mood.nightFactor).toBe(0);
    expect(mood.goldenFactor).toBe(0);
    expect(mood.zenithColor.b).toBeGreaterThan(mood.zenithColor.r); // vivid azure midday
    expect(mood.horizonColor.r).toBeLessThan(0.8); // never triggers daytime bloom washout
    expect(mood.sunLightIntensity).toBeGreaterThan(1.6);
    expect(mood.bloomStrength).toBeLessThan(0.24);
    expect(mood.cloudCover).toBeLessThan(0.35);

    evaluateSkyMood(mood, 17, 30, 'clear', 0, 0);
    expect(mood.goldenFactor).toBeGreaterThan(0.8);
    expect(mood.horizonColor.r).toBeGreaterThan(mood.horizonColor.b); // warm amber/peach golden hour
    expect(mood.mieStrength).toBeGreaterThan(0.55);
    expect(mood.mieStrength).toBeLessThan(0.75); // prevents murky taupe haze (PR 9F)

    evaluateSkyMood(mood, 23, 15, 'clear', 0, 0);
    expect(mood.nightFactor).toBe(1);
    expect(mood.zenithColor.r).toBeLessThan(0.05);
    expect(mood.fogDensity).toBeGreaterThan(0.004);
    expect(mood.bloomStrength).toBeGreaterThan(0.18);
    expect(mood.bloomStrength).toBeLessThan(0.30);

    evaluateSkyMood(mood, 23, 15, 'storm', 0.95, 0);
    expect(mood.cloudCover).toBeGreaterThan(0.9);
    expect(mood.fogDensity).toBeGreaterThan(0.008);
    const stormSunBase = mood.sunLightIntensity;

    evaluateSkyMood(mood, 23, 15, 'storm', 0.95, 1.0);
    expect(mood.sunLightIntensity).toBeGreaterThan(stormSunBase + 1.5);
    expect(dawnHorizonR).toBeGreaterThan(0.1);
  });

  it('produces a double-strike lightning envelope bounded in [0, 1]', () => {
    expect(evaluateLightningEnvelope(-0.01)).toBe(0);
    expect(evaluateLightningEnvelope(0.025)).toBeGreaterThan(0.9);
    expect(evaluateLightningEnvelope(0.12)).toBeLessThan(0.45);
    expect(evaluateLightningEnvelope(0.21)).toBeGreaterThan(0.7);
    expect(evaluateLightningEnvelope(0.55)).toBe(0);
  });

  it('gates PMREM IBL regeneration by 20-minute weather buckets (never every frame)', () => {
    const k1 = computeEnvBucketKey(12, 0, 'clear');
    const k2 = computeEnvBucketKey(12, 19, 'clear');
    const k3 = computeEnvBucketKey(12, 20, 'clear');
    const k4 = computeEnvBucketKey(12, 19, 'storm');
    expect(k1).toBe(k2);
    expect(k3).not.toBe(k1);
    expect(k4).not.toBe(k1);

    // Without WebGL renderer, bake count remains 0 without throwing
    const scene = new THREE.Scene();
    const lighting = new LightingAtmosphere3D(scene, false);
    lighting.update({
      scene,
      hour: 12,
      minute: 0,
      weatherKind: 'clear',
      weatherIntensity: 0,
      focusX: 0,
      focusZ: 0,
      isIndoors: false,
      dt: 0.016,
      paused: false,
      simTime: 0,
    });
    expect(lighting.skyDome.getEnvBakeCount()).toBe(0);
    lighting.dispose();
  });

  it('binds readBuffer strictly BEFORE clearDepth() in ViewmodelRenderPass and disposes all passes', () => {
    const callOrder: string[] = [];
    const fakeRT = {} as THREE.WebGLRenderTarget;
    const fakeRenderer = {
      autoClear: true,
      setRenderTarget: vi.fn((rt: THREE.WebGLRenderTarget | null) => {
        callOrder.push(rt === fakeRT ? 'setRenderTarget(readBuffer)' : 'setRenderTarget(screen)');
      }),
      clearDepth: vi.fn(() => {
        callOrder.push('clearDepth()');
      }),
      render: vi.fn(() => {
        callOrder.push('render()');
      }),
    } as unknown as THREE.WebGLRenderer;

    const pass = new ViewmodelRenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    pass.render(fakeRenderer, {} as THREE.WebGLRenderTarget, fakeRT);
    expect(callOrder).toEqual([
      'setRenderTarget(readBuffer)',
      'clearDepth()',
      'render()',
    ]);
    expect(fakeRenderer.autoClear).toBe(true);

    const p1 = { dispose: vi.fn() };
    const p2 = { dispose: vi.fn() };
    const composer = { dispose: vi.fn(), passes: [p1, p2] };
    disposeComposerPasses(composer);
    expect(p1.dispose).toHaveBeenCalledTimes(1);
    expect(p2.dispose).toHaveBeenCalledTimes(1);
    expect(composer.dispose).toHaveBeenCalledTimes(1);
  });

  it('reuses particle pool slots, supports HDR sparks/spray, and freezes strictly when paused (INV-SIM-01)', () => {
    const scene = new THREE.Scene();
    const particles = new Particles3D(scene, false);
    particles.spawn(1, 1, 1, 0, 2, 0, 1.0, 1.0, 'smoke', { colorHex: 0x222730, opacity: 0.6 });
    particles.spawn(2, 1, 2, 4, 3, 0, 0.9, 0.5, 'spark');
    expect(particles.getActiveCount()).toBe(2);

    // Paused update keeps particles strictly frozen even with huge dt
    particles.update({
      dt: 5.0,
      simTime: 10,
      paused: true,
      hour: 17,
      minute: 30,
      weatherKind: 'clear',
      isIndoors: false,
      focusX: 0,
      focusZ: 0,
    });
    expect(particles.getActiveCount()).toBe(2);

    // Advancing while unpaused ages and expires particles cleanly
    particles.update({
      dt: 2.0,
      simTime: 12,
      paused: false,
      hour: 17,
      minute: 30,
      weatherKind: 'clear',
      isIndoors: false,
      focusX: 0,
      focusZ: 0,
    });
    expect(particles.getActiveCount()).toBe(0);

    // Pool wraps cleanly without growing unbounded
    const startCursor = particles.getPuffCursor();
    for (let i = 0; i < particles.maxPuffs + 25; i += 1) {
      particles.spawn(0, 1, 0, 0, 1, 0, 0.8, 5.0, 'spray');
    }
    expect(particles.getActiveCount()).toBe(particles.maxPuffs);
    expect(particles.getPuffCursor()).toBe((startCursor + 25) % particles.maxPuffs);
    particles.dispose(scene);
  });

  it('toggles wet-surface roughness, collects deterministic core puddles, and switches broken fire_hydrant to spray', () => {
    const lib = createWorldMaterialLibrary3D(4, false);
    const dryRoadRough = lib.roadRibbon.roughness;
    const drySwRough = lib.sidewalk.roughness;
    const dryRoadEnv = lib.roadRibbon.envMapIntensity;

    lib.setWetness(1);
    expect(lib.getWetness()).toBe(1);
    expect(lib.roadRibbon.roughness).toBeLessThan(0.35);
    expect(lib.roadRibbon.roughness).toBeLessThan(dryRoadRough);
    expect(lib.sidewalk.roughness).toBeLessThan(drySwRough);
    expect(lib.roadRibbon.envMapIntensity).toBeGreaterThan(dryRoadEnv);
    expect(lib.roofFlat.roughness).toBeLessThan(0.6);

    // Reverts cleanly to dry on clear weather
    lib.setWetness(0);
    expect(lib.roadRibbon.roughness).toBeCloseTo(1.0, 5);
    expect(lib.sidewalk.roughness).toBeCloseTo(1.0, 5);

    const chunk00 = generateChunk('puddle-seed', 0, 0);
    const puddles = collectChunkPuddles(chunk00);
    expect(puddles.length).toBeGreaterThan(0);

    const scene = new THREE.Scene();
    const wet = new WetWeather3D(scene, false);
    wet.syncChunks([chunk00]);
    expect(wet.getPuddleChunkCount()).toBe(1);
    wet.dispose(scene);

    // Broken hydrant emits 'spray' rather than 'dust'
    const lighting = new LightingAtmosphere3D(scene, false);
    const spawnSpy = vi.spyOn(lighting, 'spawnParticle');
    const street = buildChunkStreetscape3D(chunk00, lib);
    syncBrokenProps3D(
      [street],
      [{ id: 'hyd:1', kind: 'fire_hydrant', tx: 5, ty: 11, dirX: 1, dirY: 0, brokenAtMinute: 100 }],
      lighting,
      1.0,
      false,
    );
    expect(spawnSpy).toHaveBeenCalled();
    expect(spawnSpy.mock.calls[0]?.[8]).toBe('spray');

    // Streetlamp spill decal & calibrated amber HDR bulb toggle smoothly with lightsOnFactor
    updateStreetscapeAtmosphere([street], 100, 1.0, 1.0);
    if (street.streetLights[0]) {
      expect(street.streetLights[0].bulbMat.emissiveIntensity).toBeGreaterThan(1.45);
      expect(street.streetLights[0].bulbMat.emissiveIntensity).toBeLessThan(1.75);
      expect(street.streetLights[0].spillMat?.opacity).toBeGreaterThan(0.1);
      expect(street.streetLights[0].spillMat?.opacity).toBeLessThanOrEqual(0.2);
    }
    updateStreetscapeAtmosphere([street], 100, 1.0, 0.0);
    if (street.streetLights[0]) {
      expect(street.streetLights[0].bulbMat.emissiveIntensity).toBeLessThan(0.2);
      expect(street.streetLights[0].spillMat?.opacity).toBe(0);
    }

    lighting.dispose();
    lib.dispose();
  });

  it('activates volumetric headlight beam cones & road pool on cars when headlightsOn and hides in cockpit/day', () => {
    const assets = createVehicleAssetLibrary3D();
    const rig = createVehicleRig3D('compact_sedan', 0x2563eb, assets);
    try {
      updateVehicleRig3D(rig, {
        x: 5,
        y: 5,
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: true,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        headlightNightFactor: 1.0,
      });
      expect(rig.headlightBeamGroup.visible).toBe(true);
      expect(rig.beamLeftMat.uniforms.uIntensity!.value).toBeGreaterThan(0.2);
      expect(rig.taillightMats[0]!.emissiveIntensity).toBeGreaterThan(1.1);

      // Daytime headlights OFF hide cones cleanly
      updateVehicleRig3D(rig, {
        x: 5,
        y: 5,
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        headlightNightFactor: 0.0,
      });
      expect(rig.headlightBeamGroup.visible).toBe(false);

      // Cockpit camera hides exterior cones cleanly
      updateVehicleRig3D(rig, {
        x: 5,
        y: 5,
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: true,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        headlightNightFactor: 1.0,
        hideRoofForCockpit: true,
      });
      expect(rig.headlightBeamGroup.visible).toBe(false);

      // Taxi roof sign toggles HDR night glow cleanly
      assets.setNightGlow(1.0);
      expect(assets.taxiSignFaceMat.emissiveIntensity).toBeGreaterThan(1.2);
      assets.setNightGlow(0.0);
      expect(assets.taxiSignFaceMat.emissiveIntensity).toBeLessThan(0.2);
    } finally {
      disposeVehicleRig3D(rig);
      assets.dispose();
    }
  });

  it('calibrates PostProcessing3D quality tiers, bypasses composer in low mode, and keeps ACES crimson taillights & satin clearcoat', () => {
    expect(CALIBRATED_BLOOM_THRESHOLD).toBeGreaterThanOrEqual(1.45);
    expect(CALIBRATED_BLOOM_RADIUS).toBeLessThanOrEqual(0.32);

    const lowDesk = resolveGraphicsQualityBloomConfig('low', false);
    const medDesk = resolveGraphicsQualityBloomConfig('medium', false);
    const highDesk = resolveGraphicsQualityBloomConfig('high', false);
    const medMob = resolveGraphicsQualityBloomConfig('medium', true);
    expect(lowDesk.useComposer).toBe(false);
    expect(lowDesk.bloomEnabled).toBe(false);
    expect(medDesk.bloomScale).toBeLessThan(highDesk.bloomScale);
    expect(medDesk.bloomStrengthScale).toBeLessThan(highDesk.bloomStrengthScale);
    expect(medMob.bloomScale).toBeLessThanOrEqual(medDesk.bloomScale);

    // Headless PostProcessing3D direct ACES render path preserves 1P clearDepth()
    const calls: string[] = [];
    const fakeRenderer = {
      capabilities: { isWebGL2: false },
      autoClear: true,
      toneMappingExposure: 1.06,
      clear: vi.fn(() => calls.push('clear')),
      clearDepth: vi.fn(() => calls.push('clearDepth')),
      render: vi.fn(() => calls.push('render')),
    } as unknown as THREE.WebGLRenderer;
    const pp = new PostProcessing3D({
      renderer: fakeRenderer,
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      viewmodelScene: new THREE.Scene(),
      viewmodelCamera: new THREE.PerspectiveCamera(),
      isMobile: false,
      width: 1280,
      height: 720,
      pixelRatio: 1,
      graphicsQuality: 'low',
    });
    expect(pp.getGraphicsQuality()).toBe('low');
    expect(pp.isUsingComposer()).toBe(false);
    expect(pp.isBloomEnabled()).toBe(false);
    expect(pp.getBloomStrength()).toBe(0);
    pp.render(true);
    expect(calls).toEqual(['clear', 'render', 'clearDepth', 'render']);
    pp.setQuality('medium');
    expect(pp.getGraphicsQuality()).toBe('medium');
    expect(pp.isBloomEnabled()).toBe(true);
    pp.setBloomEnabled(false);
    expect(pp.isBloomEnabled()).toBe(false);
    expect(pp.getBloomStrength()).toBe(0);
    pp.dispose();

    // Pure deep crimson taillights prevent ACES salmon/coral-pink washout & satin clearcoat stops roof glare
    const assets = createVehicleAssetLibrary3D();
    const rig = createVehicleRig3D('compact_sedan', 0x2563eb, assets);
    try {
      const phys = rig.bodyPaintMat as THREE.MeshPhysicalMaterial;
      expect(phys.clearcoatRoughness).toBeGreaterThanOrEqual(0.35);
      expect(phys.clearcoat).toBeLessThanOrEqual(0.5);
      const tlEmissive = rig.taillightMats[0]!.emissive;
      expect(tlEmissive.r).toBeGreaterThan(0.45);
      expect(tlEmissive.g).toBeLessThan(0.02);
      expect(tlEmissive.b).toBeLessThan(0.02);
      updateVehicleRig3D(rig, {
        x: 5,
        y: 5,
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: true,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        headlightNightFactor: 1.0,
      });
      expect(rig.beamLeftMat.uniforms.uIntensity!.value).toBeGreaterThan(0.34);
      expect(rig.beamPoolMat.uniforms.uIntensity!.value).toBeGreaterThan(0.5);
    } finally {
      disposeVehicleRig3D(rig);
      assets.dispose();
    }
  });
});
