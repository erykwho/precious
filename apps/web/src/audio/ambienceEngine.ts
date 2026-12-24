import type { GameSnapshot } from '@precious/core';
import {
  DeterministicAudioPrng,
  computeDistanceAttenuation,
  computeDopplerRatio,
  generateImpulseResponse,
  resolveOcclusionPreset,
  safeSetTarget,
} from './dspUtils';
import type {
  AcousticSpace,
  AmbienceMetrics,
  AudioDebugCounters,
  AudioSceneContext,
  NoiseBuffers,
  ResolvedSurfaceContext,
} from './types';

interface TrackedTrafficPoint {
  dist: number;
  lastWhooshAt: number;
}

const THUNDER_COOLDOWN_SEC = 3.5;
const TRAFFIC_WHOOSH_MAX_DIST = 6.5;
const TRAFFIC_WHOOSH_MIN_SPEED = 2.2;
const TRAFFIC_WHOOSH_PER_CAR_COOLDOWN = 0.45;
const TRAFFIC_WHOOSH_GLOBAL_COOLDOWN = 0.3;
const TRAFFIC_WHOOSH_MAX_VOICES = 2;

/**
 * Spatial ambience & acoustic occlusion engine:
 * - 3-bed rain crossfade (outdoor pink+white, car roof/windshield + cockpit wipers, indoor brown+window)
 * - Lightning-synced 3-stage thunder (crack + rolling boom + sub-rumble, 0.22-1.37s delay)
 * - City biome x time-of-day soundscapes (Vila Aurora, Porto Sol surf/gulls, Serra Verde pine wind/owl, rural)
 * - Spatial river/pond/fountain & broken fire-hydrant loops
 * - Passing traffic Doppler whoosh with StereoPannerNode (max 2 pooled voices)
 * - Smooth acoustic occlusion LP + 0.85s procedural ConvolverNode reverb send
 */
export class SpatialAmbienceEngine {
  private readonly ctx: AudioContext;
  private readonly noises: NoiseBuffers;
  private readonly ambienceBus: AudioNode;
  private readonly counters: AudioDebugCounters;
  private readonly rng = new DeterministicAudioPrng(2468);

  private occlusionLP: BiquadFilterNode;
  private vehicleOcclusionLP: BiquadFilterNode;
  private ambienceDryGain: GainNode;
  private reverbSendGain: GainNode;
  private convolver: ConvolverNode | null = null;

  private rainOutdoorPinkFilter: BiquadFilterNode;
  private rainOutdoorGain: GainNode;
  private rainCabinGain: GainNode;
  private rainIndoorWindowGain: GainNode;
  private rainIndoorGain: GainNode;
  private breezeFilter: BiquadFilterNode;
  private breezeGain: GainNode;
  private surfGain: GainNode;
  private harborGain: GainNode;
  private waterGain: GainNode;
  private hydrantGain: GainNode;

  private persistentSources: AudioBufferSourceNode[] = [];
  private persistentNodes: AudioNode[] = [];

  private simTime = 0;
  private lastLightningFlash = 0;
  private lastThunderTriggerTime = -10;
  private pendingThunderUntil = -1;
  private lastThunderDelaySec: number | null = null;
  private thunderFallbackAccum = 4.0;
  private wildlifeAccum = 1.6;
  private lastWiperHalfCycle = -1;
  private lastWiperDir = 0;

  private prevTraffic = new Map<string, TrackedTrafficPoint>();
  private activeWhooshEnds: number[] = [];
  private lastGlobalWhooshAt = -10;

  private currentOcclusionCutoffHz = 20000;
  private currentVehicleCutoffHz = 16000;
  private currentReverbWetTarget = 0.07;

  private metrics: AmbienceMetrics = {
    cityId: null,
    weatherKind: 'clear',
    rainOutdoorGain: 0,
    rainCabinGain: 0,
    rainIndoorGain: 0,
    rainCutoffHz: 1850,
    breezeGain: 0,
    surfGain: 0,
    waterGain: 0,
    hydrantGain: 0,
    thunderPending: false,
    lastThunderDelaySec: null,
  };

  constructor(
    ctx: AudioContext,
    noises: NoiseBuffers,
    ambienceBus: AudioNode,
    sfxBus: AudioNode,
    counters: AudioDebugCounters,
  ) {
    this.ctx = ctx;
    this.noises = noises;
    this.ambienceBus = ambienceBus;
    this.counters = counters;

    // Smooth acoustic occlusion buses
    const occLP = ctx.createBiquadFilter();
    occLP.type = 'lowpass';
    occLP.frequency.value = 20000;
    occLP.Q.value = 0.7;

    const vehOccLP = ctx.createBiquadFilter();
    vehOccLP.type = 'lowpass';
    vehOccLP.frequency.value = 16000;
    vehOccLP.Q.value = 0.7;
    vehOccLP.connect(sfxBus);

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.96;
    const revSend = ctx.createGain();
    revSend.gain.value = 0.07;

    occLP.connect(dryGain);
    dryGain.connect(this.ambienceBus);
    occLP.connect(revSend);

    if (typeof ctx.createConvolver === 'function') {
      const conv = ctx.createConvolver();
      conv.buffer = generateImpulseResponse(ctx, 0.85, 4242);
      revSend.connect(conv);
      conv.connect(this.ambienceBus);
      this.convolver = conv;
      this.persistentNodes.push(conv);
    } else {
      revSend.connect(this.ambienceBus);
    }

    this.occlusionLP = occLP;
    this.vehicleOcclusionLP = vehOccLP;
    this.ambienceDryGain = dryGain;
    this.reverbSendGain = revSend;
    this.persistentNodes.push(occLP, vehOccLP, dryGain, revSend);

    // 1. Outdoor rain bed (pink LP + white drizzle sheen HP)
    const roPink = this.createLoop(noises.pink);
    const roPinkLP = ctx.createBiquadFilter();
    roPinkLP.type = 'lowpass';
    roPinkLP.frequency.value = 1850;
    const roWhite = this.createLoop(noises.white);
    const roWhiteHP = ctx.createBiquadFilter();
    roWhiteHP.type = 'highpass';
    roWhiteHP.frequency.value = 4600;
    const roWhiteGain = ctx.createGain();
    roWhiteGain.gain.value = 0.24;
    const roGain = ctx.createGain();
    roGain.gain.value = 0;

    roPink.connect(roPinkLP);
    roPinkLP.connect(roGain);
    roWhite.connect(roWhiteHP);
    roWhiteHP.connect(roWhiteGain);
    roWhiteGain.connect(roGain);
    roGain.connect(occLP);

    this.rainOutdoorPinkFilter = roPinkLP;
    this.rainOutdoorGain = roGain;
    this.persistentNodes.push(roPinkLP, roWhiteHP, roWhiteGain, roGain);

    // 2. Car roof / windshield rain bed
    const rcPink = this.createLoop(noises.pink);
    const rcRoofBP = ctx.createBiquadFilter();
    rcRoofBP.type = 'bandpass';
    rcRoofBP.frequency.value = 680;
    rcRoofBP.Q.value = 0.85;
    const rcWhite = this.createLoop(noises.white);
    const rcGlassBP = ctx.createBiquadFilter();
    rcGlassBP.type = 'bandpass';
    rcGlassBP.frequency.value = 2350;
    rcGlassBP.Q.value = 1.1;
    const rcGlassGain = ctx.createGain();
    rcGlassGain.gain.value = 0.45;
    const rcGain = ctx.createGain();
    rcGain.gain.value = 0;

    rcPink.connect(rcRoofBP);
    rcRoofBP.connect(rcGain);
    rcWhite.connect(rcGlassBP);
    rcGlassBP.connect(rcGlassGain);
    rcGlassGain.connect(rcGain);
    rcGain.connect(occLP);

    this.rainCabinGain = rcGain;
    this.persistentNodes.push(rcRoofBP, rcGlassBP, rcGlassGain, rcGain);

    // 3. Indoor muffled rain + window patter
    const riBrown = this.createLoop(noises.brown);
    const riBrownLP = ctx.createBiquadFilter();
    riBrownLP.type = 'lowpass';
    riBrownLP.frequency.value = 390;
    const riPink = this.createLoop(noises.pink);
    const riWinBP = ctx.createBiquadFilter();
    riWinBP.type = 'bandpass';
    riWinBP.frequency.value = 1250;
    riWinBP.Q.value = 0.9;
    const riWinGain = ctx.createGain();
    riWinGain.gain.value = 0.28;
    const riGain = ctx.createGain();
    riGain.gain.value = 0;

    riBrown.connect(riBrownLP);
    riBrownLP.connect(riGain);
    riPink.connect(riWinBP);
    riWinBP.connect(riWinGain);
    riWinGain.connect(riGain);
    riGain.connect(occLP);

    this.rainIndoorWindowGain = riWinGain;
    this.rainIndoorGain = riGain;
    this.persistentNodes.push(riBrownLP, riWinBP, riWinGain, riGain);

    // 4. Biome / city breeze bed
    const breezeSrc = this.createLoop(noises.pink);
    const breezeBP = ctx.createBiquadFilter();
    breezeBP.type = 'bandpass';
    breezeBP.frequency.value = 340;
    breezeBP.Q.value = 0.65;
    const breezeGain = ctx.createGain();
    breezeGain.gain.value = 0;

    breezeSrc.connect(breezeBP);
    breezeBP.connect(breezeGain);
    breezeGain.connect(occLP);

    this.breezeFilter = breezeBP;
    this.breezeGain = breezeGain;
    this.persistentNodes.push(breezeBP, breezeGain);

    // 5. Porto Sol coastal surf + harbor drone
    const surfSrc = this.createLoop(noises.pink);
    const surfBP = ctx.createBiquadFilter();
    surfBP.type = 'bandpass';
    surfBP.frequency.value = 240;
    surfBP.Q.value = 0.55;
    const surfGain = ctx.createGain();
    surfGain.gain.value = 0;

    const harborSrc = this.createLoop(noises.brown);
    const harborLP = ctx.createBiquadFilter();
    harborLP.type = 'lowpass';
    harborLP.frequency.value = 125;
    const harborGain = ctx.createGain();
    harborGain.gain.value = 0;

    surfSrc.connect(surfBP);
    surfBP.connect(surfGain);
    surfGain.connect(occLP);
    harborSrc.connect(harborLP);
    harborLP.connect(harborGain);
    harborGain.connect(occLP);

    this.surfGain = surfGain;
    this.harborGain = harborGain;
    this.persistentNodes.push(surfBP, surfGain, harborLP, harborGain);

    // 6. Spatial river / pond / fountain bed
    const waterSrc = this.createLoop(noises.pink);
    const waterBP = ctx.createBiquadFilter();
    waterBP.type = 'bandpass';
    waterBP.frequency.value = 720;
    waterBP.Q.value = 0.8;
    const waterGain = ctx.createGain();
    waterGain.gain.value = 0;

    waterSrc.connect(waterBP);
    waterBP.connect(waterGain);
    waterGain.connect(occLP);

    this.waterGain = waterGain;
    this.persistentNodes.push(waterBP, waterGain);

    // 7. Spatial broken fire hydrant spray bed
    const hydrantSrc = this.createLoop(noises.white);
    const hydrantBP = ctx.createBiquadFilter();
    hydrantBP.type = 'bandpass';
    hydrantBP.frequency.value = 1800;
    hydrantBP.Q.value = 0.6;
    const hydrantGain = ctx.createGain();
    hydrantGain.gain.value = 0;

    hydrantSrc.connect(hydrantBP);
    hydrantBP.connect(hydrantGain);
    hydrantGain.connect(occLP);

    this.hydrantGain = hydrantGain;
    this.persistentNodes.push(hydrantBP, hydrantGain);
  }

  private createLoop(buffer: AudioBuffer): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.start();
    this.persistentSources.push(src);
    return src;
  }

  public getVehicleOcclusionBus(): AudioNode {
    return this.vehicleOcclusionLP;
  }

  public getPersistentNodeCount(): number {
    return this.persistentSources.length;
  }

  public getOcclusionState(): {
    occlusionCutoffHz: number;
    vehicleOcclusionCutoffHz: number;
    reverbWetTarget: number;
  } {
    return {
      occlusionCutoffHz: this.currentOcclusionCutoffHz,
      vehicleOcclusionCutoffHz: this.currentVehicleCutoffHz,
      reverbWetTarget: this.currentReverbWetTarget,
    };
  }

  public getMetrics(): AmbienceMetrics {
    return {
      ...this.metrics,
      thunderPending: this.simTime < this.pendingThunderUntil,
    };
  }

  public reset(): void {
    this.lastLightningFlash = 0;
    this.lastThunderTriggerTime = -10;
    this.pendingThunderUntil = -1;
    this.lastThunderDelaySec = null;
    this.thunderFallbackAccum = 4.0;
    this.lastWiperHalfCycle = -1;
    this.lastWiperDir = 0;
    this.wildlifeAccum = 1.6;
    this.lastWiperHalfCycle = -1;
    this.prevTraffic.clear();
    this.activeWhooshEnds = [];
    this.lastGlobalWhooshAt = -10;
    this.rng.reset(2468);
  }

  public sync(
    snapshot: GameSnapshot,
    dt: number,
    isPaused: boolean,
    space: AcousticSpace,
    surfaceCtx: ResolvedSurfaceContext,
    sceneContext?: AudioSceneContext,
  ): void {
    const now = this.ctx.currentTime;
    const preset = resolveOcclusionPreset(
      space,
      snapshot.openWindows.length,
      snapshot.closedCurtains.length,
    );

    this.currentOcclusionCutoffHz = preset.ambienceCutoffHz;
    this.currentVehicleCutoffHz = preset.vehicleCutoffHz;
    this.currentReverbWetTarget = preset.reverbWet;

    safeSetTarget(this.occlusionLP.frequency, preset.ambienceCutoffHz, now, 0.14);
    safeSetTarget(this.vehicleOcclusionLP.frequency, preset.vehicleCutoffHz, now, 0.14);
    safeSetTarget(this.reverbSendGain.gain, preset.reverbWet, now, 0.14);
    safeSetTarget(this.ambienceDryGain.gain, 1 - preset.reverbWet * 0.35, now, 0.14);

    const weatherKind = snapshot.weather.kind;
    const isRaining = weatherKind === 'rain' || weatherKind === 'storm';
    const isStorm = weatherKind === 'storm';
    const cityId = snapshot.currentContainingCityId;

    if (isPaused) {
      safeSetTarget(this.rainOutdoorGain.gain, 0, now, 0.04);
      safeSetTarget(this.rainCabinGain.gain, 0, now, 0.04);
      safeSetTarget(this.rainIndoorGain.gain, 0, now, 0.04);
      safeSetTarget(this.breezeGain.gain, 0, now, 0.04);
      safeSetTarget(this.surfGain.gain, 0, now, 0.04);
      safeSetTarget(this.harborGain.gain, 0, now, 0.04);
      safeSetTarget(this.waterGain.gain, 0, now, 0.04);
      safeSetTarget(this.hydrantGain.gain, 0, now, 0.04);

      this.metrics = {
        cityId,
        weatherKind,
        rainOutdoorGain: 0,
        rainCabinGain: 0,
        rainIndoorGain: 0,
        rainCutoffHz: isStorm ? 2350 : 1850,
        breezeGain: 0,
        surfGain: 0,
        waterGain: 0,
        hydrantGain: 0,
        thunderPending: false,
        lastThunderDelaySec: this.lastThunderDelaySec,
      };
      return;
    }

    this.simTime += dt;
    const intensity = Math.max(0.35, snapshot.weather.intensity);
    const rainCutoffHz = isStorm ? 2350 : 1850;

    // 1. 3-bed rain crossfade
    const rainOutdoorTarget =
      isRaining && space === 'outdoor' ? (isStorm ? 0.28 : 0.18) * intensity : 0;
    const rainCabinTarget =
      isRaining && (space === 'cabin_1p' || space === 'cabin_3p')
        ? (isStorm ? 0.26 : 0.17) * intensity * (space === 'cabin_1p' ? 1.35 : 0.72)
        : 0;
    const rainIndoorTarget =
      isRaining && space === 'indoor' ? (isStorm ? 0.24 : 0.15) * intensity : 0;

    safeSetTarget(this.rainOutdoorPinkFilter.frequency, rainCutoffHz, now, 0.2);
    safeSetTarget(this.rainOutdoorGain.gain, rainOutdoorTarget, now, 0.18);
    safeSetTarget(this.rainCabinGain.gain, rainCabinTarget, now, 0.16);
    safeSetTarget(
      this.rainIndoorWindowGain.gain,
      snapshot.openWindows.length > 0 ? 0.65 : 0.24,
      now,
      0.16,
    );
    safeSetTarget(this.rainIndoorGain.gain, rainIndoorTarget, now, 0.18);

    // Cockpit wiper rubber swish synced to exact computeWiperSweepState flips (fallback simTime)
    if (space === 'cabin_1p' && isRaining) {
      const extDir = sceneContext?.wiperDirection;
      if (extDir === -1 || extDir === 1) {
        if (this.lastWiperDir !== 0 && extDir !== this.lastWiperDir) {
          this.playWiperSwish();
          this.counters.wiperSwishes += 1;
        }
        this.lastWiperDir = extDir;
      } else {
        const wiperPhase = this.simTime * (isStorm ? 4.4 : 2.6);
        const halfCycle = Math.floor(wiperPhase / Math.PI);
        if (this.lastWiperHalfCycle !== -1 && halfCycle !== this.lastWiperHalfCycle) {
          this.playWiperSwish();
          this.counters.wiperSwishes += 1;
        }
        this.lastWiperHalfCycle = halfCycle;
      }
    } else {
      this.lastWiperHalfCycle = -1;
      this.lastWiperDir = 0;
    }

    // 2. Biome / city breeze + gust LFO modulation
    const gustMod = 0.78 + 0.22 * Math.sin(this.simTime * 0.11 * Math.PI * 2);
    const baseBreeze =
      weatherKind === 'storm'
        ? 0.16
        : weatherKind === 'overcast'
          ? 0.085
          : cityId === 'serra_verde'
            ? 0.095
            : cityId === 'porto_sol'
              ? 0.065
              : cityId === null
                ? 0.08
                : 0.05;
    const breezeFreq =
      cityId === 'serra_verde' ? 540 : cityId === 'porto_sol' ? 280 : cityId === null ? 410 : 340;
    const breezeQ = cityId === 'serra_verde' ? 1.15 : 0.65;
    const breezeGainTarget = baseBreeze * gustMod * preset.exteriorGain;

    safeSetTarget(this.breezeFilter.frequency, breezeFreq, now, 0.3);
    safeSetTarget(this.breezeFilter.Q, breezeQ, now, 0.3);
    safeSetTarget(this.breezeGain.gain, breezeGainTarget, now, 0.25);

    // 3. Porto Sol coastal surf (0.13 Hz swell ~ 7.7s wave period) & harbor hum
    const swell = 0.55 + 0.45 * Math.sin(this.simTime * 0.13 * Math.PI * 2);
    const surfGainTarget =
      cityId === 'porto_sol' ? 0.14 * swell * preset.exteriorGain : 0;
    const harborGainTarget =
      cityId === 'porto_sol' ? 0.045 * preset.exteriorGain : 0;
    safeSetTarget(this.surfGain.gain, surfGainTarget, now, 0.25);
    safeSetTarget(this.harborGain.gain, harborGainTarget, now, 0.3);

    // 4. Spatial water & broken fire hydrant loops
    const waterAtten = computeDistanceAttenuation(surfaceCtx.nearestWaterDistTiles, 3, 18);
    const waterGainTarget = waterAtten * 0.12;
    const hydrantAtten = computeDistanceAttenuation(surfaceCtx.nearestHydrantDistTiles, 1.5, 14);
    const hydrantGainTarget = hydrantAtten * 0.22;
    safeSetTarget(this.waterGain.gain, waterGainTarget, now, 0.12);
    safeSetTarget(this.hydrantGain.gain, hydrantGainTarget, now, 0.08);

    // 5. Lightning-synced rolling thunder (fallback accumulator only when lightningFlash is undefined)
    const flash = sceneContext?.lightningFlash;
    if (flash !== undefined) {
      if (
        flash > 0.25 &&
        this.lastLightningFlash <= 0.25 &&
        this.simTime - this.lastThunderTriggerTime >= THUNDER_COOLDOWN_SEC
      ) {
        this.scheduleThunderStrike(space);
      }
      this.lastLightningFlash = flash;
    } else if (isStorm) {
      this.thunderFallbackAccum += dt;
      if (this.thunderFallbackAccum >= 9.5 + this.rng.next() * 4.0) {
        this.thunderFallbackAccum = 0;
        this.scheduleThunderStrike(space);
      }
      this.lastLightningFlash = 0;
    } else {
      this.thunderFallbackAccum = 4.0;
      this.lastLightningFlash = 0;
    }

    // 6. Biome x time-of-day wildlife (outdoors or lightly audible indoors when dry)
    const hour = snapshot.clock.hour + snapshot.clock.minute / 60;
    const isDay = hour >= 6 && hour < 17.5;
    const isNight = hour >= 20 || hour < 4.5;
    if (!isRaining && space !== 'cabin_1p') {
      this.wildlifeAccum += dt;
      if (cityId === 'porto_sol' && isDay && this.wildlifeAccum >= 7.5 + this.rng.next() * 5.0) {
        this.wildlifeAccum = 0;
        this.playGullCry(preset.exteriorGain);
      } else if (
        cityId === 'serra_verde' &&
        isNight &&
        this.wildlifeAccum >= 8.5 + this.rng.next() * 6.0
      ) {
        this.wildlifeAccum = 0;
        this.playOwlHoot(preset.exteriorGain);
      } else if (isDay && this.wildlifeAccum >= 6.2 + this.rng.next() * 4.5) {
        this.wildlifeAccum = 0;
        this.playBirdChirp(
          cityId === 'serra_verde' || surfaceCtx.isForest,
          preset.exteriorGain,
        );
      } else if (isNight && this.wildlifeAccum >= 3.4 + this.rng.next() * 2.4) {
        this.wildlifeAccum = 0;
        this.playCricketChirp(cityId === null ? 0.65 : 1.0, preset.exteriorGain);
      }
    }

    // 7. Passing traffic Doppler whoosh
    this.syncPassingTraffic(snapshot, sceneContext, preset.exteriorGain);

    this.metrics = {
      cityId,
      weatherKind,
      rainOutdoorGain: rainOutdoorTarget,
      rainCabinGain: rainCabinTarget,
      rainIndoorGain: rainIndoorTarget,
      rainCutoffHz,
      breezeGain: breezeGainTarget,
      surfGain: surfGainTarget,
      waterGain: waterGainTarget,
      hydrantGain: hydrantGainTarget,
      thunderPending: this.simTime < this.pendingThunderUntil,
      lastThunderDelaySec: this.lastThunderDelaySec,
    };
  }

  public playThunder(intensity = 1.0, space: AcousticSpace = 'outdoor'): void {
    const clamped = Math.max(0.25, Math.min(1.5, Number.isFinite(intensity) ? intensity : 1.0));
    this.scheduleThunderStrike(space, clamped);
  }

  private scheduleThunderStrike(space: AcousticSpace, intensity = 1.0): void {
    if (this.ctx.state !== 'running') return;
    const delaySec = 0.22 + this.rng.next() * 1.15;
    this.lastThunderDelaySec = delaySec;
    this.lastThunderTriggerTime = this.simTime;
    this.pendingThunderUntil = this.simTime + delaySec + 0.6;
    this.counters.thunderStrikes += 1;

    const now = this.ctx.currentTime;
    const t0 = now + delaySec;
    const atten =
      (space === 'indoor' ? 0.58 : space === 'cabin_1p' ? 0.7 : space === 'cabin_3p' ? 0.85 : 1.0) *
      intensity;

    // Stage 1: sharp close crack for nearby strikes (< 0.5s)
    if (delaySec < 0.5) {
      const crack = this.ctx.createBufferSource();
      crack.buffer = this.noises.white;
      const crackBP = this.ctx.createBiquadFilter();
      crackBP.type = 'bandpass';
      crackBP.frequency.setValueAtTime(1850, t0);
      crackBP.Q.setValueAtTime(0.7, t0);
      const crackGain = this.ctx.createGain();
      crackGain.gain.setValueAtTime(0.28 * atten, t0);
      crackGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
      crack.connect(crackBP);
      crackBP.connect(crackGain);
      crackGain.connect(this.occlusionLP);
      crack.start(t0, this.rng.next() * 0.9);
      crack.stop(t0 + 0.18);
    }

    // Stage 2: mid rolling boom (swept LP pinkNoise)
    const boom = this.ctx.createBufferSource();
    boom.buffer = this.noises.pink;
    const boomLP = this.ctx.createBiquadFilter();
    boomLP.type = 'lowpass';
    boomLP.frequency.setValueAtTime(520, t0 + 0.04);
    boomLP.frequency.exponentialRampToValueAtTime(120, t0 + 2.1);
    const boomGain = this.ctx.createGain();
    boomGain.gain.setValueAtTime(0.001, t0);
    boomGain.gain.linearRampToValueAtTime(0.32 * atten, t0 + 0.09);
    boomGain.gain.exponentialRampToValueAtTime(0.001, t0 + 2.15);
    boom.connect(boomLP);
    boomLP.connect(boomGain);
    boomGain.connect(this.occlusionLP);
    boom.start(t0, this.rng.next() * 0.7);
    boom.stop(t0 + 2.2);

    // Stage 3: deep sub-bass rumble (brownNoise undulating 3.2-4.8s)
    const rumbleDur = 3.2 + this.rng.next() * 1.6;
    const rumble = this.ctx.createBufferSource();
    rumble.buffer = this.noises.brown;
    const rumbleLP = this.ctx.createBiquadFilter();
    rumbleLP.type = 'lowpass';
    rumbleLP.frequency.setValueAtTime(115, t0 + 0.08);
    const rumbleGain = this.ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.001, t0 + 0.05);
    rumbleGain.gain.linearRampToValueAtTime(0.38 * atten, t0 + 0.35);
    rumbleGain.gain.linearRampToValueAtTime(0.18 * atten, t0 + rumbleDur * 0.55);
    rumbleGain.gain.exponentialRampToValueAtTime(0.001, t0 + rumbleDur);
    rumble.connect(rumbleLP);
    rumbleLP.connect(rumbleGain);
    rumbleGain.connect(this.occlusionLP);
    rumble.start(t0 + 0.05, this.rng.next() * 0.5);
    rumble.stop(t0 + rumbleDur + 0.05);
  }

  private playWiperSwish(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noises.pink;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(950, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.22);
    bp.Q.setValueAtTime(1.4, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.ambienceBus);
    src.start(now, this.rng.next() * 1.1);
    src.stop(now + 0.24);
  }

  private playBirdChirp(woodland: boolean, extGain: number): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const base = woodland ? 1450 + this.rng.next() * 430 : 2200 + this.rng.next() * 1200;
    const vol = (woodland ? 0.032 : 0.022) * extGain;
    const count = woodland ? 3 : 2;
    for (let i = 0; i < count; i += 1) {
      const t = now + i * 0.13;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * (woodland ? 1.16 : 1.28), t + 0.065);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(vol, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
      osc.connect(gain);
      gain.connect(this.occlusionLP);
      osc.start(t);
      osc.stop(t + 0.105);
    }
  }

  private playCricketChirp(scale: number, extGain: number): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i += 1) {
      const t = now + i * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(4150, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.015 * scale * extGain, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      osc.connect(gain);
      gain.connect(this.occlusionLP);
      osc.start(t);
      osc.stop(t + 0.05);
    }
  }

  private playGullCry(extGain: number): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1950, now);
    osc.frequency.exponentialRampToValueAtTime(1320, now + 0.34);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.022 * extGain, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(gain);
    gain.connect(this.occlusionLP);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  private playOwlHoot(extGain: number): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    for (const [idx, freq] of [390, 335].entries()) {
      const t = now + idx * 0.36;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.026 * extGain, t + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(this.occlusionLP);
      osc.start(t);
      osc.stop(t + 0.3);
    }
  }

  private syncPassingTraffic(
    snapshot: GameSnapshot,
    sceneContext: AudioSceneContext | undefined,
    extGain: number,
  ): void {
    this.activeWhooshEnds = this.activeWhooshEnds.filter((endAt) => endAt > this.simTime);
    const seenIds = new Set<string>();
    const refX = snapshot.car.inCar ? snapshot.car.x : snapshot.player.x;
    const refY = snapshot.car.inCar ? snapshot.car.y : snapshot.player.y;

    for (let i = 0; i < snapshot.trafficVehicles.length; i += 1) {
      const tv = snapshot.trafficVehicles[i]!;
      seenIds.add(tv.id);
      const dx = tv.x - refX;
      const dy = tv.y - refY;
      const dist = Math.hypot(dx, dy);
      const prev = this.prevTraffic.get(tv.id);

      if (
        prev &&
        dist < TRAFFIC_WHOOSH_MAX_DIST &&
        Math.abs(tv.speed) > TRAFFIC_WHOOSH_MIN_SPEED &&
        dist > prev.dist && // just passed closest point -> receding
        prev.dist <= TRAFFIC_WHOOSH_MAX_DIST &&
        this.simTime - prev.lastWhooshAt >= TRAFFIC_WHOOSH_PER_CAR_COOLDOWN &&
        this.simTime - this.lastGlobalWhooshAt >= TRAFFIC_WHOOSH_GLOBAL_COOLDOWN &&
        this.activeWhooshEnds.length < TRAFFIC_WHOOSH_MAX_VOICES
      ) {
        const approachMps = Math.abs(tv.speed) * 2.0; // 1 tile = 2.0m
        const dopplerIn = computeDopplerRatio(approachMps, 343);
        const dopplerOut = computeDopplerRatio(-approachMps, 343);

        // Compute stereo pan from camera forward vector when available
        let pan = 0;
        const fwd = sceneContext?.cameraForward;
        if (fwd && dist > 0.05) {
          const rightX = -fwd.y;
          const rightY = fwd.x;
          pan = Math.max(-0.9, Math.min(0.9, (dx * rightX + dy * rightY) / dist));
        }

        this.playTrafficDopplerWhoosh(dopplerIn, dopplerOut, pan, dist, extGain);
        this.prevTraffic.set(tv.id, { dist, lastWhooshAt: this.simTime });
        this.lastGlobalWhooshAt = this.simTime;
        this.activeWhooshEnds.push(this.simTime + 0.52);
        this.counters.passingTraffic += 1;
      } else {
        this.prevTraffic.set(tv.id, {
          dist,
          lastWhooshAt: prev ? prev.lastWhooshAt : -10,
        });
      }
    }

    for (const id of this.prevTraffic.keys()) {
      if (!seenIds.has(id)) {
        this.prevTraffic.delete(id);
      }
    }
  }

  private playTrafficDopplerWhoosh(
    dopplerIn: number,
    dopplerOut: number,
    pan: number,
    dist: number,
    extGain: number,
  ): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const atten = computeDistanceAttenuation(dist, 1.5, TRAFFIC_WHOOSH_MAX_DIST);
    const vol = 0.14 * atten * extGain;
    if (vol <= 0.002) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noises.pink;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(620 * dopplerIn, now);
    bp.frequency.exponentialRampToValueAtTime(260 * dopplerOut, now + 0.48);
    bp.Q.setValueAtTime(1.0, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    src.connect(bp);
    bp.connect(gain);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(pan, now);
      gain.connect(panner);
      panner.connect(this.occlusionLP);
    } else {
      gain.connect(this.occlusionLP);
    }

    src.start(now, this.rng.next() * 0.9);
    src.stop(now + 0.52);
  }

  public destroy(): void {
    for (const src of this.persistentSources) {
      try {
        src.stop();
      } catch {
        // Ignore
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
    this.convolver = null;
    this.prevTraffic.clear();
    this.activeWhooshEnds = [];
  }
}
