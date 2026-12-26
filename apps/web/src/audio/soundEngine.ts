import type {
  CollisionFeedbackEvent,
  FoodItemId,
  GameSnapshot,
  TileKind,
  VehicleSurface,
  VehicleTierId,
  WeatherKind,
} from '@precious/core';
import { type AudioVolumes, DEFAULT_AUDIO_VOLUMES } from '../storage/uiPrefsStorage';
import { SpatialAmbienceEngine } from './ambienceEngine';
import { clampUnit, generateNoiseBuffers, resolveAcousticSpace, safeSetTarget } from './dspUtils';
import { ImpactAndFoleySynth } from './impactAndFoley';
import { resolveAcousticSurfaceContext, resolveFootstepSurface } from './surfaceResolver';
import {
  type AcousticSpace,
  type AudioEngineMetrics,
  type AudioSignalMetrics,
  type AudioSyncContext,
  type CarActionSoundKind,
  type FootstepSurface,
  type ResolvedSurfaceContext,
  createEmptyAudioCounters,
} from './types';
import { VehicleAudioSynth } from './vehicleSynth';
import { RadioAuroraSynth } from './radioSynth';

/** Throttle continuous ambient/engine AudioParam updates to 25 Hz (>= 40ms). */
export const CONTINUOUS_AUDIO_SYNC_INTERVAL_SEC = 0.04;

const PAUSED_SURFACE_CONTEXT: ResolvedSurfaceContext = {
  surface: 'concrete',
  isForest: false,
  isHighwayShoulder: false,
  isNearPuddle: false,
  nearestWaterDistTiles: Number.POSITIVE_INFINITY,
  nearestHydrantDistTiles: Number.POSITIVE_INFINITY,
};

export { resolveFootstepSurface };
export type {
  AcousticSpace,
  AudioEngineMetrics,
  AudioSignalMetrics,
  AudioSyncContext,
  CarActionSoundKind,
  FootstepSurface,
};

/**
 * Modular commercial procedural Web Audio facade for Precious.
 * - Master DynamicsCompressorNode (-14 dB, 4:1) prevents clipping on stacked transients
 * - worldPauseGateGain (tau=0.03s) instantly mutes all world/vehicle/ambience buses on pause,
 *   menu, dialogue, event, or transition while uiGain remains responsive
 * - Monotonic FIFO collision deduplication (>128 safe) + clean snapshot.seed reset
 * - Zero external audio assets (offline-first PWA) and safe headless no-op
 */
export class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private analyserTimeData: Float32Array<ArrayBuffer> | null = null;
  private preCompBus: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private worldPauseGateGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private uiGain: GainNode | null = null;

  private ambienceEngine: SpatialAmbienceEngine | null = null;
  private vehicleSynth: VehicleAudioSynth | null = null;
  private impactAndFoley: ImpactAndFoleySynth | null = null;
  private radioSynth: RadioAuroraSynth | null = null;

  private enabled = true;
  private radioEnabled = false;
  private volumes: AudioVolumes = { ...DEFAULT_AUDIO_VOLUMES };
  private counters = createEmptyAudioCounters();

  private lifeSeed: string | null = null;
  private lastIsPaused = true;
  private lastAcousticSpace: AcousticSpace = 'outdoor';
  private lastPauseGateTarget = 0;

  private lastStepHalfCycle = -1;
  private lastHornActive = false;
  private lastSwingActive = false;
  private lastOpenDoorsCount = -1;
  private lastInCar: boolean | null = null;
  private lastMoney: number | null = null;
  private lastSkillLevelSum: number | null = null;
  private lastMoneyChimeAtMs = -1000;
  private lastSeatbeltState: boolean | null = null;
  private lastCarSurface: VehicleSurface | null = null;
  private lastConsciousness: string | null = null;
  private lastCurbBumpSeq = 0;
  private lastCargoJoltSeq = 0;
  private lastCrashDazeTimer = 0;
  private heartbeatAccum = 0;

  private highestSeenCollisionId = -1;
  private activeCollisionIds = new Set<number>();
  private scratchCollisionIds = new Set<number>();

  // Continuous 25 Hz AudioParam throttle & discrete-change bypass state
  private continuousSyncAccum = 0;
  private prevAppliedPaused: boolean | null = null;
  private prevAppliedSpace: AcousticSpace | null = null;
  private prevAppliedWeather: WeatherKind | null = null;
  private prevAppliedInCar: boolean | null = null;
  private prevAppliedCarSurface: VehicleSurface | null = null;
  private prevAppliedTierId: VehicleTierId | null = null;
  private prevOpenWindowsCount = -1;
  private prevClosedCurtainsCount = -1;
  private prevCarStalled: boolean | null = null;
  private prevShiftingActive: boolean | null = null;
  private prevCarWetnessBucket = -1;
  private prevLightningActive = false;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.applyMixerGains();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setRadioEnabled(enabled: boolean): void {
    this.radioEnabled = Boolean(enabled);
    if (!this.radioEnabled) {
      this.radioSynth?.sync(0, false, false, true);
    }
  }

  public isRadioEnabled(): boolean {
    return this.radioEnabled;
  }

  public setVolumes(partial: Partial<AudioVolumes>): void {
    this.volumes = {
      master: partial.master !== undefined ? clampUnit(partial.master) : this.volumes.master,
      ambience: partial.ambience !== undefined ? clampUnit(partial.ambience) : this.volumes.ambience,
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
    const masterTarget = this.enabled ? this.volumes.master * 0.55 : 0;
    safeSetTarget(this.masterGain?.gain, masterTarget, now, 0.08);
    safeSetTarget(this.ambienceGain?.gain, this.volumes.ambience, now, 0.08);
    safeSetTarget(this.sfxGain?.gain, this.volumes.sfx, now, 0.06);
    safeSetTarget(this.uiGain?.gain, this.volumes.ui, now, 0.05);
  }

  private resetLifeState(seed: string): void {
    this.lifeSeed = seed;
    this.lastStepHalfCycle = -1;
    this.lastHornActive = false;
    this.lastSwingActive = false;
    this.lastOpenDoorsCount = -1;
    this.lastInCar = null;
    this.lastMoney = null;
    this.lastSkillLevelSum = null;
    this.lastMoneyChimeAtMs = -1000;
    this.lastSeatbeltState = null;
    this.lastCarSurface = null;
    this.lastConsciousness = null;
    this.lastCurbBumpSeq = 0;
    this.lastCargoJoltSeq = 0;
    this.lastCrashDazeTimer = 0;
    this.heartbeatAccum = 0;
    this.highestSeenCollisionId = -1;
    this.activeCollisionIds.clear();
    this.scratchCollisionIds.clear();
    this.continuousSyncAccum = 0;
    this.prevAppliedPaused = null;
    this.prevAppliedSpace = null;
    this.prevAppliedWeather = null;
    this.prevAppliedInCar = null;
    this.prevAppliedCarSurface = null;
    this.prevAppliedTierId = null;
    this.prevOpenWindowsCount = -1;
    this.prevClosedCurtainsCount = -1;
    this.prevCarStalled = null;
    this.prevShiftingActive = null;
    this.prevCarWetnessBucket = -1;
    this.prevLightningActive = false;
    Object.assign(this.counters, createEmptyAudioCounters());
    this.vehicleSynth?.reset();
    this.ambienceEngine?.reset();
    this.impactAndFoley?.reset();
    this.radioSynth?.reset();
  }

  public unlock(): void {
    if (!this.enabled || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      try {
        const ctx = new AudioCtx();
        const preCompBus = ctx.createGain();
        const masterGain = ctx.createGain();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -8;
        compressor.knee.value = 10;
        compressor.ratio.value = 3;
        compressor.attack.value = 0.006;
        compressor.release.value = 0.14;

        const worldPauseGateGain = ctx.createGain();
        const ambienceGain = ctx.createGain();
        const sfxGain = ctx.createGain();
        const uiGain = ctx.createGain();

        preCompBus.gain.value = 0.85;
        masterGain.gain.value = this.enabled ? this.volumes.master * 0.55 : 0;
        worldPauseGateGain.gain.value = 0;
        ambienceGain.gain.value = this.volumes.ambience;
        sfxGain.gain.value = this.volumes.sfx;
        uiGain.gain.value = this.volumes.ui;

        // Route BEFORE masterGain so user volume never alters compression pumping:
        // worldPauseGateGain + uiGain -> preCompBus (0.85) -> masterCompressor -> masterGain -> [masterAnalyser] -> destination
        ambienceGain.connect(worldPauseGateGain);
        sfxGain.connect(worldPauseGateGain);
        worldPauseGateGain.connect(preCompBus);
        uiGain.connect(preCompBus);
        preCompBus.connect(compressor);
        compressor.connect(masterGain);
        if (typeof ctx.createAnalyser === 'function') {
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          analyser.smoothingTimeConstant = 0.25;
          masterGain.connect(analyser);
          analyser.connect(ctx.destination);
          this.masterAnalyser = analyser;
          this.analyserTimeData = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
        } else {
          masterGain.connect(ctx.destination);
          this.masterAnalyser = null;
          this.analyserTimeData = null;
        }

        const noises = generateNoiseBuffers(ctx, 1337, 2);
        this.ambienceEngine = new SpatialAmbienceEngine(
          ctx,
          noises,
          ambienceGain,
          sfxGain,
          this.counters,
        );
        this.vehicleSynth = new VehicleAudioSynth(
          ctx,
          noises,
          this.ambienceEngine.getVehicleOcclusionBus(),
          sfxGain,
          this.counters,
        );
        this.impactAndFoley = new ImpactAndFoleySynth(
          ctx,
          noises,
          sfxGain,
          uiGain,
          this.counters,
        );
        this.radioSynth = new RadioAuroraSynth(
          ctx,
          noises,
          this.ambienceEngine.getVehicleOcclusionBus(),
        );

        this.ctx = ctx;
        this.preCompBus = preCompBus;
        this.masterGain = masterGain;
        this.masterCompressor = compressor;
        this.worldPauseGateGain = worldPauseGateGain;
        this.ambienceGain = ambienceGain;
        this.sfxGain = sfxGain;
        this.uiGain = uiGain;
      } catch {
        this.ctx = null;
      }
    }
    const isDocHidden =
      typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (this.ctx && this.ctx.state === 'suspended' && !isDocHidden) {
      void this.ctx.resume().catch(() => {});
    }
  }

  /**
   * Suspends the underlying AudioContext cleanly (safe no-op when uninitialized or closed)
   * to eliminate DSP CPU/thermal drain on MainMenu or hidden tabs.
   */
  public suspend(): void {
    this.continuousSyncAccum = 0;
    if (!this.ctx) {
      return;
    }
    this.lastPauseGateTarget = 0;
    safeSetTarget(this.worldPauseGateGain?.gain, 0, this.ctx.currentTime, 0.02);
    if (this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  /**
   * Resumes a suspended AudioContext when audio is enabled and the tab is visible
   * (safe no-op when uninitialized or disabled).
   */
  public resume(): void {
    if (!this.enabled || !this.ctx) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public sync(
    snapshot: GameSnapshot,
    dtSeconds: number,
    surfaceTile?: TileKind | null,
    syncCtx?: AudioSyncContext,
  ): void {
    const isPaused = Boolean(
      syncCtx?.isPaused ||
        syncCtx?.menuOpen ||
        syncCtx?.transitionActive ||
        snapshot.speed === 0 ||
        snapshot.status === 'dead' ||
        snapshot.activeDialogue !== null ||
        snapshot.activeEvent !== null,
    );
    const isIndoors = snapshot.player.currentBuildingId !== null;
    const space = resolveAcousticSpace(
      snapshot.car.inCar,
      syncCtx?.sceneContext?.cameraMode,
      isIndoors,
    );

    if (this.lifeSeed !== snapshot.seed) {
      this.resetLifeState(snapshot.seed);
    }

    this.lastIsPaused = isPaused;
    this.lastAcousticSpace = space;
    this.lastPauseGateTarget = isPaused ? 0 : 1;

    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') {
      return;
    }

    const now = this.ctx.currentTime;
    const dt = Math.max(0, Math.min(0.25, Number.isFinite(dtSeconds) ? dtSeconds : 0));
    const pauseChanged = this.prevAppliedPaused !== isPaused;

    if (syncCtx?.radioEnabled !== undefined) {
      this.radioEnabled = syncCtx.radioEnabled;
    }

    // Detect hospital rescue transition BEFORE pausing early-return (activeDialogue pauses immediately!)
    const curConsciousness = snapshot.player.consciousness ?? 'awake';
    if (
      this.lastConsciousness !== null &&
      this.lastConsciousness !== 'hospital_recovery' &&
      curConsciousness === 'hospital_recovery'
    ) {
      this.playHospitalWakeUp();
    }
    this.lastConsciousness = curConsciousness;

    // Instant crisp pause gating (tau = 0.03s -> -40 dB in ~0.14s) while uiGain bypasses gate.
    // On paused frames we NEVER run resolveAcousticSurfaceContext() (zero tile/decal/prop scans).
    if (isPaused) {
      this.radioSynth?.sync(dt, this.radioEnabled, snapshot.car.inCar, true);
      if (pauseChanged) {
        safeSetTarget(this.worldPauseGateGain?.gain, 0, now, 0.03);
        this.ambienceEngine?.sync(
          snapshot,
          dt,
          true,
          space,
          PAUSED_SURFACE_CONTEXT,
          syncCtx?.sceneContext,
        );
        this.vehicleSynth?.sync(
          snapshot,
          dt,
          true,
          PAUSED_SURFACE_CONTEXT,
          syncCtx?.sceneContext?.wetness,
        );
        this.prevAppliedPaused = true;
        this.prevAppliedSpace = space;
        this.continuousSyncAccum = 0;
      }
      return;
    }

    if (pauseChanged) {
      safeSetTarget(this.worldPauseGateGain?.gain, 1, now, 0.03);
    }
    this.radioSynth?.sync(dt, this.radioEnabled, snapshot.car.inCar, false);

    const lightningActive = (syncCtx?.sceneContext?.lightningFlash ?? 0) > 0.25;
    const lightningRising = lightningActive && !this.prevLightningActive;
    const carSurfaceNow = snapshot.car.inCar ? snapshot.car.surface : null;
    const carStalledNow = snapshot.carFuel <= 0 || snapshot.carHealth <= 0;
    const shiftingActiveNow = (snapshot.car.shiftingTimer ?? 0) > 0;
    const carWetnessBucketNow = Math.round((snapshot.car.roadWetness ?? 0) * 4);
    const openWindowsCount = snapshot.openWindows.length;
    const closedCurtainsCount = snapshot.closedCurtains.length;

    const hasDiscreteChange =
      pauseChanged ||
      this.prevAppliedSpace !== space ||
      this.prevAppliedWeather !== snapshot.weather.kind ||
      this.prevAppliedInCar !== snapshot.car.inCar ||
      this.prevAppliedCarSurface !== carSurfaceNow ||
      this.prevAppliedTierId !== snapshot.vehicleTierId ||
      this.prevOpenWindowsCount !== openWindowsCount ||
      this.prevClosedCurtainsCount !== closedCurtainsCount ||
      this.prevCarStalled !== carStalledNow ||
      this.prevShiftingActive !== shiftingActiveNow ||
      this.prevCarWetnessBucket !== carWetnessBucketNow ||
      lightningRising;

    this.continuousSyncAccum += dt;
    const shouldSyncContinuous =
      hasDiscreteChange || this.continuousSyncAccum >= CONTINUOUS_AUDIO_SYNC_INTERVAL_SEC;

    const willStep =
      !snapshot.car.inCar &&
      snapshot.player.speed > 0.35 &&
      snapshot.player.posture === 'standing' &&
      Math.floor(snapshot.player.stridePhase / Math.PI) !== this.lastStepHalfCycle;

    let surfaceCtx: ResolvedSurfaceContext | null = null;
    if (shouldSyncContinuous || willStep) {
      const effectiveSurfaceTile = syncCtx?.surfaceTile ?? surfaceTile ?? null;
      surfaceCtx = resolveAcousticSurfaceContext(
        snapshot,
        syncCtx?.visibleChunks,
        effectiveSurfaceTile,
        syncCtx?.sceneContext?.wetness ?? 0,
      );
    }

    if (shouldSyncContinuous && surfaceCtx) {
      const batchDt = Math.min(0.25, Math.max(dt, this.continuousSyncAccum));
      this.continuousSyncAccum = 0;
      safeSetTarget(this.worldPauseGateGain?.gain, 1, now, 0.03);
      this.ambienceEngine?.sync(snapshot, batchDt, false, space, surfaceCtx, syncCtx?.sceneContext);
      this.vehicleSynth?.sync(snapshot, batchDt, false, surfaceCtx, syncCtx?.sceneContext?.wetness);

      this.prevAppliedPaused = false;
      this.prevAppliedSpace = space;
      this.prevAppliedWeather = snapshot.weather.kind;
      this.prevAppliedInCar = snapshot.car.inCar;
      this.prevAppliedCarSurface = carSurfaceNow;
      this.prevAppliedTierId = snapshot.vehicleTierId;
      this.prevOpenWindowsCount = openWindowsCount;
      this.prevClosedCurtainsCount = closedCurtainsCount;
      this.prevCarStalled = carStalledNow;
      this.prevShiftingActive = shiftingActiveNow;
      this.prevCarWetnessBucket = carWetnessBucketNow;
    }
    this.prevLightningActive = lightningActive;

    // Car enter/exit door thud
    if (this.lastInCar !== null && snapshot.car.inCar !== this.lastInCar) {
      this.impactAndFoley?.playCarDoor(snapshot.car.inCar);
    }
    this.lastInCar = snapshot.car.inCar;

    // Curb bump transition thud (prefers monotonic core curbBumpSeq; falls back cleanly without double-firing)
    let curbBumpedThisTick = false;
    const curbSeq = snapshot.car.curbBumpSeq ?? 0;
    if (curbSeq > this.lastCurbBumpSeq) {
      this.lastCurbBumpSeq = curbSeq;
      if (snapshot.car.inCar) {
        curbBumpedThisTick = true;
        this.impactAndFoley?.playCurbBump(snapshot.car.curbBumpSpeed ?? Math.abs(snapshot.car.speed));
      }
    }
    if (
      !curbBumpedThisTick &&
      snapshot.car.inCar &&
      this.lastCarSurface !== null &&
      this.lastCarSurface !== snapshot.car.surface &&
      Math.abs(snapshot.car.speed) > 2.2
    ) {
      const wasRoad = this.lastCarSurface === 'road';
      const nowRoad = snapshot.car.surface === 'road';
      if (wasRoad !== nowRoad) {
        this.impactAndFoley?.playCurbBump(Math.abs(snapshot.car.speed));
      }
    }
    this.lastCarSurface = snapshot.car.inCar ? snapshot.car.surface : null;

    // Cargo-jolt crate rattle foley
    const joltSeq = snapshot.lastCargoJolt?.seq ?? 0;
    if (joltSeq > this.lastCargoJoltSeq) {
      this.lastCargoJoltSeq = joltSeq;
      this.impactAndFoley?.playCargoRattle(snapshot.lastCargoJolt?.loss ?? 0.5);
    }

    // Monotonic FIFO collision deduplication (>128 safe, never clears active TTL events)
    const needPrune = this.activeCollisionIds.size > 128;
    if (needPrune) {
      this.scratchCollisionIds.clear();
    }
    for (let i = 0; i < snapshot.collisionEvents.length; i += 1) {
      const ev = snapshot.collisionEvents[i]!;
      if (needPrune) {
        this.scratchCollisionIds.add(ev.id);
      }
      if (ev.id > this.highestSeenCollisionId && !this.activeCollisionIds.has(ev.id)) {
        this.highestSeenCollisionId = ev.id;
        this.activeCollisionIds.add(ev.id);
        this.impactAndFoley?.playCrashImpact(ev.magnitude, ev.material, ev.brokenPropKind, {
          impulseMagnitude: ev.impulseMagnitude,
          glassBroken: ev.glassBroken,
          isParkedVehicle: ev.isParkedVehicle,
          inCar: snapshot.car.inCar,
          seatbeltFastened: snapshot.car.seatbeltFastened,
        });
      }
    }
    if (needPrune) {
      for (const id of this.activeCollisionIds) {
        if (!this.scratchCollisionIds.has(id)) this.activeCollisionIds.delete(id);
      }
    }

    // Concussion tinnitus rising edge on severe crash
    if (snapshot.crashDazeTimer > 0.5 && this.lastCrashDazeTimer <= 0.5) {
      this.impactAndFoley?.playCrashTinnitus();
    }
    this.lastCrashDazeTimer = snapshot.crashDazeTimer;

    // Seatbelt latch click
    if (
      snapshot.car.inCar &&
      this.lastSeatbeltState !== null &&
      this.lastSeatbeltState !== snapshot.car.seatbeltFastened
    ) {
      this.impactAndFoley?.playSeatbeltClick(snapshot.car.seatbeltFastened);
    }
    this.lastSeatbeltState = snapshot.car.inCar ? snapshot.car.seatbeltFastened : null;

    // Surface-differentiated footsteps synced to stridePhase zero-crossings
    if (!snapshot.car.inCar && snapshot.player.speed > 0.35 && snapshot.player.posture === 'standing') {
      const halfCycle = Math.floor(snapshot.player.stridePhase / Math.PI);
      if (halfCycle !== this.lastStepHalfCycle && surfaceCtx) {
        this.lastStepHalfCycle = halfCycle;
        const isWet =
          !isIndoors &&
          (snapshot.weather.kind === 'rain' ||
            snapshot.weather.kind === 'storm' ||
            surfaceCtx.isNearPuddle);
        this.impactAndFoley?.playFootstep(surfaceCtx.surface, isWet, {
          gait: snapshot.player.gait,
          limpFactor: snapshot.player.limpFactor,
          isLeftStep: Math.abs(halfCycle) % 2 === 0,
          isForest: surfaceCtx.isForest,
        });
      }
    } else {
      this.lastStepHalfCycle = -1;
    }

    // Income / payout warm chime (distinct from playPurchase() with >= 80ms dedup)
    if (this.lastMoney !== null && snapshot.player.needs.money - this.lastMoney >= 1) {
      this.playIncome();
    }
    this.lastMoney = snapshot.player.needs.money;

    // Skill level-up ascending arpeggio
    const skillSum =
      snapshot.skills.driving.level +
      snapshot.skills.work.level +
      snapshot.skills.social.level +
      snapshot.skills.fitness.level +
      snapshot.skills.survival.level;
    if (this.lastSkillLevelSum !== null && skillSum > this.lastSkillLevelSum) {
      this.playLevelUp();
    }
    this.lastSkillLevelSum = skillSum;

    // Melee swing rising edge
    const swingActive = snapshot.player.attackSwingTimer > 0;
    if (swingActive && !this.lastSwingActive) {
      this.impactAndFoley?.playMeleeSwing(snapshot.player.equippedWeaponId);
    }
    this.lastSwingActive = swingActive;

    // Door latch click
    const openDoorsCount = snapshot.openDoors.length;
    if (this.lastOpenDoorsCount >= 0 && openDoorsCount !== this.lastOpenDoorsCount) {
      this.impactAndFoley?.playDoorLatch();
    }
    this.lastOpenDoorsCount = openDoorsCount;

    // Horn edge mirror for diagnostics
    this.lastHornActive = snapshot.car.hornTimer > 0;

    // Dynamic critical heartbeat (0.95s @ 25% HP -> 0.55s @ 5% HP)
    if (snapshot.player.needs.health <= 25) {
      const healthRatio = clampUnit((snapshot.player.needs.health - 5) / 20);
      const interval = 0.55 + healthRatio * 0.4;
      this.heartbeatAccum += dt;
      if (this.heartbeatAccum >= interval) {
        this.heartbeatAccum = 0;
        this.impactAndFoley?.playHeartbeat();
      }
    } else {
      this.heartbeatAccum = 0;
    }
  }

  // --- Public UI & Gameplay Foley API (100% guarded on enabled + ctx running) ---

  public playUiClick(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playUiClick();
  }

  public playUiHover(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playUiHover();
  }

  public playUiConfirm(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playUiConfirm();
  }

  public playUiOpen(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playUiOpen();
  }

  public playUiClose(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playUiClose();
  }

  public playPageTurn(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playPageTurn();
  }

  public playPurchase(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.lastMoneyChimeAtMs = this.ctx.currentTime * 1000;
    this.impactAndFoley?.playPurchase();
  }

  public playIncome(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const nowMs = this.ctx.currentTime * 1000;
    if (nowMs - this.lastMoneyChimeAtMs < 80) return;
    this.lastMoneyChimeAtMs = nowMs;
    this.impactAndFoley?.playIncome();
  }

  public playLevelUp(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playLevelUp();
  }

  public playHospitalWakeUp(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playHospitalWakeUp();
  }

  public playCargoRattle(loss = 0.5): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playCargoRattle(loss);
  }

  public playThunder(intensity = 1.0): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.ambienceEngine?.playThunder(intensity, this.lastAcousticSpace);
  }

  public playConsumeItem(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playConsumeItem();
  }

  public playMilestone(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playMilestone();
  }

  public playCarDoor(entering: boolean): void {
    this.lastInCar = entering;
    if (this.ctx === null || !this.enabled || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playCarDoor(entering);
  }

  public playDoorLatch(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playDoorLatch();
  }

  public playDoorLock(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playDoorLock();
  }

  public playDoorKnock(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playDoorKnock();
  }

  public playSwitchClick(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playSwitchClick();
  }

  public playCarAction(kind: CarActionSoundKind): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playCarAction(kind);
  }

  public playWaterSip(): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playWaterSip();
  }

  public playMeleeSwing(weaponId?: FoodItemId | null): void {
    this.lastSwingActive = true;
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playMeleeSwing(weaponId);
  }

  public playCrashImpact(
    magnitude: number,
    material: CollisionFeedbackEvent['material'],
    brokenPropKind?: string,
  ): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playCrashImpact(magnitude, material, brokenPropKind);
  }

  public playSeatbeltClick(fastened: boolean): void {
    this.lastSeatbeltState = fastened;
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.impactAndFoley?.playSeatbeltClick(fastened);
  }

  /**
   * Reads real-time master RMS and peak amplitude from the live Web Audio AnalyserNode tap.
   * Safe in headless Node/Vitest where AudioContext is unavailable.
   */
  public getSignalMetrics(): AudioSignalMetrics {
    const contextState: AudioContextState | 'uninitialized' = this.ctx
      ? this.ctx.state
      : 'uninitialized';
    let masterRms = 0;
    let masterPeak = 0;

    if (
      this.ctx &&
      this.ctx.state === 'running' &&
      this.masterAnalyser &&
      this.analyserTimeData &&
      typeof this.masterAnalyser.getFloatTimeDomainData === 'function'
    ) {
      this.masterAnalyser.getFloatTimeDomainData(this.analyserTimeData);
      let sumSq = 0;
      let peak = 0;
      const buf = this.analyserTimeData;
      for (let i = 0; i < buf.length; i += 1) {
        const sample = buf[i]!;
        if (!Number.isFinite(sample)) continue;
        const abs = Math.abs(sample);
        if (abs > peak) peak = abs;
        sumSq += sample * sample;
      }
      masterRms = Number(Math.sqrt(sumSq / Math.max(1, buf.length)).toFixed(6));
      masterPeak = Number(peak.toFixed(6));
    }

    const activeLoops: string[] = [];
    if (this.ctx && this.ctx.state === 'running' && this.enabled && !this.lastIsPaused) {
      const amb = this.ambienceEngine?.getMetrics();
      if (amb) {
        if (amb.rainOutdoorGain > 0.005) activeLoops.push('rain_outdoor');
        if (amb.rainCabinGain > 0.005) activeLoops.push('rain_cabin');
        if (amb.rainIndoorGain > 0.005) activeLoops.push('rain_indoor');
        if (amb.breezeGain > 0.005) activeLoops.push('breeze');
        if (amb.surfGain > 0.005) activeLoops.push('surf');
        if (amb.waterGain > 0.005) activeLoops.push('water');
        if (amb.hydrantGain > 0.005) activeLoops.push('hydrant');
      }
      const eng = this.vehicleSynth?.getEngineMetrics();
      if (eng && eng.running && eng.gainTarget > 0.005) {
        activeLoops.push('vehicle_engine');
      }
      const skids = this.vehicleSynth?.getSkidMetrics();
      if (skids) {
        if (skids.dryGainTarget > 0.005) activeLoops.push('skid_dry');
        if (skids.wetGainTarget > 0.005) activeLoops.push('skid_wet');
        if (skids.gravelGainTarget > 0.005) activeLoops.push('skid_gravel');
      }
      const radio = this.radioSynth?.getMetrics();
      if (radio && radio.active && radio.gainTarget > 0.005) {
        activeLoops.push('radio_aurora');
      }
    }

    return {
      contextState,
      masterRms,
      masterPeak,
      activeLoops,
    };
  }

  /**
   * Read-only diagnostic snapshot enabling deterministic unit tests and headless Chromium QA.
   */
  public getAudioDebugMetrics(): AudioEngineMetrics {
    const occ = this.ambienceEngine?.getOcclusionState() ?? {
      occlusionCutoffHz: 20000,
      vehicleOcclusionCutoffHz: 16000,
      reverbWetTarget: 0.07,
    };
    const defaultEngine = {
      running: false,
      vehicleTierId: 'compact_sedan' as const,
      rpm: 800,
      rpmNormalized: 0,
      gearIndex: 0,
      engineLoad: 0,
      fundamentalHz: 30,
      exhaustCutoffHz: 180,
      gainTarget: 0,
      sputtering: false,
      misfireActive: false,
      shiftingCutActive: false,
      turnSignalActive: false,
      hazardActive: false,
    };
    const defaultSkids = {
      dryGainTarget: 0,
      wetGainTarget: 0,
      gravelGainTarget: 0,
      maxSkidIntensity: 0,
      roadWetness: 0,
    };
    const defaultAmbience = {
      cityId: null,
      weatherKind: 'clear' as const,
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

    return {
      initialized: this.ctx !== null,
      contextState: this.ctx ? this.ctx.state : 'uninitialized',
      enabled: this.enabled,
      isPaused: this.lastIsPaused,
      acousticSpace: this.lastAcousticSpace,
      lifeSeed: this.lifeSeed,
      volumes: { ...this.volumes },
      masterGainTarget: this.enabled ? this.volumes.master * 0.55 : 0,
      pauseGateGainTarget: this.lastPauseGateTarget,
      occlusionCutoffHz: occ.occlusionCutoffHz,
      vehicleOcclusionCutoffHz: occ.vehicleOcclusionCutoffHz,
      reverbWetTarget: occ.reverbWetTarget,
      activeOneShotCount: this.impactAndFoley?.getActiveOneShotCount() ?? 0,
      totalPersistentNodes:
        (this.ambienceEngine?.getPersistentNodeCount() ?? 0) +
        (this.vehicleSynth?.getPersistentNodeCount() ?? 0),
      engine: this.vehicleSynth?.getEngineMetrics() ?? defaultEngine,
      skids: this.vehicleSynth?.getSkidMetrics() ?? defaultSkids,
      ambience: this.ambienceEngine?.getMetrics() ?? defaultAmbience,
      radio: this.radioSynth?.getMetrics() ?? {
        enabled: this.radioEnabled,
        active: false,
        gainTarget: 0,
        chordIndex: 0,
        chordsPlayed: 0,
      },
      signal: this.getSignalMetrics(),
      events: { ...this.counters },
      cooldowns: {
        crashCooldownRemaining: this.impactAndFoley?.getCrashCooldownRemaining() ?? 0,
        hornActive: this.lastHornActive || (this.vehicleSynth?.isHornActive() ?? false),
        highestSeenCollisionId: this.highestSeenCollisionId,
        activeCollisionIdCount: this.activeCollisionIds.size,
      },
    };
  }

  public destroy(): void {
    this.radioSynth?.destroy();
    this.vehicleSynth?.destroy();
    this.ambienceEngine?.destroy();
    this.radioSynth = null;
    this.vehicleSynth = null;
    this.ambienceEngine = null;
    this.impactAndFoley = null;

    for (const node of [
      this.ambienceGain,
      this.sfxGain,
      this.uiGain,
      this.worldPauseGateGain,
      this.preCompBus,
      this.masterCompressor,
      this.masterGain,
      this.masterAnalyser,
    ]) {
      try {
        node?.disconnect();
      } catch {
        // Ignore
      }
    }

    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.preCompBus = null;
    this.masterGain = null;
    this.masterAnalyser = null;
    this.analyserTimeData = null;
    this.masterCompressor = null;
    this.worldPauseGateGain = null;
    this.ambienceGain = null;
    this.sfxGain = null;
    this.uiGain = null;
  }
}
