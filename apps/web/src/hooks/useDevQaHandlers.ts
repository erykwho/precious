import { type Dispatch, type MutableRefObject, type SetStateAction, useCallback } from 'react';
import type {
  DevNeedKey,
  DevTeleportTarget,
  GameEngine,
  GameSnapshot,
  LifeSummary,
  VehicleTierId,
  WeatherKind,
} from '@precious/core';
import type { ProceduralSoundEngine } from '../audio/soundEngine';
import type { LocalStorageAdapter } from '../storage/localStorageAdapter';
import { saveUiPref } from '../storage/uiPrefsStorage';

export interface UseDevQaHandlersParams {
  engineRef: MutableRefObject<GameEngine | null>;
  activeEventRef: MutableRefObject<boolean>;
  recordedDeathSeedRef: MutableRefObject<string | null>;
  hasPersistedSaveRef: MutableRefObject<boolean>;
  soundEngineRef: MutableRefObject<ProceduralSoundEngine | null>;
  storage: LocalStorageAdapter;
  setDevMode: Dispatch<SetStateAction<boolean>>;
  setHasPersistedSave: Dispatch<SetStateAction<boolean>>;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setMemorial: Dispatch<SetStateAction<LifeSummary[]>>;
  publishSnapshot: (next: GameSnapshot) => void;
  persistEngine: () => void;
}

export function useDevQaHandlers({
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
}: UseDevQaHandlersParams) {
  const recordDeathIfNeeded = useCallback(
    (updated: GameSnapshot) => {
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
    },
    [hasPersistedSaveRef, recordedDeathSeedRef, setHasPersistedSave, setMemorial, setSettingsOpen, storage],
  );

  const handleToggleDevMode = useCallback(() => {
    soundEngineRef.current?.playUiClick();
    setDevMode((prev) => {
      const next = !prev;
      saveUiPref('devMode', next);
      return next;
    });
  }, [setDevMode, soundEngineRef]);

  const handleDevAddMoney = useCallback(
    (amount: number) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) return;
      if (engine.devAddMoney(amount)) {
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [activeEventRef, engineRef, persistEngine, publishSnapshot],
  );

  const handleDevSetInfiniteFuel = useCallback(
    (enabled: boolean) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) return;
      if (engine.devSetInfiniteFuel(enabled)) {
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [activeEventRef, engineRef, persistEngine, publishSnapshot],
  );

  const handleDevSetCarHealth = useCallback(
    (value: number) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) return;
      if (engine.devSetCarHealth(value)) {
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [activeEventRef, engineRef, persistEngine, publishSnapshot],
  );

  const handleDevSetVehicleTier = useCallback(
    (tierId: VehicleTierId) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) return;
      if (engine.devSetVehicleTier(tierId)) {
        soundEngineRef.current?.playUiClick();
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [activeEventRef, engineRef, persistEngine, publishSnapshot, soundEngineRef],
  );

  const handleDevSetTimeOfDay = useCallback(
    (hour: number, minute = 0) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) return;
      if (engine.devSetTimeOfDay(hour, minute)) {
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [activeEventRef, engineRef, persistEngine, publishSnapshot],
  );

  const handleDevAdvanceHour = useCallback(
    (hours = 1) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) return;
      if (engine.devAdvanceHour(hours)) {
        const updated = engine.getSnapshot();
        publishSnapshot(updated);
        persistEngine();
        recordDeathIfNeeded(updated);
      }
    },
    [activeEventRef, engineRef, persistEngine, publishSnapshot, recordDeathIfNeeded],
  );

  const handleDevSetWeather = useCallback(
    (kind: WeatherKind, intensity?: number) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) return;
      if (engine.devSetWeather(kind, intensity)) {
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [activeEventRef, engineRef, persistEngine, publishSnapshot],
  );

  const handleDevTeleport = useCallback(
    (target: DevTeleportTarget) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) return;
      if (engine.devTeleport(target)) {
        publishSnapshot(engine.getSnapshot());
        persistEngine();
      }
    },
    [activeEventRef, engineRef, persistEngine, publishSnapshot],
  );

  const handleDevSetNeed = useCallback(
    (need: DevNeedKey, value: number) => {
      const engine = engineRef.current;
      if (!engine || activeEventRef.current) return;
      if (engine.devSetNeed(need, value)) {
        const updated = engine.getSnapshot();
        publishSnapshot(updated);
        persistEngine();
        recordDeathIfNeeded(updated);
      }
    },
    [activeEventRef, engineRef, persistEngine, publishSnapshot, recordDeathIfNeeded],
  );

  return {
    handleToggleDevMode,
    handleDevAddMoney,
    handleDevSetInfiniteFuel,
    handleDevSetCarHealth,
    handleDevSetVehicleTier,
    handleDevSetTimeOfDay,
    handleDevAdvanceHour,
    handleDevSetWeather,
    handleDevTeleport,
    handleDevSetNeed,
  };
}
