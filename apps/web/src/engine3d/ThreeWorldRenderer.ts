import * as THREE from 'three';
import {
  Chunk,
  CollisionFeedbackEvent,
  GameSnapshot,
  GameSpeed,
  ParkedVehicleKind,
  PlayerPosture,
  TileKind,
  TrafficSliceTelemetrySample,
  VehicleTierId,
  getFixedWorld,
} from '@precious/core';
import { type AudioSceneContext, type AudioSignalMetrics } from '../audio/types';
import {
  type AssetLoader3D,
  disposeNonSharedObjectResources,
  getSharedAssetLoader3D,
} from './assetLoader3d';
import {
  BuiltBuilding3D,
  InteriorLightAnchor,
  isUnderExteriorCanopy,
  updateBuildingsState,
} from './buildingBuilder';
import {
  CameraController,
  resolveModeVerticalFov,
} from './cameraController';
import { type CharacterAssetLibrary3D } from './characterAssets';
import {
  CharacterRig3D,
  FirstPersonHandsRig,
  createCharacterRig3D,
  createFirstPersonHandsRig,
  disposeCharacterRig3D,
  getAppearanceKey,
  updateCharacterRig3D,
} from './characterBuilder3d';
import { type CoastalOcean3D } from './coastalOcean3d';
import { type LightingAtmosphere3D } from './lightingAtmosphere3d';
import { disposeSharedPortraitStudio3D } from './portraitStudio3d';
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
  type PostProcessing3D,
  resolveGraphicsQualityBloomConfig,
} from './postProcessing3d';
import { type BuiltRoadSystem } from './roadRibbonBuilder3d';
import {
  BuiltChunkStreetscape,
  syncBrokenProps3D,
  updateStreetscapeAtmosphere,
} from './streetscapeBuilder3d';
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
  PerfDebugInfo,
  PerfPhaseTimingMs,
  PerfRingBuffer,
  RollingRateCounter,
  ShadowMapDiagInfo,
  numericHashStep,
  setObjectLayerRecursive,
  shouldEmitCameraChange,
  shouldSkipPausedRender,
} from './perfScheduler';
import {
  RearMirrorPassState,
  createRearMirrorPassState,
  disposeRearMirrorTarget,
  ensureRearMirrorTarget,
  executeRearMirrorPass,
} from './rearMirrorPass3d';
import { prewarmSceneShaders } from './sceneBreakdown3d';
import { CameraMode, CameraPreferences, ThreeWorldRendererCallbacks } from './types';
import { type SkidMarkRibbonPool } from './skidMarks3d';
import { type VehicleAssetLibrary3D } from './vehicleAssets3d';
import {
  CarCockpitRig3D,
  VehicleRig3D,
  disposeVehicleRig3D,
} from './vehicleBuilder3d';
import { computeWiperSweepState, shouldRenderRearMirrorPass } from './cockpitRig3d';
import { TILE_WORLD_SIZE, tileToWorld3D } from './worldCoords';
import { type WorldMaterialLibrary3D } from './worldMaterials';
import {
  disposeWorldScene3D,
  mountWorldScene3D,
  syncViewmodelLights3D,
} from './rendererLifecycle3d';
import {
  NpcAppearanceCacheEntry,
  PlayerCarEffectTimers,
  collectActiveSceneLightsAndLists,
  cullChunksSectorsAndOcean3D,
  syncActiveNpcs3D,
  syncPlayerCarRig3D,
  syncPlayerSkidRibbons3D,
  syncTrafficVehicles3D,
  updateCockpitRigState3D,
} from './entitySync3d';
import {
  RendererInputState,
  bindRendererInput,
  clearRendererPointers,
  createRendererInputState,
  mapScreenVectorToWorld,
} from './rendererInput3d';
import {
  CollisionDedupState,
  ShadowScheduleState,
  buildPerfDebugInfo,
  createCollisionDedupState,
  createShadowScheduleState,
  evaluateShadowSchedule,
  processCollisionFeedback,
  resetCollisionDedupState,
  triggerImpactEffect3D,
} from './rendererDiagnostics3d';
import {
  type PreciousQaDebugSnapshot,
  QaTelemetryTracker,
  buildQaDebugSnapshot,
} from './qaDiagnostics3d';

export { disposeGroup };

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
  private assetLoader: AssetLoader3D | null = null;
  private characterAssetGeneration = 0;
  private mountEpoch = 0;
  private unsubAssetReady: (() => void) | null = null;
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
  private deliveryBeaconMesh: THREE.Mesh | null = null;
  private deliveryBeaconMat: THREE.MeshBasicMaterial | null = null;
  private prevPlayerCarPose = { x: 0, y: 0, heading: 0, active: false };
  private readonly collisionState: CollisionDedupState = createCollisionDedupState();
  private lastSnapshotSeed = '';

  private npcRigs = new Map<string, CharacterRig3D>();
  private trafficRigs = new Map<string, { kind: ParkedVehicleKind; rig: VehicleRig3D }>();
  private readonly npcAppearanceCache = new Map<string, NpcAppearanceCacheEntry>();

  private lastSnapshot: GameSnapshot | null = null;
  private simTime = 0;
  private readonly effectTimers: PlayerCarEffectTimers = {
    smokeTimer: 0,
    tireSmokeTimer: 0,
    trafficSmokeTimer: 0,
    lastCurbBumpSeq: 0,
  };
  private menuShowcaseMode = false;
  private menuShowcaseElapsed = 0;
  private radioPlaying = false;
  private lastEmittedMode: CameraMode = 'isometric';
  private lastEmittedInCar = false;
  private lastCamUiEmit = 0;

  private readonly inputState: RendererInputState = createRendererInputState();
  private unbindInput: (() => void) | null = null;
  private boundCanvasEl: HTMLCanvasElement | null = null;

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

  // Demand-driven shadow scheduling, frustum culling, and zero-alloc telemetry
  private readonly frustum = new THREE.Frustum();
  private readonly frustumProjScreen = new THREE.Matrix4();
  private readonly rigSphereScratch = new THREE.Sphere(new THREE.Vector3(), 2.5);
  private readonly frameMsRing = new PerfRingBuffer(120);
  private readonly shadowRate = new RollingRateCounter(96, 1000);
  private readonly mirrorRate = new RollingRateCounter(64, 1000);
  private lastFrameTimestampMs = -1;
  private readonly shadowState: ShadowScheduleState = createShadowScheduleState();
  private lastMirrorKey = '';
  private lastEmittedCamYaw = NaN;
  private lastEmittedCamPitch = NaN;
  private lastVisualStateSig = '';
  private lastCamSig = '';
  private resizeDirty = true;
  private warmupDone = false;
  private readonly shadowDiag: ShadowMapDiagInfo = {
    invocations: 0,
    lightsLen: 0,
    scopeNeedsUpdate: false,
    scopeAutoUpdate: false,
    callsDelta: 0,
    trisDelta: 0,
  };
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
  private readonly qaTracker = new QaTelemetryTracker();

  // Reusable per-frame scratch buffers to avoid young-gen GC churn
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
  private readonly streetLightMergedScratch: Array<{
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
    const mounted = mountWorldScene3D(host, this.graphicsQuality, this.shadowDiag);
    this.isMobileViewport = mounted.isMobileViewport;
    this.renderer = mounted.renderer;
    this.scene = mounted.scene;
    this.camera = mounted.camera;
    this.viewmodelScene = mounted.viewmodelScene;
    this.viewmodelCamera = mounted.viewmodelCamera;
    this.vmSunLight = mounted.vmSunLight;
    this.vmHemiLight = mounted.vmHemiLight;
    this.vmAmbientLight = mounted.vmAmbientLight;
    this.matLib = mounted.matLib;
    this.charAssets = mounted.charAssets;
    this.vehicleAssets = mounted.vehicleAssets;
    this.lighting = mounted.lighting;
    this.postProcessing = mounted.postProcessing;
    this.horizonGroup = mounted.horizonGroup;
    this.roadSystem = mounted.roadSystem;
    this.coastalOcean = mounted.coastalOcean;
    this.chunkGroup = mounted.chunkGroup;
    this.playerCarRig = mounted.playerCarRig;
    this.carCockpitRig = mounted.carCockpitRig;
    this.skidPool = mounted.skidPool;

    this.bindEvents(mounted.renderer.domElement);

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

    // Background CC0 character & animation preload with mountEpoch stale-callback guard
    this.mountEpoch += 1;
    const epoch = this.mountEpoch;
    this.assetLoader = getSharedAssetLoader3D();
    this.unsubAssetReady?.();
    this.unsubAssetReady = this.assetLoader.subscribeCharacterAssetsReady(() => {
      if (!this.mounted || this.mountEpoch !== epoch) return;
      if (this.assetLoader?.hasLoadedCharacterAssets()) {
        this.characterAssetGeneration += 1;
        this.lastVisualStateSig = '';
        this.shadowState.shadowForceDirty = true;
      }
    });
    if (this.assetLoader.hasLoadedCharacterAssets()) {
      this.characterAssetGeneration += 1;
    }
    void this.assetLoader
      .preloadCharacterAssets()
      .then(({ rigs }) => {
        for (const r of Object.values(rigs)) {
          disposeNonSharedObjectResources(r.scene);
        }
      })
      .catch(() => {
        // Headless/offline fallback remains active cleanly
      });
  }

  private bindEvents(el: HTMLCanvasElement): void {
    this.unbindInput?.();
    this.boundCanvasEl = el;
    this.unbindInput = bindRendererInput({
      state: this.inputState,
      el,
      callbacks: this.callbacks,
      cameraController: this.cameraController,
      getRenderer: () => this.renderer,
      getCamera: () => this.camera,
      getLastSnapshot: () => this.lastSnapshot,
      isMenuShowcaseMode: () => this.menuShowcaseMode,
      onContextLost: this.handleContextLost,
      onContextRestored: this.handleContextRestored,
    });
  }

  private unbindEvents(el: HTMLCanvasElement): void {
    if (this.boundCanvasEl === el) {
      this.unbindInput?.();
      this.unbindInput = null;
      this.boundCanvasEl = null;
    }
  }

  public isContextLost(): boolean {
    return this.contextLost;
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    clearRendererPointers(this.inputState);
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.lighting?.invalidatePmremCache(this.viewmodelScene);
    this.disposeMirrorTarget();
    if (this.renderer) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.shadowState.shadowForceDirty = true;
    this.shadowState.lastSunShadowKey = '';
    this.shadowState.lastCutawayKey = '';
    this.resizeDirty = true;
    this.warmupDone = false;
    this.lastMirrorKey = '';
    this.lastVisualStateSig = '';
    this.lastActiveChunkKeysSig = '';
    for (const c of this.chunkCache.values()) {
      c.group.visible = c.inActiveWindow;
    }
    this.callbacks.onContextRestored?.();
  };

  public getCameraMode(inCarOverride?: boolean): CameraMode {
    const inCar = inCarOverride ?? this.lastSnapshot?.car.inCar ?? false;
    return this.cameraController.getEffectiveMode(inCar);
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
    const weatherKind = this.lastSnapshot?.weather.kind ?? 'clear';
    const camMode = this.getCameraMode();
    const wiperDirection =
      this.lastSnapshot?.car.inCar &&
      camMode === 'first_person' &&
      (weatherKind === 'rain' || weatherKind === 'storm')
        ? computeWiperSweepState(weatherKind, this.simTime).sweepDirection
        : 0;
    return {
      lightningFlash: this.lighting?.getLightningFlash(),
      wetness: this.lighting?.getWetness(),
      cameraMode: camMode,
      cameraForward,
      wiperDirection,
    };
  }

  public cycleCameraMode(inCarOverride?: boolean): CameraMode {
    const inCar = inCarOverride ?? this.lastSnapshot?.car.inCar ?? false;
    const next = this.cameraController.cycleMode(inCar);
    this.lastEmittedMode = next;
    this.lastEmittedInCar = inCar;
    this.callbacks.onCameraModeChange?.(next, inCar);
    return next;
  }

  public setCameraMode(mode: CameraMode, inCarOverride?: boolean): CameraMode {
    const inCar = inCarOverride ?? this.lastSnapshot?.car.inCar ?? false;
    const next = this.cameraController.setMode(mode, inCar);
    this.lastEmittedMode = next;
    this.lastEmittedInCar = inCar;
    this.callbacks.onCameraModeChange?.(next, inCar);
    return next;
  }

  /**
   * Synchronizes the renderer's cached snapshot and effective camera mode immediately
   * after programmatic state changes (e.g. entering/exiting the vehicle), avoiding a
   * 1-rAF stale `inCar` race without distorting frame-timing metrics.
   */
  public syncSnapshotState(snapshot: GameSnapshot): CameraMode {
    this.lastSnapshot = snapshot;
    const effectiveMode = this.cameraController.getEffectiveMode(snapshot.car.inCar);
    if (
      effectiveMode !== this.lastEmittedMode ||
      snapshot.car.inCar !== this.lastEmittedInCar
    ) {
      this.lastEmittedMode = effectiveMode;
      this.lastEmittedInCar = snapshot.car.inCar;
      this.callbacks.onCameraModeChange?.(effectiveMode, snapshot.car.inCar);
    }
    return effectiveMode;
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
    this.inputState.mapNavMode = enabled;
  }

  /**
   * Purely visual Golden-Hour (17:15 clear) live showcase override for the MainMenu.
   * Does not mutate GameEngine state, cameraController preferences, or persisted saves.
   */
  public setMenuShowcaseMode(enabled: boolean): void {
    if (this.menuShowcaseMode === enabled) return;
    this.menuShowcaseMode = enabled;
    if (enabled) {
      clearRendererPointers(this.inputState);
    }
  }

  public setRadioPlaying(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.radioPlaying === next) return;
    this.radioPlaying = next;
    this.carCockpitRig?.setRadioPlaying(next);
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
    this.shadowState.shadowForceDirty = true;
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

  public getPerfDebugInfo(opts?: { breakdown?: boolean }): PerfDebugInfo {
    return buildPerfDebugInfo({
      mounted: this.mounted,
      renderer: this.renderer,
      postProcessing: this.postProcessing,
      graphicsQuality: this.graphicsQuality,
      lastMainCalls: this.lastMainCalls,
      lastMirrorCalls: this.lastMirrorCalls,
      lastShadowCalls: this.lastShadowCalls,
      lastMainTris: this.lastMainTris,
      lastShadowTris: this.lastShadowTris,
      lastMirrorTris: this.lastMirrorTris,
      lastShadowUpdated: this.lastShadowUpdated,
      shadowDiag: this.shadowDiag,
      shadowRate: this.shadowRate,
      mirrorRate: this.mirrorRate,
      lastRenderPassesPerFrame: this.lastRenderPassesPerFrame,
      lighting: this.lighting,
      lastVisibleChunks: this.lastVisibleChunks,
      chunkCacheSize: this.chunkCache.size,
      lastCulledRigs: this.lastCulledRigs,
      lastOceanCulled: this.lastOceanCulled,
      currentTargetFps: this.currentTargetFps,
      frameMsRing: this.frameMsRing,
      maxFrameInfo: this.maxFrameInfo,
      phaseTimings: this.phaseTimings,
      breakdownTargets:
        opts?.breakdown === true
          ? {
              scene: this.scene,
              viewmodelScene: this.viewmodelScene,
              carCockpitRoot: this.carCockpitRig?.root,
              playerCarRoot: this.playerCarRig?.root,
              horizonGroup: this.horizonGroup,
              roadGroup: this.roadSystem?.group,
              oceanGroup: this.coastalOcean?.group,
              wetWeatherGroup: this.lighting?.wetWeather.group,
              particlesGroup: this.lighting?.particles.group,
              skidMesh: this.skidPool?.mesh,
            }
          : undefined,
    });
  }

  public getQaDebugSnapshot(audioSignal: AudioSignalMetrics): PreciousQaDebugSnapshot | null {
    if (!this.lastSnapshot || !this.camera) return null;
    const mode = this.getCameraMode();
    const isoAngles = this.cameraController.getIsoAngles();
    const cameraYawRad =
      mode === 'isometric' ? isoAngles.yaw : this.cameraController.getLookYaw();
    const cameraPitchRad =
      mode === 'isometric' ? isoAngles.pitch : this.cameraController.getLookPitch();
    return buildQaDebugSnapshot({
      snapshot: this.lastSnapshot,
      simTimeSec: this.simTime,
      cameraMode: mode,
      cameraPosition: this.camera.position,
      cameraYawRad,
      cameraPitchRad,
      occludersFadedCount: 0,
      fpAimTarget: null,
      playerRig: this.playerRig,
      playerFpHands: this.playerFpHands,
      npcRigs: this.npcRigs,
      buildings: this.allBuildingsScratch,
      roadSystem: this.roadSystem,
      audioSignal,
      tracker: this.qaTracker,
    });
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
    if (this.menuShowcaseMode) return 2;
    const mode = this.getCameraMode();
    if (mode === 'isometric') {
      return this.cameraController.getIsoAngles().dist > 40 ? 2 : 1;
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

  public screenVectorToWorld(sx: number, sy: number): { dx: number; dy: number } {
    return mapScreenVectorToWorld(
      this.cameraController,
      this.lastSnapshot?.car.inCar ?? false,
      sx,
      sy,
    );
  }

  public triggerImpactEffect(
    tx: number,
    ty: number,
    intensity = 0.8,
    event?: Partial<CollisionFeedbackEvent>,
  ): void {
    triggerImpactEffect3D({
      tx,
      ty,
      intensity,
      event,
      snapshot: this.lastSnapshot,
      cameraMode: this.getCameraMode(),
      cameraController: this.cameraController,
      lighting: this.lighting,
      carColorHex: this.playerCarRig?.bodyPaintMat.color.getHex(),
    });
  }

  /**
   * Resets transient life visuals when starting a new life so zero stale visuals carry over.
   */
  public resetLifeVisuals(): void {
    resetCollisionDedupState(this.collisionState);
    this.qaTracker.reset();
    this.lastSnapshotSeed = '';
    this.effectTimers.smokeTimer = 0;
    this.effectTimers.tireSmokeTimer = 0;
    this.effectTimers.trafficSmokeTimer = 0;
    this.effectTimers.lastCurbBumpSeq = 0;
    this.effectTimers.lastEngineSeverityHp = undefined;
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

  private getTileKindAt = (tx: number, ty: number): TileKind | undefined =>
    getTileKindAtFromChunks(this.loadedChunksByKey, tx, ty);

  private getVehicleGroundY = (tx: number, ty: number): number =>
    getVehicleGroundYFromChunks(this.loadedChunksByKey, tx, ty);

  private getGroundElevation = (
    tx: number,
    ty: number,
    posture: PlayerPosture,
  ): { groundY: number; seatTopY: number; lyingSurfaceY: number } =>
    getGroundElevationFromChunks(this.loadedChunksByKey, tx, ty, posture);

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
      this.shadowState.shadowForceDirty = true;
    }
  }

  public recordTrafficSlice(
    vehicles: ReadonlyArray<TrafficSliceTelemetrySample>,
    sliceSimDt: number,
    speedScale: GameSpeed,
    sliceIndex: number,
  ): void {
    if (this.menuShowcaseMode) {
      return;
    }
    this.qaTracker.recordTrafficSlice(vehicles, sliceSimDt, speedScale, sliceIndex);
  }

  public resetQaTelemetry(): void {
    this.qaTracker.reset();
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
      this.collisionState.seenIds.clear();
      this.collisionState.queue.length = 0;
      this.shadowState.shadowForceDirty = true;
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
    this.phaseTimings.syncChunksMs = Number(
      ((typeof performance !== 'undefined' ? performance.now() : 0) - syncT0).toFixed(2),
    );

    const effectiveMode = this.cameraController.getEffectiveMode(snapshot.car.inCar);
    if (
      effectiveMode !== this.lastEmittedMode ||
      snapshot.car.inCar !== this.lastEmittedInCar
    ) {
      this.lastEmittedMode = effectiveMode;
      this.lastEmittedInCar = snapshot.car.inCar;
      this.callbacks.onCameraModeChange?.(effectiveMode, snapshot.car.inCar);
    }

    // Ensure player 3D rig & 1P hands exist, match active 14-field appearance, and hot-swap on CC0 load
    const playerAppKey = getAppearanceKey(snapshot.player.appearance);
    const needsPlayerUpgrade =
      Boolean(this.playerRig) &&
      this.playerRig!.assetGeneration !== this.characterAssetGeneration &&
      Boolean(this.assetLoader?.hasLoadedCharacterAssets());
    if (!this.playerRig || this.playerRig.appearanceKey !== playerAppKey || needsPlayerUpgrade) {
      const prevClipKey = this.playerRig?.animator.getActiveClipName();
      const prevClipTime = this.playerRig?.animator.getCurrentTime();
      if (this.playerRig) {
        this.scene.remove(this.playerRig.root);
        disposeCharacterRig3D(this.playerRig);
      }
      this.playerRig = createCharacterRig3D(
        snapshot.player.appearance,
        this.charAssets ?? undefined,
        1,
        {
          assetLoader: this.assetLoader,
          ageYears: snapshot.clock.ageYears,
          seedHint: snapshot.seed,
          assetGeneration: this.characterAssetGeneration,
          initialClipKey: prevClipKey,
          initialClipTime: prevClipTime,
        },
      );
      this.scene.add(this.playerRig.root);
    }
    if (!this.playerFpHands) {
      this.playerFpHands = createFirstPersonHandsRig(
        snapshot.player.appearance,
        this.charAssets ?? undefined,
      );
      (this.viewmodelCamera ?? this.camera).add(this.playerFpHands.root);
    }

    // Sync live door/window/curtain/light sets BEFORE camera update so DDA never lags by 1 frame
    this.openDoorsSet.clear();
    for (const k of snapshot.openDoors) this.openDoorsSet.add(k);
    this.lockedDoorsSet.clear();
    for (const k of snapshot.lockedDoors) this.lockedDoorsSet.add(k);
    this.litRoomsSet.clear();
    for (const k of snapshot.litRooms) this.litRoomsSet.add(k);
    if (snapshot.npcLitRooms) {
      for (const k of snapshot.npcLitRooms) this.litRoomsSet.add(k);
    }
    this.openWindowsSet.clear();
    for (const k of snapshot.openWindows) this.openWindowsSet.add(k);
    this.closedCurtainsSet.clear();
    for (const k of snapshot.closedCurtains) this.closedCurtainsSet.add(k);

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

    // Update camera frustum early so NPCs, traffic, chunks, parked cars, road sectors & ocean all cull cleanly
    this.camera.updateMatrixWorld();
    this.frustumProjScreen.multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse,
    );
    this.frustum.setFromProjectionMatrix(this.frustumProjScreen);

    if (!isShowcase && this.callbacks.onCameraChange) {
      const iso = this.cameraController.getIsoAngles();
      const emitYaw =
        effectiveMode === 'isometric' ? iso.yaw : ('lookHeading' in pose ? pose.lookHeading : iso.yaw);
      const emitPitch = iso.pitch;
      if (
        shouldEmitCameraChange(this.lastEmittedCamYaw, this.lastEmittedCamPitch, emitYaw, emitPitch) &&
        frameNowMs - this.lastCamUiEmit > 110
      ) {
        this.lastCamUiEmit = frameNowMs;
        this.lastEmittedCamYaw = emitYaw;
        this.lastEmittedCamPitch = emitPitch;
        this.callbacks.onCameraChange(emitYaw, emitPitch);
      }
    }

    // Zero-alloc numeric hashes for nearby NPCs & traffic + dirty-flag pause skip
    const focus = isShowcase
      ? tileToWorld3D(MENU_SHOWCASE_CENTER_TX, MENU_SHOWCASE_CENTER_TY, 0)
      : tileToWorld3D(streamFocusTx, streamFocusTy, 0);
    const focusTxHash = focus.x / TILE_WORLD_SIZE;
    const focusTyHash = focus.z / TILE_WORLD_SIZE;
    const npcScopeBuildingId = isShowcase ? null : snapshot.player.currentBuildingId;
    let npcHash = 2166136261 | 0;
    for (let ni = 0; ni < snapshot.npcs.length; ni += 1) {
      const npc = snapshot.npcs[ni]!;
      if ((npc.buildingId ?? null) !== npcScopeBuildingId) continue;
      if ((npc.x - focusTxHash) ** 2 + (npc.y - focusTyHash) ** 2 > 484) continue;
      npcHash = numericHashStep(npcHash, npc.x, npc.y);
      npcHash = Math.imul(npcHash ^ npc.activity.charCodeAt(0) ^ (npc.activity.length << 5), 16777619);
    }
    let trafficHash = 2166136261 | 0;
    for (let ti = 0; ti < snapshot.trafficVehicles.length; ti += 1) {
      const tv = snapshot.trafficVehicles[ti]!;
      if ((tv.x - focusTxHash) ** 2 + (tv.y - focusTyHash) ** 2 > 625) continue;
      trafficHash = numericHashStep(trafficHash, tv.x, tv.y);
    }

    const camSig = `${pose.position.x.toFixed(3)},${pose.position.y.toFixed(3)},${pose.position.z.toFixed(3)},${pose.target.x.toFixed(3)},${pose.target.y.toFixed(3)},${pose.target.z.toFixed(3)},${this.camera.fov.toFixed(2)}`;
    const renderHour = isShowcase ? MENU_SHOWCASE_HOUR : snapshot.clock.hour;
    const renderMinute = isShowcase ? MENU_SHOWCASE_MINUTE : snapshot.clock.minute;
    const renderWeatherKind = isShowcase ? MENU_SHOWCASE_WEATHER : snapshot.weather.kind;
    const renderWeatherIntensity = isShowcase
      ? MENU_SHOWCASE_WEATHER_INTENSITY
      : snapshot.weather.intensity;
    const isFpCar = !isShowcase && snapshot.car.inCar && effectiveMode === 'first_person';
    const visualStateSig = `${snapshot.seed}|${renderHour}:${renderMinute}|${renderWeatherKind}:${renderWeatherIntensity.toFixed(2)}|${this.graphicsQuality}|${effectiveMode}|${this.radioPlaying ? 1 : 0}|${snapshot.player.x.toFixed(2)},${snapshot.player.y.toFixed(2)},${snapshot.player.facingAngle.toFixed(2)},${snapshot.player.posture ?? 'standing'},${snapshot.player.currentBuildingId ?? ''}|${snapshot.car.inCar ? 1 : 0},${snapshot.car.x.toFixed(2)},${snapshot.car.y.toFixed(2)},${snapshot.car.heading.toFixed(2)},${snapshot.car.headlightsOn ? 1 : 0},${Math.round(snapshot.carHealth)}|${snapshot.openDoors.length}:${snapshot.lockedDoors.length}:${snapshot.litRooms.length}:${snapshot.npcLitRooms?.length ?? 0}:${snapshot.openWindows.length}:${snapshot.closedCurtains.length}:${snapshot.brokenProps.length}|${npcHash}|${trafficHash}`;

    if (
      shouldSkipPausedRender({
        paused,
        shadowForceDirty: this.shadowState.shadowForceDirty,
        mirrorDirty: this.mirrorDirty && isFpCar,
        cameraMoved: camSig !== this.lastCamSig,
        resizeDirty: this.resizeDirty,
        visualStateChanged: visualStateSig !== this.lastVisualStateSig,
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

    const { activeBuildingId, isNearPark } = collectActiveSceneLightsAndLists({
      chunkCache: this.chunkCache,
      loadedChunksByKey: this.loadedChunksByKey,
      snapshot,
      isShowcase,
      focusX: focus.x,
      focusZ: focus.z,
      streetLightCandidates: this.streetLightCandidatesScratch,
      interiorLightCandidates: this.interiorLightCandidatesScratch,
      allBuildings: this.allBuildingsScratch,
      allStreetscapes: this.allStreetscapesScratch,
      activeInteriorLights: this.activeInteriorLightsScratch,
    });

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
      isFpCar,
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
      nearestStreetLights: (() => {
        const merged = this.streetLightMergedScratch;
        merged.length = 0;
        for (let i = 0; i < this.streetLightCandidatesScratch.length; i += 1) {
          merged.push(this.streetLightCandidatesScratch[i]!);
        }
        const pierAnchors = this.coastalOcean?.getPierLightAnchors();
        let addedPier = false;
        if (pierAnchors && pierAnchors.length > 0) {
          for (let i = 0; i < pierAnchors.length; i += 1) {
            const pa = pierAnchors[i]!;
            const dx = pa.x - focus.x;
            const dz = pa.z - focus.z;
            const dSq = dx * dx + dz * dz;
            if (dSq < 64 * 64) {
              merged.push({ x: pa.x, y: pa.y, z: pa.z, dSq });
              addedPier = true;
            }
          }
        }
        if (addedPier) {
          merged.sort((a, b) => a.dSq - b.dSq);
        }
        return merged.slice(0, 6);
      })(),
      activeInteriorLights: this.activeInteriorLightsScratch,
    });

    const skyMood = this.lighting.getSkyMood();
    this.postProcessing?.setMood(skyMood.bloomStrength);
    this.vehicleAssets?.setNightGlow(lightsOnFactor);
    const charNightFill = Math.max(
      skyMood.nightFactor,
      skyMood.duskFactor * 0.85,
      skyMood.dawnFactor * 0.7,
      renderWeatherKind === 'storm' ? 0.92 : renderWeatherKind === 'rain' ? 0.55 : 0,
    );
    this.charAssets?.setNightFill(charNightFill);
    const headlightNightFactor = Math.max(
      skyMood.nightFactor,
      skyMood.duskFactor * 0.9,
      skyMood.dawnFactor * 0.65,
      renderWeatherKind === 'storm' ? 0.95 : renderWeatherKind === 'rain' ? 0.58 : renderWeatherKind === 'overcast' ? 0.25 : 0,
    );

    // Player character & 1P viewmodel
    const isFpFoot = !isShowcase && !snapshot.car.inCar && effectiveMode === 'first_person';
    const isRaining = renderWeatherKind === 'rain' || renderWeatherKind === 'storm';
    const animDt = isShowcase ? Math.min(0.05, Math.max(0.001, rawDt)) : paused ? 0 : dt;
    const animPaused = isShowcase ? false : paused;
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
        speed: snapshot.player.speed,
        gait: snapshot.player.gait,
        angularVelocity: snapshot.player.angularVelocity,
        activeActionKind: snapshot.player.activeAction?.kind ?? null,
        ageYears: snapshot.clock.ageYears,
        limpFactor: snapshot.player.limpFactor,
        hasUmbrella:
          isRaining &&
          snapshot.player.currentBuildingId === null &&
          !isFpFoot &&
          !isUnderExteriorCanopy(pWorld.x, pWorld.z),
        equippedWeaponId: snapshot.player.equippedWeaponId,
        attackSwingTimer: snapshot.player.attackSwingTimer,
        simTime: this.simTime,
        dt: animDt,
        paused: animPaused,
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

    if (this.playerCarRig) {
      const carSynced = syncPlayerCarRig3D({
        scene: this.scene,
        snapshot,
        playerCarRig: this.playerCarRig,
        carCockpitRig: this.carCockpitRig,
        currentVehicleTierId: this.currentVehicleTierId,
        vehicleAssets: this.vehicleAssets,
        charAssets: this.charAssets,
        assetLoader: this.assetLoader,
        characterAssetGeneration: this.characterAssetGeneration,
        lighting: this.lighting,
        timers: this.effectTimers,
        headlightNightFactor,
        simTime: this.simTime,
        dt,
        paused,
        isFpCar,
        isRaining,
        getVehicleGroundY: this.getVehicleGroundY,
      });
      this.playerCarRig = carSynced.playerCarRig;
      this.currentVehicleTierId = carSynced.currentVehicleTierId;
    }

    if (this.carCockpitRig) {
      updateCockpitRigState3D({
        carCockpitRig: this.carCockpitRig,
        snapshot,
        isFpCar,
        simTime: this.simTime,
        lightsOnFactor,
        skyMood,
        aspect: this.camera.aspect,
        radioPlaying: this.radioPlaying,
      });
    }

    let culledRigs = syncActiveNpcs3D({
      scene: this.scene,
      snapshot,
      npcRigs: this.npcRigs,
      npcAppearanceCache: this.npcAppearanceCache,
      charAssets: this.charAssets,
      assetLoader: this.assetLoader,
      characterAssetGeneration: this.characterAssetGeneration,
      activeBuildingId,
      activeNpcIdsScratch: this.activeNpcIdsScratch,
      rigSphereScratch: this.rigSphereScratch,
      frustum: this.frustum,
      camPos: this.camera.position,
      isShowcase,
      isRaining,
      isMobile: this.isMobileViewport,
      isFpCockpit: isFpCar,
      simTime: this.simTime,
      dt: animDt,
      paused: animPaused,
      getGroundElevation: this.getGroundElevation,
    });

    culledRigs += syncTrafficVehicles3D({
      scene: this.scene,
      snapshot,
      trafficRigs: this.trafficRigs,
      npcAppearanceCache: this.npcAppearanceCache,
      vehicleAssets: this.vehicleAssets,
      charAssets: this.charAssets,
      assetLoader: this.assetLoader,
      characterAssetGeneration: this.characterAssetGeneration,
      lighting: this.lighting,
      skidPool: this.skidPool,
      timers: this.effectTimers,
      activeTrafficIdsScratch: this.activeTrafficIdsScratch,
      rigSphereScratch: this.rigSphereScratch,
      frustum: this.frustum,
      camPos: this.camera.position,
      headlightNightFactor,
      isRaining,
      simTime: this.simTime,
      dt,
      paused,
      getVehicleGroundY: this.getVehicleGroundY,
      getTileKindAt: this.getTileKindAt,
    });

    if (!isShowcase && !paused) {
      this.qaTracker.recordFrame(snapshot, this.simTime);
    }

    updateBuildingsState(this.allBuildingsScratch, {
      activeBuildingId: isShowcase ? null : snapshot.player.currentBuildingId,
      isIsometric: !isShowcase && effectiveMode === 'isometric',
      openDoors: this.openDoorsSet,
      lockedDoors: this.lockedDoorsSet,
      litRooms: this.litRoomsSet,
      closedCurtains: this.closedCurtainsSet,
      openWindows: this.openWindowsSet,
      lightsOnFactor,
      dt: animDt,
    });
    updateStreetscapeAtmosphere(
      this.allStreetscapesScratch,
      snapshot.clock.elapsedMinutes,
      this.simTime,
      lightsOnFactor,
    );
    syncBrokenProps3D(
      this.allStreetscapesScratch,
      snapshot.brokenProps,
      this.lighting,
      this.simTime,
      paused,
    );

    processCollisionFeedback({
      state: this.collisionState,
      snapshot,
      onTrigger: (tx, ty, intensity, ev) => this.triggerImpactEffect(tx, ty, intensity, ev),
      onCurbBump: (_tx, _ty, bumpSpeed) => {
        const rightX = -Math.sin(snapshot.car.heading);
        const rightZ = Math.cos(snapshot.car.heading);
        const intensity = Math.min(0.45, 0.16 + Math.max(0, (bumpSpeed - 1.8) / 8.0) * 0.25);
        this.cameraController.triggerShake(intensity, 0.24, rightX, rightZ, {
          isInCarCockpit: isFpCar,
          seatbeltFastened: snapshot.car.seatbeltFastened,
        });
      },
    });

    if (this.skidPool) {
      syncPlayerSkidRibbons3D({
        skidPool: this.skidPool,
        snapshot,
        currentVehicleTierId: this.currentVehicleTierId,
        prevPlayerCarPose: this.prevPlayerCarPose,
        isRaining,
        dt,
        paused,
        getTileKindAt: this.getTileKindAt,
      });
    }

    // Diegetic pulsing golden ground beacon at active delivery doorTile (frozen strictly on pause: INV-SIM-01)
    const activeDel = !isShowcase ? snapshot.activeDelivery : null;
    if (activeDel && this.scene) {
      let targetTx = activeDel.pickedUp ? activeDel.toDoorTx : activeDel.fromDoorTx;
      let targetTy = activeDel.pickedUp ? activeDel.toDoorTy : activeDel.fromDoorTy;
      if (targetTx === undefined || targetTy === undefined) {
        const bId = activeDel.pickedUp ? activeDel.toBuildingId : activeDel.fromBuildingId;
        const b = getFixedWorld().buildings.find((item) => item.id === bId);
        if (b) {
          targetTx = b.doorTile.tx;
          targetTy = b.doorTile.ty;
        }
      }
      if (targetTx !== undefined && targetTy !== undefined) {
        if (!this.deliveryBeaconMesh) {
          const geo = new THREE.RingGeometry(0.66, 0.94, 28);
          geo.rotateX(-Math.PI / 2);
          const mat = new THREE.MeshBasicMaterial({
            color: 0xf5b942,
            transparent: true,
            opacity: 0.65,
            depthWrite: false,
            side: THREE.FrontSide,
            polygonOffset: true,
            polygonOffsetFactor: -4,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.name = 'ActiveDeliveryBeacon';
          mesh.renderOrder = 6;
          this.scene.add(mesh);
          this.deliveryBeaconMesh = mesh;
          this.deliveryBeaconMat = mat;
        }
        const bw = tileToWorld3D(targetTx, targetTy, 0.16);
        const pulse = 0.5 + 0.5 * Math.sin(this.simTime * 3.2);
        const scale = 0.88 + pulse * 0.24;
        this.deliveryBeaconMesh.position.set(bw.x, bw.y, bw.z);
        this.deliveryBeaconMesh.scale.set(scale, 1, scale);
        if (this.deliveryBeaconMat) {
          this.deliveryBeaconMat.opacity = 0.42 + pulse * 0.42;
        }
        this.deliveryBeaconMesh.visible = true;
      } else if (this.deliveryBeaconMesh) {
        this.deliveryBeaconMesh.visible = false;
      }
    } else if (this.deliveryBeaconMesh) {
      this.deliveryBeaconMesh.visible = false;
    }

    const envWindTime = isShowcase ? this.simTime + this.menuShowcaseElapsed * 0.5 : this.simTime;
    this.matLib.setWindTime(envWindTime);
    if (!paused) {
      this.matLib.updateWaterScroll(envWindTime);
    }

    const cullStats = cullChunksSectorsAndOcean3D({
      chunkCache: this.chunkCache,
      roadSystem: this.roadSystem,
      coastalOcean: this.coastalOcean,
      cameraPos: this.camera.position,
      frustum: this.frustum,
      rigSphereScratch: this.rigSphereScratch,
      isShowcase,
      rawDt,
      dt,
      paused,
      skyMood,
      renderWeatherKind,
      lightningFlash: this.lighting.getLightningFlash(),
    });
    this.lastVisibleChunks = cullStats.visibleChunks;
    this.lastCulledRigs = culledRigs + cullStats.culledParkedCars;
    this.lastOceanCulled = cullStats.oceanCulled;

    const shadowUpdated = evaluateShadowSchedule({
      state: this.shadowState,
      renderer: this.renderer,
      lighting: this.lighting,
      snapshot,
      activeBuildingId,
      effectiveMode,
      npcHash,
      trafficHash,
      paused,
      isShowcase,
      isMobileViewport: this.isMobileViewport,
      frameNowMs,
      shadowRate: this.shadowRate,
    });

    // Sync viewmodel lighting + FOV
    const hasFpHands = Boolean(
      this.viewmodelScene &&
      this.viewmodelCamera &&
      this.playerFpHands?.root.visible,
    );
    if (hasFpHands && this.viewmodelCamera && this.vmHemiLight && this.vmAmbientLight && this.vmSunLight) {
      syncViewmodelLights3D({
        camera: this.camera,
        viewmodelCamera: this.viewmodelCamera,
        lighting: this.lighting,
        vmHemiLight: this.vmHemiLight,
        vmAmbientLight: this.vmAmbientLight,
        vmSunLight: this.vmSunLight,
        vmSunDirScratch: this.vmSunDir,
        vmInvCamQuatScratch: this.vmInvCamQuat,
      });
    }

    // Target-matched dual-regime shader prewarm
    if (!this.warmupDone && typeof this.renderer.compile === 'function') {
      prewarmSceneShaders({
        renderer: this.renderer,
        scene: this.scene,
        camera: this.camera,
        postProcessing: this.postProcessing,
        lighting: this.lighting,
        matLib: this.matLib,
        vehicleAssets: this.vehicleAssets,
        charAssets: this.charAssets,
        playerCarRig: this.playerCarRig,
        carCockpitRig: this.carCockpitRig,
        allStreetscapes: this.allStreetscapesScratch,
        allBuildings: this.allBuildingsScratch,
        coastalOcean: this.coastalOcean,
        graphicsQuality: this.graphicsQuality,
        ensureMirrorTarget: () => this.ensureMirrorTarget(),
        mirrorState: this.mirrorState,
      });
      this.warmupDone = true;
    }

    this.phaseTimings.updateMs = Number(
      ((typeof performance !== 'undefined' ? performance.now() : 0) - updateT0).toFixed(2),
    );

    // Live throttled 256x64 rear-view mirror reflection on medium/high
    let mirrorUpdated = false;
    let mirrorCalls = 0;
    let mirrorTris = 0;
    const mirrorT0 = typeof performance !== 'undefined' ? performance.now() : 0;
    if (isFpCar && !this.mirrorWasFpCar) this.mirrorDirty = true;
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
          horizonGroup: this.horizonGroup,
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
    this.phaseTimings.mirrorMs = Number(
      ((typeof performance !== 'undefined' ? performance.now() : 0) - mirrorT0).toFixed(2),
    );
    this.lastMirrorCalls = mirrorCalls;
    this.lastMirrorTris = mirrorTris;
    this.lastMirrorUpdated = mirrorUpdated;

    const usingComposer = Boolean(this.postProcessing?.isUsingComposer());
    this.lastRenderPassesPerFrame =
      1 + (shadowUpdated ? 1 : 0) + (mirrorUpdated ? 1 : 0) + (hasFpHands ? 1 : 0) + (usingComposer ? 1 : 0);

    const prevTex = this.renderer.info.memory.textures;
    const prevGeom = this.renderer.info.memory.geometries;
    const mainT0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const beforeMainCalls = this.renderer.info.render.calls;
    const beforeMainTris = this.renderer.info.render.triangles;
    this.shadowDiag.invocations = 0;
    this.shadowDiag.lightsLen = 0;
    this.shadowDiag.scopeNeedsUpdate = false;
    this.shadowDiag.scopeAutoUpdate = false;
    this.shadowDiag.callsDelta = 0;
    this.shadowDiag.trisDelta = 0;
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
    this.phaseTimings.mainRenderMs = Number(
      ((typeof performance !== 'undefined' ? performance.now() : 0) - mainT0).toFixed(2),
    );
    const mainAndShadowCalls = Math.max(0, this.renderer.info.render.calls - beforeMainCalls);
    const mainAndShadowTris = Math.max(0, this.renderer.info.render.triangles - beforeMainTris);
    this.lastMainCalls = Math.max(0, mainAndShadowCalls - this.shadowDiag.callsDelta);
    this.lastShadowCalls = this.shadowDiag.callsDelta;
    this.lastMainTris = Math.max(0, mainAndShadowTris - this.shadowDiag.trisDelta);
    this.lastShadowTris = this.shadowDiag.trisDelta;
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
    this.mountEpoch += 1;
    this.unsubAssetReady?.();
    this.unsubAssetReady = null;
    this.assetLoader = null;
    disposeSharedPortraitStudio3D();
    this.menuShowcaseMode = false;
    this.menuShowcaseElapsed = 0;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.disposeMirrorTarget();
    this.unbindInput?.();
    this.unbindInput = null;
    this.boundCanvasEl = null;
    disposeWorldScene3D({
      scene: this.scene,
      camera: this.camera,
      viewmodelScene: this.viewmodelScene,
      viewmodelCamera: this.viewmodelCamera,
      renderer: this.renderer,
      playerRig: this.playerRig,
      playerFpHands: this.playerFpHands,
      npcRigs: this.npcRigs,
      trafficRigs: this.trafficRigs,
      playerCarRig: this.playerCarRig,
      carCockpitRig: this.carCockpitRig,
      chunkGroup: this.chunkGroup,
      chunkCache: this.chunkCache,
      loadedChunksByKey: this.loadedChunksByKey,
      horizonGroup: this.horizonGroup,
      roadSystem: this.roadSystem,
      coastalOcean: this.coastalOcean,
      skidPool: this.skidPool,
      postProcessing: this.postProcessing,
      lighting: this.lighting,
      matLib: this.matLib,
      charAssets: this.charAssets,
      vehicleAssets: this.vehicleAssets,
    });
    this.playerRig = null;
    this.playerFpHands = null;
    this.playerCarRig = null;
    this.carCockpitRig = null;
    this.horizonGroup = null;
    this.roadSystem = null;
    this.coastalOcean = null;
    if (this.deliveryBeaconMesh) {
      this.scene?.remove(this.deliveryBeaconMesh);
      this.deliveryBeaconMesh.geometry.dispose();
      this.deliveryBeaconMat?.dispose();
      this.deliveryBeaconMesh = null;
      this.deliveryBeaconMat = null;
    }
    this.skidPool = null;
    this.postProcessing = null;
    this.lighting = null;
    this.renderer = null;
    this.charAssets = null;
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
    this.shadowDiag.invocations = 0;
    this.shadowDiag.lightsLen = 0;
    this.shadowDiag.scopeNeedsUpdate = false;
    this.shadowDiag.scopeAutoUpdate = false;
    this.shadowDiag.callsDelta = 0;
    this.shadowDiag.trisDelta = 0;
    this.maxFrameInfo = null;
    this.prevFrameRecorded = false;
    this.shadowRate.clear();
    this.mirrorRate.clear();
    this.qaTracker.reset();
  }
}
