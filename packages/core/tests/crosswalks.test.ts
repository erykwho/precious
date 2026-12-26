import { describe, expect, it } from 'vitest';
import {
  FIXED_CITIES,
  FIXED_ROAD_SPLINES,
  WORLD_SIZE_TILES,
  buildCanonicalCrosswalks,
  buildCanonicalStopLines,
  buildCrosswalkTileLookup,
  findCrosswalkAtTile,
  getCanonicalCrosswalks,
  getCanonicalStopLines,
  getFixedWorld,
  getRoadIntersectionPoints,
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

  it('places orthogonal ns + ew traffic lights across all 16 clustered urban hubs clear of bus stops and spawns', () => {
    const fixed = getFixedWorld();
    const lights = fixed.streetProps.filter((p) => p.kind === 'traffic_light');
    const busStops = fixed.streetProps.filter((p) => p.kind === 'bus_stop');

    expect(lights.length).toBe(32);

    const hubs = new Map<string, Set<string>>();
    for (const tl of lights) {
      expect(tl.blocksMovement).toBe(false);
      expect(fixed.tiles[tl.ty * WORLD_SIZE_TILES + tl.tx]).toBe('sidewalk');
      expect(tl.tx === 6 && tl.ty === 9).toBe(false);
      expect(tl.tx === 6 && tl.ty === 12).toBe(false);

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
