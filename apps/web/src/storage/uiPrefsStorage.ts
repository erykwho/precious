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

export type AudioChannel = 'master' | 'ambience' | 'sfx' | 'ui';

export interface AudioVolumes {
  master: number;
  ambience: number;
  sfx: number;
  ui: number;
}

export const DEFAULT_AUDIO_VOLUMES: AudioVolumes = {
  master: 0.75,
  ambience: 0.65,
  sfx: 0.8,
  ui: 0.6,
};

const AUDIO_VOLUME_KEYS: Record<AudioChannel, string> = {
  master: 'precious:vol:master',
  ambience: 'precious:vol:ambience',
  sfx: 'precious:vol:sfx',
  ui: 'precious:vol:ui',
};

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function loadAudioVolumes(storage?: StorageLike | null): AudioVolumes {
  const store = resolveStorage(storage);
  if (!store) {
    return { ...DEFAULT_AUDIO_VOLUMES };
  }
  const read = (ch: AudioChannel): number => {
    try {
      const raw = store.getItem(AUDIO_VOLUME_KEYS[ch]);
      if (raw === null) return DEFAULT_AUDIO_VOLUMES[ch];
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? clampUnit(parsed) : DEFAULT_AUDIO_VOLUMES[ch];
    } catch {
      return DEFAULT_AUDIO_VOLUMES[ch];
    }
  };
  return {
    master: read('master'),
    ambience: read('ambience'),
    sfx: read('sfx'),
    ui: read('ui'),
  };
}

export function saveAudioVolume(
  channel: AudioChannel,
  value: number,
  storage?: StorageLike | null,
): boolean {
  const store = resolveStorage(storage);
  if (!store) {
    return false;
  }
  try {
    store.setItem(AUDIO_VOLUME_KEYS[channel], clampUnit(value).toFixed(2));
    return true;
  } catch {
    return false;
  }
}

const ONBOARDING_DISMISSED_KEY = 'precious:onboardingDismissed';

export function loadOnboardingDismissed(storage?: StorageLike | null): boolean {
  const store = resolveStorage(storage);
  if (!store) {
    return false;
  }
  try {
    return store.getItem(ONBOARDING_DISMISSED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveOnboardingDismissed(value: boolean, storage?: StorageLike | null): boolean {
  const store = resolveStorage(storage);
  if (!store) {
    return false;
  }
  try {
    store.setItem(ONBOARDING_DISMISSED_KEY, String(value));
    return true;
  } catch {
    return false;
  }
}

const FOOT_CAMERA_MODE_KEY = 'precious:cam:foot';
const VEHICLE_CAMERA_MODE_KEY = 'precious:cam:vehicle';

export function loadCameraModePrefs(storage?: StorageLike | null): {
  footMode: 'isometric' | 'third_person' | 'first_person';
  vehicleMode: 'third_person' | 'first_person';
} {
  const store = resolveStorage(storage);
  const fallback = {
    footMode: 'isometric' as const,
    vehicleMode: 'third_person' as const,
  };
  if (!store) return fallback;
  try {
    const fRaw = store.getItem(FOOT_CAMERA_MODE_KEY);
    const vRaw = store.getItem(VEHICLE_CAMERA_MODE_KEY);
    const footMode =
      fRaw === 'first_person' || fRaw === 'third_person' || fRaw === 'isometric'
        ? fRaw
        : 'isometric';
    const vehicleMode = vRaw === 'first_person' ? 'first_person' : 'third_person';
    return { footMode, vehicleMode };
  } catch {
    return fallback;
  }
}

export function saveCameraModePrefs(
  prefs: {
    footMode: 'isometric' | 'third_person' | 'first_person';
    vehicleMode: 'third_person' | 'first_person';
  },
  storage?: StorageLike | null,
): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.setItem(FOOT_CAMERA_MODE_KEY, prefs.footMode);
    store.setItem(VEHICLE_CAMERA_MODE_KEY, prefs.vehicleMode);
    return true;
  } catch {
    return false;
  }
}

export type TouchControlsMode = 'auto' | 'always' | 'off';

const TOUCH_CONTROLS_MODE_KEY = 'precious:touchControlsMode';

export function loadTouchControlsMode(storage?: StorageLike | null): TouchControlsMode {
  const store = resolveStorage(storage);
  if (!store) return 'auto';
  try {
    const raw = store.getItem(TOUCH_CONTROLS_MODE_KEY);
    if (raw === 'always' || raw === 'off' || raw === 'auto') {
      return raw;
    }
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function saveTouchControlsMode(
  mode: TouchControlsMode,
  storage?: StorageLike | null,
): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.setItem(TOUCH_CONTROLS_MODE_KEY, mode);
    return true;
  } catch {
    return false;
  }
}

export type GraphicsQuality = 'low' | 'medium' | 'high';

export const GRAPHICS_QUALITY_OPTIONS: ReadonlyArray<GraphicsQuality> = ['low', 'medium', 'high'];

const GRAPHICS_QUALITY_KEY = 'precious:graphicsQuality';

export function loadGraphicsQuality(storage?: StorageLike | null): GraphicsQuality {
  const store = resolveStorage(storage);
  if (!store) return 'high';
  try {
    const raw = store.getItem(GRAPHICS_QUALITY_KEY);
    if (raw === 'low' || raw === 'medium' || raw === 'high') {
      return raw;
    }
    return 'high';
  } catch {
    return 'high';
  }
}

export function saveGraphicsQuality(
  quality: GraphicsQuality,
  storage?: StorageLike | null,
): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.setItem(GRAPHICS_QUALITY_KEY, quality);
    return true;
  } catch {
    return false;
  }
}

const RADIO_ENABLED_KEY = 'precious:radioEnabled';

export function loadRadioEnabled(storage?: StorageLike | null): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    return store.getItem(RADIO_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveRadioEnabled(value: boolean, storage?: StorageLike | null): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.setItem(RADIO_ENABLED_KEY, String(value));
    return true;
  } catch {
    return false;
  }
}
