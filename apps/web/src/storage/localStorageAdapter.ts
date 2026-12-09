import {
  LifeSummary,
  SAVE_SCHEMA_VERSION,
  SavedLifeState,
  StorageAdapter,
} from '@precious/core';

const CURRENT_LIFE_KEY = 'precious:current-life:v1';
const MEMORIAL_KEY = 'precious:memorial:v1';
const MAX_MEMORIAL_ENTRIES = 50;

/**
 * Browser localStorage implementation of StorageAdapter (INV-ARCH-03).
 * Can be swapped or wrapped with a Vercel API + Neon adapter later without changing core.
 */
export class LocalStorageAdapter implements StorageAdapter {
  public async loadCurrentLife(): Promise<SavedLifeState | null> {
    try {
      const raw = window.localStorage.getItem(CURRENT_LIFE_KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<SavedLifeState>;
      if (parsed.schemaVersion !== SAVE_SCHEMA_VERSION || typeof parsed.seed !== 'string') {
        return null;
      }
      return parsed as SavedLifeState;
    } catch {
      return null;
    }
  }

  public async saveCurrentLife(state: SavedLifeState): Promise<void> {
    try {
      window.localStorage.setItem(CURRENT_LIFE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors in private browsing modes
    }
  }

  public async clearCurrentLife(): Promise<void> {
    try {
      window.localStorage.removeItem(CURRENT_LIFE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  public async loadMemorial(): Promise<LifeSummary[]> {
    try {
      const raw = window.localStorage.getItem(MEMORIAL_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as LifeSummary[]) : [];
    } catch {
      return [];
    }
  }

  public async appendMemorial(summary: LifeSummary): Promise<void> {
    const existing = await this.loadMemorial();
    const updated = [summary, ...existing].slice(0, MAX_MEMORIAL_ENTRIES);
    try {
      window.localStorage.setItem(MEMORIAL_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage errors
    }
  }
}
