import * as THREE from 'three';
import {
  CHUNK_SIZE,
  Chunk,
  PlayerPosture,
  TileKind,
  chunkKey,
  getCityAtTile,
} from '@precious/core';
import { BuiltBuilding3D, buildChunkBuildings3D } from './buildingBuilder';
import {
  MAX_CACHED_CHUNKS,
  PARKED_CARS_PER_FRAME_BUDGET,
  selectChunksToBuildThisFrame,
  selectLruChunksToEvict,
} from './perfScheduler';
import { BuiltChunkStreetscape, buildChunkStreetscape3D } from './streetscapeBuilder3d';
import { buildChunkTerrain3D, getTileTopY } from './terrainBuilder';
import { VehicleAssetLibrary3D, cityIdToPlatePrefix } from './vehicleAssets3d';
import {
  VehicleRig3D,
  createVehicleRig3D,
  disposeVehicleRig3D,
  updateVehicleRig3D,
} from './vehicleBuilder3d';
import { TILE_WORLD_SIZE } from './worldCoords';
import type { WorldMaterialLibrary3D } from './worldMaterials';

const MATERIAL_MAP_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'aoMap',
  'metalnessMap',
  'emissiveMap',
] as const;

export interface PendingParkedCar {
  pv: Chunk['parkedVehicles'][number];
  pvGroundY: number;
}

export interface CachedChunk3D {
  key: string;
  group: THREE.Group;
  bounds: THREE.Box3;
  centerX: number;
  centerZ: number;
  lastUsedFrame: number;
  inActiveWindow: boolean;
  buildings: BuiltBuilding3D[];
  streetscape: BuiltChunkStreetscape;
  parkedCars: VehicleRig3D[];
  pendingParkedCars: PendingParkedCar[];
}

export function disposeSingleMaterial(m: THREE.Material): void {
  if (m.userData?.shared === true) return;
  const rec = m as unknown as Record<string, unknown>;
  for (const key of MATERIAL_MAP_KEYS) {
    const tex = rec[key];
    if (tex instanceof THREE.Texture && tex.userData?.shared !== true) {
      tex.dispose();
    }
  }
  m.dispose();
}

export function disposeGroup(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      if (obj.geometry && obj.geometry.userData?.shared !== true) {
        obj.geometry.dispose();
      }
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) {
          disposeSingleMaterial(m);
        }
      } else if (obj.material) {
        disposeSingleMaterial(obj.material);
      }
      if (obj instanceof THREE.InstancedMesh) {
        obj.dispose();
      }
    }
  });
}

export function cardinalToHeading(facing: 'N' | 'S' | 'E' | 'W'): number {
  switch (facing) {
    case 'E':
      return 0;
    case 'S':
      return Math.PI / 2;
    case 'W':
      return Math.PI;
    case 'N':
    default:
      return -Math.PI / 2;
  }
}

export function getTileKindAtFromChunks(
  loadedChunksByKey: ReadonlyMap<string, Chunk>,
  tx: number,
  ty: number,
): TileKind | undefined {
  const itx = Math.floor(tx + 0.5);
  const ity = Math.floor(ty + 0.5);
  const cx = Math.floor(itx / CHUNK_SIZE);
  const cy = Math.floor(ity / CHUNK_SIZE);
  const chunk = loadedChunksByKey.get(chunkKey(cx, cy));
  if (!chunk) return undefined;
  const lx = itx - cx * CHUNK_SIZE;
  const ly = ity - cy * CHUNK_SIZE;
  return lx >= 0 && lx < CHUNK_SIZE && ly >= 0 && ly < CHUNK_SIZE
    ? chunk.tiles[ly * CHUNK_SIZE + lx]
    : undefined;
}

export function getVehicleGroundYFromChunks(
  loadedChunksByKey: ReadonlyMap<string, Chunk>,
  tx: number,
  ty: number,
): number {
  const tileKind = getTileKindAtFromChunks(loadedChunksByKey, tx, ty);
  if (tileKind === undefined || tileKind === 'road') return 0.026;
  if (tileKind === 'bridge') return 0.10;
  return getTileTopY(tileKind);
}

export function getGroundElevationFromChunks(
  loadedChunksByKey: ReadonlyMap<string, Chunk>,
  tx: number,
  ty: number,
  posture: PlayerPosture,
): { groundY: number; seatTopY: number; lyingSurfaceY: number } {
  const itx = Math.floor(tx + 0.5);
  const ity = Math.floor(ty + 0.5);
  const cx = Math.floor(itx / CHUNK_SIZE);
  const cy = Math.floor(ity / CHUNK_SIZE);
  const chunk = loadedChunksByKey.get(chunkKey(cx, cy));
  if (!chunk) {
    return { groundY: 0.14, seatTopY: 0.65, lyingSurfaceY: 0.14 };
  }
  const lx = itx - cx * CHUNK_SIZE;
  const ly = ity - cy * CHUNK_SIZE;
  const tileKind =
    lx >= 0 && lx < CHUNK_SIZE && ly >= 0 && ly < CHUNK_SIZE
      ? chunk.tiles[ly * CHUNK_SIZE + lx]
      : undefined;
  let groundY = getTileTopY(tileKind);

  // Check player_home concrete porch top (0.14 + 0.16/2 = 0.22m)
  for (const b of chunk.buildings) {
    if (b.kind === 'player_home') {
      if (
        Math.abs(tx - b.doorTile.tx) <= 0.55 &&
        ty >= b.maxTy + 0.48 &&
        ty <= b.maxTy + 0.96
      ) {
        groundY = Math.max(groundY, 0.22);
      }
    }
  }

  let seatTopY = 0.65;
  let lyingSurfaceY = groundY;

  if (posture === 'lying') {
    for (const furn of chunk.furniture) {
      if (
        (furn.kind === 'bed' || furn.kind === 'medical_bed') &&
        Math.hypot(furn.tx - tx, furn.ty - ty) < 1.15
      ) {
        lyingSurfaceY = 0.73;
        break;
      }
    }
  } else if (posture === 'seated') {
    let foundSeat = false;
    for (const furn of chunk.furniture) {
      if (
        (furn.kind === 'sofa' || furn.kind === 'chair') &&
        Math.hypot(furn.tx - tx, furn.ty - ty) < 1.05
      ) {
        seatTopY = furn.kind === 'chair' ? 0.665 : 0.64;
        foundSeat = true;
        break;
      }
    }
    if (!foundSeat) {
      for (const prop of chunk.streetProps) {
        if (prop.kind === 'bench' && Math.hypot(prop.tx - tx, prop.ty - ty) < 1.1) {
          seatTopY = 0.65;
          break;
        }
      }
    }
  }

  return { groundY, seatTopY, lyingSurfaceY };
}

export interface SyncChunkStreamParams {
  chunkGroup: THREE.Group;
  matLib: WorldMaterialLibrary3D;
  vehicleAssets: VehicleAssetLibrary3D | null;
  roadCorridorMask?: Uint8Array;
  chunks: Chunk[];
  focusTx: number;
  focusTy: number;
  chunkFrameTick: number;
  lastActiveChunkKeysSig: string;
  chunkCache: Map<string, CachedChunk3D>;
  loadedChunksByKey: Map<string, Chunk>;
  neededChunkKeysScratch: Set<string>;
  cachedChunkKeysScratch: Set<string>;
  lruEntriesScratch: Array<{ key: string; lastUsedFrame: number }>;
  onSyncPuddles: (chunks: Chunk[]) => void;
}

export interface SyncChunkStreamResult {
  activeSig: string;
  shadowDirty: boolean;
}

/**
 * Synchronizes the LRU chunk cache with the active streaming window, building AT MOST
 * 1 uncached chunk per frame (prioritizing the immediate player chunk) and evicting
 * stale entries beyond MAX_CACHED_CHUNKS while disposing InstancedMesh buffers cleanly.
 */
export function syncChunkStreamPool(params: SyncChunkStreamParams): SyncChunkStreamResult {
  const {
    chunkGroup,
    matLib,
    vehicleAssets,
    roadCorridorMask,
    chunks,
    focusTx,
    focusTy,
    chunkFrameTick,
    lastActiveChunkKeysSig,
    chunkCache,
    loadedChunksByKey,
    neededChunkKeysScratch: needed,
    cachedChunkKeysScratch: cachedKeys,
    lruEntriesScratch: lruEntries,
    onSyncPuddles,
  } = params;

  loadedChunksByKey.clear();
  needed.clear();
  cachedKeys.clear();
  for (const entry of chunkCache.values()) {
    entry.inActiveWindow = false;
    cachedKeys.add(entry.key);
  }

  let activeSig = '';
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i]!;
    const key = chunkKey(chunk.cx, chunk.cy);
    loadedChunksByKey.set(key, chunk);
    needed.add(key);
    activeSig += `${key};`;
    const existing = chunkCache.get(key);
    if (existing) {
      existing.inActiveWindow = true;
      existing.lastUsedFrame = chunkFrameTick;
    }
  }

  const focusCx = Math.floor(focusTx / CHUNK_SIZE);
  const focusCy = Math.floor(focusTy / CHUNK_SIZE);
  const immediateKey = chunkKey(focusCx, focusCy);
  const toBuild = selectChunksToBuildThisFrame(
    chunks,
    chunkKey,
    cachedKeys,
    focusCx,
    focusCy,
    immediateKey,
    1,
  );

  const materializeParkedCar = (
    entryGroup: THREE.Group,
    parkedCars: VehicleRig3D[],
    item: PendingParkedCar,
  ) => {
    const pv = item.pv;
    const pvCityPrefix = cityIdToPlatePrefix(getCityAtTile(pv.tx, pv.ty).id);
    const rig = createVehicleRig3D(pv.kind, pv.color, vehicleAssets ?? undefined, {
      plateKey: `parked:${pv.tx},${pv.ty}`,
      cityPrefix: pvCityPrefix,
      staticParked: true,
    });
    updateVehicleRig3D(rig, {
      x: pv.tx,
      y: pv.ty,
      groundY: item.pvGroundY,
      heading: cardinalToHeading(pv.facing),
      steeringAngle: 0,
      wheelSpinPhase: 0,
      pitch: 0,
      roll: 0,
      headlightsOn: false,
      brakeLightsOn: false,
      reverseLightsOn: false,
      hasDriver: false,
    });
    entryGroup.add(rig.root);
    parkedCars.push(rig);
  };

  let builtCount = 0;
  let shadowDirty = false;
  for (let bi = 0; bi < toBuild.length; bi += 1) {
    const chunk = toBuild[bi]!;
    const key = chunkKey(chunk.cx, chunk.cy);
    const group = new THREE.Group();
    const terrain = buildChunkTerrain3D(chunk, matLib, roadCorridorMask);
    group.add(terrain.group);

    const buildings = buildChunkBuildings3D(chunk, matLib);
    for (const b of buildings) {
      group.add(b.root);
    }

    const streetscape = buildChunkStreetscape3D(chunk, matLib);
    group.add(streetscape.group);

    const parkedCars: VehicleRig3D[] = [];
    const pendingParkedCars: PendingParkedCar[] = [];
    const isImmediate = key === immediateKey;
    for (const pv of chunk.parkedVehicles) {
      const lx = pv.tx - chunk.cx * CHUNK_SIZE;
      const ly = pv.ty - chunk.cy * CHUNK_SIZE;
      const pvTile =
        lx >= 0 && lx < CHUNK_SIZE && ly >= 0 && ly < CHUNK_SIZE
          ? chunk.tiles[ly * CHUNK_SIZE + lx]
          : undefined;
      const pvGroundY =
        pvTile === 'road' ? 0.026 : pvTile === 'bridge' ? 0.10 : getTileTopY(pvTile);
      const item: PendingParkedCar = { pv, pvGroundY };
      if (isImmediate) {
        materializeParkedCar(group, parkedCars, item);
      } else {
        pendingParkedCars.push(item);
      }
    }

    const minX = chunk.cx * CHUNK_SIZE * TILE_WORLD_SIZE - 4;
    const maxX = (chunk.cx + 1) * CHUNK_SIZE * TILE_WORLD_SIZE + 4;
    const minZ = chunk.cy * CHUNK_SIZE * TILE_WORLD_SIZE - 4;
    const maxZ = (chunk.cy + 1) * CHUNK_SIZE * TILE_WORLD_SIZE + 4;
    const bounds = new THREE.Box3(
      new THREE.Vector3(minX, -2, minZ),
      new THREE.Vector3(maxX, 16, maxZ),
    );

    chunkGroup.add(group);
    chunkCache.set(key, {
      key,
      group,
      bounds,
      centerX: (minX + maxX) * 0.5,
      centerZ: (minZ + maxZ) * 0.5,
      lastUsedFrame: chunkFrameTick,
      inActiveWindow: true,
      buildings,
      streetscape,
      parkedCars,
      pendingParkedCars,
    });
    shadowDirty = true;
    builtCount += 1;
  }

  // Time-slice non-immediate parked car instantiation (<= 2 rigs/frame across active chunks)
  let parkedBudget = PARKED_CARS_PER_FRAME_BUDGET;
  if (parkedBudget > 0) {
    for (const entry of chunkCache.values()) {
      if (!entry.inActiveWindow || entry.pendingParkedCars.length === 0) continue;
      while (parkedBudget > 0 && entry.pendingParkedCars.length > 0) {
        const nextItem = entry.pendingParkedCars.shift()!;
        materializeParkedCar(entry.group, entry.parkedCars, nextItem);
        parkedBudget -= 1;
        shadowDirty = true;
      }
      if (parkedBudget <= 0) break;
    }
  }

  lruEntries.length = 0;
  for (const entry of chunkCache.values()) {
    if (!entry.inActiveWindow) {
      entry.group.visible = false;
    }
    lruEntries.push(entry);
  }

  let evictedCount = 0;
  const evictKeys = selectLruChunksToEvict(lruEntries, needed, MAX_CACHED_CHUNKS);
  for (let i = 0; i < evictKeys.length; i += 1) {
    const key = evictKeys[i]!;
    const entry = chunkCache.get(key);
    if (!entry) continue;
    entry.pendingParkedCars.length = 0;
    for (const car of entry.parkedCars) {
      entry.group.remove(car.root);
      disposeVehicleRig3D(car);
    }
    chunkGroup.remove(entry.group);
    disposeGroup(entry.group);
    chunkCache.delete(key);
    shadowDirty = true;
    evictedCount += 1;
  }

  // Rebuild puddle planes ONLY when chunks are actually built or evicted (not on mere window reorder)
  if (builtCount > 0 || evictedCount > 0) {
    onSyncPuddles(chunks);
  }

  void lastActiveChunkKeysSig;
  return { activeSig, shadowDirty };
}
