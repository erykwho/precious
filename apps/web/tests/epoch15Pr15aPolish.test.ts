import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GameEngine } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import { syncPlayerCarEffects3D, type PlayerCarEffectTimers } from '../src/engine3d/entitySync3d';
import { LightingAtmosphere3D } from '../src/engine3d/lightingAtmosphere3d';
import { Particles3D } from '../src/engine3d/particles3d';
import {
  createVehicleAssetLibrary3D,
  resolveExteriorPaintFinish,
} from '../src/engine3d/vehicleAssets3d';
import type { VehicleRig3D } from '../src/engine3d/vehicleBuilder3d';

const readWebFile = async (rel: string): Promise<string> => {
  const fsModuleName = 'node:fs';
  const fs = (await import(fsModuleName)) as {
    readFileSync: (path: URL, enc: string) => string;
  };
  return fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
};

describe('Epoch 15 PR 15A — shader regression fix, smoke clear, light paint glare & changelog', () => {
  it('clears only smoke/steam puffs within radiusM while keeping distant smoke, dust, spray, embers & shards', () => {
    const scene = new THREE.Scene();
    const particles = new Particles3D(scene, false);
    try {
      // Near smoke & steam (within 3.0m of (10, 20)) -> cleared
      particles.spawn(10.0, 1.0, 20.0, 0, 1, 0, 1.0, 2.0, 'smoke');
      particles.spawn(12.2, 1.0, 21.0, 0, 1, 0, 0.8, 2.0, 'steam');
      // Distant smoke (> 3.0m) -> kept
      particles.spawn(14.5, 1.0, 20.0, 0, 1, 0, 1.0, 2.0, 'smoke');
      // Near dust & spray -> kept
      particles.spawn(10.5, 0.5, 20.5, 0, 1, 0, 0.9, 2.0, 'dust');
      particles.spawn(10.1, 0.5, 19.9, 0, 1, 0, 0.7, 2.0, 'spray');
      // Near ember (spark) & glass shard -> kept
      particles.spawn(10.0, 1.0, 20.0, 1, 2, 0, 0.5, 1.0, 'spark');
      particles.spawnShard(10.0, 1.0, 20.0, 0.5, 1.0, 0.5, 0.08, 1.5, 0xbfe9ff);

      // getActiveCount() counts puffs + embers + shards (5 + 1 + 1 = 7)
      expect(particles.getActiveCount()).toBe(7);
      expect(particles.getActiveShardCount()).toBe(1);

      particles.clearSmokeNear(10.0, 20.0, 3.0);

      // 2 removed (near smoke + near steam), 5 left (distant smoke + dust + spray + spark + shard)
      expect(particles.getActiveCount()).toBe(5);
      expect(particles.getActiveShardCount()).toBe(1);
    } finally {
      particles.dispose(scene);
    }
  });

  it('calls lighting.clearSmokeNear and resets smokeTimer when engineSeverityHp repairs from < 58 to >= 95', () => {
    const engine = new GameEngine({ seed: 'epoch15-repair-smoke' });
    const baseSnap = engine.getSnapshot();
    const clearSpy = vi.fn();
    const spawnSpy = vi.fn();
    const fakeLighting = {
      clearSmokeNear: clearSpy,
      spawnParticle: spawnSpy,
    } as unknown as LightingAtmosphere3D;
    const fakeRig = {
      hoodWorldAnchor: new THREE.Vector3(12, 1.0, 24),
      root: new THREE.Group(),
    } as unknown as VehicleRig3D;
    const timers: PlayerCarEffectTimers = {
      smokeTimer: 0.12,
      tireSmokeTimer: 0,
      trafficSmokeTimer: 0,
      lastCurbBumpSeq: 0,
    };

    const damagedSnap = {
      ...baseSnap,
      carHealth: 40,
      car: { ...baseSnap.car, damageZones: { ...baseSnap.car.damageZones, engine: 40 } },
    };
    const repairedSnap = {
      ...baseSnap,
      carHealth: 100,
      car: { ...baseSnap.car, damageZones: { ...baseSnap.car.damageZones, engine: 100 } },
    };

    syncPlayerCarEffects3D({
      snapshot: damagedSnap,
      playerCarRig: fakeRig,
      lighting: fakeLighting,
      timers,
      simTime: 1,
      dt: 0.016,
      paused: true,
      isFpCar: false,
      isRaining: false,
    });
    expect(clearSpy).not.toHaveBeenCalled();
    expect(timers.lastEngineSeverityHp).toBe(40);

    // Transition < 58 -> >= 95 clears localized hood smoke and resets smokeTimer even while paused
    syncPlayerCarEffects3D({
      snapshot: repairedSnap,
      playerCarRig: fakeRig,
      lighting: fakeLighting,
      timers,
      simTime: 1.1,
      dt: 0.016,
      paused: true,
      isFpCar: false,
      isRaining: false,
    });
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(clearSpy).toHaveBeenCalledWith(12, 24, 3.0);
    expect(timers.smokeTimer).toBe(0);
    expect(timers.lastEngineSeverityHp).toBe(100);

    // Steady repaired frames do not call clearSmokeNear again
    syncPlayerCarEffects3D({
      snapshot: repairedSnap,
      playerCarRig: fakeRig,
      lighting: fakeLighting,
      timers,
      simTime: 1.2,
      dt: 0.016,
      paused: true,
      isFpCar: false,
      isRaining: false,
    });
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });

  it('softens daylight clearcoat glare on light paints (lum >= 0.55) while preserving dark paints', () => {
    const lightSedan = resolveExteriorPaintFinish(0xe2e8f0, 'sedan');
    expect(lightSedan.roughness).toBeCloseTo(0.44 + 0.08, 4);
    expect(lightSedan.clearcoat).toBeCloseTo(0.38 * 0.6, 4);
    expect(lightSedan.clearcoatRoughness).toBeCloseTo(0.54, 4);
    expect(lightSedan.envMapIntensity).toBeCloseTo(0.5, 4);

    const whiteVan = resolveExteriorPaintFinish(0xffffff, 'van');
    expect(whiteVan.roughness).toBeCloseTo(0.5 + 0.08, 4);
    expect(whiteVan.clearcoat).toBeCloseTo(0.18 * 0.6, 4);
    expect(whiteVan.clearcoatRoughness).toBeCloseTo(0.54, 4);
    expect(whiteVan.envMapIntensity).toBeCloseTo(0.5, 4);

    const darkSedan = resolveExteriorPaintFinish(0x1e293b, 'sedan');
    expect(darkSedan.roughness).toBeCloseTo(0.44, 4);
    expect(darkSedan.clearcoat).toBeCloseTo(0.38, 4);
    expect(darkSedan.clearcoatRoughness).toBeCloseTo(0.42, 4);
    expect(darkSedan.envMapIntensity).toBeCloseTo(0.72, 4);

    const darkRedCoupe = resolveExteriorPaintFinish(0xb91c1c, 'coupe');
    expect(darkRedCoupe.roughness).toBeCloseTo(0.36, 4);
    expect(darkRedCoupe.clearcoat).toBeCloseTo(0.48, 4);
    expect(darkRedCoupe.clearcoatRoughness).toBeCloseTo(0.36, 4);
    expect(darkRedCoupe.envMapIntensity).toBeCloseTo(0.72, 4);

    const assets = createVehicleAssetLibrary3D();
    try {
      const mat = assets.getSharedBodyPaintMat(0xe2e8f0, 'van');
      expect(mat.roughness).toBeCloseTo(whiteVan.roughness, 4);
      expect(mat.clearcoat).toBeCloseTo(whiteVan.clearcoat, 4);
      expect(mat.clearcoatRoughness).toBeCloseTo(whiteVan.clearcoatRoughness, 4);
      expect(mat.envMapIntensity).toBeCloseTo(whiteVan.envMapIntensity, 4);
    } finally {
      assets.dispose();
    }
  });

  it('matches prewarm flags to runtime receiveShadow/instanceColor and unifies map-only signs/awnings', async () => {
    const prewarmSrc = await readWebFile('src/engine3d/sceneBreakdown3d.ts');
    expect(prewarmSrc).toContain('getSharedFountainJetMaterial()');
    expect(prewarmSrc).not.toContain('tempAwningMat');
    expect(prewarmSrc).not.toContain('tempSignFaceMat');
    expect(prewarmSrc).not.toContain('tempCeilMat');
    expect(prewarmSrc).not.toContain('renderer.shadowMap.render([lighting.sunLight], scene, camera)');
    expect(prewarmSrc).toContain('im.setColorAt(0, new THREE.Color(0xffffff))');
    expect(prewarmSrc).toContain('addPrewarmMat(matLib.foliageBlossom, { instanced: true, receiveShadow: true, instanceColor: true })');
    expect(prewarmSrc).toContain('addPrewarmMat(matLib.foliageOpaque, { instanced: true, receiveShadow: true, instanceColor: true })');
    expect(prewarmSrc).toContain('addPrewarmMat(matLib.roadLineYellow, { instanced: true, receiveShadow: true })');
    expect(prewarmSrc).toContain('addPrewarmMat(matLib.roadLineWhite, { instanced: true, receiveShadow: true })');
    expect(prewarmSrc).toContain('addPrewarmMat(tempStreetSignMat, { receiveShadow: true })');
    expect(prewarmSrc).toContain('addPrewarmMat(matLib.getTrafficSignMaterial(true))');

    const beeSrc = await readWebFile('src/engine3d/buildingExteriorExtras.ts');
    expect(beeSrc).toContain('awningMat, {\n        rx: 0.28,\n        castShadow: true,\n        receiveShadow: true,\n      }');
    expect(beeSrc).toContain('awningMat, {\n        receiveShadow: true,\n      }');

    const streetSrc = await readWebFile('src/engine3d/streetscapeBuilder3d.ts');
    expect(streetSrc).toContain('f.receiveShadow = true;');
    expect(streetSrc).toContain('front.receiveShadow = true;');
    expect(streetSrc).toContain('back.receiveShadow = true;');
  });

  it('keeps v3.37.0 changelog entry intact while APP_VERSION advances to 3.43.0', () => {
    expect(APP_VERSION).toBe('3.43.0');
    expect(CHANGELOG_ENTRIES[0]?.version).toBe('3.43.0');
    const e15Entry = CHANGELOG_ENTRIES.find((e) => e.version === '3.37.0');
    expect(e15Entry?.date).toBe('24/12/2026');
    const text = `${e15Entry?.title ?? ''} ${(e15Entry?.highlights ?? []).join(' ')}`;
    expect(text).toContain('Época 14');
    expect(text).toContain('entre os comandos P e v');
    expect(/\p{Extended_Pictographic}/u.test(text)).toBe(false);
  });
});
