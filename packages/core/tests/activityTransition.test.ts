import { describe, expect, it } from 'vitest';
import { GameEngine, getFixedWorld } from '../src/index.js';

function createEngineAtWorkDoor(seed: string): { engine: GameEngine; workPoiId: string } {
  const fixed = getFixedWorld();
  const workBuilding = fixed.buildings.find((b) => b.kind === 'work_building');
  const workPoi = fixed.pois.find((p) => p.kind === 'work');
  expect(workBuilding).toBeDefined();
  expect(workPoi).toBeDefined();

  const saved = new GameEngine({ seed, enableRandomEvents: false }).serialize();
  saved.tileX = workBuilding!.doorTile.tx;
  saved.tileY = workBuilding!.doorTile.ty;
  saved.playerX = workBuilding!.doorTile.tx;
  saved.playerY = workBuilding!.doorTile.ty;
  const engine = GameEngine.deserialize(saved, { enableRandomEvents: false });
  return { engine, workPoiId: workPoi!.id };
}

describe('Sleep and Work time transition (fastForwardActiveAction)', () => {
  it('transitions sleeping in bed straight to completion and restores energy', () => {
    const engine = new GameEngine({ seed: 'sleep-transition', enableRandomEvents: false });
    engine.devSetNeed('energy', 35);
    engine.devSetNeed('hunger', 90);
    engine.devSetNeed('health', 90);

    // Find player's bed and trigger sleep
    const bed = engine
      .getVisibleChunks(1)
      .flatMap((c) => c.furniture)
      .find((f) => f.kind === 'bed');
    expect(bed).toBeDefined();

    engine.triggerFurnitureAction(bed!.id);
    // Walk to the bed until activeAction starts
    for (let i = 0; i < 200 && !engine.getSnapshot().player.activeAction; i += 1) {
      engine.step(0.1);
    }
    expect(engine.getSnapshot().player.activeAction?.kind).toBe('bed');

    const result = engine.fastForwardActiveAction();
    expect(result).not.toBeNull();
    expect(result!.outcome).toBe('completed');
    expect(result!.actionKind).toBe('bed');
    expect(result!.elapsedGameMinutes).toBeGreaterThanOrEqual(175);
    expect(result!.energyDelta).toBeGreaterThan(20);
    expect(engine.getSnapshot().player.activeAction).toBeNull();
    expect(engine.getSnapshot().player.posture).toBe('standing');
  });

  it('transitions working straight to shift completion and awards pay', () => {
    const { engine, workPoiId } = createEngineAtWorkDoor('work-transition');
    engine.devSetNeed('energy', 95);
    engine.devSetNeed('hunger', 95);
    engine.devSetNeed('health', 100);

    const workPoi = engine.getSnapshot().minimap.markers.find((m) => m.kind === 'work');
    expect(workPoi).toBeDefined();

    const startMoney = engine.getNeeds().money;
    engine.triggerPoiAction(workPoiId);
    for (let i = 0; i < 60 && !engine.getSnapshot().player.activeAction; i += 1) {
      engine.step(0.2);
    }
    expect(engine.getSnapshot().player.activeAction?.kind).toBe('work');

    const result = engine.fastForwardActiveAction();
    expect(result).not.toBeNull();
    expect(result!.outcome).toBe('completed');
    expect(result!.moneyDelta).toBeGreaterThan(0);
    expect(engine.getNeeds().money).toBeGreaterThan(startMoney);
    expect(engine.getSnapshot().player.activeAction).toBeNull();
    expect(engine.getSnapshot().player.insidePoiId).toBeNull();
  });

  it('interrupts work immediately when a need drops into critical state (<= 25%)', () => {
    const { engine, workPoiId } = createEngineAtWorkDoor('work-interrupt');

    engine.triggerPoiAction(workPoiId);
    for (let i = 0; i < 60 && !engine.getSnapshot().player.activeAction; i += 1) {
      engine.step(0.2);
    }
    expect(engine.getSnapshot().player.activeAction?.kind).toBe('work');

    // Set energy right above critical so it crosses <= 25% mid-shift
    engine.devSetNeed('energy', 30);
    engine.devSetNeed('hunger', 90);
    engine.devSetNeed('health', 100);

    const result = engine.fastForwardActiveAction();
    expect(result).not.toBeNull();
    expect(result!.outcome).toBe('interrupted_critical');
    expect(result!.moneyDelta).toBe(0);
    expect(engine.getSnapshot().player.activeAction).toBeNull();
    expect(engine.getNeeds().energy).toBeLessThanOrEqual(25);
  });

  it('returns null when no sleep or work activity is active', () => {
    const engine = new GameEngine({ seed: 'idle-transition', enableRandomEvents: false });
    expect(engine.fastForwardActiveAction()).toBeNull();
  });
});
