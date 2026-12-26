import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WorldMap, generatePlayerAppearance } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import { buildChunkBuildings3D } from '../src/engine3d/buildingBuilder';
import { createCharacterAssetLibrary3D } from '../src/engine3d/characterAssets';
import { createCharacterRig3D, disposeCharacterRig3D, setCharacterRigLod } from '../src/engine3d/characterBuilder3d';
import { MaterialGeometryBatcher } from '../src/engine3d/geometryBatch';
import { LightingAtmosphere3D } from '../src/engine3d/lightingAtmosphere3d';
import { computeMenuShowcasePose } from '../src/engine3d/menuShowcase';
import { buildChunkStreetscape3D } from '../src/engine3d/streetscapeBuilder3d';
import { ALL_VEHICLE_MODEL_IDS, createVehicleAssetLibrary3D } from '../src/engine3d/vehicleAssets3d';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';

function countTris(obj: THREE.Object3D): { calls: number; tris: number } {
  let calls = 0;
  let tris = 0;
  obj.traverse((child) => {
    if (!child.visible) return;
    if (child instanceof THREE.Mesh) {
      // Skip invisible ancestors
      let cur: THREE.Object3D | null = child.parent;
      while (cur) {
        if (!cur.visible) return;
        cur = cur.parent;
      }
      const g = child.geometry;
      const perInst = g.index ? g.index.count / 3 : (g.getAttribute('position')?.count ?? 0) / 3;
      const mult = child instanceof THREE.InstancedMesh ? child.count : 1;
      calls += 1;
      tris += Math.round(perInst * mult);
    }
  });
  return { calls, tris };
}

describe('Epoch 9 PR 9H — vertex-color batching, 2-regime lighting, low-poly LODs & visual polish', () => {
  it('tunes chromeMat to brushed satin metal below bloom threshold and softens glassMat glare', () => {
    const assets = createVehicleAssetLibrary3D();
    try {
      expect(assets.chromeMat.roughness).toBeGreaterThanOrEqual(0.52);
      expect(assets.chromeMat.metalness).toBeLessThanOrEqual(0.62);
      expect(assets.chromeMat.envMapIntensity).toBeLessThanOrEqual(0.45);
      expect(assets.glassMat.clearcoat).toBeLessThanOrEqual(0.25);
      expect(assets.glassMat.clearcoatRoughness).toBeGreaterThanOrEqual(0.5);
      expect(assets.glassMat.opacity).toBeGreaterThanOrEqual(0.34);
      expect(assets.glassMat.opacity).toBeLessThanOrEqual(0.36);
    } finally {
      assets.dispose();
    }
  });

  it('builds genuine low-poly LOD1 vehicle proxies (< 1,200 tris) for all 10 vehicle models', () => {
    const assets = createVehicleAssetLibrary3D();
    try {
      for (const id of ALL_VEHICLE_MODEL_IDS) {
        const proto = assets.getPrototype(id);
        let tris = 0;
        for (const geo of Object.values(proto.lod1)) {
          if (geo instanceof THREE.BufferGeometry) {
            tris += geo.index ? geo.index.count / 3 : geo.getAttribute('position').count / 3;
          }
        }
        expect(tris, `LOD1 ${id}`).toBeGreaterThan(150);
        expect(tris, `LOD1 ${id}`).toBeLessThan(1200);
      }
    } finally {
      assets.dispose();
    }
  });

  it('keeps GPU-skinned NPC rig compact and articulated across detail tiers while hiding distant micro-accessories', () => {
    const assets = createCharacterAssetLibrary3D();
    const rig = createCharacterRig3D(generatePlayerAppearance('pr9h-skinned-npc'), assets, 1);
    try {
      const fullStats = countTris(rig.skinnedGroup);
      expect(fullStats.tris).toBeLessThan(7000);
      expect(rig.skinnedMeshes.length).toBeLessThanOrEqual(3);

      setCharacterRigLod(rig, 2);
      // Skinned body NEVER freezes or hides at distant detail tier
      expect(rig.skinnedGroup.visible).toBe(true);
      expect(rig.detailMeshes.every((m) => !m.visible)).toBe(true);
      const compactStats = countTris(rig.skinnedGroup);
      expect(compactStats.calls).toBeLessThanOrEqual(3);
      expect(compactStats.tris).toBeGreaterThan(150);
    } finally {
      disposeCharacterRig3D(rig);
      assets.dispose();
    }
  });

  it('toggles dynamic lighting cleanly between Day clear (0/0) and Night/Rain capped pools (4+1 desktop / 2+1 mobile + 2 spots)', () => {
    for (const isMobile of [false, true]) {
      const scene = new THREE.Scene();
      const la = new LightingAtmosphere3D(scene, isMobile);
      try {
        const countVisibleDynamicLights = () => {
          let pts = 0;
          let spots = 0;
          scene.traverse((o) => {
            if (!o.visible) return;
            if (o instanceof THREE.PointLight) pts += 1;
            if (o instanceof THREE.SpotLight) spots += 1;
          });
          return { pts, spots };
        };

        // Daytime clear, no lit interior, no headlights -> 0/0!
        la.update({
          scene,
          hour: 12,
          minute: 0,
          weatherKind: 'clear',
          weatherIntensity: 0,
          focusX: 0,
          focusZ: 0,
          isIndoors: false,
          dt: 0.016,
          paused: false,
        });
        expect(countVisibleDynamicLights()).toEqual({ pts: 0, spots: 0 });

        // Night -> capped 4+1 desktop (5) / 2+1 mobile (3) PointLights + 2 SpotLights!
        la.update({
          scene,
          hour: 22,
          minute: 0,
          weatherKind: 'clear',
          weatherIntensity: 0,
          focusX: 0,
          focusZ: 0,
          isIndoors: false,
          dt: 0.016,
          paused: false,
          nearestStreetLights: Array.from({ length: 6 }, (_, i) => ({ x: i * 4, y: 4, z: 0 })),
          activeInteriorLights: [{ x: 0, y: 2.5, z: 0, distance: 12, intensity: 8 }],
        });
        expect(countVisibleDynamicLights()).toEqual({
          pts: isMobile ? 3 : 5,
          spots: 2,
        });

        // Prewarm helper restores prior visibility cleanly
        const restore = la.setPrewarmLightingRegime(false);
        expect(countVisibleDynamicLights()).toEqual({ pts: 0, spots: 0 });
        restore();
        expect(countVisibleDynamicLights()).toEqual({
          pts: isMobile ? 3 : 5,
          spots: 2,
        });
      } finally {
        la.dispose(null);
      }
    }
  });

  it('pads [1,1,1] vertex colors when mixing non-color and redirected untextured meshes in MaterialGeometryBatcher', () => {
    const batcher = new MaterialGeometryBatcher();
    const sharedVcMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.05,
    });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xff0000, roughness: 0.75, metalness: 0.05 });
    const geoPlain = new THREE.BoxGeometry(1, 1, 1);
    batcher.enableUntexturedVertexColorBatching(sharedVcMat);
    // Append a plain mesh directly on sharedVcMat first (no color attr), then redirected redMat
    batcher.appendGeometry({
      geometry: geoPlain,
      material: sharedVcMat,
      cutaway: false,
      castShadow: false,
      receiveShadow: false,
    });
    batcher.appendGeometry({
      geometry: geoPlain,
      material: redMat,
      cutaway: false,
      castShadow: false,
      receiveShadow: false,
      disposeSource: true,
    });
    const flushed = batcher.flush();
    expect(flushed).toHaveLength(1);
    const colAttr = flushed[0]!.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    expect(colAttr.count).toBe(geoPlain.getAttribute('position').count * 2);
    expect(colAttr.getX(0)).toBeCloseTo(1);
    expect(colAttr.getY(0)).toBeCloseTo(1);
    expect(colAttr.getZ(0)).toBeCloseTo(1);
    const last = colAttr.count - 1;
    expect(colAttr.getX(last)).toBeGreaterThan(0.99);
    expect(colAttr.getY(last)).toBeLessThan(0.01);
    flushed[0]!.mesh.geometry.dispose();
    sharedVcMat.dispose();
    redMat.dispose();
  });

  it('dramatically reduces chunk building & streetscape draw calls/tris and hides ceilings by default', () => {
    const world = new WorldMap('pr9h-batch-seed');
    const lib = createWorldMaterialLibrary3D(1, false);
    try {
      const c00 = world.getChunk(0, 0);
      const b00 = buildChunkBuildings3D(c00, lib);
      expect(b00.length).toBeGreaterThan(0);
      for (const b of b00) {
        expect(b.ceilingGroup?.visible).toBe(false);
      }
      const s00 = buildChunkStreetscape3D(c00, lib);
      const c01 = world.getChunk(0, 1);
      const b01 = buildChunkBuildings3D(c01, lib);
      const s01 = buildChunkStreetscape3D(c01, lib);

      const bStats = b00.reduce(
        (acc, b) => {
          const s = countTris(b.root);
          return { calls: acc.calls + s.calls, tris: acc.tris + s.tris };
        },
        { calls: 0, tris: 0 },
      );
      const b01Stats = b01.reduce(
        (acc, b) => {
          const s = countTris(b.root);
          return { calls: acc.calls + s.calls, tris: acc.tris + s.tris };
        },
        { calls: 0, tris: 0 },
      );
      const s00Stats = countTris(s00.group);
      const s01Stats = countTris(s01.group);

      // Sharp drop vs PR 9G baseline (b00: 132c, b01: 155c/26.9Kt, s00: 118c, s01: 69c/13.4Kt)
      expect(bStats.calls).toBeLessThan(78);
      expect(b01Stats.calls).toBeLessThan(82);
      // PR 14A L/U/T cutout walls (~22,246 tris) + PR 17A watertight mask-fitted L/U/T hip roofs/fascia/soffits (~23,490 tris, 0 extra calls; still -12.7% vs PR 9G 26.9Kt)
      expect(b01Stats.tris).toBeLessThan(24_000);
      expect(s00Stats.calls).toBeLessThan(40);
      expect(s01Stats.calls).toBeLessThan(35);
      expect(s01Stats.tris).toBeLessThan(8_000);
    } finally {
      lib.dispose();
    }
  });

  it('keeps streetlamp:88 arm tip outside mobile left edge across orbit and lifts desktop targetY to 2.25', () => {
    const cam = new THREE.PerspectiveCamera(58, 390 / 844, 0.12, 1200);
    for (let i = 0; i <= 40; i += 1) {
      const t = (i / 40) * 60;
      const desk = computeMenuShowcasePose(t, 1280 / 720);
      expect(desk.target.y).toBe(2.25);

      const mob = computeMenuShowcasePose(t, 390 / 844);
      cam.fov = mob.fov;
      cam.aspect = 390 / 844;
      cam.position.set(mob.position.x, mob.position.y, mob.position.z);
      cam.lookAt(mob.target.x, mob.target.y, mob.target.z);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);
      const armTip = new THREE.Vector3(11.1, 4.36, 30.52).project(cam);
      // Either behind the lens (z > 1 or > 0 w) or strictly outside the left edge (x < -1.04)
      const isClear = armTip.x < -1.04 || armTip.z > 1 || armTip.z < -1;
      expect(isClear, `t=${t.toFixed(1)} ndc=(${armTip.x.toFixed(3)},${armTip.y.toFixed(3)},${armTip.z.toFixed(3)})`).toBe(true);
    }
  });

  it('retains v3.24.0 entry and full Pt-BR diacritics in v3.23.0 and v3.24.0', () => {
    expect(APP_VERSION).toBeTruthy();
    const v324 = CHANGELOG_ENTRIES.find((e) => e.version === '3.24.0');
    const v323 = CHANGELOG_ENTRIES.find((e) => e.version === '3.23.0');
    expect(v324).toBeDefined();
    expect(v323).toBeDefined();
    const v323Text = v323!.highlights.join(' ');
    for (const bad of ['nao-cutaway', 'predios entraveis', 'onibus', 'eletronicos', 'pos-colisao', 'farois', 'triangulos', 'veiculos', 'metalico', 'Transito', 'concavos', 'calcadas']) {
      expect(v323Text).not.toContain(bad);
    }
    expect(v323Text).toContain('não-cutaway');
    expect(v323Text.toLowerCase()).toContain('trânsito');
    expect(v323Text).toContain('calçadas');
    expect(v324!.highlights.join(' ')).toContain('santantônio');
  });
});
