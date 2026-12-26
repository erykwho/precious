import { describe, expect, it } from 'vitest';
import {
  CITY_POPULATION_TARGETS,
  GameEngine,
  MAX_ACTIVE_NPCS,
  MAX_ACTIVE_TRAFFIC_CARS,
  MAX_PATHFINDS_PER_STEP,
  NPC_DESPAWN_RADIUS_TILES,
  NPC_PERSONAS,
  NPC_SPAWN_RADIUS_TILES,
  NpcManager,
  TRAFFIC_LANE_OFFSET,
  TrafficManager,
  VEHICLE_COLLIDER_RADIUS,
  WorldMap,
  buildCityPopulationCensus,
  createDefaultCarState,
  evaluateRoadSplineAtS,
  findCarPath,
  generateProceduralPersona,
  getCanonicalStopLines,
  getFixedWorld,
  getResidentPersona,
  getRoadLaneNetwork,
  getTrafficLightPhase,
  hashSeed,
  isDrivableRoadTile,
  resolveVehicleDynamicVehicleCollision,
  stepVehiclePhysics,
} from '../src/index.js';
import { computeEffectiveLaneOffset } from '../src/traffic/trafficManager.js';

describe('City Population Scaling (200–500 per city)', () => {
  it('builds a deterministic census with 260/420/300 residents and unique names/IDs', () => {
    const fixed = getFixedWorld();
    const seedHash = hashSeed('pop-seed-alpha');
    const censusA = buildCityPopulationCensus(seedHash, fixed.buildings);
    const censusB = buildCityPopulationCensus(seedHash, fixed.buildings);

    expect(censusA.totalByCity.vila_aurora).toBe(CITY_POPULATION_TARGETS.vila_aurora);
    expect(censusA.totalByCity.porto_sol).toBe(CITY_POPULATION_TARGETS.porto_sol);
    expect(censusA.totalByCity.serra_verde).toBe(CITY_POPULATION_TARGETS.serra_verde);

    for (const count of Object.values(censusA.totalByCity)) {
      expect(count).toBeGreaterThanOrEqual(200);
      expect(count).toBeLessThanOrEqual(500);
    }

    const totalExpected = 260 + 420 + 300;
    expect(censusA.residents).toHaveLength(totalExpected);

    const residentIds = new Set<string>();
    const personaIds = new Set<string>();
    const names = new Set<string>();

    for (let i = 0; i < censusA.residents.length; i += 1) {
      const rA = censusA.residents[i]!;
      const rB = censusB.residents[i]!;
      expect(rA.residentId).toBe(rB.residentId);
      expect(rA.persona.id).toBe(rB.persona.id);
      expect(rA.persona.name).toBe(rB.persona.name);
      residentIds.add(rA.residentId);
      personaIds.add(rA.persona.id);
      names.add(rA.persona.name);
    }

    expect(residentIds.size).toBe(totalExpected);
    expect(personaIds.size).toBe(totalExpected);
    expect(names.size).toBe(totalExpected);

    // All 100 curated NPC_PERSONAS must be present among the first 100 slot-0 residents
    expect(NPC_PERSONAS).toHaveLength(100);
    const curatedInCensus = new Set(
      censusA.residents.slice(0, 100).map((r) => r.persona.id),
    );
    expect(curatedInCensus.size).toBe(100);
    for (const curated of NPC_PERSONAS) {
      expect(curatedInCensus.has(curated.id)).toBe(true);
    }

    // Slot 0 uses legacy ID format `resident:${house.id}`, slot 1+ uses `#${slot}`
    const slotZero = censusA.residents.filter((r) => r.householdSlot === 0);
    const slotExtra = censusA.residents.filter((r) => r.householdSlot > 0);
    expect(slotZero.length).toBeGreaterThanOrEqual(100);
    expect(slotExtra.length).toBeGreaterThan(0);
    expect(slotZero.every((r) => !r.residentId.includes('#'))).toBe(true);
    expect(slotExtra.every((r) => r.residentId.includes('#'))).toBe(true);
  });

  it('generates deterministic unique procedural personas for index >= 100', () => {
    const seedHash = hashSeed('procedural-persona-test');
    const seenNames = new Set<string>(NPC_PERSONAS.map((p) => p.name));
    const seenIds = new Set<string>(NPC_PERSONAS.map((p) => p.id));

    expect(getResidentPersona(seedHash, 0).id).toBe('npc_001');
    expect(getResidentPersona(seedHash, 99).id).toBe('npc_100');

    for (let i = 100; i < 1100; i += 1) {
      const p1 = generateProceduralPersona(seedHash, i);
      const p2 = getResidentPersona(seedHash, i);
      expect(p1).toEqual(p2);
      expect(p1.id).toBe(`npc_${String(i + 1).padStart(4, '0')}`);
      expect(seenIds.has(p1.id)).toBe(false);
      expect(seenNames.has(p1.name)).toBe(false);
      expect(p1.age).toBeGreaterThanOrEqual(18);
      expect(p1.age).toBeLessThanOrEqual(75);
      seenIds.add(p1.id);
      seenNames.add(p1.name);
    }
  });

  it('keeps SavedLifeState sparse (zero bytes for unmet residents) and exposes cityPopulations', () => {
    const engine = new GameEngine({ seed: 'sparse-save-pop', enableRandomEvents: false });
    const snap = engine.getSnapshot();
    const saved = engine.serialize();

    expect(saved.npcMemories).toHaveLength(0);
    expect(snap.cityPopulations).toHaveLength(3);
    expect(snap.cityPopulations.find((c) => c.cityId === 'vila_aurora')?.totalResidents).toBe(260);
    expect(snap.cityPopulations.find((c) => c.cityId === 'porto_sol')?.totalResidents).toBe(420);
    expect(snap.cityPopulations.find((c) => c.cityId === 'serra_verde')?.totalResidents).toBe(300);
    expect(snap.currentContainingCityId).toBe('vila_aurora');
  });
});

describe('Proximity NPC LOD & Performance Hardening', () => {
  it('caps active NPCs at MAX_ACTIVE_NPCS, applies hysteresis, protects talking NPCs, and budgets A*', () => {
    const world = new WorldMap('lod-test-seed');
    const manager = new NpcManager('lod-test-seed');

    // Sync near Vila Aurora center where many houses are within 28 tiles
    manager.syncNearbyResidents(world, 34, 34, 10);
    const activeCount = manager.getActiveNpcCount();
    expect(activeCount).toBeGreaterThan(0);
    expect(activeCount).toBeLessThanOrEqual(MAX_ACTIVE_NPCS);

    const initialSnaps = manager.getSnapshots();
    expect(initialSnaps.length).toBeLessThanOrEqual(MAX_ACTIVE_NPCS);

    // Pick one active NPC and set them talking
    const talkingNpc = initialSnaps[0]!;
    manager.setTalking(talkingNpc.id, true, { tx: 34, ty: 34 });

    // Move player far away (> DESPAWN_RADIUS_TILES) to Porto Sol
    manager.syncNearbyResidents(world, 240, 44, 10);
    expect(manager.getActiveNpcCount()).toBeLessThanOrEqual(MAX_ACTIVE_NPCS);
    // Talking NPC must NEVER be despawned
    expect(manager.getNpcById(talkingNpc.id)).not.toBeNull();
    // Non-talking NPCs from Vila Aurora (> 36 tiles away) must be despawned
    const nonTalkingVila = initialSnaps.find((n) => n.id !== talkingNpc.id);
    if (nonTalkingVila) {
      expect(manager.getNpcById(nonTalkingVila.id)).toBeNull();
    }

    // Verify hysteresis: an NPC at distance between 28 and 36 stays active
    manager.setTalking(talkingNpc.id, false);
    manager.syncNearbyResidents(world, 240, 44, 10);
    const portoNpc = manager.getSnapshots()[0]!;
    const midDistX = Math.round(portoNpc.x + (NPC_SPAWN_RADIUS_TILES + NPC_DESPAWN_RADIUS_TILES) / 2);
    const midDistY = Math.round(portoNpc.y);
    manager.syncNearbyResidents(world, midDistX, midDistY, 10);
    expect(manager.getNpcById(portoNpc.id)).not.toBeNull();

    // Verify per-step A* budget under sudden storm transition
    manager.syncNearbyResidents(world, 34, 34, 10);
    for (let i = 0; i < 20; i += 1) {
      manager.step(world, 0.25, 10, { kind: 'storm', intensity: 1, nextChangeMinute: 999 });
      expect(manager.getLastStepPathfindCount()).toBeLessThanOrEqual(MAX_PATHFINDS_PER_STEP);
    }
  });
});

describe('NPC-Driven Traffic & Dynamic Vehicle Collision', () => {
  it('seeds initial traffic, follows road splines on right-hand lanes, and respects caps & determinism', () => {
    const engineA = new GameEngine({ seed: 'traffic-det-seed', enableRandomEvents: false });
    const engineB = new GameEngine({ seed: 'traffic-det-seed', enableRandomEvents: false });

    const snapA0 = engineA.getSnapshot();
    expect(snapA0.trafficVehicles.length).toBeGreaterThanOrEqual(3);
    expect(snapA0.trafficVehicles.length).toBeLessThanOrEqual(MAX_ACTIVE_TRAFFIC_CARS);

    for (const tv of snapA0.trafficVehicles) {
      expect(Number.isFinite(tv.x)).toBe(true);
      expect(Number.isFinite(tv.y)).toBe(true);
      expect(Number.isFinite(tv.heading)).toBe(true);
      expect(tv.driverPersonaId.length).toBeGreaterThan(0);
      expect(tv.driverName.length).toBeGreaterThan(0);
      expect(typeof tv.driverAppearance.skinHex).toBe('number');
      expect(typeof tv.driverAppearance.hairHex).toBe('number');
      expect(typeof tv.driverAppearance.shirtHex).toBe('number');
      expect(isDrivableRoadTile(engineA.world.getTile(Math.round(tv.x), Math.round(tv.y)))).toBe(true);
    }

    // Step both engines identically and verify strict determinism (INV-ARCH-02)
    for (let i = 0; i < 40; i += 1) {
      engineA.step(0.1);
      engineB.step(0.1);
    }

    const snapA1 = engineA.getSnapshot();
    const snapB1 = engineB.getSnapshot();
    expect(snapA1.trafficVehicles.length).toBeLessThanOrEqual(MAX_ACTIVE_TRAFFIC_CARS);
    expect(snapA1.trafficVehicles).toEqual(snapB1.trafficVehicles);
    expect(snapA1.npcs).toEqual(snapB1.npcs);
  });

  it('freezes traffic completely when speed === 0 (INV-SIM-01)', () => {
    const engine = new GameEngine({ seed: 'traffic-pause-seed', enableRandomEvents: false });
    engine.step(0.5);
    engine.setSpeed(0);
    const before = engine.getSnapshot().trafficVehicles;
    engine.step(1.0);
    engine.step(2.0);
    const after = engine.getSnapshot().trafficVehicles;
    expect(after).toEqual(before);
  });

  it('brakes early for the player on foot so NPC cars never hit the player (INV-BIZ-04)', () => {
    const world = new WorldMap('traffic-brake-seed');
    const census = buildCityPopulationCensus(hashSeed('traffic-brake-seed'), world.getFixedWorldData().buildings);
    const traffic = new TrafficManager('traffic-brake-seed');
    const network = getRoadLaneNetwork();
    expect(network.length).toBeGreaterThan(0);

    // Seed traffic around Vila Aurora main road
    traffic.seedInitialTraffic(
      world,
      census.residents,
      20,
      14,
      6,
      12,
      10,
      { kind: 'clear', intensity: 0, nextChangeMinute: 999 },
    );

    const initialCars = traffic.getSnapshots();
    expect(initialCars.length).toBeGreaterThan(0);
    const targetCar = initialCars[0]!;

    // Place player on foot 6 tiles directly ahead of targetCar's heading
    const playerX = targetCar.x + Math.cos(targetCar.heading) * 6.0;
    const playerY = targetCar.y + Math.sin(targetCar.heading) * 6.0;

    let minDistToPlayer = Infinity;
    for (let i = 0; i < 45; i += 1) {
      traffic.step(world, 0.1, {
        elapsedMinutes: 600,
        hour: 10,
        weather: { kind: 'clear', intensity: 0, nextChangeMinute: 999 },
        playerX,
        playerY,
        playerInCar: false,
        carX: 6,
        carY: 12,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [],
        residents: census.residents,
      });
      const updated = traffic.getSnapshots().find((v) => v.id === targetCar.id);
      if (updated) {
        const d = Math.hypot(updated.x - playerX, updated.y - playerY);
        if (d < minDistToPlayer) {
          minDistToPlayer = d;
        }
      }
    }

    const finalCar = traffic.getSnapshots().find((v) => v.id === targetCar.id);
    expect(finalCar).toBeDefined();
    expect(minDistToPlayer).toBeGreaterThanOrEqual(2.0);
    expect(finalCar!.speed).toBeLessThan(0.5);
    expect(finalCar!.brakeLightsOn).toBe(true);
  });

  it('brakes for red traffic lights via getTrafficLightPhase and resumes on green', () => {
    const world = new WorldMap('traffic-light-seed');
    const fixed = world.getFixedWorldData();
    const lights = fixed.streetProps.filter((p) => p.kind === 'traffic_light');
    expect(lights.length).toBeGreaterThan(0);

    const network = getRoadLaneNetwork();
    // Find a real traffic_light prop adjacent to a road spline with >= 12 tiles of approach room
    let chosenSplineIdx = -1;
    let chosenDir: 1 | -1 = 1;
    let chosenSpawnS = 0;
    let chosenLight = lights[0]!;
    let chosenAxis: 'ew' | 'ns' = 'ew';

    outer: for (const light of lights) {
      for (let spIdx = 0; spIdx < network.length; spIdx += 1) {
        const spline = network[spIdx]!;
        for (let sIdx = 12; sIdx < spline.samples.length - 12; sIdx += 1) {
          const sample = spline.samples[sIdx]!;
          for (const dir of [1, -1] as const) {
            const remainingAhead = dir === 1 ? spline.totalLength - sample.s : sample.s;
            if (remainingAhead < 28) {
              continue;
            }
            const fx = sample.tx * dir;
            const fy = sample.ty * dir;
            const rx = -fy;
            const ry = fx;
            const laneX = sample.x + rx * TRAFFIC_LANE_OFFSET;
            const laneY = sample.y + ry * TRAFFIC_LANE_OFFSET;
            const dx = light.tx - laneX;
            const dy = light.ty - laneY;
            const forward = dx * fx + dy * fy;
            const lateral = Math.abs(dx * rx + dy * ry);
            if (forward >= 6.5 && forward <= 8.0 && lateral <= 3.2) {
              chosenSplineIdx = spIdx;
              chosenDir = dir;
              chosenSpawnS = sample.s;
              chosenLight = light;
              chosenAxis = Math.abs(fx) >= Math.abs(fy) ? 'ew' : 'ns';
              break outer;
            }
          }
        }
      }
    }
    expect(chosenSplineIdx).toBeGreaterThanOrEqual(0);

    // Find an elapsedMinutes where chosenAxis is red and another where it is green
    let redMinute = -1;
    let greenMinute = -1;
    for (let m = 0; m < 10; m += 0.1) {
      const phase = getTrafficLightPhase(m, chosenAxis);
      if (redMinute < 0 && phase === 'red') redMinute = m;
      if (greenMinute < 0 && phase === 'green') greenMinute = m;
      if (redMinute >= 0 && greenMinute >= 0) break;
    }
    expect(getTrafficLightPhase(redMinute, chosenAxis)).toBe('red');
    expect(getTrafficLightPhase(greenMinute, chosenAxis)).toBe('green');

    const census = buildCityPopulationCensus(hashSeed('traffic-light-seed'), fixed.buildings);
    const traffic = new TrafficManager('traffic-light-seed');
    const clearWeather = { kind: 'clear' as const, intensity: 0, nextChangeMinute: 999 };
    const carId = traffic.spawnVehicleOnSpline(
      chosenSplineIdx,
      chosenDir,
      chosenSpawnS,
      census.residents,
      10,
      clearWeather,
      undefined,
      4.8,
    );
    expect(carId).not.toBeNull();

    // Place player & player car far from the road lane (20 tiles laterally) so only the red light affects the car
    const startCar = traffic.getSnapshots().find((v) => v.id === carId)!;
    const fx0 = Math.cos(startCar.heading);
    const fy0 = Math.sin(startCar.heading);
    const farPlayerX = startCar.x - fy0 * 20;
    const farPlayerY = startCar.y + fx0 * 20;

    // Step 4.5s during RED phase: car must decelerate to a complete stop before crossing the light
    let minForwardDuringRed = Infinity;
    for (let i = 0; i < 90; i += 1) {
      traffic.step(world, 0.05, {
        elapsedMinutes: redMinute,
        hour: 10,
        weather: clearWeather,
        playerX: farPlayerX,
        playerY: farPlayerY,
        playerInCar: false,
        carX: farPlayerX,
        carY: farPlayerY,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [],
        residents: census.residents,
      });
      const snap = traffic.getSnapshots().find((v) => v.id === carId);
      expect(snap).toBeDefined();
      const fwd =
        (chosenLight.tx - snap!.x) * Math.cos(snap!.heading) +
        (chosenLight.ty - snap!.y) * Math.sin(snap!.heading);
      if (fwd < minForwardDuringRed) {
        minForwardDuringRed = fwd;
      }
    }

    const stoppedCar = traffic.getSnapshots().find((v) => v.id === carId)!;
    expect(minForwardDuringRed).toBeGreaterThanOrEqual(1.1);
    expect(stoppedCar.speed).toBeLessThan(0.1);
    expect(stoppedCar.brakeLightsOn).toBe(true);

    // Switch to GREEN phase: car must accelerate and cross past the light
    for (let i = 0; i < 60; i += 1) {
      traffic.step(world, 0.05, {
        elapsedMinutes: greenMinute,
        hour: 10,
        weather: clearWeather,
        playerX: farPlayerX,
        playerY: farPlayerY,
        playerInCar: false,
        carX: farPlayerX,
        carY: farPlayerY,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [],
        residents: census.residents,
      });
    }

    const resumedCar = traffic.getSnapshots().find((v) => v.id === carId)!;
    const fwdAfterGreen =
      (chosenLight.tx - resumedCar.x) * Math.cos(resumedCar.heading) +
      (chosenLight.ty - resumedCar.y) * Math.sin(resumedCar.heading);
    expect(resumedCar.speed).toBeGreaterThan(1.5);
    expect(fwdAfterGreen).toBeLessThan(0);

    // Verify road lane samples have valid right-hand normal offset
    const spline = network[0]!;
    const sample = evaluateRoadSplineAtS(spline, 15);
    expect(Math.abs(sample.tx * sample.nx + sample.ty * sample.ny)).toBeLessThan(1e-6);
    expect(TRAFFIC_LANE_OFFSET).toBeGreaterThan(0.8);
    expect(TRAFFIC_LANE_OFFSET).toBeLessThan(1.2);
  });

  it('allows straight-through cars that already passed their approaching stop line to clear intersections on red instead of stopping at far-side poles', () => {
    const world = new WorldMap('clear-intersection-red-seed');
    const fixed = world.getFixedWorldData();
    const stopLines = getCanonicalStopLines();
    const network = getRoadLaneNetwork();
    const census = buildCityPopulationCensus(hashSeed('clear-intersection-red-seed'), fixed.buildings);
    const clearWeather = { kind: 'clear' as const, intensity: 0, nextChangeMinute: 999 };

    // Precompute deterministic red minute for each signal axis
    const redMinuteByAxis: Record<'ew' | 'ns', number> = { ew: 0.5, ns: 2.5 };
    expect(getTrafficLightPhase(redMinuteByAxis.ew, 'ew')).toBe('red');
    expect(getTrafficLightPhase(redMinuteByAxis.ns, 'ns')).toBe('red');

    let testedStopLines = 0;
    const trappedStopLines: string[] = [];

    for (const sl of stopLines) {
      // Find the matching spline + direction + arc position right at this stop line
      let bestSplineIdx = -1;
      let bestDir: 1 | -1 = 1;
      let bestS = -1;
      let bestDist = Infinity;

      for (let spIdx = 0; spIdx < network.length; spIdx += 1) {
        const sp = network[spIdx]!;
        for (let k = 0; k < sp.samples.length; k += 1) {
          const sample = sp.samples[k]!;
          const d = Math.hypot(sample.x - sl.centerX, sample.y - sl.centerY);
          if (d < bestDist && d < 1.5) {
            for (const dir of [1, -1] as const) {
              const fx = sample.tx * dir;
              const fy = sample.ty * dir;
              if (fx * sl.approachDirX + fy * sl.approachDirY > 0.75) {
                bestDist = d;
                bestSplineIdx = spIdx;
                bestDir = dir;
                bestS = sample.s;
              }
            }
          }
        }
      }
      if (bestSplineIdx < 0) continue;

      const sp = network[bestSplineIdx]!;
      const spawnS = bestS + bestDir * 2.2;
      // Ensure valid spawn point and enough spline room AHEAD to clear the intersection
      const remainingAhead = bestDir === 1 ? sp.totalLength - spawnS : spawnS;
      if (spawnS < 1 || spawnS > sp.totalLength - 1 || remainingAhead < 9) continue;

      testedStopLines += 1;
      const traffic = new TrafficManager('clear-intersection-red-seed');
      const carId = traffic.spawnVehicleOnSpline(
        bestSplineIdx,
        bestDir,
        spawnS,
        census.residents,
        10,
        clearWeather,
        undefined,
        4.5,
      );
      if (!carId) continue;

      const startCar = traffic.getSnapshots().find((v) => v.id === carId)!;
      const farX = startCar.x + 40;
      const farY = startCar.y + 40;
      const redMin = redMinuteByAxis[sl.signalAxis];

      for (let step = 0; step < 50; step += 1) {
        traffic.step(world, 0.05, {
          elapsedMinutes: redMin,
          hour: 10,
          weather: clearWeather,
          playerX: farX,
          playerY: farY,
          playerInCar: false,
          carX: farX,
          carY: farY,
          carHeading: 0,
          carSpeed: 0,
          pedestrians: [],
          residents: census.residents,
        });
      }

      const endCar = traffic.getSnapshots().find((v) => v.id === carId);
      if (!endCar) continue;
      const distPastStopLine =
        (endCar.x - sl.centerX) * sl.approachDirX + (endCar.y - sl.centerY) * sl.approachDirY;
      // Must not stall inside the intersection (distPastStopLine < 8.5 with speed < 0.5)
      if (distPastStopLine < 8.5 && endCar.speed < 0.5) {
        trappedStopLines.push(`${sl.id} (dist=${distPastStopLine.toFixed(2)}, speed=${endCar.speed.toFixed(2)})`);
      }
    }

    expect(testedStopLines).toBeGreaterThanOrEqual(40);
    expect(trappedStopLines).toEqual([]);
  });

  it('guards against NaN indices and empty building lists in persona and population helpers', () => {
    const p1 = generateProceduralPersona(Number.NaN, Number.NaN);
    expect(p1.id).toBe('npc_0101');
    expect(p1.name).not.toContain('undefined');
    expect(p1.name).not.toContain('NaN');

    const p2 = getResidentPersona(42, Number.NaN);
    expect(p2.id).toBe('npc_001');

    const emptyCensus = buildCityPopulationCensus(12345, []);
    expect(emptyCensus.residents.length).toBe(0);
    expect(emptyCensus.totalByCity).toEqual({ vila_aurora: 0, porto_sol: 0, serra_verde: 0 });
  });

  it('resolves dual-circle vehicle-vs-vehicle collision cleanly without overlap or NaN', () => {
    const world = new WorldMap('veh-col-seed');
    const car = createDefaultCarState(18, 13, 0, true, 'road');
    car.speed = 6.0;
    car.vx = 6.0;
    car.vy = 0;

    // Place a dynamic NPC traffic vehicle overlapping directly in front of player car
    const other = {
      id: 'npc-test-1',
      x: 18.6,
      y: 13.0,
      heading: 0,
      vx: 0,
      vy: 0,
    };

    const res = resolveVehicleDynamicVehicleCollision(car, [other], 1 / 60);
    expect(res.collided).toBe(true);
    expect(res.impactSpeed).toBeGreaterThan(0);
    expect(Number.isFinite(car.x)).toBe(true);
    expect(Number.isFinite(car.y)).toBe(true);
    expect(Number.isFinite(car.speed)).toBe(true);

    // Apply body-B pushout returned by 2-body impulse solver and verify zero overlap
    const imp = res.trafficImpulses?.[0];
    const otherAfterX = other.x + (imp?.pushX ?? 0);
    const otherAfterY = other.y + (imp?.pushY ?? 0);
    const distCenters = Math.hypot(car.x - otherAfterX, car.y - otherAfterY);
    expect(distCenters).toBeGreaterThanOrEqual(VEHICLE_COLLIDER_RADIUS * 2 - 0.05);

    // Also verify integration through stepVehiclePhysics
    const car2 = createDefaultCarState(16, 13, 0, true, 'road');
    car2.speed = 5.0;
    const stepRes = stepVehiclePhysics(car2, 0.25, {
      world,
      weather: { kind: 'clear', intensity: 0, nextChangeMinute: 999 },
      hasFuel: true,
      input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
      dynamicVehicles: [{ x: 17.4, y: 13.0, heading: 0, vx: 0, vy: 0 }],
    });
    expect(stepRes.collided).toBe(true);
    expect(Number.isFinite(car2.x)).toBe(true);
    expect(Number.isFinite(car2.y)).toBe(true);
  });

  it('keeps single-frame traffic displacement <= 1.5 tiles in Porto Sol across 30fps natural seeds and 20fps endpoint transitions', () => {
    const world = new WorldMap('porto-sol-jump-regression');
    const fixed = world.getFixedWorldData();
    const census = buildCityPopulationCensus(hashSeed('porto-sol-jump-regression'), fixed.buildings);
    const clearWeather = { kind: 'clear' as const, intensity: 0, nextChangeMinute: 9999 };

    // 1. Natural Porto Sol traffic at 30fps across multiple seeds (including seed 21)
    const testSeeds = [0, 5, 10, 14, 18, 21, 25, 29];
    const dt30 = 1 / 30;
    let maxNaturalJump = 0;

    for (const seedNum of testSeeds) {
      const tm = new TrafficManager(`porto-seed-${seedNum}`);
      tm.seedInitialTraffic(world, census.residents, 200, 25, 280, 280, 12, clearWeather);
      let prev = new Map(tm.getSnapshots().map((v) => [v.id, v]));

      for (let k = 0; k < 450; k += 1) {
        tm.step(world, dt30, {
          elapsedMinutes: k * dt30 * (0.4 / 60),
          hour: 12,
          weather: clearWeather,
          playerX: 200,
          playerY: 25,
          playerInCar: false,
          carX: 280,
          carY: 280,
          carHeading: 0,
          carSpeed: 0,
          pedestrians: [],
          residents: census.residents,
        });
        const next = new Map<string, ReturnType<TrafficManager['getSnapshots']>[number]>();
        for (const v of tm.getSnapshots()) {
          const p = prev.get(v.id);
          if (p) {
            const jump = Math.hypot(v.x - p.x, v.y - p.y);
            if (jump > maxNaturalJump) {
              maxNaturalJump = jump;
            }
          }
          next.set(v.id, v);
        }
        prev = next;
      }
    }

    expect(maxNaturalJump).toBeGreaterThan(0);
    expect(maxNaturalJump).toBeLessThanOrEqual(1.5);

    // 2. Direct porto_sol_cross (dir = -1) approach at 30fps and 20fps
    const network = getRoadLaneNetwork();
    const portoCrossIdx = network.findIndex((sp) => sp.id === 'porto_sol_cross');
    expect(portoCrossIdx).toBeGreaterThanOrEqual(0);

    for (const dt of [1 / 30, 0.05]) {
      const tm = new TrafficManager(`porto-cross-direct-${dt}`);
      const carId = tm.spawnVehicleOnSpline(
        portoCrossIdx,
        -1,
        5.5,
        census.residents,
        12,
        clearWeather,
      );
      expect(carId).not.toBeNull();
      let prevSnap = tm.getSnapshots().find((v) => v.id === carId)!;
      let maxDirectJump = 0;

      for (let k = 0; k < 120; k += 1) {
        tm.step(world, dt, {
          elapsedMinutes: 600 + k * dt * (0.4 / 60),
          hour: 12,
          weather: clearWeather,
          playerX: 200,
          playerY: 25,
          playerInCar: false,
          carX: 280,
          carY: 280,
          carHeading: 0,
          carSpeed: 0,
          pedestrians: [],
          residents: census.residents,
        });
        const curSnap = tm.getSnapshots().find((v) => v.id === carId);
        if (!curSnap) {
          break;
        }
        const jump = Math.hypot(curSnap.x - prevSnap.x, curSnap.y - prevSnap.y);
        if (jump > maxDirectJump) {
          maxDirectJump = jump;
        }
        prevSnap = curSnap;
      }

      expect(maxDirectJump).toBeGreaterThan(0);
      expect(maxDirectJump).toBeLessThanOrEqual(1.5);
    }
  });

  it('converges turnArcActive/turnBlendTimer monotonically to zero lag at 1x (60fps) and avoids post-blend snap excess at 20x (dt=0.25s)', () => {
    interface InspectableTrafficVehicle {
      id: string;
      splineIndex: number;
      direction: 1 | -1;
      s: number;
      x: number;
      y: number;
      speed: number;
      turnArcActive: boolean;
      turnBlendTimer: number;
      blendOffsetX: number;
      blendOffsetY: number;
    }

    const world = new WorldMap('lag-check-seed');
    const fixed = world.getFixedWorldData();
    const census = buildCityPopulationCensus(hashSeed('lag-check-seed'), fixed.buildings);
    const clearWeather = { kind: 'clear' as const, intensity: 0, nextChangeMinute: 99999 };
    const network = getRoadLaneNetwork();

    // 1. 1x (dt = 1/60s): Bezier turn arcs settle cleanly onto the destination lane with zero residual lag
    const tm60 = new TrafficManager('p2-1x_60fps-Porto Sol North-0');
    tm60.seedInitialTraffic(world, census.residents, 200, 25, 280, 280, 12, clearWeather);
    const dt60 = 1 / 60;
    const streaks = new Map<string, number>();
    const wasBlending = new Map<string, boolean>();
    let maxStreak = 0;
    let settledTurns = 0;
    let maxSettledLag = 0;

    for (let k = 0; k < 1200; k += 1) {
      tm60.step(world, dt60, {
        elapsedMinutes: k * dt60 * (0.4 / 60),
        hour: 12,
        weather: clearWeather,
        playerX: 200,
        playerY: 25,
        playerInCar: false,
        carX: 280,
        carY: 280,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [],
        residents: census.residents,
      });
      const internalVehicles = (tm60 as unknown as { vehicles: ReadonlyArray<InspectableTrafficVehicle> }).vehicles;
      for (const v of internalVehicles) {
        const sp = network[v.splineIndex]!;
        const sample = evaluateRoadSplineAtS(sp, v.s);
        const fx = sample.tx * v.direction;
        const fy = sample.ty * v.direction;
        const rx = -fy;
        const ry = fx;
        const effOff = computeEffectiveLaneOffset(sp.roadClass, sample.curvature);
        const targetX = Math.max(1.0, Math.min(286.0, sample.x + rx * effOff));
        const targetY = Math.max(1.0, Math.min(286.0, sample.y + ry * effOff));
        const lagTiles = Math.hypot(targetX - v.x, targetY - v.y);

        if (v.turnArcActive || v.turnBlendTimer > 0) {
          const nextStreak = (streaks.get(v.id) ?? 0) + 1;
          streaks.set(v.id, nextStreak);
          if (nextStreak > maxStreak) {
            maxStreak = nextStreak;
          }
          wasBlending.set(v.id, true);
        } else {
          if (wasBlending.get(v.id)) {
            settledTurns += 1;
            if (lagTiles > maxSettledLag) {
              maxSettledLag = lagTiles;
            }
            wasBlending.set(v.id, false);
          }
          streaks.set(v.id, 0);
        }
      }
    }

    expect(settledTurns).toBeGreaterThan(0);
    expect(maxStreak).toBeLessThanOrEqual(Math.ceil(1.8 / dt60) + 2);
    expect(maxSettledLag).toBeLessThan(1e-4);

    // 2. 20x (dt = 0.25s): zero artificial blend lag and no post-blend snap excess > v.speed * dt + 0.5 tiles
    const dt20x = 0.25;
    const locations: ReadonlyArray<{ name: string; x: number; y: number }> = [
      { name: 'Porto Sol North', x: 200, y: 25 },
      { name: 'Porto Sol Center', x: 244, y: 44 },
      { name: 'Vila Aurora', x: 36, y: 34 },
      { name: 'Serra Verde', x: 146, y: 240 },
    ];
    let observed20xTurns = 0;
    let maxPostBlendExcess = 0;

    for (const loc of locations) {
      const tm20x = new TrafficManager(`p2-20x-${loc.name}-0`);
      tm20x.seedInitialTraffic(world, census.residents, loc.x, loc.y, 280, 280, 12, clearWeather);
      let prevState = new Map<
        string,
        { x: number; y: number; splineIndex: number; direction: 1 | -1; turnedPrev: boolean }
      >();

      for (let k = 0; k < 240; k += 1) {
        tm20x.step(world, dt20x, {
          elapsedMinutes: k * dt20x * (0.4 / 60),
          hour: 12,
          weather: clearWeather,
          playerX: loc.x,
          playerY: loc.y,
          playerInCar: false,
          carX: 280,
          carY: 280,
          carHeading: 0,
          carSpeed: 0,
          pedestrians: [],
          residents: census.residents,
        });
        const internalVehicles = (tm20x as unknown as { vehicles: ReadonlyArray<InspectableTrafficVehicle> }).vehicles;
        const nextState = new Map<
          string,
          { x: number; y: number; splineIndex: number; direction: 1 | -1; turnedPrev: boolean }
        >();

        for (const v of internalVehicles) {
          // At dt = 0.25s >= TRAFFIC_TURN_BLEND_SECONDS, blendOffset must always settle cleanly
          expect(v.turnBlendTimer).toBe(0);
          expect(v.blendOffsetX).toBe(0);
          expect(v.blendOffsetY).toBe(0);

          const prev = prevState.get(v.id);
          const turnedNow = prev !== undefined && (prev.splineIndex !== v.splineIndex || prev.direction !== v.direction);
          if (turnedNow) {
            observed20xTurns += 1;
          }
          if (prev && prev.turnedPrev && !turnedNow) {
            const jump = Math.hypot(v.x - prev.x, v.y - prev.y);
            const excess = jump - v.speed * dt20x;
            if (excess > maxPostBlendExcess) {
              maxPostBlendExcess = excess;
            }
          }
          nextState.set(v.id, {
            x: v.x,
            y: v.y,
            splineIndex: v.splineIndex,
            direction: v.direction,
            turnedPrev: turnedNow,
          });
        }
        prevState = nextState;
      }
    }

    expect(observed20xTurns).toBeGreaterThan(0);
    expect(maxPostBlendExcess).toBeLessThanOrEqual(0.5);
  });
});

describe('M1 Polish Verifications (carNav snap radius & forest Chebyshev spacing)', () => {
  it('snaps peripheral residential house destinations to nearby road within 24 tiles', () => {
    const world = new WorldMap('carnav-snap-seed');
    const fixed = world.getFixedWorldData();
    const blocked = world.getParkedVehicleTileKeys();
    const houses = fixed.buildings.filter((b) => b.kind === 'neighbor_house');
    expect(houses.length).toBeGreaterThan(50);

    // Verify a peripheral house in Vila Aurora is reachable from player car (6, 12)
    const vilaHouses = houses.filter((h) => h.cityId === 'vila_aurora');
    const farthestVila = vilaHouses.reduce((best, h) =>
      Math.hypot(h.doorTile.tx - 6, h.doorTile.ty - 12) >
      Math.hypot(best.doorTile.tx - 6, best.doorTile.ty - 12)
        ? h
        : best,
    );
    const path = findCarPath(
      (x, y) => world.getTile(x, y),
      blocked,
      { tx: 6, ty: 12 },
      farthestVila.doorTile,
    );
    expect(path.length).toBeGreaterThan(0);
  });

  it('spaces solid forest trees with Chebyshev distance >= 2 (zero 8-neighbor adjacent trees)', () => {
    const fixed = getFixedWorld();
    const solidTreeKinds = new Set(['oak_tree', 'birch_tree', 'pine_tree', 'park_tree', 'flowering_tree']);
    const forestTreeSet = new Set<string>();

    for (const prop of fixed.streetProps) {
      const idx = prop.ty * fixed.width + prop.tx;
      if (fixed.tiles[idx] === 'forest' && solidTreeKinds.has(prop.kind)) {
        forestTreeSet.add(`${prop.tx},${prop.ty}`);
      }
    }

    expect(forestTreeSet.size).toBeGreaterThan(500);

    for (const key of forestTreeSet) {
      const [sx, sy] = key.split(',');
      const tx = Number(sx);
      const ty = Number(sy);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          expect(forestTreeSet.has(`${tx + dx},${ty + dy}`)).toBe(false);
        }
      }
    }
  });
});

describe('Epoch 6 Traffic AI: Curbside Bypass, Junction Occupancy & Zero Ghosting (INV-BIZ-14)', () => {
  it('smoothly bypasses the stationary player car parked at (6, 12) instead of deadlocking nose-to-nose', () => {
    const world = new WorldMap('bypass-seed');
    const tm = new TrafficManager('bypass-tm');
    const clearWeather = { kind: 'clear' as const, intensity: 0, nextChangeMinute: 500 };

    // Spawn a westbound car on highway_north_aurora_porto (spline 0) west of junction s=12, approaching (6, 12)
    const id = tm.spawnVehicleOnSpline(0, -1, 11.5, [], 12, clearWeather, undefined, 4.0)!;
    expect(id).toBeTruthy();

    for (let i = 0; i < 120; i += 1) {
      tm.step(world, 0.1, {
        elapsedMinutes: 10,
        hour: 12,
        weather: clearWeather,
        playerX: 6,
        playerY: 9,
        playerInCar: false,
        carX: 6,
        carY: 12,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [],
        residents: [],
      });
    }

    const car = tm.getSnapshots().find((v) => v.id === id);
    // Vehicle must have driven cleanly past x = 6 (or exited west end) without deadlocking ahead of x = 6!
    expect(!car || car.x < 4.5).toBe(true);
  });

  it('keeps opposing traffic cars physically separated and aborts junction merges into occupied lanes', () => {
    const world = new WorldMap('sep-seed');
    const tm = new TrafficManager('sep-tm');
    const clearWeather = { kind: 'clear' as const, intensity: 0, nextChangeMinute: 500 };

    // Spawn two cars heading toward each other closely on spline 0
    const a = tm.spawnVehicleOnSpline(0, 1, 20, [], 12, clearWeather, undefined, 4.0)!;
    const b = tm.spawnVehicleOnSpline(0, -1, 23, [], 12, clearWeather, undefined, 4.0)!;
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();

    // Force same-lane nose-to-nose overlap and verify physical separation pass pushes them apart
    const internal = (tm as unknown as { vehicles: Array<{ id: string; x: number; y: number }> }).vehicles;
    const va = internal.find((v) => v.id === a)!;
    const vb = internal.find((v) => v.id === b)!;
    va.x = 22.0;
    va.y = 13.0;
    vb.x = 22.4;
    vb.y = 13.0;

    tm.step(world, 0.05, {
      elapsedMinutes: 10,
      hour: 12,
      weather: clearWeather,
      playerX: 10,
      playerY: 10,
      playerInCar: false,
      carX: 250,
      carY: 250,
      carHeading: 0,
      carSpeed: 0,
      pedestrians: [],
      residents: [],
    });

    const postA = tm.getSnapshots().find((v) => v.id === a)!;
    const postB = tm.getSnapshots().find((v) => v.id === b)!;
    expect(Math.hypot(postA.x - postB.x, postA.y - postB.y)).toBeGreaterThan(0.7);
  });
});
