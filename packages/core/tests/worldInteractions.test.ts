import { describe, expect, it } from 'vitest';
import {
  ALL_ITEMS_LIST,
  BUS_FARE,
  FIXED_CITIES,
  FOOD_CATALOG,
  GameEngine,
  INVENTORY_MAX_ITEMS,
  PLAYER_HOME_ID,
  SHOP_CATALOGS,
  SavedLifeState,
  ShopKind,
  getFixedWorld,
  getShopKindForBuilding,
  roomKey,
  tileKey,
} from '../src/index.js';

function createEngineAt(
  tx: number,
  ty: number,
  overrides: Partial<SavedLifeState> = {},
): GameEngine {
  const base = new GameEngine({ seed: 'm4-test-seed', enableRandomEvents: false });
  const saved = base.serialize();
  return GameEngine.deserialize(
    {
      ...saved,
      tileX: tx,
      tileY: ty,
      ...overrides,
    },
    { enableRandomEvents: false },
  );
}

describe('M4: Deep World Interactions, Building Systems & Urban Services', () => {
  it('supports manual door open/close, player_home lock/unlock without H1 rescue teleport, and neighbor door knock', () => {
    // Player starts at (6, 9) right outside player_home front door (6,9:north)
    const engine = new GameEngine({ seed: 'm4-door-test', enableRandomEvents: false });

    // Open front door manually
    let snap = engine.getSnapshot();
    const openOpt = snap.nearbyInteractions.find((o) => o.kind === 'door_toggle');
    expect(openOpt).toBeDefined();
    expect(engine.executeWorldInteraction(openOpt!.id)).toBe(true);
    snap = engine.getSnapshot();
    expect(snap.openDoors).toContain('6,9:north');
    expect(engine.world.getEdgeByKey('6,9:north')).toBe('door_open');

    // Close front door manually
    const closeOpt = snap.nearbyInteractions.find((o) => o.kind === 'door_toggle');
    expect(closeOpt?.label).toBe('Fechar Porta');
    expect(engine.executeWorldInteraction(closeOpt!.id)).toBe(true);
    expect(engine.world.getEdgeByKey('6,9:north')).toBe('door_closed');

    // Step inside player_home at (6, 8) and lock the front door from inside
    const inside = createEngineAt(6, 8);
    let inSnap = inside.getSnapshot();
    const lockOpt = inSnap.nearbyInteractions.find(
      (o) => o.kind === 'door_lock' && o.id === 'door:lock:6,9:north',
    );
    expect(lockOpt).toBeDefined();
    expect(inside.executeWorldInteraction(lockOpt!.id)).toBe(true);
    expect(inside.world.getEdgeByKey('6,9:north')).toBe('door_locked');

    // CRITICAL H1 safeguard: moving inside locked home or deserializing must NOT rescue/teleport player out
    expect(inside.setTargetTile(6, 7)).toBe(true);
    inSnap = inside.getSnapshot();
    expect(inSnap.player.currentBuildingId).toBe(PLAYER_HOME_ID);

    const savedLocked = inside.serialize();
    expect(savedLocked.lockedDoors).toContain('6,9:north');
    const restored = GameEngine.deserialize(savedLocked, { enableRandomEvents: false });
    const restoredSnap = restored.getSnapshot();
    expect(restoredSnap.player.tileX).toBe(6);
    expect(restoredSnap.player.tileY).toBe(8);
    expect(restoredSnap.lockedDoors).toContain('6,9:north');

    // Unlocking works
    const unlockOpt = restoredSnap.nearbyInteractions.find(
      (o) => o.kind === 'door_lock' && o.id === 'door:lock:6,9:north',
    );
    expect(unlockOpt?.label).toBe('Destrancar Porta');
    expect(restored.executeWorldInteraction(unlockOpt!.id)).toBe(true);
    expect(restored.world.getEdgeByKey('6,9:north')).toBe('door_closed');

    // Neighbor locked door: knocking logs deterministic resident response
    const fixed = getFixedWorld();
    const lockedNeighbor = fixed.buildings.find((b) => {
      if (b.kind !== 'neighbor_house') return false;
      return engine.world.getEdgeBetween(
        b.doorTile.tx,
        b.doorTile.ty,
        b.doorTile.tx,
        b.doorTile.ty - 1,
      ) === 'door_locked';
    });
    expect(lockedNeighbor).toBeDefined();
    const atNeighbor = createEngineAt(lockedNeighbor!.doorTile.tx, lockedNeighbor!.doorTile.ty);
    const knockOpt = atNeighbor.getSnapshot().nearbyInteractions.find((o) => o.kind === 'door_knock');
    expect(knockOpt).toBeDefined();
    expect(atNeighbor.executeWorldInteraction(knockOpt!.id)).toBe(true);
    const lastLog = atNeighbor.getSnapshot().logs.at(-1)?.message ?? '';
    expect(lastLog).toContain('bateu na porta');
  });

  it('toggles windows and dynamically blocks line-of-sight when curtains are closed', () => {
    // Standing at walkable (8, 7) inside player_home facing east toward window 9,7:west
    const engine = createEngineAt(8, 7, { facingX: 1, facingY: 0 });
    let snap = engine.getSnapshot();

    // Outside tile (9, 7) should be visible through the uncurtained window
    expect(snap.visibility.visibleTiles).toContain(tileKey(9, 7));

    // Toggle window open
    const winOpt = snap.nearbyInteractions.find(
      (o) => o.kind === 'window_toggle' && o.id === 'window:toggle:9,7:west',
    );
    expect(winOpt).toBeDefined();
    expect(engine.executeWorldInteraction(winOpt!.id)).toBe(true);
    expect(engine.getSnapshot().openWindows).toContain('9,7:west');

    // Close curtain on 9,7:west -> (9, 7) must immediately leave visibleTiles
    const curtainOpt = engine
      .getSnapshot()
      .nearbyInteractions.find(
        (o) => o.kind === 'curtain_toggle' && o.id === 'curtain:toggle:9,7:west',
      );
    expect(curtainOpt).toBeDefined();
    expect(engine.executeWorldInteraction(curtainOpt!.id)).toBe(true);

    snap = engine.getSnapshot();
    expect(snap.closedCurtains).toContain('9,7:west');
    expect(snap.visibility.visibleTiles).not.toContain(tileKey(9, 7));

    // Reopen curtain -> (9, 7) becomes visible again
    expect(engine.executeWorldInteraction(curtainOpt!.id)).toBe(true);
    expect(engine.getSnapshot().visibility.visibleTiles).toContain(tileKey(9, 7));

    // Outdoors right next to window 9,7:west -> curtains and windows must NOT be offered
    const outside = createEngineAt(9, 7, { facingX: -1, facingY: 0 });
    const outsideOpts = outside.getSnapshot().nearbyInteractions;
    expect(outside.getSnapshot().player.currentBuildingId).toBeNull();
    expect(outsideOpts.some((o) => o.kind === 'curtain_toggle')).toBe(false);
    expect(outsideOpts.some((o) => o.kind === 'window_toggle')).toBe(false);
  });

  it('toggles per-room lights (litRooms) and uses interior appliances without mutating clock directly', () => {
    // Inside player_home living/kitchen area (6, 7) -> check room light toggle
    const engine = createEngineAt(6, 7, {
      needs: { health: 70, energy: 50, hunger: 40, money: 50 },
    });
    const startMinutes = engine.getSnapshot().clock.elapsedMinutes;

    const lightOpt = engine
      .getSnapshot()
      .nearbyInteractions.find((o) => o.kind === 'light_toggle');
    expect(lightOpt).toBeDefined();
    expect(engine.executeWorldInteraction(lightOpt!.id)).toBe(true);
    const room = engine.world.getRoomAt(6, 7)!;
    expect(engine.getSnapshot().litRooms).toContain(roomKey(PLAYER_HOME_ID, room));

    // Persist litRooms through serialize/deserialize
    const restored = GameEngine.deserialize(engine.serialize(), { enableRandomEvents: false });
    expect(restored.getSnapshot().litRooms).toContain(roomKey(PLAYER_HOME_ID, room));

    // Find stove, sink, shower, toilet, tv, sofa inside player_home and test each
    const fixed = getFixedWorld();
    const homeFurniture = fixed.furniture.filter((f) => f.buildingId === PLAYER_HOME_ID);
    const testKinds = ['stove', 'sink', 'shower', 'toilet', 'tv', 'sofa'] as const;

    for (const kind of testKinds) {
      const prop = homeFurniture.find((f) => f.kind === kind);
      if (!prop) continue;
      // Find walkable adjacent tile inside home with non-blocking edge
      const adj = [
        [prop.tx, prop.ty + 1],
        [prop.tx, prop.ty - 1],
        [prop.tx + 1, prop.ty],
        [prop.tx - 1, prop.ty],
      ].find(
        ([ax, ay]) =>
          engine.world.isWalkable(ax!, ay!) &&
          engine.world.canStepBetween(ax!, ay!, prop.tx, prop.ty) === false && // furniture blocks walk
          engine.world.getEdgeBetween(ax!, ay!, prop.tx, prop.ty) !== 'wall',
      );
      expect(adj).toBeDefined();
      const eng = createEngineAt(adj![0]!, adj![1]!, {
        needs: { health: 60, energy: 45, hunger: 40, money: 50 },
      });
      const opt = eng
        .getSnapshot()
        .nearbyInteractions.find((o) => o.id === `appliance:${kind}:${prop.id}`);
      expect(opt).toBeDefined();
      expect(eng.executeWorldInteraction(opt!.id)).toBe(true);
      // INV-SIM-01: clock must not mutate outside step(dt)
      expect(eng.getSnapshot().clock.elapsedMinutes).toBe(startMinutes);
    }
  });

  it('provides 22 items across 6 categories and 5 working specialty shops', () => {
    expect(ALL_ITEMS_LIST.length).toBeGreaterThanOrEqual(16);
    expect(ALL_ITEMS_LIST.length).toBe(22);

    // Original 5 items preserved
    for (const id of ['banana', 'apple', 'cereal_bar', 'chips', 'sandwich'] as const) {
      expect(FOOD_CATALOG[id]).toBeDefined();
    }

    const fixed = getFixedWorld();
    const shopKinds: ReadonlyArray<{ shopKind: ShopKind; buildingKind: string }> = [
      { shopKind: 'market', buildingKind: 'market_building' },
      { shopKind: 'cafe', buildingKind: 'cafe' },
      { shopKind: 'bakery', buildingKind: 'bakery' },
      { shopKind: 'clinic', buildingKind: 'clinic' },
      { shopKind: 'bookstore', buildingKind: 'bookstore' },
    ];

    for (const { shopKind, buildingKind } of shopKinds) {
      const b = fixed.buildings.find((bld) => bld.kind === buildingKind);
      expect(b).toBeDefined();
      // Find a walkable interior tile inside this shop building
      let interiorTile: [number, number] | null = null;
      for (let ty = b!.minTy; ty <= b!.maxTy && !interiorTile; ty += 1) {
        for (let tx = b!.minTx; tx <= b!.maxTx && !interiorTile; tx += 1) {
          if (fixed.rooms[tileKey(tx, ty)] && createEngineAt(6, 9).world.isWalkable(tx, ty)) {
            interiorTile = [tx, ty];
          }
        }
      }
      expect(interiorTile).not.toBeNull();
      const eng = createEngineAt(interiorTile![0], interiorTile![1], {
        needs: { health: 60, energy: 60, hunger: 60, money: 100 },
      });
      const firstItemId = SHOP_CATALOGS[shopKind].items[0]!;
      const price = FOOD_CATALOG[firstItemId].price;
      expect(eng.buyShopItem(shopKind, firstItemId)).toBe(true);
      expect(eng.getSnapshot().inventory.money).toBe(100 - price);
      expect(eng.getSnapshot().inventory.items.some((s) => s.itemId === firstItemId)).toBe(true);
    }
  });

  it('supports searchable containers (>= 6 types) and persistent car trunk storage', () => {
    const fixed = getFixedWorld();
    const containerKindsFound = new Set<string>();

    // Check furniture containers: fridge (neighbor), cabinet, bookshelf
    for (const kind of ['cabinet', 'bookshelf'] as const) {
      const f = fixed.furniture.find((item) => item.kind === kind);
      expect(f).toBeDefined();
      containerKindsFound.add(kind);
    }
    expect(fixed.furniture.some((f) => f.kind === 'fridge')).toBe(true);
    containerKindsFound.add('fridge');

    // Check street containers: mailbox, trash_bin, dumpster
    for (const kind of ['mailbox', 'trash_bin', 'dumpster'] as const) {
      const p = fixed.streetProps.find((prop) => prop.kind === kind);
      expect(p).toBeDefined();
      containerKindsFound.add(kind);
    }

    // Actually search a mailbox and verify persistence
    const mailbox = fixed.streetProps.find((p) => p.kind === 'mailbox')!;
    const atMailbox = createEngineAt(mailbox.tx, mailbox.ty);
    const searchOpt = atMailbox
      .getSnapshot()
      .nearbyInteractions.find((o) => o.kind === 'container_search');
    expect(searchOpt).toBeDefined();
    expect(atMailbox.executeWorldInteraction(searchOpt!.id)).toBe(true);
    expect(atMailbox.getSnapshot().searchedContainers).toContain(mailbox.id);

    // Second search must be disabled/rejected
    expect(atMailbox.executeWorldInteraction(searchOpt!.id)).toBe(false);

    // Car trunk (6th+ container type): open, take, store, persist
    containerKindsFound.add('car_trunk');
    expect(containerKindsFound.size).toBeGreaterThanOrEqual(6);

    const nearCar = createEngineAt(6, 11); // car is at (6, 12)
    const nearCarOpts = nearCar.getSnapshot().nearbyInteractions;
    const enterOpt = nearCarOpts.find((o) => o.kind === 'car_enter');
    const trunkOpt = nearCarOpts.find((o) => o.kind === 'car_trunk');
    expect(enterOpt).toBeDefined();
    expect(trunkOpt).toBeDefined();
    expect(enterOpt!.priority).toBe(92);
    expect(trunkOpt!.priority).toBe(55);
    expect(nearCarOpts.indexOf(enterOpt!)).toBeLessThan(nearCarOpts.indexOf(trunkOpt!));

    expect(nearCar.executeWorldInteraction(trunkOpt!.id)).toBe(true);
    expect(nearCar.getSnapshot().activeMenu?.kind).toBe('car_trunk');
    expect(nearCar.takeFromCarTrunk('water_bottle')).toBe(true);
    expect(nearCar.storeInCarTrunk('cereal_bar')).toBe(true);

    const restored = GameEngine.deserialize(nearCar.serialize(), { enableRandomEvents: false });
    expect(restored.getSnapshot().carTrunkStock.some((s) => s.itemId === 'cereal_bar')).toBe(true);

    // Executing car_enter boards the car directly
    const boardEngine = createEngineAt(6, 11);
    const boardOpt = boardEngine.getSnapshot().nearbyInteractions.find((o) => o.kind === 'car_enter')!;
    expect(boardEngine.executeWorldInteraction(boardOpt.id)).toBe(true);
    expect(boardEngine.getSnapshot().car.inCar).toBe(true);
  });

  it('places urban service props in all 3 cities and executes bench, water fountain, notice board, vending, ATM, fuel pump, emergency fuel, and bus fast-travel', () => {
    const fixed = getFixedWorld();

    // Verify vending_machine, atm, water_fountain placed in all 3 cities
    for (const kind of ['vending_machine', 'atm', 'water_fountain'] as const) {
      const props = fixed.streetProps.filter((p) => p.kind === kind);
      expect(props.length).toBeGreaterThanOrEqual(3);
      const cities = new Set(props.map((p) => p.cityId));
      expect(cities.size).toBe(3);
    }

    const findAdjacentWalkable = (tx: number, ty: number): [number, number] => {
      const probe = new GameEngine({ seed: 'probe', enableRandomEvents: false });
      for (const [dx, dy] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ] as const) {
        if (probe.world.isWalkable(tx + dx, ty + dy) && !probe.world.isInteriorTile(tx + dx, ty + dy)) {
          return [tx + dx, ty + dy];
        }
      }
      throw new Error(`No walkable neighbor for (${tx}, ${ty})`);
    };

    // 1. Notice board
    const board = fixed.streetProps.find((p) => p.kind === 'notice_board')!;
    const [bx, by] = findAdjacentWalkable(board.tx, board.ty);
    const boardEng = createEngineAt(bx, by);
    const noticeOpt = boardEng.getSnapshot().nearbyInteractions.find((o) => o.kind === 'notice_read');
    expect(noticeOpt).toBeDefined();
    expect(boardEng.executeWorldInteraction(noticeOpt!.id)).toBe(true);
    expect(boardEng.getSnapshot().activeNotice).not.toBeNull();
    boardEng.closeNotice();
    expect(boardEng.getSnapshot().activeNotice).toBeNull();

    // 2. Bench rest & water fountain
    const bench = fixed.streetProps.find((p) => p.kind === 'bench')!;
    const [bex, bey] = findAdjacentWalkable(bench.tx, bench.ty);
    const benchEng = createEngineAt(bex, bey, {
      needs: { health: 80, energy: 50, hunger: 70, money: 40 },
    });
    const benchOpt = benchEng.getSnapshot().nearbyInteractions.find((o) => o.kind === 'bench_rest');
    expect(benchOpt).toBeDefined();
    expect(benchEng.executeWorldInteraction(benchOpt!.id)).toBe(true);
    expect(benchEng.getSnapshot().player.needs.energy).toBeGreaterThan(50);

    const wf = fixed.streetProps.find((p) => p.kind === 'water_fountain')!;
    const [wx, wy] = findAdjacentWalkable(wf.tx, wf.ty);
    const wfEng = createEngineAt(wx, wy, {
      needs: { health: 80, energy: 50, hunger: 70, money: 40 },
    });
    const wfOpt = wfEng.getSnapshot().nearbyInteractions.find((o) => o.kind === 'water_drink');
    expect(wfOpt).toBeDefined();
    expect(wfEng.executeWorldInteraction(wfOpt!.id)).toBe(true);
    expect(wfEng.getSnapshot().player.needs.hunger).toBeGreaterThan(70);

    // 3. Vending machine & ATM
    const vm = fixed.streetProps.find((p) => p.kind === 'vending_machine')!;
    const [vx, vy] = findAdjacentWalkable(vm.tx, vm.ty);
    const vmEng = createEngineAt(vx, vy, {
      needs: { health: 90, energy: 90, hunger: 90, money: 40 },
    });
    const vmOpt = vmEng.getSnapshot().nearbyInteractions.find((o) => o.kind === 'vending_buy');
    expect(vmOpt).toBeDefined();
    expect(vmEng.executeWorldInteraction(vmOpt!.id)).toBe(true);
    expect(vmEng.getSnapshot().inventory.money).toBe(36);
    expect(vmEng.getSnapshot().inventory.totalItems).toBe(2);

    const atm = fixed.streetProps.find((p) => p.kind === 'atm')!;
    const [ax, ay] = findAdjacentWalkable(atm.tx, atm.ty);
    const atmEng = createEngineAt(ax, ay, {
      needs: { health: 90, energy: 90, hunger: 90, money: 40 },
    });
    const atmOpt = atmEng.getSnapshot().nearbyInteractions.find((o) => o.kind === 'atm_use');
    expect(atmOpt).toBeDefined();
    expect(atmEng.executeWorldInteraction(atmOpt!.id)).toBe(true);
    expect(atmEng.getSnapshot().inventory.money).toBe(45);
    expect(atmEng.getSnapshot().activeNotice?.title).toBe('Caixa Eletrônico');

    // 4. Car fuel pump refuel & emergency refill anti-soft-lock
    const pump = fixed.streetProps.find((p) => p.kind === 'fuel_pump')!;
    const [px, py] = findAdjacentWalkable(pump.tx, pump.ty);
    const pumpEng = createEngineAt(px, py, {
      carFuel: 40,
      needs: { health: 90, energy: 90, hunger: 90, money: 40 },
    });
    const refuelOpt = pumpEng.getSnapshot().nearbyInteractions.find((o) => o.kind === 'car_refuel');
    expect(refuelOpt).toBeDefined();
    expect(pumpEng.executeWorldInteraction(refuelOpt!.id)).toBe(true);
    expect(pumpEng.getSnapshot().carFuel).toBe(100);

    // Emergency fuel when empty even with $0 money -> never soft-locks
    const emptyCarEng = createEngineAt(6, 12, {
      carTileX: 6,
      carTileY: 12,
      inCar: true,
      carFuel: 0,
      needs: { health: 90, energy: 90, hunger: 90, money: 0 },
    });
    expect(emptyCarEng.setTargetTile(10, 12)).toBe(false);
    const emergOpt = emptyCarEng
      .getSnapshot()
      .nearbyInteractions.find((o) => o.kind === 'car_emergency_fuel');
    expect(emergOpt).toBeDefined();
    expect(emptyCarEng.executeWorldInteraction(emergOpt!.id)).toBe(true);
    expect(emptyCarEng.getSnapshot().carFuel).toBe(25);

    // 5. Bus stop inter-city fast-travel
    const auroraStop = fixed.streetProps.find(
      (p) => p.kind === 'bus_stop' && p.cityId === 'vila_aurora',
    )!;
    const [bsx, bsy] = findAdjacentWalkable(auroraStop.tx, auroraStop.ty);
    const busEng = createEngineAt(bsx, bsy, {
      needs: { health: 90, energy: 90, hunger: 90, money: 20 },
    });
    const toPorto = busEng
      .getSnapshot()
      .nearbyInteractions.find((o) => o.id === 'bus:travel:porto_sol');
    expect(toPorto).toBeDefined();
    expect(busEng.executeWorldInteraction(toPorto!.id)).toBe(true);
    const afterBus = busEng.getSnapshot();
    expect(afterBus.currentCityId).toBe('porto_sol');
    expect(afterBus.inventory.money).toBe(20 - BUS_FARE);
    expect(busEng.world.isTileEscapable(afterBus.player.tileX, afterBus.player.tileY)).toBe(true);
  });

  it('deserializes legacy v1 saves without M4 fields cleanly with safe defaults', () => {
    const legacyV1Save: SavedLifeState = {
      schemaVersion: 1,
      seed: 'legacy-v1-seed',
      status: 'alive',
      speed: 1,
      elapsedMinutes: 120,
      tileX: 6,
      tileY: 9,
      needs: { health: 95, energy: 80, hunger: 75, money: 40 },
      stepsTaken: 12,
      summary: null,
      logs: [],
    };

    const engine = GameEngine.deserialize(legacyV1Save, { enableRandomEvents: false });
    const snap = engine.getSnapshot();
    expect(snap.carFuel).toBe(100);
    expect(snap.lockedDoors).toEqual([]);
    expect(snap.openWindows).toEqual([]);
    expect(snap.closedCurtains).toEqual([]);
    expect(snap.litRooms).toEqual([]);
    expect(snap.searchedContainers).toEqual([]);
    expect(snap.carTrunkStock.length).toBeGreaterThan(0);
    expect(snap.inventory.maxItems).toBe(INVENTORY_MAX_ITEMS);
    expect(snap.currentCityId).toBe('vila_aurora');
  });

  it('exposes a reachable, deduplicated shop_open interaction inside all shop buildings including Porto Sol clinic', () => {
    const fixed = getFixedWorld();
    const shopBuildings = fixed.buildings.filter((b) => getShopKindForBuilding(b.kind) !== null);
    expect(shopBuildings.length).toBe(12);
    expect(shopBuildings.some((b) => b.kind === 'clinic')).toBe(true);

    const probe = new GameEngine({ seed: 'm4-shop-audit', enableRandomEvents: false });

    for (const building of shopBuildings) {
      const expectedShopKind = getShopKindForBuilding(building.kind)!;
      let foundShopTile: { tx: number; ty: number; optionId: string } | null = null;

      for (let ty = building.minTy; ty <= building.maxTy; ty += 1) {
        for (let tx = building.minTx; tx <= building.maxTx; tx += 1) {
          if (!probe.world.isTileEscapable(tx, ty)) {
            continue;
          }
          const eng = createEngineAt(tx, ty);
          const shopOpts = eng
            .getSnapshot()
            .nearbyInteractions.filter((o) => o.kind === 'shop_open');

          // Never emit duplicate shop_open options for the same building on a single tile
          expect(shopOpts.length).toBeLessThanOrEqual(1);

          if (shopOpts.length === 1) {
            expect(shopOpts[0]!.shopKind).toBe(expectedShopKind);
            if (!foundShopTile) {
              foundShopTile = { tx, ty, optionId: shopOpts[0]!.id };
            }
          }
        }
      }

      expect(foundShopTile, `Building ${building.id} (${building.kind}) must expose shop_open`).not.toBeNull();

      // Execute shop_open and verify the specialty shop opens cleanly
      const shopEng = createEngineAt(foundShopTile!.tx, foundShopTile!.ty);
      expect(shopEng.executeWorldInteraction(foundShopTile!.optionId)).toBe(true);
      const afterSnap = shopEng.getSnapshot();
      expect(afterSnap.activeShopKind).toBe(expectedShopKind);
      expect(afterSnap.activeMenu?.shopKind).toBe(expectedShopKind);
    }
  });

  it('lands bus fast-travel strictly inside the target city on an escapable outdoor tile for all 3 cities', () => {
    const fixed = getFixedWorld();
    const probe = new GameEngine({ seed: 'm4-bus-audit', enableRandomEvents: false });

    const findAdjacentEscapable = (tx: number, ty: number): [number, number] => {
      for (const [dx, dy] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ] as const) {
        if (probe.world.isTileEscapable(tx + dx, ty + dy)) {
          return [tx + dx, ty + dy];
        }
      }
      throw new Error(`No escapable neighbor for bus stop (${tx}, ${ty})`);
    };

    for (const originCity of FIXED_CITIES) {
      const originStop = fixed.streetProps.find(
        (p) => p.kind === 'bus_stop' && p.cityId === originCity.id,
      );
      expect(originStop).toBeDefined();
      const [ox, oy] = findAdjacentEscapable(originStop!.tx, originStop!.ty);

      for (const targetCity of FIXED_CITIES) {
        if (targetCity.id === originCity.id) {
          continue;
        }
        const eng = createEngineAt(ox, oy, {
          needs: { health: 90, energy: 90, hunger: 90, money: 20 },
        });
        const busOpt = eng
          .getSnapshot()
          .nearbyInteractions.find((o) => o.id === `bus:travel:${targetCity.id}`);
        expect(busOpt).toBeDefined();
        expect(eng.executeWorldInteraction(busOpt!.id)).toBe(true);

        const snap = eng.getSnapshot();
        expect(snap.currentCityId).toBe(targetCity.id);
        expect(snap.player.tileX).toBeGreaterThanOrEqual(targetCity.minTx);
        expect(snap.player.tileX).toBeLessThanOrEqual(targetCity.maxTx);
        expect(snap.player.tileY).toBeGreaterThanOrEqual(targetCity.minTy);
        expect(snap.player.tileY).toBeLessThanOrEqual(targetCity.maxTy);
        expect(eng.world.isTileEscapable(snap.player.tileX, snap.player.tileY)).toBe(true);
        expect(eng.world.isInteriorTile(snap.player.tileX, snap.player.tileY)).toBe(false);
        expect(snap.inventory.money).toBe(20 - BUS_FARE);
      }
    }
  });

  it('persists lastAtmBonusDay across serialize/deserialize to prevent same-day double-claim', () => {
    const fixed = getFixedWorld();
    const atm = fixed.streetProps.find((p) => p.kind === 'atm')!;
    const probe = new GameEngine({ seed: 'm4-atm-persist', enableRandomEvents: false });
    let ax = atm.tx;
    let ay = atm.ty;
    for (const [dx, dy] of [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ] as const) {
      if (probe.world.isTileEscapable(atm.tx + dx, atm.ty + dy)) {
        ax = atm.tx + dx;
        ay = atm.ty + dy;
        break;
      }
    }

    const eng = createEngineAt(ax, ay, {
      needs: { health: 90, energy: 90, hunger: 90, money: 40 },
    });
    const atmOpt = eng.getSnapshot().nearbyInteractions.find((o) => o.kind === 'atm_use');
    expect(atmOpt).toBeDefined();
    expect(eng.executeWorldInteraction(atmOpt!.id)).toBe(true);
    expect(eng.getSnapshot().inventory.money).toBe(45);

    const saved = eng.serialize();
    expect(saved.lastAtmBonusDay).toBe(1);

    // Reloading on the same day must NOT allow claiming the +$5 bonus again
    const restored = GameEngine.deserialize(saved, { enableRandomEvents: false });
    const restoredAtmOpt = restored
      .getSnapshot()
      .nearbyInteractions.find((o) => o.kind === 'atm_use');
    expect(restoredAtmOpt).toBeDefined();
    expect(restored.executeWorldInteraction(restoredAtmOpt!.id)).toBe(true);
    expect(restored.getSnapshot().inventory.money).toBe(45);

    // Legacy v1 save without lastAtmBonusDay defaults to -1 and allows claiming on Day 1
    const legacyWithoutAtmDay: SavedLifeState = { ...saved };
    delete legacyWithoutAtmDay.lastAtmBonusDay;
    const legacyRestored = GameEngine.deserialize(legacyWithoutAtmDay, {
      enableRandomEvents: false,
    });
    const legacyAtmOpt = legacyRestored
      .getSnapshot()
      .nearbyInteractions.find((o) => o.kind === 'atm_use');
    expect(legacyAtmOpt).toBeDefined();
    expect(legacyRestored.executeWorldInteraction(legacyAtmOpt!.id)).toBe(true);
    expect(legacyRestored.getSnapshot().inventory.money).toBe(50);
  });
});
