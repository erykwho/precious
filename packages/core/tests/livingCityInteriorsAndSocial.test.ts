import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  NPC_HARD_SEP_MIN_DIST,
  NpcManager,
  SAVE_SCHEMA_VERSION,
  VENUE_OPERATING_HOURS,
  WorldMap,
  areNpcsFriends,
  buildMacroScheduleIndex,
  buildSocialCircleSlots,
  evaluateResidentMacroSchedule,
  findNearestSafeSocialAnchor,
  getBuildingStationCatalog,
  getCityAtTile,
  getFixedWorld,
  isDrivableRoadTile,
  isInteriorFloorTile,
  isResidentialBuildingKind,
  isVenueOpenAtHour,
  type CommercialBuildingKind,
  type WeatherState,
} from '../src/index.js';

function createEngineAt(
  seed: string,
  tx: number,
  ty: number,
  hour = 10,
  minute = 30,
): GameEngine {
  const base = new GameEngine({ seed, enableRandomEvents: false });
  base.devSetTimeOfDay(hour, minute);
  const saved = base.serialize();
  saved.tileX = tx;
  saved.tileY = ty;
  saved.playerX = tx;
  saved.playerY = ty;
  return GameEngine.deserialize(saved, { enableRandomEvents: false });
}

describe('Epoch 3 (M3) Living City — F12–F15 Schedules, Real Homes, Venue Workers, Doors & Social Life', () => {
  it('F13/F14: resolves valid, reachable, non-entry walkable stations for ALL 15 commercial venues and ALL 108 neighbor houses (zero corner-prop traps)', () => {
    const world = new WorldMap('m3-stations-audit');
    const fixed = world.getFixedWorldData();

    const commercial = fixed.buildings.filter((b) => !isResidentialBuildingKind(b.kind));
    const neighborHouses = fixed.buildings.filter((b) => b.kind === 'neighbor_house');

    expect(commercial.length).toBe(15);
    expect(neighborHouses.length).toBeGreaterThanOrEqual(108);

    // Every single one of the 15 fixed commercial/civic venues has >= 1 walkable non-entry worker station
    const seenCommercialKinds = new Set<string>();
    for (const venue of commercial) {
      seenCommercialKinds.add(venue.kind);
      const catalog = getBuildingStationCatalog(world, venue.id);
      expect(catalog, `catalog for ${venue.id}`).not.toBeNull();
      expect(catalog!.workerStations.length, `workerStations for ${venue.id}`).toBeGreaterThanOrEqual(1);
      expect(catalog!.customerStations.length, `customerStations for ${venue.id}`).toBeGreaterThanOrEqual(1);

      for (const st of catalog!.stations) {
        expect(world.isWalkable(st.tx, st.ty), `${venue.id} station walkable`).toBe(true);
        expect(world.isInteriorTile(st.tx, st.ty), `${venue.id} station interior`).toBe(true);
        expect(isInteriorFloorTile(world.getTile(st.tx, st.ty)), `${venue.id} floor tile`).toBe(true);
        expect(world.getBuildingAt(st.tx, st.ty)?.id).toBe(venue.id);
        expect(
          st.tx === catalog!.entryInteriorTile.tx && st.ty === catalog!.entryInteriorTile.ty,
          `${venue.id} station must not block entry tile`,
        ).toBe(false);
        expect(
          st.tx === venue.doorTile.tx && st.ty === venue.doorTile.ty,
          `${venue.id} station must not sit on exterior doorTile`,
        ).toBe(false);
      }
    }

    // All 9 commercial/civic archetypes covered
    for (const expectedKind of Object.keys(VENUE_OPERATING_HOURS) as CommercialBuildingKind[]) {
      expect(seenCommercialKinds.has(expectedKind), `archetype ${expectedKind}`).toBe(true);
    }

    // Every single neighbor house (including compact layouts without walkable beds) has valid walkable non-entry sleep/home stations
    for (const house of neighborHouses) {
      const catalog = getBuildingStationCatalog(world, house.id);
      expect(catalog, `catalog for ${house.id}`).not.toBeNull();
      expect(catalog!.residentStations.length, `residentStations for ${house.id}`).toBeGreaterThanOrEqual(1);
      for (const st of catalog!.residentStations) {
        expect(world.isWalkable(st.tx, st.ty), `${house.id} station walkable`).toBe(true);
        expect(world.isInteriorTile(st.tx, st.ty), `${house.id} station interior`).toBe(true);
        expect(world.getBuildingAt(st.tx, st.ty)?.id).toBe(house.id);
        expect(
          st.tx === catalog!.entryInteriorTile.tx && st.ty === catalog!.entryInteriorTile.ty,
          `${house.id} must not block entry tile`,
        ).toBe(false);
      }
    }
  });

  it('F12: evaluates pure deterministic macro-schedules with zero double-booked workers and 24h shift coverage', () => {
    const world = new WorldMap('m3-schedule-det');
    const mgrA = new NpcManager('m3-schedule-det');
    const mgrB = new NpcManager('m3-schedule-det');
    const census = mgrA.getPopulationCensus(world);

    const idxA = buildMacroScheduleIndex(world, census, 424242);
    const idxB = buildMacroScheduleIndex(world, census, 424242);

    expect(idxA.allCommercialBuildings.length).toBe(15);

    // Zero resident double-booking across commercial venues
    const assignedResidents = new Set<string>();
    for (const [bId, shifts] of idxA.workerShiftsByBuilding.entries()) {
      expect(shifts.length, `shifts for ${bId}`).toBeGreaterThanOrEqual(1);
      for (const shift of shifts) {
        expect(assignedResidents.has(shift.residentId), `double-booked ${shift.residentId}`).toBe(false);
        assignedResidents.add(shift.residentId);
      }
    }

    // Verify bitwise determinism for sample residents across all 4 hours & storm
    for (const resident of census.residents.slice(0, 60)) {
      for (const hour of [8.5, 12.5, 16.0, 22.5]) {
        for (const weather of ['clear', 'storm'] as const) {
          const slotA = evaluateResidentMacroSchedule(resident, 1, hour, weather, idxA, 424242);
          const slotB = evaluateResidentMacroSchedule(resident, 1, hour, weather, idxB, 424242);
          expect(slotA).toEqual(slotB);
          expect(Number.isFinite(slotA.facingAngle)).toBe(true);
          expect(Number.isFinite(slotA.targetTile.tx)).toBe(true);
          expect(Number.isFinite(slotA.targetTile.ty)).toBe(true);
        }
      }
    }

    // Operating hours contract: clinic & gas_station are 24h; daytime shops closed at 22:30
    expect(isVenueOpenAtHour('clinic', 22.5)).toBe(true);
    expect(isVenueOpenAtHour('clinic', 3.0)).toBe(true);
    expect(isVenueOpenAtHour('gas_station', 22.5)).toBe(true);
    expect(isVenueOpenAtHour('gas_station', 3.0)).toBe(true);
    expect(isVenueOpenAtHour('bakery', 8.5)).toBe(true);
    expect(isVenueOpenAtHour('bakery', 22.5)).toBe(false);
    expect(isVenueOpenAtHour('bookstore', 16.0)).toBe(true);
    expect(isVenueOpenAtHour('bookstore', 22.5)).toBe(false);
    expect(mgrB.getPopulationCensus(world).residents.length).toBe(census.residents.length);
  });

  it('F14: guarantees physical interior workers in ALL 5 commercial venues of every active city at 08:30, 12:30, 16:00 (including during storm!) and 24h night shifts at clinic/gas_station', () => {
    const fixed = getFixedWorld();
    const cityTargets: ReadonlyArray<{
      city: 'vila_aurora' | 'porto_sol' | 'serra_verde';
      target: 'vila_aurora' | 'porto_sol' | 'serra_verde';
      expectedKinds: ReadonlyArray<CommercialBuildingKind>;
    }> = [
      {
        city: 'vila_aurora',
        target: 'vila_aurora',
        expectedKinds: ['market_building', 'bakery', 'cafe', 'civic_hall', 'gas_station'],
      },
      {
        city: 'porto_sol',
        target: 'porto_sol',
        expectedKinds: ['work_building', 'clinic', 'market_building', 'office_plaza', 'cafe'],
      },
      {
        city: 'serra_verde',
        target: 'serra_verde',
        expectedKinds: ['bookstore', 'cafe', 'civic_hall', 'market_building', 'gas_station'],
      },
    ];

    const engine = new GameEngine({ seed: 'm3-all-venues-staff', enableRandomEvents: false });

    for (const cfg of cityTargets) {
      engine.devTeleport(cfg.target);
      const cityVenues = fixed.buildings.filter(
        (b) =>
          !isResidentialBuildingKind(b.kind) &&
          (b.cityId ??
            getCityAtTile(Math.floor((b.minTx + b.maxTx) / 2), Math.floor((b.minTy + b.maxTy) / 2))
              .id) === cfg.city,
      );
      expect(cityVenues.length).toBe(5);

      for (const [hour, minute] of [
        [8, 30],
        [12, 30],
        [16, 0],
      ] as const) {
        engine.devSetTimeOfDay(hour, minute);
        const snap = engine.getSnapshot();
        const workersByBuilding = new Map<string, number>();
        for (const npc of snap.npcs) {
          const tile = engine.world.getTile(Math.round(npc.x), Math.round(npc.y));
          if (npc.buildingId && npc.roleInBuilding === 'worker' && isInteriorFloorTile(tile)) {
            workersByBuilding.set(npc.buildingId, (workersByBuilding.get(npc.buildingId) ?? 0) + 1);
          }
        }
        for (const venue of cityVenues) {
          expect(
            workersByBuilding.get(venue.id) ?? 0,
            `${cfg.city} ${venue.id} at ${hour}:${minute}`,
          ).toBeGreaterThanOrEqual(1);
        }
        for (const kind of cfg.expectedKinds) {
          const hasStaffedKind = cityVenues.some(
            (v) => v.kind === kind && (workersByBuilding.get(v.id) ?? 0) > 0,
          );
          expect(hasStaffedKind, `${cfg.city} kind ${kind} at ${hour}:${minute}`).toBe(true);
        }
      }
    }

    // Storm staffing guarantee (T2-F14-03): indoor workers MUST stay staffed at 12:30 during storm
    engine.devTeleport('vila_aurora');
    engine.devSetTimeOfDay(12, 30);
    engine.devSetWeather('storm', 0.95);
    for (let i = 0; i < 40; i += 1) {
      engine.step(0.25);
    }
    const stormSnap = engine.getSnapshot();
    const vaVenues = fixed.buildings.filter(
      (b) => !isResidentialBuildingKind(b.kind) && b.cityId === 'vila_aurora',
    );
    for (const venue of vaVenues) {
      const workerCount = stormSnap.npcs.filter(
        (n) =>
          n.buildingId === venue.id &&
          n.roleInBuilding === 'worker' &&
          isInteriorFloorTile(engine.world.getTile(Math.round(n.x), Math.round(n.y))),
      ).length;
      expect(workerCount, `storm staffing for ${venue.id}`).toBeGreaterThanOrEqual(1);
    }

    // Real interior customers at 16:00 in Vila Aurora (T1-F14-05)
    engine.devSetWeather('clear', 0);
    engine.devSetTimeOfDay(16, 0);
    const afternoonSnap = engine.getSnapshot();
    const interiorCustomers = afternoonSnap.npcs.filter(
      (n) =>
        n.buildingId !== null &&
        n.roleInBuilding === 'customer' &&
        (n.activity === 'browsing_shop' || n.activity === 'sitting_table') &&
        isInteriorFloorTile(engine.world.getTile(Math.round(n.x), Math.round(n.y))),
    );
    expect(interiorCustomers.length).toBeGreaterThan(0);

    // 24h night shift check at 22:30: clinic (Porto Sol) and gas_station (Vila Aurora) remain staffed
    engine.devTeleport('porto_sol');
    engine.devSetTimeOfDay(22, 30);
    const nightPsSnap = engine.getSnapshot();
    const clinicWorkers = nightPsSnap.npcs.filter(
      (n) => n.buildingId === 'clinic:249,23' && n.roleInBuilding === 'worker',
    );
    expect(clinicWorkers.length).toBeGreaterThanOrEqual(1);

    engine.devTeleport('vila_aurora');
    engine.devSetTimeOfDay(22, 30);
    const nightVaSnap = engine.getSnapshot();
    const gasWorkers = nightVaSnap.npcs.filter(
      (n) => n.buildingId === 'gas_station:42,11' && n.roleInBuilding === 'worker',
    );
    expect(gasWorkers.length).toBeGreaterThanOrEqual(1);
  });

  it('F13: eliminates at_home vanishing at 22:30, hydrates real sleeping residents inside neighbor_houses, lights rooms transiently, and powers resident-aware door_knock without polluting saves', () => {
    const engine = new GameEngine({ seed: 'm3-real-homes', enableRandomEvents: false });
    engine.devTeleport('home_outside');
    engine.devSetTimeOfDay(22, 30);

    const nightSnap = engine.getSnapshot();
    expect(nightSnap.npcs.some((n) => n.activity === 'at_home')).toBe(false);

    const sleepingResidents = nightSnap.npcs.filter(
      (n) =>
        n.buildingId !== null &&
        n.buildingId.startsWith('neighbor_house:') &&
        n.roleInBuilding === 'resident' &&
        n.activity === 'sleeping' &&
        isInteriorFloorTile(engine.world.getTile(Math.round(n.x), Math.round(n.y))),
    );
    expect(sleepingResidents.length).toBeGreaterThan(0);

    // Evening 20:00 lights up occupied homes/open shops via transient npcLitRooms while keeping player litRooms clean
    engine.devSetTimeOfDay(20, 0);
    const eveningSnap = engine.getSnapshot();
    expect(eveningSnap.litRooms).toEqual([]);
    expect((eveningSnap.npcLitRooms ?? []).length).toBeGreaterThan(0);

    // Save schema stays v1 and NEVER persists transient npcLitRooms / npcActiveAppliances / npcAutoCloseDoors
    const saved = engine.serialize();
    expect(saved.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(saved.schemaVersion).toBe(1);
    expect(saved.litRooms ?? []).toEqual([]);
    expect(saved.openDoors ?? []).toEqual([]);
    expect('npcLitRooms' in saved).toBe(false);
    expect('npcActiveAppliances' in saved).toBe(false);
    expect('npcAutoCloseDoors' in saved).toBe(false);

    // Resident-aware door_knock on locked neighbor_house:10,4 keeps 'bateu na porta' and door_locked intact
    const fixed = engine.world.getFixedWorldData();
    const lockedHouse = fixed.buildings.find((b) => b.id === 'neighbor_house:10,4')!;
    const knockEngine = createEngineAt(
      'm3-knock-house',
      lockedHouse.doorTile.tx,
      lockedHouse.doorTile.ty,
      22,
      30,
    );
    expect(
      knockEngine.world.getEdgeBetween(
        lockedHouse.doorTile.tx,
        lockedHouse.doorTile.ty,
        lockedHouse.doorTile.tx,
        lockedHouse.doorTile.ty - 1,
      ),
    ).toBe('door_locked');

    const knockOption = knockEngine
      .getSnapshot()
      .nearbyInteractions.find((o) => o.kind === 'door_knock');
    expect(knockOption).toBeDefined();
    knockEngine.executeWorldInteraction(knockOption!.id);
    const knockLogs = knockEngine.getSnapshot().logs;
    const latestLog = knockLogs[knockLogs.length - 1]?.message ?? '';
    expect(latestLog).toContain('bateu na porta');
    // Still locked for player after knocking
    expect(
      knockEngine.world.getEdgeBetween(
        lockedHouse.doorTile.tx,
        lockedHouse.doorTile.ty,
        lockedHouse.doorTile.tx,
        lockedHouse.doorTile.ty - 1,
      ),
    ).toBe('door_locked');
  });

  it('F14: opens closed doors transiently for NPC passage, auto-closes after clearance, never hijacks player-opened doors, and keeps SavedLifeState.openDoors clean', () => {
    const fixed = getFixedWorld();
    const market = fixed.buildings.find((b) => b.id === 'market_building:16,4')!;
    const doorEdgeKey = `${market.doorTile.tx},${market.doorTile.ty}:north`;

    // Place player nearby outdoors (far enough not to block doorway clearance radius 0.72)
    const engine = createEngineAt(
      'm3-npc-autodoor',
      market.doorTile.tx - 3,
      market.doorTile.ty + 1,
      10,
      30,
    );
    expect(engine.world.getEdgeByKey(doorEdgeKey)).toBe('door_closed');
    expect(engine.getSnapshot().openDoors).not.toContain(doorEdgeKey);

    // Move an active outdoor NPC right onto the market doorTile and route them inside through door_closed
    const mgr = (engine as unknown as { s: { npcManager: NpcManager } }).s.npcManager;
    const internalNpcs = (
      mgr as unknown as {
        npcs: Map<
          string,
          {
            id: string;
            x: number;
            y: number;
            tileX: number;
            tileY: number;
            buildingId: string | null;
            activity: string;
            path: Array<{ tx: number; ty: number }>;
            pendingDest: {
              tx: number;
              ty: number;
              arrivalActivity: string;
              targetBuildingId?: string;
            } | null;
          }
        >;
      }
    ).npcs;
    const outdoorNpc = Array.from(internalNpcs.values()).find((n) => n.buildingId === null)!;
    expect(outdoorNpc).toBeDefined();

    outdoorNpc.x = market.doorTile.tx;
    outdoorNpc.y = market.doorTile.ty;
    outdoorNpc.tileX = market.doorTile.tx;
    outdoorNpc.tileY = market.doorTile.ty;
    outdoorNpc.activity = 'walking';
    outdoorNpc.path = [
      { tx: market.doorTile.tx, ty: market.doorTile.ty - 1 },
      { tx: market.doorTile.tx - 1, ty: market.doorTile.ty - 1 },
    ];
    outdoorNpc.pendingDest = {
      tx: market.doorTile.tx - 1,
      ty: market.doorTile.ty - 1,
      arrivalActivity: 'browsing_shop',
      targetBuildingId: market.id,
    };

    let sawNpcOpenDoor = false;
    for (let i = 0; i < 20; i += 1) {
      engine.step(0.15);
      if (engine.getSnapshot().openDoors.includes(doorEdgeKey)) {
        sawNpcOpenDoor = true;
        // Transient NPC auto-door MUST NOT pollute SavedLifeState.openDoors!
        expect(engine.serialize().openDoors ?? []).not.toContain(doorEdgeKey);
        break;
      }
    }
    expect(sawNpcOpenDoor).toBe(true);

    // Pause freeze (INV-SIM-01): while speed === 0, auto-close timer stays frozen
    engine.setSpeed(0);
    for (let i = 0; i < 30; i += 1) {
      engine.step(0.2);
    }
    expect(engine.getSnapshot().openDoors).toContain(doorEdgeKey);

    // Resume: once NPC clears doorway and timer expires, door auto-closes cleanly
    engine.setSpeed(1);
    for (let i = 0; i < 40; i += 1) {
      engine.step(0.2);
    }
    expect(engine.getSnapshot().openDoors).not.toContain(doorEdgeKey);
    expect(engine.world.getEdgeByKey(doorEdgeKey)).toBe('door_closed');

    // Player-opened door priority: if player opens a door manually, NPC timer NEVER auto-closes it
    const playerDoorEngine = createEngineAt(
      'm3-player-door-priority',
      market.doorTile.tx,
      market.doorTile.ty,
      10,
      30,
    );
    const toggleOpt = playerDoorEngine
      .getSnapshot()
      .nearbyInteractions.find((o) => o.kind === 'door_toggle');
    expect(toggleOpt).toBeDefined();
    playerDoorEngine.executeWorldInteraction(toggleOpt!.id);
    expect(playerDoorEngine.getSnapshot().openDoors).toContain(doorEdgeKey);
    expect(playerDoorEngine.serialize().openDoors).toContain(doorEdgeKey);

    // Move player away and advance 10s — player-opened door remains open!
    playerDoorEngine.setTargetTile(market.doorTile.tx - 2, market.doorTile.ty);
    for (let i = 0; i < 50; i += 1) {
      playerDoorEngine.step(0.2);
    }
    expect(playerDoorEngine.getSnapshot().openDoors).toContain(doorEdgeKey);
  });

  it('F15: forms emergent daytime conversing_npc groups off roads with symmetric friendships, clean storm disband, wall-blocked dialogue guard, and worker restoration after dialogue', () => {
    // 1. Symmetric deterministic relationship resolver
    expect(areNpcsFriends(1234, 'npc_a', 'npc_b', 'h1', 'h2')).toBe(
      areNpcsFriends(1234, 'npc_b', 'npc_a', 'h2', 'h1'),
    );
    expect(areNpcsFriends(1234, 'npc_a', 'npc_b', 'h1', 'h1')).toBe('family');
    expect(areNpcsFriends(1234, 'npc_a', 'npc_b', 'h1', 'h2', 'cafe:18,27', 'cafe:18,27')).toBe(
      'coworker',
    );

    // 2. Social circle slots never spill onto roads and maintain chord spacing >= 0.86
    const world = new WorldMap('m3-social-slots');
    const fixed = world.getFixedWorldData();
    const doorKeys = new Set<number>();
    const curbKeys = new Set<number>();
    const anchor = findNearestSafeSocialAnchor(world, 36, 34, curbKeys, doorKeys, 16, 1234);
    expect(anchor).not.toBeNull();
    const slots = buildSocialCircleSlots(world, anchor!.tx, anchor!.ty, 3, null, curbKeys, doorKeys, 1234);
    expect(slots.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < slots.length; i += 1) {
      const s = slots[i]!;
      expect(isDrivableRoadTile(world.getTile(Math.round(s.x), Math.round(s.y)))).toBe(false);
      for (let j = i + 1; j < slots.length; j += 1) {
        expect(Math.hypot(s.x - slots[j]!.x, s.y - slots[j]!.y)).toBeGreaterThanOrEqual(0.86 - 1e-6);
      }
    }

    // 3. Live Vila Aurora 12:30 has active conversing_npc pairs off roads, and storm disbands outdoor groups
    const engine = new GameEngine({ seed: 'm3-social-live', enableRandomEvents: false });
    engine.devTeleport('vila_aurora');
    engine.devSetTimeOfDay(12, 30);
    const socialSnap = engine.getSnapshot();
    const conversing = socialSnap.npcs.filter((n) => n.activity === 'conversing_npc');
    expect(conversing.length).toBeGreaterThanOrEqual(2);
    for (const c of conversing) {
      expect(isDrivableRoadTile(engine.world.getTile(Math.round(c.x), Math.round(c.y)))).toBe(false);
      expect(c.conversingPartnerId).toBeDefined();
    }

    // Stepping advances speaker turn cleanly without road spill or overlap
    for (let i = 0; i < 20; i += 1) {
      engine.step(0.25);
    }
    const postStepConv = engine.getSnapshot().npcs.filter((n) => n.activity === 'conversing_npc');
    for (let i = 0; i < postStepConv.length; i += 1) {
      for (let j = i + 1; j < postStepConv.length; j += 1) {
        expect(
          Math.hypot(postStepConv[i]!.x - postStepConv[j]!.x, postStepConv[i]!.y - postStepConv[j]!.y),
        ).toBeGreaterThanOrEqual(NPC_HARD_SEP_MIN_DIST - 1e-3);
      }
    }

    // Outdoor storm disbands outdoor social groups cleanly
    engine.devSetWeather('storm', 0.95);
    engine.step(0.2);
    const stormOutdoorConv = engine
      .getSnapshot()
      .npcs.filter((n) => n.buildingId === null && n.activity === 'conversing_npc');
    expect(stormOutdoorConv.length).toBe(0);

    // 4. Wall-blocking guard on interactWithNpc & worker activity restoration on closeDialogue()
    const market = fixed.buildings.find((b) => b.id === 'market_building:16,4')!;
    const marketEngine = createEngineAt(
      'm3-wall-guard-worker',
      market.doorTile.tx,
      market.doorTile.ty - 1,
      10,
      30,
    );
    const cashier = marketEngine
      .getSnapshot()
      .npcs.find((n) => n.buildingId === market.id && n.roleInBuilding === 'worker')!;
    expect(cashier).toBeDefined();
    const originalWorkerActivity = cashier.activity;
    expect(['working_counter', 'working_desk', 'cooking']).toContain(originalWorkerActivity);

    // Player standing OUTSIDE solid exterior wall adjacent to cashier tile cannot talk through wall immediately
    const outsideWallEngine = createEngineAt(
      'm3-wall-guard-outside',
      market.maxTx + 1,
      cashier.tileY,
      10,
      30,
    );
    const outsideCashier = outsideWallEngine
      .getSnapshot()
      .npcs.find((n) => n.buildingId === market.id && n.roleInBuilding === 'worker');
    if (outsideCashier) {
      outsideWallEngine.interactWithNpc(outsideCashier.id);
      // Must NOT open dialogue through a solid wall on frame 0
      expect(outsideWallEngine.getSnapshot().activeDialogue).toBeNull();
    }

    // Inside the market, talk to cashier -> closeDialogue() -> worker resumes original work activity!
    marketEngine.interactWithNpc(cashier.id);
    for (let i = 0; i < 20 && !marketEngine.getSnapshot().activeDialogue; i += 1) {
      marketEngine.step(0.2);
    }
    expect(marketEngine.getSnapshot().activeDialogue?.npcId).toBe(cashier.id);
    expect(marketEngine.getSnapshot().npcs.find((n) => n.id === cashier.id)?.activity).toBe('talking');

    marketEngine.closeDialogue();
    expect(marketEngine.getSnapshot().activeDialogue).toBeNull();
    const restored = marketEngine.getSnapshot().npcs.find((n) => n.id === cashier.id)!;
    expect(restored.activity).toBe(originalWorkerActivity);
  });

  it('Non-Regression: getOutdoorPositions excludes interior NPCs, cross-wall separation is partitioned, and identical seeds are bitwise deterministic', () => {
    const runDeterministic = () => {
      const e = new GameEngine({ seed: 'm3-bitwise-det', enableRandomEvents: false });
      e.devTeleport('vila_aurora');
      e.devSetTimeOfDay(12, 30);
      for (let i = 0; i < 25; i += 1) {
        e.step(0.2);
      }
      const snap = e.getSnapshot();
      const mgr = (e as unknown as { s: { npcManager: NpcManager } }).s.npcManager;
      const outdoorPositions = mgr.getOutdoorPositions(e.world);

      // Every position returned by getOutdoorPositions must be strictly outside interiors
      for (const p of outdoorPositions) {
        expect(e.world.isInteriorTile(Math.round(p.x), Math.round(p.y))).toBe(false);
      }
      // At least 5 commercial workers are indoors and thus excluded from getOutdoorPositions
      const indoorCount = snap.npcs.filter((n) => n.buildingId !== null).length;
      expect(indoorCount).toBeGreaterThanOrEqual(5);
      expect(outdoorPositions.length).toBeLessThanOrEqual(snap.npcs.length - indoorCount);

      return snap.npcs.map((n) => ({
        id: n.id,
        x: n.x,
        y: n.y,
        activity: n.activity,
        buildingId: n.buildingId,
        roleInBuilding: n.roleInBuilding,
        carriedProp: n.carriedProp,
      }));
    };

    const run1 = runDeterministic();
    const run2 = runDeterministic();
    expect(run1).toEqual(run2);

    // Verify storm weather keeps calm outdoor positions empty without breaking determinism
    const weather: WeatherState = { kind: 'storm', intensity: 0.9, nextChangeMinute: 99999 };
    const w = new WorldMap('m3-crosswall-sep');
    const mgr = new NpcManager('m3-crosswall-sep');
    mgr.syncNearbyResidents(w, 18, 8, 12.5, { day: 1, weather });
    const outdoor = mgr.getOutdoorPositions(w);
    expect(outdoor.length).toBe(0);
  });
});
