import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  UAL_CLIP_NAME_MAP,
  consolidateQuaterniusTemplate,
  retargetUalClipToQuaterniusRig,
  synthesizeQuaterniusLieSleepClip,
} from './characterRetarget3d';

export type WorldAssetCategory = 'vehicles' | 'flora' | 'furniture' | 'props';

export type CharacterClipName =
  | 'idle'
  | 'walk'
  | 'jog'
  | 'sprint'
  | 'sit'
  | 'lie_sleep'
  | 'talk'
  | 'work'
  | 'drive';

export type CharacterSkeletonFamily = 'male' | 'female';

export const CANONICAL_HUMANOID_BONES = [
  'Hips',
  'Spine',
  'Spine1',
  'Neck',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
] as const;

export type CanonicalBoneName = (typeof CANONICAL_HUMANOID_BONES)[number];

export interface RigTemplate {
  archetypeId: string;
  scene: THREE.Group;
  skinnedMeshes: THREE.SkinnedMesh[];
  skeleton: THREE.Skeleton;
  bonesByName: Record<string, THREE.Bone>;
  isFallback: boolean;
  skeletonFamily?: CharacterSkeletonFamily;
}

export const DEFAULT_CHARACTER_ARCHETYPES: readonly string[] = [
  'male_casual',
  'male_casual2',
  'male_suit',
  'male_worker',
  'female_casual',
  'female_formal',
  'female_suit',
  'female_worker',
];

export const DEFAULT_ANIMATION_LIBRARY_URL = '/assets/characters/anims/ual_life_sim_clips.glb';

function markSharedResources(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.userData.shared = true;
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        m.userData.shared = true;
        const std = m as THREE.MeshStandardMaterial;
        for (const tex of [
          std.map,
          std.normalMap,
          std.roughnessMap,
          std.metalnessMap,
          std.aoMap,
          std.emissiveMap,
        ]) {
          if (tex) tex.userData.shared = true;
        }
      }
    }
  });
}

export function disposeObjectResources(root: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTex = new Set<THREE.Texture>();
  const disposedSkeletons = new Set<THREE.Skeleton>();
  root.traverse((obj) => {
    const skinned = obj as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh && skinned.skeleton && !disposedSkeletons.has(skinned.skeleton)) {
      disposedSkeletons.add(skinned.skeleton);
      skinned.skeleton.dispose();
    }
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
      disposedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (disposedMats.has(m)) continue;
        disposedMats.add(m);
        const std = m as THREE.MeshStandardMaterial;
        for (const tex of [
          std.map,
          std.normalMap,
          std.roughnessMap,
          std.metalnessMap,
          std.aoMap,
          std.emissiveMap,
        ]) {
          if (tex && !disposedTex.has(tex)) {
            disposedTex.add(tex);
            tex.dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

export function disposeNonSharedObjectResources(root: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTex = new Set<THREE.Texture>();
  const disposedSkeletons = new Set<THREE.Skeleton>();
  root.traverse((obj) => {
    const skinned = obj as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh && skinned.skeleton && !disposedSkeletons.has(skinned.skeleton)) {
      disposedSkeletons.add(skinned.skeleton);
      skinned.skeleton.dispose();
    }
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && mesh.geometry.userData?.shared !== true && !disposedGeos.has(mesh.geometry)) {
      disposedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m.userData?.shared === true || disposedMats.has(m)) continue;
        disposedMats.add(m);
        const std = m as THREE.MeshStandardMaterial;
        for (const tex of [
          std.map,
          std.normalMap,
          std.roughnessMap,
          std.metalnessMap,
          std.aoMap,
          std.emissiveMap,
        ]) {
          if (tex && tex.userData?.shared !== true && !disposedTex.has(tex)) {
            disposedTex.add(tex);
            tex.dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

function collectSkinnedRigParts(
  root: THREE.Group,
  archetypeId: string,
  isFallback: boolean,
): RigTemplate {
  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  const bonesByName: Record<string, THREE.Bone> = {};
  let skeleton: THREE.Skeleton | null = null;

  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      bonesByName[obj.name] = obj as THREE.Bone;
    }
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = obj as THREE.SkinnedMesh;
      skinnedMeshes.push(sm);
      if (!skeleton && sm.skeleton) {
        skeleton = sm.skeleton;
      }
    }
  });

  if (!skeleton) {
    const bones = Object.values(bonesByName);
    skeleton = new THREE.Skeleton(bones);
  }

  const skeletonFamily: CharacterSkeletonFamily = archetypeId.startsWith('female') ? 'female' : 'male';

  return {
    archetypeId,
    scene: root,
    skinnedMeshes,
    skeleton,
    bonesByName,
    isFallback,
    skeletonFamily,
  };
}

/**
 * Builds a deterministic synchronous procedural humanoid THREE.SkinnedMesh bound to
 * the canonical 19-bone skeleton (feet strictly grounded at y = 0.00m, height ~1.74m).
 * Used in headless Vitest tests and as a zero-stall pre-load fallback before async GLBs resolve.
 */
export function getFallbackCharacterRig(archetypeId = 'fallback_humanoid'): RigTemplate {
  const root = new THREE.Group();
  root.name = `FallbackRig_${archetypeId}`;
  root.userData.fallback = true;

  // Build canonical 19-bone humanoid hierarchy (standing height ~1.74m, feet grounded at y = 0)
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  hips.position.set(0, 0.92, 0);

  const spine = new THREE.Bone();
  spine.name = 'Spine';
  spine.position.set(0, 0.16, 0);
  hips.add(spine);

  const spine1 = new THREE.Bone();
  spine1.name = 'Spine1';
  spine1.position.set(0, 0.24, 0);
  spine.add(spine1);

  const neck = new THREE.Bone();
  neck.name = 'Neck';
  neck.position.set(0, 0.16, 0);
  spine1.add(neck);

  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, 0.12, 0);
  neck.add(head);

  const leftShoulder = new THREE.Bone();
  leftShoulder.name = 'LeftShoulder';
  leftShoulder.position.set(0, 0.12, -0.08);
  spine1.add(leftShoulder);

  const leftArm = new THREE.Bone();
  leftArm.name = 'LeftArm';
  leftArm.position.set(0, 0, -0.11);
  leftShoulder.add(leftArm);

  const leftForeArm = new THREE.Bone();
  leftForeArm.name = 'LeftForeArm';
  leftForeArm.position.set(0, -0.27, 0);
  leftArm.add(leftForeArm);

  const leftHand = new THREE.Bone();
  leftHand.name = 'LeftHand';
  leftHand.position.set(0, -0.25, 0);
  leftForeArm.add(leftHand);

  const rightShoulder = new THREE.Bone();
  rightShoulder.name = 'RightShoulder';
  rightShoulder.position.set(0, 0.12, 0.08);
  spine1.add(rightShoulder);

  const rightArm = new THREE.Bone();
  rightArm.name = 'RightArm';
  rightArm.position.set(0, 0, 0.11);
  rightShoulder.add(rightArm);

  const rightForeArm = new THREE.Bone();
  rightForeArm.name = 'RightForeArm';
  rightForeArm.position.set(0, -0.27, 0);
  rightArm.add(rightForeArm);

  const rightHand = new THREE.Bone();
  rightHand.name = 'RightHand';
  rightHand.position.set(0, -0.25, 0);
  rightForeArm.add(rightHand);

  const leftUpLeg = new THREE.Bone();
  leftUpLeg.name = 'LeftUpLeg';
  leftUpLeg.position.set(0, -0.04, -0.10);
  hips.add(leftUpLeg);

  const leftLeg = new THREE.Bone();
  leftLeg.name = 'LeftLeg';
  leftLeg.position.set(0, -0.44, 0);
  leftUpLeg.add(leftLeg);

  const leftFoot = new THREE.Bone();
  leftFoot.name = 'LeftFoot';
  leftFoot.position.set(0, -0.44, 0);
  leftLeg.add(leftFoot);

  const rightUpLeg = new THREE.Bone();
  rightUpLeg.name = 'RightUpLeg';
  rightUpLeg.position.set(0, -0.04, 0.10);
  hips.add(rightUpLeg);

  const rightLeg = new THREE.Bone();
  rightLeg.name = 'RightLeg';
  rightLeg.position.set(0, -0.44, 0);
  rightUpLeg.add(rightLeg);

  const rightFoot = new THREE.Bone();
  rightFoot.name = 'RightFoot';
  rightFoot.position.set(0, -0.44, 0);
  rightLeg.add(rightFoot);

  const bones: THREE.Bone[] = [
    hips,
    spine,
    spine1,
    neck,
    head,
    leftShoulder,
    leftArm,
    leftForeArm,
    leftHand,
    rightShoulder,
    rightArm,
    rightForeArm,
    rightHand,
    leftUpLeg,
    leftLeg,
    leftFoot,
    rightUpLeg,
    rightLeg,
    rightFoot,
  ];

  // Build skinned humanoid capsule-column geometry grounded at y = 0.00m..1.74m
  const geo = new THREE.CylinderGeometry(0.18, 0.16, 1.74, 10, 14, false);
  geo.translate(0, 0.87, 0); // Bottom strictly at y = 0.00m, crown at y = 1.74m

  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const vertexCount = posAttr.count;
  const skinIndices = new Uint16Array(vertexCount * 4);
  const skinWeights = new Float32Array(vertexCount * 4);

  for (let i = 0; i < vertexCount; i += 1) {
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const isLeft = z < 0;

    let b0 = 0;
    let b1 = 0;
    let w0 = 1;
    let w1 = 0;

    if (y < 0.12) {
      // Feet
      b0 = isLeft ? 15 : 18;
      b1 = isLeft ? 14 : 17;
      w0 = 0.85;
      w1 = 0.15;
    } else if (y < 0.48) {
      // Lower legs
      b0 = isLeft ? 14 : 17;
      b1 = isLeft ? 13 : 16;
      w0 = 0.75;
      w1 = 0.25;
    } else if (y < 0.88) {
      // Upper legs -> hips
      b0 = isLeft ? 13 : 16;
      b1 = 0;
      const t = (y - 0.48) / 0.40;
      w0 = 1 - t * 0.6;
      w1 = t * 0.6;
    } else if (y < 1.15) {
      // Hips -> Spine
      b0 = 0;
      b1 = 1;
      const t = (y - 0.88) / 0.27;
      w0 = 1 - t;
      w1 = t;
    } else if (y < 1.46) {
      // Spine1 / Shoulders
      b0 = 2;
      b1 = isLeft ? 6 : 10;
      const sideInfluence = Math.min(0.45, Math.abs(z) * 2.0);
      w0 = 1 - sideInfluence;
      w1 = sideInfluence;
    } else if (y < 1.56) {
      // Neck
      b0 = 3;
      b1 = 4;
      w0 = 0.6;
      w1 = 0.4;
    } else {
      // Head
      b0 = 4;
      b1 = 3;
      w0 = 0.9;
      w1 = 0.1;
    }

    skinIndices[i * 4] = b0;
    skinIndices[i * 4 + 1] = b1;
    skinWeights[i * 4] = w0;
    skinWeights[i * 4 + 1] = w1;
  }

  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const mat = new THREE.MeshStandardMaterial({
    color: 0xd9c2ab,
    roughness: 0.72,
    metalness: 0.02,
  });

  const skinnedMesh = new THREE.SkinnedMesh(geo, mat);
  skinnedMesh.name = 'FallbackHumanoidBody';
  skinnedMesh.castShadow = true;
  skinnedMesh.receiveShadow = true;
  skinnedMesh.add(hips);

  const skeleton = new THREE.Skeleton(bones);
  root.add(skinnedMesh);
  root.updateMatrixWorld(true);
  skinnedMesh.bind(skeleton);

  return collectSkinnedRigParts(root, archetypeId, true);
}

function makeEulerQuatTrack(
  boneName: CanonicalBoneName,
  times: number[],
  eulers: Array<[number, number, number]>,
): THREE.QuaternionKeyframeTrack {
  const values: number[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'XYZ');
  for (const [rx, ry, rz] of eulers) {
    e.set(rx, ry, rz);
    q.setFromEuler(e);
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

function makeHipsHeightTrack(times: number[], ys: number[]): THREE.VectorKeyframeTrack {
  const values: number[] = [];
  for (const y of ys) {
    values.push(0, y, 0);
  }
  return new THREE.VectorKeyframeTrack('Hips.position', times, values);
}

/**
 * Generates deterministic procedural THREE.AnimationClip instances covering all canonical
 * humanoid states (`idle`, `walk`, `jog`, `sprint`, `sit`, `lie_sleep`, `talk`, `work`, `drive`).
 */
export function getFallbackAnimationClips(): Record<CharacterClipName, THREE.AnimationClip> {
  const buildGaitClip = (
    name: CharacterClipName,
    duration: number,
    hipSwing: number,
    kneeBend: number,
    armSwing: number,
    bounce: number,
    leanZ: number,
  ): THREE.AnimationClip => {
    const t = [0, duration * 0.25, duration * 0.5, duration * 0.75, duration];
    return new THREE.AnimationClip(name, duration, [
      makeHipsHeightTrack(t, [0.92, 0.92 + bounce, 0.92, 0.92 + bounce, 0.92]),
      makeEulerQuatTrack('Spine', t, [
        [0, 0, -leanZ],
        [0, 0.05, -leanZ],
        [0, 0, -leanZ],
        [0, -0.05, -leanZ],
        [0, 0, -leanZ],
      ]),
      makeEulerQuatTrack('LeftUpLeg', t, [
        [0, 0, 0],
        [0, 0, hipSwing],
        [0, 0, 0],
        [0, 0, -hipSwing],
        [0, 0, 0],
      ]),
      makeEulerQuatTrack('RightUpLeg', t, [
        [0, 0, 0],
        [0, 0, -hipSwing],
        [0, 0, 0],
        [0, 0, hipSwing],
        [0, 0, 0],
      ]),
      makeEulerQuatTrack('LeftLeg', t, [
        [0, 0, -kneeBend * 0.2],
        [0, 0, -kneeBend * 0.15],
        [0, 0, -kneeBend * 0.2],
        [0, 0, -kneeBend],
        [0, 0, -kneeBend * 0.2],
      ]),
      makeEulerQuatTrack('RightLeg', t, [
        [0, 0, -kneeBend * 0.2],
        [0, 0, -kneeBend],
        [0, 0, -kneeBend * 0.2],
        [0, 0, -kneeBend * 0.15],
        [0, 0, -kneeBend * 0.2],
      ]),
      makeEulerQuatTrack('LeftArm', t, [
        [0, 0, 0],
        [0, 0, -armSwing],
        [0, 0, 0],
        [0, 0, armSwing],
        [0, 0, 0],
      ]),
      makeEulerQuatTrack('RightArm', t, [
        [0, 0, 0],
        [0, 0, armSwing],
        [0, 0, 0],
        [0, 0, -armSwing],
        [0, 0, 0],
      ]),
      makeEulerQuatTrack('LeftForeArm', t, [
        [0, 0, 0.24],
        [0, 0, 0.42],
        [0, 0, 0.24],
        [0, 0, 0.18],
        [0, 0, 0.24],
      ]),
      makeEulerQuatTrack('RightForeArm', t, [
        [0, 0, 0.24],
        [0, 0, 0.18],
        [0, 0, 0.24],
        [0, 0, 0.42],
        [0, 0, 0.24],
      ]),
    ]);
  };

  const idle = new THREE.AnimationClip('idle', 2.4, [
    makeHipsHeightTrack([0, 1.2, 2.4], [0.92, 0.928, 0.92]),
    makeEulerQuatTrack('Spine1', [0, 1.2, 2.4], [
      [0, 0, 0],
      [0, 0, -0.02],
      [0, 0, 0],
    ]),
    makeEulerQuatTrack('Head', [0, 0.8, 1.6, 2.4], [
      [0, 0, 0],
      [0, 0.08, 0],
      [0, -0.07, 0],
      [0, 0, 0],
    ]),
    makeEulerQuatTrack('LeftArm', [0, 1.2, 2.4], [
      [0, 0, 0.03],
      [0, 0, -0.03],
      [0, 0, 0.03],
    ]),
    makeEulerQuatTrack('RightArm', [0, 1.2, 2.4], [
      [0, 0, -0.03],
      [0, 0, 0.03],
      [0, 0, -0.03],
    ]),
  ]);

  const walk = buildGaitClip('walk', 1.0, 0.48, 0.62, 0.36, 0.025, 0.04);
  const jog = buildGaitClip('jog', 0.72, 0.68, 0.92, 0.56, 0.045, 0.10);
  const sprint = buildGaitClip('sprint', 0.54, 0.88, 1.15, 0.76, 0.06, 0.18);

  const sit = new THREE.AnimationClip('sit', 2.0, [
    makeHipsHeightTrack([0, 1.0, 2.0], [0.56, 0.565, 0.56]),
    makeEulerQuatTrack('LeftUpLeg', [0, 2.0], [
      [0, 0, 1.48],
      [0, 0, 1.48],
    ]),
    makeEulerQuatTrack('RightUpLeg', [0, 2.0], [
      [0, 0, 1.48],
      [0, 0, 1.48],
    ]),
    makeEulerQuatTrack('LeftLeg', [0, 2.0], [
      [0, 0, -1.45],
      [0, 0, -1.45],
    ]),
    makeEulerQuatTrack('RightLeg', [0, 2.0], [
      [0, 0, -1.45],
      [0, 0, -1.45],
    ]),
    makeEulerQuatTrack('LeftArm', [0, 1.0, 2.0], [
      [0.06, 0, 0.42],
      [0.06, 0, 0.46],
      [0.06, 0, 0.42],
    ]),
    makeEulerQuatTrack('RightArm', [0, 1.0, 2.0], [
      [-0.06, 0, 0.42],
      [-0.06, 0, 0.46],
      [-0.06, 0, 0.42],
    ]),
  ]);

  const lie_sleep = new THREE.AnimationClip('lie_sleep', 3.0, [
    makeHipsHeightTrack([0, 1.5, 3.0], [0.22, 0.228, 0.22]),
    makeEulerQuatTrack('Hips', [0, 3.0], [
      [0, 0, -Math.PI / 2],
      [0, 0, -Math.PI / 2],
    ]),
    makeEulerQuatTrack('LeftArm', [0, 1.5, 3.0], [
      [0.12, 0, 0.14],
      [0.12, 0, 0.18],
      [0.12, 0, 0.14],
    ]),
    makeEulerQuatTrack('RightArm', [0, 1.5, 3.0], [
      [-0.12, 0, 0.14],
      [-0.12, 0, 0.18],
      [-0.12, 0, 0.14],
    ]),
  ]);

  const talk = new THREE.AnimationClip('talk', 1.8, [
    makeEulerQuatTrack('Head', [0, 0.45, 0.9, 1.35, 1.8], [
      [0, 0, 0],
      [0, 0.12, -0.06],
      [0, -0.1, 0.04],
      [0, 0.06, -0.04],
      [0, 0, 0],
    ]),
    makeEulerQuatTrack('RightArm', [0, 0.45, 0.9, 1.35, 1.8], [
      [0, 0, 0.25],
      [-0.18, 0, 0.65],
      [-0.08, 0, 0.42],
      [-0.22, 0, 0.72],
      [0, 0, 0.25],
    ]),
    makeEulerQuatTrack('RightForeArm', [0, 0.9, 1.8], [
      [0, 0, 0.78],
      [0, 0, 1.05],
      [0, 0, 0.78],
    ]),
    makeEulerQuatTrack('LeftArm', [0, 0.9, 1.8], [
      [0.08, 0, 0.22],
      [0.15, 0, 0.48],
      [0.08, 0, 0.22],
    ]),
  ]);

  const work = new THREE.AnimationClip('work', 1.6, [
    makeEulerQuatTrack('Spine1', [0, 0.8, 1.6], [
      [0, 0, -0.1],
      [0, 0, -0.14],
      [0, 0, -0.1],
    ]),
    makeEulerQuatTrack('LeftArm', [0, 0.4, 0.8, 1.2, 1.6], [
      [0.12, 0, 0.58],
      [0.08, 0, 0.72],
      [0.12, 0, 0.54],
      [0.1, 0, 0.68],
      [0.12, 0, 0.58],
    ]),
    makeEulerQuatTrack('RightArm', [0, 0.4, 0.8, 1.2, 1.6], [
      [-0.12, 0, 0.68],
      [-0.1, 0, 0.54],
      [-0.12, 0, 0.72],
      [-0.08, 0, 0.58],
      [-0.12, 0, 0.68],
    ]),
    makeEulerQuatTrack('LeftForeArm', [0, 0.8, 1.6], [
      [0, 0, 0.95],
      [0, 0, 1.08],
      [0, 0, 0.95],
    ]),
    makeEulerQuatTrack('RightForeArm', [0, 0.8, 1.6], [
      [0, 0, 1.08],
      [0, 0, 0.95],
      [0, 0, 1.08],
    ]),
  ]);

  const drive = new THREE.AnimationClip('drive', 1.6, [
    makeHipsHeightTrack([0, 1.6], [0.58, 0.58]),
    makeEulerQuatTrack('LeftUpLeg', [0, 1.6], [
      [0, 0, 1.42],
      [0, 0, 1.42],
    ]),
    makeEulerQuatTrack('RightUpLeg', [0, 1.6], [
      [0, 0, 1.42],
      [0, 0, 1.42],
    ]),
    makeEulerQuatTrack('LeftLeg', [0, 1.6], [
      [0, 0, -1.25],
      [0, 0, -1.25],
    ]),
    makeEulerQuatTrack('RightLeg', [0, 1.6], [
      [0, 0, -1.25],
      [0, 0, -1.25],
    ]),
    makeEulerQuatTrack('LeftArm', [0, 0.8, 1.6], [
      [0.14, 0, 0.92],
      [0.14, 0, 0.96],
      [0.14, 0, 0.92],
    ]),
    makeEulerQuatTrack('RightArm', [0, 0.8, 1.6], [
      [-0.14, 0, 0.92],
      [-0.14, 0, 0.96],
      [-0.14, 0, 0.92],
    ]),
    makeEulerQuatTrack('LeftForeArm', [0, 1.6], [
      [0, 0, 0.42],
      [0, 0, 0.42],
    ]),
    makeEulerQuatTrack('RightForeArm', [0, 1.6], [
      [0, 0, 0.42],
      [0, 0, 0.42],
    ]),
  ]);

  return {
    idle,
    walk,
    jog,
    sprint,
    sit,
    lie_sleep,
    talk,
    work,
    drive,
  };
}

function isHeadlessEnvironment(): boolean {
  return typeof window === 'undefined' || typeof fetch !== 'function';
}

/**
 * Unified CC0 3D asset loader with in-flight deduplication, shared GPU geometry/texture
 * caching, SkeletonUtils.clone() for independent character rigs, and deterministic
 * synchronous fallbacks for headless Vitest & pre-load frames.
 */
export class AssetLoader3D {
  private readonly gltfLoader: GLTFLoader;
  private readonly gltfCache = new Map<string, GLTF>();
  private readonly consolidatedCharacterCache = new Map<string, THREE.Group>();
  private readonly inFlightLoads = new Map<string, Promise<GLTF>>();
  private readonly animationCache = new Map<string, Record<CharacterClipName, THREE.AnimationClip>>();
  private readonly inFlightAnims = new Map<string, Promise<Record<CharacterClipName, THREE.AnimationClip>>>();
  private readonly retargetedFamilyClips = new Map<CharacterSkeletonFamily, Record<string, THREE.AnimationClip>>();
  private readonly characterReadyListeners = new Set<() => void>();
  private ualRawGltf: GLTF | null = null;
  private batchPreloadDepth = 0;
  private disposed = false;

  constructor(options?: { basePath?: string }) {
    this.gltfLoader = new GLTFLoader();
    if (options?.basePath) {
      this.gltfLoader.setPath(options.basePath);
    }
    if (MeshoptDecoder) {
      this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
    }
  }

  private notifyCharacterAssetsReady(): void {
    if (this.batchPreloadDepth > 0 || this.disposed) return;
    for (const listener of this.characterReadyListeners) {
      try {
        listener();
      } catch {
        // Ignore subscriber errors during asset upgrade broadcast
      }
    }
  }

  private loadGltfCached(url: string): Promise<GLTF> {
    const cached = this.gltfCache.get(url);
    if (cached) {
      return Promise.resolve(cached);
    }
    const existing = this.inFlightLoads.get(url);
    if (existing) {
      return existing;
    }

    const promise = new Promise<GLTF>((resolve, reject) => {
      const startLoad = () => {
        this.gltfLoader.load(
          url,
          (gltf) => {
            this.inFlightLoads.delete(url);
            if (this.disposed) {
              disposeObjectResources(gltf.scene);
              reject(new Error('AssetLoader3D disposed during load'));
              return;
            }
            markSharedResources(gltf.scene);
            this.gltfCache.set(url, gltf);
            resolve(gltf);
          },
          undefined,
          (err) => {
            this.inFlightLoads.delete(url);
            reject(err instanceof Error ? err : new Error(String(err)));
          },
        );
      };

      const readyPromise = (MeshoptDecoder as unknown as { ready?: Promise<void> })?.ready;
      if (readyPromise && typeof readyPromise.then === 'function') {
        void readyPromise.then(startLoad, startLoad);
      } else {
        startLoad();
      }
    });

    this.inFlightLoads.set(url, promise);
    return promise;
  }

  private ensureConsolidatedCharacterScene(archetypeId: string, gltf: GLTF): THREE.Group {
    const existing = this.consolidatedCharacterCache.get(archetypeId);
    if (existing) return existing;
    const { scene } = consolidateQuaterniusTemplate(gltf.scene, archetypeId);
    markSharedResources(scene);
    this.consolidatedCharacterCache.set(archetypeId, scene);
    return scene;
  }

  private maybeBuildRetargetedClipsForFamily(family: CharacterSkeletonFamily): Record<string, THREE.AnimationClip> | null {
    const existing = this.retargetedFamilyClips.get(family);
    if (existing) return existing;
    if (!this.ualRawGltf) return null;

    // Pick any cached consolidated template of this skeleton family as the rest-pose reference
    let refScene: THREE.Group | null = null;
    for (const [archId, scene] of this.consolidatedCharacterCache.entries()) {
      const f: CharacterSkeletonFamily = archId.startsWith('female') ? 'female' : 'male';
      if (f === family) {
        refScene = scene;
        break;
      }
    }
    if (!refScene) return null;

    const retargeted: Record<string, THREE.AnimationClip> = {};
    for (const srcClip of this.ualRawGltf.animations) {
      const mappedName = UAL_CLIP_NAME_MAP[srcClip.name];
      if (!mappedName) continue;
      retargeted[mappedName] = retargetUalClipToQuaterniusRig(
        srcClip,
        this.ualRawGltf.scene,
        refScene,
        mappedName,
      );
    }

    // Ensure lie_sleep clip exists cleanly on the Quaternius rig
    if (!retargeted.lie_sleep) {
      retargeted.lie_sleep = synthesizeQuaterniusLieSleepClip(refScene, retargeted.idle);
    }

    // Fill any missing canonical clip names safely from idle
    const fallbackClips = getFallbackAnimationClips();
    const canonicalNames: CharacterClipName[] = [
      'idle',
      'walk',
      'jog',
      'sprint',
      'sit',
      'lie_sleep',
      'talk',
      'work',
      'drive',
    ];
    for (const name of canonicalNames) {
      if (!retargeted[name]) {
        retargeted[name] = retargeted.idle ?? fallbackClips[name];
      }
    }

    this.retargetedFamilyClips.set(family, retargeted);
    return retargeted;
  }

  public getFallbackCharacterRig(archetypeId = 'fallback_humanoid'): RigTemplate {
    return getFallbackCharacterRig(archetypeId);
  }

  public getFallbackAnimationClips(): Record<CharacterClipName, THREE.AnimationClip> {
    return getFallbackAnimationClips();
  }

  public hasCachedCharacterBase(archetypeId: string): boolean {
    return this.consolidatedCharacterCache.has(archetypeId);
  }

  public hasLoadedCharacterAssets(): boolean {
    return this.consolidatedCharacterCache.size > 0;
  }

  public hasLoadedCharacterTemplates(): boolean {
    return this.consolidatedCharacterCache.size > 0;
  }

  public cloneCachedCharacterBaseSync(archetypeId: string): RigTemplate | null {
    if (this.disposed) return null;
    const baseScene =
      this.consolidatedCharacterCache.get(archetypeId) ??
      (archetypeId.startsWith('female')
        ? this.consolidatedCharacterCache.get('female_casual')
        : this.consolidatedCharacterCache.get('male_casual'));
    if (!baseScene) return null;
    const cloned = SkeletonUtils.clone(baseScene) as THREE.Group;
    return collectSkinnedRigParts(cloned, archetypeId, false);
  }

  public getCachedCharacterBaseSync(archetypeId: string): RigTemplate | null {
    return this.cloneCachedCharacterBaseSync(archetypeId);
  }

  public getCachedAnimationLibrarySync(
    url = DEFAULT_ANIMATION_LIBRARY_URL,
  ): Record<CharacterClipName, THREE.AnimationClip> | null {
    return this.animationCache.get(url) ?? null;
  }

  public getRetargetedClipsForFamilySync(
    family: CharacterSkeletonFamily,
  ): Record<string, THREE.AnimationClip> | null {
    return this.maybeBuildRetargetedClipsForFamily(family);
  }

  public subscribeCharacterAssetsReady(listener: () => void): () => void {
    this.characterReadyListeners.add(listener);
    return () => {
      this.characterReadyListeners.delete(listener);
    };
  }

  public async loadCharacterBase(archetypeId: string): Promise<RigTemplate> {
    if (this.disposed || isHeadlessEnvironment()) {
      return getFallbackCharacterRig(archetypeId);
    }
    const existing = this.consolidatedCharacterCache.get(archetypeId);
    if (existing) {
      const cloned = SkeletonUtils.clone(existing) as THREE.Group;
      return collectSkinnedRigParts(cloned, archetypeId, false);
    }
    const url = `/assets/characters/${archetypeId}.glb`;
    try {
      const gltf = await this.loadGltfCached(url);
      const consolidated = this.ensureConsolidatedCharacterScene(archetypeId, gltf);
      const family: CharacterSkeletonFamily = archetypeId.startsWith('female') ? 'female' : 'male';
      this.maybeBuildRetargetedClipsForFamily(family);
      this.notifyCharacterAssetsReady();
      const cloned = SkeletonUtils.clone(consolidated) as THREE.Group;
      return collectSkinnedRigParts(cloned, archetypeId, false);
    } catch {
      return getFallbackCharacterRig(archetypeId);
    }
  }

  public async loadAnimationLibrary(
    url = DEFAULT_ANIMATION_LIBRARY_URL,
  ): Promise<Record<CharacterClipName, THREE.AnimationClip>> {
    const cached = this.animationCache.get(url);
    if (cached) return cached;

    if (this.disposed || isHeadlessEnvironment()) {
      const fallback = getFallbackAnimationClips();
      if (!this.disposed) {
        this.animationCache.set(url, fallback);
      }
      return fallback;
    }

    const existing = this.inFlightAnims.get(url);
    if (existing) return existing;

    const promise = (async () => {
      const fallback = getFallbackAnimationClips();
      try {
        const gltf = await this.loadGltfCached(url);
        this.ualRawGltf = gltf;
        const mapped: Record<CharacterClipName, THREE.AnimationClip> = { ...fallback };
        for (const clip of gltf.animations) {
          const explicit = UAL_CLIP_NAME_MAP[clip.name];
          if (
            explicit === 'idle' ||
            explicit === 'walk' ||
            explicit === 'jog' ||
            explicit === 'sprint' ||
            explicit === 'sit' ||
            explicit === 'lie_sleep' ||
            explicit === 'talk' ||
            explicit === 'work' ||
            explicit === 'drive'
          ) {
            mapped[explicit] = clip;
          }
        }
        // Eagerly retarget for any character skeleton families already cached
        this.maybeBuildRetargetedClipsForFamily('male');
        this.maybeBuildRetargetedClipsForFamily('female');
        if (!this.disposed) {
          this.animationCache.set(url, mapped);
          this.notifyCharacterAssetsReady();
        }
        return mapped;
      } catch {
        if (!this.disposed) {
          this.animationCache.set(url, fallback);
        }
        return fallback;
      }
    })();

    this.inFlightAnims.set(url, promise);
    void promise.finally(() => {
      this.inFlightAnims.delete(url);
    });
    return promise;
  }

  public async loadWorldAsset(category: WorldAssetCategory, id: string): Promise<THREE.Group> {
    if (this.disposed || isHeadlessEnvironment()) {
      const fallbackGroup = new THREE.Group();
      fallbackGroup.name = `FallbackWorld_${category}_${id}`;
      fallbackGroup.userData.fallback = true;
      return fallbackGroup;
    }
    const url = `/assets/${category}/${id}.glb`;
    try {
      const gltf = await this.loadGltfCached(url);
      return gltf.scene.clone(true) as THREE.Group;
    } catch {
      const fallbackGroup = new THREE.Group();
      fallbackGroup.name = `FallbackWorld_${category}_${id}`;
      fallbackGroup.userData.fallback = true;
      return fallbackGroup;
    }
  }

  public async preloadCharacterAssets(
    archetypes: readonly string[] = DEFAULT_CHARACTER_ARCHETYPES,
  ): Promise<{
    rigs: Record<string, RigTemplate>;
    clips: Record<CharacterClipName, THREE.AnimationClip>;
  }> {
    this.batchPreloadDepth += 1;
    try {
      const [clips, loadedRigs] = await Promise.all([
        this.loadAnimationLibrary(),
        Promise.all(archetypes.map(async (id) => [id, await this.loadCharacterBase(id)] as const)),
      ]);
      const rigs: Record<string, RigTemplate> = {};
      for (const [id, rig] of loadedRigs) {
        rigs[id] = rig;
      }
      // Ensure retargeted clips are ready for both families once all promises resolve
      this.maybeBuildRetargetedClipsForFamily('male');
      this.maybeBuildRetargetedClipsForFamily('female');
      return { rigs, clips };
    } finally {
      this.batchPreloadDepth = Math.max(0, this.batchPreloadDepth - 1);
      if (this.batchPreloadDepth === 0 && this.consolidatedCharacterCache.size > 0) {
        this.notifyCharacterAssetsReady();
      }
    }
  }

  public getCachedAssetCount(): number {
    return this.gltfCache.size;
  }

  public getCachedAnimationCount(): number {
    return this.animationCache.size;
  }

  public getInFlightCount(): number {
    return this.inFlightLoads.size + this.inFlightAnims.size;
  }

  public dispose(): void {
    this.disposed = true;
    for (const scene of this.consolidatedCharacterCache.values()) {
      disposeObjectResources(scene);
    }
    this.consolidatedCharacterCache.clear();
    for (const gltf of this.gltfCache.values()) {
      disposeObjectResources(gltf.scene);
    }
    this.gltfCache.clear();
    this.inFlightLoads.clear();
    this.animationCache.clear();
    this.inFlightAnims.clear();
    this.retargetedFamilyClips.clear();
    this.characterReadyListeners.clear();
    this.ualRawGltf = null;
  }
}

let sharedAssetLoaderInstance: AssetLoader3D | null = null;

export function getSharedAssetLoader3D(): AssetLoader3D {
  if (!sharedAssetLoaderInstance) {
    sharedAssetLoaderInstance = new AssetLoader3D();
  }
  return sharedAssetLoaderInstance;
}

export function resetSharedAssetLoader3D(): void {
  if (sharedAssetLoaderInstance) {
    sharedAssetLoaderInstance.dispose();
    sharedAssetLoaderInstance = null;
  }
}
