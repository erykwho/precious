export const GAME_SPEEDS = [0, 1, 2, 5, 20] as const;
export type GameSpeed = (typeof GAME_SPEEDS)[number];

export function isValidGameSpeed(value: unknown): value is GameSpeed {
  return value === 0 || value === 1 || value === 2 || value === 5 || value === 20;
}

export const STARTING_AGE_YEARS = 18;
export const MAX_AGE_YEARS = 80;
export const DAYS_PER_YEAR = 12;
export const MINUTES_PER_DAY = 24 * 60;
export const STARTING_MINUTE_OF_DAY = 8 * 60; // 08:00
export const GAME_MINUTES_PER_REAL_SECOND = 1440 / 3600; // 0.4 game min/s -> 1 in-game day = 1 real hour at 1x

export interface GameClock {
  /** Elapsed game minutes since start of life (day 1, 08:00 = 0). */
  elapsedMinutes: number;
  day: number;
  hour: number;
  minute: number;
  ageYears: number;
}

export function createClock(elapsedMinutes = 0): GameClock {
  const safeMinutes = Number.isFinite(elapsedMinutes) ? Math.max(0, elapsedMinutes) : 0;
  const absoluteMinutes = STARTING_MINUTE_OF_DAY + safeMinutes;
  const totalDaysElapsed = Math.floor(absoluteMinutes / MINUTES_PER_DAY);
  const minuteOfDay = Math.floor(absoluteMinutes % MINUTES_PER_DAY);
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  const day = totalDaysElapsed + 1;
  const ageYears = STARTING_AGE_YEARS + Math.floor(totalDaysElapsed / DAYS_PER_YEAR);

  return {
    elapsedMinutes: safeMinutes,
    day,
    hour,
    minute,
    ageYears,
  };
}

export function advanceClock(clock: GameClock, deltaGameMinutes: number): GameClock {
  if (!Number.isFinite(deltaGameMinutes) || deltaGameMinutes <= 0) {
    return clock;
  }
  return createClock(clock.elapsedMinutes + deltaGameMinutes);
}

export function formatClockTime(clock: GameClock): string {
  const hh = String(clock.hour).padStart(2, '0');
  const mm = String(clock.minute).padStart(2, '0');
  return `${hh}:${mm}`;
}
