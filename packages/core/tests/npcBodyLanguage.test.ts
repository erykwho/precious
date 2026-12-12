import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/index.js';

describe('INV-BIZ-08 & INV-BIZ-13: NPC Live Body Language Cues', () => {
  it('triggers flinch when player approaches armed and wave when player approaches a close friend', () => {
    const engine = new GameEngine({ seed: 'body-language-test', enableRandomEvents: false });
    for (let i = 0; i < 8; i += 1) {
      engine.step(0.1);
    }
    const npcs = engine.getSnapshot().npcs;
    expect(npcs.length).toBeGreaterThan(0);
    const target = npcs[0]!;

    // Place player 3 tiles away from target with an equipped weapon -> NPC should flinch
    const armedSave = engine.serialize();
    armedSave.playerX = target.x - 3;
    armedSave.playerY = target.y;
    armedSave.tileX = Math.round(target.x - 3);
    armedSave.tileY = Math.round(target.y);
    armedSave.inventoryItems = [
      ...(armedSave.inventoryItems ?? []),
      { itemId: 'pocket_knife', quantity: 1 },
    ];
    armedSave.equippedWeaponId = 'pocket_knife';

    const armedEngine = GameEngine.deserialize(armedSave, { enableRandomEvents: false });
    for (let i = 0; i < 4; i += 1) {
      armedEngine.step(0.05);
    }
    const nearbyArmed = armedEngine
      .getSnapshot()
      .npcs.find((n) => Math.hypot(n.x - armedEngine.getSnapshot().player.x, n.y - armedEngine.getSnapshot().player.y) <= 7.5);
    expect(nearbyArmed).toBeDefined();
    expect(nearbyArmed!.socialCue).toBe('flinch');

    // Now disarm and make that NPC an 'amigo' -> NPC should wave!
    const friendSave = armedEngine.serialize();
    friendSave.equippedWeaponId = null;
    friendSave.npcMemories = [
      {
        personaId: nearbyArmed!.personaId,
        npcName: nearbyArmed!.name,
        npcOccupation: nearbyArmed!.occupation,
        npcProfile: nearbyArmed!.profile,
        affinity: 55,
        tier: 'amigo',
        tierLabel: 'Amigo',
        meetingsCount: 4,
        firstMetDay: 1,
        lastMetDay: 1,
        lastMetMinute: 500,
        knownTopics: ['routine'],
        memories: [{ day: 1, kind: 'first_meeting', summary: 'Nos conhecemos.' }],
      },
    ];
    const friendEngine = GameEngine.deserialize(friendSave, { enableRandomEvents: false });
    for (let i = 0; i < 4; i += 1) {
      friendEngine.step(0.05);
    }
    const friendSnap = friendEngine
      .getSnapshot()
      .npcs.find((n) => n.personaId === nearbyArmed!.personaId);
    expect(friendSnap).toBeDefined();
    expect(friendSnap!.socialCue).toBe('wave');
  });
});
