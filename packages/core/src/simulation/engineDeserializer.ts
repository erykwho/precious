import { createClock, isValidGameSpeed } from '../clock/clock.js';
import {
  computeAgedAppearance,
  generatePlayerAppearance,
  sanitizePlayerAppearance,
} from '../entities/appearance.js';
import { BrokenPropRecord, PlayerPosture } from '../entities/types.js';
import {
  EVERYDAY_EVENT_CHANCE,
  EVENT_CHECK_INTERVAL_MINUTES,
  HOSTILE_STRANGER_CHANCE,
  sanitizePendingFollowUps,
} from '../events/randomEvents.js';
import {
  DOCTOR_APPEARANCE,
  HOSPITAL_DOCTOR_NPC_ID,
  pickDoctorName,
} from '../health/hospital.js';
import { computeLimpFactor, sanitizeInjuries } from '../health/injuries.js';
import {
  CAR_TRUNK_MAX_ITEMS,
  FoodItemId,
  INVENTORY_MAX_ITEMS,
  createStarterCarTrunkStock,
  createStarterFridgeStock,
  isWeaponItem,
} from '../inventory/items.js';
import { DialogueTopic } from '../npcs/dialogue.js';
import { NpcManager } from '../npcs/npcManager.js';
import { NpcRelationshipMemory, sanitizeNpcMemories } from '../npcs/relationships.js';
import {
  MAX_CAR_HEALTH,
  clampCarHealth,
  sanitizeCarDamageZones,
  syncCarLightDamageFlags,
} from '../physics/carCondition.js';
import { isVehicleBlockedTile } from '../physics/collision.js';
import {
  createLocomotionState,
  facingVectorToAngle,
  wrapAngle,
} from '../physics/locomotion.js';
import {
  createDefaultCarState,
  createNeutralVehicleInput,
  tileKindToVehicleSurface,
  wrapVehicleAngle,
} from '../physics/vehiclePhysics.js';
import {
  generateDailyObjectives,
  generateDeliveryContracts,
  sanitizeActiveDelivery,
  sanitizeCompletedDeliveryIds,
  sanitizeDailyObjectives,
} from '../progression/contracts.js';
import {
  createInitialLifeProgressStats,
  sanitizeLifeProgressStats,
  sanitizeUnlockedMilestones,
} from '../progression/milestones.js';
import {
  cloneSkills,
  createInitialSkills,
  sanitizeCareerTrackId,
  sanitizeSkills,
} from '../progression/skills.js';
import {
  sanitizeHomeUpgrades,
  sanitizeOwnedVehicleTiers,
  sanitizeVehicleTierId,
} from '../progression/upgrades.js';
import { hashSeed } from '../rng/prng.js';
import { SAVE_SCHEMA_VERSION, SavedLifeState } from '../storage/types.js';
import { TrafficManager } from '../traffic/trafficManager.js';
import { vectorToFacingDirection } from '../vision/visibility.js';
import { createInitialWeather, sanitizeWeatherState } from '../weather/weatherSystem.js';
import { WorldMap } from '../world/chunkGenerator.js';
import { getCityContainingTile, isInsideFixedWorld } from '../world/fixedWorld.js';
import {
  CreateEngineOptions,
  EngineMutableState,
  MAX_FRIDGE_ITEMS,
  MAX_LOG_ENTRIES,
  MORNING_BUFF_DURATION_MINUTES,
  clampNeed,
  computeMinimapMarkers,
  isDuskOrNight,
  isPlayerHomeEdge,
  pushLog,
  recomputeVisibility,
  sanitizeInventorySlots,
} from './engineState.js';
import { sanitizeBrokenProps } from './vehicleSimulation.js';
import { MAX_CAR_FUEL } from './worldInteractions.js';

export function createInitialEngineState(options: CreateEngineOptions): EngineMutableState {
  const s = {} as { -readonly [K in keyof EngineMutableState]: EngineMutableState[K] };
  s.world = new WorldMap(options.seed);
  s.npcManager = new NpcManager(options.seed);
  s.trafficManager = new TrafficManager(options.seed);
  s.seedHash = hashSeed(options.seed);
  s.enableRandomEvents = options.enableRandomEvents ?? true;
  s.randomEventChance = options.randomEventChance ?? HOSTILE_STRANGER_CHANCE;
  // Preserve strict determinism for existing tests that override randomEventChance
  s.everydayEventChance =
    options.everydayEventChance ??
    (options.randomEventChance !== undefined ? 0 : EVERYDAY_EVENT_CHANCE);
  s.staticMinimapMarkers = computeMinimapMarkers(s.world);
  s.status = 'alive';
  s.speed = 1;
  s.clock = createClock(0);
  s.weather = createInitialWeather(options.seed, s.clock.elapsedMinutes);
  // Start on the sidewalk right in front of the player's house front door (6, 9), facing south toward the street
  const initialSpawn = s.world.isTileEscapable(6, 9)
    ? { tx: 6, ty: 9 }
    : s.world.findNearestSafeOutdoorTile(6, 9);
  const initialCar = s.world.isSafeRoadTile(6, 12)
    ? { tx: 6, ty: 12 }
    : s.world.findNearestSafeRoadTile(6, 12);

  const initialLoc = createLocomotionState(Math.PI / 2);
  s.basePlayerAppearance = generatePlayerAppearance(options.seed);
  s.player = {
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
    appearance: computeAgedAppearance(s.basePlayerAppearance, s.clock.ageYears),
    equippedWeaponId: null,
    injuries: [],
    limpFactor: 0,
    attackCooldown: 0,
    attackSwingTimer: 0,
    wetness: 0,
    hasCold: false,
    currentBuildingId: s.world.getBuildingAt(initialSpawn.tx, initialSpawn.ty)?.id ?? null,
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
  s.car = createDefaultCarState(
    initialCar.tx,
    initialCar.ty,
    0,
    false,
    tileKindToVehicleSurface(s.world.getTile(initialCar.tx, initialCar.ty)),
  );
  s.visibleTiles = new Set<string>();
  s.exploredTiles = new Set<string>();
  s.exploredTilesDirty = true;
  s.cachedExploredTiles = [];
  s.openDoors = new Set<string>();
  s.npcAutoCloseDoors = new Map<string, number>();
  s.lockedDoors = new Set<string>();
  s.openWindows = new Set<string>();
  s.closedCurtains = new Set<string>();
  s.litRooms = new Set<string>();
  s.activeAppliances = new Set<string>();
  s.headlightsManualOverride = false;
  s.worldFeedbackEvents = [];
  s.nextFeedbackId = 1;
  s.carFuel = MAX_CAR_FUEL;
  s.carHealth = MAX_CAR_HEALTH;
  s.carCollisionCooldown = 0;
  s.brokenProps = new Map<string, BrokenPropRecord>();
  s.brokenPropIds = new Set<string>();
  s.collisionEvents = [];
  s.nextCollisionEventId = 1;
  s.crashDazeTimer = 0;
  s.unpaidFines = 0;
  s.fineOverdueDays = 0;
  s.lastFineInterestDay = 0;
  s.lastFineEnforcementMinute = -999;
  s.skills = createInitialSkills();
  s.careerTrack = 'escritorio';
  s.dailyObjectivesDay = 1;
  s.dailyObjectives = generateDailyObjectives(s.world.seed, 1);
  s.availableDeliveries = generateDeliveryContracts(s.world.seed, 1);
  s.activeDelivery = null;
  s.lastCargoJolt = null;
  s.nextCargoJoltSeq = 0;
  s.completedDeliveryIds = new Set<string>();
  s.lastReadBookDay = {};
  s.vehicleTierId = 'compact_sedan';
  s.ownedVehicleTiers = ['compact_sedan'];
  s.homeUpgrades = [];
  s.hasCarInsurance = false;
  s.lastHealthLossSource = 'other';
  s.lastSpeedingFineMinute = -999;
  s.unbuckledWarnCooldown = 0;
  s.simElapsedSec = 0;
  s.devInfiniteFuel = false;
  s.searchedContainers = new Set<string>();
  s.carTrunkStock = createStarterCarTrunkStock();
  s.inventoryItems = [{ itemId: 'cereal_bar', quantity: 1 }];
  s.fridgeStock = createStarterFridgeStock();
  s.activeMenu = null;
  s.activeShopKind = null;
  s.activeNotice = null;
  s.interactionCounter = 0;
  s.lastAtmBonusDay = -1;
  s.coldMinutesRemaining = 0;
  s.lastLivingCostDay = 0;
  s.morningBuffMinutesRemaining = 0;
  s.morningBuffChecklist = { slept: false, breakfast: false, coffee: false };
  s.activeDialogue = null;
  s.hospitalDoctor = null;
  s.lastHospitalCollapseCause = null;
  s.hospitalBedsideTile = null;
  s.dialogueContext = null;
  s.dialogueUsedTopics = new Set<DialogueTopic>();
  s.dialogueCounter = 0;
  s.npcMemories = new Map<string, NpcRelationshipMemory>();
  s.relationshipsDirty = true;
  s.relationshipsRevision = 0;
  s.cachedSortedRelationships = [];
  s.cachedMilestonesKey = '';
  s.cachedMilestones = [];
  s.cachedNearbyInteractionsKey = '';
  s.cachedNearbyInteractions = [];
  s.lifeProgressStats = createInitialLifeProgressStats(
    getCityContainingTile(initialSpawn.tx, initialSpawn.ty)?.id ?? 'vila_aurora',
  );
  s.unlockedMilestoneDays = {};
  s.activeEvent = null;
  s.pendingFollowUps = [];
  s.eventRollCounter = 0;
  s.nextEventCheckMinute = EVENT_CHECK_INTERVAL_MINUTES;
  s.summary = null;
  s.logs = [];
  s.nextLogId = 1;
  s.vehicleInput = createNeutralVehicleInput();
  s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
  s.playerDesiredFacingAngle = null;
  s.playerLookTargetAngle = null;
  s.lastVisibilityFacingAngle = -Math.PI / 2;

  recomputeVisibility(s);
  s.npcManager.syncNearbyResidents(
    s.world,
    s.player.tileX,
    s.player.tileY,
    s.clock.hour + s.clock.minute / 60,
    { day: s.clock.day, weather: s.weather },
  );
  s.trafficManager.seedInitialTraffic(
    s.world,
    s.npcManager.getPopulationCensus(s.world).residents,
    s.player.x,
    s.player.y,
    s.car.x,
    s.car.y,
    s.clock.hour + s.clock.minute / 60,
    s.weather,
  );
  pushLog(s, 'Uma nova vida começou em Vila Aurora. Seu carro está estacionado na avenida!');
  return s;
}

export function hydrateEngineStateFromSave(
  s: EngineMutableState,
  saved: SavedLifeState,
): void {
  s.status = saved.status === 'dead' ? 'dead' : 'alive';
  s.speed = isValidGameSpeed(saved.speed) ? saved.speed : 1;
  s.npcAutoCloseDoors = new Map<string, number>();
  s.clock = createClock(saved.elapsedMinutes);
  s.weather = sanitizeWeatherState(saved.weather, saved.seed, s.clock.elapsedMinutes);

  const fx = typeof saved.facingX === 'number' && Number.isFinite(saved.facingX) ? saved.facingX : 0;
  const fy = typeof saved.facingY === 'number' && Number.isFinite(saved.facingY) ? saved.facingY : -1;
  const fLen = Math.hypot(fx, fy) || 1;

  if (saved.openDoors && saved.openDoors.length > 0) {
    s.openDoors = new Set(saved.openDoors);
    s.world.applyOpenDoors(saved.openDoors);
  }

  if (saved.lockedDoors && saved.lockedDoors.length > 0) {
    const validLocked = saved.lockedDoors.filter((k) => isPlayerHomeEdge(s, k));
    s.lockedDoors = new Set(validLocked);
    for (const k of validLocked) {
      s.openDoors.delete(k);
    }
    s.world.applyLockedDoors(validLocked);
  }

  s.openWindows = new Set(saved.openWindows ?? []);
  s.closedCurtains = new Set(saved.closedCurtains ?? []);
  s.litRooms = new Set(saved.litRooms ?? []);
  s.searchedContainers = new Set(saved.searchedContainers ?? []);
  s.carFuel =
    typeof saved.carFuel === 'number' && Number.isFinite(saved.carFuel)
      ? Math.max(0, Math.min(MAX_CAR_FUEL, saved.carFuel))
      : MAX_CAR_FUEL;
  s.carHealth =
    typeof saved.carHealth === 'number' && Number.isFinite(saved.carHealth)
      ? clampCarHealth(saved.carHealth)
      : MAX_CAR_HEALTH;
  s.devInfiniteFuel = saved.devInfiniteFuel === true;
  if (s.devInfiniteFuel) {
    s.carFuel = MAX_CAR_FUEL;
  }
  s.lastAtmBonusDay =
    typeof saved.lastAtmBonusDay === 'number' && Number.isFinite(saved.lastAtmBonusDay)
      ? Math.trunc(saved.lastAtmBonusDay)
      : -1;
  s.coldMinutesRemaining =
    typeof saved.coldMinutesRemaining === 'number' && Number.isFinite(saved.coldMinutesRemaining)
      ? Math.max(0, saved.coldMinutesRemaining)
      : 0;
  s.lastLivingCostDay =
    typeof saved.lastLivingCostDay === 'number' && Number.isFinite(saved.lastLivingCostDay)
      ? Math.max(0, Math.trunc(saved.lastLivingCostDay))
      : 0;
  s.morningBuffMinutesRemaining =
    typeof saved.morningBuffMinutesRemaining === 'number' &&
    Number.isFinite(saved.morningBuffMinutesRemaining)
      ? Math.max(0, Math.min(MORNING_BUFF_DURATION_MINUTES, saved.morningBuffMinutesRemaining))
      : 0;
  s.morningBuffChecklist = {
    slept: saved.morningBuffChecklist?.slept === true,
    breakfast: saved.morningBuffChecklist?.breakfast === true,
    coffee: saved.morningBuffChecklist?.coffee === true,
  };
  s.carTrunkStock =
    saved.carTrunkStock !== undefined
      ? sanitizeInventorySlots(saved.carTrunkStock, CAR_TRUNK_MAX_ITEMS)
      : createStarterCarTrunkStock();

  s.exploredTiles = new Set(
    Array.isArray(saved.exploredTiles)
      ? saved.exploredTiles.filter((t): t is string => typeof t === 'string')
      : [],
  );
  s.exploredTilesDirty = true;
  s.inventoryItems =
    saved.inventoryItems !== undefined
      ? sanitizeInventorySlots(saved.inventoryItems, INVENTORY_MAX_ITEMS)
      : [{ itemId: 'cereal_bar', quantity: 1 }];
  s.fridgeStock =
    saved.fridgeStock !== undefined
      ? sanitizeInventorySlots(saved.fridgeStock, MAX_FRIDGE_ITEMS)
      : createStarterFridgeStock();
  s.activeMenu = null;
  s.activeShopKind = null;
  s.activeNotice = null;
  s.npcMemories = new Map(
    sanitizeNpcMemories(saved.npcMemories).map((m) => [m.personaId, m]),
  );
  s.relationshipsDirty = true;

  const rawCarTx = saved.carTileX ?? 6;
  const rawCarTy = saved.carTileY ?? 12;
  const carValid =
    Number.isInteger(rawCarTx) &&
    Number.isInteger(rawCarTy) &&
    isInsideFixedWorld(rawCarTx, rawCarTy) &&
    !isVehicleBlockedTile(s.world, rawCarTx, rawCarTy);
  const safeCar = carValid
    ? { tx: rawCarTx, ty: rawCarTy }
    : s.world.findNearestSafeRoadTile(rawCarTx, rawCarTy);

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
  } else if (!s.world.isTileEscapable(saved.tileX, saved.tileY, s.lockedDoors)) {
    const rescued = s.world.findNearestSafeOutdoorTile(saved.tileX, saved.tileY);
    playerTx = rescued.tx;
    playerTy = rescued.ty;
    rescuedPosition = true;
  }

  const building = s.world.getBuildingAt(playerTx, playerTy);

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
  const isNearValidSeat = (): boolean => {
    const cx = Math.round(playerX);
    const cy = Math.round(playerY);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (!isInsideFixedWorld(tx, ty)) continue;
        const furn = s.world.getFurnitureAt(tx, ty);
        if (
          furn &&
          (furn.kind === 'sofa' || furn.kind === 'chair') &&
          Math.hypot(furn.tx - playerX, furn.ty - playerY) < 1.05
        ) {
          return true;
        }
        const prop = s.world.getStreetPropAt(tx, ty);
        if (
          prop &&
          prop.kind === 'bench' &&
          Math.hypot(prop.tx - playerX, prop.ty - playerY) < 1.1
        ) {
          return true;
        }
      }
    }
    return false;
  };
  const rawPosture = saved.posture as string | undefined;
  const restoredPosture: PlayerPosture = inCar
    ? 'seated'
    : rawPosture === 'driving'
      ? 'standing'
      : rawPosture === 'seated'
        ? isNearValidSeat()
          ? 'seated'
          : 'standing'
        : rawPosture === 'lying' || rawPosture === 'standing'
          ? rawPosture
          : restoredConsciousness === 'hospital_recovery'
            ? 'lying'
            : 'standing';

  s.basePlayerAppearance = sanitizePlayerAppearance(saved.playerAppearance, saved.seed);
  s.player = {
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
    appearance: computeAgedAppearance(s.basePlayerAppearance, s.clock.ageYears),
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
  s.car = createDefaultCarState(
    carX,
    carY,
    carHeading,
    inCar,
    tileKindToVehicleSurface(s.world.getTile(safeCar.tx, safeCar.ty)),
  );
  s.car.tileX = safeCar.tx;
  s.car.tileY = safeCar.ty;
  s.car.hornTimer = 0;
  s.car.steerInputRamp = 0;
  s.car.seatbeltFastened = Boolean(saved.carSeatbeltFastened);
  s.car.damageZones = sanitizeCarDamageZones(saved.carDamageZones, s.carHealth);
  syncCarLightDamageFlags(s.car);
  const restoredBroken = sanitizeBrokenProps(saved.brokenProps);
  s.brokenProps = new Map(restoredBroken.map((b) => [b.id, b]));
  s.brokenPropIds = new Set(restoredBroken.map((b) => b.id));
  s.collisionEvents = [];
  s.nextCollisionEventId = 1;
  s.crashDazeTimer = 0;
  s.unbuckledWarnCooldown = 0;
  s.simElapsedSec = 0;
  s.unpaidFines =
    typeof saved.unpaidFines === 'number' && Number.isFinite(saved.unpaidFines)
      ? Math.max(0, Math.round(saved.unpaidFines))
      : 0;
  s.fineOverdueDays =
    s.unpaidFines > 0 &&
    typeof saved.fineOverdueDays === 'number' &&
    Number.isFinite(saved.fineOverdueDays)
      ? Math.max(0, Math.trunc(saved.fineOverdueDays))
      : 0;
  s.lastFineInterestDay =
    s.unpaidFines > 0 &&
    typeof saved.lastFineInterestDay === 'number' &&
    Number.isFinite(saved.lastFineInterestDay)
      ? Math.max(0, Math.trunc(saved.lastFineInterestDay))
      : 0;
  s.lastFineEnforcementMinute = -999;
  s.skills = sanitizeSkills(saved.skills);
  s.careerTrack = sanitizeCareerTrackId(saved.careerTrack);
  s.completedDeliveryIds = new Set(sanitizeCompletedDeliveryIds(saved.completedDeliveryIds));
  s.lastReadBookDay = {};
  if (saved.lastReadBookDay && typeof saved.lastReadBookDay === 'object') {
    for (const [k, v] of Object.entries(saved.lastReadBookDay)) {
      if ((k === 'city_guide' || k === 'novel_book') && typeof v === 'number' && Number.isFinite(v) && v >= 1) {
        s.lastReadBookDay[k] = Math.trunc(v);
      }
    }
  }
  s.dailyObjectivesDay = s.clock.day;
  s.dailyObjectives = sanitizeDailyObjectives(
    saved.dailyObjectives,
    saved.seed,
    s.clock.day,
  );
  s.availableDeliveries = generateDeliveryContracts(saved.seed, s.clock.day).filter(
    (c) => !s.completedDeliveryIds.has(c.id),
  );
  const restoredDelivery = sanitizeActiveDelivery(saved.activeDelivery);
  s.lastCargoJolt = null;
  s.nextCargoJoltSeq = 0;
  s.activeDelivery =
    restoredDelivery && !s.completedDeliveryIds.has(restoredDelivery.id)
      ? restoredDelivery
      : null;
  s.vehicleTierId = sanitizeVehicleTierId(saved.vehicleTierId);
  s.ownedVehicleTiers = sanitizeOwnedVehicleTiers(
    saved.ownedVehicleTiers,
    s.vehicleTierId,
  );
  s.homeUpgrades = sanitizeHomeUpgrades(saved.homeUpgrades);
  s.hasCarInsurance = Boolean(saved.hasCarInsurance);
  s.lastSpeedingFineMinute = -999;
  const autoHeadlights = isDuskOrNight(s);
  s.car.headlightsOn = inCar
    ? typeof saved.carHeadlightsOn === 'boolean'
      ? saved.carHeadlightsOn
      : autoHeadlights
    : false;
  s.headlightsManualOverride =
    inCar &&
    typeof saved.carHeadlightsOn === 'boolean' &&
    saved.carHeadlightsOn !== autoHeadlights;
  s.activeAppliances = new Set(
    Array.isArray(saved.activeAppliances)
      ? saved.activeAppliances
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
      : [],
  );
  s.worldFeedbackEvents = [];
  s.nextFeedbackId = 1;
  s.dialogueContext = null;
  s.lifeProgressStats = sanitizeLifeProgressStats(
    saved.lifeProgressStats,
    getCityContainingTile(s.player.tileX, s.player.tileY)?.id ?? null,
  );
  s.unlockedMilestoneDays = sanitizeUnlockedMilestones(saved.unlockedMilestones);
  s.vehicleInput = createNeutralVehicleInput();
  s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
  s.lastVisibilityFacingAngle = s.player.facingAngle;
  s.activeEvent = null;
  s.pendingFollowUps = sanitizePendingFollowUps(saved.pendingFollowUps);
  s.eventRollCounter =
    typeof saved.eventRollCounter === 'number' && Number.isFinite(saved.eventRollCounter)
      ? Math.max(0, Math.trunc(saved.eventRollCounter))
      : 0;
  s.nextEventCheckMinute =
    typeof saved.nextEventCheckMinute === 'number' && Number.isFinite(saved.nextEventCheckMinute)
      ? Math.max(0, saved.nextEventCheckMinute)
      : s.clock.elapsedMinutes + EVENT_CHECK_INTERVAL_MINUTES;
  s.summary = saved.summary ? { ...saved.summary } : null;
  s.logs = Array.isArray(saved.logs)
    ? saved.logs
        .filter((l) => typeof l?.message === 'string' && !l.message.startsWith('[DEV]'))
        .slice(-MAX_LOG_ENTRIES)
        .map((l) => ({ ...l }))
    : [];
  s.nextLogId =
    s.logs.reduce((max, item) => Math.max(max, Number.isFinite(item.id) ? item.id : 0), 0) + 1;

  if (rescuedPosition) {
    pushLog(s, 'Posição ajustada para um ponto seguro.');
  }

  if (s.player.consciousness === 'hospital_recovery') {
    const clinic = s.world.getFixedWorldData().buildings.find((b) => b.kind === 'clinic');
    if (clinic) {
      const bed = s.world.getFixedWorldData().furniture.find(
        (f) => f.buildingId === clinic.id && f.kind === 'medical_bed',
      );
      const bedTx = bed ? bed.tx : clinic.minTx;
      const bedTy = bed ? bed.ty : clinic.minTy;
      const bedsideTx = Math.min(clinic.maxTx, bedTx + 1);
      const doctorTx = bedsideTx;
      const doctorTy = Math.min(clinic.maxTy, bedTy + 1);
      s.hospitalBedsideTile = { tx: bedsideTx, ty: bedTy };
      s.hospitalDoctor = {
        id: HOSPITAL_DOCTOR_NPC_ID,
        name: pickDoctorName(saved.seed, s.clock.day),
        x: doctorTx,
        y: doctorTy,
        facingAngle: Math.atan2(bedTy - doctorTy, bedTx - doctorTx),
        appearance: { ...DOCTOR_APPEARANCE },
      };
    }
  }

  recomputeVisibility(s);
  s.npcManager.syncNearbyResidents(
    s.world,
    s.player.tileX,
    s.player.tileY,
    s.clock.hour + s.clock.minute / 60,
    { day: s.clock.day, weather: s.weather, rehydrateForTimeJump: true },
  );
  s.trafficManager.seedInitialTraffic(
    s.world,
    s.npcManager.getPopulationCensus(s.world).residents,
    s.player.x,
    s.player.y,
    s.car.x,
    s.car.y,
    s.clock.hour + s.clock.minute / 60,
    s.weather,
  );
}

export function serializeEngineState(s: EngineMutableState): SavedLifeState {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    seed: s.world.seed,
    status: s.status,
    speed: s.speed,
    elapsedMinutes: s.clock.elapsedMinutes,
    tileX: s.player.tileX,
    tileY: s.player.tileY,
    playerX: s.player.x,
    playerY: s.player.y,
    playerFacingAngle: s.player.facingAngle,
    facingX: s.player.facingX,
    facingY: s.player.facingY,
    playerAppearance: { ...s.basePlayerAppearance },
    equippedWeaponId: s.player.equippedWeaponId,
    injuries: s.player.injuries.map((inj) => ({ ...inj })),
    wetness: s.player.wetness,
    hasCold: s.player.hasCold,
    coldMinutesRemaining: s.coldMinutesRemaining,
    lastLivingCostDay: s.lastLivingCostDay,
    morningBuffMinutesRemaining: s.morningBuffMinutesRemaining,
    morningBuffChecklist: { ...s.morningBuffChecklist },
    needs: { ...s.player.needs },
    stepsTaken: s.player.stepsTaken,
    eventRollCounter: s.eventRollCounter,
    nextEventCheckMinute: s.nextEventCheckMinute,
    ...(s.pendingFollowUps.length > 0
      ? { pendingFollowUps: s.pendingFollowUps.map((f) => ({ ...f })) }
      : {}),
    exploredTiles: Array.from(s.exploredTiles),
    openDoors: Array.from(s.openDoors),
    lockedDoors: Array.from(s.lockedDoors),
    openWindows: Array.from(s.openWindows),
    closedCurtains: Array.from(s.closedCurtains),
    litRooms: Array.from(s.litRooms),
    carFuel: s.carFuel,
    carHealth: s.carHealth,
    carDamageZones: { ...s.car.damageZones },
    carSeatbeltFastened: s.car.seatbeltFastened,
    brokenProps: Array.from(s.brokenProps.values()).map((b) => ({ ...b })),
    unpaidFines: s.unpaidFines,
    fineOverdueDays: s.fineOverdueDays,
    lastFineInterestDay: s.lastFineInterestDay,
    consciousness:
      s.player.consciousness === 'hospital_recovery' ? 'hospital_recovery' : 'awake',
    posture: s.player.posture,
    lastReadBookDay: { ...s.lastReadBookDay },
    skills: cloneSkills(s.skills),
    careerTrack: s.careerTrack,
    dailyObjectives: s.dailyObjectives.map((d) => ({ ...d })),
    activeDelivery: s.activeDelivery ? { ...s.activeDelivery } : null,
    completedDeliveryIds: Array.from(s.completedDeliveryIds),
    vehicleTierId: s.vehicleTierId,
    ownedVehicleTiers: [...s.ownedVehicleTiers],
    homeUpgrades: [...s.homeUpgrades],
    hasCarInsurance: s.hasCarInsurance,
    devInfiniteFuel: s.devInfiniteFuel,
    lastAtmBonusDay: s.lastAtmBonusDay,
    searchedContainers: Array.from(s.searchedContainers),
    carTrunkStock: s.carTrunkStock.map((s) => ({ ...s })),
    inventoryItems: s.inventoryItems.map((s) => ({ ...s })),
    fridgeStock: s.fridgeStock.map((s) => ({ ...s })),
    carTileX: s.car.tileX,
    carTileY: s.car.tileY,
    carX: s.car.x,
    carY: s.car.y,
    carHeading: s.car.heading,
    inCar: s.car.inCar,
    carHeadlightsOn: s.car.headlightsOn,
    activeAppliances: Array.from(s.activeAppliances),
    npcMemories: getSortedRelationships(s).map((r) => ({
      ...r,
      knownTopics: [...r.knownTopics],
      memories: r.memories.map((m) => ({ ...m })),
    })),
    lifeProgressStats: {
      shiftsCompleted: s.lifeProgressStats.shiftsCompleted,
      visitedCityIds: [...s.lifeProgressStats.visitedCityIds],
      carTilesDriven: s.lifeProgressStats.carTilesDriven,
      visitedBuildingIds: [...s.lifeProgressStats.visitedBuildingIds],
      eventsResolved: s.lifeProgressStats.eventsResolved,
      ...((s.lifeProgressStats.deliveriesHighIntegrity ?? 0) > 0
        ? { deliveriesHighIntegrity: s.lifeProgressStats.deliveriesHighIntegrity }
        : {}),
      ...((s.lifeProgressStats.followUpsResolved ?? 0) > 0
        ? { followUpsResolved: s.lifeProgressStats.followUpsResolved }
        : {}),
      ...((s.lifeProgressStats.deliveriesCompleted ?? 0) > 0
        ? { deliveriesCompleted: s.lifeProgressStats.deliveriesCompleted }
        : {}),
    },
    unlockedMilestones: { ...s.unlockedMilestoneDays },
    weather: { ...s.weather },
    summary: s.summary ? { ...s.summary } : null,
    logs: s.logs.map((l) => ({ ...l })),
  };
}

export function getSortedRelationships(s: EngineMutableState): NpcRelationshipMemory[] {
  if (s.relationshipsDirty) {
    s.cachedSortedRelationships = Array.from(s.npcMemories.values())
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
    s.relationshipsDirty = false;
    s.relationshipsRevision += 1;
  }
  return s.cachedSortedRelationships;
}

export function getExploredTilesArray(s: EngineMutableState): string[] {
  if (s.exploredTilesDirty) {
    s.cachedExploredTiles = Array.from(s.exploredTiles);
    s.exploredTilesDirty = false;
  }
  return s.cachedExploredTiles;
}
