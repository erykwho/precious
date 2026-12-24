import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { generateChunk } from '@precious/core';
import {
  buildChunkBuildings3D,
  disposeBuildingSharedCaches,
  updateBuildingsState,
} from '../src/engine3d/buildingBuilder';
import { shouldRenderRearMirrorPass } from '../src/engine3d/cockpitRig3d';
import { disposeFurnitureSharedGeos } from '../src/engine3d/furnitureBuilder3d';
import { LightingAtmosphere3D } from '../src/engine3d/lightingAtmosphere3d';
import {
  PerfRingBuffer,
  RollingRateCounter,
  SHADOW_INTERVAL_DESKTOP_MOVING_MS,
  SHADOW_INTERVAL_MENU_SHOWCASE_MS,
  SHADOW_INTERVAL_MOBILE_MOVING_MS,
  shouldCullCoastalOcean,
  shouldUpdateShadowMap,
} from '../src/engine3d/perfScheduler';
import { resolveGraphicsQualityBloomConfig } from '../src/engine3d/postProcessing3d';
import {
  buildChunkStreetscape3D,
  disposeStreetscapeSharedCaches,
} from '../src/engine3d/streetscapeBuilder3d';
import { ThreeWorldRenderer, disposeGroup } from '../src/engine3d/ThreeWorldRenderer';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';

function countDrawGroups(root: THREE.Object3D): {
  meshes: number;
  drawCalls: number;
  multiMatMeshes: number;
  pointLights: number;
} {
  let meshes = 0;
  let drawCalls = 0;
  let multiMatMeshes = 0;
  let pointLights = 0;
  root.traverse((obj) => {
    if (obj instanceof THREE.PointLight) {
      pointLights += 1;
    }
    if (obj instanceof THREE.Mesh) {
      meshes += 1;
      if (Array.isArray(obj.material)) {
        multiMatMeshes += 1;
        drawCalls += obj.geometry.groups.length > 0 ? obj.geometry.groups.length : 1;
      } else if (obj.visible) {
        drawCalls += 1;
      }
    }
  });
  return { meshes, drawCalls, multiMatMeshes, pointLights };
}

describe('Epoch 9 PR 9A — lossless GPU draw-call batching, culling, shadow cadence & telemetry', () => {
  it('merges exterior building wall bays into single-material meshes, removes embedded PointLights, and hides closed-house furniture', () => {
    const lib = createWorldMaterialLibrary3D(4, false);
    const chunk00 = generateChunk('perf-seed', 0, 0);
    const buildings = buildChunkBuildings3D(chunk00, lib);

    expect(buildings.length).toBeGreaterThanOrEqual(4);
    let totalVisibleExteriorDrawCalls = 0;

    for (const b of buildings) {
      expect(b.wallBayCount).toBeGreaterThan(0);
      expect(b.interiorGroup.visible).toBe(false);
      expect(b.interiorLight).toBeNull();

      const allStats = countDrawGroups(b.root);
      expect(allStats.multiMatMeshes).toBe(0);
      expect(allStats.pointLights).toBe(0);

      for (const win of b.windows) {
        for (const c of win.curtains) {
          expect(c.visible).toBe(false);
        }
      }

      const furnStats = countDrawGroups(b.interiorGroup);
      totalVisibleExteriorDrawCalls += allStats.drawCalls - furnStats.drawCalls;

      // Every single wall mesh must be a single-material batch (0 geometry groups)
      for (const w of b.fullWalls) {
        if (w instanceof THREE.Mesh) {
          expect(Array.isArray(w.material)).toBe(false);
          expect(w.geometry.groups.length).toBe(0);
        }
      }
    }

    // Chunk (0,0) (4 large buildings, 198 wall bays) drops from ~1,600+ to < 240 visible exterior draw calls!
    expect(totalVisibleExteriorDrawCalls).toBeLessThan(240);

    // Entering a building toggles ONLY that building's interiorGroup & curtains visible while keeping neighbors culled
    const home = buildings.find((b) => b.id === 'player_home:4,4') ?? buildings[0]!;
    const neighbor = buildings.find((b) => b.id !== home.id)!;
    expect(home).toBeDefined();
    expect(neighbor).toBeDefined();

    updateBuildingsState(buildings, {
      activeBuildingId: home.id,
      isIsometric: true,
      openDoors: new Set(),
      lockedDoors: new Set(),
      litRooms: new Set([`${home.id}:living_room`]),
      lightsOnFactor: 0,
      dt: 0.25,
    });
    expect(home.interiorGroup.visible).toBe(true);
    expect(home.roofGroup.visible).toBe(false);
    expect(home.windows[0]?.curtains[0]?.visible).toBe(true);
    expect(home.interiorLightAnchor?.intensity).toBeGreaterThan(0);
    expect(home.interiorLightSpillMesh?.visible).toBe(true);
    expect(neighbor.interiorGroup.visible).toBe(false);
    expect(neighbor.roofGroup.visible).toBe(true);
    expect(neighbor.windows[0]?.curtains[0]?.visible).toBe(false);

    // First-person / third-person inside keeps roof on AND interior furniture visible
    updateBuildingsState(buildings, {
      activeBuildingId: home.id,
      isIsometric: false,
      openDoors: new Set(),
      lockedDoors: new Set(),
      litRooms: new Set(),
      lightsOnFactor: 0,
      dt: 0.25,
    });
    expect(home.interiorGroup.visible).toBe(true);
    expect(home.roofGroup.visible).toBe(true);

    for (const b of buildings) disposeGroup(b.root);
    disposeBuildingSharedCaches();
    disposeFurnitureSharedGeos();
    lib.dispose();
  });

  it('instances rigid repeating streetscape props while keeping deformable props knockable and avoiding circular userData refs', () => {
    const lib = createWorldMaterialLibrary3D(4, false);
    const chunk00 = generateChunk('perf-seed', 0, 0);
    const street = buildChunkStreetscape3D(chunk00, lib);

    let instancedCount = 0;
    street.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        instancedCount += 1;
      }
    });
    expect(instancedCount).toBeGreaterThan(0);

    // Verify deformable props (if present in chunk) remain individual objects in propMeshMap
    for (const p of chunk00.streetProps) {
      if (
        p.kind === 'fire_hydrant' ||
        p.kind === 'mailbox' ||
        p.kind === 'trash_bin' ||
        p.kind === 'wood_fence'
      ) {
        expect(street.propMeshMap.has(p.id)).toBe(true);
      }
    }

    // Verify streetlamp anchors use chunk-shared materials without circular userData.mesh refs
    if (street.streetLights.length > 0) {
      const first = street.streetLights[0]!;
      expect(first.spillMat?.userData.mesh).toBeUndefined();
      expect(first.spillMesh).toBeDefined();
      for (const sl of street.streetLights) {
        expect(sl.bulbMat).toBe(street.streetLightBulbMat);
      }
    }

    disposeGroup(street.group);
    disposeStreetscapeSharedCaches();
    lib.dispose();
  });

  it('culls CoastalOcean3D far inland (Vila Aurora / Serra Verde) and preserves it near Porto Sol coast', () => {
    // Vila Aurora spawn & Serra Verde town center
    expect(shouldCullCoastalOcean({ x: 12, y: 12, z: 18 })).toBe(true);
    expect(shouldCullCoastalOcean({ x: 240, y: 10, z: 480 })).toBe(true);

    // Porto Sol pier facing east toward the open ocean bay
    const camEast = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1200);
    camEast.position.set(560, 12, 73);
    camEast.lookAt(650, 0, 73);
    camEast.updateMatrixWorld();
    const frustumEast = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camEast.projectionMatrix, camEast.matrixWorldInverse),
    );
    expect(shouldCullCoastalOcean(camEast.position, frustumEast)).toBe(false);

    // Porto Sol camera facing strictly west (inland, away from ocean)
    const camWest = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1200);
    camWest.position.set(490, 10, 73);
    camWest.lookAt(200, 5, 73);
    camWest.updateMatrixWorld();
    const frustumWest = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camWest.projectionMatrix, camWest.matrixWorldInverse),
    );
    expect(shouldCullCoastalOcean(camWest.position, frustumWest)).toBe(true);
  });

  it('schedules shadow map updates at 0 Hz paused/idle, 5 Hz menu showcase, 20 Hz mobile, and 30 Hz desktop', () => {
    // Immediate on forceDirty or sunBucketChanged even when paused
    expect(
      shouldUpdateShadowMap({
        paused: true,
        isShowcase: false,
        isMoving: false,
        isMobile: true,
        forceDirty: true,
        sunBucketChanged: false,
        timeSinceLastShadowMs: 0,
      }),
    ).toBe(true);
    expect(
      shouldUpdateShadowMap({
        paused: false,
        isShowcase: false,
        isMoving: false,
        isMobile: false,
        forceDirty: false,
        sunBucketChanged: true,
        timeSinceLastShadowMs: 0,
      }),
    ).toBe(true);

    // 0 Hz when paused or completely stationary/idle
    expect(
      shouldUpdateShadowMap({
        paused: true,
        isShowcase: false,
        isMoving: true,
        isMobile: false,
        forceDirty: false,
        sunBucketChanged: false,
        timeSinceLastShadowMs: 10000,
      }),
    ).toBe(false);
    expect(
      shouldUpdateShadowMap({
        paused: false,
        isShowcase: false,
        isMoving: false,
        isMobile: false,
        forceDirty: false,
        sunBucketChanged: false,
        timeSinceLastShadowMs: 10000,
      }),
    ).toBe(false);

    // MainMenu showcase drift: <= 1 Hz (1000ms interval)
    expect(
      shouldUpdateShadowMap({
        paused: false,
        isShowcase: true,
        isMoving: false,
        isMobile: true,
        forceDirty: false,
        sunBucketChanged: false,
        timeSinceLastShadowMs: SHADOW_INTERVAL_MENU_SHOWCASE_MS - 1,
      }),
    ).toBe(false);
    expect(
      shouldUpdateShadowMap({
        paused: false,
        isShowcase: true,
        isMoving: false,
        isMobile: true,
        forceDirty: false,
        sunBucketChanged: false,
        timeSinceLastShadowMs: SHADOW_INTERVAL_MENU_SHOWCASE_MS,
      }),
    ).toBe(true);

    // Moving: 30 Hz desktop / 20 Hz mobile
    expect(
      shouldUpdateShadowMap({
        paused: false,
        isShowcase: false,
        isMoving: true,
        isMobile: false,
        forceDirty: false,
        sunBucketChanged: false,
        timeSinceLastShadowMs: SHADOW_INTERVAL_DESKTOP_MOVING_MS - 1,
      }),
    ).toBe(false);
    expect(
      shouldUpdateShadowMap({
        paused: false,
        isShowcase: false,
        isMoving: true,
        isMobile: false,
        forceDirty: false,
        sunBucketChanged: false,
        timeSinceLastShadowMs: SHADOW_INTERVAL_DESKTOP_MOVING_MS + 1,
      }),
    ).toBe(true);
    expect(
      shouldUpdateShadowMap({
        paused: false,
        isShowcase: false,
        isMoving: true,
        isMobile: true,
        forceDirty: false,
        sunBucketChanged: false,
        timeSinceLastShadowMs: SHADOW_INTERVAL_MOBILE_MOVING_MS - 5,
      }),
    ).toBe(false);
    expect(
      shouldUpdateShadowMap({
        paused: false,
        isShowcase: false,
        isMoving: true,
        isMobile: true,
        forceDirty: false,
        sunBucketChanged: false,
        timeSinceLastShadowMs: SHADOW_INTERVAL_MOBILE_MOVING_MS + 1,
      }),
    ).toBe(true);
  });

  it('skips redundant rear-view mirror passes when stationary and unchanged', () => {
    expect(
      shouldRenderRearMirrorPass({
        quality: 'high',
        isFpCar: true,
        paused: false,
        frameIndex: 0,
        dirty: false,
        stationary: true,
      }),
    ).toBe(false);
    expect(
      shouldRenderRearMirrorPass({
        quality: 'high',
        isFpCar: true,
        paused: false,
        frameIndex: 0,
        dirty: true,
        stationary: true,
      }),
    ).toBe(true);
    expect(
      shouldRenderRearMirrorPass({
        quality: 'medium',
        isFpCar: true,
        paused: false,
        frameIndex: 6,
        dirty: false,
        stationary: false,
      }),
    ).toBe(true);
  });

  it('calls InstancedMesh.dispose() during disposeGroup() teardown', () => {
    const group = new THREE.Group();
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial();
    mat.userData.shared = true;
    const inst = new THREE.InstancedMesh(geo, mat, 4);
    const instDisposeSpy = vi.spyOn(inst, 'dispose');
    group.add(inst);

    disposeGroup(group);
    expect(instDisposeSpy).toHaveBeenCalledTimes(1);
    mat.dispose();
  });

  it('tracks fixed interior PointLight pool visibility strictly when intensity > 0.001', () => {
    const scene = new THREE.Scene();
    const lighting = new LightingAtmosphere3D(scene, true);
    expect(lighting.getActivePointLightCount()).toBe(0);

    lighting.update({
      scene,
      hour: 12,
      minute: 0,
      weatherKind: 'clear',
      weatherIntensity: 0,
      focusX: 12,
      focusZ: 12,
      isIndoors: true,
      dt: 0.016,
      paused: false,
      activeInteriorLights: [
        { x: 12, y: 2.5, z: 12, distance: 16, intensity: 9.5 },
        { x: 18, y: 2.5, z: 18, distance: 16, intensity: 0 },
      ],
    });
    expect(lighting.getActivePointLightCount()).toBe(1);

    lighting.update({
      scene,
      hour: 12,
      minute: 0,
      weatherKind: 'clear',
      weatherIntensity: 0,
      focusX: 12,
      focusZ: 12,
      isIndoors: true,
      dt: 0.016,
      paused: false,
      activeInteriorLights: [],
    });
    expect(lighting.getActivePointLightCount()).toBe(0);
    lighting.dispose();
  });

  it('exposes complete PerfDebugInfo shape, ring-buffer stats, and mobile high bloom tuning', () => {
    const ring = new PerfRingBuffer(4);
    ring.push(10);
    ring.push(20);
    ring.push(30);
    ring.push(40);
    expect(ring.getStats()).toEqual({ samples: 4, min: 10, med: 25, avg: 25, max: 40 });

    const rate = new RollingRateCounter(16, 1000);
    rate.record(100);
    rate.record(500);
    rate.record(1200);
    expect(rate.getRatePerSec(1200)).toBe(2);

    const mobileHigh = resolveGraphicsQualityBloomConfig('high', true);
    expect(mobileHigh.bloomScale).toBe(0.3);
    expect(mobileHigh.pixelRatioCap).toBe(1.5);

    const renderer = new ThreeWorldRenderer({
      onTapTile: () => {},
      onTapNpc: () => {},
      onTapCar: () => {},
    });
    const info = renderer.getPerfDebugInfo();
    expect(info).toEqual({
      calls: 0,
      mainCalls: 0,
      mirrorCalls: 0,
      shadowCalls: 0,
      triangles: 0,
      mainTris: 0,
      shadowTris: 0,
      mirrorTris: 0,
      shadowUpdated: false,
      shadowDiag: {
        invocations: 0,
        lightsLen: 0,
        scopeNeedsUpdate: false,
        scopeAutoUpdate: false,
        callsDelta: 0,
        trisDelta: 0,
      },
      geometries: 0,
      textures: 0,
      programCount: 0,
      shadowUpdatesPerSec: 0,
      renderPassesPerFrame: 0,
      mirrorUpdatesPerSec: 0,
      activePointLights: 0,
      visibleChunks: 0,
      totalChunks: 0,
      cachedChunks: 0,
      culledRigs: 0,
      pmremBakes: 0,
      oceanCulled: false,
      targetFps: 60,
      slowFrameCount: 0,
      trueMaxFrameMs: 0,
      maxFrameInfo: null,
      phases: {
        simStepMs: 0,
        chunksQueryMs: 0,
        syncChunksMs: 0,
        updateMs: 0,
        mirrorMs: 0,
        mainRenderMs: 0,
      },
      frameMs: { samples: 0, min: 0, med: 0, avg: 0, max: 0 },
      rendererMode: 'unmounted',
    });
  });
});
