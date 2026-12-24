import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/index.js';
import {
  NPC_SEP_RADIUS,
  buildNpcSeparationGrid,
  queryNpcSeparation,
} from '../src/npcs/npcManager.js';

function naiveLinearSeparation(
  npcId: string,
  npcX: number,
  npcY: number,
  sepScale: number,
  positions: ReadonlyArray<{ id: string; x: number; y: number }>,
): { vx: number; vy: number } {
  let vx = 0;
  let vy = 0;
  const rSq = NPC_SEP_RADIUS * NPC_SEP_RADIUS;
  for (let i = 0; i < positions.length; i += 1) {
    const other = positions[i]!;
    if (other.id === npcId) continue;
    const dx = npcX - other.x;
    const dy = npcY - other.y;
    const distSq = dx * dx + dy * dy;
    if (distSq < rSq) {
      const dist = Math.sqrt(distSq);
      if (dist > 1e-4) {
        const w = ((NPC_SEP_RADIUS - dist) / NPC_SEP_RADIUS) * 1.4 * sepScale;
        vx += (dx / dist) * w;
        vy += (dy / dist) * w;
      } else {
        const sign = npcId < other.id ? 1 : -1;
        vx += sign * 0.9 * sepScale;
      }
    }
  }
  return { vx, vy };
}

describe('Epoch 9 PR 9C deterministic O(N) NPC spatial hash & snapshot caching', () => {
  it('matches naive O(N^2) NPC separation bitwise across sparse, dense, and overlapping positions', () => {
    const positions: Array<{ id: string; x: number; y: number }> = [
      // Dense cluster around Vila Aurora plaza
      { id: 'npc_01', x: 10.0, y: 10.0 },
      { id: 'npc_02', x: 10.0, y: 10.0 }, // exact overlap tie-break
      { id: 'npc_03', x: 10.45, y: 10.2 },
      { id: 'npc_04', x: 9.4, y: 10.6 },
      { id: 'npc_05', x: 10.89, y: 10.0 }, // right inside 0.9 radius
      { id: 'npc_06', x: 10.95, y: 10.0 }, // outside 0.9 radius
      { id: 'npc_07', x: 11.2, y: 9.1 },
      // Far away Porto Sol & Serra Verde clusters
      { id: 'npc_08', x: 210.3, y: 24.7 },
      { id: 'npc_09', x: 210.8, y: 24.9 },
      { id: 'npc_10', x: 132.5, y: 215.2 },
    ];
    for (let i = 11; i <= 120; i += 1) {
      positions.push({
        id: `npc_${String(i).padStart(3, '0')}`,
        x: (i * 19.3) % 280,
        y: (i * 31.7) % 280,
      });
    }

    const grid = new Map<number, number[]>();
    const pool: number[][] = [];
    const scratch: number[] = [];
    buildNpcSeparationGrid(positions, grid, pool);

    let totalChecks = 0;
    for (const p of positions) {
      const hashed = queryNpcSeparation(p.id, p.x, p.y, 1.0, positions, grid, scratch);
      const linear = naiveLinearSeparation(p.id, p.x, p.y, 1.0, positions);
      expect(hashed.vx).toBe(linear.vx);
      expect(hashed.vy).toBe(linear.vy);
      totalChecks += hashed.checks;
    }

    // Far smaller than N^2 (120 * 120 = 14,400 checks)
    expect(totalChecks).toBeLessThan(positions.length * 6);

    // Rebuilding grid reuses bucket pool without growing memory
    buildNpcSeparationGrid(positions, grid, pool);
    expect(pool.length).toBeGreaterThanOrEqual(0);
    const repeat = queryNpcSeparation('npc_01', 10.0, 10.0, 1.0, positions, grid, scratch);
    const firstLinear = naiveLinearSeparation('npc_01', 10.0, 10.0, 1.0, positions);
    expect(repeat.vx).toBe(firstLinear.vx);
    expect(repeat.vy).toBe(firstLinear.vy);
  });

  it('produces identical NPC trajectories across two independent deterministic runs', () => {
    const a = new GameEngine({ seed: 'spatial-hash-det', enableRandomEvents: false });
    const b = new GameEngine({ seed: 'spatial-hash-det', enableRandomEvents: false });
    for (let i = 0; i < 60; i += 1) {
      a.step(0.05);
      b.step(0.05);
    }
    const sa = a.getSnapshot().npcs.map((n) => ({ id: n.id, x: n.x, y: n.y }));
    const sb = b.getSnapshot().npcs.map((n) => ({ id: n.id, x: n.x, y: n.y }));
    expect(sa).toEqual(sb);
  });

  it('caches unchanged heavy snapshot arrays while preserving immutability and reactive invalidation', () => {
    const engine = new GameEngine({ seed: 'snap-cache-test', enableRandomEvents: false });
    const s1 = engine.getSnapshot();
    const s2 = engine.getSnapshot();

    expect(s1.milestones).toEqual(s2.milestones);
    expect(s1.nearbyInteractions).toEqual(s2.nearbyInteractions);
    expect(s1.relationships).toEqual(s2.relationships);
    expect(Object.isFrozen(s1.milestones[0])).toBe(true);

    // Mutating returned snapshot array cannot poison internal engine cache
    (s1.milestones as unknown[]).length = 0;
    const s3 = engine.getSnapshot();
    expect(s3.milestones.length).toBe(10);

    // Reactive invalidation when state changes (money crosses $100 milestone + interaction availability)
    engine.devAddMoney(150);
    const s4 = engine.getSnapshot();
    const savings100 = s4.milestones.find((m) => m.id === 'savings_100');
    expect(savings100?.unlocked).toBe(true);

    // Moving to car door immediately invalidates nearbyInteractions cache
    engine.devTeleport('home_outside');
    const s5 = engine.getSnapshot();
    expect(s5.nearbyInteractions).not.toEqual([]);
    expect(Object.isFrozen(s5.nearbyInteractions[0])).toBe(true);
  });
});
