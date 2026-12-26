import { describe, expect, it } from 'vitest';
import {
  FIXED_CITIES,
  FIXED_ROAD_SPLINES,
  WORLD_SIZE_TILES,
  WorldMap,
  buildCanonicalCrosswalks,
  buildCanonicalStopLines,
  buildCrosswalkTileLookup,
  findCrosswalkAtTile,
  getCanonicalCrosswalks,
  getCanonicalStopLines,
  getFixedWorld,
  getRoadIntersectionPoints,
  getStreetPropCollider,
  isDrivableRoadTile,
  isInteriorFloorTile,
} from '../src/index.js';

const CARDINALS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

describe('F8: Unified Canonical Crosswalks, Stop-Lines & Expanded Urban Traffic Lights', () => {
  it('generates deterministic canonical crosswalks and stop-lines covering all 3 cities and all urban intersections', () => {
    const fixed = getFixedWorld();
    const first = getCanonicalCrosswalks();
    const second = buildCanonicalCrosswalks(
      fixed.tiles,
      FIXED_ROAD_SPLINES,
      getRoadIntersectionPoints(),
      FIXED_CITIES,
    );

    expect(first.length).toBeGreaterThanOrEqual(50);
    expect(first).toEqual(second);

    const stopFirst = getCanonicalStopLines();
    const stopSecond = buildCanonicalStopLines(fixed.tiles, second);
    expect(stopFirst.length).toBeGreaterThan(0);
    expect(stopFirst).toEqual(stopSecond);

    // All 3 cities have both intersection crosswalks and mid-block crossings
    for (const city of FIXED_CITIES) {
      const cityCrosswalks = first.filter((z) => z.cityId === city.id);
      expect(cityCrosswalks.length).toBeGreaterThanOrEqual(10);
      expect(cityCrosswalks.some((z) => z.kind === 'intersection')).toBe(true);
      expect(cityCrosswalks.some((z) => z.kind === 'midblock')).toBe(true);
    }

    // All 17 urban intersections are flagged isUrban: true and covered by >= 1 canonical crosswalk
    const intersections = getRoadIntersectionPoints();
    expect(intersections.length).toBe(17);
    for (let idx = 0; idx < intersections.length; idx += 1) {
      const ip = intersections[idx]!;
      expect(ip.isUrban).toBe(true);
      const id = `inter:${idx}`;
      const hasLeg = first.some((z) => z.intersectionId === id);
      expect(hasLeg).toBe(true);
    }

    // Serra Verde central hub includes all 3 converging splines (ai += 1 endpoint fix)
    const serraCentral = intersections.find(
      (ip) => Math.hypot(ip.x - 150.8, ip.y - 231.54) < 3.0,
    );
    expect(serraCentral).toBeDefined();
    expect(serraCentral!.splineIds).toContain('serra_verde_cross');
    expect(serraCentral!.splineIds).toContain('highway_west_aurora_serra');
    expect(serraCentral!.splineIds).toContain('highway_east_porto_serra');
  });

  it('guarantees 4-connected sidewalk-to-sidewalk bridges, zero bridge/water/spawn overlap, and clean spacing', () => {
    const fixed = getFixedWorld();
    const crosswalks = getCanonicalCrosswalks();
    const tileAt = (tx: number, ty: number) =>
      tx >= 0 && ty >= 0 && tx < WORLD_SIZE_TILES && ty < WORLD_SIZE_TILES
        ? fixed.tiles[ty * WORLD_SIZE_TILES + tx]
        : 'grass';

    for (const zone of crosswalks) {
      expect(zone.tiles.length).toBeGreaterThanOrEqual(3);
      expect(zone.tiles.length).toBeLessThanOrEqual(10);
      expect(zone.curbTiles.length).toBeGreaterThanOrEqual(2);

      // Tangent & normal are unit orthogonal vectors
      expect(Math.hypot(zone.tangentX, zone.tangentY)).toBeCloseTo(1, 4);
      expect(Math.hypot(zone.normalX, zone.normalY)).toBeCloseTo(1, 4);
      expect(zone.tangentX * zone.normalX + zone.tangentY * zone.normalY).toBeCloseTo(0, 4);

      const zoneKeySet = new Set<number>();
      for (const t of zone.tiles) {
        const tk = tileAt(t.tx, t.ty);
        expect(tk).toBe('road');
        expect(tk).not.toBe('bridge');
        expect(tk).not.toBe('water');
        expect(isInteriorFloorTile(tk!)).toBe(false);
        expect(t.tx === 6 && t.ty === 9).toBe(false);
        expect(t.tx === 6 && t.ty === 12).toBe(false);
        zoneKeySet.add(t.ty * WORLD_SIZE_TILES + t.tx);
      }

      // 4-connected BFS strictly inside zone.tiles must connect side A curb to side B curb
      const sideAStart = new Set<number>();
      const sideBGoal = new Set<number>();
      for (const t of zone.tiles) {
        const key = t.ty * WORLD_SIZE_TILES + t.tx;
        for (const [dx, dy] of CARDINALS) {
          const sx = t.tx + dx;
          const sy = t.ty + dy;
          const sk = tileAt(sx, sy);
          if (sk !== 'sidewalk' && sk !== 'park') continue;
          const proj = (sx - zone.centerX) * zone.normalX + (sy - zone.centerY) * zone.normalY;
          if (proj < -0.5) sideAStart.add(key);
          if (proj > 0.5) sideBGoal.add(key);
        }
      }
      expect(sideAStart.size).toBeGreaterThan(0);
      expect(sideBGoal.size).toBeGreaterThan(0);

      const visited = new Set<number>();
      const queue: Array<{ tx: number; ty: number }> = [];
      for (const t of zone.tiles) {
        const k = t.ty * WORLD_SIZE_TILES + t.tx;
        if (sideAStart.has(k)) {
          visited.add(k);
          queue.push(t);
        }
      }
      let reachedB = false;
      for (let qi = 0; qi < queue.length; qi += 1) {
        const cur = queue[qi]!;
        if (sideBGoal.has(cur.ty * WORLD_SIZE_TILES + cur.tx)) {
          reachedB = true;
          break;
        }
        for (const [dx, dy] of CARDINALS) {
          const nx = cur.tx + dx;
          const ny = cur.ty + dy;
          const nk = ny * WORLD_SIZE_TILES + nx;
          if (zoneKeySet.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            queue.push({ tx: nx, ty: ny });
          }
        }
      }
      expect(reachedB).toBe(true);
    }

    // Pairwise center spacing >= 4.8 tiles (9.6m) for crisp single-linkage clustering
    for (let i = 0; i < crosswalks.length; i += 1) {
      for (let j = i + 1; j < crosswalks.length; j += 1) {
        const a = crosswalks[i]!;
        const b = crosswalks[j]!;
        expect(Math.hypot(a.centerX - b.centerX, a.centerY - b.centerY)).toBeGreaterThanOrEqual(4.8);
      }
    }

    // Lookup helpers work consistently
    const lookup = buildCrosswalkTileLookup(crosswalks);
    const firstZone = crosswalks[0]!;
    const sampleTile = firstZone.tiles[0]!;
    expect(findCrosswalkAtTile(crosswalks, sampleTile.tx, sampleTile.ty)?.id).toBe(firstZone.id);
    expect(lookup.get(sampleTile.ty * WORLD_SIZE_TILES + sampleTile.tx)?.id).toBe(firstZone.id);
  });

  it('keeps streetscape zebra_crosswalk and stop_line decals 1-to-1 aligned with canonical zones', () => {
    const fixed = getFixedWorld();
    const crosswalks = getCanonicalCrosswalks();
    const stopLines = getCanonicalStopLines();

    const canonicalCwKeys = new Set<string>();
    for (const cw of crosswalks) {
      for (const t of cw.tiles) {
        canonicalCwKeys.add(`${t.tx},${t.ty}`);
      }
    }

    const decalCwKeys = new Set<string>();
    for (const d of fixed.decals) {
      if (d.kind === 'zebra_crosswalk') {
        const key = `${d.tx},${d.ty}`;
        decalCwKeys.add(key);
        expect(canonicalCwKeys.has(key)).toBe(true);
      }
    }
    expect(decalCwKeys.size).toBe(canonicalCwKeys.size);

    const canonicalStopKeys = new Set<string>();
    for (const sl of stopLines) {
      for (const t of sl.tiles) {
        canonicalStopKeys.add(`${t.tx},${t.ty}`);
      }
      // Approach direction must point from stop-line toward its paired crosswalk
      const paired = crosswalks.find((cw) => cw.id === sl.crosswalkId)!;
      expect(paired).toBeDefined();
      const dot =
        (paired.centerX - sl.centerX) * sl.approachDirX +
        (paired.centerY - sl.centerY) * sl.approachDirY;
      expect(dot).toBeGreaterThan(0.5);
    }

    const decalStopKeys = new Set<string>();
    for (const d of fixed.decals) {
      if (d.kind === 'stop_line') {
        const key = `${d.tx},${d.ty}`;
        decalStopKeys.add(key);
        expect(canonicalStopKeys.has(key)).toBe(true);
      }
    }
    expect(decalStopKeys.size).toBe(canonicalStopKeys.size);
  });

  it('preserves unobstructed walkable curb tiles and 4-connected BFS bridges post-streetscape for 100% of canonical crosswalks', () => {
    const world = new WorldMap('crosswalk-post-streetscape-check');
    const fixed = world.getFixedWorldData();
    const crosswalks = getCanonicalCrosswalks();
    expect(crosswalks.length).toBe(64);

    const propsByTile = new Map<number, string[]>();
    for (const p of fixed.streetProps) {
      const k = p.ty * WORLD_SIZE_TILES + p.tx;
      const list = propsByTile.get(k);
      if (list) list.push(p.id);
      else propsByTile.set(k, [p.id]);
    }

    for (const zone of crosswalks) {
      // Every declared curbTile must be walkable post-streetscape and free of blocking/clutter props
      for (const ct of zone.curbTiles) {
        expect(
          world.isWalkable(ct.tx, ct.ty),
          `curb tile (${ct.tx},${ct.ty}) of ${zone.id} blocked by ${JSON.stringify(propsByTile.get(ct.ty * WORLD_SIZE_TILES + ct.tx) ?? [])}`,
        ).toBe(true);
        expect(
          propsByTile.get(ct.ty * WORLD_SIZE_TILES + ct.tx) ?? [],
          `curb tile (${ct.tx},${ct.ty}) of ${zone.id} should not be cluttered by street props`,
        ).toEqual([]);
      }

      // Both Side A (+normal) and Side B (-normal) must have >= 1 walkable sidewalk/park entry tile
      // connected via 4-connected BFS strictly through zone.tiles
      const zoneKeySet = new Set<number>();
      for (const t of zone.tiles) {
        expect(world.isWalkable(t.tx, t.ty), `road tile (${t.tx},${t.ty}) of ${zone.id} unwalkable`).toBe(true);
        zoneKeySet.add(t.ty * WORLD_SIZE_TILES + t.tx);
      }

      const sideAEntries = new Set<number>();
      const sideBEntries = new Set<number>();
      const sideACurbs = new Set<number>();
      const sideBCurbs = new Set<number>();
      for (const t of zone.tiles) {
        const key = t.ty * WORLD_SIZE_TILES + t.tx;
        for (const [dx, dy] of CARDINALS) {
          const sx = t.tx + dx;
          const sy = t.ty + dy;
          const sk = world.getTile(sx, sy);
          if ((sk !== 'sidewalk' && sk !== 'park') || !world.isWalkable(sx, sy)) {
            continue;
          }
          const proj = (sx - zone.centerX) * zone.normalX + (sy - zone.centerY) * zone.normalY;
          if (proj > 0.5) {
            sideAEntries.add(key);
            sideACurbs.add(sy * WORLD_SIZE_TILES + sx);
          } else if (proj < -0.5) {
            sideBEntries.add(key);
            sideBCurbs.add(sy * WORLD_SIZE_TILES + sx);
          }
        }
      }
      expect(sideACurbs.size, `${zone.id} missing walkable +normal curb`).toBeGreaterThanOrEqual(1);
      expect(sideBCurbs.size, `${zone.id} missing walkable -normal curb`).toBeGreaterThanOrEqual(1);

      const visited = new Set<number>();
      const queue: Array<{ tx: number; ty: number }> = [];
      for (const t of zone.tiles) {
        const k = t.ty * WORLD_SIZE_TILES + t.tx;
        if (sideAEntries.has(k)) {
          visited.add(k);
          queue.push(t);
        }
      }
      let reachedB = false;
      for (let qi = 0; qi < queue.length; qi += 1) {
        const cur = queue[qi]!;
        if (sideBEntries.has(cur.ty * WORLD_SIZE_TILES + cur.tx)) {
          reachedB = true;
          break;
        }
        for (const [dx, dy] of CARDINALS) {
          const nx = cur.tx + dx;
          const ny = cur.ty + dy;
          const nk = ny * WORLD_SIZE_TILES + nx;
          if (zoneKeySet.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            queue.push({ tx: nx, ty: ny });
          }
        }
      }
      expect(reachedB, `${zone.id} failed post-streetscape walkable BFS`).toBe(true);
    }

    // Explicit regression check for cw:23:vila_aurora_loop:inter:7 (previously blocked by planter at (17,31))
    const cw23 = crosswalks.find((z) => z.id === 'cw:23:vila_aurora_loop:inter:7');
    expect(cw23).toBeDefined();
    expect(world.isWalkable(17, 31)).toBe(true);
    expect(world.isWalkable(16, 37)).toBe(true);
    expect(propsByTile.get(31 * WORLD_SIZE_TILES + 17) ?? []).toEqual([]);
  });

  it('places orthogonal ns + ew traffic lights strictly on non-chamfered straight curbs inside concrete sidewalks clear of bus stops and curbTiles', () => {
    const fixed = getFixedWorld();
    const crosswalks = getCanonicalCrosswalks();
    const lights = fixed.streetProps.filter((p) => p.kind === 'traffic_light');
    const busStops = fixed.streetProps.filter((p) => p.kind === 'bus_stop');

    const tileAt = (tx: number, ty: number) =>
      tx >= 0 && ty >= 0 && tx < WORLD_SIZE_TILES && ty < WORLD_SIZE_TILES
        ? fixed.tiles[ty * WORLD_SIZE_TILES + tx]!
        : 'grass';
    const isGreen = (k: string) => k === 'grass' || k === 'park' || k === 'forest';

    const curbTileKeys = new Set<number>();
    for (const cw of crosswalks) {
      for (const ct of cw.curbTiles) {
        curbTileKeys.add(ct.ty * WORLD_SIZE_TILES + ct.tx);
      }
    }

    expect(lights.length).toBe(32);

    const hubs = new Map<string, Set<string>>();
    for (const tl of lights) {
      expect(tl.blocksMovement).toBe(false);
      expect(tileAt(tl.tx, tl.ty)).toBe('sidewalk');
      expect(tl.tx === 6 && tl.ty === 9).toBe(false);
      expect(tl.tx === 6 && tl.ty === 12).toBe(false);
      expect(curbTileKeys.has(tl.ty * WORLD_SIZE_TILES + tl.tx)).toBe(false);

      // Must NOT sit on a convex 2-road chamfered corner (must have exactly 1 cardinal road/bridge neighbor)
      const rN = isDrivableRoadTile(tileAt(tl.tx, tl.ty - 1));
      const rS = isDrivableRoadTile(tileAt(tl.tx, tl.ty + 1));
      const rW = isDrivableRoadTile(tileAt(tl.tx - 1, tl.ty));
      const rE = isDrivableRoadTile(tileAt(tl.tx + 1, tl.ty));
      expect((rN && rW) || (rN && rE) || (rS && rW) || (rS && rE)).toBe(false);
      expect((rN ? 1 : 0) + (rS ? 1 : 0) + (rW ? 1 : 0) + (rE ? 1 : 0)).toBe(1);

      // Physical collider center + radius must lie strictly inside the concrete sidewalk polygon
      // (respecting terrainBuilder.ts 45-deg road & grass chamfers with cornerLeg = 0.5 tiles)
      const col = getStreetPropCollider(tl);
      expect(col).not.toBeNull();
      expect(col!.shape).toBe('circle');
      if (col && col.shape === 'circle') {
        const u = col.cx - tl.tx;
        const v = col.cy - tl.ty;
        const r = col.radius;
        expect(Math.abs(u)).toBeLessThanOrEqual(0.5 - r + 1e-6);
        expect(Math.abs(v)).toBeLessThanOrEqual(0.5 - r + 1e-6);

        const gN = isGreen(tileAt(tl.tx, tl.ty - 1));
        const gS = isGreen(tileAt(tl.tx, tl.ty + 1));
        const gW = isGreen(tileAt(tl.tx - 1, tl.ty));
        const gE = isGreen(tileAt(tl.tx + 1, tl.ty));
        const chamferLimit = 0.5 - r * Math.SQRT2 + 1e-6;
        if (gN && gW && !gS && !gE) expect(-u - v).toBeLessThanOrEqual(chamferLimit);
        if (gN && gE && !gS && !gW) expect(u - v).toBeLessThanOrEqual(chamferLimit);
        if (gS && gW && !gN && !gE) expect(-u + v).toBeLessThanOrEqual(chamferLimit);
        if (gS && gE && !gN && !gW) expect(u + v).toBeLessThanOrEqual(chamferLimit);
      }

      for (const bs of busStops) {
        const cheb = Math.max(Math.abs(tl.tx - bs.tx), Math.abs(tl.ty - bs.ty));
        expect(cheb).toBeGreaterThanOrEqual(3);
      }

      const hubId = String(tl.metadata?.intersectionId ?? '');
      const axis = String(tl.metadata?.axis ?? '');
      expect(hubId.startsWith('hub:')).toBe(true);
      expect(axis === 'ns' || axis === 'ew').toBe(true);
      let axes = hubs.get(hubId);
      if (!axes) {
        axes = new Set();
        hubs.set(hubId, axes);
      }
      axes.add(axis);
    }

    expect(hubs.size).toBe(16);
    for (const axes of hubs.values()) {
      expect(axes.has('ns')).toBe(true);
      expect(axes.has('ew')).toBe(true);
    }
  });
});
