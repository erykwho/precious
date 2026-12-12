import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  WEEKLY_LIVING_COST,
  evaluateWeeklyLivingCost,
  stepWeatherExposure,
} from '../src/index.js';

describe('INV-BIZ-02 & INV-BIZ-11: Weather Exposure & Weekly Living Costs', () => {
  it('accumulates wetness in outdoor rain/storm, triggers cold at >= 80, dries indoors, and cures with vitamins', () => {
    let state = { wetness: 0, hasCold: false, coldMinutesRemaining: 0 };

    // 120 game minutes outdoors in storm -> drenched & catches cold
    const stormRes = stepWeatherExposure(state, 'storm', 1.0, false, false, 120);
    expect(stormRes.wetness).toBeGreaterThanOrEqual(80);
    expect(stormRes.hasCold).toBe(true);
    expect(stormRes.justCaughtCold).toBe(true);
    expect(stormRes.extraEnergyDrainPerHour).toBeGreaterThan(0);

    // Sheltered indoors dries wetness and accelerates cold recovery
    state = {
      wetness: stormRes.wetness,
      hasCold: stormRes.hasCold,
      coldMinutesRemaining: stormRes.coldMinutesRemaining,
    };
    const dryRes = stepWeatherExposure(state, 'storm', 1.0, true, true, 120);
    expect(dryRes.wetness).toBe(0);
    expect(dryRes.coldMinutesRemaining).toBeLessThan(stormRes.coldMinutesRemaining);

    // Vitamins cure cold in GameEngine
    const engine = new GameEngine({ seed: 'cold-vitamin-test', enableRandomEvents: false });
    const saved = engine.serialize();
    saved.hasCold = true;
    saved.coldMinutesRemaining = 400;
    saved.inventoryItems = [{ itemId: 'vitamins', quantity: 1 }];
    const sick = GameEngine.deserialize(saved, { enableRandomEvents: false });
    expect(sick.getSnapshot().player.hasCold).toBe(true);

    expect(sick.consumeInventoryItem('vitamins')).toBe(true);
    expect(sick.getSnapshot().player.hasCold).toBe(false);
  });

  it('charges weekly household living costs every 7 days without soft-locking when funds are low', () => {
    expect(evaluateWeeklyLivingCost(6, 0, 100).due).toBe(false);

    const paid = evaluateWeeklyLivingCost(7, 0, 100);
    expect(paid.due).toBe(true);
    expect(paid.amountCharged).toBe(WEEKLY_LIVING_COST);
    expect(paid.powerCut).toBe(false);

    // Same week does not double-charge
    expect(evaluateWeeklyLivingCost(10, 7, 100).due).toBe(false);

    // Low funds: charges only available cash and triggers powerCut (no negative money!)
    const shortfall = evaluateWeeklyLivingCost(14, 7, 12);
    expect(shortfall.due).toBe(true);
    expect(shortfall.amountCharged).toBe(12);
    expect(shortfall.unpaidShortfall).toBe(WEEKLY_LIVING_COST - 12);
    expect(shortfall.powerCut).toBe(true);
  });
});
