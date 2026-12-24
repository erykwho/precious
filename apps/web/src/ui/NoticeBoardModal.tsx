import type { ActiveNotice } from '@precious/core';
import { IconPinBoard, IconX } from './icons';

export interface NoticeBoardModalProps {
  notice: ActiveNotice;
  onClose: () => void;
}

export function NoticeBoardModal({ notice, onClose }: NoticeBoardModalProps) {
  return (
    <div
      className="interaction-dock-layer"
      role="dialog"
      aria-modal="false"
      aria-label={notice.title}
    >
      <div className="interaction-sheet notice-sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="interaction-sheet-header">
          <strong className="interaction-sheet-title ui-heading-inline">
            <IconPinBoard size={17} />
            <span>{notice.title}</span>
          </strong>
          <button
            type="button"
            className="interaction-close-btn"
            onClick={onClose}
            aria-label="Fechar mural"
          >
            <IconX size={18} />
          </button>
        </div>

        <ul className="notice-list">
          {notice.lines.map((line, idx) => (
            <li key={idx} className="notice-card">
              {line}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
