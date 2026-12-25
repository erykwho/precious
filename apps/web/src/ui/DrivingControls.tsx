import { type CarState, type VehicleControlInput, deriveCarGearLabel } from '@precious/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CameraMode } from '../engine3d/types';
import {
  IconAlertTriangle,
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconFuel,
  IconHeadlight,
  IconHorn,
  IconRadio,
  IconSeatbelt,
  IconWrench,
} from './icons';

export interface DrivingControlsProps {
  car: CarState;
  carFuel: number;
  carHealth: number;
  onControlsChange: (input: Partial<VehicleControlInput>) => void;
  onToggleHeadlights: () => void;
  onHonkHorn: () => void;
  onToggleSeatbelt?: () => void;
  radioEnabled?: boolean;
  onToggleRadio?: () => void;
  compactDesktop?: boolean;
  cameraMode?: CameraMode;
}

type ControlButtonKey = 'left' | 'right' | 'gas' | 'brake' | 'handbrake';

/**
 * Mobile-first multi-touch driving controls (>= 48px targets, safe-area aware).
 * Leaves the canvas unobstructed so single-tap Tap-to-Drive autopilot still works.
 */
export function DrivingControls({
  car,
  carFuel,
  carHealth,
  onControlsChange,
  onToggleHeadlights,
  onHonkHorn,
  onToggleSeatbelt,
  radioEnabled = false,
  onToggleRadio,
  compactDesktop = false,
  cameraMode,
}: DrivingControlsProps) {
  const activePointersRef = useRef<Map<number, ControlButtonKey>>(new Map());
  const [pressedSet, setPressedSet] = useState<ReadonlySet<ControlButtonKey>>(() => new Set());
  const onControlsChangeRef = useRef(onControlsChange);
  onControlsChangeRef.current = onControlsChange;

  const syncControls = useCallback(() => {
    const active = new Set<ControlButtonKey>(activePointersRef.current.values());
    setPressedSet(active);

    const left = active.has('left');
    const right = active.has('right');
    const steer = (right ? 1 : 0) - (left ? 1 : 0);
    const throttle = active.has('gas') ? 1 : 0;
    const brake = active.has('brake') ? 1 : 0;
    const handbrake = active.has('handbrake');

    onControlsChangeRef.current({ throttle, brake, steer, handbrake });
  }, []);

  const outOfFuel = carFuel <= 0 || carHealth <= 0;

  useEffect(() => {
    const pointers = activePointersRef.current;
    const handleWindowBlur = () => {
      if (pointers.size > 0) {
        pointers.clear();
        syncControls();
      }
    };
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      pointers.clear();
      onControlsChangeRef.current({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    };
  }, [syncControls]);

  useEffect(() => {
    if (!outOfFuel) {
      return;
    }
    const pointers = activePointersRef.current;
    let removed = false;
    for (const [pointerId, key] of pointers.entries()) {
      if (key === 'gas') {
        pointers.delete(pointerId);
        removed = true;
      }
    }
    if (removed) {
      syncControls();
    }
  }, [outOfFuel, syncControls]);

  const handlePointerDown = useCallback(
    (key: ControlButtonKey) => (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on synthetic events
      }
      activePointersRef.current.set(e.pointerId, key);
      syncControls();
    },
    [syncControls],
  );

  const handlePointerEnd = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      if (activePointersRef.current.delete(e.pointerId)) {
        syncControls();
      }
    },
    [syncControls],
  );

  const speedKmh = Math.round(Math.abs(car.speed) * 6.5);
  const gearLabel = deriveCarGearLabel(car, pressedSet.has('handbrake'));

  if (compactDesktop) {
    const fuelPct = Math.round(carFuel);
    const hpPct = Math.round(carHealth);
    return (
      <div
        className="desktop-driving-telemetry"
        role="region"
        aria-label="Painel de direção"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="dt-speed">
          <span className={`driving-gear gear-${gearLabel.toLowerCase()}`}>{gearLabel}</span>
          <strong>{speedKmh}</strong>
          <span className="dt-unit">km/h</span>
        </div>
        <div className="dt-sep" />
        <button
          type="button"
          className={`dt-chip ${car.seatbeltFastened ? 'ok' : Math.abs(car.speed) > 2.5 ? 'warn' : ''}`}
          onClick={() => onToggleSeatbelt?.()}
          title="Cinto de segurança (B)"
        >
          {car.seatbeltFastened ? <IconSeatbelt size={14} /> : <IconAlertTriangle size={14} />}
          <span>Cinto [B]</span>
        </button>
        <button
          type="button"
          className={`dt-chip ${car.headlightsOn ? 'active' : ''}`}
          onClick={onToggleHeadlights}
          title="Faróis (L)"
        >
          <IconHeadlight size={14} />
          <span>[L]</span>
        </button>
        <button
          type="button"
          className={`dt-chip ${car.hornTimer > 0 ? 'active' : ''}`}
          onClick={onHonkHorn}
          title="Buzina (H)"
        >
          <IconHorn size={14} />
          <span>[H]</span>
        </button>
        {onToggleRadio && (
          <button
            type="button"
            className={`dt-chip ${radioEnabled ? 'active' : ''}`}
            aria-pressed={radioEnabled}
            onClick={onToggleRadio}
            title="Rádio FM 98.7 (M)"
          >
            <IconRadio size={14} />
            <span>FM 98.7 [M]</span>
          </button>
        )}
        <div className="dt-sep" />
        <span className={`dt-stat ${fuelPct <= 20 ? 'warn' : ''}`}>
          <IconFuel size={14} />
          <span>{fuelPct}%</span>
        </span>
        <span className={`dt-stat ${hpPct <= 35 ? 'warn' : ''}`}>
          <IconWrench size={14} />
          <span>{hpPct}%</span>
        </span>
      </div>
    );
  }

  return (
    <div
      className="driving-controls"
      role="group"
      aria-label="Controles de direção"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="driving-steer-group">
        <button
          type="button"
          className={`driving-btn driving-steer-btn ${pressedSet.has('left') ? 'active' : ''}`}
          aria-label="Virar à esquerda"
          onPointerDown={handlePointerDown('left')}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onLostPointerCapture={handlePointerEnd}
        >
          <IconArrowLeft size={22} />
        </button>
        <button
          type="button"
          className={`driving-btn driving-steer-btn ${pressedSet.has('right') ? 'active' : ''}`}
          aria-label="Virar à direita"
          onPointerDown={handlePointerDown('right')}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onLostPointerCapture={handlePointerEnd}
        >
          <IconArrowRight size={22} />
        </button>
      </div>

      <div className="driving-pedal-group">
        {cameraMode !== 'first_person' && (
          <div className="driving-speed-pill" aria-live="off">
            <span className={`driving-gear gear-${gearLabel.toLowerCase()}`}>{gearLabel}</span>
            <span className="driving-kmh">{speedKmh} km/h</span>
          </div>
        )}
        <div className="driving-utility-row">
          {onToggleSeatbelt && (
            <button
              type="button"
              className={`driving-btn driving-seatbelt-btn ${
                car.seatbeltFastened
                  ? 'buckled active'
                  : Math.abs(car.speed) > 2.5
                    ? 'unbuckled-warn'
                    : ''
              }`}
              aria-label={car.seatbeltFastened ? 'Desafivelar cinto' : 'Colocar cinto de segurança'}
              aria-pressed={car.seatbeltFastened}
              title="Cinto de segurança (B)"
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                onToggleSeatbelt();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggleSeatbelt();
                }
              }}
            >
              {car.seatbeltFastened ? (
                <IconSeatbelt size={19} />
              ) : (
                <IconAlertTriangle size={19} />
              )}
            </button>
          )}
          <button
            type="button"
            className={`driving-btn driving-lights-btn ${car.headlightsOn ? 'active' : ''}`}
            aria-label={car.headlightsOn ? 'Apagar faróis' : 'Acender faróis'}
            aria-pressed={car.headlightsOn}
            title="Faróis (L)"
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              onToggleHeadlights();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onToggleHeadlights();
              }
            }}
          >
            <IconHeadlight size={19} />
          </button>
          <button
            type="button"
            className={`driving-btn driving-horn-btn ${car.hornTimer > 0 ? 'active' : ''}`}
            aria-label="Buzinar"
            title="Buzina (H)"
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              onHonkHorn();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onHonkHorn();
              }
            }}
          >
            <IconHorn size={19} />
          </button>
          {onToggleRadio && (
            <button
              type="button"
              className={`driving-btn driving-radio-btn ${radioEnabled ? 'active' : ''}`}
              aria-label={radioEnabled ? 'Desligar rádio FM 98.7' : 'Ligar rádio FM 98.7'}
              aria-pressed={radioEnabled}
              title="Rádio FM 98.7 (M)"
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                onToggleRadio();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggleRadio();
                }
              }}
            >
              <IconRadio size={19} />
            </button>
          )}
        </div>
        <div className="driving-pedal-row">
          <button
            type="button"
            className={`driving-btn driving-handbrake-btn ${pressedSet.has('handbrake') ? 'active' : ''}`}
            aria-label="Freio de mão"
            title="Freio de mão (Espaço)"
            onPointerDown={handlePointerDown('handbrake')}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={handlePointerEnd}
          >
            P
          </button>
          <button
            type="button"
            className={`driving-btn driving-brake-btn ${pressedSet.has('brake') ? 'active' : ''}`}
            aria-label="Freio / Ré"
            title="Freio / Marcha Ré (S / ↓)"
            onPointerDown={handlePointerDown('brake')}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={handlePointerEnd}
          >
            <IconArrowDown size={22} />
          </button>
          <button
            type="button"
            className={`driving-btn driving-gas-btn ${pressedSet.has('gas') ? 'active' : ''} ${outOfFuel ? 'disabled' : ''}`}
            aria-label="Acelerar"
            title="Acelerar (W / ↑)"
            disabled={outOfFuel}
            onPointerDown={handlePointerDown('gas')}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onLostPointerCapture={handlePointerEnd}
          >
            <IconArrowUp size={24} />
          </button>
        </div>
      </div>
    </div>
  );
}
