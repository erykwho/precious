export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface UiPrefs {
  minimapVisible: boolean;
  showLogs: boolean;
  devMode: boolean;
  soundEnabled: boolean;
}

export type UiPrefKey = keyof UiPrefs;

const UI_PREF_KEYS: Record<UiPrefKey, string> = {
  minimapVisible: 'precious:minimapVisible',
  showLogs: 'precious:showLogs',
  devMode: 'precious:devMode',
  soundEnabled: 'precious:soundEnabled',
};

const DEFAULT_UI_PREFS: UiPrefs = {
  minimapVisible: true,
  showLogs: true,
  devMode: false,
  soundEnabled: true,
};

function resolveStorage(override?: StorageLike | null): StorageLike | null {
  if (override !== undefined) {
    return override;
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

export function loadUiPref(key: UiPrefKey, storage?: StorageLike | null): boolean {
  const store = resolveStorage(storage);
  if (!store) {
    return DEFAULT_UI_PREFS[key];
  }
  try {
    const raw = store.getItem(UI_PREF_KEYS[key]);
    if (raw === null) {
      return DEFAULT_UI_PREFS[key];
    }
    return key === 'devMode' ? raw === 'true' : raw !== 'false';
  } catch {
    return DEFAULT_UI_PREFS[key];
  }
}

export function loadUiPrefs(storage?: StorageLike | null): UiPrefs {
  return {
    minimapVisible: loadUiPref('minimapVisible', storage),
    showLogs: loadUiPref('showLogs', storage),
    devMode: loadUiPref('devMode', storage),
    soundEnabled: loadUiPref('soundEnabled', storage),
  };
}

export function saveUiPref(key: UiPrefKey, value: boolean, storage?: StorageLike | null): boolean {
  const store = resolveStorage(storage);
  if (!store) {
    return false;
  }
  try {
    store.setItem(UI_PREF_KEYS[key], String(value));
    return true;
  } catch {
    return false;
  }
}
