import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  HOSPITAL_DOCTOR_NPC_ID,
  getFixedWorld,
} from '../src/index.js';

describe('INV-BIZ-04: Critical Health Fainting, Hospital Rescue & Resident Doctor', () => {
  it('expands Hospital Saúde Vital to 7x5 with 2 medical beds', () => {
    const fixed = getFixedWorld();
    const hospital = fixed.buildings.find((b) => b.kind === 'clinic');
    expect(hospital).toBeDefined();
    expect(hospital!.name).toBe('Hospital Saúde Vital');
    expect(hospital!.maxTx - hospital!.minTx + 1).toBe(7);
    expect(hospital!.maxTy - hospital!.minTy + 1).toBe(5);

    const beds = fixed.furniture.filter(
      (f) => f.buildingId === hospital!.id && f.kind === 'medical_bed',
    );
    expect(beds.length).toBeGreaterThanOrEqual(2);
  });

  it('faints and wakes up lying on a Hospital bed with a Doctor explaining the diagnosis when NPCs are nearby', () => {
    const engine = new GameEngine({ seed: 'hospital-rescue-test', enableRandomEvents: false });
    // Step briefly so nearby NPCs are active on the street
    for (let i = 0; i < 6; i += 1) {
      engine.step(0.1);
    }
    const npcs = engine.getSnapshot().npcs;
    expect(npcs.length).toBeGreaterThan(0);
    const nearbyNpc = npcs[0]!;

    // Place player near that NPC with critical health and starvation
    const saved = engine.serialize();
    saved.playerX = nearbyNpc.x - 1;
    saved.playerY = nearbyNpc.y;
    saved.tileX = Math.round(nearbyNpc.x - 1);
    saved.tileY = Math.round(nearbyNpc.y);
    saved.needs.health = 4;
    saved.needs.hunger = 0;
    const rescuedEngine = GameEngine.deserialize(saved, { enableRandomEvents: false });

    rescuedEngine.step(0.1);

    const snap = rescuedEngine.getSnapshot();
    expect(snap.status).toBe('alive');
    expect(snap.player.consciousness).toBe('hospital_recovery');
    expect(snap.player.posture).toBe('lying');
    expect(snap.player.needs.health).toBeGreaterThanOrEqual(35);
    expect(snap.hospitalDoctor).not.toBeNull();
    expect(snap.activeDialogue).not.toBeNull();
    expect(snap.activeDialogue?.npcId).toBe(HOSPITAL_DOCTOR_NPC_ID);
    expect(snap.activeDialogue?.npcText.toLowerCase()).toContain('desnutri');

    // Ask doctor for advice, then discharge
    expect(rescuedEngine.selectDialogueOption('hospital:ask_advice')).toBe(true);
    expect(rescuedEngine.getSnapshot().activeDialogue?.turn).toBe(2);

    expect(rescuedEngine.selectDialogueOption('hospital:discharge')).toBe(true);
    const afterDischarge = rescuedEngine.getSnapshot();
    expect(afterDischarge.activeDialogue).toBeNull();
    expect(afterDischarge.hospitalDoctor).toBeNull();
    expect(afterDischarge.player.consciousness).toBe('awake');
    expect(afterDischarge.player.posture).toBe('standing');
  });

  it('triggers permadeath when collapsing completely alone far from any NPC', () => {
    const engine = new GameEngine({ seed: 'alone-collapse-test', enableRandomEvents: false });
    const saved = engine.serialize();
    // Rural isolated tile far from all 3 cities and NPCs
    saved.playerX = 110;
    saved.playerY = 110;
    saved.tileX = 110;
    saved.tileY = 110;
    saved.needs.hunger = 0;
    saved.needs.health = 1;

    const isolated = GameEngine.deserialize(saved, { enableRandomEvents: false });
    for (let i = 0; i < 300; i += 1) {
      isolated.step(0.25);
    }

    const snap = isolated.getSnapshot();
    expect(snap.status).toBe('dead');
    expect(snap.summary?.causeOfDeath).toBe('starvation');
  });
});
