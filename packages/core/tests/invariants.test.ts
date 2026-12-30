import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_YEAR,
  GameEngine,
  MAX_AGE_YEARS,
  STARTING_AGE_YEARS,
  WORLD_CHUNKS,
  WORK_SHIFT_PAY,
  generateChunk,
  getFixedWorld,
  tileToChunkCoord,
} from '../src/index.js';

describe('INV-ARCH-02: Deterministic procedural world', () => {
  it('generates identical chunks for the same seed and coordinates', () => {
    const a = generateChunk('seed-alpha', 2, -1);
    const b = generateChunk('seed-alpha', 2, -1);
    expect(a).toEqual(b);
  });

  it('generates the single player home building in chunk (0, 0) and single work POI in Porto Sol', () => {
    const fixedWorkPoi = getFixedWorld().pois.find((p) => p.kind === 'work');
    expect(fixedWorkPoi).toBeDefined();
    const expectedWorkCx = tileToChunkCoord(fixedWorkPoi!.tx);
    const expectedWorkCy = tileToChunkCoord(fixedWorkPoi!.ty);

    let homeBuildingCount = 0;
    let workCount = 0;
    let homePoiCount = 0;

    for (let cy = 0; cy < WORLD_CHUNKS; cy += 1) {
      for (let cx = 0; cx < WORLD_CHUNKS; cx += 1) {
        const chunk = generateChunk('unique-home-work-seed', cx, cy);
        for (const b of chunk.buildings) {
          if (b.id === 'player_home') {
            homeBuildingCount += 1;
            expect(cx).toBe(0);
            expect(cy).toBe(0);
          }
        }
        for (const poi of chunk.pois) {
          if (poi.kind === 'home') {
            homePoiCount += 1;
          } else if (poi.kind === 'work') {
            workCount += 1;
            expect(cx).toBe(expectedWorkCx);
            expect(cy).toBe(expectedWorkCy);
          }
        }
      }
    }

    expect(homeBuildingCount).toBe(1);
    expect(homePoiCount).toBe(0);
    expect(workCount).toBe(1);
  });
});

describe('INV-SIM-01 & INV-SIM-02: Clock, pause, speed, and aging', () => {
  it('freezes clock, movement, and needs when speed is 0 (paused)', () => {
    const engine = new GameEngine({ seed: 'pause-test' });
    engine.setTargetTile(4, 9);
    engine.setSpeed(0);

    const before = engine.getSnapshot();
    for (let i = 0; i < 20; i += 1) {
      engine.step(0.1);
    }
    const after = engine.getSnapshot();

    expect(after.clock.elapsedMinutes).toBe(before.clock.elapsedMinutes);
    expect(after.player.x).toBe(before.player.x);
    expect(after.player.y).toBe(before.player.y);
    expect(after.player.needs).toEqual(before.player.needs);
  });

  it('advances twice as fast at 2x speed compared to 1x', () => {
    const e1 = new GameEngine({ seed: 'speed-test' });
    const e2 = new GameEngine({ seed: 'speed-test' });
    e1.setSpeed(1);
    e2.setSpeed(2);

    e1.step(0.2);
    e2.step(0.2);

    expect(e2.getSnapshot().clock.elapsedMinutes).toBeCloseTo(
      e1.getSnapshot().clock.elapsedMinutes * 2,
      5,
    );
  });

  it('supports faster 5x and 20x speeds proportionally and persists them in saves', () => {
    const e1 = new GameEngine({ seed: 'fast-speed-test', enableRandomEvents: false });
    const e5 = new GameEngine({ seed: 'fast-speed-test', enableRandomEvents: false });
    const e20 = new GameEngine({ seed: 'fast-speed-test', enableRandomEvents: false });

    e1.setSpeed(1);
    e5.setSpeed(5);
    e20.setSpeed(20);

    e1.step(0.2);
    e5.step(0.2);
    e20.step(0.2);

    const m1 = e1.getSnapshot().clock.elapsedMinutes;
    expect(e5.getSnapshot().clock.elapsedMinutes).toBeCloseTo(m1 * 5, 5);
    expect(e20.getSnapshot().clock.elapsedMinutes).toBeCloseTo(m1 * 20, 5);

    const restored5 = GameEngine.deserialize(e5.serialize(), { enableRandomEvents: false });
    const restored20 = GameEngine.deserialize(e20.serialize(), { enableRandomEvents: false });
    expect(restored5.getSnapshot().speed).toBe(5);
    expect(restored20.getSnapshot().speed).toBe(20);
  });

  it('passes exactly 1 in-game day (1440 min) in 1 real hour (3600s) at 1x speed', () => {
    const engine = new GameEngine({ seed: 'one-hour-day', enableRandomEvents: false });
    engine.setSpeed(1);
    // Step 3600 real seconds in 0.25s increments (14400 steps)
    for (let i = 0; i < 14400; i += 1) {
      engine.step(0.25);
    }
    const snap = engine.getSnapshot();
    expect(snap.clock.elapsedMinutes).toBeCloseTo(1440, 2);
    expect(snap.clock.day).toBe(2);
  }, 30_000);

  it('starts at age 18 and ages as days pass', () => {
    const engine = new GameEngine({ seed: 'aging-test' });
    expect(engine.getSnapshot().clock.ageYears).toBe(STARTING_AGE_YEARS);

    // Deserialize state after DAYS_PER_YEAR full days
    const saved = engine.serialize();
    saved.elapsedMinutes = DAYS_PER_YEAR * 24 * 60;
    const aged = GameEngine.deserialize(saved);
    expect(aged.getSnapshot().clock.ageYears).toBe(STARTING_AGE_YEARS + 1);
  });
});

describe('INV-BIZ-01, INV-BIZ-02 & INV-BIZ-03: Needs, POIs, and money bounds', () => {
  it('walks to work building door, enters insidePoiId while working, and earns money on completion', () => {
    const fixed = getFixedWorld();
    const workBuilding = fixed.buildings.find((b) => b.kind === 'work_building')!;
    const workPoi = fixed.pois.find((p) => p.kind === 'work')!;
    const engine = new GameEngine({ seed: 'poi-work', enableRandomEvents: false });
    const saved = engine.serialize();
    saved.tileX = workBuilding.doorTile.tx;
    saved.tileY = workBuilding.doorTile.ty + 2;
    const worker = GameEngine.deserialize(saved, { enableRandomEvents: false });
    const initialMoney = worker.getNeeds().money;

    const accepted = worker.setTargetTile(workPoi.tx, workPoi.ty);
    expect(accepted).toBe(true);

    // Walk to door and enter work building
    for (let i = 0; i < 40; i += 1) {
      worker.step(0.25);
    }
    expect(worker.getSnapshot().player.insidePoiId).not.toBeNull();

    // Finish 240-min shift (600 real seconds = 2400 steps of 0.25s)
    for (let i = 0; i < 2520; i += 1) {
      worker.step(0.25);
    }

    const snap = worker.getSnapshot();
    expect(snap.player.needs.money).toBe(initialMoney + WORK_SHIFT_PAY);
    expect(snap.player.insidePoiId).toBeNull();
    expect(snap.player.stepsTaken).toBeGreaterThan(0);
  }, 15_000);

  it('accelerates time by 20x while working and slows back to 1x when in critical state', () => {
    const fixed = getFixedWorld();
    const workBuilding = fixed.buildings.find((b) => b.kind === 'work_building')!;
    const workPoi = fixed.pois.find((p) => p.kind === 'work')!;
    const engine = new GameEngine({ seed: 'work-20x', enableRandomEvents: false });
    const saved = engine.serialize();
    saved.tileX = workBuilding.doorTile.tx;
    saved.tileY = workBuilding.doorTile.ty; // directly at Porto Sol work door
    saved.needs.health = 90;
    saved.needs.energy = 90;
    saved.needs.hunger = 90;
    const healthyWorker = GameEngine.deserialize(saved, { enableRandomEvents: false });

    expect(healthyWorker.setTargetTile(workPoi.tx, workPoi.ty)).toBe(true);
    expect(healthyWorker.getSnapshot().workTimeAccelerated).toBe(true);

    const beforeMin = healthyWorker.getSnapshot().clock.elapsedMinutes;
    healthyWorker.step(0.25); // 0.25s * 20x * 0.4 min/s = 2.0 game minutes
    const afterHealthyMin = healthyWorker.getSnapshot().clock.elapsedMinutes;
    expect(afterHealthyMin - beforeMin).toBeCloseTo(2.0, 5);

    // Now test critical state (energy <= 25) -> acceleration drops back to 1x
    const critSaved = healthyWorker.serialize();
    critSaved.tileX = workBuilding.doorTile.tx;
    critSaved.tileY = workBuilding.doorTile.ty;
    critSaved.needs.energy = 20; // critical (<= 25)
    const criticalWorker = GameEngine.deserialize(critSaved, { enableRandomEvents: false });

    expect(criticalWorker.setTargetTile(workPoi.tx, workPoi.ty)).toBe(true);
    expect(criticalWorker.getSnapshot().workTimeAccelerated).toBe(false);

    const critBefore = criticalWorker.getSnapshot().clock.elapsedMinutes;
    criticalWorker.step(0.25); // 0.25s * 1x * 0.4 min/s = 0.1 game minutes
    const critAfter = criticalWorker.getSnapshot().clock.elapsedMinutes;
    expect(critAfter - critBefore).toBeCloseTo(0.1, 5);
  });

  it('prevents market purchase when money is below item price and enters/exits market building', () => {
    const engine = new GameEngine({ seed: 'broke-market', enableRandomEvents: false });
    const saved = engine.serialize();
    saved.needs.money = 2; // Less than cheapest food ($3 banana)
    saved.tileX = 18;
    saved.tileY = 8; // front door of starter market building (x=16..19, y=4..7)
    const broke = GameEngine.deserialize(saved, { enableRandomEvents: false });

    expect(broke.setTargetTile(17, 5)).toBe(true);
    expect(broke.getSnapshot().activeMenu?.kind).toBe('market');
    expect(broke.getSnapshot().player.insidePoiId).not.toBeNull();
    expect(broke.buyFoodItem('banana')).toBe(false);
    expect(broke.buyFoodItem('sandwich')).toBe(false);
    expect(broke.getNeeds().money).toBe(2);

    broke.closeFoodMenu();
    expect(broke.getSnapshot().player.insidePoiId).toBeNull();
  });

  it('keeps health, energy, and hunger clamped in [0, 100]', () => {
    const engine = new GameEngine({ seed: 'clamp-test', enableRandomEvents: false });
    const saved = engine.serialize();
    saved.needs.energy = 99;
    saved.needs.hunger = 99;
    saved.needs.health = 99;
    saved.tileX = 5;
    saved.tileY = 4; // adjacent to bed (4, 4) inside bedroom
    const rested = GameEngine.deserialize(saved, { enableRandomEvents: false });

    rested.setTargetTile(4, 4);
    for (let i = 0; i < 1900; i += 1) {
      rested.step(0.25);
    }

    const needs = rested.getNeeds();
    expect(needs.health).toBeLessThanOrEqual(100);
    expect(needs.health).toBeGreaterThanOrEqual(0);
    expect(needs.energy).toBeLessThanOrEqual(100);
    expect(needs.energy).toBeGreaterThanOrEqual(0);
    expect(needs.hunger).toBeLessThanOrEqual(100);
    expect(needs.hunger).toBeGreaterThanOrEqual(0);
  }, 15_000);
});

describe('INV-BIZ-04: Permadeath and irreversible dead state', () => {
  it('transitions irreversibly to dead when health reaches 0 from starvation while alone', () => {
    const engine = new GameEngine({ seed: 'permadeath-starve', enableRandomEvents: false });
    const saved = engine.serialize();
    saved.playerX = 110;
    saved.playerY = 110;
    saved.tileX = 110;
    saved.tileY = 110;
    saved.needs.hunger = 0;
    saved.needs.health = 2;
    const dying = GameEngine.deserialize(saved, { enableRandomEvents: false });

    for (let i = 0; i < 600; i += 1) {
      dying.step(0.25);
    }

    const snap = dying.getSnapshot();
    expect(snap.status).toBe('dead');
    expect(snap.summary).not.toBeNull();
    expect(snap.summary?.causeOfDeath).toBe('starvation');

    // Further commands or steps must be no-ops
    expect(dying.setTargetTile(1, 2)).toBe(false);
    const deadTime = snap.clock.elapsedMinutes;
    dying.step(0.2);
    expect(dying.getSnapshot().clock.elapsedMinutes).toBe(deadTime);
  });

  it('triggers old_age permadeath when reaching MAX_AGE_YEARS', () => {
    const engine = new GameEngine({ seed: 'permadeath-age' });
    const saved = engine.serialize();
    saved.elapsedMinutes = (MAX_AGE_YEARS - STARTING_AGE_YEARS) * DAYS_PER_YEAR * 24 * 60;
    const elder = GameEngine.deserialize(saved);

    elder.step(0.1);
    const snap = elder.getSnapshot();
    expect(snap.status).toBe('dead');
    expect(snap.summary?.causeOfDeath).toBe('old_age');
  });
});
