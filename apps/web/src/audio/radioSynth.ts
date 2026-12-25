import { safeSetTarget } from './dspUtils';
import type { NoiseBuffers } from './types';

export interface RadioSynthMetrics {
  enabled: boolean;
  active: boolean;
  gainTarget: number;
  chordIndex: number;
  chordsPlayed: number;
}

const CHORD_DURATION_SEC = 3.2;
const RADIO_ACTIVE_GAIN = 0.14;
const VINYL_HISS_GAIN = 0.022;
const RADIO_MUTE_TAU_SEC = 0.015; // -40dB in <= 60ms when paused or switched off

// Warm nocturnal FM 98.7 lo-fi electric piano chord progression: Fmaj7 -> Em7 -> Dm7 -> Cmaj7
const LOFI_CHORDS_HZ: ReadonlyArray<ReadonlyArray<number>> = [
  [174.61, 220.0, 261.63, 329.63],
  [164.81, 196.0, 246.94, 293.66],
  [146.83, 174.61, 220.0, 261.63],
  [130.81, 164.81, 196.0, 246.94],
];

/**
 * Lightweight deterministic procedural Web Audio synth for "FM 98.7 • RÁDIO AURORA".
 * Routed into vehicleOcclusionBus (so cabin occlusion & worldPauseGateGain apply automatically).
 */
export class RadioAuroraSynth {
  private readonly ctx: AudioContext;
  private readonly noises: NoiseBuffers;
  private readonly radioGain: GainNode;
  private readonly chordFilter: BiquadFilterNode;
  private readonly hissFilter: BiquadFilterNode;
  private readonly hissGain: GainNode;
  private hissSource: AudioBufferSourceNode | null = null;

  private enabled = false;
  private active = false;
  private gainTarget = 0;
  private chordIndex = 0;
  private chordsPlayed = 0;
  private chordTimer = 0;

  constructor(ctx: AudioContext, noises: NoiseBuffers, outputBus: AudioNode) {
    this.ctx = ctx;
    this.noises = noises;

    const radioGain = ctx.createGain();
    radioGain.gain.value = 0;
    radioGain.connect(outputBus);

    const chordFilter = ctx.createBiquadFilter();
    chordFilter.type = 'lowpass';
    chordFilter.frequency.value = 960;
    chordFilter.Q.value = 0.65;
    chordFilter.connect(radioGain);

    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 2150;
    hissFilter.Q.value = 0.7;

    const hissGain = ctx.createGain();
    hissGain.gain.value = 0;
    hissFilter.connect(hissGain);
    hissGain.connect(radioGain);

    this.radioGain = radioGain;
    this.chordFilter = chordFilter;
    this.hissFilter = hissFilter;
    this.hissGain = hissGain;
  }

  private ensureHissStarted(): void {
    if (this.hissSource) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noises.pink;
      src.loop = true;
      src.connect(this.hissFilter);
      src.start();
      this.hissSource = src;
    } catch {
      this.hissSource = null;
    }
  }

  private playChord(chord: ReadonlyArray<number>, now: number): void {
    if (this.ctx.state !== 'running') return;
    for (let i = 0; i < chord.length; i += 1) {
      const freq = chord[i]!;
      const t = now + i * 0.028;
      const osc = this.ctx.createOscillator();
      const noteGain = this.ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const peak = i === 0 ? 0.14 : 0.095;
      noteGain.gain.setValueAtTime(0.0005, t);
      noteGain.gain.linearRampToValueAtTime(peak, t + 0.12);
      noteGain.gain.exponentialRampToValueAtTime(0.0005, t + CHORD_DURATION_SEC + 0.35);
      osc.connect(noteGain);
      noteGain.connect(this.chordFilter);
      osc.start(t);
      osc.stop(t + CHORD_DURATION_SEC + 0.42);
    }
    this.chordsPlayed += 1;
  }

  public sync(dt: number, enabled: boolean, inCar: boolean, isPaused: boolean): void {
    this.enabled = Boolean(enabled);
    const shouldPlay = this.enabled && inCar && !isPaused && this.ctx.state === 'running';
    const now = this.ctx.currentTime;

    if (!shouldPlay) {
      if (this.active || this.gainTarget !== 0) {
        this.active = false;
        this.gainTarget = 0;
        safeSetTarget(this.radioGain.gain, 0, now, RADIO_MUTE_TAU_SEC);
        safeSetTarget(this.hissGain.gain, 0, now, RADIO_MUTE_TAU_SEC);
      }
      return;
    }

    const justStarted = !this.active;
    this.active = true;
    this.gainTarget = RADIO_ACTIVE_GAIN;
    this.ensureHissStarted();
    safeSetTarget(this.radioGain.gain, RADIO_ACTIVE_GAIN, now, 0.08);
    safeSetTarget(this.hissGain.gain, VINYL_HISS_GAIN, now, 0.08);

    if (justStarted) {
      this.chordTimer = CHORD_DURATION_SEC;
      const chord = LOFI_CHORDS_HZ[this.chordIndex % LOFI_CHORDS_HZ.length]!;
      this.playChord(chord, now);
      this.chordIndex = (this.chordIndex + 1) % LOFI_CHORDS_HZ.length;
      return;
    }

    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.25, dt) : 0;
    this.chordTimer -= safeDt;
    if (this.chordTimer <= 0) {
      this.chordTimer = CHORD_DURATION_SEC;
      const chord = LOFI_CHORDS_HZ[this.chordIndex % LOFI_CHORDS_HZ.length]!;
      this.playChord(chord, now);
      this.chordIndex = (this.chordIndex + 1) % LOFI_CHORDS_HZ.length;
    }
  }

  public reset(): void {
    this.active = false;
    this.gainTarget = 0;
    this.chordIndex = 0;
    this.chordsPlayed = 0;
    this.chordTimer = 0;
    if (this.ctx.state === 'running') {
      const now = this.ctx.currentTime;
      safeSetTarget(this.radioGain.gain, 0, now, RADIO_MUTE_TAU_SEC);
      safeSetTarget(this.hissGain.gain, 0, now, RADIO_MUTE_TAU_SEC);
    }
  }

  public getMetrics(): RadioSynthMetrics {
    return {
      enabled: this.enabled,
      active: this.active,
      gainTarget: this.gainTarget,
      chordIndex: this.chordIndex,
      chordsPlayed: this.chordsPlayed,
    };
  }

  public destroy(): void {
    if (this.hissSource) {
      try {
        this.hissSource.stop();
        this.hissSource.disconnect();
      } catch {
        // Ignore already-stopped AudioBufferSourceNode
      }
      this.hissSource = null;
    }
    for (const node of [this.hissFilter, this.hissGain, this.chordFilter, this.radioGain]) {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
  }
}
