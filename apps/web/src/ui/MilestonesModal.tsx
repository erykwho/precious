import { LifeMilestoneState } from '@precious/core';
import { IconTrophy, IconX, MilestoneIcon } from './icons';

interface MilestonesModalProps {
  milestones: ReadonlyArray<LifeMilestoneState>;
  onClose: () => void;
}

export function MilestonesModal({ milestones, onClose }: MilestonesModalProps) {
  const unlockedCount = milestones.filter((m) => m.unlocked).length;
  const totalCount = milestones.length;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Marcos de Vida"
      onClick={onClose}
    >
      <div className="modal-card milestones-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div>
            <h2 className="ui-heading-inline">
              <IconTrophy size={18} />
              <span>Marcos de Vida</span>
            </h2>
            <p className="modal-subtitle milestones-subtitle">
              {unlockedCount} de {totalCount} alcançados nesta vida
            </p>
          </div>
          <button
            type="button"
            className="icon-btn small-icon"
            onClick={onClose}
            aria-label="Fechar marcos de vida"
          >
            <IconX size={18} />
          </button>
        </div>

        <ul className="milestones-list">
          {milestones.map((m) => {
            const pct = m.target > 0 ? Math.min(100, Math.round((m.progress / m.target) * 100)) : 0;
            return (
              <li
                key={m.id}
                className={`milestone-row ${m.unlocked ? 'unlocked' : ''}`}
              >
                <span className="milestone-icon" aria-hidden="true">
                  <MilestoneIcon id={m.id} size={18} />
                </span>
                <div className="milestone-body">
                  <div className="milestone-top">
                    <strong className="milestone-title">{m.title}</strong>
                    {m.unlocked && m.unlockedDay !== null ? (
                      <span className="milestone-day-pill">Dia {m.unlockedDay}</span>
                    ) : (
                      <span className="milestone-progress-label">
                        {m.progress}/{m.target}
                      </span>
                    )}
                  </div>
                  <p className="milestone-desc">{m.description}</p>
                  <div className="milestone-progress-track" aria-hidden="true">
                    <div
                      className="milestone-progress-fill"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
