import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  HOSTILE_STRANGER_CHANCE,
  resolveHostileStrangerChoice,
} from '../src/index.js';

function stepUntilEvent(engine: GameEngine, maxSteps = 12000): boolean {
  const prevSpeed = engine.getSnapshot().speed;
  if (prevSpeed > 0) {
    engine.setSpeed(5);
  }
  const pollInterval = 16;
  try {
    for (let i = 0; i < maxSteps; i += 1) {
      // Once activeEvent triggers, engine.step() is an immediate no-op, so polling every
      // pollInterval ticks preserves exact deterministic state without cloning snapshots each tick.
      engine.step(0.25);
      if ((i + 1) % pollInterval === 0 || i + 1 === maxSteps) {
        if (engine.getSnapshot().activeEvent !== null) {
          return true;
        }
      }
    }
    return false;
  } finally {
    if (prevSpeed > 0) {
      engine.setSpeed(prevSpeed);
    }
  }
}

describe('INV-BIZ-05: Random events & hostile NPC encounter', () => {
  it('uses a near-zero default probability for the dangerous NPC encounter', () => {
    expect(HOSTILE_STRANGER_CHANCE).toBeGreaterThan(0);
    expect(HOSTILE_STRANGER_CHANCE).toBeLessThanOrEqual(0.01);
  });

  it('triggers the hostile_stranger NPC event and spawns an adjacent NPC', () => {
    const engine = new GameEngine({ seed: 'event-trigger-1', randomEventChance: 0.5 });
    const triggered = stepUntilEvent(engine);
    expect(triggered).toBe(true);

    const snap = engine.getSnapshot();
    expect(snap.activeEvent?.id).toBe('hostile_stranger');
    expect(snap.activeEvent?.npc).not.toBeNull();
    expect(snap.activeEvent?.npc?.hostile).toBe(true);
    expect(snap.activeEvent?.choices.length).toBeGreaterThanOrEqual(3);
  });

  it('guarantees 100% survival when choosing bribe regardless of roll or balance', () => {
    const rolls = [0, 0.25, 0.5, 0.9, 0.9999];
    for (const roll of rolls) {
      const rich = resolveHostileStrangerChoice(
        'bribe',
        { health: 100, energy: 90, hunger: 85, money: 40 },
        roll,
      );
      expect(rich?.killed).toBe(false);
      expect(rich?.deathCause).toBeNull();
      expect(rich?.moneyDelta).toBe(-15);

      const broke = resolveHostileStrangerChoice(
        'bribe',
        { health: 100, energy: 90, hunger: 85, money: 0 },
        roll,
      );
      expect(broke?.killed).toBe(false);
      expect(broke?.deathCause).toBeNull();
      expect(broke?.moneyDelta).toBe(-0);
    }
  });

  it('freezes clock, needs, and movement while an event is awaiting player resolution', () => {
    const engine = new GameEngine({ seed: 'event-freeze-test', randomEventChance: 0.5 });
    expect(stepUntilEvent(engine)).toBe(true);

    const before = engine.getSnapshot();
    expect(engine.setTargetTile(1, 3)).toBe(false);

    for (let i = 0; i < 20; i += 1) {
      engine.step(0.2);
    }

    const after = engine.getSnapshot();
    expect(after.clock.elapsedMinutes).toBe(before.clock.elapsedMinutes);
    expect(after.player.needs).toEqual(before.player.needs);
  });

  it('resolves deterministically for the same seed and choice', () => {
    const e1 = new GameEngine({ seed: 'deterministic-event', randomEventChance: 0.5 });
    const e2 = new GameEngine({ seed: 'deterministic-event', randomEventChance: 0.5 });

    expect(stepUntilEvent(e1)).toBe(true);
    expect(stepUntilEvent(e2)).toBe(true);

    expect(e1.resolveEventChoice('fight')).toBe(true);
    expect(e2.resolveEventChoice('fight')).toBe(true);

    expect(e1.getSnapshot().status).toBe(e2.getSnapshot().status);
    expect(e1.getSnapshot().player.needs).toEqual(e2.getSnapshot().player.needs);
    expect(e1.getSnapshot().summary).toEqual(e2.getSnapshot().summary);
  }, 15_000);

  it('kills the player with cause npc_attack when a hostile encounter turns lethal', () => {
    const lethal = resolveHostileStrangerChoice(
      'fight',
      { health: 100, energy: 90, hunger: 85, money: 40 },
      0.9,
    );
    expect(lethal?.killed).toBe(true);
    expect(lethal?.deathCause).toBe('npc_attack');

    let killedInEngine = false;
    for (let i = 0; i < 30; i += 1) {
      const engine = new GameEngine({ seed: `lethal-seed-${i}`, randomEventChance: 0.5 });
      if (stepUntilEvent(engine)) {
        engine.resolveEventChoice('fight');
        const snap = engine.getSnapshot();
        if (snap.status === 'dead') {
          expect(snap.summary?.causeOfDeath).toBe('npc_attack');
          expect(snap.activeEvent).toBeNull();
          killedInEngine = true;
          break;
        }
      }
    }
    expect(killedInEngine).toBe(true);
  });

  it('never triggers events while paused (speed === 0)', () => {
    const engine = new GameEngine({ seed: 'paused-no-event', randomEventChance: 1.0 });
    engine.setSpeed(0);
    for (let i = 0; i < 100; i += 1) {
      engine.step(0.2);
    }
    expect(engine.getSnapshot().activeEvent).toBeNull();
  });
});
