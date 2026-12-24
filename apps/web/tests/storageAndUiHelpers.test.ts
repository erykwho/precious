import { describe, expect, it, vi } from 'vitest';
import {
  GameEngine,
  LifeSummary,
  NpcRelationshipMemory,
  SAVE_SCHEMA_VERSION,
  WORLD_SIZE_TILES,
  getFixedWorld,
} from '@precious/core';
import {
  CURRENT_LIFE_KEY,
  LocalStorageAdapter,
  MEMORIAL_KEY,
  isValidLifeSummary,
} from '../src/storage/localStorageAdapter';
import { decidePersistAction } from '../src/storage/saveGuard';
import {
  DEFAULT_AUDIO_VOLUMES,
  StorageLike,
  loadAudioVolumes,
  loadGraphicsQuality,
  loadOnboardingDismissed,
  loadUiPref,
  loadUiPrefs,
  saveAudioVolume,
  saveGraphicsQuality,
  saveOnboardingDismissed,
  saveUiPref,
} from '../src/storage/uiPrefsStorage';
import { BUILDING_MAP_COLORS } from '../src/ui/buildingMapColors';
import { formatCompactMoney } from '../src/ui/Hud';
import { filterRelationships } from '../src/ui/RelationshipsModal';
import {
  WORLD_MAP_CANVAS_PX,
  computeWorldMapScale,
  tileToWorldMapPx,
} from '../src/ui/WorldMapModal';

function createMemoryStorage(options?: { throwOnSet?: boolean; throwOnGet?: boolean }): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      if (options?.throwOnGet) {
        throw new Error('SecurityError');
      }
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      if (options?.throwOnSet) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
  };
}

function makeSummary(overrides: Partial<LifeSummary> = {}): LifeSummary {
  return {
    seed: 'vida-test-1',
    daysLived: 5,
    finalAge: 18,
    finalMoney: 120,
    stepsTaken: 420,
    causeOfDeath: 'starvation',
    ...overrides,
  };
}

function makeRelationship(overrides: Partial<NpcRelationshipMemory> = {}): NpcRelationshipMemory {
  return {
    personaId: 'npc-1',
    npcName: 'Ana Clara',
    npcOccupation: 'Padeira',
    npcProfile: 'extrovertido',
    affinity: 50,
    tier: 'amigo',
    tierLabel: 'Amigo',
    meetingsCount: 4,
    firstMetDay: 1,
    lastMetDay: 3,
    lastMetMinute: 600,
    knownTopics: ['clima'],
    memories: [{ day: 1, kind: 'first_meeting', summary: 'Conheceu Ana Clara em Vila Aurora.' }],
    ...overrides,
  };
}

function withThrowingWindowLocalStorage<T>(fn: () => T): T {
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const securityError = new Error('The operation is insecure.');
  securityError.name = 'SecurityError';
  const restrictedWindow = {
    get localStorage(): StorageLike {
      throw securityError;
    },
  };
  Object.defineProperty(globalThis, 'window', {
    value: restrictedWindow,
    configurable: true,
    writable: true,
  });
  const restore = () => {
    if (originalDescriptor) {
      Object.defineProperty(globalThis, 'window', originalDescriptor);
    } else {
      delete (globalThis as { window?: unknown }).window;
    }
  };
  try {
    const result = fn();
    if (result instanceof Promise) {
      return result.finally(restore) as T;
    }
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

describe('LocalStorageAdapter', () => {
  it('saves, loads, and clears current life round-trip', async () => {
    const store = createMemoryStorage();
    const adapter = new LocalStorageAdapter({ storage: store });
    const engine = new GameEngine({ seed: 'vida-roundtrip' });
    const saved = engine.serialize();

    await adapter.saveCurrentLife(saved);
    const loaded = await adapter.loadCurrentLife();
    expect(loaded).not.toBeNull();
    expect(loaded?.seed).toBe('vida-roundtrip');
    expect(loaded?.schemaVersion).toBe(SAVE_SCHEMA_VERSION);

    await adapter.clearCurrentLife();
    expect(await adapter.loadCurrentLife()).toBeNull();
  });

  it('returns null for corrupted JSON and runs migrateSave hook for mismatched schemaVersion', async () => {
    const store = createMemoryStorage();
    const adapterDefault = new LocalStorageAdapter({ storage: store });

    store.setItem(CURRENT_LIFE_KEY, '{not-valid-json');
    expect(await adapterDefault.loadCurrentLife()).toBeNull();

    store.setItem(CURRENT_LIFE_KEY, JSON.stringify({ schemaVersion: 0, seed: 'legacy-seed' }));
    expect(await adapterDefault.loadCurrentLife()).toBeNull();

    const migratedState = new GameEngine({ seed: 'migrated-seed' }).serialize();
    const migrateSave = vi.fn(() => migratedState);
    const adapterWithMigration = new LocalStorageAdapter({ storage: store, migrateSave });
    const loaded = await adapterWithMigration.loadCurrentLife();
    expect(migrateSave).toHaveBeenCalledTimes(1);
    expect(loaded?.seed).toBe('migrated-seed');
  });

  it('filters out corrupted LifeSummary entries in loadMemorial and preserves valid ones', async () => {
    const store = createMemoryStorage();
    const adapter = new LocalStorageAdapter({ storage: store });
    const valid = makeSummary({ seed: 'vida-ok', daysLived: 12 });

    store.setItem(
      MEMORIAL_KEY,
      JSON.stringify([
        valid,
        null,
        { seed: '', daysLived: 2, finalAge: 18, finalMoney: 10, stepsTaken: 5, causeOfDeath: 'old_age' },
        { seed: 'bad-cause', daysLived: 2, finalAge: 18, finalMoney: 10, stepsTaken: 5, causeOfDeath: 'meteor' },
        { seed: 'nan-days', daysLived: Number.NaN, finalAge: 18, finalMoney: 10, stepsTaken: 5, causeOfDeath: 'starvation' },
        { seed: 'missing-fields' },
      ]),
    );

    const list = await adapter.loadMemorial();
    expect(list).toHaveLength(1);
    expect(list[0]?.seed).toBe('vida-ok');
    expect(isValidLifeSummary(valid)).toBe(true);
    expect(isValidLifeSummary({ seed: 'x', causeOfDeath: 'unknown' })).toBe(false);
  });

  it('invokes onQuotaError callback when saveCurrentLife or appendMemorial hits storage quota', async () => {
    const store = createMemoryStorage({ throwOnSet: true });
    const onQuotaError = vi.fn();
    const adapter = new LocalStorageAdapter({ storage: store, onQuotaError });

    const saved = new GameEngine({ seed: 'vida-quota' }).serialize();
    await adapter.saveCurrentLife(saved);
    expect(onQuotaError).toHaveBeenCalledWith(expect.any(Error), 'saveCurrentLife');

    await adapter.appendMemorial(makeSummary({ seed: 'vida-quota' }));
    expect(onQuotaError).toHaveBeenCalledWith(expect.any(Error), 'appendMemorial');
  });

  it('never throws when window.localStorage getter itself throws SecurityError', async () => {
    const adapter = new LocalStorageAdapter();
    const saved = new GameEngine({ seed: 'vida-restricted' }).serialize();
    const summary = makeSummary({ seed: 'vida-restricted' });

    await withThrowingWindowLocalStorage(async () => {
      await expect(adapter.loadCurrentLife()).resolves.toBeNull();
      await expect(adapter.loadMemorial()).resolves.toEqual([]);
      await expect(adapter.saveCurrentLife(saved)).resolves.toBeUndefined();
      await expect(adapter.clearCurrentLife()).resolves.toBeUndefined();
      await expect(adapter.appendMemorial(summary)).resolves.toBeUndefined();
    });
  });
});

describe('decidePersistAction (phantom-save & permadeath guard)', () => {
  it('skips saving before engine mount or on unstarted MainMenu (prevents StrictMode/beforeunload phantom save)', () => {
    expect(
      decidePersistAction({ hasEngine: false, isAlive: false, menuOpen: true, hasPersistedSave: false }),
    ).toBe('skip');
    expect(
      decidePersistAction({ hasEngine: true, isAlive: true, menuOpen: true, hasPersistedSave: false }),
    ).toBe('skip');
  });

  it('saves alive gameplay and alive existing save on menu, and clears dead persisted save', () => {
    expect(
      decidePersistAction({ hasEngine: true, isAlive: true, menuOpen: false, hasPersistedSave: true }),
    ).toBe('save');
    expect(
      decidePersistAction({ hasEngine: true, isAlive: true, menuOpen: false, hasPersistedSave: false }),
    ).toBe('save');
    expect(
      decidePersistAction({ hasEngine: true, isAlive: true, menuOpen: true, hasPersistedSave: true }),
    ).toBe('save');
    expect(
      decidePersistAction({ hasEngine: true, isAlive: false, menuOpen: false, hasPersistedSave: true }),
    ).toBe('clear');
    expect(
      decidePersistAction({ hasEngine: true, isAlive: false, menuOpen: true, hasPersistedSave: true }),
    ).toBe('clear');
    expect(
      decidePersistAction({ hasEngine: true, isAlive: false, menuOpen: false, hasPersistedSave: false }),
    ).toBe('skip');
  });
});

describe('uiPrefsStorage', () => {
  it('returns defaults when empty and persists boolean toggles', () => {
    const store = createMemoryStorage();
    expect(loadUiPrefs(store)).toEqual({
      minimapVisible: true,
      showLogs: true,
      devMode: false,
      soundEnabled: true,
    });

    expect(saveUiPref('minimapVisible', false, store)).toBe(true);
    expect(saveUiPref('showLogs', false, store)).toBe(true);
    expect(saveUiPref('devMode', true, store)).toBe(true);
    expect(saveUiPref('soundEnabled', false, store)).toBe(true);

    expect(loadUiPrefs(store)).toEqual({
      minimapVisible: false,
      showLogs: false,
      devMode: true,
      soundEnabled: false,
    });
  });

  it('falls back gracefully when storage throws or is unavailable', () => {
    const throwingStore = createMemoryStorage({ throwOnGet: true, throwOnSet: true });
    expect(loadUiPref('minimapVisible', throwingStore)).toBe(true);
    expect(loadUiPref('devMode', throwingStore)).toBe(false);
    expect(saveUiPref('devMode', true, throwingStore)).toBe(false);
    expect(loadUiPrefs(null)).toEqual({
      minimapVisible: true,
      showLogs: true,
      devMode: false,
      soundEnabled: true,
    });
  });

  it('returns fallback defaults and never throws when window.localStorage getter throws SecurityError', () => {
    withThrowingWindowLocalStorage(() => {
      expect(loadUiPref('minimapVisible')).toBe(true);
      expect(loadUiPref('showLogs')).toBe(true);
      expect(loadUiPref('devMode')).toBe(false);
      expect(loadUiPrefs()).toEqual({
        minimapVisible: true,
        showLogs: true,
        devMode: false,
        soundEnabled: true,
      });
      expect(saveUiPref('devMode', true)).toBe(false);
    });
  });

  it('persists and clamps separate audio mixer channel volumes cleanly', () => {
    const store = createMemoryStorage();
    expect(loadAudioVolumes(store)).toEqual(DEFAULT_AUDIO_VOLUMES);

    expect(saveAudioVolume('master', 1.5, store)).toBe(true);
    expect(saveAudioVolume('ambience', -0.2, store)).toBe(true);
    expect(saveAudioVolume('sfx', 0.45, store)).toBe(true);
    expect(saveAudioVolume('ui', Number.NaN, store)).toBe(true);

    expect(loadAudioVolumes(store)).toEqual({
      master: 1,
      ambience: 0,
      sfx: 0.45,
      ui: 0,
    });
    expect(loadAudioVolumes(null)).toEqual(DEFAULT_AUDIO_VOLUMES);
  });

  it('persists onboarding dismissal flag and defaults to false safely', () => {
    const store = createMemoryStorage();
    expect(loadOnboardingDismissed(store)).toBe(false);
    expect(saveOnboardingDismissed(true, store)).toBe(true);
    expect(loadOnboardingDismissed(store)).toBe(true);
    expect(saveOnboardingDismissed(false, store)).toBe(true);
    expect(loadOnboardingDismissed(store)).toBe(false);
    expect(loadOnboardingDismissed(null)).toBe(false);
    expect(saveOnboardingDismissed(true, null)).toBe(false);
  });

  it('persists graphicsQuality (low/medium/high) and sanitizes invalid/unavailable storage safely', () => {
    const store = createMemoryStorage();
    expect(loadGraphicsQuality(store)).toBe('high');
    expect(saveGraphicsQuality('low', store)).toBe(true);
    expect(loadGraphicsQuality(store)).toBe('low');
    expect(saveGraphicsQuality('medium', store)).toBe(true);
    expect(loadGraphicsQuality(store)).toBe('medium');
    expect(saveGraphicsQuality('high', store)).toBe(true);
    expect(loadGraphicsQuality(store)).toBe('high');

    store.setItem('precious:graphicsQuality', 'ultra-invalid');
    expect(loadGraphicsQuality(store)).toBe('high');

    const throwingStore = createMemoryStorage({ throwOnGet: true, throwOnSet: true });
    expect(loadGraphicsQuality(throwingStore)).toBe('high');
    expect(saveGraphicsQuality('low', throwingStore)).toBe(false);
    expect(loadGraphicsQuality(null)).toBe('high');
    expect(saveGraphicsQuality('low', null)).toBe(false);

    withThrowingWindowLocalStorage(() => {
      expect(loadGraphicsQuality()).toBe('high');
      expect(saveGraphicsQuality('low')).toBe(false);
    });
  });
});

describe('formatCompactMoney', () => {
  it('formats normal amounts under $10k as exact rounded integers', () => {
    expect(formatCompactMoney(0)).toBe('$0');
    expect(formatCompactMoney(40)).toBe('$40');
    expect(formatCompactMoney(9999)).toBe('$9999');
  });

  it('formats amounts >= $10k with compact k/M suffixes', () => {
    expect(formatCompactMoney(10_000)).toBe('$10k');
    expect(formatCompactMoney(12_500)).toBe('$12.5k');
    expect(formatCompactMoney(150_000)).toBe('$150k');
    expect(formatCompactMoney(999_500)).toBe('$1M');
    expect(formatCompactMoney(1_000_000)).toBe('$1M');
    expect(formatCompactMoney(1_200_000)).toBe('$1.2M');
    expect(formatCompactMoney(125_400_000)).toBe('$125M');
  });

  it('handles negative and non-finite inputs safely', () => {
    expect(formatCompactMoney(-50)).toBe('-$50');
    expect(formatCompactMoney(-25_000)).toBe('-$25k');
    expect(formatCompactMoney(Number.NaN)).toBe('$0');
    expect(formatCompactMoney(Number.POSITIVE_INFINITY)).toBe('$0');
  });
});

describe('filterRelationships', () => {
  const sample: NpcRelationshipMemory[] = [
    makeRelationship({
      personaId: 'p1',
      npcName: 'Ana Clara',
      npcOccupation: 'Padeira',
      affinity: 75,
      tier: 'melhor_amigo',
      tierLabel: 'Melhor Amigo',
    }),
    makeRelationship({
      personaId: 'p2',
      npcName: 'Bruno Souza',
      npcOccupation: 'Mecânico',
      affinity: 45,
      tier: 'amigo',
      tierLabel: 'Amigo',
    }),
    makeRelationship({
      personaId: 'p3',
      npcName: 'Carla Dias',
      npcOccupation: 'Médica',
      affinity: 20,
      tier: 'conhecido',
      tierLabel: 'Conhecido',
    }),
    makeRelationship({
      personaId: 'p4',
      npcName: 'Diego Lima',
      npcOccupation: 'Carteiro',
      affinity: 0,
      tier: 'desconhecido',
      tierLabel: 'Desconhecido',
    }),
    makeRelationship({
      personaId: 'p5',
      npcName: 'Elena Costa',
      npcOccupation: 'Bibliotecária',
      affinity: -25,
      tier: 'desconfiado',
      tierLabel: 'Desconfiado',
    }),
    makeRelationship({
      personaId: 'p6',
      npcName: 'Fábio Rocha',
      npcOccupation: 'Segurança',
      affinity: -60,
      tier: 'hostil',
      tierLabel: 'Hostil',
    }),
  ];

  it('filters by tier buckets accurately', () => {
    expect(filterRelationships(sample, '', 'all').map((r) => r.personaId)).toEqual([
      'p1',
      'p2',
      'p3',
      'p4',
      'p5',
      'p6',
    ]);
    expect(filterRelationships(sample, '', 'friends').map((r) => r.personaId)).toEqual(['p1', 'p2']);
    expect(filterRelationships(sample, '', 'acquaintances').map((r) => r.personaId)).toEqual([
      'p3',
      'p4',
    ]);
    expect(filterRelationships(sample, '', 'tense').map((r) => r.personaId)).toEqual(['p5', 'p6']);
  });

  it('filters by case-insensitive name, occupation, and combined tier', () => {
    expect(filterRelationships(sample, '  padeira ', 'all').map((r) => r.personaId)).toEqual(['p1']);
    expect(filterRelationships(sample, 'elena', 'tense').map((r) => r.personaId)).toEqual(['p5']);
    expect(filterRelationships(sample, 'elena', 'friends')).toHaveLength(0);
    expect(filterRelationships(sample, 'mecânico', 'friends').map((r) => r.personaId)).toEqual([
      'p2',
    ]);
  });

  it('matches Portuguese names and occupations regardless of diacritics', () => {
    expect(filterRelationships(sample, 'fabio', 'all').map((r) => r.personaId)).toEqual(['p6']);
    expect(filterRelationships(sample, 'Fábio', 'all').map((r) => r.personaId)).toEqual(['p6']);
    expect(filterRelationships(sample, 'mecanico', 'all').map((r) => r.personaId)).toEqual(['p2']);
    expect(filterRelationships(sample, 'bibliotecaria', 'all').map((r) => r.personaId)).toEqual(['p5']);
    expect(filterRelationships(sample, 'seguranca', 'tense').map((r) => r.personaId)).toEqual(['p6']);
    expect(filterRelationships(sample, 'medica', 'acquaintances').map((r) => r.personaId)).toEqual([
      'p3',
    ]);
  });
});

describe('WorldMapModal scaling & BUILDING_MAP_COLORS', () => {
  it('scales WorldMapModal coordinates into fixed 384px canvas for any world size', () => {
    expect(WORLD_MAP_CANVAS_PX).toBe(384);
    const scale288 = computeWorldMapScale(WORLD_SIZE_TILES);
    expect(scale288).toBeCloseTo(384 / WORLD_SIZE_TILES, 6);
    expect(tileToWorldMapPx(0, 288)).toBeCloseTo(0.5 * (384 / 288), 5);
    expect(tileToWorldMapPx(287, 288)).toBeLessThan(384);
    expect(tileToWorldMapPx(287, 288)).toBeGreaterThan(380);
  });

  it('provides a valid hex map color for every building kind in the fixed world', () => {
    const kinds = new Set(getFixedWorld().buildings.map((b) => b.kind));
    expect(kinds.size).toBeGreaterThan(0);
    for (const kind of kinds) {
      expect(BUILDING_MAP_COLORS[kind]).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
