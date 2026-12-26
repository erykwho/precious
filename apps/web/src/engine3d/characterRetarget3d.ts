import * as THREE from 'three';
import type { PlayerAppearance } from '@precious/core';

export const PALETTE_SLOT_COUNT = 16;

export const PALETTE_SLOT = {
  Skin: 0,
  SkinDarker: 1,
  Hair: 2,
  Eyebrows: 3,
  Eye: 4,
  TopOuter: 5,
  TopInner: 6,
  Accent: 7,
  Bottom: 8,
  BottomTrim: 9,
  Shoes: 10,
  ShoeSole: 11,
  Helmet: 12,
  FacialHair: 13,
} as const;

export type PaletteSlotIndex = (typeof PALETTE_SLOT)[keyof typeof PALETTE_SLOT];

export type ConsolidatedMeshBucket = 'body' | 'head' | 'hair';

export interface PrimitiveClassification {
  bucket: ConsolidatedMeshBucket;
  slot: PaletteSlotIndex;
}

/**
 * Classifies a Quaternius Modular Men/Women primitive by BOTH `(meshPartName, materialName)`
 * so shared material names across body/head/feet (e.g. Formal `Red` hair+heels,
 * Casual `Purple` hoodie+shoes) are always mapped to the correct semantic zone.
 */
export function classifyCharacterPrimitive(
  meshName: string,
  materialName: string,
  triCount: number,
): PrimitiveClassification {
  const mLow = meshName.toLowerCase();
  const matLow = materialName.toLowerCase();

  const isHead = mLow.includes('head');
  const isBody = mLow.includes('body');
  const isLegs = mLow.includes('legs');
  const isFeet = mLow.includes('feet');

  if (isHead) {
    if (matLow === 'skin') {
      return { bucket: 'head', slot: PALETTE_SLOT.Skin };
    }
    if (matLow.includes('skin_darker') || matLow.includes('lip')) {
      return { bucket: 'head', slot: PALETTE_SLOT.SkinDarker };
    }
    if (matLow.includes('eyebrow') || matLow === 'hair_brown') {
      return { bucket: 'head', slot: PALETTE_SLOT.Eyebrows };
    }
    if (matLow === 'eye' || (matLow === 'brown' && triCount <= 80)) {
      return { bucket: 'head', slot: PALETTE_SLOT.Eye };
    }
    if (matLow.includes('moustache') || matLow.includes('beard') || matLow.includes('mustache')) {
      return { bucket: 'head', slot: PALETTE_SLOT.FacialHair };
    }
    if (matLow.includes('worker_yellow') || matLow.includes('helmet') || matLow.includes('hat')) {
      return { bucket: 'hair', slot: PALETTE_SLOT.Helmet };
    }
    // Primary sculpted hair on Head (Hair, Hair_Blond, Red, DarkBrown, etc.)
    return { bucket: 'hair', slot: PALETTE_SLOT.Hair };
  }

  if (isFeet) {
    if (matLow === 'skin') {
      return { bucket: 'body', slot: PALETTE_SLOT.Skin };
    }
    if (matLow === 'white' || matLow === 'grey' || matLow === 'gray') {
      // Casual / Casual2 / Worker light soles or sneakers
      if (mLow.includes('casual_feet') && matLow === 'grey') {
        return { bucket: 'body', slot: PALETTE_SLOT.Shoes };
      }
      return { bucket: 'body', slot: PALETTE_SLOT.ShoeSole };
    }
    return { bucket: 'body', slot: PALETTE_SLOT.Shoes };
  }

  if (isLegs) {
    if (matLow === 'skin') {
      return { bucket: 'body', slot: PALETTE_SLOT.Skin };
    }
    if (matLow === 'brown2' || matLow.includes('belt')) {
      return { bucket: 'body', slot: PALETTE_SLOT.BottomTrim };
    }
    // Formal female dress lower skirt shares LimeGreen with upper dress
    if (mLow.includes('formal') && matLow.includes('green')) {
      return { bucket: 'body', slot: PALETTE_SLOT.TopOuter };
    }
    return { bucket: 'body', slot: PALETTE_SLOT.Bottom };
  }

  if (isBody) {
    if (matLow === 'skin') {
      return { bucket: 'body', slot: PALETTE_SLOT.Skin };
    }
    if (
      matLow.includes('tie') ||
      matLow.includes('gold') ||
      matLow.includes('worker_yellow')
    ) {
      return { bucket: 'body', slot: PALETTE_SLOT.Accent };
    }
    if (
      (matLow === 'white' && (mLow.includes('suit') || mLow.includes('worker'))) ||
      (matLow === 'lightbrown' && mLow.includes('worker'))
    ) {
      return { bucket: 'body', slot: PALETTE_SLOT.TopInner };
    }
    return { bucket: 'body', slot: PALETTE_SLOT.TopOuter };
  }

  // Fallback for any unexpected part name
  if (matLow === 'skin') return { bucket: 'body', slot: PALETTE_SLOT.Skin };
  return { bucket: 'body', slot: PALETTE_SLOT.TopOuter };
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function hexToRgbTuple(hex: number): [number, number, number] {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

function mixHex(hexA: number, hexB: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const [r1, g1, b1] = hexToRgbTuple(hexA);
  const [r2, g2, b2] = hexToRgbTuple(hexB);
  const r = clampByte(r1 + (r2 - r1) * k);
  const g = clampByte(g1 + (g2 - g1) * k);
  const b = clampByte(b1 + (b2 - b1) * k);
  return (r << 16) | (g << 8) | b;
}

function mulHex(hex: number, factor: number): number {
  const [r, g, b] = hexToRgbTuple(hex);
  return (clampByte(r * factor) << 16) | (clampByte(g * factor) << 8) | clampByte(b * factor);
}

function getColorSaturationAndLum(hex: number): { sat: number; lum: number } {
  const [r, g, b] = hexToRgbTuple(hex);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const lum = (max + min) * 0.5;
  const d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * lum - 1));
  return { sat, lum };
}

/**
 * Applies idempotent-safe age graying for characters age >= 50 so both un-aged
 * snapshots (e.g. LifeSummary) and pre-aged live appearances look natural.
 */
export function resolveAgedHairHex(hairHex: number, ageYears?: number): number {
  if (typeof ageYears !== 'number' || !Number.isFinite(ageYears) || ageYears < 50) {
    return hairHex;
  }
  const { sat, lum } = getColorSaturationAndLum(hairHex);
  // Already silvered by core computeAgedAppearance — do not double-wash
  if (sat <= 0.14 && lum >= 0.62) {
    return hairHex;
  }
  const grayFactor = Math.max(0, Math.min(1, (ageYears - 48) / 28));
  return mixHex(hairHex, 0xd1d5db, grayFactor * 0.85);
}

/**
 * Fills a 16-slot RGBA palette buffer (64 bytes) from all 14 PlayerAppearance fields + age.
 */
export function fillCharacterPaletteBytes(
  data: Uint8Array,
  appearance: PlayerAppearance,
  ageYears?: number,
): void {
  const skin = appearance.skinHex;
  const agedHair = resolveAgedHairHex(appearance.hairHex, ageYears);
  const hasDistinctJacket = appearance.jacketHex !== appearance.shirtHex;
  const topOuter = hasDistinctJacket ? appearance.jacketHex : appearance.shirtHex;
  const topInner = hasDistinctJacket ? appearance.shirtHex : mixHex(appearance.shirtHex, 0xf1f5f9, 0.72);
  const eyebrows = mulHex(agedHair, 0.72);
  const eyeColor = 0x1c2430;
  const bottomTrim = mixHex(appearance.pantsHex, 0x261d17, 0.65);
  const shoeSole = mixHex(appearance.shoeHex, 0xe5e7eb, 0.78);
  const helmet = mixHex(0xfacc15, appearance.accentHex, 0.25);
  const facialHair = appearance.facialHair === 'none' ? skin : agedHair;

  const slots: number[] = [
    skin, // 0: Skin
    mulHex(skin, 0.84), // 1: SkinDarker
    agedHair, // 2: Hair
    eyebrows, // 3: Eyebrows
    eyeColor, // 4: Eye
    topOuter, // 5: TopOuter
    topInner, // 6: TopInner
    appearance.accentHex, // 7: Accent
    appearance.pantsHex, // 8: Bottom
    bottomTrim, // 9: BottomTrim
    appearance.shoeHex, // 10: Shoes
    shoeSole, // 11: ShoeSole
    helmet, // 12: Helmet
    facialHair, // 13: FacialHair
    0xffffff, // 14: Reserved
    0xffffff, // 15: Reserved
  ];

  for (let i = 0; i < PALETTE_SLOT_COUNT; i += 1) {
    const hex = slots[i] ?? 0xffffff;
    data[i * 4] = (hex >> 16) & 0xff;
    data[i * 4 + 1] = (hex >> 8) & 0xff;
    data[i * 4 + 2] = hex & 0xff;
    data[i * 4 + 3] = 255;
  }
}

export function createCharacterPaletteTexture(
  appearance: PlayerAppearance,
  ageYears?: number,
): THREE.DataTexture {
  const data = new Uint8Array(PALETTE_SLOT_COUNT * 4);
  fillCharacterPaletteBytes(data, appearance, ageYears);
  const tex = new THREE.DataTexture(data, PALETTE_SLOT_COUNT, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function updateCharacterPaletteTexture(
  tex: THREE.DataTexture,
  appearance: PlayerAppearance,
  ageYears?: number,
): void {
  const img = tex.image as { data: Uint8Array };
  fillCharacterPaletteBytes(img.data, appearance, ageYears);
  tex.needsUpdate = true;
}

interface ExtractedPrimitive {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  skinIndices: Uint16Array;
  skinWeights: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
}

function extractRestPosePrimitive(
  sm: THREE.SkinnedMesh,
  slot: PaletteSlotIndex,
  boneIndexRemap: Int32Array | null,
): ExtractedPrimitive {
  const geo = sm.geometry;
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const nrmAttr = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const idxAttr = geo.getAttribute('skinIndex') as THREE.BufferAttribute;
  const wgtAttr = geo.getAttribute('skinWeight') as THREE.BufferAttribute;
  const vCount = posAttr.count;

  const positions = new Float32Array(vCount * 3);
  const normals = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);
  const skinIndices = new Uint16Array(vCount * 4);
  const skinWeights = new Float32Array(vCount * 4);

  const uVal = (slot + 0.5) / PALETTE_SLOT_COUNT;
  const tmpPos = new THREE.Vector3();
  const tmpNrm = new THREE.Vector3();

  // Compute exact mesh-to-world bind normal matrix from skeleton bone 0 (all bind matrices transform
  // the primitive's quantized local space identically into meters in world space).
  const normalMat = new THREE.Matrix3();
  const bindWorldMat = new THREE.Matrix4();
  if (sm.skeleton.bones.length > 0 && sm.skeleton.boneInverses.length > 0) {
    bindWorldMat
      .copy(sm.skeleton.bones[0]!.matrixWorld)
      .multiply(sm.skeleton.boneInverses[0]!)
      .multiply(sm.bindMatrix);
  } else {
    bindWorldMat.copy(sm.matrixWorld);
  }
  normalMat.getNormalMatrix(bindWorldMat);

  sm.skeleton.update();

  for (let i = 0; i < vCount; i += 1) {
    tmpPos.fromBufferAttribute(posAttr, i);
    sm.applyBoneTransform(i, tmpPos);
    // applyBoneTransform outputs in mesh local space; transform to scene world meters
    tmpPos.applyMatrix4(sm.matrixWorld);
    positions[i * 3] = tmpPos.x;
    positions[i * 3 + 1] = tmpPos.y;
    positions[i * 3 + 2] = tmpPos.z;

    if (nrmAttr) {
      tmpNrm.fromBufferAttribute(nrmAttr, i).applyMatrix3(normalMat).normalize();
    } else {
      tmpNrm.set(0, 1, 0);
    }
    normals[i * 3] = tmpNrm.x;
    normals[i * 3 + 1] = tmpNrm.y;
    normals[i * 3 + 2] = tmpNrm.z;

    uvs[i * 2] = uVal;
    uvs[i * 2 + 1] = 0.5;

    const b0 = Math.round(idxAttr.getX(i));
    const b1 = Math.round(idxAttr.getY(i));
    const b2 = Math.round(idxAttr.getZ(i));
    const b3 = Math.round(idxAttr.getW(i));
    skinIndices[i * 4] = boneIndexRemap ? Math.max(0, boneIndexRemap[b0] ?? 0) : b0;
    skinIndices[i * 4 + 1] = boneIndexRemap ? Math.max(0, boneIndexRemap[b1] ?? 0) : b1;
    skinIndices[i * 4 + 2] = boneIndexRemap ? Math.max(0, boneIndexRemap[b2] ?? 0) : b2;
    skinIndices[i * 4 + 3] = boneIndexRemap ? Math.max(0, boneIndexRemap[b3] ?? 0) : b3;

    let w0 = wgtAttr.getX(i);
    let w1 = wgtAttr.getY(i);
    let w2 = wgtAttr.getZ(i);
    let w3 = wgtAttr.getW(i);
    const wSum = w0 + w1 + w2 + w3;
    if (wSum > 1e-6) {
      const inv = 1 / wSum;
      w0 *= inv;
      w1 *= inv;
      w2 *= inv;
      w3 *= inv;
    } else {
      w0 = 1;
      w1 = 0;
      w2 = 0;
      w3 = 0;
    }
    skinWeights[i * 4] = w0;
    skinWeights[i * 4 + 1] = w1;
    skinWeights[i * 4 + 2] = w2;
    skinWeights[i * 4 + 3] = w3;
  }

  let indices: Uint32Array;
  if (geo.index) {
    const idxCount = geo.index.count;
    indices = new Uint32Array(idxCount);
    for (let i = 0; i < idxCount; i += 1) {
      indices[i] = geo.index.getX(i);
    }
  } else {
    indices = new Uint32Array(vCount);
    for (let i = 0; i < vCount; i += 1) {
      indices[i] = i;
    }
  }

  return { positions, normals, uvs, skinIndices, skinWeights, indices, vertexCount: vCount };
}

function mergeExtractedPrimitives(parts: ExtractedPrimitive[]): THREE.BufferGeometry | null {
  if (parts.length === 0) return null;
  let totalVerts = 0;
  let totalIdx = 0;
  for (const p of parts) {
    totalVerts += p.vertexCount;
    totalIdx += p.indices.length;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const skinIndices = new Uint16Array(totalVerts * 4);
  const skinWeights = new Float32Array(totalVerts * 4);
  const indices = totalVerts > 65535 ? new Uint32Array(totalIdx) : new Uint16Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const p of parts) {
    positions.set(p.positions, vOff * 3);
    normals.set(p.normals, vOff * 3);
    uvs.set(p.uvs, vOff * 2);
    skinIndices.set(p.skinIndices, vOff * 4);
    skinWeights.set(p.skinWeights, vOff * 4);
    for (let i = 0; i < p.indices.length; i += 1) {
      indices[iOff + i] = p.indices[i]! + vOff;
    }
    vOff += p.vertexCount;
    iOff += p.indices.length;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  out.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  out.userData.shared = true;
  return out;
}

export interface ConsolidatedCharacterMetrics {
  rawMinY: number;
  rawMaxY: number;
  rawHeight: number;
  targetHeight: number;
  scaleFactor: number;
  groundOffsetY: number;
  skeletonFamily: 'male' | 'female';
}

/**
 * Consolidates a loaded Quaternius Modular Men/Women GLTF scene into a clean,
 * normalized, meter-scale template with <= 3 GPU SkinnedMeshes (`CharacterBody`,
 * `CharacterHead`, `CharacterHair`), one unified Skeleton, matte PBR material,
 * feet strictly grounded at y = 0.00m, and +X forward orientation (matching Precious).
 */
export function consolidateQuaterniusTemplate(
  rawScene: THREE.Group,
  archetypeId: string,
): { scene: THREE.Group; metrics: ConsolidatedCharacterMetrics } {
  rawScene.updateMatrixWorld(true);

  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  rawScene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      skinnedMeshes.push(obj as THREE.SkinnedMesh);
    }
  });

  const isFemale = archetypeId.startsWith('female');
  const targetHeight = isFemale ? 1.68 : 1.76;

  if (skinnedMeshes.length === 0) {
    return {
      scene: rawScene,
      metrics: {
        rawMinY: 0,
        rawMaxY: targetHeight,
        rawHeight: targetHeight,
        targetHeight,
        scaleFactor: 1,
        groundOffsetY: 0,
        skeletonFamily: isFemale ? 'female' : 'male',
      },
    };
  }

  const primaryBones = skinnedMeshes[0]!.skeleton.bones;
  const boneIndexByName = new Map<string, number>();
  for (let i = 0; i < primaryBones.length; i += 1) {
    boneIndexByName.set(primaryBones[i]!.name, i);
  }

  // Locate the armature root ancestor containing the primary bones
  let armatureRoot: THREE.Object3D = primaryBones[0]!;
  while (armatureRoot.parent && armatureRoot.parent !== rawScene) {
    armatureRoot = armatureRoot.parent;
  }

  const buckets: Record<ConsolidatedMeshBucket, ExtractedPrimitive[]> = {
    body: [],
    head: [],
    hair: [],
  };

  for (const sm of skinnedMeshes) {
    const mat = Array.isArray(sm.material) ? sm.material[0] : sm.material;
    const matName = mat?.name ?? '';
    const triCount = sm.geometry.index
      ? sm.geometry.index.count / 3
      : (sm.geometry.attributes.position?.count ?? 0) / 3;
    const { bucket, slot } = classifyCharacterPrimitive(sm.name, matName, triCount);

    let remap: Int32Array | null = null;
    if (sm.skeleton.bones !== primaryBones) {
      let differs = sm.skeleton.bones.length !== primaryBones.length;
      if (!differs) {
        for (let bi = 0; bi < primaryBones.length; bi += 1) {
          if (sm.skeleton.bones[bi]!.name !== primaryBones[bi]!.name) {
            differs = true;
            break;
          }
        }
      }
      if (differs) {
        remap = new Int32Array(sm.skeleton.bones.length);
        for (let bi = 0; bi < sm.skeleton.bones.length; bi += 1) {
          remap[bi] = boneIndexByName.get(sm.skeleton.bones[bi]!.name) ?? 0;
        }
      }
    }

    buckets[bucket].push(extractRestPosePrimitive(sm, slot, remap));
  }

  const bodyGeo = mergeExtractedPrimitives(buckets.body);
  const headGeo = mergeExtractedPrimitives(buckets.head);
  const hairGeo = mergeExtractedPrimitives(buckets.hair);

  // Measure exact world bind bounds in meters
  const bounds = new THREE.Box3();
  for (const geo of [bodyGeo, headGeo, hairGeo]) {
    if (geo?.boundingBox) {
      bounds.union(geo.boundingBox);
    }
  }
  const rawMinY = Number.isFinite(bounds.min.y) ? bounds.min.y : 0;
  const rawMaxY = Number.isFinite(bounds.max.y) ? bounds.max.y : targetHeight;
  const rawHeight = Math.max(0.5, rawMaxY - rawMinY);
  const scaleFactor = targetHeight / rawHeight;
  const groundOffsetY = -rawMinY * scaleFactor;

  // Build clean consolidated root -> modelPivot (oriented +X forward, normalized to targetHeight & y=0)
  const consolidated = new THREE.Group();
  consolidated.name = `Consolidated_${archetypeId}`;

  const modelPivot = new THREE.Group();
  modelPivot.name = 'CharacterModelPivot';
  modelPivot.rotation.y = Math.PI / 2; // Map Quaternius +Z forward -> Precious +X forward
  modelPivot.scale.setScalar(scaleFactor);
  modelPivot.position.set(0, groundOffsetY, 0);
  consolidated.add(modelPivot);

  // Move armature hierarchy intact under modelPivot (preserving exact world matrices at scale=1 before pivot)
  const armatureHolder = new THREE.Group();
  armatureHolder.name = 'ArmatureHolder';
  armatureHolder.add(armatureRoot);
  modelPivot.add(armatureHolder);

  // Compute unified boneInverses in modelPivot local space (meters, +Z forward) BEFORE scaling pivot
  // by resetting modelPivot transform temporarily while computing inverse bind matrices
  modelPivot.scale.set(1, 1, 1);
  modelPivot.position.set(0, 0, 0);
  modelPivot.rotation.set(0, 0, 0);
  consolidated.updateMatrixWorld(true);

  const unifiedBoneInverses: THREE.Matrix4[] = [];
  for (let i = 0; i < primaryBones.length; i += 1) {
    unifiedBoneInverses.push(new THREE.Matrix4().copy(primaryBones[i]!.matrixWorld).invert());
  }
  const unifiedSkeleton = new THREE.Skeleton(primaryBones, unifiedBoneInverses);

  const defaultPaletteMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.02,
    emissive: 0x263244,
    emissiveIntensity: 0,
  });
  defaultPaletteMat.userData.shared = true;

  const attachSkinnedBucket = (geo: THREE.BufferGeometry | null, name: string, castShadow: boolean) => {
    if (!geo) return;
    const sm = new THREE.SkinnedMesh(geo, defaultPaletteMat);
    sm.name = name;
    sm.castShadow = castShadow;
    sm.receiveShadow = true;
    sm.frustumCulled = false; // Skinned animations can move bounds beyond bind AABB
    modelPivot.add(sm);
    sm.bind(unifiedSkeleton, new THREE.Matrix4());
  };

  attachSkinnedBucket(bodyGeo, 'CharacterBody', true);
  attachSkinnedBucket(headGeo, 'CharacterHead', true);
  attachSkinnedBucket(hairGeo, 'CharacterHair', false);

  // Restore exact normalization & +X forward pivot transform
  modelPivot.rotation.y = Math.PI / 2;
  modelPivot.scale.setScalar(scaleFactor);
  modelPivot.position.set(0, groundOffsetY, 0);
  consolidated.updateMatrixWorld(true);

  const metrics: ConsolidatedCharacterMetrics = {
    rawMinY,
    rawMaxY,
    rawHeight,
    targetHeight,
    scaleFactor,
    groundOffsetY,
    skeletonFamily: isFemale ? 'female' : 'male',
  };
  consolidated.userData.characterMetrics = metrics;

  // Dispose old raw mesh geometries/materials that are no longer referenced
  for (const sm of skinnedMeshes) {
    sm.geometry.dispose();
    if (Array.isArray(sm.material)) {
      for (const m of sm.material) m.dispose();
    } else if (sm.material) {
      sm.material.dispose();
    }
    sm.skeleton.dispose();
  }

  return { scene: consolidated, metrics };
}

/**
 * Exact Three.js sanitized bone mapping from UAL (`AnimationLibrary_Godot_Standard`)
 * to Quaternius Modular Men/Women FK rigs (Three.js strips `.` via PropertyBinding.sanitizeNodeName).
 */
export const UAL_TO_QUATERNIUS_BONES: Readonly<Record<string, string>> = {
  'DEF-hips': 'Hips',
  'DEF-spine001': 'Abdomen',
  'DEF-spine002': 'Torso',
  'DEF-spine003': 'Chest',
  'DEF-neck': 'Neck',
  'DEF-head': 'Head',
  'DEF-shoulderL': 'ShoulderL',
  'DEF-upper_armL': 'UpperArmL',
  'DEF-forearmL': 'LowerArmL',
  'DEF-handL': 'HandL',
  'DEF-shoulderR': 'ShoulderR',
  'DEF-upper_armR': 'UpperArmR',
  'DEF-forearmR': 'LowerArmR',
  'DEF-handR': 'HandR',
  'DEF-thighL': 'UpperLegL',
  'DEF-shinL': 'LowerLegL',
  'DEF-footL': 'FootL',
  'DEF-thighR': 'UpperLegR',
  'DEF-shinR': 'LowerLegR',
  'DEF-footR': 'FootR',
};

const RETARGET_CHAIN_ORDER: readonly string[] = [
  'DEF-hips',
  'DEF-spine001',
  'DEF-spine002',
  'DEF-spine003',
  'DEF-neck',
  'DEF-head',
  'DEF-shoulderL',
  'DEF-upper_armL',
  'DEF-forearmL',
  'DEF-handL',
  'DEF-shoulderR',
  'DEF-upper_armR',
  'DEF-forearmR',
  'DEF-handR',
  'DEF-thighL',
  'DEF-shinL',
  'DEF-footL',
  'DEF-thighR',
  'DEF-shinR',
  'DEF-footR',
];

function collectNodesByName(root: THREE.Object3D): Map<string, THREE.Object3D> {
  const map = new Map<string, THREE.Object3D>();
  root.traverse((obj) => {
    if (obj.name && !map.has(obj.name)) {
      map.set(obj.name, obj);
    }
  });
  return map;
}

function getWorldQuat(obj: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  return obj.getWorldQuaternion(out);
}

/**
 * World-space rest-pose delta retargeting from UAL FK T-pose to Quaternius Modular Men/Women FK T-pose.
 *
 * Solves all three anatomical traps between UAL, Men, and Women:
 * 1. Different bone roll conventions (90° arm roll difference + 90° male leg roll vs 0° female leg roll).
 * 2. Different female leg parentage (`UpperLegL/R <- Root` instead of `<- Hips`): applies scaled hips
 *    translation delta to `Root.position` so upper body and legs move together with 0.0000m pelvis tear!
 * 3. Hemisphere quaternion continuity (`dot >= 0` across adjacent keyframes) to eliminate slerp flips.
 */
export function retargetUalClipToQuaterniusRig(
  srcClip: THREE.AnimationClip,
  srcRestRoot: THREE.Object3D,
  tgtRestRoot: THREE.Object3D,
  outputName: string,
): THREE.AnimationClip {
  // Clone source rest hierarchy so evaluating the AnimationMixer never mutates cached rest nodes
  const srcEvalRoot = srcRestRoot.clone(true);
  srcEvalRoot.updateMatrixWorld(true);
  srcRestRoot.updateMatrixWorld(true);

  // Isolate target armature into an identity root so BOTH UAL and Quaternius rest poses
  // share identical +Z forward, +Y up, 1.0 world scale (independent of CharacterModelPivot!).
  // Note: @gltf-transform/cli flatten removes CharacterArmature, so ArmatureHolder is the canonical pre-pivot root.
  const rawTgtNodes = collectNodesByName(tgtRestRoot);
  const armatureNode =
    rawTgtNodes.get('ArmatureHolder') ??
    rawTgtNodes.get('CharacterArmature') ??
    (rawTgtNodes.get('Root')?.parent && rawTgtNodes.get('Root')!.parent!.name !== 'CharacterModelPivot'
      ? rawTgtNodes.get('Root')!.parent
      : null);
  const tgtAlignRoot = new THREE.Group();
  if (armatureNode) {
    tgtAlignRoot.add(armatureNode.clone(true));
  } else {
    tgtAlignRoot.add(tgtRestRoot.clone(true));
  }
  tgtAlignRoot.updateMatrixWorld(true);

  const srcRestNodes = collectNodesByName(srcRestRoot);
  const srcEvalNodes = collectNodesByName(srcEvalRoot);
  const tgtRestNodes = collectNodesByName(tgtAlignRoot);

  // Measure rest-pose world quaternions & hips heights
  const srcRestWorldQ = new Map<string, THREE.Quaternion>();
  const tgtRestWorldQ = new Map<string, THREE.Quaternion>();
  for (const srcName of RETARGET_CHAIN_ORDER) {
    const tgtName = UAL_TO_QUATERNIUS_BONES[srcName];
    const sNode = srcRestNodes.get(srcName);
    const tNode = tgtName ? tgtRestNodes.get(tgtName) : undefined;
    if (sNode && tNode) {
      srcRestWorldQ.set(srcName, getWorldQuat(sNode, new THREE.Quaternion()));
      tgtRestWorldQ.set(tgtName!, getWorldQuat(tNode, new THREE.Quaternion()));
    }
  }

  // Also cache target parent rest world quaternions for Root/Hips/Chest/etc.
  const tgtRootNode = tgtRestNodes.get('Root');
  const tgtHipsNode = tgtRestNodes.get('Hips');
  const srcHipsRestNode = srcRestNodes.get('DEF-hips');
  const srcHipsEvalNode = srcEvalNodes.get('DEF-hips');

  const srcHipsRestPos = new THREE.Vector3();
  const tgtHipsRestPos = new THREE.Vector3();
  const tgtRootRestLocalPos = new THREE.Vector3();
  const tgtRootParentInvMat = new THREE.Matrix4();
  const tgtRootParentWorldQ = new THREE.Quaternion();

  if (srcHipsRestNode) srcHipsRestNode.getWorldPosition(srcHipsRestPos);
  if (tgtHipsNode) tgtHipsNode.getWorldPosition(tgtHipsRestPos);
  if (tgtRootNode) {
    tgtRootRestLocalPos.copy(tgtRootNode.position);
    if (tgtRootNode.parent) {
      tgtRootParentInvMat.copy(tgtRootNode.parent.matrixWorld).invert();
      tgtRootNode.parent.getWorldQuaternion(tgtRootParentWorldQ);
    }
  }
  const heightRatio =
    srcHipsRestPos.y > 0.1 && tgtHipsRestPos.y > 0.1
      ? tgtHipsRestPos.y / srcHipsRestPos.y
      : 1.0;

  // Gather sample times from source tracks (preserving exact keyframe density, capped cleanly)
  const timeSet = new Set<number>();
  for (const track of srcClip.tracks) {
    for (let i = 0; i < track.times.length; i += 1) {
      timeSet.add(Math.round(track.times[i]! * 10000) / 10000);
    }
  }
  let times = Array.from(timeSet).sort((a, b) => a - b);
  if (times.length === 0) {
    times = [0, Math.max(0.1, srcClip.duration)];
  }
  // Subsample overly dense tracks (> 45 samples) down to ~30fps to keep memory lean
  if (times.length > 48 && srcClip.duration > 0.2) {
    const step = Math.max(1 / 24, srcClip.duration / 36);
    const sampled: number[] = [];
    for (let t = 0; t < srcClip.duration - 1e-4; t += step) {
      sampled.push(t);
    }
    sampled.push(srcClip.duration);
    times = sampled;
  }

  const activePairs: Array<{ srcName: string; tgtName: string; parentTgtName: string | null }> = [];
  for (const srcName of RETARGET_CHAIN_ORDER) {
    const tgtName = UAL_TO_QUATERNIUS_BONES[srcName]!;
    if (!srcRestWorldQ.has(srcName) || !tgtRestWorldQ.has(tgtName)) continue;
    const tgtNode = tgtRestNodes.get(tgtName)!;
    const parentName = tgtNode.parent?.name ?? null;
    activePairs.push({ srcName, tgtName, parentTgtName: parentName });
  }

  const quatBuffers = new Map<string, number[]>();
  const prevQuats = new Map<string, THREE.Quaternion>();
  for (const p of activePairs) {
    quatBuffers.set(p.tgtName, []);
  }
  const rootPosValues: number[] = [];

  const mixer = new THREE.AnimationMixer(srcEvalRoot);
  const action = mixer.clipAction(srcClip);
  action.play();

  const curSrcWorldQ = new THREE.Quaternion();
  const invSrcRestQ = new THREE.Quaternion();
  const deltaWorldQ = new THREE.Quaternion();
  const curTgtWorldQ = new THREE.Quaternion();
  const invParentWorldQ = new THREE.Quaternion();
  const localQ = new THREE.Quaternion();
  const srcHipsCurPos = new THREE.Vector3();
  const deltaWorldPos = new THREE.Vector3();
  const worldRootPos = new THREE.Vector3();
  const localRootPos = new THREE.Vector3();
  const tgtRootRestWorldPos = new THREE.Vector3();
  if (tgtRootNode) tgtRootNode.getWorldPosition(tgtRootRestWorldPos);

  const computedTgtWorldQ = new Map<string, THREE.Quaternion>();

  for (let ti = 0; ti < times.length; ti += 1) {
    const t = times[ti]!;
    mixer.setTime(t);
    srcEvalRoot.updateMatrixWorld(true);
    computedTgtWorldQ.clear();

    // Seed Root world orientation (Root itself does not rotate, only translates for hips height/sway)
    if (tgtRootNode) {
      computedTgtWorldQ.set('Root', getWorldQuat(tgtRootNode, new THREE.Quaternion()));
    }

    // Apply scaled hips world displacement to target Root.position
    if (tgtRootNode && srcHipsEvalNode && srcHipsRestNode) {
      srcHipsEvalNode.getWorldPosition(srcHipsCurPos);
      deltaWorldPos.copy(srcHipsCurPos).sub(srcHipsRestPos).multiplyScalar(heightRatio);
      worldRootPos.copy(tgtRootRestWorldPos).add(deltaWorldPos);
      localRootPos.copy(worldRootPos).applyMatrix4(tgtRootParentInvMat);
      rootPosValues.push(localRootPos.x, localRootPos.y, localRootPos.z);
    }

    // Top-down world-space delta retargeting
    for (const pair of activePairs) {
      const sEval = srcEvalNodes.get(pair.srcName);
      if (!sEval) continue;
      getWorldQuat(sEval, curSrcWorldQ);
      invSrcRestQ.copy(srcRestWorldQ.get(pair.srcName)!).invert();
      deltaWorldQ.copy(curSrcWorldQ).multiply(invSrcRestQ);

      curTgtWorldQ.copy(deltaWorldQ).multiply(tgtRestWorldQ.get(pair.tgtName)!);
      computedTgtWorldQ.set(pair.tgtName, curTgtWorldQ.clone());

      // Resolve parent's animated world quaternion
      let parentWorldQ = pair.parentTgtName ? computedTgtWorldQ.get(pair.parentTgtName) : undefined;
      if (!parentWorldQ && pair.parentTgtName) {
        const pRestNode = tgtRestNodes.get(pair.parentTgtName);
        if (pRestNode) {
          parentWorldQ = getWorldQuat(pRestNode, new THREE.Quaternion());
          computedTgtWorldQ.set(pair.parentTgtName, parentWorldQ);
        }
      }
      if (parentWorldQ) {
        invParentWorldQ.copy(parentWorldQ).invert();
        localQ.copy(invParentWorldQ).multiply(curTgtWorldQ).normalize();
      } else {
        localQ.copy(curTgtWorldQ).normalize();
      }

      // Hemisphere continuity vs previous keyframe
      const prev = prevQuats.get(pair.tgtName);
      if (prev && prev.dot(localQ) < 0) {
        localQ.set(-localQ.x, -localQ.y, -localQ.z, -localQ.w);
      }
      prevQuats.set(pair.tgtName, localQ.clone());

      const buf = quatBuffers.get(pair.tgtName)!;
      buf.push(localQ.x, localQ.y, localQ.z, localQ.w);
    }
  }

  mixer.stopAllAction();
  mixer.uncacheRoot(srcEvalRoot);

  const tracks: THREE.KeyframeTrack[] = [];
  if (tgtRootNode && rootPosValues.length === times.length * 3) {
    tracks.push(new THREE.VectorKeyframeTrack('Root.position', times, rootPosValues));
  }
  for (const pair of activePairs) {
    const vals = quatBuffers.get(pair.tgtName)!;
    if (vals.length === times.length * 4) {
      tracks.push(new THREE.QuaternionKeyframeTrack(`${pair.tgtName}.quaternion`, times, vals));
    }
  }

  return new THREE.AnimationClip(outputName, srcClip.duration, tracks);
}

/**
 * Synthesizes a clean supine `lie_sleep` AnimationClip directly on a Quaternius rig
 * (gentle chest breathing + relaxed arms at sides; Root pitch is handled by bodyPivot in lying posture).
 */
export function synthesizeQuaterniusLieSleepClip(
  tgtRestRoot: THREE.Object3D,
  idleRetargeted?: THREE.AnimationClip,
): THREE.AnimationClip {
  if (idleRetargeted && idleRetargeted.tracks.length > 0) {
    // Derive from retargeted idle (relaxed arms down at sides, straight legs) keeping gentle breathing
    const filteredTracks = idleRetargeted.tracks.filter(
      (t) => !t.name.startsWith('Root.position'),
    );
    return new THREE.AnimationClip('lie_sleep', idleRetargeted.duration, filteredTracks);
  }
  const nodes = collectNodesByName(tgtRestRoot);
  const chest = nodes.get('Chest');
  const tracks: THREE.KeyframeTrack[] = [];
  if (chest) {
    const q0 = chest.quaternion.clone();
    const q1 = q0.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.03, 0, 0)));
    tracks.push(
      new THREE.QuaternionKeyframeTrack(
        'Chest.quaternion',
        [0, 1.5, 3.0],
        [q0.x, q0.y, q0.z, q0.w, q1.x, q1.y, q1.z, q1.w, q0.x, q0.y, q0.z, q0.w],
      ),
    );
  }
  return new THREE.AnimationClip('lie_sleep', 3.0, tracks);
}

/**
 * Explicit mapping from curated UAL clip names in `ual_life_sim_clips.glb` to Precious clip keys.
 */
export const UAL_CLIP_NAME_MAP: Readonly<Record<string, string>> = {
  Idle_Loop: 'idle',
  Idle_Talking_Loop: 'talk',
  Walk_Loop: 'walk',
  Walk_Formal_Loop: 'walk_formal',
  Jog_Fwd_Loop: 'jog',
  Sprint_Loop: 'sprint',
  Sitting_Enter: 'sit_enter',
  Sitting_Idle_Loop: 'sit',
  Sitting_Talking_Loop: 'sit_talk',
  Sitting_Exit: 'sit_exit',
  Driving_Loop: 'drive',
  Interact: 'work',
  PickUp_Table: 'pickup',
  Fixing_Kneeling: 'fixing',
  Crouch_Idle_Loop: 'crouch',
  Dance_Loop: 'dance',
  Punch_Jab: 'punch',
  Hit_Chest: 'hit',
  Death01: 'death',
  A_TPose: 'tpose',
};
