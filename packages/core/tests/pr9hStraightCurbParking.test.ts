import { describe, expect, it } from 'vitest';
import { getFixedWorld } from '../src/index.js';

describe('PR 9H — Straight-curb longitudinal parking continuity', () => {
  it('never parks a roadside vehicle at corner-adjacent tile (47, 28) or touching a diagonal/corner sidewalk', () => {
    const fixed = getFixedWorld();
    const W = fixed.width;
    const H = fixed.height;
    const tileAt = (tx: number, ty: number) =>
      tx < 0 || ty < 0 || tx >= W || ty >= H ? 'grass' : fixed.tiles[ty * W + tx]!;

    // Specifically verify the offending Vila Aurora Y-junction pickup tile (47, 28) is no longer parked
    const pickupAt47_28 = fixed.parkedVehicles.find((v) => v.tx === 47 && v.ty === 28);
    expect(pickupAt47_28).toBeUndefined();

    // Every curb-parked vehicle sitting on a road tile adjacent to a sidewalk must satisfy
    // straight-curb continuity (+-1 sidewalk & +-2 road tiles along its facing axis).
    let checkedCurbCars = 0;
    for (const v of fixed.parkedVehicles) {
      if (tileAt(v.tx, v.ty) !== 'road') continue;
      // Ignore parking-lot stalls surrounded by road/sidewalk on non-curb axes
      const isHorizontalFacing = v.facing === 'E' || v.facing === 'W';
      const ax = isHorizontalFacing ? 1 : 0;
      const ay = isHorizontalFacing ? 0 : 1;
      const nx = isHorizontalFacing ? 0 : 1;
      const ny = isHorizontalFacing ? 1 : 0;
      const sideA = tileAt(v.tx + nx, v.ty + ny) === 'sidewalk';
      const sideB = tileAt(v.tx - nx, v.ty - ny) === 'sidewalk';
      if (!sideA && !sideB) continue;
      const sDir = sideA ? 1 : -1;
      const opp1 = tileAt(v.tx - sDir * nx, v.ty - sDir * ny);
      const opp2 = tileAt(v.tx - sDir * nx * 2, v.ty - sDir * ny * 2);
      if (opp1 !== 'road' || opp2 !== 'road') continue;

      checkedCurbCars += 1;
      expect(tileAt(v.tx - ax, v.ty - ay), `${v.id} @ (${v.tx},${v.ty})`).toBe('road');
      expect(tileAt(v.tx + ax, v.ty + ay), `${v.id} @ (${v.tx},${v.ty})`).toBe('road');
      expect(tileAt(v.tx - ax * 2, v.ty - ay * 2), `${v.id} @ (${v.tx},${v.ty})`).toBe('road');
      expect(tileAt(v.tx + ax * 2, v.ty + ay * 2), `${v.id} @ (${v.tx},${v.ty})`).toBe('road');
      expect(
        tileAt(v.tx + sDir * nx - ax, v.ty + sDir * ny - ay),
        `${v.id} @ (${v.tx},${v.ty})`,
      ).toBe('sidewalk');
      expect(
        tileAt(v.tx + sDir * nx + ax, v.ty + sDir * ny + ay),
        `${v.id} @ (${v.tx},${v.ty})`,
      ).toBe('sidewalk');
      expect(
        tileAt(v.tx + sDir * nx - ax * 2, v.ty + sDir * ny - ay * 2),
        `${v.id} @ (${v.tx},${v.ty})`,
      ).toBe('sidewalk');
      expect(
        tileAt(v.tx + sDir * nx + ax * 2, v.ty + sDir * ny + ay * 2),
        `${v.id} @ (${v.tx},${v.ty})`,
      ).toBe('sidewalk');
    }
    expect(checkedCurbCars).toBeGreaterThan(0);
  });
});
