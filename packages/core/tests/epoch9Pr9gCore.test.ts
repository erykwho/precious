import { describe, expect, it } from 'vitest';
import {
  NpcManager,
  WorldMap,
  buildValidatedTurnArc,
  evaluateRoadSplineAtS,
  getRoadLaneNetwork,
  TRAFFIC_LANE_OFFSET,
} from '../src/index';

describe('Epoch 9 PR 9G — Core OBB traffic checks & stationary car NPC pushout', () => {
  it('validates 4-corner OBB footprints across 13 Bezier samples (totalChecks = 65)', () => {
    const world = new WorldMap('pr9g-obb-seed');
    const network = getRoadLaneNetwork();
    let checked = 0;
    for (const spline of network) {
      for (const link of spline.junctions) {
        const target = network[link.toSplineIndex];
        if (!target) continue;
        const fromSample = evaluateRoadSplineAtS(spline, link.fromS);
        const toSample = evaluateRoadSplineAtS(target, link.toS);
        const inFx = fromSample.tx;
        const inFy = fromSample.ty;
        const toFx = toSample.tx * link.toDir;
        const toFy = toSample.ty * link.toDir;
        if (inFx * toFx + inFy * toFy < -0.25) continue;

        const p0x = fromSample.x - inFy * TRAFFIC_LANE_OFFSET;
        const p0y = fromSample.y + inFx * TRAFFIC_LANE_OFFSET;
        const arc = buildValidatedTurnArc(
          world,
          p0x,
          p0y,
          inFx,
          inFy,
          (fromSample.x + toSample.x) * 0.5,
          (fromSample.y + toSample.y) * 0.5,
          target,
          link.toS,
          link.toDir,
        );
        expect(arc.totalChecks).toBe(65);
        expect(arc.drivableScore).toBeGreaterThan(0);
        expect(arc.drivableScore).toBeLessThanOrEqual(65);
        checked += 1;
        break;
      }
      if (checked >= 3) break;
    }
    expect(checked).toBeGreaterThanOrEqual(1);
  });

  it('pushes walking/idle NPCs clear of stationary parked player car doors without breaking pause freeze', () => {
    const world = new WorldMap('pr9g-parked-car-avoid');
    const mgr = new NpcManager('pr9g-parked-car-avoid');
    const carX = 6.0;
    const carY = 12.0;
    const weather = { kind: 'clear' as const, intensity: 0, nextChangeMinute: 900 };

    // Hydrate active NPCs near Vila Aurora spawn road
    mgr.syncNearbyResidents(world, 6, 9, 10);

    // Place an active NPC directly touching the parked car's right door (localR = 0.62 < 0.58 + 0.36)
    const active = mgr.getSnapshots();
    expect(active.length).toBeGreaterThan(0);
    const target = active[0]!;
    const internal = mgr as unknown as {
      npcs: Map<
        string,
        {
          id: string;
          x: number;
          y: number;
          tileX: number;
          tileY: number;
          activity: string;
          vx: number;
          vy: number;
          path: unknown[];
          pauseTimer: number;
        }
      >;
    };
    const rawNpc = internal.npcs.get(target.id)!;
    rawNpc.x = carX + 0.1;
    rawNpc.y = carY + 0.62;
    rawNpc.tileX = Math.round(rawNpc.x);
    rawNpc.tileY = Math.round(rawNpc.y);
    rawNpc.activity = 'idle';
    rawNpc.vx = 0;
    rawNpc.vy = 0;
    rawNpc.path = [];
    rawNpc.pauseTimer = 5;

    // dt = 0 must strictly freeze positions (INV-SIM-01)
    const startX = rawNpc.x;
    const startY = rawNpc.y;
    mgr.step(world, 0, 10, weather, {
      playerX: 16,
      playerY: 16,
      playerInCar: false,
      carX,
      carY,
      carVx: 0,
      carVy: 0,
      carSpeed: 0,
      carHeading: 0,
    });
    expect(rawNpc.x).toBe(startX);
    expect(rawNpc.y).toBe(startY);

    // Stepping with carHeading pushes NPC outward along +Y (clear of parked right door)
    for (let i = 0; i < 6; i += 1) {
      mgr.step(world, 0.05, 10, weather, {
        playerX: 16,
        playerY: 16,
        playerInCar: false,
        carX,
        carY,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
        carHeading: 0,
      });
    }
    expect(rawNpc.y).toBeGreaterThan(startY + 0.05);

    // Fallback path without carHeading also pushes NPC away from center
    rawNpc.x = carX;
    rawNpc.y = carY + 0.55;
    rawNpc.activity = 'idle';
    const beforeFallbackY = rawNpc.y;
    for (let i = 0; i < 6; i += 1) {
      mgr.step(world, 0.05, 10, weather, {
        playerX: 16,
        playerY: 16,
        playerInCar: false,
        carX,
        carY,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
      });
    }
    expect(rawNpc.y).toBeGreaterThan(beforeFallbackY + 0.05);
  });
});
