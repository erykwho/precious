import { describe, expect, it } from 'vitest';
import {
  EVERYDAY_EVENT_IDS,
  FOLLOW_UP_EVENT_IDS,
  GameEngine,
  MAX_PENDING_FOLLOW_UPS,
  MILESTONE_CATALOG,
  SAVE_SCHEMA_VERSION,
  createFollowUpEvent,
  evaluateLifeMilestones,
  isFollowUpEventId,
  resolveFollowUpEventChoice,
  resolveRandomEventChoice,
  sanitizeNpcMemories,
  sanitizePendingFollowUps,
} from '../src/index.js';

describe('Epoch 11 PR 11D: follow-up events, event_help memory & 3 new milestones', () => {
  it('keeps follow-up IDs strictly outside EVERYDAY_EVENT_IDS and wires delays in [1440, 2160]', () => {
    expect(FOLLOW_UP_EVENT_IDS).toEqual([
      'wallet_thanks',
      'neighbor_coffee',
      'power_crew_bonus',
      'musician_encore',
    ]);
    for (const id of FOLLOW_UP_EVENT_IDS) {
      expect(EVERYDAY_EVENT_IDS).not.toContain(id);
      expect(isFollowUpEventId(id)).toBe(true);
      const ev = createFollowUpEvent(id, 'Clara');
      expect(ev.id).toBe(id);
      expect(ev.npc).toBeNull();
      expect(ev.choices.length).toBeGreaterThanOrEqual(2);
      const res = resolveFollowUpEventChoice(id, ev.choices[0]!.id, {
        health: 80,
        energy: 70,
        hunger: 80,
        money: 50,
      });
      expect(res).not.toBeNull();
      expect(res?.killed).toBe(false);
      expect(res?.relationshipHint?.delta).toBeGreaterThan(0);
    }

    const richNeeds = { health: 90, energy: 70, hunger: 80, money: 50 };
    const wired: ReadonlyArray<[string, string, string]> = [
      ['lost_wallet', 'return_wallet', 'wallet_thanks'],
      ['neighbor_favor', 'help_bags', 'neighbor_coffee'],
      ['neighbor_emergency', 'escort_home', 'neighbor_coffee'],
      ['power_outage', 'help_crew', 'power_crew_bonus'],
      ['street_musician', 'tip', 'musician_encore'],
    ];

    for (const [eventId, choiceId, expectedFollowUp] of wired) {
      for (const roll of [0.0, 0.45, 0.99]) {
        const res = resolveRandomEventChoice(eventId, choiceId, richNeeds, roll);
        expect(res?.followUp?.eventId).toBe(expectedFollowUp);
        expect(res?.followUp?.delayMinutes).toBeGreaterThanOrEqual(1440);
        expect(res?.followUp?.delayMinutes).toBeLessThanOrEqual(2160);
        expect(res?.relationshipHint?.delta).toBeGreaterThan(0);
      }
    }
  });

  it('sanitizes pendingFollowUps strictly (allow-list, finite >= 0, dedupe id, sort, cap 8)', () => {
    expect(sanitizePendingFollowUps(null)).toEqual([]);
    expect(sanitizePendingFollowUps('bad')).toEqual([]);

    const mixed = [
      { id: 'bad-ev', eventId: 'not_real', triggerAtMinute: 200, sourceEventId: 'lost_wallet' },
      { id: 'bad-src', eventId: 'wallet_thanks', triggerAtMinute: 200, sourceEventId: 'fake' },
      { id: 'neg-min', eventId: 'wallet_thanks', triggerAtMinute: -10, sourceEventId: 'lost_wallet' },
      { id: 'nan-min', eventId: 'wallet_thanks', triggerAtMinute: Number.NaN, sourceEventId: 'lost_wallet' },
      { id: 'dup-1', eventId: 'wallet_thanks', triggerAtMinute: 500, sourceEventId: 'lost_wallet' },
      { id: 'dup-1', eventId: 'neighbor_coffee', triggerAtMinute: 100, sourceEventId: 'neighbor_favor' },
      { id: 'f-1', eventId: 'musician_encore', triggerAtMinute: 300, sourceEventId: 'street_musician', npcName: '  João  ' },
      ...Array.from({ length: 10 }, (_, idx) => ({
        id: `cap-${idx}`,
        eventId: 'power_crew_bonus',
        triggerAtMinute: 1000 + idx * 10,
        sourceEventId: 'power_outage',
      })),
    ];

    const clean = sanitizePendingFollowUps(mixed);
    expect(clean).toHaveLength(MAX_PENDING_FOLLOW_UPS);
    expect(clean[0]?.id).toBe('f-1');
    expect(clean[0]?.npcName).toBe('João');
    expect(clean[1]?.id).toBe('dup-1');
    expect(clean[1]?.eventId).toBe('wallet_thanks');
    for (let i = 1; i < clean.length; i += 1) {
      expect(clean[i]!.triggerAtMinute).toBeGreaterThanOrEqual(clean[i - 1]!.triggerAtMinute);
    }
  });

  it('round-trips pendingFollowUps and event_help memories with SAVE_SCHEMA_VERSION = 1 and triggers deterministically ahead of random rolls', () => {
    const engine = new GameEngine({
      seed: 'pr11d-followup-trigger',
      randomEventChance: 0,
      everydayEventChance: 0,
    });
    const baseSave = engine.serialize();
    expect(baseSave.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(baseSave.schemaVersion).toBe(1);
    expect(baseSave.pendingFollowUps).toBeUndefined();

    // Seed one met NPC memory so event_help memory updates it on resolution
    baseSave.npcMemories = sanitizeNpcMemories([
      {
        personaId: 'npc_0001',
        npcName: 'Helena Silva',
        npcOccupation: 'Padeira',
        npcProfile: 'extrovertido',
        affinity: 10,
        meetingsCount: 1,
        firstMetDay: 1,
        lastMetDay: 1,
        lastMetMinute: 10,
        knownTopics: [],
        memories: [{ day: 1, kind: 'first_meeting', summary: 'Nos conhecemos na praça.' }],
      },
    ]);
    baseSave.pendingFollowUps = [
      {
        id: 'followup:wallet_thanks:1',
        eventId: 'wallet_thanks',
        triggerAtMinute: 2,
        sourceEventId: 'lost_wallet',
        npcName: 'Helena Silva',
      },
    ];

    const restored = GameEngine.deserialize(baseSave, {
      enableRandomEvents: true,
      randomEventChance: 0,
      everydayEventChance: 0,
    });
    restored.setSpeed(5);

    for (let i = 0; i < 12; i += 1) {
      restored.step(0.25);
      if (restored.getSnapshot().activeEvent !== null) break;
    }

    const active = restored.getSnapshot().activeEvent;
    expect(active).not.toBeNull();
    expect(active?.id).toBe('wallet_thanks');
    expect(active?.description).toContain('Helena Silva');

    expect(restored.resolveEventChoice('share_smile')).toBe(true);
    expect(restored.getSnapshot().activeEvent).toBeNull();

    const afterSave = restored.serialize();
    expect(afterSave.pendingFollowUps).toBeUndefined();
    expect(afterSave.lifeProgressStats?.followUpsResolved).toBe(1);

    const helena = restored.getSnapshot().relationships.find((r) => r.personaId === 'npc_0001');
    expect(helena?.memories.some((m) => m.kind === 'event_help')).toBe(true);
    expect((helena?.affinity ?? 0)).toBeGreaterThan(10);

    // Confirm event_help survives save/deserialize sanitization
    const reloaded = GameEngine.deserialize(afterSave);
    const reloadedHelena = reloaded.getSnapshot().relationships.find((r) => r.personaId === 'npc_0001');
    expect(reloadedHelena?.memories.some((m) => m.kind === 'event_help')).toBe(true);
    expect(reloaded.serialize().lifeProgressStats?.followUpsResolved).toBe(1);
  });

  it('evaluates steady_hands, good_neighbor, and three_horizons accurately', () => {
    expect(MILESTONE_CATALOG.find((m) => m.id === 'steady_hands')?.title).toBe('Mão Firme');
    expect(MILESTONE_CATALOG.find((m) => m.id === 'good_neighbor')?.title).toBe('Bom Vizinho');
    expect(MILESTONE_CATALOG.find((m) => m.id === 'three_horizons')?.title).toBe('Três Horizontes');

    // 3 cities without any completed delivery must NOT unlock three_horizons
    const citiesOnly = evaluateLifeMilestones({}, {
      day: 1,
      money: 40,
      relationships: [],
      stats: {
        shiftsCompleted: 0,
        visitedCityIds: ['vila_aurora', 'porto_sol', 'serra_verde'],
        carTilesDriven: 0,
        visitedBuildingIds: [],
        eventsResolved: 0,
      },
    });
    expect(citiesOnly.milestones.find((m) => m.id === 'three_horizons')?.unlocked).toBe(false);
    expect(citiesOnly.milestones.find((m) => m.id === 'three_horizons')?.progress).toBe(3);

    const unlocked = evaluateLifeMilestones({}, {
      day: 4,
      money: 40,
      relationships: [],
      stats: {
        shiftsCompleted: 0,
        visitedCityIds: ['vila_aurora', 'porto_sol', 'serra_verde'],
        carTilesDriven: 0,
        visitedBuildingIds: [],
        eventsResolved: 3,
        deliveriesHighIntegrity: 3,
        followUpsResolved: 3,
        deliveriesCompleted: 3,
      },
    });
    const ids = unlocked.newlyUnlocked.map((m) => m.id);
    expect(ids).toContain('steady_hands');
    expect(ids).toContain('good_neighbor');
    expect(ids).toContain('three_horizons');
  });
});
