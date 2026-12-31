import {
  GameClock,
  GameSpeed,
  formatClockTime,
} from '../clock/clock.js';
import { PlayerAppearance } from '../entities/appearance.js';
import {
  ActionKind,
  ActiveFoodMenu,
  ActiveNotice,
  BrokenPropRecord,
  CarState,
  CargoJoltEvent,
  CollisionFeedbackEvent,
  FineStatusTier,
  LifeStatus,
  LifeSummary,
  LogEntry,
  MinimapMarker,
  PlayerState,
  VehicleControlInput,
  WorldFeedbackEvent,
  WorldFeedbackKind,
  WorldInteractionOption,
} from '../entities/types.js';
import {
  FINE_CREDIT_BLOCK_THRESHOLD,
  FINE_ENFORCEMENT_THRESHOLD,
} from '../events/randomEvents.js';
import { ActiveRandomEvent, PendingFollowUpEvent } from '../events/types.js';
import { CollapseCause, HospitalDoctorSnapshot } from '../health/hospital.js';
import { FOOD_CATALOG, FoodItemId, InventorySlot, ShopKind } from '../inventory/items.js';
import { ActiveDialogue, DialogueContext, DialogueTopic } from '../npcs/dialogue.js';
import { NpcManager } from '../npcs/npcManager.js';
import { NpcRelationshipMemory } from '../npcs/relationships.js';
import { ActiveDelivery, DailyObjective, DeliveryContract } from '../progression/contracts.js';
import { LifeMilestoneState, LifeProgressStats } from '../progression/milestones.js';
import { CareerTrackId, PlayerSkills } from '../progression/skills.js';
import { HomeUpgradeId, VehicleTierId } from '../progression/upgrades.js';
import { TrafficManager } from '../traffic/trafficManager.js';
import {
  VISION_RADIUS_INDOOR,
  VISION_RADIUS_OUTDOOR,
  computeVisibleTiles,
} from '../vision/visibility.js';
import { WeatherState } from '../weather/weatherSystem.js';
import { WorldMap } from '../world/chunkGenerator.js';
import { getCityContainingTile } from '../world/fixedWorld.js';
import { PLAYER_HOME_ID } from '../world/houseBlueprint.js';
import { TileCoord, getEdgeKeyBetween, parseEdgeKey } from '../world/types.js';

export const MAX_STEP_DT_SECONDS = 0.25;
export const MAX_PHYSICS_SLICE_DT = 0.25;
export const WALK_TILES_PER_REAL_SECOND = 4.2;

export const MARKET_MEAL_COST = 15;
export const WORK_SHIFT_PAY = 35;
export const CRITICAL_NEED_THRESHOLD = 25;
export const WORK_TIME_MULTIPLIER = 20;
export const MAX_COMBINED_WORK_SPEED = 40;

export const MAX_LOG_ENTRIES = 12;
export const MAX_FRIDGE_ITEMS = 99;
export const MORNING_BUFF_DURATION_MINUTES = 360; // 6 game hours
export const MORNING_BUFF_XP_MULTIPLIER = 1.15;
export const MORNING_BUFF_ENERGY_DRAIN_MULTIPLIER = 0.8;

export interface CreateEngineOptions {
  seed: string;
  enableRandomEvents?: boolean;
  randomEventChance?: number;
  everydayEventChance?: number;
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

export interface EngineMutableState {
  readonly world: WorldMap;
  readonly npcManager: NpcManager;
  readonly trafficManager: TrafficManager;
  readonly seedHash: number;
  readonly enableRandomEvents: boolean;
  readonly randomEventChance: number;
  readonly everydayEventChance: number;
  readonly staticMinimapMarkers: ReadonlyArray<MinimapMarker>;
  status: LifeStatus;
  speed: GameSpeed;
  clock: GameClock;
  weather: WeatherState;
  basePlayerAppearance: PlayerAppearance;
  player: PlayerState;
  car: CarState;
  visibleTiles: Set<string>;
  exploredTiles: Set<string>;
  exploredTilesDirty: boolean;
  cachedExploredTiles: string[];
  openDoors: Set<string>;
  /** Transient NPC-opened door auto-close timers (seconds remaining; NEVER persisted in save) */
  npcAutoCloseDoors: Map<string, number>;
  lockedDoors: Set<string>;
  openWindows: Set<string>;
  closedCurtains: Set<string>;
  litRooms: Set<string>;
  activeAppliances: Set<string>;
  headlightsManualOverride: boolean;
  worldFeedbackEvents: WorldFeedbackEvent[];
  nextFeedbackId: number;
  carFuel: number;
  carHealth: number;
  carCollisionCooldown: number;
  brokenProps: Map<string, BrokenPropRecord>;
  brokenPropIds: Set<string>;
  collisionEvents: CollisionFeedbackEvent[];
  nextCollisionEventId: number;
  crashDazeTimer: number;
  unpaidFines: number;
  fineOverdueDays: number;
  lastFineInterestDay: number;
  lastFineEnforcementMinute: number;
  skills: PlayerSkills;
  careerTrack: CareerTrackId;
  dailyObjectivesDay: number;
  dailyObjectives: DailyObjective[];
  availableDeliveries: DeliveryContract[];
  activeDelivery: ActiveDelivery | null;
  lastCargoJolt: CargoJoltEvent | null;
  nextCargoJoltSeq: number;
  completedDeliveryIds: Set<string>;
  lastReadBookDay: Partial<Record<FoodItemId, number>>;
  vehicleTierId: VehicleTierId;
  ownedVehicleTiers: VehicleTierId[];
  homeUpgrades: HomeUpgradeId[];
  hasCarInsurance: boolean;
  lastSpeedingFineMinute: number;
  unbuckledWarnCooldown: number;
  simElapsedSec: number;
  lastHealthLossSource: 'car_crash' | 'other';
  devInfiniteFuel: boolean;
  searchedContainers: Set<string>;
  carTrunkStock: InventorySlot[];
  inventoryItems: InventorySlot[];
  fridgeStock: InventorySlot[];
  activeMenu: ActiveFoodMenu | null;
  activeShopKind: ShopKind | null;
  activeNotice: ActiveNotice | null;
  interactionCounter: number;
  lastAtmBonusDay: number;
  coldMinutesRemaining: number;
  lastLivingCostDay: number;
  morningBuffMinutesRemaining: number;
  morningBuffChecklist: { slept: boolean; breakfast: boolean; coffee: boolean };
  activeDialogue: ActiveDialogue | null;
  hospitalDoctor: HospitalDoctorSnapshot | null;
  lastHospitalCollapseCause: CollapseCause | null;
  hospitalBedsideTile: TileCoord | null;
  dialogueContext: DialogueContext | null;
  dialogueUsedTopics: Set<DialogueTopic>;
  dialogueCounter: number;
  npcMemories: Map<string, NpcRelationshipMemory>;
  relationshipsDirty: boolean;
  relationshipsRevision: number;
  cachedSortedRelationships: NpcRelationshipMemory[];
  cachedMilestonesKey: string;
  cachedMilestones: LifeMilestoneState[];
  cachedNearbyInteractionsKey: string;
  cachedNearbyInteractions: WorldInteractionOption[];
  lifeProgressStats: LifeProgressStats;
  unlockedMilestoneDays: Record<string, number>;
  activeEvent: ActiveRandomEvent | null;
  pendingFollowUps: PendingFollowUpEvent[];
  eventRollCounter: number;
  nextEventCheckMinute: number;
  summary: LifeSummary | null;
  logs: LogEntry[];
  nextLogId: number;
  vehicleInput: VehicleControlInput;
  playerMoveInput: { dx: number; dy: number; sprint: boolean };
  playerDesiredFacingAngle: number | null;
  playerLookTargetAngle: number | null;
  lastVisibilityFacingAngle: number;
}

export function clampNeed(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, value));
}

export function formatBrInteger(value: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? '-' : '';
  const digits = Math.abs(rounded).toString();
  return `${sign}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

export function sanitizeInventorySlots(raw: unknown, maxTotal: number): InventorySlot[] {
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

export function addItemToSlots(slots: InventorySlot[], itemId: FoodItemId, qty: number): void {
  const existing = slots.find((s) => s.itemId === itemId);
  if (existing) {
    existing.quantity += qty;
  } else {
    slots.push({ itemId, quantity: qty });
  }
}

export function removeItemFromSlots(slots: InventorySlot[], itemId: FoodItemId, qty: number): void {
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

export function pushLog(s: EngineMutableState, message: string): void {
  s.logs.push({
    id: s.nextLogId,
    day: s.clock.day,
    time: formatClockTime(s.clock),
    message,
  });
  s.nextLogId += 1;
  if (s.logs.length > MAX_LOG_ENTRIES) {
    s.logs.shift();
  }
}

export function emitWorldFeedback(
  s: EngineMutableState,
  kind: WorldFeedbackKind,
  icon: string,
  label: string,
  x = s.player.x,
  y = s.player.y,
  ttl = 1.8,
): void {
  const text = label ? `${icon} ${label}` : icon;
  s.worldFeedbackEvents.push({
    id: s.nextFeedbackId++,
    kind,
    icon,
    label,
    text,
    x,
    y,
    ttl,
    maxTtl: ttl,
  });
  if (s.worldFeedbackEvents.length > 16) {
    s.worldFeedbackEvents.shift();
  }
}

export function computeFineStatusTier(s: EngineMutableState): FineStatusTier {
  if (s.unpaidFines <= 0) {
    return 'regular';
  }
  if (s.unpaidFines >= FINE_CREDIT_BLOCK_THRESHOLD) {
    return 'bloqueio';
  }
  if (s.fineOverdueDays >= 3 || s.unpaidFines >= FINE_ENFORCEMENT_THRESHOLD) {
    return 'atrasada';
  }
  return 'pendente';
}

export function isPlayerHomeEdge(s: EngineMutableState, eKey: string): boolean {
  const parsed = parseEdgeKey(eKey);
  if (!parsed) {
    return false;
  }
  const { tx, ty, side } = parsed;
  const ox = side === 'west' ? tx - 1 : tx;
  const oy = side === 'north' ? ty - 1 : ty;
  return (
    s.world.getBuildingAt(tx, ty)?.id === PLAYER_HOME_ID ||
    s.world.getBuildingAt(ox, oy)?.id === PLAYER_HOME_ID
  );
}

export function isDuskOrNight(s: EngineMutableState): boolean {
  return s.clock.hour >= 18 || s.clock.hour < 6;
}

export function computeMinimapMarkers(world: WorldMap): MinimapMarker[] {
  const fixed = world.getFixedWorldData();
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

export function recomputeVisibility(s: EngineMutableState): void {
  const building = s.world.getBuildingAt(s.player.tileX, s.player.tileY);
  s.player.currentBuildingId = building?.id ?? null;

  if (
    s.player.currentBuildingId !== null &&
    !s.lifeProgressStats.visitedBuildingIds.includes(s.player.currentBuildingId) &&
    s.lifeProgressStats.visitedBuildingIds.length < 64
  ) {
    s.lifeProgressStats.visitedBuildingIds.push(s.player.currentBuildingId);
  }

  const containingCity = getCityContainingTile(s.player.tileX, s.player.tileY);
  if (
    containingCity &&
    !s.lifeProgressStats.visitedCityIds.includes(containingCity.id)
  ) {
    s.lifeProgressStats.visitedCityIds.push(containingCity.id);
  }

  const radius = s.player.currentBuildingId ? VISION_RADIUS_INDOOR : VISION_RADIUS_OUTDOOR;

  s.visibleTiles = computeVisibleTiles({
    origin: { tx: s.player.tileX, ty: s.player.tileY },
    facingX: s.player.facingX,
    facingY: s.player.facingY,
    radius,
    getEdgeBetween: (fx, fy, tx, ty) => s.world.getEdgeBetween(fx, fy, tx, ty),
    isCurtainClosed: (fx, fy, tx, ty) => {
      const eKey = getEdgeKeyBetween(fx, fy, tx, ty);
      return eKey !== null && s.closedCurtains.has(eKey);
    },
  });

  for (const key of s.visibleTiles) {
    if (s.exploredTiles.has(key)) {
      continue;
    }
    const [sx, sy] = key.split(',');
    const tx = Number(sx);
    const ty = Number(sy);
    if (s.world.isInteriorTile(tx, ty)) {
      s.exploredTiles.add(key);
      s.exploredTilesDirty = true;
    }
  }
}

export function markMorningChecklistStep(
  s: EngineMutableState,
  step: 'slept' | 'breakfast' | 'coffee',
): boolean {
  if (s.status === 'dead') {
    return false;
  }
  s.morningBuffChecklist[step] = true;
  if (
    s.morningBuffChecklist.slept &&
    s.morningBuffChecklist.breakfast &&
    s.morningBuffChecklist.coffee
  ) {
    s.morningBuffMinutesRemaining = MORNING_BUFF_DURATION_MINUTES;
    s.morningBuffChecklist.slept = false;
    s.morningBuffChecklist.breakfast = false;
    s.morningBuffChecklist.coffee = false;
    emitWorldFeedback(s, 'info', '☀', 'Bem Preparado (+15% XP)', s.player.x, s.player.y, 2.2);
    pushLog(
      s,
      'Rotina matinal completa: Bem Preparado (+15% XP e -20% gasto de energia por 6h).',
    );
    return true;
  }
  return false;
}
