import {
  DEFAULT_PITCH,
  DEFAULT_PROJECTION,
  TILE_GROUND_SCALE,
  tileDepth,
  tileToWorld,
  type CameraProjection,
} from './isoMath';

export interface TrafficLightLensYs {
  boxTopY: number;
  boxHeight: number;
  redY: number;
  yellowY: number;
  greenY: number;
}

/**
 * Shared layout helper for traffic light housing & emissive lenses so the live
 * lighting overlay stays aligned with the 3D housing at all camera pitches (incl. steep zScale < 0.375).
 */
export function computeTrafficLightLensYs(headY: number, zScale: number): TrafficLightLensYs {
  const zs = Number.isFinite(zScale) ? Math.max(0, zScale) : 1;
  const boxHeight = Math.max(6, 16 * zs);
  const boxTopY = headY - 3 * zs;
  return {
    boxTopY,
    boxHeight,
    redY: boxTopY + boxHeight * 0.22,
    yellowY: boxTopY + boxHeight * 0.5,
    greenY: boxTopY + boxHeight * 0.78,
  };
}

/**
 * Computes linear-in-zScale volumetric light cone height for streetlamps and lantern posts.
 * `baseY - headY` already incorporates `headHeight * zScale`, so only the floor/pad terms scale by `zScale`.
 */
export function computeLightConeHeight(
  baseY: number,
  headY: number,
  zScale: number,
  kind: 'streetlamp' | 'lantern_post',
): number {
  const zs = Number.isFinite(zScale) ? Math.max(0, zScale) : 1;
  if (kind === 'streetlamp') {
    return Math.max(40 * zs, baseY - headY + 12 * zs);
  }
  return Math.max(30 * zs, baseY - headY + 10 * zs);
}

/**
 * Prunes stale feedback IDs once the seen set exceeds `maxSize`, retaining any IDs
 * still present in the current snapshot's `worldFeedbackEvents` so active feedback never re-spawns.
 */
export function pruneSeenFeedbackIds(
  seen: Set<string>,
  currentEventIds: ReadonlyArray<string | number>,
  maxSize = 64,
): void {
  if (seen.size <= maxSize) {
    return;
  }
  const active = new Set<string>();
  for (let i = 0; i < currentEventIds.length; i += 1) {
    active.add(String(currentEventIds[i]!));
  }
  for (const id of seen) {
    if (!active.has(id)) {
      seen.delete(id);
    }
  }
}

/**
 * Tracks whether the current pointer gesture sequence ever involved >= 2 simultaneous pointers.
 * Resets only when all pointers have been lifted (`activePointerCount === 0`).
 */
export function nextHadMultiTouchState(
  prevHadMultiTouch: boolean,
  activePointerCount: number,
): boolean {
  if (activePointerCount <= 0) {
    return false;
  }
  if (activePointerCount >= 2) {
    return true;
  }
  return prevHadMultiTouch;
}

/**
 * Returns true only when single-finger player steering should be allowed
 * (suppresses accidental walk steering when lifting 1 finger after a 2-finger pinch/orbit).
 */
export function shouldAllowSinglePointerSteer(
  activePointerCount: number,
  hadMultiTouch: boolean,
  isOrbitDragging: boolean,
  mapNavigationMode: boolean,
): boolean {
  return activePointerCount === 1 && !hadMultiTouch && !isOrbitDragging && !mapNavigationMode;
}

/**
 * Computes the depthLayer zIndex for a building's roof container from its 4 outer wall corners,
 * placing it strictly above its own exterior walls (bias +6.02) and interior labels (bias +8)
 * while still sorting cleanly behind foreground buildings and actors at any 360° yaw and pitch.
 */
export function computeBuildingRoofZIndex(
  minTx: number,
  maxTx: number,
  minTy: number,
  maxTy: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
): number {
  const c0 = tileDepth(minTx - 0.5, minTy - 0.5, proj, 0);
  const c1 = tileDepth(maxTx + 0.5, minTy - 0.5, proj, 0);
  const c2 = tileDepth(maxTx + 0.5, maxTy + 0.5, proj, 0);
  const c3 = tileDepth(minTx - 0.5, maxTy + 0.5, proj, 0);
  return Math.max(c0, c1, c2, c3) + 12;
}

/**
 * Resolves the depthItems visibility transition for a chunk on each frame (RND-03).
 * Off-screen chunks without the active building transition `true -> false` -> `'hide'`;
 * entering view or holding the active building transitions `false -> true` -> `'show'`.
 */
export function resolveChunkDepthCullingTransition(
  wasInView: boolean,
  inView: boolean,
  hasActiveBuilding: boolean,
): 'hide' | 'show' | 'noop' {
  const shouldBeVisible = inView || hasActiveBuilding;
  if (!shouldBeVisible) {
    return wasInView ? 'hide' : 'noop';
  }
  return wasInView ? 'noop' : 'show';
}

/**
 * Decides whether a chunk should execute its Tier-2 projection rebuild now or defer it
 * until the chunk enters view (RND-04).
 */
export function resolveChunkTier2Rebuild(
  inView: boolean,
  tier2Dirty: boolean,
  geomBinChanged: boolean,
  needsSettleFlush: boolean,
): { runNow: boolean; nextTier2Dirty: boolean } {
  const needsRebuild = tier2Dirty || geomBinChanged || needsSettleFlush;
  if (!needsRebuild) {
    return { runNow: false, nextTier2Dirty: false };
  }
  if (!inView) {
    return { runNow: false, nextTier2Dirty: true };
  }
  return { runNow: true, nextTier2Dirty: false };
}

/**
 * Fast, zero-allocation deterministic hash for string arrays (e.g. visibleTiles, litRooms, openDoors)
 * used in dirty-key guards so any tile/light/door change immediately invalidates cached overlays.
 */
export function hashStringList(items?: ReadonlyArray<string>): number {
  if (!items || items.length === 0) {
    return 0;
  }
  let h = 2166136261 ^ items.length;
  for (let i = 0; i < items.length; i += 1) {
    const s = items[i]!;
    for (let j = 0; j < s.length; j += 1) {
      h ^= s.charCodeAt(j);
      h = Math.imul(h, 16777619);
    }
    h ^= 0x7f;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Dirty key for screen-space rain/storm weather overlay (RND-08).
 * Returns `'clear'` when weather is dry so callers only clear once on wet->dry transition.
 */
export function computeWeatherOverlayDirtyKey(
  weatherKind: string,
  weatherTime: number,
  screenW: number,
  screenH: number,
  isIndoors: boolean,
): string {
  if (weatherKind !== 'rain' && weatherKind !== 'storm') {
    return 'clear';
  }
  const timeBin = Math.round((Number.isFinite(weatherTime) ? weatherTime : 0) * 60);
  return `${weatherKind}|${timeBin}|${Math.round(screenW)}x${Math.round(screenH)}|${isIndoors ? 1 : 0}`;
}

export interface ShadowLayerDirtyKeyInput {
  active: boolean;
  dxPerUnit: number;
  dyPerUnit: number;
  alpha: number;
  color: number;
  activeBuildingId: string | null;
  chunksVersion: number;
  viewMinX: number;
  viewMaxX: number;
  viewMinY: number;
  viewMaxY: number;
  playerX: number;
  playerY: number;
  playerInCar: boolean;
  carX: number;
  carY: number;
  carHeading: number;
  npcsHash: number;
  trafficCarsHash?: number;
  eventNpcKey: string;
}

/**
 * Dirty key for dynamic cast shadows (`shadowLayer`) so stationary/paused frames skip
 * Graphics.clear() and full shadow polygon tessellation (RND-08).
 */
export function computeShadowLayerDirtyKey(input: ShadowLayerDirtyKeyInput): string {
  if (!input.active) {
    return 'inactive';
  }
  const dx = Math.round(input.dxPerUnit * 50);
  const dy = Math.round(input.dyPerUnit * 50);
  const alpha = Math.round(input.alpha * 200);
  const vMinX = Math.round(input.viewMinX / 16);
  const vMaxX = Math.round(input.viewMaxX / 16);
  const vMinY = Math.round(input.viewMinY / 16);
  const vMaxY = Math.round(input.viewMaxY / 16);
  const px = Math.round(input.playerX * 25);
  const py = Math.round(input.playerY * 25);
  const cx = Math.round(input.carX * 25);
  const cy = Math.round(input.carY * 25);
  const ch = Math.round(input.carHeading * 30);
  const tHash = input.trafficCarsHash ?? 0;
  return `${dx}|${dy}|${alpha}|${input.color}|${input.activeBuildingId ?? ''}|${input.chunksVersion}|${vMinX},${vMaxX},${vMinY},${vMaxY}|${px},${py},${input.playerInCar ? 1 : 0}|${cx},${cy},${ch}|${input.npcsHash}|${tHash}|${input.eventNpcKey}`;
}

export const NPC_LABEL_MIN_ZOOM = 0.85;
export const NPC_LABEL_MAX_CROWD = 15;
export const RESIDENT_VISUAL_POOL_CAP = 64;
export const TRAFFIC_VISUAL_POOL_CAP = 32;

/**
 * Decides whether resident NPC name labels should be shown based on zoom level and
 * on-screen crowd density to save PixiJS Text draw calls on mobile.
 */
export function shouldShowNpcNameLabel(zoom: number, visibleNpcCount: number): boolean {
  return zoom >= NPC_LABEL_MIN_ZOOM && visibleNpcCount <= NPC_LABEL_MAX_CROWD;
}

/**
 * Acquires a reusable visual slot from a bounded free-list pool or invokes `createSlot()`.
 */
export function acquirePooledVisual<T>(pool: T[], createSlot: () => T): T {
  const reused = pool.pop();
  return reused !== undefined ? reused : createSlot();
}

/**
 * Returns an unused visual slot to a bounded free-list pool; invokes `onDiscard` if at capacity.
 */
export function releasePooledVisual<T>(
  pool: T[],
  slot: T,
  maxCapacity: number,
  onDiscard?: (item: T) => void,
): boolean {
  if (pool.length < maxCapacity) {
    pool.push(slot);
    return true;
  }
  onDiscard?.(slot);
  return false;
}

export interface InteriorAoDirtyKeyInput {
  activeBuildingId: string | null;
  chunksVersion: number;
  playerX: number;
  playerY: number;
  playerTileX: number;
  playerTileY: number;
  camYaw: number;
  camPitch: number;
  visibleHash: number;
  exploredCount: number;
  litRoomsHash: number;
  openDoorsHash: number;
}

/**
 * Dirty key for interior wall-floor contact AO (`interiorAoLayer`, RND-08).
 * Returns `'none'` when outdoors so callers only clear once when leaving a building.
 */
export function computeInteriorAoDirtyKey(input: InteriorAoDirtyKeyInput): string {
  if (input.activeBuildingId === null) {
    return 'none';
  }
  const px = Math.round(input.playerX * 20);
  const py = Math.round(input.playerY * 20);
  const yaw = Math.round(input.camYaw * 180);
  const pitch = Math.round(input.camPitch * 180);
  return `${input.activeBuildingId}|${input.chunksVersion}|${input.playerTileX},${input.playerTileY},${px},${py}|${yaw},${pitch}|${input.visibleHash}|${input.exploredCount}|${input.litRoomsHash}|${input.openDoorsHash}`;
}

export interface WaterLayerDirtyKeyInput {
  waterTime: number;
  weatherKind: string;
  weatherIntensity: number;
  weatherTime: number;
  wetness: number;
  paletteBase: number;
  paletteHighlight: number;
  chunksVersion: number;
  gMinX: number;
  gMaxX: number;
  gMinY: number;
  gMaxY: number;
  vMinX: number;
  vMaxX: number;
  vMinY: number;
  vMaxY: number;
  camYaw: number;
  camPitch: number;
}

/**
 * Dirty key for animated water decals & water props (`waterDecalLayer` + `renderAnimatedWaterPropOverlay`, RND-08).
 */
export function computeWaterLayerDirtyKey(input: WaterLayerDirtyKeyInput): string {
  const wt = Math.round((Number.isFinite(input.waterTime) ? input.waterTime : 0) * 30);
  const isWet = input.weatherKind === 'rain' || input.weatherKind === 'storm';
  const rTime = isWet ? Math.round((Number.isFinite(input.weatherTime) ? input.weatherTime : 0) * 60) : 0;
  const wi = Math.round(input.weatherIntensity * 100);
  const wet = Math.round(input.wetness * 100);
  const gb = `${Math.round(input.gMinX / 16)},${Math.round(input.gMaxX / 16)},${Math.round(input.gMinY / 16)},${Math.round(input.gMaxY / 16)}`;
  const vb = `${Math.round(input.vMinX / 16)},${Math.round(input.vMaxX / 16)},${Math.round(input.vMinY / 16)},${Math.round(input.vMaxY / 16)}`;
  const cam = `${Math.round(input.camYaw * 180)},${Math.round(input.camPitch * 180)}`;
  return `${wt}|${input.weatherKind}|${wi}|${rTime}|${wet}|${input.paletteBase}|${input.paletteHighlight}|${input.chunksVersion}|${gb}|${vb}|${cam}`;
}

export interface WorldRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Computes the world-space bounding box of a building including its 3D roof height,
 * facade attachments, stoop, and front yard garden under the active camera projection.
 */
export function computeBuildingWorldBounds(
  minTx: number,
  maxTx: number,
  minTy: number,
  maxTy: number,
  proj: CameraProjection = DEFAULT_PROJECTION,
  out?: WorldRect,
): WorldRect {
  const c0 = tileToWorld(minTx - 0.75, minTy - 0.75, 0, proj);
  const c1 = tileToWorld(maxTx + 0.75, minTy - 0.75, 0, proj);
  const c2 = tileToWorld(maxTx + 0.75, maxTy + 1.75, 0, proj);
  const c3 = tileToWorld(minTx - 0.75, maxTy + 1.75, 0, proj);
  const topPad = 96 * Math.max(0, proj.zScale) + 32;
  const sidePad = 32;
  const minX = Math.min(c0.x, c1.x, c2.x, c3.x) - sidePad;
  const maxX = Math.max(c0.x, c1.x, c2.x, c3.x) + sidePad;
  const minY = Math.min(c0.y, c1.y, c2.y, c3.y) - topPad;
  const maxY = Math.max(c0.y, c1.y, c2.y, c3.y) + sidePad;
  if (out) {
    out.minX = minX;
    out.maxX = maxX;
    out.minY = minY;
    out.maxY = maxY;
    return out;
  }
  return { minX, maxX, minY, maxY };
}

/**
 * Decides whether a building's 3D roof, facade attachments, ground details, and garden
 * must be re-projected immediately to match the exact active camera (yaw, pitch).
 * Visible (or active) buildings always stay locked to the exact angle with zero 5° lag;
 * off-screen buildings defer until they enter view.
 */
export function shouldRebuildBuildingNow(
  inView: boolean,
  isActiveBuilding: boolean,
  lastProjYaw: number,
  lastProjPitch: number,
  yaw: number,
  pitch: number,
): boolean {
  if (!inView && !isActiveBuilding) {
    return false;
  }
  return lastProjYaw !== yaw || lastProjPitch !== pitch;
}

/**
 * Computes how many 24-tile chunk rings around the camera center are needed to fill
 * the active viewport given the current zoom, vertical pitch, and screen dimensions.
 * Clamped to [1, 3] so zoomed-out / low-pitch views populate distant terrain & buildings
 * without overloading mobile GPUs.
 */
export function computeVisibleChunkRadius(
  zoom: number,
  pitch: number,
  screenW: number,
  screenH: number,
  chunkSizeTiles = 24,
): number {
  const safeZoom = Math.max(0.25, Number.isFinite(zoom) ? zoom : 1);
  const safePitch = Number.isFinite(pitch) ? pitch : DEFAULT_PITCH;
  const sinPitch = Math.max(0.25, Math.sin(safePitch));
  const safeW = Math.max(320, Number.isFinite(screenW) ? screenW : 800);
  const safeH = Math.max(320, Number.isFinite(screenH) ? screenH : 600);
  const halfSpanX = safeW / (2 * safeZoom * TILE_GROUND_SCALE);
  const halfSpanY = safeH / (2 * safeZoom * TILE_GROUND_SCALE * sinPitch);
  const maxHalfTiles = Math.max(halfSpanX, halfSpanY);
  const needed = Math.ceil(maxHalfTiles / Math.max(1, chunkSizeTiles));
  return Math.max(1, Math.min(3, needed));
}

