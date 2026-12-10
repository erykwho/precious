import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  WeatherState,
  WorldMap,
  createDefaultCarState,
  getVehicleTraction,
  isVehicleBlockedTile,
  sanitizeVehicleInput,
  stepVehiclePhysics,
} from '../src/index.js';

const DRY_CLEAR: WeatherState = { kind: 'clear', intensity: 0, nextChangeMinute: 500 };
const RAIN_WEATHER: WeatherState = { kind: 'rain', intensity: 0.8, nextChangeMinute: 500 };
const STORM_WEATHER: WeatherState = { kind: 'storm', intensity: 1.0, nextChangeMinute: 500 };

describe('Multi-DOF Vehicle Physics (INV-BIZ-12)', () => {
  it('accelerates, steers smoothly in 360 degrees via Ackermann model, and updates suspension & wheel spin', () => {
    const world = new WorldMap('veh-ackermann');
    const car = createDefaultCarState(10, 12, 0, true, 'road');

    // Accelerate along open avenue first, then initiate a smooth curve
    for (let i = 0; i < 14; i += 1) {
      stepVehiclePhysics(car, 0.05, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
      });
    }
    for (let i = 0; i < 10; i += 1) {
      stepVehiclePhysics(car, 0.05, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 1, brake: 0, steer: 0.45, handbrake: false },
      });
    }

    expect(car.speed).toBeGreaterThan(4);
    expect(car.steeringAngle).toBeGreaterThan(0.1);
    expect(car.heading).not.toBe(0);
    expect(Math.hypot(car.vx, car.vy)).toBeGreaterThan(4);
    expect(car.wheelSpinPhase).toBeGreaterThanOrEqual(0);
    expect(car.wheelSpinPhase).toBeLessThan(Math.PI * 2);
    expect(Math.abs(car.roll)).toBeGreaterThan(0.05);
  });

  it('engages brakes with brake lights, then shifts into reverse gear with reverse lights when speed <= 0.15', () => {
    const world = new WorldMap('veh-reverse');
    const car = createDefaultCarState(6, 12, 0, true, 'road');

    // Accelerate forward first
    for (let i = 0; i < 20; i += 1) {
      stepVehiclePhysics(car, 0.05, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
      });
    }
    expect(car.speed).toBeGreaterThan(3);

    // Apply brakes -> brake lights on, negative pitch (nose dive)
    stepVehiclePhysics(car, 0.1, {
      world,
      weather: DRY_CLEAR,
      hasFuel: true,
      input: { throttle: 0, brake: 1, steer: 0, handbrake: false },
    });
    expect(car.brakeLightsOn).toBe(true);
    expect(car.pitch).toBeLessThan(0);

    // Keep holding brake until stopped and reversing
    for (let i = 0; i < 30; i += 1) {
      stepVehiclePhysics(car, 0.05, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 0, brake: 1, steer: 0, handbrake: false },
      });
    }
    expect(car.speed).toBeLessThan(-1.5);
    expect(car.reverseLightsOn).toBe(true);
    expect(car.brakeLightsOn).toBe(false);
  });

  it('applies surface x weather traction matrix and handbrake lateral drift slip', () => {
    const dryRoad = getVehicleTraction('road', DRY_CLEAR);
    const rainRoad = getVehicleTraction('road', RAIN_WEATHER);
    const stormRoad = getVehicleTraction('road', STORM_WEATHER);
    const dryGrass = getVehicleTraction('grass', DRY_CLEAR);
    const stormGrass = getVehicleTraction('grass', STORM_WEATHER);

    expect(dryRoad.lateralGrip).toBeGreaterThan(rainRoad.lateralGrip);
    expect(rainRoad.lateralGrip).toBeGreaterThan(stormRoad.lateralGrip);
    expect(dryRoad.lateralGrip).toBeGreaterThan(dryGrass.lateralGrip);
    expect(dryGrass.lateralGrip).toBeGreaterThan(stormGrass.lateralGrip);
    expect(dryRoad.maxSpeedMult).toBeGreaterThan(dryGrass.maxSpeedMult);

    // Handbrake while turning produces higher lateral slip than normal grip
    const world = new WorldMap('veh-drift');
    const normalCar = createDefaultCarState(14, 12, 0, true, 'road');
    const driftCar = createDefaultCarState(14, 12, 0, true, 'road');

    for (let i = 0; i < 25; i += 1) {
      stepVehiclePhysics(normalCar, 0.05, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
      });
      stepVehiclePhysics(driftCar, 0.05, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
      });
    }

    for (let i = 0; i < 6; i += 1) {
      stepVehiclePhysics(normalCar, 0.05, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 0.4, brake: 0, steer: 1, handbrake: false },
      });
      stepVehiclePhysics(driftCar, 0.05, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 0.4, brake: 0, steer: 1, handbrake: true },
      });
    }

    expect(Math.abs(driftCar.lateralVelocity)).toBeGreaterThan(Math.abs(normalCar.lateralVelocity));
  });

  it('produces nearly identical trajectories for dt=0.25s vs dt=1/60s via fixed substeps', () => {
    const world = new WorldMap('veh-substep-det');
    const coarse = createDefaultCarState(8, 12, 0, true, 'road');
    const fine = createDefaultCarState(8, 12, 0, true, 'road');
    const input = { throttle: 0.9, brake: 0, steer: 0.25, handbrake: false };

    // 1.0 second total
    for (let i = 0; i < 4; i += 1) {
      stepVehiclePhysics(coarse, 0.25, { world, weather: DRY_CLEAR, hasFuel: true, input });
    }
    for (let i = 0; i < 60; i += 1) {
      stepVehiclePhysics(fine, 1 / 60, { world, weather: DRY_CLEAR, hasFuel: true, input });
    }

    expect(Math.hypot(coarse.x - fine.x, coarse.y - fine.y)).toBeLessThan(0.05);
    expect(Math.abs(coarse.heading - fine.heading)).toBeLessThan(0.02);
    expect(Math.abs(coarse.speed - fine.speed)).toBeLessThan(0.05);
  });

  it('scrapes and slides smoothly along obstacles without entering blocked tiles or leaving world bounds', () => {
    const world = new WorldMap('veh-collision');
    // Place car on road at (6, 12) and drive diagonally toward north buildings/edge
    const car = createDefaultCarState(6, 12, -Math.PI / 4, true, 'road');

    let collidedAny = false;
    for (let i = 0; i < 60; i += 1) {
      const res = stepVehiclePhysics(car, 0.05, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
      });
      if (res.collided) {
        collidedAny = true;
      }
      expect(car.tileX).toBeGreaterThanOrEqual(0);
      expect(car.tileX).toBeLessThan(96);
      expect(car.tileY).toBeGreaterThanOrEqual(0);
      expect(car.tileY).toBeLessThan(96);
      expect(isVehicleBlockedTile(world, car.tileX, car.tileY)).toBe(false);
    }
    expect(collidedAny).toBe(true);
  });

  it('coasts to a stop when out of fuel and sanitizes NaN/Infinity inputs', () => {
    const sanitized = sanitizeVehicleInput({
      throttle: Number.NaN,
      brake: Infinity,
      steer: -Infinity,
      handbrake: false,
    });
    expect(sanitized.throttle).toBe(0);
    expect(sanitized.brake).toBe(0);
    expect(sanitized.steer).toBe(0);

    const engine = new GameEngine({ seed: 'veh-fuel-test', enableRandomEvents: false });
    expect(engine.enterCar()).toBe(true);

    // Accelerate manually via setVehicleControls
    engine.setVehicleControls({ throttle: 1, brake: 0, steer: 0.1, handbrake: false });
    for (let i = 0; i < 15; i += 1) {
      engine.step(0.1);
    }
    expect(engine.getSnapshot().car.controlMode).toBe('manual');
    expect(engine.getSnapshot().car.speed).toBeGreaterThan(2);

    // Sanitize extreme/NaN control inputs via GameEngine
    engine.setVehicleControls({ throttle: Number.NaN, brake: Infinity, steer: Number.NaN });
    engine.step(0.1);
    const afterNan = engine.getSnapshot().car;
    expect(Number.isFinite(afterNan.x)).toBe(true);
    expect(Number.isFinite(afterNan.y)).toBe(true);
    expect(Number.isFinite(afterNan.heading)).toBe(true);
    expect(Number.isFinite(afterNan.speed)).toBe(true);

    // Simulate out-of-fuel via deserialize with carFuel = 0
    const saved = engine.serialize();
    saved.carFuel = 0;
    const emptyFuelEngine = GameEngine.deserialize(saved, { enableRandomEvents: false });
    emptyFuelEngine.setVehicleControls({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    for (let i = 0; i < 10; i += 1) {
      emptyFuelEngine.step(0.1);
    }
    expect(emptyFuelEngine.getSnapshot().car.speed).toBe(0);
  });

  it('freezes vehicle physics when speed === 0 and preserves carHeading across save/load', () => {
    const engine = new GameEngine({ seed: 'veh-save-freeze', enableRandomEvents: false });
    engine.enterCar();
    engine.setVehicleControls({ throttle: 1, steer: 0.5 });
    for (let i = 0; i < 15; i += 1) {
      engine.step(0.1);
    }

    const beforePause = engine.getSnapshot().car;
    expect(beforePause.heading).not.toBe(0);

    engine.setSpeed(0);
    for (let i = 0; i < 10; i += 1) {
      engine.step(0.2);
    }
    const afterPause = engine.getSnapshot().car;
    expect(afterPause.x).toBe(beforePause.x);
    expect(afterPause.y).toBe(beforePause.y);
    expect(afterPause.heading).toBe(beforePause.heading);
    expect(afterPause.speed).toBe(beforePause.speed);

    // Save/load preserves carHeading & resets velocity cleanly
    const saved = engine.serialize();
    const restored = GameEngine.deserialize(saved, { enableRandomEvents: false });
    const restoredCar = restored.getSnapshot().car;
    expect(restoredCar.heading).toBeCloseTo(beforePause.heading, 4);
    expect(restoredCar.speed).toBe(0);
  });
});
