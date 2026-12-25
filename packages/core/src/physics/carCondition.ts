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

export type CarDamageZone = 'front' | 'rear' | 'left' | 'right' | 'engine' | 'windshield';

export interface CarDamageZones {
  front: number;
  rear: number;
  left: number;
  right: number;
  engine: number;
  windshield: number;
}

export function getCarDamageZoneLabel(zone: CarDamageZone): string {
  switch (zone) {
    case 'front':
      return 'frente';
    case 'rear':
      return 'traseira';
    case 'left':
      return 'lateral esquerda';
    case 'right':
      return 'lateral direita';
    case 'engine':
      return 'motor';
    case 'windshield':
      return 'para-brisa';
  }
}

export function createDefaultCarDamageZones(initialHealth = MAX_CAR_HEALTH): CarDamageZones {
  const h = clampCarHealth(initialHealth);
  return {
    front: h,
    rear: h,
    left: h,
    right: h,
    engine: h,
    windshield: h,
  };
}

export function sanitizeCarDamageZones(raw: unknown, fallbackHealth = MAX_CAR_HEALTH): CarDamageZones {
  const base = clampCarHealth(fallbackHealth);
  if (!raw || typeof raw !== 'object') {
    return createDefaultCarDamageZones(base);
  }
  const src = raw as Partial<Record<CarDamageZone, unknown>>;
  const read = (k: CarDamageZone) => {
    const v = src[k];
    return typeof v === 'number' && Number.isFinite(v) ? clampCarHealth(v) : base;
  };
  return {
    front: read('front'),
    rear: read('rear'),
    left: read('left'),
    right: read('right'),
    engine: read('engine'),
    windshield: read('windshield'),
  };
}

/**
 * Computes overall carHealth [0, 100] weighted across all directional zones so
 * directional damage stays 100% compatible with legacy carHealth & SAVE_SCHEMA_VERSION = 1.
 */
export function computeZoneWeightedHealth(zones: Readonly<CarDamageZones>): number {
  const weighted =
    zones.front * 0.2 +
    zones.rear * 0.1 +
    zones.left * 0.14 +
    zones.right * 0.14 +
    zones.engine * 0.3 +
    zones.windshield * 0.12;
  return clampCarHealth(Math.round(weighted * 100) / 100);
}

/**
 * Applies directional impact damage to the struck zone plus realistic secondary
 * bleed into engine/windshield on frontal collisions.
 */
export function applyDirectionalZoneDamage(
  zones: CarDamageZones,
  zone: 'front' | 'rear' | 'left' | 'right',
  damageAmount: number,
): void {
  const d = Math.max(0, Number.isFinite(damageAmount) ? damageAmount : 0);
  if (d <= 0) return;
  zones[zone] = clampCarHealth(Math.round((zones[zone] - d * 1.45) * 100) / 100);
  if (zone === 'front') {
    zones.engine = clampCarHealth(Math.round((zones.engine - d * 1.1) * 100) / 100);
    zones.windshield = clampCarHealth(Math.round((zones.windshield - d * 0.95) * 100) / 100);
  } else if (zone === 'left' || zone === 'right') {
    zones.engine = clampCarHealth(Math.round((zones.engine - d * 0.35) * 100) / 100);
    zones.windshield = clampCarHealth(Math.round((zones.windshield - d * 0.25) * 100) / 100);
  } else {
    zones.engine = clampCarHealth(Math.round((zones.engine - d * 0.2) * 100) / 100);
  }
}

export function cloneCarDamageZones(zones: Readonly<CarDamageZones>): CarDamageZones {
  return {
    front: zones.front,
    rear: zones.rear,
    left: zones.left,
    right: zones.right,
    engine: zones.engine,
    windshield: zones.windshield,
  };
}

/**
 * Distributes continuous mechanical driving wear across directional damage zones so
 * subsequent crashes calling `computeZoneWeightedHealth` never erase prior driving wear.
 * Weighted multipliers satisfy: 0.30*1.4 + 0.20*1.0 + 0.14*0.9 + 0.14*0.9 + 0.10*0.5 + 0.12*0.65 === 1.0.
 */
export function distributeWearAcrossZones(zones: CarDamageZones, wearAmount: number): void {
  const w = Number.isFinite(wearAmount) && wearAmount > 0 ? wearAmount : 0;
  if (w <= 0) return;
  zones.engine = clampCarHealth(Math.round((zones.engine - w * 1.4) * 1000) / 1000);
  zones.front = clampCarHealth(Math.round((zones.front - w * 1.0) * 1000) / 1000);
  zones.left = clampCarHealth(Math.round((zones.left - w * 0.9) * 1000) / 1000);
  zones.right = clampCarHealth(Math.round((zones.right - w * 0.9) * 1000) / 1000);
  zones.rear = clampCarHealth(Math.round((zones.rear - w * 0.5) * 1000) / 1000);
  zones.windshield = clampCarHealth(Math.round((zones.windshield - w * 0.65) * 1000) / 1000);
}

/**
 * Deterministic lamp breakage telemetry [left, right] derived from front/rear zone integrity.
 */
export function computeLightDamageFromZones(zones: Readonly<CarDamageZones>): {
  headlights: [boolean, boolean];
  taillights: [boolean, boolean];
} {
  return {
    headlights: [zones.front < 55, zones.front < 35],
    taillights: [zones.rear < 55, zones.rear < 35],
  };
}

/**
 * Synchronizes [left, right] headlight and taillight damage tuples from directional damage zones.
 */
export function syncCarLightDamageFlags(car: {
  damageZones: Readonly<CarDamageZones>;
  headlightDamaged?: [boolean, boolean];
  taillightDamaged?: [boolean, boolean];
}): void {
  const lightDmg = computeLightDamageFromZones(car.damageZones);
  car.headlightDamaged = lightDmg.headlights;
  car.taillightDamaged = lightDmg.taillights;
}

/**
 * Returns deterministic lateral steering alignment pull (radians) when left/right
 * suspension zones are unevenly damaged.
 */
export function computeSteeringAlignmentPull(zones: Readonly<CarDamageZones>): number {
  const imbalance = (zones.right - zones.left) / 100; // positive -> left is more damaged -> pulls left
  if (Math.abs(imbalance) < 0.08) return 0;
  return Math.max(-0.14, Math.min(0.14, -imbalance * 0.14));
}

/**
 * Deterministic intermittent engine misfire when engine integrity drops below 30%.
 */
export function isEngineSputtering(zones: Readonly<CarDamageZones>, simSeconds: number): boolean {
  if (zones.engine >= 30 || zones.engine <= 0) return false;
  const severity = 1 - zones.engine / 30;
  const wave = Math.sin(simSeconds * 9.3) * 0.5 + Math.sin(simSeconds * 17.7) * 0.5;
  return wave > 0.72 - severity * 0.52;
}

/**
 * Computes structural damage from a static obstacle, deformable prop, or vehicle collision.
 * Recalibrated so low-speed scrapes lose ~1-2%, medium crashes ~6-12%, and severe slams up to 28%.
 */
export function computeCollisionDamage(
  impactSpeed: number,
  material: 'rigid_structure' | 'deformable_prop' | 'vehicle' = 'rigid_structure',
): number {
  if (!Number.isFinite(impactSpeed) || impactSpeed < CAR_COLLISION_DAMAGE_THRESHOLD) {
    return 0;
  }
  const over = impactSpeed - CAR_COLLISION_DAMAGE_THRESHOLD;
  const raw = Math.pow(over, 1.45) * 1.6 + over * 0.75;
  const matMult = material === 'deformable_prop' ? 0.42 : material === 'vehicle' ? 0.8 : 1.0;
  const scaled = raw * matMult;
  return Math.max(0.5, Math.min(CAR_COLLISION_DAMAGE_MAX, Math.round(scaled * 10) / 10));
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
