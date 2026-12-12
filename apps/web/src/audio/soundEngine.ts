import type { GameSnapshot } from '@precious/core';

/**
 * Lightweight 100% procedural Web Audio soundscape engine for Precious.
 * - Zero external audio assets (offline-first PWA compatible).
 * - Unlocks safely on first user gesture (mobile autoplay compliant).
 * - Gracefully no-ops in headless/test environments without AudioContext.
 */
export class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private enabled = true;
  private lastStepHalfCycle = -1;
  private lastHornActive = false;
  private lastSwingActive = false;
  private lastOpenDoorsCount = -1;
  private heartbeatAccumulator = 0;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? 0.35 : 0, this.ctx.currentTime, 0.08);
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Unlocks or lazily creates the Web Audio context on first pointer/key interaction.
   */
  public unlock(): void {
    if (!this.enabled || typeof window === 'undefined') {
      return;
    }
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return;
    }
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.enabled ? 0.35 : 0;
        this.masterGain.connect(this.ctx.destination);
        this.initRainBed();
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private initRainBed(): void {
    if (!this.ctx || !this.masterGain) {
      return;
    }
    // 2 seconds of looped filtered noise for rain/wind ambience
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.04 * white) / 1.04;
      data[i] = lastOut * 2.5;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1200;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();

    this.rainFilter = filter;
    this.rainGain = gain;
  }

  /**
   * Synchronizes procedural ambience and one-shot SFX with the latest GameSnapshot.
   */
  public sync(snapshot: GameSnapshot, dtSeconds: number): void {
    if (!this.enabled || !this.ctx || !this.masterGain || this.ctx.state !== 'running') {
      return;
    }

    const now = this.ctx.currentTime;
    const isPaused = snapshot.speed === 0 || snapshot.status === 'dead';
    const isIndoors = snapshot.player.currentBuildingId !== null;
    const isRaining = snapshot.weather.kind === 'rain' || snapshot.weather.kind === 'storm';

    // 1. Ambient rain / storm bed (muffled indoors via lowpass cutoff)
    if (this.rainGain && this.rainFilter) {
      const targetGain =
        !isPaused && isRaining
          ? (snapshot.weather.kind === 'storm' ? 0.24 : 0.14) *
            Math.max(0.3, snapshot.weather.intensity) *
            (isIndoors ? 0.45 : 1.0)
          : 0;
      const targetCutoff = isIndoors ? 420 : snapshot.weather.kind === 'storm' ? 1850 : 1250;
      this.rainGain.gain.setTargetAtTime(targetGain, now, 0.25);
      this.rainFilter.frequency.setTargetAtTime(targetCutoff, now, 0.25);
    }

    if (isPaused) {
      return;
    }

    // 2. Footsteps synchronized to stridePhase half-cycles
    if (!snapshot.car.inCar && snapshot.player.speed > 0.35 && snapshot.player.posture === 'standing') {
      const halfCycle = Math.floor(snapshot.player.stridePhase / Math.PI);
      if (halfCycle !== this.lastStepHalfCycle) {
        this.lastStepHalfCycle = halfCycle;
        this.playFootstep(isIndoors, isRaining);
      }
    }

    // 3. Car horn rising edge
    const hornActive = snapshot.car.hornTimer > 0;
    if (hornActive && !this.lastHornActive) {
      this.playHorn();
    }
    this.lastHornActive = hornActive;

    // 4. Melee swing rising edge
    const swingActive = snapshot.player.attackSwingTimer > 0;
    if (swingActive && !this.lastSwingActive) {
      this.playMeleeSwing();
    }
    this.lastSwingActive = swingActive;

    // 5. Door open/close latch click
    const openDoorsCount = snapshot.openDoors.length;
    if (this.lastOpenDoorsCount >= 0 && openDoorsCount !== this.lastOpenDoorsCount) {
      this.playDoorClick();
    }
    this.lastOpenDoorsCount = openDoorsCount;

    // 6. Subtle critical-health heartbeat pulse
    if (snapshot.player.needs.health <= 25) {
      this.heartbeatAccumulator += Math.max(0, Math.min(0.25, dtSeconds));
      if (this.heartbeatAccumulator >= 0.92) {
        this.heartbeatAccumulator = 0;
        this.playHeartbeat();
      }
    } else {
      this.heartbeatAccumulator = 0;
    }
  }

  private playFootstep(isIndoors: boolean, isWet: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = isIndoors ? 145 : isWet ? 180 : 110;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.055);

    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  private playDoorClick(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.08);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  private playHorn(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const freq of [380, 475]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.36);
    }
  }

  private playMeleeSwing(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.12);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  private playHeartbeat(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const offset of [0, 0.18]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(offset === 0 ? 64 : 52, now + offset);
      osc.frequency.exponentialRampToValueAtTime(34, now + offset + 0.14);
      gain.gain.setValueAtTime(offset === 0 ? 0.22 : 0.14, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.15);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.16);
    }
  }

  public destroy(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.rainGain = null;
      this.rainFilter = null;
    }
  }
}
