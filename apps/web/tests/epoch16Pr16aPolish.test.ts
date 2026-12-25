import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { HOUSE_LAYOUTS } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import { resolveResidentialDownspouts } from '../src/engine3d/buildingExteriorExtras';
import { createCharacterAssetLibrary3D } from '../src/engine3d/characterAssets';
import {
  buildEyebrowsGeometry,
  buildNeckGeometry,
  buildSculptedHeadGeometry,
} from '../src/engine3d/characterGeometry';
import { getSharedFurnitureMaterials } from '../src/engine3d/furnitureBuilder3d';
import { prewarmSceneShaders } from '../src/engine3d/sceneBreakdown3d';
import { getSharedFountainJetMaterial } from '../src/engine3d/streetscapeBuilder3d';
import { TILE_WORLD_SIZE } from '../src/engine3d/worldCoords';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';

const readWebFile = async (rel: string): Promise<string> => {
  const fsModuleName = 'node:fs';
  const fs = (await import(/* @vite-ignore */ fsModuleName)) as {
    readFileSync: (path: URL, enc: string) => string;
  };
  return fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
};

describe('Epoch 16 PR 16A — surgical prewarm, external downspouts, character polish & v3.38.0 changelog', () => {
  it('registers fountain jet, buzz hair, pastryGlass & posScreen in prewarmSceneShaders before renderer.compile', async () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const matLib = createWorldMaterialLibrary3D(1, false);
    const charAssets = createCharacterAssetLibrary3D();
    const expectedFountainMat = getSharedFountainJetMaterial();
    const expectedBuzzMat = charAssets.getHairMat(0x2c221b, true);
    const expectedFurnMats = getSharedFurnitureMaterials(matLib);

    const compiledMaterials = new Set<THREE.Material>();
    const fakeRenderer = {
      getRenderTarget: () => null,
      setRenderTarget: vi.fn(),
      compile: vi.fn((sc: THREE.Scene) => {
        sc.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const mat = obj.material;
            if (!Array.isArray(mat)) {
              compiledMaterials.add(mat);
            }
          }
        });
      }),
    } as unknown as THREE.WebGLRenderer;

    try {
      prewarmSceneShaders({
        renderer: fakeRenderer,
        scene,
        camera,
        matLib,
        vehicleAssets: null,
        charAssets,
        playerCarRig: null,
        carCockpitRig: null,
        lighting: null,
        coastalOcean: null,
        allStreetscapes: [],
        allBuildings: [],
        postProcessing: null,
        graphicsQuality: 'low',
        ensureMirrorTarget: () => false,
        mirrorState: { rt: null, cam: null } as never,
      });

      expect(fakeRenderer.compile).toHaveBeenCalled();
      expect(compiledMaterials.has(expectedFountainMat)).toBe(true);
      expect(compiledMaterials.has(expectedBuzzMat)).toBe(true);
      expect(compiledMaterials.has(expectedFurnMats.pastryGlass)).toBe(true);
      expect(compiledMaterials.has(expectedFurnMats.posScreen)).toBe(true);

      const rendererSrc = await readWebFile('src/engine3d/ThreeWorldRenderer.ts');
      expect(rendererSrc).toContain(
        "depthWrite: false,\n            side: THREE.FrontSide,\n            polygonOffset: true,",
      );
    } finally {
      charAssets.dispose();
      matLib.dispose();
    }
  });

  it('places residential downspouts strictly outside ±0.12m corner trim posts and skips unoccupied L/U/T cutouts', () => {
    const checkLayout = (id: string, expectedCorners: number) => {
      const layout = HOUSE_LAYOUTS.find((l) => l.id === id)!;
      expect(layout, id).toBeDefined();
      const minTx = 10;
      const minTy = 20;
      const maxTx = minTx + layout.width - 1;
      const minX = (minTx - 0.5) * TILE_WORLD_SIZE;
      const maxX = (maxTx + 0.5) * TILE_WORLD_SIZE;
      const minZ = (minTy - 0.5) * TILE_WORLD_SIZE;
      const isInBuilding = (tx: number, ty: number) => {
        const lx = tx - minTx;
        const ly = ty - minTy;
        if (ly < 0 || ly >= layout.mask.length || lx < 0 || lx >= layout.width) return false;
        return layout.mask[ly]?.[lx] === '#';
      };

      const downspouts = resolveResidentialDownspouts({
        fp: { minTx, maxTx, minTy },
        minX,
        maxX,
        minZ,
        wallH: 3.1,
        overhang: 0.56,
        isInBuilding,
      });

      expect(downspouts, `corner count for ${id}`).toHaveLength(expectedCorners);
      for (const ds of downspouts) {
        // Must sit on an occupied corner tile
        expect(isInBuilding(ds.cornerTx, ds.cornerTy)).toBe(true);
        // Cylinder & strap X bounds must clear the ±0.12m corner trim post completely
        const innerDistX = Math.abs(ds.pipeX - ds.cornerX) - ds.strapW * 0.5;
        expect(innerDistX).toBeGreaterThan(0.12);
        // Pipe must sit outside the exterior north wall outer face (minZ - 0.09)
        const wallOuterZ = minZ - 0.09;
        expect(ds.pipeZ + ds.pipeRadius).toBeLessThan(wallOuterZ);
        // Kick-out spout projects outward away from foundation
        expect(ds.kickOutZ).toBeLessThan(ds.pipeZ);
      }
    };

    // Rectangular 5x5 -> both north corners
    checkLayout('layout_05', 2);
    // L-shaped west ('###..') -> NW only (NE cutout skipped!)
    checkLayout('layout_08', 1);
    // L-shaped east ('..###') -> NE only (NW cutout skipped!)
    checkLayout('layout_09', 1);
    // U-shaped ('#####', ...) -> both north corners
    checkLayout('layout_13', 2);
    // T-shaped ('#####', ...) -> both north corners
    checkLayout('layout_14', 2);
    // North-recessed ('.###.') -> zero floating elbows!
    checkLayout('layout_16', 0);
  });

  it('keeps head skin material zero-fork and refines character close-up geometry safely', () => {
    const assets = createCharacterAssetLibrary3D();
    try {
      const headSkin = assets.getHeadSkinMat(0xdca37c);
      const bodySkin = assets.getSkinMat(0xdca37c);
      const defaultMat = new THREE.MeshStandardMaterial();
      const defaultKey = defaultMat.customProgramCacheKey();
      defaultMat.dispose();

      expect(headSkin.vertexColors).toBe(false);
      expect(headSkin.emissiveMap).toBeNull();
      expect(headSkin.customProgramCacheKey()).toBe(defaultKey);
      expect(headSkin.customProgramCacheKey()).toBe(bodySkin.customProgramCacheKey());

      const head = buildSculptedHeadGeometry('average', 1);
      const brows = buildEyebrowsGeometry('average');
      const neck = buildNeckGeometry('average', 1);
      try {
        expect(head.getAttribute('uv')).toBeDefined();
        expect(brows.getAttribute('position').count).toBeGreaterThan(150);
        expect(neck.getAttribute('position').count).toBeGreaterThan(30);
      } finally {
        head.dispose();
        brows.dispose();
        neck.dispose();
      }
    } finally {
      assets.dispose();
    }
  });

  it('bumps APP_VERSION to 3.38.0 with emoji-free Pt-BR changelog and fixes v3.37.0 wording nit', () => {
    expect(APP_VERSION).toBe('3.38.0');
    expect(CHANGELOG_ENTRIES[0]?.version).toBe('3.38.0');
    expect(CHANGELOG_ENTRIES[0]?.date).toBe('24/12/2026');
    const topText = `${CHANGELOG_ENTRIES[0]?.title ?? ''} ${(CHANGELOG_ENTRIES[0]?.highlights ?? []).join(' ')}`;
    expect(topText).toContain('Época 15');
    expect(/\p{Extended_Pictographic}|[\u2600-\u27BF]|\uFE0F|\u200D/u.test(topText)).toBe(false);

    const v337 = CHANGELOG_ENTRIES.find((e) => e.version === '3.37.0');
    const v337Text = (v337?.highlights ?? []).join(' ');
    expect(v337Text).toContain('entre os comandos P e v');
    expect(v337Text).not.toContain('pedais P e v');
  });
});
