import * as THREE from 'three';

export interface FrameMsStats {
  samples: number;
  min: number;
  med: number;
  avg: number;
  max: number;
}

export interface PerfPhaseTimingMs {
  simStepMs: number;
  chunksQueryMs: number;
  syncChunksMs: number;
  updateMs: number;
  mirrorMs: number;
  mainRenderMs: number;
}

export interface MaxFrameDebugInfo {
  frameMs: number;
  calls: number;
  mainCalls: number;
  shadowCalls: number;
  mirrorCalls: number;
  texDelta: number;
  geomDelta: number;
  programCount: number;
  shadowUpdated: boolean;
  mirrorUpdated: boolean;
  phases: PerfPhaseTimingMs;
}

export interface SceneBreakdownEntry {
  category: string;
  calls: number;
  tris: number;
  instMeshes: number;
  uniqueMats: number;
}

export interface ShadowMapDiagInfo {
  invocations: number;
  lightsLen: number;
  scopeNeedsUpdate: boolean;
  scopeAutoUpdate: boolean;
  callsDelta: number;
  trisDelta: number;
}

export interface PerfDebugInfo {
  calls: number;
  mainCalls: number;
  mirrorCalls: number;
  shadowCalls: number;
  triangles: number;
  mainTris: number;
  shadowTris: number;
  mirrorTris: number;
  shadowUpdated: boolean;
  shadowDiag?: ShadowMapDiagInfo;
  geometries: number;
  textures: number;
  programCount?: number;
  shadowUpdatesPerSec: number;
  renderPassesPerFrame: number;
  mirrorUpdatesPerSec: number;
  activePointLights: number;
  visibleChunks: number;
  totalChunks: number;
  cachedChunks: number;
  culledRigs: number;
  pmremBakes: number;
  oceanCulled: boolean;
  targetFps: number;
  slowFrameCount: number;
  trueMaxFrameMs: number;
  maxFrameInfo: MaxFrameDebugInfo | null;
  phases: PerfPhaseTimingMs;
  frameMs: FrameMsStats;
  rendererMode: string;
  breakdown?: SceneBreakdownEntry[];
}

export const MAX_CACHED_CHUNKS = 40;
export const RIG_CULL_DIST_M = 85;
export const RIG_CULL_DIST_SQ = RIG_CULL_DIST_M * RIG_CULL_DIST_M;
export const PARKED_CAR_SHADOW_DIST_M = 32;
export const PARKED_CAR_SHADOW_DIST_SQ = PARKED_CAR_SHADOW_DIST_M * PARKED_CAR_SHADOW_DIST_M;
export const MAX_CHUNKS_BUILT_PER_FRAME = 1;
export const PARKED_CARS_PER_FRAME_BUDGET = 2;

/** Dedicated render layer enabled on main camera, excluded from low-res rear-view mirror pass. */
export const DETAIL_RENDER_LAYER = 1;
/** Rear-view mirror camera far clip (at 256x64px with fog, objects beyond 70m are < 1px). */
export const MIRROR_CAM_FAR_M = 70;

/** Vehicle LOD hysteresis thresholds (meters) — never downgrade player or damaged (<98% HP) rigs. */
export const VEHICLE_LOD0_ENTER_M = 18;
export const VEHICLE_LOD1_ENTER_M = 24;
export const VEHICLE_LOD_MIN_HEALTH_FOR_PROXY = 98;

/** Frame delta recording bounds (prevents silent dropping of multi-second stalls). */
export const SLOW_FRAME_THRESHOLD_MS = 500;
export const MAX_RECORDED_FRAME_MS = 60_000;

/** Camera angle epsilon required before emitting UI angle callbacks (stops stale idle resets). */
export const CAMERA_EMIT_EPS_RAD = 1e-4;

export type MirrorQualityMode = 'low' | 'medium' | 'high';

/**
 * Returns the rear-view mirror render interval in rendered frames:
 * - high: every 4 frames
 * - medium: every 6 frames
 * - low: 0 (disabled; uses lightweight dynamic canvas fallback)
 */
export function resolveMirrorUpdateInterval(quality: MirrorQualityMode): number {
  if (quality === 'high') return 4;
  if (quality === 'medium') return 6;
  return 0;
}

/**
 * Assigns an object and all its descendants to a single Three.js render layer.
 */
export function setObjectLayerRecursive(root: THREE.Object3D, layer: number): void {
  root.layers.set(layer);
  root.traverse((obj) => {
    obj.layers.set(layer);
  });
}

/**
 * Computes the chunk-coordinate cache key for `getVisibleChunks()` so driving within
 * the same chunk does not re-query chunk lists every frame.
 */
export function computeChunkStreamKey(
  chunkRadius: number,
  camTx: number,
  camTy: number,
  seed: string,
  chunkSize = 24,
): string {
  const safeSize = Math.max(1, Math.floor(chunkSize));
  const cx = Math.floor(camTx / safeSize);
  const cy = Math.floor(camTy / safeSize);
  return `${chunkRadius}:${cx}:${cy}:${seed}`;
}

/**
 * Returns true when camera yaw or pitch changed enough to notify React UI consumers.
 */
export function shouldEmitCameraChange(
  prevYaw: number,
  prevPitch: number,
  yaw: number,
  pitch: number,
  eps = CAMERA_EMIT_EPS_RAD,
): boolean {
  if (!Number.isFinite(prevYaw) || !Number.isFinite(prevPitch)) {
    return true;
  }
  return Math.abs(yaw - prevYaw) > eps || Math.abs(pitch - prevPitch) > eps;
}

export interface PausedRenderSkipFlags {
  paused: boolean;
  shadowForceDirty: boolean;
  mirrorDirty: boolean;
  cameraMoved: boolean;
  resizeDirty: boolean;
  visualStateChanged: boolean;
}

/**
 * Dirty-flag guard allowing completely stationary paused frames to skip GPU post-processing
 * and preserve the last framebuffer with 0 draw calls.
 */
export function shouldSkipPausedRender(flags: PausedRenderSkipFlags): boolean {
  return (
    flags.paused &&
    !flags.shadowForceDirty &&
    !flags.mirrorDirty &&
    !flags.cameraMoved &&
    !flags.resizeDirty &&
    !flags.visualStateChanged
  );
}

/**
 * Hysteresis-guarded vehicle LOD selector:
 * - Never downgrades player vehicle or vehicles with health < 98.
 * - Enters LOD0 below 26m; enters LOD1 above 32m.
 */
export function resolveVehicleLod(
  currentLod: 0 | 1,
  distM: number,
  isPlayer: boolean,
  health = 100,
): 0 | 1 {
  if (isPlayer || health < VEHICLE_LOD_MIN_HEALTH_FOR_PROXY) {
    return 0;
  }
  if (currentLod === 0 && distM > VEHICLE_LOD1_ENTER_M) {
    return 1;
  }
  if (currentLod === 1 && distM < VEHICLE_LOD0_ENTER_M) {
    return 0;
  }
  return currentLod;
}

/**
 * Zero-allocation numeric hash step replacing per-frame string concatenations.
 */
export function numericHashStep(acc: number, x: number, y: number): number {
  let h = acc | 0;
  const qx = Math.round(x * 4) | 0;
  const qy = Math.round(y * 4) | 0;
  h = Math.imul(h ^ qx, 2654435761) | 0;
  h = Math.imul(h ^ qy, 2246822519) | 0;
  return (h ^ (h >>> 13)) | 0;
}

/**
 * Selects at most `maxPerFrame` (default 1) uncached chunks to build this frame,
 * prioritizing the player's immediate chunk on spawn/teleport and otherwise sorting nearest-first.
 */
export function selectChunksToBuildThisFrame<T extends { cx: number; cy: number }>(
  chunks: ReadonlyArray<T>,
  chunkKeyFn: (cx: number, cy: number) => string,
  cachedKeys: ReadonlySet<string>,
  focusCx: number,
  focusCy: number,
  immediateKey: string | null,
  maxPerFrame = MAX_CHUNKS_BUILT_PER_FRAME,
): T[] {
  if (maxPerFrame <= 0) {
    return [];
  }
  const missing: Array<{ chunk: T; key: string; distSq: number }> = [];
  for (let i = 0; i < chunks.length; i += 1) {
    const c = chunks[i]!;
    const key = chunkKeyFn(c.cx, c.cy);
    if (cachedKeys.has(key)) continue;
    const dx = c.cx - focusCx;
    const dy = c.cy - focusCy;
    missing.push({ chunk: c, key, distSq: dx * dx + dy * dy });
  }
  if (missing.length === 0) {
    return [];
  }
  if (immediateKey) {
    const immIdx = missing.findIndex((m) => m.key === immediateKey);
    if (immIdx >= 0) {
      const imm = missing[immIdx]!;
      return [imm.chunk];
    }
  }
  missing.sort((a, b) => a.distSq - b.distSq);
  const count = Math.min(maxPerFrame, missing.length);
  const out: T[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(missing[i]!.chunk);
  }
  return out;
}

/**
 * Selects the least-recently-used chunk keys NOT in `activeKeys` to evict
 * once the cache exceeds `maxCached` (default 40).
 */
export function selectLruChunksToEvict(
  cacheEntries: ReadonlyArray<{ key: string; lastUsedFrame: number }>,
  activeKeys: ReadonlySet<string>,
  maxCached = MAX_CACHED_CHUNKS,
): string[] {
  const excess = cacheEntries.length - maxCached;
  if (excess <= 0) {
    return [];
  }
  const candidates: Array<{ key: string; lastUsedFrame: number }> = [];
  for (let i = 0; i < cacheEntries.length; i += 1) {
    const e = cacheEntries[i]!;
    if (!activeKeys.has(e.key)) {
      candidates.push(e);
    }
  }
  if (candidates.length === 0) {
    return [];
  }
  candidates.sort((a, b) => a.lastUsedFrame - b.lastUsedFrame);
  const evictCount = Math.min(excess, candidates.length);
  const out: string[] = [];
  for (let i = 0; i < evictCount; i += 1) {
    out.push(candidates[i]!.key);
  }
  return out;
}

export interface TargetFpsContext {
  hidden: boolean;
  menuOpen: boolean;
  isMobile: boolean;
  isPaused: boolean;
  modalOpen: boolean;
  timeSinceLastInputMs: number;
}

/** Idle delay before paused/modal views drop into 15 FPS low-power rendering. */
export const IDLE_POWER_SAVE_MS = 250;
export const TARGET_FPS_HIDDEN = 0;
export const TARGET_FPS_IDLE = 15;
export const TARGET_FPS_MENU_MOBILE = 30;
export const TARGET_FPS_MENU_DESKTOP = 45;
export const TARGET_FPS_ACTIVE = 60;

/**
 * Returns true when the tab/webview is hidden so rAF scheduling and audio can suspend completely.
 */
export function shouldSkipHiddenFrame(visibilityState?: string): boolean {
  return visibilityState === 'hidden';
}

/**
 * Pure thermal frame-rate cap scheduler with ZERO visual quality loss:
 * - Tab hidden -> 0 FPS (halt rAF completely + suspend AudioContext).
 * - MainMenu showcase -> 30 FPS mobile / 45 FPS desktop (smooth pan, half the heat).
 * - Paused or full modal open with no input for > 250ms -> 15 FPS low-power mode.
 * - Active gameplay (or paused/modal during active pointer/key interaction) -> 60 FPS cap
 *   (prevents 90/120Hz phones and 144/240Hz monitors burning unnecessary GPU/CPU power).
 */
export function resolveTargetFps(ctx: TargetFpsContext): number {
  if (ctx.hidden) {
    return TARGET_FPS_HIDDEN;
  }
  if (ctx.menuOpen) {
    return ctx.isMobile ? TARGET_FPS_MENU_MOBILE : TARGET_FPS_MENU_DESKTOP;
  }
  if (
    (ctx.isPaused || ctx.modalOpen) &&
    Number.isFinite(ctx.timeSinceLastInputMs) &&
    ctx.timeSinceLastInputMs > IDLE_POWER_SAVE_MS
  ) {
    return TARGET_FPS_IDLE;
  }
  return TARGET_FPS_ACTIVE;
}

/** Converts a target FPS cap to minimum frame interval in ms (Infinity when halted). */
export function getFrameIntervalMs(targetFps: number): number {
  if (!Number.isFinite(targetFps) || targetFps <= 0) {
    return Infinity;
  }
  return 1000 / targetFps;
}

export interface ShadowScheduleParams {
  paused: boolean;
  isShowcase: boolean;
  isMoving: boolean;
  isMobile: boolean;
  forceDirty: boolean;
  sunBucketChanged: boolean;
  timeSinceLastShadowMs: number;
  /** Optional rendered-frame count since last shadow rebuild (prevents 100% rebuild on slow software renderers). */
  framesSinceLastShadow?: number;
}

/** Minimum intervals between shadow map rasterizations (ms). */
export const SHADOW_INTERVAL_DESKTOP_MOVING_MS = 1000 / 30; // 30 Hz
export const SHADOW_INTERVAL_MOBILE_MOVING_MS = 1000 / 20; // 20 Hz
export const SHADOW_INTERVAL_MENU_SHOWCASE_MS = 1000; // <= 1 Hz
export const SHADOW_MIN_SHOWCASE_FRAME_STRIDE = 8;

/**
 * Pure demand-driven shadow map update scheduler (`renderer.shadowMap.autoUpdate = false`):
 * - Immediate update on `forceDirty` (chunk load/evict, door/cutaway toggle, tier change, boot) or `sunBucketChanged`.
 * - `0 Hz` when paused or completely stationary/idle.
 * - `<= 1 Hz` AND `>= 8` rendered frames during `MainMenu` showcase camera drift (avoids 100% rebuild loops on slow devices).
 * - `30 Hz` desktop / `20 Hz` mobile during active player, vehicle, NPC, or traffic movement.
 */
export function shouldUpdateShadowMap(params: ShadowScheduleParams): boolean {
  if (params.forceDirty || params.sunBucketChanged) {
    return true;
  }
  if (params.isShowcase) {
    const strideOk =
      params.framesSinceLastShadow === undefined ||
      params.framesSinceLastShadow >= SHADOW_MIN_SHOWCASE_FRAME_STRIDE;
    return strideOk && params.timeSinceLastShadowMs >= SHADOW_INTERVAL_MENU_SHOWCASE_MS;
  }
  if (params.paused || !params.isMoving) {
    return false;
  }
  const minInterval = params.isMobile
    ? SHADOW_INTERVAL_MOBILE_MOVING_MS
    : SHADOW_INTERVAL_DESKTOP_MOVING_MS;
  return params.timeSinceLastShadowMs >= minInterval;
}

/** Conservative bounding box enclosing Porto Sol beach, pier, boats, lighthouse headland, and ocean sheet. */
export const COASTAL_OCEAN_BOUNDS = new THREE.Box3(
  new THREE.Vector3(540, -10, -450),
  new THREE.Vector3(1280, 48, 950),
);

/** Inland world X cutoff below which Porto Sol ocean is fully occluded by hills/distance. */
export const COASTAL_OCEAN_CULL_X = 340;

/**
 * Returns true when the camera is far inland from Porto Sol or facing completely away
 * from the coastal bay bounding box so Gerstner shader/boat/lighthouse work can be skipped.
 */
export function shouldCullCoastalOcean(
  cameraPos: { x: number; y: number; z: number },
  frustum?: THREE.Frustum | null,
): boolean {
  if (cameraPos.x < COASTAL_OCEAN_CULL_X) {
    return true;
  }
  if (frustum && !frustum.intersectsBox(COASTAL_OCEAN_BOUNDS)) {
    return true;
  }
  return false;
}

/**
 * Zero-allocation fixed-size ring buffer recording per-frame durations in milliseconds.
 * Tracks `slowFrameCount` (>= 500ms) and `trueMaxFrameMs` (never silently discards stalls).
 */
export class PerfRingBuffer {
  private readonly data: Float64Array;
  private readonly capacity: number;
  private count = 0;
  private cursor = 0;
  private slowFrameCount = 0;
  private trueMaxFrameMs = 0;

  constructor(capacity = 120) {
    this.capacity = Math.max(1, Math.floor(capacity));
    this.data = new Float64Array(this.capacity);
  }

  public push(valueMs: number): void {
    if (!Number.isFinite(valueMs) || valueMs < 0) return;
    if (valueMs > this.trueMaxFrameMs) {
      this.trueMaxFrameMs = valueMs;
    }
    if (valueMs >= SLOW_FRAME_THRESHOLD_MS) {
      this.slowFrameCount += 1;
    }
    const clamped = Math.min(valueMs, MAX_RECORDED_FRAME_MS);
    this.data[this.cursor] = clamped;
    this.cursor = (this.cursor + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count += 1;
    }
  }

  public getSlowFrameCount(): number {
    return this.slowFrameCount;
  }

  public getTrueMaxFrameMs(): number {
    return Number(this.trueMaxFrameMs.toFixed(2));
  }

  public clear(): void {
    this.count = 0;
    this.cursor = 0;
    this.slowFrameCount = 0;
    this.trueMaxFrameMs = 0;
  }

  public getStats(): FrameMsStats {
    if (this.count === 0) {
      return { samples: 0, min: 0, med: 0, avg: 0, max: 0 };
    }
    const sorted = new Array<number>(this.count);
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < this.count; i += 1) {
      const v = this.data[i]!;
      sorted[i] = v;
      sum += v;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    sorted.sort((a, b) => a - b);
    const mid = Math.floor(this.count / 2);
    const med =
      this.count % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) * 0.5;
    return {
      samples: this.count,
      min: Number(min.toFixed(2)),
      med: Number(med.toFixed(2)),
      avg: Number((sum / this.count).toFixed(2)),
      max: Number(max.toFixed(2)),
    };
  }
}

/**
 * Zero-allocation rolling timestamp window measuring update rate (updates/sec).
 */
export class RollingRateCounter {
  private readonly timestamps: Float64Array;
  private readonly capacity: number;
  private readonly windowMs: number;
  private count = 0;
  private cursor = 0;

  constructor(capacity = 96, windowMs = 1000) {
    this.capacity = Math.max(4, Math.floor(capacity));
    this.windowMs = Math.max(100, windowMs);
    this.timestamps = new Float64Array(this.capacity);
  }

  public record(nowMs: number): void {
    this.timestamps[this.cursor] = nowMs;
    this.cursor = (this.cursor + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count += 1;
    }
  }

  public getRatePerSec(nowMs: number): number {
    const cutoff = nowMs - this.windowMs;
    let hits = 0;
    for (let i = 0; i < this.count; i += 1) {
      if (this.timestamps[i]! >= cutoff) {
        hits += 1;
      }
    }
    return Number((hits / (this.windowMs / 1000)).toFixed(2));
  }

  public clear(): void {
    this.count = 0;
    this.cursor = 0;
  }
}

export interface PassMetricsResult {
  mainCalls: number;
  shadowCalls: number;
  mainTris: number;
  shadowTris: number;
}

/**
 * Keys pure (non-shadow) main pass calls & triangles by (effectiveMode, visibleChunks, yawBucket)
 * so cross-view or cross-angle frames never corrupt reported shadowCalls / shadowTris.
 */
export class KeyedPassMetricsTracker {
  private readonly pureMainByKey = new Map<string, { calls: number; tris: number }>();
  private readonly maxKeys: number;

  constructor(maxKeys = 48) {
    this.maxKeys = Math.max(4, maxKeys);
  }

  public static buildKey(effectiveMode: string, visibleChunks: number, yawRad: number): string {
    const yawBucket = Number.isFinite(yawRad) ? Math.round((yawRad * 6) / Math.PI) : 0;
    return `${effectiveMode}:${visibleChunks}:${yawBucket}`;
  }

  public record(
    key: string,
    shadowUpdated: boolean,
    combinedCalls: number,
    combinedTris: number,
  ): PassMetricsResult {
    const safeCalls = Math.max(0, combinedCalls);
    const safeTris = Math.max(0, combinedTris);
    if (!shadowUpdated) {
      if (!this.pureMainByKey.has(key) && this.pureMainByKey.size >= this.maxKeys) {
        const oldest = this.pureMainByKey.keys().next().value;
        if (oldest !== undefined) this.pureMainByKey.delete(oldest);
      }
      this.pureMainByKey.set(key, { calls: safeCalls, tris: safeTris });
      return { mainCalls: safeCalls, shadowCalls: 0, mainTris: safeTris, shadowTris: 0 };
    }
    const baseline = this.pureMainByKey.get(key);
    if (!baseline) {
      return { mainCalls: safeCalls, shadowCalls: 0, mainTris: safeTris, shadowTris: 0 };
    }
    const shadowCalls = Math.max(0, safeCalls - baseline.calls);
    const mainCalls = Math.max(0, safeCalls - shadowCalls);
    const shadowTris = Math.max(0, safeTris - baseline.tris);
    const mainTris = Math.max(0, safeTris - shadowTris);
    return { mainCalls, shadowCalls, mainTris, shadowTris };
  }

  public clear(): void {
    this.pureMainByKey.clear();
  }
}
