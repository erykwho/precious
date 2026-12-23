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
  CardinalFacing,
  Chunk,
  CityId,
  EdgeKind,
  GameSnapshot,
  NpcSnapshot,
  ParkedVehicle,
  Poi,
  PoiKind,
  RoomKind,
  StreetProp,
  TileKind,
  TrafficLightAxis,
  WORLD_SIZE_TILES,
  WeatherKind,
  chunkKey,
  deriveNpcCharacterAppearance,
  edgeKey,
  getCityAtTile,
  getTrafficLightPhase,
  isInteriorFloorTile,
  isResidentialBuildingKind,
  roomKey,
  tileKey,
} from '@precious/core';
import {
  WALL_RECT_TEX_H,
  WALL_RECT_TEX_W,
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
  updateArticulatedCharacter,
} from './characterRenderer';
import {
  computeIdleVibrationZ,
  getPlayerCarLightAnchors,
  getVehicleLightAnchors,
} from './vehicleMath';
import {
  VehicleEffectsRenderer,
  computeVehicleRenderKey,
  drawCarHornRipple,
  hashDriverAppearance,
  invalidatePlayerCarRenderCache,
  renderPlayerCar3D,
  renderVehicle3D,
} from './vehicleRenderer';
import {
  type SmoothRoadNetwork,
  buildSmoothRoadNetwork,
  computeOrganicEdgeJitter,
  isTileInSmoothRoadCorridor,
} from './smoothRoadRenderer';
import {
  OUTDOOR_OPEN_SKY,
  OUTDOOR_WET_PAVED,
  computeAmbientGrade,
  computeCastShadowParams,
  computeGoldenHourGlow,
  computeOutdoorTileFlags,
  computeStormLightningFlash,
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
import {
  DEFAULT_PITCH,
  DEFAULT_PROJECTION,
  DEFAULT_YAW,
  HALF_TILE_H,
  HALF_TILE_W,
  clampPitch,
  computeTwoFingerDelta,
  computeWallAffineTransform,
  createCameraProjection,
  createTwoFingerMemory,
  isNormalFacingCamera,
  normalizeYaw,
  projectTileDelta,
  screenDeltaToTileDelta,
  screenVectorToTileDirection,
  shortestAngleDelta,
  tileDepth,
  tileToWorld,
  worldToTileFloat,
  type CameraProjection,
  type TwoFingerGestureMemory,
  type TwoFingerState,
} from './isoMath';
import {
  BUILDING_ARCHETYPE_THEME,
  type BuildingDepthAttachment,
  type BuildingGroundDetailsVisual,
  type RooftopFlagAnchor,
  bakeBuildingShadows,
  buildPitchedResidentialRoof,
  computeAttachmentZIndex,
  createBuildingGroundDetails,
  createEdgeStyleOverlay,
  decorateBuildingRoof,
  drawBuildingGroundDetails,
  drawEdgeStateOverlay,
  drawEdgeStyleOverlay,
  drawRooftopFlag,
  resolveBuildingWallMaterial,
  updateBuildingGroundDetailsZIndex,
} from './buildingExteriorRenderer';
import {
  RESIDENT_VISUAL_POOL_CAP,
  TRAFFIC_VISUAL_POOL_CAP,
  acquirePooledVisual,
  computeBuildingRoofZIndex,
  computeBuildingWorldBounds,
  computeInteriorAoDirtyKey,
  computeLightConeHeight,
  computeShadowLayerDirtyKey,
  computeTrafficLightLensYs,
  computeVisibleChunkRadius,
  computeWaterLayerDirtyKey,
  computeWeatherOverlayDirtyKey,
  hashStringList,
  nextHadMultiTouchState,
  pruneSeenFeedbackIds,
  releasePooledVisual,
  resolveChunkDepthCullingTransition,
  resolveChunkTier2Rebuild,
  shouldAllowSinglePointerSteer,
  shouldRebuildBuildingNow,
  shouldShowNpcNameLabel,
} from './rendererHelpers';
import {
  FurnitureVisual,
  createFurnitureVisual,
  drawApplianceEffect,
  updateFurnitureVisual,
} from './furnitureRenderer';
import {
  AnimatedWaterProp,
  type BridgeParapetSide,
  type RiverFlowAnchor,
  bakeChunkDecals,
  computeWaterPalette,
  createParkedVehicleVisual,
  createStreetPropVisual,
  drawAnimatedPuddleOverlay,
  drawAnimatedRiverFlowOverlay,
  drawBridgeParapetVisual,
  getBridgeParapetZIndex,
  getRadialBillboardScale,
  getStreetPropZIndex,
  isRadialBillboardStreetProp,
  isoLocal,
  renderAnimatedWaterPropOverlay,
  shadeHex,
  updateParkedVehicleVisual,
  updateStreetPropVisualInPlace,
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
  edgeKind: EdgeKind;
  building: BuildingFootprint | null;
  sprite: Sprite;
  overlay: Graphics | null;
  stateOverlay: Graphics | null;
  lastStateKey: string;
  lastTexKey: string;
  material: WallMaterialKind;
  buildingId: string | null;
  facadeTint: number;
  isExterior: boolean;
  outNx: number;
  outNy: number;
  outSign: 1 | -1;
  lastOverlayYaw: number;
  lastOverlayPitch: number;
}

interface BuildingRoofRef {
  buildingId: string;
  building: BuildingFootprint;
  cityId: CityId;
  minTx: number;
  maxTx: number;
  minTy: number;
  maxTy: number;
  anchorTx: number;
  anchorTy: number;
  builtOriginX: number;
  builtOriginY: number;
  worldBounds: WorldBounds;
  lastProjYaw: number;
  lastProjPitch: number;
  container: Container;
  attachments: BuildingDepthAttachment[];
  flags: RooftopFlagAnchor[];
  signText: Text | null;
  furnitureProjDirty: boolean;
  groundDetails: BuildingGroundDetailsVisual;
  gardenGraphics: Graphics | null;
  alpha: number;
}

interface StreetLightAnchor {
  tx: number;
  ty: number;
  x: number;
  y: number;
  headX: number;
  headY: number;
  armU: number;
  armV: number;
  headHeight: number;
  kind: 'streetlamp' | 'lantern_post';
}

interface WindowLightAnchor {
  tx: number;
  ty: number;
  side: 'north' | 'west';
  outNx: number;
  outNy: number;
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
  signTx: number;
  signTy: number;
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
  armU: number;
  armV: number;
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
  localU: number;
  localV: number;
  localZ: number;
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
  tx: number;
  ty: number;
  overlapOffsetY: number;
  age: number;
  duration: number;
  risePx: number;
}

const MAX_FLOATING_FEEDBACK = 16;

interface BuiltChunk {
  chunk: Chunk;
  groundBounds: WorldBounds;
  worldBounds: WorldBounds;
  wasInView: boolean;
  tier2Dirty: boolean;
  buildingProjDirty: boolean;
  lastProjectedYaw: number;
  lastProjectedPitch: number;
  lastGeomBinKey: string;
  lastTier2Yaw: number;
  lastTier2Pitch: number;
  outdoorGroundContainer: Container;
  interiorGroundContainer: Container;
  buildingShadows: Graphics;
  decalGraphics: Graphics;
  rugItems: Array<Container | Sprite | Graphics>;
  depthItems: Array<Container | Sprite | Graphics | Text>;
  roofs: BuildingRoofRef[];
  roofByBuildingId: Map<string, BuildingRoofRef>;
  interiorFloors: Map<
    string,
    { tx: number; ty: number; sprite: Sprite; buildingId: string | null; roomKind: RoomKind }
  >;
  edges: DynamicEdgeRef[];
  furniture: FurnitureVisual[];
  streetPropEntries: Array<{
    prop: StreetProp;
    visual: Container | Sprite | Graphics;
    depthItemIndex: number;
  }>;
  streetPropVisuals: Map<string, { root: Container | Sprite | Graphics; interactive: boolean }>;
  parkedVehicles: Array<{ vehicle: ParkedVehicle; graphics: Graphics }>;
  streetLights: StreetLightAnchor[];
  trafficLights: TrafficLightAnchor[];
  kioskLights: KioskLightAnchor[];
  windSwayProps: WindSwayProp[];
  windowLights: WindowLightAnchor[];
  signLights: SignLightAnchor[];
  waterProps: AnimatedWaterProp[];
  puddles: PuddleAnchor[];
  rainPuddles: DynamicRainPuddle[];
  riverAnchors: RiverFlowAnchor[];
  bridgeParapets: Array<{ graphics: Graphics; tx: number; ty: number; side: BridgeParapetSide }>;
  outdoorTileMask: Uint8Array;
  buildingShadowCasters: BuildingShadowCaster[];
  propShadowCasters: PropShadowCaster[];
  parkedVehicleCasters: ParkedVehicleShadowCaster[];
  interiorAoEdges: InteriorAoEdge[];
  hasBuilding(buildingId: string): boolean;
}

interface TrafficCarVisual {
  container: Container;
  graphics: Graphics;
  lastRenderKey: string;
}

function facingToLightArm(facing: CardinalFacing): [number, number] {
  switch (facing) {
    case 'N':
      return [0, -0.34];
    case 'S':
      return [0, 0.34];
    case 'W':
      return [-0.34, 0];
    case 'E':
      return [0.34, 0];
  }
}

function drawBuildingGarden(
  gardenG: Graphics,
  b: BuildingFootprint,
  proj: CameraProjection,
): void {
  gardenG.clear();
  if (!b.style || b.style.gardenStyle === 'lawn') {
    return;
  }
  const ryScale = proj.sinPitch / 0.5;
  const zs = proj.zScale;
  const doorPos = tileToWorld(b.doorTile.tx, b.doorTile.ty, 0, proj);
  const leftYard = tileToWorld(b.minTx, b.maxTy + 1, 0, proj);
  const rightYard = tileToWorld(b.maxTx, b.maxTy + 1, 0, proj);

  if (b.style.gardenStyle === 'flowerbed') {
    for (const [tx, ty, du, dv, c] of [
      [b.minTx, b.maxTy + 1, -0.15, -0.05, 0xf43f5e],
      [b.minTx, b.maxTy + 1, 0.08, 0.08, 0xfbbf24],
      [b.maxTx, b.maxTy + 1, -0.1, -0.04, 0xa855f7],
      [b.maxTx, b.maxTy + 1, 0.12, 0.1, 0xfb7185],
    ] as const) {
      const p = tileToWorld(tx + du, ty + dv, 0, proj);
      gardenG.ellipse(p.x, p.y, 4, 2.2 * ryScale).fill(0x166534);
      gardenG.circle(p.x, p.y - 1 * zs, 2.2).fill(c);
    }
  } else if (b.style.gardenStyle === 'hedges') {
    gardenG.ellipse(leftYard.x, leftYard.y, 12, 5.5 * ryScale).fill(0x15803d);
    gardenG.ellipse(leftYard.x, leftYard.y - 3 * zs, 10, 4.5 * ryScale).fill(0x22c55e);
    gardenG.ellipse(rightYard.x, rightYard.y, 12, 5.5 * ryScale).fill(0x15803d);
    gardenG.ellipse(rightYard.x, rightYard.y - 3 * zs, 10, 4.5 * ryScale).fill(0x22c55e);
  } else if (b.style.gardenStyle === 'stone_path') {
    gardenG.ellipse(doorPos.x, doorPos.y, 9, 4.5 * ryScale).fill({ color: 0xcbd5e1, alpha: 0.78 });
    const step2 = tileToWorld(b.doorTile.tx - 0.12, b.doorTile.ty + 0.25, 0, proj);
    gardenG.ellipse(step2.x, step2.y, 6, 3 * ryScale).fill({ color: 0x94a3b8, alpha: 0.7 });
  } else if (b.style.gardenStyle === 'trees') {
    gardenG.ellipse(leftYard.x, leftYard.y + 1 * ryScale, 9, 4 * ryScale).fill({ color: 0x020617, alpha: 0.25 });
    if (zs > 0.08) {
      gardenG.rect(leftYard.x - 2, leftYard.y - 12 * zs, 4, 12 * zs).fill(0x78350f);
    }
    gardenG.circle(leftYard.x, leftYard.y - 17 * zs, 10).fill(0x166534);
    gardenG.circle(leftYard.x - 3, leftYard.y - 20 * zs, 7).fill(0x22c55e);
  }

  gardenG.zIndex = tileDepth((b.minTx + b.maxTx) * 0.5, b.maxTy + 1, proj, 4.2);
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
): { building: BuildingFootprint | null; isExterior: boolean; outNx: number; outNy: number } {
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
          return { building: b, isExterior: true, outNx: 0, outNy: 1 };
        }
        if (!inNorth && inSouth) {
          return { building: b, isExterior: true, outNx: 0, outNy: -1 };
        }
        return { building: b, isExterior: false, outNx: 0, outNy: 0 };
      }
      // Fallback to bbox for buildings without room data
      if (ty === b.maxTy + 1) {
        return { building: b, isExterior: true, outNx: 0, outNy: 1 };
      }
      if (ty === b.minTy) {
        return { building: b, isExterior: true, outNx: 0, outNy: -1 };
      }
      return { building: b, isExterior: false, outNx: 0, outNy: 0 };
    }

    const inWest = rooms[tileKey(tx - 1, ty)] !== undefined;
    const inEast = rooms[tileKey(tx, ty)] !== undefined;
    if (inWest || inEast) {
      if (inWest && !inEast) {
        return { building: b, isExterior: true, outNx: 1, outNy: 0 };
      }
      if (!inWest && inEast) {
        return { building: b, isExterior: true, outNx: -1, outNy: 0 };
      }
      return { building: b, isExterior: false, outNx: 0, outNy: 0 };
    }
    if (tx === b.maxTx + 1) {
      return { building: b, isExterior: true, outNx: 1, outNy: 0 };
    }
    if (tx === b.minTx) {
      return { building: b, isExterior: true, outNx: -1, outNy: 0 };
    }
    return { building: b, isExterior: false, outNx: 0, outNy: 0 };
  }
  return { building: null, isExterior: false, outNx: 0, outNy: 0 };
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
  onCameraChange?: (yaw: number, pitch: number) => void;
}

export class IsometricRenderer {
  private readonly app = new Application();
  private readonly worldContainer = new Container();
  private readonly groundPlaneOuter = new Container();
  private readonly groundPlaneRotate = new Container();
  private readonly groundPlaneInner = new Container();
  private readonly groundLayer = new Container();
  private readonly smoothRoadLayer = new Container();
  private readonly buildingAoLayer = new Container();
  private readonly decalLayer = new Container();
  private readonly waterDecalLayer = new Graphics();
  private readonly wetReflectionPool = new LightSpritePool(96, false);
  private readonly shadowLayer = new Graphics();
  private readonly interiorAoLayer = new Graphics();
  private readonly rugLayer = new Container();
  private readonly pathLayer = new Graphics();
  private readonly highlightLayer = new Graphics();
  private readonly depthLayer = new Container();
  private readonly ambientGradeSprite = new Sprite(Texture.WHITE);
  private readonly lightPool = new LightSpritePool(160, true);
  private readonly vignetteSprite = new Sprite(Texture.WHITE);
  private readonly atmosphere = new AtmosphereSystem();
  private readonly goldenGlowSprite = new Sprite(Texture.WHITE);
  private readonly ambientParticlesLayer = new Graphics();
  private readonly ambientParticleSeeds: ReadonlyArray<{
    u0: number;
    v0: number;
    speedX: number;
    speedY: number;
    phase: number;
    size: number;
    tint: number;
  }> = Array.from({ length: 28 }, (_, i) => {
    const h = (salt: number) => hash01(i, salt, 0x4c454146);
    const tints = [0xfef08a, 0x86efac, 0xfdba74, 0xfde68a];
    return {
      u0: h(1),
      v0: h(2),
      speedX: 0.022 + h(3) * 0.028,
      speedY: 0.014 + h(4) * 0.02,
      phase: h(5) * Math.PI * 2,
      size: 1.5 + h(6) * 1.4,
      tint: tints[i % tints.length]!,
    };
  });
  private readonly weatherLayer = new Graphics();
  private readonly vehicleEffects = new VehicleEffectsRenderer();
  private readonly rainDrops: RainDropSeed[] = [];
  private weatherTime = 0;
  private waterTime = 0;
  private vehicleAnimTime = 0;
  private simEffectTime = 0;
  private lastWindTime = -1;
  private lastHornMaxTimer = 0;
  private lastCarIdleJitterZ = 0;
  private builtChunksVersion = 0;
  private lastShadowLayerKey = '';
  private lastInteriorAoKey = '';
  private lastWaterLayerKey = '';
  private lastWeatherLayerKey = '';
  private hornOverlayHasContent = false;
  private smoothRoadNetwork: SmoothRoadNetwork | null = null;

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
  private readonly activeTrafficIdsSet = new Set<string>();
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
  private readonly residentVisualPool: ResidentNpcVisual[] = [];
  private readonly trafficCarVisuals = new Map<string, TrafficCarVisual>();
  private readonly trafficCarVisualPool: TrafficCarVisual[] = [];
  private lastNpcs: NpcSnapshot[] = [];
  private lastCarPos: { x: number; y: number; inCar: boolean } | null = null;

  private readonly builtChunks = new Map<string, BuiltChunk>();
  private readonly builtChunkList: BuiltChunk[] = [];
  private readonly callbacks: IsometricRendererCallbacks;

  private atlas: SpriteAtlas | null = null;
  private containerEl: HTMLElement | null = null;
  private initialized = false;
  private destroyed = false;

  // Tile-space camera pivot & smooth free-angle (yaw, pitch) state
  private camTx = 6;
  private camTy = 9;
  private camInitialized = false;
  private yaw = DEFAULT_YAW;
  private targetYaw = DEFAULT_YAW;
  private pitch = DEFAULT_PITCH;
  private targetPitch = DEFAULT_PITCH;
  private projection: CameraProjection = DEFAULT_PROJECTION;
  private lastNotifiedYaw = DEFAULT_YAW;
  private lastNotifiedPitch = DEFAULT_PITCH;
  private zoom = 1.25;
  private followPlayer = true;
  private mapNavigationMode = false;
  private animTime = 0;
  private lastSeed = '';

  // Pointer & touch gesture tracking
  private activePointers = new Map<number, { x: number; y: number }>();
  private hadMultiTouch = false;
  private dragStart: { x: number; y: number } | null = null;
  private dragMoved = false;
  private lastPanPoint: { x: number; y: number } | null = null;
  private lastTwoFinger: TwoFingerState | null = null;
  private twoFingerMemory: TwoFingerGestureMemory = createTwoFingerMemory();
  private isOrbitDragging = false;
  private orbitPointerId: number | null = null;
  private lastOrbitPoint: { x: number; y: number } | null = null;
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
      backgroundColor: 0x264424,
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

    // 3-level O(1) GPU ground-plane affine hierarchy:
    // groundPlaneOuter (scale.y = sinPitch) -> groundPlaneRotate (rotation = deltaYaw) -> groundPlaneInner (scale.y = 2)
    this.groundPlaneInner.scale.set(1, 2);
    this.groundPlaneRotate.rotation = this.projection.deltaYaw;
    this.groundPlaneOuter.scale.set(1, this.projection.sinPitch);
    this.groundPlaneRotate.addChild(this.groundPlaneInner);
    this.groundPlaneOuter.addChild(this.groundPlaneRotate);

    this.atmosphere.init(this.atlas.materials.lighting);

    // Continuous world terrain backdrop beneath all chunks & roads so zoomed-out or low-pitch
    // horizon views never expose black void beneath distant roads or beyond loaded chunk rings.
    const worldBackdrop = new Graphics();
    const pad = 220;
    const oNW = tileToWorld(-pad, -pad, 0, DEFAULT_PROJECTION);
    const oNE = tileToWorld(WORLD_SIZE_TILES + pad, -pad, 0, DEFAULT_PROJECTION);
    const oSE = tileToWorld(WORLD_SIZE_TILES + pad, WORLD_SIZE_TILES + pad, 0, DEFAULT_PROJECTION);
    const oSW = tileToWorld(-pad, WORLD_SIZE_TILES + pad, 0, DEFAULT_PROJECTION);
    worldBackdrop
      .poly([oNW.x, oNW.y, oNE.x, oNE.y, oSE.x, oSE.y, oSW.x, oSW.y])
      .fill({ color: 0x2d502a, alpha: 1 });

    const wNW = tileToWorld(0, 0, 0, DEFAULT_PROJECTION);
    const wNE = tileToWorld(WORLD_SIZE_TILES, 0, 0, DEFAULT_PROJECTION);
    const wSE = tileToWorld(WORLD_SIZE_TILES, WORLD_SIZE_TILES, 0, DEFAULT_PROJECTION);
    const wSW = tileToWorld(0, WORLD_SIZE_TILES, 0, DEFAULT_PROJECTION);
    worldBackdrop
      .poly([wNW.x, wNW.y, wNE.x, wNE.y, wSE.x, wSE.y, wSW.x, wSW.y])
      .fill({ color: 0x3b6734, alpha: 1 });
    this.groundPlaneInner.addChild(worldBackdrop);

    this.groundPlaneInner.addChild(this.groundLayer);
    this.smoothRoadLayer.removeChildren();
    this.smoothRoadNetwork = buildSmoothRoadNetwork();
    this.smoothRoadLayer.addChild(this.smoothRoadNetwork.container);
    this.groundPlaneInner.addChild(this.smoothRoadLayer);
    this.groundPlaneInner.addChild(this.buildingAoLayer);
    this.groundPlaneInner.addChild(this.decalLayer);
    this.groundPlaneInner.addChild(this.waterDecalLayer);
    this.groundPlaneInner.addChild(this.shadowLayer);
    this.groundPlaneInner.addChild(this.interiorAoLayer);
    this.groundPlaneInner.addChild(this.rugLayer);
    this.groundPlaneInner.addChild(this.pathLayer);
    this.groundPlaneInner.addChild(this.highlightLayer);
    this.groundPlaneInner.addChild(this.atmosphere.cloudShadowLayer);

    this.worldContainer.addChild(this.groundPlaneOuter);
    this.worldContainer.addChild(this.wetReflectionPool.container);
    this.worldContainer.addChild(this.vehicleEffects.graphics);
    this.worldContainer.addChild(this.depthLayer);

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
        tx: 0,
        ty: 0,
        overlapOffsetY: 0,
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

    this.goldenGlowSprite.texture = this.atlas.getLight('light_radial_soft');
    this.goldenGlowSprite.blendMode = 'add';
    this.goldenGlowSprite.anchor.set(0.5, 0.5);
    this.goldenGlowSprite.visible = false;

    this.app.stage.addChild(this.worldContainer);
    this.app.stage.addChild(this.ambientGradeSprite);
    this.app.stage.addChild(this.lightPool.container);
    this.app.stage.addChild(this.goldenGlowSprite);
    this.app.stage.addChild(this.vignetteSprite);
    this.app.stage.addChild(this.atmosphere.mistLayer);
    this.app.stage.addChild(this.ambientParticlesLayer);
    this.app.stage.addChild(this.weatherLayer);

    this.bindInputEvents(this.app.canvas);
    this.initialized = true;
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.initialized) {
      this.clearAllChunks();
      this.residentVisuals.clear();
      this.residentVisualPool.length = 0;
      this.trafficCarVisuals.clear();
      this.trafficCarVisualPool.length = 0;
      this.smoothRoadNetwork = null;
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
    this.builtChunkList.length = 0;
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

  public getCameraAngles(): { yaw: number; pitch: number } {
    return { yaw: this.yaw, pitch: this.pitch };
  }

  public getCameraTileCenter(): { tx: number; ty: number } {
    return { tx: this.camTx, ty: this.camTy };
  }

  public getRequiredChunkRadius(): number {
    const screenW = this.app.screen?.width ?? 800;
    const screenH = this.app.screen?.height ?? 600;
    return computeVisibleChunkRadius(this.zoom, this.pitch, screenW, screenH, CHUNK_SIZE);
  }

  public setCameraAngles(yaw: number, pitch: number, immediate = false): void {
    this.targetYaw = normalizeYaw(yaw);
    this.targetPitch = clampPitch(pitch);
    if (immediate) {
      this.yaw = this.targetYaw;
      this.pitch = this.targetPitch;
      this.syncProjection();
      this.notifyCameraChangeIfNeeded(true);
    }
  }

  public rotateCameraBy(deltaYaw: number, deltaPitch: number, immediate = false): void {
    const nextYaw = normalizeYaw(
      (immediate ? this.yaw : this.targetYaw) + (Number.isFinite(deltaYaw) ? deltaYaw : 0),
    );
    const nextPitch = clampPitch(
      (immediate ? this.pitch : this.targetPitch) + (Number.isFinite(deltaPitch) ? deltaPitch : 0),
    );
    this.setCameraAngles(nextYaw, nextPitch, immediate);
  }

  public resetCameraView(): void {
    this.setCameraAngles(DEFAULT_YAW, DEFAULT_PITCH, false);
  }

  public screenVectorToWorld(sx: number, sy: number): { dx: number; dy: number } {
    return screenVectorToTileDirection(sx, sy, this.projection);
  }

  private syncProjection(): void {
    if (
      Math.abs(shortestAngleDelta(this.yaw, DEFAULT_YAW)) < 1e-6 &&
      Math.abs(this.pitch - DEFAULT_PITCH) < 1e-6
    ) {
      this.yaw = DEFAULT_YAW;
      this.pitch = DEFAULT_PITCH;
      this.projection = DEFAULT_PROJECTION;
    } else {
      this.projection = createCameraProjection(this.yaw, this.pitch);
    }
  }

  private notifyCameraChangeIfNeeded(force = false): void {
    if (!this.callbacks.onCameraChange) {
      return;
    }
    const yawDiff = Math.abs(shortestAngleDelta(this.lastNotifiedYaw, this.yaw));
    const pitchDiff = Math.abs(this.lastNotifiedPitch - this.pitch);
    if (force || yawDiff > 0.005 || pitchDiff > 0.005) {
      this.lastNotifiedYaw = this.yaw;
      this.lastNotifiedPitch = this.pitch;
      this.callbacks.onCameraChange(this.yaw, this.pitch);
    }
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
      for (const pooled of this.residentVisualPool) {
        this.depthLayer.removeChild(pooled.container);
        pooled.container.destroy({ children: true });
      }
      this.residentVisualPool.length = 0;
      for (const tv of this.trafficCarVisuals.values()) {
        this.depthLayer.removeChild(tv.container);
        tv.container.destroy({ children: true });
      }
      this.trafficCarVisuals.clear();
      for (const pooled of this.trafficCarVisualPool) {
        this.depthLayer.removeChild(pooled.container);
        pooled.container.destroy({ children: true });
      }
      this.trafficCarVisualPool.length = 0;
      this.lastNpcs = [];
      this.playerCharState.lastPoseKey = '';
      this.hostileNpcCharState.lastPoseKey = '';
      invalidatePlayerCarRenderCache(this.carGraphics);
      this.lastShadowLayerKey = '';
      this.lastInteriorAoKey = '';
      this.lastWaterLayerKey = '';
      this.lastWeatherLayerKey = '';
      this.lastWindTime = -1;
      this.carHornOverlay.clear();
      this.hornOverlayHasContent = false;
      this.vehicleAnimTime = 0;
      this.simEffectTime = 0;
      this.lastHornMaxTimer = 0;
      this.lastCarIdleJitterZ = 0;
      this.resetFloatingFeedback();
      this.vehicleEffects.reset();
      this.lastSeed = snapshot.seed;
      this.followPlayer = true;
      this.camInitialized = false;
    }

    const hour = snapshot.clock.hour + snapshot.clock.minute / 60;
    const weatherKind: WeatherKind = snapshot.weather?.kind ?? 'clear';
    const weatherIntensity = snapshot.weather?.intensity ?? 0;
    const ambientGrade = computeAmbientGrade(hour, weatherKind, weatherIntensity);
    const shadowParams = computeCastShadowParams(hour, weatherKind, weatherIntensity);

    this.syncChunks(visibleChunks);
    this.updateCamera(snapshot, dtSeconds);
    this.smoothRoadNetwork?.cullToBounds(this.getGroundViewBounds(240));
    this.reprojectChunksIfNeeded(snapshot.visibility.currentBuildingId);
    this.updateHouseVisibilityAndCutaway(snapshot, dtSeconds, ambientGrade);
    this.renderWeather(snapshot, dtSeconds);
    this.renderAnimatedWater(snapshot, dtSeconds, ambientGrade);
    this.updateLivingStreetscape(snapshot);
    this.renderPath(snapshot);
    this.renderProximityHighlight(snapshot);
    this.renderActors(snapshot, dtSeconds, shadowParams.active);
    this.updateFloatingFeedback(snapshot, dtSeconds);

    const shadowViewBounds = this.getGroundViewBounds(280);
    let npcsHash = 2166136261;
    const snapNpcs = snapshot.npcs ?? [];
    for (let i = 0; i < snapNpcs.length; i += 1) {
      const n = snapNpcs[i]!;
      if (n.activity === 'at_home') continue;
      npcsHash ^= Math.round(n.x * 25);
      npcsHash = Math.imul(npcsHash, 16777619);
      npcsHash ^= Math.round(n.y * 25);
      npcsHash = Math.imul(npcsHash, 16777619);
    }
    let trafficCarsHash = 2166136261;
    const snapTraffic = snapshot.trafficVehicles ?? [];
    for (let i = 0; i < snapTraffic.length; i += 1) {
      const tv = snapTraffic[i]!;
      trafficCarsHash ^= Math.round(tv.x * 25);
      trafficCarsHash = Math.imul(trafficCarsHash, 16777619);
      trafficCarsHash ^= Math.round(tv.y * 25);
      trafficCarsHash = Math.imul(trafficCarsHash, 16777619);
      trafficCarsHash ^= Math.round(tv.heading * 30);
      trafficCarsHash = Math.imul(trafficCarsHash, 16777619);
    }
    const evNpc = snapshot.activeEvent?.npc;
    const shadowKey = computeShadowLayerDirtyKey({
      active: shadowParams.active,
      dxPerUnit: shadowParams.dxPerUnit,
      dyPerUnit: shadowParams.dyPerUnit,
      alpha: shadowParams.alpha,
      color: shadowParams.color,
      activeBuildingId: snapshot.visibility.currentBuildingId,
      chunksVersion: this.builtChunksVersion,
      viewMinX: shadowViewBounds.minX,
      viewMaxX: shadowViewBounds.maxX,
      viewMinY: shadowViewBounds.minY,
      viewMaxY: shadowViewBounds.maxY,
      playerX: snapshot.player.x,
      playerY: snapshot.player.y,
      playerInCar: snapshot.car.inCar,
      carX: snapshot.car.x,
      carY: snapshot.car.y,
      carHeading: snapshot.car.heading,
      npcsHash: npcsHash >>> 0,
      trafficCarsHash: trafficCarsHash >>> 0,
      eventNpcKey: evNpc ? `${evNpc.tx},${evNpc.ty}` : '',
    });
    if (shadowKey !== this.lastShadowLayerKey) {
      this.lastShadowLayerKey = shadowKey;
      if (shadowKey === 'inactive') {
        this.shadowLayer.clear();
      } else {
        renderDynamicShadows(
          this.shadowLayer,
          shadowParams,
          snapshot,
          this.builtChunkList,
          shadowViewBounds,
        );
      }
    }

    const activeBuildingId = snapshot.visibility.currentBuildingId;
    const interiorAoKey = computeInteriorAoDirtyKey({
      activeBuildingId,
      chunksVersion: this.builtChunksVersion,
      playerX: snapshot.player.x,
      playerY: snapshot.player.y,
      playerTileX: snapshot.player.tileX,
      playerTileY: snapshot.player.tileY,
      camYaw: this.projection.yaw,
      camPitch: this.projection.pitch,
      visibleHash: activeBuildingId !== null ? hashStringList(snapshot.visibility.visibleTiles) : 0,
      exploredCount: snapshot.visibility.exploredTiles.length,
      litRoomsHash: activeBuildingId !== null ? hashStringList(snapshot.litRooms) : 0,
      openDoorsHash: activeBuildingId !== null ? hashStringList(snapshot.openDoors) : 0,
    });
    if (interiorAoKey !== this.lastInteriorAoKey) {
      this.lastInteriorAoKey = interiorAoKey;
      if (interiorAoKey === 'none') {
        this.interiorAoLayer.clear();
      } else {
        renderInteriorWallAo(
          this.interiorAoLayer,
          snapshot,
          this.builtChunkList,
          this.visibleTilesSet,
          this.exploredTilesSet,
          this.litRoomsSet,
          this.projection,
        );
      }
    }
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
      this.getGroundViewBounds(240),
      this.app.screen.width,
      this.app.screen.height,
    );

    const isIndoors = snapshot.visibility.currentBuildingId !== null;
    const screenW = this.app.screen.width;
    const screenH = this.app.screen.height;
    const goldenGlow = computeGoldenHourGlow(hour, weatherKind, isIndoors);
    if (!goldenGlow.active) {
      this.goldenGlowSprite.visible = false;
    } else {
      this.goldenGlowSprite.visible = true;
      this.goldenGlowSprite.position.set(
        goldenGlow.isDawn ? screenW * 0.92 : screenW * 0.08,
        screenH * 0.22,
      );
      this.goldenGlowSprite.width = Math.max(screenW * 1.15, 760);
      this.goldenGlowSprite.height = Math.max(screenH * 1.05, 540);
      this.goldenGlowSprite.tint = goldenGlow.color;
      this.goldenGlowSprite.alpha = goldenGlow.alpha;
    }

    // Living outdoor breeze leaves / golden-hour motes (strictly frozen when speed === 0)
    const apg = this.ambientParticlesLayer;
    apg.clear();
    if (!isIndoors && (weatherKind === 'clear' || weatherKind === 'overcast') && hour >= 5.5 && hour <= 19.5) {
      const t = this.simEffectTime;
      const isGolden = goldenGlow.active;
      for (let i = 0; i < this.ambientParticleSeeds.length; i += 1) {
        const s = this.ambientParticleSeeds[i]!;
        const px = (((s.u0 + t * s.speedX) % 1) + 1) % 1 * screenW;
        const py = (((s.v0 + t * s.speedY + Math.sin(t * 1.15 + s.phase) * 0.018) % 1) + 1) % 1 * screenH;
        const swayRot = Math.sin(t * 2.1 + s.phase) * 0.9;
        const alpha = isGolden ? 0.36 : 0.24;
        apg
          .ellipse(px, py, s.size * (isGolden ? 1.0 : 1.55), s.size * (isGolden ? 1.0 : 0.72))
          .fill({ color: isGolden ? 0xfef08a : s.tint, alpha });
        if (!isGolden && (i & 3) === 0) {
          apg
            .moveTo(px - swayRot * 1.4, py)
            .lineTo(px + swayRot * 1.4, py - 0.6)
            .stroke({ color: 0x166534, width: 0.45, alpha: 0.25 });
        }
      }
    }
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
    const camWorld = tileToWorld(this.camTx, this.camTy, 0, this.projection);
    const halfW = this.app.screen.width / (2 * this.zoom);
    const halfH = this.app.screen.height / (2 * this.zoom);
    const roofPadY = 120 * this.projection.zScale;
    return {
      minX: camWorld.x - halfW - pad,
      maxX: camWorld.x + halfW + pad,
      minY: camWorld.y - halfH - pad - roofPadY,
      maxY: camWorld.y + halfH + pad + roofPadY,
    };
  }

  /**
   * Computes the visible bounding box in default-isometric groundPlaneInner coordinates
   * by back-projecting the 4 viewport corners through the active camera projection.
   */
  private getGroundViewBounds(pad = 240): WorldBounds {
    const view = this.getViewBounds(pad);
    const c0 = worldToTileFloat(view.minX, view.minY, this.projection);
    const c1 = worldToTileFloat(view.maxX, view.minY, this.projection);
    const c2 = worldToTileFloat(view.maxX, view.maxY, this.projection);
    const c3 = worldToTileFloat(view.minX, view.maxY, this.projection);
    const g0 = tileToWorld(c0.x, c0.y, 0, DEFAULT_PROJECTION);
    const g1 = tileToWorld(c1.x, c1.y, 0, DEFAULT_PROJECTION);
    const g2 = tileToWorld(c2.x, c2.y, 0, DEFAULT_PROJECTION);
    const g3 = tileToWorld(c3.x, c3.y, 0, DEFAULT_PROJECTION);
    return {
      minX: Math.min(g0.x, g1.x, g2.x, g3.x) - 64,
      maxX: Math.max(g0.x, g1.x, g2.x, g3.x) + 64,
      minY: Math.min(g0.y, g1.y, g2.y, g3.y) - 64,
      maxY: Math.max(g0.y, g1.y, g2.y, g3.y) + 64,
    };
  }

  private static intersectsView(b: WorldBounds, v: WorldBounds): boolean {
    return b.maxX >= v.minX && b.minX <= v.maxX && b.maxY >= v.minY && b.minY <= v.maxY;
  }

  private rebuildBuiltChunkList(): void {
    this.builtChunkList.length = 0;
    for (const built of this.builtChunks.values()) {
      this.builtChunkList.push(built);
    }
    this.builtChunksVersion += 1;
  }

  private clearAllChunks(): void {
    for (const built of this.builtChunks.values()) {
      this.destroyBuiltChunk(built);
    }
    this.builtChunks.clear();
    this.builtChunkList.length = 0;
    this.builtChunksVersion += 1;
    this.lastShadowLayerKey = '';
    this.lastInteriorAoKey = '';
    this.lastWaterLayerKey = '';
  }

  private destroyBuiltChunk(built: BuiltChunk): void {
    // CRITICAL: release cached GPU RenderTexture back to TexturePool before destroying children
    // Never pass texture: true because child floor Sprites share textures from SpriteAtlas.
    this.groundLayer.removeChild(built.outdoorGroundContainer);
    built.outdoorGroundContainer.destroy({ children: true });
    this.groundLayer.removeChild(built.interiorGroundContainer);
    built.interiorGroundContainer.destroy({ children: true });

    this.buildingAoLayer.removeChild(built.buildingShadows);
    built.buildingShadows.destroy();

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
      this.depthLayer.removeChild(roof.container);
      roof.container.destroy({ children: true });
      for (const att of roof.attachments) {
        this.depthLayer.removeChild(att.container);
        att.container.destroy({ children: true });
      }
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

    let chunksChanged = false;
    for (let i = 0; i < visibleChunks.length; i += 1) {
      const chunk = visibleChunks[i]!;
      const key = chunkKey(chunk.cx, chunk.cy);
      if (!this.builtChunks.has(key)) {
        const built = this.buildChunk(chunk, chunkMap);
        this.builtChunks.set(key, built);
        chunksChanged = true;
      }
    }

    for (const [key, built] of this.builtChunks.entries()) {
      if (!activeKeys.has(key)) {
        this.destroyBuiltChunk(built);
        this.builtChunks.delete(key);
        chunksChanged = true;
      }
    }

    if (chunksChanged) {
      this.rebuildBuiltChunkList();
    }
  }

  private buildChunk(chunk: Chunk, visibleChunkMap: Map<string, Chunk>): BuiltChunk {
    const atlas = this.atlas!;
    const outdoorGroundContainer = new Container();
    const interiorGroundContainer = new Container();
    const depthItems: Array<Container | Sprite | Graphics | Text> = [];
    const interiorFloors = new Map<
      string,
      { tx: number; ty: number; sprite: Sprite; buildingId: string | null; roomKind: RoomKind }
    >();
    const edges: DynamicEdgeRef[] = [];
    const rugItems: Array<Container | Sprite | Graphics> = [];
    const furniture: FurnitureVisual[] = [];
    const roofs: BuildingRoofRef[] = [];
    const roofByBuildingId = new Map<string, BuildingRoofRef>();
    const trafficLights: TrafficLightAnchor[] = [];
    const kioskLights: KioskLightAnchor[] = [];
    const windSwayProps: WindSwayProp[] = [];

    const poiMap = new Map<string, Poi>();
    for (const poi of chunk.pois) {
      poiMap.set(tileKey(poi.tx, poi.ty), poi);
    }

    const originTx = chunk.cx * CHUNK_SIZE;
    const originTy = chunk.cy * CHUNK_SIZE;

    // Precompute default-isometric ground-plane bounds for groundPlaneInner culling
    const cNW = tileToWorld(originTx, originTy, 0, DEFAULT_PROJECTION);
    const cNE = tileToWorld(originTx + CHUNK_SIZE - 1, originTy, 0, DEFAULT_PROJECTION);
    const cSE = tileToWorld(
      originTx + CHUNK_SIZE - 1,
      originTy + CHUNK_SIZE - 1,
      0,
      DEFAULT_PROJECTION,
    );
    const cSW = tileToWorld(originTx, originTy + CHUNK_SIZE - 1, 0, DEFAULT_PROJECTION);
    const groundBounds: WorldBounds = {
      minX: Math.min(cNW.x, cNE.x, cSE.x, cSW.x) - 64,
      maxX: Math.max(cNW.x, cNE.x, cSE.x, cSW.x) + 64,
      minY: Math.min(cNW.y, cNE.y, cSE.y, cSW.y) - 96,
      maxY: Math.max(cNW.y, cNE.y, cSE.y, cSW.y) + 64,
    };
    // Compute worldBounds under active projection so chunks streamed while rotated are never falsely culled
    const wNW = tileToWorld(originTx, originTy, 0, this.projection);
    const wNE = tileToWorld(originTx + CHUNK_SIZE - 1, originTy, 0, this.projection);
    const wSE = tileToWorld(originTx + CHUNK_SIZE - 1, originTy + CHUNK_SIZE - 1, 0, this.projection);
    const wSW = tileToWorld(originTx, originTy + CHUNK_SIZE - 1, 0, this.projection);
    const topPad = 96 * this.projection.zScale + 64;
    const worldBounds: WorldBounds = {
      minX: Math.min(wNW.x, wNE.x, wSE.x, wSW.x) - 64,
      maxX: Math.max(wNW.x, wNE.x, wSE.x, wSW.x) + 64,
      minY: Math.min(wNW.y, wNE.y, wSE.y, wSW.y) - topPad,
      maxY: Math.max(wNW.y, wNE.y, wSE.y, wSW.y) + 64,
    };

    // 1. Floor sprites split into baked outdoorGroundContainer + dynamic FoW interiorGroundContainer
    for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
      for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
        const tx = originTx + lx;
        const ty = originTy + ly;
        const kind = chunk.tiles[ly * CHUNK_SIZE + lx] ?? 'grass';
        const pos = tileToWorld(tx, ty, 0, DEFAULT_PROJECTION);
        const tKey = tileKey(tx, ty);

        const roomKind = chunk.rooms[tKey];
        let visualKind = kind;
        if (roomKind === undefined) {
          if (kind === 'sidewalk') {
            // Render all outdoor sidewalks smoothly via vector road ribbons (corridor) or organic rounded patches (forecourts/walkways)
            visualKind = 'grass';
          } else if (kind === 'road' && isTileInSmoothRoadCorridor(tx, ty)) {
            visualKind = 'grass';
          }
        }

        const floorSprite = new Sprite(atlas.getFloor(visualKind, tx, ty));
        floorSprite.anchor.set(0.5, 0.5);
        const isSeamlessOutdoor =
          visualKind === 'grass' ||
          visualKind === 'park' ||
          visualKind === 'road' ||
          visualKind === 'water' ||
          visualKind === 'forest';
        floorSprite.width = isSeamlessOutdoor ? 65.5 : 64;
        floorSprite.height = isSeamlessOutdoor ? 33 : 32;
        floorSprite.position.set(pos.x, pos.y);
        if (roomKind !== undefined) {
          interiorGroundContainer.addChild(floorSprite);
          const ownerBuilding = findBuildingForTile(chunk.buildings, tx, ty);
          interiorFloors.set(tKey, {
            tx,
            ty,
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
          itemContainer.zIndex = tileDepth(tx, ty, this.projection, 5);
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
    const getRawNeighborTile = (ntx: number, nty: number): TileKind | null => {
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

    const getNeighborTile = (ntx: number, nty: number): TileKind | null => {
      const rawKind = getRawNeighborTile(ntx, nty);
      if (rawKind === 'sidewalk') {
        return 'grass';
      }
      if (rawKind === 'road' && isTileInSmoothRoadCorridor(ntx, nty)) {
        return 'grass';
      }
      return rawKind;
    };

    const edgeBlendGraphics = new Graphics();
    drawGroundEdgeTransitions(edgeBlendGraphics, chunk, getNeighborTile);
    outdoorGroundContainer.addChild(edgeBlendGraphics);

    // Organic rounded concrete/stone patches for off-corridor walkways & forecourts (zero rigid square edges)
    const organicWalkGraphics = new Graphics();
    let hasOrganicWalks = false;
    const isPavedOrBuilding = (k: TileKind | null): boolean =>
      k === 'sidewalk' || k === 'road' || k === 'building' || (k !== null && isInteriorFloorTile(k));
    for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
      for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
        const tx = originTx + lx;
        const ty = originTy + ly;
        const kind = chunk.tiles[ly * CHUNK_SIZE + lx] ?? 'grass';
        if (
          kind !== 'sidewalk' ||
          chunk.rooms[tileKey(tx, ty)] !== undefined ||
          isTileInSmoothRoadCorridor(tx, ty)
        ) {
          continue;
        }
        hasOrganicWalks = true;
        const connN = isPavedOrBuilding(getRawNeighborTile(tx, ty - 1));
        const connS = isPavedOrBuilding(getRawNeighborTile(tx, ty + 1));
        const connW = isPavedOrBuilding(getRawNeighborTile(tx - 1, ty));
        const connE = isPavedOrBuilding(getRawNeighborTile(tx + 1, ty));

        const jN = connN ? 0 : computeOrganicEdgeJitter(tx, ty - 0.5, 1, 0.08);
        const jS = connS ? 0 : computeOrganicEdgeJitter(tx, ty + 0.5, -1, 0.08);
        const jW = connW ? 0 : computeOrganicEdgeJitter(tx - 0.5, ty, 1, 0.08);
        const jE = connE ? 0 : computeOrganicEdgeJitter(tx + 0.5, ty, -1, 0.08);

        const y0 = ty - (connN ? 0.53 : 0.42 + jN);
        const y1 = ty + (connS ? 0.53 : 0.42 + jS);
        const x0 = tx - (connW ? 0.53 : 0.42 + jW);
        const x1 = tx + (connE ? 0.53 : 0.42 + jE);

        const bevelNW = !connN && !connW ? 0.2 : 0;
        const bevelNE = !connN && !connE ? 0.2 : 0;
        const bevelSE = !connS && !connE ? 0.2 : 0;
        const bevelSW = !connS && !connW ? 0.2 : 0;

        const pts: Array<[number, number]> = [
          [x0 + bevelNW, y0],
          [x1 - bevelNE, y0],
          [x1, y0 + bevelNE],
          [x1, y1 - bevelSE],
          [x1 - bevelSE, y1],
          [x0 + bevelSW, y1],
          [x0, y1 - bevelSW],
          [x0, y0 + bevelNW],
        ];
        const shadowPoly: number[] = [];
        const walkPoly: number[] = [];
        const innerPoly: number[] = [];
        const cx = (x0 + x1) * 0.5;
        const cy = (y0 + y1) * 0.5;
        for (let k = 0; k < pts.length; k += 1) {
          const [px, py] = pts[k]!;
          const sw = tileToWorld(px + 0.05, py + 0.05, 0, DEFAULT_PROJECTION);
          const pw = tileToWorld(px, py, 0, DEFAULT_PROJECTION);
          const iw = tileToWorld(
            cx + (px - cx) * 0.84,
            cy + (py - cy) * 0.84,
            0,
            DEFAULT_PROJECTION,
          );
          shadowPoly.push(sw.x, sw.y);
          walkPoly.push(pw.x, pw.y);
          innerPoly.push(iw.x, iw.y);
        }
        organicWalkGraphics.poly(shadowPoly).fill({ color: 0x0f172a, alpha: 0.14 });
        organicWalkGraphics.poly(walkPoly).fill({ color: 0x8d9cad, alpha: 0.96 });
        organicWalkGraphics.poly(innerPoly).fill({ color: 0x9aa8b8, alpha: 0.52 });
      }
    }
    if (hasOrganicWalks) {
      outdoorGroundContainer.addChild(organicWalkGraphics);
    } else {
      organicWalkGraphics.destroy();
    }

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
    this.buildingAoLayer.addChild(buildingShadows);

    // Render outdoorGroundContainer directly via PixiJS v8 sprite batching instead of
    // cacheAsTexture({ resolution: 2 }): a 24x24 chunk under groundPlaneInner (scaleY=2) +
    // resolution=2 allocated ~3072x3072 (18–36 MB) RenderTargets per chunk, overflowing
    // MAX_TEXTURE_SIZE / mobile VRAM during driving and turning the entire ground black.
    this.groundLayer.addChild(outdoorGroundContainer);
    this.groundLayer.addChild(interiorGroundContainer);

    // 1b. Static ground decals + collect puddle anchors for animated water shimmer
    // Skip blocky tile-aligned curb/lane-dash/crosswalk decals inside smooth curved road corridors
    const rawDecals = chunk.decals ?? [];
    const decals = rawDecals.filter((d) => {
      if (
        (d.kind === 'dashed_centerline' ||
          d.kind === 'curb_lip' ||
          d.kind === 'zebra_crosswalk' ||
          d.kind === 'stop_line') &&
        isTileInSmoothRoadCorridor(d.tx, d.ty)
      ) {
        return false;
      }
      return true;
    });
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

    // 1d. River flow anchors (2×2 macro-stride for waterDecalLayer) & 3D bridge parapets (depthLayer)
    const riverAnchors: RiverFlowAnchor[] = [];
    const bridgeParapets: Array<{ graphics: Graphics; tx: number; ty: number; side: BridgeParapetSide }> = [];
    const parapetSides: ReadonlyArray<{ side: BridgeParapetSide; dx: number; dy: number }> = [
      { side: 'N', dx: 0, dy: -1 },
      { side: 'S', dx: 0, dy: 1 },
      { side: 'E', dx: 1, dy: 0 },
      { side: 'W', dx: -1, dy: 0 },
    ];
    for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
      for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
        const tx = originTx + lx;
        const ty = originTy + ly;
        const kind = chunk.tiles[ly * CHUNK_SIZE + lx] ?? 'grass';
        if (kind === 'water' && (tx & 1) === 0 && (ty & 1) === 0) {
          const rPos = tileToWorld(tx, ty, 0, DEFAULT_PROJECTION);
          // Infer local river flow axis from water neighbors (defaults to gentle SE-SW downstream drift)
          const nE = getNeighborTile(tx + 1, ty) === 'water';
          const nW = getNeighborTile(tx - 1, ty) === 'water';
          const nS = getNeighborTile(tx, ty + 1) === 'water';
          const nN = getNeighborTile(tx, ty - 1) === 'water';
          const isEdge = !(nE && nW && nS && nN);
          // Horizontal water continuity -> tile +X; vertical continuity -> tile +Y
          const flowTileDx = nE || nW ? 0.8 : 0.35;
          const flowTileDy = nS || nN ? 0.8 : 0.35;
          const fEnd = tileToWorld(tx + flowTileDx, ty + flowTileDy, 0, DEFAULT_PROJECTION);
          const fLen = Math.hypot(fEnd.x - rPos.x, fEnd.y - rPos.y) || 1;
          riverAnchors.push({
            x: rPos.x,
            y: rPos.y,
            dirX: (fEnd.x - rPos.x) / fLen,
            dirY: (fEnd.y - rPos.y) / fLen,
            phase: hash01(tx, ty, 0x52495645),
            isEdge,
          });
        } else if (kind === 'bridge') {
          const bPos = tileToWorld(tx, ty, 0, this.projection);
          for (let sIdx = 0; sIdx < parapetSides.length; sIdx += 1) {
            const { side, dx, dy } = parapetSides[sIdx]!;
            if (getNeighborTile(tx + dx, ty + dy) === 'water') {
              const g = new Graphics();
              drawBridgeParapetVisual(g, side, this.projection);
              g.position.set(bPos.x, bPos.y);
              g.zIndex = getBridgeParapetZIndex(tx, ty, side, this.projection);
              this.depthLayer.addChild(g);
              depthItems.push(g);
              bridgeParapets.push({ graphics: g, tx, ty, side });
            }
          }
        }
      }
    }

    const windowLights: WindowLightAnchor[] = [];
    const signLights: SignLightAnchor[] = [];
    const streetLights: StreetLightAnchor[] = [];
    const waterProps: AnimatedWaterProp[] = [];

    // 2. Edge walls, doors, and windows (multi-building aware + 360° affine rectangular wall sprites)
    for (const [tKey, tileEdges] of Object.entries(chunk.edges)) {
      const [sx, sy] = tKey.split(',');
      const tx = Number(sx);
      const ty = Number(sy);
      const pos = tileToWorld(tx, ty, 0, this.projection);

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
        const material = resolveBuildingWallMaterial(match.building, cityId, match.isExterior);

        const sprite = new Sprite(this.getRectEdgeTexture(edgeKind, false, material));
        sprite.anchor.set(0, 0);
        this.depthLayer.addChild(sprite);
        depthItems.push(sprite);

        const outSign: 1 | -1 =
          side === 'north' ? (match.outNy < 0 ? -1 : 1) : match.outNx < 0 ? -1 : 1;

        let overlay: Graphics | null = null;
        if (match.building && match.isExterior) {
          overlay = createEdgeStyleOverlay(
            edgeKind,
            side,
            match.building,
            tx,
            ty,
            this.projection,
            outSign,
          );
          if (overlay) {
            this.depthLayer.addChild(overlay);
            depthItems.push(overlay);
          }
        }

        let stateOverlay: Graphics | null = null;
        if (edgeKind !== 'wall') {
          stateOverlay = new Graphics();
          stateOverlay.position.set(pos.x, pos.y);
          stateOverlay.visible = false;
          this.depthLayer.addChild(stateOverlay);
          depthItems.push(stateOverlay);
        }

        if (edgeKind === 'window' && match.isExterior && match.building) {
          const intTx = side === 'west' ? tx - (match.outNx > 0 ? 1 : 0) : tx;
          const intTy = side === 'north' ? ty - (match.outNy > 0 ? 1 : 0) : ty;
          const intRoom = chunk.rooms[tileKey(intTx, intTy)];
          const rKey = intRoom ? roomKey(match.building.id, intRoom) : null;
          const wlProj = IsometricRenderer.computeWindowLightProjection(
            tx,
            ty,
            side,
            match.outNx,
            match.outNy,
            this.projection,
          );
          windowLights.push({
            tx,
            ty,
            side,
            outNx: match.outNx,
            outNy: match.outNy,
            eKey: edgeKey(tx, ty, side),
            buildingId: match.building.id,
            isPlayerHome: match.building.kind === 'player_home',
            isCommercial: !isResidentialBuildingKind(match.building.kind),
            rKey,
            panePoly: wlProj.panePoly,
            spillX: wlProj.spillX,
            spillY: wlProj.spillY,
            lateNightHash: Math.abs((tx * 31 + ty * 17) % 100),
          });
        }

        const edgeRef: DynamicEdgeRef = {
          tx,
          ty,
          side,
          edgeKind,
          building: match.building,
          sprite,
          overlay,
          stateOverlay,
          lastStateKey: '',
          lastTexKey: `${edgeKind}:0`,
          material,
          buildingId: match.building?.id ?? null,
          facadeTint,
          isExterior: match.isExterior,
          outNx: match.outNx,
          outNy: match.outNy,
          outSign,
          lastOverlayYaw: this.projection.yaw,
          lastOverlayPitch: this.projection.pitch,
        };
        IsometricRenderer.applyEdgeTransform(edgeRef, this.projection);
        edges.push(edgeRef);
      }
    }

    // 3. Furniture props inside buildings (all 25 kinds procedural 3D; floor-level rugs mount to rugLayer)
    for (const prop of chunk.furniture) {
      const visual = createFurnitureVisual(prop, atlas, PROP_LABEL_STYLE, this.projection);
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

    // 4. Independent 3D roof containers + depth-sorted facade attachments + garden decorations per building
    for (const b of chunk.buildings) {
      const roofContainer = new Container();
      roofContainer.zIndex = computeBuildingRoofZIndex(
        b.minTx,
        b.maxTx,
        b.minTy,
        b.maxTy,
        this.projection,
      );
      const cityId = b.cityId ?? getCityAtTile(b.minTx, b.minTy).id;
      const theme = BUILDING_ARCHETYPE_THEME[b.kind];
      const attachments: BuildingDepthAttachment[] = [];
      const flags: RooftopFlagAnchor[] = [];
      let signText: Text | null = null;

      if (theme.roofType === 'pitched_residential') {
        const pitchedHandle = buildPitchedResidentialRoof(
          roofContainer,
          b,
          cityId,
          chunk.rooms,
          this.projection,
        );
        signText = decorateBuildingRoof(
          roofContainer,
          b,
          cityId,
          chunk.rooms,
          pitchedHandle,
          flags,
          this.projection,
          attachments,
        );
      } else {
        signText = decorateBuildingRoof(
          roofContainer,
          b,
          cityId,
          chunk.rooms,
          undefined,
          flags,
          this.projection,
          attachments,
        );
      }

      // Render garden variety (flowerbeds, hedges, stone path, ornamental trees) in front yard
      let gardenGraphics: Graphics | null = null;
      if (b.style && b.style.gardenStyle !== 'lawn') {
        gardenGraphics = new Graphics();
        drawBuildingGarden(gardenGraphics, b, this.projection);
        this.depthLayer.addChild(gardenGraphics);
        depthItems.push(gardenGraphics);
      }

      const groundDetails = createBuildingGroundDetails(b, this.projection);
      this.depthLayer.addChild(groundDetails.stoop, groundDetails.downspout, groundDetails.meter);
      depthItems.push(groundDetails.stoop, groundDetails.downspout, groundDetails.meter);

      if (!isResidentialBuildingKind(b.kind)) {
        const signTx = (b.minTx + b.maxTx) / 2;
        const signTy = b.kind === 'gas_station' ? b.maxTy + 1.55 : b.maxTy + 0.45;
        const frontCenter = tileToWorld(signTx, signTy, 46, this.projection);
        signLights.push({
          signTx,
          signTy,
          groundTx: Math.round(signTx),
          groundTy: Math.round(signTy + 0.7),
          x: frontCenter.x,
          y: frontCenter.y,
          rx: 32,
          ry: 12,
          color: theme.signBorder,
          buildingId: b.id,
        });
      }

      const anchorTx = (b.minTx + b.maxTx) * 0.5;
      const anchorTy = (b.minTy + b.maxTy) * 0.5;
      const anchorWorld = tileToWorld(anchorTx, anchorTy, 0, this.projection);
      const roofBounds = computeBuildingWorldBounds(
        b.minTx,
        b.maxTx,
        b.minTy,
        b.maxTy,
        this.projection,
      );

      this.depthLayer.addChild(roofContainer);
      for (let a = 0; a < attachments.length; a += 1) {
        this.depthLayer.addChild(attachments[a]!.container);
      }
      const roofRef: BuildingRoofRef = {
        buildingId: b.id,
        building: b,
        cityId,
        minTx: b.minTx,
        maxTx: b.maxTx,
        minTy: b.minTy,
        maxTy: b.maxTy,
        anchorTx,
        anchorTy,
        builtOriginX: anchorWorld.x,
        builtOriginY: anchorWorld.y,
        worldBounds: roofBounds,
        lastProjYaw: this.projection.yaw,
        lastProjPitch: this.projection.pitch,
        container: roofContainer,
        attachments,
        flags,
        signText,
        furnitureProjDirty: false,
        groundDetails,
        gardenGraphics,
        alpha: 1,
      };
      roofs.push(roofRef);
      roofByBuildingId.set(b.id, roofRef);
    }

    // 5. Street props, perimeter fences/hedges, and park landmarks (depth-sorted in depthLayer)
    const streetPropEntries: Array<{
      prop: StreetProp;
      visual: Container | Sprite | Graphics;
      depthItemIndex: number;
    }> = [];
    const streetPropVisuals = new Map<
      string,
      { root: Container | Sprite | Graphics; interactive: boolean }
    >();
    for (const prop of chunk.streetProps ?? []) {
      const item = createStreetPropVisual(prop, atlas.materials.props, waterProps, this.projection);
      this.depthLayer.addChild(item);
      const depthItemIndex = depthItems.length;
      depthItems.push(item);
      streetPropEntries.push({ prop, visual: item, depthItemIndex });
      if (prop.interactive) {
        streetPropVisuals.set(prop.id, { root: item, interactive: true });
      }
      if (prop.kind === 'streetlamp') {
        const pos = tileToWorld(prop.tx, prop.ty, 0, this.projection);
        const [armU, armV] = facingToLightArm(prop.facing);
        const headDelta = projectTileDelta(armU, armV, 46, this.projection);
        streetLights.push({
          tx: prop.tx,
          ty: prop.ty,
          x: pos.x,
          y: pos.y,
          headX: pos.x + headDelta.x,
          headY: pos.y + headDelta.y,
          armU,
          armV,
          headHeight: 46,
          kind: 'streetlamp',
        });
      } else if (prop.kind === 'lantern_post') {
        const pos = tileToWorld(prop.tx, prop.ty, 0, this.projection);
        streetLights.push({
          tx: prop.tx,
          ty: prop.ty,
          x: pos.x,
          y: pos.y,
          headX: pos.x,
          headY: pos.y - 34 * this.projection.zScale,
          armU: 0,
          armV: 0,
          headHeight: 34,
          kind: 'lantern_post',
        });
      } else if (prop.kind === 'traffic_light') {
        const pos = tileToWorld(prop.tx, prop.ty, 0, this.projection);
        const [armU, armV] = facingToLightArm(prop.facing);
        const headDelta = projectTileDelta(armU, armV, 46, this.projection);
        const lens = computeTrafficLightLensYs(pos.y + headDelta.y, this.projection.zScale);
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
          armU,
          armV,
          lensX: pos.x + headDelta.x,
          lensRedY: lens.redY,
          lensYellowY: lens.yellowY,
          lensGreenY: lens.greenY,
          axis,
        });
      } else if (prop.kind === 'vending_machine') {
        const pos = tileToWorld(prop.tx, prop.ty, 0, this.projection);
        const delta = projectTileDelta(-0.03, 0.19, 17, this.projection);
        kioskLights.push({
          tx: prop.tx,
          ty: prop.ty,
          x: pos.x,
          y: pos.y,
          localU: -0.03,
          localV: 0.19,
          localZ: 17,
          screenX: pos.x + delta.x,
          screenY: pos.y + delta.y,
          color: 0x7dd3fc,
        });
      } else if (prop.kind === 'atm') {
        const pos = tileToWorld(prop.tx, prop.ty, 0, this.projection);
        const delta = projectTileDelta(0, 0.19, 17.5, this.projection);
        kioskLights.push({
          tx: prop.tx,
          ty: prop.ty,
          x: pos.x,
          y: pos.y,
          localU: 0,
          localV: 0.19,
          localZ: 17.5,
          screenX: pos.x + delta.x,
          screenY: pos.y + delta.y,
          color: 0x38bdf8,
        });
      } else if (
        prop.kind === 'park_tree' ||
        prop.kind === 'pine_tree' ||
        prop.kind === 'flowering_tree' ||
        prop.kind === 'oak_tree' ||
        prop.kind === 'birch_tree' ||
        prop.kind === 'bush_cluster' ||
        prop.kind === 'hedge'
      ) {
        const pos = tileToWorld(prop.tx, prop.ty, 0, this.projection);
        windSwayProps.push({
          target: item,
          x: pos.x,
          y: pos.y,
          phase: hash01(prop.tx, prop.ty, 0x57494e44) * Math.PI * 2,
          strength: prop.kind === 'hedge' || prop.kind === 'bush_cluster' ? 0.45 : 1.0,
        });
      }
    }

    // 6. Ambient parked vehicles (depth-sorted in depthLayer)
    const parkedVehicles: Array<{ vehicle: ParkedVehicle; graphics: Graphics }> = [];
    for (const vehicle of chunk.parkedVehicles ?? []) {
      const item = createParkedVehicleVisual(vehicle, this.projection);
      this.depthLayer.addChild(item);
      depthItems.push(item);
      parkedVehicles.push({ vehicle, graphics: item });
    }

    const buildingShadowCasters = extractBuildingShadowCasters(chunk.buildings, chunk.rooms);
    const propShadowCasters = extractPropShadowCasters(chunk.streetProps, chunk.buildings);
    const parkedVehicleCasters = extractParkedVehicleCasters(chunk.parkedVehicles);
    const interiorAoEdges = extractInteriorAoEdges(edges, chunk.rooms);

    const geomBinKey = `${Math.round((this.projection.yaw * 36) / Math.PI)}:${Math.round((this.projection.pitch * 36) / Math.PI)}`;

    return {
      chunk,
      groundBounds,
      worldBounds,
      wasInView: true,
      tier2Dirty: false,
      buildingProjDirty: false,
      lastProjectedYaw: this.projection.yaw,
      lastProjectedPitch: this.projection.pitch,
      lastGeomBinKey: geomBinKey,
      lastTier2Yaw: this.projection.yaw,
      lastTier2Pitch: this.projection.pitch,
      outdoorGroundContainer,
      interiorGroundContainer,
      buildingShadows,
      decalGraphics,
      rugItems,
      depthItems,
      roofs,
      roofByBuildingId,
      interiorFloors,
      edges,
      furniture,
      streetPropEntries,
      streetPropVisuals,
      parkedVehicles,
      streetLights,
      trafficLights,
      kioskLights,
      windSwayProps,
      windowLights,
      signLights,
      waterProps,
      puddles,
      rainPuddles,
      riverAnchors,
      bridgeParapets,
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

  private getRectEdgeTexture(
    kind: EdgeKind,
    cutaway: boolean,
    material: WallMaterialKind,
  ): Texture {
    const atlas = this.atlas!;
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
    return atlas.getRectWall(material, mode);
  }

  private static applyEdgeTransform(ref: DynamicEdgeRef, proj: CameraProjection): void {
    const startTx = ref.tx - 0.5;
    const startTy = ref.side === 'north' ? ref.ty - 0.5 : ref.ty + 0.5;
    const endTx = ref.side === 'north' ? ref.tx + 0.5 : ref.tx - 0.5;
    const endTy = ref.ty - 0.5;

    const tf = computeWallAffineTransform(
      startTx,
      startTy,
      endTx,
      endTy,
      48,
      WALL_RECT_TEX_W,
      WALL_RECT_TEX_H,
      proj,
    );

    const midTx = ref.side === 'west' ? ref.tx - 0.5 : ref.tx;
    const midTy = ref.side === 'north' ? ref.ty - 0.5 : ref.ty;
    const baseZ = tileDepth(midTx, midTy, proj, 6);

    ref.sprite.position.set(tf.x, tf.y);
    ref.sprite.rotation = 0;
    ref.sprite.skew.set(0, tf.skewY);
    ref.sprite.scale.set(tf.scaleX, tf.scaleY);
    ref.sprite.zIndex = baseZ;

    const tilePos = tileToWorld(ref.tx, ref.ty, 0, proj);
    if (ref.overlay) {
      ref.overlay.position.set(tilePos.x, tilePos.y);
      ref.overlay.zIndex = baseZ + 0.01;
    }
    if (ref.stateOverlay) {
      ref.stateOverlay.position.set(tilePos.x, tilePos.y);
      ref.stateOverlay.zIndex = baseZ + 0.02;
    }
  }

  private static computeWindowLightProjection(
    tx: number,
    ty: number,
    side: 'north' | 'west',
    outNx: number,
    outNy: number,
    proj: CameraProjection,
  ): { panePoly: number[]; spillX: number; spillY: number } {
    const startTx = side === 'north' ? tx - 0.5 + 0.22 : tx - 0.5;
    const startTy = side === 'north' ? ty - 0.5 : ty + 0.5 - 0.22;
    const endTx = side === 'north' ? tx - 0.5 + 0.78 : tx - 0.5;
    const endTy = side === 'north' ? ty - 0.5 : ty + 0.5 - 0.78;
    const b0 = tileToWorld(startTx, startTy, 15, proj);
    const b1 = tileToWorld(endTx, endTy, 15, proj);
    const t1 = tileToWorld(endTx, endTy, 32, proj);
    const t0 = tileToWorld(startTx, startTy, 32, proj);
    const midTx = (side === 'west' ? tx - 0.5 : tx) + outNx * 0.42;
    const midTy = (side === 'north' ? ty - 0.5 : ty) + outNy * 0.42;
    const spill = tileToWorld(midTx, midTy, 0, proj);
    return {
      panePoly: [b0.x, b0.y, b1.x, b1.y, t1.x, t1.y, t0.x, t0.y],
      spillX: spill.x,
      spillY: spill.y,
    };
  }

  private reprojectChunksIfNeeded(activeBuildingId: string | null): void {
    const proj = this.projection;
    const yaw = proj.yaw;
    const pitch = proj.pitch;
    const geomBinKey = `${Math.round((yaw * 36) / Math.PI)}:${Math.round((pitch * 36) / Math.PI)}`;
    const cameraSettled =
      Math.abs(shortestAngleDelta(this.yaw, this.targetYaw)) < 1e-4 &&
      Math.abs(this.pitch - this.targetPitch) < 1e-4;
    const isActivelyDragging = this.isOrbitDragging || this.activePointers.size >= 2;
    const atlas = this.atlas;
    const pitchScaleY = 0.5 * (0.48 + 0.52 * proj.zScale);
    const labelOffsetY = 26 * Math.max(0.35, proj.zScale);
    const viewBounds = this.getViewBounds(220);

    for (const built of this.builtChunks.values()) {
      const activeRoof =
        activeBuildingId !== null ? built.roofByBuildingId.get(activeBuildingId) : undefined;
      if (activeRoof && activeRoof.furnitureProjDirty) {
        activeRoof.furnitureProjDirty = false;
        for (let i = 0; i < built.furniture.length; i += 1) {
          const item = built.furniture[i]!;
          if (item.prop.buildingId === activeBuildingId) {
            updateFurnitureVisual(item, proj);
          }
        }
      }

      const needsTier1 = built.lastProjectedYaw !== yaw || built.lastProjectedPitch !== pitch;
      const needsSettleFlush =
        !needsTier1 &&
        !isActivelyDragging &&
        cameraSettled &&
        (built.lastTier2Yaw !== yaw || built.lastTier2Pitch !== pitch);
      if (!needsTier1 && !needsSettleFlush && !built.tier2Dirty && !built.buildingProjDirty) {
        continue;
      }

      if (needsTier1) {
        built.lastProjectedYaw = yaw;
        built.lastProjectedPitch = pitch;

        const originTx = built.chunk.cx * CHUNK_SIZE;
        const originTy = built.chunk.cy * CHUNK_SIZE;
        const cNW = tileToWorld(originTx, originTy, 0, proj);
        const cNE = tileToWorld(originTx + CHUNK_SIZE - 1, originTy, 0, proj);
        const cSE = tileToWorld(originTx + CHUNK_SIZE - 1, originTy + CHUNK_SIZE - 1, 0, proj);
        const cSW = tileToWorld(originTx, originTy + CHUNK_SIZE - 1, 0, proj);
        const topPad = 96 * proj.zScale + 64;
        built.worldBounds.minX = Math.min(cNW.x, cNE.x, cSE.x, cSW.x) - 64;
        built.worldBounds.maxX = Math.max(cNW.x, cNE.x, cSE.x, cSW.x) + 64;
        built.worldBounds.minY = Math.min(cNW.y, cNE.y, cSE.y, cSW.y) - topPad;
        built.worldBounds.maxY = Math.max(cNW.y, cNE.y, cSE.y, cSW.y) + 64;

        // Tier 1 (O(1) transforms every angle tick): walls, building bounds/zIndex, lights, furniture, street props, parked cars
        for (let i = 0; i < built.edges.length; i += 1) {
          IsometricRenderer.applyEdgeTransform(built.edges[i]!, proj);
        }

        for (let i = 0; i < built.roofs.length; i += 1) {
          const roof = built.roofs[i]!;
          computeBuildingWorldBounds(
            roof.minTx,
            roof.maxTx,
            roof.minTy,
            roof.maxTy,
            proj,
            roof.worldBounds,
          );
          const curAnchor = tileToWorld(roof.anchorTx, roof.anchorTy, 0, proj);
          const dx = curAnchor.x - roof.builtOriginX;
          const dy = curAnchor.y - roof.builtOriginY;
          roof.container.position.set(dx, dy);
          roof.container.zIndex = computeBuildingRoofZIndex(
            roof.minTx,
            roof.maxTx,
            roof.minTy,
            roof.maxTy,
            proj,
          );
          for (let a = 0; a < roof.attachments.length; a += 1) {
            const att = roof.attachments[a]!;
            att.container.position.set(dx, dy);
            att.container.zIndex = computeAttachmentZIndex(att, proj);
          }

          roof.groundDetails.stoop.position.set(dx, dy);
          roof.groundDetails.downspout.position.set(dx, dy);
          roof.groundDetails.meter.position.set(dx, dy);
          updateBuildingGroundDetailsZIndex(roof.groundDetails, roof.building, proj);

          if (roof.gardenGraphics) {
            roof.gardenGraphics.position.set(dx, dy);
            roof.gardenGraphics.zIndex = tileDepth(
              (roof.minTx + roof.maxTx) * 0.5,
              roof.maxTy + 1,
              proj,
              4.2,
            );
          }
        }

        for (let i = 0; i < built.windowLights.length; i += 1) {
          const wl = built.windowLights[i]!;
          const wlProj = IsometricRenderer.computeWindowLightProjection(
            wl.tx,
            wl.ty,
            wl.side,
            wl.outNx,
            wl.outNy,
            proj,
          );
          wl.panePoly = wlProj.panePoly;
          wl.spillX = wlProj.spillX;
          wl.spillY = wlProj.spillY;
        }

        for (let i = 0; i < built.signLights.length; i += 1) {
          const sg = built.signLights[i]!;
          const p = tileToWorld(sg.signTx, sg.signTy, 46, proj);
          sg.x = p.x;
          sg.y = p.y;
        }

        for (let i = 0; i < built.streetLights.length; i += 1) {
          const sl = built.streetLights[i]!;
          const p = tileToWorld(sl.tx, sl.ty, 0, proj);
          const headDelta = projectTileDelta(sl.armU, sl.armV, sl.headHeight, proj);
          sl.x = p.x;
          sl.y = p.y;
          sl.headX = p.x + headDelta.x;
          sl.headY = p.y + headDelta.y;
        }

        for (let i = 0; i < built.trafficLights.length; i += 1) {
          const tl = built.trafficLights[i]!;
          const p = tileToWorld(tl.tx, tl.ty, 0, proj);
          const headDelta = projectTileDelta(tl.armU, tl.armV, 46, proj);
          const lens = computeTrafficLightLensYs(p.y + headDelta.y, proj.zScale);
          tl.x = p.x;
          tl.y = p.y;
          tl.lensX = p.x + headDelta.x;
          tl.lensRedY = lens.redY;
          tl.lensYellowY = lens.yellowY;
          tl.lensGreenY = lens.greenY;
        }

        for (let i = 0; i < built.kioskLights.length; i += 1) {
          const kl = built.kioskLights[i]!;
          const p = tileToWorld(kl.tx, kl.ty, 0, proj);
          const delta = projectTileDelta(kl.localU, kl.localV, kl.localZ, proj);
          kl.x = p.x;
          kl.y = p.y;
          kl.screenX = p.x + delta.x;
          kl.screenY = p.y + delta.y;
        }

        // O(1) repositioning + zIndex for all non-floor interior furniture
        for (let i = 0; i < built.furniture.length; i += 1) {
          const visual = built.furniture[i]!;
          if (visual.isFloorLevel) {
            continue;
          }
          const pos = tileToWorld(visual.prop.tx, visual.prop.ty, 0, proj);
          visual.root.position.set(pos.x, pos.y);
          visual.root.zIndex = tileDepth(visual.prop.tx, visual.prop.ty, proj, 4);
          if (visual.label) {
            visual.label.position.set(pos.x, pos.y - labelOffsetY);
            visual.label.zIndex = tileDepth(visual.prop.tx, visual.prop.ty, proj, 8);
          }
          if (visual.effectOverlay) {
            visual.effectOverlay.position.set(pos.x, pos.y);
            visual.effectOverlay.zIndex = tileDepth(visual.prop.tx, visual.prop.ty, proj, 4.5);
          }
        }

        // O(1) repositioning + zIndex for all street props (both radial billboards & directional 3D props)
        for (let i = 0; i < built.streetPropEntries.length; i += 1) {
          const entry = built.streetPropEntries[i]!;
          const p = tileToWorld(entry.prop.tx, entry.prop.ty, 0, proj);
          entry.visual.position.set(p.x, p.y);
          entry.visual.zIndex = getStreetPropZIndex(entry.prop, proj);
          if (isRadialBillboardStreetProp(entry.prop.kind) && entry.visual instanceof Sprite) {
            const baseScale = getRadialBillboardScale(entry.prop);
            entry.visual.scale.set(0.5 * baseScale, pitchScaleY * baseScale);
          }
        }

        // O(1) repositioning + zIndex for 3D bridge parapets
        for (let i = 0; i < built.bridgeParapets.length; i += 1) {
          const bp = built.bridgeParapets[i]!;
          const p = tileToWorld(bp.tx, bp.ty, 0, proj);
          bp.graphics.position.set(p.x, p.y);
          bp.graphics.zIndex = getBridgeParapetZIndex(bp.tx, bp.ty, bp.side, proj);
        }

        // O(1) repositioning + zIndex for all parked vehicles
        for (let i = 0; i < built.parkedVehicles.length; i += 1) {
          const pv = built.parkedVehicles[i]!;
          const p = tileToWorld(pv.vehicle.tx, pv.vehicle.ty, 0, proj);
          pv.graphics.position.set(p.x, p.y);
          pv.graphics.zIndex = tileDepth(pv.vehicle.tx, pv.vehicle.ty, proj, 6.2);
        }
      }

      const chunkInView =
        IsometricRenderer.intersectsView(built.worldBounds, viewBounds) ||
        (activeBuildingId !== null && built.roofByBuildingId.has(activeBuildingId));

      // Exact-angle building structure re-projection (roofs, facade attachments, window/door overlays,
      // ground details, gardens) for buildings currently in view so houses stay rigidly locked to walls
      // with zero 5° drift or snap during camera rotation; off-screen buildings defer until entering view.
      if (chunkInView && (needsTier1 || built.buildingProjDirty)) {
        let hasPendingBuildingProj = false;

        for (let i = 0; i < built.edges.length; i += 1) {
          const ref = built.edges[i]!;
          if (!ref.overlay && !ref.stateOverlay) {
            continue;
          }
          if (ref.lastOverlayYaw === yaw && ref.lastOverlayPitch === pitch) {
            continue;
          }
          const isActive = activeBuildingId !== null && ref.buildingId === activeBuildingId;
          const inEdgeView =
            isActive ||
            (ref.sprite.x >= viewBounds.minX &&
              ref.sprite.x <= viewBounds.maxX &&
              ref.sprite.y >= viewBounds.minY &&
              ref.sprite.y <= viewBounds.maxY);
          if (!inEdgeView) {
            hasPendingBuildingProj = true;
            continue;
          }
          if (ref.overlay && ref.building) {
            const facingCam = isNormalFacingCamera(ref.outNx, ref.outNy, proj, 0.05);
            if (!facingCam) {
              hasPendingBuildingProj = true;
              if (ref.stateOverlay && isActive) {
                ref.lastStateKey = '';
              }
              continue;
            }
            drawEdgeStyleOverlay(ref.overlay, ref.edgeKind, ref.side, ref.building, proj, ref.outSign);
          }
          if (ref.stateOverlay) {
            ref.lastStateKey = '';
          }
          ref.lastOverlayYaw = yaw;
          ref.lastOverlayPitch = pitch;
        }

        for (let i = 0; i < built.roofs.length; i += 1) {
          const roof = built.roofs[i]!;
          const isActive = activeBuildingId !== null && roof.buildingId === activeBuildingId;
          const roofInView =
            isActive || IsometricRenderer.intersectsView(roof.worldBounds, viewBounds);
          if (
            !shouldRebuildBuildingNow(
              roofInView,
              isActive,
              roof.lastProjYaw,
              roof.lastProjPitch,
              yaw,
              pitch,
            )
          ) {
            if (roof.lastProjYaw !== yaw || roof.lastProjPitch !== pitch) {
              hasPendingBuildingProj = true;
            }
            continue;
          }

          // Detach reusable signboard Text before destroying old roof/attachment children (RND-04)
          if (roof.signText && roof.signText.parent) {
            roof.signText.parent.removeChild(roof.signText);
          }
          const oldChildren = roof.container.removeChildren();
          for (let c = 0; c < oldChildren.length; c += 1) {
            oldChildren[c]!.destroy({ children: true });
          }
          for (let a = 0; a < roof.attachments.length; a += 1) {
            const oldAtt = roof.attachments[a]!;
            this.depthLayer.removeChild(oldAtt.container);
            oldAtt.container.destroy({ children: true });
          }
          roof.attachments.length = 0;
          roof.flags.length = 0;

          const rebuiltAnchor = tileToWorld(roof.anchorTx, roof.anchorTy, 0, proj);
          roof.builtOriginX = rebuiltAnchor.x;
          roof.builtOriginY = rebuiltAnchor.y;
          roof.lastProjYaw = yaw;
          roof.lastProjPitch = pitch;
          roof.container.position.set(0, 0);
          roof.container.zIndex = computeBuildingRoofZIndex(
            roof.minTx,
            roof.maxTx,
            roof.minTy,
            roof.maxTy,
            proj,
          );
          roof.groundDetails.stoop.position.set(0, 0);
          roof.groundDetails.downspout.position.set(0, 0);
          roof.groundDetails.meter.position.set(0, 0);
          if (roof.gardenGraphics) {
            roof.gardenGraphics.position.set(0, 0);
          }

          const theme = BUILDING_ARCHETYPE_THEME[roof.building.kind];
          if (theme.roofType === 'pitched_residential') {
            const pitchedHandle = buildPitchedResidentialRoof(
              roof.container,
              roof.building,
              roof.cityId,
              built.chunk.rooms,
              proj,
            );
            roof.signText = decorateBuildingRoof(
              roof.container,
              roof.building,
              roof.cityId,
              built.chunk.rooms,
              pitchedHandle,
              roof.flags,
              proj,
              roof.attachments,
              roof.signText,
            );
          } else {
            roof.signText = decorateBuildingRoof(
              roof.container,
              roof.building,
              roof.cityId,
              built.chunk.rooms,
              undefined,
              roof.flags,
              proj,
              roof.attachments,
              roof.signText,
            );
          }
          for (let a = 0; a < roof.attachments.length; a += 1) {
            const att = roof.attachments[a]!;
            att.container.alpha = att.fadesWithRoof ? roof.alpha : 1;
            att.container.visible = att.fadesWithRoof ? roof.container.visible : true;
            this.depthLayer.addChild(att.container);
          }
          drawBuildingGroundDetails(roof.groundDetails, roof.building, proj);
          if (roof.gardenGraphics) {
            drawBuildingGarden(roof.gardenGraphics, roof.building, proj);
          }
        }

        built.buildingProjDirty = hasPendingBuildingProj;
      } else if (needsTier1) {
        built.buildingProjDirty = built.roofs.length > 0 || built.edges.length > 0;
      }

      // Exact-angle interior furniture update for the active building only; inactive buildings defer until entered (RND-04)
      if (needsTier1) {
        for (let i = 0; i < built.roofs.length; i += 1) {
          const roof = built.roofs[i]!;
          roof.furnitureProjDirty = roof.buildingId !== activeBuildingId;
        }
        if (activeBuildingId !== null && built.roofByBuildingId.has(activeBuildingId)) {
          for (let i = 0; i < built.furniture.length; i += 1) {
            const item = built.furniture[i]!;
            if (item.prop.buildingId === activeBuildingId) {
              updateFurnitureVisual(item, proj);
            }
          }
        }
      }

      // Tier 2 (quantized ~5° bins during motion + 1 exact-angle settle flush at rest)
      // Handles directional street props, bridge parapets, and parked vehicles.
      const tier2Decision = resolveChunkTier2Rebuild(
        chunkInView,
        built.tier2Dirty,
        built.lastGeomBinKey !== geomBinKey,
        needsSettleFlush,
      );
      built.tier2Dirty = tier2Decision.nextTier2Dirty;
      if (!tier2Decision.runNow) {
        continue;
      }
      built.lastGeomBinKey = geomBinKey;
      built.lastTier2Yaw = yaw;
      built.lastTier2Pitch = pitch;

      // 2d. Update directional 3D street props in-place (zero indexOf, zero destroy/recreate, zero Text re-rasterization)
      built.waterProps.length = 0;
      built.windSwayProps.length = 0;
      for (let i = 0; i < built.streetPropEntries.length; i += 1) {
        const entry = built.streetPropEntries[i]!;
        const { prop } = entry;
        if (isRadialBillboardStreetProp(prop.kind) && entry.visual instanceof Sprite) {
          if (
            prop.kind === 'park_tree' ||
            prop.kind === 'pine_tree' ||
            prop.kind === 'flowering_tree' ||
            prop.kind === 'oak_tree' ||
            prop.kind === 'birch_tree' ||
            prop.kind === 'bush_cluster'
          ) {
            const p = tileToWorld(prop.tx, prop.ty, 0, proj);
            built.windSwayProps.push({
              target: entry.visual,
              x: p.x,
              y: p.y,
              phase: hash01(prop.tx, prop.ty, 0x57494e44) * Math.PI * 2,
              strength: prop.kind === 'bush_cluster' ? 0.45 : 1.0,
            });
          }
          continue;
        }
        const updatedInPlace = updateStreetPropVisualInPlace(
          entry.visual,
          prop,
          built.waterProps,
          proj,
        );
        let activeVisual = entry.visual;
        if (!updatedInPlace) {
          const oldVisual = entry.visual;
          this.depthLayer.removeChild(oldVisual);
          oldVisual.destroy({ children: true });

          const nextVisual = createStreetPropVisual(
            prop,
            atlas?.materials.props,
            built.waterProps,
            proj,
          );
          nextVisual.visible = built.wasInView;
          this.depthLayer.addChild(nextVisual);
          entry.visual = nextVisual;
          activeVisual = nextVisual;
          if (entry.depthItemIndex >= 0 && entry.depthItemIndex < built.depthItems.length) {
            built.depthItems[entry.depthItemIndex] = nextVisual;
          } else {
            entry.depthItemIndex = built.depthItems.length;
            built.depthItems.push(nextVisual);
          }
          if (prop.interactive) {
            built.streetPropVisuals.set(prop.id, { root: nextVisual, interactive: true });
          }
        }
        if (prop.kind === 'hedge') {
          const p = tileToWorld(prop.tx, prop.ty, 0, proj);
          built.windSwayProps.push({
            target: activeVisual,
            x: p.x,
            y: p.y,
            phase: hash01(prop.tx, prop.ty, 0x57494e44) * Math.PI * 2,
            strength: 0.45,
          });
        }
      }
      if (built.waterProps.length > 0) {
        this.lastWaterLayerKey = '';
      }

      // 2d2. Re-render 3D bridge parapets in-place for active camera yaw/pitch
      for (let i = 0; i < built.bridgeParapets.length; i += 1) {
        const bp = built.bridgeParapets[i]!;
        drawBridgeParapetVisual(bp.graphics, bp.side, proj);
      }

      // 2e. Re-render parked vehicles in-place
      for (let i = 0; i < built.parkedVehicles.length; i += 1) {
        const pv = built.parkedVehicles[i]!;
        updateParkedVehicleVisual(pv.graphics, pv.vehicle, proj);
      }
    }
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

    const proj = this.projection;
    const playerDepth = tileDepth(snapshot.player.x, snapshot.player.y, proj, 0);
    const dimTint = ambientGrade.nightFactor > 0.25 ? TINT_VISIBLE_DIM_NIGHT : TINT_VISIBLE_DIM;
    const viewBounds = this.getViewBounds(220);
    const hasVerticalWalls = proj.zScale >= 1e-3;

    for (const built of this.builtChunks.values()) {
      const inView = IsometricRenderer.intersectsView(built.worldBounds, viewBounds);
      const chunkHasActiveBuilding =
        activeBuildingId !== null && built.roofByBuildingId.has(activeBuildingId);

      built.outdoorGroundContainer.visible = inView;
      built.buildingShadows.visible = inView;
      built.decalGraphics.visible = inView;
      built.interiorGroundContainer.visible = inView || chunkHasActiveBuilding;

      // 1. Per-building roof & depth-sorted attachment fade
      for (const roof of built.roofs) {
        const targetAlpha = activeBuildingId === roof.buildingId ? 0 : 1;
        roof.alpha += (targetAlpha - roof.alpha) * lerpRate;
        roof.container.alpha = roof.alpha;
        const roofVisible = (inView || chunkHasActiveBuilding) && roof.alpha > 0.02;
        roof.container.visible = roofVisible;
        for (let a = 0; a < roof.attachments.length; a += 1) {
          const att = roof.attachments[a]!;
          if (att.fadesWithRoof) {
            att.container.alpha = roof.alpha;
            att.container.visible = roofVisible;
          } else {
            att.container.visible = inView || chunkHasActiveBuilding;
          }
        }
      }

      const cullingTransition = resolveChunkDepthCullingTransition(
        built.wasInView,
        inView,
        chunkHasActiveBuilding,
      );
      if (cullingTransition === 'hide') {
        built.wasInView = false;
        for (let i = 0; i < built.depthItems.length; i += 1) {
          built.depthItems[i]!.visible = false;
        }
      } else if (cullingTransition === 'show') {
        built.wasInView = true;
        // Restore outdoor depth items; edges and interior furniture immediately receive exact
        // cutaway/FoW/active-building visibility in Steps 3 and 4 below.
        for (let i = 0; i < built.depthItems.length; i += 1) {
          built.depthItems[i]!.visible = true;
        }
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

      // 3. Edges: live door/lock/window/curtain state, camera-aware 4-sided cutaway, frustum culling, and material tint
      for (const ref of built.edges) {
        const insideThisBuilding =
          activeBuildingId !== null && ref.buildingId === activeBuildingId;

        if (
          !hasVerticalWalls ||
          (!insideThisBuilding &&
            (ref.sprite.x < viewBounds.minX ||
              ref.sprite.x > viewBounds.maxX ||
              ref.sprite.y < viewBounds.minY ||
              ref.sprite.y > viewBounds.maxY))
        ) {
          ref.sprite.visible = false;
          if (ref.overlay) ref.overlay.visible = false;
          if (ref.stateOverlay) ref.stateOverlay.visible = false;
          continue;
        }

        const currentEdge =
          built.chunk.edges[tileKey(ref.tx, ref.ty)]?.[ref.side] ?? 'none';
        const eKey = edgeKey(ref.tx, ref.ty, ref.side);
        const midTx = ref.side === 'west' ? ref.tx - 0.5 : ref.tx;
        const midTy = ref.side === 'north' ? ref.ty - 0.5 : ref.ty;
        const edgeDepth = tileDepth(midTx, midTy, proj, 0);

        const isExteriorFacingCam =
          ref.isExterior && isNormalFacingCamera(ref.outNx, ref.outNy, proj, 0.05);
        const isInteriorFrontWall =
          insideThisBuilding &&
          !ref.isExterior &&
          edgeDepth > playerDepth &&
          Math.abs(ref.tx - snapshot.player.tileX) <= 2 &&
          Math.abs(ref.ty - snapshot.player.tileY) <= 2;

        const shouldCutaway = (insideThisBuilding && isExteriorFacingCam) || isInteriorFrontWall;
        const texKey = `${currentEdge}:${shouldCutaway ? 1 : 0}`;
        if (texKey !== ref.lastTexKey) {
          ref.lastTexKey = texKey;
          ref.sprite.texture = this.getRectEdgeTexture(currentEdge, shouldCutaway, ref.material);
        }

        const isLocked = currentEdge === 'door_locked' || lockedDoorsSet.has(eKey);
        const isHomeLock = lockedDoorsSet.has(eKey);
        const isWindowOpen = currentEdge === 'window' && openWindowsSet.has(eKey);
        const isCurtainClosed = currentEdge === 'window' && closedCurtainsSet.has(eKey);
        // World-anchored directional face shade (north-edge 0.86, west-edge 1.0 matching legacy)
        const dirShade = ref.side === 'north' ? 0.86 : 1.0;
        const baseShadedTint = dirShade < 1 ? shadeHex(ref.facadeTint, dirShade) : ref.facadeTint;
        const effectiveTint = isLocked ? shadeHex(baseShadedTint, 0.78) : baseShadedTint;

        if (!insideThisBuilding) {
          // Closed/neighbor building: render only exterior facade walls (mobile GPU optimization)
          ref.sprite.visible = ref.isExterior;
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

          ref.sprite.visible = isVis || isExp || ref.isExterior;
          if (shouldCutaway) {
            ref.sprite.tint = shadeHex(baseShadedTint, 0.78);
            ref.sprite.alpha = 0.86;
          } else if (isVis) {
            ref.sprite.tint = effectiveTint;
            ref.sprite.alpha = 1;
          } else if (isExp || ref.isExterior) {
            ref.sprite.tint = shadeHex(TINT_EXPLORED, dirShade);
            ref.sprite.alpha = 1;
          } else {
            ref.sprite.tint = shadeHex(TINT_UNSEEN, dirShade);
            ref.sprite.alpha = 1;
          }
        }

        if (ref.overlay) {
          const showStyleOverlay =
            !shouldCutaway &&
            isExteriorFacingCam &&
            ref.sprite.visible &&
            currentEdge !== 'door_open';
          ref.overlay.visible = showStyleOverlay;
          ref.overlay.alpha = insideThisBuilding ? ref.sprite.alpha : 1;
        }

        if (ref.stateOverlay) {
          const hasState = isLocked || isWindowOpen || isCurtainClosed;
          const visibleState =
            !shouldCutaway &&
            ref.sprite.visible &&
            hasState &&
            (!ref.isExterior || insideThisBuilding || isExteriorFacingCam);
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
            drawEdgeStateOverlay(
              ref.stateOverlay,
              ref.side,
              {
                isLocked,
                isHomeLock,
                isWindowOpen,
                isCurtainClosed,
                breezeSway: breezeBin / 6,
              },
              proj,
              ref.outSign,
            );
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
              const effectKey = `${Math.round(this.simEffectTime * 30)}|${Math.round(proj.yaw * 180)}|${Math.round(proj.pitch * 180)}`;
              if (item.lastEffectKey !== effectKey) {
                item.lastEffectKey = effectKey;
                drawApplianceEffect(
                  item.effectOverlay,
                  item.prop.kind,
                  this.simEffectTime,
                  hash01(item.prop.tx, item.prop.ty, 0x4150504c) * Math.PI * 2,
                  proj,
                );
              }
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
    const groundViewBounds = this.getGroundViewBounds(96);
    const wetness = ambientGrade.wetness;
    const waterKey = computeWaterLayerDirtyKey({
      waterTime: this.waterTime,
      weatherKind,
      weatherIntensity,
      weatherTime: this.weatherTime,
      wetness,
      paletteBase: palette.waterTint,
      paletteHighlight: palette.shimmerColor,
      chunksVersion: this.builtChunksVersion,
      gMinX: groundViewBounds.minX,
      gMaxX: groundViewBounds.maxX,
      gMinY: groundViewBounds.minY,
      gMaxY: groundViewBounds.maxY,
      vMinX: viewBounds.minX,
      vMaxX: viewBounds.maxX,
      vMinY: viewBounds.minY,
      vMaxY: viewBounds.maxY,
      camYaw: this.projection.yaw,
      camPitch: this.projection.pitch,
    });
    if (waterKey === this.lastWaterLayerKey) {
      return;
    }
    this.lastWaterLayerKey = waterKey;
    this.waterDecalLayer.clear();

    for (const built of this.builtChunks.values()) {
      if (!IsometricRenderer.intersectsView(built.groundBounds, groundViewBounds)) {
        continue;
      }

      for (let i = 0; i < built.riverAnchors.length; i += 1) {
        const ra = built.riverAnchors[i]!;
        if (
          ra.x < groundViewBounds.minX ||
          ra.x > groundViewBounds.maxX ||
          ra.y < groundViewBounds.minY ||
          ra.y > groundViewBounds.maxY
        ) {
          continue;
        }
        drawAnimatedRiverFlowOverlay(
          this.waterDecalLayer,
          ra,
          this.waterTime,
          palette,
          weatherKind,
        );
      }

      for (let i = 0; i < built.puddles.length; i += 1) {
        const p = built.puddles[i]!;
        if (
          p.x < groundViewBounds.minX ||
          p.x > groundViewBounds.maxX ||
          p.y < groundViewBounds.minY ||
          p.y > groundViewBounds.maxY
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
            rp.x < groundViewBounds.minX ||
            rp.x > groundViewBounds.maxX ||
            rp.y < groundViewBounds.minY ||
            rp.y > groundViewBounds.maxY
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
        const wx = wp.overlay.parent ? wp.overlay.parent.x : wp.x;
        const wy = wp.overlay.parent ? wp.overlay.parent.y : wp.y;
        if (
          wx < viewBounds.minX ||
          wx > viewBounds.maxX ||
          wy < viewBounds.minY ||
          wy > viewBounds.maxY
        ) {
          continue;
        }
        renderAnimatedWaterPropOverlay(wp, this.waterTime, palette, weatherKind, this.projection);
      }
    }

    // World-space outdoor open-sky rain splash ripples (never on roofs or building interiors!)
    if (weatherKind === 'rain' || weatherKind === 'storm') {
      const isStorm = weatherKind === 'storm';
      const c0 = worldToTileFloat(viewBounds.minX, viewBounds.minY, this.projection);
      const c1 = worldToTileFloat(viewBounds.maxX, viewBounds.minY, this.projection);
      const c2 = worldToTileFloat(viewBounds.maxX, viewBounds.maxY, this.projection);
      const c3 = worldToTileFloat(viewBounds.minX, viewBounds.maxY, this.projection);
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
    const proj = this.projection;
    const zOverlayScale = Math.max(0.35, proj.zScale);
    const pos = tileToWorld(snapshot.player.x, snapshot.player.y, 0, proj);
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
      const playerAppearance = snapshot.player.appearance ?? PLAYER_APPEARANCE;
      const hasInjuries = snapshot.player.injuries.length > 0;
      updateArticulatedCharacter(
        this.playerCharState,
        playerAppearance,
        {
          facingAngle: snapshot.player.facingAngle,
          lookAngle: snapshot.player.lookAngle,
          stridePhase: snapshot.player.stridePhase,
          strideAmplitude: snapshot.player.strideAmplitude,
          bodyLean: snapshot.player.bodyLean,
          lateralLean: snapshot.player.lateralLean,
          speed: snapshot.player.speed,
          angularVelocity: snapshot.player.angularVelocity,
          idleBreathPhase: this.simEffectTime * 2.1,
          heightScale: playerAppearance.heightScale,
          shoulderScale: playerAppearance.shoulderScale,
          limpFactor: snapshot.player.limpFactor,
          isInjured: hasInjuries,
          ageYears: snapshot.clock.ageYears,
          gait: snapshot.player.gait,
          isSeated: playerPosture === 'seated',
          posture: playerPosture,
          hasUmbrella: isRaining && isPlayerOutdoors && snapshot.status === 'alive',
          hasShoppingBag: false,
          isDead: snapshot.status === 'dead',
          castShadowActive: castShadowActive && isPlayerOutdoors,
          speechMode: 'none',
          camYaw: proj.yaw,
          camPitch: proj.pitch,
        },
        {
          castShadowActive: castShadowActive && isPlayerOutdoors,
          equippedWeaponId: snapshot.player.equippedWeaponId,
          isSwinging: snapshot.player.attackSwingTimer > 0,
          ageYears: snapshot.clock.ageYears,
          wetness: isPlayerOutdoors ? snapshot.player.wetness : 0,
          hasInjuries,
        },
      );
    }

    this.playerContainer.position.set(pos.x, pos.y);
    this.playerContainer.zIndex = tileDepth(snapshot.player.x, snapshot.player.y, proj, 6);

    this.renderCar(snapshot, dtSeconds);

    this.playerOverlay.clear();
    const action = snapshot.player.activeAction;
    if (action && action.totalMinutes > 0) {
      const progress = 1 - action.remainingMinutes / action.totalMinutes;
      const barW = 34;
      const barH = 5;
      const bx = -barW / 2;
      const by = (playerPosture === 'lying' ? -38 : playerPosture === 'seated' ? -54 : -64) * zOverlayScale;
      this.playerOverlay.roundRect(bx, by, barW, barH, 2.5).fill({ color: 0x0f172a, alpha: 0.85 });
      this.playerOverlay
        .roundRect(bx + 1, by + 1, Math.max(2, (barW - 2) * progress), barH - 2, 2)
        .fill(0x38bdf8);
    }

    // Active random event NPC (articulated 360°, oriented dynamically toward player)
    const eventNpc = snapshot.activeEvent?.npc;
    if (eventNpc) {
      const npcPos = tileToWorld(eventNpc.tx, eventNpc.ty, 0, proj);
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
          strideAmplitude: 0,
          bodyLean: 0.12,
          lateralLean: 0,
          speed: 0,
          angularVelocity: 0,
          idleBreathPhase: this.simEffectTime * 2.4,
          heightScale: HOSTILE_NPC_APPEARANCE.heightScale,
          shoulderScale: HOSTILE_NPC_APPEARANCE.shoulderScale,
          gait: 'idle',
          isSeated: false,
          hasUmbrella: isRaining,
          hasShoppingBag: false,
          isDead: false,
          castShadowActive,
          speechMode: 'none',
          camYaw: proj.yaw,
          camPitch: proj.pitch,
        },
        { castShadowActive, ageYears: 34 },
      );

      const pulse = Math.sin(this.animTime * 8) * 2.5;
      this.npcContainer.visible = true;
      this.npcContainer.position.set(npcPos.x, npcPos.y);
      this.npcContainer.zIndex = tileDepth(eventNpc.tx, eventNpc.ty, proj, 6);

      const badgeY = -64 * zOverlayScale;
      this.npcOverlay.clear();
      this.npcOverlay
        .circle(0, badgeY + pulse, 8)
        .fill(0xef4444)
        .stroke({ color: 0xffffff, width: 1.5 });
      this.npcOverlay.rect(-1.2, badgeY - 4 + pulse, 2.4, 5).fill(0xffffff);
      this.npcOverlay.circle(0, badgeY + 3.5 + pulse, 1.3).fill(0xffffff);
    } else {
      this.npcContainer.visible = false;
    }

    this.renderResidentNpcs(snapshot, castShadowActive);
    this.renderTrafficVehicles(snapshot);
  }

  private renderResidentNpcs(snapshot: GameSnapshot, castShadowActive: boolean): void {
    const renderList: NpcSnapshot[] = snapshot.hospitalDoctor
      ? [
          ...snapshot.npcs,
          {
            id: snapshot.hospitalDoctor.id,
            personaId: snapshot.hospitalDoctor.id,
            name: snapshot.hospitalDoctor.name,
            age: 41,
            occupation: 'Médico Plantonista',
            profile: 'pragmatico',
            profileLabel: 'Hospital Saúde Vital',
            appearance: snapshot.hospitalDoctor.appearance,
            homeBuildingId: snapshot.player.currentBuildingId ?? '',
            homeDoorTile: {
              tx: Math.round(snapshot.hospitalDoctor.x),
              ty: Math.round(snapshot.hospitalDoctor.y),
            },
            x: snapshot.hospitalDoctor.x,
            y: snapshot.hospitalDoctor.y,
            tileX: Math.round(snapshot.hospitalDoctor.x),
            tileY: Math.round(snapshot.hospitalDoctor.y),
            facingX: Math.cos(snapshot.hospitalDoctor.facingAngle),
            facingY: Math.sin(snapshot.hospitalDoctor.facingAngle),
            facingDir: 'NE',
            vx: 0,
            vy: 0,
            speed: 0,
            facingAngle: snapshot.hospitalDoctor.facingAngle,
            angularVelocity: 0,
            lookAngle: snapshot.hospitalDoctor.facingAngle,
            gait: 'idle',
            stridePhase: 0,
            strideAmplitude: 0,
            bodyLean: 0,
            lateralLean: 0,
            activity: 'talking',
            isMoving: false,
            health: 100,
            combatState: 'calm',
          },
        ]
      : snapshot.npcs;

    this.lastNpcs = renderList;
    const activeIds = this.activeNpcIdsSet;
    activeIds.clear();
    const proj = this.projection;
    const zOverlayScale = Math.max(0.35, proj.zScale);
    const weatherKind: WeatherKind = snapshot.weather?.kind ?? 'clear';
    const isRaining = weatherKind === 'rain' || weatherKind === 'storm';
    const viewBounds = this.getViewBounds(120);

    // First pass: count on-screen NPCs for crowd-aware label LOD
    let visibleOnScreenCount = 0;
    for (let i = 0; i < renderList.length; i += 1) {
      const npc = renderList[i]!;
      if (npc.activity === 'at_home') continue;
      const pos = tileToWorld(npc.x, npc.y, 0, proj);
      if (
        pos.x >= viewBounds.minX &&
        pos.x <= viewBounds.maxX &&
        pos.y >= viewBounds.minY &&
        pos.y <= viewBounds.maxY
      ) {
        visibleOnScreenCount += 1;
      }
    }
    const showLabels = shouldShowNpcNameLabel(this.zoom, visibleOnScreenCount);

    for (let i = 0; i < renderList.length; i += 1) {
      const npc = renderList[i]!;
      activeIds.add(npc.id);
      let visual = this.residentVisuals.get(npc.id);

      const pos = tileToWorld(npc.x, npc.y, 0, proj);
      const inView =
        npc.activity !== 'at_home' &&
        pos.x >= viewBounds.minX &&
        pos.x <= viewBounds.maxX &&
        pos.y >= viewBounds.minY &&
        pos.y <= viewBounds.maxY;

      if (!inView) {
        if (visual) {
          visual.container.visible = false;
        }
        continue;
      }

      if (!visual) {
        const firstName = npc.name.split(' ')[0] ?? npc.name;
        const appearance: CharacterAppearance = deriveNpcCharacterAppearance(
          npc.personaId,
          npc.appearance,
          npc.age,
        );
        visual = acquirePooledVisual(this.residentVisualPool, () => {
          const container = new Container();
          const body = new Graphics();
          const label = new Text({ text: firstName, style: PROP_LABEL_STYLE });
          label.anchor.set(0.5, 1);
          container.addChild(body, label);
          this.depthLayer.addChild(container);
          return {
            container,
            body,
            label,
            appearance,
            characterState: { graphics: body, lastPoseKey: '' },
          };
        });
        if (visual.label.text !== firstName) {
          visual.label.text = firstName;
        }
        visual.appearance = appearance;
        visual.characterState.lastPoseKey = '';
        this.residentVisuals.set(npc.id, visual);
      }

      const isIncapacitated = npc.combatState === 'incapacitated';
      const isSitting = !isIncapacitated && (npc.activity === 'sitting' || npc.gait === 'seated');
      const hasUmbrella = isRaining && npc.activity !== 'at_home' && !isIncapacitated;
      const speechMode =
        isIncapacitated
          ? 'none'
          : npc.activity === 'talking'
            ? 'talking'
            : npc.activity === 'plaza_social'
              ? 'plaza_social'
              : 'none';

      visual.label.visible = showLabels || npc.activity === 'talking';
      if (visual.label.visible) {
        visual.label.position.set(0, (isSitting ? -46 : hasUmbrella ? -62 : -53) * zOverlayScale);
      }
      updateArticulatedCharacter(
        visual.characterState,
        visual.appearance,
        {
          facingAngle: npc.facingAngle,
          lookAngle: npc.lookAngle,
          stridePhase: npc.stridePhase,
          strideAmplitude: npc.strideAmplitude,
          bodyLean: npc.bodyLean,
          lateralLean: npc.lateralLean,
          speed: npc.speed,
          angularVelocity: npc.angularVelocity,
          idleBreathPhase: this.simEffectTime * 2.1 + (npc.homeDoorTile.tx * 1.7 + npc.homeDoorTile.ty * 2.3),
          heightScale: visual.appearance.heightScale,
          shoulderScale: visual.appearance.shoulderScale,
          ageYears: npc.age,
          gait: npc.gait,
          isSeated: isSitting,
          posture: isIncapacitated ? 'lying' : isSitting ? 'seated' : 'standing',
          hasUmbrella,
          hasShoppingBag: npc.activity === 'visiting_shop' && !isIncapacitated,
          isDead: false,
          castShadowActive,
          speechMode,
          socialBobPhase:
            speechMode === 'plaza_social' ? this.simEffectTime * 3.2 + (npc.tileX + npc.tileY) : 0,
          camYaw: proj.yaw,
          camPitch: proj.pitch,
        },
        {
          castShadowActive,
          socialCue: npc.socialCue,
          ageYears: npc.age,
          wetness: isRaining ? 55 : 0,
          hasInjuries: npc.health < 75,
        },
      );

      visual.container.position.set(pos.x, pos.y);
      visual.container.zIndex = tileDepth(npc.x, npc.y, proj, 6);
      visual.container.visible = true;
    }

    for (const [id, visual] of this.residentVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.residentVisuals.delete(id);
        visual.container.visible = false;
        visual.characterState.lastPoseKey = '';
        releasePooledVisual(this.residentVisualPool, visual, RESIDENT_VISUAL_POOL_CAP, (item) => {
          this.depthLayer.removeChild(item.container);
          item.container.destroy({ children: true });
        });
      }
    }
  }

  private renderTrafficVehicles(snapshot: GameSnapshot): void {
    const vehicles = snapshot.trafficVehicles ?? [];
    const activeIds = this.activeTrafficIdsSet;
    activeIds.clear();
    const proj = this.projection;
    const viewBounds = this.getViewBounds(160);

    for (let i = 0; i < vehicles.length; i += 1) {
      const tv = vehicles[i]!;
      activeIds.add(tv.id);
      let visual = this.trafficCarVisuals.get(tv.id);

      const pos = tileToWorld(tv.x, tv.y, 0, proj);
      const inView =
        pos.x >= viewBounds.minX &&
        pos.x <= viewBounds.maxX &&
        pos.y >= viewBounds.minY &&
        pos.y <= viewBounds.maxY;

      if (!inView) {
        if (visual) {
          visual.container.visible = false;
        }
        continue;
      }

      if (!visual) {
        visual = acquirePooledVisual(this.trafficCarVisualPool, () => {
          const container = new Container();
          const graphics = new Graphics();
          container.addChild(graphics);
          this.depthLayer.addChild(container);
          return { container, graphics, lastRenderKey: '' };
        });
        visual.lastRenderKey = '';
        this.trafficCarVisuals.set(tv.id, visual);
      }

      const driverHash = hashDriverAppearance(tv.driverAppearance);
      const renderKey = computeVehicleRenderKey({
        kind: tv.kind,
        baseColor: tv.color,
        heading: tv.heading,
        steeringAngle: tv.steeringAngle,
        wheelSpinPhase: tv.wheelSpinPhase,
        pitch: tv.pitch,
        roll: tv.roll,
        idleJitterZ: 0,
        headlightsOn: tv.headlightsOn,
        brakeLightsOn: tv.brakeLightsOn,
        reverseLightsOn: false,
        camYaw: proj.yaw,
        camPitch: proj.pitch,
        hasDriver: true,
        driverHash,
      });

      if (visual.lastRenderKey !== renderKey) {
        visual.lastRenderKey = renderKey;
        visual.graphics.clear();
        renderVehicle3D(visual.graphics, {
          kind: tv.kind,
          heading: tv.heading,
          baseColor: tv.color,
          steeringAngle: tv.steeringAngle,
          wheelSpinPhase: tv.wheelSpinPhase,
          pitch: tv.pitch,
          roll: tv.roll,
          idleJitterZ: 0,
          headlightsOn: tv.headlightsOn,
          brakeLightsOn: tv.brakeLightsOn,
          reverseLightsOn: false,
          camYaw: proj.yaw,
          camPitch: proj.pitch,
          driver: tv.driverAppearance,
        });
      }

      visual.container.position.set(pos.x, pos.y);
      visual.container.zIndex = tileDepth(tv.x, tv.y, proj, 6.08);
      visual.container.visible = true;
    }

    for (const [id, visual] of this.trafficCarVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.trafficCarVisuals.delete(id);
        visual.container.visible = false;
        visual.lastRenderKey = '';
        releasePooledVisual(this.trafficCarVisualPool, visual, TRAFFIC_VISUAL_POOL_CAP, (item) => {
          this.depthLayer.removeChild(item.container);
          item.container.destroy({ children: true });
        });
      }
    }
  }

  private updateCamera(snapshot: GameSnapshot, dtSeconds: number): void {
    const viewW = this.app.screen.width;
    const viewH = this.app.screen.height;
    const clampedDt = Math.max(0, Math.min(dtSeconds, 0.25));

    if (!this.camInitialized) {
      this.camTx = snapshot.player.x;
      this.camTy = snapshot.player.y;
      this.camInitialized = true;
    } else if (this.followPlayer) {
      const camAlpha = 1 - Math.exp(-8 * clampedDt);
      this.camTx += (snapshot.player.x - this.camTx) * camAlpha;
      this.camTy += (snapshot.player.y - this.camTy) * camAlpha;
    }

    // Smooth shortest-arc yaw and clamped pitch damping
    const angleAlpha = 1 - Math.exp(-12 * clampedDt);
    const dYaw = shortestAngleDelta(this.yaw, this.targetYaw);
    const dPitch = this.targetPitch - this.pitch;
    let anglesChanged = false;

    if (Math.abs(dYaw) > 1e-4) {
      this.yaw = normalizeYaw(this.yaw + dYaw * angleAlpha);
      anglesChanged = true;
    } else if (this.yaw !== this.targetYaw) {
      this.yaw = this.targetYaw;
      anglesChanged = true;
    }

    if (Math.abs(dPitch) > 1e-4) {
      this.pitch = clampPitch(this.pitch + dPitch * angleAlpha);
      anglesChanged = true;
    } else if (this.pitch !== this.targetPitch) {
      this.pitch = this.targetPitch;
      anglesChanged = true;
    }

    if (anglesChanged) {
      this.syncProjection();
      const settled = this.yaw === this.targetYaw && this.pitch === this.targetPitch;
      const forceNotify =
        settled && (this.lastNotifiedYaw !== this.yaw || this.lastNotifiedPitch !== this.pitch);
      this.notifyCameraChangeIfNeeded(forceNotify);
    }

    // O(1) GPU ground-plane affine transform
    this.groundPlaneOuter.scale.set(1, this.projection.sinPitch);
    this.groundPlaneRotate.rotation = this.projection.deltaYaw;
    this.groundPlaneInner.scale.set(1, 2);

    const camWorld = tileToWorld(this.camTx, this.camTy, 0, this.projection);
    const camOffX = Math.round(viewW / 2 - camWorld.x * this.zoom);
    const camOffY = Math.round(viewH / 2 - camWorld.y * this.zoom);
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
    const proj = this.projection;
    const pitchRatio = proj.sinPitch * 2;
    const zScale = proj.zScale;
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
            // Pitch-scaled warm ground pool spilling onto sidewalk and asphalt
            this.lightPool.emit(
              tex.light_radial_soft,
              sl.x,
              sl.y,
              210,
              105 * pitchRatio,
              0xf59e0b,
              0.34 * e,
            );
            this.lightPool.emit(
              tex.light_radial_soft,
              sl.x,
              sl.y,
              96,
              48 * pitchRatio,
              0xfde68a,
              0.26 * e,
            );
            // Soft downward volumetric light cone (linear in pitch zScale)
            if (zScale > 0.08) {
              this.lightPool.emit(
                tex.light_cone_down,
                sl.headX,
                sl.headY,
                78,
                computeLightConeHeight(sl.y, sl.headY, zScale, 'streetlamp'),
                0xfef08a,
                0.20 * e * Math.min(1, zScale),
                0.5,
                0.04,
              );
            }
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
                sl.y + 4 * pitchRatio,
                42,
                104 * pitchRatio,
                0xf59e0b,
                0.34 * wetStrength * e * shimmer,
                0.5,
                0.08,
              );
            }
          } else {
            this.lightPool.emit(
              tex.light_radial_soft,
              sl.x,
              sl.y,
              140,
              70 * pitchRatio,
              0xfb923c,
              0.30 * e,
            );
            this.lightPool.emit(
              tex.light_radial_soft,
              sl.x,
              sl.y,
              68,
              34 * pitchRatio,
              0xfef3c7,
              0.24 * e,
            );
            if (zScale > 0.08) {
              this.lightPool.emit(
                tex.light_cone_down,
                sl.headX,
                sl.headY,
                52,
                computeLightConeHeight(sl.y, sl.headY, zScale, 'lantern_post'),
                0xfef3c7,
                0.17 * e * Math.min(1, zScale),
                0.5,
                0.04,
              );
            }
            this.lightPool.emit(tex.light_radial_soft, sl.headX, sl.headY, 20, 20, 0xfef3c7, 0.44 * e);
            if (
              wetStrength > 0.02 &&
              (this.getOutdoorTileFlags(sl.tx, sl.ty) & OUTDOOR_WET_PAVED) !== 0
            ) {
              const shimmer = 0.86 + 0.14 * Math.sin(this.waterTime * 2.9 + sl.tx + sl.ty * 0.6);
              this.wetReflectionPool.emit(
                tex.light_wet_reflection,
                sl.x,
                sl.y + 4 * pitchRatio,
                32,
                82 * pitchRatio,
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

      // 2. Exterior lit building windows (4-sided camera-facing + crisp pane quad + pitch-scaled spill + wet reflection)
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
          if (!isNormalFacingCamera(wl.outNx, wl.outNy, proj, 0.05)) {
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
            if (zScale > 0.05) {
              paneG.poly(wl.panePoly).fill({ color: 0xf59e0b, alpha: 0.14 * e });
            }
          } else {
            const winTint = wl.isCommercial ? 0xffe4a3 : 0xffc86b;
            if (zScale > 0.05) {
              paneG.poly(wl.panePoly).fill({ color: winTint, alpha: 0.48 * e });
              const paneCx = (wl.panePoly[0]! + wl.panePoly[4]!) * 0.5;
              const paneCy = (wl.panePoly[1]! + wl.panePoly[5]!) * 0.5;
              this.lightPool.emit(
                tex.light_radial_soft,
                paneCx,
                paneCy,
                26,
                20 * Math.max(0.35, zScale),
                winTint,
                0.20 * e,
              );
            }
            this.lightPool.emit(
              tex.light_window_spill,
              wl.spillX,
              wl.spillY,
              76,
              38 * pitchRatio,
              0xf59e0b,
              0.27 * e,
            );
            const outdoorTx = wl.tx + (wl.outNx < 0 ? -1 : 0);
            const outdoorTy = wl.ty + (wl.outNy < 0 ? -1 : 0);
            if (
              wetStrength > 0.02 &&
              (this.getOutdoorTileFlags(outdoorTx, outdoorTy) & OUTDOOR_WET_PAVED) !== 0
            ) {
              const shimmer = 0.86 + 0.14 * Math.sin(this.waterTime * 3.0 + wl.lateNightHash);
              const midTx = (wl.side === 'west' ? wl.tx - 0.5 : wl.tx) + wl.outNx * 0.42;
              const midTy = (wl.side === 'north' ? wl.ty - 0.5 : wl.ty) + wl.outNy * 0.42;
              const gp = tileToWorld(midTx, midTy, 0, proj);
              this.wetReflectionPool.emit(
                tex.light_wet_reflection,
                gp.x,
                gp.y + 3 * pitchRatio,
                28,
                64 * pitchRatio,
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
              const gp = tileToWorld(sg.signTx, sg.signTy, 0, proj);
              this.wetReflectionPool.emit(
                tex.light_wet_reflection,
                gp.x,
                gp.y,
                40,
                78 * pitchRatio,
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
          this.lightPool.emit(
            tex.light_radial_soft,
            kl.x + 4,
            kl.y + 6,
            62,
            32 * pitchRatio,
            kl.color,
            0.2 * e,
          );
          if (
            wetStrength > 0.02 &&
            (this.getOutdoorTileFlags(kl.tx, kl.ty) & OUTDOOR_WET_PAVED) !== 0
          ) {
            this.wetReflectionPool.emit(
              tex.light_wet_reflection,
              kl.x + 4,
              kl.y + 10 * pitchRatio,
              24,
              54 * pitchRatio,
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
          this.lightPool.emit(
            tex.light_radial_soft,
            tl.x,
            tl.y,
            74,
            37 * pitchRatio,
            color,
            0.14 * e,
          );
          if (
            wetStrength > 0.02 &&
            (this.getOutdoorTileFlags(tl.tx, tl.ty) & OUTDOOR_WET_PAVED) !== 0
          ) {
            this.wetReflectionPool.emit(
              tex.light_wet_reflection,
              tl.x,
              tl.y + 4 * pitchRatio,
              26,
              64 * pitchRatio,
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
              const p = tileToWorld(item.prop.tx, item.prop.ty, 6, proj);
              const mult = isIndividuallyActive && isRoomLit ? 1.18 : 1.0;
              this.lightPool.emit(
                tex.light_radial_soft,
                p.x,
                p.y,
                136,
                68 * pitchRatio,
                0xf59e0b,
                Math.min(0.42, 0.22 * indoorBoost * mult),
              );
              this.lightPool.emit(
                tex.light_radial_soft,
                p.x,
                p.y,
                54,
                27 * pitchRatio,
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
            const p = tileToWorld(item.prop.tx, item.prop.ty, 12, proj);
            this.lightPool.emit(
              tex.light_radial_soft,
              p.x,
              p.y,
              104,
              52 * pitchRatio,
              0x38bdf8,
              0.24 * flicker * indoorBoost,
            );
            this.lightPool.emit(
              tex.light_radial_soft,
              p.x,
              p.y,
              44,
              24 * pitchRatio,
              0xe0f2fe,
              0.3 * flicker * indoorBoost,
            );
          } else if (item.prop.kind === 'stove' && isIndividuallyActive) {
            const seedPhase = hash01(item.prop.tx, item.prop.ty, 0x4150504c) * Math.PI * 2;
            const pulse = 0.78 + 0.22 * Math.sin(this.simEffectTime * 5.2 + seedPhase);
            const p = tileToWorld(item.prop.tx, item.prop.ty, 14, proj);
            this.lightPool.emit(
              tex.light_radial_soft,
              p.x,
              p.y,
              72,
              36 * pitchRatio,
              0xf97316,
              0.22 * pulse * indoorBoost,
            );
          } else if (item.prop.kind === 'coffee_machine' && isIndividuallyActive) {
            const p = tileToWorld(item.prop.tx, item.prop.ty, 14, proj);
            this.lightPool.emit(
              tex.light_radial_soft,
              p.x,
              p.y,
              34,
              18 * pitchRatio,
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
              const fp = tileToWorld(entry.tx, entry.ty, 0, proj);
              this.lightPool.emit(
                tex.light_radial_soft,
                fp.x,
                fp.y,
                74,
                37 * pitchRatio,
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
      const carPos = tileToWorld(car.x, car.y, 0, proj);
      const anchors = getPlayerCarLightAnchors(
        car,
        carPos.x,
        carPos.y,
        this.lastCarIdleJitterZ,
        proj.yaw,
        proj.pitch,
      );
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
          const gp = tileToWorld(
            car.x + Math.cos(car.heading) * 0.9,
            car.y + Math.sin(car.heading) * 0.9,
            0,
            proj,
          );
          this.wetReflectionPool.emit(
            tex.light_wet_reflection,
            gp.x,
            gp.y,
            44,
            72 * pitchRatio,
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
          const gp = tileToWorld(
            car.x - Math.cos(car.heading) * 0.9,
            car.y - Math.sin(car.heading) * 0.9,
            0,
            proj,
          );
          this.wetReflectionPool.emit(
            tex.light_wet_reflection,
            gp.x,
            gp.y,
            34,
            58 * pitchRatio,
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

    // On-screen NPC traffic vehicle headlights & taillights via zero-alloc lightPool
    const trafficVehicles = snapshot.trafficVehicles ?? [];
    for (let i = 0; i < trafficVehicles.length; i += 1) {
      const tv = trafficVehicles[i]!;
      const tvHeadlightStrength = tv.headlightsOn
        ? Math.max(0.45, Math.min(1, 0.45 + ambientGrade.nightFactor * 0.55))
        : 0;
      const tvTailStrength = Math.max(tvHeadlightStrength, tv.brakeLightsOn ? 0.85 : 0);
      if (tvHeadlightStrength <= 0.04 && tvTailStrength <= 0.04) {
        continue;
      }
      const tvPos = tileToWorld(tv.x, tv.y, 0, proj);
      if (
        tvPos.x < viewBounds.minX - 140 ||
        tvPos.x > viewBounds.maxX + 140 ||
        tvPos.y < viewBounds.minY - 140 ||
        tvPos.y > viewBounds.maxY + 140
      ) {
        continue;
      }
      const tvAnchors = getVehicleLightAnchors(
        tv.kind,
        tv.heading,
        tv.pitch,
        tv.roll,
        tvPos.x,
        tvPos.y,
        0,
        proj.yaw,
        proj.pitch,
      );
      if (tvHeadlightStrength > 0.04) {
        const [hl1, hl2] = tvAnchors.headlights;
        const beamAngle = tvAnchors.beamAngle;
        this.lightPool.emit(
          tex.light_headlight_beam,
          hl1[0],
          hl1[1],
          104,
          48,
          0xfef9c3,
          0.36 * tvHeadlightStrength,
          0.04,
          0.5,
          beamAngle,
        );
        this.lightPool.emit(
          tex.light_headlight_beam,
          hl2[0],
          hl2[1],
          104,
          48,
          0xfef9c3,
          0.36 * tvHeadlightStrength,
          0.04,
          0.5,
          beamAngle,
        );
        this.lightPool.emit(tex.light_radial_soft, hl1[0], hl1[1], 18, 18, 0xfffbeb, 0.40 * tvHeadlightStrength);
        this.lightPool.emit(tex.light_radial_soft, hl2[0], hl2[1], 18, 18, 0xfffbeb, 0.40 * tvHeadlightStrength);
      }
      if (tvTailStrength > 0.04) {
        const [tl1, tl2] = tvAnchors.taillights;
        const tailColor = tv.brakeLightsOn ? 0xff1f4b : 0xef4444;
        const tailSize = tv.brakeLightsOn ? 24 : 16;
        const tailAlpha = tv.brakeLightsOn ? 0.42 : 0.22 * tvTailStrength;
        this.lightPool.emit(tex.light_radial_soft, tl1[0], tl1[1], tailSize, tailSize, tailColor, tailAlpha);
        this.lightPool.emit(tex.light_radial_soft, tl2[0], tl2[1], tailSize, tailSize, tailColor, tailAlpha);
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
              const pos = tileToWorld(tx, ty, 0, proj);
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
                26 * pitchRatio,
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
    const weatherKind: WeatherKind = snapshot.weather?.kind ?? 'clear';

    // INV-SIM-01: rain animation pauses cleanly when speed === 0 or player is dead
    if (
      (weatherKind === 'rain' || weatherKind === 'storm') &&
      snapshot.speed > 0 &&
      snapshot.status === 'alive'
    ) {
      this.weatherTime += dtSeconds * Math.min(snapshot.speed, 2);
    }

    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const isIndoors = snapshot.visibility.currentBuildingId !== null;
    const weatherKey = computeWeatherOverlayDirtyKey(
      weatherKind,
      this.weatherTime,
      w,
      h,
      isIndoors,
    );
    if (weatherKey === this.lastWeatherLayerKey) {
      return;
    }
    this.lastWeatherLayerKey = weatherKey;
    g.clear();

    if (weatherKind !== 'rain' && weatherKind !== 'storm') {
      return;
    }

    const isStorm = weatherKind === 'storm';
    const indoorDim = isIndoors ? 0.42 : 1.0;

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

    // Dramatic deterministic double-flicker storm lightning flash + upper-sky fork glow
    if (isStorm) {
      const weatherIntensity = snapshot.weather?.intensity ?? 1;
      const flashAlpha = computeStormLightningFlash(
        this.weatherTime,
        weatherKind,
        weatherIntensity,
        isIndoors,
      );
      if (flashAlpha > 0.005) {
        g.rect(0, 0, w, h).fill({ color: 0xe0f2fe, alpha: flashAlpha });
        if (!isIndoors && flashAlpha > 0.14) {
          const strikeIdx = Math.floor(this.weatherTime / 11.4);
          const bx = (0.18 + hash01(strikeIdx, 7, 0x4c544e47) * 0.64) * w;
          g.moveTo(bx, 0)
            .lineTo(bx - 16, h * 0.12)
            .lineTo(bx + 12, h * 0.22)
            .lineTo(bx - 10, h * 0.36)
            .stroke({ color: 0xf8fafc, width: 2.2, alpha: Math.min(0.65, flashAlpha * 2.2) });
        }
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
    const exact = worldToTileFloat(wx, wy, this.projection);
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
    if (
      !shouldAllowSinglePointerSteer(
        this.activePointers.size,
        this.hadMultiTouch,
        this.isOrbitDragging,
        this.mapNavigationMode,
      ) ||
      !this.holdClientPos
    ) {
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

  private getCurrentTwoFingerState(): TwoFingerState | null {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) {
      return null;
    }
    return {
      p0: { x: pts[0]!.x, y: pts[0]!.y },
      p1: { x: pts[1]!.x, y: pts[1]!.y },
    };
  }

  private readonly handleContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private readonly handlePointerDown = (e: PointerEvent) => {
    try {
      this.app.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic or already-cancelled pointers on mobile browsers
    }

    // Desktop orbit drag: Right-click (2), Middle-click (1), or Alt + Left-click (0)
    if (
      e.pointerType === 'mouse' &&
      (e.button === 2 || e.button === 1 || (e.button === 0 && e.altKey))
    ) {
      if (this.activePointers.delete(e.pointerId) && this.activePointers.size === 0) {
        this.dragStart = null;
        this.lastPanPoint = null;
        this.lastSteerTile = null;
        this.dragMoved = false;
        this.hadMultiTouch = false;
      }
      this.isOrbitDragging = true;
      this.orbitPointerId = e.pointerId;
      this.lastOrbitPoint = { x: e.clientX, y: e.clientY };
      this.isSteering = false;
      this.holdClientPos = null;
      return;
    }

    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.hadMultiTouch = nextHadMultiTouchState(this.hadMultiTouch, this.activePointers.size);

    if (this.activePointers.size === 1) {
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.lastPanPoint = { x: e.clientX, y: e.clientY };
      this.holdClientPos = { x: e.clientX, y: e.clientY };
      this.holdElapsed = 0;
      this.dragMoved = false;
      this.isSteering = false;
      this.lastSteerTile = null;
      this.lastTwoFinger = null;
      this.twoFingerMemory = createTwoFingerMemory();
    } else if (this.activePointers.size >= 2) {
      this.dragMoved = true;
      this.isSteering = false;
      this.holdClientPos = null;
      this.lastSteerTile = null;
      this.lastTwoFinger = this.getCurrentTwoFingerState();
      this.twoFingerMemory = createTwoFingerMemory();
    }
  };

  private readonly handlePointerMove = (e: PointerEvent) => {
    if (this.isOrbitDragging && e.pointerId === this.orbitPointerId) {
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        this.isOrbitDragging = false;
        this.orbitPointerId = null;
        this.lastOrbitPoint = null;
        return;
      }
      if (this.lastOrbitPoint) {
        const dx = e.clientX - this.lastOrbitPoint.x;
        const dy = e.clientY - this.lastOrbitPoint.y;
        this.rotateCameraBy(dx * 0.007, dy * 0.005, true);
        this.lastOrbitPoint = { x: e.clientX, y: e.clientY };
      }
      return;
    }

    if (!this.activePointers.has(e.pointerId)) {
      return;
    }
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      this.activePointers.delete(e.pointerId);
      this.hadMultiTouch = nextHadMultiTouchState(this.hadMultiTouch, this.activePointers.size);
      if (this.activePointers.size === 0) {
        this.dragStart = null;
        this.lastPanPoint = null;
        this.holdClientPos = null;
        this.holdElapsed = 0;
        this.isSteering = false;
        this.lastSteerTile = null;
        this.dragMoved = false;
      }
      return;
    }
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 2) {
      const curr = this.getCurrentTwoFingerState();
      if (curr && this.lastTwoFinger) {
        const res = computeTwoFingerDelta(this.lastTwoFinger, curr, this.twoFingerMemory);
        this.twoFingerMemory = res.memory;
        if (res.zoomFactor !== 1) {
          this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * res.zoomFactor));
        }
        if (res.deltaYaw !== 0 || res.deltaPitch !== 0) {
          this.rotateCameraBy(res.deltaYaw, res.deltaPitch, true);
        }
      }
      this.lastTwoFinger = curr;
      return;
    }

    if (this.activePointers.size === 1 && this.dragStart && this.lastPanPoint) {
      const totalDist = Math.hypot(e.clientX - this.dragStart.x, e.clientY - this.dragStart.y);

      if (this.mapNavigationMode) {
        this.holdClientPos = { x: e.clientX, y: e.clientY };
        if (totalDist > TAP_THRESHOLD_PX) {
          this.dragMoved = true;
          this.followPlayer = false;
        }
        if (this.dragMoved) {
          const dx = e.clientX - this.lastPanPoint.x;
          const dy = e.clientY - this.lastPanPoint.y;
          const tileDelta = screenDeltaToTileDelta(dx / this.zoom, dy / this.zoom, this.projection);
          this.camTx = Math.max(-2, Math.min(WORLD_SIZE_TILES + 2, this.camTx - tileDelta.dTx));
          this.camTy = Math.max(-2, Math.min(WORLD_SIZE_TILES + 2, this.camTy - tileDelta.dTy));
        }
      } else if (
        shouldAllowSinglePointerSteer(
          this.activePointers.size,
          this.hadMultiTouch,
          this.isOrbitDragging,
          this.mapNavigationMode,
        )
      ) {
        this.holdClientPos = { x: e.clientX, y: e.clientY };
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

    const proj = this.projection;
    const zScale = proj.zScale;
    const topReach = Math.max(18, 54 * zScale);
    const botReach = Math.max(18, 12 * zScale + 6);

    let closest: NpcSnapshot | null = null;
    let bestDist = Infinity;

    for (const npc of this.lastNpcs) {
      const pos = tileToWorld(npc.x, npc.y, 0, proj);
      const dx = Math.abs(wx - pos.x);
      if (dx <= 22 && wy >= pos.y - topReach && wy <= pos.y + botReach) {
        const centerY =
          npc.activity === 'sitting' ? pos.y - 16 * zScale : pos.y - 22 * zScale;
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
    // INV-SIM-01: skip foliage sway & flag redraws when paused (simEffectTime unchanged)
    if (this.simEffectTime === this.lastWindTime) {
      return;
    }
    this.lastWindTime = this.simEffectTime;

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
        const px = p.target.x;
        const py = p.target.y;
        if (
          px < viewBounds.minX ||
          px > viewBounds.maxX ||
          py < viewBounds.minY ||
          py > viewBounds.maxY
        ) {
          continue;
        }
        p.target.skew.x = Math.sin(this.simEffectTime * freq + p.phase) * amp * p.strength;
      }
      const flagKey = `${Math.round(this.simEffectTime * 30)}|${weatherKind}|${Math.round(this.projection.yaw * 180)}|${Math.round(this.projection.pitch * 180)}`;
      for (let r = 0; r < built.roofs.length; r += 1) {
        const flags = built.roofs[r]!.flags;
        for (let i = 0; i < flags.length; i += 1) {
          const f = flags[i]!;
          const fx = f.x + (f.graphics.parent?.x ?? 0);
          const fy = f.y + (f.graphics.parent?.y ?? 0);
          if (
            fx < viewBounds.minX ||
            fx > viewBounds.maxX ||
            fy < viewBounds.minY ||
            fy > viewBounds.maxY
          ) {
            continue;
          }
          if (f.lastFlagKey === flagKey) {
            continue;
          }
          f.lastFlagKey = flagKey;
          drawRooftopFlag(f.graphics, f.x, f.y, this.simEffectTime, windScale, f.phase, this.projection);
        }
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
    const proj = this.projection;
    const zOverlayScale = Math.max(0.35, proj.zScale);
    const events = snapshot.worldFeedbackEvents ?? [];
    if (this.seenFeedbackIds.size > 64) {
      pruneSeenFeedbackIds(
        this.seenFeedbackIds,
        events.map((ev) => ev.id),
        64,
      );
    }
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i]!;
      const key = String(ev.id);
      if (this.seenFeedbackIds.has(key)) {
        continue;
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

      let overlapCount = 0;
      for (let s = 0; s < this.feedbackPool.length; s += 1) {
        const other = this.feedbackPool[s]!;
        if (
          other.active &&
          other !== target &&
          Math.hypot(other.tx - ev.x, other.ty - ev.y) < 0.8 &&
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

      const pos = tileToWorld(ev.x, ev.y, 0, proj);
      target.active = true;
      target.tx = ev.x;
      target.ty = ev.y;
      target.overlapOffsetY = overlapCount * 14;
      target.age = 0;
      target.duration = 1.45;
      target.risePx = 28;
      target.text.text = ev.text;
      target.text.style.fill = color;
      target.text.position.set(pos.x, pos.y - 44 * zOverlayScale - target.overlapOffsetY);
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
      const pos = tileToWorld(slot.tx, slot.ty, 0, proj);
      slot.text.position.set(
        pos.x,
        pos.y - 44 * zOverlayScale - slot.overlapOffsetY - easeOut * slot.risePx,
      );
      const scale = t < 0.14 ? 0.78 + (t / 0.14) * 0.28 : 1.06 - Math.min(0.06, (t - 0.14) * 0.2);
      slot.text.scale.set(scale);
      slot.text.alpha = t < 0.12 ? t / 0.12 : t > 0.72 ? (1 - t) / 0.28 : 1.0;
    }
  }

  private renderCar(snapshot: GameSnapshot, dtSeconds: number): void {
    const car = snapshot.car;
    const proj = this.projection;
    const pos = tileToWorld(car.x, car.y, 0, proj);
    this.lastCarPos = { x: pos.x, y: pos.y, inCar: car.inCar };
    this.carContainer.position.set(pos.x, pos.y);
    this.carContainer.zIndex = tileDepth(car.x, car.y, proj, 6.05);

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
    const app = snapshot.player.appearance ?? PLAYER_APPEARANCE;
    renderPlayerCar3D(this.carGraphics, car, {
      headlightsOn,
      idleJitterZ,
      camYaw: proj.yaw,
      camPitch: proj.pitch,
      driver: car.inCar
        ? {
            skinHex: app.skinHex,
            hairHex: app.hairHex,
            shirtHex: app.shirtHex,
            jacketHex: app.jacketHex,
            hairStyle: app.hairStyle,
            glasses: app.glasses,
          }
        : null,
    });

    const hornTimer = car.hornTimer ?? 0;
    if (hornTimer > 0) {
      this.lastHornMaxTimer = Math.max(this.lastHornMaxTimer, hornTimer);
      drawCarHornRipple(this.carHornOverlay, hornTimer, this.lastHornMaxTimer, car.heading, proj);
      this.hornOverlayHasContent = true;
    } else {
      this.lastHornMaxTimer = 0;
      if (this.hornOverlayHasContent) {
        this.carHornOverlay.clear();
        this.hornOverlayHasContent = false;
      }
    }

    this.vehicleEffects.update(snapshot, dtSeconds, proj);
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
    const hitOffsetY = 8 * this.projection.zScale;
    const hitRadius = 28;
    return Math.hypot(wx - this.lastCarPos.x, wy - (this.lastCarPos.y - hitOffsetY)) <= hitRadius;
  }

  private readonly handlePointerUp = (e: PointerEvent) => {
    if (e.type === 'lostpointercapture' && e.pointerType === 'mouse' && e.buttons !== 0) {
      return;
    }
    if (this.isOrbitDragging && e.pointerId === this.orbitPointerId) {
      this.isOrbitDragging = false;
      this.orbitPointerId = null;
      this.lastOrbitPoint = null;
      return;
    }

    const wasTracked = this.activePointers.has(e.pointerId);
    if (!wasTracked) {
      return;
    }

    const wasSingleTap =
      e.type === 'pointerup' &&
      this.activePointers.size === 1 &&
      !this.hadMultiTouch &&
      !this.dragMoved &&
      !this.isSteering;
    this.activePointers.delete(e.pointerId);
    this.hadMultiTouch = nextHadMultiTouchState(this.hadMultiTouch, this.activePointers.size);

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
      this.lastTwoFinger = null;
      this.twoFingerMemory = createTwoFingerMemory();
      this.dragMoved = false;
      this.hadMultiTouch = false;
    } else if (this.activePointers.size === 1) {
      const remaining = Array.from(this.activePointers.values())[0]!;
      this.dragStart = { ...remaining };
      this.lastPanPoint = { ...remaining };
      this.holdClientPos = null;
      this.holdElapsed = 0;
      this.isSteering = false;
      this.lastSteerTile = null;
      this.lastTwoFinger = null;
      this.twoFingerMemory = createTwoFingerMemory();
    } else if (this.activePointers.size === 2) {
      this.lastTwoFinger = this.getCurrentTwoFingerState();
      this.twoFingerMemory = createTwoFingerMemory();
    }
  };

  private readonly handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
  };

  private readonly handleWindowBlur = () => {
    this.isOrbitDragging = false;
    this.orbitPointerId = null;
    this.lastOrbitPoint = null;
    this.activePointers.clear();
    this.hadMultiTouch = false;
    this.dragStart = null;
    this.lastPanPoint = null;
    this.holdClientPos = null;
    this.holdElapsed = 0;
    this.isSteering = false;
    this.lastSteerTile = null;
    this.lastTwoFinger = null;
    this.twoFingerMemory = createTwoFingerMemory();
    this.dragMoved = false;
  };

  private bindInputEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('pointercancel', this.handlePointerUp);
    canvas.addEventListener('lostpointercapture', this.handlePointerUp);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleWindowBlur);
  }

  private unbindInputEvents(canvas: HTMLCanvasElement): void {
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('pointermove', this.handlePointerMove);
    canvas.removeEventListener('pointerup', this.handlePointerUp);
    canvas.removeEventListener('pointercancel', this.handlePointerUp);
    canvas.removeEventListener('lostpointercapture', this.handlePointerUp);
    canvas.removeEventListener('wheel', this.handleWheel);
    canvas.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('blur', this.handleWindowBlur);
  }
}
