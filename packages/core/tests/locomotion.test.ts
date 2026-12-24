import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  MAX_HEAD_LOOK_OFFSET_RAD,
  NpcManager,
  PLAYER_ACCEL,
  PLAYER_DECEL,
  PLAYER_JOG_SPEED,
  PLAYER_MAX_TURN_RATE,
  PLAYER_WALK_SPEED,
  WorldMap,
  clampLookAngle,
  computeStrideLengthTiles,
  computeWaypointDesiredVelocity,
  createLocomotionState,
  resolvePersonWorldCollision,
  selectGait,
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
    expect(snap.player.strideAmplitude).toBe(0);
    expect(snap.player.lateralLean).toBe(0);
    expect(Number.isFinite(snap.player.facingAngle)).toBe(true);
    expect(Number.isFinite(snap.car.heading)).toBe(true);
    expect(snap.car.controlMode).toBe('autopilot');
  });

  it('couples stridePhase to actual ground displacement ds and halts leg cycling when wall-blocked', () => {
    let state = createLocomotionState(0);
    state.vx = PLAYER_WALK_SPEED;
    state.speed = PLAYER_WALK_SPEED;
    state.gait = 'walk';
    let x = 0;
    let y = 0;
    let totalPhaseAdvance = 0;
    let totalDist = 0;
    const twoPi = Math.PI * 2;

    for (let i = 0; i < 60; i += 1) {
      const prevPhase = state.stridePhase;
      const res = stepPersonLocomotion(
        {
          x,
          y,
          state,
          desiredVx: PLAYER_WALK_SPEED,
          desiredVy: 0,
          accel: PLAYER_ACCEL,
          decel: PLAYER_DECEL,
          maxTurnRate: PLAYER_MAX_TURN_RATE,
        },
        1 / 60,
      );
      const deltaPhase = ((res.state.stridePhase - prevPhase + twoPi) % twoPi);
      totalPhaseAdvance += deltaPhase;
      totalDist += res.distanceTraveled;
      x = res.x;
      y = res.y;
      state = res.state;
    }

    const expectedCycles = totalDist / computeStrideLengthTiles(PLAYER_WALK_SPEED);
    const actualCycles = totalPhaseAdvance / twoPi;
    expect(Math.abs(actualCycles - expectedCycles) / expectedCycles).toBeLessThan(0.05);

    // Wall-blocked: resolver pins position to (x, y) -> ds === 0 -> legs must NOT keep cycling
    let blockedState = state;
    let totalBlockedDist = 0;
    for (let i = 0; i < 60; i += 1) {
      const blocked = stepPersonLocomotion(
        {
          x,
          y,
          state: blockedState,
          desiredVx: PLAYER_WALK_SPEED,
          desiredVy: 0,
          accel: PLAYER_ACCEL,
          decel: PLAYER_DECEL,
          maxTurnRate: PLAYER_MAX_TURN_RATE,
          resolveCollision: () => ({ x, y, vx: 0, vy: 0, collided: true }),
        },
        1 / 60,
      );
      totalBlockedDist += blocked.distanceTraveled;
      blockedState = blocked.state;
    }
    expect(totalBlockedDist).toBe(0);
    expect(blockedState.strideAmplitude).toBe(0);
    // Settled cleanly to neutral stance (0 or PI) and stays frozen on subsequent blocked frames
    const settledPhase = blockedState.stridePhase;
    expect(settledPhase === 0 || Math.abs(settledPhase - Math.PI) < 1e-4).toBe(true);
    const blockedAgain = stepPersonLocomotion(
      {
        x,
        y,
        state: blockedState,
        desiredVx: PLAYER_WALK_SPEED,
        desiredVy: 0,
        accel: PLAYER_ACCEL,
        decel: PLAYER_DECEL,
        maxTurnRate: PLAYER_MAX_TURN_RATE,
        resolveCollision: () => ({ x, y, vx: 0, vy: 0, collided: true }),
      },
      1 / 60,
    );
    expect(blockedAgain.state.stridePhase).toBeCloseTo(settledPhase, 6);
  });

  it('brakes smoothly into a final waypoint without backward torso whip on arrival', () => {
    let state = createLocomotionState(0);
    let x = 0;
    let y = 0;
    const path = [{ tx: 4.0, ty: 0 }];
    let minBodyLean = 0;
    let arrived = false;

    for (let i = 0; i < 240 && !arrived; i += 1) {
      const res = stepPersonLocomotion(
        {
          x,
          y,
          state,
          desiredVx: 0,
          desiredVy: 0,
          accel: PLAYER_ACCEL,
          decel: PLAYER_DECEL,
          maxTurnRate: PLAYER_MAX_TURN_RATE,
          getDesiredVelocity: (cx, cy, cSpeed, h) =>
            computeWaypointDesiredVelocity(cx, cy, path, PLAYER_JOG_SPEED, PLAYER_DECEL, cSpeed, h),
        },
        1 / 60,
      );
      x = res.x;
      y = res.y;
      state = res.state;
      minBodyLean = Math.min(minBodyLean, state.bodyLean);
      arrived = res.arrived;
    }

    expect(arrived).toBe(true);
    expect(Math.hypot(x - 4.0, y)).toBeLessThan(0.05);
    expect(minBodyLean).toBeGreaterThanOrEqual(-0.45);
  });

  it('settles stridePhase to nearest neutral stance (0 or PI) and decays strideAmplitude smoothly on stop', () => {
    let state = createLocomotionState(0);
    state.stridePhase = 2.6; // closer to PI (~3.1416) than 0
    state.strideAmplitude = 0.85;
    let x = 6;
    let y = 9;

    const first = stepPersonLocomotion(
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
      1 / 60,
    );
    // Stride amplitude ramps down smoothly instead of snapping to 0 in 1 frame
    expect(first.state.strideAmplitude).toBeGreaterThan(0.5);
    expect(first.state.strideAmplitude).toBeLessThan(0.85);

    state = first.state;
    for (let i = 0; i < 60; i += 1) {
      const res = stepPersonLocomotion(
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
        1 / 60,
      );
      x = res.x;
      y = res.y;
      state = res.state;
    }

    expect(state.stridePhase).toBeCloseTo(Math.PI, 4);
    expect(state.strideAmplitude).toBe(0);
  });

  it('turns smoothly without instant facing snaps on setTargetTile and steerTowardTile', () => {
    const engine = new GameEngine({ seed: 'loc-no-snap', enableRandomEvents: false });
    const startSnap = engine.getSnapshot().player;
    const initialFacing = startSnap.facingAngle; // +PI/2 (SW / south toward street)

    // Tap directly behind the player (-y = -PI/2)
    engine.setTargetTile(startSnap.x, startSnap.y - 2.0);
    const frame0 = engine.getSnapshot().player;
    expect(frame0.facingAngle).toBeCloseTo(initialFacing, 6);

    // After 50ms, torso turns smoothly within PLAYER_MAX_TURN_RATE and head leads within ±65°
    engine.step(0.05);
    const frame1 = engine.getSnapshot().player;
    const turnDelta = Math.abs(wrapAngle(frame1.facingAngle - initialFacing));
    expect(turnDelta).toBeGreaterThan(0.05);
    expect(turnDelta).toBeLessThanOrEqual(PLAYER_MAX_TURN_RATE * 0.05 + 0.02);
    expect(Math.abs(wrapAngle(frame1.lookAngle - frame1.facingAngle))).toBeLessThanOrEqual(
      MAX_HEAD_LOOK_OFFSET_RAD + 1e-4,
    );

    // Same check for steerTowardTile
    const beforeSteer = frame1.facingAngle;
    engine.steerTowardTile(frame1.x - 2.0, frame1.y);
    expect(engine.getSnapshot().player.facingAngle).toBeCloseTo(beforeSteer, 6);
  });

  it('prevents moonwalking on 180-degree velocity reversal while turning', () => {
    let state = createLocomotionState(0);
    state.vx = PLAYER_JOG_SPEED;
    state.speed = PLAYER_JOG_SPEED;
    state.gait = 'jog';
    let x = 10;
    let y = 10;
    let minForwardProjection = Number.POSITIVE_INFINITY;

    for (let i = 0; i < 40; i += 1) {
      const res = stepPersonLocomotion(
        {
          x,
          y,
          state,
          desiredVx: -PLAYER_JOG_SPEED,
          desiredVy: 0,
          accel: PLAYER_ACCEL,
          decel: PLAYER_DECEL,
          maxTurnRate: PLAYER_MAX_TURN_RATE,
        },
        1 / 60,
      );
      x = res.x;
      y = res.y;
      state = res.state;
      const fwdProj = state.vx * Math.cos(state.facingAngle) + state.vy * Math.sin(state.facingAngle);
      minForwardProjection = Math.min(minForwardProjection, fwdProj);
    }

    // Should never sustain significant backward velocity along facingAngle (moonwalking)
    expect(minForwardProjection).toBeGreaterThan(-0.35);
    expect(Math.abs(wrapAngle(state.facingAngle - Math.PI))).toBeLessThan(0.2);
  });

  it('applies gait hysteresis and advances pivot stridePhase during turn-in-place', () => {
    // Hysteresis around walkThreshold (2.95): once in jog, 2.85 stays jog; once in walk, 2.85 stays walk
    expect(selectGait(3.05, 0, false, false, 2.95, 4.9, 'walk')).toBe('jog');
    expect(selectGait(2.85, 0, false, false, 2.95, 4.9, 'jog')).toBe('jog');
    expect(selectGait(2.85, 0, false, false, 2.95, 4.9, 'walk')).toBe('walk');
    expect(selectGait(2.45, 0, false, false, 2.95, 4.9, 'jog')).toBe('walk');

    // Turn-in-place pivot stepping
    const state = createLocomotionState(0);
    const res = stepPersonLocomotion(
      {
        x: 6,
        y: 9,
        state,
        desiredVx: 0,
        desiredVy: 0,
        accel: PLAYER_ACCEL,
        decel: PLAYER_DECEL,
        maxTurnRate: PLAYER_MAX_TURN_RATE,
        desiredFacingAngle: Math.PI,
      },
      0.1,
    );
    expect(res.state.gait).toBe('turn');
    expect(res.state.stridePhase).toBeGreaterThan(0);
    expect(res.state.strideAmplitude).toBeGreaterThan(0);
  });

  it('restores walk gait for partial analog input and resets NPC stride cleanly in setTalking', () => {
    const engine = new GameEngine({ seed: 'loc-walk-partial', enableRandomEvents: false });
    engine.setPlayerMoveVector(0.5, 0, false);
    for (let i = 0; i < 12; i += 1) {
      engine.step(0.05);
    }
    const snap = engine.getSnapshot().player;
    expect(snap.gait).toBe('walk');
    expect(snap.speed).toBeLessThanOrEqual(PLAYER_WALK_SPEED + 0.05);

    // NPC setTalking stride reset
    const world = new WorldMap('npc-talk-reset');
    const manager = new NpcManager('npc-talk-reset');
    manager.syncNearbyResidents(world, 6, 9, 10);
    for (let i = 0; i < 30; i += 1) {
      manager.step(world, 0.1, 10);
    }
    const movingNpc = manager.getSnapshots().find((n) => n.stridePhase > 0.1) ?? manager.getSnapshots()[0]!;
    manager.setTalking(movingNpc.id, true, { tx: movingNpc.tileX + 1, ty: movingNpc.tileY });
    const talkingSnap = manager.getSnapshots().find((n) => n.id === movingNpc.id)!;
    expect(talkingSnap.stridePhase).toBe(0);
    expect(talkingSnap.strideAmplitude).toBe(0);
    expect(talkingSnap.lateralLean).toBe(0);
  });

  it('settles stridePhase strictly forward to next neutral stance (0 or PI) without backward rewinding', () => {
    const twoPi = Math.PI * 2;
    for (const startPhase of [0.6, 1.2, 2.6, 3.7, 5.2]) {
      let state = createLocomotionState(0);
      state.stridePhase = startPhase;
      state.strideAmplitude = 0.7;
      let x = 6;
      let y = 9;
      const expectedTarget = startPhase < Math.PI ? Math.PI : 0;

      for (let i = 0; i < 60; i += 1) {
        const prevPhase = state.stridePhase;
        const res = stepPersonLocomotion(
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
          1 / 60,
        );
        const nextPhase = res.state.stridePhase;
        // Signed shortest delta in (-PI, PI]; forward-only settling must NEVER rewind backward
        let signedDelta = nextPhase - prevPhase;
        if (signedDelta > Math.PI) signedDelta -= twoPi;
        if (signedDelta < -Math.PI) signedDelta += twoPi;
        expect(signedDelta).toBeGreaterThanOrEqual(-1e-6);

        x = res.x;
        y = res.y;
        state = res.state;
      }

      expect(state.stridePhase).toBeCloseTo(expectedTarget, 4);
      expect(state.strideAmplitude).toBe(0);

      // Once settled at 0 or PI, subsequent idle frames must NOT start a new half-cycle
      const nextIdle = stepPersonLocomotion(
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
        1 / 60,
      );
      expect(nextIdle.state.stridePhase).toBeCloseTo(expectedTarget, 6);
    }
  });

  it('sanitizes malformed inputs in selectGait and stepPersonLocomotion (including dt = 0 and negative stridePhase)', () => {
    const twoPi = Math.PI * 2;
    expect(selectGait(Number.NaN, 0, false, true)).toBe('idle');
    expect(selectGait(Number.POSITIVE_INFINITY, Number.NaN, false, true)).toBe('idle');
    expect(selectGait(0, Number.NaN, false, false)).toBe('idle');

    // dt = 0 with dirty NaN state must still return sanitized finite state with stridePhase in [0, 2π)
    const dirtyState = {
      vx: Number.NaN,
      vy: Number.POSITIVE_INFINITY,
      speed: Number.NaN,
      facingAngle: Number.NaN,
      angularVelocity: Number.NaN,
      lookAngle: Number.NEGATIVE_INFINITY,
      gait: 'walk' as const,
      stridePhase: -2.0,
      strideAmplitude: Number.NaN,
      bodyLean: Number.NaN,
      lateralLean: Number.NaN,
    };
    const zeroDtRes = stepPersonLocomotion(
      {
        x: Number.NaN,
        y: Number.POSITIVE_INFINITY,
        state: dirtyState,
        desiredVx: 1,
        desiredVy: 0,
        accel: Number.NaN,
        decel: Number.NaN,
        maxTurnRate: Number.NaN,
      },
      0,
    );
    expect(Number.isFinite(zeroDtRes.x)).toBe(true);
    expect(Number.isFinite(zeroDtRes.y)).toBe(true);
    expect(Number.isFinite(zeroDtRes.state.vx)).toBe(true);
    expect(Number.isFinite(zeroDtRes.state.vy)).toBe(true);
    expect(Number.isFinite(zeroDtRes.state.speed)).toBe(true);
    expect(Number.isFinite(zeroDtRes.state.facingAngle)).toBe(true);
    expect(Number.isFinite(zeroDtRes.state.angularVelocity)).toBe(true);
    expect(Number.isFinite(zeroDtRes.state.lookAngle)).toBe(true);
    expect(zeroDtRes.state.stridePhase).toBeGreaterThanOrEqual(0);
    expect(zeroDtRes.state.stridePhase).toBeLessThan(twoPi);
    expect(Number.isFinite(zeroDtRes.state.strideAmplitude)).toBe(true);
    expect(Number.isFinite(zeroDtRes.state.bodyLean)).toBe(true);
    expect(Number.isFinite(zeroDtRes.state.lateralLean)).toBe(true);

    // Positive dt with NaN accel/decel/maxTurnRate/maxSubstep and negative stridePhase
    const negPhaseState = createLocomotionState(0);
    negPhaseState.stridePhase = -2.0;
    const stepRes = stepPersonLocomotion(
      {
        x: 6,
        y: 9,
        state: negPhaseState,
        desiredVx: PLAYER_WALK_SPEED,
        desiredVy: 0,
        accel: Number.NaN,
        decel: Number.NaN,
        maxTurnRate: Number.NaN,
        maxSubstep: Number.NaN,
      },
      1 / 60,
    );
    expect(Number.isFinite(stepRes.x)).toBe(true);
    expect(Number.isFinite(stepRes.y)).toBe(true);
    expect(Number.isFinite(stepRes.state.vx)).toBe(true);
    expect(Number.isFinite(stepRes.state.vy)).toBe(true);
    expect(Number.isFinite(stepRes.state.angularVelocity)).toBe(true);
    expect(stepRes.state.stridePhase).toBeGreaterThanOrEqual(0);
    expect(stepRes.state.stridePhase).toBeLessThan(twoPi);
  });
});
