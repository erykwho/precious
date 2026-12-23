import { useEffect, useRef, useState } from 'react';
import {
  CityId,
  CityRegion,
  FIXED_CITIES,
  GAME_SPEEDS,
  GameSnapshot,
  GameSpeed,
  WeatherKind,
  formatClockTime,
} from '@precious/core';
import { CameraCompass } from './CameraCompass';
import { CharacterPortrait } from './CharacterPortrait';
import { MiniMap } from './MiniMap';
import type { PortraitMood } from './portraitRenderer';

interface HudProps {
  snapshot: GameSnapshot;
  minimapVisible: boolean;
  showLogs: boolean;
  mapNavMode: boolean;
  cameraYaw: number;
  cameraPitch: number;
  storageWarning?: string | null;
  onDismissStorageWarning?: () => void;
  onToggleMinimap: () => void;
  onSetSpeed: (speed: GameSpeed) => void;
  onCancelAction: () => void;
  onToggleCar: () => void;
  onToggleMapNavMode: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRecenter: () => void;
  onRotateCameraBy: (deltaYaw: number, deltaPitch: number) => void;
  onSetCameraAngles: (yaw: number, pitch: number) => void;
  onResetCameraView: () => void;
  onOpenWorldMap: () => void;
  onOpenInventory: () => void;
  onOpenSettings: () => void;
}

const ATTENTION_THRESHOLD = 50;
const CRITICAL_THRESHOLD = 25;

/**
 * Formats large money amounts compactly so the mobile top HUD never overflows
 * (e.g. $40, $9999, $10k, $150k, $1.2M).
 */
export function formatCompactMoney(amount: number): string {
  if (!Number.isFinite(amount)) {
    return '$0';
  }
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);

  if (abs >= 999_500) {
    const millions = abs / 1_000_000;
    const formatted =
      millions >= 100
        ? Math.round(millions).toString()
        : millions.toFixed(1).replace(/\.0$/, '');
    return `${sign}$${formatted}M`;
  }

  if (abs >= 10_000) {
    const thousands = abs / 1_000;
    const formatted =
      thousands >= 100
        ? Math.round(thousands).toString()
        : thousands.toFixed(1).replace(/\.0$/, '');
    return `${sign}$${formatted}k`;
  }

  return `${sign}$${abs}`;
}

const ACTION_LABEL_MAP: Record<string, string> = {
  home: 'Descansando · ',
  bed: 'Descansando · ',
  market: 'Comendo · ',
  fridge: 'Lanchando · ',
};

const WEATHER_BADGE_MAP: Record<WeatherKind, { icon: string; label: string }> = {
  clear: { icon: '☀', label: 'Ensolarado' },
  overcast: { icon: '☁', label: 'Nublado' },
  rain: { icon: '🌧', label: 'Chuva' },
  storm: { icon: '⛈', label: 'Tempestade' },
};

interface StatusMoodleSpec {
  id: 'health' | 'energy' | 'hunger';
  label: string;
  icon: string;
  value: number;
}

function CircularMoodle({ label, icon, value }: StatusMoodleSpec) {
  const rounded = Math.max(0, Math.min(100, Math.round(value)));
  const isCritical = rounded <= CRITICAL_THRESHOLD;
  const severity = isCritical ? 'critical' : 'warning';

  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - rounded / 100);

  return (
    <div
      className={`moodle-circle moodle-${severity}`}
      role="status"
      aria-label={`${label}: ${rounded}% (${isCritical ? 'crítico' : 'atenção'})`}
      title={`${label}: ${rounded}%`}
    >
      <svg className="moodle-ring" viewBox="0 0 44 44" aria-hidden="true">
        <circle className="moodle-track" cx="22" cy="22" r={radius} />
        <circle
          className="moodle-progress"
          cx="22"
          cy="22"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <div className="moodle-content">
        <span className="moodle-icon">{icon}</span>
        <span className="moodle-pct">{rounded}%</span>
      </div>
    </div>
  );
}

export function Hud({
  snapshot,
  minimapVisible,
  showLogs,
  mapNavMode,
  cameraYaw,
  cameraPitch,
  storageWarning,
  onDismissStorageWarning,
  onToggleMinimap,
  onSetSpeed,
  onCancelAction,
  onToggleCar,
  onToggleMapNavMode,
  onZoomIn,
  onZoomOut,
  onRecenter,
  onRotateCameraBy,
  onSetCameraAngles,
  onResetCameraView,
  onOpenWorldMap,
  onOpenInventory,
  onOpenSettings,
}: HudProps) {
  const { clock, player, car, speed, logs, carFuel, currentContainingCityId, cityPopulations } = snapshot;
  const latestLog = logs.length > 0 ? logs[logs.length - 1] : null;
  const eventLocked = snapshot.activeEvent !== null;

  const prevCityIdRef = useRef<CityId | null | undefined>(undefined);
  const [bannerCity, setBannerCity] = useState<CityRegion | null>(null);

  useEffect(() => {
    if (prevCityIdRef.current === undefined) {
      prevCityIdRef.current = currentContainingCityId;
      return;
    }
    if (prevCityIdRef.current !== currentContainingCityId) {
      prevCityIdRef.current = currentContainingCityId;
      if (currentContainingCityId === null) {
        setBannerCity(null);
        return;
      }
      const found = FIXED_CITIES.find((c) => c.id === currentContainingCityId) ?? null;
      setBannerCity(found);
      if (found) {
        const timer = window.setTimeout(() => setBannerCity(null), 3200);
        return () => window.clearTimeout(timer);
      }
    }
    return undefined;
  }, [currentContainingCityId]);

  const bannerCityPopulation = bannerCity
    ? cityPopulations?.find((c) => c.cityId === bannerCity.id)?.totalResidents
    : undefined;

  const allStatuses: StatusMoodleSpec[] = [
    { id: 'health', label: 'Saúde', icon: '♥', value: player.needs.health },
    { id: 'energy', label: 'Energia', icon: '⚡', value: player.needs.energy },
    { id: 'hunger', label: 'Fome', icon: '🍽', value: player.needs.hunger },
  ];

  // Show only statuses in attention (<= 50%) or critical (<= 25%) state
  const activeMoodles = allStatuses.filter((s) => Math.round(s.value) <= ATTENTION_THRESHOLD);

  const playerMood: PortraitMood =
    snapshot.status === 'dead'
      ? 'deceased'
      : player.injuries.length > 0 || player.needs.health <= 30
        ? 'hurt'
        : player.hasCold
          ? 'sick'
          : player.needs.energy <= 30
            ? 'tired'
            : player.needs.health >= 80 && player.needs.energy >= 70 && player.needs.hunger >= 70
              ? 'warm'
              : 'neutral';

  const nearCar = car.inCar || Math.hypot(player.x - car.x, player.y - car.y) <= 2.6;
  const fuelPct = Math.max(0, Math.min(100, Math.round(carFuel ?? 100)));
  const fuelSeverity = fuelPct <= 15 ? 'critical' : fuelPct <= 30 ? 'low' : '';
  const carHealthPct = Math.max(0, Math.min(100, Math.round(snapshot.carHealth ?? 100)));
  const carHealthSeverity = carHealthPct <= 25 ? 'critical' : carHealthPct <= 50 ? 'low' : '';
  const carQualityLabel =
    snapshot.carQuality === 'quebrado'
      ? 'Quebrado'
      : snapshot.carQuality === 'critico'
        ? 'Crítico'
        : snapshot.carQuality === 'desgastado'
          ? 'Desgastado'
          : snapshot.carQuality === 'bom'
            ? 'Bom'
            : 'Excelente';

  const weatherKind: WeatherKind = snapshot.weather?.kind ?? 'clear';
  const weatherInfo = WEATHER_BADGE_MAP[weatherKind];
  const exactMoney = Math.round(player.needs.money);

  return (
    <>
      <header className="hud-top">
        <div className="hud-top-left">
          <button
            type="button"
            className="hud-portrait-btn"
            disabled={eventLocked}
            onClick={onOpenInventory}
            aria-label="Retrato do personagem — abrir inventário"
            title={`Você · ${clock.ageYears} anos`}
          >
            <CharacterPortrait
              appearance={player.appearance}
              ageYears={clock.ageYears}
              mood={playerMood}
              size="sm"
              seedKey={snapshot.seed}
              alt="Seu retrato"
            />
          </button>
          <div
            className="clock-pill"
            aria-label={`Status de tempo, clima (${weatherInfo.label}) e dinheiro`}
          >
            <span
              className={`weather-badge weather-${weatherKind}`}
              role="img"
              aria-label={`Clima: ${weatherInfo.label}`}
              title={`Clima: ${weatherInfo.label}`}
            >
              {weatherInfo.icon}
            </span>
            <span className="clock-time">{formatClockTime(clock)}</span>
            <span className="clock-sep">·</span>
            <span className="clock-day">D{clock.day}</span>
            <span className="clock-age">{clock.ageYears}a</span>
            <span className="clock-sep">·</span>
            <span className="money-badge" title={`$${exactMoney}`}>
              {formatCompactMoney(player.needs.money)}
            </span>
          </div>
        </div>

        <div className="hud-top-actions">
          <div
            className="speed-pill speed-pill-desktop"
            role="group"
            aria-label="Velocidade do tempo"
          >
            {GAME_SPEEDS.map((spd) => (
              <button
                key={spd}
                type="button"
                className={`speed-seg ${speed === spd ? 'active' : ''}`}
                disabled={eventLocked}
                onClick={() => onSetSpeed(spd)}
                aria-label={spd === 0 ? 'Pausar' : `Velocidade ${spd}x`}
              >
                {spd === 0 ? '⏸' : `${spd}x`}
              </button>
            ))}
          </div>

          <div
            className="speed-pill speed-pill-mobile"
            role="group"
            aria-label="Velocidade do tempo"
          >
            <button
              type="button"
              className={`speed-seg ${speed === 0 ? 'active' : ''}`}
              disabled={eventLocked}
              onClick={() => onSetSpeed(0)}
              aria-label="Pausar"
            >
              ⏸
            </button>
            <button
              type="button"
              className={`speed-seg ${speed === 1 ? 'active' : ''}`}
              disabled={eventLocked}
              onClick={() => onSetSpeed(1)}
              aria-label="Velocidade 1x"
            >
              1x
            </button>
            <button
              type="button"
              className={`speed-seg ${speed > 1 ? 'active' : ''}`}
              disabled={eventLocked}
              onClick={() => {
                const nextFast: GameSpeed =
                  speed === 2 ? 5 : speed === 5 ? 20 : 2;
                onSetSpeed(nextFast);
              }}
              aria-label={
                speed > 1
                  ? `Velocidade ${speed}x (toque para acelerar)`
                  : 'Acelerar tempo (2x, 5x, 20x)'
              }
              title="Alternar velocidade rápida (2x → 5x → 20x)"
            >
              {speed > 1 ? `${speed}x` : '2x'}
            </button>
          </div>

          <button
            type="button"
            className="hud-ghost-btn"
            disabled={eventLocked}
            onClick={onOpenSettings}
            aria-label="Abrir configurações"
            title="Configurações"
          >
            ⚙
          </button>
        </div>
      </header>

      <CameraCompass
        yaw={cameraYaw}
        pitch={cameraPitch}
        onRotateBy={onRotateCameraBy}
        onSetAngles={onSetCameraAngles}
        onResetView={onResetCameraView}
      />

      {bannerCity && (
        <div className="city-entry-banner" role="status" aria-live="polite">
          <span className="city-entry-title">
            {bannerCity.name}
            {bannerCityPopulation !== undefined ? ` · ${bannerCityPopulation} habitantes` : ''}
          </span>
          <span className="city-entry-sub">{bannerCity.description}</span>
        </div>
      )}

      {activeMoodles.length > 0 && (
        <aside className="status-rail" aria-label="Estados do personagem">
          {activeMoodles.map((status) => (
            <CircularMoodle key={status.id} {...status} />
          ))}
        </aside>
      )}

      <MiniMap
        minimap={snapshot.minimap}
        cameraYaw={cameraYaw}
        inCar={car.inCar}
        visible={minimapVisible}
        disableWorldMap={eventLocked}
        onToggleVisible={onToggleMinimap}
        onOpenWorldMap={onOpenWorldMap}
      />

      <div className="hud-bottom-center">
        {storageWarning && (
          <div className="storage-warning-banner" role="alert">
            <span>{storageWarning}</span>
            {onDismissStorageWarning && (
              <button
                type="button"
                className="storage-warning-close"
                onClick={onDismissStorageWarning}
                aria-label="Dispensar aviso de armazenamento"
              >
                ✕
              </button>
            )}
          </div>
        )}

        {player.activeAction && (
          <div className="action-banner">
            <span>
              {player.activeAction.kind === 'work'
                ? snapshot.workTimeAccelerated
                  ? '⏩ 20x · Trabalhando · '
                  : 'Trabalhando · '
                : (ACTION_LABEL_MAP[player.activeAction.kind] ?? 'Em ação · ')}
              <strong>{player.activeAction.poiName}</strong>
            </span>
            <button type="button" className="cancel-action-btn" onClick={onCancelAction}>
              Parar
            </button>
          </div>
        )}

        {nearCar && !mapNavMode && (
          <div
            className={`fuel-pill ${
              carHealthSeverity === 'critical' || (!snapshot.devInfiniteFuel && fuelSeverity === 'critical')
                ? 'critical'
                : carHealthSeverity === 'low' || (!snapshot.devInfiniteFuel && fuelSeverity === 'low')
                  ? 'low'
                  : ''
            }`}
            aria-label={
              snapshot.devInfiniteFuel
                ? `Combustível infinito, saúde do carro ${carHealthPct}% (${carQualityLabel})`
                : `Combustível ${fuelPct}%, saúde do carro ${carHealthPct}% (${carQualityLabel})`
            }
          >
            ⛽ <strong>{snapshot.devInfiniteFuel ? '∞' : `${fuelPct}%`}</strong> · 🔧{' '}
            <strong>{carHealthPct}%</strong> ({carQualityLabel})
            {car.headlightsOn ? ' · 💡' : ''}
          </div>
        )}

        {mapNavMode && (
          <button
            type="button"
            className="map-mode-pill"
            onClick={onRecenter}
            aria-label="Sair do modo de navegação pelo mapa e voltar ao personagem"
          >
            🗺 Modo Mapa · Voltar
          </button>
        )}

        {showLogs && latestLog && !mapNavMode && (
          <div className="log-whisper" aria-live="polite">
            {latestLog.message}
          </div>
        )}
      </div>

      <div className="hud-action-dock" role="group" aria-label="Ações rápidas">
        {mapNavMode && (
          <>
            <button
              type="button"
              className="dock-btn"
              aria-label="Aumentar zoom"
              title="Aumentar zoom"
              onClick={onZoomIn}
            >
              +
            </button>
            <button
              type="button"
              className="dock-btn"
              aria-label="Diminuir zoom"
              title="Diminuir zoom"
              onClick={onZoomOut}
            >
              −
            </button>
            <button
              type="button"
              className="dock-btn"
              aria-label="Centralizar no personagem"
              title="Centralizar no personagem"
              onClick={onRecenter}
            >
              ◎
            </button>
          </>
        )}
        <button
          type="button"
          className={`dock-btn ${car.inCar ? 'active' : ''}`}
          disabled={eventLocked}
          onClick={onToggleCar}
          aria-label={car.inCar ? 'Sair do carro' : 'Entrar no carro'}
          title={car.inCar ? 'Sair do carro' : 'Carro'}
        >
          🚗
        </button>
        <button
          type="button"
          className="dock-btn"
          disabled={eventLocked}
          onClick={onOpenInventory}
          aria-label="Abrir inventário"
          title="Inventário"
        >
          🎒
          {snapshot.inventory.totalItems > 0 && (
            <span className="dock-badge">{snapshot.inventory.totalItems}</span>
          )}
        </button>
        <button
          type="button"
          className={`dock-btn ${mapNavMode ? 'active' : ''}`}
          aria-label={
            mapNavMode
              ? 'Desativar modo de navegação pelo mapa'
              : 'Ativar modo de navegação pelo mapa'
          }
          aria-pressed={mapNavMode}
          title={mapNavMode ? 'Voltar a mover o personagem' : 'Navegar pelo mapa'}
          onClick={onToggleMapNavMode}
        >
          🗺
        </button>
      </div>
    </>
  );
}
