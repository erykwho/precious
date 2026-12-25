import { describe, expect, it } from 'vitest';
import {
  FOOD_CATALOG,
  GameEngine,
  SHOP_CATALOGS,
  SavedLifeState,
  getFixedWorld,
  tileKey,
} from '../src/index.js';

const EMOJI_RE = /\p{Extended_Pictographic}|[\u2600-\u27BF]|\uFE0F|\u200D/u;

function createAt(tx: number, ty: number, overrides: Partial<SavedLifeState> = {}): GameEngine {
  const base = new GameEngine({ seed: 'epoch16-log-emoji', enableRandomEvents: false });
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

describe('Epoch 16 PR 16A — emoji-free pushLog outputs in live simulation', () => {
  it('emits zero raw Unicode emoji glyphs in buyShopItem, consumeInventoryItem, takeFromFridge, and vending_buy logs while preserving catalog icon fields', () => {
    // Catalog icon fields remain intact
    expect(FOOD_CATALOG.banana.icon.length).toBeGreaterThan(0);
    expect(FOOD_CATALOG.sandwich.icon.length).toBeGreaterThan(0);
    expect(FOOD_CATALOG.cereal_bar.icon.length).toBeGreaterThan(0);

    const fixed = getFixedWorld();
    const probe = new GameEngine({ seed: 'epoch16-log-emoji', enableRandomEvents: false });

    // 1. buyShopItem & consumeInventoryItem inside market_building
    const market = fixed.buildings.find((b) => b.kind === 'market_building')!;
    let marketTile: [number, number] | null = null;
    for (let ty = market.minTy; ty <= market.maxTy && !marketTile; ty += 1) {
      for (let tx = market.minTx; tx <= market.maxTx && !marketTile; tx += 1) {
        if (fixed.rooms[tileKey(tx, ty)] && probe.world.isWalkable(tx, ty)) {
          marketTile = [tx, ty];
        }
      }
    }
    expect(marketTile).not.toBeNull();

    const shopEng = createAt(marketTile![0], marketTile![1], {
      needs: { health: 60, energy: 50, hunger: 50, money: 500 },
      inventoryItems: [],
    });
    const firstItemId = SHOP_CATALOGS.market.items[0]!;
    const firstItem = FOOD_CATALOG[firstItemId];
    expect(shopEng.buyShopItem('market', firstItemId)).toBe(true);
    expect(shopEng.consumeInventoryItem(firstItemId)).toBe(true);

    // 2. takeFromFridge (player_home fridge)
    const homeFridge = fixed.furniture.find(
      (f) => f.buildingId === 'player_home' && f.kind === 'fridge',
    )!;
    let fridgeAdj: [number, number] | null = null;
    for (const [dx, dy] of [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ] as const) {
      const tx = homeFridge.tx + dx;
      const ty = homeFridge.ty + dy;
      if (fixed.rooms[tileKey(tx, ty)] && probe.world.isWalkable(tx, ty)) {
        fridgeAdj = [tx, ty];
        break;
      }
    }
    expect(fridgeAdj).not.toBeNull();
    const fridgeEng = createAt(fridgeAdj![0], fridgeAdj![1], {
      needs: { health: 60, energy: 50, hunger: 50, money: 100 },
      inventoryItems: [],
      fridgeStock: [{ itemId: 'sandwich', quantity: 2 }],
    });
    const fridgeOpt = fridgeEng
      .getSnapshot()
      .nearbyInteractions.find((o) => o.kind === 'fridge_open');
    expect(fridgeOpt).toBeDefined();
    expect(fridgeEng.executeWorldInteraction(fridgeOpt!.id)).toBe(true);
    expect(fridgeEng.takeFromFridge('sandwich')).toBe(true);
    expect(fridgeEng.consumeInventoryItem('sandwich')).toBe(true);

    // 3. vending_buy
    const vm = fixed.streetProps.find((p) => p.kind === 'vending_machine')!;
    let vmAdj: [number, number] | null = null;
    for (const [dx, dy] of [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ] as const) {
      if (probe.world.isWalkable(vm.tx + dx, vm.ty + dy)) {
        vmAdj = [vm.tx + dx, vm.ty + dy];
        break;
      }
    }
    expect(vmAdj).not.toBeNull();
    const vmEng = createAt(vmAdj![0], vmAdj![1], {
      needs: { health: 90, energy: 90, hunger: 90, money: 100 },
      inventoryItems: [],
    });
    const vmOpt = vmEng.getSnapshot().nearbyInteractions.find((o) => o.kind === 'vending_buy');
    expect(vmOpt).toBeDefined();
    expect(vmEng.executeWorldInteraction(vmOpt!.id)).toBe(true);

    const allLogs = [
      ...shopEng.getSnapshot().logs,
      ...fridgeEng.getSnapshot().logs,
      ...vmEng.getSnapshot().logs,
    ].map((l) => l.message);
    expect(allLogs.some((l) => l.includes(`Comprou ${firstItem.name}`))).toBe(true);
    expect(allLogs.some((l) => l.includes(firstItem.name) && /Comeu|Tomou/.test(l))).toBe(true);
    expect(allLogs.some((l) => l.includes(`Pegou ${FOOD_CATALOG.sandwich.name} da geladeira`))).toBe(true);
    expect(allLogs.some((l) => l.includes('máquina de vendas'))).toBe(true);

    const offendingLogs = allLogs.filter((l) => EMOJI_RE.test(l));
    expect(offendingLogs).toEqual([]);
  });
});
