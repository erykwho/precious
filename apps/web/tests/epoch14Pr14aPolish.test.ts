import { isValidElement } from 'react';
import { describe, expect, it } from 'vitest';
import { WorldMap, getFixedWorld } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import { buildChunkBuildings3D } from '../src/engine3d/buildingBuilder';
import { resolveBuildingGeometryData } from '../src/engine3d/buildingExteriorExtras';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';
import { getWeatherBadgeMeta, isNightHour } from '../src/ui/Hud';
import { IconCloud, IconMoon, IconRain, IconStorm, IconSun } from '../src/ui/icons';

const readWebFile = async (rel: string): Promise<string> => {
  const fsModuleName = 'node:fs';
  const fs = (await import(fsModuleName)) as {
    readFileSync: (path: URL, enc: string) => string;
  };
  return fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
};

describe('Epoch 14 PR 14A — quality log, HUD moon, shader prewarm, cutout walls & polish', () => {
  it('renders moon glyph only for clear nights (18:00-05:59) and leaves rain/storm/overcast unchanged', () => {
    expect(isNightHour(12)).toBe(false);
    expect(isNightHour(17)).toBe(false);
    expect(isNightHour(18)).toBe(true);
    expect(isNightHour(22)).toBe(true);
    expect(isNightHour(23)).toBe(true);
    expect(isNightHour(3)).toBe(true);
    expect(isNightHour(5)).toBe(true);
    expect(isNightHour(6)).toBe(false);

    // Day clear (12:00 & 17:59 -> hour 17)
    for (const hour of [6, 12, 17]) {
      const meta = getWeatherBadgeMeta('clear', hour);
      expect(meta.label).toBe('Ensolarado');
      expect(meta.className).toBe('weather-clear');
      expect(isValidElement(meta.icon) && meta.icon.type === IconSun).toBe(true);
    }

    // Night clear (18:00, 22:32, 23:15, 03:00)
    for (const hour of [18, 22, 23, 3]) {
      const meta = getWeatherBadgeMeta('clear', hour);
      expect(meta.label).toBe('Noite limpa');
      expect(meta.className).toBe('weather-clear-night');
      expect(isValidElement(meta.icon) && meta.icon.type === IconMoon).toBe(true);
    }

    // Rain / storm / overcast unchanged regardless of hour
    for (const hour of [12, 23]) {
      const overcast = getWeatherBadgeMeta('overcast', hour);
      expect(overcast.label).toBe('Nublado');
      expect(overcast.className).toBe('weather-overcast');
      expect(isValidElement(overcast.icon) && overcast.icon.type === IconCloud).toBe(true);

      const rain = getWeatherBadgeMeta('rain', hour);
      expect(rain.label).toBe('Chuva');
      expect(rain.className).toBe('weather-rain');
      expect(isValidElement(rain.icon) && rain.icon.type === IconRain).toBe(true);

      const storm = getWeatherBadgeMeta('storm', hour);
      expect(storm.label).toBe('Tempestade');
      expect(storm.className).toBe('weather-storm');
      expect(isValidElement(storm.icon) && storm.icon.type === IconStorm).toBe(true);
    }
  });

  it('classifies recessed cutout walls of non-rectangular L/U/T houses as exterior (never drywall)', () => {
    const fixed = getFixedWorld();
    const W = fixed.width;
    const cutoutHouses = fixed.buildings.filter((fp) => {
      if (fp.kind !== 'neighbor_house') return false;
      for (let ty = fp.minTy; ty <= fp.maxTy; ty += 1) {
        for (let tx = fp.minTx; tx <= fp.maxTx; tx += 1) {
          const idx = ty * W + tx;
          if (fixed.buildingGrid[idx]?.id === fp.id && fixed.interiorGrid[idx] === 0) {
            return true;
          }
        }
      }
      return false;
    });

    expect(cutoutHouses.length).toBeGreaterThan(0);

    for (const fp of cutoutHouses) {
      const geom = resolveBuildingGeometryData(fp);
      let checkedCutoutEdges = 0;
      for (const e of geom.edges) {
        const idxA =
          e.side === 'north' ? (e.ty - 1) * W + e.tx : e.ty * W + (e.tx - 1);
        const idxB = e.ty * W + e.tx;
        const aIsInterior = fixed.interiorGrid[idxA] === 1 && fixed.buildingGrid[idxA]?.id === fp.id;
        const bIsInterior = fixed.interiorGrid[idxB] === 1 && fixed.buildingGrid[idxB]?.id === fp.id;
        expect(e.inA).toBe(aIsInterior);
        expect(e.inB).toBe(bIsInterior);
        expect(e.isInterior).toBe(aIsInterior && bIsInterior);
        // Any wall bordering a bbox cutout tile (buildingGrid === fp, interiorGrid === 0) must be exterior!
        const aIsCutout = fixed.buildingGrid[idxA]?.id === fp.id && fixed.interiorGrid[idxA] === 0;
        const bIsCutout = fixed.buildingGrid[idxB]?.id === fp.id && fixed.interiorGrid[idxB] === 0;
        if (aIsCutout || bIsCutout) {
          expect(e.isInterior).toBe(false);
          checkedCutoutEdges += 1;
        }
      }
      expect(checkedCutoutEdges).toBeGreaterThan(0);
    }

    // Also verify the first cutout house builds cleanly with exterior shadow-casting wall geometry
    const sample = cutoutHouses[0]!;
    const cx = Math.floor(sample.minTx / 24);
    const cy = Math.floor(sample.minTy / 24);
    const world = new WorldMap('epoch14-cutout-test');
    const chunk = world.getChunk(cx, cy);
    const lib = createWorldMaterialLibrary3D(1, false);
    const built = buildChunkBuildings3D(chunk, lib);
    const builtSample = built.find((b) => b.id === sample.id);
    expect(builtSample).toBeDefined();
    lib.dispose();
  });

  it('closes all 4 prewarm archetypes, smooths beams/headlands, aligns curbs, updates UI CSS & organic planters', async () => {
    const prewarmSrc = await readWebFile('src/engine3d/sceneBreakdown3d.ts');
    expect(prewarmSrc).toContain('tempAwningMat');
    expect(prewarmSrc).toContain('tempSignFaceMat');
    expect(prewarmSrc).toContain('tempCeilMat');
    expect(prewarmSrc).toContain('getSharedFountainJetMaterial()');
    expect(prewarmSrc).toContain('tempAwningMat?.dispose()');
    expect(prewarmSrc).toContain('tempSignFaceMat?.dispose()');
    expect(prewarmSrc).toContain('tempCeilMat?.dispose()');
    expect(prewarmSrc).toContain('renderer.shadowMap.render([lighting.sunLight], scene, camera)');
    expect(prewarmSrc).not.toContain('getSharedFountainJetMaterial()?.dispose()');

    const vehicleSrc = await readWebFile('src/engine3d/vehicleAssets3d.ts');
    expect(vehicleSrc).toContain('CylinderGeometry(0.11, 1.65, beamLen, 32, 1, true)');
    expect(vehicleSrc).toContain('smoothstep(0.08, 0.92, abs(dot(normalize(vNormalView), normalize(vViewDir))))');

    const coastSrc = await readWebFile('src/engine3d/coastalProps3d.ts');
    expect(coastSrc).toContain('ConeGeometry(8.5, beamLen, 32, 1, true)');

    const cockpitSrc = await readWebFile('src/engine3d/cockpitRig3d.ts');
    expect(cockpitSrc).toContain('new THREE.Vector3(-0.38, 0.48, -0.22)');

    const hudCss = await readWebFile('src/styles/tokens-and-hud.css');
    expect(hudCss).toMatch(/\.weather-clear-night\s*\{[^}]*color:\s*#c8d8f0;/);

    const modalsCss = await readWebFile('src/styles/modals-core.css');
    expect(modalsCss).toMatch(/\.driving-lights-btn\s*\{[^}]*rgba\(18,\s*20,\s*26,\s*0\.92\)/);
    expect(modalsCss).toMatch(/\.driving-horn-btn\s*\{[^}]*rgba\(18,\s*20,\s*26,\s*0\.92\)/);
    expect(modalsCss).toMatch(/\.driving-radio-btn\s*\{[^}]*rgba\(18,\s*20,\s*26,\s*0\.92\)/);

    const socialCss = await readWebFile('src/styles/sheets-and-social.css');
    expect(socialCss).toMatch(/\.relationships-modal\s*\{[^}]*text-align:\s*left;/);
    expect(socialCss).toMatch(/\.rel-empty-filter,\s*\.rel-empty-state\s*\{[^}]*text-align:\s*center;/);
    expect(socialCss).toMatch(/\.changelog-list\s*\{[^}]*padding:\s*0\s+0\s+32px;/);
    expect(socialCss).toMatch(/\.changelog-list\s*\{[^}]*-webkit-mask-image:/);

    const terrainSrc = await readWebFile('src/engine3d/terrainBuilder.ts');
    expect(terrainSrc).toContain('const grassCornerLeg = cornerLeg;');
    expect(terrainSrc).toContain('Math.pow(localMask, 0.82)');
    expect(terrainSrc).toContain('outcropColor.multiplyScalar(1 - headlandMix * 0.16);');

    const streetSrc = await readWebFile('src/engine3d/streetscapeBuilder3d.ts');
    expect(streetSrc).toContain('pBlossomBud(0.024)');
    expect(streetSrc).toContain('0xf2ead9, 0xc97b68, 0x9c8cb8, 0xd9a84e');

    const bbSrc = await readWebFile('src/engine3d/buildingBuilder.ts');
    expect(bbSrc).toContain('fixed.interiorGrid[idx] === 1 && fixed.buildingGrid[idx]?.id === fp.id');

    const beeSrc = await readWebFile('src/engine3d/buildingExteriorExtras.ts');
    expect(beeSrc).toContain('fixed.interiorGrid[idx] === 1 && fixed.buildingGrid[idx]?.id === fp.id');
  });

  it('bumps APP_VERSION to 3.36.0 with emoji-free accented Pt-BR changelog entry', () => {
    expect(APP_VERSION).toBe('3.36.0');
    expect(CHANGELOG_ENTRIES[0]?.version).toBe('3.36.0');
    expect(CHANGELOG_ENTRIES[0]?.date).toBe('24/12/2026');
    const text = `${CHANGELOG_ENTRIES[0]?.title ?? ''} ${(CHANGELOG_ENTRIES[0]?.highlights ?? []).join(' ')}`;
    expect(text).toContain('Época 13');
    expect(/\p{Extended_Pictographic}/u.test(text)).toBe(false);
  });
});
