import { describe, expect, it } from 'vitest';
import { GameEngine, getFixedWorld } from '../src/index.js';

describe('Minimap snapshot', () => {
  it('exposes player position along with home and work markers', () => {
    const engine = new GameEngine({ seed: 'minimap-seed' });
    const snap = engine.getSnapshot();
    const fixedWorkPoi = getFixedWorld().pois.find((p) => p.kind === 'work');
    expect(fixedWorkPoi).toBeDefined();

    expect(snap.minimap.playerX).toBe(snap.player.x);
    expect(snap.minimap.playerY).toBe(snap.player.y);
    expect(snap.minimap.markers).toHaveLength(2);

    const home = snap.minimap.markers.find((m) => m.kind === 'home');
    const work = snap.minimap.markers.find((m) => m.kind === 'work');

    expect(home).toBeDefined();
    expect(home!.tx).toBe(6);
    expect(home!.ty).toBe(6);

    expect(work).toBeDefined();
    expect(work!.tx).toBe(fixedWorkPoi!.tx);
    expect(work!.ty).toBe(fixedWorkPoi!.ty);
  });

  it('tracks updated player position as the player walks', () => {
    const engine = new GameEngine({ seed: 'minimap-move-seed' });
    const start = engine.getSnapshot();

    const ok = engine.setTargetTile(start.player.tileX + 2, start.player.tileY);
    expect(ok).toBe(true);

    for (let i = 0; i < 20; i += 1) {
      engine.step(0.1);
    }

    const after = engine.getSnapshot();
    expect(after.minimap.playerX).toBe(after.player.x);
    expect(after.minimap.playerY).toBe(after.player.y);
    expect(after.minimap.playerX).toBeGreaterThan(start.minimap.playerX);
  });
});
