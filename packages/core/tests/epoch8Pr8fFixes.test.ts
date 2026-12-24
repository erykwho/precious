import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  TrafficManager,
  WorldMap,
  generateDeliveryContracts,
  getCarDamageZoneLabel,
  getFixedWorld,
  getParkedVehicleCollider,
  getRoadLaneNetwork,
  getVehicleDimensions,
  type CarDamageZone,
} from '../src/index.js';

function capsulesOverlap(
  ax: number,
  ay: number,
  ah: number,
  aKind: 'delivery_truck' | 'van' | 'sedan' | 'pickup' | 'taxi',
  bx: number,
  by: number,
  bh: number,
  bKind: 'delivery_truck' | 'van' | 'sedan' | 'pickup' | 'taxi',
): boolean {
  const dimsA = getVehicleDimensions(aKind);
  const dimsB = getVehicleDimensions(bKind);
  const aCos = Math.cos(ah);
  const aSin = Math.sin(ah);
  const bCos = Math.cos(bh);
  const bSin = Math.sin(bh);
  const minDist = dimsA.radius + dimsB.radius - 0.02;
  const aPts = [
    [ax + aCos * dimsA.axleOffset, ay + aSin * dimsA.axleOffset],
    [ax - aCos * dimsA.axleOffset, ay - aSin * dimsA.axleOffset],
  ] as const;
  const bPts = [
    [bx + bCos * dimsB.axleOffset, by + bSin * dimsB.axleOffset],
    [bx - bCos * dimsB.axleOffset, by - bSin * dimsB.axleOffset],
  ] as const;
  for (const [x1, y1] of aPts) {
    for (const [x2, y2] of bPts) {
      if (Math.hypot(x1 - x2, y1 - y2) < minDist) {
        return true;
      }
    }
  }
  return false;
}

describe('Epoch 8 PR 8F — Traffic parked clearance, delivery variety & Pt-BR damage zone labels', () => {
  it('prevents moving traffic vehicles (including box trucks) from overlapping curb-parked vehicle capsules', () => {
    const world = new WorldMap('pr8f-traffic-parked');
    const fixed = world.getFixedWorldData();
    const network = getRoadLaneNetwork();
    expect(fixed.parkedVehicles.length).toBeGreaterThan(0);

    // Find a parked vehicle near a road spline so we can drive traffic directly past it
    let targetPv = fixed.parkedVehicles[0]!;
    let targetSplineIdx = 0;
    let targetS = 8;
    let targetDir: 1 | -1 = 1;
    let found = false;
    for (const pv of fixed.parkedVehicles) {
      for (let spIdx = 0; spIdx < network.length && !found; spIdx += 1) {
        const sp = network[spIdx]!;
        for (const s of sp.samples) {
          const d = Math.hypot(s.x - pv.tx, s.y - pv.ty);
          if (d < 2.2 && s.s > 8 && s.s < sp.totalLength - 8) {
            targetPv = pv;
            targetSplineIdx = spIdx;
            targetS = Math.max(2, s.s - 6);
            targetDir = 1;
            found = true;
            break;
          }
        }
      }
      if (found) break;
    }
    expect(found).toBe(true);

    const traffic = new TrafficManager('pr8f-truck-sedan');
    // Force spawn with delivery_truck seed or step several vehicles down the spline past parked vehicle
    for (let k = 0; k < 6; k += 1) {
      traffic.spawnVehicleOnSpline(
        targetSplineIdx,
        targetDir,
        Math.max(1, targetS - k * 2.5),
        [],
        12,
        { kind: 'clear', intensity: 0, nextChangeMinute: 999 },
        k * 16 + 6 * 16,
        4.5,
      );
    }

    const parkedCap = getParkedVehicleCollider(targetPv);
    const pvHeading = Math.atan2(parkedCap.ay - parkedCap.by, parkedCap.ax - parkedCap.bx);

    for (let stepIdx = 0; stepIdx < 160; stepIdx += 1) {
      traffic.step(world, 0.05, {
        elapsedMinutes: 600 + stepIdx * 0.03,
        hour: 12,
        weather: { kind: 'clear', intensity: 0, nextChangeMinute: 999 },
        playerX: targetPv.tx + 25,
        playerY: targetPv.ty + 25,
        playerInCar: false,
        carX: 6,
        carY: 12,
        carHeading: 0,
        carSpeed: 0,
        pedestrians: [],
        residents: [],
      });
      for (const snap of traffic.getSnapshots()) {
        for (const pv of fixed.parkedVehicles) {
          if (Math.hypot(snap.x - pv.tx, snap.y - pv.ty) > 4.0) continue;
          const cap = getParkedVehicleCollider(pv);
          const pH = Math.atan2(cap.ay - cap.by, cap.ax - cap.bx);
          expect(
            capsulesOverlap(snap.x, snap.y, snap.heading, snap.kind, pv.tx, pv.ty, pH, pv.kind),
          ).toBe(false);
        }
      }
    }

    // Sanity check our helper used targetPv cleanly
    expect(Number.isFinite(pvHeading)).toBe(true);
  });

  it('generates 3 distinct delivery cargoes, destination buildings, and varied payouts with consistent city metadata', () => {
    const fixed = getFixedWorld();
    const byId = new Map(fixed.buildings.map((b) => [b.id, b]));
    const cityLabels: Record<string, string> = {
      vila_aurora: 'Vila Aurora',
      porto_sol: 'Porto Sol',
      serra_verde: 'Serra Verde',
    };

    for (const seed of ['e8f-alpha', 'e8f-beta', 'vida-aurora']) {
      const contracts = generateDeliveryContracts(seed, 1);
      expect(contracts).toHaveLength(3);
      const cargos = new Set(contracts.map((c) => c.cargoLabel));
      const dests = new Set(contracts.map((c) => c.toBuildingId));
      const payouts = new Set(contracts.map((c) => c.payout));
      expect(cargos.size).toBe(3);
      expect(dests.size).toBe(3);
      expect(payouts.size).toBe(3);

      for (const c of contracts) {
        const fromB = byId.get(c.fromBuildingId);
        const toB = byId.get(c.toBuildingId);
        expect(fromB).toBeTruthy();
        expect(toB).toBeTruthy();
        expect(c.fromCityId).toBe(fromB!.cityId);
        expect(c.toCityId).toBe(toB!.cityId);
        expect(c.fromCityName).toBe(cityLabels[fromB!.cityId!]);
        expect(c.toCityName).toBe(cityLabels[toB!.cityId!]);
        expect(c.title).toBe(`${c.fromCityName} → ${c.toCityName}`);
        expect(c.payout).toBeGreaterThanOrEqual(40);
        expect(c.payout).toBeLessThanOrEqual(90);
      }
    }
  });

  it('translates all 6 CarDamageZone values to Pt-BR and emits translated crash toast logs', () => {
    const expected: Record<CarDamageZone, string> = {
      front: 'frente',
      rear: 'traseira',
      left: 'lateral esquerda',
      right: 'lateral direita',
      engine: 'motor',
      windshield: 'para-brisa',
    };
    for (const [zone, label] of Object.entries(expected) as Array<[CarDamageZone, string]>) {
      expect(getCarDamageZoneLabel(zone)).toBe(label);
    }

    // Drive player car into a wall/prop and verify crash log never leaks raw English zone token
    const engine = new GameEngine({ seed: 'pr8f-crash-ptbr', enableRandomEvents: false });
    const base = engine.serialize();
    const crashed = GameEngine.deserialize({
      ...base,
      carInCar: true,
      carX: 6,
      carY: 11.4,
      carHeading: -Math.PI / 2, // pointing north straight toward player_home wall
      tileX: 6,
      tileY: 11,
      playerX: 6,
      playerY: 11.4,
    });
    crashed.setSpeed(1);
    crashed.setVehicleControls({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    for (let i = 0; i < 40; i += 1) {
      crashed.step(0.05);
    }
    const logs = crashed.getSnapshot().logs.map((l) => l.message);
    for (const msg of logs) {
      expect(msg).not.toMatch(/\((front|rear|left|right|engine|windshield)\)/);
    }
  });
});
