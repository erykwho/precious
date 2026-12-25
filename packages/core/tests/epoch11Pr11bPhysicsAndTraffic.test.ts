import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  SAVE_SCHEMA_VERSION,
  TrafficManager,
  WIDE_PASS_MAX_SPEED,
  WorldMap,
  computeBypassObsLatClearance,
  computePlayerCarLateralThreshold,
  computeWidePassSpeedCap,
  createDefaultCarState,
  getRoadLaneNetwork,
  getVehicleDimensions,
  separateTrafficFromParkedPlayerCar,
  stepVehiclePhysics,
  type ParkedVehicleKind,
  type VehicleTierId,
} from '../src/index.js';

function capsuleHullClearance(
  ax: number,
  ay: number,
  ah: number,
  aKind: ParkedVehicleKind | VehicleTierId,
  bx: number,
  by: number,
  bh: number,
  bKind: ParkedVehicleKind | VehicleTierId,
): number {
  const dimsA = getVehicleDimensions(aKind);
  const dimsB = getVehicleDimensions(bKind);
  const aCos = Math.cos(ah);
  const aSin = Math.sin(ah);
  const bCos = Math.cos(bh);
  const bSin = Math.sin(bh);
  const aPts = [
    [ax + aCos * dimsA.axleOffset, ay + aSin * dimsA.axleOffset],
    [ax - aCos * dimsA.axleOffset, ay - aSin * dimsA.axleOffset],
  ] as const;
  const bPts = [
    [bx + bCos * dimsB.axleOffset, by + bSin * dimsB.axleOffset],
    [bx - bCos * dimsB.axleOffset, by - bSin * dimsB.axleOffset],
  ] as const;
  let minSurfaceGap = Infinity;
  for (const [x1, y1] of aPts) {
    for (const [x2, y2] of bPts) {
      const gap = Math.hypot(x1 - x2, y1 - y2) - (dimsA.radius + dimsB.radius);
      if (gap < minSurfaceGap) {
        minSurfaceGap = gap;
      }
    }
  }
  return minSurfaceGap;
}

describe('Epoch 11 PR 11B — Wide-truck bypass, curb-hop bump, cargo-jolt & Mercado truck margin', () => {
  it('computes size-aware bypass thresholds and caps wide-vehicle speed in tight passes', () => {
    const truckDims = getVehicleDimensions('delivery_truck');
    const sedanDims = getVehicleDimensions('compact_sedan');
    expect(computePlayerCarLateralThreshold(truckDims, sedanDims)).toBeCloseTo(
      truckDims.radius + sedanDims.radius + 0.44,
      6,
    );
    expect(computeBypassObsLatClearance(truckDims, sedanDims)).toBeCloseTo(
      truckDims.radius + sedanDims.radius + 0.55,
      6,
    );
    expect(computeWidePassSpeedCap('delivery_truck', truckDims, sedanDims, 1.5, 4.5, false)).toBe(
      WIDE_PASS_MAX_SPEED,
    );
    expect(computeWidePassSpeedCap('van', truckDims, sedanDims, 1.5, 4.5, false)).toBe(
      WIDE_PASS_MAX_SPEED,
    );
    // Wide gap well above margin leaves speed untouched
    expect(computeWidePassSpeedCap('delivery_truck', truckDims, sedanDims, 2.5, 4.5, false)).toBe(
      4.5,
    );
    // Standard sedan is not capped by the wide-vehicle rule
    expect(computeWidePassSpeedCap('sedan', sedanDims, sedanDims, 1.2, 3.8, false)).toBe(3.8);
  });

  it('keeps delivery_truck decelerating and maintaining >= 0.25 tile hull clearance past a curb-parked player sedan', () => {
    const world = new WorldMap('pr11b-wide-truck');
    const network = getRoadLaneNetwork();
    // Pick a clean straight urban segment away from intersections
    let splineIdx = 0;
    let startS = 10;
    let playerCarX = 0;
    let playerCarY = 0;
    let playerHeading = 0;
    let found = false;
    for (let idx = 0; idx < network.length && !found; idx += 1) {
      const sp = network[idx]!;
      if (sp.totalLength < 28) continue;
      for (const sample of sp.samples) {
        if (sample.s < 12 || sample.s > sp.totalLength - 12) continue;
        if (Math.abs(sample.curvature) > 0.02) continue;
        const rx = -sample.ty;
        const ry = sample.tx;
        const px = sample.x + rx * 1.15;
        const py = sample.y + ry * 1.15;
        if (
          world.getTile(Math.round(px), Math.round(py)) === 'road' &&
          world.getTile(Math.round(sample.x - rx * 1.0), Math.round(sample.y - ry * 1.0)) === 'road'
        ) {
          splineIdx = idx;
          startS = sample.s - 10;
          playerCarX = px;
          playerCarY = py;
          playerHeading = Math.atan2(sample.ty, sample.tx);
          found = true;
          break;
        }
      }
    }
    expect(found).toBe(true);

    // Find a deterministic seedRoll that spawns a delivery_truck (index 6 in TRAFFIC_VEHICLE_KINDS)
    const traffic = new TrafficManager('pr11b-truck-clearance');
    let truckId: string | null = null;
    for (let k = 0; k < 20; k += 1) {
      const roll = k << 4;
      const candidateTraffic = new TrafficManager('pr11b-truck-clearance');
      const id = candidateTraffic.spawnVehicleOnSpline(
        splineIdx,
        1,
        startS,
        [],
        12,
        { kind: 'clear', intensity: 0, nextChangeMinute: 999 },
        roll,
        5.0,
      );
      const snap = candidateTraffic.getSnapshots()[0];
      if (snap && snap.kind === 'delivery_truck' && id) {
        traffic.spawnVehicleOnSpline(
          splineIdx,
          1,
          startS,
          [],
          12,
          { kind: 'clear', intensity: 0, nextChangeMinute: 999 },
          roll,
          5.0,
        );
        truckId = id;
        break;
      }
    }
    expect(truckId).toBeTruthy();

    let minSpeedWhileApproaching = Infinity;
    let minClearance = Infinity;
    for (let i = 0; i < 160; i += 1) {
      traffic.step(world, 0.05, {
        elapsedMinutes: 720 + i * 0.03,
        hour: 12,
        weather: { kind: 'clear', intensity: 0, nextChangeMinute: 999 },
        playerX: playerCarX + 20,
        playerY: playerCarY + 20,
        playerInCar: false,
        carX: playerCarX,
        carY: playerCarY,
        carHeading: playerHeading,
        carSpeed: 0,
        carTierId: 'compact_sedan',
        pedestrians: [],
        residents: [],
      });
      const truck = traffic.getSnapshots().find((v) => v.id === truckId);
      if (!truck) break;
      const distToCar = Math.hypot(truck.x - playerCarX, truck.y - playerCarY);
      if (distToCar < 7.5 && truck.speed < minSpeedWhileApproaching) {
        minSpeedWhileApproaching = truck.speed;
      }
      const gap = capsuleHullClearance(
        truck.x,
        truck.y,
        truck.heading,
        truck.kind,
        playerCarX,
        playerCarY,
        playerHeading,
        'compact_sedan',
      );
      if (gap < minClearance) {
        minClearance = gap;
      }
    }

    expect(minSpeedWhileApproaching).toBeLessThanOrEqual(WIDE_PASS_MAX_SPEED + 0.35);
    expect(minClearance).toBeGreaterThanOrEqual(0.25);

    // Direct separation helper guard against an overlapping stationary player car
    const overlappingTruck = {
      kind: 'delivery_truck' as const,
      x: playerCarX + 0.4,
      y: playerCarY + 0.1,
      heading: playerHeading,
      speed: 3.0,
      bypassOffset: 0,
      brakeLightsOn: false,
    };
    separateTrafficFromParkedPlayerCar(
      [overlappingTruck],
      playerCarX,
      playerCarY,
      playerHeading,
      0,
      'compact_sedan',
    );
    expect(
      capsuleHullClearance(
        overlappingTruck.x,
        overlappingTruck.y,
        overlappingTruck.heading,
        overlappingTruck.kind,
        playerCarX,
        playerCarY,
        playerHeading,
        'compact_sedan',
      ),
    ).toBeGreaterThanOrEqual(0.03);
    expect(overlappingTruck.speed).toBeLessThan(1.0);
    expect(overlappingTruck.brakeLightsOn).toBe(true);
  });

  it('gives Mercado da Esquina delivery_truck clean margins inside its lot with no cramped sedan', () => {
    const world = new WorldMap('pr11b-mercado');
    const fixed = world.getFixedWorldData();
    const lotTrucks = fixed.parkedVehicles.filter(
      (pv) => pv.tx >= 20 && pv.tx <= 22 && pv.ty >= 5 && pv.ty <= 8,
    );
    expect(lotTrucks).toHaveLength(1);
    const truck = lotTrucks[0]!;
    expect(truck.kind).toBe('delivery_truck');
    expect(truck.tx).toBe(21);
    expect(truck.ty).toBe(6);

    const dims = getVehicleDimensions('delivery_truck');
    const halfLen = dims.axleOffset + dims.radius;
    // Fully inside lot [minTy-0.5, maxTy+0.5] = [4.5, 8.5] and well clear of MERCADO (19.5) / PADARIA (23.5)
    expect(truck.ty - halfLen).toBeGreaterThanOrEqual(4.5);
    expect(truck.ty + halfLen).toBeLessThanOrEqual(8.5);
    expect(truck.tx - dims.radius - 19.5).toBeGreaterThanOrEqual(0.9);
    expect(23.5 - (truck.tx + dims.radius)).toBeGreaterThanOrEqual(1.9);
  });

  it('fires deterministic curb-hop pitch/roll/skid bump with zero hull damage below 8.0 tiles/s', () => {
    const world = new WorldMap('pr11b-curb');
    // Find a road tile cardinally south of a sidewalk tile so moving -Y (heading = -PI/2) hops the curb
    let startX = 0;
    let startY = 0;
    let found = false;
    for (let ty = 8; ty < 40 && !found; ty += 1) {
      for (let tx = 8; tx < 40 && !found; tx += 1) {
        if (world.getTile(tx, ty) === 'road' && world.getTile(tx, ty - 1) === 'sidewalk') {
          startX = tx;
          startY = ty - 0.35;
          found = true;
        }
      }
    }
    expect(found).toBe(true);

    const car = createDefaultCarState(startX, startY, -Math.PI / 2, true, 'road');
    car.speed = 3.2;
    const res = stepVehiclePhysics(car, 0.12, {
      world,
      weather: { kind: 'clear', intensity: 0, nextChangeMinute: 999 },
      hasFuel: true,
      carHealth: 100,
      input: { throttle: 0.4, brake: 0, steer: 0, handbrake: false },
    });

    expect(car.surface).toBe('sidewalk');
    expect(res.curbBumpSpeed).toBeGreaterThan(1.8);
    expect(Math.abs(car.pitch)).toBeGreaterThan(0.05);
    expect(Math.abs(car.roll)).toBeGreaterThan(0.03);
    expect(Math.abs(car.lateralVelocity)).toBeGreaterThan(0.05);
    expect(car.skidIntensity ?? 0).toBeGreaterThan(0.25);

    // Below 1.8 tiles/s should NOT trigger a curb bump
    const slowCar = createDefaultCarState(startX, startY, -Math.PI / 2, true, 'road');
    slowCar.speed = 1.2;
    const slowRes = stepVehiclePhysics(slowCar, 0.25, {
      world,
      weather: { kind: 'clear', intensity: 0, nextChangeMinute: 999 },
      hasFuel: true,
      carHealth: 100,
      input: { throttle: 0.15, brake: 0, steer: 0, handbrake: false },
    });
    expect(slowRes.curbBumpSpeed).toBeUndefined();
  });

  it('drops delivery integrity on hard curb hops (> 4.5 tiles/s), keeps zero hull damage < 8.0, and preserves SAVE_SCHEMA_VERSION = 1', () => {
    expect(SAVE_SCHEMA_VERSION).toBe(1);

    const runScenario = (fragile: boolean) => {
      const engine = new GameEngine({ seed: 'pr11b-cargo-jolt', enableRandomEvents: false });
      const world = engine.world;
      let roadX = 6;
      let roadY = 12;
      let found = false;
      for (let ty = 8; ty < 40 && !found; ty += 1) {
        for (let tx = 8; tx < 40 && !found; tx += 1) {
          if (world.getTile(tx, ty) === 'road' && world.getTile(tx, ty - 1) === 'sidewalk') {
            // Confirm no blocking prop directly at destination sidewalk tile
            if (world.isWalkable(tx, ty - 1)) {
              roadX = tx;
              roadY = ty - 0.3;
              found = true;
            }
          }
        }
      }
      expect(found).toBe(true);

      const s = (engine as unknown as { s: Record<string, unknown> }).s;
      const car = s.car as {
        x: number;
        y: number;
        tileX: number;
        tileY: number;
        heading: number;
        speed: number;
        inCar: boolean;
        surface: 'road' | 'sidewalk';
        controlMode: 'manual' | 'autopilot';
      };
      car.x = roadX;
      car.y = roadY;
      car.tileX = Math.round(roadX);
      car.tileY = Math.round(roadY);
      car.heading = -Math.PI / 2;
      car.speed = 5.5;
      car.inCar = true;
      car.surface = 'road';
      car.controlMode = 'manual';
      s.carHealth = 100;
      s.activeDelivery = {
        id: 'del-test',
        day: 1,
        title: 'Vila Aurora → Porto Sol',
        cargoLabel: 'Carga Teste',
        fromBuildingId: 'market_building:16,4',
        fromName: 'Mercado',
        fromCityId: 'vila_aurora',
        fromCityName: 'Vila Aurora',
        toBuildingId: 'work_building:241,25',
        toName: 'Trabalho',
        toCityId: 'porto_sol',
        toCityName: 'Porto Sol',
        toDoorTx: 241,
        toDoorTy: 25,
        distanceTiles: 200,
        payout: 70,
        fragile,
        fragileBonus: 18,
        acceptedAtCarHealth: 100,
        damagedDuringTrip: false,
        pickedUp: true,
        cargoIntegrity: 100,
      };
      engine.setVehicleControls({ throttle: 0.5, brake: 0, steer: 0, handbrake: false });
      engine.step(0.12);

      const snap = engine.getSnapshot();
      const serialized = engine.serialize();
      return { snap, serialized };
    };

    const fragileRes = runScenario(true);
    const stdRes = runScenario(false);

    expect(fragileRes.snap.car.curbBumpSpeed).toBeGreaterThan(4.5);
    expect(fragileRes.snap.car.curbBumpSeq).toBe(1);
    expect(fragileRes.snap.carHealth).toBe(100);
    expect(fragileRes.snap.activeDelivery?.cargoIntegrity).toBeCloseTo(98.5, 5);
    expect(fragileRes.snap.lastCargoJolt).toEqual({
      loss: 1.5,
      integrity: 98.5,
      seq: 1,
    });

    expect(stdRes.snap.activeDelivery?.cargoIntegrity).toBeCloseTo(99.5, 5);
    expect(stdRes.snap.lastCargoJolt).toEqual({
      loss: 0.5,
      integrity: 99.5,
      seq: 1,
    });

    // Save schema stays v1 and zero transient curb/cargo fields leak into persisted save
    expect(fragileRes.serialized.schemaVersion).toBe(1);
    const savedRaw = fragileRes.serialized as unknown as Record<string, unknown>;
    expect('lastCargoJolt' in savedRaw).toBe(false);
    expect('curbBumpSpeed' in savedRaw).toBe(false);
    expect('curbBumpSeq' in savedRaw).toBe(false);
  });
});
