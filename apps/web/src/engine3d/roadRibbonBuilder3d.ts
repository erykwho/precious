import * as THREE from 'three';
import {
  FIXED_RIVER_SPLINES,
  FIXED_ROAD_SPLINES,
  getFixedWorld,
  sampleRoadSpline,
} from '@precious/core';
import type { WorldMaterialLibrary3D } from './worldMaterials';
import { TILE_WORLD_SIZE } from './worldCoords';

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
const ASPHALT_EDGE_Y = 0.016;
const ASPHALT_CENTER_Y = 0.032;
const SHOULDER_Y = 0.004;
const BRIDGE_DECK_Y = 0.095;
const BRIDGE_ARCH_BOOST = 0.14;
const CURB_TOP_Y = 0.142;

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
  ): void {
    const base = this.positions.length / 3;
    this.positions.push(...a, ...b, ...c, ...d);
    this.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.uvs.push(...ua, ...ub, ...uc, ...ud);
    this.indices.push(base, base + 1, base + 3, base, base + 3, base + 2);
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
        // Flip if inverted
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
    }
    this.addQuad(left0, right0, left1, right1, [u0, v0], [u1, v0], [u0, v1], [u1, v1], nx, ny, nz);
  }

  public build(): THREE.BufferGeometry | null {
    if (this.indices.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    const posArr = new Float32Array(this.positions);
    const uvArr = new Float32Array(this.uvs);
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.normals), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    geo.setAttribute('uv1', new THREE.BufferAttribute(uvArr.slice(), 2));
    geo.setIndex(this.indices);
    geo.computeBoundingSphere();
    return geo;
  }
}

export interface BuiltRoadSystem {
  group: THREE.Group;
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

  const isWaterOrBridgeAt = (wx: number, wz: number): boolean => {
    const tx = Math.round(wx / TILE_WORLD_SIZE);
    const ty = Math.round(wz / TILE_WORLD_SIZE);
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return false;
    const t = fixed.tiles[ty * W + tx];
    return t === 'water' || t === 'bridge';
  };

  // Sample all 11 road splines with exact (+0.5, +0.5) offset
  const allSplines: Array<{
    id: string;
    roadClass: 'highway' | 'urban';
    halfWidthM: number;
    nodes: RoadSampleNode[];
  }> = [];

  for (const spec of FIXED_ROAD_SPLINES) {
    const raw = sampleRoadSpline(spec.points, 36);
    const resampled = resampleSplineMeters(raw, ROAD_TILE_OFFSET, 2.2);
    const halfWidthM = (spec.halfWidth + 0.08) * TILE_WORLD_SIZE;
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

    allSplines.push({ id: spec.id, roadClass: spec.roadClass, halfWidthM, nodes });
  }

  // Detect spline intersections (for skipping centerlines inside box & placing crosswalks/stop lines)
  const intersectionPoints: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < allSplines.length; i += 1) {
    for (let j = i + 1; j < allSplines.length; j += 1) {
      const a = allSplines[i]!;
      const b = allSplines[j]!;
      let minDist = 1e9;
      let hitNodeA: RoadSampleNode | null = null;
      let hitNodeB: RoadSampleNode | null = null;
      for (let ai = 0; ai < a.nodes.length; ai += 2) {
        const na = a.nodes[ai]!;
        for (let bi = 0; bi < b.nodes.length; bi += 2) {
          const nb = b.nodes[bi]!;
          const d = Math.hypot(na.x - nb.x, na.z - nb.z);
          if (d < 5.5 && d < minDist) {
            minDist = d;
            hitNodeA = na;
            hitNodeB = nb;
          }
        }
      }
      if (hitNodeA && hitNodeB) {
        const ix = (hitNodeA.x + hitNodeB.x) * 0.5;
        const iz = (hitNodeA.z + hitNodeB.z) * 0.5;
        if (!intersectionPoints.some((p) => Math.hypot(p.x - ix, p.z - iz) < 9.0)) {
          intersectionPoints.push({ x: ix, z: iz });
        }
      }
    }
  }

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

  const asphaltGeo = new StripGeometryBuilder();
  const shoulderGeo = new StripGeometryBuilder();
  const curbGeo = new StripGeometryBuilder();
  const bridgeDeckGeo = new StripGeometryBuilder();
  const bridgeBarrierGeo = new StripGeometryBuilder();

  const dashMatrices: THREE.Matrix4[] = [];
  const edgeLineMatrices: THREE.Matrix4[] = [];
  const crosswalkMatrices: THREE.Matrix4[] = [];
  const railPostMatrices: THREE.Matrix4[] = [];
  const railBarMatrices: THREE.Matrix4[] = [];
  const pierMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  const getDeckY = (n: RoadSampleNode): number =>
    ASPHALT_EDGE_Y + n.bridgeBlend * (BRIDGE_DECK_Y - ASPHALT_EDGE_Y) + (n.isBridge ? BRIDGE_ARCH_BOOST * 0.35 : 0);

  for (const sp of allSplines) {
    const hw = sp.halfWidthM;
    const isHighway = sp.roadClass === 'highway';
    const shoulderW = isHighway ? 1.45 : 0;
    const curbW = isHighway ? 0 : 0.34;
    const nodes = sp.nodes;

    for (let i = 0; i < nodes.length - 1; i += 1) {
      const a = nodes[i]!;
      const b = nodes[i + 1]!;
      const v0 = a.arc / 8.0;
      const v1 = b.arc / 8.0;
      const ya = getDeckY(a);
      const yb = getDeckY(b);
      const crownA = ya + (ASPHALT_CENTER_Y - ASPHALT_EDGE_Y);
      const crownB = yb + (ASPHALT_CENTER_Y - ASPHALT_EDGE_Y);

      const target = a.isBridge || b.isBridge ? bridgeDeckGeo : asphaltGeo;
      // Left lane + right lane crowned cross-section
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

      // Highway gravel shoulders (ONLY in rural corridors without sidewalks!)
      const hasNearbySidewalk = (wx: number, wz: number): boolean => {
        const cx = Math.round(wx / TILE_WORLD_SIZE);
        const cz = Math.round(wz / TILE_WORLD_SIZE);
        for (let dy = -3; dy <= 3; dy += 1) {
          for (let dx = -3; dx <= 3; dx += 1) {
            const tx = cx + dx;
            const ty = cz + dy;
            if (tx >= 0 && tx < W && ty >= 0 && ty < H && fixed.tiles[ty * W + tx] === 'sidewalk') {
              return true;
            }
          }
        }
        return false;
      };
      if (
        isHighway &&
        !a.isBridge &&
        !b.isBridge &&
        !hasNearbySidewalk(a.x, a.z) &&
        !hasNearbySidewalk(b.x, b.z)
      ) {
        const outer = hw + shoulderW;
        shoulderGeo.addRibbonRowPair(
          [a.x - a.rx * outer, SHOULDER_Y, a.z - a.rz * outer],
          [a.x - a.rx * (hw - 0.15), ya - 0.008, a.z - a.rz * (hw - 0.15)],
          [b.x - b.rx * outer, SHOULDER_Y, b.z - b.rz * outer],
          [b.x - b.rx * (hw - 0.15), yb - 0.008, b.z - b.rz * (hw - 0.15)],
          0,
          0.4,
          v0 * 1.4,
          v1 * 1.4,
        );
        shoulderGeo.addRibbonRowPair(
          [a.x + a.rx * (hw - 0.15), ya - 0.008, a.z + a.rz * (hw - 0.15)],
          [a.x + a.rx * outer, SHOULDER_Y, a.z + a.rz * outer],
          [b.x + b.rx * (hw - 0.15), yb - 0.008, b.z + b.rz * (hw - 0.15)],
          [b.x + b.rx * outer, SHOULDER_Y, b.z + b.rz * outer],
          0.6,
          1.0,
          v0 * 1.4,
          v1 * 1.4,
        );
      }

      // Urban beveled granite curbs along non-intersection, non-bridge segments
      if (!isHighway && !a.isBridge && !b.isBridge && !a.nearIntersection && !b.nearIntersection) {
        const inner = hw - 0.05;
        const top = hw + curbW;
        for (const side of [-1, 1] as const) {
          const iA = side * inner;
          const tA = side * top;
          if (side === -1) {
            curbGeo.addRibbonRowPair(
              [a.x + a.rx * tA, CURB_TOP_Y, a.z + a.rz * tA],
              [a.x + a.rx * iA, ya - 0.005, a.z + a.rz * iA],
              [b.x + b.rx * tA, CURB_TOP_Y, b.z + b.rz * tA],
              [b.x + b.rx * iA, yb - 0.005, b.z + b.rz * iA],
              0,
              0.25,
              v0 * 1.5,
              v1 * 1.5,
            );
          } else {
            curbGeo.addRibbonRowPair(
              [a.x + a.rx * iA, ya - 0.005, a.z + a.rz * iA],
              [a.x + a.rx * tA, CURB_TOP_Y, a.z + a.rz * tA],
              [b.x + b.rx * iA, yb - 0.005, b.z + b.rz * iA],
              [b.x + b.rx * tA, CURB_TOP_Y, b.z + b.rz * tA],
              0,
              0.25,
              v0 * 1.5,
              v1 * 1.5,
            );
          }
        }
      }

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
          railBarMatrices.push(dummy.matrix.clone());

          // Mid handrail bar
          dummy.position.set(mx + mrx * side * bOuter, my + 0.56, mz + mrz * side * bOuter);
          dummy.scale.set(0.65, 0.7, Math.max(0.5, segLen + 0.08));
          dummy.updateMatrix();
          railBarMatrices.push(dummy.matrix.clone());

          // Vertical posts
          dummy.position.set(a.x + a.rx * side * bOuter, ya + 0.52, a.z + a.rz * side * bOuter);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          railPostMatrices.push(dummy.matrix.clone());
        }

        // Piers descending to riverbed every ~3 segments
        if (i % 3 === 0) {
          for (const side of [-1, 1] as const) {
            dummy.position.set(a.x + a.rx * side * (hw - 0.6), -0.42, a.z + a.rz * side * (hw - 0.6));
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            pierMatrices.push(dummy.matrix.clone());
          }
        }
      }

      // Dashed yellow centerlines + solid white edge fog lines
      const segDx = b.x - a.x;
      const segDz = b.z - a.z;
      const segLen = Math.hypot(segDx, segDz);
      if (segLen > 0.1) {
        const yaw = Math.atan2(segDx, segDz);
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const my = (crownA + crownB) * 0.5 + 0.008;

        if (!a.nearIntersection && !b.nearIntersection) {
          if (Math.floor(a.arc / 4.2) % 2 === 0) {
            dummy.position.set(mx, my, mz);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, Math.min(1, segLen / 2.2));
            dummy.updateMatrix();
            dashMatrices.push(dummy.matrix.clone());
          }
          // Solid white edge lines
          const edgeOff = hw - 0.48;
          for (const side of [-1, 1] as const) {
            dummy.position.set(mx + ((a.rx + b.rx) * 0.5) * side * edgeOff, (ya + yb) * 0.5 + 0.014, mz + ((a.rz + b.rz) * 0.5) * side * edgeOff);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, Math.max(0.5, segLen + 0.12));
            dummy.updateMatrix();
            edgeLineMatrices.push(dummy.matrix.clone());
          }
        }
      }
    }

    // Automatic zebra crosswalk bars right outside intersections on urban splines
    if (sp.roadClass === 'urban') {
      for (let i = 1; i < nodes.length - 1; i += 1) {
        const prev = nodes[i - 1]!;
        const curr = nodes[i]!;
        if (prev.nearIntersection !== curr.nearIntersection && !curr.isBridge) {
          const yaw = Math.atan2(curr.tx, curr.tz);
          const cy = getDeckY(curr) + 0.022;
          // 6 crisp zebra stripes strictly inside road halfWidth
          for (let s = -2.5; s <= 2.5; s += 1.0) {
            const off = s * 1.05;
            dummy.position.set(curr.x + curr.rx * off, cy, curr.z + curr.rz * off);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            crosswalkMatrices.push(dummy.matrix.clone());
          }
        }
      }
    }
  }

  // Smooth river ribbons (note: core paintCurvedRiver has NO +0.5 offset!)
  const riverWaterGeo = new StripGeometryBuilder();
  const riverBankGeo = new StripGeometryBuilder();
  for (const rSpec of FIXED_RIVER_SPLINES) {
    const raw = sampleRoadSpline(rSpec.points, 48);
    const nodes = resampleSplineMeters(raw, 0, 3.0);
    const hw = rSpec.halfWidth * TILE_WORLD_SIZE;
    const bankOuter = hw + 2.8;
    for (let i = 0; i < nodes.length - 1; i += 1) {
      const a = nodes[i]!;
      const b = nodes[i + 1]!;
      const v0 = a.arc / 12.0;
      const v1 = b.arc / 12.0;
      riverWaterGeo.addRibbonRowPair(
        [a.x - a.rx * (hw + 0.5), -0.22, a.z - a.rz * (hw + 0.5)],
        [a.x + a.rx * (hw + 0.5), -0.22, a.z + a.rz * (hw + 0.5)],
        [b.x - b.rx * (hw + 0.5), -0.22, b.z - b.rz * (hw + 0.5)],
        [b.x + b.rx * (hw + 0.5), -0.22, b.z + b.rz * (hw + 0.5)],
        0,
        1.0,
        v0,
        v1,
      );
      // Tapered gravel riverbanks
      riverBankGeo.addRibbonRowPair(
        [a.x - a.rx * bankOuter, 0.055, a.z - a.rz * bankOuter],
        [a.x - a.rx * (hw - 0.6), -0.34, a.z - a.rz * (hw - 0.6)],
        [b.x - b.rx * bankOuter, 0.055, b.z - b.rz * bankOuter],
        [b.x - b.rx * (hw - 0.6), -0.34, b.z - b.rz * (hw - 0.6)],
        0,
        0.5,
        v0,
        v1,
      );
      riverBankGeo.addRibbonRowPair(
        [a.x + a.rx * (hw - 0.6), -0.34, a.z + a.rz * (hw - 0.6)],
        [a.x + a.rx * bankOuter, 0.055, a.z + a.rz * bankOuter],
        [b.x + b.rx * (hw - 0.6), -0.34, b.z + b.rz * (hw - 0.6)],
        [b.x + b.rx * bankOuter, 0.055, b.z + b.rz * bankOuter],
        0.5,
        1.0,
        v0,
        v1,
      );
    }
  }

  const addBuiltMesh = (
    builder: StripGeometryBuilder,
    mat: THREE.Material,
    receiveShadow: boolean,
    castShadow = false,
  ) => {
    const geo = builder.build();
    if (!geo) return;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = receiveShadow;
    mesh.castShadow = castShadow;
    group.add(mesh);
  };

  addBuiltMesh(shoulderGeo, lib.gravel, true);
  addBuiltMesh(asphaltGeo, lib.roadRibbon, true);
  addBuiltMesh(curbGeo, lib.curb, true, false);
  addBuiltMesh(bridgeDeckGeo, lib.bridgeDeck, true, true);
  addBuiltMesh(bridgeBarrierGeo, lib.stoneTrim, true, true);
  addBuiltMesh(riverBankGeo, lib.gravel, true);
  addBuiltMesh(riverWaterGeo, lib.water, false);

  const addInstanced = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    matrices: THREE.Matrix4[],
    castShadow = false,
  ) => {
    if (matrices.length === 0) {
      geo.dispose();
      return;
    }
    const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    for (let i = 0; i < matrices.length; i += 1) {
      inst.setMatrixAt(i, matrices[i]!);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  };

  const dashGeo = new THREE.PlaneGeometry(0.18, 2.25);
  dashGeo.rotateX(-Math.PI / 2);
  addInstanced(dashGeo, lib.roadLineYellow, dashMatrices);

  const edgeGeo = new THREE.PlaneGeometry(0.14, 1.0);
  edgeGeo.rotateX(-Math.PI / 2);
  addInstanced(edgeGeo, lib.roadLineWhite, edgeLineMatrices);

  const zebraGeo = new THREE.PlaneGeometry(0.55, 2.4);
  zebraGeo.rotateX(-Math.PI / 2);
  addInstanced(zebraGeo, lib.roadLineWhite, crosswalkMatrices);

  const railBarGeo = new THREE.BoxGeometry(0.12, 0.1, 1.0);
  addInstanced(railBarGeo, lib.ironDark, railBarMatrices, true);

  const railPostGeo = new THREE.BoxGeometry(0.14, 0.96, 0.14);
  addInstanced(railPostGeo, lib.stoneTrim, railPostMatrices, true);

  const pierGeo = new THREE.BoxGeometry(0.75, 1.15, 0.75);
  addInstanced(pierGeo, lib.concreteDark, pierMatrices, false);

  return { group, roadCorridorMask };
}
