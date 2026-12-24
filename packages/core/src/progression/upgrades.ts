import type { FoodItemId } from '../inventory/items.js';
import type { ParkedVehicleKind } from '../world/types.js';

export type VehicleTierId =
  | 'compact_sedan'
  | 'city_hatch'
  | 'utility_pickup'
  | 'sport_coupe'
  | 'executive_sedan';

export interface VehicleTierDef {
  id: VehicleTierId;
  name: string;
  price: number;
  visualKind: Extract<ParkedVehicleKind, 'sedan' | 'pickup'>;
  colorHex: number;
  topSpeedBonus: number;
  /** Fuel multiplier (< 1 means more economical; 1.0 for starter sedan). */
  fuelEfficiency: number;
  /** Collision damage multiplier (< 1 means tougher chassis; 1.0 for starter sedan). */
  armorFactor: number;
  /** Relative rigid-body mass (1.0 for compact_sedan baseline). */
  mass: number;
  /** Effective Ackermann wheelbase in tiles (1.15 for compact_sedan baseline). */
  wheelbase: number;
  /** Forward acceleration rate in tiles/s^2 (9.8 for compact_sedan baseline). */
  accelRate: number;
  /** Service brake deceleration rate in tiles/s^2 (15.0 for compact_sedan baseline). */
  brakeDecel: number;
  /** Lateral grip multiplier (1.0 for compact_sedan baseline). */
  gripMult: number;
  /** Steering response rate in rad/s (4.8 for compact_sedan baseline). */
  steerRate: number;
  description: string;
}

export type HomeUpgradeId = 'quality_bed' | 'chef_kitchen' | 'solar_panels';

export interface HomeUpgradeDef {
  id: HomeUpgradeId;
  name: string;
  icon: string;
  price: number;
  description: string;
}

export const WEEKLY_CAR_INSURANCE_COST = 30;

export const VEHICLE_TIERS: ReadonlyArray<VehicleTierDef> = [
  {
    id: 'compact_sedan',
    name: 'Sedã Compacto',
    price: 0,
    visualKind: 'sedan',
    colorHex: 0x2563eb,
    topSpeedBonus: 0,
    fuelEfficiency: 1.0,
    armorFactor: 1.0,
    mass: 1.0,
    wheelbase: 1.15,
    accelRate: 9.8,
    brakeDecel: 15.0,
    gripMult: 1.0,
    steerRate: 4.8,
    description: 'Seu primeiro carro confiável do dia a dia.',
  },
  {
    id: 'city_hatch',
    name: 'Hatch Urbano',
    price: 220,
    visualKind: 'sedan',
    colorHex: 0x0f766e,
    topSpeedBonus: 0.6,
    fuelEfficiency: 0.85,
    armorFactor: 0.95,
    mass: 0.9,
    wheelbase: 1.08,
    accelRate: 10.4,
    brakeDecel: 15.6,
    gripMult: 1.06,
    steerRate: 5.3,
    description: 'Ágil na cidade e 15% mais econômico no combustível.',
  },
  {
    id: 'utility_pickup',
    name: 'Picape Utilitária',
    price: 420,
    visualKind: 'pickup',
    colorHex: 0xb45309,
    topSpeedBonus: 0.8,
    fuelEfficiency: 1.05,
    armorFactor: 0.72,
    mass: 1.45,
    wheelbase: 1.38,
    accelRate: 9.2,
    brakeDecel: 14.0,
    gripMult: 0.92,
    steerRate: 4.2,
    description: 'Chassi reforçado que reduz em 28% o dano de batidas.',
  },
  {
    id: 'sport_coupe',
    name: 'Cupê Esportivo',
    price: 680,
    visualKind: 'sedan',
    colorHex: 0xb91c1c,
    topSpeedBonus: 2.0,
    fuelEfficiency: 0.95,
    armorFactor: 0.85,
    mass: 1.08,
    wheelbase: 1.2,
    accelRate: 13.4,
    brakeDecel: 18.2,
    gripMult: 1.22,
    steerRate: 5.6,
    description: 'Motor forte para cruzar rodovias em alta velocidade.',
  },
  {
    id: 'executive_sedan',
    name: 'Sedã Executivo',
    price: 1050,
    visualKind: 'sedan',
    colorHex: 0x1e293b,
    topSpeedBonus: 1.6,
    fuelEfficiency: 0.8,
    armorFactor: 0.7,
    mass: 1.28,
    wheelbase: 1.32,
    accelRate: 11.5,
    brakeDecel: 16.6,
    gripMult: 1.08,
    steerRate: 4.7,
    description: 'Conforto máximo, blindagem leve e excelente autonomia.',
  },
];

export const HOME_UPGRADES: ReadonlyArray<HomeUpgradeDef> = [
  {
    id: 'quality_bed',
    name: 'Colchão Ortopédico',
    icon: '🛏️',
    price: 180,
    description: 'Aumenta em 25% a recuperação de energia e saúde ao dormir.',
  },
  {
    id: 'chef_kitchen',
    name: 'Cozinha Equipada',
    icon: '🍳',
    price: 240,
    description: 'Lanches na geladeira e refeições recuperam 20% mais fome.',
  },
  {
    id: 'solar_panels',
    name: 'Painéis Solares',
    icon: '☀️',
    price: 360,
    description: 'Reduz em 40% o valor das contas semanais da casa.',
  },
];

const NUTRITIOUS_ITEMS = new Set<FoodItemId>([
  'banana',
  'apple',
  'sandwich',
  'canned_soup',
  'orange_juice',
  'water_bottle',
  'vitamins',
]);

const JUNK_ITEMS = new Set<FoodItemId>(['chips', 'cake_slice']);

const VALID_VEHICLE_TIER_IDS = new Set<string>(VEHICLE_TIERS.map((t) => t.id));
const VALID_HOME_UPGRADE_IDS = new Set<string>(HOME_UPGRADES.map((u) => u.id));

export function getVehicleTierDef(id: VehicleTierId): VehicleTierDef {
  return VEHICLE_TIERS.find((t) => t.id === id) ?? VEHICLE_TIERS[0]!;
}

export function sanitizeVehicleTierId(raw: unknown): VehicleTierId {
  return typeof raw === 'string' && VALID_VEHICLE_TIER_IDS.has(raw)
    ? (raw as VehicleTierId)
    : 'compact_sedan';
}

export function sanitizeOwnedVehicleTiers(
  raw: unknown,
  activeTierId: VehicleTierId,
): VehicleTierId[] {
  const out = new Set<VehicleTierId>(['compact_sedan', activeTierId]);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && VALID_VEHICLE_TIER_IDS.has(item)) {
        out.add(item as VehicleTierId);
      }
    }
  }
  return Array.from(out);
}

export function sanitizeHomeUpgrades(raw: unknown): HomeUpgradeId[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out = new Set<HomeUpgradeId>();
  for (const item of raw) {
    if (typeof item === 'string' && VALID_HOME_UPGRADE_IDS.has(item)) {
      out.add(item as HomeUpgradeId);
    }
  }
  return Array.from(out);
}

export function isNutritiousFood(itemId: FoodItemId): boolean {
  return NUTRITIOUS_ITEMS.has(itemId);
}

export function isJunkFood(itemId: FoodItemId): boolean {
  return JUNK_ITEMS.has(itemId);
}
