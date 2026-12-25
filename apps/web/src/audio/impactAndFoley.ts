import type { CollisionFeedbackEvent, FoodItemId, GaitState } from '@precious/core';
import { DeterministicAudioPrng, clampUnit, createSoftClipCurve } from './dspUtils';
import type {
  AudioDebugCounters,
  CarActionSoundKind,
  FootstepSurface,
  NoiseBuffers,
} from './types';

const CRASH_COOLDOWN_SEC = 0.08;
const MAX_CONCURRENT_CRASHES = 3;
const UI_HOVER_COOLDOWN_SEC = 0.06;
const DOOR_LATCH_COOLDOWN_SEC = 0.1;

const METAL_CLANG_PROPS = new Set([
  'trash_bin',
  'mailbox',
  'bollard',
  'street_sign',
  'welcome_sign',
  'traffic_sign',
  'streetlamp',
  'bike_rack',
]);

/**
 * Layered impact, surface footstep, melee, heartbeat, and warm editorial UI foley synthesizer.
 */
export class ImpactAndFoleySynth {
  private readonly ctx: AudioContext;
  private readonly noises: NoiseBuffers;
  private readonly sfxBus: AudioNode;
  private readonly uiBus: AudioNode;
  private readonly counters: AudioDebugCounters;
  private readonly rng = new DeterministicAudioPrng(9001);

  private activeOneShotEnds: number[] = [];
  private activeCrashEnds: number[] = [];
  private lastCrashByMaterial = new Map<string, number>();
  private lastCrashGlobalAt = -10;
  private lastHoverAt = -10;
  private lastDoorLatchAt = -10;

  constructor(
    ctx: AudioContext,
    noises: NoiseBuffers,
    sfxBus: AudioNode,
    uiBus: AudioNode,
    counters: AudioDebugCounters,
  ) {
    this.ctx = ctx;
    this.noises = noises;
    this.sfxBus = sfxBus;
    this.uiBus = uiBus;
    this.counters = counters;
  }

  public reset(): void {
    this.activeOneShotEnds = [];
    this.activeCrashEnds = [];
    this.lastCrashByMaterial.clear();
    this.lastCrashGlobalAt = -10;
    this.lastHoverAt = -10;
    this.lastDoorLatchAt = -10;
    this.rng.reset(9001);
  }

  public getActiveOneShotCount(): number {
    const now = this.ctx.currentTime;
    this.activeOneShotEnds = this.activeOneShotEnds.filter((t) => t > now);
    return this.activeOneShotEnds.length;
  }

  public getCrashCooldownRemaining(): number {
    const rem = CRASH_COOLDOWN_SEC - (this.ctx.currentTime - this.lastCrashGlobalAt);
    return rem > 0 ? rem : 0;
  }

  private trackVoice(durationSec: number): void {
    const now = this.ctx.currentTime;
    if (this.activeOneShotEnds.length > 64) {
      this.activeOneShotEnds = this.activeOneShotEnds.filter((t) => t > now);
    }
    this.activeOneShotEnds.push(now + durationSec);
  }

  private playNoiseBurst(
    destination: AudioNode,
    buffer: AudioBuffer,
    duration: number,
    filterType: BiquadFilterType,
    frequency: number,
    q: number,
    volume: number,
    delay = 0,
  ): void {
    if (this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(frequency, t);
    filter.Q.setValueAtTime(q, t);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, volume), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    src.start(t, this.rng.next() * 1.1);
    src.stop(t + duration + 0.02);
    this.trackVoice(delay + duration + 0.02);
  }

  /**
   * 7-layer collision impact synth:
   * 1. Sub-bass chassis thud
   * 2. Waveshaped metallic crunch / crumple (pink + white)
   * 3. White-noise glass shatter + 5 crystalline shard tinkle partials
   * 4. Prop-specific material layer (hydrant spray, wood crack, hollow metal clang)
   * 5. Occupant grunt / seatbelt recoil
   * 6. Parked vehicle double alarm chirp
   * 7. Subtle tinnitus (exposed separately on crashDazeTimer rising edge)
   */
  public playCrashImpact(
    magnitude: number,
    material: CollisionFeedbackEvent['material'],
    brokenPropKind?: string,
    opts?: {
      impulseMagnitude?: number;
      glassBroken?: boolean;
      isParkedVehicle?: boolean;
      inCar?: boolean;
      seatbeltFastened?: boolean;
    },
  ): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const lastMat = this.lastCrashByMaterial.get(material) ?? -10;
    if (now - lastMat < CRASH_COOLDOWN_SEC) return;
    this.activeCrashEnds = this.activeCrashEnds.filter((t) => t > now);
    if (this.activeCrashEnds.length >= MAX_CONCURRENT_CRASHES) return;

    this.lastCrashByMaterial.set(material, now);
    this.lastCrashGlobalAt = now;
    this.activeCrashEnds.push(now + 0.45);
    this.counters.collisions += 1;

    const effMag = Number.isFinite(opts?.impulseMagnitude)
      ? (opts?.impulseMagnitude as number)
      : magnitude;
    const intensity = clampUnit(effMag / 7.5);

    // 1. Sub-bass chassis thud (88 -> 26 Hz)
    const thudOsc = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thudOsc.type = material === 'deformable_prop' ? 'triangle' : 'sine';
    thudOsc.frequency.setValueAtTime(material === 'deformable_prop' ? 124 : 88, now);
    thudOsc.frequency.exponentialRampToValueAtTime(26, now + 0.22);
    thudGain.gain.setValueAtTime(0.2 + intensity * 0.28, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thudOsc.connect(thudGain);
    thudGain.connect(this.sfxBus);
    thudOsc.start(now);
    thudOsc.stop(now + 0.26);
    this.trackVoice(0.26);

    // 2. Waveshaped metallic crunch / crumple (pink + white mix)
    const crunchSrc = this.ctx.createBufferSource();
    crunchSrc.buffer = this.noises.pink;
    const crunchWhite = this.ctx.createBufferSource();
    crunchWhite.buffer = this.noises.white;
    const crunchBp = this.ctx.createBiquadFilter();
    crunchBp.type = 'bandpass';
    crunchBp.frequency.setValueAtTime(680 + intensity * 1420, now);
    crunchBp.Q.setValueAtTime(1.1, now);
    const clip = this.ctx.createWaveShaper();
    clip.curve = createSoftClipCurve(2.4, 128);
    const crunchGain = this.ctx.createGain();
    crunchGain.gain.setValueAtTime(0.14 + intensity * 0.22, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    crunchSrc.connect(crunchBp);
    crunchWhite.connect(crunchBp);
    crunchBp.connect(clip);
    clip.connect(crunchGain);
    crunchGain.connect(this.sfxBus);
    crunchSrc.start(now, this.rng.next() * 1.0);
    crunchWhite.start(now, this.rng.next() * 1.0);
    crunchSrc.stop(now + 0.3);
    crunchWhite.stop(now + 0.3);
    this.trackVoice(0.3);

    // 3. White-noise glass shatter + 5 crystalline tinkle partials
    const shouldShatter =
      opts?.glassBroken ?? (effMag >= 4.1 && material !== 'deformable_prop');
    if (shouldShatter) {
      this.counters.glassShatters += 1;
      this.playNoiseBurst(
        this.sfxBus,
        this.noises.white,
        0.26,
        'highpass',
        3800,
        0.9,
        0.13 * Math.max(0.5, intensity),
        0.03,
      );
      for (let i = 0; i < 5; i += 1) {
        const delay = 0.03 + this.rng.next() * 0.25;
        const freq = 2900 + this.rng.next() * 3500;
        const t = now + delay;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = i % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.92, t + 0.14);
        gain.gain.setValueAtTime(0.042 * Math.max(0.5, intensity), t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
        osc.connect(gain);
        gain.connect(this.sfxBus);
        osc.start(t);
        osc.stop(t + 0.16);
        this.trackVoice(delay + 0.16);
      }
    }

    // 4. Prop-specific material layer
    if (brokenPropKind === 'fire_hydrant') {
      this.playNoiseBurst(this.sfxBus, this.noises.white, 0.6, 'highpass', 2200, 0.7, 0.22, 0.02);
    } else if (brokenPropKind === 'wood_fence') {
      this.playNoiseBurst(this.sfxBus, this.noises.pink, 0.09, 'bandpass', 520, 2.5, 0.22, 0);
    } else if (brokenPropKind && METAL_CLANG_PROPS.has(brokenPropKind)) {
      for (const freq of [410, 668]) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.09 * Math.max(0.5, intensity), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        osc.connect(gain);
        gain.connect(this.sfxBus);
        osc.start(now);
        osc.stop(now + 0.36);
        this.trackVoice(0.36);
      }
    }

    // 5. Occupant grunt / seatbelt recoil
    if (opts?.inCar && effMag >= 4.2) {
      if (opts.seatbeltFastened) {
        // Buckled nylon belt snap
        this.playNoiseBurst(this.sfxBus, this.noises.white, 0.045, 'bandpass', 2600, 2.2, 0.14, 0.02);
      } else {
        // Unbuckled low dull chest thump
        const grunt = this.ctx.createOscillator();
        const gruntGain = this.ctx.createGain();
        grunt.type = 'triangle';
        grunt.frequency.setValueAtTime(145, now + 0.04);
        grunt.frequency.exponentialRampToValueAtTime(62, now + 0.19);
        gruntGain.gain.setValueAtTime(0.18, now + 0.04);
        gruntGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
        grunt.connect(gruntGain);
        gruntGain.connect(this.sfxBus);
        grunt.start(now + 0.04);
        grunt.stop(now + 0.22);
        this.trackVoice(0.22);
      }
    }

    // 6. Parked vehicle double alarm chirp
    if (opts?.isParkedVehicle && intensity > 0.35) {
      for (const offset of [0.18, 0.38]) {
        const t = now + offset;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1850, t);
        gain.gain.setValueAtTime(0.06, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
        osc.connect(gain);
        gain.connect(this.sfxBus);
        osc.start(t);
        osc.stop(t + 0.09);
        this.trackVoice(offset + 0.09);
      }
    }
  }

  /**
   * 7th crash layer: subtle -28 dB concussion tinnitus triggered when crashDazeTimer spikes > 0.5.
   */
  public playCrashTinnitus(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(3950, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.04, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 2.0);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 2.05);
    this.trackVoice(2.05);
  }

  public playCurbBump(speedAbs: number): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const vol = clampUnit(speedAbs / 8) * 0.16 + 0.06;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(68, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.11);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.13);
    this.counters.curbBumps += 1;
    this.trackVoice(0.13);
  }

  public playFootstep(
    surface: FootstepSurface,
    isWet: boolean,
    opts?: { gait?: GaitState; limpFactor?: number; isLeftStep?: boolean; isForest?: boolean },
  ): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pitchJitter = 0.92 + this.rng.next() * 0.16;

    const gaitScale =
      opts?.gait === 'sprint' ? 1.28 : opts?.gait === 'jog' ? 1.05 : 0.85;
    const limp = opts?.limpFactor ?? 0;
    const limpScale =
      limp > 0.1 ? (opts?.isLeftStep ? 1 - limp * 0.35 : 1 + limp * 0.25) : 1;
    const scale = gaitScale * limpScale;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = surface === 'wood' ? 'triangle' : 'sine';

    let baseFreq = 115;
    let vol = 0.11;
    let dur = 0.055;
    switch (surface) {
      case 'wood':
        baseFreq = 165 * pitchJitter;
        vol = 0.13;
        dur = 0.07;
        this.playNoiseBurst(this.sfxBus, this.noises.pink, 0.04, 'bandpass', 310, 2.0, 0.045 * scale);
        break;
      case 'tile':
        baseFreq = 310 * pitchJitter;
        vol = 0.095;
        dur = 0.04;
        // Restored crisp white-noise heel click!
        this.playNoiseBurst(this.sfxBus, this.noises.white, 0.028, 'highpass', 2100, 1.2, 0.065 * scale);
        break;
      case 'carpet':
        baseFreq = 82 * pitchJitter;
        vol = 0.055;
        dur = 0.06;
        break;
      case 'gravel':
        baseFreq = 98 * pitchJitter;
        vol = 0.075;
        dur = 0.06;
        this.playNoiseBurst(this.sfxBus, this.noises.white, 0.065, 'bandpass', 1350 * pitchJitter, 1.1, 0.085 * scale);
        this.playNoiseBurst(this.sfxBus, this.noises.pink, 0.08, 'bandpass', 920 * pitchJitter, 1.0, 0.07 * scale, 0.012);
        break;
      case 'grass':
        baseFreq = 78 * pitchJitter;
        vol = 0.065;
        dur = 0.05;
        this.playNoiseBurst(
          this.sfxBus,
          this.noises.pink,
          opts?.isForest ? 0.095 : 0.075,
          'bandpass',
          (opts?.isForest ? 1400 : 1100) * pitchJitter,
          1.1,
          (opts?.isForest ? 0.105 : 0.085) * scale,
        );
        break;
      case 'concrete':
        baseFreq = 135 * pitchJitter;
        vol = 0.105;
        dur = 0.048;
        this.playNoiseBurst(this.sfxBus, this.noises.pink, 0.032, 'bandpass', 1450 * pitchJitter, 2.0, 0.065 * scale);
        break;
      case 'asphalt':
      default:
        baseFreq = 112 * pitchJitter;
        vol = 0.11;
        dur = 0.052;
        this.playNoiseBurst(this.sfxBus, this.noises.pink, 0.035, 'lowpass', 950 * pitchJitter, 0.8, 0.055 * scale);
        break;
    }

    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + dur);
    gain.gain.setValueAtTime(vol * scale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.01);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + dur + 0.015);
    this.trackVoice(dur + 0.015);

    this.counters.footsteps += 1;
    if (isWet) {
      this.counters.wetFootsteps += 1;
      this.playNoiseBurst(this.sfxBus, this.noises.white, 0.09, 'bandpass', 2800, 0.9, 0.09 * scale);
    }
  }

  public playMeleeSwing(weaponId?: FoodItemId | null): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const isHeavy = weaponId === 'baseball_bat' || weaponId === 'iron_pipe';
    const isKnife = weaponId === 'pocket_knife' || weaponId === 'kitchen_knife';

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isHeavy ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(isHeavy ? 160 : isKnife ? 420 : 240, now);
    osc.frequency.exponentialRampToValueAtTime(isHeavy ? 48 : isKnife ? 140 : 65, now + (isHeavy ? 0.17 : 0.11));
    gain.gain.setValueAtTime(isHeavy ? 0.22 : isKnife ? 0.12 : 0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isHeavy ? 0.18 : 0.12));
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.19);
    this.trackVoice(0.19);

    this.playNoiseBurst(
      this.sfxBus,
      isKnife ? this.noises.white : this.noises.pink,
      isHeavy ? 0.15 : 0.09,
      'bandpass',
      isHeavy ? 420 : isKnife ? 1850 : 650,
      1.2,
      isHeavy ? 0.15 : 0.11,
    );
  }

  public playHeartbeat(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.counters.heartbeats += 1;
    for (const [idx, offset] of [0, 0.18].entries()) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 64 : 52, now + offset);
      osc.frequency.exponentialRampToValueAtTime(idx === 0 ? 34 : 30, now + offset + 0.14);
      gain.gain.setValueAtTime(idx === 0 ? 0.24 : 0.15, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.15);
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(now + offset);
      osc.stop(now + offset + 0.16);
      this.trackVoice(offset + 0.16);
    }
  }

  public playCarDoor(entering: boolean): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.counters.doorEvents += 1;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(entering ? 105 : 135, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.13);
    this.playNoiseBurst(this.sfxBus, this.noises.white, 0.03, 'highpass', 1800, 1.4, 0.08, 0.015);
    this.trackVoice(0.13);
  }

  public playDoorLatch(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastDoorLatchAt < DOOR_LATCH_COOLDOWN_SEC) return;
    this.lastDoorLatchAt = now;
    this.counters.doorEvents += 1;
    // Stage 1: metallic handle click
    this.playNoiseBurst(this.sfxBus, this.noises.white, 0.024, 'bandpass', 2200, 2.2, 0.08);
    // Stage 2: timber thud
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now + 0.025);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.1);
    gain.gain.setValueAtTime(0.16, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now + 0.025);
    osc.stop(now + 0.12);
    this.trackVoice(0.12);
  }

  public playDoorLock(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.counters.doorEvents += 1;
    for (const [idx, freq] of [720, 480].entries()) {
      const t = now + idx * 0.045;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.055, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(t);
      osc.stop(t + 0.045);
      this.trackVoice(idx * 0.045 + 0.045);
    }
  }

  public playDoorKnock(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.counters.doorEvents += 1;
    for (let i = 0; i < 3; i += 1) {
      const t = now + i * 0.13;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240 - i * 10, t);
      osc.frequency.exponentialRampToValueAtTime(95, t + 0.055);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(t);
      osc.stop(t + 0.07);
      this.trackVoice(i * 0.13 + 0.07);
    }
  }

  public playSwitchClick(): void {
    if (this.ctx.state !== 'running') return;
    this.playNoiseBurst(this.sfxBus, this.noises.white, 0.02, 'bandpass', 2400, 2.5, 0.08);
  }

  public playCarAction(kind: CarActionSoundKind): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (kind === 'refuel') {
      for (let i = 0; i < 3; i += 1) {
        const t = now + i * 0.09;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(220 + i * 45, t);
        osc.frequency.exponentialRampToValueAtTime(340 + i * 55, t + 0.065);
        gain.gain.setValueAtTime(0.08, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
        osc.connect(gain);
        gain.connect(this.sfxBus);
        osc.start(t);
        osc.stop(t + 0.08);
        this.trackVoice(i * 0.09 + 0.08);
      }
    } else if (kind === 'repair') {
      for (const [idx, freq] of [1180, 1740].entries()) {
        const t = now + idx * 0.07;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.075, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        osc.connect(gain);
        gain.connect(this.sfxBus);
        osc.start(t);
        osc.stop(t + 0.15);
        this.trackVoice(idx * 0.07 + 0.15);
      }
    } else {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(46, now + 0.11);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.13);
      this.trackVoice(0.13);
    }
  }

  public playWaterSip(): void {
    if (this.ctx.state !== 'running') return;
    this.playNoiseBurst(this.sfxBus, this.noises.pink, 0.18, 'bandpass', 920, 1.4, 0.08);
  }

  public playConsumeItem(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(460, now + 0.06);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.09);
    this.trackVoice(0.09);
  }

  // --- Warm Editorial UI Foley (bypasses worldPauseGateGain!) ---

  public playUiClick(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.counters.uiClicks += 1;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(560, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.032);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    osc.connect(gain);
    gain.connect(this.uiBus);
    osc.start(now);
    osc.stop(now + 0.042);
    this.trackVoice(0.042);
  }

  public playUiHover(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastHoverAt < UI_HOVER_COOLDOWN_SEC) return;
    this.lastHoverAt = now;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(840, now);
    gain.gain.setValueAtTime(0.032, now); // ~ -30 dB subtle editorial brush
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
    osc.connect(gain);
    gain.connect(this.uiBus);
    osc.start(now);
    osc.stop(now + 0.026);
    this.trackVoice(0.026);
  }

  public playUiConfirm(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    for (const [idx, freq] of [520, 780].entries()) {
      const t = now + idx * 0.045;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.075, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(gain);
      gain.connect(this.uiBus);
      osc.start(t);
      osc.stop(t + 0.1);
      this.trackVoice(idx * 0.045 + 0.1);
    }
  }

  public playUiOpen(): void {
    if (this.ctx.state !== 'running') return;
    this.counters.uiOpens += 1;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.075);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.uiBus);
    osc.start(now);
    osc.stop(now + 0.1);
    this.trackVoice(0.1);
  }

  public playUiClose(): void {
    if (this.ctx.state !== 'running') return;
    this.counters.uiCloses += 1;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.07);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.uiBus);
    osc.start(now);
    osc.stop(now + 0.09);
    this.trackVoice(0.09);
  }

  public playPageTurn(): void {
    if (this.ctx.state !== 'running') return;
    this.counters.pageTurns += 1;
    this.playNoiseBurst(this.uiBus, this.noises.pink, 0.11, 'bandpass', 1650, 1.3, 0.06);
  }

  public playPurchase(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.counters.purchases += 1;
    // Register drawer click
    this.playNoiseBurst(this.uiBus, this.noises.white, 0.025, 'bandpass', 2400, 1.8, 0.07);
    // Warm bell chime (G6 + C7)
    for (const [idx, freq] of [1567.98, 2093.0].entries()) {
      const t = now + 0.03 + idx * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.068, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.connect(gain);
      gain.connect(this.uiBus);
      osc.start(t);
      osc.stop(t + 0.22);
      this.trackVoice(0.03 + idx * 0.075 + 0.22);
    }
  }

  public playMilestone(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Warm major-9th arpeggio: C5 - E5 - G5 - B5 - D6
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    for (const [idx, freq] of notes.entries()) {
      const t = now + idx * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.088, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(gain);
      gain.connect(this.uiBus);
      osc.start(t);
      osc.stop(t + 0.44);
      this.trackVoice(idx * 0.075 + 0.44);
    }
  }

  public playSeatbeltClick(fastened: boolean): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(fastened ? 620 : 410, now);
    osc.frequency.exponentialRampToValueAtTime(fastened ? 980 : 280, now + 0.06);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.uiBus);
    osc.start(now);
    osc.stop(now + 0.09);
    this.trackVoice(0.09);
  }

  public playIncome(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.counters.incomes = (this.counters.incomes ?? 0) + 1;
    // Soft warm chime (E5 -> B5) distinct from register clink playPurchase()
    for (const [idx, freq] of [659.25, 987.77].entries()) {
      const t = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.062, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain);
      gain.connect(this.uiBus);
      osc.start(t);
      osc.stop(t + 0.26);
      this.trackVoice(idx * 0.065 + 0.26);
    }
  }

  public playLevelUp(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.counters.levelUps = (this.counters.levelUps ?? 0) + 1;
    // Warm ascending major arpeggio on skill Nv up: A4 - C#5 - E5 - A5
    const notes = [440.0, 554.37, 659.25, 880.0];
    for (const [idx, freq] of notes.entries()) {
      const t = now + idx * 0.068;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx === notes.length - 1 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.082, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(gain);
      gain.connect(this.uiBus);
      osc.start(t);
      osc.stop(t + 0.38);
      this.trackVoice(idx * 0.068 + 0.38);
    }
  }

  /**
   * 2-3 short filtered pink-noise box knocks when cargo jolts over a curb (0 extra persistent nodes).
   */
  public playCargoRattle(loss = 0.5): void {
    if (this.ctx.state !== 'running') return;
    this.counters.cargoRattles = (this.counters.cargoRattles ?? 0) + 1;
    const isHeavy = loss >= 1.2;
    const knocks = isHeavy ? 3 : 2;
    const baseVol = isHeavy ? 0.14 : 0.095;
    for (let i = 0; i < knocks; i += 1) {
      const delay = i * 0.055;
      const freq = 420 + i * 165;
      this.playNoiseBurst(
        this.sfxBus,
        this.noises.pink,
        0.048,
        'bandpass',
        freq,
        2.3,
        baseVol * (1 - i * 0.18),
        delay,
      );
    }
  }

  /**
   * Warm 3-note bedside wake-up chime on uiBus (bypasses worldPauseGateGain during hospital dialogue).
   */
  public playHospitalWakeUp(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.counters.hospitalChimes = (this.counters.hospitalChimes ?? 0) + 1;
    const notes = [349.23, 440.0, 523.25]; // F4 -> A4 -> C5
    for (let i = 0; i < notes.length; i += 1) {
      const t = now + i * 0.11;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i]!, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.075, t + 0.035);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
      osc.connect(gain);
      gain.connect(this.uiBus);
      osc.start(t);
      osc.stop(t + 0.55);
      this.trackVoice(i * 0.11 + 0.55);
    }
  }
}
