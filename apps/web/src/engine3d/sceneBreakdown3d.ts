import * as THREE from 'three';
import type { BuiltBuilding3D } from './buildingBuilder';
import type { CharacterAssetLibrary3D } from './characterAssets';
import type { CoastalOcean3D } from './coastalOcean3d';
import type { CarCockpitRig3D } from './cockpitRig3d';
import { getSharedFurnitureMaterials } from './furnitureBuilder3d';
import type { LightingAtmosphere3D } from './lightingAtmosphere3d';
import type { SceneBreakdownEntry, ShadowMapDiagInfo } from './perfScheduler';
import type { PostProcessing3D } from './postProcessing3d';
import type { RearMirrorPassState } from './rearMirrorPass3d';
import {
  getSharedFountainJetMaterial,
  type BuiltChunkStreetscape,
} from './streetscapeBuilder3d';
import type { VehicleAssetLibrary3D } from './vehicleAssets3d';
import type { VehicleRig3D } from './vehicleBuilder3d';
import type { WorldMaterialLibrary3D } from './worldMaterials';

/**
 * Wraps `renderer.shadowMap.render` once to record exact synchronous shadow pass
 * call/triangle deltas AND early-exit diagnostics (`invocations`, `lightsLen`,
 * `scopeNeedsUpdate`, `scopeAutoUpdate`).
 */
export function wrapShadowMapStats(
  renderer: THREE.WebGLRenderer,
  diag: ShadowMapDiagInfo,
): void {
  if (typeof renderer.shadowMap?.render !== 'function') return;
  const rawShadowRender = renderer.shadowMap.render.bind(renderer.shadowMap);
  renderer.shadowMap.render = (...args: Parameters<typeof rawShadowRender>) => {
    const lightsLen = Array.isArray(args[0]) ? args[0].length : -1;
    const scopeNeedsUpdate = Boolean(renderer.shadowMap.needsUpdate);
    const scopeAutoUpdate = Boolean(renderer.shadowMap.autoUpdate);
    const prevBestCalls = diag.callsDelta;
    const hadActivePass = diag.invocations > 0 && diag.lightsLen > 0 && diag.scopeNeedsUpdate;
    diag.invocations += 1;
    const c0 = renderer.info.render.calls;
    const t0 = renderer.info.render.triangles;
    rawShadowRender(...args);
    const callDelta = Math.max(0, renderer.info.render.calls - c0);
    const triDelta = Math.max(0, renderer.info.render.triangles - t0);
    diag.callsDelta += callDelta;
    diag.trisDelta += triDelta;
    // Retain the first active shadow pass (lightsLen > 0 && scopeNeedsUpdate) or the highest callDelta
    // invocation so empty fullscreen passes (e.g. OutputPass #15 with lightsLen=0) never mask real stats.
    const isActivePass = lightsLen > 0 && scopeNeedsUpdate;
    if (
      diag.invocations === 1 ||
      callDelta > prevBestCalls ||
      (isActivePass && !hadActivePass) ||
      (lightsLen > 0 && diag.lightsLen <= 0)
    ) {
      diag.lightsLen = lightsLen;
      diag.scopeNeedsUpdate = scopeNeedsUpdate;
      diag.scopeAutoUpdate = scopeAutoUpdate;
    }
  };
}

export interface ComputeSceneBreakdownParams {
  scene: THREE.Scene | null;
  viewmodelScene?: THREE.Scene | null;
  carCockpitRoot?: THREE.Object3D | null;
  playerCarRoot?: THREE.Object3D | null;
  horizonGroup?: THREE.Object3D | null;
  roadGroup?: THREE.Object3D | null;
  oceanGroup?: THREE.Object3D | null;
  wetWeatherGroup?: THREE.Object3D | null;
  particlesGroup?: THREE.Object3D | null;
  skidMesh?: THREE.Object3D | null;
}

/**
 * Walks visible scene nodes and groups draw calls, triangles, instanced meshes,
 * and unique material counts across top-level semantic categories (no giant opaque `world_other` bucket).
 */
export function computeSceneBreakdown(
  params: ComputeSceneBreakdownParams,
): SceneBreakdownEntry[] {
  const {
    scene,
    viewmodelScene,
    carCockpitRoot,
    playerCarRoot,
    horizonGroup,
    roadGroup,
    oceanGroup,
    wetWeatherGroup,
    particlesGroup,
    skidMesh,
  } = params;
  if (!scene) return [];

  const buckets = new Map<
    string,
    { calls: number; tris: number; instMeshes: number; mats: Set<THREE.Material> }
  >();

  const bump = (category: string, mesh: THREE.Mesh) => {
    const geo = mesh.geometry;
    const triPerInst = geo.index
      ? geo.index.count / 3
      : (geo.getAttribute('position')?.count ?? 0) / 3;
    const count = mesh instanceof THREE.InstancedMesh ? mesh.count : 1;
    let entry = buckets.get(category);
    if (!entry) {
      entry = { calls: 0, tris: 0, instMeshes: 0, mats: new Set() };
      buckets.set(category, entry);
    }
    entry.calls += 1;
    entry.tris += Math.round(triPerInst * count);
    if (mesh instanceof THREE.InstancedMesh) entry.instMeshes += 1;
    if (Array.isArray(mesh.material)) {
      for (const m of mesh.material) entry.mats.add(m);
    } else if (mesh.material) {
      entry.mats.add(mesh.material);
    }
  };

  const resolveOverrideCategory = (node: THREE.Object3D, inheritedCat?: string): string | undefined => {
    if (node === carCockpitRoot) return 'cockpit';
    if (node === playerCarRoot) return 'player_car';
    if (node === horizonGroup) return 'horizon';
    if (node === roadGroup) return 'roads';
    if (node === oceanGroup) return 'ocean';
    if (node === wetWeatherGroup || node === particlesGroup || node === skidMesh) {
      return 'particles_weather_skid';
    }
    if (node.name === 'ChunkStaticBuildings') return 'building_static';
    if (node.name === 'BuildingInterior') return 'building_interior';
    if (node.name === 'BuildingCeiling') return 'building_ceiling';
    if (node.name === 'BuildingDynamic') return 'building_dynamic';
    if (node.name === 'ChunkTerrain') return 'terrain';
    if (node.name === 'ChunkTrees') return 'trees';
    if (node.name === 'ChunkStreetscape') return 'streetscape';
    if (node.name === 'VehicleLOD0' || node.name === 'VehicleLOD1') {
      if (inheritedCat === 'player_car') return inheritedCat;
      return node.parent?.userData?.modelId ? 'parked_or_traffic_car' : inheritedCat;
    }
    if (
      node.name === 'CharacterSkinnedRig' ||
      node.name === 'CharacterLOD1' ||
      node.userData?.isCharacterRig === true ||
      (node as THREE.SkinnedMesh).isSkinnedMesh
    ) {
      return 'npcs';
    }
    if (node.userData?.propKind) return 'streetscape';
    return inheritedCat;
  };

  const walk = (node: THREE.Object3D, inheritedCat?: string) => {
    if (!node.visible) return;
    const cat = resolveOverrideCategory(node, inheritedCat);
    if (node instanceof THREE.Mesh) {
      bump(cat ?? 'world_other', node);
    }
    for (let i = 0; i < node.children.length; i += 1) {
      walk(node.children[i]!, cat);
    }
  };

  walk(scene);
  if (viewmodelScene) {
    walk(viewmodelScene, 'viewmodel_hands');
  }

  return Array.from(buckets.entries())
    .map(([category, v]) => ({
      category,
      calls: v.calls,
      tris: v.tris,
      instMeshes: v.instMeshes,
      uniqueMats: v.mats.size,
    }))
    .sort((a, b) => b.calls - a.calls)
    .slice(0, 15);
}

export interface PrewarmSceneShadersParams {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  postProcessing: PostProcessing3D | null;
  lighting: LightingAtmosphere3D | null;
  matLib: WorldMaterialLibrary3D | null;
  vehicleAssets: VehicleAssetLibrary3D | null;
  charAssets: CharacterAssetLibrary3D | null;
  playerCarRig: VehicleRig3D | null;
  carCockpitRig: CarCockpitRig3D | null;
  allStreetscapes: ReadonlyArray<BuiltChunkStreetscape>;
  allBuildings: ReadonlyArray<BuiltBuilding3D>;
  coastalOcean?: CoastalOcean3D | null;
  graphicsQuality: 'low' | 'medium' | 'high';
  ensureMirrorTarget: () => boolean;
  mirrorState: RearMirrorPassState;
}

/**
 * Target-matched dual-regime shader prewarm compiling TRUE `0/0` (Day clear)
 * and `N/2` (Night/Storm/LitInterior/Headlights) regimes into BOTH the real
 * EffectComposer target and the live rear-view mirror target.
 * Covers all world, facade, window glass, signage, vehicle clearcoat/LOD1,
 * character LOD1/LOD2, cockpit rain/crack overlays, and wet-weather archetypes.
 */
export function prewarmSceneShaders(params: PrewarmSceneShadersParams): void {
  const {
    renderer,
    scene,
    camera,
    postProcessing,
    lighting,
    matLib,
    vehicleAssets,
    charAssets,
    playerCarRig,
    carCockpitRig,
    allStreetscapes,
    allBuildings,
    coastalOcean,
    graphicsQuality,
    ensureMirrorTarget,
    mirrorState,
  } = params;
  if (typeof renderer.compile !== 'function') return;

  const savedVis: Array<{ obj: THREE.Object3D; vis: boolean }> = [];
  const savedSet = new Set<THREE.Object3D>();
  const revealTemp = (obj: THREE.Object3D | null | undefined) => {
    if (!obj || obj.visible || savedSet.has(obj)) return;
    savedSet.add(obj);
    savedVis.push({ obj, vis: obj.visible });
    obj.visible = true;
  };
  const revealSubtree = (root: THREE.Object3D | null | undefined) => {
    if (!root) return;
    root.traverse((child) => {
      // Never toggle hidden pooled lights (e.g. coastalOcean pierLights) on during prewarm,
      // otherwise Regime A compiles as 2/0 and Regime B as 7/2 instead of exact 0/0 and 5/2!
      if ((child as THREE.Light).isLight) return;
      if (!child.visible) revealTemp(child);
    });
  };

  const prewarmGroup = new THREE.Group();
  const dummyTriGeo = new THREE.BufferGeometry();
  dummyTriGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, -100, 0, 0.01, -100, 0, 0, -99.99, 0], 3),
  );
  dummyTriGeo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  dummyTriGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  dummyTriGeo.setAttribute('uv1', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  dummyTriGeo.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));

  const dummySkinnedGeo = new THREE.BufferGeometry();
  dummySkinnedGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, -100, 0, 0.01, -100, 0, 0, -99.99, 0], 3),
  );
  dummySkinnedGeo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  dummySkinnedGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  dummySkinnedGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4));
  dummySkinnedGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const dummyBone = new THREE.Bone();
  dummyBone.name = 'PrewarmRootBone';
  prewarmGroup.add(dummyBone);
  prewarmGroup.updateMatrixWorld(true);
  const dummySkeleton = new THREE.Skeleton([dummyBone]);

  const addedMats = new Set<string>();
  const addPrewarmMat = (
    mat: THREE.Material | null | undefined,
    opts?: { instanced?: boolean; receiveShadow?: boolean; instanceColor?: boolean; skinned?: boolean },
  ) => {
    if (!mat) return;
    const instanced = opts?.instanced ?? false;
    const skinned = !instanced && (opts?.skinned ?? false);
    const receiveShadow = opts?.receiveShadow ?? false;
    const instanceColor = instanced && (opts?.instanceColor ?? false);
    const key = `${mat.uuid}:${instanced ? 1 : 0}:${skinned ? 1 : 0}:${receiveShadow ? 1 : 0}:${instanceColor ? 1 : 0}`;
    if (addedMats.has(key)) return;
    addedMats.add(key);
    if (instanced) {
      const im = new THREE.InstancedMesh(dummyTriGeo, mat, 1);
      im.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, -200, 0));
      if (instanceColor) {
        im.setColorAt(0, new THREE.Color(0xffffff));
      }
      im.receiveShadow = receiveShadow;
      im.frustumCulled = false;
      prewarmGroup.add(im);
    } else if (skinned) {
      const sm = new THREE.SkinnedMesh(dummySkinnedGeo, mat);
      sm.receiveShadow = receiveShadow;
      sm.frustumCulled = false;
      sm.bind(dummySkeleton);
      prewarmGroup.add(sm);
    } else {
      const m = new THREE.Mesh(dummyTriGeo, mat);
      m.receiveShadow = receiveShadow;
      m.frustumCulled = false;
      prewarmGroup.add(m);
    }
  };

  const prevRT = renderer.getRenderTarget();
  let restoreDayNight: (() => void) | null = null;
  let tempStreetSignMat: THREE.MeshStandardMaterial | null = null;
  let tempSkinnedUntexturedMat: THREE.MeshStandardMaterial | null = null;
  try {
    if (matLib) {
      addPrewarmMat(matLib.untexturedVertexColor, { receiveShadow: true });
      addPrewarmMat(matLib.grass, { receiveShadow: true });
      addPrewarmMat(matLib.grassVerge, { receiveShadow: true });
      addPrewarmMat(matLib.park, { receiveShadow: true });
      addPrewarmMat(matLib.forest, { receiveShadow: true });
      addPrewarmMat(matLib.gravel, { receiveShadow: true });
      addPrewarmMat(matLib.gravelShoulder, { receiveShadow: true });
      addPrewarmMat(matLib.road, { receiveShadow: true });
      addPrewarmMat(matLib.roadRibbon, { receiveShadow: true });
      addPrewarmMat(matLib.bridge, { receiveShadow: true });
      addPrewarmMat(matLib.bridgeDeck, { receiveShadow: true });
      addPrewarmMat(matLib.sidewalk, { receiveShadow: true });
      addPrewarmMat(matLib.curb, { receiveShadow: true });
      addPrewarmMat(matLib.water, { receiveShadow: true });
      addPrewarmMat(matLib.waterFoam, { receiveShadow: true });
      addPrewarmMat(matLib.roadLineYellow, { instanced: true, receiveShadow: true });
      addPrewarmMat(matLib.roadLineWhite, { instanced: true, receiveShadow: true });
      addPrewarmMat(matLib.floorWood, { receiveShadow: true });
      addPrewarmMat(matLib.floorParquet, { receiveShadow: true });
      addPrewarmMat(matLib.floorTile, { receiveShadow: true });
      addPrewarmMat(matLib.floorCheckered, { receiveShadow: true });
      addPrewarmMat(matLib.floorCarpet, { receiveShadow: true });
      addPrewarmMat(matLib.floorConcrete, { receiveShadow: true });
      addPrewarmMat(matLib.foliageOpaque, { instanced: true, receiveShadow: true, instanceColor: true });
      addPrewarmMat(matLib.foliageBlossom, { instanced: true, receiveShadow: true, instanceColor: true });
      addPrewarmMat(matLib.barkOak, { instanced: true, receiveShadow: true });
      addPrewarmMat(matLib.barkBirch, { instanced: true, receiveShadow: true });
      addPrewarmMat(matLib.streetLightBulb);
      addPrewarmMat(matLib.streetLightSpill, { instanced: true });
      addPrewarmMat(matLib.busStopGlass);
      addPrewarmMat(matLib.glassArchitectural);
      addPrewarmMat(matLib.brushedMetal, { receiveShadow: true });
      addPrewarmMat(matLib.ironDark, { receiveShadow: true });
      addPrewarmMat(matLib.darkTrim, { receiveShadow: true });
      addPrewarmMat(matLib.whiteTrim, { receiveShadow: true });
      addPrewarmMat(matLib.stoneTrim, { receiveShadow: true });
      addPrewarmMat(matLib.woodTrim, { receiveShadow: true });
      addPrewarmMat(matLib.cedarTimber, { receiveShadow: true });
      addPrewarmMat(matLib.terracottaPot, { receiveShadow: true });
      addPrewarmMat(matLib.roofFlat, { receiveShadow: true });
      addPrewarmMat(matLib.concreteDark, { receiveShadow: true });
      addPrewarmMat(matLib.alpineStoneBase, { receiveShadow: true });
      addPrewarmMat(matLib.brickBase, { receiveShadow: true });
      addPrewarmMat(matLib.drywall, { receiveShadow: true });
      addPrewarmMat(matLib.getFacadeMaterial('stucco', 0xe6dccb), { receiveShadow: true });
      addPrewarmMat(matLib.getFacadeMaterial('brick', 0xb66e56), { receiveShadow: true });
      addPrewarmMat(matLib.getFacadeMaterial('clapboard', 0xc9d3dc), { receiveShadow: true });
      addPrewarmMat(matLib.getFacadeMaterial('coastal_slate', 0x64748b), { receiveShadow: true });
      addPrewarmMat(matLib.getFacadeMaterial('alpine_stone', 0x9ca3af), { receiveShadow: true });
      addPrewarmMat(matLib.getRoofMaterial('terracotta', 0xb55d42), { receiveShadow: true });
      addPrewarmMat(matLib.getRoofMaterial('shingle', 0x4b5563), { receiveShadow: true });
      addPrewarmMat(matLib.getRoofMaterial('cedar', 0x6b4f3a), { receiveShadow: true });
      addPrewarmMat(matLib.getWindowGlassMaterial(false, true, 0));
      addPrewarmMat(matLib.getWindowGlassMaterial(false, false, 0));
      addPrewarmMat(matLib.getWindowGlassMaterial(true, true, 1));
      addPrewarmMat(matLib.getColorMaterial(0xffffff, 0.72, 0.04), { receiveShadow: true });
      addPrewarmMat(matLib.getTrafficSignMaterial(true), { instanced: true });
      addPrewarmMat(matLib.getTrafficSignMaterial(false), { instanced: true });
      addPrewarmMat(matLib.getTrafficSignMaterial(true));
      const tlEw = matLib.getTrafficLightMaterials('ew');
      addPrewarmMat(tlEw.redMat);
      addPrewarmMat(tlEw.yellowMat);
      addPrewarmMat(tlEw.greenMat);
      // Covers street_sign, lighthouse towerMat, awningMat, welcome_sign & notice_board (all map-only receiveShadow: true)
      tempStreetSignMat = new THREE.MeshStandardMaterial({
        map: matLib.getStreetSignTexture('Rua'),
        roughness: 0.36,
        metalness: 0.15,
      });
      addPrewarmMat(tempStreetSignMat, { receiveShadow: true });
      addPrewarmMat(matLib.getBusStopSignMaterial());
      addPrewarmMat(matLib.getAtmScreenMaterial());
      addPrewarmMat(matLib.getVendingFrontMaterial());
      addPrewarmMat(matLib.getFuelPumpScreenMaterial());
      addPrewarmMat(getSharedFountainJetMaterial(), { receiveShadow: false });
      const sharedFurnMats = getSharedFurnitureMaterials(matLib);
      addPrewarmMat(sharedFurnMats.pastryGlass, { receiveShadow: false });
      // Covers POS screens and damaged headlights (map + emissive without emissiveMap)
      addPrewarmMat(sharedFurnMats.posScreen, { receiveShadow: false });
    }

    if (vehicleAssets) {
      addPrewarmMat(vehicleAssets.glassMat);
      addPrewarmMat(vehicleAssets.lod1GlassMat);
      addPrewarmMat(vehicleAssets.chromeMat);
      addPrewarmMat(vehicleAssets.trimMat, { receiveShadow: true });
      addPrewarmMat(vehicleAssets.interiorMat);
      addPrewarmMat(vehicleAssets.lod1DarkMat, { receiveShadow: true });
      addPrewarmMat(vehicleAssets.lod1LightsMat);
      addPrewarmMat(vehicleAssets.tireMat);
      addPrewarmMat(vehicleAssets.brakeDiscMat);
      addPrewarmMat(vehicleAssets.turnSignalMat);
      addPrewarmMat(vehicleAssets.cargoMat, { receiveShadow: true });
      addPrewarmMat(vehicleAssets.cargoTrimMat);
      addPrewarmMat(vehicleAssets.cargoShutterMat, { receiveShadow: true });
      addPrewarmMat(vehicleAssets.reflectorMat);
      addPrewarmMat(vehicleAssets.taxiSignBoxMat);
      addPrewarmMat(vehicleAssets.taxiSignFaceMat);
      addPrewarmMat(vehicleAssets.taxiCheckerMat);
      addPrewarmMat(vehicleAssets.headlightBeamMat);
      addPrewarmMat(vehicleAssets.headlightPoolMat);
      addPrewarmMat(vehicleAssets.getSharedBodyPaintMat(0x2563eb, 'sedan'), { receiveShadow: true });
      addPrewarmMat(vehicleAssets.getSharedBodyPaintMat(0xe2e8f0, 'van'), { receiveShadow: true });
      addPrewarmMat(vehicleAssets.getSharedBodyPaintMat(0xb91c1c, 'coupe'), { receiveShadow: true });
      addPrewarmMat(vehicleAssets.getSharedBumperMat(0x2563eb, true), { receiveShadow: true });
      addPrewarmMat(vehicleAssets.getSharedBumperMat(0x22262d, false), { receiveShadow: true });
      addPrewarmMat(vehicleAssets.sharedHeadlightOffMat);
      addPrewarmMat(vehicleAssets.sharedTaillightOffMat);
      addPrewarmMat(vehicleAssets.sharedTurnSignalOffMat);
      addPrewarmMat(vehicleAssets.sharedScuffHiddenMat);
      addPrewarmMat(vehicleAssets.sharedCrackHiddenMat);
      addPrewarmMat(vehicleAssets.getPlateMat(0));
      addPrewarmMat(vehicleAssets.getRimMat(0xb8c2cf));
      addPrewarmMat(vehicleAssets.getCaliperMat(0x64748b));
    }

    if (charAssets) {
      // Prewarm USE_SKINNING shader variants (textured CC0 palette + untextured fallback) in both Day/Night & Mirror
      addPrewarmMat(charAssets.skinnedCharacterMat, { skinned: true, receiveShadow: true });
      tempSkinnedUntexturedMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x263244,
        emissiveIntensity: 0,
        roughness: 0.78,
        metalness: 0.02,
      });
      addPrewarmMat(tempSkinnedUntexturedMat, { skinned: true, receiveShadow: true });
      addPrewarmMat(charAssets.eyeMat);
      addPrewarmMat(charAssets.beltLeatherMat);
      addPrewarmMat(charAssets.buckleMetalMat);
      addPrewarmMat(charAssets.shoeSoleMat);
      addPrewarmMat(charAssets.umbrellaMetalMat);
      addPrewarmMat(charAssets.umbrellaHandleMat);
      addPrewarmMat(charAssets.glassesFrameMat);
      addPrewarmMat(charAssets.glassesLensMat);
      addPrewarmMat(charAssets.watchCaseMat);
      addPrewarmMat(charAssets.watchDialMat);
      addPrewarmMat(charAssets.watchStrapMat);
      addPrewarmMat(charAssets.shadowDiscMat);
      addPrewarmMat(charAssets.getSkinMat(0xcf9670));
      addPrewarmMat(charAssets.getHairMat(0x2c221b, false));
      addPrewarmMat(charAssets.getHairMat(0x2c221b, true), { receiveShadow: false });
      addPrewarmMat(charAssets.getStubbleMat(0x2c221b));
      addPrewarmMat(charAssets.getBrowMat(0x2c221b));
      addPrewarmMat(charAssets.getLipMat(0xcf9670));
      addPrewarmMat(charAssets.getFabricMat(0x334155, 'shirt'));
      addPrewarmMat(charAssets.getFabricMat(0x1e3a5f, 'jacket'));
      addPrewarmMat(charAssets.getPantsMat(0x1f2937));
      addPrewarmMat(charAssets.getShoeMat(0x27272a));
      addPrewarmMat(charAssets.getUmbrellaCanopyMat(0x1d4ed8));
    }

    scene.add(prewarmGroup);

    if (playerCarRig) {
      revealTemp(playerCarRig.scuffLeftMesh);
      revealTemp(playerCarRig.scuffRightMesh);
      revealTemp(playerCarRig.scuffFrontMesh);
      revealTemp(playerCarRig.scuffRearMesh);
      revealTemp(playerCarRig.scuffHoodMesh);
      revealTemp(playerCarRig.scuffRoofMesh);
      revealTemp(playerCarRig.crackMesh);
      revealTemp(playerCarRig.headlightBeamGroup);
    }
    if (carCockpitRig) {
      // Traverse entire cockpit subtree so hidden rainPlane & crackPlane compile in both regimes
      revealSubtree(carCockpitRig.root);
    }
    if (lighting) {
      revealSubtree(lighting.wetWeather.group);
      revealSubtree(lighting.particles.group);
    }
    for (const s of allStreetscapes) {
      for (const m of s.streetLightSpillMeshes) revealTemp(m);
    }
    for (const b of allBuildings) {
      for (const m of b.sconceSpillMeshes) revealTemp(m);
      revealTemp(b.interiorLightSpillMesh);
      revealTemp(b.interiorGroup);
      revealTemp(b.ceilingGroup);
    }
    if (coastalOcean) {
      // Reveal ocean, sand, pier planks, emissive pier sign, lighthouse beam & moored boats
      // so Porto Sol Night compiles zero mid-travel shaders (fixes 135 -> 162 jump).
      revealSubtree(coastalOcean.group);
    }

    const composerTarget = postProcessing?.getComposerTarget() ?? null;
    renderer.setRenderTarget(composerTarget);

    // Compile Regime A: Daytime clear (TRUE 0 Point / 0 Spot — cockpit has zero PointLights)
    restoreDayNight = lighting?.setPrewarmLightingRegime(false) ?? null;
    renderer.compile(scene, camera);
    restoreDayNight?.();
    restoreDayNight = null;

    // Compile Regime B: Night/Rain/Storm/LitInterior/Headlights (TRUE 5/2 desktop or 3/2 mobile)
    restoreDayNight = lighting?.setPrewarmLightingRegime(true) ?? null;
    renderer.compile(scene, camera);
    restoreDayNight?.();
    restoreDayNight = null;

    // Prewarm rear-view mirror target in BOTH lighting regimes
    if (graphicsQuality !== 'low' && ensureMirrorTarget() && mirrorState.rt && mirrorState.cam) {
      renderer.setRenderTarget(mirrorState.rt);
      restoreDayNight = lighting?.setPrewarmLightingRegime(false) ?? null;
      renderer.compile(scene, mirrorState.cam);
      restoreDayNight?.();
      restoreDayNight = null;

      restoreDayNight = lighting?.setPrewarmLightingRegime(true) ?? null;
      renderer.compile(scene, mirrorState.cam);
      restoreDayNight?.();
      restoreDayNight = null;
    }
  } catch {
    // Ignore headless/stub renderer compile failures
  } finally {
    restoreDayNight?.();
    renderer.setRenderTarget(prevRT);
    prewarmGroup.traverse((child) => {
      if ((child as THREE.InstancedMesh).isInstancedMesh) {
        (child as THREE.InstancedMesh).dispose();
      }
    });
    scene.remove(prewarmGroup);
    dummySkeleton.dispose();
    dummySkinnedGeo.dispose();
    dummyTriGeo.dispose();
    tempStreetSignMat?.dispose();
    tempSkinnedUntexturedMat?.dispose();
    for (let i = savedVis.length - 1; i >= 0; i -= 1) {
      const entry = savedVis[i]!;
      entry.obj.visible = entry.vis;
    }
  }
}
