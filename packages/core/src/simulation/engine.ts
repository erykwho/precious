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
  ActiveAction,
  DeathCause,
  GameSnapshot,
  LifeStatus,
  LifeSummary,
  LogEntry,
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
import { findPath, findPathToAdjacent } from '../pathfinding/astar.js';
import { SAVE_SCHEMA_VERSION, SavedLifeState } from '../storage/types.js';
import { WorldMap } from '../world/chunkGenerator.js';
import { Chunk, Poi, PoiKind } from '../world/types.js';

export const MAX_STEP_DT_SECONDS = 0.25;
export const WALK_TILES_PER_REAL_SECOND = 4.2;

export const MARKET_MEAL_COST = 15;
export const WORK_SHIFT_PAY = 35;

const ACTION_DURATION_MINUTES: Record<PoiKind, number> = {
  home: 180, // 3h rest
  work: 240, // 4h shift
  market: 30, // 30m meal/shopping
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
  private readonly enableRandomEvents: boolean;
  private readonly randomEventChance: number;
  private status: LifeStatus;
  private speed: GameSpeed;
  private clock: GameClock;
  private player: PlayerState;
  private activeEvent: ActiveRandomEvent | null;
  private eventRollCounter: number;
  private nextEventCheckMinute: number;
  private summary: LifeSummary | null;
  private logs: LogEntry[];
  private nextLogId: number;

  constructor(options: CreateEngineOptions) {
    this.world = new WorldMap(options.seed);
    this.enableRandomEvents = options.enableRandomEvents ?? true;
    this.randomEventChance = options.randomEventChance ?? HOSTILE_STRANGER_CHANCE;
    this.status = 'alive';
    this.speed = 1;
    this.clock = createClock(0);
    this.player = {
      x: 1,
      y: 1,
      tileX: 1,
      tileY: 1,
      path: [],
      pendingPoiId: null,
      activeAction: null,
      needs: {
        health: 100,
        energy: 90,
        hunger: 85,
        money: 40,
      },
      stepsTaken: 0,
    };
    this.activeEvent = null;
    this.eventRollCounter = 0;
    this.nextEventCheckMinute = EVENT_CHECK_INTERVAL_MINUTES;
    this.summary = null;
    this.logs = [];
    this.nextLogId = 1;

    this.pushLog('Uma nova vida começou. Toque no mapa para explorar o bairro.');
  }

  public static deserialize(
    saved: SavedLifeState,
    options?: { enableRandomEvents?: boolean },
  ): GameEngine {
    const engine = new GameEngine({
      seed: saved.seed,
      enableRandomEvents: options?.enableRandomEvents ?? true,
    });
    engine.status = saved.status;
    engine.speed = saved.speed;
    engine.clock = createClock(saved.elapsedMinutes);
    engine.player = {
      x: saved.tileX,
      y: saved.tileY,
      tileX: saved.tileX,
      tileY: saved.tileY,
      path: [],
      pendingPoiId: null,
      activeAction: null,
      needs: {
        health: clampNeed(saved.needs.health),
        energy: clampNeed(saved.needs.energy),
        hunger: clampNeed(saved.needs.hunger),
        money: Math.max(0, Math.round(saved.needs.money * 100) / 100),
      },
      stepsTaken: Math.max(0, saved.stepsTaken),
    };
    engine.activeEvent = null;
    engine.eventRollCounter = saved.eventRollCounter ?? 0;
    engine.nextEventCheckMinute =
      saved.nextEventCheckMinute ?? engine.clock.elapsedMinutes + EVENT_CHECK_INTERVAL_MINUTES;
    engine.summary = saved.summary ? { ...saved.summary } : null;
    engine.logs = saved.logs.slice(-MAX_LOG_ENTRIES).map((l) => ({ ...l }));
    engine.nextLogId =
      engine.logs.reduce((max, item) => Math.max(max, item.id), 0) + 1;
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
      needs: { ...this.player.needs },
      stepsTaken: this.player.stepsTaken,
      eventRollCounter: this.eventRollCounter,
      nextEventCheckMinute: this.nextEventCheckMinute,
      summary: this.summary ? { ...this.summary } : null,
      logs: this.logs.map((l) => ({ ...l })),
    };
  }

  public getSnapshot(): GameSnapshot {
    return {
      seed: this.world.seed,
      status: this.status,
      speed: this.speed,
      clock: { ...this.clock },
      player: {
        ...this.player,
        path: this.player.path.map((p) => ({ ...p })),
        activeAction: this.player.activeAction ? { ...this.player.activeAction } : null,
        needs: { ...this.player.needs },
      },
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

  public setTargetTile(tx: number, ty: number): boolean {
    if (this.status === 'dead' || this.activeEvent !== null) {
      return false;
    }

    const poi = this.world.getPoiAt(tx, ty);
    if (poi) {
      return this.triggerPoiAction(poi.id);
    }

    if (!this.world.isWalkable(tx, ty)) {
      return false;
    }

    const path = findPath(
      (x, y) => this.world.isWalkable(x, y),
      { tx: this.player.tileX, ty: this.player.tileY },
      { tx, ty },
    );

    if (path.length === 0) {
      return false;
    }

    this.player.activeAction = null;
    this.player.pendingPoiId = null;
    this.player.path = path;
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

    const { alreadyAdjacent, path } = findPathToAdjacent(
      (x, y) => this.world.isWalkable(x, y),
      { tx: this.player.tileX, ty: this.player.tileY },
      { tx: poi.tx, ty: poi.ty },
    );

    if (alreadyAdjacent) {
      this.player.path = [];
      this.player.pendingPoiId = null;
      return this.startPoiAction(poi);
    }

    if (path.length === 0) {
      return false;
    }

    this.player.activeAction = null;
    this.player.path = path;
    this.player.pendingPoiId = poi.id;
    return true;
  }

  public cancelAction(): void {
    if (this.status === 'dead' || this.activeEvent !== null) {
      return;
    }
    this.player.activeAction = null;
    this.player.pendingPoiId = null;
    this.player.path = [];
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

  /**
   * Advances simulation by dtSeconds (INV-SIM-01).
   */
  public step(dtSeconds: number): void {
    if (
      this.status === 'dead' ||
      this.speed === 0 ||
      this.activeEvent !== null ||
      dtSeconds <= 0
    ) {
      return;
    }

    const clampedDt = Math.min(dtSeconds, MAX_STEP_DT_SECONDS);
    const effectiveDt = clampedDt * this.speed;
    const deltaGameMinutes = effectiveDt * GAME_MINUTES_PER_REAL_SECOND;
    const deltaHours = deltaGameMinutes / 60;

    this.clock = advanceClock(this.clock, deltaGameMinutes);

    if (this.player.activeAction) {
      this.advanceActiveAction(deltaGameMinutes);
    } else if (this.player.path.length > 0) {
      this.advanceMovement(effectiveDt);
    }

    this.applyNeedChanges(deltaHours);
    this.checkPermadeath();

    if (this.status === 'alive') {
      this.checkRandomEvents();
    }
  }

  private checkRandomEvents(): void {
    if (!this.enableRandomEvents || this.activeEvent !== null) {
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
        (tx, ty) => this.world.isWalkable(tx, ty),
      );
      this.player.path = [];
      this.player.pendingPoiId = null;
      this.player.activeAction = null;
      this.activeEvent = createHostileStrangerEvent(npcTile, this.player.needs);
      this.pushLog('Um desconhecido armado surgiu no seu caminho!');
    }
  }

  private startPoiAction(poi: Poi): boolean {
    if (poi.kind === 'market') {
      if (this.player.needs.money < MARKET_MEAL_COST) {
        this.pushLog(`Sem dinheiro suficiente ($${MARKET_MEAL_COST}) para comer em ${poi.name}.`);
        return false;
      }
      this.player.needs.money = Math.max(0, this.player.needs.money - MARKET_MEAL_COST);
      this.pushLog(`Comprou refeição em ${poi.name} (-$${MARKET_MEAL_COST}).`);
    } else if (poi.kind === 'home') {
      this.pushLog(`Descansando em ${poi.name}...`);
    } else if (poi.kind === 'work') {
      this.pushLog(`Iniciou turno em ${poi.name}...`);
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

  private advanceActiveAction(deltaGameMinutes: number): void {
    const action = this.player.activeAction;
    if (!action) {
      return;
    }

    const appliedMinutes = Math.min(deltaGameMinutes, action.remainingMinutes);
    const fraction = appliedMinutes / action.totalMinutes;
    const needs = this.player.needs;

    if (action.kind === 'home') {
      needs.energy = clampNeed(needs.energy + 48 * fraction);
      if (needs.hunger > 50 && needs.energy > 50) {
        needs.health = clampNeed(needs.health + 15 * fraction);
      }
    } else if (action.kind === 'work') {
      needs.energy = clampNeed(needs.energy - 22 * fraction);
      needs.hunger = clampNeed(needs.hunger - 14 * fraction);
    } else if (action.kind === 'market') {
      needs.hunger = clampNeed(needs.hunger + 50 * fraction);
    }

    action.remainingMinutes -= appliedMinutes;

    if (action.remainingMinutes <= 0.001) {
      if (action.kind === 'work') {
        needs.money += WORK_SHIFT_PAY;
        this.pushLog(`Turno concluído em ${action.poiName} (+$${WORK_SHIFT_PAY}).`);
      } else if (action.kind === 'home') {
        this.pushLog(`Descanso concluído em ${action.poiName}.`);
      } else if (action.kind === 'market') {
        this.pushLog(`Refeição concluída em ${action.poiName}.`);
      }
      this.player.activeAction = null;
    }
  }

  private advanceMovement(effectiveDt: number): void {
    let remainingMove = effectiveDt * WALK_TILES_PER_REAL_SECOND;

    while (remainingMove > 0 && this.player.path.length > 0) {
      const nextTile = this.player.path[0]!;
      const dx = nextTile.tx - this.player.x;
      const dy = nextTile.ty - this.player.y;
      const dist = Math.hypot(dx, dy);

      if (dist <= remainingMove) {
        this.player.x = nextTile.tx;
        this.player.y = nextTile.ty;
        this.player.tileX = nextTile.tx;
        this.player.tileY = nextTile.ty;
        this.player.path.shift();
        this.player.stepsTaken += 1;
        remainingMove -= dist;
      } else {
        this.player.x += (dx / dist) * remainingMove;
        this.player.y += (dy / dist) * remainingMove;
        remainingMove = 0;
      }
    }

    if (this.player.path.length === 0 && this.player.pendingPoiId) {
      const pendingId = this.player.pendingPoiId;
      this.player.pendingPoiId = null;
      const poi = this.world.getPoiById(pendingId);
      if (poi) {
        this.startPoiAction(poi);
      }
    }
  }

  private applyNeedChanges(deltaHours: number): void {
    const needs = this.player.needs;
    const isMoving = this.player.path.length > 0;
    const isResting = this.player.activeAction?.kind === 'home';

    needs.hunger = clampNeed(needs.hunger - BASE_HUNGER_DECAY_PER_HOUR * deltaHours);

    if (!isResting) {
      const energyRate =
        BASE_ENERGY_DECAY_PER_HOUR + (isMoving ? WALKING_ENERGY_EXTRA_PER_HOUR : 0);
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
