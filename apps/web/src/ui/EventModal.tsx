import { ActiveRandomEvent } from '@precious/core';

interface EventModalProps {
  event: ActiveRandomEvent;
  onSelectChoice: (choiceId: string) => void;
}

export function EventModal({ event, onSelectChoice }: EventModalProps) {
  const isDanger = event.id === 'hostile_stranger';
  return (
    <div
      className="interaction-dock-layer"
      role="dialog"
      aria-modal="false"
      aria-label={event.title}
    >
      <div className="interaction-sheet event-sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="event-header">
          <span className={`modal-badge ${isDanger ? 'event-badge' : 'event-badge-everyday'}`}>
            {isDanger ? 'PERIGO' : 'COTIDIANO'}
          </span>
          <strong className="event-title">{event.title}</strong>
        </div>
        <p className="event-desc">{event.description}</p>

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
