import * as THREE from 'three';
import type { WeatherKind } from '@precious/core';
import type { SkyMood } from './skyDome3d';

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

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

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

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeSandTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return null;
  const ctx = c.getContext('2d');
  const bCtx = b.getContext('2d');
  if (!ctx || !bCtx) return null;

  const rng = makeRng(31201);
  ctx.fillStyle = '#e7d9bc';
  ctx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);

  // Subtle wind-swept sand ripples
  for (let y = 0; y < 256; y += 2) {
    const wave = Math.sin((y / 256) * Math.PI * 14) * 0.5 + 0.5;
    const tone = Math.round(220 + wave * 18);
    ctx.fillStyle = `rgba(${tone}, ${tone - 15}, ${tone - 42}, 0.22)`;
    ctx.fillRect(0, y, 256, 2);
    const bt = Math.round(108 + wave * 40);
    bCtx.fillStyle = `rgba(${bt}, ${bt}, ${bt}, 0.35)`;
    bCtx.fillRect(0, y, 256, 2);
  }

  // Fine mineral grain & crushed shell flecks
  for (let i = 0; i < 6500; i += 1) {
    const x = rng() * 256;
    const y = rng() * 256;
    const r = rng();
    if (r < 0.08) {
      ctx.fillStyle = 'rgba(252, 246, 232, 0.55)';
      ctx.fillRect(x, y, 1.8, 1.4);
    } else if (r < 0.45) {
      ctx.fillStyle = 'rgba(182, 160, 128, 0.24)';
      ctx.fillRect(x, y, 1.5, 1.5);
    } else {
      ctx.fillStyle = 'rgba(210, 192, 160, 0.20)';
      ctx.fillRect(x, y, 1.2, 1.2);
    }
    const g = Math.round(90 + rng() * 80);
    bCtx.fillStyle = `rgba(${g},${g},${g},0.35)`;
    bCtx.fillRect(x, y, 1.5, 1.5);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

function makePierPlankTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null {
  const c = makeCanvas(256, 256);
  const b = makeCanvas(256, 256);
  if (!c || !b) return null;
  const ctx = c.getContext('2d');
  const bCtx = b.getContext('2d');
  if (!ctx || !bCtx) return null;

  const rng = makeRng(82411);
  const plankCount = 8;
  const ph = 256 / plankCount;
  ctx.fillStyle = '#3f3227';
  ctx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#303030';
  bCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < plankCount; i += 1) {
    const y0 = i * ph + 2;
    const h = ph - 4;
    const salt = (rng() - 0.5) * 18;
    const baseR = Math.round(138 + salt);
    const baseG = Math.round(115 + salt * 0.9);
    const baseB = Math.round(90 + salt * 0.8);
    ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
    ctx.fillRect(0, y0, 256, h);
    bCtx.fillStyle = '#b4b4b4';
    bCtx.fillRect(0, y0, 256, h);

    // Subtle salt-bleached wood grain lines
    for (let s = 0; s < 16; s += 1) {
      const sy = y0 + rng() * h;
      const dark = rng() > 0.4;
      ctx.fillStyle = dark ? 'rgba(65, 50, 38, 0.16)' : 'rgba(205, 192, 174, 0.14)';
      ctx.fillRect(0, sy, 256, 1 + rng() * 1.6);
      bCtx.fillStyle = dark ? 'rgba(70,70,70,0.3)' : 'rgba(220,220,220,0.2)';
      bCtx.fillRect(0, sy, 256, 1.2);
    }

    // Nail heads along cross-stringer columns
    for (const nx of [28, 128, 228]) {
      ctx.fillStyle = 'rgba(42, 36, 32, 0.72)';
      ctx.fillRect(nx - 1.5, y0 + 5, 3, 3);
      ctx.fillRect(nx - 1.5, y0 + h - 8, 3, 3);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

function makePierSignTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(512, 128);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#1d3247';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#e8c486';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 108);
  ctx.strokeStyle = 'rgba(232, 196, 134, 0.4)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, 472, 88);

  ctx.fillStyle = '#f6ebd5';
  ctx.font = '700 36px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PIER DE PORTO SOL', 256, 56);

  ctx.fillStyle = '#d9b574';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText('ORLA LESTE  •  PORTO DE PESCA', 256, 92);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLighthouseStripeTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(128, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const stripes = 5;
  const sh = 256 / stripes;
  for (let i = 0; i < stripes; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#a92c27' : '#ece7dc';
    ctx.fillRect(0, i * sh, 128, sh + 1);
  }
  const rng = makeRng(44109);
  for (let i = 0; i < 900; i += 1) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(28,24,22,0.07)';
    ctx.fillRect(rng() * 128, rng() * 256, 3, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeUmbrellaStripeTexture(hexA: string, hexB: string): THREE.CanvasTexture | null {
  const c = makeCanvas(256, 64);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const segs = 8;
  const sw = 256 / segs;
  for (let i = 0; i < segs; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? hexA : hexB;
    ctx.fillRect(i * sw, 0, sw + 1, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const OCEAN_VERTEX_SHADER = /* glsl */ `
uniform float uOceanTime;
uniform float uChop;

varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vWaveCrest;

float coastXShader(float z) {
  float wave = sin(z * 0.018) * 3.8 + cos(z * 0.0075 - 0.6) * 1.8;
  float ed = z - 296.0;
  float pull = exp(-(ed * ed) / (2.0 * 24.0 * 24.0)) * -3.5;
  return 577.5 + wave + pull;
}

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float shoreDist = max(0.0, wp.x - coastXShader(wp.z));
  float swellEnv = smoothstep(0.6, 12.0, shoreDist);
  float amp = (0.08 + uChop * 0.34) * swellEnv;
  float t = uOceanTime;

  // 4 layered directional Gerstner-inspired wave octaves with analytical slopes
  vec2 d1 = normalize(vec2(-0.92, 0.39));
  vec2 d2 = normalize(vec2(-0.76, -0.65));
  vec2 d3 = normalize(vec2(-0.98, -0.18));
  vec2 d4 = normalize(vec2(-0.42, 0.91));

  float p1 = dot(wp.xz, d1) * 0.23 - t * 1.25;
  float p2 = dot(wp.xz, d2) * 0.41 - t * 1.72;
  float p3 = dot(wp.xz, d3) * 0.78 - t * 2.38;
  float p4 = dot(wp.xz, d4) * 1.32 - t * 3.10;

  float w1 = sin(p1) * 0.48;
  float w2 = sin(p2) * 0.28;
  float w3 = sin(p3) * 0.16;
  float w4 = sin(p4) * 0.08;

  float h = (w1 + w2 + w3 + w4) * amp;
  wp.y += h;

  float dhdx = (cos(p1) * 0.48 * 0.23 * d1.x +
                cos(p2) * 0.28 * 0.41 * d2.x +
                cos(p3) * 0.16 * 0.78 * d3.x +
                cos(p4) * 0.08 * 1.32 * d4.x) * amp * 0.82;
  float dhdz = (cos(p1) * 0.48 * 0.23 * d1.y +
                cos(p2) * 0.28 * 0.41 * d2.y +
                cos(p3) * 0.16 * 0.78 * d3.y +
                cos(p4) * 0.08 * 1.32 * d4.y) * amp * 0.82;

  vWaveNormal = normalize(vec3(-dhdx, 1.0, -dhdz));
  vWorldPos = wp.xyz;
  vWaveCrest = clamp((w1 + w2 + w3 + 0.55) * uChop, 0.0, 1.0);

  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
uniform float uOceanTime;
uniform float uChop;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uMoonDir;
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uNightFactor;
uniform float uLightningFlash;
uniform float uLanternGlow;

varying vec3 vWorldPos;
varying vec3 vWaveNormal;
varying float vWaveCrest;

float coastXShader(float z) {
  float wave = sin(z * 0.018) * 3.8 + cos(z * 0.0075 - 0.6) * 1.8;
  float ed = z - 296.0;
  float pull = exp(-(ed * ed) / (2.0 * 24.0 * 24.0)) * -3.5;
  return 577.5 + wave + pull;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  float shoreX = coastXShader(vWorldPos.z);
  float shoreDist = vWorldPos.x - shoreX;
  float estuaryMouth = exp(-pow((vWorldPos.z - 296.0) / 10.5, 2.0));
  float effShore = shoreDist + estuaryMouth * 5.0;

  if (shoreDist < -2.6 && estuaryMouth < 0.15) {
    discard;
  }

  // Fast trigonometric capillary ripples (cheaper than 2x valueNoise per pixel on SwiftShader!)
  float t = uOceanTime;
  float r1 = sin(vWorldPos.x * 0.62 - t * 1.35 + vWorldPos.z * 0.28) * 0.5 +
             cos(vWorldPos.z * 0.74 + t * 1.05 - vWorldPos.x * 0.21) * 0.5;
  float r2 = sin(vWorldPos.x * 1.15 + vWorldPos.z * 0.88 - t * 1.85) * 0.5;
  float ripAmp = 0.055 + uChop * 0.095;
  vec3 N = normalize(vWaveNormal + vec3((r1 + r2) * ripAmp, 0.0, (r1 - r2) * ripAmp));

  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndv = max(dot(N, V), 0.0);
  float fresnel = pow(1.0 - ndv, 3.6);

  // Beer-Lambert depth tint: translucent turquoise shallows -> cerulean mid-bay -> deep sapphire
  float depthShallow = smoothstep(0.0, 18.0, effShore);
  float depthDeep = smoothstep(14.0, 130.0, effShore);
  vec3 shallowCol = vec3(0.11, 0.60, 0.64);
  vec3 midCol = vec3(0.05, 0.34, 0.55);
  vec3 deepCol = vec3(0.02, 0.16, 0.35);
  vec3 waterBody = mix(shallowCol, midCol, depthShallow);
  waterBody = mix(waterBody, deepCol, depthDeep);

  // Modulate base luminance gently with sky mood & storm dim
  float dayLift = mix(1.0, 0.28, uNightFactor) + uLightningFlash * 0.45;
  waterBody *= dayLift;

  // Sky reflection (Fresnel — restrained so turquoise->sapphire water body dominates calm midday view!)
  vec3 R = reflect(-V, N);
  float rUp = clamp(R.y, 0.0, 1.0);
  vec3 skyRefl = mix(uHorizonColor, uZenithColor, pow(rUp, 0.62));
  vec3 col = mix(waterBody, skyRefl, clamp(0.12 + fresnel * 0.56, 0.0, 0.72));

  // Sun & moon specular glitter track
  vec3 L = normalize(mix(uSunDir, uMoonDir, smoothstep(0.45, 0.85, uNightFactor)));
  vec3 H = normalize(L + V);
  float specBroad = pow(max(dot(N, H), 0.0), 42.0) * (0.28 + 0.35 * (1.0 - uNightFactor));
  float specSharp = pow(max(dot(N, H), 0.0), 200.0) * (0.95 + uChop * 0.35);
  vec3 glintColor = mix(uSunColor, vec3(0.76, 0.86, 1.0), smoothstep(0.45, 0.85, uNightFactor));
  col += glintColor * (specBroad + specSharp) * (0.7 + uLightningFlash * 0.8);

  // Subtle warm amber reflections on water around Porto Sol pier lanterns at night/dusk
  if (uLanternGlow > 0.01 && abs(vWorldPos.z - 73.0) < 20.0 && vWorldPos.x > 572.0 && vWorldPos.x < 636.0) {
    float zFade = exp(-pow((abs(vWorldPos.z - 73.0) - 3.6) / 4.2, 2.0));
    float xWave = 0.55 + 0.45 * sin((vWorldPos.x - 576.0) * 0.68);
    float ripple = 0.65 + 0.35 * sin(vWorldPos.x * 0.9 + vWorldPos.z * 1.4 - t * 2.2);
    col += vec3(1.0, 0.66, 0.28) * zFade * xWave * ripple * uLanternGlow * 0.42;
  }

  // Animated lapping white shore-foam bands along curved wet-sand contour
  float nFoam = valueNoise(vec2(vWorldPos.z * 0.22, t * 0.55));
  float swashOsc1 = 1.5 + sin(t * (1.15 + uChop * 0.55) + vWorldPos.z * 0.09) * 1.15;
  float swashOsc2 = 4.5 + sin(t * (0.95 + uChop * 0.45) + vWorldPos.z * 0.06 + 1.9) * 1.65;
  float band1 = exp(-pow((effShore - swashOsc1) / (0.65 + uChop * 0.32), 2.0));
  float band2 = exp(-pow((effShore - swashOsc2) / (0.85 + uChop * 0.38), 2.0)) * 0.62;
  float shoreContact = smoothstep(2.4, -0.2, effShore) * (1.0 - estuaryMouth * 0.75);
  float whitecaps = smoothstep(0.64, 0.93, vWaveCrest * (0.65 + nFoam * 0.6)) * smoothstep(0.42, 0.95, uChop) * 0.48;
  float foamMask = clamp((band1 + band2) * (0.48 + 0.72 * nFoam) + shoreContact * (0.68 + 0.32 * nFoam) + whitecaps, 0.0, 1.0);
  foamMask *= (1.0 - estuaryMouth * smoothstep(0.0, 14.0, shoreDist) * 0.45);
  vec3 foamCol = mix(vec3(0.92, 0.96, 0.98), vec3(0.56, 0.65, 0.76), uNightFactor * 0.72);
  foamCol += vec3(0.32, 0.38, 0.48) * uLightningFlash;
  col = mix(col, foamCol, foamMask * 0.88);

  col = min(col, vec3(1.32));

  // Match Three.js scene FogExp2 seamlessly at the horizon
  float viewDist = length(cameraPosition - vWorldPos);
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * viewDist * viewDist);
  col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

  float edgeAlpha = smoothstep(-2.4, 0.8, effShore);
  float alpha = mix(0.68, 0.99, smoothstep(0.0, 14.0, effShore));
  alpha = max(alpha, foamMask * 0.92);
  alpha *= edgeAlpha;

  gl_FragColor = vec4(col, alpha);
}
`;

const BEAM_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalV;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mv.xyz;
  vNormalV = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

const BEAM_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vNormalV;
varying vec3 vViewPos;
void main() {
  // Cone open tip is near y=+h/2 (vUv.y≈1), wide outer end near y=-h/2 (vUv.y≈0)
  float along = smoothstep(0.0, 0.85, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
  float edge = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 1.35);
  float alpha = along * edge * uOpacity;
  gl_FragColor = vec4(uColor, alpha);
}
`;

interface MooredBoatRig {
  group: THREE.Group;
  baseY: number;
  baseYaw: number;
  phaseOffset: number;
  cabinLightMat?: THREE.MeshStandardMaterial;
}

export class CoastalOcean3D {
  public readonly group: THREE.Group;

  private oceanTime = 0;
  private oceanMaterial: THREE.ShaderMaterial;
  private beamMaterial: THREE.ShaderMaterial;
  private lanternGlassMat: THREE.MeshStandardMaterial;
  private pierSignMat: THREE.MeshStandardMaterial | null = null;
  private lighthouseCoreMat: THREE.MeshStandardMaterial;
  private lighthouseWindowMat: THREE.MeshStandardMaterial;
  private beamPivot: THREE.Group;
  private pierLights: THREE.PointLight[] = [];
  private boats: MooredBoatRig[] = [];

  private trackedGeos: THREE.BufferGeometry[] = [];
  private trackedMats: THREE.Material[] = [];
  private trackedTexs: THREE.Texture[] = [];
  private trackedInstanced: THREE.InstancedMesh[] = [];

  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'PortoSolCoastalOcean3D';

    // Shared procedural textures (null-safe in headless Vitest Node runs)
    const sandTex = makeSandTextures();
    if (sandTex) {
      this.trackedTexs.push(sandTex.map, sandTex.bumpMap);
    }
    const plankTex = makePierPlankTextures();
    if (plankTex) {
      this.trackedTexs.push(plankTex.map, plankTex.bumpMap);
    }
    const signTex = makePierSignTexture();
    if (signTex) this.trackedTexs.push(signTex);
    const lighthouseTex = makeLighthouseStripeTexture();
    if (lighthouseTex) this.trackedTexs.push(lighthouseTex);

    // 1. Curving Sandy Beach & Rio da Serra Estuary Delta
    this.buildBeachRibbon(sandTex);

    // 2. Animated Coastal Ocean ShaderMaterial
    this.oceanMaterial = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: OCEAN_VERTEX_SHADER,
        fragmentShader: OCEAN_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: {
          uOceanTime: { value: 0 },
          uChop: { value: 0.22 },
          uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
          uSunColor: { value: new THREE.Color(0xfff1d4) },
          uMoonDir: { value: new THREE.Vector3(-0.3, 0.6, 0.4).normalize() },
          uZenithColor: { value: new THREE.Color(0x4a82bd) },
          uHorizonColor: { value: new THREE.Color(0x9bc8e8) },
          uFogColor: { value: new THREE.Color(0x9bc8e8) },
          uFogDensity: { value: 0.0022 },
          uNightFactor: { value: 0 },
          uLightningFlash: { value: 0 },
          uLanternGlow: { value: 0 },
        },
      }),
    );
    this.buildOceanSurface();

    // 3. Wooden Pier & Harbor ("Píer de Porto Sol")
    this.lanternGlassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffd796,
        emissive: 0xffa642,
        emissiveIntensity: 0.08,
        roughness: 0.25,
        metalness: 0.05,
      }),
    );
    this.buildWoodenPier(plankTex, signTex);

    // 4. Two Gently Bobbing Moored Boats
    this.boats.push(this.buildFishingBoat(602.0, 66.0, Math.PI * 0.5 + 0.04, 0.0));
    this.boats.push(this.buildSailboat(606.5, 80.2, -Math.PI * 0.5 + 0.08, 2.3));

    // 5. Coastal Lighthouse on Northern Headland
    this.lighthouseCoreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffe4a8,
        emissive: 0xffb347,
        emissiveIntensity: 0.12,
        roughness: 0.2,
      }),
    );
    this.lighthouseWindowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x6b8299,
        emissive: 0xffbc68,
        emissiveIntensity: 0.06,
        roughness: 0.35,
        metalness: 0.4,
      }),
    );
    this.beamMaterial = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: BEAM_VERTEX_SHADER,
        fragmentShader: BEAM_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: new THREE.Color(0xffcf78) },
          uOpacity: { value: 0.0 },
        },
      }),
    );
    this.beamPivot = this.buildLighthouse(lighthouseTex);

    // 6. Coastal Boulders, Driftwood, Dune Grass & Beach Umbrellas
    this.buildHeadlandBouldersAndProps();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.trackedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.trackedMats.push(m);
    return m;
  }

  private trackInst(mesh: THREE.InstancedMesh): THREE.InstancedMesh {
    this.trackedInstanced.push(mesh);
    return mesh;
  }

  private buildBeachRibbon(
    sandTex: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null,
  ): void {
    const zMin = -125;
    const zMax = 395;
    const zSegs = 104;
    const cols = 8;

    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    const cDry = new THREE.Color(0xf2e6cc);
    const cDamp = new THREE.Color(0xb29a74);
    const cBed = new THREE.Color(0x3f787d);
    const cGrassEdge = new THREE.Color(0x889965);
    const tmp = new THREE.Color();

    // Normalized offsets relative to coastLineX(z): [offsetX, baseY]
    const profile: ReadonlyArray<[number, number]> = [
      [-10.8, 0.045], // feathered grass tuck
      [-8.2, 0.13], // gentle upper dry berm
      [-4.8, 0.09], // dry wide beach pocket
      [-1.8, -0.05], // upper swash damp band
      [0.0, -0.22], // waterline
      [4.5, -0.45], // turquoise shallows
      [12.0, -0.92], // mid shelf
      [28.5, -1.85], // deep seabed
    ];

    for (let iz = 0; iz <= zSegs; iz += 1) {
      const z = zMin + (iz / zSegs) * (zMax - zMin);
      const coastX = coastLineX(z);
      // Smooth wide estuary depression across Rio da Serra mouth so river meets ocean with ZERO sand dam!
      const estDist = z - RIO_SERRA_MOUTH_Z;
      const estuaryDip = Math.exp(-(estDist * estDist) / (2 * 10.5 * 10.5));

      for (let ix = 0; ix < cols; ix += 1) {
        const [offX, baseY] = profile[ix]!;
        let wx = coastX + offX;
        // Clamp inner berm strictly clear of Porto Sol east sidewalk (571.0m) along pier zone
        if (ix === 0 && z >= 58 && z <= 88) {
          wx = Math.max(571.3, wx);
        }
        let y = baseY - estuaryDip * (ix <= 4 ? 0.62 : 0.35);
        // Subtle headland berm flare near north lighthouse & south bluff
        if (z < -20 && ix <= 2) {
          y += smoothstep(-20, -110, z) * 0.45;
        }
        if (z > 340 && ix <= 2) {
          y += smoothstep(340, 395, z) * 0.45;
        }
        positions.push(wx, y, z);
        uvs.push(wx * 0.12, z * 0.12);

        if (ix === 0) {
          tmp.copy(cGrassEdge).lerp(cDry, 0.35);
        } else if (y > 0.02) {
          tmp.copy(cDry);
        } else if (y > -0.28) {
          tmp.copy(cDamp).lerp(cDry, smoothstep(-0.28, 0.02, y) * 0.55);
        } else {
          tmp.copy(cBed).lerp(cDamp, smoothstep(-1.1, -0.28, y));
        }
        colors.push(tmp.r, tmp.g, tmp.b);
      }
    }

    for (let iz = 0; iz < zSegs; iz += 1) {
      for (let ix = 0; ix < cols - 1; ix += 1) {
        const a = iz * cols + ix;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        indices.push(a, c, d, a, d, b);
      }
    }

    const geo = this.trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: sandTex?.map ?? null,
        bumpMap: sandTex?.bumpMap ?? null,
        bumpScale: 0.04,
        roughness: 0.88,
        metalness: 0.0,
      }),
    );

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.group.add(mesh);
  }

  private buildOceanSurface(): void {
    const xSegs = 52;
    const zSegs = 64;
    const positions: number[] = [];
    const indices: number[] = [];

    // Non-linear X spacing concentrates wave triangles near the beach & pier while reaching 1280m horizon
    for (let iz = 0; iz <= zSegs; iz += 1) {
      const uz = iz / zSegs;
      const z = OCEAN_MIN_Z + uz * (OCEAN_MAX_Z - OCEAN_MIN_Z);
      for (let ix = 0; ix <= xSegs; ix += 1) {
        const ux = Math.pow(ix / xSegs, 1.85);
        const x = OCEAN_MIN_X + ux * (OCEAN_MAX_X - OCEAN_MIN_X);
        positions.push(x, PORTO_SOL_WATER_Y, z);
      }
    }

    const stride = xSegs + 1;
    for (let iz = 0; iz < zSegs; iz += 1) {
      for (let ix = 0; ix < xSegs; ix += 1) {
        const a = iz * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, d, a, d, b);
      }
    }

    const geo = this.trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const oceanMesh = new THREE.Mesh(geo, this.oceanMaterial);
    oceanMesh.name = 'PortoSolOceanSurface';
    oceanMesh.renderOrder = 2;
    this.group.add(oceanMesh);
  }

  private buildWoodenPier(
    plankTex: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } | null,
    signTex: THREE.CanvasTexture | null,
  ): void {
    const pierGroup = new THREE.Group();
    pierGroup.name = 'PortoSolPier';
    const cz = PORTO_SOL_PIER_CENTER_Z;
    const deckY = PORTO_SOL_PIER_DECK_Y;
    const w = PORTO_SOL_PIER_WIDTH;
    const rampStart = PORTO_SOL_PIER_START_X;
    const rampEnd = rampStart + 3.4;
    const mainEnd = PORTO_SOL_PIER_END_X;
    const tHeadStart = mainEnd - 8.2;
    const tHeadW = 12.2;

    const plankMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: plankTex ? 0xffffff : 0x9b7e5e,
        map: plankTex?.map ?? null,
        bumpMap: plankTex?.bumpMap ?? null,
        bumpScale: 0.045,
        roughness: 0.84,
        metalness: 0.02,
      }),
    );
    const pilingMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x524234,
        roughness: 0.92,
        metalness: 0.02,
      }),
    );
    const beamMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x695440,
        roughness: 0.88,
      }),
    );
    const ropeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xc2ab82,
        roughness: 0.96,
      }),
    );
    const ironMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x262c34,
        roughness: 0.45,
        metalness: 0.72,
      }),
    );
    const buoyRedMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xc8372d, roughness: 0.52 }),
    );
    const buoyWhiteMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.58 }),
    );

    // Timber approach ramp bridging highway_north_aurora_porto end up to pier deck seamlessly
    const rampLen = rampEnd - rampStart;
    const rampAngle = Math.atan2(deckY - 0.04, rampLen);
    const rampHyp = Math.hypot(rampLen, deckY - 0.04);
    const rampGeo = this.trackGeo(new THREE.BoxGeometry(rampHyp, 0.16, w + 0.5));
    const rampMesh = new THREE.Mesh(rampGeo, plankMat);
    rampMesh.position.set(rampStart + rampLen * 0.5, (deckY + 0.04) * 0.5 - 0.04, cz);
    rampMesh.rotation.z = rampAngle;
    rampMesh.receiveShadow = true;
    rampMesh.castShadow = true;
    pierGroup.add(rampMesh);

    // Main pier walkway deck
    const mainLen = tHeadStart - rampEnd;
    const mainGeo = this.trackGeo(new THREE.BoxGeometry(mainLen, 0.18, w));
    if (plankTex) {
      const u = mainGeo.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < u.count; i += 1) {
        u.setXY(i, u.getX(i) * (mainLen / 3.2), u.getY(i) * (w / 3.2));
      }
    }
    const mainDeck = new THREE.Mesh(mainGeo, plankMat);
    mainDeck.position.set(rampEnd + mainLen * 0.5, deckY - 0.09, cz);
    mainDeck.receiveShadow = true;
    mainDeck.castShadow = true;
    pierGroup.add(mainDeck);

    // Widened T-head fishing/harbor platform
    const tLen = mainEnd - tHeadStart;
    const tGeo = this.trackGeo(new THREE.BoxGeometry(tLen, 0.2, tHeadW));
    const tDeck = new THREE.Mesh(tGeo, plankMat);
    tDeck.position.set(tHeadStart + tLen * 0.5, deckY - 0.1, cz);
    tDeck.receiveShadow = true;
    tDeck.castShadow = true;
    pierGroup.add(tDeck);

    // Side edge stringers & curb rails
    const curbGeo = this.trackGeo(new THREE.BoxGeometry(mainLen + 0.2, 0.14, 0.22));
    for (const side of [-1, 1] as const) {
      const curb = new THREE.Mesh(curbGeo, beamMat);
      curb.position.set(rampEnd + mainLen * 0.5, deckY + 0.05, cz + side * (w * 0.5 - 0.14));
      curb.receiveShadow = true;
      pierGroup.add(curb);
    }

    // Barnacled timber pilings (InstancedMesh)
    const pilingPositions: Array<{ x: number; z: number; h: number }> = [];
    for (let x = rampEnd + 0.6; x <= tHeadStart; x += 4.6) {
      pilingPositions.push({ x, z: cz - w * 0.46, h: 3.05 });
      pilingPositions.push({ x, z: cz + w * 0.46, h: 3.05 });
    }
    for (let x = tHeadStart + 1.0; x <= mainEnd - 0.4; x += 3.4) {
      pilingPositions.push({ x, z: cz - tHeadW * 0.47, h: 3.05 });
      pilingPositions.push({ x, z: cz + tHeadW * 0.47, h: 3.05 });
    }
    // Outer end rail posts on T-head
    pilingPositions.push({ x: mainEnd - 0.4, z: cz - 2.2, h: 3.05 });
    pilingPositions.push({ x: mainEnd - 0.4, z: cz + 2.2, h: 3.05 });

    const pilingGeo = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.21, 1.0, 9));
    const pilingInst = this.trackInst(
      new THREE.InstancedMesh(pilingGeo, pilingMat, pilingPositions.length),
    );
    pilingInst.castShadow = true;
    pilingInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < pilingPositions.length; i += 1) {
      const p = pilingPositions[i]!;
      dummy.position.set(p.x, -1.85 + p.h * 0.5, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, p.h, 1);
      dummy.updateMatrix();
      pilingInst.setMatrixAt(i, dummy.matrix);
    }
    pilingInst.instanceMatrix.needsUpdate = true;
    pierGroup.add(pilingInst);

    // Timber cross-beams beneath deck
    const crossGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.26, w + 0.3));
    const crossCount = Math.floor((tHeadStart - rampEnd) / 4.6) + 1;
    const crossInst = this.trackInst(new THREE.InstancedMesh(crossGeo, beamMat, crossCount));
    for (let i = 0; i < crossCount; i += 1) {
      dummy.position.set(rampEnd + 0.6 + i * 4.6, deckY - 0.3, cz);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      crossInst.setMatrixAt(i, dummy.matrix);
    }
    crossInst.instanceMatrix.needsUpdate = true;
    pierGroup.add(crossInst);

    // Draped manila rope rails between adjacent side posts
    const ropePts: Array<[THREE.Vector3, THREE.Vector3]> = [];
    for (let x = rampEnd + 0.6; x + 4.6 <= tHeadStart + 0.2; x += 4.6) {
      for (const side of [-1, 1] as const) {
        const z = cz + side * w * 0.46;
        ropePts.push([new THREE.Vector3(x, deckY + 0.66, z), new THREE.Vector3(x + 4.6, deckY + 0.66, z)]);
      }
    }
    for (const [a, b] of ropePts) {
      const mid = a.clone().lerp(b, 0.5);
      mid.y -= 0.16;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const rGeo = this.trackGeo(new THREE.TubeGeometry(curve, 8, 0.032, 6, false));
      const rMesh = new THREE.Mesh(rGeo, ropeMat);
      pierGroup.add(rMesh);
    }

    // Pier entrance arch sign ("PIER DE PORTO SOL")
    const archX = rampEnd + 0.4;
    const archPostGeo = this.trackGeo(new THREE.CylinderGeometry(0.14, 0.17, 3.8, 8));
    for (const side of [-1, 1] as const) {
      const ap = new THREE.Mesh(archPostGeo, beamMat);
      ap.position.set(archX, deckY + 1.9, cz + side * (w * 0.5 - 0.12));
      ap.castShadow = true;
      pierGroup.add(ap);
    }
    const headerGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 1.0, w + 0.2));
    const headerMat = signTex
      ? this.trackMat(
          new THREE.MeshStandardMaterial({
            map: signTex,
            emissive: new THREE.Color(0xffe4b8),
            emissiveMap: signTex,
            emissiveIntensity: 0.08,
            roughness: 0.55,
          }),
        )
      : beamMat;
    if (signTex) {
      this.pierSignMat = headerMat;
    }
    const headerMesh = new THREE.Mesh(headerGeo, headerMat);
    headerMesh.position.set(archX, deckY + 3.55, cz);
    headerMesh.castShadow = true;
    pierGroup.add(headerMesh);

    // Warm arch beam downlight hoods highlighting the pier sign at night
    const hoodGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.08, 0.34));
    const hoodLensGeo = this.trackGeo(new THREE.PlaneGeometry(0.18, 0.26));
    for (const side of [-1, 1] as const) {
      const hz = cz + side * (w * 0.28);
      const hood = new THREE.Mesh(hoodGeo, ironMat);
      hood.position.set(archX - 0.22, deckY + 4.08, hz);
      pierGroup.add(hood);
      const lens = new THREE.Mesh(hoodLensGeo, this.lanternGlassMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(archX - 0.22, deckY + 4.038, hz);
      pierGroup.add(lens);
    }

    // Warm amber nautical harbor lantern posts
    const lanternPostGeo = this.trackGeo(new THREE.CylinderGeometry(0.06, 0.085, 2.35, 7));
    const lanternCapGeo = this.trackGeo(new THREE.ConeGeometry(0.24, 0.18, 6));
    const lanternBulbGeo = this.trackGeo(new THREE.CylinderGeometry(0.12, 0.1, 0.24, 6));
    const lanternXs = [rampEnd + 5.2, rampEnd + 14.4, rampEnd + 23.6, rampEnd + 32.8, mainEnd - 1.2];
    for (let i = 0; i < lanternXs.length; i += 1) {
      const lx = lanternXs[i]!;
      const zOff = i === lanternXs.length - 1 ? tHeadW * 0.47 : w * 0.46;
      for (const side of [-1, 1] as const) {
        const lz = cz + side * zOff;
        const post = new THREE.Mesh(lanternPostGeo, ironMat);
        post.position.set(lx, deckY + 1.95, lz);
        post.castShadow = true;
        pierGroup.add(post);

        const glass = new THREE.Mesh(lanternBulbGeo, this.lanternGlassMat);
        glass.position.set(lx, deckY + 3.22, lz);
        pierGroup.add(glass);

        const cap = new THREE.Mesh(lanternCapGeo, ironMat);
        cap.position.set(lx, deckY + 3.4, lz);
        pierGroup.add(cap);
      }
    }

    // Two soft non-shadow pooled PointLights casting warm amber sheen onto planks & boats at night
    for (const px of [rampEnd + 12.0, mainEnd - 4.0]) {
      const pl = new THREE.PointLight(0xffbd6b, 0, 24, 1.75);
      pl.position.set(px, deckY + 3.1, cz);
      pl.castShadow = false;
      pl.visible = false;
      pierGroup.add(pl);
      this.pierLights.push(pl);
    }

    // 4 slatted pier benches
    const benchSeatGeo = this.trackGeo(new THREE.BoxGeometry(1.7, 0.08, 0.52));
    const benchBackGeo = this.trackGeo(new THREE.BoxGeometry(1.7, 0.42, 0.07));
    const benchLegGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.45, 0.48));
    const benchCoords: Array<[number, number, number]> = [
      [rampEnd + 10.0, cz - 2.35, 0],
      [rampEnd + 22.0, cz + 2.35, Math.PI],
      [tHeadStart + 4.1, cz - 4.6, 0],
      [tHeadStart + 4.1, cz + 4.6, Math.PI],
    ];
    for (const [bx, bz, ry] of benchCoords) {
      const bg = new THREE.Group();
      bg.position.set(bx, deckY, bz);
      bg.rotation.y = ry;
      const seat = new THREE.Mesh(benchSeatGeo, plankMat);
      seat.position.y = 0.45;
      const back = new THREE.Mesh(benchBackGeo, plankMat);
      back.position.set(0, 0.72, -0.22);
      const legL = new THREE.Mesh(benchLegGeo, ironMat);
      legL.position.set(-0.68, 0.22, 0);
      const legR = new THREE.Mesh(benchLegGeo, ironMat);
      legR.position.set(0.68, 0.22, 0);
      bg.add(seat, back, legL, legR);
      pierGroup.add(bg);
    }

    // Red-and-white lifebuoy rings mounted near pier mid & T-head
    const buoyGeo = this.trackGeo(new THREE.TorusGeometry(0.32, 0.09, 8, 18));
    const stripeGeo = this.trackGeo(new THREE.TorusGeometry(0.32, 0.094, 8, 5, 0.75));
    for (const [bx, bz, ry] of [
      [rampEnd + 18.8, cz - w * 0.49, 0],
      [mainEnd - 0.6, cz + tHeadW * 0.47 - 0.24, Math.PI * 0.5],
    ] as const) {
      const ring = new THREE.Mesh(buoyGeo, buoyWhiteMat);
      ring.position.set(bx, deckY + 0.92, bz);
      ring.rotation.y = ry;
      for (let k = 0; k < 4; k += 1) {
        const arc = new THREE.Mesh(stripeGeo, buoyRedMat);
        arc.rotation.z = k * Math.PI * 0.5;
        ring.add(arc);
      }
      pierGroup.add(ring);
    }

    // Dock cleats & stacked wooden crates near T-head
    const cleatGeo = this.trackGeo(new THREE.BoxGeometry(0.55, 0.14, 0.12));
    for (const [cx, sz] of [
      [600.0, -1],
      [606.5, 1],
      [618.0, -1],
    ] as const) {
      const cl = new THREE.Mesh(cleatGeo, ironMat);
      cl.position.set(cx, deckY + 0.08, cz + sz * (w * 0.44));
      pierGroup.add(cl);
    }
    const crateGeo = this.trackGeo(new THREE.BoxGeometry(0.85, 0.68, 0.85));
    const crate1 = new THREE.Mesh(crateGeo, beamMat);
    crate1.position.set(mainEnd - 2.6, deckY + 0.34, cz - 4.0);
    crate1.rotation.y = 0.22;
    crate1.castShadow = true;
    const crate2 = new THREE.Mesh(crateGeo, plankMat);
    crate2.scale.setScalar(0.75);
    crate2.position.set(mainEnd - 1.75, deckY + 0.25, cz - 3.6);
    crate2.rotation.y = -0.35;
    pierGroup.add(crate1, crate2);

    this.group.add(pierGroup);
  }

  private buildFishingBoat(x: number, z: number, yaw: number, phaseOffset: number): MooredBoatRig {
    const boat = new THREE.Group();
    boat.position.set(x, PORTO_SOL_WATER_Y + 0.14, z);
    boat.rotation.y = yaw;

    const hullWhite = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xeee9dd, roughness: 0.56 }),
    );
    const navyTrim = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e4066, roughness: 0.52 }),
    );
    const woodMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x8b6240, roughness: 0.78 }),
    );
    const cabinLightMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7ea0ba,
        emissive: 0xffc670,
        emissiveIntensity: 0.06,
        roughness: 0.2,
        metalness: 0.35,
      }),
    );

    // Flared boat hull prism
    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, 3.6);
    hullShape.quadraticCurveTo(1.45, 2.0, 1.32, -2.5);
    hullShape.lineTo(1.05, -3.2);
    hullShape.lineTo(-1.05, -3.2);
    hullShape.lineTo(-1.32, -2.5);
    hullShape.quadraticCurveTo(-1.45, 2.0, 0, 3.6);

    const hullGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(hullShape, {
        depth: 0.96,
        bevelEnabled: true,
        bevelThickness: 0.12,
        bevelSize: 0.08,
        bevelSegments: 2,
      }),
    );
    hullGeo.rotateX(Math.PI / 2);
    hullGeo.translate(0, 0.52, 0);
    const hull = new THREE.Mesh(hullGeo, hullWhite);
    hull.castShadow = true;
    hull.receiveShadow = true;
    boat.add(hull);

    // Navy waterline gunwale stripe
    const stripeGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(hullShape, { depth: 0.2, bevelEnabled: false }),
    );
    stripeGeo.rotateX(Math.PI / 2);
    stripeGeo.scale(1.025, 1, 1.015);
    stripeGeo.translate(0, 0.38, 0);
    boat.add(new THREE.Mesh(stripeGeo, navyTrim));

    // Wheelhouse cabin + roof overhang + glowing windows
    const cabin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.55, 1.48, 2.0)), hullWhite);
    cabin.position.set(0, 1.24, -0.35);
    cabin.castShadow = true;
    boat.add(cabin);

    const roof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.75, 0.12, 2.25)), navyTrim);
    roof.position.set(0, 2.0, -0.32);
    boat.add(roof);

    const win = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.6, 0.44, 1.3)), cabinLightMat);
    win.position.set(0, 1.48, -0.05);
    boat.add(win);

    // Wooden aft mast & cross-boom
    const mast = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.05, 0.075, 3.8, 7)), woodMat);
    mast.position.set(0, 2.45, -1.55);
    boat.add(mast);
    const lamp = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.11, 8, 8)), this.lanternGlassMat);
    lamp.position.set(0, 4.35, -1.55);
    boat.add(lamp);

    this.group.add(boat);
    return { group: boat, baseY: boat.position.y, baseYaw: yaw, phaseOffset, cabinLightMat };
  }

  private buildSailboat(x: number, z: number, yaw: number, phaseOffset: number): MooredBoatRig {
    const boat = new THREE.Group();
    boat.position.set(x, PORTO_SOL_WATER_Y + 0.1, z);
    boat.rotation.y = yaw;

    const hullTeal = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x266575, roughness: 0.48 }),
    );
    const deckCream = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf2ece0, roughness: 0.62 }),
    );
    const aluMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xc8d2da, roughness: 0.32, metalness: 0.78 }),
    );
    const sailMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf7f1e3, roughness: 0.85, side: THREE.DoubleSide }),
    );

    const shape = new THREE.Shape();
    shape.moveTo(0, 3.4);
    shape.quadraticCurveTo(1.22, 1.2, 1.0, -2.5);
    shape.lineTo(0.68, -3.0);
    shape.lineTo(-0.68, -3.0);
    shape.lineTo(-1.0, -2.5);
    shape.quadraticCurveTo(-1.22, 1.2, 0, 3.4);

    const hullGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(shape, { depth: 0.76, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.06, bevelSegments: 2 }),
    );
    hullGeo.rotateX(Math.PI / 2);
    hullGeo.translate(0, 0.42, 0);
    const hull = new THREE.Mesh(hullGeo, hullTeal);
    hull.castShadow = true;
    boat.add(hull);

    const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.38, 0.46, 2.2)), deckCream);
    deck.position.set(0, 0.64, 0.2);
    boat.add(deck);

    // Tall sailboat mast, boom & furled cream mainsail
    const mast = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.045, 0.065, 6.8, 7)), aluMat);
    mast.position.set(0, 3.75, 0.3);
    mast.castShadow = true;
    boat.add(mast);

    const boom = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.038, 0.042, 3.1, 6)), aluMat);
    boom.rotation.x = Math.PI * 0.5;
    boom.position.set(0, 1.55, -1.25);
    boat.add(boom);

    const sail = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 2.95, 7)), sailMat);
    sail.rotation.x = Math.PI * 0.5;
    sail.position.set(0, 1.68, -1.25);
    boat.add(sail);

    // Little pennant flag
    const flag = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.02, 0.22, 0.55)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0xd96142, roughness: 0.7 })),
    );
    flag.position.set(0, 7.05, -0.25);
    boat.add(flag);

    this.group.add(boat);
    return { group: boat, baseY: boat.position.y, baseYaw: yaw, phaseOffset };
  }

  private buildLighthouse(stripeTex: THREE.CanvasTexture | null): THREE.Group {
    const lh = new THREE.Group();
    lh.name = 'PortoSolLighthouse';
    lh.position.set(LIGHTHOUSE_POS_X, 0, LIGHTHOUSE_POS_Z);

    const rockMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x62666b, roughness: 0.94 }),
    );
    const stoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xbcb5a8, roughness: 0.88 }),
    );
    const towerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: stripeTex ? 0xffffff : 0xb2322b,
        map: stripeTex,
        roughness: 0.76,
      }),
    );
    const ironMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x222932, roughness: 0.45, metalness: 0.72 }),
    );
    const copperMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b6e65, roughness: 0.55, metalness: 0.42 }),
    );

    // Sculpted watertight rocky headland promontory mound rising from sea floor (-1.8m) to +4.2m
    // Displace purely by spatial coordinates so non-indexed Dodecahedron shared corners never rip apart!
    const moundGeo = this.trackGeo(new THREE.DodecahedronGeometry(12.5, 1));
    moundGeo.scale(1.25, 0.48, 1.38);
    const mPos = moundGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < mPos.count; i += 1) {
      const vx = mPos.getX(i);
      const vy = mPos.getY(i);
      const vz = mPos.getZ(i);
      const n =
        0.96 +
        Math.sin(vx * 0.31 + vz * 0.27) * 0.065 +
        Math.cos(vy * 0.55 - vx * 0.22 + vz * 0.19) * 0.045;
      mPos.setXYZ(i, vx * n, Math.min(4.2, vy * (vy > 0 ? 0.92 : 1.0) * (0.97 + n * 0.04)), vz * n);
    }
    moundGeo.computeVertexNormals();
    const mound = new THREE.Mesh(moundGeo, rockMat);
    mound.name = 'PortoSolHeadlandMound';
    mound.position.set(-2.0, 0.35, 0);
    mound.receiveShadow = true;
    mound.castShadow = true;
    lh.add(mound);

    // Concrete masonry plinth foundation
    const baseY = 4.0;
    const plinth = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(4.2, 4.7, 1.8, 16)), stoneMat);
    plinth.position.y = baseY;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    lh.add(plinth);

    // Tapered red-and-white striped tower
    const towerH = 14.5;
    const tower = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(2.15, 3.35, towerH, 18)),
      towerMat,
    );
    tower.position.y = baseY + 0.9 + towerH * 0.5;
    tower.castShadow = true;
    tower.receiveShadow = true;
    lh.add(tower);

    // Small glowing porthole windows on tower
    const portGeo = this.trackGeo(new THREE.BoxGeometry(0.45, 0.72, 0.25));
    for (const [py, ang] of [
      [baseY + 4.5, 1.2],
      [baseY + 8.5, -0.5],
      [baseY + 12.0, 2.2],
    ] as const) {
      const win = new THREE.Mesh(portGeo, this.lighthouseWindowMat);
      const r = 3.05 - ((py - baseY) / towerH) * 0.95;
      win.position.set(Math.cos(ang) * r, py, Math.sin(ang) * r);
      win.rotation.y = -ang + Math.PI * 0.5;
      lh.add(win);
    }

    // Cantilevered gallery deck + perimeter railing
    const topY = baseY + 0.9 + towerH;
    const gallery = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(2.85, 2.35, 0.55, 16)), stoneMat);
    gallery.position.y = topY + 0.25;
    lh.add(gallery);
    const rail = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(2.72, 0.06, 6, 20)), ironMat);
    rail.rotation.x = Math.PI * 0.5;
    rail.position.y = topY + 1.1;
    lh.add(rail);

    // Glazed lantern room + warm Fresnel optic core + copper cupola dome
    const glassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xdbeeff,
        transparent: true,
        opacity: 0.42,
        roughness: 0.12,
        metalness: 0.3,
      }),
    );
    const room = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.75, 1.75, 2.35, 14)), glassMat);
    room.position.y = topY + 1.65;
    lh.add(room);

    const core = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.68, 12, 10)), this.lighthouseCoreMat);
    core.position.y = topY + 1.72;
    lh.add(core);

    const dome = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(1.9, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.52)),
      copperMat,
    );
    dome.position.y = topY + 2.8;
    lh.add(dome);
    const spire = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.05, 0.14, 1.8, 6)), ironMat);
    spire.position.y = topY + 5.1;
    lh.add(spire);

    // Twin rotating translucent amber light cones (hidden at clear noon, glowing softly at night/storm)
    const beamPivot = new THREE.Group();
    beamPivot.position.y = topY + 1.72;
    const beamLen = 58.0;
    const beamGeo = this.trackGeo(new THREE.ConeGeometry(8.5, beamLen, 16, 1, true));
    for (const dir of [-1, 1] as const) {
      const cone = new THREE.Mesh(beamGeo, this.beamMaterial);
      cone.rotation.z = dir * Math.PI * 0.5;
      cone.position.x = dir * (beamLen * 0.5 + 0.6);
      cone.renderOrder = 6;
      beamPivot.add(cone);
    }
    lh.add(beamPivot);

    this.group.add(lh);
    return beamPivot;
  }

  private buildHeadlandBouldersAndProps(): void {
    const rng = makeRng(6029);
    const dummy = new THREE.Object3D();

    // 1. Watertight coastal granite boulders framing north/south headlands & estuary delta (InstancedMesh)
    // Pure spatial displacement keeps every non-indexed Icosahedron corner stitched (zero wireframe cracking!)
    const boulderMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x6f7372, roughness: 0.93 }),
    );
    const boulderGeo = this.trackGeo(new THREE.IcosahedronGeometry(1.0, 1));
    const bPos = boulderGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < bPos.count; i += 1) {
      const vx = bPos.getX(i);
      const vy = bPos.getY(i);
      const vz = bPos.getZ(i);
      const j =
        0.92 +
        Math.sin(vx * 3.1 + vy * 2.4 + vz * 2.7) * 0.11 +
        Math.cos(vx * 4.7 - vz * 3.9) * 0.06;
      const jy = 0.78 + Math.sin(vx * 2.1 - vz * 2.9 + vy * 3.3) * 0.08;
      bPos.setXYZ(i, vx * j, vy * jy, vz * j);
    }
    boulderGeo.computeVertexNormals();

    const boulderTransforms: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];
    // Northern headland cluster near lighthouse
    for (let i = 0; i < 24; i += 1) {
      const z = -98 + rng() * 98;
      const x = coastLineX(z) - 2 + rng() * 34;
      const sc = 1.4 + rng() * 3.8;
      boulderTransforms.push({ x, y: -0.35 + rng() * 1.1, z, sx: sc * 1.15, sy: sc * 0.65, sz: sc, ry: rng() * Math.PI * 2 });
    }
    // Southern headland cluster
    for (let i = 0; i < 22; i += 1) {
      const z = 320 + rng() * 88;
      const x = coastLineX(z) - 1 + rng() * 32;
      const sc = 1.6 + rng() * 4.2;
      boulderTransforms.push({ x, y: -0.35 + rng() * 1.2, z, sx: sc * 1.1, sy: sc * 0.7, sz: sc * 1.15, ry: rng() * Math.PI * 2 });
    }
    // Scattered shoreline cobbles along estuary spits
    for (let i = 0; i < 8; i += 1) {
      const z = RIO_SERRA_MOUTH_Z + (i % 2 === 0 ? -1 : 1) * (10 + rng() * 16);
      const x = coastLineX(z) - 1.5 + rng() * 6;
      const sc = 0.75 + rng() * 1.25;
      boulderTransforms.push({ x, y: -0.1, z, sx: sc, sy: sc * 0.6, sz: sc, ry: rng() * Math.PI });
    }

    const boulderInst = this.trackInst(
      new THREE.InstancedMesh(boulderGeo, boulderMat, boulderTransforms.length),
    );
    boulderInst.name = 'PortoSolCoastalBoulders';
    boulderInst.castShadow = true;
    boulderInst.receiveShadow = true;
    for (let i = 0; i < boulderTransforms.length; i += 1) {
      const b = boulderTransforms[i]!;
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.ry, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      boulderInst.setMatrixAt(i, dummy.matrix);
    }
    boulderInst.instanceMatrix.needsUpdate = true;
    this.group.add(boulderInst);

    // 2. Bleached driftwood logs along high-tide berm
    const driftwoodMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x9b8c79, roughness: 0.94 }),
    );
    const driftGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 2.5, 6));
    driftGeo.rotateZ(Math.PI * 0.5);
    const driftZs = [16, 54, 96, 152, 208, 258];
    const driftInst = this.trackInst(new THREE.InstancedMesh(driftGeo, driftwoodMat, driftZs.length));
    for (let i = 0; i < driftZs.length; i += 1) {
      const z = driftZs[i]!;
      dummy.position.set(coastLineX(z) - 3.6 + rng() * 1.6, 0.14, z);
      dummy.rotation.set(0.03, rng() * Math.PI, 0.04);
      const sc = 0.8 + rng() * 0.6;
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      driftInst.setMatrixAt(i, dummy.matrix);
    }
    driftInst.instanceMatrix.needsUpdate = true;
    this.group.add(driftInst);

    // 3. Natural splayed multi-blade coastal dune grass clumps along upper dry berm
    const grassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.0,
        side: THREE.DoubleSide,
      }),
    );
    const bladeCount = 9;
    const segs = 3;
    const verts: number[] = [];
    const colors: number[] = [];
    const rootColor = new THREE.Color(0x4b6836);
    const tipColor = new THREE.Color(0x9fb86b);
    const tmpC = new THREE.Color();
    for (let b = 0; b < bladeCount; b += 1) {
      const az = (b * Math.PI * 2) / bladeCount + (b % 2) * 0.25;
      const cosA = Math.cos(az);
      const sinA = Math.sin(az);
      const perpX = -sinA;
      const perpZ = cosA;
      const h = 0.42 + (b % 3) * 0.14;
      const lean = 0.26 + ((b * 5) % 4) * 0.09;
      const baseOff = 0.04 + (b % 2) * 0.035;
      const baseW = 0.055;
      for (let s = 0; s < segs; s += 1) {
        const t0 = s / segs;
        const t1 = (s + 1) / segs;
        const r0 = baseOff + t0 * t0 * lean;
        const r1 = baseOff + t1 * t1 * lean;
        const y0 = t0 * h * (1 - 0.16 * t0);
        const y1 = t1 * h * (1 - 0.16 * t1);
        const w0 = baseW * (1 - t0 * 0.85);
        const w1 = baseW * (1 - t1 * 0.98);
        const l0x = cosA * r0 + perpX * w0;
        const l0z = sinA * r0 + perpZ * w0;
        const rr0x = cosA * r0 - perpX * w0;
        const rr0z = sinA * r0 - perpZ * w0;
        const l1x = cosA * r1 + perpX * w1;
        const l1z = sinA * r1 + perpZ * w1;
        const rr1x = cosA * r1 - perpX * w1;
        const rr1z = sinA * r1 - perpZ * w1;
        verts.push(
          l0x, y0, l0z,
          rr0x, y0, rr0z,
          l1x, y1, l1z,
          rr0x, y0, rr0z,
          rr1x, y1, rr1z,
          l1x, y1, l1z,
        );
        const c0 = tmpC.copy(rootColor).lerp(tipColor, t0);
        const rC0 = c0.r;
        const gC0 = c0.g;
        const bC0 = c0.b;
        const c1 = tmpC.copy(rootColor).lerp(tipColor, t1);
        const rC1 = c1.r;
        const gC1 = c1.g;
        const bC1 = c1.b;
        colors.push(
          rC0, gC0, bC0,
          rC0, gC0, bC0,
          rC1, gC1, bC1,
          rC0, gC0, bC0,
          rC1, gC1, bC1,
          rC1, gC1, bC1,
        );
      }
    }
    const tuftGeo = this.trackGeo(new THREE.BufferGeometry());
    tuftGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    tuftGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    tuftGeo.computeVertexNormals();
    const tuftZs: number[] = [];
    for (let z = -30; z <= 330; z += 7.5) {
      if (Math.abs(z - PORTO_SOL_PIER_CENTER_Z) < 9) continue;
      if (Math.abs(z - RIO_SERRA_MOUTH_Z) < 14) continue;
      tuftZs.push(z + rng() * 3.5);
    }
    const tuftInst = this.trackInst(new THREE.InstancedMesh(tuftGeo, grassMat, tuftZs.length));
    for (let i = 0; i < tuftZs.length; i += 1) {
      const z = tuftZs[i]!;
      dummy.position.set(coastLineX(z) - 7.6 + rng() * 1.6, 0.08, z);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      const sc = 0.85 + rng() * 0.65;
      dummy.scale.set(sc, sc * (0.85 + rng() * 0.45), sc);
      dummy.updateMatrix();
      tuftInst.setMatrixAt(i, dummy.matrix);
    }
    tuftInst.instanceMatrix.needsUpdate = true;
    this.group.add(tuftInst);

    // 4. 4 Tasteful colorful beach umbrellas & lounge chairs on wide sand pockets
    const poleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe3d8c4, roughness: 0.72 }),
    );
    const chairWoodMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xb79066, roughness: 0.8 }),
    );
    const umbrellaConfigs: ReadonlyArray<{ z: number; hexA: string; hexB: string; cushionHex: number }> = [
      { z: 32, hexA: '#c95342', hexB: '#f4efe6', cushionHex: 0xdf9f88 },
      { z: 49, hexA: '#2c6f8c', hexB: '#f4efe6', cushionHex: 0x89b7cb },
      { z: 102, hexA: '#d49a45', hexB: '#f7f2e8', cushionHex: 0xe8c88c },
      { z: 124, hexA: '#3f7e6c', hexB: '#f4efe6', cushionHex: 0x91bfb0 },
    ];
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.036, 0.04, 2.15, 7));
    const canopyGeo = this.trackGeo(new THREE.ConeGeometry(1.55, 0.48, 8, 1, true));
    const chairFrameGeo = this.trackGeo(new THREE.BoxGeometry(1.65, 0.08, 0.68));
    const chairBackGeo = this.trackGeo(new THREE.BoxGeometry(0.62, 0.08, 0.64));
    const chairLegGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.28, 0.62));

    for (let i = 0; i < umbrellaConfigs.length; i += 1) {
      const cfg = umbrellaConfigs[i]!;
      const ux = coastLineX(cfg.z) - 4.4;
      const set = new THREE.Group();
      set.position.set(ux, 0.11, cfg.z);

      const uTex = makeUmbrellaStripeTexture(cfg.hexA, cfg.hexB);
      if (uTex) this.trackedTexs.push(uTex);
      const canopyMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: uTex ? 0xffffff : cfg.cushionHex,
          map: uTex,
          roughness: 0.78,
          side: THREE.DoubleSide,
        }),
      );

      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 1.0;
      pole.rotation.z = 0.08;
      pole.castShadow = true;
      const canopy = new THREE.Mesh(canopyGeo, canopyMat);
      canopy.position.set(-0.08, 2.02, 0);
      canopy.rotation.z = 0.08;
      canopy.castShadow = true;
      set.add(pole, canopy);

      const cushMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: cfg.cushionHex, roughness: 0.85 }),
      );
      for (const dz of [-0.95, 0.95] as const) {
        const ch = new THREE.Group();
        ch.position.set(0.35, 0.24, dz);
        ch.rotation.y = dz > 0 ? -0.18 : 0.14;
        const base = new THREE.Mesh(chairFrameGeo, chairWoodMat);
        const cushion = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.52, 0.05, 0.6)), cushMat);
        cushion.position.y = 0.06;
        const back = new THREE.Mesh(chairBackGeo, cushMat);
        back.position.set(-0.78, 0.24, 0);
        back.rotation.z = -0.68;
        const leg1 = new THREE.Mesh(chairLegGeo, chairWoodMat);
        leg1.position.set(-0.55, -0.12, 0);
        const leg2 = new THREE.Mesh(chairLegGeo, chairWoodMat);
        leg2.position.set(0.55, -0.12, 0);
        ch.add(base, cushion, back, leg1, leg2);
        set.add(ch);
      }

      this.group.add(set);
    }
  }

  public getOceanTime(): number {
    return this.oceanTime;
  }

  public getLighthouseBeamAngle(): number {
    return this.beamPivot.rotation.y;
  }

  public getBoatTransforms(): ReadonlyArray<{ y: number; pitch: number; roll: number }> {
    return this.boats.map((b) => ({
      y: b.group.position.y,
      pitch: b.group.rotation.x,
      roll: b.group.rotation.z,
    }));
  }

  /**
   * Advances ocean waves, moored boats, and lighthouse beam ONLY when `!paused` (`INV-SIM-01`),
   * and synchronizes sky reflections, fog, lantern glow, and storm chop cleanly.
   */
  public update(
    dt: number,
    paused: boolean,
    skyMood: SkyMood,
    weatherKind: WeatherKind,
    lightningFlash: number,
  ): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    if (!paused) {
      this.oceanTime += safeDt;
    }

    const chop = resolveOceanChop(weatherKind);
    const u = this.oceanMaterial.uniforms;
    u.uOceanTime!.value = this.oceanTime;
    u.uChop!.value = chop;
    (u.uSunDir!.value as THREE.Vector3).copy(skyMood.sunDir);
    (u.uSunColor!.value as THREE.Color).copy(skyMood.sunLightColor);
    (u.uMoonDir!.value as THREE.Vector3).copy(skyMood.moonDir);
    (u.uZenithColor!.value as THREE.Color).copy(skyMood.zenithColor);
    (u.uHorizonColor!.value as THREE.Color).copy(skyMood.horizonColor);
    (u.uFogColor!.value as THREE.Color).copy(skyMood.fogColor);
    u.uFogDensity!.value = skyMood.fogDensity;
    u.uNightFactor!.value = skyMood.nightFactor;
    u.uLightningFlash!.value = lightningFlash;

    const lanternGlow = clamp01(
      Math.max(
        skyMood.nightFactor,
        skyMood.duskFactor * 0.85,
        skyMood.dawnFactor * 0.55,
        weatherKind === 'storm' ? 0.9 : weatherKind === 'rain' ? 0.45 : 0,
      ),
    );
    u.uLanternGlow!.value = lanternGlow;

    // Warm HDR harbor lanterns, pier sign & lighthouse core (kept well below 1.65 bloom threshold)
    this.lanternGlassMat.emissiveIntensity = 0.08 + lanternGlow * 1.48;
    if (this.pierSignMat) {
      this.pierSignMat.emissiveIntensity = 0.08 + lanternGlow * 1.15;
    }
    for (const pl of this.pierLights) {
      pl.visible = lanternGlow > 0.08;
      pl.intensity = lanternGlow * 3.6;
    }

    this.lighthouseCoreMat.emissiveIntensity = 0.14 + lanternGlow * 1.65;
    this.lighthouseWindowMat.emissiveIntensity = 0.04 + lanternGlow * 1.15;
    this.beamPivot.rotation.y = this.oceanTime * 0.48;
    const beamOpacity = lanternGlow > 0.15 ? clamp01((lanternGlow - 0.15) * 0.28) : 0.0;
    this.beamMaterial.uniforms.uOpacity!.value = beamOpacity;

    // Bobbing moored boats driven strictly by oceanTime (frozen on pause!)
    for (const boat of this.boats) {
      const p = this.oceanTime * (1.25 + chop * 0.65) + boat.phaseOffset;
      const heave = Math.sin(p) * (0.045 + chop * 0.1);
      const pitch = Math.sin(p * 0.85 + 0.6) * (0.02 + chop * 0.045);
      const roll = Math.cos(p * 1.1 + 1.4) * (0.03 + chop * 0.065);
      boat.group.position.y = boat.baseY + heave;
      boat.group.rotation.x = pitch;
      boat.group.rotation.z = roll;
      if (boat.cabinLightMat) {
        boat.cabinLightMat.emissiveIntensity = 0.06 + lanternGlow * 1.15;
      }
    }
  }

  public dispose(): void {
    this.group.parent?.remove(this.group);
    for (const inst of this.trackedInstanced) {
      inst.dispose();
    }
    this.trackedInstanced.length = 0;
    for (const g of this.trackedGeos) {
      g.dispose();
    }
    this.trackedGeos.length = 0;
    for (const m of this.trackedMats) {
      m.dispose();
    }
    this.trackedMats.length = 0;
    for (const t of this.trackedTexs) {
      t.dispose();
    }
    this.trackedTexs.length = 0;
    this.pierLights.length = 0;
    this.boats.length = 0;
  }
}
