import type { ActiveNotice } from '@precious/core';

export interface NoticeBoardModalProps {
  notice: ActiveNotice;
  onClose: () => void;
}

export function NoticeBoardModal({ notice, onClose }: NoticeBoardModalProps) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={notice.title}>
      <div className="modal-card memorial-card">
        <div className="memorial-header">
          <h2>📌 {notice.title}</h2>
          <button
            type="button"
            className="icon-btn small-icon"
            onClick={onClose}
            aria-label="Fechar mural"
          >
            ✕
          </button>
        </div>

        <ul className="notice-list">
          {notice.lines.map((line, idx) => (
            <li key={idx} className="notice-card">
              {line}
            </li>
          ))}
        </ul>

        <button type="button" className="primary-btn" onClick={onClose}>
          Fechar
        </button>
      </div>
    </div>
  );
}
