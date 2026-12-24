import type { WeatherKind } from '@precious/core';
import { clamp01, smoothstep } from './mathUtils';

export const PORTO_SOL_WATER_Y = -0.22;
export const PORTO_SOL_PIER_CENTER_Z = 73.0;
export const PORTO_SOL_PIER_START_X = 571.6;
export const PORTO_SOL_PIER_END_X = 626.0;
export const PORTO_SOL_PIER_WIDTH = 6.8;
export const PORTO_SOL_PIER_DECK_Y = 0.44;
export const RIO_SERRA_MOUTH_Z = 296.0;
export const LIGHTHOUSE_POS_X = 608.0;
export const LIGHTHOUSE_POS_Z = -18.0;

export const OCEAN_MIN_X = 567.0;
export const OCEAN_MAX_X = 1280.0;
export const OCEAN_MIN_Z = -450.0;
export const OCEAN_MAX_Z = 950.0;

/**
 * Deterministic curved eastern shoreline X (in meters) east of Porto Sol.
 * Strictly > 568m for ALL worldZ so every Porto Sol building (maxTx=283, outer edge 567m)
 * stays safely inland while tapering gently inward around the Rio da Serra estuary (z≈296m).
 */
export function coastLineX(worldZ: number): number {
  const wave = Math.sin(worldZ * 0.018) * 3.8 + Math.cos(worldZ * 0.0075 - 0.6) * 1.8;
  const estuaryDist = worldZ - RIO_SERRA_MOUTH_Z;
  const estuaryPull = Math.exp(-(estuaryDist * estuaryDist) / (2 * 24 * 24)) * -3.5;
  return 577.5 + wave + estuaryPull;
}

/**
 * Smooth coastal bay visibility mask returning [0..1]:
 * - `0` inside the open eastern coastal bay arc (`worldX > 576m && worldZ in [-90, 390]`)
 *   so distant mountain ridge rings drop beneath the horizon and open up to the ocean.
 * - `1` inland and across the north/south rocky coastal headlands framing Porto Sol.
 */
export function coastalBayMask(worldX: number, worldZ: number): number {
  if (worldX <= 558) return 1;
  // Open bay window across Z: 0 in [-45, 355], ramps smoothly to 1 on north & south headlands
  const northRamp = 1 - smoothstep(-145, -45, worldZ);
  const southRamp = smoothstep(355, 465, worldZ);
  const zMask = clamp01(Math.max(northRamp, southRamp));
  const xOpen = smoothstep(558, 608, worldX);
  return clamp01(1 - xOpen * (1 - zMask));
}

/**
 * Computes where the horizon valley grass skirt must end along the eastern shoreline.
 */
export function buildValleyEastSkirtBounds(worldZ: number): {
  landEndX: number;
  isEstuary: boolean;
  bayOpenFactor: number;
} {
  const northLand = 1 - smoothstep(-165, -80, worldZ);
  const southLand = smoothstep(375, 470, worldZ);
  const headlandFactor = clamp01(Math.max(northLand, southLand));
  const baseCoast = coastLineX(worldZ);
  // Keep skirt tucked cleanly beneath beach & ocean floor across the entire bay (and extend headlands gently)
  const landEndX = baseCoast - 0.6 + headlandFactor * headlandFactor * 42.0;
  const isEstuary = Math.abs(worldZ - RIO_SERRA_MOUTH_Z) < 18.0;
  return {
    landEndX,
    isEstuary,
    bayOpenFactor: 1 - headlandFactor,
  };
}

export const WEST_HIGHWAY_CENTER_Z = 27.0;
export const WEST_HIGHWAY_HALF_CLEARANCE_Z = 12.0;

/**
 * Returns true when a perimeter point falls on the extended west highway corridor
 * (highway_north_aurora_porto running off-map west of Vila Aurora at z ≈ 27m).
 */
export function isInsideWestHighwayCorridor(worldX: number, worldZ: number): boolean {
  return worldX < 6.0 && Math.abs(worldZ - WEST_HIGHWAY_CENTER_Z) < WEST_HIGHWAY_HALF_CLEARANCE_Z;
}

/**
 * Filters distant perimeter trees from spawning inside the ocean bay, on the pier apron,
 * or blocking the Rio da Serra estuary delta.
 */
export function shouldSkipBayTree(worldX: number, worldZ: number): boolean {
  if (worldX < 564) return false;
  if (worldZ >= -125 && worldZ <= 405) {
    if (worldX > coastLineX(worldZ) - 5.5) return true;
  }
  if (worldZ >= 63 && worldZ <= 83 && worldX > 564) return true;
  if (worldZ >= RIO_SERRA_MOUTH_Z - 11 && worldZ <= RIO_SERRA_MOUTH_Z + 11 && worldX > 564) return true;
  return false;
}

/**
 * Maps active weather state to ocean swell/chop amplitude in [0.22..1.0].
 */
export function resolveOceanChop(weatherKind: WeatherKind): number {
  switch (weatherKind) {
    case 'storm':
      return 1.0;
    case 'rain':
      return 0.55;
    case 'overcast':
      return 0.35;
    case 'clear':
    default:
      return 0.22;
  }
}
