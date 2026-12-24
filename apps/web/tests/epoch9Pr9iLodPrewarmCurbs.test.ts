import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { WorldMap, createDefaultCarState, getFixedWorld } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import { buildChunkBuildings3D } from '../src/engine3d/buildingBuilder';
import { createCarCockpitRig3D } from '../src/engine3d/cockpitRig3d';
import { createRearMirrorPassState, executeRearMirrorPass } from '../src/engine3d/rearMirrorPass3d';
import { buildRoadRibbons3D } from '../src/engine3d/roadRibbonBuilder3d';
import { computeSceneBreakdown, wrapShadowMapStats } from '../src/engine3d/sceneBreakdown3d';
import { buildChunkStreetscape3D } from '../src/engine3d/streetscapeBuilder3d';
import { buildChunkTerrain3D, buildHorizonValley3D } from '../src/engine3d/terrainBuilder';
import { ALL_VEHICLE_MODEL_IDS, VEHICLE_SPECS, createVehicleAssetLibrary3D } from '../src/engine3d/vehicleAssets3d';
import { createVehicleRig3D, disposeVehicleRig3D } from '../src/engine3d/vehicleBuilder3d';
import { TILE_WORLD_SIZE } from '../src/engine3d/worldCoords';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';

function sliceGeometryXAtY(
  geo: THREE.BufferGeometry,
  ySlice: number,
): { minX: number; maxX: number; hits: number } {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const idx = geo.getIndex();
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  let minX = Infinity;
  let maxX = -Infinity;
  let hits = 0;
  const readIdx = (k: number) => (idx ? idx.getX(k) : k);
  for (let t = 0; t < triCount; t += 1) {
    const a = readIdx(t * 3);
    const b = readIdx(t * 3 + 1);
    const c = readIdx(t * 3 + 2);
    const edges: ReadonlyArray<[number, number]> = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [i0, i1] of edges) {
      const y0 = pos.getY(i0);
      const y1 = pos.getY(i1);
      if ((y0 <= ySlice && y1 >= ySlice) || (y1 <= ySlice && y0 >= ySlice)) {
        const dy = y1 - y0;
        const frac = Math.abs(dy) < 1e-6 ? 0.5 : (ySlice - y0) / dy;
        const x = pos.getX(i0) + (pos.getX(i1) - pos.getX(i0)) * frac;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        hits += 1;
      }
    }
  }
  return { minX, maxX, hits };
}

function getRoadConcaveCornerLocal(tx: number, ty: number): 'nw' | 'ne' | 'sw' | 'se' | null {
  const fixed = getFixedWorld();
  const sample = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= fixed.width || y >= fixed.height) return 'grass';
    return fixed.tiles[y * fixed.width + x]!;
  };
  if (sample(tx, ty) !== 'road') return null;
  const swN = sample(tx, ty - 1) === 'sidewalk';
  const swS = sample(tx, ty + 1) === 'sidewalk';
  const swW = sample(tx - 1, ty) === 'sidewalk';
  const swE = sample(tx + 1, ty) === 'sidewalk';
  if (swN && swW && !swS && !swE) return 'nw';
  if (swN && swE && !swS && !swW) return 'ne';
  if (swS && swW && !swN && !swE) return 'sw';
  if (swS && swE && !swN && !swW) return 'se';
  return null;
}

describe('Epoch 9 PR 9I — LOD1 glass, delivery_truck, prewarm regimes, curb spurs, smoke nearFade & breakdown', () => {
  it('uses opaque anti-glare lod1GlassMat and exposes crisp non-buried glass on all 10 LOD1 vehicle models', () => {
    const assets = createVehicleAssetLibrary3D();
    try {
      expect(assets.lod1GlassMat.transparent).toBe(false);
      expect(assets.lod1GlassMat.roughness).toBeGreaterThanOrEqual(0.16);
      expect(assets.lod1GlassMat.envMapIntensity).toBeLessThanOrEqual(0.85);

      for (const id of ALL_VEHICLE_MODEL_IDS) {
        const spec = VEHICLE_SPECS[id];
        const proto = assets.getPrototype(id);
        const midY = (spec.beltY + 0.025 + spec.roofY - 0.065) * 0.5;
        const glassBand = sliceGeometryXAtY(proto.lod1.glass, midY);
        const bodyBand = sliceGeometryXAtY(proto.lod1.bodyPaint, midY);

        expect(glassBand.hits, `${id} glass slice hits`).toBeGreaterThan(0);
        // Front windshield glass surface must NOT be occluded inside bodyPaint at mid-greenhouse height
        expect(glassBand.maxX, `${id} windshield exposed`).toBeGreaterThan(
          bodyBand.hits > 0 ? bodyBand.maxX : -Infinity,
        );
        const glassBox = new THREE.Box3().setFromBufferAttribute(
          proto.lod1.glass.getAttribute('position') as THREE.BufferAttribute,
        );
        expect(glassBox.max.y - glassBox.min.y, `${id} glass height`).toBeGreaterThan(0.3);

        if (id === 'van') {
          // Van keeps solid cargo flank behind cab split yet exposes rear door glass
          expect(glassBand.minX).toBeLessThan(bodyBand.minX);
        } else if (id !== 'delivery_truck') {
          // All passenger & pickup models expose rear glass proud of any painted slab in glass band
          expect(glassBand.minX, `${id} rear glass exposed`).toBeLessThan(
            bodyBand.hits > 0 ? bodyBand.minX : Infinity,
          );
        }
      }

      // Delivery truck cab stops cleanly at x >= 1.05, cargo matches LOD0 bounds (±0.05m), taillights lowered to bumper
      const truck = assets.getPrototype('delivery_truck');
      const truckBodyBox = new THREE.Box3().setFromBufferAttribute(
        truck.lod1.bodyPaint.getAttribute('position') as THREE.BufferAttribute,
      );
      expect(truckBodyBox.min.x).toBeGreaterThanOrEqual(1.05);
      expect(truck.cargoBox).toBeDefined();
      expect(truck.lod1.cargo).toBeDefined();
      const lod0CargoBox = new THREE.Box3().setFromBufferAttribute(
        truck.cargoBox!.getAttribute('position') as THREE.BufferAttribute,
      );
      const lod1CargoBox = new THREE.Box3().setFromBufferAttribute(
        truck.lod1.cargo!.getAttribute('position') as THREE.BufferAttribute,
      );
      expect(Math.abs(lod1CargoBox.min.x - lod0CargoBox.min.x)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(lod1CargoBox.max.x - lod0CargoBox.max.x)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(lod1CargoBox.min.y - lod0CargoBox.min.y)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(lod1CargoBox.max.y - lod0CargoBox.max.y)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(lod1CargoBox.max.z - lod0CargoBox.max.z)).toBeLessThanOrEqual(0.05);

      const lightPos = truck.lod1.lights.getAttribute('position') as THREE.BufferAttribute;
      let maxRearLightY = -Infinity;
      for (let i = 0; i < lightPos.count; i += 1) {
        if (lightPos.getX(i) < -2.0) {
          maxRearLightY = Math.max(maxRearLightY, lightPos.getY(i));
        }
      }
      expect(maxRearLightY).toBeLessThanOrEqual(0.66);

      // Verify LOD1 mesh binds assets.lod1GlassMat
      const rig = createVehicleRig3D('sedan', 0x1e3a5f, assets, { staticParked: true });
      const lod1GlassMesh = rig.lod1Group.children.find(
        (c) => c instanceof THREE.Mesh && c.geometry === assets.getPrototype('sedan').lod1.glass,
      ) as THREE.Mesh | undefined;
      expect(lod1GlassMesh?.material).toBe(assets.lod1GlassMat);
      disposeVehicleRig3D(rig);
    } finally {
      assets.dispose();
    }
  });

  it('emits zero overlapping straight granite curb spurs at chamferCorner sites (32,14)..(42,18) in chunk(1,0)', () => {
    const world = new WorldMap('pr9i-curb-seed');
    const lib = createWorldMaterialLibrary3D(1, false);
    try {
      const c10 = world.getChunk(1, 0);
      const terrain = buildChunkTerrain3D(c10, lib);
      expect(terrain.group.name).toBe('ChunkTerrain');
      const curbMesh = terrain.group.children.find(
        (c) => c instanceof THREE.Mesh && c.material === lib.curb,
      ) as THREE.Mesh | undefined;
      expect(curbMesh).toBeDefined();
      const pos = curbMesh!.geometry.getAttribute('position') as THREE.BufferAttribute;
      const idx = curbMesh!.geometry.getIndex()!;

      // Check every known Stress 2 chamfer sidewalk tile against its adjacent concave road tile
      const sites = [
        { tx: 32, ty: 14, side: 'w' as const },
        { tx: 36, ty: 15, side: 'w' as const },
        { tx: 38, ty: 16, side: 'w' as const },
        { tx: 40, ty: 17, side: 'w' as const },
        { tx: 42, ty: 18, side: 'w' as const },
        { tx: 42, ty: 18, side: 's' as const },
      ];
      const half = TILE_WORLD_SIZE * 0.5;
      for (const s of sites) {
        const expected = s.side === 'w' ? getRoadConcaveCornerLocal(s.tx - 1, s.ty) : getRoadConcaveCornerLocal(s.tx, s.ty + 1);
        expect(expected, `(${s.tx},${s.ty}) ${s.side}`).toBe('ne');

        const x0 = s.tx * TILE_WORLD_SIZE - half;
        const z0 = s.ty * TILE_WORLD_SIZE - half;
        const x1 = x0 + TILE_WORLD_SIZE;
        const z1 = z0 + TILE_WORLD_SIZE;

        // No horizontal top curb cap triangle should lie strictly inside the suppressed straight leg band
        for (let t = 0; t < idx.count; t += 3) {
          const i0 = idx.getX(t);
          const i1 = idx.getX(t + 1);
          const i2 = idx.getX(t + 2);
          const cx = (pos.getX(i0) + pos.getX(i1) + pos.getX(i2)) / 3;
          const cy = (pos.getY(i0) + pos.getY(i1) + pos.getY(i2)) / 3;
          const cz = (pos.getZ(i0) + pos.getZ(i1) + pos.getZ(i2)) / 3;
          if (cy < 0.135) continue;
          if (s.side === 'w') {
            const insideSuppressedW = cx > x0 + 0.01 && cx < x0 + 0.175 && cz > z0 + 0.05 && cz < z0 + 0.85;
            expect(insideSuppressedW, `curb spur W at (${s.tx},${s.ty}) centroid=(${cx.toFixed(3)},${cz.toFixed(3)})`).toBe(false);
          } else {
            const insideSuppressedS = cz > z1 - 0.175 && cz < z1 - 0.01 && cx > x0 + 1.15 && cx < x1 - 0.05;
            expect(insideSuppressedS, `curb spur S at (${s.tx},${s.ty}) centroid=(${cx.toFixed(3)},${cz.toFixed(3)})`).toBe(false);
          }
        }
      }
    } finally {
      lib.dispose();
    }
  });

  it('removes interiorBounceLight PointLight from cockpitRig3d and updates dome fill cleanly', () => {
    const rig = createCarCockpitRig3D();
    try {
      const pointLights: THREE.PointLight[] = [];
      rig.root.traverse((o) => {
        if (o instanceof THREE.PointLight) pointLights.push(o);
      });
      expect(pointLights).toHaveLength(0);

      // Update still succeeds day & night without any PointLight
      const car = createDefaultCarState(10, 12, 0, true, 'road');
      rig.update(car, 80, 90, 'storm', 1.2, true, { lightsOnFactor: 1, isPortrait: true });
      rig.update(car, 80, 90, 'clear', 1.3, false, { lightsOnFactor: 0, isPortrait: false });
    } finally {
      rig.dispose();
    }
  });

  it('includes smoothstep near-camera fade in PUFF_VERT inside particles3d.ts', async () => {
    const fsMod = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsMod)) as {
      readFileSync: (path: URL, enc: string) => string;
    };
    const src = fs.readFileSync(new URL('../src/engine3d/particles3d.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/const PUFF_VERT[\s\S]*?smoothstep\(1\.3,\s*3\.6,\s*camDist\)/);
  });

  it('tags terrain, trees, streetscape, and buildings accurately in computeSceneBreakdown with shared window glass & merged white markings', () => {
    const world = new WorldMap('pr9i-breakdown-seed');
    const lib = createWorldMaterialLibrary3D(1, false);
    try {
      // Global shared window glass returns exact same instance across calls (<= 8 total)
      const g1 = lib.getWindowGlassMaterial(false, true, 0);
      const g2 = lib.getWindowGlassMaterial(false, true, 0);
      expect(g1).toBe(g2);
      expect(g1.userData.shared).toBe(true);

      const c00 = world.getChunk(0, 0);
      const scene = new THREE.Scene();
      const terrain = buildChunkTerrain3D(c00, lib);
      const streetscape = buildChunkStreetscape3D(c00, lib);
      const buildings = buildChunkBuildings3D(c00, lib);
      scene.add(terrain.group, streetscape.group);
      for (const b of buildings) {
        scene.add(b.root);
      }

      const breakdown = computeSceneBreakdown({ scene });
      const byCat = new Map(breakdown.map((e) => [e.category, e]));
      expect(byCat.get('terrain')?.calls ?? 0).toBeGreaterThan(0);
      expect(byCat.get('trees')?.calls ?? 0).toBeGreaterThan(0);
      expect(byCat.get('streetscape')?.calls ?? 0).toBeGreaterThan(0);
      expect(byCat.get('building_static')?.calls ?? 0).toBeGreaterThan(0);
      expect(byCat.get('world_other')?.calls ?? 0).toBe(0);

      // Merged road_white_markings replaces separate edge/zebra/stop InstancedMeshes
      const roads = buildRoadRibbons3D(lib);
      let legacyCount = 0;
      let mergedCount = 0;
      roads.group.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) {
          if (o.name === 'road_edge' || o.name === 'road_zebra' || o.name === 'road_stop_line') {
            legacyCount += 1;
          } else if (o.name === 'road_white_markings') {
            mergedCount += 1;
          }
        }
      });
      expect(legacyCount).toBe(0);
      expect(mergedCount).toBeGreaterThan(0);
    } finally {
      lib.dispose();
    }
  });

  it('culls HorizonDistantTrees and HorizonFoothillTrees inside rearMirrorPass3d and restores them afterward', () => {
    const lib = createWorldMaterialLibrary3D(1, false);
    const vAssets = createVehicleAssetLibrary3D();
    const carRig = createVehicleRig3D('compact_sedan', 0x2563eb, vAssets, { isPlayer: true });
    const cockpitRig = createCarCockpitRig3D();
    const horizon = buildHorizonValley3D(lib);
    const distant = horizon.getObjectByName('HorizonDistantTrees')!;
    const foothill = horizon.getObjectByName('HorizonFoothillTrees')!;
    expect(distant).toBeDefined();
    expect(foothill).toBeDefined();

    const state = createRearMirrorPassState();
    state.rt = {} as THREE.WebGLRenderTarget;
    state.cam = new THREE.PerspectiveCamera(36, 4, 0.35, 70);
    let sawHiddenDistant = false;
    let sawHiddenFoothill = false;
    const fakeRenderer = {
      info: { render: { calls: 0, triangles: 0 } },
      shadowMap: { autoUpdate: true, needsUpdate: true, render: () => {} },
      getRenderTarget: () => null,
      setRenderTarget: vi.fn(),
      clear: vi.fn(),
      render: vi.fn(() => {
        sawHiddenDistant = distant.visible === false;
        sawHiddenFoothill = foothill.visible === false;
      }),
    } as unknown as THREE.WebGLRenderer;

    try {
      executeRearMirrorPass({
        state,
        renderer: fakeRenderer,
        scene: new THREE.Scene(),
        playerCarRig: carRig,
        carCockpitRig: cockpitRig,
        chunkCache: new Map(),
        trafficRigs: new Map(),
        horizonGroup: horizon,
      });
      expect(sawHiddenDistant).toBe(true);
      expect(sawHiddenFoothill).toBe(true);
      expect(distant.visible).toBe(true);
      expect(foothill.visible).toBe(true);
    } finally {
      cockpitRig.dispose();
      disposeVehicleRig3D(carRig);
      vAssets.dispose();
      lib.dispose();
    }
  });

  it('records shadowMap.render diagnostics inside wrapShadowMapStats', () => {
    const diag = {
      invocations: 0,
      lightsLen: 0,
      scopeNeedsUpdate: false,
      scopeAutoUpdate: false,
      callsDelta: 0,
      trisDelta: 0,
    };
    const fakeRenderer = {
      info: { render: { calls: 10, triangles: 100 } },
      shadowMap: {
        needsUpdate: true,
        autoUpdate: false,
        render: () => {
          fakeRenderer.info.render.calls += 4;
          fakeRenderer.info.render.triangles += 250;
        },
      },
    } as unknown as THREE.WebGLRenderer;
    wrapShadowMapStats(fakeRenderer, diag);
    fakeRenderer.shadowMap.render([new THREE.DirectionalLight()], new THREE.Scene(), new THREE.Camera());
    expect(diag).toEqual({
      invocations: 1,
      lightsLen: 1,
      scopeNeedsUpdate: true,
      scopeAutoUpdate: false,
      callsDelta: 4,
      trisDelta: 250,
    });
  });

  it('keeps the PR 9I v3.25.0 accented Pt-BR changelog entry', () => {
    expect(APP_VERSION).toBe(CHANGELOG_ENTRIES[0]?.version);
    const v325 = CHANGELOG_ENTRIES.find((e) => e.version === '3.25.0')!;
    expect(v325).toBeDefined();
    expect(v325.version).toBe('3.25.0');
    expect(v325.date).toBe('24/12/2026');
    const text = v325.highlights.join(' ');
    expect(text).toContain('caminhão');
    expect(text).toContain('Pré-aquecimento');
    expect(text).toContain('fumaça');
  });
});
