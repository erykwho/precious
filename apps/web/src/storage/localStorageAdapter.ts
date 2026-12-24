import {
  DeathCause,
  LifeSummary,
  SAVE_SCHEMA_VERSION,
  SavedLifeState,
  StorageAdapter,
} from '@precious/core';
import type { StorageLike } from './uiPrefsStorage';

export const CURRENT_LIFE_KEY = 'precious:current-life:v1';
export const MEMORIAL_KEY = 'precious:memorial:v1';
const MAX_MEMORIAL_ENTRIES = 50;

const VALID_DEATH_CAUSES: ReadonlySet<string> = new Set<DeathCause>([
  'starvation',
  'exhaustion',
  'old_age',
  'health_failure',
  'npc_attack',
  'car_crash',
]);

export type StorageWriteOperation = 'saveCurrentLife' | 'appendMemorial';

export interface LocalStorageAdapterOptions {
  storage?: StorageLike | null;
  onQuotaError?: (error: unknown, operation: StorageWriteOperation) => void;
  migrateSave?: (raw: Record<string, unknown>) => SavedLifeState | null;
}

export function isValidLifeSummary(value: unknown): value is LifeSummary {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.seed === 'string' &&
    obj.seed.length > 0 &&
    typeof obj.daysLived === 'number' &&
    Number.isFinite(obj.daysLived) &&
    obj.daysLived >= 0 &&
    typeof obj.finalAge === 'number' &&
    Number.isFinite(obj.finalAge) &&
    obj.finalAge >= 0 &&
    typeof obj.finalMoney === 'number' &&
    Number.isFinite(obj.finalMoney) &&
    typeof obj.stepsTaken === 'number' &&
    Number.isFinite(obj.stepsTaken) &&
    obj.stepsTaken >= 0 &&
    typeof obj.causeOfDeath === 'string' &&
    VALID_DEATH_CAUSES.has(obj.causeOfDeath)
  );
}

/**
 * Schema migration hook for older/future save versions.
 * Returns null if the save cannot be migrated safely.
 */
export function migrateSavedLifeState(raw: Record<string, unknown>): SavedLifeState | null {
  if (raw.schemaVersion === SAVE_SCHEMA_VERSION && typeof raw.seed === 'string') {
    return raw as unknown as SavedLifeState;
  }
  return null;
}

/**
 * Browser localStorage implementation of StorageAdapter (INV-ARCH-03).
 * Can be swapped or wrapped with a Vercel API + Neon adapter later without changing core.
 */
export class LocalStorageAdapter implements StorageAdapter {
  private readonly storageOverride?: StorageLike | null;
  private readonly onQuotaError?: (error: unknown, operation: StorageWriteOperation) => void;
  private readonly migrateSave: (raw: Record<string, unknown>) => SavedLifeState | null;

  public constructor(options: LocalStorageAdapterOptions = {}) {
    this.storageOverride = options.storage;
    this.onQuotaError = options.onQuotaError;
    this.migrateSave = options.migrateSave ?? migrateSavedLifeState;
  }

  private getStorage(): StorageLike | null {
    if (this.storageOverride !== undefined) {
      return this.storageOverride;
    }
    if (typeof window === 'undefined') {
      return null;
    }
    try {
      return window.localStorage ?? null;
    } catch {
      return null;
    }
  }

  public async loadCurrentLife(): Promise<SavedLifeState | null> {
    const store = this.getStorage();
    if (!store) {
      return null;
    }
    try {
      const raw = store.getItem(CURRENT_LIFE_KEY);
      if (!raw) {
        return null;
      }
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return null;
      }
      const record = parsed as Record<string, unknown>;
      if (record.schemaVersion === SAVE_SCHEMA_VERSION && typeof record.seed === 'string') {
        return record as unknown as SavedLifeState;
      }
      return this.migrateSave(record);
    } catch {
      return null;
    }
  }

  public async saveCurrentLife(state: SavedLifeState): Promise<void> {
    const store = this.getStorage();
    if (!store) {
      return;
    }
    try {
      store.setItem(CURRENT_LIFE_KEY, JSON.stringify(state));
    } catch (error) {
      this.onQuotaError?.(error, 'saveCurrentLife');
    }
  }

  public async clearCurrentLife(): Promise<void> {
    const store = this.getStorage();
    if (!store) {
      return;
    }
    try {
      store.removeItem(CURRENT_LIFE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  public async loadMemorial(): Promise<LifeSummary[]> {
    const store = this.getStorage();
    if (!store) {
      return [];
    }
    try {
      const raw = store.getItem(MEMORIAL_KEY);
      if (!raw) {
        return [];
      }
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed.filter(isValidLifeSummary).slice(0, MAX_MEMORIAL_ENTRIES);
    } catch {
      return [];
    }
  }

  public async appendMemorial(summary: LifeSummary): Promise<void> {
    const store = this.getStorage();
    if (!store || !isValidLifeSummary(summary)) {
      return;
    }
    const existing = await this.loadMemorial();
    const updated = [summary, ...existing].slice(0, MAX_MEMORIAL_ENTRIES);
    try {
      store.setItem(MEMORIAL_KEY, JSON.stringify(updated));
    } catch (error) {
      this.onQuotaError?.(error, 'appendMemorial');
    }
  }
}
