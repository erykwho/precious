import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/index.js';

describe('Free continuous sub-tile navigation', () => {
  it('walks in a direct straight line to exact fractional coordinates without snapping to tile center', () => {
    const engine = new GameEngine({ seed: 'free-nav-seed', enableRandomEvents: false });

    // Player starts at (6, 9) on sidewalk. Click exact sub-tile point (8.35, 10.25) diagonally ahead.
    const accepted = engine.setTargetTile(8.35, 10.25);
    expect(accepted).toBe(true);

    // Direct line of sight -> single straight waypoint to exact clicked spot!
    const path = engine.getSnapshot().player.path;
    expect(path).toHaveLength(1);
    expect(path[0]!.tx).toBeCloseTo(8.35, 4);
    expect(path[0]!.ty).toBeCloseTo(10.25, 4);

    for (let i = 0; i < 40; i += 1) {
      engine.step(0.1);
    }

    const arrived = engine.getSnapshot().player;
    expect(arrived.x).toBeCloseTo(8.35, 2);
    expect(arrived.y).toBeCloseTo(10.25, 2);
  });

  it('allows micro-movement within the same tile to the exact tapped sub-tile position', () => {
    const engine = new GameEngine({ seed: 'micro-nav-seed', enableRandomEvents: false });

    // Click slightly inside the same tile (6.32, 9.28)
    expect(engine.setTargetTile(6.32, 9.28)).toBe(true);
    for (let i = 0; i < 20; i += 1) {
      engine.step(0.1);
    }

    const arrived = engine.getSnapshot().player;
    expect(arrived.x).toBeCloseTo(6.32, 2);
    expect(arrived.y).toBeCloseTo(9.28, 2);
  });

  it('smoothly navigates around solid walls and still lands on exact sub-tile destination', () => {
    const engine = new GameEngine({ seed: 'smooth-wall-seed', enableRandomEvents: false });

    // Enter living room at fractional coordinate (5.75, 7.25) — must route through front door (6, 8)
    expect(engine.setTargetTile(5.75, 7.25)).toBe(true);
    for (let i = 0; i < 40; i += 1) {
      engine.step(0.1);
    }

    const arrived = engine.getSnapshot().player;
    expect(arrived.x).toBeCloseTo(5.75, 2);
    expect(arrived.y).toBeCloseTo(7.25, 2);
  });
});
