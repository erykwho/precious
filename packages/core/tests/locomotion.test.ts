import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  MAX_HEAD_LOOK_OFFSET_RAD,
  NpcManager,
  PLAYER_ACCEL,
  PLAYER_DECEL,
  PLAYER_JOG_SPEED,
  PLAYER_MAX_TURN_RATE,
  WorldMap,
  clampLookAngle,
  createLocomotionState,
  resolvePersonWorldCollision,
  stepPersonLocomotion,
  wrapAngle,
} from '../src/index.js';

describe('Multi-DOF Human Locomotion & NPC Avoidance (INV-BIZ-12)', () => {
  it('ramps velocity smoothly with inertia, clamps turn rate, and clamps head lookAngle within ±65 deg', () => {
    let state = createLocomotionState(0); // facing +x (0 rad)
    let x = 6;
    let y = 9;

    // Ask to move in opposite direction (-x = PI rad) -> must accelerate and turn gradually
    const step1 = stepPersonLocomotion(
      {
        x,
        y,
        state,
        desiredVx: -PLAYER_JOG_SPEED,
        desiredVy: 0,
        accel: PLAYER_ACCEL,
        decel: PLAYER_DECEL,
        maxTurnRate: PLAYER_MAX_TURN_RATE,
        lookTargetAngle: Math.PI,
      },
      0.05,
    );

    x = step1.x;
    y = step1.y;
    state = step1.state;

    // Inertia: should not jump straight to full speed in 50ms
    expect(state.speed).toBeGreaterThan(0.2);
    expect(state.speed).toBeLessThan(PLAYER_JOG_SPEED);

    // Smooth turn rate: should not snap 180° in 50ms
    expect(Math.abs(wrapAngle(state.facingAngle - 0))).toBeLessThanOrEqual(
      PLAYER_MAX_TURN_RATE * 0.05 + 0.02,
    );

    // Head look offset must NEVER exceed ±65° from facingAngle
    expect(Math.abs(wrapAngle(state.lookAngle - state.facingAngle))).toBeLessThanOrEqual(
      MAX_HEAD_LOOK_OFFSET_RAD + 1e-4,
    );

    // Direct clampLookAngle verification
    const clamped = clampLookAngle(0, Math.PI);
    expect(Math.abs(wrapAngle(clamped - 0))).toBeCloseTo(MAX_HEAD_LOOK_OFFSET_RAD, 5);

    // Decelerate smoothly back to 0
    for (let i = 0; i < 20; i += 1) {
      const dec = stepPersonLocomotion(
        {
          x,
          y,
          state,
          desiredVx: 0,
          desiredVy: 0,
          accel: PLAYER_ACCEL,
          decel: PLAYER_DECEL,
          maxTurnRate: PLAYER_MAX_TURN_RATE,
        },
        0.05,
      );
      x = dec.x;
      y = dec.y;
      state = dec.state;
    }
    expect(state.speed).toBe(0);
    expect(state.gait).toBe('idle');
  });

  it('supports setPlayerMoveVector with jog/sprint gaits, low-energy sprint block, and gait energy scaling', () => {
    const engineJog = new GameEngine({ seed: 'loc-gait-energy', enableRandomEvents: false });
    const engineSprint = new GameEngine({ seed: 'loc-gait-energy', enableRandomEvents: false });

    engineJog.setPlayerMoveVector(1, 0, false);
    engineSprint.setPlayerMoveVector(1, 0, true);

    for (let i = 0; i < 15; i += 1) {
      engineJog.step(0.1);
      engineSprint.step(0.1);
    }

    const jogSnap = engineJog.getSnapshot().player;
    const sprintSnap = engineSprint.getSnapshot().player;

    expect(jogSnap.gait).toBe('jog');
    expect(sprintSnap.gait).toBe('sprint');
    expect(sprintSnap.speed).toBeGreaterThan(jogSnap.speed);
    expect(sprintSnap.stridePhase).not.toBe(0);
    expect(sprintSnap.bodyLean).toBeGreaterThan(0);
    // Sprint drains more energy than jog over the same duration
    expect(sprintSnap.needs.energy).toBeLessThan(jogSnap.needs.energy);

    // When energy <= 15, sprint is disabled and falls back to jog
    const lowEnergySave = engineSprint.serialize();
    lowEnergySave.needs.energy = 10;
    const tiredEngine = GameEngine.deserialize(lowEnergySave, { enableRandomEvents: false });
    tiredEngine.setPlayerMoveVector(1, 0, true);
    for (let i = 0; i < 15; i += 1) {
      tiredEngine.step(0.1);
    }
    expect(tiredEngine.getSnapshot().player.gait).not.toBe('sprint');
    expect(tiredEngine.getSnapshot().player.speed).toBeLessThanOrEqual(PLAYER_JOG_SPEED + 0.05);
  });

  it('slides smoothly along walls via circle collision and proactively auto-opens door_closed', () => {
    const world = new WorldMap('loc-collision-door');

    // Player home front door is the north edge of (6, 9) -> (6, 8)
    expect(world.getEdgeBetween(6, 9, 6, 8)).toBe('door_closed');

    let openedKey: string | null = null;
    resolvePersonWorldCollision(world, 6, 8.8, 0, -2, {
      onAutoOpenDoor: (key) => {
        openedKey = key;
        world.setEdgeByKey(key, 'door_open');
      },
    });
    expect(openedKey).not.toBeNull();
    expect(world.getEdgeBetween(6, 9, 6, 8)).toBe('door_open');

    // Diagonal push into player home south wall (at y = 8.5, x = 5) slides along X without crossing wall
    const slide = resolvePersonWorldCollision(world, 5, 8.65, 2.0, -2.0);
    expect(slide.collided).toBe(true);
    expect(slide.y).toBeGreaterThanOrEqual(8.5 + 0.27);
    expect(slide.vx).toBeGreaterThan(1.5); // tangential slide preserved
    expect(slide.vy).toBeGreaterThanOrEqual(-0.01); // inward normal removed
  });

  it('freezes locomotion when speed === 0 and is 100% deterministic across identical seeds', () => {
    const a = new GameEngine({ seed: 'loc-det-seed', enableRandomEvents: false });
    const b = new GameEngine({ seed: 'loc-det-seed', enableRandomEvents: false });

    a.setPlayerMoveVector(0.6, 0.8, true);
    b.setPlayerMoveVector(0.6, 0.8, true);

    for (let i = 0; i < 30; i += 1) {
      a.step(0.05);
      b.step(0.05);
    }

    const snapA = a.getSnapshot();
    const snapB = b.getSnapshot();
    expect(snapA.player.x).toBe(snapB.player.x);
    expect(snapA.player.y).toBe(snapB.player.y);
    expect(snapA.player.facingAngle).toBe(snapB.player.facingAngle);
    expect(snapA.player.stridePhase).toBe(snapB.player.stridePhase);
    expect(snapA.npcs.map((n) => [n.id, n.x, n.y, n.facingAngle])).toEqual(
      snapB.npcs.map((n) => [n.id, n.x, n.y, n.facingAngle]),
    );

    // Freeze at speed === 0
    a.setSpeed(0);
    const before = a.getSnapshot().player;
    for (let i = 0; i < 10; i += 1) {
      a.step(0.2);
    }
    const after = a.getSnapshot().player;
    expect(after.x).toBe(before.x);
    expect(after.y).toBe(before.y);
    expect(after.vx).toBe(before.vx);
    expect(after.stridePhase).toBe(before.stridePhase);
  });

  it('gives NPCs full LocomotionState, smooth paths, and lateral car-trajectory evasion', () => {
    const world = new WorldMap('npc-evade-seed');
    const manager = new NpcManager('npc-evade-seed');
    manager.syncNearbyResidents(world, 6, 9, 10);

    // Let NPCs start moving
    for (let i = 0; i < 30; i += 1) {
      manager.step(world, 0.2, 10);
    }

    const initialNpcs = manager.getSnapshots();
    expect(initialNpcs.length).toBeGreaterThan(0);

    const target = initialNpcs[0]!;
    expect(Number.isFinite(target.facingAngle)).toBe(true);
    expect(Number.isFinite(target.lookAngle)).toBe(true);
    expect(Number.isFinite(target.stridePhase)).toBe(true);

    // Drive a fast car directly toward `target` from 2.2 tiles west along +x
    const startX = target.x;
    const startY = target.y;
    for (let i = 0; i < 15; i += 1) {
      manager.step(world, 0.05, 10, undefined, {
        playerX: startX - 2.0,
        playerY: startY,
        playerInCar: true,
        carX: startX - 2.0,
        carY: startY,
        carVx: 8.0,
        carVy: 0,
        carSpeed: 8.0,
      });
    }

    const after = manager.getSnapshots().find((n) => n.id === target.id)!;
    // NPC should have stepped aside laterally (|dy| > 0.25) and sped up to evade
    expect(Math.hypot(after.x - startX, after.y - startY)).toBeGreaterThan(0.25);
    expect(world.isWalkable(after.tileX, after.tileY)).toBe(true);
  });

  it('deserializes legacy v1.5 saves missing M1 locomotion fields with deterministic defaults', () => {
    const engine = new GameEngine({ seed: 'legacy-save-m1', enableRandomEvents: false });
    const saved = engine.serialize();
    // Strip all M1 optional fields to simulate a pre-1.6.0 save
    delete saved.playerX;
    delete saved.playerY;
    delete saved.playerFacingAngle;
    delete saved.carX;
    delete saved.carY;
    delete saved.carHeading;

    const restored = GameEngine.deserialize(saved, { enableRandomEvents: false });
    const snap = restored.getSnapshot();
    expect(snap.player.gait).toBe('idle');
    expect(snap.player.speed).toBe(0);
    expect(Number.isFinite(snap.player.facingAngle)).toBe(true);
    expect(Number.isFinite(snap.car.heading)).toBe(true);
    expect(snap.car.controlMode).toBe('autopilot');
  });
});
