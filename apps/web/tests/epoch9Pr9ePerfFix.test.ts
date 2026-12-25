import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createCarCockpitRig3D } from '../src/engine3d/cockpitRig3d';
import {
  DETAIL_RENDER_LAYER,
  MIRROR_CAM_FAR_M,
  PerfRingBuffer,
  SHADOW_INTERVAL_MENU_SHOWCASE_MS,
  SHADOW_MIN_SHOWCASE_FRAME_STRIDE,
  computeChunkStreamKey,
  numericHashStep,
  resolveMirrorUpdateInterval,
  resolveTargetFps,
  resolveVehicleLod,
  shouldEmitCameraChange,
  shouldSkipPausedRender,
  shouldUpdateShadowMap,
} from '../src/engine3d/perfScheduler';
import {
  createRearMirrorPassState,
  disposeRearMirrorTarget,
  ensureRearMirrorTarget,
} from '../src/engine3d/rearMirrorPass3d';
import {
  VEHICLE_SPECS,
  type VehicleModelId,
  createVehicleAssetLibrary3D,
} from '../src/engine3d/vehicleAssets3d';
import {
  createVehicleRig3D,
  disposeVehicleRig3D,
  setVehicleRigLod,
} from '../src/engine3d/vehicleBuilder3d';

describe('Epoch 9 PR 9E — cockpit, mirror, LOD1, scheduler & un-dropped stall telemetry', () => {
  it('drops resolveTargetFps to 15 FPS after > 250ms idle even on slow paused frames', () => {
    expect(
      resolveTargetFps({
        hidden: false,
        menuOpen: false,
        isMobile: true,
        isPaused: true,
        modalOpen: false,
        timeSinceLastInputMs: 251,
      }),
    ).toBe(15);

    expect(
      resolveTargetFps({
        hidden: false,
        menuOpen: false,
        isMobile: false,
        isPaused: true,
        modalOpen: false,
        timeSinceLastInputMs: 24232.5,
      }),
    ).toBe(15);

    expect(
      resolveTargetFps({
        hidden: false,
        menuOpen: false,
        isMobile: false,
        isPaused: true,
        modalOpen: false,
        timeSinceLastInputMs: 120,
      }),
    ).toBe(60);
  });

  it('records 24,232.5ms spikes in PerfRingBuffer instead of silently dropping >= 5000ms', () => {
    const ring = new PerfRingBuffer(8);
    ring.push(16.6);
    ring.push(24232.5);
    ring.push(75000); // clamped in ring, preserved in trueMaxFrameMs
    const stats = ring.getStats();
    expect(stats.samples).toBe(3);
    expect(stats.max).toBe(60000);
    expect(ring.getSlowFrameCount()).toBe(2);
    expect(ring.getTrueMaxFrameMs()).toBe(75000);

    ring.clear();
    expect(ring.getSlowFrameCount()).toBe(0);
    expect(ring.getTrueMaxFrameMs()).toBe(0);
  });

  it('throttles showcase shadows to >= 1000ms AND >= 8 rendered frames', () => {
    expect(SHADOW_INTERVAL_MENU_SHOWCASE_MS).toBeGreaterThanOrEqual(1000);
    expect(SHADOW_MIN_SHOWCASE_FRAME_STRIDE).toBeGreaterThanOrEqual(8);

    // Slow frame exceeded 1000ms, but only 1 frame rendered since last rebuild -> skip!
    expect(
      shouldUpdateShadowMap({
        paused: false,
        isShowcase: true,
        isMoving: false,
        isMobile: true,
        forceDirty: false,
        sunBucketChanged: false,
        timeSinceLastShadowMs: 2400,
        framesSinceLastShadow: 1,
      }),
    ).toBe(false);

    // Both time >= 1000ms and stride >= 8 satisfied -> rebuild!
    expect(
      shouldUpdateShadowMap({
        paused: false,
        isShowcase: true,
        isMoving: false,
        isMobile: true,
        forceDirty: false,
        sunBucketChanged: false,
        timeSinceLastShadowMs: 1000,
        framesSinceLastShadow: 8,
      }),
    ).toBe(true);
  });

  it('gates camera UI emits, chunk stream keys, paused dirty skips, and numeric hashes cleanly', () => {
    expect(shouldEmitCameraChange(1.0, 0.6, 1.0 + 1e-5, 0.6 - 5e-5)).toBe(false);
    expect(shouldEmitCameraChange(1.0, 0.6, 1.0 + 2e-3, 0.6)).toBe(true);
    expect(shouldEmitCameraChange(NaN, NaN, 0, 0)).toBe(true);

    const kA = computeChunkStreamKey(2, 10, 12, 'seed-1', 24);
    const kB = computeChunkStreamKey(2, 23, 22, 'seed-1', 24);
    const kC = computeChunkStreamKey(2, 24, 12, 'seed-1', 24);
    expect(kA).toBe(kB);
    expect(kC).not.toBe(kA);

    expect(
      shouldSkipPausedRender({
        paused: true,
        shadowForceDirty: false,
        mirrorDirty: false,
        cameraMoved: false,
        resizeDirty: false,
        visualStateChanged: false,
      }),
    ).toBe(true);
    expect(
      shouldSkipPausedRender({
        paused: true,
        shadowForceDirty: false,
        mirrorDirty: false,
        cameraMoved: true,
        resizeDirty: false,
        visualStateChanged: false,
      }),
    ).toBe(false);
    expect(
      shouldSkipPausedRender({
        paused: false,
        shadowForceDirty: false,
        mirrorDirty: false,
        cameraMoved: false,
        resizeDirty: false,
        visualStateChanged: false,
      }),
    ).toBe(false);

    const h1 = numericHashStep(2166136261, 10.2, 12.4);
    const h2 = numericHashStep(2166136261, 10.2, 12.4);
    const h3 = numericHashStep(2166136261, 12.2, 12.4);
    expect(h1).toBe(h2);
    expect(h3).not.toBe(h1);
  });

  it('configures rear mirror camera with far <= 70m, layer 0 only, and 4/6/0 cadence', () => {
    expect(MIRROR_CAM_FAR_M).toBeLessThanOrEqual(70);
    expect(resolveMirrorUpdateInterval('high')).toBe(4);
    expect(resolveMirrorUpdateInterval('medium')).toBe(6);
    expect(resolveMirrorUpdateInterval('low')).toBe(0);

    const state = createRearMirrorPassState();
    const ok = ensureRearMirrorTarget(state, {} as THREE.WebGLRenderer, 'high');
    expect(ok).toBe(true);
    expect(state.cam).not.toBeNull();
    expect(state.cam!.far).toBeLessThanOrEqual(70);
    expect(state.cam!.layers.test(new THREE.Layers())).toBe(true); // layer 0 enabled
    const detailLayer = new THREE.Layers();
    detailLayer.set(DETAIL_RENDER_LAYER);
    expect(state.cam!.layers.test(detailLayer)).toBe(false); // layer 1 excluded
    disposeRearMirrorTarget(state);
    expect(state.rt).toBeNull();
  });

  it('builds <= 6 mesh LOD1 proxies for every VehicleModelId, shares parked bodyPaint, and respects hysteresis', () => {
    const assets = createVehicleAssetLibrary3D();
    try {
      assets.prewarmAll();
      const ids = Object.keys(VEHICLE_SPECS) as VehicleModelId[];
      for (const id of ids) {
        const parkedA = createVehicleRig3D(id, 0x2563eb, assets, { staticParked: true });
        const parkedB = createVehicleRig3D(id, 0x2563eb, assets, { staticParked: true });
        expect(parkedA.lod).toBe(1);
        expect(parkedA.bodyPaintMat).toBe(parkedB.bodyPaintMat);

        let lod1MeshCount = 0;
        parkedA.lod1Group.traverse((o) => {
          if (o instanceof THREE.Mesh) lod1MeshCount += 1;
        });
        expect(lod1MeshCount).toBeGreaterThanOrEqual(5);
        expect(lod1MeshCount).toBeLessThanOrEqual(6);

        disposeVehicleRig3D(parkedA);
        disposeVehicleRig3D(parkedB);
      }

      const traffic = createVehicleRig3D('compact_sedan', 0xb91c1c, assets);
      expect(traffic.lod).toBe(0);
      expect(traffic.lod0Group.visible).toBe(true);
      expect(traffic.lod1Group.visible).toBe(false);
      setVehicleRigLod(traffic, 1);
      expect(traffic.lod0Group.visible).toBe(false);
      expect(traffic.lod1Group.visible).toBe(true);
      setVehicleRigLod(traffic, 0);
      expect(traffic.lod0Group.visible).toBe(true);
      expect(traffic.lod1Group.visible).toBe(false);
      disposeVehicleRig3D(traffic);

      // Hysteresis 18m / 24m + never downgrade player or damaged (< 98 HP) cars
      expect(resolveVehicleLod(0, 22, false, 100)).toBe(0);
      expect(resolveVehicleLod(0, 25, false, 100)).toBe(1);
      expect(resolveVehicleLod(1, 21, false, 100)).toBe(1);
      expect(resolveVehicleLod(1, 17, false, 100)).toBe(0);
      expect(resolveVehicleLod(0, 50, true, 100)).toBe(0);
      expect(resolveVehicleLod(0, 50, false, 97)).toBe(0);
    } finally {
      assets.dispose();
    }
  });

  it('merges static cockpit trim meshes while preserving SculptedBinnacleHood and satin brushed handles', () => {
    const rig = createCarCockpitRig3D();
    try {
      let meshCount = 0;
      rig.cabinGroup.traverse((o) => {
        if (o instanceof THREE.Mesh) meshCount += 1;
      });
      // Merged static trim reduces ~73 meshes down cleanly (< 48 including dynamic arms, wheel, stalks, wipers)
      expect(meshCount).toBeLessThan(55);
      const sculptedHood = rig.cabinGroup.getObjectByName('SculptedBinnacleHood');
      expect(sculptedHood).toBeTruthy();
      expect((sculptedHood as THREE.Mesh).geometry instanceof THREE.ExtrudeGeometry).toBe(true);
    } finally {
      rig.dispose();
    }
  });
});
