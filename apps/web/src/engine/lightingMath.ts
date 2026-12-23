import type { TileKind, WeatherKind } from '@precious/core';

const HALF_TILE_W = 32;
const HALF_TILE_H = 16;

export const OUTDOOR_OPEN_SKY = 1;
export const OUTDOOR_WET_PAVED = 2;

export interface AmbientGrade {
  /** Packed 0xRRGGBB multiplier for full-screen multiply Sprite (0xffffff = midday neutral) */
  multiplyTint: number;
  /** Normalized RGB multiplier channels [0..1] */
  r: number;
  g: number;
  b: number;
  /** Subtle radial vignette alpha [0.14..0.48] */
  vignetteAlpha: number;
  /** Normalized night darkness factor [0..1] */
  nightFactor: number;
  /** Normalized golden-hour (dawn/dusk) factor [0..1] */
  goldenFactor: number;
  /** Golden-hour accent tint color (warm amber at dawn, burnt orange at dusk) */
  goldenColor: number;
  /** Emissive strength [0..1] driving streetlamps, windows, signs & headlights */
  emissiveStrength: number;
  /** Surface wetness [0..1] for wet-asphalt reflections & dynamic rain puddles */
  wetness: number;
}

export interface CastShadowParams {
  /** World-space pixel displacement per unit of object height (1.0 = standard 44px building wall) */
  dxPerUnit: number;
  dyPerUnit: number;
  /** Normalized tile-space shadow direction vector pointing AWAY from light source */
  dirU: number;
  dirV: number;
  /** Effective shadow length multiplier (short at noon -> long at dawn/golden hour) */
  lengthScale: number;
  /** Shadow fill color (hex) */
  color: number;
  /** Final shadow opacity in [0, 0.34], attenuated by overcast/rain/storm */
  alpha: number;
  /** True when moon is the primary caster */
  isMoonlight: boolean;
  /** False when alpha <= 0.015 (skip shadow pass) */
  active: boolean;
}

export interface AtmosphericMistParams {
  /** Mist overlay alpha clamped <= 0.14 for crisp readability */
  alpha: number;
  /** Mist tint color (warm dawn mist vs cool rain/storm mist) */
  color: number;
  /** Dawn mist component [0..1] (active 05:00..07:30) */
  dawnFactor: number;
  /** Rain/storm mist component [0..1] */
  rainFactor: number;
  /** False when alpha <= 0.004 */
  active: boolean;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  const ct = clamp01(t);
  return a + (b - a) * ct;
}

function smoothstep01(t: number): number {
  const ct = clamp01(t);
  return ct * ct * (3 - 2 * ct);
}

function smoothRange(x: number, edge0: number, edge1: number): number {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  return smoothstep01((x - edge0) / (edge1 - edge0));
}

function normalizeHour(hour: number): number {
  if (!Number.isFinite(hour)) return 12;
  return ((hour % 24) + 24) % 24;
}

export function packRgbHex(r: number, g: number, b: number): number {
  const rb = Math.round(clamp01(r) * 255);
  const gb = Math.round(clamp01(g) * 255);
  const bb = Math.round(clamp01(b) * 255);
  return (rb << 16) | (gb << 8) | bb;
}

export function lerpHexColor(a: number, b: number, t: number): number {
  const ct = clamp01(t);
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * ct);
  const g = Math.round(ag + (bg - ag) * ct);
  const bl = Math.round(ab + (bb - ab) * ct);
  return (r << 16) | (g << 8) | bl;
}

/**
 * Computes deterministic surface wetness [0..1] from weather kind and intensity.
 */
export function computeSurfaceWetness(weatherKind: WeatherKind, weatherIntensity = 0): number {
  const intensity = clamp01(weatherIntensity);
  if (weatherKind === 'rain') {
    return clamp01(0.55 + 0.45 * intensity);
  }
  if (weatherKind === 'storm') {
    return clamp01(0.85 + 0.15 * intensity);
  }
  return 0;
}

/**
 * Computes continuous time-of-day multiply color grading, vignette alpha,
 * scalar lighting factors, and surface wetness.
 */
export function computeAmbientGrade(
  rawHour: number,
  weatherKind: WeatherKind,
  weatherIntensity = 0,
): AmbientGrade {
  const hour = normalizeHour(rawHour);
  const intensity = clamp01(weatherIntensity);

  // Night RGB multiplier: deep cool blue-indigo preserving crisp readability
  const NIGHT_R = 0.34;
  const NIGHT_G = 0.41;
  const NIGHT_B = 0.64;

  // Dawn warm amber-rose tint
  const DAWN_R = 0.94;
  const DAWN_G = 0.70;
  const DAWN_B = 0.60;

  // Golden hour warm gold -> burnt orange (cinematic, unmistakable at 18:00)
  const GOLD_R = 1.0;
  const GOLD_G = 0.73;
  const GOLD_B = 0.46;

  const BURNT_R = 0.95;
  const BURNT_G = 0.58;
  const BURNT_B = 0.38;

  // Twilight cool violet bridge
  const TWILIGHT_R = 0.52;
  const TWILIGHT_G = 0.50;
  const TWILIGHT_B = 0.72;

  let r = 1.0;
  let g = 1.0;
  let b = 1.0;
  let vignetteAlpha = 0.15;
  let nightFactor = 0.0;
  let goldenFactor = 0.0;
  let goldenColor = 0xf59e0b;

  if (hour < 4.75 || hour >= 20.75) {
    r = NIGHT_R;
    g = NIGHT_G;
    b = NIGHT_B;
    vignetteAlpha = 0.40;
    nightFactor = 1.0;
    goldenFactor = 0.0;
  } else if (hour < 6.0) {
    // Pre-dawn indigo -> warm amber-rose
    const t = smoothRange(hour, 4.75, 6.0);
    r = lerp(NIGHT_R, DAWN_R, t);
    g = lerp(NIGHT_G, DAWN_G, t);
    b = lerp(NIGHT_B, DAWN_B, t);
    vignetteAlpha = lerp(0.40, 0.26, t);
    nightFactor = lerp(1.0, 0.28, t);
    goldenFactor = lerp(0.0, 1.0, t);
    goldenColor = 0xf59e0b;
  } else if (hour < 7.5) {
    // Dawn amber-rose -> crisp morning daylight
    const t = smoothRange(hour, 6.0, 7.5);
    r = lerp(DAWN_R, 1.0, t);
    g = lerp(DAWN_G, 1.0, t);
    b = lerp(DAWN_B, 1.0, t);
    vignetteAlpha = lerp(0.26, 0.15, t);
    nightFactor = lerp(0.28, 0.0, t);
    goldenFactor = lerp(1.0, 0.0, t);
    goldenColor = 0xf59e0b;
  } else if (hour < 16.75) {
    // Crisp neutral daylight
    r = 1.0;
    g = 1.0;
    b = 1.0;
    vignetteAlpha = 0.15;
    nightFactor = 0.0;
    goldenFactor = 0.0;
  } else if (hour < 18.0) {
    // Afternoon -> warm golden hour
    const t = smoothRange(hour, 16.75, 18.0);
    r = lerp(1.0, GOLD_R, t);
    g = lerp(1.0, GOLD_G, t);
    b = lerp(1.0, GOLD_B, t);
    vignetteAlpha = lerp(0.15, 0.24, t);
    nightFactor = lerp(0.0, 0.12, t);
    goldenFactor = lerp(0.0, 1.0, t);
    goldenColor = 0xea580c;
  } else if (hour < 18.75) {
    // Warm gold -> rich burnt-orange sunset
    const t = smoothRange(hour, 18.0, 18.75);
    r = lerp(GOLD_R, BURNT_R, t);
    g = lerp(GOLD_G, BURNT_G, t);
    b = lerp(GOLD_B, BURNT_B, t);
    vignetteAlpha = lerp(0.24, 0.29, t);
    nightFactor = lerp(0.12, 0.32, t);
    goldenFactor = 1.0;
    goldenColor = 0xea580c;
  } else if (hour < 19.5) {
    // Burnt-orange -> twilight violet
    const t = smoothRange(hour, 18.75, 19.5);
    r = lerp(BURNT_R, TWILIGHT_R, t);
    g = lerp(BURNT_G, TWILIGHT_G, t);
    b = lerp(BURNT_B, TWILIGHT_B, t);
    vignetteAlpha = lerp(0.29, 0.36, t);
    nightFactor = lerp(0.32, 0.72, t);
    goldenFactor = lerp(1.0, 0.2, t);
    goldenColor = 0xea580c;
  } else {
    // Twilight violet -> deep cool blue-indigo night (19.5 .. 20.75)
    const t = smoothRange(hour, 19.5, 20.75);
    r = lerp(TWILIGHT_R, NIGHT_R, t);
    g = lerp(TWILIGHT_G, NIGHT_G, t);
    b = lerp(TWILIGHT_B, NIGHT_B, t);
    vignetteAlpha = lerp(0.36, 0.40, t);
    nightFactor = lerp(0.72, 1.0, t);
    goldenFactor = lerp(0.2, 0.0, t);
    goldenColor = 0xea580c;
  }

  // Weather slate-blue modulation
  if (weatherKind === 'overcast') {
    const w = 0.5 + 0.5 * intensity;
    r *= lerp(1.0, 0.85, w);
    g *= lerp(1.0, 0.89, w);
    b *= lerp(1.0, 0.95, w);
    vignetteAlpha += 0.04 * w;
  } else if (weatherKind === 'rain') {
    const w = 0.6 + 0.4 * intensity;
    r *= lerp(1.0, 0.64, w);
    g *= lerp(1.0, 0.73, w);
    b *= lerp(1.0, 0.86, w);
    vignetteAlpha += 0.08 * w;
  } else if (weatherKind === 'storm') {
    const w = 0.7 + 0.3 * intensity;
    r *= lerp(1.0, 0.60, w);
    g *= lerp(1.0, 0.68, w);
    b *= lerp(1.0, 0.82, w);
    vignetteAlpha += 0.08 * w;
  }

  // Night + storm readability floor: never crush screen to muddy unreadable black
  r = Math.max(0.24, Math.min(1.0, r));
  g = Math.max(0.30, Math.min(1.0, g));
  b = Math.max(0.48, Math.min(1.0, b));
  vignetteAlpha = Math.max(0.14, Math.min(0.48, vignetteAlpha));

  let timeEmissive = 0;
  if (hour >= 19.75 || hour < 5.5) {
    timeEmissive = 1.0;
  } else if (hour >= 17.75 && hour < 19.75) {
    timeEmissive = smoothRange(hour, 17.75, 19.75);
  } else if (hour >= 5.5 && hour < 7.25) {
    timeEmissive = 1.0 - smoothRange(hour, 5.5, 7.25);
  }

  const weatherEmissive =
    weatherKind === 'storm'
      ? 0.45 + 0.15 * intensity
      : weatherKind === 'rain'
        ? 0.22 + 0.12 * intensity
        : 0;

  return {
    multiplyTint: packRgbHex(r, g, b),
    r,
    g,
    b,
    vignetteAlpha,
    nightFactor: clamp01(nightFactor),
    goldenFactor: clamp01(goldenFactor),
    goldenColor,
    emissiveStrength: clamp01(Math.max(timeEmissive, weatherEmissive)),
    wetness: computeSurfaceWetness(weatherKind, intensity),
  };
}

/**
 * Computes deterministic sun/moon directional cast shadow parameters.
 * Smooth twilight crossfade guarantees zero shadow angle snapping.
 */
export function computeCastShadowParams(
  rawHour: number,
  weatherKind: WeatherKind,
  weatherIntensity = 0,
): CastShadowParams {
  const hour = normalizeHour(rawHour);
  const intensity = clamp01(weatherIntensity);

  let weatherMul = 1.0;
  if (weatherKind === 'overcast') {
    weatherMul = lerp(0.45, 0.25, intensity);
  } else if (weatherKind === 'rain') {
    weatherMul = lerp(0.22, 0.10, intensity);
  } else if (weatherKind === 'storm') {
    weatherMul = 0.06;
  }

  // Daytime sun active in [5.25, 19.75]; moon active in [19.75, 24) U [0, 5.25)
  // Both envelopes reach 0 at 5.25 and 19.75 so there is zero angle snap.
  const isDay = hour >= 5.25 && hour < 19.75;

  if (isDay) {
    const t = clamp01((hour - 5.25) / 14.5);
    const az = Math.PI * t;
    // Sun arcs East (+u) -> slightly North (-v) -> West (-u)
    const sunU = Math.cos(az);
    const sunV = -0.38 * Math.sin(az);
    const len = Math.hypot(sunU, sunV) || 1;
    const dirU = -sunU / len;
    const dirV = -sunV / len;

    const elev = 0.24 + 0.98 * Math.sin(Math.PI * t);
    const rawCot = 1 / Math.tan(elev);
    const lengthScale = Math.min(2.1, Math.max(0.32, rawCot * 0.54));

    const riseFade = smoothRange(hour, 5.25, 6.25);
    const setFade = 1.0 - smoothRange(hour, 18.75, 19.75);
    const dayEnvelope = riseFade * setFade;

    const dawnGolden = 1.0 - smoothRange(hour, 6.2, 7.8);
    const duskGolden = smoothRange(hour, 16.8, 18.0);
    const goldenFactor = clamp01(Math.max(dawnGolden, duskGolden));

    const color = lerpHexColor(0x0b1528, 0x261420, goldenFactor);
    const baseAlpha = lerp(0.24, 0.36, goldenFactor) * dayEnvelope;
    const alpha = baseAlpha * weatherMul;

    const du = dirU * lengthScale * 0.85;
    const dv = dirV * lengthScale * 0.85;

    return {
      dxPerUnit: (du - dv) * HALF_TILE_W,
      dyPerUnit: (du + dv) * HALF_TILE_H,
      dirU,
      dirV,
      lengthScale,
      color,
      alpha,
      isMoonlight: false,
      active: alpha > 0.015,
    };
  }

  // Nighttime moon
  const nightHour = hour >= 19.75 ? hour - 19.75 : hour + 4.25; // [0, 9.5)
  const nt = clamp01(nightHour / 9.5);
  const moonAz = Math.PI * nt;
  const moonU = Math.cos(moonAz) * 0.85;
  const moonV = -0.45 * Math.sin(moonAz) - 0.15;
  const mLen = Math.hypot(moonU, moonV) || 1;
  const dirU = -moonU / mLen;
  const dirV = -moonV / mLen;

  const elev = 0.52 + 0.42 * Math.sin(Math.PI * nt);
  const lengthScale = Math.min(1.05, Math.max(0.55, (1 / Math.tan(elev)) * 0.55));

  const moonFadeIn = hour >= 19.75 ? smoothRange(hour, 19.75, 20.75) : 1.0;
  const moonFadeOut = hour < 5.25 ? 1.0 - smoothRange(hour, 4.25, 5.25) : 1.0;
  const moonEnvelope = moonFadeIn * moonFadeOut;

  const alpha = 0.12 * moonEnvelope * weatherMul;
  const du = dirU * lengthScale * 0.85;
  const dv = dirV * lengthScale * 0.85;

  return {
    dxPerUnit: (du - dv) * HALF_TILE_W,
    dyPerUnit: (du + dv) * HALF_TILE_H,
    dirU,
    dirV,
    lengthScale,
    color: 0x050c1f,
    alpha,
    isMoonlight: true,
    active: alpha > 0.015,
  };
}

/**
 * Computes drifting daylight cloud shadow opacity.
 * Active during clear/overcast daytime; disabled at night or during rain/storm.
 */
export function computeCloudShadowAlpha(
  nightFactor: number,
  weatherKind: WeatherKind,
  isIndoors = false,
): number {
  if (weatherKind === 'rain' || weatherKind === 'storm') {
    return 0;
  }
  const dayVisibility = 1 - clamp01(nightFactor);
  if (dayVisibility <= 0.02) {
    return 0;
  }
  const base = weatherKind === 'overcast' ? 0.13 : 0.08;
  const indoorScale = isIndoors ? 0.15 : 1.0;
  return base * dayVisibility * indoorScale;
}

/**
 * Computes soft dawn (05:00-07:30) and rain/storm atmospheric mist parameters.
 * Clamped <= 0.14 to preserve crisp mobile HUD & scene readability.
 */
export function computeAtmosphericMist(
  rawHour: number,
  weatherKind: WeatherKind,
  weatherIntensity = 0,
  isIndoors = false,
): AtmosphericMistParams {
  const hour = normalizeHour(rawHour);
  const intensity = clamp01(weatherIntensity);

  let dawnFactor = 0;
  if (hour >= 5.0 && hour <= 7.5) {
    dawnFactor = Math.sin(((hour - 5.0) / 2.5) * Math.PI);
  }
  const dawnAlpha = dawnFactor * 0.11;

  let rainFactor = 0;
  let rainAlpha = 0;
  let rainColor = 0x94a3b8;
  if (weatherKind === 'rain') {
    rainFactor = 0.45 + 0.55 * intensity;
    rainAlpha = 0.085 * rainFactor;
    rainColor = 0x94a3b8;
  } else if (weatherKind === 'storm') {
    rainFactor = 0.65 + 0.35 * intensity;
    rainAlpha = 0.12 * rainFactor;
    rainColor = 0x64748b;
  }

  let goldenMistAlpha = 0;
  if (hour >= 17.15 && hour <= 18.85 && weatherKind !== 'storm') {
    const gf = Math.sin(((hour - 17.15) / 1.7) * Math.PI);
    goldenMistAlpha = gf * (weatherKind === 'clear' ? 0.085 : 0.055);
  }

  const dawnColor = 0xfde6d8;
  const goldenHazeColor = 0xfdba74;
  const warmAlpha = Math.max(dawnAlpha, goldenMistAlpha);
  const warmColor = goldenMistAlpha > dawnAlpha ? goldenHazeColor : dawnColor;
  const totalRaw = Math.max(warmAlpha, rainAlpha);
  const blend =
    warmAlpha + rainAlpha > 0.0001 ? rainAlpha / (warmAlpha + rainAlpha) : 0;
  const color = lerpHexColor(warmColor, rainColor, blend);

  const indoorScale = isIndoors ? 0.3 : 1.0;
  const alpha = Math.min(0.14, totalRaw * indoorScale);

  return {
    alpha,
    color,
    dawnFactor,
    rainFactor,
    active: alpha > 0.004,
  };
}

/**
 * Returns true strictly for outdoor open-sky tiles eligible for world-space rain splashes
 * (rejecting interior floors, building footprints, chunk.rooms, and gas station canopies).
 */
export function isOutdoorOpenSkyTile(
  kind: TileKind,
  hasRoom: boolean,
  inBuildingBbox: boolean,
  inGasCanopy: boolean,
): boolean {
  if (hasRoom || inBuildingBbox || inGasCanopy) {
    return false;
  }
  return (
    kind === 'road' ||
    kind === 'sidewalk' ||
    kind === 'grass' ||
    kind === 'park' ||
    kind === 'water' ||
    kind === 'bridge' ||
    kind === 'forest'
  );
}

/**
 * Returns bitflags for a chunk tile:
 * - bit 0 (OUTDOOR_OPEN_SKY): eligible for rain splashes
 * - bit 1 (OUTDOOR_WET_PAVED): eligible for wet-asphalt reflections & dynamic rain puddles
 */
export function computeOutdoorTileFlags(
  kind: TileKind,
  hasRoom: boolean,
  inBuildingBbox: boolean,
  inGasCanopy: boolean,
): number {
  if (!isOutdoorOpenSkyTile(kind, hasRoom, inBuildingBbox, inGasCanopy)) {
    return 0;
  }
  if (kind === 'road' || kind === 'sidewalk' || kind === 'bridge') {
    return OUTDOOR_OPEN_SKY | OUTDOOR_WET_PAVED;
  }
  return OUTDOOR_OPEN_SKY;
}

export interface GoldenHourGlowParams {
  active: boolean;
  alpha: number;
  color: number;
  isDawn: boolean;
}

/**
 * Computes deterministic screen-space golden-hour directional horizon glow.
 * Active at dawn (05:25..07:50) and sunset (16:75..19:25), capped <= 0.13 for readability.
 */
export function computeGoldenHourGlow(
  rawHour: number,
  weatherKind: WeatherKind,
  isIndoors = false,
): GoldenHourGlowParams {
  const hour = normalizeHour(rawHour);
  let raw = 0;
  let color = 0xf97316;
  let isDawn = false;

  if (hour >= 5.25 && hour <= 7.5) {
    raw = Math.sin(((hour - 5.25) / 2.25) * Math.PI);
    color = 0xfbbf24;
    isDawn = true;
  } else if (hour >= 16.75 && hour <= 19.25) {
    raw = Math.sin(((hour - 16.75) / 2.5) * Math.PI);
    color = 0xf97316;
    isDawn = false;
  }

  if (raw <= 0.004) {
    return { active: false, alpha: 0, color, isDawn };
  }

  const weatherMul =
    weatherKind === 'storm' ? 0.12 : weatherKind === 'rain' ? 0.25 : weatherKind === 'overcast' ? 0.45 : 1.0;
  const indoorMul = isIndoors ? 0.28 : 1.0;
  const alpha = Math.min(0.13, raw * 0.125 * weatherMul * indoorMul);

  return {
    active: alpha > 0.004,
    alpha,
    color,
    isDawn,
  };
}

/**
 * Computes deterministic double-flicker storm lightning flash intensity in [0, 0.32].
 * Returns 0 outside 'storm' weather and pauses automatically when weatherTime freezes.
 */
export function computeStormLightningFlash(
  weatherTime: number,
  weatherKind: WeatherKind,
  weatherIntensity = 1,
  isIndoors = false,
): number {
  if (weatherKind !== 'storm' || !Number.isFinite(weatherTime) || weatherTime < 0) {
    return 0;
  }
  const intensity = clamp01(weatherIntensity);
  const indoorMul = isIndoors ? 0.42 : 1.0;
  const period = 11.4;
  const t = weatherTime % period;

  // Primary bright strike + rapid secondary flicker beat
  let pulse = 0;
  if (t >= 0 && t < 0.14) {
    pulse = Math.sin((t / 0.14) * Math.PI);
  } else if (t >= 0.2 && t < 0.34) {
    pulse = Math.sin(((t - 0.2) / 0.14) * Math.PI) * 0.68;
  }

  return Math.min(0.32, pulse * (0.2 + 0.12 * intensity) * indoorMul);
}

