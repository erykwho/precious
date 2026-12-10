import { useCallback, useEffect, useRef, useState } from 'react';
import { FoodItemId, GameEngine, GameSnapshot, GameSpeed, LifeSummary } from '@precious/core';
import { IsometricRenderer } from './engine/IsometricRenderer';
import { forceAppUpdate } from './pwa/forceUpdate';
import { usePwaInstall } from './pwa/usePwaInstall';
import { LocalStorageAdapter } from './storage/localStorageAdapter';
import { ChangelogModal } from './ui/ChangelogModal';
import { ContextActionBar } from './ui/ContextActionBar';
import { DeathModal } from './ui/DeathModal';
import { DialogueModal } from './ui/DialogueModal';
import { EventModal } from './ui/EventModal';
import { FoodShopModal } from './ui/FoodShopModal';
import { Hud } from './ui/Hud';
import { InventoryModal } from './ui/InventoryModal';
import { MemorialModal } from './ui/MemorialModal';
import { NoticeBoardModal } from './ui/NoticeBoardModal';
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
  const [memorialOpen, setMemorialOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [worldMapOpen, setWorldMapOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmNewLifeOpen, setConfirmNewLifeOpen] = useState(false);
  const [mapNavMode, setMapNavMode] = useState(false);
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

  const persistEngine = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) {
      return;
    }
    void storage.saveCurrentLife(engine.serialize());
  }, []);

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
    void storage.saveCurrentLife(fresh.serialize());
  }, []);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) {
      return;
    }

    let cancelled = false;
    let rafId = 0;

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

      const loop = (now: number) => {
        if (cancelled) {
          return;
        }
        const dt = Math.min((now - lastTime) / 1000, 0.25);
        lastTime = now;

        const currentEngine = engineRef.current;
        if (currentEngine) {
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

  const anyModalOpen =
    settingsOpen ||
    inventoryOpen ||
    memorialOpen ||
    changelogOpen ||
    worldMapOpen ||
    confirmNewLifeOpen ||
    Boolean(snapshot?.activeEvent) ||
    Boolean(snapshot?.activeDialogue) ||
    Boolean(snapshot?.activeMenu) ||
    Boolean(snapshot?.activeNotice);

  return (
    <div className="game-viewport">
      <div ref={canvasHostRef} className="canvas-host" />

      {snapshot && (
        <Hud
          snapshot={snapshot}
          minimapVisible={minimapVisible}
          showLogs={showLogs}
          mapNavMode={mapNavMode}
          onToggleMinimap={handleToggleMinimap}
          onSetSpeed={handleSetSpeed}
          onCancelAction={handleCancelAction}
          onToggleCar={handleToggleCar}
          onToggleMapNavMode={handleToggleMapNavMode}
          onZoomIn={() => rendererRef.current?.zoomIn()}
          onZoomOut={() => rendererRef.current?.zoomOut()}
          onRecenter={handleRecenter}
          onOpenWorldMap={() => setWorldMapOpen(true)}
          onOpenInventory={() => setInventoryOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {snapshot &&
        snapshot.status === 'alive' &&
        !mapNavMode &&
        !anyModalOpen &&
        snapshot.nearbyInteractions.length > 0 && (
          <ContextActionBar
            interactions={snapshot.nearbyInteractions}
            onExecute={handleExecuteInteraction}
          />
        )}

      {settingsOpen && (
        <SettingsModal
          minimapVisible={minimapVisible}
          showLogs={showLogs}
          memorialCount={memorial.length}
          canInstallPwa={canInstall}
          updatingApp={updatingApp}
          onToggleMinimap={handleToggleMinimap}
          onToggleLogs={handleToggleLogs}
          onOpenWorldMap={() => setWorldMapOpen(true)}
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
    </div>
  );
}
