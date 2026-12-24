import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react';
import {
  ISO_DEFAULT_PITCH as DEFAULT_PITCH,
  ISO_DEFAULT_YAW as DEFAULT_YAW,
  ISO_MAX_PITCH as MAX_PITCH,
  normalizeYaw,
  shortestAngleDelta,
} from '../engine3d/worldCoords';
import {
  IconArrowDown,
  IconArrowUp,
  IconCrosshair,
  IconRotateCcw,
  IconRotateCw,
} from './icons';

export interface CameraCompassProps {
  yaw: number;
  pitch: number;
  leadingSlot?: ReactNode;
  onRotateBy: (deltaYaw: number, deltaPitch: number) => void;
  onSetAngles: (yaw: number, pitch: number) => void;
  onResetView: () => void;
}

type OrbitAction = 'yaw_left' | 'yaw_right' | 'pitch_up' | 'pitch_down';

const TAP_YAW_STEP_RAD = (15 * Math.PI) / 180;
const TAP_PITCH_STEP_RAD = (10 * Math.PI) / 180;
const HOLD_YAW_SPEED_RAD_S = (95 * Math.PI) / 180;
const HOLD_PITCH_SPEED_RAD_S = (55 * Math.PI) / 180;
const HOLD_DELAY_MS = 160;
const DEFAULT_ANGLE_EPSILON = 0.008; // ~0.46°

const ORBIT_DELTAS: Record<
  OrbitAction,
  { tapYaw: number; tapPitch: number; holdYaw: number; holdPitch: number }
> = {
  yaw_left: {
    tapYaw: -TAP_YAW_STEP_RAD,
    tapPitch: 0,
    holdYaw: -HOLD_YAW_SPEED_RAD_S,
    holdPitch: 0,
  },
  yaw_right: {
    tapYaw: TAP_YAW_STEP_RAD,
    tapPitch: 0,
    holdYaw: HOLD_YAW_SPEED_RAD_S,
    holdPitch: 0,
  },
  pitch_up: {
    tapYaw: 0,
    tapPitch: -TAP_PITCH_STEP_RAD,
    holdYaw: 0,
    holdPitch: -HOLD_PITCH_SPEED_RAD_S,
  },
  pitch_down: {
    tapYaw: 0,
    tapPitch: TAP_PITCH_STEP_RAD,
    holdYaw: 0,
    holdPitch: HOLD_PITCH_SPEED_RAD_S,
  },
};

export function CameraCompass({
  yaw,
  pitch,
  leadingSlot,
  onRotateBy,
  onSetAngles,
  onResetView,
}: CameraCompassProps) {
  const [expanded, setExpanded] = useState(false);
  const [activeAction, setActiveAction] = useState<OrbitAction | null>(null);

  const onRotateByRef = useRef(onRotateBy);
  onRotateByRef.current = onRotateBy;

  const holdRef = useRef<{
    action: OrbitAction | null;
    pointerId: number | null;
    startTime: number;
    lastTime: number;
    didHold: boolean;
    rafId: number;
  }>({
    action: null,
    pointerId: null,
    startTime: 0,
    lastTime: 0,
    didHold: false,
    rafId: 0,
  });

  const stopHold = useCallback((applyTapStep: boolean) => {
    const hold = holdRef.current;
    if (hold.rafId !== 0) {
      cancelAnimationFrame(hold.rafId);
      hold.rafId = 0;
    }
    const action = hold.action;
    const didHold = hold.didHold;

    hold.action = null;
    hold.pointerId = null;
    hold.didHold = false;
    setActiveAction(null);

    if (applyTapStep && action && !didHold) {
      const spec = ORBIT_DELTAS[action];
      onRotateByRef.current(spec.tapYaw, spec.tapPitch);
    }
  }, []);

  useEffect(() => {
    const handleBlur = () => stopHold(false);
    const handleVisibility = () => {
      if (document.hidden) {
        stopHold(false);
      }
    };
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibility);
      stopHold(false);
    };
  }, [stopHold]);

  useEffect(() => {
    if (!expanded) {
      stopHold(false);
    }
  }, [expanded, stopHold]);

  const startHold = useCallback(
    (action: OrbitAction) => (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) {
        return;
      }
      e.stopPropagation();
      e.preventDefault();
      stopHold(false);

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic or non-capturable pointers
      }

      const now = performance.now();
      const hold = holdRef.current;
      hold.action = action;
      hold.pointerId = e.pointerId;
      hold.startTime = now;
      hold.lastTime = now;
      hold.didHold = false;
      setActiveAction(action);

      const tick = (frameNow: number) => {
        if (hold.action !== action) {
          return;
        }
        const elapsed = frameNow - hold.startTime;
        const dt = Math.min(Math.max(0, (frameNow - hold.lastTime) / 1000), 0.05);
        hold.lastTime = frameNow;

        if (elapsed >= HOLD_DELAY_MS) {
          hold.didHold = true;
          const spec = ORBIT_DELTAS[action];
          onRotateByRef.current(spec.holdYaw * dt, spec.holdPitch * dt);
        }

        hold.rafId = requestAnimationFrame(tick);
      };

      hold.rafId = requestAnimationFrame(tick);
    },
    [stopHold],
  );

  const endHold = useCallback(
    (applyTapStep: boolean) => (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      if (holdRef.current.pointerId === null || holdRef.current.pointerId === e.pointerId) {
        stopHold(applyTapStep);
      }
    },
    [stopHold],
  );

  const handleOrbitKeyDown = useCallback(
    (action: OrbitAction) => (e: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        const spec = ORBIT_DELTAS[action];
        onRotateByRef.current(spec.tapYaw, spec.tapPitch);
      }
    },
    [],
  );

  const normYaw = normalizeYaw(yaw);
  const yawDeg = Math.round((normYaw * 180) / Math.PI) % 360;
  const pitchDeg = Math.round((pitch * 180) / Math.PI);
  const CARDINALS = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'] as const;
  const headingDeg = (360 - yawDeg) % 360;
  const cardinal = CARDINALS[Math.round(headingDeg / 45) % 8] ?? 'N';

  const isModified =
    Math.abs(shortestAngleDelta(normYaw, DEFAULT_YAW)) > DEFAULT_ANGLE_EPSILON ||
    Math.abs(pitch - DEFAULT_PITCH) > DEFAULT_ANGLE_EPSILON;
  const isTopDown = Math.abs(pitch - MAX_PITCH) < 0.04;

  // True North (0, -1) in screen space projects to (+sin(yaw), -cos(yaw)),
  // which is an exact clockwise SVG rotation of +yaw degrees from straight up.
  const needleRotationDeg = (normYaw * 180) / Math.PI;
  const northGlyphX = 19 + Math.sin(normYaw) * 12.6;
  const northGlyphY = 19 - Math.cos(normYaw) * 12.6;

  return (
    <div
      className="camera-compass-anchor"
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      role="region"
      aria-label="Controles de rotação da câmera"
    >
      <div className="camera-compass-row">
        {leadingSlot}
        <button
          type="button"
          className={`compass-btn ${isModified ? 'modified' : ''} ${expanded ? 'expanded' : ''}`}
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-label={
            expanded
              ? 'Fechar controles de rotação do mapa'
              : 'Abrir controles de rotação do mapa'
          }
          title={`Bússola (Giro ${yawDeg}° ${cardinal} · Incl. ${pitchDeg}°)`}
        >
          <svg
            className="compass-dial-svg"
            viewBox="0 0 38 38"
            width="36"
            height="36"
            aria-hidden="true"
          >
            <circle className="compass-ring" cx="19" cy="19" r="16.5" />
            <g transform={`rotate(${needleRotationDeg.toFixed(1)} 19 19)`}>
              {/* Subtle E/S/W cardinal ticks on the dial rim */}
              <line x1="33.5" y1="19" x2="35.3" y2="19" stroke="rgba(242,232,214,0.42)" strokeWidth="1.1" strokeLinecap="round" />
              <line x1="19" y1="33.5" x2="19" y2="35.3" stroke="rgba(242,232,214,0.42)" strokeWidth="1.1" strokeLinecap="round" />
              <line x1="2.7" y1="19" x2="4.5" y2="19" stroke="rgba(242,232,214,0.42)" strokeWidth="1.1" strokeLinecap="round" />
              {/* North needle (crimson) */}
              <polygon points="19,10.5 22,19 19,17.3 16,19" fill="#d96b6b" />
              {/* South needle (parchment muted) */}
              <polygon points="19,28.5 22,19 19,20.7 16,19" fill="#938a7c" fillOpacity="0.72" />
            </g>
            {/* Upright rotating North glyph synced with the red needle */}
            <text
              x={northGlyphX.toFixed(1)}
              y={(northGlyphY + 2.3).toFixed(1)}
              textAnchor="middle"
              fill="#f3b2b2"
              fontSize="6.6"
              fontWeight="800"
              fontFamily="var(--font-sans)"
            >
              N
            </text>
            <circle cx="19" cy="19" r="2.1" fill="#f4efe6" stroke="#0d0f12" strokeWidth="0.9" />
          </svg>
        </button>

        {isModified && (
          <button
            type="button"
            className="compass-reset-btn"
            onClick={onResetView}
            aria-label="Voltar à visão isométrica padrão"
            title="Voltar à visão isométrica padrão (Home / 0)"
          >
            <IconRotateCcw size={16} />
          </button>
        )}
      </div>

      {expanded && (
        <div
          className="orbit-pad"
          role="group"
          aria-label="Controle de órbita e inclinação da câmera"
        >
          <div className="orbit-pad-grid">
            <span className="orbit-pad-spacer" aria-hidden="true" />
            <button
              type="button"
              className={`orbit-btn ${activeAction === 'pitch_up' ? 'active' : ''}`}
              onPointerDown={startHold('pitch_up')}
              onPointerUp={endHold(true)}
              onPointerCancel={endHold(false)}
              onLostPointerCapture={endHold(false)}
              onPointerLeave={(e) => {
                if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                  endHold(false)(e);
                }
              }}
              onKeyDown={handleOrbitKeyDown('pitch_up')}
              aria-label="Inclinar câmera para cima (ângulo mais baixo)"
              title="Inclinar para cima (R / PageUp)"
            >
              <IconArrowUp size={17} />
            </button>
            <span className="orbit-pad-spacer" aria-hidden="true" />

            <button
              type="button"
              className={`orbit-btn ${activeAction === 'yaw_left' ? 'active' : ''}`}
              onPointerDown={startHold('yaw_left')}
              onPointerUp={endHold(true)}
              onPointerCancel={endHold(false)}
              onLostPointerCapture={endHold(false)}
              onPointerLeave={(e) => {
                if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                  endHold(false)(e);
                }
              }}
              onKeyDown={handleOrbitKeyDown('yaw_left')}
              aria-label="Girar mapa para a esquerda"
              title="Girar para a esquerda (Z / ,)"
            >
              <IconRotateCcw size={16} />
            </button>
            <button
              type="button"
              className={`orbit-btn orbit-btn-center ${!isModified ? 'active-preset' : ''}`}
              onClick={onResetView}
              aria-label="Redefinir visão isométrica padrão"
              title="Visão isométrica padrão (Home / 0)"
            >
              <IconCrosshair size={16} />
            </button>
            <button
              type="button"
              className={`orbit-btn ${activeAction === 'yaw_right' ? 'active' : ''}`}
              onPointerDown={startHold('yaw_right')}
              onPointerUp={endHold(true)}
              onPointerCancel={endHold(false)}
              onLostPointerCapture={endHold(false)}
              onPointerLeave={(e) => {
                if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                  endHold(false)(e);
                }
              }}
              onKeyDown={handleOrbitKeyDown('yaw_right')}
              aria-label="Girar mapa para a direita"
              title="Girar para a direita (X / .)"
            >
              <IconRotateCw size={16} />
            </button>

            <span className="orbit-pad-spacer" aria-hidden="true" />
            <button
              type="button"
              className={`orbit-btn ${activeAction === 'pitch_down' ? 'active' : ''}`}
              onPointerDown={startHold('pitch_down')}
              onPointerUp={endHold(true)}
              onPointerCancel={endHold(false)}
              onLostPointerCapture={endHold(false)}
              onPointerLeave={(e) => {
                if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                  endHold(false)(e);
                }
              }}
              onKeyDown={handleOrbitKeyDown('pitch_down')}
              aria-label="Inclinar câmera para baixo (visão mais aérea)"
              title="Inclinar para baixo (F / PageDown)"
            >
              <IconArrowDown size={17} />
            </button>
            <span className="orbit-pad-spacer" aria-hidden="true" />
          </div>

          <div className="orbit-presets-row">
            <button
              type="button"
              className={`orbit-preset-btn ${!isModified ? 'active' : ''}`}
              onClick={onResetView}
              aria-label="Visão isométrica padrão"
            >
              Iso
            </button>
            <button
              type="button"
              className={`orbit-preset-btn ${isTopDown ? 'active' : ''}`}
              onClick={() => onSetAngles(normYaw, MAX_PITCH)}
              aria-label="Visão de topo (80 graus)"
            >
              Topo
            </button>
          </div>

          <div className="orbit-readout" aria-live="polite">
            <span>
              Giro {yawDeg}° {cardinal}
            </span>
            <span className="orbit-readout-sep">·</span>
            <span>Incl. {pitchDeg}°</span>
          </div>

          <div className="orbit-hint" aria-hidden="true">
            <span className="orbit-hint-desktop">Botão dir.: girar · Z/X · R/F</span>
            <span className="orbit-hint-touch">2 dedos: girar e inclinar</span>
          </div>
        </div>
      )}
    </div>
  );
}
