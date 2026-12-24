import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/index.js';

describe('Developer Mode helpers (INV-BIZ-01, INV-BIZ-04)', () => {
  it('adds large amounts of money and rejects invalid or non-positive amounts', () => {
    const engine = new GameEngine({ seed: 'dev-money-test', enableRandomEvents: false });
    const initialMoney = engine.getNeeds().money;

    expect(engine.devAddMoney(100_000)).toBe(true);
    expect(engine.getNeeds().money).toBe(initialMoney + 100_000);

    expect(engine.devAddMoney(1_000_000)).toBe(true);
    expect(engine.getNeeds().money).toBe(initialMoney + 1_100_000);

    // Invalid inputs must be rejected without corrupting money
    expect(engine.devAddMoney(0)).toBe(false);
    expect(engine.devAddMoney(-500)).toBe(false);
    expect(engine.devAddMoney(Number.NaN)).toBe(false);
    expect(engine.devAddMoney(Number.POSITIVE_INFINITY)).toBe(false);
    expect(engine.getNeeds().money).toBe(initialMoney + 1_100_000);
  });

  it('sets health, energy, and hunger clamped to [0, 100]', () => {
    const engine = new GameEngine({ seed: 'dev-needs-test', enableRandomEvents: false });

    expect(engine.devSetNeed('energy', 15)).toBe(true);
    expect(engine.getNeeds().energy).toBe(15);

    expect(engine.devSetNeed('hunger', 250)).toBe(true);
    expect(engine.getNeeds().hunger).toBe(100);

    expect(engine.devSetNeed('energy', -40)).toBe(true);
    expect(engine.getNeeds().energy).toBe(0);

    expect(engine.devSetNeed('health', 42)).toBe(true);
    expect(engine.getNeeds().health).toBe(42);

    expect(engine.devSetNeed('health', Number.NaN)).toBe(false);
    expect(engine.getNeeds().health).toBe(42);
  });

  it('triggers permadeath when health is set to 0 and blocks dev commands while dead', () => {
    const engine = new GameEngine({ seed: 'dev-death-test', enableRandomEvents: false });

    expect(engine.devSetNeed('health', 0)).toBe(true);
    const snap = engine.getSnapshot();
    expect(snap.status).toBe('dead');
    expect(snap.summary?.causeOfDeath).toBe('health_failure');

    // INV-BIZ-04: no mutation allowed once dead
    expect(engine.devAddMoney(500_000)).toBe(false);
    expect(engine.devSetNeed('health', 100)).toBe(false);
    expect(engine.devSetNeed('energy', 100)).toBe(false);
    expect(engine.devSetInfiniteFuel(true)).toBe(false);
    expect(engine.getNeeds().health).toBe(0);
  });

  it('toggles infinite fuel, refills an empty tank, prevents fuel drain while driving, and persists across save/load', () => {
    const engine = new GameEngine({ seed: 'dev-fuel-test', enableRandomEvents: false });
    expect(engine.getSnapshot().devInfiniteFuel).toBe(false);

    // Start from an empty tank via deserialize
    const emptySave = { ...engine.serialize(), carFuel: 0, inCar: true };
    const lowFuelEngine = GameEngine.deserialize(emptySave);
    expect(lowFuelEngine.getSnapshot().carFuel).toBe(0);
    expect(lowFuelEngine.getSnapshot().devInfiniteFuel).toBe(false);

    // Enabling infinite fuel refills tank to 100% immediately
    expect(lowFuelEngine.devSetInfiniteFuel(true)).toBe(true);
    expect(lowFuelEngine.getSnapshot().devInfiniteFuel).toBe(true);
    expect(lowFuelEngine.getSnapshot().carFuel).toBe(100);

    // Drive forward for several seconds and confirm zero fuel drain
    lowFuelEngine.setVehicleControls({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    const startX = lowFuelEngine.getSnapshot().car.x;
    for (let i = 0; i < 60; i += 1) {
      lowFuelEngine.step(0.05);
    }
    expect(Math.abs(lowFuelEngine.getSnapshot().car.x - startX)).toBeGreaterThan(2);
    expect(lowFuelEngine.getSnapshot().carFuel).toBe(100);

    // Persists through serialize / deserialize
    const reloaded = GameEngine.deserialize(lowFuelEngine.serialize());
    expect(reloaded.getSnapshot().devInfiniteFuel).toBe(true);
    expect(reloaded.getSnapshot().carFuel).toBe(100);

    // Disabling resumes normal fuel consumption
    expect(reloaded.devSetInfiniteFuel(false)).toBe(true);
    expect(reloaded.getSnapshot().devInfiniteFuel).toBe(false);
    reloaded.setVehicleControls({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    for (let i = 0; i < 120; i += 1) {
      reloaded.step(0.05);
    }
    expect(reloaded.getSnapshot().carFuel).toBeLessThan(100);
  });

  it('sets time of day without rewinding calendar below Day 1 08:00, clamps values, and guards dead state', () => {
    const engine = new GameEngine({ seed: 'dev-time-test', enableRandomEvents: false });
    expect(engine.getSnapshot().clock.day).toBe(1);
    expect(engine.getSnapshot().clock.hour).toBe(8);

    // Same-day evening jump preserves Day 1 and updates headlights when inside car
    engine.enterCar();
    expect(engine.devSetWeather('storm', 0.95)).toBe(true);
    expect(engine.devSetTimeOfDay(23, 15)).toBe(true);
    let snap = engine.getSnapshot();
    expect(snap.clock.day).toBe(1);
    expect(snap.clock.hour).toBe(23);
    expect(snap.clock.minute).toBe(15);
    expect(snap.clock.elapsedMinutes).toBeGreaterThanOrEqual(0);
    expect(snap.car.headlightsOn).toBe(true);
    // Setting time of day must preserve forced QA weather
    expect(snap.weather.kind).toBe('storm');
    expect(snap.weather.intensity).toBe(0.95);

    // Setting 06:00 on Day 1 advances to Day 2 06:00 so elapsedMinutes never goes negative
    expect(engine.devSetTimeOfDay(6, 0)).toBe(true);
    snap = engine.getSnapshot();
    expect(snap.clock.day).toBe(2);
    expect(snap.clock.hour).toBe(6);
    expect(snap.clock.minute).toBe(0);
    expect(snap.clock.elapsedMinutes).toBeGreaterThan(0);

    // Setting 12:00 on Day 2 stays on Day 2 and turns off daytime auto headlights
    expect(engine.devSetTimeOfDay(12, 0)).toBe(true);
    snap = engine.getSnapshot();
    expect(snap.clock.day).toBe(2);
    expect(snap.clock.hour).toBe(12);
    expect(snap.clock.minute).toBe(0);
    expect(snap.car.headlightsOn).toBe(false);

    // Clamps out-of-range hour and minute
    expect(engine.devSetTimeOfDay(-5, 99)).toBe(true);
    snap = engine.getSnapshot();
    expect(snap.clock.day).toBe(2);
    expect(snap.clock.hour).toBe(0);
    expect(snap.clock.minute).toBe(59);

    expect(engine.devSetTimeOfDay(30, -10)).toBe(true);
    snap = engine.getSnapshot();
    expect(snap.clock.day).toBe(2);
    expect(snap.clock.hour).toBe(23);
    expect(snap.clock.minute).toBe(0);

    // Rejects non-finite inputs without changing clock
    expect(engine.devSetTimeOfDay(Number.NaN, 0)).toBe(false);
    expect(engine.devSetTimeOfDay(12, Number.POSITIVE_INFINITY)).toBe(false);
    expect(engine.getSnapshot().clock.hour).toBe(23);

    // Blocks while dead (INV-BIZ-04)
    expect(engine.devSetNeed('health', 0)).toBe(true);
    expect(engine.devSetTimeOfDay(10, 0)).toBe(false);
    expect(engine.getSnapshot().clock.hour).toBe(23);
  });

  it('advances hours deterministically, steps across midnight, rejects invalid values, and guards dead state', () => {
    const a = new GameEngine({ seed: 'dev-adv-test', enableRandomEvents: false });
    const b = new GameEngine({ seed: 'dev-adv-test', enableRandomEvents: false });

    expect(a.devSetTimeOfDay(23, 30)).toBe(true);
    expect(b.devSetTimeOfDay(23, 30)).toBe(true);

    expect(a.devAdvanceHour(1)).toBe(true);
    expect(b.devAdvanceHour(1)).toBe(true);
    expect(a.getSnapshot().clock).toEqual(b.getSnapshot().clock);
    expect(a.getSnapshot().weather).toEqual(b.getSnapshot().weather);
    expect(a.getSnapshot().clock.day).toBe(2);
    expect(a.getSnapshot().clock.hour).toBe(0);
    expect(a.getSnapshot().clock.minute).toBe(30);

    // Clamps excessively large jumps to 24h max
    const beforeCap = a.getSnapshot().clock.elapsedMinutes;
    expect(a.devAdvanceHour(999)).toBe(true);
    expect(a.getSnapshot().clock.elapsedMinutes - beforeCap).toBe(24 * 60);

    // Rejects invalid inputs
    const snapBefore = a.getSnapshot().clock.elapsedMinutes;
    expect(a.devAdvanceHour(0)).toBe(false);
    expect(a.devAdvanceHour(-3)).toBe(false);
    expect(a.devAdvanceHour(Number.NaN)).toBe(false);
    expect(a.devAdvanceHour(Number.POSITIVE_INFINITY)).toBe(false);
    expect(a.getSnapshot().clock.elapsedMinutes).toBe(snapBefore);

    // Blocks while dead (INV-BIZ-04)
    expect(a.devSetNeed('health', 0)).toBe(true);
    expect(a.devAdvanceHour(1)).toBe(false);
    expect(a.getSnapshot().clock.elapsedMinutes).toBe(snapBefore);
  });

  it('sets weather deterministically, clamps intensity [0, 1], persists, and guards dead state', () => {
    const engine = new GameEngine({ seed: 'dev-weather-test', enableRandomEvents: false });

    expect(engine.devSetWeather('clear', 0.8)).toBe(true);
    expect(engine.getSnapshot().weather.kind).toBe('clear');
    expect(engine.getSnapshot().weather.intensity).toBe(0);

    expect(engine.devSetWeather('overcast')).toBe(true);
    expect(engine.getSnapshot().weather.kind).toBe('overcast');
    expect(engine.getSnapshot().weather.intensity).toBe(0.35);

    expect(engine.devSetWeather('rain', 1.9)).toBe(true);
    expect(engine.getSnapshot().weather.kind).toBe('rain');
    expect(engine.getSnapshot().weather.intensity).toBe(1);

    expect(engine.devSetWeather('storm', -0.4)).toBe(true);
    expect(engine.getSnapshot().weather.kind).toBe('storm');
    expect(engine.getSnapshot().weather.intensity).toBe(0);

    expect(engine.devSetWeather('storm', 0.8234)).toBe(true);
    expect(engine.getSnapshot().weather.intensity).toBe(0.823);

    // Rejects invalid weather kind and non-finite intensity
    expect(engine.devSetWeather('blizzard' as never)).toBe(false);
    expect(engine.devSetWeather('rain', Number.NaN)).toBe(false);
    expect(engine.devSetWeather('rain', Number.POSITIVE_INFINITY)).toBe(false);
    expect(engine.getSnapshot().weather.kind).toBe('storm');

    // Persists through save/reload
    const reloaded = GameEngine.deserialize(engine.serialize());
    expect(reloaded.getSnapshot().weather.kind).toBe('storm');
    expect(reloaded.getSnapshot().weather.intensity).toBe(0.823);

    // Blocks while dead (INV-BIZ-04)
    expect(reloaded.devSetNeed('health', 0)).toBe(true);
    expect(reloaded.devSetWeather('clear')).toBe(false);
    expect(reloaded.getSnapshot().weather.kind).toBe('storm');
  });

  it('teleports safely across home, all 3 cities, and car without NaN or getting stuck', () => {
    const engine = new GameEngine({ seed: 'dev-tp-test', enableRandomEvents: false });

    // Home interior
    expect(engine.devTeleport('home_interior')).toBe(true);
    let snap = engine.getSnapshot();
    expect(snap.visibility.currentBuildingId).toBe('player_home');
    expect(snap.car.inCar).toBe(false);
    expect(Number.isFinite(snap.player.x)).toBe(true);
    expect(Number.isFinite(snap.player.y)).toBe(true);

    // Lock front door, then verify home_interior still succeeds safely
    expect(engine.devTeleport('home_outside')).toBe(true);
    snap = engine.getSnapshot();
    expect(snap.visibility.currentBuildingId).toBeNull();
    expect(snap.player.tileX).toBe(6);
    expect(snap.player.tileY).toBe(9);
    const lockOption = snap.nearbyInteractions.find(
      (o) => o.kind === 'door_lock' && o.id === 'door:lock:6,9:north',
    );
    expect(lockOption).toBeDefined();
    expect(engine.executeWorldInteraction(lockOption!.id)).toBe(true);
    expect(engine.devTeleport('home_interior')).toBe(true);
    expect(engine.getSnapshot().visibility.currentBuildingId).toBe('player_home');
    expect(engine.devTeleport('home_outside')).toBe(true);
    expect(engine.getSnapshot().visibility.currentBuildingId).toBeNull();

    // All 3 cities land outdoors inside the requested city
    for (const cityId of ['vila_aurora', 'porto_sol', 'serra_verde'] as const) {
      expect(engine.devTeleport(cityId)).toBe(true);
      snap = engine.getSnapshot();
      expect(snap.car.inCar).toBe(false);
      expect(snap.visibility.currentBuildingId).toBeNull();
      expect(snap.currentContainingCityId).toBe(cityId);
      expect(Number.isFinite(snap.player.x)).toBe(true);
      expect(Number.isFinite(snap.player.y)).toBe(true);
    }

    // Teleport to car places player safely outdoors next to car
    expect(engine.devTeleport('car')).toBe(true);
    snap = engine.getSnapshot();
    expect(snap.car.inCar).toBe(false);
    expect(snap.visibility.currentBuildingId).toBeNull();
    expect(Math.hypot(snap.player.x - snap.car.x, snap.player.y - snap.car.y)).toBeLessThanOrEqual(3);

    // Entering car and teleporting to a city cleanly parks/exits the car
    engine.enterCar();
    expect(engine.getSnapshot().car.inCar).toBe(true);
    expect(engine.devTeleport('porto_sol')).toBe(true);
    expect(engine.getSnapshot().car.inCar).toBe(false);
    expect(engine.getSnapshot().currentContainingCityId).toBe('porto_sol');

    // Invalid target rejected
    expect(engine.devTeleport('mars' as never)).toBe(false);

    // Determinism across twin engines
    const e1 = new GameEngine({ seed: 'dev-tp-det', enableRandomEvents: false });
    const e2 = new GameEngine({ seed: 'dev-tp-det', enableRandomEvents: false });
    e1.devTeleport('serra_verde');
    e2.devTeleport('serra_verde');
    expect(e1.getSnapshot().player.tileX).toBe(e2.getSnapshot().player.tileX);
    expect(e1.getSnapshot().player.tileY).toBe(e2.getSnapshot().player.tileY);

    // Blocks while dead (INV-BIZ-04)
    expect(engine.devSetNeed('health', 0)).toBe(true);
    const deadX = engine.getSnapshot().player.tileX;
    expect(engine.devTeleport('home_outside')).toBe(false);
    expect(engine.getSnapshot().player.tileX).toBe(deadX);
  });
});

