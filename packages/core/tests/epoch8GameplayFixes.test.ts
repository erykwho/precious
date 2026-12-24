import { describe, expect, it } from 'vitest';
import {
  DRIVING_EVENT_IDS,
  FINE_CREDIT_BLOCK_THRESHOLD,
  FINE_ENFORCEMENT_THRESHOLD,
  GameEngine,
  ON_FOOT_EVENT_IDS,
  SAVE_SCHEMA_VERSION,
  TrafficManager,
  WEATHER_HAZARD_DELIVERY_BONUS,
  WorldMap,
  assignWorkplaceBuildingId,
  computeDeliveryFragileBonus,
  computeDeliveryIntegrityFactor,
  createFineEnforcementEvent,
  getDrivingDeliveryTipMultiplier,
  getDrivingFineCooldownBonusMinutes,
  getFixedWorld,
  getRoadLaneNetwork,
  getRoutineWeights,
  getSocialNegotiationBonus,
  getSocialStartingAffinityBonus,
  pickDrivingEventId,
  pickOnFootEventId,
  sanitizeCareerTrackId,
} from '../src/index.js';

describe('Epoch 8 PR 8A: gameplay depth, economy, save integrity, routines, stubs & traffic deadlock', () => {
  it('blocks infinite delivery exploit across reloads and grades integrity, deadline & weather bonuses', () => {
    const engine = new GameEngine({ seed: 'e8-delivery', enableRandomEvents: false });
    const contract = engine.getSnapshot().availableDeliveries[0]!;
    expect(engine.acceptDeliveryContract(contract.id)).toBe(true);

    // Move directly to destination WITHOUT picking up -> must NOT complete
    const skipPickup = GameEngine.deserialize({
      ...engine.serialize(),
      tileX: contract.toDoorTx,
      tileY: contract.toDoorTy,
      playerX: contract.toDoorTx + 0.5,
      playerY: contract.toDoorTy + 0.5,
    });
    skipPickup.step(0.1);
    expect(skipPickup.getSnapshot().activeDelivery).not.toBeNull();
    expect(skipPickup.getSnapshot().activeDelivery?.pickedUp).toBe(false);

    // Pick up at origin, then simulate late rain delivery with partial integrity (70%)
    const afterPickup = GameEngine.deserialize({
      ...skipPickup.serialize(),
      tileX: contract.fromDoorTx ?? 6,
      tileY: contract.fromDoorTy ?? 9,
      playerX: (contract.fromDoorTx ?? 6) + 0.5,
      playerY: (contract.fromDoorTy ?? 9) + 0.5,
    });
    afterPickup.step(0.1);
    expect(afterPickup.getSnapshot().activeDelivery?.pickedUp).toBe(true);

    const active = afterPickup.getSnapshot().activeDelivery!;
    const moneyBefore = afterPickup.getSnapshot().player.needs.money;
    const saved = afterPickup.serialize();
    const arrivingLateRain = GameEngine.deserialize({
      ...saved,
      elapsedMinutes: (active.deadlineMinute ?? 300) + 60,
      weather: { kind: 'rain', intensity: 0.8, nextChangeMinute: (active.deadlineMinute ?? 300) + 300 },
      activeDelivery: { ...active, cargoIntegrity: 70, damagedDuringTrip: true },
      tileX: contract.toDoorTx,
      tileY: contract.toDoorTy,
      playerX: contract.toDoorTx + 0.5,
      playerY: contract.toDoorTy + 0.5,
    });
    arrivingLateRain.step(0.1);
    const snapDone = arrivingLateRain.getSnapshot();
    expect(snapDone.activeDelivery).toBeNull();
    expect(snapDone.completedDeliveryIds).toContain(contract.id);
    expect(snapDone.availableDeliveries.some((c) => c.id === contract.id)).toBe(false);

    // Reloading the same day must NOT restore the completed contract ID
    const reloaded = GameEngine.deserialize(arrivingLateRain.serialize());
    expect(reloaded.getSnapshot().availableDeliveries.some((c) => c.id === contract.id)).toBe(false);
    expect(reloaded.acceptDeliveryContract(contract.id)).toBe(false);

    // Exact payout check: late 70% * integrityFactor(70) + half fragile bonus + weather hazard +$12
    // (+ optional daily objective reward if complete_delivery was drawn for seed/day 1!)
    const expectedBase = Math.round(contract.payout * computeDeliveryIntegrityFactor(70) * 0.7);
    const expectedFragile = computeDeliveryFragileBonus(contract.fragile, contract.fragileBonus, 70, true);
    const deliveryDailyReward = snapDone.dailyObjectives
      .filter((o) => o.kind === 'complete_delivery' && o.completed)
      .reduce((acc, o) => acc + o.rewardMoney, 0);
    expect(Math.round(snapDone.player.needs.money - moneyBefore)).toBe(
      expectedBase + expectedFragile + WEATHER_HAZARD_DELIVERY_BONUS + deliveryDailyReward,
    );

    // Pure integrity/bonus tiers
    expect(computeDeliveryFragileBonus(true, 15, 90, false)).toBe(15);
    expect(computeDeliveryFragileBonus(true, 15, 65, true)).toBe(8);
    expect(computeDeliveryFragileBonus(true, 15, 49, true)).toBe(0);
    expect(computeDeliveryIntegrityFactor(100)).toBe(1.0);
    expect(computeDeliveryIntegrityFactor(0)).toBe(0.75);
  });

  it('triggers driving everyday events in car while preserving everydayEventChance = 0 override', () => {
    expect(DRIVING_EVENT_IDS).toEqual(['highway_breakdown', 'urgent_delivery_offer']);
    expect(ON_FOOT_EVENT_IDS).not.toContain('highway_breakdown');
    expect(DRIVING_EVENT_IDS).toContain(pickDrivingEventId('seed-d', 1, false));
    expect(ON_FOOT_EVENT_IDS).toContain(pickOnFootEventId('seed-d', 1));

    const engine = new GameEngine({
      seed: 'driving-events-test',
      enableRandomEvents: true,
      randomEventChance: 0,
      everydayEventChance: 1.0,
    });
    const inCar = GameEngine.deserialize(
      {
        ...engine.serialize(),
        inCar: true,
        nextEventCheckMinute: 0,
      },
      {
        enableRandomEvents: true,
        randomEventChance: 0,
        everydayEventChance: 1.0,
      },
    );
    inCar.step(0.1);
    const ev = inCar.getSnapshot().activeEvent;
    expect(ev).not.toBeNull();
    expect(DRIVING_EVENT_IDS).toContain(ev!.id);

    // When randomEventChance is explicitly overridden without everydayEventChance, everyday stays 0
    const legacyInCar = GameEngine.deserialize(
      {
        ...engine.serialize(),
        inCar: true,
        nextEventCheckMinute: 0,
      },
      {
        enableRandomEvents: true,
        randomEventChance: 0,
      },
    );
    legacyInCar.step(0.1);
    expect(legacyInCar.getSnapshot().activeEvent).toBeNull();
  });

  it('cures cold on hospital rescue and persists/restores hospital_recovery consciousness & posture', () => {
    const base = new GameEngine({ seed: 'hospital-cold-cure', enableRandomEvents: false });
    const sick = GameEngine.deserialize({
      ...base.serialize(),
      tileX: 6,
      tileY: 9,
      playerX: 6,
      playerY: 9,
      hasCold: true,
      coldMinutesRemaining: 420,
      wetness: 90,
      needs: { health: 4, energy: 60, hunger: 60, money: 50 },
    });
    sick.step(0.1);
    const snap = sick.getSnapshot();
    expect(snap.status).toBe('alive');
    expect(snap.player.consciousness).toBe('hospital_recovery');
    expect(snap.player.posture).toBe('lying');
    expect(snap.player.hasCold).toBe(false);
    expect(snap.hospitalDoctor).not.toBeNull();

    // Save/load round-trip preserves hospital_recovery, lying posture, and recreates doctor
    const saved = sick.serialize();
    expect(saved.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(saved.consciousness).toBe('hospital_recovery');
    expect(saved.posture).toBe('lying');
    const reloaded = GameEngine.deserialize(saved);
    expect(reloaded.getSnapshot().player.consciousness).toBe('hospital_recovery');
    expect(reloaded.getSnapshot().player.posture).toBe('lying');
    expect(reloaded.getSnapshot().hospitalDoctor).not.toBeNull();
  });

  it('clears activeDialogue, activeMenu, activeShopKind, and activeNotice on permadeath', () => {
    const base = new GameEngine({ seed: 'death-modal-cleanup', enableRandomEvents: false });
    // Put player far away from any NPC so health <= 0 causes permadeath instead of hospital rescue
    const doomed = GameEngine.deserialize({
      ...base.serialize(),
      tileX: 144,
      tileY: 144,
      playerX: 144,
      playerY: 144,
      needs: { health: 1, energy: 0, hunger: 0, money: 10 },
    });
    // Set an active notice via engine helper path by simulating death via devSetNeed
    doomed.devSetNeed('health', 0);
    // Health 0 alone in desert triggers death cleanly with all overlays null
    const snap = doomed.getSnapshot();
    expect(snap.status).toBe('dead');
    expect(snap.activeDialogue).toBeNull();
    expect(snap.activeMenu).toBeNull();
    expect(snap.activeShopKind).toBeNull();
    expect(snap.activeNotice).toBeNull();
    expect(snap.activeEvent).toBeNull();
  });

  it('enforces unpaid fines with overdue interest, fine_enforcement event, credit block & shift garnishment', () => {
    const base = new GameEngine({ seed: 'fines-enforcement', enableRandomEvents: false });
    const overdue = GameEngine.deserialize({
      ...base.serialize(),
      elapsedMinutes: 960 - 1, // 23:59 Day 1 (clock starts at 08:00 = 480)
      unpaidFines: 200,
      fineOverdueDays: 2,
      lastFineInterestDay: 0,
      needs: { health: 100, energy: 100, hunger: 100, money: 1000 },
    });
    expect(overdue.getSnapshot().fineStatusTier).toBe('atrasada');
    overdue.setSpeed(20);
    overdue.step(0.25); // crosses midnight -> day 2, overdueDays 3 -> +10% interest (+$20 -> $220)
    expect(overdue.getSnapshot().fineOverdueDays).toBe(3);
    expect(overdue.getSnapshot().unpaidFines).toBe(220);

    // >= $250 blocks unowned vehicle tier and home upgrade purchases
    const blocked = GameEngine.deserialize({
      ...overdue.serialize(),
      unpaidFines: FINE_CREDIT_BLOCK_THRESHOLD + 10,
      needs: { health: 100, energy: 100, hunger: 100, money: 5000 },
    });
    expect(blocked.getSnapshot().fineStatusTier).toBe('bloqueio');
    expect(blocked.buyVehicleTier('utility_pickup')).toBe(false);
    expect(blocked.buyHomeUpgrade('quality_bed')).toBe(false);

    // Verify fine_enforcement event contract and credit block clear on settlement
    const fineEv = createFineEnforcementEvent(FINE_ENFORCEMENT_THRESHOLD, 100, 5);
    expect(fineEv.id).toBe('fine_enforcement');
    expect(fineEv.choices.map((c) => c.id)).toEqual([
      'pay_fines',
      'negotiate_fines',
      'take_warning',
    ]);

    // Real work shift with >= $250 fines garnishes 20% of shift pay (>= $1 take-home guaranteed)
    const fixedWorld = getFixedWorld();
    const workBuilding = fixedWorld.buildings.find((b) => b.kind === 'work_building')!;
    const desk = fixedWorld.furniture.find(
      (f) => f.buildingId === workBuilding.id && f.kind === 'desk',
    )!;
    const probeWorld = new WorldMap('fines-enforcement');
    const adjCandidates = [
      { tx: desk.tx, ty: desk.ty + 1 },
      { tx: desk.tx, ty: desk.ty - 1 },
      { tx: desk.tx + 1, ty: desk.ty },
      { tx: desk.tx - 1, ty: desk.ty },
    ];
    const standTile =
      adjCandidates.find(
        (t) =>
          probeWorld.isWalkable(t.tx, t.ty) &&
          probeWorld.getEdgeBetween(t.tx, t.ty, desk.tx, desk.ty) === 'none',
      ) ?? { tx: workBuilding.doorTile.tx, ty: workBuilding.doorTile.ty };
    const working = GameEngine.deserialize({
      ...blocked.serialize(),
      tileX: standTile.tx,
      tileY: standTile.ty,
      playerX: standTile.tx,
      playerY: standTile.ty,
      needs: { health: 100, energy: 100, hunger: 100, money: 10 },
    });
    const fineBeforeShift = working.getSnapshot().unpaidFines;
    const moneyBeforeShift = working.getSnapshot().player.needs.money;
    const grossSalary = working.getSnapshot().careerSalary;
    const workOpt = working.getSnapshot().nearbyInteractions.find((o) => o.kind === 'work_shift');
    expect(workOpt).toBeDefined();
    expect(working.executeWorldInteraction(workOpt!.id)).toBe(true);
    const ff = working.fastForwardActiveAction();
    expect(ff?.outcome).toBe('completed');
    const expectedGarnish = Math.floor(grossSalary * 0.2);
    expect(working.getSnapshot().unpaidFines).toBe(fineBeforeShift - expectedGarnish);
    expect(working.getSnapshot().player.needs.money).toBeGreaterThanOrEqual(
      moneyBeforeShift + Math.max(1, grossSalary - expectedGarnish),
    );

    // Settling fines restores 'regular' status and unlocks purchases
    expect(blocked.payTrafficFines()).toBe(true);
    expect(blocked.getSnapshot().unpaidFines).toBe(0);
    expect(blocked.getSnapshot().fineStatusTier).toBe('regular');
    expect(blocked.buyHomeUpgrade('quality_bed')).toBe(true);
  });

  it('makes city_guide and novel_book reusable with daily cooldown, XP, and landmark map reveal', () => {
    const base = new GameEngine({ seed: 'books-reusable', enableRandomEvents: false });
    const withBooks = GameEngine.deserialize({
      ...base.serialize(),
      hasCold: true,
      coldMinutesRemaining: 300,
      needs: { health: 80, energy: 50, hunger: 80, money: 50 },
      inventoryItems: [
        { itemId: 'city_guide', quantity: 1 },
        { itemId: 'novel_book', quantity: 1 },
      ],
    });
    const exploredBefore = withBooks.serialize().exploredTiles?.length ?? 0;
    expect(withBooks.consumeInventoryItem('city_guide')).toBe(true);
    // Still in inventory (reusable!)
    expect(withBooks.getSnapshot().inventory.items.find((s) => s.itemId === 'city_guide')?.quantity).toBe(1);
    expect(withBooks.getSnapshot().skills.survival.xp).toBeGreaterThan(0);
    expect(withBooks.getSnapshot().skills.driving.xp).toBeGreaterThan(0);
    expect((withBooks.serialize().exploredTiles?.length ?? 0)).toBeGreaterThan(exploredBefore);
    // Same-day re-read blocked by cooldown
    expect(withBooks.consumeInventoryItem('city_guide')).toBe(false);

    expect(withBooks.consumeInventoryItem('novel_book')).toBe(true);
    expect(withBooks.getSnapshot().inventory.items.find((s) => s.itemId === 'novel_book')?.quantity).toBe(1);
    expect(withBooks.getSnapshot().skills.social.xp).toBeGreaterThan(0);
    expect(withBooks.serialize().coldMinutesRemaining).toBe(180);
  });

  it('supports 3 career tracks and neutral level-1 skill perks', () => {
    expect(getDrivingDeliveryTipMultiplier(1)).toBe(1.0);
    expect(getDrivingFineCooldownBonusMinutes(1)).toBe(0);
    expect(getDrivingFineCooldownBonusMinutes(5)).toBe(30);
    expect(getSocialStartingAffinityBonus(1)).toBe(0);
    expect(getSocialStartingAffinityBonus(5)).toBe(6);
    expect(getSocialNegotiationBonus(1)).toBe(0);
    expect(getSocialNegotiationBonus(6)).toBeGreaterThan(0);
    expect(sanitizeCareerTrackId('invalid')).toBe('escritorio');

    const engine = new GameEngine({ seed: 'tracks-test', enableRandomEvents: false });
    // Level 1 MUST stay strictly neutral ($35) across all tracks
    expect(engine.getSnapshot().careerSalary).toBe(35);
    expect(engine.setCareerTrack('logistica')).toBe(true);
    expect(engine.getSnapshot().careerTrack).toBe('logistica');
    expect(engine.getSnapshot().careerSalary).toBe(35);
    expect(engine.setCareerTrack('escritorio')).toBe(true);
    expect(engine.getSnapshot().careerSalary).toBe(35);

    // Level 2+ activates track shift multiplier (+12% on escritorio)
    const lv2 = GameEngine.deserialize({
      ...engine.serialize(),
      skills: {
        ...engine.serialize().skills!,
        work: { xp: 80, level: 2 },
      },
    });
    expect(lv2.getSnapshot().careerTrack).toBe('escritorio');
    expect(lv2.getSnapshot().careerSalary).toBe(Math.round(45 * 1.12));
    expect(lv2.setCareerTrack('logistica')).toBe(true);
    expect(lv2.getSnapshot().careerSalary).toBe(45);
  });

  it('assigns deterministic NPC workplaces and exposes workShift/lunchWindow routine phases', () => {
    const fixed = getFixedWorld();
    const portoShops = fixed.buildings.filter(
      (b) => b.cityId === 'porto_sol' && b.kind !== 'player_home' && b.kind !== 'neighbor_house',
    );
    const workA = assignWorkplaceBuildingId('Médico', portoShops, 42, 'npc_1');
    const workB = assignWorkplaceBuildingId('Médico', portoShops, 42, 'npc_1');
    expect(workA).toBeDefined();
    expect(workA).toBe(workB);

    expect(getRoutineWeights(9.0).workShift).toBe(true);
    expect(getRoutineWeights(12.5).lunchWindow).toBe(true);
    expect(getRoutineWeights(12.5).workShift).toBe(false);
    expect(getRoutineWeights(19.5).workShift).toBe(false);
  });

  it('prunes all isolated 1-tile brick_wall/wood_fence/iron_fence stubs in streetscape', () => {
    const fixed = getFixedWorld();
    const stubKinds = new Set(['brick_wall', 'wood_fence', 'iron_fence']);
    const fenceKeys = new Set(
      fixed.streetProps.filter((p) => stubKinds.has(p.kind)).map((p) => `${p.tx},${p.ty}`),
    );
    const isolated = fixed.streetProps.filter((p) => {
      if (!stubKinds.has(p.kind)) return false;
      const hasCardinal =
        fenceKeys.has(`${p.tx + 1},${p.ty}`) ||
        fenceKeys.has(`${p.tx - 1},${p.ty}`) ||
        fenceKeys.has(`${p.tx},${p.ty + 1}`) ||
        fenceKeys.has(`${p.tx},${p.ty - 1}`);
      return !hasCardinal;
    });
    expect(isolated).toHaveLength(0);
  });

  it('shelters wetness under exterior porch overhang and lowers light_toggle priority at bright midday', () => {
    const base = new GameEngine({ seed: 'porch-light', enableRandomEvents: false });
    const home = getFixedWorld().buildings.find((b) => b.kind === 'player_home')!;
    expect(base.isUnderExteriorPorch(home.doorTile.tx, home.maxTy + 0.5)).toBe(true);
    expect(base.isUnderExteriorPorch(home.doorTile.tx + 5, home.maxTy + 5)).toBe(false);

    // Rain wetness should NOT climb while standing under home porch overhang
    const underPorchRain = GameEngine.deserialize({
      ...base.serialize(),
      tileX: home.doorTile.tx,
      tileY: home.maxTy + 1,
      playerX: home.doorTile.tx,
      playerY: home.maxTy + 0.5,
      wetness: 0,
      weather: { kind: 'storm', intensity: 1.0, nextChangeMinute: 9999 },
    });
    underPorchRain.step(5);
    expect(underPorchRain.getSnapshot().player.wetness).toBe(0);

    // Bright sunny midday with light OFF lowers light_toggle priority from 64 -> 42
    const insideBright = GameEngine.deserialize({
      ...base.serialize(),
      elapsedMinutes: 240, // 12:00 Day 1
      tileX: home.doorTile.tx,
      tileY: home.maxTy,
      playerX: home.doorTile.tx,
      playerY: home.maxTy,
      litRooms: [],
      weather: { kind: 'clear', intensity: 0, nextChangeMinute: 9999 },
    });
    const lightOpt = insideBright.getSnapshot().nearbyInteractions.find((o) => o.kind === 'light_toggle');
    expect(lightOpt).toBeDefined();
    expect(lightOpt!.priority).toBe(42);
  });

  it('switches and unlocks vehicle tiers via devSetVehicleTier while respecting permadeath', () => {
    const engine = new GameEngine({ seed: 'dev-tier', enableRandomEvents: false });
    expect(engine.devSetVehicleTier('sport_coupe')).toBe(true);
    expect(engine.getSnapshot().vehicleTierId).toBe('sport_coupe');
    expect(engine.getSnapshot().ownedVehicleTiers).toContain('sport_coupe');

    const dead = GameEngine.deserialize({
      ...engine.serialize(),
      status: 'dead',
    });
    expect(dead.devSetVehicleTier('executive_sedan')).toBe(false);
  });

  it('prevents nose-to-nose wedging and 3-car bumper stacking against a parked/smoking player sedan', () => {
    const world = new WorldMap('deadlock-fix');
    const tm = new TrafficManager('deadlock-tm');
    const network = getRoadLaneNetwork();
    // Pick a wide straight urban avenue segment
    const splineIdx = network.findIndex((s) => s.roadClass === 'urban' && s.totalLength > 35);
    const sp = network[splineIdx]!;
    const midS = sp.totalLength * 0.5;
    const sample = sp.samples[Math.round(midS)]!;
    const rx = -sample.ty;
    const ry = sample.tx;

    const emptyResidents = [
      {
        residentId: 'r1',
        persona: {
          id: 'p1',
          name: 'Motorista A',
          age: 30,
          occupation: 'Motorista',
          profile: 'amigavel' as const,
          profileLabel: 'Amigável',
          appearance: {
            skinHex: '#d9a07c',
            hairHex: '#2c1e16',
            shirtHex: '#3b82f6',
            pantsHex: '#1f2937',
          },
          bio: 'Motorista',
          greeting: 'Olá',
        },
        cityId: 'vila_aurora' as const,
        homeBuildingId: 'b1',
        homeDoorTile: { tx: 6, ty: 9 },
        householdSlot: 0,
        censusIndex: 0,
      },
    ];

    const idA = tm.spawnVehicleOnSpline(splineIdx, 1, midS - 10, emptyResidents, 23, {
      kind: 'storm',
      intensity: 0.9,
      nextChangeMinute: 9999,
    });
    const idB = tm.spawnVehicleOnSpline(splineIdx, 1, midS - 18, emptyResidents, 23, {
      kind: 'storm',
      intensity: 0.9,
      nextChangeMinute: 9999,
    });
    expect(idA).not.toBeNull();
    expect(idB).not.toBeNull();

    // Place stationary/smoking player sedan directly in their right-hand lane
    const playerCarX = sample.x + rx * 1.0;
    const playerCarY = sample.y + ry * 1.0;

    for (let tick = 0; tick < 120; tick += 1) {
      tm.step(world, 0.05, {
        elapsedMinutes: 1400,
        hour: 23.3,
        weather: { kind: 'storm', intensity: 0.9, nextChangeMinute: 9999 },
        playerX: playerCarX,
        playerY: playerCarY,
        playerInCar: true,
        carX: playerCarX,
        carY: playerCarY,
        carHeading: Math.atan2(sample.ty, sample.tx),
        carSpeed: 0,
        pedestrians: [],
        residents: emptyResidents,
      });
    }

    const snaps = tm.getSnapshots();
    // Ensure vehicles NEVER stack into the player sedan or overlap each other
    for (const v of snaps) {
      const distPlayer = Math.hypot(v.x - playerCarX, v.y - playerCarY);
      expect(distPlayer).toBeGreaterThanOrEqual(1.1);
    }
    if (snaps.length >= 2) {
      const distAB = Math.hypot(snaps[0]!.x - snaps[1]!.x, snaps[0]!.y - snaps[1]!.y);
      expect(distAB).toBeGreaterThanOrEqual(1.8);
    }
  });
});
