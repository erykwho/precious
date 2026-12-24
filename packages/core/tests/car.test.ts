import { describe, expect, it } from 'vitest';
import { GameEngine, findCarPath, tileKey } from '../src/index.js';

describe('Drivable Car & Collision-Avoiding Road Navigation', () => {
  it('boards the parked car, drives rapidly on roads to Porto Sol, and exits cleanly', () => {
    const engine = new GameEngine({ seed: 'car-commute', enableRandomEvents: false });
    expect(engine.getSnapshot().car.inCar).toBe(false);
    expect(engine.world.getTile(engine.getSnapshot().car.tileX, engine.getSnapshot().car.tileY)).toBe(
      'road',
    );

    // Player is at (6, 9), car is at (6, 12) -> Manhattan dist = 3 -> boards immediately
    expect(engine.enterCar()).toBe(true);
    expect(engine.getSnapshot().car.inCar).toBe(true);

    // Drive east along Avenida Aurora toward Porto Sol (near Work at 64, 16)
    expect(engine.setTargetTile(64, 16)).toBe(true);
    const route = engine.getSnapshot().player.path;
    expect(route.length).toBeGreaterThan(20);

    // Every single tile in the car route must be a road tile (zero building/sidewalk collisions)
    for (const node of route) {
      expect(engine.world.getTile(node.tx, node.ty)).toBe('road');
    }

    // Advance up to 26.25 real seconds so the car yields to crossing pedestrians & live OBB-validated traffic and reaches Porto Sol
    for (let i = 0; i < 105; i += 1) {
      engine.step(0.25);
    }

    const arrived = engine.getSnapshot();
    expect(arrived.car.x).toBeGreaterThan(55);
    expect(arrived.car.tileX).toBeGreaterThanOrEqual(55);
    expect(arrived.player.tileX).toBe(arrived.car.tileX);

    // Exit car
    expect(engine.exitCar()).toBe(true);
    expect(engine.getSnapshot().car.inCar).toBe(false);
  });

  it('avoids blocked pedestrian tiles on the road when computing a car path', () => {
    const engine = new GameEngine({ seed: 'car-avoid', enableRandomEvents: false });
    const blocked = new Set<string>([tileKey(10, 13), tileKey(10, 14)]);

    const path = findCarPath(
      (x, y) => engine.world.getTile(x, y),
      blocked,
      { tx: 6, ty: 13 },
      { tx: 16, ty: 13 },
    );

    expect(path.length).toBeGreaterThan(0);
    for (const node of path) {
      expect(blocked.has(tileKey(node.tx, node.ty))).toBe(false);
      expect(engine.world.getTile(node.tx, node.ty)).toBe('road');
    }
  });

  it('persists car position and inCar state across serialize/deserialize', () => {
    const engine = new GameEngine({ seed: 'car-save', enableRandomEvents: false });
    expect(engine.enterCar()).toBe(true);
    expect(engine.setTargetTile(24, 14)).toBe(true);
    for (let i = 0; i < 20; i += 1) {
      engine.step(0.2);
    }

    const saved = engine.serialize();
    const restored = GameEngine.deserialize(saved, { enableRandomEvents: false });
    expect(restored.getSnapshot().car.inCar).toBe(true);
    expect(restored.getSnapshot().car.tileX).toBe(engine.getSnapshot().car.tileX);
    expect(restored.getSnapshot().car.tileY).toBe(engine.getSnapshot().car.tileY);
  });
});
