import { Suspense, lazy } from 'react';
import type {
  CareerTrackId,
  DevNeedKey,
  FoodItemId,
  GameSnapshot,
  HomeUpgradeId,
  LifeSummary,
  VehicleTierId,
  WeatherKind,
} from '@precious/core';
import type {
  AudioChannel,
  AudioVolumes,
  GraphicsQuality,
  TouchControlsMode,
} from '../storage/uiPrefsStorage';
import {
  ActivityTransitionOverlay,
  type ActivityTransitionView,
} from './ActivityTransitionOverlay';
import type { CareerHubTab } from './CareerHubModal';
import { DeathModal } from './DeathModal';
import { DialogueModal } from './DialogueModal';
import { EventModal } from './EventModal';
import { FoodShopModal } from './FoodShopModal';
import { InventoryModal } from './InventoryModal';
import { NoticeBoardModal } from './NoticeBoardModal';

const CareerHubModal = lazy(() =>
  import('./CareerHubModal').then((m) => ({ default: m.CareerHubModal })),
);
const ChangelogModal = lazy(() =>
  import('./ChangelogModal').then((m) => ({ default: m.ChangelogModal })),
);
const MemorialModal = lazy(() =>
  import('./MemorialModal').then((m) => ({ default: m.MemorialModal })),
);
const MilestonesModal = lazy(() =>
  import('./MilestonesModal').then((m) => ({ default: m.MilestonesModal })),
);
const RelationshipsModal = lazy(() =>
  import('./RelationshipsModal').then((m) => ({ default: m.RelationshipsModal })),
);
const SettingsModal = lazy(() =>
  import('./SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const WorldMapModal = lazy(() =>
  import('./WorldMapModal').then((m) => ({ default: m.WorldMapModal })),
);

export interface GameplayModalLayerProps {
  menuOpen: boolean;
  snapshot: GameSnapshot | null;
  memorial: LifeSummary[];
  careerHubOpen: boolean;
  careerHubTab: CareerHubTab;
  settingsOpen: boolean;
  inventoryOpen: boolean;
  relationshipsOpen: boolean;
  milestonesOpen: boolean;
  memorialOpen: boolean;
  changelogOpen: boolean;
  worldMapOpen: boolean;
  confirmNewLifeOpen: boolean;
  activityTransition: ActivityTransitionView | null;
  minimapVisible: boolean;
  showLogs: boolean;
  touchControlsMode: TouchControlsMode;
  graphicsQuality: GraphicsQuality;
  soundEnabled: boolean;
  audioVolumes: AudioVolumes;
  devMode: boolean;
  canInstallPwa: boolean;
  updatingApp: boolean;
  onPlayUiClose: () => void;
  onPlayUiOpen: () => void;
  onPlayPageTurn: () => void;
  onCloseCareerHub: () => void;
  onSelectCareerTrack: (trackId: CareerTrackId) => void;
  onAcceptDelivery: (contractId: string) => void;
  onCancelDelivery: () => void;
  onBuyVehicleTier: (tierId: VehicleTierId) => void;
  onBuyHomeUpgrade: (upgradeId: HomeUpgradeId) => void;
  onToggleInsurance: () => void;
  onPayFines: () => void;
  onToggleMinimap: () => void;
  onToggleLogs: () => void;
  onChangeTouchControlsMode: (mode: TouchControlsMode) => void;
  onChangeGraphicsQuality: (quality: GraphicsQuality) => void;
  onToggleSound: () => void;
  onChangeAudioVolume: (channel: AudioChannel, value: number) => void;
  onToggleDevMode: () => void;
  onDevAddMoney: (amount: number) => void;
  onDevSetNeed: (need: DevNeedKey, value: number) => void;
  onDevSetInfiniteFuel: (enabled: boolean) => void;
  onDevSetCarHealth: (value: number) => void;
  onDevSetVehicleTier: (tierId: VehicleTierId) => void;
  onDevSetTimeOfDay: (hour: number, minute?: number) => void;
  onDevAdvanceHour: (hours?: number) => void;
  onDevSetWeather: (kind: WeatherKind, intensity?: number) => void;
  onDevTeleport: (
    target: 'home_interior' | 'home_outside' | 'vila_aurora' | 'porto_sol' | 'serra_verde' | 'car',
  ) => void;
  onOpenWorldMap: () => void;
  onOpenRelationships: () => void;
  onOpenMilestones: () => void;
  onOpenMemorial: () => void;
  onOpenChangelog: () => void;
  onReturnToMenu?: () => void;
  onRequestNewLife: () => void;
  onForceUpdate: () => void;
  onInstallPwa: () => void;
  onCloseSettings: () => void;
  onResolveEvent: (choiceId: string) => void;
  onSelectDialogueOption: (optionId: string) => void;
  onCloseDialogue: () => void;
  onBuyFood: (itemId: FoodItemId) => void;
  onTakeFromFridge: (itemId: FoodItemId) => void;
  onTakeFromCarTrunk: (itemId: FoodItemId) => void;
  onStoreInCarTrunk: (itemId: FoodItemId) => void;
  onCloseFoodMenu: () => void;
  onCloseNotice: () => void;
  onConsumeItem: (itemId: FoodItemId) => void;
  onCloseInventory: () => void;
  onCloseRelationships: () => void;
  onCloseMilestones: () => void;
  onStartNewLife: () => void;
  onCloseMemorial: () => void;
  onCloseChangelog: () => void;
  onCloseWorldMap: () => void;
  onCancelConfirmNewLife: () => void;
  onConfirmNewLife: () => void;
  onDismissActivityTransition: () => void;
}

export function GameplayModalLayer(props: GameplayModalLayerProps) {
  const { menuOpen, snapshot, memorial } = props;

  return (
    <>
      <Suspense fallback={null}>
        {props.careerHubOpen && snapshot && (
          <CareerHubModal
            snapshot={snapshot}
            initialTab={props.careerHubTab}
            onClose={() => {
              props.onPlayUiClose();
              props.onCloseCareerHub();
            }}
            onSelectCareerTrack={props.onSelectCareerTrack}
            onAcceptDelivery={props.onAcceptDelivery}
            onCancelDelivery={props.onCancelDelivery}
            onBuyVehicleTier={props.onBuyVehicleTier}
            onBuyHomeUpgrade={props.onBuyHomeUpgrade}
            onToggleInsurance={props.onToggleInsurance}
            onPayFines={props.onPayFines}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {props.settingsOpen && (
          <SettingsModal
            minimapVisible={props.minimapVisible}
            showLogs={props.showLogs}
            touchControlsMode={props.touchControlsMode}
            graphicsQuality={props.graphicsQuality}
            soundEnabled={props.soundEnabled}
            audioVolumes={props.audioVolumes}
            devMode={props.devMode}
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
            canInstallPwa={props.canInstallPwa}
            updatingApp={props.updatingApp}
            onToggleMinimap={props.onToggleMinimap}
            onToggleLogs={props.onToggleLogs}
            onChangeTouchControlsMode={props.onChangeTouchControlsMode}
            onChangeGraphicsQuality={props.onChangeGraphicsQuality}
            onToggleSound={props.onToggleSound}
            onChangeAudioVolume={props.onChangeAudioVolume}
            onToggleDevMode={props.onToggleDevMode}
            onDevAddMoney={props.onDevAddMoney}
            onDevSetNeed={props.onDevSetNeed}
            onDevSetInfiniteFuel={props.onDevSetInfiniteFuel}
            onDevSetCarHealth={props.onDevSetCarHealth}
            onDevSetVehicleTier={props.onDevSetVehicleTier}
            onDevSetTimeOfDay={props.onDevSetTimeOfDay}
            onDevAdvanceHour={props.onDevAdvanceHour}
            onDevSetWeather={props.onDevSetWeather}
            onDevTeleport={props.onDevTeleport}
            onOpenWorldMap={props.onOpenWorldMap}
            onOpenRelationships={props.onOpenRelationships}
            onOpenMilestones={props.onOpenMilestones}
            onOpenMemorial={() => {
              props.onPlayPageTurn();
              props.onOpenMemorial();
            }}
            onOpenChangelog={() => {
              props.onPlayPageTurn();
              props.onOpenChangelog();
            }}
            onReturnToMenu={props.onReturnToMenu}
            onRequestNewLife={() => {
              props.onPlayUiOpen();
              props.onRequestNewLife();
            }}
            onForceUpdate={props.onForceUpdate}
            onInstallPwa={props.onInstallPwa}
            onClose={() => {
              props.onPlayUiClose();
              props.onCloseSettings();
            }}
          />
        )}
      </Suspense>

      {!menuOpen && snapshot?.status === 'alive' && snapshot.activeEvent && (
        <EventModal event={snapshot.activeEvent} onSelectChoice={props.onResolveEvent} />
      )}

      {!menuOpen &&
        snapshot?.status === 'alive' &&
        !snapshot.activeEvent &&
        snapshot.activeDialogue && (
          <DialogueModal
            dialogue={snapshot.activeDialogue}
            onSelectOption={props.onSelectDialogueOption}
            onClose={props.onCloseDialogue}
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
            onBuy={props.onBuyFood}
            onTakeFromFridge={props.onTakeFromFridge}
            onTakeFromCarTrunk={props.onTakeFromCarTrunk}
            onStoreInCarTrunk={props.onStoreInCarTrunk}
            onClose={props.onCloseFoodMenu}
          />
        )}

      {!menuOpen &&
        snapshot?.status === 'alive' &&
        !snapshot.activeEvent &&
        !snapshot.activeDialogue &&
        !snapshot.activeMenu &&
        snapshot.activeNotice && (
          <NoticeBoardModal notice={snapshot.activeNotice} onClose={props.onCloseNotice} />
        )}

      {props.inventoryOpen && snapshot?.status === 'alive' && (
        <InventoryModal
          inventory={snapshot.inventory}
          equippedWeaponId={snapshot.player.equippedWeaponId}
          onConsume={props.onConsumeItem}
          onClose={() => {
            props.onPlayUiClose();
            props.onCloseInventory();
          }}
        />
      )}

      <Suspense fallback={null}>
        {props.relationshipsOpen && snapshot && (
          <RelationshipsModal
            relationships={snapshot.relationships}
            onClose={() => {
              props.onPlayUiClose();
              props.onCloseRelationships();
            }}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {props.milestonesOpen && snapshot && (
          <MilestonesModal
            milestones={snapshot.milestones}
            onClose={() => {
              props.onPlayUiClose();
              props.onCloseMilestones();
            }}
          />
        )}
      </Suspense>

      {!menuOpen && snapshot?.status === 'dead' && snapshot.summary && (
        <DeathModal summary={snapshot.summary} onStartNewLife={props.onStartNewLife} />
      )}

      <Suspense fallback={null}>
        {props.memorialOpen && (
          <MemorialModal
            entries={memorial}
            onClose={() => {
              props.onPlayUiClose();
              props.onCloseMemorial();
            }}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {props.changelogOpen && (
          <ChangelogModal
            onClose={() => {
              props.onPlayUiClose();
              props.onCloseChangelog();
            }}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {props.worldMapOpen && snapshot && (
          <WorldMapModal
            snapshot={snapshot}
            onClose={() => {
              props.onPlayUiClose();
              props.onCloseWorldMap();
            }}
          />
        )}
      </Suspense>

      {props.confirmNewLifeOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar Nova Vida"
          onClick={() => {
            props.onPlayUiClose();
            props.onCancelConfirmNewLife();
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
                  props.onPlayUiClose();
                  props.onCancelConfirmNewLife();
                }}
              >
                Cancelar
              </button>
              <button type="button" className="primary-btn" onClick={props.onConfirmNewLife}>
                Nova Vida
              </button>
            </div>
          </div>
        </div>
      )}

      {props.activityTransition && (
        <ActivityTransitionOverlay
          transition={props.activityTransition}
          onDismiss={props.onDismissActivityTransition}
        />
      )}
    </>
  );
}
