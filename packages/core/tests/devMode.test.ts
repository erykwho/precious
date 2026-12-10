import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/index.js';

describe('Developer Mode helpers (INV-BIZ-01, INV-BIZ-04)', () => {
  it('adds large amounts of money and rejects invalid or non-positive amounts', () => {
    const engine = new GameEngine({ seed: 'dev-money-test', enableRandomEvents: false });
    const initialMoney = engine.getNeeds().money;

    expect(engine.devAddMoney(100_000)).toBe(true);
    expect(engine.getNeeds().money).toBe(initialMoney + 100_000);

    expect(engine.devAddMoney(1_000_000)).toBe(true);
    expect(engine.getNeeds().money).toBe(initialMoney + 1_100_000);

    // Invalid inputs must be rejected without corrupting money
    expect(engine.devAddMoney(0)).toBe(false);
    expect(engine.devAddMoney(-500)).toBe(false);
    expect(engine.devAddMoney(Number.NaN)).toBe(false);
    expect(engine.devAddMoney(Number.POSITIVE_INFINITY)).toBe(false);
    expect(engine.getNeeds().money).toBe(initialMoney + 1_100_000);
  });

  it('sets health, energy, and hunger clamped to [0, 100]', () => {
    const engine = new GameEngine({ seed: 'dev-needs-test', enableRandomEvents: false });

    expect(engine.devSetNeed('energy', 15)).toBe(true);
    expect(engine.getNeeds().energy).toBe(15);

    expect(engine.devSetNeed('hunger', 250)).toBe(true);
    expect(engine.getNeeds().hunger).toBe(100);

    expect(engine.devSetNeed('energy', -40)).toBe(true);
    expect(engine.getNeeds().energy).toBe(0);

    expect(engine.devSetNeed('health', 42)).toBe(true);
    expect(engine.getNeeds().health).toBe(42);

    expect(engine.devSetNeed('health', Number.NaN)).toBe(false);
    expect(engine.getNeeds().health).toBe(42);
  });

  it('triggers permadeath when health is set to 0 and blocks dev commands while dead', () => {
    const engine = new GameEngine({ seed: 'dev-death-test', enableRandomEvents: false });

    expect(engine.devSetNeed('health', 0)).toBe(true);
    const snap = engine.getSnapshot();
    expect(snap.status).toBe('dead');
    expect(snap.summary?.causeOfDeath).toBe('health_failure');

    // INV-BIZ-04: no mutation allowed once dead
    expect(engine.devAddMoney(500_000)).toBe(false);
    expect(engine.devSetNeed('health', 100)).toBe(false);
    expect(engine.devSetNeed('energy', 100)).toBe(false);
    expect(engine.getNeeds().health).toBe(0);
  });
});
