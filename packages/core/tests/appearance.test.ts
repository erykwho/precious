import { describe, expect, it } from 'vitest';
import {
  DOCTOR_APPEARANCE,
  GameEngine,
  NPC_PERSONAS,
  computeAgeMovementFactor,
  computeAgedAppearance,
  createDialogueSession,
  createHospitalDoctorDialogue,
  deriveNpcCharacterAppearance,
  generatePlayerAppearance,
  sanitizePlayerAppearance,
} from '../src/index.js';

describe('INV-BIZ-16: Procedural Player Appearance & Visual Aging', () => {
  it('generates identical appearance deterministically for the same seed and varies across new lives', () => {
    const a1 = generatePlayerAppearance('life-alpha');
    const a2 = generatePlayerAppearance('life-alpha');
    expect(a1).toEqual(a2);

    const distinctSkins = new Set<number>();
    const distinctHairStyles = new Set<string>();
    const distinctBuilds = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      const app = generatePlayerAppearance(`new-life-seed-${i}`);
      distinctSkins.add(app.skinHex);
      distinctHairStyles.add(app.hairStyle);
      distinctBuilds.add(app.bodyBuild);
      expect(app.heightScale).toBeGreaterThanOrEqual(0.92);
      expect(app.heightScale).toBeLessThanOrEqual(1.08);
    }
    expect(distinctSkins.size).toBeGreaterThanOrEqual(4);
    expect(distinctHairStyles.size).toBeGreaterThanOrEqual(4);
    expect(distinctBuilds.size).toBe(3);
  });

  it('progressively silvers hair after age 45 and gently tapers senior movement speed after 50', () => {
    const base = {
      ...generatePlayerAppearance('aging-seed'),
      hairHex: 0x18181b, // Jet black
    };
    const young = computeAgedAppearance(base, 25);
    expect(young.hairHex).toBe(base.hairHex);

    const mid = computeAgedAppearance(base, 60);
    const elder = computeAgedAppearance(base, 75);
    expect(mid.hairHex).not.toBe(base.hairHex);
    expect(elder.hairHex).not.toBe(mid.hairHex);

    // Luminance increases as hair turns silver
    const lum = (hex: number) => ((hex >> 16) & 0xff) + ((hex >> 8) & 0xff) + (hex & 0xff);
    expect(lum(mid.hairHex)).toBeGreaterThan(lum(base.hairHex));
    expect(lum(elder.hairHex)).toBeGreaterThan(lum(mid.hairHex));

    expect(computeAgeMovementFactor(25)).toBe(1);
    expect(computeAgeMovementFactor(50)).toBe(1);
    expect(computeAgeMovementFactor(65)).toBeLessThan(1);
    expect(computeAgeMovementFactor(80)).toBeCloseTo(0.84, 2);
  });

  it('persists playerAppearance across save/load and falls back deterministically for legacy saves', () => {
    const engine = new GameEngine({ seed: 'persist-appearance-life', enableRandomEvents: false });
    const snap = engine.getSnapshot();
    expect(snap.player.appearance).toEqual(generatePlayerAppearance('persist-appearance-life'));

    const saved = engine.serialize();
    expect(saved.playerAppearance).toEqual(snap.player.appearance);

    const reloaded = GameEngine.deserialize(saved);
    expect(reloaded.getSnapshot().player.appearance).toEqual(snap.player.appearance);

    // Legacy save without playerAppearance field
    const legacySave = { ...saved };
    delete legacySave.playerAppearance;
    const legacyEngine = GameEngine.deserialize(legacySave);
    expect(legacyEngine.getSnapshot().player.appearance).toEqual(
      generatePlayerAppearance('persist-appearance-life'),
    );

    // Malformed payload sanitization
    const sanitized = sanitizePlayerAppearance({ heightScale: 999, bodyBuild: 'giant' }, 'fallback-s');
    expect(sanitized.heightScale).toBeLessThanOrEqual(1.08);
    expect(['slim', 'average', 'broad']).toContain(sanitized.bodyBuild);
  });

  it('derives deterministic full anatomical NPC appearance with senior hair graying', () => {
    const persona = NPC_PERSONAS[0]!;
    const d1 = deriveNpcCharacterAppearance(persona.id, persona.appearance, persona.age);
    const d2 = deriveNpcCharacterAppearance(persona.id, persona.appearance, persona.age);
    expect(d1).toEqual(d2);
    expect(d1.skinHex).toBe(persona.appearance.skinHex);
    expect(d1.shirtHex).toBe(persona.appearance.shirtHex);

    const distinctHairStyles = new Set<string>();
    const distinctBuilds = new Set<string>();
    const distinctHeights = new Set<number>();
    for (let i = 0; i < 40; i += 1) {
      const p = NPC_PERSONAS[i]!;
      const derived = deriveNpcCharacterAppearance(p.id, p.appearance, p.age);
      distinctHairStyles.add(derived.hairStyle);
      distinctBuilds.add(derived.bodyBuild);
      distinctHeights.add(derived.heightScale);
      expect(derived.heightScale).toBeGreaterThanOrEqual(0.92);
      expect(derived.heightScale).toBeLessThanOrEqual(1.08);
    }
    expect(distinctHairStyles.size).toBeGreaterThanOrEqual(4);
    expect(distinctBuilds.size).toBe(3);
    expect(distinctHeights.size).toBeGreaterThanOrEqual(6);

    const young = deriveNpcCharacterAppearance('senior-test', { ...persona.appearance, hairHex: 0x18181b }, 28);
    const elder = deriveNpcCharacterAppearance('senior-test', { ...persona.appearance, hairHex: 0x18181b }, 72);
    const lum = (hex: number) => ((hex >> 16) & 0xff) + ((hex >> 8) & 0xff) + (hex & 0xff);
    expect(lum(elder.hairHex)).toBeGreaterThan(lum(young.hairHex));
  });

  it('populates npcAppearance in resident and hospital doctor dialogue sessions', () => {
    const persona = NPC_PERSONAS[3]!;
    const session = createDialogueSession('npc_test_3', persona, 10, 42);
    expect(session.npcAppearance).toEqual(persona.appearance);

    const doctorSession = createHospitalDoctorDialogue('Dr. Teste', 'exhaustion', 0, false);
    expect(doctorSession.npcAppearance).toEqual(DOCTOR_APPEARANCE);
  });
});
