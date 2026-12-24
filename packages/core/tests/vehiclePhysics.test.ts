import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  VEHICLE_MAX_FORWARD_SPEED,
  WeatherState,
  WorldMap,
  computeAutopilotInput,
  createDefaultCarState,
  deriveCarGearLabel,
  findCarPath,
  getFixedWorld,
  getStreetPropCollider,
  getVehicleDimensions,
  getVehicleTierDef,
  getVehicleTraction,
  isVehicleBlockedTile,
  resolveVehicleWorldCollision,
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

    // Y-down basis: turning right (steer: +1, speed > 0) slides OUTWARD toward left (-r => lateralVelocity < 0)
    // Handbrake reduces lateral grip (and speed), producing a significantly steeper outward drift slip angle!
    expect(normalCar.lateralVelocity).toBeLessThan(0);
    expect(driftCar.lateralVelocity).toBeLessThan(0);
    const normalSlipAngle = Math.abs(Math.atan2(normalCar.lateralVelocity, normalCar.speed));
    const driftSlipAngle = Math.abs(Math.atan2(driftCar.lateralVelocity, driftCar.speed));
    expect(driftSlipAngle).toBeGreaterThan(normalSlipAngle);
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

  it('reverses cleanly on grass x storm and park x storm for both manual (brake=1.0) and autopilot (brake=0.7) while preserving faster off-road coasting drag', () => {
    const world = new WorldMap('veh-offroad-reverse');

    // 1. Grass x storm: find an open grass strip with clearance behind it (west) and reverse
    let grassSpot: { tx: number; ty: number } | null = null;
    outerGrass: for (let y = 55; y < 120; y += 1) {
      for (let x = 50; x < 120; x += 1) {
        if (
          world.getTile(x, y) === 'grass' &&
          !isVehicleBlockedTile(world, x, y) &&
          !isVehicleBlockedTile(world, x - 1, y) &&
          !isVehicleBlockedTile(world, x - 2, y) &&
          !isVehicleBlockedTile(world, x - 3, y) &&
          !isVehicleBlockedTile(world, x + 1, y) &&
          !isVehicleBlockedTile(world, x, y - 1) &&
          !isVehicleBlockedTile(world, x, y + 1) &&
          !isVehicleBlockedTile(world, x - 1, y - 1) &&
          !isVehicleBlockedTile(world, x - 1, y + 1)
        ) {
          grassSpot = { tx: x, ty: y };
          break outerGrass;
        }
      }
    }
    expect(grassSpot).not.toBeNull();
    for (const brakeLevel of [1.0, 0.7]) {
      const car = createDefaultCarState(grassSpot!.tx, grassSpot!.ty, 0, true, 'grass');
      car.controlMode = 'manual';
      const stuckX = car.x;
      const stuckY = car.y;

      for (let i = 0; i < 120; i += 1) {
        stepVehiclePhysics(car, 1 / 60, {
          world,
          weather: STORM_WEATHER,
          hasFuel: true,
          input: { throttle: 0, brake: brakeLevel, steer: 0.5, handbrake: false },
        });
      }
      const disp = Math.hypot(car.x - stuckX, car.y - stuckY);
      expect(car.speed).toBeLessThan(-0.5);
      expect(disp).toBeGreaterThan(0.5);
    }

    // 2. Park x storm: find an open park tile with clearance behind it (west) and reverse
    let parkSpot: { tx: number; ty: number } | null = null;
    outer: for (let y = 2; y < 94; y += 1) {
      for (let x = 3; x < 94; x += 1) {
        if (
          world.getTile(x, y) === 'park' &&
          !isVehicleBlockedTile(world, x, y) &&
          !isVehicleBlockedTile(world, x - 1, y) &&
          !isVehicleBlockedTile(world, x - 2, y)
        ) {
          parkSpot = { tx: x, ty: y };
          break outer;
        }
      }
    }
    expect(parkSpot).not.toBeNull();

    for (const brakeLevel of [1.0, 0.7]) {
      const car = createDefaultCarState(parkSpot!.tx, parkSpot!.ty, 0, true, 'park');
      car.controlMode = 'manual';
      const startX = car.x;
      const startY = car.y;

      for (let i = 0; i < 120; i += 1) {
        stepVehiclePhysics(car, 1 / 60, {
          world,
          weather: STORM_WEATHER,
          hasFuel: true,
          input: { throttle: 0, brake: brakeLevel, steer: 0, handbrake: false },
        });
      }
      const disp = Math.hypot(car.x - startX, car.y - startY);
      expect(car.speed).toBeLessThan(-0.5);
      expect(disp).toBeGreaterThan(0.5);
    }

    // 3. Coasting off-road (grass) still decelerates faster than coasting on road
    const roadCar = createDefaultCarState(14, 12, 0, true, 'road');
    roadCar.speed = 4.0;
    const grassCar = createDefaultCarState(90, 10, 0, true, 'grass');
    grassCar.speed = 4.0;
    for (let i = 0; i < 20; i += 1) {
      stepVehiclePhysics(roadCar, 1 / 60, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 0, brake: 0, steer: 0, handbrake: false },
      });
      stepVehiclePhysics(grassCar, 1 / 60, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 0, brake: 0, steer: 0, handbrake: false },
      });
    }
    expect(grassCar.speed).toBeLessThan(roadCar.speed);
  });

  it('recovers smoothly via autopilot from off-road grass facing player_home without freezing', () => {
    const engine = new GameEngine({ seed: 'probe-offroad-recovery', enableRandomEvents: false });
    expect(engine.enterCar()).toBe(true);

    // Drive manually onto grass near (8, 9) facing player_home
    engine.setVehicleControls({ throttle: 0.8, brake: 0, steer: -0.9, handbrake: false });
    for (let i = 0; i < 45; i += 1) {
      engine.step(1 / 30);
    }

    const beforeGoal = engine.getSnapshot().car;
    expect(beforeGoal.surface).toBe('grass');
    const startDistToGoal = Math.hypot(40 - beforeGoal.x, 18 - beforeGoal.y);
    expect(engine.setTargetTile(40, 18)).toBe(true);

    for (let i = 0; i < 600; i += 1) {
      engine.step(1 / 30);
    }

    const afterGoal = engine.getSnapshot().car;
    const endDistToGoal = Math.hypot(40 - afterGoal.x, 18 - afterGoal.y);
    expect(endDistToGoal).toBeLessThan(startDistToGoal - 5);
  });

  it('finds a valid road path from deep off-road tiles > 6 tiles away from any road (e.g. (2, 2))', () => {
    const world = new WorldMap('veh-deep-offroad');
    expect(world.getTile(2, 2)).not.toBe('road');

    const path = findCarPath(
      (tx, ty) => world.getTile(tx, ty),
      new Set<string>(),
      { tx: 2, ty: 2 },
      { tx: 40, ty: 18 },
    );
    expect(path.length).toBeGreaterThan(10);
    for (const step of path) {
      expect(world.getTile(step.tx, step.ty)).toBe('road');
    }
  });

  it('ignores NaN and Infinity dtSeconds in GameEngine.step without poisoning clock or needs', () => {
    const engine = new GameEngine({ seed: 'veh-nan-step', enableRandomEvents: false });
    const before = engine.getSnapshot();

    engine.step(Number.NaN);
    engine.step(Infinity);
    engine.step(-Infinity);
    engine.step(-5);
    engine.step(0);

    const after = engine.getSnapshot();
    expect(Number.isFinite(after.clock.elapsedMinutes)).toBe(true);
    expect(after.clock.elapsedMinutes).toBe(before.clock.elapsedMinutes);
    expect(Number.isFinite(after.player.needs.health)).toBe(true);
    expect(Number.isFinite(after.player.needs.energy)).toBe(true);
    expect(Number.isFinite(after.player.needs.hunger)).toBe(true);
    expect(after.player.needs).toEqual(before.player.needs);
  });

  it('accelerates cleanly forward on open grass during autopilot U-turns (throttle=0.55) and manual partial throttle in storms while capping off-road top speed', () => {
    const world = new WorldMap('veh-offroad-forward');

    // 1. Open-grass autopilot U-turn (target behind car, unblocked ahead) in clear and storm weather
    let openGrassSpot: { tx: number; ty: number } | null = null;
    outerOpenGrass: for (let y = 10; y < 80; y += 1) {
      for (let x = 10; x < 90; x += 1) {
        if (world.getTile(x, y) !== 'grass') continue;
        let clear = true;
        for (let dy = -3; dy <= 3 && clear; dy += 1) {
          for (let dx = -3; dx <= 3; dx += 1) {
            if (isVehicleBlockedTile(world, x + dx, y + dy)) {
              clear = false;
              break;
            }
          }
        }
        if (clear) {
          const probePath = findCarPath(
            (tx, ty) => world.getTile(tx, ty),
            new Set<string>(),
            { tx: x, ty: y },
            { tx: 40, ty: 18 },
          );
          if (probePath.length > 5) {
            openGrassSpot = { tx: x, ty: y };
            break outerOpenGrass;
          }
        }
      }
    }
    expect(openGrassSpot).not.toBeNull();

    for (const weather of [DRY_CLEAR, STORM_WEATHER]) {
      const car = createDefaultCarState(
        openGrassSpot!.tx,
        openGrassSpot!.ty,
        -Math.PI / 2,
        true,
        'grass',
      );
      car.controlMode = 'autopilot';
      const path = findCarPath(
        (tx, ty) => world.getTile(tx, ty),
        new Set<string>(),
        openGrassSpot!,
        { tx: 40, ty: 18 },
      );
      expect(path.length).toBeGreaterThan(5);

      const startX = car.x;
      const startY = car.y;
      const startHeading = car.heading;
      let maxObservedSpeed = 0;

      for (let i = 0; i < 180; i += 1) {
        const auto = computeAutopilotInput(car, path, world);
        stepVehiclePhysics(car, 1 / 60, {
          world,
          weather,
          hasFuel: true,
          input: auto.input,
        });
        if (car.speed > maxObservedSpeed) {
          maxObservedSpeed = car.speed;
        }
      }

      const disp = Math.hypot(car.x - startX, car.y - startY);
      expect(maxObservedSpeed).toBeGreaterThan(0.5);
      expect(disp).toBeGreaterThan(0.5);
      expect(car.heading).not.toBe(startHeading);
    }

    // 2. Manual partial throttle (0.7 and 0.8) on grass x storm accelerates cleanly from rest
    // Find an open grass strip with at least 6 clear grass tiles heading east (+X)
    let grassStart: { tx: number; ty: number } | null = null;
    outerGrass: for (let y = 2; y < 94; y += 1) {
      for (let x = 2; x < 88; x += 1) {
        let clear = true;
        for (let k = 0; k < 6; k += 1) {
          if (world.getTile(x + k, y) !== 'grass' || isVehicleBlockedTile(world, x + k, y)) {
            clear = false;
            break;
          }
        }
        if (clear) {
          grassStart = { tx: x, ty: y };
          break outerGrass;
        }
      }
    }
    expect(grassStart).not.toBeNull();

    for (const throttleLevel of [0.7, 0.8]) {
      const car = createDefaultCarState(grassStart!.tx, grassStart!.ty, 0, true, 'grass');
      car.controlMode = 'manual';
      const startX = car.x;
      const startY = car.y;

      for (let i = 0; i < 60; i += 1) {
        stepVehiclePhysics(car, 1 / 60, {
          world,
          weather: STORM_WEATHER,
          hasFuel: true,
          input: { throttle: throttleLevel, brake: 0, steer: 0, handbrake: false },
        });
      }

      const disp = Math.hypot(car.x - startX, car.y - startY);
      expect(car.speed).toBeGreaterThan(0.5);
      expect(disp).toBeGreaterThan(0.5);
    }

    // 3. Off-road full-throttle top speed remains capped by traction.maxSpeedMult
    const grassTraction = getVehicleTraction('grass', DRY_CLEAR);
    const maxGrassSpeed = VEHICLE_MAX_FORWARD_SPEED * grassTraction.maxSpeedMult;
    const fastGrassCar = createDefaultCarState(grassStart!.tx, grassStart!.ty, 0, true, 'grass');
    for (let i = 0; i < 60; i += 1) {
      stepVehiclePhysics(fastGrassCar, 1 / 60, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
      });
    }
    expect(fastGrassCar.speed).toBeGreaterThan(2);
    expect(fastGrassCar.speed).toBeLessThanOrEqual(maxGrassSpeed + 1e-6);
  });

  it('brakes cleanly to zero without runaway reverse during autopilot idle-stop from low forward or reverse speed', () => {
    // 1. Low forward speed in (0.05, 0.15] -> autopilot idle-stop must reach 0 and never go negative
    const fwdEngine = new GameEngine({ seed: 'veh-idle-stop-fwd', enableRandomEvents: false });
    expect(fwdEngine.enterCar()).toBe(true);
    fwdEngine.setVehicleControls({ throttle: 0.25, brake: 0, steer: 0, handbrake: false });
    for (let i = 0; i < 30; i += 1) {
      fwdEngine.step(1 / 60);
      const s = fwdEngine.getSnapshot().car.speed;
      if (s > 0.08 && s <= 0.15) {
        break;
      }
    }
    const lowFwdSnap = fwdEngine.getSnapshot().car;
    expect(lowFwdSnap.speed).toBeGreaterThan(0.05);
    expect(lowFwdSnap.speed).toBeLessThanOrEqual(0.15);

    // Tapping current tile switches to autopilot with an empty path
    expect(fwdEngine.setTargetTile(lowFwdSnap.tileX, lowFwdSnap.tileY)).toBe(false);
    expect(fwdEngine.getSnapshot().car.controlMode).toBe('autopilot');

    for (let i = 0; i < 60; i += 1) {
      fwdEngine.step(1 / 30);
      expect(fwdEngine.getSnapshot().car.speed).toBeGreaterThanOrEqual(0);
    }
    const stoppedFwd = fwdEngine.getSnapshot().car;
    expect(stoppedFwd.speed).toBe(0);
    expect(stoppedFwd.brakeLightsOn).toBe(false);
    expect(stoppedFwd.reverseLightsOn).toBe(false);

    // 2. Reverse speed <= -1.0 -> autopilot idle-stop must decelerate cleanly to 0 without runaway reverse
    const revEngine = new GameEngine({ seed: 'veh-idle-stop-rev', enableRandomEvents: false });
    expect(revEngine.enterCar()).toBe(true);
    revEngine.setVehicleControls({ throttle: 0, brake: 1, steer: 0, handbrake: false });
    for (let i = 0; i < 20; i += 1) {
      revEngine.step(0.05);
    }
    const revSnap = revEngine.getSnapshot().car;
    expect(revSnap.speed).toBeLessThan(-1.0);

    // Tapping current tile switches to autopilot with an empty path
    expect(revEngine.setTargetTile(revSnap.tileX, revSnap.tileY)).toBe(false);
    expect(revEngine.getSnapshot().car.controlMode).toBe('autopilot');

    let prevSpeed = revSnap.speed;
    for (let i = 0; i < 60; i += 1) {
      revEngine.step(1 / 30);
      const curSpeed = revEngine.getSnapshot().car.speed;
      // Speed must monotonically approach 0 from below (never accelerate further in reverse)
      expect(curSpeed).toBeGreaterThanOrEqual(prevSpeed - 1e-6);
      prevSpeed = curSpeed;
    }
    const stoppedRev = revEngine.getSnapshot().car;
    expect(stoppedRev.speed).toBe(0);
    expect(stoppedRev.brakeLightsOn).toBe(false);
    expect(stoppedRev.reverseLightsOn).toBe(false);

    // 3. Coarse dt = 0.25s idle-stop from low forward (0.08, 0.12) and low reverse (-0.20)
    //    must extinguish BOTH brakeLightsOn and reverseLightsOn once stopped
    const coarseCases = [
      { label: 'fwd-0.08', targetSpeed: 0.08, reverse: false },
      { label: 'fwd-0.12', targetSpeed: 0.12, reverse: false },
      { label: 'rev-0.20', targetSpeed: -0.2, reverse: true },
    ];

    for (const tc of coarseCases) {
      const eng = new GameEngine({
        seed: `veh-idle-coarse-${tc.label}`,
        enableRandomEvents: false,
      });
      expect(eng.enterCar()).toBe(true);
      if (tc.reverse) {
        eng.setVehicleControls({ throttle: 0, brake: 0.5, steer: 0, handbrake: false });
        for (let i = 0; i < 600 && eng.getSnapshot().car.speed > tc.targetSpeed; i += 1) {
          eng.step(0.005);
        }
        expect(eng.getSnapshot().car.speed).toBeLessThanOrEqual(tc.targetSpeed);
      } else {
        eng.setVehicleControls({ throttle: 0.5, brake: 0, steer: 0, handbrake: false });
        for (let i = 0; i < 600 && eng.getSnapshot().car.speed < tc.targetSpeed; i += 1) {
          eng.step(0.005);
        }
        expect(eng.getSnapshot().car.speed).toBeGreaterThanOrEqual(tc.targetSpeed);
        expect(eng.getSnapshot().car.speed).toBeLessThan(0.15);
      }

      const snap0 = eng.getSnapshot().car;
      expect(eng.setTargetTile(snap0.tileX, snap0.tileY)).toBe(false);
      expect(eng.getSnapshot().car.controlMode).toBe('autopilot');

      let prev = snap0.speed;
      for (let i = 0; i < 20; i += 1) {
        eng.step(0.25);
        const cur = eng.getSnapshot().car.speed;
        if (tc.reverse) {
          expect(cur).toBeGreaterThanOrEqual(prev - 1e-6);
          expect(cur).toBeLessThanOrEqual(0);
        } else {
          expect(cur).toBeGreaterThanOrEqual(0);
          expect(cur).toBeLessThanOrEqual(prev + 1e-6);
        }
        prev = cur;
      }

      const stopped = eng.getSnapshot().car;
      expect(stopped.speed).toBe(0);
      expect(stopped.brakeLightsOn).toBe(false);
      expect(stopped.reverseLightsOn).toBe(false);
    }
  });

  it('derives unified gear labels (P/R/N/D) and tracks handbrakeActive cleanly in stepVehiclePhysics', () => {
    const world = new WorldMap('veh-gear-helper');
    const car = createDefaultCarState(10, 12, 0, false, 'road');

    expect(car.handbrakeActive).toBe(false);
    expect(deriveCarGearLabel(car)).toBe('P'); // Out of car -> Parked

    car.inCar = true;
    expect(deriveCarGearLabel(car)).toBe('N'); // In car, stationary, no handbrake -> Neutral
    expect(deriveCarGearLabel(car, true)).toBe('P'); // Touch handbrake held -> P

    // Zero dt preserves handbrakeActive (INV-SIM-01 pause freeze)
    stepVehiclePhysics(car, 0, {
      world,
      weather: DRY_CLEAR,
      hasFuel: true,
      input: { throttle: 0, brake: 0, steer: 0, handbrake: true },
    });
    expect(car.handbrakeActive).toBe(false);
    expect(deriveCarGearLabel(car)).toBe('N');

    // Keyboard Space / handbrake engaged during step updates handbrakeActive -> 'P'
    stepVehiclePhysics(car, 1 / 60, {
      world,
      weather: DRY_CLEAR,
      hasFuel: true,
      input: { throttle: 0, brake: 0, steer: 0, handbrake: true },
    });
    expect(car.handbrakeActive).toBe(true);
    expect(deriveCarGearLabel(car)).toBe('P');

    // Releasing handbrake returns to 'N'
    stepVehiclePhysics(car, 1 / 60, {
      world,
      weather: DRY_CLEAR,
      hasFuel: true,
      input: { throttle: 0, brake: 0, steer: 0, handbrake: false },
    });
    expect(car.handbrakeActive).toBe(false);
    expect(deriveCarGearLabel(car)).toBe('N');

    // Moving forward -> 'D', reversing or reverseLightsOn -> 'R'
    car.speed = 1.5;
    expect(deriveCarGearLabel(car)).toBe('D');
    car.speed = -0.8;
    expect(deriveCarGearLabel(car)).toBe('R');
    car.speed = 0;
    car.reverseLightsOn = true;
    expect(deriveCarGearLabel(car)).toBe('R');
  });

  it('decouples yawSpinVelocity so collision spin-outs persist past 0.5s and decay slower in storm/handbrake', () => {
    const world = new WorldMap('veh-spinout');
    const dryCar = createDefaultCarState(20, 13, 0, true, 'road');
    const stormCar = createDefaultCarState(20, 13, 0, true, 'road');
    const hbCar = createDefaultCarState(20, 13, 0, true, 'road');
    dryCar.yawSpinVelocity = 2.0;
    dryCar.angularVelocity = 2.0;
    stormCar.yawSpinVelocity = 2.0;
    stormCar.angularVelocity = 2.0;
    hbCar.yawSpinVelocity = 2.0;
    hbCar.angularVelocity = 2.0;

    for (let i = 0; i < 30; i += 1) {
      stepVehiclePhysics(dryCar, 1 / 60, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 0, brake: 0, steer: 0, handbrake: false },
      });
      stepVehiclePhysics(stormCar, 1 / 60, {
        world,
        weather: STORM_WEATHER,
        hasFuel: true,
        input: { throttle: 0, brake: 0, steer: 0, handbrake: false },
      });
      stepVehiclePhysics(hbCar, 1 / 60, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 0, brake: 0, steer: 0, handbrake: true },
      });
    }

    // Old bug killed 88% in 0.15s; decoupled spin-out remains clearly active at 0.5s
    expect(dryCar.yawSpinVelocity!).toBeGreaterThan(0.5);
    expect(stormCar.yawSpinVelocity!).toBeGreaterThan(dryCar.yawSpinVelocity!);
    expect(hbCar.yawSpinVelocity!).toBeGreaterThan(dryCar.yawSpinVelocity!);
  });

  it('exposes 5-speed+R drivetrain, RPM, wheel telemetry, roadWetness lag, and freezes strictly on dt === 0', () => {
    const world = new WorldMap('veh-telemetry');
    const car = createDefaultCarState(10, 13, 0, true, 'road');

    for (let i = 0; i < 120; i += 1) {
      stepVehiclePhysics(car, 1 / 60, {
        world,
        weather: RAIN_WEATHER,
        hasFuel: true,
        input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
      });
    }

    expect(car.gearIndex).toBeGreaterThanOrEqual(3);
    expect(car.rpm!).toBeGreaterThanOrEqual(750);
    expect(car.rpm!).toBeLessThanOrEqual(6800);
    expect(car.rpmNormalized!).toBeGreaterThan(0);
    expect(car.rpmNormalized!).toBeLessThanOrEqual(1);
    expect(car.engineLoad!).toBeGreaterThan(0.5);
    expect(car.engineTemp!).toBeGreaterThan(80);
    expect(car.wheels).toHaveLength(4);
    expect(car.roadWetness!).toBeGreaterThan(0.2);

    // Dry air dries roadWetness gradually (not instantaneous zero)
    const wetBefore = car.roadWetness!;
    stepVehiclePhysics(car, 0.5, {
      world,
      weather: DRY_CLEAR,
      hasFuel: true,
      input: { throttle: 0, brake: 0, steer: 0, handbrake: false },
    });
    expect(car.roadWetness!).toBeLessThan(wetBefore);
    expect(car.roadWetness!).toBeGreaterThan(0);

    // INV-SIM-01: dt <= 0 freezes all telemetry
    const snapshotBefore = JSON.stringify(car);
    stepVehiclePhysics(car, 0, {
      world,
      weather: STORM_WEATHER,
      hasFuel: true,
      input: { throttle: 1, brake: 1, steer: 1, handbrake: true },
    });
    expect(JSON.stringify(car)).toBe(snapshotBefore);
  });

  it('matches capsule dimensions to 3D VEHICLE_SPECS and differentiates all 5 VEHICLE_TIERS', () => {
    const sedanDims = getVehicleDimensions('compact_sedan');
    const truckDims = getVehicleDimensions('delivery_truck');
    expect((sedanDims.axleOffset + sedanDims.radius) * 4).toBeCloseTo(4.26, 2);
    expect(sedanDims.radius * 4).toBeCloseTo(1.84, 2);
    expect((truckDims.axleOffset + truckDims.radius) * 4).toBeCloseTo(5.76, 2);
    expect(truckDims.radius * 4).toBeCloseTo(2.18, 2);

    const coupe = getVehicleTierDef('sport_coupe');
    const sedan = getVehicleTierDef('compact_sedan');
    const pickup = getVehicleTierDef('utility_pickup');
    expect(coupe.accelRate).toBeGreaterThan(sedan.accelRate);
    expect(coupe.brakeDecel).toBeGreaterThan(sedan.brakeDecel);
    expect(coupe.gripMult).toBeGreaterThan(sedan.gripMult);
    expect(pickup.mass).toBeGreaterThan(sedan.mass);

    const world = new WorldMap('veh-tier-diff');
    const carSedan = createDefaultCarState(10, 13, 0, true, 'road');
    const carCoupe = createDefaultCarState(10, 13, 0, true, 'road');
    for (let i = 0; i < 30; i += 1) {
      stepVehiclePhysics(carSedan, 1 / 60, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
        vehicleTier: sedan,
      });
      stepVehiclePhysics(carCoupe, 1 / 60, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
        vehicleTier: coupe,
      });
    }
    expect(carCoupe.speed).toBeGreaterThan(carSedan.speed + 1.0);
  });

  it('pulls steering when a front tire is flat and blocks autopilot from ghosting through curb props', () => {
    const world = new WorldMap('veh-flat-and-props');
    const flatCar = createDefaultCarState(10, 13, 0, true, 'road');
    flatCar.tireHealth = [0, 100, 100, 100];
    for (let i = 0; i < 30; i += 1) {
      stepVehiclePhysics(flatCar, 1 / 60, {
        world,
        weather: DRY_CLEAR,
        hasFuel: true,
        input: { throttle: 1, brake: 0, steer: 0, handbrake: false },
      });
    }
    expect(flatCar.steeringAngle).toBeLessThan(-0.05);

    const fixed = getFixedWorld();
    const pole = fixed.streetProps.find((p) => p.kind === 'streetlamp');
    expect(pole).toBeDefined();
    const col = getStreetPropCollider(pole!);
    expect(col?.shape).toBe('circle');
    if (col && col.shape === 'circle') {
      const autoCar = createDefaultCarState(col.cx + 0.35, col.cy, Math.PI, true, 'sidewalk');
      autoCar.controlMode = 'autopilot';
      autoCar.vx = -4;
      autoCar.speed = 4;
      const hit = resolveVehicleWorldCollision(autoCar, col.cx + 1.0, col.cy, world, 1 / 60);
      expect(hit.collided).toBe(true);
    }

    // Reversing into a deformable prop records zone === 'rear'
    const mailbox = fixed.streetProps.find((p) => p.kind === 'mailbox');
    expect(mailbox).toBeDefined();
    const mbCol = getStreetPropCollider(mailbox!);
    if (mbCol && mbCol.shape === 'circle') {
      const revCar = createDefaultCarState(mbCol.cx - 0.55, mbCol.cy, Math.PI, true, 'sidewalk');
      revCar.vx = 5.0;
      revCar.vy = 0;
      revCar.speed = -5.0;
      const revHit = resolveVehicleWorldCollision(revCar, mbCol.cx - 1.2, mbCol.cy, world, 1 / 60);
      expect(revHit.collided).toBe(true);
      expect(revHit.event?.zone).toBe('rear');
    }
  });
});
