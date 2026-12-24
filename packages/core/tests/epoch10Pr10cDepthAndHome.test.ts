import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  SAVE_SCHEMA_VERSION,
  WorldMap,
  getFixedWorld,
} from '../src/index.js';
import { PLAYER_HOME_ID } from '../src/world/houseBlueprint.js';

describe('Epoch 10 PR 10C — player_home foyer clearance & Bem Preparado morning buff', () => {
  it('moves bookshelf off foyer tile (5, 8) to (4, 8) while preserving 13 props and full room/bed/fridge reachability', () => {
    const fixed = getFixedWorld();
    const homeProps = fixed.furniture.filter((f) => f.buildingId === PLAYER_HOME_ID);
    expect(homeProps.length).toBe(13);

    const bookshelf = homeProps.find((f) => f.kind === 'bookshelf');
    expect(bookshelf).toBeDefined();
    expect(bookshelf!.tx).toBe(4);
    expect(bookshelf!.ty).toBe(8);

    const lamp = homeProps.find((f) => f.kind === 'lamp');
    expect(lamp).toBeDefined();
    expect(lamp!.tx).toBe(8);
    expect(lamp!.ty).toBe(8);

    const plantPot = homeProps.find((f) => f.kind === 'plant_pot');
    expect(plantPot).toBeDefined();
    expect(plantPot!.tx).toBe(5);
    expect(plantPot!.ty).toBe(8);

    // Front entry (6, 8) and east window (8, 7) are completely clear
    expect(homeProps.some((f) => f.tx === 6 && f.ty === 8)).toBe(false);
    expect(homeProps.some((f) => f.tx === 8 && f.ty === 7)).toBe(false);

    // BFS from front entry (6, 8) reaches bedroom bed landing (5, 4), fridge landing (7, 4), and east window (8, 7)
    const world = new WorldMap('home-foyer-10c');
    const visited = new Set<string>();
    const queue: Array<{ tx: number; ty: number }> = [{ tx: 6, ty: 8 }];
    visited.add('6,8');
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const;

    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const [dx, dy] of dirs) {
        const nx = cur.tx + dx;
        const ny = cur.ty + dy;
        if (nx < 4 || nx > 8 || ny < 4 || ny > 8) continue;
        const key = `${nx},${ny}`;
        if (visited.has(key)) continue;
        const edge = world.getEdgeBetween(cur.tx, cur.ty, nx, ny);
        if (edge === 'wall' || edge === 'window' || edge === 'door_locked') continue;
        if (!world.isWalkable(nx, ny)) continue;
        visited.add(key);
        queue.push({ tx: nx, ty: ny });
      }
    }

    expect(visited.has('6,8')).toBe(true);
    expect(visited.has('8,7')).toBe(true);
    expect(visited.has('5,5')).toBe(true);
    expect(visited.has('5,4')).toBe(true);
    expect(visited.has('7,4')).toBe(true);
    expect(visited.has('7,5')).toBe(true);
  });

  it('activates Bem Preparado after sleep + nutritious food + coffee, applies +15% XP / -20% energy drain, freezes on pause, and persists in SAVE_SCHEMA_VERSION = 1', () => {
    const engine = new GameEngine({ seed: 'morning-buff-10c', enableRandomEvents: false });
    const snap0 = engine.getSnapshot();
    expect(snap0.morningBuffMinutesRemaining ?? 0).toBe(0);

    // Baseline energy drain without buff over 60 game minutes (150 real seconds @ 1x = 0.4 min/s)
    const noBuff = new GameEngine({ seed: 'morning-buff-cmp', enableRandomEvents: false });
    noBuff.devSetNeed('energy', 90);
    noBuff.devSetNeed('hunger', 90);
    noBuff.step(0.25);
    const e0 = noBuff.getSnapshot().player.needs.energy;
    for (let i = 0; i < 600; i += 1) {
      noBuff.step(0.25);
    }
    const baseDrain = e0 - noBuff.getSnapshot().player.needs.energy;
    expect(baseDrain).toBeGreaterThan(0.5);

    // Hydrate partial checklist save & verify sanitization
    const savedBase = engine.serialize();
    expect(savedBase.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(SAVE_SCHEMA_VERSION).toBe(1);

    const withBuff = GameEngine.deserialize({
      ...savedBase,
      needs: { ...savedBase.needs, energy: 90, hunger: 90 },
      morningBuffMinutesRemaining: 9999, // clamped to 360
      morningBuffChecklist: { slept: true, breakfast: true, coffee: false },
    });
    expect(withBuff.getSnapshot().morningBuffMinutesRemaining).toBe(360);
    expect(withBuff.getSnapshot().morningBuffChecklist).toEqual({
      slept: true,
      breakfast: true,
      coffee: false,
    });

    // NaN safety on deserialize
    const withNaN = GameEngine.deserialize({
      ...savedBase,
      morningBuffMinutesRemaining: Number.NaN,
    });
    expect(withNaN.getSnapshot().morningBuffMinutesRemaining).toBe(0);

    // Pause freeze (INV-SIM-01): speed=0 and dt=0 never decrement morningBuffMinutesRemaining
    withBuff.setSpeed(0);
    withBuff.step(0.25);
    withBuff.step(0.25);
    expect(withBuff.getSnapshot().morningBuffMinutesRemaining).toBe(360);
    withBuff.setSpeed(1);
    withBuff.step(0);
    expect(withBuff.getSnapshot().morningBuffMinutesRemaining).toBe(360);

    // Active energy drain is ~20% lower than baseline over identical 150s window
    withBuff.step(0.25);
    const b0 = withBuff.getSnapshot().player.needs.energy;
    for (let i = 0; i < 600; i += 1) {
      withBuff.step(0.25);
    }
    const buffDrain = b0 - withBuff.getSnapshot().player.needs.energy;
    expect(withBuff.getSnapshot().morningBuffMinutesRemaining!).toBeLessThan(360);
    expect(withBuff.getSnapshot().morningBuffMinutesRemaining!).toBeGreaterThan(290);
    expect(buffDrain).toBeLessThan(baseDrain * 0.9);
    expect(buffDrain).toBeGreaterThan(baseDrain * 0.7);
  });

  it('grants +15% skill XP when eating nutritious food under active morning buff', () => {
    const base = new GameEngine({ seed: 'buff-xp-10c', enableRandomEvents: false });
    const boosted = new GameEngine({ seed: 'buff-xp-10c', enableRandomEvents: false });

    const sBase = GameEngine.deserialize({
      ...base.serialize(),
      inventoryItems: [{ itemId: 'apple', quantity: 2 }],
      morningBuffMinutesRemaining: 0,
    });
    const sBoost = GameEngine.deserialize({
      ...boosted.serialize(),
      inventoryItems: [{ itemId: 'apple', quantity: 2 }],
      morningBuffMinutesRemaining: 180,
    });

    sBase.consumeInventoryItem('apple');
    sBoost.consumeInventoryItem('apple');

    const baseXp = sBase.getSnapshot().skills.survival.xp;
    const boostXp = sBoost.getSnapshot().skills.survival.xp;
    expect(baseXp).toBeGreaterThan(0);
    expect(boostXp / baseXp).toBeCloseTo(1.15, 2);
  });

  it('completes the 3-step morning checklist deterministically across sleep + nutritious food + coffee', () => {
    const engine = new GameEngine({ seed: 'checklist-10c', enableRandomEvents: false });
    const hydrated = GameEngine.deserialize({
      ...engine.serialize(),
      morningBuffMinutesRemaining: 0,
      morningBuffChecklist: { slept: true, coffee: true, breakfast: false },
      inventoryItems: [{ itemId: 'apple', quantity: 1 }],
    });
    expect(hydrated.getSnapshot().morningBuffMinutesRemaining).toBe(0);
    hydrated.consumeInventoryItem('apple');
    const after = hydrated.getSnapshot();
    expect(after.morningBuffMinutesRemaining).toBe(360);
    expect(after.morningBuffChecklist).toEqual({
      slept: false,
      breakfast: false,
      coffee: false,
    });
  });
});
