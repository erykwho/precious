import type { InjuryKind } from '../health/injuries.js';

export type ItemCategory = 'food' | 'drink' | 'bakery' | 'medical' | 'book' | 'weapon';

export type FoodItemId =
  // Original 5 (100% preserved)
  | 'banana'
  | 'apple'
  | 'cereal_bar'
  | 'chips'
  | 'sandwich'
  // Market / General (2)
  | 'water_bottle'
  | 'canned_soup'
  // Café (3)
  | 'espresso'
  | 'cappuccino'
  | 'orange_juice'
  // Bakery (3)
  | 'croissant'
  | 'pao_de_queijo'
  | 'cake_slice'
  // Clinic / Pharmacy (3)
  | 'bandage'
  | 'vitamins'
  | 'first_aid_kit'
  // Bookstore (2)
  | 'city_guide'
  | 'novel_book'
  // Melee Weapons (4)
  | 'pocket_knife'
  | 'kitchen_knife'
  | 'iron_pipe'
  | 'baseball_bat';

export type ItemId = FoodItemId;
export type ShopKind = 'market' | 'cafe' | 'bakery' | 'clinic' | 'bookstore';

export interface WeaponStats {
  damage: number;
  range: number;
  cooldownSeconds: number;
  energyCost: number;
  injuryKind: InjuryKind;
}

export interface FoodItemDefinition {
  id: FoodItemId;
  name: string;
  icon: string;
  category: ItemCategory;
  price: number;
  hungerRestore: number;
  energyRestore: number;
  healthRestore: number;
  description: string;
  weaponStats?: WeaponStats;
}

export interface ShopDefinition {
  kind: ShopKind;
  title: string;
  icon: string;
  items: ReadonlyArray<FoodItemId>;
}

export interface InventorySlot {
  itemId: FoodItemId;
  quantity: number;
}

export const INVENTORY_MAX_ITEMS = 12;
export const CAR_TRUNK_MAX_ITEMS = 8;

export const FOOD_CATALOG: Record<FoodItemId, FoodItemDefinition> = {
  banana: {
    id: 'banana',
    name: 'Banana',
    icon: '🍌',
    category: 'food',
    price: 3,
    hungerRestore: 14,
    energyRestore: 4,
    healthRestore: 0,
    description: 'Fruta prática e leve para levar no bolso.',
  },
  apple: {
    id: 'apple',
    name: 'Maçã',
    icon: '🍎',
    category: 'food',
    price: 3,
    hungerRestore: 12,
    energyRestore: 3,
    healthRestore: 0,
    description: 'Fácil de carregar e refrescante.',
  },
  cereal_bar: {
    id: 'cereal_bar',
    name: 'Barra de Cereal',
    icon: '🍫',
    category: 'food',
    price: 5,
    hungerRestore: 18,
    energyRestore: 8,
    healthRestore: 0,
    description: 'Lanche rápido que dá um gás extra.',
  },
  chips: {
    id: 'chips',
    name: 'Salgadinho',
    icon: '🥨',
    category: 'food',
    price: 6,
    hungerRestore: 22,
    energyRestore: 0,
    healthRestore: 0,
    description: 'Pacote crocante fácil de achar no mercado.',
  },
  sandwich: {
    id: 'sandwich',
    name: 'Sanduíche Natural',
    icon: '🥪',
    category: 'food',
    price: 12,
    hungerRestore: 42,
    energyRestore: 6,
    healthRestore: 0,
    description: 'Refeição portátil que sustenta por horas.',
  },
  water_bottle: {
    id: 'water_bottle',
    name: 'Água Mineral',
    icon: '💧',
    category: 'drink',
    price: 3,
    hungerRestore: 6,
    energyRestore: 10,
    healthRestore: 2,
    description: 'Hidratação rápida para caminhadas pela cidade.',
  },
  canned_soup: {
    id: 'canned_soup',
    name: 'Sopa Enlatada',
    icon: '🥫',
    category: 'food',
    price: 9,
    hungerRestore: 36,
    energyRestore: 4,
    healthRestore: 2,
    description: 'Refeição prática e nutritiva de prateleira.',
  },
  espresso: {
    id: 'espresso',
    name: 'Café Expresso',
    icon: '☕',
    category: 'drink',
    price: 5,
    hungerRestore: 4,
    energyRestore: 22,
    healthRestore: 0,
    description: 'Dose forte de café recém-passado para acordar.',
  },
  cappuccino: {
    id: 'cappuccino',
    name: 'Cappuccino',
    icon: '🧋',
    category: 'drink',
    price: 7,
    hungerRestore: 10,
    energyRestore: 26,
    healthRestore: 0,
    description: 'Café cremoso com leite vaporizado e canela.',
  },
  orange_juice: {
    id: 'orange_juice',
    name: 'Suco de Laranja',
    icon: '🍊',
    category: 'drink',
    price: 6,
    hungerRestore: 12,
    energyRestore: 14,
    healthRestore: 4,
    description: 'Suco natural espremido na hora, rico em vitaminas.',
  },
  croissant: {
    id: 'croissant',
    name: 'Croissant',
    icon: '🥐',
    category: 'bakery',
    price: 6,
    hungerRestore: 24,
    energyRestore: 6,
    healthRestore: 0,
    description: 'Folhado amanteigado recém-saído do forno.',
  },
  pao_de_queijo: {
    id: 'pao_de_queijo',
    name: 'Pão de Queijo',
    icon: '🧀',
    category: 'bakery',
    price: 5,
    hungerRestore: 20,
    energyRestore: 8,
    healthRestore: 0,
    description: 'Clássico quentinho da padaria do bairro.',
  },
  cake_slice: {
    id: 'cake_slice',
    name: 'Fatia de Bolo',
    icon: '🍰',
    category: 'bakery',
    price: 8,
    hungerRestore: 26,
    energyRestore: 12,
    healthRestore: 0,
    description: 'Bolo caseiro fofinho para levantar o astral.',
  },
  bandage: {
    id: 'bandage',
    name: 'Curativo',
    icon: '🩹',
    category: 'medical',
    price: 10,
    hungerRestore: 0,
    energyRestore: 2,
    healthRestore: 25,
    description: 'Atadura esterilizada para pequenos ferimentos.',
  },
  vitamins: {
    id: 'vitamins',
    name: 'Vitaminas',
    icon: '💊',
    category: 'medical',
    price: 14,
    hungerRestore: 0,
    energyRestore: 18,
    healthRestore: 18,
    description: 'Suplemento diário que reforça energia e saúde.',
  },
  first_aid_kit: {
    id: 'first_aid_kit',
    name: 'Kit Primeiros Socorros',
    icon: '🧰',
    category: 'medical',
    price: 24,
    hungerRestore: 0,
    energyRestore: 10,
    healthRestore: 55,
    description: 'Maleta completa de emergência da clínica.',
  },
  city_guide: {
    id: 'city_guide',
    name: 'Guia da Cidade',
    icon: '📘',
    category: 'book',
    price: 9,
    hungerRestore: 0,
    energyRestore: 14,
    healthRestore: 4,
    description: 'Histórias e mapas sobre Vila Aurora, Porto Sol e Serra Verde.',
  },
  novel_book: {
    id: 'novel_book',
    name: 'Romance de Bolso',
    icon: '📖',
    category: 'book',
    price: 12,
    hungerRestore: 0,
    energyRestore: 22,
    healthRestore: 6,
    description: 'Leitura relaxante que renova a mente e o humor.',
  },
  pocket_knife: {
    id: 'pocket_knife',
    name: 'Canivete',
    icon: '🔪',
    category: 'weapon',
    price: 18,
    hungerRestore: 0,
    energyRestore: 0,
    healthRestore: 0,
    description: 'Lâmina dobrável leve e discreta. Golpe rápido de curto alcance.',
    weaponStats: {
      damage: 16,
      range: 1.45,
      cooldownSeconds: 0.65,
      energyCost: 4,
      injuryKind: 'cut',
    },
  },
  kitchen_knife: {
    id: 'kitchen_knife',
    name: 'Faca de Cozinha',
    icon: '🗡️',
    category: 'weapon',
    price: 24,
    hungerRestore: 0,
    energyRestore: 0,
    healthRestore: 0,
    description: 'Lâmina afiada de aço capaz de causar cortes profundos.',
    weaponStats: {
      damage: 24,
      range: 1.55,
      cooldownSeconds: 0.75,
      energyCost: 6,
      injuryKind: 'bleeding',
    },
  },
  iron_pipe: {
    id: 'iron_pipe',
    name: 'Barra de Ferro',
    icon: '🔧',
    category: 'weapon',
    price: 28,
    hungerRestore: 0,
    energyRestore: 0,
    healthRestore: 0,
    description: 'Cano metálico pesado de alto impacto contundente.',
    weaponStats: {
      damage: 28,
      range: 1.75,
      cooldownSeconds: 0.95,
      energyCost: 8,
      injuryKind: 'bruise',
    },
  },
  baseball_bat: {
    id: 'baseball_bat',
    name: 'Taco de Beisebol',
    icon: '🏏',
    category: 'weapon',
    price: 35,
    hungerRestore: 0,
    energyRestore: 0,
    healthRestore: 0,
    description: 'Taco resistente de madeira com bom alcance e força de impacto.',
    weaponStats: {
      damage: 32,
      range: 1.9,
      cooldownSeconds: 1.05,
      energyCost: 9,
      injuryKind: 'sprain',
    },
  },
};

export function isWeaponItem(itemId: FoodItemId): boolean {
  return FOOD_CATALOG[itemId]?.category === 'weapon';
}

export const ITEM_CATALOG = FOOD_CATALOG;

export const ALL_ITEMS_LIST: ReadonlyArray<FoodItemDefinition> = Object.values(FOOD_CATALOG);

export const FOOD_ITEM_LIST: ReadonlyArray<FoodItemDefinition> = [
  FOOD_CATALOG.banana,
  FOOD_CATALOG.apple,
  FOOD_CATALOG.cereal_bar,
  FOOD_CATALOG.chips,
  FOOD_CATALOG.sandwich,
  FOOD_CATALOG.water_bottle,
  FOOD_CATALOG.canned_soup,
];

export const SHOP_CATALOGS: Record<ShopKind, ShopDefinition> = {
  market: {
    kind: 'market',
    title: 'Mercado',
    icon: '🛒',
    items: [
      'banana',
      'apple',
      'cereal_bar',
      'chips',
      'sandwich',
      'water_bottle',
      'canned_soup',
      'pocket_knife',
      'kitchen_knife',
      'baseball_bat',
    ],
  },
  cafe: {
    kind: 'cafe',
    title: 'Cafeteria',
    icon: '☕',
    items: ['espresso', 'cappuccino', 'orange_juice', 'croissant', 'sandwich'],
  },
  bakery: {
    kind: 'bakery',
    title: 'Padaria',
    icon: '🥐',
    items: ['croissant', 'pao_de_queijo', 'cake_slice', 'espresso', 'orange_juice'],
  },
  clinic: {
    kind: 'clinic',
    title: 'Clínica & Farmácia',
    icon: '🏥',
    items: ['bandage', 'vitamins', 'first_aid_kit', 'water_bottle'],
  },
  bookstore: {
    kind: 'bookstore',
    title: 'Livraria',
    icon: '📚',
    items: ['city_guide', 'novel_book', 'cereal_bar', 'espresso'],
  },
};

export function createStarterFridgeStock(): InventorySlot[] {
  return [
    { itemId: 'banana', quantity: 3 },
    { itemId: 'apple', quantity: 2 },
    { itemId: 'cereal_bar', quantity: 2 },
    { itemId: 'sandwich', quantity: 2 },
  ];
}

export function createStarterCarTrunkStock(): InventorySlot[] {
  return [
    { itemId: 'water_bottle', quantity: 1 },
    { itemId: 'bandage', quantity: 1 },
  ];
}

export function countInventoryItems(slots: ReadonlyArray<InventorySlot>): number {
  let total = 0;
  for (const slot of slots) {
    total += Math.max(0, slot.quantity);
  }
  return total;
}
