import { describe, expect, it } from 'vitest';
import {
  CityId,
  FurnitureKind,
  GameEngine,
  RoomKind,
  TileKind,
  WORLD_SIZE_TILES,
  WorldMap,
  findPath,
  generateChunk,
  getFixedWorld,
  isFurnitureBlockingMovement,
  isInteriorFloorTile,
  isResidentialBuildingKind,
  tileKey,
} from '../src/index.js';

const ALL_INTERIOR_FLOORS: ReadonlyArray<TileKind> = [
  'floor_wood',
  'floor_tile',
  'floor_carpet',
  'floor_concrete',
  'floor_checkered',
  'floor_parquet',
];

const ALL_ROOM_KINDS: ReadonlyArray<RoomKind> = [
  'bedroom',
  'bathroom',
  'kitchen',
  'living_room',
  'retail',
  'cafe_floor',
  'clinic_room',
  'office',
  'library',
  'civic_lobby',
  'hallway',
  'storage',
];

const ALL_FURNITURE_KINDS: ReadonlyArray<FurnitureKind> = [
  'bed',
  'fridge',
  'sofa',
  'table',
  'shower',
  'stove',
  'sink',
  'toilet',
  'counter',
  'cabinet',
  'bookshelf',
  'tv',
  'radio',
  'desk',
  'cash_register',
  'display_shelf',
  'chair',
  'lamp',
  'rug',
  'wardrobe',
  'medical_bed',
  'coffee_machine',
  'pastry_case',
  'dining_table',
  'plant_pot',
];

describe('M3: Enterable Commercial/Civic Interiors & Dense Furnishing', () => {
  it('converts all 15 commercial/civic buildings into enterable multi-room interiors with zero building tiles', () => {
    const world = getFixedWorld();
    const map = new WorldMap('m3-commercial');
    const commercialBuildings = world.buildings.filter((b) => !isResidentialBuildingKind(b.kind));

    expect(commercialBuildings.length).toBe(15);

    for (const b of commercialBuildings) {
      // Exterior front door is 'door_closed'
      const doorEdge = map.getEdgeBetween(
        b.doorTile.tx,
        b.doorTile.ty,
        b.doorTile.tx,
        b.doorTile.ty - 1,
      );
      expect(doorEdge, `${b.id} front door should be door_closed`).toBe('door_closed');

      // Every tile in footprint is an interior floor tile with a RoomKind, and ZERO 'building' tiles
      const walkableInteriorTiles: Array<{ tx: number; ty: number }> = [];
      for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
        for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
          const tile = world.tiles[ty * WORLD_SIZE_TILES + tx]!;
          expect(tile, `${b.id} (${tx},${ty}) must not be solid building`).not.toBe('building');
          expect(isInteriorFloorTile(tile), `${b.id} (${tx},${ty}) must be interior floor`).toBe(
            true,
          );
          expect(world.rooms[tileKey(tx, ty)], `${b.id} (${tx},${ty}) must have RoomKind`).toBeDefined();
          if (map.isWalkable(tx, ty)) {
            walkableInteriorTiles.push({ tx, ty });
          }
        }
      }

      // Entry tile just inside the door must be walkable
      const entryTx = b.doorTile.tx;
      const entryTy = b.doorTile.ty - 1;
      expect(map.isWalkable(entryTx, entryTy), `${b.id} entry tile must be walkable`).toBe(true);

      // Dense furniture (>= 7 props per commercial/civic building)
      const props = world.furniture.filter((f) => f.buildingId === b.id);
      expect(props.length, `${b.id} should have >= 7 furniture props`).toBeGreaterThanOrEqual(7);

      // Every walkable interior tile must be reachable via pathfinding from the exterior doorTile
      for (const target of walkableInteriorTiles) {
        const path = findPath(
          (fx, fy, nx, ny) => map.canStepBetween(fx, fy, nx, ny),
          b.doorTile,
          target,
        );
        expect(
          path.length,
          `${b.id} tile (${target.tx},${target.ty}) must be reachable from doorTile`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it('has curated visitable neighbor houses across all 3 cities while keeping neighbor_house:10,4 and others locked', () => {
    const world = getFixedWorld();
    const map = new WorldMap('m3-neighbors');
    const neighborHouses = world.buildings.filter((b) => b.kind === 'neighbor_house');

    expect(neighborHouses.length).toBeGreaterThanOrEqual(50);

    // neighbor_house:10,4 MUST remain locked for INV-BIZ-06 / neighborHouses.test.ts compatibility
    const nextDoor = neighborHouses.find((b) => b.id === 'neighbor_house:10,4');
    expect(nextDoor).toBeDefined();
    const nextDoorEdge = map.getEdgeBetween(
      nextDoor!.doorTile.tx,
      nextDoor!.doorTile.ty,
      nextDoor!.doorTile.tx,
      nextDoor!.doorTile.ty - 1,
    );
    expect(nextDoorEdge).toBe('door_locked');

    const visitableByCity: Record<CityId, number> = {
      vila_aurora: 0,
      porto_sol: 0,
      serra_verde: 0,
    };
    let visitableCount = 0;
    let lockedCount = 0;

    for (const house of neighborHouses) {
      const doorEdge = map.getEdgeBetween(
        house.doorTile.tx,
        house.doorTile.ty,
        house.doorTile.tx,
        house.doorTile.ty - 1,
      );
      const props = world.furniture.filter((f) => f.buildingId === house.id);
      expect(props.length, `${house.id} should be furnished`).toBeGreaterThanOrEqual(3);

      if (doorEdge === 'door_closed') {
        visitableCount += 1;
        if (house.cityId) {
          visitableByCity[house.cityId] += 1;
        }
        // Entry tile and every walkable room tile must be reachable from doorTile
        const entryTx = house.doorTile.tx;
        const entryTy = house.doorTile.ty - 1;
        expect(map.isWalkable(entryTx, entryTy), `${house.id} entry tile must be walkable`).toBe(
          true,
        );
        for (let ty = house.minTy; ty <= house.maxTy; ty += 1) {
          for (let tx = house.minTx; tx <= house.maxTx; tx += 1) {
            if (world.rooms[tileKey(tx, ty)] !== undefined && map.isWalkable(tx, ty)) {
              const path = findPath(
                (fx, fy, nx, ny) => map.canStepBetween(fx, fy, nx, ny),
                house.doorTile,
                { tx, ty },
              );
              expect(
                path.length,
                `${house.id} tile (${tx},${ty}) must be reachable from doorTile`,
              ).toBeGreaterThan(0);
            }
          }
        }
      } else {
        expect(doorEdge).toBe('door_locked');
        lockedCount += 1;
      }
    }

    expect(visitableCount).toBeGreaterThanOrEqual(12);
    expect(visitableCount).toBeLessThanOrEqual(24);
    expect(lockedCount).toBeGreaterThanOrEqual(35);
    expect(visitableByCity.vila_aurora).toBeGreaterThanOrEqual(3);
    expect(visitableByCity.porto_sol).toBeGreaterThanOrEqual(3);
    expect(visitableByCity.serra_verde).toBeGreaterThanOrEqual(3);
  });

  it('uses all 6 interior floor types, all 12 RoomKinds, and all 25 FurnitureKinds across the fixed world', () => {
    const world = getFixedWorld();

    const presentFloors = new Set<TileKind>();
    for (const t of world.tiles) {
      if (isInteriorFloorTile(t)) {
        presentFloors.add(t);
      }
    }
    for (const floor of ALL_INTERIOR_FLOORS) {
      expect(presentFloors.has(floor), `Expected interior floor ${floor} in world`).toBe(true);
    }

    const presentRooms = new Set<RoomKind>(Object.values(world.rooms));
    for (const room of ALL_ROOM_KINDS) {
      expect(presentRooms.has(room), `Expected RoomKind ${room} in world`).toBe(true);
    }

    const presentFurniture = new Set<FurnitureKind>(world.furniture.map((f) => f.kind));
    for (const kind of ALL_FURNITURE_KINDS) {
      expect(presentFurniture.has(kind), `Expected FurnitureKind ${kind} in world`).toBe(true);
    }
  });

  it('makes rug walkable while solid furniture blocks movement, and upgrades player_home densely', () => {
    const world = getFixedWorld();
    const map = new WorldMap('m3-rug-test');

    expect(isFurnitureBlockingMovement('rug')).toBe(false);
    expect(isFurnitureBlockingMovement('bed')).toBe(true);
    expect(isFurnitureBlockingMovement('desk')).toBe(true);
    expect(isFurnitureBlockingMovement('cash_register')).toBe(true);
    expect(isFurnitureBlockingMovement('medical_bed')).toBe(true);

    const rugs = world.furniture.filter((f) => f.kind === 'rug');
    expect(rugs.length).toBeGreaterThan(0);
    for (const rug of rugs) {
      expect(map.isWalkable(rug.tx, rug.ty), `rug at (${rug.tx},${rug.ty}) must be walkable`).toBe(
        true,
      );
    }

    const solidProps = world.furniture.filter((f) => f.kind !== 'rug');
    expect(solidProps.length).toBeGreaterThan(100);
    for (const prop of solidProps.slice(0, 40)) {
      expect(
        map.isWalkable(prop.tx, prop.ty),
        `solid prop ${prop.kind} at (${prop.tx},${prop.ty}) must block movement`,
      ).toBe(false);
    }

    const homeProps = world.furniture.filter((f) => f.buildingId === 'player_home');
    expect(homeProps.length).toBeGreaterThanOrEqual(12);
    expect(map.isWalkable(6, 9)).toBe(true); // player spawn
  });

  it('allows walking inside commercial/civic buildings & visitable neighbor houses with auto-open doors, currentBuildingId, and 3-state FoW', () => {
    const createEngineAt = (seed: string, tx: number, ty: number): GameEngine => {
      const base = new GameEngine({ seed, enableRandomEvents: false });
      const saved = base.serialize();
      saved.tileX = tx;
      saved.tileY = ty;
      saved.playerFacingAngle = -Math.PI / 2;
      return GameEngine.deserialize(saved, { enableRandomEvents: false });
    };

    const world = getFixedWorld();

    // 1. Walk into Café Aurora (18..21, 27..30), doorTile (20, 31), entry (20, 30)
    const cafe = world.buildings.find((b) => b.kind === 'cafe' && b.cityId === 'vila_aurora')!;
    const cafeEngine = createEngineAt('m3-enter-cafe', cafe.doorTile.tx, cafe.doorTile.ty);
    expect(cafeEngine.getSnapshot().visibility.currentBuildingId).toBeNull();

    const movedIntoCafe = cafeEngine.setTargetTile(cafe.doorTile.tx, cafe.doorTile.ty - 1);
    expect(movedIntoCafe).toBe(true);
    for (let i = 0; i < 20; i += 1) {
      cafeEngine.step(0.2);
    }
    const cafeSnap = cafeEngine.getSnapshot();
    expect(cafeSnap.visibility.currentBuildingId).toBe(cafe.id);
    expect(cafeSnap.visibility.exploredTiles.length).toBeGreaterThan(0);

    // 2. Walk into Mercado da Esquina (16..19, 4..7), doorTile (18, 8), entry (18, 7), then tap cash_register (19, 5)
    const market = world.buildings.find((b) => b.id === 'market_building:16,4')!;
    const marketEngine = createEngineAt('m3-enter-market', market.doorTile.tx, market.doorTile.ty);
    expect(marketEngine.setTargetTile(market.doorTile.tx, market.doorTile.ty - 1)).toBe(true);
    for (let i = 0; i < 20; i += 1) {
      marketEngine.step(0.2);
    }
    expect(marketEngine.getSnapshot().visibility.currentBuildingId).toBe(market.id);
    expect(marketEngine.getSnapshot().activeMenu).toBeNull();

    const register = world.furniture.find(
      (f) => f.buildingId === market.id && f.kind === 'cash_register',
    )!;
    expect(register).toBeDefined();
    expect(marketEngine.setTargetTile(register.tx, register.ty)).toBe(true);
    for (let i = 0; i < 30; i += 1) {
      marketEngine.step(0.2);
    }
    expect(marketEngine.getSnapshot().activeMenu?.kind).toBe('market');

    // 3. Walk into Seu Trabalho (62..66, 12..15), doorTile (64, 16), entry (64, 15), then tap desk (62, 12)
    const work = world.buildings.find((b) => b.kind === 'work_building')!;
    const workEngine = createEngineAt('m3-enter-work', work.doorTile.tx, work.doorTile.ty);
    expect(workEngine.setTargetTile(work.doorTile.tx, work.doorTile.ty - 1)).toBe(true);
    for (let i = 0; i < 20; i += 1) {
      workEngine.step(0.2);
    }
    expect(workEngine.getSnapshot().visibility.currentBuildingId).toBe(work.id);

    const desk = world.furniture.find((f) => f.buildingId === work.id && f.kind === 'desk')!;
    expect(desk).toBeDefined();
    expect(workEngine.setTargetTile(desk.tx, desk.ty)).toBe(true);
    for (let i = 0; i < 40; i += 1) {
      workEngine.step(0.2);
    }
    expect(workEngine.getSnapshot().player.activeAction?.kind).toBe('work');

    // 4. Walk into a visitable neighbor house
    const map = new WorldMap('m3-visitable-house');
    const visitableHouse = world.buildings.find(
      (b) =>
        b.kind === 'neighbor_house' &&
        map.getEdgeBetween(b.doorTile.tx, b.doorTile.ty, b.doorTile.tx, b.doorTile.ty - 1) ===
          'door_closed',
    )!;
    expect(visitableHouse).toBeDefined();
    const houseEngine = createEngineAt(
      'm3-visitable-house',
      visitableHouse.doorTile.tx,
      visitableHouse.doorTile.ty,
    );
    expect(
      houseEngine.setTargetTile(visitableHouse.doorTile.tx, visitableHouse.doorTile.ty - 1),
    ).toBe(true);
    for (let i = 0; i < 20; i += 1) {
      houseEngine.step(0.2);
    }
    expect(houseEngine.getSnapshot().visibility.currentBuildingId).toBe(visitableHouse.id);
  });

  it('guarantees BFS reachability of every walkable interior tile and every RoomKind across all buildings', () => {
    const world = getFixedWorld();
    const map = new WorldMap('m3-all-buildings-bfs');
    const cardinalDirs: ReadonlyArray<[number, number]> = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ];

    expect(world.buildings.length).toBeGreaterThanOrEqual(100);

    for (const b of world.buildings) {
      const interiorTiles = new Set<string>();
      const walkableInteriorTiles: Array<{ tx: number; ty: number }> = [];
      const roomKinds = new Set<RoomKind>();

      for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
        for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
          const room = world.rooms[tileKey(tx, ty)];
          if (room === undefined) {
            continue;
          }
          const key = tileKey(tx, ty);
          interiorTiles.add(key);
          roomKinds.add(room);
          if (map.isWalkable(tx, ty)) {
            walkableInteriorTiles.push({ tx, ty });
          }
        }
      }

      expect(interiorTiles.size, `${b.id} must have interior tiles`).toBeGreaterThan(0);
      expect(walkableInteriorTiles.length, `${b.id} must have walkable interior tiles`).toBeGreaterThan(0);
      expect(roomKinds.size, `${b.id} must have at least one RoomKind`).toBeGreaterThan(0);

      // Front door connects exterior doorTile to entry tile immediately north (ty - 1)
      const entryTx = b.doorTile.tx;
      const entryTy = b.doorTile.ty - 1;
      const frontDoorEdge = map.getEdgeBetween(b.doorTile.tx, b.doorTile.ty, entryTx, entryTy);
      expect(
        frontDoorEdge === 'door_closed' || frontDoorEdge === 'door_locked',
        `${b.id} front door edge must be door_closed or door_locked (got ${frontDoorEdge})`,
      ).toBe(true);
      expect(
        map.isWalkable(entryTx, entryTy),
        `${b.id} entry tile (${entryTx},${entryTy}) must be walkable`,
      ).toBe(true);

      // BFS from doorTile through the front door (unlocking door_locked for connectivity verification)
      const visited = new Set<string>();
      const visitedRoomKinds = new Set<RoomKind>();
      const entryKey = tileKey(entryTx, entryTy);
      const queue: Array<[number, number]> = [[entryTx, entryTy]];
      visited.add(entryKey);
      const entryRoom = world.rooms[entryKey];
      if (entryRoom) {
        visitedRoomKinds.add(entryRoom);
      }

      while (queue.length > 0) {
        const [cx, cy] = queue.shift()!;
        for (const [dx, dy] of cardinalDirs) {
          const nx = cx + dx;
          const ny = cy + dy;
          const nKey = tileKey(nx, ny);
          if (!interiorTiles.has(nKey) || visited.has(nKey)) {
            continue;
          }
          if (!map.isWalkable(nx, ny)) {
            continue;
          }
          const edge = map.getEdgeBetween(cx, cy, nx, ny);
          if (edge === 'wall' || edge === 'window' || edge === 'door_locked') {
            continue;
          }
          visited.add(nKey);
          const nRoom = world.rooms[nKey];
          if (nRoom) {
            visitedRoomKinds.add(nRoom);
          }
          queue.push([nx, ny]);
        }
      }

      expect(
        visited.size,
        `${b.id} (${b.layoutId ?? b.kind}): expected all ${walkableInteriorTiles.length} walkable interior tiles to be BFS-reachable, reached ${visited.size}`,
      ).toBe(walkableInteriorTiles.length);
      expect(
        visitedRoomKinds.size,
        `${b.id} (${b.layoutId ?? b.kind}): expected all ${roomKinds.size} rooms (${[...roomKinds].join(',')}) to have >= 1 reachable walkable tile, reached ${[...visitedRoomKinds].join(',')}`,
      ).toBe(roomKinds.size);
    }
  });

  it('is 100% deterministic across repeated generateChunk calls for interiors & furniture (INV-ARCH-02)', () => {
    const chunkA = generateChunk('det-m3', 2, 0);
    const chunkB = generateChunk('det-m3', 2, 0);
    expect(chunkA).toEqual(chunkB);
  });
});
