import * as THREE from 'three';
import {
  CHUNK_SIZE,
  Chunk,
  CollisionFeedbackEvent,
  GameSnapshot,
  ParkedVehicleKind,
  PlayerAppearance,
  PlayerPosture,
  TileKind,
  VehicleTierId,
  chunkKey,
  deriveNpcCharacterAppearance,
  getCityAtTile,
  getVehicleTierDef,
} from '@precious/core';
import { type AudioSceneContext } from '../audio/types';
import {
  BuiltBuilding3D,
  InteriorLightAnchor,
  disposeBuildingSharedCaches,
  isUnderExteriorCanopy,
  updateBuildingsState,
} from './buildingBuilder';
import {
  CameraController,
  cameraForwardRightToTileVector,
  resolveModeVerticalFov,
} from './cameraController';
import {
  CharacterAssetLibrary3D,
  createCharacterAssetLibrary3D,
} from './characterAssets';
import {
  CharacterRig3D,
  FirstPersonHandsRig,
  createCharacterRig3D,
  createFirstPersonHandsRig,
  disposeCharacterRig3D,
  getAppearanceKey,
  setCharacterRigLod,
  updateCharacterRig3D,
} from './characterBuilder3d';
import {
  type TwoFingerGestureSnapshot,
  computeTwoFingerGestureDelta,
  snapshotTwoFingerGesture,
} from './gestureMath';
import { CoastalOcean3D } from './coastalOcean3d';
import { ImpactBurstOptions, LightingAtmosphere3D } from './lightingAtmosphere3d';
import {
  MENU_SHOWCASE_CENTER_TX,
  MENU_SHOWCASE_CENTER_TY,
  MENU_SHOWCASE_HOUR,
  MENU_SHOWCASE_MINUTE,
  MENU_SHOWCASE_WEATHER,
  MENU_SHOWCASE_WEATHER_INTENSITY,
  computeMenuShowcasePose,
} from './menuShowcase';
import {
  GraphicsQualityMode,
  PostProcessing3D,
  resolveGraphicsQualityBloomConfig,
} from './postProcessing3d';
import { BuiltRoadSystem, buildRoadRibbons3D } from './roadRibbonBuilder3d';
import {
  BuiltChunkStreetscape,
  disposeStreetscapeSharedCaches,
  syncBrokenProps3D,
  updateStreetscapeAtmosphere,
} from './streetscapeBuilder3d';
import { disposeFurnitureSharedGeos } from './furnitureBuilder3d';
import {
  CachedChunk3D,
  disposeGroup,
  getGroundElevationFromChunks,
  getTileKindAtFromChunks,
  getVehicleGroundYFromChunks,
  syncChunkStreamPool,
} from './chunkStreamPool3d';
import {
  DETAIL_RENDER_LAYER,
  MaxFrameDebugInfo,
  PARKED_CAR_SHADOW_DIST_SQ,
  PerfDebugInfo,
  PerfPhaseTimingMs,
  PerfRingBuffer,
  RIG_CULL_DIST_SQ,
  RollingRateCounter,
  SceneBreakdownEntry,
  numericHashStep,
  resolveVehicleLod,
  setObjectLayerRecursive,
  shouldCullCoastalOcean,
  shouldEmitCameraChange,
  shouldSkipPausedRender,
  shouldUpdateShadowMap,
} from './perfScheduler';
import {
  RearMirrorPassState,
  createRearMirrorPassState,
  disposeRearMirrorTarget,
  ensureRearMirrorTarget,
  executeRearMirrorPass,
} from './rearMirrorPass3d';
import { buildHorizonValley3D } from './terrainBuilder';
import { CameraMode, CameraPreferences, ThreeWorldRendererCallbacks } from './types';

export { disposeGroup };
import {
  SkidMarkRibbonPool,
  getSkidRibbonGroundY,
  getSkidSurfaceFromTile,
} from './skidMarks3d';
import {
  VEHICLE_SPECS,
  VehicleAssetLibrary3D,
  cityIdToPlatePrefix,
  createVehicleAssetLibrary3D,
} from './vehicleAssets3d';
import {
  CarCockpitRig3D,
  VehicleRig3D,
  createCarCockpitRig3D,
  createVehicleRig3D,
  disposeVehicleRig3D,
  setVehicleDriverAppearance,
  setVehicleRigLod,
  setVehicleShadowCasting,
  updateVehicleRig3D,
} from './vehicleBuilder3d';
import { shouldRenderRearMirrorPass } from './cockpitRig3d';
import { TILE_WORLD_SIZE, tileToWorld3D, world3DToTile } from './worldCoords';
import { WorldMaterialLibrary3D, createWorldMaterialLibrary3D } from './worldMaterials';

const MAX_SEEN_COLLISION_IDS = 128;
const MAX_APPEARANCE_CACHE_SIZE = 256;
const NPC_LOD1_ENTER_M = 16.0;
const NPC_LOD2_ENTER_M = 22.0;

// CachedChunk3D, disposeSingleMaterial, disposeGroup, and cardinalToHeading live in chunkStreamPool3d.ts.

export class ThreeWorldRenderer {
  private readonly callbacks: ThreeWorldRendererCallbacks;
  private readonly cameraController: CameraController;

  private host: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private viewmodelScene: THREE.Scene | null = null;
  private viewmodelCamera: THREE.PerspectiveCamera | null = null;
  private vmSunLight: THREE.DirectionalLight | null = null;
  private vmHemiLight: THREE.HemisphereLight | null = null;
  private vmAmbientLight: THREE.AmbientLight | null = null;
  private vmSunDir = new THREE.Vector3();
  private vmInvCamQuat = new THREE.Quaternion();
  private audioCamForwardTmp = new THREE.Vector3();

  private matLib: WorldMaterialLibrary3D | null = null;
  private charAssets: CharacterAssetLibrary3D | null = null;
  private vehicleAssets: VehicleAssetLibrary3D | null = null;
  private lighting: LightingAtmosphere3D | null = null;
  private postProcessing: PostProcessing3D | null = null;
  private horizonGroup: THREE.Group | null = null;
  private roadSystem: BuiltRoadSystem | null = null;
  private coastalOcean: CoastalOcean3D | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private chunkGroup: THREE.Group | null = null;
  private chunkCache = new Map<string, CachedChunk3D>();
  private loadedChunksByKey = new Map<string, Chunk>();

  private playerRig: CharacterRig3D | null = null;
  private playerFpHands: FirstPersonHandsRig | null = null;
  private playerCarRig: VehicleRig3D | null = null;
  private carCockpitRig: CarCockpitRig3D | null = null;
  private currentVehicleTierId: VehicleTierId = 'compact_sedan';
  private readonly mirrorState: RearMirrorPassState = createRearMirrorPassState();
  private mirrorFrameCounter = 0;
  private mirrorDirty = true;
  private mirrorWasFpCar = false;

  private skidPool: SkidMarkRibbonPool | null = null;
  private prevPlayerCarPose = { x: 0, y: 0, heading: 0, active: false };
  private seenCollisionIds = new Set<number>();
  private seenCollisionIdQueue: number[] = [];
  private lastSnapshotSeed = '';

  private npcRigs = new Map<string, CharacterRig3D>();
  private trafficRigs = new Map<string, { kind: ParkedVehicleKind; rig: VehicleRig3D }>();
  private readonly npcAppearanceCache = new Map<
    string,
    {
      age: number;
      skinHex: number;
      hairHex: number;
      shirtHex: number;
      pantsHex: number;
      accentHex: number;
      app: PlayerAppearance;
      key: string;
    }
  >();

  private lastSnapshot: GameSnapshot | null = null;
  private lastCarHealth: number | null = null;
  private simTime = 0;
  private smokeTimer = 0;
  private trafficSmokeTimer = 0;
  private tireSmokeTimer = 0;
  private mapNavMode = false;
  private menuShowcaseMode = false;
  private menuShowcaseElapsed = 0;
  private lastEmittedMode: CameraMode = 'isometric';
  private lastEmittedInCar = false;
  private lastCamUiEmit = 0;

  // Input tracking
  private activePointers = new Map<number, { x: number; y: number }>();
  private pointerDownPos: { x: number; y: number } | null = null;
  private pointerMoved = false;
  private pointerButton = 0;
  private lastTwoFinger: TwoFingerGestureSnapshot | null = null;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.06);

  private openDoorsSet = new Set<string>();
  private lockedDoorsSet = new Set<string>();
  private litRoomsSet = new Set<string>();
  private openWindowsSet = new Set<string>();
  private closedCurtainsSet = new Set<string>();

  private isMobileViewport = false;
  private graphicsQuality: GraphicsQualityMode;
  private mounted = false;
  private contextLost = false;
  private chunkFrameTick = 0;
  private lastActiveChunkKeysSig = '';

  // Epoch 9 demand-driven shadow scheduling, frustum culling, and zero-alloc telemetry
  private readonly frustum = new THREE.Frustum();
  private readonly frustumProjScreen = new THREE.Matrix4();
  private readonly rigSphereScratch = new THREE.Sphere(new THREE.Vector3(), 2.5);
  private readonly frameMsRing = new PerfRingBuffer(120);
  private readonly shadowRate = new RollingRateCounter(96, 1000);
  private readonly mirrorRate = new RollingRateCounter(64, 1000);
  private lastFrameTimestampMs = -1;
  private lastShadowTimeMs = -Infinity;
  private shadowForceDirty = true;
  private lastSunShadowKey = '';
  private lastCutawayKey = '';
  private lastShadowPlayerX = NaN;
  private lastShadowPlayerY = NaN;
  private lastShadowCarX = NaN;
  private lastShadowCarY = NaN;
  private lastShadowCarH = NaN;
  private lastShadowNpcHash = 0;
  private lastShadowTrafficHash = 0;
  private framesSinceLastShadow = 0;
  private lastMirrorKey = '';
  private lastEmittedCamYaw = NaN;
  private lastEmittedCamPitch = NaN;
  private lastVisualStateSig = '';
  private lastCamSig = '';
  private resizeDirty = true;
  private warmupDone = false;
  private frameShadowCalls = 0;
  private frameShadowTris = 0;
  private lastMainCalls = 0;
  private lastMirrorCalls = 0;
  private lastShadowCalls = 0;
  private lastMainTris = 0;
  private lastMirrorTris = 0;
  private lastShadowTris = 0;
  private lastShadowUpdated = false;
  private lastMirrorUpdated = false;
  private prevFrameTexCount = 0;
  private prevFrameGeomCount = 0;
  private prevFrameRecorded = false;
  private maxFrameInfo: MaxFrameDebugInfo | null = null;
  private lastRenderPassesPerFrame = 0;
  private lastVisibleChunks = 0;
  private lastCulledRigs = 0;
  private lastOceanCulled = false;
  private currentTargetFps = 60;
  private readonly phaseTimings: PerfPhaseTimingMs = {
    simStepMs: 0,
    chunksQueryMs: 0,
    syncChunksMs: 0,
    updateMs: 0,
    mirrorMs: 0,
    mainRenderMs: 0,
  };

  // Reusable per-frame scratch buffers to avoid young-gen GC churn
  private readonly raycastNdcScratch = new THREE.Vector2();
  private readonly raycastOutScratch = new THREE.Vector3();
  private readonly neededChunkKeysScratch = new Set<string>();
  private readonly cachedChunkKeysScratch = new Set<string>();
  private readonly lruEntriesScratch: Array<{ key: string; lastUsedFrame: number }> = [];
  private readonly activeNpcIdsScratch = new Set<string>();
  private readonly activeTrafficIdsScratch = new Set<string>();
  private readonly streetLightCandidatesScratch: Array<{
    x: number;
    y: number;
    z: number;
    dSq: number;
  }> = [];
  private readonly interiorLightCandidatesScratch: Array<{
    anchor: InteriorLightAnchor;
    dSq: number;
  }> = [];
  private readonly allBuildingsScratch: BuiltBuilding3D[] = [];
  private readonly allStreetscapesScratch: BuiltChunkStreetscape[] = [];
  private readonly activeInteriorLightsScratch: Array<{
    x: number;
    y: number;
    z: number;
    distance: number;
    intensity: number;
  }> = [];

  constructor(
    callbacks: ThreeWorldRendererCallbacks,
    initialPrefs?: Partial<CameraPreferences>,
    initialGraphicsQuality: GraphicsQualityMode = 'high',
  ) {
    this.callbacks = callbacks;
    this.cameraController = new CameraController(initialPrefs);
    this.graphicsQuality = initialGraphicsQuality;
  }

  public async mount(host: HTMLElement): Promise<void> {
    this.host = host;
    const isMobile = window.innerWidth <= 768;
    this.isMobileViewport = isMobile;
    const qCfg = resolveGraphicsQualityBloomConfig(this.graphicsQuality, isMobile);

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
    // Wrap shadowMap.render once for exact synchronous shadow pass call/tri attribution
    if (typeof renderer.shadowMap?.render === 'function') {
      const rawShadowRender = renderer.shadowMap.render.bind(renderer.shadowMap);
      renderer.shadowMap.render = (...args: Parameters<typeof rawShadowRender>) => {
        const c0 = renderer.info.render.calls;
        const t0 = renderer.info.render.triangles;
        rawShadowRender(...args);
        this.frameShadowCalls += Math.max(0, renderer.info.render.calls - c0);
        this.frameShadowTris += Math.max(0, renderer.info.render.triangles - t0);
      };
    }
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87c2ea);

    const aspect = (host.clientWidth || window.innerWidth) / Math.max(1, host.clientHeight || window.innerHeight);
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
    const horizon = buildHorizonValley3D(matLib);
    scene.add(horizon);
    const roadSystem = buildRoadRibbons3D(matLib);
    scene.add(roadSystem.group);
    const coastalOcean = new CoastalOcean3D();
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

    // Continuous single-draw-call surface-aware tire skid-mark ribbon pool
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
      graphicsQuality: this.graphicsQuality,
    });

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.viewmodelScene = viewmodelScene;
    this.viewmodelCamera = viewmodelCamera;
    this.vmSunLight = vmSunLight;
    this.vmHemiLight = vmHemiLight;
    this.vmAmbientLight = vmAmbientLight;
    this.matLib = matLib;
    this.charAssets = charAssets;
    this.vehicleAssets = vehicleAssets;
    this.lighting = lighting;
    this.postProcessing = postProcessing;
    this.horizonGroup = horizon;
    this.roadSystem = roadSystem;
    this.coastalOcean = coastalOcean;
    this.chunkGroup = chunkGroup;
    this.playerCarRig = playerCarRig;
    this.carCockpitRig = carCockpitRig;
    this.skidPool = skidPool;

    this.bindEvents(renderer.domElement);

    this.resizeObserver = new ResizeObserver(() => {
      if (!this.host || !this.renderer || !this.camera) return;
      const w = Math.max(1, this.host.clientWidth);
      const h = Math.max(1, this.host.clientHeight);
      this.isMobileViewport = window.innerWidth <= 768;
      const nextCfg = resolveGraphicsQualityBloomConfig(this.graphicsQuality, this.isMobileViewport);
      const nextAspect = w / h;
      const inCar = this.lastSnapshot?.car.inCar ?? false;
      const effMode = this.cameraController.getEffectiveMode(inCar);
      const speedRatio = Math.min(1, Math.max(0, Math.abs(this.lastSnapshot?.car.speed ?? 0) / 11.4));
      const nextFov = resolveModeVerticalFov(effMode, inCar, nextAspect, speedRatio);
      this.camera.aspect = nextAspect;
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
      if (this.viewmodelCamera) {
        this.viewmodelCamera.aspect = nextAspect;
        this.viewmodelCamera.fov = nextFov;
        this.viewmodelCamera.updateProjectionMatrix();
      }
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, nextCfg.pixelRatioCap));
      this.renderer.setSize(w, h);
      this.postProcessing?.setSize(w, h, this.renderer.getPixelRatio());
      this.resizeDirty = true;
    });
    this.resizeObserver.observe(host);

    this.resizeDirty = true;
    this.warmupDone = false;
    this.mounted = true;
  }

  private bindEvents(el: HTMLCanvasElement): void {
    el.addEventListener('pointerdown', this.handlePointerDown);
    el.addEventListener('pointermove', this.handlePointerMove);
    el.addEventListener('pointerup', this.handlePointerUp);
    el.addEventListener('pointercancel', this.handlePointerUp);
    el.addEventListener('wheel', this.handleWheel, { passive: false });
    el.addEventListener('contextmenu', this.handleContextMenu);
    el.addEventListener('webglcontextlost', this.handleContextLost, false);
    el.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  private unbindEvents(el: HTMLCanvasElement): void {
    el.removeEventListener('pointerdown', this.handlePointerDown);
    el.removeEventListener('pointermove', this.handlePointerMove);
    el.removeEventListener('pointerup', this.handlePointerUp);
    el.removeEventListener('pointercancel', this.handlePointerUp);
    el.removeEventListener('wheel', this.handleWheel);
    el.removeEventListener('contextmenu', this.handleContextMenu);
    el.removeEventListener('webglcontextlost', this.handleContextLost, false);
    el.removeEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  public isContextLost(): boolean {
    return this.contextLost;
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.activePointers.clear();
    this.lastTwoFinger = null;
    this.pointerDownPos = null;
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.lighting?.invalidatePmremCache(this.viewmodelScene);
    this.disposeMirrorTarget();
    if (this.renderer) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.shadowForceDirty = true;
    this.resizeDirty = true;
    this.warmupDone = false;
    this.lastSunShadowKey = '';
    this.lastCutawayKey = '';
    this.lastMirrorKey = '';
    this.lastVisualStateSig = '';
    this.lastActiveChunkKeysSig = '';
    for (const c of this.chunkCache.values()) {
      c.group.visible = c.inActiveWindow;
    }
    this.callbacks.onContextRestored?.();
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (!this.renderer || this.menuShowcaseMode) return;
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.pointerButton = e.button;
    if (this.activePointers.size === 1) {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.pointerMoved = false;
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.lastTwoFinger = snapshotTwoFingerGesture(pts[0]!, pts[1]!);
    }
    try {
      this.renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.menuShowcaseMode) return;
    const prev = this.activePointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const inCar = this.lastSnapshot?.car.inCar ?? false;
    const mode = this.cameraController.getEffectiveMode(inCar);

    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const next = snapshotTwoFingerGesture(pts[0]!, pts[1]!);
      if (this.lastTwoFinger) {
        const delta = computeTwoFingerGestureDelta(this.lastTwoFinger, next);
        if (mode === 'isometric' && delta.zoomFactor !== 1) {
          this.cameraController.zoomByFactor(delta.zoomFactor);
        }
        if (delta.deltaYaw !== 0 || delta.deltaPitch !== 0) {
          this.cameraController.rotateBy(delta.deltaYaw, delta.deltaPitch, inCar);
        }
      }
      this.lastTwoFinger = next;
      this.pointerMoved = true;
      return;
    }

    if (this.pointerDownPos) {
      const movedDist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (movedDist > 9) {
        this.pointerMoved = true;
      }
    }

    if (!this.pointerMoved) return;

    if (mode === 'isometric') {
      if (this.pointerButton === 2 || this.pointerButton === 1 || e.altKey) {
        this.cameraController.rotateBy(dx * 0.006, dy * 0.005, inCar);
      } else if (this.mapNavMode) {
        this.cameraController.panIsoByScreenPixels(dx, dy);
      } else if (this.callbacks.onSteerToTile) {
        const hit = this.raycastGroundTile(e.clientX, e.clientY);
        if (hit) this.callbacks.onSteerToTile(hit.tx, hit.ty);
      }
    } else {
      // In 3rd Person & 1st Person (foot or cockpit): smooth drag-to-look
      this.cameraController.rotateBy(dx * 0.0055, dy * 0.0045, inCar);
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.menuShowcaseMode) {
      this.activePointers.delete(e.pointerId);
      this.lastTwoFinger = null;
      this.pointerDownPos = null;
      return;
    }
    const wasTap = this.activePointers.size === 1 && !this.pointerMoved && this.pointerButton === 0;
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.lastTwoFinger = snapshotTwoFingerGesture(pts[0]!, pts[1]!);
    } else if (this.activePointers.size < 2) {
      this.lastTwoFinger = null;
    }
    if (this.activePointers.size === 0) {
      this.pointerDownPos = null;
    }
    if (wasTap && this.lastSnapshot) {
      this.handleCanvasTap(e.clientX, e.clientY);
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.menuShowcaseMode) return;
    const inCar = this.lastSnapshot?.car.inCar ?? false;
    if (this.cameraController.getEffectiveMode(inCar) === 'isometric') {
      e.preventDefault();
      this.cameraController.zoomByFactor(e.deltaY > 0 ? 1.09 : 0.92);
    }
  };

  private raycastGroundTile(clientX: number, clientY: number): { tx: number; ty: number } | null {
    if (!this.camera || !this.renderer) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    this.raycastNdcScratch.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.raycastNdcScratch, this.camera);
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, this.raycastOutScratch)) {
      return null;
    }
    return world3DToTile(this.raycastOutScratch.x, this.raycastOutScratch.z);
  }

  private handleCanvasTap(clientX: number, clientY: number): void {
    const snap = this.lastSnapshot;
    if (!snap) return;
    const inCar = snap.car.inCar;
    const mode = this.cameraController.getEffectiveMode(inCar);

    if (mode !== 'isometric') {
      // Short tap in 1P/3P interacts with nearby target if available
      if (this.callbacks.onInteractTarget) {
        this.callbacks.onInteractTarget();
      }
      return;
    }

    const tile = this.raycastGroundTile(clientX, clientY);
    if (!tile) return;

    // Check NPC proximity tap
    for (const npc of snap.npcs) {
      if (Math.hypot(tile.tx - npc.x, tile.ty - npc.y) < 0.85) {
        this.callbacks.onTapNpc(npc.id);
        return;
      }
    }

    // Check player car tap
    if (!inCar && Math.hypot(tile.tx - snap.car.x, tile.ty - snap.car.y) < 1.35) {
      this.callbacks.onTapCar();
      return;
    }

    this.callbacks.onTapTile(tile.tx, tile.ty);
  }

  public getCameraMode(): CameraMode {
    return this.cameraController.getEffectiveMode(this.lastSnapshot?.car.inCar ?? false);
  }

  /**
   * Read-only scene snapshot consumed by the procedural Web Audio engine
   * (lightning-synced thunder, road wetness, cabin occlusion mode, and Doppler stereo pan).
   */
  public getAudioSceneContext(): AudioSceneContext {
    let cameraForward: { x: number; y: number } | undefined;
    if (this.camera) {
      this.camera.getWorldDirection(this.audioCamForwardTmp);
      const len = Math.hypot(this.audioCamForwardTmp.x, this.audioCamForwardTmp.z);
      if (len > 1e-4) {
        cameraForward = {
          x: this.audioCamForwardTmp.x / len,
          y: this.audioCamForwardTmp.z / len,
        };
      }
    }
    return {
      lightningFlash: this.lighting?.getLightningFlash(),
      wetness: this.lighting?.getWetness(),
      cameraMode: this.getCameraMode(),
      cameraForward,
    };
  }

  public cycleCameraMode(): CameraMode {
    const inCar = this.lastSnapshot?.car.inCar ?? false;
    const next = this.cameraController.cycleMode(inCar);
    this.callbacks.onCameraModeChange?.(next, inCar);
    return next;
  }

  public setCameraMode(mode: CameraMode): CameraMode {
    const inCar = this.lastSnapshot?.car.inCar ?? false;
    const next = this.cameraController.setMode(mode, inCar);
    this.callbacks.onCameraModeChange?.(next, inCar);
    return next;
  }

  public getCameraAngles(): { yaw: number; pitch: number } {
    const a = this.cameraController.getIsoAngles();
    return { yaw: a.yaw, pitch: a.pitch };
  }

  public rotateCameraBy(deltaYaw: number, deltaPitch: number): void {
    const inCar = this.lastSnapshot?.car.inCar ?? false;
    this.cameraController.rotateBy(deltaYaw, deltaPitch, inCar);
  }

  public setCameraAngles(yaw: number, pitch: number): void {
    this.cameraController.setIsoAngles(yaw, pitch);
  }

  public resetCameraView(): void {
    this.cameraController.resetIsoView();
  }

  public zoomIn(): void {
    this.cameraController.zoomByFactor(0.84);
  }

  public zoomOut(): void {
    this.cameraController.zoomByFactor(1.18);
  }

  public recenterOnPlayer(): void {
    this.cameraController.recenter();
  }

  public setMapNavigationMode(enabled: boolean): void {
    this.mapNavMode = enabled;
  }

  /**
   * Purely visual Golden-Hour (17:15 clear) live showcase override for the MainMenu.
   * Does not mutate GameEngine state, cameraController preferences, or persisted saves.
   */
  public setMenuShowcaseMode(enabled: boolean): void {
    if (this.menuShowcaseMode === enabled) return;
    this.menuShowcaseMode = enabled;
    if (enabled) {
      this.activePointers.clear();
      this.lastTwoFinger = null;
      this.pointerDownPos = null;
    }
  }

  public getGraphicsQuality(): GraphicsQualityMode {
    return this.graphicsQuality;
  }

  public setGraphicsQuality(quality: GraphicsQualityMode): void {
    this.graphicsQuality = quality;
    const cfg = resolveGraphicsQualityBloomConfig(quality, this.isMobileViewport);
    if (this.renderer && this.host) {
      const w = Math.max(1, this.host.clientWidth || window.innerWidth);
      const h = Math.max(1, this.host.clientHeight || window.innerHeight);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cfg.pixelRatioCap));
      this.renderer.setSize(w, h);
      this.postProcessing?.setSize(w, h, this.renderer.getPixelRatio());
    }
    this.postProcessing?.setQuality(quality);
    if (quality === 'low') {
      this.disposeMirrorTarget();
    } else {
      this.mirrorDirty = true;
    }
    this.shadowForceDirty = true;
    this.resizeDirty = true;
  }

  public setTargetFps(targetFps: number): void {
    this.currentTargetFps = Number.isFinite(targetFps) && targetFps >= 0 ? targetFps : 0;
  }

  public setSimPhaseTimings(simStepMs: number, chunksQueryMs: number): void {
    this.phaseTimings.simStepMs = Number(simStepMs.toFixed(2));
    this.phaseTimings.chunksQueryMs = Number(chunksQueryMs.toFixed(2));
  }

  public handleVisibilityResume(): void {
    this.lastFrameTimestampMs = -1;
  }

  private computeSceneBreakdown(): SceneBreakdownEntry[] {
    if (!this.scene) return [];
    const buckets = new Map<
      string,
      { calls: number; tris: number; instMeshes: number; mats: Set<THREE.Material> }
    >();
    const bump = (category: string, obj: THREE.Object3D, mesh: THREE.Mesh) => {
      void obj;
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

    const categorize = (obj: THREE.Object3D): string => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (cur === this.carCockpitRig?.root) return 'cockpit';
        if (cur === this.playerCarRig?.root) return 'player_car';
        if (cur === this.horizonGroup) return 'horizon';
        if (cur === this.roadSystem?.group) return 'roads';
        if (cur === this.coastalOcean?.group) return 'ocean';
        if (cur === this.lighting?.wetWeather.group || cur === this.lighting?.particles.group || cur === this.skidPool?.mesh) {
          return 'particles_weather_skid';
        }
        if (cur.name === 'ChunkStaticBuildings') return 'building_static';
        if (cur.name === 'VehicleLOD0' || cur.name === 'VehicleLOD1') {
          return cur.parent?.userData?.modelId ? 'parked_or_traffic_car' : 'other';
        }
        if (cur.name === 'CharacterLOD1' || cur.name === 'CharacterLOD2') return 'npcs';
        cur = cur.parent;
      }
      return 'world_other';
    };

    const walk = (node: THREE.Object3D, inheritedCat?: string) => {
      if (!node.visible) return;
      let cat = inheritedCat;
      if (!cat) {
        if (node === this.carCockpitRig?.root) cat = 'cockpit';
        else if (node === this.playerCarRig?.root) cat = 'player_car';
        else if (node === this.horizonGroup) cat = 'horizon';
        else if (node === this.roadSystem?.group) cat = 'roads';
        else if (node === this.coastalOcean?.group) cat = 'ocean';
        else if (node === this.lighting?.wetWeather.group || node === this.lighting?.particles.group) {
          cat = 'particles_weather_skid';
        } else if (node.name === 'ChunkStaticBuildings') cat = 'building_static';
        else if (node.name === 'CharacterLOD1' || node.name === 'CharacterLOD2') cat = 'npcs';
        else if (node.userData?.propKind) cat = 'streetscape_props';
      }
      if (node instanceof THREE.Mesh) {
        const resolved = cat ?? categorize(node);
        bump(resolved, node, node);
      }
      for (let i = 0; i < node.children.length; i += 1) {
        walk(node.children[i]!, cat);
      }
    };
    walk(this.scene);
    if (this.viewmodelScene) {
      walk(this.viewmodelScene, 'viewmodel_hands');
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

  public getPerfDebugInfo(opts?: { breakdown?: boolean }): PerfDebugInfo {
    const info = this.renderer?.info;
    const mode = !this.mounted
      ? 'unmounted'
      : this.postProcessing?.isUsingComposer()
        ? `composer-bloom-${this.graphicsQuality}`
        : this.graphicsQuality === 'low'
          ? 'direct-aces-low'
          : 'direct-aces-no-bloom';
    const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
    const out: PerfDebugInfo = {
      calls: info?.render.calls ?? 0,
      mainCalls: this.lastMainCalls,
      mirrorCalls: this.lastMirrorCalls,
      shadowCalls: this.lastShadowCalls,
      triangles: info?.render.triangles ?? 0,
      mainTris: this.lastMainTris,
      shadowTris: this.lastShadowTris,
      mirrorTris: this.lastMirrorTris,
      shadowUpdated: this.lastShadowUpdated,
      geometries: info?.memory.geometries ?? 0,
      textures: info?.memory.textures ?? 0,
      programCount: info?.programs?.length ?? 0,
      shadowUpdatesPerSec: this.shadowRate.getRatePerSec(nowMs),
      renderPassesPerFrame: this.lastRenderPassesPerFrame,
      mirrorUpdatesPerSec: this.mirrorRate.getRatePerSec(nowMs),
      activePointLights: this.lighting?.getActivePointLightCount() ?? 0,
      visibleChunks: this.lastVisibleChunks,
      totalChunks: this.chunkCache.size,
      cachedChunks: this.chunkCache.size,
      culledRigs: this.lastCulledRigs,
      pmremBakes: this.lighting?.getPmremBakeCount() ?? 0,
      oceanCulled: this.lastOceanCulled,
      targetFps: this.currentTargetFps,
      slowFrameCount: this.frameMsRing.getSlowFrameCount(),
      trueMaxFrameMs: this.frameMsRing.getTrueMaxFrameMs(),
      maxFrameInfo: this.maxFrameInfo ? { ...this.maxFrameInfo, phases: { ...this.maxFrameInfo.phases } } : null,
      phases: { ...this.phaseTimings },
      frameMs: this.frameMsRing.getStats(),
      rendererMode: mode,
    };
    if (opts?.breakdown === true) {
      out.breakdown = this.computeSceneBreakdown();
    }
    return out;
  }

  private ensureMirrorTarget(): boolean {
    return ensureRearMirrorTarget(this.mirrorState, this.renderer, this.graphicsQuality);
  }

  private disposeMirrorTarget(): void {
    this.carCockpitRig?.setLiveMirrorTexture(null);
    disposeRearMirrorTarget(this.mirrorState);
    this.mirrorDirty = true;
  }

  public getRequiredChunkRadius(): number {
    if (this.menuShowcaseMode) {
      return 2;
    }
    const mode = this.getCameraMode();
    if (mode === 'isometric') {
      const dist = this.cameraController.getIsoAngles().dist;
      return dist > 40 ? 2 : 1;
    }
    return 2;
  }

  public getCameraTileCenter(): { tx: number; ty: number } {
    if (this.menuShowcaseMode) {
      return {
        tx: Math.round(MENU_SHOWCASE_CENTER_TX),
        ty: Math.round(MENU_SHOWCASE_CENTER_TY),
      };
    }
    const snap = this.lastSnapshot;
    if (!snap) return { tx: 6, ty: 9 };
    const off = this.cameraController.getPanOffsetTiles();
    return {
      tx: Math.round(snap.player.x + off.tx),
      ty: Math.round(snap.player.y + off.ty),
    };
  }

  /**
   * Maps screen-space / joystick input (sx = right, sy = down) to core world tile direction
   * according to the active camera mode (Isometric, 3rd Person, or 1st Person).
   */
  public screenVectorToWorld(sx: number, sy: number): { dx: number; dy: number } {
    const inCar = this.lastSnapshot?.car.inCar ?? false;
    const forward = -sy;
    const right = sx;
    const heading = this.cameraController.getMovementHeading(inCar);
    return cameraForwardRightToTileVector(forward, right, heading);
  }

  public triggerImpactEffect(
    tx: number,
    ty: number,
    intensity = 0.8,
    event?: Partial<CollisionFeedbackEvent>,
  ): void {
    const snap = this.lastSnapshot;
    const inCar = snap?.car.inCar ?? false;
    const isCockpit = inCar && this.getCameraMode() === 'first_person';
    const clampedIntensity = Math.min(1.35, Math.max(0.2, intensity));
    const dirX = event?.normalX ?? 0;
    const dirZ = event?.normalY ?? 0;
    this.cameraController.triggerShake(
      Math.min(1.2, clampedIntensity),
      0.34,
      dirX,
      dirZ,
      {
        isInCarCockpit: isCockpit,
        seatbeltFastened: snap?.car.seatbeltFastened ?? false,
      },
    );
    const hitStop =
      clampedIntensity > 0.85
        ? 0.052
        : clampedIntensity > 0.55
          ? 0.036
          : 0.02;
    this.cameraController.triggerHitStop(hitStop);
    if (this.lighting) {
      const p = tileToWorld3D(tx, ty, 0.82);
      const burstOpts: ImpactBurstOptions = {
        normalX: event?.normalX,
        normalZ: event?.normalY,
        material: event?.material,
        glassBroken: event?.glassBroken,
        brokenPropKind: event?.brokenPropKind,
        sparkCount: event?.sparkCount,
        carColorHex: this.playerCarRig?.bodyPaintMat.color.getHex(),
      };
      this.lighting.spawnImpactBurst(p.x, p.y, p.z, clampedIntensity, burstOpts);
    }
  }

  /**
   * Resets transient life visuals (skid ribbons, impact IDs, smoke timers, cached character/NPC/traffic rigs)
   * when starting a new life so zero stale visuals carry over.
   */
  public resetLifeVisuals(): void {
    this.seenCollisionIds.clear();
    this.seenCollisionIdQueue.length = 0;
    this.lastSnapshotSeed = '';
    this.smokeTimer = 0;
    this.trafficSmokeTimer = 0;
    this.tireSmokeTimer = 0;
    this.lastCarHealth = null;
    this.prevPlayerCarPose.active = false;
    this.skidPool?.clear();
    if (this.scene && this.playerRig) {
      this.scene.remove(this.playerRig.root);
      disposeCharacterRig3D(this.playerRig);
      this.playerRig = null;
    }
    if (this.scene) {
      for (const rig of this.npcRigs.values()) {
        this.scene.remove(rig.root);
        disposeCharacterRig3D(rig);
      }
      this.npcRigs.clear();
      for (const entry of this.trafficRigs.values()) {
        this.scene.remove(entry.rig.root);
        disposeVehicleRig3D(entry.rig);
      }
      this.trafficRigs.clear();
    }
    this.npcAppearanceCache.clear();
    this.lastVisualStateSig = '';
    this.lastEmittedCamYaw = NaN;
    this.lastEmittedCamPitch = NaN;
  }

  private getCachedNpcAppearance(
    personaId: string,
    base: {
      skinHex: number;
      hairHex: number;
      shirtHex: number;
      pantsHex: number;
      accentHex: number;
    },
    age: number,
  ): { app: PlayerAppearance; key: string } {
    const cached = this.npcAppearanceCache.get(personaId);
    if (
      cached &&
      cached.age === age &&
      cached.skinHex === base.skinHex &&
      cached.hairHex === base.hairHex &&
      cached.shirtHex === base.shirtHex &&
      cached.pantsHex === base.pantsHex &&
      cached.accentHex === base.accentHex
    ) {
      return cached;
    }
    const app = deriveNpcCharacterAppearance(personaId, base, age);
    const key = getAppearanceKey(app);
    const entry = {
      age,
      skinHex: base.skinHex,
      hairHex: base.hairHex,
      shirtHex: base.shirtHex,
      pantsHex: base.pantsHex,
      accentHex: base.accentHex,
      app,
      key,
    };
    if (!cached && this.npcAppearanceCache.size >= MAX_APPEARANCE_CACHE_SIZE) {
      const oldest = this.npcAppearanceCache.keys().next().value;
      if (oldest !== undefined) {
        this.npcAppearanceCache.delete(oldest);
      }
    }
    this.npcAppearanceCache.set(personaId, entry);
    return entry;
  }

  private getTileKindAt(tx: number, ty: number): TileKind | undefined {
    return getTileKindAtFromChunks(this.loadedChunksByKey, tx, ty);
  }

  private getVehicleGroundY(tx: number, ty: number): number {
    return getVehicleGroundYFromChunks(this.loadedChunksByKey, tx, ty);
  }

  private getGroundElevation(
    tx: number,
    ty: number,
    posture: PlayerPosture,
  ): { groundY: number; seatTopY: number; lyingSurfaceY: number } {
    return getGroundElevationFromChunks(this.loadedChunksByKey, tx, ty, posture);
  }

  private syncChunks(chunks: Chunk[], focusTx: number, focusTy: number): void {
    if (!this.chunkGroup || !this.matLib) return;
    this.chunkFrameTick += 1;
    const res = syncChunkStreamPool({
      chunkGroup: this.chunkGroup,
      matLib: this.matLib,
      vehicleAssets: this.vehicleAssets,
      roadCorridorMask: this.roadSystem?.roadCorridorMask,
      chunks,
      focusTx,
      focusTy,
      chunkFrameTick: this.chunkFrameTick,
      lastActiveChunkKeysSig: this.lastActiveChunkKeysSig,
      chunkCache: this.chunkCache,
      loadedChunksByKey: this.loadedChunksByKey,
      neededChunkKeysScratch: this.neededChunkKeysScratch,
      cachedChunkKeysScratch: this.cachedChunkKeysScratch,
      lruEntriesScratch: this.lruEntriesScratch,
      onSyncPuddles: (activeChunks) => {
        if (!this.lighting) return;
        this.lighting.syncChunkPuddles(activeChunks);
        setObjectLayerRecursive(this.lighting.wetWeather.group, DETAIL_RENDER_LAYER);
      },
    });
    this.lastActiveChunkKeysSig = res.activeSig;
    if (res.shadowDirty) {
      this.shadowForceDirty = true;
    }
  }

  public render(snapshot: GameSnapshot, chunks: Chunk[], rawDt: number): void {
    if (
      !this.mounted ||
      this.contextLost ||
      !this.renderer ||
      !this.scene ||
      !this.camera ||
      !this.lighting ||
      !this.matLib
    ) {
      return;
    }

    if (snapshot.seed !== this.lastSnapshotSeed) {
      this.lastSnapshotSeed = snapshot.seed;
      this.seenCollisionIds.clear();
      this.seenCollisionIdQueue.length = 0;
      this.shadowForceDirty = true;
      this.mirrorDirty = true;
      this.lastVisualStateSig = '';
    }
    const frameNowMs = typeof performance !== 'undefined' ? performance.now() : 0;
    if (this.lastFrameTimestampMs >= 0) {
      const frameDelta = frameNowMs - this.lastFrameTimestampMs;
      // Never silently discard multi-second stalls; retain stall-frame telemetry breakdown
      if (frameDelta >= 0) {
        if (frameDelta > this.frameMsRing.getTrueMaxFrameMs() && this.prevFrameRecorded) {
          const curInfo = this.renderer.info;
          this.maxFrameInfo = {
            frameMs: Number(frameDelta.toFixed(2)),
            calls: curInfo.render.calls,
            mainCalls: this.lastMainCalls,
            shadowCalls: this.lastShadowCalls,
            mirrorCalls: this.lastMirrorCalls,
            texDelta: curInfo.memory.textures - this.prevFrameTexCount,
            geomDelta: curInfo.memory.geometries - this.prevFrameGeomCount,
            programCount: curInfo.programs?.length ?? 0,
            shadowUpdated: this.lastShadowUpdated,
            mirrorUpdated: this.lastMirrorUpdated,
            phases: { ...this.phaseTimings },
          };
        }
        this.frameMsRing.push(frameDelta);
      }
    }
    this.lastFrameTimestampMs = frameNowMs;

    this.lastSnapshot = snapshot;
    const isShowcase = this.menuShowcaseMode;
    const paused =
      !isShowcase &&
      (snapshot.speed === 0 ||
        snapshot.status === 'dead' ||
        snapshot.activeEvent !== null ||
        snapshot.activeDialogue !== null);
    const dt = this.cameraController.consumeHitStop(
      Math.min(0.1, Math.max(0.001, rawDt)),
      paused,
    );
    if (isShowcase) {
      this.menuShowcaseElapsed += Math.min(0.05, Math.max(0.001, rawDt));
    } else if (!paused) {
      this.simTime += dt;
    }

    const streamFocusTx = isShowcase
      ? MENU_SHOWCASE_CENTER_TX
      : snapshot.car.inCar
        ? snapshot.car.x
        : snapshot.player.x;
    const streamFocusTy = isShowcase
      ? MENU_SHOWCASE_CENTER_TY
      : snapshot.car.inCar
        ? snapshot.car.y
        : snapshot.player.y;
    const syncT0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.syncChunks(chunks, streamFocusTx, streamFocusTy);
    const syncChunksMs = (typeof performance !== 'undefined' ? performance.now() : 0) - syncT0;
    this.phaseTimings.syncChunksMs = Number(syncChunksMs.toFixed(2));

    // Update camera mode notification when entering/exiting car enforces the strict lock
    const effectiveMode = this.cameraController.getEffectiveMode(snapshot.car.inCar);
    if (
      effectiveMode !== this.lastEmittedMode ||
      snapshot.car.inCar !== this.lastEmittedInCar
    ) {
      this.lastEmittedMode = effectiveMode;
      this.lastEmittedInCar = snapshot.car.inCar;
      this.callbacks.onCameraModeChange?.(effectiveMode, snapshot.car.inCar);
    }

    // Ensure player 3D rig & 1P hands exist and ALWAYS match active 14-field appearance (fixes portrait≠avatar!)
    const playerAppKey = getAppearanceKey(snapshot.player.appearance);
    if (!this.playerRig || this.playerRig.appearanceKey !== playerAppKey) {
      if (this.playerRig) {
        this.scene.remove(this.playerRig.root);
        disposeCharacterRig3D(this.playerRig);
      }
      this.playerRig = createCharacterRig3D(snapshot.player.appearance, this.charAssets ?? undefined, 1);
      this.scene.add(this.playerRig.root);
    }
    if (!this.playerFpHands) {
      this.playerFpHands = createFirstPersonHandsRig(
        snapshot.player.appearance,
        this.charAssets ?? undefined,
      );
      if (this.viewmodelCamera) {
        this.viewmodelCamera.add(this.playerFpHands.root);
      } else {
        this.camera.add(this.playerFpHands.root);
      }
    }

    // Sync live door/window/curtain/light sets BEFORE camera update so DDA never lags by 1 frame
    this.openDoorsSet.clear();
    for (const k of snapshot.openDoors) this.openDoorsSet.add(k);
    this.lockedDoorsSet.clear();
    for (const k of snapshot.lockedDoors) this.lockedDoorsSet.add(k);
    this.litRoomsSet.clear();
    for (const k of snapshot.litRooms) this.litRoomsSet.add(k);
    this.openWindowsSet.clear();
    for (const k of snapshot.openWindows) this.openWindowsSet.add(k);
    this.closedCurtainsSet.clear();
    for (const k of snapshot.closedCurtains) this.closedCurtainsSet.add(k);

    // Update camera rig (showcase mode never mutates cameraController saved pose)
    const pose = isShowcase
      ? computeMenuShowcasePose(this.menuShowcaseElapsed, this.camera.aspect)
      : this.cameraController.update({
          player: snapshot.player,
          car: snapshot.car,
          dt,
          simTime: this.simTime,
          isSpeedPaused: paused,
          aspect: this.camera.aspect,
          openDoors: this.openDoorsSet,
          lockedDoors: this.lockedDoorsSet,
          activeBuildingId: snapshot.player.currentBuildingId,
          vehicleTierId: snapshot.vehicleTierId ?? this.currentVehicleTierId,
          trafficVehicles: snapshot.trafficVehicles,
        });
    this.camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    this.camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    if ('rollOffset' in pose && pose.rollOffset && Math.abs(pose.rollOffset) > 1e-5) {
      this.camera.rotation.z += pose.rollOffset;
    }
    if (Math.abs(this.camera.fov - pose.fov) > 0.05) {
      this.camera.fov = pose.fov;
      this.camera.updateProjectionMatrix();
    }

    // Update camera frustum EARLY so NPCs, traffic, chunks, parked cars, road sectors & ocean all cull cleanly
    this.camera.updateMatrixWorld();
    this.frustumProjScreen.multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse,
    );
    this.frustum.setFromProjectionMatrix(this.frustumProjScreen);

    const nowPerf = typeof performance !== 'undefined' ? performance.now() : 0;
    if (!isShowcase && this.callbacks.onCameraChange) {
      const iso = this.cameraController.getIsoAngles();
      const emitYaw =
        effectiveMode === 'isometric' ? iso.yaw : ('lookHeading' in pose ? pose.lookHeading : iso.yaw);
      const emitPitch = iso.pitch;
      if (
        shouldEmitCameraChange(this.lastEmittedCamYaw, this.lastEmittedCamPitch, emitYaw, emitPitch) &&
        nowPerf - this.lastCamUiEmit > 110
      ) {
        this.lastCamUiEmit = nowPerf;
        this.lastEmittedCamYaw = emitYaw;
        this.lastEmittedCamPitch = emitPitch;
        this.callbacks.onCameraChange(emitYaw, emitPitch);
      }
    }

    // Zero-alloc numeric hashes for nearby NPCs & traffic + dirty-flag pause skip (0 GPU calls when paused & unchanged!)
    const focus = isShowcase
      ? tileToWorld3D(MENU_SHOWCASE_CENTER_TX, MENU_SHOWCASE_CENTER_TY, 0)
      : tileToWorld3D(
          snapshot.car.inCar ? snapshot.car.x : snapshot.player.x,
          snapshot.car.inCar ? snapshot.car.y : snapshot.player.y,
          0,
        );
    const focusTxHash = focus.x / TILE_WORLD_SIZE;
    const focusTyHash = focus.z / TILE_WORLD_SIZE;
    let npcHash = 2166136261 | 0;
    for (let ni = 0; ni < snapshot.npcs.length; ni += 1) {
      const npc = snapshot.npcs[ni]!;
      if (npc.activity === 'at_home') continue;
      if ((npc.x - focusTxHash) ** 2 + (npc.y - focusTyHash) ** 2 > 484) continue;
      npcHash = numericHashStep(npcHash, npc.x, npc.y);
    }
    let trafficHash = 2166136261 | 0;
    for (let ti = 0; ti < snapshot.trafficVehicles.length; ti += 1) {
      const tv = snapshot.trafficVehicles[ti]!;
      if ((tv.x - focusTxHash) ** 2 + (tv.y - focusTyHash) ** 2 > 625) continue;
      trafficHash = numericHashStep(trafficHash, tv.x, tv.y);
    }

    const camSig = `${pose.position.x.toFixed(3)},${pose.position.y.toFixed(3)},${pose.position.z.toFixed(3)},${pose.target.x.toFixed(3)},${pose.target.y.toFixed(3)},${pose.target.z.toFixed(3)},${this.camera.fov.toFixed(2)}`;
    const renderHourPre = isShowcase ? MENU_SHOWCASE_HOUR : snapshot.clock.hour;
    const renderMinutePre = isShowcase ? MENU_SHOWCASE_MINUTE : snapshot.clock.minute;
    const renderWeatherPre = isShowcase ? MENU_SHOWCASE_WEATHER : snapshot.weather.kind;
    const renderWeatherIntPre = isShowcase
      ? MENU_SHOWCASE_WEATHER_INTENSITY
      : snapshot.weather.intensity;
    const isFpCarPre = !isShowcase && snapshot.car.inCar && effectiveMode === 'first_person';
    const visualStateSig = `${snapshot.seed}|${renderHourPre}:${renderMinutePre}|${renderWeatherPre}:${renderWeatherIntPre.toFixed(2)}|${this.graphicsQuality}|${effectiveMode}|${snapshot.player.x.toFixed(2)},${snapshot.player.y.toFixed(2)},${snapshot.player.facingAngle.toFixed(2)},${snapshot.player.posture ?? 'standing'},${snapshot.player.currentBuildingId ?? ''}|${snapshot.car.inCar ? 1 : 0},${snapshot.car.x.toFixed(2)},${snapshot.car.y.toFixed(2)},${snapshot.car.heading.toFixed(2)},${snapshot.car.headlightsOn ? 1 : 0},${Math.round(snapshot.carHealth)}|${snapshot.openDoors.length}:${snapshot.lockedDoors.length}:${snapshot.litRooms.length}:${snapshot.openWindows.length}:${snapshot.closedCurtains.length}:${snapshot.brokenProps.length}|${npcHash}|${trafficHash}`;

    const cameraMoved = camSig !== this.lastCamSig;
    const visualStateChanged = visualStateSig !== this.lastVisualStateSig;
    if (
      shouldSkipPausedRender({
        paused,
        shadowForceDirty: this.shadowForceDirty,
        mirrorDirty: this.mirrorDirty && isFpCarPre,
        cameraMoved,
        resizeDirty: this.resizeDirty,
        visualStateChanged,
      })
    ) {
      this.renderer.info.reset();
      this.lastMainCalls = 0;
      this.lastMirrorCalls = 0;
      this.lastShadowCalls = 0;
      this.lastMainTris = 0;
      this.lastMirrorTris = 0;
      this.lastShadowTris = 0;
      this.lastShadowUpdated = false;
      this.lastMirrorUpdated = false;
      this.lastRenderPassesPerFrame = 0;
      this.phaseTimings.updateMs = 0;
      this.phaseTimings.mirrorMs = 0;
      this.phaseTimings.mainRenderMs = 0;
      return;
    }

    const updateT0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.renderer.info.reset();

    // Collect nearest street lights & update sky/IBL/lighting BEFORE vehicle beams so night factor is exact
    const streetLightCandidates = this.streetLightCandidatesScratch;
    streetLightCandidates.length = 0;
    const interiorLightCandidates = this.interiorLightCandidatesScratch;
    interiorLightCandidates.length = 0;
    const allBuildings = this.allBuildingsScratch;
    allBuildings.length = 0;
    const allStreetscapes = this.allStreetscapesScratch;
    allStreetscapes.length = 0;
    const activeBuildingId = isShowcase ? null : snapshot.player.currentBuildingId;
    for (const c of this.chunkCache.values()) {
      if (!c.inActiveWindow) continue;
      for (const b of c.buildings) {
        allBuildings.push(b);
        if (b.interiorLightAnchor && b.interiorLightAnchor.intensity > 0.001) {
          const isPlayerBldg = activeBuildingId === b.id;
          const dSq = isPlayerBldg
            ? -1
            : (b.interiorLightAnchor.x - focus.x) ** 2 + (b.interiorLightAnchor.z - focus.z) ** 2;
          if (isPlayerBldg || dSq < 1296) {
            interiorLightCandidates.push({ anchor: b.interiorLightAnchor, dSq });
          }
        }
      }
      allStreetscapes.push(c.streetscape);
      for (const sl of c.streetscape.streetLights) {
        const dSq = (sl.x - focus.x) ** 2 + (sl.z - focus.z) ** 2;
        if (dSq < 1800) {
          streetLightCandidates.push({ x: sl.x, y: sl.y, z: sl.z, dSq });
        }
      }
    }
    streetLightCandidates.sort((a, b) => a.dSq - b.dSq);
    interiorLightCandidates.sort((a, b) => a.dSq - b.dSq);
    const activeInteriorLights = this.activeInteriorLightsScratch;
    activeInteriorLights.length = 0;
    const intCount = Math.min(3, interiorLightCandidates.length);
    for (let i = 0; i < intCount; i += 1) {
      const a = interiorLightCandidates[i]!.anchor;
      activeInteriorLights.push({
        x: a.x,
        y: a.y,
        z: a.z,
        distance: a.distance,
        intensity: a.intensity,
      });
    }

    // Check proximity to park/forest tiles for night fireflies
    const fTx = Math.floor((snapshot.car.inCar ? snapshot.car.x : snapshot.player.x) + 0.5);
    const fTy = Math.floor((snapshot.car.inCar ? snapshot.car.y : snapshot.player.y) + 0.5);
    const fCx = Math.floor(fTx / CHUNK_SIZE);
    const fCy = Math.floor(fTy / CHUNK_SIZE);
    const fChunk = this.loadedChunksByKey.get(chunkKey(fCx, fCy));
    let isNearPark = false;
    if (fChunk) {
      const flx = fTx - fCx * CHUNK_SIZE;
      const fly = fTy - fCy * CHUNK_SIZE;
      const samples = [
        [flx, fly],
        [Math.max(0, flx - 3), fly],
        [Math.min(CHUNK_SIZE - 1, flx + 3), fly],
        [flx, Math.max(0, fly - 3)],
        [flx, Math.min(CHUNK_SIZE - 1, fly + 3)],
      ] as const;
      for (const [sx, sy] of samples) {
        const tk = fChunk.tiles[sy * CHUNK_SIZE + sx];
        if (tk === 'park' || tk === 'forest') {
          isNearPark = true;
          break;
        }
      }
    }

    const renderHour = isShowcase ? MENU_SHOWCASE_HOUR : snapshot.clock.hour;
    const renderMinute = isShowcase ? MENU_SHOWCASE_MINUTE : snapshot.clock.minute;
    const renderWeatherKind = isShowcase ? MENU_SHOWCASE_WEATHER : snapshot.weather.kind;
    const renderWeatherIntensity = isShowcase
      ? MENU_SHOWCASE_WEATHER_INTENSITY
      : snapshot.weather.intensity;

    const lightsOnFactor = this.lighting.update({
      scene: this.scene,
      viewmodelScene: this.viewmodelScene,
      renderer: this.renderer,
      cameraPosition: this.camera.position,
      matLib: this.matLib,
      hour: renderHour,
      minute: renderMinute,
      weatherKind: renderWeatherKind,
      weatherIntensity: renderWeatherIntensity,
      focusX: focus.x,
      focusZ: focus.z,
      isIndoors: isShowcase ? false : snapshot.player.currentBuildingId !== null,
      isNearPark,
      simTime: isShowcase ? this.simTime + this.menuShowcaseElapsed * 0.55 : this.simTime,
      dt,
      paused: isShowcase ? false : paused,
      carHeadlights:
        !isShowcase && this.playerCarRig
          ? {
              x: snapshot.car.x * TILE_WORLD_SIZE,
              y: 0.72,
              z: snapshot.car.y * TILE_WORLD_SIZE,
              heading: snapshot.car.heading,
              on: snapshot.car.headlightsOn,
            }
          : undefined,
      nearestStreetLights: streetLightCandidates.slice(0, 6),
      activeInteriorLights,
    });

    const skyMood = this.lighting.getSkyMood();
    this.postProcessing?.setMood(skyMood.bloomStrength);
    this.vehicleAssets?.setNightGlow(lightsOnFactor);
    const headlightNightFactor = Math.max(
      skyMood.nightFactor,
      skyMood.duskFactor * 0.9,
      skyMood.dawnFactor * 0.65,
      renderWeatherKind === 'storm' ? 0.95 : renderWeatherKind === 'rain' ? 0.58 : renderWeatherKind === 'overcast' ? 0.25 : 0,
    );

    // Update player character mesh & 1P viewmodel
    const isFpFoot = !isShowcase && !snapshot.car.inCar && effectiveMode === 'first_person';
    const isRaining = renderWeatherKind === 'rain' || renderWeatherKind === 'storm';
    this.charAssets?.setUmbrellaWetness(isRaining);

    const playerPosture: PlayerPosture = snapshot.player.posture ?? 'standing';
    this.playerRig.root.visible = !snapshot.car.inCar;
    if (!snapshot.car.inCar) {
      const elev = this.getGroundElevation(snapshot.player.x, snapshot.player.y, playerPosture);
      const pWorld = tileToWorld3D(snapshot.player.x, snapshot.player.y, 0);
      updateCharacterRig3D(this.playerRig, {
        x: snapshot.player.x,
        y: snapshot.player.y,
        groundY: elev.groundY,
        seatTopY: elev.seatTopY,
        lyingSurfaceY: elev.lyingSurfaceY,
        facingAngle: snapshot.player.facingAngle,
        lookAngle: snapshot.player.lookAngle,
        stridePhase: snapshot.player.stridePhase,
        strideAmplitude: snapshot.player.strideAmplitude,
        bodyLean: snapshot.player.bodyLean,
        lateralLean: snapshot.player.lateralLean,
        posture: playerPosture,
        limpFactor: snapshot.player.limpFactor,
        hasUmbrella:
          isRaining &&
          snapshot.player.currentBuildingId === null &&
          !isFpFoot &&
          !isUnderExteriorCanopy(pWorld.x, pWorld.z),
        equippedWeaponId: snapshot.player.equippedWeaponId,
        attackSwingTimer: snapshot.player.attackSwingTimer,
        simTime: this.simTime,
        hiddenForFirstPerson: isFpFoot,
      });
    }
    this.playerFpHands.update(
      snapshot.player.appearance,
      snapshot.player.equippedWeaponId,
      snapshot.player.stridePhase,
      snapshot.player.strideAmplitude,
      snapshot.player.attackSwingTimer,
      isFpFoot && snapshot.status === 'alive',
      this.camera.aspect,
    );

    // Update player car & cockpit rig (swap sculpted model/color when vehicleTierId upgrades)
    if (
      this.scene &&
      this.playerCarRig &&
      snapshot.vehicleTierId &&
      snapshot.vehicleTierId !== this.currentVehicleTierId
    ) {
      const tier = getVehicleTierDef(snapshot.vehicleTierId);
      if (this.carCockpitRig) {
        this.playerCarRig.root.remove(this.carCockpitRig.root);
      }
      this.scene.remove(this.playerCarRig.root);
      disposeVehicleRig3D(this.playerCarRig);
      const nextRig = createVehicleRig3D(tier.id, tier.colorHex, this.vehicleAssets ?? undefined, {
        isPlayer: true,
        plateKey: 'player',
      });
      if (this.carCockpitRig) {
        this.carCockpitRig.setVehicleTier(tier.id, tier.colorHex);
        nextRig.root.add(this.carCockpitRig.root);
      }
      this.scene.add(nextRig.root);
      this.playerCarRig = nextRig;
      this.currentVehicleTierId = snapshot.vehicleTierId;
    }

    const isFpCar = !isShowcase && snapshot.car.inCar && effectiveMode === 'first_person';
    if (this.playerCarRig) {
      if (snapshot.car.inCar) {
        setVehicleDriverAppearance(
          this.playerCarRig,
          snapshot.player.appearance,
          this.charAssets ?? undefined,
        );
      }
      updateVehicleRig3D(this.playerCarRig, {
        x: snapshot.car.x,
        y: snapshot.car.y,
        groundY: this.getVehicleGroundY(snapshot.car.x, snapshot.car.y),
        heading: snapshot.car.heading,
        steeringAngle: snapshot.car.steeringAngle,
        wheelSpinPhase: snapshot.car.wheelSpinPhase,
        pitch: snapshot.car.pitch,
        roll: snapshot.car.roll,
        headlightsOn: snapshot.car.headlightsOn,
        brakeLightsOn: snapshot.car.brakeLightsOn,
        reverseLightsOn: snapshot.car.reverseLightsOn,
        hasDriver: snapshot.car.inCar,
        hideRoofForCockpit: isFpCar,
        headlightNightFactor,
        carHealth: snapshot.carHealth,
        frontHealth: snapshot.car.damageZones?.front,
        damageZones: snapshot.car.damageZones,
        tireHealth: snapshot.car.tireHealth,
        headlightDamaged: snapshot.car.headlightDamaged,
        taillightDamaged: snapshot.car.taillightDamaged,
        hazardLightsOn: snapshot.carHealth <= 20,
        simTime: this.simTime,
        sharedAssets: this.vehicleAssets,
      });

      // Soft billowing engine damage smoke (scales darkness/density/embers with health & engine zone!)
      const engineSeverityHp = Math.min(
        snapshot.carHealth,
        snapshot.car.damageZones?.engine ?? snapshot.carHealth,
      );
      if (!paused && engineSeverityHp < 58) {
        this.smokeTimer -= dt;
        const interval = engineSeverityHp < 22 ? 0.065 : engineSeverityHp < 40 ? 0.095 : 0.18;
        if (this.smokeTimer <= 0) {
          this.smokeTimer = interval;
          const a = this.playerCarRig.hoodWorldAnchor;
          const smokeColor =
            engineSeverityHp < 22 ? 0x222730 : engineSeverityHp < 40 ? 0x5c6675 : 0xcbd5e1;
          const smokeOpacity =
            engineSeverityHp < 22 ? 0.66 : engineSeverityHp < 40 ? 0.58 : 0.36;
          const smokeSize = engineSeverityHp < 22 ? 1.6 : engineSeverityHp < 40 ? 1.48 : 1.05;
          this.lighting.spawnParticle(
            a.x + Math.sin(this.simTime * 11) * 0.18,
            a.y,
            a.z + Math.cos(this.simTime * 13) * 0.18,
            Math.sin(this.simTime * 7) * 0.25,
            1.15 + (1 - engineSeverityHp / 58) * 0.55,
            Math.cos(this.simTime * 9) * 0.25,
            smokeSize,
            1.55,
            'smoke',
            { colorHex: smokeColor, opacity: smokeOpacity },
          );
          if (engineSeverityHp < 22 && Math.sin(this.simTime * 37) > 0.65) {
            this.lighting.spawnParticle(
              a.x,
              a.y + 0.05,
              a.z,
              Math.sin(this.simTime * 43) * 1.4,
              2.6,
              Math.cos(this.simTime * 41) * 1.4,
              0.7,
              0.38,
              'spark',
            );
          }
        }
      }

      // Subtle tailpipe exhaust puffs & tire rain spray / off-road dust when moving
      const carSpeedAbs = Math.abs(snapshot.car.speed);
      if (!paused && snapshot.car.inCar && carSpeedAbs > 0.2) {
        const cosH = Math.cos(snapshot.car.heading);
        const sinH = Math.sin(snapshot.car.heading);
        const rx = -sinH;
        const rz = cosH;
        const cPos = tileToWorld3D(snapshot.car.x, snapshot.car.y, 0.18);
        if (Math.sin(this.simTime * 16) > 0.88) {
          this.lighting.spawnParticle(
            cPos.x - cosH * 2.15 + rx * 0.45,
            0.28,
            cPos.z - sinH * 2.15 + rz * 0.45,
            -cosH * 0.5,
            0.35,
            -sinH * 0.5,
            0.48,
            0.75,
            'exhaust',
          );
        }
        const skidVal = Math.max(
          snapshot.car.skidIntensity ?? 0,
          Math.abs(snapshot.car.lateralVelocity) > 1.15 ? Math.min(1, Math.abs(snapshot.car.lateralVelocity) / 3.5) : 0,
          snapshot.car.brakeLightsOn && carSpeedAbs > 2.4 ? 0.55 : 0,
        );
        const roadWet = snapshot.car.roadWetness ?? (isRaining ? 0.75 : 0);
        if (skidVal > 0.22 && carSpeedAbs > 1.2) {
          this.tireSmokeTimer -= dt;
          if (this.tireSmokeTimer <= 0) {
            this.tireSmokeTimer = Math.max(0.035, 0.11 - skidVal * 0.065);
            const wetSpray = roadWet > 0.35;
            for (const side of [-0.72, 0.72]) {
              this.lighting.spawnParticle(
                cPos.x - cosH * 1.32 + rx * side,
                0.22,
                cPos.z - sinH * 1.32 + rz * side,
                -cosH * 1.1 + rx * side * 0.35,
                wetSpray ? 1.15 : 0.75,
                -sinH * 1.1 + rz * side * 0.35,
                (wetSpray ? 0.65 : 0.92) * (0.65 + skidVal * 0.6),
                wetSpray ? 0.42 : 0.85,
                wetSpray ? 'spray' : 'smoke',
                {
                  colorHex: wetSpray ? 0xd8ecff : 0xd1d5db,
                  opacity: wetSpray ? 0.24 + skidVal * 0.18 : 0.22 + skidVal * 0.26,
                },
              );
            }
          }
        } else if (carSpeedAbs > 1.8 && Math.sin(this.simTime * 28) > 0.72) {
          const offRoad = snapshot.car.surface === 'grass' || snapshot.car.surface === 'park';
          if (isRaining || offRoad) {
            for (const side of [-0.72, 0.72]) {
              this.lighting.spawnParticle(
                cPos.x - cosH * 1.35 + rx * side,
                0.22,
                cPos.z - sinH * 1.35 + rz * side,
                -cosH * 1.1 + rx * side * 0.4,
                0.95,
                -sinH * 1.1 + rz * side * 0.4,
                isRaining ? 0.65 : 0.78,
                isRaining ? 0.45 : 0.7,
                isRaining ? 'spray' : 'dust',
                isRaining ? { opacity: 0.28 } : { opacity: 0.34 },
              );
            }
          }
        }
      }
    }
    if (this.playerCarRig) {
      setVehicleShadowCasting(this.playerCarRig, !isFpCar);
    }
    if (this.carCockpitRig) {
      if (!isFpCar) {
        this.carCockpitRig.root.visible = false;
      } else {
        let hasTrafficBehind = false;
        if (snapshot.trafficVehicles.length > 0) {
          const bCos = Math.cos(snapshot.car.heading);
          const bSin = Math.sin(snapshot.car.heading);
          for (const tv of snapshot.trafficVehicles) {
            const dx = tv.x - snapshot.car.x;
            const dy = tv.y - snapshot.car.y;
            const behind = -(dx * bCos + dy * bSin);
            const lateral = Math.abs(-dx * bSin + dy * bCos);
            if (behind > 1.8 && behind < 16 && lateral < 2.4) {
              hasTrafficBehind = true;
              break;
            }
          }
        }
        const cityName =
          snapshot.currentContainingCityId === 'vila_aurora'
            ? 'Vila Aurora'
            : snapshot.currentContainingCityId === 'porto_sol'
              ? 'Porto Sol'
              : snapshot.currentContainingCityId === 'serra_verde'
                ? 'Serra Verde'
                : 'Rodovia';
        const clockText = `${String(snapshot.clock.hour).padStart(2, '0')}:${String(snapshot.clock.minute).padStart(2, '0')}`;
        this.carCockpitRig.update(
          snapshot.car,
          snapshot.carFuel,
          snapshot.carHealth,
          snapshot.weather.kind,
          this.simTime,
          true,
          {
            appearance: snapshot.player.appearance,
            lightsOnFactor,
            skyZenithHex: skyMood.zenithColor.getHex(),
            skyHorizonHex: skyMood.horizonColor.getHex(),
            cityName,
            clockText,
            hasTrafficBehind,
            isPortrait: (this.camera.aspect || 1) < 0.85,
          },
        );
      }
    }

    // Update active NPCs with distance+frustum culling (~85m) and IN-PLACE LOD switching (zero thrash!)
    let culledRigs = 0;
    const activeNpcIds = this.activeNpcIdsScratch;
    activeNpcIds.clear();
    const camPos = this.camera.position;
    for (const npc of snapshot.npcs) {
      if (npc.activity === 'at_home') continue;
      if (isShowcase && npc.y > 9.5) {
        const hiddenRig = this.npcRigs.get(npc.id);
        if (hiddenRig) {
          hiddenRig.root.visible = false;
        }
        culledRigs += 1;
        continue;
      }
      activeNpcIds.add(npc.id);
      const npcWorld = tileToWorld3D(npc.x, npc.y, 0);
      const camDx = npcWorld.x - camPos.x;
      const camDz = npcWorld.z - camPos.z;
      const camDistSq = camDx * camDx + camDz * camDz;
      const existingRig = this.npcRigs.get(npc.id);

      this.rigSphereScratch.center.set(npcWorld.x, 0.9, npcWorld.z);
      this.rigSphereScratch.radius = 2.0;
      const inRangeAndFrustum =
        camDistSq <= RIG_CULL_DIST_SQ &&
        (camDistSq < 196 || this.frustum.intersectsSphere(this.rigSphereScratch));
      if (!inRangeAndFrustum) {
        if (existingRig) {
          existingRig.root.visible = false;
        }
        culledRigs += 1;
        continue;
      }

      const cachedNpcApp = this.getCachedNpcAppearance(npc.personaId, npc.appearance, npc.age);
      const npcApp = cachedNpcApp.app;
      const npcKey = cachedNpcApp.key;
      const camDist = Math.sqrt(camDistSq);

      let rig = existingRig;
      const desiredLod: 1 | 2 = rig
        ? rig.lod === 1 && camDist > NPC_LOD2_ENTER_M
          ? 2
          : rig.lod === 2 && camDist < NPC_LOD1_ENTER_M
            ? 1
            : rig.lod
        : camDist < 22.0
          ? 1
          : 2;

      if (!rig || rig.appearanceKey !== npcKey) {
        if (rig) {
          this.scene.remove(rig.root);
          disposeCharacterRig3D(rig);
        }
        // Build sculpted rig once (lod=1 geos) and toggle detail meshes in-place for zero mid-frame thrashing
        rig = createCharacterRig3D(npcApp, this.charAssets ?? undefined, 1);
        setCharacterRigLod(rig, desiredLod);
        this.npcRigs.set(npc.id, rig);
        this.scene.add(rig.root);
      } else if (rig.lod !== desiredLod) {
        setCharacterRigLod(rig, desiredLod);
      }
      rig.root.visible = true;

      const npcPosture: PlayerPosture =
        npc.combatState === 'incapacitated'
          ? 'lying'
          : npc.activity === 'sitting'
            ? 'seated'
            : 'standing';
      const npcElev = this.getGroundElevation(npc.x, npc.y, npcPosture);

      updateCharacterRig3D(rig, {
        x: npc.x,
        y: npc.y,
        groundY: npcElev.groundY,
        seatTopY: npcElev.seatTopY,
        lyingSurfaceY: npcElev.lyingSurfaceY,
        facingAngle: npc.facingAngle,
        lookAngle: npc.lookAngle,
        stridePhase: npc.stridePhase,
        strideAmplitude: npc.strideAmplitude,
        bodyLean: npc.bodyLean,
        lateralLean: npc.lateralLean,
        posture: npcPosture,
        hasUmbrella: isRaining && npc.activity !== 'talking' && !isUnderExteriorCanopy(npcWorld.x, npcWorld.z),
        socialCue: npc.socialCue,
        simTime: this.simTime,
      });
    }
    for (const [id, rig] of this.npcRigs.entries()) {
      if (!activeNpcIds.has(id)) {
        this.scene.remove(rig.root);
        disposeCharacterRig3D(rig);
        this.npcRigs.delete(id);
      }
    }

    // Update dynamic NPC traffic vehicles with distance+frustum culling (~85m) & clean GPU disposal
    let emitTrafficSmokeThisFrame = false;
    if (!paused) {
      this.trafficSmokeTimer -= dt;
      if (this.trafficSmokeTimer <= 0) {
        this.trafficSmokeTimer = 0.22;
        emitTrafficSmokeThisFrame = true;
      }
    }
    const activeTrafficIds = this.activeTrafficIdsScratch;
    activeTrafficIds.clear();
    for (const tv of snapshot.trafficVehicles) {
      activeTrafficIds.add(tv.id);
      const tvWorld = tileToWorld3D(tv.x, tv.y, 0);
      const tvDx = tvWorld.x - camPos.x;
      const tvDz = tvWorld.z - camPos.z;
      const tvDistSq = tvDx * tvDx + tvDz * tvDz;
      let entry = this.trafficRigs.get(tv.id);

      this.rigSphereScratch.center.set(tvWorld.x, 1.0, tvWorld.z);
      this.rigSphereScratch.radius = 3.8;
      const tvInRangeAndFrustum =
        tvDistSq <= RIG_CULL_DIST_SQ &&
        (tvDistSq < 324 || this.frustum.intersectsSphere(this.rigSphereScratch));
      if (!tvInRangeAndFrustum) {
        if (entry) {
          entry.rig.root.visible = false;
        }
        if (!paused) {
          this.skidPool?.breakVehicle(`tv:${tv.id}`);
        }
        culledRigs += 1;
        continue;
      }

      if (!entry || entry.kind !== tv.kind) {
        if (entry) {
          this.scene.remove(entry.rig.root);
          disposeVehicleRig3D(entry.rig);
        }
        const tvCityPrefix = cityIdToPlatePrefix(getCityAtTile(Math.round(tv.x), Math.round(tv.y)).id);
        const rig = createVehicleRig3D(tv.kind, tv.color, this.vehicleAssets ?? undefined, {
          plateKey: `traffic:${tv.id}`,
          cityPrefix: tvCityPrefix,
        });
        entry = { kind: tv.kind, rig };
        this.trafficRigs.set(tv.id, entry);
        this.scene.add(rig.root);
      }
      entry.rig.root.visible = true;
      setVehicleRigLod(
        entry.rig,
        resolveVehicleLod(entry.rig.lod, Math.sqrt(tvDistSq), false, tv.health ?? 100),
      );
      setVehicleShadowCasting(entry.rig, tvDistSq <= PARKED_CAR_SHADOW_DIST_SQ);

      const driverApp = this.getCachedNpcAppearance(
        tv.driverPersonaId,
        {
          skinHex: tv.driverAppearance.skinHex,
          hairHex: tv.driverAppearance.hairHex,
          shirtHex: tv.driverAppearance.shirtHex,
          pantsHex: 0x334155,
          accentHex: 0xe2e8f0,
        },
        30,
      ).app;
      setVehicleDriverAppearance(entry.rig, driverApp, this.charAssets ?? undefined);
      updateVehicleRig3D(entry.rig, {
        x: tv.x,
        y: tv.y,
        groundY: this.getVehicleGroundY(tv.x, tv.y),
        heading: tv.heading,
        steeringAngle: tv.steeringAngle,
        wheelSpinPhase: tv.wheelSpinPhase,
        pitch: tv.pitch,
        roll: tv.roll,
        headlightsOn: tv.headlightsOn,
        brakeLightsOn: tv.brakeLightsOn,
        reverseLightsOn: false,
        hasDriver: true,
        headlightNightFactor,
        carHealth: tv.health,
        damageZones: tv.damageZones,
        hazardLightsOn: tv.hazardLightsOn,
        turnSignal: tv.turnSignal,
        isCrashed: tv.isCrashed,
        simTime: this.simTime,
        sharedAssets: this.vehicleAssets,
      });

      // Emit wreck/engine hood smoke from crashed or severely damaged traffic cars (once per frame interval)
      if (emitTrafficSmokeThisFrame && (tv.isCrashed || (tv.health ?? 100) < 48)) {
        const a = entry.rig.hoodWorldAnchor;
        this.lighting.spawnParticle(
          a.x + Math.sin(this.simTime * 9 + a.z) * 0.14,
          a.y,
          a.z + Math.cos(this.simTime * 11 + a.x) * 0.14,
          0.12,
          1.15,
          0.08,
          tv.isCrashed ? 1.4 : 1.05,
          1.4,
          'smoke',
          { colorHex: (tv.health ?? 100) < 25 ? 0x222730 : 0x64748b, opacity: 0.52 },
        );
      }

      // Emit continuous skid ribbons for braking/skidding traffic vehicles
      if (!paused && this.skidPool) {
        const tvSkid = tv.skidIntensity ?? 0;
        const tvSpec = VEHICLE_SPECS[tv.kind];
        if (tvSkid > 0.15) {
          const tCos = Math.cos(tv.heading);
          const tSin = Math.sin(tv.heading);
          const tRx = -tSin;
          const tRz = tCos;
          const tPos = tileToWorld3D(tv.x, tv.y, 0);
          const tTrack = tvSpec.width * 0.5 - tvSpec.tireWidth * 0.5;
          const tWet = snapshot.car.roadWetness ?? (isRaining ? 0.75 : 0);
          for (const side of [-1, 1] as const) {
            const wx = tPos.x + tCos * tvSpec.rearAxleX + tRx * side * tTrack;
            const wz = tPos.z + tSin * tvSpec.rearAxleX + tRz * side * tTrack;
            const wTilePos = world3DToTile(wx, wz);
            const wTile = this.getTileKindAt(wTilePos.tx, wTilePos.ty);
            this.skidPool.emitWheelSample(
              `tv:${tv.id}:${side < 0 ? 'RL' : 'RR'}`,
              wx,
              getSkidRibbonGroundY(wTile),
              wz,
              tvSpec.tireWidth,
              getSkidSurfaceFromTile(wTile, 'road'),
              tWet,
              tvSkid,
              paused,
              tv.heading,
            );
          }
        } else {
          this.skidPool.breakVehicle(`tv:${tv.id}`);
        }
      }
    }
    for (const [id, entry] of this.trafficRigs.entries()) {
      if (!activeTrafficIds.has(id)) {
        this.skidPool?.breakVehicle(`tv:${id}`);
        this.scene.remove(entry.rig.root);
        disposeVehicleRig3D(entry.rig);
        this.trafficRigs.delete(id);
      }
    }

    // Update buildings (keep roofs ON and no cutaway during golden-hour showcase!)
    updateBuildingsState(allBuildings, {
      activeBuildingId: isShowcase ? null : snapshot.player.currentBuildingId,
      isIsometric: !isShowcase && effectiveMode === 'isometric',
      openDoors: this.openDoorsSet,
      lockedDoors: this.lockedDoorsSet,
      litRooms: this.litRoomsSet,
      closedCurtains: this.closedCurtainsSet,
      openWindows: this.openWindowsSet,
      lightsOnFactor,
      dt,
    });

    updateStreetscapeAtmosphere(
      allStreetscapes,
      snapshot.clock.elapsedMinutes,
      this.simTime,
      lightsOnFactor,
    );

    syncBrokenProps3D(
      allStreetscapes,
      snapshot.brokenProps,
      this.lighting,
      this.simTime,
      paused,
    );

    // Fire rich proportional directional shake, bounded hit-stop, shards & spark bursts ONCE per collision!
    let firedCollisionEvent = false;
    for (const ev of snapshot.collisionEvents) {
      if (!this.seenCollisionIds.has(ev.id)) {
        this.seenCollisionIds.add(ev.id);
        this.seenCollisionIdQueue.push(ev.id);
        while (this.seenCollisionIdQueue.length > MAX_SEEN_COLLISION_IDS) {
          const oldest = this.seenCollisionIdQueue.shift();
          if (oldest !== undefined) this.seenCollisionIds.delete(oldest);
        }
        const impIntensity =
          typeof ev.impulseMagnitude === 'number' && Number.isFinite(ev.impulseMagnitude)
            ? Math.min(1.35, Math.max(0.28, ev.impulseMagnitude / 4.2))
            : Math.min(1.35, ev.magnitude / 6.0);
        this.triggerImpactEffect(ev.x, ev.y, impIntensity, ev);
        firedCollisionEvent = true;
      }
    }
    // Safety fallback ONLY when NO unseen CollisionFeedbackEvent fired (eliminates double-trigger!)
    if (
      !firedCollisionEvent &&
      this.lastCarHealth !== null &&
      snapshot.carHealth < this.lastCarHealth - 1.5 &&
      Math.abs(snapshot.car.speed) > 0.35
    ) {
      const dmg = this.lastCarHealth - snapshot.carHealth;
      this.triggerImpactEffect(snapshot.car.x, snapshot.car.y, Math.min(1.15, 0.35 + dmg * 0.06));
    }
    this.lastCarHealth = snapshot.carHealth;

    // Emit continuous 4-wheel surface-aware tire skid ribbons for the player car (frozen when paused!)
    if (this.skidPool) {
      if (!paused && snapshot.car.inCar) {
        const pSpec = VEHICLE_SPECS[this.currentVehicleTierId] ?? VEHICLE_SPECS.compact_sedan;
        const cosH = Math.cos(snapshot.car.heading);
        const sinH = Math.sin(snapshot.car.heading);
        const rx = -sinH;
        const rz = cosH;
        const cPos = tileToWorld3D(snapshot.car.x, snapshot.car.y, 0);
        const trackHalf = pSpec.width * 0.5 - pSpec.tireWidth * 0.5;
        const carSkid = snapshot.car.skidIntensity ?? 0;
        const fallbackSkid = Math.max(
          carSkid,
          snapshot.car.handbrakeActive && Math.abs(snapshot.car.speed) > 0.6
            ? 0.78
            : snapshot.car.brakeLightsOn && Math.abs(snapshot.car.speed) > 1.8
              ? 0.65
              : Math.abs(snapshot.car.lateralVelocity) > 0.95
                ? Math.min(1, Math.abs(snapshot.car.lateralVelocity) / 2.6)
                : 0,
        );
        const globalWet = snapshot.car.roadWetness ?? (isRaining ? 0.75 : 0);
        const wheelsCfg = [
          { key: 'player:FL', ax: pSpec.frontAxleX, side: -1, idx: 0 },
          { key: 'player:FR', ax: pSpec.frontAxleX, side: 1, idx: 1 },
          { key: 'player:RL', ax: pSpec.rearAxleX, side: -1, idx: 2 },
          { key: 'player:RR', ax: pSpec.rearAxleX, side: 1, idx: 3 },
        ] as const;
        for (const wc of wheelsCfg) {
          const wt = snapshot.car.wheels?.[wc.idx];
          // Use max of per-wheel and sub-step car peak so 1-frame handbrake stops never mask skid ribbons
          const wSkid = Math.max(
            wt ? wt.skidIntensity : 0,
            wc.idx >= 2 ? fallbackSkid : fallbackSkid * 0.65,
          );
          const wx = cPos.x + cosH * wc.ax + rx * wc.side * trackHalf;
          const wz = cPos.z + sinH * wc.ax + rz * wc.side * trackHalf;
          const wTilePos = world3DToTile(wx, wz);
          const wTile = this.getTileKindAt(wTilePos.tx, wTilePos.ty);
          const wY = getSkidRibbonGroundY(wTile);
          const wSurface = getSkidSurfaceFromTile(
            wTile,
            wt ? wt.contactSurface : snapshot.car.surface,
          );
          // Anchor previous car frame when slip spikes abruptly so even a 1-frame brake/handbrake leaves rubber
          if (
            wSkid >= 0.25 &&
            !this.skidPool.hasActiveWheel(wc.key) &&
            this.prevPlayerCarPose.active
          ) {
            const pCos = Math.cos(this.prevPlayerCarPose.heading);
            const pSin = Math.sin(this.prevPlayerCarPose.heading);
            const pRx = -pSin;
            const pRz = pCos;
            const prevCenter = tileToWorld3D(this.prevPlayerCarPose.x, this.prevPlayerCarPose.y, 0);
            const px = prevCenter.x + pCos * wc.ax + pRx * wc.side * trackHalf;
            const pz = prevCenter.z + pSin * wc.ax + pRz * wc.side * trackHalf;
            const pTilePos = world3DToTile(px, pz);
            const pTile = this.getTileKindAt(pTilePos.tx, pTilePos.ty);
            this.skidPool.emitWheelSample(
              wc.key,
              px,
              getSkidRibbonGroundY(pTile),
              pz,
              pSpec.tireWidth,
              getSkidSurfaceFromTile(pTile, wSurface),
              globalWet,
              wSkid,
              paused,
              this.prevPlayerCarPose.heading,
            );
          }
          this.skidPool.emitWheelSample(
            wc.key,
            wx,
            wY,
            wz,
            pSpec.tireWidth,
            wSurface,
            globalWet,
            wSkid,
            paused,
            snapshot.car.heading,
          );
        }
        this.prevPlayerCarPose.x = snapshot.car.x;
        this.prevPlayerCarPose.y = snapshot.car.y;
        this.prevPlayerCarPose.heading = snapshot.car.heading;
        this.prevPlayerCarPose.active = true;
      } else if (!paused) {
        this.prevPlayerCarPose.active = false;
        this.skidPool.breakVehicle('player');
      }
      this.skidPool.update(dt, paused);
    }

    // GPU foliage wind sway & river water normal scrolling (gentle breeze in menu showcase; frozen when paused)
    const envWindTime = isShowcase ? this.simTime + this.menuShowcaseElapsed * 0.5 : this.simTime;
    this.matLib.setWindTime(envWindTime);
    if (!paused) {
      this.matLib.updateWaterScroll(envWindTime);
    }
    // Cull off-screen active chunks, regional 4x4 RoadRibbons3D sectors, distant parked car shadows & ocean
    let visibleChunks = 0;
    const camX = this.camera.position.x;
    const camZ = this.camera.position.z;
    for (const c of this.chunkCache.values()) {
      if (!c.inActiveWindow) {
        c.group.visible = false;
        continue;
      }
      const distSqToCenter = (c.centerX - camX) ** 2 + (c.centerZ - camZ) ** 2;
      // Keep nearby behind-camera chunks alive (< 40m) so their roofs/trees cast crisp forward shadows
      const vis = distSqToCenter < 1600 || this.frustum.intersectsBox(c.bounds);
      c.group.visible = vis;
      if (vis) {
        visibleChunks += 1;
        for (let pi = 0; pi < c.parkedCars.length; pi += 1) {
          const pv = c.parkedCars[pi]!;
          const pdx = pv.root.position.x - camX;
          const pdz = pv.root.position.z - camZ;
          const pDistSq = pdx * pdx + pdz * pdz;
          this.rigSphereScratch.center.set(pv.root.position.x, 1.0, pv.root.position.z);
          this.rigSphereScratch.radius = 3.8;
          const pvVisible =
            pDistSq <= RIG_CULL_DIST_SQ &&
            (pDistSq < 324 || this.frustum.intersectsSphere(this.rigSphereScratch));
          pv.root.visible = pvVisible;
          if (pvVisible) {
            setVehicleShadowCasting(pv, pDistSq <= PARKED_CAR_SHADOW_DIST_SQ);
          } else {
            culledRigs += 1;
          }
        }
      } else {
        culledRigs += c.parkedCars.length;
      }
    }
    this.lastVisibleChunks = visibleChunks;
    this.lastCulledRigs = culledRigs;

    if (this.roadSystem) {
      for (let si = 0; si < this.roadSystem.sectors.length; si += 1) {
        const sector = this.roadSystem.sectors[si]!;
        sector.group.visible = this.frustum.intersectsBox(sector.bounds);
      }
    }

    const oceanCulled = shouldCullCoastalOcean(this.camera.position, this.frustum);
    this.lastOceanCulled = oceanCulled;
    if (this.coastalOcean) {
      this.coastalOcean.group.visible = !oceanCulled;
      if (!oceanCulled) {
        this.coastalOcean.update(
          isShowcase ? Math.min(0.05, Math.max(0.001, rawDt)) : dt,
          isShowcase ? false : paused,
          skyMood,
          renderWeatherKind,
          this.lighting.getLightningFlash(),
        );
      }
    }

    // Demand-driven controlled shadow map cadence (0 Hz idle/paused, <=1 Hz + >=8 frames menu, 20-30 Hz moving)
    const sunKey = this.lighting.getSunShadowKey();
    const sunBucketChanged = sunKey !== this.lastSunShadowKey;
    const cutawayKey = `${activeBuildingId ?? ''}:${effectiveMode}:${snapshot.openDoors.length}:${snapshot.lockedDoors.length}`;
    if (cutawayKey !== this.lastCutawayKey) {
      this.lastCutawayKey = cutawayKey;
      this.shadowForceDirty = true;
    }
    const entityMoved =
      !Number.isFinite(this.lastShadowPlayerX) ||
      Math.hypot(snapshot.player.x - this.lastShadowPlayerX, snapshot.player.y - this.lastShadowPlayerY) > 0.025 ||
      Math.hypot(snapshot.car.x - this.lastShadowCarX, snapshot.car.y - this.lastShadowCarY) > 0.025 ||
      Math.abs(snapshot.car.heading - this.lastShadowCarH) > 0.02 ||
      npcHash !== this.lastShadowNpcHash ||
      trafficHash !== this.lastShadowTrafficHash;

    const shadowUpdated = shouldUpdateShadowMap({
      paused,
      isShowcase,
      isMoving: entityMoved,
      isMobile: this.isMobileViewport,
      forceDirty: this.shadowForceDirty,
      sunBucketChanged,
      timeSinceLastShadowMs: frameNowMs - this.lastShadowTimeMs,
      framesSinceLastShadow: this.framesSinceLastShadow,
    });
    if (shadowUpdated) {
      this.renderer.shadowMap.needsUpdate = true;
      this.lastShadowTimeMs = frameNowMs;
      this.framesSinceLastShadow = 0;
      this.shadowForceDirty = false;
      this.lastSunShadowKey = sunKey;
      this.lastShadowPlayerX = snapshot.player.x;
      this.lastShadowPlayerY = snapshot.player.y;
      this.lastShadowCarX = snapshot.car.x;
      this.lastShadowCarY = snapshot.car.y;
      this.lastShadowCarH = snapshot.car.heading;
      this.lastShadowNpcHash = npcHash;
      this.lastShadowTrafficHash = trafficHash;
      this.shadowRate.record(frameNowMs);
    } else {
      this.framesSinceLastShadow += 1;
    }

    // Sync viewmodel lighting + FOV and render via EffectComposer (selective bloom + ACES + 1P hands)
    const hasFpHands = Boolean(
      this.viewmodelScene &&
      this.viewmodelCamera &&
      this.playerFpHands?.root.visible,
    );
    if (hasFpHands && this.viewmodelCamera) {
      if (Math.abs(this.viewmodelCamera.fov - this.camera.fov) > 0.05) {
        this.viewmodelCamera.fov = this.camera.fov;
        this.viewmodelCamera.updateProjectionMatrix();
      }
      if (this.vmHemiLight && this.vmAmbientLight && this.vmSunLight) {
        this.vmHemiLight.color.copy(this.lighting.hemiLight.color);
        this.vmHemiLight.groundColor.copy(this.lighting.hemiLight.groundColor);
        this.vmHemiLight.intensity = this.lighting.hemiLight.intensity;
        this.vmAmbientLight.color.copy(this.lighting.ambientFloor.color);
        this.vmAmbientLight.intensity = this.lighting.ambientFloor.intensity + 0.08;
        this.vmSunLight.color.copy(this.lighting.sunLight.color);
        this.vmSunLight.intensity = Math.max(0.35, this.lighting.sunLight.intensity * 0.85);
        this.vmSunDir
          .copy(this.lighting.sunLight.position)
          .sub(this.lighting.sunLight.target.position)
          .normalize();
        this.vmInvCamQuat.copy(this.camera.quaternion).invert();
        this.vmSunDir.applyQuaternion(this.vmInvCamQuat);
        this.vmSunLight.position.set(
          this.vmSunDir.x * 2 + 0.6,
          Math.max(0.5, this.vmSunDir.y * 2 + 1.0),
          this.vmSunDir.z * 2 + 1.2,
        );
      }
    }

    // Target-matched dual-regime shader prewarm (Day 0/0 + Night N/2 inside ACTUAL composer target + mirror target)
    if (!this.warmupDone && typeof this.renderer.compile === 'function') {
      const savedVis: Array<{ obj: THREE.Object3D; vis: boolean }> = [];
      const revealTemp = (obj: THREE.Object3D | null | undefined) => {
        if (!obj || obj.visible) return;
        savedVis.push({ obj, vis: obj.visible });
        obj.visible = true;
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
      const addPrewarmMat = (mat: THREE.Material | null | undefined, instanced = false) => {
        if (!mat) return;
        if (instanced) {
          const im = new THREE.InstancedMesh(dummyTriGeo, mat, 1);
          im.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, -200, 0));
          im.frustumCulled = false;
          prewarmGroup.add(im);
        } else {
          const m = new THREE.Mesh(dummyTriGeo, mat);
          m.frustumCulled = false;
          prewarmGroup.add(m);
        }
      };
      const prevRT = this.renderer.getRenderTarget();
      let restoreDayNight: (() => void) | null = null;
      try {
        if (this.matLib) {
          addPrewarmMat(this.matLib.untexturedVertexColor);
          addPrewarmMat(this.matLib.grass);
          addPrewarmMat(this.matLib.gravelShoulder);
          addPrewarmMat(this.matLib.water);
          addPrewarmMat(this.matLib.foliageOpaque, true);
          addPrewarmMat(this.matLib.foliageBlossom, true);
          addPrewarmMat(this.matLib.barkOak, true);
          addPrewarmMat(this.matLib.barkBirch, true);
          addPrewarmMat(this.matLib.streetLightBulb);
          addPrewarmMat(this.matLib.streetLightSpill, true);
          addPrewarmMat(this.matLib.busStopGlass);
          addPrewarmMat(this.matLib.glassArchitectural);
          addPrewarmMat(this.matLib.brushedMetal);
          addPrewarmMat(this.matLib.ironDark);
          addPrewarmMat(this.matLib.darkTrim);
          addPrewarmMat(this.matLib.stoneTrim);
          addPrewarmMat(this.matLib.woodTrim);
          addPrewarmMat(this.matLib.drywall);
          addPrewarmMat(this.matLib.getTrafficSignMaterial(true), true);
          addPrewarmMat(this.matLib.getBusStopSignMaterial());
          addPrewarmMat(this.matLib.getAtmScreenMaterial());
          addPrewarmMat(this.matLib.getVendingFrontMaterial());
          addPrewarmMat(this.matLib.getFuelPumpScreenMaterial());
        }
        if (this.vehicleAssets) {
          addPrewarmMat(this.vehicleAssets.glassMat);
          addPrewarmMat(this.vehicleAssets.chromeMat);
          addPrewarmMat(this.vehicleAssets.lod1DarkMat);
          addPrewarmMat(this.vehicleAssets.lod1LightsMat);
          addPrewarmMat(this.vehicleAssets.tireMat);
          addPrewarmMat(this.vehicleAssets.cargoMat);
        }
        if (this.charAssets) {
          addPrewarmMat(this.charAssets.lod2BodyMat);
        }
        this.scene.add(prewarmGroup);

        if (this.playerCarRig) {
          revealTemp(this.playerCarRig.scuffLeftMesh);
          revealTemp(this.playerCarRig.scuffRightMesh);
          revealTemp(this.playerCarRig.scuffFrontMesh);
          revealTemp(this.playerCarRig.scuffRearMesh);
          revealTemp(this.playerCarRig.scuffHoodMesh);
          revealTemp(this.playerCarRig.scuffRoofMesh);
          revealTemp(this.playerCarRig.crackMesh);
          revealTemp(this.playerCarRig.headlightBeamGroup);
        }
        if (this.carCockpitRig) {
          revealTemp(this.carCockpitRig.root);
        }
        if (this.lighting) {
          this.lighting.wetWeather.group.traverse((child) => {
            if (!child.visible) revealTemp(child);
          });
          this.lighting.particles.group.traverse((child) => {
            if (!child.visible) revealTemp(child);
          });
        }
        for (const s of this.allStreetscapesScratch) {
          for (const m of s.streetLightSpillMeshes) revealTemp(m);
        }
        for (const b of this.allBuildingsScratch) {
          for (const m of b.sconceSpillMeshes) revealTemp(m);
          revealTemp(b.interiorLightSpillMesh);
          revealTemp(b.interiorGroup);
        }

        const composerTarget = this.postProcessing?.getComposerTarget() ?? null;
        this.renderer.setRenderTarget(composerTarget);

        // Compile Regime A: Daytime clear (0 Point / 0 Spot)
        restoreDayNight = this.lighting?.setPrewarmLightingRegime(false) ?? null;
        this.renderer.compile(this.scene, this.camera);
        restoreDayNight?.();
        restoreDayNight = null;

        // Compile Regime B: Night/Rain/Storm/LitInterior/Headlights (N Point / 2 Spot)
        restoreDayNight = this.lighting?.setPrewarmLightingRegime(true) ?? null;
        this.renderer.compile(this.scene, this.camera);
        restoreDayNight?.();
        restoreDayNight = null;

        // Prewarm rear-view mirror target shader set if medium/high
        if (this.graphicsQuality !== 'low' && this.ensureMirrorTarget() && this.mirrorState.rt && this.mirrorState.cam) {
          this.renderer.setRenderTarget(this.mirrorState.rt);
          this.renderer.compile(this.scene, this.mirrorState.cam);
        }
      } catch {
        // Ignore headless/stub renderer compile failures
      } finally {
        restoreDayNight?.();
        this.renderer.setRenderTarget(prevRT);
        this.scene.remove(prewarmGroup);
        dummyTriGeo.dispose();
        for (let i = savedVis.length - 1; i >= 0; i -= 1) {
          const entry = savedVis[i]!;
          entry.obj.visible = entry.vis;
        }
      }
      this.warmupDone = true;
    }

    const updateMs = (typeof performance !== 'undefined' ? performance.now() : 0) - updateT0;
    this.phaseTimings.updateMs = Number(updateMs.toFixed(2));

    // Render live throttled 256x64 rear-view mirror reflection on medium/high (70m far, layer 0, LOD1 vehicles!)
    let mirrorUpdated = false;
    let mirrorCalls = 0;
    let mirrorTris = 0;
    const mirrorT0 = typeof performance !== 'undefined' ? performance.now() : 0;
    if (isFpCar && !this.mirrorWasFpCar) {
      this.mirrorDirty = true;
    }
    this.mirrorWasFpCar = isFpCar;
    if (isFpCar && this.carCockpitRig && this.playerCarRig && this.renderer && this.scene) {
      const mirrorKey = `${Math.round(snapshot.car.x * 40)},${Math.round(snapshot.car.y * 40)},${Math.round(snapshot.car.heading * 60)},${renderWeatherKind},${Math.round(lightsOnFactor * 10)},${trafficHash}`;
      const mirrorStationary =
        mirrorKey === this.lastMirrorKey && Math.abs(snapshot.car.speed) < 0.02;
      const shouldUpdateMirror = shouldRenderRearMirrorPass({
        quality: this.graphicsQuality,
        isFpCar,
        paused,
        frameIndex: this.mirrorFrameCounter,
        dirty: this.mirrorDirty,
        stationary: mirrorStationary,
      });
      this.mirrorFrameCounter += 1;
      if (shouldUpdateMirror && this.ensureMirrorTarget()) {
        const beforeMirrorTris = this.renderer.info.render.triangles;
        const res = executeRearMirrorPass({
          state: this.mirrorState,
          renderer: this.renderer,
          scene: this.scene,
          playerCarRig: this.playerCarRig,
          carCockpitRig: this.carCockpitRig,
          chunkCache: this.chunkCache,
          trafficRigs: this.trafficRigs,
          npcRigs: this.npcRigs,
        });
        mirrorUpdated = res.updated;
        mirrorCalls = res.mirrorCalls;
        mirrorTris = Math.max(0, this.renderer.info.render.triangles - beforeMirrorTris);
        if (res.updated) {
          this.mirrorDirty = false;
          this.lastMirrorKey = mirrorKey;
          this.mirrorRate.record(frameNowMs);
        }
      }
    }
    const mirrorMs = (typeof performance !== 'undefined' ? performance.now() : 0) - mirrorT0;
    this.phaseTimings.mirrorMs = Number(mirrorMs.toFixed(2));
    this.lastMirrorCalls = mirrorCalls;
    this.lastMirrorTris = mirrorTris;
    this.lastMirrorUpdated = mirrorUpdated;

    const usingComposer = Boolean(this.postProcessing?.isUsingComposer());
    this.lastRenderPassesPerFrame =
      1 +
      (shadowUpdated ? 1 : 0) +
      (mirrorUpdated ? 1 : 0) +
      (hasFpHands ? 1 : 0) +
      (usingComposer ? 1 : 0);

    const prevTex = this.renderer.info.memory.textures;
    const prevGeom = this.renderer.info.memory.geometries;
    const mainT0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const beforeMainCalls = this.renderer.info.render.calls;
    const beforeMainTris = this.renderer.info.render.triangles;
    this.frameShadowCalls = 0;
    this.frameShadowTris = 0;
    if (this.postProcessing) {
      this.postProcessing.render(hasFpHands);
    } else if (hasFpHands && this.viewmodelScene && this.viewmodelCamera) {
      this.renderer.autoClear = false;
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.renderer.clearDepth();
      this.renderer.render(this.viewmodelScene, this.viewmodelCamera);
      this.renderer.autoClear = true;
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    const mainRenderMs = (typeof performance !== 'undefined' ? performance.now() : 0) - mainT0;
    this.phaseTimings.mainRenderMs = Number(mainRenderMs.toFixed(2));
    const mainAndShadowCalls = Math.max(0, this.renderer.info.render.calls - beforeMainCalls);
    const mainAndShadowTris = Math.max(0, this.renderer.info.render.triangles - beforeMainTris);
    const shadowCalls = this.frameShadowCalls;
    const shadowTris = this.frameShadowTris;
    this.lastMainCalls = Math.max(0, mainAndShadowCalls - shadowCalls);
    this.lastShadowCalls = shadowCalls;
    this.lastMainTris = Math.max(0, mainAndShadowTris - shadowTris);
    this.lastShadowTris = shadowTris;
    this.lastShadowUpdated = shadowUpdated;
    this.prevFrameTexCount = prevTex;
    this.prevFrameGeomCount = prevGeom;
    this.prevFrameRecorded = true;

    this.resizeDirty = false;
    this.lastVisualStateSig = visualStateSig;
    this.lastCamSig = camSig;
  }

  public destroy(): void {
    this.mounted = false;
    this.menuShowcaseMode = false;
    this.menuShowcaseElapsed = 0;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.playerRig) {
      this.scene?.remove(this.playerRig.root);
      disposeCharacterRig3D(this.playerRig);
      this.playerRig = null;
    }
    if (this.playerFpHands) {
      this.viewmodelCamera?.remove(this.playerFpHands.root);
      this.camera?.remove(this.playerFpHands.root);
      this.playerFpHands.dispose();
      this.playerFpHands = null;
    }
    for (const rig of this.npcRigs.values()) {
      this.scene?.remove(rig.root);
      disposeCharacterRig3D(rig);
    }
    this.npcRigs.clear();
    for (const entry of this.trafficRigs.values()) {
      this.scene?.remove(entry.rig.root);
      disposeVehicleRig3D(entry.rig);
    }
    this.trafficRigs.clear();
    if (this.playerCarRig) {
      if (this.carCockpitRig) {
        this.playerCarRig.root.remove(this.carCockpitRig.root);
      }
      this.scene?.remove(this.playerCarRig.root);
      disposeVehicleRig3D(this.playerCarRig);
      this.playerCarRig = null;
    }
    this.disposeMirrorTarget();
    this.carCockpitRig?.dispose();
    this.carCockpitRig = null;
    for (const entry of this.chunkCache.values()) {
      for (const car of entry.parkedCars) {
        entry.group.remove(car.root);
        disposeVehicleRig3D(car);
      }
      this.chunkGroup?.remove(entry.group);
      disposeGroup(entry.group);
    }
    this.chunkCache.clear();
    this.loadedChunksByKey.clear();
    if (this.horizonGroup) {
      this.scene?.remove(this.horizonGroup);
      disposeGroup(this.horizonGroup);
      this.horizonGroup = null;
    }
    if (this.roadSystem) {
      this.scene?.remove(this.roadSystem.group);
      disposeGroup(this.roadSystem.group);
      this.roadSystem = null;
    }
    if (this.coastalOcean) {
      this.scene?.remove(this.coastalOcean.group);
      this.coastalOcean.dispose();
      this.coastalOcean = null;
    }
    if (this.skidPool) {
      this.skidPool.dispose(this.scene);
      this.skidPool = null;
    }
    this.postProcessing?.dispose();
    this.postProcessing = null;
    this.lighting?.dispose(this.viewmodelScene);
    this.lighting = null;
    if (this.renderer) {
      this.unbindEvents(this.renderer.domElement);
      this.renderer.dispose();
      this.renderer = null;
    }
    disposeBuildingSharedCaches();
    disposeStreetscapeSharedCaches();
    disposeFurnitureSharedGeos();
    this.matLib?.dispose();
    this.charAssets?.dispose();
    this.charAssets = null;
    this.vehicleAssets?.dispose();
    this.vehicleAssets = null;
    this.viewmodelScene = null;
    this.viewmodelCamera = null;
    this.vmSunLight = null;
    this.vmHemiLight = null;
    this.vmAmbientLight = null;
    this.scene = null;
    this.camera = null;
    this.npcAppearanceCache.clear();
    this.frameMsRing.clear();
    this.frameShadowCalls = 0;
    this.frameShadowTris = 0;
    this.maxFrameInfo = null;
    this.prevFrameRecorded = false;
    this.shadowRate.clear();
    this.mirrorRate.clear();
  }
}
