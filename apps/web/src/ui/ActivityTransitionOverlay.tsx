import { ActivityTransitionResult } from '@precious/core';

export interface ActivityTransitionView {
  phase: 'entering' | 'summary' | 'exiting';
  actionKind: 'bed' | 'home' | 'work';
  poiName: string;
  result: ActivityTransitionResult | null;
}

interface ActivityTransitionOverlayProps {
  transition: ActivityTransitionView;
  onDismiss: () => void;
}

export function ActivityTransitionOverlay({
  transition,
  onDismiss,
}: ActivityTransitionOverlayProps) {
  const isSleep = transition.actionKind === 'bed' || transition.actionKind === 'home';
  const icon = isSleep ? '🌙' : '💼';
  const result = transition.result;

  const isInterrupted = result !== null && result.outcome !== 'completed';
  const title = !result
    ? isSleep
      ? 'Dormindo...'
      : `Trabalhando em ${transition.poiName}...`
    : result.outcome === 'completed'
      ? isSleep
        ? 'Descanso concluído'
        : 'Turno concluído'
      : result.outcome === 'interrupted_critical'
        ? isSleep
          ? 'Você acordou em alerta'
          : 'Trabalho interrompido'
        : 'Atividade interrompida';

  const deltas: string[] = [];
  if (result) {
    if (result.moneyDelta > 0) deltas.push(`+$${result.moneyDelta}`);
    if (result.energyDelta !== 0)
      deltas.push(`${result.energyDelta > 0 ? '+' : ''}${result.energyDelta}⚡`);
    if (result.hungerDelta !== 0)
      deltas.push(`${result.hungerDelta > 0 ? '+' : ''}${result.hungerDelta}🍽`);
    if (result.healthDelta !== 0)
      deltas.push(`${result.healthDelta > 0 ? '+' : ''}${result.healthDelta}♥`);
  }

  return (
    <div
      className={`activity-transition-overlay phase-${transition.phase}`}
      role="status"
      aria-live="polite"
      onClick={result ? onDismiss : undefined}
    >
      <div className={`activity-transition-card ${isInterrupted ? 'interrupted' : ''}`}>
        <div className="activity-transition-icon" aria-hidden="true">
          {isInterrupted ? '⚠' : icon}
        </div>
        <div className="activity-transition-title">{title}</div>
        {result ? (
          <>
            <div className="activity-transition-time">
              {result.startDay !== result.endDay
                ? `D${result.startDay} ${result.startTime} → D${result.endDay} ${result.endTime}`
                : `${result.startTime} → ${result.endTime}`}
            </div>
            {deltas.length > 0 && (
              <div className="activity-transition-deltas">{deltas.join(' · ')}</div>
            )}
            <div className="activity-transition-hint">Toque para continuar</div>
          </>
        ) : (
          <div className="activity-transition-sub">Avançando o tempo...</div>
        )}
      </div>
    </div>
  );
}
