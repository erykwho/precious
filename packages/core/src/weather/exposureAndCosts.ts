import type { WeatherKind } from './weatherSystem.js';

export const WEEKLY_LIVING_COST = 45;
export const LIVING_COST_INTERVAL_DAYS = 7;
export const COLD_TRIGGER_WETNESS = 80;
export const COLD_DURATION_MINUTES = 480;

export interface WeatherExposureState {
  wetness: number;
  hasCold: boolean;
  coldMinutesRemaining: number;
}

export interface WeatherExposureStepResult extends WeatherExposureState {
  extraEnergyDrainPerHour: number;
  justCaughtCold: boolean;
  justRecovered: boolean;
}

/**
 * Pure deterministic weather exposure simulation (INV-BIZ-11):
 * - Staying outdoors in rain/storm accumulates `wetness` [0, 100].
 * - Reaching >= 80 wetness triggers a mild cold (`hasCold = true`, 8 game hours).
 * - Entering a building or car dries `wetness`; resting indoors speeds cold recovery.
 */
export function stepWeatherExposure(
  state: WeatherExposureState,
  weatherKind: WeatherKind,
  weatherIntensity: number,
  isSheltered: boolean,
  isResting: boolean,
  deltaGameMinutes: number,
): WeatherExposureStepResult {
  if (deltaGameMinutes <= 0) {
    return {
      ...state,
      extraEnergyDrainPerHour: state.hasCold ? 3.5 : state.wetness >= 50 ? 2.0 : 0,
      justCaughtCold: false,
      justRecovered: false,
    };
  }

  let wetness = Number.isFinite(state.wetness) ? state.wetness : 0;
  let hasCold = Boolean(state.hasCold);
  let coldMinutesRemaining = Number.isFinite(state.coldMinutesRemaining)
    ? Math.max(0, state.coldMinutesRemaining)
    : 0;
  let justCaughtCold = false;
  let justRecovered = false;

  const isRaining = weatherKind === 'rain' || weatherKind === 'storm';
  const clampedIntensity = Math.max(0.2, Math.min(1, Number.isFinite(weatherIntensity) ? weatherIntensity : 0.5));

  if (!isSheltered && isRaining) {
    const rate = weatherKind === 'storm' ? 0.85 : 0.45;
    wetness = Math.min(100, wetness + rate * clampedIntensity * deltaGameMinutes);
  } else {
    const dryRate = isSheltered ? 1.2 : 0.5;
    wetness = Math.max(0, wetness - dryRate * deltaGameMinutes);
  }

  if (!hasCold && wetness >= COLD_TRIGGER_WETNESS) {
    hasCold = true;
    coldMinutesRemaining = COLD_DURATION_MINUTES;
    justCaughtCold = true;
  } else if (hasCold) {
    const healRate = isSheltered && isResting ? 2.2 : isSheltered ? 1.3 : 0.7;
    coldMinutesRemaining = Math.max(0, coldMinutesRemaining - deltaGameMinutes * healRate);
    if (coldMinutesRemaining <= 0) {
      hasCold = false;
      justRecovered = true;
    }
  }

  const extraEnergyDrainPerHour =
    (hasCold ? 3.5 : 0) + (wetness >= 50 ? 2.0 : 0);

  return {
    wetness: Math.round(wetness * 10) / 10,
    hasCold,
    coldMinutesRemaining: Math.round(coldMinutesRemaining * 10) / 10,
    extraEnergyDrainPerHour,
    justCaughtCold,
    justRecovered,
  };
}

export interface LivingCostOutcome {
  due: boolean;
  amountCharged: number;
  unpaidShortfall: number;
  powerCut: boolean;
}

/**
 * Evaluates weekly household living costs every 7 game days without soft-locking:
 * charges up to WEEKLY_LIVING_COST ($45); if funds are insufficient, takes available
 * cash and temporarily cuts home lights until the player earns more.
 */
export function evaluateWeeklyLivingCost(
  currentDay: number,
  lastBillDay: number,
  currentMoney: number,
): LivingCostOutcome {
  const safeDay = Math.max(1, Math.floor(currentDay));
  const currentWeek = Math.floor(safeDay / LIVING_COST_INTERVAL_DAYS);
  const lastWeek = Math.floor(Math.max(0, lastBillDay) / LIVING_COST_INTERVAL_DAYS);
  if (currentWeek <= 0 || currentWeek <= lastWeek) {
    return { due: false, amountCharged: 0, unpaidShortfall: 0, powerCut: false };
  }
  const available = Math.max(0, Math.floor(currentMoney));
  const amountCharged = Math.min(WEEKLY_LIVING_COST, available);
  const unpaidShortfall = WEEKLY_LIVING_COST - amountCharged;
  return {
    due: true,
    amountCharged,
    unpaidShortfall,
    powerCut: unpaidShortfall > 0,
  };
}
