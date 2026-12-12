import { describe, expect, it } from 'vitest';
import { GameEngine } from '@precious/core';
import { ProceduralSoundEngine } from '../src/audio/soundEngine';

describe('ProceduralSoundEngine (Web Audio soundscape)', () => {
  it('toggles enabled state cleanly and safely no-ops sync/unlock/destroy in headless environments', () => {
    const audio = new ProceduralSoundEngine();
    expect(audio.isEnabled()).toBe(true);

    audio.setEnabled(false);
    expect(audio.isEnabled()).toBe(false);
    audio.setEnabled(true);
    expect(audio.isEnabled()).toBe(true);

    const engine = new GameEngine({ seed: 'audio-headless-test', enableRandomEvents: false });
    const snap = engine.getSnapshot();

    expect(() => audio.unlock()).not.toThrow();
    expect(() => audio.sync(snap, 0.016)).not.toThrow();
    expect(() => audio.destroy()).not.toThrow();
  });
});
