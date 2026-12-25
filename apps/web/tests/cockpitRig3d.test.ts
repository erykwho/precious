import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  VEHICLE_TIERS,
  createDefaultCarState,
  generatePlayerAppearance,
} from '@precious/core';
import {
  COCKPIT_DEFAULT_PITCH_RAD,
  COCKPIT_HARD_BRAKE_PITCH_RAD,
  COCKPIT_METRICS,
  computeCockpitHoodBounds,
  computeCockpitHoodPopAngle,
  computeCockpitOpticalClearance,
  computeCockpitSeatDeltaY,
  computeWindshieldCrackState,
  createCarCockpitRig3D,
  formatCockpitGearLabel,
} from '../src/engine3d/cockpitRig3d';
import { createFirstPersonHandsRig } from '../src/engine3d/characterBuilder3d';

describe('engine3d — Epoch 4 PR 4B CarCockpitRig3D & 1P Portrait Framing', () => {
  it('clears binnacle eyebrow across optical axis even under hard braking and keeps gauge aspect < 0.5% stretched', () => {
    const def = computeCockpitOpticalClearance(COCKPIT_DEFAULT_PITCH_RAD);
    expect(def.frontClearanceM).toBeGreaterThan(0.06);
    expect(def.backClearanceM).toBeGreaterThan(0.05);
    expect(def.wheelToGaugeClearanceM).toBeGreaterThan(0.04);
    expect(def.gaugeAspectDistortionPct).toBeLessThan(0.5);

    const brake = computeCockpitOpticalClearance(COCKPIT_HARD_BRAKE_PITCH_RAD);
    expect(brake.frontClearanceM).toBeGreaterThan(0.03);
    expect(brake.backClearanceM).toBeGreaterThan(0.01);

    // Binnacle sits strictly flush on dash top (y = 0.94m), zero floating gap!
    expect(COCKPIT_METRICS.binnacle.floorY).toBeLessThanOrEqual(COCKPIT_METRICS.dashTopY);
    expect(COCKPIT_METRICS.aPillarBottom.y).toBeLessThanOrEqual(COCKPIT_METRICS.dashTopY);
    // Raised windshield header reduces portrait mobile black headliner band
    expect(COCKPIT_METRICS.headlinerMinY).toBeGreaterThanOrEqual(1.66);
    expect(COCKPIT_METRICS.windshield.height).toBeGreaterThanOrEqual(0.78);
  });

  it('adapts hood bounds and seat height delta across all 5 VehicleTierIds', () => {
    const sigs = new Set<string>();
    for (const tier of VEHICLE_TIERS) {
      const hb = computeCockpitHoodBounds(tier.id);
      expect(hb.length).toBeGreaterThan(0.8);
      expect(hb.width).toBeGreaterThan(1.5);
      expect(Number.isFinite(hb.baseSlopeZ)).toBe(true);
      sigs.add(`${hb.hingeX.toFixed(2)}x${hb.hingeY.toFixed(2)}x${hb.length.toFixed(2)}x${hb.width.toFixed(2)}`);
    }
    expect(sigs.size).toBe(5);
    expect(computeCockpitSeatDeltaY('compact_sedan')).toBeCloseTo(0, 4);
    expect(computeCockpitSeatDeltaY('utility_pickup')).toBeCloseTo(0.28, 4);
    expect(computeCockpitSeatDeltaY('sport_coupe')).toBeCloseTo(-0.1, 4);
  });

  it('progresses windshield cracks across 3 tiers and pops hood ajar strictly below 60% front/engine HP', () => {
    expect(computeWindshieldCrackState(100)).toEqual({ tier: 0, opacity: 0 });
    expect(computeWindshieldCrackState(82)).toEqual({ tier: 0, opacity: 0 });
    const t1 = computeWindshieldCrackState(70);
    expect(t1.tier).toBe(1);
    expect(t1.opacity).toBeGreaterThan(0.4);
    const t2 = computeWindshieldCrackState(40);
    expect(t2.tier).toBe(2);
    expect(t2.opacity).toBeGreaterThan(t1.opacity);
    const t3 = computeWindshieldCrackState(15);
    expect(t3.tier).toBe(3);
    expect(t3.opacity).toBeGreaterThan(t2.opacity);

    expect(computeCockpitHoodPopAngle(100, 100)).toBe(0);
    expect(computeCockpitHoodPopAngle(60, 60)).toBe(0);
    expect(computeCockpitHoodPopAngle(50, 90)).toBeGreaterThan(0);
    expect(computeCockpitHoodPopAngle(90, 20)).toBeGreaterThan(0.08);
    expect(computeCockpitHoodPopAngle(0, 0)).toBeCloseTo(0.16, 4);
  });

  it('constructs CarCockpitRig3D headlessly, updates tier/damage/steering/weather, and disposes cleanly', () => {
    const rig = createCarCockpitRig3D();
    expect(rig.root.visible).toBe(false);
    expect(rig.binnacleRoofY).toBe(COCKPIT_METRICS.binnacle.maxY);

    // Ensure hood retains PR 4A satin clearcoat tuning
    const hoodMesh = rig.hoodPivot.children[0] as THREE.Mesh;
    const hoodMat = hoodMesh.material as THREE.MeshPhysicalMaterial;
    expect(hoodMat.clearcoat).toBeCloseTo(0.42, 2);
    expect(hoodMat.clearcoatRoughness).toBeCloseTo(0.34, 2);

    rig.setVehicleTier('sport_coupe', 0xb91c1c);
    expect(hoodMat.color.getHex()).toBe(0xb91c1c);
    expect(rig.getSeatDeltaY()).toBeCloseTo(-0.1, 4);
    expect(rig.cabinGroup.position.y).toBeCloseTo(-0.1, 4);

    const car = createDefaultCarState(10, 12, 0, true, 'road');
    car.steeringAngle = 0.25;
    car.handbrakeActive = true;
    car.damageZones.front = 30;
    car.damageZones.windshield = 30;

    rig.update(car, 72, 35, 'storm', 2.0, true, {
      appearance: generatePlayerAppearance('cockpit-driver'),
      lightsOnFactor: 1,
      skyZenithHex: 0x050c20,
      skyHorizonHex: 0x132444,
      cityName: 'Porto Sol',
      clockText: '23:15',
      hasTrafficBehind: true,
    });
    expect(rig.root.visible).toBe(true);
    expect(rig.steeringWheel.rotation.x).toBeCloseTo(0.25 * 4.4, 4);
    expect(rig.hoodPivot.rotation.z).toBeGreaterThan(0.05);

    const disposeGeoSpy = vi.spyOn(hoodMesh.geometry, 'dispose');
    const disposeMatSpy = vi.spyOn(hoodMat, 'dispose');
    rig.dispose();
    expect(disposeGeoSpy).toHaveBeenCalledTimes(1);
    expect(disposeMatSpy).toHaveBeenCalledTimes(1);
  });

  it('narrows FirstPersonHandsRig laterally on portrait mobile viewports (390x844)', () => {
    const app = generatePlayerAppearance('fp-portrait-hands');
    const hands = createFirstPersonHandsRig(app);
    try {
      hands.update(app, null, 0, 0, 0, true, 1280 / 720);
      expect(hands.rightHand.position.x).toBeCloseTo(0.28, 3);
      expect(hands.leftHand.position.x).toBeCloseTo(-0.28, 3);
      expect(hands.rightHand.position.y).toBeCloseTo(-0.24, 3);

      const mobileAspect = 390 / 844;
      hands.update(app, null, 0, 0, 0, true, mobileAspect);
      expect(hands.rightHand.position.x).toBeLessThan(0.18);
      expect(hands.rightHand.position.x).toBeGreaterThan(0.15);

      // Verify NDC X stays cleanly inside [-0.75, +0.75] at vFov = 96°, z = -0.48m
      const halfW = 0.48 * Math.tan(((96 * Math.PI) / 180) / 2) * mobileAspect;
      const ndcX = hands.rightHand.position.x / halfW;
      expect(Math.abs(ndcX)).toBeLessThan(0.75);
    } finally {
      hands.dispose();
    }
  });

  it('formats granular PR 6A gears (D1..D5/R/N/P), updates live RPM/temp/TPMS safely, and maintains continuous sleeves across steering angles', () => {
    const car = createDefaultCarState(10, 12, 0, true, 'road');
    car.handbrakeActive = true;
    expect(formatCockpitGearLabel(car)).toBe('P');

    car.handbrakeActive = false;
    car.speed = 0;
    expect(formatCockpitGearLabel(car)).toBe('N');

    car.speed = -1.5;
    expect(formatCockpitGearLabel(car)).toBe('R');

    car.speed = 5.0;
    for (const g of [1, 2, 3, 4, 5]) {
      car.gearIndex = g;
      expect(formatCockpitGearLabel(car)).toBe(`D${g}`);
    }
    delete car.gearIndex;
    expect(formatCockpitGearLabel(car)).toBe('D');

    const rig = createCarCockpitRig3D();
    try {
      car.rpmNormalized = 0.72;
      car.gearIndex = 3;
      car.engineTemp = 104;
      car.tireHealth = [100, 22, 100, 100];
      for (const steer of [-0.6, 0, 0.6]) {
        car.steeringAngle = steer;
        rig.update(car, 80, 75, 'clear', 1.0 + steer, true);
        const arm = rig.getArmContinuityState();
        expect(arm.leftGapM).toBeLessThan(0.005);
        expect(arm.rightGapM).toBeLessThan(0.005);
        expect(arm.leftSleeveLengthM).toBeGreaterThan(0.25);
        expect(arm.rightSleeveLengthM).toBeGreaterThan(0.25);
      }

      // Portrait mobile framing tucks right shoulder deeper behind the wheel rim while keeping continuity intact
      for (const steer of [-0.5, 0, 0.5]) {
        car.steeringAngle = steer;
        rig.update(car, 80, 75, 'clear', 2.0 + steer, true, { isPortrait: true });
        const arm = rig.getArmContinuityState();
        expect(arm.leftGapM).toBeLessThan(0.005);
        expect(arm.rightGapM).toBeLessThan(0.005);
        expect(arm.rightSleeveLengthM).toBeGreaterThan(0.25);
        expect(arm.rightCuffScaleX).toBeCloseTo(0.035 / 0.041, 4);
      }
    } finally {
      rig.dispose();
    }
  });
});
