import * as THREE from 'three';
import { CHUNK_SIZE, Chunk, WeatherKind, chunkKey } from '@precious/core';
import type { SkyMood } from './skyDome3d';
import { TILE_WORLD_SIZE } from './worldCoords';
import { generatePuddleMaskTexture } from './worldTextures';

const MAX_LIGHT_UNIFORMS = 6;
const PUDDLE_ROAD_Y = 0.039;
const PUDDLE_SIDEWALK_Y = 0.147;
export const RAIN_MIN_CAM_DIST_DEFAULT = 1.05;
export const RAIN_MIN_CAM_DIST_FP_CAR = 2.1;

function hashInt(a: number, b: number, salt: number): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(salt, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const RAIN_VERT = /* glsl */ `
attribute vec3 aSeedPos;
attribute float aSpeed;
attribute float aLenScale;
attribute float aPhase;

uniform float uRainTime;
uniform vec3 uFocusPos;
uniform vec3 uBoxSize;
uniform vec3 uWindDir;
uniform float uBaseWidth;
uniform float uBaseLen;
uniform float uMinCamDist;

varying vec2 vUv;
varying vec3 vWorldPos;
varying float vAlphaSeed;

void main() {
  vUv = uv;
  vec3 fallDir = normalize(uWindDir);
  vec3 halfBox = uBoxSize * 0.5;
  vec3 moved = aSeedPos + fallDir * (uRainTime * aSpeed);
  vec3 center = vec3(
    uFocusPos.x + mod(moved.x - uFocusPos.x + halfBox.x, uBoxSize.x) - halfBox.x,
    mod(moved.y, uBoxSize.y),
    uFocusPos.z + mod(moved.z - uFocusPos.z + halfBox.z, uBoxSize.z) - halfBox.z
  );

  float camDist = length(cameraPosition - center);
  float nearFade = smoothstep(uMinCamDist, uMinCamDist + 0.9, camDist);
  if (nearFade < 0.005) {
    vWorldPos = center;
    vAlphaSeed = 0.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  vec3 toCam = normalize(cameraPosition - center);
  vec3 side = cross(fallDir, toCam);
  float sideLen = length(side);
  if (sideLen < 0.001) {
    side = vec3(1.0, 0.0, 0.0);
  } else {
    side /= sideLen;
  }

  float len = uBaseLen * aLenScale;
  float wid = uBaseWidth;
  vec3 worldPos = center + side * (position.x * wid) - fallDir * (position.y * len);
  vWorldPos = worldPos;
  vAlphaSeed = (0.65 + 0.35 * sin(aPhase * 6.2831)) * nearFade;

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const RAIN_FRAG = /* glsl */ `
uniform vec4 uStreetLights[6];
uniform float uRainOpacity;
uniform float uLightningFlash;
uniform float uNightFactor;

varying vec2 vUv;
varying vec3 vWorldPos;
varying float vAlphaSeed;

void main() {
  // Soft cylindrical ribbon cross-section + bright falling drop head & feathered tail
  float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
  edge = pow(max(edge, 0.0), 1.6);
  float along = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
  float head = smoothstep(0.0, 0.25, 1.0 - vUv.y);
  float alpha = edge * along * uRainOpacity * vAlphaSeed;
  if (alpha < 0.01) discard;

  vec3 coolCol = mix(vec3(0.76, 0.85, 0.96), vec3(0.50, 0.62, 0.82), uNightFactor);
  float lampGlow = 0.0;
  for (int i = 0; i < 6; i++) {
    if (uStreetLights[i].w > 0.5) {
      float d = distance(vWorldPos, uStreetLights[i].xyz);
      lampGlow = max(lampGlow, smoothstep(8.5, 0.8, d));
    }
  }
  vec3 warmCol = vec3(1.18, 0.86, 0.44);
  vec3 col = mix(coolCol, warmCol, lampGlow * 0.88);
  col += vec3(0.45, 0.55, 0.78) * uLightningFlash;
  col *= (0.85 + head * 0.35);

  gl_FragColor = vec4(col, alpha);
}
`;

const SPLASH_VERT = /* glsl */ `
attribute vec3 aSeedPos;
attribute float aPhase;
attribute float aScale;

uniform float uRainTime;
uniform vec3 uFocusPos;
uniform float uSpread;

varying vec2 vUv;
varying float vLife;

void main() {
  vUv = uv;
  float cycle = fract(uRainTime * 1.65 + aPhase);
  float stepIdx = floor(uRainTime * 1.65 + aPhase);
  float jx = fract(sin(stepIdx * 12.9898 + aPhase * 78.233) * 43758.5453) - 0.5;
  float jz = fract(sin(stepIdx * 93.9898 + aPhase * 31.713) * 24634.6345) - 0.5;

  float radius = (0.09 + cycle * 0.28) * aScale;
  vec3 center = vec3(
    uFocusPos.x + aSeedPos.x * uSpread + jx * 2.2,
    aSeedPos.y,
    uFocusPos.z + aSeedPos.z * uSpread + jz * 2.2
  );
  vec3 worldPos = center + vec3(position.x * radius, 0.0, position.z * radius);
  vLife = cycle;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const SPLASH_FRAG = /* glsl */ `
uniform float uOpacity;
uniform vec3 uColor;
varying vec2 vUv;
varying float vLife;

void main() {
  float d = length(vUv - 0.5) * 2.0;
  float ring = exp(-pow((d - vLife * 0.85) * 8.5, 2.0));
  float alpha = ring * (1.0 - vLife) * uOpacity;
  if (alpha < 0.015) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

const PUDDLE_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 wp = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
  #endif
  vec4 world = modelMatrix * wp;
  vWorldPos = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const PUDDLE_FRAG = /* glsl */ `
uniform sampler2D uPuddleMask;
uniform float uWetness;
uniform float uRainTime;
uniform float uRaining;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform float uLightningFlash;
uniform vec4 uStreetLights[6];
uniform vec3 uHeadlightPos;
uniform vec3 uHeadlightDir;
uniform float uHeadlightOn;

varying vec2 vUv;
varying vec3 vWorldPos;

float puddleHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float puddleNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(puddleHash(i), puddleHash(i + vec2(1.0, 0.0)), u.x),
    mix(puddleHash(i + vec2(0.0, 1.0)), puddleHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float rippleRing(vec2 wp, vec2 offset, float freq, float phase) {
  vec2 cell = floor(wp * freq + offset);
  vec2 local = fract(wp * freq + offset) - 0.5;
  float rnd = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
  float t = fract(uRainTime * 1.15 + rnd * 6.28 + phase);
  float dist = length(local);
  float ringR = t * 0.44;
  float band = exp(-pow((dist - ringR) * 20.0, 2.0));
  return band * (1.0 - t) * step(0.22, rnd);
}

void main() {
  float texMask = texture2D(uPuddleMask, vUv).a;
  // Break up repeated silhouettes organically in world space so edges melt into wet tarmac
  float nA = puddleNoise(vWorldPos.xz * 0.85 + vec2(4.2, -1.7));
  float nB = puddleNoise(vWorldPos.xz * 2.15 - vec2(2.3, 6.4));
  float organicNoise = nA * 0.65 + nB * 0.35;
  float eroded = texMask * mix(0.62, 1.24, organicNoise);
  float mask = smoothstep(0.18, 0.86, eroded);
  float puddleAlpha = mask * smoothstep(0.08, 0.90, uWetness);
  if (puddleAlpha < 0.02) discard;

  // Perturb normal via 3 deterministic animated raindrop ripple layers (frozen when paused!)
  float r1 = rippleRing(vWorldPos.xz, vec2(0.13, 0.47), 0.66, 0.0);
  float r2 = rippleRing(vWorldPos.xz, vec2(0.61, 0.23), 0.88, 0.37);
  float r3 = rippleRing(vWorldPos.xz, vec2(0.35, 0.82), 1.12, 0.71);
  float ripple = (r1 + r2 * 0.75 + r3 * 0.6) * uRaining;

  vec3 N = normalize(vec3((r1 - r2) * 0.28 * uRaining, 1.0, (r2 - r3) * 0.28 * uRaining));
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 R = reflect(-V, N);
  float ndv = max(dot(N, V), 0.0);
  float fresnel = mix(0.08, 0.58, pow(1.0 - ndv, 3.4));

  // Keep wet sky reflection dark/glossy like real night tarmac (no milky grey rims!)
  vec3 refl = mix(uSkyHorizon, uSkyZenith, clamp(R.y * 1.45, 0.0, 1.0)) * 0.40;
  refl += vec3(0.45, 0.56, 0.82) * uLightningFlash * 0.48;

  // Warm streetlamp specular reflections
  for (int i = 0; i < 6; i++) {
    if (uStreetLights[i].w > 0.5) {
      vec3 toL = uStreetLights[i].xyz - vWorldPos;
      float d = length(toL);
      if (d < 16.0 && d > 0.05) {
        vec3 L = toL / d;
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 48.0);
        float att = smoothstep(16.0, 1.6, d);
        refl += vec3(1.25, 0.82, 0.32) * spec * att * 0.72;
      }
    }
  }

  // Player headlight specular streak on wet puddles ahead
  if (uHeadlightOn > 0.5) {
    vec3 toP = vWorldPos - uHeadlightPos;
    float proj = dot(toP.xz, uHeadlightDir.xz);
    if (proj > 0.5 && proj < 24.0) {
      vec2 sideVec = toP.xz - uHeadlightDir.xz * proj;
      float beamW = smoothstep(2.4 + proj * 0.14, 0.0, length(sideVec));
      float beamL = smoothstep(24.0, 2.0, proj);
      refl += vec3(1.18, 1.06, 0.84) * beamW * beamL * 0.48;
    }
  }

  vec3 baseDark = vec3(0.024, 0.032, 0.044);
  vec3 rippleHighlight = vec3(0.56, 0.70, 0.90) * ripple * 0.22 * smoothstep(0.15, 0.65, mask);
  vec3 col = mix(baseDark, refl, fresnel) + rippleHighlight;

  // Feather edge opacity smoothly into asphalt with zero bright outer band
  float edgeFade = smoothstep(0.0, 0.55, mask);
  float outAlpha = clamp(puddleAlpha * edgeFade * (0.28 + fresnel * 0.48), 0.0, 0.68);
  gl_FragColor = vec4(col, outAlpha);
}
`;

export interface PuddlePlacement {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleZ: number;
  rotY: number;
  source: 'core' | 'rain';
}

/**
 * Computes deterministic puddle decals for a chunk, consuming core `chunk.decals` (`'puddle'`)
 * plus safe extra rain-only puddles kept strictly away from curb/bridge seams.
 */
export function collectChunkPuddles(chunk: Chunk): PuddlePlacement[] {
  const out: PuddlePlacement[] = [];
  const usedTiles = new Set<string>();

  const tileAt = (lx: number, ly: number): string | undefined => {
    if (lx < 0 || ly < 0 || lx >= CHUNK_SIZE || ly >= CHUNK_SIZE) return undefined;
    return chunk.tiles[ly * CHUNK_SIZE + lx];
  };

  // 1) Existing deterministic core puddles
  for (const dec of chunk.decals) {
    if (dec.kind !== 'puddle') continue;
    const lx = dec.tx - chunk.cx * CHUNK_SIZE;
    const ly = dec.ty - chunk.cy * CHUNK_SIZE;
    const kind = tileAt(lx, ly);
    if (kind !== 'road' && kind !== 'sidewalk') continue;
    const key = `${dec.tx},${dec.ty}`;
    usedTiles.add(key);
    const r = hashInt(dec.tx, dec.ty, (dec.variant ?? 0) + 11);
    const isRoad = kind === 'road';
    out.push({
      x: dec.tx * TILE_WORLD_SIZE + (hashInt(dec.tx, dec.ty, 3) - 0.5) * 0.35,
      y: isRoad ? PUDDLE_ROAD_Y : PUDDLE_SIDEWALK_Y,
      z: dec.ty * TILE_WORLD_SIZE + (hashInt(dec.tx, dec.ty, 7) - 0.5) * 0.35,
      scaleX: isRoad ? 1.85 + r * 1.15 : 1.2 + r * 0.65,
      scaleZ: isRoad ? 1.35 + hashInt(dec.tx, dec.ty, 19) * 0.85 : 0.95 + hashInt(dec.tx, dec.ty, 23) * 0.5,
      rotY: hashInt(dec.tx, dec.ty, 29) * Math.PI * 2,
      source: 'core',
    });
  }

  // 2) Deterministic rain-only puddles staying >= 0.7m clear of curb/edge transitions
  for (let ly = 1; ly < CHUNK_SIZE - 1; ly += 1) {
    for (let lx = 1; lx < CHUNK_SIZE - 1; lx += 1) {
      const tx = chunk.cx * CHUNK_SIZE + lx;
      const ty = chunk.cy * CHUNK_SIZE + ly;
      const key = `${tx},${ty}`;
      if (usedTiles.has(key)) continue;
      const kind = tileAt(lx, ly);
      if (kind !== 'road' && kind !== 'sidewalk') continue;

      const roll = hashInt(tx, ty, 701);
      const chance = kind === 'road' ? 0.09 : 0.045;
      if (roll > chance) continue;

      // Keep clear of curbs & building doors/bridges
      const n = tileAt(lx, ly - 1);
      const s = tileAt(lx, ly + 1);
      const e = tileAt(lx + 1, ly);
      const w = tileAt(lx - 1, ly);
      const sameNeighbors =
        (n === kind ? 1 : 0) + (s === kind ? 1 : 0) + (e === kind ? 1 : 0) + (w === kind ? 1 : 0);
      if (sameNeighbors < 3) continue;

      const isRoad = kind === 'road';
      out.push({
        x: tx * TILE_WORLD_SIZE + (hashInt(tx, ty, 709) - 0.5) * 0.25,
        y: isRoad ? PUDDLE_ROAD_Y : PUDDLE_SIDEWALK_Y,
        z: ty * TILE_WORLD_SIZE + (hashInt(tx, ty, 719) - 0.5) * 0.25,
        scaleX: isRoad ? 1.7 + hashInt(tx, ty, 727) * 1.25 : 1.1 + hashInt(tx, ty, 733) * 0.55,
        scaleZ: isRoad ? 1.25 + hashInt(tx, ty, 739) * 0.9 : 0.9 + hashInt(tx, ty, 743) * 0.42,
        rotY: hashInt(tx, ty, 751) * Math.PI * 2,
        source: 'rain',
      });
    }
  }

  return out;
}

function createRainLayerMesh(
  count: number,
  boxSize: [number, number, number],
  baseWidth: number,
  baseLen: number,
  seedOffset: number,
  renderOrder: number,
): { mesh: THREE.Mesh; uniforms: Record<string, THREE.IUniform> } {
  const baseGeo = new THREE.PlaneGeometry(1, 1);
  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.index = baseGeo.index;
  instGeo.setAttribute('position', baseGeo.getAttribute('position'));
  instGeo.setAttribute('uv', baseGeo.getAttribute('uv'));
  instGeo.instanceCount = count;

  const seedPos = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  const lenScales = new Float32Array(count);
  const phases = new Float32Array(count);

  let s = (9187 + seedOffset * 131) >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };

  for (let i = 0; i < count; i += 1) {
    seedPos[i * 3] = (rand() - 0.5) * boxSize[0];
    seedPos[i * 3 + 1] = rand() * boxSize[1];
    seedPos[i * 3 + 2] = (rand() - 0.5) * boxSize[2];
    speeds[i] = 16 + rand() * 9;
    lenScales[i] = 0.78 + rand() * 0.52;
    phases[i] = rand();
  }

  instGeo.setAttribute('aSeedPos', new THREE.InstancedBufferAttribute(seedPos, 3));
  instGeo.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speeds, 1));
  instGeo.setAttribute('aLenScale', new THREE.InstancedBufferAttribute(lenScales, 1));
  instGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  baseGeo.dispose();

  const streetLights: THREE.Vector4[] = [];
  for (let i = 0; i < MAX_LIGHT_UNIFORMS; i += 1) {
    streetLights.push(new THREE.Vector4(0, 0, 0, 0));
  }

  const uniforms: Record<string, THREE.IUniform> = {
    uRainTime: { value: 0 },
    uFocusPos: { value: new THREE.Vector3() },
    uBoxSize: { value: new THREE.Vector3(boxSize[0], boxSize[1], boxSize[2]) },
    uWindDir: { value: new THREE.Vector3(-0.14, -1.0, 0.06) },
    uBaseWidth: { value: baseWidth },
    uBaseLen: { value: baseLen },
    uMinCamDist: { value: RAIN_MIN_CAM_DIST_DEFAULT },
    uStreetLights: { value: streetLights },
    uRainOpacity: { value: 0.28 },
    uLightningFlash: { value: 0 },
    uNightFactor: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: RAIN_VERT,
    fragmentShader: RAIN_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });

  const mesh = new THREE.Mesh(instGeo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  mesh.visible = false;
  return { mesh, uniforms };
}

export class WetWeather3D {
  public readonly group: THREE.Group;

  private readonly rainNear: { mesh: THREE.Mesh; uniforms: Record<string, THREE.IUniform> };
  private readonly rainFar: { mesh: THREE.Mesh; uniforms: Record<string, THREE.IUniform> };
  private readonly splashMesh: THREE.Mesh;
  private readonly splashUniforms: Record<string, THREE.IUniform>;
  private readonly puddleGroup: THREE.Group;
  private readonly puddleGeo: THREE.PlaneGeometry;
  private readonly puddleMat: THREE.ShaderMaterial;
  private readonly puddleUniforms: Record<string, THREE.IUniform>;
  private readonly puddleTex: THREE.Texture;
  private readonly chunkPuddles = new Map<string, THREE.InstancedMesh>();
  private readonly dummy = new THREE.Object3D();

  private wetness = 0;
  private lastWeatherKind: WeatherKind | null = null;
  private lastFocusX = Number.NaN;
  private lastFocusZ = Number.NaN;

  constructor(scene: THREE.Scene, isMobile: boolean) {
    this.group = new THREE.Group();
    this.group.name = 'PreciousWetWeather';

    this.rainNear = createRainLayerMesh(
      isMobile ? 220 : 420,
      [24, 16, 24],
      0.024,
      1.28,
      1,
      20,
    );
    this.rainFar = createRainLayerMesh(
      isMobile ? 160 : 280,
      [46, 22, 46],
      0.018,
      1.68,
      2,
      19,
    );
    this.group.add(this.rainFar.mesh, this.rainNear.mesh);

    // GPU ground rain splash rings around focus point
    const splashCount = isMobile ? 42 : 76;
    const baseQuad = new THREE.PlaneGeometry(1, 1);
    baseQuad.rotateX(-Math.PI / 2);
    const sGeo = new THREE.InstancedBufferGeometry();
    sGeo.index = baseQuad.index;
    sGeo.setAttribute('position', baseQuad.getAttribute('position'));
    sGeo.setAttribute('uv', baseQuad.getAttribute('uv'));
    sGeo.instanceCount = splashCount;
    const sSeed = new Float32Array(splashCount * 3);
    const sPhase = new Float32Array(splashCount);
    const sScale = new Float32Array(splashCount);
    let ss = 5501;
    const sRand = () => {
      ss = (Math.imul(ss, 1664525) + 1013904223) >>> 0;
      return ss / 4294967296;
    };
    for (let i = 0; i < splashCount; i += 1) {
      sSeed[i * 3] = sRand() - 0.5;
      sSeed[i * 3 + 1] = sRand() > 0.35 ? 0.055 : 0.155;
      sSeed[i * 3 + 2] = sRand() - 0.5;
      sPhase[i] = sRand();
      sScale[i] = 0.75 + sRand() * 0.65;
    }
    sGeo.setAttribute('aSeedPos', new THREE.InstancedBufferAttribute(sSeed, 3));
    sGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(sPhase, 1));
    sGeo.setAttribute('aScale', new THREE.InstancedBufferAttribute(sScale, 1));
    baseQuad.dispose();

    this.splashUniforms = {
      uRainTime: { value: 0 },
      uFocusPos: { value: new THREE.Vector3() },
      uSpread: { value: isMobile ? 22 : 30 },
      uOpacity: { value: 0.42 },
      uColor: { value: new THREE.Color(0xcde2fa) },
    };
    const splashMat = new THREE.ShaderMaterial({
      uniforms: this.splashUniforms,
      vertexShader: SPLASH_VERT,
      fragmentShader: SPLASH_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.splashMesh = new THREE.Mesh(sGeo, splashMat);
    this.splashMesh.frustumCulled = false;
    this.splashMesh.visible = false;
    this.group.add(this.splashMesh);

    // Deterministic organic puddles with Fresnel sky/lamp reflection + concentric ripples
    this.puddleGroup = new THREE.Group();
    this.puddleGroup.name = 'PreciousPuddles';
    this.group.add(this.puddleGroup);

    this.puddleGeo = new THREE.PlaneGeometry(1, 1);
    this.puddleGeo.rotateX(-Math.PI / 2);
    this.puddleGeo.userData.shared = true;

    if (typeof document !== 'undefined') {
      this.puddleTex = generatePuddleMaskTexture();
    } else {
      const data = new Uint8Array([255, 255, 255, 180]);
      const dt = new THREE.DataTexture(data, 1, 1);
      dt.needsUpdate = true;
      this.puddleTex = dt;
    }
    this.puddleTex.userData.shared = true;

    const pLights: THREE.Vector4[] = [];
    for (let i = 0; i < MAX_LIGHT_UNIFORMS; i += 1) {
      pLights.push(new THREE.Vector4(0, 0, 0, 0));
    }
    this.puddleUniforms = {
      uPuddleMask: { value: this.puddleTex },
      uWetness: { value: 0 },
      uRainTime: { value: 0 },
      uRaining: { value: 0 },
      uSkyZenith: { value: new THREE.Color(0x2264ba) },
      uSkyHorizon: { value: new THREE.Color(0x94c6e8) },
      uLightningFlash: { value: 0 },
      uStreetLights: { value: pLights },
      uHeadlightPos: { value: new THREE.Vector3() },
      uHeadlightDir: { value: new THREE.Vector3(1, 0, 0) },
      uHeadlightOn: { value: 0 },
    };
    this.puddleMat = new THREE.ShaderMaterial({
      uniforms: this.puddleUniforms,
      vertexShader: PUDDLE_VERT,
      fragmentShader: PUDDLE_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.puddleMat.userData.shared = true;

    scene.add(this.group);
  }

  public getWetness(): number {
    return this.wetness;
  }

  public getPuddleChunkCount(): number {
    return this.chunkPuddles.size;
  }

  public getRainMinCamDist(): number {
    return Number(this.rainNear.uniforms.uMinCamDist?.value ?? RAIN_MIN_CAM_DIST_DEFAULT);
  }

  public getRainVertexShader(): string {
    return (this.rainNear.mesh.material as THREE.ShaderMaterial).vertexShader;
  }

  public setWetnessImmediate(w: number): void {
    this.wetness = Math.max(0, Math.min(1, w));
    this.puddleUniforms.uWetness!.value = this.wetness;
    this.puddleGroup.visible = this.wetness > 0.02;
  }

  public syncChunks(chunks: ReadonlyArray<Chunk>): void {
    const needed = new Set<string>();
    for (const chunk of chunks) {
      const key = chunkKey(chunk.cx, chunk.cy);
      needed.add(key);
      if (this.chunkPuddles.has(key)) continue;

      const placements = collectChunkPuddles(chunk);
      if (placements.length === 0) continue;

      const inst = new THREE.InstancedMesh(this.puddleGeo, this.puddleMat, placements.length);
      inst.frustumCulled = false;
      inst.renderOrder = 3;
      for (let i = 0; i < placements.length; i += 1) {
        const p = placements[i]!;
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(0, p.rotY, 0);
        this.dummy.scale.set(p.scaleX, 1, p.scaleZ);
        this.dummy.updateMatrix();
        inst.setMatrixAt(i, this.dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.puddleGroup.add(inst);
      this.chunkPuddles.set(key, inst);
    }

    for (const [key, inst] of this.chunkPuddles.entries()) {
      if (!needed.has(key)) {
        this.puddleGroup.remove(inst);
        inst.dispose();
        this.chunkPuddles.delete(key);
      }
    }
  }

  public update(params: {
    weatherKind: WeatherKind;
    weatherIntensity: number;
    simTime: number;
    dt: number;
    paused: boolean;
    isIndoors: boolean;
    isFpCar?: boolean;
    focusX: number;
    focusZ: number;
    skyMood: SkyMood;
    lightningFlash: number;
    streetLights?: ReadonlyArray<{ x: number; y: number; z: number }>;
    carHeadlights?: { x: number; y: number; z: number; heading: number; on: boolean };
  }): number {
    const {
      weatherKind,
      weatherIntensity,
      simTime,
      dt,
      paused,
      isIndoors,
      focusX,
      focusZ,
      skyMood,
      lightningFlash,
    } = params;
    const isWetWeather = weatherKind === 'rain' || weatherKind === 'storm';
    const targetWetness = isWetWeather ? Math.max(0.75, Math.min(1, 0.72 + weatherIntensity * 0.28)) : 0;

    const focusJump =
      Number.isFinite(this.lastFocusX) && Number.isFinite(this.lastFocusZ)
        ? Math.hypot(focusX - this.lastFocusX, focusZ - this.lastFocusZ)
        : Infinity;
    this.lastFocusX = focusX;
    this.lastFocusZ = focusZ;

    const weatherChanged = this.lastWeatherKind !== null && this.lastWeatherKind !== weatherKind;
    if (this.lastWeatherKind === null || focusJump > 30 || (paused && weatherChanged)) {
      this.wetness = targetWetness;
    } else if (!paused) {
      const rate = targetWetness > this.wetness ? 0.85 : 0.35;
      this.wetness += (targetWetness - this.wetness) * Math.min(1, dt * rate);
      if (Math.abs(targetWetness - this.wetness) < 0.005) {
        this.wetness = targetWetness;
      }
    }
    this.lastWeatherKind = weatherKind;

    const raining = isWetWeather && !isIndoors;
    this.rainNear.mesh.visible = raining;
    this.rainFar.mesh.visible = raining;
    this.splashMesh.visible = raining;

    const isStorm = weatherKind === 'storm';
    const windX = isStorm ? -0.32 : -0.14;
    const windZ = isStorm ? 0.14 : 0.06;
    const nearOpacity = (isStorm ? 0.36 : 0.24) * (0.72 + weatherIntensity * 0.28);
    const farOpacity = nearOpacity * 0.62;

    const lights = params.streetLights ?? [];
    const nearArr = this.rainNear.uniforms.uStreetLights!.value as THREE.Vector4[];
    const farArr = this.rainFar.uniforms.uStreetLights!.value as THREE.Vector4[];
    const pudArr = this.puddleUniforms.uStreetLights!.value as THREE.Vector4[];
    const lightsOn = skyMood.nightFactor > 0.25 || skyMood.duskFactor > 0.25 || isWetWeather;

    for (let i = 0; i < MAX_LIGHT_UNIFORMS; i += 1) {
      const sl = lights[i];
      if (lightsOn && sl) {
        nearArr[i]!.set(sl.x, sl.y, sl.z, 1);
        farArr[i]!.set(sl.x, sl.y, sl.z, 1);
        pudArr[i]!.set(sl.x, sl.y, sl.z, 1);
      } else {
        nearArr[i]!.set(0, 0, 0, 0);
        farArr[i]!.set(0, 0, 0, 0);
        pudArr[i]!.set(0, 0, 0, 0);
      }
    }

    for (const [layer, op] of [
      [this.rainNear, nearOpacity],
      [this.rainFar, farOpacity],
    ] as const) {
      layer.uniforms.uRainTime!.value = simTime;
      (layer.uniforms.uFocusPos!.value as THREE.Vector3).set(focusX, 0.2, focusZ);
      (layer.uniforms.uWindDir!.value as THREE.Vector3).set(windX, -1.0, windZ);
      layer.uniforms.uMinCamDist!.value = params.isFpCar
        ? RAIN_MIN_CAM_DIST_FP_CAR
        : RAIN_MIN_CAM_DIST_DEFAULT;
      layer.uniforms.uRainOpacity!.value = op;
      layer.uniforms.uLightningFlash!.value = lightningFlash;
      layer.uniforms.uNightFactor!.value = skyMood.nightFactor;
    }

    this.splashUniforms.uRainTime!.value = simTime;
    (this.splashUniforms.uFocusPos!.value as THREE.Vector3).set(focusX, 0, focusZ);
    this.splashUniforms.uOpacity!.value = isStorm ? 0.48 : 0.34;
    (this.splashUniforms.uColor!.value as THREE.Color)
      .setHex(0xcde2fa)
      .lerp(skyMood.horizonColor, 0.28);

    // Puddle shader uniforms
    this.puddleGroup.visible = this.wetness > 0.02;
    this.puddleUniforms.uWetness!.value = this.wetness;
    this.puddleUniforms.uRainTime!.value = simTime;
    this.puddleUniforms.uRaining!.value = isWetWeather ? 1 : 0;
    (this.puddleUniforms.uSkyZenith!.value as THREE.Color).copy(skyMood.zenithColor);
    (this.puddleUniforms.uSkyHorizon!.value as THREE.Color).copy(skyMood.horizonColor);
    this.puddleUniforms.uLightningFlash!.value = lightningFlash;

    const hl = params.carHeadlights;
    if (hl && hl.on) {
      this.puddleUniforms.uHeadlightOn!.value = 1;
      (this.puddleUniforms.uHeadlightPos!.value as THREE.Vector3).set(hl.x, hl.y, hl.z);
      (this.puddleUniforms.uHeadlightDir!.value as THREE.Vector3).set(
        Math.cos(hl.heading),
        0,
        Math.sin(hl.heading),
      );
    } else {
      this.puddleUniforms.uHeadlightOn!.value = 0;
    }

    return this.wetness;
  }

  public dispose(scene?: THREE.Scene | null): void {
    if (scene) {
      scene.remove(this.group);
    }
    this.rainNear.mesh.geometry.dispose();
    (this.rainNear.mesh.material as THREE.Material).dispose();
    this.rainFar.mesh.geometry.dispose();
    (this.rainFar.mesh.material as THREE.Material).dispose();
    this.splashMesh.geometry.dispose();
    (this.splashMesh.material as THREE.Material).dispose();
    for (const inst of this.chunkPuddles.values()) {
      this.puddleGroup.remove(inst);
      inst.dispose();
    }
    this.chunkPuddles.clear();
    this.puddleGeo.dispose();
    this.puddleMat.dispose();
    this.puddleTex.dispose();
  }
}
