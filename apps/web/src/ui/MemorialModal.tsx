import { BODY_BUILD_LABELS, DeathCause, HAIR_STYLE_LABELS, LifeSummary, PlayerAppearance } from '@precious/core';

interface MemorialModalProps {
  entries: LifeSummary[];
  onClose: () => void;
}

const CAUSE_LABEL: Record<DeathCause, string> = {
  starvation: 'Fome',
  exhaustion: 'Exaustão',
  old_age: 'Velhice',
  health_failure: 'Saúde',
  npc_attack: 'Ataque de NPC',
};

function hexToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

function LifePortrait({ appearance }: { appearance: PlayerAppearance }) {
  const skin = hexToCss(appearance.skinHex);
  const hair = hexToCss(appearance.hairHex);
  const shirt = hexToCss(appearance.shirtHex);
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      aria-hidden="true"
      style={{ flexShrink: 0, borderRadius: '50%', background: 'rgba(15, 23, 42, 0.55)' }}
    >
      <ellipse cx="16" cy="29" rx="10" ry="7" fill={shirt} />
      <circle cx="16" cy="14" r="7" fill={skin} />
      {appearance.hairStyle !== 'bald' && (
        <path d="M9 13 C9 7, 23 7, 23 13 C21 10, 11 10, 9 13 Z" fill={hair} />
      )}
      {appearance.facialHair === 'beard' && (
        <path d="M11 16 C12 22, 20 22, 21 16 Z" fill={hair} opacity="0.85" />
      )}
      {appearance.facialHair === 'mustache' && (
        <rect x="13" y="16.2" width="6" height="1.5" rx="0.7" fill={hair} />
      )}
      <circle cx="13.5" cy="14" r="0.9" fill="#0f172a" />
      <circle cx="18.5" cy="14" r="0.9" fill="#0f172a" />
      {appearance.glasses !== 'none' && (
        <g stroke="#0f172a" strokeWidth="0.9" fill="none">
          <circle cx="13.5" cy="14" r="2.1" />
          <circle cx="18.5" cy="14" r="2.1" />
          <line x1="15.6" y1="14" x2="16.4" y2="14" />
        </g>
      )}
    </svg>
  );
}

export function MemorialModal({ entries, onClose }: MemorialModalProps) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Memorial de Vidas"
      onClick={onClose}
    >
      <div className="modal-card memorial-card" onClick={(e) => e.stopPropagation()}>
        <div className="memorial-header">
          <h2>Memorial de Vidas</h2>
          <button type="button" className="icon-btn small-icon" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        {entries.length === 0 ? (
          <p className="modal-subtitle">
            Nenhuma vida encerrada ainda. Cada run finalizada ficará registrada aqui.
          </p>
        ) : (
          <ul className="memorial-list">
            {entries.map((item, idx) => (
              <li
                key={`${item.seed}-${idx}`}
                className="memorial-item"
                style={{ display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                {item.appearance && <LifePortrait appearance={item.appearance} />}
                <div>
                  <div>
                    <strong>
                      {item.daysLived} dias ({item.finalAge}a)
                    </strong>{' '}
                    • {CAUSE_LABEL[item.causeOfDeath]}
                  </div>
                  <div className="memorial-meta">
                    ${item.finalMoney} • {item.stepsTaken} passos
                    {item.appearance
                      ? ` • ${BODY_BUILD_LABELS[item.appearance.bodyBuild]} · ${HAIR_STYLE_LABELS[item.appearance.hairStyle]}`
                      : ''}{' '}
                    • {item.seed}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
