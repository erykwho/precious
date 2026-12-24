import * as THREE from 'three';
import {
  BuildingFootprint,
  Chunk,
  EdgeKind,
  FurnitureProp,
  edgeKey,
  getFixedWorld,
  isResidentialBuildingKind,
} from '@precious/core';
import { buildFurnitureMesh3D } from './furnitureBuilder3d';
import { MaterialGeometryBatcher, composeBoxMatrix } from './geometryBatch';
import type { FacadeKind, RoofMaterialKind, WorldMaterialLibrary3D } from './worldMaterials';
import { TILE_WORLD_SIZE } from './worldCoords';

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

const FLOOR_Y = 0.17;
export const WALL_THICK = 0.18;
export const PORCH_DEPTH = 1.15;
export const PORCH_ROOF_DEPTH = PORCH_DEPTH + 0.16;
export const PORCH_ROOF_TILT = 0.22;
export const PORCH_ROOF_THICKNESS = 0.14;
export const DOOR_WIDTH = 1.08;
export const DOOR_SIDE_WIDTH = (TILE_WORLD_SIZE - DOOR_WIDTH) * 0.5 - 0.02;
export const DOOR_PIER_SHIFT = DOOR_WIDTH * 0.5 + 0.02 + DOOR_SIDE_WIDTH * 0.5;
export const DOOR_JAMB_INNER_X = DOOR_WIDTH * 0.5 + 0.02 - 0.045;

export function computePorchRoofCenterZ(maxZ: number): number {
  return maxZ + WALL_THICK * 0.5 + PORCH_ROOF_DEPTH * 0.5 * Math.cos(PORCH_ROOF_TILT) + 0.025;
}

export function computePorchRoofBackBottomZ(maxZ: number): number {
  return (
    computePorchRoofCenterZ(maxZ) -
    PORCH_ROOF_DEPTH * 0.5 * Math.cos(PORCH_ROOF_TILT) -
    PORCH_ROOF_THICKNESS * 0.5 * Math.sin(PORCH_ROOF_TILT)
  );
}

interface CanopyRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

let cachedCanopyRects: CanopyRect[] | null = null;
function getExteriorCanopyRects(): CanopyRect[] {
  if (!cachedCanopyRects) {
    cachedCanopyRects = [];
    const fixed = getFixedWorld();
    for (const fp of fixed.buildings) {
      const minX = (fp.minTx - 0.5) * TILE_WORLD_SIZE;
      const maxX = (fp.maxTx + 0.5) * TILE_WORLD_SIZE;
      const maxZ = (fp.maxTy + 0.5) * TILE_WORLD_SIZE;
      const widthM = maxX - minX;
      const centerWorldX = (minX + maxX) * 0.5;
      const isRes = isResidentialBuildingKind(fp.kind);

      if (isRes) {
        if (fp.kind === 'player_home' || fp.exterior?.hasPorch) {
          const doorX = fp.doorTile.tx * TILE_WORLD_SIZE;
          cachedCanopyRects.push({
            minX: doorX - 1.3,
            maxX: doorX + 1.3,
            minZ: maxZ,
            maxZ: maxZ + 1.25,
          });
        }
      } else if (fp.exterior?.hasCanopy) {
        const canW = Math.max(widthM + 1.4, 9.2);
        const canD = 5.4;
        const canZ = maxZ + 3.4;
        cachedCanopyRects.push({
          minX: centerWorldX - canW * 0.5,
          maxX: centerWorldX + canW * 0.5,
          minZ: canZ - canD * 0.5,
          maxZ: canZ + canD * 0.5,
        });
      } else {
        const awningW = Math.min(widthM - 0.6, 5.2);
        cachedCanopyRects.push({
          minX: centerWorldX - awningW * 0.5,
          maxX: centerWorldX + awningW * 0.5,
          minZ: maxZ,
          maxZ: maxZ + 1.4,
        });
      }
    }
  }
  return cachedCanopyRects;
}

/**
 * Pure world-space helper returning true when a position stands underneath a residential
 * front porch overhang, commercial striped awning, or gas-station drive-through canopy.
 */
export function isUnderExteriorCanopy(worldX: number, worldZ: number): boolean {
  const rects = getExteriorCanopyRects();
  for (let i = 0; i < rects.length; i += 1) {
    const r = rects[i]!;
    if (worldX >= r.minX && worldX <= r.maxX && worldZ >= r.minZ && worldZ <= r.maxZ) {
      return true;
    }
  }
  return false;
}

let sharedSpillGeo: THREE.PlaneGeometry | null = null;
let sharedSpillTex: THREE.Texture | null = null;
function getWarmSpillAssets(): { geo: THREE.PlaneGeometry; tex: THREE.Texture } {
  if (!sharedSpillGeo) {
    sharedSpillGeo = new THREE.PlaneGeometry(1, 1);
    sharedSpillGeo.rotateX(-Math.PI / 2);
    sharedSpillGeo.userData.shared = true;
  }
  if (!sharedSpillTex) {
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
      g.addColorStop(0, 'rgba(255,214,138,0.95)');
      g.addColorStop(0.4, 'rgba(255,190,96,0.48)');
      g.addColorStop(0.75, 'rgba(255,165,70,0.14)');
      g.addColorStop(1, 'rgba(255,165,70,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.userData.shared = true;
      sharedSpillTex = t;
    } else {
      const dt = new THREE.DataTexture(new Uint8Array([255, 210, 130, 180]), 1, 1);
      dt.needsUpdate = true;
      dt.userData.shared = true;
      sharedSpillTex = dt;
    }
  }
  return { geo: sharedSpillGeo, tex: sharedSpillTex };
}

/** Disposes shared building spill plane geometry/texture (lazily recreated on next build). */
export function disposeBuildingSharedCaches(): void {
  if (sharedSpillGeo) {
    sharedSpillGeo.dispose();
    sharedSpillGeo = null;
  }
  if (sharedSpillTex) {
    sharedSpillTex.dispose();
    sharedSpillTex = null;
  }
}

let cachedFurnitureIndex: Map<string, FurnitureProp[]> | null = null;
function getFurnitureForBuilding(buildingId: string): FurnitureProp[] {
  if (!cachedFurnitureIndex) {
    cachedFurnitureIndex = new Map<string, FurnitureProp[]>();
    const fixed = getFixedWorld();
    for (const f of fixed.furniture) {
      let arr = cachedFurnitureIndex.get(f.buildingId);
      if (!arr) {
        arr = [];
        cachedFurnitureIndex.set(f.buildingId, arr);
      }
      arr.push(f);
    }
  }
  return cachedFurnitureIndex.get(buildingId) ?? [];
}

// World-space box UV generation lives in geometryBatch.ts (MaterialGeometryBatcher.appendBoxFaces).

/**
 * Builds an open-ended 4-slope hip roof (ZERO bottom cap penetrating interior ceiling!).
 * All triangle normals strictly face outward/upward for FrontSide rendering.
 */
function makeOpenHipRoofGeometry(widthM: number, depthM: number, heightM: number, uvScale = 0.36): THREE.BufferGeometry {
  const hw = widthM * 0.5;
  const hd = depthM * 0.5;
  const ridgeAlongX = widthM >= depthM;
  const ridgeHalf = ridgeAlongX ? Math.max(0.05, (widthM - depthM) * 0.48) : Math.max(0.05, (depthM - widthM) * 0.48);

  const pos: number[] = [];
  const uv: number[] = [];

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    uMode: 'x' | 'z',
  ) => {
    pos.push(...a, ...b, ...c);
    for (const p of [a, b, c]) {
      if (uMode === 'x') {
        uv.push(p[0] * uvScale, Math.hypot(p[1], p[2]) * uvScale);
      } else {
        uv.push(p[2] * uvScale, Math.hypot(p[1], p[0]) * uvScale);
      }
    }
  };

  const nw: [number, number, number] = [-hw, 0, -hd];
  const ne: [number, number, number] = [hw, 0, -hd];
  const se: [number, number, number] = [hw, 0, hd];
  const sw: [number, number, number] = [-hw, 0, hd];

  if (ridgeAlongX) {
    const rl: [number, number, number] = [-ridgeHalf, heightM, 0];
    const rr: [number, number, number] = [ridgeHalf, heightM, 0];
    // South (+Z)
    pushTri(sw, se, rr, 'x');
    pushTri(sw, rr, rl, 'x');
    // North (-Z)
    pushTri(ne, nw, rl, 'x');
    pushTri(ne, rl, rr, 'x');
    // East (+X)
    pushTri(se, ne, rr, 'z');
    // West (-X)
    pushTri(nw, sw, rl, 'z');
  } else {
    const rn: [number, number, number] = [0, heightM, -ridgeHalf];
    const rs: [number, number, number] = [0, heightM, ridgeHalf];
    // East (+X)
    pushTri(se, ne, rn, 'z');
    pushTri(se, rn, rs, 'z');
    // West (-X)
    pushTri(nw, sw, rs, 'z');
    pushTri(nw, rs, rn, 'z');
    // South (+Z)
    pushTri(sw, se, rs, 'x');
    // North (-Z)
    pushTri(ne, nw, rn, 'x');
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const uvArr = new THREE.Float32BufferAttribute(uv, 2);
  geo.setAttribute('uv', uvArr);
  geo.setAttribute('uv1', uvArr.clone());
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an open-ended pitched alpine gable roof + separate gable-end wall triangles.
 */
function makeOpenGableRoofGeometries(
  widthM: number,
  depthM: number,
  heightM: number,
  overhangX: number,
  overhangZ: number,
): { slopes: THREE.BufferGeometry; gables: THREE.BufferGeometry } {
  const hw = widthM * 0.5 + overhangX;
  const hd = depthM * 0.5 + overhangZ;
  const uvScale = 0.38;

  const sPos: number[] = [];
  const sUv: number[] = [];
  const pushSlopeTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    sPos.push(...a, ...b, ...c);
    for (const p of [a, b, c]) {
      sUv.push(p[0] * uvScale, Math.hypot(p[1], p[2]) * uvScale);
    }
  };
  const nw: [number, number, number] = [-hw, 0, -hd];
  const ne: [number, number, number] = [hw, 0, -hd];
  const se: [number, number, number] = [hw, 0, hd];
  const sw: [number, number, number] = [-hw, 0, hd];
  const rl: [number, number, number] = [-hw, heightM, 0];
  const rr: [number, number, number] = [hw, heightM, 0];

  // South (+Z) and North (-Z) pitched slopes
  pushSlopeTri(sw, se, rr);
  pushSlopeTri(sw, rr, rl);
  pushSlopeTri(ne, nw, rl);
  pushSlopeTri(ne, rl, rr);

  const slopes = new THREE.BufferGeometry();
  slopes.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
  const sUvAttr = new THREE.Float32BufferAttribute(sUv, 2);
  slopes.setAttribute('uv', sUvAttr);
  slopes.setAttribute('uv1', sUvAttr.clone());
  slopes.computeVertexNormals();

  // Solid gable-end triangular facades seated inside wall bounds
  const gw = widthM * 0.5 - 0.04;
  const gd = depthM * 0.5 - 0.04;
  const gh = heightM * ((gd) / hd);
  const gPos = [
    // East (+X)
    gw, 0, gd,   gw, 0, -gd,   gw, gh, 0,
    // West (-X)
    -gw, 0, -gd, -gw, 0, gd,   -gw, gh, 0,
  ];
  const gUv = [
    gd * 0.42, 0, -gd * 0.42, 0, 0, gh * 0.42,
    -gd * 0.42, 0, gd * 0.42, 0, 0, gh * 0.42,
  ];
  const gables = new THREE.BufferGeometry();
  gables.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
  const gUvAttr = new THREE.Float32BufferAttribute(gUv, 2);
  gables.setAttribute('uv', gUvAttr);
  gables.setAttribute('uv1', gUvAttr.clone());
  gables.computeVertexNormals();

  return { slopes, gables };
}

function resolveCityMaterials(fp: BuildingFootprint): {
  facadeKind: FacadeKind;
  facadeHex: number;
  roofKind: RoofMaterialKind;
  roofHex: number;
  wainscotKind: 'none' | 'brick' | 'alpine_stone' | 'stone';
  wainscotH: number;
  trimHex: number;
} {
  const city = fp.cityId ?? 'vila_aurora';
  const isRes = isResidentialBuildingKind(fp.kind);

  if (city === 'serra_verde') {
    return {
      facadeKind: fp.palette === 'brick' ? 'brick' : 'stucco',
      facadeHex: fp.style?.facadeColor ?? (isRes ? 0xebe3d3 : 0xdcd2be),
      roofKind: 'cedar',
      roofHex: fp.style?.roofColor ?? (isRes ? 0x5c4632 : 0x455346),
      wainscotKind: 'alpine_stone',
      wainscotH: 0.94,
      trimHex: 0x4b2f1c,
    };
  }
  if (city === 'porto_sol') {
    return {
      facadeKind: isRes
        ? fp.palette === 'brick'
          ? 'brick'
          : fp.palette === 'slate'
            ? 'coastal_slate'
            : 'clapboard'
        : 'coastal_slate',
      facadeHex: fp.style?.facadeColor ?? (isRes ? 0xc8d4df : 0xbac7d4),
      roofKind: 'shingle',
      roofHex: fp.style?.roofColor ?? 0x3b4858,
      wainscotKind: 'stone',
      wainscotH: 0.44,
      trimHex: 0xf1f5f9,
    };
  }
  // Vila Aurora — warm colonial garden town
  return {
    facadeKind: fp.palette === 'brick' ? 'brick' : fp.palette === 'slate' ? 'clapboard' : 'stucco',
    facadeHex: fp.style?.facadeColor ?? (fp.palette === 'brick' ? 0xd28b6f : 0xf0e3cf),
    roofKind: fp.palette === 'slate' ? 'shingle' : 'terracotta',
    roofHex: fp.style?.roofColor ?? (fp.palette === 'slate' ? 0x434f5e : 0xb85234),
    wainscotKind: 'brick',
    wainscotH: 0.36,
    trimHex: 0xf7f3eb,
  };
}

/**
 * Pure helper computing ceiling and roof bottom elevations for unit verification.
 */
export function computeBuildingRoofBounds(fp: BuildingFootprint): {
  wallH: number;
  ceilingY: number;
  roofMinY: number;
} {
  const wallH = isResidentialBuildingKind(fp.kind) ? 3.2 : 3.85;
  const ceilingY = FLOOR_Y + wallH - 0.015;
  const roofMinY = FLOOR_Y + wallH + 0.03;
  return { wallH, ceilingY, roofMinY };
}

/**
 * Collects all complete edge specs and tile ownership for a building directly from
 * getFixedWorld() so all 42 cross-chunk buildings render 100% of their walls, windows,
 * doors, and furniture regardless of chunk boundaries!
 */
export function resolveBuildingGeometryData(fp: BuildingFootprint): {
  occupiedCount: number;
  edges: Array<{
    tx: number;
    ty: number;
    side: 'north' | 'west';
    edge: EdgeKind;
    inA: boolean;
    inB: boolean;
    isInterior: boolean;
  }>;
  furniture: FurnitureProp[];
} {
  const fixed = getFixedWorld();
  const W = fixed.width;
  const H = fixed.height;

  const isInBuilding = (tx: number, ty: number): boolean => {
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return false;
    return fixed.buildingGrid[ty * W + tx]?.id === fp.id;
  };

  let occupiedCount = 0;
  for (let ty = fp.minTy; ty <= fp.maxTy; ty += 1) {
    for (let tx = fp.minTx; tx <= fp.maxTx; tx += 1) {
      if (isInBuilding(tx, ty)) occupiedCount += 1;
    }
  }

  const edges: Array<{
    tx: number;
    ty: number;
    side: 'north' | 'west';
    edge: EdgeKind;
    inA: boolean;
    inB: boolean;
    isInterior: boolean;
  }> = [];

  for (let ty = fp.minTy; ty <= fp.maxTy + 1; ty += 1) {
    for (let tx = fp.minTx; tx <= fp.maxTx + 1; tx += 1) {
      const te = fixed.edges[`${tx},${ty}`];
      if (!te) continue;
      if (tx <= fp.maxTx && te.north !== 'none') {
        const inA = isInBuilding(tx, ty - 1);
        const inB = isInBuilding(tx, ty);
        if (inA || inB) {
          edges.push({ tx, ty, side: 'north', edge: te.north, inA, inB, isInterior: inA && inB });
        }
      }
      if (ty <= fp.maxTy && te.west !== 'none') {
        const inA = isInBuilding(tx - 1, ty);
        const inB = isInBuilding(tx, ty);
        if (inA || inB) {
          edges.push({ tx, ty, side: 'west', edge: te.west, inA, inB, isInterior: inA && inB });
        }
      }
    }
  }

  return {
    occupiedCount,
    edges,
    furniture: getFurnitureForBuilding(fp.id),
  };
}

export function buildChunkBuildings3D(
  chunk: Chunk,
  lib: WorldMaterialLibrary3D,
): BuiltBuilding3D[] {
  const results: BuiltBuilding3D[] = [];
  const fixed = getFixedWorld();
  const W = fixed.width;
  const H = fixed.height;
  const matLocal = new THREE.Matrix4();
  const matParent = new THREE.Matrix4();
  const matCombined = new THREE.Matrix4();
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3(1, 1, 1);

  for (const fp of chunk.buildings) {
    const isRes = isResidentialBuildingKind(fp.kind);
    const city = fp.cityId ?? 'vila_aurora';
    const { wallH, ceilingY, roofMinY } = computeBuildingRoofBounds(fp);
    const cityMats = resolveCityMaterials(fp);

    const root = new THREE.Group();
    const roofGroup = new THREE.Group();
    roofGroup.userData.ceilingY = ceilingY;
    roofGroup.userData.roofMinY = roofMinY;
    const interiorGroup = new THREE.Group();
    // Closed neighbor buildings hide interior furniture until entered or cutaway in Isometric view.
    interiorGroup.visible = false;

    const rootBatcher = new MaterialGeometryBatcher();
    const roofBatcher = new MaterialGeometryBatcher();

    const cutawayWalls: THREE.Object3D[] = [];
    const fullWalls: THREE.Object3D[] = [];
    let wallBayCount = 0;
    const interiorBulbs: THREE.MeshStandardMaterial[] = [];
    const windowGlassMats: THREE.MeshStandardMaterial[] = [];
    const windowGlassByKey = new Map<string, THREE.MeshStandardMaterial>();
    const windowNightMeta: WindowNightMeta[] = [];
    const sconceMats: THREE.MeshStandardMaterial[] = [];
    const sconceSpillMats: THREE.MeshBasicMaterial[] = [];
    const sconceSpillMeshes: THREE.Mesh[] = [];
    const shopSignMats: THREE.MeshStandardMaterial[] = [];
    const canopyLedMats: THREE.MeshStandardMaterial[] = [];
    const doors: BuiltDoorRef[] = [];
    const windows: BuiltWindowRef[] = [];

    const extWallMat = lib.getFacadeMaterial(cityMats.facadeKind, cityMats.facadeHex);
    const intWallMat = lib.drywall;
    const trimMat = lib.getColorMaterial(cityMats.trimHex, 0.72, 0.04);
    const frameMat = city === 'serra_verde' ? lib.cedarTimber : lib.woodTrim;
    const doorHex =
      fp.style?.doorStyle === 'painted'
        ? city === 'porto_sol'
          ? 0x1e405f
          : 0x2b5a4e
        : fp.style?.doorStyle === 'glass'
          ? 0x334155
          : 0x694225;
    const doorMat = lib.getColorMaterial(doorHex, 0.56, 0.05);
    const doorPanelMat = lib.getColorMaterial(doorHex, 0.64, 0.04);
    const brassMat = lib.getColorMaterial(0xdca848, 0.25, 0.88);
    const shutterMat = lib.getColorMaterial(
      city === 'serra_verde' ? 0x3d4d3a : city === 'porto_sol' ? 0x3b5875 : 0x2f5f4f,
      0.74,
    );
    const baseboardMat = lib.getColorMaterial(city === 'serra_verde' ? 0x5c3c24 : 0xdad2c4, 0.65);

    // Share at most 1 sconce emissive material + 1 sconce ground spill material per building
    let sharedBuildingSconceMat: THREE.MeshStandardMaterial | null = null;
    let sharedBuildingSconceSpillMat: THREE.MeshBasicMaterial | null = null;
    const ensureBuildingSconceMats = () => {
      if (!sharedBuildingSconceMat) {
        sharedBuildingSconceMat = new THREE.MeshStandardMaterial({
          color: 0xfef3c7,
          emissive: 0xffc864,
          emissiveIntensity: 0.1,
        });
        sconceMats.push(sharedBuildingSconceMat);
      }
      if (!sharedBuildingSconceSpillMat) {
        const spillAssets = getWarmSpillAssets();
        sharedBuildingSconceSpillMat = new THREE.MeshBasicMaterial({
          map: spillAssets.tex,
          color: 0xffc868,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
        });
        sconceSpillMats.push(sharedBuildingSconceSpillMat);
      }
      return { sconceMat: sharedBuildingSconceMat, spillMat: sharedBuildingSconceSpillMat };
    };

    const minX = (fp.minTx - 0.5) * TILE_WORLD_SIZE;
    const maxX = (fp.maxTx + 0.5) * TILE_WORLD_SIZE;
    const minZ = (fp.minTy - 0.5) * TILE_WORLD_SIZE;
    const maxZ = (fp.maxTy + 0.5) * TILE_WORLD_SIZE;
    const widthM = maxX - minX;
    const depthM = maxZ - minZ;
    const centerWorldX = (minX + maxX) * 0.5;
    const centerWorldZ = (minZ + maxZ) * 0.5;

    const isInBuilding = (tx: number, ty: number): boolean => {
      if (tx < 0 || ty < 0 || tx >= W || ty >= H) return false;
      return fixed.buildingGrid[ty * W + tx]?.id === fp.id;
    };

    const makeWallMaterials = (
      isInterior: boolean,
      inA: boolean,
      inB: boolean,
    ): THREE.Material | ReadonlyArray<THREE.Material> => {
      if (isInterior) return intWallMat;
      // BoxGeometry faces: [+X, -X, +Y, -Y, +Z, -Z]
      const matPlusZ = inB && !inA ? intWallMat : extWallMat;
      const matMinusZ = inA && !inB ? intWallMat : extWallMat;
      return [extWallMat, extWallMat, trimMat, trimMat, matPlusZ, matMinusZ];
    };

    const getWindowGlassMat = (
      isCommercialStorefront: boolean,
      litAtNight: boolean,
      warmBucket: 0 | 1,
    ): THREE.MeshStandardMaterial => {
      const k = `${isCommercialStorefront ? 'C' : 'R'}:${litAtNight ? 1 : 0}:${warmBucket}`;
      let mat = windowGlassByKey.get(k);
      if (!mat) {
        mat = new THREE.MeshStandardMaterial({
          color: isCommercialStorefront ? 0x223244 : 0x9ac6e6,
          emissive: warmBucket === 1 ? 0xffe2a8 : 0xffca6e,
          emissiveIntensity: 0.04,
          roughness: 0.08,
          metalness: 0.32,
          envMapIntensity: 1.35,
          transparent: true,
          opacity: isCommercialStorefront ? 0.46 : 0.62,
        });
        windowGlassByKey.set(k, mat);
        windowGlassMats.push(mat);
        windowNightMeta.push({
          mat,
          litAtNight,
          nightIntensity: isCommercialStorefront ? 1.3 : 1.31,
        });
      }
      return mat;
    };

    const addBatchedBox = (
      batcher: MaterialGeometryBatcher,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material | ReadonlyArray<THREE.Material>,
      opts: {
        rx?: number;
        ry?: number;
        rz?: number;
        uvScale?: number;
        uvOffsetU?: number;
        uvOffsetV?: number;
        cutaway?: boolean;
        castShadow?: boolean;
        receiveShadow?: boolean;
      } = {},
    ) => {
      composeBoxMatrix(matLocal, x, y, z, opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0);
      batcher.appendBoxFaces({
        w,
        h,
        d,
        uvScale: opts.uvScale,
        uvOffsetU: opts.uvOffsetU,
        uvOffsetV: opts.uvOffsetV,
        matrix: matLocal,
        materials: mat,
        cutaway: opts.cutaway ?? false,
        castShadow: opts.castShadow ?? false,
        receiveShadow: opts.receiveShadow ?? false,
      });
    };

    const addLocalBoxToParent = (
      batcher: MaterialGeometryBatcher,
      parentMat: THREE.Matrix4,
      w: number,
      h: number,
      d: number,
      lx: number,
      ly: number,
      lz: number,
      mat: THREE.Material | ReadonlyArray<THREE.Material>,
      cutaway: boolean,
      castShadow = false,
      receiveShadow = false,
    ) => {
      composeBoxMatrix(matLocal, lx, ly, lz);
      matCombined.multiplyMatrices(parentMat, matLocal);
      batcher.appendBoxFaces({
        w,
        h,
        d,
        matrix: matCombined,
        materials: mat,
        cutaway,
        castShadow,
        receiveShadow,
      });
    };

    const addEdgeWall = (
      tx: number,
      ty: number,
      side: 'north' | 'west',
      edge: EdgeKind,
      inA: boolean,
      inB: boolean,
      isInterior: boolean,
    ) => {
      if (edge === 'none') return;
      const eKey = edgeKey(tx, ty, side);
      const isNorth = side === 'north';
      const ex = isNorth ? tx * TILE_WORLD_SIZE : (tx - 0.5) * TILE_WORLD_SIZE;
      const ez = isNorth ? (ty - 0.5) * TILE_WORLD_SIZE : ty * TILE_WORLD_SIZE;
      const baseRotY = isNorth ? 0 : Math.PI / 2;
      const isExteriorSouthOrEast = !isInterior && inA && !inB;
      const wallMats = makeWallMaterials(isInterior, inA, inB);
      const outSign = inA && !inB ? 1 : -1;

      const addTrimOnInterior = (localZ: number, len: number, h: number, y: number, m: THREE.Material) => {
        addBatchedBox(
          rootBatcher,
          len,
          h,
          0.04,
          ex + (isNorth ? 0 : localZ),
          FLOOR_Y + y,
          ez + (isNorth ? localZ : 0),
          m,
          { ry: baseRotY, cutaway: isExteriorSouthOrEast },
        );
      };

      const hasEdgeAt = (ntx: number, nty: number, nSide: 'north' | 'west'): boolean => {
        const te = fixed.edges[`${ntx},${nty}`];
        if (!te) return false;
        const ek = nSide === 'north' ? te.north : te.west;
        if (ek === 'none') return false;
        const na = nSide === 'north' ? isInBuilding(ntx, nty - 1) : isInBuilding(ntx - 1, nty);
        const nb = isInBuilding(ntx, nty);
        return na || nb;
      };
      const hasPrevCollinear = isNorth
        ? hasEdgeAt(tx - 1, ty, 'north')
        : hasEdgeAt(tx, ty - 1, 'west');
      const hasNextCollinear = isNorth
        ? hasEdgeAt(tx + 1, ty, 'north')
        : hasEdgeAt(tx, ty + 1, 'west');
      const extLeft = !isInterior && !hasPrevCollinear ? WALL_THICK * 0.5 : 0;
      const extRight = !isInterior && !hasNextCollinear ? WALL_THICK * 0.5 : 0;
      const cornerSegLen = TILE_WORLD_SIZE + extLeft + extRight;
      const cornerShift = (extRight - extLeft) * 0.5;

      const addWainscotExterior = (len: number, xShift = 0) => {
        if (isInterior || cityMats.wainscotKind === 'none') return;
        const wMat =
          cityMats.wainscotKind === 'alpine_stone'
            ? lib.alpineStoneBase
            : cityMats.wainscotKind === 'brick'
              ? lib.brickBase
              : lib.stoneTrim;
        const wh = cityMats.wainscotH;
        const uOff = ((isNorth ? ex : ez) + xShift - len * 0.5) * 0.45;
        const lz = outSign * (WALL_THICK * 0.5 + 0.015);
        addBatchedBox(
          rootBatcher,
          len,
          wh,
          0.05,
          ex + (isNorth ? xShift : lz),
          FLOOR_Y + wh * 0.5,
          ez + (isNorth ? lz : xShift),
          wMat,
          {
            ry: baseRotY,
            uvScale: 0.45,
            uvOffsetU: uOff,
            uvOffsetV: 0,
            cutaway: isExteriorSouthOrEast,
            receiveShadow: true,
          },
        );
      };

      const addWallBay = (
        wLen: number,
        h: number,
        yBottom: number,
        xShift = 0,
        addMolding = false,
        customMats?: THREE.Material | ReadonlyArray<THREE.Material>,
      ) => {
        const uOff = ((isNorth ? ex : ez) + xShift - wLen * 0.5) * 0.42;
        const vOff = yBottom * 0.42;
        wallBayCount += 1;
        addBatchedBox(
          rootBatcher,
          wLen,
          h,
          WALL_THICK,
          ex + (isNorth ? xShift : 0),
          FLOOR_Y + yBottom + h * 0.5,
          ez + (isNorth ? 0 : xShift),
          customMats ?? wallMats,
          {
            ry: baseRotY,
            uvScale: 0.42,
            uvOffsetU: uOff,
            uvOffsetV: vOff,
            cutaway: isExteriorSouthOrEast,
            castShadow: true,
            receiveShadow: true,
          },
        );

        if (addMolding) {
          if (isInterior) {
            addTrimOnInterior(-WALL_THICK * 0.5 - 0.01, wLen - 0.04, 0.1, 0.05, baseboardMat);
            addTrimOnInterior(WALL_THICK * 0.5 + 0.01, wLen - 0.04, 0.1, 0.05, baseboardMat);
            addTrimOnInterior(-WALL_THICK * 0.5 - 0.01, wLen - 0.04, 0.07, wallH - 0.05, trimMat);
            addTrimOnInterior(WALL_THICK * 0.5 + 0.01, wLen - 0.04, 0.07, wallH - 0.05, trimMat);
          } else {
            const inZ = -outSign * (WALL_THICK * 0.5 + 0.01);
            addTrimOnInterior(inZ, wLen - 0.04, 0.1, 0.05, baseboardMat);
            addTrimOnInterior(inZ, wLen - 0.04, 0.07, wallH - 0.05, trimMat);
          }
        }
      };

      if (edge === 'wall') {
        addWallBay(cornerSegLen, wallH, 0, cornerShift, true);
        addWainscotExterior(cornerSegLen, cornerShift);
      } else if (edge === 'window') {
        const isCommercialStorefront = !isRes && !isInterior && inA && !inB && fp.kind !== 'gas_station';
        const winW = isCommercialStorefront ? 1.56 : 1.18;
        const winBot = isCommercialStorefront ? 0.55 : 0.94;
        const winH = isCommercialStorefront ? 2.08 : 1.24;
        const winTop = winBot + winH;
        const pierW = (TILE_WORLD_SIZE - winW) * 0.5 + 0.02;
        const pierShift = winW * 0.5 + (TILE_WORLD_SIZE - winW) * 0.25;

        addWallBay(cornerSegLen, winBot, 0, cornerShift, false);
        addWallBay(cornerSegLen, wallH - winTop, winTop, cornerShift, false);
        addWallBay(pierW, winH, winBot, -pierShift, false);
        addWallBay(pierW, winH, winBot, pierShift, false);

        if (!isInterior && cityMats.wainscotKind !== 'none' && winBot > 0.35) {
          addWainscotExterior(cornerSegLen, cornerShift);
        }

        const wHash = (((tx * 73856093) ^ (ty * 19349663) ^ (isNorth ? 11 : 37)) >>> 0) / 4294967296;
        const alwaysLit = fp.kind === 'player_home' || !isRes;
        const litAtNight = alwaysLit || wHash > 0.22;
        const warmBucket: 0 | 1 = wHash > 0.6 ? 1 : 0;
        const glassMat = getWindowGlassMat(isCommercialStorefront, litAtNight, warmBucket);

        const winCenterY = FLOOR_Y + winBot + winH * 0.5;
        composeBoxMatrix(matParent, ex, winCenterY, ez, 0, baseRotY, 0);

        const glassGroup = new THREE.Group();
        glassGroup.position.set(ex, winCenterY, ez);
        glassGroup.rotation.y = baseRotY;

        const glass = new THREE.Mesh(new THREE.BoxGeometry(winW, winH, 0.04), glassMat);
        glass.position.z = -outSign * 0.03;
        glassGroup.add(glass);

        // Batch static storefront display alcove & merchandise boxes into rootBatcher
        if (isCommercialStorefront) {
          addLocalBoxToParent(
            rootBatcher,
            matParent,
            winW - 0.08,
            winH - 0.08,
            0.02,
            0,
            0,
            -outSign * 0.16,
            lib.getColorMaterial(0x1f2630, 0.85),
            isExteriorSouthOrEast,
          );
          addLocalBoxToParent(
            rootBatcher,
            matParent,
            winW - 0.16,
            0.06,
            0.12,
            0,
            -0.35,
            -outSign * 0.11,
            lib.woodTrim,
            isExteriorSouthOrEast,
          );
          for (const bx of [-0.36, 0, 0.36]) {
            addLocalBoxToParent(
              rootBatcher,
              matParent,
              0.18,
              0.28,
              0.08,
              bx,
              -0.18,
              -outSign * 0.1,
              lib.getColorMaterial(bx < 0 ? 0xd97706 : bx > 0 ? 0x2563eb : 0x16a34a, 0.65),
              isExteriorSouthOrEast,
            );
          }
        }

        // Batch static window frame (sill, lintel, jambs, mullions, shutters) into rootBatcher
        addLocalBoxToParent(
          rootBatcher,
          matParent,
          winW + 0.16,
          0.09,
          WALL_THICK + 0.12,
          0,
          -winH * 0.5 - 0.02,
          outSign * 0.04,
          trimMat,
          isExteriorSouthOrEast,
          false,
          true,
        );
        addLocalBoxToParent(
          rootBatcher,
          matParent,
          winW + 0.16,
          0.12,
          WALL_THICK + 0.08,
          0,
          winH * 0.5 + 0.03,
          outSign * 0.02,
          trimMat,
          isExteriorSouthOrEast,
          false,
          true,
        );
        for (const sx of [-winW * 0.5, winW * 0.5]) {
          addLocalBoxToParent(
            rootBatcher,
            matParent,
            0.08,
            winH,
            WALL_THICK + 0.03,
            sx,
            0,
            0,
            trimMat,
            isExteriorSouthOrEast,
          );
        }
        addLocalBoxToParent(
          rootBatcher,
          matParent,
          winW,
          0.05,
          0.06,
          0,
          0,
          0,
          trimMat,
          isExteriorSouthOrEast,
        );
        addLocalBoxToParent(
          rootBatcher,
          matParent,
          0.05,
          winH,
          0.06,
          0,
          0,
          0,
          trimMat,
          isExteriorSouthOrEast,
        );

        if (!isInterior && !isCommercialStorefront && (fp.style?.windowStyle === 'shuttered' || city === 'vila_aurora')) {
          for (const sideDir of [-1, 1]) {
            addLocalBoxToParent(
              rootBatcher,
              matParent,
              0.28,
              winH + 0.04,
              0.045,
              sideDir * (winW * 0.5 + 0.18),
              0,
              outSign * (WALL_THICK * 0.5 + 0.025),
              shutterMat,
              isExteriorSouthOrEast,
              false,
              true,
            );
          }
        }

        // Batch flower boxes under Vila Aurora residential south windows
        if (!isInterior && isRes && city === 'vila_aurora' && inA && !inB && tx % 2 === 0) {
          const boxZ = outSign * (WALL_THICK * 0.5 + 0.1);
          addLocalBoxToParent(
            rootBatcher,
            matParent,
            winW * 0.86,
            0.18,
            0.22,
            0,
            -winH * 0.5 - 0.1,
            boxZ,
            frameMat,
            isExteriorSouthOrEast,
          );
          addLocalBoxToParent(
            rootBatcher,
            matParent,
            winW * 0.78,
            0.05,
            0.16,
            0,
            -winH * 0.5 - 0.015,
            boxZ,
            lib.getColorMaterial(0x3a2a1e, 0.96),
            isExteriorSouthOrEast,
          );

          const leafPal = [0x3d6938, 0x4a7842, 0x34592e];
          const petalPal = [0xf5efe2, 0xc6b6d8, 0xe2927d, 0xc86b51];
          for (let fi = 0; fi < 6; fi += 1) {
            const h = Math.abs(Math.imul(tx * 17 + ty * 31 + fi * 13, 2654435761)) % 100;
            const fx = -winW * 0.34 + (fi / 5) * winW * 0.68 + ((h % 9) - 4) * 0.012;
            const fz = boxZ + (((h >> 2) % 7) - 3) * 0.014;
            const foliageGeo = new THREE.DodecahedronGeometry(0.068 + (h % 5) * 0.008, 0);
            tmpPos.set(fx, -winH * 0.5 + 0.025 + (h % 3) * 0.01, fz);
            tmpEuler.set(h * 0.07, h * 0.13, h * 0.05, 'XYZ');
            tmpQuat.setFromEuler(tmpEuler);
            tmpScale.set(1.25, 0.82, 0.95);
            matLocal.compose(tmpPos, tmpQuat, tmpScale);
            matCombined.multiplyMatrices(matParent, matLocal);
            rootBatcher.appendGeometry({
              geometry: foliageGeo,
              material: lib.getColorMaterial(leafPal[fi % leafPal.length]!, 0.88),
              matrix: matCombined,
              cutaway: isExteriorSouthOrEast,
              castShadow: false,
              receiveShadow: false,
              disposeSource: true,
            });

            if (fi % 2 === 0 || h % 3 === 0) {
              const pColor = petalPal[(tx + fi + (h % 4)) % petalPal.length]!;
              const blossomMat = lib.getColorMaterial(pColor, 0.78);
              for (let bp = 0; bp < 2; bp += 1) {
                const budGeo = new THREE.SphereGeometry(0.028 + bp * 0.005, 5, 4);
                tmpPos.set(
                  fx + (bp === 0 ? -0.028 : 0.026),
                  -winH * 0.5 + 0.068 + bp * 0.014,
                  fz + (bp === 0 ? 0.02 : -0.018),
                );
                tmpQuat.identity();
                tmpScale.set(1, 1, 1);
                matLocal.compose(tmpPos, tmpQuat, tmpScale);
                matCombined.multiplyMatrices(matParent, matLocal);
                rootBatcher.appendGeometry({
                  geometry: budGeo,
                  material: blossomMat,
                  matrix: matCombined,
                  cutaway: isExteriorSouthOrEast,
                  castShadow: false,
                  receiveShadow: false,
                  disposeSource: true,
                });
              }
            }
          }
        }

        if (fp.style?.windowStyle === 'arched' && !isCommercialStorefront) {
          const archGeo = new THREE.CylinderGeometry(winW * 0.52, winW * 0.52, 0.06, 12, 1, false, 0, Math.PI);
          tmpPos.set(0, winH * 0.45, outSign * 0.07);
          tmpEuler.set(Math.PI / 2, 0, Math.PI / 2, 'XYZ');
          tmpQuat.setFromEuler(tmpEuler);
          tmpScale.set(1, 1, 1);
          matLocal.compose(tmpPos, tmpQuat, tmpScale);
          matCombined.multiplyMatrices(matParent, matLocal);
          rootBatcher.appendGeometry({
            geometry: archGeo,
            material: trimMat,
            matrix: matCombined,
            cutaway: isExteriorSouthOrEast,
            castShadow: false,
            receiveShadow: false,
            disposeSource: true,
          });
        }

        const curtains: THREE.Mesh[] = [];
        const curtainMat = lib.getColorMaterial(0xe6dccb, 0.94);
        for (const sideDir of [-1, 1]) {
          const c = new THREE.Mesh(new THREE.BoxGeometry(winW * 0.48, winH + 0.1, 0.03), curtainMat);
          c.position.set(sideDir * (winW * 0.38), -0.02, -outSign * (WALL_THICK * 0.5 + 0.04));
          c.scale.x = 0.35;
          c.visible = false;
          glassGroup.add(c);
          curtains.push(c);
        }

        root.add(glassGroup);
        if (isExteriorSouthOrEast) cutawayWalls.push(glassGroup);
        windows.push({ key: eKey, curtains, glass, basePosZ: glass.position.z });
      } else if (edge === 'door_closed' || edge === 'door_open' || edge === 'door_locked') {
        const doorW = DOOR_WIDTH;
        const doorH = 2.18;
        const sideW = DOOR_SIDE_WIDTH;
        const shift = DOOR_PIER_SHIFT;
        const matPlusZ = !isInterior && inB && !inA ? intWallMat : isInterior ? intWallMat : extWallMat;
        const matMinusZ = !isInterior && inA && !inB ? intWallMat : isInterior ? intWallMat : extWallMat;
        const leftPierMats = [frameMat, extWallMat, trimMat, trimMat, matPlusZ, matMinusZ];
        const rightPierMats = [extWallMat, frameMat, trimMat, trimMat, matPlusZ, matMinusZ];

        addWallBay(sideW, wallH, 0, -shift, false, isInterior ? intWallMat : leftPierMats);
        addWallBay(sideW, wallH, 0, shift, false, isInterior ? intWallMat : rightPierMats);
        addWallBay(doorW + 0.04, wallH - doorH, doorH, 0, false);

        if (!isInterior && cityMats.wainscotKind !== 'none') {
          addWainscotExterior(sideW, -shift);
          addWainscotExterior(sideW, shift);
        }

        composeBoxMatrix(matParent, ex, FLOOR_Y, ez, 0, baseRotY, 0);
        addLocalBoxToParent(
          rootBatcher,
          matParent,
          doorW + 0.2,
          0.11,
          WALL_THICK + 0.08,
          0,
          doorH + 0.03,
          0,
          frameMat,
          isExteriorSouthOrEast,
          false,
          true,
        );
        for (const sd of [-1, 1]) {
          addLocalBoxToParent(
            rootBatcher,
            matParent,
            0.09,
            doorH + 0.04,
            WALL_THICK + 0.06,
            sd * (doorW * 0.5 + 0.02),
            doorH * 0.5,
            0,
            frameMat,
            isExteriorSouthOrEast,
          );
        }
        addLocalBoxToParent(
          rootBatcher,
          matParent,
          doorW + 0.2,
          0.04,
          WALL_THICK + 0.12,
          0,
          0.02,
          0,
          lib.stoneTrim,
          isExteriorSouthOrEast,
          false,
          true,
        );

        if (!isInterior && inA && !inB && (city === 'serra_verde' || fp.kind === 'player_home')) {
          const sx = doorW * 0.5 + 0.28;
          const sz = WALL_THICK * 0.5 + 0.12;
          addLocalBoxToParent(
            rootBatcher,
            matParent,
            0.12,
            0.24,
            0.04,
            sx,
            1.85,
            WALL_THICK * 0.5 + 0.02,
            lib.ironDark,
            isExteriorSouthOrEast,
          );
          addLocalBoxToParent(
            rootBatcher,
            matParent,
            0.16,
            0.04,
            0.16,
            sx,
            1.95,
            sz,
            lib.ironDark,
            isExteriorSouthOrEast,
          );

          const { sconceMat, spillMat } = ensureBuildingSconceMats();
          const sconceGroup = new THREE.Group();
          sconceGroup.position.set(ex, FLOOR_Y, ez);
          sconceGroup.rotation.y = baseRotY;

          const lens = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.15, 0.1), sconceMat);
          lens.position.set(sx, 1.85, sz);
          sconceGroup.add(lens);

          const spillAssets = getWarmSpillAssets();
          const spill = new THREE.Mesh(spillAssets.geo, spillMat);
          spill.scale.set(2.6, 1, 2.6);
          spill.position.set(sx, 0.06, sz + 0.55);
          spill.visible = false;
          spill.renderOrder = 2;
          sconceGroup.add(spill);
          sconceSpillMeshes.push(spill);

          root.add(sconceGroup);
          if (isExteriorSouthOrEast) cutawayWalls.push(sconceGroup);
        }

        const flipHingeRight =
          fp.kind === 'player_home' && isNorth && tx === fp.doorTile.tx && ty === fp.doorTile.ty;
        const hDir = flipHingeRight ? -1 : 1;
        const swingSign = flipHingeRight ? -1 : 1;

        const pivot = new THREE.Group();
        pivot.position.set(
          ex + (isNorth ? -hDir * doorW * 0.5 : 0),
          FLOOR_Y,
          ez + (isNorth ? 0 : -hDir * doorW * 0.5),
        );
        pivot.rotation.y = baseRotY;

        // Batch static door leaf/panels/hinges/handles into 2-3 meshes per door (instead of 14!)
        const doorBatcher = new MaterialGeometryBatcher();
        composeBoxMatrix(matLocal, hDir * doorW * 0.5, doorH * 0.5, 0);
        doorBatcher.appendBoxFaces({
          w: doorW - 0.02,
          h: doorH - 0.02,
          d: 0.075,
          matrix: matLocal,
          materials: doorMat,
          cutaway: false,
          castShadow: true,
          receiveShadow: false,
        });

        if (fp.style?.doorStyle === 'glass' || (!isRes && !isInterior)) {
          composeBoxMatrix(matLocal, hDir * doorW * 0.5, 1.38, 0);
          doorBatcher.appendBoxFaces({
            w: doorW * 0.62,
            h: doorH * 0.52,
            d: 0.088,
            matrix: matLocal,
            materials: lib.glassArchitectural,
            cutaway: false,
            castShadow: false,
            receiveShadow: false,
          });
        } else {
          for (const py of [0.58, 1.48]) {
            for (const px of [doorW * 0.3, doorW * 0.7]) {
              composeBoxMatrix(matLocal, hDir * px, py, 0);
              doorBatcher.appendBoxFaces({
                w: 0.32,
                h: 0.56,
                d: 0.095,
                matrix: matLocal,
                materials: doorPanelMat,
                cutaway: false,
                castShadow: false,
                receiveShadow: false,
              });
            }
          }
        }
        for (const hy of [0.42, 1.12, 1.82]) {
          const hingeGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.09, 6);
          composeBoxMatrix(matLocal, hDir * 0.02, hy, 0.045);
          doorBatcher.appendGeometry({
            geometry: hingeGeo,
            material: brassMat,
            matrix: matLocal,
            cutaway: false,
            castShadow: false,
            receiveShadow: false,
            disposeSource: true,
          });
        }
        for (const sSide of [-1, 1]) {
          composeBoxMatrix(matLocal, hDir * (doorW - 0.13), 1.0, sSide * 0.048);
          doorBatcher.appendBoxFaces({
            w: 0.05,
            h: 0.16,
            d: 0.016,
            matrix: matLocal,
            materials: brassMat,
            cutaway: false,
            castShadow: false,
            receiveShadow: false,
          });
          composeBoxMatrix(matLocal, hDir * (doorW - 0.17), 1.02, sSide * 0.072);
          doorBatcher.appendBoxFaces({
            w: 0.11,
            h: 0.024,
            d: 0.03,
            matrix: matLocal,
            materials: brassMat,
            cutaway: false,
            castShadow: false,
            receiveShadow: false,
          });
        }
        for (const flushed of doorBatcher.flush()) {
          pivot.add(flushed.mesh);
        }

        let lockBadge: THREE.Mesh | undefined;
        if (edge === 'door_locked') {
          lockBadge = new THREE.Mesh(
            new THREE.BoxGeometry(0.12, 0.16, 0.04),
            lib.getColorMaterial(0xb91c1c, 0.35),
          );
          lockBadge.position.set(hDir * (doorW - 0.13), 1.18, 0.068);
          pivot.add(lockBadge);
        }

        root.add(pivot);
        doors.push({
          key: eKey,
          pivot,
          baseRotY,
          swingSign,
          isOpen: edge === 'door_open',
          isLocked: edge === 'door_locked',
          lockBadge,
        });
      }
    };

    const geomData = resolveBuildingGeometryData(fp);
    for (const e of geomData.edges) {
      addEdgeWall(e.tx, e.ty, e.side, e.edge, e.inA, e.inB, e.isInterior);
    }

    const cornerMat = city === 'serra_verde' ? lib.cedarTimber : trimMat;
    for (let ty = fp.minTy; ty <= fp.maxTy + 1; ty += 1) {
      for (let tx = fp.minTx; tx <= fp.maxTx + 1; tx += 1) {
        const nw = isInBuilding(tx - 1, ty - 1);
        const ne = isInBuilding(tx, ty - 1);
        const sw = isInBuilding(tx - 1, ty);
        const se = isInBuilding(tx, ty);
        const count = (nw ? 1 : 0) + (ne ? 1 : 0) + (sw ? 1 : 0) + (se ? 1 : 0);
        if (count === 1 || count === 3) {
          const cx = (tx - 0.5) * TILE_WORLD_SIZE;
          const cz = (ty - 0.5) * TILE_WORLD_SIZE;
          addBatchedBox(
            rootBatcher,
            0.24,
            wallH + 0.02,
            0.24,
            cx,
            FLOOR_Y + wallH * 0.5,
            cz,
            cornerMat,
            {
              cutaway: ty === fp.maxTy + 1 || tx === fp.maxTx + 1,
              castShadow: true,
              receiveShadow: true,
            },
          );
        }
      }
    }

    // Add ALL furniture belonging to this building into interiorGroup (culled when closed/outside!)
    for (const furn of geomData.furniture) {
      interiorGroup.add(buildFurnitureMesh3D(furn, lib));
    }
    root.add(interiorGroup);

    const ceilMat = new THREE.MeshStandardMaterial({
      color: 0xf6f2ea,
      map: lib.drywall.map,
      normalMap: lib.drywall.normalMap,
      emissive: 0xf1eae0,
      emissiveIntensity: 0.22,
      roughness: 0.94,
      metalness: 0.0,
    });
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(widthM - 0.06, depthM - 0.06),
      ceilMat,
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(centerWorldX, ceilingY, centerWorldZ);
    ceiling.receiveShadow = false;
    roofGroup.add(ceiling);

    composeBoxMatrix(matLocal, centerWorldX, ceilingY - 0.02, centerWorldZ);
    roofBatcher.appendGeometry({
      geometry: new THREE.CylinderGeometry(0.26, 0.28, 0.04, 16),
      material: lib.brushedMetal,
      matrix: matLocal,
      cutaway: false,
      castShadow: false,
      receiveShadow: false,
      disposeSource: true,
    });

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xffd17a,
      emissiveIntensity: 0.02,
      roughness: 0.45,
    });
    interiorBulbs.push(bulbMat);
    const diffuser = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.21, 0.03, 14), bulbMat);
    diffuser.position.set(centerWorldX, ceilingY - 0.04, centerWorldZ);
    roofGroup.add(diffuser);

    // Replace permanent per-building PointLights with pooled anchors fed into LightingAtmosphere3D!
    let interiorLightAnchor: InteriorLightAnchor | null = null;
    let interiorLightSpill: THREE.MeshBasicMaterial | null = null;
    let interiorLightSpillMesh: THREE.Mesh | null = null;
    if (
      fp.kind === 'player_home' ||
      fp.kind === 'market_building' ||
      fp.kind === 'work_building' ||
      fp.kind === 'cafe' ||
      fp.kind === 'clinic' ||
      fp.kind === 'bakery' ||
      fp.kind === 'bookstore'
    ) {
      const lightOffsetZ = fp.kind === 'player_home' ? 1.15 : 0;
      interiorLightAnchor = {
        x: centerWorldX,
        y: ceilingY - 0.72,
        z: centerWorldZ + lightOffsetZ,
        distance: Math.max(widthM, depthM) * 1.9,
        intensity: 0,
        targetIntensity: 0,
      };

      const spillAssets = getWarmSpillAssets();
      const spillMat = new THREE.MeshBasicMaterial({
        map: spillAssets.tex,
        color: 0xffcf7a,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const spill = new THREE.Mesh(spillAssets.geo, spillMat);
      spill.position.set(centerWorldX, FLOOR_Y + 0.015, centerWorldZ + lightOffsetZ);
      spill.scale.set(widthM * 0.92, 1, depthM * 0.78);
      spill.visible = false;
      interiorGroup.add(spill);
      interiorLightSpill = spillMat;
      interiorLightSpillMesh = spill;
    }

    if (isRes) {
      const overhang = city === 'serra_verde' ? 0.82 : 0.56;
      const rw = widthM + overhang * 2;
      const rd = depthM + overhang * 2;
      const roofH =
        city === 'serra_verde'
          ? Math.min(3.8, Math.max(2.3, Math.min(widthM, depthM) * 0.38))
          : Math.min(2.7, Math.max(1.65, Math.min(widthM, depthM) * 0.26));
      const roofMat = lib.getRoofMaterial(cityMats.roofKind, cityMats.roofHex);

      if (city === 'serra_verde') {
        const { slopes, gables } = makeOpenGableRoofGeometries(widthM, depthM, roofH, overhang, overhang);
        composeBoxMatrix(matLocal, centerWorldX, roofMinY, centerWorldZ);
        roofBatcher.appendGeometry({
          geometry: slopes,
          material: roofMat,
          matrix: matLocal,
          cutaway: false,
          castShadow: true,
          receiveShadow: true,
          disposeSource: true,
        });
        roofBatcher.appendGeometry({
          geometry: gables,
          material: extWallMat,
          matrix: matLocal,
          cutaway: false,
          castShadow: true,
          receiveShadow: false,
          disposeSource: true,
        });
        addBatchedBox(roofBatcher, rw + 0.16, 0.2, 0.2, centerWorldX, roofMinY + roofH, centerWorldZ, lib.cedarTimber);
        for (const sz of [-1, 1]) {
          addBatchedBox(
            roofBatcher,
            rw + 0.08,
            0.18,
            0.1,
            centerWorldX,
            roofMinY - 0.04,
            centerWorldZ + sz * rd * 0.5,
            lib.cedarTimber,
          );
        }
      } else {
        const hipGeo = makeOpenHipRoofGeometry(rw, rd, roofH);
        composeBoxMatrix(matLocal, centerWorldX, roofMinY, centerWorldZ);
        roofBatcher.appendGeometry({
          geometry: hipGeo,
          material: roofMat,
          matrix: matLocal,
          cutaway: false,
          castShadow: true,
          receiveShadow: true,
          disposeSource: true,
        });

        const rLen = widthM >= depthM ? Math.max(0.2, (rw - rd) * 0.96) : Math.max(0.2, (rd - rw) * 0.96);
        addBatchedBox(
          roofBatcher,
          widthM >= depthM ? rLen : 0.24,
          0.16,
          widthM >= depthM ? 0.24 : rLen,
          centerWorldX,
          roofMinY + roofH + 0.02,
          centerWorldZ,
          lib.getColorMaterial(cityMats.roofHex, 0.8),
        );

        const fasciaH = 0.18;
        for (const sz of [-1, 1]) {
          addBatchedBox(
            roofBatcher,
            rw + 0.06,
            fasciaH,
            0.1,
            centerWorldX,
            roofMinY + 0.01,
            centerWorldZ + sz * rd * 0.5,
            trimMat,
          );
        }
        for (const sx of [-1, 1]) {
          addBatchedBox(
            roofBatcher,
            0.1,
            fasciaH,
            rd + 0.06,
            centerWorldX + sx * rw * 0.5,
            roofMinY + 0.01,
            centerWorldZ,
            trimMat,
          );
        }
      }

      addBatchedBox(
        roofBatcher,
        rw,
        0.04,
        rd,
        centerWorldX,
        roofMinY - 0.01,
        centerWorldZ,
        city === 'serra_verde' ? lib.cedarTimber : trimMat,
      );

      const pipeMat = lib.getColorMaterial(0x9aa3ad, 0.42, 0.48);
      for (const sx of [-1, 1]) {
        const px = centerWorldX + sx * (widthM * 0.5 + 0.035);
        const pz = minZ - 0.035;
        composeBoxMatrix(matLocal, px, FLOOR_Y + (wallH - 0.12) * 0.5 + 0.08, pz);
        rootBatcher.appendGeometry({
          geometry: new THREE.CylinderGeometry(0.036, 0.036, wallH - 0.12, 8),
          material: pipeMat,
          matrix: matLocal,
          cutaway: sx > 0,
          castShadow: false,
          receiveShadow: false,
          disposeSource: true,
        });
        for (const sy of [0.85, 2.35]) {
          addBatchedBox(rootBatcher, 0.11, 0.045, 0.11, px - sx * 0.015, FLOOR_Y + sy, pz + 0.015, pipeMat, {
            cutaway: sx > 0,
          });
        }
        addBatchedBox(rootBatcher, 0.08, 0.08, 0.22, px, FLOOR_Y + wallH - 0.04, pz - 0.08, pipeMat, {
          cutaway: sx > 0,
        });
        addBatchedBox(rootBatcher, 0.08, 0.08, 0.18, px, FLOOR_Y + 0.08, pz - 0.06, pipeMat, {
          rx: 0.25,
          cutaway: sx > 0,
        });
      }

      if (fp.exterior?.rooftopFeatures?.includes('chimney') || fp.kind === 'player_home' || city === 'serra_verde') {
        const chMat = city === 'serra_verde' ? lib.alpineStoneBase : lib.brickBase;
        const chX = centerWorldX + widthM * 0.24;
        const chY = roofMinY + roofH * 0.72;
        const chZ = centerWorldZ - depthM * 0.16;
        addBatchedBox(roofBatcher, 0.72, 1.55, 0.72, chX, chY, chZ, chMat, { castShadow: true });
        addBatchedBox(roofBatcher, 0.88, 0.12, 0.88, chX, chY + 0.8, chZ, lib.stoneTrim);
      }

      if (fp.kind === 'player_home' || fp.exterior?.hasPorch) {
        const doorX = fp.doorTile.tx * TILE_WORLD_SIZE;
        const porchW = 2.6;
        const porchD = PORCH_DEPTH;
        addBatchedBox(rootBatcher, porchW, 0.16, porchD, doorX, 0.14, maxZ + porchD * 0.5, lib.stoneTrim, {
          receiveShadow: true,
        });

        const pPostMat = city === 'serra_verde' ? lib.cedarTimber : lib.whiteTrim;
        for (const ox of [-porchW * 0.44, porchW * 0.44]) {
          addBatchedBox(
            roofBatcher,
            0.12,
            2.55,
            0.12,
            doorX + ox,
            0.22 + 1.275,
            maxZ + porchD - 0.12,
            pPostMat,
            { castShadow: true },
          );
        }
        addBatchedBox(
          roofBatcher,
          porchW + 0.3,
          PORCH_ROOF_THICKNESS,
          PORCH_ROOF_DEPTH,
          doorX,
          2.82,
          computePorchRoofCenterZ(maxZ),
          lib.getRoofMaterial(cityMats.roofKind, cityMats.roofHex),
          { rx: PORCH_ROOF_TILT, castShadow: true },
        );

        if (city === 'serra_verde') {
          for (const ox of [-porchW * 0.36, porchW * 0.36]) {
            addBatchedBox(roofBatcher, 0.55, 0.08, 0.08, doorX + ox, 0.92, maxZ + porchD - 0.12, lib.cedarTimber);
          }
        }
      }
    } else {
      addBatchedBox(
        roofBatcher,
        widthM + 0.32,
        0.22,
        depthM + 0.32,
        centerWorldX,
        roofMinY + 0.11,
        centerWorldZ,
        lib.roofFlat,
        { uvScale: 0.25, castShadow: true, receiveShadow: true },
      );

      const pH = 0.46;
      const copingMat = lib.stoneTrim;
      const addParapet = (w: number, d: number, x: number, z: number) => {
        addBatchedBox(roofBatcher, w, pH, d, x, roofMinY + 0.22 + pH * 0.5, z, extWallMat, {
          uvScale: 0.4,
          castShadow: true,
        });
        addBatchedBox(roofBatcher, w + 0.08, 0.08, d + 0.08, x, roofMinY + 0.22 + pH + 0.04, z, copingMat);
      };
      addParapet(widthM + 0.36, 0.24, centerWorldX, minZ - 0.08);
      addParapet(widthM + 0.36, 0.24, centerWorldX, maxZ + 0.08);
      addParapet(0.24, depthM + 0.36, minX - 0.08, centerWorldZ);
      addParapet(0.24, depthM + 0.36, maxX + 0.08, centerWorldZ);

      const features = fp.exterior?.rooftopFeatures ?? ['ac_unit', 'vent'];
      const roofTop = roofMinY + 0.22;
      if (features.includes('ac_unit')) {
        const acX = centerWorldX - widthM * 0.2;
        const acY = roofTop + 0.325;
        const acZ = centerWorldZ - depthM * 0.14;
        addBatchedBox(roofBatcher, 1.15, 0.65, 0.92, acX, acY, acZ, lib.brushedMetal, { castShadow: true });
        composeBoxMatrix(matLocal, acX, acY + 0.34, acZ);
        roofBatcher.appendGeometry({
          geometry: new THREE.CylinderGeometry(0.32, 0.32, 0.04, 12),
          material: lib.ironDark,
          matrix: matLocal,
          cutaway: false,
          castShadow: false,
          receiveShadow: false,
          disposeSource: true,
        });
      }
      if (features.includes('vent')) {
        const vx = centerWorldX + widthM * 0.22;
        const vy = roofTop + 0.275;
        const vz = centerWorldZ - depthM * 0.2;
        composeBoxMatrix(matLocal, vx, vy, vz);
        roofBatcher.appendGeometry({
          geometry: new THREE.CylinderGeometry(0.14, 0.16, 0.55, 10),
          material: lib.darkTrim,
          matrix: matLocal,
          cutaway: false,
          castShadow: false,
          receiveShadow: false,
          disposeSource: true,
        });
        composeBoxMatrix(matLocal, vx, vy + 0.32, vz);
        roofBatcher.appendGeometry({
          geometry: new THREE.ConeGeometry(0.24, 0.16, 10),
          material: lib.brushedMetal,
          matrix: matLocal,
          cutaway: false,
          castShadow: false,
          receiveShadow: false,
          disposeSource: true,
        });
      }
      if (features.includes('skylight')) {
        addBatchedBox(roofBatcher, 2.2, 0.22, 1.5, centerWorldX, roofTop + 0.11, centerWorldZ, lib.darkTrim);
        addBatchedBox(roofBatcher, 1.96, 0.08, 1.26, centerWorldX, roofTop + 0.24, centerWorldZ, lib.glassArchitectural);
      }
      if (features.includes('solar_panel')) {
        addBatchedBox(
          roofBatcher,
          2.4,
          0.08,
          1.3,
          centerWorldX + widthM * 0.16,
          roofTop + 0.45,
          centerWorldZ + depthM * 0.12,
          lib.getColorMaterial(0x1e3a8a, 0.22, 0.65),
          { rx: 0.35, castShadow: true },
        );
      }

      if (fp.exterior?.hasCanopy) {
        const canW = Math.max(widthM + 1.4, 9.2);
        const canD = 5.4;
        const canZ = maxZ + 3.4;
        const canY = FLOOR_Y + 4.35;
        addBatchedBox(rootBatcher, canW, 0.48, canD, centerWorldX, canY, canZ, lib.whiteTrim, {
          castShadow: true,
          receiveShadow: true,
        });
        addBatchedBox(
          rootBatcher,
          canW + 0.06,
          0.2,
          canD + 0.06,
          centerWorldX,
          canY + 0.08,
          canZ,
          lib.getColorMaterial(fp.exterior.signColor ?? 0xdc2626, 0.42),
        );
        for (const sx of [-canW * 0.4, canW * 0.4]) {
          composeBoxMatrix(matLocal, centerWorldX + sx, 0.56, canZ);
          rootBatcher.appendGeometry({
            geometry: new THREE.CylinderGeometry(0.28, 0.3, 0.85, 10),
            material: lib.getColorMaterial(0xfacc15, 0.55),
            matrix: matLocal,
            cutaway: false,
            castShadow: false,
            receiveShadow: false,
            disposeSource: true,
          });
          addBatchedBox(rootBatcher, 0.26, canY - 0.1, 0.26, centerWorldX + sx, (canY - 0.1) * 0.5 + 0.14, canZ, lib.whiteTrim, {
            castShadow: true,
          });
        }
        const ledMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0xe0f2fe,
          emissiveIntensity: 0.18,
        });
        canopyLedMats.push(ledMat);
        for (const sx of [-2.4, 0, 2.4]) {
          const led = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.45), ledMat);
          led.position.set(centerWorldX + sx, canY - 0.26, canZ);
          root.add(led);
        }
      } else {
        const awningColor = fp.exterior?.awningColor ?? 0x059669;
        const awningStripe = fp.exterior?.awningStripeColor ?? 0xf8fafc;
        const awningW = Math.min(widthM - 0.6, 5.2);
        const awningD = 1.32;
        const awningY = FLOOR_Y + 2.52;
        const awningTex = lib.getAwningTexture(awningColor, awningStripe);
        const awningMat = new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.78 });
        awningMat.userData.shared = false;

        addBatchedBox(rootBatcher, awningW + 0.12, 0.1, 0.1, centerWorldX, awningY + 0.19, maxZ + 0.08, lib.ironDark);
        addBatchedBox(rootBatcher, awningW, 0.08, awningD, centerWorldX, awningY, maxZ + awningD * 0.5 + 0.06, awningMat, {
          rx: 0.28,
          castShadow: true,
        });
        addBatchedBox(rootBatcher, awningW, 0.24, 0.05, centerWorldX, awningY - 0.26, maxZ + awningD + 0.02, awningMat);

        const flapShape = new THREE.Shape();
        flapShape.moveTo(0, 0.19);
        flapShape.lineTo(awningD, -0.17);
        flapShape.lineTo(awningD, -0.37);
        flapShape.lineTo(0, -0.11);
        flapShape.closePath();
        const flapGeo = new THREE.ExtrudeGeometry(flapShape, { depth: 0.04, bevelEnabled: false });
        flapGeo.rotateY(-Math.PI / 2);
        const flapMat = lib.getColorMaterial(awningColor, 0.78);
        for (const sx of [-1, 1]) {
          const endX = centerWorldX + sx * (awningW * 0.5 - 0.02);
          composeBoxMatrix(matLocal, endX + 0.02, awningY, maxZ + 0.05);
          rootBatcher.appendGeometry({
            geometry: flapGeo,
            material: flapMat,
            matrix: matLocal,
            cutaway: false,
            castShadow: true,
            receiveShadow: false,
            disposeSource: false,
          });
          addBatchedBox(rootBatcher, 0.08, 0.18, 0.14, centerWorldX + sx * (awningW * 0.44), awningY + 0.04, maxZ + 0.09, lib.ironDark);
        }
        flapGeo.dispose();
      }

      const signLabel = fp.exterior?.signText ?? fp.name;
      const signBg = fp.exterior?.signColor ?? fp.exterior?.awningColor ?? 0x1e3a5f;
      const signTex = lib.getShopSignTexture(signLabel, signBg);
      const signW = Math.min(widthM - 0.4, 4.6);
      const signY = FLOOR_Y + wallH + 0.08;
      addBatchedBox(rootBatcher, signW + 0.16, 0.96, 0.18, centerWorldX, signY, maxZ + 0.18, lib.ironDark, {
        castShadow: true,
      });

      const signFaceMat = new THREE.MeshStandardMaterial({
        map: signTex,
        emissive: 0xffffff,
        emissiveMap: signTex,
        emissiveIntensity: 0.06,
        roughness: 0.38,
      });
      shopSignMats.push(signFaceMat);
      const signFace = new THREE.Mesh(new THREE.PlaneGeometry(signW, 0.82), signFaceMat);
      signFace.position.set(centerWorldX, signY, maxZ + 0.275);
      root.add(signFace);

      for (const sx of [-signW * 0.3, signW * 0.3]) {
        addBatchedBox(rootBatcher, 0.04, 0.04, 0.36, centerWorldX + sx, signY + 0.52, maxZ + 0.34, lib.ironDark);
        composeBoxMatrix(matLocal, centerWorldX + sx, signY + 0.46, maxZ + 0.5);
        rootBatcher.appendGeometry({
          geometry: new THREE.ConeGeometry(0.09, 0.09, 8),
          material: lib.ironDark,
          matrix: matLocal,
          cutaway: false,
          castShadow: false,
          receiveShadow: false,
          disposeSource: true,
        });
      }
    }

    // Flush batched single-material meshes (ZERO 6-material arrays!)
    for (const flushed of rootBatcher.flush()) {
      root.add(flushed.mesh);
      if (flushed.mesh.material === extWallMat || flushed.mesh.material === intWallMat) {
        fullWalls.push(flushed.mesh);
      }
      if (flushed.cutaway) {
        cutawayWalls.push(flushed.mesh);
      }
    }
    for (const flushed of roofBatcher.flush()) {
      roofGroup.add(flushed.mesh);
    }

    root.add(roofGroup);

    results.push({
      id: fp.id,
      footprint: fp,
      root,
      roofGroup,
      interiorGroup,
      cutawayWalls,
      fullWalls,
      wallBayCount,
      interiorLight: null,
      interiorLightAnchor,
      interiorLightSpill,
      interiorLightSpillMesh,
      interiorBulbs,
      ceilMat,
      windowGlassMats,
      windowNightMeta,
      sconceMats,
      sconceSpillMats,
      sconceSpillMeshes,
      shopSignMats,
      canopyLedMats,
      doors,
      windows,
      centerWorldX,
      centerWorldZ,
      ceilingY,
      roofMinY,
    });
  }

  return results;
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
    for (const bm of b.interiorBulbs) {
      bm.emissiveIntensity = anyRoomLit ? 2.4 : 0.02;
    }
    for (const wm of b.windowNightMeta) {
      if (anyRoomLit) {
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
          const targetSx = isClosed ? 1.05 : 0.32;
          c.scale.x += (targetSx - c.scale.x) * Math.min(1, dt * 10);
        }
      }
      win.glass.position.y += ((isOpen ? 0.35 : 0) - win.glass.position.y) * Math.min(1, dt * 8);
    }
  }
}
