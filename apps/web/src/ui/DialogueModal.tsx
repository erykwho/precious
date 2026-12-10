import { ActiveDialogue } from '@precious/core';

interface DialogueModalProps {
  dialogue: ActiveDialogue;
  onSelectOption: (optionId: string) => void;
  onClose: () => void;
}

export function DialogueModal({ dialogue, onSelectOption, onClose }: DialogueModalProps) {
  return (
    <div
      className="event-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Conversa com ${dialogue.npcName}`}
    >
      <div className="modal-card dialogue-card">
        <div className="dialogue-header">
          <div>
            <span className="modal-badge dialogue-badge">{dialogue.npcProfileLabel}</span>
            <h2 className="dialogue-name">{dialogue.npcName}</h2>
            <p className="dialogue-meta">
              {dialogue.npcAge} anos · {dialogue.npcOccupation}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn small-icon"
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
