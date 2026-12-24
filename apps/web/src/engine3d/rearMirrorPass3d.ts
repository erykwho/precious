import * as THREE from 'three';
import type { CharacterRig3D } from './characterBuilder3d';
import { setCharacterRigLod } from './characterBuilder3d';
import type { CharacterLod } from './characterGeometry';
import type { CachedChunk3D } from './chunkStreamPool3d';
import { MIRROR_CAM_FAR_M } from './perfScheduler';
import type { CarCockpitRig3D } from './cockpitRig3d';
import { VehicleRig3D, setVehicleRigLod } from './vehicleBuilder3d';

export interface RearMirrorPassState {
  rt: THREE.WebGLRenderTarget | null;
  cam: THREE.PerspectiveCamera | null;
  readonly frustum: THREE.Frustum;
  readonly projScreen: THREE.Matrix4;
  readonly originLocal: THREE.Vector3;
  readonly lookLocal: THREE.Vector3;
  readonly worldOrigin: THREE.Vector3;
  readonly worldLook: THREE.Vector3;
  readonly savedChunkVis: Map<string, boolean>;
  readonly savedVehicleState: Array<{ rig: VehicleRig3D; lod: 0 | 1; visible: boolean }>;
  readonly savedNpcState: Array<{ rig: CharacterRig3D; lod: CharacterLod; visible: boolean }>;
  readonly tmpSphere: THREE.Sphere;
}

export function createRearMirrorPassState(): RearMirrorPassState {
  return {
    rt: null,
    cam: null,
    frustum: new THREE.Frustum(),
    projScreen: new THREE.Matrix4(),
    originLocal: new THREE.Vector3(0.42, 1.548, 0),
    lookLocal: new THREE.Vector3(-14, 1.48, 0),
    worldOrigin: new THREE.Vector3(),
    worldLook: new THREE.Vector3(),
    savedChunkVis: new Map<string, boolean>(),
    savedVehicleState: [],
    savedNpcState: [],
    tmpSphere: new THREE.Sphere(new THREE.Vector3(), 3.8),
  };
}

export function disposeRearMirrorTarget(state: RearMirrorPassState): void {
  if (state.rt) {
    state.rt.dispose();
    state.rt = null;
  }
  state.cam = null;
  state.savedChunkVis.clear();
  state.savedVehicleState.length = 0;
  state.savedNpcState.length = 0;
}

export function ensureRearMirrorTarget(
  state: RearMirrorPassState,
  renderer: THREE.WebGLRenderer | null,
  graphicsQuality: 'low' | 'medium' | 'high',
): boolean {
  if (graphicsQuality === 'low' || !renderer) return false;
  if (state.rt && state.cam) return true;
  try {
    state.rt = new THREE.WebGLRenderTarget(256, 64, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
    });
    state.cam = new THREE.PerspectiveCamera(36, 256 / 64, 0.35, MIRROR_CAM_FAR_M);
    // Layer 0 only: excludes rain, particles, puddles, interior furniture, and ground light spills
    state.cam.layers.set(0);
    return true;
  } catch {
    disposeRearMirrorTarget(state);
    return false;
  }
}

export interface ExecuteRearMirrorParams {
  state: RearMirrorPassState;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  playerCarRig: VehicleRig3D;
  carCockpitRig: CarCockpitRig3D;
  chunkCache: ReadonlyMap<string, CachedChunk3D>;
  trafficRigs: ReadonlyMap<string, { rig: VehicleRig3D }>;
  npcRigs?: ReadonlyMap<string, CharacterRig3D>;
  horizonGroup?: THREE.Group | null;
}

const MIRROR_FAR_SQ = MIRROR_CAM_FAR_M * MIRROR_CAM_FAR_M;

/**
 * Renders the live 256x64 rear-view mirror reflection using:
 * - 70m far clip (`MIRROR_CAM_FAR_M`)
 * - Dedicated rear-frustum chunk visibility culling (restored immediately after)
 * - Layer 0 only (skips rain/particles/puddles/interiors/micro-spills)
 * - Temporary LOD1 swap on visible traffic & parked vehicles (<= 70m)
 * - Temporary LOD2 proxy swap on visible NPCs (<= 70m)
 * Returns exact mirror draw-call delta recorded from `renderer.info.render.calls`.
 */
export function executeRearMirrorPass(params: ExecuteRearMirrorParams): {
  updated: boolean;
  mirrorCalls: number;
} {
  const { state, renderer, scene, playerCarRig, carCockpitRig, chunkCache, trafficRigs, npcRigs, horizonGroup } = params;
  if (!state.rt || !state.cam) {
    return { updated: false, mirrorCalls: 0 };
  }

  const seatDeltaY = carCockpitRig.getSeatDeltaY();
  playerCarRig.root.updateMatrixWorld(true);
  state.originLocal.set(0.42, 1.548 + seatDeltaY, 0);
  state.lookLocal.set(-14, 1.48 + seatDeltaY, 0);
  state.worldOrigin.copy(state.originLocal).applyMatrix4(playerCarRig.root.matrixWorld);
  state.worldLook.copy(state.lookLocal).applyMatrix4(playerCarRig.root.matrixWorld);
  state.cam.position.copy(state.worldOrigin);
  state.cam.up.set(0, 1, 0);
  state.cam.lookAt(state.worldLook);
  state.cam.updateMatrixWorld(true);
  state.projScreen.multiplyMatrices(state.cam.projectionMatrix, state.cam.matrixWorldInverse);
  state.frustum.setFromProjectionMatrix(state.projScreen);

  const prevRT = renderer.getRenderTarget();
  const prevAutoShadow = renderer.shadowMap.autoUpdate;
  const prevNeedsShadow = renderer.shadowMap.needsUpdate;
  const prevCarVis = playerCarRig.root.visible;
  const prevCockpitVis = carCockpitRig.root.visible;
  const savedHorizonTreeVis: Array<{ obj: THREE.Object3D; vis: boolean }> = [];
  const camX = state.cam.position.x;
  const camZ = state.cam.position.z;

  state.savedChunkVis.clear();
  state.savedVehicleState.length = 0;
  state.savedNpcState.length = 0;

  let callsBefore = renderer.info.render.calls;
  try {
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    playerCarRig.root.visible = false;
    carCockpitRig.root.visible = false;
    if (horizonGroup) {
      for (let i = 0; i < horizonGroup.children.length; i += 1) {
        const child = horizonGroup.children[i]!;
        if (
          child.visible &&
          (child.name === 'HorizonDistantTrees' || child.name === 'HorizonFoothillTrees')
        ) {
          savedHorizonTreeVis.push({ obj: child, vis: child.visible });
          child.visible = false;
        }
      }
    }

    for (const entry of chunkCache.values()) {
      state.savedChunkVis.set(entry.key, entry.group.visible);
      if (!entry.inActiveWindow) {
        entry.group.visible = false;
        continue;
      }
      const inRear = state.frustum.intersectsBox(entry.bounds);
      entry.group.visible = inRear;
      if (inRear) {
        for (let i = 0; i < entry.parkedCars.length; i += 1) {
          const pv = entry.parkedCars[i]!;
          const dx = pv.root.position.x - camX;
          const dz = pv.root.position.z - camZ;
          const dSq = dx * dx + dz * dz;
          state.tmpSphere.center.set(pv.root.position.x, 1.0, pv.root.position.z);
          state.tmpSphere.radius = 3.8;
          const showInMirror = dSq <= MIRROR_FAR_SQ && state.frustum.intersectsSphere(state.tmpSphere);
          if (pv.root.visible !== showInMirror || (showInMirror && pv.lod !== 1)) {
            state.savedVehicleState.push({ rig: pv, lod: pv.lod, visible: pv.root.visible });
            pv.root.visible = showInMirror;
            if (showInMirror && pv.lod !== 1) {
              setVehicleRigLod(pv, 1);
            }
          }
        }
      }
    }

    for (const entry of trafficRigs.values()) {
      const rig = entry.rig;
      const dx = rig.root.position.x - camX;
      const dz = rig.root.position.z - camZ;
      const dSq = dx * dx + dz * dz;
      state.tmpSphere.center.set(rig.root.position.x, 1.0, rig.root.position.z);
      state.tmpSphere.radius = 3.8;
      const showInMirror = dSq <= MIRROR_FAR_SQ && state.frustum.intersectsSphere(state.tmpSphere);
      if (rig.root.visible !== showInMirror || (showInMirror && rig.lod !== 1)) {
        state.savedVehicleState.push({ rig, lod: rig.lod, visible: rig.root.visible });
        rig.root.visible = showInMirror;
        if (showInMirror && rig.lod !== 1) {
          setVehicleRigLod(rig, 1);
        }
      }
    }

    if (npcRigs) {
      for (const npcRig of npcRigs.values()) {
        if (!npcRig.root.visible) continue;
        const dx = npcRig.root.position.x - camX;
        const dz = npcRig.root.position.z - camZ;
        const dSq = dx * dx + dz * dz;
        state.tmpSphere.center.set(npcRig.root.position.x, 0.9, npcRig.root.position.z);
        state.tmpSphere.radius = 1.4;
        const showInMirror = dSq <= MIRROR_FAR_SQ && state.frustum.intersectsSphere(state.tmpSphere);
        if (npcRig.root.visible !== showInMirror || (showInMirror && npcRig.lod !== 2)) {
          state.savedNpcState.push({ rig: npcRig, lod: npcRig.lod, visible: npcRig.root.visible });
          npcRig.root.visible = showInMirror;
          if (showInMirror && npcRig.lod !== 2) {
            setCharacterRigLod(npcRig, 2);
          }
        }
      }
    }

    renderer.setRenderTarget(state.rt);
    renderer.clear();
    callsBefore = renderer.info.render.calls;
    renderer.render(scene, state.cam);
    const mirrorCalls = Math.max(0, renderer.info.render.calls - callsBefore);
    carCockpitRig.setLiveMirrorTexture(state.rt.texture);
    return { updated: true, mirrorCalls };
  } catch {
    carCockpitRig.setLiveMirrorTexture(null);
    return { updated: false, mirrorCalls: Math.max(0, renderer.info.render.calls - callsBefore) };
  } finally {
    for (let i = 0; i < state.savedNpcState.length; i += 1) {
      const s = state.savedNpcState[i]!;
      s.rig.root.visible = s.visible;
      if (s.rig.lod !== s.lod) {
        setCharacterRigLod(s.rig, s.lod);
      }
    }
    state.savedNpcState.length = 0;
    for (let i = 0; i < state.savedVehicleState.length; i += 1) {
      const s = state.savedVehicleState[i]!;
      s.rig.root.visible = s.visible;
      if (s.rig.lod !== s.lod) {
        setVehicleRigLod(s.rig, s.lod);
      }
    }
    state.savedVehicleState.length = 0;
    for (const entry of chunkCache.values()) {
      const prevVis = state.savedChunkVis.get(entry.key);
      if (prevVis !== undefined) {
        entry.group.visible = prevVis;
      }
    }
    state.savedChunkVis.clear();
    for (let i = savedHorizonTreeVis.length - 1; i >= 0; i -= 1) {
      const s = savedHorizonTreeVis[i]!;
      s.obj.visible = s.vis;
    }
    playerCarRig.root.visible = prevCarVis;
    carCockpitRig.root.visible = prevCockpitVis;
    renderer.shadowMap.autoUpdate = prevAutoShadow;
    renderer.shadowMap.needsUpdate = prevNeedsShadow;
    renderer.setRenderTarget(prevRT);
  }
}
