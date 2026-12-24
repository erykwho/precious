import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getFixedWorld } from '@precious/core';
import { buildChunkBuildings3D } from '../src/engine3d/buildingBuilder';
import {
  clampVehicleChaseCameraAgainstObstacles,
  resolveChaseCamMinCabinDist,
} from '../src/engine3d/cameraController';
import {
  WEST_HIGHWAY_CENTER_Z,
  isInsideWestHighwayCorridor,
  shouldSkipBayTree,
} from '../src/engine3d/coastalOcean3d';
import { buildRoadRibbons3D } from '../src/engine3d/roadRibbonBuilder3d';
import {
  buildDistantTreeLine3D,
  buildFoothillTreeClusters3D,
} from '../src/engine3d/treeBuilder3d';
import { createVehicleAssetLibrary3D } from '../src/engine3d/vehicleAssets3d';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';
import { TILE_WORLD_SIZE } from '../src/engine3d/worldCoords';

describe('Epoch 9 PR 9D — P1 carryover regressions', () => {
  it('enforces 3P Chase Cam minimum cabin clearance and lifts over roof on tight wall/van impacts', () => {
    const minSedan = resolveChaseCamMinCabinDist('compact_sedan');
    expect(minSedan).toBeGreaterThanOrEqual(3.2);

    const carOrigin = { x: 20, y: 1.35, z: 20 };
    const desired = { x: 20 - 6.6, y: 2.65, z: 20 };

    // Wall blocking right behind the car (1.2m behind origin)
    const wallCam = clampVehicleChaseCameraAgainstObstacles(carOrigin, desired, {
      parkedVehicles: [],
      trafficVehicles: [],
      isBlocked: () => true,
      playerVehicleTierId: 'compact_sedan',
    });
    expect(wallCam.y).toBeGreaterThanOrEqual(3.85);
    expect(Math.hypot(wallCam.x - carOrigin.x, wallCam.y - carOrigin.y, wallCam.z - carOrigin.z)).toBeGreaterThanOrEqual(
      minSedan - 0.05,
    );

    // Tall white van parked tight behind the player's car (2.0m behind car center)
    const vanCam = clampVehicleChaseCameraAgainstObstacles(carOrigin, desired, {
      parkedVehicles: [],
      trafficVehicles: [{ x: 9.0, y: 10.0, heading: Math.PI * 0.5, kind: 'van' }],
      isBlocked: () => false,
      playerVehicleTierId: 'compact_sedan',
    });
    expect(vanCam.y).toBeGreaterThanOrEqual(3.85);
    expect(Math.hypot(vanCam.x - carOrigin.x, vanCam.y - carOrigin.y, vanCam.z - carOrigin.z)).toBeGreaterThanOrEqual(
      minSedan - 0.05,
    );
  });

  it('filters west highway corridor pines from both distant tree line and foothill clusters', () => {
    expect(isInsideWestHighwayCorridor(-12, WEST_HIGHWAY_CENTER_Z)).toBe(true);
    expect(isInsideWestHighwayCorridor(-40, WEST_HIGHWAY_CENTER_Z + 8)).toBe(true);
    expect(isInsideWestHighwayCorridor(-40, WEST_HIGHWAY_CENTER_Z + 20)).toBe(false);
    expect(isInsideWestHighwayCorridor(20, WEST_HIGHWAY_CENTER_Z)).toBe(false);

    const wLib = createWorldMaterialLibrary3D();
    const skipFn = (wx: number, wz: number) =>
      shouldSkipBayTree(wx, wz) || isInsideWestHighwayCorridor(wx, wz);

    const distant = buildDistantTreeLine3D(wLib, skipFn);
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    distant.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        for (let i = 0; i < obj.count; i += 1) {
          obj.getMatrixAt(i, mat);
          pos.setFromMatrixPosition(mat);
          expect(isInsideWestHighwayCorridor(pos.x, pos.z)).toBe(false);
        }
      }
    });

    const foothill = buildFoothillTreeClusters3D(
      wLib,
      [
        { x: -10, y: 1, z: WEST_HIGHWAY_CENTER_Z, yaw: 0, scale: 1.5, isPine: true, color: 0x33622d },
        { x: -10, y: 1, z: WEST_HIGHWAY_CENTER_Z + 30, yaw: 0, scale: 1.5, isPine: true, color: 0x33622d },
      ],
      skipFn,
    );
    let instCount = 0;
    foothill.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        instCount = Math.max(instCount, obj.count);
      }
    });
    expect(instCount).toBe(1);
    wLib.dispose();
  });

  it('keeps every west-facing interior door leaf strictly inside building north/south exterior walls', () => {
    const fixed = getFixedWorld();
    const fp = fixed.buildings.find((b) => b.id === 'neighbor_house:51,9');
    expect(fp).toBeDefined();

    const wLib = createWorldMaterialLibrary3D();
    const chunk = {
      cx: Math.floor(fp!.minTx / 24),
      cy: Math.floor(fp!.minTy / 24),
      tiles: [],
      pois: [],
      edges: fixed.edges,
      furniture: [],
      buildings: [fp!],
      rooms: {},
      streetProps: [],
      decals: [],
      parkedVehicles: [],
    };
    const built = buildChunkBuildings3D(chunk, wLib);
    expect(built.length).toBe(1);

    const minZ = (fp!.minTy - 0.5) * TILE_WORLD_SIZE;
    const maxZ = (fp!.maxTy + 0.5) * TILE_WORLD_SIZE;
    const b = built[0]!;
    b.root.updateMatrixWorld(true);

    const box = new THREE.Box3();
    const westDoors = b.doors.filter((d) => d.key.endsWith(':west'));
    expect(westDoors.length).toBeGreaterThan(0);

    for (const d of westDoors) {
      box.setFromObject(d.pivot);
      expect(
        box.min.z,
        `West door ${d.key} minZ=${box.min.z.toFixed(2)} must stay inside building north wall (${minZ})`,
      ).toBeGreaterThanOrEqual(minZ + 0.15);
      expect(
        box.max.z,
        `West door ${d.key} maxZ=${box.max.z.toFixed(2)} must stay inside building south wall (${maxZ})`,
      ).toBeLessThanOrEqual(maxZ - 0.15);
    }
    wLib.dispose();
  });

  it('gives vans DoubleSide interior material and a solid cargo bulkhead partition', () => {
    const lib = createVehicleAssetLibrary3D();
    expect(lib.interiorMat.side).toBe(THREE.DoubleSide);
    const proto = lib.getPrototype('van');
    const pos = proto.interior.getAttribute('position') as THREE.BufferAttribute;
    let hasBulkheadSpan = false;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      if (Math.abs(x - 0.06) < 0.08 && y > 1.35) {
        hasBulkheadSpan = true;
        break;
      }
    }
    expect(hasBulkheadSpan).toBe(true);
    lib.dispose();
  });

  it('emits deduplicated zebra crosswalks and separate offset stop lines', () => {
    const wLib = createWorldMaterialLibrary3D();
    const roads = buildRoadRibbons3D(wLib);
    let stopLineCount = 0;
    let zebraCount = 0;
    roads.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        if (obj.name === 'road_white_markings') {
          stopLineCount += (obj.userData.stopLineCount as number) ?? 0;
          zebraCount += (obj.userData.zebraCount as number) ?? 0;
        }
      }
    });
    expect(zebraCount).toBeGreaterThan(0);
    expect(stopLineCount).toBeGreaterThan(0);
    expect(stopLineCount).toBeLessThanOrEqual(Math.ceil(zebraCount / 6));
    wLib.dispose();
  });
});
