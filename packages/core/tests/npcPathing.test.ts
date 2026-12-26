import { describe, expect, it } from 'vitest';
import {
  NPC_STEP_COST_GRASS,
  NPC_STEP_COST_PREFERRED,
  NPC_STEP_COST_ROAD,
  WorldMap,
  findPath,
  getNpcStepCost,
  hasClearWalkableLine,
  smoothPath,
} from '../src/index.js';
import { numericCoordKey } from '../src/pathfinding/minHeap.js';

describe('Weighted sidewalk-first NPC A* pathfinding (PR 11A)', () => {
  it('prefers a longer sidewalk loop over cutting straight across penalized asphalt', () => {
    // Rows y=0 (sidewalk), y=1..2 (asphalt road), y=3 (sidewalk)
    // Crosswalk only at x=0 and x=6; middle asphalt x=1..5 is penalized (6.5)
    const isWalkable = (tx: number, ty: number) => tx >= 0 && tx <= 6 && ty >= 0 && ty <= 3;
    const canStep = (_fx: number, _fy: number, tx: number, ty: number) => isWalkable(tx, ty);
    const isRoad = (tx: number, ty: number) => ty >= 1 && ty <= 2 && tx >= 1 && tx <= 5;
    const stepCost = (_fx: number, _fy: number, tx: number, ty: number) =>
      isRoad(tx, ty) ? NPC_STEP_COST_ROAD : NPC_STEP_COST_PREFERRED;

    // From (1, 0) sidewalk to (1, 3) sidewalk across the street:
    // Direct across asphalt: 3 steps = 6.5 + 6.5 + 1.0 = 14.0
    // Via crosswalk at x=0: (0,0) -> (0,1) -> (0,2) -> (0,3) -> (1,3) = 5 steps = 5.0
    const weighted = findPath(canStep, { tx: 1, ty: 0 }, { tx: 1, ty: 3 }, 200, stepCost);
    expect(weighted.length).toBeGreaterThan(0);
    expect(weighted[weighted.length - 1]).toEqual({ tx: 1, ty: 3 });
    expect(weighted.some((p) => isRoad(p.tx, p.ty))).toBe(false);
    expect(weighted.some((p) => p.tx === 0 && p.ty === 1)).toBe(true);

    // Clamping stepCost <= 0 or NaN keeps heuristic admissible and returns valid path
    const clamped = findPath(canStep, { tx: 1, ty: 0 }, { tx: 4, ty: 0 }, 100, (_fx, _fy, tx) =>
      tx === 2 ? -5 : Number.NaN,
    );
    expect(clamped).toEqual([
      { tx: 2, ty: 0 },
      { tx: 3, ty: 0 },
      { tx: 4, ty: 0 },
    ]);
  });

  it('prevents smoothPath and hasClearWalkableLine from string-pulling diagonally across asphalt', () => {
    const isWalkable = (tx: number, ty: number) => tx >= 0 && tx <= 4 && ty >= 0 && ty <= 4;
    const canStep = (_fx: number, _fy: number, tx: number, ty: number) => isWalkable(tx, ty);
    const isRoad = (tx: number, ty: number) => tx >= 1 && ty >= 1;
    const isSmoothable = (tx: number, ty: number) => !isRoad(tx, ty);

    // L-shaped sidewalk along x=0 and y=0 around asphalt quadrant (1..4, 1..4)
    const rawPath = [
      { tx: 1, ty: 0 },
      { tx: 2, ty: 0 },
      { tx: 3, ty: 0 },
      { tx: 3, ty: 1 },
    ];

    // Without isSmoothableTile, diagonal line cuts through asphalt (1,1)
    expect(hasClearWalkableLine(canStep, isWalkable, 0, 0, 3, 1)).toBe(true);
    // With isSmoothableTile, diagonal line across penalized road is rejected
    expect(hasClearWalkableLine(canStep, isWalkable, 0, 0, 3, 1, isSmoothable)).toBe(false);

    const smoothed = smoothPath(canStep, isWalkable, 0, 0, rawPath, { tx: 3, ty: 1 }, isSmoothable);
    expect(smoothed).toEqual([
      { tx: 3, ty: 0 },
      { tx: 3, ty: 1 },
    ]);

    // Straight stretch purely on smoothable sidewalk still collapses cleanly
    const straight = smoothPath(
      canStep,
      isWalkable,
      0,
      0,
      [
        { tx: 1, ty: 0 },
        { tx: 2, ty: 0 },
        { tx: 3, ty: 0 },
      ],
      { tx: 3, ty: 0 },
      isSmoothable,
    );
    expect(straight).toEqual([{ tx: 3, ty: 0 }]);
  });

  it('scores real WorldMap sidewalks, interiors, parks, zebra crosswalks, grass, and road lanes accurately', () => {
    const world = new WorldMap('qa-npc-pathing');
    const fixed = world.getFixedWorldData();
    const crosswalkKeys = new Set<number>();
    let sampleCrosswalk: { tx: number; ty: number } | null = null;
    for (const d of fixed.decals) {
      if (d.kind === 'zebra_crosswalk') {
        crosswalkKeys.add(numericCoordKey(d.tx, d.ty));
        const tile = world.getTile(d.tx, d.ty);
        if (!sampleCrosswalk && (tile === 'road' || tile === 'bridge')) {
          sampleCrosswalk = { tx: d.tx, ty: d.ty };
        }
      }
    }

    // Player spawn sidewalk (6, 9) and interior floor (6, 6)
    expect(getNpcStepCost(world, 6, 9, 6, 9, crosswalkKeys)).toBe(NPC_STEP_COST_PREFERRED);
    expect(getNpcStepCost(world, 6, 6, 6, 6, crosswalkKeys)).toBe(NPC_STEP_COST_PREFERRED);

    // Crosswalk road tile is preferred (1.0)
    expect(sampleCrosswalk).not.toBeNull();
    expect(
      getNpcStepCost(world, sampleCrosswalk!.tx, sampleCrosswalk!.ty, sampleCrosswalk!.tx, sampleCrosswalk!.ty, crosswalkKeys),
    ).toBe(NPC_STEP_COST_PREFERRED);

    // Uncached fallback lookup matches cached crosswalkKeys lookup
    expect(
      getNpcStepCost(world, sampleCrosswalk!.tx, sampleCrosswalk!.ty, sampleCrosswalk!.tx, sampleCrosswalk!.ty),
    ).toBe(NPC_STEP_COST_PREFERRED);

    // Non-crosswalk road tile near player car (6, 12) is heavily penalized (6.5)
    let sampleRoad: { tx: number; ty: number } | null = null;
    let sampleGrass: { tx: number; ty: number } | null = null;
    for (let y = 0; y < 48; y += 1) {
      for (let x = 0; x < 48; x += 1) {
        const t = world.getTile(x, y);
        if (!sampleRoad && t === 'road' && !crosswalkKeys.has(numericCoordKey(x, y))) {
          sampleRoad = { tx: x, ty: y };
        }
        if (!sampleGrass && t === 'grass') {
          sampleGrass = { tx: x, ty: y };
        }
      }
    }
    expect(sampleRoad).not.toBeNull();
    expect(getNpcStepCost(world, sampleRoad!.tx, sampleRoad!.ty, sampleRoad!.tx, sampleRoad!.ty, crosswalkKeys)).toBe(
      NPC_STEP_COST_ROAD,
    );
    expect(sampleGrass).not.toBeNull();
    expect(getNpcStepCost(world, sampleGrass!.tx, sampleGrass!.ty, sampleGrass!.tx, sampleGrass!.ty, crosswalkKeys)).toBe(
      NPC_STEP_COST_GRASS,
    );
  });

  it('produces identical deterministic sidewalk-first routes across repeated WorldMap queries', () => {
    const worldA = new WorldMap('qa-npc-det');
    const worldB = new WorldMap('qa-npc-det');
    const buildKeys = (w: WorldMap) => {
      const s = new Set<number>();
      for (const d of w.getFixedWorldData().decals) {
        if (d.kind === 'zebra_crosswalk') s.add(numericCoordKey(d.tx, d.ty));
      }
      return s;
    };
    const keysA = buildKeys(worldA);
    const keysB = buildKeys(worldB);
    // Route from player spawn sidewalk (6, 9) across the street to sidewalk (18, 17) via canonical crosswalks
    const pathA = findPath(
      (fx, fy, nx, ny) => worldA.canStepBetween(fx, fy, nx, ny),
      { tx: 6, ty: 9 },
      { tx: 18, ty: 17 },
      2400,
      (fx, fy, nx, ny) => getNpcStepCost(worldA, fx, fy, nx, ny, keysA),
    );
    const pathB = findPath(
      (fx, fy, nx, ny) => worldB.canStepBetween(fx, fy, nx, ny),
      { tx: 6, ty: 9 },
      { tx: 18, ty: 17 },
      2400,
      (fx, fy, nx, ny) => getNpcStepCost(worldB, fx, fy, nx, ny, keysB),
    );
    expect(pathA.length).toBeGreaterThan(0);
    expect(pathA).toEqual(pathB);
    // Every road tile stepped on must be a canonical zebra crosswalk
    for (const step of pathA) {
      const tk = worldA.getTile(step.tx, step.ty);
      if (tk === 'road' || tk === 'bridge') {
        expect(keysA.has(numericCoordKey(step.tx, step.ty))).toBe(true);
      }
    }
  });

  it('rejects string-pulling when a fractional start coordinate rounds onto an adjacent blocking prop', () => {
    // Blocks (1, 0) like the Serra Verde water fountain adjacent to (0.57, 0.24)
    const isWalkable = (tx: number, ty: number) => !(tx === 1 && ty === 0);
    const canStep = (_fx: number, _fy: number, tx: number, ty: number) => isWalkable(tx, ty);
    expect(hasClearWalkableLine(canStep, isWalkable, 0.57, 0.24, 4, 0)).toBe(false);
    const raw = [
      { tx: 0, ty: 1 },
      { tx: 1, ty: 1 },
      { tx: 2, ty: 1 },
      { tx: 2, ty: 0 },
      { tx: 3, ty: 0 },
      { tx: 4, ty: 0 },
    ];
    const smoothed = smoothPath(canStep, isWalkable, 0.57, 0.24, raw, { tx: 4, ty: 0 });
    expect(smoothed[0]).toEqual({ tx: 0, ty: 1 });
  });
});
