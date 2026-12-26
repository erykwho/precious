import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GameEngine,
  type Chunk,
  type GameSnapshot,
  type VehicleTierId,
  type WorldInteractionKind,
} from '@precious/core';
import {
  isBookItem,
  playWorldInteractionSound,
  shouldPlayPointerHover,
} from '../src/audio/interactionAudio';
import {
  computeDistanceAttenuation,
  computeDopplerRatio,
  createSoftClipCurve,
  generateImpulseResponse,
  generateNoiseBuffers,
  resolveOcclusionPreset,
} from '../src/audio/dspUtils';
import { ProceduralSoundEngine, resolveFootstepSurface } from '../src/audio/soundEngine';
import { resolveAcousticSurfaceContext } from '../src/audio/surfaceResolver';
import { VEHICLE_AUDIO_PROFILES } from '../src/audio/vehicleSynth';

interface ParamCall {
  method: 'setTargetAtTime' | 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime';
  value: number;
  time: number;
  timeConstant?: number;
}

class FakeAudioParam {
  public value = 0;
  public calls: ParamCall[] = [];

  public setTargetAtTime(value: number, startTime: number, timeConstant: number): void {
    this.value = value;
    this.calls.push({ method: 'setTargetAtTime', value, time: startTime, timeConstant });
  }

  public setValueAtTime(value: number, startTime: number): void {
    this.value = value;
    this.calls.push({ method: 'setValueAtTime', value, time: startTime });
  }

  public linearRampToValueAtTime(value: number, endTime: number): void {
    this.value = value;
    this.calls.push({ method: 'linearRampToValueAtTime', value, time: endTime });
  }

  public exponentialRampToValueAtTime(value: number, endTime: number): void {
    this.value = value;
    this.calls.push({ method: 'exponentialRampToValueAtTime', value, time: endTime });
  }

  public cancelScheduledValues(): void {
    // no-op
  }
}

class FakeAudioNode {
  public readonly kind: string;
  public readonly connections: FakeAudioNode[] = [];
  public disconnected = false;

  constructor(kind: string) {
    this.kind = kind;
  }

  public connect(dest: FakeAudioNode): FakeAudioNode {
    this.connections.push(dest);
    return dest;
  }

  public disconnect(): void {
    this.disconnected = true;
  }
}

class FakeGainNode extends FakeAudioNode {
  public readonly gain = new FakeAudioParam();
  constructor() {
    super('GainNode');
  }
}

class FakeBiquadFilterNode extends FakeAudioNode {
  public type: BiquadFilterType = 'lowpass';
  public readonly frequency = new FakeAudioParam();
  public readonly Q = new FakeAudioParam();
  constructor() {
    super('BiquadFilterNode');
  }
}

class FakeOscillatorNode extends FakeAudioNode {
  public type: OscillatorType = 'sine';
  public readonly frequency = new FakeAudioParam();
  public startedAt: number | null = null;
  public stoppedAt: number | null = null;
  constructor() {
    super('OscillatorNode');
  }
  public start(when = 0): void {
    this.startedAt = when;
  }
  public stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class FakeBufferSourceNode extends FakeAudioNode {
  public buffer: FakeAudioBuffer | null = null;
  public loop = false;
  public startedAt: number | null = null;
  public stoppedAt: number | null = null;
  constructor() {
    super('BufferSourceNode');
  }
  public start(when = 0): void {
    this.startedAt = when;
  }
  public stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class FakeWaveShaperNode extends FakeAudioNode {
  public curve: Float32Array | null = null;
  public oversample: OverSampleType = 'none';
  constructor() {
    super('WaveShaperNode');
  }
}

class FakeConvolverNode extends FakeAudioNode {
  public buffer: FakeAudioBuffer | null = null;
  constructor() {
    super('ConvolverNode');
  }
}

class FakeStereoPannerNode extends FakeAudioNode {
  public readonly pan = new FakeAudioParam();
  constructor() {
    super('StereoPannerNode');
  }
}

class FakeDynamicsCompressorNode extends FakeAudioNode {
  public readonly threshold = new FakeAudioParam();
  public readonly knee = new FakeAudioParam();
  public readonly ratio = new FakeAudioParam();
  public readonly attack = new FakeAudioParam();
  public readonly release = new FakeAudioParam();
  constructor() {
    super('DynamicsCompressorNode');
  }
}

class FakeAudioBuffer {
  public readonly numberOfChannels: number;
  public readonly length: number;
  public readonly sampleRate: number;
  private readonly channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  public getChannelData(channel: number): Float32Array {
    return this.channels[channel]!;
  }
}

class FakeAudioContext {
  public state: AudioContextState = 'running';
  public sampleRate = 48000;
  public currentTime = 0;
  public readonly destination = new FakeAudioNode('DestinationNode');
  public closed = false;

  public gains: FakeGainNode[] = [];
  public filters: FakeBiquadFilterNode[] = [];
  public oscillators: FakeOscillatorNode[] = [];
  public bufferSources: FakeBufferSourceNode[] = [];
  public waveShapers: FakeWaveShaperNode[] = [];
  public convolvers: FakeConvolverNode[] = [];
  public panners: FakeStereoPannerNode[] = [];
  public compressors: FakeDynamicsCompressorNode[] = [];

  public createGain(): FakeGainNode {
    const n = new FakeGainNode();
    this.gains.push(n);
    return n;
  }
  public createBiquadFilter(): FakeBiquadFilterNode {
    const n = new FakeBiquadFilterNode();
    this.filters.push(n);
    return n;
  }
  public createOscillator(): FakeOscillatorNode {
    const n = new FakeOscillatorNode();
    this.oscillators.push(n);
    return n;
  }
  public createBufferSource(): FakeBufferSourceNode {
    const n = new FakeBufferSourceNode();
    this.bufferSources.push(n);
    return n;
  }
  public createWaveShaper(): FakeWaveShaperNode {
    const n = new FakeWaveShaperNode();
    this.waveShapers.push(n);
    return n;
  }
  public createConvolver(): FakeConvolverNode {
    const n = new FakeConvolverNode();
    this.convolvers.push(n);
    return n;
  }
  public createStereoPanner(): FakeStereoPannerNode {
    const n = new FakeStereoPannerNode();
    this.panners.push(n);
    return n;
  }
  public createDynamicsCompressor(): FakeDynamicsCompressorNode {
    const n = new FakeDynamicsCompressorNode();
    this.compressors.push(n);
    return n;
  }
  public createBuffer(channels: number, length: number, sampleRate: number): FakeAudioBuffer {
    return new FakeAudioBuffer(channels, length, sampleRate);
  }
  public resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }
  public close(): Promise<void> {
    this.closed = true;
    this.state = 'closed';
    return Promise.resolve();
  }
}

function measureBandPower(samples: Float32Array, sampleRate: number, lowHz: number, highHz: number): number {
  // Sparse DFT power across 8 evenly spaced bins in [lowHz, highHz] over first 8192 samples
  const N = Math.min(8192, samples.length);
  const bins = 8;
  let totalPower = 0;
  for (let b = 0; b < bins; b += 1) {
    const freq = lowHz + ((highHz - lowHz) * (b + 0.5)) / bins;
    const w = (2 * Math.PI * freq) / sampleRate;
    let re = 0;
    let im = 0;
    for (let n = 0; n < N; n += 1) {
      const s = samples[n]!;
      re += s * Math.cos(w * n);
      im -= s * Math.sin(w * n);
    }
    totalPower += (re * re + im * im) / (N * N);
  }
  return totalPower / bins;
}

function cloneSnap(snap: GameSnapshot): GameSnapshot {
  return {
    ...snap,
    player: { ...snap.player, needs: { ...snap.player.needs } },
    car: {
      ...snap.car,
      damageZones: { ...snap.car.damageZones },
    },
    weather: { ...snap.weather },
    openDoors: [...snap.openDoors],
    openWindows: [...snap.openWindows],
    closedCurtains: [...snap.closedCurtains],
    brokenProps: [...snap.brokenProps],
    collisionEvents: [...snap.collisionEvents],
    trafficVehicles: [...snap.trafficVehicles],
  };
}

let activeCtx: FakeAudioContext | null = null;

function installFakeAudioWindow(): FakeAudioContext {
  const ctx = new FakeAudioContext();
  activeCtx = ctx;
  vi.stubGlobal('window', {
    AudioContext: function () {
      return ctx;
    },
  });
  return ctx;
}

afterEach(() => {
  vi.unstubAllGlobals();
  activeCtx = null;
});

function baseSnapshot(seed = 'epoch7-audio-seed'): GameSnapshot {
  const engine = new GameEngine({ seed, enableRandomEvents: false });
  return cloneSnap(engine.getSnapshot());
}

describe('Epoch 7 layered procedural Web Audio engine', () => {
  it('generates spectrally distinct white, pink, and brown noise buffers (fixes -20.4 dB high-freq starvation)', () => {
    const ctx = new FakeAudioContext();
    const noises = generateNoiseBuffers(ctx as unknown as AudioContext, 1337, 0.5);

    const whiteData = noises.white.getChannelData(0);
    const pinkData = noises.pink.getChannelData(0);
    const brownData = noises.brown.getChannelData(0);

    const whiteLow = measureBandPower(whiteData, ctx.sampleRate, 150, 950);
    const whiteHigh = measureBandPower(whiteData, ctx.sampleRate, 3200, 6000);
    const pinkLow = measureBandPower(pinkData, ctx.sampleRate, 150, 950);
    const pinkHigh = measureBandPower(pinkData, ctx.sampleRate, 3200, 6000);
    const brownLow = measureBandPower(brownData, ctx.sampleRate, 120, 650);
    const brownHigh = measureBandPower(brownData, ctx.sampleRate, 3200, 6000);

    // White noise stays nearly flat across low vs 3.2-6 kHz (< 6 dB variance on 8 bins)
    const whiteRatioDb = 10 * Math.log10(Math.max(1e-12, whiteHigh) / Math.max(1e-12, whiteLow));
    expect(Math.abs(whiteRatioDb)).toBeLessThan(6);

    // Pink slopes gently downward; brown drops sharply toward sub-bass
    expect(pinkHigh).toBeLessThan(pinkLow);
    expect(brownHigh / Math.max(1e-12, brownLow)).toBeLessThan(0.05);

    const ir = generateImpulseResponse(ctx as unknown as AudioContext, 0.85, 4242);
    expect(ir.numberOfChannels).toBe(2);
    expect(ir.length).toBe(Math.floor(ctx.sampleRate * 0.85));

    const curve = createSoftClipCurve(2.4, 64);
    expect(curve[0]).toBeCloseTo(-1, 3);
    expect(curve[63]).toBeCloseTo(1, 3);
  });

  it('places master DynamicsCompressorNode before masterGain (preCompBus -> comp -> masterGain -> destination) and routes UI outside pause gate', () => {
    const ctx = installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    expect(ctx.compressors.length).toBe(1);
    const comp = ctx.compressors[0]!;
    expect(comp.threshold.value).toBe(-8);
    expect(comp.knee.value).toBe(10);
    expect(comp.ratio.value).toBe(3);
    expect(comp.attack.value).toBeCloseTo(0.006, 5);
    expect(comp.release.value).toBeCloseTo(0.14, 5);

    // Verify comp -> masterGain -> destination so master volume never alters compression pumping
    const masterGain = ctx.gains.find((g) => comp.connections.includes(g));
    expect(masterGain).toBeDefined();
    expect(masterGain!.connections).toContain(ctx.destination);

    // Verify worldPauseGateGain + uiGain -> preCompBus (0.85) -> comp
    const preCompBus = ctx.gains.find((g) => g.connections.includes(comp));
    expect(preCompBus).toBeDefined();
    expect(preCompBus!.gain.value).toBeCloseTo(0.85, 5);
    const inputsToPreComp = ctx.gains.filter((g) => g.connections.includes(preCompBus!));
    expect(inputsToPreComp.length).toBe(2);

    // Verify uiGain bypasses worldPauseGateGain
    const pauseGate = inputsToPreComp.find((g) => g.gain.value === 0);
    const uiGain = inputsToPreComp.find((g) => g !== pauseGate);
    expect(pauseGate).toBeDefined();
    expect(uiGain).toBeDefined();
    expect(uiGain!.connections).not.toContain(pauseGate!);

    // Master convolver reverb created once on unlock
    expect(ctx.convolvers.length).toBe(1);

    audio.destroy();
    expect(ctx.closed).toBe(true);
  });

  it('mutes worldPauseGateGain immediately on speed=0, menuOpen, activeDialogue, activeEvent, transitionActive, and death while UI remains playable', () => {
    const ctx = installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    const comp = ctx.compressors[0]!;
    const preCompBus = ctx.gains.find((g) => g.connections.includes(comp))!;
    const inputsToPreComp = ctx.gains.filter((g) => g.connections.includes(preCompBus));
    const pauseGate = inputsToPreComp.find((g) => g.gain.value === 0)!;

    const liveSnap = baseSnapshot();
    liveSnap.speed = 1;
    liveSnap.car.inCar = true;
    liveSnap.car.speed = 5;

    audio.sync(liveSnap, 0.016, 'road', { menuOpen: false, transitionActive: false });
    expect(audio.getAudioDebugMetrics().pauseGateGainTarget).toBe(1);
    expect(audio.getAudioDebugMetrics().engine.running).toBe(true);

    const cases: Array<{ label: string; mutate: (s: GameSnapshot) => void; ctxOpts?: { menuOpen?: boolean; transitionActive?: boolean } }> = [
      { label: 'speed=0', mutate: (s) => { s.speed = 0; } },
      { label: 'dead', mutate: (s) => { s.status = 'dead'; } },
      { label: 'menuOpen', mutate: () => {}, ctxOpts: { menuOpen: true } },
      { label: 'transitionActive', mutate: () => {}, ctxOpts: { transitionActive: true } },
      {
        label: 'activeDialogue',
        mutate: (s) => {
          s.activeDialogue = {} as NonNullable<GameSnapshot['activeDialogue']>;
        },
      },
      {
        label: 'activeEvent',
        mutate: (s) => {
          s.activeEvent = {} as NonNullable<GameSnapshot['activeEvent']>;
        },
      },
    ];

    for (const c of cases) {
      const s = cloneSnap(liveSnap);
      c.mutate(s);
      ctx.currentTime += 0.1;
      audio.sync(s, 0.016, 'road', c.ctxOpts);
      const m = audio.getAudioDebugMetrics();
      expect(m.isPaused, c.label).toBe(true);
      expect(m.pauseGateGainTarget, c.label).toBe(0);
      expect(m.engine.running, c.label).toBe(false);
    }

    const lastGateCall = pauseGate.gain.calls.at(-1)!;
    expect(lastGateCall.value).toBe(0);
    expect(lastGateCall.timeConstant).toBeLessThanOrEqual(0.05);

    // UI clicks remain crisp while paused
    audio.playUiClick();
    expect(audio.getAudioDebugMetrics().events.uiClicks).toBe(1);

    audio.destroy();
  });

  it('guards playCrashImpact and playSeatbeltClick when AudioContext is suspended', () => {
    const ctx = installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();
    ctx.state = 'suspended';

    const oscBefore = ctx.oscillators.length;
    audio.playCrashImpact(6.0, 'rigid_structure');
    audio.playSeatbeltClick(true);
    expect(ctx.oscillators.length).toBe(oscBefore);
    expect(audio.getAudioDebugMetrics().events.collisions).toBe(0);
    audio.destroy();
  });

  it('applies exact acoustic occlusion LP cutoffs and reverb sends across all AcousticSpace states', () => {
    installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    const snap = baseSnapshot();
    snap.speed = 1;

    // outdoor
    audio.sync(snap, 0.016, 'sidewalk', { sceneContext: { cameraMode: 'isometric' } });
    expect(audio.getAudioDebugMetrics().acousticSpace).toBe('outdoor');
    expect(audio.getAudioDebugMetrics().occlusionCutoffHz).toBe(20000);
    expect(audio.getAudioDebugMetrics().reverbWetTarget).toBe(0.07);

    // cabin_3p
    const car3p = cloneSnap(snap);
    car3p.car.inCar = true;
    audio.sync(car3p, 0.016, 'road', { sceneContext: { cameraMode: 'third_person' } });
    expect(audio.getAudioDebugMetrics().acousticSpace).toBe('cabin_3p');
    expect(audio.getAudioDebugMetrics().occlusionCutoffHz).toBe(7500);

    // cabin_1p (cockpit)
    audio.sync(car3p, 0.016, 'road', { sceneContext: { cameraMode: 'first_person' } });
    expect(audio.getAudioDebugMetrics().acousticSpace).toBe('cabin_1p');
    expect(audio.getAudioDebugMetrics().occlusionCutoffHz).toBe(1050);
    expect(audio.getAudioDebugMetrics().reverbWetTarget).toBe(0.2);

    // indoor closed, open window, closed curtain
    const indoor = cloneSnap(snap);
    indoor.player.currentBuildingId = 'player_home';
    audio.sync(indoor, 0.016, 'floor_wood', { sceneContext: { cameraMode: 'isometric' } });
    expect(audio.getAudioDebugMetrics().acousticSpace).toBe('indoor');
    expect(audio.getAudioDebugMetrics().occlusionCutoffHz).toBe(1350);
    expect(audio.getAudioDebugMetrics().reverbWetTarget).toBe(0.32);

    indoor.openWindows = ['win-1'];
    audio.sync(indoor, 0.016, 'floor_wood', { sceneContext: { cameraMode: 'isometric' } });
    expect(audio.getAudioDebugMetrics().occlusionCutoffHz).toBe(2450);

    expect(resolveOcclusionPreset('indoor', 0, 1).ambienceCutoffHz).toBe(880);
    audio.destroy();
  });

  it('scales 4-oscillator engine fundamental Hz by tier/RPM, cuts on gear shift, misfires < 40% HP, and cranks/stalls cleanly', () => {
    const ctx = installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    const tiers: VehicleTierId[] = [
      'utility_pickup',
      'executive_sedan',
      'compact_sedan',
      'city_hatch',
      'sport_coupe',
    ];
    const idleHzByTier = new Map<VehicleTierId, number>();

    for (const tier of tiers) {
      const s = baseSnapshot(`tier-${tier}`);
      s.speed = 1;
      s.vehicleTierId = tier;
      s.car.inCar = true;
      s.car.speed = 0;
      s.car.rpmNormalized = 0;
      s.car.rpm = 800;
      audio.sync(s, 0.016, 'road');
      idleHzByTier.set(tier, audio.getAudioDebugMetrics().engine.fundamentalHz);
    }

    expect(idleHzByTier.get('utility_pickup')!).toBeLessThan(idleHzByTier.get('compact_sedan')!);
    expect(idleHzByTier.get('compact_sedan')!).toBeLessThan(idleHzByTier.get('sport_coupe')!);
    expect(VEHICLE_AUDIO_PROFILES.sport_coupe.redlineHz).toBeGreaterThan(
      VEHICLE_AUDIO_PROFILES.utility_pickup.redlineHz,
    );

    // High RPM + gear shift cut
    const sDrive = baseSnapshot('shift-test');
    sDrive.speed = 1;
    sDrive.car.inCar = true;
    sDrive.car.speed = 7;
    sDrive.car.rpmNormalized = 0.72;
    sDrive.car.rpm = 4600;
    sDrive.car.gearIndex = 3;
    sDrive.car.shiftingTimer = 0;
    audio.sync(sDrive, 0.016, 'road');
    const preShift = audio.getAudioDebugMetrics().engine;

    sDrive.car.shiftingTimer = 0.08;
    audio.sync(sDrive, 0.016, 'road');
    const duringShift = audio.getAudioDebugMetrics().engine;
    expect(duringShift.shiftingCutActive).toBe(true);
    expect(duringShift.fundamentalHz).toBeLessThan(preShift.fundamentalHz);
    expect(duringShift.gainTarget).toBeLessThan(preShift.gainTarget);

    // Misfire & rod-knock below 40/35% engine HP
    sDrive.car.shiftingTimer = 0;
    sDrive.car.damageZones.engine = 25;
    sDrive.carHealth = 20;
    const oscBeforeKnock = ctx.oscillators.length;
    audio.sync(sDrive, 0.2, 'road');
    audio.sync(sDrive, 0.2, 'road');
    const dmg = audio.getAudioDebugMetrics().engine;
    expect(dmg.misfireActive).toBe(true);
    expect(dmg.hazardActive).toBe(true);
    expect(audio.getAudioDebugMetrics().events.turnTicks).toBeGreaterThanOrEqual(1);
    expect(ctx.oscillators.length).toBeGreaterThanOrEqual(oscBeforeKnock);

    // Stall gasp when fuel drops to 0
    sDrive.carFuel = 0;
    const oscBeforeStall = ctx.oscillators.length;
    audio.sync(sDrive, 0.016, 'road');
    expect(ctx.oscillators.length).toBeGreaterThan(oscBeforeStall);
    expect(audio.getAudioDebugMetrics().engine.running).toBe(false);

    // Starter crank on entering healthy car
    const sEnter = baseSnapshot('starter-test');
    sEnter.speed = 1;
    sEnter.car.inCar = false;
    audio.sync(sEnter, 0.016, 'road');
    const oscBeforeCrank = ctx.oscillators.length;
    sEnter.car.inCar = true;
    audio.sync(sEnter, 0.016, 'road');
    expect(ctx.oscillators.length).toBeGreaterThanOrEqual(oscBeforeCrank + 4);

    audio.destroy();
  });

  it('drives 3 continuous skid loops accurately for dry asphalt, wet asphalt, and grass/offroad', () => {
    installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    const s = baseSnapshot('skid-test');
    s.speed = 1;
    s.car.inCar = true;
    s.car.speed = 8;
    s.car.surface = 'road';
    s.car.skidIntensity = 0.85;
    s.car.roadWetness = 0;

    audio.sync(s, 0.016, 'road');
    expect(audio.getAudioDebugMetrics().skids.dryGainTarget).toBeGreaterThan(0.1);
    expect(audio.getAudioDebugMetrics().skids.wetGainTarget).toBe(0);
    expect(audio.getAudioDebugMetrics().skids.gravelGainTarget).toBe(0);

    // Wet road boosts wetHiss and ducks dryScreech
    s.car.roadWetness = 0.9;
    audio.sync(s, 0.016, 'road');
    expect(audio.getAudioDebugMetrics().skids.wetGainTarget).toBeGreaterThan(0.15);
    expect(audio.getAudioDebugMetrics().skids.dryGainTarget).toBeLessThan(0.1);

    // Grass / off-road zeroes tire screech and enables gravelScrunch
    s.car.surface = 'grass';
    audio.sync(s, 0.016, 'grass');
    expect(audio.getAudioDebugMetrics().skids.dryGainTarget).toBe(0);
    expect(audio.getAudioDebugMetrics().skids.wetGainTarget).toBe(0);
    expect(audio.getAudioDebugMetrics().skids.gravelGainTarget).toBeGreaterThan(0.1);

    audio.destroy();
  });

  it('syncs thunder delay [0.22, 1.37] to lightningFlash rising edge and ticks cockpit wipers only in cabin_1p storm/rain', () => {
    installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    const s = baseSnapshot('storm-test');
    s.speed = 1;
    s.weather = { kind: 'storm', intensity: 0.9, nextChangeMinute: 999 };
    s.car.inCar = true;

    // Baseline low flash in cabin_3p: no thunder, no wipers
    audio.sync(s, 0.1, 'road', { sceneContext: { lightningFlash: 0, cameraMode: 'third_person' } });
    expect(audio.getAudioDebugMetrics().ambience.rainCabinGain).toBeGreaterThan(0);
    expect(audio.getAudioDebugMetrics().events.thunderStrikes).toBe(0);

    // Lightning rising edge triggers 1 delayed thunder strike within [0.22, 1.37]s
    audio.sync(s, 0.1, 'road', { sceneContext: { lightningFlash: 0.92, cameraMode: 'third_person' } });
    const afterFlash = audio.getAudioDebugMetrics();
    expect(afterFlash.events.thunderStrikes).toBe(1);
    expect(afterFlash.ambience.thunderPending).toBe(true);
    expect(afterFlash.ambience.lastThunderDelaySec).toBeGreaterThanOrEqual(0.22);
    expect(afterFlash.ambience.lastThunderDelaySec).toBeLessThanOrEqual(1.37);

    // Immediate re-trigger ignored by cooldown
    audio.sync(s, 0.1, 'road', { sceneContext: { lightningFlash: 0, cameraMode: 'third_person' } });
    audio.sync(s, 0.1, 'road', { sceneContext: { lightningFlash: 0.95, cameraMode: 'third_person' } });
    expect(audio.getAudioDebugMetrics().events.thunderStrikes).toBe(1);

    // Advance in cabin_3p -> wiperSwishes stays 0
    for (let i = 0; i < 8; i += 1) {
      audio.sync(s, 0.2, 'road', { sceneContext: { lightningFlash: 0, cameraMode: 'third_person' } });
    }
    expect(audio.getAudioDebugMetrics().events.wiperSwishes).toBe(0);

    // Switch to cockpit (cabin_1p) under storm -> wiperSwishes increments!
    for (let i = 0; i < 10; i += 1) {
      audio.sync(s, 0.2, 'road', { sceneContext: { lightningFlash: 0, cameraMode: 'first_person' } });
    }
    expect(audio.getAudioDebugMetrics().events.wiperSwishes).toBeGreaterThanOrEqual(1);

    audio.destroy();
  });

  it('deduplicates >128 monotonic collision IDs without replaying active IDs and resets cleanly on snapshot.seed change', () => {
    const ctx = installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    const s = baseSnapshot('life-seed-1');
    s.speed = 1;
    s.car.inCar = true;

    for (let id = 1; id <= 150; id += 1) {
      // 0.2s spacing respects MAX_CONCURRENT_CRASHES = 3 (each stack window = 0.45s)
      ctx.currentTime += 0.2;
      s.collisionEvents = [
        {
          id,
          x: 6,
          y: 12,
          normalX: 1,
          normalY: 0,
          magnitude: 5.5,
          material: 'vehicle',
          zone: 'front',
          ttl: 1.0,
          glassBroken: id === 150,
        },
      ];
      audio.sync(s, 0.016, 'road');
    }

    const life1 = audio.getAudioDebugMetrics();
    expect(life1.events.collisions).toBe(150);
    expect(life1.events.glassShatters).toBe(1);
    expect(life1.cooldowns.highestSeenCollisionId).toBe(150);

    // Burst exceeding MAX_CONCURRENT_CRASHES = 3 is cleanly capped (zero clipping!)
    ctx.currentTime += 1.0;
    const preBurst = audio.getAudioDebugMetrics().events.collisions;
    for (let offset = 1; offset <= 5; offset += 1) {
      ctx.currentTime += 0.09;
      s.collisionEvents = [
        {
          id: 150 + offset,
          x: 6,
          y: 12,
          normalX: 1,
          normalY: 0,
          magnitude: 5.0,
          material: 'vehicle',
          zone: 'front',
          ttl: 1.0,
        },
      ];
      audio.sync(s, 0.016, 'road');
    }
    expect(audio.getAudioDebugMetrics().events.collisions - preBurst).toBe(3);

    // Replaying old id=1 never fires again inside the same life!
    ctx.currentTime += 0.2;
    s.collisionEvents = [
      {
        id: 1,
        x: 6,
        y: 12,
        normalX: 1,
        normalY: 0,
        magnitude: 5.5,
        material: 'vehicle',
        zone: 'front',
        ttl: 1.0,
      },
    ];
    audio.sync(s, 0.016, 'road');
    expect(audio.getAudioDebugMetrics().events.collisions).toBe(153);

    // Starting New Life (seed change) resets counters and lets id=1 fire!
    const s2 = baseSnapshot('life-seed-2');
    s2.speed = 1;
    s2.car.inCar = true;
    s2.collisionEvents = [
      {
        id: 1,
        x: 6,
        y: 12,
        normalX: 1,
        normalY: 0,
        magnitude: 6.2,
        material: 'rigid_structure',
        zone: 'front',
        ttl: 1.0,
      },
    ];
    ctx.currentTime += 0.2;
    audio.sync(s2, 0.016, 'road');
    expect(audio.getAudioDebugMetrics().lifeSeed).toBe('life-seed-2');
    expect(audio.getAudioDebugMetrics().events.collisions).toBe(1);

    audio.destroy();
  });

  it('computes classical Doppler pitch shift and fires stereo whoosh when traffic passes within 6.5 tiles', () => {
    expect(computeDopplerRatio(20, 343)).toBeGreaterThan(1);
    expect(computeDopplerRatio(-20, 343)).toBeLessThan(1);
    expect(computeDistanceAttenuation(1, 2, 10)).toBe(1);
    expect(computeDistanceAttenuation(12, 2, 10)).toBe(0);

    const ctx = installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    const s = baseSnapshot('doppler-test');
    s.speed = 1;
    s.player.x = 10;
    s.player.y = 10;
    const baseTv = {
      id: 'tv-1',
      kind: 'sedan' as const,
      color: 0xffffff,
      driverPersonaId: 'p1',
      driverName: 'Ana',
      driverAppearance: { skinHex: 0xeeeeee, hairHex: 0x222222, shirtHex: 0x3366aa },
      x: 6,
      y: 11,
      heading: 0,
      speed: 5.0,
      vx: 5.0,
      vy: 0,
      lateralSpeed: 0,
      steeringAngle: 0,
      wheelSpinPhase: 0,
      pitch: 0,
      roll: 0,
      headlightsOn: false,
      brakeLightsOn: false,
      turnSignal: 'none' as const,
      stuckSeconds: 0,
    };

    // Frame 1: approaching (dx=-4) -> Frame 2: closest (dx=-1) -> Frame 3: receding (dx=+3)
    s.trafficVehicles = [{ ...baseTv, x: 6 }];
    audio.sync(s, 0.1, 'road', { sceneContext: { cameraForward: { x: 0, y: 1 } } });
    s.trafficVehicles = [{ ...baseTv, x: 9.5 }];
    audio.sync(s, 0.1, 'road', { sceneContext: { cameraForward: { x: 0, y: 1 } } });
    s.trafficVehicles = [{ ...baseTv, x: 12.0 }];
    audio.sync(s, 0.1, 'road', { sceneContext: { cameraForward: { x: 0, y: 1 } } });

    expect(audio.getAudioDebugMetrics().events.passingTraffic).toBe(1);
    expect(ctx.panners.length).toBeGreaterThanOrEqual(1);

    audio.destroy();
  });

  it('detects highway gravel shoulders, puddles, and spatial water/hydrant proximity without modifying core', () => {
    const s = baseSnapshot('surface-ctx');
    s.currentContainingCityId = null;
    s.player.currentBuildingId = null;
    s.player.x = 5.5;
    s.player.y = 5.5;
    s.player.tileX = 5;
    s.player.tileY = 5;
    s.weather = { kind: 'clear', intensity: 0, nextChangeMinute: 999 };
    s.brokenProps = [
      { id: 'hyd-1', kind: 'fire_hydrant', tx: 6, ty: 5, dirX: 1, dirY: 0, brokenAtMinute: 1 },
    ];

    const tiles = Array.from({ length: 24 * 24 }, () => 'grass' as const);
    // Adjacent road tile at (6, 5)
    (tiles as string[])[5 * 24 + 6] = 'road';
    const chunk: Chunk = {
      cx: 0,
      cy: 0,
      tiles,
      pois: [],
      edges: {},
      furniture: [],
      buildings: [],
      rooms: {},
      streetProps: [{ id: 'fnt-1', kind: 'fountain', tx: 8, ty: 5, facing: 'S', cityId: 'vila_aurora', blocksMovement: true, interactive: false, label: 'Fonte' }],
      decals: [{ kind: 'puddle', tx: 5, ty: 5 }],
      parkedVehicles: [],
    };

    expect(resolveFootstepSurface('grass', false, true)).toBe('gravel');
    expect(resolveFootstepSurface('forest', false)).toBe('grass');

    const resolved = resolveAcousticSurfaceContext(s, [chunk], 'grass', 0.6);
    expect(resolved.isHighwayShoulder).toBe(true);
    expect(resolved.surface).toBe('gravel');
    expect(resolved.isNearPuddle).toBe(true);
    expect(resolved.nearestHydrantDistTiles).toBeCloseTo(1, 3);
    expect(resolved.nearestWaterDistTiles).toBeLessThanOrEqual(3.5);
  });

  it('tracks Porto Sol surf, Serra Verde breeze, and cleans up all nodes on destroy()', () => {
    const ctx = installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    const s = baseSnapshot('biome-test');
    s.speed = 1;
    s.currentContainingCityId = 'porto_sol';
    audio.sync(s, 0.25, 'sidewalk');
    expect(audio.getAudioDebugMetrics().ambience.surfGain).toBeGreaterThan(0);

    s.currentContainingCityId = 'serra_verde';
    audio.sync(s, 0.25, 'sidewalk');
    expect(audio.getAudioDebugMetrics().ambience.surfGain).toBe(0);
    expect(audio.getAudioDebugMetrics().ambience.breezeGain).toBeGreaterThan(0);
    expect(audio.getAudioDebugMetrics().totalPersistentNodes).toBeGreaterThanOrEqual(16);

    audio.destroy();
    expect(ctx.closed).toBe(true);
    expect(activeCtx?.bufferSources.every((src) => src.disconnected)).toBe(true);
    expect(audio.getAudioDebugMetrics().initialized).toBe(false);
  });

  it('dispatches foley across all 28 WorldInteractionKinds, books, hover gating, and spending-only playPurchase()', () => {
    const calls: string[] = [];
    const sink = {
      playUiClick: () => calls.push('click'),
      playUiConfirm: () => calls.push('confirm'),
      playUiOpen: () => calls.push('open'),
      playPageTurn: () => calls.push('page'),
      playPurchase: () => calls.push('purchase'),
      playDoorLatch: () => calls.push('latch'),
      playDoorLock: () => calls.push('lock'),
      playDoorKnock: () => calls.push('knock'),
      playSwitchClick: () => calls.push('switch'),
      playCarAction: (k: string) => calls.push(`car:${k}`),
      playCarDoor: (entering: boolean) => calls.push(entering ? 'car:enter' : 'car:exit'),
      playWaterSip: () => calls.push('sip'),
      playMeleeSwing: () => calls.push('melee'),
    };

    const allKinds: ReadonlyArray<WorldInteractionKind> = [
      'door_toggle',
      'door_lock',
      'door_knock',
      'window_toggle',
      'curtain_toggle',
      'light_toggle',
      'appliance_use',
      'container_search',
      'shop_open',
      'car_enter',
      'car_trunk',
      'car_refuel',
      'car_emergency_fuel',
      'car_repair',
      'car_emergency_repair',
      'bench_rest',
      'water_drink',
      'notice_read',
      'vending_buy',
      'atm_use',
      'bus_travel',
      'fridge_open',
      'bed_rest',
      'work_shift',
      'car_horn',
      'car_headlights',
      'melee_attack',
      'pay_fines',
    ];
    for (const kind of allKinds) {
      playWorldInteractionSound(sink, kind, { prevMoney: 50, nextMoney: 50 });
    }
    expect(calls).toContain('latch');
    expect(calls).toContain('lock');
    expect(calls).toContain('knock');
    expect(calls).toContain('switch');
    expect(calls).toContain('car:trunk');
    expect(calls).toContain('car:refuel');
    expect(calls).toContain('car:repair');
    expect(calls).toContain('car:enter');
    expect(calls).toContain('sip');
    expect(calls).toContain('page');
    expect(calls).toContain('melee');
    // Zero bogus register chimes when no money was actually spent
    expect(calls.filter((c) => c === 'purchase')).toHaveLength(0);

    // Real spending fires playPurchase() alongside action cue
    calls.length = 0;
    playWorldInteractionSound(sink, 'car_refuel', { prevMoney: 50, nextMoney: 42 });
    expect(calls).toEqual(['car:refuel', 'purchase']);
    calls.length = 0;
    playWorldInteractionSound(sink, 'bus_travel', { prevMoney: 42, nextMoney: 38 });
    expect(calls).toEqual(['purchase']);
    calls.length = 0;
    playWorldInteractionSound(sink, 'pay_fines', { prevMoney: 38, nextMoney: 8 });
    expect(calls).toEqual(['purchase']);
    calls.length = 0;
    playWorldInteractionSound(sink, 'car_emergency_repair', { prevMoney: 0, nextMoney: 0 });
    expect(calls).toEqual(['car:repair']);

    // Books trigger page turns; food does not
    expect(isBookItem('city_guide')).toBe(true);
    expect(isBookItem('novel_book')).toBe(true);
    expect(isBookItem('apple')).toBe(false);

    // Hover foley strictly gated on mouse + pointer: fine
    expect(shouldPlayPointerHover('mouse', true)).toBe(true);
    expect(shouldPlayPointerHover('mouse', false)).toBe(false);
    expect(shouldPlayPointerHover('touch', true)).toBe(false);
    expect(shouldPlayPointerHover('pen', true)).toBe(false);
  });

  it('deduplicates direct door latch, car door, and seatbelt calls against subsequent sync() frames', () => {
    const ctx = installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    const s = baseSnapshot('dedup-ui-sync');
    s.speed = 1;
    s.openDoors = [];
    s.car.inCar = false;
    s.car.seatbeltFastened = false;
    audio.sync(s, 0.016, 'road');

    // Direct door latch followed 16ms later by openDoors changing -> fires ONCE
    audio.playDoorLatch();
    ctx.currentTime += 0.016;
    s.openDoors = ['d1'];
    audio.sync(s, 0.016, 'road');
    expect(audio.getAudioDebugMetrics().events.doorEvents).toBe(1);

    // Direct car door followed by inCar flipping -> fires ONCE more (total 2)
    ctx.currentTime += 0.2;
    audio.playCarDoor(true);
    s.car.inCar = true;
    audio.sync(s, 0.016, 'road');
    expect(audio.getAudioDebugMetrics().events.doorEvents).toBe(2);

    // Direct seatbelt click syncs edge state so sync() does not double-play
    const oscBefore = ctx.oscillators.length;
    audio.playSeatbeltClick(true);
    const oscAfterDirect = ctx.oscillators.length;
    expect(oscAfterDirect).toBe(oscBefore + 1);
    s.car.seatbeltFastened = true;
    audio.sync(s, 0.016, 'road');
    expect(ctx.oscillators.length).toBe(oscAfterDirect);

    audio.destroy();
  });

  it('silences dry skid screech completely when parked at 0 km/h P even with skidIntensity > 0', () => {
    installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    const s = baseSnapshot('parked-skid-silence');
    s.speed = 1;
    s.car.inCar = true;
    s.car.speed = 0;
    s.car.lateralVelocity = 0;
    s.car.handbrakeActive = true;
    s.car.skidIntensity = 0.245; // Reproduces E7 QA stuck screech metric
    s.weather = { kind: 'clear', intensity: 0, nextChangeMinute: 9999 };
    audio.sync(s, 0.05, 'road');

    const m = audio.getAudioDebugMetrics();
    expect(m.skids.maxSkidIntensity).toBe(0);
    expect(m.skids.dryGainTarget).toBe(0);

    audio.destroy();
  });

  it('tracks uiOpens, uiCloses, and pageTurns live in AudioDebugCounters', () => {
    installFakeAudioWindow();
    const audio = new ProceduralSoundEngine();
    audio.unlock();

    audio.playUiOpen();
    audio.playUiOpen();
    audio.playUiClose();
    audio.playPageTurn();
    audio.playPageTurn();
    audio.playPageTurn();

    const events = audio.getAudioDebugMetrics().events;
    expect(events.uiOpens).toBe(2);
    expect(events.uiCloses).toBe(1);
    expect(events.pageTurns).toBe(3);

    audio.destroy();
  });
});
