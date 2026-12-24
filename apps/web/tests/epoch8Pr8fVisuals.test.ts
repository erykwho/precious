import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createDefaultCarState, generatePlayerAppearance } from '@precious/core';
import {
  CHASE_CAM_WALL_MARGIN_M,
  clampVehicleChaseCameraAgainstObstacles,
} from '../src/engine3d/cameraController';
import {
  createCarCockpitRig3D,
  resolveMirrorUpdateInterval,
} from '../src/engine3d/cockpitRig3d';
import {
  BuiltChunkStreetscape,
  syncBrokenProps3D,
} from '../src/engine3d/streetscapeBuilder3d';
import {
  PLAYER_LICENSE_PLATE,
  cityIdToPlatePrefix,
  createVehicleAssetLibrary3D,
  formatMercosulPlate,
} from '../src/engine3d/vehicleAssets3d';
import type { LightingAtmosphere3D } from '../src/engine3d/lightingAtmosphere3d';

describe('Epoch 8 PR 8F — Mercosul plates, 3P Chase Cam obstacle probe, organic hydrant & cockpit polish', () => {
  it('generates distinct deterministic Mercosul plates across 20 IDs while keeping AUR-1042 unique to player', () => {
    expect(formatMercosulPlate('player', { isPlayer: true })).toBe(PLAYER_LICENSE_PLATE);
    expect(PLAYER_LICENSE_PLATE).toBe('AUR-1042');
    expect(cityIdToPlatePrefix('vila_aurora')).toBe('AUR');
    expect(cityIdToPlatePrefix('porto_sol')).toBe('PSL');
    expect(cityIdToPlatePrefix('serra_verde')).toBe('SVR');

    const plates = new Set<string>();
    for (let i = 1; i <= 20; i += 1) {
      const p = formatMercosulPlate(`traffic:traffic_${i}`);
      expect(p).toMatch(/^(AUR|PSL|SVR)[0-9][A-Z][0-9]{2}$/);
      expect(p).not.toBe(PLAYER_LICENSE_PLATE);
      expect(formatMercosulPlate(`traffic:traffic_${i}`)).toBe(p); // deterministic
      plates.add(p);
    }
    expect(plates.size).toBe(20);

    const assets = createVehicleAssetLibrary3D();
    try {
      const playerMat = assets.getPlateMatForVehicle('player', { isPlayer: true });
      const npcA = assets.getPlateMatForVehicle('traffic:traffic_1', { cityPrefix: 'PSL' });
      const npcB = assets.getPlateMatForVehicle('traffic:traffic_2', { cityPrefix: 'SVR' });
      expect(npcA).not.toBe(playerMat);
      expect(npcB).not.toBe(playerMat);
      expect(npcA).not.toBe(npcB);
      expect(assets.getPlateMatForVehicle('traffic:traffic_1', { cityPrefix: 'PSL' })).toBe(npcA);
    } finally {
      assets.dispose();
    }
  });

  it('pulls 3P Chase Cam safely in front of building walls and parked/traffic box trucks', () => {
    const carOrigin = { x: 20, y: 1.35, z: 20 }; // tile (10, 10)
    const desiredBehind = { x: 13.4, y: 2.65, z: 20 }; // 6.6m west (-X)

    // Wall at tile boundary x = 17m (tx = 8)
    const wallClamped = clampVehicleChaseCameraAgainstObstacles(carOrigin, desiredBehind, {
      parkedVehicles: [],
      isBlocked: (tx) => tx <= 8,
    });
    expect(wallClamped.x).toBeGreaterThanOrEqual(17 + CHASE_CAM_WALL_MARGIN_M - 0.05);

    // Parked delivery_truck directly behind car at tile (8, 10) -> x = 16m
    const truckClamped = clampVehicleChaseCameraAgainstObstacles(carOrigin, desiredBehind, {
      parkedVehicles: [
        { id: 'parked_truck_1', tx: 8, ty: 10, kind: 'delivery_truck', facing: 'E', color: 0xffffff },
      ],
      isBlocked: () => false,
    });
    // Truck front extends to 16 + 2.88 + 0.34 margin = 19.22m -> camera either pulls clear or lifts over roof
    const insideTruckLow = truckClamped.x < 19.2 && truckClamped.y < 2.9;
    expect(insideTruckLow).toBe(false);

    // Live traffic box truck directly behind car
    const trafficClamped = clampVehicleChaseCameraAgainstObstacles(carOrigin, desiredBehind, {
      parkedVehicles: [],
      trafficVehicles: [{ x: 8, y: 10, heading: 0, kind: 'delivery_truck' }],
      isBlocked: () => false,
    });
    const insideTrafficLow = trafficClamped.x < 19.2 && trafficClamped.y < 2.9;
    expect(insideTrafficLow).toBe(false);
  });

  it('builds organic multi-jet hydrant geyser (no funnel cone) with droplet bursts strictly frozen on pause', () => {
    const group = new THREE.Group();
    const propId = 'prop:fire_hydrant:pr8f';
    const propMap = new Map<string, THREE.Object3D>([[propId, new THREE.Group()]]);
    const sc: BuiltChunkStreetscape = {
      group,
      streetLights: [],
      streetLightBulbMat: null,
      streetLightSpillMat: null,
      streetLightSpillMeshes: [],
      trafficLights: [],
      emissiveSigns: [],
      waterJets: [],
      propMeshMap: propMap,
    };
    const spawnParticle = vi.fn();
    const fakeLighting = { spawnParticle } as unknown as LightingAtmosphere3D;
    const broken = [
      { id: propId, kind: 'fire_hydrant' as const, tx: 12, ty: 11, dirX: 1, dirY: 0, brokenAtMinute: 0 },
    ];

    syncBrokenProps3D([sc], broken, fakeLighting, 1.5, false);
    const geyser = group.getObjectByName('BrokenHydrantGeyser')!;
    expect(geyser).toBeTruthy();

    let coneCount = 0;
    geyser.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry instanceof THREE.ConeGeometry) {
        coneCount += 1;
      }
    });
    expect(coneCount).toBe(0);

    const { jetMeshes, droplets, rippleOuter, ring, plume, column } = geyser.userData as {
      jetMeshes: THREE.Mesh[];
      droplets: THREE.Mesh[];
      rippleOuter: THREE.Mesh;
      ring: THREE.Mesh;
      plume: THREE.Group;
      column: THREE.Mesh;
    };
    expect(jetMeshes.length).toBeGreaterThanOrEqual(5);
    expect(droplets.length).toBeGreaterThanOrEqual(20);
    expect(rippleOuter).toBeTruthy();

    const drop0Pos = droplets[0]!.position.clone();
    const outerScale = rippleOuter.scale.clone();
    const innerScale = ring.scale.clone();
    const plumeRot = plume.rotation.y;
    const colScale = column.scale.clone();
    const calls = spawnParticle.mock.calls.length;

    syncBrokenProps3D([sc], broken, fakeLighting, 9.75, true);
    expect(droplets[0]!.position.equals(drop0Pos)).toBe(true);
    expect(rippleOuter.scale.equals(outerScale)).toBe(true);
    expect(ring.scale.equals(innerScale)).toBe(true);
    expect(plume.rotation.y).toBe(plumeRot);
    expect(column.scale.equals(colScale)).toBe(true);
    expect(spawnParticle.mock.calls.length).toBe(calls);
  });

  it('uses sculpted rounded binnacle hood, matte anti-blowout hand material, and 4/6/0 mirror cadence', () => {
    expect(resolveMirrorUpdateInterval('high')).toBe(4);
    expect(resolveMirrorUpdateInterval('medium')).toBe(6);
    expect(resolveMirrorUpdateInterval('low')).toBe(0);

    const rig = createCarCockpitRig3D();
    try {
      const sculptedHood = rig.cabinGroup.getObjectByName('SculptedBinnacleHood');
      expect(sculptedHood).toBeTruthy();
      expect((sculptedHood as THREE.Mesh).geometry instanceof THREE.ExtrudeGeometry).toBe(true);

      // Update with pale skin and verify hand skin material prevents white specular blowout
      const car = createDefaultCarState(10, 12, 0, true, 'road');
      const app = { ...generatePlayerAppearance('pale-driver'), skinHex: 0xf0d5be };
      rig.update(car, 100, 100, 'storm', 2.0, true, { appearance: app, lightsOnFactor: 1 });

      const handMeshes: THREE.Mesh[] = [];
      let totalHandVertices = 0;
      rig.steeringWheel.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const mesh = o as THREE.Mesh;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (mat.roughness >= 0.75 && mat.envMapIntensity <= 0.35 && mat.metalness === 0) {
            handMeshes.push(mesh);
            totalHandVertices += mesh.geometry.getAttribute('position')?.count ?? 0;
          }
        }
      });
      // Palm + fingers + thumb x 2 hands are merged into 1 draw call in PR 9E (all vertices preserved!)
      expect(handMeshes.length).toBeGreaterThanOrEqual(1);
      expect(totalHandVertices).toBeGreaterThanOrEqual(600);
      for (const mesh of handMeshes) {
        const m = mesh.material as THREE.MeshStandardMaterial;
        expect(m.roughness).toBeGreaterThanOrEqual(0.78);
        expect(m.envMapIntensity).toBeLessThanOrEqual(0.35);
      }
    } finally {
      rig.dispose();
    }
  });
});
