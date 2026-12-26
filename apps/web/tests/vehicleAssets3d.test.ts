import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  BodyBuild,
  ParkedVehicleKind,
  VEHICLE_TIERS,
  VehicleTierId,
  generatePlayerAppearance,
} from '@precious/core';
import { createCharacterAssetLibrary3D } from '../src/engine3d/characterAssets';
import { buildDriverBust3D } from '../src/engine3d/characterBuilder3d';
import { buildDriverTorsoGeometry } from '../src/engine3d/characterGeometry';
import { disposeGroup } from '../src/engine3d/ThreeWorldRenderer';
import {
  ALL_VEHICLE_MODEL_IDS,
  VEHICLE_SPECS,
  createVehicleAssetLibrary3D,
} from '../src/engine3d/vehicleAssets3d';
import {
  createVehicleRig3D,
  disposeVehicleRig3D,
  updateVehicleRig3D,
} from '../src/engine3d/vehicleBuilder3d';

const ALL_BUILDS: BodyBuild[] = ['slim', 'average', 'broad'];
const ALL_PARKED_KINDS: ParkedVehicleKind[] = ['sedan', 'van', 'pickup', 'taxi', 'delivery_truck'];
const ALL_PLAYER_TIERS: VehicleTierId[] = VEHICLE_TIERS.map((t) => t.id);

describe('engine3d — PR 2C Sculpted Vehicles, Driver Arms, Damage Zones & Pool Safety', () => {
  it('builds ALL 5 player VehicleTierIds and ALL 5 ParkedVehicleKinds with distinct silhouettes and flush wheel grounding near y=0', () => {
    const assets = createVehicleAssetLibrary3D();
    try {
      expect(ALL_VEHICLE_MODEL_IDS.length).toBe(10);
      for (const tierId of ALL_PLAYER_TIERS) {
        expect(ALL_VEHICLE_MODEL_IDS).toContain(tierId);
      }
      for (const pk of ALL_PARKED_KINDS) {
        expect(ALL_VEHICLE_MODEL_IDS).toContain(pk);
      }

      const tierBoxes = new Map<VehicleTierId, THREE.Vector3>();
      for (const modelId of ALL_VEHICLE_MODEL_IDS) {
        const spec = VEHICLE_SPECS[modelId];
        const rig = createVehicleRig3D(modelId, 0x2563eb, assets, { plateSeed: 7 });
        try {
          rig.root.updateMatrixWorld(true);
          expect(rig.wheels.length).toBe(4);
          expect(rig.frontSteerPivots.length).toBe(2);
          expect(rig.headlightMats.length).toBe(2);
          expect(rig.taillightMats.length).toBe(2);
          expect(rig.reverseMats.length).toBe(2);

          // Verify ALL 4 tires touch local y = 0.000 within 1.5 cm tolerance
          for (let i = 0; i < rig.wheels.length; i += 1) {
            const spin = rig.wheels[i]!;
            const tire = spin.children[0] as THREE.Mesh;
            expect(tire).toBeInstanceOf(THREE.Mesh);
            tire.geometry.computeBoundingBox();
            const tireBox = tire.geometry.boundingBox!.clone().applyMatrix4(tire.matrixWorld);
            expect(
              Math.abs(tireBox.min.y),
              `${modelId} wheel[${i}] bottom (${tireBox.min.y.toFixed(4)}) should sit flush at y=0`,
            ).toBeLessThan(0.015);
            expect(Number.isFinite(tireBox.max.y)).toBe(true);
            // Verify left rim faces outward (-Z) while right rim faces outward (+Z)
            const rim = spin.children[1] as THREE.Mesh;
            const isLeft = i === 0 || i === 2;
            expect(rim.rotation.y).toBeCloseTo(isLeft ? Math.PI : 0, 5);
          }

          // Verify non-NaN geometry bounds across body shell
          const proto = assets.getPrototype(modelId);
          expect(proto.lowerShell.userData.shared).toBe(true);
          proto.lowerShell.computeBoundingBox();
          const b = proto.lowerShell.boundingBox!;
          expect(Number.isFinite(b.min.x) && Number.isFinite(b.max.x)).toBe(true);
          expect(b.max.x - b.min.x).toBeGreaterThan(2.5);

          // Special attachments exist on taxi & delivery truck
          if (modelId === 'taxi') {
            expect(proto.taxiSignBox).toBeDefined();
            expect(proto.taxiSignFace).toBeDefined();
            expect(proto.taxiChecker).toBeDefined();
          }
          if (modelId === 'delivery_truck') {
            expect(proto.cargoBox).toBeDefined();
            expect(proto.cargoShutter).toBeDefined();
            expect(proto.cargoReflectors).toBeDefined();
          }

          if (ALL_PLAYER_TIERS.includes(modelId as VehicleTierId)) {
            const fullBox = new THREE.Box3().setFromObject(rig.body);
            const size = new THREE.Vector3();
            fullBox.getSize(size);
            tierBoxes.set(modelId as VehicleTierId, size);
            // Verify positive dimensions matching spec roughly
            expect(size.x).toBeGreaterThan(spec.len * 0.9);
            expect(size.y).toBeGreaterThan(spec.roofY * 0.72);
          }
        } finally {
          disposeVehicleRig3D(rig);
        }
      }

      // Every player tier must have distinct physical dimensions (length/height/width)
      const sigs = new Set<string>();
      for (const [tierId, sz] of tierBoxes.entries()) {
        const sig = `${sz.x.toFixed(2)}x${sz.y.toFixed(2)}x${sz.z.toFixed(2)}`;
        expect(sigs.has(sig), `Tier ${tierId} shares identical bounds ${sig}`).toBe(false);
        sigs.add(sig);
      }
      expect(sigs.size).toBe(5);
    } finally {
      assets.dispose();
    }
  });

  it('replaces armless driver shoulder ball-stumps with continuous sleeved arms and gripping hands', () => {
    const charAssets = createCharacterAssetLibrary3D();
    try {
      for (const build of ALL_BUILDS) {
        const geo = buildDriverTorsoGeometry(build);
        geo.computeBoundingBox();
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        const box = geo.boundingBox!;

        // Sleeved arms + forearms must reach far forward toward steering wheel (+X >= 0.28m)
        expect(box.max.x, `${build} driver torso must extend arms forward`).toBeGreaterThan(0.28);

        // Ensure NO isolated gap between shoulder torso (x ~ 0.0..0.12) and forward arm sleeves
        let shoulderBandCount = 0;
        let elbowBandCount = 0;
        let wristBandCount = 0;
        for (let i = 0; i < pos.count; i += 1) {
          const x = pos.getX(i);
          const z = Math.abs(pos.getZ(i));
          if (z > 0.14) {
            if (x >= -0.02 && x <= 0.09) shoulderBandCount += 1;
            if (x > 0.09 && x <= 0.21) elbowBandCount += 1;
            if (x > 0.21) wristBandCount += 1;
          }
        }
        expect(shoulderBandCount).toBeGreaterThan(10);
        expect(elbowBandCount).toBeGreaterThan(10);
        expect(wristBandCount).toBeGreaterThan(10);
        geo.dispose();
      }

      // Seated driver rig includes a GPU-skinned SkinnedMesh bound to a Skeleton posed in 'drive'
      const bust = buildDriverBust3D(generatePlayerAppearance('driver-check'), charAssets);
      let skinnedCount = 0;
      bust.traverse((c) => {
        if (c instanceof THREE.SkinnedMesh && c.skeleton instanceof THREE.Skeleton) {
          skinnedCount += 1;
        }
      });
      expect(skinnedCount).toBeGreaterThanOrEqual(1);
      (bust.userData.dispose as (() => void) | undefined)?.();
    } finally {
      charAssets.dispose();
    }
  });

  it('reacts cleanly to steering, wheel spin, groundY, lights, cockpit hide, and ALL 6 damage zones', () => {
    const assets = createVehicleAssetLibrary3D();
    const rig = createVehicleRig3D('compact_sedan', 0x2563eb, assets);
    try {
      // Healthy baseline
      updateVehicleRig3D(rig, {
        x: 10,
        y: 12,
        groundY: 0.14,
        heading: Math.PI / 2,
        steeringAngle: 0.25,
        wheelSpinPhase: 1.4,
        pitch: 0,
        roll: 0,
        headlightsOn: true,
        brakeLightsOn: true,
        reverseLightsOn: true,
        hasDriver: true,
        carHealth: 100,
        damageZones: { front: 100, rear: 100, left: 100, right: 100, engine: 100, windshield: 100 },
      });
      expect(rig.root.position.y).toBeCloseTo(0.14, 5);
      expect(rig.frontSteerPivots[0]!.rotation.y).toBeCloseTo(-0.25, 5);
      expect(rig.wheels[0]!.rotation.z).toBeCloseTo(-1.4, 5);
      expect(rig.hoodPivot.rotation.z).toBe(0);
      expect(rig.frontBumperPivot.rotation.x).toBe(0);
      expect(rig.rearBumperPivot.rotation.x).toBe(0);
      expect(rig.scuffLeftMat.opacity).toBe(0);
      expect(rig.scuffRightMat.opacity).toBe(0);
      expect(rig.windshieldCrackMat.opacity).toBe(0);
      expect(rig.headlightMats[0]!.emissiveIntensity).toBeCloseTo(2.05, 2);
      expect(rig.taillightMats[0]!.emissiveIntensity).toBeCloseTo(2.15, 2);
      expect(rig.reverseMats[0]!.emissiveIntensity).toBeCloseTo(2.2, 2);

      // Severe directional damage across front/engine/rear/left/windshield (right intact)
      updateVehicleRig3D(rig, {
        x: 10,
        y: 12,
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: true,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        carHealth: 35,
        damageZones: { front: 22, rear: 25, left: 20, right: 98, engine: 28, windshield: 20 },
      });
      expect(rig.hoodPivot.rotation.z).toBeGreaterThan(0.08); // Hood popped upward!
      expect(rig.frontBumperPivot.rotation.x).toBeGreaterThan(0.04); // Front bumper sagged!
      expect(rig.rearBumperPivot.rotation.x).toBeLessThan(-0.04); // Rear bumper sagged!
      expect(rig.headlightMats[0]!.emissiveIntensity).toBeLessThan(0.5); // Shattered left headlight
      expect(rig.taillightMats[0]!.emissiveIntensity).toBeLessThan(0.4); // Cracked left taillight
      expect(rig.scuffLeftMat.opacity).toBeGreaterThan(0.3);
      expect(rig.scuffRightMat.opacity).toBe(0); // Intact right side stays clean
      expect(rig.leftMirrorPivot.rotation.x).toBeLessThan(-0.15);
      expect(rig.rightMirrorPivot.rotation.x).toBe(0);
      expect(rig.windshieldCrackMat.opacity).toBeGreaterThan(0.5);

      // Cockpit mode cleanly hides exterior body
      updateVehicleRig3D(rig, {
        x: 10,
        y: 12,
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        hideRoofForCockpit: true,
      });
      expect(rig.body.visible).toBe(false);
    } finally {
      disposeVehicleRig3D(rig);
      assets.dispose();
    }
  });

  it('disposes per-instance materials safely WITHOUT touching shared pool assets', () => {
    const assets = createVehicleAssetLibrary3D();
    const proto = assets.getPrototype('sport_coupe');
    const sharedGeoSpy = vi.spyOn(proto.lowerShell, 'dispose');
    const sharedTireGeoSpy = vi.spyOn(proto.tireGeo, 'dispose');
    const sharedTrimMatSpy = vi.spyOn(assets.trimMat, 'dispose');
    const sharedGlassMatSpy = vi.spyOn(assets.glassMat, 'dispose');

    const rig = createVehicleRig3D('sport_coupe', 0xb91c1c, assets);
    const paintMatSpy = vi.spyOn(rig.bodyPaintMat, 'dispose');
    const hlMatSpy = vi.spyOn(rig.headlightMats[0]!, 'dispose');

    // Evicting via disposeVehicleRig3D and disposeGroup must free ONLY instance materials
    disposeVehicleRig3D(rig);
    disposeGroup(rig.root);

    // disposeVehicleRig3D + disposeGroup (traversing lowerShell, hoodMesh, roofPillars) both call idempotent dispose
    expect(paintMatSpy).toHaveBeenCalled();
    expect(hlMatSpy).toHaveBeenCalledTimes(2);
    expect(sharedGeoSpy).not.toHaveBeenCalled();
    expect(sharedTireGeoSpy).not.toHaveBeenCalled();
    expect(sharedTrimMatSpy).not.toHaveBeenCalled();
    expect(sharedGlassMatSpy).not.toHaveBeenCalled();

    // Library disposal frees shared GPU buffers once
    assets.dispose();
    expect(sharedGeoSpy).toHaveBeenCalledTimes(1);
    expect(sharedTireGeoSpy).toHaveBeenCalledTimes(1);
    expect(sharedTrimMatSpy).toHaveBeenCalledTimes(1);
    expect(sharedGlassMatSpy).toHaveBeenCalledTimes(1);
    expect(assets.isDisposed()).toBe(true);
  });
});
