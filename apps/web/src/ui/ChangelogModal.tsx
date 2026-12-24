import { APP_VERSION, CHANGELOG_ENTRIES } from '../changelog/changelogData';
import { IconScroll, IconX } from './icons';

interface ChangelogModalProps {
  onClose: () => void;
}

export function ChangelogModal({ onClose }: ChangelogModalProps) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Histórico de mudanças e versão"
      onClick={onClose}
    >
      <div
        className="modal-card memorial-card changelog-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="memorial-header">
          <div className="changelog-title-group">
            <h2 className="ui-heading-inline">
              <IconScroll size={18} />
              <span>Novidades</span>
            </h2>
            <span className="changelog-current-pill">Versão atual: v{APP_VERSION}</span>
          </div>
          <button
            type="button"
            className="icon-btn small-icon"
            onClick={onClose}
            aria-label="Fechar histórico de mudanças"
          >
            <IconX size={18} />
          </button>
        </div>

        <ul className="changelog-list">
          {CHANGELOG_ENTRIES.map((entry, idx) => (
            <li
              key={entry.version}
              className={`changelog-entry ${idx === 0 ? 'changelog-entry-latest' : ''}`}
            >
              <div className="changelog-entry-header">
                <span className="changelog-version">v{entry.version}</span>
                <span className="changelog-date">{entry.date}</span>
              </div>
              <div className="changelog-title">{entry.title}</div>
              <ul className="changelog-bullets">
                {entry.highlights.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
