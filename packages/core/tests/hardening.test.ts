import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  SavedLifeState,
  advanceClock,
  createClock,
  type GameSpeed,
} from '../src/index.js';

describe('Tier 5 Adversarial Hardening (M6)', () => {
  it('guards setTargetTile & steerTowardTile against NaN/Infinity and caps large ray-march', () => {
    const engine = new GameEngine({ seed: 'hardening-coords', enableRandomEvents: false });

    // Set an active move vector to confirm non-finite calls do not mutate state
    engine.setPlayerMoveVector(1, 0, false);

    expect(engine.setTargetTile(Number.NaN, Number.NaN)).toBe(false);
    expect(engine.setTargetTile(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY)).toBe(false);
    expect(engine.steerTowardTile(Number.NaN, 5)).toBe(false);
    expect(engine.steerTowardTile(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)).toBe(false);

    // Stepping should still advance along the preserved move vector
    const beforeX = engine.getSnapshot().player.x;
    engine.step(0.1);
    expect(engine.getSnapshot().player.x).toBeGreaterThan(beforeX);

    // Huge finite coordinates must finish quickly (ray-march capped at 256 steps)
    const t0 = performance.now();
    const hugeRes = engine.steerTowardTile(1e6, 1e6);
    const elapsedMs = performance.now() - t0;
    expect(typeof hugeRes).toBe('boolean');
    expect(elapsedMs).toBeLessThan(100);
  });

  it('keeps step() strictly no-op for NaN, Infinity, zero, and negative dt', () => {
    const engine = new GameEngine({ seed: 'hardening-step', enableRandomEvents: false });
    const before = engine.getSnapshot();

    engine.step(Number.NaN);
    engine.step(Number.POSITIVE_INFINITY);
    engine.step(Number.NEGATIVE_INFINITY);
    engine.step(0);
    engine.step(-0.5);

    const after = engine.getSnapshot();
    expect(after.clock).toEqual(before.clock);
    expect(after.player.x).toBe(before.player.x);
    expect(after.player.y).toBe(before.player.y);
    expect(after.player.needs).toEqual(before.player.needs);
  });

  it('sanitizes NaN and Infinity in createClock and advanceClock', () => {
    const nanClock = createClock(Number.NaN);
    expect(nanClock.elapsedMinutes).toBe(0);
    expect(nanClock.day).toBe(1);
    expect(nanClock.hour).toBe(8);
    expect(nanClock.minute).toBe(0);
    expect(Number.isFinite(nanClock.ageYears)).toBe(true);

    const infClock = createClock(Number.POSITIVE_INFINITY);
    expect(infClock.elapsedMinutes).toBe(0);
    expect(Number.isFinite(infClock.day)).toBe(true);

    const base = createClock(45);
    expect(advanceClock(base, Number.NaN)).toEqual(base);
    expect(advanceClock(base, Number.POSITIVE_INFINITY)).toEqual(base);
    expect(advanceClock(base, -10)).toEqual(base);
  });

  it('sanitizes corrupted saves in GameEngine.deserialize() and rejects invalid setSpeed()', () => {
    const baseSave = new GameEngine({ seed: 'hardening-save', enableRandomEvents: false }).serialize();
    const corrupted = {
      ...baseSave,
      status: 'bogus_status' as unknown as SavedLifeState['status'],
      speed: 99 as unknown as GameSpeed,
      elapsedMinutes: Number.NaN,
      stepsTaken: Number.NaN,
      eventRollCounter: Number.NaN,
      nextEventCheckMinute: Number.POSITIVE_INFINITY,
      facingX: Number.NaN,
      facingY: Number.POSITIVE_INFINITY,
      needs: {
        health: Number.NaN,
        energy: Number.POSITIVE_INFINITY,
        hunger: Number.NEGATIVE_INFINITY,
        money: Number.NaN,
      },
      logs: undefined as unknown as SavedLifeState['logs'],
    };

    const restored = GameEngine.deserialize(corrupted, { enableRandomEvents: false });
    const snap = restored.getSnapshot();

    expect(snap.status).toBe('alive');
    expect([0, 1, 2]).toContain(snap.speed);
    expect(Number.isFinite(snap.clock.elapsedMinutes)).toBe(true);
    expect(Number.isFinite(snap.clock.day)).toBe(true);
    expect(Number.isFinite(snap.player.needs.money)).toBe(true);
    expect(snap.player.needs.money).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(snap.player.stepsTaken)).toBe(true);
    expect(Array.isArray(snap.logs)).toBe(true);

    restored.setSpeed(1);
    restored.setSpeed(99 as unknown as GameSpeed);
    expect(restored.getSnapshot().speed).toBe(1);
  });

  it('zeroes car velocities when a random event triggers mid-drive', () => {
    const engine = new GameEngine({
      seed: 'hardening-drive-event',
      enableRandomEvents: true,
      randomEventChance: 1.0,
    });

    expect(engine.enterCar()).toBe(true);
    for (let i = 0; i < 40 && !engine.getSnapshot().car.inCar; i += 1) {
      engine.step(0.1);
    }
    expect(engine.getSnapshot().car.inCar).toBe(true);

    // Fasten seatbelt and accelerate until hostile_stranger triggers mid-drive
    engine.toggleCarSeatbelt();
    engine.setVehicleControls({ throttle: 1, brake: 0, steer: 0, handbrake: false });
    let triggered = false;
    for (let i = 0; i < 900; i += 1) {
      engine.step(0.2);
      const snap = engine.getSnapshot();
      if (snap.activeEvent !== null) {
        triggered = true;
        expect(snap.car.speed).toBe(0);
        expect(snap.car.vx).toBe(0);
        expect(snap.car.vy).toBe(0);
        expect(snap.car.lateralVelocity).toBe(0);
        expect(snap.car.angularVelocity).toBe(0);
        expect(snap.player.speed).toBe(0);
        break;
      }
    }
    expect(triggered).toBe(true);
  });

  it('zeroes player velocity and gait when starting NPC dialogue while moving', () => {
    const engine = new GameEngine({ seed: 'hardening-dialogue', enableRandomEvents: false });
    const npcs = engine.getSnapshot().npcs;
    expect(npcs.length).toBeGreaterThan(0);

    // Pick first outdoor NPC and place player adjacent via deserialize
    const targetNpc = npcs[0]!;
    const baseSave = engine.serialize();
    const adjacentSave: SavedLifeState = {
      ...baseSave,
      tileX: targetNpc.tileX,
      tileY: targetNpc.tileY,
      playerX: targetNpc.x,
      playerY: targetNpc.y,
    };
    const nearEngine = GameEngine.deserialize(adjacentSave, { enableRandomEvents: false });
    const nearSnap = nearEngine.getSnapshot();
    const closestNpc = nearSnap.npcs
      .slice()
      .sort(
        (a, b) =>
          Math.hypot(a.x - nearSnap.player.x, a.y - nearSnap.player.y) -
          Math.hypot(b.x - nearSnap.player.x, b.y - nearSnap.player.y),
      )[0]!;

    // Start walking then immediately interact
    nearEngine.setPlayerMoveVector(1, 0, false);
    nearEngine.step(0.15);
    expect(nearEngine.getSnapshot().player.speed).toBeGreaterThan(0);

    expect(nearEngine.interactWithNpc(closestNpc.id)).toBe(true);
    // Step if we still need to walk 1 tile to reach NPC
    for (let i = 0; i < 60 && nearEngine.getSnapshot().activeDialogue === null; i += 1) {
      nearEngine.step(0.1);
    }

    const talkingSnap = nearEngine.getSnapshot();
    expect(talkingSnap.activeDialogue).not.toBeNull();
    expect(talkingSnap.player.speed).toBe(0);
    expect(talkingSnap.player.vx).toBe(0);
    expect(talkingSnap.player.vy).toBe(0);
    expect(talkingSnap.player.gait).toBe('idle');

    // exitCar must also be blocked if somehow inCar during dialogue (verified via guard)
    expect(nearEngine.exitCar()).toBe(false);
  });
});
