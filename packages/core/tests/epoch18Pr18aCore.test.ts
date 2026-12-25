import { describe, expect, it } from 'vitest';
import { WORLD_SIZE_TILES, WorldMap, getFixedWorld } from '../src/index.js';
import {
  NPC_HARD_SEP_MAX_PUSH,
  NPC_HARD_SEP_MIN_DIST,
  NpcManager,
} from '../src/npcs/npcManager.js';

interface TestNpcRecord {
  id: string;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  activity: string;
  path: unknown[];
  pendingDest: unknown;
  idleRemainingSec: number;
  homeDoorTile: { tx: number; ty: number };
}

function getInternalNpcs(mgr: NpcManager): Map<string, TestNpcRecord> {
  return (mgr as unknown as { npcs: Map<string, TestNpcRecord> }).npcs;
}

describe('Epoch 18 PR 18A — hard NPC positional separation, pickWakeTile fallback & sidewalk-only bollards', () => {
  it('separates identical (x, y) outdoor NPCs deterministically to dist >= 0.56 during step(dt > 0)', () => {
    const run = () => {
      const world = new WorldMap('npc-hard-sep-det');
      const mgr = new NpcManager('npc-hard-sep-det');
      mgr.syncNearbyResidents(world, 10, 11, 10);
      const list = Array.from(getInternalNpcs(mgr).values()).slice(0, 2);
      expect(list.length).toBe(2);
      const [a, b] = list as [TestNpcRecord, TestNpcRecord];

      // Wide-open sidewalk coordinate in Vila Aurora with zero adjacent props/walls
      for (const n of [a, b]) {
        n.x = 5.0;
        n.y = 10.5;
        n.tileX = 5;
        n.tileY = 11;
        n.activity = 'idle';
        n.path = [];
        n.pendingDest = null;
        n.idleRemainingSec = 999;
      }

      mgr.step(world, 0.05, 10);
      return {
        a: { id: a.id, x: a.x, y: a.y, tileX: a.tileX, tileY: a.tileY },
        b: { id: b.id, x: b.x, y: b.y, tileX: b.tileX, tileY: b.tileY },
        dist: Math.hypot(b.x - a.x, b.y - a.y),
      };
    };

    const r1 = run();
    const r2 = run();
    expect(r1).toEqual(r2);
    expect(r1.dist).toBeGreaterThanOrEqual(NPC_HARD_SEP_MIN_DIST - 1e-6);
    expect(r1.a.tileX).toBe(Math.round(r1.a.x));
    expect(r1.a.tileY).toBe(Math.round(r1.a.y));
    expect(r1.b.tileX).toBe(Math.round(r1.b.x));
    expect(r1.b.tileY).toBe(Math.round(r1.b.y));
  });

  it('keeps NPCs completely frozen when effectiveDt === 0 (INV-SIM-01)', () => {
    const world = new WorldMap('npc-hard-sep-freeze');
    const mgr = new NpcManager('npc-hard-sep-freeze');
    mgr.syncNearbyResidents(world, 5, 11, 10);
    const list = Array.from(getInternalNpcs(mgr).values()).slice(0, 2);
    const [a, b] = list as [TestNpcRecord, TestNpcRecord];

    for (const n of [a, b]) {
      n.x = 5.0;
      n.y = 10.5;
      n.tileX = 5;
      n.tileY = 11;
      n.activity = 'idle';
      n.path = [];
      n.idleRemainingSec = 999;
    }

    mgr.step(world, 0, 10);
    expect(a.x).toBe(5.0);
    expect(a.y).toBe(10.5);
    expect(b.x).toBe(5.0);
    expect(b.y).toBe(10.5);
  });

  it('pins anchored talking/sitting/visiting_shop NPCs while pushing movable partner within <= 0.35 tiles per step', () => {
    for (const anchoredActivity of ['talking', 'sitting', 'visiting_shop'] as const) {
      const world = new WorldMap(`npc-hard-sep-${anchoredActivity}`);
      const mgr = new NpcManager(`npc-hard-sep-${anchoredActivity}`);
      mgr.syncNearbyResidents(world, 5, 11, 10);
      const list = Array.from(getInternalNpcs(mgr).values()).slice(0, 2);
      const [a, b] = list as [TestNpcRecord, TestNpcRecord];

      a.x = 5.0;
      a.y = 10.5;
      a.tileX = 5;
      a.tileY = 11;
      a.activity = anchoredActivity;
      a.idleRemainingSec = 999;

      b.x = 5.1;
      b.y = 10.5;
      b.tileX = 5;
      b.tileY = 11;
      b.activity = 'idle';
      b.path = [];
      b.idleRemainingSec = 999;

      mgr.resolveNpcOverlaps(world, NPC_HARD_SEP_MIN_DIST);
      expect(a.x, `${anchoredActivity} anchored x pinned`).toBe(5.0);
      expect(a.y, `${anchoredActivity} anchored y pinned`).toBe(10.5);
      const movedStep1 = Math.hypot(b.x - 5.1, b.y - 10.5);
      expect(movedStep1).toBeGreaterThan(0);
      expect(movedStep1).toBeLessThanOrEqual(NPC_HARD_SEP_MAX_PUSH + 1e-6);

      // Second pass reaches full separation >= 0.56 while anchored NPC stays pinned
      mgr.resolveNpcOverlaps(world, NPC_HARD_SEP_MIN_DIST);
      expect(a.x).toBe(5.0);
      expect(a.y).toBe(10.5);
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThanOrEqual(NPC_HARD_SEP_MIN_DIST - 1e-6);
    }

    // Two anchored NPCs touching both remain pinned
    const world = new WorldMap('npc-hard-sep-both-anchored');
    const mgr = new NpcManager('npc-hard-sep-both-anchored');
    mgr.syncNearbyResidents(world, 5, 11, 10);
    const [a, b] = Array.from(getInternalNpcs(mgr).values()).slice(0, 2) as [
      TestNpcRecord,
      TestNpcRecord,
    ];
    a.x = 5.0;
    a.y = 10.5;
    a.activity = 'talking';
    b.x = 5.05;
    b.y = 10.5;
    b.activity = 'sitting';
    mgr.resolveNpcOverlaps(world, NPC_HARD_SEP_MIN_DIST);
    expect(a.x).toBe(5.0);
    expect(b.x).toBe(5.05);
  });

  it('clamps separation push against walls/water so NPCs never clip into non-walkable tiles', () => {
    const world = new WorldMap('npc-hard-sep-wall');
    const fixed = getFixedWorld();
    const mgr = new NpcManager('npc-hard-sep-wall');
    mgr.syncNearbyResidents(world, 10, 11, 10);
    const [a, b] = Array.from(getInternalNpcs(mgr).values()).slice(0, 2) as [
      TestNpcRecord,
      TestNpcRecord,
    ];

    // Place right beside player_home south wall edge (building occupies rows 4..8, doorTile at (6,9))
    const door = fixed.buildings.find((bld) => bld.kind === 'player_home')!.doorTile;
    a.x = door.tx - 1.0;
    a.y = door.ty - 0.1;
    a.activity = 'idle';
    b.x = door.tx - 1.0;
    b.y = door.ty - 0.12;
    b.activity = 'idle';

    for (let i = 0; i < 4; i += 1) {
      mgr.resolveNpcOverlaps(world, NPC_HARD_SEP_MIN_DIST);
    }

    for (const n of [a, b]) {
      const tx = Math.round(n.x);
      const ty = Math.round(n.y);
      const tile = fixed.tiles[ty * WORLD_SIZE_TILES + tx];
      expect(tile).not.toBe('building');
      expect(tile).not.toBe('water');
      expect(world.isInteriorTile(tx, ty)).toBe(false);
    }
  });

  it('avoids stacking waking residents onto an occupied door via radius 1..2 outdoor walkable neighbors', () => {
    const world = new WorldMap('npc-wake-fallback');
    const mgr = new NpcManager('npc-wake-fallback');
    const door = { tx: 6, ty: 9 };
    const occupied = new Set<string>([`${door.tx},${door.ty}`]);

    const pickWakeTile = (
      mgr as unknown as {
        pickWakeTile: (
          w: WorldMap,
          record: {
            residentId: string;
            censusIndex: number;
            householdSlot: number;
            homeDoorTile: { tx: number; ty: number };
          },
          hour: number,
          playerTx: number,
          playerTy: number,
          occ: Set<string>,
        ) => { tx: number; ty: number };
      }
    ).pickWakeTile.bind(mgr);

    // Player very close so scatter loop (pDistSq < 16) skips every random tile and exercises radius 1..2 fallback
    const woke = pickWakeTile(
      world,
      { residentId: 'r_test', censusIndex: 1, householdSlot: 0, homeDoorTile: door },
      10,
      door.tx,
      door.ty,
      occupied,
    );

    expect(`${woke.tx},${woke.ty}`).not.toBe(`${door.tx},${door.ty}`);
    expect(Math.max(Math.abs(woke.tx - door.tx), Math.abs(woke.ty - door.ty))).toBeLessThanOrEqual(2);
    expect(world.isWalkable(woke.tx, woke.ty)).toBe(true);
    expect(world.isInteriorTile(woke.tx, woke.ty)).toBe(false);
    const kind = world.getTile(woke.tx, woke.ty);
    expect(kind).not.toBe('road');
    expect(kind).not.toBe('bridge');
  });

  it('places commercial bollards strictly on sidewalk tiles across the entire 288x288 world', () => {
    const fixed = getFixedWorld();
    const bollards = fixed.streetProps.filter((p) => p.kind === 'bollard');
    expect(bollards.length).toBeGreaterThan(0);
    for (const p of bollards) {
      const tile = fixed.tiles[p.ty * WORLD_SIZE_TILES + p.tx];
      expect(
        tile,
        `Bollard ${p.id} at (${p.tx},${p.ty}) must sit on sidewalk, got ${tile}`,
      ).toBe('sidewalk');
    }
  });
});
