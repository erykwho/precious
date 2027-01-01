import { GameClock, GameSpeed } from '../clock/clock.js';
import { ActiveRandomEvent } from '../events/types.js';
import { HospitalDoctorSnapshot, PlayerConsciousness } from '../health/hospital.js';
import { BodyInjury } from '../health/injuries.js';
import { FoodItemId, InventorySlot, ShopKind } from '../inventory/items.js';
import { ActiveDialogue } from '../npcs/dialogue.js';
import { NpcSnapshot } from '../npcs/npcManager.js';
import { NpcRelationshipMemory } from '../npcs/relationships.js';
import { CarDamageZone, CarDamageZones } from '../physics/carCondition.js';
import { ObstacleMaterial } from '../physics/colliders.js';
import { LifeMilestoneState } from '../progression/milestones.js';
import { CareerRankDef, CareerTrackId, PlayerSkills } from '../progression/skills.js';
import { ActiveDelivery, DailyObjective, DeliveryContract } from '../progression/contracts.js';
import { HomeUpgradeId, VehicleTierId } from '../progression/upgrades.js';
import { FacingDirection } from '../vision/visibility.js';
import { WeatherState } from '../weather/weatherSystem.js';
import { CityId, EdgeSide, ParkedVehicleKind, PoiKind, StreetPropKind, TileCoord } from '../world/types.js';
import { PlayerAppearance } from './appearance.js';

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

export type DeathCause =
  | 'starvation'
  | 'exhaustion'
  | 'old_age'
  | 'health_failure'
  | 'npc_attack'
  | 'car_crash';

export interface LifeSummary {
  seed: string;
  daysLived: number;
  finalAge: number;
  finalMoney: number;
  stepsTaken: number;
  causeOfDeath: DeathCause;
  /** Physical appearance of the character during this life (INV-BIZ-16) */
  appearance?: PlayerAppearance;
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
  | 'car_enter'
  | 'car_trunk'
  | 'car_refuel'
  | 'car_emergency_fuel'
  | 'car_repair'
  | 'car_emergency_repair'
  | 'bench_rest'
  | 'water_drink'
  | 'notice_read'
  | 'vending_buy'
  | 'atm_use'
  | 'bus_travel'
  | 'fridge_open'
  | 'bed_rest'
  | 'work_shift'
  | 'car_horn'
  | 'car_headlights'
  | 'melee_attack'
  | 'pay_fines';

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
  targetNpcId?: string;
  noticeTitle?: string;
  noticeLines?: string[];
}

export interface InventorySnapshot {
  money: number;
  items: InventorySlot[];
  totalItems: number;
  maxItems: number;
}

export type GaitState = 'idle' | 'walk' | 'jog' | 'sprint' | 'turn' | 'seated';
export type PlayerPosture = 'standing' | 'seated' | 'lying';

export interface LocomotionState {
  vx: number;
  vy: number;
  speed: number;
  /** Continuous 360° body heading in radians (0 = +x SE, PI/2 = +y SW, -PI/2 = -y NE) */
  facingAngle: number;
  /** Body yaw rate in rad/s */
  angularVelocity: number;
  /** Continuous head look angle in radians, clamped ±65° from facingAngle */
  lookAngle: number;
  gait: GaitState;
  /** Continuous walk/run cycle phase in [0, 2*PI) */
  stridePhase: number;
  /** Continuous normalized stride amplitude in [0, 1] for smooth start/stop ramping */
  strideAmplitude: number;
  /** Forward/backward torso lean in [-1, 1] */
  bodyLean: number;
  /** Centripetal lateral banking lean on turns in [-1, 1] */
  lateralLean: number;
}

export type VehicleSurface = 'road' | 'sidewalk' | 'grass' | 'park';
export type VehicleControlMode = 'autopilot' | 'manual';

export interface WheelTelemetry {
  slipRatio: number;
  slipAngle: number;
  compression: number;
  skidIntensity: number;
  isLocked: boolean;
  contactSurface: VehicleSurface;
}

export interface VehicleControlInput {
  /** Forward accelerator in [0, 1] */
  throttle: number;
  /** Brake / reverse pedal in [0, 1] (engages reverse when speed <= 0.15) */
  brake: number;
  /** Steering wheel input in [-1, 1] (-1 = left / CCW, +1 = right / CW) */
  steer: number;
  /** Handbrake for sharp drift / rapid stop */
  handbrake: boolean;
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
  // M1 Multi-DOF locomotion fields
  vx: number;
  vy: number;
  speed: number;
  facingAngle: number;
  angularVelocity: number;
  lookAngle: number;
  gait: GaitState;
  stridePhase: number;
  strideAmplitude: number;
  bodyLean: number;
  lateralLean: number;
  /** M5 character posture for articulated rendering */
  posture?: PlayerPosture;
  /** Consciousness state for fainting & hospital recovery (INV-BIZ-04) */
  consciousness: PlayerConsciousness;
  /** Procedural physical appearance for this life, progressively aged with clock.age (INV-BIZ-16) */
  appearance: PlayerAppearance;
  /** Currently equipped melee weapon from inventory, or null */
  equippedWeaponId: FoodItemId | null;
  /** Active bodily injuries affecting locomotion and bleeding drain (INV-BIZ-17) */
  injuries: BodyInjury[];
  /** Normalized limp severity in [0, 0.45] computed from active injuries */
  limpFactor: number;
  /** Remaining melee swing cooldown in real seconds */
  attackCooldown: number;
  /** Visual swing timer in real seconds (> 0 while swinging melee weapon) */
  attackSwingTimer: number;
  /** Rain/storm exposure wetness in [0, 100] (INV-BIZ-11) */
  wetness: number;
  /** True when the character has caught a mild cold from rain exposure (INV-BIZ-11) */
  hasCold: boolean;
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
  // M1 Multi-DOF vehicle physics fields
  heading: number;
  steeringAngle: number;
  speed: number;
  lateralVelocity: number;
  angularVelocity: number;
  vx: number;
  vy: number;
  pitch: number;
  roll: number;
  brakeLightsOn: boolean;
  reverseLightsOn: boolean;
  wheelSpinPhase: number;
  surface: VehicleSurface;
  controlMode: VehicleControlMode;
  /** Transient progressive steering ramp state in [-1, 1] for smooth manual WASD/touch steering (NOT persisted) */
  steerInputRamp?: number;
  // M5 Dynamic vehicle state
  headlightsOn: boolean;
  hornTimer: number;
  // Pillar 2 Realistic collisions & safety
  seatbeltFastened: boolean;
  damageZones: CarDamageZones;
  /** Ephemeral runtime flag updated by stepVehiclePhysics from input.handbrake (Space or touch P) */
  handbrakeActive?: boolean;
  /** Epoch 6+ optional drivetrain, tire & spin-out telemetry (SAVE_SCHEMA_VERSION = 1 intact) */
  rpm?: number;
  rpmNormalized?: number;
  gearIndex?: number;
  throttle?: number;
  brake?: number;
  engineLoad?: number;
  shiftingTimer?: number;
  engineTemp?: number;
  tireHealth?: [number, number, number, number];
  wheels?: [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry];
  skidIntensity?: number;
  roadWetness?: number;
  headlightDamaged?: [boolean, boolean];
  taillightDamaged?: [boolean, boolean];
  yawSpinVelocity?: number;
  /** Epoch 11B transient runtime curb-hop impulse event (NOT persisted in save) */
  curbBumpSpeed?: number;
  curbBumpSeq?: number;
}

export interface CargoJoltEvent {
  loss: number;
  integrity: number;
  seq: number;
}

export interface BrokenPropRecord {
  id: string;
  kind: StreetPropKind;
  tx: number;
  ty: number;
  dirX: number;
  dirY: number;
  brokenAtMinute: number;
}

export interface CollisionFeedbackEvent {
  id: number;
  x: number;
  y: number;
  normalX: number;
  normalY: number;
  magnitude: number;
  material: ObstacleMaterial;
  zone: CarDamageZone;
  brokenPropKind?: StreetPropKind;
  hitPedestrian?: boolean;
  hitTraffic?: boolean;
  ttl: number;
  /** Epoch 6+ optional impact telemetry for VFX & layered Web Audio */
  relVx?: number;
  relVy?: number;
  impulseMagnitude?: number;
  isParkedVehicle?: boolean;
  glassBroken?: boolean;
  sparkCount?: number;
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

export type WorldFeedbackKind =
  | 'energy'
  | 'hunger'
  | 'health'
  | 'money'
  | 'appliance'
  | 'horn'
  | 'headlights'
  | 'combat'
  | 'info';

export interface WorldFeedbackEvent {
  id: number;
  kind: WorldFeedbackKind;
  icon: string;
  label: string;
  text: string;
  x: number;
  y: number;
  ttl: number;
  maxTtl: number;
}

export interface CityPopulationSummary {
  cityId: CityId;
  totalResidents: number;
  activePedestrians: number;
  activeDrivers: number;
}

export interface TrafficDriverAppearance {
  skinHex: number;
  hairHex: number;
  shirtHex: number;
}

export interface TrafficVehicleSnapshot {
  id: string;
  kind: ParkedVehicleKind;
  color: number;
  driverPersonaId: string;
  driverName: string;
  driverAppearance: TrafficDriverAppearance;
  x: number;
  y: number;
  heading: number;
  speed: number;
  vx: number;
  vy: number;
  lateralSpeed: number;
  steeringAngle: number;
  wheelSpinPhase: number;
  pitch: number;
  roll: number;
  headlightsOn: boolean;
  brakeLightsOn: boolean;
  turnSignal: 'none' | 'left' | 'right';
  stuckSeconds: number;
  /** Epoch 6+ optional traffic damage & wreck telemetry */
  health?: number;
  damageZones?: CarDamageZones;
  isCrashed?: boolean;
  hazardLightsOn?: boolean;
  skidIntensity?: number;
}

export interface TrafficSliceTelemetrySample {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly heading: number;
  readonly speed: number;
  readonly vx: number;
  readonly vy: number;
  readonly lateralSpeed: number;
  readonly stuckSeconds: number;
}

export type TrafficSliceObserver = (
  vehicles: ReadonlyArray<TrafficSliceTelemetrySample>,
  sliceSimDt: number,
  speedScale: GameSpeed,
  sliceIndex: number,
) => void;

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
  trafficVehicles: TrafficVehicleSnapshot[];
  cityPopulations: CityPopulationSummary[];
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
  carHealth: number;
  carQuality: 'excelente' | 'bom' | 'desgastado' | 'critico' | 'quebrado';
  devInfiniteFuel: boolean;
  searchedContainers: string[];
  carTrunkStock: InventorySlot[];
  currentCityId: CityId;
  currentContainingCityId: CityId | null;
  nearbyInteractions: WorldInteractionOption[];
  activeShopKind: ShopKind | null;
  activeNotice: ActiveNotice | null;
  // M5 Weather & Dynamic World State
  weather: WeatherState;
  activeAppliances: string[];
  worldFeedbackEvents: WorldFeedbackEvent[];
  relationships: NpcRelationshipMemory[];
  /** Resident hospital doctor standing beside the player's bed during hospital recovery */
  hospitalDoctor: HospitalDoctorSnapshot | null;
  /** Life milestones and progression goals evaluated deterministically (INV-BIZ-18) */
  milestones: LifeMilestoneState[];
  /** Pillar 2: Deformable props knocked down/broken in world */
  brokenProps: BrokenPropRecord[];
  /** Pillar 2: Ephemeral crash/impact feedback events for VFX/SFX/shake */
  collisionEvents: CollisionFeedbackEvent[];
  /** Pillar 2: Remaining screen daze/concussion timer after severe crash */
  crashDazeTimer: number;
  /** Pillar 2: Accumulated unpaid traffic fines */
  unpaidFines: number;
  /** Epoch 8: Days fines have been overdue and derived enforcement status tier */
  fineOverdueDays: number;
  fineStatusTier: FineStatusTier;
  /** Pillar 4: Organic skills, career progression, daily objectives, deliveries & upgrades (INV-BIZ-20) */
  skills: PlayerSkills;
  careerTrack: CareerTrackId;
  careerRank: CareerRankDef;
  careerSalary: number;
  dailyObjectives: DailyObjective[];
  availableDeliveries: DeliveryContract[];
  activeDelivery: ActiveDelivery | null;
  completedDeliveryIds: string[];
  lastReadBookDay: Partial<Record<FoodItemId, number>>;
  vehicleTierId: VehicleTierId;
  ownedVehicleTiers: VehicleTierId[];
  homeUpgrades: HomeUpgradeId[];
  hasCarInsurance: boolean;
  /** Epoch 10C: Optional "Bem Preparado" morning comfort buff (+15% skill XP, -20% energy drain for 6h) */
  morningBuffMinutesRemaining?: number;
  morningBuffChecklist?: MorningBuffChecklist;
  /** Epoch 11B transient runtime cargo-jolt feedback (NOT persisted in save) */
  lastCargoJolt?: CargoJoltEvent;
  /** Epoch 3 transient NPC ambient lit rooms (`${buildingId}:${roomKind}`, NOT persisted in save) */
  npcLitRooms?: string[];
  /** Epoch 3 transient NPC active appliance prop IDs (NOT persisted in save) */
  npcActiveAppliances?: string[];
}

export interface MorningBuffChecklist {
  slept?: boolean;
  breakfast?: boolean;
  coffee?: boolean;
}

export type FineStatusTier = 'regular' | 'pendente' | 'atrasada' | 'bloqueio';
