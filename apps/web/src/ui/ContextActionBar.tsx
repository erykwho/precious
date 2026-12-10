import type { WorldInteractionOption } from '@precious/core';

export interface ContextActionBarProps {
  interactions: ReadonlyArray<WorldInteractionOption>;
  onExecute: (interactionId: string) => void;
  drivingOffset?: boolean;
}

export function ContextActionBar({
  interactions,
  onExecute,
  drivingOffset = false,
}: ContextActionBarProps) {
  if (interactions.length === 0) {
    return null;
  }

  return (
    <div
      className={`context-action-bar ${drivingOffset ? 'driving-offset' : ''}`}
      role="toolbar"
      aria-label="Ações próximas"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="context-action-scroll">
        {interactions.map((opt, idx) => (
          <button
            key={opt.id}
            type="button"
            className={`context-pill ${idx === 0 ? 'context-pill-primary' : ''}`}
            disabled={Boolean(opt.disabled)}
            onClick={() => onExecute(opt.id)}
            aria-label={opt.detail ? `${opt.label} — ${opt.detail}` : opt.label}
            title={opt.detail ?? opt.label}
          >
            <span className="context-pill-icon" aria-hidden="true">
              {opt.icon}
            </span>
            <span className="context-pill-label">{opt.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
