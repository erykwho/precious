import * as THREE from 'three';
import type { WeatherKind } from '@precious/core';
import { smoothstep } from './mathUtils';

export interface SkyMood {
  tHour: number;
  nightFactor: number;
  dawnFactor: number;
  goldenFactor: number;
  duskFactor: number;
  cloudCover: number;
  weatherDim: number;
  fogDensity: number;
  envIntensity: number;
  bloomStrength: number;
  zenithColor: THREE.Color;
  horizonColor: THREE.Color;
  fogColor: THREE.Color;
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  sunLightColor: THREE.Color;
  sunLightIntensity: number;
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  hemiIntensity: number;
  ambientIntensity: number;
  cloudLitColor: THREE.Color;
  cloudShadowColor: THREE.Color;
  mieColor: THREE.Color;
  mieStrength: number;
}

interface SkyKeyframe {
  hour: number;
  zenith: number;
  horizon: number;
  sunLight: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  ambientIntensity: number;
  cloudLit: number;
  cloudShadow: number;
  mie: number;
  mieStrength: number;
}

const SKY_KEYFRAMES: ReadonlyArray<SkyKeyframe> = [
  {
    hour: 0.0,
    zenith: 0x050c20,
    horizon: 0x15284a,
    sunLight: 0x9ab8ee,
    sunIntensity: 0.62,
    hemiSky: 0x4b6292,
    hemiGround: 0x222b3b,
    hemiIntensity: 0.56,
    ambientIntensity: 0.28,
    cloudLit: 0x3b5078,
    cloudShadow: 0x0e1628,
    mie: 0x5c7eb8,
    mieStrength: 0.18,
  },
  {
    hour: 4.5,
    zenith: 0x071026,
    horizon: 0x1b2e52,
    sunLight: 0x9ab8ee,
    sunIntensity: 0.6,
    hemiSky: 0x4c6290,
    hemiGround: 0x222b3b,
    hemiIntensity: 0.56,
    ambientIntensity: 0.28,
    cloudLit: 0x405278,
    cloudShadow: 0x10182b,
    mie: 0x6f6e9c,
    mieStrength: 0.22,
  },
  {
    hour: 5.5,
    zenith: 0x1b254b,
    horizon: 0x8f5c7b,
    sunLight: 0xffb388,
    sunIntensity: 0.72,
    hemiSky: 0x8c7091,
    hemiGround: 0x2d2c36,
    hemiIntensity: 0.38,
    ambientIntensity: 0.16,
    cloudLit: 0xd9928f,
    cloudShadow: 0x2a2740,
    mie: 0xf0937a,
    mieStrength: 0.58,
  },
  {
    hour: 6.5,
    zenith: 0x3b6ca6,
    horizon: 0xf0a672,
    sunLight: 0xffcb94,
    sunIntensity: 1.28,
    hemiSky: 0xffdfc4,
    hemiGround: 0x45493c,
    hemiIntensity: 0.44,
    ambientIntensity: 0.14,
    cloudLit: 0xffd5b0,
    cloudShadow: 0x5c5c75,
    mie: 0xffb370,
    mieStrength: 0.72,
  },
  {
    hour: 8.5,
    zenith: 0x2c6ec2,
    horizon: 0x9ccbe9,
    sunLight: 0xfff2dc,
    sunIntensity: 1.72,
    hemiSky: 0xd6ebff,
    hemiGround: 0x49613e,
    hemiIntensity: 0.46,
    ambientIntensity: 0.12,
    cloudLit: 0xf5f4f0,
    cloudShadow: 0x8ca2ba,
    mie: 0xffe4bc,
    mieStrength: 0.32,
  },
  {
    hour: 12.0,
    zenith: 0x2264ba,
    horizon: 0x94c6e8,
    sunLight: 0xfff8ea,
    sunIntensity: 1.9,
    hemiSky: 0xdcedff,
    hemiGround: 0x626056,
    hemiIntensity: 0.48,
    ambientIntensity: 0.14,
    cloudLit: 0xfafaf8,
    cloudShadow: 0x90a8c2,
    mie: 0xfff0d1,
    mieStrength: 0.24,
  },
  {
    hour: 15.5,
    zenith: 0x2a66b3,
    horizon: 0xa9cde2,
    sunLight: 0xffebd0,
    sunIntensity: 1.76,
    hemiSky: 0xe6e8f2,
    hemiGround: 0x625e54,
    hemiIntensity: 0.46,
    ambientIntensity: 0.14,
    cloudLit: 0xf8efe4,
    cloudShadow: 0x8a99ad,
    mie: 0xffdca8,
    mieStrength: 0.36,
  },
  {
    hour: 17.5,
    zenith: 0x1e60bd,
    horizon: 0xffc978,
    sunLight: 0xffca88,
    sunIntensity: 1.72,
    hemiSky: 0xffe2c2,
    hemiGround: 0x625a52,
    hemiIntensity: 0.48,
    ambientIntensity: 0.16,
    cloudLit: 0xffd2a0,
    cloudShadow: 0x566482,
    mie: 0xffa85c,
    mieStrength: 0.62,
  },
  {
    hour: 18.75,
    zenith: 0x1b274d,
    horizon: 0xcc5c5c,
    sunLight: 0xff8d66,
    sunIntensity: 1.05,
    hemiSky: 0x9c7288,
    hemiGround: 0x30272c,
    hemiIntensity: 0.38,
    ambientIntensity: 0.16,
    cloudLit: 0xeb846e,
    cloudShadow: 0x29243b,
    mie: 0xf26e5a,
    mieStrength: 0.72,
  },
  {
    hour: 19.75,
    zenith: 0x0c1733,
    horizon: 0x45395e,
    sunLight: 0x8ca4de,
    sunIntensity: 0.62,
    hemiSky: 0x4a5078,
    hemiGround: 0x1a1f2c,
    hemiIntensity: 0.35,
    ambientIntensity: 0.18,
    cloudLit: 0x564c73,
    cloudShadow: 0x14172a,
    mie: 0x946282,
    mieStrength: 0.32,
  },
  {
    hour: 21.0,
    zenith: 0x050c20,
    horizon: 0x15284a,
    sunLight: 0x9ab8ee,
    sunIntensity: 0.62,
    hemiSky: 0x4b6292,
    hemiGround: 0x222b3b,
    hemiIntensity: 0.56,
    ambientIntensity: 0.28,
    cloudLit: 0x3b5078,
    cloudShadow: 0x0e1628,
    mie: 0x5c7eb8,
    mieStrength: 0.18,
  },
  {
    hour: 24.0,
    zenith: 0x050c20,
    horizon: 0x15284a,
    sunLight: 0x9ab8ee,
    sunIntensity: 0.62,
    hemiSky: 0x4b6292,
    hemiGround: 0x222b3b,
    hemiIntensity: 0.56,
    ambientIntensity: 0.28,
    cloudLit: 0x3b5078,
    cloudShadow: 0x0e1628,
    mie: 0x5c7eb8,
    mieStrength: 0.18,
  },
];

const _tmpC = new THREE.Color();
const _stormZenith = new THREE.Color(0x1f2836);
const _stormHorizon = new THREE.Color(0x48586f);
const _rainZenith = new THREE.Color(0x4b5c70);
const _rainHorizon = new THREE.Color(0x748599);
const _flashColor = new THREE.Color(0xdbeafe);

// smoothstep imported from ./mathUtils

function lerpHex(out: THREE.Color, aHex: number, bHex: number, t: number): void {
  out.setHex(aHex);
  _tmpC.setHex(bHex);
  out.lerp(_tmpC, t);
}

export type SkyPhaseSlot = 'dawn' | 'morning' | 'noon' | 'golden' | 'dusk' | 'night';
export type EnvWeatherSlot = 'clear' | 'overcast' | 'storm';
export const MAX_PMREM_SLOTS = 18;

/** Maps continuous game hour to one of 6 coarse sky phases for reusable PMREM caching. */
export function resolveSkyPhaseSlot(hour: number, minute: number): SkyPhaseSlot {
  const tHour = ((hour + minute / 60) % 24 + 24) % 24;
  if (tHour < 5.0 || tHour >= 20.4) return 'night';
  if (tHour < 7.5) return 'dawn';
  if (tHour < 10.5) return 'morning';
  if (tHour < 15.75) return 'noon';
  if (tHour < 18.5) return 'golden';
  return 'dusk';
}

/** Maps core WeatherKind to one of 3 coarse environment lighting weather slots. */
export function resolveEnvWeatherSlot(weatherKind: WeatherKind): EnvWeatherSlot {
  if (weatherKind === 'clear') return 'clear';
  if (weatherKind === 'storm') return 'storm';
  return 'overcast';
}

/**
 * Coarse sky-phase x weather key for reusable PMREM IBL slots (at most 18 cached targets).
 * Eliminates periodic every-20-game-minute synchronous cubeCamera+PMREM stalls during gameplay.
 */
export function computeEnvSlotKey(hour: number, minute: number, weatherKind: WeatherKind): string {
  return `${resolveEnvWeatherSlot(weatherKind)}:${resolveSkyPhaseSlot(hour, minute)}`;
}

/**
 * Pure bucket key for PMREM IBL regeneration (preserved for legacy test compatibility).
 */
export function computeEnvBucketKey(hour: number, minute: number, weatherKind: WeatherKind): string {
  const clampedMin = Math.max(0, Math.min(1439, Math.floor(hour) * 60 + Math.floor(minute)));
  const bucket = Math.floor(clampedMin / 20);
  return `${weatherKind}:${bucket}`;
}

export function createSkyMood(): SkyMood {
  return {
    tHour: 12,
    nightFactor: 0,
    dawnFactor: 0,
    goldenFactor: 0,
    duskFactor: 0,
    cloudCover: 0.28,
    weatherDim: 1,
    fogDensity: 0.0024,
    envIntensity: 1,
    bloomStrength: 0.2,
    zenithColor: new THREE.Color(0x2264ba),
    horizonColor: new THREE.Color(0x94c6e8),
    fogColor: new THREE.Color(0x94c6e8),
    sunDir: new THREE.Vector3(0, 1, 0.4).normalize(),
    moonDir: new THREE.Vector3(-0.45, 0.48, -0.75).normalize(),
    sunLightColor: new THREE.Color(0xfff8ea),
    sunLightIntensity: 1.9,
    hemiSkyColor: new THREE.Color(0xdcedff),
    hemiGroundColor: new THREE.Color(0x4d6641),
    hemiIntensity: 0.48,
    ambientIntensity: 0.12,
    cloudLitColor: new THREE.Color(0xfafaf8),
    cloudShadowColor: new THREE.Color(0x90a8c2),
    mieColor: new THREE.Color(0xfff0d1),
    mieStrength: 0.24,
  };
}

/**
 * Evaluates all continuous atmospheric colors, sun/moon directions, fog, bloom & IBL scalars
 * deterministically from clock time, weather state, and storm lightning flash.
 */
export function evaluateSkyMood(
  out: SkyMood,
  hour: number,
  minute: number,
  weatherKind: WeatherKind,
  weatherIntensity: number,
  lightningFlash: number,
): SkyMood {
  const tHour = ((hour + minute / 60) % 24 + 24) % 24;
  out.tHour = tHour;

  let kfA = SKY_KEYFRAMES[0]!;
  let kfB = SKY_KEYFRAMES[SKY_KEYFRAMES.length - 1]!;
  for (let i = 0; i < SKY_KEYFRAMES.length - 1; i += 1) {
    const cur = SKY_KEYFRAMES[i]!;
    const nxt = SKY_KEYFRAMES[i + 1]!;
    if (tHour >= cur.hour && tHour <= nxt.hour) {
      kfA = cur;
      kfB = nxt;
      break;
    }
  }
  const span = Math.max(1e-4, kfB.hour - kfA.hour);
  const k = smoothstep(0, 1, (tHour - kfA.hour) / span);

  lerpHex(out.zenithColor, kfA.zenith, kfB.zenith, k);
  lerpHex(out.horizonColor, kfA.horizon, kfB.horizon, k);
  lerpHex(out.sunLightColor, kfA.sunLight, kfB.sunLight, k);
  lerpHex(out.hemiSkyColor, kfA.hemiSky, kfB.hemiSky, k);
  lerpHex(out.hemiGroundColor, kfA.hemiGround, kfB.hemiGround, k);
  lerpHex(out.cloudLitColor, kfA.cloudLit, kfB.cloudLit, k);
  lerpHex(out.cloudShadowColor, kfA.cloudShadow, kfB.cloudShadow, k);
  lerpHex(out.mieColor, kfA.mie, kfB.mie, k);

  out.sunLightIntensity = kfA.sunIntensity + (kfB.sunIntensity - kfA.sunIntensity) * k;
  out.hemiIntensity = kfA.hemiIntensity + (kfB.hemiIntensity - kfA.hemiIntensity) * k;
  out.ambientIntensity = kfA.ambientIntensity + (kfB.ambientIntensity - kfA.ambientIntensity) * k;
  out.mieStrength = kfA.mieStrength + (kfB.mieStrength - kfA.mieStrength) * k;

  out.nightFactor =
    tHour < 5.0 || tHour >= 20.4
      ? 1
      : tHour < 6.4
        ? 1 - smoothstep(5.0, 6.4, tHour)
        : tHour >= 18.8
          ? smoothstep(18.8, 20.4, tHour)
          : 0;
  out.dawnFactor =
    tHour >= 4.8 && tHour <= 7.8
      ? smoothstep(4.8, 6.1, tHour) * (1 - smoothstep(6.7, 7.8, tHour))
      : 0;
  out.goldenFactor =
    tHour >= 16.0 && tHour <= 18.8
      ? smoothstep(16.0, 17.3, tHour) * (1 - smoothstep(18.0, 18.8, tHour))
      : 0;
  out.duskFactor =
    tHour >= 18.2 && tHour <= 20.6
      ? smoothstep(18.2, 19.1, tHour) * (1 - smoothstep(19.8, 20.6, tHour))
      : 0;

  // Sun & moon directional vectors aligned with DirectionalLight shadow arc
  const sunArc = ((tHour - 6) / 12) * Math.PI;
  out.sunDir.set(Math.cos(sunArc), Math.sin(sunArc) * 0.92, 0.56).normalize();
  const moonAngle = ((tHour - 21) / 12) * 0.55;
  out.moonDir.set(-0.46 + Math.sin(moonAngle) * 0.22, 0.42 + Math.cos(moonAngle) * 0.14, -0.76).normalize();

  // Weather tinting & cloud cover
  const wStr = Math.max(0.35, Math.min(1, weatherIntensity || 0.7));
  if (weatherKind === 'storm') {
    out.cloudCover = 0.94;
    out.weatherDim = 0.56;
    const blend = 0.68 + 0.18 * wStr;
    out.zenithColor.lerp(_stormZenith, blend);
    out.horizonColor.lerp(_stormHorizon, blend);
    out.cloudLitColor.lerp(_stormHorizon, 0.72);
    out.cloudShadowColor.lerp(_stormZenith, 0.85);
    out.mieStrength *= 0.18;
    out.fogDensity = 0.0086;
    if (out.nightFactor > 0.2) {
      out.ambientIntensity = Math.max(out.ambientIntensity, 0.28 + out.nightFactor * 0.04);
      out.hemiIntensity = Math.min(out.hemiIntensity, 0.44);
    }
  } else if (weatherKind === 'rain') {
    out.cloudCover = 0.86;
    out.weatherDim = 0.72;
    const blend = 0.48 + 0.18 * wStr;
    out.zenithColor.lerp(_rainZenith, blend);
    out.horizonColor.lerp(_rainHorizon, blend);
    out.cloudLitColor.lerp(_rainHorizon, 0.55);
    out.cloudShadowColor.lerp(_rainZenith, 0.68);
    out.mieStrength *= 0.35;
    out.fogDensity = 0.0066;
  } else if (weatherKind === 'overcast') {
    out.cloudCover = 0.76;
    out.weatherDim = 0.84;
    out.zenithColor.lerp(_rainZenith, 0.38);
    out.horizonColor.lerp(_rainHorizon, 0.36);
    out.cloudLitColor.lerp(_rainHorizon, 0.3);
    out.cloudShadowColor.lerp(_rainZenith, 0.38);
    out.mieStrength *= 0.52;
    out.fogDensity = 0.0038 + out.nightFactor * 0.0018;
  } else {
    out.cloudCover = 0.28;
    out.weatherDim = 1.0;
    out.fogDensity = 0.00115 + out.nightFactor * 0.00305 + out.goldenFactor * 0.00025;
  }

  out.sunLightIntensity *= out.weatherDim;
  if (weatherKind === 'storm' && out.nightFactor > 0.4) {
    out.sunLightIntensity = Math.max(out.sunLightIntensity, 0.32);
  }
  // Keep linear sky radiance restrained (< 0.78) so clear daytime sky NEVER triggers bloom washout!
  out.fogColor.copy(out.horizonColor);
  if (out.goldenFactor > 0.01 && weatherKind === 'clear') {
    // Subtle warm golden-cream aerial haze (avoids pinkish-taupe desaturation)
    _tmpC.setHex(0xf7d8ae);
    out.fogColor.lerp(_tmpC, out.goldenFactor * 0.12);
  }

  const flash = Math.max(0, Math.min(1, lightningFlash));
  if (flash > 0.001) {
    out.horizonColor.lerp(_flashColor, flash * 0.42);
    out.fogColor.copy(out.horizonColor);
    out.sunLightIntensity += flash * 2.1;
  }

  out.envIntensity =
    (out.nightFactor > 0.5
      ? weatherKind === 'storm'
        ? 0.44
        : 0.48
      : out.duskFactor > 0.3 || out.dawnFactor > 0.3 || weatherKind === 'overcast'
        ? 0.68
        : weatherKind === 'storm'
          ? 0.52
          : weatherKind === 'rain'
            ? 0.64
            : 0.96) +
    flash * 0.55;

  // Restrained selective bloom keeps signage/lamps crisp without blowing out car roofs or walls
  const isMoody = out.nightFactor * 0.95 + Math.max(out.duskFactor, out.dawnFactor) * 0.65;
  out.bloomStrength = Math.min(
    0.28,
    0.10 + isMoody * 0.12 + (weatherKind === 'storm' ? 0.03 : 0) + flash * 0.05,
  );

  return out;
}

const SKY_VERT = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

function buildSkyFrag(octaves: number): string {
  return /* glsl */ `
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uGroundBounce;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uMieColor;
uniform float uMieStrength;
uniform vec3 uCloudLitColor;
uniform vec3 uCloudShadowColor;
uniform float uCloudCover;
uniform float uNightFactor;
uniform float uSimTime;
uniform float uLightningFlash;
uniform float uWeatherDim;

varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float cloudFbm(vec2 p) {
  float val = 0.0;
  float amp = 0.52;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < ${octaves}; i++) {
    val += amp * vnoise(p);
    p = rot * p * 2.08 + vec2(1.7, 9.2);
    amp *= 0.48;
  }
  return val;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float up = clamp(dir.y, -1.0, 1.0);
  float skyH = clamp(up, 0.0, 1.0);

  // 3-stop Rayleigh horizon band (prevents muddy orange->blue taupe midpoint during golden hour)
  float warmAmt = clamp((uHorizonColor.r - uHorizonColor.b) * 1.15, 0.0, 1.0);
  vec3 midWarm = mix(uHorizonColor, mix(uHorizonColor, vec3(1.0, 0.92, 0.78), 0.36), warmAmt);
  vec3 lowSky = mix(uHorizonColor, midWarm, smoothstep(0.0, 0.14, skyH));
  float grad = mix(pow(skyH, 0.58), smoothstep(0.06, 0.62, pow(skyH, 0.42)), warmAmt);
  vec3 sky = mix(lowSky, uZenithColor, grad);

  // Subtle lower hemisphere ground haze below horizon
  if (up < 0.0) {
    sky = mix(uHorizonColor, uGroundBounce, clamp(-up * 2.8, 0.0, 1.0));
  }

  // Forward Mie atmospheric glow around sun
  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
  float horizonMask = exp(-abs(up) * 3.8);
  float mieLobe = pow(sunDot, 7.0) * (0.45 + 0.55 * horizonMask);
  sky += uMieColor * mieLobe * uMieStrength * 0.48;

  // Sun disc (HDR peak gently kissed by selective bloom when clouds permit)
  float sunVis = (1.0 - uNightFactor * 0.95) * (1.0 - smoothstep(0.55, 0.92, uCloudCover) * 0.9);
  float sunHalo = pow(sunDot, 42.0) * 0.45 * sunVis;
  float sunDisc = smoothstep(0.9981, 0.9992, sunDot) * 2.35 * sunVis;
  sky += uMieColor * sunHalo + vec3(1.0, 0.96, 0.86) * sunDisc;

  // Twinkling night stars via quantized 3D sphere cells
  float cloudMaskForStars = 0.0;
  vec2 cloudUv = dir.xz / (max(dir.y, 0.05) + 0.19);
  float driftX = uSimTime * 0.008;
  float driftZ = uSimTime * 0.004;
  float cRaw = cloudFbm(cloudUv * 1.45 + vec2(driftX, driftZ));
  float threshold = mix(0.62, 0.18, uCloudCover);
  float cloudDensity = smoothstep(threshold, threshold + 0.34, cRaw) * smoothstep(0.01, 0.22, dir.y);
  cloudMaskForStars = cloudDensity;

  if (uNightFactor > 0.01 && dir.y > 0.02 && uCloudCover < 0.82) {
    vec3 sg = dir * 310.0;
    vec3 sc = floor(sg);
    float sRnd = hash31(sc);
    if (sRnd > 0.991) {
      vec3 sf = fract(sg) - 0.5;
      float sDist = length(sf);
      float dotMask = smoothstep(0.42, 0.06, sDist);
      float frac = (sRnd - 0.991) / 0.009;
      float tw = 0.72 + 0.28 * sin(uSimTime * (1.5 + frac * 2.4) + sRnd * 90.0);
      vec3 starCol = mix(vec3(0.76, 0.87, 1.0), vec3(1.0, 0.93, 0.80), hash31(sc + 19.7));
      float overcastMask = smoothstep(0.82, 0.42, uCloudCover);
      float fade = uNightFactor * smoothstep(0.04, 0.24, dir.y) * overcastMask * (1.0 - cloudMaskForStars * 0.94);
      sky += starCol * (0.48 + frac * 0.9) * dotMask * tw * fade;
    }
  }

  // Crescent moon disc + soft silver-blue halo
  vec3 mDir = normalize(uMoonDir);
  float moonDot = dot(dir, mDir);
  float moonVis = uNightFactor * (1.0 - smoothstep(0.65, 0.94, uCloudCover) * 0.82);
  if (moonVis > 0.01 && moonDot > 0.84) {
    float moonHalo = pow(max(moonDot, 0.0), 36.0) * 0.26 * moonVis;
    float moonOuter = smoothstep(0.9978, 0.9985, moonDot);
    vec3 mCutDir = normalize(mDir + vec3(0.032, 0.014, 0.0));
    float moonCut = smoothstep(0.998, 0.9988, dot(dir, mCutDir));
    float crescent = clamp(moonOuter - moonCut * 0.96, 0.0, 1.0);
    sky += vec3(0.55, 0.68, 0.92) * moonHalo;
    sky += vec3(0.94, 0.97, 1.05) * crescent * 1.45 * moonVis;
  }

  // Layered soft fBm clouds tinted by sun/moon angle & storm lightning flash
  if (cloudDensity > 0.002 && dir.y > 0.0) {
    float cDetail = vnoise(cloudUv * 2.9 + vec2(driftX * 1.4, -driftZ * 0.9));
    float shade = clamp(0.38 + cDetail * 0.62, 0.0, 1.0);
    float silver = pow(max(sunDot, 0.0), 10.0) * (1.0 - uNightFactor) * (1.0 - cloudDensity * 0.55);
    vec3 cCol = mix(uCloudShadowColor, uCloudLitColor, shade) + uMieColor * silver * 0.42;
    cCol *= mix(0.88, 1.0, uWeatherDim);
    cCol += vec3(0.82, 0.92, 1.25) * uLightningFlash * (0.45 + 0.85 * shade) * 1.35;
    float alpha = clamp(cloudDensity * mix(0.68, 0.94, uCloudCover), 0.0, 0.95);
    sky = mix(sky, cCol, alpha);
  }

  // Diffuse upper sky flash during lightning even between cloud gaps
  if (uLightningFlash > 0.001) {
    sky += vec3(0.52, 0.62, 0.86) * uLightningFlash * smoothstep(-0.05, 0.55, dir.y) * 0.58;
  }

  // Clamp subtle upper bound only against NaN/Inf; keep HDR peaks intact for selective bloom
  gl_FragColor = vec4(max(sky, vec3(0.0)), 1.0);
}
`;
}

export class SkyDome3D {
  public readonly mesh: THREE.Mesh;
  public readonly uniforms: Record<string, THREE.IUniform>;
  public readonly mood: SkyMood;

  private readonly material: THREE.ShaderMaterial;
  private readonly envMaterial: THREE.ShaderMaterial;
  private readonly envScene: THREE.Scene;
  private readonly envDomeMesh: THREE.Mesh;
  private readonly envGroundMesh: THREE.Mesh;
  private readonly envGroundMat: THREE.MeshBasicMaterial;
  private readonly isMobile: boolean;

  private pmrem: THREE.PMREMGenerator | null = null;
  private cubeRT: THREE.WebGLCubeRenderTarget | null = null;
  private cubeCamera: THREE.CubeCamera | null = null;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private readonly envSlotCache = new Map<string, THREE.WebGLRenderTarget>();
  private lastEnvBucketKey = '';
  private envBakeCount = 0;

  constructor(scene: THREE.Scene, isMobile: boolean) {
    this.isMobile = isMobile;
    this.mood = createSkyMood();

    this.uniforms = {
      uZenithColor: { value: this.mood.zenithColor.clone() },
      uHorizonColor: { value: this.mood.horizonColor.clone() },
      uGroundBounce: { value: this.mood.hemiGroundColor.clone() },
      uSunDir: { value: this.mood.sunDir.clone() },
      uMoonDir: { value: this.mood.moonDir.clone() },
      uMieColor: { value: this.mood.mieColor.clone() },
      uMieStrength: { value: this.mood.mieStrength },
      uCloudLitColor: { value: this.mood.cloudLitColor.clone() },
      uCloudShadowColor: { value: this.mood.cloudShadowColor.clone() },
      uCloudCover: { value: this.mood.cloudCover },
      uNightFactor: { value: this.mood.nightFactor },
      uSimTime: { value: 0 },
      uLightningFlash: { value: 0 },
      uWeatherDim: { value: 1 },
    };

    const skyFrag = buildSkyFrag(isMobile ? 2 : 3);
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SKY_VERT,
      fragmentShader: skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
    });
    this.material.userData.shared = true;

    const geo = new THREE.SphereGeometry(900, 32, 18);
    geo.userData.shared = true;
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'PreciousSkyDome';
    this.mesh.renderOrder = -1000;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    // Compact 2-mesh PMREM environment scene (zero draw cost after bucket bake!)
    this.envScene = new THREE.Scene();
    this.envMaterial = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SKY_VERT,
      fragmentShader: buildSkyFrag(2),
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    this.envDomeMesh = new THREE.Mesh(new THREE.SphereGeometry(40, 16, 10), this.envMaterial);
    this.envScene.add(this.envDomeMesh);

    this.envGroundMat = new THREE.MeshBasicMaterial({
      color: 0x3b4d32,
      side: THREE.BackSide,
      toneMapped: false,
    });
    this.envGroundMesh = new THREE.Mesh(
      new THREE.SphereGeometry(38, 12, 6, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
      this.envGroundMat,
    );
    this.envScene.add(this.envGroundMesh);
  }

  public getEnvBakeCount(): number {
    return this.envBakeCount;
  }

  public getLastEnvBucketKey(): string {
    return this.lastEnvBucketKey;
  }

  public getCachedEnvSlotCount(): number {
    return this.envSlotCache.size;
  }

  /** Clears and disposes GPU PMREM targets so they lazily rebuild cleanly after WebGL context restore. */
  public invalidatePmremCache(scene?: THREE.Scene | null, viewmodelScene?: THREE.Scene | null): void {
    for (const rt of this.envSlotCache.values()) {
      rt.dispose();
    }
    this.envSlotCache.clear();
    if (scene && this.envRenderTarget && scene.environment === this.envRenderTarget.texture) {
      scene.environment = null;
    }
    if (
      viewmodelScene &&
      this.envRenderTarget &&
      viewmodelScene.environment === this.envRenderTarget.texture
    ) {
      viewmodelScene.environment = null;
    }
    this.envRenderTarget = null;
    this.cubeRT?.dispose();
    this.cubeRT = null;
    this.pmrem?.dispose();
    this.pmrem = null;
    this.cubeCamera = null;
    this.lastEnvBucketKey = '';
  }

  private ensurePmrem(renderer: THREE.WebGLRenderer): boolean {
    if (this.pmrem && this.cubeRT && this.cubeCamera) return true;
    try {
      const size = this.isMobile ? 64 : 128;
      this.pmrem = new THREE.PMREMGenerator(renderer);
      this.pmrem.compileCubemapShader();
      this.cubeRT = new THREE.WebGLCubeRenderTarget(size, {
        type: THREE.HalfFloatType,
        generateMipmaps: false,
      });
      this.cubeCamera = new THREE.CubeCamera(0.1, 100, this.cubeRT);
      return true;
    } catch {
      this.pmrem = null;
      this.cubeRT = null;
      this.cubeCamera = null;
      return false;
    }
  }

  /**
   * Updates atmospheric dome uniforms, centers dome on camera, and bakes PMREM IBL
   * ONLY when the time/weather bucket changes (zero per-frame stall!).
   */
  public update(params: {
    scene: THREE.Scene;
    viewmodelScene?: THREE.Scene | null;
    renderer?: THREE.WebGLRenderer | null;
    cameraPosition?: THREE.Vector3 | null;
    hour: number;
    minute: number;
    weatherKind: WeatherKind;
    weatherIntensity: number;
    simTime: number;
    lightningFlash: number;
  }): SkyMood {
    evaluateSkyMood(
      this.mood,
      params.hour,
      params.minute,
      params.weatherKind,
      params.weatherIntensity,
      params.lightningFlash,
    );

    (this.uniforms.uZenithColor!.value as THREE.Color).copy(this.mood.zenithColor);
    (this.uniforms.uHorizonColor!.value as THREE.Color).copy(this.mood.horizonColor);
    (this.uniforms.uGroundBounce!.value as THREE.Color).copy(this.mood.hemiGroundColor);
    (this.uniforms.uSunDir!.value as THREE.Vector3).copy(this.mood.sunDir);
    (this.uniforms.uMoonDir!.value as THREE.Vector3).copy(this.mood.moonDir);
    (this.uniforms.uMieColor!.value as THREE.Color).copy(this.mood.mieColor);
    this.uniforms.uMieStrength!.value = this.mood.mieStrength;
    (this.uniforms.uCloudLitColor!.value as THREE.Color).copy(this.mood.cloudLitColor);
    (this.uniforms.uCloudShadowColor!.value as THREE.Color).copy(this.mood.cloudShadowColor);
    this.uniforms.uCloudCover!.value = this.mood.cloudCover;
    this.uniforms.uNightFactor!.value = this.mood.nightFactor;
    this.uniforms.uSimTime!.value = params.simTime;
    this.uniforms.uLightningFlash!.value = params.lightningFlash;
    this.uniforms.uWeatherDim!.value = this.mood.weatherDim;
    this.envGroundMat.color.copy(this.mood.hemiGroundColor);

    if (params.cameraPosition) {
      this.mesh.position.copy(params.cameraPosition);
    }

    // Reusable coarse sky-phase x weather PMREM slot cache (zero 20-game-min reallocation stalls!)
    const slotKey = computeEnvSlotKey(params.hour, params.minute, params.weatherKind);
    if (slotKey !== this.lastEnvBucketKey) {
      const cached = this.envSlotCache.get(slotKey);
      if (cached) {
        // Refresh LRU position without rebaking or reallocating
        this.envSlotCache.delete(slotKey);
        this.envSlotCache.set(slotKey, cached);
        this.envRenderTarget = cached;
        if (params.scene.environment !== cached.texture) {
          params.scene.environment = cached.texture;
        }
        if (params.viewmodelScene && params.viewmodelScene.environment !== cached.texture) {
          params.viewmodelScene.environment = cached.texture;
        }
        this.lastEnvBucketKey = slotKey;
      } else if (params.renderer) {
        if (this.ensurePmrem(params.renderer) && this.cubeCamera && this.cubeRT && this.pmrem) {
          const oldTarget = params.renderer.getRenderTarget();
          this.cubeCamera.update(params.renderer, this.envScene);
          const nextEnv = this.pmrem.fromCubemap(this.cubeRT.texture);
          params.renderer.setRenderTarget(oldTarget);

          // Evict oldest unused slot only if cache exceeds bounded LRU capacity
          while (this.envSlotCache.size >= MAX_PMREM_SLOTS) {
            const oldestKey = this.envSlotCache.keys().next().value;
            if (oldestKey === undefined) break;
            const oldestRt = this.envSlotCache.get(oldestKey);
            this.envSlotCache.delete(oldestKey);
            if (oldestRt && oldestRt !== this.envRenderTarget) {
              oldestRt.dispose();
            }
          }
          this.envSlotCache.set(slotKey, nextEnv);
          this.envRenderTarget = nextEnv;
          params.scene.environment = nextEnv.texture;
          if (params.viewmodelScene) {
            params.viewmodelScene.environment = nextEnv.texture;
          }
          this.lastEnvBucketKey = slotKey;
          this.envBakeCount += 1;
        }
      }
    }

    params.scene.environmentIntensity = this.mood.envIntensity;
    if (params.viewmodelScene) {
      params.viewmodelScene.environmentIntensity = this.mood.envIntensity * 0.62;
    }

    return this.mood;
  }

  public dispose(scene?: THREE.Scene | null, viewmodelScene?: THREE.Scene | null): void {
    if (scene) {
      scene.remove(this.mesh);
      if (scene.environment === this.envRenderTarget?.texture) {
        scene.environment = null;
      }
    }
    if (viewmodelScene && viewmodelScene.environment === this.envRenderTarget?.texture) {
      viewmodelScene.environment = null;
    }
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.envDomeMesh.geometry.dispose();
    this.envMaterial.dispose();
    this.envGroundMesh.geometry.dispose();
    this.envGroundMat.dispose();
    for (const rt of this.envSlotCache.values()) {
      rt.dispose();
    }
    this.envSlotCache.clear();
    this.envRenderTarget = null;
    this.cubeRT?.dispose();
    this.cubeRT = null;
    this.pmrem?.dispose();
    this.pmrem = null;
    this.cubeCamera = null;
  }
}
