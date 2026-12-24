import { describe, expect, it } from 'vitest';
import {
  TRAFFIC_LANE_OFFSET,
  TrafficManager,
  WorldMap,
  isDrivableRoadTile,
} from '../src/index';
import {
  buildValidatedTurnArc,
  computeEffectiveLaneOffset,
  evaluateQuadBezier,
  evaluateRoadSplineAtS,
  getRoadLaneNetwork,
} from '../src/traffic/trafficManager';

describe('PR 9F — Traffic Bezier turn arcs & curvature lane offset clamp (INV-BIZ-09 / INV-BIZ-12 / INV-BIZ-14)', () => {
  it('clamps lateral lane offset inward to 0.72 on high-curvature urban turns while keeping straight/highway lanes at 1.0', () => {
    expect(computeEffectiveLaneOffset('highway', 0.35)).toBe(TRAFFIC_LANE_OFFSET);
    expect(computeEffectiveLaneOffset('highway', -0.45)).toBe(TRAFFIC_LANE_OFFSET);
    expect(computeEffectiveLaneOffset('urban', 0)).toBe(TRAFFIC_LANE_OFFSET);
    expect(computeEffectiveLaneOffset('urban', 0.14)).toBe(TRAFFIC_LANE_OFFSET);
    expect(computeEffectiveLaneOffset('urban', -0.14)).toBe(TRAFFIC_LANE_OFFSET);

    const midCurv = computeEffectiveLaneOffset('urban', 0.22);
    expect(midCurv).toBeLessThan(TRAFFIC_LANE_OFFSET);
    expect(midCurv).toBeGreaterThan(0.72);

    expect(computeEffectiveLaneOffset('urban', 0.3)).toBeCloseTo(0.72, 4);
    expect(computeEffectiveLaneOffset('urban', -0.45)).toBeCloseTo(0.72, 4);

    // Opposing center-to-center spacing at minimum offset: 2 * 0.72 = 1.44 tiles = 2.88m > 2.18m truck width
    expect(2 * computeEffectiveLaneOffset('urban', 0.4) * 2.0).toBeGreaterThan(2.18);
  });

  it('routes quadratic Bezier junction arcs over drivable asphalt tiles without cutting sidewalk or grass corners', () => {
    const world = new WorldMap('traffic-turn-arc-seed');
    const network = getRoadLaneNetwork();
    expect(network.length).toBeGreaterThan(0);

    let testedLinks = 0;
    let nonRoadCenterSamples = 0;
    let sidewalkGrassCornerClips = 0;

    for (const spline of network) {
      for (const link of spline.junctions) {
        const target = network[link.toSplineIndex];
        if (!target) continue;
        const fromSample = evaluateRoadSplineAtS(spline, link.fromS);
        const toSample = evaluateRoadSplineAtS(target, link.toS);

        for (const fromDir of [1, -1] as const) {
          const inFx = fromSample.tx * fromDir;
          const inFy = fromSample.ty * fromDir;
          const toFx = toSample.tx * link.toDir;
          const toFy = toSample.ty * link.toDir;
          // Reject U-turns (same filter as TrafficManager)
          if (inFx * toFx + inFy * toFy < -0.25) continue;

          const inRx = -inFy;
          const inRy = inFx;
          const p0x = fromSample.x + inRx * TRAFFIC_LANE_OFFSET;
          const p0y = fromSample.y + inRy * TRAFFIC_LANE_OFFSET;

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
          testedLinks += 1;
          expect(arc.length).toBeGreaterThanOrEqual(0.5);
          expect(Number.isFinite(arc.p1x)).toBe(true);
          expect(Number.isFinite(arc.p1y)).toBe(true);

          for (let k = 0; k <= 10; k += 1) {
            const t = k / 10;
            const bx = evaluateQuadBezier(arc.p0x, arc.p1x, arc.p2x, t);
            const by = evaluateQuadBezier(arc.p0y, arc.p1y, arc.p2y, t);
            const tile = world.getTile(Math.round(bx), Math.round(by));
            if (!isDrivableRoadTile(tile)) {
              nonRoadCenterSamples += 1;
            }
            if (tile === 'sidewalk' || tile === 'grass') {
              sidewalkGrassCornerClips += 1;
            }
          }
        }
      }
    }

    expect(testedLinks).toBeGreaterThanOrEqual(8);
    expect(sidewalkGrassCornerClips).toBe(0);
    expect(nonRoadCenterSamples).toBe(0);
  });

  it('keeps active traffic vehicles off sidewalk and grass tiles when simulating deterministic intersection runs', () => {
    const world = new WorldMap('traffic-live-turn-seed');
    const mgrA = new TrafficManager('traffic-live-turn-seed');
    const mgrB = new TrafficManager('traffic-live-turn-seed');

    const ctx = {
      elapsedMinutes: 600,
      hour: 10,
      weather: { kind: 'clear' as const, intensity: 0, nextChangeMinute: 900 },
      playerX: 48,
      playerY: 28,
      playerInCar: false,
      carX: 6,
      carY: 12,
      carHeading: 0,
      carSpeed: 0,
      pedestrians: [],
      residents: [],
    };

    mgrA.seedInitialTraffic(world, [], 48, 28, 6, 12, 10, ctx.weather);
    mgrB.seedInitialTraffic(world, [], 48, 28, 6, 12, 10, ctx.weather);

    let totalObserved = 0;
    for (let step = 0; step < 300; step += 1) {
      mgrA.step(world, 0.05, ctx);
      mgrB.step(world, 0.05, ctx);
      const snapsA = mgrA.getSnapshots();
      const snapsB = mgrB.getSnapshots();
      expect(snapsA.map((s) => [s.x, s.y, s.heading])).toEqual(
        snapsB.map((s) => [s.x, s.y, s.heading]),
      );
      totalObserved += snapsA.length;
      for (const v of snapsA) {
        const tile = world.getTile(Math.round(v.x), Math.round(v.y));
        expect(tile).not.toBe('sidewalk');
        expect(tile).not.toBe('grass');
      }
    }
    expect(totalObserved).toBeGreaterThan(100);
  });
});
