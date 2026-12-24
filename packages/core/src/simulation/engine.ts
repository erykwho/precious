import {
  GAME_MINUTES_PER_REAL_SECOND,
  GameClock,
  GameSpeed,
  MAX_AGE_YEARS,
  MINUTES_PER_DAY,
  STARTING_MINUTE_OF_DAY,
  advanceClock,
  createClock,
  formatClockTime,
  isValidGameSpeed,
} from '../clock/clock.js';
import {
  PlayerAppearance,
  computeAgeMovementFactor,
  computeAgedAppearance,
  generatePlayerAppearance,
  sanitizePlayerAppearance,
} from '../entities/appearance.js';
import {
  ActionKind,
  ActiveAction,
  ActiveFoodMenu,
  ActiveNotice,
  CarState,
  DeathCause,
  FineStatusTier,
  GameSnapshot,
  LifeStatus,
  LifeSummary,
  LogEntry,
  MinimapMarker,
  Needs,
  PlayerPosture,
  PlayerState,
  VehicleControlInput,
  WorldFeedbackEvent,
  WorldFeedbackKind,
  BrokenPropRecord,
  CollisionFeedbackEvent,
  WorldInteractionOption,
} from '../entities/types.js';
import {
  EVERYDAY_EVENT_CHANCE,
  EVENT_CHECK_INTERVAL_MINUTES,
  EVENT_COOLDOWN_MINUTES,
  FINE_CREDIT_BLOCK_THRESHOLD,
  FINE_ENFORCEMENT_THRESHOLD,
  HOSTILE_STRANGER_CHANCE,
  createEverydayEvent,
  createFineEnforcementEvent,
  createHostileStrangerEvent,
  deterministicEventRoll,
  findNpcSpawnTile,
  pickDrivingEventId,
  pickOnFootEventId,
  resolveRandomEventChoice,
} from '../events/randomEvents.js';
import { ActiveRandomEvent } from '../events/types.js';
import {
  LifeMilestoneState,
  LifeProgressStats,
  createInitialLifeProgressStats,
  evaluateLifeMilestones,
  sanitizeLifeProgressStats,
  sanitizeUnlockedMilestones,
} from '../progression/milestones.js';
import {
  CollapseCause,
  DOCTOR_APPEARANCE,
  FAINT_HEALTH_THRESHOLD,
  HOSPITAL_DOCTOR_NPC_ID,
  HOSPITAL_FEE,
  HOSPITAL_RESCUE_NPC_RADIUS,
  HospitalDoctorSnapshot,
  buildDiagnosisFollowUp,
  createHospitalDoctorDialogue,
  pickDoctorName,
} from '../health/hospital.js';
import {
  InjuryKind,
  MAX_ACTIVE_INJURIES,
  computeBleedingDrainPerMinute,
  computeLimpFactor,
  createInjury,
  sanitizeInjuries,
  stepInjuries,
  treatInjuriesWithMedicalItem,
} from '../health/injuries.js';
import {
  CAR_TRUNK_MAX_ITEMS,
  FOOD_CATALOG,
  FoodItemId,
  INVENTORY_MAX_ITEMS,
  InventorySlot,
  SHOP_CATALOGS,
  ShopKind,
  countInventoryItems,
  createStarterCarTrunkStock,
  createStarterFridgeStock,
  isWeaponItem,
} from '../inventory/items.js';
import {
  ActiveDialogue,
  DialogueContext,
  DialogueTopic,
  advanceDialogueSession,
  createDialogueSession,
} from '../npcs/dialogue.js';
import { NpcManager } from '../npcs/npcManager.js';
import {
  NpcRelationshipMemory,
  applyAbsenceDecay,
  applyAffinityDelta,
  computeGiftReaction,
  computeNpcDailyMood,
  computeScaledDialogueDelta,
  computeToneAffinityDelta,
  createInitialRelationship,
  pushDiscoveredTrait,
  pushNpcMemory,
  sanitizeNpcMemories,
  toDialogueRelationshipSummary,
} from '../npcs/relationships.js';
import {
  findPath,
  findPathToAdjacent,
  hasClearWalkableLine,
  smoothPath,
} from '../pathfinding/astar.js';
import { findCarPath } from '../pathfinding/carNav.js';
import {
  CAR_COLLISION_COOLDOWN_SECONDS,
  CAR_EMERGENCY_REPAIR_FEE,
  CAR_EMERGENCY_REPAIR_TARGET,
  CAR_EMERGENCY_REPAIR_THRESHOLD,
  MAX_CAR_HEALTH,
  applyDirectionalZoneDamage,
  clampCarHealth,
  cloneCarDamageZones,
  computeCarRepairCost,
  computeCollisionDamage,
  computeDrivingWear,
  computeZoneWeightedHealth,
  createDefaultCarDamageZones,
  distributeWearAcrossZones,
  getCarConditionModifiers,
  getCarDamageZoneLabel,
  getCarQualityLabel,
  getCarQualityTier,
  sanitizeCarDamageZones,
} from '../physics/carCondition.js';
import {
  PEDESTRIAN_HIT_FINE,
  computeOccupantCrashTrauma,
  getBrokenPropLabel,
  sanitizeBrokenProps,
} from './vehicleSimulation.js';
import { isVehicleBlockedTile, resolvePersonWorldCollision } from '../physics/collision.js';
import {
  LOW_ENERGY_SPRINT_THRESHOLD,
  PLAYER_ACCEL,
  PLAYER_DECEL,
  PLAYER_JOG_SPEED,
  PLAYER_MAX_TURN_RATE,
  PLAYER_SPRINT_SPEED,
  PLAYER_WALK_SPEED,
  computeWaypointDesiredVelocity,
  createLocomotionState,
  facingVectorToAngle,
  getGaitEnergyMultiplier,
  stepPersonLocomotion,
  wrapAngle,
} from '../physics/locomotion.js';
import {
  VEHICLE_AUTOPILOT_CRUISE_SPEED,
  VEHICLE_MAX_FORWARD_SPEED,
  computeAutopilotInput,
  createDefaultCarState,
  createNeutralVehicleInput,
  sanitizeVehicleInput,
  stepVehiclePhysics,
  tileKindToVehicleSurface,
  wrapVehicleAngle,
} from '../physics/vehiclePhysics.js';
import {
  CAREER_TRACKS,
  CareerTrackId,
  PlayerSkills,
  SkillId,
  addSkillXp,
  cloneSkills,
  createInitialSkills,
  getCareerRank,
  getCareerTrackDef,
  getCareerTrackDeliveryMultiplier,
  getCareerTrackShiftMultiplier,
  getCareerTrackShopExtraDiscount,
  getDrivingDeliveryTipMultiplier,
  getDrivingFineCooldownBonusMinutes,
  getDrivingFuelMultiplier,
  getFitnessEnergyDrainMultiplier,
  getSocialNegotiationBonus,
  getSocialShopDiscount,
  getSocialStartingAffinityBonus,
  getSurvivalRecoveryMultiplier,
  sanitizeCareerTrackId,
  sanitizeSkills,
} from '../progression/skills.js';
import {
  ActiveDelivery,
  DailyObjective,
  DailyObjectiveKind,
  DeliveryContract,
  LATE_DELIVERY_PAYOUT_FACTOR,
  WEATHER_HAZARD_DELIVERY_BONUS,
  computeDeliveryDeadlineMinute,
  computeDeliveryFragileBonus,
  computeDeliveryIntegrityFactor,
  generateDailyObjectives,
  generateDeliveryContracts,
  sanitizeActiveDelivery,
  sanitizeCompletedDeliveryIds,
  sanitizeDailyObjectives,
} from '../progression/contracts.js';
import {
  HOME_UPGRADES,
  HomeUpgradeId,
  VEHICLE_TIERS,
  VehicleTierId,
  WEEKLY_CAR_INSURANCE_COST,
  getVehicleTierDef,
  isJunkFood,
  isNutritiousFood,
  sanitizeHomeUpgrades,
  sanitizeOwnedVehicleTiers,
  sanitizeVehicleTierId,
} from '../progression/upgrades.js';
import { hashCoords, hashSeed } from '../rng/prng.js';
import { SAVE_SCHEMA_VERSION, SavedLifeState } from '../storage/types.js';
import { TrafficManager } from '../traffic/trafficManager.js';
import {
  VISION_RADIUS_INDOOR,
  VISION_RADIUS_OUTDOOR,
  computeVisibleTiles,
  vectorToFacingDirection,
} from '../vision/visibility.js';
import {
  evaluateWeeklyLivingCost,
  stepWeatherExposure,
} from '../weather/exposureAndCosts.js';
import {
  MAX_WEATHER_DURATION_MINUTES,
  WEATHER_KINDS,
  WEATHER_LABELS,
  WeatherKind,
  WeatherState,
  createInitialWeather,
  sanitizeWeatherState,
  stepWeather,
} from '../weather/weatherSystem.js';
import { WorldMap } from '../world/chunkGenerator.js';
import {
  FIXED_CITIES,
  getCityAtTile,
  getCityContainingTile,
  isInsideFixedWorld,
} from '../world/fixedWorld.js';
import { PLAYER_HOME_FOOTPRINT, PLAYER_HOME_ID } from '../world/houseBlueprint.js';
import {
  Chunk,
  CityId,
  FurnitureProp,
  Poi,
  TileCoord,
  getEdgeKeyBetween,
  isEdgeBlockingMovement,
  isInteriorFloorTile,
  parseEdgeKey,
  roomKey,
  tileKey,
} from '../world/types.js';
import {
  ATM_DAILY_BONUS,
  BUS_FARE,
  CAR_FUEL_PER_TILE,
  CITY_DISPLAY_NAMES,
  CLINIC_CARE_COST,
  EMERGENCY_FUEL_AMOUNT,
  EMERGENCY_FUEL_COST,
  KNOCK_RESPONSES_DAY,
  KNOCK_RESPONSES_NIGHT,
  MAX_CAR_FUEL,
  RADIO_BROADCASTS,
  ROOM_DISPLAY_NAMES,
  SearchableContainerKind,
  TV_BROADCASTS,
  VENDING_PRICE,
  getShopKindForBuilding,
  pickContainerLoot,
  pickVendingItem,
} from './worldInteractions.js';

export const MAX_STEP_DT_SECONDS = 0.25;
export const MAX_PHYSICS_SLICE_DT = 0.25;
export const WALK_TILES_PER_REAL_SECOND = 4.2;

export const MARKET_MEAL_COST = 15;
export const WORK_SHIFT_PAY = 35;
export const CRITICAL_NEED_THRESHOLD = 25;
export const WORK_TIME_MULTIPLIER = 20;
export const MAX_COMBINED_WORK_SPEED = 40;

const ACTION_DURATION_MINUTES: Record<ActionKind, number> = {
  home: 180,
  bed: 180, // 3h sleep/rest
  work: 240, // 4h shift
  market: 30, // 30m meal/shopping
  fridge: 20, // 20m home snack
};

// Base decay per game hour (60 game minutes)
const BASE_HUNGER_DECAY_PER_HOUR = 4.2;
const BASE_ENERGY_DECAY_PER_HOUR = 3.2;
const WALKING_ENERGY_EXTRA_PER_HOUR = 2.0;
const STARVATION_HEALTH_DECAY_PER_HOUR = 9.0;
const EXHAUSTION_HEALTH_DECAY_PER_HOUR = 6.5;

const MAX_LOG_ENTRIES = 12;
const MAX_FRIDGE_ITEMS = 99;

export function clampNeed(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, value));
}

function formatBrInteger(value: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? '-' : '';
  const digits = Math.abs(rounded).toString();
  return `${sign}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

function sanitizeInventorySlots(raw: unknown, maxTotal: number): InventorySlot[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const merged = new Map<FoodItemId, number>();
  let total = 0;
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const candidate = entry as Partial<InventorySlot>;
    if (
      typeof candidate.itemId !== 'string' ||
      !Object.prototype.hasOwnProperty.call(FOOD_CATALOG, candidate.itemId) ||
      typeof candidate.quantity !== 'number' ||
      !Number.isFinite(candidate.quantity)
    ) {
      continue;
    }
    const qty = Math.floor(candidate.quantity);
    if (qty <= 0) {
      continue;
    }
    const remainingCapacity = maxTotal - total;
    if (remainingCapacity <= 0) {
      break;
    }
    const clampedQty = Math.min(qty, remainingCapacity);
    const itemId = candidate.itemId as FoodItemId;
    merged.set(itemId, (merged.get(itemId) ?? 0) + clampedQty);
    total += clampedQty;
  }
  const slots: InventorySlot[] = [];
  for (const [itemId, quantity] of merged.entries()) {
    slots.push({ itemId, quantity });
  }
  return slots;
}

export interface CreateEngineOptions {
  seed: string;
  enableRandomEvents?: boolean;
  randomEventChance?: number;
  everydayEventChance?: number;
}

export class GameEngine {
  public readonly world: WorldMap;
  private readonly npcManager: NpcManager;
  private readonly trafficManager: TrafficManager;
  private readonly seedHash: number;
  private readonly enableRandomEvents: boolean;
  private readonly randomEventChance: number;
  private readonly everydayEventChance: number;
  private readonly staticMinimapMarkers: ReadonlyArray<MinimapMarker>;
  private status: LifeStatus;
  private speed: GameSpeed;
  private clock: GameClock;
  private weather: WeatherState;
  private basePlayerAppearance: PlayerAppearance;
  private player: PlayerState;
  private car: CarState;
  private visibleTiles: Set<string>;
  private exploredTiles: Set<string>;
  private exploredTilesDirty: boolean;
  private cachedExploredTiles: string[];
  private openDoors: Set<string>;
  private lockedDoors: Set<string>;
  private openWindows: Set<string>;
  private closedCurtains: Set<string>;
  private litRooms: Set<string>;
  private activeAppliances: Set<string>;
  private headlightsManualOverride: boolean;
  private worldFeedbackEvents: WorldFeedbackEvent[];
  private nextFeedbackId: number;
  private carFuel: number;
  private carHealth: number;
  private carCollisionCooldown: number;
  private brokenProps: Map<string, BrokenPropRecord>;
  private brokenPropIds: Set<string>;
  private collisionEvents: CollisionFeedbackEvent[];
  private nextCollisionEventId: number;
  private crashDazeTimer: number;
  private unpaidFines: number;
  private fineOverdueDays: number;
  private lastFineInterestDay: number;
  private lastFineEnforcementMinute: number;
  private skills: PlayerSkills;
  private careerTrack: CareerTrackId;
  private dailyObjectivesDay: number;
  private dailyObjectives: DailyObjective[];
  private availableDeliveries: DeliveryContract[];
  private activeDelivery: ActiveDelivery | null;
  private completedDeliveryIds: Set<string>;
  private lastReadBookDay: Partial<Record<FoodItemId, number>>;
  private vehicleTierId: VehicleTierId;
  private ownedVehicleTiers: VehicleTierId[];
  private homeUpgrades: HomeUpgradeId[];
  private hasCarInsurance: boolean;
  private lastSpeedingFineMinute: number;
  private unbuckledWarnCooldown: number;
  private simElapsedSec: number;
  private lastHealthLossSource: 'car_crash' | 'other';
  private devInfiniteFuel: boolean;
  private searchedContainers: Set<string>;
  private carTrunkStock: InventorySlot[];
  private inventoryItems: InventorySlot[];
  private fridgeStock: InventorySlot[];
  private activeMenu: ActiveFoodMenu | null;
  private activeShopKind: ShopKind | null;
  private activeNotice: ActiveNotice | null;
  private interactionCounter: number;
  private lastAtmBonusDay: number;
  private coldMinutesRemaining: number;
  private lastLivingCostDay: number;
  private activeDialogue: ActiveDialogue | null;
  private hospitalDoctor: HospitalDoctorSnapshot | null;
  private lastHospitalCollapseCause: CollapseCause | null;
  private hospitalBedsideTile: TileCoord | null;
  private dialogueContext: DialogueContext | null;
  private dialogueUsedTopics: Set<DialogueTopic>;
  private dialogueCounter: number;
  private npcMemories: Map<string, NpcRelationshipMemory>;
  private relationshipsDirty: boolean;
  private relationshipsRevision: number;
  private cachedSortedRelationships: NpcRelationshipMemory[];
  private cachedMilestonesKey: string;
  private cachedMilestones: LifeMilestoneState[];
  private cachedNearbyInteractionsKey: string;
  private cachedNearbyInteractions: WorldInteractionOption[];
  private lifeProgressStats: LifeProgressStats;
  private unlockedMilestoneDays: Record<string, number>;
  private activeEvent: ActiveRandomEvent | null;
  private eventRollCounter: number;
  private nextEventCheckMinute: number;
  private summary: LifeSummary | null;
  private logs: LogEntry[];
  private nextLogId: number;
  private vehicleInput: VehicleControlInput;
  private playerMoveInput: { dx: number; dy: number; sprint: boolean };
  private playerDesiredFacingAngle: number | null;
  private playerLookTargetAngle: number | null;
  private lastVisibilityFacingAngle: number;

  constructor(options: CreateEngineOptions) {
    this.world = new WorldMap(options.seed);
    this.npcManager = new NpcManager(options.seed);
    this.trafficManager = new TrafficManager(options.seed);
    this.seedHash = hashSeed(options.seed);
    this.enableRandomEvents = options.enableRandomEvents ?? true;
    this.randomEventChance = options.randomEventChance ?? HOSTILE_STRANGER_CHANCE;
    // Preserve strict determinism for existing tests that override randomEventChance
    this.everydayEventChance =
      options.everydayEventChance ??
      (options.randomEventChance !== undefined ? 0 : EVERYDAY_EVENT_CHANCE);
    this.staticMinimapMarkers = this.computeMinimapMarkers();
    this.status = 'alive';
    this.speed = 1;
    this.clock = createClock(0);
    this.weather = createInitialWeather(options.seed, this.clock.elapsedMinutes);
    // Start on the sidewalk right in front of the player's house front door (6, 9), facing south toward the street
    const initialSpawn = this.world.isTileEscapable(6, 9)
      ? { tx: 6, ty: 9 }
      : this.world.findNearestSafeOutdoorTile(6, 9);
    const initialCar = this.world.isSafeRoadTile(6, 12)
      ? { tx: 6, ty: 12 }
      : this.world.findNearestSafeRoadTile(6, 12);

    const initialLoc = createLocomotionState(Math.PI / 2);
    this.basePlayerAppearance = generatePlayerAppearance(options.seed);
    this.player = {
      x: initialSpawn.tx,
      y: initialSpawn.ty,
      tileX: initialSpawn.tx,
      tileY: initialSpawn.ty,
      facingX: 0,
      facingY: 1,
      facingDir: vectorToFacingDirection(0, 1),
      ...initialLoc,
      posture: 'standing',
      consciousness: 'awake',
      appearance: computeAgedAppearance(this.basePlayerAppearance, this.clock.ageYears),
      equippedWeaponId: null,
      injuries: [],
      limpFactor: 0,
      attackCooldown: 0,
      attackSwingTimer: 0,
      wetness: 0,
      hasCold: false,
      currentBuildingId: this.world.getBuildingAt(initialSpawn.tx, initialSpawn.ty)?.id ?? null,
      insidePoiId: null,
      path: [],
      pendingPoiId: null,
      pendingFurnitureId: null,
      pendingNpcId: null,
      pendingBoardCar: false,
      activeAction: null,
      needs: {
        health: 100,
        energy: 90,
        hunger: 85,
        money: 40,
      },
      stepsTaken: 0,
    };
    this.car = createDefaultCarState(
      initialCar.tx,
      initialCar.ty,
      0,
      false,
      tileKindToVehicleSurface(this.world.getTile(initialCar.tx, initialCar.ty)),
    );
    this.visibleTiles = new Set<string>();
    this.exploredTiles = new Set<string>();
    this.exploredTilesDirty = true;
    this.cachedExploredTiles = [];
    this.openDoors = new Set<string>();
    this.lockedDoors = new Set<string>();
    this.openWindows = new Set<string>();
    this.closedCurtains = new Set<string>();
    this.litRooms = new Set<string>();
    this.activeAppliances = new Set<string>();
    this.headlightsManualOverride = false;
    this.worldFeedbackEvents = [];
    this.nextFeedbackId = 1;
    this.carFuel = MAX_CAR_FUEL;
    this.carHealth = MAX_CAR_HEALTH;
    this.carCollisionCooldown = 0;
    this.brokenProps = new Map<string, BrokenPropRecord>();
    this.brokenPropIds = new Set<string>();
    this.collisionEvents = [];
    this.nextCollisionEventId = 1;
    this.crashDazeTimer = 0;
    this.unpaidFines = 0;
    this.fineOverdueDays = 0;
    this.lastFineInterestDay = 0;
    this.lastFineEnforcementMinute = -999;
    this.skills = createInitialSkills();
    this.careerTrack = 'escritorio';
    this.dailyObjectivesDay = 1;
    this.dailyObjectives = generateDailyObjectives(this.world.seed, 1);
    this.availableDeliveries = generateDeliveryContracts(this.world.seed, 1);
    this.activeDelivery = null;
    this.completedDeliveryIds = new Set<string>();
    this.lastReadBookDay = {};
    this.vehicleTierId = 'compact_sedan';
    this.ownedVehicleTiers = ['compact_sedan'];
    this.homeUpgrades = [];
    this.hasCarInsurance = false;
    this.lastHealthLossSource = 'other';
    this.lastSpeedingFineMinute = -999;
    this.unbuckledWarnCooldown = 0;
    this.simElapsedSec = 0;
    this.devInfiniteFuel = false;
    this.searchedContainers = new Set<string>();
    this.carTrunkStock = createStarterCarTrunkStock();
    this.inventoryItems = [{ itemId: 'cereal_bar', quantity: 1 }];
    this.fridgeStock = createStarterFridgeStock();
    this.activeMenu = null;
    this.activeShopKind = null;
    this.activeNotice = null;
    this.interactionCounter = 0;
    this.lastAtmBonusDay = -1;
    this.coldMinutesRemaining = 0;
    this.lastLivingCostDay = 0;
    this.activeDialogue = null;
    this.hospitalDoctor = null;
    this.lastHospitalCollapseCause = null;
    this.hospitalBedsideTile = null;
    this.dialogueContext = null;
    this.dialogueUsedTopics = new Set<DialogueTopic>();
    this.dialogueCounter = 0;
    this.npcMemories = new Map<string, NpcRelationshipMemory>();
    this.relationshipsDirty = true;
    this.relationshipsRevision = 0;
    this.cachedSortedRelationships = [];
    this.cachedMilestonesKey = '';
    this.cachedMilestones = [];
    this.cachedNearbyInteractionsKey = '';
    this.cachedNearbyInteractions = [];
    this.lifeProgressStats = createInitialLifeProgressStats(
      getCityContainingTile(initialSpawn.tx, initialSpawn.ty)?.id ?? 'vila_aurora',
    );
    this.unlockedMilestoneDays = {};
    this.activeEvent = null;
    this.eventRollCounter = 0;
    this.nextEventCheckMinute = EVENT_CHECK_INTERVAL_MINUTES;
    this.summary = null;
    this.logs = [];
    this.nextLogId = 1;
    this.vehicleInput = createNeutralVehicleInput();
    this.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.playerDesiredFacingAngle = null;
    this.playerLookTargetAngle = null;
    this.lastVisibilityFacingAngle = -Math.PI / 2;

    this.recomputeVisibility();
    this.npcManager.syncNearbyResidents(
      this.world,
      this.player.tileX,
      this.player.tileY,
      this.clock.hour + this.clock.minute / 60,
    );
    this.trafficManager.seedInitialTraffic(
      this.world,
      this.npcManager.getPopulationCensus(this.world).residents,
      this.player.x,
      this.player.y,
      this.car.x,
      this.car.y,
      this.clock.hour + this.clock.minute / 60,
      this.weather,
    );
    this.pushLog('Uma nova vida começou em Vila Aurora. Seu carro está estacionado na avenida!');
  }

  public static deserialize(
    saved: SavedLifeState,
    options?: {
      enableRandomEvents?: boolean;
      randomEventChance?: number;
      everydayEventChance?: number;
    },
  ): GameEngine {
    const engine = new GameEngine({
      seed: saved.seed,
      enableRandomEvents: options?.enableRandomEvents ?? true,
      randomEventChance: options?.randomEventChance,
      everydayEventChance: options?.everydayEventChance,
    });
    engine.status = saved.status === 'dead' ? 'dead' : 'alive';
    engine.speed = isValidGameSpeed(saved.speed) ? saved.speed : 1;
    engine.clock = createClock(saved.elapsedMinutes);
    engine.weather = sanitizeWeatherState(saved.weather, saved.seed, engine.clock.elapsedMinutes);

    const fx = typeof saved.facingX === 'number' && Number.isFinite(saved.facingX) ? saved.facingX : 0;
    const fy = typeof saved.facingY === 'number' && Number.isFinite(saved.facingY) ? saved.facingY : -1;
    const fLen = Math.hypot(fx, fy) || 1;

    if (saved.openDoors && saved.openDoors.length > 0) {
      engine.openDoors = new Set(saved.openDoors);
      engine.world.applyOpenDoors(saved.openDoors);
    }

    if (saved.lockedDoors && saved.lockedDoors.length > 0) {
      const validLocked = saved.lockedDoors.filter((k) => engine.isPlayerHomeEdge(k));
      engine.lockedDoors = new Set(validLocked);
      for (const k of validLocked) {
        engine.openDoors.delete(k);
      }
      engine.world.applyLockedDoors(validLocked);
    }

    engine.openWindows = new Set(saved.openWindows ?? []);
    engine.closedCurtains = new Set(saved.closedCurtains ?? []);
    engine.litRooms = new Set(saved.litRooms ?? []);
    engine.searchedContainers = new Set(saved.searchedContainers ?? []);
    engine.carFuel =
      typeof saved.carFuel === 'number' && Number.isFinite(saved.carFuel)
        ? Math.max(0, Math.min(MAX_CAR_FUEL, saved.carFuel))
        : MAX_CAR_FUEL;
    engine.carHealth =
      typeof saved.carHealth === 'number' && Number.isFinite(saved.carHealth)
        ? clampCarHealth(saved.carHealth)
        : MAX_CAR_HEALTH;
    engine.devInfiniteFuel = saved.devInfiniteFuel === true;
    if (engine.devInfiniteFuel) {
      engine.carFuel = MAX_CAR_FUEL;
    }
    engine.lastAtmBonusDay =
      typeof saved.lastAtmBonusDay === 'number' && Number.isFinite(saved.lastAtmBonusDay)
        ? Math.trunc(saved.lastAtmBonusDay)
        : -1;
    engine.coldMinutesRemaining =
      typeof saved.coldMinutesRemaining === 'number' && Number.isFinite(saved.coldMinutesRemaining)
        ? Math.max(0, saved.coldMinutesRemaining)
        : 0;
    engine.lastLivingCostDay =
      typeof saved.lastLivingCostDay === 'number' && Number.isFinite(saved.lastLivingCostDay)
        ? Math.max(0, Math.trunc(saved.lastLivingCostDay))
        : 0;
    engine.carTrunkStock =
      saved.carTrunkStock !== undefined
        ? sanitizeInventorySlots(saved.carTrunkStock, CAR_TRUNK_MAX_ITEMS)
        : createStarterCarTrunkStock();

    engine.exploredTiles = new Set(
      Array.isArray(saved.exploredTiles)
        ? saved.exploredTiles.filter((t): t is string => typeof t === 'string')
        : [],
    );
    engine.exploredTilesDirty = true;
    engine.inventoryItems =
      saved.inventoryItems !== undefined
        ? sanitizeInventorySlots(saved.inventoryItems, INVENTORY_MAX_ITEMS)
        : [{ itemId: 'cereal_bar', quantity: 1 }];
    engine.fridgeStock =
      saved.fridgeStock !== undefined
        ? sanitizeInventorySlots(saved.fridgeStock, MAX_FRIDGE_ITEMS)
        : createStarterFridgeStock();
    engine.activeMenu = null;
    engine.activeShopKind = null;
    engine.activeNotice = null;
    engine.npcMemories = new Map(
      sanitizeNpcMemories(saved.npcMemories).map((m) => [m.personaId, m]),
    );
    engine.relationshipsDirty = true;

    const rawCarTx = saved.carTileX ?? 6;
    const rawCarTy = saved.carTileY ?? 12;
    const carValid =
      Number.isInteger(rawCarTx) &&
      Number.isInteger(rawCarTy) &&
      isInsideFixedWorld(rawCarTx, rawCarTy) &&
      !isVehicleBlockedTile(engine.world, rawCarTx, rawCarTy);
    const safeCar = carValid
      ? { tx: rawCarTx, ty: rawCarTy }
      : engine.world.findNearestSafeRoadTile(rawCarTx, rawCarTy);

    const inCar = Boolean(saved.inCar);
    let playerTx = saved.tileX;
    let playerTy = saved.tileY;
    let rescuedPosition = false;

    if (inCar) {
      const playerSyncedToValidCar =
        carValid &&
        Number.isInteger(saved.tileX) &&
        Number.isInteger(saved.tileY) &&
        saved.tileX === safeCar.tx &&
        saved.tileY === safeCar.ty;
      playerTx = safeCar.tx;
      playerTy = safeCar.ty;
      if (!playerSyncedToValidCar) {
        rescuedPosition = true;
      }
    } else if (!engine.world.isTileEscapable(saved.tileX, saved.tileY, engine.lockedDoors)) {
      const rescued = engine.world.findNearestSafeOutdoorTile(saved.tileX, saved.tileY);
      playerTx = rescued.tx;
      playerTy = rescued.ty;
      rescuedPosition = true;
    }

    const building = engine.world.getBuildingAt(playerTx, playerTy);

    const playerFacingAngle =
      typeof saved.playerFacingAngle === 'number' && Number.isFinite(saved.playerFacingAngle)
        ? wrapAngle(saved.playerFacingAngle)
        : facingVectorToAngle(fx / fLen, fy / fLen);
    const normFx = Math.cos(playerFacingAngle);
    const normFy = Math.sin(playerFacingAngle);

    const useSavedPlayerSubTile =
      !rescuedPosition &&
      !inCar &&
      typeof saved.playerX === 'number' &&
      Number.isFinite(saved.playerX) &&
      typeof saved.playerY === 'number' &&
      Number.isFinite(saved.playerY) &&
      Math.round(saved.playerX) === playerTx &&
      Math.round(saved.playerY) === playerTy;

    const carHeading =
      typeof saved.carHeading === 'number' && Number.isFinite(saved.carHeading)
        ? wrapVehicleAngle(saved.carHeading)
        : 0;

    const useSavedCarSubTile =
      carValid &&
      typeof saved.carX === 'number' &&
      Number.isFinite(saved.carX) &&
      typeof saved.carY === 'number' &&
      Number.isFinite(saved.carY) &&
      Math.round(saved.carX) === safeCar.tx &&
      Math.round(saved.carY) === safeCar.ty;

    const carX = useSavedCarSubTile ? saved.carX! : safeCar.tx;
    const carY = useSavedCarSubTile ? saved.carY! : safeCar.ty;
    const playerX = inCar ? carX : useSavedPlayerSubTile ? saved.playerX! : playerTx;
    const playerY = inCar ? carY : useSavedPlayerSubTile ? saved.playerY! : playerTy;

    const restoredLoc = createLocomotionState(inCar ? carHeading : playerFacingAngle);
    if (inCar) {
      restoredLoc.gait = 'seated';
    }

    const restoredInjuries = sanitizeInjuries(saved.injuries);
    const restoredEquippedWeapon =
      typeof saved.equippedWeaponId === 'string' &&
      isWeaponItem(saved.equippedWeaponId as FoodItemId) &&
      (saved.inventoryItems ?? []).some(
        (s) => s.itemId === saved.equippedWeaponId && s.quantity > 0,
      )
        ? (saved.equippedWeaponId as FoodItemId)
        : null;

    const restoredConsciousness: 'awake' | 'hospital_recovery' =
      saved.consciousness === 'hospital_recovery' && !inCar ? 'hospital_recovery' : 'awake';
    const rawPosture = saved.posture as string | undefined;
    const restoredPosture: PlayerPosture = inCar
      ? 'seated'
      : rawPosture === 'driving'
        ? 'standing'
        : rawPosture === 'lying' || rawPosture === 'seated' || rawPosture === 'standing'
          ? rawPosture
          : restoredConsciousness === 'hospital_recovery'
            ? 'lying'
            : 'standing';

    engine.basePlayerAppearance = sanitizePlayerAppearance(saved.playerAppearance, saved.seed);
    engine.player = {
      x: playerX,
      y: playerY,
      tileX: playerTx,
      tileY: playerTy,
      facingX: inCar ? Math.cos(carHeading) : normFx,
      facingY: inCar ? Math.sin(carHeading) : normFy,
      facingDir: vectorToFacingDirection(
        inCar ? Math.cos(carHeading) : normFx,
        inCar ? Math.sin(carHeading) : normFy,
      ),
      ...restoredLoc,
      posture: restoredPosture,
      consciousness: restoredConsciousness,
      appearance: computeAgedAppearance(engine.basePlayerAppearance, engine.clock.ageYears),
      equippedWeaponId: restoredEquippedWeapon,
      injuries: restoredInjuries,
      limpFactor: computeLimpFactor(restoredInjuries),
      attackCooldown: 0,
      attackSwingTimer: 0,
      wetness:
        typeof saved.wetness === 'number' && Number.isFinite(saved.wetness)
          ? Math.max(0, Math.min(100, saved.wetness))
          : 0,
      hasCold: Boolean(saved.hasCold),
      currentBuildingId: building?.id ?? null,
      insidePoiId: null,
      path: [],
      pendingPoiId: null,
      pendingFurnitureId: null,
      pendingNpcId: null,
      pendingBoardCar: false,
      activeAction: null,
      needs: {
        health: clampNeed(saved.needs?.health ?? 100),
        energy: clampNeed(saved.needs?.energy ?? 100),
        hunger: clampNeed(saved.needs?.hunger ?? 100),
        money:
          typeof saved.needs?.money === 'number' && Number.isFinite(saved.needs.money)
            ? Math.max(0, Math.round(saved.needs.money * 100) / 100)
            : 0,
      },
      stepsTaken:
        typeof saved.stepsTaken === 'number' && Number.isFinite(saved.stepsTaken)
          ? Math.max(0, Math.trunc(saved.stepsTaken))
          : 0,
    };
    engine.car = createDefaultCarState(
      carX,
      carY,
      carHeading,
      inCar,
      tileKindToVehicleSurface(engine.world.getTile(safeCar.tx, safeCar.ty)),
    );
    engine.car.tileX = safeCar.tx;
    engine.car.tileY = safeCar.ty;
    engine.car.hornTimer = 0;
    engine.car.seatbeltFastened = Boolean(saved.carSeatbeltFastened);
    engine.car.damageZones = sanitizeCarDamageZones(saved.carDamageZones, engine.carHealth);
    const restoredBroken = sanitizeBrokenProps(saved.brokenProps);
    engine.brokenProps = new Map(restoredBroken.map((b) => [b.id, b]));
    engine.brokenPropIds = new Set(restoredBroken.map((b) => b.id));
    engine.collisionEvents = [];
    engine.nextCollisionEventId = 1;
    engine.crashDazeTimer = 0;
    engine.unbuckledWarnCooldown = 0;
    engine.simElapsedSec = 0;
    engine.unpaidFines =
      typeof saved.unpaidFines === 'number' && Number.isFinite(saved.unpaidFines)
        ? Math.max(0, Math.round(saved.unpaidFines))
        : 0;
    engine.fineOverdueDays =
      engine.unpaidFines > 0 &&
      typeof saved.fineOverdueDays === 'number' &&
      Number.isFinite(saved.fineOverdueDays)
        ? Math.max(0, Math.trunc(saved.fineOverdueDays))
        : 0;
    engine.lastFineInterestDay =
      engine.unpaidFines > 0 &&
      typeof saved.lastFineInterestDay === 'number' &&
      Number.isFinite(saved.lastFineInterestDay)
        ? Math.max(0, Math.trunc(saved.lastFineInterestDay))
        : 0;
    engine.lastFineEnforcementMinute = -999;
    engine.skills = sanitizeSkills(saved.skills);
    engine.careerTrack = sanitizeCareerTrackId(saved.careerTrack);
    engine.completedDeliveryIds = new Set(sanitizeCompletedDeliveryIds(saved.completedDeliveryIds));
    engine.lastReadBookDay = {};
    if (saved.lastReadBookDay && typeof saved.lastReadBookDay === 'object') {
      for (const [k, v] of Object.entries(saved.lastReadBookDay)) {
        if ((k === 'city_guide' || k === 'novel_book') && typeof v === 'number' && Number.isFinite(v) && v >= 1) {
          engine.lastReadBookDay[k] = Math.trunc(v);
        }
      }
    }
    engine.dailyObjectivesDay = engine.clock.day;
    engine.dailyObjectives = sanitizeDailyObjectives(
      saved.dailyObjectives,
      saved.seed,
      engine.clock.day,
    );
    engine.availableDeliveries = generateDeliveryContracts(saved.seed, engine.clock.day).filter(
      (c) => !engine.completedDeliveryIds.has(c.id),
    );
    const restoredDelivery = sanitizeActiveDelivery(saved.activeDelivery);
    engine.activeDelivery =
      restoredDelivery && !engine.completedDeliveryIds.has(restoredDelivery.id)
        ? restoredDelivery
        : null;
    engine.vehicleTierId = sanitizeVehicleTierId(saved.vehicleTierId);
    engine.ownedVehicleTiers = sanitizeOwnedVehicleTiers(
      saved.ownedVehicleTiers,
      engine.vehicleTierId,
    );
    engine.homeUpgrades = sanitizeHomeUpgrades(saved.homeUpgrades);
    engine.hasCarInsurance = Boolean(saved.hasCarInsurance);
    engine.lastSpeedingFineMinute = -999;
    const autoHeadlights = engine.isDuskOrNight();
    engine.car.headlightsOn = inCar
      ? typeof saved.carHeadlightsOn === 'boolean'
        ? saved.carHeadlightsOn
        : autoHeadlights
      : false;
    engine.headlightsManualOverride =
      inCar &&
      typeof saved.carHeadlightsOn === 'boolean' &&
      saved.carHeadlightsOn !== autoHeadlights;
    engine.activeAppliances = new Set(
      Array.isArray(saved.activeAppliances)
        ? saved.activeAppliances
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim())
        : [],
    );
    engine.worldFeedbackEvents = [];
    engine.nextFeedbackId = 1;
    engine.dialogueContext = null;
    engine.lifeProgressStats = sanitizeLifeProgressStats(
      saved.lifeProgressStats,
      getCityContainingTile(engine.player.tileX, engine.player.tileY)?.id ?? null,
    );
    engine.unlockedMilestoneDays = sanitizeUnlockedMilestones(saved.unlockedMilestones);
    engine.vehicleInput = createNeutralVehicleInput();
    engine.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    engine.lastVisibilityFacingAngle = engine.player.facingAngle;
    engine.activeEvent = null;
    engine.eventRollCounter =
      typeof saved.eventRollCounter === 'number' && Number.isFinite(saved.eventRollCounter)
        ? Math.max(0, Math.trunc(saved.eventRollCounter))
        : 0;
    engine.nextEventCheckMinute =
      typeof saved.nextEventCheckMinute === 'number' && Number.isFinite(saved.nextEventCheckMinute)
        ? Math.max(0, saved.nextEventCheckMinute)
        : engine.clock.elapsedMinutes + EVENT_CHECK_INTERVAL_MINUTES;
    engine.summary = saved.summary ? { ...saved.summary } : null;
    engine.logs = Array.isArray(saved.logs)
      ? saved.logs.slice(-MAX_LOG_ENTRIES).map((l) => ({ ...l }))
      : [];
    engine.nextLogId =
      engine.logs.reduce((max, item) => Math.max(max, Number.isFinite(item.id) ? item.id : 0), 0) + 1;

    if (rescuedPosition) {
      engine.pushLog('Posição ajustada para um ponto seguro.');
    }

    if (engine.player.consciousness === 'hospital_recovery') {
      const clinic = engine.world.getFixedWorldData().buildings.find((b) => b.kind === 'clinic');
      if (clinic) {
        const bed = engine.world.getFixedWorldData().furniture.find(
          (f) => f.buildingId === clinic.id && f.kind === 'medical_bed',
        );
        const bedTx = bed ? bed.tx : clinic.minTx;
        const bedTy = bed ? bed.ty : clinic.minTy;
        const bedsideTx = Math.min(clinic.maxTx, bedTx + 1);
        const doctorTx = bedsideTx;
        const doctorTy = Math.min(clinic.maxTy, bedTy + 1);
        engine.hospitalBedsideTile = { tx: bedsideTx, ty: bedTy };
        engine.hospitalDoctor = {
          id: HOSPITAL_DOCTOR_NPC_ID,
          name: pickDoctorName(saved.seed, engine.clock.day),
          x: doctorTx,
          y: doctorTy,
          facingAngle: Math.atan2(bedTy - doctorTy, bedTx - doctorTx),
          appearance: { ...DOCTOR_APPEARANCE },
        };
      }
    }

    engine.recomputeVisibility();
    engine.npcManager.syncNearbyResidents(
      engine.world,
      engine.player.tileX,
      engine.player.tileY,
      engine.clock.hour + engine.clock.minute / 60,
    );
    engine.trafficManager.seedInitialTraffic(
      engine.world,
      engine.npcManager.getPopulationCensus(engine.world).residents,
      engine.player.x,
      engine.player.y,
      engine.car.x,
      engine.car.y,
      engine.clock.hour + engine.clock.minute / 60,
      engine.weather,
    );
    return engine;
  }

  public serialize(): SavedLifeState {
    return {
      schemaVersion: SAVE_SCHEMA_VERSION,
      seed: this.world.seed,
      status: this.status,
      speed: this.speed,
      elapsedMinutes: this.clock.elapsedMinutes,
      tileX: this.player.tileX,
      tileY: this.player.tileY,
      playerX: this.player.x,
      playerY: this.player.y,
      playerFacingAngle: this.player.facingAngle,
      facingX: this.player.facingX,
      facingY: this.player.facingY,
      playerAppearance: { ...this.basePlayerAppearance },
      equippedWeaponId: this.player.equippedWeaponId,
      injuries: this.player.injuries.map((inj) => ({ ...inj })),
      wetness: this.player.wetness,
      hasCold: this.player.hasCold,
      coldMinutesRemaining: this.coldMinutesRemaining,
      lastLivingCostDay: this.lastLivingCostDay,
      needs: { ...this.player.needs },
      stepsTaken: this.player.stepsTaken,
      eventRollCounter: this.eventRollCounter,
      nextEventCheckMinute: this.nextEventCheckMinute,
      exploredTiles: Array.from(this.exploredTiles),
      openDoors: Array.from(this.openDoors),
      lockedDoors: Array.from(this.lockedDoors),
      openWindows: Array.from(this.openWindows),
      closedCurtains: Array.from(this.closedCurtains),
      litRooms: Array.from(this.litRooms),
      carFuel: this.carFuel,
      carHealth: this.carHealth,
      carDamageZones: { ...this.car.damageZones },
      carSeatbeltFastened: this.car.seatbeltFastened,
      brokenProps: Array.from(this.brokenProps.values()).map((b) => ({ ...b })),
      unpaidFines: this.unpaidFines,
      fineOverdueDays: this.fineOverdueDays,
      lastFineInterestDay: this.lastFineInterestDay,
      consciousness:
        this.player.consciousness === 'hospital_recovery' ? 'hospital_recovery' : 'awake',
      posture: this.player.posture,
      lastReadBookDay: { ...this.lastReadBookDay },
      skills: cloneSkills(this.skills),
      careerTrack: this.careerTrack,
      dailyObjectives: this.dailyObjectives.map((d) => ({ ...d })),
      activeDelivery: this.activeDelivery ? { ...this.activeDelivery } : null,
      completedDeliveryIds: Array.from(this.completedDeliveryIds),
      vehicleTierId: this.vehicleTierId,
      ownedVehicleTiers: [...this.ownedVehicleTiers],
      homeUpgrades: [...this.homeUpgrades],
      hasCarInsurance: this.hasCarInsurance,
      devInfiniteFuel: this.devInfiniteFuel,
      lastAtmBonusDay: this.lastAtmBonusDay,
      searchedContainers: Array.from(this.searchedContainers),
      carTrunkStock: this.carTrunkStock.map((s) => ({ ...s })),
      inventoryItems: this.inventoryItems.map((s) => ({ ...s })),
      fridgeStock: this.fridgeStock.map((s) => ({ ...s })),
      carTileX: this.car.tileX,
      carTileY: this.car.tileY,
      carX: this.car.x,
      carY: this.car.y,
      carHeading: this.car.heading,
      inCar: this.car.inCar,
      carHeadlightsOn: this.car.headlightsOn,
      activeAppliances: Array.from(this.activeAppliances),
      npcMemories: this.getSortedRelationships().map((r) => ({
        ...r,
        knownTopics: [...r.knownTopics],
        memories: r.memories.map((m) => ({ ...m })),
      })),
      lifeProgressStats: {
        shiftsCompleted: this.lifeProgressStats.shiftsCompleted,
        visitedCityIds: [...this.lifeProgressStats.visitedCityIds],
        carTilesDriven: this.lifeProgressStats.carTilesDriven,
        visitedBuildingIds: [...this.lifeProgressStats.visitedBuildingIds],
        eventsResolved: this.lifeProgressStats.eventsResolved,
      },
      unlockedMilestones: { ...this.unlockedMilestoneDays },
      weather: { ...this.weather },
      summary: this.summary ? { ...this.summary } : null,
      logs: this.logs.map((l) => ({ ...l })),
    };
  }

  private getSortedRelationships(): NpcRelationshipMemory[] {
    if (this.relationshipsDirty) {
      this.cachedSortedRelationships = Array.from(this.npcMemories.values())
        .map((r) =>
          Object.freeze({
            ...r,
            knownTopics: Object.freeze([...r.knownTopics]) as unknown as string[],
            memories: Object.freeze(r.memories.map((m) => Object.freeze({ ...m }))) as unknown as NpcRelationshipMemory['memories'],
          }),
        )
        .sort((a, b) => {
          if (b.affinity !== a.affinity) return b.affinity - a.affinity;
          if (b.lastMetDay !== a.lastMetDay) return b.lastMetDay - a.lastMetDay;
          return a.npcName.localeCompare(b.npcName);
        });
      this.relationshipsDirty = false;
      this.relationshipsRevision += 1;
    }
    return this.cachedSortedRelationships;
  }

  private getExploredTilesArray(): string[] {
    if (this.exploredTilesDirty) {
      this.cachedExploredTiles = Array.from(this.exploredTiles);
      this.exploredTilesDirty = false;
    }
    return this.cachedExploredTiles;
  }

  private computeMinimapMarkers(): MinimapMarker[] {
    const fixed = this.world.getFixedWorldData();
    const markers: MinimapMarker[] = [];

    const homeBuilding = fixed.buildings.find((b) => b.kind === 'player_home');
    if (homeBuilding) {
      markers.push({
        kind: 'home',
        label: 'Casa',
        tx: (homeBuilding.minTx + homeBuilding.maxTx) / 2,
        ty: (homeBuilding.minTy + homeBuilding.maxTy) / 2,
      });
    }

    const workPoi = fixed.pois.find((p) => p.kind === 'work');
    if (workPoi) {
      markers.push({
        kind: 'work',
        label: 'Trabalho',
        tx: workPoi.tx,
        ty: workPoi.ty,
      });
    }

    return markers;
  }

  public isAlive(): boolean {
    return this.status === 'alive';
  }

  public isInCar(): boolean {
    return this.car.inCar;
  }

  private evaluateMilestones(recordNew: boolean): LifeMilestoneState[] {
    const rels = this.getSortedRelationships();
    const moneyFloor = Math.floor(this.player.needs.money);
    const cacheKey = `${this.clock.day}:${moneyFloor}:${this.relationshipsRevision}:${this.lifeProgressStats.shiftsCompleted}:${this.lifeProgressStats.visitedCityIds.length}:${Math.floor(this.lifeProgressStats.carTilesDriven)}:${this.lifeProgressStats.visitedBuildingIds.length}:${this.lifeProgressStats.eventsResolved}:${Object.keys(this.unlockedMilestoneDays).length}`;
    if (!recordNew && cacheKey === this.cachedMilestonesKey && this.cachedMilestones.length > 0) {
      return this.cachedMilestones.slice();
    }
    const res = evaluateLifeMilestones(this.unlockedMilestoneDays, {
      day: this.clock.day,
      money: this.player.needs.money,
      relationships: rels,
      stats: this.lifeProgressStats,
    });
    if (recordNew && res.newlyUnlocked.length > 0 && this.status === 'alive') {
      for (const m of res.newlyUnlocked) {
        this.unlockedMilestoneDays[m.id] = m.unlockedDay ?? this.clock.day;
        this.pushLog(`Marco de vida alcançado: ${m.title} — ${m.description}`);
        this.emitWorldFeedback('info', m.icon, m.title);
      }
      this.cachedMilestonesKey = '';
      this.cachedMilestones = res.milestones.map((m) => Object.freeze({ ...m }));
      return this.cachedMilestones.slice();
    }
    this.cachedMilestonesKey = cacheKey;
    this.cachedMilestones = res.milestones.map((m) => Object.freeze({ ...m }));
    return this.cachedMilestones.slice();
  }

  public getSnapshot(): GameSnapshot {
    return {
      seed: this.world.seed,
      status: this.status,
      speed: this.speed,
      workTimeAccelerated: this.getWorkTimeMultiplier() > 1,
      clock: { ...this.clock },
      player: {
        ...this.player,
        path: this.player.path.map((p) => ({ ...p })),
        activeAction: this.player.activeAction ? { ...this.player.activeAction } : null,
        needs: { ...this.player.needs },
      },
      car: {
        ...this.car,
        damageZones: cloneCarDamageZones(this.car.damageZones),
        tireHealth: this.car.tireHealth ? [...this.car.tireHealth] : undefined,
        wheels: this.car.wheels
          ? [
              { ...this.car.wheels[0] },
              { ...this.car.wheels[1] },
              { ...this.car.wheels[2] },
              { ...this.car.wheels[3] },
            ]
          : undefined,
        headlightDamaged: this.car.headlightDamaged
          ? [this.car.headlightDamaged[0], this.car.headlightDamaged[1]]
          : undefined,
        taillightDamaged: this.car.taillightDamaged
          ? [this.car.taillightDamaged[0], this.car.taillightDamaged[1]]
          : undefined,
      },
      inventory: {
        money: Math.round(this.player.needs.money),
        items: this.inventoryItems.map((s) => ({ ...s })),
        totalItems: countInventoryItems(this.inventoryItems),
        maxItems: INVENTORY_MAX_ITEMS,
      },
      fridgeStock: this.fridgeStock.map((s) => ({ ...s })),
      activeMenu: this.activeMenu ? { ...this.activeMenu } : null,
      visibility: {
        visibleTiles: Array.from(this.visibleTiles),
        exploredTiles: this.getExploredTilesArray(),
        currentBuildingId: this.player.currentBuildingId,
      },
      minimap: {
        playerX: this.player.x,
        playerY: this.player.y,
        facingX: this.player.facingX,
        facingY: this.player.facingY,
        markers: this.staticMinimapMarkers.map((m) => ({ ...m })),
      },
      npcs: this.npcManager.getSnapshots(),
      trafficVehicles: this.trafficManager.getSnapshots(),
      cityPopulations: this.npcManager.getCityPopulations(
        this.world,
        this.trafficManager.getActiveCountByCity(),
      ),
      activeDialogue: this.activeDialogue
        ? {
            ...this.activeDialogue,
            options: this.activeDialogue.options.map((o) => ({ ...o })),
          }
        : null,
      activeEvent: this.activeEvent
        ? {
            ...this.activeEvent,
            npc: this.activeEvent.npc ? { ...this.activeEvent.npc } : null,
            choices: this.activeEvent.choices.map((c) => ({ ...c })),
          }
        : null,
      summary: this.summary ? { ...this.summary } : null,
      logs: this.logs.map((l) => ({ ...l })),
      openDoors: Array.from(this.openDoors),
      lockedDoors: Array.from(this.lockedDoors),
      openWindows: Array.from(this.openWindows),
      closedCurtains: Array.from(this.closedCurtains),
      litRooms: Array.from(this.litRooms),
      carFuel: this.devInfiniteFuel ? MAX_CAR_FUEL : Math.round(this.carFuel),
      carHealth: Math.round(this.carHealth),
      carQuality: getCarQualityTier(this.carHealth),
      devInfiniteFuel: this.devInfiniteFuel,
      searchedContainers: Array.from(this.searchedContainers),
      carTrunkStock: this.carTrunkStock.map((s) => ({ ...s })),
      currentCityId: getCityAtTile(this.player.tileX, this.player.tileY).id,
      currentContainingCityId: getCityContainingTile(this.player.tileX, this.player.tileY)?.id ?? null,
      nearbyInteractions: this.computeNearbyInteractions(),
      activeShopKind: this.activeShopKind,
      activeNotice: this.activeNotice
        ? { title: this.activeNotice.title, lines: [...this.activeNotice.lines] }
        : null,
      weather: { ...this.weather },
      activeAppliances: Array.from(this.activeAppliances),
      worldFeedbackEvents: this.worldFeedbackEvents.map((e) => ({ ...e })),
      relationships: this.getSortedRelationships().slice(),
      hospitalDoctor: this.hospitalDoctor
        ? { ...this.hospitalDoctor, appearance: { ...this.hospitalDoctor.appearance } }
        : null,
      milestones: this.evaluateMilestones(false),
      brokenProps: Array.from(this.brokenProps.values()).map((b) => ({ ...b })),
      collisionEvents: this.collisionEvents.map((e) => ({ ...e })),
      crashDazeTimer: Math.max(0, Math.round(this.crashDazeTimer * 100) / 100),
      unpaidFines: this.unpaidFines,
      fineOverdueDays: this.fineOverdueDays,
      fineStatusTier: this.computeFineStatusTier(),
      skills: cloneSkills(this.skills),
      careerTrack: this.careerTrack,
      careerRank: getCareerRank(this.skills.work.level),
      careerSalary: Math.round(
        getCareerRank(this.skills.work.level).salary *
          getCareerTrackShiftMultiplier(this.careerTrack, this.skills.work.level),
      ),
      dailyObjectives: this.dailyObjectives.map((d) => ({ ...d })),
      availableDeliveries: this.availableDeliveries.map((c) => ({ ...c })),
      activeDelivery: this.activeDelivery ? { ...this.activeDelivery } : null,
      completedDeliveryIds: Array.from(this.completedDeliveryIds),
      lastReadBookDay: { ...this.lastReadBookDay },
      vehicleTierId: this.vehicleTierId,
      ownedVehicleTiers: [...this.ownedVehicleTiers],
      homeUpgrades: [...this.homeUpgrades],
      hasCarInsurance: this.hasCarInsurance,
    };
  }

  public getVisibleChunks(radiusChunks = 1, centerTx?: number, centerTy?: number): Chunk[] {
    const cx =
      typeof centerTx === 'number' && Number.isFinite(centerTx)
        ? Math.round(centerTx)
        : this.player.tileX;
    const cy =
      typeof centerTy === 'number' && Number.isFinite(centerTy)
        ? Math.round(centerTy)
        : this.player.tileY;
    return this.world.getChunksInRadius(cx, cy, radiusChunks);
  }

  public setSpeed(speed: GameSpeed): void {
    if (isValidGameSpeed(speed)) {
      this.speed = speed;
    }
  }

  public setFacing(dx: number, dy: number): void {
    const len = Math.hypot(dx, dy);
    if (!Number.isFinite(len) || len < 0.001) {
      return;
    }
    this.player.facingX = dx / len;
    this.player.facingY = dy / len;
    const angle = Math.atan2(this.player.facingY, this.player.facingX);
    this.player.facingAngle = angle;
    this.player.lookAngle = angle;
    this.player.facingDir = vectorToFacingDirection(this.player.facingX, this.player.facingY);
    this.lastVisibilityFacingAngle = angle;
    this.recomputeVisibility();
  }

  /**
   * Direct manual vehicle control input (throttle, brake/reverse, steer, handbrake).
   * Switches the car to 'manual' control mode while any control is active.
   */
  public setVehicleControls(input: Partial<VehicleControlInput>): void {
    if (this.status === 'dead' || this.activeEvent !== null || this.activeDialogue !== null) {
      this.vehicleInput = createNeutralVehicleInput();
      return;
    }
    this.vehicleInput = sanitizeVehicleInput({ ...this.vehicleInput, ...input });

    if (
      this.car.inCar &&
      (this.vehicleInput.throttle > 0.01 ||
        this.vehicleInput.brake > 0.01 ||
        Math.abs(this.vehicleInput.steer) > 0.01 ||
        this.vehicleInput.handbrake)
    ) {
      this.car.controlMode = 'manual';
      this.player.path = [];
      this.player.activeAction = null;
      this.activeMenu = null;
      this.activeShopKind = null;
      this.activeNotice = null;
      this.ensureSafePlayerPosition();
    }
  }

  /**
   * Direct continuous movement vector for the player on foot (e.g. analog pad or WASD).
   */
  public setPlayerMoveVector(dx: number, dy: number, sprint = false): void {
    if (this.status === 'dead' || this.activeEvent !== null || this.activeDialogue !== null) {
      this.playerMoveInput = { dx: 0, dy: 0, sprint: false };
      return;
    }
    const safeDx = Number.isFinite(dx) ? dx : 0;
    const safeDy = Number.isFinite(dy) ? dy : 0;
    const len = Math.hypot(safeDx, safeDy);

    if (len < 0.05) {
      this.playerMoveInput = { dx: 0, dy: 0, sprint: false };
      return;
    }

    const scale = len > 1 ? 1 / len : 1;
    this.playerMoveInput = {
      dx: safeDx * scale,
      dy: safeDy * scale,
      sprint: Boolean(sprint),
    };

    if (!this.car.inCar) {
      this.ensureSafePlayerPosition();
      this.player.posture = 'standing';
      this.player.path = [];
      this.playerDesiredFacingAngle = null;
      this.playerLookTargetAngle = null;
      this.player.insidePoiId = null;
      this.player.activeAction = null;
      this.player.pendingPoiId = null;
      this.player.pendingFurnitureId = null;
      this.player.pendingNpcId = null;
      this.player.pendingBoardCar = false;
      this.activeMenu = null;
      this.activeShopKind = null;
      this.activeNotice = null;
    }
  }

  private getBlockedRoadTileKeys(): Set<string> {
    const blocked = new Set<string>(this.world.getParkedVehicleTileKeys());
    for (const npc of this.npcManager.getSnapshots()) {
      blocked.add(tileKey(npc.tileX, npc.tileY));
    }
    for (const tv of this.trafficManager.getSnapshots()) {
      blocked.add(tileKey(Math.round(tv.x), Math.round(tv.y)));
    }
    return blocked;
  }

  public enterCar(): boolean {
    if (this.status === 'dead' || this.activeEvent !== null || this.activeDialogue !== null) {
      return false;
    }
    if (this.car.inCar) {
      return true;
    }

    const dist =
      Math.abs(this.player.tileX - this.car.tileX) + Math.abs(this.player.tileY - this.car.tileY);

    const canStepToCarFrom = (adjTx: number, adjTy: number) =>
      this.world.canStepBetween(adjTx, adjTy, this.car.tileX, this.car.tileY);

    const { alreadyAdjacent, path } = findPathToAdjacent(
      (fx, fy, nx, ny) => this.world.canStepBetween(fx, fy, nx, ny),
      (x, y) => this.world.isWalkable(x, y),
      { tx: this.player.tileX, ty: this.player.tileY },
      { tx: this.car.tileX, ty: this.car.tileY },
      canStepToCarFrom,
    );

    if (
      dist <= 3 &&
      this.player.currentBuildingId === null &&
      (alreadyAdjacent || (path.length > 0 && path.length <= 3))
    ) {
      this.boardCarNow();
      return true;
    }

    if (alreadyAdjacent) {
      this.boardCarNow();
      return true;
    }

    if (path.length === 0) {
      return false;
    }

    this.activeMenu = null;
    this.player.insidePoiId = null;
    this.player.activeAction = null;
    this.player.pendingPoiId = null;
    this.player.pendingFurnitureId = null;
    this.player.pendingNpcId = null;
    this.player.pendingBoardCar = true;
    this.player.path = path;
    return true;
  }

  private boardCarNow(): void {
    this.activeMenu = null;
    this.player.insidePoiId = null;
    this.player.activeAction = null;
    this.player.pendingPoiId = null;
    this.player.pendingFurnitureId = null;
    this.player.pendingNpcId = null;
    this.player.pendingBoardCar = false;
    this.player.path = [];
    this.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.playerDesiredFacingAngle = null;
    this.playerLookTargetAngle = null;
    this.vehicleInput = createNeutralVehicleInput();
    this.car.inCar = true;
    this.car.controlMode = 'autopilot';
    this.headlightsManualOverride = false;
    this.car.headlightsOn = this.isDuskOrNight();
    this.car.hornTimer = 0;
    this.player.x = this.car.x;
    this.player.y = this.car.y;
    this.player.tileX = this.car.tileX;
    this.player.tileY = this.car.tileY;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.speed = 0;
    this.player.angularVelocity = 0;
    this.player.gait = 'seated';
    this.player.posture = 'seated';
    this.player.strideAmplitude = 0;
    this.player.bodyLean = 0;
    this.player.lateralLean = 0;
    this.player.facingAngle = this.car.heading;
    this.player.lookAngle = this.car.heading;
    this.player.facingX = Math.cos(this.car.heading);
    this.player.facingY = Math.sin(this.car.heading);
    this.player.facingDir = this.car.facingDir;
    this.lastVisibilityFacingAngle = this.player.facingAngle;
    this.recomputeVisibility();
    this.pushLog('Você entrou no carro. Toque em qualquer rua ou destino para dirigir!');
  }

  public exitCar(): boolean {
    if (
      this.status === 'dead' ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      !this.car.inCar
    ) {
      return false;
    }

    this.player.path = [];
    this.vehicleInput = createNeutralVehicleInput();
    this.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.playerDesiredFacingAngle = null;
    this.playerLookTargetAngle = null;
    this.car.inCar = false;
    this.car.controlMode = 'autopilot';
    this.car.speed = 0;
    this.car.vx = 0;
    this.car.vy = 0;
    this.car.lateralVelocity = 0;
    this.car.angularVelocity = 0;
    this.car.steeringAngle = 0;
    this.car.pitch = 0;
    this.car.roll = 0;
    this.car.brakeLightsOn = false;
    this.car.reverseLightsOn = false;
    this.car.headlightsOn = false;
    this.car.hornTimer = 0;
    this.car.seatbeltFastened = false;
    this.headlightsManualOverride = false;

    this.player.vx = 0;
    this.player.vy = 0;
    this.player.speed = 0;
    this.player.angularVelocity = 0;
    this.player.gait = 'idle';
    this.player.posture = 'standing';
    this.player.strideAmplitude = 0;
    this.player.bodyLean = 0;
    this.player.lateralLean = 0;

    // Prefer stepping out clearly beside the car (1.25 tiles laterally) so 3rd-person camera isn't blocked by the roof
    const rightX = -Math.sin(this.car.heading);
    const rightY = Math.cos(this.car.heading);
    const sideCandidates: ReadonlyArray<[number, number]> = [
      [this.car.x - rightX * 1.25, this.car.y - rightY * 1.25],
      [this.car.x + rightX * 1.25, this.car.y + rightY * 1.25],
    ];
    let placed = false;
    for (const [cx, cy] of sideCandidates) {
      const tx = Math.round(cx);
      const ty = Math.round(cy);
      if (
        this.world.isTileEscapable(tx, ty, this.lockedDoors) &&
        !this.world.isInteriorTile(tx, ty)
      ) {
        this.player.x = cx;
        this.player.y = cy;
        this.player.tileX = tx;
        this.player.tileY = ty;
        placed = true;
        break;
      }
    }

    const offsets: ReadonlyArray<[number, number]> = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    if (!placed) {
      for (const [dx, dy] of offsets) {
        const tx = this.car.tileX + dx;
        const ty = this.car.tileY + dy;
        if (
          this.world.isTileEscapable(tx, ty, this.lockedDoors) &&
          !this.world.isInteriorTile(tx, ty)
        ) {
          this.player.x = tx;
          this.player.y = ty;
          this.player.tileX = tx;
          this.player.tileY = ty;
          placed = true;
          break;
        }
      }
    }
    if (!placed) {
      const safe = this.world.findNearestSafeOutdoorTile(this.car.tileX, this.car.tileY);
      this.player.x = safe.tx;
      this.player.y = safe.ty;
      this.player.tileX = safe.tx;
      this.player.tileY = safe.ty;
    }

    this.recomputeVisibility();
    this.pushLog('Você estacionou e saiu do carro.');
    return true;
  }

  public toggleCar(): boolean {
    return this.car.inCar ? this.exitCar() : this.enterCar();
  }

  /**
   * Toggles the driver seatbelt inside the car. Fastened seatbelt mitigates ~70% of crash trauma.
   */
  public toggleCarSeatbelt(): boolean {
    if (this.status === 'dead' || !this.car.inCar) {
      return false;
    }
    this.car.seatbeltFastened = !this.car.seatbeltFastened;
    this.emitWorldFeedback(
      'info',
      this.car.seatbeltFastened ? '🔒' : '⚠',
      this.car.seatbeltFastened ? 'Cinto colocado' : 'Sem cinto',
      this.car.x,
      this.car.y,
      1.3,
    );
    this.pushLog(
      this.car.seatbeltFastened
        ? 'Cinto de segurança colocado.'
        : 'Você retirou o cinto de segurança.',
    );
    return true;
  }

  private computeFineStatusTier(): FineStatusTier {
    if (this.unpaidFines <= 0) {
      return 'regular';
    }
    if (this.unpaidFines >= FINE_CREDIT_BLOCK_THRESHOLD) {
      return 'bloqueio';
    }
    if (this.fineOverdueDays >= 3 || this.unpaidFines >= FINE_ENFORCEMENT_THRESHOLD) {
      return 'atrasada';
    }
    return 'pendente';
  }

  public setCareerTrack(trackId: CareerTrackId): boolean {
    if (this.status === 'dead') {
      return false;
    }
    if (!CAREER_TRACKS.some((t) => t.id === trackId)) {
      return false;
    }
    this.careerTrack = trackId;
    const def = getCareerTrackDef(trackId);
    this.pushLog(`Trilha de carreira alterada para ${def.label}.`);
    return true;
  }

  /**
   * Pays accumulated unpaid traffic fines using available cash.
   */
  public payTrafficFines(): boolean {
    if (this.status === 'dead' || this.unpaidFines <= 0) {
      return false;
    }
    if (this.player.needs.money <= 0) {
      this.pushLog(`Você precisa de $${this.unpaidFines} para quitar suas multas.`);
      return false;
    }
    const paid = Math.min(this.unpaidFines, Math.round(this.player.needs.money));
    this.player.needs.money = Math.max(0, Math.round((this.player.needs.money - paid) * 100) / 100);
    this.unpaidFines = Math.max(0, this.unpaidFines - paid);
    if (this.unpaidFines === 0) {
      this.fineOverdueDays = 0;
      this.lastFineInterestDay = 0;
    }
    this.emitWorldFeedback('money', '🧾', `-$${paid} multas`, this.player.x, this.player.y, 1.5);
    this.pushLog(
      this.unpaidFines === 0
        ? `Multas quitadas (-$${paid}). Situação regularizada!`
        : `Pagamento parcial de multas (-$${paid}). Restante: $${this.unpaidFines}.`,
    );
    return true;
  }

  private gainSkillXp(id: SkillId, amount: number): void {
    const res = addSkillXp(this.skills, id, amount);
    if (res.leveledUp) {
      const label =
        id === 'driving'
          ? 'Condução'
          : id === 'work'
            ? 'Ofício'
            : id === 'social'
              ? 'Comunicação'
              : id === 'fitness'
                ? 'Preparo Físico'
                : 'Sobrevivência';
      this.emitWorldFeedback('info', '⭐', `${label} Nv.${res.newLevel}`, this.player.x, this.player.y, 1.8);
      this.pushLog(`Habilidade evoluída: ${label} alcançou o nível ${res.newLevel}!`);
      if (id === 'work') {
        const rank = getCareerRank(res.newLevel);
        this.pushLog(`Carreira atual: ${rank.label} (salário $${rank.salary}/turno).`);
      }
    }
  }

  private advanceDailyObjective(kind: DailyObjectiveKind, amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) {
      return;
    }
    for (const obj of this.dailyObjectives) {
      if (obj.kind !== kind || obj.completed) continue;
      obj.progress = Math.min(obj.target, Math.round((obj.progress + amount) * 100) / 100);
      if (obj.progress >= obj.target) {
        obj.completed = true;
        this.player.needs.money += obj.rewardMoney;
        this.gainSkillXp(obj.rewardSkill, obj.rewardXp);
        this.emitWorldFeedback('money', '🎯', `+$${obj.rewardMoney} meta!`, this.player.x, this.player.y, 1.9);
        this.pushLog(`Meta diária concluída: ${obj.title} (+$${obj.rewardMoney}, +${obj.rewardXp} XP)!`);
      }
    }
  }

  private checkDeliveryCompletion(): void {
    const d = this.activeDelivery;
    if (!d || this.status === 'dead') {
      return;
    }
    const currentBuilding = this.world.getBuildingAt(this.player.tileX, this.player.tileY);

    // Phase 1: Require pickup at origin building before completion is allowed
    if (!d.pickedUp) {
      const origin = this.world
        .getFixedWorldData()
        .buildings.find((b) => b.id === d.fromBuildingId);
      const fromTx = d.fromDoorTx ?? origin?.doorTile.tx;
      const fromTy = d.fromDoorTy ?? origin?.doorTile.ty;
      const nearOrigin =
        currentBuilding?.id === d.fromBuildingId ||
        (fromTx !== undefined &&
          fromTy !== undefined &&
          Math.hypot(this.player.x - (fromTx + 0.5), this.player.y - (fromTy + 0.5)) <= 4.5);
      if (nearOrigin) {
        d.pickedUp = true;
        this.emitWorldFeedback('info', '📦', 'Carga coletada', this.player.x, this.player.y, 1.8);
        this.pushLog(`Carga coletada em ${d.fromName}! Agora siga para ${d.toName} (${d.toCityName}).`);
      }
      return;
    }

    // Phase 2: Complete delivery at destination building
    const dist = Math.hypot(this.player.x - (d.toDoorTx + 0.5), this.player.y - (d.toDoorTy + 0.5));
    if (dist <= 4.5 || currentBuilding?.id === d.toBuildingId) {
      const integrity = d.cargoIntegrity ?? (d.damagedDuringTrip ? 60 : 100);
      const integrityFactor = computeDeliveryIntegrityFactor(integrity);
      const isLate =
        d.deadlineMinute !== undefined && this.clock.elapsedMinutes > d.deadlineMinute;
      const lateFactor = isLate ? LATE_DELIVERY_PAYOUT_FACTOR : 1.0;
      const trackMult = getCareerTrackDeliveryMultiplier(
        this.careerTrack,
        this.skills.driving.level,
      );
      const tipMult = getDrivingDeliveryTipMultiplier(this.skills.driving.level);
      const basePayout = Math.round(d.payout * integrityFactor * lateFactor * trackMult * tipMult);
      const bonus = computeDeliveryFragileBonus(
        d.fragile,
        d.fragileBonus,
        integrity,
        d.damagedDuringTrip,
      );
      const weatherBonus =
        this.weather.kind === 'rain' || this.weather.kind === 'storm'
          ? WEATHER_HAZARD_DELIVERY_BONUS
          : 0;
      const total = Math.max(1, basePayout + bonus + weatherBonus);
      this.player.needs.money += total;
      this.completedDeliveryIds.add(d.id);
      this.availableDeliveries = this.availableDeliveries.filter((c) => c.id !== d.id);
      this.activeDelivery = null;
      this.gainSkillXp('driving', 30);
      this.advanceDailyObjective('complete_delivery', 1);
      this.emitWorldFeedback('money', '📦', `+$${total}`, this.player.x, this.player.y, 2.0);
      const tags: string[] = [];
      if (bonus > 0) tags.push(`+$${bonus} frágil`);
      if (weatherBonus > 0) tags.push(`+$${weatherBonus} chuva`);
      if (isLate) tags.push('atraso 70%');
      this.pushLog(
        tags.length > 0
          ? `Entrega concluída em ${d.toName}! +$${total} (${tags.join(', ')}, integridade ${Math.round(integrity)}%).`
          : `Entrega concluída em ${d.toName}! +$${total} (integridade ${Math.round(integrity)}%).`,
      );
      this.evaluateMilestones(true);
    }
  }

  public acceptDeliveryContract(contractId: string): boolean {
    if (this.status === 'dead') {
      return false;
    }
    if (this.activeDelivery) {
      this.pushLog('Conclua ou cancele a entrega atual antes de aceitar outra.');
      return false;
    }
    if (this.completedDeliveryIds.has(contractId)) {
      this.pushLog('Este contrato já foi concluído.');
      return false;
    }
    const contract = this.availableDeliveries.find((c) => c.id === contractId);
    if (!contract) {
      return false;
    }
    this.activeDelivery = {
      ...contract,
      acceptedAtCarHealth: this.carHealth,
      damagedDuringTrip: false,
      pickedUp: false,
      deadlineMinute: computeDeliveryDeadlineMinute(this.clock.elapsedMinutes, contract.distanceTiles),
      cargoIntegrity: 100,
    };
    this.pushLog(
      `Entrega aceita: ${contract.cargoLabel}. Retire em ${contract.fromName} (${contract.fromCityName}) e leve até ${contract.toName} (${contract.toCityName}) por $${contract.payout}.`,
    );
    return true;
  }

  public cancelDeliveryContract(): boolean {
    if (!this.activeDelivery) {
      return false;
    }
    const prev = this.activeDelivery;
    this.activeDelivery = null;
    this.pushLog(`Entrega para ${prev.toName} cancelada.`);
    return true;
  }

  public buyVehicleTier(tierId: VehicleTierId): boolean {
    if (this.status === 'dead') {
      return false;
    }
    const tier = VEHICLE_TIERS.find((t) => t.id === tierId);
    if (!tier) {
      return false;
    }
    if (this.ownedVehicleTiers.includes(tierId)) {
      this.vehicleTierId = tierId;
      this.pushLog(`Veículo selecionado: ${tier.name}.`);
      return true;
    }
    if (this.unpaidFines >= FINE_CREDIT_BLOCK_THRESHOLD) {
      this.pushLog(
        `Crédito bloqueado: quite suas multas ($${this.unpaidFines}) antes de comprar novos veículos.`,
      );
      return false;
    }
    if (this.player.needs.money < tier.price) {
      this.pushLog(`Você precisa de $${tier.price} para adquirir ${tier.name}.`);
      return false;
    }
    this.player.needs.money = Math.max(0, Math.round((this.player.needs.money - tier.price) * 100) / 100);
    this.ownedVehicleTiers.push(tierId);
    this.vehicleTierId = tierId;
    this.emitWorldFeedback('info', '🚗', tier.name, this.player.x, this.player.y, 1.9);
    this.pushLog(`Novo veículo adquirido: ${tier.name} (-$${tier.price})!`);
    return true;
  }

  public buyHomeUpgrade(upgradeId: HomeUpgradeId): boolean {
    if (this.status === 'dead') {
      return false;
    }
    const up = HOME_UPGRADES.find((u) => u.id === upgradeId);
    if (!up || this.homeUpgrades.includes(upgradeId)) {
      return false;
    }
    if (this.unpaidFines >= FINE_CREDIT_BLOCK_THRESHOLD) {
      this.pushLog(
        `Crédito bloqueado: quite suas multas ($${this.unpaidFines}) antes de instalar melhorias.`,
      );
      return false;
    }
    if (this.player.needs.money < up.price) {
      this.pushLog(`Você precisa de $${up.price} para instalar ${up.name}.`);
      return false;
    }
    this.player.needs.money = Math.max(0, Math.round((this.player.needs.money - up.price) * 100) / 100);
    this.homeUpgrades.push(upgradeId);
    this.emitWorldFeedback('info', up.icon, up.name, this.player.x, this.player.y, 1.9);
    this.pushLog(`Melhoria instalada na casa: ${up.icon} ${up.name} (-$${up.price})!`);
    return true;
  }

  public toggleCarInsurance(): boolean {
    if (this.status === 'dead') {
      return false;
    }
    this.hasCarInsurance = !this.hasCarInsurance;
    this.pushLog(
      this.hasCarInsurance
        ? `Seguro automotivo ativado ($${WEEKLY_CAR_INSURANCE_COST}/semana, -50% em reparos).`
        : 'Seguro automotivo cancelado.',
    );
    return true;
  }

  private isDuskOrNight(): boolean {
    return this.clock.hour >= 18 || this.clock.hour < 6;
  }

  private syncCarHeadlightsAuto(): void {
    if (!this.car.inCar) {
      this.car.headlightsOn = false;
      this.headlightsManualOverride = false;
      return;
    }
    if (!this.headlightsManualOverride) {
      this.car.headlightsOn = this.isDuskOrNight();
    }
  }

  private emitWorldFeedback(
    kind: WorldFeedbackKind,
    icon: string,
    label: string,
    x = this.player.x,
    y = this.player.y,
    ttl = 1.8,
  ): void {
    const text = label ? `${icon} ${label}` : icon;
    this.worldFeedbackEvents.push({
      id: this.nextFeedbackId++,
      kind,
      icon,
      label,
      text,
      x,
      y,
      ttl,
      maxTtl: ttl,
    });
    if (this.worldFeedbackEvents.length > 16) {
      this.worldFeedbackEvents.shift();
    }
  }

  public toggleCarHeadlights(): void {
    if (
      this.status === 'dead' ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      !this.car.inCar
    ) {
      return;
    }
    this.car.headlightsOn = !this.car.headlightsOn;
    this.headlightsManualOverride = true;
    this.emitWorldFeedback(
      'headlights',
      '💡',
      this.car.headlightsOn ? 'Faróis ON' : 'Faróis OFF',
      this.car.x,
      this.car.y,
      1.5,
    );
    this.pushLog(this.car.headlightsOn ? 'Faróis do carro ligados.' : 'Faróis do carro desligados.');
  }

  public honkCarHorn(): void {
    if (
      this.status === 'dead' ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      !this.car.inCar
    ) {
      return;
    }
    const hornOnCooldown = this.car.hornTimer > 0;
    const newlyStartledIds: string[] = [];
    if (!hornOnCooldown) {
      for (const npcSnap of this.npcManager.getSnapshots()) {
        if (
          npcSnap.activity === 'at_home' ||
          npcSnap.activity === 'talking' ||
          (npcSnap.alertTimer ?? 0) > 0
        ) {
          continue;
        }
        if (Math.hypot(npcSnap.x - this.car.x, npcSnap.y - this.car.y) <= 8.5) {
          newlyStartledIds.push(npcSnap.id);
        }
      }
    }

    this.car.hornTimer = 1.0;
    const alerted = this.npcManager.reactToCarHorn(this.car.x, this.car.y, 8.5);
    if (newlyStartledIds.length > 0) {
      const city = getCityAtTile(this.car.tileX, this.car.tileY);
      for (const npcId of newlyStartledIds) {
        const entry = this.npcManager.getNpcById(npcId);
        if (!entry) continue;
        let rel = this.npcMemories.get(entry.persona.id);
        if (!rel) {
          rel = createInitialRelationship(
            entry.persona,
            this.clock.day,
            this.clock.elapsedMinutes,
            city.name,
          );
          this.npcMemories.set(entry.persona.id, rel);
        }
        applyAffinityDelta(rel, -4);
        pushNpcMemory(rel, {
          day: this.clock.day,
          kind: 'horn_startled',
          summary: 'Buzinou alto perto de mim na rua!',
        });
        rel.lastMetDay = this.clock.day;
        rel.lastMetMinute = Math.round(this.clock.elapsedMinutes);
        this.relationshipsDirty = true;
      }
    }
    this.emitWorldFeedback('horn', '🔊', 'Buzina!', this.car.x, this.car.y, 1.4);
    this.pushLog(
      alerted > 0
        ? 'Bip-bip! Pedestres próximos ouviram a buzina e abriram espaço.'
        : 'Bip-bip! Você buzinou o carro.',
    );
  }

  private ensureSafePlayerPosition(): boolean {
    if (this.car.inCar) {
      const carInvalid =
        !isInsideFixedWorld(this.car.tileX, this.car.tileY) ||
        isVehicleBlockedTile(this.world, this.car.tileX, this.car.tileY);
      if (carInvalid) {
        const rescuedCar = this.world.findNearestSafeRoadTile(this.car.tileX, this.car.tileY);
        this.car.x = rescuedCar.tx;
        this.car.y = rescuedCar.ty;
        this.car.tileX = rescuedCar.tx;
        this.car.tileY = rescuedCar.ty;
        this.car.speed = 0;
        this.car.vx = 0;
        this.car.vy = 0;
        this.car.lateralVelocity = 0;
        this.car.angularVelocity = 0;
        this.player.x = rescuedCar.tx;
        this.player.y = rescuedCar.ty;
        this.player.tileX = rescuedCar.tx;
        this.player.tileY = rescuedCar.ty;
        this.player.vx = 0;
        this.player.vy = 0;
        this.player.speed = 0;
        this.player.currentBuildingId = null;
        this.player.path = [];
        this.recomputeVisibility();
        this.pushLog('Posição ajustada para um ponto seguro.');
        return true;
      }
      return false;
    }

    if (!this.world.isTileEscapable(this.player.tileX, this.player.tileY, this.lockedDoors)) {
      const rescued = this.world.findNearestSafeOutdoorTile(this.player.tileX, this.player.tileY);
      this.player.x = rescued.tx;
      this.player.y = rescued.ty;
      this.player.tileX = rescued.tx;
      this.player.tileY = rescued.ty;
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.speed = 0;
      this.player.angularVelocity = 0;
      this.player.gait = 'idle';
      this.player.currentBuildingId = this.world.getBuildingAt(rescued.tx, rescued.ty)?.id ?? null;
      this.player.path = [];
      this.recomputeVisibility();
      this.pushLog('Posição ajustada para um ponto seguro.');
      return true;
    }

    return false;
  }

  public setTargetTile(tx: number, ty: number): boolean {
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
      return false;
    }
    if (this.status === 'dead' || this.activeEvent !== null || this.activeDialogue !== null) {
      return false;
    }

    this.ensureSafePlayerPosition();

    const tileX = Math.round(tx);
    const tileY = Math.round(ty);

    this.activeMenu = null;
    this.activeShopKind = null;
    this.activeNotice = null;
    this.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.player.pendingNpcId = null;
    this.player.pendingBoardCar = false;

    // When driving, use collision-avoiding road navigation (stays on wide roads & avoids NPCs)
    if (this.car.inCar) {
      this.car.controlMode = 'autopilot';
      this.vehicleInput = createNeutralVehicleInput();
      if (!this.devInfiniteFuel && this.carFuel <= 0) {
        this.pushLog('Sem combustível! Use o galão de emergência ou saia do carro.');
        return false;
      }
      if (this.carHealth <= 0) {
        this.pushLog('O carro está quebrado! Faça um reparo de emergência ou saia do veículo.');
        return false;
      }
      const carPath = findCarPath(
        (x, y) => this.world.getTile(x, y),
        this.getBlockedRoadTileKeys(),
        { tx: this.car.tileX, ty: this.car.tileY },
        { tx: tileX, ty: tileY },
      );
      if (carPath.length === 0) {
        return false;
      }
      this.player.activeAction = null;
      this.player.pendingPoiId = null;
      this.player.pendingFurnitureId = null;
      this.player.path = carPath;
      return true;
    }

    // Turn smoothly toward tapped point (head leads torso)
    if (Math.hypot(tx - this.player.x, ty - this.player.y) > 0.01) {
      const targetAngle = Math.atan2(ty - this.player.y, tx - this.player.x);
      this.playerDesiredFacingAngle = targetAngle;
      this.playerLookTargetAngle = targetAngle;
    }

    // Tapping directly on the parked car boards it
    if (tileX === this.car.tileX && tileY === this.car.tileY) {
      return this.enterCar();
    }

    const npc = this.npcManager.getVisibleNpcAtTile(tileX, tileY);
    if (npc) {
      return this.interactWithNpc(npc.id);
    }

    const poi = this.world.getPoiAt(tileX, tileY);
    if (poi) {
      return this.triggerPoiAction(poi.id);
    }

    const building = this.world.getBuildingAt(tileX, tileY);
    if (building && building.kind === 'neighbor_house') {
      const doorEdge = this.world.getEdgeBetween(
        building.doorTile.tx,
        building.doorTile.ty,
        building.doorTile.tx,
        building.doorTile.ty - 1,
      );
      if (doorEdge === 'door_locked') {
        if (
          this.player.tileX === building.doorTile.tx &&
          this.player.tileY === building.doorTile.ty
        ) {
          this.pushLog('A porta desta casa está trancada.');
          return false;
        }
        const toDoor = findPath(
          (fx, fy, nx, ny) => this.world.canStepBetween(fx, fy, nx, ny),
          { tx: this.player.tileX, ty: this.player.tileY },
          building.doorTile,
        );
        if (toDoor.length > 0) {
          this.player.insidePoiId = null;
          this.player.activeAction = null;
          this.player.pendingPoiId = null;
          this.player.pendingFurnitureId = null;
          this.player.path = toDoor;
          this.pushLog('A porta desta casa está trancada.');
          return true;
        }
        this.pushLog('A porta desta casa está trancada.');
        return false;
      }
    }

    const furniture = this.world.getFurnitureAt(tileX, tileY);
    if (furniture && furniture.interactive) {
      return this.triggerFurnitureAction(furniture.id);
    }

    if (!this.world.isWalkable(tileX, tileY)) {
      return false;
    }

    if (Math.hypot(tx - this.player.x, ty - this.player.y) < 0.04) {
      return false;
    }

    const canStep = (fx: number, fy: number, nx: number, ny: number) =>
      this.world.canStepBetween(fx, fy, nx, ny);
    const isWalkable = (x: number, y: number) => this.world.isWalkable(x, y);

    // Direct 360-degree straight line if completely unobstructed!
    if (hasClearWalkableLine(canStep, isWalkable, this.player.x, this.player.y, tx, ty)) {
      this.player.posture = 'standing';
      this.player.insidePoiId = null;
      this.player.activeAction = null;
      this.player.pendingPoiId = null;
      this.player.pendingFurnitureId = null;
      this.player.path = [{ tx, ty }];
      return true;
    }

    const rawPath = findPath(
      canStep,
      { tx: this.player.tileX, ty: this.player.tileY },
      { tx: tileX, ty: tileY },
    );

    if (rawPath.length === 0) {
      return false;
    }

    const smoothed = smoothPath(canStep, isWalkable, this.player.x, this.player.y, rawPath, {
      tx,
      ty,
    });

    this.player.posture = 'standing';
    this.player.insidePoiId = null;
    this.player.activeAction = null;
    this.player.pendingPoiId = null;
    this.player.pendingFurnitureId = null;
    this.player.path = smoothed;
    return true;
  }

  /**
   * Continuous hold-and-drag movement toward an exact world point.
   * Avoids accidentally triggering POIs, furniture menus, or locked-door log spam
   * while dragging, and falls back to the nearest walkable point along the ray if
   * the pointer is currently over an unwalkable building or wall.
   */
  public steerTowardTile(tx: number, ty: number): boolean {
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
      return false;
    }
    if (this.status === 'dead' || this.activeEvent !== null || this.activeDialogue !== null) {
      return false;
    }

    this.ensureSafePlayerPosition();

    const tileX = Math.round(tx);
    const tileY = Math.round(ty);

    this.activeMenu = null;
    this.activeShopKind = null;
    this.activeNotice = null;
    this.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.player.pendingBoardCar = false;

    if (this.car.inCar) {
      this.car.controlMode = 'autopilot';
      this.vehicleInput = createNeutralVehicleInput();
      if (!this.devInfiniteFuel && this.carFuel <= 0) {
        this.pushLog('Sem combustível! Use o galão de emergência ou saia do carro.');
        return false;
      }
      if (this.carHealth <= 0) {
        this.pushLog('O carro está quebrado! Faça um reparo de emergência ou saia do veículo.');
        return false;
      }
      const carPath = findCarPath(
        (x, y) => this.world.getTile(x, y),
        this.getBlockedRoadTileKeys(),
        { tx: this.car.tileX, ty: this.car.tileY },
        { tx: tileX, ty: tileY },
      );
      if (carPath.length === 0) {
        return false;
      }
      this.player.activeAction = null;
      this.player.pendingPoiId = null;
      this.player.pendingFurnitureId = null;
      this.player.pendingNpcId = null;
      this.player.path = carPath;
      return true;
    }

    const startX = this.player.x;
    const startY = this.player.y;
    if (Math.hypot(tx - startX, ty - startY) < 0.08) {
      return false;
    }

    const targetAngle = Math.atan2(ty - startY, tx - startX);
    this.playerDesiredFacingAngle = targetAngle;
    this.playerLookTargetAngle = targetAngle;

    const canStep = (fx: number, fy: number, nx: number, ny: number) =>
      this.world.canStepBetween(fx, fy, nx, ny);
    const isWalkable = (x: number, y: number) => this.world.isWalkable(x, y);

    let destX = tx;
    let destY = ty;
    let destTileX = tileX;
    let destTileY = tileY;

    if (!isWalkable(destTileX, destTileY)) {
      const steps = Math.min(256, Math.max(4, Math.ceil(Math.hypot(tx - startX, ty - startY) * 2)));
      let found = false;
      for (let i = steps - 1; i >= 1; i -= 1) {
        const t = i / steps;
        const candX = startX + (tx - startX) * t;
        const candY = startY + (ty - startY) * t;
        const cTileX = Math.round(candX);
        const cTileY = Math.round(candY);
        if (Math.hypot(candX - startX, candY - startY) > 0.1 && isWalkable(cTileX, cTileY)) {
          destX = candX;
          destY = candY;
          destTileX = cTileX;
          destTileY = cTileY;
          found = true;
          break;
        }
      }
      if (!found) {
        return false;
      }
    }

    if (hasClearWalkableLine(canStep, isWalkable, startX, startY, destX, destY)) {
      this.player.posture = 'standing';
      this.player.insidePoiId = null;
      this.player.activeAction = null;
      this.player.pendingPoiId = null;
      this.player.pendingFurnitureId = null;
      this.player.path = [{ tx: destX, ty: destY }];
      return true;
    }

    const rawPath = findPath(
      canStep,
      { tx: this.player.tileX, ty: this.player.tileY },
      { tx: destTileX, ty: destTileY },
    );

    if (rawPath.length === 0) {
      return false;
    }

    this.player.posture = 'standing';
    this.player.insidePoiId = null;
    this.player.activeAction = null;
    this.player.pendingPoiId = null;
    this.player.pendingFurnitureId = null;
    this.player.path = smoothPath(canStep, isWalkable, startX, startY, rawPath, {
      tx: destX,
      ty: destY,
    });
    return true;
  }

  public triggerPoiAction(poiId: string): boolean {
    if (
      this.status === 'dead' ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      this.car.inCar
    ) {
      return false;
    }

    const poi = this.world.getPoiById(poiId);
    if (!poi) {
      return false;
    }

    const commercialBuilding = this.world.getBuildingByPoiId(poi.id);
    if (commercialBuilding) {
      const door = commercialBuilding.doorTile;
      if (
        (this.player.tileX === door.tx && this.player.tileY === door.ty) ||
        this.player.currentBuildingId === commercialBuilding.id
      ) {
        this.player.path = [];
        this.player.pendingPoiId = null;
        this.player.pendingFurnitureId = null;
        return this.startPoiAction(poi);
      }

      const toDoor = findPath(
        (fx, fy, nx, ny) => this.world.canStepBetween(fx, fy, nx, ny),
        { tx: this.player.tileX, ty: this.player.tileY },
        door,
      );
      if (toDoor.length === 0) {
        return false;
      }
      this.player.insidePoiId = null;
      this.player.activeAction = null;
      this.player.path = toDoor;
      this.player.pendingPoiId = poi.id;
      this.player.pendingFurnitureId = null;
      return true;
    }

    const { alreadyAdjacent, path } = findPathToAdjacent(
      (fx, fy, nx, ny) => this.world.canStepBetween(fx, fy, nx, ny),
      (x, y) => this.world.isWalkable(x, y),
      { tx: this.player.tileX, ty: this.player.tileY },
      { tx: poi.tx, ty: poi.ty },
    );

    if (alreadyAdjacent) {
      this.player.path = [];
      this.player.pendingPoiId = null;
      this.player.pendingFurnitureId = null;
      return this.startPoiAction(poi);
    }

    if (path.length === 0) {
      return false;
    }

    this.player.insidePoiId = null;
    this.player.activeAction = null;
    this.player.path = path;
    this.player.pendingPoiId = poi.id;
    this.player.pendingFurnitureId = null;
    return true;
  }

  public triggerFurnitureAction(furnitureId: string): boolean {
    if (
      this.status === 'dead' ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      this.car.inCar
    ) {
      return false;
    }

    const furniture = this.world.getFurnitureById(furnitureId);
    if (!furniture || !furniture.interactive) {
      return false;
    }

    const { alreadyAdjacent, path } = findPathToAdjacent(
      (fx, fy, nx, ny) => this.world.canStepBetween(fx, fy, nx, ny),
      (x, y) => this.world.isWalkable(x, y),
      { tx: this.player.tileX, ty: this.player.tileY },
      { tx: furniture.tx, ty: furniture.ty },
      (adjTx, adjTy) =>
        !isEdgeBlockingMovement(this.world.getEdgeBetween(adjTx, adjTy, furniture.tx, furniture.ty)),
    );

    if (alreadyAdjacent) {
      this.player.path = [];
      this.player.pendingPoiId = null;
      this.player.pendingFurnitureId = null;
      return this.startFurnitureAction(furniture);
    }

    if (path.length === 0) {
      return false;
    }

    this.player.insidePoiId = null;
    this.player.activeAction = null;
    this.player.path = path;
    this.player.pendingPoiId = null;
    this.player.pendingFurnitureId = furniture.id;
    return true;
  }

  public cancelAction(): void {
    if (this.status === 'dead' || this.activeEvent !== null) {
      return;
    }
    this.player.insidePoiId = null;
    this.player.activeAction = null;
    this.player.pendingPoiId = null;
    this.player.pendingFurnitureId = null;
    this.player.pendingNpcId = null;
    this.player.path = [];
    if (!this.car.inCar) {
      this.player.posture = 'standing';
    }
  }

  public interactWithNpc(npcId: string): boolean {
    if (
      this.status === 'dead' ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      this.car.inCar
    ) {
      return false;
    }

    const entry = this.npcManager.getNpcById(npcId);
    if (!entry || entry.npc.activity === 'at_home') {
      return false;
    }

    const dist =
      Math.abs(this.player.tileX - entry.npc.tileX) +
      Math.abs(this.player.tileY - entry.npc.tileY);

    if (dist <= 1) {
      this.player.path = [];
      this.player.pendingPoiId = null;
      this.player.pendingFurnitureId = null;
      this.player.pendingNpcId = null;
      return this.startNpcDialogue(npcId);
    }

    const { alreadyAdjacent, path } = findPathToAdjacent(
      (fx, fy, nx, ny) => this.world.canStepBetween(fx, fy, nx, ny),
      (x, y) => this.world.isWalkable(x, y),
      { tx: this.player.tileX, ty: this.player.tileY },
      { tx: entry.npc.tileX, ty: entry.npc.tileY },
    );

    if (alreadyAdjacent) {
      this.player.path = [];
      this.player.pendingNpcId = null;
      return this.startNpcDialogue(npcId);
    }

    if (path.length === 0) {
      return false;
    }

    this.activeMenu = null;
    this.player.insidePoiId = null;
    this.player.activeAction = null;
    this.player.pendingPoiId = null;
    this.player.pendingFurnitureId = null;
    this.player.pendingNpcId = npcId;
    this.player.path = path;
    return true;
  }

  private startNpcDialogue(npcId: string): boolean {
    if (this.car.inCar || this.activeDialogue !== null) {
      return false;
    }
    const entry = this.npcManager.getNpcById(npcId);
    if (!entry || entry.npc.activity === 'at_home') {
      return false;
    }

    const preTalkActivity = entry.npc.activity;
    const preTalkTarget = entry.npc.activityTarget;

    this.player.vx = 0;
    this.player.vy = 0;
    this.player.speed = 0;
    this.player.angularVelocity = 0;
    this.player.stridePhase = 0;
    this.player.strideAmplitude = 0;
    this.player.bodyLean = 0;
    this.player.lateralLean = 0;
    this.player.gait = 'idle';
    this.player.path = [];
    this.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.playerDesiredFacingAngle = null;
    this.playerLookTargetAngle = null;

    this.npcManager.setTalking(npcId, true, {
      tx: this.player.tileX,
      ty: this.player.tileY,
    });
    this.setFacing(entry.npc.tileX - this.player.tileX, entry.npc.tileY - this.player.tileY);

    const city = getCityAtTile(this.player.tileX, this.player.tileY);
    let rel = this.npcMemories.get(entry.persona.id);
    if (!rel) {
      rel = createInitialRelationship(
        entry.persona,
        this.clock.day,
        this.clock.elapsedMinutes,
        city.name,
      );
      const socialAffBonus =
        getSocialStartingAffinityBonus(this.skills.social.level) +
        (this.careerTrack === 'hospitalidade' ? 2 : 0);
      if (socialAffBonus > 0) {
        applyAffinityDelta(rel, socialAffBonus);
      }
      this.npcMemories.set(entry.persona.id, rel);
    } else {
      applyAbsenceDecay(rel, this.clock.day);
    }
    rel.meetingsCount += 1;

    const firstGiftSlot = this.inventoryItems.find((s) => s.quantity > 0);
    const giftDef = firstGiftSlot ? FOOD_CATALOG[firstGiftSlot.itemId] : undefined;

    this.dialogueUsedTopics = new Set<DialogueTopic>();
    this.dialogueCounter += 1;
    const seed = this.seedHash ^ (this.dialogueCounter * 2654435761) ^ this.clock.day;
    this.dialogueContext = {
      weatherKind: this.weather.kind,
      cityId: city.id,
      npcActivity: preTalkActivity,
      activityTarget: preTalkTarget,
      relationship: rel,
      currentDay: this.clock.day,
      giftItemLabel: giftDef ? `${giftDef.icon} ${giftDef.name}` : undefined,
    };

    this.activeDialogue = createDialogueSession(
      npcId,
      entry.persona,
      this.clock.hour,
      seed,
      this.dialogueContext,
    );

    rel.lastMetDay = this.clock.day;
    rel.lastMetMinute = Math.round(this.clock.elapsedMinutes);
    this.relationshipsDirty = true;

    this.gainSkillXp('social', 8);
    this.advanceDailyObjective('talk_npcs', 1);
    this.pushLog(`Você começou a conversar com ${entry.persona.name}.`);
    return true;
  }

  public selectDialogueOption(optionId: string): boolean {
    if (this.status === 'dead' || !this.activeDialogue) {
      return false;
    }

    if (this.activeDialogue.npcId === HOSPITAL_DOCTOR_NPC_ID) {
      if (optionId === 'hospital:ask_advice') {
        const advice = buildDiagnosisFollowUp(this.lastHospitalCollapseCause ?? 'health_failure');
        this.activeDialogue = {
          ...this.activeDialogue,
          npcText: advice,
          turn: this.activeDialogue.turn + 1,
          options: [
            {
              id: 'hospital:discharge',
              label: 'Obrigado, doutor. Já consigo levantar.',
              tone: 'farewell',
              topic: 'farewell',
            },
          ],
        };
        return true;
      }
      this.closeDialogue();
      return true;
    }

    const entry = this.npcManager.getNpcById(this.activeDialogue.npcId);
    if (!entry) {
      this.closeDialogue();
      return false;
    }

    const rel = this.npcMemories.get(entry.persona.id);

    this.dialogueCounter += 1;
    const seed = this.seedHash ^ (this.dialogueCounter * 2246822519) ^ this.clock.minute;

    const { next, farewellText, chosenTone, chosenTopic } = advanceDialogueSession(
      this.activeDialogue,
      entry.persona,
      optionId,
      this.dialogueUsedTopics,
      seed,
      this.dialogueContext ?? undefined,
    );

    if (rel && chosenTone && chosenTopic && chosenTopic !== 'farewell') {
      const mood = computeNpcDailyMood(entry.persona.id, this.clock.day, this.weather.kind);
      if (chosenTopic === 'gift') {
        const giftSlot = this.inventoryItems.find((s) => s.quantity > 0);
        const giftDef = giftSlot ? FOOD_CATALOG[giftSlot.itemId] : undefined;
        if (giftSlot && giftDef) {
          this.removeItemFromSlots(this.inventoryItems, giftSlot.itemId, 1);
          const reaction = computeGiftReaction(entry.persona.id, giftDef.category);
          applyAffinityDelta(rel, reaction.delta);
          if (reaction.traitNote) {
            pushDiscoveredTrait(rel, reaction.traitNote);
          }
          const summaryText =
            reaction.sentiment === 'loved'
              ? `Adorou receber ${giftDef.icon} ${giftDef.name}!`
              : reaction.sentiment === 'disliked'
                ? `Ficou sem graça ao receber ${giftDef.icon} ${giftDef.name}.`
                : `Me presenteou com ${giftDef.icon} ${giftDef.name}.`;
          pushNpcMemory(rel, {
            day: this.clock.day,
            kind: 'gift',
            summary: summaryText,
          });
          this.emitWorldFeedback(
            'info',
            reaction.sentiment === 'disliked' ? '😕' : '✨',
            reaction.sentiment === 'loved'
              ? 'Adorou!'
              : reaction.sentiment === 'disliked'
                ? 'Estranhou...'
                : 'Agradeceu',
            entry.npc.x,
            entry.npc.y,
            1.6,
          );
          this.pushLog(`Você presenteou ${entry.persona.name} com ${giftDef.icon} ${giftDef.name}.`);
        }
        if (this.dialogueContext) {
          const nextGiftSlot = this.inventoryItems.find((s) => s.quantity > 0);
          const nextGiftDef = nextGiftSlot ? FOOD_CATALOG[nextGiftSlot.itemId] : undefined;
          this.dialogueContext.giftItemLabel = nextGiftDef
            ? `${nextGiftDef.icon} ${nextGiftDef.name}`
            : undefined;
        }
      } else {
        const rawDelta = computeToneAffinityDelta(entry.persona.profile, chosenTone);
        const delta = computeScaledDialogueDelta(rel, rawDelta, this.clock.day, mood);
        applyAffinityDelta(rel, delta);
        if (rel.lastInteractionDay === this.clock.day) {
          rel.interactionsToday = (rel.interactionsToday ?? 0) + 1;
        } else {
          rel.lastInteractionDay = this.clock.day;
          rel.interactionsToday = 1;
          if (delta > 0) {
            rel.trust = Math.min(100, (rel.trust ?? 0) + 6);
          }
        }
        if (chosenTopic === 'rude') {
          pushNpcMemory(rel, {
            day: this.clock.day,
            kind: 'rude',
            summary: 'Foi impaciente e ríspido durante a conversa.',
          });
          this.emitWorldFeedback('info', '💢', 'Incomodou', entry.npc.x, entry.npc.y, 1.5);
        } else if (!rel.knownTopics.includes(chosenTopic)) {
          rel.knownTopics.push(chosenTopic);
          const topicLabels: Record<string, string> = {
            routine: 'rotina',
            work: 'trabalho',
            hobby: 'hobbies',
            neighborhood: 'o bairro',
            advice: 'conselhos de vida',
          };
          pushNpcMemory(rel, {
            day: this.clock.day,
            kind: 'talked_topic',
            summary: `Conversamos sobre ${topicLabels[chosenTopic] ?? chosenTopic}.`,
          });
        }
      }
      this.relationshipsDirty = true;
    }

    if (next === null) {
      const npcId = this.activeDialogue.npcId;
      this.activeDialogue = null;
      this.dialogueContext = null;
      this.dialogueUsedTopics.clear();
      this.npcManager.setTalking(npcId, false);
      if (farewellText) {
        this.pushLog(`${entry.persona.name}: "${farewellText}"`);
      }
      return true;
    }

    this.activeDialogue = rel
      ? { ...next, relationship: toDialogueRelationshipSummary(rel) }
      : next;
    return true;
  }

  public closeDialogue(): void {
    if (!this.activeDialogue) {
      return;
    }
    const npcId = this.activeDialogue.npcId;
    this.activeDialogue = null;
    this.dialogueContext = null;
    this.dialogueUsedTopics.clear();
    if (npcId === HOSPITAL_DOCTOR_NPC_ID) {
      this.player.consciousness = 'awake';
      this.player.posture = 'standing';
      if (this.hospitalBedsideTile) {
        this.player.x = this.hospitalBedsideTile.tx;
        this.player.y = this.hospitalBedsideTile.ty;
        this.player.tileX = this.hospitalBedsideTile.tx;
        this.player.tileY = this.hospitalBedsideTile.ty;
      }
      this.hospitalDoctor = null;
      this.hospitalBedsideTile = null;
      this.recomputeVisibility();
      this.pushLog('Você levantou da maca e recebeu alta do Hospital Saúde Vital.');
      return;
    }
    this.npcManager.setTalking(npcId, false);
  }

  /**
   * Resolves the currently active random event using the deterministic seeded PRNG (INV-BIZ-05).
   */
  public resolveEventChoice(choiceId: string): boolean {
    if (this.status === 'dead' || !this.activeEvent) {
      return false;
    }

    const current = this.activeEvent;
    const roll = deterministicEventRoll(this.world.seed, this.eventRollCounter, 919);
    this.eventRollCounter += 1;

    if (current.id === 'fine_enforcement') {
      if (choiceId === 'pay_fines') {
        const paid = Math.min(this.unpaidFines, Math.max(0, Math.round(this.player.needs.money)));
        this.player.needs.money = Math.max(0, Math.round((this.player.needs.money - paid) * 100) / 100);
        this.unpaidFines = Math.max(0, this.unpaidFines - paid);
        if (this.unpaidFines === 0) {
          this.fineOverdueDays = 0;
          this.lastFineInterestDay = 0;
        }
        this.pushLog(
          this.unpaidFines === 0
            ? `Blitz: você quitou $${paid} e regularizou seu veículo.`
            : paid > 0
              ? `Blitz: você pagou $${paid}. Restante em aberto: $${this.unpaidFines}.`
              : 'Blitz: você recebeu advertência por falta de saldo no momento.',
        );
      } else if (choiceId === 'negotiate_fines') {
        const chance = Math.min(0.85, 0.35 + getSocialNegotiationBonus(this.skills.social.level));
        if (roll < chance) {
          const reduced = Math.max(1, Math.round(this.unpaidFines * 0.25));
          this.unpaidFines = Math.max(0, this.unpaidFines - reduced);
          this.gainSkillXp('social', 15);
          this.pushLog(
            `Você negociou na blitz e conseguiu desconto de -$${reduced} (restante: $${this.unpaidFines}).`,
          );
        } else {
          this.pushLog('O agente manteve o valor integral das multas.');
        }
      } else if (choiceId === 'take_warning') {
        this.pushLog('Blitz: você seguiu viagem com advertência formal.');
      } else {
        return false;
      }
      this.lifeProgressStats.eventsResolved += 1;
      this.activeEvent = null;
      this.lastFineEnforcementMinute = this.clock.elapsedMinutes;
      this.nextEventCheckMinute = this.clock.elapsedMinutes + EVENT_COOLDOWN_MINUTES;
      this.evaluateMilestones(true);
      return true;
    }

    const outcome = resolveRandomEventChoice(current.id, choiceId, this.player.needs, roll);
    if (!outcome) {
      return false;
    }

    this.player.needs.health = clampNeed(this.player.needs.health + outcome.healthDelta);
    this.player.needs.energy = clampNeed(this.player.needs.energy + outcome.energyDelta);
    this.player.needs.money = Math.max(0, this.player.needs.money + outcome.moneyDelta);
    this.lifeProgressStats.eventsResolved += 1;
    this.pushLog(outcome.message);

    this.activeEvent = null;
    this.nextEventCheckMinute = this.clock.elapsedMinutes + EVENT_COOLDOWN_MINUTES;

    if (outcome.killed || this.player.needs.health <= 0) {
      this.triggerPermadeath(outcome.deathCause ?? 'npc_attack');
    } else {
      this.evaluateMilestones(true);
    }

    return true;
  }

  private isPlayerCritical(): boolean {
    const { health, energy, hunger } = this.player.needs;
    return (
      health <= CRITICAL_NEED_THRESHOLD ||
      energy <= CRITICAL_NEED_THRESHOLD ||
      hunger <= CRITICAL_NEED_THRESHOLD
    );
  }

  private getWorkTimeMultiplier(): number {
    if (this.player.activeAction?.kind === 'work' && !this.isPlayerCritical()) {
      return WORK_TIME_MULTIPLIER;
    }
    return 1;
  }

  /**
   * Advances simulation by dtSeconds (INV-SIM-01, INV-SIM-02, INV-BIZ-12).
   */
  public step(dtSeconds: number): void {
    if (
      this.status === 'dead' ||
      this.speed === 0 ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      !Number.isFinite(dtSeconds) ||
      dtSeconds <= 0
    ) {
      return;
    }

    const clampedDt = Math.min(dtSeconds, MAX_STEP_DT_SECONDS);
    const totalEffectiveDt = clampedDt * this.speed;
    const wasInActiveAction = this.player.activeAction !== null;
    const sliceCount = wasInActiveAction
      ? 1
      : Math.max(1, Math.ceil(totalEffectiveDt / MAX_PHYSICS_SLICE_DT));
    const sliceDt = totalEffectiveDt / sliceCount;
    const sliceRealDt = clampedDt / sliceCount;

    for (let s = 0; s < sliceCount; s += 1) {
      if (
        !this.isAlive() ||
        this.activeEvent !== null ||
        this.activeDialogue !== null
      ) {
        break;
      }

      const workMultiplier = this.getWorkTimeMultiplier();
      const effectiveTimeRate =
        workMultiplier > 1
          ? Math.min(MAX_COMBINED_WORK_SPEED, this.speed * workMultiplier)
          : this.speed;
      const deltaGameMinutes = sliceRealDt * effectiveTimeRate * GAME_MINUTES_PER_REAL_SECOND;
      const deltaHours = deltaGameMinutes / 60;

      this.clock = advanceClock(this.clock, deltaGameMinutes);
      this.weather = stepWeather(this.world.seed, this.weather, this.clock.elapsedMinutes);
      this.simElapsedSec += sliceRealDt;
      if (this.crashDazeTimer > 0) {
        this.crashDazeTimer = Math.max(0, this.crashDazeTimer - sliceRealDt);
      }
      if (this.unbuckledWarnCooldown > 0) {
        this.unbuckledWarnCooldown = Math.max(0, this.unbuckledWarnCooldown - sliceRealDt);
      }
      if (this.collisionEvents.length > 0) {
        for (let ci = this.collisionEvents.length - 1; ci >= 0; ci -= 1) {
          this.collisionEvents[ci]!.ttl -= sliceRealDt;
          if (this.collisionEvents[ci]!.ttl <= 0) {
            this.collisionEvents.splice(ci, 1);
          }
        }
      }
      if (this.car.hornTimer > 0) {
        this.car.hornTimer = Math.max(0, this.car.hornTimer - sliceDt);
      }
      this.syncCarHeadlightsAuto();
      if (this.worldFeedbackEvents.length > 0) {
        let writeIdx = 0;
        for (let i = 0; i < this.worldFeedbackEvents.length; i += 1) {
          const ev = this.worldFeedbackEvents[i]!;
          ev.ttl -= sliceDt;
          if (ev.ttl > 0) {
            this.worldFeedbackEvents[writeIdx++] = ev;
          }
        }
        this.worldFeedbackEvents.length = writeIdx;
      }

      if (this.player.activeAction) {
        this.advanceActiveAction(deltaGameMinutes);
      } else {
        this.advanceMovement(sliceDt, sliceRealDt);
      }

      const npcDt = wasInActiveAction ? Math.min(sliceDt, MAX_PHYSICS_SLICE_DT) : sliceDt;
      const hourFloat = this.clock.hour + this.clock.minute / 60;
      const activeNpcPositions = this.npcManager.getOutdoorPositions();
      this.trafficManager.step(this.world, npcDt, {
        elapsedMinutes: this.clock.elapsedMinutes,
        hour: hourFloat,
        weather: this.weather,
        playerX: this.player.x,
        playerY: this.player.y,
        playerInCar: this.car.inCar,
        carX: this.car.x,
        carY: this.car.y,
        carHeading: this.car.heading,
        carSpeed: this.car.speed,
        pedestrians: activeNpcPositions,
        residents: this.npcManager.getPopulationCensus(this.world).residents,
      });

      this.npcManager.step(
        this.world,
        npcDt,
        hourFloat,
        this.weather,
        {
          playerX: this.player.x,
          playerY: this.player.y,
          playerInCar: this.car.inCar,
          carX: this.car.x,
          carY: this.car.y,
          carVx: this.car.vx,
          carVy: this.car.vy,
          carSpeed: this.car.speed,
          carHeading: this.car.heading,
          trafficCars: this.trafficManager.getAvoidanceList(),
          playerArmed: this.player.equippedWeaponId !== null,
          getRelationshipTier: (personaId: string) =>
            this.npcMemories.get(personaId)?.tier ?? null,
        },
      );

      const npcHits = this.npcManager.consumeCombatHits();
      for (const hit of npcHits) {
        if (this.car.inCar) {
          break;
        }
        this.lastHealthLossSource = 'other';
        this.player.needs.health = clampNeed(this.player.needs.health - hit.damage);
        this.addPlayerInjury(hit.injuryKind, hit.damage >= 15 ? 2 : 1);
        this.emitWorldFeedback('combat', '💥', `-${hit.damage} ❤️`);
        this.pushLog(`${hit.npcName} revidou e feriu você (-${hit.damage} saúde)!`);
      }

      if (this.player.injuries.length > 0) {
        const bleedDrain = computeBleedingDrainPerMinute(this.player.injuries) * deltaGameMinutes;
        if (bleedDrain > 0) {
          this.player.needs.health = clampNeed(this.player.needs.health - bleedDrain);
        }
        const isResting =
          this.player.activeAction?.kind === 'bed' || this.player.posture === 'lying';
        this.player.injuries = stepInjuries(this.player.injuries, deltaGameMinutes, isResting);
        this.player.limpFactor = computeLimpFactor(this.player.injuries);
      }

      const underPorch = this.isUnderExteriorPorch(this.player.x, this.player.y);
      const isSheltered =
        this.car.inCar ||
        this.player.currentBuildingId !== null ||
        this.player.insidePoiId !== null ||
        underPorch;
      const isRestingNow =
        this.player.activeAction?.kind === 'bed' || this.player.posture === 'lying';
      const expRes = stepWeatherExposure(
        {
          wetness: this.player.wetness,
          hasCold: this.player.hasCold,
          coldMinutesRemaining: this.coldMinutesRemaining,
        },
        this.weather.kind,
        this.weather.intensity,
        isSheltered,
        isRestingNow,
        deltaGameMinutes,
      );
      this.player.wetness = expRes.wetness;
      this.player.hasCold = expRes.hasCold;
      this.coldMinutesRemaining = expRes.coldMinutesRemaining;
      if (expRes.extraEnergyDrainPerHour > 0) {
        this.player.needs.energy = clampNeed(
          this.player.needs.energy - expRes.extraEnergyDrainPerHour * deltaHours,
        );
      }
      if (expRes.justCaughtCold) {
        this.pushLog('Você ficou tempo demais na chuva e pegou um resfriado. Descanse em casa ou tome vitaminas.');
      } else if (expRes.justRecovered) {
        this.pushLog('Seu resfriado melhorou e você se sente bem novamente.');
      }

      if (this.clock.day !== this.dailyObjectivesDay) {
        this.dailyObjectivesDay = this.clock.day;
        this.dailyObjectives = generateDailyObjectives(this.world.seed, this.clock.day);
        this.availableDeliveries = generateDeliveryContracts(this.world.seed, this.clock.day).filter(
          (c) => !this.completedDeliveryIds.has(c.id),
        );
        if (this.unpaidFines > 0) {
          this.fineOverdueDays += 1;
          if (
            this.fineOverdueDays >= 3 &&
            (this.lastFineInterestDay === 0 || this.clock.day - this.lastFineInterestDay >= 7)
          ) {
            const interest = Math.min(50, Math.max(1, Math.round(this.unpaidFines * 0.1)));
            this.unpaidFines += interest;
            this.lastFineInterestDay = this.clock.day;
            this.pushLog(
              `Juros de atraso sobre multas (+$${interest}). Total em aberto: $${this.unpaidFines}.`,
            );
          }
        } else {
          this.fineOverdueDays = 0;
          this.lastFineInterestDay = 0;
        }
      }

      const bill = evaluateWeeklyLivingCost(
        this.clock.day,
        this.lastLivingCostDay,
        this.player.needs.money,
      );
      if (bill.due) {
        this.lastLivingCostDay = this.clock.day;
        const hasSolar = this.homeUpgrades.includes('solar_panels');
        const adjustedBill = hasSolar
          ? Math.round(bill.amountCharged * 0.6)
          : bill.amountCharged;
        if (adjustedBill > 0) {
          this.player.needs.money = Math.max(0, this.player.needs.money - adjustedBill);
        }
        if (bill.powerCut && !hasSolar) {
          const home = this.world.getFixedWorldData().buildings.find((b) => b.kind === 'player_home');
          if (home) {
            for (const roomKey of Array.from(this.litRooms)) {
              if (roomKey.startsWith(`${home.id}:`)) {
                this.litRooms.delete(roomKey);
              }
            }
          }
          this.pushLog(
            `Contas semanais da casa ($45): saldo insuficiente (-$${adjustedBill}). A luz de casa foi desligada temporariamente.`,
          );
        } else {
          this.pushLog(
            hasSolar
              ? `Contas semanais da casa com desconto solar (-40%): -$${adjustedBill}.`
              : `Contas semanais da casa pagas automaticamente (-$${adjustedBill}).`,
          );
        }
        if (this.hasCarInsurance) {
          if (this.player.needs.money >= WEEKLY_CAR_INSURANCE_COST) {
            this.player.needs.money -= WEEKLY_CAR_INSURANCE_COST;
            this.pushLog(`Seguro automotivo semanal renovado (-$${WEEKLY_CAR_INSURANCE_COST}).`);
          } else {
            this.hasCarInsurance = false;
            this.pushLog('Seguro automotivo cancelado por saldo insuficiente.');
          }
        }
      }

      this.checkDeliveryCompletion();
      this.applyNeedChanges(deltaHours);
      this.checkPermadeath();

      if (this.status === 'alive') {
        this.checkRandomEvents();
        this.evaluateMilestones(true);
      }
    }

    // Real-time combat timers drained ONCE per step() instead of per physics slice
    if (this.player.attackCooldown > 0) {
      this.player.attackCooldown = Math.max(0, this.player.attackCooldown - clampedDt);
    }
    if (this.player.attackSwingTimer > 0) {
      this.player.attackSwingTimer = Math.max(0, this.player.attackSwingTimer - clampedDt);
    }
  }

  private recomputeVisibility(): void {
    const building = this.world.getBuildingAt(this.player.tileX, this.player.tileY);
    this.player.currentBuildingId = building?.id ?? null;

    if (
      this.player.currentBuildingId !== null &&
      !this.lifeProgressStats.visitedBuildingIds.includes(this.player.currentBuildingId) &&
      this.lifeProgressStats.visitedBuildingIds.length < 64
    ) {
      this.lifeProgressStats.visitedBuildingIds.push(this.player.currentBuildingId);
    }

    const containingCity = getCityContainingTile(this.player.tileX, this.player.tileY);
    if (
      containingCity &&
      !this.lifeProgressStats.visitedCityIds.includes(containingCity.id)
    ) {
      this.lifeProgressStats.visitedCityIds.push(containingCity.id);
    }

    const radius = this.player.currentBuildingId ? VISION_RADIUS_INDOOR : VISION_RADIUS_OUTDOOR;

    this.visibleTiles = computeVisibleTiles({
      origin: { tx: this.player.tileX, ty: this.player.tileY },
      facingX: this.player.facingX,
      facingY: this.player.facingY,
      radius,
      getEdgeBetween: (fx, fy, tx, ty) => this.world.getEdgeBetween(fx, fy, tx, ty),
      isCurtainClosed: (fx, fy, tx, ty) => {
        const eKey = getEdgeKeyBetween(fx, fy, tx, ty);
        return eKey !== null && this.closedCurtains.has(eKey);
      },
    });

    for (const key of this.visibleTiles) {
      if (this.exploredTiles.has(key)) {
        continue;
      }
      const [sx, sy] = key.split(',');
      const tx = Number(sx);
      const ty = Number(sy);
      if (this.world.isInteriorTile(tx, ty)) {
        this.exploredTiles.add(key);
        this.exploredTilesDirty = true;
      }
    }
  }

  private haltPlayerAndCarForEvent(): void {
    this.player.path = [];
    this.player.pendingPoiId = null;
    this.player.pendingFurnitureId = null;
    this.player.activeAction = null;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.speed = 0;
    this.player.angularVelocity = 0;
    this.player.strideAmplitude = 0;
    this.player.bodyLean = 0;
    this.player.lateralLean = 0;
    this.player.gait = this.car.inCar ? 'seated' : 'idle';
    this.playerDesiredFacingAngle = null;
    this.playerLookTargetAngle = null;
    this.car.speed = 0;
    this.car.vx = 0;
    this.car.vy = 0;
    this.car.lateralVelocity = 0;
    this.car.angularVelocity = 0;
    this.car.brakeLightsOn = false;
    this.car.reverseLightsOn = false;
    this.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.vehicleInput = createNeutralVehicleInput();
  }

  private checkRandomEvents(): void {
    if (!this.enableRandomEvents || this.activeEvent !== null) {
      return;
    }
    // Never ambush the player inside their own home or a commercial building (work/market)
    if (this.player.currentBuildingId !== null || this.player.insidePoiId !== null) {
      return;
    }
    if (this.clock.elapsedMinutes < this.nextEventCheckMinute) {
      return;
    }

    const roll = deterministicEventRoll(this.world.seed, this.eventRollCounter, 313);
    const currentRollCounter = this.eventRollCounter;
    this.eventRollCounter += 1;
    this.nextEventCheckMinute = this.clock.elapsedMinutes + EVENT_CHECK_INTERVAL_MINUTES;

    if (roll < this.randomEventChance) {
      const npcTile = findNpcSpawnTile(
        { tx: this.player.tileX, ty: this.player.tileY },
        (tx, ty) => this.world.canStepBetween(this.player.tileX, this.player.tileY, tx, ty),
      );
      this.haltPlayerAndCarForEvent();
      this.activeEvent = createHostileStrangerEvent(npcTile, this.player.needs);
      this.pushLog('Um desconhecido armado surgiu no seu caminho!');
      return;
    }

    if (this.everydayEventChance > 0) {
      if (
        this.car.inCar &&
        this.unpaidFines >= FINE_ENFORCEMENT_THRESHOLD &&
        this.clock.elapsedMinutes - this.lastFineEnforcementMinute >= 360
      ) {
        const stopRoll = deterministicEventRoll(this.world.seed, currentRollCounter, 811);
        if (stopRoll < 0.35) {
          this.haltPlayerAndCarForEvent();
          this.lastFineEnforcementMinute = this.clock.elapsedMinutes;
          this.activeEvent = createFineEnforcementEvent(
            this.unpaidFines,
            this.player.needs.money,
            this.skills.social.level,
          );
          this.pushLog('Blitz de trânsito: regularização de multas solicitada.');
          return;
        }
      }

      const everydayRoll = deterministicEventRoll(this.world.seed, currentRollCounter, 709);
      if (everydayRoll < this.everydayEventChance) {
        const everydayId = this.car.inCar
          ? pickDrivingEventId(
              this.world.seed,
              currentRollCounter,
              getCityContainingTile(this.car.tileX, this.car.tileY) === null || this.carHealth < 85,
            )
          : pickOnFootEventId(this.world.seed, currentRollCounter);
        const ev = createEverydayEvent(everydayId, this.player.needs);
        this.haltPlayerAndCarForEvent();
        this.activeEvent = ev;
        this.pushLog(`Momento inesperado: ${ev.title}.`);
      }
    }
  }

  /**
   * Pure core check for exterior front porch/awning shelter so standing under a roof
   * overhang prevents rain wetness accumulation (matching 3D umbrella canopy suppression).
   */
  public isUnderExteriorPorch(x: number, y: number): boolean {
    const fixed = this.world.getFixedWorldData();
    for (const b of fixed.buildings) {
      const doorX = b.doorTile.tx;
      const maxY = b.maxTy;
      if (Math.abs(x - doorX) <= 1.25 && y >= maxY - 0.1 && y <= maxY + 1.35) {
        return true;
      }
    }
    return false;
  }

  public closeFoodMenu(): void {
    if (this.activeMenu?.kind === 'market') {
      this.player.insidePoiId = null;
    }
    this.activeMenu = null;
    this.activeShopKind = null;
  }

  public closeNotice(): void {
    this.activeNotice = null;
  }

  public buyFoodItem(itemId: FoodItemId): boolean {
    const shopKind: ShopKind | null =
      this.activeMenu?.shopKind ?? (this.activeMenu?.kind === 'market' ? 'market' : null);
    if (
      this.status === 'dead' ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      this.car.inCar ||
      !shopKind
    ) {
      return false;
    }
    return this.executeShopPurchase(shopKind, itemId);
  }

  public buyShopItem(shopKind: ShopKind, itemId: FoodItemId): boolean {
    if (
      this.status === 'dead' ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      this.car.inCar
    ) {
      return false;
    }
    if (this.activeShopKind !== shopKind) {
      const building = this.world.getBuildingAt(this.player.tileX, this.player.tileY);
      const insideMatching = building !== null && getShopKindForBuilding(building.kind) === shopKind;
      if (!insideMatching) {
        return false;
      }
      this.activeMenu = {
        kind: shopKind,
        title: building.name,
        shopKind,
      };
      this.activeShopKind = shopKind;
    }
    return this.executeShopPurchase(shopKind, itemId);
  }

  private executeShopPurchase(shopKind: ShopKind, itemId: FoodItemId): boolean {
    const catalog = SHOP_CATALOGS[shopKind];
    if (!catalog || !catalog.items.includes(itemId)) {
      return false;
    }
    const item = FOOD_CATALOG[itemId];
    if (!item) {
      return false;
    }
    const discount = Math.min(
      0.3,
      getSocialShopDiscount(this.skills.social.level) +
        getCareerTrackShopExtraDiscount(this.careerTrack, this.skills.social.level),
    );
    const effectivePrice =
      discount > 0 ? Math.max(1, Math.round(item.price * (1 - discount))) : item.price;
    if (this.player.needs.money < effectivePrice) {
      this.pushLog(`Sem dinheiro suficiente ($${effectivePrice}) para comprar ${item.name}.`);
      return false;
    }
    if (countInventoryItems(this.inventoryItems) >= INVENTORY_MAX_ITEMS) {
      this.pushLog(`Inventário cheio (${INVENTORY_MAX_ITEMS} itens).`);
      return false;
    }

    this.player.needs.money = Math.max(0, this.player.needs.money - effectivePrice);
    this.addItemToSlots(this.inventoryItems, itemId, 1);
    this.pushLog(
      discount > 0
        ? `Comprou ${item.icon} ${item.name} (-$${effectivePrice}, desconto social!).`
        : `Comprou ${item.icon} ${item.name} (-$${effectivePrice}).`,
    );
    return true;
  }

  public takeFromFridge(itemId: FoodItemId): boolean {
    if (
      this.status === 'dead' ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      this.car.inCar ||
      this.activeMenu?.kind !== 'fridge'
    ) {
      return false;
    }
    const item = FOOD_CATALOG[itemId];
    if (!item) {
      return false;
    }
    const stockSlot = this.fridgeStock.find((s) => s.itemId === itemId);
    if (!stockSlot || stockSlot.quantity <= 0) {
      this.pushLog(`${item.name} acabou na geladeira.`);
      return false;
    }
    if (countInventoryItems(this.inventoryItems) >= INVENTORY_MAX_ITEMS) {
      this.pushLog(`Inventário cheio (${INVENTORY_MAX_ITEMS} itens).`);
      return false;
    }

    this.removeItemFromSlots(this.fridgeStock, itemId, 1);
    this.addItemToSlots(this.inventoryItems, itemId, 1);
    this.pushLog(`Pegou ${item.icon} ${item.name} da geladeira.`);
    return true;
  }

  public storeInCarTrunk(itemId: FoodItemId): boolean {
    if (
      this.status === 'dead' ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      this.activeMenu?.kind !== 'car_trunk'
    ) {
      return false;
    }
    const item = FOOD_CATALOG[itemId];
    if (!item) {
      return false;
    }
    const invSlot = this.inventoryItems.find((s) => s.itemId === itemId);
    if (!invSlot || invSlot.quantity <= 0) {
      return false;
    }
    if (countInventoryItems(this.carTrunkStock) >= CAR_TRUNK_MAX_ITEMS) {
      this.pushLog(`Porta-malas cheio (${CAR_TRUNK_MAX_ITEMS} itens).`);
      return false;
    }

    this.removeItemFromSlots(this.inventoryItems, itemId, 1);
    this.addItemToSlots(this.carTrunkStock, itemId, 1);
    this.pushLog(`Guardou ${item.icon} ${item.name} no porta-malas.`);
    return true;
  }

  public takeFromCarTrunk(itemId: FoodItemId): boolean {
    if (
      this.status === 'dead' ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      this.activeMenu?.kind !== 'car_trunk'
    ) {
      return false;
    }
    const item = FOOD_CATALOG[itemId];
    if (!item) {
      return false;
    }
    const trunkSlot = this.carTrunkStock.find((s) => s.itemId === itemId);
    if (!trunkSlot || trunkSlot.quantity <= 0) {
      this.pushLog(`${item.name} não está no porta-malas.`);
      return false;
    }
    if (countInventoryItems(this.inventoryItems) >= INVENTORY_MAX_ITEMS) {
      this.pushLog(`Inventário cheio (${INVENTORY_MAX_ITEMS} itens).`);
      return false;
    }

    this.removeItemFromSlots(this.carTrunkStock, itemId, 1);
    this.addItemToSlots(this.inventoryItems, itemId, 1);
    this.pushLog(`Retirou ${item.icon} ${item.name} do porta-malas.`);
    return true;
  }

  public consumeInventoryItem(itemId: FoodItemId): boolean {
    if (this.status === 'dead' || this.activeEvent !== null || this.activeDialogue !== null) {
      return false;
    }
    const item = FOOD_CATALOG[itemId];
    if (!item) {
      return false;
    }
    if (isWeaponItem(itemId)) {
      return this.equipWeapon(this.player.equippedWeaponId === itemId ? null : itemId);
    }
    const slot = this.inventoryItems.find((s) => s.itemId === itemId);
    if (!slot || slot.quantity <= 0) {
      return false;
    }

    const isReusableBook = itemId === 'city_guide' || itemId === 'novel_book';
    if (isReusableBook) {
      if (this.lastReadBookDay[itemId] === this.clock.day) {
        this.pushLog(`Você já leu ${item.name} hoje. Volte amanhã para aproveitar novamente.`);
        return false;
      }
      this.lastReadBookDay[itemId] = this.clock.day;
      const energyGain = item.energyRestore;
      const healthGain = item.healthRestore;
      if (energyGain > 0) {
        this.player.needs.energy = clampNeed(this.player.needs.energy + energyGain);
      }
      if (healthGain > 0) {
        this.player.needs.health = clampNeed(this.player.needs.health + healthGain);
      }
      if (itemId === 'city_guide') {
        this.gainSkillXp('survival', 12);
        this.gainSkillXp('driving', 10);
        const city = getCityAtTile(this.player.tileX, this.player.tileY);
        const revealed = this.revealCityLandmarkTiles(city.id);
        this.pushLog(
          `Leu ${item.icon} ${item.name} (+${energyGain} energia, +${healthGain} saúde, +12 Sobrevivência, +10 Condução${revealed > 0 ? `, ${revealed} locais revelados no mapa` : ''}).`,
        );
      } else {
        this.gainSkillXp('social', 22);
        let coldMsg = '';
        if (this.player.hasCold && this.coldMinutesRemaining > 0) {
          this.coldMinutesRemaining = Math.max(0, this.coldMinutesRemaining - 120);
          if (this.coldMinutesRemaining <= 0) {
            this.player.hasCold = false;
            coldMsg = ', resfriado aliviado';
          } else {
            coldMsg = ', menos estresse do resfriado';
          }
        }
        this.pushLog(
          `Leu ${item.icon} ${item.name} (+${energyGain} energia, +${healthGain} saúde, +22 Comunicação${coldMsg}).`,
        );
      }
      return true;
    }

    this.removeItemFromSlots(this.inventoryItems, itemId, 1);
    const nutritious = isNutritiousFood(itemId);
    const junk = isJunkFood(itemId);
    const kitchenMult =
      this.homeUpgrades.includes('chef_kitchen') &&
      (item.category === 'food' || item.category === 'bakery' || item.category === 'drink')
        ? 1.2
        : 1.0;
    const survivalMult = nutritious ? getSurvivalRecoveryMultiplier(this.skills.survival.level) : 1.0;
    const hungerGain = Math.round(item.hungerRestore * kitchenMult * survivalMult);
    const energyGain = Math.round(item.energyRestore * survivalMult);
    const healthGain = Math.round(item.healthRestore * survivalMult) + (nutritious && item.category !== 'medical' ? 2 : 0);

    if (hungerGain > 0) {
      this.player.needs.hunger = clampNeed(this.player.needs.hunger + hungerGain);
    }
    if (energyGain > 0) {
      this.player.needs.energy = clampNeed(this.player.needs.energy + energyGain);
    }
    if (junk) {
      this.player.needs.energy = clampNeed(this.player.needs.energy - 2);
    }
    if (healthGain > 0) {
      this.player.needs.health = clampNeed(this.player.needs.health + healthGain);
    }
    if (nutritious) {
      this.gainSkillXp('survival', 12);
      if (item.category !== 'medical') {
        this.advanceDailyObjective('eat_nutritious', 1);
      }
    }
    let treatedMsg = '';
    if (itemId === 'vitamins' && this.player.hasCold) {
      this.player.hasCold = false;
      this.coldMinutesRemaining = 0;
      treatedMsg = ', resfriado aliviado';
    }
    if (itemId === 'bandage' || itemId === 'first_aid_kit') {
      const res = treatInjuriesWithMedicalItem(this.player.injuries, itemId);
      this.player.injuries = res.injuries;
      this.player.limpFactor = computeLimpFactor(this.player.injuries);
      if (res.treatedCount > 0) {
        this.gainSkillXp('survival', 16 * res.treatedCount);
        treatedMsg = res.treatedCount === 1 ? ', 1 ferimento tratado' : `, ${res.treatedCount} ferimentos tratados`;
      }
    }
    const verb =
      item.category === 'drink'
        ? 'Tomou'
        : item.category === 'medical'
          ? 'Usou'
          : item.category === 'book'
            ? 'Leu'
            : 'Comeu';
    const parts: string[] = [];
    if (hungerGain > 0) parts.push(`+${hungerGain} fome`);
    if (energyGain > 0) parts.push(`+${energyGain} energia`);
    if (junk) parts.push('-2 energia');
    if (healthGain > 0) parts.push(`+${healthGain} saúde`);
    const suffix = parts.length > 0 || treatedMsg ? ` (${parts.join(', ')}${treatedMsg})` : '';
    this.pushLog(`${verb} ${item.icon} ${item.name}${suffix}.`);
    return true;
  }

  private revealCityLandmarkTiles(cityId: CityId): number {
    let newlyRevealed = 0;
    const fixed = this.world.getFixedWorldData();
    for (const b of fixed.buildings) {
      if (b.cityId !== cityId) continue;
      if (b.kind === 'neighbor_house') continue;
      for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
        for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
          const key = `${tx},${ty}`;
          if (!this.exploredTiles.has(key)) {
            this.exploredTiles.add(key);
            newlyRevealed += 1;
          }
        }
      }
    }
    if (newlyRevealed > 0) {
      this.exploredTilesDirty = true;
    }
    return newlyRevealed;
  }

  public equipWeapon(itemId: FoodItemId | null): boolean {
    if (this.status === 'dead') {
      return false;
    }
    if (itemId === null) {
      if (this.player.equippedWeaponId !== null) {
        const prev = FOOD_CATALOG[this.player.equippedWeaponId];
        this.player.equippedWeaponId = null;
        this.pushLog(`Guardou ${prev?.icon ?? ''} ${prev?.name ?? 'arma'}.`);
      }
      return true;
    }
    if (!isWeaponItem(itemId)) {
      return false;
    }
    const slot = this.inventoryItems.find((s) => s.itemId === itemId);
    if (!slot || slot.quantity <= 0) {
      return false;
    }
    this.player.equippedWeaponId = itemId;
    const item = FOOD_CATALOG[itemId];
    this.pushLog(`Equipou ${item.icon} ${item.name}.`);
    return true;
  }

  public attackNearestNpc(targetNpcId?: string): boolean {
    if (
      this.status === 'dead' ||
      this.car.inCar ||
      this.activeEvent !== null ||
      this.activeDialogue !== null
    ) {
      return false;
    }
    const weaponId = this.player.equippedWeaponId;
    if (!weaponId || !isWeaponItem(weaponId)) {
      return false;
    }
    const weapon = FOOD_CATALOG[weaponId];
    const stats = weapon.weaponStats;
    if (!stats || this.player.attackCooldown > 0) {
      return false;
    }
    if (this.player.needs.energy < stats.energyCost) {
      this.pushLog('Sem energia suficiente para golpear.');
      return false;
    }

    let targetId = targetNpcId;
    if (!targetId) {
      const nearest = this.npcManager.findNearestConsciousNpc(
        this.player.x,
        this.player.y,
        stats.range + 0.45,
      );
      if (!nearest) {
        this.player.attackCooldown = stats.cooldownSeconds * 0.5;
        this.player.attackSwingTimer = 0.28;
        this.player.needs.energy = clampNeed(this.player.needs.energy - Math.ceil(stats.energyCost * 0.5));
        return false;
      }
      targetId = nearest.id;
    }

    const targetSnap = this.npcManager.getSnapshots().find((n) => n.id === targetId);
    if (!targetSnap || targetSnap.combatState === 'incapacitated') {
      return false;
    }
    const dist = Math.hypot(targetSnap.x - this.player.x, targetSnap.y - this.player.y);
    if (dist > stats.range + 0.65) {
      this.pushLog('Alvo fora de alcance.');
      return false;
    }

    this.player.attackCooldown = stats.cooldownSeconds;
    this.player.attackSwingTimer = 0.32;
    this.player.needs.energy = clampNeed(this.player.needs.energy - stats.energyCost);
    this.playerDesiredFacingAngle = Math.atan2(
      targetSnap.y - this.player.y,
      targetSnap.x - this.player.x,
    );

    const outcome = this.npcManager.applyPlayerMeleeAttack(
      targetId,
      stats.damage,
      this.player.x,
      this.player.y,
    );
    if (!outcome) {
      return false;
    }

    this.emitWorldFeedback('combat', weapon.icon, `-${stats.damage}`);
    const city = getCityAtTile(this.player.tileX, this.player.tileY);

    // Record permanent assault memory on victim
    const victimPersona = this.npcManager
      .getPopulationCensus(this.world)
      .residents.find((r) => r.persona.id === outcome.target.personaId)?.persona;
    if (victimPersona) {
      let rec = this.npcMemories.get(victimPersona.id);
      if (!rec) {
        rec = createInitialRelationship(
          victimPersona,
          this.clock.day,
          this.clock.elapsedMinutes,
          city.name,
        );
        this.npcMemories.set(victimPersona.id, rec);
      }
      applyAffinityDelta(rec, -60);
      rec.lastMetDay = this.clock.day;
      rec.lastMetMinute = Math.round(this.clock.elapsedMinutes);
      pushNpcMemory(rec, {
        day: this.clock.day,
        kind: 'assaulted',
        summary: `Foi agredido por você no Dia ${this.clock.day} com ${weapon.name}.`,
      });
      this.relationshipsDirty = true;
    }

    // Record witness memories
    for (const witness of outcome.witnesses) {
      const wPersona = this.npcManager
        .getPopulationCensus(this.world)
        .residents.find((r) => r.persona.id === witness.personaId)?.persona;
      if (wPersona) {
        let wRec = this.npcMemories.get(wPersona.id);
        if (!wRec) {
          wRec = createInitialRelationship(
            wPersona,
            this.clock.day,
            this.clock.elapsedMinutes,
            city.name,
          );
          this.npcMemories.set(wPersona.id, wRec);
        }
        applyAffinityDelta(wRec, -35);
        wRec.lastMetDay = this.clock.day;
        wRec.lastMetMinute = Math.round(this.clock.elapsedMinutes);
        pushNpcMemory(wRec, {
          day: this.clock.day,
          kind: 'witnessed_assault',
          summary: `Presenciou você agredindo ${outcome.target.name} no Dia ${this.clock.day}.`,
        });
        this.relationshipsDirty = true;
      }
    }

    if (outcome.incapacitated) {
      this.pushLog(`Você atingiu ${outcome.target.name} com ${weapon.name} e o deixou desacordado.`);
    } else if (outcome.reaction === 'fighting') {
      this.pushLog(`Você feriu ${outcome.target.name} (-${stats.damage}) — ele está revidando!`);
    } else {
      this.pushLog(`Você feriu ${outcome.target.name} (-${stats.damage}) — ele fugiu em pânico!`);
    }

    return true;
  }

  private addPlayerInjury(kind: InjuryKind, severity: 1 | 2 | 3 = 1): void {
    const existing = this.player.injuries.find((i) => i.kind === kind && !i.treated);
    if (existing) {
      existing.severity = Math.min(3, Math.max(existing.severity, severity) + 1) as 1 | 2 | 3;
      existing.remainingMinutes = Math.min(1440, existing.remainingMinutes + 180);
    } else if (this.player.injuries.length < MAX_ACTIVE_INJURIES) {
      this.interactionCounter += 1;
      this.player.injuries.push(
        createInjury(`inj:${this.clock.day}:${this.interactionCounter}`, kind, severity),
      );
    }
    this.player.limpFactor = computeLimpFactor(this.player.injuries);
  }

  private addItemToSlots(slots: InventorySlot[], itemId: FoodItemId, qty: number): void {
    const existing = slots.find((s) => s.itemId === itemId);
    if (existing) {
      existing.quantity += qty;
    } else {
      slots.push({ itemId, quantity: qty });
    }
  }

  private removeItemFromSlots(slots: InventorySlot[], itemId: FoodItemId, qty: number): void {
    const idx = slots.findIndex((s) => s.itemId === itemId);
    if (idx === -1) {
      return;
    }
    const slot = slots[idx]!;
    slot.quantity -= qty;
    if (slot.quantity <= 0) {
      slots.splice(idx, 1);
    }
  }

  private startPoiAction(poi: Poi): boolean {
    if (poi.kind === 'market') {
      this.player.insidePoiId = poi.id;
      this.activeMenu = { kind: 'market', title: poi.name, shopKind: 'market' };
      this.activeShopKind = 'market';
      this.pushLog(`Entrou em ${poi.name}. Escolha o que comprar.`);
      return true;
    } else if (poi.kind === 'home') {
      this.pushLog(`Descansando em ${poi.name}...`);
    } else if (poi.kind === 'work') {
      this.player.insidePoiId = poi.id;
      this.pushLog(`Entrou em ${poi.name} para trabalhar...`);
    }

    const duration = ACTION_DURATION_MINUTES[poi.kind];
    const action: ActiveAction = {
      kind: poi.kind,
      poiId: poi.id,
      poiName: poi.name,
      remainingMinutes: duration,
      totalMinutes: duration,
    };
    this.player.activeAction = action;
    return true;
  }

  private startFurnitureAction(furniture: FurnitureProp): boolean {
    if (furniture.kind === 'fridge') {
      this.activeMenu = { kind: 'fridge', title: furniture.name };
      this.activeShopKind = null;
      this.pushLog('Abriu a geladeira de casa.');
      return true;
    }
    if (furniture.kind === 'cash_register' || furniture.kind === 'desk') {
      const building = this.world.getBuildingAt(furniture.tx, furniture.ty);
      if (building?.poiId) {
        const poi = this.world.getPoiById(building.poiId);
        if (poi) {
          return this.startPoiAction(poi);
        }
      }
      if (furniture.kind === 'cash_register' && building) {
        const shopKind = getShopKindForBuilding(building.kind);
        if (shopKind) {
          this.activeMenu = { kind: shopKind, title: building.name, shopKind };
          this.activeShopKind = shopKind;
          this.pushLog(`Abriu o balcão de ${building.name}.`);
          return true;
        }
      }
      return false;
    }
    if (furniture.kind !== 'bed') {
      return false;
    }

    this.player.posture = 'lying';
    this.pushLog('Deitou na cama para descansar...');

    const duration = ACTION_DURATION_MINUTES[furniture.kind];
    this.player.activeAction = {
      kind: furniture.kind,
      poiId: furniture.id,
      poiName: furniture.name,
      remainingMinutes: duration,
      totalMinutes: duration,
    };
    return true;
  }

  private advanceActiveAction(deltaGameMinutes: number): void {
    const action = this.player.activeAction;
    if (!action) {
      return;
    }

    const appliedMinutes = Math.min(deltaGameMinutes, action.remainingMinutes);
    const fraction = appliedMinutes / action.totalMinutes;
    const needs = this.player.needs;

    if (action.kind === 'home' || action.kind === 'bed') {
      const bedMult = this.homeUpgrades.includes('quality_bed') ? 1.25 : 1.0;
      needs.energy = clampNeed(needs.energy + 48 * bedMult * fraction);
      if (needs.hunger > 50 && needs.energy > 50) {
        needs.health = clampNeed(needs.health + 15 * bedMult * fraction);
      }
    } else if (action.kind === 'work') {
      needs.energy = clampNeed(needs.energy - 22 * fraction);
      needs.hunger = clampNeed(needs.hunger - 14 * fraction);
    } else if (action.kind === 'market') {
      needs.hunger = clampNeed(needs.hunger + 50 * fraction);
    } else if (action.kind === 'fridge') {
      const kitchenMult = this.homeUpgrades.includes('chef_kitchen') ? 1.2 : 1.0;
      needs.hunger = clampNeed(needs.hunger + 35 * kitchenMult * fraction);
    }

    action.remainingMinutes -= appliedMinutes;

    if (action.remainingMinutes <= 0.001) {
      if (action.kind === 'work') {
        const trackMult = getCareerTrackShiftMultiplier(this.careerTrack, this.skills.work.level);
        const grossPay = Math.round(getCareerRank(this.skills.work.level).salary * trackMult);
        let garnished = 0;
        if (this.unpaidFines >= FINE_CREDIT_BLOCK_THRESHOLD) {
          garnished = Math.min(this.unpaidFines, Math.max(0, Math.floor(grossPay * 0.2)));
          garnished = Math.min(garnished, Math.max(0, grossPay - 1));
          this.unpaidFines = Math.max(0, this.unpaidFines - garnished);
          if (this.unpaidFines === 0) {
            this.fineOverdueDays = 0;
            this.lastFineInterestDay = 0;
          }
        }
        const netPay = Math.max(1, grossPay - garnished);
        needs.money += netPay;
        this.lifeProgressStats.shiftsCompleted += 1;
        this.gainSkillXp('work', 35);
        this.advanceDailyObjective('work_shift', 1);
        this.emitWorldFeedback('money', '💵', `+$${netPay}`);
        this.pushLog(
          garnished > 0
            ? `Turno concluído em ${action.poiName} (+$${netPay}, -$${garnished} retidos para multas).`
            : `Turno concluído em ${action.poiName} (+$${netPay}).`,
        );
        this.evaluateMilestones(true);
      } else if (action.kind === 'home' || action.kind === 'bed') {
        this.emitWorldFeedback('energy', '⚡', 'Descansado');
        this.pushLog('Descanso concluído. Você se sente revigorado.');
      } else if (action.kind === 'market') {
        this.pushLog(`Refeição concluída em ${action.poiName}.`);
      } else if (action.kind === 'fridge') {
        this.pushLog('Lanche em casa concluído.');
      }
      this.player.activeAction = null;
      this.player.insidePoiId = null;
      if (!this.car.inCar) {
        this.player.posture = 'standing';
      }
    }
  }

  private advanceMovement(effectiveDt: number, realDt = effectiveDt): void {
    if (this.car.inCar) {
      this.advanceVehicleMovement(effectiveDt, realDt);
    } else {
      this.advanceOnFootMovement(effectiveDt);
    }
  }

  private advanceVehicleMovement(effectiveDt: number, realDt = effectiveDt): void {
    const isActive =
      this.player.path.length > 0 ||
      this.car.controlMode === 'manual' ||
      Math.abs(this.car.speed) > 0.01 ||
      Math.abs(this.car.lateralVelocity) > 0.01 ||
      Math.abs(this.car.angularVelocity) > 0.01 ||
      Math.abs(this.car.yawSpinVelocity ?? 0) > 0.01 ||
      Math.abs(this.car.pitch) > 0.005 ||
      Math.abs(this.car.roll) > 0.005 ||
      Math.abs(this.car.steeringAngle) > 0.005;

    if (!isActive) {
      this.car.brakeLightsOn = false;
      this.car.reverseLightsOn = false;
      return;
    }

    const prevTileX = this.car.tileX;
    const prevTileY = this.car.tileY;
    const hadFuel = this.carFuel > 0;

    let controlInput = createNeutralVehicleInput();
    if (this.car.controlMode === 'autopilot') {
      if (this.player.path.length > 0) {
        // Dynamic road obstacle reroute on next 6 waypoints
        const blocked = this.getBlockedRoadTileKeys();
        const lookCount = Math.min(6, this.player.path.length);
        let pathBlocked = false;
        for (let i = 0; i < lookCount; i += 1) {
          const wp = this.player.path[i]!;
          if (blocked.has(tileKey(wp.tx, wp.ty))) {
            pathBlocked = true;
            break;
          }
        }
        if (pathBlocked) {
          const finalGoal = this.player.path[this.player.path.length - 1]!;
          const reroute = findCarPath(
            (x, y) => this.world.getTile(x, y),
            blocked,
            { tx: this.car.tileX, ty: this.car.tileY },
            finalGoal,
          );
          this.player.path = reroute;
        }
      }

      if (this.player.path.length > 0) {
        const auto = computeAutopilotInput(this.car, this.player.path, this.world, {
          traffic: this.trafficManager.getDynamicColliders(),
          pedestrians: this.npcManager.getOutdoorPositions(),
        });
        controlInput = auto.input;
      } else if (Math.abs(this.car.speed) > 0.05) {
        // Handbrake hold brings both forward and reverse monotonically to 0 without gear overshoot
        controlInput = { throttle: 0, brake: 0, steer: 0, handbrake: true };
      }
    } else {
      controlInput = this.vehicleInput;
    }

    const hadHealth = this.carHealth > 0;
    const prevTier = getCarQualityTier(this.carHealth);
    const cond = getCarConditionModifiers(this.carHealth);
    if (this.carCollisionCooldown > 0) {
      this.carCollisionCooldown = Math.max(0, this.carCollisionCooldown - realDt);
    }

    const vehicleTier = getVehicleTierDef(this.vehicleTierId);
    const stepRes = stepVehiclePhysics(this.car, effectiveDt, {
      world: this.world,
      weather: this.weather,
      hasFuel: this.devInfiniteFuel || this.carFuel > 0,
      carHealth: this.carHealth,
      input: controlInput,
      maxForwardSpeedOverride:
        this.car.controlMode === 'autopilot'
          ? VEHICLE_AUTOPILOT_CRUISE_SPEED + vehicleTier.topSpeedBonus * 0.5
          : vehicleTier.topSpeedBonus > 0
            ? VEHICLE_MAX_FORWARD_SPEED + vehicleTier.topSpeedBonus
            : undefined,
      dynamicVehicles: this.trafficManager.getDynamicColliders(),
      brokenPropIds: this.brokenPropIds,
      simSeconds: this.simElapsedSec,
      vehicleTier: {
        id: vehicleTier.id,
        mass: vehicleTier.mass,
        wheelbase: vehicleTier.wheelbase,
        accelRate: vehicleTier.accelRate,
        brakeDecel: vehicleTier.brakeDecel,
        gripMult: vehicleTier.gripMult,
        steerRate: vehicleTier.steerRate,
      },
    });

    // Apply real rigid-body momentum transfer, pushout & damage to struck traffic vehicles
    if (stepRes.trafficImpulses) {
      for (const imp of stepRes.trafficImpulses) {
        this.trafficManager.applyCollisionImpulse(imp.id, imp.dvx, imp.dvy, imp.dOmega, {
          pushX: imp.pushX,
          pushY: imp.pushY,
          damage: imp.damage,
          zone: imp.zone,
        });
      }
    }

    // Persist newly knocked-down / broken deformable urban props
    if (stepRes.brokenProps) {
      for (const bp of stepRes.brokenProps) {
        if (!this.brokenPropIds.has(bp.id)) {
          this.brokenPropIds.add(bp.id);
          this.brokenProps.set(bp.id, {
            ...bp,
            brokenAtMinute: this.clock.elapsedMinutes,
          });
          const label = getBrokenPropLabel(bp.kind);
          this.emitWorldFeedback('info', bp.kind === 'fire_hydrant' ? '💦' : '💥', label, bp.tx, bp.ty, 1.8);
          this.pushLog(label);
        }
      }
    }

    // Unbuckled driving reminder
    if (
      !this.car.seatbeltFastened &&
      Math.abs(this.car.speed) > 2.5 &&
      this.unbuckledWarnCooldown <= 0
    ) {
      this.unbuckledWarnCooldown = 25;
      this.pushLog('Aviso: você está dirigindo sem cinto de segurança (tecla B).');
    }

    // Sync player position & facing to car
    this.player.x = this.car.x;
    this.player.y = this.car.y;
    this.player.tileX = this.car.tileX;
    this.player.tileY = this.car.tileY;
    this.player.vx = this.car.vx;
    this.player.vy = this.car.vy;
    this.player.speed = Math.abs(this.car.speed);
    this.player.facingAngle = this.car.heading;
    this.player.lookAngle = this.car.heading;
    this.player.angularVelocity = this.car.angularVelocity;
    this.player.facingX = Math.cos(this.car.heading);
    this.player.facingY = Math.sin(this.car.heading);
    this.player.facingDir = this.car.facingDir;
    this.player.gait = 'seated';

    // Continuous fuel deduction scaled by car condition, tier & driving skill
    const fuelMult =
      cond.fuelConsumptionMult *
      vehicleTier.fuelEfficiency *
      getDrivingFuelMultiplier(this.skills.driving.level);
    if (stepRes.distanceTraveled > 0) {
      this.lifeProgressStats.carTilesDriven =
        Math.round((this.lifeProgressStats.carTilesDriven + stepRes.distanceTraveled) * 100) / 100;
      this.gainSkillXp('driving', stepRes.distanceTraveled * 0.6);
      this.advanceDailyObjective('drive_tiles', stepRes.distanceTraveled);
    }
    if (this.devInfiniteFuel) {
      this.carFuel = MAX_CAR_FUEL;
    } else if (stepRes.distanceTraveled > 0 && this.carFuel > 0) {
      this.carFuel = Math.max(
        0,
        Math.round((this.carFuel - stepRes.distanceTraveled * CAR_FUEL_PER_TILE * fuelMult) * 100) /
          100,
      );
      if (hadFuel && this.carFuel <= 0) {
        this.player.path = [];
        this.pushLog(
          'O combustível acabou! Abasteça no Posto Sol ou use o galão de emergência.',
        );
      }
    }

    // Urban speeding fine (> 9.8 tiles/s inside city streets, cooldown scales with Driving Lv.4+)
    const speedingCooldown = 180 + getDrivingFineCooldownBonusMinutes(this.skills.driving.level);
    if (
      Math.abs(this.car.speed) > 9.8 &&
      this.clock.elapsedMinutes - this.lastSpeedingFineMinute >= speedingCooldown
    ) {
      const cityNow = getCityContainingTile(this.car.tileX, this.car.tileY);
      if (cityNow !== null) {
        this.lastSpeedingFineMinute = this.clock.elapsedMinutes;
        this.unpaidFines += 30;
        this.emitWorldFeedback('info', '🚨', 'Multa +$30', this.car.x, this.car.y, 1.9);
        this.pushLog('Radar urbano: excesso de velocidade na cidade (+$30 de multa).');
      }
    }

    // Car health: directional zone collision damage, ALL feedback events & occupant crash trauma
    if (stepRes.collided && this.carCollisionCooldown <= 0) {
      const evList = stepRes.events && stepRes.events.length > 0 ? stepRes.events : [];
      let primaryEv = evList[0];
      for (const ev of evList) {
        if (!primaryEv || ev.impactSpeed > primaryEv.impactSpeed) {
          primaryEv = ev;
        }
      }
      const mat = primaryEv?.material ?? 'rigid_structure';
      const zone = primaryEv?.zone ?? 'front';
      const dmg =
        Math.round(
          computeCollisionDamage(stepRes.impactSpeed, mat) * vehicleTier.armorFactor * 100,
        ) / 100;
      if (dmg > 0) {
        applyDirectionalZoneDamage(this.car.damageZones, zone, dmg);
        this.carHealth = computeZoneWeightedHealth(this.car.damageZones);
        this.carCollisionCooldown = CAR_COLLISION_COOLDOWN_SECONDS;
        if (this.activeDelivery && this.activeDelivery.pickedUp) {
          const curIntegrity = this.activeDelivery.cargoIntegrity ?? 100;
          const loss = dmg * (this.activeDelivery.fragile ? 2.5 : 1.0);
          const nextIntegrity = Math.max(0, Math.round((curIntegrity - loss) * 10) / 10);
          this.activeDelivery.cargoIntegrity = nextIntegrity;
          if (nextIntegrity < 85) {
            this.activeDelivery.damagedDuringTrip = true;
          }
        }

        const significantEvs = evList.filter((ev) => ev === primaryEv || ev.impactSpeed >= 1.0);
        const toEmit = significantEvs.length > 0 ? significantEvs : primaryEv ? [primaryEv] : [];
        for (const ev of toEmit) {
          this.collisionEvents.push({
            id: this.nextCollisionEventId++,
            x: ev.impactX,
            y: ev.impactY,
            normalX: ev.normalX,
            normalY: ev.normalY,
            magnitude: ev.impactSpeed,
            material: ev.material,
            zone: ev.zone,
            brokenPropKind: ev.brokenProp?.kind,
            hitTraffic: Boolean(ev.hitTrafficId),
            ttl: 0.65,
            relVx: ev.relVx,
            relVy: ev.relVy,
            impulseMagnitude: ev.impulseMagnitude,
            isParkedVehicle: ev.isParkedVehicle,
            glassBroken: ev.glassBroken,
            sparkCount: ev.sparkCount,
          });
        }
        if (toEmit.length === 0) {
          this.collisionEvents.push({
            id: this.nextCollisionEventId++,
            x: this.car.x,
            y: this.car.y,
            normalX: 0,
            normalY: -1,
            magnitude: stepRes.impactSpeed,
            material: mat,
            zone,
            ttl: 0.65,
          });
        }

        const zoneLabel = getCarDamageZoneLabel(zone);
        this.emitWorldFeedback(
          'info',
          '💥',
          `-${Math.round(dmg)}% (${zoneLabel})`,
          this.car.x,
          this.car.y,
          1.6,
        );
        this.pushLog(
          `Batida (${zoneLabel}) — dano ${Math.round(dmg)}%, condição: ${getCarQualityLabel(getCarQualityTier(this.carHealth))}.`,
        );

        // Occupant physical crash trauma on rigid/vehicle impacts, mitigated by seatbelt
        const trauma =
          mat !== 'deformable_prop'
            ? computeOccupantCrashTrauma(stepRes.impactSpeed, this.car.seatbeltFastened)
            : { healthLoss: 0, injuryKind: null, injurySeverity: 1 as const, dazeSeconds: 0 };
        if (trauma.healthLoss > 0) {
          this.lastHealthLossSource = 'car_crash';
          this.player.needs.health = Math.max(0, this.player.needs.health - trauma.healthLoss);
          this.crashDazeTimer = Math.max(this.crashDazeTimer, trauma.dazeSeconds);
          if (trauma.injuryKind) {
            this.addPlayerInjury(trauma.injuryKind, trauma.injurySeverity);
          }
          this.pushLog(
            this.car.seatbeltFastened
              ? `O cinto protegeu você na batida (-${trauma.healthLoss} saúde).`
              : `Impacto sem cinto! Você se feriu (-${trauma.healthLoss} saúde).`,
          );
          this.checkPermadeath(true);
        }
      }
    }

    // Pedestrian hit check (active outdoor NPCs, with wall check, drag & light hood/windshield dent)
    if (Math.abs(this.car.speed) >= 1.6) {
      const hitRes = this.npcManager.applyVehiclePedestrianHit(
        this.car.x,
        this.car.y,
        this.car.vx,
        this.car.vy,
        this.car.speed,
        this.world,
      );
      if (hitRes) {
        const hitSpeed = Math.abs(this.car.speed);
        const hitZone: 'front' | 'rear' = this.car.speed >= 0 ? 'front' : 'rear';
        // Subtle drag + light hood/rear dent on pedestrian impact
        this.car.speed *= 0.92;
        this.car.vx *= 0.92;
        this.car.vy *= 0.92;
        applyDirectionalZoneDamage(this.car.damageZones, hitZone, Math.min(4, hitSpeed * 0.4));
        this.carHealth = computeZoneWeightedHealth(this.car.damageZones);

        this.unpaidFines += PEDESTRIAN_HIT_FINE;
        this.collisionEvents.push({
          id: this.nextCollisionEventId++,
          x: hitRes.x,
          y: hitRes.y,
          normalX: -Math.cos(this.car.heading) * (this.car.speed >= 0 ? 1 : -1),
          normalY: -Math.sin(this.car.heading) * (this.car.speed >= 0 ? 1 : -1),
          magnitude: hitSpeed,
          material: 'deformable_prop',
          zone: hitZone,
          hitPedestrian: true,
          glassBroken: hitSpeed >= 6.5,
          impulseMagnitude: hitSpeed * vehicleTier.mass * 0.35,
          ttl: 0.65,
        });
        const cityNow = getCityAtTile(this.player.tileX, this.player.tileY);
        const allResidents = this.npcManager.getPopulationCensus(this.world).residents;
        const recordHitMemory = (personaId: string, kind: 'assaulted' | 'witnessed_assault', delta: number, summary: string) => {
          const persona = allResidents.find((r) => r.persona.id === personaId)?.persona;
          if (!persona) return;
          let rec = this.npcMemories.get(persona.id);
          if (!rec) {
            rec = createInitialRelationship(persona, this.clock.day, this.clock.elapsedMinutes, cityNow.name);
            this.npcMemories.set(persona.id, rec);
          }
          applyAffinityDelta(rec, delta);
          rec.lastMetDay = this.clock.day;
          rec.lastMetMinute = Math.round(this.clock.elapsedMinutes);
          pushNpcMemory(rec, { day: this.clock.day, kind, summary });
          this.relationshipsDirty = true;
        };
        recordHitMemory(
          hitRes.target.personaId,
          'assaulted',
          -60,
          `Foi atropelado por você no Dia ${this.clock.day}.`,
        );
        for (const w of hitRes.witnesses) {
          recordHitMemory(
            w.personaId,
            'witnessed_assault',
            -35,
            `Testemunhou um atropelamento de ${hitRes.target.name} no Dia ${this.clock.day}.`,
          );
        }
        this.emitWorldFeedback('health', '🚨', `Multa +$${PEDESTRIAN_HIT_FINE}`, hitRes.x, hitRes.y, 2.0);
        this.pushLog(
          `Atropelamento! ${hitRes.target.name} foi atingido${hitRes.incapacitated ? ' gravemente' : ''}. Multa de trânsito: +$${PEDESTRIAN_HIT_FINE}.`,
        );
      }
    }

    if (this.carHealth > 0 && (stepRes.distanceTraveled > 0 || controlInput.handbrake)) {
      const wear = computeDrivingWear(
        stepRes.distanceTraveled,
        this.car.surface,
        this.weather.kind,
        controlInput.handbrake,
        effectiveDt,
        Math.abs(this.car.speed),
      );
      if (wear > 0) {
        distributeWearAcrossZones(this.car.damageZones, wear);
        this.carHealth = computeZoneWeightedHealth(this.car.damageZones);
      }
    }

    const nextTier = getCarQualityTier(this.carHealth);
    if (hadHealth && this.carHealth <= 0) {
      this.player.path = [];
      this.emitWorldFeedback('info', '🔧', 'Carro quebrado!', this.car.x, this.car.y, 2.0);
      this.pushLog(
        'O carro quebrou! Use o reparo de emergência ou conserte no posto para voltar a dirigir.',
      );
    } else if (nextTier !== prevTier && (nextTier === 'desgastado' || nextTier === 'critico')) {
      this.pushLog(
        `Qualidade do carro caiu para ${getCarQualityLabel(nextTier)} (${Math.round(this.carHealth)}%).`,
      );
    }

    const tileChanged = this.car.tileX !== prevTileX || this.car.tileY !== prevTileY;
    if (tileChanged) {
      this.player.stepsTaken += 1;
    }

    const angleChanged =
      Math.abs(wrapAngle(this.player.facingAngle - this.lastVisibilityFacingAngle)) > 0.14;
    if (tileChanged || angleChanged) {
      this.lastVisibilityFacingAngle = this.player.facingAngle;
      this.recomputeVisibility();
    }
    if (tileChanged) {
      this.npcManager.syncNearbyResidents(
        this.world,
        this.player.tileX,
        this.player.tileY,
        this.clock.hour + this.clock.minute / 60,
      );
    }
  }

  private advanceOnFootMovement(effectiveDt: number): void {
    const manualMag = Math.hypot(this.playerMoveInput.dx, this.playerMoveInput.dy);
    const hasManualInput = manualMag >= 0.05;
    const hasPath = this.player.path.length > 0;
    const strideSettled =
      this.player.stridePhase === 0 || Math.abs(this.player.stridePhase - Math.PI) < 1e-4;

    if (
      !hasManualInput &&
      !hasPath &&
      this.playerDesiredFacingAngle === null &&
      this.playerLookTargetAngle === null &&
      this.player.speed === 0 &&
      Math.abs(this.player.angularVelocity) < 0.01 &&
      Math.abs(this.player.bodyLean) < 0.005 &&
      Math.abs(this.player.lateralLean) < 0.005 &&
      this.player.strideAmplitude < 0.005 &&
      strideSettled &&
      this.player.gait === 'idle'
    ) {
      return;
    }

    const prevTileX = this.player.tileX;
    const prevTileY = this.player.tileY;
    let doorOpened = false;

    let desiredVx = 0;
    let desiredVy = 0;
    let isSprinting = false;
    const isIndoors = this.player.currentBuildingId !== null;

    const ageSpeedFactor = computeAgeMovementFactor(this.clock.ageYears);
    const limpSpeedFactor = 1 - this.player.limpFactor * 0.55;
    const totalSpeedFactor = ageSpeedFactor * limpSpeedFactor;
    this.player.appearance = computeAgedAppearance(this.basePlayerAppearance, this.clock.ageYears);

    if (hasManualInput) {
      isSprinting =
        this.playerMoveInput.sprint &&
        this.player.needs.energy > LOW_ENERGY_SPRINT_THRESHOLD &&
        this.player.limpFactor < 0.25;
      const baseManualSpeed = (isSprinting
        ? PLAYER_SPRINT_SPEED
        : isIndoors || manualMag <= 0.65
          ? PLAYER_WALK_SPEED
          : PLAYER_JOG_SPEED) * totalSpeedFactor;
      const dirX = this.playerMoveInput.dx / manualMag;
      const dirY = this.playerMoveInput.dy / manualMag;
      const speedScale = manualMag <= 0.65 ? Math.min(1, manualMag / 0.65) : Math.min(1, manualMag);
      desiredVx = dirX * baseManualSpeed * speedScale;
      desiredVy = dirY * baseManualSpeed * speedScale;
    }

    const currentLoc = {
      vx: this.player.vx,
      vy: this.player.vy,
      speed: this.player.speed,
      facingAngle: this.player.facingAngle,
      angularVelocity: this.player.angularVelocity,
      lookAngle: this.player.lookAngle,
      gait: this.player.gait,
      stridePhase: this.player.stridePhase,
      strideAmplitude: this.player.strideAmplitude,
      bodyLean: this.player.bodyLean,
      lateralLean: this.player.lateralLean,
    };

    const dynamicVehicles: Array<{ x: number; y: number; heading: number }> = [];
    if (!this.car.inCar) {
      const distToOwnCar = Math.hypot(this.player.x - this.car.x, this.player.y - this.car.y);
      if (distToOwnCar < 3.5 && !(this.player.pendingBoardCar && distToOwnCar < 1.5)) {
        dynamicVehicles.push({
          x: this.car.x,
          y: this.car.y,
          heading: this.car.heading,
        });
      }
    }
    for (const tv of this.trafficManager.getSnapshots()) {
      if (Math.abs(tv.x - this.player.x) < 3.5 && Math.abs(tv.y - this.player.y) < 3.5) {
        dynamicVehicles.push({ x: tv.x, y: tv.y, heading: tv.heading });
      }
    }

    const dynamicPersons: Array<{ x: number; y: number; radius?: number }> = [];
    for (const npc of this.npcManager.getSnapshots()) {
      if (npc.activity === 'at_home' || npc.activity === 'sitting') {
        continue;
      }
      if (this.player.pendingNpcId && npc.id === this.player.pendingNpcId) {
        continue;
      }
      if (Math.abs(npc.x - this.player.x) < 2.2 && Math.abs(npc.y - this.player.y) < 2.2) {
        dynamicPersons.push({ x: npc.x, y: npc.y, radius: 0.24 });
      }
    }

    const res = stepPersonLocomotion(
      {
        x: this.player.x,
        y: this.player.y,
        state: currentLoc,
        desiredVx,
        desiredVy,
        accel: PLAYER_ACCEL,
        decel: PLAYER_DECEL,
        maxTurnRate: PLAYER_MAX_TURN_RATE,
        isSprinting,
        desiredFacingAngle: this.playerDesiredFacingAngle ?? undefined,
        lookTargetAngle: this.playerLookTargetAngle ?? undefined,
        getDesiredVelocity:
          !hasManualInput && hasPath
            ? (cx, cy, cSpeed, h) => {
                const finalWp = this.player.path[this.player.path.length - 1];
                const remainingDist = finalWp ? Math.hypot(finalWp.tx - cx, finalWp.ty - cy) : 0;
                const pathMaxSpeed =
                  isIndoors || remainingDist < 3.0 ? PLAYER_WALK_SPEED : PLAYER_JOG_SPEED;
                return computeWaypointDesiredVelocity(
                  cx,
                  cy,
                  this.player.path,
                  pathMaxSpeed,
                  PLAYER_DECEL,
                  cSpeed,
                  h,
                );
              }
            : undefined,
        resolveCollision: (nx, ny, vx, vy) =>
          resolvePersonWorldCollision(this.world, nx, ny, vx, vy, {
            brokenPropIds: this.brokenPropIds,
            dynamicVehicles,
            dynamicPersons,
            onAutoOpenDoor: (eKey) => {
              if (this.world.getEdgeByKey(eKey) === 'door_closed') {
                this.world.setEdgeByKey(eKey, 'door_open');
                this.openDoors.add(eKey);
                doorOpened = true;
              }
            },
          }),
      },
      effectiveDt,
    );

    this.player.x = res.x;
    this.player.y = res.y;
    this.player.vx = res.state.vx;
    this.player.vy = res.state.vy;
    this.player.speed = res.state.speed;
    if (this.player.speed > 0.05) {
      this.player.posture = 'standing';
    }
    this.player.facingAngle = res.state.facingAngle;
    this.player.angularVelocity = res.state.angularVelocity;
    this.player.lookAngle = res.state.lookAngle;
    this.player.gait = res.state.gait;
    this.player.stridePhase = res.state.stridePhase;
    this.player.strideAmplitude = res.state.strideAmplitude;
    this.player.bodyLean = res.state.bodyLean;
    this.player.lateralLean = res.state.lateralLean;
    this.player.facingX = Math.cos(res.state.facingAngle);
    this.player.facingY = Math.sin(res.state.facingAngle);
    this.player.facingDir = vectorToFacingDirection(this.player.facingX, this.player.facingY);

    if (
      this.playerDesiredFacingAngle !== null &&
      Math.abs(wrapAngle(this.playerDesiredFacingAngle - this.player.facingAngle)) < 0.02
    ) {
      this.playerDesiredFacingAngle = null;
      this.playerLookTargetAngle = null;
    }

    if (res.arrived && this.player.path.length > 0) {
      this.player.path.shift();
      if (this.player.path.length === 0) {
        this.playerDesiredFacingAngle = null;
        this.playerLookTargetAngle = null;
      }
    }

    const nextDiscreteX = Math.round(this.player.x);
    const nextDiscreteY = Math.round(this.player.y);
    let tileChanged = false;

    if (nextDiscreteX !== prevTileX || nextDiscreteY !== prevTileY) {
      // Belt-and-suspenders door auto-open on discrete tile crossing
      const checkAndOpenDoor = (fx: number, fy: number, tx: number, ty: number) => {
        if (this.world.getEdgeBetween(fx, fy, tx, ty) === 'door_closed') {
          const doorKey = this.world.setEdgeBetween(fx, fy, tx, ty, 'door_open');
          if (doorKey) {
            this.openDoors.add(doorKey);
            doorOpened = true;
          }
        }
      };
      if (Math.abs(nextDiscreteX - prevTileX) + Math.abs(nextDiscreteY - prevTileY) === 1) {
        checkAndOpenDoor(prevTileX, prevTileY, nextDiscreteX, nextDiscreteY);
      } else {
        checkAndOpenDoor(prevTileX, prevTileY, nextDiscreteX, prevTileY);
        checkAndOpenDoor(prevTileX, prevTileY, prevTileX, nextDiscreteY);
      }

      this.player.tileX = nextDiscreteX;
      this.player.tileY = nextDiscreteY;
      this.player.stepsTaken += 1;
      this.gainSkillXp('fitness', 0.4);
      tileChanged = true;
    }

    const angleChanged =
      Math.abs(wrapAngle(this.player.facingAngle - this.lastVisibilityFacingAngle)) > 0.12;
    if (tileChanged || doorOpened || angleChanged) {
      this.lastVisibilityFacingAngle = this.player.facingAngle;
      this.recomputeVisibility();
    }

    if (tileChanged) {
      this.npcManager.syncNearbyResidents(
        this.world,
        this.player.tileX,
        this.player.tileY,
        this.clock.hour + this.clock.minute / 60,
      );
    }

    if (this.player.path.length === 0) {
      if (this.player.pendingBoardCar) {
        this.player.pendingBoardCar = false;
        this.boardCarNow();
      } else if (this.player.pendingPoiId) {
        const pendingId = this.player.pendingPoiId;
        this.player.pendingPoiId = null;
        const poi = this.world.getPoiById(pendingId);
        if (poi) {
          this.startPoiAction(poi);
        }
      } else if (this.player.pendingFurnitureId) {
        const pendingId = this.player.pendingFurnitureId;
        this.player.pendingFurnitureId = null;
        const furniture = this.world.getFurnitureById(pendingId);
        if (furniture) {
          this.startFurnitureAction(furniture);
        }
      } else if (this.player.pendingNpcId) {
        const pendingId = this.player.pendingNpcId;
        this.player.pendingNpcId = null;
        const entry = this.npcManager.getNpcById(pendingId);
        if (entry && entry.npc.activity !== 'at_home') {
          const dist =
            Math.abs(this.player.tileX - entry.npc.tileX) +
            Math.abs(this.player.tileY - entry.npc.tileY);
          if (dist <= 2) {
            this.startNpcDialogue(pendingId);
          } else {
            this.interactWithNpc(pendingId);
          }
        }
      }
    }
  }

  private applyNeedChanges(deltaHours: number): void {
    const needs = this.player.needs;
    const energyMult = this.car.inCar
      ? 0
      : getGaitEnergyMultiplier(this.player.gait) *
        getFitnessEnergyDrainMultiplier(this.skills.fitness.level);
    const isResting =
      this.player.activeAction?.kind === 'home' || this.player.activeAction?.kind === 'bed';

    needs.hunger = clampNeed(needs.hunger - BASE_HUNGER_DECAY_PER_HOUR * deltaHours);

    if (!isResting) {
      const energyRate = BASE_ENERGY_DECAY_PER_HOUR + WALKING_ENERGY_EXTRA_PER_HOUR * energyMult;
      needs.energy = clampNeed(needs.energy - energyRate * deltaHours);
    }

    if (needs.hunger <= 0) {
      needs.health = clampNeed(needs.health - STARVATION_HEALTH_DECAY_PER_HOUR * deltaHours);
    }
    if (needs.energy <= 0) {
      needs.health = clampNeed(needs.health - EXHAUSTION_HEALTH_DECAY_PER_HOUR * deltaHours);
    }
  }

  private isInsideLockedHome(): boolean {
    if (this.player.currentBuildingId === null || this.lockedDoors.size === 0) {
      return false;
    }
    const home = this.world.getFixedWorldData().buildings.find((b) => b.kind === 'player_home');
    if (!home || this.player.currentBuildingId !== home.id) {
      return false;
    }
    // Check if the front door of player_home is currently locked
    const frontEdgeKey = getEdgeKeyBetween(
      home.doorTile.tx,
      home.doorTile.ty,
      home.doorTile.tx,
      home.doorTile.ty - 1,
    );
    return frontEdgeKey !== null && this.lockedDoors.has(frontEdgeKey);
  }

  private triggerHospitalRescue(cause: CollapseCause): void {
    const fixed = this.world.getFixedWorldData();
    const clinic = fixed.buildings.find((b) => b.kind === 'clinic');
    if (!clinic) {
      this.triggerPermadeath(
        cause === 'starvation'
          ? 'starvation'
          : cause === 'exhaustion'
            ? 'exhaustion'
            : cause === 'combat_injury'
              ? 'npc_attack'
              : 'health_failure',
      );
      return;
    }

    // Advance clock 4..6 hours deterministically for rescue transport & treatment
    const extraHours = 4 + (hashSeed(`${this.world.seed}:rescue:${this.clock.day}:${this.clock.hour}`) % 3);
    this.clock = advanceClock(this.clock, extraHours * 60);
    this.weather = stepWeather(this.world.seed, this.weather, this.clock.elapsedMinutes);

    // Find medical_bed inside the Hospital
    const bed = fixed.furniture.find(
      (f) => f.buildingId === clinic.id && f.kind === 'medical_bed',
    );
    const bedTx = bed ? bed.tx : clinic.minTx;
    const bedTy = bed ? bed.ty : clinic.minTy;
    const bedsideTx = Math.min(clinic.maxTx, bedTx + 1);
    const bedsideTy = bedTy;
    const doctorTx = bedsideTx;
    const doctorTy = Math.min(clinic.maxTy, bedTy + 1);

    // Exit car if driving, cancel actions/events, position player lying on the hospital bed
    if (this.car.inCar) {
      this.car.inCar = false;
      this.car.speed = 0;
      this.car.vx = 0;
      this.car.vy = 0;
    }
    this.activeEvent = null;
    this.activeMenu = null;
    this.activeShopKind = null;
    this.activeNotice = null;
    this.player.path = [];
    this.player.pendingPoiId = null;
    this.player.pendingFurnitureId = null;
    this.player.pendingNpcId = null;
    this.player.pendingBoardCar = false;
    this.player.activeAction = null;
    this.player.insidePoiId = null;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.speed = 0;
    this.player.gait = 'idle';
    this.player.posture = 'lying';
    this.player.consciousness = 'hospital_recovery';
    this.player.x = bedTx;
    this.player.y = bedTy;
    this.player.tileX = bedTx;
    this.player.tileY = bedTy;
    this.player.facingAngle = Math.PI / 2;
    this.player.lookAngle = Math.PI / 2;
    this.player.facingX = 0;
    this.player.facingY = 1;
    this.player.facingDir = 'SW';
    this.player.currentBuildingId = clinic.id;
    this.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.vehicleInput = createNeutralVehicleInput();

    // Stabilize vitals, treat all injuries, and cure cold (INV-BIZ-11)
    const hadInjuries = this.player.injuries.length > 0;
    this.player.injuries = [];
    this.player.limpFactor = 0;
    this.player.hasCold = false;
    this.coldMinutesRemaining = 0;
    this.player.needs.health = 42;
    this.player.needs.energy = Math.max(this.player.needs.energy, 35);
    this.player.needs.hunger = Math.max(this.player.needs.hunger, 30);

    // Symbolic fee (or free public care if out of money — zero soft-lock)
    const feeCharged =
      this.player.needs.money >= HOSPITAL_FEE
        ? HOSPITAL_FEE
        : Math.max(0, Math.floor(this.player.needs.money));
    if (feeCharged > 0) {
      this.player.needs.money = Math.max(0, this.player.needs.money - feeCharged);
    }

    const doctorName = pickDoctorName(this.world.seed, this.clock.day);
    this.lastHospitalCollapseCause = cause;
    this.hospitalBedsideTile = { tx: bedsideTx, ty: bedsideTy };
    this.hospitalDoctor = {
      id: HOSPITAL_DOCTOR_NPC_ID,
      name: doctorName,
      x: doctorTx,
      y: doctorTy,
      facingAngle: Math.atan2(bedTy - doctorTy, bedTx - doctorTx),
      appearance: { ...DOCTOR_APPEARANCE },
    };

    // Light up the clinic room and update visibility
    this.litRooms.add(`${clinic.id}:clinic_room`);
    this.recomputeVisibility();

    this.activeDialogue = createHospitalDoctorDialogue(doctorName, cause, feeCharged, hadInjuries);
    this.pushLog(
      `Você desmaiou e foi socorrido por moradores até o Hospital Saúde Vital (${doctorName} cuidou de você).`,
    );
  }

  private checkPermadeath(allowHospitalRescue = true): void {
    if (this.status === 'dead') {
      return;
    }

    if (this.clock.ageYears >= MAX_AGE_YEARS) {
      this.triggerPermadeath('old_age');
      return;
    }

    const health = this.player.needs.health;
    if (health > FAINT_HEALTH_THRESHOLD) {
      return;
    }

    const hasBleeding = this.player.injuries.some((i) => i.kind === 'bleeding' && !i.treated);
    const hasInjuries = this.player.injuries.length > 0;
    const collapseCause: CollapseCause =
      hasBleeding
        ? 'bleeding'
        : this.player.needs.hunger <= 0
          ? 'starvation'
          : this.player.needs.energy <= 0
            ? 'exhaustion'
            : hasInjuries
              ? 'combat_injury'
              : 'health_failure';

    if (
      allowHospitalRescue &&
      this.player.consciousness === 'awake' &&
      !this.isInsideLockedHome() &&
      this.npcManager.hasNearbyConsciousNpc(
        this.player.x,
        this.player.y,
        HOSPITAL_RESCUE_NPC_RADIUS,
        true,
      )
    ) {
      this.triggerHospitalRescue(collapseCause);
      return;
    }

    if (health <= 0) {
      const deathCause: DeathCause =
        this.lastHealthLossSource === 'car_crash'
          ? 'car_crash'
          : this.player.needs.hunger <= 0
            ? 'starvation'
            : this.player.needs.energy <= 0
              ? 'exhaustion'
              : hasInjuries
                ? 'npc_attack'
                : 'health_failure';
      this.triggerPermadeath(deathCause);
    }
  }

  private triggerPermadeath(cause: DeathCause): void {
    if (this.status === 'dead') {
      return;
    }
    this.status = 'dead';
    this.activeEvent = null;
    this.activeDialogue = null;
    this.activeMenu = null;
    this.activeShopKind = null;
    this.activeNotice = null;
    this.player.path = [];
    this.player.pendingPoiId = null;
    this.player.pendingFurnitureId = null;
    this.player.activeAction = null;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.speed = 0;
    this.car.vx = 0;
    this.car.vy = 0;
    this.car.speed = 0;
    this.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.vehicleInput = createNeutralVehicleInput();
    this.summary = {
      seed: this.world.seed,
      daysLived: this.clock.day,
      finalAge: this.clock.ageYears,
      finalMoney: Math.round(this.player.needs.money),
      stepsTaken: this.player.stepsTaken,
      causeOfDeath: cause,
      appearance: { ...this.basePlayerAppearance },
    };
    this.pushLog('Fim da vida. Sua história foi registrada.');
  }

  private pushLog(message: string): void {
    this.logs.push({
      id: this.nextLogId,
      day: this.clock.day,
      time: formatClockTime(this.clock),
      message,
    });
    this.nextLogId += 1;
    if (this.logs.length > MAX_LOG_ENTRIES) {
      this.logs.shift();
    }
  }

  private isPlayerHomeEdge(eKey: string): boolean {
    const parsed = parseEdgeKey(eKey);
    if (!parsed) {
      return false;
    }
    const { tx, ty, side } = parsed;
    const ox = side === 'west' ? tx - 1 : tx;
    const oy = side === 'north' ? ty - 1 : ty;
    return (
      this.world.getBuildingAt(tx, ty)?.id === PLAYER_HOME_ID ||
      this.world.getBuildingAt(ox, oy)?.id === PLAYER_HOME_ID
    );
  }

  private computeNearbyInteractions(): WorldInteractionOption[] {
    if (this.status === 'dead' || this.activeEvent !== null || this.activeDialogue !== null) {
      this.cachedNearbyInteractionsKey = 'blocked';
      this.cachedNearbyInteractions = [];
      return [];
    }

    const px = this.player.tileX;
    const py = this.player.tileY;
    const weaponEquipped =
      !this.car.inCar &&
      Boolean(this.player.equippedWeaponId && isWeaponItem(this.player.equippedWeaponId));
    let nearbyCacheKey = '';
    if (!weaponEquipped) {
      const brightDayOff =
        this.clock.hour >= 7 && this.clock.hour <= 17 && this.weather.kind === 'clear' ? 1 : 0;
      const moneyBucket = Math.floor(this.player.needs.money * 100);
      const invFull = countInventoryItems(this.inventoryItems) >= INVENTORY_MAX_ITEMS ? 1 : 0;
      const currentRoom =
        this.player.currentBuildingId !== null ? this.world.getRoomAt(px, py) : null;
      const litFlag =
        currentRoom && this.player.currentBuildingId !== null
          ? this.litRooms.has(roomKey(this.player.currentBuildingId, currentRoom))
            ? 1
            : 0
          : -1;
      const edgeN = this.world.getEdgeBetween(px, py, px, py - 1) ?? '';
      const edgeS = this.world.getEdgeBetween(px, py, px, py + 1) ?? '';
      const edgeW = this.world.getEdgeBetween(px, py, px - 1, py) ?? '';
      const edgeE = this.world.getEdgeBetween(px, py, px + 1, py) ?? '';
      let localSetSig = '';
      if (!this.car.inCar) {
        const localCoords = [
          [px, py],
          [px, py - 1],
          [px, py + 1],
          [px - 1, py],
          [px + 1, py],
        ] as const;
        for (const [lx, ly] of localCoords) {
          const eKey = lx !== px || ly !== py ? getEdgeKeyBetween(px, py, lx, ly) : null;
          if (eKey) {
            localSetSig += `${this.openWindows.has(eKey) ? 'W' : 'w'}${this.closedCurtains.has(eKey) ? 'C' : 'c'}`;
          }
          const furn = this.world.getFurnitureAt(lx, ly);
          if (furn) {
            localSetSig += `F${this.searchedContainers.has(furn.id) ? 1 : 0}${this.activeAppliances.has(furn.id) ? 1 : 0}`;
          }
          const prop = this.world.getStreetPropAt(lx, ly);
          if (prop && prop.interactive) {
            localSetSig += `P${this.searchedContainers.has(prop.id) ? 1 : 0}`;
          }
        }
      }
      nearbyCacheKey = `${px},${py}|${this.player.currentBuildingId ?? ''}|${this.car.inCar ? 1 : 0}|${this.car.tileX},${this.car.tileY}|${this.car.headlightsOn ? 1 : 0}|${Math.round(this.carFuel)}|${Math.round(this.carHealth)}|${this.hasCarInsurance ? 1 : 0}|${moneyBucket}|${invFull}|${this.unpaidFines}|${brightDayOff}|${litFlag}|${edgeN},${edgeS},${edgeW},${edgeE}|${localSetSig}`;
      if (nearbyCacheKey === this.cachedNearbyInteractionsKey) {
        return this.cachedNearbyInteractions.slice();
      }
    }

    const options: WorldInteractionOption[] = [];

    if (!this.car.inCar && this.player.equippedWeaponId && isWeaponItem(this.player.equippedWeaponId)) {
      const weapon = FOOD_CATALOG[this.player.equippedWeaponId];
      const range = (weapon.weaponStats?.range ?? 1.5) + 0.55;
      const targetNpc = this.npcManager.findNearestConsciousNpc(this.player.x, this.player.y, range);
      if (targetNpc) {
        options.push({
          id: `melee:attack:${targetNpc.id}`,
          kind: 'melee_attack',
          label: `Golpear ${targetNpc.name}`,
          icon: weapon.icon,
          targetTx: targetNpc.tileX,
          targetTy: targetNpc.tileY,
          targetNpcId: targetNpc.id,
          priority: 98,
          disabled: this.player.attackCooldown > 0,
          detail: weapon.name,
        });
      }
    }

    if (this.car.inCar) {
      // Scan for fuel_pump within Manhattan distance <= 3
      let foundPump = false;
      for (let dy = -3; dy <= 3 && !foundPump; dy += 1) {
        for (let dx = -3; dx <= 3 && !foundPump; dx += 1) {
          if (Math.abs(dx) + Math.abs(dy) > 3) {
            continue;
          }
          const prop = this.world.getStreetPropAt(px + dx, py + dy);
          if (prop && prop.kind === 'fuel_pump') {
            const needed = Math.max(0, MAX_CAR_FUEL - Math.round(this.carFuel));
            const cost = needed > 0 ? Math.max(2, Math.ceil(needed * 0.25)) : 0;
            options.push({
              id: `car:refuel:${prop.id}`,
              kind: 'car_refuel',
              label: needed > 0 ? `Abastecer ($${cost})` : 'Tanque Cheio',
              icon: '⛽',
              targetTx: prop.tx,
              targetTy: prop.ty,
              priority: 95,
              disabled: needed <= 0 || this.player.needs.money < cost,
              detail: needed > 0 ? `Encher tanque (${Math.round(this.carFuel)}% → 100%)` : 'Tanque já está cheio',
            });
            const baseRepair = computeCarRepairCost(this.carHealth);
            const repairCost =
              baseRepair > 0 && this.hasCarInsurance
                ? Math.max(1, Math.round(baseRepair * 0.5))
                : baseRepair;
            if (repairCost > 0) {
              options.push({
                id: `car:repair:${prop.id}`,
                kind: 'car_repair',
                label: this.hasCarInsurance
                  ? `Consertar ($${repairCost}, Seguro)`
                  : `Consertar Carro ($${repairCost})`,
                icon: '🔧',
                targetTx: prop.tx,
                targetTy: prop.ty,
                priority: 94,
                disabled: this.player.needs.money < repairCost,
                detail: `Restaura saúde do carro (${Math.round(this.carHealth)}% → 100%)`,
              });
            }
            foundPump = true;
          }
        }
      }

      if (this.carFuel <= 10) {
        const fee = this.player.needs.money >= EMERGENCY_FUEL_COST ? EMERGENCY_FUEL_COST : 0;
        options.push({
          id: 'car:emergency_fuel',
          kind: 'car_emergency_fuel',
          label: fee > 0 ? `Galão Emergência ($${fee})` : 'Galão Emergência (Grátis)',
          icon: '🛢️',
          targetTx: this.car.tileX,
          targetTy: this.car.tileY,
          priority: 96,
          detail: `Reabastece até ${EMERGENCY_FUEL_AMOUNT}% para chegar ao Posto Sol`,
        });
      }

      if (this.carHealth <= CAR_EMERGENCY_REPAIR_THRESHOLD) {
        const fee =
          this.player.needs.money >= CAR_EMERGENCY_REPAIR_FEE ? CAR_EMERGENCY_REPAIR_FEE : 0;
        options.push({
          id: 'car:emergency_repair',
          kind: 'car_emergency_repair',
          label: fee > 0 ? `Reparo Emergência ($${fee})` : 'Reparo Emergência (Grátis)',
          icon: '🛠️',
          targetTx: this.car.tileX,
          targetTy: this.car.tileY,
          priority: 97,
          detail: `Repara o carro até ${CAR_EMERGENCY_REPAIR_TARGET}% para seguir até o posto`,
        });
      }

      options.push({
        id: 'car:headlights',
        kind: 'car_headlights',
        label: this.car.headlightsOn ? 'Apagar Faróis' : 'Acender Faróis',
        icon: '💡',
        targetTx: this.car.tileX,
        targetTy: this.car.tileY,
        priority: 76,
        detail: 'Alterna os faróis do carro (L)',
      });
      options.push({
        id: 'car:horn',
        kind: 'car_horn',
        label: 'Buzinar',
        icon: '📣',
        targetTx: this.car.tileX,
        targetTy: this.car.tileY,
        priority: 74,
        detail: 'Toca a buzina e alerta pedestres próximos (H)',
      });

      return options.sort((a, b) => b.priority - a.priority);
    }

    // 1. Scan 4 adjacent edges (doors, home locks, neighbor knocks, windows, curtains)
    const cardinals: ReadonlyArray<readonly [number, number]> = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ];
    for (const [dx, dy] of cardinals) {
      const nx = px + dx;
      const ny = py + dy;
      const eKey = getEdgeKeyBetween(px, py, nx, ny);
      if (!eKey) {
        continue;
      }
      const parsed = parseEdgeKey(eKey);
      if (!parsed) {
        continue;
      }
      const edge = this.world.getEdgeBetween(px, py, nx, ny);

      if (edge === 'door_open' || edge === 'door_closed') {
        options.push({
          id: `door:toggle:${eKey}`,
          kind: 'door_toggle',
          label: edge === 'door_open' ? 'Fechar Porta' : 'Abrir Porta',
          icon: '🚪',
          targetTx: parsed.tx,
          targetTy: parsed.ty,
          edgeSide: parsed.side,
          priority: 82,
        });
        if (this.isPlayerHomeEdge(eKey)) {
          options.push({
            id: `door:lock:${eKey}`,
            kind: 'door_lock',
            label: 'Trancar Porta',
            icon: '🔒',
            targetTx: parsed.tx,
            targetTy: parsed.ty,
            edgeSide: parsed.side,
            priority: 76,
          });
        }
      } else if (edge === 'door_locked') {
        if (this.isPlayerHomeEdge(eKey)) {
          options.push({
            id: `door:lock:${eKey}`,
            kind: 'door_lock',
            label: 'Destrancar Porta',
            icon: '🔓',
            targetTx: parsed.tx,
            targetTy: parsed.ty,
            edgeSide: parsed.side,
            priority: 86,
          });
        } else {
          options.push({
            id: `door:knock:${eKey}`,
            kind: 'door_knock',
            label: 'Bater na Porta',
            icon: '✊',
            targetTx: parsed.tx,
            targetTy: parsed.ty,
            edgeSide: parsed.side,
            priority: 80,
          });
        }
      } else if (edge === 'window' && this.player.currentBuildingId !== null) {
        const isOpen = this.openWindows.has(eKey);
        const isCurtainClosed = this.closedCurtains.has(eKey);
        options.push({
          id: `curtain:toggle:${eKey}`,
          kind: 'curtain_toggle',
          label: isCurtainClosed ? 'Abrir Cortina' : 'Fechar Cortina',
          icon: '🪟',
          targetTx: parsed.tx,
          targetTy: parsed.ty,
          edgeSide: parsed.side,
          priority: 74,
        });
        options.push({
          id: `window:toggle:${eKey}`,
          kind: 'window_toggle',
          label: isOpen ? 'Fechar Janela' : 'Abrir Janela',
          icon: '🌬️',
          targetTx: parsed.tx,
          targetTy: parsed.ty,
          edgeSide: parsed.side,
          priority: 72,
        });
      }
    }

    // 2. Current room light switch
    if (this.player.currentBuildingId !== null) {
      const currentRoom = this.world.getRoomAt(px, py);
      if (currentRoom) {
        const rKey = roomKey(this.player.currentBuildingId, currentRoom);
        const isLit = this.litRooms.has(rKey);
        const roomLabel = ROOM_DISPLAY_NAMES[currentRoom] ?? 'Cômodo';
        const brightDayOff =
          !isLit && this.clock.hour >= 7 && this.clock.hour <= 17 && this.weather.kind === 'clear';
        options.push({
          id: `light:toggle:${rKey}`,
          kind: 'light_toggle',
          label: isLit ? `Apagar Luz (${roomLabel})` : `Acender Luz (${roomLabel})`,
          icon: '💡',
          targetTx: px,
          targetTy: py,
          priority: brightDayOff ? 42 : 64,
        });
      }
    }

    // 3. Adjacent interior furniture & appliances
    for (const [dx, dy] of cardinals) {
      const fx = px + dx;
      const fy = py + dy;
      if (isEdgeBlockingMovement(this.world.getEdgeBetween(px, py, fx, fy))) {
        continue;
      }
      const furniture = this.world.getFurnitureAt(fx, fy);
      if (!furniture) {
        continue;
      }
      const building = this.world.getBuildingAt(fx, fy);
      const shopKind = building ? getShopKindForBuilding(building.kind) : null;

      switch (furniture.kind) {
        case 'bed':
          options.push({
            id: `bed:rest:${furniture.id}`,
            kind: 'bed_rest',
            label: 'Dormir na Cama',
            icon: '🛏️',
            targetTx: fx,
            targetTy: fy,
            priority: 90,
          });
          break;
        case 'fridge':
          if (building?.id === PLAYER_HOME_ID) {
            options.push({
              id: `fridge:open:${furniture.id}`,
              kind: 'fridge_open',
              label: 'Abrir Geladeira',
              icon: '🧊',
              targetTx: fx,
              targetTy: fy,
              priority: 90,
            });
          } else {
            const searched = this.searchedContainers.has(furniture.id);
            options.push({
              id: `container:search:fridge:${furniture.id}`,
              kind: 'container_search',
              label: searched ? 'Geladeira Vasculhada' : 'Vasculhar Geladeira',
              icon: '🧊',
              targetTx: fx,
              targetTy: fy,
              priority: 78,
              disabled: searched,
            });
          }
          break;
        case 'cash_register':
          if (shopKind) {
            const shopDef = SHOP_CATALOGS[shopKind];
            options.push({
              id: `shop:open:${shopKind}:${building?.id ?? furniture.id}`,
              kind: 'shop_open',
              label: `Abrir ${shopDef.title}`,
              icon: shopDef.icon,
              targetTx: fx,
              targetTy: fy,
              priority: 92,
              shopKind,
            });
          }
          break;
        case 'pastry_case':
          if (shopKind) {
            const shopDef = SHOP_CATALOGS[shopKind];
            options.push({
              id: `shop:open:${shopKind}:${building?.id ?? furniture.id}`,
              kind: 'shop_open',
              label: `Ver ${shopDef.title}`,
              icon: shopDef.icon,
              targetTx: fx,
              targetTy: fy,
              priority: 88,
              shopKind,
            });
          }
          break;
        case 'counter':
          if (shopKind) {
            const shopDef = SHOP_CATALOGS[shopKind];
            options.push({
              id: `shop:open:${shopKind}:${building?.id ?? furniture.id}`,
              kind: 'shop_open',
              label: `Abrir ${shopDef.title}`,
              icon: shopDef.icon,
              targetTx: fx,
              targetTy: fy,
              priority: 86,
              shopKind,
            });
          }
          break;
        case 'desk':
          if (building?.poiId) {
            const poi = this.world.getPoiById(building.poiId);
            if (poi && poi.kind === 'work') {
              options.push({
                id: `work:shift:${poi.id}`,
                kind: 'work_shift',
                label: 'Trabalhar (4h)',
                icon: '💼',
                targetTx: fx,
                targetTy: fy,
                priority: 92,
              });
            }
          }
          break;
        case 'stove': {
          const isOn = this.activeAppliances.has(furniture.id);
          options.push({
            id: `appliance:stove:${furniture.id}`,
            kind: 'appliance_use',
            label: isOn ? 'Desligar Fogão' : 'Cozinhar Refeição',
            icon: '🍳',
            targetTx: fx,
            targetTy: fy,
            priority: 84,
          });
          break;
        }
        case 'sink': {
          const isOn = this.activeAppliances.has(furniture.id);
          options.push({
            id: `appliance:sink:${furniture.id}`,
            kind: 'appliance_use',
            label: isOn ? 'Fechar Torneira' : 'Lavar o Rosto',
            icon: '🚰',
            targetTx: fx,
            targetTy: fy,
            priority: 78,
          });
          break;
        }
        case 'shower': {
          const isOn = this.activeAppliances.has(furniture.id);
          options.push({
            id: `appliance:shower:${furniture.id}`,
            kind: 'appliance_use',
            label: isOn ? 'Desligar Chuveiro' : 'Tomar Banho',
            icon: '🚿',
            targetTx: fx,
            targetTy: fy,
            priority: 80,
          });
          break;
        }
        case 'toilet':
          options.push({
            id: `appliance:toilet:${furniture.id}`,
            kind: 'appliance_use',
            label: 'Usar Banheiro',
            icon: '🚽',
            targetTx: fx,
            targetTy: fy,
            priority: 76,
          });
          break;
        case 'tv': {
          const isOn = this.activeAppliances.has(furniture.id);
          options.push({
            id: `appliance:tv:${furniture.id}`,
            kind: 'appliance_use',
            label: isOn ? 'Desligar TV' : 'Assistir TV',
            icon: '📺',
            targetTx: fx,
            targetTy: fy,
            priority: 78,
          });
          break;
        }
        case 'radio': {
          const isOn = this.activeAppliances.has(furniture.id);
          options.push({
            id: `appliance:radio:${furniture.id}`,
            kind: 'appliance_use',
            label: isOn ? 'Desligar Rádio' : 'Ouvir Rádio',
            icon: '📻',
            targetTx: fx,
            targetTy: fy,
            priority: 76,
          });
          break;
        }
        case 'lamp': {
          const isOn = this.activeAppliances.has(furniture.id);
          options.push({
            id: `appliance:lamp:${furniture.id}`,
            kind: 'appliance_use',
            label: isOn ? 'Apagar Abajur' : 'Acender Abajur',
            icon: '💡',
            targetTx: fx,
            targetTy: fy,
            priority: 74,
          });
          break;
        }
        case 'sofa':
          options.push({
            id: `appliance:sofa:${furniture.id}`,
            kind: 'appliance_use',
            label: 'Descansar no Sofá',
            icon: '🛋️',
            targetTx: fx,
            targetTy: fy,
            priority: 80,
          });
          break;
        case 'chair':
          options.push({
            id: `appliance:chair:${furniture.id}`,
            kind: 'appliance_use',
            label: 'Sentar na Cadeira',
            icon: '🪑',
            targetTx: fx,
            targetTy: fy,
            priority: 70,
          });
          break;
        case 'medical_bed':
          options.push({
            id: `appliance:medical_bed:${furniture.id}`,
            kind: 'appliance_use',
            label: `Atendimento ($${CLINIC_CARE_COST})`,
            icon: '🩺',
            targetTx: fx,
            targetTy: fy,
            priority: 88,
            disabled: this.player.needs.money < CLINIC_CARE_COST,
          });
          break;
        case 'coffee_machine': {
          const isOn = this.activeAppliances.has(furniture.id);
          options.push({
            id: `appliance:coffee_machine:${furniture.id}`,
            kind: 'appliance_use',
            label: isOn ? 'Desligar Cafeteira' : 'Preparar Café',
            icon: '☕',
            targetTx: fx,
            targetTy: fy,
            priority: 84,
          });
          break;
        }
        case 'cabinet': {
          const searched = this.searchedContainers.has(furniture.id);
          options.push({
            id: `container:search:cabinet:${furniture.id}`,
            kind: 'container_search',
            label: searched ? 'Armário Vasculhado' : 'Vasculhar Armário',
            icon: '🗄️',
            targetTx: fx,
            targetTy: fy,
            priority: 76,
            disabled: searched,
          });
          break;
        }
        case 'bookshelf': {
          const searched = this.searchedContainers.has(furniture.id);
          options.push({
            id: `container:search:bookshelf:${furniture.id}`,
            kind: 'container_search',
            label: searched ? 'Estante Vasculhada' : 'Vasculhar Estante',
            icon: '📚',
            targetTx: fx,
            targetTy: fy,
            priority: 76,
            disabled: searched,
          });
          break;
        }
        default:
          break;
      }
    }

    // 4. Nearby street props within Manhattan distance <= 1 (including current tile for non-blocking props)
    const propOffsets: ReadonlyArray<readonly [number, number]> = [
      [0, 0],
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ];
    for (const [dx, dy] of propOffsets) {
      const sx = px + dx;
      const sy = py + dy;
      if ((dx !== 0 || dy !== 0) && isEdgeBlockingMovement(this.world.getEdgeBetween(px, py, sx, sy))) {
        continue;
      }
      const prop = this.world.getStreetPropAt(sx, sy);
      if (!prop || !prop.interactive) {
        continue;
      }

      switch (prop.kind) {
        case 'bench':
          options.push({
            id: `bench:rest:${prop.id}`,
            kind: 'bench_rest',
            label: 'Descansar no Banco',
            icon: '🪑',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 82,
          });
          break;
        case 'water_fountain':
        case 'fountain':
          options.push({
            id: `water:drink:${prop.id}`,
            kind: 'water_drink',
            label: 'Beber Água',
            icon: '💧',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 82,
          });
          break;
        case 'notice_board': {
          const title =
            typeof prop.metadata?.title === 'string' ? prop.metadata.title : prop.label;
          const lines: string[] = [];
          if (typeof prop.metadata?.notice1 === 'string') lines.push(prop.metadata.notice1);
          if (typeof prop.metadata?.notice2 === 'string') lines.push(prop.metadata.notice2);
          lines.push(`Cidade: ${CITY_DISPLAY_NAMES[prop.cityId]} — Linhas de ônibus disponíveis por $${BUS_FARE}.`);
          options.push({
            id: `notice:read:${prop.id}`,
            kind: 'notice_read',
            label: 'Ler Mural',
            icon: '📌',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 86,
            noticeTitle: title,
            noticeLines: lines,
          });
          break;
        }
        case 'vending_machine':
          options.push({
            id: `vending:buy:${prop.id}`,
            kind: 'vending_buy',
            label: `Máquina ($${VENDING_PRICE})`,
            icon: '🥤',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 84,
            disabled:
              this.player.needs.money < VENDING_PRICE ||
              countInventoryItems(this.inventoryItems) >= INVENTORY_MAX_ITEMS,
          });
          break;
        case 'atm':
          options.push({
            id: `atm:use:${prop.id}`,
            kind: 'atm_use',
            label: 'Caixa Eletrônico',
            icon: '🏧',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 84,
          });
          if (this.unpaidFines > 0) {
            options.push({
              id: `fines:pay:${prop.id}`,
              kind: 'pay_fines',
              label: `Quitar Multas ($${this.unpaidFines})`,
              icon: '🧾',
              targetTx: prop.tx,
              targetTy: prop.ty,
              priority: 85,
              disabled: this.player.needs.money <= 0,
            });
          }
          break;
        case 'fuel_pump': {
          const needed = Math.max(0, MAX_CAR_FUEL - Math.round(this.carFuel));
          const cost = needed > 0 ? Math.max(2, Math.ceil(needed * 0.25)) : 0;
          options.push({
            id: `car:refuel:${prop.id}`,
            kind: 'car_refuel',
            label: needed > 0 ? `Abastecer ($${cost})` : 'Tanque Cheio',
            icon: '⛽',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 88,
            disabled: needed <= 0 || this.player.needs.money < cost,
          });
          const baseRepair = computeCarRepairCost(this.carHealth);
          const repairCost =
            baseRepair > 0 && this.hasCarInsurance
              ? Math.max(1, Math.round(baseRepair * 0.5))
              : baseRepair;
          if (repairCost > 0) {
            options.push({
              id: `car:repair:${prop.id}`,
              kind: 'car_repair',
              label: this.hasCarInsurance
                ? `Consertar ($${repairCost}, Seguro)`
                : `Consertar Carro ($${repairCost})`,
              icon: '🔧',
              targetTx: prop.tx,
              targetTy: prop.ty,
              priority: 87,
              disabled: this.player.needs.money < repairCost,
            });
          }
          break;
        }
        case 'bus_stop': {
          const currentCity = prop.cityId;
          for (const city of FIXED_CITIES) {
            if (city.id === currentCity) {
              continue;
            }
            options.push({
              id: `bus:travel:${city.id}`,
              kind: 'bus_travel',
              label: `Ônibus → ${city.name} ($${BUS_FARE})`,
              icon: '🚌',
              targetTx: prop.tx,
              targetTy: prop.ty,
              priority: 85,
              disabled: this.player.needs.money < BUS_FARE,
            });
          }
          break;
        }
        case 'mailbox': {
          const searched = this.searchedContainers.has(prop.id);
          options.push({
            id: `container:search:mailbox:${prop.id}`,
            kind: 'container_search',
            label: searched ? 'Correio Checado' : 'Checar Correio',
            icon: '📬',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 78,
            disabled: searched,
          });
          break;
        }
        case 'trash_bin': {
          const searched = this.searchedContainers.has(prop.id);
          options.push({
            id: `container:search:trash_bin:${prop.id}`,
            kind: 'container_search',
            label: searched ? 'Lixeira Vasculhada' : 'Vasculhar Lixeira',
            icon: '🗑️',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 72,
            disabled: searched,
          });
          break;
        }
        case 'dumpster': {
          const searched = this.searchedContainers.has(prop.id);
          options.push({
            id: `container:search:dumpster:${prop.id}`,
            kind: 'container_search',
            label: searched ? 'Caçamba Vasculhada' : 'Vasculhar Caçamba',
            icon: '♻️',
            targetTx: prop.tx,
            targetTy: prop.ty,
            priority: 72,
            disabled: searched,
          });
          break;
        }
        default:
          break;
      }
    }

    // 5. Player's parked car within Manhattan distance <= 2
    const carDist = Math.abs(px - this.car.tileX) + Math.abs(py - this.car.tileY);
    if (carDist <= 2) {
      if (!this.car.inCar) {
        options.push({
          id: 'car:enter',
          kind: 'car_enter',
          label: 'Entrar no Carro',
          icon: '🚗',
          targetTx: this.car.tileX,
          targetTy: this.car.tileY,
          priority: 92,
        });
      }
      options.push({
        id: 'car:trunk',
        kind: 'car_trunk',
        label: 'Porta-Malas',
        icon: '🧳',
        targetTx: this.car.tileX,
        targetTy: this.car.tileY,
        priority: 55,
      });
      if (this.carFuel <= 10) {
        const fee = this.player.needs.money >= EMERGENCY_FUEL_COST ? EMERGENCY_FUEL_COST : 0;
        options.push({
          id: 'car:emergency_fuel',
          kind: 'car_emergency_fuel',
          label: fee > 0 ? `Galão Emergência ($${fee})` : 'Galão Emergência (Grátis)',
          icon: '🛢️',
          targetTx: this.car.tileX,
          targetTy: this.car.tileY,
          priority: 94,
        });
      }
      if (this.carHealth <= CAR_EMERGENCY_REPAIR_THRESHOLD) {
        const fee =
          this.player.needs.money >= CAR_EMERGENCY_REPAIR_FEE ? CAR_EMERGENCY_REPAIR_FEE : 0;
        options.push({
          id: 'car:emergency_repair',
          kind: 'car_emergency_repair',
          label: fee > 0 ? `Reparo Emergência ($${fee})` : 'Reparo Emergência (Grátis)',
          icon: '🛠️',
          targetTx: this.car.tileX,
          targetTy: this.car.tileY,
          priority: 95,
        });
      }
    }

    // Deduplicate by id, sort by priority desc, cap at 8
    const seen = new Set<string>();
    const deduped: WorldInteractionOption[] = [];
    for (const opt of options.sort((a, b) => b.priority - a.priority)) {
      if (seen.has(opt.id)) {
        continue;
      }
      seen.add(opt.id);
      deduped.push(opt);
      if (deduped.length >= 8) {
        break;
      }
    }
    const frozen = deduped.map((opt) =>
      Object.freeze(
        opt.noticeLines ? { ...opt, noticeLines: [...opt.noticeLines] } : { ...opt },
      ),
    );
    if (!weaponEquipped) {
      this.cachedNearbyInteractionsKey = nearbyCacheKey;
      this.cachedNearbyInteractions = frozen;
      return frozen.slice();
    }
    this.cachedNearbyInteractionsKey = '';
    return frozen;
  }

  public executeWorldInteraction(interactionId: string): boolean {
    if (this.status === 'dead' || this.activeEvent !== null || this.activeDialogue !== null) {
      return false;
    }

    const option = this.computeNearbyInteractions().find((o) => o.id === interactionId);
    if (!option || option.disabled) {
      return false;
    }

    this.interactionCounter += 1;

    switch (option.kind) {
      case 'door_toggle': {
        const eKey = option.id.slice('door:toggle:'.length);
        const current = this.world.getEdgeByKey(eKey);
        if (current === 'door_open') {
          this.world.setEdgeByKey(eKey, 'door_closed');
          this.openDoors.delete(eKey);
          this.recomputeVisibility();
          this.pushLog('Você fechou a porta.');
          return true;
        }
        if (current === 'door_closed') {
          this.world.setEdgeByKey(eKey, 'door_open');
          this.openDoors.add(eKey);
          this.recomputeVisibility();
          this.pushLog('Você abriu a porta.');
          return true;
        }
        return false;
      }

      case 'door_lock': {
        const eKey = option.id.slice('door:lock:'.length);
        if (!this.isPlayerHomeEdge(eKey)) {
          return false;
        }
        const current = this.world.getEdgeByKey(eKey);
        if (current === 'door_locked') {
          this.world.setEdgeByKey(eKey, 'door_closed');
          this.lockedDoors.delete(eKey);
          this.recomputeVisibility();
          this.pushLog('Você destrancou a porta de casa.');
          return true;
        }
        if (current === 'door_closed' || current === 'door_open') {
          this.world.setEdgeByKey(eKey, 'door_locked');
          this.openDoors.delete(eKey);
          this.lockedDoors.add(eKey);
          this.recomputeVisibility();
          this.pushLog('Você trancou a porta de casa.');
          return true;
        }
        return false;
      }

      case 'door_knock': {
        const isNight = this.clock.hour >= 22 || this.clock.hour < 6;
        const pool = isNight ? KNOCK_RESPONSES_NIGHT : KNOCK_RESPONSES_DAY;
        const h = hashCoords(
          this.seedHash ^ (this.interactionCounter * 2654435761),
          option.targetTx,
          option.targetTy,
        );
        this.pushLog(pool[h % pool.length]!);
        return true;
      }

      case 'window_toggle': {
        const eKey = option.id.slice('window:toggle:'.length);
        if (this.openWindows.has(eKey)) {
          this.openWindows.delete(eKey);
          this.pushLog('Você fechou a janela.');
        } else {
          this.openWindows.add(eKey);
          this.pushLog('Você abriu a janela — uma brisa fresca entrou no cômodo.');
        }
        return true;
      }

      case 'curtain_toggle': {
        const eKey = option.id.slice('curtain:toggle:'.length);
        if (this.closedCurtains.has(eKey)) {
          this.closedCurtains.delete(eKey);
          this.recomputeVisibility();
          this.pushLog('Você abriu a cortina da janela.');
        } else {
          this.closedCurtains.add(eKey);
          this.recomputeVisibility();
          this.pushLog('Você fechou a cortina — visão bloqueada pela janela.');
        }
        return true;
      }

      case 'light_toggle': {
        const rKey = option.id.slice('light:toggle:'.length);
        if (this.litRooms.has(rKey)) {
          this.litRooms.delete(rKey);
          this.emitWorldFeedback('appliance', '💡', 'Luz OFF');
          this.pushLog('Você apagou a luz do cômodo.');
        } else {
          this.litRooms.add(rKey);
          this.emitWorldFeedback('appliance', '💡', 'Luz ON');
          this.pushLog('Você acendeu a luz do cômodo.');
        }
        return true;
      }

      case 'appliance_use': {
        const parts = option.id.split(':');
        const applianceKind = parts[1] ?? '';
        const furnitureId = option.id.slice(`appliance:${applianceKind}:`.length);
        const h = hashCoords(
          this.seedHash ^ (this.interactionCounter * 2246822519),
          option.targetTx,
          option.targetTy,
        );
        switch (applianceKind) {
          case 'stove':
            if (this.activeAppliances.has(furnitureId)) {
              this.activeAppliances.delete(furnitureId);
              this.emitWorldFeedback('appliance', '🍳', 'Fogão OFF', option.targetTx, option.targetTy);
              this.pushLog('Você desligou o fogão.');
              return true;
            }
            this.activeAppliances.add(furnitureId);
            this.player.needs.hunger = clampNeed(this.player.needs.hunger + 22);
            this.player.needs.energy = clampNeed(this.player.needs.energy - 3);
            this.emitWorldFeedback('hunger', '🍳', '+22 Fome', option.targetTx, option.targetTy);
            this.pushLog('Você preparou uma refeição quente no fogão (+22 fome).');
            return true;
          case 'sink':
            if (this.activeAppliances.has(furnitureId)) {
              this.activeAppliances.delete(furnitureId);
              this.emitWorldFeedback('appliance', '🚰', 'Torneira OFF', option.targetTx, option.targetTy);
              this.pushLog('Você fechou a torneira da pia.');
              return true;
            }
            this.activeAppliances.add(furnitureId);
            this.player.needs.energy = clampNeed(this.player.needs.energy + 6);
            this.player.needs.health = clampNeed(this.player.needs.health + 2);
            this.emitWorldFeedback('energy', '⚡', '+6', option.targetTx, option.targetTy);
            this.pushLog('Você lavou o rosto na pia e se sentiu revigorado (+6 energia, +2 saúde).');
            return true;
          case 'shower':
            if (this.activeAppliances.has(furnitureId)) {
              this.activeAppliances.delete(furnitureId);
              this.emitWorldFeedback('appliance', '🚿', 'Chuveiro OFF', option.targetTx, option.targetTy);
              this.pushLog('Você desligou o chuveiro.');
              return true;
            }
            this.activeAppliances.add(furnitureId);
            this.player.needs.energy = clampNeed(this.player.needs.energy + 14);
            this.player.needs.health = clampNeed(this.player.needs.health + 4);
            this.emitWorldFeedback('energy', '⚡', '+14', option.targetTx, option.targetTy);
            this.pushLog('Você tomou um banho relaxante (+14 energia, +4 saúde).');
            return true;
          case 'toilet':
            this.player.needs.energy = clampNeed(this.player.needs.energy + 5);
            this.emitWorldFeedback('energy', '⚡', '+5', option.targetTx, option.targetTy);
            this.pushLog('Você usou o banheiro e se sentiu mais confortável (+5 energia).');
            return true;
          case 'tv':
            if (this.activeAppliances.has(furnitureId)) {
              this.activeAppliances.delete(furnitureId);
              this.emitWorldFeedback('appliance', '📺', 'TV OFF', option.targetTx, option.targetTy);
              this.pushLog('Você desligou a TV.');
              return true;
            }
            this.activeAppliances.add(furnitureId);
            this.player.needs.energy = clampNeed(this.player.needs.energy + 5);
            this.emitWorldFeedback('appliance', '📺', 'TV ON', option.targetTx, option.targetTy);
            this.pushLog(TV_BROADCASTS[h % TV_BROADCASTS.length]!);
            return true;
          case 'radio':
            if (this.activeAppliances.has(furnitureId)) {
              this.activeAppliances.delete(furnitureId);
              this.emitWorldFeedback('appliance', '📻', 'Rádio OFF', option.targetTx, option.targetTy);
              this.pushLog('Você desligou o rádio.');
              return true;
            }
            this.activeAppliances.add(furnitureId);
            this.player.needs.energy = clampNeed(this.player.needs.energy + 4);
            this.emitWorldFeedback('appliance', '📻', 'Rádio ON', option.targetTx, option.targetTy);
            this.pushLog(RADIO_BROADCASTS[h % RADIO_BROADCASTS.length]!);
            return true;
          case 'lamp':
            if (this.activeAppliances.has(furnitureId)) {
              this.activeAppliances.delete(furnitureId);
              this.emitWorldFeedback('appliance', '💡', 'Abajur OFF', option.targetTx, option.targetTy);
              this.pushLog('Você apagou o abajur.');
              return true;
            }
            this.activeAppliances.add(furnitureId);
            this.emitWorldFeedback('appliance', '💡', 'Abajur ON', option.targetTx, option.targetTy);
            this.pushLog('Você acendeu o abajur.');
            return true;
          case 'sofa':
            this.player.posture = 'seated';
            this.player.needs.energy = clampNeed(this.player.needs.energy + 12);
            if (this.player.needs.hunger > 40) {
              this.player.needs.health = clampNeed(this.player.needs.health + 2);
            }
            this.emitWorldFeedback('energy', '⚡', '+12', option.targetTx, option.targetTy);
            this.pushLog('Você descansou no sofá por alguns minutos (+12 energia).');
            return true;
          case 'chair':
            this.player.posture = 'seated';
            this.player.needs.energy = clampNeed(this.player.needs.energy + 7);
            this.emitWorldFeedback('energy', '⚡', '+7', option.targetTx, option.targetTy);
            this.pushLog('Você sentou na cadeira para recuperar o fôlego (+7 energia).');
            return true;
          case 'medical_bed':
            if (this.player.needs.money < CLINIC_CARE_COST) {
              this.pushLog(`Sem dinheiro suficiente ($${CLINIC_CARE_COST}) para atendimento.`);
              return false;
            }
            this.player.posture = 'lying';
            this.player.needs.money = Math.max(0, this.player.needs.money - CLINIC_CARE_COST);
            this.player.needs.health = clampNeed(this.player.needs.health + 45);
            this.player.needs.energy = clampNeed(this.player.needs.energy + 15);
            this.emitWorldFeedback('health', '❤️', '+45 Saúde', option.targetTx, option.targetTy);
            this.pushLog(
              `Atendimento médico realizado (-$${CLINIC_CARE_COST}, +45 saúde, +15 energia).`,
            );
            return true;
          case 'coffee_machine':
            if (this.activeAppliances.has(furnitureId)) {
              this.activeAppliances.delete(furnitureId);
              this.emitWorldFeedback('appliance', '☕', 'Cafeteira OFF', option.targetTx, option.targetTy);
              this.pushLog('Você desligou a máquina de café.');
              return true;
            }
            this.activeAppliances.add(furnitureId);
            this.player.needs.energy = clampNeed(this.player.needs.energy + 16);
            this.emitWorldFeedback('energy', '☕', '+16 ⚡', option.targetTx, option.targetTy);
            this.pushLog('Você preparou um café fresco na máquina (+16 energia).');
            return true;
          default:
            return false;
        }
      }

      case 'container_search': {
        // id format: container:search:<kind>:<entityId>
        const prefix = 'container:search:';
        const rest = option.id.slice(prefix.length);
        const colonIdx = rest.indexOf(':');
        if (colonIdx === -1) {
          return false;
        }
        const containerKind = rest.slice(0, colonIdx) as SearchableContainerKind;
        const containerId = rest.slice(colonIdx + 1);
        if (this.searchedContainers.has(containerId)) {
          return false;
        }

        const loot = pickContainerLoot(
          containerKind,
          this.seedHash,
          option.targetTx,
          option.targetTy,
        );
        if (loot.itemId && countInventoryItems(this.inventoryItems) >= INVENTORY_MAX_ITEMS) {
          this.pushLog(`Inventário cheio (${INVENTORY_MAX_ITEMS} itens). Libere espaço antes de vasculhar.`);
          return false;
        }

        this.searchedContainers.add(containerId);
        if (loot.itemId) {
          const item = FOOD_CATALOG[loot.itemId];
          this.addItemToSlots(this.inventoryItems, loot.itemId, 1);
          this.pushLog(`${loot.message} (+1 ${item.icon} ${item.name})`);
        } else if (loot.money && loot.money > 0) {
          this.player.needs.money += loot.money;
          this.pushLog(loot.message);
        } else {
          this.pushLog(loot.message);
        }
        return true;
      }

      case 'shop_open': {
        const shopKind = option.shopKind;
        if (!shopKind) {
          return false;
        }
        const building = this.world.getBuildingAt(option.targetTx, option.targetTy);
        const title = building?.name ?? SHOP_CATALOGS[shopKind].title;
        this.activeMenu = { kind: shopKind, title, shopKind };
        this.activeShopKind = shopKind;
        this.pushLog(`Abriu o balcão de ${title}.`);
        return true;
      }

      case 'fridge_open': {
        this.activeMenu = { kind: 'fridge', title: 'Geladeira' };
        this.activeShopKind = null;
        this.pushLog('Abriu a geladeira de casa.');
        return true;
      }

      case 'car_enter': {
        return this.enterCar();
      }

      case 'car_trunk': {
        this.activeMenu = { kind: 'car_trunk', title: 'Porta-Malas do Carro' };
        this.activeShopKind = null;
        this.pushLog('Abriu o porta-malas do carro.');
        return true;
      }

      case 'car_refuel': {
        const needed = Math.max(0, MAX_CAR_FUEL - Math.round(this.carFuel));
        if (needed <= 0) {
          this.pushLog('O tanque do carro já está cheio.');
          return false;
        }
        const cost = Math.max(2, Math.ceil(needed * 0.25));
        if (this.player.needs.money < cost) {
          this.pushLog(`Sem dinheiro suficiente ($${cost}) para abastecer.`);
          return false;
        }
        this.player.needs.money = Math.max(0, this.player.needs.money - cost);
        this.carFuel = MAX_CAR_FUEL;
        this.pushLog(`Tanque abastecido até 100% no Posto Sol (-$${cost}).`);
        return true;
      }

      case 'car_emergency_fuel': {
        const fee = this.player.needs.money >= EMERGENCY_FUEL_COST ? EMERGENCY_FUEL_COST : 0;
        if (fee > 0) {
          this.player.needs.money = Math.max(0, this.player.needs.money - fee);
        }
        this.carFuel = Math.max(this.carFuel, EMERGENCY_FUEL_AMOUNT);
        this.pushLog(
          fee > 0
            ? `Galão de emergência usado (-$${fee}). Combustível em ${Math.round(this.carFuel)}%.`
            : `Ajuda rodoviária gratuita! Combustível em ${Math.round(this.carFuel)}%.`,
        );
        return true;
      }

      case 'pay_fines': {
        return this.payTrafficFines();
      }

      case 'car_repair': {
        const baseCost = computeCarRepairCost(this.carHealth);
        const cost =
          baseCost > 0 && this.hasCarInsurance
            ? Math.max(1, Math.round(baseCost * 0.5))
            : baseCost;
        if (cost <= 0) {
          this.pushLog('O carro já está em excelente estado (100%).');
          return false;
        }
        if (this.player.needs.money < cost) {
          this.pushLog(`Sem dinheiro suficiente ($${cost}) para consertar o carro.`);
          return false;
        }
        this.player.needs.money = Math.max(0, this.player.needs.money - cost);
        this.carHealth = MAX_CAR_HEALTH;
        this.car.damageZones = createDefaultCarDamageZones(MAX_CAR_HEALTH);
        this.emitWorldFeedback('info', '🔧', 'Carro 100%!', this.car.x, this.car.y, 1.8);
        this.pushLog(`Carro consertado até 100% (Excelente) por $${cost}.`);
        return true;
      }

      case 'car_emergency_repair': {
        const fee =
          this.player.needs.money >= CAR_EMERGENCY_REPAIR_FEE ? CAR_EMERGENCY_REPAIR_FEE : 0;
        if (fee > 0) {
          this.player.needs.money = Math.max(0, this.player.needs.money - fee);
        }
        this.carHealth = Math.max(this.carHealth, CAR_EMERGENCY_REPAIR_TARGET);
        this.car.damageZones.front = Math.max(this.car.damageZones.front, CAR_EMERGENCY_REPAIR_TARGET);
        this.car.damageZones.rear = Math.max(this.car.damageZones.rear, CAR_EMERGENCY_REPAIR_TARGET);
        this.car.damageZones.left = Math.max(this.car.damageZones.left, CAR_EMERGENCY_REPAIR_TARGET);
        this.car.damageZones.right = Math.max(this.car.damageZones.right, CAR_EMERGENCY_REPAIR_TARGET);
        this.car.damageZones.engine = Math.max(this.car.damageZones.engine, CAR_EMERGENCY_REPAIR_TARGET);
        this.car.damageZones.windshield = Math.max(this.car.damageZones.windshield, CAR_EMERGENCY_REPAIR_TARGET);
        this.emitWorldFeedback(
          'info',
          '🛠️',
          `Reparo ${Math.round(this.carHealth)}%`,
          this.car.x,
          this.car.y,
          1.8,
        );
        this.pushLog(
          fee > 0
            ? `Reparo de emergência realizado (-$${fee}). Saúde do carro em ${Math.round(this.carHealth)}%.`
            : `Assistência rodoviária gratuita! Saúde do carro em ${Math.round(this.carHealth)}%.`,
        );
        return true;
      }

      case 'car_headlights': {
        this.toggleCarHeadlights();
        return true;
      }

      case 'car_horn': {
        this.honkCarHorn();
        return true;
      }

      case 'melee_attack': {
        return this.attackNearestNpc(option.targetNpcId);
      }

      case 'bench_rest': {
        this.player.posture = 'seated';
        this.player.needs.energy = clampNeed(this.player.needs.energy + 10);
        if (this.player.needs.hunger > 40) {
          this.player.needs.health = clampNeed(this.player.needs.health + 2);
        }
        this.emitWorldFeedback('energy', '⚡', '+10');
        this.pushLog('Você descansou no banco da praça observando a cidade (+10 energia).');
        return true;
      }

      case 'water_drink': {
        this.player.needs.hunger = clampNeed(this.player.needs.hunger + 6);
        this.player.needs.energy = clampNeed(this.player.needs.energy + 8);
        this.player.needs.health = clampNeed(this.player.needs.health + 2);
        this.emitWorldFeedback('energy', '💧', '+8 ⚡');
        this.pushLog('Você bebeu água fresca (+6 fome, +8 energia, +2 saúde).');
        return true;
      }

      case 'notice_read': {
        const title = option.noticeTitle ?? 'Mural Comunitário';
        const lines = option.noticeLines ?? ['Nenhum aviso no momento.'];
        this.activeNotice = { title, lines: [...lines] };
        this.pushLog(`Lendo ${title}.`);
        return true;
      }

      case 'vending_buy': {
        if (this.player.needs.money < VENDING_PRICE) {
          this.pushLog(`Sem dinheiro suficiente ($${VENDING_PRICE}) para a máquina de vendas.`);
          return false;
        }
        if (countInventoryItems(this.inventoryItems) >= INVENTORY_MAX_ITEMS) {
          this.pushLog(`Inventário cheio (${INVENTORY_MAX_ITEMS} itens).`);
          return false;
        }
        const itemId = pickVendingItem(
          this.seedHash,
          option.targetTx,
          option.targetTy,
          this.interactionCounter,
        );
        const item = FOOD_CATALOG[itemId];
        this.player.needs.money = Math.max(0, this.player.needs.money - VENDING_PRICE);
        this.addItemToSlots(this.inventoryItems, itemId, 1);
        this.emitWorldFeedback('money', '💸', `-$${VENDING_PRICE}`);
        this.pushLog(`Comprou ${item.icon} ${item.name} na máquina de vendas (-$${VENDING_PRICE}).`);
        return true;
      }

      case 'atm_use': {
        const lines: string[] = [
          `Saldo disponível: $${Math.round(this.player.needs.money)}`,
          `Dia ${this.clock.day} · ${formatClockTime(this.clock)}`,
        ];
        if (this.lastAtmBonusDay !== this.clock.day) {
          this.lastAtmBonusDay = this.clock.day;
          this.player.needs.money += ATM_DAILY_BONUS;
          lines[0] = `Saldo disponível: $${Math.round(this.player.needs.money)}`;
          lines.push(`Rendimento diário creditado: +$${ATM_DAILY_BONUS}!`);
          this.emitWorldFeedback('money', '💵', `+$${ATM_DAILY_BONUS}`);
          this.pushLog(`Caixa Eletrônico: rendimento diário de +$${ATM_DAILY_BONUS} creditado.`);
        } else {
          lines.push('Rendimento diário já retirado hoje. Volte amanhã!');
          this.pushLog(`Caixa Eletrônico: saldo atual $${Math.round(this.player.needs.money)}.`);
        }
        this.activeNotice = { title: 'Caixa Eletrônico', lines };
        return true;
      }

      case 'bus_travel': {
        const targetCityId = option.id.slice('bus:travel:'.length) as CityId;
        if (this.player.needs.money < BUS_FARE) {
          this.pushLog(`Sem dinheiro suficiente ($${BUS_FARE}) para a passagem de ônibus.`);
          return false;
        }
        const fixed = this.world.getFixedWorldData();
        const destStop = fixed.streetProps.find(
          (p) => p.kind === 'bus_stop' && p.cityId === targetCityId,
        );
        const targetCity = FIXED_CITIES.find((c) => c.id === targetCityId);
        if (!destStop || !targetCity) {
          return false;
        }
        const safeTile = this.findNearestSafeOutdoorTileInCity(
          destStop.tx,
          destStop.ty,
          targetCity.id,
        );
        this.player.needs.money = Math.max(0, this.player.needs.money - BUS_FARE);
        this.player.x = safeTile.tx;
        this.player.y = safeTile.ty;
        this.player.tileX = safeTile.tx;
        this.player.tileY = safeTile.ty;
        this.player.path = [];
        this.player.activeAction = null;
        this.player.pendingPoiId = null;
        this.player.pendingFurnitureId = null;
        this.player.pendingNpcId = null;
        this.player.insidePoiId = null;
        this.activeMenu = null;
        this.activeShopKind = null;
        this.activeNotice = null;
        this.recomputeVisibility();
        this.npcManager.syncNearbyResidents(
          this.world,
          this.player.tileX,
          this.player.tileY,
          this.clock.hour + this.clock.minute / 60,
        );
        this.trafficManager.seedInitialTraffic(
          this.world,
          this.npcManager.getPopulationCensus(this.world).residents,
          this.player.x,
          this.player.y,
          this.car.x,
          this.car.y,
          this.clock.hour + this.clock.minute / 60,
          this.weather,
        );
        this.pushLog(`Você pegou o ônibus para ${targetCity.name} (-$${BUS_FARE}).`);
        return true;
      }

      case 'bed_rest': {
        const furnitureId = option.id.slice('bed:rest:'.length);
        const furniture = this.world.getFurnitureById(furnitureId);
        return furniture ? this.startFurnitureAction(furniture) : false;
      }

      case 'work_shift': {
        const poiId = option.id.slice('work:shift:'.length);
        const poi = this.world.getPoiById(poiId);
        return poi ? this.startPoiAction(poi) : false;
      }

      default:
        return false;
    }
  }

  private findNearestSafeOutdoorTileInCity(
    tx: number,
    ty: number,
    targetCityId: CityId,
  ): TileCoord {
    const isSafeInCity = (x: number, y: number): boolean =>
      this.world.isTileEscapable(x, y) &&
      !this.world.isInteriorTile(x, y) &&
      !isInteriorFloorTile(this.world.getTile(x, y)) &&
      getCityContainingTile(x, y)?.id === targetCityId;

    if (isSafeInCity(tx, ty)) {
      return { tx, ty };
    }

    const maxRadius = 24;
    for (let r = 1; r <= maxRadius; r += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        const nx = tx + dx;
        const topY = ty - r;
        if (isSafeInCity(nx, topY)) {
          return { tx: nx, ty: topY };
        }
        const botY = ty + r;
        if (isSafeInCity(nx, botY)) {
          return { tx: nx, ty: botY };
        }
      }
      for (let dy = -r + 1; dy <= r - 1; dy += 1) {
        const ny = ty + dy;
        const leftX = tx - r;
        if (isSafeInCity(leftX, ny)) {
          return { tx: leftX, ty: ny };
        }
        const rightX = tx + r;
        if (isSafeInCity(rightX, ny)) {
          return { tx: rightX, ty: ny };
        }
      }
    }

    return this.world.findNearestSafeOutdoorTile(tx, ty);
  }

  /**
   * Developer mode helper: adds a finite positive amount of money while alive (INV-BIZ-01, INV-BIZ-04).
   */
  public devAddMoney(amount: number): boolean {
    if (this.status === 'dead' || !Number.isFinite(amount) || amount <= 0) {
      return false;
    }
    const safeAmount = Math.min(amount, 1_000_000_000);
    this.player.needs.money = Math.min(
      Number.MAX_SAFE_INTEGER,
      Math.max(0, this.player.needs.money + safeAmount),
    );
    this.pushLog(`[DEV] +$${formatBrInteger(safeAmount)} adicionados.`);
    this.evaluateMilestones(true);
    return true;
  }

  /**
   * Developer mode helper: sets health, energy, or hunger clamped to [0, 100] while alive (INV-BIZ-01, INV-BIZ-04).
   */
  public devSetNeed(need: DevNeedKey, value: number): boolean {
    if (this.status === 'dead' || !Number.isFinite(value)) {
      return false;
    }
    if (need !== 'health' && need !== 'energy' && need !== 'hunger') {
      return false;
    }
    const clamped = clampNeed(value);
    this.player.needs[need] = clamped;
    if (need === 'health' && clamped <= 0) {
      this.checkPermadeath(false);
    }
    return true;
  }

  /**
   * Developer mode helper: toggles infinite car fuel while alive (INV-BIZ-04, INV-BIZ-09).
   * Enabling immediately refills the tank to 100% and disables fuel deduction while driving.
   */
  public devSetInfiniteFuel(enabled: boolean): boolean {
    if (this.status === 'dead') {
      return false;
    }
    const next = Boolean(enabled);
    this.devInfiniteFuel = next;
    if (next) {
      this.carFuel = MAX_CAR_FUEL;
    }
    this.pushLog(
      next
        ? '[DEV] Combustível infinito ativado (tanque cheio).'
        : '[DEV] Combustível infinito desativado.',
    );
    return true;
  }

  /**
   * Developer mode helper: sets car health clamped to [0, 100] while alive (INV-BIZ-04, INV-BIZ-15).
   */
  public devSetCarHealth(value: number): boolean {
    if (this.status === 'dead' || !Number.isFinite(value)) {
      return false;
    }
    this.carHealth = clampCarHealth(value);
    this.car.damageZones = createDefaultCarDamageZones(this.carHealth);
    return true;
  }

  /**
   * Developer mode helper: switches active vehicle tier (and unlocks ownership) while alive (INV-BIZ-04).
   */
  public devSetVehicleTier(tierId: VehicleTierId): boolean {
    if (this.status === 'dead') {
      return false;
    }
    const tier = VEHICLE_TIERS.find((t) => t.id === tierId);
    if (!tier) {
      return false;
    }
    if (!this.ownedVehicleTiers.includes(tierId)) {
      this.ownedVehicleTiers.push(tierId);
    }
    this.vehicleTierId = tierId;
    this.pushLog(`[DEV] Veículo ajustado para ${tier.name}.`);
    return true;
  }

  /**
   * Developer mode helper: sets time of day clamped to [00:00, 23:59] without rewinding
   * elapsedMinutes below 0 or breaking the calendar (INV-SIM-02, INV-BIZ-04).
   * Preserves the active weather so QA time-of-day toggles do not overwrite forced weather.
   */
  public devSetTimeOfDay(hour: number, minute = 0): boolean {
    if (this.status === 'dead' || !Number.isFinite(hour) || !Number.isFinite(minute)) {
      return false;
    }
    const clampedHour = Math.max(0, Math.min(23, Math.floor(hour)));
    const clampedMinute = Math.max(0, Math.min(59, Math.floor(minute)));
    const targetMinuteOfDay = clampedHour * 60 + clampedMinute;
    const currentDayStartElapsed = (this.clock.day - 1) * MINUTES_PER_DAY - STARTING_MINUTE_OF_DAY;
    const sameDayElapsed = currentDayStartElapsed + targetMinuteOfDay;
    const nextElapsed = sameDayElapsed >= 0 ? sameDayElapsed : sameDayElapsed + MINUTES_PER_DAY;

    this.clock = createClock(nextElapsed);
    this.weather = {
      ...this.weather,
      nextChangeMinute: this.clock.elapsedMinutes + MAX_WEATHER_DURATION_MINUTES,
    };
    this.player.appearance = computeAgedAppearance(this.basePlayerAppearance, this.clock.ageYears);
    this.syncCarHeadlightsAuto();
    this.npcManager.syncNearbyResidents(
      this.world,
      this.player.tileX,
      this.player.tileY,
      this.clock.hour + this.clock.minute / 60,
    );
    this.pushLog(`[DEV] Horário ajustado para ${formatClockTime(this.clock)} (Dia ${this.clock.day}).`);
    return true;
  }

  /**
   * Developer mode helper: deterministically advances the game clock forward by hours
   * (clamped to (0, 24]) and steps weather accordingly (INV-SIM-02, INV-BIZ-04, INV-BIZ-11).
   */
  public devAdvanceHour(hours = 1): boolean {
    if (this.status === 'dead' || !Number.isFinite(hours) || hours <= 0) {
      return false;
    }
    const safeHours = Math.min(24, hours);
    this.clock = advanceClock(this.clock, safeHours * 60);
    this.weather = stepWeather(this.world.seed, this.weather, this.clock.elapsedMinutes);
    this.player.appearance = computeAgedAppearance(this.basePlayerAppearance, this.clock.ageYears);
    this.syncCarHeadlightsAuto();
    this.npcManager.syncNearbyResidents(
      this.world,
      this.player.tileX,
      this.player.tileY,
      this.clock.hour + this.clock.minute / 60,
    );
    this.checkPermadeath();
    const label = Number.isInteger(safeHours) ? `${safeHours}h` : `${safeHours.toFixed(1)}h`;
    this.pushLog(
      `[DEV] Tempo avançado +${label} (${formatClockTime(this.clock)}, Dia ${this.clock.day}).`,
    );
    return true;
  }

  /**
   * Developer mode helper: forces a valid WeatherKind with clamped intensity [0, 1]
   * and holds it for MAX_WEATHER_DURATION_MINUTES (INV-BIZ-04, INV-BIZ-11).
   */
  public devSetWeather(kind: WeatherKind, intensity?: number): boolean {
    if (this.status === 'dead' || !(WEATHER_KINDS as ReadonlyArray<string>).includes(kind)) {
      return false;
    }
    if (intensity !== undefined && !Number.isFinite(intensity)) {
      return false;
    }
    const defaultIntensity =
      kind === 'clear' ? 0 : kind === 'overcast' ? 0.35 : kind === 'rain' ? 0.7 : 0.95;
    const rawIntensity = intensity === undefined ? defaultIntensity : intensity;
    const clampedIntensity =
      kind === 'clear' ? 0 : Math.round(Math.max(0, Math.min(1, rawIntensity)) * 1000) / 1000;

    this.weather = {
      kind,
      intensity: clampedIntensity,
      nextChangeMinute: this.clock.elapsedMinutes + MAX_WEATHER_DURATION_MINUTES,
    };
    this.pushLog(
      `[DEV] Clima ajustado: ${WEATHER_LABELS[kind]} (${Math.round(clampedIntensity * 100)}%).`,
    );
    return true;
  }

  /**
   * Developer mode helper: safely teleports the player to validated coordinates for QA
   * without getting stuck inside walls, water, or obstacles (INV-BIZ-04, INV-BIZ-10).
   */
  public devTeleport(target: DevTeleportTarget): boolean {
    if (
      this.status === 'dead' ||
      !(DEV_TELEPORT_TARGETS as ReadonlyArray<string>).includes(target)
    ) {
      return false;
    }

    if (this.activeDialogue) {
      this.closeDialogue();
    }
    this.activeMenu = null;
    this.activeShopKind = null;
    this.activeNotice = null;
    this.player.path = [];
    this.player.activeAction = null;
    this.player.pendingPoiId = null;
    this.player.pendingFurnitureId = null;
    this.player.pendingNpcId = null;
    this.player.pendingBoardCar = false;
    this.player.insidePoiId = null;
    this.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.playerDesiredFacingAngle = null;
    this.playerLookTargetAngle = null;
    this.vehicleInput = createNeutralVehicleInput();

    const parkCarIfNeeded = (): void => {
      if (!this.car.inCar) {
        return;
      }
      this.car.inCar = false;
      this.car.controlMode = 'autopilot';
      this.car.speed = 0;
      this.car.vx = 0;
      this.car.vy = 0;
      this.car.lateralVelocity = 0;
      this.car.angularVelocity = 0;
      this.car.steeringAngle = 0;
      this.car.pitch = 0;
      this.car.roll = 0;
      this.car.brakeLightsOn = false;
      this.car.reverseLightsOn = false;
      this.car.headlightsOn = false;
      this.car.hornTimer = 0;
      this.car.seatbeltFastened = false;
      this.headlightsManualOverride = false;
    };

    const setPlayerOnFootAt = (x: number, y: number, tx: number, ty: number): void => {
      this.player.x = x;
      this.player.y = y;
      this.player.tileX = tx;
      this.player.tileY = ty;
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.speed = 0;
      this.player.angularVelocity = 0;
      this.player.gait = 'idle';
      this.player.posture = 'standing';
      this.player.strideAmplitude = 0;
      this.player.bodyLean = 0;
      this.player.lateralLean = 0;
    };

    if (target === 'car') {
      const carTileValid =
        isInsideFixedWorld(this.car.tileX, this.car.tileY) &&
        !isVehicleBlockedTile(this.world, this.car.tileX, this.car.tileY);
      if (!carTileValid) {
        const rescuedCar = this.world.findNearestSafeRoadTile(this.car.tileX, this.car.tileY);
        this.car.x = rescuedCar.tx;
        this.car.y = rescuedCar.ty;
        this.car.tileX = rescuedCar.tx;
        this.car.tileY = rescuedCar.ty;
        this.car.surface = tileKindToVehicleSurface(
          this.world.getTile(rescuedCar.tx, rescuedCar.ty),
        );
      }

      if (this.car.inCar) {
        this.player.x = this.car.x;
        this.player.y = this.car.y;
        this.player.tileX = this.car.tileX;
        this.player.tileY = this.car.tileY;
      } else {
        const rightX = -Math.sin(this.car.heading);
        const rightY = Math.cos(this.car.heading);
        const sideCandidates: ReadonlyArray<[number, number]> = [
          [this.car.x - rightX * 1.25, this.car.y - rightY * 1.25],
          [this.car.x + rightX * 1.25, this.car.y + rightY * 1.25],
        ];
        let placed = false;
        for (const [cx, cy] of sideCandidates) {
          const tx = Math.round(cx);
          const ty = Math.round(cy);
          if (
            this.world.isTileEscapable(tx, ty, this.lockedDoors) &&
            !this.world.isInteriorTile(tx, ty)
          ) {
            setPlayerOnFootAt(cx, cy, tx, ty);
            placed = true;
            break;
          }
        }
        if (!placed) {
          const offsets: ReadonlyArray<[number, number]> = [
            [0, -1],
            [0, 1],
            [-1, 0],
            [1, 0],
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
          ];
          for (const [dx, dy] of offsets) {
            const tx = this.car.tileX + dx;
            const ty = this.car.tileY + dy;
            if (
              this.world.isTileEscapable(tx, ty, this.lockedDoors) &&
              !this.world.isInteriorTile(tx, ty)
            ) {
              setPlayerOnFootAt(tx, ty, tx, ty);
              placed = true;
              break;
            }
          }
        }
        if (!placed) {
          const safe = this.world.findNearestSafeOutdoorTile(this.car.tileX, this.car.tileY);
          setPlayerOnFootAt(safe.tx, safe.ty, safe.tx, safe.ty);
        }
      }
    } else {
      parkCarIfNeeded();
      let dest: TileCoord;

      if (target === 'home_interior') {
        const preferred: TileCoord = { tx: 6, ty: 7 };
        if (
          this.world.isTileEscapable(preferred.tx, preferred.ty, this.lockedDoors) &&
          this.world.getBuildingAt(preferred.tx, preferred.ty)?.id === PLAYER_HOME_ID
        ) {
          dest = preferred;
        } else {
          let found: TileCoord | null = null;
          for (let ty = PLAYER_HOME_FOOTPRINT.minTy; ty <= PLAYER_HOME_FOOTPRINT.maxTy && !found; ty += 1) {
            for (let tx = PLAYER_HOME_FOOTPRINT.minTx; tx <= PLAYER_HOME_FOOTPRINT.maxTx; tx += 1) {
              if (
                this.world.isTileEscapable(tx, ty, this.lockedDoors) &&
                this.world.getBuildingAt(tx, ty)?.id === PLAYER_HOME_ID
              ) {
                found = { tx, ty };
                break;
              }
            }
          }
          dest =
            found ??
            this.world.findNearestSafeOutdoorTile(
              PLAYER_HOME_FOOTPRINT.doorTile.tx,
              PLAYER_HOME_FOOTPRINT.doorTile.ty,
            );
        }
      } else if (target === 'home_outside') {
        const door = PLAYER_HOME_FOOTPRINT.doorTile;
        dest = this.world.isTileEscapable(door.tx, door.ty, this.lockedDoors)
          ? { tx: door.tx, ty: door.ty }
          : this.world.findNearestSafeOutdoorTile(door.tx, door.ty);
      } else {
        const fixed = this.world.getFixedWorldData();
        const destStop = fixed.streetProps.find(
          (p) => p.kind === 'bus_stop' && p.cityId === target,
        );
        const city = FIXED_CITIES.find((c) => c.id === target);
        const baseTx = destStop?.tx ?? city?.centerTx ?? 6;
        const baseTy = destStop?.ty ?? city?.centerTy ?? 9;
        dest = this.findNearestSafeOutdoorTileInCity(baseTx, baseTy, target);
      }

      setPlayerOnFootAt(dest.tx, dest.ty, dest.tx, dest.ty);
    }

    this.recomputeVisibility();
    this.npcManager.syncNearbyResidents(
      this.world,
      this.player.tileX,
      this.player.tileY,
      this.clock.hour + this.clock.minute / 60,
    );
    this.trafficManager.seedInitialTraffic(
      this.world,
      this.npcManager.getPopulationCensus(this.world).residents,
      this.player.x,
      this.player.y,
      this.car.x,
      this.car.y,
      this.clock.hour + this.clock.minute / 60,
      this.weather,
    );
    this.pushLog(`[DEV] Teleporte: ${DEV_TELEPORT_LABELS[target]}.`);
    return true;
  }

  /**
   * Deterministically fast-forwards an active sleep ('bed' | 'home') or 'work' activity
   * via bounded deterministic step() increments (<= 2 game minutes per step, clamped to remaining minutes)
   * until the activity completes or is interrupted (critical need, random event, death, or step cap).
   */
  public fastForwardActiveAction(): ActivityTransitionResult | null {
    const action = this.player.activeAction;
    if (
      this.status === 'dead' ||
      this.activeDialogue !== null ||
      this.activeEvent !== null ||
      !action ||
      (action.kind !== 'bed' && action.kind !== 'home' && action.kind !== 'work')
    ) {
      return null;
    }

    const actionKind = action.kind;
    const poiName = action.poiName;
    const startElapsed = this.clock.elapsedMinutes;
    const startTime = formatClockTime(this.clock);
    const startDay = this.clock.day;
    const startMoney = this.player.needs.money;
    const startEnergy = this.player.needs.energy;
    const startHunger = this.player.needs.hunger;
    const startHealth = this.player.needs.health;

    const wasWorkCritical = actionKind === 'work' && this.isPlayerCritical();
    const wasSleepCritical =
      (actionKind === 'bed' || actionKind === 'home') &&
      (this.player.needs.hunger <= CRITICAL_NEED_THRESHOLD ||
        this.player.needs.health <= CRITICAL_NEED_THRESHOLD);

    const savedSpeed = this.speed;
    let outcome: ActivityTransitionResult['outcome'] = 'completed';
    const isDead = (): boolean => this.status === 'dead';
    const MAX_STEPS = 4000;
    const TARGET_GAME_MINUTES_PER_STEP = 2.0;

    try {
      for (let i = 0; i < MAX_STEPS; i += 1) {
        if (isDead()) {
          outcome = 'interrupted_death';
          break;
        }
        if (this.activeEvent !== null) {
          outcome = 'interrupted_event';
          break;
        }
        const currentAction = this.player.activeAction;
        if (currentAction === null) {
          outcome = 'completed';
          break;
        }

        // Check for critical interruption during activity
        if (actionKind === 'work' && !wasWorkCritical && this.isPlayerCritical()) {
          this.cancelAction();
          this.pushLog('Trabalho interrompido: um estado entrou em nível crítico!');
          outcome = 'interrupted_critical';
          break;
        }
        if (
          (actionKind === 'bed' || actionKind === 'home') &&
          !wasSleepCritical &&
          (this.player.needs.hunger <= CRITICAL_NEED_THRESHOLD ||
            this.player.needs.health <= CRITICAL_NEED_THRESHOLD)
        ) {
          this.cancelAction();
          this.pushLog('Você acordou: fome ou saúde entrou em nível crítico!');
          outcome = 'interrupted_critical';
          break;
        }

        const workMult = this.getWorkTimeMultiplier();
        const stepSpeed: GameSpeed = workMult > 1 ? 2 : 20;
        this.speed = stepSpeed;
        const effectiveRate =
          workMult > 1
            ? Math.min(MAX_COMBINED_WORK_SPEED, stepSpeed * workMult)
            : stepSpeed;
        const gameMinutesPerRealSecond = effectiveRate * GAME_MINUTES_PER_REAL_SECOND;
        const remainingMinutes = Math.max(0.01, currentAction.remainingMinutes);
        const targetMinutes = Math.min(TARGET_GAME_MINUTES_PER_STEP, remainingMinutes + 0.005);
        const stepDt = Math.min(
          MAX_STEP_DT_SECONDS,
          Math.max(0.001, targetMinutes / gameMinutesPerRealSecond),
        );

        this.step(stepDt);
      }

      // Re-check terminal state after final step
      if (isDead()) {
        outcome = 'interrupted_death';
      } else if (this.activeEvent !== null) {
        outcome = 'interrupted_event';
      } else if (this.player.activeAction !== null && outcome === 'completed') {
        outcome = 'interrupted_timeout';
      }
    } finally {
      this.speed = savedSpeed;
    }

    return {
      actionKind,
      poiName,
      outcome,
      elapsedGameMinutes: Math.max(0, this.clock.elapsedMinutes - startElapsed),
      startTime,
      endTime: formatClockTime(this.clock),
      startDay,
      endDay: this.clock.day,
      moneyDelta: Math.round(this.player.needs.money - startMoney),
      energyDelta: Math.round(this.player.needs.energy - startEnergy),
      hungerDelta: Math.round(this.player.needs.hunger - startHunger),
      healthDelta: Math.round(this.player.needs.health - startHealth),
    };
  }

  /**
   * Testing helper to inspect or verify edge conditions without leaking mutable internals.
   */
  public getNeeds(): Readonly<Needs> {
    return { ...this.player.needs };
  }
}

export type DevNeedKey = 'health' | 'energy' | 'hunger';

export const DEV_TELEPORT_TARGETS = [
  'home_interior',
  'home_outside',
  'vila_aurora',
  'porto_sol',
  'serra_verde',
  'car',
] as const;

export type DevTeleportTarget = (typeof DEV_TELEPORT_TARGETS)[number];

export const DEV_TELEPORT_LABELS: Record<DevTeleportTarget, string> = {
  home_interior: 'Casa (Dentro)',
  home_outside: 'Casa (Fora)',
  vila_aurora: 'Vila Aurora',
  porto_sol: 'Porto Sol',
  serra_verde: 'Serra Verde',
  car: 'Meu Carro',
};

export interface ActivityTransitionResult {
  actionKind: ActionKind;
  poiName: string;
  outcome:
    | 'completed'
    | 'interrupted_critical'
    | 'interrupted_event'
    | 'interrupted_death'
    | 'interrupted_timeout';
  elapsedGameMinutes: number;
  startTime: string;
  endTime: string;
  startDay: number;
  endDay: number;
  moneyDelta: number;
  energyDelta: number;
  hungerDelta: number;
  healthDelta: number;
}
