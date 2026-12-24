import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  WORLD_SIZE_TILES,
  getFixedWorld,
  isFurnitureBlockingMovement,
  isInsideFixedWorld,
} from '../src/index.js';

const RESCUE_LOG_MESSAGE = 'Posição ajustada para um ponto seguro.';

function findWalkableInteriorTile(
  engine: GameEngine,
  buildingKind: string,
  requireLockedDoor?: boolean,
): { tx: number; ty: number; buildingId: string } {
  const fixed = getFixedWorld();
  for (const building of fixed.buildings) {
    if (building.kind !== buildingKind) {
      continue;
    }
    if (requireLockedDoor !== undefined) {
      const doorEdge = engine.world.getEdgeBetween(
        building.doorTile.tx,
        building.doorTile.ty,
        building.doorTile.tx,
        building.doorTile.ty - 1,
      );
      const isLocked = doorEdge === 'door_locked';
      if (isLocked !== requireLockedDoor) {
        continue;
      }
    }
    for (let ty = building.minTy; ty <= building.maxTy; ty += 1) {
      for (let tx = building.minTx; tx <= building.maxTx; tx += 1) {
        if (engine.world.isInteriorTile(tx, ty) && engine.world.isWalkable(tx, ty)) {
          return { tx, ty, buildingId: building.id };
        }
      }
    }
  }
  throw new Error(`No matching walkable interior tile found for building kind=${buildingKind}`);
}

describe('Navigation Rescue — Safe Spawn, Deserialize & Runtime Guard (v1.3.1)', () => {
  it('spawns a fresh GameEngine on a walkable escapable tile and car on a safe road tile', () => {
    const engine = new GameEngine({ seed: 'safe-spawn-seed', enableRandomEvents: false });
    const snap = engine.getSnapshot();

    expect(isInsideFixedWorld(snap.player.tileX, snap.player.tileY)).toBe(true);
    expect(engine.world.isWalkable(snap.player.tileX, snap.player.tileY)).toBe(true);
    expect(engine.world.isTileEscapable(snap.player.tileX, snap.player.tileY)).toBe(true);

    expect(isInsideFixedWorld(snap.car.tileX, snap.car.tileY)).toBe(true);
    expect(engine.world.isSafeRoadTile(snap.car.tileX, snap.car.tileY)).toBe(true);
  });

  it('rescues exact user bug coordinate (22, -3) on deserialize and allows immediate tap and drag movement', () => {
    const base = new GameEngine({ seed: 'repro-22-neg3', enableRandomEvents: false });
    const saved = base.serialize();
    saved.tileX = 22;
    saved.tileY = -3;

    const loaded = GameEngine.deserialize(saved, { enableRandomEvents: false });
    const snap = loaded.getSnapshot();

    expect(isInsideFixedWorld(snap.player.tileX, snap.player.tileY)).toBe(true);
    expect(loaded.world.isTileEscapable(snap.player.tileX, snap.player.tileY)).toBe(true);
    expect(snap.logs.some((entry) => entry.message === RESCUE_LOG_MESSAGE)).toBe(true);

    const startX = snap.player.x;
    const startY = snap.player.y;
    expect(loaded.setTargetTile(22, 2)).toBe(true);
    for (let i = 0; i < 10; i += 1) {
      loaded.step(0.1);
    }
    const afterTap = loaded.getSnapshot().player;
    expect(Math.hypot(afterTap.x - startX, afterTap.y - startY)).toBeGreaterThan(0.5);

    const beforeSteerX = afterTap.x;
    const beforeSteerY = afterTap.y;
    expect(loaded.steerTowardTile(25, 2)).toBe(true);
    for (let i = 0; i < 8; i += 1) {
      loaded.step(0.1);
    }
    const afterSteer = loaded.getSnapshot().player;
    expect(Math.hypot(afterSteer.x - beforeSteerX, afterSteer.y - beforeSteerY)).toBeGreaterThan(
      0.3,
    );
  });

  it('rescues extreme, negative, NaN, and Infinity coordinates for player and car', () => {
    const extremeCases: Array<[number, number]> = [
      [-50, -50],
      [WORLD_SIZE_TILES + 24, WORLD_SIZE_TILES + 24],
      [Number.NaN, Number.POSITIVE_INFINITY],
      [Number.NEGATIVE_INFINITY, Number.NaN],
    ];

    for (const [badX, badY] of extremeCases) {
      const saved = new GameEngine({ seed: 'extreme-coords', enableRandomEvents: false }).serialize();
      saved.tileX = badX;
      saved.tileY = badY;
      saved.carTileX = badX;
      saved.carTileY = badY;

      const loaded = GameEngine.deserialize(saved, { enableRandomEvents: false });
      const snap = loaded.getSnapshot();

      expect(snap.player.tileX).toBeGreaterThanOrEqual(0);
      expect(snap.player.tileX).toBeLessThan(WORLD_SIZE_TILES);
      expect(snap.player.tileY).toBeGreaterThanOrEqual(0);
      expect(snap.player.tileY).toBeLessThan(WORLD_SIZE_TILES);
      expect(loaded.world.isTileEscapable(snap.player.tileX, snap.player.tileY)).toBe(true);
      expect(loaded.world.isSafeRoadTile(snap.car.tileX, snap.car.tileY)).toBe(true);
      expect(snap.logs.some((entry) => entry.message === RESCUE_LOG_MESSAGE)).toBe(true);
    }

    // Also test inCar: true with invalid car & player coordinates
    const inCarSaved = new GameEngine({ seed: 'extreme-incar', enableRandomEvents: false }).serialize();
    inCarSaved.inCar = true;
    inCarSaved.tileX = -10;
    inCarSaved.tileY = -10;
    inCarSaved.carTileX = Number.NaN;
    inCarSaved.carTileY = Number.POSITIVE_INFINITY;

    const loadedInCar = GameEngine.deserialize(inCarSaved, { enableRandomEvents: false });
    const inCarSnap = loadedInCar.getSnapshot();
    expect(inCarSnap.car.inCar).toBe(true);
    expect(loadedInCar.world.isSafeRoadTile(inCarSnap.car.tileX, inCarSnap.car.tileY)).toBe(true);
    expect(inCarSnap.player.tileX).toBe(inCarSnap.car.tileX);
    expect(inCarSnap.player.tileY).toBe(inCarSnap.car.tileY);
    expect(inCarSnap.logs.some((entry) => entry.message === RESCUE_LOG_MESSAGE)).toBe(true);
  });

  it('rescues saves placed inside locked neighbor_house, blocking streetProp, solid furniture, or parkedVehicle', () => {
    const probe = new GameEngine({ seed: 'trapped-cases', enableRandomEvents: false });
    const fixed = getFixedWorld();

    const lockedHouseTile = findWalkableInteriorTile(probe, 'neighbor_house', true);
    expect(probe.world.isTileEscapable(lockedHouseTile.tx, lockedHouseTile.ty)).toBe(false);

    const blockingProp = fixed.streetProps.find((p) => p.blocksMovement);
    expect(blockingProp).toBeDefined();

    const parkedVehicle = fixed.parkedVehicles[0];
    expect(parkedVehicle).toBeDefined();

    const homeBuilding = fixed.buildings.find((b) => b.kind === 'player_home');
    expect(homeBuilding).toBeDefined();
    let solidFurnitureTile: { tx: number; ty: number } | null = null;
    if (homeBuilding) {
      for (let ty = homeBuilding.minTy; ty <= homeBuilding.maxTy && !solidFurnitureTile; ty += 1) {
        for (let tx = homeBuilding.minTx; tx <= homeBuilding.maxTx && !solidFurnitureTile; tx += 1) {
          const furn = probe.world.getFurnitureAt(tx, ty);
          if (furn && (furn.blocksMovement ?? isFurnitureBlockingMovement(furn.kind))) {
            solidFurnitureTile = { tx, ty };
          }
        }
      }
    }
    expect(solidFurnitureTile).not.toBeNull();

    const trappedTargets = [
      { label: 'locked neighbor_house', tx: lockedHouseTile.tx, ty: lockedHouseTile.ty },
      { label: 'blocking streetProp', tx: blockingProp!.tx, ty: blockingProp!.ty },
      { label: 'solid furniture', tx: solidFurnitureTile!.tx, ty: solidFurnitureTile!.ty },
      { label: 'parkedVehicle', tx: parkedVehicle!.tx, ty: parkedVehicle!.ty },
    ];

    for (const target of trappedTargets) {
      const saved = new GameEngine({ seed: `rescue-${target.label}`, enableRandomEvents: false }).serialize();
      saved.tileX = target.tx;
      saved.tileY = target.ty;

      const loaded = GameEngine.deserialize(saved, { enableRandomEvents: false });
      const snap = loaded.getSnapshot();

      expect(snap.player.tileX !== target.tx || snap.player.tileY !== target.ty).toBe(true);
      expect(loaded.world.isTileEscapable(snap.player.tileX, snap.player.tileY)).toBe(true);
      expect(loaded.world.isInteriorTile(snap.player.tileX, snap.player.tileY)).toBe(false);
      expect(snap.logs.some((entry) => entry.message === RESCUE_LOG_MESSAGE)).toBe(true);

      // Verify immediate movement succeeds from the rescued position
      const candidates = [
        [snap.player.tileX + 1, snap.player.tileY],
        [snap.player.tileX - 1, snap.player.tileY],
        [snap.player.tileX, snap.player.tileY + 1],
        [snap.player.tileX, snap.player.tileY - 1],
      ];
      const moved = candidates.some(([nx, ny]) => loaded.setTargetTile(nx!, ny!));
      expect(moved).toBe(true);
    }
  });

  it('does NOT move valid saves inside player_home, enterable M3 buildings, or normal outdoor tiles', () => {
    const probe = new GameEngine({ seed: 'valid-saves', enableRandomEvents: false });

    const enterableKinds = [
      'player_home',
      'market_building',
      'cafe',
      'clinic',
      'civic_hall',
      'bookstore',
      'bakery',
      'work_building',
    ] as const;

    for (const kind of enterableKinds) {
      const tile = findWalkableInteriorTile(probe, kind);
      expect(probe.world.isTileEscapable(tile.tx, tile.ty)).toBe(true);

      const saved = new GameEngine({ seed: `valid-${kind}`, enableRandomEvents: false }).serialize();
      saved.tileX = tile.tx;
      saved.tileY = tile.ty;

      const loaded = GameEngine.deserialize(saved, { enableRandomEvents: false });
      const snap = loaded.getSnapshot();

      expect(snap.player.tileX).toBe(tile.tx);
      expect(snap.player.tileY).toBe(tile.ty);
      expect(snap.logs.some((entry) => entry.message === RESCUE_LOG_MESSAGE)).toBe(false);
    }

    // Normal outdoor sidewalk tile (6, 9)
    const outdoorSaved = new GameEngine({ seed: 'valid-outdoor', enableRandomEvents: false }).serialize();
    outdoorSaved.tileX = 6;
    outdoorSaved.tileY = 9;
    const outdoorLoaded = GameEngine.deserialize(outdoorSaved, { enableRandomEvents: false });
    const outdoorSnap = outdoorLoaded.getSnapshot();
    expect(outdoorSnap.player.tileX).toBe(6);
    expect(outdoorSnap.player.tileY).toBe(9);
    expect(outdoorSnap.logs.some((entry) => entry.message === RESCUE_LOG_MESSAGE)).toBe(false);
  });

  it('self-heals at runtime in setTargetTile and steerTowardTile if player becomes stranded', () => {
    const engineForTap = new GameEngine({ seed: 'runtime-tap', enableRandomEvents: false });
    const internalTap = engineForTap as unknown as {
      s: { player: { x: number; y: number; tileX: number; tileY: number } };
    };
    internalTap.s.player.x = 22;
    internalTap.s.player.y = -3;
    internalTap.s.player.tileX = 22;
    internalTap.s.player.tileY = -3;

    expect(engineForTap.setTargetTile(22, 2)).toBe(true);
    const tapSnap = engineForTap.getSnapshot();
    expect(isInsideFixedWorld(tapSnap.player.tileX, tapSnap.player.tileY)).toBe(true);
    expect(engineForTap.world.isTileEscapable(tapSnap.player.tileX, tapSnap.player.tileY)).toBe(true);
    expect(tapSnap.logs.some((entry) => entry.message === RESCUE_LOG_MESSAGE)).toBe(true);

    const engineForSteer = new GameEngine({ seed: 'runtime-steer', enableRandomEvents: false });
    const lockedTile = findWalkableInteriorTile(engineForSteer, 'neighbor_house', true);
    const internalSteer = engineForSteer as unknown as {
      s: { player: { x: number; y: number; tileX: number; tileY: number } };
    };
    internalSteer.s.player.x = lockedTile.tx;
    internalSteer.s.player.y = lockedTile.ty;
    internalSteer.s.player.tileX = lockedTile.tx;
    internalSteer.s.player.tileY = lockedTile.ty;

    expect(engineForSteer.steerTowardTile(lockedTile.tx, lockedTile.ty + 4)).toBe(true);
    const steerSnap = engineForSteer.getSnapshot();
    expect(engineForSteer.world.isTileEscapable(steerSnap.player.tileX, steerSnap.player.tileY)).toBe(
      true,
    );
    expect(engineForSteer.world.isInteriorTile(steerSnap.player.tileX, steerSnap.player.tileY)).toBe(
      false,
    );
    expect(steerSnap.logs.some((entry) => entry.message === RESCUE_LOG_MESSAGE)).toBe(true);
  });
});
