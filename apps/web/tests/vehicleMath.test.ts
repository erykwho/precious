import { describe, expect, it } from 'vitest';
import type { CarState, CardinalFacing, ParkedVehicleKind } from '@precious/core';
import {
  VEHICLE_EFFECTS_POOL_SIZE,
  VEHICLE_SPECS,
  cardinalFacingToHeading,
  computeFaceShade,
  computeIdleVibrationZ,
  computeWheelTransforms,
  createVehicleBasis,
  createVehicleEffectsState,
  getPlayerCarLightAnchors,
  getVehicleFootprintCorners,
  projectLocal3D,
  resetVehicleEffectsState,
  sortFacesBackToFront,
  stepVehicleEffects,
} from '../src/engine/vehicleMath';

function makeCar(overrides: Partial<CarState> = {}): CarState {
  return {
    x: 6.5,
    y: 12.5,
    tileX: 6,
    tileY: 12,
    facingDir: 'SE',
    inCar: true,
    heading: 0,
    steeringAngle: 0,
    speed: 0,
    lateralVelocity: 0,
    angularVelocity: 0,
    vx: 0,
    vy: 0,
    pitch: 0,
    roll: 0,
    brakeLightsOn: false,
    reverseLightsOn: false,
    wheelSpinPhase: 0,
    surface: 'road',
    controlMode: 'manual',
    headlightsOn: false,
    hornTimer: 0,
    ...overrides,
  };
}

describe('vehicleMath — 360° 3D projection, wheels, archetypes & deterministic particles', () => {
  it('maps all 4 CardinalFacing values to exact tile-space headings', () => {
    expect(cardinalFacingToHeading('E')).toBeCloseTo(0, 6);
    expect(cardinalFacingToHeading('S')).toBeCloseTo(Math.PI / 2, 6);
    expect(cardinalFacingToHeading('W')).toBeCloseTo(Math.PI, 6);
    expect(cardinalFacingToHeading('N')).toBeCloseTo(-Math.PI / 2, 6);
  });

  it('produces zero NaN/Infinity across 360° heading × steering × pitch × roll × wheelSpin sweep', () => {
    const spec = VEHICLE_SPECS.player_sedan;
    const steers = [-0.62, 0, 0.62];
    const pitches = [-1, 0, 1];
    const rolls = [-1, 0, 1];

    for (let deg = 0; deg < 360; deg += 5) {
      const heading = (deg * Math.PI) / 180;
      const basis = createVehicleBasis(heading);
      for (const steer of steers) {
        for (const pitch of pitches) {
          for (const roll of rolls) {
            const p = projectLocal3D(basis, spec.halfL, spec.halfW, spec.roofZ, pitch, roll, spec.halfL, spec.halfW, 0.2);
            expect(Number.isFinite(p[0])).toBe(true);
            expect(Number.isFinite(p[1])).toBe(true);
            const shade = computeFaceShade(basis, 1, 0, 0.2);
            expect(Number.isFinite(shade)).toBe(true);
            expect(shade).toBeGreaterThanOrEqual(0.62);
            expect(shade).toBeLessThanOrEqual(1.24);
          }
        }
        const wheels = computeWheelTransforms(basis, spec, steer, deg * 0.1, 0.3, -0.2);
        for (const w of wheels) {
          expect(Number.isFinite(w.screenX)).toBe(true);
          expect(Number.isFinite(w.screenY)).toBe(true);
          expect(Number.isFinite(w.wheelHeading)).toBe(true);
          expect(Number.isFinite(w.spinPhase)).toBe(true);
        }
      }
    }

    // Malformed NaN / Infinity resilience
    const badBasis = createVehicleBasis(Number.NaN);
    const badPt = projectLocal3D(badBasis, Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, Number.NaN, Number.NaN, 20, 9, Number.NaN);
    expect(Number.isFinite(badPt[0])).toBe(true);
    expect(Number.isFinite(badPt[1])).toBe(true);
  });

  it('computes 4 distinct wheels where front wheels steer and rear wheels stay aligned to heading', () => {
    const spec = VEHICLE_SPECS.player_sedan;
    const heading = 0.4;
    const basis = createVehicleBasis(heading);

    const straight = computeWheelTransforms(basis, spec, 0, 0.2, 0, 0);
    const turned = computeWheelTransforms(basis, spec, 0.55, 1.4, 0, 0);

    // All 4 wheels have distinct centers
    for (let i = 0; i < 4; i += 1) {
      for (let j = i + 1; j < 4; j += 1) {
        const a = straight[i]!;
        const b = straight[j]!;
        expect(Math.hypot(a.screenX - b.screenX, a.screenY - b.screenY)).toBeGreaterThan(5);
      }
    }

    // Front wheels (FL=0, FR=1) rotate by steeringAngle; rear wheels (RL=2, RR=3) remain at heading
    expect(turned[0].wheelHeading).toBeCloseTo(heading + 0.55, 6);
    expect(turned[1].wheelHeading).toBeCloseTo(heading + 0.55, 6);
    expect(turned[2].wheelHeading).toBeCloseTo(heading, 6);
    expect(turned[3].wheelHeading).toBeCloseTo(heading, 6);

    // Changing wheelSpinPhase updates spinPhase without moving hub centers
    expect(turned[0].spinPhase).not.toBeCloseTo(straight[0].spinPhase, 4);
    expect(turned[0].screenX).toBeCloseTo(straight[0].screenX, 6);
    expect(turned[0].screenY).toBeCloseTo(straight[0].screenY, 6);
  });

  it('sorts faces deterministically back-to-front even at exact tie angles', () => {
    const faces = [
      { id: 'c', depthY: 5, tieBreaker: 3 },
      { id: 'a', depthY: 5, tieBreaker: 1 },
      { id: 'd', depthY: -2, tieBreaker: 4 },
      { id: 'b', depthY: 5, tieBreaker: 2 },
    ];
    sortFacesBackToFront(faces);
    expect(faces.map((f) => f.id)).toEqual(['d', 'a', 'b', 'c']);
  });

  it('supports all 5 parked vehicle archetypes across all 4 cardinal facings with distinct specs', () => {
    const kinds: ParkedVehicleKind[] = ['sedan', 'van', 'pickup', 'taxi', 'delivery_truck'];
    const facings: CardinalFacing[] = ['N', 'E', 'S', 'W'];

    expect(VEHICLE_SPECS.delivery_truck.hasCargoBox).toBe(true);
    expect(VEHICLE_SPECS.delivery_truck.roofZ).toBeGreaterThan(VEHICLE_SPECS.sedan.roofZ);
    expect(VEHICLE_SPECS.pickup.hasCargoBed).toBe(true);
    expect(VEHICLE_SPECS.taxi.hasTaxiSign).toBe(true);
    expect(VEHICLE_SPECS.van.hasVanWindowStrip).toBe(true);

    for (const kind of kinds) {
      for (const facing of facings) {
        const heading = cardinalFacingToHeading(facing);
        const corners = getVehicleFootprintCorners(100, 200, heading, kind);
        expect(corners).toHaveLength(8);
        for (const v of corners) {
          expect(Number.isFinite(v)).toBe(true);
        }
      }
    }
  });

  it('aligns player car light anchors continuously across 360°', () => {
    for (let deg = 0; deg < 360; deg += 15) {
      const heading = (deg * Math.PI) / 180;
      const car = makeCar({ heading, pitch: 0.25, roll: -0.25 });
      const anchors = getPlayerCarLightAnchors(car, 120, 80, 0.15);
      expect(Number.isFinite(anchors.beamAngle)).toBe(true);
      for (const pt of [
        anchors.headlights[0],
        anchors.headlights[1],
        anchors.taillights[0],
        anchors.taillights[1],
        anchors.reverseLights[0],
        anchors.reverseLights[1],
        anchors.tailpipe,
        anchors.frontRoad,
        anchors.rearRoad,
      ]) {
        expect(Number.isFinite(pt[0])).toBe(true);
        expect(Number.isFinite(pt[1])).toBe(true);
      }
    }
  });

  it('emits deterministic pooled particles and strictly freezes on pause (INV-SIM-01)', () => {
    const s1 = createVehicleEffectsState(12345);
    const s2 = createVehicleEffectsState(12345);
    const drivingCar = makeCar({
      inCar: true,
      speed: 5.5,
      lateralVelocity: 1.2,
      surface: 'grass',
      heading: 0.6,
    });

    for (let i = 0; i < 30; i += 1) {
      const stepInput = {
        car: drivingCar,
        carWorldX: 200 + i * 2,
        carWorldY: 100 + i,
        carFuel: 80,
        weatherKind: 'rain' as const,
        simSpeed: 1 as const,
        isAlive: true,
      };
      stepVehicleEffects(s1, stepInput, 1 / 30);
      stepVehicleEffects(s2, stepInput, 1 / 30);
    }

    // Determinism: bit-for-bit identical pool
    expect(s1.particles).toEqual(s2.particles);
    expect(s1.particles.length).toBe(VEHICLE_EFFECTS_POOL_SIZE);

    const activeBeforePause = s1.particles.filter((p) => p.active);
    expect(activeBeforePause.length).toBeGreaterThan(0);
    // Should have emitted multiple kinds (exhaust, dust, spray, drift)
    const kinds = new Set(activeBeforePause.map((p) => p.kind));
    expect(kinds.has('exhaust')).toBe(true);
    expect(kinds.has('dust')).toBe(true);
    expect(kinds.has('spray')).toBe(true);
    expect(kinds.has('drift')).toBe(true);

    // Snapshot before pause
    const frozenSnapshot = JSON.parse(JSON.stringify(s1));

    // Step 100 frames while paused (simSpeed === 0)
    for (let i = 0; i < 100; i += 1) {
      stepVehicleEffects(
        s1,
        {
          car: drivingCar,
          carWorldX: 260,
          carWorldY: 130,
          carFuel: 80,
          weatherKind: 'rain',
          simSpeed: 0,
          isAlive: true,
        },
        1 / 30,
      );
    }
    expect(s1).toEqual(frozenSnapshot);

    // Idle vibration also strictly returns 0 when paused
    expect(computeIdleVibrationZ(true, 0, 80, false, 1.23)).toBe(0);
    expect(computeIdleVibrationZ(true, 0, 80, true, 0.05)).not.toBe(0);

    // Reset clears all active particles cleanly
    resetVehicleEffectsState(s1);
    expect(s1.particles.every((p) => !p.active)).toBe(true);
  });
});
