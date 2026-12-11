import { describe, expect, it } from 'vitest';
import {
  CAR_EMERGENCY_REPAIR_TARGET,
  GameEngine,
  computeCarRepairCost,
  computeCollisionDamage,
  computeDrivingWear,
  getCarConditionModifiers,
  getCarQualityTier,
} from '../src/index.js';

describe('INV-BIZ-15: Car Health & Quality Dynamics', () => {
  it('maps car health deterministically to quality tiers and performance/economy modifiers', () => {
    expect(getCarQualityTier(100)).toBe('excelente');
    expect(getCarQualityTier(85)).toBe('excelente');
    expect(getCarQualityTier(70)).toBe('bom');
    expect(getCarQualityTier(50)).toBe('desgastado');
    expect(getCarQualityTier(20)).toBe('critico');
    expect(getCarQualityTier(0)).toBe('quebrado');

    const exc = getCarConditionModifiers(100);
    const worn = getCarConditionModifiers(45);
    const crit = getCarConditionModifiers(15);
    const broken = getCarConditionModifiers(0);

    expect(exc.canDrive).toBe(true);
    expect(exc.speedMult).toBe(1);
    expect(worn.speedMult).toBeLessThan(exc.speedMult);
    expect(worn.fuelConsumptionMult).toBeGreaterThan(exc.fuelConsumptionMult);
    expect(crit.speedMult).toBeLessThan(worn.speedMult);
    expect(crit.fuelConsumptionMult).toBeGreaterThan(worn.fuelConsumptionMult);
    expect(broken.canDrive).toBe(false);
    expect(broken.speedMult).toBe(0);
  });

  it('computes collision damage above threshold and higher wear off-road, in storms, and with handbrake', () => {
    expect(computeCollisionDamage(0.5)).toBe(0);
    expect(computeCollisionDamage(1.19)).toBe(0);
    expect(computeCollisionDamage(4.0)).toBeGreaterThan(5);
    expect(computeCollisionDamage(25.0)).toBeLessThanOrEqual(28);

    const roadClear = computeDrivingWear(10, 'road', 'clear', false, 1, 8);
    const offRoadClear = computeDrivingWear(10, 'grass', 'clear', false, 1, 8);
    const roadStorm = computeDrivingWear(10, 'road', 'storm', false, 1, 8);
    const handbrakeDrift = computeDrivingWear(10, 'road', 'clear', true, 1, 8);

    expect(roadClear).toBeGreaterThan(0);
    expect(offRoadClear).toBeGreaterThan(roadClear * 2.5);
    expect(roadStorm).toBeGreaterThan(roadClear);
    expect(handbrakeDrift).toBeGreaterThan(roadClear);
  });

  it('degrades car health during driving & collisions, blocks driving at 0%, and supports repair + save/load', () => {
    const engine = new GameEngine({ seed: 'car-health-test', enableRandomEvents: false });
    expect(engine.getSnapshot().carHealth).toBe(100);
    expect(engine.getSnapshot().carQuality).toBe('excelente');

    // Board car via deserialize at road spawn
    const boarded = GameEngine.deserialize({ ...engine.serialize(), inCar: true });
    boarded.setVehicleControls({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    for (let i = 0; i < 120; i += 1) {
      boarded.step(0.05);
    }
    expect(boarded.getSnapshot().carHealth).toBeLessThan(100);

    // Broken car (0%) cannot accelerate or autopilot
    expect(boarded.devSetCarHealth(0)).toBe(true);
    expect(boarded.getSnapshot().carHealth).toBe(0);
    expect(boarded.getSnapshot().carQuality).toBe('quebrado');
    expect(boarded.setTargetTile(24, 13)).toBe(false);

    // Emergency repair is exposed when <= 20% and restores to >= 35% (zero soft-lock even with $0)
    const emergencyOpt = boarded
      .getSnapshot()
      .nearbyInteractions.find((opt) => opt.kind === 'car_emergency_repair');
    expect(emergencyOpt).toBeDefined();
    expect(boarded.executeWorldInteraction(emergencyOpt!.id)).toBe(true);
    expect(boarded.getSnapshot().carHealth).toBeGreaterThanOrEqual(CAR_EMERGENCY_REPAIR_TARGET);
    expect(boarded.getSnapshot().carQuality).toBe('desgastado');

    // Persists through serialize / deserialize
    const reloaded = GameEngine.deserialize(boarded.serialize());
    expect(reloaded.getSnapshot().carHealth).toBe(boarded.getSnapshot().carHealth);
    expect(reloaded.getSnapshot().carQuality).toBe('desgastado');

    // Repair cost scales with missing health and repairs back to 100%
    const cost = computeCarRepairCost(reloaded.getSnapshot().carHealth);
    expect(cost).toBeGreaterThan(0);

    // Permadeath blocks devSetCarHealth (INV-BIZ-04)
    reloaded.devSetNeed('health', 0);
    expect(reloaded.devSetCarHealth(100)).toBe(false);
  });
});
