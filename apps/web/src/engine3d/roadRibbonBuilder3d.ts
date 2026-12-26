import * as THREE from 'three';
import {
  FIXED_RIVER_SPLINES,
  FIXED_ROAD_SPLINES,
  getCanonicalCrosswalks,
  getFixedWorld,
  getRoadIntersectionPoints,
  sampleRoadSpline,
} from '@precious/core';
import type { WorldMaterialLibrary3D } from './worldMaterials';
import { TILE_WORLD_SIZE, tileToWorld3D } from './worldCoords';

export interface RoadSampleNode {
  x: number;
  z: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  arc: number;
  isBridge: boolean;
  bridgeBlend: number;
  nearIntersection: boolean;
}

const ROAD_TILE_OFFSET = 0.5;
export const ASPHALT_EDGE_Y = 0.024;
export const URBAN_ASPHALT_EDGE_Y = 0.010;
export const ASPHALT_CENTER_Y = 0.042;
export const GRAVEL_SHOULDER_Y = 0.012;
export const GRASS_VERGE_Y = 0.004;
const GRASS_UV_SCALE = 0.125;
const BRIDGE_DECK_Y = 0.095;
const BRIDGE_ARCH_BOOST = 0.14;

/**
 * Resamples a raw polyline to roughly uniform world-space arc-length intervals
 * and computes miter-clamped unit right vectors for clean corner extrusions.
 */
function resampleSplineMeters(
  pts: ReadonlyArray<{ x: number; y: number }>,
  offsetTiles: number,
  stepMeters: number,
): Array<{ x: number; z: number; tx: number; tz: number; rx: number; rz: number; arc: number }> {
  const worldPts = pts.map((p) => ({
    x: (p.x + offsetTiles) * TILE_WORLD_SIZE,
    z: (p.y + offsetTiles) * TILE_WORLD_SIZE,
  }));
  if (worldPts.length < 2) return [];

  const cumArc: number[] = [0];
  for (let i = 1; i < worldPts.length; i += 1) {
    const a = worldPts[i - 1]!;
    const b = worldPts[i]!;
    cumArc.push(cumArc[i - 1]! + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const totalLen = cumArc[cumArc.length - 1]!;
  if (totalLen < 0.2) return [];

  const count = Math.max(2, Math.ceil(totalLen / stepMeters));
  const out: Array<{ x: number; z: number; tx: number; tz: number; rx: number; rz: number; arc: number }> = [];
  let segIdx = 0;
  for (let i = 0; i <= count; i += 1) {
    const s = (i / count) * totalLen;
    while (segIdx < cumArc.length - 2 && cumArc[segIdx + 1]! < s) {
      segIdx += 1;
    }
    const s0 = cumArc[segIdx]!;
    const s1 = cumArc[segIdx + 1]!;
    const t = s1 > s0 ? (s - s0) / (s1 - s0) : 0;
    const p0 = worldPts[segIdx]!;
    const p1 = worldPts[segIdx + 1]!;
    out.push({
      x: p0.x + (p1.x - p0.x) * t,
      z: p0.z + (p1.z - p0.z) * t,
      tx: 0,
      tz: 0,
      rx: 1,
      rz: 0,
      arc: s,
    });
  }

  for (let i = 0; i < out.length; i += 1) {
    const prev = out[Math.max(0, i - 1)]!;
    const next = out[Math.min(out.length - 1, i + 1)]!;
    let dx = next.x - prev.x;
    let dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    out[i]!.tx = dx;
    out[i]!.tz = dz;
    // Right vector in Three.js XZ plane (+X East, +Z South): R = (-dz, dx) gives upward +Y cross product
    out[i]!.rx = -dz;
    out[i]!.rz = dx;
  }
  return out;
}

class StripGeometryBuilder {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private uv1s: number[] = [];
  private indices: number[] = [];

  public addQuad(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    ua: [number, number],
    ub: [number, number],
    uc: [number, number],
    ud: [number, number],
    nx = 0,
    ny = 1,
    nz = 0,
    u1a: [number, number] = ua,
    u1b: [number, number] = ub,
    u1c: [number, number] = uc,
    u1d: [number, number] = ud,
  ): void {
    const base = this.positions.length / 3;
    this.positions.push(...a, ...b, ...c, ...d);
    this.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.uvs.push(...ua, ...ub, ...uc, ...ud);
    this.uv1s.push(...u1a, ...u1b, ...u1c, ...u1d);
    this.indices.push(base, base + 1, base + 3, base, base + 3, base + 2);
  }

  public addTri(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    ua: [number, number],
    ub: [number, number],
    uc: [number, number],
    nx = 0,
    ny = 1,
    nz = 0,
  ): void {
    const base = this.positions.length / 3;
    this.positions.push(...a, ...b, ...c);
    this.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.uvs.push(...ua, ...ub, ...uc);
    this.uv1s.push(...ua, ...ub, ...uc);
    this.indices.push(base, base + 1, base + 2);
  }

  public addRibbonRowPair(
    left0: [number, number, number],
    right0: [number, number, number],
    left1: [number, number, number],
    right1: [number, number, number],
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    normal?: [number, number, number],
    uv1Left?: number,
    uv1Right?: number,
  ): void {
    let nx = 0;
    let ny = 1;
    let nz = 0;
    if (normal) {
      [nx, ny, nz] = normal;
    } else {
      const ex = right0[0] - left0[0];
      const ey = right0[1] - left0[1];
      const ez = right0[2] - left0[2];
      const fx = left1[0] - left0[0];
      const fy = left1[1] - left0[1];
      const fz = left1[2] - left0[2];
      nx = ey * fz - ez * fy;
      ny = ez * fx - ex * fz;
      nz = ex * fy - ey * fx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      if (ny < 0 && !normal) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
    }
    const a1 = uv1Left ?? u0;
    const b1 = uv1Right ?? u1;
    this.addQuad(
      left0,
      right0,
      left1,
      right1,
      [u0, v0],
      [u1, v0],
      [u0, v1],
      [u1, v1],
      nx,
      ny,
      nz,
      [a1, v0],
      [b1, v0],
      [a1, v1],
      [b1, v1],
    );
  }

  public addWorldUvRibbonRowPair(
    left0: [number, number, number],
    right0: [number, number, number],
    left1: [number, number, number],
    right1: [number, number, number],
    uvScale: number,
  ): void {
    this.addQuad(
      left0,
      right0,
      left1,
      right1,
      [left0[0] * uvScale, left0[2] * uvScale],
      [right0[0] * uvScale, right0[2] * uvScale],
      [left1[0] * uvScale, left1[2] * uvScale],
      [right1[0] * uvScale, right1[2] * uvScale],
      0,
      1,
      0,
    );
  }

  public build(): THREE.BufferGeometry | null {
    if (this.indices.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    const posArr = new Float32Array(this.positions);
    const uvArr = new Float32Array(this.uvs);
    const uv1Arr = new Float32Array(this.uv1s);
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.normals), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    geo.setAttribute('uv1', new THREE.BufferAttribute(uv1Arr, 2));
    geo.setIndex(this.indices);
    geo.computeBoundingSphere();
    return geo;
  }
}

export const ROAD_SECTOR_GRID = 2;
const ROAD_WORLD_METERS = 288 * TILE_WORLD_SIZE;
const ROAD_SECTOR_SPAN_M = ROAD_WORLD_METERS / ROAD_SECTOR_GRID;

function roadSectorIndex(wx: number, wz: number): number {
  const sx = Math.max(0, Math.min(ROAD_SECTOR_GRID - 1, Math.floor(wx / ROAD_SECTOR_SPAN_M)));
  const sz = Math.max(0, Math.min(ROAD_SECTOR_GRID - 1, Math.floor(wz / ROAD_SECTOR_SPAN_M)));
  return sz * ROAD_SECTOR_GRID + sx;
}

class SectorStripPool {
  private readonly builders: Array<StripGeometryBuilder | null> = new Array(
    ROAD_SECTOR_GRID * ROAD_SECTOR_GRID,
  ).fill(null);

  private get(wx: number, wz: number): StripGeometryBuilder {
    const idx = roadSectorIndex(wx, wz);
    let b = this.builders[idx];
    if (!b) {
      b = new StripGeometryBuilder();
      this.builders[idx] = b;
    }
    return b;
  }

  public addQuad(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    ua: [number, number],
    ub: [number, number],
    uc: [number, number],
    ud: [number, number],
    nx = 0,
    ny = 1,
    nz = 0,
  ): void {
    this.get((a[0] + b[0] + c[0] + d[0]) * 0.25, (a[2] + b[2] + c[2] + d[2]) * 0.25).addQuad(
      a,
      b,
      c,
      d,
      ua,
      ub,
      uc,
      ud,
      nx,
      ny,
      nz,
    );
  }

  public addTri(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    ua: [number, number],
    ub: [number, number],
    uc: [number, number],
    nx = 0,
    ny = 1,
    nz = 0,
  ): void {
    this.get((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3).addTri(
      a,
      b,
      c,
      ua,
      ub,
      uc,
      nx,
      ny,
      nz,
    );
  }

  public addRibbonRowPair(
    left0: [number, number, number],
    right0: [number, number, number],
    left1: [number, number, number],
    right1: [number, number, number],
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    normal?: [number, number, number],
    uv1Left?: number,
    uv1Right?: number,
  ): void {
    this.get(
      (left0[0] + right0[0] + left1[0] + right1[0]) * 0.25,
      (left0[2] + right0[2] + left1[2] + right1[2]) * 0.25,
    ).addRibbonRowPair(left0, right0, left1, right1, u0, u1, v0, v1, normal, uv1Left, uv1Right);
  }

  public addWorldUvRibbonRowPair(
    left0: [number, number, number],
    right0: [number, number, number],
    left1: [number, number, number],
    right1: [number, number, number],
    uvScale: number,
  ): void {
    this.get(
      (left0[0] + right0[0] + left1[0] + right1[0]) * 0.25,
      (left0[2] + right0[2] + left1[2] + right1[2]) * 0.25,
    ).addWorldUvRibbonRowPair(left0, right0, left1, right1, uvScale);
  }

  public getSector(idx: number): StripGeometryBuilder | null {
    return this.builders[idx] ?? null;
  }
}

export interface RoadSector3D {
  id: number;
  sx: number;
  sz: number;
  group: THREE.Group;
  bounds: THREE.Box3;
}

export interface BuiltRoadSystem {
  group: THREE.Group;
  /** Regional 4x4 world sectors enabling frustum culling of distant cities' road geometry. */
  sectors: RoadSector3D[];
  /** Precomputed set of tile indices near smooth spline road centers for clean terrain tucking. */
  roadCorridorMask: Uint8Array;
}

/**
 * Builds continuous smooth spline road corridors, highway gravel shoulders, crowned asphalt,
 * beveled urban granite curbs, concrete bridges with railings & piers, crosswalks, stop lines,
 * centered dashed centerlines, and smooth riverbank/water ribbons.
 *
 * Uses the exact (+0.5, +0.5) tile offset from core `paintCurvedRoad()` so ribbons align
 * mathematically with TrafficManager lanes and player vehicle driving paths.
 */
export function buildRoadRibbons3D(lib: WorldMaterialLibrary3D): BuiltRoadSystem {
  const fixed = getFixedWorld();
  const W = fixed.width;
  const H = fixed.height;
  const group = new THREE.Group();
  const roadCorridorMask = new Uint8Array(W * H);

  const isTileKindAt = (wx: number, wz: number): string | undefined => {
    const tx = Math.round(wx / TILE_WORLD_SIZE);
    const ty = Math.round(wz / TILE_WORLD_SIZE);
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return undefined;
    return fixed.tiles[ty * W + tx];
  };

  const isWaterOrBridgeAt = (wx: number, wz: number): boolean => {
    const t = isTileKindAt(wx, wz);
    return t === 'water' || t === 'bridge';
  };

  const hasSidewalkNearPoint = (wx: number, wz: number, radiusMeters = 1.65): boolean => {
    const minTx = Math.max(0, Math.floor((wx - radiusMeters) / TILE_WORLD_SIZE + 0.5));
    const maxTx = Math.min(W - 1, Math.floor((wx + radiusMeters) / TILE_WORLD_SIZE + 0.5));
    const minTy = Math.max(0, Math.floor((wz - radiusMeters) / TILE_WORLD_SIZE + 0.5));
    const maxTy = Math.min(H - 1, Math.floor((wz + radiusMeters) / TILE_WORLD_SIZE + 0.5));
    for (let ty = minTy; ty <= maxTy; ty += 1) {
      for (let tx = minTx; tx <= maxTx; tx += 1) {
        if (fixed.tiles[ty * W + tx] === 'sidewalk') {
          return true;
        }
      }
    }
    return false;
  };

  // Sample all 11 road splines with exact (+0.5, +0.5) offset and cleanly extend terminal dead-end stubs
  const allSplines: Array<{
    id: string;
    roadClass: 'highway' | 'urban';
    halfWidthM: number;
    nodes: RoadSampleNode[];
    extendedStart: boolean;
    extendedEnd: boolean;
  }> = [];

  for (const spec of FIXED_ROAD_SPLINES) {
    const raw = sampleRoadSpline(spec.points, 36);
    const resampled = resampleSplineMeters(raw, ROAD_TILE_OFFSET, 2.2);
    const halfWidthM = (spec.halfWidth + 0.08) * TILE_WORLD_SIZE;
    let extendedStart = false;
    let extendedEnd = false;

    if (resampled.length >= 2) {
      const first = resampled[0]!;
      if (spec.id === 'highway_north_aurora_porto') {
        // Visually extend the west highway terminus off-map (-130m / x = -65 tiles) into horizon trees/hills
        // with soft gravel shoulders and NO white cap or abrupt cutoff beside player_home.
        const westStepM = 6.5;
        const westTargetX = -130;
        const westCount = Math.max(1, Math.ceil(Math.max(0, first.x - westTargetX) / westStepM));
        for (let k = 1; k <= westCount; k += 1) {
          const distM = k * westStepM;
          resampled.unshift({
            x: first.x - first.tx * distM,
            z: first.z - first.tz * distM,
            tx: first.tx,
            tz: first.tz,
            rx: first.rx,
            rz: first.rz,
            arc: -distM,
          });
        }
        extendedStart = false;
      } else {
        let extDist = 0;
        while (extDist < 3.9) {
          const probeX = first.x - first.tx * (extDist + 0.65);
          const probeZ = first.z - first.tz * (extDist + 0.65);
          if (isTileKindAt(probeX, probeZ) !== 'road') break;
          extDist += 0.55;
        }
        if (extDist > 0.5) {
          const startX = first.x - first.tx * extDist;
          const startZ = first.z - first.tz * extDist;
          resampled.unshift({
            x: startX,
            z: startZ,
            tx: first.tx,
            tz: first.tz,
            rx: first.rx,
            rz: first.rz,
            arc: -extDist,
          });
          extendedStart = isTileKindAt(startX - first.tx * 1.1, startZ - first.tz * 1.1) === 'sidewalk';
        }
      }

      const last = resampled[resampled.length - 1]!;
      let endExtDist = 0;
      while (endExtDist < 3.9) {
        const probeX = last.x + last.tx * (endExtDist + 0.65);
        const probeZ = last.z + last.tz * (endExtDist + 0.65);
        if (isTileKindAt(probeX, probeZ) !== 'road') break;
        endExtDist += 0.55;
      }
      if (endExtDist > 0.5 || spec.id === 'highway_north_aurora_porto') {
        const isPortoPierTerminus = spec.id === 'highway_north_aurora_porto';
        const finalDist = isPortoPierTerminus ? Math.max(endExtDist, 3.6) : endExtDist;
        const endX = last.x + last.tx * finalDist;
        const endZ = last.z + last.tz * finalDist;
        resampled.push({
          x: endX,
          z: endZ,
          tx: last.tx,
          tz: last.tz,
          rx: last.rx,
          rz: last.rz,
          arc: last.arc + finalDist,
        });
        extendedEnd =
          !isPortoPierTerminus &&
          isTileKindAt(endX + last.tx * 1.1, endZ + last.tz * 1.1) === 'sidewalk';
      }
    }

    const nodes: RoadSampleNode[] = resampled.map((r) => ({
      ...r,
      isBridge: isWaterOrBridgeAt(r.x, r.z),
      bridgeBlend: 0,
      nearIntersection: false,
    }));

    // Smooth bridge deck ramp over adjacent 2 samples on each side
    for (let i = 0; i < nodes.length; i += 1) {
      if (nodes[i]!.isBridge) {
        nodes[i]!.bridgeBlend = 1.0;
      } else {
        for (let k = 1; k <= 3; k += 1) {
          if (nodes[i - k]?.isBridge || nodes[i + k]?.isBridge) {
            nodes[i]!.bridgeBlend = Math.max(nodes[i]!.bridgeBlend, 1 - k / 4);
          }
        }
      }
      // Mark corridor mask for terrain grass suppression
      const ctx = nodes[i]!.x / TILE_WORLD_SIZE;
      const cty = nodes[i]!.z / TILE_WORLD_SIZE;
      const rTiles = Math.ceil((halfWidthM + 0.5) / TILE_WORLD_SIZE);
      for (let dy = -rTiles; dy <= rTiles; dy += 1) {
        for (let dx = -rTiles; dx <= rTiles; dx += 1) {
          const tx = Math.round(ctx + dx);
          const ty = Math.round(cty + dy);
          if (tx >= 0 && tx < W && ty >= 0 && ty < H) {
            if (Math.hypot(tx - ctx, ty - cty) <= spec.halfWidth + 0.35) {
              roadCorridorMask[ty * W + tx] = 1;
            }
          }
        }
      }
    }

    allSplines.push({
      id: spec.id,
      roadClass: spec.roadClass,
      halfWidthM,
      nodes,
      extendedStart,
      extendedEnd,
    });
  }

  // Shared single-source-of-truth spline intersections from @precious/core (matching parking exclusions!)
  const intersectionPoints = getRoadIntersectionPoints().map((ip) => ({
    x: ip.x * TILE_WORLD_SIZE,
    z: ip.y * TILE_WORLD_SIZE,
  }));

  for (const sp of allSplines) {
    for (const n of sp.nodes) {
      for (const ip of intersectionPoints) {
        if (Math.hypot(n.x - ip.x, n.z - ip.z) < sp.halfWidthM + 1.2) {
          n.nearIntersection = true;
          break;
        }
      }
    }
  }

  const isInsideOtherRoadAsphalt = (wx: number, wz: number, selfId: string): boolean => {
    for (const other of allSplines) {
      if (other.id === selfId) continue;
      const clearance = other.halfWidthM + 0.15;
      for (let k = 0; k < other.nodes.length; k += 2) {
        const on = other.nodes[k]!;
        if (Math.hypot(on.x - wx, on.z - wz) < clearance) return true;
      }
    }
    return false;
  };

  const asphaltGeo = new SectorStripPool();
  const shoulderGeo = new SectorStripPool();
  const grassVergeGeo = new SectorStripPool();
  const bridgeDeckGeo = new SectorStripPool();
  const bridgeBarrierGeo = new SectorStripPool();
  const culDeSacCurbGeo = new SectorStripPool();

  const sectorCount = ROAD_SECTOR_GRID * ROAD_SECTOR_GRID;
  const makeSectorMatrixLists = (): THREE.Matrix4[][] =>
    Array.from({ length: sectorCount }, () => []);
  const pushSectorMatrix = (lists: THREE.Matrix4[][], mat: THREE.Matrix4): void => {
    const idx = roadSectorIndex(mat.elements[12]!, mat.elements[14]!);
    lists[idx]!.push(mat);
  };

  const dashMatricesBySector = makeSectorMatrixLists();
  const edgeLineMatricesBySector = makeSectorMatrixLists();
  const crosswalkMatricesBySector = makeSectorMatrixLists();
  const stopLineMatricesBySector = makeSectorMatrixLists();
  const railPostMatricesBySector = makeSectorMatrixLists();
  const railBarMatricesBySector = makeSectorMatrixLists();
  const pierMatricesBySector = makeSectorMatrixLists();
  const dummy = new THREE.Object3D();

  // Project canonical crosswalk zones directly from @precious/core single source of truth
  // so Core A* / decals and 3D zebra markings share exact 0.00m geometry across all urban splines!
  const crosswalkZones: Array<{
    x: number;
    z: number;
    yaw: number;
    tx: number;
    tz: number;
    rx: number;
    rz: number;
    cy: number;
    stopLineOffsetM: number;
  }> = [];
  const getDeckY = (n: RoadSampleNode, isUrban = false): number => {
    const edgeY = isUrban ? URBAN_ASPHALT_EDGE_Y : ASPHALT_EDGE_Y;
    return edgeY + n.bridgeBlend * (BRIDGE_DECK_Y - edgeY) + (n.isBridge ? BRIDGE_ARCH_BOOST * 0.35 : 0);
  };

  const splineClassById = new Map<string, 'highway' | 'urban'>(
    FIXED_ROAD_SPLINES.map((spec) => [spec.id, spec.roadClass]),
  );
  for (const zone of getCanonicalCrosswalks()) {
    const wp = tileToWorld3D(zone.centerX, zone.centerY);
    const isHighway = splineClassById.get(zone.splineId) === 'highway';
    // Branch elevation by roadClass: highway asphalt crown is ASPHALT_CENTER_Y (0.042m),
    // whereas urban asphalt crown is URBAN_ASPHALT_EDGE_Y + 0.006 (0.016m).
    const cy = isHighway ? ASPHALT_CENTER_Y + 0.012 : URBAN_ASPHALT_EDGE_Y + 0.022;
    crosswalkZones.push({
      x: wp.x,
      z: wp.z,
      yaw: Math.atan2(zone.tangentX, zone.tangentY),
      tx: zone.tangentX,
      tz: zone.tangentY,
      rx: zone.normalX,
      rz: zone.normalY,
      cy,
      stopLineOffsetM: zone.stopLineOffsetTiles * TILE_WORLD_SIZE,
    });
  }
  const isNearCrosswalk = (wx: number, wz: number, margin = 4.9): boolean => {
    for (const cw of crosswalkZones) {
      if (Math.hypot(wx - cw.x, wz - cw.z) < margin) return true;
    }
    return false;
  };

  for (const sp of allSplines) {
    const hw = sp.halfWidthM;
    const isHighway = sp.roadClass === 'highway';
    const shoulderOpaqueOuter = hw + 1.15;
    const shoulderFadeOuter = hw + 2.05;
    const vergeInner = hw + 0.34;
    const vergeOuter = hw + 2.55;
    const nodes = sp.nodes;

    for (let i = 0; i < nodes.length - 1; i += 1) {
      const a = nodes[i]!;
      const b = nodes[i + 1]!;
      const v0 = a.arc / 8.0;
      const v1 = b.arc / 8.0;
      const isUrban = !isHighway;
      const ya = getDeckY(a, isUrban);
      const yb = getDeckY(b, isUrban);
      const urbanCrownA = a.nearIntersection ? 0 : 0.006;
      const urbanCrownB = b.nearIntersection ? 0 : 0.006;
      const crownA = ya + (isHighway ? ASPHALT_CENTER_Y - ASPHALT_EDGE_Y : urbanCrownA);
      const crownB = yb + (isHighway ? ASPHALT_CENTER_Y - ASPHALT_EDGE_Y : urbanCrownB);

      const isBridgeSegNow = a.isBridge || b.isBridge;
      const target = isBridgeSegNow ? bridgeDeckGeo : asphaltGeo;
      // Left lane + right lane crowned cross-section (world-space UVs 0.2 on asphalt match terrainBuilder.ts!)
      if (isBridgeSegNow) {
        target.addRibbonRowPair(
          [a.x - a.rx * hw, ya, a.z - a.rz * hw],
          [a.x, crownA, a.z],
          [b.x - b.rx * hw, yb, b.z - b.rz * hw],
          [b.x, crownB, b.z],
          0,
          0.5,
          v0,
          v1,
        );
        target.addRibbonRowPair(
          [a.x, crownA, a.z],
          [a.x + a.rx * hw, ya, a.z + a.rz * hw],
          [b.x, crownB, b.z],
          [b.x + b.rx * hw, yb, b.z + b.rz * hw],
          0.5,
          1.0,
          v0,
          v1,
        );
      } else {
        target.addWorldUvRibbonRowPair(
          [a.x - a.rx * hw, ya, a.z - a.rz * hw],
          [a.x, crownA, a.z],
          [b.x - b.rx * hw, yb, b.z - b.rz * hw],
          [b.x, crownB, b.z],
          0.2,
        );
        target.addWorldUvRibbonRowPair(
          [a.x, crownA, a.z],
          [a.x + a.rx * hw, ya, a.z + a.rz * hw],
          [b.x, crownB, b.z],
          [b.x + b.rx * hw, yb, b.z + b.rz * hw],
          0.2,
        );
      }

      // Smooth rural highway gravel shoulders with feathered outer edge over a seamless world-UV grass verge skirt.
      // Evaluated per-side so sidewalks on one side never cut off the opposite shoulder.
      if (isHighway && !a.isBridge && !b.isBridge && !a.nearIntersection && !b.nearIntersection) {
        const innerR = hw - 0.14;
        const slopeTopR = hw + 0.42;
        for (const side of [-1, 1] as const) {
          const aMidX = a.x + a.rx * side * (hw + 0.9);
          const aMidZ = a.z + a.rz * side * (hw + 0.9);
          const bMidX = b.x + b.rx * side * (hw + 0.9);
          const bMidZ = b.z + b.rz * side * (hw + 0.9);
          if (
            hasSidewalkNearPoint(aMidX, aMidZ, 2.2) ||
            hasSidewalkNearPoint(bMidX, bMidZ, 2.2) ||
            isTileKindAt(aMidX, aMidZ) === 'road' ||
            isTileKindAt(bMidX, bMidZ) === 'road'
          ) {
            continue;
          }
          if (
            isInsideOtherRoadAsphalt(aMidX, aMidZ, sp.id) ||
            isInsideOtherRoadAsphalt(bMidX, bMidZ, sp.id)
          ) {
            continue;
          }

          // World-UV grass verge skirt completely hides submerged -0.04 tile corners (zero sawtooth!)
          const aVOx = a.x + a.rx * side * vergeOuter;
          const aVOz = a.z + a.rz * side * vergeOuter;
          const bVOx = b.x + b.rx * side * vergeOuter;
          const bVOz = b.z + b.rz * side * vergeOuter;
          if (!isInsideOtherRoadAsphalt(aVOx, aVOz, sp.id) && !isInsideOtherRoadAsphalt(bVOx, bVOz, sp.id)) {
            if (side === -1) {
              grassVergeGeo.addWorldUvRibbonRowPair(
                [aVOx, GRASS_VERGE_Y, aVOz],
                [a.x + a.rx * side * vergeInner, GRASS_VERGE_Y, a.z + a.rz * side * vergeInner],
                [bVOx, GRASS_VERGE_Y, bVOz],
                [b.x + b.rx * side * vergeInner, GRASS_VERGE_Y, b.z + b.rz * side * vergeInner],
                GRASS_UV_SCALE,
              );
            } else {
              grassVergeGeo.addWorldUvRibbonRowPair(
                [a.x + a.rx * side * vergeInner, GRASS_VERGE_Y, a.z + a.rz * side * vergeInner],
                [aVOx, GRASS_VERGE_Y, aVOz],
                [b.x + b.rx * side * vergeInner, GRASS_VERGE_Y, b.z + b.rz * side * vergeInner],
                [bVOx, GRASS_VERGE_Y, bVOz],
                GRASS_UV_SCALE,
              );
            }
          }

          // Feathered gravel shoulder tucked cleanly below asphalt edge (zero raised dirt lip or z-fighting!)
          const u1AtSlope = 0.25;
          const u1AtOpaque = 0.56;
          if (side === -1) {
            shoulderGeo.addRibbonRowPair(
              [a.x - a.rx * slopeTopR, GRAVEL_SHOULDER_Y, a.z - a.rz * slopeTopR],
              [a.x - a.rx * innerR, GRAVEL_SHOULDER_Y - 0.003, a.z - a.rz * innerR],
              [b.x - b.rx * slopeTopR, GRAVEL_SHOULDER_Y, b.z - b.rz * slopeTopR],
              [b.x - b.rx * innerR, GRAVEL_SHOULDER_Y - 0.003, b.z - b.rz * innerR],
              0.25,
              0.0,
              v0 * 1.4,
              v1 * 1.4,
              [0, 1, 0],
              u1AtSlope,
              0.0,
            );
            shoulderGeo.addRibbonRowPair(
              [a.x - a.rx * shoulderOpaqueOuter, GRAVEL_SHOULDER_Y, a.z - a.rz * shoulderOpaqueOuter],
              [a.x - a.rx * slopeTopR, GRAVEL_SHOULDER_Y, a.z - a.rz * slopeTopR],
              [b.x - b.rx * shoulderOpaqueOuter, GRAVEL_SHOULDER_Y, b.z - b.rz * shoulderOpaqueOuter],
              [b.x - b.rx * slopeTopR, GRAVEL_SHOULDER_Y, b.z - b.rz * slopeTopR],
              0.55,
              0.25,
              v0 * 1.4,
              v1 * 1.4,
              [0, 1, 0],
              u1AtOpaque,
              u1AtSlope,
            );
            shoulderGeo.addRibbonRowPair(
              [a.x - a.rx * shoulderFadeOuter, GRAVEL_SHOULDER_Y, a.z - a.rz * shoulderFadeOuter],
              [a.x - a.rx * shoulderOpaqueOuter, GRAVEL_SHOULDER_Y, a.z - a.rz * shoulderOpaqueOuter],
              [b.x - b.rx * shoulderFadeOuter, GRAVEL_SHOULDER_Y, b.z - b.rz * shoulderFadeOuter],
              [b.x - b.rx * shoulderOpaqueOuter, GRAVEL_SHOULDER_Y, b.z - b.rz * shoulderOpaqueOuter],
              1.0,
              0.55,
              v0 * 1.4,
              v1 * 1.4,
              [0, 1, 0],
              1.0,
              u1AtOpaque,
            );
          } else {
            shoulderGeo.addRibbonRowPair(
              [a.x + a.rx * innerR, GRAVEL_SHOULDER_Y - 0.003, a.z + a.rz * innerR],
              [a.x + a.rx * slopeTopR, GRAVEL_SHOULDER_Y, a.z + a.rz * slopeTopR],
              [b.x + b.rx * innerR, GRAVEL_SHOULDER_Y - 0.003, b.z + b.rz * innerR],
              [b.x + b.rx * slopeTopR, GRAVEL_SHOULDER_Y, b.z + b.rz * slopeTopR],
              0.0,
              0.25,
              v0 * 1.4,
              v1 * 1.4,
              [0, 1, 0],
              0.0,
              u1AtSlope,
            );
            shoulderGeo.addRibbonRowPair(
              [a.x + a.rx * slopeTopR, GRAVEL_SHOULDER_Y, a.z + a.rz * slopeTopR],
              [a.x + a.rx * shoulderOpaqueOuter, GRAVEL_SHOULDER_Y, a.z + a.rz * shoulderOpaqueOuter],
              [b.x + b.rx * slopeTopR, GRAVEL_SHOULDER_Y, b.z + b.rz * slopeTopR],
              [b.x + b.rx * shoulderOpaqueOuter, GRAVEL_SHOULDER_Y, b.z + b.rz * shoulderOpaqueOuter],
              0.25,
              0.55,
              v0 * 1.4,
              v1 * 1.4,
              [0, 1, 0],
              u1AtSlope,
              u1AtOpaque,
            );
            shoulderGeo.addRibbonRowPair(
              [a.x + a.rx * shoulderOpaqueOuter, GRAVEL_SHOULDER_Y, a.z + a.rz * shoulderOpaqueOuter],
              [a.x + a.rx * shoulderFadeOuter, GRAVEL_SHOULDER_Y, a.z + a.rz * shoulderFadeOuter],
              [b.x + b.rx * shoulderOpaqueOuter, GRAVEL_SHOULDER_Y, b.z + b.rz * shoulderOpaqueOuter],
              [b.x + b.rx * shoulderFadeOuter, GRAVEL_SHOULDER_Y, b.z + b.rz * shoulderFadeOuter],
              0.55,
              1.0,
              v0 * 1.4,
              v1 * 1.4,
              [0, 1, 0],
              u1AtOpaque,
              1.0,
            );
          }
        }
      }

      // Note: urban granite curbs are emitted flush along sidewalk-to-road tile edges in terrainBuilder.ts
      // so zero diagonal curb ribbons ever slice across concrete sidewalk slabs.

      // Bridge barrier curbs, steel railings, and riverbed piers
      if (a.isBridge || b.isBridge) {
        const bOuter = hw + 0.32;
        const segLen = Math.hypot(b.x - a.x, b.z - a.z);
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const my = (ya + yb) * 0.5;
        const mrx = (a.rx + b.rx) * 0.5;
        const mrz = (a.rz + b.rz) * 0.5;

        for (const side of [-1, 1] as const) {
          const sx = side * (hw + 0.14);
          bridgeBarrierGeo.addRibbonRowPair(
            [a.x + a.rx * (sx - 0.18), ya + 0.24, a.z + a.rz * (sx - 0.18)],
            [a.x + a.rx * (sx + 0.18), ya + 0.24, a.z + a.rz * (sx + 0.18)],
            [b.x + b.rx * (sx - 0.18), yb + 0.24, b.z + b.rz * (sx - 0.18)],
            [b.x + b.rx * (sx + 0.18), yb + 0.24, b.z + b.rz * (sx + 0.18)],
            0,
            0.2,
            v0,
            v1,
            [0, 1, 0],
          );

          // Top handrail bar
          dummy.position.set(mx + mrx * side * bOuter, my + 0.96, mz + mrz * side * bOuter);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, Math.max(0.5, segLen + 0.08));
          dummy.updateMatrix();
          pushSectorMatrix(railBarMatricesBySector, dummy.matrix.clone());

          // Mid handrail bar
          dummy.position.set(mx + mrx * side * bOuter, my + 0.56, mz + mrz * side * bOuter);
          dummy.scale.set(0.65, 0.7, Math.max(0.5, segLen + 0.08));
          dummy.updateMatrix();
          pushSectorMatrix(railBarMatricesBySector, dummy.matrix.clone());

          // Vertical posts
          dummy.position.set(a.x + a.rx * side * bOuter, ya + 0.52, a.z + a.rz * side * bOuter);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          pushSectorMatrix(railPostMatricesBySector, dummy.matrix.clone());
        }

        // Piers descending to riverbed every ~3 segments
        if (i % 3 === 0) {
          for (const side of [-1, 1] as const) {
            dummy.position.set(a.x + a.rx * side * (hw - 0.6), -0.42, a.z + a.rz * side * (hw - 0.6));
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            pushSectorMatrix(pierMatricesBySector, dummy.matrix.clone());
          }
        }
      }

      // Dashed yellow centerlines + solid white edge fog lines (kept clear of sidewalks!)
      const segDx = b.x - a.x;
      const segDz = b.z - a.z;
      const segLen = Math.hypot(segDx, segDz);
      if (segLen > 0.1) {
        const yaw = Math.atan2(segDx, segDz);
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const my = (crownA + crownB) * 0.5 + 0.008;

        if (!a.nearIntersection && !b.nearIntersection) {
          if (
            Math.floor(Math.max(0, a.arc + 180) / 4.2) % 2 === 0 &&
            (a.arc >= -1.8 || sp.id === 'highway_north_aurora_porto') &&
            !isNearCrosswalk(mx, mz, 4.9)
          ) {
            dummy.position.set(mx, my, mz);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, Math.min(1, segLen / 2.2));
            dummy.updateMatrix();
            pushSectorMatrix(dashMatricesBySector, dummy.matrix.clone());
          }
          // Fog edge lines ONLY on rural in-bounds highways & bridges (suppressed on off-map west extension
          // so zero detached bright white gravel lines float beside player_home at night!)
          const isBridgeSeg = a.isBridge || b.isBridge;
          const isWestOffMap = sp.id === 'highway_north_aurora_porto' && mx < 6.0;
          if ((isHighway || isBridgeSeg) && !isWestOffMap && !hasSidewalkNearPoint(mx, mz, hw + 2.2)) {
            const mrx = (a.rx + b.rx) * 0.5;
            const mrz = (a.rz + b.rz) * 0.5;
            const edgeOff = hw - 0.48;
            for (const side of [-1, 1] as const) {
              const ex = mx + mrx * side * edgeOff;
              const ez = mz + mrz * side * edgeOff;
              if (!hasSidewalkNearPoint(ex, ez, 0.35)) {
                dummy.position.set(ex, (ya + yb) * 0.5 + 0.014, ez);
                dummy.rotation.set(0, yaw, 0);
                dummy.scale.set(1, 1, Math.max(0.5, segLen + 0.12));
                dummy.updateMatrix();
                pushSectorMatrix(edgeLineMatricesBySector, dummy.matrix.clone());
              }
            }
          }
        }
      }
    }

    // Rounded cul-de-sac half-disc (asphalt fan + low granite curb arc + gravel feather) on urban dead-ends
    // (west highway_north_aurora_porto extends off-map; east terminus joins Porto Sol pier boardwalk).
    const emitCulDeSacCap = (node: RoadSampleNode, outSign: -1 | 1) => {
      const cx = node.x;
      const cz = node.z;
      const deckY = getDeckY(node);
      const crownY = deckY + (ASPHALT_CENTER_Y - ASPHALT_EDGE_Y);
      const outX = node.tx * outSign;
      const outZ = node.tz * outSign;
      const segs = 12;
      const curbInnerR = hw - 0.02;
      const curbOuterR = hw + 0.24;
      const featherOuterR = hw + 0.85;
      const curbTopY = deckY + 0.11;

      for (let s = 0; s < segs; s += 1) {
        const a0 = -Math.PI * 0.5 + (s / segs) * Math.PI;
        const a1 = -Math.PI * 0.5 + ((s + 1) / segs) * Math.PI;
        const c0 = Math.cos(a0);
        const s0 = Math.sin(a0);
        const c1 = Math.cos(a1);
        const s1 = Math.sin(a1);

        const d0x = outX * c0 + node.rx * s0;
        const d0z = outZ * c0 + node.rz * s0;
        const d1x = outX * c1 + node.rx * s1;
        const d1z = outZ * c1 + node.rz * s1;

        const p0x = cx + d0x * hw;
        const p0z = cz + d0z * hw;
        const p1x = cx + d1x * hw;
        const p1z = cz + d1z * hw;

        asphaltGeo.addTri(
          [cx, crownY, cz],
          [p0x, deckY, p0z],
          [p1x, deckY, p1z],
          [0.5, 0.5],
          [0.5 + d0x * 0.45, 0.5 + d0z * 0.45],
          [0.5 + d1x * 0.45, 0.5 + d1z * 0.45],
          0,
          1,
          0,
        );

        // Low granite curb arc (subtle rounded edge instead of glowing white bar)
        const ci0x = cx + d0x * curbInnerR;
        const ci0z = cz + d0z * curbInnerR;
        const ci1x = cx + d1x * curbInnerR;
        const ci1z = cz + d1z * curbInnerR;
        const co0x = cx + d0x * curbOuterR;
        const co0z = cz + d0z * curbOuterR;
        const co1x = cx + d1x * curbOuterR;
        const co1z = cz + d1z * curbOuterR;

        if (!hasSidewalkNearPoint((co0x + co1x) * 0.5, (co0z + co1z) * 0.5, 0.55)) {
          culDeSacCurbGeo.addRibbonRowPair(
            [ci0x, curbTopY, ci0z],
            [co0x, curbTopY, co0z],
            [ci1x, curbTopY, ci1z],
            [co1x, curbTopY, co1z],
            0,
            0.25,
            s / segs,
            (s + 1) / segs,
            [0, 1, 0],
          );
          // Inner vertical lip facing asphalt
          culDeSacCurbGeo.addQuad(
            [ci0x, deckY - 0.02, ci0z],
            [ci1x, deckY - 0.02, ci1z],
            [ci0x, curbTopY, ci0z],
            [ci1x, curbTopY, ci1z],
            [s / segs, 0],
            [(s + 1) / segs, 0],
            [s / segs, 0.2],
            [(s + 1) / segs, 0.2],
            -d0x,
            0,
            -d0z,
          );
        }

        // Feathered gravel transition apron behind curb when not buried under sidewalk slab
        const fo0x = cx + d0x * featherOuterR;
        const fo0z = cz + d0z * featherOuterR;
        const fo1x = cx + d1x * featherOuterR;
        const fo1z = cz + d1z * featherOuterR;
        if (!hasSidewalkNearPoint((co0x + fo0x) * 0.5, (co0z + fo0z) * 0.5, 0.45)) {
          shoulderGeo.addRibbonRowPair(
            [co0x, GRAVEL_SHOULDER_Y, co0z],
            [fo0x, GRAVEL_SHOULDER_Y - 0.004, fo0z],
            [co1x, GRAVEL_SHOULDER_Y, co1z],
            [fo1x, GRAVEL_SHOULDER_Y - 0.004, fo1z],
            0.55,
            1.0,
            s / segs,
            (s + 1) / segs,
            [0, 1, 0],
            0.56,
            1.0,
          );
        }
      }
    };

    if (sp.extendedStart && sp.id !== 'highway_north_aurora_porto' && nodes.length > 0) {
      emitCulDeSacCap(nodes[0]!, -1);
    }
    if (sp.extendedEnd && sp.id !== 'highway_north_aurora_porto' && nodes.length > 0) {
      emitCulDeSacCap(nodes[nodes.length - 1]!, 1);
    }
  }

  // Emit canonical zebra crosswalk bars cleanly clear of yellow centerlines,
  // plus an offset stop bar strictly behind intersection crosswalks (never overlapping!).
  for (const cw of crosswalkZones) {
    for (let s = -2.5; s <= 2.5; s += 1.0) {
      const off = s * 1.05;
      dummy.position.set(cw.x + cw.rx * off, cw.cy, cw.z + cw.rz * off);
      dummy.rotation.set(0, cw.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pushSectorMatrix(crosswalkMatricesBySector, dummy.matrix.clone());
    }
    if (Math.abs(cw.stopLineOffsetM) > 0.01) {
      const stopX = cw.x + cw.tx * cw.stopLineOffsetM;
      const stopZ = cw.z + cw.tz * cw.stopLineOffsetM;
      const stopHitsOtherCw = crosswalkZones.some(
        (other) => other !== cw && Math.hypot(stopX - other.x, stopZ - other.z) < 5.2,
      );
      if (!stopHitsOtherCw) {
        dummy.position.set(stopX, cw.cy + 0.002, stopZ);
        dummy.rotation.set(0, cw.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pushSectorMatrix(stopLineMatricesBySector, dummy.matrix.clone());
      }
    }
  }

  // Smooth river ribbons (note: core paintCurvedRiver has NO +0.5 offset!)
  // Rio da Serra flares organically east past tx=287 (574m) directly into Porto Sol's coastal ocean bay!
  const riverWaterGeo = new SectorStripPool();
  const riverBankGeo = new SectorStripPool();
  for (const rSpec of FIXED_RIVER_SPLINES) {
    const raw = sampleRoadSpline(rSpec.points, 48);
    const nodes = resampleSplineMeters(raw, 0, 3.0);
    if (rSpec.id === 'rio_serra' && nodes.length >= 2) {
      const last = nodes[nodes.length - 1]!;
      for (let k = 1; k <= 6; k += 1) {
        const d = k * 3.0;
        nodes.push({
          x: last.x + d,
          z: last.z,
          tx: 1,
          tz: 0,
          rx: 0,
          rz: 1,
          arc: last.arc + d,
        });
      }
    }
    const baseHw = rSpec.halfWidth * TILE_WORLD_SIZE;
    for (let i = 0; i < nodes.length - 1; i += 1) {
      const a = nodes[i]!;
      const b = nodes[i + 1]!;
      const v0 = a.arc / 12.0;
      const v1 = b.arc / 12.0;
      const flareA = rSpec.id === 'rio_serra' ? Math.max(0, (a.x - 560) * 0.28) : 0;
      const flareB = rSpec.id === 'rio_serra' ? Math.max(0, (b.x - 560) * 0.28) : 0;
      const hwA = baseHw + flareA;
      const hwB = baseHw + flareB;
      const bankOuterA = hwA + 2.8;
      const bankOuterB = hwB + 2.8;
      const isEstuaryMouth = rSpec.id === 'rio_serra' && a.x > 570;

      riverWaterGeo.addRibbonRowPair(
        [a.x - a.rx * (hwA + 0.5), -0.225, a.z - a.rz * (hwA + 0.5)],
        [a.x + a.rx * (hwA + 0.5), -0.225, a.z + a.rz * (hwA + 0.5)],
        [b.x - b.rx * (hwB + 0.5), -0.225, b.z - b.rz * (hwB + 0.5)],
        [b.x + b.rx * (hwB + 0.5), -0.225, b.z + b.rz * (hwB + 0.5)],
        0,
        1.0,
        v0,
        v1,
      );
      if (!isEstuaryMouth) {
        // Tapered gravel riverbanks sloping seamlessly downward toward the estuary opening
        const estSinkA = rSpec.id === 'rio_serra' ? Math.min(1, Math.max(0, (a.x - 556) / 14)) * 0.5 : 0;
        const estSinkB = rSpec.id === 'rio_serra' ? Math.min(1, Math.max(0, (b.x - 556) / 14)) * 0.5 : 0;
        riverBankGeo.addRibbonRowPair(
          [a.x - a.rx * bankOuterA, 0.055 - estSinkA, a.z - a.rz * bankOuterA],
          [a.x - a.rx * (hwA - 0.6), -0.36 - estSinkA * 0.4, a.z - a.rz * (hwA - 0.6)],
          [b.x - b.rx * bankOuterB, 0.055 - estSinkB, b.z - b.rz * bankOuterB],
          [b.x - b.rx * (hwB - 0.6), -0.36 - estSinkB * 0.4, b.z - b.rz * (hwB - 0.6)],
          0,
          0.5,
          v0,
          v1,
        );
        riverBankGeo.addRibbonRowPair(
          [a.x + a.rx * (hwA - 0.6), -0.36 - estSinkA * 0.4, a.z + a.rz * (hwA - 0.6)],
          [a.x + a.rx * bankOuterA, 0.055 - estSinkA, a.z + a.rz * bankOuterA],
          [b.x + b.rx * (hwB - 0.6), -0.36 - estSinkB * 0.4, b.z + b.rz * (hwB - 0.6)],
          [b.x + b.rx * bankOuterB, 0.055 - estSinkB, b.z + b.rz * bankOuterB],
          0.5,
          1.0,
          v0,
          v1,
        );
      }
    }
  }

  const sectors: RoadSector3D[] = [];
  const tmpPt = new THREE.Vector3();

  for (let s = 0; s < sectorCount; s += 1) {
    const sx = s % ROAD_SECTOR_GRID;
    const sz = Math.floor(s / ROAD_SECTOR_GRID);
    const sectorGroup = new THREE.Group();
    sectorGroup.name = `RoadSector_${sx}_${sz}`;
    const bounds = new THREE.Box3();

    const addSectorMesh = (
      pool: SectorStripPool,
      mat: THREE.Material,
      receiveShadow: boolean,
      castShadow = false,
      renderOrder = 0,
      name?: string,
    ) => {
      const builder = pool.getSector(s);
      if (!builder) return;
      const geo = builder.build();
      if (!geo) return;
      geo.computeBoundingBox();
      if (geo.boundingBox) bounds.union(geo.boundingBox);
      const mesh = new THREE.Mesh(geo, mat);
      if (name) mesh.name = name;
      mesh.receiveShadow = receiveShadow;
      mesh.castShadow = castShadow;
      mesh.renderOrder = renderOrder;
      sectorGroup.add(mesh);
    };

    addSectorMesh(grassVergeGeo, lib.grassVerge, true, false, 0, 'road_grass_verge');
    addSectorMesh(shoulderGeo, lib.gravelShoulder, true, false, 1, 'road_shoulder');
    addSectorMesh(asphaltGeo, lib.roadRibbon, true, false, 0, 'road_asphalt');
    addSectorMesh(culDeSacCurbGeo, lib.curb, true, true, 0, 'road_culdesac_curb');
    addSectorMesh(bridgeDeckGeo, lib.bridgeDeck, true, true, 0, 'bridge_deck');
    addSectorMesh(bridgeBarrierGeo, lib.stoneTrim, true, true, 0, 'bridge_barrier');
    addSectorMesh(riverBankGeo, lib.gravel, true, false, 0, 'river_bank');
    addSectorMesh(riverWaterGeo, lib.water, false, false, 0, 'river_water');

    const addSectorInstanced = (
      makeGeo: () => THREE.BufferGeometry,
      mat: THREE.Material,
      matrices: THREE.Matrix4[],
      name: string,
      castShadow = false,
    ) => {
      if (matrices.length === 0) return;
      const geo = makeGeo();
      const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
      inst.name = name;
      inst.castShadow = castShadow;
      inst.receiveShadow = true;
      for (let i = 0; i < matrices.length; i += 1) {
        const m = matrices[i]!;
        inst.setMatrixAt(i, m);
        tmpPt.setFromMatrixPosition(m);
        bounds.expandByPoint(tmpPt);
      }
      inst.instanceMatrix.needsUpdate = true;
      sectorGroup.add(inst);
    };

    addSectorInstanced(
      () => {
        const g = new THREE.PlaneGeometry(0.18, 2.25);
        g.rotateX(-Math.PI / 2);
        return g;
      },
      lib.roadLineYellow,
      dashMatricesBySector[s]!,
      'road_dash',
    );
    const edgeList = edgeLineMatricesBySector[s]!;
    const zebraList = crosswalkMatricesBySector[s]!;
    const stopList = stopLineMatricesBySector[s]!;
    const whiteTotal = edgeList.length + zebraList.length + stopList.length;
    if (whiteTotal > 0) {
      const unitWhiteGeo = new THREE.PlaneGeometry(1, 1);
      unitWhiteGeo.rotateX(-Math.PI / 2);
      const whiteInst = new THREE.InstancedMesh(unitWhiteGeo, lib.roadLineWhite, whiteTotal);
      whiteInst.name = 'road_white_markings';
      whiteInst.castShadow = false;
      whiteInst.receiveShadow = true;
      const edgeScale = new THREE.Matrix4().makeScale(0.14, 1, 1.0);
      const zebraScale = new THREE.Matrix4().makeScale(0.55, 1, 2.4);
      const stopScale = new THREE.Matrix4().makeScale(3.4, 1, 0.36);
      const scaledMat = new THREE.Matrix4();
      let cursor = 0;
      for (let i = 0; i < edgeList.length; i += 1) {
        scaledMat.multiplyMatrices(edgeList[i]!, edgeScale);
        whiteInst.setMatrixAt(cursor, scaledMat);
        tmpPt.setFromMatrixPosition(edgeList[i]!);
        bounds.expandByPoint(tmpPt);
        cursor += 1;
      }
      const zebraOffset = cursor;
      for (let i = 0; i < zebraList.length; i += 1) {
        scaledMat.multiplyMatrices(zebraList[i]!, zebraScale);
        whiteInst.setMatrixAt(cursor, scaledMat);
        tmpPt.setFromMatrixPosition(zebraList[i]!);
        bounds.expandByPoint(tmpPt);
        cursor += 1;
      }
      const stopLineOffset = cursor;
      for (let i = 0; i < stopList.length; i += 1) {
        scaledMat.multiplyMatrices(stopList[i]!, stopScale);
        whiteInst.setMatrixAt(cursor, scaledMat);
        tmpPt.setFromMatrixPosition(stopList[i]!);
        bounds.expandByPoint(tmpPt);
        cursor += 1;
      }
      whiteInst.instanceMatrix.needsUpdate = true;
      whiteInst.userData = {
        edgeCount: edgeList.length,
        zebraOffset,
        zebraCount: zebraList.length,
        stopLineOffset,
        stopLineCount: stopList.length,
      };
      sectorGroup.add(whiteInst);
    }
    addSectorInstanced(
      () => new THREE.BoxGeometry(0.12, 0.1, 1.0),
      lib.ironDark,
      railBarMatricesBySector[s]!,
      'bridge_rail_bar',
      true,
    );
    addSectorInstanced(
      () => new THREE.BoxGeometry(0.14, 0.96, 0.14),
      lib.stoneTrim,
      railPostMatricesBySector[s]!,
      'bridge_rail_post',
      true,
    );
    addSectorInstanced(
      () => new THREE.BoxGeometry(0.75, 1.15, 0.75),
      lib.concreteDark,
      pierMatricesBySector[s]!,
      'bridge_pier',
      false,
    );

    if (sectorGroup.children.length > 0) {
      if (bounds.isEmpty()) {
        const minX = sx * ROAD_SECTOR_SPAN_M;
        const minZ = sz * ROAD_SECTOR_SPAN_M;
        bounds.set(
          new THREE.Vector3(minX, -2, minZ),
          new THREE.Vector3(minX + ROAD_SECTOR_SPAN_M, 4, minZ + ROAD_SECTOR_SPAN_M),
        );
      } else {
        bounds.min.x -= 6;
        bounds.min.z -= 6;
        bounds.min.y = Math.min(bounds.min.y, -2);
        bounds.max.x += 6;
        bounds.max.z += 6;
        bounds.max.y = Math.max(bounds.max.y, 4);
      }
      group.add(sectorGroup);
      sectors.push({ id: s, sx, sz, group: sectorGroup, bounds });
    }
  }

  return { group, sectors, roadCorridorMask };
}
