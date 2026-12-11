import { describe, expect, it } from 'vitest';
import {
  BuildingKind,
  CITY_ARCHITECTURAL_PALETTES,
  COMMERCIAL_PARKING_LOTS,
  CityId,
  FIXED_ROAD_SPLINES,
  HOUSE_LAYOUTS,
  WORLD_SIZE_TILES,
  WorldMap,
  generateChunk,
  getCityAtTile,
  getFixedWorld,
  isInteriorFloorTile,
  isResidentialBuildingKind,
  sampleRoadSpline,
} from '../src/index.js';

const ALL_EXPECTED_BUILDING_KINDS: ReadonlyArray<BuildingKind> = [
  'player_home',
  'neighbor_house',
  'work_building',
  'market_building',
  'cafe',
  'clinic',
  'civic_hall',
  'gas_station',
  'bookstore',
  'bakery',
  'office_plaza',
];

const ALL_CITY_IDS: ReadonlyArray<CityId> = ['vila_aurora', 'porto_sol', 'serra_verde'];

describe('M2: City Identity, 11 Building Archetypes, Rich Exteriors & Signage', () => {
  it('places all 11 functional BuildingKind archetypes with valid cityId and exterior metadata', () => {
    const world = getFixedWorld();
    const kindsPresent = new Set<BuildingKind>(world.buildings.map((b) => b.kind));

    for (const kind of ALL_EXPECTED_BUILDING_KINDS) {
      expect(kindsPresent.has(kind), `missing BuildingKind: ${kind}`).toBe(true);
    }
    expect(kindsPresent.size).toBe(11);

    // Every building has a valid cityId matching its footprint origin
    for (const b of world.buildings) {
      expect(b.cityId, `missing cityId on ${b.id}`).toBeDefined();
      expect(b.cityId).toBe(getCityAtTile(b.minTx, b.minTy).id);
    }

    // Commercial & civic buildings all have rich style & exterior metadata
    const commercial = world.buildings.filter((b) => !isResidentialBuildingKind(b.kind));
    expect(commercial.length).toBeGreaterThanOrEqual(14);
    for (const b of commercial) {
      expect(b.style, `missing style on ${b.id}`).toBeDefined();
      expect(b.exterior, `missing exterior on ${b.id}`).toBeDefined();
      expect(b.exterior?.signText, `missing signText on ${b.id}`).toBeTruthy();
      expect(b.exterior?.rooftopFeatures?.length ?? 0).toBeGreaterThan(0);
    }

    // Gas station has canopy metadata
    const gasStation = world.buildings.find((b) => b.kind === 'gas_station');
    expect(gasStation).toBeDefined();
    expect(gasStation?.exterior?.hasCanopy).toBe(true);
  });

  it('guarantees zero building overlaps with other buildings, roads, parks, or parking lots and keeps every door walkable', () => {
    const world = getFixedWorld();
    const map = new WorldMap('city-identity-test');

    // No building-to-building footprint overlap
    for (let i = 0; i < world.buildings.length; i += 1) {
      const a = world.buildings[i]!;
      for (let j = i + 1; j < world.buildings.length; j += 1) {
        const b = world.buildings[j]!;
        const overlapsX = a.minTx <= b.maxTx && a.maxTx >= b.minTx;
        const overlapsY = a.minTy <= b.maxTy && a.maxTy >= b.minTy;
        expect(overlapsX && overlapsY, `buildings overlap: ${a.id} and ${b.id}`).toBe(false);
      }
    }

    // No building overlaps road, park, or commercial parking lot; every doorTile is walkable
    for (const b of world.buildings) {
      for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
        for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
          const tile = world.tiles[ty * WORLD_SIZE_TILES + tx];
          expect(tile, `${b.id} overlaps road at (${tx},${ty})`).not.toBe('road');
          expect(tile, `${b.id} overlaps park at (${tx},${ty})`).not.toBe('park');
          for (const lot of COMMERCIAL_PARKING_LOTS) {
            const inLot = tx >= lot.minTx && tx <= lot.maxTx && ty >= lot.minTy && ty <= lot.maxTy;
            expect(inLot, `${b.id} overlaps parking lot ${lot.id}`).toBe(false);
          }
        }
      }

      expect(
        map.isWalkable(b.doorTile.tx, b.doorTile.ty),
        `doorTile (${b.doorTile.tx},${b.doorTile.ty}) for ${b.id} must be walkable`,
      ).toBe(true);
    }
  });

  it('preserves all 30 distinct HOUSE_LAYOUTS across neighbor houses', () => {
    const world = getFixedWorld();
    const neighborHouses = world.buildings.filter((b) => b.kind === 'neighbor_house');
    const layoutsUsed = new Set(neighborHouses.map((b) => b.layoutId).filter(Boolean));
    expect(neighborHouses.length).toBeGreaterThanOrEqual(HOUSE_LAYOUTS.length);
    expect(layoutsUsed.size).toBe(HOUSE_LAYOUTS.length);
  });

  it('enforces distinct 3-city architectural palettes & styles across Vila Aurora, Porto Sol, and Serra Verde', () => {
    const world = getFixedWorld();

    const facadesByCity = new Map<CityId, Set<number>>();
    const roofsByCity = new Map<CityId, Set<number>>();
    const doorsByCity = new Map<CityId, Set<string>>();

    for (const cityId of ALL_CITY_IDS) {
      const houses = world.buildings.filter(
        (b) => b.kind === 'neighbor_house' && b.cityId === cityId,
      );
      expect(houses.length, `expected neighbor houses in ${cityId}`).toBeGreaterThanOrEqual(8);

      const spec = CITY_ARCHITECTURAL_PALETTES[cityId];
      const facades = new Set<number>();
      const roofs = new Set<number>();
      const doors = new Set<string>();

      for (const h of houses) {
        expect(h.style).toBeDefined();
        expect(spec.facadeColors).toContain(h.style!.facadeColor);
        expect(spec.roofColors).toContain(h.style!.roofColor);
        expect(spec.windowStyles).toContain(h.style!.windowStyle);
        expect(spec.doorStyles).toContain(h.style!.doorStyle);
        expect(spec.gardenStyles).toContain(h.style!.gardenStyle);
        expect(spec.palettes).toContain(h.palette);

        facades.add(h.style!.facadeColor);
        roofs.add(h.style!.roofColor);
        doors.add(h.style!.doorStyle);
      }

      facadesByCity.set(cityId, facades);
      roofsByCity.set(cityId, roofs);
      doorsByCity.set(cityId, doors);
    }

    // Disjoint facade palettes between the 3 cities ensure unmistakable visual identity
    for (const c of facadesByCity.get('vila_aurora')!) {
      expect(facadesByCity.get('porto_sol')!.has(c)).toBe(false);
      expect(facadesByCity.get('serra_verde')!.has(c)).toBe(false);
    }
    for (const c of facadesByCity.get('porto_sol')!) {
      expect(facadesByCity.get('serra_verde')!.has(c)).toBe(false);
    }

    // Porto Sol commercial doors (glass/double) are distinct from Vila Aurora & Serra Verde residential doors
    expect(doorsByCity.get('porto_sol')!.has('glass')).toBe(true);
    expect(doorsByCity.get('vila_aurora')!.has('glass')).toBe(false);
    expect(doorsByCity.get('serra_verde')!.has('glass')).toBe(false);
  });

  it('places welcome signs, named street signs, interactive notice boards across all 3 cities, and unobstructed fuel pumps at Posto Sol', () => {
    const world = getFixedWorld();
    const map = new WorldMap('city-signage-test');

    // Welcome signs in all 3 cities, non-blocking
    const welcomeSigns = world.streetProps.filter((p) => p.kind === 'welcome_sign');
    expect(welcomeSigns.length).toBeGreaterThanOrEqual(3);
    for (const cityId of ALL_CITY_IDS) {
      const citySigns = welcomeSigns.filter((p) => p.metadata?.cityId === cityId);
      expect(citySigns.length, `missing welcome_sign for ${cityId}`).toBeGreaterThanOrEqual(1);
    }
    for (const ws of welcomeSigns) {
      expect(ws.blocksMovement).toBe(false);
    }

    // Named street signs in all 3 cities, non-blocking
    const streetSigns = world.streetProps.filter((p) => p.kind === 'street_sign');
    expect(streetSigns.length).toBeGreaterThanOrEqual(6);
    for (const cityId of ALL_CITY_IDS) {
      const cityStreets = streetSigns.filter((p) => p.cityId === cityId);
      expect(cityStreets.length, `missing street_sign in ${cityId}`).toBeGreaterThanOrEqual(2);
    }
    for (const ss of streetSigns) {
      expect(ss.blocksMovement).toBe(false);
      expect(typeof ss.metadata?.streetName).toBe('string');
      expect((ss.metadata?.streetName as string).length).toBeGreaterThan(3);
    }

    // Interactive notice boards in all 3 cities with city-specific notices
    const noticeBoards = world.streetProps.filter((p) => p.kind === 'notice_board');
    expect(noticeBoards.length).toBeGreaterThanOrEqual(3);
    for (const cityId of ALL_CITY_IDS) {
      const cityBoards = noticeBoards.filter((p) => p.cityId === cityId);
      expect(cityBoards.length, `missing notice_board in ${cityId}`).toBeGreaterThanOrEqual(1);
    }
    for (const nb of noticeBoards) {
      expect(nb.interactive).toBe(true);
      expect(nb.blocksMovement).toBe(true);
      expect(typeof nb.metadata?.title).toBe('string');
      expect(typeof nb.metadata?.notice1).toBe('string');
    }

    // Fuel pumps at Posto Sol & Posto da Serra without blocking doors or drive-through lanes
    const fuelPumps = world.streetProps.filter((p) => p.kind === 'fuel_pump');
    expect(fuelPumps.length).toBe(4);
    for (const fp of fuelPumps) {
      expect(fp.interactive).toBe(true);
      expect(fp.blocksMovement).toBe(true);
    }
    expect(map.isWalkable(44, 14)).toBe(true);
    expect(map.isWalkable(44, 15)).toBe(true);
    expect(map.isWalkable(44, 16)).toBe(true);
    expect(map.isWalkable(192, 177)).toBe(true);
    expect(map.isWalkable(192, 178)).toBe(true);
    expect(map.isWalkable(192, 179)).toBe(true);
  });

  it('keeps every building and gas station forecourt clear of all curved road splines', () => {
    const fixed = getFixedWorld();
    const splines = FIXED_ROAD_SPLINES.map((s) => ({
      halfWidth: s.halfWidth,
      points: sampleRoadSpline(s.points, 24),
    }));

    for (const b of fixed.buildings) {
      const extraSouth = b.kind === 'gas_station' ? 3 : 0;
      for (const s of splines) {
        for (const pt of s.points) {
          const cx = Math.max(b.minTx - 0.5, Math.min(b.maxTx + 0.5, pt.x));
          const cy = Math.max(b.minTy - 0.5, Math.min(b.maxTy + 0.5 + extraSouth, pt.y));
          const clearance = Math.hypot(pt.x - cx, pt.y - cy) - s.halfWidth;
          expect(clearance).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('never places any streetProp on drivable road tiles or building interior floors (BUG-M2-01)', () => {
    const world = getFixedWorld();
    const roadProps = world.streetProps.filter(
      (p) => world.tiles[p.ty * WORLD_SIZE_TILES + p.tx] === 'road',
    );
    const interiorFloorProps = world.streetProps.filter((p) => {
      const tile = world.tiles[p.ty * WORLD_SIZE_TILES + p.tx];
      return tile !== undefined && isInteriorFloorTile(tile);
    });

    expect(roadProps, `streetProps found on road tiles: ${roadProps.map((p) => `${p.id}@(${p.tx},${p.ty})`).join(', ')}`).toEqual([]);
    expect(interiorFloorProps, `streetProps found on interior floors: ${interiorFloorProps.map((p) => `${p.id}@(${p.tx},${p.ty})`).join(', ')}`).toEqual([]);
  });

  it('is 100% deterministic across repeated generateChunk calls (INV-ARCH-02)', () => {
    const chunkA = generateChunk('det-seed', 1, 0);
    const chunkB = generateChunk('det-seed', 1, 0);
    expect(chunkA).toEqual(chunkB);
  });
});
