import { describe, expect, it } from 'vitest';
import { GameEngine, PLAYER_HOME_ID } from '../src/index.js';

describe('INV-BIZ-06: Real-sized multi-room house & Project Zomboid visibility', () => {
  it('blocks direct wall traversal and routes through the front door, auto-opening it', () => {
    const engine = new GameEngine({ seed: 'house-enter', enableRandomEvents: false });

    // Player starts outside at (4, 7) facing north toward front door
    expect(engine.getSnapshot().visibility.currentBuildingId).toBeNull();
    expect(engine.world.getEdgeBetween(4, 7, 4, 6)).toBe('door_closed');

    // Direct step through solid exterior wall at (2, 7) -> (2, 6) must be blocked
    expect(engine.world.canStepBetween(2, 7, 2, 6)).toBe(false);

    // Target living room tile (4, 5) — should route through front door (4, 6)
    expect(engine.setTargetTile(4, 5)).toBe(true);
    for (let i = 0; i < 30; i += 1) {
      engine.step(0.1);
    }

    const snap = engine.getSnapshot();
    expect(snap.player.tileX).toBe(4);
    expect(snap.player.tileY).toBe(5);
    expect(snap.visibility.currentBuildingId).toBe(PLAYER_HOME_ID);
    expect(engine.world.getEdgeBetween(4, 7, 4, 6)).toBe('door_open');
  });

  it('blocks vision behind closed doors and walls, revealing rooms when entering', () => {
    const engine = new GameEngine({ seed: 'house-vision', enableRandomEvents: false });

    // Enter living room (4, 5) facing north
    engine.setTargetTile(4, 5);
    for (let i = 0; i < 30; i += 1) {
      engine.step(0.1);
    }

    // Bedroom door (3, 4 north edge) is closed -> bedroom interior (2, 2) must NOT be visible
    let snap = engine.getSnapshot();
    expect(snap.visibility.visibleTiles).not.toContain('2,2');
    // Kitchen has open archway -> kitchen (5, 3) IS visible when looking north-east
    expect(snap.visibility.visibleTiles).toContain('5,3');

    // Walk into bedroom (3, 3) — auto-opens bedroom door and reveals bedroom
    expect(engine.setTargetTile(3, 3)).toBe(true);
    for (let i = 0; i < 40; i += 1) {
      engine.step(0.1);
    }

    snap = engine.getSnapshot();
    expect(snap.player.tileX).toBe(3);
    expect(snap.player.tileY).toBe(3);
    expect(snap.visibility.visibleTiles).toContain('2,2');
    expect(snap.visibility.exploredTiles).toContain('2,2');

    // Turn away facing south-east -> bedroom corner (2, 2) remains in exploredTiles memory
    engine.setFacing(1, 1);
    const turned = engine.getSnapshot();
    expect(turned.visibility.exploredTiles).toContain('2,2');
  });

  it('supports directional vision cone (sees ahead, hides far tiles behind)', () => {
    const engine = new GameEngine({ seed: 'cone-test', enableRandomEvents: false });

    // Stand in living room (4, 5) facing east (+1, 0)
    engine.setTargetTile(4, 5);
    for (let i = 0; i < 30; i += 1) {
      engine.step(0.1);
    }

    engine.setFacing(1, 0); // Looking east
    const eastSnap = engine.getSnapshot();
    expect(eastSnap.visibility.visibleTiles).toContain('6,5'); // 2 tiles ahead (east)
    expect(eastSnap.visibility.visibleTiles).not.toContain('2,5'); // 2 tiles behind (west, beyond near aura 1.65)

    engine.setFacing(-1, 0); // Turn around looking west
    const westSnap = engine.getSnapshot();
    expect(westSnap.visibility.visibleTiles).toContain('2,5'); // Now visible ahead
    expect(westSnap.visibility.visibleTiles).not.toContain('6,5'); // Now behind
  });

  it('allows taking food from the kitchen fridge for free and eating it from inventory', () => {
    const engine = new GameEngine({ seed: 'fridge-test', enableRandomEvents: false });
    const saved = engine.serialize();
    saved.needs.hunger = 40;
    saved.tileX = 5;
    saved.tileY = 2; // adjacent to fridge (6, 2)
    const hungry = GameEngine.deserialize(saved, { enableRandomEvents: false });

    const moneyBefore = hungry.getNeeds().money;
    expect(hungry.setTargetTile(6, 2)).toBe(true);
    expect(hungry.getSnapshot().activeMenu?.kind).toBe('fridge');
    expect(hungry.takeFromFridge('sandwich')).toBe(true);
    expect(hungry.consumeInventoryItem('sandwich')).toBe(true);

    expect(hungry.getNeeds().hunger).toBeGreaterThan(75);
    expect(hungry.getNeeds().money).toBe(moneyBefore);
  });
});
