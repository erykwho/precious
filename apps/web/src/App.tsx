import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DevNeedKey,
  FoodItemId,
  GameEngine,
  GameSnapshot,
  GameSpeed,
  LifeSummary,
  VehicleControlInput,
} from '@precious/core';
import { IsometricRenderer } from './engine/IsometricRenderer';
import { DEFAULT_PITCH, DEFAULT_YAW, screenVectorToTileDirection } from './engine/isoMath';
import { forceAppUpdate } from './pwa/forceUpdate';
import { usePwaInstall } from './pwa/usePwaInstall';
import { LocalStorageAdapter } from './storage/localStorageAdapter';
import {
  ActivityTransitionOverlay,
  ActivityTransitionView,
} from './ui/ActivityTransitionOverlay';
import { ChangelogModal } from './ui/ChangelogModal';
import { ContextActionBar } from './ui/ContextActionBar';
import { DeathModal } from './ui/DeathModal';
import { DialogueModal } from './ui/DialogueModal';
import { DrivingControls } from './ui/DrivingControls';
import { EventModal } from './ui/EventModal';
import { FoodShopModal } from './ui/FoodShopModal';
import { Hud } from './ui/Hud';
import { InventoryModal } from './ui/InventoryModal';
import { MemorialModal } from './ui/MemorialModal';
import { NoticeBoardModal } from './ui/NoticeBoardModal';
import { RelationshipsModal } from './ui/RelationshipsModal';
import { SettingsModal } from './ui/SettingsModal';
import { WorldMapModal } from './ui/WorldMapModal';

const storage = new LocalStorageAdapter();

function generateRandomSeed(): string {
  return `vida-${Math.random().toString(36).slice(2, 8)}`;
}

export function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const rendererRef = useRef<IsometricRenderer | null>(null);
  const recordedDeathSeedRef = useRef<string | null>(null);

  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [memorial, setMemorial] = useState<LifeSummary[]>([]);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [relationshipsOpen, setRelationshipsOpen] = useState(false);
  const [memorialOpen, setMemorialOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [worldMapOpen, setWorldMapOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmNewLifeOpen, setConfirmNewLifeOpen] = useState(false);
  const [mapNavMode, setMapNavMode] = useState(false);
  const [cameraAngles, setCameraAngles] = useState<{ yaw: number; pitch: number }>(() => ({
    yaw: DEFAULT_YAW,
    pitch: DEFAULT_PITCH,
  }));
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const anyModalOpenRef = useRef(false);
  const [minimapVisible, setMinimapVisible] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('precious:minimapVisible') !== 'false';
    } catch {
      return true;
    }
  });
  const [showLogs, setShowLogs] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('precious:showLogs') !== 'false';
    } catch {
      return true;
    }
  });
  const [devMode, setDevMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('precious:devMode') === 'true';
    } catch {
      return false;
    }
  });
  const [updatingApp, setUpdatingApp] = useState(false);
  const { canInstall, promptInstall } = usePwaInstall();

  const handleToggleMinimap = useCallback(() => {
    setMinimapVisible((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('precious:minimapVisible', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleToggleLogs = useCallback(() => {
    setShowLogs((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('precious:showLogs', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleToggleDevMode = useCallback(() => {
    setDevMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('precious:devMode', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const persistEngine = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    void storage.saveCurrentLife(engine.serialize());
  }, []);

  const handleDevAddMoney = useCallback(
    (amount: number) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      if (engine.devAddMoney(amount)) {
        setSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine],
  );

  const handleDevSetNeed = useCallback(
    (need: DevNeedKey, value: number) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      if (engine.devSetNeed(need, value)) {
        const updated = engine.getSnapshot();
        setSnapshot(updated);
        persistEngine();
        if (
          updated.status === 'dead' &&
          updated.summary &&
          recordedDeathSeedRef.current !== updated.seed
        ) {
          recordedDeathSeedRef.current = updated.seed;
          setSettingsOpen(false);
          void storage.appendMemorial(updated.summary).then(async () => {
            const list = await storage.loadMemorial();
            setMemorial(list);
          });
        }
      }
    },
    [persistEngine],
  );

  const startNewLife = useCallback(() => {
    const fresh = new GameEngine({ seed: generateRandomSeed() });
    engineRef.current = fresh;
    recordedDeathSeedRef.current = null;
    setInventoryOpen(false);
    setMapNavMode(false);
    rendererRef.current?.setMapNavigationMode(false);
    const snap = fresh.getSnapshot();
    setSnapshot(snap);
    rendererRef.current?.recenterOnPlayer();
    rendererRef.current?.resetCameraView();
    void storage.saveCurrentLife(fresh.serialize());
  }, []);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) {
      return;
    }

    let cancelled = false;
    let rafId = 0;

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

    const renderer = new IsometricRenderer({
      onTileTap: (tx, ty) => {
        const engine = engineRef.current;
        if (!engine) {
          return;
        }
        engine.setTargetTile(tx, ty);
        setSnapshot(engine.getSnapshot());
      },
      onTileSteer: (tx, ty) => {
        const engine = engineRef.current;
        if (!engine) {
          return;
        }
        if (engine.steerTowardTile(tx, ty)) {
          setSnapshot(engine.getSnapshot());
        }
      },
      onNpcTap: (npcId) => {
        const engine = engineRef.current;
        if (!engine) {
          return;
        }
        if (engine.interactWithNpc(npcId)) {
          setSnapshot(engine.getSnapshot());
        }
      },
      onCarTap: () => {
        const engine = engineRef.current;
        if (!engine) {
          return;
        }
        if (engine.enterCar()) {
          setSnapshot(engine.getSnapshot());
        }
      },
      onCameraChange: (yaw, pitch) => {
        if (cancelled) {
          return;
        }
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
    });
    rendererRef.current = renderer;

    const init = async () => {
      const [savedLife, savedMemorial] = await Promise.all([
        storage.loadCurrentLife(),
        storage.loadMemorial(),
      ]);

      if (cancelled) {
        return;
      }

      setMemorial(savedMemorial);

      const engine =
        savedLife && savedLife.status === 'alive'
          ? GameEngine.deserialize(savedLife)
          : new GameEngine({ seed: generateRandomSeed() });

      engineRef.current = engine;
      setSnapshot(engine.getSnapshot());

      await renderer.mount(host);
      if (cancelled) {
        renderer.destroy();
        return;
      }

      let lastTime = performance.now();
      let uiAccumulator = 0;
      let saveAccumulator = 0;

      const KEYBOARD_YAW_SPEED = (95 * Math.PI) / 180;
      const KEYBOARD_PITCH_SPEED = (55 * Math.PI) / 180;

      const loop = (now: number) => {
        if (cancelled) {
          return;
        }
        const dt = Math.min((now - lastTime) / 1000, 0.25);
        lastTime = now;

        const currentEngine = engineRef.current;
        if (currentEngine) {
          if (!anyModalOpenRef.current) {
            const keys = pressedKeysRef.current;
            const yawLeft = keys.has('KeyZ') || keys.has('Comma');
            const yawRight = keys.has('KeyX') || keys.has('Period');
            const pitchUp = keys.has('KeyR') || keys.has('PageUp');
            const pitchDown = keys.has('KeyF') || keys.has('PageDown');
            const yawDir = (yawRight ? 1 : 0) - (yawLeft ? 1 : 0);
            const pitchDir = (pitchDown ? 1 : 0) - (pitchUp ? 1 : 0);
            if (yawDir !== 0 || pitchDir !== 0) {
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
              const preSnap = currentEngine.getSnapshot();
              if (preSnap.status === 'alive' && !preSnap.car.inCar) {
                const dir = renderer.screenVectorToWorld(sx, sy);
                const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
                currentEngine.setPlayerMoveVector(dir.dx, dir.dy, sprint);
              }
            }
          }

          currentEngine.step(dt);
          const current = currentEngine.getSnapshot();
          renderer.render(current, currentEngine.getVisibleChunks(1), dt);

          if (
            current.status === 'dead' &&
            current.summary &&
            recordedDeathSeedRef.current !== current.seed
          ) {
            recordedDeathSeedRef.current = current.seed;
            setSnapshot(current);
            void storage.saveCurrentLife(currentEngine.serialize());
            void storage.appendMemorial(current.summary).then(async () => {
              const updated = await storage.loadMemorial();
              if (!cancelled) {
                setMemorial(updated);
              }
            });
          } else {
            uiAccumulator += dt;
            if (uiAccumulator >= 0.15) {
              uiAccumulator = 0;
              setSnapshot(current);
            }

            saveAccumulator += dt;
            if (saveAccumulator >= 3.0) {
              saveAccumulator = 0;
              void storage.saveCurrentLife(currentEngine.serialize());
            }
          }
        }

        rafId = requestAnimationFrame(loop);
      };

      rafId = requestAnimationFrame(loop);
    };

    void init();

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        persistEngine();
      }
    };
    window.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', persistEngine);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (cameraUiTimerId !== null) {
        window.clearTimeout(cameraUiTimerId);
        cameraUiTimerId = null;
      }
      pendingCameraAngles = null;
      window.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', persistEngine);
      persistEngine();
      renderer.destroy();
      rendererRef.current = null;
    };
  }, [persistEngine]);

  const handleSetSpeed = useCallback((speed: GameSpeed) => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    engine.setSpeed(speed);
    setSnapshot(engine.getSnapshot());
  }, []);

  const handleCancelAction = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    engine.cancelAction();
    setSnapshot(engine.getSnapshot());
  }, []);

  const handleResolveEvent = useCallback((choiceId: string) => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    engine.resolveEventChoice(choiceId);
    const updated = engine.getSnapshot();
    setSnapshot(updated);
    void storage.saveCurrentLife(engine.serialize());

    if (
      updated.status === 'dead' &&
      updated.summary &&
      recordedDeathSeedRef.current !== updated.seed
    ) {
      recordedDeathSeedRef.current = updated.seed;
      void storage.appendMemorial(updated.summary).then(async () => {
        const list = await storage.loadMemorial();
        setMemorial(list);
      });
    }
  }, []);

  const handleForceUpdate = useCallback(() => {
    setUpdatingApp(true);
    persistEngine();
    void forceAppUpdate();
  }, [persistEngine]);

  const handleConfirmNewLife = useCallback(() => {
    setConfirmNewLifeOpen(false);
    startNewLife();
  }, [startNewLife]);

  const handleConsumeItem = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      engine.consumeInventoryItem(itemId);
      setSnapshot(engine.getSnapshot());
      persistEngine();
    },
    [persistEngine],
  );

  const handleBuyFood = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      engine.buyFoodItem(itemId);
      setSnapshot(engine.getSnapshot());
      persistEngine();
    },
    [persistEngine],
  );

  const handleTakeFromFridge = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      engine.takeFromFridge(itemId);
      setSnapshot(engine.getSnapshot());
      persistEngine();
    },
    [persistEngine],
  );

  const handleCloseFoodMenu = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    engine.closeFoodMenu();
    setSnapshot(engine.getSnapshot());
  }, []);

  const handleToggleMapNavMode = useCallback(() => {
    setMapNavMode((prev) => {
      const next = !prev;
      rendererRef.current?.setMapNavigationMode(next);
      return next;
    });
  }, []);

  const handleRecenter = useCallback(() => {
    setMapNavMode(false);
    rendererRef.current?.setMapNavigationMode(false);
    rendererRef.current?.recenterOnPlayer();
  }, []);

  const handleRotateCameraBy = useCallback((deltaYaw: number, deltaPitch: number) => {
    rendererRef.current?.rotateCameraBy(deltaYaw, deltaPitch);
  }, []);

  const handleSetCameraAngles = useCallback((yaw: number, pitch: number) => {
    rendererRef.current?.setCameraAngles(yaw, pitch);
  }, []);

  const handleResetCameraView = useCallback(() => {
    rendererRef.current?.resetCameraView();
  }, []);

  const handleSelectDialogueOption = useCallback((optionId: string) => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    engine.selectDialogueOption(optionId);
    setSnapshot(engine.getSnapshot());
  }, []);

  const handleCloseDialogue = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    engine.closeDialogue();
    setSnapshot(engine.getSnapshot());
  }, []);

  const handleToggleCar = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    engine.toggleCar();
    setSnapshot(engine.getSnapshot());
    persistEngine();
  }, [persistEngine]);

  const handleExecuteInteraction = useCallback(
    (interactionId: string) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      if (engine.executeWorldInteraction(interactionId)) {
        setSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine],
  );

  const handleTakeFromCarTrunk = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      if (engine.takeFromCarTrunk(itemId)) {
        setSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine],
  );

  const handleStoreInCarTrunk = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      if (engine.storeInCarTrunk(itemId)) {
        setSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine],
  );

  const handleCloseNotice = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    engine.closeNotice();
    setSnapshot(engine.getSnapshot());
  }, []);

  const handleVehicleControls = useCallback((input: Partial<VehicleControlInput>) => {
    engineRef.current?.setVehicleControls(input);
  }, []);

  const handleToggleCarHeadlights = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    engine.toggleCarHeadlights();
    setSnapshot(engine.getSnapshot());
    persistEngine();
  }, [persistEngine]);

  const handleHonkCarHorn = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    engine.honkCarHorn();
    setSnapshot(engine.getSnapshot());
  }, []);

  const [activityTransition, setActivityTransition] = useState<ActivityTransitionView | null>(null);
  const transitionInProgressRef = useRef(false);
  const transitionTimersRef = useRef<number[]>([]);

  const clearTransitionTimers = useCallback(() => {
    for (const id of transitionTimersRef.current) {
      window.clearTimeout(id);
    }
    transitionTimersRef.current = [];
  }, []);

  const dismissActivityTransition = useCallback(() => {
    clearTransitionTimers();
    setActivityTransition((prev) => (prev ? { ...prev, phase: 'exiting' } : null));
    const exitId = window.setTimeout(() => {
      setActivityTransition(null);
      transitionInProgressRef.current = false;
    }, 320);
    transitionTimersRef.current.push(exitId);
  }, [clearTransitionTimers]);

  useEffect(() => {
    return () => {
      clearTransitionTimers();
    };
  }, [clearTransitionTimers]);

  const activeActionKind = snapshot?.player.activeAction?.kind ?? null;
  const activeActionPoiName = snapshot?.player.activeAction?.poiName ?? '';
  const activeSpeed = snapshot?.speed ?? 0;
  const activeStatus = snapshot?.status ?? 'dead';

  useEffect(() => {
    if (
      activeStatus !== 'alive' ||
      activeSpeed === 0 ||
      transitionInProgressRef.current ||
      (activeActionKind !== 'bed' && activeActionKind !== 'home' && activeActionKind !== 'work')
    ) {
      return;
    }

    const actionKind = activeActionKind;
    const poiName = activeActionPoiName;
    transitionInProgressRef.current = true;
    clearTransitionTimers();

    setActivityTransition({
      phase: 'entering',
      actionKind,
      poiName,
      result: null,
    });

    const runId = window.setTimeout(() => {
      const engine = engineRef.current;
      if (!engine) {
        setActivityTransition(null);
        transitionInProgressRef.current = false;
        return;
      }

      const result = engine.fastForwardActiveAction();
      const updated = engine.getSnapshot();
      setSnapshot(updated);
      void storage.saveCurrentLife(engine.serialize());

      if (
        updated.status === 'dead' &&
        updated.summary &&
        recordedDeathSeedRef.current !== updated.seed
      ) {
        recordedDeathSeedRef.current = updated.seed;
        void storage.appendMemorial(updated.summary).then(async () => {
          const list = await storage.loadMemorial();
          setMemorial(list);
        });
      }

      if (!result || result.outcome === 'interrupted_death') {
        setActivityTransition(null);
        transitionInProgressRef.current = false;
        return;
      }

      setActivityTransition({
        phase: 'summary',
        actionKind,
        poiName,
        result,
      });

      const autoDismissId = window.setTimeout(() => {
        dismissActivityTransition();
      }, 1500);
      transitionTimersRef.current.push(autoDismissId);
    }, 420);

    transitionTimersRef.current.push(runId);
  }, [
    activeActionKind,
    activeActionPoiName,
    activeSpeed,
    activeStatus,
    clearTransitionTimers,
    dismissActivityTransition,
  ]);

  const anyModalOpen =
    settingsOpen ||
    inventoryOpen ||
    relationshipsOpen ||
    memorialOpen ||
    changelogOpen ||
    worldMapOpen ||
    confirmNewLifeOpen ||
    Boolean(activityTransition) ||
    Boolean(snapshot?.activeEvent) ||
    Boolean(snapshot?.activeDialogue) ||
    Boolean(snapshot?.activeMenu) ||
    Boolean(snapshot?.activeNotice);

  anyModalOpenRef.current = anyModalOpen;

  // Optional desktop keyboard controls:
  // WASD/Arrows (screen-relative on foot, car-relative driving), Shift sprint, Space handbrake,
  // E enter/exit car, L lights, H horn, Z/X (,/.) yaw, R/F (PageUp/PageDown) pitch, Home/0 reset view.
  useEffect(() => {
    const clearAllInputs = () => {
      pressedKeysRef.current.clear();
      const engine = engineRef.current;
      if (engine) {
        engine.setVehicleControls({ throttle: 0, brake: 0, steer: 0, handbrake: false });
        engine.setPlayerMoveVector(0, 0, false);
      }
    };

    if (anyModalOpen) {
      clearAllInputs();
      return;
    }

    const dispatchFromKeys = () => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      const keys = pressedKeysRef.current;
      const snap = engine.getSnapshot();
      if (snap.status !== 'alive') {
        return;
      }

      const up = keys.has('KeyW') || keys.has('ArrowUp');
      const down = keys.has('KeyS') || keys.has('ArrowDown');
      const left = keys.has('KeyA') || keys.has('ArrowLeft');
      const right = keys.has('KeyD') || keys.has('ArrowRight');

      if (snap.car.inCar) {
        engine.setPlayerMoveVector(0, 0, false);
        engine.setVehicleControls({
          throttle: up ? 1 : 0,
          brake: down ? 1 : 0,
          steer: (right ? 1 : 0) - (left ? 1 : 0),
          handbrake: keys.has('Space'),
        });
      } else {
        const sx = (right ? 1 : 0) - (left ? 1 : 0);
        const sy = (down ? 1 : 0) - (up ? 1 : 0);
        if (sx === 0 && sy === 0) {
          engine.setPlayerMoveVector(0, 0, false);
        } else {
          // Project screen-space WASD/Arrow vector into world tile space aligned with camera yaw
          const dir = rendererRef.current
            ? rendererRef.current.screenVectorToWorld(sx, sy)
            : screenVectorToTileDirection(sx, sy);
          const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
          engine.setPlayerMoveVector(dir.dx, dir.dy, sprint);
        }
      }
    };

    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) {
        return false;
      }
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (isEditableTarget(e.target)) {
        return;
      }
      if (e.code === 'KeyE' && !e.repeat) {
        e.preventDefault();
        clearAllInputs();
        handleToggleCar();
        return;
      }
      if (e.code === 'KeyL' && !e.repeat) {
        if (engineRef.current?.getSnapshot().car.inCar) {
          e.preventDefault();
          handleToggleCarHeadlights();
        }
        return;
      }
      if (e.code === 'KeyH' && !e.repeat) {
        if (engineRef.current?.getSnapshot().car.inCar) {
          e.preventDefault();
          handleHonkCarHorn();
        }
        return;
      }
      if ((e.code === 'Home' || e.code === 'Digit0') && !e.repeat) {
        e.preventDefault();
        rendererRef.current?.resetCameraView();
        return;
      }
      if (
        e.code === 'KeyZ' ||
        e.code === 'KeyX' ||
        e.code === 'Comma' ||
        e.code === 'Period' ||
        e.code === 'KeyR' ||
        e.code === 'KeyF' ||
        e.code === 'PageUp' ||
        e.code === 'PageDown'
      ) {
        if (e.code === 'PageUp' || e.code === 'PageDown') {
          e.preventDefault();
        }
        pressedKeysRef.current.add(e.code);
        return;
      }
      if (
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space' ||
        e.code === 'ShiftLeft' ||
        e.code === 'ShiftRight'
      ) {
        if (e.code === 'Space' || e.code.startsWith('Arrow')) {
          e.preventDefault();
        }
        pressedKeysRef.current.add(e.code);
        dispatchFromKeys();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (pressedKeysRef.current.delete(e.code)) {
        dispatchFromKeys();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        clearAllInputs();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearAllInputs);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearAllInputs);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [anyModalOpen, handleToggleCar, handleToggleCarHeadlights, handleHonkCarHorn]);

  return (
    <div className="game-viewport">
      <div ref={canvasHostRef} className="canvas-host" />

      {snapshot && (
        <Hud
          snapshot={snapshot}
          minimapVisible={minimapVisible}
          showLogs={showLogs}
          mapNavMode={mapNavMode}
          cameraYaw={cameraAngles.yaw}
          cameraPitch={cameraAngles.pitch}
          onToggleMinimap={handleToggleMinimap}
          onSetSpeed={handleSetSpeed}
          onCancelAction={handleCancelAction}
          onToggleCar={handleToggleCar}
          onToggleMapNavMode={handleToggleMapNavMode}
          onZoomIn={() => rendererRef.current?.zoomIn()}
          onZoomOut={() => rendererRef.current?.zoomOut()}
          onRecenter={handleRecenter}
          onRotateCameraBy={handleRotateCameraBy}
          onSetCameraAngles={handleSetCameraAngles}
          onResetCameraView={handleResetCameraView}
          onOpenWorldMap={() => setWorldMapOpen(true)}
          onOpenInventory={() => setInventoryOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {snapshot &&
        snapshot.status === 'alive' &&
        snapshot.car.inCar &&
        !mapNavMode &&
        !anyModalOpen && (
          <DrivingControls
            car={snapshot.car}
            carFuel={snapshot.carFuel}
            onControlsChange={handleVehicleControls}
            onToggleHeadlights={handleToggleCarHeadlights}
            onHonkHorn={handleHonkCarHorn}
          />
        )}

      {snapshot &&
        snapshot.status === 'alive' &&
        !mapNavMode &&
        !anyModalOpen &&
        (() => {
          const visibleInteractions = snapshot.car.inCar
            ? snapshot.nearbyInteractions.filter(
                (opt) => opt.kind !== 'car_headlights' && opt.kind !== 'car_horn',
              )
            : snapshot.nearbyInteractions;
          return visibleInteractions.length > 0 ? (
            <ContextActionBar
              interactions={visibleInteractions}
              onExecute={handleExecuteInteraction}
              drivingOffset={snapshot.car.inCar}
            />
          ) : null;
        })()}

      {settingsOpen && (
        <SettingsModal
          minimapVisible={minimapVisible}
          showLogs={showLogs}
          devMode={devMode}
          needs={snapshot?.player.needs ?? null}
          isAlive={snapshot?.status === 'alive'}
          relationshipsCount={snapshot?.relationships.length ?? 0}
          memorialCount={memorial.length}
          canInstallPwa={canInstall}
          updatingApp={updatingApp}
          onToggleMinimap={handleToggleMinimap}
          onToggleLogs={handleToggleLogs}
          onToggleDevMode={handleToggleDevMode}
          onDevAddMoney={handleDevAddMoney}
          onDevSetNeed={handleDevSetNeed}
          onOpenWorldMap={() => setWorldMapOpen(true)}
          onOpenRelationships={() => setRelationshipsOpen(true)}
          onOpenMemorial={() => setMemorialOpen(true)}
          onOpenChangelog={() => setChangelogOpen(true)}
          onRequestNewLife={() => setConfirmNewLifeOpen(true)}
          onForceUpdate={handleForceUpdate}
          onInstallPwa={() => void promptInstall()}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {snapshot?.status === 'alive' && snapshot.activeEvent && (
        <EventModal event={snapshot.activeEvent} onSelectChoice={handleResolveEvent} />
      )}

      {snapshot?.status === 'alive' && !snapshot.activeEvent && snapshot.activeDialogue && (
        <DialogueModal
          dialogue={snapshot.activeDialogue}
          onSelectOption={handleSelectDialogueOption}
          onClose={handleCloseDialogue}
        />
      )}

      {snapshot?.status === 'alive' &&
        !snapshot.activeEvent &&
        !snapshot.activeDialogue &&
        snapshot.activeMenu && (
          <FoodShopModal
            menu={snapshot.activeMenu}
            inventory={snapshot.inventory}
            fridgeStock={snapshot.fridgeStock}
            carTrunkStock={snapshot.carTrunkStock}
            onBuy={handleBuyFood}
            onTakeFromFridge={handleTakeFromFridge}
            onTakeFromCarTrunk={handleTakeFromCarTrunk}
            onStoreInCarTrunk={handleStoreInCarTrunk}
            onClose={handleCloseFoodMenu}
          />
        )}

      {snapshot?.status === 'alive' &&
        !snapshot.activeEvent &&
        !snapshot.activeDialogue &&
        !snapshot.activeMenu &&
        snapshot.activeNotice && (
          <NoticeBoardModal notice={snapshot.activeNotice} onClose={handleCloseNotice} />
        )}

      {inventoryOpen && snapshot?.status === 'alive' && (
        <InventoryModal
          inventory={snapshot.inventory}
          onConsume={handleConsumeItem}
          onClose={() => setInventoryOpen(false)}
        />
      )}

      {relationshipsOpen && snapshot && (
        <RelationshipsModal
          relationships={snapshot.relationships}
          onClose={() => setRelationshipsOpen(false)}
        />
      )}

      {snapshot?.status === 'dead' && snapshot.summary && (
        <DeathModal summary={snapshot.summary} onStartNewLife={startNewLife} />
      )}

      {memorialOpen && (
        <MemorialModal entries={memorial} onClose={() => setMemorialOpen(false)} />
      )}

      {changelogOpen && <ChangelogModal onClose={() => setChangelogOpen(false)} />}

      {worldMapOpen && snapshot && (
        <WorldMapModal snapshot={snapshot} onClose={() => setWorldMapOpen(false)} />
      )}

      {confirmNewLifeOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar Nova Vida"
        >
          <div className="modal-card">
            <h2>Iniciar Nova Vida?</h2>
            <p className="modal-subtitle">
              A vida atual será encerrada e um novo mundo será gerado com uma nova seed.
            </p>
            <div className="confirm-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setConfirmNewLifeOpen(false)}
              >
                Cancelar
              </button>
              <button type="button" className="primary-btn" onClick={handleConfirmNewLife}>
                Nova Vida
              </button>
            </div>
          </div>
        </div>
      )}
      {activityTransition && (
        <ActivityTransitionOverlay
          transition={activityTransition}
          onDismiss={dismissActivityTransition}
        />
      )}
    </div>
  );
}
