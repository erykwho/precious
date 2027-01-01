import * as THREE from 'three';
import {
  Chunk,
  EdgeKind,
  edgeKey,
  getFixedWorld,
  isResidentialBuildingKind,
} from '@precious/core';
import {
  DOOR_JAMB_INNER_X,
  DOOR_PIER_SHIFT,
  DOOR_SIDE_WIDTH,
  DOOR_WIDTH,
  FLOOR_Y,
  PORCH_DEPTH,
  PORCH_ROOF_DEPTH,
  PORCH_ROOF_THICKNESS,
  PORCH_ROOF_TILT,
  WALL_THICK,
  appendWindowFrameAndFlowerBox,
  buildBuildingRoofAndExtras,
  computeBuildingRoofBounds,
  computePorchRoofBackBottomZ,
  computePorchRoofCenterZ,
  decomposeOccupiedRects,
  disposeBuildingExtraSharedGeos,
  getSharedCeilingDiffuserGeo,
  getSharedUnitBoxGeo,
  getSharedUnitPlaneGeo,
  isUnderExteriorCanopy,
  pickLargestRect,
  resolveBuildingGeometryData,
  resolveCityMaterials,
} from './buildingExteriorExtras';
import {
  BuiltBuilding3D,
  BuiltDoorRef,
  BuiltWindowRef,
  InteriorLightAnchor,
  WindowNightMeta,
  updateBuildingsState,
} from './buildingStateSync';
import { buildFurnitureMesh3D } from './furnitureBuilder3d';
import { MaterialGeometryBatcher, composeBoxMatrix } from './geometryBatch';
import { DETAIL_RENDER_LAYER, setObjectLayerRecursive } from './perfScheduler';
import type { WorldMaterialLibrary3D } from './worldMaterials';
import { TILE_WORLD_SIZE } from './worldCoords';

export type {
  BuiltBuilding3D,
  BuiltDoorRef,
  BuiltWindowRef,
  InteriorLightAnchor,
  WindowNightMeta,
};
export {
  DOOR_JAMB_INNER_X,
  DOOR_PIER_SHIFT,
  DOOR_SIDE_WIDTH,
  DOOR_WIDTH,
  PORCH_DEPTH,
  PORCH_ROOF_DEPTH,
  PORCH_ROOF_THICKNESS,
  PORCH_ROOF_TILT,
  WALL_THICK,
  computeBuildingRoofBounds,
  computePorchRoofBackBottomZ,
  computePorchRoofCenterZ,
  isUnderExteriorCanopy,
  resolveBuildingGeometryData,
  updateBuildingsState,
};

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
  disposeBuildingExtraSharedGeos();
}

// Roof geometry builders, city materials, and cross-chunk resolution live in buildingExteriorExtras.ts.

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

  // Chunk-scoped static exterior batcher merges ALL non-cutaway walls/trims/frames & locked roofs across the chunk!
  const chunkStaticBatcher = new MaterialGeometryBatcher();
  chunkStaticBatcher.enableUntexturedVertexColorBatching(lib.untexturedVertexColor);
  const chunkWindowBatcher = new MaterialGeometryBatcher();
  const chunkWindowGlassByKey = new Map<string, THREE.MeshStandardMaterial>();
  const chunkWindowNightMeta: WindowNightMeta[] = [];
  const chunkSconceLensBatcher = new MaterialGeometryBatcher();
  const chunkSconceSpillBatcher = new MaterialGeometryBatcher();
  let chunkSconceMat: THREE.MeshStandardMaterial | null = null;
  let chunkSconceSpillMat: THREE.MeshBasicMaterial | null = null;
  const ensureChunkSconceMats = () => {
    if (!chunkSconceMat) {
      chunkSconceMat = new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xffc864,
        emissiveIntensity: 0.1,
      });
    }
    if (!chunkSconceSpillMat) {
      const spillAssets = getWarmSpillAssets();
      chunkSconceSpillMat = new THREE.MeshBasicMaterial({
        map: spillAssets.tex,
        color: 0xffc868,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
    }
    return { sconceMat: chunkSconceMat, spillMat: chunkSconceSpillMat };
  };
  const buildingWallRefs: Array<{
    fullWalls: THREE.Object3D[];
    extMat: THREE.Material;
    intMat: THREE.Material;
  }> = [];

  for (const fp of chunk.buildings) {
    const isRes = isResidentialBuildingKind(fp.kind);
    const city = fp.cityId ?? 'vila_aurora';
    const { wallH, ceilingY, roofMinY } = computeBuildingRoofBounds(fp);
    const cityMats = resolveCityMaterials(fp);
    const geomData = resolveBuildingGeometryData(fp);
    const canEnterBuilding =
      fp.kind === 'player_home' ||
      geomData.edges.some(
        (e) => !e.isInterior && (e.edge === 'door_closed' || e.edge === 'door_open'),
      );

    const root = new THREE.Group();
    root.name = 'BuildingDynamic';
    const roofGroup = new THREE.Group();
    roofGroup.userData.ceilingY = ceilingY;
    roofGroup.userData.roofMinY = roofMinY;
    const interiorGroup = new THREE.Group();
    interiorGroup.name = 'BuildingInterior';
    // Closed neighbor buildings hide interior furniture until entered or cutaway in Isometric view.
    interiorGroup.visible = false;

    const rootBatcher = canEnterBuilding ? new MaterialGeometryBatcher() : chunkStaticBatcher;
    if (canEnterBuilding) {
      rootBatcher.setNonCutawayTarget(chunkStaticBatcher);
      rootBatcher.enableUntexturedVertexColorBatching(lib.untexturedVertexColor);
    }
    const roofBatcher = canEnterBuilding ? new MaterialGeometryBatcher() : chunkStaticBatcher;
    if (canEnterBuilding) {
      roofBatcher.enableUntexturedVertexColorBatching(lib.untexturedVertexColor);
    }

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
    let interiorWallMat: THREE.MeshStandardMaterial | undefined;
    const intWallMat =
      fp.kind === 'player_home'
        ? (() => {
            const cloned = lib.drywall.clone();
            cloned.userData = { ...lib.drywall.userData, shared: false };
            cloned.emissive.setHex(0xffe4bd);
            cloned.emissiveIntensity = 0;
            interiorWallMat = cloned;
            return cloned;
          })()
        : lib.drywall;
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
    const darkenHex = (hex: number, factor: number): number => {
      const r = Math.max(0, Math.min(255, Math.round(((hex >> 16) & 255) * factor)));
      const g = Math.max(0, Math.min(255, Math.round(((hex >> 8) & 255) * factor)));
      const b = Math.max(0, Math.min(255, Math.round((hex & 255) * factor)));
      return (r << 16) | (g << 8) | b;
    };
    const doorMat = lib.getColorMaterial(doorHex, 0.56, 0.05);
    const doorPanelMat = lib.getColorMaterial(darkenHex(doorHex, 0.78), 0.66, 0.04);
    const doorMoldingMat = lib.getColorMaterial(darkenHex(doorHex, 0.68), 0.62, 0.04);
    const brassMat = lib.getColorMaterial(0xc89a3d, 0.42, 0.30);
    const keyholeMat = lib.getColorMaterial(0x1f242c, 0.5, 0.4);
    const shutterMat = lib.getColorMaterial(
      city === 'serra_verde' ? 0x3d4d3a : city === 'porto_sol' ? 0x3b5875 : 0x2f5f4f,
      0.74,
    );
    const baseboardMat = lib.getColorMaterial(city === 'serra_verde' ? 0x5c3c24 : 0xdad2c4, 0.65);

    // Share 1 sconce emissive material + 1 sconce ground spill material per chunk (instead of per building)
    const ensureBuildingSconceMats = () => ensureChunkSconceMats();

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
      const idx = ty * W + tx;
      return fixed.interiorGrid[idx] === 1 && fixed.buildingGrid[idx]?.id === fp.id;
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
      useChunkPool = false,
    ): THREE.MeshStandardMaterial => {
      const k = `${isCommercialStorefront ? 'C' : 'R'}:${litAtNight ? 1 : 0}:${warmBucket}`;
      const mapRef = useChunkPool ? chunkWindowGlassByKey : windowGlassByKey;
      const metaRef = useChunkPool ? chunkWindowNightMeta : windowNightMeta;
      let mat = mapRef.get(k);
      if (!mat) {
        mat = useChunkPool
          ? lib.getWindowGlassMaterial(isCommercialStorefront, litAtNight, warmBucket)
          : new THREE.MeshStandardMaterial({
              color: isCommercialStorefront ? 0x223244 : 0x9ac6e6,
              emissive: warmBucket === 1 ? 0xffe2a8 : 0xffca6e,
              emissiveIntensity: 0.04,
              roughness: 0.08,
              metalness: 0.32,
              envMapIntensity: 1.35,
              transparent: true,
              opacity: isCommercialStorefront ? 0.46 : 0.62,
            });
        mapRef.set(k, mat);
        if (!useChunkPool) {
          windowGlassMats.push(mat);
        }
        metaRef.push({
          mat,
          litAtNight,
          nightIntensity: isCommercialStorefront ? 1.3 : 1.31,
          isChunkShared: useChunkPool || undefined,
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
        baseAoHeight?: number;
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
        baseAoHeight: opts.baseAoHeight,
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
      baseAoHeight?: number,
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
        baseAoHeight,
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

      const addWainscotExterior = (len: number, xShift = 0, maxH?: number) => {
        if (isInterior || cityMats.wainscotKind === 'none') return;
        const wh = maxH !== undefined ? Math.min(cityMats.wainscotH, maxH) : cityMats.wainscotH;
        if (wh <= 0.02) return;
        const wMat =
          cityMats.wainscotKind === 'alpine_stone'
            ? lib.alpineStoneBase
            : cityMats.wainscotKind === 'brick'
              ? lib.brickBase
              : lib.stoneTrim;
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
            castShadow: !isInterior,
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

        const sillBottom = winBot - 0.065;
        if (!isInterior && cityMats.wainscotKind !== 'none' && sillBottom > 0.08) {
          addWainscotExterior(cornerSegLen, cornerShift, sillBottom);
        }

        const wHash = (((tx * 73856093) ^ (ty * 19349663) ^ (isNorth ? 11 : 37)) >>> 0) / 4294967296;
        const alwaysLit = fp.kind === 'player_home' || !isRes;
        const litAtNight = alwaysLit || wHash > 0.22;
        const warmBucket: 0 | 1 = wHash > 0.6 ? 1 : 0;
        const batchGlass = !isInterior && fp.kind !== 'player_home';
        const glassMat = getWindowGlassMat(
          isCommercialStorefront,
          litAtNight,
          warmBucket,
          batchGlass,
        );

        const winCenterY = FLOOR_Y + winBot + winH * 0.5;
        composeBoxMatrix(matParent, ex, winCenterY, ez, 0, baseRotY, 0);

        if (batchGlass) {
          addLocalBoxToParent(
            isExteriorSouthOrEast ? rootBatcher : chunkWindowBatcher,
            matParent,
            winW,
            winH,
            0.04,
            0,
            0,
            -outSign * 0.03,
            glassMat,
            isExteriorSouthOrEast,
            false,
            false,
          );
        }

        appendWindowFrameAndFlowerBox({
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
        });

        // Skip allocating hidden glassGroup, glass Mesh, and 2 hidden curtain Meshes on non-enterable batched buildings
        if (canEnterBuilding || !batchGlass) {
          const glassGroup = new THREE.Group();
          glassGroup.position.set(ex, winCenterY, ez);
          glassGroup.rotation.y = baseRotY;

          const glass = new THREE.Mesh(getSharedUnitBoxGeo(), glassMat);
          glass.scale.set(winW, winH, 0.04);
          glass.position.z = -outSign * 0.03;
          if (batchGlass) {
            glass.visible = false;
          }
          glassGroup.add(glass);

          const curtains: THREE.Mesh[] = [];
          const curtainMat = lib.getColorMaterial(0xe6dccb, 0.94);
          for (const sideDir of [-1, 1]) {
            const c = new THREE.Mesh(getSharedUnitBoxGeo(), curtainMat);
            c.position.set(sideDir * (winW * 0.38), -0.02, -outSign * (WALL_THICK * 0.5 + 0.04));
            c.scale.set(winW * 0.48 * 0.35, winH + 0.1, 0.03);
            c.userData.baseCurtainW = winW * 0.48;
            c.visible = false;
            glassGroup.add(c);
            curtains.push(c);
          }

          root.add(glassGroup);
          if (isExteriorSouthOrEast) cutawayWalls.push(glassGroup);
          windows.push({ key: eKey, curtains, glass, basePosZ: glass.position.z });
        }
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
            false,
            false,
            0.28,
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
          const spillAssets = getWarmSpillAssets();
          if (isExteriorSouthOrEast && canEnterBuilding) {
            const sconceGroup = new THREE.Group();
            sconceGroup.position.set(ex, FLOOR_Y, ez);
            sconceGroup.rotation.y = baseRotY;

            const lens = new THREE.Mesh(getSharedUnitBoxGeo(), sconceMat);
            lens.scale.set(0.1, 0.15, 0.1);
            lens.position.set(sx, 1.85, sz);
            sconceGroup.add(lens);

            const spill = new THREE.Mesh(spillAssets.geo, spillMat);
            spill.scale.set(2.6, 1, 2.6);
            spill.position.set(sx, 0.06, sz + 0.55);
            spill.visible = false;
            spill.renderOrder = 2;
            spill.layers.set(DETAIL_RENDER_LAYER);
            sconceGroup.add(spill);
            sconceSpillMeshes.push(spill);

            root.add(sconceGroup);
            cutawayWalls.push(sconceGroup);
          } else {
            // Batch sconce lens & ground spill across the entire chunk (1 draw call each!)
            composeBoxMatrix(matLocal, sx, 1.85, sz);
            matCombined.multiplyMatrices(matParent, matLocal);
            chunkSconceLensBatcher.appendBoxFaces({
              w: 0.1,
              h: 0.15,
              d: 0.1,
              matrix: matCombined,
              materials: sconceMat,
              cutaway: false,
              castShadow: false,
              receiveShadow: false,
            });
            composeBoxMatrix(matLocal, sx, 0.06, sz + 0.55, 0, 0, 0, 2.6, 1, 2.6);
            matCombined.multiplyMatrices(matParent, matLocal);
            chunkSconceSpillBatcher.appendGeometry({
              geometry: spillAssets.geo,
              material: spillMat,
              matrix: matCombined,
              cutaway: false,
              castShadow: false,
              receiveShadow: false,
            });
          }
        }

        const flipHingeRight =
          fp.kind === 'player_home' && isNorth && tx === fp.doorTile.tx && ty === fp.doorTile.ty;
        const hDir = flipHingeRight ? -1 : 1;
        const swingSign = flipHingeRight ? -1 : 1;

        const isStaticLockedDoor =
          edge === 'door_locked' && !isInterior && fp.kind !== 'player_home';
        const pivotX = ex + (isNorth ? -hDir * doorW * 0.5 : 0);
        const pivotZ = ez + (isNorth ? 0 : hDir * doorW * 0.5);

        // Static locked neighbor doors never swing or unlock: batch directly into chunk/root static mesh!
        if (isStaticLockedDoor) {
          composeBoxMatrix(matParent, pivotX, FLOOR_Y, pivotZ, 0, baseRotY, 0);
          const lockedBatcher = isExteriorSouthOrEast ? rootBatcher : chunkStaticBatcher;
          addLocalBoxToParent(lockedBatcher, matParent, doorW - 0.02, doorH - 0.02, 0.075, hDir * doorW * 0.5, doorH * 0.5, 0, doorMat, isExteriorSouthOrEast, true, false);
          if (fp.style?.doorStyle === 'glass' || !isRes) {
            addLocalBoxToParent(lockedBatcher, matParent, doorW * 0.62, doorH * 0.52, 0.088, hDir * doorW * 0.5, 1.38, 0, lib.glassArchitectural, isExteriorSouthOrEast, false, false);
          } else {
            for (const py of [0.58, 1.48]) {
              for (const px of [doorW * 0.3, doorW * 0.7]) {
                addLocalBoxToParent(lockedBatcher, matParent, 0.32, 0.56, 0.092, hDir * px, py, 0, doorPanelMat, isExteriorSouthOrEast, false, false);
              }
            }
          }
          for (const hy of [0.42, 1.12, 1.82]) {
            const hingeGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.09, 6);
            composeBoxMatrix(matLocal, hDir * 0.02, hy, 0.045);
            matCombined.multiplyMatrices(matParent, matLocal);
            lockedBatcher.appendGeometry({
              geometry: hingeGeo,
              material: brassMat,
              matrix: matCombined,
              cutaway: isExteriorSouthOrEast,
              castShadow: false,
              receiveShadow: false,
              disposeSource: true,
            });
          }
          for (const sSide of [-1, 1]) {
            addLocalBoxToParent(lockedBatcher, matParent, 0.05, 0.16, 0.016, hDir * (doorW - 0.13), 1.0, sSide * 0.048, brassMat, isExteriorSouthOrEast, false, false);
            addLocalBoxToParent(lockedBatcher, matParent, 0.11, 0.024, 0.028, hDir * (doorW - 0.17), 1.02, sSide * 0.072, brassMat, isExteriorSouthOrEast, false, false);
          }
          addLocalBoxToParent(lockedBatcher, matParent, 0.12, 0.16, 0.04, hDir * (doorW - 0.13), 1.18, 0.068, lib.getColorMaterial(0xb91c1c, 0.42), isExteriorSouthOrEast, false, false);
          return;
        }

        // Three.js rotation.y = +PI/2 maps local +X -> world -Z, so west door hinges sit at ez + hDir * halfW
        // (fixing interior west doors protruding -1.08m north through exterior north walls/windows!).
        const pivot = new THREE.Group();
        pivot.position.set(pivotX, FLOOR_Y, pivotZ);
        pivot.rotation.y = baseRotY;

        // Batch door leaf/panels/hinges/handles into 1 vertex-colored mesh per swinging door (2 for glass doors)
        const doorBatcher = new MaterialGeometryBatcher();
        doorBatcher.enableUntexturedVertexColorBatching(lib.untexturedVertexColor);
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
          // Recessed darker inner wood panels + raised bevel frame, brass kickplate & peephole on exterior doors (0 extra calls!)
          for (const py of [0.58, 1.48]) {
            for (const px of [doorW * 0.3, doorW * 0.7]) {
              if (!isInterior && fp.kind === 'player_home') {
                composeBoxMatrix(matLocal, hDir * px, py, 0);
                doorBatcher.appendBoxFaces({
                  w: 0.36,
                  h: 0.60,
                  d: 0.084,
                  matrix: matLocal,
                  materials: doorMoldingMat,
                  cutaway: false,
                  castShadow: false,
                  receiveShadow: false,
                });
              }
              composeBoxMatrix(matLocal, hDir * px, py, 0);
              doorBatcher.appendBoxFaces({
                w: 0.30,
                h: 0.54,
                d: 0.092,
                matrix: matLocal,
                materials: doorPanelMat,
                cutaway: false,
                castShadow: false,
                receiveShadow: false,
              });
            }
          }
          // Brass kickplate & peephole ring on exterior doors (full double-sided hardware on player_home)
          if (!isInterior) {
            composeBoxMatrix(matLocal, hDir * doorW * 0.5, 0.11, 0);
            doorBatcher.appendBoxFaces({
              w: doorW - 0.1,
              h: 0.16,
              d: 0.086,
              matrix: matLocal,
              materials: brassMat,
              cutaway: false,
              castShadow: false,
              receiveShadow: false,
            });
            if (fp.kind === 'player_home') {
              for (const sSide of [-1, 1] as const) {
                const peepRingGeo = new THREE.TorusGeometry(0.015, 0.0045, 5, 10);
                composeBoxMatrix(matLocal, hDir * doorW * 0.5, 1.54, sSide * 0.041);
                doorBatcher.appendGeometry({
                  geometry: peepRingGeo,
                  material: brassMat,
                  matrix: matLocal,
                  cutaway: false,
                  castShadow: false,
                  receiveShadow: false,
                  disposeSource: true,
                });
                const peepLensGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.008, 8);
                composeBoxMatrix(matLocal, hDir * doorW * 0.5, 1.54, sSide * 0.041, Math.PI * 0.5, 0, 0);
                doorBatcher.appendGeometry({
                  geometry: peepLensGeo,
                  material: keyholeMat,
                  matrix: matLocal,
                  cutaway: false,
                  castShadow: false,
                  receiveShadow: false,
                  disposeSource: true,
                });
              }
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
          // Escutcheon backplate + keyhole boss + cylindrical lever handle grip
          composeBoxMatrix(matLocal, hDir * (doorW - 0.13), 0.99, sSide * 0.048);
          doorBatcher.appendBoxFaces({
            w: 0.052,
            h: 0.18,
            d: 0.016,
            matrix: matLocal,
            materials: brassMat,
            cutaway: false,
            castShadow: false,
            receiveShadow: false,
          });
          if (!isInterior && fp.kind === 'player_home') {
            const keyBossGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.018, 6);
            composeBoxMatrix(matLocal, hDir * (doorW - 0.13), 0.935, sSide * 0.052, Math.PI * 0.5, 0, 0);
            doorBatcher.appendGeometry({
              geometry: keyBossGeo,
              material: brassMat,
              matrix: matLocal,
              cutaway: false,
              castShadow: false,
              receiveShadow: false,
              disposeSource: true,
            });
            composeBoxMatrix(matLocal, hDir * (doorW - 0.13), 0.935, sSide * 0.062);
            doorBatcher.appendBoxFaces({
              w: 0.006,
              h: 0.018,
              d: 0.006,
              matrix: matLocal,
              materials: keyholeMat,
              cutaway: false,
              castShadow: false,
              receiveShadow: false,
            });
          }
          if (!isInterior) {
            const leverGeo = new THREE.CylinderGeometry(0.013, 0.012, 0.115, 6);
            composeBoxMatrix(matLocal, hDir * (doorW - 0.175), 1.02, sSide * 0.072, 0, 0, Math.PI * 0.5);
            doorBatcher.appendGeometry({
              geometry: leverGeo,
              material: brassMat,
              matrix: matLocal,
              cutaway: false,
              castShadow: false,
              receiveShadow: false,
              disposeSource: true,
            });
          } else {
            composeBoxMatrix(matLocal, hDir * (doorW - 0.17), 1.02, sSide * 0.072);
            doorBatcher.appendBoxFaces({
              w: 0.11,
              h: 0.024,
              d: 0.028,
              matrix: matLocal,
              materials: brassMat,
              cutaway: false,
              castShadow: false,
              receiveShadow: false,
            });
          }
        }
        for (const flushed of doorBatcher.flush()) {
          pivot.add(flushed.mesh);
        }

        let lockBadge: THREE.Mesh | undefined;
        if (edge === 'door_locked') {
          lockBadge = new THREE.Mesh(
            getSharedUnitBoxGeo(),
            lib.getColorMaterial(0xb91c1c, 0.35),
          );
          lockBadge.scale.set(0.12, 0.16, 0.04);
          lockBadge.position.set(hDir * (doorW - 0.13), 1.18, 0.068);
          pivot.add(lockBadge);
        }

        if (isInterior) {
          interiorGroup.add(pivot);
        } else {
          root.add(pivot);
        }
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
              baseAoHeight: 0.28,
            },
          );
        }
      }
    }

    // Batch built furniture meshes per room/building through MaterialGeometryBatcher (API untouched, never disposes userData.shared geos!)
    const furnBatcher = new MaterialGeometryBatcher();
    furnBatcher.enableUntexturedVertexColorBatching(lib.untexturedVertexColor);
    for (const furn of geomData.furniture) {
      const fg = buildFurnitureMesh3D(furn, lib);
      fg.updateMatrixWorld(true);
      const keepMeshes: THREE.Object3D[] = [];
      fg.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (obj instanceof THREE.InstancedMesh || Array.isArray(obj.material)) {
          keepMeshes.push(obj);
          return;
        }
        furnBatcher.appendGeometry({
          geometry: obj.geometry,
          material: obj.material,
          matrix: obj.matrixWorld,
          cutaway: false,
          castShadow: obj.castShadow,
          receiveShadow: obj.receiveShadow,
          disposeSource: true,
        });
      });
      for (const km of keepMeshes) {
        interiorGroup.add(km);
      }
    }
    for (const fl of furnBatcher.flush()) {
      interiorGroup.add(fl.mesh);
    }
    setObjectLayerRecursive(interiorGroup, DETAIL_RENDER_LAYER);
    root.add(interiorGroup);

    const ceilingGroup = new THREE.Group();
    ceilingGroup.name = 'BuildingCeiling';
    ceilingGroup.visible = false;
    ceilingGroup.layers.set(DETAIL_RENDER_LAYER);

    const ceilMat = new THREE.MeshStandardMaterial({
      color: 0xf6f2ea,
      map: lib.drywall.map,
      normalMap: lib.drywall.normalMap,
      emissive: 0xf1eae0,
      emissiveIntensity: 0.22,
      roughness: 0.94,
      metalness: 0.0,
    });
    const ceilRects = decomposeOccupiedRects(fp.minTx, fp.minTy, fp.maxTx, fp.maxTy, isInBuilding);
    const isRectBuilding =
      ceilRects.length === 1 &&
      Math.abs(ceilRects[0]!.minX - minX) < 1e-4 &&
      Math.abs(ceilRects[0]!.maxX - maxX) < 1e-4 &&
      Math.abs(ceilRects[0]!.minZ - minZ) < 1e-4 &&
      Math.abs(ceilRects[0]!.maxZ - maxZ) < 1e-4;

    if (isRectBuilding) {
      const ceiling = new THREE.Mesh(getSharedUnitPlaneGeo(), ceilMat);
      ceiling.scale.set(widthM - 0.06, depthM - 0.06, 1);
      ceiling.rotation.x = Math.PI / 2;
      ceiling.position.set(centerWorldX, ceilingY, centerWorldZ);
      ceiling.receiveShadow = false;
      ceilingGroup.add(ceiling);
    } else {
      for (const r of ceilRects) {
        const rMinTx = Math.round(r.minX / TILE_WORLD_SIZE + 0.5);
        const rMaxTx = Math.round(r.maxX / TILE_WORLD_SIZE - 0.5);
        const rMinTy = Math.round(r.minZ / TILE_WORLD_SIZE + 0.5);
        const rMaxTy = Math.round(r.maxZ / TILE_WORLD_SIZE - 0.5);
        let extW = true;
        let extE = true;
        for (let ty = rMinTy; ty <= rMaxTy; ty += 1) {
          if (isInBuilding(rMinTx - 1, ty)) extW = false;
          if (isInBuilding(rMaxTx + 1, ty)) extE = false;
        }
        let extN = true;
        let extS = true;
        for (let tx = rMinTx; tx <= rMaxTx; tx += 1) {
          if (isInBuilding(tx, rMinTy - 1)) extN = false;
          if (isInBuilding(tx, rMaxTy + 1)) extS = false;
        }
        const x0 = r.minX + (extW ? 0.03 : 0);
        const x1 = r.maxX - (extE ? 0.03 : 0);
        const z0 = r.minZ + (extN ? 0.03 : 0);
        const z1 = r.maxZ - (extS ? 0.03 : 0);
        const ceiling = new THREE.Mesh(getSharedUnitPlaneGeo(), ceilMat);
        ceiling.scale.set(Math.max(0.1, x1 - x0), Math.max(0.1, z1 - z0), 1);
        ceiling.rotation.x = Math.PI / 2;
        ceiling.position.set((x0 + x1) * 0.5, ceilingY, (z0 + z1) * 0.5);
        ceiling.receiveShadow = false;
        ceilingGroup.add(ceiling);
      }
    }

    const lightRect = isRectBuilding ? null : pickLargestRect(ceilRects);
    const fixtureX = lightRect ? (lightRect.minX + lightRect.maxX) * 0.5 : centerWorldX;
    const fixtureZ = lightRect ? (lightRect.minZ + lightRect.maxZ) * 0.5 : centerWorldZ;

    const fixtureBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.04, 16), lib.brushedMetal);
    fixtureBezel.position.set(fixtureX, ceilingY - 0.02, fixtureZ);
    ceilingGroup.add(fixtureBezel);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xffd17a,
      emissiveIntensity: 0.02,
      roughness: 0.45,
    });
    interiorBulbs.push(bulbMat);
    const diffuser = new THREE.Mesh(getSharedCeilingDiffuserGeo(), bulbMat);
    diffuser.position.set(fixtureX, ceilingY - 0.04, fixtureZ);
    ceilingGroup.add(diffuser);
    setObjectLayerRecursive(ceilingGroup, DETAIL_RENDER_LAYER);
    roofGroup.add(ceilingGroup);

    // Replace permanent per-building PointLights with pooled anchors fed into LightingAtmosphere3D!
    let interiorLightAnchor: InteriorLightAnchor | null = null;
    let interiorLightSpill: THREE.MeshBasicMaterial | null = null;
    let interiorLightSpillMesh: THREE.Mesh | null = null;
    if (
      fp.kind === 'player_home' ||
      fp.kind === 'neighbor_house' ||
      fp.kind === 'market_building' ||
      fp.kind === 'work_building' ||
      fp.kind === 'office_plaza' ||
      fp.kind === 'cafe' ||
      fp.kind === 'clinic' ||
      fp.kind === 'civic_hall' ||
      fp.kind === 'bakery' ||
      fp.kind === 'bookstore' ||
      fp.kind === 'gas_station'
    ) {
      // Position player_home anchor strictly east of kitchen dividing wall (x = 13.0m) so dot(N, L) > 0
      const lightOffsetX = fp.kind === 'player_home' ? 2.0 : 0;
      const lightOffsetZ = fp.kind === 'player_home' ? 0.85 : 0;
      const spillOffsetX = fp.kind === 'player_home' ? 1.0 : 0;
      interiorLightAnchor = {
        x: centerWorldX + lightOffsetX,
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
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
      const spill = new THREE.Mesh(spillAssets.geo, spillMat);
      spill.position.set(centerWorldX + spillOffsetX, FLOOR_Y + 0.015, centerWorldZ + lightOffsetZ);
      spill.scale.set(widthM * 0.92, 1, depthM * 0.78);
      spill.visible = false;
      spill.layers.set(DETAIL_RENDER_LAYER);
      interiorGroup.add(spill);
      interiorLightSpill = spillMat;
      interiorLightSpillMesh = spill;
    }

    buildBuildingRoofAndExtras({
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
    });

    // Enterable buildings keep ONLY cutaway walls & roof per building; non-cutaway shells batch at chunk scope!
    if (canEnterBuilding) {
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
    }
    buildingWallRefs.push({ fullWalls, extMat: extWallMat, intMat: intWallMat });

    root.add(roofGroup);

    results.push({
      id: fp.id,
      footprint: fp,
      root,
      roofGroup,
      ceilingGroup,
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
      interiorWallMat,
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

  // Flush chunk-scoped static exterior batch (all non-cutaway walls/trims/frames + locked roofs + static windows + sconces) into results[0].root
  const chunkFlushed = chunkStaticBatcher.flush();
  const chunkWinFlushed = chunkWindowBatcher.flush();
  const chunkSconceLensFlushed = chunkSconceLensBatcher.flush();
  const chunkSconceSpillFlushed = chunkSconceSpillBatcher.flush();
  if (
    (chunkFlushed.length > 0 ||
      chunkWinFlushed.length > 0 ||
      chunkSconceLensFlushed.length > 0 ||
      chunkSconceSpillFlushed.length > 0) &&
    results.length > 0
  ) {
    const chunkStaticGroup = new THREE.Group();
    chunkStaticGroup.name = 'ChunkStaticBuildings';
    for (let i = 0; i < chunkFlushed.length; i += 1) {
      const mesh = chunkFlushed[i]!.mesh;
      chunkStaticGroup.add(mesh);
      for (let j = 0; j < buildingWallRefs.length; j += 1) {
        const lr = buildingWallRefs[j]!;
        if (mesh.material === lr.extMat || mesh.material === lr.intMat) {
          lr.fullWalls.push(mesh);
        }
      }
    }
    for (let i = 0; i < chunkWinFlushed.length; i += 1) {
      chunkStaticGroup.add(chunkWinFlushed[i]!.mesh);
    }
    for (let i = 0; i < chunkSconceLensFlushed.length; i += 1) {
      chunkStaticGroup.add(chunkSconceLensFlushed[i]!.mesh);
    }
    for (let i = 0; i < chunkSconceSpillFlushed.length; i += 1) {
      const spillMesh = chunkSconceSpillFlushed[i]!.mesh;
      spillMesh.visible = false;
      spillMesh.renderOrder = 2;
      spillMesh.layers.set(DETAIL_RENDER_LAYER);
      chunkStaticGroup.add(spillMesh);
      results[0]!.sconceSpillMeshes.push(spillMesh);
    }
    if (chunkSconceMat) {
      results[0]!.sconceMats.push(chunkSconceMat);
    }
    if (chunkSconceSpillMat) {
      results[0]!.sconceSpillMats.push(chunkSconceSpillMat);
    }
    for (let i = 0; i < chunkWindowNightMeta.length; i += 1) {
      results[0]!.windowNightMeta.push(chunkWindowNightMeta[i]!);
    }
    for (const mat of chunkWindowGlassByKey.values()) {
      results[0]!.windowGlassMats.push(mat);
    }
    results[0]!.root.add(chunkStaticGroup);
  } else if (results.length > 0 && (chunkSconceMat || chunkSconceSpillMat)) {
    if (chunkSconceMat) results[0]!.sconceMats.push(chunkSconceMat);
    if (chunkSconceSpillMat) results[0]!.sconceSpillMats.push(chunkSconceSpillMat);
  }

  return results;
}
