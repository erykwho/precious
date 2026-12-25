import * as THREE from 'three';
import { WORLD_SIZE_TILES } from '@precious/core';
import type { WorldMaterialLibrary3D } from './worldMaterials';
import { TILE_WORLD_SIZE } from './worldCoords';
import { createLcgRng as makeRng } from './mathUtils';

export interface FloraInstanceTransform {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  color: number;
}

export type FloraSpecies =
  | 'oak_tree'
  | 'park_tree'
  | 'flowering_tree'
  | 'birch_tree'
  | 'pine_tree'
  | 'bush_cluster'
  | 'hedge';

interface SpeciesPrototypes {
  trunkGeo?: THREE.BufferGeometry;
  foliageGeo: THREE.BufferGeometry;
}

// makeRng imported from ./mathUtils

/**
 * Merges multiple non-indexed BufferGeometries carrying position, normal, uv, and optional color.
 */
function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const normalized = geos.map((src) => {
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    totalVerts += g.getAttribute('position').count;
    src.dispose();
    return g;
  });

  const pos = new Float32Array(totalVerts * 3);
  const nrm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = new Float32Array(totalVerts * 3);
  let hasColor = false;
  let offset = 0;
  for (const g of normalized) {
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const n = g.getAttribute('normal') as THREE.BufferAttribute;
    const u = g.getAttribute('uv') as THREE.BufferAttribute;
    const c = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    pos.set(p.array as Float32Array, offset * 3);
    nrm.set(n.array as Float32Array, offset * 3);
    uv.set(u.array as Float32Array, offset * 2);
    if (c) {
      hasColor = true;
      col.set(c.array as Float32Array, offset * 3);
    } else {
      for (let i = 0; i < p.count * 3; i += 1) col[offset * 3 + i] = 1.0;
    }
    offset += p.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (hasColor) {
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  out.userData.shared = true;
  out.computeBoundingSphere();
  return out;
}

function makeJitteredLeafCluster(
  rad: number,
  sy: number,
  cx: number,
  cy: number,
  cz: number,
  seed: number,
  aoBottom: number,
  aoTop: number,
  detail = 0,
  blossomWarmTint = false,
): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(rad, detail);
  const rng = makeRng(seed);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  // Quantize vertex hash so shared corners stay stitched cleanly
  const jitterCache = new Map<string, number>();
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
    let j = jitterCache.get(key);
    if (j === undefined) {
      j = detail >= 1 ? 0.90 + rng() * 0.18 : 0.84 + rng() * 0.3;
      jitterCache.set(key, j);
    }
    const nx = x * j + cx;
    const ny = y * j * sy + cy;
    const nz = z * j + cz;
    pos.setXYZ(i, nx, ny, nz);
    const hFrac = Math.max(0, Math.min(1, (y / Math.max(0.01, rad) + 1) * 0.5));
    const shade = aoBottom + (aoTop - aoBottom) * hFrac;
    if (blossomWarmTint) {
      colors[i * 3] = shade * 1.04;
      colors[i * 3 + 1] = shade * 0.95;
      colors[i * 3 + 2] = shade;
    } else {
      colors[i * 3] = shade;
      colors[i * 3 + 1] = shade;
      colors[i * 3 + 2] = shade * 0.96;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function makeFlutedPineTier(
  radius: number,
  height: number,
  yCenter: number,
  rotY: number,
  aoBottom: number,
  aoTop: number,
): THREE.BufferGeometry {
  const radial = 7;
  const geo = new THREE.ConeGeometry(radius, height, radial, 1, false);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const hFrac = Math.max(0, Math.min(1, (y + height * 0.5) / height));
    if (r > 0.02) {
      const ang = Math.atan2(z, x);
      const flute = 0.82 + 0.24 * Math.abs(Math.sin(ang * 5));
      const droop = (1 - hFrac) * -0.14;
      pos.setXYZ(i, x * flute, y + droop, z * flute);
    }
    const shade = aoBottom + (aoTop - aoBottom) * hFrac;
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade * 1.02;
    colors[i * 3 + 2] = shade * 0.96;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.rotateY(rotY);
  geo.translate(0, yCenter, 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Shared 3-tier staggered fluted drooping pine silhouette for distant and foothill forests (0 extra draw calls).
 */
export function buildFastPineGeo(variant: 'distant' | 'foothill' = 'distant'): THREE.BufferGeometry {
  if (variant === 'foothill') {
    return mergeGeos([
      makeFlutedPineTier(1.65, 2.3, 1.9, 0.0, 0.44, 0.88),
      makeFlutedPineTier(1.22, 2.15, 3.25, 0.65, 0.52, 0.96),
      makeFlutedPineTier(0.82, 2.05, 4.55, 1.28, 0.6, 1.06),
    ]);
  }
  return mergeGeos([
    makeFlutedPineTier(1.52, 2.15, 1.85, 0.0, 0.46, 0.89),
    makeFlutedPineTier(1.12, 2.0, 3.1, 0.72, 0.54, 0.98),
    makeFlutedPineTier(0.75, 1.95, 4.35, 1.38, 0.62, 1.08),
  ]);
}

function makeLimb(
  rTop: number,
  rBot: number,
  len: number,
  x: number,
  y: number,
  z: number,
  rotX: number,
  rotZ: number,
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, 6);
  g.translate(0, len * 0.5, 0);
  g.rotateX(rotX);
  g.rotateZ(rotZ);
  g.translate(x, y, z);
  return g;
}

let cachedPrototypes: Record<FloraSpecies, SpeciesPrototypes> | null = null;

function getFloraPrototypes(): Record<FloraSpecies, SpeciesPrototypes> {
  if (cachedPrototypes) return cachedPrototypes;

  // Oak / Park — flared root trunk + forked limbs + lush 10-cluster organic crown
  const oakTrunk = mergeGeos([
    makeLimb(0.18, 0.34, 0.9, 0, 0, 0, 0, 0),
    makeLimb(0.14, 0.19, 1.9, 0, 0.8, 0, 0.04, -0.03),
    makeLimb(0.08, 0.13, 1.35, 0.04, 2.05, 0.02, 0.25, -0.58),
    makeLimb(0.08, 0.13, 1.3, -0.03, 2.1, -0.02, -0.35, 0.52),
    makeLimb(0.07, 0.11, 1.15, 0.01, 2.25, -0.03, 0.58, 0.18),
  ]);
  const oakClusters: Array<[number, number, number, number, number]> = [
    [0.95, 0.72, 0, 3.65, 0],
    [0.82, 0.68, -0.78, 3.15, 0.38],
    [0.86, 0.7, 0.82, 3.22, -0.34],
    [0.78, 0.68, 0.22, 3.28, 0.78],
    [0.76, 0.66, -0.32, 3.18, -0.76],
    [0.72, 0.68, -0.54, 3.85, -0.22],
    [0.74, 0.68, 0.56, 3.82, 0.26],
    [0.64, 0.65, 0.05, 4.22, 0.12],
    [0.58, 0.62, -0.92, 2.86, -0.18],
    [0.6, 0.62, 0.88, 2.9, 0.42],
  ];
  const oakFoliage = mergeGeos(
    oakClusters.map(([r, sy, x, y, z], i) =>
      makeJitteredLeafCluster(r, sy, x, y, z, 2001 + i * 31, 0.58, 1.08),
    ),
  );

  // Flowering cherry / ipê — graceful gnarled trunk + airy asymmetric blossom clouds
  const flowerTrunk = mergeGeos([
    makeLimb(0.14, 0.26, 1.85, 0, 0, 0, 0.08, -0.06),
    makeLimb(0.08, 0.13, 1.45, 0.06, 1.55, 0.08, 0.22, -0.66),
    makeLimb(0.07, 0.12, 1.4, -0.05, 1.72, -0.08, -0.42, 0.55),
    makeLimb(0.06, 0.1, 1.2, 0.04, 1.9, 0.06, 0.62, 0.2),
  ]);
  const flowerFoliage = mergeGeos([
    makeJitteredLeafCluster(0.76, 0.56, -0.82, 2.95, 0.35, 3101, 0.86, 1.12, 1, true),
    makeJitteredLeafCluster(0.84, 0.54, 0.86, 2.85, -0.22, 3127, 0.86, 1.12, 1, true),
    makeJitteredLeafCluster(0.72, 0.52, 0.12, 3.42, 0.58, 3151, 0.88, 1.14, 1, true),
    makeJitteredLeafCluster(0.68, 0.55, -0.28, 3.55, -0.46, 3187, 0.88, 1.12, 1, true),
    makeJitteredLeafCluster(0.62, 0.52, 0.42, 3.78, 0.08, 3217, 0.9, 1.14, 1, true),
    makeJitteredLeafCluster(0.56, 0.5, -0.95, 2.75, -0.35, 3251, 0.86, 1.08, 1, true),
  ]);

  // Birch — slender twin papery white stems + airy high lime-gold crown
  const birchTrunk = mergeGeos([
    makeLimb(0.08, 0.14, 3.1, -0.09, 0, -0.05, 0.03, 0.08),
    makeLimb(0.07, 0.12, 2.8, 0.11, 0, 0.07, -0.05, -0.1),
    makeLimb(0.04, 0.07, 1.1, -0.18, 2.4, -0.04, 0.18, 0.48),
    makeLimb(0.04, 0.06, 1.0, 0.22, 2.25, 0.06, -0.22, -0.42),
  ]);
  const birchFoliage = mergeGeos([
    makeJitteredLeafCluster(0.68, 0.76, -0.35, 3.35, 0.12, 4101, 0.68, 1.1),
    makeJitteredLeafCluster(0.7, 0.78, 0.4, 3.15, -0.18, 4129, 0.66, 1.1),
    makeJitteredLeafCluster(0.62, 0.82, 0.05, 3.92, 0.22, 4153, 0.72, 1.14),
    makeJitteredLeafCluster(0.56, 0.74, -0.48, 3.85, -0.28, 4177, 0.7, 1.12),
    makeJitteredLeafCluster(0.52, 0.72, 0.44, 3.72, 0.26, 4201, 0.7, 1.1),
  ]);

  // Pine — tall furrowed trunk + 5 staggered fluted drooping bough tiers
  const pineTrunk = mergeGeos([makeLimb(0.11, 0.24, 2.4, 0, 0, 0, 0, 0)]);
  const pineFoliage = mergeGeos([
    makeFlutedPineTier(1.38, 1.55, 1.95, 0.0, 0.5, 0.94),
    makeFlutedPineTier(1.18, 1.5, 2.75, 0.55, 0.54, 0.98),
    makeFlutedPineTier(0.96, 1.45, 3.55, 1.12, 0.58, 1.02),
    makeFlutedPineTier(0.72, 1.35, 4.3, 1.72, 0.62, 1.05),
    makeFlutedPineTier(0.46, 1.15, 5.0, 2.25, 0.68, 1.1),
  ]);

  // Bush cluster — multi-lobe organic ground shrub
  const bushFoliage = mergeGeos([
    makeJitteredLeafCluster(0.44, 0.72, 0, 0.26, 0, 5101, 0.74, 1.04),
    makeJitteredLeafCluster(0.34, 0.68, 0.34, 0.21, 0.18, 5129, 0.73, 1.0),
    makeJitteredLeafCluster(0.32, 0.7, -0.32, 0.2, 0.15, 5153, 0.73, 1.0),
    makeJitteredLeafCluster(0.28, 0.68, 0.06, 0.2, -0.28, 5177, 0.72, 0.98),
  ]);

  // Clipped organic hedge — wobbly boxwood mass with slight woody base tuck
  const hedgeFoliage = mergeGeos([
    makeJitteredLeafCluster(0.54, 0.85, -0.45, 0.44, 0, 6101, 0.74, 1.05),
    makeJitteredLeafCluster(0.56, 0.88, 0.0, 0.46, 0.03, 6129, 0.76, 1.08),
    makeJitteredLeafCluster(0.54, 0.85, 0.45, 0.44, -0.02, 6153, 0.74, 1.05),
  ]);
  // Flatten hedge depth cleanly along Z to sit neatly on lot border (local +X/-X runs along wall)
  hedgeFoliage.scale(1.0, 1.0, 0.42);
  hedgeFoliage.computeVertexNormals();

  cachedPrototypes = {
    oak_tree: { trunkGeo: oakTrunk, foliageGeo: oakFoliage },
    park_tree: { trunkGeo: oakTrunk, foliageGeo: oakFoliage },
    flowering_tree: { trunkGeo: flowerTrunk, foliageGeo: flowerFoliage },
    birch_tree: { trunkGeo: birchTrunk, foliageGeo: birchFoliage },
    pine_tree: { trunkGeo: pineTrunk, foliageGeo: pineFoliage },
    bush_cluster: { foliageGeo: bushFoliage },
    hedge: { foliageGeo: hedgeFoliage },
  };
  return cachedPrototypes;
}

export function isFloraSpecies(kind: string): kind is FloraSpecies {
  return (
    kind === 'oak_tree' ||
    kind === 'park_tree' ||
    kind === 'flowering_tree' ||
    kind === 'birch_tree' ||
    kind === 'pine_tree' ||
    kind === 'bush_cluster' ||
    kind === 'hedge'
  );
}

/**
 * Emits instanced organic multi-tier trees & shrubs into a parent group
 * using shared cached geometries and GPU wind-sway materials.
 */
export function appendInstancedFlora(
  parent: THREE.Group,
  buckets: Map<FloraSpecies, FloraInstanceTransform[]>,
  lib: WorldMaterialLibrary3D,
  allowShadow = true,
): void {
  const protos = getFloraPrototypes();
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  for (const [species, list] of buckets.entries()) {
    if (list.length === 0) continue;
    const proto = protos[species];
    if (proto.trunkGeo) {
      const trunkMat = species === 'birch_tree' ? lib.barkBirch : lib.barkOak;
      const trunkInst = new THREE.InstancedMesh(proto.trunkGeo, trunkMat, list.length);
      trunkInst.castShadow = allowShadow;
      trunkInst.receiveShadow = allowShadow;
      for (let i = 0; i < list.length; i += 1) {
        const t = list[i]!;
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(0, t.yaw, 0);
        dummy.scale.set(t.scale, t.scale, t.scale);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);
      }
      trunkInst.instanceMatrix.needsUpdate = true;
      parent.add(trunkInst);
    }

    const leafMat = species === 'flowering_tree' ? lib.foliageBlossom : lib.foliageOpaque;
    const leafInst = new THREE.InstancedMesh(proto.foliageGeo, leafMat, list.length);
    leafInst.castShadow = allowShadow && species !== 'bush_cluster' && species !== 'hedge';
    leafInst.receiveShadow = allowShadow;
    for (let i = 0; i < list.length; i += 1) {
      const t = list[i]!;
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.updateMatrix();
      leafInst.setMatrixAt(i, dummy.matrix);
      color.setHex(t.color);
      leafInst.setColorAt(i, color);
    }
    leafInst.instanceMatrix.needsUpdate = true;
    if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
    parent.add(leafInst);
  }
}

/**
 * Deterministic natural palette tints for each flora species so forests & parks look rich and alive.
 */
export function pickFloraColor(species: FloraSpecies, tx: number, ty: number): number {
  const h = Math.abs(Math.imul(tx, 374761393) ^ Math.imul(ty, 668265263)) % 100;
  switch (species) {
    case 'flowering_tree': {
      // Vibrant cherry blossom & golden ipê palette — warm, zero dusty mauve cast
      const pal = [0xffa8c2, 0xffbfd0, 0xf7b2c6, 0xf4ce63, 0xff9fba];
      return pal[h % pal.length]!;
    }
    case 'birch_tree': {
      const pal = [0x82ae4e, 0x93ba54, 0x76a244, 0xa8c058];
      return pal[h % pal.length]!;
    }
    case 'pine_tree': {
      const pal = [0x264b30, 0x2c5636, 0x214129, 0x315c3b];
      return pal[h % pal.length]!;
    }
    case 'oak_tree': {
      const pal = [0x356933, 0x3f7539, 0x2d5b2d, 0x4b7f3a, 0x396c30];
      return pal[h % pal.length]!;
    }
    case 'park_tree': {
      const pal = [0x3e7d3c, 0x498a42, 0x357034, 0x529248];
      return pal[h % pal.length]!;
    }
    case 'hedge': {
      const pal = [0x457f3d, 0x4e8a45, 0x3e7437];
      return pal[h % pal.length]!;
    }
    case 'bush_cluster':
    default: {
      const pal = [0x4d8a42, 0x58964b, 0x447c3c, 0x629e52];
      return pal[h % pal.length]!;
    }
  }
}

/**
 * Builds a perimeter distant tree-line skirt immediately outside the 288x288 playable world
 * so the terrain blends smoothly into forested valley foothills.
 */
export function buildDistantTreeLine3D(
  lib: WorldMaterialLibrary3D,
  shouldSkipPoint?: (worldX: number, worldZ: number) => boolean,
): THREE.Group {
  const group = new THREE.Group();
  const worldSpan = WORLD_SIZE_TILES * TILE_WORLD_SIZE;
  const rng = makeRng(9091);
  const perSide = 56;
  const pineMats: Array<{ x: number; z: number; yaw: number; scale: number; color: number }> = [];
  const oakMats: Array<{ x: number; z: number; yaw: number; scale: number; color: number }> = [];

  for (let side = 0; side < 4; side += 1) {
    for (let i = 0; i < perSide; i += 1) {
      const along = ((i + rng() * 0.85) / perSide) * (worldSpan + 52) - 26;
      const depth = 8 + rng() * 44;
      const x = side === 0 || side === 1 ? along : side === 2 ? -depth : worldSpan + depth;
      const z = side === 2 || side === 3 ? along : side === 0 ? -depth : worldSpan + depth;
      const scale = 1.65 + rng() * 1.65;
      const yaw = rng() * Math.PI * 2;
      if (shouldSkipPoint?.(x, z)) continue;
      if (rng() > 0.45) {
        pineMats.push({ x, z, yaw, scale, color: pickFloraColor('pine_tree', Math.round(x), Math.round(z)) });
      } else {
        oakMats.push({ x, z, yaw, scale: scale * 0.92, color: pickFloraColor('oak_tree', Math.round(x), Math.round(z)) });
      }
    }
  }

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const addFastSilhouettes = (
    items: typeof pineMats,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
  ) => {
    if (items.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, items.length);
    inst.castShadow = false;
    inst.receiveShadow = false;
    for (let i = 0; i < items.length; i += 1) {
      const t = items[i]!;
      dummy.position.set(t.x, -0.08, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      col.setHex(t.color);
      inst.setColorAt(i, col);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  };

  const fastPine = buildFastPineGeo('distant');
  const fastOak = mergeGeos([
    makeJitteredLeafCluster(1.65, 0.78, 0, 3.2, 0, 7701, 0.58, 1.06),
  ]);
  const fastTrunk = mergeGeos([makeLimb(0.16, 0.28, 2.2, 0, 0, 0, 0, 0)]);

  const allItems = [...pineMats, ...oakMats];
  if (allItems.length > 0) {
    const tInst = new THREE.InstancedMesh(fastTrunk, lib.barkOak, allItems.length);
    tInst.castShadow = false;
    tInst.receiveShadow = false;
    for (let i = 0; i < allItems.length; i += 1) {
      const t = allItems[i]!;
      dummy.position.set(t.x, -0.08, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.updateMatrix();
      tInst.setMatrixAt(i, dummy.matrix);
    }
    tInst.instanceMatrix.needsUpdate = true;
    group.add(tInst);
  }
  addFastSilhouettes(pineMats, fastPine, lib.foliageOpaque);
  addFastSilhouettes(oakMats, fastOak, lib.foliageOpaque);
  return group;
}

export interface FoothillTreePlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  isPine: boolean;
  color: number;
}

/**
 * Instanced pine & oak silhouette clusters seated directly onto displaced foothill slopes
 * behind Vila Aurora & Serra Verde (caller skips Porto Sol's coastal bay arc).
 */
export function buildFoothillTreeClusters3D(
  lib: WorldMaterialLibrary3D,
  placements: ReadonlyArray<FoothillTreePlacement>,
  shouldSkipPoint?: (worldX: number, worldZ: number) => boolean,
): THREE.Group {
  const group = new THREE.Group();
  const filtered = shouldSkipPoint
    ? placements.filter((p) => !shouldSkipPoint(p.x, p.z))
    : placements;
  if (filtered.length === 0) return group;

  const pines: FoothillTreePlacement[] = [];
  const oaks: FoothillTreePlacement[] = [];
  for (const p of filtered) {
    if (p.isPine) pines.push(p);
    else oaks.push(p);
  }

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const fastPine = buildFastPineGeo('foothill');
  const fastOak = mergeGeos([
    makeJitteredLeafCluster(1.8, 0.82, 0, 3.1, 0, 8113, 0.54, 1.04),
  ]);
  const fastTrunk = mergeGeos([makeLimb(0.18, 0.3, 2.1, 0, 0, 0, 0, 0)]);

  const tInst = new THREE.InstancedMesh(fastTrunk, lib.barkOak, filtered.length);
  tInst.castShadow = false;
  tInst.receiveShadow = false;
  for (let i = 0; i < filtered.length; i += 1) {
    const t = filtered[i]!;
    dummy.position.set(t.x, t.y - 0.6, t.z);
    dummy.rotation.set(0, t.yaw, 0);
    dummy.scale.set(t.scale, t.scale, t.scale);
    dummy.updateMatrix();
    tInst.setMatrixAt(i, dummy.matrix);
  }
  tInst.instanceMatrix.needsUpdate = true;
  group.add(tInst);

  const addCanopy = (items: FoothillTreePlacement[], geo: THREE.BufferGeometry) => {
    if (items.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, lib.foliageOpaque, items.length);
    inst.castShadow = false;
    inst.receiveShadow = false;
    for (let i = 0; i < items.length; i += 1) {
      const t = items[i]!;
      dummy.position.set(t.x, t.y - 0.6, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      col.setHex(t.color);
      inst.setColorAt(i, col);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  };

  addCanopy(pines, fastPine);
  addCanopy(oaks, fastOak);
  return group;
}
