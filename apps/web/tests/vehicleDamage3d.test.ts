import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createVehicleAssetLibrary3D, VEHICLE_SPECS } from '../src/engine3d/vehicleAssets3d';
import {
  computeVehicleBodyRollRad,
  createVehicleRig3D,
  disposeVehicleRig3D,
  updateVehicleRig3D,
} from '../src/engine3d/vehicleBuilder3d';
import {
  applyVehicleVertexDents,
  hasAnyDentDamage,
  quantizeDamageZones,
} from '../src/engine3d/vehicleDamage3d';

describe('engine3d — Epoch 6 PR 6B Procedural Vehicle Damage, Dents & Roll Sign', () => {
  it('quantizes damage zones in 5% steps and preserves 100% shared GPU buffers for undamaged cars', () => {
    const assets = createVehicleAssetLibrary3D();
    const proto = assets.getPrototype('compact_sedan');
    const rigA = createVehicleRig3D('compact_sedan', 0x2563eb, assets);
    const rigB = createVehicleRig3D('compact_sedan', 0xdc2626, assets);
    try {
      expect(quantizeDamageZones({ front: 98, rear: 99, left: 100, right: 98, engine: 100, windshield: 100 }).key).toBe(
        '100:100:100:100:100:100',
      );
      expect(hasAnyDentDamage({ front: 95, rear: 95, left: 95, right: 95, engine: 95, windshield: 50 })).toBe(false);
      expect(hasAnyDentDamage({ front: 88, rear: 100, left: 100, right: 100, engine: 100, windshield: 100 })).toBe(true);

      // Update both undamaged cars: zero cloning, shared prototype buffers stay untouched!
      updateVehicleRig3D(rigA, {
        x: 6,
        y: 12,
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: false,
        carHealth: 100,
        damageZones: { front: 98, rear: 99, left: 100, right: 100, engine: 98, windshield: 100 },
        sharedAssets: assets,
      });
      updateVehicleRig3D(rigB, {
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
        hasDriver: false,
        carHealth: 100,
        sharedAssets: assets,
      });
      expect(rigA.damageDentState.clonedForDamage).toBe(false);
      expect(rigB.damageDentState.clonedForDamage).toBe(false);
      expect(rigA.damageRefs.lowerShellMesh.geometry).toBe(proto.lowerShell);
      expect(rigB.damageRefs.lowerShellMesh.geometry).toBe(proto.lowerShell);
      expect(rigA.damageRefs.lowerShellMesh.geometry.userData.shared).toBe(true);
    } finally {
      disposeVehicleRig3D(rigA);
      disposeVehicleRig3D(rigB);
      assets.dispose();
    }
  });

  it('lazily clones & dents vertices on front/rear/side impact without corrupting shared buffers or unchanged 5% steps', () => {
    const assets = createVehicleAssetLibrary3D();
    const proto = assets.getPrototype('compact_sedan');
    const intactPositions = new Float32Array(
      (proto.lowerShell.getAttribute('position') as THREE.BufferAttribute).array as Float32Array,
    );
    const sharedGeoDisposeSpy = vi.spyOn(proto.lowerShell, 'dispose');
    const rig = createVehicleRig3D('compact_sedan', 0x2563eb, assets);
    try {
      const spec = VEHICLE_SPECS.compact_sedan;
      const didRun1 = applyVehicleVertexDents(rig.damageDentState, rig.damageRefs, spec, {
        front: 35,
        rear: 35,
        left: 35,
        right: 95,
        engine: 35,
        windshield: 50,
      });
      expect(didRun1).toBe(true);
      expect(rig.damageDentState.clonedForDamage).toBe(true);
      expect(rig.damageRefs.lowerShellMesh.geometry).not.toBe(proto.lowerShell);
      expect(rig.damageRefs.lowerShellMesh.geometry.userData.shared).toBe(false);

      // Same 5% bucket (35 -> 36 rounds to 35): zero redundant recomputation!
      const didRunSameBucket = applyVehicleVertexDents(rig.damageDentState, rig.damageRefs, spec, {
        front: 36,
        rear: 34,
        left: 35,
        right: 95,
        engine: 35,
        windshield: 50,
      });
      expect(didRunSameBucket).toBe(false);

      // Verify vertices visibly deformed on cloned mesh while shared prototype stayed 100% pristine!
      const deformedArr = (rig.damageRefs.lowerShellMesh.geometry.getAttribute('position') as THREE.BufferAttribute)
        .array as Float32Array;
      const sharedAfterArr = (proto.lowerShell.getAttribute('position') as THREE.BufferAttribute)
        .array as Float32Array;
      let maxDelta = 0;
      for (let i = 0; i < deformedArr.length; i += 1) {
        maxDelta = Math.max(maxDelta, Math.abs(deformedArr[i]! - intactPositions[i]!));
        expect(sharedAfterArr[i]).toBe(intactPositions[i]);
      }
      expect(maxDelta).toBeGreaterThan(0.12);

      // Disposal frees cloned geo and NEVER disposes shared prototype!
      const clonedDisposeSpy = vi.spyOn(rig.damageRefs.lowerShellMesh.geometry, 'dispose');
      disposeVehicleRig3D(rig);
      expect(clonedDisposeSpy).toHaveBeenCalledTimes(1);
      expect(sharedGeoDisposeSpy).not.toHaveBeenCalled();
    } finally {
      assets.dispose();
    }
  });

  it('pops trunk & hood ajar, tilts plates, detaches bumpers < 12%, darkens lamps, squats flat tires, and fixes outward roll sign', () => {
    // Outward body roll & damage tilt sign checks
    // Turning right (+roll) leans roof outward left (negative rotation.x)
    expect(computeVehicleBodyRollRad(1.0, 100, 100)).toBeLessThan(-0.05);
    expect(computeVehicleBodyRollRad(-1.0, 100, 100)).toBeGreaterThan(0.05);
    // Left side damaged (leftHp=20, rightHp=100) sags down on left (negative rotation.x)
    expect(computeVehicleBodyRollRad(0, 20, 100)).toBeLessThan(-0.02);
    expect(computeVehicleBodyRollRad(0, 100, 20)).toBeGreaterThan(0.02);

    const assets = createVehicleAssetLibrary3D();
    const rig = createVehicleRig3D('compact_sedan', 0x2563eb, assets);
    try {
      // Mid-crash (55% HP rear/front -> unmistakable damage even from rear chase cam!)
      updateVehicleRig3D(rig, {
        x: 10,
        y: 12,
        heading: 0,
        steeringAngle: 0,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0.8,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        carHealth: 55,
        damageZones: { front: 55, rear: 55, left: 55, right: 100, engine: 55, windshield: 70 },
        tireHealth: [0, 100, 100, 100],
        headlightDamaged: [true, false],
        taillightDamaged: [true, false],
        simTime: 1.0,
        sharedAssets: assets,
      });

      expect(rig.body.rotation.x).toBeLessThan(-0.05); // Outward roll + left sag + FL flat tire!
      expect(rig.body.position.y).toBeLessThan(-0.015); // Flat tire squat
      expect(rig.wheelSteerPivots[0]!.rotation.x).toBeGreaterThan(0.08); // FL camber tilt
      expect(rig.tireMeshes[0]!.scale.y).toBeLessThan(0.9);
      expect(rig.trunkPivot).not.toBeNull();
      expect(rig.trunkPivot!.rotation.z).toBeLessThan(-0.04); // Trunk popped UP ajar!
      expect(rig.hoodPivot.rotation.z).toBeGreaterThan(0.04);
      expect(rig.scuffRearMat.opacity).toBeGreaterThan(0.25); // Visible from rear 3P chase cam!
      expect(rig.scuffFrontMat.opacity).toBeGreaterThan(0.25);
      expect(rig.scuffHoodMat.opacity).toBeGreaterThan(0.2);
      expect(rig.plateRearMesh.rotation.x).toBeLessThan(-0.03); // Tilted rear plate
      expect(rig.headlightMats[0]!.emissiveIntensity).toBe(0); // Daytime broken cavity
      expect(rig.taillightMats[0]!.emissiveIntensity).toBe(0);
      expect(rig.frontBumperPivot.visible).toBe(true);
      expect(rig.rearBumperPivot.visible).toBe(true);

      // Extreme wreck (< 12% front/rear): bumpers detach completely + hazards blink deterministically!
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
        hasDriver: false,
        carHealth: 10,
        damageZones: { front: 8, rear: 6, left: 15, right: 20, engine: 10, windshield: 10 },
        hazardLightsOn: true,
        isCrashed: true,
        simTime: 0.0,
        sharedAssets: assets,
      });
      expect(rig.frontBumperPivot.visible).toBe(false);
      expect(rig.rearBumperPivot.visible).toBe(false);
      expect(rig.turnSignalLeftMat.emissiveIntensity).toBeGreaterThan(1.5);
      expect(rig.turnSignalRightMat.emissiveIntensity).toBeGreaterThan(1.5);

      // Off phase of hazard blink (deterministic via simTime)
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
        hasDriver: false,
        carHealth: 10,
        damageZones: { front: 8, rear: 6, left: 15, right: 20, engine: 10, windshield: 10 },
        hazardLightsOn: true,
        isCrashed: true,
        simTime: 0.5,
        sharedAssets: assets,
      });
      expect(rig.turnSignalLeftMat.emissiveIntensity).toBeLessThan(0.2);
      expect(rig.turnSignalRightMat.emissiveIntensity).toBeLessThan(0.2);
    } finally {
      disposeVehicleRig3D(rig);
      assets.dispose();
    }
  });

  it('toggles LOD1 amber turn-signal meshes cleanly on dynamic vehicles, omits them on staticParked cars, and freezes on pause (INV-SIM-01)', () => {
    const assets = createVehicleAssetLibrary3D();
    const dynamicRig = createVehicleRig3D('compact_sedan', 0x2563eb, assets, { isTraffic: true });
    const parkedRig = createVehicleRig3D('compact_sedan', 0x2563eb, assets, { staticParked: true });
    try {
      expect(parkedRig.lod1TurnLeftMesh).toBeUndefined();
      expect(parkedRig.lod1TurnRightMesh).toBeUndefined();
      expect(dynamicRig.lod1TurnLeftMesh).toBeDefined();
      expect(dynamicRig.lod1TurnRightMesh).toBeDefined();
      // Hidden by default -> 0 extra draw calls when not signaling
      expect(dynamicRig.lod1TurnLeftMesh!.visible).toBe(false);
      expect(dynamicRig.lod1TurnRightMesh!.visible).toBe(false);
      expect(dynamicRig.lod1TurnLeftMesh!.material).toBe(assets.sharedTurnSignalOnMat);

      // Left turn signal ON phase (simTime = 0.0 -> blinkOn = true)
      updateVehicleRig3D(dynamicRig, {
        x: 10,
        y: 12,
        heading: 0,
        steeringAngle: 0.2,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        turnSignal: 'left',
        simTime: 0.0,
        paused: false,
        sharedAssets: assets,
      });
      expect(dynamicRig.lod1TurnLeftMesh!.visible).toBe(true);
      expect(dynamicRig.lod1TurnRightMesh!.visible).toBe(false);

      // Pause freeze: identical simTime keeps LOD1 blinker state frozen bit-for-bit
      updateVehicleRig3D(dynamicRig, {
        x: 10,
        y: 12,
        heading: 0,
        steeringAngle: 0.2,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        turnSignal: 'left',
        simTime: 0.0,
        paused: true,
        sharedAssets: assets,
      });
      expect(dynamicRig.lod1TurnLeftMesh!.visible).toBe(true);

      // OFF phase (simTime = 0.5 -> Math.floor(1.2) % 2 === 1 -> blinkOn = false)
      updateVehicleRig3D(dynamicRig, {
        x: 10,
        y: 12,
        heading: 0,
        steeringAngle: 0.2,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        turnSignal: 'left',
        simTime: 0.5,
        paused: false,
        sharedAssets: assets,
      });
      expect(dynamicRig.lod1TurnLeftMesh!.visible).toBe(false);
      expect(dynamicRig.lod1TurnRightMesh!.visible).toBe(false);

      // Right turn signal ON phase
      updateVehicleRig3D(dynamicRig, {
        x: 10,
        y: 12,
        heading: 0,
        steeringAngle: -0.2,
        wheelSpinPhase: 0,
        pitch: 0,
        roll: 0,
        headlightsOn: false,
        brakeLightsOn: false,
        reverseLightsOn: false,
        hasDriver: true,
        turnSignal: 'right',
        simTime: 0.9,
        paused: false,
        sharedAssets: assets,
      });
      expect(dynamicRig.lod1TurnLeftMesh!.visible).toBe(false);
      expect(dynamicRig.lod1TurnRightMesh!.visible).toBe(true);
    } finally {
      disposeVehicleRig3D(dynamicRig);
      disposeVehicleRig3D(parkedRig);
      assets.dispose();
    }
  });
});
