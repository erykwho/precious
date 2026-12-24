import { describe, expect, it } from 'vitest';
import {
  EVERYDAY_EVENT_IDS,
  GameEngine,
  SAVE_SCHEMA_VERSION,
  addSkillXp,
  createEverydayEvent,
  createInitialSkills,
  generateDailyObjectives,
  generateDeliveryContracts,
  getCareerRank,
  getDrivingFuelMultiplier,
  getFitnessEnergyDrainMultiplier,
  getNextCareerRank,
  getSocialShopDiscount,
  getSurvivalRecoveryMultiplier,
  getVehicleTierDef,
  isJunkFood,
  isNutritiousFood,
  resolveRandomEventChoice,
  sanitizeActiveDelivery,
  sanitizeDailyObjectives,
  sanitizeHomeUpgrades,
  sanitizeOwnedVehicleTiers,
  sanitizeSkills,
  sanitizeVehicleTierId,
} from '../src/index.js';

describe('INV-BIZ-20: Skills, Careers, Daily Objectives, Deliveries, Upgrades & New Events', () => {
  it('keeps all level-1 multipliers strictly neutral and scales career salary by work level', () => {
    expect(getDrivingFuelMultiplier(1)).toBe(1.0);
    expect(getSocialShopDiscount(1)).toBe(0);
    expect(getFitnessEnergyDrainMultiplier(1)).toBe(1.0);
    expect(getSurvivalRecoveryMultiplier(1)).toBe(1.0);

    expect(getCareerRank(1).id).toBe('estagiario');
    expect(getCareerRank(1).salary).toBe(35);
    expect(getNextCareerRank(1)?.id).toBe('assistente');

    const skills = createInitialSkills();
    const res = addSkillXp(skills, 'work', 100);
    expect(res.leveledUp).toBe(true);
    expect(skills.work.level).toBeGreaterThanOrEqual(2);
    expect(getCareerRank(skills.work.level).salary).toBeGreaterThan(35);

    addSkillXp(skills, 'work', 2000);
    expect(skills.work.level).toBe(10);
    expect(getCareerRank(10).id).toBe('diretor');
    expect(getCareerRank(10).salary).toBe(98);
    expect(getNextCareerRank(10)).toBeNull();

    expect(getDrivingFuelMultiplier(10)).toBeLessThan(0.8);
    expect(getSocialShopDiscount(10)).toBeGreaterThan(0.15);
    expect(getFitnessEnergyDrainMultiplier(10)).toBeLessThan(0.8);
    expect(getSurvivalRecoveryMultiplier(10)).toBeGreaterThan(1.3);
  });

  it('generates deterministic daily objectives and inter-city delivery contracts', () => {
    const objsA = generateDailyObjectives('career-seed', 1);
    const objsB = generateDailyObjectives('career-seed', 1);
    expect(objsA).toEqual(objsB);
    expect(objsA).toHaveLength(3);

    const objsDay2 = generateDailyObjectives('career-seed', 2);
    expect(objsDay2.every((o) => o.id.startsWith('daily:2:'))).toBe(true);

    const contracts = generateDeliveryContracts('career-seed', 1);
    expect(contracts).toHaveLength(3);
    for (const c of contracts) {
      expect(c.payout).toBeGreaterThanOrEqual(40);
      expect(c.payout).toBeLessThanOrEqual(90);
      expect(c.toBuildingId).not.toBe('');
      expect(c.toName).not.toBe('');
    }
  });

  it('accepts, completes on arrival (with fragility bonus), and cancels delivery contracts', () => {
    const engine = new GameEngine({ seed: 'delivery-flow', enableRandomEvents: false });
    const snap0 = engine.getSnapshot();
    const contract = snap0.availableDeliveries[0]!;
    expect(engine.acceptDeliveryContract(contract.id)).toBe(true);
    expect(engine.getSnapshot().activeDelivery?.id).toBe(contract.id);
    expect(engine.cancelDeliveryContract()).toBe(true);
    expect(engine.getSnapshot().activeDelivery).toBeNull();

    // Re-accept and verify dropoff BEFORE pickup does not complete
    expect(engine.acceptDeliveryContract(contract.id)).toBe(true);
    const startMoney = engine.getSnapshot().player.needs.money;
    const saved = engine.serialize();
    const atDestTooEarly = GameEngine.deserialize({
      ...saved,
      tileX: contract.toDoorTx,
      tileY: contract.toDoorTy,
      playerX: contract.toDoorTx + 0.5,
      playerY: contract.toDoorTy + 0.5,
    });
    atDestTooEarly.step(0.1);
    expect(atDestTooEarly.getSnapshot().activeDelivery?.id).toBe(contract.id);
    expect(atDestTooEarly.getSnapshot().activeDelivery?.pickedUp).toBe(false);

    // Pick up at origin, then deliver at destination
    const atOrigin = GameEngine.deserialize({
      ...atDestTooEarly.serialize(),
      tileX: contract.fromDoorTx ?? 6,
      tileY: contract.fromDoorTy ?? 9,
      playerX: (contract.fromDoorTx ?? 6) + 0.5,
      playerY: (contract.fromDoorTy ?? 9) + 0.5,
    });
    atOrigin.step(0.1);
    expect(atOrigin.getSnapshot().activeDelivery?.pickedUp).toBe(true);

    const arrived = GameEngine.deserialize({
      ...atOrigin.serialize(),
      tileX: contract.toDoorTx,
      tileY: contract.toDoorTy,
      playerX: contract.toDoorTx + 0.5,
      playerY: contract.toDoorTy + 0.5,
    });
    arrived.step(0.1);
    const snapAfter = arrived.getSnapshot();
    expect(snapAfter.activeDelivery).toBeNull();
    expect(snapAfter.completedDeliveryIds).toContain(contract.id);
    expect(snapAfter.availableDeliveries.some((c) => c.id === contract.id)).toBe(false);
    expect(arrived.acceptDeliveryContract(contract.id)).toBe(false);
    const expectedBonus = contract.fragile ? contract.fragileBonus : 0;
    const weatherBonus =
      snapAfter.weather.kind === 'rain' || snapAfter.weather.kind === 'storm' ? 12 : 0;
    expect(snapAfter.player.needs.money).toBeGreaterThanOrEqual(
      startMoney + contract.payout + expectedBonus + weatherBonus,
    );
    expect(snapAfter.skills.driving.xp).toBeGreaterThan(0);
  });

  it('buys/switches vehicle tiers, installs home upgrades, toggles insurance, and round-trips save v1', () => {
    const engine = new GameEngine({ seed: 'upgrades-test', enableRandomEvents: false });
    engine.devAddMoney(1500);

    expect(engine.buyVehicleTier('utility_pickup')).toBe(true);
    expect(engine.getSnapshot().vehicleTierId).toBe('utility_pickup');
    expect(getVehicleTierDef('utility_pickup').visualKind).toBe('pickup');
    expect(engine.getSnapshot().ownedVehicleTiers).toContain('utility_pickup');

    // Switching back to starter sedan is free
    const moneyBeforeSwitch = engine.getSnapshot().player.needs.money;
    expect(engine.buyVehicleTier('compact_sedan')).toBe(true);
    expect(engine.getSnapshot().player.needs.money).toBe(moneyBeforeSwitch);
    expect(engine.buyVehicleTier('utility_pickup')).toBe(true);

    expect(engine.buyHomeUpgrade('quality_bed')).toBe(true);
    expect(engine.buyHomeUpgrade('solar_panels')).toBe(true);
    expect(engine.buyHomeUpgrade('solar_panels')).toBe(false); // already owned
    expect(engine.toggleCarInsurance()).toBe(true);
    expect(engine.getSnapshot().hasCarInsurance).toBe(true);

    const saved = engine.serialize();
    expect(saved.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    const loaded = GameEngine.deserialize(saved);
    const s = loaded.getSnapshot();
    expect(s.vehicleTierId).toBe('utility_pickup');
    expect(s.homeUpgrades).toEqual(expect.arrayContaining(['quality_bed', 'solar_panels']));
    expect(s.hasCarInsurance).toBe(true);

    // Sanitizers guard against corrupt legacy fields
    expect(sanitizeVehicleTierId('ufo')).toBe('compact_sedan');
    expect(sanitizeOwnedVehicleTiers(['bad', 'sport_coupe'], 'city_hatch')).toEqual(
      expect.arrayContaining(['compact_sedan', 'city_hatch', 'sport_coupe']),
    );
    expect(sanitizeHomeUpgrades(['invalid', 'chef_kitchen'])).toEqual(['chef_kitchen']);
    expect(sanitizeSkills(null).work.level).toBe(1);
    expect(sanitizeActiveDelivery({ bad: true })).toBeNull();
    expect(sanitizeDailyObjectives(null, 'x', 1)).toHaveLength(3);
  });

  it('distinguishes nutritious vs junk food and awards survival XP', () => {
    expect(isNutritiousFood('sandwich')).toBe(true);
    expect(isNutritiousFood('apple')).toBe(true);
    expect(isJunkFood('chips')).toBe(true);
    expect(isJunkFood('cake_slice')).toBe(true);

    const engine = new GameEngine({ seed: 'nutrition-test', enableRandomEvents: false });
    const withFood = GameEngine.deserialize({
      ...engine.serialize(),
      needs: { health: 80, energy: 70, hunger: 50, money: 50 },
      inventoryItems: [
        { itemId: 'sandwich', quantity: 1 },
        { itemId: 'chips', quantity: 1 },
      ],
    });
    expect(withFood.consumeInventoryItem('sandwich')).toBe(true);
    expect(withFood.getSnapshot().player.needs.health).toBeGreaterThan(80);
    expect(withFood.getSnapshot().skills.survival.xp).toBeGreaterThan(0);

    const energyBeforeChips = withFood.getSnapshot().player.needs.energy;
    expect(withFood.consumeInventoryItem('chips')).toBe(true);
    expect(withFood.getSnapshot().player.needs.energy).toBeLessThan(energyBeforeChips);
  });

  it('creates and resolves all 4 new everyday emergent events non-lethally', () => {
    const newIds = [
      'power_outage',
      'urgent_delivery_offer',
      'highway_breakdown',
      'neighbor_emergency',
    ] as const;
    const needs = { health: 90, energy: 70, hunger: 80, money: 30 };

    for (const id of newIds) {
      expect(EVERYDAY_EVENT_IDS).toContain(id);
      const ev = createEverydayEvent(id, needs);
      expect(ev.choices.length).toBeGreaterThanOrEqual(3);
      for (const ch of ev.choices) {
        const res = resolveRandomEventChoice(id, ch.id, needs, 0.25);
        expect(res).not.toBeNull();
        expect(res?.killed).toBe(false);
      }
    }
  });
});
