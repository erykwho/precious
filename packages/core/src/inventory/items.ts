export type FoodItemId = 'banana' | 'apple' | 'cereal_bar' | 'chips' | 'sandwich';

export interface FoodItemDefinition {
  id: FoodItemId;
  name: string;
  icon: string;
  price: number;
  hungerRestore: number;
  energyRestore: number;
  description: string;
}

export interface InventorySlot {
  itemId: FoodItemId;
  quantity: number;
}

export const INVENTORY_MAX_ITEMS = 12;

export const FOOD_CATALOG: Record<FoodItemId, FoodItemDefinition> = {
  banana: {
    id: 'banana',
    name: 'Banana',
    icon: '🍌',
    price: 3,
    hungerRestore: 14,
    energyRestore: 4,
    description: 'Fruta prática e leve para levar no bolso.',
  },
  apple: {
    id: 'apple',
    name: 'Maçã',
    icon: '🍎',
    price: 3,
    hungerRestore: 12,
    energyRestore: 3,
    description: 'Fácil de carregar e refrescante.',
  },
  cereal_bar: {
    id: 'cereal_bar',
    name: 'Barra de Cereal',
    icon: '🍫',
    price: 5,
    hungerRestore: 18,
    energyRestore: 8,
    description: 'Lanche rápido que dá um gás extra.',
  },
  chips: {
    id: 'chips',
    name: 'Salgadinho',
    icon: '🥨',
    price: 6,
    hungerRestore: 22,
    energyRestore: 0,
    description: 'Pacote crocante fácil de achar no mercado.',
  },
  sandwich: {
    id: 'sandwich',
    name: 'Sanduíche Natural',
    icon: '🥪',
    price: 12,
    hungerRestore: 42,
    energyRestore: 6,
    description: 'Refeição portátil que sustenta por horas.',
  },
};

export const FOOD_ITEM_LIST: ReadonlyArray<FoodItemDefinition> = [
  FOOD_CATALOG.banana,
  FOOD_CATALOG.apple,
  FOOD_CATALOG.cereal_bar,
  FOOD_CATALOG.chips,
  FOOD_CATALOG.sandwich,
];

export function createStarterFridgeStock(): InventorySlot[] {
  return [
    { itemId: 'banana', quantity: 3 },
    { itemId: 'apple', quantity: 2 },
    { itemId: 'cereal_bar', quantity: 2 },
    { itemId: 'sandwich', quantity: 2 },
  ];
}

export function countInventoryItems(slots: ReadonlyArray<InventorySlot>): number {
  let total = 0;
  for (const slot of slots) {
    total += Math.max(0, slot.quantity);
  }
  return total;
}
