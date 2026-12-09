import { GameClock, GameSpeed } from '../clock/clock.js';
import { ActiveRandomEvent } from '../events/types.js';
import { PoiKind, TileCoord } from '../world/types.js';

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

export interface ActiveAction {
  kind: PoiKind;
  poiId: string;
  poiName: string;
  remainingMinutes: number;
  totalMinutes: number;
}

export interface PlayerState {
  /** Continuous tile coordinates for smooth isometric interpolation */
  x: number;
  y: number;
  /** Discrete current tile coordinates */
  tileX: number;
  tileY: number;
  path: TileCoord[];
  pendingPoiId: string | null;
  activeAction: ActiveAction | null;
  needs: Needs;
  stepsTaken: number;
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
  clock: GameClock;
  player: PlayerState;
  activeEvent: ActiveRandomEvent | null;
  summary: LifeSummary | null;
  logs: ReadonlyArray<LogEntry>;
}
