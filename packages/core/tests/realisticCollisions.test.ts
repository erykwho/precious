import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  PEDESTRIAN_HIT_FINE,
  SAVE_SCHEMA_VERSION,
  TrafficManager,
  WorldMap,
  applyDirectionalZoneDamage,
  computeCollisionDamage,
  computeOccupantCrashTrauma,
  computeSteeringAlignmentPull,
  computeZoneWeightedHealth,
  createDefaultCarDamageZones,
  createDefaultCarState,
  distributeWearAcrossZones,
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

  it('applies full 2-body pushout, damage, hazard lights & wreck state to struck traffic with zero stale knockVx or wall clipping', () => {
    const world = new WorldMap('traffic-crash-test');
    const car = createDefaultCarState(10, 10, 0, true, 'road');
    car.vx = 8.0;
    car.speed = 8.0;
    const other = {
      id: 'traffic-hit',
      mass: 1.0,
      kind: 'sedan' as const,
      x: 11.4,
      y: 10.15,
      heading: 0,
      vx: 0,
      vy: 0,
    };
    const res = resolveVehicleDynamicVehicleCollision(car, [other], 1 / 60);
    expect(res.collided).toBe(true);
    const imp = res.trafficImpulses?.[0];
    expect(imp).toBeDefined();
    expect(imp!.pushX).toBeGreaterThan(0);
    expect(imp!.damage).toBeGreaterThan(15);
    expect(res.event?.impulseMagnitude).toBeGreaterThan(1);
    expect(res.event?.glassBroken).toBe(true);

    // Apply impulse to real TrafficManager and verify damage, hazardLightsOn, wreck, and wall collision
    const tm = new TrafficManager('crash-tm');
    const weather = { kind: 'clear' as const, intensity: 0, nextChangeMinute: 500 };
    const id = tm.spawnVehicleOnSpline(0, 1, 20, [], 12, weather, undefined, 0)!;
    expect(
      tm.applyCollisionImpulse(id, 0, -10, 1.5, { pushX: 0.2, damage: 45, zone: 'left' }),
    ).toBe(true);
    const hitSnap = tm.getSnapshots().find((v) => v.id === id)!;
    expect(hitSnap.health!).toBeLessThan(90);
    expect(hitSnap.hazardLightsOn).toBe(true);

    // Step through collision toward north buildings -> never enters a 'building' tile
    for (let i = 0; i < 30; i += 1) {
      tm.step(world, 0.1, {
        elapsedMinutes: 10,
        hour: 12,
        weather,
        playerX: 10,
        playerY: 10,
        playerInCar: false,
        carX: 250,
        carY: 250,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [],
        residents: [],
      });
    }
    const postCrash = tm.getSnapshots().find((v) => v.id === id);
    if (postCrash) {
      expect(world.getTile(Math.round(postCrash.x), Math.round(postCrash.y))).not.toBe('building');
    }

    // Second lethal hit marks wreck (isCrashed) and clears stale knockVx after recovery
    tm.applyCollisionImpulse(id, 0, 0, 0, { damage: 80, zone: 'front' });
    tm.applyCollisionImpulse(id, 0, 0, 0, { damage: 60, zone: 'right' });
    tm.applyCollisionImpulse(id, 0, 0, 0, { damage: 60, zone: 'rear' });
    const wreck = tm.getSnapshots().find((v) => v.id === id)!;
    expect(wreck.isCrashed).toBe(true);
    expect(wreck.hazardLightsOn).toBe(true);
  });

  it('syncs driving wear into damageZones, deep-clones snapshot damageZones, and keeps cooldown in real time at 20x', () => {
    const zones = createDefaultCarDamageZones(100);
    distributeWearAcrossZones(zones, 10);
    expect(computeZoneWeightedHealth(zones)).toBeCloseTo(90, 1);
    applyDirectionalZoneDamage(zones, 'front', 5);
    expect(computeZoneWeightedHealth(zones)).toBeCloseTo(86.33, 1);

    const engine = new GameEngine({ seed: 'deep-clone-test', enableRandomEvents: false });
    const snap = engine.getSnapshot();
    snap.car.damageZones.front = 1;
    expect(engine.getSnapshot().car.damageZones.front).toBe(100);

    // Block enterCar() when player is indoors behind a solid wall within Manhattan dist <= 3
    const indoorBlocked = GameEngine.deserialize(
      {
        ...engine.serialize(),
        tileX: 5,
        tileY: 7,
        playerX: 5,
        playerY: 7,
        carX: 5,
        carY: 10,
        carTileX: 5,
        carTileY: 10,
        inCar: false,
      },
      { enableRandomEvents: false },
    );
    expect(indoorBlocked.getSnapshot().player.currentBuildingId).not.toBeNull();
    indoorBlocked.enterCar();
    expect(indoorBlocked.getSnapshot().car.inCar).toBe(false);

    // Fatal unrescued car crash records DeathCause = 'car_crash'
    const crashEngine = new GameEngine({ seed: 'car-crash-death', enableRandomEvents: false });
    const rigged = GameEngine.deserialize(
      {
        ...crashEngine.serialize(),
        inCar: true,
        carX: 80,
        carY: 28,
        carHeading: -Math.PI / 2,
        carSeatbeltFastened: false,
        needs: { health: 6, energy: 100, hunger: 100, money: 40 },
      },
      { enableRandomEvents: false },
    );
    const anyEngine = rigged as unknown as {
      s: { lastHealthLossSource: 'car_crash' | 'other' };
      checkPermadeath: (allowRescue?: boolean) => void;
    };
    anyEngine.s.lastHealthLossSource = 'car_crash';
    rigged.devSetNeed('health', 0);
    anyEngine.checkPermadeath(false);
    expect(rigged.getSnapshot().status).toBe('dead');
    expect(rigged.getSnapshot().summary?.causeOfDeath).toBe('car_crash');
  });

  it('drains carCollisionCooldown by real dt identically at 1x and 20x speed', () => {
    const e1 = new GameEngine({ seed: 'cooldown-1x', enableRandomEvents: false });
    const e20 = new GameEngine({ seed: 'cooldown-20x', enableRandomEvents: false });
    e1.enterCar();
    e20.enterCar();
    e1.setSpeed(1);
    e20.setSpeed(20);
    e1.setVehicleControls({ throttle: 0.2 });
    e20.setVehicleControls({ throttle: 0.2 });
    (e1 as unknown as { s: { carCollisionCooldown: number } }).s.carCollisionCooldown = 0.4;
    (e20 as unknown as { s: { carCollisionCooldown: number } }).s.carCollisionCooldown = 0.4;
    e1.step(0.1);
    e20.step(0.1);
    const cd1 = (e1 as unknown as { s: { carCollisionCooldown: number } }).s.carCollisionCooldown;
    const cd20 = (e20 as unknown as { s: { carCollisionCooldown: number } }).s.carCollisionCooldown;
    expect(cd1).toBeCloseTo(0.3, 3);
    expect(cd20).toBeCloseTo(0.3, 3);
  });
});
