import { describe, expect, it } from 'vitest';
import { GameEngine, generateChunk } from '../src/index.js';

describe('Neighbor houses (procedural catalog, locked doors, and player_home uniqueness)', () => {
  it('generates varied neighbor houses across chunks while keeping player_home strictly unique', () => {
    let playerHomes = 0;
    let neighborHouses = 0;
    const palettesSeen = new Set<string>();
    const sizesSeen = new Set<string>();

    for (let cy = -2; cy <= 2; cy += 1) {
      for (let cx = -2; cx <= 2; cx += 1) {
        const chunk = generateChunk('neighborhood-variety', cx, cy);
        for (const b of chunk.buildings) {
          if (b.kind === 'player_home') {
            playerHomes += 1;
          } else if (b.kind === 'neighbor_house') {
            neighborHouses += 1;
            palettesSeen.add(b.palette);
            sizesSeen.add(`${b.maxTx - b.minTx + 1}x${b.maxTy - b.minTy + 1}`);
          }
        }
      }
    }

    expect(playerHomes).toBe(1);
    expect(neighborHouses).toBeGreaterThan(10);
    expect(palettesSeen.size).toBeGreaterThanOrEqual(2);
    expect(sizesSeen.size).toBeGreaterThanOrEqual(2);
  });

  it('blocks entry into locked neighbor houses and logs a locked-door message when tapped', () => {
    const engine = new GameEngine({ seed: 'locked-neighbor', enableRandomEvents: false });

    // Starter chunk (0, 0) has a neighbor house at x=10..14, y=10..13 with locked door at (12, 14)
    const neighbor = engine.world.getBuildingAt(12, 12);
    expect(neighbor).not.toBeNull();
    expect(neighbor?.kind).toBe('neighbor_house');

    // Direct step through locked front door (12, 14) -> (12, 13) must be blocked
    expect(engine.world.getEdgeBetween(12, 14, 12, 13)).toBe('door_locked');
    expect(engine.world.canStepBetween(12, 14, 12, 13)).toBe(false);

    // Tapping inside neighbor house routes player to doorTile (12, 14) and logs locked message
    engine.setTargetTile(12, 12);
    for (let i = 0; i < 80; i += 1) {
      engine.step(0.2);
    }

    const snap = engine.getSnapshot();
    expect(snap.player.tileX).toBe(neighbor?.doorTile.tx);
    expect(snap.player.tileY).toBe(neighbor?.doorTile.ty);
    expect(snap.visibility.currentBuildingId).toBeNull();
    expect(snap.logs.some((l) => l.message.includes('trancada'))).toBe(true);
  });
});
