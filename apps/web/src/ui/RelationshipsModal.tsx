import { useMemo, useState } from 'react';
import { type NpcRelationshipMemory, getSubjectiveImpression } from '@precious/core';
import { IconUsers, IconX } from './icons';

export type RelationshipFilterTier = 'all' | 'friends' | 'acquaintances' | 'tense';

const FILTER_OPTIONS: ReadonlyArray<{ id: RelationshipFilterTier; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'friends', label: 'Amigos' },
  { id: 'acquaintances', label: 'Conhecidos' },
  { id: 'tense', label: 'Tensos' },
];

export function matchesRelationshipFilterTier(
  rel: NpcRelationshipMemory,
  tierFilter: RelationshipFilterTier,
): boolean {
  switch (tierFilter) {
    case 'friends':
      return rel.tier === 'amigo' || rel.tier === 'melhor_amigo';
    case 'acquaintances':
      return rel.tier === 'conhecido' || rel.tier === 'desconhecido';
    case 'tense':
      return rel.tier === 'desconfiado' || rel.tier === 'hostil';
    case 'all':
    default:
      return true;
  }
}

function normalizeSearchText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function filterRelationships(
  relationships: ReadonlyArray<NpcRelationshipMemory>,
  query: string,
  tierFilter: RelationshipFilterTier,
): NpcRelationshipMemory[] {
  const normalizedQuery = normalizeSearchText(query);
  return relationships.filter((rel) => {
    if (!matchesRelationshipFilterTier(rel, tierFilter)) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    return (
      normalizeSearchText(rel.npcName).includes(normalizedQuery) ||
      normalizeSearchText(rel.npcOccupation).includes(normalizedQuery) ||
      normalizeSearchText(rel.tierLabel).includes(normalizedQuery)
    );
  });
}

interface RelationshipsModalProps {
  relationships: ReadonlyArray<NpcRelationshipMemory>;
  onClose: () => void;
}

export function RelationshipsModal({ relationships, onClose }: RelationshipsModalProps) {
  const [query, setQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<RelationshipFilterTier>('all');
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());

  const filtered = useMemo(
    () => filterRelationships(relationships, query, tierFilter),
    [relationships, query, tierFilter],
  );

  const toggleExpanded = (personaId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(personaId)) {
        next.delete(personaId);
      } else {
        next.add(personaId);
      }
      return next;
    });
  };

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
          <h2 className="ui-heading-inline">
            <IconUsers size={18} />
            <span>Relações ({relationships.length})</span>
          </h2>
          <button
            type="button"
            className="icon-btn small-icon"
            onClick={onClose}
            aria-label="Fechar relações"
          >
            <IconX size={18} />
          </button>
        </div>

        {relationships.length === 0 ? (
          <p className="modal-subtitle rel-empty-state">
            Você ainda não conversou com nenhum morador. Toque em qualquer pessoa na rua para criar
            laços e memórias!
          </p>
        ) : (
          <>
            <div className="rel-controls">
              <input
                type="search"
                className="rel-search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nome ou profissão..."
                aria-label="Buscar moradores"
              />
              <div className="rel-filter-row" role="group" aria-label="Filtrar por nível de relação">
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`rel-filter-chip ${tierFilter === opt.id ? 'active' : ''}`}
                    aria-pressed={tierFilter === opt.id}
                    onClick={() => setTierFilter(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {filtered.length === 0 ? (
              <p className="modal-subtitle rel-empty-filter">
                Nenhum morador encontrado para este filtro.
              </p>
            ) : (
              <ul className="rel-list">
                {filtered.map((rel) => {
                  const isExpanded = expandedIds.has(rel.personaId);
                  const allMemoriesReversed = [...rel.memories].reverse();
                  const visibleMemories = isExpanded
                    ? allMemoriesReversed
                    : allMemoriesReversed.slice(0, 3);
                  const hasMoreMemories = rel.memories.length > 3;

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
                      </div>

                      <p
                        className="rel-impression"
                        style={{
                          fontSize: '12.5px',
                          fontStyle: 'italic',
                          opacity: 0.88,
                          margin: '4px 0 6px',
                        }}
                      >
                        {getSubjectiveImpression(rel)}
                      </p>

                      {rel.discoveredTraits && rel.discoveredTraits.length > 0 && (
                        <div
                          className="rel-traits"
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: '4px',
                            marginBottom: '6px',
                          }}
                        >
                          {rel.discoveredTraits.map((trait) => (
                            <span
                              key={trait}
                              className="rel-trait-chip"
                            >
                              {trait}
                            </span>
                          ))}
                        </div>
                      )}

                      {visibleMemories.length > 0 && (
                        <ul className="rel-memories">
                          {visibleMemories.map((mem, idx) => (
                            <li
                              key={`${mem.day}-${mem.kind}-${idx}`}
                              className={`rel-memory-item ${mem.kind === 'event_help' ? 'rel-memory-event-help' : ''}`}
                            >
                              <span className="rel-mem-day">D{mem.day}</span>
                              {mem.kind === 'event_help' && (
                                <span className="rel-mem-tag">Gesto</span>
                              )}
                              {mem.summary}
                            </li>
                          ))}
                        </ul>
                      )}

                      {hasMoreMemories && (
                        <button
                          type="button"
                          className="rel-expand-btn"
                          onClick={() => toggleExpanded(rel.personaId)}
                        >
                          {isExpanded
                            ? 'Mostrar menos'
                            : `Ver todas (${rel.memories.length})`}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}
