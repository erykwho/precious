import * as THREE from 'three';
import {
  type BuildingFootprint,
  type GameSnapshot,
  type TileKind,
  type TrafficSliceTelemetrySample,
  getCanonicalCrosswalks,
  getCityAtTile,
  getFixedWorld,
  getVehicleDimensions,
  isInteriorFloorTile,
  isResidentialBuildingKind,
  isVenueOpenAtHour,
  wrapVehicleAngle,
} from '@precious/core';
import type { AudioSignalMetrics } from '../audio/types';
import type { BuiltBuilding3D } from './buildingBuilder';
import type { CharacterRig3D, FirstPersonHandsRig } from './characterBuilder3d';
import type { BuiltRoadSystem } from './roadRibbonBuilder3d';
import type { CameraMode } from './types';
import { tileToWorld3D, world3DToTile } from './worldCoords';

export interface PreciousQaAimTarget {
  kind: string;
  id: string;
  distM: number;
}

export interface PreciousQaLimbSample {
  lHip: number;
  rHip: number;
  lShoulder: number;
  rShoulder: number;
}

export interface PreciousQaNpcSample {
  id: string;
  distM: number;
  lod: number;
  speed: number;
  activity: string;
  clip: string | null;
  lHipRad: number;
  rHipRad: number;
  lShoulderRad: number;
  rShoulderRad: number;
}

export interface PreciousQaTrafficVehicleSample {
  id: string;
  x: number;
  y: number;
  heading: number;
  speed: number;
  vx: number;
  vy: number;
  lateralSpeed: number;
  lateralRatio: number;
  movingSidewaysWhileStopped: boolean;
  tileKind: TileKind | string;
  onSidewalk: boolean;
  stuckSeconds: number;
}

export interface PreciousQaBuildingOccupancy {
  kind: string;
  workers: number;
  customers: number;
  residents: number;
}

export interface PreciousQaKillSwitches {
  ksA_frozenNpcLimbs: boolean;
  ksB_trafficCrabbingOrSidewalk: boolean;
  ksC_pedestriansJaywalking: boolean;
  ksD_emptyOpenEstablishments: boolean;
  ksE_camera3pInteriorBlocked: boolean;
  ksF_fpZombieHands: boolean;
  ksG_cutawayFloatingSignOrAwning: boolean;
  ksH_ciGateFailed: boolean;
}

export interface PreciousQaDebugSnapshot {
  simTimeSec: number;
  clock: {
    day: number;
    dayOfWeek?: number;
    hour: number;
    minute: number;
    speed: number;
  };
  weather: {
    kind: string;
    intensity: number;
  };
  camera: {
    mode: CameraMode;
    inCar: boolean;
    distanceM: number;
    yawRad: number;
    pitchRad: number;
    wallClipDetected: boolean;
    occludersFadedCount: number;
    cutawayBuildingId: string | null;
    cutawayFloatingExteriorMeshes: number;
    fpHandsVisible: boolean;
    fpAimTarget: PreciousQaAimTarget | null;
  };
  characters: {
    playerSkinned: boolean;
    playerActiveClip: string | null;
    playerLimbSampleRad: PreciousQaLimbSample;
    visibleNpcCount: number;
    frozenLod2NpcCount: number;
    skinnedNpcCount: number;
    animatedNpcSamples: PreciousQaNpcSample[];
  };
  traffic: {
    activeCount: number;
    vehicles: PreciousQaTrafficVehicleSample[];
  };
  pedestrians: {
    activeCount: number;
    onSidewalkOrPlaza: number;
    inInterior: number;
    onCrosswalk: number;
    onRoadOutsideCrosswalk: number;
    crosswalkAlignmentMaxErrM: number;
  };
  interiors: {
    byBuilding: Record<string, PreciousQaBuildingOccupancy>;
    openCommercialEmptyCount: number;
  };
  audioSignal: AudioSignalMetrics;
  killSwitches: PreciousQaKillSwitches;
}

interface TrafficKinematicsMemo {
  x: number;
  y: number;
  heading: number;
  prevSpeed: number;
  /** Previous-frame/slice speed register shifted into `prevSpeed` on the next `dt > 1e-4` tick. */
  currSpeed: number;
  simTimeSec: number;
  vx: number;
  vy: number;
  deltaLatMid: number;
  deltaPos: number;
  /** True when `vx/vy/delta*` came from genuine per-slice sim telemetry (already in sim-seconds). */
  fromSimSlice: boolean;
  /** Latched true if any physics slice in the current rendered frame moved sideways while stopped. */
  batchSidewaysStopped: boolean;
  /** Latched true if any moving physics slice in the current rendered frame exceeded crabbing KS-B (>0.35). */
  batchMovingCrabbed: boolean;
  stuckSeconds: number;
}

interface NpcKinematicsMemo {
  x: number;
  y: number;
  simTimeSec: number;
  speed: number;
}

export interface QaDiagnosticsInput {
  snapshot: GameSnapshot;
  simTimeSec: number;
  cameraMode: CameraMode;
  cameraPosition: THREE.Vector3;
  cameraYawRad: number;
  cameraPitchRad: number;
  occludersFadedCount?: number;
  fpAimTarget?: PreciousQaAimTarget | null;
  playerRig: CharacterRig3D | null;
  playerFpHands: FirstPersonHandsRig | null;
  npcRigs: ReadonlyMap<string, CharacterRig3D>;
  buildings: ReadonlyArray<BuiltBuilding3D>;
  roadSystem: BuiltRoadSystem | null;
  audioSignal: AudioSignalMetrics;
  tracker?: QaTelemetryTracker;
}

const COMMERCIAL_BUILDING_KINDS = new Set<string>([
  'market_building',
  'bakery',
  'cafe',
  'bookstore',
  'work_building',
  'office_plaza',
  'clinic',
  'civic_hall',
  'gas_station',
]);

const WORKER_ACTIVITY_NAMES = new Set<string>([
  'working',
  'working_counter',
  'working_desk',
  'cooking',
  'staffing',
]);

const ROUND_4 = (v: number): number =>
  Number.isFinite(v) ? Math.round(v * 10000) / 10000 : 0;

/**
 * Checks whether an Object3D subtree contains at least one THREE.SkinnedMesh.
 */
export function hasSkinnedMesh(root: THREE.Object3D | null | undefined): boolean {
  if (!root) return false;
  let found = false;
  root.traverse((obj) => {
    if (found) return;
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh || obj instanceof THREE.SkinnedMesh) {
      found = true;
    }
  });
  return found;
}

/**
 * Reads active clip metadata from a CharacterRig3D's animator or userData.activeClip.
 */
export function readRigActiveClip(rig: CharacterRig3D | null | undefined): string | null {
  if (!rig) return null;
  const fromAnimator = rig.animator?.getActiveClipName?.();
  if (typeof fromAnimator === 'string' && fromAnimator.length > 0) return fromAnimator;
  const clip = rig.root.userData?.activeClip;
  return typeof clip === 'string' && clip.length > 0 ? clip : null;
}

const LEFT_HIP_BONE_NAMES = [
  'UpperLegL',
  'LeftUpLeg',
  'UpperLeg.L',
  'UpperLeg_L',
  'ThighL',
  'Thigh.L',
  'mixamorigLeftUpLeg',
] as const;

const RIGHT_HIP_BONE_NAMES = [
  'UpperLegR',
  'RightUpLeg',
  'UpperLeg.R',
  'UpperLeg_R',
  'ThighR',
  'Thigh.R',
  'mixamorigRightUpLeg',
] as const;

const LEFT_ARM_BONE_NAMES = [
  'UpperArmL',
  'LeftArm',
  'UpperArm.L',
  'UpperArm_L',
  'ShoulderL',
  'mixamorigLeftArm',
] as const;

const RIGHT_ARM_BONE_NAMES = [
  'UpperArmR',
  'RightArm',
  'UpperArm.R',
  'UpperArm_R',
  'ShoulderR',
  'mixamorigRightArm',
] as const;

function readBoneFlexionRad(bone: THREE.Bone): number {
  const rx = bone.rotation.x;
  const rz = bone.rotation.z;
  return Math.abs(rx) >= Math.abs(rz) ? rx : rz;
}

function findSkeletonBoneRotation(
  rig: CharacterRig3D,
  names: readonly string[],
): number | null {
  if (rig.bonesByName) {
    for (let i = 0; i < names.length; i += 1) {
      const b = rig.bonesByName[names[i]!];
      if (b) return readBoneFlexionRad(b);
    }
  }
  let result: number | null = null;
  rig.root.traverse((obj) => {
    if (result !== null) return;
    if ((obj as THREE.Bone).isBone && names.includes(obj.name)) {
      result = readBoneFlexionRad(obj as THREE.Bone);
    }
  });
  return result;
}

interface LegacyRigidRigCompat {
  lod?: number;
  lod1Group?: { visible: boolean };
  lod2Group?: { visible: boolean };
  leftHip?: { rotation: { z: number } };
  rightHip?: { rotation: { z: number } };
  leftShoulder?: { rotation: { z: number } };
  rightShoulder?: { rotation: { z: number } };
}

function isSyntheticFrozenRigidRig(rig: CharacterRig3D, skinned: boolean): boolean {
  if (skinned) return false;
  const legacy = rig as unknown as LegacyRigidRigCompat;
  if (legacy.lod === 2 && Boolean(legacy.lod2Group?.visible) && !legacy.lod1Group?.visible) {
    return true;
  }
  // Any non-skinned rig without an animator and without legacy movable limb pivots is a frozen statue
  if (!rig.animator && !legacy.leftHip && !legacy.rightHip) {
    return true;
  }
  return false;
}

/**
 * Reads live limb joint angles (radians) from a CharacterRig3D.
 * Reads real Skeleton bone rotations on SkinnedMesh rigs; returns 0 for any
 * synthetic non-skinned frozen LOD2 statue rig.
 */
export function readCharacterLimbSample(rig: CharacterRig3D | null | undefined): PreciousQaLimbSample {
  if (!rig) {
    return { lHip: 0, rHip: 0, lShoulder: 0, rShoulder: 0 };
  }
  const skinned = hasSkinnedMesh(rig.root);
  if (skinned) {
    const lHip = findSkeletonBoneRotation(rig, LEFT_HIP_BONE_NAMES);
    const rHip = findSkeletonBoneRotation(rig, RIGHT_HIP_BONE_NAMES);
    const lShoulder = findSkeletonBoneRotation(rig, LEFT_ARM_BONE_NAMES);
    const rShoulder = findSkeletonBoneRotation(rig, RIGHT_ARM_BONE_NAMES);
    if (lHip !== null || rHip !== null || lShoulder !== null || rShoulder !== null) {
      return {
        lHip: ROUND_4(lHip ?? 0),
        rHip: ROUND_4(rHip ?? 0),
        lShoulder: ROUND_4(lShoulder ?? 0),
        rShoulder: ROUND_4(rShoulder ?? 0),
      };
    }
  }
  if (isSyntheticFrozenRigidRig(rig, skinned)) {
    return { lHip: 0, rHip: 0, lShoulder: 0, rShoulder: 0 };
  }
  const legacy = rig as unknown as LegacyRigidRigCompat;
  return {
    lHip: ROUND_4(legacy.leftHip?.rotation.z ?? 0),
    rHip: ROUND_4(legacy.rightHip?.rotation.z ?? 0),
    lShoulder: ROUND_4(legacy.leftShoulder?.rotation.z ?? 0),
    rShoulder: ROUND_4(legacy.rightShoulder?.rotation.z ?? 0),
  };
}

/**
 * Extracts world-space centers of 3D crosswalks directly from the live `road_white_markings`
 * InstancedMeshes emitted by `roadRibbonBuilder3d.ts` via order-independent single-linkage
 * connected-component clustering (`<= 2.5m`), then computes the symmetric Hausdorff maximum
 * Euclidean discrepancy (meters) against canonical `@precious/core` `CrosswalkZone` centers.
 */
export function computeCrosswalkAlignmentMaxErrM(roadSystem: BuiltRoadSystem | null): number {
  const canonical = getCanonicalCrosswalks();
  if (canonical.length === 0) return 0;

  const coreCenters = canonical.map((zone) => {
    const wp = tileToWorld3D(zone.centerX, zone.centerY);
    return { x: wp.x, z: wp.z };
  });

  // Extract rendered 3D zebra stripe positions from roadSystem sectors
  const renderedStripes: Array<{ x: number; z: number }> = [];
  if (roadSystem) {
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    for (const sector of roadSystem.sectors) {
      sector.group.traverse((obj) => {
        if (obj.name !== 'road_white_markings') return;
        const inst = obj as THREE.InstancedMesh;
        if (!inst.isInstancedMesh) return;
        const zebraOffset =
          typeof inst.userData?.zebraOffset === 'number' ? inst.userData.zebraOffset : 0;
        const zebraCount =
          typeof inst.userData?.zebraCount === 'number' ? inst.userData.zebraCount : 0;
        for (let i = 0; i < zebraCount; i += 1) {
          inst.getMatrixAt(zebraOffset + i, mat);
          pos.setFromMatrixPosition(mat);
          renderedStripes.push({ x: pos.x, z: pos.z });
        }
      });
    }
  }

  if (renderedStripes.length === 0) {
    // If no 3D roadSystem was supplied (e.g. headless unit test without roads), report 0
    return roadSystem ? 999 : 0;
  }

  // Order-independent single-linkage connected-component clustering (<= 2.5m):
  // stripes inside one crosswalk are 1.05m apart (always merge into 1 exact component),
  // while distinct canonical crosswalks are >= 9.6m center-to-center (never cross-merge).
  const CLUSTER_DIST_SQ = 2.5 * 2.5;
  const visited = new Uint8Array(renderedStripes.length);
  const renderedCenters: Array<{ x: number; z: number }> = [];
  const queue: number[] = [];

  for (let i = 0; i < renderedStripes.length; i += 1) {
    if (visited[i]) continue;
    visited[i] = 1;
    queue.length = 0;
    queue.push(i);
    let sumX = 0;
    let sumZ = 0;
    let count = 0;
    for (let qi = 0; qi < queue.length; qi += 1) {
      const curIdx = queue[qi]!;
      const cur = renderedStripes[curIdx]!;
      sumX += cur.x;
      sumZ += cur.z;
      count += 1;
      for (let j = 0; j < renderedStripes.length; j += 1) {
        if (visited[j]) continue;
        const other = renderedStripes[j]!;
        const dx = cur.x - other.x;
        const dz = cur.z - other.z;
        if (dx * dx + dz * dz <= CLUSTER_DIST_SQ) {
          visited[j] = 1;
          queue.push(j);
        }
      }
    }
    renderedCenters.push({ x: sumX / count, z: sumZ / count });
  }

  // Symmetric Hausdorff-style max nearest-neighbor error between canonical core & 3D crosswalks
  let maxErr = 0;
  for (const cc of coreCenters) {
    let best = Infinity;
    for (const rc of renderedCenters) {
      const d = Math.hypot(cc.x - rc.x, cc.z - rc.z);
      if (d < best) best = d;
    }
    if (best > maxErr) maxErr = best;
  }
  for (const rc of renderedCenters) {
    let best = Infinity;
    for (const cc of coreCenters) {
      const d = Math.hypot(rc.x - cc.x, rc.z - cc.z);
      if (d < best) best = d;
    }
    if (best > maxErr) maxErr = best;
  }
  return ROUND_4(maxErr);
}

/**
 * Counts visible exterior attachments (shop signs, awnings, gas canopies, front exterior doors)
 * that remain un-hidden while the building is in Isometric cutaway mode.
 */
export function countCutawayFloatingExteriorMeshes(building: BuiltBuilding3D | null): number {
  if (!building) return 0;
  // Only count when building is actively cut away (roof hidden)
  if (building.roofGroup.visible) return 0;

  let floatingCount = 0;
  const cutawaySet = new Set<THREE.Object3D>(building.cutawayWalls);
  const signMatSet = new Set<THREE.Material>(building.shopSignMats);
  const canopyLedSet = new Set<THREE.Material>(building.canopyLedMats);

  // 1. Direct visible sign face or canopy LED meshes hanging off building.root (not in cutawayWalls/roofGroup)
  for (const child of building.root.children) {
    if (
      child === building.roofGroup ||
      child === building.interiorGroup ||
      child === building.ceilingGroup ||
      cutawaySet.has(child) ||
      !child.visible
    ) {
      continue;
    }
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      const mat = mesh.material;
      const mats = Array.isArray(mat) ? mat : [mat];
      if (mats.some((m) => signMatSet.has(m) || canopyLedSet.has(m))) {
        floatingCount += 1;
      }
    }
  }

  // 2. Commercial awning/canopy/sign-box geometry batched outside cutawayWalls (e.g. chunkStaticBatcher)
  const isCommercial = !isResidentialBuildingKind(building.footprint.kind);
  if (isCommercial) {
    const hasCutawayAwningOrCanopy = building.cutawayWalls.some(
      (obj) =>
        obj.userData?.cutawayAttachment === 'awning' ||
        obj.userData?.cutawayAttachment === 'canopy',
    );
    const hasCutawaySignBox = building.cutawayWalls.some(
      (obj) => obj.userData?.cutawayAttachment === 'sign',
    );
    // Commercial buildings always emit either a gas canopy or front awning + sign backing box
    if (!hasCutawayAwningOrCanopy) {
      floatingCount += 1;
    }
    if (!hasCutawaySignBox && building.shopSignMats.length > 0) {
      floatingCount += 1;
    }
  }

  // 3. Exterior front/south/east door pivots still visible during cutaway
  const fp = building.footprint;
  for (const door of building.doors) {
    if (!door.pivot.visible || cutawaySet.has(door.pivot)) continue;
    // Parse door edge key "tx,ty:dir" to check if it lies on south (maxTy+1:north) or east (maxTx+1:west) exterior wall
    const [coordPart, dir] = door.key.split(':');
    const [txStr, tyStr] = (coordPart ?? '').split(',');
    const dtx = Number(txStr);
    const dty = Number(tyStr);
    const isSouthFrontDoor = dir === 'north' && dty === fp.maxTy + 1;
    const isEastFrontDoor = dir === 'west' && dtx === fp.maxTx + 1;
    if (isSouthFrontDoor || isEastFrontDoor) {
      floatingCount += 1;
    }
  }

  return floatingCount;
}

/**
 * Stateful read-only telemetry tracker (lives in apps/web ThreeWorldRenderer).
 * Tracks consecutive vehicle & NPC positions across simulation ticks to measure real
 * lateral crabbing speed, stuck duration, and actual ground speed without mutating @precious/core.
 */
export class QaTelemetryTracker {
  private readonly trafficMemos = new Map<string, TrafficKinematicsMemo>();
  private readonly npcMemos = new Map<string, NpcKinematicsMemo>();
  private lastRoadSystemRef: BuiltRoadSystem | null = null;
  private cachedCrosswalkErrM: number | null = null;
  private hasTrafficSlicesThisFrame = false;

  public reset(): void {
    this.trafficMemos.clear();
    this.npcMemos.clear();
    this.lastRoadSystemRef = null;
    this.cachedCrosswalkErrM = null;
    this.hasTrafficSlicesThisFrame = false;
  }

  public recordTrafficSlice(
    vehicles: ReadonlyArray<TrafficSliceTelemetrySample>,
    sliceSimDt: number,
    _speedScale: number,
    sliceIndex: number,
  ): void {
    if (!Number.isFinite(sliceSimDt) || sliceSimDt <= 1e-4) {
      return;
    }
    this.hasTrafficSlicesThisFrame = true;
    const isNewBatch = sliceIndex === 0;
    const seen = new Set<string>();

    for (let i = 0; i < vehicles.length; i += 1) {
      const v = vehicles[i]!;
      seen.add(v.id);
      const prev = this.trafficMemos.get(v.id);
      if (!prev) {
        this.trafficMemos.set(v.id, {
          x: v.x,
          y: v.y,
          heading: v.heading,
          prevSpeed: v.speed,
          currSpeed: v.speed,
          simTimeSec: 0,
          vx: Number.isFinite(v.vx) ? v.vx : Math.cos(v.heading) * v.speed,
          vy: Number.isFinite(v.vy) ? v.vy : Math.sin(v.heading) * v.speed,
          deltaLatMid: 0,
          deltaPos: 0,
          fromSimSlice: true,
          batchSidewaysStopped: false,
          batchMovingCrabbed: false,
          stuckSeconds: v.stuckSeconds,
        });
        continue;
      }

      const dx = v.x - prev.x;
      const dy = v.y - prev.y;
      const deltaPos = Math.hypot(dx, dy);
      const vx = dx / sliceSimDt;
      const vy = dy / sliceSimDt;
      const dHeading = wrapVehicleAngle(v.heading - prev.heading);
      const thetaMid = wrapVehicleAngle(prev.heading + 0.5 * dHeading);
      const deltaLatMid = -Math.sin(thetaMid) * dx + Math.cos(thetaMid) * dy;
      const slicePrevSpeed = prev.currSpeed;
      const sliceFdLatRatio = deltaPos > 0.005 ? Math.abs(deltaLatMid) / deltaPos : 0;
      const sliceRawFdRatio = deltaPos > 1e-4 ? Math.abs(deltaLatMid) / deltaPos : 0;
      const sliceFdLatSpeed = deltaLatMid / sliceSimDt;
      const sliceCoreLatRatio = Math.abs(v.lateralSpeed) / Math.max(Math.abs(v.speed), 0.1);
      const sliceEffLatRatio = Math.max(sliceFdLatRatio, sliceCoreLatRatio);

      // Strict per-slice stopped-sideways guard across ALL speeds (1x..20x, zero ratio escape hatch when already stopped)
      const sliceWasAlreadyStopped = Math.abs(slicePrevSpeed) < 0.05;
      const sliceIsGenuineBraking = !sliceWasAlreadyStopped && sliceRawFdRatio <= 0.15;
      const sliceSidewaysStopped =
        Math.abs(v.speed) < 0.05 &&
        (Math.abs(v.lateralSpeed) > 0.05 ||
          (!sliceIsGenuineBraking &&
            (Math.abs(sliceFdLatSpeed) > 0.05 || Math.abs(deltaLatMid) > 0.01)));
      const sliceMovingCrabbed = Math.abs(v.speed) > 0.1 && sliceEffLatRatio > 0.35;

      const isStuck = Math.abs(v.speed) < 0.05 && deltaPos < 0.02;
      prev.x = v.x;
      prev.y = v.y;
      prev.heading = v.heading;
      prev.currSpeed = v.speed;
      prev.stuckSeconds = isStuck ? prev.stuckSeconds + sliceSimDt : 0;

      if (isNewBatch || !prev.fromSimSlice) {
        prev.prevSpeed = slicePrevSpeed;
        prev.vx = vx;
        prev.vy = vy;
        prev.deltaLatMid = deltaLatMid;
        prev.deltaPos = deltaPos;
        prev.fromSimSlice = true;
        prev.batchSidewaysStopped = sliceSidewaysStopped;
        prev.batchMovingCrabbed = sliceMovingCrabbed;
      } else {
        const prevBatchFdRatio =
          prev.deltaPos > 0.005 ? Math.abs(prev.deltaLatMid) / prev.deltaPos : 0;
        const prevBatchLatSpeed =
          prev.deltaPos > 1e-6 && prev.vx * prev.vx + prev.vy * prev.vy > 1e-8
            ? Math.hypot(prev.vx, prev.vy) * (prev.deltaLatMid / prev.deltaPos)
            : 0;
        const prevHasAnomaly =
          prev.batchSidewaysStopped || prev.batchMovingCrabbed || prevBatchFdRatio > 0.15;
        const curStoppedCleanly = Math.abs(v.speed) < 0.05 && !sliceSidewaysStopped;

        if (sliceSidewaysStopped && !prev.batchSidewaysStopped) {
          prev.prevSpeed = slicePrevSpeed;
          prev.vx = vx;
          prev.vy = vy;
          prev.deltaLatMid = deltaLatMid;
          prev.deltaPos = deltaPos;
        } else if (!prev.batchSidewaysStopped) {
          if (curStoppedCleanly && !prevHasAnomaly) {
            prev.prevSpeed = slicePrevSpeed;
            prev.vx = vx;
            prev.vy = vy;
            prev.deltaLatMid = deltaLatMid;
            prev.deltaPos = deltaPos;
          } else if (
            sliceFdLatRatio > prevBatchFdRatio ||
            (sliceFdLatRatio === prevBatchFdRatio &&
              Math.abs(sliceFdLatSpeed) > Math.abs(prevBatchLatSpeed))
          ) {
            prev.prevSpeed = slicePrevSpeed;
            prev.vx = vx;
            prev.vy = vy;
            prev.deltaLatMid = deltaLatMid;
            prev.deltaPos = deltaPos;
          }
        }
        if (sliceSidewaysStopped) prev.batchSidewaysStopped = true;
        if (sliceMovingCrabbed) prev.batchMovingCrabbed = true;
      }
    }

    for (const id of this.trafficMemos.keys()) {
      if (!seen.has(id)) {
        this.trafficMemos.delete(id);
      }
    }
  }

  public recordFrame(snapshot: GameSnapshot, simTimeSec: number): void {
    const seenTraffic = new Set<string>();
    if (this.hasTrafficSlicesThisFrame) {
      for (const v of snapshot.trafficVehicles) {
        seenTraffic.add(v.id);
        const existing = this.trafficMemos.get(v.id);
        if (existing) {
          existing.simTimeSec = simTimeSec;
        } else {
          this.trafficMemos.set(v.id, {
            x: v.x,
            y: v.y,
            heading: v.heading,
            prevSpeed: v.speed,
            currSpeed: v.speed,
            simTimeSec,
            vx: Number.isFinite(v.vx) ? v.vx : Math.cos(v.heading) * v.speed,
            vy: Number.isFinite(v.vy) ? v.vy : Math.sin(v.heading) * v.speed,
            deltaLatMid: 0,
            deltaPos: 0,
            fromSimSlice: false,
            batchSidewaysStopped: false,
            batchMovingCrabbed: false,
            stuckSeconds: 0,
          });
        }
      }
      for (const id of this.trafficMemos.keys()) {
        if (!seenTraffic.has(id)) {
          this.trafficMemos.delete(id);
        }
      }
      this.hasTrafficSlicesThisFrame = false;
    } else {
      for (const v of snapshot.trafficVehicles) {
        seenTraffic.add(v.id);
        const prev = this.trafficMemos.get(v.id);
        if (!prev) {
          this.trafficMemos.set(v.id, {
            x: v.x,
            y: v.y,
            heading: v.heading,
            prevSpeed: v.speed,
            currSpeed: v.speed,
            simTimeSec,
            vx: Number.isFinite(v.vx) ? v.vx : Math.cos(v.heading) * v.speed,
            vy: Number.isFinite(v.vy) ? v.vy : Math.sin(v.heading) * v.speed,
            deltaLatMid: 0,
            deltaPos: 0,
            fromSimSlice: false,
            batchSidewaysStopped: false,
            batchMovingCrabbed: false,
            stuckSeconds: 0,
          });
          continue;
        }
        const dt = simTimeSec - prev.simTimeSec;
        if (dt < 0) {
          prev.x = v.x;
          prev.y = v.y;
          prev.heading = v.heading;
          prev.prevSpeed = v.speed;
          prev.currSpeed = v.speed;
          prev.simTimeSec = simTimeSec;
          prev.vx = Number.isFinite(v.vx) ? v.vx : Math.cos(v.heading) * v.speed;
          prev.vy = Number.isFinite(v.vy) ? v.vy : Math.sin(v.heading) * v.speed;
          prev.deltaLatMid = 0;
          prev.deltaPos = 0;
          prev.fromSimSlice = false;
          prev.batchSidewaysStopped = false;
          prev.batchMovingCrabbed = false;
          prev.stuckSeconds = 0;
        } else if (dt > 1e-4) {
          const dx = v.x - prev.x;
          const dy = v.y - prev.y;
          const vx = dx / dt;
          const vy = dy / dt;
          const dHeading = wrapVehicleAngle(v.heading - prev.heading);
          const thetaMid = wrapVehicleAngle(prev.heading + 0.5 * dHeading);
          const deltaLatMid = -Math.sin(thetaMid) * dx + Math.cos(thetaMid) * dy;
          const deltaPos = Math.hypot(dx, dy);
          const isStuck = Math.abs(v.speed) < 0.05 && deltaPos < 0.02;
          prev.x = v.x;
          prev.y = v.y;
          prev.heading = v.heading;
          prev.prevSpeed = prev.currSpeed;
          prev.currSpeed = v.speed;
          prev.simTimeSec = simTimeSec;
          prev.vx = vx;
          prev.vy = vy;
          prev.deltaLatMid = deltaLatMid;
          prev.deltaPos = deltaPos;
          prev.fromSimSlice = false;
          prev.batchSidewaysStopped = false;
          prev.batchMovingCrabbed = false;
          prev.stuckSeconds = isStuck ? prev.stuckSeconds + dt : 0;
        }
      }
      for (const id of this.trafficMemos.keys()) {
        if (!seenTraffic.has(id)) {
          this.trafficMemos.delete(id);
        }
      }
    }

    const seenNpcs = new Set<string>();
    for (const npc of snapshot.npcs) {
      seenNpcs.add(npc.id);
      const prev = this.npcMemos.get(npc.id);
      if (!prev) {
        this.npcMemos.set(npc.id, {
          x: npc.x,
          y: npc.y,
          simTimeSec,
          speed: 0,
        });
        continue;
      }
      const dt = simTimeSec - prev.simTimeSec;
      if (dt < 0) {
        prev.x = npc.x;
        prev.y = npc.y;
        prev.simTimeSec = simTimeSec;
        prev.speed = 0;
      } else if (dt > 1e-4) {
        const speed = Math.hypot(npc.x - prev.x, npc.y - prev.y) / dt;
        prev.x = npc.x;
        prev.y = npc.y;
        prev.simTimeSec = simTimeSec;
        prev.speed = speed;
      }
    }
    for (const id of this.npcMemos.keys()) {
      if (!seenNpcs.has(id)) {
        this.npcMemos.delete(id);
      }
    }
  }

  public getTrafficMemo(id: string): TrafficKinematicsMemo | undefined {
    return this.trafficMemos.get(id);
  }

  public getNpcSpeed(id: string): number {
    return this.npcMemos.get(id)?.speed ?? 0;
  }

  public getCrosswalkAlignmentMaxErrM(roadSystem: BuiltRoadSystem | null): number {
    if (roadSystem === this.lastRoadSystemRef && this.cachedCrosswalkErrM !== null) {
      return this.cachedCrosswalkErrM;
    }
    this.lastRoadSystemRef = roadSystem;
    this.cachedCrosswalkErrM = computeCrosswalkAlignmentMaxErrM(roadSystem);
    return this.cachedCrosswalkErrM;
  }
}

let cachedCrosswalkTileKeys: Set<string> | null = null;
function getCoreCrosswalkTileKeys(): Set<string> {
  if (cachedCrosswalkTileKeys) return cachedCrosswalkTileKeys;
  const keys = new Set<string>();
  for (const zone of getCanonicalCrosswalks()) {
    for (const t of zone.tiles) {
      keys.add(`${t.tx},${t.ty}`);
    }
  }
  cachedCrosswalkTileKeys = keys;
  return keys;
}

function getFixedTileAt(tx: number, ty: number): TileKind {
  const fixed = getFixedWorld();
  const rx = Math.round(tx);
  const ry = Math.round(ty);
  if (rx < 0 || ry < 0 || rx >= fixed.width || ry >= fixed.height) {
    return 'grass';
  }
  return fixed.tiles[ry * fixed.width + rx] ?? 'grass';
}

function isTileInsideBuildingBounds(tx: number, ty: number, fp: BuildingFootprint): boolean {
  return tx >= fp.minTx && tx <= fp.maxTx && ty >= fp.minTy && ty <= fp.maxTy;
}

/**
 * Pure read-only aggregator producing the full `PreciousQaDebugSnapshot` from live
 * simulation snapshot, 3D scene graph, and Web Audio signal telemetry.
 */
export function buildQaDebugSnapshot(input: QaDiagnosticsInput): PreciousQaDebugSnapshot {
  const {
    snapshot,
    simTimeSec,
    cameraMode,
    cameraPosition,
    cameraYawRad,
    cameraPitchRad,
    occludersFadedCount = 0,
    fpAimTarget = null,
    playerRig,
    playerFpHands,
    npcRigs,
    buildings,
    roadSystem,
    audioSignal,
    tracker,
  } = input;

  const fixed = getFixedWorld();
  const inCar = snapshot.car.inCar;
  const focusTx = inCar ? snapshot.car.x : snapshot.player.x;
  const focusTy = inCar ? snapshot.car.y : snapshot.player.y;
  const focusWorld = tileToWorld3D(focusTx, focusTy, inCar ? 1.1 : 1.55);
  const distanceM = ROUND_4(
    Math.hypot(
      cameraPosition.x - focusWorld.x,
      cameraPosition.y - focusWorld.y,
      cameraPosition.z - focusWorld.z,
    ),
  );

  // Check 3P interior wall clip: either camera distance collapsed to face (< 0.72m)
  // OR camera position fell outside the player's current interior building bounds
  let wallClipDetected = false;
  const currentBuildingId = snapshot.player.currentBuildingId;
  if (cameraMode === 'third_person' && !inCar && currentBuildingId !== null) {
    const playerHeadDistM = Math.hypot(
      cameraPosition.x - focusWorld.x,
      cameraPosition.z - focusWorld.z,
    );
    const currentFp = fixed.buildings.find((b) => b.id === currentBuildingId) ?? null;
    const { tx: camTx, ty: camTy } = world3DToTile(cameraPosition.x, cameraPosition.z);
    const camOutsideInterior =
      currentFp !== null &&
      (camTx < currentFp.minTx - 0.45 ||
        camTx > currentFp.maxTx + 0.45 ||
        camTy < currentFp.minTy - 0.45 ||
        camTy > currentFp.maxTy + 0.45);
    if (playerHeadDistM < 0.72 || camOutsideInterior) {
      wallClipDetected = true;
    }
  }

  // Cutaway building & floating exterior mesh audit
  const cutawayBuilding =
    cameraMode === 'isometric' && currentBuildingId !== null
      ? buildings.find((b) => b.id === currentBuildingId && !b.roofGroup.visible) ?? null
      : null;
  const cutawayBuildingId = cutawayBuilding ? cutawayBuilding.id : null;
  const cutawayFloatingExteriorMeshes = countCutawayFloatingExteriorMeshes(cutawayBuilding);
  const fpHandsVisible = Boolean(playerFpHands?.root.visible);

  // Characters & NPC animation audit
  const playerSkinned = hasSkinnedMesh(playerRig?.root);
  const playerActiveClip = readRigActiveClip(playerRig);
  const playerLimbSampleRad = readCharacterLimbSample(playerRig);

  let visibleNpcCount = 0;
  let frozenLod2NpcCount = 0;
  let skinnedNpcCount = 0;
  const npcById = new Map(snapshot.npcs.map((n) => [n.id, n]));
  const npcSamples: PreciousQaNpcSample[] = [];

  for (const [id, rig] of npcRigs.entries()) {
    if (!rig.root.visible) continue;
    visibleNpcCount += 1;
    const skinned = hasSkinnedMesh(rig.root);
    if (skinned) skinnedNpcCount += 1;
    const isFrozenLod2 = isSyntheticFrozenRigidRig(rig, skinned);
    if (isFrozenLod2) frozenLod2NpcCount += 1;

    const npc = npcById.get(id);
    const distM = ROUND_4(rig.root.position.distanceTo(cameraPosition));
    const limbs = readCharacterLimbSample(rig);
    const trackedSpeed = tracker ? tracker.getNpcSpeed(id) : 0;
    const maybeSpeed =
      typeof npc?.speed === 'number' && Number.isFinite(npc.speed) && npc.speed > 0
        ? npc.speed
        : npc?.speedTilesPerSec;
    const npcSpeed = typeof maybeSpeed === 'number' ? maybeSpeed : trackedSpeed;

    npcSamples.push({
      id,
      distM,
      lod: rig.lod,
      speed: ROUND_4(npcSpeed),
      activity: npc?.activity ?? 'unknown',
      clip: readRigActiveClip(rig),
      lHipRad: limbs.lHip,
      rHipRad: limbs.rHip,
      lShoulderRad: limbs.lShoulder,
      rShoulderRad: limbs.rShoulder,
    });
  }

  npcSamples.sort((a, b) => a.distM - b.distM);
  const animatedNpcSamples = npcSamples.slice(0, 12);

  // Traffic kinematics & sidewalk check (midpoint-heading scale-invariant across 1x..20x + kind-accurate hull)
  const trafficVehicles: PreciousQaTrafficVehicleSample[] = [];
  const speedScale = Math.max(1, Number.isFinite(snapshot.speed) && snapshot.speed > 0 ? snapshot.speed : 1);
  for (const v of snapshot.trafficVehicles) {
    const memo = tracker?.getTrafficMemo(v.id);
    const hasCoreVel =
      typeof v.vx === 'number' &&
      Number.isFinite(v.vx) &&
      typeof v.vy === 'number' &&
      Number.isFinite(v.vy);
    const velScale = memo?.fromSimSlice ? 1 : speedScale;
    const vx = hasCoreVel
      ? v.vx
      : memo
        ? memo.vx / velScale
        : Math.cos(v.heading) * v.speed;
    const vy = hasCoreVel
      ? v.vy
      : memo
        ? memo.vy / velScale
        : Math.sin(v.heading) * v.speed;
    const coreLateralSpeed =
      typeof v.lateralSpeed === 'number' && Number.isFinite(v.lateralSpeed)
        ? v.lateralSpeed
        : -Math.sin(v.heading) * vx + Math.cos(v.heading) * vy;
    const deltaLatMid = memo ? memo.deltaLatMid : 0;
    const deltaPos = memo ? memo.deltaPos : 0;
    const fdLateralRatio = deltaPos > 0.005 ? Math.abs(deltaLatMid) / deltaPos : 0;
    const rawFdLateralRatio = deltaPos > 1e-4 ? Math.abs(deltaLatMid) / deltaPos : 0;
    const fdLateralSpeed =
      memo && memo.deltaPos > 1e-6 && memo.vx * memo.vx + memo.vy * memo.vy > 1e-8
        ? (Math.hypot(memo.vx, memo.vy) / velScale) * (deltaLatMid / memo.deltaPos)
        : 0;
    const coreLateralRatio = Math.abs(coreLateralSpeed) / Math.max(Math.abs(v.speed), 0.1);
    const lateralRatio = Math.max(fdLateralRatio, coreLateralRatio);
    const lateralSpeed =
      Math.abs(fdLateralSpeed) > Math.abs(coreLateralSpeed) ? fdLateralSpeed : coreLateralSpeed;
    const prevSpeed = memo ? memo.prevSpeed : v.speed;
    const wasStoppedAt1x = speedScale === 1 && Math.abs(prevSpeed) < 0.05;
    // Strict stopped-crabbing guard:
    // - When fed per-slice telemetry (`memo.fromSimSlice`), every single slice enforces zero ratio escape hatch
    //   when already stopped across ALL speeds (1x..20x) and latches any mid-frame violation in `batchSidewaysStopped`.
    // - Legacy frame-only fallback preserves strict 1x zero escape hatch (`speedScale === 1 && |prevSpeed| < 0.05`).
    const isGenuineBrakingToStop = !wasStoppedAt1x && rawFdLateralRatio <= 0.15;
    const movingSidewaysWhileStopped = memo?.fromSimSlice
      ? memo.batchSidewaysStopped ||
        (Math.abs(v.speed) < 0.05 && Math.abs(coreLateralSpeed) > 0.05)
      : Math.abs(v.speed) < 0.05 &&
        (Math.abs(coreLateralSpeed) > 0.05 ||
          (!isGenuineBrakingToStop &&
            (Math.abs(lateralSpeed) > 0.05 || Math.abs(deltaLatMid) > 0.01)));
    const tileKind = getFixedTileAt(v.x, v.y);

    // Check vehicle center + 4 kind-accurate hull corners against sidewalk tiles
    const dims = getVehicleDimensions(v.kind);
    const cosH = Math.cos(v.heading);
    const sinH = Math.sin(v.heading);
    const halfL = Math.max(dims.axleOffset + dims.radius * 0.65, 0.85);
    const halfW = Math.max(dims.radius, 0.42);
    let onSidewalk = tileKind === 'sidewalk';
    if (!onSidewalk) {
      const corners: ReadonlyArray<[number, number]> = [
        [v.x + cosH * halfL - sinH * halfW, v.y + sinH * halfL + cosH * halfW],
        [v.x + cosH * halfL + sinH * halfW, v.y + sinH * halfL - cosH * halfW],
        [v.x - cosH * halfL - sinH * halfW, v.y - sinH * halfL + cosH * halfW],
        [v.x - cosH * halfL + sinH * halfW, v.y - sinH * halfL - cosH * halfW],
      ];
      for (const [cx, cy] of corners) {
        if (getFixedTileAt(cx, cy) === 'sidewalk') {
          onSidewalk = true;
          break;
        }
      }
    }

    const coreStuck = typeof v.stuckSeconds === 'number' && Number.isFinite(v.stuckSeconds) ? v.stuckSeconds : 0;
    const stuckSeconds = Math.max(coreStuck, memo?.stuckSeconds ?? 0);

    trafficVehicles.push({
      id: v.id,
      x: ROUND_4(v.x),
      y: ROUND_4(v.y),
      heading: ROUND_4(v.heading),
      speed: ROUND_4(v.speed),
      vx: ROUND_4(vx),
      vy: ROUND_4(vy),
      lateralSpeed: ROUND_4(lateralSpeed),
      lateralRatio: ROUND_4(lateralRatio),
      movingSidewaysWhileStopped,
      tileKind,
      onSidewalk,
      stuckSeconds: ROUND_4(stuckSeconds),
    });
  }

  // Pedestrian tile classification & crosswalk alignment
  const crosswalkKeys = getCoreCrosswalkTileKeys();
  let onSidewalkOrPlaza = 0;
  let inInterior = 0;
  let onCrosswalk = 0;
  let onRoadOutsideCrosswalk = 0;

  // Interior occupancy per building (strictly audited against physical snapshot.npcs inside active city / bubble!)
  const activeCityId =
    snapshot.currentContainingCityId ??
    getCityAtTile(Math.round(snapshot.player.x), Math.round(snapshot.player.y)).id;
  const buildingById = new Map<string, BuildingFootprint>();
  const byBuilding: Record<string, PreciousQaBuildingOccupancy> = {};
  for (const b of fixed.buildings) {
    buildingById.set(b.id, b);
    if (COMMERCIAL_BUILDING_KINDS.has(b.kind) || b.kind === 'player_home') {
      const bCity =
        b.cityId ??
        getCityAtTile(
          Math.floor((b.minTx + b.maxTx) / 2),
          Math.floor((b.minTy + b.maxTy) / 2),
        ).id;
      const dist = Math.hypot(b.doorTile.tx - snapshot.player.x, b.doorTile.ty - snapshot.player.y);
      if (b.kind === 'player_home' || bCity === activeCityId || dist <= 72) {
        byBuilding[b.id] = { kind: b.kind, workers: 0, customers: 0, residents: 0 };
      }
    }
  }

  for (const npc of snapshot.npcs) {
    const rtx = Math.round(npc.x);
    const rty = Math.round(npc.y);
    const tile = getFixedTileAt(rtx, rty);

    if (isInteriorFloorTile(tile)) {
      inInterior += 1;
      const b =
        (npc.buildingId ? buildingById.get(npc.buildingId) : undefined) ??
        fixed.buildings.find((fp) => isTileInsideBuildingBounds(rtx, rty, fp));
      if (b) {
        if (!byBuilding[b.id]) {
          byBuilding[b.id] = { kind: b.kind, workers: 0, customers: 0, residents: 0 };
        }
        const entry = byBuilding[b.id]!;
        const role = npc.roleInBuilding;
        if (role === 'resident' || isResidentialBuildingKind(b.kind)) {
          entry.residents += 1;
        } else if (role === 'worker' || WORKER_ACTIVITY_NAMES.has(npc.activity)) {
          entry.workers += 1;
        } else {
          entry.customers += 1;
        }
      }
    } else if (tile === 'road' || tile === 'bridge') {
      // Check tile and immediate 1-tile neighbors for zebra_crosswalk
      let nearCw = crosswalkKeys.has(`${rtx},${rty}`);
      if (!nearCw) {
        for (let dy = -1; dy <= 1 && !nearCw; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (crosswalkKeys.has(`${rtx + dx},${rty + dy}`)) {
              nearCw = true;
              break;
            }
          }
        }
      }
      if (nearCw) {
        onCrosswalk += 1;
      } else {
        onRoadOutsideCrosswalk += 1;
      }
    } else {
      onSidewalkOrPlaza += 1;
    }
  }

  const hourFloat = snapshot.clock.hour + snapshot.clock.minute / 60;
  const isBusinessHours = snapshot.clock.hour >= 8 && snapshot.clock.hour < 18;
  let openCommercialEmptyCount = 0;
  if (isBusinessHours) {
    for (const entry of Object.values(byBuilding)) {
      if (
        COMMERCIAL_BUILDING_KINDS.has(entry.kind) &&
        isVenueOpenAtHour(entry.kind as BuildingFootprint['kind'], hourFloat) &&
        entry.workers === 0
      ) {
        openCommercialEmptyCount += 1;
      }
    }
  }

  const crosswalkAlignmentMaxErrM = tracker
    ? tracker.getCrosswalkAlignmentMaxErrM(roadSystem)
    : computeCrosswalkAlignmentMaxErrM(roadSystem);

  const killSwitches: PreciousQaKillSwitches = {
    ksA_frozenNpcLimbs: frozenLod2NpcCount > 0,
    ksB_trafficCrabbingOrSidewalk: trafficVehicles.some((v) => {
      const memo = tracker?.getTrafficMemo(v.id);
      return (
        v.movingSidewaysWhileStopped ||
        v.onSidewalk ||
        Boolean(memo?.batchMovingCrabbed) ||
        (Math.abs(v.speed) > 0.1 && v.lateralRatio > 0.35)
      );
    }),
    ksC_pedestriansJaywalking:
      onRoadOutsideCrosswalk > 0 || crosswalkAlignmentMaxErrM > 1.5,
    ksD_emptyOpenEstablishments: openCommercialEmptyCount > 0,
    ksE_camera3pInteriorBlocked: wallClipDetected,
    ksF_fpZombieHands:
      cameraMode === 'first_person' &&
      !inCar &&
      fpHandsVisible &&
      !snapshot.player.equippedWeaponId,
    ksG_cutawayFloatingSignOrAwning:
      cutawayBuildingId !== null && cutawayFloatingExteriorMeshes > 0,
    ksH_ciGateFailed: false,
  };

  return {
    simTimeSec: ROUND_4(simTimeSec),
    clock: {
      day: snapshot.clock.day,
      hour: snapshot.clock.hour,
      minute: snapshot.clock.minute,
      speed: snapshot.speed,
    },
    weather: {
      kind: snapshot.weather.kind,
      intensity: ROUND_4(snapshot.weather.intensity),
    },
    camera: {
      mode: cameraMode,
      inCar,
      distanceM,
      yawRad: ROUND_4(cameraYawRad),
      pitchRad: ROUND_4(cameraPitchRad),
      wallClipDetected,
      occludersFadedCount,
      cutawayBuildingId,
      cutawayFloatingExteriorMeshes,
      fpHandsVisible,
      fpAimTarget,
    },
    characters: {
      playerSkinned,
      playerActiveClip,
      playerLimbSampleRad,
      visibleNpcCount,
      frozenLod2NpcCount,
      skinnedNpcCount,
      animatedNpcSamples,
    },
    traffic: {
      activeCount: trafficVehicles.length,
      vehicles: trafficVehicles,
    },
    pedestrians: {
      activeCount: snapshot.npcs.length,
      onSidewalkOrPlaza,
      inInterior,
      onCrosswalk,
      onRoadOutsideCrosswalk,
      crosswalkAlignmentMaxErrM,
    },
    interiors: {
      byBuilding,
      openCommercialEmptyCount,
    },
    audioSignal,
    killSwitches,
  };
}
