import { DeathCause, LifeSummary } from '@precious/core';
import { CharacterPortrait } from './CharacterPortrait';

interface DeathModalProps {
  summary: LifeSummary;
  onStartNewLife: () => void;
}

const CAUSE_LABEL: Record<DeathCause, string> = {
  starvation: 'Fome extrema',
  exhaustion: 'Exaustão severa',
  old_age: 'Velhice natural',
  health_failure: 'Falência de saúde',
  npc_attack: 'Assassinado por um desconhecido',
  car_crash: 'Acidente grave de carro',
};

export function DeathModal({ summary, onStartNewLife }: DeathModalProps) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Fim da Vida">
      <div className="modal-card">
        <div className="modal-badge">FIM DA VIDA</div>
        {summary.appearance && (
          <div className="death-portrait-wrap">
            <CharacterPortrait
              appearance={summary.appearance}
              ageYears={summary.finalAge}
              mood="deceased"
              size="xl"
              seedKey={summary.seed}
              alt="Retrato final da vida"
            />
          </div>
        )}
        <h2>Sua história terminou</h2>
        <p className="modal-subtitle">Causa: {CAUSE_LABEL[summary.causeOfDeath]}</p>

        <div className="summary-grid">
          <div className="summary-stat">
            <span className="stat-label">Dias vividos</span>
            <span className="stat-value">{summary.daysLived}</span>
          </div>
          <div className="summary-stat">
            <span className="stat-label">Idade final</span>
            <span className="stat-value">{summary.finalAge} anos</span>
          </div>
          <div className="summary-stat">
            <span className="stat-label">Dinheiro final</span>
            <span className="stat-value">${summary.finalMoney}</span>
          </div>
          <div className="summary-stat">
            <span className="stat-label">Passos dados</span>
            <span className="stat-value">{summary.stepsTaken}</span>
          </div>
        </div>

        <p className="summary-seed">Seed do mundo: {summary.seed}</p>

        <button type="button" className="primary-btn" onClick={onStartNewLife}>
          Iniciar Nova Vida
        </button>
      </div>
    </div>
  );
}
