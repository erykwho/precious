import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp01, smoothstep } from './mathUtils';
import type {
  BodyBuild,
  FacialHairStyle,
  FoodItemId,
  GlassesStyle,
  HairStyle,
} from '@precious/core';

export type CharacterLod = 1 | 2;

export const HEAD_RADIUS_X = 0.104;
export const HEAD_RADIUS_Y = 0.118;
export const HEAD_RADIUS_Z = 0.088;

export const BUILD_WIDTH_SCALE: Record<BodyBuild, number> = {
  slim: 0.89,
  average: 1.0,
  broad: 1.14,
};

export const BUILD_HEAD_SCALE: Record<BodyBuild, [number, number, number]> = {
  slim: [0.97, 1.0, 0.94],
  average: [1.0, 1.0, 1.0],
  broad: [1.03, 1.01, 1.06],
};

export const SHOULDER_OFFSET_Z: Record<BodyBuild, number> = {
  slim: 0.168,
  average: 0.186,
  broad: 0.208,
};

/** Exact joint offsets in bodyPivot space (feet bottom strictly at y = 0.00m). */
export const RIG_DIMS = {
  pelvisY: 0.9,
  hipOffsetY: -0.02,
  hipOffsetZBase: 0.088,
  thighLen: 0.4,
  shinLen: 0.395,
  ankleToSole: 0.085, // 0.90 - 0.02 - 0.40 - 0.395 - 0.085 = 0.000m
  torsoOffsetY: 0.075,
  shoulderOffsetY: 0.375,
  upperArmLen: 0.29,
  forearmLen: 0.255,
  headOffsetX: 0.008,
  headOffsetY: 0.625, // Eyes sit around 0.90 + 0.075 + 0.625 + 0.018 = 1.618m (~FIRST_PERSON_BASE_EYE_HEIGHT = 1.62m)
} as const;

/**
 * Normalizes geometries to non-indexed { position, normal, uv } and merges them safely.
 * Disposes intermediate temporary inputs when `disposeInputs` is true.
 */
export function mergeNormalizedGeometries(
  inputs: THREE.BufferGeometry[],
  disposeInputs = true,
): THREE.BufferGeometry {
  if (inputs.length === 0) {
    return new THREE.BufferGeometry();
  }
  const normalized: THREE.BufferGeometry[] = [];
  for (const raw of inputs) {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }
    normalized.push(g);
    if (disposeInputs) raw.dispose();
  }
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    throw new Error('Failed to merge normalized character geometries');
  }
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

// clamp01 and smoothstep imported from ./mathUtils

/**
 * Shared cranial contour math used by the skull, all 8 hairstyles, eyebrows, eyelids,
 * facial hair, and glasses so every head accessory conforms seamlessly with zero gaps.
 *
 * Local frame: +X = front (face), +Y = crown up, +Z = right ear, -Z = left ear.
 * `phi` in [0, PI] from +Y crown down to -Y chin base.
 * `theta` in [-PI, PI] azimuth around Y from +X face front.
 */
export function skullSurfacePoint(
  phi: number,
  theta: number,
  radialOffset = 0,
  build: BodyBuild = 'average',
  out = new THREE.Vector3(),
): THREE.Vector3 {
  const sinP = Math.sin(phi);
  const cosP = Math.cos(phi);
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  const nx = sinP * cosT;
  const ny = cosP;
  const nz = sinP * sinT;

  const frontMask = smoothstep(-0.15, 0.72, nx);
  const backMask = smoothstep(0.05, -0.75, nx);
  const sideMask = Math.abs(nz);

  let x = nx * HEAD_RADIUS_X;
  let y = ny * HEAD_RADIUS_Y;
  let z = nz * HEAD_RADIUS_Z;

  // Fuller back cranium (occiput)
  x -= backMask * smoothstep(-0.35, 0.45, ny) * 0.008;

  // Gently flatter forehead plane
  x -= frontMask * smoothstep(0.32, 0.78, ny) * 0.004;

  // Taper jaw/mandible downward and forward to sculpted chin
  const jawBand = smoothstep(0.12, -0.82, ny);
  const chinBand = smoothstep(-0.48, -0.96, ny);
  const widthTaper = 1 - jawBand * (0.14 + 0.24 * frontMask) - chinBand * 0.14 * frontMask;
  z *= widthTaper;

  // Subtle mandibular angle fullness
  const jawCorner =
    smoothstep(-0.55, -0.22, ny) *
    (1 - smoothstep(-0.12, 0.14, ny)) *
    smoothstep(-0.22, 0.28, nx) *
    (1 - smoothstep(0.55, 0.88, nx)) *
    sideMask;
  z += Math.sign(nz) * jawCorner * 0.0045;

  // Chin prominence forward & slightly down
  const chinTip =
    smoothstep(-0.55, -0.94, ny) *
    smoothstep(0.28, 0.9, nx) *
    (1 - smoothstep(0.2, 0.65, sideMask));
  x += chinTip * 0.014;
  y -= chinTip * 0.005;

  // Cheekbones (zygomatic arch)
  const cheek =
    smoothstep(-0.28, 0.0, ny) *
    (1 - smoothstep(0.05, 0.28, ny)) *
    smoothstep(0.18, 0.75, nx) *
    smoothstep(0.25, 0.62, sideMask) *
    (1 - smoothstep(0.75, 0.98, sideMask));
  x += cheek * 0.0045;
  z += Math.sign(nz) * cheek * 0.004;

  // Slight temple plane flatness
  const temple =
    smoothstep(0.06, 0.3, ny) *
    (1 - smoothstep(0.45, 0.75, ny)) *
    smoothstep(-0.1, 0.35, nx) *
    smoothstep(0.65, 0.95, sideMask);
  z -= Math.sign(nz) * temple * 0.003;

  // Brow ridge
  const brow =
    smoothstep(0.16, 0.29, ny) *
    (1 - smoothstep(0.32, 0.48, ny)) *
    smoothstep(0.45, 0.92, nx) *
    (1 - smoothstep(0.48, 0.82, sideMask));
  x += brow * 0.0065;

  // Recessed eye sockets (so eyeballs sit naturally inside head contour)
  const socketY = smoothstep(0.01, 0.12, ny) * (1 - smoothstep(0.16, 0.26, ny));
  const socketZ =
    smoothstep(0.16, 0.32, sideMask) * (1 - smoothstep(0.48, 0.66, sideMask));
  const socket = socketY * socketZ * smoothstep(0.55, 0.9, nx);
  x -= socket * 0.0095;

  if (radialOffset !== 0) {
    x += nx * radialOffset;
    y += ny * radialOffset;
    z += nz * radialOffset;
  }

  const [sx, sy, sz] = BUILD_HEAD_SCALE[build];
  return out.set(x * sx, y * sy, z * sz);
}

/**
 * Generates a parametric grid surface over the skull contour (phi, theta).
 * Used for seamless cranium patches, hair shells, buzz cut, stubble, and contoured beard.
 */
function buildSkullPatchGeometry(options: {
  phiMin: number;
  phiMax: number;
  thetaMin: number;
  thetaMax: number;
  phiSegs: number;
  thetaSegs: number;
  build: BodyBuild;
  offsetFn: (phi: number, theta: number, u: number, v: number) => number;
  maskFn?: (phi: number, theta: number, u: number, v: number) => boolean;
  extraShiftFn?: (phi: number, theta: number, u: number, v: number, target: THREE.Vector3) => void;
}): THREE.BufferGeometry {
  const {
    phiMin,
    phiMax,
    thetaMin,
    thetaMax,
    phiSegs,
    thetaSegs,
    build,
    offsetFn,
    maskFn,
    extraShiftFn,
  } = options;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();

  const cols = thetaSegs + 1;
  for (let iy = 0; iy <= phiSegs; iy += 1) {
    const v = iy / phiSegs;
    const phi = phiMin + (phiMax - phiMin) * v;
    for (let ix = 0; ix <= thetaSegs; ix += 1) {
      const u = ix / thetaSegs;
      const theta = thetaMin + (thetaMax - thetaMin) * u;
      const off = offsetFn(phi, theta, u, v);
      skullSurfacePoint(phi, theta, off, build, p);
      if (extraShiftFn) extraShiftFn(phi, theta, u, v, p);
      positions.push(p.x, p.y, p.z);
      uvs.push(u, 1 - v);
    }
  }

  for (let iy = 0; iy < phiSegs; iy += 1) {
    for (let ix = 0; ix < thetaSegs; ix += 1) {
      const vMid = (iy + 0.5) / phiSegs;
      const uMid = (ix + 0.5) / thetaSegs;
      const phiMid = phiMin + (phiMax - phiMin) * vMid;
      const thetaMid = thetaMin + (thetaMax - thetaMin) * uMid;
      if (maskFn && !maskFn(phiMid, thetaMid, uMid, vMid)) continue;

      const a = iy * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      // Right-handed outward winding for +X=cos(theta), +Z=sin(theta), +Y=cos(phi):
      // Tangent dTheta = (-sinT, 0, cosT), Tangent dPhi = (cosP*cosT, -sinP, cosP*sinT)
      // dTheta x dPhi points outward -> (a, b, c) and (b, d, c)
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds sculpted full head (cranium + nose bridge/tip/nostrils + curved ears L/R) in 1 draw call.
 */
export function buildSculptedHeadGeometry(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
  const phiSegs = lod === 1 ? 12 : 8;
  const thetaSegs = lod === 1 ? 16 : 10;
  const parts: THREE.BufferGeometry[] = [];

  // Main cranium shell
  const cranium = buildSkullPatchGeometry({
    phiMin: 0.02,
    phiMax: Math.PI - 0.02,
    thetaMin: -Math.PI,
    thetaMax: Math.PI,
    phiSegs,
    thetaSegs,
    build,
    offsetFn: () => 0,
  });
  parts.push(cranium);

  const [sx, sy, sz] = BUILD_HEAD_SCALE[build];

  const pinUv = (geo: THREE.BufferGeometry, u: number, v: number) => {
    const uv = geo.getAttribute('uv');
    if (!uv) return;
    for (let i = 0; i < uv.count; i += 1) {
      uv.setXY(i, u, v);
    }
    uv.needsUpdate = true;
  };

  // Sculpted nose bridge + tip + nostril wings (pinned to warm highlight center u=0.5, v=0.49)
  const bridge = new THREE.CylinderGeometry(0.011 * sz, 0.016 * sz, 0.058 * sy, lod === 1 ? 6 : 5);
  bridge.scale(1.15, 1, 0.85);
  bridge.rotateZ(0.32); // Tilted outward toward +X at bottom
  bridge.translate(0.104 * sx, -0.008 * sy, 0);
  pinUv(bridge, 0.5, 0.49);
  parts.push(bridge);

  const noseTip = new THREE.SphereGeometry(0.0155 * sz, lod === 1 ? 7 : 5, lod === 1 ? 5 : 4);
  noseTip.scale(1.12, 0.88, 0.96);
  noseTip.translate(0.118 * sx, -0.028 * sy, 0);
  pinUv(noseTip, 0.5, 0.49);
  parts.push(noseTip);

  if (lod === 1) {
    for (const side of [-1, 1]) {
      const nostril = new THREE.SphereGeometry(0.0095 * sz, 5, 4);
      nostril.scale(0.95, 0.72, 0.9);
      nostril.translate(0.108 * sx, -0.032 * sy, side * 0.0125 * sz);
      pinUv(nostril, 0.08, 0.5);
      parts.push(nostril);
    }
  }

  // Sculpted outer ears L/R with curved helix rim recessed flush against skull (clean neutral skin UV)
  for (const side of [-1, 1]) {
    const earZ = side * (HEAD_RADIUS_Z * sz - 0.003);
    const ear = new THREE.SphereGeometry(0.02, lod === 1 ? 6 : 5, lod === 1 ? 5 : 4);
    ear.scale(0.58, 1.24, 0.28);
    ear.rotateY(side * -0.18);
    ear.rotateX(side * 0.1);
    ear.translate(-0.008 * sx, -0.002 * sy, earZ);
    pinUv(ear, 0.08, 0.5);
    parts.push(ear);

    const helix = new THREE.TorusGeometry(0.0155, 0.0042, 4, lod === 1 ? 7 : 5, Math.PI * 1.18);
    helix.rotateZ(Math.PI * 0.38);
    helix.scale(0.76, 1.18, 0.65);
    helix.rotateY(side * -0.16);
    helix.translate(-0.01 * sx, 0.001 * sy, earZ + side * 0.002);
    pinUv(helix, 0.08, 0.5);
    parts.push(helix);
  }

  return mergeNormalizedGeometries(parts);
}

/**
 * Returns exact left/right eye center positions in head local space.
 */
export function getEyePositions(build: BodyBuild): { left: THREE.Vector3; right: THREE.Vector3 } {
  const left = skullSurfacePoint(Math.PI * 0.448, -0.39, -0.005, build);
  const right = skullSurfacePoint(Math.PI * 0.448, 0.39, -0.005, build);
  return { left, right };
}

/**
 * Forward-facing planar-UV eyeball sphere (radius 0.0165m) so iris/pupil stay razor-sharp.
 */
export function buildEyeballGeometry(lod: CharacterLod): THREE.BufferGeometry {
  const r = 0.0155;
  const g = new THREE.SphereGeometry(r, lod === 1 ? 8 : 6, lod === 1 ? 6 : 5);
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (x >= 0) {
      uv.setXY(i, clamp01(0.5 + (z / r) * 0.46), clamp01(0.5 + (y / r) * 0.46));
    } else {
      uv.setXY(i, 0.05, 0.5);
    }
  }
  uv.needsUpdate = true;
  return g;
}

export function buildEyelidGeometry(): THREE.BufferGeometry {
  // Upper hemisphere lid oriented over +X front of eyeball with a subtle sculpted upper lash-line ridge.
  const lid = new THREE.SphereGeometry(0.0169, 7, 4, Math.PI * 0.55, Math.PI * 0.9, 0, Math.PI * 0.5);
  const lashRidge = new THREE.TorusGeometry(0.0172, 0.0014, 4, 8, Math.PI * 0.62);
  lashRidge.rotateX(Math.PI / 2);
  lashRidge.rotateY(Math.PI * 0.31);
  lashRidge.translate(0, 0.001, 0);
  return mergeNormalizedGeometries([lid, lashRidge]);
}

function buildTaperedCurveTube(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  radialSegments: number,
  radiusAt: (t: number) => number,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(segments, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const n = new THREE.Vector3();
  const b = new THREE.Vector3();

  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    curve.getPointAt(t, pt);
    n.copy(frames.normals[i]!);
    b.copy(frames.binormals[i]!);
    const r = radiusAt(t);
    for (let j = 0; j <= radialSegments; j += 1) {
      const v = j / radialSegments;
      const ang = v * Math.PI * 2;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      positions.push(
        pt.x + r * (cos * n.x + sin * b.x),
        pt.y + r * (cos * n.y + sin * b.y),
        pt.z + r * (cos * n.z + sin * b.z),
      );
      uvs.push(t, v);
    }
  }

  const stride = radialSegments + 1;
  for (let i = 0; i < segments; i += 1) {
    for (let j = 0; j < radialSegments; j += 1) {
      const a = i * stride + j;
      const c = a + stride;
      indices.push(a, c, a + 1, c, c + 1, a + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildEyebrowsGeometry(build: BodyBuild): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 4; i += 1) {
      const t = i / 4;
      const theta = side * (0.20 + t * 0.42);
      const arch = Math.sin(t * Math.PI) * 0.055;
      const phi = Math.PI * 0.39 - arch;
      pts.push(skullSurfacePoint(phi, theta, 0.0045, build));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    // Feathered medial head curving cleanly into a fine tapered temple tail
    parts.push(
      buildTaperedCurveTube(curve, 8, 4, (t) =>
        Math.max(0.002, 0.0056 * (1 - 0.56 * t * t) + Math.sin(t * Math.PI) * 0.0007),
      ),
    );
  }
  return mergeNormalizedGeometries(parts);
}

export function buildLipsGeometry(build: BodyBuild): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const upperPts: THREE.Vector3[] = [];
  const lowerPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 6; i += 1) {
    const t = i / 6;
    const u = (t - 0.5) * 2; // -1..1
    const theta = u * 0.25;
    const cupidsBow = Math.abs(u) < 0.28 ? -0.002 * (1 - Math.abs(u) / 0.28) : 0;
    upperPts.push(skullSurfacePoint(Math.PI * 0.655, theta, 0.0042, build).add(new THREE.Vector3(0, cupidsBow, 0)));
    lowerPts.push(skullSurfacePoint(Math.PI * 0.688, theta, 0.0038, build));
  }
  parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(upperPts), 5, 0.0042, 4, false));
  parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lowerPts), 5, 0.0052, 4, false));
  return mergeNormalizedGeometries(parts);
}

/**
 * Deterministic tiny pseudo-random generator for curly hair puffs.
 */
function seededRand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds organic skull-conformed hair geometry for all 8 HairStyles (1 draw call each).
 * Returns null for 'bald'.
 */
export function buildHairGeometry(
  style: HairStyle,
  build: BodyBuild,
  lod: CharacterLod,
): THREE.BufferGeometry | null {
  if (style === 'bald') return null;

  const phiSegs = lod === 1 ? 9 : 7;
  const thetaSegs = lod === 1 ? 12 : 9;
  const [sx, sy, sz] = BUILD_HEAD_SCALE[build];

  // Helper hairline boundary (higher on forehead +X, lower on nape -X, carved around ears ±PI/2)
  const isInsideHairline = (
    phi: number,
    theta: number,
    foreheadPhi: number,
    napePhi: number,
    sideEarLift: number,
  ): boolean => {
    const absT = Math.abs(theta);
    // 0 at front forehead (+X), 1 at back nape (-X)
    const backFrac = smoothstep(0.45, Math.PI - 0.3, absT);
    // Slight temple indent around front corners
    const templeDip = Math.exp(-((absT - 1.15) ** 2) / 0.14) * sideEarLift;
    const earNotch = Math.exp(-((absT - Math.PI * 0.5) ** 2) / 0.08) * 0.24;
    const limit =
      foreheadPhi + (napePhi - foreheadPhi) * backFrac + templeDip - earNotch;
    return phi <= limit;
  };

  if (style === 'buzz') {
    return buildSkullPatchGeometry({
      phiMin: 0.02,
      phiMax: Math.PI * 0.72,
      thetaMin: -Math.PI,
      thetaMax: Math.PI,
      phiSegs,
      thetaSegs,
      build,
      offsetFn: () => 0.004,
      maskFn: (phi, theta) => isInsideHairline(phi, theta, Math.PI * 0.28, Math.PI * 0.65, 0.08),
    });
  }

  if (style === 'short') {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(
      buildSkullPatchGeometry({
        phiMin: 0.02,
        phiMax: Math.PI * 0.76,
        thetaMin: -Math.PI,
        thetaMax: Math.PI,
        phiSegs,
        thetaSegs,
        build,
        offsetFn: (phi, theta) => {
          const frontLift = smoothstep(0.95, 0.0, Math.abs(theta)) * smoothstep(Math.PI * 0.4, 0.15, phi);
          const strandRidge = Math.sin(theta * 22) * 0.0022 * smoothstep(0.06, 0.24, phi);
          return 0.010 + frontLift * 0.009 + strandRidge;
        },
        maskFn: (phi, theta) => isInsideHairline(phi, theta, Math.PI * 0.27, Math.PI * 0.69, 0.16),
      }),
    );
    // Flatter sculpted brow-swept fringe tuft seated flush above brow
    const tuft = new THREE.SphereGeometry(0.054, lod === 1 ? 10 : 7, lod === 1 ? 8 : 6);
    tuft.scale(0.92 * sx, 0.30 * sy, 1.38 * sz);
    tuft.rotateZ(-0.28);
    tuft.translate(0.056 * sx, 0.091 * sy, 0.006 * sz);
    parts.push(tuft);
    // Tapered sideburns
    for (const side of [-1, 1]) {
      const sb = new THREE.CylinderGeometry(0.009, 0.005, 0.048, 6);
      sb.translate(0.026 * sx, -0.004 * sy, side * 0.086 * sz);
      parts.push(sb);
    }
    return mergeNormalizedGeometries(parts);
  }

  if (style === 'parted') {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(
      buildSkullPatchGeometry({
        phiMin: 0.02,
        phiMax: Math.PI * 0.76,
        thetaMin: -Math.PI,
        thetaMax: Math.PI,
        phiSegs,
        thetaSegs,
        build,
        offsetFn: (phi, theta) => {
          const partDist = Math.abs(theta + 0.34);
          const partGroove =
            smoothstep(0.0, 0.18, partDist) * 1.0 + (1 - smoothstep(0.0, 0.18, partDist)) * 0.32;
          const sweepVolume = theta > -0.34 && theta < 1.15 ? 0.012 : 0.007;
          const strandRidge = Math.sin((theta + 0.34) * 20) * 0.0022 * partGroove * smoothstep(0.06, 0.24, phi);
          return 0.0085 + sweepVolume * partGroove * (1 - smoothstep(0.55, 0.8, phi / Math.PI)) + strandRidge;
        },
        maskFn: (phi, theta) => isInsideHairline(phi, theta, Math.PI * 0.28, Math.PI * 0.7, 0.15),
      }),
    );
    // Sculpted brow-swept right wave crest seated flush with hairline
    const wave = new THREE.SphereGeometry(0.06, lod === 1 ? 10 : 7, lod === 1 ? 8 : 6);
    wave.scale(0.88 * sx, 0.32 * sy, 1.16 * sz);
    wave.rotateX(0.18);
    wave.rotateZ(-0.27);
    wave.translate(0.058 * sx, 0.089 * sy, 0.026 * sz);
    parts.push(wave);
    // Tapered left side sweep
    const leftWave = new THREE.SphereGeometry(0.043, 8, 6);
    leftWave.scale(0.9 * sx, 0.26 * sy, 0.78 * sz);
    leftWave.rotateX(-0.14);
    leftWave.rotateZ(-0.18);
    leftWave.translate(0.042 * sx, 0.084 * sy, -0.044 * sz);
    parts.push(leftWave);
    return mergeNormalizedGeometries(parts);
  }

  if (style === 'bob') {
    const parts: THREE.BufferGeometry[] = [];
    // Smooth crown hugging skull
    parts.push(
      buildSkullPatchGeometry({
        phiMin: 0.02,
        phiMax: Math.PI * 0.62,
        thetaMin: -Math.PI,
        thetaMax: Math.PI,
        phiSegs,
        thetaSegs,
        build,
        offsetFn: () => 0.014,
        maskFn: (phi, theta) => isInsideHairline(phi, theta, Math.PI * 0.31, Math.PI * 0.62, 0.1),
      }),
    );
    // Curved chin-length draped bob curtain wrapping back & sides (never a box!)
    const bobDrape = buildSkullPatchGeometry({
      phiMin: Math.PI * 0.34,
      phiMax: Math.PI * 0.88,
      thetaMin: -Math.PI,
      thetaMax: Math.PI,
      phiSegs: lod === 1 ? 10 : 7,
      thetaSegs,
      build,
      offsetFn: (_phi, _theta, _u, v) => 0.018 + Math.sin(v * Math.PI * 0.82) * 0.024 - v * 0.008,
      maskFn: (_phi, theta) => Math.abs(theta) > 0.78,
      extraShiftFn: (_phi, _theta, _u, v, target) => {
        target.y -= v * 0.035;
        target.x -= v * 0.01;
      },
    });
    // Single outward drape shell; getHairMat already uses DoubleSide (zero coplanar z-fighting)
    parts.push(bobDrape);
    // Angled side-swept bangs
    const bangsPts = [
      skullSurfacePoint(Math.PI * 0.25, -0.55, 0.018, build),
      skullSurfacePoint(Math.PI * 0.30, -0.1, 0.021, build),
      skullSurfacePoint(Math.PI * 0.33, 0.45, 0.019, build),
      skullSurfacePoint(Math.PI * 0.39, 0.82, 0.017, build),
    ];
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bangsPts), 10, 0.017, 6, false));
    return mergeNormalizedGeometries(parts);
  }

  if (style === 'bun') {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(
      buildSkullPatchGeometry({
        phiMin: 0.02,
        phiMax: Math.PI * 0.76,
        thetaMin: -Math.PI,
        thetaMax: Math.PI,
        phiSegs,
        thetaSegs,
        build,
        offsetFn: () => 0.009,
        maskFn: (phi, theta) => isInsideHairline(phi, theta, Math.PI * 0.26, Math.PI * 0.72, 0.08),
      }),
    );
    // Thin hair-tie band torus anchoring bun cleanly to crown
    const hairTie = new THREE.TorusGeometry(0.031, 0.0068, 5, 10);
    hairTie.rotateY(Math.PI / 2);
    hairTie.translate(-0.093 * sx, 0.044 * sy, 0);
    parts.push(hairTie);
    // Twisted sculpted chignon bun at occiput
    const bunCore = new THREE.SphereGeometry(0.052, lod === 1 ? 8 : 6, lod === 1 ? 6 : 5);
    bunCore.scale(0.95, 0.92, 1.02);
    bunCore.translate(-0.118 * sx, 0.044 * sy, 0);
    parts.push(bunCore);
    const bunTwist = new THREE.TorusGeometry(0.036, 0.0135, 5, 10);
    const twistPos = bunTwist.getAttribute('position');
    for (let i = 0; i < twistPos.count; i += 1) {
      const tx = twistPos.getX(i);
      const ty = twistPos.getY(i);
      const tz = twistPos.getZ(i);
      const ang = Math.atan2(ty, tx);
      const wave = 1 + Math.sin(ang * 3) * 0.08;
      twistPos.setXYZ(i, tx * wave, ty * wave, tz + Math.cos(ang * 3) * 0.003);
    }
    bunTwist.computeVertexNormals();
    bunTwist.rotateY(Math.PI / 2);
    bunTwist.translate(-0.105 * sx, 0.044 * sy, 0);
    parts.push(bunTwist);
    return mergeNormalizedGeometries(parts);
  }

  if (style === 'curly') {
    const parts: THREE.BufferGeometry[] = [];
    // Cohesive undulating volume cap reads as soft sculpted curls without glossy marble clustering
    parts.push(
      buildSkullPatchGeometry({
        phiMin: 0.02,
        phiMax: Math.PI * 0.72,
        thetaMin: -Math.PI,
        thetaMax: Math.PI,
        phiSegs: lod === 1 ? 9 : 7,
        thetaSegs: lod === 1 ? 12 : 9,
        build,
        offsetFn: (phi, theta) => 0.018 + 0.008 * Math.sin(phi * 9) * Math.cos(theta * 11),
        maskFn: (phi, theta) => isInsideHairline(phi, theta, Math.PI * 0.29, Math.PI * 0.67, 0.14),
      }),
    );
    const rng = seededRand(13379);
    const curlCount = lod === 1 ? 10 : 7;
    const p = new THREE.Vector3();
    for (let i = 0; i < curlCount; i += 1) {
      const frac = (i + 0.5) / curlCount;
      const phi = Math.acos(1 - frac * 1.44);
      const theta = ((i * 2.3999632 + rng() * 0.28) % (Math.PI * 2)) - Math.PI;
      if (!isInsideHairline(phi, theta, Math.PI * 0.31, Math.PI * 0.68, 0.18)) continue;
      // Seated 0.004m deeper with larger overlapping flattened clusters so curls blend cohesively
      skullSurfacePoint(phi, theta, 0.006 + rng() * 0.003, build, p);
      const r = 0.032 + rng() * 0.011;
      const curl = new THREE.SphereGeometry(r, lod === 1 ? 6 : 4, lod === 1 ? 4 : 3);
      curl.scale(1.06 + rng() * 0.18, 0.48, 1.06 + rng() * 0.18);
      curl.translate(p.x, p.y, p.z);
      parts.push(curl);
    }
    return mergeNormalizedGeometries(parts);
  }

  // style === 'long'
  const parts: THREE.BufferGeometry[] = [];
  parts.push(
    buildSkullPatchGeometry({
      phiMin: 0.02,
      phiMax: Math.PI * 0.64,
      thetaMin: -Math.PI,
      thetaMax: Math.PI,
      phiSegs,
      thetaSegs,
      build,
      offsetFn: (phi) => 0.013 + smoothstep(Math.PI * 0.1, Math.PI * 0.55, phi) * 0.008,
      maskFn: (phi, theta) => isInsideHairline(phi, theta, Math.PI * 0.29, Math.PI * 0.64, 0.14),
    }),
  );

  // Flowing curved spinal hair drape (single outward shell; DoubleSide mat prevents backface holes)
  parts.push(
    buildSkullPatchGeometry({
      phiMin: Math.PI * 0.36,
      phiMax: Math.PI * 0.96,
      thetaMin: Math.PI * 0.54,
      thetaMax: Math.PI * 1.46,
      phiSegs: lod === 1 ? 12 : 8,
      thetaSegs: lod === 1 ? 12 : 8,
      build,
      offsetFn: (_phi, _theta, u, v) => {
        const centerBulge = Math.sin(u * Math.PI) * 0.018;
        return 0.016 + centerBulge + v * 0.016;
      },
      extraShiftFn: (_phi, _theta, u, v, target) => {
        const sway = Math.sin(u * Math.PI) * 0.018;
        target.y -= v * 0.19;
        target.x -= v * 0.052 + sway * 0.5;
        target.z *= 1.08 + v * 0.24;
      },
    }),
  );

  // Two soft front side-locks framing neck/jaw
  for (const side of [-1, 1]) {
    const lockPts = [
      skullSurfacePoint(Math.PI * 0.36, side * 0.92, 0.014, build),
      new THREE.Vector3(0.032 * sx, -0.025 * sy, side * 0.098 * sz),
      new THREE.Vector3(0.025 * sx, -0.105 * sy, side * 0.096 * sz),
      new THREE.Vector3(0.042 * sx, -0.185 * sy, side * 0.088 * sz),
    ];
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lockPts), 10, 0.021, 6, false));
  }
  return mergeNormalizedGeometries(parts);
}

/**
 * Builds skull-conformed facial hair (none/stubble/beard/mustache). Zero floating bricks!
 */
export function buildFacialHairGeometry(
  style: FacialHairStyle,
  build: BodyBuild,
  lod: CharacterLod,
): THREE.BufferGeometry | null {
  if (style === 'none') return null;

  if (style === 'stubble') {
    return buildSkullPatchGeometry({
      phiMin: Math.PI * 0.55,
      phiMax: Math.PI * 0.95,
      thetaMin: -1.18,
      thetaMax: 1.18,
      phiSegs: lod === 1 ? 8 : 6,
      thetaSegs: lod === 1 ? 12 : 8,
      build,
      offsetFn: () => 0.0032,
      maskFn: (phi, theta) => {
        const absT = Math.abs(theta);
        // Carve clean gap around lips & under cheeks
        if (phi < Math.PI * 0.62 && absT > 0.35) return false;
        if (phi > Math.PI * 0.645 && phi < Math.PI * 0.705 && absT < 0.25) return false;
        return true;
      },
    });
  }

  if (style === 'mustache') {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i += 1) {
      const u = (i / 8 - 0.5) * 2;
      const theta = u * 0.4;
      const droop = u * u * 0.032;
      pts.push(skullSurfacePoint(Math.PI * 0.622 + droop, theta, 0.0085, build));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.0088, 6, false);
  }

  // style === 'beard': tight contoured mandible wrap + tapered chin + mustache bridge
  const parts: THREE.BufferGeometry[] = [];
  parts.push(
    buildSkullPatchGeometry({
      phiMin: Math.PI * 0.56,
      phiMax: Math.PI * 0.97,
      thetaMin: -1.25,
      thetaMax: 1.25,
      phiSegs: lod === 1 ? 10 : 7,
      thetaSegs: lod === 1 ? 14 : 9,
      build,
      offsetFn: (phi, theta) => {
        const chinWeight = smoothstep(Math.PI * 0.65, Math.PI * 0.94, phi);
        const frontWeight = smoothstep(1.25, 0.0, Math.abs(theta));
        return 0.005 + chinWeight * frontWeight * 0.014;
      },
      maskFn: (phi, theta) => {
        const absT = Math.abs(theta);
        if (phi < Math.PI * 0.63 && absT < 0.75) return false;
        if (phi > Math.PI * 0.645 && phi < Math.PI * 0.71 && absT < 0.26) return false;
        return true;
      },
      extraShiftFn: (phi, theta, _u, _v, target) => {
        const chinFull =
          smoothstep(Math.PI * 0.76, Math.PI * 0.96, phi) *
          smoothstep(0.65, 0.0, Math.abs(theta));
        target.y -= chinFull * 0.016;
        target.x += chinFull * 0.007;
      },
    }),
  );
  // Integrated mustache bridge
  const stachePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i += 1) {
    const u = (i / 8 - 0.5) * 2;
    const theta = u * 0.42;
    stachePts.push(skullSurfacePoint(Math.PI * 0.625 + u * u * 0.036, theta, 0.009, build));
  }
  parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(stachePts), 10, 0.0085, 6, false));
  return mergeNormalizedGeometries(parts);
}

/**
 * Builds a quad-strip shell from explicit symmetric half-rings `[x, y, z >= 0]` in HeadSocket space
 * (`+X` forward, `+Y` up, `+Z` right). Outward normals face away from the skull center `(0, 0.06, 0)`.
 */
function buildSymmetricJawShell(
  halfRings: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>>,
  flipWinding = false,
): THREE.BufferGeometry {
  const rows = halfRings.length;
  const halfCols = halfRings[0]!.length;
  // Mirror left (-z) -> center (0) -> right (+z); index 0 of each halfRing must have z === 0
  const cols = halfCols * 2 - 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rows; r += 1) {
    const ring = halfRings[r]!;
    const v = rows > 1 ? r / (rows - 1) : 0;
    for (let c = 0; c < cols; c += 1) {
      const u = cols > 1 ? c / (cols - 1) : 0.5;
      const mirrorIdx = Math.abs(c - (halfCols - 1));
      const sign = c < halfCols - 1 ? -1 : 1;
      const [x, y, z] = ring[mirrorIdx]!;
      positions.push(x, y, sign * z);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      if (flipWinding) {
        indices.push(a, b, d, b, e, d);
      } else {
        // c increases left(-Z) -> right(+Z), r increases bottom(-Y) -> top(+Y): (d-a) x (b-a) points outward (+X / ±Z / -Y under chin)
        indices.push(a, d, b, b, d, e);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Quaternius-fitted facial hair (`beard`, `mustache`, `stubble`) sculpted directly against
 * the measured Quaternius male head vertices in `HeadSocket` space (`+X` forward, `+Y` up, `+Z` right).
 * Wraps cleanly around the lower jaw, chin, and upper lip with zero chin/cheek/throat clipping.
 */
export function buildQuaterniusFacialHairGeometry(
  style: FacialHairStyle,
): THREE.BufferGeometry | null {
  if (style === 'none') return null;

  if (style === 'mustache') {
    const pts = [
      new THREE.Vector3(0.105, 0.036, -0.041),
      new THREE.Vector3(0.116, 0.043, -0.022),
      new THREE.Vector3(0.120, 0.045, 0.0),
      new THREE.Vector3(0.116, 0.043, 0.022),
      new THREE.Vector3(0.105, 0.036, 0.041),
    ];
    const stache = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.0072, 6, false);
    stache.computeVertexNormals();
    return stache;
  }

  if (style === 'stubble') {
    // Thin skin-hugging lower-jaw wrap sitting +3..4mm proud of the Quaternius chin & jaw facets
    const stubbleRings: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> = [
      // Under-chin edge (above throat crease)
      [
        [0.062, -0.014, 0.0],
        [0.058, -0.009, 0.035],
        [0.050, 0.005, 0.053],
        [0.039, 0.015, 0.060],
        [0.017, 0.021, 0.058],
      ],
      // Chin bottom contour
      [
        [0.108, -0.013, 0.0],
        [0.101, -0.006, 0.039],
        [0.066, 0.008, 0.056],
        [0.046, 0.019, 0.063],
        [0.018, 0.027, 0.062],
      ],
      // Front chin & jaw cheeks
      [
        [0.116, 0.006, 0.0],
        [0.106, 0.009, 0.043],
        [0.071, 0.023, 0.062],
        [0.049, 0.034, 0.070],
        [0.020, 0.044, 0.074],
      ],
      // Upper cheek & lower-lip line
      [
        [0.117, 0.026, 0.0],
        [0.104, 0.032, 0.046],
        [0.074, 0.043, 0.069],
        [0.046, 0.052, 0.077],
        [0.020, 0.060, 0.080],
      ],
    ];
    return buildSymmetricJawShell(stubbleRings, false);
  }

  // style === 'beard': sculpted, solid full-jaw beard wrapping cleanly around Quaternius chin & cheeks
  const beardRings: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> = [
    // Row 0: Inner under-chin tuck (cleanly closes under jaw well above neck/collar)
    [
      [0.060, -0.015, 0.0],
      [0.056, -0.009, 0.035],
      [0.048, 0.004, 0.054],
      [0.037, 0.015, 0.061],
      [0.016, 0.022, 0.060],
    ],
    // Row 1: Sculpted chin bottom & jawline fullness
    [
      [0.115, -0.018, 0.0],
      [0.107, -0.010, 0.042],
      [0.073, 0.007, 0.062],
      [0.051, 0.019, 0.069],
      [0.020, 0.030, 0.069],
    ],
    // Row 2: Front chin & full jaw walls (+9..12mm proud of skin, zero chin bleed-through)
    [
      [0.123, 0.005, 0.0],
      [0.113, 0.010, 0.046],
      [0.078, 0.024, 0.068],
      [0.054, 0.036, 0.076],
      [0.021, 0.048, 0.079],
    ],
    // Row 3: Upper beard cheek & lower-lip edge
    [
      [0.120, 0.027, 0.0],
      [0.109, 0.033, 0.048],
      [0.077, 0.044, 0.072],
      [0.049, 0.054, 0.080],
      [0.021, 0.065, 0.083],
    ],
    // Row 4: Top inner bevel tucking smoothly into face contour so edge never looks floating
    [
      [0.110, 0.029, 0.0],
      [0.097, 0.035, 0.043],
      [0.067, 0.046, 0.064],
      [0.041, 0.055, 0.072],
      [0.016, 0.067, 0.075],
    ],
  ];

  const parts: THREE.BufferGeometry[] = [buildSymmetricJawShell(beardRings, false)];

  // Sculpted upper-lip mustache joining cleanly into the beard corners below the nose
  const stachePts = [
    new THREE.Vector3(0.108, 0.033, -0.045),
    new THREE.Vector3(0.119, 0.043, -0.022),
    new THREE.Vector3(0.122, 0.045, 0.0),
    new THREE.Vector3(0.119, 0.043, 0.022),
    new THREE.Vector3(0.108, 0.033, 0.045),
  ];
  parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(stachePts), 12, 0.008, 6, false));

  // Subtle soul-patch bridge beneath lower lip for cohesive full-beard silhouette
  const soulPatch = new THREE.SphereGeometry(0.013, 6, 5);
  soulPatch.scale(0.65, 1.05, 1.2);
  soulPatch.translate(0.116, 0.024, 0);
  parts.push(soulPatch);

  return mergeNormalizedGeometries(parts);
}

/**
 * Quaternius-fitted short buzz-cut cap (or bald scalp closure dome for female/worker rigs whose
 * bare `Skin` mesh omits top/rear cranium faces under `CharacterHair`).
 * Coordinates are in `HeadSocket` meters (`+X` forward, `+Y` up, `+Z` right).
 */
export function buildQuaterniusBuzzCapGeometry(
  isFemale: boolean,
  isBaldDome = false,
): THREE.BufferGeometry {
  const cx = isFemale ? 0.007 : 0.004;
  const cy = isFemale ? 0.128 : 0.144;
  const rx = (isFemale ? 0.107 : 0.112) + (isBaldDome ? -0.002 : 0.003);
  const ry = (isFemale ? 0.097 : 0.099) + (isBaldDome ? -0.002 : 0.003);
  const rz = (isFemale ? 0.092 : 0.096) + (isBaldDome ? -0.002 : 0.003);

  const phiSegs = 9;
  const thetaSegs = 14;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const phiMaxLimit = (theta: number): number => {
    const absT = Math.abs(theta);
    // Higher hairline over forehead (+X, theta≈0), curving down over temples and back occiput (-X)
    const backFrac = smoothstep(0.55, Math.PI - 0.35, absT);
    const frontPhi = isFemale ? Math.PI * 0.44 : Math.PI * 0.38;
    const napePhi = isFemale ? Math.PI * 0.74 : Math.PI * 0.68;
    // Slight temple drop on female so cap meets open temple border with zero gap
    const templeDrop = isFemale ? Math.exp(-((absT - 1.1) ** 2) / 0.25) * 0.14 : 0;
    return frontPhi + (napePhi - frontPhi) * backFrac + templeDrop;
  };

  const cols = thetaSegs + 1;
  for (let iy = 0; iy <= phiSegs; iy += 1) {
    const v = iy / phiSegs;
    for (let ix = 0; ix <= thetaSegs; ix += 1) {
      const u = ix / thetaSegs;
      const theta = -Math.PI + u * Math.PI * 2;
      const maxPhi = phiMaxLimit(theta);
      const phi = 0.02 + v * (maxPhi - 0.02);
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      // Slight inward bevel on bottom rim so hairline sits flush on skin with zero floating lip
      const rimTuck = v > 0.88 ? 1 - ((v - 0.88) / 0.12) * 0.035 : 1;
      const x = cx + sinP * cosT * rx * rimTuck;
      const y = cy + cosP * ry;
      const z = sinP * sinT * rz * rimTuck;
      positions.push(x, y, z);
      uvs.push(u, 1 - v);
    }
  }

  for (let iy = 0; iy < phiSegs; iy += 1) {
    for (let ix = 0; ix < thetaSegs; ix += 1) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds slim glasses frames (rims + bridge + nose pads + ear temples) and matching lenses.
 */
export function buildGlassesGeometries(
  style: GlassesStyle,
  build: BodyBuild,
): { frame: THREE.BufferGeometry; lenses: THREE.BufferGeometry } | null {
  if (style === 'none') return null;

  const { left, right } = getEyePositions(build);
  const frameX = Math.max(left.x, right.x) + 0.025;
  const eyeY = left.y;
  const rimZ = Math.abs(right.z);
  const [, , sz] = BUILD_HEAD_SCALE[build];

  const frameParts: THREE.BufferGeometry[] = [];
  const lensParts: THREE.BufferGeometry[] = [];

  for (const side of [-1, 1]) {
    const zCenter = side * rimZ;
    if (style === 'round') {
      const rim = new THREE.TorusGeometry(0.0215, 0.0026, 4, 10);
      rim.rotateY(Math.PI / 2);
      rim.translate(frameX, eyeY, zCenter);
      frameParts.push(rim);

      const lens = new THREE.CircleGeometry(0.0205, 8);
      lens.rotateY(Math.PI / 2);
      lens.translate(frameX, eyeY, zCenter);
      lensParts.push(lens);
    } else {
      // Rounded-rectangle tubular frame
      const hw = 0.0235;
      const hh = 0.0175;
      const cr = 0.0055;
      const pts: THREE.Vector3[] = [];
      const corners: Array<[number, number, number]> = [
        [hw - cr, hh - cr, 0],
        [-(hw - cr), hh - cr, Math.PI * 0.5],
        [-(hw - cr), -(hh - cr), Math.PI],
        [hw - cr, -(hh - cr), Math.PI * 1.5],
      ];
      for (const [cy, cz, a0] of corners) {
        for (let k = 0; k <= 2; k += 1) {
          const a = a0 + (k / 2) * (Math.PI * 0.5);
          pts.push(new THREE.Vector3(frameX, eyeY + cz + Math.sin(a) * cr, zCenter + cy + Math.cos(a) * cr));
        }
      }
      const curve = new THREE.CatmullRomCurve3(pts, true);
      frameParts.push(new THREE.TubeGeometry(curve, 12, 0.0026, 4, true));

      const shape = new THREE.Shape();
      shape.moveTo(-hw + cr, -hh);
      shape.lineTo(hw - cr, -hh);
      shape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
      shape.lineTo(hw, hh - cr);
      shape.quadraticCurveTo(hw, hh, hw - cr, hh);
      shape.lineTo(-hw + cr, hh);
      shape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
      shape.lineTo(-hw, -hh + cr);
      shape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
      const lens = new THREE.ShapeGeometry(shape, 2);
      lens.rotateY(Math.PI / 2);
      lens.translate(frameX, eyeY, zCenter);
      lensParts.push(lens);
    }

    // Temple arm tucked snugly behind top ear-skull crease
    const templePts = [
      new THREE.Vector3(frameX, eyeY + 0.005, zCenter + side * 0.022),
      new THREE.Vector3(frameX - 0.04, eyeY + 0.007, side * (HEAD_RADIUS_Z * sz + 0.003)),
      new THREE.Vector3(-0.004, eyeY + 0.005, side * (HEAD_RADIUS_Z * sz + 0.002)),
      new THREE.Vector3(-0.012, eyeY - 0.012, side * (HEAD_RADIUS_Z * sz + 0.001)),
    ];
    frameParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(templePts), 5, 0.0022, 4, false));
  }

  // Curved nose bridge
  const bridgePts = [
    new THREE.Vector3(frameX, eyeY + 0.004, -rimZ + 0.021),
    new THREE.Vector3(frameX + 0.005, eyeY + 0.009, 0),
    new THREE.Vector3(frameX, eyeY + 0.004, rimZ - 0.021),
  ];
  frameParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bridgePts), 4, 0.0024, 4, false));

  return {
    frame: mergeNormalizedGeometries(frameParts),
    lenses: mergeNormalizedGeometries(lensParts),
  };
}

/**
 * Helper: creates an organically cross-sectioned anatomical torso shell or closed volume.
 * `phiRange` allows building an OPEN-front jacket so inner shirt is cleanly visible with zero z-fighting!
 */
function buildTorsoLoft(
  build: BodyBuild,
  radialInflate: number,
  openFrontHalfAngle: number,
  yMin: number,
  yMax: number,
  radSegs: number,
  hSegs: number,
): THREE.BufferGeometry {
  const ws = BUILD_WIDTH_SCALE[build];
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const thetaStart = openFrontHalfAngle;
  const thetaEnd = Math.PI * 2 - openFrontHalfAngle;

  for (let iy = 0; iy <= hSegs; iy += 1) {
    const v = iy / hSegs;
    const y = yMin + (yMax - yMin) * v;

    // Anatomical vertical taper: hip flare -> natural waist -> ribcage -> broad shoulders -> neck slope
    let rz: number;
    let rx: number;
    let xShift = 0;

    if (v < 0.25) {
      const t = v / 0.25;
      rz = (0.146 - t * 0.01) * ws;
      rx = (0.106 - t * 0.006) * (0.94 + ws * 0.06);
      xShift = -0.006 * t; // Lumbar inward curve
    } else if (v < 0.84) {
      const t = (v - 0.25) / 0.59;
      rz = (0.136 + Math.sin(t * Math.PI * 0.54) * 0.056) * ws;
      rx = (0.1 + Math.sin(t * Math.PI * 0.62) * 0.024) * (0.94 + ws * 0.06);
      xShift = -0.006 + t * 0.014;
    } else {
      const t = (v - 0.84) / 0.16;
      // Smooth curved trapezius slope from broad deltoid line into neck base
      const ease = t * t * (3 - 2 * t);
      rz = (0.19 - ease * 0.118) * ws;
      rx = (0.116 - ease * 0.05) * (0.94 + ws * 0.06);
      xShift = 0.008 - ease * 0.004;
    }

    // Subtle chest pectoral depth & upper back scapula
    for (let ix = 0; ix <= radSegs; ix += 1) {
      const u = ix / radSegs;
      const theta = thetaStart + (thetaEnd - thetaStart) * u; // 0 = +X front
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const pecBoost =
        smoothstep(0.45, 0.7, v) * (1 - smoothstep(0.76, 0.94, v)) * smoothstep(0.25, 0.9, cosT) * 0.01;
      const backCurve =
        smoothstep(0.4, 0.75, v) * smoothstep(-0.1, -0.85, cosT) * 0.008;

      const x = cosT * (rx + radialInflate + pecBoost + backCurve) + xShift;
      const z = sinT * (rz + radialInflate);
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const cols = radSegs + 1;
  for (let iy = 0; iy < hSegs; iy += 1) {
    for (let ix = 0; ix < radSegs; ix += 1) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      // dTheta = (-sinT, 0, cosT), dY = (0, 1, 0) => outward normal is dY x dTheta = (cosT, 0, sinT)
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds inner shirt torso shell + closed crew collar rim (no flat box piercing!).
 */
export function buildShirtTorsoGeometry(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
  const radSegs = lod === 1 ? 12 : 9;
  const hSegs = lod === 1 ? 7 : 5;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(buildTorsoLoft(build, 0, 0, -0.02, 0.455, radSegs, hSegs));
  // Collar hem ring wrapping cleanly across back of neck too
  const collar = new THREE.TorusGeometry(0.072 * (0.94 + BUILD_WIDTH_SCALE[build] * 0.06), 0.015, 6, 14);
  collar.rotateX(Math.PI / 2);
  collar.scale(1.0, 1.35, 1.04);
  collar.translate(-0.002, 0.456, 0);
  parts.push(collar);
  return mergeNormalizedGeometries(parts);
}

/**
 * Builds tailored open-front outer jacket with folded back collar, sculpted lapels,
 * waist hem band, and pocket flaps — zero front/back z-fighting against inner shirt!
 */
export function buildJacketTorsoGeometry(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
  const ws = BUILD_WIDTH_SCALE[build];
  const radSegs = lod === 1 ? 12 : 9;
  const hSegs = lod === 1 ? 7 : 5;
  const parts: THREE.BufferGeometry[] = [];

  // Open-front jacket shell with clear +0.013m thickness offset over inner shirt
  const outer = buildTorsoLoft(build, 0.013, 0.34, -0.025, 0.452, radSegs, hSegs);
  const inner = buildTorsoLoft(build, 0.006, 0.34, -0.025, 0.452, radSegs, hSegs);
  const innerIdx = inner.getIndex();
  if (innerIdx) {
    for (let i = 0; i < innerIdx.count; i += 3) {
      const tmp = innerIdx.getX(i + 1);
      innerIdx.setX(i + 1, innerIdx.getX(i + 2));
      innerIdx.setX(i + 2, tmp);
    }
    innerIdx.needsUpdate = true;
    inner.computeVertexNormals();
  }
  parts.push(outer, inner);

  // Waist hem rib band wrapping around jacket bottom (gap centered at front +X)
  const hem = new THREE.TorusGeometry(0.14 * ws, 0.014, 4, 12, Math.PI * 2 - 0.68);
  hem.rotateX(Math.PI / 2);
  hem.rotateY(-0.34);
  hem.scale(0.84, 1, 1.04);
  hem.translate(0, -0.022, 0);
  parts.push(hem);

  // Stand-up back collar curving cleanly around back and sides of neck
  const backCollarPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 6; i += 1) {
    const t = i / 6;
    const ang = 0.62 + t * (Math.PI * 2 - 1.24);
    backCollarPts.push(
      new THREE.Vector3(
        Math.cos(ang) * 0.090 * (0.94 + ws * 0.06) - 0.008,
        0.474 + Math.sin(t * Math.PI) * 0.016,
        Math.sin(ang) * 0.098 * ws,
      ),
    );
  }
  parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(backCollarPts), 10, 0.020, 5, false));

  // Left & Right tailored angled lapels framing the open shirt V-neck
  for (const side of [-1, 1]) {
    const lapelPts = [
      new THREE.Vector3(0.082, 0.456, side * 0.056 * ws),
      new THREE.Vector3(0.132, 0.345, side * 0.062 * ws),
      new THREE.Vector3(0.136, 0.215, side * 0.052 * ws),
      new THREE.Vector3(0.122, 0.045, side * 0.046 * ws),
      new THREE.Vector3(0.114, -0.02, side * 0.048 * ws),
    ];
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lapelPts), 8, 0.016, 4, false));

    // Subtle chest pocket welt flap (rotate before translate so it sits flush on chest)
    const pocket = new THREE.BoxGeometry(0.014, 0.024, 0.068 * ws);
    pocket.rotateY(side * -0.26);
    pocket.translate(0.122, 0.305, side * 0.092 * ws);
    parts.push(pocket);
  }

  return mergeNormalizedGeometries(parts);
}

/**
 * Accent trim details (collar V trim / shirt placket buttons / zipper pull).
 */
export function buildTorsoAccentGeometry(
  build: BodyBuild,
  hasJacket: boolean,
): THREE.BufferGeometry {
  const ws = BUILD_WIDTH_SCALE[build];
  const parts: THREE.BufferGeometry[] = [];
  if (hasJacket) {
    // 2 subtle jacket chest/side seam buttons + collar notch trim
    for (const y of [0.16, 0.075]) {
      const btn = new THREE.CylinderGeometry(0.008, 0.008, 0.01, 8);
      btn.rotateZ(Math.PI / 2);
      btn.translate(0.128, y, 0.05 * ws);
      parts.push(btn);
    }
    const trim = new THREE.TorusGeometry(0.068 * (0.94 + ws * 0.06), 0.0055, 5, 14, Math.PI * 0.65);
    trim.rotateX(Math.PI / 2);
    trim.rotateY(Math.PI * 0.18);
    trim.translate(0.012, 0.452, 0);
    parts.push(trim);
  } else {
    // Clean polo/shirt front placket + 3 tiny buttons + crisp sculpted collar trim
    const collar = new THREE.TorusGeometry(0.072 * (0.94 + ws * 0.06), 0.012, 6, 20);
    collar.rotateX(Math.PI / 2);
    collar.rotateZ(-0.04);
    collar.translate(0.004, 0.455, 0);
    parts.push(collar);

    const placket = new THREE.BoxGeometry(0.012, 0.14, 0.026);
    placket.rotateZ(0.08);
    placket.translate(0.12, 0.365, 0);
    parts.push(placket);
  }
  return mergeNormalizedGeometries(parts);
}

export function buildPelvisGeometry(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
  const ws = BUILD_WIDTH_SCALE[build];
  const radSegs = lod === 1 ? 10 : 8;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.04, -0.095),
    new THREE.Vector2(0.115, -0.078),
    new THREE.Vector2(0.146, -0.015),
    new THREE.Vector2(0.142, 0.048),
    new THREE.Vector2(0.128, 0.085),
    new THREE.Vector2(0.06, 0.092),
  ];
  const g = new THREE.LatheGeometry(pts, radSegs);
  g.scale(0.76 * (0.94 + ws * 0.06), 1.0, 1.02 * ws);
  // Subtle natural glute projection backward (-X)
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    if (x < 0 && y < 0.04 && y > -0.09) {
      pos.setX(i, x - 0.016 * Math.cos((y + 0.025) * 14));
    }
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

export function buildBeltGeometry(build: BodyBuild): {
  strap: THREE.BufferGeometry;
  buckle: THREE.BufferGeometry;
} {
  const ws = BUILD_WIDTH_SCALE[build];
  const strap = new THREE.TorusGeometry(0.136 * ws, 0.016, 4, 12);
  strap.rotateX(Math.PI / 2);
  strap.scale(0.78, 1.0, 1.04);
  strap.translate(0.0, 0.065, 0);

  const buckle = new THREE.BoxGeometry(0.018, 0.036, 0.046);
  buckle.translate(0.114 * (0.94 + ws * 0.06), 0.065, 0);
  return { strap, buckle };
}

export function buildNeckGeometry(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
  const ws = BUILD_WIDTH_SCALE[build];
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.062 * (0.92 + ws * 0.08), -0.04),
    new THREE.Vector2(0.050 * (0.92 + ws * 0.08), 0.022),
    new THREE.Vector2(0.047 * (0.92 + ws * 0.08), 0.085),
    new THREE.Vector2(0.055 * (0.92 + ws * 0.08), 0.13),
  ];
  const g = new THREE.LatheGeometry(pts, lod === 1 ? 10 : 6);
  g.rotateZ(-0.08); // Subtle natural forward cervical posture
  g.translate(0.006, 0.455, 0);
  return g;
}

/**
 * Sculpted anatomical limb segments with integrated spherical joint caps (zero gaps when bending!).
 */
export function buildUpperArmGeometry(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
  const ws = BUILD_WIDTH_SCALE[build];
  const rs = lod === 1 ? 8 : 6;
  const parts: THREE.BufferGeometry[] = [];
  // Tapered shoulder deltoid cap seated beneath sloped trapezius (zero football-pad bulge!)
  const delt = new THREE.SphereGeometry(0.049 * (0.9 + ws * 0.1), rs, Math.max(5, rs - 2));
  delt.scale(0.92, 0.86, 0.84);
  delt.translate(0, -0.014, 0);
  parts.push(delt);
  // Tapered upper arm (bicep/tricep contour)
  const pts = [
    new THREE.Vector2(0.04 * (0.9 + ws * 0.1), -0.29),
    new THREE.Vector2(0.045 * (0.9 + ws * 0.1), -0.22),
    new THREE.Vector2(0.054 * (0.9 + ws * 0.1), -0.11),
    new THREE.Vector2(0.054 * (0.9 + ws * 0.1), -0.025),
    new THREE.Vector2(0.042 * (0.9 + ws * 0.1), 0.01),
  ];
  const shaft = new THREE.LatheGeometry(pts, rs);
  shaft.scale(1.02, 1.0, 0.9);
  parts.push(shaft);
  return mergeNormalizedGeometries(parts);
}

export function buildShortSleeveUpperArmParts(
  build: BodyBuild,
  lod: CharacterLod,
): { sleeve: THREE.BufferGeometry; skin: THREE.BufferGeometry } {
  const ws = BUILD_WIDTH_SCALE[build];
  const rs = lod === 1 ? 8 : 6;
  const sParts: THREE.BufferGeometry[] = [];
  const delt = new THREE.SphereGeometry(0.049 * (0.9 + ws * 0.1), rs, Math.max(5, rs - 2));
  delt.scale(0.92, 0.86, 0.84);
  delt.translate(0, -0.014, 0);
  sParts.push(delt);
  const sleevePts = [
    new THREE.Vector2(0.052 * (0.9 + ws * 0.1), -0.16),
    new THREE.Vector2(0.058 * (0.9 + ws * 0.1), -0.06),
    new THREE.Vector2(0.057 * (0.9 + ws * 0.1), 0.01),
  ];
  const sleeve = new THREE.LatheGeometry(sleevePts, rs);
  sleeve.scale(1.04, 1.0, 0.94);
  sParts.push(sleeve);

  const skinPts = [
    new THREE.Vector2(0.039 * (0.9 + ws * 0.1), -0.29),
    new THREE.Vector2(0.045 * (0.9 + ws * 0.1), -0.22),
    new THREE.Vector2(0.049 * (0.9 + ws * 0.1), -0.14),
  ];
  const skin = new THREE.LatheGeometry(skinPts, rs);
  skin.scale(1.02, 1.0, 0.92);
  return {
    sleeve: mergeNormalizedGeometries(sParts),
    skin,
  };
}

export function buildForearmGeometry(
  build: BodyBuild,
  lod: CharacterLod,
  sleeved: boolean,
): THREE.BufferGeometry {
  const ws = BUILD_WIDTH_SCALE[build];
  const rs = lod === 1 ? 8 : 6;
  const parts: THREE.BufferGeometry[] = [];
  const elbowBall = new THREE.SphereGeometry((sleeved ? 0.044 : 0.04) * (0.9 + ws * 0.1), rs - 1, 5);
  parts.push(elbowBall);
  const k = (sleeved ? 1.06 : 1.0) * (0.9 + ws * 0.1);
  const pts = [
    new THREE.Vector2(0.027 * k, sleeved ? -0.215 : -0.255),
    new THREE.Vector2(0.032 * k, -0.165),
    new THREE.Vector2(0.042 * k, -0.07),
    new THREE.Vector2(0.041 * k, 0.01),
  ];
  const shaft = new THREE.LatheGeometry(pts, rs);
  shaft.scale(1.04, 1.0, 0.88);
  parts.push(shaft);
  if (sleeved) {
    // Crisp jacket cuff flare
    const cuff = new THREE.CylinderGeometry(0.036 * k, 0.038 * k, 0.028, rs);
    cuff.scale(1.04, 1.0, 0.9);
    cuff.translate(0, -0.21, 0);
    parts.push(cuff);
  }
  return mergeNormalizedGeometries(parts);
}

export function buildBareWristGeometry(build: BodyBuild): THREE.BufferGeometry {
  const ws = BUILD_WIDTH_SCALE[build];
  const k = 0.9 + ws * 0.1;
  const g = new THREE.CylinderGeometry(0.026 * k, 0.023 * k, 0.055, 7);
  g.scale(1.04, 1.0, 0.82);
  g.translate(0, -0.232, 0);
  return g;
}

export function buildShirtCuffPeekGeometry(build: BodyBuild): THREE.BufferGeometry {
  const ws = BUILD_WIDTH_SCALE[build];
  const k = 0.9 + ws * 0.1;
  const g = new THREE.CylinderGeometry(0.032 * k, 0.031 * k, 0.018, 7);
  g.scale(1.04, 1.0, 0.86);
  g.translate(0, -0.228, 0);
  return g;
}

/**
 * Sculpted anatomical hand with curved palm, opposable thumb, and 4 tapered fingers (or cluster in LOD2).
 * Mounted at wrist (0,0,0), pointing downward (-Y), thumb pointing forward (+X).
 */
export function buildHandGeometry(side: -1 | 1, lod: CharacterLod): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Curved palm
  const palm = new THREE.SphereGeometry(0.036, lod === 1 ? 7 : 6, lod === 1 ? 5 : 4);
  palm.scale(0.84, 1.15, 0.48);
  palm.translate(0.002, -0.038, 0);
  parts.push(palm);

  // Opposable thumb on +X front edge, slightly inward toward body (-side * Z)
  const thumb = new THREE.CapsuleGeometry(0.0095, 0.028, 2, 5);
  thumb.rotateZ(0.45);
  thumb.rotateX(side * 0.28);
  thumb.translate(0.024, -0.032, side * -0.012);
  parts.push(thumb);

  if (lod === 1) {
    const fingerSpecs = [
      { x: 0.018, len: 0.034, r: 0.0072, curl: 0.22 },
      { x: 0.006, len: 0.039, r: 0.0074, curl: 0.26 },
      { x: -0.006, len: 0.036, r: 0.007, curl: 0.28 },
      { x: -0.017, len: 0.028, r: 0.0062, curl: 0.32 },
    ];
    for (const f of fingerSpecs) {
      const fg = new THREE.CapsuleGeometry(f.r, f.len, 2, 4);
      fg.rotateX(side * -f.curl);
      fg.translate(f.x, -0.072 - f.len * 0.34, side * -0.004);
      parts.push(fg);
    }
  } else {
    const mitten = new THREE.SphereGeometry(0.029, 7, 5);
    mitten.scale(0.92, 1.24, 0.56);
    mitten.rotateX(side * -0.2);
    mitten.translate(0.002, -0.078, side * -0.004);
    parts.push(mitten);
  }
  return mergeNormalizedGeometries(parts);
}

export function buildThighGeometry(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
  const ws = BUILD_WIDTH_SCALE[build];
  const rs = lod === 1 ? 8 : 6;
  const parts: THREE.BufferGeometry[] = [];
  const hipBall = new THREE.SphereGeometry(0.068 * (0.92 + ws * 0.08), rs, 5);
  parts.push(hipBall);
  const pts = [
    new THREE.Vector2(0.056 * (0.92 + ws * 0.08), -0.4),
    new THREE.Vector2(0.064 * (0.92 + ws * 0.08), -0.32),
    new THREE.Vector2(0.078 * (0.92 + ws * 0.08), -0.17),
    new THREE.Vector2(0.083 * (0.92 + ws * 0.08), -0.05),
    new THREE.Vector2(0.074 * (0.92 + ws * 0.08), 0.02),
  ];
  const shaft = new THREE.LatheGeometry(pts, rs);
  shaft.scale(1.06, 1.0, 1.02);
  parts.push(shaft);
  return mergeNormalizedGeometries(parts);
}

export function buildShinGeometry(build: BodyBuild, lod: CharacterLod): THREE.BufferGeometry {
  const ws = BUILD_WIDTH_SCALE[build];
  const rs = lod === 1 ? 8 : 6;
  const parts: THREE.BufferGeometry[] = [];
  const kneeBall = new THREE.SphereGeometry(0.054 * (0.92 + ws * 0.08), rs - 1, 5);
  parts.push(kneeBall);
  const pts = [
    new THREE.Vector2(0.044 * (0.92 + ws * 0.08), -0.388),
    new THREE.Vector2(0.041 * (0.92 + ws * 0.08), -0.32),
    new THREE.Vector2(0.057 * (0.92 + ws * 0.08), -0.155), // Calf swell
    new THREE.Vector2(0.054 * (0.92 + ws * 0.08), -0.06),
    new THREE.Vector2(0.052 * (0.92 + ws * 0.08), 0.01),
  ];
  const shaft = new THREE.LatheGeometry(pts, rs);
  // Subtle posterior calf curve (-X)
  const pos = shaft.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    if (x < 0 && y < -0.04 && y > -0.28) {
      const calfBulge = Math.sin(((y + 0.28) / 0.24) * Math.PI);
      pos.setX(i, x - calfBulge * 0.011);
    }
  }
  pos.needsUpdate = true;
  shaft.computeVertexNormals();
  parts.push(shaft);
  return mergeNormalizedGeometries(parts);
}

/**
 * Sculpted sneaker/boot geometry anchored at ankle pivot (0, 0, 0).
 * Sole bottom is STRICTLY at y = -RIG_DIMS.ankleToSole (-0.085m).
 */
export function buildShoeGeometries(lod: CharacterLod): {
  upper: THREE.BufferGeometry;
  sole: THREE.BufferGeometry;
} {
  const segs = lod === 1 ? 8 : 5;
  // Side profile extruded symmetrically along Z (half-width ~0.05m)
  const soleShape = new THREE.Shape();
  soleShape.moveTo(-0.055, -0.085);
  soleShape.lineTo(0.165, -0.085);
  soleShape.quadraticCurveTo(0.198, -0.083, 0.202, -0.064); // Upturned toe bumper
  soleShape.lineTo(0.192, -0.052);
  soleShape.lineTo(-0.058, -0.055);
  soleShape.quadraticCurveTo(-0.068, -0.07, -0.055, -0.085);

  const sole = new THREE.ExtrudeGeometry(soleShape, {
    depth: 0.088,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: lod === 1 ? 2 : 1,
    curveSegments: segs,
  });
  sole.translate(0, 0, -0.044);
  // Clamp exact bottom to -0.085m (bevelSize shifts min Y down by bevelSize)
  sole.computeBoundingBox();
  if (sole.boundingBox) {
    sole.translate(0, -RIG_DIMS.ankleToSole - sole.boundingBox.min.y, 0);
  }

  // Sculpted upper vamp + heel counter + instep tongue
  const upperShape = new THREE.Shape();
  upperShape.moveTo(-0.056, -0.056);
  upperShape.lineTo(0.184, -0.054);
  upperShape.quadraticCurveTo(0.188, -0.026, 0.142, -0.018); // Rounded toe box
  upperShape.quadraticCurveTo(0.082, -0.006, 0.042, 0.018); // Sloped instep / tongue
  upperShape.lineTo(-0.042, 0.014); // Ankle collar
  upperShape.quadraticCurveTo(-0.062, -0.018, -0.056, -0.056);

  const upper = new THREE.ExtrudeGeometry(upperShape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.007,
    bevelSegments: lod === 1 ? 2 : 1,
    curveSegments: segs,
  });
  upper.translate(0, 0, -0.04);

  return {
    upper: mergeNormalizedGeometries([upper]),
    sole: mergeNormalizedGeometries([sole]),
  };
}

/**
 * 8-panel scalloped parabolic umbrella canopy (+Y peak), metallic ribs/shaft, and wooden J-handle.
 */
export function buildUmbrellaGeometries(): {
  canopy: THREE.BufferGeometry;
  metal: THREE.BufferGeometry;
  handle: THREE.BufferGeometry;
} {
  const panels = 8;
  const radSegs = panels * 4;
  const ringSegs = 6;
  const maxR = 0.59;
  const peakY = 1.07;
  const baseRimY = 0.86;

  // Parabolic dome with subtle scalloped arches between the 8 panel ribs
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let ir = 0; ir <= ringSegs; ir += 1) {
    const v = ir / ringSegs; // 0 = top peak, 1 = outer rim
    const r = maxR * v;
    const domeDrop = (peakY - baseRimY) * Math.pow(v, 1.55);
    for (let ia = 0; ia <= radSegs; ia += 1) {
      const u = ia / radSegs;
      const a = u * Math.PI * 2;
      const panelPhase = (u * panels) % 1;
      const scallop = Math.sin(panelPhase * Math.PI) * 0.022 * Math.pow(v, 1.8);
      const ribPinch = (1 - Math.sin(panelPhase * Math.PI)) * 0.008 * v;
      const rad = r + ribPinch;
      positions.push(Math.cos(a) * rad, peakY - domeDrop + scallop, Math.sin(a) * rad);
      uvs.push(u, 1 - v);
    }
  }
  const cols = radSegs + 1;
  for (let ir = 0; ir < ringSegs; ir += 1) {
    for (let ia = 0; ia < radSegs; ia += 1) {
      const a = ir * cols + ia;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const canopy = new THREE.BufferGeometry();
  canopy.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  canopy.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  canopy.setIndex(indices);
  canopy.computeVertexNormals();

  // Metal shaft + top ferrule + slider collar + 8 radial ribs
  const metalParts: THREE.BufferGeometry[] = [];
  const shaft = new THREE.CylinderGeometry(0.01, 0.011, 1.07, 8);
  shaft.translate(0, 0.54, 0);
  metalParts.push(shaft);

  const ferrule = new THREE.ConeGeometry(0.018, 0.095, 8);
  ferrule.translate(0, 1.11, 0);
  metalParts.push(ferrule);

  const slider = new THREE.CylinderGeometry(0.019, 0.019, 0.036, 8);
  slider.translate(0, 0.72, 0);
  metalParts.push(slider);

  for (let p = 0; p < panels; p += 1) {
    const a = (p / panels) * Math.PI * 2;
    const tip = new THREE.Vector3(Math.cos(a) * maxR, baseRimY + 0.005, Math.sin(a) * maxR);
    const ribCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, peakY - 0.015, 0),
      new THREE.Vector3(Math.cos(a) * maxR * 0.55, peakY - 0.055, Math.sin(a) * maxR * 0.55),
      tip,
    );
    metalParts.push(new THREE.TubeGeometry(ribCurve, 6, 0.005, 4, false));

    // Stretcher strut from slider collar to mid-rib
    const midRib = new THREE.Vector3(Math.cos(a) * maxR * 0.5, peakY - 0.072, Math.sin(a) * maxR * 0.5);
    const strut = new THREE.LineCurve3(new THREE.Vector3(0, 0.72, 0), midRib);
    metalParts.push(new THREE.TubeGeometry(strut, 1, 0.004, 4, false));
  }

  // Curved wooden J-handle gripping right through (0, 0, 0)
  const jPts = [
    new THREE.Vector3(0, 0.06, 0),
    new THREE.Vector3(0, -0.075, 0),
    new THREE.Vector3(-0.016, -0.125, 0),
    new THREE.Vector3(-0.055, -0.138, 0),
    new THREE.Vector3(-0.088, -0.112, 0),
    new THREE.Vector3(-0.084, -0.072, 0),
  ];
  const handle = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(jPts), 14, 0.016, 8, false);

  return {
    canopy,
    metal: mergeNormalizedGeometries(metalParts),
    handle,
  };
}

/**
 * Shared sculpted weapon mesh parts (wood/grip/metal split cleanly for crisp PBR shading).
 */
export interface WeaponGeometryParts {
  primary: THREE.BufferGeometry;
  secondary?: THREE.BufferGeometry;
  primaryMatKind: 'wood' | 'steel' | 'grip';
  secondaryMatKind?: 'wood' | 'steel' | 'grip';
}

export function buildWeaponGeometryParts(
  weaponId: Exclude<FoodItemId, 'banana' | 'apple' | 'cereal_bar' | 'chips' | 'sandwich'>,
): WeaponGeometryParts {
  if (weaponId === 'baseball_bat') {
    const pts = [
      new THREE.Vector2(0.024, 0.0), // knob
      new THREE.Vector2(0.015, 0.024),
      new THREE.Vector2(0.016, 0.24),
      new THREE.Vector2(0.026, 0.45),
      new THREE.Vector2(0.036, 0.68),
      new THREE.Vector2(0.035, 0.8),
      new THREE.Vector2(0.012, 0.825),
    ];
    const bat = new THREE.LatheGeometry(pts, 12);
    bat.rotateX(Math.PI * 0.4);
    bat.translate(0, 0.01, 0.02);
    const grip = new THREE.CylinderGeometry(0.0185, 0.0175, 0.21, 10);
    grip.translate(0, 0.13, 0);
    grip.rotateX(Math.PI * 0.4);
    grip.translate(0, 0.01, 0.02);
    return { primary: bat, secondary: grip, primaryMatKind: 'wood', secondaryMatKind: 'grip' };
  }

  if (weaponId === 'iron_pipe') {
    const pParts: THREE.BufferGeometry[] = [];
    const tube = new THREE.CylinderGeometry(0.021, 0.021, 0.72, 12);
    tube.translate(0, 0.34, 0);
    pParts.push(tube);
    for (const y of [0.68, 0.02]) {
      const collar = new THREE.CylinderGeometry(0.028, 0.028, 0.035, 10);
      collar.translate(0, y, 0);
      pParts.push(collar);
    }
    const primary = mergeNormalizedGeometries(pParts);
    primary.rotateX(Math.PI * 0.4);
    primary.translate(0, 0.01, 0.02);
    const grip = new THREE.CylinderGeometry(0.024, 0.024, 0.19, 10);
    grip.translate(0, 0.12, 0);
    grip.rotateX(Math.PI * 0.4);
    grip.translate(0, 0.01, 0.02);
    return { primary, secondary: grip, primaryMatKind: 'steel', secondaryMatKind: 'grip' };
  }

  // kitchen_knife or pocket_knife: contoured handle + bolster + beveled blade
  const isKitchen = weaponId === 'kitchen_knife';
  const bladeLen = isKitchen ? 0.24 : 0.145;
  const bladeH = isKitchen ? 0.044 : 0.028;

  const hShape = new THREE.Shape();
  hShape.moveTo(0, -0.014);
  hShape.lineTo(0.115, -0.016);
  hShape.quadraticCurveTo(0.125, 0, 0.115, 0.016);
  hShape.lineTo(0, 0.013);
  hShape.closePath();
  const handle = new THREE.ExtrudeGeometry(hShape, {
    depth: 0.016,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  handle.translate(-0.02, 0, -0.008);
  handle.rotateY(-Math.PI / 2);

  const bShape = new THREE.Shape();
  bShape.moveTo(0, 0.018);
  bShape.lineTo(bladeLen * 0.72, 0.016);
  bShape.quadraticCurveTo(bladeLen * 0.94, 0.01, bladeLen, 0.002); // Tip
  bShape.quadraticCurveTo(bladeLen * 0.65, -bladeH * 0.72, 0, -bladeH * 0.52); // Curved belly
  bShape.closePath();
  const blade = new THREE.ExtrudeGeometry(bShape, {
    depth: 0.004,
    bevelEnabled: true,
    bevelThickness: 0.0018,
    bevelSize: 0.0012,
    bevelSegments: 1,
  });
  blade.translate(0.095, 0.003, -0.002);
  blade.rotateY(-Math.PI / 2);

  const bolster = new THREE.BoxGeometry(0.02, 0.036, 0.022);
  bolster.translate(0, 0.001, 0.096);

  return {
    primary: mergeNormalizedGeometries([blade, bolster]),
    secondary: mergeNormalizedGeometries([handle]),
    primaryMatKind: 'steel',
    secondaryMatKind: 'grip',
  };
}

/**
 * LOD0 sculpted 1P forearm + cuff + hand geometry (local -Z is forward away from camera).
 */
export function buildFirstPersonForearmParts(side: -1 | 1): {
  sleeve: THREE.BufferGeometry;
  shirtCuff: THREE.BufferGeometry;
  skin: THREE.BufferGeometry;
} {
  // Tailored sleeve stretching back toward camera (+Z)
  const sleevePts = [
    new THREE.Vector2(0.044, -0.14),
    new THREE.Vector2(0.052, -0.02),
    new THREE.Vector2(0.06, 0.16),
    new THREE.Vector2(0.068, 0.34),
  ];
  const sleeve = new THREE.LatheGeometry(sleevePts, 16);
  sleeve.scale(1.06, 1.0, 0.88);
  sleeve.rotateX(Math.PI * 0.47);
  sleeve.translate(0, 0.018, 0.226);

  // Slim peeking shirt cuff rim cleanly behind wristwatch
  const cuff = new THREE.CylinderGeometry(0.043, 0.0445, 0.02, 16);
  cuff.scale(1.06, 1.0, 0.88);
  cuff.rotateX(Math.PI * 0.47);
  cuff.translate(0, 0.005, 0.079);

  // Exposed wrist + sculpted beveled palm + thumb + 4 curled fingers
  const skinParts: THREE.BufferGeometry[] = [];
  const wrist = new THREE.CylinderGeometry(0.035, 0.038, 0.11, 14);
  wrist.scale(1.08, 1.0, 0.78);
  wrist.rotateX(Math.PI * 0.45);
  wrist.translate(0, 0.006, 0.048);
  skinParts.push(wrist);

  // Smoothly sculpted rounded metacarpal palm (replaces flat-topped beveled wedge)
  const palm = new THREE.SphereGeometry(0.045, 16, 12);
  palm.scale(0.92, 0.46, 1.10);
  palm.translate(0, 0.012, -0.024);
  skinParts.push(palm);

  // Slim tapered thenar muscle pad blending thumb naturally into palm edge
  const thenar = new THREE.CapsuleGeometry(0.011, 0.026, 4, 8);
  thenar.scale(0.95, 1.0, 0.72);
  thenar.rotateX(Math.PI * 0.44);
  thenar.rotateY(side * 0.28);
  thenar.translate(side * -0.030, 0.011, -0.014);
  skinParts.push(thenar);

  // Proportioned thumb (0.0088 radius < middle 0.0098) angled cleanly along index side
  const thumb = new THREE.CapsuleGeometry(0.0088, 0.038, 5, 8);
  thumb.rotateX(Math.PI * 0.40);
  thumb.rotateY(side * 0.26);
  thumb.translate(side * -0.036, 0.012, -0.038);
  skinParts.push(thumb);

  const fingerOffsets = [
    { x: side * -0.027, len: 0.048, r: 0.0094, drop: 0.012 },
    { x: side * -0.009, len: 0.056, r: 0.0098, drop: 0.01 },
    { x: side * 0.009, len: 0.052, r: 0.0092, drop: 0.012 },
    { x: side * 0.026, len: 0.04, r: 0.0082, drop: 0.016 },
  ];
  for (const f of fingerOffsets) {
    const knuckle = new THREE.SphereGeometry(f.r * 1.12, 8, 6);
    knuckle.scale(1.0, 0.85, 0.95);
    knuckle.translate(f.x, 0.017 - f.drop * 0.45, -0.068);
    skinParts.push(knuckle);

    const fg = new THREE.CapsuleGeometry(f.r, f.len, 4, 8);
    fg.rotateX(Math.PI * 0.36); // Natural relaxed curl downward
    fg.translate(f.x, 0.016 - f.drop, -0.072 - f.len * 0.3);
    skinParts.push(fg);
  }

  return {
    sleeve,
    shirtCuff: cuff,
    skin: mergeNormalizedGeometries(skinParts),
  };
}

/**
 * Builds a single watertight tapered arm sleeve along a cubic Bezier curve
 * using a smooth parallel-transport frame (zero ball-stumps or elbow seams).
 */
function buildBentSleeveLoft(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  p3: THREE.Vector3,
  radii: ReadonlyArray<number>,
  radialSegs = 10,
): THREE.BufferGeometry {
  const curve = new THREE.CubicBezierCurve3(p0, p1, p2, p3);
  const segs = radii.length - 1;
  const pts = curve.getPoints(segs);
  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i += 1) {
    tangents.push(curve.getTangent(i / segs).normalize());
  }

  // Initial stable normal frame perpendicular to start tangent
  const ref = Math.abs(tangents[0]!.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const normal = new THREE.Vector3().crossVectors(tangents[0]!, ref).normalize();
  const binormal = new THREE.Vector3().crossVectors(tangents[0]!, normal).normalize();

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const qRot = new THREE.Quaternion();
  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    const tang = tangents[i]!;
    if (i > 0) {
      qRot.setFromUnitVectors(tangents[i - 1]!, tang);
      normal.applyQuaternion(qRot).normalize();
      binormal.crossVectors(tang, normal).normalize();
    }
    const r = radii[i]!;
    const p = pts[i]!;
    for (let j = 0; j <= radialSegs; j += 1) {
      const u = j / radialSegs;
      const angle = u * Math.PI * 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const ox = (normal.x * cosA + binormal.x * sinA) * r;
      const oy = (normal.y * cosA + binormal.y * sinA) * r;
      const oz = (normal.z * cosA + binormal.z * sinA) * r;
      positions.push(p.x + ox, p.y + oy, p.z + oz);
      uvs.push(u, t);
    }
  }

  const cols = radialSegs + 1;
  for (let i = 0; i < segs; i += 1) {
    for (let j = 0; j < radialSegs; j += 1) {
      const a = i * cols + j;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      // Tangent x (N*cos + B*sin) points along +angle -> outward winding (a, b, c) / (b, d, c)
      indices.push(a, b, c, b, d, c);
    }
  }

  // Close wrist endcap cleanly so sleeves look solid from cabin view
  const endCenterIdx = positions.length / 3;
  const endPt = pts[segs]!;
  positions.push(endPt.x, endPt.y, endPt.z);
  uvs.push(0.5, 1.0);
  const lastRingStart = segs * cols;
  for (let j = 0; j < radialSegs; j += 1) {
    indices.push(lastRingStart + j, lastRingStart + j + 1, endCenterIdx);
  }

  const startCenterIdx = positions.length / 3;
  const startPt = pts[0]!;
  positions.push(startPt.x, startPt.y, startPt.z);
  uvs.push(0.5, 0.0);
  for (let j = 0; j < radialSegs; j += 1) {
    indices.push(j + 1, j, startCenterIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted seated driver torso with integrated sloped shoulders, collar rim,
 * and continuous sleeved upper arms + forearms reaching forward toward the steering wheel.
 */
export function buildDriverTorsoGeometry(build: BodyBuild): THREE.BufferGeometry {
  const ws = BUILD_WIDTH_SCALE[build];
  const armScale = 0.92 + ws * 0.08;
  const torso = buildTorsoLoft(build, 0.006, 0, -0.14, 0.24, 14, 8);
  const collar = new THREE.TorusGeometry(0.068 * (0.94 + ws * 0.06), 0.011, 6, 16);
  collar.rotateX(Math.PI / 2);
  collar.translate(0.004, 0.236, 0);

  const parts: THREE.BufferGeometry[] = [torso, collar];
  const radii = [
    0.052 * armScale,
    0.049 * armScale,
    0.046 * armScale,
    0.043 * armScale,
    0.041 * armScale,
    0.039 * armScale,
    0.036 * armScale,
    0.032 * armScale,
    0.028 * armScale,
  ];

  for (const side of [-1, 1] as const) {
    // Anchor tucked deep inside shoulder loft (no floating ball ridge!)
    const p0 = new THREE.Vector3(-0.005, 0.148, side * 0.128 * ws);
    const p1 = new THREE.Vector3(0.022, 0.136, side * 0.186 * ws);
    const p2 = new THREE.Vector3(0.148, 0.026, side * 0.194 * ws);
    const p3 = new THREE.Vector3(0.305, 0.094, side * 0.138 * ws);
    parts.push(buildBentSleeveLoft(p0, p1, p2, p3, radii, 10));
  }

  return mergeNormalizedGeometries(parts);
}
