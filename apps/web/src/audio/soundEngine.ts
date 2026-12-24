import type {
  CollisionFeedbackEvent,
  FoodItemId,
  GameSnapshot,
  TileKind,
  VehicleSurface,
} from '@precious/core';
import { type AudioVolumes, DEFAULT_AUDIO_VOLUMES } from '../storage/uiPrefsStorage';
import { SpatialAmbienceEngine } from './ambienceEngine';
import { clampUnit, generateNoiseBuffers, resolveAcousticSpace, safeSetTarget } from './dspUtils';
import { ImpactAndFoleySynth } from './impactAndFoley';
import { resolveAcousticSurfaceContext, resolveFootstepSurface } from './surfaceResolver';
import {
  type AcousticSpace,
  type AudioEngineMetrics,
  type AudioSyncContext,
  type CarActionSoundKind,
  type FootstepSurface,
  createEmptyAudioCounters,
} from './types';
import { VehicleAudioSynth } from './vehicleSynth';

export { resolveFootstepSurface };
export type {
  AcousticSpace,
  AudioEngineMetrics,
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
  private masterCompressor: DynamicsCompressorNode | null = null;
  private worldPauseGateGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private uiGain: GainNode | null = null;

  private ambienceEngine: SpatialAmbienceEngine | null = null;
  private vehicleSynth: VehicleAudioSynth | null = null;
  private impactAndFoley: ImpactAndFoleySynth | null = null;

  private enabled = true;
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
  private lastSeatbeltState: boolean | null = null;
  private lastCarSurface: VehicleSurface | null = null;
  private lastCrashDazeTimer = 0;
  private heartbeatAccum = 0;

  private highestSeenCollisionId = -1;
  private activeCollisionIds = new Set<number>();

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
    this.lastSeatbeltState = null;
    this.lastCarSurface = null;
    this.lastCrashDazeTimer = 0;
    this.heartbeatAccum = 0;
    this.highestSeenCollisionId = -1;
    this.activeCollisionIds.clear();
    Object.assign(this.counters, createEmptyAudioCounters());
    this.vehicleSynth?.reset();
    this.ambienceEngine?.reset();
    this.impactAndFoley?.reset();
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
        const masterGain = ctx.createGain();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 12;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.004;
        compressor.release.value = 0.16;

        const worldPauseGateGain = ctx.createGain();
        const ambienceGain = ctx.createGain();
        const sfxGain = ctx.createGain();
        const uiGain = ctx.createGain();

        masterGain.gain.value = this.enabled ? this.volumes.master * 0.55 : 0;
        worldPauseGateGain.gain.value = 0;
        ambienceGain.gain.value = this.volumes.ambience;
        sfxGain.gain.value = this.volumes.sfx;
        uiGain.gain.value = this.volumes.ui;

        ambienceGain.connect(worldPauseGateGain);
        sfxGain.connect(worldPauseGateGain);
        worldPauseGateGain.connect(masterGain);
        uiGain.connect(masterGain);
        masterGain.connect(compressor);
        compressor.connect(ctx.destination);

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

        this.ctx = ctx;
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
    if (this.ctx && this.ctx.state === 'suspended') {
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
    const effectiveSurfaceTile = syncCtx?.surfaceTile ?? surfaceTile ?? null;
    const surfaceCtx = resolveAcousticSurfaceContext(
      snapshot,
      syncCtx?.visibleChunks,
      effectiveSurfaceTile,
      syncCtx?.sceneContext?.wetness ?? 0,
    );

    // Instant crisp pause gating (tau = 0.03s -> -40 dB in ~0.14s) while uiGain bypasses gate
    safeSetTarget(this.worldPauseGateGain?.gain, this.lastPauseGateTarget, now, 0.03);

    this.ambienceEngine?.sync(snapshot, dt, isPaused, space, surfaceCtx, syncCtx?.sceneContext);
    this.vehicleSynth?.sync(snapshot, dt, isPaused, surfaceCtx, syncCtx?.sceneContext?.wetness);

    if (isPaused) {
      return;
    }

    // Car enter/exit door thud
    if (this.lastInCar !== null && snapshot.car.inCar !== this.lastInCar) {
      this.impactAndFoley?.playCarDoor(snapshot.car.inCar);
    }
    this.lastInCar = snapshot.car.inCar;

    // Curb bump transition thud
    if (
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

    // Monotonic FIFO collision deduplication (>128 safe, never clears active TTL events)
    const currentIds = new Set<number>();
    for (let i = 0; i < snapshot.collisionEvents.length; i += 1) {
      const ev = snapshot.collisionEvents[i]!;
      currentIds.add(ev.id);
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
    if (this.activeCollisionIds.size > 128) {
      for (const id of this.activeCollisionIds) {
        if (!currentIds.has(id)) this.activeCollisionIds.delete(id);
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
      if (halfCycle !== this.lastStepHalfCycle) {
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

    // Money gain chime (work shift pay / ATM bonus — seed-reset prevents frame-1 bogus fire)
    if (this.lastMoney !== null && snapshot.player.needs.money - this.lastMoney >= 1) {
      this.impactAndFoley?.playPurchase();
    }
    this.lastMoney = snapshot.player.needs.money;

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
    this.impactAndFoley?.playPurchase();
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
    this.vehicleSynth?.destroy();
    this.ambienceEngine?.destroy();
    this.vehicleSynth = null;
    this.ambienceEngine = null;
    this.impactAndFoley = null;

    for (const node of [
      this.ambienceGain,
      this.sfxGain,
      this.uiGain,
      this.worldPauseGateGain,
      this.masterGain,
      this.masterCompressor,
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
    this.masterGain = null;
    this.masterCompressor = null;
    this.worldPauseGateGain = null;
    this.ambienceGain = null;
    this.sfxGain = null;
    this.uiGain = null;
  }
}
