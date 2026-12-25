import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HOUSE_LAYOUTS } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import {
  WALL_THICK,
  buildEaveRects,
  computeArchedWindowLocalTransform,
  computeRectangularHipRoofHeightAt,
  decomposeOccupiedRects,
  fillEnclosedFootprintHoles,
  makeOpenGableRoofGeometries,
  resolveChimneyPosition,
} from '../src/engine3d/buildingExteriorExtras';
import { TILE_WORLD_SIZE } from '../src/engine3d/worldCoords';

function makeLayoutSampler(layout: (typeof HOUSE_LAYOUTS)[number], minTx: number, minTy: number) {
  return (tx: number, ty: number): boolean => {
    const lx = tx - minTx;
    const ly = ty - minTy;
    if (ly < 0 || ly >= layout.mask.length || lx < 0 || lx >= layout.width) return false;
    return layout.mask[ly]?.[lx] === '#';
  };
}

describe('Epoch 18 PR 18A — SV gables, arched window headers, courtyard hip roofs & v3.40.0', () => {
  it('builds watertight Serra Verde gable slopes (ny > 0), underside rake soffit (ny < 0), rake fascia (|nx| > 0.99), and flush pentagon gables', () => {
    const widthM = 10;
    const depthM = 8;
    const heightM = 3.04;
    const overhang = 0.82;
    const hw = widthM * 0.5 + overhang;
    const hd = depthM * 0.5 + overhang;
    const gw = widthM * 0.5 + WALL_THICK * 0.5 - 0.01;
    const gd = depthM * 0.5 + WALL_THICK * 0.5 - 0.01;
    const expectedShoulderH = Math.max(0, heightM * (1 - gd / hd) - 0.01);

    const { slopes, gables, rakeSoffitAndFascia } = makeOpenGableRoofGeometries(
      widthM,
      depthM,
      heightM,
      overhang,
      overhang,
    );
    try {
      // Top slopes: 4 tris, strictly ny > 0, valid uv1
      const sPos = slopes.getAttribute('position');
      const sNorm = slopes.getAttribute('normal');
      const sUv = slopes.getAttribute('uv');
      const sUv1 = slopes.getAttribute('uv1');
      expect(sPos.count).toBe(12);
      expect(sUv1.count).toBe(sUv.count);
      for (let i = 0; i < sPos.count; i += 1) {
        expect(sNorm.getY(i)).toBeGreaterThan(0);
      }

      // Rake soffit (first 4 tris = 12 verts): strictly ny < 0
      // Sloped rake fascia (next 8 tris = 24 verts): strictly |nx| > 0.99 at x = ±hw
      // Corner filler (next 4 tris = 12 verts) + frieze quads (last 4 tris = 12 verts) = 60 verts total
      const rPos = rakeSoffitAndFascia.getAttribute('position');
      const rNorm = rakeSoffitAndFascia.getAttribute('normal');
      const rUv = rakeSoffitAndFascia.getAttribute('uv');
      const rUv1 = rakeSoffitAndFascia.getAttribute('uv1');
      expect(rPos.count).toBe(60);
      expect(rUv1.count).toBe(rUv.count);
      for (let i = 0; i < 12; i += 1) {
        expect(rNorm.getY(i), `rake soffit vert ${i} ny < 0`).toBeLessThan(0);
      }
      for (let i = 12; i < 36; i += 1) {
        expect(Math.abs(rNorm.getX(i)), `rake fascia vert ${i} |nx| > 0.99`).toBeGreaterThan(0.99);
        expect(Math.abs(rPos.getX(i)), `rake fascia vert ${i} at ±hw`).toBeCloseTo(hw, 5);
        // East fascia (+hw) must face +X; West fascia (-hw) must face -X
        expect(Math.sign(rNorm.getX(i))).toBe(Math.sign(rPos.getX(i)));
      }

      // Flush closed pentagon gables: 3 tris per end (18 verts total), outward ±X, max y >= heightM - 0.03,
      // shoulder match at ±gd, and flush gw
      const gPos = gables.getAttribute('position');
      const gNorm = gables.getAttribute('normal');
      const gUv = gables.getAttribute('uv');
      const gUv1 = gables.getAttribute('uv1');
      expect(gPos.count).toBe(18);
      expect(gUv1.count).toBe(gUv.count);

      let maxY = -Infinity;
      let shoulderHits = 0;
      for (let i = 0; i < gPos.count; i += 1) {
        const px = gPos.getX(i);
        const py = gPos.getY(i);
        const pz = gPos.getZ(i);
        maxY = Math.max(maxY, py);
        expect(Math.abs(px)).toBeCloseTo(gw, 5);
        expect(Math.abs(gNorm.getX(i))).toBeGreaterThan(0.99);
        expect(Math.sign(gNorm.getX(i))).toBe(Math.sign(px));
        if (Math.abs(Math.abs(pz) - gd) < 1e-4 && py > 0) {
          expect(py).toBeCloseTo(expectedShoulderH, 5);
          shoulderHits += 1;
        }
      }
      expect(maxY).toBeGreaterThanOrEqual(heightM - 0.03);
      expect(shoulderHits).toBeGreaterThanOrEqual(6);
    } finally {
      slopes.dispose();
      gables.dispose();
      rakeSoffitAndFascia.dispose();
    }
  });

  it('transforms arched window half-cylinder cleanly above the header bar for outSign = +1 and -1', () => {
    const winW = 1.2;
    const winH = 1.24;

    for (const outSign of [1, -1] as const) {
      const xf = computeArchedWindowLocalTransform(winW, winH, outSign);
      const euler = new THREE.Euler(xf.euler[0], xf.euler[1], xf.euler[2], 'XYZ');
      const quat = new THREE.Quaternion().setFromEuler(euler);
      const pos = new THREE.Vector3(xf.position[0], xf.position[1], xf.position[2]);
      const scale = new THREE.Vector3(xf.scale[0], xf.scale[1], xf.scale[2]);
      const matrix = new THREE.Matrix4().compose(pos, quat, scale);

      // Determinant of rotation must be +1 (proper rotation, no winding inversion)
      const rotMat = new THREE.Matrix4().makeRotationFromQuaternion(quat);
      expect(rotMat.determinant()).toBeCloseTo(1, 6);

      const geo = new THREE.CylinderGeometry(
        xf.radius,
        xf.radius,
        xf.archDepth,
        12,
        1,
        false,
        0,
        Math.PI,
      );
      try {
        geo.applyMatrix4(matrix);
        const attr = geo.getAttribute('position');
        let xMin = Infinity;
        let xMax = -Infinity;
        let yMin = Infinity;
        let yMax = -Infinity;
        let zMin = Infinity;
        let zMax = -Infinity;
        for (let i = 0; i < attr.count; i += 1) {
          xMin = Math.min(xMin, attr.getX(i));
          xMax = Math.max(xMax, attr.getX(i));
          yMin = Math.min(yMin, attr.getY(i));
          yMax = Math.max(yMax, attr.getY(i));
          zMin = Math.min(zMin, attr.getZ(i));
          zMax = Math.max(zMax, attr.getZ(i));
        }

        const xSpan = xMax - xMin;
        const zSpan = zMax - zMin;
        const expectedYMax = winH * 0.5 + 0.03 + 0.55 * winW * 0.52;

        expect(xSpan).toBeCloseTo(winW * 1.04, 2);
        expect(yMin).toBeGreaterThanOrEqual(winH * 0.5);
        expect(yMax).toBeCloseTo(expectedYMax, 3);
        expect(zSpan).toBeLessThanOrEqual(WALL_THICK + 0.05);
      } finally {
        geo.dispose();
      }
    }
  });

  it('fills enclosed atrium holes in layout_12/layout_13 only, keeps L08/L09/L14/L29 open, and seats chimneys inside hip slope', () => {
    const byId = (id: string) => HOUSE_LAYOUTS.find((l) => l.id === id)!;
    const minTx = 10;
    const minTy = 20;

    // L12 and L13 fill strictly enclosed courtyard hole at relative (2, 2)
    for (const id of ['layout_12', 'layout_13'] as const) {
      const layout = byId(id);
      const maxTx = minTx + layout.width - 1;
      const maxTy = minTy + layout.height - 1;
      const orig = makeLayoutSampler(layout, minTx, minTy);
      const filled = fillEnclosedFootprintHoles(minTx, minTy, maxTx, maxTy, orig);

      expect(orig(minTx + 2, minTy + 2)).toBe(false);
      expect(filled(minTx + 2, minTy + 2), `${id} atrium (2,2) filled`).toBe(true);
      expect(filled(minTx - 1, minTy)).toBe(false);

      const roofRects = decomposeOccupiedRects(minTx, minTy, maxTx, maxTy, filled);
      expect(roofRects, `${id} becomes rectangular for roof`).toHaveLength(1);

      // Original predicate stays untouched for walls, ceilings, downspouts, plinths, and chimney placement
      const occupiedRects = decomposeOccupiedRects(minTx, minTy, maxTx, maxTy, orig);
      expect(occupiedRects.length).toBeGreaterThan(1);

      const minX = (minTx - 0.5) * TILE_WORLD_SIZE;
      const maxX = (maxTx + 0.5) * TILE_WORLD_SIZE;
      const minZ = (minTy - 0.5) * TILE_WORLD_SIZE;
      const maxZ = (maxTy + 0.5) * TILE_WORLD_SIZE;
      const widthM = maxX - minX;
      const depthM = maxZ - minZ;
      const centerX = (minX + maxX) * 0.5;
      const centerZ = (minZ + maxZ) * 0.5;
      const roofMinY = 3.2;

      const chPos = resolveChimneyPosition({
        occupiedRects,
        centerWorldX: centerX,
        centerWorldZ: centerZ,
        widthM,
        depthM,
        isRectangular: false,
      });

      for (const [overhang, roofH] of [
        [0.56, Math.min(2.7, Math.max(1.65, Math.min(widthM, depthM) * 0.26))],
        [0.82, Math.min(3.8, Math.max(2.3, Math.min(widthM, depthM) * 0.38))],
      ] as const) {
        const rw = widthM + overhang * 2;
        const rd = depthM + overhang * 2;
        const slopeH = computeRectangularHipRoofHeightAt(
          chPos.x,
          chPos.z,
          centerX,
          centerZ,
          rw,
          rd,
          roofH,
        );
        const chY = roofMinY + slopeH + 0.35;
        const chBottom = chY - 1.55 * 0.5;
        const chTop = chY + 1.55 * 0.5;
        expect(chBottom, `${id} oh=${overhang} chimney bottom buried in slope`).toBeLessThan(
          roofMinY + slopeH,
        );
        expect(chTop, `${id} oh=${overhang} chimney top clears roof slope`).toBeGreaterThan(
          roofMinY + slopeH,
        );
      }
    }

    // Exterior cutouts in L08, L09, L14, and L29 stay open
    for (const [id, openRel] of [
      ['layout_08', [4, 0]],
      ['layout_09', [0, 0]],
      ['layout_14', [0, 3]],
      ['layout_29', [2, 3]],
    ] as const) {
      const layout = byId(id);
      const maxTx = minTx + layout.width - 1;
      const maxTy = minTy + layout.height - 1;
      const orig = makeLayoutSampler(layout, minTx, minTy);
      const filled = fillEnclosedFootprintHoles(minTx, minTy, maxTx, maxTy, orig);
      expect(filled(minTx + openRel[0], minTy + openRel[1]), `${id} cutout stays open`).toBe(false);
      const eaveRects = buildEaveRects(minTx, minTy, maxTx, maxTy, filled, 0.56);
      const wx = (minTx + openRel[0]) * TILE_WORLD_SIZE;
      const wz = (minTy + openRel[1]) * TILE_WORLD_SIZE;
      expect(eaveRects.some((r) => wx > r.minX && wx < r.maxX && wz > r.minZ && wz < r.maxZ)).toBe(
        false,
      );
    }

    // Confirm only layout_12 and layout_13 across all 30 HOUSE_LAYOUTS contain enclosed holes
    const layoutsWithHoles: string[] = [];
    for (const layout of HOUSE_LAYOUTS) {
      const orig = makeLayoutSampler(layout, minTx, minTy);
      const filled = fillEnclosedFootprintHoles(
        minTx,
        minTy,
        minTx + layout.width - 1,
        minTy + layout.height - 1,
        orig,
      );
      let foundHole = false;
      for (let ly = 0; ly < layout.height; ly += 1) {
        for (let lx = 0; lx < layout.width; lx += 1) {
          if (!orig(minTx + lx, minTy + ly) && filled(minTx + lx, minTy + ly)) {
            foundHole = true;
          }
        }
      }
      if (foundHole) layoutsWithHoles.push(layout.id);
    }
    expect(layoutsWithHoles).toEqual(['layout_12', 'layout_13']);
  });

  it('keeps v3.40.0 changelog entry intact while APP_VERSION advances to 3.41.0', () => {
    expect(APP_VERSION).toBe('3.41.0');
    expect(CHANGELOG_ENTRIES[0]?.version).toBe('3.41.0');
    const v340 = CHANGELOG_ENTRIES.find((e) => e.version === '3.40.0');
    expect(v340?.date).toBe('24/12/2026');
    const topText = `${v340?.title ?? ''} ${(v340?.highlights ?? []).join(' ')}`;
    expect(topText).toContain('Época 17');
    expect(/\p{Extended_Pictographic}|[\u2600-\u27BF]|\uFE0F|\u200D/u.test(topText)).toBe(false);
  });
});
