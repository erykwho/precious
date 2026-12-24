import {
  isEngineSputtering,
  type CarState,
  type GameSnapshot,
  type VehicleTierId,
} from '@precious/core';
import {
  DeterministicAudioPrng,
  clampRange,
  clampUnit,
  createSoftClipCurve,
  safeSetTarget,
} from './dspUtils';
import type {
  AudioDebugCounters,
  NoiseBuffers,
  ResolvedSurfaceContext,
  VehicleAudioProfile,
  VehicleEngineMetrics,
  VehicleSkidMetrics,
} from './types';

export const VEHICLE_AUDIO_PROFILES: Record<VehicleTierId, VehicleAudioProfile> = {
  compact_sedan: {
    tierId: 'compact_sedan',
    idleHz: 30,
    redlineHz: 148,
    harm3Ratio: 2.0,
    drive: 1.8,
    exhaustBaseHz: 180,
    exhaustSpanHz: 1470,
    cabinCutoffHz: 1150,
    hornLowHz: 380,
    hornHighHz: 475,
  },
  city_hatch: {
    tierId: 'city_hatch',
    idleHz: 34,
    redlineHz: 168,
    harm3Ratio: 2.5,
    drive: 2.1,
    exhaustBaseHz: 220,
    exhaustSpanHz: 1680,
    cabinCutoffHz: 1280,
    hornLowHz: 405,
    hornHighHz: 505,
  },
  utility_pickup: {
    tierId: 'utility_pickup',
    idleHz: 23,
    redlineHz: 108,
    harm3Ratio: 1.5,
    drive: 2.6,
    exhaustBaseHz: 140,
    exhaustSpanHz: 1110,
    cabinCutoffHz: 1020,
    hornLowHz: 315,
    hornHighHz: 395,
  },
  sport_coupe: {
    tierId: 'sport_coupe',
    idleHz: 36,
    redlineHz: 195,
    harm3Ratio: 3.0,
    drive: 3.1,
    exhaustBaseHz: 280,
    exhaustSpanHz: 2320,
    cabinCutoffHz: 1480,
    hornLowHz: 415,
    hornHighHz: 520,
  },
  executive_sedan: {
    tierId: 'executive_sedan',
    idleHz: 27,
    redlineHz: 126,
    harm3Ratio: 1.5,
    drive: 1.3,
    exhaustBaseHz: 155,
    exhaustSpanHz: 1165,
    cabinCutoffHz: 860,
    hornLowHz: 355,
    hornHighHz: 445,
  },
};

type OptionalCarSignalFields = CarState & {
  hazardLightsOn?: boolean;
  turnSignal?: 'none' | 'left' | 'right';
};

interface ActiveHornVoice {
  oscA: OscillatorNode;
  oscB: OscillatorNode;
  gain: GainNode;
}

const RELAY_HALF_PERIOD_SEC = 0.345; // 1.45 Hz turn-signal / hazard flasher

/**
 * Multi-layered procedural vehicle synthesizer:
 * - 4-oscillator engine per VehicleTierId through tanh waveshaper + intake BP & exhaust LP
 * - Gear-shift throttle-cut blip + intake puff, engine sputter/misfire & rod-knock below 40/35% HP
 * - Ignition starter crank & zero-fuel/HP stall gasp
 * - 3 continuous surface skid/road loops (dryScreech, wetHiss, gravelScrunch)
 * - Dual-tone soft-clipped horn + 1.45 Hz turn-signal / hazard relay tick-tock
 */
export class VehicleAudioSynth {
  private readonly ctx: AudioContext;
  private readonly noises: NoiseBuffers;
  private readonly vehicleBus: AudioNode;
  private readonly sfxBus: AudioNode;
  private readonly counters: AudioDebugCounters;
  private readonly rng = new DeterministicAudioPrng(7331);

  private subOsc: OscillatorNode | null = null;
  private fundOsc: OscillatorNode | null = null;
  private harm2Osc: OscillatorNode | null = null;
  private harm3Osc: OscillatorNode | null = null;
  private harm2Gain: GainNode | null = null;
  private harm3Gain: GainNode | null = null;
  private waveshaper: WaveShaperNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private exhaustFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private drySkidSrc: AudioBufferSourceNode | null = null;
  private drySkidGain: GainNode | null = null;
  private wetSkidSrc: AudioBufferSourceNode | null = null;
  private wetSkidGain: GainNode | null = null;
  private gravelSkidSrc: AudioBufferSourceNode | null = null;
  private gravelSkidGain: GainNode | null = null;

  private persistentNodes: AudioNode[] = [];
  private persistentSources: Array<OscillatorNode | AudioBufferSourceNode> = [];
  private activeTierId: VehicleTierId = 'compact_sedan';
  private activeHorn: ActiveHornVoice | null = null;

  private lastInCar: boolean | null = null;
  private wasEngineRunning = false;
  private lastGearIndex: number | null = null;
  private localShiftTimer = 0;
  private lastHornActive = false;
  private rodKnockAccum = 0;
  private relayAccum = 0;
  private relayTickHigh = true;
  private simTime = 0;

  private engineMetrics: VehicleEngineMetrics = {
    running: false,
    vehicleTierId: 'compact_sedan',
    rpm: 800,
    rpmNormalized: 0,
    gearIndex: 0,
    engineLoad: 0,
    fundamentalHz: VEHICLE_AUDIO_PROFILES.compact_sedan.idleHz,
    exhaustCutoffHz: VEHICLE_AUDIO_PROFILES.compact_sedan.exhaustBaseHz,
    gainTarget: 0,
    sputtering: false,
    misfireActive: false,
    shiftingCutActive: false,
    turnSignalActive: false,
    hazardActive: false,
  };

  private skidMetrics: VehicleSkidMetrics = {
    dryGainTarget: 0,
    wetGainTarget: 0,
    gravelGainTarget: 0,
    maxSkidIntensity: 0,
    roadWetness: 0,
  };

  constructor(
    ctx: AudioContext,
    noises: NoiseBuffers,
    vehicleBus: AudioNode,
    sfxBus: AudioNode,
    counters: AudioDebugCounters,
  ) {
    this.ctx = ctx;
    this.noises = noises;
    this.vehicleBus = vehicleBus;
    this.sfxBus = sfxBus;
    this.counters = counters;

    this.initEngineGraph();
    this.initSkidLoops();
  }

  public getPersistentNodeCount(): number {
    return this.persistentSources.length;
  }

  public getEngineMetrics(): VehicleEngineMetrics {
    return { ...this.engineMetrics };
  }

  public getSkidMetrics(): VehicleSkidMetrics {
    return { ...this.skidMetrics };
  }

  public isHornActive(): boolean {
    return this.lastHornActive || this.activeHorn !== null;
  }

  public reset(): void {
    this.lastInCar = null;
    this.wasEngineRunning = false;
    this.lastGearIndex = null;
    this.localShiftTimer = 0;
    this.lastHornActive = false;
    this.rodKnockAccum = 0;
    this.relayAccum = 0;
    this.relayTickHigh = true;
    this.stopHornVoice();
    this.rng.reset(7331);
  }

  private initEngineGraph(): void {
    const profile = VEHICLE_AUDIO_PROFILES[this.activeTierId];

    const subOsc = this.ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.value = profile.idleHz * 0.5;
    const subGain = this.ctx.createGain();
    subGain.gain.value = 0.26;

    const fundOsc = this.ctx.createOscillator();
    fundOsc.type = 'sawtooth';
    fundOsc.frequency.value = profile.idleHz;
    const fundGain = this.ctx.createGain();
    fundGain.gain.value = 0.42;

    const harm2Osc = this.ctx.createOscillator();
    harm2Osc.type = 'triangle';
    harm2Osc.frequency.value = profile.idleHz * 2.0;
    const harm2Gain = this.ctx.createGain();
    harm2Gain.gain.value = 0.22;

    const harm3Osc = this.ctx.createOscillator();
    harm3Osc.type = 'sawtooth';
    harm3Osc.frequency.value = profile.idleHz * profile.harm3Ratio;
    const harm3Gain = this.ctx.createGain();
    harm3Gain.gain.value = 0.1;

    const sumGain = this.ctx.createGain();
    sumGain.gain.value = 0.55;

    const waveshaper = this.ctx.createWaveShaper();
    waveshaper.curve = createSoftClipCurve(profile.drive);
    waveshaper.oversample = 'none';

    const intakeFilter = this.ctx.createBiquadFilter();
    intakeFilter.type = 'bandpass';
    intakeFilter.frequency.value = 380;
    intakeFilter.Q.value = 1.3;
    const intakeGain = this.ctx.createGain();
    intakeGain.gain.value = 0.34;

    const exhaustFilter = this.ctx.createBiquadFilter();
    exhaustFilter.type = 'lowpass';
    exhaustFilter.frequency.value = profile.exhaustBaseHz;
    exhaustFilter.Q.value = 1.35;
    const exhaustGain = this.ctx.createGain();
    exhaustGain.gain.value = 0.85;

    const engineGain = this.ctx.createGain();
    engineGain.gain.value = 0;

    subOsc.connect(subGain);
    fundOsc.connect(fundGain);
    harm2Osc.connect(harm2Gain);
    harm3Osc.connect(harm3Gain);
    subGain.connect(sumGain);
    fundGain.connect(sumGain);
    harm2Gain.connect(sumGain);
    harm3Gain.connect(sumGain);

    sumGain.connect(waveshaper);
    waveshaper.connect(intakeFilter);
    intakeFilter.connect(intakeGain);
    intakeGain.connect(engineGain);
    waveshaper.connect(exhaustFilter);
    exhaustFilter.connect(exhaustGain);
    exhaustGain.connect(engineGain);
    engineGain.connect(this.vehicleBus);

    subOsc.start();
    fundOsc.start();
    harm2Osc.start();
    harm3Osc.start();

    this.subOsc = subOsc;
    this.fundOsc = fundOsc;
    this.harm2Osc = harm2Osc;
    this.harm3Osc = harm3Osc;
    this.harm2Gain = harm2Gain;
    this.harm3Gain = harm3Gain;
    this.waveshaper = waveshaper;
    this.intakeFilter = intakeFilter;
    this.exhaustFilter = exhaustFilter;
    this.engineGain = engineGain;

    this.persistentSources.push(subOsc, fundOsc, harm2Osc, harm3Osc);
    this.persistentNodes.push(
      subGain,
      fundGain,
      harm2Gain,
      harm3Gain,
      sumGain,
      waveshaper,
      intakeFilter,
      intakeGain,
      exhaustFilter,
      exhaustGain,
      engineGain,
    );
  }

  private initSkidLoops(): void {
    // 1. Dry tire screech: pinkNoise -> dual parallel resonant bandpass
    const drySrc = this.ctx.createBufferSource();
    drySrc.buffer = this.noises.pink;
    drySrc.loop = true;
    const dryBp1 = this.ctx.createBiquadFilter();
    dryBp1.type = 'bandpass';
    dryBp1.frequency.value = 1120;
    dryBp1.Q.value = 6.2;
    const dryBp2 = this.ctx.createBiquadFilter();
    dryBp2.type = 'bandpass';
    dryBp2.frequency.value = 2180;
    dryBp2.Q.value = 7.8;
    const dryGain = this.ctx.createGain();
    dryGain.gain.value = 0;

    drySrc.connect(dryBp1);
    drySrc.connect(dryBp2);
    dryBp1.connect(dryGain);
    dryBp2.connect(dryGain);
    dryGain.connect(this.sfxBus);
    drySrc.start();

    // 2. Wet tire hiss / spray: whiteNoise -> bandpass 2600 Hz
    const wetSrc = this.ctx.createBufferSource();
    wetSrc.buffer = this.noises.white;
    wetSrc.loop = true;
    const wetBp = this.ctx.createBiquadFilter();
    wetBp.type = 'bandpass';
    wetBp.frequency.value = 2600;
    wetBp.Q.value = 0.75;
    const wetGain = this.ctx.createGain();
    wetGain.gain.value = 0;

    wetSrc.connect(wetBp);
    wetBp.connect(wetGain);
    wetGain.connect(this.sfxBus);
    wetSrc.start();

    // 3. Gravel / grass road scrunch: pinkNoise -> bandpass 860 Hz
    const gravelSrc = this.ctx.createBufferSource();
    gravelSrc.buffer = this.noises.pink;
    gravelSrc.loop = true;
    const gravelBp = this.ctx.createBiquadFilter();
    gravelBp.type = 'bandpass';
    gravelBp.frequency.value = 860;
    gravelBp.Q.value = 1.1;
    const gravelGain = this.ctx.createGain();
    gravelGain.gain.value = 0;

    gravelSrc.connect(gravelBp);
    gravelBp.connect(gravelGain);
    gravelGain.connect(this.sfxBus);
    gravelSrc.start();

    this.drySkidSrc = drySrc;
    this.drySkidGain = dryGain;
    this.wetSkidSrc = wetSrc;
    this.wetSkidGain = wetGain;
    this.gravelSkidSrc = gravelSrc;
    this.gravelSkidGain = gravelGain;

    this.persistentSources.push(drySrc, wetSrc, gravelSrc);
    this.persistentNodes.push(dryBp1, dryBp2, dryGain, wetBp, wetGain, gravelBp, gravelGain);
  }

  public sync(
    snapshot: GameSnapshot,
    dt: number,
    isPaused: boolean,
    surfaceCtx: ResolvedSurfaceContext,
    sceneWetness: number | undefined,
  ): void {
    const now = this.ctx.currentTime;
    const tierId = snapshot.vehicleTierId ?? 'compact_sedan';
    const profile = VEHICLE_AUDIO_PROFILES[tierId] ?? VEHICLE_AUDIO_PROFILES.compact_sedan;

    if (tierId !== this.activeTierId) {
      this.activeTierId = tierId;
      if (this.waveshaper) {
        this.waveshaper.curve = createSoftClipCurve(profile.drive);
      }
    }

    const car = snapshot.car as OptionalCarSignalFields;
    const absSpeed = Math.abs(car.speed);
    const isRaining = snapshot.weather.kind === 'rain' || snapshot.weather.kind === 'storm';
    const roadWetness = clampUnit(
      car.roadWetness ?? sceneWetness ?? (isRaining ? Math.max(0.5, snapshot.weather.intensity) : 0),
    );
    const engineRunning = !isPaused && car.inCar && snapshot.carFuel > 0 && snapshot.carHealth > 0;

    const rpmNorm = clampUnit(car.rpmNormalized ?? absSpeed / 12.5);
    const rpm = Number.isFinite(car.rpm) ? (car.rpm as number) : 800 + rpmNorm * 5200;
    const gearIndex =
      car.gearIndex !== undefined
        ? car.gearIndex
        : car.speed < -0.15
          ? -1
          : absSpeed < 0.15
            ? 0
            : Math.min(5, 1 + Math.floor(absSpeed / 2.6));
    const throttle = clampUnit(
      car.throttle ?? (car.brakeLightsOn ? 0 : Math.min(1, absSpeed / 10 + 0.12)),
    );
    const engineLoad = clampUnit(
      car.engineLoad ?? throttle * 0.7 + Math.abs(car.lateralVelocity) * 0.08,
    );

    if (isPaused) {
      this.silenceContinuous(now, profile, tierId, rpm, rpmNorm, gearIndex, engineLoad, roadWetness);
      return;
    }

    this.simTime += dt;

    // Detect vehicle enter ignition crank / fuel-or-HP stall gasp
    if (this.lastInCar !== null && car.inCar && !this.lastInCar && snapshot.carFuel > 0 && snapshot.carHealth > 0) {
      this.playStarterCrank(profile);
    }
    if (this.wasEngineRunning && car.inCar && (snapshot.carFuel <= 0 || snapshot.carHealth <= 0)) {
      this.playStallGasp(this.engineMetrics.fundamentalHz);
    }
    this.lastInCar = car.inCar;
    this.wasEngineRunning = engineRunning;

    // Gear shift throttle-cut blip (telemetry shiftingTimer or local edge detector)
    if (this.lastGearIndex !== null && gearIndex > this.lastGearIndex && car.speed > 0.4 && engineRunning) {
      this.localShiftTimer = 0.085;
      this.playShiftPuff();
    }
    this.lastGearIndex = car.inCar ? gearIndex : null;
    if (this.localShiftTimer > 0) {
      this.localShiftTimer = Math.max(0, this.localShiftTimer - dt);
    }
    const shiftingCutActive =
      engineRunning && ((car.shiftingTimer !== undefined && car.shiftingTimer > 0) || this.localShiftTimer > 0);

    // Engine struggle / misfire / rod-knock
    const engineHp = car.damageZones?.engine ?? snapshot.carHealth;
    const misfireActive = engineRunning && engineHp < 40;
    const coreSputter =
      engineRunning &&
      (isEngineSputtering(car.damageZones, this.simTime) ||
        (misfireActive && Math.sin(this.simTime * 23) * Math.sin(this.simTime * 7.3) > 0.42));

    if (engineRunning && engineHp < 35) {
      const knockPeriod = clampRange(120 / Math.max(400, rpm), 0.06, 0.35);
      this.rodKnockAccum += dt;
      if (this.rodKnockAccum >= knockPeriod) {
        this.rodKnockAccum = 0;
        this.playRodKnock();
      }
    } else {
      this.rodKnockAccum = 0;
    }

    // 4-oscillator engine synth parameters
    const idlePurr = rpmNorm < 0.12 ? 1 + 0.065 * Math.sin(this.simTime * 12 * Math.PI * 2) : 1;
    const shiftFreqMult = shiftingCutActive ? 0.88 : 1.0;
    const sputterFreqMult = coreSputter ? 0.78 : 1.0;
    const f0 =
      (profile.idleHz + (profile.redlineHz - profile.idleHz) * rpmNorm) *
      shiftFreqMult *
      sputterFreqMult;
    const exhaustCutoff =
      profile.exhaustBaseHz + profile.exhaustSpanHz * rpmNorm + 580 * engineLoad;
    const intakeCutoff = 380 + 760 * rpmNorm;

    const shiftGainMult = shiftingCutActive ? 0.42 : 1.0;
    const sputterGainMult = coreSputter ? 0.22 : 1.0;
    const baseGain = 0.085 + rpmNorm * 0.095 + engineLoad * 0.045;
    const targetEngineGain = engineRunning
      ? clampRange(baseGain * idlePurr * shiftGainMult * sputterGainMult, 0, 0.24)
      : 0;

    safeSetTarget(this.subOsc?.frequency, f0 * 0.5, now, 0.055);
    safeSetTarget(this.fundOsc?.frequency, f0, now, 0.055);
    safeSetTarget(this.harm2Osc?.frequency, f0 * 2.0, now, 0.055);
    safeSetTarget(this.harm3Osc?.frequency, f0 * profile.harm3Ratio, now, 0.055);
    safeSetTarget(this.harm2Gain?.gain, 0.22 + 0.14 * engineLoad, now, 0.06);
    safeSetTarget(this.harm3Gain?.gain, 0.1 + 0.16 * engineLoad, now, 0.06);
    safeSetTarget(this.intakeFilter?.frequency, intakeCutoff, now, 0.07);
    safeSetTarget(this.exhaustFilter?.frequency, exhaustCutoff, now, 0.08);
    safeSetTarget(this.engineGain?.gain, targetEngineGain, now, shiftingCutActive || coreSputter ? 0.025 : 0.07);

    // 3 continuous skid/road loops
    const wheelSkidMax = car.wheels
      ? Math.max(
          car.wheels[0].skidIntensity,
          car.wheels[1].skidIntensity,
          car.wheels[2].skidIntensity,
          car.wheels[3].skidIntensity,
        )
      : undefined;
    const fallbackSkid = Math.max(
      car.brakeLightsOn && absSpeed > 2.8 ? 0.55 : 0,
      clampUnit((Math.abs(car.lateralVelocity) - (isRaining ? 1.1 : 1.7)) / 2.2),
    );
    const isMovingForSkid = absSpeed > 0.25;
    const maxSkid =
      car.inCar && isMovingForSkid
        ? clampUnit(car.skidIntensity ?? wheelSkidMax ?? fallbackSkid)
        : 0;

    const onOffroad =
      car.surface === 'grass' || car.surface === 'park' || surfaceCtx.isHighwayShoulder;

    const dryGainTarget =
      car.inCar && isMovingForSkid && !onOffroad
        ? clampUnit((maxSkid - 0.14) / 0.86) * (1 - roadWetness * 0.72) * 0.22
        : 0;
    const wetGainTarget =
      car.inCar && !onOffroad
        ? roadWetness * clampUnit(absSpeed / 9.5 + maxSkid * 0.65) * 0.24
        : 0;
    const gravelGainTarget =
      car.inCar && onOffroad ? clampUnit(absSpeed / 8.0) * 0.18 : 0;

    safeSetTarget(this.drySkidGain?.gain, dryGainTarget, now, 0.045);
    safeSetTarget(this.wetSkidGain?.gain, wetGainTarget, now, 0.06);
    safeSetTarget(this.gravelSkidGain?.gain, gravelGainTarget, now, 0.055);

    // Dual-tone horn sustained across hornTimer
    const hornActive = car.inCar && car.hornTimer > 0;
    if (hornActive && !this.lastHornActive) {
      this.startHornVoice(profile);
      this.counters.horns += 1;
    } else if (!hornActive && this.lastHornActive) {
      this.stopHornVoice();
    }
    this.lastHornActive = hornActive;

    // 1.45 Hz turn-signal / hazard relay tick-tock
    const turnSignalActive = car.inCar && car.turnSignal !== undefined && car.turnSignal !== 'none';
    const hazardActive =
      car.inCar && (car.hazardLightsOn ?? (snapshot.carHealth > 0 && snapshot.carHealth < 25));
    if (turnSignalActive || hazardActive) {
      this.relayAccum += dt;
      if (this.relayAccum >= RELAY_HALF_PERIOD_SEC) {
        this.relayAccum -= RELAY_HALF_PERIOD_SEC;
        this.playRelayTick(this.relayTickHigh);
        this.relayTickHigh = !this.relayTickHigh;
        this.counters.turnTicks += 1;
      }
    } else {
      this.relayAccum = 0;
      this.relayTickHigh = true;
    }

    this.engineMetrics = {
      running: engineRunning,
      vehicleTierId: tierId,
      rpm,
      rpmNormalized: rpmNorm,
      gearIndex,
      engineLoad,
      fundamentalHz: f0,
      exhaustCutoffHz: exhaustCutoff,
      gainTarget: targetEngineGain,
      sputtering: coreSputter,
      misfireActive,
      shiftingCutActive,
      turnSignalActive,
      hazardActive,
    };

    this.skidMetrics = {
      dryGainTarget,
      wetGainTarget,
      gravelGainTarget,
      maxSkidIntensity: maxSkid,
      roadWetness,
    };
  }

  private silenceContinuous(
    now: number,
    profile: VehicleAudioProfile,
    tierId: VehicleTierId,
    rpm: number,
    rpmNorm: number,
    gearIndex: number,
    engineLoad: number,
    roadWetness: number,
  ): void {
    safeSetTarget(this.engineGain?.gain, 0, now, 0.03);
    safeSetTarget(this.drySkidGain?.gain, 0, now, 0.03);
    safeSetTarget(this.wetSkidGain?.gain, 0, now, 0.03);
    safeSetTarget(this.gravelSkidGain?.gain, 0, now, 0.03);
    this.stopHornVoice();
    this.lastHornActive = false;

    this.engineMetrics = {
      running: false,
      vehicleTierId: tierId,
      rpm,
      rpmNormalized: rpmNorm,
      gearIndex,
      engineLoad,
      fundamentalHz: profile.idleHz + (profile.redlineHz - profile.idleHz) * rpmNorm,
      exhaustCutoffHz: profile.exhaustBaseHz + profile.exhaustSpanHz * rpmNorm,
      gainTarget: 0,
      sputtering: false,
      misfireActive: false,
      shiftingCutActive: false,
      turnSignalActive: false,
      hazardActive: false,
    };

    this.skidMetrics = {
      dryGainTarget: 0,
      wetGainTarget: 0,
      gravelGainTarget: 0,
      maxSkidIntensity: 0,
      roadWetness,
    };
  }

  private startHornVoice(profile: VehicleAudioProfile): void {
    if (this.ctx.state !== 'running') return;
    this.stopHornVoice();
    const now = this.ctx.currentTime;
    const oscA = this.ctx.createOscillator();
    const oscB = this.ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscB.type = 'sawtooth';
    oscA.frequency.setValueAtTime(profile.hornLowHz, now);
    oscB.frequency.setValueAtTime(profile.hornHighHz, now);

    const clip = this.ctx.createWaveShaper();
    clip.curve = createSoftClipCurve(1.6, 128);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1050, now);
    bp.Q.setValueAtTime(0.9, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.02);

    oscA.connect(clip);
    oscB.connect(clip);
    clip.connect(bp);
    bp.connect(gain);
    gain.connect(this.vehicleBus);
    oscA.start(now);
    oscB.start(now);

    this.activeHorn = { oscA, oscB, gain };
  }

  private stopHornVoice(): void {
    if (!this.activeHorn) return;
    const voice = this.activeHorn;
    this.activeHorn = null;
    try {
      const now = this.ctx.currentTime;
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0.0001, now, 0.02);
      voice.oscA.stop(now + 0.08);
      voice.oscB.stop(now + 0.08);
    } catch {
      // Node may already be stopped in mock contexts
    }
  }

  private playStarterCrank(profile: VehicleAudioProfile): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i += 1) {
      const t = now + i * 0.12;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(85 + i * 8, t);
      osc.frequency.exponentialRampToValueAtTime(115 + i * 10, t + 0.085);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.065, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
      osc.connect(gain);
      gain.connect(this.vehicleBus);
      osc.start(t);
      osc.stop(t + 0.105);
    }
    // Ignition catch flare settling to idle
    const catchT = now + 0.36;
    const flare = this.ctx.createOscillator();
    const flareGain = this.ctx.createGain();
    flare.type = 'triangle';
    flare.frequency.setValueAtTime(profile.idleHz * 2.1, catchT);
    flare.frequency.exponentialRampToValueAtTime(profile.idleHz * 1.1, catchT + 0.2);
    flareGain.gain.setValueAtTime(0.09, catchT);
    flareGain.gain.exponentialRampToValueAtTime(0.001, catchT + 0.22);
    flare.connect(flareGain);
    flareGain.connect(this.vehicleBus);
    flare.start(catchT);
    flare.stop(catchT + 0.23);
  }

  private playStallGasp(currentHz: number): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const startHz = Math.max(24, currentHz);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(12, startHz * 0.35), now + 0.65);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.setValueAtTime(0.02, now + 0.18);
    gain.gain.setValueAtTime(0.065, now + 0.28);
    gain.gain.setValueAtTime(0.015, now + 0.44);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    osc.connect(gain);
    gain.connect(this.vehicleBus);
    osc.start(now);
    osc.stop(now + 0.67);

    // Metallic stall clunk
    const clunk = this.ctx.createOscillator();
    const clunkGain = this.ctx.createGain();
    clunk.type = 'triangle';
    clunk.frequency.setValueAtTime(160, now + 0.56);
    clunk.frequency.exponentialRampToValueAtTime(48, now + 0.68);
    clunkGain.gain.setValueAtTime(0.11, now + 0.56);
    clunkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.69);
    clunk.connect(clunkGain);
    clunkGain.connect(this.sfxBus);
    clunk.start(now + 0.56);
    clunk.stop(now + 0.7);
  }

  private playShiftPuff(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noises.pink;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, now);
    bp.Q.setValueAtTime(1.2, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.vehicleBus);
    src.start(now, this.rng.next() * 1.1);
    src.stop(now + 0.085);
  }

  private playRodKnock(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noises.white;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.Q.setValueAtTime(4.0, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.vehicleBus);
    src.start(now, this.rng.next() * 1.2);
    src.stop(now + 0.025);
  }

  private playRelayTick(high: boolean): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    const dur = high ? 0.014 : 0.012;
    osc.frequency.setValueAtTime(high ? 1250 : 920, now);
    osc.frequency.exponentialRampToValueAtTime(high ? 720 : 540, now + dur);
    gain.gain.setValueAtTime(0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + dur + 0.005);
  }

  public destroy(): void {
    this.stopHornVoice();
    for (const src of this.persistentSources) {
      try {
        src.stop();
      } catch {
        // Ignore already-stopped nodes
      }
      try {
        src.disconnect();
      } catch {
        // Ignore
      }
    }
    for (const node of this.persistentNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    this.persistentSources = [];
    this.persistentNodes = [];
    this.subOsc = null;
    this.fundOsc = null;
    this.harm2Osc = null;
    this.harm3Osc = null;
    this.drySkidSrc = null;
    this.wetSkidSrc = null;
    this.gravelSkidSrc = null;
  }
}
