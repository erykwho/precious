import type { WeatherKind } from '@precious/core';
import { tileToWorld3D, type Vec3 } from './worldCoords';

export const MENU_SHOWCASE_HOUR = 17;
export const MENU_SHOWCASE_MINUTE = 15;
export const MENU_SHOWCASE_WEATHER: WeatherKind = 'clear';
export const MENU_SHOWCASE_WEATHER_INTENSITY = 0;

/** Frames player_home (4..8,4..8), porch, street, trees, and parked sedan in Vila Aurora. */
export const MENU_SHOWCASE_CENTER_TX = 6.2;
export const MENU_SHOWCASE_CENTER_TY = 9.4;

export interface MenuShowcaseCameraPose {
  position: Vec3;
  target: Vec3;
  fov: number;
  yaw: number;
  pitch: number;
}

/**
 * Pure deterministic camera pose for the frameless Golden-Hour live main menu.
 * Does NOT touch GameEngine state, cameraController preferences, or saves.
 */
export function computeMenuShowcasePose(
  elapsedSec: number,
  aspect: number,
): MenuShowcaseCameraPose {
  const safeTime = Number.isFinite(elapsedSec) ? Math.max(0, elapsedSec) : 0;
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const isPortrait = safeAspect < 0.85;

  // Smooth SSE-to-S sweeping orbit catching the warm 17:15 WSW sun while keeping left edge clear of poles
  const yaw = 1.38 + Math.sin(safeTime * 0.13) * 0.14;
  const pitch = isPortrait ? 0.085 : 0.085;
  const dist = isPortrait ? 25.5 : 18.8;
  const fov = isPortrait ? 52 : 41;

  const hero = tileToWorld3D(MENU_SHOWCASE_CENTER_TX, MENU_SHOWCASE_CENTER_TY, 0);

  // Camera right vector on XZ plane (camera looks from +offset toward target)
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  // Look direction projected onto XZ is (-cosY, -sinY); right is (sinY, -cosY)
  const rightX = sinY;
  const rightZ = -cosY;

  // On landscape desktop, shift the look target slightly screen-left so Vila Aurora
  // shines clearly in the unblurred right 60% opposite the left editorial wordmark.
  // On portrait mobile, frame house + car cleanly below the mobile eyebrow.
  const desktopShiftLeft = isPortrait ? 0 : -4.6;
  const targetX = hero.x + rightX * desktopShiftLeft;
  const targetZ = hero.z + rightZ * desktopShiftLeft;
  const targetY = isPortrait ? 0.35 : 3.3;

  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  return {
    position: {
      x: targetX + cosY * cosP * dist,
      y: targetY + sinP * dist,
      z: targetZ + sinY * cosP * dist,
    },
    target: {
      x: targetX,
      y: targetY,
      z: targetZ,
    },
    fov,
    yaw,
    pitch,
  };
}
