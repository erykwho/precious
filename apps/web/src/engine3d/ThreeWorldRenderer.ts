import * as THREE from 'three';
import {
  CHUNK_SIZE,
  Chunk,
  GameSnapshot,
  ParkedVehicleKind,
  PlayerPosture,
  VehicleTierId,
  chunkKey,
  deriveNpcCharacterAppearance,
  getVehicleTierDef,
} from '@precious/core';
import { BuiltBuilding3D, buildChunkBuildings3D, updateBuildingsState } from './buildingBuilder';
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
  updateCharacterRig3D,
} from './characterBuilder3d';
import {
  type TwoFingerGestureSnapshot,
  computeTwoFingerGestureDelta,
  snapshotTwoFingerGesture,
} from './gestureMath';
import { LightingAtmosphere3D } from './lightingAtmosphere3d';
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
  buildChunkStreetscape3D,
  syncBrokenProps3D,
  updateStreetscapeAtmosphere,
} from './streetscapeBuilder3d';
import { buildChunkTerrain3D, buildHorizonValley3D, getTileTopY } from './terrainBuilder';
import { CameraMode, CameraPreferences, ThreeWorldRendererCallbacks } from './types';
import {
  VehicleAssetLibrary3D,
  createVehicleAssetLibrary3D,
} from './vehicleAssets3d';
import {
  CarCockpitRig3D,
  VehicleRig3D,
  createCarCockpitRig3D,
  createVehicleRig3D,
  disposeVehicleRig3D,
  setVehicleDriverAppearance,
  updateVehicleRig3D,
} from './vehicleBuilder3d';
import { TILE_WORLD_SIZE, tileToWorld3D, world3DToTile } from './worldCoords';
import { WorldMaterialLibrary3D, createWorldMaterialLibrary3D } from './worldMaterials';

const SKID_POOL_SIZE = 120;
const NPC_LOD1_ENTER_M = 13.0;
const NPC_LOD2_ENTER_M = 15.0;

const MATERIAL_MAP_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'aoMap',
  'metalnessMap',
  'emissiveMap',
] as const;

interface CachedChunk3D {
  key: string;
  group: THREE.Group;
  buildings: BuiltBuilding3D[];
  streetscape: BuiltChunkStreetscape;
  parkedCars: VehicleRig3D[];
}

function disposeSingleMaterial(m: THREE.Material): void {
  if (m.userData?.shared === true) return;
  const rec = m as unknown as Record<string, unknown>;
  for (const key of MATERIAL_MAP_KEYS) {
    const tex = rec[key];
    if (tex instanceof THREE.Texture && tex.userData?.shared !== true) {
      tex.dispose();
    }
  }
  m.dispose();
}

export function disposeGroup(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      if (obj.geometry && obj.geometry.userData?.shared !== true) {
        obj.geometry.dispose();
      }
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) {
          disposeSingleMaterial(m);
        }
      } else if (obj.material) {
        disposeSingleMaterial(obj.material);
      }
    }
  });
}

function cardinalToHeading(facing: 'N' | 'S' | 'E' | 'W'): number {
  switch (facing) {
    case 'E':
      return 0;
    case 'S':
      return Math.PI / 2;
    case 'W':
      return Math.PI;
    case 'N':
    default:
      return -Math.PI / 2;
  }
}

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

  private matLib: WorldMaterialLibrary3D | null = null;
  private charAssets: CharacterAssetLibrary3D | null = null;
  private vehicleAssets: VehicleAssetLibrary3D | null = null;
  private lighting: LightingAtmosphere3D | null = null;
  private postProcessing: PostProcessing3D | null = null;
  private horizonGroup: THREE.Group | null = null;
  private roadSystem: BuiltRoadSystem | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private chunkGroup: THREE.Group | null = null;
  private chunkCache = new Map<string, CachedChunk3D>();
  private loadedChunksByKey = new Map<string, Chunk>();

  private playerRig: CharacterRig3D | null = null;
  private playerFpHands: FirstPersonHandsRig | null = null;
  private playerCarRig: VehicleRig3D | null = null;
  private carCockpitRig: CarCockpitRig3D | null = null;
  private currentVehicleTierId: VehicleTierId = 'compact_sedan';

  private skidMesh: THREE.InstancedMesh | null = null;
  private skidCursor = 0;
  private skidDummy = new THREE.Object3D();
  private skidCooldown = 0;
  private seenCollisionIds = new Set<number>();

  private npcRigs = new Map<string, CharacterRig3D>();
  private trafficRigs = new Map<string, { kind: ParkedVehicleKind; rig: VehicleRig3D }>();

  private lastSnapshot: GameSnapshot | null = null;
  private lastCarHealth: number | null = null;
  private simTime = 0;
  private smokeTimer = 0;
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

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qCfg.pixelRatioCap));
    renderer.setSize(host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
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
    scene.add(camera);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const matLib = createWorldMaterialLibrary3D(maxAniso, isMobile);
    const charAssets = createCharacterAssetLibrary3D();
    const vehicleAssets = createVehicleAssetLibrary3D();
    const lighting = new LightingAtmosphere3D(scene, isMobile);
    const horizon = buildHorizonValley3D(matLib);
    scene.add(horizon);
    const roadSystem = buildRoadRibbons3D(matLib);
    scene.add(roadSystem.group);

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
      plateSeed: 0,
    });
    scene.add(playerCarRig.root);

    const carCockpitRig = createCarCockpitRig3D();
    carCockpitRig.setVehicleTier(starterTier.id, starterTier.colorHex);
    playerCarRig.root.add(carCockpitRig.root);

    // Pooled asphalt tire skid/scuff marks
    const skidGeo = new THREE.PlaneGeometry(0.45, 0.24);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x111317,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    const skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, SKID_POOL_SIZE);
    skidMesh.frustumCulled = false;
    skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < SKID_POOL_SIZE; i += 1) {
      this.skidDummy.position.set(0, -100, 0);
      this.skidDummy.scale.set(0, 0, 0);
      this.skidDummy.updateMatrix();
      skidMesh.setMatrixAt(i, this.skidDummy.matrix);
    }
    skidMesh.instanceMatrix.needsUpdate = true;
    scene.add(skidMesh);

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
    this.chunkGroup = chunkGroup;
    this.playerCarRig = playerCarRig;
    this.carCockpitRig = carCockpitRig;
    this.skidMesh = skidMesh;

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
    });
    this.resizeObserver.observe(host);

    this.mounted = true;
  }

  private bindEvents(el: HTMLCanvasElement): void {
    el.addEventListener('pointerdown', this.handlePointerDown);
    el.addEventListener('pointermove', this.handlePointerMove);
    el.addEventListener('pointerup', this.handlePointerUp);
    el.addEventListener('pointercancel', this.handlePointerUp);
    el.addEventListener('wheel', this.handleWheel, { passive: false });
    el.addEventListener('contextmenu', this.handleContextMenu);
  }

  private unbindEvents(el: HTMLCanvasElement): void {
    el.removeEventListener('pointerdown', this.handlePointerDown);
    el.removeEventListener('pointermove', this.handlePointerMove);
    el.removeEventListener('pointerup', this.handlePointerUp);
    el.removeEventListener('pointercancel', this.handlePointerUp);
    el.removeEventListener('wheel', this.handleWheel);
    el.removeEventListener('contextmenu', this.handleContextMenu);
  }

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
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const out = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, out)) {
      return null;
    }
    return world3DToTile(out.x, out.z);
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

  public triggerImpactEffect(tx: number, ty: number, intensity = 0.8): void {
    this.cameraController.triggerShake(Math.min(1.2, intensity), 0.34);
    this.cameraController.triggerHitStop(intensity > 0.65 ? 0.04 : 0.018);
    if (this.lighting) {
      const p = tileToWorld3D(tx, ty, 0.9);
      this.lighting.spawnImpactBurst(p.x, p.y, p.z, intensity);
    }
  }

  /**
   * Resets transient life visuals (skid marks, impact IDs, smoke timer, cached character/NPC/traffic rigs)
   * when starting a new life so zero stale visuals carry over.
   */
  public resetLifeVisuals(): void {
    this.seenCollisionIds.clear();
    this.smokeTimer = 0;
    this.lastCarHealth = null;
    this.skidCooldown = 0;
    this.skidCursor = 0;
    if (this.skidMesh) {
      this.skidDummy.position.set(0, -100, 0);
      this.skidDummy.scale.set(0, 0, 0);
      this.skidDummy.updateMatrix();
      for (let i = 0; i < SKID_POOL_SIZE; i += 1) {
        this.skidMesh.setMatrixAt(i, this.skidDummy.matrix);
      }
      this.skidMesh.instanceMatrix.needsUpdate = true;
    }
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
  }

  private getVehicleGroundY(tx: number, ty: number): number {
    const itx = Math.floor(tx + 0.5);
    const ity = Math.floor(ty + 0.5);
    const cx = Math.floor(itx / CHUNK_SIZE);
    const cy = Math.floor(ity / CHUNK_SIZE);
    const chunk = this.loadedChunksByKey.get(chunkKey(cx, cy));
    if (!chunk) return 0.026;
    const lx = itx - cx * CHUNK_SIZE;
    const ly = ity - cy * CHUNK_SIZE;
    const tileKind =
      lx >= 0 && lx < CHUNK_SIZE && ly >= 0 && ly < CHUNK_SIZE
        ? chunk.tiles[ly * CHUNK_SIZE + lx]
        : undefined;
    if (tileKind === 'road') return 0.026;
    if (tileKind === 'bridge') return 0.10;
    return getTileTopY(tileKind);
  }

  private getGroundElevation(
    tx: number,
    ty: number,
    posture: PlayerPosture,
  ): { groundY: number; seatTopY: number; lyingSurfaceY: number } {
    const itx = Math.floor(tx + 0.5);
    const ity = Math.floor(ty + 0.5);
    const cx = Math.floor(itx / CHUNK_SIZE);
    const cy = Math.floor(ity / CHUNK_SIZE);
    const chunk = this.loadedChunksByKey.get(chunkKey(cx, cy));
    if (!chunk) {
      return { groundY: 0.14, seatTopY: 0.65, lyingSurfaceY: 0.14 };
    }
    const lx = itx - cx * CHUNK_SIZE;
    const ly = ity - cy * CHUNK_SIZE;
    const tileKind =
      lx >= 0 && lx < CHUNK_SIZE && ly >= 0 && ly < CHUNK_SIZE
        ? chunk.tiles[ly * CHUNK_SIZE + lx]
        : undefined;
    let groundY = getTileTopY(tileKind);

    // Check player_home concrete porch top (0.14 + 0.16/2 = 0.22m)
    for (const b of chunk.buildings) {
      if (b.kind === 'player_home') {
        if (
          Math.abs(tx - b.doorTile.tx) <= 0.55 &&
          ty >= b.maxTy + 0.48 &&
          ty <= b.maxTy + 0.96
        ) {
          groundY = Math.max(groundY, 0.22);
        }
      }
    }

    let seatTopY = 0.65;
    let lyingSurfaceY = groundY;

    if (posture === 'lying') {
      for (const furn of chunk.furniture) {
        if (
          (furn.kind === 'bed' || furn.kind === 'medical_bed') &&
          Math.hypot(furn.tx - tx, furn.ty - ty) < 1.15
        ) {
          lyingSurfaceY = 0.73;
          break;
        }
      }
    } else if (posture === 'seated') {
      let foundSeat = false;
      for (const furn of chunk.furniture) {
        if (
          (furn.kind === 'sofa' || furn.kind === 'chair') &&
          Math.hypot(furn.tx - tx, furn.ty - ty) < 1.05
        ) {
          seatTopY = furn.kind === 'chair' ? 0.665 : 0.64;
          foundSeat = true;
          break;
        }
      }
      if (!foundSeat) {
        for (const prop of chunk.streetProps) {
          if (prop.kind === 'bench' && Math.hypot(prop.tx - tx, prop.ty - ty) < 1.1) {
            seatTopY = 0.65;
            break;
          }
        }
      }
    }

    return { groundY, seatTopY, lyingSurfaceY };
  }

  private syncChunks(chunks: Chunk[]): void {
    if (!this.chunkGroup || !this.matLib) return;
    this.loadedChunksByKey.clear();
    const needed = new Set<string>();
    for (const chunk of chunks) {
      const key = chunkKey(chunk.cx, chunk.cy);
      this.loadedChunksByKey.set(key, chunk);
      needed.add(key);
      if (this.chunkCache.has(key)) continue;

      const group = new THREE.Group();
      const terrain = buildChunkTerrain3D(
        chunk,
        this.matLib,
        this.roadSystem?.roadCorridorMask,
      );
      group.add(terrain.group);

      const buildings = buildChunkBuildings3D(chunk, this.matLib);
      for (const b of buildings) {
        group.add(b.root);
      }

      const streetscape = buildChunkStreetscape3D(chunk, this.matLib);
      group.add(streetscape.group);

      const parkedCars: VehicleRig3D[] = [];
      for (const pv of chunk.parkedVehicles) {
        const rig = createVehicleRig3D(
          pv.kind,
          pv.color,
          this.vehicleAssets ?? undefined,
          { plateSeed: pv.tx * 73 + pv.ty * 31 },
        );
        const lx = pv.tx - chunk.cx * CHUNK_SIZE;
        const ly = pv.ty - chunk.cy * CHUNK_SIZE;
        const pvTile =
          lx >= 0 && lx < CHUNK_SIZE && ly >= 0 && ly < CHUNK_SIZE
            ? chunk.tiles[ly * CHUNK_SIZE + lx]
            : undefined;
        const pvGroundY =
          pvTile === 'road' ? 0.026 : pvTile === 'bridge' ? 0.10 : getTileTopY(pvTile);
        updateVehicleRig3D(rig, {
          x: pv.tx,
          y: pv.ty,
          groundY: pvGroundY,
          heading: cardinalToHeading(pv.facing),
          steeringAngle: 0,
          wheelSpinPhase: 0,
          pitch: 0,
          roll: 0,
          headlightsOn: false,
          brakeLightsOn: false,
          reverseLightsOn: false,
          hasDriver: false,
        });
        group.add(rig.root);
        parkedCars.push(rig);
      }

      this.chunkGroup.add(group);
      this.chunkCache.set(key, { key, group, buildings, streetscape, parkedCars });
    }

    // Evict out-of-range chunks cleanly
    for (const [key, entry] of this.chunkCache.entries()) {
      if (!needed.has(key)) {
        for (const car of entry.parkedCars) {
          disposeVehicleRig3D(car);
        }
        this.chunkGroup.remove(entry.group);
        disposeGroup(entry.group);
        this.chunkCache.delete(key);
      }
    }

    // Keep GPU puddle decals synchronized with loaded chunks
    this.lighting?.syncChunkPuddles(chunks);
  }

  public render(snapshot: GameSnapshot, chunks: Chunk[], rawDt: number): void {
    if (!this.mounted || !this.renderer || !this.scene || !this.camera || !this.lighting || !this.matLib) {
      return;
    }

    this.lastSnapshot = snapshot;
    const isShowcase = this.menuShowcaseMode;
    const paused = !isShowcase && (snapshot.speed === 0 || snapshot.status === 'dead');
    const dt = this.cameraController.consumeHitStop(Math.min(0.1, Math.max(0.001, rawDt)));
    if (isShowcase) {
      this.menuShowcaseElapsed += Math.min(0.05, Math.max(0.001, rawDt));
    } else if (!paused) {
      this.simTime += dt;
    }

    // Detect vehicle impact via carHealth delta to fire shake & spark burst immediately
    if (this.lastCarHealth !== null && snapshot.carHealth < this.lastCarHealth - 0.8) {
      const dmg = this.lastCarHealth - snapshot.carHealth;
      this.triggerImpactEffect(snapshot.car.x, snapshot.car.y, Math.min(1.15, 0.35 + dmg * 0.06));
    }
    this.lastCarHealth = snapshot.carHealth;

    this.syncChunks(chunks);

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
        });
    this.camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    this.camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    if (Math.abs(this.camera.fov - pose.fov) > 0.05) {
      this.camera.fov = pose.fov;
      this.camera.updateProjectionMatrix();
    }

    const nowPerf = performance.now();
    if (!isShowcase && this.callbacks.onCameraChange && nowPerf - this.lastCamUiEmit > 110) {
      this.lastCamUiEmit = nowPerf;
      const iso = this.cameraController.getIsoAngles();
      this.callbacks.onCameraChange(
        effectiveMode === 'isometric' ? iso.yaw : ('lookHeading' in pose ? pose.lookHeading : iso.yaw),
        iso.pitch,
      );
    }

    // Collect nearest street lights & update sky/IBL/lighting BEFORE vehicle beams so night factor is exact
    const focus = isShowcase
      ? tileToWorld3D(MENU_SHOWCASE_CENTER_TX, MENU_SHOWCASE_CENTER_TY, 0)
      : tileToWorld3D(
          snapshot.car.inCar ? snapshot.car.x : snapshot.player.x,
          snapshot.car.inCar ? snapshot.car.y : snapshot.player.y,
          0,
        );
    const streetLightCandidates: Array<{ x: number; y: number; z: number; dSq: number }> = [];
    const allBuildings: BuiltBuilding3D[] = [];
    const allStreetscapes: BuiltChunkStreetscape[] = [];
    for (const c of this.chunkCache.values()) {
      for (const b of c.buildings) allBuildings.push(b);
      allStreetscapes.push(c.streetscape);
      for (const sl of c.streetscape.streetLights) {
        const dSq = (sl.x - focus.x) ** 2 + (sl.z - focus.z) ** 2;
        if (dSq < 1800) {
          streetLightCandidates.push({ x: sl.x, y: sl.y, z: sl.z, dSq });
        }
      }
    }
    streetLightCandidates.sort((a, b) => a.dSq - b.dSq);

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
        hasUmbrella: isRaining && snapshot.player.currentBuildingId === null && !isFpFoot,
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
        plateSeed: 0,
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
        if (carSpeedAbs > 1.8 && Math.sin(this.simTime * 28) > 0.72) {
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
    if (this.carCockpitRig) {
      let hasTrafficBehind = false;
      if (isFpCar && snapshot.trafficVehicles.length > 0) {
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
        isFpCar,
        {
          appearance: snapshot.player.appearance,
          lightsOnFactor,
          skyZenithHex: skyMood.zenithColor.getHex(),
          skyHorizonHex: skyMood.horizonColor.getHex(),
          cityName,
          clockText,
          hasTrafficBehind,
        },
      );
    }

    // Update active NPCs (skipping residents who are at_home) with full appearanceKey sync + LOD hysteresis
    const activeNpcIds = new Set<string>();
    const camPos = this.camera.position;
    for (const npc of snapshot.npcs) {
      if (npc.activity === 'at_home') continue;
      activeNpcIds.add(npc.id);
      const npcApp = deriveNpcCharacterAppearance(npc.personaId, npc.appearance, npc.age);
      const npcKey = getAppearanceKey(npcApp);
      const npcWorld = tileToWorld3D(npc.x, npc.y, 0);
      const camDist = Math.hypot(npcWorld.x - camPos.x, npcWorld.z - camPos.z);

      let rig = this.npcRigs.get(npc.id);
      const desiredLod: 1 | 2 = rig
        ? rig.lod === 1 && camDist > NPC_LOD2_ENTER_M
          ? 2
          : rig.lod === 2 && camDist < NPC_LOD1_ENTER_M
            ? 1
            : rig.lod
        : camDist < 14.0
          ? 1
          : 2;

      if (!rig || rig.appearanceKey !== npcKey || rig.lod !== desiredLod) {
        if (rig) {
          this.scene.remove(rig.root);
          disposeCharacterRig3D(rig);
        }
        rig = createCharacterRig3D(npcApp, this.charAssets ?? undefined, desiredLod);
        this.npcRigs.set(npc.id, rig);
        this.scene.add(rig.root);
      }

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
        hasUmbrella: isRaining && npc.activity !== 'talking',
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

    // Update dynamic NPC traffic vehicles with sculpted driver busts & clean GPU disposal on eviction
    const activeTrafficIds = new Set<string>();
    for (const tv of snapshot.trafficVehicles) {
      activeTrafficIds.add(tv.id);
      let entry = this.trafficRigs.get(tv.id);
      if (!entry || entry.kind !== tv.kind) {
        if (entry) {
          this.scene.remove(entry.rig.root);
          disposeVehicleRig3D(entry.rig);
        }
        let seed = 0;
        for (let i = 0; i < tv.id.length; i += 1) {
          seed = (seed * 31 + tv.id.charCodeAt(i)) | 0;
        }
        const rig = createVehicleRig3D(tv.kind, tv.color, this.vehicleAssets ?? undefined, {
          plateSeed: seed,
        });
        entry = { kind: tv.kind, rig };
        this.trafficRigs.set(tv.id, entry);
        this.scene.add(rig.root);
      }
      const driverApp = deriveNpcCharacterAppearance(
        tv.driverPersonaId,
        {
          skinHex: tv.driverAppearance.skinHex,
          hairHex: tv.driverAppearance.hairHex,
          shirtHex: tv.driverAppearance.shirtHex,
          pantsHex: 0x334155,
          accentHex: 0xe2e8f0,
        },
        30,
      );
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
      });
    }
    for (const [id, entry] of this.trafficRigs.entries()) {
      if (!activeTrafficIds.has(id)) {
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

    // Fire rich proportional shake, micro hit-stop, and spark bursts for each new CollisionFeedbackEvent
    for (const ev of snapshot.collisionEvents) {
      if (!this.seenCollisionIds.has(ev.id)) {
        this.seenCollisionIds.add(ev.id);
        this.triggerImpactEffect(ev.x, ev.y, Math.min(1.35, ev.magnitude / 6.0));
      }
    }
    if (this.seenCollisionIds.size > 128) {
      this.seenCollisionIds.clear();
    }

    // Stamp dark asphalt skid marks behind rear tires during hard braking or lateral drift
    if (!paused && this.skidMesh && snapshot.car.inCar) {
      this.skidCooldown -= dt;
      const skidding =
        (snapshot.car.brakeLightsOn && Math.abs(snapshot.car.speed) > 2.4) ||
        Math.abs(snapshot.car.lateralVelocity) > 1.15;
      if (skidding && this.skidCooldown <= 0) {
        this.skidCooldown = 0.045;
        const cosH = Math.cos(snapshot.car.heading);
        const sinH = Math.sin(snapshot.car.heading);
        const cPos = tileToWorld3D(snapshot.car.x, snapshot.car.y, 0.03);
        const rx = -sinH;
        const rz = cosH;
        for (const side of [-0.72, 0.72]) {
          const idx = this.skidCursor;
          this.skidCursor = (this.skidCursor + 1) % SKID_POOL_SIZE;
          this.skidDummy.position.set(
            cPos.x - cosH * 1.3 + rx * side,
            0.032,
            cPos.z - sinH * 1.3 + rz * side,
          );
          this.skidDummy.rotation.set(0, -snapshot.car.heading, 0);
          this.skidDummy.scale.set(1, 1, 1);
          this.skidDummy.updateMatrix();
          this.skidMesh.setMatrixAt(idx, this.skidDummy.matrix);
        }
        this.skidMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // GPU foliage wind sway & river water normal scrolling (gentle breeze in menu showcase; frozen when paused)
    const envWindTime = isShowcase ? this.simTime + this.menuShowcaseElapsed * 0.5 : this.simTime;
    this.matLib.setWindTime(envWindTime);
    if (!paused) {
      this.matLib.updateWaterScroll(envWindTime);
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
        // Keep slight front-3/4 key floor so hands always read clearly even in dim interiors
        this.vmSunLight.position.set(
          this.vmSunDir.x * 2 + 0.6,
          Math.max(0.5, this.vmSunDir.y * 2 + 1.0),
          this.vmSunDir.z * 2 + 1.2,
        );
      }
    }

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
    this.carCockpitRig?.dispose();
    this.carCockpitRig = null;
    for (const entry of this.chunkCache.values()) {
      for (const car of entry.parkedCars) {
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
    if (this.skidMesh) {
      this.scene?.remove(this.skidMesh);
      this.skidMesh.geometry.dispose();
      (this.skidMesh.material as THREE.Material).dispose();
      this.skidMesh = null;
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
  }
}
