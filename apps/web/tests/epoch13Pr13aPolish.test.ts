import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WorldMap } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import { buildChunkBuildings3D, updateBuildingsState } from '../src/engine3d/buildingBuilder';
import { URBAN_ASPHALT_EDGE_Y } from '../src/engine3d/roadRibbonBuilder3d';
import { getSharedFountainJetMaterial } from '../src/engine3d/streetscapeBuilder3d';
import { pickFloraColor } from '../src/engine3d/treeBuilder3d';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';

const readWebFile = async (rel: string): Promise<string> => {
  const fsModuleName = 'node:fs';
  const fs = (await import(fsModuleName)) as {
    readFileSync: (path: URL, enc: string) => string;
  };
  return fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
};

describe('Epoch 13 PR 13A visual, lighting, shader & UI polish', () => {
  it('places player_home light anchor east of dividing wall (x = 13.0m) and drives cloned drywall emissive fill', () => {
    const world = new WorldMap('epoch13-pr13a-test');
    const chunk00 = world.getChunk(0, 0);
    const lib = createWorldMaterialLibrary3D(1, false);
    const built = buildChunkBuildings3D(chunk00, lib);
    const home = built.find((b) => b.id === 'player_home')!;

    expect(home).toBeDefined();
    expect(home.interiorLightAnchor).not.toBeNull();
    expect(home.interiorLightAnchor!.x).toBeGreaterThan(13.0);
    expect(home.interiorLightAnchor!.x).toBeCloseTo(14.0, 2);
    expect(home.interiorWallMat).toBeDefined();
    expect(home.interiorWallMat).not.toBe(lib.drywall);
    expect(home.interiorWallMat!.emissive.getHex()).toBe(0xffe4bd);

    updateBuildingsState([home], {
      activeBuildingId: 'player_home',
      isIsometric: true,
      openDoors: new Set(),
      lockedDoors: new Set(),
      litRooms: new Set(['player_home:living_room']),
      lightsOnFactor: 1,
      dt: 0.016,
    });
    expect(home.interiorWallMat!.emissiveIntensity).toBeCloseTo(0.16, 4);

    updateBuildingsState([home], {
      activeBuildingId: 'player_home',
      isIsometric: true,
      openDoors: new Set(),
      lockedDoors: new Set(),
      litRooms: new Set(),
      lightsOnFactor: 1,
      dt: 0.016,
    });
    expect(home.interiorWallMat!.emissiveIntensity).toBe(0);

    home.interiorWallMat!.dispose();
    lib.dispose();
  });

  it('keeps blossomMap shader parity, cherry blossom palette, and shared fountainJetMat', async () => {
    const lib = createWorldMaterialLibrary3D(1, false);
    expect(lib.foliageBlossom.normalMap).toBe(lib.foliageOpaque.normalMap);
    expect(lib.foliageBlossom.roughnessMap).toBe(lib.foliageOpaque.roughnessMap);
    expect(lib.foliageBlossom.vertexColors).toBe(lib.foliageOpaque.vertexColors);
    expect(lib.foliageBlossom.aoMapIntensity).toBeCloseTo(0.25, 3);
    lib.dispose();

    const texSrc = await readWebFile('src/engine3d/worldTextures.ts');
    expect(texSrc).toContain('export function generateBlossomMap');
    expect(texSrc).toContain('const lum = 228 + Math.floor(rng() * 28);');

    const treeSrc = await readWebFile('src/engine3d/treeBuilder3d.ts');
    expect(treeSrc).toContain('blossomWarmTint');
    expect(treeSrc).toContain('colors[i * 3] = shade * 1.04;');
    expect(treeSrc).toContain('colors[i * 3 + 1] = shade * 0.95;');

    const cherryHexes = new Set([0xffa8c2, 0xffbfd0, 0xf7b2c6, 0xf4ce63, 0xff9fba]);
    for (let i = 0; i < 20; i += 1) {
      expect(cherryHexes.has(pickFloraColor('flowering_tree', i, i * 7))).toBe(true);
    }

    const jetA = getSharedFountainJetMaterial();
    const jetB = getSharedFountainJetMaterial();
    expect(jetA).toBe(jetB);
    expect(jetA).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(jetA.userData.shared).toBe(true);
  });

  it('applies EMBER_VERT near fade 1.8..3.4, thin sparks, grassCornerLeg 1.7m, urban seam alignment, and opaque disabled context pill', async () => {
    const particlesSrc = await readWebFile('src/engine3d/particles3d.ts');
    expect(particlesSrc).toContain('smoothstep(1.8, 3.4, camDist)');
    expect(particlesSrc).toContain('Math.min(0.026, Math.max(0.014, size * 0.036))');
    expect(particlesSrc).toContain('vl[o4 + 3] = 0.10;');

    const syncSrc = await readWebFile('src/engine3d/entitySync3d.ts');
    expect(syncSrc).toContain('a.x + cosH * fpFwd');
    expect(syncSrc).toContain('isFpCar ? 0.42 : 0.7');

    const terrainSrc = await readWebFile('src/engine3d/terrainBuilder.ts');
    expect(terrainSrc).toContain('const grassCornerLeg = cornerLeg;');
    expect(terrainSrc).toContain('const cornerLeg = TILE_WORLD_SIZE * 0.5;');

    const modalCss = await readWebFile('src/styles/modals-core.css');
    expect(modalCss).toMatch(/\.context-pill:disabled\s*\{[^}]*opacity:\s*1;/);
    expect(modalCss).toMatch(/\.context-pill:disabled\s*\{[^}]*rgba\(20,\s*22,\s*29,\s*0\.90\)/);
    expect(modalCss).toMatch(/@media \(min-width:\s*601px\)[\s\S]*?\.context-action-bar\.driving-offset/);

    const coastSrc = await readWebFile('src/engine3d/coastalProps3d.ts');
    expect(coastSrc).toContain('const driftZs = [16, 44, 54, 62, 86, 96, 152, 208, 258];');
    expect(coastSrc).toContain('z += 5.0');

    const roadSrc = await readWebFile('src/engine3d/roadRibbonBuilder3d.ts');
    expect(roadSrc).toContain('target.addWorldUvRibbonRowPair(');
    expect(roadSrc).toContain('urbanCrownA = a.nearIntersection ? 0 : 0.006');
    expect(URBAN_ASPHALT_EDGE_Y).toBeCloseTo(0.01, 4);

    const doorSrc = await readWebFile('src/engine3d/buildingBuilder.ts');
    expect(doorSrc).toContain('darkenHex(doorHex, 0.78)');
    expect(doorSrc).toContain('peepRingGeo');
    expect(doorSrc).toContain('keyBossGeo');
    expect(doorSrc).toContain('leverGeo');
  });

  it('keeps v3.35.0 changelog entry intact while APP_VERSION advances to 3.40.0', () => {
    expect(APP_VERSION).toBe('3.40.0');
    expect(CHANGELOG_ENTRIES[0]?.version).toBe('3.40.0');
    const e13Entry = CHANGELOG_ENTRIES.find((e) => e.version === '3.35.0');
    expect(e13Entry?.date).toBe('24/12/2026');
    const text = `${e13Entry?.title ?? ''} ${(e13Entry?.highlights ?? []).join(' ')}`;
    expect(text).toContain('Época 12');
    expect(/\p{Extended_Pictographic}/u.test(text)).toBe(false);
  });
});
