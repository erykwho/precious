import * as THREE from 'three';
import {
  BuildingFootprint,
  CityId,
  EdgeKind,
  FurnitureProp,
  getFixedWorld,
  isResidentialBuildingKind,
} from '@precious/core';
import { MaterialGeometryBatcher, composeBoxMatrix } from './geometryBatch';
import { TILE_WORLD_SIZE } from './worldCoords';
import type { FacadeKind, RoofMaterialKind, WorldMaterialLibrary3D } from './worldMaterials';

export const FLOOR_Y = 0.17;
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

let cachedFurnitureIndex: Map<string, FurnitureProp[]> | null = null;
export function getFurnitureForBuilding(buildingId: string): FurnitureProp[] {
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

/**
 * Builds an open-ended 4-slope hip roof (ZERO bottom cap penetrating interior ceiling!).
 * All triangle normals strictly face outward/upward for FrontSide rendering.
 */
function makeOpenHipRoofGeometry(
  widthM: number,
  depthM: number,
  heightM: number,
  uvScale = 0.36,
): THREE.BufferGeometry {
  const hw = widthM * 0.5;
  const hd = depthM * 0.5;
  const ridgeAlongX = widthM >= depthM;
  const ridgeHalf = ridgeAlongX
    ? Math.max(0.05, (widthM - depthM) * 0.48)
    : Math.max(0.05, (depthM - widthM) * 0.48);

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
    pushTri(sw, se, rr, 'x');
    pushTri(sw, rr, rl, 'x');
    pushTri(ne, nw, rl, 'x');
    pushTri(ne, rl, rr, 'x');
    pushTri(se, ne, rr, 'z');
    pushTri(nw, sw, rl, 'z');
  } else {
    const rn: [number, number, number] = [0, heightM, -ridgeHalf];
    const rs: [number, number, number] = [0, heightM, ridgeHalf];
    pushTri(se, ne, rn, 'z');
    pushTri(se, rn, rs, 'z');
    pushTri(nw, sw, rs, 'z');
    pushTri(nw, rs, rn, 'z');
    pushTri(sw, se, rs, 'x');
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
  const pushSlopeTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
  ) => {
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

  const gw = widthM * 0.5 - 0.04;
  const gd = depthM * 0.5 - 0.04;
  const gh = heightM * (gd / hd);
  const gPos = [
    gw, 0, gd,   gw, 0, -gd,   gw, gh, 0,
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

export interface ResolvedCityMaterials {
  facadeKind: FacadeKind;
  facadeHex: number;
  roofKind: RoofMaterialKind;
  roofHex: number;
  wainscotKind: 'none' | 'brick' | 'alpine_stone' | 'stone';
  wainscotH: number;
  trimHex: number;
}

export function resolveCityMaterials(fp: BuildingFootprint): ResolvedCityMaterials {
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
    const idx = ty * W + tx;
    return fixed.interiorGrid[idx] === 1 && fixed.buildingGrid[idx]?.id === fp.id;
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

export type AddBatchedBoxFn = (
  batcher: MaterialGeometryBatcher,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material | ReadonlyArray<THREE.Material>,
  opts?: {
    rx?: number;
    ry?: number;
    rz?: number;
    uvScale?: number;
    uvOffsetU?: number;
    uvOffsetV?: number;
    cutaway?: boolean;
    castShadow?: boolean;
    receiveShadow?: boolean;
    baseAoHeight?: number;
  },
) => void;

export interface ResidentialDownspoutSpec {
  sx: -1 | 1;
  cornerTx: number;
  cornerTy: number;
  cornerX: number;
  cornerZ: number;
  pipeX: number;
  pipeZ: number;
  pipeRadius: number;
  pipeHeight: number;
  pipeCenterY: number;
  strapW: number;
  strapD: number;
  strapZ: number;
  upperElbowZ: number;
  upperElbowD: number;
  upperElbowY: number;
  kickOutZ: number;
  cutaway: boolean;
}

/**
 * Pure geometry resolver placing residential north-corner rainwater downspouts flush on the
 * exterior facade adjacent to (and strictly clear of) each ±0.12m corner trim post.
 * Skips unoccupied cutout corners on L/U/T footprints so elbows never float in mid-air.
 */
export function resolveResidentialDownspouts(params: {
  fp: Pick<BuildingFootprint, 'minTx' | 'maxTx' | 'minTy'>;
  minX: number;
  maxX: number;
  minZ: number;
  wallH: number;
  overhang: number;
  isInBuilding: (tx: number, ty: number) => boolean;
}): ResidentialDownspoutSpec[] {
  const { fp, minX, maxX, minZ, wallH, overhang, isInBuilding } = params;
  const pipeRadius = 0.036;
  const strapW = 0.095;
  const strapD = 0.095;
  const wallOuterZ = minZ - WALL_THICK * 0.5;
  const pipeOffsetFromCornerX = 0.22; // 0.22 - 0.0475 strap half-width = 0.1725m > 0.12m trim edge
  const pipeZ = wallOuterZ - pipeRadius - 0.008; // snug 8mm standoff gripped by wall straps
  const strapZ = (wallOuterZ + pipeZ) * 0.5 - 0.004;
  const pipeHeight = Math.max(0.4, wallH - 0.18);
  const pipeCenterY = FLOOR_Y + pipeHeight * 0.5 + 0.1;
  const upperReach = Math.min(overhang * 0.72, 0.36);
  const upperElbowD = Math.max(0.18, upperReach);
  const upperElbowZ = pipeZ - upperElbowD * 0.38;
  const upperElbowY = FLOOR_Y + wallH - 0.03;
  const kickOutZ = pipeZ - 0.085;

  const specs: ResidentialDownspoutSpec[] = [];
  for (const sx of [-1, 1] as const) {
    const cornerTx = sx < 0 ? fp.minTx : fp.maxTx;
    const cornerTy = fp.minTy;
    if (!isInBuilding(cornerTx, cornerTy)) continue;
    const cornerX = sx < 0 ? minX : maxX;
    const pipeX = cornerX - sx * pipeOffsetFromCornerX;
    specs.push({
      sx,
      cornerTx,
      cornerTy,
      cornerX,
      cornerZ: minZ,
      pipeX,
      pipeZ,
      pipeRadius,
      pipeHeight,
      pipeCenterY,
      strapW,
      strapD,
      strapZ,
      upperElbowZ,
      upperElbowD,
      upperElbowY,
      kickOutZ,
      cutaway: sx > 0,
    });
  }
  return specs;
}

export function buildBuildingRoofAndExtras(params: {
  fp: BuildingFootprint;
  isRes: boolean;
  city: CityId;
  cityMats: ResolvedCityMaterials;
  lib: WorldMaterialLibrary3D;
  root: THREE.Group;
  rootBatcher: MaterialGeometryBatcher;
  roofBatcher: MaterialGeometryBatcher;
  matLocal: THREE.Matrix4;
  extWallMat: THREE.Material;
  trimMat: THREE.Material;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  widthM: number;
  depthM: number;
  centerWorldX: number;
  centerWorldZ: number;
  wallH: number;
  roofMinY: number;
  canopyLedMats: THREE.MeshStandardMaterial[];
  shopSignMats: THREE.MeshStandardMaterial[];
  addBatchedBox: AddBatchedBoxFn;
}): void {
  const {
    fp,
    isRes,
    city,
    cityMats,
    lib,
    root,
    rootBatcher,
    roofBatcher,
    matLocal,
    extWallMat,
    trimMat,
    minX,
    maxX,
    minZ,
    maxZ,
    widthM,
    depthM,
    centerWorldX,
    centerWorldZ,
    wallH,
    roofMinY,
    canopyLedMats,
    shopSignMats,
    addBatchedBox,
  } = params;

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

    const fixedWorld = getFixedWorld();
    const isInBuilding = (tx: number, ty: number): boolean => {
      if (tx < 0 || ty < 0 || tx >= fixedWorld.width || ty >= fixedWorld.height) return false;
      const idx = ty * fixedWorld.width + tx;
      return fixedWorld.interiorGrid[idx] === 1 && fixedWorld.buildingGrid[idx]?.id === fp.id;
    };
    const pipeMat = lib.getColorMaterial(0x9aa3ad, 0.42, 0.30);
    const downspouts = resolveResidentialDownspouts({
      fp,
      minX,
      maxX,
      minZ,
      wallH,
      overhang,
      isInBuilding,
    });
    for (const ds of downspouts) {
      composeBoxMatrix(matLocal, ds.pipeX, ds.pipeCenterY, ds.pipeZ);
      rootBatcher.appendGeometry({
        geometry: new THREE.CylinderGeometry(ds.pipeRadius, ds.pipeRadius, ds.pipeHeight, 8),
        material: pipeMat,
        matrix: matLocal,
        cutaway: ds.cutaway,
        castShadow: false,
        receiveShadow: false,
        disposeSource: true,
      });
      for (const sy of [0.85, 2.25]) {
        addBatchedBox(
          rootBatcher,
          ds.strapW,
          0.045,
          ds.strapD,
          ds.pipeX,
          FLOOR_Y + sy,
          ds.strapZ,
          pipeMat,
          { cutaway: ds.cutaway },
        );
      }
      addBatchedBox(
        rootBatcher,
        0.08,
        0.08,
        ds.upperElbowD,
        ds.pipeX,
        ds.upperElbowY,
        ds.upperElbowZ,
        pipeMat,
        { rx: -0.22, cutaway: ds.cutaway },
      );
      addBatchedBox(
        rootBatcher,
        0.08,
        0.08,
        0.19,
        ds.pipeX,
        FLOOR_Y + 0.08,
        ds.kickOutZ,
        pipeMat,
        { rx: 0.28, cutaway: ds.cutaway },
      );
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
          { castShadow: true, baseAoHeight: 0.28 },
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

    // Serra Verde mossy stone corner plinth accents (batched, 0 extra calls)
    if (city === 'serra_verde') {
      const mossStoneMat = lib.getColorMaterial(0x4d5d42, 0.94);
      for (const [cx, cz] of [
        [minX - 0.03, minZ - 0.03],
        [maxX + 0.03, minZ - 0.03],
        [minX - 0.03, maxZ + 0.03],
        [maxX + 0.03, maxZ + 0.03],
      ] as const) {
        addBatchedBox(rootBatcher, 0.34, 0.34, 0.34, cx, FLOOR_Y + 0.17, cz, mossStoneMat, {
          cutaway: cz > centerWorldZ || cx > centerWorldX,
          receiveShadow: true,
          baseAoHeight: 0.28,
        });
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
      const ledBatcher = new MaterialGeometryBatcher();
      for (const sx of [-2.4, 0, 2.4]) {
        composeBoxMatrix(matLocal, centerWorldX + sx, canY - 0.26, canZ);
        ledBatcher.appendBoxFaces({
          w: 1.4,
          h: 0.06,
          d: 0.45,
          matrix: matLocal,
          materials: ledMat,
          cutaway: false,
          castShadow: false,
          receiveShadow: false,
        });
      }
      for (const fl of ledBatcher.flush()) {
        root.add(fl.mesh);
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
        receiveShadow: true,
      });
      addBatchedBox(rootBatcher, awningW, 0.24, 0.05, centerWorldX, awningY - 0.26, maxZ + awningD + 0.02, awningMat, {
        receiveShadow: true,
      });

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
    const signFace = new THREE.Mesh(getSharedUnitPlaneGeo(), signFaceMat);
    signFace.scale.set(signW, 0.82, 1);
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
}

let sharedUnitBoxGeo: THREE.BoxGeometry | null = null;
let sharedUnitPlaneGeo: THREE.PlaneGeometry | null = null;
let sharedDiffuserGeo: THREE.CylinderGeometry | null = null;

export function getSharedUnitBoxGeo(): THREE.BoxGeometry {
  if (!sharedUnitBoxGeo) {
    sharedUnitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    sharedUnitBoxGeo.userData.shared = true;
  }
  return sharedUnitBoxGeo;
}

export function getSharedUnitPlaneGeo(): THREE.PlaneGeometry {
  if (!sharedUnitPlaneGeo) {
    sharedUnitPlaneGeo = new THREE.PlaneGeometry(1, 1);
    sharedUnitPlaneGeo.userData.shared = true;
  }
  return sharedUnitPlaneGeo;
}

export function getSharedCeilingDiffuserGeo(): THREE.CylinderGeometry {
  if (!sharedDiffuserGeo) {
    sharedDiffuserGeo = new THREE.CylinderGeometry(0.2, 0.21, 0.03, 14);
    sharedDiffuserGeo.userData.shared = true;
  }
  return sharedDiffuserGeo;
}

export function disposeBuildingExtraSharedGeos(): void {
  if (sharedUnitBoxGeo) {
    sharedUnitBoxGeo.dispose();
    sharedUnitBoxGeo = null;
  }
  if (sharedUnitPlaneGeo) {
    sharedUnitPlaneGeo.dispose();
    sharedUnitPlaneGeo = null;
  }
  if (sharedDiffuserGeo) {
    sharedDiffuserGeo.dispose();
    sharedDiffuserGeo = null;
  }
}

export function appendWindowFrameAndFlowerBox(params: {
  rootBatcher: MaterialGeometryBatcher;
  matParent: THREE.Matrix4;
  matLocal: THREE.Matrix4;
  matCombined: THREE.Matrix4;
  tmpPos: THREE.Vector3;
  tmpEuler: THREE.Euler;
  tmpQuat: THREE.Quaternion;
  tmpScale: THREE.Vector3;
  lib: WorldMaterialLibrary3D;
  fp: BuildingFootprint;
  city: CityId;
  isRes: boolean;
  isInterior: boolean;
  isCommercialStorefront: boolean;
  isExteriorSouthOrEast: boolean;
  inA: boolean;
  inB: boolean;
  tx: number;
  ty: number;
  winW: number;
  winH: number;
  outSign: number;
  trimMat: THREE.Material;
  shutterMat: THREE.Material;
  frameMat: THREE.Material;
  addLocalBoxToParent: (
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
    castShadow?: boolean,
    receiveShadow?: boolean,
    baseAoHeight?: number,
  ) => void;
}): void {
  const {
    rootBatcher,
    matParent,
    matLocal,
    matCombined,
    tmpPos,
    tmpEuler,
    tmpQuat,
    tmpScale,
    lib,
    fp,
    city,
    isRes,
    isInterior,
    isCommercialStorefront,
    isExteriorSouthOrEast,
    inA,
    inB,
    tx,
    ty,
    winW,
    winH,
    outSign,
    trimMat,
    shutterMat,
    frameMat,
    addLocalBoxToParent,
  } = params;

  if (isCommercialStorefront) {
    // Recessed warm-lit interior shelf backdrop behind commercial glass (reads like lived-in shop interior)
    addLocalBoxToParent(
      rootBatcher,
      matParent,
      winW - 0.08,
      winH - 0.08,
      0.02,
      0,
      0,
      -outSign * 0.16,
      lib.getColorMaterial(0x3a3228, 0.88),
      isExteriorSouthOrEast,
    );
    for (const sy of [-0.35, 0.18]) {
      addLocalBoxToParent(
        rootBatcher,
        matParent,
        winW - 0.16,
        0.06,
        0.12,
        0,
        sy,
        -outSign * 0.11,
        lib.woodTrim,
        isExteriorSouthOrEast,
      );
    }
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
        lib.getColorMaterial(bx < 0 ? 0xd99b43 : bx > 0 ? 0x6089b8 : 0x5c9b6e, 0.68),
        isExteriorSouthOrEast,
      );
      addLocalBoxToParent(
        rootBatcher,
        matParent,
        0.15,
        0.22,
        0.07,
        bx + 0.04,
        0.32,
        -outSign * 0.1,
        lib.getColorMaterial(bx < 0 ? 0xc27b58 : bx > 0 ? 0x897a66 : 0xb59b67, 0.72),
        isExteriorSouthOrEast,
      );
    }
  }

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

  if (
    !isInterior &&
    !isCommercialStorefront &&
    (fp.style?.windowStyle === 'shuttered' || city === 'vila_aurora' || city === 'porto_sol')
  ) {
    const slatMat = lib.getColorMaterial(0x2a4058, 0.72);
    for (const sideDir of [-1, 1]) {
      const shX = sideDir * (winW * 0.5 + 0.18);
      const shZ = outSign * (WALL_THICK * 0.5 + 0.025);
      addLocalBoxToParent(
        rootBatcher,
        matParent,
        0.28,
        winH + 0.04,
        0.045,
        shX,
        0,
        shZ,
        shutterMat,
        isExteriorSouthOrEast,
        false,
        true,
      );
      if (city === 'porto_sol') {
        for (const ly of [-winH * 0.28, 0, winH * 0.28]) {
          addLocalBoxToParent(
            rootBatcher,
            matParent,
            0.24,
            0.045,
            0.06,
            shX,
            ly,
            shZ,
            slatMat,
            isExteriorSouthOrEast,
            false,
            false,
          );
        }
      }
    }
  }

  if (!isInterior && isRes && city === 'vila_aurora' && inA && !inB && tx % 2 === 0) {
    const boxZ = outSign * (WALL_THICK * 0.5 + 0.06);
    addLocalBoxToParent(
      rootBatcher,
      matParent,
      winW * 0.86,
      0.18,
      0.14,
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
      0.1,
      0,
      -winH * 0.5 - 0.015,
      boxZ,
      lib.getColorMaterial(0x3a2a1e, 0.96),
      isExteriorSouthOrEast,
    );

    const leafPal = [0x3d6938, 0x4a7842, 0x34592e];
    const petalPal = [0xf5efe2, 0xc6b6d8, 0xe2927d, 0xc86b51];
    for (let fi = 0; fi < 3; fi += 1) {
      const h = Math.abs(Math.imul(tx * 17 + ty * 31 + fi * 13, 2654435761)) % 100;
      const fx = -winW * 0.28 + (fi / 2) * winW * 0.56 + ((h % 7) - 3) * 0.012;
      const fz = boxZ + (((h >> 2) % 5) - 2) * 0.014;
      const foliageGeo = new THREE.DodecahedronGeometry(0.088 + (h % 4) * 0.009, 0);
      tmpPos.set(fx, -winH * 0.5 + 0.025 + (h % 3) * 0.01, fz);
      tmpEuler.set(h * 0.07, h * 0.13, h * 0.05, 'XYZ');
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.set(1.38, 0.82, 0.96);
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

      const pColor = petalPal[(tx + fi + (h % 4)) % petalPal.length]!;
      const blossomMat = lib.getColorMaterial(pColor, 0.78);
      for (const [bx, by, bz] of [
        [-0.028, 0.0, 0.014],
        [0.026, 0.012, -0.012],
        [0.002, 0.024, 0.022],
      ] as const) {
        const budGeo = new THREE.SphereGeometry(0.024, 4, 2);
        tmpPos.set(
          fx + (fi === 1 ? 0.022 : -0.018) + bx,
          -winH * 0.5 + 0.078 + (fi % 2) * 0.012 + by,
          fz + (fi === 0 ? 0.022 : -0.014) + bz,
        );
        tmpEuler.set(0, 0, 0, 'XYZ');
        tmpQuat.setFromEuler(tmpEuler);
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
}
