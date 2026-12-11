import { describe, expect, it } from 'vitest';
import {
  CAR_FUEL_PER_TILE,
  CHUNK_SIZE,
  FIXED_CITIES,
  FIXED_RIVER_SPLINES,
  FIXED_ROAD_SPLINES,
  GameEngine,
  WORLD_CHUNKS,
  WORLD_SIZE_TILES,
  WorldMap,
  findCarPath,
  generateChunk,
  getCityAtTile,
  getCityContainingTile,
  getFixedWorld,
  isDrivableRoadTile,
  isVehicleBlockedTile,
  isWalkableTileKind,
  tileKey,
  tileKindToVehicleSurface,
} from '../src/index.js';

describe('M1: Expanded 288x288 World, Rivers, Bridges, Forests & Lazy Chunking', () => {
  it('defines a 288x288 (12x12 chunks) world with 3 well-separated cities and anchored player_home', () => {
    expect(CHUNK_SIZE).toBe(24);
    expect(WORLD_CHUNKS).toBe(12);
    expect(WORLD_SIZE_TILES).toBe(288);

    const fixed = getFixedWorld();
    expect(fixed.width).toBe(288);
    expect(fixed.height).toBe(288);
    expect(fixed.tiles.length).toBe(288 * 288);

    const aurora = FIXED_CITIES.find((c) => c.id === 'vila_aurora')!;
    const porto = FIXED_CITIES.find((c) => c.id === 'porto_sol')!;
    const serra = FIXED_CITIES.find((c) => c.id === 'serra_verde')!;

    // Cities separated by >= 110 tiles of countryside/forests/rivers
    expect(porto.minTx - aurora.maxTx).toBeGreaterThanOrEqual(110);
    expect(serra.minTy - aurora.maxTy).toBeGreaterThanOrEqual(110);
    expect(serra.minTy - porto.maxTy).toBeGreaterThanOrEqual(110);

    // Player home anchored at (4..8, 4..8), door (6, 9), car (6, 12) for INV-BIZ-10 save compatibility
    const home = fixed.buildings.find((b) => b.id === 'player_home')!;
    expect(home.minTx).toBe(4);
    expect(home.minTy).toBe(4);
    expect(home.maxTx).toBe(8);
    expect(home.maxTy).toBe(8);
    expect(home.doorTile).toEqual({ tx: 6, ty: 9 });

    const engine = new GameEngine({ seed: 'm1-anchor-check', enableRandomEvents: false });
    const snap = engine.getSnapshot();
    expect(snap.player.tileX).toBe(6);
    expect(snap.player.tileY).toBe(9);
    expect(snap.car.tileX).toBe(6);
    expect(snap.car.tileY).toBe(12);

    // Abundant residential houses in all 3 cities for M2 200-500 inhabitants/city
    for (const city of FIXED_CITIES) {
      const cityHouses = fixed.buildings.filter(
        (b) => b.kind === 'neighbor_house' && b.cityId === city.id,
      );
      expect(cityHouses.length, `expected abundant houses in ${city.id}`).toBeGreaterThanOrEqual(25);
    }
  });

  it('distinguishes urban tiles from countryside via getCityContainingTile and nearest-city getCityAtTile', () => {
    expect(getCityContainingTile(6, 9)?.id).toBe('vila_aurora');
    expect(getCityContainingTile(244, 44)?.id).toBe('porto_sol');
    expect(getCityContainingTile(146, 240)?.id).toBe('serra_verde');

    // Mid-countryside between Vila Aurora and Porto Sol
    expect(getCityContainingTile(140, 42)).toBeNull();
    const nearest = getCityAtTile(140, 42);
    expect(['vila_aurora', 'porto_sol', 'serra_verde']).toContain(nearest.id);
  });

  it('renders winding rivers as impassable water and road-river crossings as walkable, drivable bridges', () => {
    expect(FIXED_RIVER_SPLINES.length).toBeGreaterThanOrEqual(2);
    expect(FIXED_ROAD_SPLINES.some((s) => s.roadClass === 'highway')).toBe(true);
    expect(FIXED_ROAD_SPLINES.some((s) => s.roadClass === 'urban')).toBe(true);

    expect(isWalkableTileKind('water')).toBe(false);
    expect(isWalkableTileKind('bridge')).toBe(true);
    expect(isWalkableTileKind('forest')).toBe(true);
    expect(isDrivableRoadTile('road')).toBe(true);
    expect(isDrivableRoadTile('bridge')).toBe(true);
    expect(isDrivableRoadTile('water')).toBe(false);
    expect(isDrivableRoadTile('forest')).toBe(false);
    expect(tileKindToVehicleSurface('bridge')).toBe('road');
    expect(tileKindToVehicleSurface('forest')).toBe('grass');

    const fixed = getFixedWorld();
    const map = new WorldMap('m1-rivers-bridges');

    let waterCount = 0;
    let bridgeCount = 0;
    let checkedWater = 0;
    let checkedBridge = 0;

    for (let ty = 0; ty < WORLD_SIZE_TILES; ty += 1) {
      for (let tx = 0; tx < WORLD_SIZE_TILES; tx += 1) {
        const kind = fixed.tiles[ty * WORLD_SIZE_TILES + tx];
        if (kind === 'water') {
          waterCount += 1;
          if (checkedWater < 50) {
            expect(map.isWalkable(tx, ty)).toBe(false);
            expect(isVehicleBlockedTile(map, tx, ty)).toBe(true);
            checkedWater += 1;
          }
        } else if (kind === 'bridge') {
          bridgeCount += 1;
          if (checkedBridge < 50) {
            expect(map.isWalkable(tx, ty)).toBe(true);
            expect(map.isSafeRoadTile(tx, ty)).toBe(true);
            expect(isVehicleBlockedTile(map, tx, ty)).toBe(false);
            checkedBridge += 1;
          }
        }
      }
    }

    expect(waterCount).toBeGreaterThan(1500);
    expect(bridgeCount).toBeGreaterThan(40);
  });

  it('routes cars across river bridges between all 3 cities via findCarPath', () => {
    const fixed = getFixedWorld();
    const map = new WorldMap('m1-cross-city-car-nav');
    const blocked = map.getParkedVehicleTileKeys();

    const auroraStart = { tx: 6, ty: 12 };
    const portoGoal = fixed.buildings.find((b) => b.kind === 'work_building')!.doorTile;
    const serraGoal = fixed.buildings.find(
      (b) => b.kind === 'market_building' && b.cityId === 'serra_verde',
    )!.doorTile;

    const auroraToPorto = findCarPath((x, y) => map.getTile(x, y), blocked, auroraStart, portoGoal);
    expect(auroraToPorto.length).toBeGreaterThan(150);
    expect(auroraToPorto.some((s) => map.getTile(s.tx, s.ty) === 'bridge')).toBe(true);
    expect(auroraToPorto.every((s) => isDrivableRoadTile(map.getTile(s.tx, s.ty)))).toBe(true);

    const auroraToSerra = findCarPath((x, y) => map.getTile(x, y), blocked, auroraStart, serraGoal);
    expect(auroraToSerra.length).toBeGreaterThan(150);
    expect(auroraToSerra.some((s) => map.getTile(s.tx, s.ty) === 'bridge')).toBe(true);
    expect(auroraToSerra.every((s) => isDrivableRoadTile(map.getTile(s.tx, s.ty)))).toBe(true);

    const portoToSerra = findCarPath((x, y) => map.getTile(x, y), blocked, portoGoal, serraGoal);
    expect(portoToSerra.length).toBeGreaterThan(150);
    expect(portoToSerra.some((s) => map.getTile(s.tx, s.ty) === 'bridge')).toBe(true);
    expect(portoToSerra.every((s) => isDrivableRoadTile(map.getTile(s.tx, s.ty)))).toBe(true);
  });

  it('generates deterministic forests, solid oak/birch trees, non-blocking bush clusters, and 2 gas stations with tuned fuel', () => {
    expect(CAR_FUEL_PER_TILE).toBe(0.15);

    const fixed = getFixedWorld();
    const map = new WorldMap('m1-forests');

    const gasStations = fixed.buildings.filter((b) => b.kind === 'gas_station');
    expect(gasStations.length).toBe(2);

    const forestTiles = fixed.tiles.filter((t) => t === 'forest').length;
    expect(forestTiles).toBeGreaterThan(5000);

    const oaks = fixed.streetProps.filter((p) => p.kind === 'oak_tree');
    const birches = fixed.streetProps.filter((p) => p.kind === 'birch_tree');
    const bushes = fixed.streetProps.filter((p) => p.kind === 'bush_cluster');

    expect(oaks.length).toBeGreaterThan(100);
    expect(birches.length).toBeGreaterThan(80);
    expect(bushes.length).toBeGreaterThan(80);

    // Oak & birch trees block movement; bush_cluster is walkable decorative undergrowth
    for (const tree of [...oaks.slice(0, 20), ...birches.slice(0, 20)]) {
      expect(tree.blocksMovement).toBe(true);
      expect(map.isWalkable(tree.tx, tree.ty)).toBe(false);
      expect(isVehicleBlockedTile(map, tree.tx, tree.ty)).toBe(true);
    }
    for (const bush of bushes.slice(0, 20)) {
      expect(bush.blocksMovement).toBe(false);
      expect(map.isWalkable(bush.tx, bush.ty)).toBe(true);
    }

    // Determinism across repeated chunk generation
    const cA = generateChunk('det-forest', 4, 4);
    const cB = generateChunk('det-forest', 4, 4);
    expect(cA).toEqual(cB);
  });

  it('loads chunks lazily on demand and preserves lossless edgeOverrides across chunk instantiation', () => {
    const map = new WorldMap('m1-lazy-chunks');
    expect(map.getLoadedChunkCount()).toBe(0);

    // Flat O(1) queries do not trigger chunk instantiation
    expect(map.getTile(6, 9)).toBe('sidewalk');
    expect(map.isWalkable(6, 9)).toBe(true);
    const homeDoorEdge = map.getEdgeBetween(6, 9, 6, 8);
    expect(homeDoorEdge).toBe('door_closed');
    expect(map.getLoadedChunkCount()).toBe(0);

    // Mutate door edge BEFORE chunk (0, 0) is ever loaded
    const key = map.setEdgeBetween(6, 9, 6, 8, 'door_open');
    expect(key).not.toBeNull();
    expect(map.getEdgeBetween(6, 9, 6, 8)).toBe('door_open');
    expect(map.getLoadedChunkCount()).toBe(0);

    // Lazily instantiating chunk (0, 0) reflects the edge override
    const chunk00 = map.getChunk(0, 0);
    expect(map.getLoadedChunkCount()).toBe(1);
    expect(chunk00.edges[tileKey(6, 9)]?.north).toBe('door_open');
  });

  it('rescues legacy 96x96 saves cleanly on deserialize (INV-BIZ-10)', () => {
    // 1. Legacy Vila Aurora save at (6, 9) remains valid in-place
    const auroraSave = new GameEngine({ seed: 'legacy-aurora', enableRandomEvents: false }).serialize();
    const loadedAurora = GameEngine.deserialize(auroraSave, { enableRandomEvents: false });
    expect(loadedAurora.getSnapshot().player.tileX).toBe(6);
    expect(loadedAurora.getSnapshot().player.tileY).toBe(9);

    // 2. Legacy Porto Sol (64, 16) and Serra Verde (58, 68) coordinates deserialize cleanly
    for (const [legacyX, legacyY] of [
      [64, 16],
      [58, 68],
    ] as const) {
      const legacy = new GameEngine({ seed: `legacy-${legacyX}-${legacyY}`, enableRandomEvents: false }).serialize();
      legacy.tileX = legacyX;
      legacy.tileY = legacyY;
      legacy.playerX = legacyX;
      legacy.playerY = legacyY;
      legacy.carTileX = legacyX;
      legacy.carTileY = legacyY;
      legacy.carX = legacyX;
      legacy.carY = legacyY;

      const loaded = GameEngine.deserialize(legacy, { enableRandomEvents: false });
      const snap = loaded.getSnapshot();
      expect(loaded.world.isTileEscapable(snap.player.tileX, snap.player.tileY)).toBe(true);
      expect(isVehicleBlockedTile(loaded.world, snap.car.tileX, snap.car.tileY)).toBe(false);
    }
  });
});
