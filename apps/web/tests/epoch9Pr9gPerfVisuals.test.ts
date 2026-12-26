import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WorldMap, generatePlayerAppearance, getStreetPropMaterial } from '@precious/core';
import { buildChunkBuildings3D } from '../src/engine3d/buildingBuilder';
import { createCharacterAssetLibrary3D } from '../src/engine3d/characterAssets';
import { createCharacterRig3D, disposeCharacterRig3D } from '../src/engine3d/characterBuilder3d';
import { computeMenuShowcasePose } from '../src/engine3d/menuShowcase';
import {
  KeyedPassMetricsTracker,
  PARKED_CAR_SHADOW_DIST_M,
} from '../src/engine3d/perfScheduler';
import { buildChunkStreetscape3D } from '../src/engine3d/streetscapeBuilder3d';
import { createVehicleAssetLibrary3D } from '../src/engine3d/vehicleAssets3d';
import { createVehicleRig3D, disposeVehicleRig3D } from '../src/engine3d/vehicleBuilder3d';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';

function dotToForwardXZ(
  pose: ReturnType<typeof computeMenuShowcasePose>,
  wx: number,
  wz: number,
): number {
  const fx = pose.target.x - pose.position.x;
  const fz = pose.target.z - pose.position.z;
  const fl = Math.hypot(fx, fz);
  return ((wx - pose.position.x) * fx + (wz - pose.position.z) * fz) / Math.max(1e-6, fl);
}

describe('Epoch 9 PR 9G — batching, shadow casters, keyed pass telemetry, shader & visual fixes', () => {
  it('keeps streetlamp:88 and neighbor_house:3,21 behind the MainMenu showcase lens across the entire orbit', () => {
    for (let i = 0; i <= 40; i += 1) {
      const t = (i / 40) * 60;
      const desk = computeMenuShowcasePose(t, 1280 / 720);
      const mob = computeMenuShowcasePose(t, 390 / 844);

      // streetlamp:88 sits at tile (5, 16) = world (10, 32)
      expect(dotToForwardXZ(desk, 10, 32)).toBeLessThan(0);
      // neighbor_house:3,21 fascia sits at world (15.55, 40.45)
      expect(dotToForwardXZ(desk, 15.55, 40.45)).toBeLessThan(0);
      expect(dotToForwardXZ(mob, 15.55, 40.45)).toBeLessThan(0);
    }
  });

  it('keys non-shadow pass baselines by (mode, visibleChunks, yawBucket) without cross-view contamination', () => {
    const tracker = new KeyedPassMetricsTracker(8);
    const kIso = KeyedPassMetricsTracker.buildKey('isometric', 9, 0.78);
    const kCockpit = KeyedPassMetricsTracker.buildKey('first_person', 14, 1.57);

    // Non-shadow baseline for isometric
    expect(tracker.record(kIso, false, 300, 90_000)).toEqual({
      mainCalls: 300,
      shadowCalls: 0,
      mainTris: 90_000,
      shadowTris: 0,
    });

    // Shadow frame in cockpit with NO cockpit baseline must NOT subtract isometric's 300
    expect(tracker.record(kCockpit, true, 520, 140_000)).toEqual({
      mainCalls: 520,
      shadowCalls: 0,
      mainTris: 140_000,
      shadowTris: 0,
    });

    // Record cockpit baseline, then shadow frame cleanly isolates shadow delta
    tracker.record(kCockpit, false, 410, 105_000);
    expect(tracker.record(kCockpit, true, 540, 138_000)).toEqual({
      mainCalls: 410,
      shadowCalls: 130,
      mainTris: 105_000,
      shadowTris: 33_000,
    });

    expect(PARKED_CAR_SHADOW_DIST_M).toBe(32);
  });

  it('tunes chromeMat below selective bloom threshold and removes canvas CSS blur from App.tsx', async () => {
    const assets = createVehicleAssetLibrary3D();
    try {
      expect(assets.chromeMat.roughness).toBeGreaterThanOrEqual(0.3);
      expect(assets.chromeMat.metalness).toBeLessThanOrEqual(0.78);
      expect(assets.chromeMat.envMapIntensity).toBeLessThanOrEqual(0.65);
    } finally {
      assets.dispose();
    }

    const fsModuleName = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsModuleName)) as {
      readFileSync: (path: URL, enc: string) => string;
    };
    const appSource = [
      fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'),
      fs.readFileSync(new URL('../src/hooks/useGameLoop.ts', import.meta.url), 'utf8'),
      fs.readFileSync(new URL('../src/ui/GameplayModalLayer.tsx', import.meta.url), 'utf8'),
    ].join('\n');
    expect(appSource).not.toContain('crashBlurPx');
    expect(appSource).not.toContain('filter: `blur(');
    expect(appSource).toContain('crash-daze-overlay');
    expect(appSource).toContain('handleVisibilityResume');
  });

  it('trims NPC and LOD0 vehicle shadow casters to core silhouette meshes', () => {
    const charAssets = createCharacterAssetLibrary3D();
    const vehAssets = createVehicleAssetLibrary3D();
    const charRig = createCharacterRig3D(generatePlayerAppearance('pr9g-shadow-npc'), charAssets, 1);
    const vehRig = createVehicleRig3D('utility_pickup', 0x3b82f6, vehAssets);
    try {
      let npcCasters = 0;
      charRig.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.castShadow) npcCasters += 1;
      });
      expect(npcCasters).toBeLessThanOrEqual(5);
      expect(npcCasters).toBeGreaterThanOrEqual(1);

      let vehCasters = 0;
      vehRig.lod0Group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.castShadow) vehCasters += 1;
      });
      expect(vehCasters).toBeLessThanOrEqual(4);
      expect(vehCasters).toBeGreaterThanOrEqual(2);
    } finally {
      disposeCharacterRig3D(charRig);
      disposeVehicleRig3D(vehRig);
      charAssets.dispose();
      vehAssets.dispose();
    }
  });

  it('batches non-cutaway enterable building geometry per chunk and instances deformable streetscape props with sentinel handles', () => {
    const world = new WorldMap('pr9g-batch-seed');
    const chunk = world.getChunk(0, 0);
    const lib = createWorldMaterialLibrary3D(1, false);
    try {
      const buildings = buildChunkBuildings3D(chunk, lib);
      expect(buildings.length).toBeGreaterThan(0);
      expect(buildings[0]!.root.getObjectByName('ChunkStaticBuildings')).toBeDefined();

      // Player home retains cutaway walls for Isometric interior cutaway
      const home = buildings.find((b) => b.footprint.kind === 'player_home');
      expect(home).toBeDefined();
      expect(home!.cutawayWalls.length).toBeGreaterThan(0);

      // Streetscape preserves propMeshMap handles for every deformable prop while instancing repeating kinds
      const street = buildChunkStreetscape3D(chunk, lib);
      let instancedCount = 0;
      street.group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) instancedCount += 1;
      });
      expect(instancedCount).toBeGreaterThan(5);
      for (const p of chunk.streetProps) {
        if (getStreetPropMaterial(p.kind) === 'deformable_prop') {
          expect(street.propMeshMap.has(p.id)).toBe(true);
        }
      }
    } finally {
      lib.dispose();
    }
  });
});
