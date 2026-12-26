import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { getFixedWorld } from '@precious/core';
import {
  DOOR_JAMB_INNER_X,
  DOOR_PIER_SHIFT,
  DOOR_SIDE_WIDTH,
  WALL_THICK,
  computePorchRoofBackBottomZ,
  isUnderExteriorCanopy,
} from '../src/engine3d/buildingBuilder';
import { computeMenuShowcasePose } from '../src/engine3d/menuShowcase';
import {
  ASPHALT_CENTER_Y,
  ASPHALT_EDGE_Y,
  GRASS_VERGE_Y,
  GRAVEL_SHOULDER_Y,
  buildRoadRibbons3D,
} from '../src/engine3d/roadRibbonBuilder3d';
import { SEGMENT_MAX_AGE_S } from '../src/engine3d/skidMarks3d';
import { BuiltChunkStreetscape, syncBrokenProps3D } from '../src/engine3d/streetscapeBuilder3d';
import { buildEasternCarvedSkirtGeometry } from '../src/engine3d/terrainBuilder';
import { TILE_WORLD_SIZE } from '../src/engine3d/worldCoords';
import type { LightingAtmosphere3D } from '../src/engine3d/lightingAtmosphere3d';
import type { WorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';

describe('Epoch 8 PR 8C — World seams, hydrant geyser, skids, hills & menu framing', () => {
  it('keeps porch roof back bottom edge strictly outside the exterior wall face', () => {
    const sampleMaxZ = 17.0;
    expect(computePorchRoofBackBottomZ(sampleMaxZ)).toBeGreaterThanOrEqual(
      sampleMaxZ + WALL_THICK * 0.5,
    );
  });

  it('tucks door wall pier inner edges cleanly behind the wooden jamb inner face', () => {
    const pierInnerX = DOOR_PIER_SHIFT - DOOR_SIDE_WIDTH * 0.5;
    expect(pierInnerX).toBeGreaterThan(DOOR_JAMB_INNER_X);
    expect(pierInnerX).toBeGreaterThanOrEqual(0.55);
  });

  it('detects residential porches, commercial awnings, and open sidewalks accurately in isUnderExteriorCanopy', () => {
    const fixed = getFixedWorld();
    const home = fixed.buildings.find((b) => b.kind === 'player_home')!;
    const homeMaxZ = (home.maxTy + 0.5) * TILE_WORLD_SIZE;
    const doorX = home.doorTile.tx * TILE_WORLD_SIZE;

    // Standing right under player_home front porch
    expect(isUnderExteriorCanopy(doorX, homeMaxZ + 0.6)).toBe(true);
    // Out on open street south of porch
    expect(isUnderExteriorCanopy(doorX, homeMaxZ + 5.0)).toBe(false);

    const bakery = fixed.buildings.find((b) => b.kind === 'bakery')!;
    const bakeryMaxZ = (bakery.maxTy + 0.5) * TILE_WORLD_SIZE;
    const bakeryCenterX = ((bakery.minTx - 0.5 + bakery.maxTx + 0.5) * 0.5) * TILE_WORLD_SIZE;
    expect(isUnderExteriorCanopy(bakeryCenterX, bakeryMaxZ + 0.8)).toBe(true);
    expect(isUnderExteriorCanopy(bakeryCenterX, bakeryMaxZ + 3.0)).toBe(false);
  });

  it('persists skid mark ribbons for >= 90 seconds', () => {
    expect(SEGMENT_MAX_AGE_S).toBeGreaterThanOrEqual(90.0);
  });

  it('preserves PR 8B carved eastern ocean skirt plunging beneath sea level (-0.22m)', () => {
    const geo = buildEasternCarvedSkirtGeometry(566, 1200, -400, 900, 40);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    let minEastY = Number.POSITIVE_INFINITY;
    for (let i = 0; i < pos.count; i += 1) {
      if (pos.getX(i) > 620 && pos.getZ(i) > 0 && pos.getZ(i) < 280) {
        minEastY = Math.min(minEastY, pos.getY(i));
      }
    }
    expect(minEastY).toBeLessThan(-2.0);
    geo.dispose();
  });

  it('spawns a dedicated BrokenHydrantGeyser frozen cleanly when paused (INV-SIM-01)', () => {
    const group = new THREE.Group();
    const hydrantMesh = new THREE.Group();
    const propId = 'prop:fire_hydrant:test1';
    const propMap = new Map<string, THREE.Object3D>([[propId, hydrantMesh]]);
    const sc: BuiltChunkStreetscape = {
      group,
      streetLights: [],
      streetLightBulbMat: null,
      streetLightSpillMat: null,
      streetLightSpillMeshes: [],
      trafficLights: [],
      emissiveSigns: [],
      waterJets: [],
      propMeshMap: propMap,
    };
    const spawnParticle = vi.fn();
    const fakeLighting = { spawnParticle } as unknown as LightingAtmosphere3D;
    const broken = [
      {
        id: propId,
        kind: 'fire_hydrant' as const,
        tx: 10,
        ty: 10,
        dirX: 1,
        dirY: 0,
        brokenAtMinute: 0,
      },
    ];

    // Unpaused tick creates geyser and emits >= 3 water spray droplets
    syncBrokenProps3D([sc], broken, fakeLighting, 1.25, false);
    const geyser = group.getObjectByName('BrokenHydrantGeyser');
    expect(geyser).toBeTruthy();
    expect(spawnParticle.mock.calls.length).toBeGreaterThanOrEqual(3);

    const { column, plume, ring } = geyser!.userData as {
      column: THREE.Mesh;
      plume: THREE.Mesh;
      ring: THREE.Mesh;
    };
    const savedColScale = column.scale.clone();
    const savedPlumeRotY = plume.rotation.y;
    const savedRingScale = ring.scale.clone();
    const callsBeforePause = spawnParticle.mock.calls.length;

    // Paused tick strictly freezes geyser transforms and emits 0 new droplets
    syncBrokenProps3D([sc], broken, fakeLighting, 8.75, true);
    expect(column.scale.equals(savedColScale)).toBe(true);
    expect(plume.rotation.y).toBe(savedPlumeRotY);
    expect(ring.scale.equals(savedRingScale)).toBe(true);
    expect(spawnParticle.mock.calls.length).toBe(callsBeforePause);
  });

  it('frames the golden-hour sky horizon cleanly in menuShowcase camera pitch', () => {
    const desktop = computeMenuShowcasePose(0, 1280 / 720);
    const mobile = computeMenuShowcasePose(0, 390 / 844);
    expect(desktop.pitch).toBeLessThanOrEqual(0.1);
    expect(mobile.pitch).toBeLessThanOrEqual(0.12);
    expect(desktop.target.y).toBeGreaterThanOrEqual(2.2);
    expect(mobile.target.y).toBeLessThanOrEqual(1.0);
  });

  it('elevates highway asphalt strictly above valley skirt, gravel shoulder & grass verge with zero coplanar overlap', () => {
    const valleySkirtY = -0.09;
    expect(ASPHALT_EDGE_Y).toBeGreaterThan(valleySkirtY + 0.03);
    expect(ASPHALT_EDGE_Y).toBeGreaterThan(GRAVEL_SHOULDER_Y);
    expect(GRAVEL_SHOULDER_Y).toBeGreaterThan(GRASS_VERGE_Y);
    expect(ASPHALT_CENTER_Y).toBeGreaterThan(ASPHALT_EDGE_Y);
  });

  it('clips yellow centerlines clear of zebra crosswalks and extends Rio da Serra smoothly past tx=287', () => {
    const dummyMat = new THREE.MeshBasicMaterial();
    const lib = {
      grassVerge: dummyMat,
      gravelShoulder: dummyMat,
      roadRibbon: dummyMat,
      curb: dummyMat,
      bridgeDeck: dummyMat,
      stoneTrim: dummyMat,
      gravel: dummyMat,
      water: dummyMat,
      roadLineYellow: dummyMat,
      roadLineWhite: dummyMat,
      ironDark: dummyMat,
      concreteDark: dummyMat,
    } as unknown as WorldMaterialLibrary3D;

    const rs = buildRoadRibbons3D(lib);
    const dashPts: THREE.Vector3[] = [];
    const zPts: THREE.Vector3[] = [];
    const m = new THREE.Matrix4();
    rs.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) {
        const inst = o as THREE.InstancedMesh;
        if (inst.name === 'road_dash') {
          for (let i = 0; i < inst.count; i += 1) {
            inst.getMatrixAt(i, m);
            dashPts.push(new THREE.Vector3().setFromMatrixPosition(m));
          }
        } else if (inst.name === 'road_white_markings') {
          const zStart = (inst.userData.zebraOffset as number) ?? 0;
          const zCount = (inst.userData.zebraCount as number) ?? 0;
          for (let i = zStart; i < zStart + zCount; i += 1) {
            inst.getMatrixAt(i, m);
            zPts.push(new THREE.Vector3().setFromMatrixPosition(m));
          }
        }
      }
    });
    expect(dashPts.length).toBeGreaterThan(50);
    expect(zPts.length).toBeGreaterThan(12);

    let minDist = Infinity;
    for (const pD of dashPts) {
      for (const pZ of zPts) {
        const d = Math.hypot(pD.x - pZ.x, pD.z - pZ.z);
        if (d < minDist) {
          minDist = d;
        }
      }
    }
    expect(minDist).toBeGreaterThanOrEqual(2.2);

    // Verify Rio da Serra river mesh extends seamlessly east beyond tx=287 (574m) into the bay
    let maxWaterX = 0;
    rs.group.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (mesh.isMesh && !(mesh as THREE.InstancedMesh).isInstancedMesh) {
        const box = new THREE.Box3().setFromObject(mesh);
        if (box.min.y < -0.2 && box.max.y < -0.2) {
          maxWaterX = Math.max(maxWaterX, box.max.x);
        }
      }
    });
    expect(maxWaterX).toBeGreaterThan(585);
    dummyMat.dispose();
  });
});
