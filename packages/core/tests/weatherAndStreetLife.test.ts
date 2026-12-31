import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  NpcManager,
  SavedLifeState,
  WEATHER_KINDS,
  WeatherKind,
  WeatherState,
  WorldMap,
  createInitialWeather,
  isPrecipitating,
  sanitizeWeatherState,
  stepWeather,
} from '../src/index.js';

describe('INV-BIZ-11: Deterministic Weather System & Persistence', () => {
  it('produces byte-identical weather across two engines with the same seed over 2+ in-game days', () => {
    const engineA = new GameEngine({ seed: 'weather-det-42', enableRandomEvents: false });
    const engineB = new GameEngine({ seed: 'weather-det-42', enableRandomEvents: false });
    engineA.setSpeed(2);
    engineB.setSpeed(2);

    // Step across ~2.5 in-game days (at 2x, 0.25s = 0.2 game min; use direct stepWeather + engine steps)
    // First test engine stepping directly for 600 steps (120 game minutes)
    for (let i = 0; i < 600; i += 1) {
      engineA.step(0.25);
      engineB.step(0.25);
    }
    expect(engineA.getSnapshot().weather).toEqual(engineB.getSnapshot().weather);

    // Also verify multi-day determinism via pure stepWeather over 3 full days (4320 min)
    let wA = createInitialWeather('weather-det-42', 0);
    let wB = createInitialWeather('weather-det-42', 0);
    for (let m = 0; m <= 4320; m += 30) {
      wA = stepWeather('weather-det-42', wA, m);
      wB = stepWeather('weather-det-42', wB, m);
      expect(wA).toEqual(wB);
    }
  });

  it('transitions monotonically across multi-day rollovers with valid intensity and varied kinds', () => {
    const seenKinds = new Set<WeatherKind>();
    for (const seed of ['alpha-1', 'beta-2', 'gamma-3', 'delta-4']) {
      let state = createInitialWeather(seed, 0);
      seenKinds.add(state.kind);
      let prevNext = state.nextChangeMinute;
      let transitions = 0;

      for (let m = 15; m <= 5760; m += 15) {
        const next = stepWeather(seed, state, m);
        expect(WEATHER_KINDS).toContain(next.kind);
        expect(next.intensity).toBeGreaterThanOrEqual(0);
        expect(next.intensity).toBeLessThanOrEqual(1);
        expect(next.nextChangeMinute).toBeGreaterThan(m);
        if (next.nextChangeMinute !== prevNext) {
          expect(next.nextChangeMinute).toBeGreaterThan(prevNext);
          prevNext = next.nextChangeMinute;
          transitions += 1;
        }
        seenKinds.add(next.kind);
        state = next;
      }

      expect(transitions).toBeGreaterThanOrEqual(12);
    }

    expect(seenKinds.has('clear')).toBe(true);
    expect(seenKinds.has('overcast')).toBe(true);
    expect(seenKinds.has('rain')).toBe(true);
    expect(seenKinds.has('storm')).toBe(true);
  });

  it('starts dry on Day 1 08:00 and freezes weather when speed === 0', () => {
    for (let i = 0; i < 20; i += 1) {
      const eng = new GameEngine({ seed: `dry-start-${i}`, enableRandomEvents: false });
      const w = eng.getSnapshot().weather;
      expect(isPrecipitating(w)).toBe(false);
      expect(['clear', 'overcast']).toContain(w.kind);
    }

    const engine = new GameEngine({ seed: 'freeze-test', enableRandomEvents: false });
    const before = engine.getSnapshot().weather;
    engine.setSpeed(0);
    for (let i = 0; i < 40; i += 1) {
      engine.step(0.25);
    }
    expect(engine.getSnapshot().weather).toEqual(before);
  });

  it('round-trips weather via serialize/deserialize and handles legacy & malformed saves safely', () => {
    const engine = new GameEngine({ seed: 'save-weather-seed', enableRandomEvents: false });
    const baseSaved = engine.serialize();

    // 1. Round-trip with explicit storm weather
    const stormWeather: WeatherState = { kind: 'storm', intensity: 0.94, nextChangeMinute: 500 };
    const stormSave: SavedLifeState = { ...baseSaved, weather: stormWeather };
    const loadedStorm = GameEngine.deserialize(stormSave, { enableRandomEvents: false });
    expect(loadedStorm.getSnapshot().weather).toEqual(stormWeather);
    expect(loadedStorm.serialize().weather).toEqual(stormWeather);

    // 2. Legacy save without weather field
    const legacySave: SavedLifeState = { ...baseSaved };
    delete legacySave.weather;
    const loadedLegacy = GameEngine.deserialize(legacySave, { enableRandomEvents: false });
    const legacyWeather = loadedLegacy.getSnapshot().weather;
    expect(WEATHER_KINDS).toContain(legacyWeather.kind);
    expect(legacyWeather.intensity).toBeGreaterThanOrEqual(0);
    expect(legacyWeather.intensity).toBeLessThanOrEqual(1);
    expect(legacyWeather.nextChangeMinute).toBeGreaterThan(legacySave.elapsedMinutes);

    // 3. Malformed weather field is sanitized deterministically
    const malformedA = sanitizeWeatherState(
      { kind: 'hurricane', intensity: Number.NaN, nextChangeMinute: -50 },
      'malformed-seed',
      120,
    );
    const malformedB = sanitizeWeatherState(null, 'malformed-seed', 120);
    expect(malformedA).toEqual(malformedB);
    expect(WEATHER_KINDS).toContain(malformedA.kind);
    expect(malformedA.nextChangeMinute).toBeGreaterThan(120);
  });

  it('deterministically re-anchors weather after huge elapsed-time jumps without thrashing', () => {
    const initial = createInitialWeather('jump-seed-1', 0);

    for (const jumpMinute of [100_000, 1_000_000]) {
      const jumpedA = stepWeather('jump-seed-1', initial, jumpMinute);
      const jumpedB = stepWeather('jump-seed-1', initial, jumpMinute);

      expect(jumpedA).toEqual(jumpedB);
      expect(WEATHER_KINDS).toContain(jumpedA.kind);
      expect(jumpedA.intensity).toBeGreaterThanOrEqual(0);
      expect(jumpedA.intensity).toBeLessThanOrEqual(1);
      expect(jumpedA.nextChangeMinute).toBeGreaterThan(jumpMinute);

      // Subsequent ticks before nextChangeMinute must NOT thrash
      const nextTick = stepWeather('jump-seed-1', jumpedA, jumpMinute + 1);
      expect(nextTick).toEqual(jumpedA);

      // Sanitize with stale nextChangeMinute also guarantees nextChangeMinute > elapsedMinutes
      const sanitized = sanitizeWeatherState(
        { kind: 'rain', intensity: 0.7, nextChangeMinute: 0 },
        'sanitize-seed',
        jumpMinute,
      );
      expect(sanitized.nextChangeMinute).toBeGreaterThan(jumpMinute);
      expect(stepWeather('sanitize-seed', sanitized, jumpMinute + 1)).toEqual(sanitized);
    }

    // Non-finite elapsedMinutes returns current unchanged
    expect(stepWeather('jump-seed-1', initial, Number.NaN)).toEqual(initial);
    expect(stepWeather('jump-seed-1', initial, Number.POSITIVE_INFINITY)).toEqual(initial);
  });
});

describe('INV-BIZ-08 (M5): Living Street Life & Weather Shelter Reactions', () => {
  it('resident NPCs sit on park benches, visit commercial shops, and socialize in plazas', () => {
    const engine = new GameEngine({ seed: 'street-life-m5', enableRandomEvents: false });
    const fixed = engine.world.getFixedWorldData();
    const benches = fixed.streetProps.filter((p) => p.kind === 'bench');
    const commercialDoors = new Set(
      fixed.buildings
        .filter((b) => b.kind !== 'player_home' && b.kind !== 'neighbor_house')
        .map((b) => `${b.doorTile.tx},${b.doorTile.ty}`),
    );

    // Keep weather dry at daytime (10:00) so NPCs perform full daytime routines
    const saved = engine.serialize();
    const drySave: SavedLifeState = {
      ...saved,
      elapsedMinutes: 120, // 10:00 Day 1
      weather: { kind: 'clear', intensity: 0, nextChangeMinute: 99999 },
    };

    const observedSitting = new Set<string>();
    const observedShop = new Set<string>();
    const observedPlaza = new Set<string>();

    // Sample across two seeds in Vila Aurora (player spawn) where benches, shops, and plaza all exist
    for (const seed of ['street-life-a', 'street-life-b']) {
      const sim = GameEngine.deserialize(
        { ...drySave, seed },
        { enableRandomEvents: false },
      );
      sim.setSpeed(2);

      // Simulate ~180 real seconds at 2x (360 effective sec)
      for (let i = 0; i < 720; i += 1) {
        sim.step(0.25);
        const snap = sim.getSnapshot();
        for (const npc of snap.npcs) {
          if (npc.activity === 'sitting') {
            expect(npc.seatFacing).toBeDefined();
            const adjacentToBench = benches.some(
              (b) => Math.abs(b.tx - npc.tileX) + Math.abs(b.ty - npc.tileY) === 1,
            );
            expect(adjacentToBench).toBe(true);
            observedSitting.add(npc.id);
          } else if (
            npc.activity === 'visiting_shop' ||
            ((npc.activity === 'browsing_shop' || npc.activity === 'sitting_table') &&
              npc.buildingId !== null &&
              npc.roleInBuilding === 'customer')
          ) {
            if (npc.activity === 'visiting_shop') {
              expect(commercialDoors.has(`${npc.tileX},${npc.tileY}`)).toBe(true);
            } else {
              expect(sim.world.isInteriorTile(npc.tileX, npc.tileY)).toBe(true);
            }
            observedShop.add(npc.id);
          } else if (npc.activity === 'plaza_social') {
            expect(sim.world.getTile(npc.tileX, npc.tileY)).toBe('park');
            observedPlaza.add(npc.id);
          }
        }
      }
    }

    expect(observedSitting.size).toBeGreaterThan(0);
    expect(observedShop.size).toBeGreaterThan(0);
    expect(observedPlaza.size).toBeGreaterThan(0);
  });

  it('outdoor NPCs hurry home to shelter during storm and re-emerge when weather clears', () => {
    const base = new GameEngine({ seed: 'storm-shelter-1', enableRandomEvents: false });
    const stormSave: SavedLifeState = {
      ...base.serialize(),
      elapsedMinutes: 120, // 10:00 daytime
      weather: { kind: 'storm', intensity: 0.95, nextChangeMinute: 99999 },
    };

    const stormEngine = GameEngine.deserialize(stormSave, { enableRandomEvents: false });
    expect(stormEngine.getSnapshot().npcs.length).toBeGreaterThan(0);

    // Step through storm until all outdoor NPCs finish sidewalk/crosswalk detours to indoor shelter
    stormEngine.setSpeed(2);
    for (let i = 0; i < 160; i += 1) {
      stormEngine.step(0.25);
    }
    // Zero calm NPCs left outdoors in storm while indoor workers & home residents stay visible indoors (F13/F14)
    const stormNpcs = stormEngine.getSnapshot().npcs;
    expect(stormNpcs.filter((n) => n.buildingId === null).length).toBe(0);
    expect(stormNpcs.some((n) => n.buildingId !== null && n.roleInBuilding === 'worker')).toBe(true);
    expect(stormNpcs.some((n) => n.buildingId !== null && n.roleInBuilding === 'resident')).toBe(true);

    // Now weather clears during daytime -> NPCs emerge outdoors again
    const clearSave: SavedLifeState = {
      ...stormEngine.serialize(),
      elapsedMinutes: 180, // 11:00 daytime
      weather: { kind: 'clear', intensity: 0, nextChangeMinute: 99999 },
    };
    const transitionSave: SavedLifeState = {
      ...base.serialize(),
      elapsedMinutes: 120,
      weather: { kind: 'storm', intensity: 0.95, nextChangeMinute: 160 },
    };
    const transEngine = GameEngine.deserialize(transitionSave, { enableRandomEvents: false });
    transEngine.setSpeed(2);
    for (let i = 0; i < 160; i += 1) {
      transEngine.step(0.25);
    }
    expect(transEngine.getSnapshot().npcs.filter((n) => n.buildingId === null).length).toBe(0);

    // Verify clear save immediately has NPCs outdoors
    const clearEngine = GameEngine.deserialize(clearSave, { enableRandomEvents: false });
    clearEngine.step(0.25);
    expect(clearEngine.getSnapshot().npcs.filter((n) => n.buildingId === null).length).toBeGreaterThan(0);
  });

  it('does not interrupt an NPC in talking activity even during a storm', () => {
    const base = new GameEngine({ seed: 'talk-storm-1', enableRandomEvents: false });
    const clearDaySave: SavedLifeState = {
      ...base.serialize(),
      elapsedMinutes: 120,
      weather: { kind: 'clear', intensity: 0, nextChangeMinute: 99999 },
    };
    const engine = GameEngine.deserialize(clearDaySave, { enableRandomEvents: false });
    const firstOutdoorNpc = engine.getSnapshot().npcs.find((n) => n.buildingId === null);
    expect(firstOutdoorNpc).toBeDefined();

    // Place player adjacent to the outdoor NPC and interact, then trigger storm
    const adjSave: SavedLifeState = {
      ...engine.serialize(),
      tileX: firstOutdoorNpc!.tileX,
      tileY: firstOutdoorNpc!.tileY + 1,
    };
    const talkEngine = GameEngine.deserialize(adjSave, { enableRandomEvents: false });
    const target = talkEngine.getSnapshot().npcs.find((n) => n.id === firstOutdoorNpc!.id);
    expect(target).toBeDefined();

    talkEngine.interactWithNpc(target!.id);
    for (let i = 0; i < 10 && !talkEngine.getSnapshot().activeDialogue; i += 1) {
      talkEngine.step(0.25);
    }

    const snapDuringTalk = talkEngine.getSnapshot();
    expect(snapDuringTalk.activeDialogue).not.toBeNull();
    const talkingNpc = snapDuringTalk.npcs.find((n) => n.id === target!.id);
    expect(talkingNpc?.activity).toBe('talking');

    // Trigger storm while talking: NPC must NEVER be interrupted
    talkEngine.devSetWeather('storm', 0.95);
    for (let i = 0; i < 20; i += 1) {
      talkEngine.step(0.25);
    }
    expect(talkEngine.getSnapshot().npcs.find((n) => n.id === target!.id)?.activity).toBe(
      'talking',
    );

    // After closing dialogue, NPC is free to shelter indoors from the storm
    talkEngine.closeDialogue();
    expect(talkEngine.getSnapshot().activeDialogue).toBeNull();
    for (let i = 0; i < 120; i += 1) {
      talkEngine.step(0.25);
    }
    const postStormTarget = talkEngine.getSnapshot().npcs.find((n) => n.id === target!.id);
    expect(postStormTarget === undefined || postStormTarget.buildingId !== null).toBe(true);
  });

  it('never leaves an NPC in sitting without seatFacing or stale activity without activityTarget in Serra Verde', () => {
    const world = new WorldMap('probe-m5-city-seed-1');
    const manager = new NpcManager('probe-m5-city-seed-1');
    const serraCenter = world.getFixedWorldData().cities.find((c) => c.id === 'serra_verde')!;
    manager.syncNearbyResidents(world, serraCenter.centerTx, serraCenter.centerTy, 10.0);

    const clearWeather: WeatherState = {
      kind: 'clear',
      intensity: 0,
      nextChangeMinute: 100_000,
    };

    let sawSitting = false;
    // 240s daytime simulation (1200 ticks at dt=0.2s)
    for (let tick = 0; tick < 1200; tick += 1) {
      manager.step(world, 0.2, 10.0, clearWeather);
      for (const npc of manager.getSnapshots()) {
        if (npc.activity === 'sitting') {
          sawSitting = true;
          expect(npc.seatFacing).toBeDefined();
          expect(['N', 'S', 'E', 'W']).toContain(npc.seatFacing);
          expect(npc.activityTarget).toBeDefined();
        } else if (npc.activity === 'visiting_shop' || npc.activity === 'plaza_social') {
          expect(npc.activityTarget).toBeDefined();
        }
      }
    }

    expect(sawSitting).toBe(true);
  });

  it('shelters 100% of dispersed Serra Verde NPCs to at_home during a storm', () => {
    const world = new WorldMap('probe-m5-allcity-storm');
    const manager = new NpcManager('probe-m5-allcity-storm');
    const serraCenter = world.getFixedWorldData().cities.find((c) => c.id === 'serra_verde')!;
    manager.syncNearbyResidents(world, serraCenter.centerTx, serraCenter.centerTy, 10.0);

    const clearWeather: WeatherState = {
      kind: 'clear',
      intensity: 0,
      nextChangeMinute: 100_000,
    };
    const stormWeather: WeatherState = {
      kind: 'storm',
      intensity: 0.95,
      nextChangeMinute: 100_000,
    };

    // 120s clear daytime dispersion (600 ticks at dt=0.2s)
    for (let tick = 0; tick < 600; tick += 1) {
      manager.step(world, 0.2, 10.0, clearWeather);
    }
    expect(manager.getSnapshots().length).toBeGreaterThan(0);

    // 200s storm sheltering (1000 ticks at dt=0.2s)
    for (let tick = 0; tick < 1000; tick += 1) {
      manager.step(world, 0.2, 10.5, stormWeather);
    }
    // 100% of outdoor Serra Verde NPCs sheltered indoors; indoor workers & residents remain physically visible indoors
    expect(manager.getOutdoorPositions(world).length).toBe(0);
    expect(manager.getSnapshots().every((n) => n.buildingId !== null)).toBe(true);
  });
});
