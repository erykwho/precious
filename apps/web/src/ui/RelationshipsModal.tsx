import type { NpcRelationshipMemory } from '@precious/core';

interface RelationshipsModalProps {
  relationships: ReadonlyArray<NpcRelationshipMemory>;
  onClose: () => void;
}

export function RelationshipsModal({ relationships, onClose }: RelationshipsModalProps) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Relações e Memórias de NPCs"
      onClick={onClose}
    >
      <div className="modal-card relationships-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <h2>👥 Relações ({relationships.length})</h2>
          <button
            type="button"
            className="icon-btn small-icon"
            onClick={onClose}
            aria-label="Fechar relações"
          >
            ✕
          </button>
        </div>

        {relationships.length === 0 ? (
          <p className="modal-subtitle">
            Você ainda não conversou com nenhum morador. Toque em qualquer pessoa na rua para criar
            laços e memórias!
          </p>
        ) : (
          <ul className="rel-list">
            {relationships.map((rel) => {
              const barPct = Math.round(((rel.affinity + 100) / 200) * 100);
              const recentMemories = rel.memories.slice(-3).reverse();
              return (
                <li key={rel.personaId} className="rel-card">
                  <div className="rel-card-top">
                    <div>
                      <strong className="rel-name">{rel.npcName}</strong>
                      <div className="rel-occ">
                        {rel.npcOccupation} · {rel.meetingsCount}{' '}
                        {rel.meetingsCount === 1 ? 'encontro' : 'encontros'}
                      </div>
                    </div>
                    <span className={`rel-tier-badge rel-tier-${rel.tier}`}>
                      {rel.tierLabel} ({rel.affinity >= 0 ? `+${rel.affinity}` : rel.affinity})
                    </span>
                  </div>

                  <div className="rel-bar-track" aria-hidden="true">
                    <div
                      className={`rel-bar-fill rel-tier-${rel.tier}`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>

                  {recentMemories.length > 0 && (
                    <ul className="rel-memories">
                      {recentMemories.map((mem, idx) => (
                        <li key={idx} className="rel-memory-item">
                          <span className="rel-mem-day">D{mem.day}</span> {mem.summary}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
