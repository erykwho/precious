import type { VehicleSurface } from '../entities/types.js';
import type { WeatherKind } from '../weather/weatherSystem.js';

export type CarQualityTier = 'excelente' | 'bom' | 'desgastado' | 'critico' | 'quebrado';

export const MAX_CAR_HEALTH = 100;
export const CAR_WEAR_PER_ROAD_TILE = 0.035;
export const CAR_COLLISION_DAMAGE_THRESHOLD = 1.2;
export const CAR_COLLISION_DAMAGE_SCALE = 3.8;
export const CAR_COLLISION_DAMAGE_MAX = 28;
export const CAR_COLLISION_COOLDOWN_SECONDS = 0.4;
export const CAR_REPAIR_MIN_COST = 4;
export const CAR_REPAIR_COST_PER_POINT = 1;
export const CAR_EMERGENCY_REPAIR_THRESHOLD = 20;
export const CAR_EMERGENCY_REPAIR_FEE = 12;
export const CAR_EMERGENCY_REPAIR_TARGET = 35;

export interface CarConditionModifiers {
  readonly tier: CarQualityTier;
  readonly canDrive: boolean;
  readonly speedMult: number;
  readonly accelMult: number;
  readonly fuelConsumptionMult: number;
  readonly steerResponseMult: number;
}

export function clampCarHealth(value: number): number {
  if (!Number.isFinite(value)) {
    return MAX_CAR_HEALTH;
  }
  return Math.max(0, Math.min(MAX_CAR_HEALTH, value));
}

export function getCarQualityTier(health: number): CarQualityTier {
  const h = clampCarHealth(health);
  if (h <= 0) return 'quebrado';
  if (h < 35) return 'critico';
  if (h < 60) return 'desgastado';
  if (h < 85) return 'bom';
  return 'excelente';
}

export function getCarQualityLabel(tier: CarQualityTier): string {
  switch (tier) {
    case 'excelente':
      return 'Excelente';
    case 'bom':
      return 'Bom';
    case 'desgastado':
      return 'Desgastado';
    case 'critico':
      return 'Crítico';
    case 'quebrado':
      return 'Quebrado';
  }
}

/**
 * Deterministic performance & fuel-economy modifiers driven by car health.
 */
export function getCarConditionModifiers(health: number): CarConditionModifiers {
  const tier = getCarQualityTier(health);
  switch (tier) {
    case 'excelente':
      return {
        tier,
        canDrive: true,
        speedMult: 1.0,
        accelMult: 1.0,
        fuelConsumptionMult: 1.0,
        steerResponseMult: 1.0,
      };
    case 'bom':
      return {
        tier,
        canDrive: true,
        speedMult: 0.95,
        accelMult: 0.96,
        fuelConsumptionMult: 1.06,
        steerResponseMult: 0.98,
      };
    case 'desgastado':
      return {
        tier,
        canDrive: true,
        speedMult: 0.85,
        accelMult: 0.84,
        fuelConsumptionMult: 1.18,
        steerResponseMult: 0.9,
      };
    case 'critico':
      return {
        tier,
        canDrive: true,
        speedMult: 0.66,
        accelMult: 0.65,
        fuelConsumptionMult: 1.35,
        steerResponseMult: 0.8,
      };
    case 'quebrado':
      return {
        tier,
        canDrive: false,
        speedMult: 0,
        accelMult: 0,
        fuelConsumptionMult: 1.0,
        steerResponseMult: 0.75,
      };
  }
}

/**
 * Computes structural damage from a static obstacle or vehicle-vs-vehicle collision.
 */
export function computeCollisionDamage(impactSpeed: number): number {
  if (!Number.isFinite(impactSpeed) || impactSpeed < CAR_COLLISION_DAMAGE_THRESHOLD) {
    return 0;
  }
  const raw = (impactSpeed - 1.0) * CAR_COLLISION_DAMAGE_SCALE;
  return Math.max(1, Math.min(CAR_COLLISION_DAMAGE_MAX, Math.round(raw * 10) / 10));
}

/**
 * Computes continuous mechanical wear from driving distance, surface roughness, weather, and handbrake drift.
 */
export function computeDrivingWear(
  distanceTiles: number,
  surface: VehicleSurface,
  weatherKind: WeatherKind,
  handbrakeActive: boolean,
  dtSeconds: number,
  speedAbs: number,
): number {
  const safeDist = Number.isFinite(distanceTiles) && distanceTiles > 0 ? distanceTiles : 0;
  const safeDt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? dtSeconds : 0;
  const safeSpeed = Number.isFinite(speedAbs) && speedAbs > 0 ? speedAbs : 0;

  let surfaceMult = 1.0;
  if (surface === 'sidewalk') {
    surfaceMult = 2.0;
  } else if (surface === 'grass' || surface === 'park') {
    surfaceMult = 3.2;
  }

  let weatherMult = 1.0;
  if (weatherKind === 'rain') {
    weatherMult = 1.15;
  } else if (weatherKind === 'storm') {
    weatherMult = 1.35;
  }

  let wear = safeDist * CAR_WEAR_PER_ROAD_TILE * surfaceMult * weatherMult;
  if (handbrakeActive && safeSpeed > 3.5) {
    wear += 0.08 * safeDt;
  }
  return Math.max(0, wear);
}

/**
 * Computes the repair cost at a service station / gas station based on missing car health.
 */
export function computeCarRepairCost(currentHealth: number): number {
  const missing = Math.max(0, MAX_CAR_HEALTH - Math.round(clampCarHealth(currentHealth)));
  if (missing <= 0) {
    return 0;
  }
  return Math.max(CAR_REPAIR_MIN_COST, missing * CAR_REPAIR_COST_PER_POINT);
}
