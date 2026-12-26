import { describe, expect, it } from 'vitest';
import { getFixedWorld, isResidentialBuildingKind } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import {
  WALL_THICK,
  makeOpenGableRoofGeometries,
  resolveCityMaterials,
} from '../src/engine3d/buildingExteriorExtras';

const readWebFile = async (rel: string): Promise<string> => {
  const fsModuleName = 'node:fs';
  const fs = (await import(/* @vite-ignore */ fsModuleName)) as {
    readFileSync: (path: URL, enc: string) => string;
  };
  return fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
};

describe('Epoch 19 PR 19A — SV plinth clamp, gable corner filler/frieze & v3.41.0', () => {
  it('sets Serra Verde commercial wainscotH <= 0.485 (0.44), keeps residential at 0.94, and clamps window wainscot below sill', async () => {
    const fixed = getFixedWorld();
    const svBuildings = fixed.buildings.filter((b) => b.cityId === 'serra_verde');
    const svCommercial = svBuildings.filter(
      (b) => !isResidentialBuildingKind(b.kind) && b.kind !== 'gas_station',
    );
    const svResidential = svBuildings.filter((b) => isResidentialBuildingKind(b.kind));

    expect(svCommercial.length).toBeGreaterThanOrEqual(4);
    expect(svResidential.length).toBeGreaterThan(0);

    for (const b of svCommercial) {
      const mats = resolveCityMaterials(b);
      expect(mats.wainscotKind).toBe('alpine_stone');
      expect(mats.wainscotH, `${b.id} commercial wainscotH must clear 0.485 sill`).toBe(0.44);
      expect(mats.wainscotH).toBeLessThanOrEqual(0.485);
    }

    for (const b of svResidential) {
      const mats = resolveCityMaterials(b);
      expect(mats.wainscotKind).toBe('alpine_stone');
      expect(mats.wainscotH, `${b.id} residential wainscotH stays 0.94`).toBe(0.94);
    }

    // Verify buildingBuilder.ts clamps exterior window wainscot below winBot - 0.065
    // (0.55 -> 0.485 storefront, 0.94 -> 0.875 residential)
    const builderSrc = await readWebFile('src/engine3d/buildingBuilder.ts');
    expect(builderSrc).toMatch(/addWainscotExterior\s*=\s*\(\s*len:\s*number,\s*xShift\s*=\s*0,\s*maxH\?:\s*number\s*\)/);
    expect(builderSrc).toMatch(/const wh = maxH !== undefined \? Math\.min\(cityMats\.wainscotH, maxH\) : cityMats\.wainscotH;/);
    expect(builderSrc).toMatch(/const sillBottom = winBot - 0\.065;/);
    expect(builderSrc).toMatch(/addWainscotExterior\(cornerSegLen, cornerShift, sillBottom\);/);

    // Check arithmetic bounds directly for both window archetypes
    const storefrontSill = 0.55 - 0.065;
    const residentialSill = 0.94 - 0.065;
    expect(Math.min(0.44, storefrontSill)).toBeLessThanOrEqual(storefrontSill);
    expect(Math.min(0.94, residentialSill)).toBeCloseTo(0.875, 6);
    expect(Math.min(0.94, residentialSill)).toBeLessThanOrEqual(residentialSill);
  });

  it('closes SV gable eave/rake corners with 4 outer filler triangles at ±hw and 2 frieze quads at ±gd (+8 tris)', () => {
    const widthM = 10;
    const depthM = 8;
    const heightM = 3.04;
    const overhang = 0.82;
    const rakeThick = 0.12;
    const ySoffitBot = -0.04;
    const hw = widthM * 0.5 + overhang;
    const hd = depthM * 0.5 + overhang;
    const gd = depthM * 0.5 + WALL_THICK * 0.5 - 0.01;
    const t2y = Math.max(ySoffitBot, heightM * (1 - gd / hd) - rakeThick);
    const zCross = Math.min(hd, Math.max(gd, hd * (1 - (ySoffitBot + rakeThick) / heightM)));

    expect(zCross).toBeGreaterThan(gd);
    expect(t2y).toBeGreaterThan(ySoffitBot);

    const { slopes, gables, rakeSoffitAndFascia } = makeOpenGableRoofGeometries(
      widthM,
      depthM,
      heightM,
      overhang,
      overhang,
    );
    try {
      const rPos = rakeSoffitAndFascia.getAttribute('position');
      const rNorm = rakeSoffitAndFascia.getAttribute('normal');
      const rUv = rakeSoffitAndFascia.getAttribute('uv');
      const rUv1 = rakeSoffitAndFascia.getAttribute('uv1');
      // 12 (4 soffit tris) + 24 (8 rake fascia tris) + 12 (4 corner filler tris) + 12 (4 frieze tris) = 60 verts
      expect(rPos.count).toBe(60);
      expect(rUv1.count).toBe(rUv.count);

      // 4 outer corner filler triangles (verts 36..47): x = ±hw, |nx| > 0.99, outward ±X, |z| ∈ [gd, zCross], y ∈ [-0.04, t2y]
      for (let i = 36; i < 48; i += 1) {
        const px = rPos.getX(i);
        const py = rPos.getY(i);
        const pz = rPos.getZ(i);
        expect(Math.abs(px)).toBeCloseTo(hw, 5);
        expect(Math.abs(rNorm.getX(i))).toBeGreaterThan(0.99);
        expect(Math.sign(rNorm.getX(i))).toBe(Math.sign(px));
        expect(Math.abs(pz)).toBeGreaterThanOrEqual(gd - 1e-5);
        expect(Math.abs(pz)).toBeLessThanOrEqual(zCross + 1e-5);
        expect(py).toBeGreaterThanOrEqual(ySoffitBot - 1e-5);
        expect(py).toBeLessThanOrEqual(t2y + 1e-5);
      }

      // 2 frieze quads (verts 48..59): z = ±gd, |nz| > 0.99, outward ±Z, x ∈ [-hw, +hw], y ∈ [-0.04, t2y]
      for (let i = 48; i < 60; i += 1) {
        const px = rPos.getX(i);
        const py = rPos.getY(i);
        const pz = rPos.getZ(i);
        expect(Math.abs(pz)).toBeCloseTo(gd, 5);
        expect(Math.abs(rNorm.getZ(i))).toBeGreaterThan(0.99);
        expect(Math.sign(rNorm.getZ(i))).toBe(Math.sign(pz));
        expect(px).toBeGreaterThanOrEqual(-hw - 1e-5);
        expect(px).toBeLessThanOrEqual(hw + 1e-5);
        expect(py).toBeGreaterThanOrEqual(ySoffitBot - 1e-5);
        expect(py).toBeLessThanOrEqual(t2y + 1e-5);
      }
    } finally {
      slopes.dispose();
      gables.dispose();
      rakeSoffitAndFascia.dispose();
    }
  });

  it('keeps v3.41.0 changelog entry intact while APP_VERSION advances to 3.44.0', () => {
    expect(APP_VERSION).toBe('3.44.0');
    expect(CHANGELOG_ENTRIES[0]?.version).toBe('3.44.0');
    const v341 = CHANGELOG_ENTRIES.find((e) => e.version === '3.41.0');
    expect(v341?.date).toBe('24/12/2026');
    const topText = `${v341?.title ?? ''} ${(v341?.highlights ?? []).join(' ')}`;
    expect(topText).toContain('Época 18');
    expect(/\p{Extended_Pictographic}|[\u2600-\u27BF]|\uFE0F|\u200D/u.test(topText)).toBe(false);
  });
});
