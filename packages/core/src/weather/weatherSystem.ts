import { createPrng, hashCoords, hashSeed } from '../rng/prng.js';

export type WeatherKind = 'clear' | 'overcast' | 'rain' | 'storm';

export interface WeatherState {
  kind: WeatherKind;
  /** Visual intensity in [0, 1] (0 for clear, 0.25-0.45 overcast, 0.55-0.85 rain, 0.85-1.0 storm) */
  intensity: number;
  /** Monotonic elapsed game minute (clock.elapsedMinutes) when next weather transition occurs */
  nextChangeMinute: number;
}

export const WEATHER_KINDS: ReadonlyArray<WeatherKind> = ['clear', 'overcast', 'rain', 'storm'];

export const WEATHER_LABELS: Record<WeatherKind, string> = {
  clear: 'Céu Limpo',
  overcast: 'Nublado',
  rain: 'Chuva',
  storm: 'Tempestade',
};

export const MIN_WEATHER_DURATION_MINUTES = 120; // 2 in-game hours
export const MAX_WEATHER_DURATION_MINUTES = 360; // 6 in-game hours

const WEATHER_SEED_SALT = 0x57454154; // 'WEAT'
const MAX_CATCHUP_STEPS = 256;

const WEATHER_KIND_INDEX: Record<WeatherKind, number> = {
  clear: 0,
  overcast: 1,
  rain: 2,
  storm: 3,
};

const WEATHER_TRANSITIONS: Record<WeatherKind, ReadonlyArray<readonly [WeatherKind, number]>> = {
  clear: [
    ['clear', 0.45],
    ['overcast', 0.35],
    ['rain', 0.16],
    ['storm', 0.04],
  ],
  overcast: [
    ['clear', 0.35],
    ['overcast', 0.25],
    ['rain', 0.28],
    ['storm', 0.12],
  ],
  rain: [
    ['clear', 0.15],
    ['overcast', 0.35],
    ['rain', 0.30],
    ['storm', 0.20],
  ],
  storm: [
    ['clear', 0.10],
    ['overcast', 0.35],
    ['rain', 0.40],
    ['storm', 0.15],
  ],
};

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function rollIntensity(kind: WeatherKind, rng: () => number): number {
  switch (kind) {
    case 'clear':
      return 0;
    case 'overcast':
      return round3(0.25 + rng() * 0.20);
    case 'rain':
      return round3(0.55 + rng() * 0.30);
    case 'storm':
      return round3(0.85 + rng() * 0.15);
  }
}

function rollDurationMinutes(rng: () => number): number {
  const span = MAX_WEATHER_DURATION_MINUTES - MIN_WEATHER_DURATION_MINUTES + 1;
  return MIN_WEATHER_DURATION_MINUTES + Math.floor(rng() * span);
}

function pickWeightedNextKind(current: WeatherKind, rng: () => number): WeatherKind {
  const table = WEATHER_TRANSITIONS[current];
  const roll = rng();
  let acc = 0;
  for (const [kind, weight] of table) {
    acc += weight;
    if (roll < acc) {
      return kind;
    }
  }
  return table[table.length - 1]![0];
}

function isWeatherKind(value: unknown): value is WeatherKind {
  return typeof value === 'string' && (WEATHER_KINDS as ReadonlyArray<string>).includes(value);
}

/**
 * Creates deterministic initial weather for a new life or legacy save.
 * Always starts dry ('clear' or 'overcast') so Day 1 08:00 begins smoothly.
 */
export function createInitialWeather(seed: string, startElapsedMinutes = 0): WeatherState {
  const safeStart =
    typeof startElapsedMinutes === 'number' && Number.isFinite(startElapsedMinutes)
      ? Math.max(0, startElapsedMinutes)
      : 0;
  const rng = createPrng(
    hashCoords(hashSeed(seed) ^ WEATHER_SEED_SALT, Math.floor(safeStart), 1),
  );
  const kind: WeatherKind = rng() < 0.72 ? 'clear' : 'overcast';
  const intensity = rollIntensity(kind, rng);
  const duration = rollDurationMinutes(rng);
  return {
    kind,
    intensity,
    nextChangeMinute: safeStart + duration,
  };
}

/**
 * Advances deterministic weather when elapsedMinutes reaches or passes nextChangeMinute.
 */
export function stepWeather(
  seed: string,
  current: WeatherState,
  elapsedMinutes: number,
): WeatherState {
  if (!Number.isFinite(elapsedMinutes) || elapsedMinutes < current.nextChangeMinute) {
    return current;
  }

  const seedHash = hashSeed(seed);
  let state: WeatherState = current;
  let steps = 0;

  while (state.nextChangeMinute <= elapsedMinutes && steps < MAX_CATCHUP_STEPS) {
    const rng = createPrng(
      hashCoords(
        seedHash ^ WEATHER_SEED_SALT,
        Math.floor(state.nextChangeMinute),
        WEATHER_KIND_INDEX[state.kind],
      ),
    );
    const nextKind = pickWeightedNextKind(state.kind, rng);
    const intensity = rollIntensity(nextKind, rng);
    const duration = rollDurationMinutes(rng);
    state = {
      kind: nextKind,
      intensity,
      nextChangeMinute: state.nextChangeMinute + duration,
    };
    steps += 1;
  }

  if (state.nextChangeMinute <= elapsedMinutes) {
    const rng = createPrng(
      hashCoords(
        seedHash ^ WEATHER_SEED_SALT,
        Math.floor(elapsedMinutes),
        WEATHER_KIND_INDEX[state.kind],
      ),
    );
    const nextKind = pickWeightedNextKind(state.kind, rng);
    const intensity = rollIntensity(nextKind, rng);
    const duration = rollDurationMinutes(rng);
    state = {
      kind: nextKind,
      intensity,
      nextChangeMinute: elapsedMinutes + duration,
    };
  }

  return state;
}

/**
 * Validates and sanitizes weather loaded from a SavedLifeState (including legacy saves).
 */
export function sanitizeWeatherState(
  raw: unknown,
  seed: string,
  elapsedMinutes: number,
): WeatherState {
  const safeElapsed =
    typeof elapsedMinutes === 'number' && Number.isFinite(elapsedMinutes)
      ? Math.max(0, elapsedMinutes)
      : 0;

  if (!raw || typeof raw !== 'object') {
    return createInitialWeather(seed, safeElapsed);
  }

  const candidate = raw as Partial<WeatherState>;
  if (
    !isWeatherKind(candidate.kind) ||
    typeof candidate.intensity !== 'number' ||
    !Number.isFinite(candidate.intensity) ||
    typeof candidate.nextChangeMinute !== 'number' ||
    !Number.isFinite(candidate.nextChangeMinute)
  ) {
    return createInitialWeather(seed, safeElapsed);
  }

  const clampedIntensity = round3(Math.max(0, Math.min(1, candidate.intensity)));
  const valid: WeatherState = {
    kind: candidate.kind,
    intensity: candidate.kind === 'clear' ? 0 : clampedIntensity,
    nextChangeMinute: Math.max(0, candidate.nextChangeMinute),
  };

  if (valid.nextChangeMinute <= safeElapsed) {
    return stepWeather(seed, valid, safeElapsed);
  }

  return valid;
}

export function isPrecipitating(weather: WeatherState | WeatherKind): boolean {
  const kind = typeof weather === 'string' ? weather : weather.kind;
  return kind === 'rain' || kind === 'storm';
}
