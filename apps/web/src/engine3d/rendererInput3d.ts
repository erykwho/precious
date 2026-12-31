import * as THREE from 'three';
import type { GameSnapshot } from '@precious/core';
import { type CameraController, cameraForwardRightToTileVector } from './cameraController';
import {
  type TwoFingerGestureSnapshot,
  computeTwoFingerGestureDelta,
  snapshotTwoFingerGesture,
} from './gestureMath';
import type { ThreeWorldRendererCallbacks } from './types';
import { world3DToTile } from './worldCoords';

export interface RendererInputState {
  activePointers: Map<number, { x: number; y: number }>;
  pointerDownPos: { x: number; y: number } | null;
  pointerMoved: boolean;
  pointerButton: number;
  lastTwoFinger: TwoFingerGestureSnapshot | null;
  raycaster: THREE.Raycaster;
  groundPlane: THREE.Plane;
  raycastNdcScratch: THREE.Vector2;
  raycastOutScratch: THREE.Vector3;
  mapNavMode: boolean;
}

export function createRendererInputState(): RendererInputState {
  return {
    activePointers: new Map(),
    pointerDownPos: null,
    pointerMoved: false,
    pointerButton: 0,
    lastTwoFinger: null,
    raycaster: new THREE.Raycaster(),
    groundPlane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.06),
    raycastNdcScratch: new THREE.Vector2(),
    raycastOutScratch: new THREE.Vector3(),
    mapNavMode: false,
  };
}

export function clearRendererPointers(state: RendererInputState): void {
  state.activePointers.clear();
  state.lastTwoFinger = null;
  state.pointerDownPos = null;
}

export function mapScreenVectorToWorld(
  cameraController: CameraController,
  inCar: boolean,
  sx: number,
  sy: number,
): { dx: number; dy: number } {
  const forward = -sy;
  const right = sx;
  const heading = cameraController.getMovementHeading(inCar);
  return cameraForwardRightToTileVector(forward, right, heading);
}

export function raycastGroundTile3D(
  state: RendererInputState,
  camera: THREE.PerspectiveCamera | null,
  renderer: THREE.WebGLRenderer | null,
  clientX: number,
  clientY: number,
): { tx: number; ty: number } | null {
  if (!camera || !renderer) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
  const ndcY = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  state.raycastNdcScratch.set(ndcX, ndcY);
  state.raycaster.setFromCamera(state.raycastNdcScratch, camera);
  if (!state.raycaster.ray.intersectPlane(state.groundPlane, state.raycastOutScratch)) {
    return null;
  }
  return world3DToTile(state.raycastOutScratch.x, state.raycastOutScratch.z);
}

function handleCanvasTap3D(
  state: RendererInputState,
  snap: GameSnapshot,
  cameraController: CameraController,
  callbacks: ThreeWorldRendererCallbacks,
  camera: THREE.PerspectiveCamera | null,
  renderer: THREE.WebGLRenderer | null,
  clientX: number,
  clientY: number,
): void {
  const inCar = snap.car.inCar;
  const mode = cameraController.getEffectiveMode(inCar);

  if (mode !== 'isometric') {
    // Short tap in 1P/3P interacts with nearby target if available
    if (callbacks.onInteractTarget) {
      callbacks.onInteractTarget();
    }
    return;
  }

  const tile = raycastGroundTile3D(state, camera, renderer, clientX, clientY);
  if (!tile) return;

  // Check NPC proximity tap (strictly within matching interior/outdoor space)
  const playerBldgId = snap.player.currentBuildingId ?? null;
  for (const npc of snap.npcs) {
    if ((npc.buildingId ?? null) !== playerBldgId) continue;
    if (Math.hypot(tile.tx - npc.x, tile.ty - npc.y) < 0.85) {
      callbacks.onTapNpc(npc.id);
      return;
    }
  }

  // Check player car tap
  if (!inCar && Math.hypot(tile.tx - snap.car.x, tile.ty - snap.car.y) < 1.35) {
    callbacks.onTapCar();
    return;
  }

  callbacks.onTapTile(tile.tx, tile.ty);
}

export interface RendererInputBindings {
  state: RendererInputState;
  el: HTMLCanvasElement;
  callbacks: ThreeWorldRendererCallbacks;
  cameraController: CameraController;
  getRenderer: () => THREE.WebGLRenderer | null;
  getCamera: () => THREE.PerspectiveCamera | null;
  getLastSnapshot: () => GameSnapshot | null;
  isMenuShowcaseMode: () => boolean;
  onContextLost: (e: Event) => void;
  onContextRestored: () => void;
}

export function bindRendererInput(bindings: RendererInputBindings): () => void {
  const { state, el, callbacks, cameraController } = bindings;

  const handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  const handlePointerDown = (e: PointerEvent): void => {
    const renderer = bindings.getRenderer();
    if (!renderer || bindings.isMenuShowcaseMode()) return;
    state.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    state.pointerButton = e.button;
    if (state.activePointers.size === 1) {
      state.pointerDownPos = { x: e.clientX, y: e.clientY };
      state.pointerMoved = false;
    } else if (state.activePointers.size === 2) {
      const pts = Array.from(state.activePointers.values());
      state.lastTwoFinger = snapshotTwoFingerGesture(pts[0]!, pts[1]!);
    }
    try {
      renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
  };

  const handlePointerMove = (e: PointerEvent): void => {
    if (bindings.isMenuShowcaseMode()) return;
    const prev = state.activePointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    state.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const inCar = bindings.getLastSnapshot()?.car.inCar ?? false;
    const mode = cameraController.getEffectiveMode(inCar);

    if (state.activePointers.size === 2) {
      const pts = Array.from(state.activePointers.values());
      const next = snapshotTwoFingerGesture(pts[0]!, pts[1]!);
      if (state.lastTwoFinger) {
        const delta = computeTwoFingerGestureDelta(state.lastTwoFinger, next);
        if (mode === 'isometric' && delta.zoomFactor !== 1) {
          cameraController.zoomByFactor(delta.zoomFactor);
        }
        if (delta.deltaYaw !== 0 || delta.deltaPitch !== 0) {
          cameraController.rotateBy(delta.deltaYaw, delta.deltaPitch, inCar);
        }
      }
      state.lastTwoFinger = next;
      state.pointerMoved = true;
      return;
    }

    if (state.pointerDownPos) {
      const movedDist = Math.hypot(
        e.clientX - state.pointerDownPos.x,
        e.clientY - state.pointerDownPos.y,
      );
      if (movedDist > 9) {
        state.pointerMoved = true;
      }
    }

    if (!state.pointerMoved) return;

    if (mode === 'isometric') {
      if (state.pointerButton === 2 || state.pointerButton === 1 || e.altKey) {
        cameraController.rotateBy(dx * 0.006, dy * 0.005, inCar);
      } else if (state.mapNavMode) {
        cameraController.panIsoByScreenPixels(dx, dy);
      } else if (callbacks.onSteerToTile) {
        const hit = raycastGroundTile3D(
          state,
          bindings.getCamera(),
          bindings.getRenderer(),
          e.clientX,
          e.clientY,
        );
        if (hit) callbacks.onSteerToTile(hit.tx, hit.ty);
      }
    } else {
      // In 3rd Person & 1st Person (foot or cockpit): smooth drag-to-look
      cameraController.rotateBy(dx * 0.0055, dy * 0.0045, inCar);
    }
  };

  const handlePointerUp = (e: PointerEvent): void => {
    if (bindings.isMenuShowcaseMode()) {
      clearRendererPointers(state);
      return;
    }
    const wasTap = state.activePointers.size === 1 && !state.pointerMoved && state.pointerButton === 0;
    state.activePointers.delete(e.pointerId);
    if (state.activePointers.size === 2) {
      const pts = Array.from(state.activePointers.values());
      state.lastTwoFinger = snapshotTwoFingerGesture(pts[0]!, pts[1]!);
    } else if (state.activePointers.size < 2) {
      state.lastTwoFinger = null;
    }
    if (state.activePointers.size === 0) {
      state.pointerDownPos = null;
    }
    const snap = bindings.getLastSnapshot();
    if (wasTap && snap) {
      handleCanvasTap3D(
        state,
        snap,
        cameraController,
        callbacks,
        bindings.getCamera(),
        bindings.getRenderer(),
        e.clientX,
        e.clientY,
      );
    }
  };

  const handleWheel = (e: WheelEvent): void => {
    if (bindings.isMenuShowcaseMode()) return;
    const inCar = bindings.getLastSnapshot()?.car.inCar ?? false;
    if (cameraController.getEffectiveMode(inCar) === 'isometric') {
      e.preventDefault();
      cameraController.zoomByFactor(e.deltaY > 0 ? 1.09 : 0.92);
    }
  };

  el.addEventListener('pointerdown', handlePointerDown);
  el.addEventListener('pointermove', handlePointerMove);
  el.addEventListener('pointerup', handlePointerUp);
  el.addEventListener('pointercancel', handlePointerUp);
  el.addEventListener('wheel', handleWheel, { passive: false });
  el.addEventListener('contextmenu', handleContextMenu);
  el.addEventListener('webglcontextlost', bindings.onContextLost, false);
  el.addEventListener('webglcontextrestored', bindings.onContextRestored, false);

  return () => {
    el.removeEventListener('pointerdown', handlePointerDown);
    el.removeEventListener('pointermove', handlePointerMove);
    el.removeEventListener('pointerup', handlePointerUp);
    el.removeEventListener('pointercancel', handlePointerUp);
    el.removeEventListener('wheel', handleWheel);
    el.removeEventListener('contextmenu', handleContextMenu);
    el.removeEventListener('webglcontextlost', bindings.onContextLost, false);
    el.removeEventListener('webglcontextrestored', bindings.onContextRestored, false);
  };
}
