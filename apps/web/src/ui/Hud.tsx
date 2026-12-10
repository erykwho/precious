import { GameSnapshot, GameSpeed, formatClockTime } from '@precious/core';

interface HudProps {
  snapshot: GameSnapshot;
  memorialCount: number;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  onSetSpeed: (speed: GameSpeed) => void;
  onCancelAction: () => void;
  onOpenMemorial: () => void;
}

function NeedBar({
  label,
  value,
  colorClass,
}: {
  label: string;
  value: number;
  colorClass: string;
}) {
  const rounded = Math.round(value);
  const low = rounded <= 25;
  return (
    <div className={`need-item ${low ? 'need-low' : ''}`}>
      <div className="need-header">
        <span>{label}</span>
        <span>{rounded}%</span>
      </div>
      <div className="need-track">
        <div className={`need-fill ${colorClass}`} style={{ width: `${rounded}%` }} />
      </div>
    </div>
  );
}

export function Hud({
  snapshot,
  memorialCount,
  canInstallPwa,
  onInstallPwa,
  onSetSpeed,
  onCancelAction,
  onOpenMemorial,
}: HudProps) {
  const { clock, player, speed, logs } = snapshot;
  const recentLogs = logs.slice(-2);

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

        <div className="needs-grid">
          <NeedBar label="Saúde" value={player.needs.health} colorClass="fill-health" />
          <NeedBar label="Energia" value={player.needs.energy} colorClass="fill-energy" />
          <NeedBar label="Fome" value={player.needs.hunger} colorClass="fill-hunger" />
        </div>
      </header>

      <div className="hud-bottom-left">
        {player.activeAction && (
          <div className="action-banner">
            <span>
              {(player.activeAction.kind === 'home' || player.activeAction.kind === 'bed') &&
                'Descansando em '}
              {player.activeAction.kind === 'work' && 'Trabalhando em '}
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
