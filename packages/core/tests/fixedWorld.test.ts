import { describe, expect, it } from 'vitest';
import {
  FIXED_CITIES,
  HOUSE_LAYOUTS,
  WORLD_SIZE_TILES,
  getFixedWorld,
} from '../src/index.js';

describe('Fixed 3-city world & 30 diverse house layouts', () => {
  it('defines 3 distinct named cities and 30 unique architectural house layouts', () => {
    expect(FIXED_CITIES).toHaveLength(3);
    expect(FIXED_CITIES.map((c) => c.name)).toEqual(['Vila Aurora', 'Porto Sol', 'Serra Verde']);

    expect(HOUSE_LAYOUTS).toHaveLength(30);
    const ids = new Set(HOUSE_LAYOUTS.map((l) => l.id));
    expect(ids.size).toBe(30);
  });

  it('places diverse neighbor houses using many layouts and visual styles across all 3 cities', () => {
    const world = getFixedWorld();
    expect(world.width).toBe(WORLD_SIZE_TILES);
    expect(world.height).toBe(WORLD_SIZE_TILES);

    const neighborHouses = world.buildings.filter((b) => b.kind === 'neighbor_house');
    expect(neighborHouses.length).toBeGreaterThanOrEqual(30);

    const layoutsUsed = new Set(neighborHouses.map((b) => b.layoutId));
    const facadeColors = new Set(neighborHouses.map((b) => b.style?.facadeColor));
    const roofColors = new Set(neighborHouses.map((b) => b.style?.roofColor));
    const windowStyles = new Set(neighborHouses.map((b) => b.style?.windowStyle));
    const doorStyles = new Set(neighborHouses.map((b) => b.style?.doorStyle));
    const gardenStyles = new Set(neighborHouses.map((b) => b.style?.gardenStyle));

    expect(layoutsUsed.size).toBe(30);
    expect(facadeColors.size).toBeGreaterThanOrEqual(8);
    expect(roofColors.size).toBeGreaterThanOrEqual(5);
    expect(windowStyles.size).toBe(4);
    expect(doorStyles.size).toBe(4);
    expect(gardenStyles.size).toBe(5);
  });
});
