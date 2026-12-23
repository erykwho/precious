import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  PEDESTRIAN_HIT_FINE,
  SAVE_SCHEMA_VERSION,
  applyDirectionalZoneDamage,
  computeCollisionDamage,
  computeOccupantCrashTrauma,
  computeSteeringAlignmentPull,
  computeZoneWeightedHealth,
  createDefaultCarDamageZones,
  createDefaultCarState,
  getStreetPropMaterial,
  getVehicleMass,
  isEngineSputtering,
  resolveVehicleDynamicVehicleCollision,
  sanitizeBrokenProps,
} from '../src/index.js';

describe('INV-BIZ-19: Realistic Rigid-Body Vehicle Collisions, Zones, Seatbelt & Deformable Props', () => {
  it('classifies deformable urban props and vehicle mass ratios deterministically', () => {
    expect(getStreetPropMaterial('fire_hydrant')).toBe('deformable_prop');
    expect(getStreetPropMaterial('mailbox')).toBe('deformable_prop');
    expect(getStreetPropMaterial('street_sign')).toBe('deformable_prop');
    expect(getStreetPropMaterial('brick_wall')).toBe('rigid_structure');
    expect(getStreetPropMaterial('oak_tree')).toBe('rigid_structure');

    expect(getVehicleMass('delivery_truck')).toBeGreaterThan(getVehicleMass('van'));
    expect(getVehicleMass('van')).toBeGreaterThan(getVehicleMass('player_car'));
  });

  it('recalibrates low-speed scrapes vs high-speed slams and scales by obstacle material', () => {
    expect(computeCollisionDamage(0.9)).toBe(0);
    expect(computeCollisionDamage(1.19)).toBe(0);
    const lightBump = computeCollisionDamage(1.5, 'rigid_structure');
    expect(lightBump).toBeGreaterThan(0);
    expect(lightBump).toBeLessThanOrEqual(2);

    const wallCrash = computeCollisionDamage(6.5, 'rigid_structure');
    const propCrash = computeCollisionDamage(6.5, 'deformable_prop');
    expect(wallCrash).toBeGreaterThan(propCrash);
    expect(wallCrash).toBeGreaterThan(10);
  });

  it('transfers real momentum and spin-out torque between colliding vehicles', () => {
    const car = createDefaultCarState(10, 10, 0, true);
    car.vx = 6.5;
    car.vy = 0;
    car.speed = 6.5;

    const other = {
      id: 'traffic-1',
      mass: 1.0,
      x: 11.15,
      y: 10.22, // slightly off-center hit -> must produce torque/spin!
      heading: 0,
      vx: 0,
      vy: 0,
    };

    const res = resolveVehicleDynamicVehicleCollision(car, [other], 1 / 60);
    expect(res.collided).toBe(true);
    expect(res.impactSpeed).toBeGreaterThan(4);
    expect(Math.abs(car.angularVelocity)).toBeGreaterThan(0.05);
    expect(res.trafficImpulses).toBeDefined();
    expect(res.trafficImpulses!.length).toBe(1);
    expect(res.trafficImpulses![0]!.id).toBe('traffic-1');
    expect(res.trafficImpulses![0]!.dvx).toBeGreaterThan(0.5);
  });

  it('tracks directional damage zones, steering alignment pull, engine misfire, and persists in save v1', () => {
    const zones = createDefaultCarDamageZones(100);
    applyDirectionalZoneDamage(zones, 'front', 20);
    expect(zones.front).toBeLessThan(zones.rear);
    expect(zones.engine).toBeLessThan(100);
    expect(zones.windshield).toBeLessThan(100);
    expect(computeZoneWeightedHealth(zones)).toBeLessThan(100);

    // Uneven left/right damage induces deterministic alignment pull
    applyDirectionalZoneDamage(zones, 'left', 40);
    expect(computeSteeringAlignmentPull(zones)).toBeLessThan(0);

    // Severe engine damage triggers deterministic misfire
    zones.engine = 10;
    let sputtered = false;
    for (let t = 0; t < 10; t += 0.25) {
      if (isEngineSputtering(zones, t)) {
        sputtered = true;
        break;
      }
    }
    expect(sputtered).toBe(true);

    // Save/load round-trip preserves schema v1, damageZones, seatbelt, brokenProps, and unpaidFines
    const engine = new GameEngine({ seed: 'zones-save-test', enableRandomEvents: false });
    const saved = engine.serialize();
    expect(saved.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    const modified = {
      ...saved,
      inCar: true,
      carSeatbeltFastened: true,
      carDamageZones: zones,
      brokenProps: [
        { id: 'hydrant-1', kind: 'fire_hydrant' as const, tx: 12, ty: 12, dirX: 1, dirY: 0, brokenAtMinute: 5 },
      ],
      unpaidFines: PEDESTRIAN_HIT_FINE,
    };
    const loaded = GameEngine.deserialize(modified);
    const snap = loaded.getSnapshot();
    expect(snap.car.seatbeltFastened).toBe(true);
    expect(snap.car.damageZones.front).toBeCloseTo(zones.front);
    expect(snap.brokenProps.length).toBe(1);
    expect(snap.unpaidFines).toBe(PEDESTRIAN_HIT_FINE);

    // Corrupt brokenProps entries sanitized cleanly
    expect(sanitizeBrokenProps([{ id: '', kind: 'mailbox' }, null, 'bad'])).toEqual([]);
  });

  it('reduces occupant crash trauma by ~70% when seatbelt is fastened', () => {
    const unbuckled = computeOccupantCrashTrauma(7.5, false);
    const buckled = computeOccupantCrashTrauma(7.5, true);

    expect(unbuckled.healthLoss).toBeGreaterThan(15);
    expect(unbuckled.injuryKind).not.toBeNull();
    expect(buckled.healthLoss).toBeLessThan(unbuckled.healthLoss * 0.4);
    expect(buckled.dazeSeconds).toBeLessThan(unbuckled.dazeSeconds);

    const engine = new GameEngine({ seed: 'seatbelt-toggle', enableRandomEvents: false });
    const boarded = GameEngine.deserialize({ ...engine.serialize(), inCar: true });
    expect(boarded.getSnapshot().car.seatbeltFastened).toBe(false);
    expect(boarded.toggleCarSeatbelt()).toBe(true);
    expect(boarded.getSnapshot().car.seatbeltFastened).toBe(true);
  });

  it('pays accumulated traffic fines cleanly without going negative', () => {
    const engine = new GameEngine({ seed: 'fines-test', enableRandomEvents: false });
    const withFine = GameEngine.deserialize({
      ...engine.serialize(),
      unpaidFines: 75,
      needs: { health: 100, energy: 100, hunger: 100, money: 100 },
    });
    expect(withFine.payTrafficFines()).toBe(true);
    expect(withFine.getSnapshot().unpaidFines).toBe(0);
    expect(withFine.getSnapshot().player.needs.money).toBe(25);
  });
});
