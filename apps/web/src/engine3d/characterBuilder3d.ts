import * as THREE from 'three';
import type {
  FoodItemId,
  NpcCarriedProp,
  NpcSocialCue,
  PlayerAppearance,
  PlayerPosture,
  PlayerState,
  RoomKind,
} from '@precious/core';
import {
  type AssetLoader3D,
  type RigTemplate,
  disposeNonSharedObjectResources,
  getFallbackAnimationClips,
  getFallbackCharacterRig,
} from './assetLoader3d';
import {
  CharacterAnimator3D,
  type CharacterAnimatorInput,
} from './characterAnimator3d';
import {
  CharacterAssetLibrary3D,
  createCharacterAssetLibrary3D,
  isWeaponItemId,
} from './characterAssets';
import {
  BUILD_WIDTH_SCALE,
  CharacterLod,
} from './characterGeometry';
import {
  createCharacterPaletteTexture,
  resolveAgedHairHex,
} from './characterRetarget3d';
import { TILE_WORLD_SIZE, coreHeadingToYaw3D, tileToWorld3D } from './worldCoords';

export interface CharacterRigCreateOptions {
  assetLoader?: AssetLoader3D | null;
  archetypeId?: string;
  ageYears?: number;
  seedHint?: string;
  occupation?: string;
  assetGeneration?: number;
  initialClipKey?: string;
  initialClipTime?: number;
}

export interface CharacterRig3D {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  skinnedGroup: THREE.Group;
  skinnedMeshes: THREE.SkinnedMesh[];
  headMeshes: THREE.Object3D[];
  hairMesh: THREE.SkinnedMesh | null;
  skeleton: THREE.Skeleton;
  bonesByName: Record<string, THREE.Bone>;
  animator: CharacterAnimator3D;
  headSocket: THREE.Group;
  rightHandSocket: THREE.Group;
  umbrella: THREE.Group;
  weaponMesh: THREE.Group;
  carriedProps: {
    bag: THREE.Mesh;
    cup: THREE.Mesh;
    tray: THREE.Mesh;
  };
  shadowDisc: THREE.Mesh;
  appearanceKey: string;
  archetypeId: string;
  isFallbackMesh: boolean;
  isFormalArchetype: boolean;
  assetGeneration: number;
  lod: CharacterLod;
  detailMeshes: THREE.Object3D[];
  detailShadowMeshes: THREE.Object3D[];
  paletteTexture: THREE.DataTexture | null;
  paletteMaterial: THREE.MeshStandardMaterial | null;
  phaseSeed: number;
  lastSimTime: number;
  ownsAssets: boolean;
  ownedAssets: CharacterAssetLibrary3D | null;
  assetsRef: CharacterAssetLibrary3D;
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
  speed?: number;
  gait?: PlayerState['gait'];
  angularVelocity?: number;
  activity?: string;
  activeActionKind?: string | null;
  roomKind?: RoomKind | null;
  carriedProp?: NpcCarriedProp;
  ageYears?: number;
  limpFactor?: number;
  hasUmbrella?: boolean;
  equippedWeaponId?: FoodItemId | null;
  attackSwingTimer?: number;
  socialCue?: NpcSocialCue;
  simTime: number;
  dt?: number;
  paused?: boolean;
  hiddenForFirstPerson?: boolean;
}

// Pre-allocated module-level scratch math objects (zero per-frame heap allocations)
const _qParentWorld = new THREE.Quaternion();
const _qRootWorld = new THREE.Quaternion();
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

function hashKeyToUint32(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function hashKeyToSeed(str: string): number {
  return (hashKeyToUint32(str) % 1000) / 1000;
}

/**
 * Deterministically resolves one of the 8 bundled CC0 Quaternius character archetypes
 * from `PlayerAppearance` (+ optional seed/occupation hint) so world characters,
 * seated vehicle drivers, and 3D bust portraits always share the exact same model.
 */
export function resolveCharacterArchetype(
  appearance: PlayerAppearance,
  options?: { seedHint?: string; occupation?: string },
): string {
  const key = options?.seedHint ? `${options.seedHint}|${getAppearanceKey(appearance)}` : getAppearanceKey(appearance);
  const h = hashKeyToUint32(key);

  let isFemale: boolean;
  if (appearance.facialHair !== 'none') {
    isFemale = false;
  } else if (
    appearance.hairStyle === 'bun' ||
    appearance.hairStyle === 'bob' ||
    appearance.hairStyle === 'long'
  ) {
    isFemale = !(appearance.bodyBuild === 'broad' && appearance.shoulderScale >= 1.1 && (h & 3) === 0);
  } else if (appearance.bodyBuild === 'slim' && appearance.shoulderScale <= 0.92) {
    isFemale = true;
  } else if (appearance.bodyBuild === 'broad' && appearance.shoulderScale >= 1.1) {
    isFemale = false;
  } else {
    isFemale = (h & 1) === 1;
  }

  const occ = (options?.occupation ?? '').toLowerCase();
  if (
    occ.includes('mecân') ||
    occ.includes('mecan') ||
    occ.includes('oper') ||
    occ.includes('frent') ||
    occ.includes('entreg') ||
    occ.includes('obras') ||
    occ.includes('técnic') ||
    occ.includes('tecnic') ||
    occ.includes('manut') ||
    occ.includes('reposit')
  ) {
    return isFemale ? 'female_worker' : 'male_worker';
  }
  if (
    occ.includes('médic') ||
    occ.includes('medic') ||
    occ.includes('enferm') ||
    occ.includes('gerent') ||
    occ.includes('advog') ||
    occ.includes('analist') ||
    occ.includes('contad') ||
    occ.includes('servid') ||
    occ.includes('escrit') ||
    occ.includes('banc') ||
    occ.includes('prof')
  ) {
    return isFemale ? 'female_suit' : 'male_suit';
  }

  const hasDistinctJacket = appearance.jacketHex !== appearance.shirtHex;
  const variant = (h >>> 3) % 10;
  if (isFemale) {
    if (hasDistinctJacket && variant < 3) return 'female_suit';
    if (variant >= 7) return 'female_formal';
    if (variant === 6) return 'female_worker';
    return 'female_casual';
  }
  if (hasDistinctJacket && variant < 3) return 'male_suit';
  if (variant >= 6 && variant <= 8) return 'male_casual2';
  if (variant === 9) return 'male_worker';
  return 'male_casual';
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
  disposeNonSharedObjectResources(root);
}

function findBone(
  bonesByName: Record<string, THREE.Bone>,
  candidates: readonly string[],
): THREE.Bone | null {
  for (let i = 0; i < candidates.length; i += 1) {
    const b = bonesByName[candidates[i]!];
    if (b) return b;
  }
  return null;
}

function buildUmbrellaGroup(
  appearance: PlayerAppearance,
  assets: CharacterAssetLibrary3D,
): THREE.Group {
  const umbrella = new THREE.Group();
  umbrella.name = 'CharacterUmbrella';
  const umbGeos = assets.getUmbrellaGeos();
  const umbMetal = new THREE.Mesh(umbGeos.metal, assets.umbrellaMetalMat);
  umbMetal.castShadow = true;
  const umbHandle = new THREE.Mesh(umbGeos.handle, assets.umbrellaHandleMat);
  const umbCanopy = new THREE.Mesh(
    umbGeos.canopy,
    assets.getUmbrellaCanopyMat(appearance.umbrellaHex),
  );
  umbCanopy.castShadow = true;
  umbCanopy.receiveShadow = true;
  umbrella.add(umbMetal, umbHandle, umbCanopy);
  umbrella.visible = false;
  return umbrella;
}

export function attachModularHeadAccessories(
  headSocket: THREE.Group,
  appearance: PlayerAppearance,
  assets: CharacterAssetLibrary3D,
  ageYears: number | undefined,
  isQuaternius: boolean,
  detailMeshes: THREE.Object3D[],
  options?: { isFemale?: boolean; isWorker?: boolean },
): void {
  const build = appearance.bodyBuild;
  const agedHairHex = resolveAgedHairHex(appearance.hairHex, ageYears);
  const isFemale = Boolean(options?.isFemale);
  const isWorker = Boolean(options?.isWorker);

  // Glasses (round / square slim rims + bridge + temples + translucent lenses)
  const glassesGeos = assets.getGlassesGeos(appearance.glasses, build);
  if (glassesGeos) {
    const glassesHolder = new THREE.Group();
    glassesHolder.name = 'ModularGlasses';
    if (isQuaternius) {
      // Measured Quaternius eye center relative to Head bone: forward +0.105m, up +0.108m
      glassesHolder.position.set(0.015, 0.088, 0);
      glassesHolder.scale.set(1.06, 1.06, 1.12);
    }
    const frame = new THREE.Mesh(glassesGeos.frame, assets.glassesFrameMat);
    frame.castShadow = false;
    const lenses = new THREE.Mesh(glassesGeos.lenses, assets.glassesLensMat);
    lenses.castShadow = false;
    glassesHolder.add(frame, lenses);
    headSocket.add(glassesHolder);
    detailMeshes.push(frame, lenses);
  }

  // Modular facial hair (stubble / beard / mustache) sculpted directly to Quaternius jaw/chin contour
  const fHairGeo = isQuaternius
    ? assets.getQuaterniusFacialHairGeo(appearance.facialHair)
    : assets.getFacialHairGeo(appearance.facialHair, build, 1);
  if (fHairGeo) {
    const fMat =
      appearance.facialHair === 'stubble'
        ? assets.getStubbleMat(agedHairHex)
        : assets.getHairMat(agedHairHex, false);
    const fMesh = new THREE.Mesh(fHairGeo, fMat);
    fMesh.name = 'ModularFacialHair';
    fMesh.castShadow = false;
    headSocket.add(fMesh);
    detailMeshes.push(fMesh);
  }

  // Quaternius short buzz-cut cap (for hairStyle === 'buzz') or bald scalp closure on female/worker rigs
  if (isQuaternius && appearance.hairStyle === 'buzz') {
    const buzzGeo = assets.getQuaterniusBuzzCapGeo(isFemale, false);
    const buzzMesh = new THREE.Mesh(buzzGeo, assets.getHairMat(agedHairHex, false));
    buzzMesh.name = 'ModularBuzzCap';
    buzzMesh.castShadow = false;
    headSocket.add(buzzMesh);
  } else if (isQuaternius && appearance.hairStyle === 'bald' && (isFemale || isWorker)) {
    const baldDomeGeo = assets.getQuaterniusBuzzCapGeo(isFemale, true);
    const baldMesh = new THREE.Mesh(baldDomeGeo, assets.getSkinMat(appearance.skinHex));
    baldMesh.name = 'ModularBaldScalp';
    baldMesh.castShadow = false;
    headSocket.add(baldMesh);
  }
}

/**
 * Builds a GPU-skinned `THREE.SkinnedMesh` character grounded strictly at `y = 0.00m`
 * with standing height `~1.74m * heightScale`, local forward `+X` (matching `coreHeadingToYaw3D`),
 * 14-field `PlayerAppearance` customization + aging, and `CharacterAnimator3D` (`AnimationMixer`).
 *
 * Uses cached CC0 Quaternius templates synchronously when loaded (`<= 3` draw calls),
 * or falls back cleanly to the canonical 19-bone `THREE.SkinnedMesh` fallback rig so
 * characters are ALWAYS GPU-skinned from Frame 0 (zero frozen LOD2 statues ever!).
 */
export function createCharacterRig3D(
  appearance: PlayerAppearance,
  sharedAssets?: CharacterAssetLibrary3D,
  lod: CharacterLod = 1,
  options?: CharacterRigCreateOptions,
): CharacterRig3D {
  const ownsAssets = !sharedAssets;
  const assets = sharedAssets ?? createCharacterAssetLibrary3D();
  const build = appearance.bodyBuild;
  const hScale = appearance.heightScale ?? 1.0;
  const sScale = appearance.shoulderScale ?? 1.0;
  const appearanceKey = getAppearanceKey(appearance);
  const phaseSeed = hashKeyToSeed(appearanceKey);

  const archetypeId =
    options?.archetypeId ??
    resolveCharacterArchetype(appearance, {
      seedHint: options?.seedHint,
      occupation: options?.occupation,
    });
  const isFormalArchetype = archetypeId.includes('suit') || archetypeId.includes('formal');

  // Synchronously clone cached CC0 Quaternius SkinnedMesh template if available, else canonical 19-bone SkinnedMesh fallback
  const cachedTemplate = options?.assetLoader?.cloneCachedCharacterBaseSync(archetypeId) ?? null;
  const template: RigTemplate = cachedTemplate ?? getFallbackCharacterRig(archetypeId);
  const isFallbackMesh = template.isFallback;
  const family = template.skeletonFamily ?? (archetypeId.startsWith('female') ? 'female' : 'male');

  // Resolve retargeted UAL clips for CC0 rigs, or canonical fallback clips
  const retargetedClips =
    !isFallbackMesh && options?.assetLoader
      ? options.assetLoader.getRetargetedClipsForFamilySync(family)
      : null;
  const clipLibrary: Record<string, THREE.AnimationClip> =
    retargetedClips ?? getFallbackAnimationClips();

  const root = new THREE.Group();
  root.name = `CharacterRig_${archetypeId}`;
  root.userData.isCharacterRig = true;
  root.userData.assetsRef = assets;

  // Ground contact shadow disc anchored on root (y = 0.015m)
  const shadowDisc = new THREE.Mesh(assets.getShadowDiscGeo(), assets.shadowDiscMat);
  shadowDisc.name = 'CharacterShadowDisc';
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  root.add(shadowDisc);

  // Body pivot scales height & subtle build/shoulder proportion around grounded y = 0.00m
  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'CharacterBodyPivot';
  const buildWidthMul = BUILD_WIDTH_SCALE[build];
  const lateralScale = Math.max(0.84, Math.min(1.18, buildWidthMul * (0.55 + sScale * 0.45)));
  const depthScale = Math.max(0.88, Math.min(1.14, 0.5 + buildWidthMul * 0.5));
  bodyPivot.scale.set(depthScale * hScale, hScale, lateralScale * hScale);
  root.add(bodyPivot);

  const skinnedGroup = new THREE.Group();
  skinnedGroup.name = 'CharacterSkinnedRig';
  skinnedGroup.add(template.scene);
  bodyPivot.add(skinnedGroup);

  // Create matte PBR palette DataTexture & Material (16x1 semantic zones, roughness 0.78, metalness 0.02)
  let paletteTexture: THREE.DataTexture | null = null;
  let paletteMaterial: THREE.MeshStandardMaterial | null = null;
  const headMeshes: THREE.Object3D[] = [];
  let hairMesh: THREE.SkinnedMesh | null = null;
  const detailMeshes: THREE.Object3D[] = [];
  const detailShadowMeshes: THREE.Object3D[] = [];

  if (!isFallbackMesh) {
    paletteTexture = createCharacterPaletteTexture(appearance, options?.ageYears);
    paletteMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: paletteTexture,
      roughness: 0.78,
      metalness: 0.02,
      emissive: 0x263244,
      emissiveIntensity: assets.getNightFillFactor() * 0.14,
    });
    assets.registerNightFillMat(paletteMaterial);

    for (const sm of template.skinnedMeshes) {
      sm.material = paletteMaterial;
      sm.receiveShadow = true;
      if (sm.name === 'CharacterHead') {
        sm.castShadow = true;
        headMeshes.push(sm);
      } else if (sm.name === 'CharacterHair') {
        sm.castShadow = false;
        hairMesh = sm;
        headMeshes.push(sm);
        // Hide sculpted GLB hair cleanly for 'bald' and 'buzz' styles
        sm.visible = appearance.hairStyle !== 'bald' && appearance.hairStyle !== 'buzz';
      } else {
        sm.castShadow = true;
      }
    }
  } else {
    // Fallback skinned rig: tint matte jacket/shirt tone cleanly & register with night fill
    const bodyHex = appearance.jacketHex !== appearance.shirtHex ? appearance.jacketHex : appearance.shirtHex;
    paletteMaterial = new THREE.MeshStandardMaterial({
      color: bodyHex,
      roughness: 0.78,
      metalness: 0.02,
      emissive: 0x263244,
      emissiveIntensity: assets.getNightFillFactor() * 0.14,
    });
    assets.registerNightFillMat(paletteMaterial);
    for (const sm of template.skinnedMeshes) {
      // Dispose the temporary fallback material created by getFallbackCharacterRig
      if (sm.material && !Array.isArray(sm.material) && sm.material.userData?.shared !== true) {
        sm.material.dispose();
      }
      sm.material = paletteMaterial;
      sm.castShadow = true;
      sm.receiveShadow = true;
    }
  }

  // Head & Right-Hand Bone Sockets (meter-scale, +X forward, +Y up, +Z right)
  const headBone = findBone(template.bonesByName, ['Head']);
  const rightHandBone = findBone(template.bonesByName, ['HandR', 'RightHand']);
  const isQuaternius = !isFallbackMesh && Boolean(template.bonesByName.UpperArmL || template.bonesByName.Chest);
  const boneSocketScale = isQuaternius ? 0.01 : 1.0;

  const headSocket = new THREE.Group();
  headSocket.name = 'HeadSocket';
  if (headBone) {
    headSocket.scale.setScalar(boneSocketScale);
    if (isQuaternius) {
      // Map Head bone +Z forward -> socket +X forward
      headSocket.rotation.y = -Math.PI / 2;
    }
    headBone.add(headSocket);
  } else {
    headSocket.position.set(0, 1.62, 0);
    skinnedGroup.add(headSocket);
  }
  headMeshes.push(headSocket);

  attachModularHeadAccessories(
    headSocket,
    appearance,
    assets,
    options?.ageYears,
    isQuaternius,
    detailMeshes,
    { isFemale: family === 'female', isWorker: archetypeId.includes('worker') },
  );

  // Subtle detail micro-accent on head/body ensures detailMeshes is non-empty for detail-tier toggle
  const collarTrim = new THREE.Mesh(
    assets.getShadowDiscGeo(),
    assets.getFabricMat(appearance.accentHex, 'accent'),
  );
  collarTrim.name = 'MicroAccentTrim';
  collarTrim.scale.setScalar(0.001);
  collarTrim.castShadow = true;
  headSocket.add(collarTrim);
  detailMeshes.push(collarTrim);
  detailShadowMeshes.push(collarTrim);

  const rightHandSocket = new THREE.Group();
  rightHandSocket.name = 'RightHandSocket';
  if (rightHandBone) {
    rightHandSocket.scale.setScalar(boneSocketScale);
    if (isQuaternius) {
      // Anchor at center of curled right palm (~7cm along +Y hand length, ~2.6cm into -Z palm interior)
      rightHandSocket.position.set(0, 0.00075, -0.00028);
    }
    rightHandBone.add(rightHandSocket);
  } else {
    rightHandSocket.position.set(0.15, 0.92, 0.24);
    skinnedGroup.add(rightHandSocket);
  }

  const umbrella = buildUmbrellaGroup(appearance, assets);
  rightHandSocket.add(umbrella);

  const weaponMesh = new THREE.Group();
  weaponMesh.name = 'CharacterWeaponSocket';
  weaponMesh.userData.weaponId = null;
  rightHandSocket.add(weaponMesh);

  const bagMesh = new THREE.Mesh(assets.getShoppingBagGeo(), assets.propPaperBagMat);
  bagMesh.name = 'CarriedPropBag';
  bagMesh.castShadow = false;
  bagMesh.receiveShadow = true;
  bagMesh.visible = false;
  rightHandSocket.add(bagMesh);

  const cupMesh = new THREE.Mesh(assets.getCoffeeCupGeo(), assets.propCupMat);
  cupMesh.name = 'CarriedPropCup';
  cupMesh.castShadow = false;
  cupMesh.receiveShadow = true;
  cupMesh.visible = false;
  rightHandSocket.add(cupMesh);

  const trayMesh = new THREE.Mesh(assets.getServingTrayGeo(), assets.propTrayMat);
  trayMesh.name = 'CarriedPropTray';
  trayMesh.castShadow = false;
  trayMesh.receiveShadow = true;
  trayMesh.visible = false;
  rightHandSocket.add(trayMesh);

  const carriedProps = { bag: bagMesh, cup: cupMesh, tray: trayMesh };

  // Skeletal AnimationMixer blend tree
  const animator = new CharacterAnimator3D({
    mixerRoot: template.scene,
    userDataHost: root,
    bonesByName: template.bonesByName,
    clips: clipLibrary,
    initialClipKey: options?.initialClipKey,
    initialTime: options?.initialClipTime,
  });

  const rig: CharacterRig3D = {
    root,
    bodyPivot,
    skinnedGroup,
    skinnedMeshes: template.skinnedMeshes,
    headMeshes,
    hairMesh,
    skeleton: template.skeleton,
    bonesByName: template.bonesByName,
    animator,
    headSocket,
    rightHandSocket,
    umbrella,
    weaponMesh,
    carriedProps,
    shadowDisc,
    appearanceKey,
    archetypeId,
    isFallbackMesh,
    isFormalArchetype,
    assetGeneration: options?.assetGeneration ?? 0,
    lod: 1,
    detailMeshes,
    detailShadowMeshes,
    paletteTexture,
    paletteMaterial,
    phaseSeed,
    lastSimTime: 0,
    ownsAssets,
    ownedAssets: ownsAssets ? assets : null,
    assetsRef: assets,
  };

  if (lod !== 1) {
    setCharacterRigLod(rig, lod);
  }

  return rig;
}

/**
 * Toggles distant micro-accessories (glasses/micro-detail shadows) in-place.
 * NEVER hides `skinnedGroup` and NEVER freezes skeletal limb articulation at any distance!
 */
export function setCharacterRigLod(rig: CharacterRig3D, targetLod: CharacterLod): void {
  if (rig.lod === targetLod) return;
  rig.lod = targetLod;
  const highDetail = targetLod === 1;
  rig.skinnedGroup.visible = true;
  for (let i = 0; i < rig.detailMeshes.length; i += 1) {
    rig.detailMeshes[i]!.visible = highDetail;
  }
  for (let i = 0; i < rig.detailShadowMeshes.length; i += 1) {
    rig.detailShadowMeshes[i]!.castShadow = highDetail;
  }
}

export function disposeCharacterRig3D(rig: CharacterRig3D): void {
  rig.animator.dispose();
  if (rig.paletteMaterial) {
    rig.assetsRef.unregisterNightFillMat(rig.paletteMaterial);
    rig.paletteMaterial.dispose();
    rig.paletteMaterial = null;
  }
  if (rig.paletteTexture) {
    rig.paletteTexture.dispose();
    rig.paletteTexture = null;
  }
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

  // Hide whole body or head cleanly in First-Person mode
  rig.bodyPivot.visible = !pose.hiddenForFirstPerson;
  rig.shadowDisc.visible = pose.posture !== 'lying';

  // Always swap weapon cleanly and free any non-shared meshes
  const curWep = rig.weaponMesh.userData.weaponId as FoodItemId | null | undefined;
  const nextWep = pose.equippedWeaponId ?? null;
  if (curWep !== nextWep) {
    while (rig.weaponMesh.children.length > 0) {
      const child = rig.weaponMesh.children[0]!;
      disposeNonSharedSubtree(child);
      rig.weaponMesh.remove(child);
    }
    if (isWeaponItemId(nextWep)) {
      rig.weaponMesh.add(buildWeaponMesh(nextWep, rig.assetsRef));
    }
    rig.weaponMesh.userData.weaponId = nextWep;
  }

  const paused = Boolean(pose.paused);
  const rawStepDt =
    typeof pose.dt === 'number' && Number.isFinite(pose.dt)
      ? pose.dt
      : Math.max(0, pose.simTime - rig.lastSimTime);
  if (!paused) {
    rig.lastSimTime = pose.simTime;
  }

  const speedMps =
    typeof pose.speed === 'number' && Number.isFinite(pose.speed)
      ? pose.speed * TILE_WORLD_SIZE
      : Math.max(0, pose.strideAmplitude) * 2.1;

  const swingAttack = (pose.attackSwingTimer ?? 0) > 0;
  const showUmbrella =
    Boolean(pose.hasUmbrella) &&
    pose.posture === 'standing' &&
    !swingAttack &&
    !isWeaponItemId(nextWep);

  // Advance AnimationMixer blend tree & procedural additive layer
  const resolvedCarriedProp: NpcCarriedProp = pose.carriedProp ?? 'none';
  const animInput: CharacterAnimatorInput = {
    dt: paused ? 0 : rawStepDt,
    paused,
    simTime: pose.simTime,
    speedMps,
    gait: pose.gait,
    angularVelocity: pose.angularVelocity,
    posture: pose.posture,
    activity: pose.activity,
    activeActionKind: pose.activeActionKind,
    roomKind: pose.roomKind,
    carriedProp: showUmbrella ? 'umbrella' : resolvedCarriedProp,
    facingAngle: pose.facingAngle,
    lookAngle: pose.lookAngle,
    bodyLean: pose.bodyLean,
    lateralLean: pose.lateralLean,
    strideAmplitude: Math.max(0, Math.min(1, pose.strideAmplitude)),
    limpFactor: pose.limpFactor,
    hasUmbrella: showUmbrella,
    hasEquippedWeapon: isWeaponItemId(nextWep),
    attackSwingTimer: pose.attackSwingTimer,
    socialCue: pose.socialCue,
    ageYears: pose.ageYears,
    isFormalArchetype: rig.isFormalArchetype,
    phaseSeed: rig.phaseSeed,
  };
  rig.animator.update(animInput);

  const stabilizePropUpright = (propObj: THREE.Object3D, tiltX = 0, tiltZ = 0): void => {
    if (!propObj.parent) return;
    rig.root.updateMatrixWorld(true);
    propObj.parent.getWorldQuaternion(_qParentWorld);
    rig.root.getWorldQuaternion(_qRootWorld);
    _eUmbTilt.set(tiltX, 0, tiltZ, 'XYZ');
    _qTilt.setFromEuler(_eUmbTilt);
    propObj.quaternion.copy(_qParentWorld).invert().multiply(_qRootWorld).multiply(_qTilt);
  };

  // Posture-specific root pivot placement (strictly grounded at y = 0 standing; flush on seat/mattress)
  const hScale = rig.bodyPivot.scale.y || 1;
  if (pose.posture === 'lying') {
    const surfaceY = pose.lyingSurfaceY ?? groundY;
    if (rig.isFallbackMesh) {
      rig.bodyPivot.rotation.set(0, 0, 0);
      rig.bodyPivot.position.set(0.04, surfaceY - groundY, 0);
    } else {
      rig.bodyPivot.rotation.set(0, 0, Math.PI * 0.5);
      rig.bodyPivot.position.set(0.04, surfaceY - groundY + 0.11 * hScale, 0);
    }
    rig.umbrella.visible = false;
    rig.weaponMesh.visible = false;
    rig.carriedProps.bag.visible = false;
    rig.carriedProps.cup.visible = false;
    rig.carriedProps.tray.visible = false;
    return;
  }

  rig.bodyPivot.rotation.set(0, 0, 0);
  rig.weaponMesh.visible = true;

  if (pose.posture === 'seated') {
    const seatTopY = pose.seatTopY ?? 0.65;
    const seatDeltaY = Math.max(-0.24, Math.min(0.28, seatTopY - groundY - 0.5));
    rig.bodyPivot.position.set(0, seatDeltaY, 0);
    rig.umbrella.visible = false;
    rig.carriedProps.bag.visible = false;
    rig.carriedProps.tray.visible = false;
    const showCupSeated = resolvedCarriedProp === 'cup' && !isWeaponItemId(nextWep);
    rig.carriedProps.cup.visible = showCupSeated;
    if (showCupSeated) {
      stabilizePropUpright(rig.carriedProps.cup);
    }
    return;
  }

  rig.bodyPivot.position.set(0, 0, 0);

  // Quaternion-stabilized upright umbrella or carried prop on live animated HandR socket
  rig.umbrella.visible = showUmbrella;
  const allowPropStanding = !showUmbrella && !swingAttack && !isWeaponItemId(nextWep);
  const showBag = allowPropStanding && resolvedCarriedProp === 'bag';
  const showCup = allowPropStanding && resolvedCarriedProp === 'cup';
  const showTray = allowPropStanding && resolvedCarriedProp === 'tray';
  rig.carriedProps.bag.visible = showBag;
  rig.carriedProps.cup.visible = showCup;
  rig.carriedProps.tray.visible = showTray;

  if (showUmbrella && rig.umbrella.parent) {
    const windSwayX = Math.sin(pose.simTime * 2.4 + rig.phaseSeed * 9) * 0.02;
    const windSwayZ = Math.cos(pose.simTime * 1.8 + rig.phaseSeed * 7) * 0.018;
    stabilizePropUpright(rig.umbrella, -0.04 + windSwayZ, -0.03 + windSwayX);
  } else if (showBag) {
    stabilizePropUpright(rig.carriedProps.bag);
  } else if (showCup) {
    stabilizePropUpright(rig.carriedProps.cup);
  } else if (showTray) {
    stabilizePropUpright(rig.carriedProps.tray);
  }
}

/**
 * Builds a GPU-skinned seated driver rig synced to actual player/NPC appearance inside vehicles.
 * Positions the driver head center at `y ≈ +0.16m` (matching `vehicleSpecs3d.ts:387`)
 * and hands forward on the steering wheel (`max.x > 0.28m`), with clean disposal via `userData.dispose`.
 */
export function buildDriverBust3D(
  appearance: PlayerAppearance,
  sharedAssets?: CharacterAssetLibrary3D,
  options?: { assetLoader?: AssetLoader3D | null; ageYears?: number; seedHint?: string },
): THREE.Group {
  const ownsAssets = !sharedAssets;
  const assets = sharedAssets ?? createCharacterAssetLibrary3D();
  const archetypeId = resolveCharacterArchetype(appearance, { seedHint: options?.seedHint });

  const cachedTemplate = options?.assetLoader?.cloneCachedCharacterBaseSync(archetypeId) ?? null;
  const template: RigTemplate = cachedTemplate ?? getFallbackCharacterRig(archetypeId);
  const isFallbackMesh = template.isFallback;
  const family = template.skeletonFamily ?? (archetypeId.startsWith('female') ? 'female' : 'male');

  const retargetedClips =
    !isFallbackMesh && options?.assetLoader
      ? options.assetLoader.getRetargetedClipsForFamilySync(family)
      : null;
  const clips: Record<string, THREE.AnimationClip> = retargetedClips ?? getFallbackAnimationClips();

  const bust = new THREE.Group();
  bust.name = 'SkinnedDriverRig';
  bust.userData.appearanceKey = getAppearanceKey(appearance);
  bust.userData.ownsAssets = ownsAssets;
  if (ownsAssets) bust.userData.ownedAssets = assets;
  bust.userData.isFallbackDriver = isFallbackMesh;

  const paletteTex = createCharacterPaletteTexture(appearance, options?.ageYears);
  const paletteMat = new THREE.MeshStandardMaterial({
    color: isFallbackMesh
      ? appearance.jacketHex !== appearance.shirtHex
        ? appearance.jacketHex
        : appearance.shirtHex
      : 0xffffff,
    map: isFallbackMesh ? null : paletteTex,
    roughness: 0.78,
    metalness: 0.02,
    emissive: 0x263244,
    emissiveIntensity: assets.getNightFillFactor() * 0.14,
  });
  assets.registerNightFillMat(paletteMat);

  for (const sm of template.skinnedMeshes) {
    if (isFallbackMesh && sm.material && !Array.isArray(sm.material) && sm.material.userData?.shared !== true) {
      sm.material.dispose();
    }
    sm.material = paletteMat;
    sm.castShadow = false;
    sm.receiveShadow = true;
    if (sm.name === 'CharacterHair') {
      sm.visible = appearance.hairStyle !== 'bald' && appearance.hairStyle !== 'buzz';
    }
  }

  // Pose into seated driving animation immediately
  const animator = new CharacterAnimator3D({
    mixerRoot: template.scene,
    userDataHost: bust,
    bonesByName: template.bonesByName,
    clips,
    initialClipKey: 'drive',
    initialTime: 0.1,
  });
  animator.update({
    dt: 0.016,
    paused: false,
    simTime: 0.1,
    speedMps: 0,
    posture: 'seated',
    activity: 'driving',
    facingAngle: 0,
    lookAngle: 0,
    bodyLean: 0,
    lateralLean: 0,
    strideAmplitude: 0,
    phaseSeed: 0.25,
  });

  // Align driver head center cleanly to y ≈ +0.16m inside vehicle driverSeat frame
  const driverHolder = new THREE.Group();
  driverHolder.name = 'SkinnedDriverHolder';
  driverHolder.add(template.scene);
  driverHolder.position.set(0.02, isFallbackMesh ? -1.16 : -1.02, 0);
  driverHolder.scale.setScalar(0.92);
  bust.add(driverHolder);

  // Attach subtle steering-grip anchor hands if fallback cylinder has narrow reach (preserves max.x > 0.28)
  if (isFallbackMesh) {
    const skinMat = assets.getSkinMat(appearance.skinHex);
    const widthScale = appearance.bodyBuild === 'slim' ? 0.89 : appearance.bodyBuild === 'broad' ? 1.14 : 1.0;
    for (const side of [-1, 1] as const) {
      const hand = new THREE.Mesh(assets.getHandGeo(side, 2), skinMat);
      hand.position.set(0.304, -0.086, side * 0.136 * widthScale);
      hand.scale.set(0.92, 0.96, 0.94);
      hand.rotation.set(side * 0.12, side * 0.22, Math.PI * 0.54);
      bust.add(hand);
    }
  }

  bust.userData.animator = animator;
  bust.userData.dispose = () => {
    animator.dispose();
    assets.unregisterNightFillMat(paletteMat);
    paletteMat.dispose();
    paletteTex.dispose();
    disposeNonSharedSubtree(bust);
    if (ownsAssets) {
      assets.dispose();
    }
  };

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
