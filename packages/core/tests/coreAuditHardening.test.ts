import { describe, expect, it } from 'vitest';
import {
  CAR_TRUNK_MAX_ITEMS,
  FIXED_ROAD_SPLINES,
  GAME_MINUTES_PER_REAL_SECOND,
  GameEngine,
  INVENTORY_MAX_ITEMS,
  MAX_COMBINED_WORK_SPEED,
  MAX_NPC_MEMORIES,
  WORLD_SIZE_TILES,
  findCarPath,
  findPath,
  getFixedWorld,
  isVehicleBlockedTile,
  sampleRoadSpline,
  sanitizeNpcMemories,
  tileKey,
  type FoodItemId,
  type GameSpeed,
} from '../src/index.js';

describe('M1 Core Audit Hardening & Perf Regression Suite (CORE-01..CORE-12, UI-03)', () => {
  it('CORE-01: prevents vehicle and sprinting player wall tunneling at 20x speed', () => {
    const carEngine = new GameEngine({ seed: 'core01-car-20x', enableRandomEvents: false });
    expect(carEngine.enterCar()).toBe(true);
    carEngine.setSpeed(20);
    // Drive full throttle north directly toward player_home / sidewalk / building line
    carEngine.setVehicleControls({ throttle: 1, brake: 0, steer: -1, handbrake: false });
    for (let i = 0; i < 16; i += 1) {
      carEngine.step(0.25);
      const snap = carEngine.getSnapshot();
      expect(Number.isFinite(snap.car.x)).toBe(true);
      expect(Number.isFinite(snap.car.y)).toBe(true);
      expect(isVehicleBlockedTile(carEngine.world, snap.car.tileX, snap.car.tileY)).toBe(false);
    }

    // Sprinting player at 20x speed toward locked neighbor house / north wall
    const footEngine = new GameEngine({ seed: 'core01-foot-20x', enableRandomEvents: false });
    footEngine.setSpeed(20);
    footEngine.setPlayerMoveVector(1, -0.5, true);
    for (let i = 0; i < 16; i += 1) {
      footEngine.step(0.25);
      const snap = footEngine.getSnapshot();
      expect(footEngine.world.isWalkable(snap.player.tileX, snap.player.tileY)).toBe(true);
      expect(footEngine.world.isTileEscapable(snap.player.tileX, snap.player.tileY)).toBe(true);
    }
  });

  it('CORE-02: caps combined work speed at 40x and prevents fastForwardActiveAction overshoot, dialogue bug, and speed=0 lock', () => {
    const fixed = getFixedWorld();
    const workBuilding = fixed.buildings.find((b) => b.kind === 'work_building');
    const workPoi = fixed.pois.find((p) => p.kind === 'work');
    expect(workBuilding).toBeDefined();
    expect(workPoi).toBeDefined();

    const saved = new GameEngine({ seed: 'core02-work-20x', enableRandomEvents: false }).serialize();
    saved.tileX = workBuilding!.doorTile.tx;
    saved.tileY = workBuilding!.doorTile.ty;
    saved.playerX = workBuilding!.doorTile.tx;
    saved.playerY = workBuilding!.doorTile.ty;
    const engine = GameEngine.deserialize(saved, { enableRandomEvents: false });
    engine.devSetNeed('energy', 95);
    engine.devSetNeed('hunger', 95);
    engine.devSetNeed('health', 100);

    expect(engine.triggerPoiAction(workPoi!.id)).toBe(true);
    for (let i = 0; i < 60 && !engine.getSnapshot().player.activeAction; i += 1) {
      engine.step(0.2);
    }
    expect(engine.getSnapshot().player.activeAction?.kind).toBe('work');

    // Verify 20x speed combined with work is capped at MAX_COMBINED_WORK_SPEED (40x)
    engine.setSpeed(20);
    const beforeMin = engine.getSnapshot().clock.elapsedMinutes;
    engine.step(0.25);
    const afterMin = engine.getSnapshot().clock.elapsedMinutes;
    const expectedStepMinutes = 0.25 * MAX_COMBINED_WORK_SPEED * GAME_MINUTES_PER_REAL_SECOND;
    expect(afterMin - beforeMin).toBeCloseTo(expectedStepMinutes, 4);

    // Fast-forward at speed=20 should complete cleanly without 39-min overshoot and restore speed=20
    const remainingBefore = engine.getSnapshot().player.activeAction!.remainingMinutes;
    const res = engine.fastForwardActiveAction();
    expect(res).not.toBeNull();
    expect(res!.outcome).toBe('completed');
    expect(res!.elapsedGameMinutes).toBeGreaterThanOrEqual(remainingBefore - 0.5);
    expect(res!.elapsedGameMinutes).toBeLessThanOrEqual(remainingBefore + 2.5);
    expect(engine.getSnapshot().speed).toBe(20);

    // Fast-forward at speed=0 during sleep restores speed=0
    const sleepEngine = new GameEngine({ seed: 'core02-sleep-0x', enableRandomEvents: false });
    sleepEngine.devSetNeed('energy', 40);
    sleepEngine.devSetNeed('hunger', 90);
    const bed = sleepEngine
      .getVisibleChunks(1)
      .flatMap((c) => c.furniture)
      .find((f) => f.kind === 'bed');
    expect(bed).toBeDefined();
    expect(sleepEngine.triggerFurnitureAction(bed!.id)).toBe(true);
    for (let i = 0; i < 200 && !sleepEngine.getSnapshot().player.activeAction; i += 1) {
      sleepEngine.step(0.1);
    }
    sleepEngine.setSpeed(0);
    const sleepRes = sleepEngine.fastForwardActiveAction();
    expect(sleepRes).not.toBeNull();
    expect(sleepRes!.outcome).toBe('completed');
    expect(sleepEngine.getSnapshot().speed).toBe(0);

    // Fast-forward returns null if activeDialogue is open
    const dlgEngine = new GameEngine({ seed: 'core02-dialogue', enableRandomEvents: false });
    for (let i = 0; i < 10; i += 1) dlgEngine.step(0.1);
    const npc = dlgEngine.getSnapshot().npcs.find((n) => n.activity !== 'at_home');
    expect(npc).toBeDefined();
    dlgEngine.interactWithNpc(npc!.id);
    for (let i = 0; i < 400 && !dlgEngine.getSnapshot().activeDialogue; i += 1) {
      dlgEngine.step(0.15);
    }
    expect(dlgEngine.getSnapshot().activeDialogue).not.toBeNull();
    expect(dlgEngine.fastForwardActiveAction()).toBeNull();
  });

  it('CORE-03 & CORE-04: precomputed O(1) grids and BinaryMinHeap A* produce consistent deterministic results', () => {
    const fixed = getFixedWorld();
    expect(fixed.walkableGrid.length).toBe(WORLD_SIZE_TILES * WORLD_SIZE_TILES);
    expect(fixed.interiorGrid.length).toBe(WORLD_SIZE_TILES * WORLD_SIZE_TILES);
    expect(fixed.buildingGrid.length).toBe(WORLD_SIZE_TILES * WORLD_SIZE_TILES);
    expect(fixed.streetPropGrid.length).toBe(WORLD_SIZE_TILES * WORLD_SIZE_TILES);

    const engine = new GameEngine({ seed: 'core03-04', enableRandomEvents: false });
    // Outdoor empty edges return the same frozen object reference (zero per-query allocation)
    const edgesA = engine.world.getTileEdges(6, 12);
    const edgesB = engine.world.getTileEdges(7, 12);
    expect(edgesA).toBe(edgesB);
    expect(Object.isFrozen(edgesA)).toBe(true);

    // A* min-heap determinism & optimality
    const path1 = findPath(
      (fx, fy, nx, ny) => engine.world.canStepBetween(fx, fy, nx, ny),
      { tx: 6, ty: 9 },
      { tx: 20, ty: 12 },
      1000,
    );
    const path2 = findPath(
      (fx, fy, nx, ny) => engine.world.canStepBetween(fx, fy, nx, ny),
      { tx: 6, ty: 9 },
      { tx: 20, ty: 12 },
      1000,
    );
    expect(path1.length).toBeGreaterThan(0);
    expect(path1).toEqual(path2);

    const carPath = findCarPath(
      (x, y) => engine.world.getTile(x, y),
      new Set<string>([tileKey(12, 12)]),
      { tx: 6, ty: 12 },
      { tx: 30, ty: 12 },
    );
    expect(carPath.length).toBeGreaterThan(0);
    expect(carPath.some((p) => p.tx === 12 && p.ty === 12)).toBe(false);
  });

  it('CORE-05: honkCarHorn enforces cooldown/alertTimer anti-spam and updates lastMetDay/lastMetMinute', () => {
    const engine = new GameEngine({ seed: 'core05-horn-spam', enableRandomEvents: false });
    expect(engine.enterCar()).toBe(true);
    // Advance briefly so outdoor NPCs are near the car
    for (let i = 0; i < 40; i += 1) {
      engine.step(0.25);
    }
    // Find an outdoor NPC and move car within 6 tiles if needed via deserialize
    const snap0 = engine.getSnapshot();
    const targetNpc = snap0.npcs.find((n) => n.activity !== 'at_home' && n.activity !== 'talking');
    expect(targetNpc).toBeDefined();

    // Place car near the outdoor NPC on a nearby road tile
    const nearRoad = engine.world.findNearestSafeRoadTile(targetNpc!.tileX, targetNpc!.tileY);
    const saved = engine.serialize();
    saved.inCar = true;
    saved.carTileX = nearRoad.tx;
    saved.carTileY = nearRoad.ty;
    saved.carX = nearRoad.tx;
    saved.carY = nearRoad.ty;
    saved.tileX = nearRoad.tx;
    saved.tileY = nearRoad.ty;
    const loaded = GameEngine.deserialize(saved, { enableRandomEvents: false });
    loaded.step(0.1);

    // Spam honk 5 times back-to-back
    loaded.honkCarHorn();
    const afterFirst = loaded.getSnapshot().relationships;
    loaded.honkCarHorn();
    loaded.honkCarHorn();
    loaded.honkCarHorn();
    loaded.honkCarHorn();
    const afterSpam = loaded.getSnapshot().relationships;

    // Affinity and memory counts must NOT drop further from spamming
    expect(afterSpam.length).toBe(afterFirst.length);
    for (let i = 0; i < afterFirst.length; i += 1) {
      expect(afterSpam[i]!.affinity).toBe(afterFirst[i]!.affinity);
      expect(afterSpam[i]!.memories.length).toBe(afterFirst[i]!.memories.length);
      expect(afterSpam[i]!.lastMetDay).toBe(loaded.getSnapshot().clock.day);
    }
  });

  it('CORE-06: deserialize preserves valid off-road parked car and rescues blocked car', () => {
    const base = new GameEngine({ seed: 'core06-offroad', enableRandomEvents: false });
    // Find a valid sidewalk/grass tile not blocked for vehicles
    const offRoadTx = 6;
    const offRoadTy = 10;
    expect(base.world.getTile(offRoadTx, offRoadTy)).not.toBe('road');
    expect(isVehicleBlockedTile(base.world, offRoadTx, offRoadTy)).toBe(false);

    const savedOffRoad = base.serialize();
    savedOffRoad.carTileX = offRoadTx;
    savedOffRoad.carTileY = offRoadTy;
    savedOffRoad.carX = offRoadTx;
    savedOffRoad.carY = offRoadTy;

    const restoredOffRoad = GameEngine.deserialize(savedOffRoad, { enableRandomEvents: false });
    const offRoadSnap = restoredOffRoad.getSnapshot();
    expect(offRoadSnap.car.tileX).toBe(offRoadTx);
    expect(offRoadSnap.car.tileY).toBe(offRoadTy);

    // Now place car inside a building (blocked) -> must rescue to a safe road tile
    const savedBlocked = base.serialize();
    savedBlocked.carTileX = 6;
    savedBlocked.carTileY = 6;
    savedBlocked.carX = 6;
    savedBlocked.carY = 6;
    const restoredBlocked = GameEngine.deserialize(savedBlocked, { enableRandomEvents: false });
    const blockedSnap = restoredBlocked.getSnapshot();
    expect(restoredBlocked.world.isSafeRoadTile(blockedSnap.car.tileX, blockedSnap.car.tileY)).toBe(
      true,
    );
  });

  it('CORE-07 & UI-03: exposes lightweight isAlive() and isInCar() getters matching snapshot state', () => {
    const engine = new GameEngine({ seed: 'ui03-getters', enableRandomEvents: false });
    expect(engine.isAlive()).toBe(true);
    expect(engine.isInCar()).toBe(false);

    expect(engine.enterCar()).toBe(true);
    expect(engine.isInCar()).toBe(true);
    expect(engine.exitCar()).toBe(true);
    expect(engine.isInCar()).toBe(false);

    engine.devSetNeed('health', 0);
    expect(engine.isAlive()).toBe(false);
    expect(engine.getSnapshot().status).toBe('dead');
  });

  it('CORE-08: blocks POI, furniture, NPC, and shop/inventory actions while inCar or in activeDialogue', () => {
    const engine = new GameEngine({ seed: 'core08-guards', enableRandomEvents: false });
    const workPoi = getFixedWorld().pois.find((p) => p.kind === 'work');
    const bed = engine
      .getVisibleChunks(1)
      .flatMap((c) => c.furniture)
      .find((f) => f.kind === 'bed');
    expect(workPoi).toBeDefined();
    expect(bed).toBeDefined();

    // While inCar: POI, furniture, shop, fridge, NPC interactions must be blocked
    expect(engine.enterCar()).toBe(true);
    expect(engine.triggerPoiAction(workPoi!.id)).toBe(false);
    expect(engine.triggerFurnitureAction(bed!.id)).toBe(false);
    expect(engine.buyShopItem('market', 'banana')).toBe(false);
    expect(engine.exitCar()).toBe(true);

    // While in activeDialogue: POI, furniture, consumeInventoryItem must be blocked
    for (let i = 0; i < 10; i += 1) engine.step(0.1);
    const npc = engine.getSnapshot().npcs.find((n) => n.activity !== 'at_home');
    expect(npc).toBeDefined();
    expect(engine.interactWithNpc(npc!.id)).toBe(true);
    for (let i = 0; i < 400 && !engine.getSnapshot().activeDialogue; i += 1) {
      engine.step(0.15);
    }
    expect(engine.getSnapshot().activeDialogue).not.toBeNull();
    expect(engine.triggerPoiAction(workPoi!.id)).toBe(false);
    expect(engine.triggerFurnitureAction(bed!.id)).toBe(false);
    expect(engine.consumeInventoryItem('cereal_bar')).toBe(false);
  });

  it('CORE-10: sanitizes adversarial npcMemories and inventory/trunk/fridge slots on deserialize', () => {
    const sanitized = sanitizeNpcMemories([
      null,
      { personaId: '', npcName: 'Bad' },
      {
        personaId: 'npc_001',
        npcName: 'Ana',
        npcProfile: 'invalid_profile',
        affinity: 9999,
        knownTopics: ['work', 'work', '', 123, 'hobby'],
        memories: [
          { day: Number.NaN, kind: 'gift', summary: 'bad day' },
          { day: 2, kind: 'bogus_kind', summary: 'bad kind' },
          ...Array.from({ length: 12 }, (_, idx) => ({
            day: idx + 1.9,
            kind: 'compliment',
            summary: `m${idx}`,
          })),
        ],
      },
      // Duplicate personaId must be ignored
      { personaId: 'npc_001', npcName: 'Ana Duplicate', affinity: -50 },
    ]);

    expect(sanitized.length).toBe(1);
    expect(sanitized[0]!.npcProfile).toBe('extrovertido');
    expect(sanitized[0]!.affinity).toBe(100);
    expect(sanitized[0]!.knownTopics).toEqual(['work', 'hobby']);
    expect(sanitized[0]!.memories.length).toBe(MAX_NPC_MEMORIES);
    expect(sanitized[0]!.memories[0]!.day).toBe(5);
    expect(sanitized[0]!.memories[MAX_NPC_MEMORIES - 1]!.day).toBe(12);

    // Adversarial inventory & trunk slots on deserialize
    const base = new GameEngine({ seed: 'core10-inv', enableRandomEvents: false });
    const saved = base.serialize();
    saved.inventoryItems = [
      { itemId: 'banana', quantity: Number.POSITIVE_INFINITY },
      { itemId: 'apple', quantity: Number.NaN },
      { itemId: 'cereal_bar', quantity: 5.9 },
      { itemId: 'cereal_bar', quantity: 10 },
      { itemId: 'sandwich', quantity: 5 },
    ];
    saved.carTrunkStock = [
      { itemId: 'banana', quantity: 6.7 },
      { itemId: 'banana', quantity: 6 },
    ];
    const loaded = GameEngine.deserialize(saved, { enableRandomEvents: false });
    const snap = loaded.getSnapshot();
    expect(snap.inventory.totalItems).toBe(INVENTORY_MAX_ITEMS);
    expect(snap.inventory.items.length).toBe(1);
    expect(snap.inventory.items[0]).toEqual({ itemId: 'cereal_bar', quantity: INVENTORY_MAX_ITEMS });
    expect(snap.carTrunkStock).toEqual([{ itemId: 'banana', quantity: CAR_TRUNK_MAX_ITEMS }]);
  });

  it('CORE-11 & CORE-12: FIXED_ROAD_SPLINES determinism and ICU-independent devAddMoney log formatting', () => {
    expect(FIXED_ROAD_SPLINES.length).toBeGreaterThanOrEqual(7);
    for (const spline of FIXED_ROAD_SPLINES) {
      const a = sampleRoadSpline(spline.points, 24);
      const b = sampleRoadSpline(spline.points, 24);
      expect(a).toEqual(b);
      expect(a.length).toBeGreaterThan(2);
      for (const pt of a) {
        expect(Number.isFinite(pt.x)).toBe(true);
        expect(Number.isFinite(pt.y)).toBe(true);
        expect(pt.x).toBeGreaterThanOrEqual(0);
        expect(pt.x).toBeLessThanOrEqual(WORLD_SIZE_TILES);
        expect(pt.y).toBeGreaterThanOrEqual(0);
        expect(pt.y).toBeLessThanOrEqual(WORLD_SIZE_TILES);
      }
    }

    const engine = new GameEngine({ seed: 'core12-format', enableRandomEvents: false });
    expect(engine.devAddMoney(10000)).toBe(true);
    expect(engine.getSnapshot().logs.some((l) => l.message === '[DEV] +$10.000 adicionados.')).toBe(
      true,
    );
  });

  it('CORE-10b: rejects Object.prototype keys in inventory/trunk/fridge, guards malformed exploredTiles, and isolates serialize().npcMemories', () => {
    const base = new GameEngine({ seed: 'core10b-proto', enableRandomEvents: false });
    const protoSlots = [
      { itemId: 'toString' as FoodItemId, quantity: 2 },
      { itemId: 'constructor' as FoodItemId, quantity: 1 },
      { itemId: 'valueOf' as FoodItemId, quantity: 1 },
      { itemId: 'hasOwnProperty' as FoodItemId, quantity: 1 },
    ];
    const saved = base.serialize();
    saved.inventoryItems = protoSlots;
    saved.carTrunkStock = protoSlots;
    saved.fridgeStock = protoSlots;
    // Malformed non-array exploredTiles must not throw
    (saved as unknown as { exploredTiles: unknown }).exploredTiles = 12345;

    const loaded = GameEngine.deserialize(saved, { enableRandomEvents: false });
    const snap = loaded.getSnapshot();
    expect(snap.inventory.items).toEqual([]);
    expect(snap.carTrunkStock).toEqual([]);
    expect(snap.fridgeStock).toEqual([]);
    expect(loaded.consumeInventoryItem('toString' as FoodItemId)).toBe(false);

    // Mutating serialize().npcMemories must not alias internal snapshot cache
    for (let i = 0; i < 10; i += 1) loaded.step(0.1);
    const npc = loaded.getSnapshot().npcs.find((n) => n.activity !== 'at_home');
    expect(npc).toBeDefined();
    loaded.interactWithNpc(npc!.id);
    for (let i = 0; i < 400 && !loaded.getSnapshot().activeDialogue; i += 1) {
      loaded.step(0.15);
    }
    const serialized = loaded.serialize();
    expect(serialized.npcMemories && serialized.npcMemories.length).toBeGreaterThan(0);
    const origAffinity = serialized.npcMemories![0]!.affinity;
    serialized.npcMemories![0]!.affinity = -999;
    serialized.npcMemories![0]!.knownTopics.push('mutated_topic');
    serialized.npcMemories!.pop();

    const snapAfterMutation = loaded.getSnapshot();
    expect(snapAfterMutation.relationships.length).toBeGreaterThan(0);
    expect(snapAfterMutation.relationships[0]!.affinity).toBe(origAffinity);
    expect(snapAfterMutation.relationships[0]!.knownTopics).not.toContain('mutated_topic');
  });

  it('CORE-02b: bed fastForwardActiveAction completes accurately and fast across all speeds (0, 1, 2, 5, 20)', () => {
    const speeds: readonly GameSpeed[] = [0, 1, 2, 5, 20];

    const runBedFastForward = (speed: GameSpeed, seedSuffix: string) => {
      const engine = new GameEngine({
        seed: `core02b-bed-${seedSuffix}`,
        enableRandomEvents: false,
      });
      engine.devSetNeed('energy', 35);
      engine.devSetNeed('hunger', 95);
      engine.devSetNeed('health', 100);
      const bed = engine
        .getVisibleChunks(1)
        .flatMap((c) => c.furniture)
        .find((f) => f.kind === 'bed');
      expect(bed).toBeDefined();
      expect(engine.triggerFurnitureAction(bed!.id)).toBe(true);
      for (let i = 0; i < 200 && !engine.getSnapshot().player.activeAction; i += 1) {
        engine.step(0.1);
      }
      const actionBefore = engine.getSnapshot().player.activeAction;
      expect(actionBefore?.kind).toBe('bed');
      const remainingBefore = actionBefore!.remainingMinutes;

      engine.setSpeed(speed);
      const t0 = performance.now();
      const res = engine.fastForwardActiveAction();
      const elapsedMs = performance.now() - t0;

      expect(res).not.toBeNull();
      expect(res!.outcome).toBe('completed');
      expect(res!.elapsedGameMinutes).toBeGreaterThanOrEqual(remainingBefore - 0.5);
      expect(res!.elapsedGameMinutes).toBeLessThanOrEqual(remainingBefore + 2.0);
      expect(engine.getSnapshot().speed).toBe(speed);

      // Verify NPCs remained finite during single-slice activeAction fast-forward
      for (const npc of engine.getSnapshot().npcs) {
        expect(Number.isFinite(npc.x)).toBe(true);
        expect(Number.isFinite(npc.y)).toBe(true);
      }
      return elapsedMs;
    };

    // Warm up JIT once, then verify all 5 speeds stay well under 250ms
    // (2-vCPU parallel Vitest headroom with 980-resident LOD + 12-car traffic)
    runBedFastForward(1, 'warmup');
    for (const speed of speeds) {
      const elapsedMs = runBedFastForward(speed, `speed-${speed}`);
      expect(elapsedMs).toBeLessThan(250);
    }
  });
});
