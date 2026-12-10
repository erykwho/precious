import { GameSnapshot, GameSpeed, formatClockTime } from '@precious/core';
import { APP_VERSION } from '../changelog/changelogData';
import { MiniMap } from './MiniMap';

interface HudProps {
  snapshot: GameSnapshot;
  memorialCount: number;
  canInstallPwa: boolean;
  updatingApp: boolean;
  onInstallPwa: () => void;
  onSetSpeed: (speed: GameSpeed) => void;
  onCancelAction: () => void;
  onToggleCar: () => void;
  onOpenWorldMap: () => void;
  onOpenInventory: () => void;
  onOpenMemorial: () => void;
  onOpenChangelog: () => void;
  onRequestNewLife: () => void;
  onForceUpdate: () => void;
}

const ATTENTION_THRESHOLD = 50;
const CRITICAL_THRESHOLD = 25;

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

  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - rounded / 100);

  return (
    <div
      className={`moodle-circle moodle-${severity}`}
      role="status"
      aria-label={`${label}: ${rounded}% (${isCritical ? 'crítico' : 'atenção'})`}
      title={`${label}: ${rounded}%`}
    >
      <svg className="moodle-ring" viewBox="0 0 52 52" aria-hidden="true">
        <circle className="moodle-track" cx="26" cy="26" r={radius} />
        <circle
          className="moodle-progress"
          cx="26"
          cy="26"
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
  memorialCount,
  canInstallPwa,
  updatingApp,
  onInstallPwa,
  onSetSpeed,
  onCancelAction,
  onToggleCar,
  onOpenWorldMap,
  onOpenInventory,
  onOpenMemorial,
  onOpenChangelog,
  onRequestNewLife,
  onForceUpdate,
}: HudProps) {
  const { clock, player, car, speed, logs } = snapshot;
  const recentLogs = logs.slice(-2);

  const allStatuses: StatusMoodleSpec[] = [
    { id: 'health', label: 'Saúde', icon: '♥', value: player.needs.health },
    { id: 'energy', label: 'Energia', icon: '⚡', value: player.needs.energy },
    { id: 'hunger', label: 'Fome', icon: '🍽', value: player.needs.hunger },
  ];

  // Show only statuses in attention (<= 50%) or critical (<= 25%) state
  const activeMoodles = allStatuses.filter((s) => Math.round(s.value) <= ATTENTION_THRESHOLD);

  return (
    <>
      <header className="hud-top">
        <div className="hud-top-row">
          <div className="clock-pill">
            <span className="clock-day">Dia {clock.day}</span>
            <span className="clock-time">{formatClockTime(clock)}</span>
            <span className="clock-age">{clock.ageYears}a</span>
            <span className="money-badge">${Math.round(player.needs.money)}</span>
          </div>

          <div className="speed-controls" role="group" aria-label="Velocidade do tempo">
            {([0, 1, 2] as GameSpeed[]).map((spd) => (
              <button
                key={spd}
                type="button"
                className={`speed-btn ${speed === spd ? 'active' : ''}`}
                onClick={() => onSetSpeed(spd)}
                aria-label={spd === 0 ? 'Pausar' : `Velocidade ${spd}x`}
              >
                {spd === 0 ? '⏸' : `${spd}x`}
              </button>
            ))}
            <button
              type="button"
              className="speed-btn"
              onClick={onOpenMemorial}
              aria-label="Abrir memorial de vidas"
              title="Memorial de vidas passadas"
            >
              🪦{memorialCount > 0 ? ` ${memorialCount}` : ''}
            </button>
            {canInstallPwa && (
              <button
                type="button"
                className="speed-btn active"
                onClick={onInstallPwa}
                aria-label="Instalar aplicativo"
                title="Instalar Precious como app"
              >
                Instalar
              </button>
            )}
          </div>
        </div>

        <div className="hud-utility-row">
          <button
            type="button"
            className={`utility-btn ${car.inCar ? 'utility-btn-active' : ''}`}
            onClick={onToggleCar}
            aria-label={car.inCar ? 'Sair do carro' : 'Entrar no carro'}
          >
            {car.inCar ? '🚗 Sair do Carro' : '🚗 Carro'}
          </button>
          <button
            type="button"
            className="utility-btn"
            onClick={onOpenInventory}
            aria-label="Abrir inventário"
          >
            🎒 Inventário ({snapshot.inventory.totalItems})
          </button>
          <button
            type="button"
            className="utility-btn"
            onClick={onRequestNewLife}
            aria-label="Iniciar nova vida"
          >
            ✦ Nova Vida
          </button>
          <button
            type="button"
            className="utility-btn"
            onClick={onForceUpdate}
            disabled={updatingApp}
            aria-label="Forçar atualização do jogo"
          >
            {updatingApp ? '↻ Atualizando...' : '↻ Atualizar'}
          </button>
          <button
            type="button"
            className="utility-btn"
            onClick={onOpenChangelog}
            aria-label="Abrir histórico de mudanças e versão"
            title="Ver versão e histórico de mudanças"
          >
            📜 v{APP_VERSION}
          </button>
        </div>

        <MiniMap minimap={snapshot.minimap} onOpenWorldMap={onOpenWorldMap} />
      </header>

      {activeMoodles.length > 0 && (
        <aside className="status-rail" aria-label="Estados do personagem">
          {activeMoodles.map((status) => (
            <CircularMoodle key={status.id} {...status} />
          ))}
        </aside>
      )}

      <div className="hud-bottom-left">
        {player.activeAction && (
          <div className="action-banner">
            <span>
              {(player.activeAction.kind === 'home' || player.activeAction.kind === 'bed') &&
                'Descansando em '}
              {player.activeAction.kind === 'work' &&
                (snapshot.workTimeAccelerated ? '⏩ 20x · Trabalhando em ' : 'Trabalhando em ')}
              {player.activeAction.kind === 'market' && 'Comendo em '}
              {player.activeAction.kind === 'fridge' && 'Lanchando em '}
              <strong>{player.activeAction.poiName}</strong>
            </span>
            <button type="button" className="cancel-action-btn" onClick={onCancelAction}>
              Parar
            </button>
          </div>
        )}

        <div className="log-box" aria-live="polite">
          {recentLogs.map((entry) => (
            <div key={entry.id} className="log-line">
              <span className="log-time">
                D{entry.day} {entry.time}
              </span>{' '}
              {entry.message}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
