import { IconFootprints, IconHome, IconMessage, IconX } from './icons';

interface OnboardingCardProps {
  onDismiss: () => void;
}

export function OnboardingCard({ onDismiss }: OnboardingCardProps) {
  return (
    <aside className="onboarding-card" role="dialog" aria-modal="false" aria-label="Guia rápido">
      <div className="onboarding-header">
        <strong>Bem-vindo a Vila Aurora</strong>
        <button
          type="button"
          className="onboarding-close-btn"
          onClick={onDismiss}
          aria-label="Fechar guia rápido"
        >
          <IconX size={18} />
        </button>
      </div>
      <ul className="onboarding-list">
        <li>
          <span className="onboarding-icon" aria-hidden="true">
            <IconFootprints size={16} />
          </span>
          <span>
            <strong>Mover:</strong> toque/arraste no mapa (ou <code>WASD</code>). Toque no carro
            azul para dirigir entre as 3 cidades.
          </span>
        </li>
        <li>
          <span className="onboarding-icon" aria-hidden="true">
            <IconHome size={16} />
          </span>
          <span>
            <strong>Sobreviver:</strong> descanse na cama, compre comida no Mercado e trabalhe em
            Porto Sol para pagar as contas semanais.
          </span>
        </li>
        <li>
          <span className="onboarding-icon" aria-hidden="true">
            <IconMessage size={16} />
          </span>
          <span>
            <strong>Viver:</strong> converse com moradores, explore interiores e acompanhe seus
            sinais vitais e marcos de vida.
          </span>
        </li>
      </ul>
      <button type="button" className="primary-btn onboarding-cta" onClick={onDismiss}>
        Entendi — Começar
      </button>
    </aside>
  );
}
