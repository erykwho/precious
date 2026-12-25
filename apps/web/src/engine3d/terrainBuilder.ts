import * as THREE from 'three';
import {
  CHUNK_SIZE,
  Chunk,
  TileKind,
  WORLD_CHUNKS,
  WORLD_SIZE_TILES,
  getFixedWorld,
} from '@precious/core';
import {
  OCEAN_MAX_Z,
  OCEAN_MIN_Z,
  RIO_SERRA_MOUTH_Z,
  buildValleyEastSkirtBounds,
  coastLineX,
  coastalBayMask,
  isInsideWestHighwayCorridor,
  shouldSkipBayTree,
} from './coastalOcean3d';
import type { MaterialLibrary3D } from './proceduralTextures';
import {
  FoothillTreePlacement,
  buildDistantTreeLine3D,
  buildFoothillTreeClusters3D,
  pickFloraColor,
} from './treeBuilder3d';
import type { WorldMaterialLibrary3D } from './worldMaterials';
import { TILE_WORLD_SIZE } from './worldCoords';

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

function getWorldUvScale(kind: TileKind): number {
  switch (kind) {
    case 'grass':
    case 'park':
    case 'forest':
      return 0.125; // 8m per seamless tile — zero checkerboard repeat!
    case 'sidewalk':
    case 'floor_concrete':
      return 0.25; // 4m concrete slabs (2 tiles per repeat)
    case 'floor_wood':
    case 'floor_parquet':
      return 0.35; // continuous planks spanning whole rooms
    case 'floor_tile':
    case 'floor_checkered':
      return 0.5; // crisp 0.5m ceramic tiles
    case 'floor_carpet':
      return 0.33;
    case 'road':
    case 'bridge':
    default:
      return 0.2;
  }
}

function pickMaterial(kind: TileKind, lib: MaterialLibrary3D): THREE.Material {
  const wLib = lib as Partial<WorldMaterialLibrary3D>;
  switch (kind) {
    case 'road':
      return wLib.roadRibbon ?? lib.road;
    case 'bridge':
      return lib.bridge;
    case 'sidewalk':
      return lib.sidewalk;
    case 'park':
      return lib.park;
    case 'forest':
      return lib.forest;
    case 'water':
      return wLib.gravel ?? lib.water;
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

class TerrainMeshBuilder {
  private pos: number[] = [];
  private nrm: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];

  public addTopQuad(
    cx: number,
    cz: number,
    half: number,
    y: number,
    uvScale: number,
  ): void {
    const x0 = cx - half;
    const x1 = cx + half;
    const z0 = cz - half;
    const z1 = cz + half;
    const b = this.pos.length / 3;
    this.pos.push(
      x0, y, z0,
      x1, y, z0,
      x0, y, z1,
      x1, y, z1,
    );
    this.nrm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    this.uv.push(
      x0 * uvScale, z0 * uvScale,
      x1 * uvScale, z0 * uvScale,
      x0 * uvScale, z1 * uvScale,
      x1 * uvScale, z1 * uvScale,
    );
    // CCW winding viewed from +Y above
    this.idx.push(b, b + 2, b + 3, b, b + 3, b + 1);
  }

  public addTopRect(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    y: number,
    uvScale: number,
  ): void {
    const b = this.pos.length / 3;
    this.pos.push(
      x0, y, z0,
      x1, y, z0,
      x0, y, z1,
      x1, y, z1,
    );
    this.nrm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    this.uv.push(
      x0 * uvScale, z0 * uvScale,
      x1 * uvScale, z0 * uvScale,
      x0 * uvScale, z1 * uvScale,
      x1 * uvScale, z1 * uvScale,
    );
    this.idx.push(b, b + 2, b + 3, b, b + 3, b + 1);
  }

  public addSideWall(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    yBottom: number,
    yTop: number,
    nx: number,
    nz: number,
    uvScale: number,
  ): void {
    const b = this.pos.length / 3;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const u0 = 0;
    const u1 = len * uvScale;
    const v0 = yBottom * uvScale;
    const v1 = yTop * uvScale;
    this.pos.push(
      x0, yBottom, z0,
      x1, yBottom, z1,
      x0, yTop, z0,
      x1, yTop, z1,
    );
    this.nrm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    this.uv.push(u0, v0, u1, v0, u0, v1, u1, v1);
    this.idx.push(b, b + 1, b + 3, b, b + 3, b + 2);
  }

  public addTopTriangle(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
    y: number,
    uvScale: number,
  ): void {
    // Ensure CCW winding viewed from +Y above: ((b-a) x (c-a)).y > 0
    const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const p1x = crossY >= 0 ? bx : cx;
    const p1z = crossY >= 0 ? bz : cz;
    const p2x = crossY >= 0 ? cx : bx;
    const p2z = crossY >= 0 ? cz : bz;
    const base = this.pos.length / 3;
    this.pos.push(ax, y, az, p1x, y, p1z, p2x, y, p2z);
    this.nrm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    this.uv.push(
      ax * uvScale, az * uvScale,
      p1x * uvScale, p1z * uvScale,
      p2x * uvScale, p2z * uvScale,
    );
    this.idx.push(base, base + 1, base + 2);
  }

  public addTopPolygon(
    pts: ReadonlyArray<readonly [number, number]>,
    y: number,
    uvScale: number,
  ): void {
    if (pts.length < 3) return;
    const p0 = pts[0]!;
    for (let i = 1; i < pts.length - 1; i += 1) {
      const p1 = pts[i]!;
      const p2 = pts[i + 1]!;
      this.addTopTriangle(p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], y, uvScale);
    }
  }

  public addTopQuadPts(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
    dx: number,
    dz: number,
    y: number,
    uvScale: number,
  ): void {
    this.addTopTriangle(ax, az, bx, bz, cx, cz, y, uvScale);
    this.addTopTriangle(ax, az, cx, cz, dx, dz, y, uvScale);
  }

  public build(): THREE.BufferGeometry | null {
    if (this.idx.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    const uvArr = new Float32Array(this.uv);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nrm), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    geo.setAttribute('uv1', new THREE.BufferAttribute(uvArr.slice(), 2));
    geo.setIndex(this.idx);
    geo.computeBoundingSphere();
    return geo;
  }
}

/**
 * Builds merged world-UV terrain meshes per TileKind for a single 24x24 chunk.
 * Eliminates isolated 2m×2m cube borders while keeping <= 10 draw calls per chunk.
 * Road & bridge surfaces are supplied smoothly by roadRibbonBuilder3d.ts; here road/water
 * corridors tuck cleanly below the ribbons so zero grass squares ever clip asphalt curves.
 */
export function buildChunkTerrain3D(
  chunk: Chunk,
  lib: MaterialLibrary3D,
  roadCorridorMask?: Uint8Array,
): { group: THREE.Group; disposables: THREE.Object3D[] } {
  const group = new THREE.Group();
  group.name = 'ChunkTerrain';
  // Never emit solid y=+0.06m grass quads for out-of-bounds chunks (cx < 0, cx >= WORLD_CHUNKS, etc.) —
  // buildHorizonValley3D already renders the carved valley skirt beneath Porto Sol's ocean and west highway!
  if (
    chunk.cx < 0 ||
    chunk.cx >= WORLD_CHUNKS ||
    chunk.cy < 0 ||
    chunk.cy >= WORLD_CHUNKS
  ) {
    return { group, disposables: [] };
  }
  const builders = new Map<TileKind, TerrainMeshBuilder>();
  const getBuilder = (k: TileKind): TerrainMeshBuilder => {
    let b = builders.get(k);
    if (!b) {
      b = new TerrainMeshBuilder();
      builders.set(k, b);
    }
    return b;
  };

  const half = TILE_WORLD_SIZE * 0.5;
  const curbLipW = 0.18;
  const curbCapY = (TILE_TOP_Y.sidewalk ?? 0.14) + 0.0015;
  const tileKinds: TileKind[] = new Array(CHUNK_SIZE * CHUNK_SIZE);
  const rawKinds: TileKind[] = new Array(CHUNK_SIZE * CHUNK_SIZE);
  const tileYs = new Float32Array(CHUNK_SIZE * CHUNK_SIZE);
  const fixed = getFixedWorld();
  const curbBuilder = new TerrainMeshBuilder();

  const sampleRawWorld = (wx: number, wy: number): TileKind => {
    const lx = wx - chunk.cx * CHUNK_SIZE;
    const ly = wy - chunk.cy * CHUNK_SIZE;
    if (lx >= 0 && lx < CHUNK_SIZE && ly >= 0 && ly < CHUNK_SIZE) {
      return chunk.tiles[ly * CHUNK_SIZE + lx] ?? 'grass';
    }
    if (wx >= 0 && wx < fixed.width && wy >= 0 && wy < fixed.height) {
      return fixed.tiles[wy * fixed.width + wx] ?? 'grass';
    }
    return 'grass';
  };

  for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
    for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
      const tx = chunk.cx * CHUNK_SIZE + lx;
      const ty = chunk.cy * CHUNK_SIZE + ly;
      const raw = chunk.tiles[ly * CHUNK_SIZE + lx] ?? 'grass';
      const idx = ly * CHUNK_SIZE + lx;
      rawKinds[idx] = raw;
      const worldIdx = ty * WORLD_SIZE_TILES + tx;
      const inRoadCorridor =
        roadCorridorMask !== undefined &&
        worldIdx >= 0 &&
        worldIdx < roadCorridorMask.length &&
        roadCorridorMask[worldIdx] === 1;

      const wxCenter = tx * TILE_WORLD_SIZE;
      const wzCenter = ty * TILE_WORLD_SIZE;
      const inCoastalEstuary =
        chunk.cx === WORLD_CHUNKS - 1 &&
        wzCenter >= -120 &&
        wzCenter <= 395 &&
        Math.abs(wzCenter - RIO_SERRA_MOUTH_Z) < 13 &&
        wxCenter >= 562;
      const underCoastalBeach =
        chunk.cx === WORLD_CHUNKS - 1 &&
        wzCenter >= -120 &&
        wzCenter <= 395 &&
        wxCenter >= coastLineX(wzCenter) - 7.8;

      if (raw === 'bridge') {
        // Bridge deck & piers are built smoothly by roadRibbonBuilder3d; add riverbed beneath
        tileKinds[idx] = 'water';
        tileYs[idx] = -0.45;
      } else if (raw === 'water') {
        // Submerged gravel bed beneath the smooth river water ribbon (deeper at coastal estuary mouth)
        tileKinds[idx] = 'water';
        tileYs[idx] = inCoastalEstuary ? -0.68 : -0.44;
      } else if (raw === 'sidewalk') {
        // Sidewalks MUST stay level at y = 0.14 — never let roadCorridorMask carve sunken trenches across slabs
        tileKinds[idx] = 'sidewalk';
        tileYs[idx] = TILE_TOP_Y.sidewalk ?? 0.14;
      } else if (raw === 'road' || (inRoadCorridor && (raw === 'grass' || raw === 'forest'))) {
        // Check cross-chunk neighborhood for urban sidewalks (keep seamless asphalt backing in towns;
        // on rural highways outside the smooth spline ribbon, tuck grass underneath the verge skirt)
        let nearSidewalk = false;
        for (let dy = -2; dy <= 2 && !nearSidewalk; dy += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            if (sampleRawWorld(tx + dx, ty + dy) === 'sidewalk') {
              nearSidewalk = true;
              break;
            }
          }
        }
        const enclosedJunctionRoad =
          raw === 'road' &&
          sampleRawWorld(tx, ty - 1) === 'road' &&
          sampleRawWorld(tx, ty + 1) === 'road' &&
          sampleRawWorld(tx - 1, ty) === 'road' &&
          sampleRawWorld(tx + 1, ty) === 'road';
        if (nearSidewalk || enclosedJunctionRoad) {
          tileKinds[idx] = 'road';
          tileYs[idx] = 0.008;
        } else {
          tileKinds[idx] = 'grass';
          tileYs[idx] = -0.04;
        }
      } else if (raw === 'building') {
        tileKinds[idx] = 'grass';
        tileYs[idx] = 0.06;
      } else if (
        (raw === 'grass' || raw === 'forest' || raw === 'park') &&
        (underCoastalBeach || inCoastalEstuary)
      ) {
        // Tuck eastern shoreline tiles strictly below beach sand & ocean water (-0.22m)
        tileKinds[idx] = 'water';
        tileYs[idx] = -0.68;
      } else {
        tileKinds[idx] = raw;
        tileYs[idx] = TILE_TOP_Y[raw] ?? 0.06;
      }
    }
  }

  const cornerLeg = TILE_WORLD_SIZE * 0.5; // 1.0m matched convex/concave leg forms seamless 45-deg curb lines
  const grassCornerLeg = cornerLeg; // 1.0m matched convex/concave leg eliminates scalloped grass<->sidewalk teeth
  const greenFilletLeg = TILE_WORLD_SIZE - grassCornerLeg; // 1.0m matched corner fillet
  const curbMiterShift = curbLipW * (Math.SQRT2 - 1);
  const swUv = getWorldUvScale('sidewalk');
  const getRoadConcaveCorner = (rtx: number, rty: number): 'nw' | 'ne' | 'sw' | 'se' | null => {
    if (sampleRawWorld(rtx, rty) !== 'road') return null;
    const sN = sampleRawWorld(rtx, rty - 1) === 'sidewalk';
    const sS = sampleRawWorld(rtx, rty + 1) === 'sidewalk';
    const sW = sampleRawWorld(rtx - 1, rty) === 'sidewalk';
    const sE = sampleRawWorld(rtx + 1, rty) === 'sidewalk';
    if (sN && sW && !sS && !sE && sampleRawWorld(rtx - 1, rty - 1) === 'sidewalk') return 'nw';
    if (sN && sE && !sS && !sW && sampleRawWorld(rtx + 1, rty - 1) === 'sidewalk') return 'ne';
    if (sS && sW && !sN && !sE && sampleRawWorld(rtx - 1, rty + 1) === 'sidewalk') return 'sw';
    if (sS && sE && !sN && !sW && sampleRawWorld(rtx + 1, rty + 1) === 'sidewalk') return 'se';
    return null;
  };
  const isGreenKind = (k: TileKind): boolean => k === 'grass' || k === 'park' || k === 'forest';
  const getGreenConcaveCorner = (gtx: number, gty: number): 'nw' | 'ne' | 'sw' | 'se' | null => {
    if (!isGreenKind(sampleRawWorld(gtx, gty))) return null;
    const sN = sampleRawWorld(gtx, gty - 1) === 'sidewalk';
    const sS = sampleRawWorld(gtx, gty + 1) === 'sidewalk';
    const sW = sampleRawWorld(gtx - 1, gty) === 'sidewalk';
    const sE = sampleRawWorld(gtx + 1, gty) === 'sidewalk';
    if (sN && sW && !sS && !sE && sampleRawWorld(gtx - 1, gty - 1) === 'sidewalk') return 'nw';
    if (sN && sE && !sS && !sW && sampleRawWorld(gtx + 1, gty - 1) === 'sidewalk') return 'ne';
    if (sS && sW && !sN && !sE && sampleRawWorld(gtx - 1, gty + 1) === 'sidewalk') return 'sw';
    if (sS && sE && !sN && !sW && sampleRawWorld(gtx + 1, gty + 1) === 'sidewalk') return 'se';
    return null;
  };

  for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
    for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
      const idx = ly * CHUNK_SIZE + lx;
      const kind = tileKinds[idx]!;
      const topY = tileYs[idx]!;
      const tx = chunk.cx * CHUNK_SIZE + lx;
      const ty = chunk.cy * CHUNK_SIZE + ly;
      const cx = tx * TILE_WORLD_SIZE;
      const cz = ty * TILE_WORLD_SIZE;
      const uvScale = getWorldUvScale(kind);
      const b = getBuilder(kind);

      const x0 = cx - half;
      const x1 = cx + half;
      const z0 = cz - half;
      const z1 = cz + half;

      // Check orthogonal convex road corners on sidewalk tiles to emit clean 45-deg chamfers
      // (eliminates sawtooth stair-stepping next to diagonal spline roads without touching straight curbs)
      let chamferCorner: 'nw' | 'ne' | 'sw' | 'se' | null = null;
      let grassChamferCorner: 'nw' | 'ne' | 'sw' | 'se' | null = null;
      let grassChamferKind: TileKind = 'grass';
      let grassChamferY = 0.06;
      if (kind === 'sidewalk' && topY > 0.0) {
        const nbInfo = (dx: number, dy: number): { raw: TileKind; y: number } => {
          const nlx = lx + dx;
          const nly = ly + dy;
          if (nlx >= 0 && nlx < CHUNK_SIZE && nly >= 0 && nly < CHUNK_SIZE) {
            return {
              raw: rawKinds[nly * CHUNK_SIZE + nlx]!,
              y: tileYs[nly * CHUNK_SIZE + nlx]!,
            };
          }
          const nr = sampleRawWorld(tx + dx, ty + dy);
          const ny =
            nr === 'road'
              ? 0.008
              : nr === 'bridge'
                ? -0.45
                : nr === 'water'
                  ? -0.44
                  : nr === 'building'
                    ? 0.06
                    : (TILE_TOP_Y[nr] ?? 0.06);
          return { raw: nr, y: ny };
        };
        const rN = nbInfo(0, -1);
        const rS = nbInfo(0, 1);
        const rW = nbInfo(-1, 0);
        const rE = nbInfo(1, 0);
        const isRoadDropN = rN.raw === 'road' && topY - rN.y > 0.03;
        const isRoadDropS = rS.raw === 'road' && topY - rS.y > 0.03;
        const isRoadDropW = rW.raw === 'road' && topY - rW.y > 0.03;
        const isRoadDropE = rE.raw === 'road' && topY - rE.y > 0.03;
        if (isRoadDropN && isRoadDropW && !isRoadDropS && !isRoadDropE) chamferCorner = 'nw';
        else if (isRoadDropN && isRoadDropE && !isRoadDropS && !isRoadDropW) chamferCorner = 'ne';
        else if (isRoadDropS && isRoadDropW && !isRoadDropN && !isRoadDropE) chamferCorner = 'sw';
        else if (isRoadDropS && isRoadDropE && !isRoadDropN && !isRoadDropW) chamferCorner = 'se';

        if (!chamferCorner) {
          const isGreenDropN = isGreenKind(rN.raw) && topY - rN.y > 0.03;
          const isGreenDropS = isGreenKind(rS.raw) && topY - rS.y > 0.03;
          const isGreenDropW = isGreenKind(rW.raw) && topY - rW.y > 0.03;
          const isGreenDropE = isGreenKind(rE.raw) && topY - rE.y > 0.03;
          const pickGreen = (a: { raw: TileKind; y: number }, bnb: { raw: TileKind; y: number }) => {
            grassChamferKind =
              a.raw === 'park' || bnb.raw === 'park'
                ? 'park'
                : a.raw === 'forest' || bnb.raw === 'forest'
                  ? 'forest'
                  : 'grass';
            grassChamferY = Math.min(a.y, bnb.y);
          };
          // Relax non-adjacent opposite edges so narrow 2-tile sidewalks bordering a road still bevel smoothly against grass
          const allowGrassBevel = (oppA: TileKind, oppB: TileKind) =>
            !(oppA === 'road' && oppB === 'road') && oppA !== 'building' && oppB !== 'building';
          if (isGreenDropN && isGreenDropW && !isGreenDropS && !isGreenDropE && allowGrassBevel(rS.raw, rE.raw)) {
            grassChamferCorner = 'nw';
            pickGreen(rN, rW);
          } else if (isGreenDropN && isGreenDropE && !isGreenDropS && !isGreenDropW && allowGrassBevel(rS.raw, rW.raw)) {
            grassChamferCorner = 'ne';
            pickGreen(rN, rE);
          } else if (isGreenDropS && isGreenDropW && !isGreenDropN && !isGreenDropE && allowGrassBevel(rN.raw, rE.raw)) {
            grassChamferCorner = 'sw';
            pickGreen(rS, rW);
          } else if (isGreenDropS && isGreenDropE && !isGreenDropN && !isGreenDropW && allowGrassBevel(rN.raw, rW.raw)) {
            grassChamferCorner = 'se';
            pickGreen(rS, rE);
          }
        }
      }

      if (chamferCorner) {
        const c = cornerLeg;
        const roadBuilder = getBuilder('road');
        const roadY = 0.008;
        const diagOff = Math.min(c - 0.02, curbLipW * Math.SQRT2);
        if (chamferCorner === 'nw') {
          const skipN = getRoadConcaveCorner(tx, ty - 1) === 'se';
          const skipW = getRoadConcaveCorner(tx - 1, ty) === 'se';
          b.addTopPolygon([[x0 + c, z0], [x0, z0 + c], [x0, z1], [x1, z1], [x1, z0]], topY, swUv);
          roadBuilder.addTopTriangle(x0, z0, x0, z0 + c, x0 + c, z0, roadY, uvScale);
          curbBuilder.addSideWall(x0 + c, z0, x0, z0 + c, roadY, topY, -Math.SQRT1_2, -Math.SQRT1_2, swUv);
          curbBuilder.addTopQuadPts(
            x0 + c, z0,
            x0, z0 + c,
            skipW ? x0 : x0 + curbLipW,
            skipW ? z0 + c + diagOff : z0 + c + curbMiterShift,
            skipN ? x0 + c + diagOff : x0 + c + curbMiterShift,
            skipN ? z0 : z0 + curbLipW,
            curbCapY, swUv,
          );
          if (!skipN) {
            curbBuilder.addSideWall(x1, z0, x0 + c, z0, roadY, topY, 0, -1, swUv);
            curbBuilder.addTopRect(x0 + c + curbMiterShift, x1, z0, z0 + curbLipW, curbCapY, swUv);
          }
          if (!skipW) {
            curbBuilder.addSideWall(x0, z0 + c, x0, z1, roadY, topY, -1, 0, swUv);
            curbBuilder.addTopRect(x0, x0 + curbLipW, z0 + c + curbMiterShift, z1, curbCapY, swUv);
          }
        } else if (chamferCorner === 'ne') {
          const skipN = getRoadConcaveCorner(tx, ty - 1) === 'sw';
          const skipE = getRoadConcaveCorner(tx + 1, ty) === 'sw';
          b.addTopPolygon([[x0, z0], [x0, z1], [x1, z1], [x1, z0 + c], [x1 - c, z0]], topY, swUv);
          roadBuilder.addTopTriangle(x1, z0, x1 - c, z0, x1, z0 + c, roadY, uvScale);
          curbBuilder.addSideWall(x1, z0 + c, x1 - c, z0, roadY, topY, Math.SQRT1_2, -Math.SQRT1_2, swUv);
          curbBuilder.addTopQuadPts(
            x1 - c, z0,
            skipN ? x1 - c - diagOff : x1 - c - curbMiterShift,
            skipN ? z0 : z0 + curbLipW,
            skipE ? x1 : x1 - curbLipW,
            skipE ? z0 + c + diagOff : z0 + c + curbMiterShift,
            x1, z0 + c,
            curbCapY, swUv,
          );
          if (!skipN) {
            curbBuilder.addSideWall(x1 - c, z0, x0, z0, roadY, topY, 0, -1, swUv);
            curbBuilder.addTopRect(x0, x1 - c - curbMiterShift, z0, z0 + curbLipW, curbCapY, swUv);
          }
          if (!skipE) {
            curbBuilder.addSideWall(x1, z1, x1, z0 + c, roadY, topY, 1, 0, swUv);
            curbBuilder.addTopRect(x1 - curbLipW, x1, z0 + c + curbMiterShift, z1, curbCapY, swUv);
          }
        } else if (chamferCorner === 'sw') {
          const skipS = getRoadConcaveCorner(tx, ty + 1) === 'ne';
          const skipW = getRoadConcaveCorner(tx - 1, ty) === 'ne';
          b.addTopPolygon([[x0, z0], [x0, z1 - c], [x0 + c, z1], [x1, z1], [x1, z0]], topY, swUv);
          roadBuilder.addTopTriangle(x0, z1, x0 + c, z1, x0, z1 - c, roadY, uvScale);
          curbBuilder.addSideWall(x0, z1 - c, x0 + c, z1, roadY, topY, -Math.SQRT1_2, Math.SQRT1_2, swUv);
          curbBuilder.addTopQuadPts(
            x0, z1 - c,
            x0 + c, z1,
            skipS ? x0 + c + diagOff : x0 + c + curbMiterShift,
            skipS ? z1 : z1 - curbLipW,
            skipW ? x0 : x0 + curbLipW,
            skipW ? z1 - c - diagOff : z1 - c - curbMiterShift,
            curbCapY, swUv,
          );
          if (!skipS) {
            curbBuilder.addSideWall(x0 + c, z1, x1, z1, roadY, topY, 0, 1, swUv);
            curbBuilder.addTopRect(x0 + c + curbMiterShift, x1, z1 - curbLipW, z1, curbCapY, swUv);
          }
          if (!skipW) {
            curbBuilder.addSideWall(x0, z0, x0, z1 - c, roadY, topY, -1, 0, swUv);
            curbBuilder.addTopRect(x0, x0 + curbLipW, z0, z1 - c - curbMiterShift, curbCapY, swUv);
          }
        } else {
          const skipS = getRoadConcaveCorner(tx, ty + 1) === 'nw';
          const skipE = getRoadConcaveCorner(tx + 1, ty) === 'nw';
          b.addTopPolygon([[x0, z0], [x0, z1], [x1 - c, z1], [x1, z1 - c], [x1, z0]], topY, swUv);
          roadBuilder.addTopTriangle(x1, z1, x1, z1 - c, x1 - c, z1, roadY, uvScale);
          curbBuilder.addSideWall(x1 - c, z1, x1, z1 - c, roadY, topY, Math.SQRT1_2, Math.SQRT1_2, swUv);
          curbBuilder.addTopQuadPts(
            x1 - c, z1,
            x1, z1 - c,
            skipE ? x1 : x1 - curbLipW,
            skipE ? z1 - c - diagOff : z1 - c - curbMiterShift,
            skipS ? x1 - c - diagOff : x1 - c - curbMiterShift,
            skipS ? z1 : z1 - curbLipW,
            curbCapY, swUv,
          );
          if (!skipS) {
            curbBuilder.addSideWall(x0, z1, x1 - c, z1, roadY, topY, 0, 1, swUv);
            curbBuilder.addTopRect(x0, x1 - c - curbMiterShift, z1 - curbLipW, z1, curbCapY, swUv);
          }
          if (!skipE) {
            curbBuilder.addSideWall(x1, z1 - c, x1, z0, roadY, topY, 1, 0, swUv);
            curbBuilder.addTopRect(x1 - curbLipW, x1, z0, z1 - c - curbMiterShift, curbCapY, swUv);
          }
        }
        // Still emit vertical side lips on the two non-road edges if they drop down
        const remainingEdges: Array<{
          dx: number;
          dy: number;
          x0: number;
          z0: number;
          x1: number;
          z1: number;
          nx: number;
          nz: number;
        }> = [];
        if (chamferCorner === 'nw') {
          remainingEdges.push({ dx: 0, dy: 1, x0, z0: z1, x1, z1, nx: 0, nz: 1 });
          remainingEdges.push({ dx: 1, dy: 0, x0: x1, z0: z1, x1, z1: z0, nx: 1, nz: 0 });
        } else if (chamferCorner === 'ne') {
          remainingEdges.push({ dx: 0, dy: 1, x0, z0: z1, x1, z1, nx: 0, nz: 1 });
          remainingEdges.push({ dx: -1, dy: 0, x0, z0, x1: x0, z1, nx: -1, nz: 0 });
        } else if (chamferCorner === 'sw') {
          remainingEdges.push({ dx: 0, dy: -1, x0: x1, z0, x1: x0, z1: z0, nx: 0, nz: -1 });
          remainingEdges.push({ dx: 1, dy: 0, x0: x1, z0: z1, x1, z1: z0, nx: 1, nz: 0 });
        } else {
          remainingEdges.push({ dx: 0, dy: -1, x0: x1, z0, x1: x0, z1: z0, nx: 0, nz: -1 });
          remainingEdges.push({ dx: -1, dy: 0, x0, z0, x1: x0, z1, nx: -1, nz: 0 });
        }
        for (const nb of remainingEdges) {
          const nlx = lx + nb.dx;
          const nly = ly + nb.dy;
          const ny =
            nlx >= 0 && nlx < CHUNK_SIZE && nly >= 0 && nly < CHUNK_SIZE
              ? tileYs[nly * CHUNK_SIZE + nlx]!
              : (TILE_TOP_Y[sampleRawWorld(tx + nb.dx, ty + nb.dy)] ?? 0.06);
          if (topY - ny > 0.03) {
            const rc = getRoadConcaveCorner(tx + nb.dx, ty + nb.dy);
            const gRc = getGreenConcaveCorner(tx + nb.dx, ty + nb.dy);
            let sx0 = nb.x0;
            let sz0 = nb.z0;
            let sx1 = nb.x1;
            let sz1 = nb.z1;
            if (rc) {
              if (nb.dy === -1) {
                if (rc === 'sw') sx1 += cornerLeg;
                if (rc === 'se') sx0 -= cornerLeg;
              } else if (nb.dy === 1) {
                if (rc === 'nw') sx0 += cornerLeg;
                if (rc === 'ne') sx1 -= cornerLeg;
              } else if (nb.dx === -1) {
                if (rc === 'ne') sz0 += cornerLeg;
                if (rc === 'se') sz1 -= cornerLeg;
              } else if (nb.dx === 1) {
                if (rc === 'nw') sz1 += cornerLeg;
                if (rc === 'sw') sz0 -= cornerLeg;
              }
            } else if (gRc) {
              if (nb.dy === -1) {
                if (gRc === 'sw') sx1 += greenFilletLeg;
                if (gRc === 'se') sx0 -= greenFilletLeg;
              } else if (nb.dy === 1) {
                if (gRc === 'nw') sx0 += greenFilletLeg;
                if (gRc === 'ne') sx1 -= greenFilletLeg;
              } else if (nb.dx === -1) {
                if (gRc === 'ne') sz0 += greenFilletLeg;
                if (gRc === 'se') sz1 -= greenFilletLeg;
              } else if (nb.dx === 1) {
                if (gRc === 'nw') sz1 += greenFilletLeg;
                if (gRc === 'sw') sz0 -= greenFilletLeg;
              }
            }
            if (Math.hypot(sx1 - sx0, sz1 - sz0) > 0.02) {
              b.addSideWall(sx0, sz0, sx1, sz1, Math.max(-0.08, ny), topY, nb.nx, nb.nz, uvScale);
            }
          }
        }
        continue;
      }

      if (grassChamferCorner) {
        const c = grassCornerLeg;
        const greenBuilder = getBuilder(grassChamferKind);
        const gUv = getWorldUvScale(grassChamferKind);
        const gY = grassChamferY;
        const remainingEdges: Array<{
          dx: number;
          dy: number;
          x0: number;
          z0: number;
          x1: number;
          z1: number;
          nx: number;
          nz: number;
        }> = [];
        if (grassChamferCorner === 'nw') {
          b.addTopPolygon([[x0 + c, z0], [x0, z0 + c], [x0, z1], [x1, z1], [x1, z0]], topY, swUv);
          greenBuilder.addTopTriangle(x0, z0, x0, z0 + c, x0 + c, z0, gY, gUv);
          b.addSideWall(x0 + c, z0, x0, z0 + c, gY, topY, -Math.SQRT1_2, -Math.SQRT1_2, swUv);
          remainingEdges.push({ dx: 0, dy: 1, x0, z0: z1, x1, z1, nx: 0, nz: 1 });
          remainingEdges.push({ dx: 1, dy: 0, x0: x1, z0: z1, x1, z1: z0, nx: 1, nz: 0 });
        } else if (grassChamferCorner === 'ne') {
          b.addTopPolygon([[x0, z0], [x0, z1], [x1, z1], [x1, z0 + c], [x1 - c, z0]], topY, swUv);
          greenBuilder.addTopTriangle(x1, z0, x1 - c, z0, x1, z0 + c, gY, gUv);
          b.addSideWall(x1, z0 + c, x1 - c, z0, gY, topY, Math.SQRT1_2, -Math.SQRT1_2, swUv);
          remainingEdges.push({ dx: 0, dy: 1, x0, z0: z1, x1, z1, nx: 0, nz: 1 });
          remainingEdges.push({ dx: -1, dy: 0, x0, z0, x1: x0, z1, nx: -1, nz: 0 });
        } else if (grassChamferCorner === 'sw') {
          b.addTopPolygon([[x0, z0], [x0, z1 - c], [x0 + c, z1], [x1, z1], [x1, z0]], topY, swUv);
          greenBuilder.addTopTriangle(x0, z1, x0 + c, z1, x0, z1 - c, gY, gUv);
          b.addSideWall(x0, z1 - c, x0 + c, z1, gY, topY, -Math.SQRT1_2, Math.SQRT1_2, swUv);
          remainingEdges.push({ dx: 0, dy: -1, x0: x1, z0, x1: x0, z1: z0, nx: 0, nz: -1 });
          remainingEdges.push({ dx: 1, dy: 0, x0: x1, z0: z1, x1, z1: z0, nx: 1, nz: 0 });
        } else {
          b.addTopPolygon([[x0, z0], [x0, z1], [x1 - c, z1], [x1, z1 - c], [x1, z0]], topY, swUv);
          greenBuilder.addTopTriangle(x1, z1, x1, z1 - c, x1 - c, z1, gY, gUv);
          b.addSideWall(x1 - c, z1, x1, z1 - c, gY, topY, Math.SQRT1_2, Math.SQRT1_2, swUv);
          remainingEdges.push({ dx: 0, dy: -1, x0: x1, z0, x1: x0, z1: z0, nx: 0, nz: -1 });
          remainingEdges.push({ dx: -1, dy: 0, x0, z0, x1: x0, z1, nx: -1, nz: 0 });
        }
        for (const nb of remainingEdges) {
          const nlx = lx + nb.dx;
          const nly = ly + nb.dy;
          const ny =
            nlx >= 0 && nlx < CHUNK_SIZE && nly >= 0 && nly < CHUNK_SIZE
              ? tileYs[nly * CHUNK_SIZE + nlx]!
              : (TILE_TOP_Y[sampleRawWorld(tx + nb.dx, ty + nb.dy)] ?? 0.06);
          if (topY - ny > 0.03) {
            const gRc = getGreenConcaveCorner(tx + nb.dx, ty + nb.dy);
            const rc = getRoadConcaveCorner(tx + nb.dx, ty + nb.dy);
            let sx0 = nb.x0;
            let sz0 = nb.z0;
            let sx1 = nb.x1;
            let sz1 = nb.z1;
            if (gRc) {
              if (nb.dy === -1) {
                if (gRc === 'sw') sx1 += greenFilletLeg;
                if (gRc === 'se') sx0 -= greenFilletLeg;
              } else if (nb.dy === 1) {
                if (gRc === 'nw') sx0 += greenFilletLeg;
                if (gRc === 'ne') sx1 -= greenFilletLeg;
              } else if (nb.dx === -1) {
                if (gRc === 'ne') sz0 += greenFilletLeg;
                if (gRc === 'se') sz1 -= greenFilletLeg;
              } else if (nb.dx === 1) {
                if (gRc === 'nw') sz1 += greenFilletLeg;
                if (gRc === 'sw') sz0 -= greenFilletLeg;
              }
            } else if (rc) {
              if (nb.dy === -1) {
                if (rc === 'sw') sx1 += cornerLeg;
                if (rc === 'se') sx0 -= cornerLeg;
              } else if (nb.dy === 1) {
                if (rc === 'nw') sx0 += cornerLeg;
                if (rc === 'ne') sx1 -= cornerLeg;
              } else if (nb.dx === -1) {
                if (rc === 'ne') sz0 += cornerLeg;
                if (rc === 'se') sz1 -= cornerLeg;
              } else if (nb.dx === 1) {
                if (rc === 'nw') sz1 += cornerLeg;
                if (rc === 'sw') sz0 -= cornerLeg;
              }
            }
            if (Math.hypot(sx1 - sx0, sz1 - sz0) > 0.02) {
              b.addSideWall(sx0, sz0, sx1, sz1, Math.max(-0.08, ny), topY, nb.nx, nb.nz, swUv);
            }
          }
        }
        continue;
      }

      b.addTopQuad(cx, cz, half, topY, uvScale);

      // Emit concave diagonal corner fillets on road tiles bordering 2 perpendicular sidewalks
      // (eliminates inner 1-tile stairsteps at diagonal street junctions without encroaching on lane centerlines)
      if (kind === 'road') {
        const concaveCorner = getRoadConcaveCorner(tx, ty);
        if (concaveCorner) {
          const f = cornerLeg;
          const dOff = Math.min(f - 0.02, curbLipW * Math.SQRT2);
          const swY = TILE_TOP_Y.sidewalk ?? 0.14;
          const swBuilder = getBuilder('sidewalk');
          if (concaveCorner === 'nw') {
            swBuilder.addTopTriangle(x0, z0, x0, z0 + f, x0 + f, z0, swY, swUv);
            curbBuilder.addSideWall(x0, z0 + f, x0 + f, z0, topY, swY, Math.SQRT1_2, Math.SQRT1_2, swUv);
            curbBuilder.addTopQuadPts(
              x0, z0 + f,
              x0 + f, z0,
              x0 + f - dOff, z0,
              x0, z0 + f - dOff,
              curbCapY, swUv,
            );
          } else if (concaveCorner === 'ne') {
            swBuilder.addTopTriangle(x1, z0, x1 - f, z0, x1, z0 + f, swY, swUv);
            curbBuilder.addSideWall(x1 - f, z0, x1, z0 + f, topY, swY, -Math.SQRT1_2, Math.SQRT1_2, swUv);
            curbBuilder.addTopQuadPts(
              x1 - f, z0,
              x1, z0 + f,
              x1, z0 + f - dOff,
              x1 - f + dOff, z0,
              curbCapY, swUv,
            );
          } else if (concaveCorner === 'sw') {
            swBuilder.addTopTriangle(x0, z1, x0 + f, z1, x0, z1 - f, swY, swUv);
            curbBuilder.addSideWall(x0 + f, z1, x0, z1 - f, topY, swY, Math.SQRT1_2, -Math.SQRT1_2, swUv);
            curbBuilder.addTopQuadPts(
              x0 + f, z1,
              x0, z1 - f,
              x0, z1 - f + dOff,
              x0 + f - dOff, z1,
              curbCapY, swUv,
            );
          } else {
            swBuilder.addTopTriangle(x1, z1, x1, z1 - f, x1 - f, z1, swY, swUv);
            curbBuilder.addSideWall(x1, z1 - f, x1 - f, z1, topY, swY, -Math.SQRT1_2, -Math.SQRT1_2, swUv);
            curbBuilder.addTopQuadPts(
              x1, z1 - f,
              x1 - f, z1,
              x1 - f + dOff, z1,
              x1, z1 - f + dOff,
              curbCapY, swUv,
            );
          }
        }
      } else if (isGreenKind(kind) && topY > 0.0) {
        const greenConcave = getGreenConcaveCorner(tx, ty);
        if (greenConcave) {
          const f = greenFilletLeg;
          const swY = TILE_TOP_Y.sidewalk ?? 0.14;
          const swBuilder = getBuilder('sidewalk');
          if (greenConcave === 'nw') {
            swBuilder.addTopTriangle(x0, z0, x0, z0 + f, x0 + f, z0, swY, swUv);
            swBuilder.addSideWall(x0, z0 + f, x0 + f, z0, topY, swY, Math.SQRT1_2, Math.SQRT1_2, swUv);
          } else if (greenConcave === 'ne') {
            swBuilder.addTopTriangle(x1, z0, x1 - f, z0, x1, z0 + f, swY, swUv);
            swBuilder.addSideWall(x1 - f, z0, x1, z0 + f, topY, swY, -Math.SQRT1_2, Math.SQRT1_2, swUv);
          } else if (greenConcave === 'sw') {
            swBuilder.addTopTriangle(x0, z1, x0 + f, z1, x0, z1 - f, swY, swUv);
            swBuilder.addSideWall(x0 + f, z1, x0, z1 - f, topY, swY, Math.SQRT1_2, -Math.SQRT1_2, swUv);
          } else {
            swBuilder.addTopTriangle(x1, z1, x1, z1 - f, x1 - f, z1, swY, swUv);
            swBuilder.addSideWall(x1, z1 - f, x1 - f, z1, topY, swY, -Math.SQRT1_2, -Math.SQRT1_2, swUv);
          }
        }
      }

      // Add vertical side lips where this tile sits noticeably higher than its neighbor
      // (sidewalks, interior floor slabs, grass edges) and flush granite curbs on sidewalk-to-road seams
      if (topY > 0.0) {
        const lipNeighbors: Array<{
          dx: number;
          dy: number;
          x0: number;
          z0: number;
          x1: number;
          z1: number;
          nx: number;
          nz: number;
          cap: [number, number, number, number];
        }> = [
          { dx: 0, dy: -1, x0: x1, z0, x1: x0, z1: z0, nx: 0, nz: -1, cap: [x0, x1, z0, z0 + curbLipW] },
          { dx: 0, dy: 1, x0, z0: z1, x1, z1, nx: 0, nz: 1, cap: [x0, x1, z1 - curbLipW, z1] },
          { dx: -1, dy: 0, x0, z0, x1: x0, z1, nx: -1, nz: 0, cap: [x0, x0 + curbLipW, z0, z1] },
          { dx: 1, dy: 0, x0: x1, z0: z1, x1: x1, z1: z0, nx: 1, nz: 0, cap: [x1 - curbLipW, x1, z0, z1] },
        ];
        for (const nb of lipNeighbors) {
          const nlx = lx + nb.dx;
          const nly = ly + nb.dy;
          let neighborRaw: TileKind;
          let neighborY: number;
          if (nlx >= 0 && nlx < CHUNK_SIZE && nly >= 0 && nly < CHUNK_SIZE) {
            neighborRaw = rawKinds[nly * CHUNK_SIZE + nlx]!;
            neighborY = tileYs[nly * CHUNK_SIZE + nlx]!;
          } else {
            neighborRaw = sampleRawWorld(tx + nb.dx, ty + nb.dy);
            neighborY =
              neighborRaw === 'road'
                ? 0.008
                : neighborRaw === 'bridge'
                  ? -0.45
                  : neighborRaw === 'water'
                    ? -0.44
                    : neighborRaw === 'building'
                      ? 0.06
                      : (TILE_TOP_Y[neighborRaw] ?? 0.06);
          }
          if (topY - neighborY > 0.03) {
            // Skip harsh grass vertical edges facing submerged road corridors so highway shoulders blend smoothly
            if ((kind === 'grass' || kind === 'park' || kind === 'forest') && neighborY < 0.0) {
              continue;
            }
            if (kind === 'sidewalk' && neighborRaw === 'road') {
              const rc = getRoadConcaveCorner(tx + nb.dx, ty + nb.dy);
              let sx0 = nb.x0;
              let sz0 = nb.z0;
              let sx1 = nb.x1;
              let sz1 = nb.z1;
              let cx0 = nb.cap[0];
              let cx1 = nb.cap[1];
              let cz0 = nb.cap[2];
              let cz1 = nb.cap[3];
              let trimmedStart = false;
              let trimmedEnd = false;
              if (nb.dy === -1) {
                if (rc === 'sw') {
                  sx1 += cornerLeg;
                  cx0 += cornerLeg;
                  trimmedStart = true;
                }
                if (rc === 'se') {
                  sx0 -= cornerLeg;
                  cx1 -= cornerLeg;
                  trimmedEnd = true;
                }
                if (!trimmedStart && sampleRawWorld(tx - 1, ty) === 'road') cx0 += curbLipW;
                if (!trimmedEnd && sampleRawWorld(tx + 1, ty) === 'road') cx1 -= curbLipW;
              } else if (nb.dy === 1) {
                if (rc === 'nw') {
                  sx0 += cornerLeg;
                  cx0 += cornerLeg;
                  trimmedStart = true;
                }
                if (rc === 'ne') {
                  sx1 -= cornerLeg;
                  cx1 -= cornerLeg;
                  trimmedEnd = true;
                }
                if (!trimmedStart && sampleRawWorld(tx - 1, ty) === 'road') cx0 += curbLipW;
                if (!trimmedEnd && sampleRawWorld(tx + 1, ty) === 'road') cx1 -= curbLipW;
              } else if (nb.dx === -1) {
                if (rc === 'ne') {
                  sz0 += cornerLeg;
                  cz0 += cornerLeg;
                  trimmedStart = true;
                }
                if (rc === 'se') {
                  sz1 -= cornerLeg;
                  cz1 -= cornerLeg;
                  trimmedEnd = true;
                }
                if (!trimmedStart && sampleRawWorld(tx, ty - 1) === 'road') cz0 += curbLipW;
                if (!trimmedEnd && sampleRawWorld(tx, ty + 1) === 'road') cz1 -= curbLipW;
              } else if (nb.dx === 1) {
                if (rc === 'nw') {
                  sz1 += cornerLeg;
                  cz0 += cornerLeg;
                  trimmedStart = true;
                }
                if (rc === 'sw') {
                  sz0 -= cornerLeg;
                  cz1 -= cornerLeg;
                  trimmedEnd = true;
                }
                if (!trimmedStart && sampleRawWorld(tx, ty - 1) === 'road') cz0 += curbLipW;
                if (!trimmedEnd && sampleRawWorld(tx, ty + 1) === 'road') cz1 -= curbLipW;
              }
              if (Math.hypot(sx1 - sx0, sz1 - sz0) > 0.02) {
                curbBuilder.addSideWall(
                  sx0,
                  sz0,
                  sx1,
                  sz1,
                  Math.max(-0.08, neighborY),
                  topY,
                  nb.nx,
                  nb.nz,
                  swUv,
                );
              }
              if (cx1 > cx0 && cz1 > cz0) {
                curbBuilder.addTopRect(cx0, cx1, cz0, cz1, curbCapY, swUv);
              }
            } else if (kind === 'sidewalk' && isGreenKind(neighborRaw)) {
              const gRc = getGreenConcaveCorner(tx + nb.dx, ty + nb.dy);
              let sx0 = nb.x0;
              let sz0 = nb.z0;
              let sx1 = nb.x1;
              let sz1 = nb.z1;
              if (nb.dy === -1) {
                if (gRc === 'sw') sx1 += greenFilletLeg;
                if (gRc === 'se') sx0 -= greenFilletLeg;
              } else if (nb.dy === 1) {
                if (gRc === 'nw') sx0 += greenFilletLeg;
                if (gRc === 'ne') sx1 -= greenFilletLeg;
              } else if (nb.dx === -1) {
                if (gRc === 'ne') sz0 += greenFilletLeg;
                if (gRc === 'se') sz1 -= greenFilletLeg;
              } else if (nb.dx === 1) {
                if (gRc === 'nw') sz1 += greenFilletLeg;
                if (gRc === 'sw') sz0 -= greenFilletLeg;
              }
              if (Math.hypot(sx1 - sx0, sz1 - sz0) > 0.02) {
                b.addSideWall(sx0, sz0, sx1, sz1, Math.max(-0.08, neighborY), topY, nb.nx, nb.nz, uvScale);
              }
            } else {
              b.addSideWall(
                nb.x0,
                nb.z0,
                nb.x1,
                nb.z1,
                Math.max(-0.08, neighborY),
                topY,
                nb.nx,
                nb.nz,
                uvScale,
              );
            }
          }
        }
      }
    }
  }

  for (const [kind, builder] of builders.entries()) {
    const geo = builder.build();
    if (!geo) continue;
    const mat = pickMaterial(kind, lib);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    group.add(mesh);
  }

  const curbGeo = curbBuilder.build();
  if (curbGeo) {
    const wLib = lib as Partial<WorldMaterialLibrary3D>;
    const curbMesh = new THREE.Mesh(curbGeo, wLib.curb ?? lib.sidewalk);
    curbMesh.receiveShadow = true;
    curbMesh.castShadow = false;
    group.add(curbMesh);
  }

  return { group, disposables: [] };
}

function ridgeNoise(t: number, seed: number): number {
  const a = Math.sin(t * 3.0 + seed * 1.3) * 0.4;
  const b = Math.sin(t * 7.0 - seed * 2.1) * 0.28;
  const c = Math.cos(t * 13.0 + seed * 0.7) * 0.18;
  const d = Math.sin(t * 23.0 + seed * 3.4) * 0.14;
  return Math.max(0, 0.52 + a + b + c + d);
}

function ridgeFbm2D(ang: number, t: number, seed: number): number {
  const a = Math.sin(ang * 5.0 + t * 4.3 + seed * 1.7) * 0.42;
  const b = Math.sin(ang * 11.0 - t * 7.1 + seed * 3.1) * 0.28;
  const c = Math.cos(ang * 19.0 + t * 11.7 - seed * 1.2) * 0.18;
  const d = Math.sin(ang * 31.0 - t * 15.2 + seed * 4.4) * 0.12;
  return a + b + c + d;
}

/**
 * Builds a continuous 7-row terraced FBM terrain ridge ring cleanly outside [0, worldSpan] x [0, worldSpan]
 * with slope-normal rock/granite outcrop vertex coloring while preserving Porto Sol's coastal bay opening.
 */
function samplePointInTriangleXZ(
  px: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
): number | null {
  const v0x = cx - ax;
  const v0z = cz - az;
  const v1x = bx - ax;
  const v1z = bz - az;
  const v2x = px - ax;
  const v2z = pz - az;

  const dot00 = v0x * v0x + v0z * v0z;
  const dot01 = v0x * v1x + v0z * v1z;
  const dot02 = v0x * v2x + v0z * v2z;
  const dot11 = v1x * v1x + v1z * v1z;
  const dot12 = v1x * v2x + v1z * v2z;
  const denom = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(denom) < 1e-8) return null;

  const inv = 1 / denom;
  const u = (dot11 * dot02 - dot01 * dot12) * inv;
  const v = (dot00 * dot12 - dot01 * dot02) * inv;
  const eps = -1e-4;
  if (u >= eps && v >= eps && u + v <= 1 - eps) {
    return ay + u * (cy - ay) + v * (by - ay);
  }
  return null;
}

/**
 * Queries the exact interpolated surface Y on a BufferGeometry ridge mesh at (wx, wz).
 * Used both to seat foothill trees flush on displaced slopes and in regression tests.
 */
export function sampleRidgeMeshY(
  mesh: THREE.Mesh,
  wx: number,
  wz: number,
): number | null {
  const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  const idx = mesh.geometry.getIndex();
  if (!pos || !idx) return null;
  for (let t = 0; t < idx.count; t += 3) {
    const i0 = idx.getX(t);
    const i1 = idx.getX(t + 1);
    const i2 = idx.getX(t + 2);
    const y = samplePointInTriangleXZ(
      wx,
      wz,
      pos.getX(i0),
      pos.getY(i0),
      pos.getZ(i0),
      pos.getX(i1),
      pos.getY(i1),
      pos.getZ(i1),
      pos.getX(i2),
      pos.getY(i2),
      pos.getZ(i2),
    );
    if (y !== null) return y;
  }
  return null;
}

function buildMountainRidgeRing(params: {
  worldSpan: number;
  innerOffset: number;
  outerOffset: number;
  peakHeight: number;
  baseColor: THREE.Color;
  midColor: THREE.Color;
  peakColor: THREE.Color;
  seed: number;
  segments?: number;
  name?: string;
  bayMask?: (worldX: number, worldZ: number) => number;
  collectFoothillTrees?: FoothillTreePlacement[];
}): THREE.Mesh {
  const {
    worldSpan,
    innerOffset,
    outerOffset,
    peakHeight,
    baseColor,
    midColor,
    peakColor,
    seed,
    segments = 96,
    name,
    bayMask,
    collectFoothillTrees,
  } = params;
  const half = worldSpan * 0.5;
  const cx = half;
  const cz = half;
  const power = 4.2; // superellipse hugging the square playable map cleanly!
  // 11 terraced cross-section rows: valley foot -> dual foothill benches -> cliff shoulders -> sharp ridged crest -> lee slopes -> outer base
  const rowTs: ReadonlyArray<number> = [
    0.0, 0.10, 0.20, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.90, 1.0,
  ];
  const rowProf: ReadonlyArray<number> = [
    0.0, 0.14, 0.32, 0.54, 0.78, 1.0, 0.80, 0.56, 0.34, 0.15, 0.0,
  ];
  const cols = rowTs.length;

  const positions: number[] = [];
  const colors: number[] = [];
  const rockMixArr: number[] = [];
  const hFracArr: number[] = [];
  const strataArr: number[] = [];
  const indices: number[] = [];
  const treeCandidates: Array<{
    i: number;
    r: number;
    fx: number;
    fz: number;
    hash: number;
    isPine: boolean;
  }> = [];
  const tmpColor = new THREE.Color();
  const graniteColor = new THREE.Color(0x4c4a46);
  const sandstoneColor = new THREE.Color(0x635748);

  const pointOnSquircle = (angle: number, expand: number): [number, number] => {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const denom = Math.pow(Math.pow(Math.abs(ca), power) + Math.pow(Math.abs(sa), power), 1 / power) || 1;
    const rBase = (half + expand) / denom;
    return [cx + ca * rBase, cz + sa * rBase];
  };

  for (let i = 0; i <= segments; i += 1) {
    const u = i / segments;
    const ang = u * Math.PI * 2;
    const hN = ridgeNoise(ang, seed);
    const wN = Math.sin(ang * 5.0 + seed) * 14;
    const rawCrestY = Math.max(5, peakHeight * (0.38 + hN * 0.85));
    const [midX, midZ] = pointOnSquircle(ang, innerOffset + (outerOffset - innerOffset) * 0.5);
    const mask = bayMask ? bayMask(midX, midZ) : 1.0;

    for (let r = 0; r < cols; r += 1) {
      const t = rowTs[r]!;
      const prof = rowProf[r]!;
      const off =
        innerOffset +
        t * (outerOffset + Math.abs(wN) * 0.7 - innerOffset) +
        (r > 0 && r < cols - 1 ? wN * 0.35 * Math.sin(t * Math.PI) : 0);
      const [px, pz] = pointOnSquircle(ang, off);
      const localMask = bayMask ? Math.min(mask, bayMask(px, pz)) : 1.0;
      const fbm = r === 0 || r === cols - 1 ? 0 : ridgeFbm2D(ang, t, seed);
      // Inverted ridged multifractal crests give crisp geological skyline teeth instead of smooth wedges
      const ridged = 1 - Math.abs(Math.max(-1, Math.min(1, fbm)) * 1.45);
      const sharpCrest = ridged > 0 ? ridged * ridged : 0;
      const isCrestZone = r >= 3 && r <= 7;
      const terraced = prof + Math.sin(prof * Math.PI * 3.0) * 0.04;
      const rawHeadlandArc =
        localMask > 0.02 && localMask < 0.82
          ? Math.sin(((localMask - 0.02) / 0.80) * Math.PI)
          : 0;
      const strataMod = 0.5 + 0.5 * Math.sin((prof * 18.0) + fbm * 2.6 + rawHeadlandArc * 1.4);
      const headlandCrag =
        rawHeadlandArc > 0
          ? ridgeFbm2D(ang * 2.4, t * 2.0, seed + 7) * 0.24 + (strataMod - 0.5) * 0.08 * rawHeadlandArc
          : 0;
      const cragLift = (isCrestZone ? (sharpCrest - 0.32) * 0.16 : fbm * 0.14) + headlandCrag;
      const localH = Math.max(0, rawCrestY * Math.max(0, terraced + cragLift));
      const rawY = r === 0 || r === cols - 1 ? -1.0 : -1.0 + localH;
      // Softer 0.82 exponent gives organic rising ridges flanking the bay instead of bulbous humps
      const cliffMask = localMask <= 0.001 ? 0 : Math.pow(localMask, 0.82);
      const py = localMask <= 0.001 ? -2.3 : -2.3 + (rawY + 2.3) * cliffMask;

      positions.push(px, py, pz);
      const headlandMix =
        localMask > 0.02 && localMask < 0.78 ? Math.sin(((localMask - 0.02) / 0.76) * Math.PI) * 0.85 : 0;
      rockMixArr.push(headlandMix);
      hFracArr.push(Math.min(1, Math.max(0, localH / Math.max(1, peakHeight))));
      strataArr.push(0.5 + 0.5 * Math.sin(py * 0.31 + fbm * 2.6 + headlandMix * 1.2));

      // Placeholder — updated after computeVertexNormals() using true slope angle!
      colors.push(baseColor.r, baseColor.g, baseColor.b);

      // Queue candidate trees on lower foothill benches (final Y will be sampled directly on built triangles!)
      if (collectFoothillTrees && (r === 2 || r === 3) && i < segments && mask > 0.85) {
        const hash = Math.abs(Math.imul(i * 13 + r * 37, 2654435761)) % 100;
        if ((r === 2 && hash < 78) || (r === 3 && hash < 58)) {
          const fx = px + (hash - 50) * 0.09;
          const fz = pz + ((hash * 7) % 100 - 50) * 0.09;
          if (
            !shouldSkipBayTree(fx, fz) &&
            !isInsideWestHighwayCorridor(fx, fz) &&
            (!bayMask || bayMask(fx, fz) > 0.85)
          ) {
            treeCandidates.push({
              i,
              r,
              fx,
              fz,
              hash,
              isPine: hash % 3 !== 0,
            });
          }
        }
      }
    }

    if (i < segments) {
      for (let r = 0; r < cols - 1; r += 1) {
        const a0 = i * cols + r;
        const a1 = a0 + 1;
        const b0 = a0 + cols;
        const b1 = b0 + 1;
        indices.push(a0, b0, b1, a0, b1, a1);
      }
    }
  }

  // Seat every foothill tree using exact barycentric triangle interpolation at its FINAL jittered (fx, fz)!
  if (collectFoothillTrees && treeCandidates.length > 0) {
    const getPos = (vi: number): [number, number, number] => [
      positions[vi * 3]!,
      positions[vi * 3 + 1]!,
      positions[vi * 3 + 2]!,
    ];
    for (const tc of treeCandidates) {
      let exactY: number | null = null;
      for (let di = -2; di <= 2 && exactY === null; di += 1) {
        const ii = (tc.i + di + segments) % segments;
        for (let dr = -2; dr <= 2 && exactY === null; dr += 1) {
          const rr = tc.r + dr;
          if (rr < 0 || rr >= cols - 1) continue;
          const a0 = ii * cols + rr;
          const a1 = a0 + 1;
          const b0 = a0 + cols;
          const b1 = b0 + 1;
          const [ax0, ay0, az0] = getPos(a0);
          const [ax1, ay1, az1] = getPos(a1);
          const [bx0, by0, bz0] = getPos(b0);
          const [bx1, by1, bz1] = getPos(b1);
          exactY =
            samplePointInTriangleXZ(tc.fx, tc.fz, ax0, ay0, az0, bx0, by0, bz0, bx1, by1, bz1) ??
            samplePointInTriangleXZ(tc.fx, tc.fz, ax0, ay0, az0, bx1, by1, bz1, ax1, ay1, az1);
        }
      }
      if (exactY === null || exactY < -0.5) continue;
      // Embed trunk base slightly below the displaced slope (-0.28m) so zero roots ever hover!
      collectFoothillTrees.push({
        x: tc.fx,
        y: exactY - 0.28,
        z: tc.fz,
        yaw: (tc.hash / 100) * Math.PI * 2,
        scale: 1.9 + (tc.hash % 15) * 0.14,
        isPine: tc.isPine,
        color: pickFloraColor(tc.isPine ? 'pine_tree' : 'oak_tree', Math.round(tc.fx), Math.round(tc.fz)),
      });
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Slope-normal rock/granite outcrop coloring + geological height strata bands
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const outcropColor = new THREE.Color();
  for (let v = 0; v < nrm.count; v += 1) {
    const ny = Math.abs(nrm.getY(v));
    const slope = Math.max(0, Math.min(1, (1 - ny - 0.14) / 0.34));
    const hFrac = hFracArr[v]!;
    const strata = strataArr[v]!;
    const headlandMix = rockMixArr[v]!;

    tmpColor.copy(baseColor).lerp(midColor, Math.min(1, hFrac * 1.45));
    if (hFrac > 0.55) {
      tmpColor.lerp(peakColor, Math.min(1, (hFrac - 0.55) / 0.45));
    }
    const rockFactor = Math.min(0.95, slope * 0.92 + headlandMix);
    outcropColor.copy(graniteColor).lerp(sandstoneColor, strata * 0.52);
    if (headlandMix > 0) {
      outcropColor.multiplyScalar(1 - headlandMix * 0.16);
    }
    tmpColor.lerp(outcropColor, rockFactor);
    // Subtle pine shadow depth in lower concave gullies for aerial depth contrast
    if (hFrac < 0.42 && slope < 0.28) {
      tmpColor.multiplyScalar(0.88 + (hFrac / 0.42) * 0.12);
    }

    colors[v * 3] = tmpColor.r;
    colors[v * 3 + 1] = tmpColor.g;
    colors[v * 3 + 2] = tmpColor.b;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  if (name) mesh.name = name;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/**
 * Builds the carved eastern valley skirt ribbon so everything east of Porto Sol's curved shoreline
 * drops cleanly beneath the ocean surface (`y = -0.22m`) without ever burying coastal water.
 */
export function buildEasternCarvedSkirtGeometry(
  xStart: number,
  xMax: number,
  zMin: number,
  zMax: number,
  zSegs = 160,
): THREE.BufferGeometry {
  const cols = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const uvScale = 0.1;

  for (let iz = 0; iz <= zSegs; iz += 1) {
    const z = zMin + (iz / zSegs) * (zMax - zMin);
    const inOceanSpan = z >= OCEAN_MIN_Z + 12 && z <= OCEAN_MAX_Z - 12;
    const { landEndX, isEstuary } = buildValleyEastSkirtBounds(z);
    // Keep grass at -0.09 inland, drop deeply to -2.6m east of shoreline across ocean Z window
    const xs: ReadonlyArray<[number, number]> = inOceanSpan
      ? isEstuary
        ? [
            [xStart, -0.62],
            [Math.max(xStart + 0.5, landEndX - 4.0), -0.95],
            [Math.max(xStart + 1.5, landEndX + 4.0), -2.6],
            [xMax, -2.6],
          ]
        : [
            [xStart, -0.09],
            [Math.max(xStart + 0.5, landEndX - 8.5), -0.09],
            [Math.max(xStart + 1.5, landEndX + 1.5), -2.6],
            [xMax, -2.6],
          ]
      : [
          [xStart, -0.09],
          [xStart + (xMax - xStart) * 0.33, -0.09],
          [xStart + (xMax - xStart) * 0.66, -0.09],
          [xMax, -0.09],
        ];

    for (let ix = 0; ix < cols; ix += 1) {
      const [wx, wy] = xs[ix]!;
      positions.push(wx, wy, z);
      uvs.push(wx * uvScale, z * uvScale);
    }
  }

  for (let iz = 0; iz < zSegs; iz += 1) {
    for (let ix = 0; ix < cols - 1; ix += 1) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, d, a, d, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  const uvAttr = new THREE.Float32BufferAttribute(uvs, 2);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', uvAttr);
  geo.setAttribute('uv1', uvAttr.clone());
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the continuous valley floor skirt (carved east of Porto Sol's coastline for the ocean),
 * 3 layered forested hill/mountain ridge rings opening cleanly across the eastern bay,
 * and a dense distant perimeter tree-line skirt.
 */
export function buildHorizonValley3D(lib: MaterialLibrary3D): THREE.Group {
  const group = new THREE.Group();
  const worldSpan = WORLD_SIZE_TILES * TILE_WORLD_SIZE;
  const center = worldSpan * 0.5;
  const wLib = lib as Partial<WorldMaterialLibrary3D>;

  // Main inland valley skirt spanning west edge right up to x = 566.0m (strictly inside Porto Sol coastline)
  const skirtSpan = worldSpan + 1400;
  const xMin = center - skirtSpan * 0.5;
  const xMax = center + skirtSpan * 0.5;
  const zMin = center - skirtSpan * 0.5;
  const zMax = center + skirtSpan * 0.5;
  const splitX = 566.0;
  const westWidth = splitX - xMin;
  const groundGeo = new THREE.PlaneGeometry(westWidth, skirtSpan);
  groundGeo.rotateX(-Math.PI / 2);
  const uv = groundGeo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(i, uv.getX(i) * (westWidth / 10), uv.getY(i) * (skirtSpan / 10));
  }
  groundGeo.setAttribute('uv1', uv.clone());
  const ground = new THREE.Mesh(groundGeo, lib.grass);
  ground.name = 'HorizonInlandSkirt';
  ground.position.set(xMin + westWidth * 0.5, -0.09, center);
  ground.receiveShadow = true;
  group.add(ground);

  // Eastern carved valley skirt plunging beneath the ocean floor (-2.6m) east of coastLineX(z)
  const eastSkirtGeo = buildEasternCarvedSkirtGeometry(splitX, xMax, zMin, zMax);
  const eastSkirt = new THREE.Mesh(eastSkirtGeo, lib.grass);
  eastSkirt.name = 'HorizonEastSkirt';
  eastSkirt.receiveShadow = true;
  group.add(eastSkirt);

  // Inner rolling forested foothills (frames horizon gently without walling off sunset sky; opens across Porto Sol bay)
  const foothillTrees: FoothillTreePlacement[] = [];
  const innerRidge = buildMountainRidgeRing({
    worldSpan,
    innerOffset: 118,
    outerOffset: 245,
    peakHeight: 22,
    baseColor: new THREE.Color(0x4b743f),
    midColor: new THREE.Color(0x456b46),
    peakColor: new THREE.Color(0x587c54),
    seed: 1.7,
    name: 'InnerFoothillRidge',
    bayMask: coastalBayMask,
    collectFoothillTrees: foothillTrees,
  });
  group.add(innerRidge);

  // Mid alpine pine ridges
  group.add(
    buildMountainRidgeRing({
      worldSpan,
      innerOffset: 225,
      outerOffset: 365,
      peakHeight: 48,
      baseColor: new THREE.Color(0x3f6048),
      midColor: new THREE.Color(0x4d6b5b),
      peakColor: new THREE.Color(0x698276),
      seed: 4.3,
      name: 'MidAlpineRidge',
      bayMask: coastalBayMask,
    }),
  );

  // Far atmospheric mountain range silhouette (stays cleanly inside camera.far = 1200)
  group.add(
    buildMountainRidgeRing({
      worldSpan,
      innerOffset: 340,
      outerOffset: 520,
      peakHeight: 96,
      baseColor: new THREE.Color(0x50696e),
      midColor: new THREE.Color(0x68808a),
      peakColor: new THREE.Color(0x7d92a2),
      seed: 8.9,
      segments: 128,
      name: 'FarMountainRidge',
      bayMask: coastalBayMask,
    }),
  );

  // Expose metadata for deterministic geometry regression tests
  group.userData.foothillTrees = foothillTrees;
  group.userData.innerRidgeMesh = innerRidge;

  const shouldSkipPerimeterTree = (wx: number, wz: number): boolean =>
    shouldSkipBayTree(wx, wz) || isInsideWestHighwayCorridor(wx, wz);

  // Dense organic tree-line skirt bridging playable world edge to foothills + pine/oak hillside clusters (skipping ocean bay & west highway!)
  if (wLib.foliageOpaque && wLib.barkOak) {
    const distantTrees = buildDistantTreeLine3D(wLib as WorldMaterialLibrary3D, shouldSkipPerimeterTree);
    distantTrees.name = 'HorizonDistantTrees';
    group.add(distantTrees);
    const foothillTreeGroup = buildFoothillTreeClusters3D(
      wLib as WorldMaterialLibrary3D,
      foothillTrees,
      shouldSkipPerimeterTree,
    );
    foothillTreeGroup.name = 'HorizonFoothillTrees';
    group.add(foothillTreeGroup);
  }

  return group;
}
