import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  BodyBuild,
  FacialHairStyle,
  GlassesStyle,
  HairStyle,
  NpcSocialCue,
  PlayerAppearance,
  generatePlayerAppearance,
} from '@precious/core';
import {
  CharacterAssetLibrary3D,
  createCharacterAssetLibrary3D,
} from '../src/engine3d/characterAssets';
import {
  createCharacterRig3D,
  createFirstPersonHandsRig,
  disposeCharacterRig3D,
  getAppearanceKey,
  updateCharacterRig3D,
} from '../src/engine3d/characterBuilder3d';
import {
  createVehicleRig3D,
  setVehicleDriverAppearance,
} from '../src/engine3d/vehicleBuilder3d';
import { getTileTopY } from '../src/engine3d/terrainBuilder';

const ALL_HAIR_STYLES: HairStyle[] = [
  'short',
  'parted',
  'bob',
  'bun',
  'curly',
  'buzz',
  'long',
  'bald',
];
const ALL_FACIAL_HAIR: FacialHairStyle[] = ['none', 'stubble', 'beard', 'mustache'];
const ALL_GLASSES: GlassesStyle[] = ['none', 'round', 'square'];
const ALL_BUILDS: BodyBuild[] = ['slim', 'average', 'broad'];
const ALL_SOCIAL_CUES: NpcSocialCue[] = ['wave', 'nod', 'avoid', 'flinch', 'shiver'];

function makeBaseAppearance(overrides: Partial<PlayerAppearance> = {}): PlayerAppearance {
  return {
    skinHex: 0xdca37c,
    hairHex: 0x2c1b12,
    hairStyle: 'short',
    bodyBuild: 'average',
    heightScale: 1.0,
    shoulderScale: 1.0,
    facialHair: 'none',
    glasses: 'none',
    shirtHex: 0x2b4c7e,
    jacketHex: 0x1e3a5f,
    pantsHex: 0x334155,
    shoeHex: 0x18181b,
    accentHex: 0xe2e8f0,
    umbrellaHex: 0x0f766e,
    ...overrides,
  };
}

function getWorldUpOf(obj: THREE.Object3D): THREE.Vector3 {
  obj.updateMatrixWorld(true);
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  obj.getWorldQuaternion(q);
  return up.applyQuaternion(q).normalize();
}

describe('engine3d — characterBuilder3d, umbrella rig, 1P hands & shared pool', () => {
  it('differentiates ALL 14 PlayerAppearance fields in getAppearanceKey()', () => {
    const base = makeBaseAppearance();
    const baseKey = getAppearanceKey(base);
    const mutations: Array<Partial<PlayerAppearance>> = [
      { skinHex: 0x5d3722 },
      { hairHex: 0xd4a762 },
      { hairStyle: 'curly' },
      { bodyBuild: 'broad' },
      { heightScale: 1.07 },
      { shoulderScale: 1.14 },
      { facialHair: 'beard' },
      { glasses: 'round' },
      { shirtHex: 0xbe123c },
      { jacketHex: 0x365314 },
      { pantsHex: 0x3f2e21 },
      { shoeHex: 0x57534e },
      { accentHex: 0xfce7f3 },
      { umbrellaHex: 0x991b1b },
    ];
    expect(mutations.length).toBe(14);
    const seen = new Set<string>([baseKey]);
    for (const mut of mutations) {
      const k = getAppearanceKey({ ...base, ...mut });
      expect(k).not.toBe(baseKey);
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
  });

  it('builds ALL 8 hair styles, 4 facialHair styles, 3 glasses styles, and 3 builds cleanly with planted feet & 1:7.25 height', () => {
    const visibleBox = (obj: THREE.Object3D): THREE.Box3 => {
      const box = new THREE.Box3();
      const tmp = new THREE.Box3();
      obj.updateMatrixWorld(true);
      const visit = (node: THREE.Object3D) => {
        if (!node.visible) return;
        if (node instanceof THREE.Mesh && node.geometry) {
          node.geometry.computeBoundingBox();
          if (node.geometry.boundingBox) {
            tmp.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
            box.union(tmp);
          }
        }
        for (const child of node.children) visit(child);
      };
      visit(obj);
      return box;
    };

    const assets = createCharacterAssetLibrary3D();
    try {
      for (const hairStyle of ALL_HAIR_STYLES) {
        const rig = createCharacterRig3D(makeBaseAppearance({ hairStyle, facialHair: 'beard', glasses: 'round' }), assets, 1);
        const box = visibleBox(rig.bodyPivot);
        expect(Number.isFinite(box.min.y)).toBe(true);
        expect(Number.isFinite(box.max.y)).toBe(true);
        expect(Math.abs(box.min.y)).toBeLessThan(0.02);
        expect(box.max.y - box.min.y).toBeGreaterThan(1.7);
        expect(box.max.y - box.min.y).toBeLessThan(1.85);
        disposeCharacterRig3D(rig);
      }

      for (const facialHair of ALL_FACIAL_HAIR) {
        for (const glasses of ALL_GLASSES) {
          for (const bodyBuild of ALL_BUILDS) {
            const rig = createCharacterRig3D(
              makeBaseAppearance({ facialHair, glasses, bodyBuild, hairStyle: 'bob' }),
              assets,
              2,
            );
            const box = visibleBox(rig.bodyPivot);
            expect(Number.isFinite(box.min.y) && Number.isFinite(box.max.y)).toBe(true);
            expect(Math.abs(box.min.y)).toBeLessThan(0.02);
            disposeCharacterRig3D(rig);
          }
        }
      }
    } finally {
      assets.dispose();
    }
  });

  it('keeps umbrella strictly upright (world-up Y > 0.85, canopy above head) across idle, walk, sprint, wave, and all 5 social cues', () => {
    const assets = createCharacterAssetLibrary3D();
    const rig = createCharacterRig3D(makeBaseAppearance({ hairStyle: 'short' }), assets, 1);
    try {
      const testPoses: Array<{ label: string; overrides: Partial<Parameters<typeof updateCharacterRig3D>[1]> }> = [
        { label: 'idle', overrides: { strideAmplitude: 0 } },
        { label: 'walk-a', overrides: { strideAmplitude: 0.75, stridePhase: 0.8 } },
        { label: 'walk-b', overrides: { strideAmplitude: 0.75, stridePhase: 3.9 } },
        {
          label: 'sprint-lean-limp',
          overrides: {
            strideAmplitude: 1.0,
            stridePhase: 1.5,
            bodyLean: 0.8,
            lateralLean: -0.7,
            limpFactor: 0.4,
            facingAngle: 1.2,
          },
        },
        ...ALL_SOCIAL_CUES.map((cue) => ({
          label: `cue-${cue}`,
          overrides: { socialCue: cue, strideAmplitude: 0.4, stridePhase: 2.1 },
        })),
      ];

      for (const tc of testPoses) {
        updateCharacterRig3D(rig, {
          x: 5,
          y: 7,
          groundY: 0.14,
          facingAngle: 0.5,
          lookAngle: 0.9,
          stridePhase: 0,
          strideAmplitude: 0,
          bodyLean: 0,
          lateralLean: 0,
          posture: 'standing',
          hasUmbrella: true,
          simTime: 2.4,
          ...tc.overrides,
        });
        expect(rig.umbrella.visible, tc.label).toBe(true);
        const up = getWorldUpOf(rig.umbrella);
        expect(up.y, `${tc.label} world-up Y`).toBeGreaterThan(0.92);

        // Verify handle -> canopy rim -> canopy peak -> head crown order in world Y
        const handleWorld = new THREE.Vector3(0, 0, 0).applyMatrix4(rig.umbrella.matrixWorld);
        const tipWorld = new THREE.Vector3(0, 1.11, 0).applyMatrix4(rig.umbrella.matrixWorld);
        const headBone = rig.bonesByName.Head!;
        const headWorld = new THREE.Vector3(0, 0.118, 0).applyMatrix4(headBone.matrixWorld);
        expect(tipWorld.y, `${tc.label} tip > head`).toBeGreaterThan(headWorld.y + 0.15);
        expect(tipWorld.y, `${tc.label} tip > handle`).toBeGreaterThan(handleWorld.y + 0.95);
      }

      // While waving with umbrella, left arm must be raised instead of right dropping umbrella
      updateCharacterRig3D(rig, {
        x: 5,
        y: 7,
        facingAngle: 0,
        lookAngle: 0,
        stridePhase: 0,
        strideAmplitude: 0,
        bodyLean: 0,
        lateralLean: 0,
        posture: 'standing',
        hasUmbrella: true,
        socialCue: 'wave',
        simTime: 1.1,
        dt: 0.1,
      });
      const leftArm = rig.bonesByName.UpperArmL ?? rig.bonesByName.LeftArm!;
      expect(Math.abs(leftArm.rotation.z)).toBeGreaterThan(1.5);
    } finally {
      disposeCharacterRig3D(rig);
      assets.dispose();
    }
  });

  it('hides umbrella when seated, lying, attacking, or holding a weapon', () => {
    const assets = createCharacterAssetLibrary3D();
    const rig = createCharacterRig3D(makeBaseAppearance(), assets, 1);
    try {
      const base = {
        x: 6,
        y: 6,
        groundY: 0.17,
        facingAngle: 0,
        lookAngle: 0,
        stridePhase: 0,
        strideAmplitude: 0,
        bodyLean: 0,
        lateralLean: 0,
        hasUmbrella: true,
        simTime: 1,
      };
      updateCharacterRig3D(rig, { ...base, posture: 'seated', seatTopY: 0.65, dt: 0.25 });
      expect(rig.umbrella.visible).toBe(false);
      expect(rig.animator.getActiveClipName()).toBe('sit');
      // Hips sit cleanly near/above seat surface
      rig.root.updateMatrixWorld(true);
      const hipsBone = rig.bonesByName.Hips!;
      const pelvisY = new THREE.Vector3().setFromMatrixPosition(hipsBone.matrixWorld).y;
      expect(pelvisY).toBeGreaterThan(0.55);
      expect(pelvisY).toBeLessThan(0.85);

      updateCharacterRig3D(rig, { ...base, posture: 'lying', lyingSurfaceY: 0.73, dt: 0.25 });
      expect(rig.umbrella.visible).toBe(false);
      expect(rig.animator.getActiveClipName()).toBe('lie_sleep');
      // Zero backward -0.22m X shift bug!
      expect(Math.abs(rig.bodyPivot.position.x)).toBeLessThan(0.08);
      expect(rig.bodyPivot.position.y).toBeGreaterThanOrEqual(0.73 - 0.17 - 0.02);

      updateCharacterRig3D(rig, {
        ...base,
        posture: 'standing',
        equippedWeaponId: 'baseball_bat',
      });
      expect(rig.umbrella.visible).toBe(false);
      expect(rig.weaponMesh.children.length).toBeGreaterThan(0);

      updateCharacterRig3D(rig, {
        ...base,
        posture: 'standing',
        equippedWeaponId: null,
        attackSwingTimer: 0.2,
      });
      expect(rig.umbrella.visible).toBe(false);
    } finally {
      disposeCharacterRig3D(rig);
      assets.dispose();
    }
  });

  it('updates FirstPersonHandsRig sleeve color even when skinHex is identical across lives', () => {
    const assets = createCharacterAssetLibrary3D();
    const lifeA = makeBaseAppearance({ skinHex: 0xdca37c, jacketHex: 0x1e3a5f, shirtHex: 0x2b4c7e });
    const lifeB = makeBaseAppearance({ skinHex: 0xdca37c, jacketHex: 0x365314, shirtHex: 0x2b4c7e });
    const hands = createFirstPersonHandsRig(lifeA, assets);
    try {
      hands.update(lifeA, null, 0, 0, 0, true);
      const sleeveMeshA = hands.rightHand.children.find(
        (c): c is THREE.Mesh => c instanceof THREE.Mesh,
      )!;
      expect((sleeveMeshA.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0x1e3a5f);

      // Identical skinHex, different jacketHex -> sleeve MUST update immediately!
      hands.update(lifeB, 'kitchen_knife', 0.4, 0.5, 0, true);
      expect((sleeveMeshA.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0x365314);
      expect(hands.weaponSlot.children.length).toBe(1);

      // Left hand has analog wristwatch group
      expect(hands.leftHand.children.some((c) => c instanceof THREE.Group)).toBe(true);

      // Swap weapon to none and confirm clean cleanup
      hands.update(lifeB, null, 0.8, 0.5, 0, true);
      expect(hands.weaponSlot.children.length).toBe(0);
    } finally {
      hands.dispose();
      assets.dispose();
    }
  });

  it('keeps shared pool geometries/materials safe across rig disposal and toggles umbrella wetness', () => {
    const assets: CharacterAssetLibrary3D = createCharacterAssetLibrary3D();
    const canopyMat = assets.getUmbrellaCanopyMat(0x0f766e);
    expect(canopyMat.userData.shared).toBe(true);
    expect(canopyMat.roughness).toBeCloseTo(0.55);
    assets.setUmbrellaWetness(true);
    expect(canopyMat.roughness).toBeCloseTo(0.22);
    assets.setUmbrellaWetness(false);
    expect(canopyMat.roughness).toBeCloseTo(0.55);

    const headGeo = assets.getHeadGeo('average', 1);
    const disposeSpy = vi.spyOn(headGeo, 'dispose');
    const matDisposeSpy = vi.spyOn(canopyMat, 'dispose');

    const rig = createCharacterRig3D(makeBaseAppearance(), assets, 1);
    disposeCharacterRig3D(rig);
    // Shared pool assets must NOT be disposed when an individual NPC/player rig is evicted!
    expect(disposeSpy).not.toHaveBeenCalled();
    expect(matDisposeSpy).not.toHaveBeenCalled();

    // Library disposal frees shared resources exactly once
    assets.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(matDisposeSpy).toHaveBeenCalledTimes(1);
    expect(assets.isDisposed()).toBe(true);
  });

  it('syncs vehicle driver bust to appearance and updates terrain ground elevations accurately', () => {
    const assets = createCharacterAssetLibrary3D();
    const car = createVehicleRig3D('sedan', 0x2563eb);
    try {
      const p1 = generatePlayerAppearance('vida-alpha');
      const p2 = generatePlayerAppearance('vida-beta');
      setVehicleDriverAppearance(car, p1, assets);
      expect(car.driverGroup.children.length).toBe(1);
      expect(car.driverAppearanceKey).toBe(getAppearanceKey(p1));

      setVehicleDriverAppearance(car, p2, assets);
      expect(car.driverGroup.children.length).toBe(1);
      expect(car.driverAppearanceKey).toBe(getAppearanceKey(p2));

      expect(getTileTopY('road')).toBe(0.0);
      expect(getTileTopY('sidewalk')).toBe(0.14);
      expect(getTileTopY('floor_wood')).toBe(0.17);
      expect(getTileTopY('grass')).toBe(0.06);
    } finally {
      assets.dispose();
    }
  });

  it('toggles M3 carried props (bag, cup, tray) cleanly on rightHandSocket with shared materials and hides props/umbrella when lying', () => {
    const assets = createCharacterAssetLibrary3D();
    const rig = createCharacterRig3D(makeBaseAppearance(), assets, 1);
    try {
      expect(rig.carriedProps.bag.material).toBe(assets.propPaperBagMat);
      expect(rig.carriedProps.cup.material).toBe(assets.propCupMat);
      expect(rig.carriedProps.tray.material).toBe(assets.propTrayMat);
      expect(assets.propPaperBagMat.userData.shared).toBe(true);
      expect(assets.propCupMat.userData.shared).toBe(true);
      expect(assets.propTrayMat.userData.shared).toBe(true);

      const base = {
        x: 6,
        y: 6,
        groundY: 0.17,
        facingAngle: 0.2,
        lookAngle: 0.2,
        stridePhase: 0,
        strideAmplitude: 0,
        bodyLean: 0,
        lateralLean: 0,
        posture: 'standing' as const,
        hasUmbrella: false,
        simTime: 1.0,
        dt: 0.05,
      };

      updateCharacterRig3D(rig, { ...base, carriedProp: 'bag', activity: 'browsing_shop' });
      expect(rig.carriedProps.bag.visible).toBe(true);
      expect(rig.carriedProps.cup.visible).toBe(false);
      expect(rig.carriedProps.tray.visible).toBe(false);
      expect(rig.umbrella.visible).toBe(false);

      updateCharacterRig3D(rig, { ...base, carriedProp: 'tray', activity: 'working_counter' });
      expect(rig.carriedProps.tray.visible).toBe(true);
      expect(rig.carriedProps.bag.visible).toBe(false);
      expect(rig.carriedProps.cup.visible).toBe(false);

      updateCharacterRig3D(rig, {
        ...base,
        posture: 'seated',
        seatTopY: 0.65,
        carriedProp: 'cup',
        activity: 'sitting_table',
      });
      expect(rig.carriedProps.cup.visible).toBe(true);
      expect(rig.carriedProps.bag.visible).toBe(false);
      expect(rig.carriedProps.tray.visible).toBe(false);
      expect(rig.umbrella.visible).toBe(false);

      updateCharacterRig3D(rig, {
        ...base,
        posture: 'lying',
        lyingSurfaceY: 0.73,
        hasUmbrella: true,
        carriedProp: 'cup',
        activity: 'sleeping',
      });
      expect(rig.carriedProps.bag.visible).toBe(false);
      expect(rig.carriedProps.cup.visible).toBe(false);
      expect(rig.carriedProps.tray.visible).toBe(false);
      expect(rig.umbrella.visible).toBe(false);
    } finally {
      disposeCharacterRig3D(rig);
      assets.dispose();
    }
  });
});
