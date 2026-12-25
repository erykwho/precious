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
  formatContractStop,
} from '@precious/core';
import { CameraCompass } from './CameraCompass';
import { CharacterPortrait } from './CharacterPortrait';
import { MiniMap } from './MiniMap';
import type { PortraitMood } from './portraitRenderer';
import type { CameraMode } from '../engine3d/types';
import {
  IconAlertTriangle,
  IconBackpack,
  IconBandage,
  IconBolt,
  IconBriefcase,
  IconCamera1P,
  IconCamera3P,
  IconCameraIso,
  IconCar,
  IconCloud,
  IconCrosshair,
  IconDroplet,
  IconFastForward,
  IconFuel,
  IconHeadlight,
  IconHeart,
  IconMap,
  IconMinus,
  IconMoon,
  IconPackage,
  IconPause,
  IconPlus,
  IconRain,
  IconSettings,
  IconSiren,
  IconStorm,
  IconSun,
  IconThermometer,
  IconUtensils,
  IconWrench,
  IconX,
} from './icons';
import type { ReactNode } from 'react';

export function formatStopLabel(place: string, city: string): string {
  return formatContractStop(place, city, 'dot');
}

interface HudProps {
  snapshot: GameSnapshot;
  minimapVisible: boolean;
  showLogs: boolean;
  mapNavMode: boolean;
  cameraMode: CameraMode;
  cameraYaw: number;
  cameraPitch: number;
  storageWarning?: string | null;
  onDismissStorageWarning?: () => void;
  onToggleMinimap: () => void;
  onSetSpeed: (speed: GameSpeed) => void;
  onCancelAction: () => void;
  onToggleCar: () => void;
  onToggleMapNavMode: () => void;
  onCycleCameraMode: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRecenter: () => void;
  onRotateCameraBy: (deltaYaw: number, deltaPitch: number) => void;
  onSetCameraAngles: (yaw: number, pitch: number) => void;
  onResetCameraView: () => void;
  onOpenWorldMap: () => void;
  onOpenInventory: () => void;
  onOpenCareerHub?: (tab?: 'career' | 'deliveries' | 'upgrades') => void;
  onOpenSettings: () => void;
  hideCarTelemetry?: boolean;
  onboardingOpen?: boolean;
  hideStatusChips?: boolean;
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

const WEATHER_BADGE_MAP: Record<WeatherKind, { icon: ReactNode; label: string }> = {
  clear: { icon: <IconSun size={14} />, label: 'Ensolarado' },
  overcast: { icon: <IconCloud size={14} />, label: 'Nublado' },
  rain: { icon: <IconRain size={14} />, label: 'Chuva' },
  storm: { icon: <IconStorm size={14} />, label: 'Tempestade' },
};

export function isNightHour(hour: number): boolean {
  return hour >= 18 || hour < 6;
}

export function getWeatherBadgeMeta(
  weatherKind: WeatherKind,
  hour: number,
): { icon: ReactNode; label: string; className: string } {
  if (weatherKind === 'clear' && isNightHour(hour)) {
    return {
      icon: <IconMoon size={14} />,
      label: 'Noite limpa',
      className: 'weather-clear-night',
    };
  }
  return {
    ...WEATHER_BADGE_MAP[weatherKind],
    className: `weather-${weatherKind}`,
  };
}

interface StatusMoodleSpec {
  id: 'health' | 'energy' | 'hunger';
  label: string;
  icon: ReactNode;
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
  cameraMode,
  cameraYaw,
  cameraPitch,
  storageWarning,
  onDismissStorageWarning,
  onToggleMinimap,
  onSetSpeed,
  onCancelAction,
  onToggleCar,
  onToggleMapNavMode,
  onCycleCameraMode,
  onZoomIn,
  onZoomOut,
  onRecenter,
  onRotateCameraBy,
  onSetCameraAngles,
  onResetCameraView,
  onOpenWorldMap,
  onOpenInventory,
  onOpenCareerHub,
  onOpenSettings,
  hideCarTelemetry = false,
  onboardingOpen = false,
  hideStatusChips = false,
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

  const cargoJoltSeq = snapshot.lastCargoJolt?.seq ?? 0;
  const cargoJoltLoss = snapshot.lastCargoJolt?.loss ?? 0;
  const lastCargoJoltSeqRef = useRef<number>(cargoJoltSeq);
  const lastCargoSeedRef = useRef<string>(snapshot.seed);
  const [cargoJoltBadge, setCargoJoltBadge] = useState<{ loss: number; seq: number } | null>(null);

  useEffect(() => {
    if (lastCargoSeedRef.current !== snapshot.seed) {
      lastCargoSeedRef.current = snapshot.seed;
      lastCargoJoltSeqRef.current = cargoJoltSeq;
      setCargoJoltBadge(null);
      return undefined;
    }
    if (cargoJoltSeq > lastCargoJoltSeqRef.current) {
      lastCargoJoltSeqRef.current = cargoJoltSeq;
      setCargoJoltBadge({ loss: cargoJoltLoss, seq: cargoJoltSeq });
      const timer = window.setTimeout(() => setCargoJoltBadge(null), 1400);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [cargoJoltLoss, cargoJoltSeq, snapshot.seed]);

  const allStatuses: StatusMoodleSpec[] = [
    { id: 'health', label: 'Saúde', icon: <IconHeart size={13} />, value: player.needs.health },
    { id: 'energy', label: 'Energia', icon: <IconBolt size={13} />, value: player.needs.energy },
    { id: 'hunger', label: 'Fome', icon: <IconUtensils size={13} />, value: player.needs.hunger },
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

  const showCarTelemetry = !hideCarTelemetry && car.inCar && cameraMode !== 'first_person';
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
  const weatherInfo = getWeatherBadgeMeta(weatherKind, clock.hour);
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
          <div className="hud-top-left-stack">
            <div
              className="clock-pill"
              aria-label={`Status de tempo, clima (${weatherInfo.label}) e dinheiro`}
            >
              <span
                className={`weather-badge ${weatherInfo.className}`}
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
            <div className="hud-vital-strip" aria-label="Sinais vitais">
              <div
                className={`hud-vital-bar hp ${player.needs.health <= 25 ? 'crit' : ''}`}
                title={`Saúde: ${Math.round(player.needs.health)}%`}
              >
                <span style={{ width: `${Math.max(4, Math.min(100, Math.round(player.needs.health)))}%` }} />
              </div>
              <div
                className={`hud-vital-bar en ${player.needs.energy <= 25 ? 'crit' : ''}`}
                title={`Energia: ${Math.round(player.needs.energy)}%`}
              >
                <span style={{ width: `${Math.max(4, Math.min(100, Math.round(player.needs.energy)))}%` }} />
              </div>
              <div
                className={`hud-vital-bar hu ${player.needs.hunger <= 25 ? 'crit' : ''}`}
                title={`Fome: ${Math.round(player.needs.hunger)}%`}
              >
                <span style={{ width: `${Math.max(4, Math.min(100, Math.round(player.needs.hunger)))}%` }} />
              </div>
            </div>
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
                {spd === 0 ? <IconPause size={14} /> : `${spd}x`}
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
              <IconPause size={14} />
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
            <IconSettings size={18} />
          </button>
        </div>
      </header>

      {(() => {
        const cameraModeBtn = (
          <button
            type="button"
            className={`camera-mode-btn ${car.inCar ? 'in-car' : ''}`}
            disabled={eventLocked}
            onClick={onCycleCameraMode}
            aria-label={
              car.inCar
                ? cameraMode === 'first_person'
                  ? 'Câmera do carro: 1ª Pessoa Cockpit — alternar para 3ª Pessoa'
                  : 'Câmera do carro: 3ª Pessoa — alternar para 1ª Pessoa Cockpit'
                : cameraMode === 'isometric'
                  ? 'Câmera: Isométrica — alternar para 3ª Pessoa'
                  : cameraMode === 'third_person'
                    ? 'Câmera: 3ª Pessoa — alternar para 1ª Pessoa'
                    : 'Câmera: 1ª Pessoa — alternar para Isométrica'
            }
            title={
              car.inCar
                ? 'Alternar câmera do carro (3ª P. / 1ª P. Cockpit) — tecla V'
                : 'Alternar câmera (Iso / 3ª P. / 1ª P.) — tecla V'
            }
          >
            <span className="ui-icon-slot" aria-hidden="true">
              {cameraMode === 'isometric' ? (
                <IconCameraIso size={15} />
              ) : cameraMode === 'third_person' ? (
                <IconCamera3P size={15} />
              ) : (
                <IconCamera1P size={15} />
              )}
            </span>
            <span>
              {cameraMode === 'isometric'
                ? 'Iso'
                : cameraMode === 'third_person'
                  ? '3ª P.'
                  : car.inCar
                    ? 'Cockpit'
                    : '1ª P.'}
            </span>
            <span className="camera-mode-key" aria-hidden="true">
              V
            </span>
          </button>
        );
        const morningBuffActive = (snapshot.morningBuffMinutesRemaining ?? 0) > 0;
        const showPlayerStatusChips =
          !hideStatusChips &&
          snapshot.status === 'alive' &&
          (player.injuries.length > 0 || player.hasCold || player.wetness >= 65 || morningBuffActive);
        return (
          <div className={`hud-left-rail ${onboardingOpen ? 'onboarding-open' : ''}`}>
            {!car.inCar && cameraMode === 'isometric' ? (
              <CameraCompass
                yaw={cameraYaw}
                pitch={cameraPitch}
                leadingSlot={cameraModeBtn}
                onRotateBy={onRotateCameraBy}
                onSetAngles={onSetCameraAngles}
                onResetView={onResetCameraView}
              />
            ) : (
              <div className="hud-cam-row">{cameraModeBtn}</div>
            )}

            {!hideStatusChips && (snapshot.unpaidFines > 0 || snapshot.activeDelivery) && (
              <div className="hud-status-chips">
                {snapshot.unpaidFines > 0 && (
                  <button
                    type="button"
                    className="hud-alert-chip fine"
                    onClick={() => onOpenCareerHub?.('upgrades')}
                    title="Abrir Central para quitar multas"
                  >
                    <IconSiren size={14} />
                    <span>Multas ${snapshot.unpaidFines}</span>
                  </button>
                )}
                {snapshot.activeDelivery && (() => {
                  const del = snapshot.activeDelivery;
                  const pickedUp = Boolean(del.pickedUp);
                  const phaseLabel = pickedUp ? 'Entregar' : 'Coletar';
                  const targetLabel = pickedUp
                    ? formatStopLabel(del.toName, del.toCityName)
                    : formatStopLabel(del.fromName, del.fromCityName);
                  const integrityPct = Math.max(0, Math.min(100, Math.round(del.cargoIntegrity ?? 100)));
                  const integrityTier = integrityPct < 50 ? 'crit' : integrityPct < 85 ? 'warn' : 'ok';
                  const formattedLoss = cargoJoltBadge
                    ? `-${cargoJoltBadge.loss.toFixed(1).replace(/\.0$/, '').replace('.', ',')}%`
                    : null;
                  return (
                    <button
                      type="button"
                      className={`hud-alert-chip delivery ${cargoJoltBadge ? 'jolted' : ''}`}
                      onClick={() => onOpenCareerHub?.('deliveries')}
                      title={`${phaseLabel}: ${targetLabel} (${integrityPct}%)`}
                    >
                      <span className="delivery-chip-top">
                        <IconPackage size={14} />
                        <span>
                          {phaseLabel}: {targetLabel}
                        </span>
                        {formattedLoss && (
                          <span className="delivery-jolt-badge" role="status">
                            {formattedLoss}
                          </span>
                        )}
                      </span>
                      <span className="delivery-integrity-row" aria-label={`Integridade da carga: ${integrityPct}%`}>
                        <span className="delivery-integrity-track">
                          <span
                            className={`delivery-integrity-fill ${integrityTier}`}
                            style={{ width: `${integrityPct}%` }}
                          />
                        </span>
                        <span className="delivery-integrity-pct">{integrityPct}%</span>
                      </span>
                    </button>
                  );
                })()}
              </div>
            )}

            {showPlayerStatusChips && (
              <div className="status-chips-stack" role="status" aria-live="polite">
                {player.injuries.length > 0 && (
                  <div className="status-chip status-chip-injury">
                    {player.injuries.some((i) => i.kind === 'bleeding' && !i.treated) ? (
                      <>
                        <IconAlertTriangle size={13} />
                        <span>Sangramento</span>
                      </>
                    ) : (
                      <>
                        <IconBandage size={13} />
                        <span>
                          {player.injuries.length}{' '}
                          {player.injuries.length === 1 ? 'ferimento' : 'ferimentos'}
                        </span>
                      </>
                    )}
                  </div>
                )}
                {(player.hasCold || player.wetness >= 65) && (
                  <div className="status-chip status-chip-weather">
                    {player.hasCold ? (
                      <>
                        <IconThermometer size={13} />
                        <span>Resfriado</span>
                      </>
                    ) : (
                      <>
                        <IconDroplet size={13} />
                        <span>Encharcado</span>
                      </>
                    )}
                  </div>
                )}
                {morningBuffActive && (
                  <div
                    className="status-chip status-chip-buff"
                    title="Bem Preparado: +15% XP de habilidades e -20% gasto de energia"
                  >
                    <IconSun size={13} />
                    <span>
                      Bem Preparado · {Math.max(1, Math.ceil((snapshot.morningBuffMinutesRemaining ?? 0) / 60))}h
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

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
        activeDelivery={snapshot.activeDelivery}
        cameraYaw={cameraYaw}
        inCar={car.inCar}
        visible={minimapVisible}
        disableWorldMap={eventLocked}
        onToggleVisible={onToggleMinimap}
        onOpenWorldMap={onOpenWorldMap}
      />

      <div
        className={`hud-bottom-center ${
          car.inCar
            ? hideCarTelemetry
              ? cameraMode === 'first_person'
                ? 'desktop-driving desktop-cockpit'
                : 'desktop-driving'
              : 'mobile-driving'
            : ''
        }`}
      >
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
                <IconX size={15} />
              </button>
            )}
          </div>
        )}

        {player.activeAction && (
          <div className="action-banner">
            <span className="ui-inline-row">
              {player.activeAction.kind === 'work' ? (
                snapshot.workTimeAccelerated ? (
                  <>
                    <IconFastForward size={13} />
                    <span>20x · Trabalhando · </span>
                  </>
                ) : (
                  'Trabalhando · '
                )
              ) : (
                (ACTION_LABEL_MAP[player.activeAction.kind] ?? 'Em ação · ')
              )}
              <strong>{player.activeAction.poiName}</strong>
            </span>
            <button type="button" className="cancel-action-btn" onClick={onCancelAction}>
              Parar
            </button>
          </div>
        )}

        {showCarTelemetry && !mapNavMode && (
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
            <IconFuel size={13} />
            <strong>{snapshot.devInfiniteFuel ? '∞' : `${fuelPct}%`}</strong>
            <span className="clock-sep">·</span>
            <IconWrench size={13} />
            <strong>{carHealthPct}%</strong>
            <span className="fuel-pill-quality">({carQualityLabel})</span>
            {car.headlightsOn && (
              <>
                <span className="clock-sep">·</span>
                <IconHeadlight size={13} className="fuel-pill-lights" />
              </>
            )}
          </div>
        )}

        {mapNavMode && (
          <button
            type="button"
            className="map-mode-pill"
            onClick={onRecenter}
            aria-label="Sair do modo de navegação pelo mapa e voltar ao personagem"
          >
            <IconMap size={15} />
            <span>Modo Mapa · Voltar</span>
          </button>
        )}

        {showLogs && latestLog && !mapNavMode && (
          <div className="log-whisper" aria-live="polite">
            <span className="log-whisper-text">{latestLog.message}</span>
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
              <IconPlus size={19} />
            </button>
            <button
              type="button"
              className="dock-btn"
              aria-label="Diminuir zoom"
              title="Diminuir zoom"
              onClick={onZoomOut}
            >
              <IconMinus size={19} />
            </button>
            <button
              type="button"
              className="dock-btn"
              aria-label="Centralizar no personagem"
              title="Centralizar no personagem"
              onClick={onRecenter}
            >
              <IconCrosshair size={19} />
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
          <IconCar size={19} />
        </button>
        {onOpenCareerHub && (
          <button
            type="button"
            className="dock-btn"
            disabled={eventLocked}
            onClick={() => onOpenCareerHub('career')}
            aria-label="Abrir carreira, entregas e melhorias"
            title="Carreira & Vida (J)"
          >
            <IconBriefcase size={18} />
            {snapshot.activeDelivery && <span className="dock-badge" aria-hidden="true" />}
          </button>
        )}
        <button
          type="button"
          className="dock-btn"
          disabled={eventLocked}
          onClick={onOpenInventory}
          aria-label="Abrir inventário"
          title="Inventário"
        >
          <IconBackpack size={18} />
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
          <IconMap size={18} />
        </button>
      </div>
    </>
  );
}
