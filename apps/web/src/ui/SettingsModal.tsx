import {
  DEV_TELEPORT_LABELS,
  DEV_TELEPORT_TARGETS,
  DevNeedKey,
  DevTeleportTarget,
  GameClock,
  Needs,
  VEHICLE_TIERS,
  VehicleTierId,
  WEATHER_KINDS,
  WEATHER_LABELS,
  WeatherKind,
  WeatherState,
  formatClockTime,
} from '@precious/core';
import { APP_VERSION } from '../changelog/changelogData';
import {
  AudioChannel,
  AudioVolumes,
  GRAPHICS_QUALITY_OPTIONS,
  GraphicsQuality,
  TouchControlsMode,
} from '../storage/uiPrefsStorage';
import type { ReactNode } from 'react';
import {
  IconBolt,
  IconCar,
  IconChevronRight,
  IconClock,
  IconCloudSun,
  IconCoin,
  IconCompass,
  IconDownload,
  IconFlask,
  IconFuel,
  IconGamepad,
  IconHeart,
  IconHome,
  IconMap,
  IconMessage,
  IconMonument,
  IconPin,
  IconRotateCw,
  IconScroll,
  IconSettings,
  IconSparkles,
  IconTrophy,
  IconUsers,
  IconUtensils,
  IconVolume,
  IconWrench,
  IconX,
} from './icons';

interface SettingsModalProps {
  minimapVisible: boolean;
  showLogs: boolean;
  touchControlsMode?: TouchControlsMode;
  graphicsQuality?: GraphicsQuality;
  soundEnabled?: boolean;
  audioVolumes?: AudioVolumes;
  devMode: boolean;
  devInfiniteFuel: boolean;
  carHealth: number;
  vehicleTierId?: VehicleTierId;
  clock?: GameClock | null;
  weather?: WeatherState | null;
  needs: Needs | null;
  isAlive: boolean;
  relationshipsCount: number;
  memorialCount: number;
  milestonesUnlocked?: number;
  milestonesTotal?: number;
  canInstallPwa: boolean;
  updatingApp: boolean;
  onToggleMinimap: () => void;
  onToggleLogs: () => void;
  onChangeTouchControlsMode?: (mode: TouchControlsMode) => void;
  onChangeGraphicsQuality?: (quality: GraphicsQuality) => void;
  onToggleSound?: () => void;
  onChangeAudioVolume?: (channel: AudioChannel, value: number) => void;
  onToggleDevMode: () => void;
  onDevAddMoney: (amount: number) => void;
  onDevSetNeed: (need: DevNeedKey, value: number) => void;
  onDevSetInfiniteFuel: (enabled: boolean) => void;
  onDevSetCarHealth: (value: number) => void;
  onDevSetVehicleTier?: (tierId: VehicleTierId) => void;
  onDevSetTimeOfDay?: (hour: number, minute?: number) => void;
  onDevAdvanceHour?: (hours?: number) => void;
  onDevSetWeather?: (kind: WeatherKind, intensity?: number) => void;
  onDevTeleport?: (target: DevTeleportTarget) => void;
  onOpenWorldMap: () => void;
  onOpenRelationships: () => void;
  onOpenMilestones?: () => void;
  onOpenMemorial: () => void;
  onOpenChangelog: () => void;
  onReturnToMenu?: () => void;
  onRequestNewLife: () => void;
  onForceUpdate: () => void;
  onInstallPwa: () => void;
  onClose: () => void;
}

const GRAPHICS_QUALITY_META: Record<
  GraphicsQuality,
  { label: string; hint: string }
> = {
  low: { label: 'Baixa', hint: 'Sem bloom · máximo FPS' },
  medium: { label: 'Média', hint: 'Bloom leve · equilibrado' },
  high: { label: 'Alta', hint: 'Bloom completo · nítido' },
};

const AUDIO_CHANNEL_SPECS: ReadonlyArray<{ key: AudioChannel; label: string }> = [
  { key: 'master', label: 'Geral (Master)' },
  { key: 'ambience', label: 'Ambiente & Clima' },
  { key: 'sfx', label: 'Efeitos & Passos' },
  { key: 'ui', label: 'Interface (UI)' },
];

const DEV_NEED_SPECS: ReadonlyArray<{ key: DevNeedKey; icon: ReactNode; label: string }> = [
  { key: 'health', icon: <IconHeart size={14} />, label: 'Saúde' },
  { key: 'energy', icon: <IconBolt size={14} />, label: 'Energia' },
  { key: 'hunger', icon: <IconUtensils size={14} />, label: 'Fome' },
];

const DEV_NEED_PRESETS: ReadonlyArray<number> = [0, 25, 50, 100];

const DEV_MONEY_PACKS: ReadonlyArray<{ label: string; amount: number }> = [
  { label: '+$10k', amount: 10_000 },
  { label: '+$100k', amount: 100_000 },
  { label: '+$1M', amount: 1_000_000 },
];

const DEV_TIME_PRESETS: ReadonlyArray<{ label: string; hour: number; minute: number }> = [
  { label: '06:00', hour: 6, minute: 0 },
  { label: '12:00', hour: 12, minute: 0 },
  { label: '17:30', hour: 17, minute: 30 },
  { label: '23:15', hour: 23, minute: 15 },
];

export function SettingsModal({
  minimapVisible,
  showLogs,
  touchControlsMode = 'auto',
  graphicsQuality = 'high',
  soundEnabled = true,
  audioVolumes,
  devMode,
  devInfiniteFuel,
  carHealth,
  vehicleTierId,
  clock,
  weather,
  needs,
  isAlive,
  relationshipsCount,
  memorialCount,
  milestonesUnlocked = 0,
  milestonesTotal = 0,
  canInstallPwa,
  updatingApp,
  onToggleMinimap,
  onToggleLogs,
  onChangeTouchControlsMode,
  onChangeGraphicsQuality,
  onToggleSound,
  onChangeAudioVolume,
  onToggleDevMode,
  onDevAddMoney,
  onDevSetNeed,
  onDevSetInfiniteFuel,
  onDevSetCarHealth,
  onDevSetVehicleTier,
  onDevSetTimeOfDay,
  onDevAdvanceHour,
  onDevSetWeather,
  onDevTeleport,
  onOpenWorldMap,
  onOpenRelationships,
  onOpenMilestones,
  onOpenMemorial,
  onOpenChangelog,
  onReturnToMenu,
  onRequestNewLife,
  onForceUpdate,
  onInstallPwa,
  onClose,
}: SettingsModalProps) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Configurações"
      onClick={onClose}
    >
      <div className="modal-card settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <h2 className="ui-heading-inline">
            <IconSettings size={19} />
            <span>Configurações</span>
          </h2>
          <button
            type="button"
            className="icon-btn small-icon"
            onClick={onClose}
            aria-label="Fechar configurações"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="settings-section">
          <div className="settings-section-title">Interface &amp; Áudio</div>
          <button type="button" className="settings-row" onClick={onToggleMinimap}>
            <span className="settings-row-label">
              <IconPin size={16} />
              <span>Mini Mapa</span>
            </span>
            <span className={`settings-pill ${minimapVisible ? 'on' : 'off'}`}>
              {minimapVisible ? 'Visível' : 'Oculto'}
            </span>
          </button>
          <button type="button" className="settings-row" onClick={onToggleLogs}>
            <span className="settings-row-label">
              <IconMessage size={16} />
              <span>Avisos na tela</span>
            </span>
            <span className={`settings-pill ${showLogs ? 'on' : 'off'}`}>
              {showLogs ? 'Visível' : 'Oculto'}
            </span>
          </button>
          {onChangeTouchControlsMode && (
            <div className="settings-row settings-row-static">
              <span className="settings-row-label">
                <IconGamepad size={16} />
                <span>Controles táteis</span>
              </span>
              <div className="settings-mode-group" role="group" aria-label="Modo de controles táteis">
                {(['auto', 'always', 'off'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`settings-mode-btn ${touchControlsMode === m ? 'active' : ''}`}
                    onClick={() => onChangeTouchControlsMode(m)}
                  >
                    {m === 'auto' ? 'Auto' : m === 'always' ? 'Sempre' : 'Oculto'}
                  </button>
                ))}
              </div>
            </div>
          )}
          {onChangeGraphicsQuality && (
            <div className="settings-row settings-row-static settings-row-quality">
              <div className="settings-quality-label">
                <span className="settings-row-label">
                  <IconSparkles size={16} />
                  <span>Qualidade Gráfica</span>
                </span>
                <small className="settings-quality-hint">
                  {GRAPHICS_QUALITY_META[graphicsQuality].hint}
                </small>
              </div>
              <div
                className="settings-quality-group"
                role="group"
                aria-label="Qualidade Gráfica e Bloom"
              >
                {GRAPHICS_QUALITY_OPTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    aria-pressed={graphicsQuality === q}
                    className={`settings-quality-btn ${graphicsQuality === q ? 'active' : ''}`}
                    onClick={() => onChangeGraphicsQuality(q)}
                  >
                    {GRAPHICS_QUALITY_META[q].label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {onToggleSound && (
            <button type="button" className="settings-row" onClick={onToggleSound}>
              <span className="settings-row-label">
                <IconVolume size={16} />
                <span>Áudio Ambiente &amp; Efeitos</span>
              </span>
              <span className={`settings-pill ${soundEnabled ? 'on' : 'off'}`}>
                {soundEnabled ? 'Ativo' : 'Mudo'}
              </span>
            </button>
          )}
          {soundEnabled && audioVolumes && onChangeAudioVolume && (
            <div className="audio-mixer-panel">
              {AUDIO_CHANNEL_SPECS.map((ch) => {
                const pct = Math.round(audioVolumes[ch.key] * 100);
                return (
                  <label key={ch.key} className="audio-slider-row">
                    <div className="audio-slider-top">
                      <span>{ch.label}</span>
                      <span className="audio-slider-pct">{pct}%</span>
                    </div>
                    <input
                      type="range"
                      className="dev-slider"
                      min={0}
                      max={100}
                      step={5}
                      value={pct}
                      aria-label={`Volume ${ch.label}`}
                      onChange={(e) => onChangeAudioVolume(ch.key, Number(e.target.value) / 100)}
                    />
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div className="settings-section">
          <div className="settings-section-title">Mundo &amp; Vida</div>
          <button
            type="button"
            className="settings-row"
            onClick={() => {
              onClose();
              onOpenWorldMap();
            }}
          >
            <span className="settings-row-label">
              <IconMap size={16} />
              <span>Mapa das 3 Cidades</span>
            </span>
            <span className="settings-chevron">
              <IconChevronRight size={16} />
            </span>
          </button>
          <button
            type="button"
            className="settings-row"
            onClick={() => {
              onClose();
              onOpenRelationships();
            }}
          >
            <span className="settings-row-label">
              <IconUsers size={16} />
              <span>Relações</span>
            </span>
            <span className="settings-meta">
              {relationshipsCount > 0 && <span>{relationshipsCount}</span>}
              <IconChevronRight size={16} />
            </span>
          </button>
          {onOpenMilestones && (
            <button
              type="button"
              className="settings-row"
              onClick={() => {
                onClose();
                onOpenMilestones();
              }}
            >
              <span className="settings-row-label">
                <IconTrophy size={16} />
                <span>Marcos de Vida</span>
              </span>
              <span className="settings-meta">
                {milestonesTotal > 0 && (
                  <span>
                    {milestonesUnlocked}/{milestonesTotal}
                  </span>
                )}
                <IconChevronRight size={16} />
              </span>
            </button>
          )}
          <button
            type="button"
            className="settings-row"
            onClick={() => {
              onClose();
              onOpenMemorial();
            }}
          >
            <span className="settings-row-label">
              <IconMonument size={16} />
              <span>Memorial de Vidas</span>
            </span>
            <span className="settings-meta">
              {memorialCount > 0 && <span>{memorialCount}</span>}
              <IconChevronRight size={16} />
            </span>
          </button>
          {onReturnToMenu && (
            <button
              type="button"
              className="settings-row"
              onClick={() => {
                onClose();
                onReturnToMenu();
              }}
            >
              <span className="settings-row-label">
                <IconHome size={16} />
                <span>Menu Principal</span>
              </span>
              <span className="settings-chevron">
                <IconChevronRight size={16} />
              </span>
            </button>
          )}
          <button
            type="button"
            className="settings-row settings-row-danger"
            onClick={() => {
              onClose();
              onRequestNewLife();
            }}
          >
            <span className="settings-row-label">
              <IconSparkles size={16} />
              <span>Iniciar Nova Vida</span>
            </span>
            <span className="settings-chevron">
              <IconChevronRight size={16} />
            </span>
          </button>
        </div>

        <div className="settings-section">
          <div className="settings-section-title">Desenvolvedor</div>
          <button type="button" className="settings-row" onClick={onToggleDevMode}>
            <span className="settings-row-label">
              <IconWrench size={16} />
              <span>Modo Dev</span>
            </span>
            <span className={`settings-pill ${devMode ? 'on' : 'off'}`}>
              {devMode ? 'Ativo' : 'Inativo'}
            </span>
          </button>

          {devMode && needs && (
            <div className="dev-panel">
              <div className="dev-subsection">
                <div className="dev-sub-header">
                  <span className="settings-row-label">
                    <IconCoin size={14} />
                    <span>Dinheiro</span>
                  </span>
                  <strong className="dev-money-val">
                    ${Math.round(needs.money).toLocaleString('pt-BR')}
                  </strong>
                </div>
                <div className="dev-chip-row">
                  {DEV_MONEY_PACKS.map((pack) => (
                    <button
                      key={pack.amount}
                      type="button"
                      className="dev-chip-btn dev-chip-money"
                      disabled={!isAlive}
                      onClick={() => onDevAddMoney(pack.amount)}
                    >
                      {pack.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="dev-subsection">
                <button
                  type="button"
                  className="settings-row"
                  disabled={!isAlive}
                  onClick={() => onDevSetInfiniteFuel(!devInfiniteFuel)}
                >
                  <span className="settings-row-label">
                    <IconFuel size={15} />
                    <span>Combustível Infinito</span>
                  </span>
                  <span className={`settings-pill ${devInfiniteFuel ? 'on' : 'off'}`}>
                    {devInfiniteFuel ? 'Ativo' : 'Inativo'}
                  </span>
                </button>
                <div className="dev-need-card" style={{ marginTop: 8 }}>
                  <div className="dev-need-top">
                    <span className="settings-row-label">
                      <IconCar size={14} />
                      <span>Saúde do Carro</span>
                    </span>
                    <span className="dev-need-pct">{Math.round(carHealth)}%</span>
                  </div>
                  <input
                    type="range"
                    className="dev-slider"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round(carHealth)}
                    disabled={!isAlive}
                    aria-label="Ajustar Saúde do Carro"
                    onChange={(e) => onDevSetCarHealth(Number(e.target.value))}
                  />
                  <div className="dev-chip-row">
                    {DEV_NEED_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={`dev-chip-btn ${Math.round(carHealth) === preset ? 'active' : ''}`}
                        disabled={!isAlive}
                        onClick={() => onDevSetCarHealth(preset)}
                      >
                        {preset}%
                      </button>
                    ))}
                  </div>
                </div>
                {onDevSetVehicleTier && (
                  <div className="dev-need-card" style={{ marginTop: 8 }}>
                    <div className="dev-need-top">
                      <span className="settings-row-label">
                        <IconCar size={14} />
                        <span>Categoria do Veículo (QA)</span>
                      </span>
                    </div>
                    <div className="dev-chip-grid-2">
                      {VEHICLE_TIERS.map((tier) => (
                        <button
                          key={tier.id}
                          type="button"
                          className={`dev-chip-btn ${vehicleTierId === tier.id ? 'active' : ''}`}
                          disabled={!isAlive}
                          onClick={() => onDevSetVehicleTier(tier.id)}
                        >
                          {tier.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="dev-subsection">
                <div className="dev-sub-header">
                  <span className="settings-row-label">
                    <IconFlask size={14} />
                    <span>Estados do Personagem</span>
                  </span>
                  <button
                    type="button"
                    className="dev-restore-btn"
                    disabled={!isAlive}
                    onClick={() => {
                      onDevSetNeed('health', 100);
                      onDevSetNeed('energy', 100);
                      onDevSetNeed('hunger', 100);
                    }}
                  >
                    Restaurar 100%
                  </button>
                </div>

                {DEV_NEED_SPECS.map((spec) => {
                  const value = Math.round(needs[spec.key]);
                  return (
                    <div key={spec.key} className="dev-need-card">
                      <div className="dev-need-top">
                        <span className="settings-row-label">
                          {spec.icon}
                          <span>{spec.label}</span>
                        </span>
                        <span className="dev-need-pct">{value}%</span>
                      </div>
                      <input
                        type="range"
                        className="dev-slider"
                        min={0}
                        max={100}
                        step={1}
                        value={value}
                        disabled={!isAlive}
                        aria-label={`Ajustar ${spec.label}`}
                        onChange={(e) => onDevSetNeed(spec.key, Number(e.target.value))}
                      />
                      <div className="dev-chip-row">
                        {DEV_NEED_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            className={`dev-chip-btn ${value === preset ? 'active' : ''}`}
                            disabled={!isAlive}
                            onClick={() => onDevSetNeed(spec.key, preset)}
                          >
                            {preset}%
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {(onDevSetTimeOfDay || onDevAdvanceHour) && (
                <div className="dev-subsection">
                  <div className="dev-sub-header">
                    <span className="settings-row-label">
                      <IconClock size={14} />
                      <span>Horário (QA)</span>
                    </span>
                    {clock && (
                      <strong className="dev-meta-val">
                        D{clock.day} · {formatClockTime(clock)}
                      </strong>
                    )}
                  </div>
                  <div className="dev-chip-row-wrap">
                    {onDevSetTimeOfDay &&
                      DEV_TIME_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          className={`dev-chip-btn ${clock?.hour === preset.hour && clock?.minute === preset.minute ? 'active' : ''}`}
                          disabled={!isAlive}
                          onClick={() => onDevSetTimeOfDay(preset.hour, preset.minute)}
                        >
                          {preset.label}
                        </button>
                      ))}
                    {onDevAdvanceHour && (
                      <button
                        type="button"
                        className="dev-chip-btn"
                        disabled={!isAlive}
                        onClick={() => onDevAdvanceHour(1)}
                      >
                        +1h
                      </button>
                    )}
                  </div>
                </div>
              )}

              {onDevSetWeather && (
                <div className="dev-subsection">
                  <div className="dev-sub-header">
                    <span className="settings-row-label">
                      <IconCloudSun size={14} />
                      <span>Clima (QA)</span>
                    </span>
                    {weather && (
                      <strong className="dev-meta-val">
                        {WEATHER_LABELS[weather.kind]} ({Math.round(weather.intensity * 100)}%)
                      </strong>
                    )}
                  </div>
                  <div className="dev-chip-grid-2">
                    {WEATHER_KINDS.map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        className={`dev-chip-btn ${weather?.kind === kind ? 'active' : ''}`}
                        disabled={!isAlive}
                        onClick={() => onDevSetWeather(kind)}
                      >
                        {WEATHER_LABELS[kind]}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {onDevTeleport && (
                <div className="dev-subsection">
                  <div className="dev-sub-header">
                    <span className="settings-row-label">
                      <IconCompass size={14} />
                      <span>Teleporte Seguro (QA)</span>
                    </span>
                  </div>
                  <div className="dev-chip-grid-2">
                    {DEV_TELEPORT_TARGETS.map((target) => (
                      <button
                        key={target}
                        type="button"
                        className="dev-chip-btn"
                        disabled={!isAlive}
                        onClick={() => onDevTeleport(target)}
                      >
                        {DEV_TELEPORT_LABELS[target]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="settings-section">
          <div className="settings-section-title">Sistema</div>
          <button
            type="button"
            className="settings-row"
            onClick={() => {
              onClose();
              onOpenChangelog();
            }}
          >
            <span className="settings-row-label">
              <IconScroll size={16} />
              <span>Histórico &amp; Versão</span>
            </span>
            <span className="settings-meta">
              <span>v{APP_VERSION}</span>
              <IconChevronRight size={16} />
            </span>
          </button>
          <button
            type="button"
            className="settings-row"
            onClick={onForceUpdate}
            disabled={updatingApp}
          >
            <span className="settings-row-label">
              <IconRotateCw size={16} />
              <span>{updatingApp ? 'Atualizando...' : 'Forçar Atualização'}</span>
            </span>
            <span className="settings-chevron">
              <IconChevronRight size={16} />
            </span>
          </button>
          {canInstallPwa && (
            <button
              type="button"
              className="settings-row settings-row-accent"
              onClick={() => {
                onClose();
                onInstallPwa();
              }}
            >
              <span className="settings-row-label">
                <IconDownload size={16} />
                <span>Instalar Aplicativo</span>
              </span>
              <span className="settings-chevron">
                <IconChevronRight size={16} />
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
