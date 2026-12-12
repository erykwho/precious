import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  PERSON_COLLISION_RADIUS,
  WorldMap,
  getFixedWorld,
  getFurnitureCollider,
  getParkedVehicleCollider,
  getStreetPropCollider,
  resolvePersonWorldCollision,
  resolveVehicleWorldCollision,
} from '../src/index.js';
import type { CarState } from '../src/index.js';

describe('Sub-tile world object collision (INV-BIZ-12)', () => {
  const fixed = getFixedWorld();
  const world = new WorldMap('collision-seed');

  it('provides tight circular colliders for slender street props that previously lacked collision', () => {
    const slenderKinds = [
      'streetlamp',
      'fire_hydrant',
      'mailbox',
      'trash_bin',
      'bollard',
      'traffic_light',
      'street_sign',
      'welcome_sign',
    ] as const;

    for (const kind of slenderKinds) {
      const prop = fixed.streetProps.find((p) => p.kind === kind);
      expect(prop, `expected prop of kind ${kind} in fixed world`).toBeDefined();
      if (!prop) continue;

      const col = getStreetPropCollider(prop);
      expect(col).not.toBeNull();
      expect(col?.shape).toBe('circle');
      if (col && col.shape === 'circle') {
        expect(col.radius).toBeGreaterThan(0.1);
        expect(col.radius).toBeLessThan(0.25);

        // Walking directly onto the prop center must be pushed out
        const res = resolvePersonWorldCollision(world, col.cx + 0.05, col.cy, -1, 0);
        expect(res.collided).toBe(true);
        const dist = Math.hypot(res.x - col.cx, res.y - col.cy);
        expect(dist).toBeGreaterThanOrEqual(PERSON_COLLISION_RADIUS + col.radius - 0.02);
      }
    }
  });

  it('blocks pedestrian movement against interior furniture (except rugs)', () => {
    const bed = fixed.furniture.find((f) => f.kind === 'bed');
    const rug = fixed.furniture.find((f) => f.kind === 'rug');
    expect(bed).toBeDefined();
    expect(rug).toBeDefined();

    expect(getFurnitureCollider(bed!)).not.toBeNull();
    expect(getFurnitureCollider(rug!)).toBeNull();

    const bedHit = resolvePersonWorldCollision(world, bed!.tx + 0.1, bed!.ty, -1, 0);
    expect(bedHit.collided).toBe(true);
  });

  it('uses oriented capsule colliders for parked vehicles and blocks pedestrians', () => {
    const parked = fixed.parkedVehicles[0];
    expect(parked).toBeDefined();
    const col = getParkedVehicleCollider(parked!);
    expect(col.shape).toBe('capsule');

    const res = resolvePersonWorldCollision(world, parked!.tx + 0.1, parked!.ty, -1, 0);
    expect(res.collided).toBe(true);
  });

  it('prevents pedestrians from walking through dynamic vehicles (player car / traffic) and NPCs', () => {
    const resCar = resolvePersonWorldCollision(world, 6.2, 12, -1, 0, {
      dynamicVehicles: [{ x: 6, y: 12, heading: 0 }],
    });
    expect(resCar.collided).toBe(true);
    const distFromCar = Math.hypot(resCar.x - 6, resCar.y - 12);
    expect(distFromCar).toBeGreaterThan(0.5);

    const resNpc = resolvePersonWorldCollision(world, 6.1, 9, -1, 0, {
      dynamicPersons: [{ x: 6, y: 9, radius: 0.24 }],
    });
    expect(resNpc.collided).toBe(true);
    const distFromNpc = Math.hypot(resNpc.x - 6, resNpc.y - 9);
    expect(distFromNpc).toBeGreaterThanOrEqual(PERSON_COLLISION_RADIUS + 0.24 - 0.02);
  });

  it('blocks vehicles against slender street props like streetlamps and fire hydrants', () => {
    const lamp = fixed.streetProps.find((p) => p.kind === 'streetlamp');
    expect(lamp).toBeDefined();
    const col = getStreetPropCollider(lamp!);
    expect(col?.shape).toBe('circle');
    if (!col || col.shape !== 'circle') return;

    const car: CarState = {
      x: col.cx + 0.3,
      y: col.cy,
      tileX: lamp!.tx,
      tileY: lamp!.ty,
      facingDir: 'E',
      inCar: true,
      heading: 0,
      steeringAngle: 0,
      speed: 4,
      lateralVelocity: 0,
      angularVelocity: 0,
      vx: 4,
      vy: 0,
      pitch: 0,
      roll: 0,
      brakeLightsOn: false,
      reverseLightsOn: false,
      wheelSpinPhase: 0,
      surface: 'sidewalk',
      controlMode: 'manual',
      headlightsOn: false,
      hornTimer: 0,
    };

    const res = resolveVehicleWorldCollision(car, col.cx + 1.0, col.cy, world, 1 / 60);
    expect(res.collided).toBe(true);
    expect(car.x).not.toBeCloseTo(col.cx + 0.3, 4);
  });

  it('prevents the player on foot from phasing through their own parked car in GameEngine', () => {
    const engine = new GameEngine({ seed: 'subtile-engine-test' });
    const initialSnap = engine.getSnapshot();
    const carX = initialSnap.car.x;
    const carY = initialSnap.car.y;

    // Walk directly south toward the player's own car from (6, 9) -> (6, 12)
    engine.setPlayerMoveVector(0, 1, false);
    for (let i = 0; i < 120; i += 1) {
      engine.step(0.05);
    }
    const afterSnap = engine.getSnapshot();
    const dist = Math.hypot(afterSnap.player.x - carX, afterSnap.player.y - carY);
    expect(dist).toBeGreaterThanOrEqual(0.55);
  });
});
