import * as THREE from 'three';

export interface FrameMsStats {
  samples: number;
  min: number;
  med: number;
  avg: number;
  max: number;
}

export interface PerfDebugInfo {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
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
  frameMs: FrameMsStats;
  rendererMode: string;
}

export const MAX_CACHED_CHUNKS = 40;
export const RIG_CULL_DIST_M = 85;
export const RIG_CULL_DIST_SQ = RIG_CULL_DIST_M * RIG_CULL_DIST_M;
export const PARKED_CAR_SHADOW_DIST_M = 48;
export const PARKED_CAR_SHADOW_DIST_SQ = PARKED_CAR_SHADOW_DIST_M * PARKED_CAR_SHADOW_DIST_M;
export const MAX_CHUNKS_BUILT_PER_FRAME = 1;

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
}

/** Minimum intervals between shadow map rasterizations (ms). */
export const SHADOW_INTERVAL_DESKTOP_MOVING_MS = 1000 / 30; // 30 Hz
export const SHADOW_INTERVAL_MOBILE_MOVING_MS = 1000 / 20; // 20 Hz
export const SHADOW_INTERVAL_MENU_SHOWCASE_MS = 200; // 5 Hz

/**
 * Pure demand-driven shadow map update scheduler (`renderer.shadowMap.autoUpdate = false`):
 * - Immediate update on `forceDirty` (chunk load/evict, door/cutaway toggle, tier change, boot) or `sunBucketChanged`.
 * - `0 Hz` when paused or completely stationary/idle.
 * - `5 Hz` during `MainMenu` showcase camera drift (smooth soft shadows at 10-20x lower GPU cost).
 * - `30 Hz` desktop / `20 Hz` mobile during active player, vehicle, NPC, or traffic movement.
 */
export function shouldUpdateShadowMap(params: ShadowScheduleParams): boolean {
  if (params.forceDirty || params.sunBucketChanged) {
    return true;
  }
  if (params.isShowcase) {
    return params.timeSinceLastShadowMs >= SHADOW_INTERVAL_MENU_SHOWCASE_MS;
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
 */
export class PerfRingBuffer {
  private readonly data: Float64Array;
  private readonly capacity: number;
  private count = 0;
  private cursor = 0;

  constructor(capacity = 120) {
    this.capacity = Math.max(1, Math.floor(capacity));
    this.data = new Float64Array(this.capacity);
  }

  public push(valueMs: number): void {
    if (!Number.isFinite(valueMs) || valueMs < 0) return;
    this.data[this.cursor] = valueMs;
    this.cursor = (this.cursor + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count += 1;
    }
  }

  public clear(): void {
    this.count = 0;
    this.cursor = 0;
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
