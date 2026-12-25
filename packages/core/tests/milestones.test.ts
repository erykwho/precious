import { describe, expect, it } from 'vitest';
import {
  EVERYDAY_EVENT_CHANCE,
  EVERYDAY_EVENT_IDS,
  GameEngine,
  MILESTONE_CATALOG,
  createEverydayEvent,
  createInitialLifeProgressStats,
  evaluateLifeMilestones,
  pickEverydayEventId,
  resolveRandomEventChoice,
  sanitizeLifeProgressStats,
  sanitizeUnlockedMilestones,
} from '../src/index.js';

describe('INV-BIZ-18: Life milestones & everyday emergent events', () => {
  it('defines 13 distinct milestones and evaluates unlocks deterministically', () => {
    expect(MILESTONE_CATALOG).toHaveLength(13);
    const ids = new Set(MILESTONE_CATALOG.map((m) => m.id));
    expect(ids.size).toBe(13);

    const baseStats = createInitialLifeProgressStats('vila_aurora');
    const first = evaluateLifeMilestones({}, {
      day: 1,
      money: 40,
      relationships: [],
      stats: baseStats,
    });
    expect(first.newlyUnlocked).toHaveLength(0);
    expect(first.milestones.find((m) => m.id === 'three_cities')?.progress).toBe(1);

    const second = evaluateLifeMilestones({}, {
      day: 8,
      money: 520,
      relationships: [],
      stats: {
        shiftsCompleted: 5,
        visitedCityIds: ['vila_aurora', 'porto_sol', 'serra_verde'],
        carTilesDriven: 44.5,
        visitedBuildingIds: ['player_home', 'market_1', 'work_1'],
        eventsResolved: 2,
      },
    });
    expect(second.newlyUnlocked.map((m) => m.id)).toEqual(
      expect.arrayContaining([
        'first_shift',
        'steady_worker',
        'savings_100',
        'savings_500',
        'three_cities',
        'road_trip',
        'city_explorer',
        'week_survivor',
      ]),
    );
  });

  it('unlocks wealth milestones inside GameEngine and round-trips through save/deserialize', () => {
    const engine = new GameEngine({ seed: 'milestone-save-test' });
    expect(engine.getSnapshot().milestones.every((m) => !m.unlocked)).toBe(true);

    expect(engine.devAddMoney(120)).toBe(true);
    const afterMoney = engine.getSnapshot();
    const savings100 = afterMoney.milestones.find((m) => m.id === 'savings_100');
    expect(savings100?.unlocked).toBe(true);
    expect(savings100?.unlockedDay).toBe(1);

    const saved = engine.serialize();
    expect(saved.unlockedMilestones?.savings_100).toBe(1);

    const restored = GameEngine.deserialize(saved);
    const restoredSavings = restored.getSnapshot().milestones.find((m) => m.id === 'savings_100');
    expect(restoredSavings?.unlocked).toBe(true);
    expect(restoredSavings?.unlockedDay).toBe(1);
  });

  it('deserializes legacy v1 saves missing milestone fields safely without throwing', () => {
    const engine = new GameEngine({ seed: 'legacy-milestone-test' });
    const legacy = engine.serialize();
    delete legacy.lifeProgressStats;
    delete legacy.unlockedMilestones;

    const restored = GameEngine.deserialize(legacy);
    expect(restored.getSnapshot().milestones).toHaveLength(13);
    expect(sanitizeUnlockedMilestones({ savings_100: 2, invalid_id: 5, first_shift: -1 })).toEqual({
      savings_100: 2,
    });
    expect(
      sanitizeLifeProgressStats({
        shiftsCompleted: 3.9,
        visitedCityIds: ['vila_aurora', 'atlantis'],
        carTilesDriven: -10,
        visitedBuildingIds: ['home', ''],
        eventsResolved: Number.NaN,
      }),
    ).toEqual({
      shiftsCompleted: 3,
      visitedCityIds: ['vila_aurora'],
      carTilesDriven: 0,
      visitedBuildingIds: ['home'],
      eventsResolved: 0,
    });
  });

  it('creates and resolves all 3 everyday emergent events deterministically and non-lethally', () => {
    expect(EVERYDAY_EVENT_CHANCE).toBeGreaterThan(0);
    expect(EVERYDAY_EVENT_CHANCE).toBeLessThanOrEqual(0.2);

    const pickedA = pickEverydayEventId('everyday-seed-1', 0);
    const pickedB = pickEverydayEventId('everyday-seed-1', 0);
    expect(pickedA).toBe(pickedB);
    expect(EVERYDAY_EVENT_IDS).toContain(pickedA);

    const richNeeds = { health: 90, energy: 70, hunger: 80, money: 50 };
    const brokeNeeds = { health: 90, energy: 70, hunger: 80, money: 0 };

    const wallet = createEverydayEvent('lost_wallet', richNeeds);
    expect(wallet.choices).toHaveLength(3);
    expect(resolveRandomEventChoice('lost_wallet', 'return_wallet', richNeeds, 0.2)?.moneyDelta).toBe(15);
    expect(resolveRandomEventChoice('lost_wallet', 'return_wallet', richNeeds, 0.9)?.killed).toBe(false);
    expect(resolveRandomEventChoice('lost_wallet', 'keep_wallet', richNeeds, 0.5)?.moneyDelta).toBe(35);

    const musician = createEverydayEvent('street_musician', richNeeds);
    expect(musician.choices).toHaveLength(3);
    expect(resolveRandomEventChoice('street_musician', 'tip', richNeeds, 0.5)?.moneyDelta).toBe(-8);
    expect(resolveRandomEventChoice('street_musician', 'tip', brokeNeeds, 0.5)?.moneyDelta).toBe(-0);

    const neighbor = createEverydayEvent('neighbor_favor', richNeeds);
    expect(neighbor.choices).toHaveLength(3);
    expect(resolveRandomEventChoice('neighbor_favor', 'help_bags', richNeeds, 0.5)?.moneyDelta).toBe(22);
    expect(resolveRandomEventChoice('neighbor_favor', 'decline', richNeeds, 0.5)?.killed).toBe(false);
  });

  it('triggers everyday emergent events in GameEngine and tracks eventsResolved', () => {
    const engine = new GameEngine({
      seed: 'everyday-engine-1',
      randomEventChance: 0,
      everydayEventChance: 1.0,
    });
    engine.setSpeed(5);
    for (let i = 0; i < 600; i += 1) {
      engine.step(0.25);
      if (engine.getSnapshot().activeEvent !== null) {
        break;
      }
    }
    const ev = engine.getSnapshot().activeEvent;
    expect(ev).not.toBeNull();
    expect(EVERYDAY_EVENT_IDS).toContain(ev!.id);
    expect(ev!.npc).toBeNull();

    const choiceId = ev!.choices[1]!.id;
    expect(engine.resolveEventChoice(choiceId)).toBe(true);
    expect(engine.getSnapshot().activeEvent).toBeNull();
    expect(engine.serialize().lifeProgressStats?.eventsResolved).toBe(1);
  });

  it('increments carTilesDriven while driving and unlocks road_trip milestone', () => {
    const engine = new GameEngine({ seed: 'road-trip-test', enableRandomEvents: false });
    expect(engine.enterCar()).toBe(true);
    expect(engine.setTargetTile(64, 16)).toBe(true);
    for (let i = 0; i < 40; i += 1) {
      engine.step(0.25);
    }
    const stats = engine.serialize().lifeProgressStats;
    expect((stats?.carTilesDriven ?? 0)).toBeGreaterThan(25);
    const roadTrip = engine.getSnapshot().milestones.find((m) => m.id === 'road_trip');
    expect(roadTrip?.unlocked).toBe(true);
  });
});
