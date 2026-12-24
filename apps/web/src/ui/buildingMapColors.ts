import type { BuildingKind } from '@precious/core';

/**
 * Minimap and world-map color palette per building archetype.
 */
export const BUILDING_MAP_COLORS: Record<BuildingKind, string> = {
  player_home: '#38bdf8',
  neighbor_house: '#94a3b8',
  work_building: '#fbbf24',
  market_building: '#34d399',
  cafe: '#f59e0b',
  bakery: '#fb923c',
  clinic: '#f43f5e',
  bookstore: '#a78bfa',
  civic_hall: '#60a5fa',
  gas_station: '#ef4444',
  office_plaza: '#818cf8',
};
