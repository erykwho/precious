import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  FIXED_ROAD_SPLINES,
  getCanonicalCrosswalks,
  getCanonicalStopLines,
} from '@precious/core';
import {
  ASPHALT_CENTER_Y,
  URBAN_ASPHALT_EDGE_Y,
  buildRoadRibbons3D,
} from '../src/engine3d/roadRibbonBuilder3d';
import { createWorldMaterialLibrary3D } from '../src/engine3d/worldMaterials';
import { computeCrosswalkAlignmentMaxErrM } from '../src/engine3d/qaDiagnostics3d';
import {
  CharacterAnimator3D,
  resolveCharacterAnimState,
} from '../src/engine3d/characterAnimator3d';
import {
  getFallbackAnimationClips,
  getFallbackCharacterRig,
} from '../src/engine3d/assetLoader3d';
import { tileToWorld3D } from '../src/engine3d/worldCoords';

describe('F8 & F9 (3D Web): Canonical Road Ribbon Crosswalks, Highway Crown Elevation & Curb-Waiting Animation', () => {
  it('emits 3D zebra stripes 1-to-1 with getCanonicalCrosswalks(), <0.05m alignment error, and raised highway crown clearance', () => {
    const canonical = getCanonicalCrosswalks();
    const canonicalStopLines = getCanonicalStopLines();
    expect(canonical.length).toBeGreaterThanOrEqual(50);

    const matLib = createWorldMaterialLibrary3D();
    const roadSystem = buildRoadRibbons3D(matLib);

    // Alignment error measured against actual live InstancedMesh matrices via single-linkage clustering
    const errM = computeCrosswalkAlignmentMaxErrM(roadSystem);
    expect(errM).toBeLessThan(0.05);
    expect(errM).toBeCloseTo(0, 3);

    // Exact stripe count parity: 6 symmetric stripes per canonical crosswalk
    let totalZebras = 0;
    let totalStopLines = 0;
    const stripePositions: Array<{ x: number; y: number; z: number }> = [];
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();

    for (const sector of roadSystem.sectors) {
      sector.group.traverse((obj) => {
        if (obj.name !== 'road_white_markings') return;
        const inst = obj as THREE.InstancedMesh;
        if (!inst.isInstancedMesh) return;
        const zebraOffset =
          typeof inst.userData?.zebraOffset === 'number' ? inst.userData.zebraOffset : 0;
        const zebraCount =
          typeof inst.userData?.zebraCount === 'number' ? inst.userData.zebraCount : 0;
        const stopLineCount =
          typeof inst.userData?.stopLineCount === 'number' ? inst.userData.stopLineCount : 0;
        totalZebras += zebraCount;
        totalStopLines += stopLineCount;
        for (let i = 0; i < zebraCount; i += 1) {
          inst.getMatrixAt(zebraOffset + i, mat);
          pos.setFromMatrixPosition(mat);
          stripePositions.push({ x: pos.x, y: pos.y, z: pos.z });
        }
      });
    }

    expect(totalZebras).toBe(canonical.length * 6);
    expect(totalStopLines).toBeGreaterThan(0);
    expect(totalStopLines).toBeLessThanOrEqual(canonicalStopLines.length);

    // Highway crown z-fighting guard: stripes on highway splines sit strictly above ASPHALT_CENTER_Y (0.042m)
    const splineClassById = new Map(FIXED_ROAD_SPLINES.map((s) => [s.id, s.roadClass]));
    let checkedHighway = 0;
    let checkedUrban = 0;
    for (const zone of canonical) {
      const wp = tileToWorld3D(zone.centerX, zone.centerY);
      const nearby = stripePositions.filter((p) => Math.hypot(p.x - wp.x, p.z - wp.z) < 3.5);
      expect(nearby.length).toBe(6);
      const isHighway = splineClassById.get(zone.splineId) === 'highway';
      for (const p of nearby) {
        if (isHighway) {
          expect(p.y).toBeGreaterThanOrEqual(ASPHALT_CENTER_Y + 0.008);
          checkedHighway += 1;
        } else {
          expect(p.y).toBeGreaterThanOrEqual(URBAN_ASPHALT_EDGE_Y + 0.018);
          checkedUrban += 1;
        }
      }
    }
    expect(checkedHighway).toBeGreaterThan(0);
    expect(checkedUrban).toBeGreaterThan(0);

    matLib.dispose();
  });

  it('animates waiting_crosswalk cleanly as idle (zero foot-sliding) while applying look-before-crossing head yaw', () => {
    const stateDry = resolveCharacterAnimState({
      dt: 0.05,
      paused: false,
      simTime: 1.0,
      speedMps: 0.02,
      posture: 'standing',
      facingAngle: 0,
      lookAngle: 0.65,
      bodyLean: 0,
      lateralLean: 0,
      strideAmplitude: 0,
      phaseSeed: 0.25,
      activity: 'waiting_crosswalk',
    });
    expect(stateDry).toBe('idle');

    // Verify CharacterAnimator3D articulates head/neck look-before-crossing left vs right cleanly
    const template = getFallbackCharacterRig('casual_a');
    const clips = getFallbackAnimationClips();
    const animator = new CharacterAnimator3D({
      mixerRoot: template.scene,
      userDataHost: template.scene,
      bonesByName: template.bonesByName,
      clips,
      initialClipKey: 'idle',
    });

    animator.update({
      dt: 0.05,
      paused: false,
      simTime: 1.0,
      speedMps: 0,
      posture: 'standing',
      facingAngle: 0,
      lookAngle: 0.65,
      bodyLean: 0,
      lateralLean: 0,
      strideAmplitude: 0,
      phaseSeed: 0.25,
      activity: 'waiting_crosswalk',
    });
    const headLeftQ = template.bonesByName.Head!.quaternion.clone();

    animator.update({
      dt: 0.05,
      paused: false,
      simTime: 1.5,
      speedMps: 0,
      posture: 'standing',
      facingAngle: 0,
      lookAngle: -0.65,
      bodyLean: 0,
      lateralLean: 0,
      strideAmplitude: 0,
      phaseSeed: 0.25,
      activity: 'waiting_crosswalk',
    });
    const headRightQ = template.bonesByName.Head!.quaternion.clone();

    expect(headLeftQ.angleTo(headRightQ)).toBeGreaterThan(0.2);
    animator.dispose();
  });
});
