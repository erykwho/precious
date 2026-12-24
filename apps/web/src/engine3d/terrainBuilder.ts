import * as THREE from 'three';
import {
  CHUNK_SIZE,
  Chunk,
  TileKind,
  WORLD_SIZE_TILES,
  getFixedWorld,
} from '@precious/core';
import type { MaterialLibrary3D } from './proceduralTextures';
import { buildDistantTreeLine3D } from './treeBuilder3d';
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

      if (raw === 'bridge') {
        // Bridge deck & piers are built smoothly by roadRibbonBuilder3d; add riverbed beneath
        tileKinds[idx] = 'water';
        tileYs[idx] = -0.45;
      } else if (raw === 'water') {
        // Submerged gravel bed beneath the smooth river water ribbon
        tileKinds[idx] = 'water';
        tileYs[idx] = -0.44;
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
        if (nearSidewalk) {
          tileKinds[idx] = 'road';
          tileYs[idx] = 0.008;
        } else {
          tileKinds[idx] = 'grass';
          tileYs[idx] = -0.04;
        }
      } else if (raw === 'building') {
        tileKinds[idx] = 'grass';
        tileYs[idx] = 0.06;
      } else {
        tileKinds[idx] = raw;
        tileYs[idx] = TILE_TOP_Y[raw] ?? 0.06;
      }
    }
  }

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

      b.addTopQuad(cx, cz, half, topY, uvScale);

      // Add vertical side lips where this tile sits noticeably higher than its neighbor
      // (sidewalks, interior floor slabs, grass edges) and flush granite curbs on sidewalk-to-road seams
      if (topY > 0.0) {
        const x0 = cx - half;
        const x1 = cx + half;
        const z0 = cz - half;
        const z1 = cz + half;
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
              curbBuilder.addSideWall(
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
              let cx0 = nb.cap[0];
              let cx1 = nb.cap[1];
              const cz0 = nb.cap[2];
              const cz1 = nb.cap[3];
              if (nb.dy !== 0) {
                if (sampleRawWorld(tx - 1, ty) === 'road') cx0 += curbLipW;
                if (sampleRawWorld(tx + 1, ty) === 'road') cx1 -= curbLipW;
              }
              if (cx1 > cx0 && cz1 > cz0) {
                curbBuilder.addTopRect(cx0, cx1, cz0, cz1, curbCapY, uvScale);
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

/**
 * Builds a continuous rounded-rectangle terrain ridge ring cleanly outside [0, worldSpan] x [0, worldSpan]
 * so forested hills & mountain silhouettes frame every city cleanly inside camera.far without intruding
 * on playable tiles.
 */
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
    segments = 128,
  } = params;
  const half = worldSpan * 0.5;
  const cx = half;
  const cz = half;
  const power = 4.2; // superellipse hugging the square playable map cleanly!

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const tmpColor = new THREE.Color();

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
    const midOff = innerOffset + (outerOffset - innerOffset) * 0.45 + wN * 0.4;
    const crestY = Math.max(4, peakHeight * (0.35 + hN * 0.85));

    const [ix, iz] = pointOnSquircle(ang, innerOffset);
    const [mx, mz] = pointOnSquircle(ang, midOff);
    const [ox, oz] = pointOnSquircle(ang, outerOffset + Math.abs(wN));

    // Inner base (y = -1)
    positions.push(ix, -1.0, iz);
    colors.push(baseColor.r, baseColor.g, baseColor.b);

    // Ridge crest (elevated)
    positions.push(mx, crestY, mz);
    tmpColor.copy(midColor).lerp(peakColor, Math.min(1, Math.max(0, (crestY / peakHeight - 0.35) * 1.15)));
    colors.push(tmpColor.r, tmpColor.g, tmpColor.b);

    // Outer base (y = -1)
    positions.push(ox, -1.0, oz);
    colors.push(baseColor.r * 0.9, baseColor.g * 0.92, baseColor.b * 0.96);

    if (i < segments) {
      const a0 = i * 3;
      const a1 = a0 + 1;
      const a2 = a0 + 2;
      const b0 = a0 + 3;
      const b1 = a0 + 4;
      const b2 = a0 + 5;
      // Inner slope facing inward toward playable world
      indices.push(a0, b0, b1, a0, b1, a1);
      // Outer slope facing outward
      indices.push(a1, b1, b2, a1, b2, a2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/**
 * Builds the continuous valley floor skirt, 3 layered forested hill/mountain ridge rings
 * wrapping closely outside the 288x288 map, and a dense distant perimeter tree-line skirt.
 */
export function buildHorizonValley3D(lib: MaterialLibrary3D): THREE.Group {
  const group = new THREE.Group();
  const worldSpan = WORLD_SIZE_TILES * TILE_WORLD_SIZE;
  const center = worldSpan * 0.5;
  const wLib = lib as Partial<WorldMaterialLibrary3D>;

  // Vast world-UV seamless valley skirt
  const skirtSpan = worldSpan + 1400;
  const groundGeo = new THREE.PlaneGeometry(skirtSpan, skirtSpan);
  groundGeo.rotateX(-Math.PI / 2);
  const uv = groundGeo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(i, uv.getX(i) * (skirtSpan / 10), uv.getY(i) * (skirtSpan / 10));
  }
  groundGeo.setAttribute('uv1', uv.clone());
  const ground = new THREE.Mesh(groundGeo, lib.grass);
  ground.position.set(center, -0.09, center);
  ground.receiveShadow = true;
  group.add(ground);

  // Inner rolling forested foothills (frames horizon in 3P/1P/Chase Cam without looming over town borders in Iso)
  group.add(
    buildMountainRidgeRing({
      worldSpan,
      innerOffset: 92,
      outerOffset: 205,
      peakHeight: 38,
      baseColor: new THREE.Color(0x4b743f),
      midColor: new THREE.Color(0x456b46),
      peakColor: new THREE.Color(0x587c54),
      seed: 1.7,
    }),
  );

  // Mid alpine pine ridges
  group.add(
    buildMountainRidgeRing({
      worldSpan,
      innerOffset: 195,
      outerOffset: 335,
      peakHeight: 78,
      baseColor: new THREE.Color(0x3f6048),
      midColor: new THREE.Color(0x4d6b5b),
      peakColor: new THREE.Color(0x698276),
      seed: 4.3,
    }),
  );

  // Far atmospheric mountain range silhouette (stays cleanly inside camera.far = 1200)
  group.add(
    buildMountainRidgeRing({
      worldSpan,
      innerOffset: 315,
      outerOffset: 495,
      peakHeight: 138,
      baseColor: new THREE.Color(0x50696e),
      midColor: new THREE.Color(0x68808a),
      peakColor: new THREE.Color(0x96a8b4),
      seed: 8.9,
    }),
  );

  // Dense organic tree-line skirt bridging playable world edge to foothills
  if (wLib.foliageOpaque && wLib.barkOak) {
    group.add(buildDistantTreeLine3D(wLib as WorldMaterialLibrary3D));
  }

  return group;
}
