import { describe, expect, it } from 'vitest';
import {
  DIALOGUE_DICTIONARY,
  GameEngine,
  NPC_PERSONAS,
  NPC_PROFILE_LABELS,
  NpcProfile,
} from '../src/index.js';

describe('INV-BIZ-08: 100 NPC personas, autonomous residents, and profile dialogues', () => {
  it('defines exactly 100 unique NPC personas covering all 10 personality profiles', () => {
    expect(NPC_PERSONAS).toHaveLength(100);

    const ids = new Set(NPC_PERSONAS.map((p) => p.id));
    const names = new Set(NPC_PERSONAS.map((p) => p.name));
    const profiles = new Set(NPC_PERSONAS.map((p) => p.profile));

    expect(ids.size).toBe(100);
    expect(names.size).toBe(100);
    expect(profiles.size).toBe(Object.keys(NPC_PROFILE_LABELS).length);

    // Every profile in the dictionary must have rich greetings, topics, and farewells
    for (const profile of Object.keys(NPC_PROFILE_LABELS) as NpcProfile[]) {
      const pack = DIALOGUE_DICTIONARY[profile];
      expect(pack.greetings.morning.length).toBeGreaterThanOrEqual(3);
      expect(pack.greetings.afternoon.length).toBeGreaterThanOrEqual(3);
      expect(pack.greetings.night.length).toBeGreaterThanOrEqual(3);
      expect(pack.topics.routine.length).toBeGreaterThanOrEqual(3);
      expect(pack.topics.work.length).toBeGreaterThanOrEqual(3);
      expect(pack.topics.hobby.length).toBeGreaterThanOrEqual(3);
      expect(pack.topics.neighborhood.length).toBeGreaterThanOrEqual(3);
      expect(pack.topics.advice.length).toBeGreaterThanOrEqual(3);
      expect(pack.farewells.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('spawns resident NPCs tied to neighbor houses and moves them slowly along streets', () => {
    const engine = new GameEngine({ seed: 'npc-stroll', enableRandomEvents: false });
    const initial = engine.getSnapshot();

    expect(initial.npcs.length).toBeGreaterThanOrEqual(3);
    for (const npc of initial.npcs) {
      expect(npc.homeBuildingId).toContain('neighbor_house:');
    }

    const startPositions = new Map(initial.npcs.map((n) => [n.id, { x: n.x, y: n.y }]));

    // Advance 15 real seconds -> NPCs should wake from idle and stroll slowly
    for (let i = 0; i < 60; i += 1) {
      engine.step(0.25);
    }

    const after = engine.getSnapshot();
    const movedCount = after.npcs.filter((n) => {
      const prev = startPositions.get(n.id);
      return prev && (Math.abs(n.x - prev.x) > 0.1 || Math.abs(n.y - prev.y) > 0.1);
    }).length;

    expect(movedCount).toBeGreaterThan(0);
  });

  it('allows interacting with an NPC, selecting multiple dialogue replies, and closing conversation', () => {
    const engine = new GameEngine({ seed: 'npc-talk', enableRandomEvents: false });
    const initial = engine.getSnapshot();
    const targetNpc = initial.npcs[0]!;

    expect(engine.interactWithNpc(targetNpc.id)).toBe(true);

    // Walk until dialogue opens
    for (let i = 0; i < 100 && !engine.getSnapshot().activeDialogue; i += 1) {
      engine.step(0.2);
    }

    const opened = engine.getSnapshot();
    expect(opened.activeDialogue).not.toBeNull();
    expect(opened.activeDialogue?.npcId).toBe(targetNpc.id);
    expect(opened.activeDialogue?.options.length).toBeGreaterThanOrEqual(2);

    // Pick a non-farewell topic option
    const topicOpt = opened.activeDialogue!.options.find((o) => o.tone !== 'farewell')!;
    expect(engine.selectDialogueOption(topicOpt.id)).toBe(true);

    const turn1 = engine.getSnapshot();
    expect(turn1.activeDialogue).not.toBeNull();
    expect(turn1.activeDialogue?.turn).toBe(1);
    expect(turn1.activeDialogue?.npcText).not.toBe(opened.activeDialogue?.npcText);

    // Pick farewell -> closes dialogue and frees NPC
    expect(engine.selectDialogueOption('farewell')).toBe(true);
    expect(engine.getSnapshot().activeDialogue).toBeNull();
  });
});
