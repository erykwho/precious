import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getFixedWorld } from '@precious/core';
import {
  CoastalOcean3D,
  LIGHTHOUSE_POS_X,
  LIGHTHOUSE_POS_Z,
  PORTO_SOL_PIER_CENTER_Z,
  PORTO_SOL_PIER_END_X,
  PORTO_SOL_PIER_START_X,
  PORTO_SOL_WATER_Y,
  RIO_SERRA_MOUTH_Z,
  buildValleyEastSkirtBounds,
  coastLineX,
  coastalBayMask,
  resolveOceanChop,
  shouldSkipBayTree,
} from '../src/engine3d/coastalOcean3d';
import { buildEasternCarvedSkirtGeometry } from '../src/engine3d/terrainBuilder';
import type { SkyMood } from '../src/engine3d/skyDome3d';

function makeSkyMood(overrides: Partial<SkyMood> = {}): SkyMood {
  return {
    tHour: 14,
    nightFactor: 0,
    dawnFactor: 0,
    goldenFactor: 0,
    duskFactor: 0,
    cloudCover: 0.2,
    weatherDim: 0,
    fogDensity: 0.0022,
    envIntensity: 1,
    bloomStrength: 0.16,
    zenithColor: new THREE.Color(0x3f78b5),
    horizonColor: new THREE.Color(0xa6cde8),
    fogColor: new THREE.Color(0xa6cde8),
    sunDir: new THREE.Vector3(0.45, 0.72, 0.52).normalize(),
    moonDir: new THREE.Vector3(-0.35, 0.65, -0.4).normalize(),
    sunLightColor: new THREE.Color(0xfff5e0),
    sunLightIntensity: 1.85,
    hemiSkyColor: new THREE.Color(0xcce4fa),
    hemiGroundColor: new THREE.Color(0x526b44),
    hemiIntensity: 0.52,
    ambientIntensity: 0.12,
    cloudLitColor: new THREE.Color(0xffffff),
    cloudShadowColor: new THREE.Color(0x9fb2c7),
    mieColor: new THREE.Color(0xffe1b5),
    mieStrength: 0.25,
    ...overrides,
  };
}

describe('Porto Sol coastalOcean3d geometry & invariants', () => {
  it('keeps coastLineX strictly east of every Porto Sol building (maxTx=283, edge 567m) across all z', () => {
    const fixed = getFixedWorld();
    const portoBuildings = fixed.buildings.filter((b) => b.cityId === 'porto_sol');
    expect(portoBuildings.length).toBeGreaterThan(0);
    const maxBuildingRightM = Math.max(...portoBuildings.map((b) => (b.maxTx + 0.5) * 2));
    expect(maxBuildingRightM).toBe(567);

    for (let z = -1000; z <= 1500; z += 1.5) {
      const cx = coastLineX(z);
      expect(cx).toBeGreaterThan(568);
      expect(cx).toBeGreaterThan(maxBuildingRightM + 1.0);
    }

    // Pier zone clears east sidewalk (571m) and road end (573m)
    expect(coastLineX(PORTO_SOL_PIER_CENTER_Z)).toBeGreaterThan(578);
    expect(PORTO_SOL_PIER_START_X).toBeLessThan(573);
    expect(PORTO_SOL_PIER_END_X).toBeGreaterThan(coastLineX(PORTO_SOL_PIER_CENTER_Z) + 25);

    // Estuary mouth tapers inland so Rio da Serra (x=574m, y=-0.22m) flows cleanly into the sea
    expect(coastLineX(RIO_SERRA_MOUTH_Z)).toBeLessThan(574);
  });

  it('opens the eastern coastal bay mask while preserving inland & north/south rocky headlands', () => {
    // Inland west/city stays fully masked at 1
    expect(coastalBayMask(200, 73)).toBe(1);
    expect(coastalBayMask(555, 73)).toBe(1);
    expect(coastalBayMask(558, 200)).toBe(1);

    // Open eastern bay arc drops smoothly to 0 across all 3 ridge ring radii
    for (const wx of [620, 668, 771, 891]) {
      for (const wz of [-40, 20, 73, 180, 296, 350]) {
        expect(coastalBayMask(wx, wz)).toBe(0);
      }
    }

    // North & south rocky headlands ramp smoothly back to 1
    expect(coastalBayMask(700, -100)).toBeGreaterThan(0.1);
    expect(coastalBayMask(700, -100)).toBeLessThan(0.95);
    expect(coastalBayMask(700, -160)).toBe(1);

    expect(coastalBayMask(700, 410)).toBeGreaterThan(0.1);
    expect(coastalBayMask(700, 410)).toBeLessThan(0.95);
    expect(coastalBayMask(700, 480)).toBe(1);
  });

  it('skips distant perimeter trees inside the coastal bay, pier apron, and estuary mouth', () => {
    expect(shouldSkipBayTree(600, 73)).toBe(true);
    expect(shouldSkipBayTree(568, 73)).toBe(true);
    expect(shouldSkipBayTree(570, RIO_SERRA_MOUTH_Z)).toBe(true);
    expect(shouldSkipBayTree(610, 180)).toBe(true);

    // Inland & far western/northern trees remain untouched
    expect(shouldSkipBayTree(20, 73)).toBe(false);
    expect(shouldSkipBayTree(600, -250)).toBe(false);
    expect(shouldSkipBayTree(600, 520)).toBe(false);
  });

  it('carves the eastern horizon valley skirt strictly below ocean y=-0.22m east of shoreline', () => {
    const geo = buildEasternCarvedSkirtGeometry(566.0, 1276.0, -700.0, 1276.0, 160);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    expect(pos.count).toBeGreaterThan(0);

    let checkedOceanVerts = 0;
    let checkedEstuaryVerts = 0;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (z >= -120 && z <= 390) {
        const { landEndX, isEstuary } = buildValleyEastSkirtBounds(z);
        if (x >= landEndX + 10.5) {
          expect(y).toBeLessThan(PORTO_SOL_WATER_Y - 1.5);
          checkedOceanVerts += 1;
        }
        if (isEstuary && x >= 566.0) {
          expect(y).toBeLessThan(PORTO_SOL_WATER_Y - 0.25);
          checkedEstuaryVerts += 1;
        }
      }
    }
    expect(checkedOceanVerts).toBeGreaterThan(60);
    expect(checkedEstuaryVerts).toBeGreaterThan(4);
    geo.dispose();
  });

  it('maps weather conditions to exact wave chop levels', () => {
    expect(resolveOceanChop('storm')).toBe(1.0);
    expect(resolveOceanChop('rain')).toBe(0.55);
    expect(resolveOceanChop('overcast')).toBe(0.35);
    expect(resolveOceanChop('clear')).toBe(0.22);
  });

  it('advances waves/boats/lighthouse when running, strictly freezes when paused (INV-SIM-01), and disposes cleanly', () => {
    const scene = new THREE.Scene();
    const ocean = new CoastalOcean3D();
    scene.add(ocean.group);

    expect(ocean.group.children.length).toBeGreaterThanOrEqual(4);
    expect(LIGHTHOUSE_POS_X).toBeGreaterThan(coastLineX(LIGHTHOUSE_POS_Z));

    const clearDay = makeSkyMood({ nightFactor: 0 });
    const stormNight = makeSkyMood({ nightFactor: 1, duskFactor: 0.2 });

    // Initial tick running
    ocean.update(0.05, false, clearDay, 'clear', 0);
    const t1 = ocean.getOceanTime();
    const b1 = ocean.getBoatTransforms();
    const beam1 = ocean.getLighthouseBeamAngle();
    expect(t1).toBeCloseTo(0.05, 5);
    expect(b1.length).toBe(2);

    // Advance further
    ocean.update(0.08, false, clearDay, 'storm', 0.4);
    const t2 = ocean.getOceanTime();
    const b2 = ocean.getBoatTransforms();
    const beam2 = ocean.getLighthouseBeamAngle();
    expect(t2).toBeCloseTo(0.13, 5);
    expect(beam2).not.toBeCloseTo(beam1, 5);
    expect(b2[0]!.y).not.toBeCloseTo(b1[0]!.y, 5);

    // Pause strictly freezes oceanTime, boats, and lighthouse beam while still syncing mood/weather
    ocean.update(0.1, true, stormNight, 'storm', 0.9);
    ocean.update(0.1, true, stormNight, 'storm', 0.0);
    expect(ocean.getOceanTime()).toBe(t2);
    expect(ocean.getLighthouseBeamAngle()).toBe(beam2);
    expect(ocean.getBoatTransforms()).toEqual(b2);

    // Clean disposal (including idempotent double-dispose)
    expect(ocean.group.parent).toBe(scene);
    ocean.dispose();
    expect(ocean.group.parent).toBeNull();
    expect(() => ocean.dispose()).not.toThrow();
  });
});
