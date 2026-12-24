import { BODY_BUILD_LABELS, DeathCause, HAIR_STYLE_LABELS, LifeSummary } from '@precious/core';
import { CharacterPortrait } from './CharacterPortrait';
import { IconMonument, IconX } from './icons';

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
  car_crash: 'Acidente de carro',
};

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
          <h2 className="ui-heading-inline">
            <IconMonument size={18} />
            <span>Memorial de Vidas</span>
          </h2>
          <button type="button" className="icon-btn small-icon" onClick={onClose} aria-label="Fechar">
            <IconX size={18} />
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
                style={{ display: 'flex', alignItems: 'center', gap: '12px' }}
              >
                {item.appearance && (
                  <div className="memorial-portrait-wrap">
                    <CharacterPortrait
                      appearance={item.appearance}
                      ageYears={item.finalAge}
                      mood="deceased"
                      size="md"
                      seedKey={item.seed}
                      alt={`Retrato memorial da vida ${item.seed}`}
                    />
                  </div>
                )}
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
