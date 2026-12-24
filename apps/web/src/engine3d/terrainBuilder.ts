import * as THREE from 'three';
import {
  CHUNK_SIZE,
  Chunk,
  FIXED_ROAD_SPLINES,
  TileKind,
  WORLD_SIZE_TILES,
  sampleRoadSpline,
} from '@precious/core';
import type { MaterialLibrary3D } from './proceduralTextures';
import { TILE_WORLD_SIZE, tileToWorld3D } from './worldCoords';

const SHARED_TILE_BOX = new THREE.BoxGeometry(TILE_WORLD_SIZE, 0.24, TILE_WORLD_SIZE);
SHARED_TILE_BOX.userData.shared = true;
const SHARED_RAIL_POST = new THREE.BoxGeometry(0.14, 0.95, 0.14);
SHARED_RAIL_POST.userData.shared = true;
const SHARED_RAIL_BAR = new THREE.BoxGeometry(TILE_WORLD_SIZE, 0.12, 0.12);
SHARED_RAIL_BAR.userData.shared = true;

export const TILE_TOP_Y: Partial<Record<TileKind, number>> = {
  road: 0.0,
  bridge: 0.06,
  sidewalk: 0.14,
  grass: 0.06,
  park: 0.07,
  forest: 0.08,
  water: -0.22,
  floor_wood: 0.17,
  floor_parquet: 0.17,
  floor_tile: 0.17,
  floor_checkered: 0.17,
  floor_carpet: 0.17,
  floor_concrete: 0.17,
};

export function getTileTopY(kind: TileKind | undefined): number {
  if (!kind) return 0.06;
  return TILE_TOP_Y[kind] ?? 0.06;
}

function pickMaterial(kind: TileKind, lib: MaterialLibrary3D): THREE.Material {
  switch (kind) {
    case 'road':
      return lib.road;
    case 'bridge':
      return lib.bridge;
    case 'sidewalk':
      return lib.sidewalk;
    case 'park':
      return lib.park;
    case 'forest':
      return lib.forest;
    case 'water':
      return lib.water;
    case 'floor_wood':
      return lib.floorWood;
    case 'floor_parquet':
      return lib.floorParquet;
    case 'floor_tile':
      return lib.floorTile;
    case 'floor_checkered':
      return lib.floorCheckered;
    case 'floor_carpet':
      return lib.floorCarpet;
    case 'floor_concrete':
      return lib.floorConcrete;
    case 'grass':
    case 'building':
    default:
      return lib.grass;
  }
}

/**
 * Builds instanced 3D terrain tiles + bridge guardrails for a single 24x24 chunk.
 * Uses InstancedMesh grouped by TileKind so each chunk uses <= 12 draw calls.
 */
export function buildChunkTerrain3D(
  chunk: Chunk,
  lib: MaterialLibrary3D,
): { group: THREE.Group; disposables: THREE.Object3D[] } {
  const group = new THREE.Group();
  const buckets = new Map<TileKind, Array<{ tx: number; ty: number }>>();
  const bridgeTiles: Array<{ tx: number; ty: number }> = [];

  for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
    for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
      const tx = chunk.cx * CHUNK_SIZE + lx;
      const ty = chunk.cy * CHUNK_SIZE + ly;
      const raw = chunk.tiles[ly * CHUNK_SIZE + lx] ?? 'grass';
      const kind: TileKind = raw === 'building' ? 'grass' : raw;
      let list = buckets.get(kind);
      if (!list) {
        list = [];
        buckets.set(kind, list);
      }
      list.push({ tx, ty });
      if (kind === 'bridge') {
        bridgeTiles.push({ tx, ty });
      }
    }
  }

  const dummy = new THREE.Object3D();
  for (const [kind, coords] of buckets.entries()) {
    const mat = pickMaterial(kind, lib);
    const inst = new THREE.InstancedMesh(SHARED_TILE_BOX, mat, coords.length);
    inst.receiveShadow = kind !== 'water';
    inst.castShadow = false;
    const topY = TILE_TOP_Y[kind] ?? 0.05;
    for (let i = 0; i < coords.length; i += 1) {
      const c = coords[i]!;
      const p = tileToWorld3D(c.tx, c.ty, topY - 0.12);
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }

  // Bridge side guardrails along water edges
  if (bridgeTiles.length > 0) {
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.55,
      metalness: 0.35,
    });
    const railGroup = new THREE.Group();
    const isBridgeOrWater = (lx: number, ly: number): 'bridge' | 'water' | 'other' => {
      if (lx < 0 || ly < 0 || lx >= CHUNK_SIZE || ly >= CHUNK_SIZE) return 'other';
      const t = chunk.tiles[ly * CHUNK_SIZE + lx];
      if (t === 'bridge') return 'bridge';
      if (t === 'water') return 'water';
      return 'other';
    };
    for (const bt of bridgeTiles) {
      const lx = bt.tx - chunk.cx * CHUNK_SIZE;
      const ly = bt.ty - chunk.cy * CHUNK_SIZE;
      const p = tileToWorld3D(bt.tx, bt.ty, 0.06);
      const dirs = [
        { dx: 0, dz: -1, ox: 0, oz: -TILE_WORLD_SIZE * 0.48, rotY: 0 },
        { dx: 0, dz: 1, ox: 0, oz: TILE_WORLD_SIZE * 0.48, rotY: 0 },
        { dx: -1, dz: 0, ox: -TILE_WORLD_SIZE * 0.48, oz: 0, rotY: Math.PI / 2 },
        { dx: 1, dz: 0, ox: TILE_WORLD_SIZE * 0.48, oz: 0, rotY: Math.PI / 2 },
      ];
      for (const d of dirs) {
        if (isBridgeOrWater(lx + d.dx, ly + d.dz) === 'water') {
          const bar = new THREE.Mesh(SHARED_RAIL_BAR, railMat);
          bar.position.set(p.x + d.ox, 0.88, p.z + d.oz);
          bar.rotation.y = d.rotY;
          bar.castShadow = true;
          railGroup.add(bar);

          const post = new THREE.Mesh(SHARED_RAIL_POST, railMat);
          post.position.set(p.x + d.ox, 0.48, p.z + d.oz);
          post.castShadow = true;
          railGroup.add(post);
        }
      }
    }
    group.add(railGroup);
    return { group, disposables: [railGroup] };
  }

  return { group, disposables: [] };
}

/**
 * Builds the continuous green valley horizon ground + subtle rolling perimeter hills
 * so the world never terminates in a black void in 1st/3rd person or zoom-out.
 */
export function buildHorizonValley3D(lib: MaterialLibrary3D): THREE.Group {
  const group = new THREE.Group();
  const worldSpan = WORLD_SIZE_TILES * TILE_WORLD_SIZE;
  const center = worldSpan * 0.5;

  const groundGeo = new THREE.PlaneGeometry(worldSpan + 700, worldSpan + 700);
  groundGeo.rotateX(-Math.PI / 2);
  const horizonMat = new THREE.MeshStandardMaterial({
    color: 0x4b7439,
    roughness: 0.98,
    metalness: 0.0,
  });
  const ground = new THREE.Mesh(groundGeo, horizonMat);
  ground.position.set(center, -0.08, center);
  ground.receiveShadow = true;
  group.add(ground);

  // Rolling distant mountains far outside the 288x288 world corners
  const hillMat = new THREE.MeshStandardMaterial({
    color: 0x4c705b,
    roughness: 1.0,
    metalness: 0.0,
  });
  const hillGeo = new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const count = 28;
  const hills = new THREE.InstancedMesh(hillGeo, hillMat, count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    const rad = worldSpan * 0.78 + 180 + Math.sin(i * 2.7) * 55;
    const hx = center + Math.cos(angle) * rad;
    const hz = center + Math.sin(angle) * rad;
    const sx = 120 + Math.abs(Math.sin(i * 1.9)) * 90;
    const sy = 22 + Math.abs(Math.cos(i * 3.1)) * 28;
    const sz = 110 + Math.abs(Math.cos(i * 2.3)) * 80;
    dummy.position.set(hx, -4, hz);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    hills.setMatrixAt(i, dummy.matrix);
  }
  hills.instanceMatrix.needsUpdate = true;
  group.add(hills);

  // Smooth dashed road centerlines following FIXED_ROAD_SPLINES
  const lineMat = new THREE.MeshBasicMaterial({
    color: 0xeab308,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const dashGeo = new THREE.PlaneGeometry(0.18, 2.2);
  dashGeo.rotateX(-Math.PI / 2);

  const dashMatrices: THREE.Matrix4[] = [];
  for (const spline of FIXED_ROAD_SPLINES) {
    const samples = sampleRoadSpline(spline.points, 28);
    let accum = 0;
    for (let i = 0; i < samples.length - 1; i += 1) {
      const a = samples[i]!;
      const b = samples[i + 1]!;
      const p0 = tileToWorld3D(a.x, a.y, 0.03);
      const p1 = tileToWorld3D(b.x, b.y, 0.03);
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.1) continue;
      const yaw = Math.atan2(dx, dz);
      let d = 0;
      while (d < segLen) {
        if (Math.floor((accum + d) / 3.4) % 2 === 0) {
          const t = d / segLen;
          dummy.position.set(p0.x + dx * t, 0.04, p0.z + dz * t);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          dashMatrices.push(dummy.matrix.clone());
        }
        d += 3.4;
      }
      accum += segLen;
    }
  }
  if (dashMatrices.length > 0) {
    const dashes = new THREE.InstancedMesh(dashGeo, lineMat, dashMatrices.length);
    for (let i = 0; i < dashMatrices.length; i += 1) {
      dashes.setMatrixAt(i, dashMatrices[i]!);
    }
    dashes.instanceMatrix.needsUpdate = true;
    group.add(dashes);
  }

  // Silence unused param lint while keeping signature extensible
  void lib;
  return group;
}
