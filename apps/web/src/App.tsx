import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Chunk,
  type DevTeleportTarget,
  GameEngine,
  GameSnapshot,
  GameSpeed,
  LifeMilestoneState,
  LifeSummary,
  type WeatherKind,
  deriveCarGearLabel,
  getFixedWorld,
} from '@precious/core';
import { shouldPlayPointerHover } from './audio/interactionAudio';
import { type AudioEngineMetrics, ProceduralSoundEngine } from './audio/soundEngine';
import { ThreeWorldRenderer } from './engine3d/ThreeWorldRenderer';
import { type PerfDebugInfo } from './engine3d/perfScheduler';
import { type PreciousQaDebugSnapshot } from './engine3d/qaDiagnostics3d';
import type { CameraMode } from './engine3d/types';
import { ISO_DEFAULT_PITCH, ISO_DEFAULT_YAW } from './engine3d/worldCoords';
import { useDevQaHandlers } from './hooks/useDevQaHandlers';
import { useGameActions } from './hooks/useGameActions';
import { generateRandomSeed, useGameLoop } from './hooks/useGameLoop';
import { useKeyboardControls } from './hooks/useKeyboardControls';
import { useSaveLifecycle } from './hooks/useSaveLifecycle';
import { usePwaInstall } from './pwa/usePwaInstall';
import { LocalStorageAdapter } from './storage/localStorageAdapter';
import { MonotonicSaveQueue } from './storage/saveGuard';
import {
  AudioVolumes,
  GraphicsQuality,
  TouchControlsMode,
  loadAudioVolumes,
  loadCameraModePrefs,
  loadGraphicsQuality,
  loadOnboardingDismissed,
  loadRadioEnabled,
  loadTouchControlsMode,
  loadUiPref,
} from './storage/uiPrefsStorage';
import type { ActivityTransitionView } from './ui/ActivityTransitionOverlay';
import type { CareerHubTab } from './ui/CareerHubModal';
import { ContextActionBar } from './ui/ContextActionBar';
import { DrivingControls } from './ui/DrivingControls';
import { GameplayModalLayer } from './ui/GameplayModalLayer';
import { Hud } from './ui/Hud';
import { MainMenu } from './ui/MainMenu';
import { OnboardingCard } from './ui/OnboardingCard';
import { VirtualJoystick } from './ui/VirtualJoystick';
import { IconSwords, MilestoneIcon } from './ui/icons';

export interface PreciousDevActions {
  setTime: (hour: number, minute?: number) => boolean;
  setWeather: (kind: WeatherKind, intensity?: number) => boolean;
  teleport: (target: DevTeleportTarget | string | { tx: number; ty: number }) => boolean;
  setSpeed: (mult: GameSpeed) => boolean;
  setCameraMode: (mode: CameraMode) => CameraMode | null;
  enterOrExitCar: () => boolean;
  setPaused: (paused: boolean) => boolean;
  startNewLife: (customSeed?: string) => boolean;
}

declare global {
  interface Window {
    __preciousAudioDebug?: () => AudioEngineMetrics;
    __preciousPerfDebug?: (opts?: { breakdown?: boolean }) => PerfDebugInfo | null;
    __preciousQaDebug?: () => PreciousQaDebugSnapshot | null;
    __preciousDevActions?: PreciousDevActions;
  }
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
  const lastPublishedCargoJoltSeqRef = useRef<number>(0);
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
  const [radioEnabled, setRadioEnabled] = useState<boolean>(() => loadRadioEnabled());
  const [audioVolumes, setAudioVolumes] = useState<AudioVolumes>(() => loadAudioVolumes());
  const [devMode, setDevMode] = useState<boolean>(() => loadUiPref('devMode'));
  const soundEngineRef = useRef<ProceduralSoundEngine | null>(null);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const radioEnabledRef = useRef<boolean>(radioEnabled);
  radioEnabledRef.current = radioEnabled;
  const [updatingApp, setUpdatingApp] = useState(false);
  const { canInstall, promptInstall } = usePwaInstall();

  useEffect(() => {
    const audio = new ProceduralSoundEngine();
    audio.setEnabled(loadUiPref('soundEnabled'));
    audio.setRadioEnabled(loadRadioEnabled());
    audio.setVolumes(loadAudioVolumes());
    soundEngineRef.current = audio;
    const readDebugMetrics = (): AudioEngineMetrics => audio.getAudioDebugMetrics();
    const readPerfMetrics = (opts?: { breakdown?: boolean }): PerfDebugInfo | null => {
      const info = rendererRef.current?.getPerfDebugInfo(opts);
      if (!info) return null;
      return { ...info, targetFps: targetFpsRef.current };
    };
    const readQaMetrics = (): PreciousQaDebugSnapshot | null => {
      const renderer = rendererRef.current;
      if (!renderer) return null;
      return renderer.getQaDebugSnapshot(audio.getSignalMetrics());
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
    Object.defineProperty(window, '__preciousQaDebug', {
      value: readQaMetrics,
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
      if (!shouldPlayPointerHover(e.pointerType, Boolean(finePointerMq?.matches))) return;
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
      delete window.__preciousQaDebug;
      audio.destroy();
      soundEngineRef.current = null;
    };
  }, []);

  const publishSnapshot = useCallback((next: GameSnapshot) => {
    cachedSnapshotRef.current = next;
    cachedSnapEngineRef.current = engineRef.current;
    snapshotCacheDirtyRef.current = false;
    lastPublishedSpeedRef.current = next.speed;
    lastPublishedCarKmhRef.current = next.car.inCar
      ? Math.round(Math.abs(next.car.speed) * 6.5)
      : null;
    lastPublishedCarGearRef.current = next.car.inCar ? deriveCarGearLabel(next.car) : null;
    lastPublishedCargoJoltSeqRef.current = next.lastCargoJolt?.seq ?? 0;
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

  const { enqueueSave, enqueueClear, cancelPendingIdleAutosave, persistEngine } = useSaveLifecycle({
    engineRef,
    menuOpenRef,
    hasPersistedSaveRef,
    saveQueueRef,
    cancelIdleAutosaveRef,
    storage,
    setHasPersistedSave,
  });

  const devQaHandlers = useDevQaHandlers({
    engineRef,
    activeEventRef,
    recordedDeathSeedRef,
    hasPersistedSaveRef,
    soundEngineRef,
    storage,
    setDevMode,
    setHasPersistedSave,
    setSettingsOpen,
    setMemorial,
    publishSnapshot,
    persistEngine,
  });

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

  useGameLoop({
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
  });

  const actions = useGameActions({
    engineRef,
    rendererRef,
    soundEngineRef,
    activeEventRef,
    recordedDeathSeedRef,
    hasPersistedSaveRef,
    uiDirtyRef,
    storage,
    setMinimapVisible,
    setShowLogs,
    setSoundEnabled,
    setRadioEnabled,
    setAudioVolumes,
    setTouchControlsMode,
    setGraphicsQuality,
    setOnboardingDismissed,
    setMapNavMode,
    setUpdatingApp,
    setHasPersistedSave,
    setMemorial,
    setConfirmNewLifeOpen,
    setSettingsOpen,
    setInventoryOpen,
    setWorldMapOpen,
    setRelationshipsOpen,
    setMilestonesOpen,
    setMilestoneToast,
    setCareerHubTab,
    setCareerHubOpen,
    publishSnapshot,
    persistEngine,
    enqueueSave,
    enqueueClear,
    startNewLife,
  });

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

  const qaParamEnabled = useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('qa') === '1';
    } catch {
      return false;
    }
  }, []);

  const devActionsEnabled = Boolean(import.meta.env.DEV || devMode || qaParamEnabled);
  const lastNonZeroSpeedRef = useRef<GameSpeed>(1);

  useEffect(() => {
    if (!devActionsEnabled) {
      delete window.__preciousDevActions;
      return;
    }

    const teleportToCoords = (tx: number, ty: number): boolean => {
      const engine = engineRef.current;
      if (!engine || !engine.isAlive()) return false;
      const rtx = Math.round(tx);
      const rty = Math.round(ty);
      if (!Number.isFinite(rtx) || !Number.isFinite(rty)) return false;
      const saved = engine.serialize();
      saved.tileX = rtx;
      saved.tileY = rty;
      saved.playerX = tx;
      saved.playerY = ty;
      saved.inCar = false;
      const hydrated = GameEngine.deserialize(saved);
      if (!hydrated) return false;
      engineRef.current = hydrated;
      cachedChunksKeyRef.current = '';
      cachedVisibleChunksRef.current = null;
      snapshotCacheDirtyRef.current = true;
      const nextSnap = hydrated.getSnapshot();
      publishSnapshot(nextSnap);
      rendererRef.current?.resetQaTelemetry();
      rendererRef.current?.recenterOnPlayer();
      kickLoopRef.current?.();
      return true;
    };

    const devActions: PreciousDevActions = {
      setTime: (hour, minute = 0) => {
        const engine = engineRef.current;
        if (!engine) return false;
        const ok = engine.devSetTimeOfDay(hour, minute);
        if (ok) {
          snapshotCacheDirtyRef.current = true;
          publishSnapshot(engine.getSnapshot());
          kickLoopRef.current?.();
        }
        return ok;
      },
      setWeather: (kind, intensity) => {
        const engine = engineRef.current;
        if (!engine) return false;
        const ok = engine.devSetWeather(kind, intensity);
        if (ok) {
          snapshotCacheDirtyRef.current = true;
          publishSnapshot(engine.getSnapshot());
          kickLoopRef.current?.();
        }
        return ok;
      },
      teleport: (target) => {
        const engine = engineRef.current;
        if (!engine || !engine.isAlive()) return false;
        if (typeof target === 'object' && target !== null) {
          return teleportToCoords(target.tx, target.ty);
        }
        if (typeof target === 'string') {
          const namedTargets: ReadonlyArray<string> = [
            'home_interior',
            'home_outside',
            'vila_aurora',
            'porto_sol',
            'serra_verde',
            'car',
          ];
          if (namedTargets.includes(target)) {
            const ok = engine.devTeleport(target as DevTeleportTarget);
            if (ok) {
              cachedChunksKeyRef.current = '';
              cachedVisibleChunksRef.current = null;
              snapshotCacheDirtyRef.current = true;
              publishSnapshot(engine.getSnapshot());
              rendererRef.current?.resetQaTelemetry();
              rendererRef.current?.recenterOnPlayer();
              kickLoopRef.current?.();
            }
            return ok;
          }
          // Lookup by exact building ID or first matching BuildingKind
          const fixed = getFixedWorld();
          const building =
            fixed.buildings.find((b) => b.id === target) ??
            fixed.buildings.find((b) => b.kind === target);
          if (building) {
            const cx = Math.floor((building.minTx + building.maxTx) / 2);
            const cy = Math.floor((building.minTy + building.maxTy) / 2);
            // Find an escapable interior tile inside the building (preferring center)
            let best: { tx: number; ty: number; d: number } | null = null;
            for (let ty = building.minTy; ty <= building.maxTy; ty += 1) {
              for (let tx = building.minTx; tx <= building.maxTx; tx += 1) {
                if (engine.world.isInteriorTile(tx, ty) && engine.world.isTileEscapable(tx, ty)) {
                  const d = Math.hypot(tx - cx, ty - cy);
                  if (!best || d < best.d) {
                    best = { tx, ty, d };
                  }
                }
              }
            }
            if (best) {
              return teleportToCoords(best.tx, best.ty);
            }
            return teleportToCoords(building.doorTile.tx, building.doorTile.ty);
          }
        }
        return false;
      },
      setSpeed: (mult) => {
        const engine = engineRef.current;
        if (!engine) return false;
        if (mult > 0) {
          lastNonZeroSpeedRef.current = mult;
        }
        engine.setSpeed(mult);
        snapshotCacheDirtyRef.current = true;
        publishSnapshot(engine.getSnapshot());
        kickLoopRef.current?.();
        return true;
      },
      setCameraMode: (mode) => {
        const renderer = rendererRef.current;
        if (!renderer) return null;
        const liveSnap = engineRef.current?.getSnapshot() ?? null;
        const liveInCar = liveSnap ? liveSnap.car.inCar : undefined;
        if (liveSnap) {
          renderer.syncSnapshotState(liveSnap);
        }
        const effective = renderer.setCameraMode(mode, liveInCar);
        setCameraMode(effective);
        kickLoopRef.current?.();
        return effective;
      },
      enterOrExitCar: () => {
        const engine = engineRef.current;
        if (!engine || !engine.isAlive()) return false;
        const syncAfterCarToggle = () => {
          snapshotCacheDirtyRef.current = true;
          const nextSnap = engine.getSnapshot();
          publishSnapshot(nextSnap);
          const renderer = rendererRef.current;
          if (renderer) {
            renderer.syncSnapshotState(nextSnap);
            setCameraMode(renderer.getCameraMode());
          }
          kickLoopRef.current?.();
        };
        if (engine.isInCar()) {
          const ok = engine.exitCar();
          if (ok) {
            syncAfterCarToggle();
          }
          return ok;
        }
        let ok = engine.enterCar();
        if (!ok || !engine.isInCar()) {
          engine.devTeleport('car');
          ok = engine.enterCar();
        }
        if (ok && engine.isInCar()) {
          syncAfterCarToggle();
        }
        return engine.isInCar();
      },
      setPaused: (paused) => {
        const engine = engineRef.current;
        if (!engine) return false;
        const nextSpeed: GameSpeed = paused ? 0 : lastNonZeroSpeedRef.current || 1;
        engine.setSpeed(nextSpeed);
        snapshotCacheDirtyRef.current = true;
        publishSnapshot(engine.getSnapshot());
        kickLoopRef.current?.();
        return true;
      },
      startNewLife: (customSeed) => {
        startNewLife(customSeed);
        return true;
      },
    };

    Object.defineProperty(window, '__preciousDevActions', {
      value: devActions,
      writable: false,
      configurable: true,
    });
    return () => {
      delete window.__preciousDevActions;
    };
  }, [devActionsEnabled, publishSnapshot, startNewLife]);

  // Unified Escape key handler: closes the topmost dismissible modal/sheet (excludes EventModal/DeathModal)
  useEffect(() => {
    const onEscapeKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat) return;
      if (snapshot?.status === 'dead' || snapshot?.activeEvent) return;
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
        actions.handleCloseNotice();
        return;
      }
      if (snapshot?.activeMenu) {
        e.preventDefault();
        actions.handleCloseFoodMenu();
        return;
      }
      if (snapshot?.activeDialogue) {
        e.preventDefault();
        actions.handleCloseDialogue();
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
    actions,
    dismissActivityTransition,
  ]);

  useKeyboardControls({
    engineRef,
    rendererRef,
    pressedKeysRef,
    anyModalOpen,
    onCycleCameraMode: actions.handleCycleCameraMode,
    onToggleCar: actions.handleToggleCar,
    onToggleHeadlights: actions.handleToggleCarHeadlights,
    onHonkHorn: actions.handleHonkCarHorn,
    onToggleSeatbelt: actions.handleToggleCarSeatbelt,
    onToggleRadio: actions.handleToggleRadio,
    onToggleCareerHub: actions.handleToggleCareerHub,
  });

  return (
    <div className="game-viewport">
      <div ref={canvasHostRef} className="canvas-host" />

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
        cameraMode !== 'isometric' && <VirtualJoystick onMove={actions.handleJoystickMove} />}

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
          onToggleMinimap={actions.handleToggleMinimap}
          onSetSpeed={actions.handleSetSpeed}
          onCancelAction={actions.handleCancelAction}
          onToggleCar={actions.handleToggleCar}
          onToggleMapNavMode={actions.handleToggleMapNavMode}
          onCycleCameraMode={actions.handleCycleCameraMode}
          onZoomIn={() => rendererRef.current?.zoomIn()}
          onZoomOut={() => rendererRef.current?.zoomOut()}
          onRecenter={actions.handleRecenter}
          onRotateCameraBy={actions.handleRotateCameraBy}
          onSetCameraAngles={actions.handleSetCameraAngles}
          onResetCameraView={actions.handleResetCameraView}
          onOpenWorldMap={actions.handleOpenWorldMap}
          onOpenInventory={actions.handleOpenInventory}
          onOpenCareerHub={actions.handleOpenCareerHub}
          onOpenSettings={actions.handleOpenSettings}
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

      {onboardingOpen && <OnboardingCard onDismiss={actions.handleDismissOnboarding} />}

      {snapshot &&
        snapshot.status === 'alive' &&
        snapshot.car.inCar &&
        !mapNavMode &&
        !anyModalOpen && (
          <DrivingControls
            car={snapshot.car}
            carFuel={snapshot.carFuel}
            carHealth={snapshot.carHealth}
            onControlsChange={actions.handleVehicleControls}
            onToggleHeadlights={actions.handleToggleCarHeadlights}
            onHonkHorn={actions.handleHonkCarHorn}
            onToggleSeatbelt={actions.handleToggleCarSeatbelt}
            radioEnabled={radioEnabled}
            onToggleRadio={actions.handleToggleRadio}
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
              onExecute={actions.handleExecuteInteraction}
              drivingOffset={snapshot.car.inCar}
            />
          ) : null;
        })()}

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
            onClick={() => actions.handleMeleeAttack(snapshot.player.equippedWeaponId!)}
          >
            <IconSwords size={22} />
          </button>
        )}

      {!menuOpen && milestoneToast && (
        <button
          type="button"
          className="milestone-toast"
          onClick={actions.handleOpenMilestones}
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

      <GameplayModalLayer
        menuOpen={menuOpen}
        snapshot={snapshot}
        memorial={memorial}
        careerHubOpen={careerHubOpen}
        careerHubTab={careerHubTab}
        settingsOpen={settingsOpen}
        inventoryOpen={inventoryOpen}
        relationshipsOpen={relationshipsOpen}
        milestonesOpen={milestonesOpen}
        memorialOpen={memorialOpen}
        changelogOpen={changelogOpen}
        worldMapOpen={worldMapOpen}
        confirmNewLifeOpen={confirmNewLifeOpen}
        activityTransition={activityTransition}
        minimapVisible={minimapVisible}
        showLogs={showLogs}
        touchControlsMode={touchControlsMode}
        graphicsQuality={graphicsQuality}
        soundEnabled={soundEnabled}
        audioVolumes={audioVolumes}
        devMode={devMode}
        canInstallPwa={canInstall}
        updatingApp={updatingApp}
        onPlayUiClose={() => soundEngineRef.current?.playUiClose()}
        onPlayUiOpen={() => soundEngineRef.current?.playUiOpen()}
        onPlayPageTurn={() => soundEngineRef.current?.playPageTurn()}
        onCloseCareerHub={() => setCareerHubOpen(false)}
        onSelectCareerTrack={actions.handleSelectCareerTrack}
        onAcceptDelivery={actions.handleAcceptDelivery}
        onCancelDelivery={actions.handleCancelDelivery}
        onBuyVehicleTier={actions.handleBuyVehicleTier}
        onBuyHomeUpgrade={actions.handleBuyHomeUpgrade}
        onToggleInsurance={actions.handleToggleInsurance}
        onPayFines={actions.handlePayFines}
        onToggleMinimap={actions.handleToggleMinimap}
        onToggleLogs={actions.handleToggleLogs}
        onChangeTouchControlsMode={actions.handleChangeTouchControlsMode}
        onChangeGraphicsQuality={actions.handleChangeGraphicsQuality}
        onToggleSound={actions.handleToggleSound}
        onChangeAudioVolume={actions.handleChangeAudioVolume}
        onToggleDevMode={devQaHandlers.handleToggleDevMode}
        onDevAddMoney={devQaHandlers.handleDevAddMoney}
        onDevSetNeed={devQaHandlers.handleDevSetNeed}
        onDevSetInfiniteFuel={devQaHandlers.handleDevSetInfiniteFuel}
        onDevSetCarHealth={devQaHandlers.handleDevSetCarHealth}
        onDevSetVehicleTier={devQaHandlers.handleDevSetVehicleTier}
        onDevSetTimeOfDay={devQaHandlers.handleDevSetTimeOfDay}
        onDevAdvanceHour={devQaHandlers.handleDevAdvanceHour}
        onDevSetWeather={devQaHandlers.handleDevSetWeather}
        onDevTeleport={devQaHandlers.handleDevTeleport}
        onOpenWorldMap={actions.handleOpenWorldMap}
        onOpenRelationships={actions.handleOpenRelationships}
        onOpenMilestones={actions.handleOpenMilestones}
        onOpenMemorial={() => setMemorialOpen(true)}
        onOpenChangelog={() => setChangelogOpen(true)}
        onReturnToMenu={!menuOpen ? handleReturnToMenu : undefined}
        onRequestNewLife={() => setConfirmNewLifeOpen(true)}
        onForceUpdate={actions.handleForceUpdate}
        onInstallPwa={() => void promptInstall()}
        onCloseSettings={() => setSettingsOpen(false)}
        onResolveEvent={actions.handleResolveEvent}
        onSelectDialogueOption={actions.handleSelectDialogueOption}
        onCloseDialogue={actions.handleCloseDialogue}
        onBuyFood={actions.handleBuyFood}
        onTakeFromFridge={actions.handleTakeFromFridge}
        onTakeFromCarTrunk={actions.handleTakeFromCarTrunk}
        onStoreInCarTrunk={actions.handleStoreInCarTrunk}
        onCloseFoodMenu={actions.handleCloseFoodMenu}
        onCloseNotice={actions.handleCloseNotice}
        onConsumeItem={actions.handleConsumeItem}
        onCloseInventory={() => setInventoryOpen(false)}
        onCloseRelationships={() => setRelationshipsOpen(false)}
        onCloseMilestones={() => setMilestonesOpen(false)}
        onStartNewLife={() => startNewLife()}
        onCloseMemorial={() => setMemorialOpen(false)}
        onCloseChangelog={() => setChangelogOpen(false)}
        onCloseWorldMap={() => setWorldMapOpen(false)}
        onCancelConfirmNewLife={() => setConfirmNewLifeOpen(false)}
        onConfirmNewLife={actions.handleConfirmNewLife}
        onDismissActivityTransition={dismissActivityTransition}
      />
    </div>
  );
}
