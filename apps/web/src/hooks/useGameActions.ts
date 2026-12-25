import { useCallback } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type {
  CareerTrackId,
  FoodItemId,
  GameEngine,
  GameSnapshot,
  GameSpeed,
  HomeUpgradeId,
  LifeMilestoneState,
  LifeSummary,
  VehicleControlInput,
  VehicleTierId,
} from '@precious/core';
import { isBookItem, playWorldInteractionSound } from '../audio/interactionAudio';
import type { ProceduralSoundEngine } from '../audio/soundEngine';
import type { ThreeWorldRenderer } from '../engine3d/ThreeWorldRenderer';
import { screenVectorToTileDirection } from '../engine3d/worldCoords';
import { forceAppUpdate } from '../pwa/forceUpdate';
import type { LocalStorageAdapter } from '../storage/localStorageAdapter';
import {
  type AudioChannel,
  type AudioVolumes,
  type GraphicsQuality,
  type TouchControlsMode,
  saveAudioVolume,
  saveGraphicsQuality,
  saveOnboardingDismissed,
  saveRadioEnabled,
  saveTouchControlsMode,
  saveUiPref,
} from '../storage/uiPrefsStorage';
import type { CareerHubTab } from '../ui/CareerHubModal';

export interface UseGameActionsParams {
  engineRef: MutableRefObject<GameEngine | null>;
  rendererRef: MutableRefObject<ThreeWorldRenderer | null>;
  soundEngineRef: MutableRefObject<ProceduralSoundEngine | null>;
  activeEventRef: MutableRefObject<boolean>;
  recordedDeathSeedRef: MutableRefObject<string | null>;
  hasPersistedSaveRef: MutableRefObject<boolean>;
  uiDirtyRef: MutableRefObject<boolean>;
  storage: LocalStorageAdapter;
  setMinimapVisible: Dispatch<SetStateAction<boolean>>;
  setShowLogs: Dispatch<SetStateAction<boolean>>;
  setSoundEnabled: Dispatch<SetStateAction<boolean>>;
  setRadioEnabled: Dispatch<SetStateAction<boolean>>;
  setAudioVolumes: Dispatch<SetStateAction<AudioVolumes>>;
  setTouchControlsMode: Dispatch<SetStateAction<TouchControlsMode>>;
  setGraphicsQuality: Dispatch<SetStateAction<GraphicsQuality>>;
  setOnboardingDismissed: Dispatch<SetStateAction<boolean>>;
  setMapNavMode: Dispatch<SetStateAction<boolean>>;
  setUpdatingApp: Dispatch<SetStateAction<boolean>>;
  setHasPersistedSave: Dispatch<SetStateAction<boolean>>;
  setMemorial: Dispatch<SetStateAction<LifeSummary[]>>;
  setConfirmNewLifeOpen: Dispatch<SetStateAction<boolean>>;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setInventoryOpen: Dispatch<SetStateAction<boolean>>;
  setWorldMapOpen: Dispatch<SetStateAction<boolean>>;
  setRelationshipsOpen: Dispatch<SetStateAction<boolean>>;
  setMilestonesOpen: Dispatch<SetStateAction<boolean>>;
  setMilestoneToast: Dispatch<SetStateAction<LifeMilestoneState | null>>;
  setCareerHubTab: Dispatch<SetStateAction<CareerHubTab>>;
  setCareerHubOpen: Dispatch<SetStateAction<boolean>>;
  publishSnapshot: (next: GameSnapshot) => void;
  persistEngine: () => void;
  enqueueSave: (engine: GameEngine, generation?: number) => void;
  enqueueClear: () => void;
  startNewLife: (customSeed?: string) => void;
}

export function useGameActions(params: UseGameActionsParams) {
  const {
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
  } = params;

  const handleToggleMinimap = useCallback(() => {
    soundEngineRef.current?.playUiClick();
    setMinimapVisible((prev) => {
      const next = !prev;
      saveUiPref('minimapVisible', next);
      return next;
    });
  }, [setMinimapVisible, soundEngineRef]);

  const handleToggleLogs = useCallback(() => {
    soundEngineRef.current?.playUiClick();
    setShowLogs((prev) => {
      const next = !prev;
      saveUiPref('showLogs', next);
      return next;
    });
  }, [setShowLogs, soundEngineRef]);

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
  }, [setSoundEnabled, soundEngineRef]);

  const handleToggleRadio = useCallback(() => {
    setRadioEnabled((prev) => {
      const next = !prev;
      saveRadioEnabled(next);
      soundEngineRef.current?.setRadioEnabled(next);
      rendererRef.current?.setRadioPlaying(next);
      if (next) {
        soundEngineRef.current?.unlock();
      }
      soundEngineRef.current?.playUiClick();
      return next;
    });
  }, [rendererRef, setRadioEnabled, soundEngineRef]);

  const handleChangeAudioVolume = useCallback(
    (channel: AudioChannel, value: number) => {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
      setAudioVolumes((prev) => {
        const next: AudioVolumes = { ...prev, [channel]: clamped };
        saveAudioVolume(channel, clamped);
        soundEngineRef.current?.setVolumes(next);
        return next;
      });
    },
    [setAudioVolumes, soundEngineRef],
  );

  const handleDismissOnboarding = useCallback(() => {
    setOnboardingDismissed(true);
    saveOnboardingDismissed(true);
    soundEngineRef.current?.playUiClick();
  }, [setOnboardingDismissed, soundEngineRef]);

  const handleSetSpeed = useCallback(
    (speed: GameSpeed) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) return;
      soundEngineRef.current?.playUiClick();
      engine.setSpeed(speed);
      publishSnapshot(engine.getSnapshot());
    },
    [activeEventRef, engineRef, publishSnapshot, soundEngineRef],
  );

  const handleCancelAction = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    soundEngineRef.current?.playUiClose();
    engine.cancelAction();
    publishSnapshot(engine.getSnapshot());
  }, [engineRef, publishSnapshot, soundEngineRef]);

  const handleResolveEvent = useCallback(
    (choiceId: string) => {
      const engine = engineRef.current;
      if (!engine) return;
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
    [
      enqueueClear,
      enqueueSave,
      engineRef,
      hasPersistedSaveRef,
      publishSnapshot,
      recordedDeathSeedRef,
      setHasPersistedSave,
      setMemorial,
      soundEngineRef,
      storage,
    ],
  );

  const handleForceUpdate = useCallback(() => {
    setUpdatingApp(true);
    persistEngine();
    void forceAppUpdate();
  }, [persistEngine, setUpdatingApp]);

  const handleConfirmNewLife = useCallback(() => {
    setConfirmNewLifeOpen(false);
    startNewLife();
  }, [setConfirmNewLifeOpen, startNewLife]);

  const handleConsumeItem = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) return;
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
    [engineRef, persistEngine, publishSnapshot, soundEngineRef],
  );

  const handleBuyFood = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (engine.buyFoodItem(itemId)) {
        soundEngineRef.current?.playPurchase();
      }
      publishSnapshot(engine.getSnapshot());
      persistEngine();
    },
    [engineRef, persistEngine, publishSnapshot, soundEngineRef],
  );

  const handleTakeFromFridge = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (engine.takeFromFridge(itemId)) {
        soundEngineRef.current?.playUiConfirm();
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [engineRef, persistEngine, publishSnapshot, soundEngineRef],
  );

  const handleCloseFoodMenu = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    soundEngineRef.current?.playUiClose();
    engine.closeFoodMenu();
    publishSnapshot(engine.getSnapshot());
  }, [engineRef, publishSnapshot, soundEngineRef]);

  const handleToggleMapNavMode = useCallback(() => {
    soundEngineRef.current?.playUiClick();
    setMapNavMode((prev) => {
      const next = !prev;
      rendererRef.current?.setMapNavigationMode(next);
      return next;
    });
  }, [rendererRef, setMapNavMode, soundEngineRef]);

  const handleRecenter = useCallback(() => {
    soundEngineRef.current?.playUiClick();
    setMapNavMode(false);
    rendererRef.current?.setMapNavigationMode(false);
    rendererRef.current?.recenterOnPlayer();
  }, [rendererRef, setMapNavMode, soundEngineRef]);

  const handleRotateCameraBy = useCallback(
    (deltaYaw: number, deltaPitch: number) => {
      rendererRef.current?.rotateCameraBy(deltaYaw, deltaPitch);
    },
    [rendererRef],
  );

  const handleSetCameraAngles = useCallback(
    (yaw: number, pitch: number) => {
      rendererRef.current?.setCameraAngles(yaw, pitch);
    },
    [rendererRef],
  );

  const handleResetCameraView = useCallback(() => {
    soundEngineRef.current?.playUiClick();
    rendererRef.current?.resetCameraView();
  }, [rendererRef, soundEngineRef]);

  const handleCycleCameraMode = useCallback(() => {
    soundEngineRef.current?.playUiClick();
    rendererRef.current?.cycleCameraMode();
  }, [rendererRef, soundEngineRef]);

  const handleJoystickMove = useCallback(
    (sx: number, sy: number, sprint: boolean) => {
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
    },
    [engineRef, rendererRef, uiDirtyRef],
  );

  const handleSelectDialogueOption = useCallback(
    (optionId: string) => {
      const engine = engineRef.current;
      if (!engine) return;
      soundEngineRef.current?.playUiClick();
      engine.selectDialogueOption(optionId);
      publishSnapshot(engine.getSnapshot());
    },
    [engineRef, publishSnapshot, soundEngineRef],
  );

  const handleCloseDialogue = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    soundEngineRef.current?.playUiClose();
    engine.closeDialogue();
    publishSnapshot(engine.getSnapshot());
  }, [engineRef, publishSnapshot, soundEngineRef]);

  const handleToggleCar = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || activeEventRef.current) return;
    const prevInCar = engine.getSnapshot().car.inCar;
    if (engine.toggleCar()) {
      const next = engine.getSnapshot();
      if (next.car.inCar !== prevInCar) {
        soundEngineRef.current?.playCarDoor(next.car.inCar);
      }
      publishSnapshot(next);
      persistEngine();
    }
  }, [activeEventRef, engineRef, persistEngine, publishSnapshot, soundEngineRef]);

  const handleToggleCarSeatbelt = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || activeEventRef.current) return;
    if (engine.toggleCarSeatbelt()) {
      const next = engine.getSnapshot();
      soundEngineRef.current?.playSeatbeltClick(next.car.seatbeltFastened);
      publishSnapshot(next);
      persistEngine();
    }
  }, [activeEventRef, engineRef, persistEngine, publishSnapshot, soundEngineRef]);

  const handleExecuteInteraction = useCallback(
    (interactionId: string) => {
      const engine = engineRef.current;
      if (!engine) return;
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
    [engineRef, persistEngine, publishSnapshot, soundEngineRef],
  );

  const handleTakeFromCarTrunk = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (engine.takeFromCarTrunk(itemId)) {
        soundEngineRef.current?.playUiConfirm();
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [engineRef, persistEngine, publishSnapshot, soundEngineRef],
  );

  const handleStoreInCarTrunk = useCallback(
    (itemId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (engine.storeInCarTrunk(itemId)) {
        soundEngineRef.current?.playUiConfirm();
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [engineRef, persistEngine, publishSnapshot, soundEngineRef],
  );

  const handleCloseNotice = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    soundEngineRef.current?.playUiClose();
    engine.closeNotice();
    publishSnapshot(engine.getSnapshot());
  }, [engineRef, publishSnapshot, soundEngineRef]);

  const handleVehicleControls = useCallback(
    (input: Partial<VehicleControlInput>) => {
      engineRef.current?.setVehicleControls(input);
    },
    [engineRef],
  );

  const handleToggleCarHeadlights = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    soundEngineRef.current?.playSwitchClick();
    engine.toggleCarHeadlights();
    publishSnapshot(engine.getSnapshot());
    persistEngine();
  }, [engineRef, persistEngine, publishSnapshot, soundEngineRef]);

  const handleHonkCarHorn = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.honkCarHorn();
    publishSnapshot(engine.getSnapshot());
  }, [engineRef, publishSnapshot]);

  const handleOpenSettings = useCallback(() => {
    if (!activeEventRef.current) {
      soundEngineRef.current?.playUiOpen();
      setSettingsOpen(true);
    }
  }, [activeEventRef, setSettingsOpen, soundEngineRef]);

  const handleOpenInventory = useCallback(() => {
    if (!activeEventRef.current) {
      soundEngineRef.current?.playUiOpen();
      setInventoryOpen(true);
    }
  }, [activeEventRef, setInventoryOpen, soundEngineRef]);

  const handleOpenWorldMap = useCallback(() => {
    if (!activeEventRef.current) {
      soundEngineRef.current?.playPageTurn();
      setWorldMapOpen(true);
    }
  }, [activeEventRef, setWorldMapOpen, soundEngineRef]);

  const handleOpenRelationships = useCallback(() => {
    if (!activeEventRef.current) {
      soundEngineRef.current?.playPageTurn();
      setRelationshipsOpen(true);
    }
  }, [activeEventRef, setRelationshipsOpen, soundEngineRef]);

  const handleOpenMilestones = useCallback(() => {
    if (!activeEventRef.current) {
      soundEngineRef.current?.playPageTurn();
      setMilestoneToast(null);
      setMilestonesOpen(true);
    }
  }, [activeEventRef, setMilestoneToast, setMilestonesOpen, soundEngineRef]);

  const handleChangeTouchControlsMode = useCallback(
    (mode: TouchControlsMode) => {
      soundEngineRef.current?.playUiClick();
      setTouchControlsMode(mode);
      saveTouchControlsMode(mode);
    },
    [setTouchControlsMode, soundEngineRef],
  );

  const handleChangeGraphicsQuality = useCallback(
    (quality: GraphicsQuality) => {
      soundEngineRef.current?.playUiConfirm();
      setGraphicsQuality(quality);
      saveGraphicsQuality(quality);
      rendererRef.current?.setGraphicsQuality(quality);
    },
    [rendererRef, setGraphicsQuality, soundEngineRef],
  );

  const handleOpenCareerHub = useCallback(
    (tab: CareerHubTab = 'career') => {
      soundEngineRef.current?.playUiOpen();
      setCareerHubTab(tab);
      setCareerHubOpen(true);
    },
    [setCareerHubOpen, setCareerHubTab, soundEngineRef],
  );

  const handleToggleCareerHub = useCallback(() => {
    setCareerHubOpen((prev) => {
      if (!prev) {
        soundEngineRef.current?.playUiOpen();
      } else {
        soundEngineRef.current?.playUiClose();
      }
      return !prev;
    });
  }, [setCareerHubOpen, soundEngineRef]);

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
    [engineRef, persistEngine, publishSnapshot, soundEngineRef],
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
    [engineRef, publishSnapshot, soundEngineRef],
  );

  const handleCancelDelivery = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.cancelDeliveryContract()) {
      soundEngineRef.current?.playUiClose();
      publishSnapshot(engine.getSnapshot());
    }
  }, [engineRef, publishSnapshot, soundEngineRef]);

  const handleBuyVehicleTier = useCallback(
    (tierId: VehicleTierId) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (engine.buyVehicleTier(tierId)) {
        soundEngineRef.current?.playPurchase();
        publishSnapshot(engine.getSnapshot());
      }
    },
    [engineRef, publishSnapshot, soundEngineRef],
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
    [engineRef, publishSnapshot, soundEngineRef],
  );

  const handleToggleInsurance = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.toggleCarInsurance()) {
      soundEngineRef.current?.playUiClick();
      publishSnapshot(engine.getSnapshot());
    }
  }, [engineRef, publishSnapshot, soundEngineRef]);

  const handlePayFines = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.payTrafficFines()) {
      soundEngineRef.current?.playPurchase();
      publishSnapshot(engine.getSnapshot());
    }
  }, [engineRef, publishSnapshot, soundEngineRef]);

  const handleMeleeAttack = useCallback(
    (weaponId: FoodItemId) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (engine.attackNearestNpc()) {
        soundEngineRef.current?.playMeleeSwing(weaponId);
      }
      publishSnapshot(engine.getSnapshot());
    },
    [engineRef, publishSnapshot, soundEngineRef],
  );

  return {
    handleToggleMinimap,
    handleToggleLogs,
    handleToggleSound,
    handleToggleRadio,
    handleChangeAudioVolume,
    handleDismissOnboarding,
    handleSetSpeed,
    handleCancelAction,
    handleResolveEvent,
    handleForceUpdate,
    handleConfirmNewLife,
    handleConsumeItem,
    handleBuyFood,
    handleTakeFromFridge,
    handleCloseFoodMenu,
    handleToggleMapNavMode,
    handleRecenter,
    handleRotateCameraBy,
    handleSetCameraAngles,
    handleResetCameraView,
    handleCycleCameraMode,
    handleJoystickMove,
    handleSelectDialogueOption,
    handleCloseDialogue,
    handleToggleCar,
    handleToggleCarSeatbelt,
    handleExecuteInteraction,
    handleTakeFromCarTrunk,
    handleStoreInCarTrunk,
    handleCloseNotice,
    handleVehicleControls,
    handleToggleCarHeadlights,
    handleHonkCarHorn,
    handleOpenSettings,
    handleOpenInventory,
    handleOpenWorldMap,
    handleOpenRelationships,
    handleOpenMilestones,
    handleChangeTouchControlsMode,
    handleChangeGraphicsQuality,
    handleOpenCareerHub,
    handleToggleCareerHub,
    handleSelectCareerTrack,
    handleAcceptDelivery,
    handleCancelDelivery,
    handleBuyVehicleTier,
    handleBuyHomeUpgrade,
    handleToggleInsurance,
    handlePayFines,
    handleMeleeAttack,
  };
}
