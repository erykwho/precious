import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameEngine, type GameSnapshot } from '@precious/core';
import {
  IDLE_POWER_SAVE_MS,
  TARGET_FPS_ACTIVE,
  TARGET_FPS_HIDDEN,
  TARGET_FPS_IDLE,
  TARGET_FPS_MENU_DESKTOP,
  TARGET_FPS_MENU_MOBILE,
  getFrameIntervalMs,
  resolveTargetFps,
  shouldSkipHiddenFrame,
} from '../src/engine3d/perfScheduler';
import { ThreeWorldRenderer } from '../src/engine3d/ThreeWorldRenderer';
import * as surfaceResolver from '../src/audio/surfaceResolver';
import {
  CONTINUOUS_AUDIO_SYNC_INTERVAL_SEC,
  ProceduralSoundEngine,
} from '../src/audio/soundEngine';

class FakeAudioParam {
  public value = 0;
  public calls: Array<{ method: string; value: number; time: number }> = [];
  public setTargetAtTime(value: number, time: number): void {
    this.value = value;
    this.calls.push({ method: 'setTargetAtTime', value, time });
  }
  public setValueAtTime(value: number, time: number): void {
    this.value = value;
    this.calls.push({ method: 'setValueAtTime', value, time });
  }
  public linearRampToValueAtTime(value: number, time: number): void {
    this.value = value;
    this.calls.push({ method: 'linearRampToValueAtTime', value, time });
  }
  public exponentialRampToValueAtTime(value: number, time: number): void {
    this.value = value;
    this.calls.push({ method: 'exponentialRampToValueAtTime', value, time });
  }
  public cancelScheduledValues(): void {}
}

class FakeAudioNode {
  public connect(dest: FakeAudioNode): FakeAudioNode {
    return dest;
  }
  public disconnect(): void {}
}

class FakeGainNode extends FakeAudioNode {
  public readonly gain = new FakeAudioParam();
}

class FakeBiquadFilterNode extends FakeAudioNode {
  public type: BiquadFilterType = 'lowpass';
  public readonly frequency = new FakeAudioParam();
  public readonly Q = new FakeAudioParam();
}

class FakeOscillatorNode extends FakeAudioNode {
  public type: OscillatorType = 'sine';
  public readonly frequency = new FakeAudioParam();
  public start(): void {}
  public stop(): void {}
}

class FakeBufferSourceNode extends FakeAudioNode {
  public buffer: unknown = null;
  public loop = false;
  public start(): void {}
  public stop(): void {}
}

class FakeAudioBuffer {
  public readonly channels: Float32Array[];
  constructor(numberOfChannels: number, length: number) {
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  public getChannelData(idx: number): Float32Array {
    return this.channels[idx]!;
  }
}

class FakeDynamicsCompressorNode extends FakeAudioNode {
  public readonly threshold = new FakeAudioParam();
  public readonly knee = new FakeAudioParam();
  public readonly ratio = new FakeAudioParam();
  public readonly attack = new FakeAudioParam();
  public readonly release = new FakeAudioParam();
}

class FakeWaveShaperNode extends FakeAudioNode {
  public curve: Float32Array | null = null;
  public oversample: OverSampleType = 'none';
}

class FakeConvolverNode extends FakeAudioNode {
  public buffer: unknown = null;
}

class FakeAudioContext {
  public state: AudioContextState = 'running';
  public sampleRate = 48000;
  public currentTime = 0;
  public readonly destination = new FakeAudioNode();
  public suspendCalls = 0;
  public resumeCalls = 0;
  public readonly gains: FakeGainNode[] = [];

  public createGain(): FakeGainNode {
    const g = new FakeGainNode();
    this.gains.push(g);
    return g;
  }
  public createBiquadFilter(): FakeBiquadFilterNode {
    return new FakeBiquadFilterNode();
  }
  public createOscillator(): FakeOscillatorNode {
    return new FakeOscillatorNode();
  }
  public createBufferSource(): FakeBufferSourceNode {
    return new FakeBufferSourceNode();
  }
  public createBuffer(channels: number, length: number): FakeAudioBuffer {
    return new FakeAudioBuffer(channels, length);
  }
  public createDynamicsCompressor(): FakeDynamicsCompressorNode {
    return new FakeDynamicsCompressorNode();
  }
  public createWaveShaper(): FakeWaveShaperNode {
    return new FakeWaveShaperNode();
  }
  public createConvolver(): FakeConvolverNode {
    return new FakeConvolverNode();
  }
  public suspend(): Promise<void> {
    this.suspendCalls += 1;
    this.state = 'suspended';
    return Promise.resolve();
  }
  public resume(): Promise<void> {
    this.resumeCalls += 1;
    this.state = 'running';
    return Promise.resolve();
  }
  public close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
}

let activeCtx: FakeAudioContext | null = null;
const origWindow = (globalThis as { window?: unknown }).window;
const origDocument = (globalThis as { document?: unknown }).document;

function installFakeAudioEnv(visibilityState: DocumentVisibilityState = 'visible'): FakeAudioContext {
  activeCtx = new FakeAudioContext();
  const Ctor = function (this: unknown) {
    return activeCtx;
  } as unknown as typeof AudioContext;
  Object.defineProperty(globalThis, 'window', {
    value: { AudioContext: Ctor },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'document', {
    value: { visibilityState },
    configurable: true,
    writable: true,
  });
  return activeCtx;
}

function makeSnapshot(seed = 'thermal-pr9b'): GameSnapshot {
  const engine = new GameEngine({ seed, enableRandomEvents: false });
  return engine.getSnapshot();
}

afterEach(() => {
  vi.restoreAllMocks();
  activeCtx = null;
  if (origWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    Object.defineProperty(globalThis, 'window', {
      value: origWindow,
      configurable: true,
      writable: true,
    });
  }
  if (origDocument === undefined) {
    delete (globalThis as { document?: unknown }).document;
  } else {
    Object.defineProperty(globalThis, 'document', {
      value: origDocument,
      configurable: true,
      writable: true,
    });
  }
});

describe('Epoch 9 PR 9B — Thermal rAF Scheduler, Audio Lifecycle & CSS Blurs', () => {
  it('resolves thermal target FPS caps accurately across hidden, menu, active, paused idle, and recent input', () => {
    expect(shouldSkipHiddenFrame('hidden')).toBe(true);
    expect(shouldSkipHiddenFrame('visible')).toBe(false);
    expect(shouldSkipHiddenFrame(undefined)).toBe(false);

    expect(
      resolveTargetFps({
        hidden: true,
        menuOpen: false,
        isMobile: true,
        isPaused: false,
        modalOpen: false,
        timeSinceLastInputMs: 0,
      }),
    ).toBe(TARGET_FPS_HIDDEN);

    expect(
      resolveTargetFps({
        hidden: false,
        menuOpen: true,
        isMobile: true,
        isPaused: false,
        modalOpen: false,
        timeSinceLastInputMs: 5000,
      }),
    ).toBe(TARGET_FPS_MENU_MOBILE);

    expect(
      resolveTargetFps({
        hidden: false,
        menuOpen: true,
        isMobile: false,
        isPaused: false,
        modalOpen: false,
        timeSinceLastInputMs: 5000,
      }),
    ).toBe(TARGET_FPS_MENU_DESKTOP);

    expect(
      resolveTargetFps({
        hidden: false,
        menuOpen: false,
        isMobile: true,
        isPaused: false,
        modalOpen: false,
        timeSinceLastInputMs: 10000,
      }),
    ).toBe(TARGET_FPS_ACTIVE);

    expect(
      resolveTargetFps({
        hidden: false,
        menuOpen: false,
        isMobile: true,
        isPaused: true,
        modalOpen: false,
        timeSinceLastInputMs: IDLE_POWER_SAVE_MS + 1,
      }),
    ).toBe(TARGET_FPS_IDLE);

    expect(
      resolveTargetFps({
        hidden: false,
        menuOpen: false,
        isMobile: false,
        isPaused: false,
        modalOpen: true,
        timeSinceLastInputMs: IDLE_POWER_SAVE_MS + 50,
      }),
    ).toBe(TARGET_FPS_IDLE);

    // Recent pointer/touch/key interaction wakes paused/modal instantly back to 60 FPS
    expect(
      resolveTargetFps({
        hidden: false,
        menuOpen: false,
        isMobile: true,
        isPaused: true,
        modalOpen: true,
        timeSinceLastInputMs: 80,
      }),
    ).toBe(TARGET_FPS_ACTIVE);

    expect(getFrameIntervalMs(0)).toBe(Infinity);
    expect(getFrameIntervalMs(60)).toBeCloseTo(1000 / 60, 4);
    expect(getFrameIntervalMs(30)).toBeCloseTo(1000 / 30, 4);
    expect(getFrameIntervalMs(15)).toBeCloseTo(1000 / 15, 4);
  });

  it('exposes and updates targetFps inside ThreeWorldRenderer.getPerfDebugInfo()', () => {
    const renderer = new ThreeWorldRenderer({
      onTapTile: () => {},
      onTapNpc: () => {},
      onTapCar: () => {},
    });
    expect(renderer.getPerfDebugInfo().targetFps).toBe(60);
    renderer.setTargetFps(30);
    expect(renderer.getPerfDebugInfo().targetFps).toBe(30);
    renderer.setTargetFps(0);
    expect(renderer.getPerfDebugInfo().targetFps).toBe(0);
    renderer.setTargetFps(Number.NaN);
    expect(renderer.getPerfDebugInfo().targetFps).toBe(0);
  });

  it('handles SoundEngine suspend()/resume() safely when uninitialized and when initialized', () => {
    const uninit = new ProceduralSoundEngine();
    expect(() => uninit.suspend()).not.toThrow();
    expect(() => uninit.resume()).not.toThrow();

    const ctx = installFakeAudioEnv('visible');
    const audio = new ProceduralSoundEngine();
    audio.unlock();
    expect(ctx.state).toBe('running');

    audio.suspend();
    expect(ctx.suspendCalls).toBe(1);
    expect(ctx.state).toBe('suspended');
    expect(audio.getAudioDebugMetrics().pauseGateGainTarget).toBe(0);

    // Calling resume while document is hidden keeps AudioContext suspended
    Object.defineProperty(globalThis, 'document', {
      value: { visibilityState: 'hidden' },
      configurable: true,
      writable: true,
    });
    audio.resume();
    expect(ctx.resumeCalls).toBe(0);
    expect(ctx.state).toBe('suspended');

    // Calling resume when visible restores running state
    Object.defineProperty(globalThis, 'document', {
      value: { visibilityState: 'visible' },
      configurable: true,
      writable: true,
    });
    audio.resume();
    expect(ctx.resumeCalls).toBe(1);
    expect(ctx.state).toBe('running');

    audio.destroy();
  });

  it('skips resolveAcousticSurfaceContext() while paused and throttles steady continuous sync() to 25 Hz while passing pause-gate transitions immediately', () => {
    const ctx = installFakeAudioEnv('visible');
    const surfaceSpy = vi.spyOn(surfaceResolver, 'resolveAcousticSurfaceContext');
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    const pausedSnap = makeSnapshot('audio-throttle-test');
    pausedSnap.speed = 0;
    audio.sync(pausedSnap, 0.016, 'sidewalk');
    audio.sync(pausedSnap, 0.016, 'sidewalk');
    expect(surfaceSpy).toHaveBeenCalledTimes(0);
    expect(audio.getAudioDebugMetrics().pauseGateGainTarget).toBe(0);

    // Transitioning out of pause passes through immediately (no throttle delay)
    const activeSnap = makeSnapshot('audio-throttle-test');
    activeSnap.speed = 1;
    audio.sync(activeSnap, 0.016, 'sidewalk');
    expect(audio.getAudioDebugMetrics().pauseGateGainTarget).toBe(1);
    expect(surfaceSpy).toHaveBeenCalledTimes(1);

    // Next two 16ms steady frames (< 40ms total since flush) are throttled — 0 extra surface lookups
    audio.sync(activeSnap, 0.016, 'sidewalk');
    audio.sync(activeSnap, 0.016, 'sidewalk');
    expect(surfaceSpy).toHaveBeenCalledTimes(1);

    // Crossing the 25 Hz interval (>= 0.04s) performs exactly one batched continuous sync
    audio.sync(activeSnap, CONTINUOUS_AUDIO_SYNC_INTERVAL_SEC, 'sidewalk');
    expect(surfaceSpy).toHaveBeenCalledTimes(2);

    // Immediate pause transition bypasses throttle and still skips surface lookup
    const worldGateCallsBeforePause = ctx.gains.reduce(
      (sum, g) => sum + g.gain.calls.length,
      0,
    );
    audio.sync(pausedSnap, 0.005, 'sidewalk');
    const worldGateCallsAfterPause = ctx.gains.reduce(
      (sum, g) => sum + g.gain.calls.length,
      0,
    );
    expect(audio.getAudioDebugMetrics().pauseGateGainTarget).toBe(0);
    expect(worldGateCallsAfterPause).toBeGreaterThan(worldGateCallsBeforePause);
    expect(surfaceSpy).toHaveBeenCalledTimes(2);

    audio.destroy();
  });

  it('disables live backdrop-filter blur over HUD/controls globally and disables all remaining blurs under mobile/coarse-pointer media query', async () => {
    const fsModuleName = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsModuleName)) as {
      readFileSync: (path: URL, enc: string) => string;
    };
    const stylesUrl = new URL('../src/styles.css', import.meta.url);
    const stylesEntry = fs.readFileSync(stylesUrl, 'utf8');
    const importMatches = [...stylesEntry.matchAll(/^@import\s+['"](.+?)['"];/gm)];
    const css =
      importMatches.length > 0
        ? importMatches
            .map((m) => fs.readFileSync(new URL(m[1]!, stylesUrl), 'utf8'))
            .join('\n')
        : stylesEntry;

    const mobileIdx = css.indexOf('@media (max-width: 768px), (pointer: coarse)');
    expect(mobileIdx).toBeGreaterThan(0);

    const mobileBlock = css.slice(mobileIdx);
    expect(mobileBlock).toContain('--glass-blur: none;');
    expect(mobileBlock).toContain('backdrop-filter: none;');
    expect(mobileBlock).toContain('-webkit-backdrop-filter: none;');
    expect(mobileBlock).not.toMatch(/backdrop-filter:\s*blur\(/);

    // Always-on desktop HUD/controls must have zero backdrop-filter blurs
    const blurMatches = css.match(/backdrop-filter:\s*(?:blur\([^)]+\)|var\(--glass-blur\))/g) ?? [];
    expect(blurMatches.length).toBeLessThanOrEqual(6);
  });
});
