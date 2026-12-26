import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  TRAFFIC_DEADLOCK_OFFSCREEN_DIST,
  TRAFFIC_DEADLOCK_SECONDS,
  TRAFFIC_DESPAWN_DIST,
  TrafficManager,
  VEHICLE_MAX_STEER_RAD,
  WorldMap,
  buildCityPopulationCensus,
  computeMaxManualSteerRad,
  createDefaultCarState,
  evaluateRoadSplineAtS,
  getCanonicalCrosswalks,
  getRoadLaneNetwork,
  getTrafficCadenceForHour,
  getTrafficLightPhase,
  getVehicleDimensions,
  hashSeed,
  isVehicleObbOnDrivableRoad,
  shapeProgressiveSteer,
  stepProgressiveSteerRamp,
  stepVehiclePhysics,
  wrapVehicleAngle,
} from '../src/index.js';

const CLEAR_WEATHER = { kind: 'clear' as const, intensity: 0, nextChangeMinute: 99999 };

describe('Epoch 2 M2B (F10) — 2D Ackermann/Pure-Pursuit Traffic, Intersection Controller & Cadence', () => {
  it('enforces exact zero displacement and zero lateral velocity when stopped (v === 0)', () => {
    const world = new WorldMap('ackermann-stopped-seed');
    const fixed = world.getFixedWorldData();
    const census = buildCityPopulationCensus(hashSeed('ackermann-stopped-seed'), fixed.buildings);
    const tm = new TrafficManager('ackermann-stopped-tm');

    // Place a stationary pedestrian ahead on straight spline 0 to force a clean stop
    const spawnS = 24;
    const id = tm.spawnVehicleOnSpline(0, 1, spawnS, census.residents, 12, CLEAR_WEATHER, 0, 3.0)!;
    expect(id).toBeTruthy();

    const startSnap = tm.getSnapshots().find((v) => v.id === id)!;
    const blockX = startSnap.x + Math.cos(startSnap.heading) * 5.0;
    const blockY = startSnap.y + Math.sin(startSnap.heading) * 5.0;

    let stoppedFrames = 0;
    let prev = startSnap;
    for (let i = 0; i < 100; i += 1) {
      tm.step(world, 0.05, {
        elapsedMinutes: 600,
        hour: 12,
        weather: CLEAR_WEATHER,
        playerX: startSnap.x + 25,
        playerY: startSnap.y + 25,
        playerInCar: false,
        carX: startSnap.x + 25,
        carY: startSnap.y + 25,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [{ x: blockX, y: blockY }],
        residents: census.residents,
      });
      const cur = tm.getSnapshots().find((v) => v.id === id)!;
      expect(cur).toBeDefined();
      if (prev.speed === 0 && cur.speed === 0) {
        stoppedFrames += 1;
        expect(cur.vx).toBe(0);
        expect(cur.vy).toBe(0);
        expect(cur.lateralSpeed).toBe(0);
        expect(cur.x).toBe(prev.x);
        expect(cur.y).toBe(prev.y);
        expect(cur.heading).toBe(prev.heading);
      }
      prev = cur;
    }

    expect(stoppedFrames).toBeGreaterThan(25);
  });

  it('enforces TRAFFIC_DEADLOCK_SECONDS >= 12.0 off-screen-only (dist > 26) and NEVER silently vaporizes a blocked vehicle in view at 7.6-15s', () => {
    expect(TRAFFIC_DEADLOCK_SECONDS).toBeGreaterThanOrEqual(12.0);
    expect(TRAFFIC_DEADLOCK_OFFSCREEN_DIST).toBeGreaterThanOrEqual(26);

    const world = new WorldMap('anti-vaporizer-seed');
    const fixed = world.getFixedWorldData();
    const census = buildCityPopulationCensus(hashSeed('anti-vaporizer-seed'), fixed.buildings);
    const tm = new TrafficManager('anti-vaporizer-tm');

    const id = tm.spawnVehicleOnSpline(0, 1, 24, census.residents, 12, CLEAR_WEATHER, 0, 3.0)!;
    expect(id).toBeTruthy();

    const startSnap = tm.getSnapshots().find((v) => v.id === id)!;
    const blockX = startSnap.x + Math.cos(startSnap.heading) * 5.0;
    const blockY = startSnap.y + Math.sin(startSnap.heading) * 5.0;
    // Player stands ~14.4 tiles away (strictly inside the 26-tile visible frustum guard)
    const nearPlayerX = startSnap.x + 12;
    const nearPlayerY = startSnap.y + 8;

    // Step 15.0 simulated seconds (300 x 0.05s): spans well past both old 7.6s/7.9s vaporizer AND 12.0s threshold!
    let sawPast8s = false;
    for (let k = 0; k < 300; k += 1) {
      tm.step(world, 0.05, {
        elapsedMinutes: 600 + k * 0.02,
        hour: 12,
        weather: CLEAR_WEATHER,
        playerX: nearPlayerX,
        playerY: nearPlayerY,
        playerInCar: false,
        carX: nearPlayerX + 10,
        carY: nearPlayerY + 10,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [{ x: blockX, y: blockY }],
        residents: census.residents,
      });
      const cur = tm.getSnapshots().find((v) => v.id === id);
      // MUST NEVER vanish while within 26 tiles of player (no 7.6s/7.9s vaporizer!)
      expect(cur).toBeDefined();
      if (cur && cur.stuckSeconds > 8.5) {
        sawPast8s = true;
      }
    }

    const stillVisible = tm.getSnapshots().find((v) => v.id === id)!;
    expect(stillVisible).toBeDefined();
    expect(sawPast8s).toBe(true);
    expect(stillVisible.stuckSeconds).toBeGreaterThan(TRAFFIC_DEADLOCK_SECONDS);
    expect(stillVisible.speed).toBe(0);

    // Once player moves strictly off-screen (35 tiles > 26, still < 60 despawn ring), off-screen cleanup recycles cleanly
    tm.step(world, 0.05, {
      elapsedMinutes: 606.1,
      hour: 12,
      weather: CLEAR_WEATHER,
      playerX: stillVisible.x + 35,
      playerY: stillVisible.y,
      playerInCar: false,
      carX: stillVisible.x + 40,
      carY: stillVisible.y,
      carHeading: 0,
      carSpeed: 0,
      pedestrians: [{ x: blockX, y: blockY }],
      residents: census.residents,
    });
    expect(tm.getSnapshots().find((v) => v.id === id)).toBeUndefined();
  });

  it('maintains zero crabbing (lateralRatio <= 0.15), zero sidewalk OBB climbs, stuckSeconds <= 8.0, zero stuck-despawns, and bitwise determinism across 60s at 1x, 2x, and 20x across all 3 cities', () => {
    const world = new WorldMap('ackermann-60s-3city');
    const fixed = world.getFixedWorldData();
    const census = buildCityPopulationCensus(hashSeed('ackermann-60s-3city'), fixed.buildings);

    const cityCenters: ReadonlyArray<{ name: string; x: number; y: number }> = [
      { name: 'Vila Aurora', x: 6, y: 9 },
      { name: 'Porto Sol', x: 240, y: 28 },
      { name: 'Serra Verde', x: 146, y: 222 },
    ];

    // 1x (dt=0.05 -> 1200 steps = 60s), 2x (dt=0.10 -> 600 steps = 60s), 20x (dt=0.25 -> 240 steps = 60s)
    const regimes: ReadonlyArray<{ label: string; dt: number; steps: number }> = [
      { label: '1x', dt: 0.05, steps: 1200 },
      { label: '2x', dt: 0.1, steps: 600 },
      { label: '20x', dt: 0.25, steps: 240 },
    ];

    for (const regime of regimes) {
      let maxLateralRatio = 0;
      let stoppedSideways = 0;
      let sidewalkCorners = 0;
      let maxStuck = 0;
      let stuckDespawns = 0;
      let totalMovingObs = 0;

      for (const city of cityCenters) {
        const tmA = new TrafficManager(`det-${regime.label}-${city.name}`);
        const tmB = new TrafficManager(`det-${regime.label}-${city.name}`);
        tmA.seedInitialTraffic(world, census.residents, city.x, city.y, 280, 280, 12, CLEAR_WEATHER);
        tmB.seedInitialTraffic(world, census.residents, city.x, city.y, 280, 280, 12, CLEAR_WEATHER);

        let prevA = new Map(tmA.getSnapshots().map((v) => [v.id, v]));

        for (let k = 0; k < regime.steps; k += 1) {
          const ctx = {
            elapsedMinutes: 600 + k * regime.dt * 0.4,
            hour: 12,
            weather: CLEAR_WEATHER,
            playerX: city.x,
            playerY: city.y,
            playerInCar: false,
            carX: 280,
            carY: 280,
            carHeading: 0,
            carSpeed: 0,
            pedestrians: [],
            residents: census.residents,
          };
          tmA.step(world, regime.dt, ctx);
          tmB.step(world, regime.dt, ctx);

          const snapsA = tmA.getSnapshots();
          if (k === 0 || k === Math.floor(regime.steps / 2) || k === regime.steps - 1) {
            const snapsB = tmB.getSnapshots();
            expect(snapsA.map((s) => [s.id, s.x, s.y, s.heading, s.speed, s.turnSignal])).toEqual(
              snapsB.map((s) => [s.id, s.x, s.y, s.heading, s.speed, s.turnSignal]),
            );
          }

          const nextA = new Map<string, (typeof snapsA)[number]>();
          for (const v of snapsA) {
            if (v.stuckSeconds > maxStuck) maxStuck = v.stuckSeconds;

            // Check vehicle center + 4 kind-accurate hull corners never climb onto sidewalk
            const dims = getVehicleDimensions(v.kind);
            const halfL = Math.max(dims.axleOffset + dims.radius * 0.65, 0.85);
            const halfW = Math.max(dims.radius, 0.42);
            const cosH = Math.cos(v.heading);
            const sinH = Math.sin(v.heading);
            const pts: ReadonlyArray<[number, number]> = [
              [v.x, v.y],
              [v.x + cosH * halfL - sinH * halfW, v.y + sinH * halfL + cosH * halfW],
              [v.x + cosH * halfL + sinH * halfW, v.y + sinH * halfL - cosH * halfW],
              [v.x - cosH * halfL - sinH * halfW, v.y - sinH * halfL + cosH * halfW],
              [v.x - cosH * halfL + sinH * halfW, v.y - sinH * halfL - cosH * halfW],
            ];
            for (const [px, py] of pts) {
              if (world.getTile(Math.round(px), Math.round(py)) === 'sidewalk') {
                sidewalkCorners += 1;
                break;
              }
            }

            const p = prevA.get(v.id);
            if (p) {
              const dx = v.x - p.x;
              const dy = v.y - p.y;
              const dist = Math.hypot(dx, dy);
              const dH = wrapVehicleAngle(v.heading - p.heading);
              const midH = wrapVehicleAngle(p.heading + 0.5 * dH);
              const deltaLatMid = Math.abs(-Math.sin(midH) * dx + Math.cos(midH) * dy);

              if (v.speed < 0.05 && p.speed < 0.05) {
                if (deltaLatMid > 0.01 || Math.abs(v.lateralSpeed) > 0.01) {
                  stoppedSideways += 1;
                }
              } else if (dist > 0.005) {
                totalMovingObs += 1;
                const ratio = Math.max(
                  deltaLatMid / dist,
                  Math.abs(v.lateralSpeed) / Math.max(v.speed, 0.1),
                );
                if (ratio > maxLateralRatio) maxLateralRatio = ratio;
              }
            }
            nextA.set(v.id, v);
          }

          for (const [prevId, prevVeh] of prevA) {
            if (!nextA.has(prevId)) {
              const distFromPlayer = Math.hypot(prevVeh.x - city.x, prevVeh.y - city.y);
              // Any vehicle removed while stuck (> 7.0s) inside the 60-tile proximity despawn ring is a stuck-despawn!
              if (prevVeh.stuckSeconds > 7.0 && distFromPlayer <= TRAFFIC_DESPAWN_DIST - 1.0) {
                stuckDespawns += 1;
              }
            }
          }

          prevA = nextA;
        }
      }

      expect(totalMovingObs).toBeGreaterThan(500);
      expect(stoppedSideways).toBe(0);
      expect(maxLateralRatio).toBeLessThanOrEqual(0.15);
      expect(sidewalkCorners).toBe(0);
      expect(stuckDespawns).toBe(0);
      expect(maxStuck).toBeLessThanOrEqual(8.0);
    }
  }, 25_000);

  it('activates amber turn signals during turns & overtakes, clears afterward, and freezes on dt === 0', () => {
    const world = new WorldMap('ackermann-signals');
    const fixed = world.getFixedWorldData();
    const census = buildCityPopulationCensus(hashSeed('ackermann-signals'), fixed.buildings);
    const tm = new TrafficManager('ackermann-signals-tm');
    tm.seedInitialTraffic(world, census.residents, 240, 36, 280, 280, 12, CLEAR_WEATHER);

    let sawLeft = false;
    let sawRight = false;
    let sawCleared = false;
    const prevSignalById = new Map<string, 'none' | 'left' | 'right'>();

    for (let k = 0; k < 500; k += 1) {
      tm.step(world, 0.1, {
        elapsedMinutes: 600 + k * 0.001,
        hour: 12,
        weather: CLEAR_WEATHER,
        playerX: 240,
        playerY: 36,
        playerInCar: false,
        carX: 280,
        carY: 280,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [],
        residents: census.residents,
      });
      for (const v of tm.getSnapshots()) {
        if (v.turnSignal === 'left') sawLeft = true;
        if (v.turnSignal === 'right') sawRight = true;
        const prev = prevSignalById.get(v.id);
        if (prev && prev !== 'none' && v.turnSignal === 'none') {
          sawCleared = true;
        }
        prevSignalById.set(v.id, v.turnSignal);
      }
    }

    expect(sawLeft || sawRight).toBe(true);
    expect(sawCleared).toBe(true);

    // Pause freeze (dt === 0) preserves snapshots bit-for-bit
    const beforePause = tm.getSnapshots();
    tm.step(world, 0, {
      elapsedMinutes: 601,
      hour: 12,
      weather: CLEAR_WEATHER,
      playerX: 240,
      playerY: 36,
      playerInCar: false,
      carX: 280,
      carY: 280,
      carHeading: 0,
      carSpeed: 0,
      pedestrians: [],
      residents: census.residents,
    });
    expect(tm.getSnapshots()).toEqual(beforePause);
  });

  it('prevents perpendicular intersection overlap/deadlock and yields behind canonical crosswalk stop-lines for pedestrians', () => {
    const world = new WorldMap('ackermann-inter-cw');
    const crosswalks = getCanonicalCrosswalks();
    const network = getRoadLaneNetwork();

    // 1. Crosswalk pedestrian yield: spawn a car approaching a canonical crosswalk with a pedestrian inside the crosswalk OBB
    const zone = crosswalks.find((z) => z.kind === 'intersection' && z.signalAxis !== null)!;
    expect(zone).toBeDefined();
    const spline = network.find((sp) => sp.id === zone.splineId)!;
    expect(spline).toBeDefined();

    let closestSample = spline.samples[0]!;
    let bestD = Infinity;
    for (const s of spline.samples) {
      const d = Math.hypot(s.x - zone.centerX, s.y - zone.centerY);
      if (d < bestD) {
        bestD = d;
        closestSample = s;
      }
    }
    const dir: 1 | -1 = closestSample.s > 12 ? 1 : -1;
    const spawnS = closestSample.s - dir * 8.0;
    const greenMinute = getTrafficLightPhase(0.5, zone.signalAxis!) === 'green' ? 0.5 : 2.5;

    const tmCw = new TrafficManager('ackermann-cw-yield');
    const cid = tmCw.spawnVehicleOnSpline(spline.index, dir, spawnS, [], 12, CLEAR_WEATHER, 0, 4.0)!;
    const ped = { x: zone.centerX, y: zone.centerY };

    // Step with pedestrian occupying the crosswalk on a GREEN light — car MUST stop behind stop-line
    for (let k = 0; k < 80; k += 1) {
      tmCw.step(world, 0.05, {
        elapsedMinutes: greenMinute,
        hour: 12,
        weather: CLEAR_WEATHER,
        playerX: zone.centerX + 35,
        playerY: zone.centerY + 35,
        playerInCar: false,
        carX: zone.centerX + 35,
        carY: zone.centerY + 35,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [ped],
        residents: [],
      });
    }
    const waitingCar = tmCw.getSnapshots().find((v) => v.id === cid)!;
    expect(waitingCar).toBeDefined();
    expect(waitingCar.speed).toBeLessThan(0.15);
    expect(Math.hypot(waitingCar.x - ped.x, waitingCar.y - ped.y)).toBeGreaterThan(1.4);

    // Pedestrian clears crosswalk — car resumes promptly!
    for (let k = 0; k < 60; k += 1) {
      tmCw.step(world, 0.05, {
        elapsedMinutes: greenMinute,
        hour: 12,
        weather: CLEAR_WEATHER,
        playerX: zone.centerX + 35,
        playerY: zone.centerY + 35,
        playerInCar: false,
        carX: zone.centerX + 35,
        carY: zone.centerY + 35,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [],
        residents: [],
      });
    }
    const resumed = tmCw.getSnapshots().find((v) => v.id === cid);
    expect(!resumed || resumed.speed > 1.5).toBe(true);

    // 2. Perpendicular intersection reservation: two cars approaching the same junction from crossing splines never overlap or deadlock
    let spAIdx = -1;
    let spBIdx = -1;
    let linkFromS = 0;
    let linkToS = 0;
    for (let i = 0; i < network.length && spAIdx < 0; i += 1) {
      const spA = network[i]!;
      for (const link of spA.junctions) {
        if (link.fromS > 10 && link.fromS < spA.totalLength - 10) {
          const spB = network[link.toSplineIndex]!;
          if (link.toS > 10 && link.toS < spB.totalLength - 10) {
            const sA = evaluateRoadSplineAtS(spA, link.fromS);
            const sB = evaluateRoadSplineAtS(spB, link.toS);
            if (Math.abs(sA.tx * sB.tx + sA.ty * sB.ty) < 0.35) {
              spAIdx = i;
              spBIdx = link.toSplineIndex;
              linkFromS = link.fromS;
              linkToS = link.toS;
              break;
            }
          }
        }
      }
    }
    expect(spAIdx).toBeGreaterThanOrEqual(0);
    const tmInter = new TrafficManager('ackermann-inter-row');
    const idA = tmInter.spawnVehicleOnSpline(spAIdx, 1, linkFromS - 7.5, [], 12, CLEAR_WEATHER, 0, 4.0)!;
    const idB = tmInter.spawnVehicleOnSpline(spBIdx, 1, linkToS - 7.5, [], 12, CLEAR_WEATHER, 16, 4.0)!;

    let minPairDist = Infinity;
    let maxStuckPair = 0;
    for (let k = 0; k < 140; k += 1) {
      tmInter.step(world, 0.05, {
        elapsedMinutes: 600 + k * 0.02,
        hour: 12,
        weather: CLEAR_WEATHER,
        playerX: 280,
        playerY: 280,
        playerInCar: false,
        carX: 280,
        carY: 280,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [],
        residents: [],
      });
      const snaps = tmInter.getSnapshots();
      const a = snaps.find((v) => v.id === idA);
      const b = snaps.find((v) => v.id === idB);
      if (a && b) {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < minPairDist) minPairDist = d;
        maxStuckPair = Math.max(maxStuckPair, a.stuckSeconds, b.stuckSeconds);
      }
    }
    expect(minPairDist).toBeGreaterThan(0.95);
    expect(maxStuckPair).toBeLessThanOrEqual(8.0);
  });

  it('executes curved Ackermann overtake with turn signals when opposing lane is clear and holds cleanly when oncoming traffic blocks', () => {
    const world = new WorldMap('ackermann-overtake');
    const network = getRoadLaneNetwork();

    // Pick a clean straight segment away from intersections
    let splineIdx = 0;
    let obsS = 20;
    let obsX = 0;
    let obsY = 0;
    let obsHeading = 0;
    let found = false;
    for (let idx = 0; idx < network.length && !found; idx += 1) {
      const sp = network[idx]!;
      if (sp.totalLength < 40) continue;
      for (const sm of sp.samples) {
        if (sm.s < 16 || sm.s > sp.totalLength - 18) continue;
        if (Math.abs(sm.curvature) > 0.015) continue;
        const rx = -sm.ty;
        const ry = sm.tx;
        const px = sm.x + rx * 1.05;
        const py = sm.y + ry * 1.05;
        if (
          isVehicleObbOnDrivableRoad(world, px, py, Math.atan2(sm.ty, sm.tx), 'sedan') &&
          isVehicleObbOnDrivableRoad(world, sm.x - rx * 0.9, sm.y - ry * 0.9, Math.atan2(sm.ty, sm.tx), 'sedan')
        ) {
          splineIdx = idx;
          obsS = sm.s;
          obsX = px;
          obsY = py;
          obsHeading = Math.atan2(sm.ty, sm.tx);
          found = true;
          break;
        }
      }
    }
    expect(found).toBe(true);

    // Case A: Clear opposing lane -> curves smoothly around parked car (|dHeading| > 0.12, lateralRatio < 0.15, turnSignal used)
    const tmClear = new TrafficManager('ackermann-overtake-clear');
    const idClear = tmClear.spawnVehicleOnSpline(splineIdx, 1, obsS - 10, [], 12, CLEAR_WEATHER, 0, 4.5, 'sedan')!;
    let maxHeadingDelta = 0;
    let maxLatRatio = 0;
    let sawSignal = false;
    let sidewalkClips = 0;
    let prev = tmClear.getSnapshots().find((v) => v.id === idClear)!;
    const baseHeading = prev.heading;

    for (let k = 0; k < 140; k += 1) {
      tmClear.step(world, 0.05, {
        elapsedMinutes: 600,
        hour: 12,
        weather: CLEAR_WEATHER,
        playerX: obsX + 30,
        playerY: obsY + 30,
        playerInCar: false,
        carX: obsX,
        carY: obsY,
        carHeading: obsHeading,
        carSpeed: 0,
        pedestrians: [],
        residents: [],
      });
      const cur = tmClear.getSnapshots().find((v) => v.id === idClear);
      if (!cur) break;
      const hd = Math.abs(wrapVehicleAngle(cur.heading - baseHeading));
      if (hd > maxHeadingDelta) maxHeadingDelta = hd;
      if (cur.turnSignal === 'left' || cur.turnSignal === 'right') sawSignal = true;
      if (!isVehicleObbOnDrivableRoad(world, cur.x, cur.y, cur.heading, cur.kind)) {
        sidewalkClips += 1;
      }
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      const dist = Math.hypot(dx, dy);
      if (cur.speed > 0.05 && dist > 0.005) {
        const midH = wrapVehicleAngle(prev.heading + 0.5 * wrapVehicleAngle(cur.heading - prev.heading));
        const ratio = Math.abs(-Math.sin(midH) * dx + Math.cos(midH) * dy) / dist;
        if (ratio > maxLatRatio) maxLatRatio = ratio;
      }
      prev = cur;
    }
    expect(maxHeadingDelta).toBeGreaterThan(0.12);
    expect(maxLatRatio).toBeLessThan(0.15);
    expect(sawSignal).toBe(true);
    expect(sidewalkClips).toBe(0);

    // Case B: Oncoming vehicle occupying opposing lane -> holds cleanly in lane without crabbing
    const tmBlocked = new TrafficManager('ackermann-overtake-blocked');
    const idFollower = tmBlocked.spawnVehicleOnSpline(splineIdx, 1, obsS - 9, [], 12, CLEAR_WEATHER, 0, 4.0, 'sedan')!;
    tmBlocked.spawnVehicleOnSpline(splineIdx, -1, obsS + 8, [], 12, CLEAR_WEATHER, 16, 4.0, 'sedan');
    let blockedStoppedSideways = 0;
    let prevB = tmBlocked.getSnapshots().find((v) => v.id === idFollower)!;
    for (let k = 0; k < 45; k += 1) {
      tmBlocked.step(world, 0.05, {
        elapsedMinutes: 600,
        hour: 12,
        weather: CLEAR_WEATHER,
        playerX: obsX + 30,
        playerY: obsY + 30,
        playerInCar: false,
        carX: obsX,
        carY: obsY,
        carHeading: obsHeading,
        carSpeed: 0,
        pedestrians: [],
        residents: [],
      });
      const cur = tmBlocked.getSnapshots().find((v) => v.id === idFollower);
      if (!cur) break;
      if (cur.speed < 0.05) {
        const dx = cur.x - prevB.x;
        const dy = cur.y - prevB.y;
        const lat = Math.abs(-Math.sin(cur.heading) * dx + Math.cos(cur.heading) * dy);
        if (lat > 0.01) blockedStoppedSideways += 1;
      }
      prevB = cur;
    }
    expect(blockedStoppedSideways).toBe(0);
  });

  it('smoothly pulls out via Ackermann pure-pursuit after coming to a dead stop behind a curb-parked car once oncoming traffic clears', () => {
    const world = new WorldMap('ackermann-deadstop-parked-overtake');
    const fixed = world.getFixedWorldData();
    const network = getRoadLaneNetwork();
    // Locate curb-parked sedan (44, 31) on vila_aurora_loop
    const pv = fixed.parkedVehicles.find((p) => p.tx === 44 && p.ty === 31)!;
    expect(pv).toBeDefined();
    const loopSpline = network.find((sp) => sp.id === 'vila_aurora_loop')!;
    expect(loopSpline).toBeDefined();

    let pvS = 0;
    let bestD = Infinity;
    for (const sm of loopSpline.samples) {
      const d = Math.hypot(sm.x - pv.tx, sm.y - pv.ty);
      if (d < bestD) {
        bestD = d;
        pvS = sm.s;
      }
    }

    for (const kind of ['sedan', 'delivery_truck'] as const) {
      const tm = new TrafficManager(`deadstop-pullout-${kind}`);
      // Spawn test vehicle approaching (44, 31) in dir=-1 and an oncoming car in dir=+1 to force a dead stop
      const idTest = tm.spawnVehicleOnSpline(loopSpline.index, -1, pvS + 7.5, [], 12, CLEAR_WEATHER, 0, 3.5, kind)!;
      tm.spawnVehicleOnSpline(loopSpline.index, 1, pvS - 9.0, [], 12, CLEAR_WEATHER, 16, 3.0, 'sedan');

      let sawCompleteStop = false;
      let passedParked = false;
      let stoppedSideways = 0;
      let maxLatRatio = 0;
      let sidewalkClips = 0;
      let maxStuck = 0;
      let prev = tm.getSnapshots().find((v) => v.id === idTest)!;

      for (let k = 0; k < 260; k += 1) {
        tm.step(world, 0.05, {
          elapsedMinutes: 600 + k * 0.01,
          hour: 12,
          weather: CLEAR_WEATHER,
          playerX: pv.tx + 20,
          playerY: pv.ty + 20,
          playerInCar: false,
          carX: 280,
          carY: 280,
          carHeading: 0,
          carSpeed: 0,
          pedestrians: [],
          residents: [],
        });
        const cur = tm.getSnapshots().find((v) => v.id === idTest);
        if (!cur) break;
        if (cur.speed === 0) sawCompleteStop = true;
        if (cur.stuckSeconds > maxStuck) maxStuck = cur.stuckSeconds;
        if (cur.x < pv.tx - 3.5) passedParked = true;
        if (!isVehicleObbOnDrivableRoad(world, cur.x, cur.y, cur.heading, cur.kind)) {
          sidewalkClips += 1;
        }
        const dx = cur.x - prev.x;
        const dy = cur.y - prev.y;
        const dist = Math.hypot(dx, dy);
        const midH = wrapVehicleAngle(prev.heading + 0.5 * wrapVehicleAngle(cur.heading - prev.heading));
        const deltaLatMid = Math.abs(-Math.sin(midH) * dx + Math.cos(midH) * dy);
        if (cur.speed < 0.05 && prev.speed < 0.05) {
          if (deltaLatMid > 0.01 || Math.abs(cur.lateralSpeed) > 0.01) stoppedSideways += 1;
        } else if (dist > 0.005) {
          const ratio = Math.max(deltaLatMid / dist, Math.abs(cur.lateralSpeed) / Math.max(cur.speed, 0.1));
          if (ratio > maxLatRatio) maxLatRatio = ratio;
        }
        prev = cur;
      }

      expect(sawCompleteStop).toBe(true);
      expect(passedParked).toBe(true);
      expect(stoppedSideways).toBe(0);
      expect(maxLatRatio).toBeLessThanOrEqual(0.15);
      expect(sidewalkClips).toBe(0);
      expect(maxStuck).toBeLessThanOrEqual(8.0);
    }
  });

  it('enforces kind-matched spawn OBB and immediate time-of-day cadence via devSetTimeOfDay (08:30 rush > 22:30 night)', () => {
    const rush = getTrafficCadenceForHour(8.5);
    const night = getTrafficCadenceForHour(22.5);
    expect(rush.targetActiveCount).toBeGreaterThan(night.targetActiveCount);
    expect(rush.spawnIntervalSec).toBeLessThan(night.spawnIntervalSec);

    const engine = new GameEngine({ seed: 'cadence-sync-seed' });
    const world = new WorldMap('cadence-sync-seed');

    expect(engine.devSetTimeOfDay(8, 30)).toBe(true);
    engine.step(0.1);
    const rushSnap = engine.getSnapshot();
    const rushCount = rushSnap.trafficVehicles.length;

    // Every spawned traffic vehicle (including delivery_truck/van) passes full kind-matched OBB road check
    for (const v of rushSnap.trafficVehicles) {
      expect(isVehicleObbOnDrivableRoad(world, v.x, v.y, v.heading, v.kind)).toBe(true);
    }

    expect(engine.devSetTimeOfDay(22, 30)).toBe(true);
    engine.step(0.1);
    const nightSnap = engine.getSnapshot();
    const nightCount = nightSnap.trafficVehicles.length;

    expect(rushCount).toBeGreaterThanOrEqual(nightCount);
    expect(nightCount).toBeLessThanOrEqual(night.targetActiveCount);
    // Night headlights automatically active
    for (const v of nightSnap.trafficVehicles) {
      expect(v.headlightsOn).toBe(true);
    }
  });
});

describe('Epoch 2 M2B (F11) — GTA-Grade Progressive Speed-Sensitive Player Driving', () => {
  it('attenuates max manual steering quadratically with speed while preserving nimble urban cornering', () => {
    const low0 = computeMaxManualSteerRad(0);
    const urban3 = computeMaxManualSteerRad(3.0);
    const cruise8 = computeMaxManualSteerRad(8.33);
    const highway11 = computeMaxManualSteerRad(11.4);

    expect(low0).toBeCloseTo(VEHICLE_MAX_STEER_RAD, 5);
    expect(urban3).toBeGreaterThan(0.42);
    expect(cruise8).toBeLessThan(urban3);
    expect(highway11).toBeLessThan(cruise8);
    expect(highway11).toBeGreaterThan(0.12);
    expect(highway11).toBeLessThan(0.17);
  });

  it('gives smooth micro-corrections on 80ms tap, caps high-speed yaw rate (~70-95 deg/s), supports snappy counter-steer, and keeps dt parity', () => {
    const world = new WorldMap('f11-driving-seed');

    // 1. 80ms WASD/touch tap at 8.33 tiles/s (~60 km/h): gentle micro-correction |dHeading| < 0.06 rad
    const carTap = createDefaultCarState(30, 14, 0, true, 'road');
    carTap.controlMode = 'manual';
    carTap.speed = 8.33;
    carTap.vx = 8.33;
    const tapHeading0 = carTap.heading;
    for (let i = 0; i < 4; i += 1) {
      stepVehiclePhysics(carTap, 0.02, {
        world,
        weather: CLEAR_WEATHER,
        hasFuel: true,
        input: { throttle: 0.5, brake: 0, steer: 1, handbrake: false },
      });
    }
    const tapHeadingDelta = Math.abs(wrapVehicleAngle(carTap.heading - tapHeading0));
    expect(tapHeadingDelta).toBeGreaterThan(0.001);
    expect(tapHeadingDelta).toBeLessThan(0.06);

    // 2. Sustained full-steer hold at 11.4 tiles/s on asphalt: caps yaw rate around ~70-95 deg/s (far below old 211 deg/s)
    const carFast = createDefaultCarState(30, 14, 0, true, 'road');
    carFast.controlMode = 'manual';
    carFast.speed = 11.4;
    carFast.vx = 11.4;
    let peakYawDegPerSec = 0;
    for (let i = 0; i < 60; i += 1) {
      carFast.x = 30;
      carFast.y = 14;
      carFast.speed = 11.4;
      stepVehiclePhysics(carFast, 1 / 60, {
        world,
        weather: CLEAR_WEATHER,
        hasFuel: true,
        input: { throttle: 1, brake: 0, steer: 1, handbrake: false },
      });
      const degPerSec = Math.abs(carFast.angularVelocity) * (180 / Math.PI);
      if (degPerSec > peakYawDegPerSec) peakYawDegPerSec = degPerSec;
    }
    expect(peakYawDegPerSec).toBeGreaterThan(60);
    expect(peakYawDegPerSec).toBeLessThan(105);

    // 3. Counter-steer unwinds faster than initial build-up; releasing returns smoothly via caster self-centering
    const rampInitial = stepProgressiveSteerRamp(0, 1, 8.0, 0.1, 1);
    const rampCounter = stepProgressiveSteerRamp(0.8, -1, 8.0, 0.1, 1);
    expect(Math.abs(rampCounter - 0.8)).toBeGreaterThan(Math.abs(rampInitial - 0) * 2.0);
    const rampCentered = stepProgressiveSteerRamp(0.4, 0, 8.0, 0.1, 1);
    expect(Math.abs(rampCentered)).toBeLessThan(0.1);
    expect(Math.abs(shapeProgressiveSteer(0.2))).toBeLessThan(0.15);
    expect(shapeProgressiveSteer(1)).toBeCloseTo(1, 5);

    // 4. Deterministic parity between dt = 0.25s (1 call) and dt = 1/60s (15 calls)
    const carBigDt = createDefaultCarState(60, 14, 0, true, 'road');
    carBigDt.controlMode = 'manual';
    carBigDt.speed = 6.0;
    carBigDt.vx = 6.0;
    stepVehiclePhysics(carBigDt, 0.25, {
      world,
      weather: CLEAR_WEATHER,
      hasFuel: true,
      input: { throttle: 0.8, brake: 0, steer: 1, handbrake: false },
    });

    const carFineDt = createDefaultCarState(60, 14, 0, true, 'road');
    carFineDt.controlMode = 'manual';
    carFineDt.speed = 6.0;
    carFineDt.vx = 6.0;
    for (let i = 0; i < 15; i += 1) {
      stepVehiclePhysics(carFineDt, 1 / 60, {
        world,
        weather: CLEAR_WEATHER,
        hasFuel: true,
        input: { throttle: 0.8, brake: 0, steer: 1, handbrake: false },
      });
    }
    expect(Math.abs(carBigDt.heading - carFineDt.heading)).toBeLessThan(0.01);
    expect(Math.abs(carBigDt.steeringAngle - carFineDt.steeringAngle)).toBeLessThan(0.01);
    expect(Math.abs((carBigDt.steerInputRamp ?? 0) - (carFineDt.steerInputRamp ?? 0))).toBeLessThan(0.01);
  });

  it('keeps minor traffic collision impulses off sidewalks and recovers promptly without deadlocking traffic', () => {
    const world = new WorldMap('f11-collision-recovery');
    const tm = new TrafficManager('f11-col-tm');
    const id = tm.spawnVehicleOnSpline(0, 1, 30, [], 12, CLEAR_WEATHER, 0, 3.0, 'sedan')!;
    const before = tm.getSnapshots().find((v) => v.id === id)!;

    // Minor bump toward sidewalk (+y push) with world passed -> road-clamped + 2.2s recovery
    expect(
      tm.applyCollisionImpulse(id, 0.4, 0.2, 0.1, {
        pushX: 0,
        pushY: 3.5, // huge push that would shove onto sidewalk without road clamping
        damage: 8,
        zone: 'left',
        world,
      }),
    ).toBe(true);

    const afterHit = tm.getSnapshots().find((v) => v.id === id)!;
    expect(isVehicleObbOnDrivableRoad(world, afterHit.x, afterHit.y, afterHit.heading, afterHit.kind)).toBe(true);

    // Step 3.0s -> recovers cleanly via pure-pursuit (after 2.2s minor timer) and resumes rolling!
    for (let k = 0; k < 60; k += 1) {
      tm.step(world, 0.05, {
        elapsedMinutes: 600,
        hour: 12,
        weather: CLEAR_WEATHER,
        playerX: before.x + 30,
        playerY: before.y + 30,
        playerInCar: false,
        carX: before.x + 30,
        carY: before.y + 30,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [],
        residents: [],
      });
    }
    const recovered = tm.getSnapshots().find((v) => v.id === id)!;
    expect(recovered).toBeDefined();
    expect(recovered.isCrashed).toBe(false);
    expect(recovered.speed).toBeGreaterThan(1.0);
  });
});
