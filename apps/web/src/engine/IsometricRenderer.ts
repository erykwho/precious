import {
  Application,
  Container,
  Graphics,
  Sprite,
  Text,
  TextStyle,
  Texture,
} from 'pixi.js';
import {
  BuildingFootprint,
  BuildingPalette,
  CHUNK_SIZE,
  Chunk,
  EdgeKind,
  GameSnapshot,
  NpcSnapshot,
  Poi,
  PoiKind,
  RoomKind,
  TileKind,
  TrafficLightAxis,
  WORLD_SIZE_TILES,
  WeatherKind,
  chunkKey,
  edgeKey,
  getCityAtTile,
  getTrafficLightPhase,
  isResidentialBuildingKind,
  roomKey,
  tileKey,
} from '@precious/core';
import {
  drawGroundEdgeTransitions,
  hash01,
  hash2d,
  type WallEdgeMode,
  type WallMaterialKind,
} from '../assets/proceduralMaterials';
import { SpriteAtlas, loadSpriteAtlas } from '../assets/spriteRegistry';
import {
  HOSTILE_NPC_APPEARANCE,
  PLAYER_APPEARANCE,
  type ArticulatedCharacterState,
  type CharacterAppearance,
  deriveNpcHairStyle,
  updateArticulatedCharacter,
} from './characterRenderer';
import {
  computeIdleVibrationZ,
  getPlayerCarLightAnchors,
} from './vehicleMath';
import {
  VehicleEffectsRenderer,
  drawCarHornRipple,
  renderPlayerCar3D,
} from './vehicleRenderer';
import {
  OUTDOOR_OPEN_SKY,
  OUTDOOR_WET_PAVED,
  computeAmbientGrade,
  computeCastShadowParams,
  computeOutdoorTileFlags,
  type AmbientGrade,
} from './lightingMath';
import {
  AtmosphereSystem,
  LightSpritePool,
  extractBuildingShadowCasters,
  extractInteriorAoEdges,
  extractParkedVehicleCasters,
  extractPropShadowCasters,
  renderDynamicShadows,
  renderInteriorWallAo,
  type BuildingShadowCaster,
  type InteriorAoEdge,
  type ParkedVehicleShadowCaster,
  type PropShadowCaster,
} from './lightingSystem';
import { HALF_TILE_H, HALF_TILE_W, tileToWorld, worldToTileFloat } from './isoMath';
import {
  BUILDING_ARCHETYPE_THEME,
  type RooftopFlagAnchor,
  bakeBuildingShadows,
  buildPitchedResidentialRoof,
  createBuildingGroundDetails,
  createEdgeStyleOverlay,
  decorateBuildingRoof,
  drawEdgeStateOverlay,
  drawRooftopFlag,
  getWindowLightWorldPos,
  resolveBuildingWallMaterial,
  resolveFlatRoofVariant,
} from './buildingExteriorRenderer';
import { FurnitureVisual, createFurnitureVisual, drawApplianceEffect } from './furnitureRenderer';
import {
  AnimatedWaterProp,
  bakeChunkDecals,
  computeWaterPalette,
  createParkedVehicleVisual,
  createStreetPropVisual,
  drawAnimatedPuddleOverlay,
  isoLocal,
  renderAnimatedWaterPropOverlay,
  shadeHex,
} from './streetscapeRenderer';

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.4;
const TAP_THRESHOLD_PX = 12;

const TINT_VISIBLE = 0xffffff;
const TINT_VISIBLE_LIT = 0xfff4d2;
const TINT_VISIBLE_DIM = 0xb8c7dc;
const TINT_VISIBLE_DIM_NIGHT = 0x6b7c93;
const TINT_SEARCHED = 0xa8b8cc;
const TINT_EXPLORED = 0x7e8fa6;
const TINT_UNSEEN = 0x435066;

const FACADE_TINT: Record<BuildingPalette, number> = {
  terracotta: 0xffffff,
  slate: 0xdbeafe,
  brick: 0xfed7aa,
};

const POI_STYLE: Record<
  PoiKind,
  { top: number; left: number; right: number; badge: string; height: number }
> = {
  home: {
    top: 0x38bdf8,
    left: 0x0284c7,
    right: 0x0369a1,
    badge: 'CASA',
    height: 30,
  },
  work: {
    top: 0xfbbf24,
    left: 0xd97706,
    right: 0xb45309,
    badge: 'TRABALHO',
    height: 38,
  },
  market: {
    top: 0x34d399,
    left: 0x059669,
    right: 0x047857,
    badge: 'MERCADO',
    height: 26,
  },
};

const LABEL_TEXT_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 10,
  fontWeight: '700',
  fill: 0xf8fafc,
  stroke: { color: 0x0f172a, width: 3 },
});

const PROP_LABEL_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 9,
  fontWeight: '700',
  fill: 0xe0f2fe,
  stroke: { color: 0x0f172a, width: 3 },
});

function drawIsoBox(
  g: Graphics,
  cx: number,
  cy: number,
  height: number,
  topColor: number,
  leftColor: number,
  rightColor: number,
): void {
  const insetW = HALF_TILE_W * 0.84;
  const insetH = HALF_TILE_H * 0.84;

  g.poly([
    cx,
    cy - insetH - height,
    cx + insetW,
    cy - height,
    cx,
    cy + insetH - height,
    cx - insetW,
    cy - height,
  ]).fill(topColor);

  g.poly([
    cx - insetW,
    cy - height,
    cx,
    cy + insetH - height,
    cx,
    cy + insetH,
    cx - insetW,
    cy,
  ]).fill(leftColor);

  g.poly([
    cx + insetW,
    cy - height,
    cx,
    cy + insetH - height,
    cx,
    cy + insetH,
    cx + insetW,
    cy,
  ]).fill(rightColor);
}

interface WorldBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface PuddleAnchor {
  x: number;
  y: number;
  phase: number;
  variant: number;
}

interface DynamicRainPuddle {
  x: number;
  y: number;
  phase: number;
  variant: number;
  minIntensity: number;
  scale: number;
}

interface DynamicEdgeRef {
  tx: number;
  ty: number;
  side: 'north' | 'west';
  sprite: Sprite;
  overlay: Graphics | null;
  stateOverlay: Graphics | null;
  lastStateKey: string;
  lastTexKey: string;
  material: WallMaterialKind;
  buildingId: string | null;
  facadeTint: number;
  isExteriorFront: boolean;
  isExteriorBack: boolean;
}

interface BuildingRoofRef {
  buildingId: string;
  container: Container;
  alpha: number;
}

interface StreetLightAnchor {
  tx: number;
  ty: number;
  x: number;
  y: number;
  headX: number;
  headY: number;
  kind: 'streetlamp' | 'lantern_post';
}

interface WindowLightAnchor {
  tx: number;
  ty: number;
  side: 'north' | 'west';
  eKey: string;
  buildingId: string | null;
  isPlayerHome: boolean;
  isCommercial: boolean;
  rKey: string | null;
  panePoly: number[];
  spillX: number;
  spillY: number;
  lateNightHash: number;
}

interface SignLightAnchor {
  groundTx: number;
  groundTy: number;
  x: number;
  y: number;
  rx: number;
  ry: number;
  color: number;
  buildingId: string;
}

interface RainDropSeed {
  u0: number;
  v0: number;
  speed: number;
  len: number;
  splashPhase: number;
}

interface TrafficLightAnchor {
  tx: number;
  ty: number;
  x: number;
  y: number;
  lensX: number;
  lensRedY: number;
  lensYellowY: number;
  lensGreenY: number;
  axis: TrafficLightAxis;
}

interface KioskLightAnchor {
  tx: number;
  ty: number;
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  color: number;
}

interface WindSwayProp {
  target: Container | Sprite | Graphics;
  x: number;
  y: number;
  phase: number;
  strength: number;
}

interface FloatingFeedbackSlot {
  active: boolean;
  text: Text;
  baseX: number;
  baseY: number;
  age: number;
  duration: number;
  risePx: number;
}

const MAX_FLOATING_FEEDBACK = 16;

interface BuiltChunk {
  chunk: Chunk;
  worldBounds: WorldBounds;
  outdoorGroundContainer: Container;
  interiorGroundContainer: Container;
  decalGraphics: Graphics;
  rugItems: Array<Container | Sprite | Graphics>;
  depthItems: Array<Container | Sprite | Graphics | Text>;
  roofs: BuildingRoofRef[];
  roofByBuildingId: Map<string, BuildingRoofRef>;
  interiorFloors: Map<string, { sprite: Sprite; buildingId: string | null; roomKind: RoomKind }>;
  edges: DynamicEdgeRef[];
  furniture: FurnitureVisual[];
  streetPropVisuals: Map<string, { root: Container | Sprite | Graphics; interactive: boolean }>;
  streetLights: StreetLightAnchor[];
  trafficLights: TrafficLightAnchor[];
  kioskLights: KioskLightAnchor[];
  windSwayProps: WindSwayProp[];
  rooftopFlags: RooftopFlagAnchor[];
  windowLights: WindowLightAnchor[];
  signLights: SignLightAnchor[];
  waterProps: AnimatedWaterProp[];
  puddles: PuddleAnchor[];
  rainPuddles: DynamicRainPuddle[];
  outdoorTileMask: Uint8Array;
  buildingShadowCasters: BuildingShadowCaster[];
  propShadowCasters: PropShadowCaster[];
  parkedVehicleCasters: ParkedVehicleShadowCaster[];
  interiorAoEdges: InteriorAoEdge[];
  hasBuilding(buildingId: string): boolean;
}

function findBuildingForTile(
  buildings: ReadonlyArray<BuildingFootprint>,
  tx: number,
  ty: number,
): BuildingFootprint | null {
  return (
    buildings.find((b) => tx >= b.minTx && tx <= b.maxTx && ty >= b.minTy && ty <= b.maxTy) ?? null
  );
}

function findBuildingForEdge(
  buildings: ReadonlyArray<BuildingFootprint>,
  rooms: Record<string, RoomKind>,
  tx: number,
  ty: number,
  side: 'north' | 'west',
): { building: BuildingFootprint | null; isExteriorFront: boolean; isExteriorBack: boolean } {
  for (const b of buildings) {
    const inNorthSpan = side === 'north' && tx >= b.minTx && tx <= b.maxTx && ty >= b.minTy && ty <= b.maxTy + 1;
    const inWestSpan = side === 'west' && ty >= b.minTy && ty <= b.maxTy && tx >= b.minTx && tx <= b.maxTx + 1;
    if (!inNorthSpan && !inWestSpan) {
      continue;
    }

    if (side === 'north') {
      const inNorth = rooms[tileKey(tx, ty - 1)] !== undefined;
      const inSouth = rooms[tileKey(tx, ty)] !== undefined;
      if (inNorth || inSouth) {
        if (inNorth && !inSouth) {
          return { building: b, isExteriorFront: true, isExteriorBack: false };
        }
        if (!inNorth && inSouth) {
          return { building: b, isExteriorFront: false, isExteriorBack: true };
        }
        return { building: b, isExteriorFront: false, isExteriorBack: false };
      }
      // Fallback to bbox for buildings without room data
      if (ty === b.maxTy + 1) {
        return { building: b, isExteriorFront: true, isExteriorBack: false };
      }
      if (ty === b.minTy) {
        return { building: b, isExteriorFront: false, isExteriorBack: true };
      }
      return { building: b, isExteriorFront: false, isExteriorBack: false };
    }

    const inWest = rooms[tileKey(tx - 1, ty)] !== undefined;
    const inEast = rooms[tileKey(tx, ty)] !== undefined;
    if (inWest || inEast) {
      if (inWest && !inEast) {
        return { building: b, isExteriorFront: true, isExteriorBack: false };
      }
      if (!inWest && inEast) {
        return { building: b, isExteriorFront: false, isExteriorBack: true };
      }
      return { building: b, isExteriorFront: false, isExteriorBack: false };
    }
    if (tx === b.maxTx + 1) {
      return { building: b, isExteriorFront: true, isExteriorBack: false };
    }
    if (tx === b.minTx) {
      return { building: b, isExteriorFront: false, isExteriorBack: true };
    }
    return { building: b, isExteriorFront: false, isExteriorBack: false };
  }
  return { building: null, isExteriorFront: false, isExteriorBack: false };
}

interface ResidentNpcVisual {
  container: Container;
  body: Graphics;
  label: Text;
  appearance: CharacterAppearance;
  characterState: ArticulatedCharacterState;
}

export interface IsometricRendererCallbacks {
  onTileTap: (tx: number, ty: number) => void;
  onTileSteer?: (tx: number, ty: number) => void;
  onNpcTap?: (npcId: string) => void;
  onCarTap?: () => void;
}

export class IsometricRenderer {
  private readonly app = new Application();
  private readonly worldContainer = new Container();
  private readonly groundLayer = new Container();
  private readonly decalLayer = new Container();
  private readonly waterDecalLayer = new Graphics();
  private readonly wetReflectionPool = new LightSpritePool(96, false);
  private readonly shadowLayer = new Graphics();
  private readonly interiorAoLayer = new Graphics();
  private readonly rugLayer = new Container();
  private readonly pathLayer = new Graphics();
  private readonly highlightLayer = new Graphics();
  private readonly depthLayer = new Container();
  private readonly roofLayer = new Container();
  private readonly ambientGradeSprite = new Sprite(Texture.WHITE);
  private readonly lightPool = new LightSpritePool(160, true);
  private readonly vignetteSprite = new Sprite(Texture.WHITE);
  private readonly atmosphere = new AtmosphereSystem();
  private readonly weatherLayer = new Graphics();
  private readonly vehicleEffects = new VehicleEffectsRenderer();
  private readonly rainDrops: RainDropSeed[] = [];
  private weatherTime = 0;
  private waterTime = 0;
  private vehicleAnimTime = 0;
  private simEffectTime = 0;
  private lastHornMaxTimer = 0;
  private lastCarIdleJitterZ = 0;

  // Pre-allocated reusable Sets (zero per-frame Set allocations)
  private readonly activeChunkKeysSet = new Set<string>();
  private readonly visibleTilesSet = new Set<string>();
  private readonly exploredTilesSet = new Set<string>();
  private readonly litRoomsSet = new Set<string>();
  private readonly activeAppliancesSet = new Set<string>();
  private readonly lockedDoorsSet = new Set<string>();
  private readonly openWindowsSet = new Set<string>();
  private readonly closedCurtainsSet = new Set<string>();
  private readonly searchedContainersSet = new Set<string>();
  private readonly drawnHighlightSet = new Set<string>();
  private readonly activeNpcIdsSet = new Set<string>();
  private readonly visibleChunkMap = new Map<string, Chunk>();

  // M5 World-space pooled diegetic micro-feedback layer
  private readonly feedbackLayer = new Container();
  private readonly feedbackPool: FloatingFeedbackSlot[] = [];
  private readonly seenFeedbackIds = new Set<string>();

  private readonly playerContainer = new Container();
  private readonly playerBody = new Graphics();
  private readonly playerCharState: ArticulatedCharacterState = {
    graphics: this.playerBody,
    lastPoseKey: '',
  };
  private readonly playerOverlay = new Graphics();

  private readonly carContainer = new Container();
  private readonly carGraphics = new Graphics();
  private readonly carHornOverlay = new Graphics();

  private readonly npcContainer = new Container();
  private readonly hostileNpcBody = new Graphics();
  private readonly hostileNpcCharState: ArticulatedCharacterState = {
    graphics: this.hostileNpcBody,
    lastPoseKey: '',
  };
  private readonly npcOverlay = new Graphics();

  private readonly residentVisuals = new Map<string, ResidentNpcVisual>();
  private lastNpcs: NpcSnapshot[] = [];
  private lastCarPos: { x: number; y: number; inCar: boolean } | null = null;

  private readonly builtChunks = new Map<string, BuiltChunk>();
  private readonly callbacks: IsometricRendererCallbacks;

  private atlas: SpriteAtlas | null = null;
  private containerEl: HTMLElement | null = null;
  private initialized = false;
  private destroyed = false;

  private camX = 0;
  private camY = 0;
  private zoom = 1.25;
  private followPlayer = true;
  private mapNavigationMode = false;
  private animTime = 0;
  private lastSeed = '';

  // Pointer & touch gesture tracking
  private activePointers = new Map<number, { x: number; y: number }>();
  private dragStart: { x: number; y: number } | null = null;
  private dragMoved = false;
  private lastPanPoint: { x: number; y: number } | null = null;
  private lastPinchDist: number | null = null;
  private isSteering = false;
  private holdClientPos: { x: number; y: number } | null = null;
  private holdElapsed = 0;
  private lastSteerTile: { tx: number; ty: number } | null = null;

  constructor(callbacks: IsometricRendererCallbacks) {
    this.callbacks = callbacks;
    let s = 0x5241494e; // 'RAIN' deterministic LCG seed
    const nextRand = (): number => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 340; i += 1) {
      this.rainDrops.push({
        u0: nextRand(),
        v0: nextRand(),
        speed: 0.72 + nextRand() * 0.56,
        len: 0.7 + nextRand() * 0.6,
        splashPhase: nextRand(),
      });
    }
  }

  public async mount(container: HTMLElement): Promise<void> {
    this.containerEl = container;
    await this.app.init({
      resizeTo: container,
      backgroundColor: 0x0f172a,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    });

    if (this.destroyed) {
      this.app.destroy(true);
      return;
    }

    this.atlas = await loadSpriteAtlas();
    if (this.destroyed) {
      this.app.destroy(true);
      return;
    }

    container.appendChild(this.app.canvas);
    this.app.canvas.style.display = 'block';
    this.app.canvas.style.width = '100%';
    this.app.canvas.style.height = '100%';
    this.app.canvas.style.touchAction = 'none';

    this.depthLayer.sortableChildren = true;
    this.rugLayer.sortableChildren = true;
    this.roofLayer.sortableChildren = true;

    this.playerContainer.addChild(this.playerBody);
    this.playerContainer.addChild(this.playerOverlay);
    this.depthLayer.addChild(this.playerContainer);

    this.carContainer.addChild(this.carGraphics);
    this.carContainer.addChild(this.carHornOverlay);
    this.depthLayer.addChild(this.carContainer);

    this.npcContainer.addChild(this.hostileNpcBody);
    this.npcContainer.addChild(this.npcOverlay);
    this.npcContainer.visible = false;
    this.depthLayer.addChild(this.npcContainer);

    this.worldContainer.addChild(this.groundLayer);
    this.worldContainer.addChild(this.decalLayer);
    this.worldContainer.addChild(this.waterDecalLayer);
    this.worldContainer.addChild(this.wetReflectionPool.container);
    this.worldContainer.addChild(this.shadowLayer);
    this.worldContainer.addChild(this.interiorAoLayer);
    this.worldContainer.addChild(this.rugLayer);
    this.worldContainer.addChild(this.pathLayer);
    this.worldContainer.addChild(this.highlightLayer);
    this.worldContainer.addChild(this.vehicleEffects.graphics);
    this.worldContainer.addChild(this.depthLayer);
    this.worldContainer.addChild(this.roofLayer);

    this.atmosphere.init(this.atlas.materials.lighting);
    this.worldContainer.addChild(this.atmosphere.cloudShadowLayer);

    // Pre-allocate zero-alloc floating feedback pool in world space (above roofs)
    this.feedbackPool.length = 0;
    for (let i = 0; i < MAX_FLOATING_FEEDBACK; i += 1) {
      const style = new TextStyle({
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: 12,
        fontWeight: '800',
        fill: 0xf8fafc,
        stroke: { color: 0x0f172a, width: 3.5 },
      });
      const text = new Text({ text: '', style });
      text.anchor.set(0.5, 1);
      text.visible = false;
      this.feedbackLayer.addChild(text);
      this.feedbackPool.push({
        active: false,
        text,
        baseX: 0,
        baseY: 0,
        age: 0,
        duration: 1.45,
        risePx: 28,
      });
    }
    this.worldContainer.addChild(this.feedbackLayer);

    this.ambientGradeSprite.blendMode = 'multiply';
    this.ambientGradeSprite.anchor.set(0, 0);
    this.ambientGradeSprite.visible = false;

    this.vignetteSprite.texture = this.atlas.getLight('vignette_radial');
    this.vignetteSprite.anchor.set(0, 0);

    this.app.stage.addChild(this.worldContainer);
    this.app.stage.addChild(this.ambientGradeSprite);
    this.app.stage.addChild(this.lightPool.container);
    this.app.stage.addChild(this.vignetteSprite);
    this.app.stage.addChild(this.atmosphere.mistLayer);
    this.app.stage.addChild(this.weatherLayer);

    this.bindInputEvents(this.app.canvas);
    this.initialized = true;
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.initialized) {
      this.clearAllChunks();
      this.residentVisuals.clear();
      this.lastNpcs = [];
      this.playerCharState.lastPoseKey = '';
      this.hostileNpcCharState.lastPoseKey = '';
      this.resetFloatingFeedback();
      this.feedbackPool.length = 0;
      this.vehicleEffects.clearReferences();
      this.lightPool.clearReferences();
      this.wetReflectionPool.clearReferences();
      this.atmosphere.clearReferences();
      this.unbindInputEvents(this.app.canvas);
      this.app.destroy(true, { children: true });
      this.initialized = false;
    }
    this.builtChunks.clear();
    this.containerEl = null;
  }

  public zoomIn(): void {
    this.zoom = Math.min(MAX_ZOOM, this.zoom * 1.2);
  }

  public zoomOut(): void {
    this.zoom = Math.max(MIN_ZOOM, this.zoom / 1.2);
  }

  public recenterOnPlayer(): void {
    this.followPlayer = true;
  }

  public setMapNavigationMode(enabled: boolean): void {
    this.mapNavigationMode = enabled;
    this.isSteering = false;
    this.holdClientPos = null;
    this.holdElapsed = 0;
    this.lastSteerTile = null;
    if (!enabled) {
      this.followPlayer = true;
    }
  }

  public render(snapshot: GameSnapshot, visibleChunks: Chunk[], dtSeconds: number): void {
    if (!this.initialized || this.destroyed || !this.atlas) {
      return;
    }

    this.animTime += dtSeconds;
    if (snapshot.speed > 0 && snapshot.status === 'alive') {
      this.simEffectTime += Math.min(Math.max(0, dtSeconds), 0.25) * Math.min(snapshot.speed, 2);
    }

    if (this.lastSeed !== snapshot.seed) {
      this.clearAllChunks();
      for (const visual of this.residentVisuals.values()) {
        this.depthLayer.removeChild(visual.container);
        visual.container.destroy({ children: true });
      }
      this.residentVisuals.clear();
      this.lastNpcs = [];
      this.playerCharState.lastPoseKey = '';
      this.hostileNpcCharState.lastPoseKey = '';
      this.vehicleAnimTime = 0;
      this.simEffectTime = 0;
      this.lastHornMaxTimer = 0;
      this.lastCarIdleJitterZ = 0;
      this.resetFloatingFeedback();
      this.vehicleEffects.reset();
      this.lastSeed = snapshot.seed;
      this.followPlayer = true;
    }

    const hour = snapshot.clock.hour + snapshot.clock.minute / 60;
    const weatherKind: WeatherKind = snapshot.weather?.kind ?? 'clear';
    const weatherIntensity = snapshot.weather?.intensity ?? 0;
    const ambientGrade = computeAmbientGrade(hour, weatherKind, weatherIntensity);
    const shadowParams = computeCastShadowParams(hour, weatherKind, weatherIntensity);

    this.syncChunks(visibleChunks);
    this.updateCamera(snapshot, dtSeconds);
    this.updateHouseVisibilityAndCutaway(snapshot, dtSeconds, ambientGrade);
    this.renderWeather(snapshot, dtSeconds);
    this.renderAnimatedWater(snapshot, dtSeconds, ambientGrade);
    this.updateLivingStreetscape(snapshot);
    this.renderPath(snapshot);
    this.renderProximityHighlight(snapshot);
    this.renderActors(snapshot, dtSeconds, shadowParams.active);
    this.updateFloatingFeedback(snapshot, dtSeconds);
    renderDynamicShadows(
      this.shadowLayer,
      shadowParams,
      snapshot,
      this.builtChunks.values(),
      this.getViewBounds(280),
    );
    renderInteriorWallAo(
      this.interiorAoLayer,
      snapshot,
      this.builtChunks.values(),
      this.visibleTilesSet,
      this.exploredTilesSet,
      this.litRoomsSet,
    );
    this.updateHoldSteering(dtSeconds);
    this.renderDayNightOverlay(ambientGrade);
    this.renderWorldLighting(snapshot, hour, weatherKind, ambientGrade);
    this.atmosphere.update(
      dtSeconds,
      snapshot.status === 'alive',
      snapshot.speed,
      hour,
      ambientGrade.nightFactor,
      weatherKind,
      weatherIntensity,
      snapshot.visibility.currentBuildingId !== null,
      this.getViewBounds(240),
      this.app.screen.width,
      this.app.screen.height,
    );
  }

  private static refillSet(target: Set<string>, source?: ReadonlyArray<string>): void {
    target.clear();
    if (!source) {
      return;
    }
    for (let i = 0; i < source.length; i += 1) {
      target.add(source[i]!);
    }
  }

  private getViewBounds(pad = 220): WorldBounds {
    const halfW = this.app.screen.width / (2 * this.zoom);
    const halfH = this.app.screen.height / (2 * this.zoom);
    return {
      minX: this.camX - halfW - pad,
      maxX: this.camX + halfW + pad,
      minY: this.camY - halfH - pad,
      maxY: this.camY + halfH + pad,
    };
  }

  private static intersectsView(b: WorldBounds, v: WorldBounds): boolean {
    return b.maxX >= v.minX && b.minX <= v.maxX && b.maxY >= v.minY && b.minY <= v.maxY;
  }

  private clearAllChunks(): void {
    for (const built of this.builtChunks.values()) {
      this.destroyBuiltChunk(built);
    }
    this.builtChunks.clear();
  }

  private destroyBuiltChunk(built: BuiltChunk): void {
    // CRITICAL: release cached GPU RenderTexture back to TexturePool before destroying children
    // Never pass texture: true because child floor Sprites share textures from SpriteAtlas.
    if (built.outdoorGroundContainer.isCachedAsTexture) {
      built.outdoorGroundContainer.cacheAsTexture(false);
    }
    this.groundLayer.removeChild(built.outdoorGroundContainer);
    built.outdoorGroundContainer.destroy({ children: true });
    this.groundLayer.removeChild(built.interiorGroundContainer);
    built.interiorGroundContainer.destroy({ children: true });

    this.decalLayer.removeChild(built.decalGraphics);
    built.decalGraphics.destroy();
    for (const rug of built.rugItems) {
      this.rugLayer.removeChild(rug);
      rug.destroy({ children: true });
    }
    for (const item of built.depthItems) {
      this.depthLayer.removeChild(item);
      item.destroy({ children: true });
    }
    for (const roof of built.roofs) {
      this.roofLayer.removeChild(roof.container);
      roof.container.destroy({ children: true });
    }
  }

  private syncChunks(visibleChunks: Chunk[]): void {
    const activeKeys = this.activeChunkKeysSet;
    activeKeys.clear();

    const chunkMap = this.visibleChunkMap;
    chunkMap.clear();
    for (let i = 0; i < visibleChunks.length; i += 1) {
      const chunk = visibleChunks[i]!;
      const key = chunkKey(chunk.cx, chunk.cy);
      activeKeys.add(key);
      chunkMap.set(key, chunk);
    }

    for (let i = 0; i < visibleChunks.length; i += 1) {
      const chunk = visibleChunks[i]!;
      const key = chunkKey(chunk.cx, chunk.cy);
      if (!this.builtChunks.has(key)) {
        const built = this.buildChunk(chunk, chunkMap);
        this.builtChunks.set(key, built);
      }
    }

    for (const [key, built] of this.builtChunks.entries()) {
      if (!activeKeys.has(key)) {
        this.destroyBuiltChunk(built);
        this.builtChunks.delete(key);
      }
    }
  }

  private buildChunk(chunk: Chunk, visibleChunkMap: Map<string, Chunk>): BuiltChunk {
    const atlas = this.atlas!;
    const outdoorGroundContainer = new Container();
    const interiorGroundContainer = new Container();
    const depthItems: Array<Container | Sprite | Graphics | Text> = [];
    const interiorFloors = new Map<
      string,
      { sprite: Sprite; buildingId: string | null; roomKind: RoomKind }
    >();
    const edges: DynamicEdgeRef[] = [];
    const rugItems: Array<Container | Sprite | Graphics> = [];
    const furniture: FurnitureVisual[] = [];
    const roofs: BuildingRoofRef[] = [];
    const roofByBuildingId = new Map<string, BuildingRoofRef>();
    const trafficLights: TrafficLightAnchor[] = [];
    const kioskLights: KioskLightAnchor[] = [];
    const windSwayProps: WindSwayProp[] = [];
    const rooftopFlags: RooftopFlagAnchor[] = [];

    const poiMap = new Map<string, Poi>();
    for (const poi of chunk.pois) {
      poiMap.set(tileKey(poi.tx, poi.ty), poi);
    }

    const originTx = chunk.cx * CHUNK_SIZE;
    const originTy = chunk.cy * CHUNK_SIZE;

    // Precompute world-space bounding box of this 24x24 isometric chunk for O(1) frustum culling
    const cNW = tileToWorld(originTx, originTy);
    const cNE = tileToWorld(originTx + CHUNK_SIZE - 1, originTy);
    const cSE = tileToWorld(originTx + CHUNK_SIZE - 1, originTy + CHUNK_SIZE - 1);
    const cSW = tileToWorld(originTx, originTy + CHUNK_SIZE - 1);
    const worldBounds: WorldBounds = {
      minX: Math.min(cNW.x, cNE.x, cSE.x, cSW.x) - 64,
      maxX: Math.max(cNW.x, cNE.x, cSE.x, cSW.x) + 64,
      minY: Math.min(cNW.y, cNE.y, cSE.y, cSW.y) - 96,
      maxY: Math.max(cNW.y, cNE.y, cSE.y, cSW.y) + 64,
    };

    // 1. Floor sprites split into baked outdoorGroundContainer + dynamic FoW interiorGroundContainer
    for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
      for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
        const tx = originTx + lx;
        const ty = originTy + ly;
        const kind = chunk.tiles[ly * CHUNK_SIZE + lx] ?? 'grass';
        const pos = tileToWorld(tx, ty);
        const tKey = tileKey(tx, ty);

        const floorSprite = new Sprite(atlas.getFloor(kind, tx, ty));
        floorSprite.anchor.set(0.5, 0.5);
        const isSeamlessOutdoor = kind === 'grass' || kind === 'park' || kind === 'road';
        floorSprite.width = isSeamlessOutdoor ? 65.5 : 64;
        floorSprite.height = isSeamlessOutdoor ? 33 : 32;
        floorSprite.position.set(pos.x, pos.y);

        const roomKind = chunk.rooms[tKey];
        if (roomKind !== undefined) {
          interiorGroundContainer.addChild(floorSprite);
          const ownerBuilding = findBuildingForTile(chunk.buildings, tx, ty);
          interiorFloors.set(tKey, {
            sprite: floorSprite,
            buildingId: ownerBuilding?.id ?? null,
            roomKind,
          });
        } else {
          outdoorGroundContainer.addChild(floorSprite);
        }

        // Legacy 1-tile buildings (only when not part of a multi-tile BuildingFootprint)
        if (kind === 'building' && !findBuildingForTile(chunk.buildings, tx, ty)) {
          const itemContainer = new Container();
          itemContainer.zIndex = (tx + ty) * 10 + 5;
          const g = new Graphics();
          const poi = poiMap.get(tKey);
          if (poi) {
            const style = POI_STYLE[poi.kind];
            drawIsoBox(g, pos.x, pos.y, style.height, style.top, style.left, style.right);
            const label = new Text({ text: style.badge, style: LABEL_TEXT_STYLE });
            label.anchor.set(0.5, 1);
            label.position.set(pos.x, pos.y - style.height - HALF_TILE_H - 2);
            itemContainer.addChild(g, label);
          } else {
            drawIsoBox(g, pos.x, pos.y, 22, 0x64748b, 0x475569, 0x334155);
            itemContainer.addChild(g);
          }
          this.depthLayer.addChild(itemContainer);
          depthItems.push(itemContainer);
        }
      }
    }

    // Soft grass/park-to-sidewalk/road edge transition blending baked into outdoor ground
    const getNeighborTile = (ntx: number, nty: number): TileKind | null => {
      const ncx = Math.floor(ntx / CHUNK_SIZE);
      const ncy = Math.floor(nty / CHUNK_SIZE);
      const targetChunk =
        ncx === chunk.cx && ncy === chunk.cy
          ? chunk
          : (visibleChunkMap.get(chunkKey(ncx, ncy)) ??
            this.builtChunks.get(chunkKey(ncx, ncy))?.chunk);
      if (!targetChunk) {
        return null;
      }
      const nlx = ntx - ncx * CHUNK_SIZE;
      const nly = nty - ncy * CHUNK_SIZE;
      if (nlx < 0 || nlx >= CHUNK_SIZE || nly < 0 || nly >= CHUNK_SIZE) {
        return null;
      }
      return targetChunk.tiles[nly * CHUNK_SIZE + nlx] ?? null;
    };

    const edgeBlendGraphics = new Graphics();
    drawGroundEdgeTransitions(edgeBlendGraphics, chunk, getNeighborTile);
    outdoorGroundContainer.addChild(edgeBlendGraphics);

    // Deterministic multi-tile organic turf macro-patches to break grass/park repetition
    const turfMacroGraphics = new Graphics();
    for (let ly = 0; ly < CHUNK_SIZE; ly += 2) {
      for (let lx = 0; lx < CHUNK_SIZE; lx += 2) {
        const kind = chunk.tiles[ly * CHUNK_SIZE + lx] ?? 'grass';
        if (kind !== 'grass' && kind !== 'park') {
          continue;
        }
        const tx = originTx + lx;
        const ty = originTy + ly;
        const h = hash2d(tx, ty, 0x54555246);
        if ((h & 3) !== 0) {
          continue;
        }
        // Only place broad patches when surrounding 4 neighbors are also grass/park so they never bleed onto roads
        const n1 = getNeighborTile(tx + 1, ty);
        const n2 = getNeighborTile(tx - 1, ty);
        const n3 = getNeighborTile(tx, ty + 1);
        const n4 = getNeighborTile(tx, ty - 1);
        if (
          (n1 !== 'grass' && n1 !== 'park') ||
          (n2 !== 'grass' && n2 !== 'park') ||
          (n3 !== 'grass' && n3 !== 'park') ||
          (n4 !== 'grass' && n4 !== 'park')
        ) {
          continue;
        }
        const pos = tileToWorld(tx, ty);
        const rx = 34 + hash01(tx, ty, 0x52585446) * 32;
        const ry = rx * 0.5;
        const isSunlit = (h & 4) === 0;
        turfMacroGraphics
          .ellipse(pos.x, pos.y, rx, ry)
          .fill({ color: isSunlit ? 0xa3e635 : 0x166534, alpha: isSunlit ? 0.065 : 0.075 });
      }
    }
    outdoorGroundContainer.addChild(turfMacroGraphics);

    const buildingShadows = bakeBuildingShadows(chunk.buildings, chunk.rooms);
    outdoorGroundContainer.addChild(buildingShadows);

    this.groundLayer.addChild(outdoorGroundContainer);
    if (outdoorGroundContainer.children.length > 0) {
      outdoorGroundContainer.cacheAsTexture({
        resolution: 1,
        antialias: false,
        scaleMode: 'linear',
      });
    }
    this.groundLayer.addChild(interiorGroundContainer);

    // 1b. Static ground decals + collect puddle anchors for animated water shimmer
    const decals = chunk.decals ?? [];
    const decalGraphics = bakeChunkDecals(decals);
    this.decalLayer.addChild(decalGraphics);

    const puddles: PuddleAnchor[] = [];
    const staticPuddleTiles = new Set<string>();
    for (const d of decals) {
      if (d.kind === 'puddle') {
        staticPuddleTiles.add(tileKey(d.tx, d.ty));
        const pPos = tileToWorld(d.tx, d.ty);
        puddles.push({
          x: pPos.x,
          y: pPos.y,
          phase: (hash2d(d.tx, d.ty, 919) % 628) / 100,
          variant: d.variant ?? 0,
        });
      }
    }

    // 1c. Compact outdoor open-sky & wet-paved bitmask + deterministic dynamic rain puddles
    const outdoorTileMask = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
    const rainPuddles: DynamicRainPuddle[] = [];
    for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
      for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
        const tx = originTx + lx;
        const ty = originTy + ly;
        const idx = ly * CHUNK_SIZE + lx;
        const kind = chunk.tiles[idx] ?? 'grass';
        const hasRoom = chunk.rooms[tileKey(tx, ty)] !== undefined;
        let inBuildingBbox = false;
        let inGasCanopy = false;
        for (let bi = 0; bi < chunk.buildings.length; bi += 1) {
          const b = chunk.buildings[bi]!;
          if (tx >= b.minTx && tx <= b.maxTx && ty >= b.minTy && ty <= b.maxTy) {
            inBuildingBbox = true;
            break;
          }
          if (
            b.kind === 'gas_station' &&
            b.exterior?.hasCanopy &&
            tx >= b.minTx &&
            tx <= b.maxTx &&
            ty > b.maxTy &&
            ty <= b.maxTy + 2
          ) {
            inGasCanopy = true;
          }
        }
        const flags = computeOutdoorTileFlags(kind, hasRoom, inBuildingBbox, inGasCanopy);
        outdoorTileMask[idx] = flags;

        if ((flags & OUTDOOR_WET_PAVED) !== 0 && !staticPuddleTiles.has(tileKey(tx, ty))) {
          const threshold = kind === 'road' ? 0.11 : 0.06;
          if (hash01(tx, ty, 0x5055444c) < threshold) {
            const pPos = tileToWorld(tx, ty);
            rainPuddles.push({
              x: pPos.x,
              y: pPos.y,
              phase: (hash2d(tx, ty, 0x5055444f) % 628) / 100,
              variant: hash2d(tx, ty, 0x50554450) & 3,
              minIntensity: hash01(tx, ty, 0x5055444d) * 0.55,
              scale: 0.78 + hash01(tx, ty, 0x5055444e) * 0.45,
            });
          }
        }
      }
    }

    const windowLights: WindowLightAnchor[] = [];
    const signLights: SignLightAnchor[] = [];
    const streetLights: StreetLightAnchor[] = [];
    const waterProps: AnimatedWaterProp[] = [];

    // 2. Edge walls, doors, and windows (multi-building aware + architectural material textures)
    for (const [tKey, tileEdges] of Object.entries(chunk.edges)) {
      const [sx, sy] = tKey.split(',');
      const tx = Number(sx);
      const ty = Number(sy);
      const pos = tileToWorld(tx, ty);

      for (const side of ['north', 'west'] as const) {
        const edgeKind = tileEdges[side];
        if (edgeKind === 'none') {
          continue;
        }
        const match = findBuildingForEdge(chunk.buildings, chunk.rooms, tx, ty, side);
        const facadeTint = match.building
          ? (match.building.style?.facadeColor ?? FACADE_TINT[match.building.palette])
          : TINT_VISIBLE;
        const cityId = match.building?.cityId ?? getCityAtTile(tx, ty).id;
        const isExterior = match.isExteriorFront || match.isExteriorBack;
        const material = resolveBuildingWallMaterial(match.building, cityId, isExterior);

        const sprite = new Sprite(this.getEdgeTexture(edgeKind, side, false, material));
        sprite.anchor.set(0.5, 80 / 96);
        sprite.width = 64;
        sprite.height = 96;
        sprite.position.set(pos.x, pos.y);
        sprite.zIndex = (tx + ty) * 10 - 2;
        this.depthLayer.addChild(sprite);
        depthItems.push(sprite);

        let overlay: Graphics | null = null;
        if (match.building && match.isExteriorFront) {
          overlay = createEdgeStyleOverlay(edgeKind, side, match.building, tx, ty);
          if (overlay) {
            this.depthLayer.addChild(overlay);
            depthItems.push(overlay);
          }
        }

        let stateOverlay: Graphics | null = null;
        if (edgeKind !== 'wall') {
          stateOverlay = new Graphics();
          stateOverlay.position.set(pos.x, pos.y);
          stateOverlay.zIndex = (tx + ty) * 10 - 1.4;
          stateOverlay.visible = false;
          this.depthLayer.addChild(stateOverlay);
          depthItems.push(stateOverlay);
        }

        if (edgeKind === 'window' && match.isExteriorFront && match.building) {
          const intTx = side === 'west' ? tx - 1 : tx;
          const intTy = side === 'north' ? ty - 1 : ty;
          const intRoom = chunk.rooms[tileKey(intTx, intTy)];
          const rKey = intRoom ? roomKey(match.building.id, intRoom) : null;
          const { panePoly, spillX, spillY } = getWindowLightWorldPos(side, tx, ty);
          windowLights.push({
            tx,
            ty,
            side,
            eKey: edgeKey(tx, ty, side),
            buildingId: match.building.id,
            isPlayerHome: match.building.kind === 'player_home',
            isCommercial: !isResidentialBuildingKind(match.building.kind),
            rKey,
            panePoly,
            spillX,
            spillY,
            lateNightHash: Math.abs((tx * 31 + ty * 17) % 100),
          });
        }

        edges.push({
          tx,
          ty,
          side,
          sprite,
          overlay,
          stateOverlay,
          lastStateKey: '',
          lastTexKey: `${edgeKind}:0`,
          material,
          buildingId: match.building?.id ?? null,
          facadeTint,
          isExteriorFront: match.isExteriorFront,
          isExteriorBack: match.isExteriorBack,
        });
      }
    }

    // 3. Furniture props inside buildings (25 kinds; floor-level rugs mount to rugLayer)
    for (const prop of chunk.furniture) {
      const visual = createFurnitureVisual(prop, atlas, PROP_LABEL_STYLE);
      if (visual.isFloorLevel) {
        this.rugLayer.addChild(visual.root);
        rugItems.push(visual.root);
      } else {
        this.depthLayer.addChild(visual.root);
        depthItems.push(visual.root);
      }
      if (visual.label) {
        this.depthLayer.addChild(visual.label);
        depthItems.push(visual.label);
      }
      if (visual.effectOverlay) {
        this.depthLayer.addChild(visual.effectOverlay);
        depthItems.push(visual.effectOverlay);
      }
      furniture.push(visual);
    }

    // 4. Independent 3D roof containers + garden decorations per building
    for (const b of chunk.buildings) {
      const roofContainer = new Container();
      roofContainer.zIndex = (b.maxTx + b.maxTy) * 10;
      const cityId = b.cityId ?? getCityAtTile(b.minTx, b.minTy).id;
      const theme = BUILDING_ARCHETYPE_THEME[b.kind];

      if (theme.roofType === 'pitched_residential') {
        const pitchedHandle = buildPitchedResidentialRoof(roofContainer, b, cityId, chunk.rooms);
        decorateBuildingRoof(roofContainer, b, cityId, chunk.rooms, pitchedHandle, rooftopFlags);
      } else {
        // Commercial / civic weathered tar & gravel flat roof + 3D parapet & props
        const flatRoofTex = atlas.getFlatRoof(resolveFlatRoofVariant(b.kind));
        let hasInteriorRooms = false;
        for (let ty = b.minTy; ty <= b.maxTy && !hasInteriorRooms; ty += 1) {
          for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
            if (chunk.rooms[tileKey(tx, ty)] !== undefined) {
              hasInteriorRooms = true;
              break;
            }
          }
        }
        for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
          for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
            if (hasInteriorRooms && chunk.rooms[tileKey(tx, ty)] === undefined) {
              continue;
            }
            const pos = tileToWorld(tx, ty);
            const roofTile = new Sprite(flatRoofTex);
            roofTile.anchor.set(0.5, 0.5);
            roofTile.width = 64;
            roofTile.height = 32;
            roofTile.position.set(pos.x, pos.y - 44);
            roofContainer.addChild(roofTile);
          }
        }
        decorateBuildingRoof(roofContainer, b, cityId, chunk.rooms, undefined, rooftopFlags);
      }

      // Render garden variety (flowerbeds, hedges, stone path, ornamental trees) in front yard
      if (b.style && b.style.gardenStyle !== 'lawn') {
        const gardenG = new Graphics();
        const doorPos = tileToWorld(b.doorTile.tx, b.doorTile.ty);
        const leftYard = tileToWorld(b.minTx, b.maxTy + 1);
        const rightYard = tileToWorld(b.maxTx, b.maxTy + 1);

        if (b.style.gardenStyle === 'flowerbed') {
          for (const [fx, fy, c] of [
            [leftYard.x - 6, leftYard.y - 2, 0xf43f5e],
            [leftYard.x + 2, leftYard.y + 2, 0xfbbf24],
            [rightYard.x - 4, rightYard.y - 1, 0xa855f7],
            [rightYard.x + 5, rightYard.y + 3, 0xfb7185],
          ] as const) {
            gardenG.circle(fx, fy, 4).fill(0x166534);
            gardenG.circle(fx, fy - 1, 2.2).fill(c);
          }
        } else if (b.style.gardenStyle === 'hedges') {
          gardenG.ellipse(leftYard.x, leftYard.y, 12, 5.5).fill(0x15803d);
          gardenG.ellipse(leftYard.x, leftYard.y - 3, 10, 4.5).fill(0x22c55e);
          gardenG.ellipse(rightYard.x, rightYard.y, 12, 5.5).fill(0x15803d);
          gardenG.ellipse(rightYard.x, rightYard.y - 3, 10, 4.5).fill(0x22c55e);
        } else if (b.style.gardenStyle === 'stone_path') {
          gardenG.ellipse(doorPos.x, doorPos.y, 9, 4.5).fill({ color: 0xcbd5e1, alpha: 0.78 });
          gardenG.ellipse(doorPos.x - 10, doorPos.y + 5, 6, 3).fill({ color: 0x94a3b8, alpha: 0.7 });
        } else if (b.style.gardenStyle === 'trees') {
          gardenG.ellipse(leftYard.x, leftYard.y + 1, 9, 4).fill({ color: 0x020617, alpha: 0.25 });
          gardenG.rect(leftYard.x - 2, leftYard.y - 12, 4, 12).fill(0x78350f);
          gardenG.circle(leftYard.x, leftYard.y - 17, 10).fill(0x166534);
          gardenG.circle(leftYard.x - 3, leftYard.y - 20, 7).fill(0x22c55e);
        }

        gardenG.zIndex = (b.minTx + b.maxTy + 1) * 10 + 1;
        this.depthLayer.addChild(gardenG);
        depthItems.push(gardenG);
      }

      const groundDetails = createBuildingGroundDetails(b);
      this.depthLayer.addChild(groundDetails);
      depthItems.push(groundDetails);

      if (!isResidentialBuildingKind(b.kind)) {
        const signTx = (b.minTx + b.maxTx) / 2;
        const signTy = b.kind === 'gas_station' ? b.maxTy + 1.55 : b.maxTy + 0.45;
        const frontCenter = tileToWorld(signTx, signTy);
        signLights.push({
          groundTx: Math.round(signTx),
          groundTy: Math.round(signTy + 0.7),
          x: frontCenter.x,
          y: frontCenter.y - 46,
          rx: 32,
          ry: 12,
          color: theme.signBorder,
          buildingId: b.id,
        });
      }

      this.roofLayer.addChild(roofContainer);
      const roofRef: BuildingRoofRef = { buildingId: b.id, container: roofContainer, alpha: 1 };
      roofs.push(roofRef);
      roofByBuildingId.set(b.id, roofRef);
    }

    // 5. Street props, perimeter fences/hedges, and park landmarks (Y-sorted in depthLayer)
    const streetPropVisuals = new Map<
      string,
      { root: Container | Sprite | Graphics; interactive: boolean }
    >();
    for (const prop of chunk.streetProps ?? []) {
      const item = createStreetPropVisual(prop, atlas.materials.props, waterProps);
      this.depthLayer.addChild(item);
      depthItems.push(item);
      if (prop.interactive) {
        streetPropVisuals.set(prop.id, { root: item, interactive: true });
      }
      if (prop.kind === 'streetlamp') {
        const pos = tileToWorld(prop.tx, prop.ty);
        const armDir = prop.facing === 'W' || prop.facing === 'S' ? -1 : 1;
        streetLights.push({
          tx: prop.tx,
          ty: prop.ty,
          x: pos.x,
          y: pos.y,
          headX: pos.x + armDir * 9,
          headY: pos.y - 45,
          kind: 'streetlamp',
        });
      } else if (prop.kind === 'lantern_post') {
        const pos = tileToWorld(prop.tx, prop.ty);
        streetLights.push({
          tx: prop.tx,
          ty: prop.ty,
          x: pos.x,
          y: pos.y,
          headX: pos.x,
          headY: pos.y - 34,
          kind: 'lantern_post',
        });
      } else if (prop.kind === 'traffic_light') {
        const pos = tileToWorld(prop.tx, prop.ty);
        const armDir = prop.facing === 'W' || prop.facing === 'S' ? -1 : 1;
        const axis: TrafficLightAxis =
          prop.metadata?.axis === 'ns' || prop.metadata?.axis === 'ew'
            ? prop.metadata.axis
            : prop.facing === 'N' || prop.facing === 'S'
              ? 'ns'
              : 'ew';
        trafficLights.push({
          tx: prop.tx,
          ty: prop.ty,
          x: pos.x,
          y: pos.y,
          lensX: pos.x + armDir * 9,
          lensRedY: pos.y - 45.5,
          lensYellowY: pos.y - 41,
          lensGreenY: pos.y - 36.5,
          axis,
        });
      } else if (prop.kind === 'vending_machine') {
        const pos = tileToWorld(prop.tx, prop.ty);
        const scr = isoLocal(pos.x, pos.y, -0.03, 0.19, 17);
        kioskLights.push({
          tx: prop.tx,
          ty: prop.ty,
          x: pos.x,
          y: pos.y,
          screenX: scr[0],
          screenY: scr[1],
          color: 0x7dd3fc,
        });
      } else if (prop.kind === 'atm') {
        const pos = tileToWorld(prop.tx, prop.ty);
        const scr = isoLocal(pos.x, pos.y, 0, 0.19, 17.5);
        kioskLights.push({
          tx: prop.tx,
          ty: prop.ty,
          x: pos.x,
          y: pos.y,
          screenX: scr[0],
          screenY: scr[1],
          color: 0x38bdf8,
        });
      } else if (
        prop.kind === 'park_tree' ||
        prop.kind === 'pine_tree' ||
        prop.kind === 'flowering_tree' ||
        prop.kind === 'hedge'
      ) {
        const pos = tileToWorld(prop.tx, prop.ty);
        windSwayProps.push({
          target: item,
          x: pos.x,
          y: pos.y,
          phase: hash01(prop.tx, prop.ty, 0x57494e44) * Math.PI * 2,
          strength: prop.kind === 'hedge' ? 0.45 : 1.0,
        });
      }
    }

    // 6. Ambient parked vehicles (Y-sorted in depthLayer)
    for (const vehicle of chunk.parkedVehicles ?? []) {
      const item = createParkedVehicleVisual(vehicle);
      this.depthLayer.addChild(item);
      depthItems.push(item);
    }

    const buildingShadowCasters = extractBuildingShadowCasters(chunk.buildings, chunk.rooms);
    const propShadowCasters = extractPropShadowCasters(chunk.streetProps, chunk.buildings);
    const parkedVehicleCasters = extractParkedVehicleCasters(chunk.parkedVehicles);
    const interiorAoEdges = extractInteriorAoEdges(edges, chunk.rooms);

    return {
      chunk,
      worldBounds,
      outdoorGroundContainer,
      interiorGroundContainer,
      decalGraphics,
      rugItems,
      depthItems,
      roofs,
      roofByBuildingId,
      interiorFloors,
      edges,
      furniture,
      streetPropVisuals,
      streetLights,
      trafficLights,
      kioskLights,
      windSwayProps,
      rooftopFlags,
      windowLights,
      signLights,
      waterProps,
      puddles,
      rainPuddles,
      outdoorTileMask,
      buildingShadowCasters,
      propShadowCasters,
      parkedVehicleCasters,
      interiorAoEdges,
      hasBuilding(buildingId: string): boolean {
        return roofByBuildingId.has(buildingId);
      },
    };
  }

  private getEdgeTexture(
    kind: EdgeKind,
    side: 'north' | 'west',
    cutaway: boolean,
    material: WallMaterialKind,
  ) {
    const atlas = this.atlas!;
    const s = side === 'north' ? 'n' : 'w';
    let mode: WallEdgeMode = 'wall';
    if (cutaway && (kind === 'wall' || kind === 'window')) {
      mode = 'wall_cut';
    } else if (kind === 'door_open') {
      mode = 'door_open';
    } else if (kind === 'door_closed' || kind === 'door_locked') {
      mode = 'door_closed';
    } else if (kind === 'window') {
      mode = 'window';
    }
    return atlas.getWall(material, mode, s);
  }

  private updateHouseVisibilityAndCutaway(
    snapshot: GameSnapshot,
    dtSeconds: number,
    ambientGrade: AmbientGrade,
  ): void {
    const activeBuildingId = snapshot.visibility.currentBuildingId;
    const lerpRate = Math.min(1, dtSeconds * 8);

    IsometricRenderer.refillSet(this.visibleTilesSet, snapshot.visibility.visibleTiles);
    IsometricRenderer.refillSet(this.exploredTilesSet, snapshot.visibility.exploredTiles);
    IsometricRenderer.refillSet(this.litRoomsSet, snapshot.litRooms);
    IsometricRenderer.refillSet(this.activeAppliancesSet, snapshot.activeAppliances);
    IsometricRenderer.refillSet(this.lockedDoorsSet, snapshot.lockedDoors);
    IsometricRenderer.refillSet(this.openWindowsSet, snapshot.openWindows);
    IsometricRenderer.refillSet(this.closedCurtainsSet, snapshot.closedCurtains);
    IsometricRenderer.refillSet(this.searchedContainersSet, snapshot.searchedContainers);

    const visibleSet = this.visibleTilesSet;
    const exploredSet = this.exploredTilesSet;
    const litRoomsSet = this.litRoomsSet;
    const lockedDoorsSet = this.lockedDoorsSet;
    const openWindowsSet = this.openWindowsSet;
    const closedCurtainsSet = this.closedCurtainsSet;
    const searchedSet = this.searchedContainersSet;

    const playerDepth = snapshot.player.x + snapshot.player.y;
    const dimTint = ambientGrade.nightFactor > 0.25 ? TINT_VISIBLE_DIM_NIGHT : TINT_VISIBLE_DIM;
    const viewBounds = this.getViewBounds(220);

    for (const built of this.builtChunks.values()) {
      const inView = IsometricRenderer.intersectsView(built.worldBounds, viewBounds);
      const chunkHasActiveBuilding =
        activeBuildingId !== null && built.roofByBuildingId.has(activeBuildingId);

      built.outdoorGroundContainer.visible = inView;
      built.decalGraphics.visible = inView;
      built.interiorGroundContainer.visible = inView || chunkHasActiveBuilding;

      // 1. Per-building roof fade
      for (const roof of built.roofs) {
        const targetAlpha = activeBuildingId === roof.buildingId ? 0 : 1;
        roof.alpha += (targetAlpha - roof.alpha) * lerpRate;
        roof.container.alpha = roof.alpha;
        roof.container.visible = (inView || chunkHasActiveBuilding) && roof.alpha > 0.02;
      }

      if (!inView && !chunkHasActiveBuilding) {
        continue;
      }

      // 2. Interior floors: 3-state PZ Fog-of-War + hidden under closed roofs for GPU perf
      for (const [tKey, entry] of built.interiorFloors.entries()) {
        const insideThisBuilding =
          activeBuildingId !== null && entry.buildingId === activeBuildingId;
        if (!insideThisBuilding) {
          const roofRef = entry.buildingId
            ? built.roofByBuildingId.get(entry.buildingId)
            : undefined;
          if (roofRef && roofRef.alpha >= 0.99) {
            entry.sprite.visible = false;
          } else {
            entry.sprite.visible = true;
            entry.sprite.tint = TINT_UNSEEN;
          }
        } else {
          entry.sprite.visible = true;
          if (visibleSet.has(tKey)) {
            const rKey = entry.buildingId ? roomKey(entry.buildingId, entry.roomKind) : '';
            entry.sprite.tint = litRoomsSet.has(rKey) ? TINT_VISIBLE_LIT : dimTint;
          } else if (exploredSet.has(tKey)) {
            entry.sprite.tint = TINT_EXPLORED;
          } else {
            entry.sprite.tint = TINT_UNSEEN;
          }
        }
      }

      // 3. Edges: live door/lock/window/curtain state, per-building cutaway, frustum culling, and material tint
      for (const ref of built.edges) {
        const insideThisBuilding =
          activeBuildingId !== null && ref.buildingId === activeBuildingId;

        if (
          !insideThisBuilding &&
          (ref.sprite.x < viewBounds.minX ||
            ref.sprite.x > viewBounds.maxX ||
            ref.sprite.y < viewBounds.minY ||
            ref.sprite.y > viewBounds.maxY)
        ) {
          ref.sprite.visible = false;
          if (ref.overlay) ref.overlay.visible = false;
          if (ref.stateOverlay) ref.stateOverlay.visible = false;
          continue;
        }

        const currentEdge =
          built.chunk.edges[tileKey(ref.tx, ref.ty)]?.[ref.side] ?? 'none';
        const eKey = edgeKey(ref.tx, ref.ty, ref.side);
        const edgeDepth = ref.tx + ref.ty;

        const isInteriorFrontWall =
          insideThisBuilding &&
          !ref.isExteriorBack &&
          !ref.isExteriorFront &&
          edgeDepth > playerDepth &&
          Math.abs(ref.tx - snapshot.player.tileX) <= 2 &&
          Math.abs(ref.ty - snapshot.player.tileY) <= 2;

        const shouldCutaway = (insideThisBuilding && ref.isExteriorFront) || isInteriorFrontWall;
        const texKey = `${currentEdge}:${shouldCutaway ? 1 : 0}`;
        if (texKey !== ref.lastTexKey) {
          ref.lastTexKey = texKey;
          ref.sprite.texture = this.getEdgeTexture(currentEdge, ref.side, shouldCutaway, ref.material);
          ref.sprite.width = 64;
          ref.sprite.height = 96;
        }

        const isLocked = currentEdge === 'door_locked' || lockedDoorsSet.has(eKey);
        const isHomeLock = lockedDoorsSet.has(eKey);
        const isWindowOpen = currentEdge === 'window' && openWindowsSet.has(eKey);
        const isCurtainClosed = currentEdge === 'window' && closedCurtainsSet.has(eKey);
        const effectiveTint = isLocked ? shadeHex(ref.facadeTint, 0.78) : ref.facadeTint;

        if (!insideThisBuilding) {
          // Closed/neighbor building: render only exterior facade walls (mobile GPU optimization)
          ref.sprite.visible = ref.isExteriorFront || ref.isExteriorBack;
          ref.sprite.tint = effectiveTint;
          ref.sprite.alpha = 1;
        } else {
          const neighborKey =
            ref.side === 'north'
              ? tileKey(ref.tx, ref.ty - 1)
              : tileKey(ref.tx - 1, ref.ty);
          const ownKey = tileKey(ref.tx, ref.ty);

          const isVis = visibleSet.has(ownKey) || visibleSet.has(neighborKey);
          const isExp = exploredSet.has(ownKey) || exploredSet.has(neighborKey);

          const isExterior = ref.isExteriorFront || ref.isExteriorBack;
          ref.sprite.visible = isVis || isExp || isExterior;
          if (shouldCutaway) {
            ref.sprite.tint = shadeHex(ref.facadeTint, 0.78);
            ref.sprite.alpha = 0.86;
          } else if (isVis) {
            ref.sprite.tint = effectiveTint;
            ref.sprite.alpha = 1;
          } else if (isExp || isExterior) {
            ref.sprite.tint = TINT_EXPLORED;
            ref.sprite.alpha = 1;
          } else {
            ref.sprite.tint = TINT_UNSEEN;
            ref.sprite.alpha = 1;
          }
        }

        if (ref.overlay) {
          if (shouldCutaway) {
            ref.overlay.visible = false;
          } else if (!insideThisBuilding) {
            ref.overlay.visible = ref.sprite.visible && currentEdge !== 'door_open';
            ref.overlay.alpha = 1;
          } else {
            ref.overlay.visible = ref.sprite.visible && currentEdge !== 'door_open';
            ref.overlay.alpha = ref.sprite.alpha;
          }
        }

        if (ref.stateOverlay) {
          const hasState = isLocked || isWindowOpen || isCurtainClosed;
          const visibleState = !shouldCutaway && ref.sprite.visible && hasState;
          let breezeBin = 0;
          if (visibleState && isWindowOpen) {
            const wKind: WeatherKind = snapshot.weather?.kind ?? 'clear';
            const windSpeed =
              wKind === 'storm' ? 12 : wKind === 'rain' ? 8.5 : wKind === 'overcast' ? 5.5 : 4.0;
            const phase = this.simEffectTime * windSpeed + (ref.tx * 1.7 + ref.ty * 2.3);
            breezeBin = Math.round(Math.sin(phase) * 6);
          }
          const stateKey = isWindowOpen
            ? `${isLocked ? 1 : 0}${isHomeLock ? 1 : 0}1${isCurtainClosed ? 1 : 0}:${breezeBin}`
            : `${isLocked ? 1 : 0}${isHomeLock ? 1 : 0}0${isCurtainClosed ? 1 : 0}`;
          if (stateKey !== ref.lastStateKey) {
            ref.lastStateKey = stateKey;
            drawEdgeStateOverlay(ref.stateOverlay, ref.side, {
              isLocked,
              isHomeLock,
              isWindowOpen,
              isCurtainClosed,
              breezeSway: breezeBin / 6,
            });
          }
          ref.stateOverlay.visible = visibleState;
          ref.stateOverlay.alpha = ref.sprite.alpha;
        }
      }

      // 4. Furniture props: visible only inside the active building & respecting PZ fog-of-war + searched state + M5 appliance overlays
      for (const item of built.furniture) {
        const insideThisBuilding =
          activeBuildingId !== null && item.prop.buildingId === activeBuildingId;
        if (!insideThisBuilding) {
          item.root.visible = false;
          if (item.label) item.label.visible = false;
          if (item.effectOverlay) item.effectOverlay.visible = false;
          continue;
        }

        const tKey = tileKey(item.prop.tx, item.prop.ty);
        if (visibleSet.has(tKey)) {
          item.root.visible = true;
          const isApplianceActive = this.activeAppliancesSet.has(item.prop.id);
          let isLampLit = false;
          if (searchedSet.has(item.prop.id)) {
            item.tintTarget.tint = TINT_SEARCHED;
          } else if (item.prop.kind === 'lamp') {
            const rKind = built.chunk.rooms[tKey];
            const rKey = rKind ? roomKey(item.prop.buildingId, rKind) : '';
            isLampLit = isApplianceActive || litRoomsSet.has(rKey);
            item.tintTarget.tint = isLampLit ? TINT_VISIBLE_LIT : TINT_VISIBLE;
          } else {
            item.tintTarget.tint = TINT_VISIBLE;
          }
          if (item.label) item.label.visible = true;
          if (item.effectOverlay) {
            const shouldAnimate = item.prop.kind === 'lamp' ? isLampLit : isApplianceActive;
            if (shouldAnimate) {
              item.effectOverlay.visible = true;
              drawApplianceEffect(
                item.effectOverlay,
                item.prop.kind,
                this.simEffectTime,
                hash01(item.prop.tx, item.prop.ty, 0x4150504c) * Math.PI * 2,
              );
            } else {
              item.effectOverlay.visible = false;
            }
          }
        } else if (exploredSet.has(tKey)) {
          item.root.visible = true;
          item.tintTarget.tint = TINT_EXPLORED;
          if (item.label) item.label.visible = false;
          if (item.effectOverlay) item.effectOverlay.visible = false;
        } else {
          item.root.visible = false;
          if (item.label) item.label.visible = false;
          if (item.effectOverlay) item.effectOverlay.visible = false;
        }
      }

      // 5. Street container searched feedback (mailbox, trash_bin, dumpster)
      for (const [propId, visual] of built.streetPropVisuals.entries()) {
        visual.root.alpha = searchedSet.has(propId) ? 0.72 : 1;
      }
    }
  }

  private getOutdoorTileFlags(tx: number, ty: number): number {
    const cx = Math.floor(tx / CHUNK_SIZE);
    const cy = Math.floor(ty / CHUNK_SIZE);
    const built = this.builtChunks.get(chunkKey(cx, cy));
    if (!built) {
      return 0;
    }
    const lx = tx - cx * CHUNK_SIZE;
    const ly = ty - cy * CHUNK_SIZE;
    if (lx < 0 || lx >= CHUNK_SIZE || ly < 0 || ly >= CHUNK_SIZE) {
      return 0;
    }
    return built.outdoorTileMask[ly * CHUNK_SIZE + lx] ?? 0;
  }

  private renderAnimatedWater(
    snapshot: GameSnapshot,
    dtSeconds: number,
    ambientGrade: AmbientGrade,
  ): void {
    // INV-SIM-01: water animation advances strictly when simulation is running & player is alive
    if (snapshot.speed > 0 && snapshot.status === 'alive') {
      this.waterTime += dtSeconds * Math.min(snapshot.speed, 2);
    }

    const weatherKind: WeatherKind = snapshot.weather?.kind ?? 'clear';
    const weatherIntensity = snapshot.weather?.intensity ?? 0;
    const palette = computeWaterPalette(
      ambientGrade.nightFactor,
      ambientGrade.goldenFactor,
      ambientGrade.goldenColor,
      weatherKind,
    );

    const viewBounds = this.getViewBounds(96);
    this.waterDecalLayer.clear();
    const wetness = ambientGrade.wetness;

    for (const built of this.builtChunks.values()) {
      if (!IsometricRenderer.intersectsView(built.worldBounds, viewBounds)) {
        continue;
      }

      for (let i = 0; i < built.puddles.length; i += 1) {
        const p = built.puddles[i]!;
        if (
          p.x < viewBounds.minX ||
          p.x > viewBounds.maxX ||
          p.y < viewBounds.minY ||
          p.y > viewBounds.maxY
        ) {
          continue;
        }
        drawAnimatedPuddleOverlay(
          this.waterDecalLayer,
          p.x,
          p.y,
          p.phase,
          p.variant,
          this.waterTime,
          palette,
          weatherKind,
        );
      }

      // Dynamic reflective rain puddles on outdoor roads & sidewalks
      if (wetness > 0.01) {
        for (let i = 0; i < built.rainPuddles.length; i += 1) {
          const rp = built.rainPuddles[i]!;
          if (
            rp.x < viewBounds.minX ||
            rp.x > viewBounds.maxX ||
            rp.y < viewBounds.minY ||
            rp.y > viewBounds.maxY
          ) {
            continue;
          }
          const puddleAlpha =
            Math.max(0, Math.min(1, (wetness - rp.minIntensity) / (1 - rp.minIntensity))) * 0.85;
          if (puddleAlpha > 0.02) {
            drawAnimatedPuddleOverlay(
              this.waterDecalLayer,
              rp.x,
              rp.y,
              rp.phase,
              rp.variant,
              this.waterTime,
              palette,
              weatherKind,
              puddleAlpha,
              rp.scale,
            );
          }
        }
      }

      for (let i = 0; i < built.waterProps.length; i += 1) {
        const wp = built.waterProps[i]!;
        if (
          wp.x < viewBounds.minX ||
          wp.x > viewBounds.maxX ||
          wp.y < viewBounds.minY ||
          wp.y > viewBounds.maxY
        ) {
          continue;
        }
        renderAnimatedWaterPropOverlay(wp, this.waterTime, palette, weatherKind);
      }
    }

    // World-space outdoor open-sky rain splash ripples (never on roofs or building interiors!)
    if (weatherKind === 'rain' || weatherKind === 'storm') {
      const isStorm = weatherKind === 'storm';
      const c0 = worldToTileFloat(viewBounds.minX, viewBounds.minY);
      const c1 = worldToTileFloat(viewBounds.maxX, viewBounds.minY);
      const c2 = worldToTileFloat(viewBounds.maxX, viewBounds.maxY);
      const c3 = worldToTileFloat(viewBounds.minX, viewBounds.maxY);
      const minTx = Math.max(0, Math.floor(Math.min(c0.x, c1.x, c2.x, c3.x)));
      const maxTx = Math.min(WORLD_SIZE_TILES - 1, Math.ceil(Math.max(c0.x, c1.x, c2.x, c3.x)));
      const minTy = Math.max(0, Math.floor(Math.min(c0.y, c1.y, c2.y, c3.y)));
      const maxTy = Math.min(WORLD_SIZE_TILES - 1, Math.ceil(Math.max(c0.y, c1.y, c2.y, c3.y)));

      const minMx = Math.floor(minTx / 2);
      const maxMx = Math.floor(maxTx / 2);
      const minMy = Math.floor(minTy / 2);
      const maxMy = Math.floor(maxTy / 2);
      const rate = isStorm ? 2.15 : 1.45;
      const densityGate = 0.25 + 0.55 * weatherIntensity;
      const baseAlpha = (isStorm ? 0.36 : 0.26) * (0.65 + 0.35 * weatherIntensity);

      for (let my = minMy; my <= maxMy; my += 1) {
        for (let mx = minMx; mx <= maxMx; mx += 1) {
          const raw = this.weatherTime * rate + hash01(mx, my, 0x53504c31);
          const cycle = Math.floor(raw);
          const t = raw - cycle;
          if (hash01(mx, my, cycle * 31 + 7) > densityGate) {
            continue;
          }
          const stx = mx * 2 + hash01(mx, my, cycle * 97 + 13) * 2;
          const sty = my * 2 + hash01(mx, my, cycle * 131 + 19) * 2;
          if ((this.getOutdoorTileFlags(Math.floor(stx), Math.floor(sty)) & OUTDOOR_OPEN_SKY) === 0) {
            continue;
          }
          const sp = tileToWorld(stx, sty);
          const rx = 1.6 + t * 5.2;
          const ry = rx * 0.48;
          this.waterDecalLayer.ellipse(sp.x, sp.y, rx, ry).stroke({
            color: 0xe0f2fe,
            width: 0.9,
            alpha: (1 - t) * baseAlpha,
          });
        }
      }
    }
  }

  private renderProximityHighlight(snapshot: GameSnapshot): void {
    this.highlightLayer.clear();

    if (snapshot.status !== 'alive' || !snapshot.nearbyInteractions || snapshot.nearbyInteractions.length === 0) {
      return;
    }

    const pulse = 1 + Math.sin(this.animTime * 5.2) * 0.1;
    const primary = snapshot.nearbyInteractions[0]!;
    const getPos = (tx: number, ty: number, edgeSide?: 'north' | 'west'): [number, number] => {
      const base = tileToWorld(tx, ty);
      if (edgeSide === 'north') {
        return isoLocal(base.x, base.y, 0, -0.45, 0);
      }
      if (edgeSide === 'west') {
        return isoLocal(base.x, base.y, -0.45, 0, 0);
      }
      return [base.x, base.y];
    };

    const [px, py] = getPos(primary.targetTx, primary.targetTy, primary.edgeSide);
    this.highlightLayer
      .ellipse(px, py, 22 * pulse, 11 * pulse)
      .fill({ color: 0x38bdf8, alpha: 0.16 });
    this.highlightLayer
      .ellipse(px, py, 17 * pulse, 8.5 * pulse)
      .stroke({ color: 0x7dd3fc, width: 2, alpha: 0.88 });

    // Subtle secondary rings on up to 2 additional distinct nearby targets
    const drawn = this.drawnHighlightSet;
    drawn.clear();
    drawn.add(`${primary.targetTx},${primary.targetTy}:${primary.edgeSide ?? ''}`);
    let secondaryCount = 0;
    for (let i = 1; i < snapshot.nearbyInteractions.length && secondaryCount < 2; i += 1) {
      const opt = snapshot.nearbyInteractions[i]!;
      const k = `${opt.targetTx},${opt.targetTy}:${opt.edgeSide ?? ''}`;
      if (drawn.has(k)) {
        continue;
      }
      drawn.add(k);
      const [sx, sy] = getPos(opt.targetTx, opt.targetTy, opt.edgeSide);
      this.highlightLayer
        .ellipse(sx, sy, 14, 7)
        .stroke({ color: 0x7dd3fc, width: 1.2, alpha: 0.34 });
      secondaryCount += 1;
    }
  }

  private renderPath(snapshot: GameSnapshot): void {
    this.pathLayer.clear();
    const path = snapshot.player.path;
    if (path.length === 0) {
      return;
    }

    const goal = path[path.length - 1]!;
    const distToGoal = Math.hypot(goal.tx - snapshot.player.x, goal.ty - snapshot.player.y);
    if (distToGoal < 0.12) {
      return;
    }

    // Smoothly fade out as the player approaches the exact target spot
    const fade = Math.min(1, distToGoal / 0.45);
    const goalPos = tileToWorld(goal.tx, goal.ty);

    // Subtle soft road guide line only when driving the car
    if (snapshot.car.inCar && path.length > 0) {
      const startPos = tileToWorld(snapshot.player.x, snapshot.player.y);
      this.pathLayer.moveTo(startPos.x, startPos.y);
      for (const node of path) {
        const p = tileToWorld(node.tx, node.ty);
        this.pathLayer.lineTo(p.x, p.y);
      }
      this.pathLayer.stroke({ color: 0xe2e8f0, width: 1.5, alpha: 0.18 * fade });
    }

    // Subtle translucent ground ripple at the exact clicked sub-tile position
    const pulse = 1 + Math.sin(this.animTime * 4.5) * 0.12;
    this.pathLayer
      .ellipse(goalPos.x, goalPos.y, 7 * pulse, 3.5 * pulse)
      .stroke({ color: 0xf8fafc, width: 1.25, alpha: 0.34 * fade });
    this.pathLayer
      .ellipse(goalPos.x, goalPos.y, 2.4, 1.2)
      .fill({ color: 0xf8fafc, alpha: 0.45 * fade });
  }

  private renderActors(
    snapshot: GameSnapshot,
    dtSeconds: number,
    castShadowActive: boolean,
  ): void {
    const pos = tileToWorld(snapshot.player.x, snapshot.player.y);
    const weatherKind: WeatherKind = snapshot.weather?.kind ?? 'clear';
    const isRaining = weatherKind === 'rain' || weatherKind === 'storm';
    const isPlayerOutdoors =
      snapshot.player.currentBuildingId === null &&
      snapshot.player.insidePoiId === null &&
      !snapshot.car.inCar;
    const playerVisible = snapshot.player.insidePoiId === null && !snapshot.car.inCar;
    const playerPosture =
      snapshot.player.posture ??
      (snapshot.player.activeAction?.kind === 'bed' || snapshot.player.activeAction?.kind === 'home'
        ? 'lying'
        : snapshot.player.gait === 'seated'
          ? 'seated'
          : 'standing');

    this.playerBody.visible = playerVisible;
    if (playerVisible) {
      updateArticulatedCharacter(
        this.playerCharState,
        PLAYER_APPEARANCE,
        {
          facingAngle: snapshot.player.facingAngle,
          lookAngle: snapshot.player.lookAngle,
          stridePhase: snapshot.player.stridePhase,
          bodyLean: snapshot.player.bodyLean,
          gait: snapshot.player.gait,
          isSeated: playerPosture === 'seated',
          posture: playerPosture,
          hasUmbrella: isRaining && isPlayerOutdoors && snapshot.status === 'alive',
          hasShoppingBag: false,
          isDead: snapshot.status === 'dead',
          castShadowActive: castShadowActive && isPlayerOutdoors,
          speechMode: 'none',
        },
        { castShadowActive: castShadowActive && isPlayerOutdoors },
      );
    }

    this.playerContainer.position.set(pos.x, pos.y);
    this.playerContainer.zIndex = (snapshot.player.x + snapshot.player.y) * 10 + 6;

    this.renderCar(snapshot, dtSeconds);

    this.playerOverlay.clear();
    const action = snapshot.player.activeAction;
    if (action && action.totalMinutes > 0) {
      const progress = 1 - action.remainingMinutes / action.totalMinutes;
      const barW = 34;
      const barH = 5;
      const bx = -barW / 2;
      const by = playerPosture === 'lying' ? -36 : playerPosture === 'seated' ? -48 : -56;
      this.playerOverlay.roundRect(bx, by, barW, barH, 2.5).fill({ color: 0x0f172a, alpha: 0.85 });
      this.playerOverlay
        .roundRect(bx + 1, by + 1, Math.max(2, (barW - 2) * progress), barH - 2, 2)
        .fill(0x38bdf8);
    }

    // Active random event NPC (articulated 360°, oriented dynamically toward player)
    const eventNpc = snapshot.activeEvent?.npc;
    if (eventNpc) {
      const npcPos = tileToWorld(eventNpc.tx, eventNpc.ty);
      const faceToPlayer = Math.atan2(
        snapshot.player.y - eventNpc.ty,
        snapshot.player.x - eventNpc.tx,
      );
      updateArticulatedCharacter(
        this.hostileNpcCharState,
        HOSTILE_NPC_APPEARANCE,
        {
          facingAngle: faceToPlayer,
          lookAngle: faceToPlayer,
          stridePhase: 0,
          bodyLean: 0.12,
          gait: 'idle',
          isSeated: false,
          hasUmbrella: isRaining,
          hasShoppingBag: false,
          isDead: false,
          castShadowActive,
          speechMode: 'none',
        },
        { castShadowActive },
      );

      const pulse = Math.sin(this.animTime * 8) * 2.5;
      this.npcContainer.visible = true;
      this.npcContainer.position.set(npcPos.x, npcPos.y);
      this.npcContainer.zIndex = (eventNpc.tx + eventNpc.ty) * 10 + 6;

      this.npcOverlay.clear();
      this.npcOverlay
        .circle(0, -56 + pulse, 8)
        .fill(0xef4444)
        .stroke({ color: 0xffffff, width: 1.5 });
      this.npcOverlay.rect(-1.2, -60 + pulse, 2.4, 5).fill(0xffffff);
      this.npcOverlay.circle(0, -52.5 + pulse, 1.3).fill(0xffffff);
    } else {
      this.npcContainer.visible = false;
    }

    this.renderResidentNpcs(snapshot, castShadowActive);
  }

  private renderResidentNpcs(snapshot: GameSnapshot, castShadowActive: boolean): void {
    this.lastNpcs = snapshot.npcs;
    const activeIds = this.activeNpcIdsSet;
    activeIds.clear();
    const weatherKind: WeatherKind = snapshot.weather?.kind ?? 'clear';
    const isRaining = weatherKind === 'rain' || weatherKind === 'storm';

    for (const npc of snapshot.npcs) {
      activeIds.add(npc.id);
      let visual = this.residentVisuals.get(npc.id);

      if (!visual) {
        const container = new Container();
        const body = new Graphics();
        const firstName = npc.name.split(' ')[0] ?? npc.name;
        const label = new Text({ text: firstName, style: PROP_LABEL_STYLE });
        label.anchor.set(0.5, 1);
        label.position.set(0, -45);
        container.addChild(body, label);
        this.depthLayer.addChild(container);
        const appearance: CharacterAppearance = {
          ...npc.appearance,
          hairStyle: deriveNpcHairStyle(npc.personaId),
        };
        visual = {
          container,
          body,
          label,
          appearance,
          characterState: { graphics: body, lastPoseKey: '' },
        };
        this.residentVisuals.set(npc.id, visual);
      }

      const isSitting = npc.activity === 'sitting' || npc.gait === 'seated';
      const hasUmbrella = isRaining && npc.activity !== 'at_home';
      const speechMode =
        npc.activity === 'talking'
          ? 'talking'
          : npc.activity === 'plaza_social'
            ? 'plaza_social'
            : 'none';

      visual.label.position.set(0, isSitting ? -39 : hasUmbrella ? -52 : -45);
      updateArticulatedCharacter(
        visual.characterState,
        visual.appearance,
        {
          facingAngle: npc.facingAngle,
          lookAngle: npc.lookAngle,
          stridePhase: npc.stridePhase,
          bodyLean: npc.bodyLean,
          gait: npc.gait,
          isSeated: isSitting,
          hasUmbrella,
          hasShoppingBag: npc.activity === 'visiting_shop',
          isDead: false,
          castShadowActive,
          speechMode,
          socialBobPhase:
            speechMode === 'plaza_social' ? this.animTime * 3.2 + (npc.tileX + npc.tileY) : 0,
        },
        { castShadowActive },
      );

      const pos = tileToWorld(npc.x, npc.y);
      visual.container.position.set(pos.x, pos.y);
      visual.container.zIndex = (npc.x + npc.y) * 10 + 6;
      visual.container.visible = true;
    }

    for (const [id, visual] of this.residentVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.depthLayer.removeChild(visual.container);
        visual.container.destroy({ children: true });
        this.residentVisuals.delete(id);
      }
    }
  }

  private updateCamera(snapshot: GameSnapshot, dtSeconds: number): void {
    const viewW = this.app.screen.width;
    const viewH = this.app.screen.height;

    if (this.followPlayer) {
      const target = tileToWorld(snapshot.player.x, snapshot.player.y);
      const camAlpha = 1 - Math.exp(-8 * Math.max(0, Math.min(dtSeconds, 0.25)));
      this.camX += (target.x - this.camX) * camAlpha;
      this.camY += (target.y - this.camY) * camAlpha;
    }

    const camOffX = Math.round(viewW / 2 - this.camX * this.zoom);
    const camOffY = Math.round(viewH / 2 - this.camY * this.zoom);
    this.worldContainer.scale.set(this.zoom);
    this.worldContainer.position.set(camOffX, camOffY);
    this.lightPool.container.scale.set(this.zoom);
    this.lightPool.container.position.set(camOffX, camOffY);
  }

  private renderDayNightOverlay(ambientGrade: AmbientGrade): void {
    const w = this.app.screen.width;
    const h = this.app.screen.height;

    if (ambientGrade.multiplyTint === 0xffffff) {
      this.ambientGradeSprite.visible = false;
    } else {
      this.ambientGradeSprite.visible = true;
      this.ambientGradeSprite.width = w;
      this.ambientGradeSprite.height = h;
      this.ambientGradeSprite.tint = ambientGrade.multiplyTint;
      this.ambientGradeSprite.alpha = 1;
    }

    this.vignetteSprite.width = w;
    this.vignetteSprite.height = h;
    this.vignetteSprite.alpha = ambientGrade.vignetteAlpha;
  }

  private renderWorldLighting(
    snapshot: GameSnapshot,
    hour: number,
    weatherKind: WeatherKind,
    ambientGrade: AmbientGrade,
  ): void {
    const atlas = this.atlas;
    if (!atlas) {
      return;
    }

    this.lightPool.beginFrame();
    this.wetReflectionPool.beginFrame();

    const activeBuildingId = snapshot.visibility.currentBuildingId;
    const hasLitRooms = (snapshot.litRooms?.length ?? 0) > 0;
    const hasActiveAppliances = (snapshot.activeAppliances?.length ?? 0) > 0;
    const e = ambientGrade.emissiveStrength;
    const wetness = ambientGrade.wetness;
    const weatherIntensity = snapshot.weather?.intensity ?? 0;
    const wetStrength =
      (weatherKind === 'rain' || weatherKind === 'storm') && wetness > 0.01
        ? wetness * (0.45 + 0.55 * weatherIntensity)
        : 0;

    const tex = atlas.materials.lighting;
    const paneG = this.lightPool.windowPaneGraphics;
    const closedCurtainsSet = this.closedCurtainsSet;
    const litRoomsSet = this.litRoomsSet;
    const visibleSet =
      activeBuildingId !== null && (hasLitRooms || hasActiveAppliances)
        ? this.visibleTilesSet
        : null;
    const viewBounds = this.getViewBounds(240);

    // 1. Streetlamps & lantern_posts (frustum culled, soft volumetric + ground pool + wet reflection)
    if (e > 0.02) {
      for (const built of this.builtChunks.values()) {
        if (!IsometricRenderer.intersectsView(built.worldBounds, viewBounds)) {
          continue;
        }
        for (let i = 0; i < built.streetLights.length; i += 1) {
          const sl = built.streetLights[i]!;
          if (
            sl.x < viewBounds.minX ||
            sl.x > viewBounds.maxX ||
            sl.y < viewBounds.minY ||
            sl.y > viewBounds.maxY
          ) {
            continue;
          }
          if (sl.kind === 'streetlamp') {
            // Wider warm 2:1 isometric ground pool spilling onto sidewalk and asphalt
            this.lightPool.emit(tex.light_radial_soft, sl.x, sl.y, 210, 105, 0xf59e0b, 0.34 * e);
            this.lightPool.emit(tex.light_radial_soft, sl.x, sl.y, 96, 48, 0xfde68a, 0.26 * e);
            // Soft downward volumetric light cone
            this.lightPool.emit(
              tex.light_cone_down,
              sl.headX,
              sl.headY,
              78,
              Math.max(40, sl.y - sl.headY + 12),
              0xfef08a,
              0.20 * e,
              0.5,
              0.04,
            );
            // Tighter bulb halo so nearby house roofs do not catch stray glow bleed
            this.lightPool.emit(tex.light_radial_soft, sl.headX, sl.headY, 24, 24, 0xfffbeb, 0.48 * e);
            if (
              wetStrength > 0.02 &&
              (this.getOutdoorTileFlags(sl.tx, sl.ty) & OUTDOOR_WET_PAVED) !== 0
            ) {
              const shimmer = 0.86 + 0.14 * Math.sin(this.waterTime * 3.1 + sl.tx * 0.7 + sl.ty);
              this.wetReflectionPool.emit(
                tex.light_wet_reflection,
                sl.x,
                sl.y + 4,
                42,
                104,
                0xf59e0b,
                0.34 * wetStrength * e * shimmer,
                0.5,
                0.08,
              );
            }
          } else {
            this.lightPool.emit(tex.light_radial_soft, sl.x, sl.y, 140, 70, 0xfb923c, 0.30 * e);
            this.lightPool.emit(tex.light_radial_soft, sl.x, sl.y, 68, 34, 0xfef3c7, 0.24 * e);
            this.lightPool.emit(
              tex.light_cone_down,
              sl.headX,
              sl.headY,
              52,
              Math.max(30, sl.y - sl.headY + 10),
              0xfef3c7,
              0.17 * e,
              0.5,
              0.04,
            );
            this.lightPool.emit(tex.light_radial_soft, sl.headX, sl.headY, 20, 20, 0xfef3c7, 0.44 * e);
            if (
              wetStrength > 0.02 &&
              (this.getOutdoorTileFlags(sl.tx, sl.ty) & OUTDOOR_WET_PAVED) !== 0
            ) {
              const shimmer = 0.86 + 0.14 * Math.sin(this.waterTime * 2.9 + sl.tx + sl.ty * 0.6);
              this.wetReflectionPool.emit(
                tex.light_wet_reflection,
                sl.x,
                sl.y + 4,
                32,
                82,
                0xfb923c,
                0.28 * wetStrength * e * shimmer,
                0.5,
                0.08,
              );
            }
          }

          // M5 subtle deterministic night fireflies/moths orbiting lit streetlamps (zero-alloc, paused at speed === 0)
          if (ambientGrade.nightFactor > 0.35 && weatherKind !== 'storm') {
            const bugAlphaBase =
              Math.min(1, (ambientGrade.nightFactor - 0.35) / 0.45) *
              (weatherKind === 'rain' ? 0.35 : 0.85);
            const count = 2 + (hash2d(sl.tx, sl.ty, 0x4d4f5448) & 1);
            const bugColor = sl.kind === 'lantern_post' ? 0xbef264 : 0xfef08a;
            for (let b = 0; b < count; b += 1) {
              const p0 = hash01(sl.tx * 7 + b, sl.ty * 13 + b, 0x46495245);
              const spd = hash01(sl.tx * 11 + b, sl.ty * 5 + b, 0x4d4f5449);
              const rx = hash01(sl.tx * 3 + b, sl.ty * 17 + b, 0x52584255);
              const ry = hash01(sl.tx * 19 + b, sl.ty * 7 + b, 0x52594255);
              const a = this.simEffectTime * (1.2 + spd * 0.9) + p0 * Math.PI * 2;
              const bx = sl.headX + Math.cos(a) * (7 + rx * 9);
              const by = sl.headY + 4 + Math.sin(a * 1.65 + p0 * 5) * (4 + ry * 5);
              const blink =
                0.35 + 0.65 * Math.max(0, Math.sin(this.simEffectTime * (2.2 + spd * 1.6) + p0 * 9));
              paneG.circle(bx, by, 3.0).fill({ color: bugColor, alpha: blink * bugAlphaBase * 0.24 });
              paneG.circle(bx, by, 1.15).fill({ color: bugColor, alpha: blink * bugAlphaBase * 0.92 });
            }
          }
        }
      }

      // 2. Exterior lit building windows (crisp pane quad + soft window spill + wet reflection)
      const isLateNight = hour >= 23 || hour < 5;
      for (const built of this.builtChunks.values()) {
        if (!IsometricRenderer.intersectsView(built.worldBounds, viewBounds)) {
          continue;
        }
        for (let i = 0; i < built.windowLights.length; i += 1) {
          const wl = built.windowLights[i]!;
          if (activeBuildingId !== null && wl.buildingId === activeBuildingId) {
            continue;
          }
          if (
            wl.spillX < viewBounds.minX ||
            wl.spillX > viewBounds.maxX ||
            wl.spillY < viewBounds.minY ||
            wl.spillY > viewBounds.maxY
          ) {
            continue;
          }
          let isLit = false;
          if (wl.isPlayerHome) {
            isLit = wl.rKey !== null && litRoomsSet.has(wl.rKey);
          } else if (wl.isCommercial) {
            isLit = !isLateNight || wl.lateNightHash < 70;
          } else {
            isLit = isLateNight ? wl.lateNightHash < 38 : wl.lateNightHash < 82;
          }
          if (!isLit) {
            continue;
          }
          if (closedCurtainsSet.has(wl.eKey)) {
            paneG.poly(wl.panePoly).fill({ color: 0xf59e0b, alpha: 0.14 * e });
          } else {
            const winTint = wl.isCommercial ? 0xffe4a3 : 0xffc86b;
            paneG.poly(wl.panePoly).fill({ color: winTint, alpha: 0.48 * e });
            this.lightPool.emit(
              tex.light_window_spill,
              wl.spillX,
              wl.spillY,
              76,
              38,
              0xf59e0b,
              0.27 * e,
            );
            const paneCx = (wl.panePoly[0]! + wl.panePoly[4]!) * 0.5;
            const paneCy = (wl.panePoly[1]! + wl.panePoly[5]!) * 0.5;
            this.lightPool.emit(
              tex.light_radial_soft,
              paneCx,
              paneCy,
              26,
              20,
              winTint,
              0.20 * e,
            );
            if (
              wetStrength > 0.02 &&
              (this.getOutdoorTileFlags(wl.tx, wl.ty) & OUTDOOR_WET_PAVED) !== 0
            ) {
              const shimmer = 0.86 + 0.14 * Math.sin(this.waterTime * 3.0 + wl.lateNightHash);
              this.wetReflectionPool.emit(
                tex.light_wet_reflection,
                wl.spillX,
                wl.spillY + 3,
                28,
                64,
                0xfde68a,
                0.22 * wetStrength * e * shimmer,
                0.5,
                0.08,
              );
            }
          }
        }
      }

      // 3. Commercial fascia sign soft night glow + wet reflection
      if (e > 0.05) {
        for (const built of this.builtChunks.values()) {
          if (!IsometricRenderer.intersectsView(built.worldBounds, viewBounds)) {
            continue;
          }
          for (let i = 0; i < built.signLights.length; i += 1) {
            const sg = built.signLights[i]!;
            if (activeBuildingId === sg.buildingId) {
              continue;
            }
            if (
              sg.x < viewBounds.minX ||
              sg.x > viewBounds.maxX ||
              sg.y < viewBounds.minY ||
              sg.y > viewBounds.maxY
            ) {
              continue;
            }
            this.lightPool.emit(
              tex.light_radial_soft,
              sg.x,
              sg.y,
              sg.rx * 2.0,
              sg.ry * 1.6,
              sg.color,
              0.14 * e,
            );
            if (
              wetStrength > 0.02 &&
              (this.getOutdoorTileFlags(sg.groundTx, sg.groundTy) & OUTDOOR_WET_PAVED) !== 0
            ) {
              const shimmer = 0.86 + 0.14 * Math.sin(this.waterTime * 2.7 + sg.groundTx);
              this.wetReflectionPool.emit(
                tex.light_wet_reflection,
                sg.x,
                sg.y + 46,
                40,
                78,
                sg.color,
                0.26 * wetStrength * e * shimmer,
                0.5,
                0.08,
              );
            }
          }
        }
      }
      // 3b. Night screen glows on vending machines & ATMs (M5)
      for (const built of this.builtChunks.values()) {
        if (!IsometricRenderer.intersectsView(built.worldBounds, viewBounds)) {
          continue;
        }
        for (let i = 0; i < built.kioskLights.length; i += 1) {
          const kl = built.kioskLights[i]!;
          if (
            kl.x < viewBounds.minX ||
            kl.x > viewBounds.maxX ||
            kl.y < viewBounds.minY ||
            kl.y > viewBounds.maxY
          ) {
            continue;
          }
          this.lightPool.emit(tex.light_radial_soft, kl.screenX, kl.screenY, 34, 28, kl.color, 0.44 * e);
          this.lightPool.emit(tex.light_radial_soft, kl.x + 4, kl.y + 6, 62, 32, kl.color, 0.2 * e);
          if (
            wetStrength > 0.02 &&
            (this.getOutdoorTileFlags(kl.tx, kl.ty) & OUTDOOR_WET_PAVED) !== 0
          ) {
            this.wetReflectionPool.emit(
              tex.light_wet_reflection,
              kl.x + 4,
              kl.y + 10,
              24,
              54,
              kl.color,
              0.24 * wetStrength * e,
              0.5,
              0.1,
            );
          }
        }
      }
    }

    // 3c. Cycling intersection traffic lights (active both day and night, M5)
    for (const built of this.builtChunks.values()) {
      if (!IsometricRenderer.intersectsView(built.worldBounds, viewBounds)) {
        continue;
      }
      for (let i = 0; i < built.trafficLights.length; i += 1) {
        const tl = built.trafficLights[i]!;
        if (
          tl.x < viewBounds.minX ||
          tl.x > viewBounds.maxX ||
          tl.y < viewBounds.minY ||
          tl.y > viewBounds.maxY
        ) {
          continue;
        }
        const phase = getTrafficLightPhase(snapshot.clock.elapsedMinutes, tl.axis);
        const color = phase === 'red' ? 0xef4444 : phase === 'yellow' ? 0xfacc15 : 0x22c55e;
        const lensY =
          phase === 'red' ? tl.lensRedY : phase === 'yellow' ? tl.lensYellowY : tl.lensGreenY;
        paneG.circle(tl.lensX, lensY, 2.2).fill({ color, alpha: 0.95 });
        this.lightPool.emit(tex.light_radial_soft, tl.lensX, lensY, 28, 28, color, 0.36 + 0.44 * e);
        if (e > 0.05) {
          this.lightPool.emit(tex.light_radial_soft, tl.x, tl.y, 74, 37, color, 0.14 * e);
          if (
            wetStrength > 0.02 &&
            (this.getOutdoorTileFlags(tl.tx, tl.ty) & OUTDOOR_WET_PAVED) !== 0
          ) {
            this.wetReflectionPool.emit(
              tex.light_wet_reflection,
              tl.x,
              tl.y + 4,
              26,
              64,
              color,
              0.22 * wetStrength * e,
              0.5,
              0.08,
            );
          }
        }
      }
    }

    // 4. Switchable interior room lamps, ceiling glow & live M5 appliance lights (TV/stove/lamp/coffee)
    if (activeBuildingId !== null && (hasLitRooms || hasActiveAppliances) && visibleSet) {
      const indoorBoost = 0.65 + 0.55 * ambientGrade.nightFactor;
      for (const built of this.builtChunks.values()) {
        if (!built.hasBuilding(activeBuildingId)) {
          continue;
        }
        for (let i = 0; i < built.furniture.length; i += 1) {
          const item = built.furniture[i]!;
          if (item.prop.buildingId !== activeBuildingId) {
            continue;
          }
          const tKey = tileKey(item.prop.tx, item.prop.ty);
          if (!visibleSet.has(tKey)) {
            continue;
          }
          const isIndividuallyActive = this.activeAppliancesSet.has(item.prop.id);
          if (item.prop.kind === 'lamp') {
            const rKind = built.chunk.rooms[tKey];
            const isRoomLit = rKind ? litRoomsSet.has(roomKey(activeBuildingId, rKind)) : false;
            if (isIndividuallyActive || isRoomLit) {
              const p = tileToWorld(item.prop.tx, item.prop.ty);
              const mult = isIndividuallyActive && isRoomLit ? 1.18 : 1.0;
              this.lightPool.emit(
                tex.light_radial_soft,
                p.x,
                p.y - 6,
                136,
                68,
                0xf59e0b,
                Math.min(0.42, 0.22 * indoorBoost * mult),
              );
              this.lightPool.emit(
                tex.light_radial_soft,
                p.x,
                p.y - 6,
                54,
                27,
                0xfef3c7,
                Math.min(0.42, 0.3 * indoorBoost * mult),
              );
            }
          } else if (item.prop.kind === 'tv' && isIndividuallyActive) {
            const seedPhase = hash01(item.prop.tx, item.prop.ty, 0x4150504c) * Math.PI * 2;
            const flicker =
              0.72 +
              0.16 * Math.sin(this.simEffectTime * 7.3 + seedPhase) +
              0.12 * Math.sin(this.simEffectTime * 19.1 + seedPhase * 2.1);
            const p = tileToWorld(item.prop.tx, item.prop.ty);
            this.lightPool.emit(
              tex.light_radial_soft,
              p.x,
              p.y - 12,
              104,
              52,
              0x38bdf8,
              0.24 * flicker * indoorBoost,
            );
            this.lightPool.emit(
              tex.light_radial_soft,
              p.x,
              p.y - 12,
              44,
              24,
              0xe0f2fe,
              0.3 * flicker * indoorBoost,
            );
          } else if (item.prop.kind === 'stove' && isIndividuallyActive) {
            const seedPhase = hash01(item.prop.tx, item.prop.ty, 0x4150504c) * Math.PI * 2;
            const pulse = 0.78 + 0.22 * Math.sin(this.simEffectTime * 5.2 + seedPhase);
            const p = tileToWorld(item.prop.tx, item.prop.ty);
            this.lightPool.emit(
              tex.light_radial_soft,
              p.x,
              p.y - 14,
              72,
              36,
              0xf97316,
              0.22 * pulse * indoorBoost,
            );
          } else if (item.prop.kind === 'coffee_machine' && isIndividuallyActive) {
            const p = tileToWorld(item.prop.tx, item.prop.ty);
            this.lightPool.emit(
              tex.light_radial_soft,
              p.x,
              p.y - 14,
              34,
              18,
              0xf59e0b,
              0.12 * indoorBoost,
            );
          }
        }
        if (hasLitRooms) {
          for (const [tKey, entry] of built.interiorFloors.entries()) {
            if (entry.buildingId !== activeBuildingId || !visibleSet.has(tKey)) {
              continue;
            }
            if (litRoomsSet.has(roomKey(activeBuildingId, entry.roomKind))) {
              this.lightPool.emit(
                tex.light_radial_soft,
                entry.sprite.x,
                entry.sprite.y,
                74,
                37,
                0xfde68a,
                0.11 * indoorBoost,
              );
            }
          }
        }
      }
    }

    // 5. Car volumetric headlights, taillights, brake/reverse glows & wet reflections
    // Strictly obeys car.headlightsOn (OFF when parked at dusk/night, ON when driving/toggled)
    const car = snapshot.car;
    const carHeadlightStrength = car.headlightsOn ? Math.max(0.28, e) : 0;
    if (carHeadlightStrength > 0.04 || car.brakeLightsOn || car.reverseLightsOn) {
      const carPos = tileToWorld(car.x, car.y);
      const anchors = getPlayerCarLightAnchors(car, carPos.x, carPos.y, this.lastCarIdleJitterZ);
      const beamAngle = anchors.beamAngle;

      if (carHeadlightStrength > 0.04) {
        const [hl1, hl2] = anchors.headlights;

        this.lightPool.emit(
          tex.light_headlight_beam,
          hl1[0],
          hl1[1],
          118,
          56,
          0xfef9c3,
          0.42 * carHeadlightStrength,
          0.04,
          0.5,
          beamAngle,
        );
        this.lightPool.emit(
          tex.light_headlight_beam,
          hl2[0],
          hl2[1],
          118,
          56,
          0xfef9c3,
          0.42 * carHeadlightStrength,
          0.04,
          0.5,
          beamAngle,
        );
        this.lightPool.emit(
          tex.light_radial_soft,
          hl1[0],
          hl1[1],
          20,
          20,
          0xfffbeb,
          0.46 * carHeadlightStrength,
        );
        this.lightPool.emit(
          tex.light_radial_soft,
          hl2[0],
          hl2[1],
          20,
          20,
          0xfffbeb,
          0.46 * carHeadlightStrength,
        );

        if (
          wetStrength > 0.02 &&
          (this.getOutdoorTileFlags(Math.floor(car.x), Math.floor(car.y)) & OUTDOOR_WET_PAVED) !==
            0
        ) {
          const frontRoad = anchors.frontRoad;
          this.wetReflectionPool.emit(
            tex.light_wet_reflection,
            frontRoad[0],
            frontRoad[1],
            44,
            72,
            0xfef08a,
            0.30 * wetStrength * carHeadlightStrength,
            0.5,
            0.12,
          );
        }
      }

      const tailStrength = Math.max(carHeadlightStrength, car.brakeLightsOn ? 0.9 : 0);
      if (tailStrength > 0.04) {
        const [tl1, tl2] = anchors.taillights;
        const tailColor = car.brakeLightsOn ? 0xff1f4b : 0xef4444;
        const tailSize = car.brakeLightsOn ? 28 : 18;
        const tailAlpha = car.brakeLightsOn ? 0.46 : 0.24 * tailStrength;
        this.lightPool.emit(tex.light_radial_soft, tl1[0], tl1[1], tailSize, tailSize, tailColor, tailAlpha);
        this.lightPool.emit(tex.light_radial_soft, tl2[0], tl2[1], tailSize, tailSize, tailColor, tailAlpha);

        if (
          wetStrength > 0.02 &&
          (this.getOutdoorTileFlags(Math.floor(car.x), Math.floor(car.y)) & OUTDOOR_WET_PAVED) !==
            0
        ) {
          const rearRoad = anchors.rearRoad;
          this.wetReflectionPool.emit(
            tex.light_wet_reflection,
            rearRoad[0],
            rearRoad[1],
            34,
            58,
            tailColor,
            (car.brakeLightsOn ? 0.34 : 0.20) * wetStrength * tailStrength,
            0.5,
            0.12,
          );
        }
      }

      if (car.reverseLightsOn) {
        const [rl1, rl2] = anchors.reverseLights;
        this.lightPool.emit(tex.light_radial_soft, rl1[0], rl1[1], 18, 18, 0xf8fafc, 0.38);
        this.lightPool.emit(tex.light_radial_soft, rl2[0], rl2[1], 18, 18, 0xf8fafc, 0.38);
      }
    }

    // Daytime & overcast wet-asphalt sky sheen glints on open road tiles during rain/storm
    if (wetStrength > 0.05) {
      const skySheenAlpha = 0.14 * wetStrength * (1 - ambientGrade.nightFactor * 0.55);
      if (skySheenAlpha > 0.015) {
        for (const built of this.builtChunks.values()) {
          if (!IsometricRenderer.intersectsView(built.worldBounds, viewBounds)) {
            continue;
          }
          const originTx = built.chunk.cx * CHUNK_SIZE;
          const originTy = built.chunk.cy * CHUNK_SIZE;
          for (let ly = 0; ly < CHUNK_SIZE; ly += 2) {
            for (let lx = 0; lx < CHUNK_SIZE; lx += 2) {
              const kind = built.chunk.tiles[ly * CHUNK_SIZE + lx];
              if (kind !== 'road') {
                continue;
              }
              const tx = originTx + lx;
              const ty = originTy + ly;
              if (((tx * 3 + ty * 5) & 3) !== 0) {
                continue;
              }
              if ((this.getOutdoorTileFlags(tx, ty) & OUTDOOR_WET_PAVED) === 0) {
                continue;
              }
              const pos = tileToWorld(tx, ty);
              if (
                pos.x < viewBounds.minX ||
                pos.x > viewBounds.maxX ||
                pos.y < viewBounds.minY ||
                pos.y > viewBounds.maxY
              ) {
                continue;
              }
              const shimmer = 0.82 + 0.18 * Math.sin(this.waterTime * 2.4 + tx * 0.9 + ty * 0.7);
              this.wetReflectionPool.emit(
                tex.light_radial_soft,
                pos.x,
                pos.y,
                56,
                26,
                0x93c5fd,
                skySheenAlpha * shimmer,
              );
            }
          }
        }
      }
    }

    this.lightPool.endFrame();
    this.wetReflectionPool.endFrame();
  }

  private renderWeather(snapshot: GameSnapshot, dtSeconds: number): void {
    const g = this.weatherLayer;
    g.clear();

    const weatherKind: WeatherKind = snapshot.weather?.kind ?? 'clear';
    if (weatherKind !== 'rain' && weatherKind !== 'storm') {
      return;
    }

    // INV-SIM-01: rain animation pauses cleanly when speed === 0 or player is dead
    if (snapshot.speed > 0 && snapshot.status === 'alive') {
      this.weatherTime += dtSeconds * Math.min(snapshot.speed, 2);
    }

    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const isStorm = weatherKind === 'storm';
    const indoorDim = snapshot.visibility.currentBuildingId !== null ? 0.42 : 1.0;

    // 2-layer pooled isometric rain streaks (distant fine mist layer + crisp foreground streaks)
    const bgCount = isStorm ? 180 : 160;
    const fgCount = isStorm ? 160 : 120;
    const bgFallRate = isStorm ? 1.25 : 0.85;
    const fgFallRate = isStorm ? 1.65 : 1.15;
    const bgWindDx = isStorm ? -8.5 : -3.8;
    const fgWindDx = isStorm ? -13.5 : -6.2;
    const bgStreakDy = isStorm ? 20 : 16;
    const fgStreakDy = isStorm ? 32 : 26;
    const windDrift = isStorm ? 0.24 : 0.10;

    for (let i = 0; i < bgCount; i += 1) {
      const d = this.rainDrops[i]!;
      const phase = (d.v0 + this.weatherTime * d.speed * bgFallRate) % 1;
      const u = (((d.u0 - phase * windDrift) % 1) + 1) % 1;
      const x = u * (w + 40) - 20;
      const y = phase * (h + 40) - 20;
      g.moveTo(x, y).lineTo(x + bgWindDx * d.len, y + bgStreakDy * d.len);
    }
    g.stroke({
      color: isStorm ? 0x94a3b8 : 0xbae6fd,
      width: 0.85,
      alpha: (isStorm ? 0.30 : 0.24) * indoorDim,
    });

    for (let i = bgCount; i < bgCount + fgCount; i += 1) {
      const d = this.rainDrops[i]!;
      const phase = (d.v0 + this.weatherTime * d.speed * fgFallRate) % 1;
      const u = (((d.u0 - phase * (windDrift * 1.15)) % 1) + 1) % 1;
      const x = u * (w + 48) - 24;
      const y = phase * (h + 48) - 24;
      g.moveTo(x, y).lineTo(x + fgWindDx * d.len, y + fgStreakDy * d.len);
    }
    g.stroke({
      color: isStorm ? 0xe2e8f0 : 0xdbeafe,
      width: isStorm ? 1.5 : 1.35,
      alpha: (isStorm ? 0.56 : 0.48) * indoorDim,
    });

    // Subtle deterministic storm sheet-lightning flash
    if (isStorm) {
      const cycle = this.weatherTime % 21.5;
      if (cycle < 0.18) {
        const flashAlpha = Math.sin((cycle / 0.18) * Math.PI) * 0.13 * indoorDim;
        g.rect(0, 0, w, h).fill({ color: 0xe0f2fe, alpha: flashAlpha });
      }
    }
  }

  // --- Pointer / Touch Input ---

  private clientToTile(clientX: number, clientY: number): { tx: number; ty: number } | null {
    if (!this.containerEl) {
      return null;
    }
    const rect = this.app.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx - this.worldContainer.position.x) / this.zoom;
    const wy = (sy - this.worldContainer.position.y) / this.zoom;
    const exact = worldToTileFloat(wx, wy);
    return { tx: exact.x, ty: exact.y };
  }

  private emitSteerFromClient(clientX: number, clientY: number): void {
    const tile = this.clientToTile(clientX, clientY);
    if (!tile) {
      return;
    }
    if (
      this.lastSteerTile &&
      Math.hypot(tile.tx - this.lastSteerTile.tx, tile.ty - this.lastSteerTile.ty) < 0.2
    ) {
      return;
    }
    this.lastSteerTile = tile;
    if (this.callbacks.onTileSteer) {
      this.callbacks.onTileSteer(tile.tx, tile.ty);
    } else {
      this.callbacks.onTileTap(tile.tx, tile.ty);
    }
  }

  private updateHoldSteering(dtSeconds: number): void {
    if (this.mapNavigationMode || this.activePointers.size !== 1 || !this.holdClientPos) {
      return;
    }

    this.holdElapsed += dtSeconds;
    if (!this.isSteering && this.holdElapsed >= 0.16) {
      this.isSteering = true;
      this.dragMoved = true;
      this.followPlayer = true;
    }

    if (this.isSteering) {
      this.emitSteerFromClient(this.holdClientPos.x, this.holdClientPos.y);
    }
  }

  private readonly handlePointerDown = (e: PointerEvent) => {
    this.app.canvas.setPointerCapture(e.pointerId);
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 1) {
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.lastPanPoint = { x: e.clientX, y: e.clientY };
      this.holdClientPos = { x: e.clientX, y: e.clientY };
      this.holdElapsed = 0;
      this.dragMoved = false;
      this.isSteering = false;
      this.lastSteerTile = null;
      this.lastPinchDist = null;
    } else if (this.activePointers.size === 2) {
      this.dragMoved = true;
      this.isSteering = false;
      this.holdClientPos = null;
      this.lastSteerTile = null;
      this.lastPinchDist = this.computePinchDistance();
    }
  };

  private readonly handlePointerMove = (e: PointerEvent) => {
    if (!this.activePointers.has(e.pointerId)) {
      return;
    }
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 2) {
      const dist = this.computePinchDistance();
      if (this.lastPinchDist && this.lastPinchDist > 0 && dist > 0) {
        const factor = dist / this.lastPinchDist;
        this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
      }
      this.lastPinchDist = dist;
      return;
    }

    if (this.activePointers.size === 1 && this.dragStart && this.lastPanPoint) {
      this.holdClientPos = { x: e.clientX, y: e.clientY };
      const totalDist = Math.hypot(e.clientX - this.dragStart.x, e.clientY - this.dragStart.y);

      if (this.mapNavigationMode) {
        if (totalDist > TAP_THRESHOLD_PX) {
          this.dragMoved = true;
          this.followPlayer = false;
        }
        if (this.dragMoved) {
          const dx = e.clientX - this.lastPanPoint.x;
          const dy = e.clientY - this.lastPanPoint.y;
          this.camX -= dx / this.zoom;
          this.camY -= dy / this.zoom;
        }
      } else {
        if (totalDist > TAP_THRESHOLD_PX) {
          this.dragMoved = true;
          this.isSteering = true;
          this.followPlayer = true;
        }
        if (this.isSteering) {
          this.emitSteerFromClient(e.clientX, e.clientY);
        }
      }

      this.lastPanPoint = { x: e.clientX, y: e.clientY };
    }
  };

  private findTappedNpc(clientX: number, clientY: number): NpcSnapshot | null {
    if (!this.containerEl || this.lastNpcs.length === 0) {
      return null;
    }
    const rect = this.app.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx - this.worldContainer.position.x) / this.zoom;
    const wy = (sy - this.worldContainer.position.y) / this.zoom;

    let closest: NpcSnapshot | null = null;
    let bestDist = Infinity;

    for (const npc of this.lastNpcs) {
      const pos = tileToWorld(npc.x, npc.y);
      const dx = Math.abs(wx - pos.x);
      if (dx <= 22 && wy >= pos.y - 54 && wy <= pos.y + 12) {
        const centerY = npc.activity === 'sitting' ? pos.y - 16 : pos.y - 22;
        const d = Math.hypot(wx - pos.x, wy - centerY);
        if (d < bestDist) {
          bestDist = d;
          closest = npc;
        }
      }
    }

    return closest;
  }

  private updateLivingStreetscape(snapshot: GameSnapshot): void {
    const weatherKind: WeatherKind = snapshot.weather?.kind ?? 'clear';
    const amp =
      weatherKind === 'storm'
        ? 0.088
        : weatherKind === 'rain'
          ? 0.052
          : weatherKind === 'overcast'
            ? 0.03
            : 0.018;
    const freq =
      weatherKind === 'storm'
        ? 4.1
        : weatherKind === 'rain'
          ? 2.75
          : weatherKind === 'overcast'
            ? 1.85
            : 1.35;
    const windScale =
      weatherKind === 'storm' ? 2.1 : weatherKind === 'rain' ? 1.55 : weatherKind === 'overcast' ? 1.2 : 0.9;

    const viewBounds = this.getViewBounds(220);
    for (const built of this.builtChunks.values()) {
      if (!IsometricRenderer.intersectsView(built.worldBounds, viewBounds)) {
        continue;
      }
      for (let i = 0; i < built.windSwayProps.length; i += 1) {
        const p = built.windSwayProps[i]!;
        if (
          p.x < viewBounds.minX ||
          p.x > viewBounds.maxX ||
          p.y < viewBounds.minY ||
          p.y > viewBounds.maxY
        ) {
          continue;
        }
        p.target.skew.x = Math.sin(this.simEffectTime * freq + p.phase) * amp * p.strength;
      }
      for (let i = 0; i < built.rooftopFlags.length; i += 1) {
        const f = built.rooftopFlags[i]!;
        if (
          f.x < viewBounds.minX ||
          f.x > viewBounds.maxX ||
          f.y < viewBounds.minY ||
          f.y > viewBounds.maxY
        ) {
          continue;
        }
        drawRooftopFlag(f.graphics, f.x, f.y, this.simEffectTime, windScale, f.phase);
      }
    }
  }

  private resetFloatingFeedback(): void {
    for (let i = 0; i < this.feedbackPool.length; i += 1) {
      const slot = this.feedbackPool[i]!;
      slot.active = false;
      slot.text.visible = false;
      slot.age = 0;
    }
    this.seenFeedbackIds.clear();
  }

  private updateFloatingFeedback(snapshot: GameSnapshot, dtSeconds: number): void {
    const events = snapshot.worldFeedbackEvents ?? [];
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i]!;
      const key = String(ev.id);
      if (this.seenFeedbackIds.has(key)) {
        continue;
      }
      if (this.seenFeedbackIds.size > 64) {
        this.seenFeedbackIds.clear();
      }
      this.seenFeedbackIds.add(key);

      let slot: FloatingFeedbackSlot | null = null;
      let oldestSlot: FloatingFeedbackSlot | null = null;
      for (let s = 0; s < this.feedbackPool.length; s += 1) {
        const cand = this.feedbackPool[s]!;
        if (!cand.active) {
          slot = cand;
          break;
        }
        if (!oldestSlot || cand.age > oldestSlot.age) {
          oldestSlot = cand;
        }
      }
      const target = slot ?? oldestSlot;
      if (!target) {
        continue;
      }

      const pos = tileToWorld(ev.x, ev.y);
      let overlapCount = 0;
      for (let s = 0; s < this.feedbackPool.length; s += 1) {
        const other = this.feedbackPool[s]!;
        if (
          other.active &&
          other !== target &&
          Math.abs(other.baseX - pos.x) < 20 &&
          other.age < 0.45
        ) {
          overlapCount += 1;
        }
      }

      const color =
        ev.kind === 'money'
          ? ev.text.includes('-')
            ? 0xfca5a5
            : 0xfef08a
          : ev.kind === 'energy' || ev.kind === 'health' || ev.kind === 'hunger'
            ? 0x4ade80
            : ev.kind === 'horn'
              ? 0x38bdf8
              : ev.kind === 'headlights'
                ? 0xfef08a
                : 0xf8fafc;

      target.active = true;
      target.baseX = pos.x;
      target.baseY = pos.y - 44 - overlapCount * 14;
      target.age = 0;
      target.duration = 1.45;
      target.risePx = 28;
      target.text.text = ev.text;
      target.text.style.fill = color;
      target.text.position.set(target.baseX, target.baseY);
      target.text.alpha = 0;
      target.text.scale.set(0.8);
      target.text.visible = true;
    }

    const simRunning = snapshot.speed > 0 && snapshot.status === 'alive';
    const dt = simRunning ? Math.min(Math.max(0, dtSeconds), 0.25) * Math.min(snapshot.speed, 2) : 0;

    for (let i = 0; i < this.feedbackPool.length; i += 1) {
      const slot = this.feedbackPool[i]!;
      if (!slot.active) {
        continue;
      }
      slot.age += dt;
      if (slot.age >= slot.duration) {
        slot.active = false;
        slot.text.visible = false;
        continue;
      }
      const t = Math.min(1, slot.age / slot.duration);
      const easeOut = 1 - (1 - t) * (1 - t);
      slot.text.position.set(slot.baseX, slot.baseY - easeOut * slot.risePx);
      const scale = t < 0.14 ? 0.78 + (t / 0.14) * 0.28 : 1.06 - Math.min(0.06, (t - 0.14) * 0.2);
      slot.text.scale.set(scale);
      slot.text.alpha = t < 0.12 ? t / 0.12 : t > 0.72 ? (1 - t) / 0.28 : 1.0;
    }
  }

  private renderCar(snapshot: GameSnapshot, dtSeconds: number): void {
    const car = snapshot.car;
    const pos = tileToWorld(car.x, car.y);
    this.lastCarPos = { x: pos.x, y: pos.y, inCar: car.inCar };
    this.carContainer.position.set(pos.x, pos.y);
    this.carContainer.zIndex = (car.x + car.y) * 10 + 6.5;

    // INV-SIM-01: vehicle idle vibration & particle clocks advance strictly while running & alive
    const simRunning = snapshot.speed > 0 && snapshot.status === 'alive';
    if (simRunning) {
      this.vehicleAnimTime += Math.min(Math.max(0, dtSeconds), 0.25) * Math.min(snapshot.speed, 2);
    }

    const idleJitterZ = computeIdleVibrationZ(
      car.inCar,
      car.speed,
      snapshot.carFuel,
      simRunning,
      this.vehicleAnimTime,
    );
    this.lastCarIdleJitterZ = idleJitterZ;

    // Strictly obey core car.headlightsOn (never force headlights on for parked cars at dusk)
    const headlightsOn = Boolean(car.headlightsOn);
    renderPlayerCar3D(this.carGraphics, car, { headlightsOn, idleJitterZ });

    const hornTimer = car.hornTimer ?? 0;
    if (hornTimer > 0) {
      this.lastHornMaxTimer = Math.max(this.lastHornMaxTimer, hornTimer);
    } else {
      this.lastHornMaxTimer = 0;
    }
    drawCarHornRipple(this.carHornOverlay, hornTimer, this.lastHornMaxTimer, car.heading);

    this.vehicleEffects.update(snapshot, dtSeconds);
  }

  private isParkedCarTapped(clientX: number, clientY: number): boolean {
    if (!this.containerEl || !this.lastCarPos || this.lastCarPos.inCar) {
      return false;
    }
    const rect = this.app.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx - this.worldContainer.position.x) / this.zoom;
    const wy = (sy - this.worldContainer.position.y) / this.zoom;
    return Math.hypot(wx - this.lastCarPos.x, wy - (this.lastCarPos.y - 8)) <= 28;
  }

  private readonly handlePointerUp = (e: PointerEvent) => {
    const wasSingleTap = this.activePointers.size === 1 && !this.dragMoved && !this.isSteering;
    this.activePointers.delete(e.pointerId);

    if (wasSingleTap && !this.mapNavigationMode) {
      if (this.isParkedCarTapped(e.clientX, e.clientY) && this.callbacks.onCarTap) {
        this.callbacks.onCarTap();
      } else {
        const tappedNpc = this.findTappedNpc(e.clientX, e.clientY);
        if (tappedNpc && this.callbacks.onNpcTap) {
          this.callbacks.onNpcTap(tappedNpc.id);
        } else {
          const tile = this.clientToTile(e.clientX, e.clientY);
          if (tile) {
            this.callbacks.onTileTap(tile.tx, tile.ty);
          }
        }
      }
    }

    if (this.activePointers.size === 0) {
      this.dragStart = null;
      this.lastPanPoint = null;
      this.holdClientPos = null;
      this.holdElapsed = 0;
      this.isSteering = false;
      this.lastSteerTile = null;
      this.lastPinchDist = null;
      this.dragMoved = false;
    } else if (this.activePointers.size === 1) {
      const remaining = Array.from(this.activePointers.values())[0]!;
      this.lastPanPoint = { ...remaining };
      this.holdClientPos = { ...remaining };
      this.lastPinchDist = null;
    }
  };

  private readonly handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
  };

  private computePinchDistance(): number {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) {
      return 0;
    }
    return Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
  }

  private bindInputEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('pointercancel', this.handlePointerUp);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  private unbindInputEvents(canvas: HTMLCanvasElement): void {
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('pointermove', this.handlePointerMove);
    canvas.removeEventListener('pointerup', this.handlePointerUp);
    canvas.removeEventListener('pointercancel', this.handlePointerUp);
    canvas.removeEventListener('wheel', this.handleWheel);
  }
}
