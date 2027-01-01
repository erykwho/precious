import {
  GAME_MINUTES_PER_REAL_SECOND,
  GameSpeed,
  MAX_AGE_YEARS,
  advanceClock,
  formatClockTime,
  isValidGameSpeed,
} from '../clock/clock.js';
import { computeAgeMovementFactor, computeAgedAppearance } from '../entities/appearance.js';
import {
  ActionKind,
  ActiveAction,
  DeathCause,
  GameSnapshot,
  Needs,
  TrafficSliceObserver,
  VehicleControlInput,
} from '../entities/types.js';
import {
  EVENT_CHECK_INTERVAL_MINUTES,
  EVENT_COOLDOWN_MINUTES,
  FINE_CREDIT_BLOCK_THRESHOLD,
  FINE_ENFORCEMENT_THRESHOLD,
  MAX_PENDING_FOLLOW_UPS,
  createEverydayEvent,
  createFineEnforcementEvent,
  createFollowUpEvent,
  createHostileStrangerEvent,
  deterministicEventRoll,
  findNpcSpawnTile,
  isFollowUpEventId,
  pickDrivingEventId,
  pickOnFootEventId,
  resolveRandomEventChoice,
} from '../events/randomEvents.js';
import {
  CollapseCause,
  DOCTOR_APPEARANCE,
  FAINT_HEALTH_THRESHOLD,
  HOSPITAL_DOCTOR_NPC_ID,
  HOSPITAL_FEE,
  HOSPITAL_RESCUE_NPC_RADIUS,
  buildDiagnosisFollowUp,
  createHospitalDoctorDialogue,
  pickDoctorName,
} from '../health/hospital.js';
import {
  computeBleedingDrainPerMinute,
  computeLimpFactor,
  stepInjuries,
} from '../health/injuries.js';
import {
  FOOD_CATALOG,
  FoodItemId,
  INVENTORY_MAX_ITEMS,
  ShopKind,
  countInventoryItems,
} from '../inventory/items.js';
import {
  DialogueTopic,
  advanceDialogueSession,
  createDialogueSession,
} from '../npcs/dialogue.js';
import {
  applyAbsenceDecay,
  applyAffinityDelta,
  computeGiftReaction,
  computeNpcDailyMood,
  computeScaledDialogueDelta,
  computeToneAffinityDelta,
  createInitialRelationship,
  pushDiscoveredTrait,
  pushNpcMemory,
  toDialogueRelationshipSummary,
} from '../npcs/relationships.js';
import {
  findPath,
  findPathToAdjacent,
  hasClearWalkableLine,
  smoothPath,
} from '../pathfinding/astar.js';
import { findCarPath } from '../pathfinding/carNav.js';
import { cloneCarDamageZones, getCarQualityTier } from '../physics/carCondition.js';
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
  getGaitEnergyMultiplier,
  stepPersonLocomotion,
  wrapAngle,
} from '../physics/locomotion.js';
import { createNeutralVehicleInput, sanitizeVehicleInput } from '../physics/vehiclePhysics.js';
import {
  CareerTrackId,
  cloneSkills,
  getCareerRank,
  getCareerTrackShiftMultiplier,
  getFitnessEnergyDrainMultiplier,
  getSocialNegotiationBonus,
  getSocialStartingAffinityBonus,
} from '../progression/skills.js';
import {
  generateDailyObjectives,
  generateDeliveryContracts,
} from '../progression/contracts.js';
import {
  HomeUpgradeId,
  WEEKLY_CAR_INSURANCE_COST,
  VehicleTierId,
} from '../progression/upgrades.js';
import { hashSeed } from '../rng/prng.js';
import { SavedLifeState } from '../storage/types.js';
import { vectorToFacingDirection } from '../vision/visibility.js';
import { evaluateWeeklyLivingCost, stepWeatherExposure } from '../weather/exposureAndCosts.js';
import { WeatherKind, stepWeather } from '../weather/weatherSystem.js';
import { WorldMap } from '../world/chunkGenerator.js';
import { getCityAtTile, getCityContainingTile, isInsideFixedWorld } from '../world/fixedWorld.js';
import {
  Chunk,
  FurnitureProp,
  Poi,
  getEdgeKeyBetween,
  isEdgeBlockingMovement,
  parseEdgeKey,
} from '../world/types.js';
import {
  DEV_TELEPORT_LABELS,
  DEV_TELEPORT_TARGETS,
  DevNeedKey,
  DevTeleportTarget,
  devAddMoney as devAddMoneyImpl,
  devAdvanceHour as devAdvanceHourImpl,
  devSetCarHealth as devSetCarHealthImpl,
  devSetInfiniteFuel as devSetInfiniteFuelImpl,
  devSetNeed as devSetNeedImpl,
  devSetTimeOfDay as devSetTimeOfDayImpl,
  devSetVehicleTier as devSetVehicleTierImpl,
  devSetWeather as devSetWeatherImpl,
  devTeleport as devTeleportImpl,
} from './devTools.js';
import {
  acceptDeliveryContract as acceptDeliveryContractImpl,
  advanceDailyObjective,
  buyHomeUpgrade as buyHomeUpgradeImpl,
  buyVehicleTier as buyVehicleTierImpl,
  cancelDeliveryContract as cancelDeliveryContractImpl,
  checkDeliveryCompletion,
  evaluateMilestones as evaluateMilestonesImpl,
  gainSkillXp,
  payTrafficFines as payTrafficFinesImpl,
  setCareerTrack as setCareerTrackImpl,
  toggleCarInsurance as toggleCarInsuranceImpl,
} from './economyAndProgression.js';
import {
  createInitialEngineState,
  getExploredTilesArray,
  getSortedRelationships,
  hydrateEngineStateFromSave,
  serializeEngineState,
} from './engineDeserializer.js';
import {
  ActivityTransitionResult,
  CRITICAL_NEED_THRESHOLD,
  CreateEngineOptions,
  EngineMutableState,
  MARKET_MEAL_COST,
  MAX_COMBINED_WORK_SPEED,
  MAX_PHYSICS_SLICE_DT,
  MAX_STEP_DT_SECONDS,
  MORNING_BUFF_ENERGY_DRAIN_MULTIPLIER,
  WALK_TILES_PER_REAL_SECOND,
  WORK_SHIFT_PAY,
  WORK_TIME_MULTIPLIER,
  clampNeed,
  computeFineStatusTier,
  emitWorldFeedback,
  markMorningChecklistStep,
  pushLog,
  recomputeVisibility,
  removeItemFromSlots,
} from './engineState.js';
import {
  computeNearbyInteractions,
  executeWorldInteraction as executeWorldInteractionImpl,
} from './interactionDispatcher.js';
import {
  addPlayerInjury,
  attackNearestNpc as attackNearestNpcImpl,
  buyFoodItem as buyFoodItemImpl,
  buyShopItem as buyShopItemImpl,
  consumeInventoryItem as consumeInventoryItemImpl,
  equipWeapon as equipWeaponImpl,
  storeInCarTrunk as storeInCarTrunkImpl,
  takeFromCarTrunk as takeFromCarTrunkImpl,
  takeFromFridge as takeFromFridgeImpl,
} from './inventoryAndCombat.js';
import {
  advanceVehicleMovement as advanceVehicleMovementImpl,
  boardCarNow,
  enterCar as enterCarImpl,
  exitCar as exitCarImpl,
  getBlockedRoadTileKeys,
  honkCarHorn as honkCarHornImpl,
  syncCarHeadlightsAuto,
  toggleCarHeadlights as toggleCarHeadlightsImpl,
  toggleCarSeatbelt as toggleCarSeatbeltImpl,
} from './vehicleSimulation.js';
import { MAX_CAR_FUEL, getShopKindForBuilding } from './worldInteractions.js';

export {
  CRITICAL_NEED_THRESHOLD,
  DEV_TELEPORT_LABELS,
  DEV_TELEPORT_TARGETS,
  MARKET_MEAL_COST,
  MAX_COMBINED_WORK_SPEED,
  MAX_PHYSICS_SLICE_DT,
  MAX_STEP_DT_SECONDS,
  WALK_TILES_PER_REAL_SECOND,
  WORK_SHIFT_PAY,
  WORK_TIME_MULTIPLIER,
  clampNeed,
};
export type { ActivityTransitionResult, CreateEngineOptions, DevNeedKey, DevTeleportTarget };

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

export class GameEngine {
  public readonly world: WorldMap;
  private readonly s: EngineMutableState;
  private fastForwardStepIndex: number | null = null;

  constructor(options: CreateEngineOptions) {
    this.s = createInitialEngineState(options);
    this.world = this.s.world;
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
    hydrateEngineStateFromSave(engine.s, saved);
    return engine;
  }

  public serialize(): SavedLifeState {
    return serializeEngineState(this.s);
  }

  private evaluateMilestones(recordNew: boolean) {
    return evaluateMilestonesImpl(this.s, recordNew, getSortedRelationships(this.s));
  }

  public enterCar(): boolean {
    return enterCarImpl(this.s);
  }

  public exitCar(): boolean {
    return exitCarImpl(this.s);
  }

  public toggleCar(): boolean {
    return this.s.car.inCar ? exitCarImpl(this.s) : enterCarImpl(this.s);
  }

  public toggleCarSeatbelt(): boolean {
    return toggleCarSeatbeltImpl(this.s);
  }

  public setCareerTrack(trackId: CareerTrackId): boolean {
    return setCareerTrackImpl(this.s, trackId);
  }

  public payTrafficFines(): boolean {
    return payTrafficFinesImpl(this.s);
  }

  public acceptDeliveryContract(contractId: string): boolean {
    return acceptDeliveryContractImpl(this.s, contractId);
  }

  public cancelDeliveryContract(): boolean {
    return cancelDeliveryContractImpl(this.s);
  }

  public buyVehicleTier(tierId: VehicleTierId): boolean {
    return buyVehicleTierImpl(this.s, tierId);
  }

  public buyHomeUpgrade(upgradeId: HomeUpgradeId): boolean {
    return buyHomeUpgradeImpl(this.s, upgradeId);
  }

  public toggleCarInsurance(): boolean {
    return toggleCarInsuranceImpl(this.s);
  }

  public toggleCarHeadlights(): void {
    toggleCarHeadlightsImpl(this.s);
  }

  public honkCarHorn(): void {
    honkCarHornImpl(this.s);
  }

  public buyFoodItem(itemId: FoodItemId): boolean {
    return buyFoodItemImpl(this.s, itemId);
  }

  public buyShopItem(shopKind: ShopKind, itemId: FoodItemId): boolean {
    return buyShopItemImpl(this.s, shopKind, itemId);
  }

  public takeFromFridge(itemId: FoodItemId): boolean {
    return takeFromFridgeImpl(this.s, itemId);
  }

  public storeInCarTrunk(itemId: FoodItemId): boolean {
    return storeInCarTrunkImpl(this.s, itemId);
  }

  public takeFromCarTrunk(itemId: FoodItemId): boolean {
    return takeFromCarTrunkImpl(this.s, itemId);
  }

  public consumeInventoryItem(itemId: FoodItemId): boolean {
    return consumeInventoryItemImpl(this.s, itemId);
  }

  public equipWeapon(itemId: FoodItemId | null): boolean {
    return equipWeaponImpl(this.s, itemId);
  }

  public attackNearestNpc(targetNpcId?: string): boolean {
    return attackNearestNpcImpl(this.s, targetNpcId);
  }

  private advanceVehicleMovement(effectiveDt: number, realDt = effectiveDt): void {
    advanceVehicleMovementImpl(this.s, effectiveDt, realDt, (allow) =>
      this.checkPermadeath(allow),
    );
  }

  public executeWorldInteraction(interactionId: string): boolean {
    return executeWorldInteractionImpl(this.s, interactionId, {
      startFurnitureAction: (f) => this.startFurnitureAction(f),
      startPoiAction: (p) => this.startPoiAction(p),
    });
  }

  public devAddMoney(amount: number): boolean {
    return devAddMoneyImpl(this.s, amount, () => getSortedRelationships(this.s));
  }

  public devSetNeed(need: DevNeedKey, value: number): boolean {
    return devSetNeedImpl(this.s, need, value, (allow) => this.checkPermadeath(allow));
  }

  public devSetInfiniteFuel(enabled: boolean): boolean {
    return devSetInfiniteFuelImpl(this.s, enabled);
  }

  public devSetCarHealth(value: number): boolean {
    return devSetCarHealthImpl(this.s, value);
  }

  public devSetVehicleTier(tierId: VehicleTierId): boolean {
    return devSetVehicleTierImpl(this.s, tierId);
  }

  public devSetTimeOfDay(hour: number, minute = 0): boolean {
    return devSetTimeOfDayImpl(this.s, hour, minute);
  }

  public devAdvanceHour(hours = 1): boolean {
    return devAdvanceHourImpl(this.s, hours, (allow) => this.checkPermadeath(allow));
  }

  public devSetWeather(kind: WeatherKind, intensity?: number): boolean {
    return devSetWeatherImpl(this.s, kind, intensity);
  }

  public devTeleport(target: DevTeleportTarget): boolean {
    return devTeleportImpl(this.s, target, () => this.closeDialogue());
  }

  public isAlive(): boolean {
    return this.s.status === 'alive';
  }

  public isInCar(): boolean {
    return this.s.car.inCar;
  }


  public getSnapshot(): GameSnapshot {
    return {
      seed: this.s.world.seed,
      status: this.s.status,
      speed: this.s.speed,
      workTimeAccelerated: this.getWorkTimeMultiplier() > 1,
      clock: { ...this.s.clock },
      player: {
        ...this.s.player,
        path: this.s.player.path.map((p) => ({ ...p })),
        activeAction: this.s.player.activeAction ? { ...this.s.player.activeAction } : null,
        needs: { ...this.s.player.needs },
      },
      car: {
        ...this.s.car,
        damageZones: cloneCarDamageZones(this.s.car.damageZones),
        tireHealth: this.s.car.tireHealth ? [...this.s.car.tireHealth] : undefined,
        wheels: this.s.car.wheels
          ? [
              { ...this.s.car.wheels[0] },
              { ...this.s.car.wheels[1] },
              { ...this.s.car.wheels[2] },
              { ...this.s.car.wheels[3] },
            ]
          : undefined,
        headlightDamaged: this.s.car.headlightDamaged
          ? [this.s.car.headlightDamaged[0], this.s.car.headlightDamaged[1]]
          : undefined,
        taillightDamaged: this.s.car.taillightDamaged
          ? [this.s.car.taillightDamaged[0], this.s.car.taillightDamaged[1]]
          : undefined,
      },
      inventory: {
        money: Math.round(this.s.player.needs.money),
        items: this.s.inventoryItems.map((s) => ({ ...s })),
        totalItems: countInventoryItems(this.s.inventoryItems),
        maxItems: INVENTORY_MAX_ITEMS,
      },
      fridgeStock: this.s.fridgeStock.map((s) => ({ ...s })),
      activeMenu: this.s.activeMenu ? { ...this.s.activeMenu } : null,
      visibility: {
        visibleTiles: Array.from(this.s.visibleTiles),
        exploredTiles: getExploredTilesArray(this.s),
        currentBuildingId: this.s.player.currentBuildingId,
      },
      minimap: {
        playerX: this.s.player.x,
        playerY: this.s.player.y,
        facingX: this.s.player.facingX,
        facingY: this.s.player.facingY,
        markers: this.s.staticMinimapMarkers.map((m) => ({ ...m })),
      },
      npcs: this.s.npcManager.getSnapshots(),
      trafficVehicles: this.s.trafficManager.getSnapshots(),
      cityPopulations: this.s.npcManager.getCityPopulations(
        this.s.world,
        this.s.trafficManager.getActiveCountByCity(),
      ),
      activeDialogue: this.s.activeDialogue
        ? {
            ...this.s.activeDialogue,
            options: this.s.activeDialogue.options.map((o) => ({ ...o })),
          }
        : null,
      activeEvent: this.s.activeEvent
        ? {
            ...this.s.activeEvent,
            npc: this.s.activeEvent.npc ? { ...this.s.activeEvent.npc } : null,
            choices: this.s.activeEvent.choices.map((c) => ({ ...c })),
          }
        : null,
      summary: this.s.summary ? { ...this.s.summary } : null,
      logs: this.s.logs.map((l) => ({ ...l })),
      openDoors:
        this.s.npcAutoCloseDoors.size === 0
          ? Array.from(this.s.openDoors)
          : Array.from(new Set([...this.s.openDoors, ...this.s.npcAutoCloseDoors.keys()])),
      lockedDoors: Array.from(this.s.lockedDoors),
      openWindows: Array.from(this.s.openWindows),
      closedCurtains: Array.from(this.s.closedCurtains),
      litRooms: Array.from(this.s.litRooms),
      npcLitRooms: this.s.npcManager.getAmbientLitRooms(
        this.s.world,
        this.s.clock.hour + this.s.clock.minute / 60,
        this.s.weather,
      ),
      carFuel: this.s.devInfiniteFuel ? MAX_CAR_FUEL : Math.round(this.s.carFuel),
      carHealth: Math.round(this.s.carHealth),
      carQuality: getCarQualityTier(this.s.carHealth),
      devInfiniteFuel: this.s.devInfiniteFuel,
      searchedContainers: Array.from(this.s.searchedContainers),
      carTrunkStock: this.s.carTrunkStock.map((s) => ({ ...s })),
      currentCityId: getCityAtTile(this.s.player.tileX, this.s.player.tileY).id,
      currentContainingCityId: getCityContainingTile(this.s.player.tileX, this.s.player.tileY)?.id ?? null,
      nearbyInteractions: computeNearbyInteractions(this.s),
      activeShopKind: this.s.activeShopKind,
      activeNotice: this.s.activeNotice
        ? { title: this.s.activeNotice.title, lines: [...this.s.activeNotice.lines] }
        : null,
      weather: { ...this.s.weather },
      activeAppliances: Array.from(this.s.activeAppliances),
      npcActiveAppliances: this.s.npcManager.getAmbientActiveAppliances(this.s.world),
      worldFeedbackEvents: this.s.worldFeedbackEvents.map((e) => ({ ...e })),
      relationships: getSortedRelationships(this.s).slice(),
      hospitalDoctor: this.s.hospitalDoctor
        ? { ...this.s.hospitalDoctor, appearance: { ...this.s.hospitalDoctor.appearance } }
        : null,
      milestones: this.evaluateMilestones(false),
      brokenProps: Array.from(this.s.brokenProps.values()).map((b) => ({ ...b })),
      collisionEvents: this.s.collisionEvents.map((e) => ({ ...e })),
      crashDazeTimer: Math.max(0, Math.round(this.s.crashDazeTimer * 100) / 100),
      unpaidFines: this.s.unpaidFines,
      fineOverdueDays: this.s.fineOverdueDays,
      fineStatusTier: computeFineStatusTier(this.s),
      skills: cloneSkills(this.s.skills),
      careerTrack: this.s.careerTrack,
      careerRank: getCareerRank(this.s.skills.work.level),
      careerSalary: Math.round(
        getCareerRank(this.s.skills.work.level).salary *
          getCareerTrackShiftMultiplier(this.s.careerTrack, this.s.skills.work.level),
      ),
      dailyObjectives: this.s.dailyObjectives.map((d) => ({ ...d })),
      availableDeliveries: this.s.availableDeliveries.map((c) => ({ ...c })),
      activeDelivery: this.s.activeDelivery ? { ...this.s.activeDelivery } : null,
      completedDeliveryIds: Array.from(this.s.completedDeliveryIds),
      lastReadBookDay: { ...this.s.lastReadBookDay },
      vehicleTierId: this.s.vehicleTierId,
      ownedVehicleTiers: [...this.s.ownedVehicleTiers],
      homeUpgrades: [...this.s.homeUpgrades],
      hasCarInsurance: this.s.hasCarInsurance,
      morningBuffMinutesRemaining: Math.round(this.s.morningBuffMinutesRemaining * 10) / 10,
      morningBuffChecklist: { ...this.s.morningBuffChecklist },
      ...(this.s.lastCargoJolt ? { lastCargoJolt: { ...this.s.lastCargoJolt } } : {}),
    };
  }

  public getVisibleChunks(radiusChunks = 1, centerTx?: number, centerTy?: number): Chunk[] {
    const cx =
      typeof centerTx === 'number' && Number.isFinite(centerTx)
        ? Math.round(centerTx)
        : this.s.player.tileX;
    const cy =
      typeof centerTy === 'number' && Number.isFinite(centerTy)
        ? Math.round(centerTy)
        : this.s.player.tileY;
    return this.s.world.getChunksInRadius(cx, cy, radiusChunks);
  }

  public setSpeed(speed: GameSpeed): void {
    if (isValidGameSpeed(speed)) {
      this.s.speed = speed;
    }
  }

  public setFacing(dx: number, dy: number): void {
    const len = Math.hypot(dx, dy);
    if (!Number.isFinite(len) || len < 0.001) {
      return;
    }
    this.s.player.facingX = dx / len;
    this.s.player.facingY = dy / len;
    const angle = Math.atan2(this.s.player.facingY, this.s.player.facingX);
    this.s.player.facingAngle = angle;
    this.s.player.lookAngle = angle;
    this.s.player.facingDir = vectorToFacingDirection(this.s.player.facingX, this.s.player.facingY);
    this.s.lastVisibilityFacingAngle = angle;
    recomputeVisibility(this.s);
  }

  /**
   * Direct manual vehicle control input (throttle, brake/reverse, steer, handbrake).
   * Switches the car to 'manual' control mode while any control is active.
   */
  public setVehicleControls(input: Partial<VehicleControlInput>): void {
    if (this.s.status === 'dead' || this.s.activeEvent !== null || this.s.activeDialogue !== null) {
      this.s.vehicleInput = createNeutralVehicleInput();
      return;
    }
    this.s.vehicleInput = sanitizeVehicleInput({ ...this.s.vehicleInput, ...input });

    if (
      this.s.car.inCar &&
      (this.s.vehicleInput.throttle > 0.01 ||
        this.s.vehicleInput.brake > 0.01 ||
        Math.abs(this.s.vehicleInput.steer) > 0.01 ||
        this.s.vehicleInput.handbrake)
    ) {
      this.s.car.controlMode = 'manual';
      this.s.player.path = [];
      this.s.player.activeAction = null;
      this.s.activeMenu = null;
      this.s.activeShopKind = null;
      this.s.activeNotice = null;
      this.ensureSafePlayerPosition();
    }
  }

  /**
   * Direct continuous movement vector for the player on foot (e.g. analog pad or WASD).
   */
  public setPlayerMoveVector(dx: number, dy: number, sprint = false): void {
    if (this.s.status === 'dead' || this.s.activeEvent !== null || this.s.activeDialogue !== null) {
      this.s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
      return;
    }
    const safeDx = Number.isFinite(dx) ? dx : 0;
    const safeDy = Number.isFinite(dy) ? dy : 0;
    const len = Math.hypot(safeDx, safeDy);

    if (len < 0.05) {
      this.s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
      return;
    }

    const scale = len > 1 ? 1 / len : 1;
    this.s.playerMoveInput = {
      dx: safeDx * scale,
      dy: safeDy * scale,
      sprint: Boolean(sprint),
    };

    if (!this.s.car.inCar) {
      this.ensureSafePlayerPosition();
      this.s.player.posture = 'standing';
      this.s.player.path = [];
      this.s.playerDesiredFacingAngle = null;
      this.s.playerLookTargetAngle = null;
      this.s.player.insidePoiId = null;
      this.s.player.activeAction = null;
      this.s.player.pendingPoiId = null;
      this.s.player.pendingFurnitureId = null;
      this.s.player.pendingNpcId = null;
      this.s.player.pendingBoardCar = false;
      this.s.activeMenu = null;
      this.s.activeShopKind = null;
      this.s.activeNotice = null;
    }
  }

  private ensureSafePlayerPosition(): boolean {
    if (this.s.car.inCar) {
      const carInvalid =
        !isInsideFixedWorld(this.s.car.tileX, this.s.car.tileY) ||
        isVehicleBlockedTile(this.s.world, this.s.car.tileX, this.s.car.tileY);
      if (carInvalid) {
        const rescuedCar = this.s.world.findNearestSafeRoadTile(this.s.car.tileX, this.s.car.tileY);
        this.s.car.x = rescuedCar.tx;
        this.s.car.y = rescuedCar.ty;
        this.s.car.tileX = rescuedCar.tx;
        this.s.car.tileY = rescuedCar.ty;
        this.s.car.speed = 0;
        this.s.car.vx = 0;
        this.s.car.vy = 0;
        this.s.car.lateralVelocity = 0;
        this.s.car.angularVelocity = 0;
        this.s.player.x = rescuedCar.tx;
        this.s.player.y = rescuedCar.ty;
        this.s.player.tileX = rescuedCar.tx;
        this.s.player.tileY = rescuedCar.ty;
        this.s.player.vx = 0;
        this.s.player.vy = 0;
        this.s.player.speed = 0;
        this.s.player.currentBuildingId = null;
        this.s.player.path = [];
        recomputeVisibility(this.s);
        pushLog(this.s, 'Posição ajustada para um ponto seguro.');
        return true;
      }
      return false;
    }

    if (!this.s.world.isTileEscapable(this.s.player.tileX, this.s.player.tileY, this.s.lockedDoors)) {
      const rescued = this.s.world.findNearestSafeOutdoorTile(this.s.player.tileX, this.s.player.tileY);
      this.s.player.x = rescued.tx;
      this.s.player.y = rescued.ty;
      this.s.player.tileX = rescued.tx;
      this.s.player.tileY = rescued.ty;
      this.s.player.vx = 0;
      this.s.player.vy = 0;
      this.s.player.speed = 0;
      this.s.player.angularVelocity = 0;
      this.s.player.gait = 'idle';
      this.s.player.currentBuildingId = this.s.world.getBuildingAt(rescued.tx, rescued.ty)?.id ?? null;
      this.s.player.path = [];
      recomputeVisibility(this.s);
      pushLog(this.s, 'Posição ajustada para um ponto seguro.');
      return true;
    }

    return false;
  }

  public setTargetTile(tx: number, ty: number): boolean {
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
      return false;
    }
    if (this.s.status === 'dead' || this.s.activeEvent !== null || this.s.activeDialogue !== null) {
      return false;
    }

    this.ensureSafePlayerPosition();

    const tileX = Math.round(tx);
    const tileY = Math.round(ty);

    this.s.activeMenu = null;
    this.s.activeShopKind = null;
    this.s.activeNotice = null;
    this.s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.s.player.pendingNpcId = null;
    this.s.player.pendingBoardCar = false;

    // When driving, use collision-avoiding road navigation (stays on wide roads & avoids NPCs)
    if (this.s.car.inCar) {
      this.s.car.controlMode = 'autopilot';
      this.s.vehicleInput = createNeutralVehicleInput();
      if (!this.s.devInfiniteFuel && this.s.carFuel <= 0) {
        pushLog(this.s, 'Sem combustível! Use o galão de emergência ou saia do carro.');
        return false;
      }
      if (this.s.carHealth <= 0) {
        pushLog(this.s, 'O carro está quebrado! Faça um reparo de emergência ou saia do veículo.');
        return false;
      }
      const carPath = findCarPath(
        (x, y) => this.s.world.getTile(x, y),
        getBlockedRoadTileKeys(this.s),
        { tx: this.s.car.tileX, ty: this.s.car.tileY },
        { tx: tileX, ty: tileY },
      );
      if (carPath.length === 0) {
        return false;
      }
      this.s.player.activeAction = null;
      this.s.player.pendingPoiId = null;
      this.s.player.pendingFurnitureId = null;
      this.s.player.path = carPath;
      return true;
    }

    // Turn smoothly toward tapped point (head leads torso)
    if (Math.hypot(tx - this.s.player.x, ty - this.s.player.y) > 0.01) {
      const targetAngle = Math.atan2(ty - this.s.player.y, tx - this.s.player.x);
      this.s.playerDesiredFacingAngle = targetAngle;
      this.s.playerLookTargetAngle = targetAngle;
    }

    // Tapping directly on the parked car boards it
    if (tileX === this.s.car.tileX && tileY === this.s.car.tileY) {
      return enterCarImpl(this.s);
    }

    const npc = this.s.npcManager.getVisibleNpcAtTile(tileX, tileY);
    if (npc && (npc.buildingId ?? null) === (this.s.player.currentBuildingId ?? null)) {
      return this.interactWithNpc(npc.id);
    }

    const poi = this.s.world.getPoiAt(tileX, tileY);
    if (poi) {
      return this.triggerPoiAction(poi.id);
    }

    const building = this.s.world.getBuildingAt(tileX, tileY);
    if (building && building.kind === 'neighbor_house') {
      const doorEdge = this.s.world.getEdgeBetween(
        building.doorTile.tx,
        building.doorTile.ty,
        building.doorTile.tx,
        building.doorTile.ty - 1,
      );
      if (doorEdge === 'door_locked') {
        if (
          this.s.player.tileX === building.doorTile.tx &&
          this.s.player.tileY === building.doorTile.ty
        ) {
          pushLog(this.s, 'A porta desta casa está trancada.');
          return false;
        }
        const toDoor = findPath(
          (fx, fy, nx, ny) => this.s.world.canStepBetween(fx, fy, nx, ny),
          { tx: this.s.player.tileX, ty: this.s.player.tileY },
          building.doorTile,
        );
        if (toDoor.length > 0) {
          this.s.player.insidePoiId = null;
          this.s.player.activeAction = null;
          this.s.player.pendingPoiId = null;
          this.s.player.pendingFurnitureId = null;
          this.s.player.path = toDoor;
          pushLog(this.s, 'A porta desta casa está trancada.');
          return true;
        }
        pushLog(this.s, 'A porta desta casa está trancada.');
        return false;
      }
    }

    const furniture = this.s.world.getFurnitureAt(tileX, tileY);
    if (furniture && furniture.interactive) {
      return this.triggerFurnitureAction(furniture.id);
    }

    if (!this.s.world.isWalkable(tileX, tileY)) {
      return false;
    }

    if (Math.hypot(tx - this.s.player.x, ty - this.s.player.y) < 0.04) {
      return false;
    }

    const canStep = (fx: number, fy: number, nx: number, ny: number) =>
      this.s.world.canStepBetween(fx, fy, nx, ny);
    const isWalkable = (x: number, y: number) => this.s.world.isWalkable(x, y);

    // Direct 360-degree straight line if completely unobstructed!
    if (hasClearWalkableLine(canStep, isWalkable, this.s.player.x, this.s.player.y, tx, ty)) {
      this.s.player.posture = 'standing';
      this.s.player.insidePoiId = null;
      this.s.player.activeAction = null;
      this.s.player.pendingPoiId = null;
      this.s.player.pendingFurnitureId = null;
      this.s.player.path = [{ tx, ty }];
      return true;
    }

    const rawPath = findPath(
      canStep,
      { tx: this.s.player.tileX, ty: this.s.player.tileY },
      { tx: tileX, ty: tileY },
    );

    if (rawPath.length === 0) {
      return false;
    }

    const smoothed = smoothPath(canStep, isWalkable, this.s.player.x, this.s.player.y, rawPath, {
      tx,
      ty,
    });

    this.s.player.posture = 'standing';
    this.s.player.insidePoiId = null;
    this.s.player.activeAction = null;
    this.s.player.pendingPoiId = null;
    this.s.player.pendingFurnitureId = null;
    this.s.player.path = smoothed;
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
    if (this.s.status === 'dead' || this.s.activeEvent !== null || this.s.activeDialogue !== null) {
      return false;
    }

    this.ensureSafePlayerPosition();

    const tileX = Math.round(tx);
    const tileY = Math.round(ty);

    this.s.activeMenu = null;
    this.s.activeShopKind = null;
    this.s.activeNotice = null;
    this.s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.s.player.pendingBoardCar = false;

    if (this.s.car.inCar) {
      this.s.car.controlMode = 'autopilot';
      this.s.vehicleInput = createNeutralVehicleInput();
      if (!this.s.devInfiniteFuel && this.s.carFuel <= 0) {
        pushLog(this.s, 'Sem combustível! Use o galão de emergência ou saia do carro.');
        return false;
      }
      if (this.s.carHealth <= 0) {
        pushLog(this.s, 'O carro está quebrado! Faça um reparo de emergência ou saia do veículo.');
        return false;
      }
      const carPath = findCarPath(
        (x, y) => this.s.world.getTile(x, y),
        getBlockedRoadTileKeys(this.s),
        { tx: this.s.car.tileX, ty: this.s.car.tileY },
        { tx: tileX, ty: tileY },
      );
      if (carPath.length === 0) {
        return false;
      }
      this.s.player.activeAction = null;
      this.s.player.pendingPoiId = null;
      this.s.player.pendingFurnitureId = null;
      this.s.player.pendingNpcId = null;
      this.s.player.path = carPath;
      return true;
    }

    const startX = this.s.player.x;
    const startY = this.s.player.y;
    if (Math.hypot(tx - startX, ty - startY) < 0.08) {
      return false;
    }

    const targetAngle = Math.atan2(ty - startY, tx - startX);
    this.s.playerDesiredFacingAngle = targetAngle;
    this.s.playerLookTargetAngle = targetAngle;

    const canStep = (fx: number, fy: number, nx: number, ny: number) =>
      this.s.world.canStepBetween(fx, fy, nx, ny);
    const isWalkable = (x: number, y: number) => this.s.world.isWalkable(x, y);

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
      this.s.player.posture = 'standing';
      this.s.player.insidePoiId = null;
      this.s.player.activeAction = null;
      this.s.player.pendingPoiId = null;
      this.s.player.pendingFurnitureId = null;
      this.s.player.path = [{ tx: destX, ty: destY }];
      return true;
    }

    const rawPath = findPath(
      canStep,
      { tx: this.s.player.tileX, ty: this.s.player.tileY },
      { tx: destTileX, ty: destTileY },
    );

    if (rawPath.length === 0) {
      return false;
    }

    this.s.player.posture = 'standing';
    this.s.player.insidePoiId = null;
    this.s.player.activeAction = null;
    this.s.player.pendingPoiId = null;
    this.s.player.pendingFurnitureId = null;
    this.s.player.path = smoothPath(canStep, isWalkable, startX, startY, rawPath, {
      tx: destX,
      ty: destY,
    });
    return true;
  }

  public triggerPoiAction(poiId: string): boolean {
    if (
      this.s.status === 'dead' ||
      this.s.activeEvent !== null ||
      this.s.activeDialogue !== null ||
      this.s.car.inCar
    ) {
      return false;
    }

    const poi = this.s.world.getPoiById(poiId);
    if (!poi) {
      return false;
    }

    const commercialBuilding = this.s.world.getBuildingByPoiId(poi.id);
    if (commercialBuilding) {
      const door = commercialBuilding.doorTile;
      if (
        (this.s.player.tileX === door.tx && this.s.player.tileY === door.ty) ||
        this.s.player.currentBuildingId === commercialBuilding.id
      ) {
        this.s.player.path = [];
        this.s.player.pendingPoiId = null;
        this.s.player.pendingFurnitureId = null;
        return this.startPoiAction(poi);
      }

      const toDoor = findPath(
        (fx, fy, nx, ny) => this.s.world.canStepBetween(fx, fy, nx, ny),
        { tx: this.s.player.tileX, ty: this.s.player.tileY },
        door,
      );
      if (toDoor.length === 0) {
        return false;
      }
      this.s.player.insidePoiId = null;
      this.s.player.activeAction = null;
      this.s.player.path = toDoor;
      this.s.player.pendingPoiId = poi.id;
      this.s.player.pendingFurnitureId = null;
      return true;
    }

    const { alreadyAdjacent, path } = findPathToAdjacent(
      (fx, fy, nx, ny) => this.s.world.canStepBetween(fx, fy, nx, ny),
      (x, y) => this.s.world.isWalkable(x, y),
      { tx: this.s.player.tileX, ty: this.s.player.tileY },
      { tx: poi.tx, ty: poi.ty },
    );

    if (alreadyAdjacent) {
      this.s.player.path = [];
      this.s.player.pendingPoiId = null;
      this.s.player.pendingFurnitureId = null;
      return this.startPoiAction(poi);
    }

    if (path.length === 0) {
      return false;
    }

    this.s.player.insidePoiId = null;
    this.s.player.activeAction = null;
    this.s.player.path = path;
    this.s.player.pendingPoiId = poi.id;
    this.s.player.pendingFurnitureId = null;
    return true;
  }

  public triggerFurnitureAction(furnitureId: string): boolean {
    if (
      this.s.status === 'dead' ||
      this.s.activeEvent !== null ||
      this.s.activeDialogue !== null ||
      this.s.car.inCar
    ) {
      return false;
    }

    const furniture = this.s.world.getFurnitureById(furnitureId);
    if (!furniture || !furniture.interactive) {
      return false;
    }

    const { alreadyAdjacent, path } = findPathToAdjacent(
      (fx, fy, nx, ny) => this.s.world.canStepBetween(fx, fy, nx, ny),
      (x, y) => this.s.world.isWalkable(x, y),
      { tx: this.s.player.tileX, ty: this.s.player.tileY },
      { tx: furniture.tx, ty: furniture.ty },
      (adjTx, adjTy) =>
        !isEdgeBlockingMovement(this.s.world.getEdgeBetween(adjTx, adjTy, furniture.tx, furniture.ty)),
    );

    if (alreadyAdjacent) {
      this.s.player.path = [];
      this.s.player.pendingPoiId = null;
      this.s.player.pendingFurnitureId = null;
      return this.startFurnitureAction(furniture);
    }

    if (path.length === 0) {
      return false;
    }

    this.s.player.insidePoiId = null;
    this.s.player.activeAction = null;
    this.s.player.path = path;
    this.s.player.pendingPoiId = null;
    this.s.player.pendingFurnitureId = furniture.id;
    return true;
  }

  public cancelAction(): void {
    if (this.s.status === 'dead' || this.s.activeEvent !== null) {
      return;
    }
    this.s.player.insidePoiId = null;
    this.s.player.activeAction = null;
    this.s.player.pendingPoiId = null;
    this.s.player.pendingFurnitureId = null;
    this.s.player.pendingNpcId = null;
    this.s.player.path = [];
    if (!this.s.car.inCar) {
      this.s.player.posture = 'standing';
    }
  }

  public interactWithNpc(npcId: string): boolean {
    if (
      this.s.status === 'dead' ||
      this.s.activeEvent !== null ||
      this.s.activeDialogue !== null ||
      this.s.car.inCar
    ) {
      return false;
    }

    const entry = this.s.npcManager.getNpcById(npcId);
    if (!entry || entry.npc.activity === 'at_home') {
      return false;
    }

    const dist =
      Math.abs(this.s.player.tileX - entry.npc.tileX) +
      Math.abs(this.s.player.tileY - entry.npc.tileY);

    const hasClearAdjacentSpeech =
      dist === 0 ||
      (dist === 1 &&
        !isEdgeBlockingMovement(
          this.s.world.getEdgeBetween(
            this.s.player.tileX,
            this.s.player.tileY,
            entry.npc.tileX,
            entry.npc.tileY,
          ),
        ));

    if (hasClearAdjacentSpeech) {
      this.s.player.path = [];
      this.s.player.pendingPoiId = null;
      this.s.player.pendingFurnitureId = null;
      this.s.player.pendingNpcId = null;
      return this.startNpcDialogue(npcId);
    }

    const { alreadyAdjacent, path } = findPathToAdjacent(
      (fx, fy, nx, ny) => this.s.world.canStepBetween(fx, fy, nx, ny),
      (x, y) => this.s.world.isWalkable(x, y),
      { tx: this.s.player.tileX, ty: this.s.player.tileY },
      { tx: entry.npc.tileX, ty: entry.npc.tileY },
      (adjTx, adjTy) =>
        !isEdgeBlockingMovement(
          this.s.world.getEdgeBetween(adjTx, adjTy, entry.npc.tileX, entry.npc.tileY),
        ),
    );

    if (alreadyAdjacent) {
      this.s.player.path = [];
      this.s.player.pendingNpcId = null;
      return this.startNpcDialogue(npcId);
    }

    if (path.length === 0) {
      return false;
    }

    this.s.activeMenu = null;
    this.s.player.insidePoiId = null;
    this.s.player.activeAction = null;
    this.s.player.pendingPoiId = null;
    this.s.player.pendingFurnitureId = null;
    this.s.player.pendingNpcId = npcId;
    this.s.player.path = path;
    return true;
  }

  private startNpcDialogue(npcId: string): boolean {
    if (this.s.car.inCar || this.s.activeDialogue !== null) {
      return false;
    }
    const entry = this.s.npcManager.getNpcById(npcId);
    if (!entry || entry.npc.activity === 'at_home') {
      return false;
    }

    const preTalkActivity = entry.npc.activity;
    const preTalkTarget = entry.npc.activityTarget;

    this.s.player.vx = 0;
    this.s.player.vy = 0;
    this.s.player.speed = 0;
    this.s.player.angularVelocity = 0;
    this.s.player.stridePhase = 0;
    this.s.player.strideAmplitude = 0;
    this.s.player.bodyLean = 0;
    this.s.player.lateralLean = 0;
    this.s.player.gait = 'idle';
    this.s.player.path = [];
    this.s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.s.playerDesiredFacingAngle = null;
    this.s.playerLookTargetAngle = null;

    this.s.npcManager.setTalking(npcId, true, {
      tx: this.s.player.tileX,
      ty: this.s.player.tileY,
    });
    this.setFacing(entry.npc.tileX - this.s.player.tileX, entry.npc.tileY - this.s.player.tileY);

    const city = getCityAtTile(this.s.player.tileX, this.s.player.tileY);
    let rel = this.s.npcMemories.get(entry.persona.id);
    if (!rel) {
      rel = createInitialRelationship(
        entry.persona,
        this.s.clock.day,
        this.s.clock.elapsedMinutes,
        city.name,
      );
      const socialAffBonus =
        getSocialStartingAffinityBonus(this.s.skills.social.level) +
        (this.s.careerTrack === 'hospitalidade' ? 2 : 0);
      if (socialAffBonus > 0) {
        applyAffinityDelta(rel, socialAffBonus);
      }
      this.s.npcMemories.set(entry.persona.id, rel);
    } else {
      applyAbsenceDecay(rel, this.s.clock.day);
    }
    rel.meetingsCount += 1;

    const firstGiftSlot = this.s.inventoryItems.find((s) => s.quantity > 0);
    const giftDef = firstGiftSlot ? FOOD_CATALOG[firstGiftSlot.itemId] : undefined;

    this.s.dialogueUsedTopics = new Set<DialogueTopic>();
    this.s.dialogueCounter += 1;
    const seed = this.s.seedHash ^ (this.s.dialogueCounter * 2654435761) ^ this.s.clock.day;
    const npcBuilding = entry.npc.buildingId
      ? this.s.world.getFixedWorldData().buildings.find((b) => b.id === entry.npc.buildingId)
      : undefined;
    this.s.dialogueContext = {
      weatherKind: this.s.weather.kind,
      cityId: city.id,
      npcActivity: preTalkActivity,
      activityTarget: preTalkTarget,
      roleInBuilding: entry.npc.roleInBuilding,
      buildingName: npcBuilding?.name,
      relationship: rel,
      currentDay: this.s.clock.day,
      giftItemLabel: giftDef ? giftDef.name : undefined,
    };

    this.s.activeDialogue = createDialogueSession(
      npcId,
      entry.persona,
      this.s.clock.hour,
      seed,
      this.s.dialogueContext,
    );

    rel.lastMetDay = this.s.clock.day;
    rel.lastMetMinute = Math.round(this.s.clock.elapsedMinutes);
    this.s.relationshipsDirty = true;

    gainSkillXp(this.s, 'social', 8);
    advanceDailyObjective(this.s, 'talk_npcs', 1);
    pushLog(this.s, `Você começou a conversar com ${entry.persona.name}.`);
    return true;
  }

  public selectDialogueOption(optionId: string): boolean {
    if (this.s.status === 'dead' || !this.s.activeDialogue) {
      return false;
    }

    if (this.s.activeDialogue.npcId === HOSPITAL_DOCTOR_NPC_ID) {
      if (optionId === 'hospital:ask_advice') {
        const advice = buildDiagnosisFollowUp(this.s.lastHospitalCollapseCause ?? 'health_failure');
        this.s.activeDialogue = {
          ...this.s.activeDialogue,
          npcText: advice,
          turn: this.s.activeDialogue.turn + 1,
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

    const entry = this.s.npcManager.getNpcById(this.s.activeDialogue.npcId);
    if (!entry) {
      this.closeDialogue();
      return false;
    }

    const rel = this.s.npcMemories.get(entry.persona.id);

    this.s.dialogueCounter += 1;
    const seed = this.s.seedHash ^ (this.s.dialogueCounter * 2246822519) ^ this.s.clock.minute;

    const { next, farewellText, chosenTone, chosenTopic } = advanceDialogueSession(
      this.s.activeDialogue,
      entry.persona,
      optionId,
      this.s.dialogueUsedTopics,
      seed,
      this.s.dialogueContext ?? undefined,
    );

    if (rel && chosenTone && chosenTopic && chosenTopic !== 'farewell') {
      const mood = computeNpcDailyMood(entry.persona.id, this.s.clock.day, this.s.weather.kind);
      if (chosenTopic === 'gift') {
        const giftSlot = this.s.inventoryItems.find((s) => s.quantity > 0);
        const giftDef = giftSlot ? FOOD_CATALOG[giftSlot.itemId] : undefined;
        if (giftSlot && giftDef) {
          removeItemFromSlots(this.s.inventoryItems, giftSlot.itemId, 1);
          const reaction = computeGiftReaction(entry.persona.id, giftDef.category);
          applyAffinityDelta(rel, reaction.delta);
          if (reaction.traitNote) {
            pushDiscoveredTrait(rel, reaction.traitNote);
          }
          const summaryText =
            reaction.sentiment === 'loved'
              ? `Adorou receber ${giftDef.name}!`
              : reaction.sentiment === 'disliked'
                ? `Ficou sem graça ao receber ${giftDef.name}.`
                : `Me presenteou com ${giftDef.name}.`;
          pushNpcMemory(rel, {
            day: this.s.clock.day,
            kind: 'gift',
            summary: summaryText,
          });
          emitWorldFeedback(this.s, 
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
          pushLog(this.s, `Você presenteou ${entry.persona.name} com ${giftDef.name}.`);
        }
        if (this.s.dialogueContext) {
          const nextGiftSlot = this.s.inventoryItems.find((s) => s.quantity > 0);
          const nextGiftDef = nextGiftSlot ? FOOD_CATALOG[nextGiftSlot.itemId] : undefined;
          this.s.dialogueContext.giftItemLabel = nextGiftDef ? nextGiftDef.name : undefined;
        }
      } else {
        const rawDelta = computeToneAffinityDelta(entry.persona.profile, chosenTone);
        const delta = computeScaledDialogueDelta(rel, rawDelta, this.s.clock.day, mood);
        applyAffinityDelta(rel, delta);
        if (rel.lastInteractionDay === this.s.clock.day) {
          rel.interactionsToday = (rel.interactionsToday ?? 0) + 1;
        } else {
          rel.lastInteractionDay = this.s.clock.day;
          rel.interactionsToday = 1;
          if (delta > 0) {
            rel.trust = Math.min(100, (rel.trust ?? 0) + 6);
          }
        }
        if (chosenTopic === 'rude') {
          pushNpcMemory(rel, {
            day: this.s.clock.day,
            kind: 'rude',
            summary: 'Foi impaciente e ríspido durante a conversa.',
          });
          emitWorldFeedback(this.s, 'info', '💢', 'Incomodou', entry.npc.x, entry.npc.y, 1.5);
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
            day: this.s.clock.day,
            kind: 'talked_topic',
            summary: `Conversamos sobre ${topicLabels[chosenTopic] ?? chosenTopic}.`,
          });
        }
      }
      this.s.relationshipsDirty = true;
    }

    if (next === null) {
      const npcId = this.s.activeDialogue.npcId;
      this.s.activeDialogue = null;
      this.s.dialogueContext = null;
      this.s.dialogueUsedTopics.clear();
      this.s.npcManager.setTalking(npcId, false);
      if (farewellText) {
        pushLog(this.s, `${entry.persona.name}: "${farewellText}"`);
      }
      return true;
    }

    this.s.activeDialogue = rel
      ? { ...next, relationship: toDialogueRelationshipSummary(rel) }
      : next;
    return true;
  }

  public closeDialogue(): void {
    if (!this.s.activeDialogue) {
      return;
    }
    const npcId = this.s.activeDialogue.npcId;
    this.s.activeDialogue = null;
    this.s.dialogueContext = null;
    this.s.dialogueUsedTopics.clear();
    if (npcId === HOSPITAL_DOCTOR_NPC_ID) {
      this.s.player.consciousness = 'awake';
      this.s.player.posture = 'standing';
      if (this.s.hospitalBedsideTile) {
        this.s.player.x = this.s.hospitalBedsideTile.tx;
        this.s.player.y = this.s.hospitalBedsideTile.ty;
        this.s.player.tileX = this.s.hospitalBedsideTile.tx;
        this.s.player.tileY = this.s.hospitalBedsideTile.ty;
      }
      this.s.hospitalDoctor = null;
      this.s.hospitalBedsideTile = null;
      recomputeVisibility(this.s);
      pushLog(this.s, 'Você levantou da maca e recebeu alta do Hospital Saúde Vital.');
      return;
    }
    this.s.npcManager.setTalking(npcId, false);
  }

  /**
   * Resolves the currently active random event using the deterministic seeded PRNG (INV-BIZ-05).
   */
  public resolveEventChoice(choiceId: string): boolean {
    if (this.s.status === 'dead' || !this.s.activeEvent) {
      return false;
    }

    const current = this.s.activeEvent;
    const roll = deterministicEventRoll(this.s.world.seed, this.s.eventRollCounter, 919);
    this.s.eventRollCounter += 1;

    if (current.id === 'fine_enforcement') {
      if (choiceId === 'pay_fines') {
        const paid = Math.min(this.s.unpaidFines, Math.max(0, Math.round(this.s.player.needs.money)));
        this.s.player.needs.money = Math.max(0, Math.round((this.s.player.needs.money - paid) * 100) / 100);
        this.s.unpaidFines = Math.max(0, this.s.unpaidFines - paid);
        if (this.s.unpaidFines === 0) {
          this.s.fineOverdueDays = 0;
          this.s.lastFineInterestDay = 0;
        }
        pushLog(this.s, 
          this.s.unpaidFines === 0
            ? `Blitz: você quitou $${paid} e regularizou seu veículo.`
            : paid > 0
              ? `Blitz: você pagou $${paid}. Restante em aberto: $${this.s.unpaidFines}.`
              : 'Blitz: você recebeu advertência por falta de saldo no momento.',
        );
      } else if (choiceId === 'negotiate_fines') {
        const chance = Math.min(0.85, 0.35 + getSocialNegotiationBonus(this.s.skills.social.level));
        if (roll < chance) {
          const reduced = Math.max(1, Math.round(this.s.unpaidFines * 0.25));
          this.s.unpaidFines = Math.max(0, this.s.unpaidFines - reduced);
          gainSkillXp(this.s, 'social', 15);
          pushLog(this.s, 
            `Você negociou na blitz e conseguiu desconto de -$${reduced} (restante: $${this.s.unpaidFines}).`,
          );
        } else {
          pushLog(this.s, 'O agente manteve o valor integral das multas.');
        }
      } else if (choiceId === 'take_warning') {
        pushLog(this.s, 'Blitz: você seguiu viagem com advertência formal.');
      } else {
        return false;
      }
      this.s.lifeProgressStats.eventsResolved += 1;
      this.s.activeEvent = null;
      this.s.lastFineEnforcementMinute = this.s.clock.elapsedMinutes;
      this.s.nextEventCheckMinute = this.s.clock.elapsedMinutes + EVENT_COOLDOWN_MINUTES;
      this.evaluateMilestones(true);
      return true;
    }

    const outcome = resolveRandomEventChoice(current.id, choiceId, this.s.player.needs, roll);
    if (!outcome) {
      return false;
    }

    this.s.player.needs.health = clampNeed(this.s.player.needs.health + outcome.healthDelta);
    this.s.player.needs.energy = clampNeed(this.s.player.needs.energy + outcome.energyDelta);
    this.s.player.needs.money = Math.max(0, this.s.player.needs.money + outcome.moneyDelta);
    this.s.lifeProgressStats.eventsResolved += 1;
    if (isFollowUpEventId(current.id)) {
      this.s.lifeProgressStats.followUpsResolved =
        (this.s.lifeProgressStats.followUpsResolved ?? 0) + 1;
    }

    if (outcome.relationshipHint && this.s.npcMemories.size > 0) {
      const sorted = getSortedRelationships(this.s);
      const targetPersonaId = sorted[0]?.personaId;
      const targetRecord = targetPersonaId ? this.s.npcMemories.get(targetPersonaId) : undefined;
      if (targetRecord) {
        applyAffinityDelta(targetRecord, outcome.relationshipHint.delta);
        pushNpcMemory(targetRecord, {
          day: this.s.clock.day,
          kind: 'event_help',
          summary: outcome.relationshipHint.memorySummary,
        });
        this.s.relationshipsDirty = true;
      }
    }

    if (
      outcome.followUp &&
      !this.s.pendingFollowUps.some((f) => f.eventId === outcome.followUp!.eventId) &&
      this.s.pendingFollowUps.length < MAX_PENDING_FOLLOW_UPS
    ) {
      const knownNpcName =
        this.s.npcMemories.size > 0 ? getSortedRelationships(this.s)[0]?.npcName : undefined;
      this.s.pendingFollowUps.push({
        id: `followup:${outcome.followUp.eventId}:${this.s.eventRollCounter}`,
        eventId: outcome.followUp.eventId,
        triggerAtMinute: this.s.clock.elapsedMinutes + outcome.followUp.delayMinutes,
        sourceEventId: current.id,
        ...(knownNpcName ? { npcName: knownNpcName } : {}),
      });
      this.s.pendingFollowUps.sort((a, b) => a.triggerAtMinute - b.triggerAtMinute);
    }

    pushLog(this.s, outcome.message);

    this.s.activeEvent = null;
    this.s.nextEventCheckMinute = this.s.clock.elapsedMinutes + EVENT_COOLDOWN_MINUTES;

    if (outcome.killed || this.s.player.needs.health <= 0) {
      this.triggerPermadeath(outcome.deathCause ?? 'npc_attack');
    } else {
      this.evaluateMilestones(true);
    }

    return true;
  }

  private isPlayerCritical(): boolean {
    const { health, energy, hunger } = this.s.player.needs;
    return (
      health <= CRITICAL_NEED_THRESHOLD ||
      energy <= CRITICAL_NEED_THRESHOLD ||
      hunger <= CRITICAL_NEED_THRESHOLD
    );
  }

  private getWorkTimeMultiplier(): number {
    if (this.s.player.activeAction?.kind === 'work' && !this.isPlayerCritical()) {
      return WORK_TIME_MULTIPLIER;
    }
    return 1;
  }

  /**
   * Advances simulation by dtSeconds (INV-SIM-01, INV-SIM-02, INV-BIZ-12).
   */
  public step(dtSeconds: number, onTrafficSlice?: TrafficSliceObserver): void {
    if (
      this.s.status === 'dead' ||
      this.s.speed === 0 ||
      this.s.activeEvent !== null ||
      this.s.activeDialogue !== null ||
      !Number.isFinite(dtSeconds) ||
      dtSeconds <= 0
    ) {
      return;
    }

    const clampedDt = Math.min(dtSeconds, MAX_STEP_DT_SECONDS);
    const totalEffectiveDt = clampedDt * this.s.speed;
    const wasInActiveAction = this.s.player.activeAction !== null;
    const sliceCount = wasInActiveAction
      ? 1
      : Math.max(1, Math.ceil(totalEffectiveDt / MAX_PHYSICS_SLICE_DT));
    const sliceDt = totalEffectiveDt / sliceCount;
    const sliceRealDt = clampedDt / sliceCount;

    for (let s = 0; s < sliceCount; s += 1) {
      if (
        !this.isAlive() ||
        this.s.activeEvent !== null ||
        this.s.activeDialogue !== null
      ) {
        break;
      }

      const workMultiplier = this.getWorkTimeMultiplier();
      const effectiveTimeRate =
        workMultiplier > 1
          ? Math.min(MAX_COMBINED_WORK_SPEED, this.s.speed * workMultiplier)
          : this.s.speed;
      const deltaGameMinutes = sliceRealDt * effectiveTimeRate * GAME_MINUTES_PER_REAL_SECOND;
      const deltaHours = deltaGameMinutes / 60;

      this.s.clock = advanceClock(this.s.clock, deltaGameMinutes);
      this.s.weather = stepWeather(this.s.world.seed, this.s.weather, this.s.clock.elapsedMinutes);
      this.s.simElapsedSec += sliceRealDt;
      if (this.s.crashDazeTimer > 0) {
        this.s.crashDazeTimer = Math.max(0, this.s.crashDazeTimer - sliceRealDt);
      }
      if (this.s.unbuckledWarnCooldown > 0) {
        this.s.unbuckledWarnCooldown = Math.max(0, this.s.unbuckledWarnCooldown - sliceRealDt);
      }
      if (this.s.collisionEvents.length > 0) {
        for (let ci = this.s.collisionEvents.length - 1; ci >= 0; ci -= 1) {
          this.s.collisionEvents[ci]!.ttl -= sliceRealDt;
          if (this.s.collisionEvents[ci]!.ttl <= 0) {
            this.s.collisionEvents.splice(ci, 1);
          }
        }
      }
      if (this.s.car.hornTimer > 0) {
        this.s.car.hornTimer = Math.max(0, this.s.car.hornTimer - sliceDt);
      }
      syncCarHeadlightsAuto(this.s);
      if (this.s.worldFeedbackEvents.length > 0) {
        let writeIdx = 0;
        for (let i = 0; i < this.s.worldFeedbackEvents.length; i += 1) {
          const ev = this.s.worldFeedbackEvents[i]!;
          ev.ttl -= sliceDt;
          if (ev.ttl > 0) {
            this.s.worldFeedbackEvents[writeIdx++] = ev;
          }
        }
        this.s.worldFeedbackEvents.length = writeIdx;
      }

      if (this.s.player.activeAction) {
        this.advanceActiveAction(deltaGameMinutes);
      } else {
        this.advanceMovement(sliceDt, sliceRealDt);
      }

      const runBackgroundStreetPhysics =
        this.fastForwardStepIndex === null || this.fastForwardStepIndex % 4 === 0;
      const npcDt = wasInActiveAction ? Math.min(sliceDt, MAX_PHYSICS_SLICE_DT) : sliceDt;
      const hourFloat = this.s.clock.hour + this.s.clock.minute / 60;
      if (runBackgroundStreetPhysics) {
        const activeNpcPositions = this.s.npcManager.getOutdoorPositions(this.s.world);
        this.s.trafficManager.step(this.s.world, npcDt, {
          elapsedMinutes: this.s.clock.elapsedMinutes,
          hour: hourFloat,
          weather: this.s.weather,
          playerX: this.s.player.x,
          playerY: this.s.player.y,
          playerInCar: this.s.car.inCar,
          carX: this.s.car.x,
          carY: this.s.car.y,
          carHeading: this.s.car.heading,
          carSpeed: this.s.car.speed,
          carTierId: this.s.vehicleTierId,
          pedestrians: activeNpcPositions,
          residents: this.s.npcManager.getPopulationCensus(this.s.world).residents,
        });
        if (onTrafficSlice) {
          onTrafficSlice(this.s.trafficManager.getSliceTelemetry(), npcDt, this.s.speed, s);
        }

        const NPC_DOOR_AUTO_CLOSE_SEC = 2.6;
        const DOOR_CLEARANCE_RADIUS = 0.72;
        let npcDoorChangedNearPlayer = false;

        this.s.npcManager.step(
          this.s.world,
          npcDt,
          hourFloat,
          this.s.weather,
          {
            playerX: this.s.player.x,
            playerY: this.s.player.y,
            playerInCar: this.s.car.inCar,
            carX: this.s.car.x,
            carY: this.s.car.y,
            carVx: this.s.car.vx,
            carVy: this.s.car.vy,
            carSpeed: this.s.car.speed,
            carHeading: this.s.car.heading,
            trafficCars: this.s.trafficManager.getAvoidanceList(),
            playerArmed: this.s.player.equippedWeaponId !== null,
            getRelationshipTier: (personaId: string) =>
              this.s.npcMemories.get(personaId)?.tier ?? null,
            elapsedMinutes: this.s.clock.elapsedMinutes,
            day: this.s.clock.day,
            onAutoOpenDoor: (eKey, dtx, dty) => {
              // Player-owned open doors are NEVER hijacked by NPC auto-close timers
              if (this.s.openDoors.has(eKey)) {
                return;
              }
              const curEdge = this.s.world.getEdgeByKey(eKey);
              if (curEdge === 'door_closed') {
                this.s.world.setEdgeByKey(eKey, 'door_open');
                this.s.npcAutoCloseDoors.set(eKey, NPC_DOOR_AUTO_CLOSE_SEC);
                if (Math.hypot(dtx - this.s.player.x, dty - this.s.player.y) <= 14) {
                  npcDoorChangedNearPlayer = true;
                }
              } else if (curEdge === 'door_open' && this.s.npcAutoCloseDoors.has(eKey)) {
                this.s.npcAutoCloseDoors.set(eKey, NPC_DOOR_AUTO_CLOSE_SEC);
              } else if (curEdge === 'door_locked') {
                // Resident entering/exiting their own locked home swings visually without unlocking WorldMap
                this.s.npcAutoCloseDoors.set(eKey, NPC_DOOR_AUTO_CLOSE_SEC);
              }
            },
          },
        );

        // Tick transient NPC auto-close door timers (frozen automatically when speed === 0)
        if (this.s.npcAutoCloseDoors.size > 0 && npcDt > 0) {
          for (const [eKey, remaining] of Array.from(this.s.npcAutoCloseDoors.entries())) {
            if (this.s.openDoors.has(eKey)) {
              this.s.npcAutoCloseDoors.delete(eKey);
              continue;
            }
            const nextRem = remaining - npcDt;
            if (nextRem > 0) {
              this.s.npcAutoCloseDoors.set(eKey, nextRem);
              continue;
            }
            const parsed = parseEdgeKey(eKey);
            if (!parsed) {
              this.s.npcAutoCloseDoors.delete(eKey);
              continue;
            }
            const midX = parsed.side === 'north' ? parsed.tx : parsed.tx - 0.5;
            const midY = parsed.side === 'north' ? parsed.ty - 0.5 : parsed.ty;
            const occupied =
              (!this.s.car.inCar &&
                Math.hypot(this.s.player.x - midX, this.s.player.y - midY) < DOOR_CLEARANCE_RADIUS) ||
              this.s.npcManager.isAnyNpcNear(midX, midY, DOOR_CLEARANCE_RADIUS);
            if (occupied) {
              this.s.npcAutoCloseDoors.set(eKey, 0.5);
              continue;
            }
            if (this.s.world.getEdgeByKey(eKey) === 'door_open') {
              this.s.world.setEdgeByKey(eKey, 'door_closed');
              if (Math.hypot(midX - this.s.player.x, midY - this.s.player.y) <= 14) {
                npcDoorChangedNearPlayer = true;
              }
            }
            this.s.npcAutoCloseDoors.delete(eKey);
          }
        }

        if (npcDoorChangedNearPlayer) {
          recomputeVisibility(this.s);
        }
      }

      const npcHits = this.s.npcManager.consumeCombatHits();
      for (const hit of npcHits) {
        if (this.s.car.inCar) {
          break;
        }
        this.s.lastHealthLossSource = 'other';
        this.s.player.needs.health = clampNeed(this.s.player.needs.health - hit.damage);
        addPlayerInjury(this.s, hit.injuryKind, hit.damage >= 15 ? 2 : 1);
        emitWorldFeedback(this.s, 'combat', '💥', `-${hit.damage} ❤️`);
        pushLog(this.s, `${hit.npcName} revidou e feriu você (-${hit.damage} saúde)!`);
      }

      if (this.s.player.injuries.length > 0) {
        const bleedDrain = computeBleedingDrainPerMinute(this.s.player.injuries) * deltaGameMinutes;
        if (bleedDrain > 0) {
          this.s.player.needs.health = clampNeed(this.s.player.needs.health - bleedDrain);
        }
        const isResting =
          this.s.player.activeAction?.kind === 'bed' || this.s.player.posture === 'lying';
        this.s.player.injuries = stepInjuries(this.s.player.injuries, deltaGameMinutes, isResting);
        this.s.player.limpFactor = computeLimpFactor(this.s.player.injuries);
      }

      const underPorch = this.isUnderExteriorPorch(this.s.player.x, this.s.player.y);
      const isSheltered =
        this.s.car.inCar ||
        this.s.player.currentBuildingId !== null ||
        this.s.player.insidePoiId !== null ||
        underPorch;
      const isRestingNow =
        this.s.player.activeAction?.kind === 'bed' || this.s.player.posture === 'lying';
      const expRes = stepWeatherExposure(
        {
          wetness: this.s.player.wetness,
          hasCold: this.s.player.hasCold,
          coldMinutesRemaining: this.s.coldMinutesRemaining,
        },
        this.s.weather.kind,
        this.s.weather.intensity,
        isSheltered,
        isRestingNow,
        deltaGameMinutes,
      );
      this.s.player.wetness = expRes.wetness;
      this.s.player.hasCold = expRes.hasCold;
      this.s.coldMinutesRemaining = expRes.coldMinutesRemaining;
      if (expRes.extraEnergyDrainPerHour > 0) {
        this.s.player.needs.energy = clampNeed(
          this.s.player.needs.energy - expRes.extraEnergyDrainPerHour * deltaHours,
        );
      }
      if (this.s.morningBuffMinutesRemaining > 0) {
        this.s.morningBuffMinutesRemaining = Math.max(
          0,
          this.s.morningBuffMinutesRemaining - deltaGameMinutes,
        );
      }

      if (expRes.justCaughtCold) {
        pushLog(this.s, 'Você ficou tempo demais na chuva e pegou um resfriado. Descanse em casa ou tome vitaminas.');
      } else if (expRes.justRecovered) {
        pushLog(this.s, 'Seu resfriado melhorou e você se sente bem novamente.');
      }

      if (this.s.clock.day !== this.s.dailyObjectivesDay) {
        this.s.dailyObjectivesDay = this.s.clock.day;
        this.s.dailyObjectives = generateDailyObjectives(this.s.world.seed, this.s.clock.day);
        this.s.availableDeliveries = generateDeliveryContracts(this.s.world.seed, this.s.clock.day).filter(
          (c) => !this.s.completedDeliveryIds.has(c.id),
        );
        if (this.s.unpaidFines > 0) {
          this.s.fineOverdueDays += 1;
          if (
            this.s.fineOverdueDays >= 3 &&
            (this.s.lastFineInterestDay === 0 || this.s.clock.day - this.s.lastFineInterestDay >= 7)
          ) {
            const interest = Math.min(50, Math.max(1, Math.round(this.s.unpaidFines * 0.1)));
            this.s.unpaidFines += interest;
            this.s.lastFineInterestDay = this.s.clock.day;
            pushLog(this.s, 
              `Juros de atraso sobre multas (+$${interest}). Total em aberto: $${this.s.unpaidFines}.`,
            );
          }
        } else {
          this.s.fineOverdueDays = 0;
          this.s.lastFineInterestDay = 0;
        }
      }

      const bill = evaluateWeeklyLivingCost(
        this.s.clock.day,
        this.s.lastLivingCostDay,
        this.s.player.needs.money,
      );
      if (bill.due) {
        this.s.lastLivingCostDay = this.s.clock.day;
        const hasSolar = this.s.homeUpgrades.includes('solar_panels');
        const adjustedBill = hasSolar
          ? Math.round(bill.amountCharged * 0.6)
          : bill.amountCharged;
        if (adjustedBill > 0) {
          this.s.player.needs.money = Math.max(0, this.s.player.needs.money - adjustedBill);
        }
        if (bill.powerCut && !hasSolar) {
          const home = this.s.world.getFixedWorldData().buildings.find((b) => b.kind === 'player_home');
          if (home) {
            for (const roomKey of Array.from(this.s.litRooms)) {
              if (roomKey.startsWith(`${home.id}:`)) {
                this.s.litRooms.delete(roomKey);
              }
            }
          }
          pushLog(this.s, 
            `Contas semanais da casa ($45): saldo insuficiente (-$${adjustedBill}). A luz de casa foi desligada temporariamente.`,
          );
        } else {
          pushLog(this.s, 
            hasSolar
              ? `Contas semanais da casa com desconto solar (-40%): -$${adjustedBill}.`
              : `Contas semanais da casa pagas automaticamente (-$${adjustedBill}).`,
          );
        }
        if (this.s.hasCarInsurance) {
          if (this.s.player.needs.money >= WEEKLY_CAR_INSURANCE_COST) {
            this.s.player.needs.money -= WEEKLY_CAR_INSURANCE_COST;
            pushLog(this.s, `Seguro automotivo semanal renovado (-$${WEEKLY_CAR_INSURANCE_COST}).`);
          } else {
            this.s.hasCarInsurance = false;
            pushLog(this.s, 'Seguro automotivo cancelado por saldo insuficiente.');
          }
        }
      }

      checkDeliveryCompletion(this.s, () => getSortedRelationships(this.s));
      this.applyNeedChanges(deltaHours);
      this.checkPermadeath();

      if (this.s.status === 'alive') {
        this.checkRandomEvents();
        this.evaluateMilestones(true);
      }
    }

    // Real-time combat timers drained ONCE per step() instead of per physics slice
    if (this.s.player.attackCooldown > 0) {
      this.s.player.attackCooldown = Math.max(0, this.s.player.attackCooldown - clampedDt);
    }
    if (this.s.player.attackSwingTimer > 0) {
      this.s.player.attackSwingTimer = Math.max(0, this.s.player.attackSwingTimer - clampedDt);
    }
  }


  private haltPlayerAndCarForEvent(): void {
    this.s.player.path = [];
    this.s.player.pendingPoiId = null;
    this.s.player.pendingFurnitureId = null;
    this.s.player.activeAction = null;
    this.s.player.vx = 0;
    this.s.player.vy = 0;
    this.s.player.speed = 0;
    this.s.player.angularVelocity = 0;
    this.s.player.strideAmplitude = 0;
    this.s.player.bodyLean = 0;
    this.s.player.lateralLean = 0;
    this.s.player.gait = this.s.car.inCar ? 'seated' : 'idle';
    this.s.playerDesiredFacingAngle = null;
    this.s.playerLookTargetAngle = null;
    this.s.car.speed = 0;
    this.s.car.vx = 0;
    this.s.car.vy = 0;
    this.s.car.lateralVelocity = 0;
    this.s.car.angularVelocity = 0;
    this.s.car.brakeLightsOn = false;
    this.s.car.reverseLightsOn = false;
    this.s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.s.vehicleInput = createNeutralVehicleInput();
  }

  private checkRandomEvents(): void {
    if (!this.s.enableRandomEvents || this.s.activeEvent !== null) {
      return;
    }
    // Never ambush the player inside their own home or a commercial building (work/market)
    if (this.s.player.currentBuildingId !== null || this.s.player.insidePoiId !== null) {
      return;
    }
    if (this.s.pendingFollowUps.length > 0) {
      const dueIdx = this.s.pendingFollowUps.findIndex(
        (f) => this.s.clock.elapsedMinutes >= f.triggerAtMinute,
      );
      if (dueIdx >= 0) {
        const [due] = this.s.pendingFollowUps.splice(dueIdx, 1);
        if (due) {
          const ev = createFollowUpEvent(due.eventId, due.npcName);
          this.haltPlayerAndCarForEvent();
          this.s.activeEvent = ev;
          pushLog(this.s, `Reencontro no bairro: ${ev.title}.`);
          return;
        }
      }
    }
    if (this.s.clock.elapsedMinutes < this.s.nextEventCheckMinute) {
      return;
    }

    const roll = deterministicEventRoll(this.s.world.seed, this.s.eventRollCounter, 313);
    const currentRollCounter = this.s.eventRollCounter;
    this.s.eventRollCounter += 1;
    this.s.nextEventCheckMinute = this.s.clock.elapsedMinutes + EVENT_CHECK_INTERVAL_MINUTES;

    if (roll < this.s.randomEventChance) {
      const npcTile = findNpcSpawnTile(
        { tx: this.s.player.tileX, ty: this.s.player.tileY },
        (tx, ty) => this.s.world.canStepBetween(this.s.player.tileX, this.s.player.tileY, tx, ty),
      );
      this.haltPlayerAndCarForEvent();
      this.s.activeEvent = createHostileStrangerEvent(npcTile, this.s.player.needs);
      pushLog(this.s, 'Um desconhecido armado surgiu no seu caminho!');
      return;
    }

    if (this.s.everydayEventChance > 0) {
      if (
        this.s.car.inCar &&
        this.s.unpaidFines >= FINE_ENFORCEMENT_THRESHOLD &&
        this.s.clock.elapsedMinutes - this.s.lastFineEnforcementMinute >= 360
      ) {
        const stopRoll = deterministicEventRoll(this.s.world.seed, currentRollCounter, 811);
        if (stopRoll < 0.35) {
          this.haltPlayerAndCarForEvent();
          this.s.lastFineEnforcementMinute = this.s.clock.elapsedMinutes;
          this.s.activeEvent = createFineEnforcementEvent(
            this.s.unpaidFines,
            this.s.player.needs.money,
            this.s.skills.social.level,
          );
          pushLog(this.s, 'Blitz de trânsito: regularização de multas solicitada.');
          return;
        }
      }

      const everydayRoll = deterministicEventRoll(this.s.world.seed, currentRollCounter, 709);
      if (everydayRoll < this.s.everydayEventChance) {
        const everydayId = this.s.car.inCar
          ? pickDrivingEventId(
              this.s.world.seed,
              currentRollCounter,
              getCityContainingTile(this.s.car.tileX, this.s.car.tileY) === null || this.s.carHealth < 85,
            )
          : pickOnFootEventId(this.s.world.seed, currentRollCounter);
        const ev = createEverydayEvent(everydayId, this.s.player.needs);
        this.haltPlayerAndCarForEvent();
        this.s.activeEvent = ev;
        pushLog(this.s, `Momento inesperado: ${ev.title}.`);
      }
    }
  }

  /**
   * Pure core check for exterior front porch/awning shelter so standing under a roof
   * overhang prevents rain wetness accumulation (matching 3D umbrella canopy suppression).
   */
  public isUnderExteriorPorch(x: number, y: number): boolean {
    const fixed = this.s.world.getFixedWorldData();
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
    if (this.s.activeMenu?.kind === 'market') {
      this.s.player.insidePoiId = null;
    }
    this.s.activeMenu = null;
    this.s.activeShopKind = null;
  }

  public closeNotice(): void {
    this.s.activeNotice = null;
  }


  private startPoiAction(poi: Poi): boolean {
    if (poi.kind === 'market') {
      this.s.player.insidePoiId = poi.id;
      this.s.activeMenu = { kind: 'market', title: poi.name, shopKind: 'market' };
      this.s.activeShopKind = 'market';
      pushLog(this.s, `Entrou em ${poi.name}. Escolha o que comprar.`);
      return true;
    } else if (poi.kind === 'home') {
      pushLog(this.s, `Descansando em ${poi.name}...`);
    } else if (poi.kind === 'work') {
      this.s.player.insidePoiId = poi.id;
      pushLog(this.s, `Entrou em ${poi.name} para trabalhar...`);
    }

    const duration = ACTION_DURATION_MINUTES[poi.kind];
    const action: ActiveAction = {
      kind: poi.kind,
      poiId: poi.id,
      poiName: poi.name,
      remainingMinutes: duration,
      totalMinutes: duration,
    };
    this.s.player.activeAction = action;
    return true;
  }

  private startFurnitureAction(furniture: FurnitureProp): boolean {
    if (furniture.kind === 'fridge') {
      this.s.activeMenu = { kind: 'fridge', title: furniture.name };
      this.s.activeShopKind = null;
      pushLog(this.s, 'Abriu a geladeira de casa.');
      return true;
    }
    if (furniture.kind === 'cash_register' || furniture.kind === 'desk') {
      const building = this.s.world.getBuildingAt(furniture.tx, furniture.ty);
      if (building?.poiId) {
        const poi = this.s.world.getPoiById(building.poiId);
        if (poi) {
          return this.startPoiAction(poi);
        }
      }
      if (furniture.kind === 'cash_register' && building) {
        const shopKind = getShopKindForBuilding(building.kind);
        if (shopKind) {
          this.s.activeMenu = { kind: shopKind, title: building.name, shopKind };
          this.s.activeShopKind = shopKind;
          pushLog(this.s, `Abriu o balcão de ${building.name}.`);
          return true;
        }
      }
      return false;
    }
    if (furniture.kind !== 'bed') {
      return false;
    }

    this.s.player.posture = 'lying';
    pushLog(this.s, 'Deitou na cama para descansar...');

    const duration = ACTION_DURATION_MINUTES[furniture.kind];
    this.s.player.activeAction = {
      kind: furniture.kind,
      poiId: furniture.id,
      poiName: furniture.name,
      remainingMinutes: duration,
      totalMinutes: duration,
    };
    return true;
  }

  private advanceActiveAction(deltaGameMinutes: number): void {
    const action = this.s.player.activeAction;
    if (!action) {
      return;
    }

    const appliedMinutes = Math.min(deltaGameMinutes, action.remainingMinutes);
    const fraction = appliedMinutes / action.totalMinutes;
    const needs = this.s.player.needs;

    if (action.kind === 'home' || action.kind === 'bed') {
      const bedMult = this.s.homeUpgrades.includes('quality_bed') ? 1.25 : 1.0;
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
      const kitchenMult = this.s.homeUpgrades.includes('chef_kitchen') ? 1.2 : 1.0;
      needs.hunger = clampNeed(needs.hunger + 35 * kitchenMult * fraction);
    }

    action.remainingMinutes -= appliedMinutes;

    if (action.remainingMinutes <= 0.001) {
      if (action.kind === 'work') {
        const trackMult = getCareerTrackShiftMultiplier(this.s.careerTrack, this.s.skills.work.level);
        const grossPay = Math.round(getCareerRank(this.s.skills.work.level).salary * trackMult);
        let garnished = 0;
        if (this.s.unpaidFines >= FINE_CREDIT_BLOCK_THRESHOLD) {
          garnished = Math.min(this.s.unpaidFines, Math.max(0, Math.floor(grossPay * 0.2)));
          garnished = Math.min(garnished, Math.max(0, grossPay - 1));
          this.s.unpaidFines = Math.max(0, this.s.unpaidFines - garnished);
          if (this.s.unpaidFines === 0) {
            this.s.fineOverdueDays = 0;
            this.s.lastFineInterestDay = 0;
          }
        }
        const netPay = Math.max(1, grossPay - garnished);
        needs.money += netPay;
        this.s.lifeProgressStats.shiftsCompleted += 1;
        gainSkillXp(this.s, 'work', 35);
        advanceDailyObjective(this.s, 'work_shift', 1);
        emitWorldFeedback(this.s, 'money', '💵', `+$${netPay}`);
        pushLog(this.s, 
          garnished > 0
            ? `Turno concluído em ${action.poiName} (+$${netPay}, -$${garnished} retidos para multas).`
            : `Turno concluído em ${action.poiName} (+$${netPay}).`,
        );
        this.evaluateMilestones(true);
      } else if (action.kind === 'home' || action.kind === 'bed') {
        emitWorldFeedback(this.s, 'energy', '⚡', 'Descansado');
        pushLog(this.s, 'Descanso concluído. Você se sente revigorado.');
        const currentBuilding = this.s.world.getBuildingAt(
          this.s.player.tileX,
          this.s.player.tileY,
        );
        if (currentBuilding?.kind === 'player_home' || action.kind === 'home') {
          markMorningChecklistStep(this.s, 'slept');
        }
      } else if (action.kind === 'market') {
        pushLog(this.s, `Refeição concluída em ${action.poiName}.`);
      } else if (action.kind === 'fridge') {
        pushLog(this.s, 'Lanche em casa concluído.');
      }
      this.s.player.activeAction = null;
      this.s.player.insidePoiId = null;
      if (!this.s.car.inCar) {
        this.s.player.posture = 'standing';
      }
      if (
        this.fastForwardStepIndex === null &&
        this.s.status === 'alive' &&
        (action.kind === 'bed' || action.kind === 'home' || action.kind === 'work')
      ) {
        this.s.npcManager.syncNearbyResidents(
          this.s.world,
          this.s.player.tileX,
          this.s.player.tileY,
          this.s.clock.hour + this.s.clock.minute / 60,
          { day: this.s.clock.day, weather: this.s.weather, rehydrateForTimeJump: true },
        );
      }
    }
  }

  private advanceMovement(effectiveDt: number, realDt = effectiveDt): void {
    if (this.s.car.inCar) {
      this.advanceVehicleMovement(effectiveDt, realDt);
    } else {
      this.advanceOnFootMovement(effectiveDt);
    }
  }


  private advanceOnFootMovement(effectiveDt: number): void {
    const manualMag = Math.hypot(this.s.playerMoveInput.dx, this.s.playerMoveInput.dy);
    const hasManualInput = manualMag >= 0.05;
    const hasPath = this.s.player.path.length > 0;
    const strideSettled =
      this.s.player.stridePhase === 0 || Math.abs(this.s.player.stridePhase - Math.PI) < 1e-4;

    if (
      !hasManualInput &&
      !hasPath &&
      this.s.playerDesiredFacingAngle === null &&
      this.s.playerLookTargetAngle === null &&
      this.s.player.speed === 0 &&
      Math.abs(this.s.player.angularVelocity) < 0.01 &&
      Math.abs(this.s.player.bodyLean) < 0.005 &&
      Math.abs(this.s.player.lateralLean) < 0.005 &&
      this.s.player.strideAmplitude < 0.005 &&
      strideSettled &&
      this.s.player.gait === 'idle'
    ) {
      return;
    }

    const prevTileX = this.s.player.tileX;
    const prevTileY = this.s.player.tileY;
    let doorOpened = false;

    let desiredVx = 0;
    let desiredVy = 0;
    let isSprinting = false;
    const isIndoors = this.s.player.currentBuildingId !== null;

    const ageSpeedFactor = computeAgeMovementFactor(this.s.clock.ageYears);
    const limpSpeedFactor = 1 - this.s.player.limpFactor * 0.55;
    const totalSpeedFactor = ageSpeedFactor * limpSpeedFactor;
    this.s.player.appearance = computeAgedAppearance(this.s.basePlayerAppearance, this.s.clock.ageYears);

    if (hasManualInput) {
      isSprinting =
        this.s.playerMoveInput.sprint &&
        this.s.player.needs.energy > LOW_ENERGY_SPRINT_THRESHOLD &&
        this.s.player.limpFactor < 0.25;
      const baseManualSpeed = (isSprinting
        ? PLAYER_SPRINT_SPEED
        : isIndoors || manualMag <= 0.65
          ? PLAYER_WALK_SPEED
          : PLAYER_JOG_SPEED) * totalSpeedFactor;
      const dirX = this.s.playerMoveInput.dx / manualMag;
      const dirY = this.s.playerMoveInput.dy / manualMag;
      const speedScale = manualMag <= 0.65 ? Math.min(1, manualMag / 0.65) : Math.min(1, manualMag);
      desiredVx = dirX * baseManualSpeed * speedScale;
      desiredVy = dirY * baseManualSpeed * speedScale;
    }

    const currentLoc = {
      vx: this.s.player.vx,
      vy: this.s.player.vy,
      speed: this.s.player.speed,
      facingAngle: this.s.player.facingAngle,
      angularVelocity: this.s.player.angularVelocity,
      lookAngle: this.s.player.lookAngle,
      gait: this.s.player.gait,
      stridePhase: this.s.player.stridePhase,
      strideAmplitude: this.s.player.strideAmplitude,
      bodyLean: this.s.player.bodyLean,
      lateralLean: this.s.player.lateralLean,
    };

    const playerStationary =
      !hasManualInput &&
      !hasPath &&
      this.s.player.speed < 1e-4 &&
      this.s.playerDesiredFacingAngle === null &&
      this.s.playerLookTargetAngle === null &&
      !this.s.player.pendingBoardCar &&
      this.s.player.pendingPoiId === null &&
      this.s.player.pendingFurnitureId === null &&
      this.s.player.pendingNpcId === null;

    if (playerStationary) {
      if (this.s.player.path.length === 0) {
        this.s.player.vx = 0;
        this.s.player.vy = 0;
        this.s.player.speed = 0;
        this.s.player.angularVelocity = 0;
        this.s.player.bodyLean = 0;
        this.s.player.lateralLean = 0;
        this.s.player.strideAmplitude = 0;
      }
      return;
    }

    const dynamicVehicles: Array<{ x: number; y: number; heading: number }> = [];
    if (!this.s.car.inCar) {
      const distToOwnCar = Math.hypot(this.s.player.x - this.s.car.x, this.s.player.y - this.s.car.y);
      if (distToOwnCar < 3.5 && !(this.s.player.pendingBoardCar && distToOwnCar < 1.5)) {
        dynamicVehicles.push({
          x: this.s.car.x,
          y: this.s.car.y,
          heading: this.s.car.heading,
        });
      }
    }
    for (const tv of this.s.trafficManager.getSnapshots()) {
      if (Math.abs(tv.x - this.s.player.x) < 3.5 && Math.abs(tv.y - this.s.player.y) < 3.5) {
        dynamicVehicles.push({ x: tv.x, y: tv.y, heading: tv.heading });
      }
    }

    const playerSpaceId = this.s.world.isInteriorTile(this.s.player.tileX, this.s.player.tileY)
      ? (this.s.world.getBuildingAt(this.s.player.tileX, this.s.player.tileY)?.id ?? null)
      : null;
    const finalInteractionWp =
      (this.s.player.pendingFurnitureId !== null || this.s.player.pendingPoiId !== null) &&
      this.s.player.path.length > 0
        ? this.s.player.path[this.s.player.path.length - 1]!
        : null;

    const dynamicPersons = this.s.npcManager.getCollidableNpcPositions(
      this.s.player.x,
      this.s.player.y,
      playerSpaceId,
      this.s.player.pendingNpcId,
      playerSpaceId !== null ? this.s.player.path : null,
      finalInteractionWp,
    );

    const res = stepPersonLocomotion(
      {
        x: this.s.player.x,
        y: this.s.player.y,
        state: currentLoc,
        desiredVx,
        desiredVy,
        accel: PLAYER_ACCEL,
        decel: PLAYER_DECEL,
        maxTurnRate: PLAYER_MAX_TURN_RATE,
        isSprinting,
        desiredFacingAngle: this.s.playerDesiredFacingAngle ?? undefined,
        lookTargetAngle: this.s.playerLookTargetAngle ?? undefined,
        getDesiredVelocity:
          !hasManualInput && hasPath
            ? (cx, cy, cSpeed, h) => {
                const finalWp = this.s.player.path[this.s.player.path.length - 1];
                const remainingDist = finalWp ? Math.hypot(finalWp.tx - cx, finalWp.ty - cy) : 0;
                const pathMaxSpeed =
                  isIndoors || remainingDist < 3.0 ? PLAYER_WALK_SPEED : PLAYER_JOG_SPEED;
                return computeWaypointDesiredVelocity(
                  cx,
                  cy,
                  this.s.player.path,
                  pathMaxSpeed,
                  PLAYER_DECEL,
                  cSpeed,
                  h,
                );
              }
            : undefined,
        resolveCollision: (nx, ny, vx, vy) =>
          resolvePersonWorldCollision(this.s.world, nx, ny, vx, vy, {
            brokenPropIds: this.s.brokenPropIds,
            dynamicVehicles,
            dynamicPersons,
            onAutoOpenDoor: (eKey) => {
              if (this.s.world.getEdgeByKey(eKey) === 'door_closed') {
                this.s.world.setEdgeByKey(eKey, 'door_open');
                this.s.openDoors.add(eKey);
                this.s.npcAutoCloseDoors.delete(eKey);
                doorOpened = true;
              } else if (this.s.npcAutoCloseDoors.has(eKey)) {
                this.s.npcAutoCloseDoors.delete(eKey);
                this.s.openDoors.add(eKey);
              }
            },
          }),
      },
      effectiveDt,
    );

    this.s.player.x = res.x;
    this.s.player.y = res.y;
    this.s.player.vx = res.state.vx;
    this.s.player.vy = res.state.vy;
    this.s.player.speed = res.state.speed;
    if (this.s.player.speed > 0.05) {
      this.s.player.posture = 'standing';
    }
    this.s.player.facingAngle = res.state.facingAngle;
    this.s.player.angularVelocity = res.state.angularVelocity;
    this.s.player.lookAngle = res.state.lookAngle;
    this.s.player.gait = res.state.gait;
    this.s.player.stridePhase = res.state.stridePhase;
    this.s.player.strideAmplitude = res.state.strideAmplitude;
    this.s.player.bodyLean = res.state.bodyLean;
    this.s.player.lateralLean = res.state.lateralLean;
    this.s.player.facingX = Math.cos(res.state.facingAngle);
    this.s.player.facingY = Math.sin(res.state.facingAngle);
    this.s.player.facingDir = vectorToFacingDirection(this.s.player.facingX, this.s.player.facingY);

    if (
      this.s.playerDesiredFacingAngle !== null &&
      Math.abs(wrapAngle(this.s.playerDesiredFacingAngle - this.s.player.facingAngle)) < 0.02
    ) {
      this.s.playerDesiredFacingAngle = null;
      this.s.playerLookTargetAngle = null;
    }

    if (res.arrived && this.s.player.path.length > 0) {
      this.s.player.path.shift();
      if (this.s.player.path.length === 0) {
        this.s.playerDesiredFacingAngle = null;
        this.s.playerLookTargetAngle = null;
      }
    }

    const nextDiscreteX = Math.round(this.s.player.x);
    const nextDiscreteY = Math.round(this.s.player.y);
    let tileChanged = false;

    if (nextDiscreteX !== prevTileX || nextDiscreteY !== prevTileY) {
      // Belt-and-suspenders door auto-open on discrete tile crossing
      const checkAndOpenDoor = (fx: number, fy: number, tx: number, ty: number) => {
        if (this.s.world.getEdgeBetween(fx, fy, tx, ty) === 'door_closed') {
          const doorKey = this.s.world.setEdgeBetween(fx, fy, tx, ty, 'door_open');
          if (doorKey) {
            this.s.openDoors.add(doorKey);
            this.s.npcAutoCloseDoors.delete(doorKey);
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

      this.s.player.tileX = nextDiscreteX;
      this.s.player.tileY = nextDiscreteY;
      this.s.player.stepsTaken += 1;
      gainSkillXp(this.s, 'fitness', 0.4);
      tileChanged = true;
    }

    const angleChanged =
      Math.abs(wrapAngle(this.s.player.facingAngle - this.s.lastVisibilityFacingAngle)) > 0.12;
    if (tileChanged || doorOpened || angleChanged) {
      this.s.lastVisibilityFacingAngle = this.s.player.facingAngle;
      recomputeVisibility(this.s);
    }

    if (tileChanged) {
      this.s.npcManager.syncNearbyResidents(
        this.s.world,
        this.s.player.tileX,
        this.s.player.tileY,
        this.s.clock.hour + this.s.clock.minute / 60,
        { day: this.s.clock.day, weather: this.s.weather },
      );
    }

    if (this.s.player.path.length === 0) {
      if (this.s.player.pendingBoardCar) {
        this.s.player.pendingBoardCar = false;
        boardCarNow(this.s);
      } else if (this.s.player.pendingPoiId) {
        const pendingId = this.s.player.pendingPoiId;
        this.s.player.pendingPoiId = null;
        const poi = this.s.world.getPoiById(pendingId);
        if (poi) {
          this.startPoiAction(poi);
        }
      } else if (this.s.player.pendingFurnitureId) {
        const pendingId = this.s.player.pendingFurnitureId;
        this.s.player.pendingFurnitureId = null;
        const furniture = this.s.world.getFurnitureById(pendingId);
        if (furniture) {
          this.startFurnitureAction(furniture);
        }
      } else if (this.s.player.pendingNpcId) {
        const pendingId = this.s.player.pendingNpcId;
        this.s.player.pendingNpcId = null;
        const entry = this.s.npcManager.getNpcById(pendingId);
        if (entry && entry.npc.activity !== 'at_home') {
          const dist =
            Math.abs(this.s.player.tileX - entry.npc.tileX) +
            Math.abs(this.s.player.tileY - entry.npc.tileY);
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
    const needs = this.s.player.needs;
    const energyMult = this.s.car.inCar
      ? 0
      : getGaitEnergyMultiplier(this.s.player.gait) *
        getFitnessEnergyDrainMultiplier(this.s.skills.fitness.level);
    const isResting =
      this.s.player.activeAction?.kind === 'home' || this.s.player.activeAction?.kind === 'bed';

    needs.hunger = clampNeed(needs.hunger - BASE_HUNGER_DECAY_PER_HOUR * deltaHours);

    if (!isResting) {
      const buffDrainMult =
        this.s.morningBuffMinutesRemaining > 0 ? MORNING_BUFF_ENERGY_DRAIN_MULTIPLIER : 1.0;
      const energyRate = BASE_ENERGY_DECAY_PER_HOUR + WALKING_ENERGY_EXTRA_PER_HOUR * energyMult;
      needs.energy = clampNeed(needs.energy - energyRate * buffDrainMult * deltaHours);
    }

    if (needs.hunger <= 0) {
      needs.health = clampNeed(needs.health - STARVATION_HEALTH_DECAY_PER_HOUR * deltaHours);
    }
    if (needs.energy <= 0) {
      needs.health = clampNeed(needs.health - EXHAUSTION_HEALTH_DECAY_PER_HOUR * deltaHours);
    }
  }

  private isInsideLockedHome(): boolean {
    if (this.s.player.currentBuildingId === null || this.s.lockedDoors.size === 0) {
      return false;
    }
    const home = this.s.world.getFixedWorldData().buildings.find((b) => b.kind === 'player_home');
    if (!home || this.s.player.currentBuildingId !== home.id) {
      return false;
    }
    // Check if the front door of player_home is currently locked
    const frontEdgeKey = getEdgeKeyBetween(
      home.doorTile.tx,
      home.doorTile.ty,
      home.doorTile.tx,
      home.doorTile.ty - 1,
    );
    return frontEdgeKey !== null && this.s.lockedDoors.has(frontEdgeKey);
  }

  private triggerHospitalRescue(cause: CollapseCause): void {
    const fixed = this.s.world.getFixedWorldData();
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
    const extraHours = 4 + (hashSeed(`${this.s.world.seed}:rescue:${this.s.clock.day}:${this.s.clock.hour}`) % 3);
    this.s.clock = advanceClock(this.s.clock, extraHours * 60);
    this.s.weather = stepWeather(this.s.world.seed, this.s.weather, this.s.clock.elapsedMinutes);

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
    if (this.s.car.inCar) {
      this.s.car.inCar = false;
      this.s.car.speed = 0;
      this.s.car.vx = 0;
      this.s.car.vy = 0;
    }
    this.s.activeEvent = null;
    this.s.activeMenu = null;
    this.s.activeShopKind = null;
    this.s.activeNotice = null;
    this.s.player.path = [];
    this.s.player.pendingPoiId = null;
    this.s.player.pendingFurnitureId = null;
    this.s.player.pendingNpcId = null;
    this.s.player.pendingBoardCar = false;
    this.s.player.activeAction = null;
    this.s.player.insidePoiId = null;
    this.s.player.vx = 0;
    this.s.player.vy = 0;
    this.s.player.speed = 0;
    this.s.player.gait = 'idle';
    this.s.player.posture = 'lying';
    this.s.player.consciousness = 'hospital_recovery';
    this.s.player.x = bedTx;
    this.s.player.y = bedTy;
    this.s.player.tileX = bedTx;
    this.s.player.tileY = bedTy;
    this.s.player.facingAngle = Math.PI / 2;
    this.s.player.lookAngle = Math.PI / 2;
    this.s.player.facingX = 0;
    this.s.player.facingY = 1;
    this.s.player.facingDir = 'SW';
    this.s.player.currentBuildingId = clinic.id;
    this.s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.s.vehicleInput = createNeutralVehicleInput();

    // Stabilize vitals, treat all injuries, and cure cold (INV-BIZ-11)
    const hadInjuries = this.s.player.injuries.length > 0;
    this.s.player.injuries = [];
    this.s.player.limpFactor = 0;
    this.s.player.hasCold = false;
    this.s.coldMinutesRemaining = 0;
    this.s.player.needs.health = 42;
    this.s.player.needs.energy = Math.max(this.s.player.needs.energy, 35);
    this.s.player.needs.hunger = Math.max(this.s.player.needs.hunger, 30);

    // Symbolic fee (or free public care if out of money — zero soft-lock)
    const feeCharged =
      this.s.player.needs.money >= HOSPITAL_FEE
        ? HOSPITAL_FEE
        : Math.max(0, Math.floor(this.s.player.needs.money));
    if (feeCharged > 0) {
      this.s.player.needs.money = Math.max(0, this.s.player.needs.money - feeCharged);
    }

    const doctorName = pickDoctorName(this.s.world.seed, this.s.clock.day);
    this.s.lastHospitalCollapseCause = cause;
    this.s.hospitalBedsideTile = { tx: bedsideTx, ty: bedsideTy };
    this.s.hospitalDoctor = {
      id: HOSPITAL_DOCTOR_NPC_ID,
      name: doctorName,
      x: doctorTx,
      y: doctorTy,
      facingAngle: Math.atan2(bedTy - doctorTy, bedTx - doctorTx),
      appearance: { ...DOCTOR_APPEARANCE },
    };

    // Light up the clinic room and update visibility
    this.s.litRooms.add(`${clinic.id}:clinic_room`);
    recomputeVisibility(this.s);

    this.s.activeDialogue = createHospitalDoctorDialogue(doctorName, cause, feeCharged, hadInjuries);
    pushLog(this.s, 
      `Você desmaiou e foi socorrido por moradores até o Hospital Saúde Vital (${doctorName} cuidou de você).`,
    );
  }

  private checkPermadeath(allowHospitalRescue = true): void {
    if (this.s.status === 'dead') {
      return;
    }

    if (this.s.clock.ageYears >= MAX_AGE_YEARS) {
      this.triggerPermadeath('old_age');
      return;
    }

    const health = this.s.player.needs.health;
    if (health > FAINT_HEALTH_THRESHOLD) {
      return;
    }

    const hasBleeding = this.s.player.injuries.some((i) => i.kind === 'bleeding' && !i.treated);
    const hasInjuries = this.s.player.injuries.length > 0;
    const collapseCause: CollapseCause =
      hasBleeding
        ? 'bleeding'
        : this.s.player.needs.hunger <= 0
          ? 'starvation'
          : this.s.player.needs.energy <= 0
            ? 'exhaustion'
            : hasInjuries
              ? 'combat_injury'
              : 'health_failure';

    if (
      allowHospitalRescue &&
      this.s.player.consciousness === 'awake' &&
      !this.isInsideLockedHome() &&
      this.s.npcManager.hasNearbyConsciousNpc(
        this.s.player.x,
        this.s.player.y,
        HOSPITAL_RESCUE_NPC_RADIUS,
        true,
      )
    ) {
      this.triggerHospitalRescue(collapseCause);
      return;
    }

    if (health <= 0) {
      const deathCause: DeathCause =
        this.s.lastHealthLossSource === 'car_crash'
          ? 'car_crash'
          : this.s.player.needs.hunger <= 0
            ? 'starvation'
            : this.s.player.needs.energy <= 0
              ? 'exhaustion'
              : hasInjuries
                ? 'npc_attack'
                : 'health_failure';
      this.triggerPermadeath(deathCause);
    }
  }

  private triggerPermadeath(cause: DeathCause): void {
    if (this.s.status === 'dead') {
      return;
    }
    this.s.status = 'dead';
    this.s.activeEvent = null;
    this.s.activeDialogue = null;
    this.s.activeMenu = null;
    this.s.activeShopKind = null;
    this.s.activeNotice = null;
    this.s.player.path = [];
    this.s.player.pendingPoiId = null;
    this.s.player.pendingFurnitureId = null;
    this.s.player.activeAction = null;
    this.s.player.vx = 0;
    this.s.player.vy = 0;
    this.s.player.speed = 0;
    this.s.car.vx = 0;
    this.s.car.vy = 0;
    this.s.car.speed = 0;
    this.s.playerMoveInput = { dx: 0, dy: 0, sprint: false };
    this.s.vehicleInput = createNeutralVehicleInput();
    this.s.summary = {
      seed: this.s.world.seed,
      daysLived: this.s.clock.day,
      finalAge: this.s.clock.ageYears,
      finalMoney: Math.round(this.s.player.needs.money),
      stepsTaken: this.s.player.stepsTaken,
      causeOfDeath: cause,
      appearance: { ...this.s.basePlayerAppearance },
    };
    pushLog(this.s, 'Fim da vida. Sua história foi registrada.');
  }


  /**
   * Deterministically fast-forwards an active sleep ('bed' | 'home') or 'work' activity
   * via bounded deterministic step() increments (<= 2 game minutes per step, clamped to remaining minutes)
   * until the activity completes or is interrupted (critical need, random event, death, or step cap).
   */
  public fastForwardActiveAction(): ActivityTransitionResult | null {
    const action = this.s.player.activeAction;
    if (
      this.s.status === 'dead' ||
      this.s.activeDialogue !== null ||
      this.s.activeEvent !== null ||
      !action ||
      (action.kind !== 'bed' && action.kind !== 'home' && action.kind !== 'work')
    ) {
      return null;
    }

    const actionKind = action.kind;
    const poiName = action.poiName;
    const startElapsed = this.s.clock.elapsedMinutes;
    const startTime = formatClockTime(this.s.clock);
    const startDay = this.s.clock.day;
    const startMoney = this.s.player.needs.money;
    const startEnergy = this.s.player.needs.energy;
    const startHunger = this.s.player.needs.hunger;
    const startHealth = this.s.player.needs.health;

    const wasWorkCritical = actionKind === 'work' && this.isPlayerCritical();
    const wasSleepCritical =
      (actionKind === 'bed' || actionKind === 'home') &&
      (this.s.player.needs.hunger <= CRITICAL_NEED_THRESHOLD ||
        this.s.player.needs.health <= CRITICAL_NEED_THRESHOLD);

    const savedSpeed = this.s.speed;
    let outcome: ActivityTransitionResult['outcome'] = 'completed';
    const isDead = (): boolean => this.s.status === 'dead';
    const MAX_STEPS = 4000;
    const TARGET_GAME_MINUTES_PER_STEP = 2.0;

    try {
      for (let i = 0; i < MAX_STEPS; i += 1) {
        if (isDead()) {
          outcome = 'interrupted_death';
          break;
        }
        if (this.s.activeEvent !== null) {
          outcome = 'interrupted_event';
          break;
        }
        const currentAction = this.s.player.activeAction;
        if (currentAction === null) {
          outcome = 'completed';
          break;
        }

        // Check for critical interruption during activity
        if (actionKind === 'work' && !wasWorkCritical && this.isPlayerCritical()) {
          this.cancelAction();
          pushLog(this.s, 'Trabalho interrompido: um estado entrou em nível crítico!');
          outcome = 'interrupted_critical';
          break;
        }
        if (
          (actionKind === 'bed' || actionKind === 'home') &&
          !wasSleepCritical &&
          (this.s.player.needs.hunger <= CRITICAL_NEED_THRESHOLD ||
            this.s.player.needs.health <= CRITICAL_NEED_THRESHOLD)
        ) {
          this.cancelAction();
          pushLog(this.s, 'Você acordou: fome ou saúde entrou em nível crítico!');
          outcome = 'interrupted_critical';
          break;
        }

        const workMult = this.getWorkTimeMultiplier();
        const stepSpeed: GameSpeed = workMult > 1 ? 2 : 20;
        this.s.speed = stepSpeed;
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

        this.fastForwardStepIndex = i;
        this.step(stepDt);
      }

      // Re-check terminal state after final step
      if (isDead()) {
        outcome = 'interrupted_death';
      } else if (this.s.activeEvent !== null) {
        outcome = 'interrupted_event';
      } else if (this.s.player.activeAction !== null && outcome === 'completed') {
        outcome = 'interrupted_timeout';
      }

      // Rehydrate 2-layer Living City schedules when waking up from a multi-hour shift/sleep
      const elapsedJump = Math.max(0, this.s.clock.elapsedMinutes - startElapsed);
      if (this.s.status === 'alive' && elapsedJump >= 30) {
        this.s.npcManager.syncNearbyResidents(
          this.s.world,
          this.s.player.tileX,
          this.s.player.tileY,
          this.s.clock.hour + this.s.clock.minute / 60,
          { day: this.s.clock.day, weather: this.s.weather, rehydrateForTimeJump: true },
        );
      }
    } finally {
      this.fastForwardStepIndex = null;
      this.s.speed = savedSpeed;
    }

    return {
      actionKind,
      poiName,
      outcome,
      elapsedGameMinutes: Math.max(0, this.s.clock.elapsedMinutes - startElapsed),
      startTime,
      endTime: formatClockTime(this.s.clock),
      startDay,
      endDay: this.s.clock.day,
      moneyDelta: Math.round(this.s.player.needs.money - startMoney),
      energyDelta: Math.round(this.s.player.needs.energy - startEnergy),
      hungerDelta: Math.round(this.s.player.needs.hunger - startHunger),
      healthDelta: Math.round(this.s.player.needs.health - startHealth),
    };
  }

  /**
   * Testing helper to inspect or verify edge conditions without leaking mutable internals.
   */
  public getNeeds(): Readonly<Needs> {
    return { ...this.s.player.needs };
  }
}
