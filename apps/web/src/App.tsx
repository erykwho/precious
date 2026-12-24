import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CHUNK_SIZE,
  CareerTrackId,
  Chunk,
  DevNeedKey,
  DevTeleportTarget,
  FoodItemId,
  GameEngine,
  GameSnapshot,
  GameSpeed,
  HomeUpgradeId,
  LifeMilestoneState,
  LifeSummary,
  TileKind,
  VehicleControlInput,
  VehicleTierId,
  WeatherKind,
  deriveCarGearLabel,
} from '@precious/core';
import { ThreeWorldRenderer } from './engine3d/ThreeWorldRenderer';
import {
  type PerfDebugInfo,
  getFrameIntervalMs,
  resolveTargetFps,
  shouldSkipHiddenFrame,
} from './engine3d/perfScheduler';
import type { CameraMode } from './engine3d/types';
import {
  ISO_DEFAULT_PITCH,
  ISO_DEFAULT_YAW,
  screenVectorToTileDirection,
} from './engine3d/worldCoords';
import { useKeyboardControls } from './hooks/useKeyboardControls';
import { forceAppUpdate } from './pwa/forceUpdate';
import { usePwaInstall } from './pwa/usePwaInstall';
import { LocalStorageAdapter } from './storage/localStorageAdapter';
import {
  AudioChannel,
  AudioVolumes,
  GraphicsQuality,
  TouchControlsMode,
  loadAudioVolumes,
  loadCameraModePrefs,
  loadGraphicsQuality,
  loadOnboardingDismissed,
  loadTouchControlsMode,
  loadUiPref,
  saveAudioVolume,
  saveCameraModePrefs,
  saveGraphicsQuality,
  saveOnboardingDismissed,
  saveTouchControlsMode,
  saveUiPref,
} from './storage/uiPrefsStorage';
import {
  ActivityTransitionOverlay,
  ActivityTransitionView,
} from './ui/ActivityTransitionOverlay';
import type { CareerHubTab } from './ui/CareerHubModal';
import { ContextActionBar } from './ui/ContextActionBar';
import { DeathModal } from './ui/DeathModal';
import { DialogueModal } from './ui/DialogueModal';
import { DrivingControls } from './ui/DrivingControls';
import { EventModal } from './ui/EventModal';
import { FoodShopModal } from './ui/FoodShopModal';
import { Hud } from './ui/Hud';
import {
  isBookItem,
  playWorldInteractionSound,
  shouldPlayPointerHover,
} from './audio/interactionAudio';
import { type AudioEngineMetrics, ProceduralSoundEngine } from './audio/soundEngine';
import {
  AUTOSAVE_INTERVAL_SEC,
  MonotonicSaveQueue,
  decidePersistAction,
  scheduleIdleTask,
  shouldApplyInitResult,
} from './storage/saveGuard';
import { InventoryModal } from './ui/InventoryModal';
import { MainMenu } from './ui/MainMenu';
import { NoticeBoardModal } from './ui/NoticeBoardModal';
import { OnboardingCard } from './ui/OnboardingCard';
import { VirtualJoystick } from './ui/VirtualJoystick';
import { IconSwords, MilestoneIcon } from './ui/icons';

declare global {
  interface Window {
    __preciousAudioDebug?: () => AudioEngineMetrics;
    __preciousPerfDebug?: () => PerfDebugInfo | null;
  }
}

const CareerHubModal = lazy(() =>
  import('./ui/CareerHubModal').then((m) => ({ default: m.CareerHubModal })),
);
const ChangelogModal = lazy(() =>
  import('./ui/ChangelogModal').then((m) => ({ default: m.ChangelogModal })),
);
const MemorialModal = lazy(() =>
  import('./ui/MemorialModal').then((m) => ({ default: m.MemorialModal })),
);
const MilestonesModal = lazy(() =>
  import('./ui/MilestonesModal').then((m) => ({ default: m.MilestonesModal })),
);
const RelationshipsModal = lazy(() =>
  import('./ui/RelationshipsModal').then((m) => ({ default: m.RelationshipsModal })),
);
const SettingsModal = lazy(() =>
  import('./ui/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const WorldMapModal = lazy(() =>
  import('./ui/WorldMapModal').then((m) => ({ default: m.WorldMapModal })),
);

function generateRandomSeed(): string {
  return `vida-${Math.random().toString(36).slice(2, 8)}`;
}

export function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const rendererRef = useRef<ThreeWorldRenderer | null>(null);
  const recordedDeathSeedRef = useRef<string | null>(null);

  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [memorial, setMemorial] = useState<LifeSummary[]>([]);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [relationshipsOpen, setRelationshipsOpen] = useState(false);
  const [milestonesOpen, setMilestonesOpen] = useState(false);
  const [milestoneToast, setMilestoneToast] = useState<LifeMilestoneState | null>(null);
  const prevMilestoneSeedRef = useRef<string | null>(null);
  const prevUnlockedIdsRef = useRef<Set<string>>(new Set());
  const milestoneToastTimerRef = useRef<number | null>(null);
  const [memorialOpen, setMemorialOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [worldMapOpen, setWorldMapOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [careerHubOpen, setCareerHubOpen] = useState(false);
  const [careerHubTab, setCareerHubTab] = useState<CareerHubTab>('career');
  const [touchControlsMode, setTouchControlsMode] = useState<TouchControlsMode>(() =>
    loadTouchControlsMode(),
  );
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(() =>
    loadGraphicsQuality(),
  );
  const graphicsQualityRef = useRef<GraphicsQuality>(graphicsQuality);
  graphicsQualityRef.current = graphicsQuality;
  const [isTouchLayout, setIsTouchLayout] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const coarse =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    return coarse || window.innerWidth <= 768;
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq =
      typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    const sync = () => {
      setIsTouchLayout(Boolean(mq?.matches) || window.innerWidth <= 768);
    };
    sync();
    mq?.addEventListener?.('change', sync);
    window.addEventListener('resize', sync);
    return () => {
      mq?.removeEventListener?.('change', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);
  const showTouchOverlay =
    touchControlsMode === 'always' || (touchControlsMode === 'auto' && isTouchLayout);
  const [confirmNewLifeOpen, setConfirmNewLifeOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(true);
  const [hasPersistedSave, setHasPersistedSave] = useState(false);
  const hasPersistedSaveRef = useRef(false);
  const saveQueueRef = useRef<MonotonicSaveQueue>(new MonotonicSaveQueue());
  const saveAccumulatorRef = useRef(0);
  const lifeGenRef = useRef(0);
  const rendererMountedRef = useRef(false);
  const pendingEnterGameplayRef = useRef<'none' | 'new_life' | 'continue'>('none');
  const kickLoopRef = useRef<(() => void) | null>(null);
  const cancelIdleAutosaveRef = useRef<(() => void) | null>(null);
  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(() =>
    loadOnboardingDismissed(),
  );
  const [mapNavMode, setMapNavMode] = useState(false);
  const initialCamPrefs = useMemo(() => loadCameraModePrefs(), []);
  const [cameraMode, setCameraMode] = useState<CameraMode>(initialCamPrefs.footMode);
  const [cameraAngles, setCameraAngles] = useState<{ yaw: number; pitch: number }>(() => ({
    yaw: ISO_DEFAULT_YAW,
    pitch: ISO_DEFAULT_PITCH,
  }));
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const anyModalOpenRef = useRef(false);
  const anyGameplayModalOpenRef = useRef(false);
  const menuOpenRef = useRef(true);
  const isTouchLayoutRef = useRef(isTouchLayout);
  isTouchLayoutRef.current = isTouchLayout;
  const activeEventRef = useRef(false);
  const uiDirtyRef = useRef(false);
  const lastPublishedSpeedRef = useRef<GameSpeed | null>(null);
  const lastPublishedCarKmhRef = useRef<number | null>(null);
  const lastPublishedCarGearRef = useRef<string | null>(null);
  const cachedSnapshotRef = useRef<GameSnapshot | null>(null);
  const cachedSnapEngineRef = useRef<GameEngine | null>(null);
  const cachedVisibleChunksRef = useRef<Chunk[] | null>(null);
  const cachedChunksKeyRef = useRef('');
  const snapshotCacheDirtyRef = useRef(true);
  const lastInteractionAtRef = useRef<number>(
    typeof performance !== 'undefined' ? performance.now() : 0,
  );
  const targetFpsRef = useRef<number>(60);

  const [activityTransition, setActivityTransition] = useState<ActivityTransitionView | null>(null);
  const transitionInProgressRef = useRef(false);
  const transitionTimersRef = useRef<number[]>([]);

  const storage = useMemo(
    () =>
      new LocalStorageAdapter({
        onQuotaError: () => {
          setStorageWarning('Armazenamento cheio: seu progresso pode não ser salvo.');
        },
      }),
    [],
  );

  const [minimapVisible, setMinimapVisible] = useState<boolean>(() => loadUiPref('minimapVisible'));
  const [showLogs, setShowLogs] = useState<boolean>(() => loadUiPref('showLogs'));
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => loadUiPref('soundEnabled'));
  const [audioVolumes, setAudioVolumes] = useState<AudioVolumes>(() => loadAudioVolumes());
  const [devMode, setDevMode] = useState<boolean>(() => loadUiPref('devMode'));
  const soundEngineRef = useRef<ProceduralSoundEngine | null>(null);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const [updatingApp, setUpdatingApp] = useState(false);
  const { canInstall, promptInstall } = usePwaInstall();

  useEffect(() => {
    const audio = new ProceduralSoundEngine();
    audio.setEnabled(loadUiPref('soundEnabled'));
    audio.setVolumes(loadAudioVolumes());
    soundEngineRef.current = audio;
    const readDebugMetrics = (): AudioEngineMetrics => audio.getAudioDebugMetrics();
    const readPerfMetrics = (): PerfDebugInfo | null => {
      const info = rendererRef.current?.getPerfDebugInfo();
      if (!info) return null;
      return { ...info, targetFps: targetFpsRef.current };
    };
    Object.defineProperty(window, '__preciousAudioDebug', {
      value: readDebugMetrics,
      writable: false,
      configurable: true,
    });
    Object.defineProperty(window, '__preciousPerfDebug', {
      value: readPerfMetrics,
      writable: false,
      configurable: true,
    });
    const markInputActive = () => {
      lastInteractionAtRef.current = typeof performance !== 'undefined' ? performance.now() : 0;
    };
    const onGesture = () => {
      markInputActive();
      if (
        !menuOpenRef.current &&
        (typeof document === 'undefined' || document.visibilityState !== 'hidden')
      ) {
        audio.unlock();
      }
    };
    const onPointerMoveWake = (e: PointerEvent) => {
      if (e.buttons !== 0) {
        markInputActive();
      }
    };
    const finePointerMq =
      typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: fine)') : null;
    let lastHoveredBtn: Element | null = null;
    const onPointerOver = (e: PointerEvent) => {
      if (!shouldPlayPointerHover(e.pointerType, Boolean(finePointerMq?.matches))) {
        return;
      }
      const target = e.target instanceof Element ? e.target.closest('button, [role="button"]') : null;
      if (!target || target === lastHoveredBtn) {
        if (!target) lastHoveredBtn = null;
        return;
      }
      lastHoveredBtn = target;
      if ((target as HTMLButtonElement).disabled) return;
      audio.playUiHover();
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('pointermove', onPointerMoveWake, { passive: true });
    window.addEventListener('touchstart', markInputActive, { passive: true });
    window.addEventListener('touchmove', markInputActive, { passive: true });
    window.addEventListener('wheel', markInputActive, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
    document.addEventListener('pointerover', onPointerOver, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('pointermove', onPointerMoveWake);
      window.removeEventListener('touchstart', markInputActive);
      window.removeEventListener('touchmove', markInputActive);
      window.removeEventListener('wheel', markInputActive);
      window.removeEventListener('keydown', onGesture);
      document.removeEventListener('pointerover', onPointerOver);
      delete window.__preciousAudioDebug;
      delete window.__preciousPerfDebug;
      audio.destroy();
      soundEngineRef.current = null;
    };
  }, []);

  const publishSnapshot = useCallback((next: GameSnapshot) => {
    cachedSnapshotRef.current = next;
    cachedSnapEngineRef.current = engineRef.current;
    snapshotCacheDirtyRef.current = false;
    lastInteractionAtRef.current = typeof performance !== 'undefined' ? performance.now() : 0;
    lastPublishedSpeedRef.current = next.speed;
    lastPublishedCarKmhRef.current = next.car.inCar
      ? Math.round(Math.abs(next.car.speed) * 6.5)
      : null;
    lastPublishedCarGearRef.current = next.car.inCar ? deriveCarGearLabel(next.car) : null;
    uiDirtyRef.current = false;
    const unlockedNow = new Set<string>();
    let newlyUnlocked: LifeMilestoneState | null = null;
    for (const m of next.milestones) {
      if (m.unlocked) {
        unlockedNow.add(m.id);
        if (
          prevMilestoneSeedRef.current === next.seed &&
          !prevUnlockedIdsRef.current.has(m.id) &&
          next.status === 'alive'
        ) {
          newlyUnlocked = m;
        }
      }
    }
    prevMilestoneSeedRef.current = next.seed;
    prevUnlockedIdsRef.current = unlockedNow;
    if (newlyUnlocked) {
      setMilestoneToast(newlyUnlocked);
      soundEngineRef.current?.playMilestone();
      if (milestoneToastTimerRef.current !== null) {
        window.clearTimeout(milestoneToastTimerRef.current);
      }
      milestoneToastTimerRef.current = window.setTimeout(() => {
        milestoneToastTimerRef.current = null;
        setMilestoneToast(null);
      }, 4200);
    }
    setSnapshot(next);
  }, []);

  const clearTransitionTimers = useCallback(() => {
    for (const id of transitionTimersRef.current) {
      window.clearTimeout(id);
    }
    transitionTimersRef.current = [];
  }, []);

  const handleToggleMinimap = useCallback(() => {
    soundEngineRef.current?.playUiClick();
    setMinimapVisible((prev) => {
      const next = !prev;
      saveUiPref('minimapVisible', next);
      return next;
    });
  }, []);

  const handleToggleLogs = useCallback(() => {
    soundEngineRef.current?.playUiClick();
    setShowLogs((prev) => {
      const next = !prev;
      saveUiPref('showLogs', next);
      return next;
    });
  }, []);

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      saveUiPref('soundEnabled', next);
      soundEngineRef.current?.setEnabled(next);
      if (next) {
        soundEngineRef.current?.unlock();
        soundEngineRef.current?.playUiClick();
      }
      return next;
    });
  }, []);

  const handleChangeAudioVolume = useCallback((channel: AudioChannel, value: number) => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
    setAudioVolumes((prev) => {
      const next: AudioVolumes = { ...prev, [channel]: clamped };
      saveAudioVolume(channel, clamped);
      soundEngineRef.current?.setVolumes(next);
      return next;
    });
  }, []);

  const handleToggleDevMode = useCallback(() => {
    soundEngineRef.current?.playUiClick();
    setDevMode((prev) => {
      const next = !prev;
      saveUiPref('devMode', next);
      return next;
    });
  }, []);

  const enqueueSave = useCallback(
    (engine: GameEngine, gen = saveQueueRef.current.getGeneration()) => {
      const serialized = engine.serialize();
      void saveQueueRef.current.enqueue(gen, () => storage.saveCurrentLife(serialized));
    },
    [storage],
  );

  const enqueueClear = useCallback(() => {
    const gen = saveQueueRef.current.advanceGeneration();
    void saveQueueRef.current.enqueue(gen, () => storage.clearCurrentLife());
  }, [storage]);

  const cancelPendingIdleAutosave = useCallback(() => {
    if (cancelIdleAutosaveRef.current) {
      cancelIdleAutosaveRef.current();
      cancelIdleAutosaveRef.current = null;
    }
  }, []);

  const persistEngine = useCallback(() => {
    cancelPendingIdleAutosave();
    const engine = engineRef.current;
    const decision = decidePersistAction({
      hasEngine: Boolean(engine),
      isAlive: engine?.isAlive() ?? false,
      menuOpen: menuOpenRef.current,
      hasPersistedSave: hasPersistedSaveRef.current,
    });
    if (decision === 'skip' || !engine) {
      return;
    }
    if (decision === 'clear') {
      hasPersistedSaveRef.current = false;
      setHasPersistedSave(false);
      enqueueClear();
      return;
    }
    enqueueSave(engine);
  }, [cancelPendingIdleAutosave, enqueueClear, enqueueSave]);

  const handleDevAddMoney = useCallback(
    (amount: number) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) {
        return;
      }
      if (engine.devAddMoney(amount)) {
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine, publishSnapshot],
  );

  const handleDevSetInfiniteFuel = useCallback(
    (enabled: boolean) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) {
        return;
      }
      if (engine.devSetInfiniteFuel(enabled)) {
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine, publishSnapshot],
  );

  const handleDevSetCarHealth = useCallback(
    (value: number) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) {
        return;
      }
      if (engine.devSetCarHealth(value)) {
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine, publishSnapshot],
  );

  const handleDevSetVehicleTier = useCallback(
    (tierId: VehicleTierId) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) {
        return;
      }
      if (engine.devSetVehicleTier(tierId)) {
        soundEngineRef.current?.playUiClick();
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine, publishSnapshot],
  );

  const handleDevSetTimeOfDay = useCallback(
    (hour: number, minute = 0) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) {
        return;
      }
      if (engine.devSetTimeOfDay(hour, minute)) {
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine, publishSnapshot],
  );

  const handleDevAdvanceHour = useCallback(
    (hours = 1) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) {
        return;
      }
      if (engine.devAdvanceHour(hours)) {
        const updated = engine.getSnapshot();
        publishSnapshot(updated);
        persistEngine();
        if (
          updated.status === 'dead' &&
          updated.summary &&
          recordedDeathSeedRef.current !== updated.seed
        ) {
          recordedDeathSeedRef.current = updated.seed;
          hasPersistedSaveRef.current = false;
          setHasPersistedSave(false);
          setSettingsOpen(false);
          void storage.appendMemorial(updated.summary).then(async () => {
            const list = await storage.loadMemorial();
            setMemorial(list);
          });
        }
      }
    },
    [persistEngine, publishSnapshot, storage],
  );

  const handleDevSetWeather = useCallback(
    (kind: WeatherKind, intensity?: number) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) {
        return;
      }
      if (engine.devSetWeather(kind, intensity)) {
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine, publishSnapshot],
  );

  const handleDevTeleport = useCallback(
    (target: DevTeleportTarget) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) {
        return;
      }
      if (engine.devTeleport(target)) {
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine, publishSnapshot],
  );

  const handleDevSetNeed = useCallback(
    (need: DevNeedKey, value: number) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) {
        return;
      }
      if (engine.devSetNeed(need, value)) {
        const updated = engine.getSnapshot();
        publishSnapshot(updated);
        persistEngine();
        if (
          updated.status === 'dead' &&
          updated.summary &&
          recordedDeathSeedRef.current !== updated.seed
        ) {
          recordedDeathSeedRef.current = updated.seed;
          hasPersistedSaveRef.current = false;
          setHasPersistedSave(false);
          setSettingsOpen(false);
          void storage.appendMemorial(updated.summary).then(async () => {
            const list = await storage.loadMemorial();
            setMemorial(list);
          });
        }
      }
    },
    [persistEngine, publishSnapshot, storage],
  );

  const startNewLife = useCallback(
    (customSeed?: string) => {
      lifeGenRef.current += 1;
      cancelPendingIdleAutosave();
      clearTransitionTimers();
      transitionInProgressRef.current = false;
      setActivityTransition(null);
      const seed = customSeed && customSeed.trim() ? customSeed.trim() : generateRandomSeed();
      const fresh = new GameEngine({ seed });
      fresh.setSpeed(1);
      engineRef.current = fresh;
      recordedDeathSeedRef.current = null;
      setInventoryOpen(false);
      setSettingsOpen(false);
      setRelationshipsOpen(false);
      setMilestonesOpen(false);
      setMilestoneToast(null);
      setMemorialOpen(false);
      setChangelogOpen(false);
      setWorldMapOpen(false);
      setConfirmNewLifeOpen(false);
      setMapNavMode(false);
      soundEngineRef.current?.unlock();
      soundEngineRef.current?.resume();
      soundEngineRef.current?.playUiOpen();
      cachedChunksKeyRef.current = '';
      cachedVisibleChunksRef.current = null;
      snapshotCacheDirtyRef.current = true;
      lastInteractionAtRef.current = typeof performance !== 'undefined' ? performance.now() : 0;
      const snap = fresh.getSnapshot();
      publishSnapshot(snap);
      hasPersistedSaveRef.current = true;
      setHasPersistedSave(true);
      saveAccumulatorRef.current = 0;
      const nextGen = saveQueueRef.current.advanceGeneration();
      enqueueSave(fresh, nextGen);

      const renderer = rendererRef.current;
      if (rendererMountedRef.current && renderer) {
        pendingEnterGameplayRef.current = 'none';
        menuOpenRef.current = false;
        setMenuOpen(false);
        renderer.setMenuShowcaseMode(false);
        renderer.setMapNavigationMode(false);
        renderer.resetLifeVisuals();
        renderer.recenterOnPlayer();
        renderer.resetCameraView();
        kickLoopRef.current?.();
      } else {
        // Wait cleanly for renderer.mount() to resolve before flipping menuOpen=false
        pendingEnterGameplayRef.current = 'new_life';
      }
    },
    [cancelPendingIdleAutosave, clearTransitionTimers, enqueueSave, publishSnapshot],
  );

  const handleContinueFromMenu = useCallback(() => {
    lifeGenRef.current += 1;
    cancelPendingIdleAutosave();
    lastInteractionAtRef.current = typeof performance !== 'undefined' ? performance.now() : 0;
    snapshotCacheDirtyRef.current = true;
    soundEngineRef.current?.unlock();
    soundEngineRef.current?.resume();
    soundEngineRef.current?.playUiOpen();
    const renderer = rendererRef.current;
    if (rendererMountedRef.current && renderer) {
      pendingEnterGameplayRef.current = 'none';
      menuOpenRef.current = false;
      setMenuOpen(false);
      renderer.setMenuShowcaseMode(false);
      kickLoopRef.current?.();
    } else {
      pendingEnterGameplayRef.current = 'continue';
    }
  }, [cancelPendingIdleAutosave]);

  const handleReturnToMenu = useCallback(() => {
    const alive = engineRef.current?.isAlive() ?? false;
    persistEngine();
    hasPersistedSaveRef.current = alive;
    setHasPersistedSave(alive);
    menuOpenRef.current = true;
    setMenuOpen(true);
    soundEngineRef.current?.playUiClose();
    soundEngineRef.current?.suspend();
  }, [persistEngine]);

  const handleDismissOnboarding = useCallback(() => {
    setOnboardingDismissed(true);
    saveOnboardingDismissed(true);
    soundEngineRef.current?.playUiClick();
  }, []);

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
          if (!engine) {
            return;
          }
          engine.setTargetTile(tx, ty);
          publishSnapshot(engine.getSnapshot());
        },
        onSteerToTile: (tx, ty) => {
          const engine = engineRef.current;
          if (!engine) {
            return;
          }
          if (engine.steerTowardTile(tx, ty)) {
            publishSnapshot(engine.getSnapshot());
          }
        },
        onTapNpc: (npcId) => {
          const engine = engineRef.current;
          if (!engine) {
            return;
          }
          if (engine.interactWithNpc(npcId)) {
            publishSnapshot(engine.getSnapshot());
          }
        },
        onTapCar: () => {
          const engine = engineRef.current;
          if (!engine) {
            return;
          }
          if (engine.enterCar()) {
            soundEngineRef.current?.playCarDoor(true);
            publishSnapshot(engine.getSnapshot());
          }
        },
        onInteractTarget: () => {
          const engine = engineRef.current;
          if (!engine) {
            return;
          }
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
          if (cancelled) {
            return;
          }
          const now = performance.now();
          lastInteractionAtRef.current = now;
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

      const loop = (now: number) => {
        if (cancelled) {
          return;
        }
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
          const canStepSim =
            !menuOpenRef.current && !transitionInProgressRef.current;
          const simActive =
            canStepSim &&
            (prevSnap === null ||
              (prevSnap.status === 'alive' &&
                prevSnap.speed !== 0 &&
                prevSnap.activeDialogue === null &&
                prevSnap.activeEvent === null));

          if (canStepSim && (simActive || didInputMove)) {
            currentEngine.step(dt);
          }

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

          const chunkRadius = renderer.getRequiredChunkRadius();
          const camCenter = renderer.getCameraTileCenter();
          const nextChunksKey = `${chunkRadius}:${camCenter.tx}:${camCenter.ty}:${current.seed}`;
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
            const carTelemetryChanged =
              carKmhNow !== lastPublishedCarKmhRef.current ||
              carGearNow !== lastPublishedCarGearRef.current;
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
            if (saveAccumulatorRef.current >= AUTOSAVE_INTERVAL_SEC) {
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

        rafId = requestAnimationFrame(loop);
      };

      loopFn = loop;
      loopStarted = true;
      kickLoopRef.current = () => {
        if (cancelled || !loopStarted || !loopFn) {
          return;
        }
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

  const handleSetSpeed = useCallback(
    (speed: GameSpeed) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) {
        return;
      }
      soundEngineRef.current?.playUiClick();
      engine.setSpeed(speed);
      publishSnapshot(engine.getSnapshot());
    },
    [publishSnapshot],
  );

  const handleCancelAction = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    soundEngineRef.current?.playUiClose();
    engine.cancelAction();
    publishSnapshot(engine.getSnapshot());
  }, [publishSnapshot]);

  const handleResolveEvent = useCallback(
    (choiceId: string) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      soundEngineRef.current?.playUiConfirm();
      engine.resolveEventChoice(choiceId);
      const updated = engine.getSnapshot();
      publishSnapshot(updated);

      if (updated.status === 'alive') {
        enqueueSave(engine);
      } else {
        hasPersistedSaveRef.current = false;
        setHasPersistedSave(false);
        enqueueClear();
      }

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
    },
    [enqueueClear, enqueueSave, publishSnapshot, storage],
  );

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
      if (engine.consumeInventoryItem(itemId)) {
        if (isBookItem(itemId)) {
          soundEngineRef.current?.playPageTurn();
        } else {
          soundEngineRef.current?.playConsumeItem();
        }
      }
      publishSnapshot(engine.getSnapshot());
      persistEngine();
    },
    [persistEngine, publishSnapshot],
  );

  const handleBuyFood = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      if (engine.buyFoodItem(itemId)) {
        soundEngineRef.current?.playPurchase();
      }
      publishSnapshot(engine.getSnapshot());
      persistEngine();
    },
    [persistEngine, publishSnapshot],
  );

  const handleTakeFromFridge = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      if (engine.takeFromFridge(itemId)) {
        soundEngineRef.current?.playUiConfirm();
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine, publishSnapshot],
  );

  const handleCloseFoodMenu = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    soundEngineRef.current?.playUiClose();
    engine.closeFoodMenu();
    publishSnapshot(engine.getSnapshot());
  }, [publishSnapshot]);

  const handleToggleMapNavMode = useCallback(() => {
    soundEngineRef.current?.playUiClick();
    setMapNavMode((prev) => {
      const next = !prev;
      rendererRef.current?.setMapNavigationMode(next);
      return next;
    });
  }, []);

  const handleRecenter = useCallback(() => {
    soundEngineRef.current?.playUiClick();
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
    soundEngineRef.current?.playUiClick();
    rendererRef.current?.resetCameraView();
  }, []);

  const handleCycleCameraMode = useCallback(() => {
    soundEngineRef.current?.playUiClick();
    rendererRef.current?.cycleCameraMode();
  }, []);

  const handleJoystickMove = useCallback((sx: number, sy: number, sprint: boolean) => {
    const engine = engineRef.current;
    if (!engine || !engine.isAlive() || engine.isInCar()) return;
    if (sx === 0 && sy === 0) {
      engine.setPlayerMoveVector(0, 0, false);
      return;
    }
    const dir = rendererRef.current
      ? rendererRef.current.screenVectorToWorld(sx, sy)
      : screenVectorToTileDirection(sx, sy);
    engine.setPlayerMoveVector(dir.dx, dir.dy, sprint);
    uiDirtyRef.current = true;
  }, []);

  const handleSelectDialogueOption = useCallback(
    (optionId: string) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      soundEngineRef.current?.playUiClick();
      engine.selectDialogueOption(optionId);
      publishSnapshot(engine.getSnapshot());
    },
    [publishSnapshot],
  );

  const handleCloseDialogue = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    soundEngineRef.current?.playUiClose();
    engine.closeDialogue();
    publishSnapshot(engine.getSnapshot());
  }, [publishSnapshot]);

  const handleToggleCar = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || activeEventRef.current) {
      return;
    }
    const prevInCar = engine.getSnapshot().car.inCar;
    if (engine.toggleCar()) {
      const next = engine.getSnapshot();
      if (next.car.inCar !== prevInCar) {
        soundEngineRef.current?.playCarDoor(next.car.inCar);
      }
      publishSnapshot(next);
      persistEngine();
    }
  }, [persistEngine, publishSnapshot]);

  const handleToggleCarSeatbelt = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || activeEventRef.current) {
      return;
    }
    if (engine.toggleCarSeatbelt()) {
      const next = engine.getSnapshot();
      soundEngineRef.current?.playSeatbeltClick(next.car.seatbeltFastened);
      publishSnapshot(next);
      persistEngine();
    }
  }, [persistEngine, publishSnapshot]);

  const handleExecuteInteraction = useCallback(
    (interactionId: string) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      const before = engine.getSnapshot();
      const option = before.nearbyInteractions.find((opt) => opt.id === interactionId);
      if (engine.executeWorldInteraction(interactionId)) {
        const after = engine.getSnapshot();
        if (option && soundEngineRef.current) {
          playWorldInteractionSound(soundEngineRef.current, option.kind, {
            prevMoney: before.player.needs.money,
            nextMoney: after.player.needs.money,
            equippedWeaponId: after.player.equippedWeaponId,
            enteringCar: after.car.inCar,
          });
        } else {
          soundEngineRef.current?.playUiClick();
        }
        publishSnapshot(after);
        persistEngine();
      }
    },
    [persistEngine, publishSnapshot],
  );

  const handleTakeFromCarTrunk = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      if (engine.takeFromCarTrunk(itemId)) {
        soundEngineRef.current?.playUiConfirm();
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine, publishSnapshot],
  );

  const handleStoreInCarTrunk = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) {
        return;
      }
      if (engine.storeInCarTrunk(itemId)) {
        soundEngineRef.current?.playUiConfirm();
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine, publishSnapshot],
  );

  const handleCloseNotice = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    soundEngineRef.current?.playUiClose();
    engine.closeNotice();
    publishSnapshot(engine.getSnapshot());
  }, [publishSnapshot]);

  const handleVehicleControls = useCallback((input: Partial<VehicleControlInput>) => {
    engineRef.current?.setVehicleControls(input);
  }, []);

  const handleToggleCarHeadlights = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    soundEngineRef.current?.playSwitchClick();
    engine.toggleCarHeadlights();
    publishSnapshot(engine.getSnapshot());
    persistEngine();
  }, [persistEngine, publishSnapshot]);

  const handleHonkCarHorn = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    engine.honkCarHorn();
    publishSnapshot(engine.getSnapshot());
  }, [publishSnapshot]);

  const handleOpenSettings = useCallback(() => {
    if (!activeEventRef.current) {
      soundEngineRef.current?.playUiOpen();
      setSettingsOpen(true);
    }
  }, []);

  const handleOpenInventory = useCallback(() => {
    if (!activeEventRef.current) {
      soundEngineRef.current?.playUiOpen();
      setInventoryOpen(true);
    }
  }, []);

  const handleOpenWorldMap = useCallback(() => {
    if (!activeEventRef.current) {
      soundEngineRef.current?.playPageTurn();
      setWorldMapOpen(true);
    }
  }, []);

  const handleOpenRelationships = useCallback(() => {
    if (!activeEventRef.current) {
      soundEngineRef.current?.playPageTurn();
      setRelationshipsOpen(true);
    }
  }, []);

  const handleOpenMilestones = useCallback(() => {
    if (!activeEventRef.current) {
      soundEngineRef.current?.playPageTurn();
      setMilestoneToast(null);
      setMilestonesOpen(true);
    }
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
      if (milestoneToastTimerRef.current !== null) {
        window.clearTimeout(milestoneToastTimerRef.current);
        milestoneToastTimerRef.current = null;
      }
    };
  }, [clearTransitionTimers]);

  const hasActiveEvent = Boolean(snapshot?.activeEvent);
  activeEventRef.current = hasActiveEvent;

  useEffect(() => {
    if (hasActiveEvent) {
      setSettingsOpen(false);
      setInventoryOpen(false);
      setRelationshipsOpen(false);
      setMilestonesOpen(false);
      setWorldMapOpen(false);
      setMemorialOpen(false);
      setChangelogOpen(false);
      setConfirmNewLifeOpen(false);
    }
  }, [hasActiveEvent]);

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
      publishSnapshot(updated);
      if (updated.status === 'alive') {
        enqueueSave(engine);
      } else {
        hasPersistedSaveRef.current = false;
        setHasPersistedSave(false);
        enqueueClear();
      }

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
    enqueueClear,
    enqueueSave,
    publishSnapshot,
    storage,
  ]);

  const handleChangeTouchControlsMode = useCallback((mode: TouchControlsMode) => {
    soundEngineRef.current?.playUiClick();
    setTouchControlsMode(mode);
    saveTouchControlsMode(mode);
  }, []);

  const handleChangeGraphicsQuality = useCallback((quality: GraphicsQuality) => {
    soundEngineRef.current?.playUiConfirm();
    setGraphicsQuality(quality);
    saveGraphicsQuality(quality);
    rendererRef.current?.setGraphicsQuality(quality);
  }, []);

  const handleOpenCareerHub = useCallback((tab: CareerHubTab = 'career') => {
    soundEngineRef.current?.playUiOpen();
    setCareerHubTab(tab);
    setCareerHubOpen(true);
  }, []);

  const handleSelectCareerTrack = useCallback(
    (trackId: CareerTrackId) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (engine.setCareerTrack(trackId)) {
        soundEngineRef.current?.playUiClick();
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [persistEngine, publishSnapshot],
  );

  const handleAcceptDelivery = useCallback(
    (contractId: string) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (engine.acceptDeliveryContract(contractId)) {
        soundEngineRef.current?.playUiConfirm();
        publishSnapshot(engine.getSnapshot());
      }
    },
    [publishSnapshot],
  );

  const handleCancelDelivery = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.cancelDeliveryContract()) {
      soundEngineRef.current?.playUiClose();
      publishSnapshot(engine.getSnapshot());
    }
  }, [publishSnapshot]);

  const handleBuyVehicleTier = useCallback(
    (tierId: VehicleTierId) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (engine.buyVehicleTier(tierId)) {
        soundEngineRef.current?.playPurchase();
        publishSnapshot(engine.getSnapshot());
      }
    },
    [publishSnapshot],
  );

  const handleBuyHomeUpgrade = useCallback(
    (upgradeId: HomeUpgradeId) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (engine.buyHomeUpgrade(upgradeId)) {
        soundEngineRef.current?.playPurchase();
        publishSnapshot(engine.getSnapshot());
      }
    },
    [publishSnapshot],
  );

  const handleToggleInsurance = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.toggleCarInsurance()) {
      soundEngineRef.current?.playUiClick();
      publishSnapshot(engine.getSnapshot());
    }
  }, [publishSnapshot]);

  const handlePayFines = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.payTrafficFines()) {
      soundEngineRef.current?.playPurchase();
      publishSnapshot(engine.getSnapshot());
    }
  }, [publishSnapshot]);

  const anyGameplayModalOpen =
    settingsOpen ||
    careerHubOpen ||
    inventoryOpen ||
    relationshipsOpen ||
    milestonesOpen ||
    memorialOpen ||
    changelogOpen ||
    worldMapOpen ||
    confirmNewLifeOpen ||
    Boolean(activityTransition) ||
    Boolean(snapshot?.activeEvent) ||
    Boolean(snapshot?.activeDialogue) ||
    Boolean(snapshot?.activeMenu) ||
    Boolean(snapshot?.activeNotice);

  const anyModalOpen = menuOpen || anyGameplayModalOpen;
  const onboardingOpen =
    !menuOpen &&
    !anyGameplayModalOpen &&
    !onboardingDismissed &&
    snapshot !== null &&
    snapshot.status === 'alive' &&
    snapshot.clock.day === 1;

  anyModalOpenRef.current = anyModalOpen;
  anyGameplayModalOpenRef.current = anyGameplayModalOpen;
  menuOpenRef.current = menuOpen;

  useEffect(() => {
    rendererRef.current?.setMenuShowcaseMode(menuOpen);
    if (menuOpen) {
      soundEngineRef.current?.suspend();
    }
  }, [menuOpen]);

  // Unified Escape key handler: closes the topmost dismissible modal/sheet (excludes EventModal/DeathModal)
  useEffect(() => {
    const onEscapeKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat) {
        return;
      }
      if (snapshot?.status === 'dead' || snapshot?.activeEvent) {
        return;
      }
      if (confirmNewLifeOpen) {
        e.preventDefault();
        soundEngineRef.current?.playUiClose();
        setConfirmNewLifeOpen(false);
        return;
      }
      if (worldMapOpen) {
        e.preventDefault();
        soundEngineRef.current?.playUiClose();
        setWorldMapOpen(false);
        return;
      }
      if (changelogOpen) {
        e.preventDefault();
        soundEngineRef.current?.playUiClose();
        setChangelogOpen(false);
        return;
      }
      if (memorialOpen) {
        e.preventDefault();
        soundEngineRef.current?.playUiClose();
        setMemorialOpen(false);
        return;
      }
      if (milestonesOpen) {
        e.preventDefault();
        soundEngineRef.current?.playUiClose();
        setMilestonesOpen(false);
        return;
      }
      if (relationshipsOpen) {
        e.preventDefault();
        soundEngineRef.current?.playUiClose();
        setRelationshipsOpen(false);
        return;
      }
      if (careerHubOpen) {
        e.preventDefault();
        soundEngineRef.current?.playUiClose();
        setCareerHubOpen(false);
        return;
      }
      if (inventoryOpen) {
        e.preventDefault();
        soundEngineRef.current?.playUiClose();
        setInventoryOpen(false);
        return;
      }
      if (settingsOpen) {
        e.preventDefault();
        soundEngineRef.current?.playUiClose();
        setSettingsOpen(false);
        return;
      }
      if (snapshot?.activeNotice) {
        e.preventDefault();
        handleCloseNotice();
        return;
      }
      if (snapshot?.activeMenu) {
        e.preventDefault();
        handleCloseFoodMenu();
        return;
      }
      if (snapshot?.activeDialogue) {
        e.preventDefault();
        handleCloseDialogue();
        return;
      }
      if (activityTransition?.phase === 'summary') {
        e.preventDefault();
        dismissActivityTransition();
      }
    };

    window.addEventListener('keydown', onEscapeKey);
    return () => {
      window.removeEventListener('keydown', onEscapeKey);
    };
  }, [
    snapshot?.status,
    snapshot?.activeEvent,
    snapshot?.activeNotice,
    snapshot?.activeMenu,
    snapshot?.activeDialogue,
    confirmNewLifeOpen,
    worldMapOpen,
    changelogOpen,
    memorialOpen,
    milestonesOpen,
    relationshipsOpen,
    careerHubOpen,
    inventoryOpen,
    settingsOpen,
    activityTransition?.phase,
    handleCloseNotice,
    handleCloseFoodMenu,
    handleCloseDialogue,
    dismissActivityTransition,
  ]);

  const handleToggleCareerHub = useCallback(() => {
    setCareerHubOpen((prev) => {
      if (!prev) {
        soundEngineRef.current?.playUiOpen();
      } else {
        soundEngineRef.current?.playUiClose();
      }
      return !prev;
    });
  }, []);

  useKeyboardControls({
    engineRef,
    rendererRef,
    pressedKeysRef,
    anyModalOpen,
    onCycleCameraMode: handleCycleCameraMode,
    onToggleCar: handleToggleCar,
    onToggleHeadlights: handleToggleCarHeadlights,
    onHonkHorn: handleHonkCarHorn,
    onToggleSeatbelt: handleToggleCarSeatbelt,
    onToggleCareerHub: handleToggleCareerHub,
  });

  const crashBlurPx =
    !menuOpen && snapshot && snapshot.crashDazeTimer > 0
      ? Math.min(2.2, snapshot.crashDazeTimer * 0.95)
      : 0;

  return (
    <div className="game-viewport">
      <div
        ref={canvasHostRef}
        className="canvas-host"
        style={crashBlurPx > 0 ? { filter: `blur(${crashBlurPx.toFixed(2)}px)` } : undefined}
      />

      {!menuOpen && snapshot && snapshot.crashDazeTimer > 0 && (
        <div
          className="crash-daze-overlay"
          aria-hidden="true"
          style={{ opacity: Math.min(0.82, snapshot.crashDazeTimer * 0.36) }}
        />
      )}

      {!menuOpen &&
        !anyModalOpen &&
        snapshot &&
        snapshot.status === 'alive' &&
        !snapshot.car.inCar &&
        cameraMode === 'first_person' && <div className="fp-reticle" aria-hidden="true" />}

      {!menuOpen &&
        !anyModalOpen &&
        snapshot &&
        snapshot.status === 'alive' &&
        !snapshot.car.inCar &&
        showTouchOverlay &&
        cameraMode !== 'isometric' && <VirtualJoystick onMove={handleJoystickMove} />}

      {!menuOpen && snapshot && (
        <Hud
          snapshot={snapshot}
          minimapVisible={minimapVisible}
          showLogs={showLogs}
          mapNavMode={mapNavMode}
          cameraMode={cameraMode}
          cameraYaw={cameraAngles.yaw}
          cameraPitch={cameraAngles.pitch}
          storageWarning={storageWarning}
          onDismissStorageWarning={() => setStorageWarning(null)}
          onToggleMinimap={handleToggleMinimap}
          onSetSpeed={handleSetSpeed}
          onCancelAction={handleCancelAction}
          onToggleCar={handleToggleCar}
          onToggleMapNavMode={handleToggleMapNavMode}
          onCycleCameraMode={handleCycleCameraMode}
          onZoomIn={() => rendererRef.current?.zoomIn()}
          onZoomOut={() => rendererRef.current?.zoomOut()}
          onRecenter={handleRecenter}
          onRotateCameraBy={handleRotateCameraBy}
          onSetCameraAngles={handleSetCameraAngles}
          onResetCameraView={handleResetCameraView}
          onOpenWorldMap={handleOpenWorldMap}
          onOpenInventory={handleOpenInventory}
          onOpenCareerHub={handleOpenCareerHub}
          onOpenSettings={handleOpenSettings}
          hideCarTelemetry={snapshot.car.inCar && !showTouchOverlay}
          onboardingOpen={onboardingOpen}
          hideStatusChips={anyGameplayModalOpen}
        />
      )}

      {menuOpen && (
        <MainMenu
          activeSaveSnapshot={hasPersistedSave ? snapshot : null}
          memorialCount={memorial.length}
          onContinue={handleContinueFromMenu}
          onStartNewLifeWithSeed={(seed) => startNewLife(seed)}
          onOpenMemorial={() => {
            soundEngineRef.current?.playPageTurn();
            setMemorialOpen(true);
          }}
          onOpenSettings={() => {
            soundEngineRef.current?.playUiOpen();
            setSettingsOpen(true);
          }}
          onOpenChangelog={() => {
            soundEngineRef.current?.playPageTurn();
            setChangelogOpen(true);
          }}
        />
      )}

      {onboardingOpen && <OnboardingCard onDismiss={handleDismissOnboarding} />}

      {snapshot &&
        snapshot.status === 'alive' &&
        snapshot.car.inCar &&
        !mapNavMode &&
        !anyModalOpen && (
          <DrivingControls
            car={snapshot.car}
            carFuel={snapshot.carFuel}
            carHealth={snapshot.carHealth}
            onControlsChange={handleVehicleControls}
            onToggleHeadlights={handleToggleCarHeadlights}
            onHonkHorn={handleHonkCarHorn}
            onToggleSeatbelt={handleToggleCarSeatbelt}
            compactDesktop={!showTouchOverlay}
            cameraMode={cameraMode}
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

      <Suspense fallback={null}>
        {careerHubOpen && snapshot && (
          <CareerHubModal
            snapshot={snapshot}
            initialTab={careerHubTab}
            onClose={() => {
              soundEngineRef.current?.playUiClose();
              setCareerHubOpen(false);
            }}
            onSelectCareerTrack={handleSelectCareerTrack}
            onAcceptDelivery={handleAcceptDelivery}
            onCancelDelivery={handleCancelDelivery}
            onBuyVehicleTier={handleBuyVehicleTier}
            onBuyHomeUpgrade={handleBuyHomeUpgrade}
            onToggleInsurance={handleToggleInsurance}
            onPayFines={handlePayFines}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {settingsOpen && (
          <SettingsModal
            minimapVisible={minimapVisible}
            showLogs={showLogs}
            touchControlsMode={touchControlsMode}
            graphicsQuality={graphicsQuality}
            soundEnabled={soundEnabled}
            audioVolumes={audioVolumes}
            devMode={devMode}
            devInfiniteFuel={snapshot?.devInfiniteFuel ?? false}
            carHealth={snapshot?.carHealth ?? 100}
            vehicleTierId={snapshot?.vehicleTierId ?? 'compact_sedan'}
            clock={snapshot?.clock ?? null}
            weather={snapshot?.weather ?? null}
            needs={snapshot?.player.needs ?? null}
            isAlive={snapshot?.status === 'alive'}
            relationshipsCount={snapshot?.relationships.length ?? 0}
            memorialCount={memorial.length}
            milestonesUnlocked={snapshot?.milestones.filter((m) => m.unlocked).length ?? 0}
            milestonesTotal={snapshot?.milestones.length ?? 0}
            canInstallPwa={canInstall}
            updatingApp={updatingApp}
            onToggleMinimap={handleToggleMinimap}
            onToggleLogs={handleToggleLogs}
            onChangeTouchControlsMode={handleChangeTouchControlsMode}
            onChangeGraphicsQuality={handleChangeGraphicsQuality}
            onToggleSound={handleToggleSound}
            onChangeAudioVolume={handleChangeAudioVolume}
            onToggleDevMode={handleToggleDevMode}
            onDevAddMoney={handleDevAddMoney}
            onDevSetNeed={handleDevSetNeed}
            onDevSetInfiniteFuel={handleDevSetInfiniteFuel}
            onDevSetCarHealth={handleDevSetCarHealth}
            onDevSetVehicleTier={handleDevSetVehicleTier}
            onDevSetTimeOfDay={handleDevSetTimeOfDay}
            onDevAdvanceHour={handleDevAdvanceHour}
            onDevSetWeather={handleDevSetWeather}
            onDevTeleport={handleDevTeleport}
            onOpenWorldMap={handleOpenWorldMap}
            onOpenRelationships={handleOpenRelationships}
            onOpenMilestones={handleOpenMilestones}
            onOpenMemorial={() => {
              soundEngineRef.current?.playPageTurn();
              setMemorialOpen(true);
            }}
            onOpenChangelog={() => {
              soundEngineRef.current?.playPageTurn();
              setChangelogOpen(true);
            }}
            onReturnToMenu={!menuOpen ? handleReturnToMenu : undefined}
            onRequestNewLife={() => {
              soundEngineRef.current?.playUiOpen();
              setConfirmNewLifeOpen(true);
            }}
            onForceUpdate={handleForceUpdate}
            onInstallPwa={() => void promptInstall()}
            onClose={() => {
              soundEngineRef.current?.playUiClose();
              setSettingsOpen(false);
            }}
          />
        )}
      </Suspense>

      {!menuOpen && snapshot?.status === 'alive' && snapshot.activeEvent && (
        <EventModal event={snapshot.activeEvent} onSelectChoice={handleResolveEvent} />
      )}

      {!menuOpen &&
        snapshot?.status === 'alive' &&
        !snapshot.activeEvent &&
        snapshot.activeDialogue && (
          <DialogueModal
            dialogue={snapshot.activeDialogue}
            onSelectOption={handleSelectDialogueOption}
            onClose={handleCloseDialogue}
          />
        )}

      {!menuOpen &&
        snapshot?.status === 'alive' &&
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

      {!menuOpen &&
        snapshot?.status === 'alive' &&
        !snapshot.activeEvent &&
        !snapshot.activeDialogue &&
        !snapshot.activeMenu &&
        snapshot.activeNotice && (
          <NoticeBoardModal notice={snapshot.activeNotice} onClose={handleCloseNotice} />
        )}

      {snapshot &&
        snapshot.status === 'alive' &&
        !snapshot.car.inCar &&
        !mapNavMode &&
        !anyModalOpen &&
        snapshot.player.equippedWeaponId && (
          <button
            type="button"
            className="icon-btn melee-fab-btn"
            aria-label="Golpear com arma equipada"
            onClick={() => {
              const engine = engineRef.current;
              if (!engine) return;
              if (engine.attackNearestNpc()) {
                soundEngineRef.current?.playMeleeSwing(snapshot.player.equippedWeaponId);
              }
              publishSnapshot(engine.getSnapshot());
            }}
          >
            <IconSwords size={22} />
          </button>
        )}

      {inventoryOpen && snapshot?.status === 'alive' && (
        <InventoryModal
          inventory={snapshot.inventory}
          equippedWeaponId={snapshot.player.equippedWeaponId}
          onConsume={handleConsumeItem}
          onClose={() => {
            soundEngineRef.current?.playUiClose();
            setInventoryOpen(false);
          }}
        />
      )}

      <Suspense fallback={null}>
        {relationshipsOpen && snapshot && (
          <RelationshipsModal
            relationships={snapshot.relationships}
            onClose={() => {
              soundEngineRef.current?.playUiClose();
              setRelationshipsOpen(false);
            }}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {milestonesOpen && snapshot && (
          <MilestonesModal
            milestones={snapshot.milestones}
            onClose={() => {
              soundEngineRef.current?.playUiClose();
              setMilestonesOpen(false);
            }}
          />
        )}
      </Suspense>

      {!menuOpen && milestoneToast && (
        <button
          type="button"
          className="milestone-toast"
          onClick={handleOpenMilestones}
          aria-label={`Marco alcançado: ${milestoneToast.title}. Abrir Marcos de Vida`}
        >
          <span className="milestone-toast-icon" aria-hidden="true">
            <MilestoneIcon id={milestoneToast.id} size={18} />
          </span>
          <span className="milestone-toast-text">
            <span className="milestone-toast-label">Marco Alcançado</span>
            <span className="milestone-toast-title">{milestoneToast.title}</span>
          </span>
        </button>
      )}

      {!menuOpen && snapshot?.status === 'dead' && snapshot.summary && (
        <DeathModal summary={snapshot.summary} onStartNewLife={() => startNewLife()} />
      )}

      <Suspense fallback={null}>
        {memorialOpen && (
          <MemorialModal
            entries={memorial}
            onClose={() => {
              soundEngineRef.current?.playUiClose();
              setMemorialOpen(false);
            }}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {changelogOpen && (
          <ChangelogModal
            onClose={() => {
              soundEngineRef.current?.playUiClose();
              setChangelogOpen(false);
            }}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {worldMapOpen && snapshot && (
          <WorldMapModal
            snapshot={snapshot}
            onClose={() => {
              soundEngineRef.current?.playUiClose();
              setWorldMapOpen(false);
            }}
          />
        )}
      </Suspense>

      {confirmNewLifeOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar Nova Vida"
          onClick={() => {
            soundEngineRef.current?.playUiClose();
            setConfirmNewLifeOpen(false);
          }}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2>Iniciar Nova Vida?</h2>
            <p className="modal-subtitle">
              A vida atual será encerrada e um novo mundo será gerado com uma nova seed.
            </p>
            <div className="confirm-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  soundEngineRef.current?.playUiClose();
                  setConfirmNewLifeOpen(false);
                }}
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
