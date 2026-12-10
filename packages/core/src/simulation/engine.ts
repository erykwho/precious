import {
  GAME_MINUTES_PER_REAL_SECOND,
  GameClock,
  GameSpeed,
  MAX_AGE_YEARS,
  advanceClock,
  createClock,
  formatClockTime,
} from '../clock/clock.js';
import {
  ActionKind,
  ActiveAction,
  ActiveFoodMenu,
  CarState,
  DeathCause,
  GameSnapshot,
  LifeStatus,
  LifeSummary,
  LogEntry,
  MinimapMarker,
  Needs,
  PlayerState,
} from '../entities/types.js';
import {
  EVENT_CHECK_INTERVAL_MINUTES,
  EVENT_COOLDOWN_MINUTES,
  HOSTILE_STRANGER_CHANCE,
  createHostileStrangerEvent,
  deterministicEventRoll,
  findNpcSpawnTile,
  resolveHostileStrangerChoice,
} from '../events/randomEvents.js';
import { ActiveRandomEvent } from '../events/types.js';
import {
  FOOD_CATALOG,
  FoodItemId,
  INVENTORY_MAX_ITEMS,
  InventorySlot,
  countInventoryItems,
  createStarterFridgeStock,
} from '../inventory/items.js';
import {
  ActiveDialogue,
  DialogueTopic,
  advanceDialogueSession,
  createDialogueSession,
} from '../npcs/dialogue.js';
import { NpcManager } from '../npcs/npcManager.js';
import {
  findPath,
  findPathToAdjacent,
  hasClearWalkableLine,
  smoothPath,
} from '../pathfinding/astar.js';
import { CAR_DRIVE_TILES_PER_REAL_SECOND, findCarPath } from '../pathfinding/carNav.js';
import { hashSeed } from '../rng/prng.js';
import { SAVE_SCHEMA_VERSION, SavedLifeState } from '../storage/types.js';
import {
  VISION_RADIUS_INDOOR,
  VISION_RADIUS_OUTDOOR,
  computeVisibleTiles,
  vectorToFacingDirection,
} from '../vision/visibility.js';
import { WorldMap } from '../world/chunkGenerator.js';
import {
  Chunk,
  FurnitureProp,
  Poi,
  isEdgeBlockingMovement,
  tileKey,
} from '../world/types.js';

export const MAX_STEP_DT_SECONDS = 0.25;
export const WALK_TILES_PER_REAL_SECOND = 4.2;

export const MARKET_MEAL_COST = 15;
export const WORK_SHIFT_PAY = 35;
export const CRITICAL_NEED_THRESHOLD = 25;
export const WORK_TIME_MULTIPLIER = 20;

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

export function clampNeed(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, value));
}

export interface CreateEngineOptions {
  seed: string;
  enableRandomEvents?: boolean;
  randomEventChance?: number;
}

export class GameEngine {
  public readonly world: WorldMap;
  private readonly npcManager: NpcManager;
  private readonly seedHash: number;
  private readonly enableRandomEvents: boolean;
  private readonly randomEventChance: number;
  private status: LifeStatus;
  private speed: GameSpeed;
  private clock: GameClock;
  private player: PlayerState;
  private car: CarState;
  private visibleTiles: Set<string>;
  private exploredTiles: Set<string>;
  private openDoors: Set<string>;
  private inventoryItems: InventorySlot[];
  private fridgeStock: InventorySlot[];
  private activeMenu: ActiveFoodMenu | null;
  private activeDialogue: ActiveDialogue | null;
  private dialogueUsedTopics: Set<DialogueTopic>;
  private dialogueCounter: number;
  private activeEvent: ActiveRandomEvent | null;
  private eventRollCounter: number;
  private nextEventCheckMinute: number;
  private summary: LifeSummary | null;
  private logs: LogEntry[];
  private nextLogId: number;

  constructor(options: CreateEngineOptions) {
    this.world = new WorldMap(options.seed);
    this.npcManager = new NpcManager(options.seed);
    this.seedHash = hashSeed(options.seed);
    this.enableRandomEvents = options.enableRandomEvents ?? true;
    this.randomEventChance = options.randomEventChance ?? HOSTILE_STRANGER_CHANCE;
    this.status = 'alive';
    this.speed = 1;
    this.clock = createClock(0);
    // Start on the sidewalk right in front of the player's house front door (6, 9), facing north
    const initialSpawn = this.world.isTileEscapable(6, 9)
      ? { tx: 6, ty: 9 }
      : this.world.findNearestSafeOutdoorTile(6, 9);
    const initialCar = this.world.isSafeRoadTile(6, 12)
      ? { tx: 6, ty: 12 }
      : this.world.findNearestSafeRoadTile(6, 12);

    this.player = {
      x: initialSpawn.tx,
      y: initialSpawn.ty,
      tileX: initialSpawn.tx,
      tileY: initialSpawn.ty,
      facingX: 0,
      facingY: -1,
      facingDir: 'NE',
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
    this.car = {
      x: initialCar.tx,
      y: initialCar.ty,
      tileX: initialCar.tx,
      tileY: initialCar.ty,
      facingDir: 'SE',
      inCar: false,
    };
    this.visibleTiles = new Set<string>();
    this.exploredTiles = new Set<string>();
    this.openDoors = new Set<string>();
    this.inventoryItems = [{ itemId: 'cereal_bar', quantity: 1 }];
    this.fridgeStock = createStarterFridgeStock();
    this.activeMenu = null;
    this.activeDialogue = null;
    this.dialogueUsedTopics = new Set<DialogueTopic>();
    this.dialogueCounter = 0;
    this.activeEvent = null;
    this.eventRollCounter = 0;
    this.nextEventCheckMinute = EVENT_CHECK_INTERVAL_MINUTES;
    this.summary = null;
    this.logs = [];
    this.nextLogId = 1;

    this.recomputeVisibility();
    this.npcManager.syncNearbyResidents(
      this.world,
      this.player.tileX,
      this.player.tileY,
      this.clock.hour + this.clock.minute / 60,
    );
    this.pushLog('Uma nova vida começou em Vila Aurora. Seu carro está estacionado na avenida!');
  }

  public static deserialize(
    saved: SavedLifeState,
    options?: { enableRandomEvents?: boolean; randomEventChance?: number },
  ): GameEngine {
    const engine = new GameEngine({
      seed: saved.seed,
      enableRandomEvents: options?.enableRandomEvents ?? true,
      randomEventChance: options?.randomEventChance,
    });
    engine.status = saved.status;
    engine.speed = saved.speed;
    engine.clock = createClock(saved.elapsedMinutes);

    const fx = saved.facingX ?? 0;
    const fy = saved.facingY ?? -1;
    const fLen = Math.hypot(fx, fy) || 1;

    if (saved.openDoors && saved.openDoors.length > 0) {
      engine.openDoors = new Set(saved.openDoors);
      engine.world.applyOpenDoors(saved.openDoors);
    }

    engine.exploredTiles = new Set(saved.exploredTiles ?? []);
    engine.inventoryItems = saved.inventoryItems
      ? saved.inventoryItems
          .filter((s) => s.quantity > 0 && FOOD_CATALOG[s.itemId] !== undefined)
          .map((s) => ({ ...s }))
      : [{ itemId: 'cereal_bar', quantity: 1 }];
    engine.fridgeStock = saved.fridgeStock
      ? saved.fridgeStock
          .filter((s) => s.quantity > 0 && FOOD_CATALOG[s.itemId] !== undefined)
          .map((s) => ({ ...s }))
      : createStarterFridgeStock();
    engine.activeMenu = null;

    const rawCarTx = saved.carTileX ?? 6;
    const rawCarTy = saved.carTileY ?? 12;
    const carValid = engine.world.isSafeRoadTile(rawCarTx, rawCarTy);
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
    } else if (!engine.world.isTileEscapable(saved.tileX, saved.tileY)) {
      const rescued = engine.world.findNearestSafeOutdoorTile(saved.tileX, saved.tileY);
      playerTx = rescued.tx;
      playerTy = rescued.ty;
      rescuedPosition = true;
    }

    const building = engine.world.getBuildingAt(playerTx, playerTy);

    engine.player = {
      x: playerTx,
      y: playerTy,
      tileX: playerTx,
      tileY: playerTy,
      facingX: fx / fLen,
      facingY: fy / fLen,
      facingDir: vectorToFacingDirection(fx, fy),
      currentBuildingId: building?.id ?? null,
      insidePoiId: null,
      path: [],
      pendingPoiId: null,
      pendingFurnitureId: null,
      pendingNpcId: null,
      pendingBoardCar: false,
      activeAction: null,
      needs: {
        health: clampNeed(saved.needs.health),
        energy: clampNeed(saved.needs.energy),
        hunger: clampNeed(saved.needs.hunger),
        money: Math.max(0, Math.round(saved.needs.money * 100) / 100),
      },
      stepsTaken: Math.max(0, saved.stepsTaken),
    };
    engine.car = {
      x: safeCar.tx,
      y: safeCar.ty,
      tileX: safeCar.tx,
      tileY: safeCar.ty,
      facingDir: 'SE',
      inCar,
    };
    engine.activeEvent = null;
    engine.eventRollCounter = saved.eventRollCounter ?? 0;
    engine.nextEventCheckMinute =
      saved.nextEventCheckMinute ?? engine.clock.elapsedMinutes + EVENT_CHECK_INTERVAL_MINUTES;
    engine.summary = saved.summary ? { ...saved.summary } : null;
    engine.logs = saved.logs.slice(-MAX_LOG_ENTRIES).map((l) => ({ ...l }));
    engine.nextLogId =
      engine.logs.reduce((max, item) => Math.max(max, item.id), 0) + 1;

    if (rescuedPosition) {
      engine.pushLog('Posição ajustada para um ponto seguro.');
    }

    engine.recomputeVisibility();
    engine.npcManager.syncNearbyResidents(
      engine.world,
      engine.player.tileX,
      engine.player.tileY,
      engine.clock.hour + engine.clock.minute / 60,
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
      facingX: this.player.facingX,
      facingY: this.player.facingY,
      needs: { ...this.player.needs },
      stepsTaken: this.player.stepsTaken,
      eventRollCounter: this.eventRollCounter,
      nextEventCheckMinute: this.nextEventCheckMinute,
      exploredTiles: Array.from(this.exploredTiles),
      openDoors: Array.from(this.openDoors),
      inventoryItems: this.inventoryItems.map((s) => ({ ...s })),
      fridgeStock: this.fridgeStock.map((s) => ({ ...s })),
      carTileX: this.car.tileX,
      carTileY: this.car.tileY,
      inCar: this.car.inCar,
      summary: this.summary ? { ...this.summary } : null,
      logs: this.logs.map((l) => ({ ...l })),
    };
  }

  private getMinimapMarkers(): MinimapMarker[] {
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
      car: { ...this.car },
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
        exploredTiles: Array.from(this.exploredTiles),
        currentBuildingId: this.player.currentBuildingId,
      },
      minimap: {
        playerX: this.player.x,
        playerY: this.player.y,
        facingX: this.player.facingX,
        facingY: this.player.facingY,
        markers: this.getMinimapMarkers(),
      },
      npcs: this.npcManager.getSnapshots(),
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
    };
  }

  public getVisibleChunks(radiusChunks = 1): Chunk[] {
    return this.world.getChunksInRadius(this.player.tileX, this.player.tileY, radiusChunks);
  }

  public setSpeed(speed: GameSpeed): void {
    this.speed = speed;
  }

  public setFacing(dx: number, dy: number): void {
    const len = Math.hypot(dx, dy);
    if (len < 0.001) {
      return;
    }
    this.player.facingX = dx / len;
    this.player.facingY = dy / len;
    this.player.facingDir = vectorToFacingDirection(this.player.facingX, this.player.facingY);
    this.recomputeVisibility();
  }

  private getBlockedRoadTileKeys(): Set<string> {
    const blocked = new Set<string>(this.world.getParkedVehicleTileKeys());
    for (const npc of this.npcManager.getSnapshots()) {
      blocked.add(tileKey(npc.tileX, npc.tileY));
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

    if (dist <= 3) {
      this.boardCarNow();
      return true;
    }

    const { alreadyAdjacent, path } = findPathToAdjacent(
      (fx, fy, nx, ny) => this.world.canStepBetween(fx, fy, nx, ny),
      (x, y) => this.world.isWalkable(x, y),
      { tx: this.player.tileX, ty: this.player.tileY },
      { tx: this.car.tileX, ty: this.car.tileY },
    );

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
    this.car.inCar = true;
    this.player.x = this.car.x;
    this.player.y = this.car.y;
    this.player.tileX = this.car.tileX;
    this.player.tileY = this.car.tileY;
    this.recomputeVisibility();
    this.pushLog('Você entrou no carro. Toque em qualquer rua ou destino para dirigir!');
  }

  public exitCar(): boolean {
    if (this.status === 'dead' || this.activeEvent !== null || !this.car.inCar) {
      return false;
    }

    this.player.path = [];
    this.car.inCar = false;

    // Place player on nearest walkable sidewalk/road tile adjacent to the car
    const offsets: ReadonlyArray<[number, number]> = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
      [-1, -1],
      [1, -1],
    ];
    for (const [dx, dy] of offsets) {
      const tx = this.car.tileX + dx;
      const ty = this.car.tileY + dy;
      if (this.world.isWalkable(tx, ty) && !this.world.isInteriorTile(tx, ty)) {
        this.player.x = tx;
        this.player.y = ty;
        this.player.tileX = tx;
        this.player.tileY = ty;
        break;
      }
    }

    this.recomputeVisibility();
    this.pushLog('Você estacionou e saiu do carro.');
    return true;
  }

  public toggleCar(): boolean {
    return this.car.inCar ? this.exitCar() : this.enterCar();
  }

  private ensureSafePlayerPosition(): boolean {
    if (this.car.inCar) {
      if (!this.world.isSafeRoadTile(this.car.tileX, this.car.tileY)) {
        const rescuedCar = this.world.findNearestSafeRoadTile(this.car.tileX, this.car.tileY);
        this.car.x = rescuedCar.tx;
        this.car.y = rescuedCar.ty;
        this.car.tileX = rescuedCar.tx;
        this.car.tileY = rescuedCar.ty;
        this.player.x = rescuedCar.tx;
        this.player.y = rescuedCar.ty;
        this.player.tileX = rescuedCar.tx;
        this.player.tileY = rescuedCar.ty;
        this.player.currentBuildingId = null;
        this.player.path = [];
        this.recomputeVisibility();
        this.pushLog('Posição ajustada para um ponto seguro.');
        return true;
      }
      return false;
    }

    if (!this.world.isTileEscapable(this.player.tileX, this.player.tileY)) {
      const rescued = this.world.findNearestSafeOutdoorTile(this.player.tileX, this.player.tileY);
      this.player.x = rescued.tx;
      this.player.y = rescued.ty;
      this.player.tileX = rescued.tx;
      this.player.tileY = rescued.ty;
      this.player.currentBuildingId = this.world.getBuildingAt(rescued.tx, rescued.ty)?.id ?? null;
      this.player.path = [];
      this.recomputeVisibility();
      this.pushLog('Posição ajustada para um ponto seguro.');
      return true;
    }

    return false;
  }

  public setTargetTile(tx: number, ty: number): boolean {
    if (this.status === 'dead' || this.activeEvent !== null || this.activeDialogue !== null) {
      return false;
    }

    this.ensureSafePlayerPosition();

    const tileX = Math.round(tx);
    const tileY = Math.round(ty);

    this.activeMenu = null;
    this.player.pendingNpcId = null;
    this.player.pendingBoardCar = false;

    // When driving, use collision-avoiding road navigation (stays on wide roads & avoids NPCs)
    if (this.car.inCar) {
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

    // Turn toward tapped point even if stationary
    if (Math.hypot(tx - this.player.x, ty - this.player.y) > 0.01) {
      this.setFacing(tx - this.player.x, ty - this.player.y);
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
    if (this.status === 'dead' || this.activeEvent !== null || this.activeDialogue !== null) {
      return false;
    }

    this.ensureSafePlayerPosition();

    const tileX = Math.round(tx);
    const tileY = Math.round(ty);

    this.activeMenu = null;
    this.player.pendingBoardCar = false;

    if (this.car.inCar) {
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

    this.setFacing(tx - startX, ty - startY);

    const canStep = (fx: number, fy: number, nx: number, ny: number) =>
      this.world.canStepBetween(fx, fy, nx, ny);
    const isWalkable = (x: number, y: number) => this.world.isWalkable(x, y);

    let destX = tx;
    let destY = ty;
    let destTileX = tileX;
    let destTileY = tileY;

    if (!isWalkable(destTileX, destTileY)) {
      const steps = Math.max(4, Math.ceil(Math.hypot(tx - startX, ty - startY) * 2));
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
    if (this.status === 'dead' || this.activeEvent !== null) {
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
    if (this.status === 'dead' || this.activeEvent !== null) {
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
  }

  public interactWithNpc(npcId: string): boolean {
    if (this.status === 'dead' || this.activeEvent !== null || this.activeDialogue !== null) {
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
    const entry = this.npcManager.getNpcById(npcId);
    if (!entry || entry.npc.activity === 'at_home') {
      return false;
    }

    this.npcManager.setTalking(npcId, true, {
      tx: this.player.tileX,
      ty: this.player.tileY,
    });
    this.setFacing(entry.npc.tileX - this.player.tileX, entry.npc.tileY - this.player.tileY);

    this.dialogueUsedTopics = new Set<DialogueTopic>();
    this.dialogueCounter += 1;
    const seed = this.seedHash ^ (this.dialogueCounter * 2654435761) ^ this.clock.day;

    this.activeDialogue = createDialogueSession(npcId, entry.persona, this.clock.hour, seed);
    this.pushLog(`Você começou a conversar com ${entry.persona.name}.`);
    return true;
  }

  public selectDialogueOption(optionId: string): boolean {
    if (this.status === 'dead' || !this.activeDialogue) {
      return false;
    }

    const entry = this.npcManager.getNpcById(this.activeDialogue.npcId);
    if (!entry) {
      this.closeDialogue();
      return false;
    }

    this.dialogueCounter += 1;
    const seed = this.seedHash ^ (this.dialogueCounter * 2246822519) ^ this.clock.minute;

    const { next, farewellText } = advanceDialogueSession(
      this.activeDialogue,
      entry.persona,
      optionId,
      this.dialogueUsedTopics,
      seed,
    );

    if (next === null) {
      const npcId = this.activeDialogue.npcId;
      this.activeDialogue = null;
      this.dialogueUsedTopics.clear();
      this.npcManager.setTalking(npcId, false);
      if (farewellText) {
        this.pushLog(`${entry.persona.name}: "${farewellText}"`);
      }
      return true;
    }

    this.activeDialogue = next;
    return true;
  }

  public closeDialogue(): void {
    if (!this.activeDialogue) {
      return;
    }
    const npcId = this.activeDialogue.npcId;
    this.activeDialogue = null;
    this.dialogueUsedTopics.clear();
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
    if (current.id !== 'hostile_stranger') {
      return false;
    }

    const roll = deterministicEventRoll(this.world.seed, this.eventRollCounter, 919);
    this.eventRollCounter += 1;

    const outcome = resolveHostileStrangerChoice(choiceId, this.player.needs, roll);
    if (!outcome) {
      return false;
    }

    this.player.needs.health = clampNeed(this.player.needs.health + outcome.healthDelta);
    this.player.needs.energy = clampNeed(this.player.needs.energy + outcome.energyDelta);
    this.player.needs.money = Math.max(0, this.player.needs.money + outcome.moneyDelta);
    this.pushLog(outcome.message);

    this.activeEvent = null;
    this.nextEventCheckMinute = this.clock.elapsedMinutes + EVENT_COOLDOWN_MINUTES;

    if (outcome.killed || this.player.needs.health <= 0) {
      this.triggerPermadeath(outcome.deathCause ?? 'npc_attack');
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
   * Advances simulation by dtSeconds (INV-SIM-01).
   */
  public step(dtSeconds: number): void {
    if (
      this.status === 'dead' ||
      this.speed === 0 ||
      this.activeEvent !== null ||
      this.activeDialogue !== null ||
      dtSeconds <= 0
    ) {
      return;
    }

    const clampedDt = Math.min(dtSeconds, MAX_STEP_DT_SECONDS);
    const effectiveDt = clampedDt * this.speed;
    const workMultiplier = this.getWorkTimeMultiplier();
    const deltaGameMinutes = effectiveDt * workMultiplier * GAME_MINUTES_PER_REAL_SECOND;
    const deltaHours = deltaGameMinutes / 60;

    this.clock = advanceClock(this.clock, deltaGameMinutes);

    if (this.player.activeAction) {
      this.advanceActiveAction(deltaGameMinutes);
    } else if (this.player.path.length > 0) {
      this.advanceMovement(effectiveDt);
    }

    this.npcManager.step(this.world, effectiveDt, this.clock.hour + this.clock.minute / 60);

    this.applyNeedChanges(deltaHours);
    this.checkPermadeath();

    if (this.status === 'alive') {
      this.checkRandomEvents();
    }
  }

  private recomputeVisibility(): void {
    const building = this.world.getBuildingAt(this.player.tileX, this.player.tileY);
    this.player.currentBuildingId = building?.id ?? null;

    const radius = this.player.currentBuildingId ? VISION_RADIUS_INDOOR : VISION_RADIUS_OUTDOOR;

    this.visibleTiles = computeVisibleTiles({
      origin: { tx: this.player.tileX, ty: this.player.tileY },
      facingX: this.player.facingX,
      facingY: this.player.facingY,
      radius,
      getEdgeBetween: (fx, fy, tx, ty) => this.world.getEdgeBetween(fx, fy, tx, ty),
    });

    for (const key of this.visibleTiles) {
      const [sx, sy] = key.split(',');
      const tx = Number(sx);
      const ty = Number(sy);
      if (this.world.isInteriorTile(tx, ty)) {
        this.exploredTiles.add(key);
      }
    }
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
    this.eventRollCounter += 1;
    this.nextEventCheckMinute = this.clock.elapsedMinutes + EVENT_CHECK_INTERVAL_MINUTES;

    if (roll < this.randomEventChance) {
      const npcTile = findNpcSpawnTile(
        { tx: this.player.tileX, ty: this.player.tileY },
        (tx, ty) => this.world.canStepBetween(this.player.tileX, this.player.tileY, tx, ty),
      );
      this.player.path = [];
      this.player.pendingPoiId = null;
      this.player.pendingFurnitureId = null;
      this.player.activeAction = null;
      this.activeEvent = createHostileStrangerEvent(npcTile, this.player.needs);
      this.pushLog('Um desconhecido armado surgiu no seu caminho!');
    }
  }

  public closeFoodMenu(): void {
    if (this.activeMenu?.kind === 'market') {
      this.player.insidePoiId = null;
    }
    this.activeMenu = null;
  }

  public buyFoodItem(itemId: FoodItemId): boolean {
    if (this.status === 'dead' || this.activeMenu?.kind !== 'market') {
      return false;
    }
    const item = FOOD_CATALOG[itemId];
    if (!item) {
      return false;
    }
    if (this.player.needs.money < item.price) {
      this.pushLog(`Sem dinheiro suficiente ($${item.price}) para comprar ${item.name}.`);
      return false;
    }
    if (countInventoryItems(this.inventoryItems) >= INVENTORY_MAX_ITEMS) {
      this.pushLog(`Inventário cheio (${INVENTORY_MAX_ITEMS} itens).`);
      return false;
    }

    this.player.needs.money = Math.max(0, this.player.needs.money - item.price);
    this.addItemToSlots(this.inventoryItems, itemId, 1);
    this.pushLog(`Comprou ${item.icon} ${item.name} (-$${item.price}).`);
    return true;
  }

  public takeFromFridge(itemId: FoodItemId): boolean {
    if (this.status === 'dead' || this.activeMenu?.kind !== 'fridge') {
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

  public consumeInventoryItem(itemId: FoodItemId): boolean {
    if (this.status === 'dead' || this.activeEvent !== null) {
      return false;
    }
    const item = FOOD_CATALOG[itemId];
    if (!item) {
      return false;
    }
    const slot = this.inventoryItems.find((s) => s.itemId === itemId);
    if (!slot || slot.quantity <= 0) {
      return false;
    }

    this.removeItemFromSlots(this.inventoryItems, itemId, 1);
    this.player.needs.hunger = clampNeed(this.player.needs.hunger + item.hungerRestore);
    if (item.energyRestore > 0) {
      this.player.needs.energy = clampNeed(this.player.needs.energy + item.energyRestore);
    }
    this.pushLog(`Comeu ${item.icon} ${item.name} (+${item.hungerRestore} fome).`);
    return true;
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
      this.activeMenu = { kind: 'market', title: poi.name };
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
      return false;
    }
    if (furniture.kind !== 'bed') {
      return false;
    }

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
      needs.energy = clampNeed(needs.energy + 48 * fraction);
      if (needs.hunger > 50 && needs.energy > 50) {
        needs.health = clampNeed(needs.health + 15 * fraction);
      }
    } else if (action.kind === 'work') {
      needs.energy = clampNeed(needs.energy - 22 * fraction);
      needs.hunger = clampNeed(needs.hunger - 14 * fraction);
    } else if (action.kind === 'market') {
      needs.hunger = clampNeed(needs.hunger + 50 * fraction);
    } else if (action.kind === 'fridge') {
      needs.hunger = clampNeed(needs.hunger + 35 * fraction);
    }

    action.remainingMinutes -= appliedMinutes;

    if (action.remainingMinutes <= 0.001) {
      if (action.kind === 'work') {
        needs.money += WORK_SHIFT_PAY;
        this.pushLog(`Turno concluído em ${action.poiName} (+$${WORK_SHIFT_PAY}).`);
      } else if (action.kind === 'home' || action.kind === 'bed') {
        this.pushLog('Descanso concluído. Você se sente revigorado.');
      } else if (action.kind === 'market') {
        this.pushLog(`Refeição concluída em ${action.poiName}.`);
      } else if (action.kind === 'fridge') {
        this.pushLog('Lanche em casa concluído.');
      }
      this.player.activeAction = null;
      this.player.insidePoiId = null;
    }
  }

  private advanceMovement(effectiveDt: number): void {
    const moveSpeed = this.car.inCar ? CAR_DRIVE_TILES_PER_REAL_SECOND : WALK_TILES_PER_REAL_SECOND;
    let remainingMove = effectiveDt * moveSpeed;
    let tileChanged = false;

    while (remainingMove > 0 && this.player.path.length > 0) {
      const nextTile = this.player.path[0]!;

      // Dynamic collision avoidance while driving: if an NPC stepped into nextTile, reroute around them
      if (this.car.inCar) {
        const blocked = this.getBlockedRoadTileKeys();
        if (blocked.has(tileKey(nextTile.tx, nextTile.ty))) {
          const finalGoal = this.player.path[this.player.path.length - 1]!;
          const reroute = findCarPath(
            (x, y) => this.world.getTile(x, y),
            blocked,
            { tx: this.car.tileX, ty: this.car.tileY },
            finalGoal,
          );
          this.player.path = reroute;
          break;
        }
      }

      const dx = nextTile.tx - this.player.x;
      const dy = nextTile.ty - this.player.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 0.001) {
        this.player.facingX = dx / dist;
        this.player.facingY = dy / dist;
        this.player.facingDir = vectorToFacingDirection(dx, dy);
        if (this.car.inCar) {
          this.car.facingDir = this.player.facingDir;
        }
      }

      const prevTileX = this.player.tileX;
      const prevTileY = this.player.tileY;

      if (dist <= remainingMove) {
        this.player.x = nextTile.tx;
        this.player.y = nextTile.ty;
        this.player.path.shift();
        remainingMove -= dist;
      } else {
        this.player.x += (dx / dist) * remainingMove;
        this.player.y += (dy / dist) * remainingMove;
        remainingMove = 0;
      }

      const nextDiscreteX = Math.round(this.player.x);
      const nextDiscreteY = Math.round(this.player.y);

      if (nextDiscreteX !== prevTileX || nextDiscreteY !== prevTileY) {
        // Auto-open closed doors when stepping across them on foot
        if (!this.car.inCar) {
          const checkAndOpenDoor = (fx: number, fy: number, tx: number, ty: number) => {
            if (this.world.getEdgeBetween(fx, fy, tx, ty) === 'door_closed') {
              const doorKey = this.world.setEdgeBetween(fx, fy, tx, ty, 'door_open');
              if (doorKey) {
                this.openDoors.add(doorKey);
              }
            }
          };
          if (Math.abs(nextDiscreteX - prevTileX) + Math.abs(nextDiscreteY - prevTileY) === 1) {
            checkAndOpenDoor(prevTileX, prevTileY, nextDiscreteX, nextDiscreteY);
          } else {
            checkAndOpenDoor(prevTileX, prevTileY, nextDiscreteX, prevTileY);
            checkAndOpenDoor(prevTileX, prevTileY, prevTileX, nextDiscreteY);
          }
        }

        this.player.tileX = nextDiscreteX;
        this.player.tileY = nextDiscreteY;
        this.player.stepsTaken += 1;
        tileChanged = true;
      }

      if (this.car.inCar) {
        this.car.x = this.player.x;
        this.car.y = this.player.y;
        this.car.tileX = this.player.tileX;
        this.car.tileY = this.player.tileY;
      }
    }

    if (tileChanged) {
      this.recomputeVisibility();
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
    const isWalking = this.player.path.length > 0 && !this.car.inCar;
    const isResting =
      this.player.activeAction?.kind === 'home' || this.player.activeAction?.kind === 'bed';

    needs.hunger = clampNeed(needs.hunger - BASE_HUNGER_DECAY_PER_HOUR * deltaHours);

    if (!isResting) {
      const energyRate =
        BASE_ENERGY_DECAY_PER_HOUR + (isWalking ? WALKING_ENERGY_EXTRA_PER_HOUR : 0);
      needs.energy = clampNeed(needs.energy - energyRate * deltaHours);
    }

    if (needs.hunger <= 0) {
      needs.health = clampNeed(needs.health - STARVATION_HEALTH_DECAY_PER_HOUR * deltaHours);
    }
    if (needs.energy <= 0) {
      needs.health = clampNeed(needs.health - EXHAUSTION_HEALTH_DECAY_PER_HOUR * deltaHours);
    }
  }

  private checkPermadeath(): void {
    if (this.status === 'dead') {
      return;
    }

    let cause: DeathCause | null = null;
    if (this.clock.ageYears >= MAX_AGE_YEARS) {
      cause = 'old_age';
    } else if (this.player.needs.health <= 0) {
      if (this.player.needs.hunger <= 0) {
        cause = 'starvation';
      } else if (this.player.needs.energy <= 0) {
        cause = 'exhaustion';
      } else {
        cause = 'health_failure';
      }
    }

    if (cause) {
      this.triggerPermadeath(cause);
    }
  }

  private triggerPermadeath(cause: DeathCause): void {
    if (this.status === 'dead') {
      return;
    }
    this.status = 'dead';
    this.activeEvent = null;
    this.player.path = [];
    this.player.pendingPoiId = null;
    this.player.pendingFurnitureId = null;
    this.player.activeAction = null;
    this.summary = {
      seed: this.world.seed,
      daysLived: this.clock.day,
      finalAge: this.clock.ageYears,
      finalMoney: Math.round(this.player.needs.money),
      stepsTaken: this.player.stepsTaken,
      causeOfDeath: cause,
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

  /**
   * Testing helper to inspect or verify edge conditions without leaking mutable internals.
   */
  public getNeeds(): Readonly<Needs> {
    return { ...this.player.needs };
  }
}
