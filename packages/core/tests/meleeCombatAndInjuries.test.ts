import { describe, expect, it } from 'vitest';
import {
  FOOD_CATALOG,
  GameEngine,
  computeBleedingDrainPerMinute,
  computeLimpFactor,
  createInjury,
  isWeaponItem,
  stepInjuries,
  treatInjuriesWithMedicalItem,
} from '../src/index.js';

describe('INV-BIZ-17: Melee Weapons, Bodily Injuries & NPC Combat Reactions', () => {
  it('defines 4 melee weapons with weaponStats and identifies them via isWeaponItem', () => {
    const weaponIds = ['pocket_knife', 'kitchen_knife', 'iron_pipe', 'baseball_bat'] as const;
    for (const id of weaponIds) {
      expect(isWeaponItem(id)).toBe(true);
      const def = FOOD_CATALOG[id];
      expect(def.category).toBe('weapon');
      expect(def.weaponStats?.damage).toBeGreaterThan(10);
      expect(def.weaponStats?.range).toBeGreaterThan(1.0);
    }
    expect(isWeaponItem('banana')).toBe(false);
    expect(isWeaponItem('bandage')).toBe(false);
  });

  it('computes limp factor, bleeding drain, natural healing, and medical item treatment', () => {
    const bleed = createInjury('inj-1', 'bleeding', 2);
    const sprain = createInjury('inj-2', 'sprain', 2);

    expect(computeBleedingDrainPerMinute([bleed])).toBeGreaterThan(0);
    expect(computeLimpFactor([bleed, sprain])).toBeGreaterThan(0.25);

    const bandaged = treatInjuriesWithMedicalItem([bleed, sprain], 'bandage');
    expect(bandaged.treatedCount).toBe(1);
    expect(bandaged.injuries[0]?.treated).toBe(true);
    expect(computeBleedingDrainPerMinute(bandaged.injuries)).toBe(0);

    const kitted = treatInjuriesWithMedicalItem([bleed, sprain], 'first_aid_kit');
    expect(kitted.injuries.every((i) => i.treated)).toBe(true);

    const healed = stepInjuries([createInjury('inj-3', 'bruise', 1)], 400, true);
    expect(healed.length).toBe(0);
  });

  it('equips a melee weapon, injures a nearby NPC, records assault memory, and persists across save/load', () => {
    const engine = new GameEngine({ seed: 'melee-combat-test', enableRandomEvents: false });
    engine.devAddMoney(100);

    // Give weapon via buyShopItem in market or deserialize with weapon
    const saved = engine.serialize();
    saved.inventoryItems = [
      ...(saved.inventoryItems ?? []),
      { itemId: 'baseball_bat', quantity: 1 },
      { itemId: 'bandage', quantity: 1 },
    ];
    const armed = GameEngine.deserialize(saved);

    expect(armed.consumeInventoryItem('baseball_bat')).toBe(true);
    expect(armed.getSnapshot().player.equippedWeaponId).toBe('baseball_bat');

    // Step briefly so NPCs spawn and pick a nearby conscious NPC
    for (let i = 0; i < 6; i += 1) {
      armed.step(0.1);
    }
    const npcs = armed.getSnapshot().npcs;
    expect(npcs.length).toBeGreaterThan(0);
    const target = npcs[0]!;

    // Position player right next to the target NPC
    const nearSaved = armed.serialize();
    nearSaved.playerX = target.x - 0.8;
    nearSaved.playerY = target.y;
    nearSaved.tileX = Math.round(target.x - 0.8);
    nearSaved.tileY = Math.round(target.y);
    const combatEngine = GameEngine.deserialize(nearSaved);
    for (let i = 0; i < 3; i += 1) {
      combatEngine.step(0.05);
    }

    const nearbyNpc = combatEngine.getSnapshot().npcs.find((n) => Math.hypot(n.x - combatEngine.getSnapshot().player.x, n.y - combatEngine.getSnapshot().player.y) < 2.5);
    expect(nearbyNpc).toBeDefined();

    // Contextual melee_attack option should appear
    const attackOpt = combatEngine
      .getSnapshot()
      .nearbyInteractions.find((o) => o.kind === 'melee_attack');
    expect(attackOpt).toBeDefined();

    const hit = combatEngine.attackNearestNpc(nearbyNpc!.id);
    expect(hit).toBe(true);

    const afterHitSnap = combatEngine.getSnapshot();
    const updatedTarget = afterHitSnap.npcs.find((n) => n.id === nearbyNpc!.id);
    expect(updatedTarget).toBeDefined();
    expect(updatedTarget!.health).toBeLessThan(100);
    expect(['fighting', 'fleeing', 'incapacitated']).toContain(updatedTarget!.combatState);

    // Assault memory must be recorded with negative affinity
    const rel = afterHitSnap.relationships.find((r) => r.personaId === nearbyNpc!.personaId);
    expect(rel).toBeDefined();
    expect(rel!.affinity).toBeLessThan(0);
    expect(rel!.memories.some((m) => m.kind === 'assaulted')).toBe(true);

    // Save/load preserves equippedWeaponId
    const reloaded = GameEngine.deserialize(combatEngine.serialize());
    expect(reloaded.getSnapshot().player.equippedWeaponId).toBe('baseball_bat');
  });
});
