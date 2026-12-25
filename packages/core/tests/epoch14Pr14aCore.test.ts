import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  SAVE_SCHEMA_VERSION,
  getFixedWorld,
  syncCarLightDamageFlags,
} from '../src/index.js';

describe('Epoch 14 PR 14A — parked car light damage flag synchronization', () => {
  it('syncCarLightDamageFlags computes [left, right] tuples deterministically from zones', () => {
    const car = {
      damageZones: { front: 20, rear: 40, left: 100, right: 100, engine: 100, windshield: 100 },
      headlightDamaged: [false, false] as [boolean, boolean],
      taillightDamaged: [false, false] as [boolean, boolean],
    };
    syncCarLightDamageFlags(car);
    expect(car.headlightDamaged).toEqual([true, true]);
    expect(car.taillightDamaged).toEqual([true, false]);

    car.damageZones = { front: 60, rear: 55, left: 100, right: 100, engine: 100, windshield: 100 };
    syncCarLightDamageFlags(car);
    expect(car.headlightDamaged).toEqual([false, false]);
    expect(car.taillightDamaged).toEqual([false, false]);
  });

  it('hydrates damaged headlights and taillights on deserialize while parked (speed === 0)', () => {
    const base = new GameEngine({ seed: 'epoch14-deserialize-lights' });
    const saved = base.serialize();
    expect(saved.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(SAVE_SCHEMA_VERSION).toBe(1);

    const loaded = GameEngine.deserialize({
      ...saved,
      carHealth: 24,
      carDamageZones: {
        front: 20,
        rear: 20,
        left: 25,
        right: 20,
        engine: 25,
        windshield: 35,
      },
    });
    const snap = loaded.getSnapshot();
    expect(snap.car.speed).toBe(0);
    expect(snap.car.headlightDamaged).toEqual([true, true]);
    expect(snap.car.taillightDamaged).toEqual([true, true]);

    const partial = GameEngine.deserialize({
      ...saved,
      carHealth: 52,
      carDamageZones: {
        front: 45,
        rear: 60,
        left: 80,
        right: 80,
        engine: 60,
        windshield: 80,
      },
    });
    expect(partial.getSnapshot().car.speed).toBe(0);
    expect(partial.getSnapshot().car.headlightDamaged).toEqual([true, false]);
    expect(partial.getSnapshot().car.taillightDamaged).toEqual([false, false]);
  });

  it('updates light damage flags immediately on devSetCarHealth, car_emergency_repair, and car_repair while parked', () => {
    const fixed = getFixedWorld();
    const pump = fixed.streetProps.find((p) => p.kind === 'fuel_pump')!;
    expect(pump).toBeDefined();

    const base = new GameEngine({ seed: 'epoch14-repair-lights' });
    const parkedAtPump = GameEngine.deserialize({
      ...base.serialize(),
      inCar: true,
      tileX: pump.tx,
      tileY: pump.ty + 2,
      carTileX: pump.tx,
      carTileY: pump.ty + 2,
      carHealth: 100,
      needs: { ...base.serialize().needs, money: 500 },
    });
    expect(parkedAtPump.getSnapshot().car.speed).toBe(0);

    // devSetCarHealth syncs immediately while parked
    expect(parkedAtPump.devSetCarHealth(20)).toBe(true);
    expect(parkedAtPump.getSnapshot().car.speed).toBe(0);
    expect(parkedAtPump.getSnapshot().car.headlightDamaged).toEqual([true, true]);
    expect(parkedAtPump.getSnapshot().car.taillightDamaged).toEqual([true, true]);

    // car_emergency_repair raises zones to 35 -> [true, false] immediately while parked
    const emergencyOpt = parkedAtPump
      .getSnapshot()
      .nearbyInteractions.find((o) => o.kind === 'car_emergency_repair');
    expect(emergencyOpt).toBeDefined();
    expect(parkedAtPump.executeWorldInteraction(emergencyOpt!.id)).toBe(true);
    expect(parkedAtPump.getSnapshot().car.speed).toBe(0);
    expect(parkedAtPump.getSnapshot().car.headlightDamaged).toEqual([true, false]);
    expect(parkedAtPump.getSnapshot().car.taillightDamaged).toEqual([true, false]);

    // car_repair restores all zones to 100 -> [false, false] immediately while parked
    const repairOpt = parkedAtPump
      .getSnapshot()
      .nearbyInteractions.find((o) => o.kind === 'car_repair');
    expect(repairOpt).toBeDefined();
    expect(parkedAtPump.executeWorldInteraction(repairOpt!.id)).toBe(true);
    expect(parkedAtPump.getSnapshot().car.speed).toBe(0);
    expect(parkedAtPump.getSnapshot().car.headlightDamaged).toEqual([false, false]);
    expect(parkedAtPump.getSnapshot().car.taillightDamaged).toEqual([false, false]);
  });
});
