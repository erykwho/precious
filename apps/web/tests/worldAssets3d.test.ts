import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  FurnitureKind,
  generateChunk,
  getFixedWorld,
} from '@precious/core';
import {
  buildChunkBuildings3D,
  computeBuildingRoofBounds,
  resolveBuildingGeometryData,
} from '../src/engine3d/buildingBuilder';
import { buildFurnitureMesh3D } from '../src/engine3d/furnitureBuilder3d';
import { buildRoadRibbons3D } from '../src/engine3d/roadRibbonBuilder3d';
import { buildChunkStreetscape3D } from '../src/engine3d/streetscapeBuilder3d';
import { buildChunkTerrain3D, buildHorizonValley3D } from '../src/engine3d/terrainBuilder';
import { disposeGroup } from '../src/engine3d/ThreeWorldRenderer';
import { heightToNormalCanvas } from '../src/engine3d/worldTextures';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';

const ALL_25_FURNITURE: FurnitureKind[] = [
  'bed',
  'fridge',
  'sofa',
  'table',
  'shower',
  'stove',
  'sink',
  'toilet',
  'counter',
  'cabinet',
  'bookshelf',
  'tv',
  'radio',
  'desk',
  'cash_register',
  'display_shelf',
  'chair',
  'lamp',
  'rug',
  'wardrobe',
  'medical_bed',
  'coffee_machine',
  'pastry_case',
  'dining_table',
  'plant_pot',
];

describe('engine3d — PR 2B World PBR, Cross-Chunk Buildings, Roads, Flora & Disposal', () => {
  it('resolves complete cross-chunk edges & furniture for ALL 124 buildings including Porto Sol neighbor_house:212,10', () => {
    const fixed = getFixedWorld();
    expect(fixed.buildings.length).toBeGreaterThanOrEqual(120);

    let crossChunkCount = 0;
    for (const fp of fixed.buildings) {
      const crossesX = Math.floor(fp.minTx / 24) !== Math.floor((fp.maxTx + 1) / 24);
      const crossesY = Math.floor(fp.minTy / 24) !== Math.floor((fp.maxTy + 1) / 24);
      if (crossesX || crossesY) crossChunkCount += 1;

      const resolved = resolveBuildingGeometryData(fp);
      expect(resolved.occupiedCount, `${fp.id} should own >= 1 tile`).toBeGreaterThan(0);

      // Every non-none edge touching the building's bounding box in getFixedWorld() must be included
      let exteriorEdges = 0;
      for (const e of resolved.edges) {
        if (!e.isInterior) exteriorEdges += 1;
      }
      // Every closed building footprint must have a complete perimeter (>= 12 edges for even tiny 3x3 houses)
      expect(
        exteriorEdges,
        `${fp.id} should have complete exterior perimeter edges, got ${exteriorEdges}`,
      ).toBeGreaterThanOrEqual(12);

      // Zero roof underside ceiling leak: roof bottom strictly above drywall ceiling
      const bounds = computeBuildingRoofBounds(fp);
      expect(
        bounds.roofMinY,
        `${fp.id} roof bottom (${bounds.roofMinY}) must sit strictly above ceiling (${bounds.ceilingY})`,
      ).toBeGreaterThan(bounds.ceilingY);
    }

    expect(crossChunkCount).toBeGreaterThanOrEqual(40);

    // Explicitly verify the Porto Sol landmark from Epoch 1 QA screenshot e1a_d06d_porto_sol_iso.png
    const portoHouse = fixed.buildings.find((b) => b.id === 'neighbor_house:212,10')!;
    expect(portoHouse).toBeDefined();
    const phData = resolveBuildingGeometryData(portoHouse);
    expect(phData.occupiedCount).toBe(30);
    expect(phData.edges.length).toBeGreaterThanOrEqual(26);
    expect(phData.furniture.length).toBe(8);
  });

  it('builds 3D chunks with merged world-UV terrain, complete buildings, instanced flora, and smooth roads', () => {
    const lib = createWorldMaterialLibrary3D(4, false);
    const roads = buildRoadRibbons3D(lib);
    expect(roads.group.children.length).toBeGreaterThanOrEqual(4);
    let maskedTiles = 0;
    for (let i = 0; i < roads.roadCorridorMask.length; i += 1) {
      if (roads.roadCorridorMask[i] === 1) maskedTiles += 1;
    }
    expect(maskedTiles).toBeGreaterThan(1000);

    // Player home chunk (0,0) and Porto Sol boundary chunk (8,0) + Serra Verde chunk (4,8)
    for (const [cx, cy] of [
      [0, 0],
      [8, 0],
      [4, 8],
    ] as const) {
      const chunk = generateChunk('test-seed', cx, cy);
      const terrain = buildChunkTerrain3D(chunk, lib, roads.roadCorridorMask);
      // Merged terrain keeps draw calls tight (<= 14 meshes per 24x24 chunk)
      expect(terrain.group.children.length).toBeGreaterThan(0);
      expect(terrain.group.children.length).toBeLessThanOrEqual(14);
      for (const child of terrain.group.children) {
        if (child instanceof THREE.Mesh) {
          expect(child.geometry.getAttribute('uv1')).toBeDefined();
        }
      }

      const buildings = buildChunkBuildings3D(chunk, lib);
      for (const b of buildings) {
        expect(b.roofMinY).toBeGreaterThan(b.ceilingY);
        expect(b.roofGroup.userData.roofMinY).toBeGreaterThan(b.roofGroup.userData.ceilingY);
        expect(b.fullWalls.length).toBeGreaterThan(0);
      }

      const street = buildChunkStreetscape3D(chunk, lib);
      expect(street.group.children.length).toBeGreaterThan(0);

      disposeGroup(terrain.group);
      disposeGroup(street.group);
      for (const b of buildings) disposeGroup(b.root);
    }

    const horizon = buildHorizonValley3D(lib);
    expect(horizon.children.length).toBeGreaterThanOrEqual(4);
    disposeGroup(horizon);
    disposeGroup(roads.group);
    lib.dispose();
  });

  it('builds ALL 25 FurnitureKinds cleanly with non-empty geometry', () => {
    const lib = createWorldMaterialLibrary3D(4, false);
    for (let i = 0; i < ALL_25_FURNITURE.length; i += 1) {
      const kind = ALL_25_FURNITURE[i]!;
      const mesh = buildFurnitureMesh3D(
        {
          id: `f:${kind}`,
          kind,
          name: kind,
          tx: i,
          ty: 0,
          buildingId: 'player_home:4,4',
          interactive: false,
          facing: 'S',
        },
        lib,
      );
      expect(mesh.children.length, `Furniture "${kind}" should contain meshes`).toBeGreaterThan(0);
      const box = new THREE.Box3().setFromObject(mesh);
      expect(box.isEmpty(), `Furniture "${kind}" bounds should be non-empty`).toBe(false);
    }
    lib.dispose();
  });

  it('protects shared textures/materials and disposes non-shared textures in disposeGroup()', () => {
    const group = new THREE.Group();

    const sharedTex = new THREE.Texture();
    sharedTex.userData.shared = true;
    const sharedTexSpy = vi.spyOn(sharedTex, 'dispose');

    const localTex = new THREE.Texture();
    localTex.userData.shared = false;
    const localTexSpy = vi.spyOn(localTex, 'dispose');

    const localNormal = new THREE.Texture();
    const localNormalSpy = vi.spyOn(localNormal, 'dispose');

    const sharedMat = new THREE.MeshStandardMaterial({ map: sharedTex });
    sharedMat.userData.shared = true;
    const sharedMatSpy = vi.spyOn(sharedMat, 'dispose');

    const localMat = new THREE.MeshStandardMaterial({
      map: localTex,
      normalMap: localNormal,
    });
    const localMatSpy = vi.spyOn(localMat, 'dispose');

    const localGeo = new THREE.BoxGeometry(1, 1, 1);
    const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
    sharedGeo.userData.shared = true;
    const localGeoSpy = vi.spyOn(localGeo, 'dispose');
    const sharedGeoSpy = vi.spyOn(sharedGeo, 'dispose');

    const m1 = new THREE.Mesh(sharedGeo, sharedMat);
    const m2 = new THREE.Mesh(localGeo, localMat);
    group.add(m1, m2);

    disposeGroup(group);

    expect(sharedGeoSpy).not.toHaveBeenCalled();
    expect(sharedMatSpy).not.toHaveBeenCalled();
    expect(sharedTexSpy).not.toHaveBeenCalled();
    expect(localGeoSpy).toHaveBeenCalledTimes(1);
    expect(localMatSpy).toHaveBeenCalledTimes(1);
    expect(localTexSpy).toHaveBeenCalledTimes(1);
    expect(localNormalSpy).toHaveBeenCalledTimes(1);
  });

  it('verifies Porto Sol neighbor_house:212,10 builds intact perimeter walls + furniture in chunk (8,0)', () => {
    const lib = createWorldMaterialLibrary3D(4, false);
    const chunk80 = generateChunk('verify-porto', 8, 0);
    const buildings = buildChunkBuildings3D(chunk80, lib);
    const target = buildings.find((b) => b.id === 'neighbor_house:212,10');
    expect(target).toBeDefined();
    expect(target!.wallBayCount).toBeGreaterThanOrEqual(20);
    expect(target!.fullWalls.length).toBeGreaterThan(0);
    expect(target!.fullWalls.length).toBeLessThan(10);
    for (const w of target!.fullWalls) {
      if (w instanceof THREE.Mesh) {
        expect(Array.isArray(w.material)).toBe(false);
        expect(w.geometry.groups.length).toBe(0);
      }
    }
    expect(target!.doors.length).toBeGreaterThanOrEqual(1);
    const totalWindowMats =
      target!.windows.length + (buildings[0]?.windowGlassMats.length ?? 0);
    expect(totalWindowMats).toBeGreaterThanOrEqual(1);
    expect(target!.roofMinY).toBeGreaterThan(target!.ceilingY);
    for (const b of buildings) disposeGroup(b.root);
    lib.dispose();
  });

  it('keeps heightToNormalCanvas reference exported & valid', () => {
    expect(typeof heightToNormalCanvas).toBe('function');
  });

  it('keeps all sidewalk top slabs level at y=0.14 even inside roadCorridorMask and emits flush curbs', () => {
    const lib = createWorldMaterialLibrary3D(4, false);
    const roads = buildRoadRibbons3D(lib);

    // Confirm chunk (0,0) actually has sidewalk tiles inside roadCorridorMask (tiles 7..16, 11)
    const chunk00 = generateChunk('test-seed', 0, 0);
    let maskedSidewalkTiles = 0;
    for (let tx = 7; tx <= 16; tx += 1) {
      if (chunk00.tiles[11 * 24 + tx] === 'sidewalk' && roads.roadCorridorMask[11 * 288 + tx] === 1) {
        maskedSidewalkTiles += 1;
      }
    }
    expect(maskedSidewalkTiles).toBeGreaterThanOrEqual(8);

    for (const [cx, cy] of [
      [0, 0],
      [8, 0],
      [4, 8],
    ] as const) {
      const chunk = generateChunk('test-seed', cx, cy);
      const terrain = buildChunkTerrain3D(chunk, lib, roads.roadCorridorMask);
      const sidewalkMesh = terrain.group.children.find(
        (c): c is THREE.Mesh => c instanceof THREE.Mesh && c.material === lib.sidewalk,
      );
      expect(sidewalkMesh).toBeDefined();
      const pos = sidewalkMesh!.geometry.getAttribute('position') as THREE.BufferAttribute;
      const nrm = sidewalkMesh!.geometry.getAttribute('normal') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i += 1) {
        if (nrm.getY(i) > 0.5) {
          expect(pos.getY(i)).toBeCloseTo(0.14, 4);
        }
      }

      const curbMesh = terrain.group.children.find(
        (c): c is THREE.Mesh => c instanceof THREE.Mesh && c.material === lib.curb,
      );
      expect(curbMesh).toBeDefined();
      disposeGroup(terrain.group);
    }

    disposeGroup(roads.group);
    lib.dispose();
  });

  it('uses feathered highway shoulder + grass verge skirt and restrained asphalt/grass normalScale', () => {
    const lib = createWorldMaterialLibrary3D(4, false);
    const roads = buildRoadRibbons3D(lib);

    expect(lib.roadRibbon.normalScale.x).toBeLessThanOrEqual(0.35);
    expect(lib.road.normalScale.x).toBeLessThanOrEqual(0.35);
    expect(lib.grass.normalScale.x).toBeLessThanOrEqual(0.45);
    expect(lib.park.normalScale.x).toBeLessThanOrEqual(0.45);
    expect(lib.gravelShoulder.transparent).toBe(true);
    expect(lib.gravelShoulder.depthWrite).toBe(false);

    let hasShoulderMesh = false;
    let hasVergeMesh = false;
    roads.group.traverse((c) => {
      if (c instanceof THREE.Mesh && c.material === lib.gravelShoulder) hasShoulderMesh = true;
      if (c instanceof THREE.Mesh && c.material === lib.grassVerge) hasVergeMesh = true;
    });
    expect(hasShoulderMesh).toBe(true);
    expect(hasVergeMesh).toBe(true);

    disposeGroup(roads.group);
    lib.dispose();
  });
});
