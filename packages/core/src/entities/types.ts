import { GameClock, GameSpeed } from '../clock/clock.js';
import { ActiveRandomEvent } from '../events/types.js';
import { InventorySlot, ShopKind } from '../inventory/items.js';
import { ActiveDialogue } from '../npcs/dialogue.js';
import { NpcSnapshot } from '../npcs/npcManager.js';
import { FacingDirection } from '../vision/visibility.js';
import { WeatherState } from '../weather/weatherSystem.js';
import { CityId, EdgeSide, PoiKind, TileCoord } from '../world/types.js';

export interface Needs {
  /** [0, 100] */
  health: number;
  /** [0, 100] */
  energy: number;
  /** [0, 100] (100 = satiated, 0 = starving) */
  hunger: number;
  /** Non-negative currency */
  money: number;
}

export type LifeStatus = 'alive' | 'dead';

export type DeathCause = 'starvation' | 'exhaustion' | 'old_age' | 'health_failure' | 'npc_attack';

export interface LifeSummary {
  seed: string;
  daysLived: number;
  finalAge: number;
  finalMoney: number;
  stepsTaken: number;
  causeOfDeath: DeathCause;
}

export type ActionKind = PoiKind | 'bed' | 'fridge';

export interface ActiveAction {
  kind: ActionKind;
  poiId: string;
  poiName: string;
  remainingMinutes: number;
  totalMinutes: number;
}

export type ActiveMenuKind = ShopKind | 'fridge' | 'car_trunk';

export interface ActiveFoodMenu {
  kind: ActiveMenuKind;
  title: string;
  shopKind?: ShopKind;
}

export interface ActiveNotice {
  title: string;
  lines: string[];
}

export type WorldInteractionKind =
  | 'door_toggle'
  | 'door_lock'
  | 'door_knock'
  | 'window_toggle'
  | 'curtain_toggle'
  | 'light_toggle'
  | 'appliance_use'
  | 'container_search'
  | 'shop_open'
  | 'car_trunk'
  | 'car_refuel'
  | 'car_emergency_fuel'
  | 'bench_rest'
  | 'water_drink'
  | 'notice_read'
  | 'vending_buy'
  | 'atm_use'
  | 'bus_travel'
  | 'fridge_open'
  | 'bed_rest'
  | 'work_shift';

export interface WorldInteractionOption {
  id: string;
  kind: WorldInteractionKind;
  label: string;
  icon: string;
  targetTx: number;
  targetTy: number;
  edgeSide?: EdgeSide;
  priority: number;
  disabled?: boolean;
  detail?: string;
  shopKind?: ShopKind;
  noticeTitle?: string;
  noticeLines?: string[];
}

export interface InventorySnapshot {
  money: number;
  items: InventorySlot[];
  totalItems: number;
  maxItems: number;
}

export interface PlayerState {
  /** Continuous tile coordinates for smooth isometric interpolation */
  x: number;
  y: number;
  /** Discrete current tile coordinates */
  tileX: number;
  tileY: number;
  /** Normalized facing direction vector for Project Zomboid vision cone */
  facingX: number;
  facingY: number;
  facingDir: FacingDirection;
  /** Non-null when standing inside a multi-tile building with interior view */
  currentBuildingId: string | null;
  /** Non-null when inside a commercial building without interior view (work/market) */
  insidePoiId: string | null;
  path: TileCoord[];
  pendingPoiId: string | null;
  pendingFurnitureId: string | null;
  pendingNpcId: string | null;
  pendingBoardCar: boolean;
  activeAction: ActiveAction | null;
  needs: Needs;
  stepsTaken: number;
}

export interface CarState {
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  facingDir: FacingDirection;
  inCar: boolean;
}

export interface VisibilitySnapshot {
  /** Tile keys ("tx,ty") currently inside player's line-of-sight cone or near aura */
  visibleTiles: string[];
  /** Interior tile keys ("tx,ty") previously seen by the player (memory fog-of-war) */
  exploredTiles: string[];
  /** Building id the player is currently inside, or null when outdoors */
  currentBuildingId: string | null;
}

export interface MinimapMarker {
  kind: 'home' | 'work';
  label: string;
  tx: number;
  ty: number;
}

export interface MinimapSnapshot {
  playerX: number;
  playerY: number;
  facingX: number;
  facingY: number;
  markers: MinimapMarker[];
}

export interface LogEntry {
  id: number;
  day: number;
  time: string;
  message: string;
}

export interface GameSnapshot {
  seed: string;
  status: LifeStatus;
  speed: GameSpeed;
  workTimeAccelerated: boolean;
  clock: GameClock;
  player: PlayerState;
  car: CarState;
  inventory: InventorySnapshot;
  fridgeStock: InventorySlot[];
  activeMenu: ActiveFoodMenu | null;
  visibility: VisibilitySnapshot;
  minimap: MinimapSnapshot;
  npcs: NpcSnapshot[];
  activeDialogue: ActiveDialogue | null;
  activeEvent: ActiveRandomEvent | null;
  summary: LifeSummary | null;
  logs: ReadonlyArray<LogEntry>;
  // M4 World State & Context Interactions
  openDoors: string[];
  lockedDoors: string[];
  openWindows: string[];
  closedCurtains: string[];
  litRooms: string[];
  carFuel: number;
  searchedContainers: string[];
  carTrunkStock: InventorySlot[];
  currentCityId: CityId;
  nearbyInteractions: WorldInteractionOption[];
  activeShopKind: ShopKind | null;
  activeNotice: ActiveNotice | null;
  // M5 Weather
  weather: WeatherState;
}
