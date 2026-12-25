import { GameSpeed } from '../clock/clock.js';
import { PlayerAppearance } from '../entities/appearance.js';
import { LifeStatus, LifeSummary, LogEntry, Needs, PlayerPosture } from '../entities/types.js';
import { BodyInjury } from '../health/injuries.js';
import { FoodItemId, InventorySlot } from '../inventory/items.js';
import { NpcRelationshipMemory } from '../npcs/relationships.js';
import { CarDamageZones } from '../physics/carCondition.js';
import { LifeProgressStats } from '../progression/milestones.js';
import { ActiveDelivery, DailyObjective } from '../progression/contracts.js';
import { CareerTrackId, PlayerSkills } from '../progression/skills.js';
import { HomeUpgradeId, VehicleTierId } from '../progression/upgrades.js';
import { WeatherState } from '../weather/weatherSystem.js';
import { BrokenPropRecord } from '../entities/types.js';
import { PendingFollowUpEvent } from '../events/types.js';

export const SAVE_SCHEMA_VERSION = 1;

export interface SavedLifeState {
  schemaVersion: number;
  seed: string;
  status: LifeStatus;
  speed: GameSpeed;
  elapsedMinutes: number;
  tileX: number;
  tileY: number;
  playerX?: number;
  playerY?: number;
  playerFacingAngle?: number;
  facingX?: number;
  facingY?: number;
  playerAppearance?: PlayerAppearance;
  equippedWeaponId?: FoodItemId | null;
  injuries?: BodyInjury[];
  wetness?: number;
  hasCold?: boolean;
  coldMinutesRemaining?: number;
  lastLivingCostDay?: number;
  needs: Needs;
  stepsTaken: number;
  eventRollCounter?: number;
  nextEventCheckMinute?: number;
  pendingFollowUps?: PendingFollowUpEvent[];
  exploredTiles?: string[];
  openDoors?: string[];
  lockedDoors?: string[];
  openWindows?: string[];
  closedCurtains?: string[];
  litRooms?: string[];
  carFuel?: number;
  carHealth?: number;
  carDamageZones?: CarDamageZones;
  carSeatbeltFastened?: boolean;
  brokenProps?: BrokenPropRecord[];
  unpaidFines?: number;
  fineOverdueDays?: number;
  lastFineInterestDay?: number;
  devInfiniteFuel?: boolean;
  lastAtmBonusDay?: number;
  consciousness?: 'awake' | 'hospital_recovery';
  posture?: PlayerPosture;
  lastReadBookDay?: Partial<Record<FoodItemId, number>>;
  searchedContainers?: string[];
  carTrunkStock?: InventorySlot[];
  inventoryItems?: InventorySlot[];
  fridgeStock?: InventorySlot[];
  carTileX?: number;
  carTileY?: number;
  carX?: number;
  carY?: number;
  carHeading?: number;
  inCar?: boolean;
  carHeadlightsOn?: boolean;
  activeAppliances?: string[];
  npcMemories?: NpcRelationshipMemory[];
  lifeProgressStats?: LifeProgressStats;
  unlockedMilestones?: Record<string, number>;
  skills?: PlayerSkills;
  careerTrack?: CareerTrackId;
  dailyObjectives?: DailyObjective[];
  activeDelivery?: ActiveDelivery | null;
  completedDeliveryIds?: string[];
  vehicleTierId?: VehicleTierId;
  ownedVehicleTiers?: VehicleTierId[];
  homeUpgrades?: HomeUpgradeId[];
  hasCarInsurance?: boolean;
  morningBuffMinutesRemaining?: number;
  morningBuffChecklist?: { slept?: boolean; breakfast?: boolean; coffee?: boolean };
  weather?: WeatherState;
  summary: LifeSummary | null;
  logs: LogEntry[];
}

/**
 * Decoupled persistence contract (INV-ARCH-03).
 * V1 uses browser local storage; future versions can plug in Vercel API + Neon.
 */
export interface StorageAdapter {
  loadCurrentLife(): Promise<SavedLifeState | null>;
  saveCurrentLife(state: SavedLifeState): Promise<void>;
  clearCurrentLife(): Promise<void>;
  loadMemorial(): Promise<LifeSummary[]>;
  appendMemorial(summary: LifeSummary): Promise<void>;
}
