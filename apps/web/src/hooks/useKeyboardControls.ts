import { useEffect } from 'react';
import { GameEngine } from '@precious/core';
import type { ThreeWorldRenderer } from '../engine3d/ThreeWorldRenderer';
import { screenVectorToTileDirection } from '../engine3d/worldCoords';

export interface UseKeyboardControlsOptions {
  engineRef: React.MutableRefObject<GameEngine | null>;
  rendererRef: React.MutableRefObject<ThreeWorldRenderer | null>;
  pressedKeysRef: React.MutableRefObject<Set<string>>;
  anyModalOpen: boolean;
  onCycleCameraMode: () => void;
  onToggleCar: () => void;
  onToggleHeadlights: () => void;
  onHonkHorn: () => void;
  onToggleSeatbelt: () => void;
  onToggleRadio?: () => void;
  onToggleCareerHub: () => void;
}

/**
 * Extracted desktop keyboard controller hook (WASD/Arrows relative to active camera,
 * vehicle hotkeys, orbit keys, and Career Hub shortcut J).
 */
export function useKeyboardControls({
  engineRef,
  rendererRef,
  pressedKeysRef,
  anyModalOpen,
  onCycleCameraMode,
  onToggleCar,
  onToggleHeadlights,
  onHonkHorn,
  onToggleSeatbelt,
  onToggleRadio,
  onToggleCareerHub,
}: UseKeyboardControlsOptions): void {
  useEffect(() => {
    const pressedKeys = pressedKeysRef.current;

    const clearAllInputs = () => {
      pressedKeys.clear();
      const engine = engineRef.current;
      if (engine) {
        engine.setVehicleControls({ throttle: 0, brake: 0, steer: 0, handbrake: false });
        engine.setPlayerMoveVector(0, 0, false);
      }
    };

    if (anyModalOpen) {
      clearAllInputs();
      return;
    }

    const dispatchFromKeys = () => {
      const engine = engineRef.current;
      if (!engine || !engine.isAlive()) {
        return;
      }
      const keys = pressedKeys;
      const up = keys.has('KeyW') || keys.has('ArrowUp');
      const down = keys.has('KeyS') || keys.has('ArrowDown');
      const left = keys.has('KeyA') || keys.has('ArrowLeft');
      const right = keys.has('KeyD') || keys.has('ArrowRight');

      if (engine.isInCar()) {
        engine.setPlayerMoveVector(0, 0, false);
        engine.setVehicleControls({
          throttle: up ? 1 : 0,
          brake: down ? 1 : 0,
          steer: (right ? 1 : 0) - (left ? 1 : 0),
          handbrake: keys.has('Space'),
        });
      } else {
        const sx = (right ? 1 : 0) - (left ? 1 : 0);
        const sy = (down ? 1 : 0) - (up ? 1 : 0);
        if (sx === 0 && sy === 0) {
          engine.setPlayerMoveVector(0, 0, false);
        } else {
          const dir = rendererRef.current
            ? rendererRef.current.screenVectorToWorld(sx, sy)
            : screenVectorToTileDirection(sx, sy);
          const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
          engine.setPlayerMoveVector(dir.dx, dir.dy, sprint);
        }
      }
    };

    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) {
        return false;
      }
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isEditableTarget(e.target)) {
        return;
      }
      if (e.code === 'KeyE' && !e.repeat) {
        e.preventDefault();
        clearAllInputs();
        onToggleCar();
        return;
      }
      if (e.code === 'KeyJ' && !e.repeat) {
        e.preventDefault();
        clearAllInputs();
        onToggleCareerHub();
        return;
      }
      if (e.code === 'KeyL' && !e.repeat) {
        if (engineRef.current?.isInCar()) {
          e.preventDefault();
          onToggleHeadlights();
        }
        return;
      }
      if (e.code === 'KeyH' && !e.repeat) {
        if (engineRef.current?.isInCar()) {
          e.preventDefault();
          onHonkHorn();
        }
        return;
      }
      if (e.code === 'KeyB' && !e.repeat) {
        if (engineRef.current?.isInCar()) {
          e.preventDefault();
          onToggleSeatbelt();
        }
        return;
      }
      if (e.code === 'KeyM' && !e.repeat) {
        if (engineRef.current?.isInCar() && onToggleRadio) {
          e.preventDefault();
          onToggleRadio();
        }
        return;
      }
      if ((e.code === 'KeyV' || e.code === 'KeyC') && !e.repeat) {
        e.preventDefault();
        onCycleCameraMode();
        return;
      }
      if ((e.code === 'Home' || e.code === 'Digit0') && !e.repeat) {
        e.preventDefault();
        rendererRef.current?.resetCameraView();
        return;
      }
      if (
        e.code === 'KeyZ' ||
        e.code === 'KeyX' ||
        e.code === 'Comma' ||
        e.code === 'Period' ||
        e.code === 'KeyR' ||
        e.code === 'KeyF' ||
        e.code === 'PageUp' ||
        e.code === 'PageDown'
      ) {
        if (e.code === 'PageUp' || e.code === 'PageDown') {
          e.preventDefault();
        }
        pressedKeys.add(e.code);
        return;
      }
      if (
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space' ||
        e.code === 'ShiftLeft' ||
        e.code === 'ShiftRight'
      ) {
        if (e.code === 'Space' || e.code.startsWith('Arrow')) {
          e.preventDefault();
        }
        pressedKeys.add(e.code);
        dispatchFromKeys();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (pressedKeys.delete(e.code)) {
        dispatchFromKeys();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        clearAllInputs();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearAllInputs);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearAllInputs);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      clearAllInputs();
    };
  }, [
    anyModalOpen,
    engineRef,
    onCycleCameraMode,
    onHonkHorn,
    onToggleCar,
    onToggleCareerHub,
    onToggleHeadlights,
    onToggleRadio,
    onToggleSeatbelt,
    pressedKeysRef,
    rendererRef,
  ]);
}
