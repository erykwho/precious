import { DEFAULT_PROJECTION, tileDepth, type CameraProjection } from './isoMath';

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
