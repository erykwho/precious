import { useEffect } from 'react';
import type { MutableRefObject } from 'react';
import {
  CHUNK_SIZE,
  type Chunk,
  GameEngine,
  type GameSnapshot,
  type GameSpeed,
  type LifeSummary,
  type TileKind,
  type TrafficSliceObserver,
  deriveCarGearLabel,
} from '@precious/core';
import { playWorldInteractionSound } from '../audio/interactionAudio';
import type { ProceduralSoundEngine } from '../audio/soundEngine';
import { ThreeWorldRenderer } from '../engine3d/ThreeWorldRenderer';
import {
  computeChunkStreamKey,
  getFrameIntervalMs,
  resolveTargetFps,
  shouldSkipHiddenFrame,
} from '../engine3d/perfScheduler';
import type { CameraMode, CameraPreferences } from '../engine3d/types';
import type { LocalStorageAdapter } from '../storage/localStorageAdapter';
import {
  AUTOSAVE_INTERVAL_SEC,
  type MonotonicSaveQueue,
  scheduleIdleTask,
  shouldApplyInitResult,
} from '../storage/saveGuard';
import {
  type GraphicsQuality,
  loadCameraModePrefs,
  saveCameraModePrefs,
} from '../storage/uiPrefsStorage';

export function generateRandomSeed(): string {
  return `vida-${Math.random().toString(36).slice(2, 8)}`;
}

export interface UseGameLoopParams {
  canvasHostRef: MutableRefObject<HTMLDivElement | null>;
  engineRef: MutableRefObject<GameEngine | null>;
  rendererRef: MutableRefObject<ThreeWorldRenderer | null>;
  soundEngineRef: MutableRefObject<ProceduralSoundEngine | null>;
  soundEnabledRef: MutableRefObject<boolean>;
  radioEnabledRef: MutableRefObject<boolean>;
  storage: LocalStorageAdapter;
  initialCamPrefs: CameraPreferences;
  graphicsQualityRef: MutableRefObject<GraphicsQuality>;
  lifeGenRef: MutableRefObject<number>;
  rendererMountedRef: MutableRefObject<boolean>;
  pendingEnterGameplayRef: MutableRefObject<'none' | 'new_life' | 'continue'>;
  kickLoopRef: MutableRefObject<(() => void) | null>;
  cancelIdleAutosaveRef: MutableRefObject<(() => void) | null>;
  saveQueueRef: MutableRefObject<MonotonicSaveQueue>;
  saveAccumulatorRef: MutableRefObject<number>;
  hasPersistedSaveRef: MutableRefObject<boolean>;
  recordedDeathSeedRef: MutableRefObject<string | null>;
  pressedKeysRef: MutableRefObject<Set<string>>;
  anyModalOpenRef: MutableRefObject<boolean>;
  anyGameplayModalOpenRef: MutableRefObject<boolean>;
  menuOpenRef: MutableRefObject<boolean>;
  isTouchLayoutRef: MutableRefObject<boolean>;
  transitionInProgressRef: MutableRefObject<boolean>;
  activeEventRef: MutableRefObject<boolean>;
  uiDirtyRef: MutableRefObject<boolean>;
  lastPublishedSpeedRef: MutableRefObject<GameSpeed | null>;
  lastPublishedCarKmhRef: MutableRefObject<number | null>;
  lastPublishedCarGearRef: MutableRefObject<string | null>;
  lastPublishedCargoJoltSeqRef: MutableRefObject<number>;
  cachedSnapshotRef: MutableRefObject<GameSnapshot | null>;
  cachedSnapEngineRef: MutableRefObject<GameEngine | null>;
  cachedVisibleChunksRef: MutableRefObject<Chunk[] | null>;
  cachedChunksKeyRef: MutableRefObject<string>;
  snapshotCacheDirtyRef: MutableRefObject<boolean>;
  lastInteractionAtRef: MutableRefObject<number>;
  targetFpsRef: MutableRefObject<number>;
  setMemorial: (list: LifeSummary[]) => void;
  setHasPersistedSave: (hasSave: boolean) => void;
  setMenuOpen: (open: boolean) => void;
  setCameraMode: (mode: CameraMode) => void;
  setCameraAngles: (angles: { yaw: number; pitch: number }) => void;
  publishSnapshot: (next: GameSnapshot) => void;
  cancelPendingIdleAutosave: () => void;
  enqueueSave: (engine: GameEngine, generation?: number) => void;
  enqueueClear: () => void;
  persistEngine: () => void;
}

export function useGameLoop(params: UseGameLoopParams): void {
  const {
    canvasHostRef,
    engineRef,
    rendererRef,
    soundEngineRef,
    soundEnabledRef,
    radioEnabledRef,
    storage,
    initialCamPrefs,
    graphicsQualityRef,
    lifeGenRef,
    rendererMountedRef,
    pendingEnterGameplayRef,
    kickLoopRef,
    cancelIdleAutosaveRef,
    saveQueueRef,
    saveAccumulatorRef,
    hasPersistedSaveRef,
    recordedDeathSeedRef,
    pressedKeysRef,
    anyModalOpenRef,
    anyGameplayModalOpenRef,
    menuOpenRef,
    isTouchLayoutRef,
    transitionInProgressRef,
    activeEventRef,
    uiDirtyRef,
    lastPublishedSpeedRef,
    lastPublishedCarKmhRef,
    lastPublishedCarGearRef,
    lastPublishedCargoJoltSeqRef,
    cachedSnapshotRef,
    cachedSnapEngineRef,
    cachedVisibleChunksRef,
    cachedChunksKeyRef,
    snapshotCacheDirtyRef,
    lastInteractionAtRef,
    targetFpsRef,
    setMemorial,
    setHasPersistedSave,
    setMenuOpen,
    setCameraMode,
    setCameraAngles,
    publishSnapshot,
    cancelPendingIdleAutosave,
    enqueueSave,
    enqueueClear,
    persistEngine,
  } = params;

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) {
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let loopStarted = false;
    let loopFn: ((now: number) => void) | null = null;
    let lastRenderAt = 0;

    const CAMERA_UI_THROTTLE_MS = 40;
    let lastCameraUiEmit = 0;
    let pendingCameraAngles: { yaw: number; pitch: number } | null = null;
    let cameraUiTimerId: number | null = null;

    const flushCameraAngles = () => {
      cameraUiTimerId = null;
      if (cancelled || !pendingCameraAngles) {
        return;
      }
      const next = pendingCameraAngles;
      pendingCameraAngles = null;
      lastCameraUiEmit = performance.now();
      setCameraAngles(next);
    };

    const renderer = new ThreeWorldRenderer(
      {
        onTapTile: (tx, ty) => {
          const engine = engineRef.current;
          if (!engine) return;
          engine.setTargetTile(tx, ty);
          publishSnapshot(engine.getSnapshot());
        },
        onSteerToTile: (tx, ty) => {
          const engine = engineRef.current;
          if (!engine) return;
          if (engine.steerTowardTile(tx, ty)) {
            publishSnapshot(engine.getSnapshot());
          }
        },
        onTapNpc: (npcId) => {
          const engine = engineRef.current;
          if (!engine) return;
          if (engine.interactWithNpc(npcId)) {
            publishSnapshot(engine.getSnapshot());
          }
        },
        onTapCar: () => {
          const engine = engineRef.current;
          if (!engine) return;
          if (engine.enterCar()) {
            soundEngineRef.current?.playCarDoor(true);
            publishSnapshot(engine.getSnapshot());
          }
        },
        onInteractTarget: () => {
          const engine = engineRef.current;
          if (!engine) return;
          const snapNow = engine.getSnapshot();
          const best = snapNow.nearbyInteractions.find((o) => !o.disabled);
          if (best && engine.executeWorldInteraction(best.id)) {
            const after = engine.getSnapshot();
            if (soundEngineRef.current) {
              playWorldInteractionSound(soundEngineRef.current, best.kind, {
                prevMoney: snapNow.player.needs.money,
                nextMoney: after.player.needs.money,
                equippedWeaponId: after.player.equippedWeaponId,
                enteringCar: after.car.inCar,
              });
            }
            publishSnapshot(after);
          }
        },
        onCameraModeChange: (mode, effectiveInCar) => {
          if (cancelled) return;
          setCameraMode(mode);
          const stored = loadCameraModePrefs();
          if (effectiveInCar && (mode === 'third_person' || mode === 'first_person')) {
            saveCameraModePrefs({ ...stored, vehicleMode: mode });
          } else if (!effectiveInCar) {
            saveCameraModePrefs({ ...stored, footMode: mode });
          }
        },
        onCameraChange: (yaw, pitch) => {
          if (cancelled) return;
          // NOTE: Never reset lastInteractionAtRef inside onCameraChange (PR 9E thermal invariant)
          const now = performance.now();
          const elapsed = now - lastCameraUiEmit;
          if (elapsed >= CAMERA_UI_THROTTLE_MS) {
            if (cameraUiTimerId !== null) {
              window.clearTimeout(cameraUiTimerId);
              cameraUiTimerId = null;
            }
            pendingCameraAngles = null;
            lastCameraUiEmit = now;
            setCameraAngles({ yaw, pitch });
          } else {
            pendingCameraAngles = { yaw, pitch };
            if (cameraUiTimerId === null) {
              cameraUiTimerId = window.setTimeout(
                flushCameraAngles,
                CAMERA_UI_THROTTLE_MS - elapsed,
              );
            }
          }
        },
        onContextRestored: () => {
          kickLoopRef.current?.();
        },
      },
      initialCamPrefs,
      graphicsQualityRef.current,
    );
    renderer.setMenuShowcaseMode(menuOpenRef.current);
    rendererRef.current = renderer;

    const init = async () => {
      const initGen = lifeGenRef.current;
      const [savedLife, savedMemorial] = await Promise.all([
        storage.loadCurrentLife(),
        storage.loadMemorial(),
      ]);

      if (cancelled) {
        return;
      }

      setMemorial(savedMemorial);

      // Abort state overwrites if startNewLife()/continueLife() already fired during hydration!
      if (shouldApplyInitResult(initGen, lifeGenRef.current, cancelled)) {
        const hasAliveSave = Boolean(savedLife && savedLife.status === 'alive');
        hasPersistedSaveRef.current = hasAliveSave;
        setHasPersistedSave(hasAliveSave);
        const engine =
          hasAliveSave && savedLife
            ? GameEngine.deserialize(savedLife)
            : new GameEngine({ seed: generateRandomSeed() });
        engineRef.current = engine;
        publishSnapshot(engine.getSnapshot());
      }

      await renderer.mount(host);
      if (cancelled) {
        rendererMountedRef.current = false;
        renderer.destroy();
        return;
      }
      rendererMountedRef.current = true;

      if (pendingEnterGameplayRef.current === 'new_life') {
        pendingEnterGameplayRef.current = 'none';
        menuOpenRef.current = false;
        setMenuOpen(false);
        renderer.setMenuShowcaseMode(false);
        renderer.setMapNavigationMode(false);
        renderer.resetLifeVisuals();
        renderer.recenterOnPlayer();
        renderer.resetCameraView();
      } else if (pendingEnterGameplayRef.current === 'continue') {
        pendingEnterGameplayRef.current = 'none';
        menuOpenRef.current = false;
        setMenuOpen(false);
        renderer.setMenuShowcaseMode(false);
      }

      let uiAccumulator = 0;
      saveAccumulatorRef.current = 0;
      lastRenderAt = 0;

      const KEYBOARD_YAW_SPEED = (95 * Math.PI) / 180;
      const KEYBOARD_PITCH_SPEED = (55 * Math.PI) / 180;
      const onTrafficSlice: TrafficSliceObserver = (
        vehicles,
        sliceSimDt,
        speedScale,
        sliceIndex,
      ) => {
        renderer.recordTrafficSlice(vehicles, sliceSimDt, speedScale, sliceIndex);
      };

      const loop = (now: number) => {
        if (cancelled) return;
        if (shouldSkipHiddenFrame(document.visibilityState)) {
          rafId = 0;
          targetFpsRef.current = 0;
          renderer.setTargetFps(0);
          soundEngineRef.current?.suspend();
          return;
        }

        const currentEngine = engineRef.current;
        const prevSnap = cachedSnapshotRef.current;
        const isPausedNow = Boolean(
          !menuOpenRef.current &&
            (transitionInProgressRef.current ||
              !prevSnap ||
              prevSnap.speed === 0 ||
              prevSnap.status === 'dead' ||
              prevSnap.activeDialogue !== null ||
              prevSnap.activeEvent !== null),
        );
        const targetFps = resolveTargetFps({
          hidden: false,
          menuOpen: menuOpenRef.current,
          isMobile: isTouchLayoutRef.current,
          isPaused: isPausedNow,
          modalOpen: anyGameplayModalOpenRef.current,
          timeSinceLastInputMs: now - lastInteractionAtRef.current,
        });
        targetFpsRef.current = targetFps;
        renderer.setTargetFps(targetFps);

        const minIntervalMs = getFrameIntervalMs(targetFps);
        if (lastRenderAt > 0 && now - lastRenderAt < minIntervalMs - 1.5) {
          rafId = requestAnimationFrame(loop);
          return;
        }

        const dt = lastRenderAt > 0 ? Math.min((now - lastRenderAt) / 1000, 0.25) : 0.016;
        lastRenderAt = now;

        if (currentEngine) {
          let didInputMove = false;
          if (!anyModalOpenRef.current) {
            const keys = pressedKeysRef.current;
            const yawLeft = keys.has('KeyZ') || keys.has('Comma');
            const yawRight = keys.has('KeyX') || keys.has('Period');
            const pitchUp = keys.has('KeyR') || keys.has('PageUp');
            const pitchDown = keys.has('KeyF') || keys.has('PageDown');
            const yawDir = (yawRight ? 1 : 0) - (yawLeft ? 1 : 0);
            const pitchDir = (pitchDown ? 1 : 0) - (pitchUp ? 1 : 0);
            if (yawDir !== 0 || pitchDir !== 0) {
              lastInteractionAtRef.current = now;
              renderer.rotateCameraBy(
                yawDir * KEYBOARD_YAW_SPEED * dt,
                pitchDir * KEYBOARD_PITCH_SPEED * dt,
              );
            }

            // Keep on-foot WASD/Arrow movement continuously screen-relative while camera rotates
            const up = keys.has('KeyW') || keys.has('ArrowUp');
            const down = keys.has('KeyS') || keys.has('ArrowDown');
            const left = keys.has('KeyA') || keys.has('ArrowLeft');
            const right = keys.has('KeyD') || keys.has('ArrowRight');
            const sx = (right ? 1 : 0) - (left ? 1 : 0);
            const sy = (down ? 1 : 0) - (up ? 1 : 0);
            if (sx !== 0 || sy !== 0) {
              lastInteractionAtRef.current = now;
              if (currentEngine.isAlive() && !currentEngine.isInCar()) {
                const dir = renderer.screenVectorToWorld(sx, sy);
                const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
                currentEngine.setPlayerMoveVector(dir.dx, dir.dy, sprint);
                uiDirtyRef.current = true;
                didInputMove = true;
              }
            }
          }

          const engineChanged = cachedSnapEngineRef.current !== currentEngine;
          if (engineChanged) {
            renderer.resetQaTelemetry();
          }
          const canStepSim = !menuOpenRef.current && !transitionInProgressRef.current;
          const simActive =
            canStepSim &&
            (prevSnap === null ||
              (prevSnap.status === 'alive' &&
                prevSnap.speed !== 0 &&
                prevSnap.activeDialogue === null &&
                prevSnap.activeEvent === null));

          const simT0 = performance.now();
          if (canStepSim && (simActive || didInputMove)) {
            currentEngine.step(dt, onTrafficSlice);
          }
          const simStepMs = performance.now() - simT0;

          const needsFreshSnapshot =
            !cachedSnapshotRef.current ||
            engineChanged ||
            snapshotCacheDirtyRef.current ||
            simActive ||
            didInputMove;
          const current = needsFreshSnapshot
            ? currentEngine.getSnapshot()
            : cachedSnapshotRef.current!;
          if (needsFreshSnapshot) {
            cachedSnapshotRef.current = current;
            cachedSnapEngineRef.current = currentEngine;
            snapshotCacheDirtyRef.current = false;
          }

          const chunksT0 = performance.now();
          const chunkRadius = renderer.getRequiredChunkRadius();
          const camCenter = renderer.getCameraTileCenter();
          const nextChunksKey = computeChunkStreamKey(
            chunkRadius,
            camCenter.tx,
            camCenter.ty,
            current.seed,
            CHUNK_SIZE,
          );
          let visibleChunks = cachedVisibleChunksRef.current;
          if (!visibleChunks || engineChanged || cachedChunksKeyRef.current !== nextChunksKey) {
            visibleChunks = currentEngine.getVisibleChunks(
              chunkRadius,
              camCenter.tx,
              camCenter.ty,
            );
            cachedVisibleChunksRef.current = visibleChunks;
            cachedChunksKeyRef.current = nextChunksKey;
          }
          const chunksQueryMs = performance.now() - chunksT0;
          renderer.setSimPhaseTimings(simStepMs, chunksQueryMs);

          renderer.setRadioPlaying(radioEnabledRef.current);
          renderer.render(current, visibleChunks, dt);
          let surfaceTile: TileKind | null = null;
          if (!menuOpenRef.current && !isPausedNow) {
            const ptx = current.player.tileX;
            const pty = current.player.tileY;
            const pcx = Math.floor(ptx / CHUNK_SIZE);
            const pcy = Math.floor(pty / CHUNK_SIZE);
            for (let i = 0; i < visibleChunks.length; i += 1) {
              const c = visibleChunks[i]!;
              if (c.cx === pcx && c.cy === pcy) {
                const lx = ptx - pcx * CHUNK_SIZE;
                const ly = pty - pcy * CHUNK_SIZE;
                surfaceTile = c.tiles[ly * CHUNK_SIZE + lx] ?? null;
                break;
              }
            }
          }
          soundEngineRef.current?.sync(current, dt, surfaceTile, {
            menuOpen: menuOpenRef.current,
            transitionActive: transitionInProgressRef.current,
            visibleChunks,
            sceneContext: renderer.getAudioSceneContext(),
            radioEnabled: radioEnabledRef.current,
          });

          if (
            !menuOpenRef.current &&
            current.status === 'dead' &&
            current.summary &&
            recordedDeathSeedRef.current !== current.seed
          ) {
            recordedDeathSeedRef.current = current.seed;
            hasPersistedSaveRef.current = false;
            setHasPersistedSave(false);
            publishSnapshot(current);
            enqueueClear();
            void storage.appendMemorial(current.summary).then(async () => {
              const updated = await storage.loadMemorial();
              if (!cancelled) {
                setMemorial(updated);
              }
            });
          } else if (needsFreshSnapshot || uiDirtyRef.current) {
            const speedChanged = lastPublishedSpeedRef.current !== current.speed;
            const eventTriggered = current.activeEvent !== null && !activeEventRef.current;
            const carKmhNow = current.car.inCar
              ? Math.round(Math.abs(current.car.speed) * 6.5)
              : null;
            const carGearNow = current.car.inCar ? deriveCarGearLabel(current.car) : null;
            const cargoJoltSeqNow = current.lastCargoJolt?.seq ?? 0;
            const cargoJoltChanged = cargoJoltSeqNow !== lastPublishedCargoJoltSeqRef.current;
            const carTelemetryChanged =
              carKmhNow !== lastPublishedCarKmhRef.current ||
              carGearNow !== lastPublishedCarGearRef.current ||
              cargoJoltChanged;
            uiAccumulator += dt;
            if (eventTriggered || speedChanged || carTelemetryChanged) {
              uiAccumulator = 0;
              publishSnapshot(current);
            } else if (uiAccumulator >= 0.15) {
              uiAccumulator = 0;
              if (current.speed !== 0 || uiDirtyRef.current) {
                publishSnapshot(current);
              }
            }
          }

          if (!menuOpenRef.current && current.status === 'alive') {
            saveAccumulatorRef.current += dt;
            const drivingFast = current.car.inCar && Math.abs(current.car.speed) > 1.0;
            if (saveAccumulatorRef.current >= AUTOSAVE_INTERVAL_SEC) {
              if (drivingFast) {
                // Defer periodic JSON.stringify autosave while actively driving; immediate saves stay on stop/hide/unload
                saveAccumulatorRef.current = AUTOSAVE_INTERVAL_SEC;
              } else {
                saveAccumulatorRef.current = 0;
                const targetEngine = currentEngine;
                const scheduledGen = saveQueueRef.current.getGeneration();
                cancelPendingIdleAutosave();
                cancelIdleAutosaveRef.current = scheduleIdleTask(() => {
                  cancelIdleAutosaveRef.current = null;
                  if (
                    cancelled ||
                    menuOpenRef.current ||
                    engineRef.current !== targetEngine ||
                    !targetEngine.isAlive() ||
                    saveQueueRef.current.getGeneration() !== scheduledGen
                  ) {
                    return;
                  }
                  enqueueSave(targetEngine, scheduledGen);
                });
              }
            }
          }
        }

        rafId = requestAnimationFrame(loop);
      };

      loopFn = loop;
      loopStarted = true;
      kickLoopRef.current = () => {
        if (cancelled || !loopStarted || !loopFn) return;
        lastRenderAt = 0;
        lastInteractionAtRef.current =
          typeof performance !== 'undefined' ? performance.now() : 0;
        if (!shouldSkipHiddenFrame(document.visibilityState) && rafId === 0) {
          rafId = requestAnimationFrame(loopFn);
        }
      };
      if (!shouldSkipHiddenFrame(document.visibilityState)) {
        rafId = requestAnimationFrame(loop);
      } else {
        targetFpsRef.current = 0;
        renderer.setTargetFps(0);
        soundEngineRef.current?.suspend();
      }
    };

    void init();

    const handleVisibility = () => {
      if (shouldSkipHiddenFrame(document.visibilityState)) {
        if (rafId !== 0) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        targetFpsRef.current = 0;
        renderer.setTargetFps(0);
        soundEngineRef.current?.suspend();
        persistEngine();
      } else {
        lastInteractionAtRef.current = performance.now();
        lastRenderAt = 0;
        renderer.handleVisibilityResume();
        if (!menuOpenRef.current && soundEnabledRef.current) {
          soundEngineRef.current?.resume();
        }
        if (loopStarted && loopFn && rafId === 0 && !cancelled) {
          rafId = requestAnimationFrame(loopFn);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', persistEngine);
    window.addEventListener('pagehide', persistEngine);

    return () => {
      cancelled = true;
      rendererMountedRef.current = false;
      kickLoopRef.current = null;
      loopStarted = false;
      loopFn = null;
      cancelPendingIdleAutosave();
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (cameraUiTimerId !== null) {
        window.clearTimeout(cameraUiTimerId);
        cameraUiTimerId = null;
      }
      pendingCameraAngles = null;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', persistEngine);
      window.removeEventListener('pagehide', persistEngine);
      persistEngine();
      renderer.destroy();
      rendererRef.current = null;
    };
  }, [
    cancelPendingIdleAutosave,
    enqueueClear,
    enqueueSave,
    initialCamPrefs,
    persistEngine,
    publishSnapshot,
    storage,
  ]);
}
