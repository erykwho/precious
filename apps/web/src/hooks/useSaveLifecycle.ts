import { type Dispatch, type MutableRefObject, type SetStateAction, useCallback } from 'react';
import type { GameEngine } from '@precious/core';
import type { LocalStorageAdapter } from '../storage/localStorageAdapter';
import { type MonotonicSaveQueue, decidePersistAction } from '../storage/saveGuard';

export interface UseSaveLifecycleParams {
  engineRef: MutableRefObject<GameEngine | null>;
  menuOpenRef: MutableRefObject<boolean>;
  hasPersistedSaveRef: MutableRefObject<boolean>;
  saveQueueRef: MutableRefObject<MonotonicSaveQueue>;
  cancelIdleAutosaveRef: MutableRefObject<(() => void) | null>;
  storage: LocalStorageAdapter;
  setHasPersistedSave: Dispatch<SetStateAction<boolean>>;
}

export function useSaveLifecycle({
  engineRef,
  menuOpenRef,
  hasPersistedSaveRef,
  saveQueueRef,
  cancelIdleAutosaveRef,
  storage,
  setHasPersistedSave,
}: UseSaveLifecycleParams) {
  const enqueueSave = useCallback(
    (engine: GameEngine, gen = saveQueueRef.current.getGeneration()) => {
      const serialized = engine.serialize();
      void saveQueueRef.current.enqueue(gen, () => storage.saveCurrentLife(serialized));
    },
    [saveQueueRef, storage],
  );

  const enqueueClear = useCallback(() => {
    const gen = saveQueueRef.current.advanceGeneration();
    void saveQueueRef.current.enqueue(gen, () => storage.clearCurrentLife());
  }, [saveQueueRef, storage]);

  const cancelPendingIdleAutosave = useCallback(() => {
    if (cancelIdleAutosaveRef.current) {
      cancelIdleAutosaveRef.current();
      cancelIdleAutosaveRef.current = null;
    }
  }, [cancelIdleAutosaveRef]);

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
  }, [
    cancelPendingIdleAutosave,
    engineRef,
    enqueueClear,
    enqueueSave,
    hasPersistedSaveRef,
    menuOpenRef,
    setHasPersistedSave,
  ]);

  return {
    enqueueSave,
    enqueueClear,
    cancelPendingIdleAutosave,
    persistEngine,
  };
}
