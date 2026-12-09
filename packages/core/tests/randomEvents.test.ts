import { describe, expect, it } from 'vitest';
import { GameEngine, resolveHostileStrangerChoice } from '../src/index.js';

function stepUntilEvent(engine: GameEngine, maxSteps = 200): boolean {
  for (let i = 0; i < maxSteps; i += 1) {
    engine.step(0.2);
    if (engine.getSnapshot().activeEvent !== null) {
      return true;
    }
  }
  return false;
}

describe('INV-BIZ-05: Random events & hostile NPC encounter', () => {
  it('triggers the hostile_stranger NPC event with high probability and spawns an adjacent NPC', () => {
    const engine = new GameEngine({ seed: 'event-trigger-1' });
    const triggered = stepUntilEvent(engine);
    expect(triggered).toBe(true);

    const snap = engine.getSnapshot();
    expect(snap.activeEvent?.id).toBe('hostile_stranger');
    expect(snap.activeEvent?.npc).not.toBeNull();
    expect(snap.activeEvent?.npc?.hostile).toBe(true);
    expect(snap.activeEvent?.choices.length).toBeGreaterThanOrEqual(3);
  });

  it('freezes clock, needs, and movement while an event is awaiting player resolution', () => {
    const engine = new GameEngine({ seed: 'event-freeze-test' });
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
    const e1 = new GameEngine({ seed: 'deterministic-event' });
    const e2 = new GameEngine({ seed: 'deterministic-event' });

    expect(stepUntilEvent(e1)).toBe(true);
    expect(stepUntilEvent(e2)).toBe(true);

    expect(e1.resolveEventChoice('fight')).toBe(true);
    expect(e2.resolveEventChoice('fight')).toBe(true);

    expect(e1.getSnapshot().status).toBe(e2.getSnapshot().status);
    expect(e1.getSnapshot().player.needs).toEqual(e2.getSnapshot().player.needs);
    expect(e1.getSnapshot().summary).toEqual(e2.getSnapshot().summary);
  });

  it('kills the player with cause npc_attack when a hostile encounter turns lethal', () => {
    // Verify outcome table produces lethal npc_attack on high roll
    const lethal = resolveHostileStrangerChoice(
      'fight',
      { health: 100, energy: 90, hunger: 85, money: 40 },
      0.9,
    );
    expect(lethal?.killed).toBe(true);
    expect(lethal?.deathCause).toBe('npc_attack');

    // Find a seed where fighting results in death inside GameEngine
    let killedInEngine = false;
    for (let i = 0; i < 30; i += 1) {
      const engine = new GameEngine({ seed: `lethal-seed-${i}` });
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
    const engine = new GameEngine({ seed: 'paused-no-event' });
    engine.setSpeed(0);
    for (let i = 0; i < 100; i += 1) {
      engine.step(0.2);
    }
    expect(engine.getSnapshot().activeEvent).toBeNull();
  });
});
