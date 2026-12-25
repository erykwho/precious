import * as THREE from 'three';
import type { CollisionFeedbackEvent, GameSnapshot } from '@precious/core';
import type { CameraController } from './cameraController';
import type { ImpactBurstOptions, LightingAtmosphere3D } from './lightingAtmosphere3d';
import {
  type MaxFrameDebugInfo,
  type PerfDebugInfo,
  type PerfPhaseTimingMs,
  type PerfRingBuffer,
  type RollingRateCounter,
  type ShadowMapDiagInfo,
  shouldUpdateShadowMap,
} from './perfScheduler';
import type { GraphicsQualityMode, PostProcessing3D } from './postProcessing3d';
import { computeSceneBreakdown } from './sceneBreakdown3d';
import type { CameraMode } from './types';
import { tileToWorld3D } from './worldCoords';

export const MAX_SEEN_COLLISION_IDS = 128;

export interface CollisionDedupState {
  seenIds: Set<number>;
  queue: number[];
  lastCarHealth: number | null;
  lastCurbBumpSeq: number;
}

export function createCollisionDedupState(): CollisionDedupState {
  return {
    seenIds: new Set(),
    queue: [],
    lastCarHealth: null,
    lastCurbBumpSeq: 0,
  };
}

export function resetCollisionDedupState(state: CollisionDedupState): void {
  state.seenIds.clear();
  state.queue.length = 0;
  state.lastCarHealth = null;
  state.lastCurbBumpSeq = 0;
}

export function triggerImpactEffect3D(params: {
  tx: number;
  ty: number;
  intensity: number;
  event?: Partial<CollisionFeedbackEvent>;
  snapshot: GameSnapshot | null;
  cameraMode: CameraMode;
  cameraController: CameraController;
  lighting: LightingAtmosphere3D | null;
  carColorHex?: number;
}): void {
  const { tx, ty, intensity, event, snapshot, cameraMode, cameraController, lighting, carColorHex } = params;
  const inCar = snapshot?.car.inCar ?? false;
  const isCockpit = inCar && cameraMode === 'first_person';
  const clampedIntensity = Math.min(1.35, Math.max(0.2, intensity));
  const dirX = event?.normalX ?? 0;
  const dirZ = event?.normalY ?? 0;
  const highSpeedImpact = (event?.magnitude ?? 0) >= 7.5;
  const shakeIntensity = highSpeedImpact
    ? Math.min(1.35, Math.max(0.95, clampedIntensity * 1.12))
    : Math.min(1.2, clampedIntensity);
  cameraController.triggerShake(shakeIntensity, highSpeedImpact ? 0.38 : 0.34, dirX, dirZ, {
    isInCarCockpit: isCockpit,
    seatbeltFastened: snapshot?.car.seatbeltFastened ?? false,
  });
  const hitStop = clampedIntensity > 0.85 ? 0.052 : clampedIntensity > 0.55 ? 0.036 : 0.02;
  cameraController.triggerHitStop(hitStop);
  if (lighting) {
    const p = tileToWorld3D(tx, ty, 0.82);
    const burstOpts: ImpactBurstOptions = {
      normalX: event?.normalX,
      normalZ: event?.normalY,
      material: event?.material,
      glassBroken: event?.glassBroken,
      brokenPropKind: event?.brokenPropKind,
      sparkCount: event?.sparkCount,
      carColorHex,
    };
    lighting.spawnImpactBurst(p.x, p.y, p.z, clampedIntensity, burstOpts);
  }
}

export function processCollisionFeedback(params: {
  state: CollisionDedupState;
  snapshot: GameSnapshot;
  onTrigger: (tx: number, ty: number, intensity: number, event?: Partial<CollisionFeedbackEvent>) => void;
  onCurbBump?: (tx: number, ty: number, bumpSpeed: number) => void;
}): void {
  const { state, snapshot, onTrigger, onCurbBump } = params;
  let firedCollisionEvent = false;
  for (const ev of snapshot.collisionEvents) {
    if (!state.seenIds.has(ev.id)) {
      state.seenIds.add(ev.id);
      state.queue.push(ev.id);
      while (state.queue.length > MAX_SEEN_COLLISION_IDS) {
        const oldest = state.queue.shift();
        if (oldest !== undefined) state.seenIds.delete(oldest);
      }
      const impIntensity =
        typeof ev.impulseMagnitude === 'number' && Number.isFinite(ev.impulseMagnitude)
          ? Math.min(1.35, Math.max(0.28, ev.impulseMagnitude / 4.2))
          : Math.min(1.35, ev.magnitude / 6.0);
      onTrigger(ev.x, ev.y, impIntensity, ev);
      firedCollisionEvent = true;
    }
  }
  // Safety fallback ONLY when NO unseen CollisionFeedbackEvent fired (eliminates double-trigger!)
  if (
    !firedCollisionEvent &&
    state.lastCarHealth !== null &&
    snapshot.carHealth < state.lastCarHealth - 1.5 &&
    Math.abs(snapshot.car.speed) > 0.35
  ) {
    const dmg = state.lastCarHealth - snapshot.carHealth;
    onTrigger(snapshot.car.x, snapshot.car.y, Math.min(1.15, 0.35 + dmg * 0.06));
  }
  state.lastCarHealth = snapshot.carHealth;

  // Transient curb-hop camera rebound kick (does NOT pause simulation clock)
  const curbSeq = snapshot.car.curbBumpSeq ?? 0;
  if (curbSeq > state.lastCurbBumpSeq) {
    state.lastCurbBumpSeq = curbSeq;
    const bumpSpeed = snapshot.car.curbBumpSpeed ?? 2.0;
    onCurbBump?.(snapshot.car.x, snapshot.car.y, bumpSpeed);
  }
}

export interface ShadowScheduleState {
  lastShadowTimeMs: number;
  shadowForceDirty: boolean;
  lastSunShadowKey: string;
  lastCutawayKey: string;
  lastPlayerX: number;
  lastPlayerY: number;
  lastCarX: number;
  lastCarY: number;
  lastCarH: number;
  lastNpcHash: number;
  lastTrafficHash: number;
  framesSinceLastShadow: number;
}

export function createShadowScheduleState(): ShadowScheduleState {
  return {
    lastShadowTimeMs: -Infinity,
    shadowForceDirty: true,
    lastSunShadowKey: '',
    lastCutawayKey: '',
    lastPlayerX: NaN,
    lastPlayerY: NaN,
    lastCarX: NaN,
    lastCarY: NaN,
    lastCarH: NaN,
    lastNpcHash: 0,
    lastTrafficHash: 0,
    framesSinceLastShadow: 0,
  };
}

export function evaluateShadowSchedule(params: {
  state: ShadowScheduleState;
  renderer: THREE.WebGLRenderer;
  lighting: LightingAtmosphere3D;
  snapshot: GameSnapshot;
  activeBuildingId: string | null;
  effectiveMode: CameraMode;
  npcHash: number;
  trafficHash: number;
  paused: boolean;
  isShowcase: boolean;
  isMobileViewport: boolean;
  frameNowMs: number;
  shadowRate: RollingRateCounter;
}): boolean {
  const {
    state,
    renderer,
    lighting,
    snapshot,
    activeBuildingId,
    effectiveMode,
    npcHash,
    trafficHash,
    paused,
    isShowcase,
    isMobileViewport,
    frameNowMs,
    shadowRate,
  } = params;

  const sunKey = lighting.getSunShadowKey();
  const sunBucketChanged = sunKey !== state.lastSunShadowKey;
  const cutawayKey = `${activeBuildingId ?? ''}:${effectiveMode}:${snapshot.openDoors.length}:${snapshot.lockedDoors.length}`;
  if (cutawayKey !== state.lastCutawayKey) {
    state.lastCutawayKey = cutawayKey;
    state.shadowForceDirty = true;
  }
  const entityMoved =
    !Number.isFinite(state.lastPlayerX) ||
    Math.hypot(snapshot.player.x - state.lastPlayerX, snapshot.player.y - state.lastPlayerY) > 0.025 ||
    Math.hypot(snapshot.car.x - state.lastCarX, snapshot.car.y - state.lastCarY) > 0.025 ||
    Math.abs(snapshot.car.heading - state.lastCarH) > 0.02 ||
    npcHash !== state.lastNpcHash ||
    trafficHash !== state.lastTrafficHash;

  const shadowUpdated = shouldUpdateShadowMap({
    paused,
    isShowcase,
    isMoving: entityMoved,
    isMobile: isMobileViewport,
    forceDirty: state.shadowForceDirty,
    sunBucketChanged,
    timeSinceLastShadowMs: frameNowMs - state.lastShadowTimeMs,
    framesSinceLastShadow: state.framesSinceLastShadow,
  });
  if (shadowUpdated) {
    renderer.shadowMap.needsUpdate = true;
    state.lastShadowTimeMs = frameNowMs;
    state.framesSinceLastShadow = 0;
    state.shadowForceDirty = false;
    state.lastSunShadowKey = sunKey;
    state.lastPlayerX = snapshot.player.x;
    state.lastPlayerY = snapshot.player.y;
    state.lastCarX = snapshot.car.x;
    state.lastCarY = snapshot.car.y;
    state.lastCarH = snapshot.car.heading;
    state.lastNpcHash = npcHash;
    state.lastTrafficHash = trafficHash;
    shadowRate.record(frameNowMs);
  } else {
    state.framesSinceLastShadow += 1;
  }
  return shadowUpdated;
}

export function buildPerfDebugInfo(params: {
  mounted: boolean;
  renderer: THREE.WebGLRenderer | null;
  postProcessing: PostProcessing3D | null;
  graphicsQuality: GraphicsQualityMode;
  lastMainCalls: number;
  lastMirrorCalls: number;
  lastShadowCalls: number;
  lastMainTris: number;
  lastShadowTris: number;
  lastMirrorTris: number;
  lastShadowUpdated: boolean;
  shadowDiag: ShadowMapDiagInfo;
  shadowRate: RollingRateCounter;
  mirrorRate: RollingRateCounter;
  lastRenderPassesPerFrame: number;
  lighting: LightingAtmosphere3D | null;
  lastVisibleChunks: number;
  chunkCacheSize: number;
  lastCulledRigs: number;
  lastOceanCulled: boolean;
  currentTargetFps: number;
  frameMsRing: PerfRingBuffer;
  maxFrameInfo: MaxFrameDebugInfo | null;
  phaseTimings: PerfPhaseTimingMs;
  breakdownTargets?: {
    scene: THREE.Scene | null;
    viewmodelScene: THREE.Scene | null;
    carCockpitRoot?: THREE.Object3D | null;
    playerCarRoot?: THREE.Object3D | null;
    horizonGroup: THREE.Group | null;
    roadGroup?: THREE.Group | null;
    oceanGroup?: THREE.Group | null;
    wetWeatherGroup?: THREE.Group | null;
    particlesGroup?: THREE.Group | null;
    skidMesh?: THREE.Object3D | null;
  };
}): PerfDebugInfo {
  const info = params.renderer?.info;
  const mode = !params.mounted
    ? 'unmounted'
    : params.postProcessing?.isUsingComposer()
      ? `composer-bloom-${params.graphicsQuality}`
      : params.graphicsQuality === 'low'
        ? 'direct-aces-low'
        : 'direct-aces-no-bloom';
  const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
  const out: PerfDebugInfo = {
    calls: info?.render.calls ?? 0,
    mainCalls: params.lastMainCalls,
    mirrorCalls: params.lastMirrorCalls,
    shadowCalls: params.lastShadowCalls,
    triangles: info?.render.triangles ?? 0,
    mainTris: params.lastMainTris,
    shadowTris: params.lastShadowTris,
    mirrorTris: params.lastMirrorTris,
    shadowUpdated: params.lastShadowUpdated,
    shadowDiag: { ...params.shadowDiag },
    geometries: info?.memory.geometries ?? 0,
    textures: info?.memory.textures ?? 0,
    programCount: info?.programs?.length ?? 0,
    shadowUpdatesPerSec: params.shadowRate.getRatePerSec(nowMs),
    renderPassesPerFrame: params.lastRenderPassesPerFrame,
    mirrorUpdatesPerSec: params.mirrorRate.getRatePerSec(nowMs),
    activePointLights: params.lighting?.getActivePointLightCount() ?? 0,
    visibleChunks: params.lastVisibleChunks,
    totalChunks: params.chunkCacheSize,
    cachedChunks: params.chunkCacheSize,
    culledRigs: params.lastCulledRigs,
    pmremBakes: params.lighting?.getPmremBakeCount() ?? 0,
    oceanCulled: params.lastOceanCulled,
    targetFps: params.currentTargetFps,
    slowFrameCount: params.frameMsRing.getSlowFrameCount(),
    trueMaxFrameMs: params.frameMsRing.getTrueMaxFrameMs(),
    maxFrameInfo: params.maxFrameInfo
      ? { ...params.maxFrameInfo, phases: { ...params.maxFrameInfo.phases } }
      : null,
    phases: { ...params.phaseTimings },
    frameMs: params.frameMsRing.getStats(),
    rendererMode: mode,
  };
  if (params.breakdownTargets) {
    out.breakdown = computeSceneBreakdown(params.breakdownTargets);
  }
  return out;
}
