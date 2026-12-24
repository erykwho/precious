export type PersistDecision = 'save' | 'clear' | 'skip';

export interface PersistDecisionInput {
  hasEngine: boolean;
  isAlive: boolean;
  menuOpen: boolean;
  hasPersistedSave: boolean;
}

/**
 * Pure guard preventing phantom saves on unstarted MainMenu / React StrictMode unmount
 * and ensuring dead lives clear CURRENT_LIFE_KEY instead of overwriting with a dead save.
 */
export function decidePersistAction(input: PersistDecisionInput): PersistDecision {
  if (!input.hasEngine) {
    return 'skip';
  }
  if (!input.isAlive) {
    return input.hasPersistedSave ? 'clear' : 'skip';
  }
  if (input.menuOpen && !input.hasPersistedSave) {
    return 'skip';
  }
  return 'save';
}

/**
 * Serialized monotonic write queue preventing older async saves from overwriting
 * newer life generations or resurrecting a cleared save after permadeath.
 */
export class MonotonicSaveQueue {
  private generation = 0;
  private chain: Promise<void> = Promise.resolve();

  public getGeneration(): number {
    return this.generation;
  }

  public advanceGeneration(): number {
    this.generation += 1;
    return this.generation;
  }

  public enqueue(gen: number, op: () => Promise<void>): Promise<void> {
    if (gen < this.generation) {
      return this.chain;
    }
    this.chain = this.chain
      .catch(() => undefined)
      .then(async () => {
        if (gen < this.generation) {
          return;
        }
        await op();
      });
    return this.chain;
  }
}

export const AUTOSAVE_INTERVAL_SEC = 10.0;

/**
 * Prevents late async storage hydration inside init() from overwriting a user-initiated
 * startNewLife() or continueLife() session that bumped lifeGenRef before hydration resolved.
 */
export function shouldApplyInitResult(
  initGen: number,
  currentLifeGen: number,
  cancelled: boolean,
): boolean {
  return !cancelled && initGen === currentLifeGen;
}

/**
 * Schedules non-urgent work off the hot rAF tick via requestIdleCallback when available,
 * falling back cleanly to setTimeout(..., 0). Returns a cancellation function.
 */
export function scheduleIdleTask(task: () => void, timeoutMs = 2000): () => void {
  const g = globalThis as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
  };
  if (typeof g.requestIdleCallback === 'function') {
    const id = g.requestIdleCallback(task, { timeout: timeoutMs });
    return () => {
      g.cancelIdleCallback?.(id);
    };
  }
  const timer = g.setTimeout(task, 0);
  return () => {
    g.clearTimeout(timer);
  };
}

