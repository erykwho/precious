import { DeathCause, LifeSummary } from '@precious/core';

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
              <li key={`${item.seed}-${idx}`} className="memorial-item">
                <div>
                  <strong>
                    {item.daysLived} dias ({item.finalAge}a)
                  </strong>{' '}
                  • {CAUSE_LABEL[item.causeOfDeath]}
                </div>
                <div className="memorial-meta">
                  ${item.finalMoney} • {item.stepsTaken} passos • {item.seed}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
