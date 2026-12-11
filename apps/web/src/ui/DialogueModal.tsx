import { ActiveDialogue } from '@precious/core';

interface DialogueModalProps {
  dialogue: ActiveDialogue;
  onSelectOption: (optionId: string) => void;
  onClose: () => void;
}

export function DialogueModal({ dialogue, onSelectOption, onClose }: DialogueModalProps) {
  const rel = dialogue.relationship;

  return (
    <div
      className="interaction-dock-layer"
      role="dialog"
      aria-modal="false"
      aria-label={`Conversa com ${dialogue.npcName}`}
    >
      <div className="interaction-sheet dialogue-sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="dialogue-header">
          <div className="dialogue-identity">
            <div className="dialogue-name-row">
              <strong className="dialogue-name">{dialogue.npcName}</strong>
              <span className="dialogue-badge">{dialogue.npcProfileLabel}</span>
              {rel && (
                <span className={`rel-tier-badge rel-tier-${rel.tier}`}>
                  {rel.tierLabel} {rel.affinity >= 0 ? `+${rel.affinity}` : rel.affinity}
                </span>
              )}
            </div>
            <p className="dialogue-meta">
              {dialogue.npcAge}a · {dialogue.npcOccupation}
              {rel && rel.meetingsCount > 1 ? ` · ${rel.meetingsCount} encontros` : ''}
            </p>
          </div>
          <button
            type="button"
            className="interaction-close-btn"
            onClick={onClose}
            aria-label="Encerrar conversa"
          >
            ✕
          </button>
        </div>

        <div className="dialogue-bubble">
          <p className="dialogue-text">“{dialogue.npcText}”</p>
        </div>

        <div className="dialogue-options">
          {dialogue.options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`choice-btn dialogue-choice dialogue-tone-${opt.tone}`}
              onClick={() => onSelectOption(opt.id)}
            >
              <span className="choice-label">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
