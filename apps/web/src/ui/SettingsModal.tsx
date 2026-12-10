import { APP_VERSION } from '../changelog/changelogData';

interface SettingsModalProps {
  minimapVisible: boolean;
  showLogs: boolean;
  memorialCount: number;
  canInstallPwa: boolean;
  updatingApp: boolean;
  onToggleMinimap: () => void;
  onToggleLogs: () => void;
  onOpenWorldMap: () => void;
  onOpenMemorial: () => void;
  onOpenChangelog: () => void;
  onRequestNewLife: () => void;
  onForceUpdate: () => void;
  onInstallPwa: () => void;
  onClose: () => void;
}

export function SettingsModal({
  minimapVisible,
  showLogs,
  memorialCount,
  canInstallPwa,
  updatingApp,
  onToggleMinimap,
  onToggleLogs,
  onOpenWorldMap,
  onOpenMemorial,
  onOpenChangelog,
  onRequestNewLife,
  onForceUpdate,
  onInstallPwa,
  onClose,
}: SettingsModalProps) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Configurações"
      onClick={onClose}
    >
      <div className="modal-card settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <h2>⚙ Configurações</h2>
          <button
            type="button"
            className="icon-btn small-icon"
            onClick={onClose}
            aria-label="Fechar configurações"
          >
            ✕
          </button>
        </div>

        <div className="settings-section">
          <div className="settings-section-title">Interface</div>
          <button type="button" className="settings-row" onClick={onToggleMinimap}>
            <span>📍 Mini Mapa</span>
            <span className={`settings-pill ${minimapVisible ? 'on' : 'off'}`}>
              {minimapVisible ? 'Visível' : 'Oculto'}
            </span>
          </button>
          <button type="button" className="settings-row" onClick={onToggleLogs}>
            <span>💬 Avisos na tela</span>
            <span className={`settings-pill ${showLogs ? 'on' : 'off'}`}>
              {showLogs ? 'Visível' : 'Oculto'}
            </span>
          </button>
        </div>

        <div className="settings-section">
          <div className="settings-section-title">Mundo &amp; Vida</div>
          <button
            type="button"
            className="settings-row"
            onClick={() => {
              onClose();
              onOpenWorldMap();
            }}
          >
            <span>🗺 Mapa das 3 Cidades</span>
            <span className="settings-chevron">›</span>
          </button>
          <button
            type="button"
            className="settings-row"
            onClick={() => {
              onClose();
              onOpenMemorial();
            }}
          >
            <span>🪦 Memorial de Vidas</span>
            <span className="settings-meta">
              {memorialCount > 0 ? `${memorialCount} ›` : '›'}
            </span>
          </button>
          <button
            type="button"
            className="settings-row settings-row-danger"
            onClick={() => {
              onClose();
              onRequestNewLife();
            }}
          >
            <span>✦ Iniciar Nova Vida</span>
            <span className="settings-chevron">›</span>
          </button>
        </div>

        <div className="settings-section">
          <div className="settings-section-title">Sistema</div>
          <button
            type="button"
            className="settings-row"
            onClick={() => {
              onClose();
              onOpenChangelog();
            }}
          >
            <span>📜 Histórico &amp; Versão</span>
            <span className="settings-meta">v{APP_VERSION} ›</span>
          </button>
          <button
            type="button"
            className="settings-row"
            onClick={onForceUpdate}
            disabled={updatingApp}
          >
            <span>{updatingApp ? '↻ Atualizando...' : '↻ Forçar Atualização'}</span>
            <span className="settings-chevron">›</span>
          </button>
          {canInstallPwa && (
            <button
              type="button"
              className="settings-row settings-row-accent"
              onClick={() => {
                onClose();
                onInstallPwa();
              }}
            >
              <span>📲 Instalar Aplicativo</span>
              <span className="settings-chevron">›</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
