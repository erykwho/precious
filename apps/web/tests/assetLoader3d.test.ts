import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  AssetLoader3D,
  CANONICAL_HUMANOID_BONES,
  type CharacterClipName,
  disposeObjectResources,
  getFallbackAnimationClips,
  getFallbackCharacterRig,
  getSharedAssetLoader3D,
  resetSharedAssetLoader3D,
} from '../src/engine3d/assetLoader3d';

describe('assetLoader3d — CC0 Asset Pipeline Loader & Deterministic Skinned Fallback', () => {
  it('constructs a real THREE.SkinnedMesh with all 19 canonical bones grounded at y = 0.00m', () => {
    const rig = getFallbackCharacterRig('test_archetype');
    expect(rig.isFallback).toBe(true);
    expect(rig.archetypeId).toBe('test_archetype');
    expect(rig.skinnedMeshes.length).toBeGreaterThanOrEqual(1);

    const mesh = rig.skinnedMeshes[0]!;
    expect(mesh).toBeInstanceOf(THREE.SkinnedMesh);
    expect(mesh.skeleton).toBeInstanceOf(THREE.Skeleton);
    expect(mesh.geometry.getAttribute('skinIndex')).toBeDefined();
    expect(mesh.geometry.getAttribute('skinWeight')).toBeDefined();

    for (const boneName of CANONICAL_HUMANOID_BONES) {
      expect(rig.bonesByName[boneName], `Missing canonical bone ${boneName}`).toBeDefined();
    }

    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox!;
    expect(box.min.y).toBeCloseTo(0.0, 2);
    expect(box.max.y).toBeCloseTo(1.74, 2);
  });

  it('produces all 9 canonical procedural AnimationClips and articulates bones via THREE.AnimationMixer', () => {
    const clips = getFallbackAnimationClips();
    const expectedNames: CharacterClipName[] = [
      'idle',
      'walk',
      'jog',
      'sprint',
      'sit',
      'lie_sleep',
      'talk',
      'work',
      'drive',
    ];

    for (const name of expectedNames) {
      const clip = clips[name];
      expect(clip).toBeInstanceOf(THREE.AnimationClip);
      expect(clip.duration).toBeGreaterThan(0);
      expect(clip.tracks.length).toBeGreaterThan(0);
    }

    // Drive walk clip on fallback skinned rig and confirm real bone rotation across time
    const rig = getFallbackCharacterRig('mixer_test');
    const mixer = new THREE.AnimationMixer(rig.scene);
    const action = mixer.clipAction(clips.walk);
    action.play();

    mixer.update(0.0);
    const hipAt0 = rig.bonesByName.LeftUpLeg!.rotation.z;
    mixer.update(0.25);
    const hipAtQuarter = rig.bonesByName.LeftUpLeg!.rotation.z;
    mixer.update(0.5);
    const hipAtThreeQuarters = rig.bonesByName.LeftUpLeg!.rotation.z;

    expect(Math.abs(hipAtQuarter - hipAt0)).toBeGreaterThan(0.25);
    expect(Math.abs(hipAtThreeQuarters - hipAtQuarter)).toBeGreaterThan(0.5);
  });

  it('provides headless-safe async loading, preloading, singleton lifecycle, and clean disposal', async () => {
    resetSharedAssetLoader3D();
    const loader = getSharedAssetLoader3D();
    expect(loader).toBeInstanceOf(AssetLoader3D);
    expect(getSharedAssetLoader3D()).toBe(loader);

    const { rigs, clips } = await loader.preloadCharacterAssets(['male_casual', 'female_casual']);
    expect(rigs.male_casual?.skinnedMeshes.length).toBeGreaterThanOrEqual(1);
    expect(rigs.female_casual?.skinnedMeshes.length).toBeGreaterThanOrEqual(1);
    expect(clips.walk.duration).toBeGreaterThan(0);

    const worldObj = await loader.loadWorldAsset('vehicles', 'sedan');
    expect(worldObj).toBeInstanceOf(THREE.Group);
    expect(worldObj.userData.fallback).toBe(true);

    expect(loader.getInFlightCount()).toBe(0);
    resetSharedAssetLoader3D();
    const nextLoader = getSharedAssetLoader3D();
    expect(nextLoader).not.toBe(loader);
    resetSharedAssetLoader3D();
  });

  it('prevents post-dispose animationCache repopulation and disposes SkinnedMesh skeletons cleanly', async () => {
    const loader = new AssetLoader3D();
    await loader.loadAnimationLibrary();
    expect(loader.getCachedAnimationCount()).toBe(1);

    loader.dispose();
    expect(loader.getCachedAnimationCount()).toBe(0);

    // Calling loadAnimationLibrary() after dispose returns safe fallback without repopulating cache
    const postDisposeClips = await loader.loadAnimationLibrary();
    expect(postDisposeClips.walk).toBeInstanceOf(THREE.AnimationClip);
    expect(loader.getCachedAnimationCount()).toBe(0);

    // disposeObjectResources disposes SkinnedMesh skeleton, geometry, and material cleanly
    const rig = getFallbackCharacterRig('dispose_skeleton_test');
    const skeletonDisposeSpy = vi.spyOn(rig.skeleton, 'dispose');
    const geoDisposeSpy = vi.spyOn(rig.skinnedMeshes[0]!.geometry, 'dispose');
    const mat = rig.skinnedMeshes[0]!.material as THREE.Material;
    const matDisposeSpy = vi.spyOn(mat, 'dispose');

    disposeObjectResources(rig.scene);

    expect(skeletonDisposeSpy).toHaveBeenCalledTimes(1);
    expect(geoDisposeSpy).toHaveBeenCalledTimes(1);
    expect(matDisposeSpy).toHaveBeenCalledTimes(1);
  });
});
