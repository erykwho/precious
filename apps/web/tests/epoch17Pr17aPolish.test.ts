import { describe, expect, it } from 'vitest';
import { HOUSE_LAYOUTS } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import {
  buildEaveRects,
  decomposeOccupiedRects,
  extractRectUnionBoundarySegments,
  makeMaskHipRoofGeometry,
  resolveChimneyPosition,
  resolveResidentialDownspouts,
} from '../src/engine3d/buildingExteriorExtras';
import {
  facingToYaw,
  isPerimeterPropKind,
  perimeterFacingToYaw,
} from '../src/engine3d/streetscapeBuilder3d';
import { TILE_WORLD_SIZE } from '../src/engine3d/worldCoords';

const readWebFile = async (rel: string): Promise<string> => {
  const fsModuleName = 'node:fs';
  const fs = (await import(/* @vite-ignore */ fsModuleName)) as {
    readFileSync: (path: URL, enc: string) => string;
  };
  return fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
};

function makeLayoutSampler(layout: (typeof HOUSE_LAYOUTS)[number], minTx: number, minTy: number) {
  return (tx: number, ty: number): boolean => {
    const lx = tx - minTx;
    const ly = ty - minTy;
    if (ly < 0 || ly >= layout.mask.length || lx < 0 || lx >= layout.width) return false;
    return layout.mask[ly]?.[lx] === '#';
  };
}

function isRectLayout(layout: (typeof HOUSE_LAYOUTS)[number]): boolean {
  return layout.mask.every((row) => !row.includes('.'));
}

function pointInAnyRect(x: number, z: number, rects: ReadonlyArray<{ minX: number; maxX: number; minZ: number; maxZ: number }>): boolean {
  return rects.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ);
}

describe('Epoch 17 PR 17A — perimeter yaw, mask-fitted L/U/T roofs, downspout shutter clearance, mobile UI & v3.39.0', () => {
  it('fixes perimeterFacingToYaw 90 deg while keeping facingToYaw untouched and brick_wall step vectors exact', () => {
    // facingToYaw remains 100% unchanged for all non-perimeter props
    expect(facingToYaw('E')).toBeCloseTo(0, 8);
    expect(facingToYaw('S')).toBeCloseTo(-Math.PI / 2, 8);
    expect(facingToYaw('W')).toBeCloseTo(Math.PI, 8);
    expect(facingToYaw('N')).toBeCloseTo(Math.PI / 2, 8);

    // perimeterFacingToYaw aligns X-axis fences/walls/hedges perpendicular to outward facing
    expect(perimeterFacingToYaw('N')).toBeCloseTo(Math.PI, 8);
    expect(perimeterFacingToYaw('S')).toBeCloseTo(0, 8);
    expect(perimeterFacingToYaw('E')).toBeCloseTo(Math.PI / 2, 8);
    expect(perimeterFacingToYaw('W')).toBeCloseTo(-Math.PI / 2, 8);

    // brick_wall pier deduplication stepX/stepY vectors match rotated local +X direction
    const expectedSteps: ReadonlyArray<['N' | 'S' | 'E' | 'W', number, number]> = [
      ['N', -1, 0],
      ['S', 1, 0],
      ['E', 0, -1],
      ['W', 0, 1],
    ];
    for (const [facing, ex, ey] of expectedSteps) {
      const yaw = perimeterFacingToYaw(facing);
      const stepX = Math.round(Math.cos(yaw)) + 0;
      const stepY = Math.round(-Math.sin(yaw)) + 0;
      expect(stepX, `stepX for ${facing}`).toBe(ex);
      expect(stepY, `stepY for ${facing}`).toBe(ey);
    }

    // Perimeter kind classifier matches exactly the 4 lot-edge prop kinds
    expect(isPerimeterPropKind('hedge')).toBe(true);
    expect(isPerimeterPropKind('brick_wall')).toBe(true);
    expect(isPerimeterPropKind('iron_fence')).toBe(true);
    expect(isPerimeterPropKind('wood_fence')).toBe(true);
    expect(isPerimeterPropKind('bench')).toBe(false);
    expect(isPerimeterPropKind('bus_stop')).toBe(false);
    expect(isPerimeterPropKind('streetlamp')).toBe(false);
    expect(isPerimeterPropKind('vending_machine')).toBe(false);
  });

  it('decomposes, builds open-cutout eaves, upward watertight hip roofs, and valid chimneys across ALL 30 HOUSE_LAYOUTS', () => {
    expect(HOUSE_LAYOUTS).toHaveLength(30);
    let rectCount = 0;
    let nonRectCount = 0;

    for (const layout of HOUSE_LAYOUTS) {
      const minTx = 10;
      const minTy = 20;
      const maxTx = minTx + layout.width - 1;
      const maxTy = minTy + layout.height - 1;
      const isInBuilding = makeLayoutSampler(layout, minTx, minTy);
      const isRect = isRectLayout(layout);
      if (isRect) rectCount += 1;
      else nonRectCount += 1;

      const rects = decomposeOccupiedRects(minTx, minTy, maxTx, maxTy, isInBuilding);
      if (isRect) {
        expect(rects, `${layout.id} should return single rect`).toHaveLength(1);
      } else {
        expect(rects.length, `${layout.id} should return >1 disjoint rects`).toBeGreaterThan(1);
      }

      // 100% '#' covered exactly once and 0 '.' covered
      for (let ty = minTy; ty <= maxTy; ty += 1) {
        for (let tx = minTx; tx <= maxTx; tx += 1) {
          const wx = tx * TILE_WORLD_SIZE;
          const wz = ty * TILE_WORLD_SIZE;
          const hits = rects.filter((r) => wx > r.minX && wx < r.maxX && wz > r.minZ && wz < r.maxZ).length;
          expect(hits, `${layout.id} tile (${tx},${ty}) coverage`).toBe(isInBuilding(tx, ty) ? 1 : 0);
        }
      }

      // Eave rects for both standard (0.56m) and Serra Verde (0.82m) overhangs stay open over '.' cutouts
      for (const overhang of [0.56, 0.82]) {
        const eaveRects = buildEaveRects(minTx, minTy, maxTx, maxTy, isInBuilding, overhang);
        expect(eaveRects.length, `${layout.id} eave rects`).toBeGreaterThanOrEqual(1);
        for (let ty = minTy; ty <= maxTy; ty += 1) {
          for (let tx = minTx; tx <= maxTx; tx += 1) {
            const wx = tx * TILE_WORLD_SIZE;
            const wz = ty * TILE_WORLD_SIZE;
            const covered = pointInAnyRect(wx, wz, eaveRects);
            expect(
              covered,
              `${layout.id} oh=${overhang} tile (${tx},${ty}) eave coverage`,
            ).toBe(isInBuilding(tx, ty));
          }
        }
        // Boundary segments are closed & non-empty
        const bounds = extractRectUnionBoundarySegments(eaveRects);
        expect(bounds.horizontal.length).toBeGreaterThanOrEqual(2);
        expect(bounds.vertical.length).toBeGreaterThanOrEqual(2);

        // Non-rectangular roof geometry has finite upward CCW normals (ny > 0) and uv1
        if (!isRect) {
          const geo = makeMaskHipRoofGeometry(eaveRects, 2.4, 0.52, 0.36);
          try {
            const pos = geo.getAttribute('position');
            const norm = geo.getAttribute('normal');
            const uv = geo.getAttribute('uv');
            const uv1 = geo.getAttribute('uv1');
            expect(pos.count, `${layout.id} verts`).toBeGreaterThan(0);
            expect(pos.count % 3).toBe(0);
            expect(uv1.count).toBe(uv.count);
            let nonFiniteOrNeg = 0;
            let nonUpwardNormals = 0;
            for (let i = 0; i < pos.count; i += 1) {
              const px = pos.getX(i);
              const py = pos.getY(i);
              const pz = pos.getZ(i);
              if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz) || py < 0) {
                nonFiniteOrNeg += 1;
              }
              if (!(norm.getY(i) > 0)) {
                nonUpwardNormals += 1;
              }
            }
            expect(nonFiniteOrNeg, `${layout.id} oh=${overhang} invalid verts`).toBe(0);
            expect(nonUpwardNormals, `${layout.id} oh=${overhang} non-upward normals`).toBe(0);

            // No triangle centroid may sit outside the eave union
            let outsideCentroids = 0;
            for (let i = 0; i < pos.count; i += 3) {
              const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
              const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
              if (!pointInAnyRect(cx, cz, eaveRects)) {
                outsideCentroids += 1;
              }
            }
            expect(outsideCentroids, `${layout.id} oh=${overhang} outside centroids`).toBe(0);
          } finally {
            geo.dispose();
          }
        }
      }

      // Chimney lands strictly on an occupied '#' tile for ALL 30 layouts
      const minX = (minTx - 0.5) * TILE_WORLD_SIZE;
      const maxX = (maxTx + 0.5) * TILE_WORLD_SIZE;
      const minZ = (minTy - 0.5) * TILE_WORLD_SIZE;
      const maxZ = (maxTy + 0.5) * TILE_WORLD_SIZE;
      const ch = resolveChimneyPosition({
        occupiedRects: rects,
        centerWorldX: (minX + maxX) * 0.5,
        centerWorldZ: (minZ + maxZ) * 0.5,
        widthM: maxX - minX,
        depthM: maxZ - minZ,
        isRectangular: isRect,
      });
      const chTx = Math.round(ch.x / TILE_WORLD_SIZE);
      const chTy = Math.round(ch.z / TILE_WORLD_SIZE);
      expect(
        isInBuilding(chTx, chTy),
        `${layout.id} chimney (${ch.x.toFixed(2)},${ch.z.toFixed(2)}) -> tile (${chTx},${chTy}) must be occupied '#'`,
      ).toBe(true);
    }

    expect(rectCount).toBe(10);
    expect(nonRectCount).toBe(20);
  });

  it('mounts residential downspouts cleanly on outer north trim face clear of 0.09m shutter edge and skips cutouts', () => {
    for (const [id, expectedCount] of [
      ['layout_05', 2],
      ['layout_08', 1],
      ['layout_09', 1],
      ['layout_16', 0],
    ] as const) {
      const layout = HOUSE_LAYOUTS.find((l) => l.id === id)!;
      const minTx = 10;
      const minTy = 20;
      const maxTx = minTx + layout.width - 1;
      const minX = (minTx - 0.5) * TILE_WORLD_SIZE;
      const maxX = (maxTx + 0.5) * TILE_WORLD_SIZE;
      const minZ = (minTy - 0.5) * TILE_WORLD_SIZE;
      const isInBuilding = makeLayoutSampler(layout, minTx, minTy);
      const specs = resolveResidentialDownspouts({
        fp: { minTx, maxTx, minTy },
        minX,
        maxX,
        minZ,
        wallH: 3.2,
        overhang: 0.56,
        isInBuilding,
      });
      expect(specs, id).toHaveLength(expectedCount);
      for (const ds of specs) {
        expect(Math.abs(ds.pipeX - ds.cornerX) + ds.strapW * 0.5).toBeLessThan(0.09);
        expect(ds.pipeZ + ds.pipeRadius).toBeLessThan(minZ - 0.12);
        expect(isInBuilding(ds.cornerTx, ds.cornerTy)).toBe(true);
      }
    }
  });

  it('updates SettingsModal label to "Estados Vitais", prevents .dev-restore-btn wrap, and preserves v3.39.0 while advancing to v3.41.0', async () => {
    const settingsSrc = await readWebFile('src/ui/SettingsModal.tsx');
    expect(settingsSrc).toContain('Estados Vitais');
    expect(settingsSrc).not.toContain('Estados do Personagem');

    const socialCss = await readWebFile('src/styles/sheets-and-social.css');
    expect(socialCss).toMatch(/\.dev-restore-btn\s*\{[^}]*white-space:\s*nowrap;/);
    expect(socialCss).toMatch(/\.dev-restore-btn\s*\{[^}]*min-height:\s*44px;/);

    expect(APP_VERSION).toBe('3.41.0');
    expect(CHANGELOG_ENTRIES[0]?.version).toBe('3.41.0');
    const v339 = CHANGELOG_ENTRIES.find((e) => e.version === '3.39.0');
    expect(v339).toBeDefined();
    expect(v339?.date).toBe('24/12/2026');
    const v339Text = `${v339?.title ?? ''} ${(v339?.highlights ?? []).join(' ')}`;
    expect(v339Text).toContain('Época 16');
    expect(/\p{Extended_Pictographic}|[\u2600-\u27BF]|\uFE0F|\u200D/u.test(v339Text)).toBe(false);
  });
});
