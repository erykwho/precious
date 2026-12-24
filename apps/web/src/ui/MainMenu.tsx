import { useMemo, useState } from 'react';
import {
  BODY_BUILD_LABELS,
  FIXED_CITIES,
  GameSnapshot,
  HAIR_STYLE_LABELS,
  generatePlayerAppearance,
} from '@precious/core';
import { APP_VERSION } from '../changelog/changelogData';
import { CharacterPortrait } from './CharacterPortrait';
import {
  IconDice,
  IconMonument,
  IconMoveRight,
  IconScroll,
  IconSettings,
  IconSparkles,
  IconX,
} from './icons';

interface MainMenuProps {
  activeSaveSnapshot: GameSnapshot | null;
  memorialCount: number;
  onContinue: () => void;
  onStartNewLifeWithSeed: (seed: string) => void;
  onOpenMemorial: () => void;
  onOpenSettings: () => void;
  onOpenChangelog: () => void;
}

function makeCandidateSeed(): string {
  return `vida-${Math.random().toString(36).slice(2, 8)}`;
}

export function MainMenu({
  activeSaveSnapshot,
  memorialCount,
  onContinue,
  onStartNewLifeWithSeed,
  onOpenMemorial,
  onOpenSettings,
  onOpenChangelog,
}: MainMenuProps) {
  const [creatingNew, setCreatingNew] = useState(false);
  const [seedInput, setSeedInput] = useState<string>(() => makeCandidateSeed());

  const cleanSeed = seedInput.trim() || 'vida-aurora';
  const candidateAppearance = useMemo(() => generatePlayerAppearance(cleanSeed), [cleanSeed]);

  const activeCityName = useMemo(() => {
    if (!activeSaveSnapshot) return null;
    const id = activeSaveSnapshot.currentContainingCityId;
    if (!id) return 'Estrada / Área Rural';
    return FIXED_CITIES.find((c) => c.id === id)?.name ?? 'Vila Aurora';
  }, [activeSaveSnapshot]);

  const hasAliveSave = activeSaveSnapshot !== null && activeSaveSnapshot.status === 'alive';

  return (
    <div
      className={`main-menu-overlay ${creatingNew ? 'is-creating' : ''}`}
      role="region"
      aria-label="Menu Principal Precious"
    >
      <div className="main-menu-scrim" aria-hidden="true" />

      <div className="main-menu-shell">
        {!creatingNew ? (
          <div className="main-menu-frameless">
            <header className="main-menu-brand">
              <div className="main-menu-eyebrow">EDIÇÃO INDIE · TRÊS CIDADES VIVAS</div>
              <h1 className="main-menu-title">PRECIOUS</h1>
              <div className="main-menu-accent-rule" aria-hidden="true" />
              <p className="main-menu-tagline">
                Cada dia é único. Construa sua rotina, crie laços e sobreviva entre Vila Aurora,
                Porto Sol e Serra Verde.
              </p>
            </header>

            <div className="main-menu-actions">
              {hasAliveSave && activeSaveSnapshot && (
                <button
                  type="button"
                  className="main-menu-continue-card"
                  onClick={onContinue}
                >
                  <CharacterPortrait
                    appearance={activeSaveSnapshot.player.appearance}
                    ageYears={activeSaveSnapshot.clock.ageYears}
                    mood="warm"
                    size="md"
                    seedKey={activeSaveSnapshot.seed}
                    alt="Retrato da vida atual"
                  />
                  <div className="main-menu-continue-meta">
                    <span className="main-menu-continue-label">Continuar Vida</span>
                    <span className="main-menu-continue-sub">
                      Dia {activeSaveSnapshot.clock.day} · {activeSaveSnapshot.clock.ageYears}a ·{' '}
                      {activeCityName} · ${Math.round(activeSaveSnapshot.player.needs.money)}
                    </span>
                  </div>
                  <span className="main-menu-continue-arrow" aria-hidden="true">
                    <IconMoveRight size={18} />
                  </span>
                </button>
              )}

              <button
                type="button"
                className={`main-menu-btn ${hasAliveSave ? 'secondary' : 'primary'}`}
                onClick={() => {
                  setSeedInput(makeCandidateSeed());
                  setCreatingNew(true);
                }}
              >
                <IconSparkles size={17} />
                <span>Nova Vida</span>
              </button>

              <nav className="main-menu-secondary-row" aria-label="Menu secundário">
                <button type="button" className="main-menu-ghost-btn" onClick={onOpenMemorial}>
                  <IconMonument size={16} />
                  <span>Memorial</span>
                  {memorialCount > 0 && <span className="main-menu-pill">{memorialCount}</span>}
                </button>
                <button type="button" className="main-menu-ghost-btn" onClick={onOpenSettings}>
                  <IconSettings size={16} />
                  <span>Configurações</span>
                </button>
              </nav>
            </div>

            <footer className="main-menu-footer">
              <button
                type="button"
                className="main-menu-version-btn"
                onClick={onOpenChangelog}
                aria-label={`Versão ${APP_VERSION} — ver novidades`}
              >
                <IconScroll size={13} />
                <span>v{APP_VERSION}</span>
              </button>
              <span className="main-menu-footer-sep main-menu-footer-sep-desktop" aria-hidden="true">
                ·
              </span>
              <span className="main-menu-footer-meta">
                <span className="main-menu-footer-item">Toque / Mouse / WASD</span>
                <span className="main-menu-footer-sep" aria-hidden="true">
                  ·
                </span>
                <span className="main-menu-footer-item">Offline-first</span>
              </span>
            </footer>
          </div>
        ) : (
          <div className="new-life-preview-card">
            <div className="new-life-preview-header">
              <h2>Nova Identidade</h2>
              <button
                type="button"
                className="icon-btn small-icon"
                aria-label="Voltar ao menu principal"
                onClick={() => setCreatingNew(false)}
              >
                <IconX size={18} />
              </button>
            </div>

            <div className="new-life-identity-row">
              <CharacterPortrait
                appearance={candidateAppearance}
                ageYears={18}
                mood="neutral"
                size="xl"
                seedKey={cleanSeed}
                alt="Prévia do novo personagem"
              />
              <div className="new-life-traits">
                <div className="new-life-trait-chips">
                  <span className="trait-chip">18 anos</span>
                  <span className="trait-chip">
                    {BODY_BUILD_LABELS[candidateAppearance.bodyBuild]}
                  </span>
                  <span className="trait-chip">
                    {HAIR_STYLE_LABELS[candidateAppearance.hairStyle]}
                  </span>
                  <span className="trait-chip">
                    {Math.round(candidateAppearance.heightScale * 174)} cm
                  </span>
                  {candidateAppearance.glasses !== 'none' && (
                    <span className="trait-chip">Óculos</span>
                  )}
                  {candidateAppearance.facialHair !== 'none' && (
                    <span className="trait-chip">
                      {candidateAppearance.facialHair === 'mustache'
                        ? 'Bigode'
                        : candidateAppearance.facialHair === 'stubble'
                          ? 'Barba por fazer'
                          : 'Barba'}
                    </span>
                  )}
                </div>
                <label className="new-life-seed-label">
                  <span>Seed do Mundo</span>
                  <div className="new-life-seed-row">
                    <input
                      type="text"
                      className="new-life-seed-input"
                      value={seedInput}
                      maxLength={32}
                      placeholder="vida-custom"
                      onChange={(e) => setSeedInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="new-life-reroll-btn"
                      aria-label="Sortear nova aparência e seed"
                      title="Sortear"
                      onClick={() => setSeedInput(makeCandidateSeed())}
                    >
                      <IconDice size={19} />
                    </button>
                  </div>
                </label>
              </div>
            </div>

            <div className="confirm-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setCreatingNew(false)}
              >
                Voltar
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => onStartNewLifeWithSeed(cleanSeed)}
              >
                Começar Esta Vida
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
