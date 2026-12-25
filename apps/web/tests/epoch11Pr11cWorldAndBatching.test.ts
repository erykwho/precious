import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generatePlayerAppearance } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import { createCharacterAssetLibrary3D } from '../src/engine3d/characterAssets';
import {
  createCharacterRig3D,
  disposeCharacterRig3D,
} from '../src/engine3d/characterBuilder3d';
import { CoastalOcean3D } from '../src/engine3d/coastalOcean3d';
import { scalePlankUvs } from '../src/engine3d/coastalProps3d';
import {
  NPC_LOD1_ENTER_DESKTOP_M,
  NPC_LOD1_ENTER_TIGHT_M,
  NPC_LOD2_ENTER_DESKTOP_M,
  NPC_LOD2_ENTER_TIGHT_M,
} from '../src/engine3d/entitySync3d';
import { MaterialGeometryBatcher, composeBoxMatrix } from '../src/engine3d/geometryBatch';
import { VEHICLE_LOD0_ENTER_M, VEHICLE_LOD1_ENTER_M } from '../src/engine3d/perfScheduler';
import { ROAD_SECTOR_GRID } from '../src/engine3d/roadRibbonBuilder3d';
import { createSkyMood, evaluateSkyMood } from '../src/engine3d/skyDome3d';
import { buildFastPineGeo } from '../src/engine3d/treeBuilder3d';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';

describe('Epoch 11 PR 11C — world craft, shader stability & lossless batching', () => {
  it('replaces standalone pier PointLights with pooled pierLightAnchors inside CoastalOcean3D', () => {
    const lib = createWorldMaterialLibrary3D(1, false);
    const ocean = new CoastalOcean3D(lib.untexturedVertexColor);

    let lightCount = 0;
    ocean.group.traverse((obj) => {
      if ((obj as THREE.Light).isLight) {
        lightCount += 1;
      }
    });
    expect(lightCount).toBe(0);

    const anchors = ocean.getPierLightAnchors();
    expect(anchors.length).toBe(2);
    for (const a of anchors) {
      expect(Number.isFinite(a.x)).toBe(true);
      expect(Number.isFinite(a.y)).toBe(true);
      expect(Number.isFinite(a.z)).toBe(true);
      expect(a.x).toBeGreaterThan(580);
    }

    ocean.dispose();
    lib.dispose();
  });

  it('uses 2x2 road macro-quadrants and tighter vehicle/NPC LOD hysteresis constants', () => {
    expect(ROAD_SECTOR_GRID).toBe(2);
    expect(VEHICLE_LOD0_ENTER_M).toBe(12);
    expect(VEHICLE_LOD1_ENTER_M).toBe(17);
    expect(NPC_LOD1_ENTER_DESKTOP_M).toBe(7.5);
    expect(NPC_LOD2_ENTER_DESKTOP_M).toBe(10.0);
    expect(NPC_LOD1_ENTER_TIGHT_M).toBe(6.0);
    expect(NPC_LOD2_ENTER_TIGHT_M).toBe(8.5);
  });

  it('bakes NPC LOD2 into a single vertex-colored mesh using prewarmed lod2BodyMat', () => {
    const assets = createCharacterAssetLibrary3D();
    try {
      const styledApp = { ...generatePlayerAppearance('pr11c-lod2'), hairStyle: 'short' as const };
      const rigStyled = createCharacterRig3D(styledApp, assets, 2);
      expect(rigStyled.lod2Group.children.length).toBe(1);
      const meshStyled = rigStyled.lod2Group.children[0] as THREE.Mesh;
      expect(meshStyled.isMesh).toBe(true);
      expect(meshStyled.material).toBe(assets.lod2BodyMat);
      expect(meshStyled.geometry.getAttribute('color')).toBeDefined();
      const styledVerts = meshStyled.geometry.getAttribute('position').count;
      disposeCharacterRig3D(rigStyled);

      const buzzApp = { ...styledApp, hairStyle: 'buzz' as const };
      const rigBuzz = createCharacterRig3D(buzzApp, assets, 2);
      expect(rigBuzz.lod2Group.children.length).toBe(1);
      const meshBuzz = rigBuzz.lod2Group.children[0] as THREE.Mesh;
      expect(meshBuzz.material).toBe(assets.lod2BodyMat);
      const buzzVerts = meshBuzz.geometry.getAttribute('position').count;
      expect(styledVerts).toBeGreaterThan(buzzVerts);
      disposeCharacterRig3D(rigBuzz);
    } finally {
      assets.dispose();
    }
  });

  it('preserves vertexColors flag safety across textured vs untextured shared materials and pools 6 traffic light mats', () => {
    const lib = createWorldMaterialLibrary3D(1, false);
    try {
      expect(lib.untexturedVertexColor.vertexColors).toBe(true);
      expect(lib.road.vertexColors).toBe(false);
      expect(lib.roadRibbon.vertexColors).toBe(false);
      expect(lib.sidewalk.vertexColors).toBe(false);
      expect(lib.getFacadeMaterial('stucco', 0xf0e3cf).vertexColors).toBe(false);
      expect(lib.getRoofMaterial('terracotta', 0xb85234).vertexColors).toBe(false);

      const ew1 = lib.getTrafficLightMaterials('ew');
      const ew2 = lib.getTrafficLightMaterials('ew');
      const ns1 = lib.getTrafficLightMaterials('ns');
      expect(ew1.redMat).toBe(ew2.redMat);
      expect(ew1.yellowMat).toBe(ew2.yellowMat);
      expect(ew1.greenMat).toBe(ew2.greenMat);
      expect(ew1.redMat).not.toBe(ns1.redMat);
      expect(ew1.yellowMat).not.toBe(ns1.yellowMat);
      expect(ew1.greenMat).not.toBe(ns1.greenMat);
      expect(ew1.redMat.userData.shared).toBe(true);
      expect(ns1.greenMat.userData.shared).toBe(true);
    } finally {
      lib.dispose();
    }
  });

  it('applies vertical base contact AO only on redirected untextured vertex-color boxes', () => {
    const lib = createWorldMaterialLibrary3D(1, false);
    try {
      const batcher = new MaterialGeometryBatcher();
      batcher.enableUntexturedVertexColorBatching(lib.untexturedVertexColor);
      const m = composeBoxMatrix(new THREE.Matrix4(), 0, 1, 0);
      batcher.appendBoxFaces({
        w: 0.24,
        h: 2.0,
        d: 0.24,
        matrix: m,
        materials: lib.stoneTrim,
        cutaway: false,
        castShadow: false,
        receiveShadow: true,
        baseAoHeight: 0.28,
      });
      const flushed = batcher.flush();
      expect(flushed.length).toBe(1);
      const mesh = flushed[0]!.mesh;
      expect(mesh.material).toBe(lib.untexturedVertexColor);
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const col = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
      let sawDarkBottom = false;
      let sawFullTop = false;
      for (let i = 0; i < pos.count; i += 1) {
        const y = pos.getY(i);
        const r = col.getX(i);
        if (y < 0.05 && r < lib.stoneTrim.color.r * 0.85) sawDarkBottom = true;
        if (y > 1.95 && Math.abs(r - lib.stoneTrim.color.r) < 1e-4) sawFullTop = true;
      }
      expect(sawDarkBottom).toBe(true);
      expect(sawFullTop).toBe(true);
      mesh.geometry.dispose();
    } finally {
      lib.dispose();
    }
  });

  it('scales pier plank UVs proportionally and builds 3-tier background pines', () => {
    const ramp = new THREE.BoxGeometry(3.5, 0.16, 4.9);
    const uvBefore = (ramp.getAttribute('uv') as THREE.BufferAttribute).getX(0);
    scalePlankUvs(ramp, 6.4, 3.2, 3.2);
    const uvAttr = ramp.getAttribute('uv') as THREE.BufferAttribute;
    expect(uvAttr.getX(0)).toBeCloseTo(uvBefore * 2.0, 5);
    ramp.dispose();

    const singleCone = new THREE.ConeGeometry(1.5, 2.0, 7, 1, false);
    const singleVertCount = singleCone.toNonIndexed().getAttribute('position').count;
    singleCone.dispose();

    const distantPine = buildFastPineGeo('distant');
    const foothillPine = buildFastPineGeo('foothill');
    expect(distantPine.getAttribute('position').count).toBe(singleVertCount * 3);
    expect(foothillPine.getAttribute('position').count).toBe(singleVertCount * 3);
    distantPine.dispose();
    foothillPine.dispose();
  });

  it('lifts storm night floor lighting without washing out clear midday', () => {
    const stormNight = evaluateSkyMood(createSkyMood(), 22, 30, 'storm', 0.9, 0);
    expect(stormNight.ambientIntensity).toBeGreaterThanOrEqual(0.31);
    expect(stormNight.ambientIntensity).toBeLessThanOrEqual(0.34);
    expect(stormNight.hemiIntensity).toBeLessThanOrEqual(0.44);
    expect(stormNight.sunLightIntensity).toBeGreaterThanOrEqual(0.32);
    expect(stormNight.sunLightIntensity).toBeLessThanOrEqual(0.36);
    expect(stormNight.envIntensity).toBeCloseTo(0.44, 4);

    const clearNoon = evaluateSkyMood(createSkyMood(), 12, 0, 'clear', 0, 0);
    expect(clearNoon.envIntensity).toBeCloseTo(0.96, 4);
    expect(clearNoon.ambientIntensity).toBeLessThan(0.2);
  });

  it('ships v3.32.0 Pt-BR changelog entry with date 24/12/2026 and zero emojis', () => {
    expect(APP_VERSION).toBe(CHANGELOG_ENTRIES[0]?.version);
    const entry = CHANGELOG_ENTRIES.find((e) => e.version === '3.32.0');
    expect(entry).toBeDefined();
    expect(entry?.date).toBe('24/12/2026');
    const text = `${entry?.title ?? ''} ${(entry?.highlights ?? []).join(' ')}`;
    expect(text).toContain('Porto Sol');
    expect(text).toContain('tempestade');
    expect(text).toContain('2×2');
    expect(/\p{Extended_Pictographic}/u.test(text)).toBe(false);
  });
});
