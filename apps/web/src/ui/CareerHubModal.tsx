import {
  CAREER_TRACKS,
  CareerTrackId,
  FineStatusTier,
  GameSnapshot,
  HOME_UPGRADES,
  HomeUpgradeId,
  SKILL_CATALOG,
  VEHICLE_TIERS,
  VehicleTierId,
  WEEKLY_CAR_INSURANCE_COST,
  formatContractStop,
  getNextCareerRank,
  xpForLevel,
} from '@precious/core';
import { useState } from 'react';
import {
  HomeUpgradeIcon,
  IconBriefcase,
  IconHome,
  IconPackage,
  IconShield,
  IconSiren,
  IconTarget,
  IconX,
  ObjectiveIcon,
  SkillIcon,
} from './icons';

export type CareerHubTab = 'career' | 'deliveries' | 'upgrades';

export interface CareerHubModalProps {
  snapshot: GameSnapshot;
  initialTab?: CareerHubTab;
  onClose: () => void;
  onSelectCareerTrack?: (trackId: CareerTrackId) => void;
  onAcceptDelivery: (contractId: string) => void;
  onCancelDelivery: () => void;
  onBuyVehicleTier: (tierId: VehicleTierId) => void;
  onBuyHomeUpgrade: (upgradeId: HomeUpgradeId) => void;
  onToggleInsurance: () => void;
  onPayFines: () => void;
}

const FINE_TIER_LABELS: Record<FineStatusTier, string> = {
  regular: 'Regular',
  pendente: 'Pendente',
  atrasada: 'Atrasada',
  bloqueio: 'Bloqueio de Crédito',
};

export function CareerHubModal({
  snapshot,
  initialTab = 'career',
  onClose,
  onSelectCareerTrack,
  onAcceptDelivery,
  onCancelDelivery,
  onBuyVehicleTier,
  onBuyHomeUpgrade,
  onToggleInsurance,
  onPayFines,
}: CareerHubModalProps) {
  const [tab, setTab] = useState<CareerHubTab>(initialTab);
  const money = Math.round(snapshot.player.needs.money);
  const nextRank = getNextCareerRank(snapshot.skills.work.level);
  const fineTier = snapshot.fineStatusTier;
  const creditBlocked = fineTier === 'bloqueio';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Central de Carreira, Entregas e Melhorias"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card career-hub-card">
        <div className="modal-header">
          <div>
            <h2 className="ui-heading-inline">
              <IconBriefcase size={19} />
              <span>Carreira &amp; Vida</span>
            </h2>
            <p className="modal-subtitle">
              {snapshot.careerRank.label} · ${snapshot.careerSalary}/turno · Saldo ${money}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Fechar central de carreira"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="career-hub-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'career'}
            className={`career-hub-tab ${tab === 'career' ? 'active' : ''}`}
            onClick={() => setTab('career')}
          >
            <IconTarget size={15} />
            <span>Carreira</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'deliveries'}
            className={`career-hub-tab ${tab === 'deliveries' ? 'active' : ''}`}
            onClick={() => setTab('deliveries')}
          >
            <IconPackage size={15} />
            <span>Entregas{snapshot.activeDelivery ? ' •' : ''}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'upgrades'}
            className={`career-hub-tab ${tab === 'upgrades' ? 'active' : ''}`}
            onClick={() => setTab('upgrades')}
          >
            <IconHome size={15} />
            <span>Garagem</span>
          </button>
        </div>

        <div className="career-hub-body">
          {tab === 'career' && (
            <>
              <section className="career-section">
                <div className="career-rank-banner">
                  <div>
                    <strong>Cargo Atual: {snapshot.careerRank.label}</strong>
                    <div className="muted-sm">
                      Salário base: ${snapshot.careerSalary} por turno
                      {nextRank
                        ? ` · Próxima promoção: ${nextRank.label} ($${nextRank.salary}, Ofício Nv.${nextRank.minWorkLevel})`
                        : ' · Topo da carreira alcançado!'}
                    </div>
                  </div>
                </div>
              </section>

              {onSelectCareerTrack && (
                <section className="career-section">
                  <h3>Trilha de Carreira</h3>
                  <div className="career-track-grid">
                    {CAREER_TRACKS.map((track) => {
                      const active = snapshot.careerTrack === track.id;
                      return (
                        <button
                          key={track.id}
                          type="button"
                          className={`career-track-btn ${active ? 'active' : ''}`}
                          onClick={() => onSelectCareerTrack(track.id)}
                        >
                          <strong>{track.label}</strong>
                          <span className="muted-sm">{track.description}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="career-section">
                <h3>Metas Diárias (Dia {snapshot.clock.day})</h3>
                <div className="career-list">
                  {snapshot.dailyObjectives.map((obj) => {
                    const pct = Math.min(100, Math.round((obj.progress / obj.target) * 100));
                    return (
                      <div
                        key={obj.id}
                        className={`career-item ${obj.completed ? 'completed' : ''}`}
                      >
                        <div className="career-item-head">
                          <span className="ui-inline-row">
                            <ObjectiveIcon id={obj.id} completed={obj.completed} size={15} />
                            <span>{obj.title}</span>
                          </span>
                          <span className="career-reward">+${obj.rewardMoney}</span>
                        </div>
                        <div className="career-bar-track">
                          <div className="career-bar-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="muted-sm">
                          {Math.floor(obj.progress)}/{obj.target} · +{obj.rewardXp} XP
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="career-section">
                <h3>Habilidades</h3>
                <div className="career-list">
                  {SKILL_CATALOG.map((meta) => {
                    const sk = snapshot.skills[meta.id];
                    const curFloor = xpForLevel(sk.level);
                    const nextGoal = sk.level >= 10 ? curFloor : xpForLevel(sk.level + 1);
                    const span = Math.max(1, nextGoal - curFloor);
                    const pct =
                      sk.level >= 10
                        ? 100
                        : Math.max(0, Math.min(100, Math.round(((sk.xp - curFloor) / span) * 100)));
                    return (
                      <div key={meta.id} className="career-item">
                        <div className="career-item-head">
                          <span className="ui-inline-row">
                            <SkillIcon id={meta.id} size={15} />
                            <span>{meta.label}</span>
                          </span>
                          <span className="career-level-pill">Nv. {sk.level}</span>
                        </div>
                        <div className="career-bar-track">
                          <div className="career-bar-fill skill" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="muted-sm">{meta.description}</div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}

          {tab === 'deliveries' && (
            <section className="career-section">
              {snapshot.activeDelivery ? (
                <div className="career-item active-delivery-card">
                  <div className="career-item-head">
                    <strong className="ui-inline-row">
                      <IconPackage size={15} />
                      <span>
                        {snapshot.activeDelivery.pickedUp
                          ? `Em trânsito: ${snapshot.activeDelivery.toName}`
                          : `Coletar em: ${snapshot.activeDelivery.fromName}`}
                      </span>
                    </strong>
                    <span className="career-reward">+${snapshot.activeDelivery.payout}</span>
                  </div>
                  <p className="muted-sm">
                    {snapshot.activeDelivery.pickedUp
                      ? `Etapa 2/2 · Entregar em ${formatContractStop(snapshot.activeDelivery.toName, snapshot.activeDelivery.toCityName)}`
                      : `Etapa 1/2 · Retirar carga em ${formatContractStop(snapshot.activeDelivery.fromName, snapshot.activeDelivery.fromCityName)}`}
                    {' · '}
                    {snapshot.activeDelivery.cargoLabel}
                  </p>
                  <p className="muted-sm">
                    Integridade: {Math.round(snapshot.activeDelivery.cargoIntegrity ?? 100)}%
                    {snapshot.activeDelivery.deadlineMinute !== undefined
                      ? (() => {
                          const remMin = Math.round(
                            snapshot.activeDelivery.deadlineMinute - snapshot.clock.elapsedMinutes,
                          );
                          return remMin >= 0
                            ? ` · Prazo: ${Math.floor(remMin / 60)}h${String(remMin % 60).padStart(2, '0')}m`
                            : ' · Atrasada (pagamento 70%)';
                        })()
                      : ''}
                    {snapshot.activeDelivery.fragile
                      ? (snapshot.activeDelivery.cargoIntegrity ?? 100) < 50
                        ? ' · Carga frágil (bônus perdido)'
                        : (snapshot.activeDelivery.cargoIntegrity ?? 100) < 85
                          ? ` · Frágil (metade do bônus: +$${Math.round(snapshot.activeDelivery.fragileBonus * 0.5)})`
                          : ` · Frágil (+$${snapshot.activeDelivery.fragileBonus} se intacto)`
                      : ''}
                  </p>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={onCancelDelivery}
                  >
                    Cancelar Entrega
                  </button>
                </div>
              ) : (
                <p className="muted-sm">
                  Aceite um contrato, retire a carga na origem e entregue no destino (bônus extra em chuva/tempestade).
                </p>
              )}

              <h3>Contratos Disponíveis</h3>
              <div className="career-list">
                {snapshot.availableDeliveries.map((c) => {
                  const isActive = snapshot.activeDelivery?.id === c.id;
                  return (
                    <div key={c.id} className={`career-item ${isActive ? 'completed' : ''}`}>
                      <div className="career-item-head">
                        <strong>{c.title}</strong>
                        <span className="career-reward">
                          ${c.payout}
                          {c.fragile ? ` (+$${c.fragileBonus})` : ''}
                        </span>
                      </div>
                      <div className="muted-sm">
                        {c.cargoLabel} · {formatContractStop(c.fromName, c.fromCityName)} →{' '}
                        {formatContractStop(c.toName, c.toCityName)} ({c.distanceTiles} tiles)
                      </div>
                      {!isActive && (
                        <button
                          type="button"
                          className="primary-btn career-action-btn"
                          disabled={snapshot.activeDelivery !== null}
                          onClick={() => onAcceptDelivery(c.id)}
                        >
                          Aceitar Entrega
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {tab === 'upgrades' && (
            <>
              <section className="career-section">
                <div className={`career-item ${snapshot.unpaidFines > 0 ? 'fine-alert-card' : ''}`}>
                  <div className="career-item-head">
                    <strong className="ui-inline-row">
                      <IconSiren size={15} />
                      <span>Situação de Multas</span>
                    </strong>
                    <span className={`fine-status-badge ${fineTier}`}>
                      {FINE_TIER_LABELS[fineTier]}
                    </span>
                  </div>
                  {snapshot.unpaidFines > 0 ? (
                    <>
                      <div className="muted-sm">
                        Total devido: <strong className="career-fine-amt">${snapshot.unpaidFines}</strong>
                        {snapshot.fineOverdueDays > 0
                          ? ` · ${snapshot.fineOverdueDays} dia(s) em atraso`
                          : ''}
                        {creditBlocked
                          ? ' · Compras bloqueadas e 20% do turno retido até quitar.'
                          : fineTier === 'atrasada'
                            ? ' · Sujeito a juros semanais (+10%) e blitz.'
                            : ''}
                      </div>
                      <button
                        type="button"
                        className="primary-btn career-action-btn"
                        disabled={money <= 0}
                        onClick={onPayFines}
                      >
                        Quitar Multas (${Math.min(money, snapshot.unpaidFines)})
                      </button>
                    </>
                  ) : (
                    <div className="muted-sm">Nenhuma pendência no seu registro.</div>
                  )}
                </div>
              </section>

              <section className="career-section">
                <h3>Seguro Automotivo</h3>
                <div className="career-item">
                  <div className="career-item-head">
                    <span className="ui-inline-row">
                      <IconShield size={15} />
                      <span>Cobertura Semanal (-50% reparos)</span>
                    </span>
                    <span className="career-level-pill">${WEEKLY_CAR_INSURANCE_COST}/sem</span>
                  </div>
                  <button
                    type="button"
                    className={snapshot.hasCarInsurance ? 'secondary-btn career-action-btn' : 'primary-btn career-action-btn'}
                    onClick={onToggleInsurance}
                  >
                    {snapshot.hasCarInsurance ? 'Seguro Ativo (Cancelar)' : 'Ativar Seguro'}
                  </button>
                </div>
              </section>

              <section className="career-section">
                <h3>Veículos</h3>
                <div className="career-list">
                  {VEHICLE_TIERS.map((tier) => {
                    const owned = snapshot.ownedVehicleTiers.includes(tier.id);
                    const equipped = snapshot.vehicleTierId === tier.id;
                    return (
                      <div key={tier.id} className={`career-item ${equipped ? 'completed' : ''}`}>
                        <div className="career-item-head">
                          <strong>{tier.name}</strong>
                          <span className="career-reward">
                            {equipped ? 'Em uso' : owned ? 'Seu' : `$${tier.price}`}
                          </span>
                        </div>
                        <div className="muted-sm">
                          {tier.description}
                          {tier.topSpeedBonus > 0 ? ` · +${Math.round(tier.topSpeedBonus * 3.6)} km/h` : ''}
                        </div>
                        {!equipped && (
                          <button
                            type="button"
                            className="primary-btn career-action-btn"
                            disabled={!owned && (money < tier.price || creditBlocked)}
                            onClick={() => onBuyVehicleTier(tier.id)}
                          >
                            {owned
                              ? 'Usar Veículo'
                              : creditBlocked
                                ? 'Bloqueado (Multas)'
                                : `Comprar ($${tier.price})`}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="career-section">
                <h3>Melhorias da Casa</h3>
                <div className="career-list">
                  {HOME_UPGRADES.map((up) => {
                    const installed = snapshot.homeUpgrades.includes(up.id);
                    return (
                      <div key={up.id} className={`career-item ${installed ? 'completed' : ''}`}>
                        <div className="career-item-head">
                          <strong className="ui-inline-row">
                            <HomeUpgradeIcon id={up.id} size={15} />
                            <span>{up.name}</span>
                          </strong>
                          <span className="career-reward">{installed ? 'Instalado' : `$${up.price}`}</span>
                        </div>
                        <div className="muted-sm">{up.description}</div>
                        {!installed && (
                          <button
                            type="button"
                            className="primary-btn career-action-btn"
                            disabled={money < up.price || creditBlocked}
                            onClick={() => onBuyHomeUpgrade(up.id)}
                          >
                            {creditBlocked ? 'Bloqueado (Multas)' : `Instalar ($${up.price})`}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
