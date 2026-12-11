import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/index.js';

function startDialogueWithFirstNpc(engine: GameEngine): string {
  // Step briefly so nearby residents are active outdoors
  for (let i = 0; i < 10; i += 1) {
    engine.step(0.1);
  }
  const snap = engine.getSnapshot();
  const npc = snap.npcs.find((n) => n.activity !== 'at_home');
  expect(npc).toBeDefined();

  engine.interactWithNpc(npc!.id);
  for (let i = 0; i < 400 && !engine.getSnapshot().activeDialogue; i += 1) {
    engine.step(0.15);
  }
  expect(engine.getSnapshot().activeDialogue).not.toBeNull();
  return npc!.id;
}

describe('INV-BIZ-13: NPC Memory & Relationships', () => {
  it('records first meeting memory, increments meetingsCount on repeat talks, and persists across save/load', () => {
    const engine = new GameEngine({ seed: 'rel-memory-test', enableRandomEvents: false });
    const npcId = startDialogueWithFirstNpc(engine);

    const firstDialogue = engine.getSnapshot().activeDialogue!;
    expect(firstDialogue.relationship).toBeDefined();
    expect(firstDialogue.relationship!.meetingsCount).toBe(1);
    expect(firstDialogue.relationship!.tier).toBe('desconhecido');

    // Close and persist
    engine.selectDialogueOption('farewell');
    expect(engine.getSnapshot().activeDialogue).toBeNull();
    expect(engine.getSnapshot().relationships.length).toBe(1);
    expect(engine.getSnapshot().relationships[0]!.memories.some((m) => m.kind === 'first_meeting')).toBe(
      true,
    );

    // Reload from save and talk again
    const restored = GameEngine.deserialize(engine.serialize(), { enableRandomEvents: false });
    expect(restored.getSnapshot().relationships.length).toBe(1);

    restored.interactWithNpc(npcId);
    for (let i = 0; i < 200 && !restored.getSnapshot().activeDialogue; i += 1) {
      restored.step(0.1);
    }
    const secondDialogue = restored.getSnapshot().activeDialogue!;
    expect(secondDialogue.relationship!.meetingsCount).toBe(2);
    expect(secondDialogue.npcText).toContain('encontramos de novo');
  });

  it('increases affinity and records gift memory when gifting an inventory item', () => {
    const engine = new GameEngine({ seed: 'rel-gift-test', enableRandomEvents: false });
    // Starter inventory already has 1 cereal_bar
    expect(engine.getSnapshot().inventory.totalItems).toBe(1);

    startDialogueWithFirstNpc(engine);
    const dialogue = engine.getSnapshot().activeDialogue!;
    const giftOption = dialogue.options.find((o) => o.id === 'give_gift');
    expect(giftOption).toBeDefined();

    engine.selectDialogueOption('give_gift');
    const after = engine.getSnapshot();
    expect(after.inventory.totalItems).toBe(0);
    expect(after.relationships[0]!.affinity).toBeGreaterThanOrEqual(15);
    expect(after.relationships[0]!.tier).toBe('conhecido');
    expect(after.relationships[0]!.memories.some((m) => m.kind === 'gift')).toBe(true);
  });

  it('decreases affinity and records rude memory when choosing the rude reply', () => {
    const engine = new GameEngine({ seed: 'rel-rude-test', enableRandomEvents: false });
    startDialogueWithFirstNpc(engine);

    const dialogue = engine.getSnapshot().activeDialogue!;
    const rudeOption = dialogue.options.find((o) => o.id === 'tone_rude');
    expect(rudeOption).toBeDefined();

    engine.selectDialogueOption('tone_rude');
    const after = engine.getSnapshot();
    expect(after.relationships[0]!.affinity).toBeLessThanOrEqual(-12);
    expect(after.relationships[0]!.tier).toBe('desconfiado');
    expect(after.relationships[0]!.memories.some((m) => m.kind === 'rude')).toBe(true);
  });
});
