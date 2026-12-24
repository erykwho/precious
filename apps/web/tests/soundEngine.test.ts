import { describe, expect, it } from 'vitest';
import { GameEngine, type TileKind } from '@precious/core';
import { ProceduralSoundEngine, resolveFootstepSurface } from '../src/audio/soundEngine';

describe('ProceduralSoundEngine (Web Audio soundscape)', () => {
  it('toggles enabled state, clamps mixer channel volumes, and safely no-ops in headless mode', () => {
    const audio = new ProceduralSoundEngine();
    expect(audio.isEnabled()).toBe(true);

    audio.setEnabled(false);
    expect(audio.isEnabled()).toBe(false);
    audio.setEnabled(true);
    expect(audio.isEnabled()).toBe(true);

    audio.setVolumes({ master: 1.8, ambience: -0.5, sfx: 0.4, ui: Number.NaN });
    expect(audio.getVolumes()).toEqual({ master: 1, ambience: 0, sfx: 0.4, ui: 0 });

    const engine = new GameEngine({ seed: 'audio-headless-test', enableRandomEvents: false });
    const snap = engine.getSnapshot();
    const surfaces: Array<TileKind | null> = [
      'road',
      'bridge',
      'sidewalk',
      'grass',
      'park',
      'forest',
      'floor_wood',
      'floor_tile',
      'floor_carpet',
      null,
    ];

    expect(() => audio.unlock()).not.toThrow();
    for (const surface of surfaces) {
      expect(() => audio.sync(snap, 0.016, surface)).not.toThrow();
    }
    expect(() => audio.playUiClick()).not.toThrow();
    expect(() => audio.playUiHover()).not.toThrow();
    expect(() => audio.playUiConfirm()).not.toThrow();
    expect(() => audio.playUiOpen()).not.toThrow();
    expect(() => audio.playUiClose()).not.toThrow();
    expect(() => audio.playPageTurn()).not.toThrow();
    expect(() => audio.playPurchase()).not.toThrow();
    expect(() => audio.playConsumeItem()).not.toThrow();
    expect(() => audio.playMilestone()).not.toThrow();
    expect(() => audio.playDoorLatch()).not.toThrow();
    expect(() => audio.playDoorLock()).not.toThrow();
    expect(() => audio.playDoorKnock()).not.toThrow();
    expect(() => audio.playSwitchClick()).not.toThrow();
    expect(() => audio.playCarAction('refuel')).not.toThrow();
    expect(() => audio.playWaterSip()).not.toThrow();
    expect(() => audio.playCrashImpact(5.2, 'rigid_structure')).not.toThrow();
    expect(() => audio.playSeatbeltClick(true)).not.toThrow();

    const metrics = audio.getAudioDebugMetrics();
    expect(metrics.initialized).toBe(false);
    expect(metrics.contextState).toBe('uninitialized');
    expect(metrics.lifeSeed).toBe('audio-headless-test');

    expect(() => audio.destroy()).not.toThrow();
  });

  it('maps world tiles accurately to surface-specific footstep profiles', () => {
    expect(resolveFootstepSurface('road', false)).toBe('asphalt');
    expect(resolveFootstepSurface('bridge', false)).toBe('asphalt');
    expect(resolveFootstepSurface('sidewalk', false)).toBe('concrete');
    expect(resolveFootstepSurface('grass', false)).toBe('grass');
    expect(resolveFootstepSurface('park', false)).toBe('grass');
    expect(resolveFootstepSurface('forest', false)).toBe('grass');
    expect(resolveFootstepSurface('floor_wood', true)).toBe('wood');
    expect(resolveFootstepSurface('floor_parquet', true)).toBe('wood');
    expect(resolveFootstepSurface('floor_tile', true)).toBe('tile');
    expect(resolveFootstepSurface('floor_checkered', true)).toBe('tile');
    expect(resolveFootstepSurface('floor_carpet', true)).toBe('carpet');
    expect(resolveFootstepSurface(null, true)).toBe('wood');
    expect(resolveFootstepSurface(null, false)).toBe('concrete');
    expect(resolveFootstepSurface('grass', false, true)).toBe('gravel');
    expect(resolveFootstepSurface('sidewalk', false, true)).toBe('gravel');
    expect(resolveFootstepSurface('grass', true, true)).toBe('grass');
  });
});
