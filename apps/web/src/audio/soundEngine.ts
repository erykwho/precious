import type { GameSnapshot, TileKind } from '@precious/core';
import { type AudioVolumes, DEFAULT_AUDIO_VOLUMES } from '../storage/uiPrefsStorage';

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export type FootstepSurface = 'asphalt' | 'concrete' | 'grass' | 'wood' | 'tile' | 'carpet';

export function resolveFootstepSurface(tileKind?: TileKind | null, isIndoors = false): FootstepSurface {
  switch (tileKind) {
    case 'road':
    case 'bridge':
      return 'asphalt';
    case 'sidewalk':
    case 'floor_concrete':
      return 'concrete';
    case 'grass':
    case 'park':
    case 'forest':
      return 'grass';
    case 'floor_wood':
    case 'floor_parquet':
      return 'wood';
    case 'floor_tile':
    case 'floor_checkered':
      return 'tile';
    case 'floor_carpet':
      return 'carpet';
    default:
      return isIndoors ? 'wood' : 'concrete';
  }
}

/**
 * Rich 100% procedural Web Audio soundscape engine for Precious (Pillar D).
 * - Multi-bus mixer: master -> ambience / sfx / ui
 * - Surface-differentiated footsteps + rain splash overlay
 * - Biome/city/time/weather ambience (rain muffled indoors, city breeze, thunder, birdsong, night crickets)
 * - Continuous vehicle engine hum tracking speed, door/ignition thud, brake noise, dual-tone horn
 * - Subtle editorial UI & gameplay foley (clicks, open/close, purchase chime, consume, milestone)
 * - Zero external audio assets (offline-first PWA compatible) and safe headless no-op.
 */
export class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private uiGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private breezeGain: GainNode | null = null;
  private breezeFilter: BiquadFilterNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private enabled = true;
  private volumes: AudioVolumes = { ...DEFAULT_AUDIO_VOLUMES };

  private lastStepHalfCycle = -1;
  private lastHornActive = false;
  private lastSwingActive = false;
  private lastOpenDoorsCount = -1;
  private lastInCar: boolean | null = null;
  private lastMoney: number | null = null;
  private lastBrakeActive = false;
  private seenCollisionIds = new Set<number>();
  private lastSeatbeltState: boolean | null = null;

  private heartbeatAccumulator = 0;
  private thunderAccumulator = 4.0;
  private wildlifeAccumulator = 1.5;
  private foleySeed = 1337;

  private nextNoiseRand(): number {
    this.foleySeed = (Math.imul(this.foleySeed, 1664525) + 1013904223) >>> 0;
    return this.foleySeed / 4294967296;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.applyMixerGains();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setVolumes(partial: Partial<AudioVolumes>): void {
    this.volumes = {
      master: partial.master !== undefined ? clampUnit(partial.master) : this.volumes.master,
      ambience:
        partial.ambience !== undefined ? clampUnit(partial.ambience) : this.volumes.ambience,
      sfx: partial.sfx !== undefined ? clampUnit(partial.sfx) : this.volumes.sfx,
      ui: partial.ui !== undefined ? clampUnit(partial.ui) : this.volumes.ui,
    };
    this.applyMixerGains();
  }

  public getVolumes(): AudioVolumes {
    return { ...this.volumes };
  }

  private applyMixerGains(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const masterTarget = this.enabled ? this.volumes.master * 0.45 : 0;
    this.masterGain?.gain.setTargetAtTime(masterTarget, now, 0.08);
    this.ambienceGain?.gain.setTargetAtTime(this.volumes.ambience, now, 0.08);
    this.sfxGain?.gain.setTargetAtTime(this.volumes.sfx, now, 0.06);
    this.uiGain?.gain.setTargetAtTime(this.volumes.ui, now, 0.05);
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
        this.ambienceGain = this.ctx.createGain();
        this.sfxGain = this.ctx.createGain();
        this.uiGain = this.ctx.createGain();

        this.masterGain.gain.value = this.enabled ? this.volumes.master * 0.45 : 0;
        this.ambienceGain.gain.value = this.volumes.ambience;
        this.sfxGain.gain.value = this.volumes.sfx;
        this.uiGain.gain.value = this.volumes.ui;

        this.ambienceGain.connect(this.masterGain);
        this.sfxGain.connect(this.masterGain);
        this.uiGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this.initSharedNoiseBuffer();
        this.initAmbienceBeds();
        this.initVehicleEngine();
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private initSharedNoiseBuffer(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i += 1) {
      const white = this.nextNoiseRand() * 2 - 1;
      lastOut = (lastOut + 0.045 * white) / 1.045;
      data[i] = lastOut * 2.6;
    }
    this.noiseBuffer = buffer;
  }

  private initAmbienceBeds(): void {
    if (!this.ctx || !this.ambienceGain || !this.noiseBuffer) {
      return;
    }

    // 1. Rain / storm filtered bed
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuffer;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'lowpass';
    rainFilter.frequency.value = 1250;
    const rainGain = this.ctx.createGain();
    rainGain.gain.value = 0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(this.ambienceGain);
    rainSrc.start();
    this.rainFilter = rainFilter;
    this.rainGain = rainGain;

    // 2. Biome / city breeze bed
    const breezeSrc = this.ctx.createBufferSource();
    breezeSrc.buffer = this.noiseBuffer;
    breezeSrc.loop = true;
    const breezeFilter = this.ctx.createBiquadFilter();
    breezeFilter.type = 'bandpass';
    breezeFilter.frequency.value = 340;
    breezeFilter.Q.value = 0.65;
    const breezeGain = this.ctx.createGain();
    breezeGain.gain.value = 0;
    breezeSrc.connect(breezeFilter);
    breezeFilter.connect(breezeGain);
    breezeGain.connect(this.ambienceGain);
    breezeSrc.start();
    this.breezeFilter = breezeFilter;
    this.breezeGain = breezeGain;
  }

  private initVehicleEngine(): void {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 48;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 160;
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start();

    this.engineOsc = osc;
    this.engineFilter = filter;
    this.engineGain = gain;
  }

  /**
   * Synchronizes procedural ambience, vehicle engine, footsteps, and one-shot SFX with GameSnapshot.
   */
  public sync(snapshot: GameSnapshot, dtSeconds: number, surfaceTile?: TileKind | null): void {
    if (!this.enabled || !this.ctx || !this.masterGain || this.ctx.state !== 'running') {
      return;
    }

    const now = this.ctx.currentTime;
    const clampedDt = Math.max(0, Math.min(0.25, dtSeconds));
    const isPaused = snapshot.speed === 0 || snapshot.status === 'dead';
    const isIndoors = snapshot.player.currentBuildingId !== null;
    const weatherKind = snapshot.weather.kind;
    const isRaining = weatherKind === 'rain' || weatherKind === 'storm';
    const hour = snapshot.clock.hour + snapshot.clock.minute / 60;

    // 1. Rain / storm ambience bed (muffled indoors)
    if (this.rainGain && this.rainFilter) {
      const targetGain =
        !isPaused && isRaining
          ? (weatherKind === 'storm' ? 0.34 : 0.2) *
            Math.max(0.35, snapshot.weather.intensity) *
            (isIndoors ? 0.42 : 1.0)
          : 0;
      const targetCutoff = isIndoors ? 390 : weatherKind === 'storm' ? 1950 : 1320;
      this.rainGain.gain.setTargetAtTime(targetGain, now, 0.25);
      this.rainFilter.frequency.setTargetAtTime(targetCutoff, now, 0.25);
    }

    // 2. Biome / city breeze bed
    if (this.breezeGain && this.breezeFilter) {
      const city = snapshot.currentContainingCityId;
      const baseBreeze =
        weatherKind === 'storm'
          ? 0.14
          : weatherKind === 'overcast'
            ? 0.08
            : city === 'porto_sol'
              ? 0.075
              : city === 'serra_verde'
                ? 0.065
                : 0.045;
      const targetBreeze = isPaused ? 0 : baseBreeze * (isIndoors ? 0.25 : 1.0);
      const targetFreq =
        city === 'porto_sol' ? 210 : city === 'serra_verde' ? 460 : 320;
      this.breezeGain.gain.setTargetAtTime(targetBreeze, now, 0.35);
      this.breezeFilter.frequency.setTargetAtTime(targetFreq, now, 0.4);
    }

    // 3. Continuous vehicle engine synth (with damaged-engine sputter below 35%)
    if (this.engineOsc && this.engineFilter && this.engineGain) {
      const engineRunning = !isPaused && snapshot.car.inCar && snapshot.carFuel > 0 && snapshot.carHealth > 0;
      const absSpeed = Math.abs(snapshot.car.speed);
      const engineHp = snapshot.car.damageZones?.engine ?? snapshot.carHealth;
      const sputter =
        engineRunning && engineHp < 35
          ? Math.sin(now * 23) * Math.sin(now * 7.3) > 0.35
            ? 0.25
            : 1.0
          : 1.0;
      const targetGain = engineRunning ? Math.min(0.11, 0.042 + absSpeed * 0.008) * sputter : 0;
      const targetFreq = (44 + Math.min(72, absSpeed * 8.2)) * (sputter < 1 ? 0.72 : 1.0);
      const targetCutoff = 140 + Math.min(420, absSpeed * 42);
      this.engineGain.gain.setTargetAtTime(targetGain, now, sputter < 1 ? 0.04 : 0.12);
      this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.08);
      this.engineFilter.frequency.setTargetAtTime(targetCutoff, now, 0.1);
    }

    if (isPaused) {
      return;
    }

    // 4. Car enter/exit door thud + ignition
    if (this.lastInCar !== null && snapshot.car.inCar !== this.lastInCar) {
      this.playCarDoor(snapshot.car.inCar);
    }
    this.lastInCar = snapshot.car.inCar;

    // 5. Tire brake/cornering skid burst scaled by speed & wetness
    const hardCorner =
      Math.abs(snapshot.car.lateralVelocity) > (isRaining ? 1.4 : 2.1) &&
      Math.abs(snapshot.car.speed) > 3.2;
    const brakeActive =
      snapshot.car.inCar &&
      ((snapshot.car.brakeLightsOn && Math.abs(snapshot.car.speed) > 2.6) || hardCorner);
    if (brakeActive && !this.lastBrakeActive) {
      this.playBrakeScreech();
    }
    this.lastBrakeActive = brakeActive;

    // 5b. Layered collision impacts & seatbelt click
    for (const ev of snapshot.collisionEvents) {
      if (!this.seenCollisionIds.has(ev.id)) {
        this.seenCollisionIds.add(ev.id);
        this.playCrashImpact(ev.magnitude, ev.material, ev.brokenPropKind);
      }
    }
    if (this.seenCollisionIds.size > 128) {
      this.seenCollisionIds.clear();
    }
    if (
      snapshot.car.inCar &&
      this.lastSeatbeltState !== null &&
      this.lastSeatbeltState !== snapshot.car.seatbeltFastened
    ) {
      this.playSeatbeltClick(snapshot.car.seatbeltFastened);
    }
    this.lastSeatbeltState = snapshot.car.inCar ? snapshot.car.seatbeltFastened : null;

    // 6. Periodic storm thunder rumble
    if (weatherKind === 'storm') {
      this.thunderAccumulator += clampedDt;
      if (this.thunderAccumulator >= 11.4) {
        this.thunderAccumulator = 0;
        this.playThunder(isIndoors);
      }
    } else {
      this.thunderAccumulator = 4.0;
    }

    // 7. Distant birdsong (clear/overcast daytime) & crickets (dry nights) outdoors
    if (!isIndoors && !isRaining) {
      this.wildlifeAccumulator += clampedDt;
      const isDay = hour >= 6 && hour < 17.5;
      const isNight = hour >= 20 || hour < 4.5;
      if (isDay && this.wildlifeAccumulator >= 6.8 + this.nextNoiseRand() * 4.5) {
        this.wildlifeAccumulator = 0;
        this.playBirdChirp(snapshot.currentContainingCityId === 'serra_verde' || surfaceTile === 'park' || surfaceTile === 'forest');
      } else if (isNight && this.wildlifeAccumulator >= 3.4 + this.nextNoiseRand() * 2.2) {
        this.wildlifeAccumulator = 0;
        this.playCricketChirp();
      }
    }

    // 8. Surface-differentiated footsteps synchronized to stridePhase half-cycles
    if (!snapshot.car.inCar && snapshot.player.speed > 0.35 && snapshot.player.posture === 'standing') {
      const halfCycle = Math.floor(snapshot.player.stridePhase / Math.PI);
      if (halfCycle !== this.lastStepHalfCycle) {
        this.lastStepHalfCycle = halfCycle;
        const surface = resolveFootstepSurface(surfaceTile, isIndoors);
        this.playFootstep(surface, !isIndoors && isRaining);
      }
    }

    // 9. Money gain chime (work shift pay / ATM bonus)
    if (this.lastMoney !== null && snapshot.player.needs.money - this.lastMoney >= 1) {
      this.playPurchase();
    }
    this.lastMoney = snapshot.player.needs.money;

    // 10. Car horn rising edge
    const hornActive = snapshot.car.hornTimer > 0;
    if (hornActive && !this.lastHornActive) {
      this.playHorn();
    }
    this.lastHornActive = hornActive;

    // 11. Melee swing rising edge
    const swingActive = snapshot.player.attackSwingTimer > 0;
    if (swingActive && !this.lastSwingActive) {
      this.playMeleeSwing();
    }
    this.lastSwingActive = swingActive;

    // 12. Door open/close latch click
    const openDoorsCount = snapshot.openDoors.length;
    if (this.lastOpenDoorsCount >= 0 && openDoorsCount !== this.lastOpenDoorsCount) {
      this.playDoorClick();
    }
    this.lastOpenDoorsCount = openDoorsCount;

    // 13. Critical-health heartbeat pulse
    if (snapshot.player.needs.health <= 25) {
      this.heartbeatAccumulator += clampedDt;
      if (this.heartbeatAccumulator >= 0.92) {
        this.heartbeatAccumulator = 0;
        this.playHeartbeat();
      }
    } else {
      this.heartbeatAccumulator = 0;
    }
  }

  private playNoiseBurst(
    destination: AudioNode,
    duration: number,
    filterType: BiquadFilterType,
    frequency: number,
    q: number,
    volume: number,
  ): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(frequency, now);
    filter.Q.setValueAtTime(q, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    src.start(now, this.nextNoiseRand() * 1.2);
    src.stop(now + duration + 0.02);
  }

  private playFootstep(surface: FootstepSurface, isWet: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const pitchJitter = 0.92 + this.nextNoiseRand() * 0.16;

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
        break;
      case 'tile':
        baseFreq = 310 * pitchJitter;
        vol = 0.095;
        dur = 0.04;
        this.playNoiseBurst(this.sfxGain, 0.028, 'highpass', 1800, 1.2, 0.05);
        break;
      case 'carpet':
        baseFreq = 82 * pitchJitter;
        vol = 0.055;
        dur = 0.06;
        break;
      case 'grass':
        baseFreq = 78 * pitchJitter;
        vol = 0.065;
        dur = 0.05;
        this.playNoiseBurst(this.sfxGain, 0.075, 'bandpass', 1100 * pitchJitter, 1.1, 0.09);
        break;
      case 'concrete':
        baseFreq = 135 * pitchJitter;
        vol = 0.105;
        dur = 0.048;
        this.playNoiseBurst(this.sfxGain, 0.032, 'bandpass', 1450 * pitchJitter, 2.0, 0.065);
        break;
      case 'asphalt':
      default:
        baseFreq = 112 * pitchJitter;
        vol = 0.11;
        dur = 0.052;
        this.playNoiseBurst(this.sfxGain, 0.035, 'lowpass', 950 * pitchJitter, 0.8, 0.055);
        break;
    }

    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + dur);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.01);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + dur + 0.015);

    if (isWet) {
      this.playNoiseBurst(this.sfxGain, 0.065, 'highpass', 2200, 0.9, 0.085);
    }
  }

  private playDoorClick(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.085);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  private playCarDoor(entering: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(entering ? 105 : 135, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  private playBrakeScreech(): void {
    if (!this.ctx || !this.sfxGain) return;
    this.playNoiseBurst(this.sfxGain, 0.22, 'bandpass', 2100, 4.5, 0.075);
  }

  private playThunder(isIndoors: boolean): void {
    if (!this.ctx || !this.ambienceGain) return;
    this.playNoiseBurst(
      this.ambienceGain,
      1.85,
      'lowpass',
      isIndoors ? 115 : 185,
      0.85,
      isIndoors ? 0.18 : 0.34,
    );
  }

  private playBirdChirp(stronger: boolean): void {
    if (!this.ctx || !this.ambienceGain) return;
    const now = this.ctx.currentTime;
    const base = 2400 + this.nextNoiseRand() * 900;
    const vol = stronger ? 0.036 : 0.02;
    for (let i = 0; i < 2; i += 1) {
      const t = now + i * 0.12;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 1.28, t + 0.055);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(vol, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      osc.connect(gain);
      gain.connect(this.ambienceGain);
      osc.start(t);
      osc.stop(t + 0.095);
    }
  }

  private playCricketChirp(): void {
    if (!this.ctx || !this.ambienceGain) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i += 1) {
      const t = now + i * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(4150, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.016, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      osc.connect(gain);
      gain.connect(this.ambienceGain);
      osc.start(t);
      osc.stop(t + 0.05);
    }
  }

  private playHorn(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    for (const freq of [380, 475]) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = freq * 1.4;
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.36);
    }
  }

  private playMeleeSwing(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.12);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);
    this.playNoiseBurst(this.sfxGain, 0.11, 'bandpass', 650, 1.2, 0.12);
  }

  private playHeartbeat(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    for (const offset of [0, 0.18]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(offset === 0 ? 64 : 52, now + offset);
      osc.frequency.exponentialRampToValueAtTime(34, now + offset + 0.14);
      gain.gain.setValueAtTime(offset === 0 ? 0.24 : 0.15, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.15);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.16);
    }
  }

  // --- Editorial UI & Gameplay One-Shot Foley ---

  public playUiClick(): void {
    if (!this.enabled || !this.ctx || !this.uiGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.032);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
    osc.connect(gain);
    gain.connect(this.uiGain);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  public playUiOpen(): void {
    if (!this.enabled || !this.ctx || !this.uiGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.075);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.uiGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playUiClose(): void {
    if (!this.enabled || !this.ctx || !this.uiGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.07);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.uiGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playPurchase(): void {
    if (!this.enabled || !this.ctx || !this.uiGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    for (const [idx, freq] of [740, 1046.5].entries()) {
      const t = now + idx * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(gain);
      gain.connect(this.uiGain);
      osc.start(t);
      osc.stop(t + 0.16);
    }
  }

  public playConsumeItem(): void {
    if (!this.enabled || !this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(460, now + 0.06);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playMilestone(): void {
    if (!this.enabled || !this.ctx || !this.uiGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    for (const [idx, freq] of [523.25, 659.25, 783.99].entries()) {
      const t = now + idx * 0.09;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(gain);
      gain.connect(this.uiGain);
      osc.start(t);
      osc.stop(t + 0.38);
    }
  }

  public playCrashImpact(
    magnitude: number,
    material: 'rigid_structure' | 'deformable_prop' | 'vehicle',
    brokenPropKind?: string,
  ): void {
    if (!this.enabled || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const intensity = clampUnit(magnitude / 7.5);

    // 1. Deep metallic/chassis thud
    const thudOsc = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thudOsc.type = 'sawtooth';
    thudOsc.frequency.setValueAtTime(material === 'deformable_prop' ? 140 : 95, now);
    thudOsc.frequency.exponentialRampToValueAtTime(28, now + 0.19);
    thudGain.gain.setValueAtTime(0.18 + intensity * 0.28, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    const thudFilter = this.ctx.createBiquadFilter();
    thudFilter.type = 'lowpass';
    thudFilter.frequency.value = 340;
    thudOsc.connect(thudFilter);
    thudFilter.connect(thudGain);
    thudGain.connect(this.sfxGain);
    thudOsc.start(now);
    thudOsc.stop(now + 0.26);

    // 2. Crunch / metallic scrape burst
    const crunchSrc = this.ctx.createBufferSource();
    crunchSrc.buffer = this.noiseBuffer;
    const crunchFilter = this.ctx.createBiquadFilter();
    crunchFilter.type = 'bandpass';
    crunchFilter.frequency.value = brokenPropKind === 'fire_hydrant' ? 2200 : 880 + intensity * 1200;
    crunchFilter.Q.value = 1.2;
    const crunchGain = this.ctx.createGain();
    crunchGain.gain.setValueAtTime(0.12 + intensity * 0.22, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.001, now + (brokenPropKind === 'fire_hydrant' ? 0.55 : 0.28));
    crunchSrc.connect(crunchFilter);
    crunchFilter.connect(crunchGain);
    crunchGain.connect(this.sfxGain);
    crunchSrc.start(now);
    crunchSrc.stop(now + 0.6);

    // 3. Glass shatter layer on heavy impacts
    if (intensity >= 0.55 && material !== 'deformable_prop') {
      const glassSrc = this.ctx.createBufferSource();
      glassSrc.buffer = this.noiseBuffer;
      const glassFilter = this.ctx.createBiquadFilter();
      glassFilter.type = 'highpass';
      glassFilter.frequency.value = 3600;
      const glassGain = this.ctx.createGain();
      glassGain.gain.setValueAtTime(0.11 * intensity, now + 0.04);
      glassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      glassSrc.connect(glassFilter);
      glassFilter.connect(glassGain);
      glassGain.connect(this.sfxGain);
      glassSrc.start(now + 0.04);
      glassSrc.stop(now + 0.36);
    }
  }

  public playSeatbeltClick(fastened: boolean): void {
    if (!this.enabled || !this.ctx || !this.uiGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(fastened ? 620 : 410, now);
    osc.frequency.exponentialRampToValueAtTime(fastened ? 980 : 280, now + 0.06);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.uiGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public destroy(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.ambienceGain = null;
      this.sfxGain = null;
      this.uiGain = null;
      this.noiseBuffer = null;
      this.rainGain = null;
      this.rainFilter = null;
      this.breezeGain = null;
      this.breezeFilter = null;
      this.engineOsc = null;
      this.engineFilter = null;
      this.engineGain = null;
    }
  }
}
