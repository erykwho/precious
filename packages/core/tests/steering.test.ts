import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/index.js';

describe('Hold-and-drag steering (steerTowardTile)', () => {
  it('routes the player to a walkable tile without opening POI or furniture menus', () => {
    const engine = new GameEngine({ seed: 'steer-seed' });
    const initial = engine.getSnapshot();

    // Steer 3 tiles east along the walkable sidewalk outside the house
    const moved = engine.steerTowardTile(initial.player.tileX + 3, initial.player.tileY);
    expect(moved).toBe(true);

    const after = engine.getSnapshot();
    expect(after.player.path.length).toBeGreaterThan(0);
    expect(after.activeMenu).toBeNull();
    expect(after.player.pendingPoiId).toBeNull();
    expect(after.player.pendingFurnitureId).toBeNull();
  });

  it('falls back to a walkable tile along the ray when steering over a non-walkable building', () => {
    const engine = new GameEngine({ seed: 'steer-fallback-seed' });
    const chunk = engine.getVisibleChunks(0)[0]!;
    const marketPoi = chunk.pois.find((p) => p.kind === 'market');
    expect(marketPoi).toBeDefined();

    // Market POI tile is 'building' (not walkable). Steering toward it should walk toward it without opening market.
    const moved = engine.steerTowardTile(marketPoi!.tx, marketPoi!.ty);
    expect(moved).toBe(true);

    const snap = engine.getSnapshot();
    expect(snap.player.path.length).toBeGreaterThan(0);
    expect(snap.player.pendingPoiId).toBeNull();
    expect(snap.activeMenu).toBeNull();
  });

  it('does not move when player is dead', () => {
    const engine = new GameEngine({ seed: 'steer-dead-seed' });
    const saved = engine.serialize();
    saved.status = 'dead';
    saved.needs.health = 0;
    const deadEngine = GameEngine.deserialize(saved);

    const moved = deadEngine.steerTowardTile(saved.tileX + 2, saved.tileY);
    expect(moved).toBe(false);
    expect(deadEngine.getSnapshot().player.path.length).toBe(0);
  });
});
