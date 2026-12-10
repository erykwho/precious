import { describe, expect, it } from 'vitest';
import {
  FOOD_CATALOG,
  FOOD_ITEM_LIST,
  GameEngine,
  INVENTORY_MAX_ITEMS,
} from '../src/index.js';

describe('INV-BIZ-07: Portable inventory (money & realistic foods)', () => {
  it('exposes realistic portable food options including banana, cereal bar, chips, and sandwich', () => {
    const ids = new Set(FOOD_ITEM_LIST.map((f) => f.id));
    expect(ids.has('banana')).toBe(true);
    expect(ids.has('cereal_bar')).toBe(true);
    expect(ids.has('chips')).toBe(true);
    expect(ids.has('sandwich')).toBe(true);
  });

  it('buys food at the market into inventory, respects money and capacity limits, and consumes to restore hunger', () => {
    const engine = new GameEngine({ seed: 'inv-market', enableRandomEvents: false });
    const saved = engine.serialize();
    saved.tileX = 18;
    saved.tileY = 8; // front door of starter market building (x=16..19, y=4..7)
    saved.needs.hunger = 30;
    saved.needs.money = 100;
    const shopper = GameEngine.deserialize(saved, { enableRandomEvents: false });

    // Open market
    expect(shopper.setTargetTile(17, 5)).toBe(true);
    expect(shopper.getSnapshot().activeMenu?.kind).toBe('market');

    // Buy chips & banana
    expect(shopper.buyFoodItem('chips')).toBe(true);
    expect(shopper.buyFoodItem('banana')).toBe(true);

    const afterBuy = shopper.getSnapshot();
    expect(afterBuy.inventory.money).toBe(100 - FOOD_CATALOG.chips.price - FOOD_CATALOG.banana.price);
    expect(afterBuy.inventory.items.find((i) => i.itemId === 'chips')?.quantity).toBe(1);
    expect(afterBuy.inventory.items.find((i) => i.itemId === 'banana')?.quantity).toBe(1);

    // Fill inventory up to INVENTORY_MAX_ITEMS and verify overflow is blocked
    while (shopper.getSnapshot().inventory.totalItems < INVENTORY_MAX_ITEMS) {
      expect(shopper.buyFoodItem('banana')).toBe(true);
    }
    expect(shopper.buyFoodItem('banana')).toBe(false);

    // Consume chips -> restores hunger and frees 1 slot
    const hungerBefore = shopper.getNeeds().hunger;
    expect(shopper.consumeInventoryItem('chips')).toBe(true);
    expect(shopper.getNeeds().hunger).toBeCloseTo(hungerBefore + FOOD_CATALOG.chips.hungerRestore, 2);
    expect(shopper.getSnapshot().inventory.totalItems).toBe(INVENTORY_MAX_ITEMS - 1);
  });

  it('persists inventory items and fridge stock across serialize/deserialize', () => {
    const engine = new GameEngine({ seed: 'inv-persist', enableRandomEvents: false });
    const saved = engine.serialize();
    saved.tileX = 7;
    saved.tileY = 4; // adjacent to fridge (8, 4)
    const home = GameEngine.deserialize(saved, { enableRandomEvents: false });

    home.setTargetTile(8, 4);
    expect(home.takeFromFridge('banana')).toBe(true);

    const roundTripped = GameEngine.deserialize(home.serialize(), { enableRandomEvents: false });
    expect(roundTripped.getSnapshot().inventory.items.find((i) => i.itemId === 'banana')?.quantity).toBe(1);
    expect(roundTripped.getSnapshot().fridgeStock.find((i) => i.itemId === 'banana')?.quantity).toBe(2);
  });
});
