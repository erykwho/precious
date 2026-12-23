import { useCallback, useRef, useState } from 'react';

export interface VirtualJoystickProps {
  onMove: (sx: number, sy: number, sprint: boolean) => void;
}

const PAD_RADIUS = 46;
const DEADZONE = 0.14;

/**
 * Translucent mobile-first virtual thumbstick for 1st/3rd person on-foot movement.
 * Leaves the right/center canvas unobstructed for drag-to-look camera control.
 */
export function VirtualJoystick({ onMove }: VirtualJoystickProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const updateFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const el = padRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > PAD_RADIUS) {
        dx = (dx / dist) * PAD_RADIUS;
        dy = (dy / dist) * PAD_RADIUS;
      }
      setKnob({ x: dx, y: dy, active: true });
      const nx = dx / PAD_RADIUS;
      const ny = dy / PAD_RADIUS;
      const mag = Math.hypot(nx, ny);
      if (mag < DEADZONE) {
        onMove(0, 0, false);
      } else {
        onMove(nx, ny, mag > 0.88);
      }
    },
    [onMove],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      e.preventDefault();
      if (pointerIdRef.current !== null) return;
      pointerIdRef.current = e.pointerId;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
      updateFromClient(e.clientX, e.clientY);
    },
    [updateFromClient],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (pointerIdRef.current !== e.pointerId) return;
      e.stopPropagation();
      updateFromClient(e.clientX, e.clientY);
    },
    [updateFromClient],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (pointerIdRef.current !== e.pointerId) return;
      e.stopPropagation();
      pointerIdRef.current = null;
      setKnob({ x: 0, y: 0, active: false });
      onMove(0, 0, false);
    },
    [onMove],
  );

  return (
    <div
      ref={padRef}
      className={`virtual-joystick ${knob.active ? 'active' : ''}`}
      role="application"
      aria-label="Joystick de movimento"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={handlePointerUp}
    >
      <div className="virtual-joystick-ring" />
      <div
        className="virtual-joystick-knob"
        style={{ transform: `translate3d(${knob.x}px, ${knob.y}px, 0)` }}
      />
    </div>
  );
}
