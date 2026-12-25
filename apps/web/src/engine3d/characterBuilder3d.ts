import * as THREE from 'three';
import {
  FoodItemId,
  NpcSocialCue,
  PlayerAppearance,
  PlayerPosture,
} from '@precious/core';
import {
  CharacterAssetLibrary3D,
  clampMinSrgbLuminance,
  createCharacterAssetLibrary3D,
  isWeaponItemId,
} from './characterAssets';
import {
  BUILD_HEAD_SCALE,
  CharacterLod,
  RIG_DIMS,
  SHOULDER_OFFSET_Z,
  getEyePositions,
} from './characterGeometry';
import { coreHeadingToYaw3D, tileToWorld3D } from './worldCoords';

export interface CharacterRig3D {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftEyelid: THREE.Mesh;
  rightEyelid: THREE.Mesh;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  leftWrist: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  rightWrist: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  leftAnkle: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  rightAnkle: THREE.Group;
  umbrella: THREE.Group;
  weaponMesh: THREE.Group;
  shadowDisc: THREE.Mesh;
  appearanceKey: string;
  lod: CharacterLod;
  lod1Group: THREE.Group;
  lod2Group: THREE.Group;
  detailMeshes: THREE.Object3D[];
  detailShadowMeshes: THREE.Object3D[];
  phaseSeed: number;
  ownsAssets: boolean;
  ownedAssets: CharacterAssetLibrary3D | null;
}

export interface CharacterPoseUpdate {
  x: number;
  y: number;
  /** World elevation of the ground/floor/porch under the character's feet (default 0.14m). */
  groundY?: number;
  /** World elevation of the mattress/surface top when posture === 'lying'. */
  lyingSurfaceY?: number;
  /** World elevation of the bench/chair/sofa seat top when posture === 'seated' (default 0.65m). */
  seatTopY?: number;
  facingAngle: number;
  lookAngle: number;
  stridePhase: number;
  strideAmplitude: number;
  bodyLean: number;
  lateralLean: number;
  posture: PlayerPosture;
  limpFactor?: number;
  hasUmbrella?: boolean;
  equippedWeaponId?: FoodItemId | null;
  attackSwingTimer?: number;
  socialCue?: NpcSocialCue;
  simTime: number;
  hiddenForFirstPerson?: boolean;
}

// Pre-allocated module-level scratch math objects (zero per-frame heap allocations)
const _qPelvis = new THREE.Quaternion();
const _qTorso = new THREE.Quaternion();
const _qShoulder = new THREE.Quaternion();
const _qElbow = new THREE.Quaternion();
const _qWrist = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qTilt = new THREE.Quaternion();
const _eUmbTilt = new THREE.Euler(0, 0, 0, 'XYZ');

/**
 * Canonical cache key covering ALL 14 fields of PlayerAppearance.
 * Guarantees reactive rebuilds on New Life, aging, settings, or NPC sync.
 */
export function getAppearanceKey(a: PlayerAppearance): string {
  return [
    a.skinHex.toString(16),
    a.hairHex.toString(16),
    a.hairStyle,
    a.bodyBuild,
    a.heightScale.toFixed(2),
    a.shoulderScale.toFixed(2),
    a.facialHair,
    a.glasses,
    a.shirtHex.toString(16),
    a.jacketHex.toString(16),
    a.pantsHex.toString(16),
    a.shoeHex.toString(16),
    a.accentHex.toString(16),
    a.umbrellaHex.toString(16),
  ].join('|');
}

function hashKeyToSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 1000) / 1000;
}

function buildWeaponMesh(
  weaponId: FoodItemId | null | undefined,
  assets: CharacterAssetLibrary3D,
): THREE.Group {
  const g = new THREE.Group();
  if (!isWeaponItemId(weaponId)) return g;
  const parts = assets.getWeaponParts(weaponId);
  const primary = new THREE.Mesh(parts.primary, assets.getWeaponMat(parts.primaryMatKind));
  primary.castShadow = true;
  g.add(primary);
  if (parts.secondary && parts.secondaryMatKind) {
    const secondary = new THREE.Mesh(parts.secondary, assets.getWeaponMat(parts.secondaryMatKind));
    secondary.castShadow = true;
    g.add(secondary);
  }
  return g;
}

function disposeNonSharedSubtree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      if (obj.geometry && obj.geometry.userData?.shared !== true) {
        obj.geometry.dispose();
      }
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) {
          if (m.userData?.shared !== true) m.dispose();
        }
      } else if (obj.material && obj.material.userData?.shared !== true) {
        obj.material.dispose();
      }
    }
  });
}

function populateHeadGroup(
  head: THREE.Group,
  appearance: PlayerAppearance,
  assets: CharacterAssetLibrary3D,
  lod: CharacterLod,
  includeEyelids: boolean,
  detailMeshes?: THREE.Object3D[],
): { leftEyelid: THREE.Mesh; rightEyelid: THREE.Mesh } {
  const build = appearance.bodyBuild;
  const skinMat = assets.getSkinMat(appearance.skinHex);
  const hairMat = assets.getHairMat(appearance.hairHex, appearance.hairStyle === 'buzz');
  const browMat = assets.getBrowMat(appearance.hairHex);
  const lipMat = assets.getLipMat(appearance.skinHex);

  const skull = new THREE.Mesh(assets.getHeadGeo(build, lod), assets.getHeadSkinMat(appearance.skinHex));
  skull.castShadow = true;
  skull.receiveShadow = true;
  head.add(skull);

  // Expressive eyeballs seated inside recessed orbital sockets (merged pair: -1 draw call per LOD1 rig)
  const eyePos = getEyePositions(build);
  const eyesPair = new THREE.Mesh(assets.getEyesPairGeo(build, lod), assets.eyeMat);
  head.add(eyesPair);

  // Upper eyelids (blink / sleep)
  const lidGeo = assets.getEyelidGeo();
  const leftEyelid = new THREE.Mesh(lidGeo, skinMat);
  leftEyelid.position.copy(eyePos.left);
  leftEyelid.rotation.z = 0.62; // Open by default
  leftEyelid.visible = includeEyelids;

  const rightEyelid = new THREE.Mesh(lidGeo, skinMat);
  rightEyelid.position.copy(eyePos.right);
  rightEyelid.rotation.z = 0.62;
  rightEyelid.visible = includeEyelids;
  if (includeEyelids) {
    head.add(leftEyelid, rightEyelid);
    detailMeshes?.push(leftEyelid, rightEyelid);
  }

  // Eyebrows & sculpted lips (no micro-shadow noise)
  const brows = new THREE.Mesh(assets.getEyebrowsGeo(build), browMat);
  head.add(brows);
  const lips = new THREE.Mesh(assets.getLipsGeo(build), lipMat);
  head.add(lips);
  detailMeshes?.push(brows, lips);

  // Skull-conformed hair (all 8 styles)
  const hairGeo = assets.getHairGeo(appearance.hairStyle, build, lod);
  if (hairGeo) {
    const hairMesh = new THREE.Mesh(hairGeo, hairMat);
    hairMesh.castShadow = false;
    hairMesh.receiveShadow = true;
    head.add(hairMesh);
  }

  // Skull-conformed facial hair (stubble / beard / mustache)
  const fHairGeo = assets.getFacialHairGeo(appearance.facialHair, build, lod);
  if (fHairGeo) {
    const fMat =
      appearance.facialHair === 'stubble'
        ? assets.getStubbleMat(appearance.hairHex)
        : assets.getHairMat(appearance.hairHex, false);
    const fMesh = new THREE.Mesh(fHairGeo, fMat);
    fMesh.castShadow = false;
    head.add(fMesh);
  }

  // Glasses (round / square slim rims + bridge + temples + translucent lenses)
  const glassesGeos = assets.getGlassesGeos(appearance.glasses, build);
  if (glassesGeos) {
    const frame = new THREE.Mesh(glassesGeos.frame, assets.glassesFrameMat);
    frame.castShadow = false;
    const lenses = new THREE.Mesh(glassesGeos.lenses, assets.glassesLensMat);
    lenses.castShadow = false;
    head.add(frame, lenses);
    detailMeshes?.push(frame, lenses);
  }

  return { leftEyelid, rightEyelid };
}

/**
 * Builds an anatomically proportional 1:7.25 sculpted 3D human (~1.74m tall at heightScale=1.0).
 * Feet bottoms rest strictly at y = 0.00m in `bodyPivot`.
 * Local forward axis is +X (matching coreHeadingToYaw3D), right side is +Z.
 */
export function createCharacterRig3D(
  appearance: PlayerAppearance,
  sharedAssets?: CharacterAssetLibrary3D,
  lod: CharacterLod = 1,
): CharacterRig3D {
  const ownsAssets = !sharedAssets;
  const assets = sharedAssets ?? createCharacterAssetLibrary3D();
  const build = appearance.bodyBuild;
  const hScale = appearance.heightScale ?? 1.0;
  const sScale = appearance.shoulderScale ?? 1.0;
  const hasDistinctJacket = appearance.jacketHex !== appearance.shirtHex;

  const skinMat = assets.getSkinMat(appearance.skinHex);
  const shirtMat = assets.getFabricMat(appearance.shirtHex, 'shirt');
  const jacketMat = assets.getFabricMat(appearance.jacketHex, 'jacket');
  const accentMat = assets.getFabricMat(appearance.accentHex, 'accent');
  const pantsMat = assets.getPantsMat(appearance.pantsHex);
  const shoeMat = assets.getShoeMat(appearance.shoeHex);

  const root = new THREE.Group();
  root.userData.assetsRef = assets;
  const detailMeshes: THREE.Object3D[] = [];
  const detailShadowMeshes: THREE.Object3D[] = [];

  // Soft Gaussian contact shadow decal flush with ground surface
  const shadowDisc = new THREE.Mesh(assets.getShadowDiscGeo(), assets.shadowDiscMat);
  shadowDisc.position.y = 0.014;
  shadowDisc.renderOrder = 1;
  root.add(shadowDisc);

  const bodyPivot = new THREE.Group();
  bodyPivot.scale.set(hScale, hScale, hScale);
  root.add(bodyPivot);

  const lod1Group = new THREE.Group();
  lod1Group.name = 'CharacterLOD1';
  bodyPivot.add(lod1Group);

  // Pelvis at hip height (0.90m)
  const pelvis = new THREE.Group();
  pelvis.position.set(0, RIG_DIMS.pelvisY, 0);
  lod1Group.add(pelvis);

  const pelvisMesh = new THREE.Mesh(assets.getPelvisGeo(build, lod), pantsMat);
  pelvisMesh.castShadow = true;
  pelvisMesh.receiveShadow = true;
  pelvis.add(pelvisMesh);

  const beltGeos = assets.getBeltGeos(build);
  const beltStrap = new THREE.Mesh(beltGeos.strap, assets.beltLeatherMat);
  const beltBuckle = new THREE.Mesh(beltGeos.buckle, assets.buckleMetalMat);
  pelvis.add(beltStrap, beltBuckle);
  detailMeshes.push(beltBuckle);

  // Torso (sculpted anatomical loft, tailored open-front jacket OR collared shirt)
  const torso = new THREE.Group();
  torso.position.set(0, RIG_DIMS.torsoOffsetY, 0);
  pelvis.add(torso);

  const shirtMesh = new THREE.Mesh(assets.getShirtTorsoGeo(build, lod), shirtMat);
  shirtMesh.castShadow = true;
  shirtMesh.receiveShadow = true;
  torso.add(shirtMesh);

  if (hasDistinctJacket) {
    const jacketMesh = new THREE.Mesh(assets.getJacketTorsoGeo(build, lod), jacketMat);
    jacketMesh.castShadow = true;
    jacketMesh.receiveShadow = true;
    torso.add(jacketMesh);
  }

  const accentMesh = new THREE.Mesh(assets.getTorsoAccentGeo(build, hasDistinctJacket), accentMat);
  torso.add(accentMesh);

  // Neck
  const neck = new THREE.Mesh(assets.getNeckGeo(build, lod), skinMat);
  neck.castShadow = false;
  neck.receiveShadow = true;
  torso.add(neck);

  // Head
  const head = new THREE.Group();
  head.position.set(RIG_DIMS.headOffsetX, RIG_DIMS.headOffsetY, 0);
  torso.add(head);
  const { leftEyelid, rightEyelid } = populateHeadGroup(
    head,
    appearance,
    assets,
    lod,
    true,
    detailMeshes,
  );

  // Articulated Arms
  const shoulderZ = SHOULDER_OFFSET_Z[build];
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(0, RIG_DIMS.shoulderOffsetY, side * shoulderZ);
    torso.add(shoulder);

    if (hasDistinctJacket) {
      const upper = new THREE.Mesh(assets.getUpperArmLongGeo(build, lod), jacketMat);
      upper.castShadow = false;
      upper.receiveShadow = true;
      shoulder.add(upper);
    } else {
      const parts = assets.getUpperArmShortGeos(build, lod);
      const sleeve = new THREE.Mesh(parts.sleeve, shirtMat);
      sleeve.castShadow = false;
      sleeve.receiveShadow = true;
      const skinUpper = new THREE.Mesh(parts.skin, skinMat);
      skinUpper.castShadow = false;
      skinUpper.receiveShadow = true;
      shoulder.add(sleeve, skinUpper);
    }

    const elbow = new THREE.Group();
    elbow.position.set(0, -RIG_DIMS.upperArmLen, 0);
    shoulder.add(elbow);

    if (hasDistinctJacket) {
      const fore = new THREE.Mesh(assets.getForearmGeo(build, lod, true), jacketMat);
      fore.castShadow = false;
      fore.receiveShadow = true;
      const cuffPeek = new THREE.Mesh(assets.getShirtCuffPeekGeo(build), accentMat);
      const wristSkin = new THREE.Mesh(assets.getBareWristGeo(build), skinMat);
      elbow.add(fore, cuffPeek, wristSkin);
    } else {
      const fore = new THREE.Mesh(assets.getForearmGeo(build, lod, false), skinMat);
      fore.castShadow = false;
      fore.receiveShadow = true;
      elbow.add(fore);
    }

    const wrist = new THREE.Group();
    wrist.position.set(0, -RIG_DIMS.forearmLen, 0);
    elbow.add(wrist);

    const hand = new THREE.Mesh(assets.getHandGeo(side, lod), skinMat);
    hand.castShadow = false;
    wrist.add(hand);

    return { shoulder, elbow, wrist };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Sculpted J-handle 8-panel scalloped umbrella gripped inside right hand palm
  const umbrella = new THREE.Group();
  umbrella.position.set(0.008, -0.02, -0.012);
  const umbGeos = assets.getUmbrellaGeos();
  const umbCanopy = new THREE.Mesh(umbGeos.canopy, assets.getUmbrellaCanopyMat(appearance.umbrellaHex));
  umbCanopy.castShadow = true;
  umbCanopy.receiveShadow = true;
  const umbMetal = new THREE.Mesh(umbGeos.metal, assets.umbrellaMetalMat);
  const umbHandle = new THREE.Mesh(umbGeos.handle, assets.umbrellaHandleMat);
  umbrella.add(umbCanopy, umbMetal, umbHandle);
  umbrella.visible = false;
  rightArm.wrist.add(umbrella);

  // Weapon slot attached to right hand palm (+Z weapon forward rotated to match +X body forward)
  const weaponMesh = new THREE.Group();
  weaponMesh.position.set(0.018, -0.048, -0.006);
  weaponMesh.rotation.y = Math.PI / 2;
  rightArm.wrist.add(weaponMesh);

  // Articulated Legs
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(0, RIG_DIMS.hipOffsetY, side * RIG_DIMS.hipOffsetZBase * sScale);
    pelvis.add(hip);

    const thigh = new THREE.Mesh(assets.getThighGeo(build, lod), pantsMat);
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -RIG_DIMS.thighLen, 0);
    hip.add(knee);

    const shin = new THREE.Mesh(assets.getShinGeo(build, lod), pantsMat);
    shin.castShadow = false;
    shin.receiveShadow = true;
    knee.add(shin);

    const ankle = new THREE.Group();
    ankle.position.set(0, -RIG_DIMS.shinLen, 0);
    knee.add(ankle);

    const shoeGeos = assets.getShoeGeos(lod);
    const shoeUpper = new THREE.Mesh(shoeGeos.upper, shoeMat);
    shoeUpper.castShadow = false;
    shoeUpper.receiveShadow = true;
    const shoeSole = new THREE.Mesh(shoeGeos.sole, assets.shoeSoleMat);
    shoeSole.castShadow = false;
    shoeSole.receiveShadow = true;
    ankle.add(shoeUpper, shoeSole);

    return { hip, knee, ankle };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // True single-draw-call low-poly LOD2 proxy (skin + vertex-colored clothing + non-buzz hair baked into assets.lod2BodyMat!)
  const lod2Group = new THREE.Group();
  lod2Group.name = 'CharacterLOD2';

  const skinTemplate = assets.getLod2SkinGeo(build);
  const clothTemplate = assets.getLod2ClothingGeo(build, hasDistinctJacket);
  const lod2HairGeo =
    appearance.hairStyle !== 'buzz' ? assets.getHairGeo(appearance.hairStyle, build, 2) : null;

  const skinCol = new THREE.Color(appearance.skinHex);
  const upperCol = new THREE.Color(hasDistinctJacket ? appearance.jacketHex : appearance.shirtHex);
  const pantsCol = new THREE.Color(appearance.pantsHex);
  const shoeCol = new THREE.Color(appearance.shoeHex);
  const hairCol = new THREE.Color(clampMinSrgbLuminance(appearance.hairHex, 0.15));

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];

  const appendLod2Part = (
    src: THREE.BufferGeometry,
    ox: number,
    oy: number,
    oz: number,
    colorFn: (vi: number) => THREE.Color,
  ) => {
    const pos = src.getAttribute('position') as THREE.BufferAttribute;
    const nrm = src.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const uv = src.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const idx = src.getIndex();
    const count = idx ? idx.count : pos.count;
    for (let k = 0; k < count; k += 1) {
      const vi = idx ? idx.getX(k) : k;
      positions.push(pos.getX(vi) + ox, pos.getY(vi) + oy, pos.getZ(vi) + oz);
      if (nrm) {
        normals.push(nrm.getX(vi), nrm.getY(vi), nrm.getZ(vi));
      } else {
        normals.push(0, 1, 0);
      }
      if (uv) {
        uvs.push(uv.getX(vi), uv.getY(vi));
      } else {
        uvs.push(0, 0);
      }
      const c = colorFn(vi);
      colors.push(c.r, c.g, c.b);
    }
  };

  appendLod2Part(skinTemplate, 0, 0, 0, () => skinCol);
  const slots = clothTemplate.userData.lodSlots as Float32Array;
  appendLod2Part(clothTemplate, 0, 0, 0, (vi) =>
    slots[vi] === 0 ? upperCol : slots[vi] === 1 ? pantsCol : shoeCol,
  );
  if (lod2HairGeo) {
    appendLod2Part(
      lod2HairGeo,
      RIG_DIMS.headOffsetX,
      RIG_DIMS.pelvisY + RIG_DIMS.torsoOffsetY + RIG_DIMS.headOffsetY,
      0,
      () => hairCol,
    );
  }

  const lod2Geo = new THREE.BufferGeometry();
  lod2Geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  lod2Geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  lod2Geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  lod2Geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  lod2Geo.computeBoundingSphere();

  const lod2Mesh = new THREE.Mesh(lod2Geo, assets.lod2BodyMat);
  lod2Mesh.name = 'CharacterLOD2Mesh';
  lod2Mesh.receiveShadow = true;
  lod2Mesh.castShadow = false;
  lod2Group.add(lod2Mesh);

  lod1Group.visible = lod === 1;
  lod2Group.visible = lod === 2;
  bodyPivot.add(lod2Group);

  const appearanceKey = getAppearanceKey(appearance);

  return {
    root,
    bodyPivot,
    pelvis,
    torso,
    head,
    leftEyelid,
    rightEyelid,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    leftWrist: leftArm.wrist,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    rightWrist: rightArm.wrist,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    leftAnkle: leftLeg.ankle,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    rightAnkle: rightLeg.ankle,
    umbrella,
    weaponMesh,
    shadowDisc,
    appearanceKey,
    lod,
    lod1Group,
    lod2Group,
    detailMeshes,
    detailShadowMeshes,
    phaseSeed: hashKeyToSeed(appearanceKey),
    ownsAssets,
    ownedAssets: ownsAssets ? assets : null,
  };
}

/**
 * Switches character rig detail level IN-PLACE (zero dispose/recreate thrashing mid-frame!).
 * Swaps articulated LOD1 rig with the 3-draw-call ~550-tri LOD2 silhouette proxy.
 */
export function setCharacterRigLod(rig: CharacterRig3D, targetLod: CharacterLod): void {
  if (rig.lod === targetLod) return;
  rig.lod = targetLod;
  const highDetail = targetLod === 1;
  rig.lod1Group.visible = highDetail;
  rig.lod2Group.visible = !highDetail;
  for (let i = 0; i < rig.detailMeshes.length; i += 1) {
    rig.detailMeshes[i]!.visible = highDetail;
  }
  for (let i = 0; i < rig.detailShadowMeshes.length; i += 1) {
    rig.detailShadowMeshes[i]!.castShadow = highDetail;
  }
}

export function disposeCharacterRig3D(rig: CharacterRig3D): void {
  disposeNonSharedSubtree(rig.root);
  if (rig.ownsAssets && rig.ownedAssets) {
    rig.ownedAssets.dispose();
    rig.ownedAssets = null;
  }
}

export function updateCharacterRig3D(rig: CharacterRig3D, pose: CharacterPoseUpdate): void {
  const groundY = pose.groundY ?? 0.14;
  const world = tileToWorld3D(pose.x, pose.y, groundY);
  rig.root.position.set(world.x, world.y, world.z);
  rig.root.rotation.y = coreHeadingToYaw3D(pose.facingAngle);

  rig.bodyPivot.visible = !pose.hiddenForFirstPerson;
  rig.shadowDisc.visible = pose.posture !== 'lying';

  const amp = Math.max(0, Math.min(1, pose.strideAmplitude));
  const phase = pose.stridePhase;
  const limp = Math.max(0, Math.min(1, pose.limpFactor ?? 0));
  const hScale = rig.bodyPivot.scale.y || 1;
  const assets = (rig.root.userData.assetsRef as CharacterAssetLibrary3D | undefined) ?? rig.ownedAssets;

  // Lightweight single-draw-call LOD2 proxy animation (~550 tris / 1 call)
  if (rig.lod === 2 && pose.posture === 'standing') {
    rig.lod1Group.visible = false;
    rig.lod2Group.visible = true;
    rig.bodyPivot.rotation.set(0, 0, 0);
    rig.bodyPivot.position.set(0, 0, 0);
    rig.lod2Group.position.set(0, Math.abs(Math.sin(phase)) * 0.03 * amp, 0);
    rig.lod2Group.rotation.set(0, Math.sin(phase) * 0.08 * amp, -pose.bodyLean * 0.14);
    return;
  }
  rig.lod1Group.visible = true;
  rig.lod2Group.visible = false;

  // Periodic natural eyelid blink with occasional double-blink (~every 3rd cycle; frozen on pause, skipped in LOD2)
  if (rig.lod === 1) {
    const blinkCycle = 3.2 + rig.phaseSeed * 1.9;
    const rawBlinkTime = pose.simTime + rig.phaseSeed * 7.3;
    const cycleIdx = Math.floor(rawBlinkTime / blinkCycle);
    const blinkT = rawBlinkTime % blinkCycle;
    const isDoubleCycle = cycleIdx % 3 === 0;
    const blinkAmt =
      pose.posture === 'lying'
        ? 1.0
        : blinkT < 0.14
          ? Math.sin((blinkT / 0.14) * Math.PI)
          : isDoubleCycle && blinkT >= 0.23 && blinkT < 0.36
            ? Math.sin(((blinkT - 0.23) / 0.13) * Math.PI) * 0.92
            : 0.0;
    const lidAngle = 0.62 * (1 - blinkAmt);
    rig.leftEyelid.rotation.z = lidAngle;
    rig.rightEyelid.rotation.z = lidAngle;
  }

  // Always swap weapon cleanly and free any non-shared meshes
  const curWep = rig.weaponMesh.userData.weaponId as FoodItemId | null | undefined;
  const nextWep = pose.equippedWeaponId ?? null;
  if (curWep !== nextWep && assets) {
    while (rig.weaponMesh.children.length > 0) {
      const child = rig.weaponMesh.children[0]!;
      disposeNonSharedSubtree(child);
      rig.weaponMesh.remove(child);
    }
    if (isWeaponItemId(nextWep)) {
      rig.weaponMesh.add(buildWeaponMesh(nextWep, assets));
    }
    rig.weaponMesh.userData.weaponId = nextWep;
  }

  // --- LYING POSTURE (supine cleanly atop mattress or floor, zero -0.22m backward shift!) ---
  if (pose.posture === 'lying') {
    const surfaceY = pose.lyingSurfaceY ?? groundY;
    const breath = Math.sin(pose.simTime * 1.4 + rig.phaseSeed * 6.28) * 0.008;
    const headSide = rig.phaseSeed >= 0.5 ? 1 : -1;
    rig.bodyPivot.rotation.set(0, 0, Math.PI * 0.5);
    rig.bodyPivot.position.set(0.04, surfaceY - groundY + 0.105 * hScale, 0);
    rig.pelvis.position.set(0, 0, 0);
    rig.pelvis.rotation.set(0, 0, 0);
    rig.torso.rotation.set(0, 0, breath);
    rig.head.rotation.set(headSide * 0.06, headSide * 0.08, 0.05);
    rig.leftHip.rotation.set(0, 0, 0.05);
    rig.rightHip.rotation.set(0, 0, -0.03);
    rig.leftKnee.rotation.set(0, 0, -0.11);
    rig.rightKnee.rotation.set(0, 0, -0.04);
    rig.leftAnkle.rotation.set(0, 0, -0.22);
    rig.rightAnkle.rotation.set(0, 0, -0.29);
    rig.leftShoulder.rotation.set(-0.16, 0, 0.06);
    rig.leftElbow.rotation.set(0, 0, 0.24);
    rig.leftWrist.rotation.set(0, 0, 0);
    rig.rightShoulder.rotation.set(0.12, 0, 0.03);
    rig.rightElbow.rotation.set(0, 0, 0.14);
    rig.rightWrist.rotation.set(0, 0, 0);
    rig.umbrella.visible = false;
    rig.weaponMesh.visible = false;
    return;
  }

  rig.bodyPivot.rotation.set(0, 0, 0);
  rig.bodyPivot.position.set(0, 0, 0);
  rig.weaponMesh.visible = true;

  // --- SEATED POSTURE (flush on park bench / chair / sofa seat top) ---
  if (pose.posture === 'seated') {
    const seatTopY = pose.seatTopY ?? 0.65;
    const pelvisLocalY = Math.max(0.45, (seatTopY - groundY + 0.072) / hScale);
    const breath = Math.sin(pose.simTime * 1.9 + rig.phaseSeed * 6.28) * 0.008;
    const seatSway = Math.sin(pose.simTime * 0.55 + rig.phaseSeed * 6.28) * 0.015;
    rig.pelvis.position.set(0, pelvisLocalY, 0);
    rig.pelvis.rotation.set(0, 0, 0);
    let seatRelLook = pose.lookAngle - pose.facingAngle;
    while (seatRelLook > Math.PI) seatRelLook -= Math.PI * 2;
    while (seatRelLook < -Math.PI) seatRelLook += Math.PI * 2;
    seatRelLook = Math.max(-0.7, Math.min(0.7, seatRelLook));
    rig.torso.rotation.set(seatSway, seatSway * 0.6, 0.07 + breath);
    rig.head.rotation.set(0, -seatSway * 0.8 - seatRelLook * 0.55, -0.06);
    rig.leftHip.rotation.set(0, 0, 1.46);
    rig.rightHip.rotation.set(0, 0, 1.51);
    rig.leftKnee.rotation.set(0, 0, -1.42);
    rig.rightKnee.rotation.set(0, 0, -1.52);
    rig.leftAnkle.rotation.set(0, 0, -0.04);
    rig.rightAnkle.rotation.set(0, 0, 0.02);
    rig.leftShoulder.rotation.set(0.09, 0, 0.41);
    rig.leftElbow.rotation.set(0, 0, 0.8);
    rig.leftWrist.rotation.set(0, 0, 0);
    rig.rightShoulder.rotation.set(-0.07, 0, 0.47);
    rig.rightElbow.rotation.set(0, 0, 0.92);
    rig.rightWrist.rotation.set(0, 0, 0);
    rig.umbrella.visible = false;
    return;
  }

  // --- STANDING / WALKING / JOGGING / SPRINTING BIOMECHANICAL CYCLE ---
  const breath = Math.sin(pose.simTime * 2.1 + rig.phaseSeed * 6.28) * 0.007;
  const sinP = Math.sin(phase);
  const cosP = Math.cos(phase);
  const legSwing = sinP * 0.6 * amp;
  const bob = Math.abs(sinP) * 0.04 * amp + breath * (1 - amp * 0.5);

  const cue = pose.socialCue;
  const idleFactor = amp < 0.05 ? Math.max(0, 1 - amp / 0.05) : 0;
  const weightShift =
    idleFactor > 0 && !cue
      ? Math.sin(pose.simTime * 0.65 + rig.phaseSeed * Math.PI * 2) * idleFactor
      : 0;

  rig.pelvis.position.set(0, RIG_DIMS.pelvisY + bob, weightShift * 0.012);
  rig.pelvis.rotation.set(cosP * 0.032 * amp, -sinP * 0.095 * amp, 0);

  rig.leftHip.rotation.set(0, 0, legSwing + weightShift * 0.018);
  rig.rightHip.rotation.set(0, 0, -legSwing * (1 - limp * 0.42) - weightShift * 0.018);

  // Double-harmonic knee bend (always <= 0 so knees never bend forward)
  const leftSwingUp = Math.max(0, -sinP * 0.85 + cosP * 0.32);
  const rightSwingUp = Math.max(0, sinP * 0.85 - cosP * 0.32);
  rig.leftKnee.rotation.set(0, 0, -leftSwingUp * 0.78 * amp);
  rig.rightKnee.rotation.set(0, 0, -rightSwingUp * 0.78 * amp * (1 - limp * 0.45));

  // Natural heel-strike (+0.16) / toe-off (-0.28) ankle pitch
  rig.leftAnkle.rotation.set(0, 0, -cosP * 0.2 * amp + leftSwingUp * 0.14 * amp);
  rig.rightAnkle.rotation.set(0, 0, cosP * 0.2 * amp + rightSwingUp * 0.14 * amp);

  // Subtle counter-rotation of upper torso & posture leans
  let torsoPitch = -pose.bodyLean * 0.17 - limp * 0.07 + breath * 1.4; // negative Z = forward lean
  const torsoRoll = -pose.lateralLean * 0.11 - limp * 0.055 + weightShift * 0.038; // negative X = lean right (+Z)
  let torsoYaw = sinP * 0.135 * amp;

  // Head look clamped relative to body
  let relLook = pose.lookAngle - pose.facingAngle;
  while (relLook > Math.PI) relLook -= Math.PI * 2;
  while (relLook < -Math.PI) relLook += Math.PI * 2;
  relLook = Math.max(-1.05, Math.min(1.05, relLook));
  const idleScan =
    idleFactor > 0 && !cue && Math.abs(relLook) < 0.08
      ? Math.sin(pose.simTime * 0.38 + rig.phaseSeed * 11.3) *
        Math.sin(pose.simTime * 0.17 + rig.phaseSeed * 5.7) *
        0.14 *
        idleFactor
      : 0;
  let headYaw = -relLook + idleScan;
  let headPitch = Math.abs(relLook) > 0.12 ? -0.025 : 0;
  let headRoll = 0;

  // Reset arm neutral Euler axes
  rig.leftShoulder.rotation.set(0, 0, -legSwing * 0.72);
  rig.leftElbow.rotation.set(0, 0, 0.22 + Math.max(0, -legSwing) * 0.42);
  rig.leftWrist.rotation.set(0, 0, 0);

  if (limp >= 0.2) {
    // Guarded protective left arm against ribs
    rig.leftShoulder.rotation.set(0.08, 0, 0.24);
    rig.leftElbow.rotation.set(0, 0, 1.05);
  }

  const swingAttack = (pose.attackSwingTimer ?? 0) > 0;
  const showUmbrella =
    Boolean(pose.hasUmbrella) && !swingAttack && !isWeaponItemId(nextWep);

  // Right arm & combat swing / umbrella / social cues
  if (swingAttack) {
    const t = Math.max(0, Math.min(1, 1 - (pose.attackSwingTimer ?? 0) / 0.35));
    // 3-phase: windup (0..0.28) -> fast slash (0.28..0.62) -> recovery (0.62..1.0)
    if (t < 0.28) {
      const k = t / 0.28;
      rig.rightShoulder.rotation.set(-0.22 * k, 0, 1.95 * k + 0.35);
      rig.rightElbow.rotation.set(0, 0, 0.75 * k);
      torsoYaw -= 0.42 * k;
    } else if (t < 0.62) {
      const k = (t - 0.28) / 0.34;
      rig.rightShoulder.rotation.set(-0.22 + 0.58 * k, 0, 2.3 - 1.65 * k);
      rig.rightElbow.rotation.set(0, 0, 0.75 - 0.55 * k);
      torsoYaw += -0.42 + 0.92 * k;
      torsoPitch -= 0.14 * Math.sin(k * Math.PI);
    } else {
      const k = (t - 0.62) / 0.38;
      rig.rightShoulder.rotation.set(0.36 * (1 - k), 0, 0.65 * (1 - k));
      rig.rightElbow.rotation.set(0, 0, 0.2 + 0.12 * (1 - k));
      torsoYaw += 0.5 * (1 - k);
    }
    rig.rightWrist.rotation.set(0, 0, -0.25);
    // Left arm counterbalance
    rig.leftShoulder.rotation.set(0.18, 0, -0.35);
    rig.leftElbow.rotation.set(0, 0, 0.65);
  } else if (showUmbrella) {
    // Tucked natural hold beside torso with snug upward forearm bend; umbrella counter-rotated overhead!
    rig.rightShoulder.rotation.set(-0.08, 0, 0.28);
    rig.rightElbow.rotation.set(0.06, 0, 1.48);
    rig.rightWrist.rotation.set(0, 0, 0);
    if (cue === 'wave') {
      // Wave cheerfully with free left arm while keeping umbrella steady in right hand!
      rig.leftShoulder.rotation.set(0.38, 0, 2.55);
      rig.leftElbow.rotation.set(0.28 + Math.sin(pose.simTime * 11.5) * 0.34, 0, 0.35);
      headRoll = 0.08;
    }
  } else if (cue === 'wave') {
    rig.rightShoulder.rotation.set(-0.36, 0, 2.58);
    rig.rightElbow.rotation.set(-0.26 + Math.sin(pose.simTime * 11.5) * 0.34, 0, 0.32);
    rig.rightWrist.rotation.set(0, 0, Math.sin(pose.simTime * 11.5) * 0.18);
    headRoll = -0.07;
  } else {
    rig.rightShoulder.rotation.set(0, 0, legSwing * 0.72);
    rig.rightElbow.rotation.set(0, 0, 0.22 + Math.max(0, legSwing) * 0.42);
    rig.rightWrist.rotation.set(0, 0, 0);
  }

  // Remaining 4 NpcSocialCues layered cleanly on torso/head/arms
  if (cue === 'nod') {
    headPitch -= Math.max(0, Math.sin(pose.simTime * 7.5)) * 0.24;
    torsoPitch -= 0.04;
  } else if (cue === 'avoid') {
    torsoYaw += 0.34;
    headYaw -= 0.48;
    headPitch -= 0.1;
  } else if (cue === 'flinch') {
    torsoPitch += 0.14;
    rig.pelvis.position.y -= 0.06;
    rig.leftHip.rotation.z += 0.18;
    rig.rightHip.rotation.z += 0.18;
    rig.leftKnee.rotation.z -= 0.32;
    rig.rightKnee.rotation.z -= 0.32;
    rig.leftShoulder.rotation.set(0.22, 0, 1.38);
    rig.leftElbow.rotation.set(0, 0, 1.45);
    if (!showUmbrella) {
      rig.rightShoulder.rotation.set(-0.22, 0, 1.42);
      rig.rightElbow.rotation.set(0, 0, 1.45);
    }
    headPitch += 0.1;
  } else if (cue === 'shiver') {
    const buzz = Math.sin(pose.simTime * 24 + rig.phaseSeed * 12) * 0.015;
    torsoPitch -= 0.11;
    torsoYaw += buzz * 1.4;
    headPitch -= 0.1;
    headYaw += buzz * 1.8;
    rig.leftShoulder.rotation.set(0.28, 0, 0.34 + buzz);
    rig.leftElbow.rotation.set(0, 0, 1.48);
    if (!showUmbrella) {
      rig.rightShoulder.rotation.set(-0.28, 0, 0.34 - buzz);
      rig.rightElbow.rotation.set(0, 0, 1.48);
    }
  }

  rig.torso.rotation.set(torsoRoll, torsoYaw, torsoPitch);
  rig.head.rotation.set(headRoll, headYaw, headPitch);

  // --- QUATERNION-STABILIZED UPRIGHT VERTICAL UMBRELLA ---
  rig.umbrella.visible = showUmbrella;
  if (showUmbrella) {
    _qPelvis.setFromEuler(rig.pelvis.rotation);
    _qTorso.setFromEuler(rig.torso.rotation);
    _qShoulder.setFromEuler(rig.rightShoulder.rotation);
    _qElbow.setFromEuler(rig.rightElbow.rotation);
    _qWrist.setFromEuler(rig.rightWrist.rotation);

    _qParent
      .copy(_qPelvis)
      .multiply(_qTorso)
      .multiply(_qShoulder)
      .multiply(_qElbow)
      .multiply(_qWrist);

    const windSwayX = Math.sin(pose.simTime * 2.4 + rig.phaseSeed * 9) * 0.02;
    const windSwayZ = Math.cos(pose.simTime * 1.8 + rig.phaseSeed * 7) * 0.018;
    // Balanced canopy centered cleanly overhead
    _eUmbTilt.set(-0.04 + windSwayZ, 0, -0.03 + windSwayX, 'XYZ');
    _qTilt.setFromEuler(_eUmbTilt);

    rig.umbrella.quaternion.copy(_qParent).invert().multiply(_qTilt);
  }
}

/**
 * Compact sculpted seated driver bust synced to actual player/NPC appearance inside vehicles.
 */
export function buildDriverBust3D(
  appearance: PlayerAppearance,
  sharedAssets?: CharacterAssetLibrary3D,
): THREE.Group {
  const assets = sharedAssets ?? createCharacterAssetLibrary3D();
  const build = appearance.bodyBuild;
  const hasDistinctJacket = appearance.jacketHex !== appearance.shirtHex;
  const outerMat = assets.getFabricMat(
    hasDistinctJacket ? appearance.jacketHex : appearance.shirtHex,
    hasDistinctJacket ? 'jacket' : 'shirt',
  );
  const skinMat = assets.getSkinMat(appearance.skinHex);
  const [hsx, hsy, hsz] = BUILD_HEAD_SCALE[build];

  const bust = new THREE.Group();
  bust.userData.appearanceKey = getAppearanceKey(appearance);
  bust.userData.ownsAssets = !sharedAssets;
  if (!sharedAssets) bust.userData.ownedAssets = assets;

  const torso = new THREE.Mesh(assets.getDriverTorsoGeo(build), outerMat);
  torso.position.set(0, -0.18, 0);
  bust.add(torso);

  const widthScale = build === 'slim' ? 0.89 : build === 'broad' ? 1.14 : 1.0;
  for (const side of [-1, 1] as const) {
    const hand = new THREE.Mesh(assets.getHandGeo(side, 2), skinMat);
    hand.position.set(0.304, -0.086, side * 0.136 * widthScale);
    hand.scale.set(0.92, 0.96, 0.94);
    hand.rotation.set(side * 0.12, side * 0.22, Math.PI * 0.54);
    bust.add(hand);
  }

  const neck = new THREE.Mesh(assets.getNeckGeo(build, 2), skinMat);
  neck.position.set(0, -0.44, 0);
  bust.add(neck);

  const head = new THREE.Group();
  head.position.set(0.01, 0.16, 0);
  head.scale.set(0.98 * hsx, 0.98 * hsy, 0.98 * hsz);
  populateHeadGroup(head, appearance, assets, 2, false);
  bust.add(head);

  return bust;
}

/**
 * First-person sculpted LOD0 hands/forearms/wristwatch viewmodel.
 * Uses composite cache key covering skin/jacket/shirt/accent/build so jacket colors NEVER go stale.
 */
export interface FirstPersonHandsRig {
  root: THREE.Group;
  leftHand: THREE.Group;
  rightHand: THREE.Group;
  weaponSlot: THREE.Group;
  getMaterialKey: () => string;
  update: (
    appearance: PlayerAppearance,
    weaponId: FoodItemId | null,
    stridePhase: number,
    strideAmp: number,
    swingTimer: number,
    visible: boolean,
    aspect?: number,
  ) => void;
  dispose: () => void;
}

export function createFirstPersonHandsRig(
  initialAppearance: PlayerAppearance,
  sharedAssets?: CharacterAssetLibrary3D,
): FirstPersonHandsRig {
  const ownsAssets = !sharedAssets;
  const assets = sharedAssets ?? createCharacterAssetLibrary3D();
  const root = new THREE.Group();
  root.visible = false;

  const makeMaterialKey = (a: PlayerAppearance): string =>
    `${a.skinHex.toString(16)}-${a.jacketHex.toString(16)}-${a.shirtHex.toString(16)}-${a.accentHex.toString(16)}-${a.bodyBuild}`;

  let cachedMatKey = makeMaterialKey(initialAppearance);
  let cachedWep: FoodItemId | null = null;

  const leftHand = new THREE.Group();
  const rightHand = new THREE.Group();
  const weaponSlot = new THREE.Group();
  weaponSlot.position.set(0.0, 0.015, -0.065);
  weaponSlot.rotation.set(-0.18, Math.PI, 0); // Point +Z blade/barrel cleanly away down -Z
  rightHand.add(weaponSlot);

  const leftParts = assets.getFpForearmParts(-1);
  const rightParts = assets.getFpForearmParts(1);

  const sleeveHexFor = (a: PlayerAppearance): number =>
    a.jacketHex !== a.shirtHex ? a.jacketHex : a.shirtHex;

  const leftSleeve = new THREE.Mesh(
    leftParts.sleeve,
    assets.getFabricMat(sleeveHexFor(initialAppearance), 'jacket'),
  );
  const leftCuff = new THREE.Mesh(
    leftParts.shirtCuff,
    assets.getFabricMat(initialAppearance.accentHex, 'accent'),
  );
  const leftSkin = new THREE.Mesh(leftParts.skin, assets.getSkinMat(initialAppearance.skinHex));

  // Analog wristwatch on left wrist!
  const watchGeos = assets.getWatchGeos();
  const watchGroup = new THREE.Group();
  watchGroup.position.set(0.002, 0.012, 0.054);
  watchGroup.rotation.set(0.24, 0, -0.14);
  const watchStrap = new THREE.Mesh(watchGeos.strapGeo, assets.watchStrapMat);
  const watchCase = new THREE.Mesh(watchGeos.caseGeo, assets.watchCaseMat);
  watchCase.position.set(0, 0.029, 0);
  const watchDial = new THREE.Mesh(watchGeos.dialGeo, assets.watchDialMat);
  watchDial.position.set(0, 0.029, 0);
  watchGroup.add(watchStrap, watchCase, watchDial);
  leftHand.add(leftSleeve, leftCuff, leftSkin, watchGroup);

  const rightSleeve = new THREE.Mesh(
    rightParts.sleeve,
    assets.getFabricMat(sleeveHexFor(initialAppearance), 'jacket'),
  );
  const rightCuff = new THREE.Mesh(
    rightParts.shirtCuff,
    assets.getFabricMat(initialAppearance.accentHex, 'accent'),
  );
  const rightSkin = new THREE.Mesh(rightParts.skin, assets.getSkinMat(initialAppearance.skinHex));
  rightHand.add(rightSleeve, rightCuff, rightSkin);

  leftHand.position.set(-0.28, -0.24, -0.48);
  leftHand.rotation.set(0.12, 0.2, -0.12);
  rightHand.position.set(0.28, -0.24, -0.48);
  rightHand.rotation.set(0.12, -0.2, 0.12);
  root.add(leftHand, rightHand);

  return {
    root,
    leftHand,
    rightHand,
    weaponSlot,
    getMaterialKey() {
      return cachedMatKey;
    },
    update(appearance, weaponId, stridePhase, strideAmp, swingTimer, visible, aspect = 16 / 9) {
      root.visible = visible;
      if (!visible) return;

      const nextMatKey = makeMaterialKey(appearance);
      if (nextMatKey !== cachedMatKey) {
        cachedMatKey = nextMatKey;
        const nextSleeveMat = assets.getFabricMat(sleeveHexFor(appearance), 'jacket');
        const nextCuffMat = assets.getFabricMat(appearance.accentHex, 'accent');
        const nextSkinMat = assets.getSkinMat(appearance.skinHex);
        leftSleeve.material = nextSleeveMat;
        rightSleeve.material = nextSleeveMat;
        leftCuff.material = nextCuffMat;
        rightCuff.material = nextCuffMat;
        leftSkin.material = nextSkinMat;
        rightSkin.material = nextSkinMat;
      }

      if (weaponId !== cachedWep) {
        cachedWep = weaponId;
        while (weaponSlot.children.length > 0) {
          const child = weaponSlot.children[0]!;
          disposeNonSharedSubtree(child);
          weaponSlot.remove(child);
        }
        if (isWeaponItemId(weaponId)) {
          weaponSlot.add(buildWeaponMesh(weaponId, assets));
        }
      }

      const safeAspect = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 16 / 9;
      const narrowT = Math.max(0, Math.min(1, (1.0 - safeAspect) / 0.55));
      const handX = 0.28 * (1 - narrowT) + 0.165 * narrowT;
      const handY = -0.24 * (1 - narrowT) + -0.255 * narrowT;
      const handZ = -0.48;

      const amp = Math.max(0, Math.min(1, strideAmp));
      const bobY = Math.sin(stridePhase * 2) * 0.014 * amp;
      const bobX = Math.cos(stridePhase) * 0.01 * amp;
      const swayRoll = Math.sin(stridePhase) * 0.025 * amp;

      leftHand.position.set(-handX + bobX, handY + bobY, handZ);
      leftHand.rotation.set(0.12 + bobY * 1.4, 0.2, -0.12 + swayRoll);

      const swingFrac = swingTimer > 0 ? Math.min(1, swingTimer * 3.2) : 0;
      const swingAmt = swingFrac > 0 ? Math.sin(swingFrac * Math.PI) : 0;
      rightHand.position.set(
        handX + bobX - swingAmt * 0.16,
        handY + bobY + swingAmt * 0.09,
        handZ - swingAmt * 0.11,
      );
      rightHand.rotation.set(0.12 - swingAmt * 0.95, -0.2 - swingAmt * 0.3, 0.12 + swayRoll);
    },
    dispose() {
      disposeNonSharedSubtree(root);
      if (ownsAssets) {
        assets.dispose();
      }
    },
  };
}
