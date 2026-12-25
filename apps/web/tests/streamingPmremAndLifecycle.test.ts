import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createCharacterRig3D, setCharacterRigLod } from '../src/engine3d/characterBuilder3d';
import {
  MAX_CACHED_CHUNKS,
  selectChunksToBuildThisFrame,
  selectLruChunksToEvict,
} from '../src/engine3d/perfScheduler';
import { ROAD_SECTOR_GRID, buildRoadRibbons3D } from '../src/engine3d/roadRibbonBuilder3d';
import {
  MAX_PMREM_SLOTS,
  SkyDome3D,
  computeEnvSlotKey,
  resolveSkyPhaseSlot,
} from '../src/engine3d/skyDome3d';
import { ThreeWorldRenderer, disposeGroup } from '../src/engine3d/ThreeWorldRenderer';
import { createVehicleRig3D, setVehicleShadowCasting } from '../src/engine3d/vehicleBuilder3d';
import type { WorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';
import {
  AUTOSAVE_INTERVAL_SEC,
  scheduleIdleTask,
  shouldApplyInitResult,
} from '../src/storage/saveGuard';

describe('Epoch 9 PR 9C streaming, PMREM slot cache, culling, and lifecycle resilience', () => {
  it('guards async init() hydration with life generation and schedules 10s idle autosaves', () => {
    expect(AUTOSAVE_INTERVAL_SEC).toBe(10.0);
    expect(shouldApplyInitResult(0, 0, false)).toBe(true);
    expect(shouldApplyInitResult(0, 1, false)).toBe(false); // user started new life during hydration
    expect(shouldApplyInitResult(1, 1, true)).toBe(false); // unmounted

    vi.useFakeTimers();
    try {
      const fn = vi.fn();
      const cancel = scheduleIdleTask(fn);
      cancel();
      vi.runAllTimers();
      expect(fn).not.toHaveBeenCalled();

      const fn2 = vi.fn();
      scheduleIdleTask(fn2);
      vi.runAllTimers();
      expect(fn2).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('streams at most 1 uncached chunk per frame (player chunk first, then nearest) with LRU cap 40', () => {
    const keyFn = (cx: number, cy: number) => `${cx},${cy}`;
    const chunks = [
      { cx: 5, cy: 5 },
      { cx: 1, cy: 0 },
      { cx: 0, cy: 0 },
      { cx: 2, cy: 2 },
    ];
    const cached = new Set<string>();

    // First frame builds ONLY the player's immediate chunk (0,0)
    const first = selectChunksToBuildThisFrame(chunks, keyFn, cached, 0, 0, '0,0', 1);
    expect(first).toEqual([{ cx: 0, cy: 0 }]);
    cached.add('0,0');

    // Next frame builds nearest remaining chunk (1,0)
    const second = selectChunksToBuildThisFrame(chunks, keyFn, cached, 0, 0, '0,0', 1);
    expect(second).toEqual([{ cx: 1, cy: 0 }]);
    cached.add('1,0');

    // Teleport prioritizes immediate chunk even if another uncached chunk happens to be closer to focus
    const teleportPick = selectChunksToBuildThisFrame(chunks, keyFn, cached, 1, 1, '5,5', 1);
    expect(teleportPick).toEqual([{ cx: 5, cy: 5 }]);

    // LRU retains up to 40 chunks and evicts oldest inactive entries first
    expect(MAX_CACHED_CHUNKS).toBe(40);
    const active = new Set<string>(['c0', 'c1']);
    const entries = Array.from({ length: 43 }, (_, idx) => ({
      key: `c${idx}`,
      lastUsedFrame: idx === 0 ? 1 : idx === 1 ? 2 : idx === 5 ? 0 : idx + 10,
    }));
    const evicted = selectLruChunksToEvict(entries, active, MAX_CACHED_CHUNKS);
    expect(evicted).toEqual(['c5', 'c2', 'c3']); // c0/c1 protected as active!
  });

  it('partitions RoadRibbons3D into 2x2 regional world sectors with Box3 frustum bounds', () => {
    const dummyMat = new THREE.MeshBasicMaterial();
    const lib = {
      grassVerge: dummyMat,
      gravelShoulder: dummyMat,
      roadRibbon: dummyMat,
      curb: dummyMat,
      bridgeDeck: dummyMat,
      stoneTrim: dummyMat,
      gravel: dummyMat,
      water: dummyMat,
      roadLineYellow: dummyMat,
      roadLineWhite: dummyMat,
      ironDark: dummyMat,
      concreteDark: dummyMat,
    } as unknown as WorldMaterialLibrary3D;

    const rs = buildRoadRibbons3D(lib);
    expect(ROAD_SECTOR_GRID).toBe(2);
    expect(rs.sectors.length).toBeGreaterThanOrEqual(2);
    expect(rs.sectors.length).toBeLessThanOrEqual(ROAD_SECTOR_GRID * ROAD_SECTOR_GRID);

    // Every sector has finite non-empty Box3 bounds and a frustum over Vila Aurora culls far sectors
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 120);
    cam.position.set(16, 20, 20);
    cam.lookAt(16, 0, 16);
    cam.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    );
    let visibleSectors = 0;
    for (const s of rs.sectors) {
      expect(s.bounds.isEmpty()).toBe(false);
      if (frustum.intersectsBox(s.bounds)) visibleSectors += 1;
    }
    expect(visibleSectors).toBeGreaterThan(0);
    expect(visibleSectors).toBeLessThan(rs.sectors.length);

    disposeGroup(rs.group);
    dummyMat.dispose();
  });

  it('reuses PMREM slot cache across 20-game-minute steps without re-baking', () => {
    expect(MAX_PMREM_SLOTS).toBe(18);
    expect(resolveSkyPhaseSlot(8, 0)).toBe('morning');
    expect(resolveSkyPhaseSlot(12, 0)).toBe('noon');
    expect(resolveSkyPhaseSlot(17, 15)).toBe('golden');
    expect(computeEnvSlotKey(12, 0, 'clear')).toBe(computeEnvSlotKey(12, 40, 'clear'));
    expect(computeEnvSlotKey(12, 0, 'rain')).toBe(computeEnvSlotKey(12, 0, 'overcast'));
    expect(computeEnvSlotKey(12, 0, 'storm')).toBe('storm:noon');

    const scene = new THREE.Scene();
    const sky = new SkyDome3D(scene, true);
    const fakeRT = new THREE.WebGLRenderTarget(16, 16);
    const mockFromCubemap = vi.fn(() => fakeRT);
    const mockCubeUpdate = vi.fn();
    const fakeRenderer = {
      getRenderTarget: vi.fn(() => null),
      setRenderTarget: vi.fn(),
    } as unknown as THREE.WebGLRenderer;

    // Seed internal PMREM stubs so we exercise the exact slot cache path without a real WebGL context
    const skyAny = sky as unknown as {
      pmrem: { fromCubemap: typeof mockFromCubemap; dispose: () => void };
      cubeRT: { texture: THREE.Texture; dispose: () => void };
      cubeCamera: { update: typeof mockCubeUpdate };
    };
    skyAny.pmrem = { fromCubemap: mockFromCubemap, dispose: vi.fn() };
    skyAny.cubeRT = { texture: new THREE.Texture(), dispose: vi.fn() };
    skyAny.cubeCamera = { update: mockCubeUpdate };

    // Stepping across 12:00 -> 12:20 -> 12:40 -> 13:00 stays inside 'clear:noon' -> strictly 1 bake!
    for (const min of [0, 20, 40, 60]) {
      sky.update({
        scene,
        renderer: fakeRenderer,
        hour: 12 + Math.floor(min / 60),
        minute: min % 60,
        weatherKind: 'clear',
        weatherIntensity: 0,
        simTime: min,
        lightningFlash: 0,
      });
    }
    expect(sky.getEnvBakeCount()).toBe(1);
    expect(mockCubeUpdate).toHaveBeenCalledTimes(1);

    // Switching to night triggers a 2nd bake; returning to noon REUSES slot 1 (still 2 total bakes!)
    sky.update({
      scene,
      renderer: fakeRenderer,
      hour: 22,
      minute: 0,
      weatherKind: 'clear',
      weatherIntensity: 0,
      simTime: 100,
      lightningFlash: 0,
    });
    expect(sky.getEnvBakeCount()).toBe(2);

    sky.update({
      scene,
      renderer: fakeRenderer,
      hour: 12,
      minute: 30,
      weatherKind: 'clear',
      weatherIntensity: 0,
      simTime: 120,
      lightningFlash: 0,
    });
    expect(sky.getEnvBakeCount()).toBe(2);
    expect(sky.getCachedEnvSlotCount()).toBe(2);

    // Invalidation clears cache cleanly for webglcontextrestored
    sky.invalidatePmremCache(scene);
    expect(sky.getCachedEnvSlotCount()).toBe(0);
    expect(scene.environment).toBeNull();
    sky.dispose(scene);
  });

  it('toggles character rig LOD and parked car shadows in-place without recreating rigs', () => {
    const rig = createCharacterRig3D({
      skinHex: 0xd9a882,
      hairHex: 0x3b2a1e,
      hairStyle: 'short',
      bodyBuild: 'average',
      heightScale: 1,
      shoulderScale: 1,
      facialHair: 'none',
      glasses: 'round',
      shirtHex: 0x2563eb,
      jacketHex: 0x1e293b,
      pantsHex: 0x334155,
      shoeHex: 0x111827,
      accentHex: 0xe2e8f0,
      umbrellaHex: 0x1f2937,
    });
    expect(rig.lod).toBe(1);
    expect(rig.detailMeshes.length).toBeGreaterThan(0);
    expect(rig.detailMeshes.every((m) => m.visible)).toBe(true);
    setCharacterRigLod(rig, 2);
    expect(rig.lod).toBe(2);
    expect(rig.detailMeshes.every((m) => !m.visible)).toBe(true);
    expect(rig.detailShadowMeshes.every((m) => !m.castShadow)).toBe(true);
    setCharacterRigLod(rig, 1);
    expect(rig.detailMeshes.every((m) => m.visible)).toBe(true);
    expect(rig.detailShadowMeshes.every((m) => m.castShadow)).toBe(true);

    const car = createVehicleRig3D('compact_sedan', 0x3b82f6);
    expect(car.shadowCasterMeshes.length).toBeGreaterThan(0);
    setVehicleShadowCasting(car, false);
    expect(car.shadowCasterMeshes.every((m) => !m.castShadow)).toBe(true);
    setVehicleShadowCasting(car, true);
    expect(car.shadowCasterMeshes.every((m) => m.castShadow)).toBe(true);
  });

  it('handles webglcontextlost and webglcontextrestored safely and exposes new PerfDebugInfo counters', () => {
    const onContextRestored = vi.fn();
    const renderer = new ThreeWorldRenderer({
      onTapTile: () => {},
      onTapNpc: () => {},
      onTapCar: () => {},
      onContextRestored,
    });

    const el = new EventTarget() as unknown as HTMLCanvasElement;
    // Wire real listener registration via private bindEvents contract
    (renderer as unknown as { bindEvents: (c: HTMLCanvasElement) => void }).bindEvents(el);

    const lostEv = new Event('webglcontextlost', { cancelable: true });
    el.dispatchEvent(lostEv);
    expect(lostEv.defaultPrevented).toBe(true);
    expect(renderer.isContextLost()).toBe(true);

    // Calling render() while context is lost must cleanly no-op without throwing
    expect(() => renderer.render({} as never, [], 0.016)).not.toThrow();

    el.dispatchEvent(new Event('webglcontextrestored'));
    expect(renderer.isContextLost()).toBe(false);
    expect(onContextRestored).toHaveBeenCalledTimes(1);

    const info = renderer.getPerfDebugInfo();
    expect(info.cachedChunks).toBe(0);
    expect(info.culledRigs).toBe(0);
    expect(info.pmremBakes).toBe(0);
    (renderer as unknown as { unbindEvents: (c: HTMLCanvasElement) => void }).unbindEvents(el);
  });
});
