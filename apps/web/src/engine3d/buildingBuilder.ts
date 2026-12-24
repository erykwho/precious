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
import type { FacadeKind, RoofMaterialKind, WorldMaterialLibrary3D } from './worldMaterials';
import { TILE_WORLD_SIZE } from './worldCoords';

export interface BuiltDoorRef {
  key: string;
  pivot: THREE.Group;
  baseRotY: number;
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

export interface BuiltBuilding3D {
  id: string;
  footprint: BuildingFootprint;
  root: THREE.Group;
  roofGroup: THREE.Group;
  cutawayWalls: THREE.Object3D[];
  fullWalls: THREE.Object3D[];
  interiorLight: THREE.PointLight | null;
  interiorBulbs: THREE.MeshStandardMaterial[];
  windowGlassMats: THREE.MeshStandardMaterial[];
  windowNightMeta: WindowNightMeta[];
  sconceMats: THREE.MeshStandardMaterial[];
  sconceSpillMats: THREE.MeshBasicMaterial[];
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
const WALL_THICK = 0.18;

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

/**
 * Scales BoxGeometry UVs proportionally to physical face dimensions in meters
 * so 0.42m window piers and 2.0m wall bays share identical brick/stucco/stone grain density.
 */
function makeWorldUvBox(w: number, h: number, d: number, uvScale = 0.42): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  // Face order in BoxGeometry: +X (d×h), -X (d×h), +Y (w×d), -Y (w×d), +Z (w×h), -Z (w×h)
  const dims: Array<[number, number]> = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f += 1) {
    const [fw, fh] = dims[f]!;
    for (let v = 0; v < 4; v += 1) {
      const idx = f * 4 + v;
      uv.setXY(idx, uv.getX(idx) * fw * uvScale, uv.getY(idx) * fh * uvScale);
    }
  }
  geo.setAttribute('uv1', uv.clone());
  return geo;
}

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

  for (const fp of chunk.buildings) {
    const isRes = isResidentialBuildingKind(fp.kind);
    const city = fp.cityId ?? 'vila_aurora';
    const { wallH, ceilingY, roofMinY } = computeBuildingRoofBounds(fp);
    const cityMats = resolveCityMaterials(fp);

    const root = new THREE.Group();
    const roofGroup = new THREE.Group();
    roofGroup.userData.ceilingY = ceilingY;
    roofGroup.userData.roofMinY = roofMinY;

    const cutawayWalls: THREE.Object3D[] = [];
    const fullWalls: THREE.Object3D[] = [];
    const interiorBulbs: THREE.MeshStandardMaterial[] = [];
    const windowGlassMats: THREE.MeshStandardMaterial[] = [];
    const windowNightMeta: WindowNightMeta[] = [];
    const sconceMats: THREE.MeshStandardMaterial[] = [];
    const sconceSpillMats: THREE.MeshBasicMaterial[] = [];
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
    const shutterMat = lib.getColorMaterial(
      city === 'serra_verde' ? 0x3d4d3a : city === 'porto_sol' ? 0x3b5875 : 0x2f5f4f,
      0.74,
    );
    const baseboardMat = lib.getColorMaterial(city === 'serra_verde' ? 0x5c3c24 : 0xdad2c4, 0.65);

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
    ): THREE.Material | THREE.Material[] => {
      if (isInterior) return intWallMat;
      // BoxGeometry faces: [+X, -X, +Y, -Y, +Z, -Z]
      // For both 'north' (rotY=0) and 'west' (rotY=+PI/2): A lies on local -Z, B lies on local +Z.
      const matPlusZ = inB && !inA ? intWallMat : extWallMat;
      const matMinusZ = inA && !inB ? intWallMat : extWallMat;
      return [extWallMat, extWallMat, trimMat, trimMat, matPlusZ, matMinusZ];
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
      const outSign = inA && !inB ? 1 : -1; // local Z direction facing outdoors

      const addTrimOnInterior = (localZ: number, len: number, h: number, y: number, m: THREE.Material) => {
        const piece = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.04), m);
        piece.position.set(
          ex + (isNorth ? 0 : localZ),
          FLOOR_Y + y,
          ez + (isNorth ? localZ : 0),
        );
        piece.rotation.y = baseRotY;
        root.add(piece);
        if (isExteriorSouthOrEast) cutawayWalls.push(piece);
      };

      const addWainscotExterior = (len: number, xShift = 0) => {
        if (isInterior || cityMats.wainscotKind === 'none') return;
        const wMat =
          cityMats.wainscotKind === 'alpine_stone'
            ? lib.alpineStoneBase
            : cityMats.wainscotKind === 'brick'
              ? lib.brickBase
              : lib.stoneTrim;
        const wh = cityMats.wainscotH;
        const band = new THREE.Mesh(makeWorldUvBox(len, wh, 0.05, 0.45), wMat);
        const lz = outSign * (WALL_THICK * 0.5 + 0.015);
        band.position.set(
          ex + (isNorth ? xShift : lz),
          FLOOR_Y + wh * 0.5,
          ez + (isNorth ? lz : xShift),
        );
        band.rotation.y = baseRotY;
        band.receiveShadow = true;
        root.add(band);
        if (isExteriorSouthOrEast) cutawayWalls.push(band);
      };

      const addWallBay = (wLen: number, h: number, yBottom: number, xShift = 0, addMolding = false) => {
        const mesh = new THREE.Mesh(makeWorldUvBox(wLen, h, WALL_THICK, 0.42), wallMats);
        mesh.position.set(
          ex + (isNorth ? xShift : 0),
          FLOOR_Y + yBottom + h * 0.5,
          ez + (isNorth ? 0 : xShift),
        );
        mesh.rotation.y = baseRotY;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        root.add(mesh);
        fullWalls.push(mesh);
        if (isExteriorSouthOrEast) cutawayWalls.push(mesh);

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
        const segLen = isInterior ? TILE_WORLD_SIZE : TILE_WORLD_SIZE + WALL_THICK * 0.5;
        addWallBay(segLen, wallH, 0, 0, true);
        addWainscotExterior(segLen, 0);
      } else if (edge === 'window') {
        const isCommercialStorefront = !isRes && !isInterior && inA && !inB && fp.kind !== 'gas_station';
        const winW = isCommercialStorefront ? 1.56 : 1.18;
        const winBot = isCommercialStorefront ? 0.55 : 0.94;
        const winH = isCommercialStorefront ? 2.08 : 1.24;
        const winTop = winBot + winH;
        const pierW = (TILE_WORLD_SIZE - winW) * 0.5 + 0.06;
        const pierShift = winW * 0.5 + (TILE_WORLD_SIZE - winW) * 0.25;

        addWallBay(TILE_WORLD_SIZE + WALL_THICK * 0.4, winBot, 0, 0, false);
        addWallBay(TILE_WORLD_SIZE + WALL_THICK * 0.4, wallH - winTop, winTop, 0, false);
        addWallBay(pierW, winH, winBot, -pierShift, false);
        addWallBay(pierW, winH, winBot, pierShift, false);

        if (!isInterior && cityMats.wainscotKind !== 'none' && winBot > 0.35) {
          addWainscotExterior(TILE_WORLD_SIZE + 0.08, 0);
        }

        // Recessed window glass + deterministic warm night glow (keep ~20% neighbor windows dark!)
        const wHash = (((tx * 73856093) ^ (ty * 19349663) ^ (isNorth ? 11 : 37)) >>> 0) / 4294967296;
        const alwaysLit = fp.kind === 'player_home' || !isRes;
        const litAtNight = alwaysLit || wHash > 0.22;
        const warmthHex = wHash > 0.6 ? 0xffe2a8 : 0xffca6e;
        const nightIntensity = isCommercialStorefront ? 1.18 + wHash * 0.24 : 1.2 + wHash * 0.22;
        const glassMat = new THREE.MeshStandardMaterial({
          color: isCommercialStorefront ? 0x223244 : 0x9ac6e6,
          emissive: warmthHex,
          emissiveIntensity: 0.04,
          roughness: 0.08,
          metalness: 0.32,
          envMapIntensity: 1.35,
          transparent: true,
          opacity: isCommercialStorefront ? 0.46 : 0.62,
        });
        windowGlassMats.push(glassMat);
        windowNightMeta.push({ mat: glassMat, litAtNight, nightIntensity });

        const winCenterY = FLOOR_Y + winBot + winH * 0.5;
        const glassGroup = new THREE.Group();
        glassGroup.position.set(ex, winCenterY, ez);
        glassGroup.rotation.y = baseRotY;

        const glass = new THREE.Mesh(new THREE.BoxGeometry(winW, winH, 0.04), glassMat);
        glass.position.z = -outSign * 0.03;
        glassGroup.add(glass);

        // Dark storefront display interior alcove backing
        if (isCommercialStorefront) {
          const alcove = new THREE.Mesh(
            new THREE.BoxGeometry(winW - 0.08, winH - 0.08, 0.02),
            lib.getColorMaterial(0x1f2630, 0.85),
          );
          alcove.position.z = -outSign * 0.16;
          glassGroup.add(alcove);
          const shelf = new THREE.Mesh(
            new THREE.BoxGeometry(winW - 0.16, 0.06, 0.12),
            lib.woodTrim,
          );
          shelf.position.set(0, -0.35, -outSign * 0.11);
          glassGroup.add(shelf);
          for (const bx of [-0.36, 0, 0.36]) {
            const box = new THREE.Mesh(
              new THREE.BoxGeometry(0.18, 0.28, 0.08),
              lib.getColorMaterial(bx < 0 ? 0xd97706 : bx > 0 ? 0x2563eb : 0x16a34a, 0.65),
            );
            box.position.set(bx, -0.18, -outSign * 0.1);
            glassGroup.add(box);
          }
        }

        // Frame: projecting sill ledge, lintel header, side jambs, mullions
        const sill = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.16, 0.09, WALL_THICK + 0.12), trimMat);
        sill.position.set(0, -winH * 0.5 - 0.02, outSign * 0.04);
        sill.castShadow = true;
        glassGroup.add(sill);

        const lintel = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.16, 0.12, WALL_THICK + 0.08), trimMat);
        lintel.position.set(0, winH * 0.5 + 0.03, outSign * 0.02);
        lintel.castShadow = true;
        glassGroup.add(lintel);

        for (const sx of [-winW * 0.5, winW * 0.5]) {
          const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.08, winH, WALL_THICK + 0.03), trimMat);
          jamb.position.set(sx, 0, 0);
          glassGroup.add(jamb);
        }

        // Mullions
        const hBar = new THREE.Mesh(new THREE.BoxGeometry(winW, 0.05, 0.06), trimMat);
        glassGroup.add(hBar);
        const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, winH, 0.06), trimMat);
        glassGroup.add(vBar);

        // Louvered exterior shutters (Vila Aurora / 'shuttered' style)
        if (!isInterior && !isCommercialStorefront && (fp.style?.windowStyle === 'shuttered' || city === 'vila_aurora')) {
          for (const sideDir of [-1, 1]) {
            const sh = new THREE.Mesh(new THREE.BoxGeometry(0.28, winH + 0.04, 0.045), shutterMat);
            sh.position.set(sideDir * (winW * 0.5 + 0.18), 0, outSign * (WALL_THICK * 0.5 + 0.025));
            sh.castShadow = true;
            glassGroup.add(sh);
          }
        }

        // Charming flower box under Vila Aurora residential south windows
        if (!isInterior && isRes && city === 'vila_aurora' && inA && !inB && tx % 2 === 0) {
          const fBox = new THREE.Mesh(new THREE.BoxGeometry(winW * 0.85, 0.18, 0.22), frameMat);
          fBox.position.set(0, -winH * 0.5 - 0.1, outSign * (WALL_THICK * 0.5 + 0.1));
          glassGroup.add(fBox);
          for (let fi = -2; fi <= 2; fi += 1) {
            const leaf = new THREE.Mesh(
              new THREE.SphereGeometry(0.09, 6, 5),
              lib.getColorMaterial(fi % 2 === 0 ? 0x3b7a38 : 0xe11d48, 0.85),
            );
            leaf.position.set(fi * 0.18, -winH * 0.5 + 0.01, outSign * (WALL_THICK * 0.5 + 0.1));
            glassGroup.add(leaf);
          }
        }

        // Arched molding accent
        if (fp.style?.windowStyle === 'arched' && !isCommercialStorefront) {
          const arch = new THREE.Mesh(
            new THREE.CylinderGeometry(winW * 0.52, winW * 0.52, 0.06, 12, 1, false, 0, Math.PI),
            trimMat,
          );
          arch.rotation.x = Math.PI / 2;
          arch.rotation.z = Math.PI / 2;
          arch.position.set(0, winH * 0.45, outSign * 0.07);
          glassGroup.add(arch);
        }

        // Interior 3D curtain panels (visible & expanded when edge is in closedCurtains)
        const curtains: THREE.Mesh[] = [];
        const curtainMat = lib.getColorMaterial(0xe6dccb, 0.94);
        for (const sideDir of [-1, 1]) {
          const c = new THREE.Mesh(new THREE.BoxGeometry(winW * 0.48, winH + 0.1, 0.03), curtainMat);
          c.position.set(sideDir * (winW * 0.38), -0.02, -outSign * (WALL_THICK * 0.5 + 0.04));
          c.scale.x = 0.35; // tucked neatly open by default
          glassGroup.add(c);
          curtains.push(c);
        }

        root.add(glassGroup);
        if (isExteriorSouthOrEast) cutawayWalls.push(glassGroup);
        windows.push({ key: eKey, curtains, glass, basePosZ: glass.position.z });
      } else if (edge === 'door_closed' || edge === 'door_open' || edge === 'door_locked') {
        const doorW = 1.08;
        const doorH = 2.18;
        const sideW = (TILE_WORLD_SIZE - doorW) * 0.5 + 0.06;
        const shift = doorW * 0.5 + (TILE_WORLD_SIZE - doorW) * 0.25;

        addWallBay(sideW, wallH, 0, -shift, false);
        addWallBay(sideW, wallH, 0, shift, false);
        addWallBay(doorW + 0.08, wallH - doorH, doorH, 0, false);

        if (!isInterior && cityMats.wainscotKind !== 'none') {
          addWainscotExterior(sideW, -shift);
          addWainscotExterior(sideW, shift);
        }

        // 3-piece solid door casing + threshold sill
        const casingGroup = new THREE.Group();
        casingGroup.position.set(ex, FLOOR_Y, ez);
        casingGroup.rotation.y = baseRotY;
        const header = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.2, 0.11, WALL_THICK + 0.08), frameMat);
        header.position.set(0, doorH + 0.03, 0);
        header.castShadow = true;
        casingGroup.add(header);
        for (const sd of [-1, 1]) {
          const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.09, doorH + 0.04, WALL_THICK + 0.06), frameMat);
          jamb.position.set(sd * (doorW * 0.5 + 0.02), doorH * 0.5, 0);
          casingGroup.add(jamb);
        }
        const sill = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.2, 0.04, WALL_THICK + 0.12), lib.stoneTrim);
        sill.position.set(0, 0.02, 0);
        casingGroup.add(sill);

        // Warm iron wall-lantern sconces flanking exterior entry door (Serra Verde & Aurora)
        if (!isInterior && inA && !inB && (city === 'serra_verde' || fp.kind === 'player_home')) {
          const sx = doorW * 0.5 + 0.28;
          const sz = WALL_THICK * 0.5 + 0.12;
          const backplate = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.24, 0.04), lib.ironDark);
          backplate.position.set(sx, 1.85, WALL_THICK * 0.5 + 0.02);
          casingGroup.add(backplate);
          const cap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.16), lib.ironDark);
          cap.position.set(sx, 1.95, sz);
          casingGroup.add(cap);
          const sconceMat = new THREE.MeshStandardMaterial({
            color: 0xfef3c7,
            emissive: 0xffc864,
            emissiveIntensity: 0.1,
          });
          sconceMats.push(sconceMat);
          const lens = new THREE.Mesh(
            new THREE.BoxGeometry(0.1, 0.15, 0.1),
            sconceMat,
          );
          lens.position.set(sx, 1.85, sz);
          casingGroup.add(lens);

          // Small warm amber ground spill decal on porch/walkway below sconce
          const spillAssets = getWarmSpillAssets();
          const spillMat = new THREE.MeshBasicMaterial({
            map: spillAssets.tex,
            color: 0xffc868,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -3,
          });
          sconceSpillMats.push(spillMat);
          const spill = new THREE.Mesh(spillAssets.geo, spillMat);
          spill.scale.set(2.6, 1, 2.6);
          spill.position.set(sx, 0.06, sz + 0.55);
          spill.visible = false;
          spill.renderOrder = 2;
          casingGroup.add(spill);
          spillMat.userData.mesh = spill;
        }

        root.add(casingGroup);
        if (isExteriorSouthOrEast) cutawayWalls.push(casingGroup);

        // Hinged door pivot with raised panels, glass inset, brass hinges & lever handles on both sides
        const pivot = new THREE.Group();
        pivot.position.set(
          ex + (isNorth ? -doorW * 0.5 : 0),
          FLOOR_Y,
          ez + (isNorth ? 0 : -doorW * 0.5),
        );
        pivot.rotation.y = baseRotY;

        const leaf = new THREE.Mesh(new THREE.BoxGeometry(doorW - 0.02, doorH - 0.02, 0.075), doorMat);
        leaf.position.set(doorW * 0.5, doorH * 0.5, 0);
        leaf.castShadow = true;
        pivot.add(leaf);

        const brassMat = lib.getColorMaterial(0xdca848, 0.25, 0.88);
        // Raised recessed panel moldings or storefront glass pane
        if (fp.style?.doorStyle === 'glass' || (!isRes && !isInterior)) {
          const dg = new THREE.Mesh(
            new THREE.BoxGeometry(doorW * 0.62, doorH * 0.52, 0.088),
            lib.glassArchitectural,
          );
          dg.position.set(doorW * 0.5, 1.38, 0);
          pivot.add(dg);
        } else {
          for (const py of [0.58, 1.48]) {
            for (const px of [doorW * 0.3, doorW * 0.7]) {
              const pnl = new THREE.Mesh(
                new THREE.BoxGeometry(0.32, 0.56, 0.095),
                lib.getColorMaterial(doorHex, 0.64, 0.04),
              );
              pnl.position.set(px, py, 0);
              pivot.add(pnl);
            }
          }
        }
        // Brass hinges on left pivot edge
        for (const hy of [0.42, 1.12, 1.82]) {
          const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.09, 6), brassMat);
          hinge.position.set(0.02, hy, 0.045);
          pivot.add(hinge);
        }
        // Lever handles on BOTH sides
        for (const side of [-1, 1]) {
          const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.016), brassMat);
          plate.position.set(doorW - 0.13, 1.0, side * 0.048);
          pivot.add(plate);
          const lever = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.03), brassMat);
          lever.position.set(doorW - 0.17, 1.02, side * 0.072);
          pivot.add(lever);
        }

        let lockBadge: THREE.Mesh | undefined;
        if (edge === 'door_locked') {
          lockBadge = new THREE.Mesh(
            new THREE.BoxGeometry(0.12, 0.16, 0.04),
            lib.getColorMaterial(0xb91c1c, 0.35),
          );
          lockBadge.position.set(doorW - 0.13, 1.18, 0.068);
          pivot.add(lockBadge);
        }

        root.add(pivot);
        doors.push({
          key: eKey,
          pivot,
          baseRotY,
          isOpen: edge === 'door_open',
          isLocked: edge === 'door_locked',
          lockBadge,
        });
      }
    };

    // Resolve ALL building edges directly from getFixedWorld() (fixes ALL 42 cross-chunk buildings!)
    const geomData = resolveBuildingGeometryData(fp);
    for (const e of geomData.edges) {
      addEdgeWall(e.tx, e.ty, e.side, e.edge, e.inA, e.inB, e.isInterior);
    }

    // Add vertical corner quoins / timber posts at every convex exterior corner (eliminates hairline seams!)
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
          const post = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, wallH + 0.02, 0.24),
            cornerMat,
          );
          post.position.set(cx, FLOOR_Y + wallH * 0.5, cz);
          post.castShadow = true;
          post.receiveShadow = true;
          root.add(post);
          if (ty === fp.maxTy + 1 || tx === fp.maxTx + 1) {
            cutawayWalls.push(post);
          }
        }
      }
    }

    // Add ALL furniture belonging to this building across chunk boundaries!
    for (const furn of geomData.furniture) {
      root.add(buildFurnitureMesh3D(furn, lib));
    }

    // Downward-facing drywall ceiling slab strictly BELOW roof open bottom (fixes terracotta leak!)
    // Slight warm emissive bounce offsets green HemisphereLight groundColor hitting -Y ceiling normals.
    const ceilMat = new THREE.MeshStandardMaterial({
      color: 0xeae5db,
      map: lib.drywall.map,
      normalMap: lib.drywall.normalMap,
      emissive: 0xd8d0c2,
      emissiveIntensity: 0.24,
      roughness: 0.94,
      metalness: 0.0,
    });
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(widthM - 0.06, depthM - 0.06),
      ceilMat,
    );
    ceiling.rotation.x = Math.PI / 2; // normal points -Y downward toward floor!
    ceiling.position.set(centerWorldX, ceilingY, centerWorldZ);
    ceiling.receiveShadow = false;
    roofGroup.add(ceiling);

    // Flush-mount recessed ceiling fixture (subtle matte ring + frosted warm diffuser)
    const fixtureRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.28, 0.04, 16),
      lib.brushedMetal,
    );
    fixtureRing.position.set(centerWorldX, ceilingY - 0.02, centerWorldZ);
    roofGroup.add(fixtureRing);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xffd17a,
      emissiveIntensity: 0.16,
      roughness: 0.45,
    });
    interiorBulbs.push(bulbMat);
    const diffuser = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.21, 0.03, 14), bulbMat);
    diffuser.position.set(centerWorldX, ceilingY - 0.04, centerWorldZ);
    roofGroup.add(diffuser);

    let interiorLight: THREE.PointLight | null = null;
    if (
      fp.kind === 'player_home' ||
      fp.kind === 'market_building' ||
      fp.kind === 'work_building' ||
      fp.kind === 'cafe' ||
      fp.kind === 'clinic' ||
      fp.kind === 'bakery' ||
      fp.kind === 'bookstore'
    ) {
      interiorLight = new THREE.PointLight(0xffe1a8, 0, Math.max(widthM, depthM) * 1.65, 1.0);
      // Shift player_home light slightly south into open living room to prevent hotspot on dividing wall
      const lightOffsetZ = fp.kind === 'player_home' ? 1.15 : 0;
      interiorLight.position.set(centerWorldX, ceilingY - 0.72, centerWorldZ + lightOffsetZ);
      interiorLight.castShadow = false;
      root.add(interiorLight);
    }

    // Distinct 3-city roof architecture (strictly >= roofMinY above ceilingY!)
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
        const slopeMesh = new THREE.Mesh(slopes, roofMat);
        slopeMesh.position.set(centerWorldX, roofMinY, centerWorldZ);
        slopeMesh.castShadow = true;
        slopeMesh.receiveShadow = true;
        roofGroup.add(slopeMesh);

        const gableMesh = new THREE.Mesh(gables, extWallMat);
        gableMesh.position.set(centerWorldX, roofMinY, centerWorldZ);
        gableMesh.castShadow = true;
        roofGroup.add(gableMesh);

        // Exposed projecting cedar ridge & purlin beams
        const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(rw + 0.16, 0.2, 0.2), lib.cedarTimber);
        ridgeBeam.position.set(centerWorldX, roofMinY + roofH, centerWorldZ);
        roofGroup.add(ridgeBeam);
        for (const sz of [-1, 1]) {
          const fascia = new THREE.Mesh(new THREE.BoxGeometry(rw + 0.08, 0.18, 0.1), lib.cedarTimber);
          fascia.position.set(centerWorldX, roofMinY - 0.04, centerWorldZ + sz * rd * 0.5);
          roofGroup.add(fascia);
        }
      } else {
        const hipGeo = makeOpenHipRoofGeometry(rw, rd, roofH);
        const hipMesh = new THREE.Mesh(hipGeo, roofMat);
        hipMesh.position.set(centerWorldX, roofMinY, centerWorldZ);
        hipMesh.castShadow = true;
        hipMesh.receiveShadow = true;
        roofGroup.add(hipMesh);

        // Ridge cap bar
        const rLen = widthM >= depthM ? Math.max(0.2, (rw - rd) * 0.96) : Math.max(0.2, (rd - rw) * 0.96);
        const ridgeCap = new THREE.Mesh(
          widthM >= depthM
            ? new THREE.BoxGeometry(rLen, 0.16, 0.24)
            : new THREE.BoxGeometry(0.24, 0.16, rLen),
          lib.getColorMaterial(cityMats.roofHex, 0.8),
        );
        ridgeCap.position.set(centerWorldX, roofMinY + roofH + 0.02, centerWorldZ);
        roofGroup.add(ridgeCap);

        // Eave fascia + gutter rim around overhang (solid trim box framing open hip edge)
        const fasciaH = 0.18;
        for (const sz of [-1, 1]) {
          const f = new THREE.Mesh(new THREE.BoxGeometry(rw + 0.06, fasciaH, 0.1), trimMat);
          f.position.set(centerWorldX, roofMinY + 0.01, centerWorldZ + sz * rd * 0.5);
          roofGroup.add(f);
        }
        for (const sx of [-1, 1]) {
          const f = new THREE.Mesh(new THREE.BoxGeometry(0.1, fasciaH, rd + 0.06), trimMat);
          f.position.set(centerWorldX + sx * rw * 0.5, roofMinY + 0.01, centerWorldZ);
          roofGroup.add(f);
        }
      }

      // Eave soffit underside ring closing overhang cleanly above wallTopY
      const soffit = new THREE.Mesh(
        new THREE.BoxGeometry(rw, 0.04, rd),
        city === 'serra_verde' ? lib.cedarTimber : trimMat,
      );
      soffit.position.set(centerWorldX, roofMinY - 0.01, centerWorldZ);
      // Hollow out soffit? Actually soffit at roofMinY (wallTopY+0.03) sits strictly ABOVE ceilingY (wallTopY-0.015),
      // so looking up from inside rooms you strictly see pure white drywall ceiling!
      roofGroup.add(soffit);

      // Corner rainwater downspout pipes
      for (const sx of [-1, 1]) {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, wallH, 7), lib.darkTrim);
        pipe.position.set(
          centerWorldX + sx * (widthM * 0.5 + 0.09),
          FLOOR_Y + wallH * 0.5,
          minZ - 0.09,
        );
        root.add(pipe);
      }

      // Chimney (brick for Aurora, stone with slate rain cap for Serra Verde)
      if (fp.exterior?.rooftopFeatures?.includes('chimney') || fp.kind === 'player_home' || city === 'serra_verde') {
        const chMat = city === 'serra_verde' ? lib.alpineStoneBase : lib.brickBase;
        const ch = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.55, 0.72), chMat);
        ch.position.set(
          centerWorldX + widthM * 0.24,
          roofMinY + roofH * 0.72,
          centerWorldZ - depthM * 0.16,
        );
        ch.castShadow = true;
        roofGroup.add(ch);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.12, 0.88), lib.stoneTrim);
        cap.position.set(ch.position.x, ch.position.y + 0.8, ch.position.z);
        roofGroup.add(cap);
      }

      // Colonial / Alpine front porch on player_home or houses with hasPorch
      if (fp.kind === 'player_home' || fp.exterior?.hasPorch) {
        const doorX = fp.doorTile.tx * TILE_WORLD_SIZE;
        const porchW = 2.6;
        const porchD = 1.15;
        const step = new THREE.Mesh(new THREE.BoxGeometry(porchW, 0.16, porchD), lib.stoneTrim);
        step.position.set(doorX, 0.14, maxZ + porchD * 0.5);
        step.receiveShadow = true;
        root.add(step);

        const pPostMat = city === 'serra_verde' ? lib.cedarTimber : lib.whiteTrim;
        for (const ox of [-porchW * 0.44, porchW * 0.44]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.55, 0.12), pPostMat);
          post.position.set(doorX + ox, 0.22 + 1.275, maxZ + porchD - 0.12);
          post.castShadow = true;
          roofGroup.add(post);
        }
        const pRoof = new THREE.Mesh(
          new THREE.BoxGeometry(porchW + 0.3, 0.14, porchD + 0.3),
          lib.getRoofMaterial(cityMats.roofKind, cityMats.roofHex),
        );
        pRoof.position.set(doorX, 2.82, maxZ + porchD * 0.5);
        pRoof.rotation.x = 0.22;
        pRoof.castShadow = true;
        roofGroup.add(pRoof);

        if (city === 'serra_verde') {
          for (const ox of [-porchW * 0.36, porchW * 0.36]) {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.08), lib.cedarTimber);
            rail.position.set(doorX + ox, 0.92, maxZ + porchD - 0.12);
            roofGroup.add(rail);
          }
        }
      }
    } else {
      // Commercial flat gravel roof with stepped parapet & stone coping cap
      const deck = new THREE.Mesh(
        makeWorldUvBox(widthM + 0.32, 0.22, depthM + 0.32, 0.25),
        lib.roofFlat,
      );
      deck.position.set(centerWorldX, roofMinY + 0.11, centerWorldZ);
      deck.castShadow = true;
      deck.receiveShadow = true;
      roofGroup.add(deck);

      const pH = 0.46;
      const copingMat = lib.stoneTrim;
      const addParapet = (w: number, d: number, x: number, z: number) => {
        const p = new THREE.Mesh(makeWorldUvBox(w, pH, d, 0.4), extWallMat);
        p.position.set(x, roofMinY + 0.22 + pH * 0.5, z);
        p.castShadow = true;
        roofGroup.add(p);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.08, d + 0.08), copingMat);
        cap.position.set(x, roofMinY + 0.22 + pH + 0.04, z);
        roofGroup.add(cap);
      };
      addParapet(widthM + 0.36, 0.24, centerWorldX, minZ - 0.08);
      addParapet(widthM + 0.36, 0.24, centerWorldX, maxZ + 0.08);
      addParapet(0.24, depthM + 0.36, minX - 0.08, centerWorldZ);
      addParapet(0.24, depthM + 0.36, maxX + 0.08, centerWorldZ);

      // Rooftop features (AC units with fan grills, exhaust vents, skylights, solar panels)
      const features = fp.exterior?.rooftopFeatures ?? ['ac_unit', 'vent'];
      const roofTop = roofMinY + 0.22;
      if (features.includes('ac_unit')) {
        const ac = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.65, 0.92), lib.brushedMetal);
        ac.position.set(centerWorldX - widthM * 0.2, roofTop + 0.325, centerWorldZ - depthM * 0.14);
        ac.castShadow = true;
        roofGroup.add(ac);
        const grill = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 12), lib.ironDark);
        grill.position.set(ac.position.x, ac.position.y + 0.34, ac.position.z);
        roofGroup.add(grill);
      }
      if (features.includes('vent')) {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.55, 10), lib.darkTrim);
        pipe.position.set(centerWorldX + widthM * 0.22, roofTop + 0.275, centerWorldZ - depthM * 0.2);
        roofGroup.add(pipe);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.16, 10), lib.brushedMetal);
        cap.position.set(pipe.position.x, pipe.position.y + 0.32, pipe.position.z);
        roofGroup.add(cap);
      }
      if (features.includes('skylight')) {
        const skFrame = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.22, 1.5), lib.darkTrim);
        skFrame.position.set(centerWorldX, roofTop + 0.11, centerWorldZ);
        roofGroup.add(skFrame);
        const skGlass = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.08, 1.26), lib.glassArchitectural);
        skGlass.position.set(centerWorldX, roofTop + 0.24, centerWorldZ);
        roofGroup.add(skGlass);
      }
      if (features.includes('solar_panel')) {
        const sp = new THREE.Mesh(
          new THREE.BoxGeometry(2.4, 0.08, 1.3),
          lib.getColorMaterial(0x1e3a8a, 0.22, 0.65),
        );
        sp.position.set(centerWorldX + widthM * 0.16, roofTop + 0.45, centerWorldZ + depthM * 0.12);
        sp.rotation.x = 0.35;
        sp.castShadow = true;
        roofGroup.add(sp);
      }

      // Gas station drive-through steel canopy extending south over fuel_pump forecourt!
      if (fp.exterior?.hasCanopy) {
        const canW = Math.max(widthM + 1.4, 9.2);
        const canD = 5.4;
        const canZ = maxZ + 3.4;
        const canY = FLOOR_Y + 4.35;
        const canDeck = new THREE.Mesh(new THREE.BoxGeometry(canW, 0.48, canD), lib.whiteTrim);
        canDeck.position.set(centerWorldX, canY, canZ);
        canDeck.castShadow = true;
        canDeck.receiveShadow = true;
        root.add(canDeck);

        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(canW + 0.06, 0.2, canD + 0.06),
          lib.getColorMaterial(fp.exterior.signColor ?? 0xdc2626, 0.42),
        );
        stripe.position.set(centerWorldX, canY + 0.08, canZ);
        root.add(stripe);

        for (const sx of [-canW * 0.4, canW * 0.4]) {
          const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.85, 10), lib.getColorMaterial(0xfacc15, 0.55));
          bollard.position.set(centerWorldX + sx, 0.56, canZ);
          root.add(bollard);
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.26, canY - 0.1, 0.26), lib.whiteTrim);
          col.position.set(centerWorldX + sx, (canY - 0.1) * 0.5 + 0.14, canZ);
          col.castShadow = true;
          root.add(col);
        }
        // Under-canopy recessed LED strip panels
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
        // BRACKETED Striped commercial awning (wall ledger rail, end-caps, valance, diagonal iron struts — ZERO floating!)
        const awningColor = fp.exterior?.awningColor ?? 0x059669;
        const awningStripe = fp.exterior?.awningStripeColor ?? 0xf8fafc;
        const awningW = Math.min(widthM - 0.6, 5.2);
        const awningD = 1.32;
        const awningY = FLOOR_Y + 2.52;
        const awningTex = lib.getAwningTexture(awningColor, awningStripe);
        const awningMat = new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.78 });
        awningMat.userData.shared = false;

        // Mounting wall ledger bar
        const ledger = new THREE.Mesh(new THREE.BoxGeometry(awningW + 0.12, 0.1, 0.1), lib.ironDark);
        ledger.position.set(centerWorldX, awningY + 0.19, maxZ + 0.08);
        root.add(ledger);

        // Sloped striped canopy
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(awningW, 0.08, awningD), awningMat);
        canopy.position.set(centerWorldX, awningY, maxZ + awningD * 0.5 + 0.06);
        canopy.rotation.x = 0.28;
        canopy.castShadow = true;
        root.add(canopy);

        // Front drop valance
        const valance = new THREE.Mesh(new THREE.BoxGeometry(awningW, 0.24, 0.05), awningMat);
        valance.position.set(centerWorldX, awningY - 0.26, maxZ + awningD + 0.02);
        root.add(valance);

        // Triangular end-cap side flaps + wrought-iron diagonal support struts anchored cleanly to facade!
        for (const sx of [-1, 1]) {
          const endX = centerWorldX + sx * (awningW * 0.5 - 0.03);
          const cap = new THREE.Mesh(
            new THREE.BoxGeometry(0.05, 0.34, awningD * 0.92),
            lib.getColorMaterial(awningColor, 0.78),
          );
          cap.position.set(endX, awningY - 0.06, maxZ + awningD * 0.48 + 0.06);
          root.add(cap);
        }
        const strutCount = awningW > 3.6 ? 3 : 2;
        for (let i = 0; i < strutCount; i += 1) {
          const sx =
            strutCount === 2
              ? (i === 0 ? -1 : 1) * (awningW * 0.42)
              : (i - 1) * (awningW * 0.4);
          const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.32, 6), lib.ironDark);
          strut.position.set(centerWorldX + sx, awningY - 0.34, maxZ + awningD * 0.48 + 0.04);
          strut.rotation.x = 1.1;
          root.add(strut);
        }
      }

      // Framed lit commercial signboard with mounting brackets + gooseneck downlights
      const signLabel = fp.exterior?.signText ?? fp.name;
      const signBg = fp.exterior?.signColor ?? fp.exterior?.awningColor ?? 0x1e3a5f;
      const signTex = lib.getShopSignTexture(signLabel, signBg);
      const signW = Math.min(widthM - 0.4, 4.6);
      const signY = FLOOR_Y + wallH + 0.08;
      const signFrame = new THREE.Mesh(new THREE.BoxGeometry(signW + 0.16, 0.96, 0.18), lib.ironDark);
      signFrame.position.set(centerWorldX, signY, maxZ + 0.18);
      signFrame.castShadow = true;
      root.add(signFrame);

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

      // Gooseneck sign lamps
      for (const sx of [-signW * 0.3, signW * 0.3]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.36), lib.ironDark);
        arm.position.set(centerWorldX + sx, signY + 0.52, maxZ + 0.34);
        root.add(arm);
        const shade = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.09, 8), lib.ironDark);
        shade.position.set(centerWorldX + sx, signY + 0.46, maxZ + 0.5);
        root.add(shade);
      }
    }

    root.add(roofGroup);

    results.push({
      id: fp.id,
      footprint: fp,
      root,
      roofGroup,
      cutawayWalls,
      fullWalls,
      interiorLight,
      interiorBulbs,
      windowGlassMats,
      windowNightMeta,
      sconceMats,
      sconceSpillMats,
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
    const cutaway = isIsometric && activeBuildingId === b.id;
    b.roofGroup.visible = !cutaway;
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
    const isPlayerInside = activeBuildingId === b.id;
    const targetLightIntensity = anyRoomLit
      ? 3.4 + lightsOnFactor * 1.2
      : isPlayerInside
        ? 0.45 + lightsOnFactor * 2.1
        : lightsOnFactor > 0.25
          ? 2.2 * lightsOnFactor
          : 0;

    if (b.interiorLight) {
      b.interiorLight.intensity +=
        (targetLightIntensity - b.interiorLight.intensity) * Math.min(1, dt * 8);
    }
    for (const bm of b.interiorBulbs) {
      bm.emissiveIntensity = anyRoomLit ? 1.15 : isPlayerInside ? 0.45 : 0.12;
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
      sm.emissiveIntensity = 0.1 + lightsOnFactor * 1.45; // -> 1.55 restrained warm HDR night
    }
    for (const ssm of b.sconceSpillMats) {
      ssm.opacity = lightsOnFactor * 0.34;
      const parentObj = ssm.userData.mesh as THREE.Mesh | undefined;
      if (parentObj) parentObj.visible = lightsOnFactor > 0.02;
    }
    for (const sgn of b.shopSignMats) {
      sgn.emissiveIntensity = 0.06 + lightsOnFactor * 1.08; // -> 1.14 HDR night
    }
    for (const cm of b.canopyLedMats) {
      cm.emissiveIntensity = 0.16 + lightsOnFactor * 1.32; // -> 1.48 crisp canopy LED
    }

    for (const d of b.doors) {
      const openNow = openDoors.has(d.key);
      const lockedNow = lockedDoors.has(d.key);
      d.isOpen = openNow;
      d.isLocked = lockedNow;
      const targetRot = d.baseRotY + (openNow ? Math.PI * 0.48 : 0);
      d.pivot.rotation.y += (targetRot - d.pivot.rotation.y) * Math.min(1, dt * 10);
      if (d.lockBadge) {
        d.lockBadge.visible = lockedNow;
      }
    }

    for (const win of b.windows) {
      const isClosed = closedCurtains?.has(win.key) ?? false;
      const isOpen = openWindows?.has(win.key) ?? false;
      for (const c of win.curtains) {
        const targetSx = isClosed ? 1.05 : 0.32;
        c.scale.x += (targetSx - c.scale.x) * Math.min(1, dt * 10);
      }
      win.glass.position.y += ((isOpen ? 0.35 : 0) - win.glass.position.y) * Math.min(1, dt * 8);
    }
  }
}
