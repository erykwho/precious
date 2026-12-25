import * as THREE from 'three';
import type { BuildingFootprint } from '@precious/core';

export interface BuiltDoorRef {
  key: string;
  pivot: THREE.Group;
  baseRotY: number;
  swingSign: number;
  isOpen: boolean;
  isLocked: boolean;
  lockBadge?: THREE.Mesh;
}

export interface BuiltWindowRef {
  key: string;
  curtains: THREE.Mesh[];
  glass: THREE.Mesh;
  basePosZ: number;
}

export interface WindowNightMeta {
  mat: THREE.MeshStandardMaterial;
  litAtNight: boolean;
  nightIntensity: number;
  isChunkShared?: boolean;
}

export interface InteriorLightAnchor {
  x: number;
  y: number;
  z: number;
  distance: number;
  intensity: number;
  targetIntensity: number;
}

export interface BuiltBuilding3D {
  id: string;
  footprint: BuildingFootprint;
  root: THREE.Group;
  roofGroup: THREE.Group;
  ceilingGroup?: THREE.Group;
  interiorGroup: THREE.Group;
  cutawayWalls: THREE.Object3D[];
  fullWalls: THREE.Object3D[];
  wallBayCount: number;
  interiorLight: THREE.PointLight | null;
  interiorLightAnchor: InteriorLightAnchor | null;
  interiorLightSpill: THREE.MeshBasicMaterial | null;
  interiorLightSpillMesh: THREE.Mesh | null;
  interiorBulbs: THREE.MeshStandardMaterial[];
  ceilMat: THREE.MeshStandardMaterial;
  interiorWallMat?: THREE.MeshStandardMaterial;
  windowGlassMats: THREE.MeshStandardMaterial[];
  windowNightMeta: WindowNightMeta[];
  sconceMats: THREE.MeshStandardMaterial[];
  sconceSpillMats: THREE.MeshBasicMaterial[];
  sconceSpillMeshes: THREE.Mesh[];
  shopSignMats: THREE.MeshStandardMaterial[];
  canopyLedMats: THREE.MeshStandardMaterial[];
  doors: BuiltDoorRef[];
  windows: BuiltWindowRef[];
  centerWorldX: number;
  centerWorldZ: number;
  ceilingY: number;
  roofMinY: number;
}

export function updateBuildingsState(
  buildings: BuiltBuilding3D[],
  params: {
    activeBuildingId: string | null;
    isIsometric: boolean;
    openDoors: ReadonlySet<string>;
    lockedDoors: ReadonlySet<string>;
    litRooms: ReadonlySet<string>;
    closedCurtains?: ReadonlySet<string>;
    openWindows?: ReadonlySet<string>;
    lightsOnFactor: number;
    dt: number;
  },
): void {
  const {
    activeBuildingId,
    isIsometric,
    openDoors,
    lockedDoors,
    litRooms,
    closedCurtains,
    openWindows,
    lightsOnFactor,
    dt,
  } = params;

  for (const b of buildings) {
    const isPlayerInside = activeBuildingId === b.id;
    const cutaway = isIsometric && isPlayerInside;
    b.roofGroup.visible = !cutaway;
    b.interiorGroup.visible = cutaway || isPlayerInside;
    if (b.ceilingGroup) {
      b.ceilingGroup.visible = isPlayerInside && !cutaway;
    }
    for (const w of b.cutawayWalls) {
      w.visible = !cutaway;
    }

    let anyRoomLit = false;
    const prefix = `${b.id}:`;
    for (const rk of litRooms) {
      if (rk.startsWith(prefix)) {
        anyRoomLit = true;
        break;
      }
    }
    const targetLightIntensity = anyRoomLit ? 9.5 : 0.0;

    if (b.interiorLightAnchor) {
      b.interiorLightAnchor.targetIntensity = targetLightIntensity;
      b.interiorLightAnchor.intensity +=
        (targetLightIntensity - b.interiorLightAnchor.intensity) * Math.min(1, dt * 8);
      if (b.interiorLightAnchor.intensity < 0.005 && targetLightIntensity === 0) {
        b.interiorLightAnchor.intensity = 0;
      }
    }
    if (b.interiorLightSpill) {
      b.interiorLightSpill.opacity = anyRoomLit ? 0.28 : 0.0;
    }
    if (b.interiorLightSpillMesh) {
      b.interiorLightSpillMesh.visible = anyRoomLit;
    }
    b.ceilMat.emissiveIntensity = anyRoomLit ? 0.56 : 0.22;
    if (b.interiorWallMat) {
      b.interiorWallMat.emissiveIntensity = anyRoomLit ? 0.16 : 0.0;
    }
    for (const bm of b.interiorBulbs) {
      bm.emissiveIntensity = anyRoomLit ? 2.4 : 0.02;
    }
    for (const wm of b.windowNightMeta) {
      if (anyRoomLit && !wm.isChunkShared) {
        wm.mat.emissiveIntensity = wm.nightIntensity;
      } else if (lightsOnFactor > 0.05 && wm.litAtNight) {
        wm.mat.emissiveIntensity = 0.04 + lightsOnFactor * (wm.nightIntensity - 0.04);
      } else {
        wm.mat.emissiveIntensity = 0.04;
      }
    }
    for (const sm of b.sconceMats) {
      sm.emissiveIntensity = 0.1 + lightsOnFactor * 1.45;
    }
    for (const ssm of b.sconceSpillMats) {
      ssm.opacity = lightsOnFactor * 0.34;
    }
    const showSconceSpill = lightsOnFactor > 0.02;
    for (const mesh of b.sconceSpillMeshes) {
      mesh.visible = showSconceSpill;
    }
    for (const sgn of b.shopSignMats) {
      sgn.emissiveIntensity = 0.06 + lightsOnFactor * 1.08;
    }
    for (const cm of b.canopyLedMats) {
      cm.emissiveIntensity = 0.16 + lightsOnFactor * 1.32;
    }

    for (const d of b.doors) {
      const openNow = openDoors.has(d.key);
      const lockedNow = lockedDoors.has(d.key);
      d.isOpen = openNow;
      d.isLocked = lockedNow;
      const targetRot = d.baseRotY + (openNow ? d.swingSign * Math.PI * 0.48 : 0);
      d.pivot.rotation.y += (targetRot - d.pivot.rotation.y) * Math.min(1, dt * 10);
      if (d.lockBadge) {
        d.lockBadge.visible = lockedNow;
      }
    }

    for (const win of b.windows) {
      const isClosed = closedCurtains?.has(win.key) ?? false;
      const isOpen = openWindows?.has(win.key) ?? false;
      const showCurtains = isPlayerInside || cutaway || isClosed;
      for (const c of win.curtains) {
        c.visible = showCurtains;
        if (showCurtains) {
          const baseW = (c.userData.baseCurtainW as number | undefined) ?? 1;
          const targetSx = (isClosed ? 1.05 : 0.32) * baseW;
          c.scale.x += (targetSx - c.scale.x) * Math.min(1, dt * 10);
        }
      }
      win.glass.position.y += ((isOpen ? 0.35 : 0) - win.glass.position.y) * Math.min(1, dt * 8);
    }
  }
}
