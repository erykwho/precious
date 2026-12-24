import type { ReactNode } from 'react';
import { ActivityTransitionResult } from '@precious/core';
import {
  IconAlertTriangle,
  IconBolt,
  IconBriefcase,
  IconHeart,
  IconMoon,
  IconUtensils,
} from './icons';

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

  const deltas: Array<{ key: string; icon?: ReactNode; text: string }> = [];
  if (result) {
    if (result.moneyDelta > 0) {
      deltas.push({ key: 'money', text: `+$${result.moneyDelta}` });
    }
    if (result.energyDelta !== 0) {
      deltas.push({
        key: 'energy',
        icon: <IconBolt size={14} />,
        text: `${result.energyDelta > 0 ? '+' : ''}${result.energyDelta}`,
      });
    }
    if (result.hungerDelta !== 0) {
      deltas.push({
        key: 'hunger',
        icon: <IconUtensils size={14} />,
        text: `${result.hungerDelta > 0 ? '+' : ''}${result.hungerDelta}`,
      });
    }
    if (result.healthDelta !== 0) {
      deltas.push({
        key: 'health',
        icon: <IconHeart size={14} />,
        text: `${result.healthDelta > 0 ? '+' : ''}${result.healthDelta}`,
      });
    }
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
          {isInterrupted ? (
            <IconAlertTriangle size={32} />
          ) : isSleep ? (
            <IconMoon size={32} />
          ) : (
            <IconBriefcase size={32} />
          )}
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
              <div className="activity-transition-deltas">
                {deltas.map((d, idx) => (
                  <span key={d.key} className="activity-delta-chip">
                    {idx > 0 && <span className="clock-sep">·</span>}
                    {d.icon}
                    <span>{d.text}</span>
                  </span>
                ))}
              </div>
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
