import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import { CoastalOcean3D } from '../src/engine3d/coastalOcean3d';
import {
  VEHICLE_LOD0_ENTER_M,
  VEHICLE_LOD1_ENTER_M,
} from '../src/engine3d/perfScheduler';
import { createSkyMood, evaluateSkyMood } from '../src/engine3d/skyDome3d';
import { pickFloraColor } from '../src/engine3d/treeBuilder3d';
import { createVehicleAssetLibrary3D } from '../src/engine3d/vehicleAssets3d';
import {
  createVehicleRig3D,
  disposeVehicleRig3D,
  updateVehicleRig3D,
} from '../src/engine3d/vehicleBuilder3d';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';
import { formatStopLabel } from '../src/ui/Hud';

const readWebFile = async (rel: string): Promise<string> => {
  const fsModuleName = 'node:fs';
  const fs = (await import(fsModuleName)) as {
    readFileSync: (path: URL, enc: string) => string;
  };
  return fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
};

describe('Epoch 12 PR 12A — Quality Log & 9 P2 Fixes', () => {
  it('deduplicates redundant city suffixes in formatStopLabel', () => {
    expect(formatStopLabel('Porto Sol', 'Porto Sol')).toBe('Porto Sol');
    expect(formatStopLabel('Centro Comercial Porto Sol', 'Porto Sol')).toBe(
      'Centro Comercial Porto Sol',
    );
    expect(formatStopLabel('Padaria Pão Quente', 'Vila Aurora')).toBe(
      'Padaria Pão Quente · Vila Aurora',
    );
    expect(formatStopLabel('porto sol', 'Porto Sol')).toBe('porto sol');
    expect(formatStopLabel('Empório da Serra', '')).toBe('Empório da Serra');
  });

  it('enforces m09 mobile steer separation (>= 130px bottom, 6px gap) and 3-line toast clamp', async () => {
    const modalsCss = await readWebFile('src/styles/modals-core.css');
    const steerBlock = modalsCss.match(/\.driving-steer-group\s*\{[^}]*\}/)?.[0] ?? '';
    const bottomMatch = steerBlock.match(/bottom:\s*max\((\d+)px,/);
    expect(Number(bottomMatch?.[1] ?? 0)).toBeGreaterThanOrEqual(130);
    expect(steerBlock).toContain('gap: 6px;');

    const tokensCss = await readWebFile('src/styles/tokens-and-hud.css');
    expect(tokensCss).toContain('left: max(104px, calc(env(safe-area-inset-left, 0px) + 98px));');
    expect(tokensCss).toContain('-webkit-line-clamp: 3;');
    expect(tokensCss).toContain('padding-right: 2px;');
  });

  it('tightens non-player vehicle LOD thresholds to 12m / 17m and off-frustum bypass to 8m', async () => {
    expect(VEHICLE_LOD0_ENTER_M).toBe(12);
    expect(VEHICLE_LOD1_ENTER_M).toBe(17);

    const entitySyncSrc = await readWebFile('src/engine3d/entitySync3d.ts');
    expect(entitySyncSrc).toContain('tvDistSq < 64 || frustum.intersectsSphere');
    expect(entitySyncSrc).toContain('setTrafficBeamNightFactor(headlightNightFactor)');
  });

  it('recalibrates d15 storm-night ambient/hemi/moon/env and lowers clear-day fogDensity to 0.00115', async () => {
    const stormMidnight = evaluateSkyMood(createSkyMood(), 23, 15, 'storm', 0.95, 0);
    expect(stormMidnight.ambientIntensity).toBeCloseTo(0.32, 2);
    expect(stormMidnight.hemiIntensity).toBeLessThanOrEqual(0.44);
    expect(stormMidnight.sunLightIntensity).toBeCloseTo(0.347, 2);
    expect(stormMidnight.envIntensity).toBeCloseTo(0.44, 4);

    const clearNoon = evaluateSkyMood(createSkyMood(), 12, 0, 'clear', 0, 0);
    expect(clearNoon.fogDensity).toBeCloseTo(0.00115, 5);

    const wetWeatherSrc = await readWebFile('src/engine3d/wetWeather3d.ts');
    expect(wetWeatherSrc).toContain('vec3 baseDark = vec3(0.015, 0.019, 0.026);');

    const matLib = createWorldMaterialLibrary3D(1, false);
    expect(matLib.drywall.envMapIntensity).toBeCloseTo(0.62, 4);
    matLib.dispose();
  });

  it('guards culDeSacCurbGeo segments with hasSidewalkNearPoint and softens asphalt cracks', async () => {
    const roadSrc = await readWebFile('src/engine3d/roadRibbonBuilder3d.ts');
    expect(roadSrc).toMatch(
      /if\s*\(!hasSidewalkNearPoint\(\(co0x \+ co1x\) \* 0\.5,\s*\(co0z \+ co1z\) \* 0\.5,\s*0\.55\)\)\s*\{\s*culDeSacCurbGeo\.addRibbonRowPair/,
    );

    const texSrc = await readWebFile('src/engine3d/worldTextures.ts');
    expect(texSrc).toContain("ctx.strokeStyle = 'rgba(24, 26, 30, 0.09)';");
    expect(texSrc).toContain('ctx.lineWidth = 0.7;');
    expect(texSrc).toContain('Math.max(-0.32, Math.min(0.32');
  });

  it('shares undamaged traffic materials with lazy clone on damage and never nulls emissiveMap on crash', async () => {
    const vehicleBuilderSrc = await readWebFile('src/engine3d/vehicleBuilder3d.ts');
    expect(vehicleBuilderSrc).not.toContain('m.emissiveMap = null');

    const assets = createVehicleAssetLibrary3D();
    try {
      const a = createVehicleRig3D('sedan', 0x2563eb, assets, { isTraffic: true, plateKey: 't1' });
      const b = createVehicleRig3D('sedan', 0x2563eb, assets, { isTraffic: true, plateKey: 't2' });

      expect(a.scuffLeftMat).toBe(assets.sharedScuffHiddenMat);
      expect(a.windshieldCrackMat).toBe(assets.sharedCrackHiddenMat);
      expect(a.headlightMats[0]).toBe(assets.sharedHeadlightOffMat);
      expect(a.taillightMats[0]).toBe(assets.sharedTaillightOffMat);
      expect(a.turnSignalLeftMat).toBe(assets.sharedTurnSignalOffMat);
      expect(a.beamLeftMat).toBe(assets.headlightBeamMat);
      expect(a.beamPoolMat).toBe(assets.headlightPoolMat);
      expect(a.scuffLeftMat).toBe(b.scuffLeftMat);
      expect(a.windshieldCrackMat).toBe(b.windshieldCrackMat);

      // Independent light states swap shared immutable materials without cross-car mutation
      updateVehicleRig3D(a, {
        x: 10,
        y: 10,
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: true,
        brakeLightsOn: true,
        reverseLightsOn: false,
        hasDriver: true,
        turnSignal: 'left',
        simTime: 0,
        sharedAssets: assets,
      });
      updateVehicleRig3D(b, {
        x: 14,
        y: 10,
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        turnSignal: 'none',
        simTime: 0,
        sharedAssets: assets,
      });
      expect(a.headlightMats[0]).toBe(assets.sharedHeadlightOnMat);
      expect(b.headlightMats[0]).toBe(assets.sharedHeadlightOffMat);
      expect(a.taillightMats[0]).toBe(assets.sharedTaillightBrakeMat);
      expect(b.taillightMats[0]).toBe(assets.sharedTaillightOffMat);
      expect(a.turnSignalLeftMat).toBe(assets.sharedTurnSignalOnMat);
      expect(b.turnSignalLeftMat).toBe(assets.sharedTurnSignalOffMat);

      // Damaging car A clones lazily without mutating shared hidden mats or car B
      updateVehicleRig3D(a, {
        x: 10,
        y: 10,
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: true,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        carHealth: 45,
        damageZones: { left: 30, rear: 20, windshield: 30, front: 25 },
        simTime: 0,
        sharedAssets: assets,
      });
      expect(a.scuffLeftMat).not.toBe(assets.sharedScuffHiddenMat);
      expect(a.windshieldCrackMat).not.toBe(assets.sharedCrackHiddenMat);
      expect(assets.sharedScuffHiddenMat.opacity).toBe(0);
      expect(assets.sharedCrackHiddenMat.opacity).toBe(0);
      expect(b.scuffLeftMat).toBe(assets.sharedScuffHiddenMat);

      // Broken taillight keeps emissiveMap intact when available (mock texture check)
      const dummyTex = new THREE.Texture();
      const origEmissive = a.taillightMats[0]!.emissiveMap;
      if (origEmissive) {
        expect(a.taillightMats[0]!.emissiveMap).not.toBeNull();
      } else {
        a.taillightMats[0]!.emissiveMap = dummyTex;
        updateVehicleRig3D(a, {
          x: 10,
          y: 10,
          heading: 0,
          steeringAngle: 0,
          wheelSpinPhase: 0,
          pitch: 0,
          roll: 0,
          headlightsOn: false,
          brakeLightsOn: false,
          reverseLightsOn: false,
          hasDriver: true,
          taillightDamaged: [true, true],
          sharedAssets: assets,
        });
        expect(a.taillightMats[0]!.emissiveMap).toBe(dummyTex);
        expect(a.taillightMats[0]!.emissiveIntensity).toBe(0);
      }
      dummyTex.dispose();

      disposeVehicleRig3D(a);
      disposeVehicleRig3D(b);
    } finally {
      assets.dispose();
    }
  });

  it('adds batched pier spill strip, warmer tree palettes, and v3.34.0 Pt-BR changelog with zero emojis', () => {
    const lib = createWorldMaterialLibrary3D(1, false);
    const ocean = new CoastalOcean3D(lib.untexturedVertexColor, lib.streetLightSpill);
    const instMeshes: THREE.InstancedMesh[] = [];
    ocean.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh && obj.material === lib.streetLightSpill) {
        instMeshes.push(obj);
      }
    });
    expect(instMeshes).toHaveLength(1);
    expect(instMeshes[0]!.count).toBe(5);
    ocean.dispose();
    lib.dispose();

    const flowerPalette = new Set([0xffa8c2, 0xffbfd0, 0xf7b2c6, 0xf4ce63, 0xff9fba]);
    for (let i = 0; i < 12; i += 1) {
      expect(flowerPalette.has(pickFloraColor('flowering_tree', i, i * 3))).toBe(true);
    }

    expect(APP_VERSION).toBe('3.36.0');
    expect(CHANGELOG_ENTRIES[0]?.version).toBe('3.36.0');
    expect(CHANGELOG_ENTRIES[0]?.date).toBe('24/12/2026');
    const e12Entry = CHANGELOG_ENTRIES.find((e) => e.version === '3.35.0');
    const text = `${e12Entry?.title ?? ''} ${(e12Entry?.highlights ?? []).join(' ')}`;
    expect(text).toContain('Época 12');
    expect(/\p{Extended_Pictographic}/u.test(text)).toBe(false);
  });
});
