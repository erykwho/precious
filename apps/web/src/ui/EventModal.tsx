import { ActiveRandomEvent } from '@precious/core';

interface EventModalProps {
  event: ActiveRandomEvent;
  onSelectChoice: (choiceId: string) => void;
}

export function EventModal({ event, onSelectChoice }: EventModalProps) {
  return (
    <div className="event-overlay" role="dialog" aria-modal="true" aria-label={event.title}>
      <div className="modal-card event-card">
        <div className="modal-badge event-badge">EVENTO ALEATÓRIO</div>
        <h2>{event.title}</h2>
        <p className="modal-subtitle">{event.description}</p>

        <div className="event-choices">
          {event.choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              className="choice-btn"
              onClick={() => onSelectChoice(choice.id)}
            >
              <span className="choice-label">{choice.label}</span>
              <span className="choice-desc">{choice.description}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
