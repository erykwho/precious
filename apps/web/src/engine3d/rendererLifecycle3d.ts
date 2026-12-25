import * as THREE from 'three';
import { type Chunk, type ParkedVehicleKind, getVehicleTierDef } from '@precious/core';
import { disposeBuildingSharedCaches } from './buildingBuilder';
import {
  type CharacterAssetLibrary3D,
  createCharacterAssetLibrary3D,
} from './characterAssets';
import {
  type CharacterRig3D,
  type FirstPersonHandsRig,
  disposeCharacterRig3D,
} from './characterBuilder3d';
import { type CachedChunk3D, disposeGroup } from './chunkStreamPool3d';
import { CoastalOcean3D } from './coastalOcean3d';
import { disposeFurnitureSharedGeos } from './furnitureBuilder3d';
import { LightingAtmosphere3D } from './lightingAtmosphere3d';
import {
  DETAIL_RENDER_LAYER,
  type ShadowMapDiagInfo,
  setObjectLayerRecursive,
} from './perfScheduler';
import {
  type GraphicsQualityMode,
  PostProcessing3D,
  resolveGraphicsQualityBloomConfig,
} from './postProcessing3d';
import { type BuiltRoadSystem, buildRoadRibbons3D } from './roadRibbonBuilder3d';
import { wrapShadowMapStats } from './sceneBreakdown3d';
import { SkidMarkRibbonPool } from './skidMarks3d';
import { disposeStreetscapeSharedCaches } from './streetscapeBuilder3d';
import { buildHorizonValley3D } from './terrainBuilder';
import {
  type VehicleAssetLibrary3D,
  createVehicleAssetLibrary3D,
} from './vehicleAssets3d';
import {
  type CarCockpitRig3D,
  type VehicleRig3D,
  createCarCockpitRig3D,
  createVehicleRig3D,
  disposeVehicleRig3D,
} from './vehicleBuilder3d';
import {
  type WorldMaterialLibrary3D,
  createWorldMaterialLibrary3D,
} from './worldMaterials';

export interface MountedWorldScene3D {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  viewmodelScene: THREE.Scene;
  viewmodelCamera: THREE.PerspectiveCamera;
  vmSunLight: THREE.DirectionalLight;
  vmHemiLight: THREE.HemisphereLight;
  vmAmbientLight: THREE.AmbientLight;
  matLib: WorldMaterialLibrary3D;
  charAssets: CharacterAssetLibrary3D;
  vehicleAssets: VehicleAssetLibrary3D;
  lighting: LightingAtmosphere3D;
  postProcessing: PostProcessing3D;
  horizonGroup: THREE.Group;
  roadSystem: BuiltRoadSystem;
  coastalOcean: CoastalOcean3D;
  chunkGroup: THREE.Group;
  playerCarRig: VehicleRig3D;
  carCockpitRig: CarCockpitRig3D;
  skidPool: SkidMarkRibbonPool;
  isMobileViewport: boolean;
}

export function mountWorldScene3D(
  host: HTMLElement,
  graphicsQuality: GraphicsQualityMode,
  shadowDiag: ShadowMapDiagInfo,
): MountedWorldScene3D {
  const isMobile = window.innerWidth <= 768;
  const qCfg = resolveGraphicsQualityBloomConfig(graphicsQuality, isMobile);

  // When routing through EffectComposer/OutputPass (medium/high), OutputPass overwrites the
  // backbuffer from an offscreen samples=0 FBO, so backbuffer MSAA wastes TBDR bandwidth!
  const renderer = new THREE.WebGLRenderer({
    antialias: !qCfg.useComposer,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qCfg.pixelRatioCap));
  renderer.setSize(host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.info.autoReset = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  wrapShadowMapStats(renderer, shadowDiag);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.touchAction = 'none';
  host.innerHTML = '';
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87c2ea);

  const aspect =
    (host.clientWidth || window.innerWidth) / Math.max(1, host.clientHeight || window.innerHeight);
  const camera = new THREE.PerspectiveCamera(34, aspect, 0.12, 1200);
  // Main camera renders base layer (0) + detail layer (1: rain, particles, puddles, interiors, spills)
  camera.layers.enable(DETAIL_RENDER_LAYER);
  scene.add(camera);

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const matLib = createWorldMaterialLibrary3D(maxAniso, isMobile);
  const charAssets = createCharacterAssetLibrary3D();
  const vehicleAssets = createVehicleAssetLibrary3D();
  vehicleAssets.prewarmAll();
  const lighting = new LightingAtmosphere3D(scene, isMobile);
  setObjectLayerRecursive(lighting.wetWeather.group, DETAIL_RENDER_LAYER);
  setObjectLayerRecursive(lighting.particles.group, DETAIL_RENDER_LAYER);
  const horizonGroup = buildHorizonValley3D(matLib);
  scene.add(horizonGroup);
  const roadSystem = buildRoadRibbons3D(matLib);
  scene.add(roadSystem.group);
  const coastalOcean = new CoastalOcean3D(matLib.untexturedVertexColor, matLib.streetLightSpill);
  scene.add(coastalOcean.group);

  // Dedicated viewmodel pass prevents 1P hands/weapons from clipping through closed doors/walls
  const viewmodelScene = new THREE.Scene();
  const viewmodelCamera = new THREE.PerspectiveCamera(72, aspect, 0.05, 8);
  viewmodelScene.add(viewmodelCamera);
  const vmHemiLight = new THREE.HemisphereLight(0xdceeff, 0x4b6043, 0.72);
  const vmAmbientLight = new THREE.AmbientLight(0x1f2d47, 0.32);
  const vmSunLight = new THREE.DirectionalLight(0xfff5e0, 1.45);
  vmSunLight.position.set(1.2, 2.2, 1.5);
  viewmodelScene.add(vmHemiLight, vmAmbientLight, vmSunLight);

  const chunkGroup = new THREE.Group();
  scene.add(chunkGroup);

  const starterTier = getVehicleTierDef('compact_sedan');
  const playerCarRig = createVehicleRig3D(starterTier.id, starterTier.colorHex, vehicleAssets, {
    isPlayer: true,
    plateKey: 'player',
  });
  scene.add(playerCarRig.root);

  const carCockpitRig = createCarCockpitRig3D();
  carCockpitRig.setVehicleTier(starterTier.id, starterTier.colorHex);
  playerCarRig.root.add(carCockpitRig.root);

  const skidPool = new SkidMarkRibbonPool(scene, isMobile);
  const postProcessing = new PostProcessing3D({
    renderer,
    scene,
    camera,
    viewmodelScene,
    viewmodelCamera,
    isMobile,
    width: host.clientWidth || window.innerWidth,
    height: host.clientHeight || window.innerHeight,
    pixelRatio: renderer.getPixelRatio(),
    graphicsQuality,
  });

  return {
    renderer,
    scene,
    camera,
    viewmodelScene,
    viewmodelCamera,
    vmSunLight,
    vmHemiLight,
    vmAmbientLight,
    matLib,
    charAssets,
    vehicleAssets,
    lighting,
    postProcessing,
    horizonGroup,
    roadSystem,
    coastalOcean,
    chunkGroup,
    playerCarRig,
    carCockpitRig,
    skidPool,
    isMobileViewport: isMobile,
  };
}

export function disposeWorldScene3D(params: {
  scene: THREE.Scene | null;
  camera: THREE.PerspectiveCamera | null;
  viewmodelScene: THREE.Scene | null;
  viewmodelCamera: THREE.PerspectiveCamera | null;
  renderer: THREE.WebGLRenderer | null;
  playerRig: CharacterRig3D | null;
  playerFpHands: FirstPersonHandsRig | null;
  npcRigs: Map<string, CharacterRig3D>;
  trafficRigs: Map<string, { kind: ParkedVehicleKind; rig: VehicleRig3D }>;
  playerCarRig: VehicleRig3D | null;
  carCockpitRig: CarCockpitRig3D | null;
  chunkGroup: THREE.Group | null;
  chunkCache: Map<string, CachedChunk3D>;
  loadedChunksByKey: Map<string, Chunk>;
  horizonGroup: THREE.Group | null;
  roadSystem: BuiltRoadSystem | null;
  coastalOcean: CoastalOcean3D | null;
  skidPool: SkidMarkRibbonPool | null;
  postProcessing: PostProcessing3D | null;
  lighting: LightingAtmosphere3D | null;
  matLib: WorldMaterialLibrary3D | null;
  charAssets: CharacterAssetLibrary3D | null;
  vehicleAssets: VehicleAssetLibrary3D | null;
}): void {
  const { scene, camera, viewmodelScene, viewmodelCamera } = params;
  if (params.playerRig) {
    scene?.remove(params.playerRig.root);
    disposeCharacterRig3D(params.playerRig);
  }
  if (params.playerFpHands) {
    viewmodelCamera?.remove(params.playerFpHands.root);
    camera?.remove(params.playerFpHands.root);
    params.playerFpHands.dispose();
  }
  for (const rig of params.npcRigs.values()) {
    scene?.remove(rig.root);
    disposeCharacterRig3D(rig);
  }
  params.npcRigs.clear();
  for (const entry of params.trafficRigs.values()) {
    scene?.remove(entry.rig.root);
    disposeVehicleRig3D(entry.rig);
  }
  params.trafficRigs.clear();
  if (params.playerCarRig) {
    if (params.carCockpitRig) params.playerCarRig.root.remove(params.carCockpitRig.root);
    scene?.remove(params.playerCarRig.root);
    disposeVehicleRig3D(params.playerCarRig);
  }
  params.carCockpitRig?.dispose();
  for (const entry of params.chunkCache.values()) {
    for (const car of entry.parkedCars) {
      entry.group.remove(car.root);
      disposeVehicleRig3D(car);
    }
    params.chunkGroup?.remove(entry.group);
    disposeGroup(entry.group);
  }
  params.chunkCache.clear();
  params.loadedChunksByKey.clear();
  if (params.horizonGroup) {
    scene?.remove(params.horizonGroup);
    disposeGroup(params.horizonGroup);
  }
  if (params.roadSystem) {
    scene?.remove(params.roadSystem.group);
    disposeGroup(params.roadSystem.group);
  }
  if (params.coastalOcean) {
    scene?.remove(params.coastalOcean.group);
    params.coastalOcean.dispose();
  }
  if (params.skidPool) {
    params.skidPool.dispose(scene);
  }
  params.postProcessing?.dispose();
  params.lighting?.dispose(viewmodelScene);
  params.renderer?.dispose();
  disposeBuildingSharedCaches();
  disposeStreetscapeSharedCaches();
  disposeFurnitureSharedGeos();
  params.matLib?.dispose();
  params.charAssets?.dispose();
  params.vehicleAssets?.dispose();
}

export function syncViewmodelLights3D(params: {
  camera: THREE.PerspectiveCamera;
  viewmodelCamera: THREE.PerspectiveCamera;
  lighting: LightingAtmosphere3D;
  vmHemiLight: THREE.HemisphereLight;
  vmAmbientLight: THREE.AmbientLight;
  vmSunLight: THREE.DirectionalLight;
  vmSunDirScratch: THREE.Vector3;
  vmInvCamQuatScratch: THREE.Quaternion;
}): void {
  const {
    camera,
    viewmodelCamera,
    lighting,
    vmHemiLight,
    vmAmbientLight,
    vmSunLight,
    vmSunDirScratch,
    vmInvCamQuatScratch,
  } = params;
  if (Math.abs(viewmodelCamera.fov - camera.fov) > 0.05) {
    viewmodelCamera.fov = camera.fov;
    viewmodelCamera.updateProjectionMatrix();
  }
  vmHemiLight.color.copy(lighting.hemiLight.color);
  vmHemiLight.groundColor.copy(lighting.hemiLight.groundColor);
  vmHemiLight.intensity = lighting.hemiLight.intensity;
  vmAmbientLight.color.copy(lighting.ambientFloor.color);
  vmAmbientLight.intensity = lighting.ambientFloor.intensity + 0.08;
  vmSunLight.color.copy(lighting.sunLight.color);
  vmSunLight.intensity = Math.max(0.35, lighting.sunLight.intensity * 0.85);
  vmSunDirScratch
    .copy(lighting.sunLight.position)
    .sub(lighting.sunLight.target.position)
    .normalize();
  vmInvCamQuatScratch.copy(camera.quaternion).invert();
  vmSunDirScratch.applyQuaternion(vmInvCamQuatScratch);
  vmSunLight.position.set(
    vmSunDirScratch.x * 2 + 0.6,
    Math.max(0.5, vmSunDirScratch.y * 2 + 1.0),
    vmSunDirScratch.z * 2 + 1.2,
  );
}

