import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { PlayerAppearance } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import { createCharacterAssetLibrary3D } from '../src/engine3d/characterAssets';
import {
  buildDriverBust3D,
  createCharacterRig3D,
  disposeCharacterRig3D,
  updateCharacterRig3D,
} from '../src/engine3d/characterBuilder3d';
import {
  buildEyebrowsGeometry,
  buildEyelidGeometry,
  buildHairGeometry,
  buildHandGeometry,
} from '../src/engine3d/characterGeometry';

const BASE_APPEARANCE: PlayerAppearance = {
  skinHex: 0xdca37c,
  hairHex: 0x3b261b,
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
};

describe('Epoch 11 PR 11A — Character sculpting, idle/posture animation, zero-shader-fork safety & mobile joystick', () => {
  it('keeps shared skin/hair/fabric/pants materials free of shader-forking flags and strengthens shadowDiscMat', () => {
    const assets = createCharacterAssetLibrary3D();
    try {
      const skin = assets.getSkinMat(BASE_APPEARANCE.skinHex);
      const hair = assets.getHairMat(BASE_APPEARANCE.hairHex, false);
      const shirt = assets.getFabricMat(BASE_APPEARANCE.shirtHex, 'shirt');
      const jacket = assets.getFabricMat(BASE_APPEARANCE.jacketHex, 'jacket');
      const pants = assets.getPantsMat(BASE_APPEARANCE.pantsHex);

      const defaultMat = new THREE.MeshStandardMaterial();
      const defaultKey = defaultMat.customProgramCacheKey();
      defaultMat.dispose();
      for (const mat of [skin, hair, shirt, jacket, pants]) {
        expect(mat.vertexColors).toBe(false);
        expect(mat.emissiveMap).toBeNull();
        expect(mat.customProgramCacheKey()).toBe(defaultKey);
      }
      expect(assets.shadowDiscMat.vertexColors).toBe(false);
      // In Node headless tests contactShadowTex is null -> 0.34 fallback; in browser -> 0.72
      expect(assets.shadowDiscMat.opacity).toBeCloseTo(
        assets.textures.contactShadowTex ? 0.72 : 0.34,
        4,
      );
    } finally {
      assets.dispose();
    }
  });

  it('builds refined eyelid lash ridge, tapered eyebrows, sculpted hair variants, and rounded LOD2 hands', () => {
    const eyelid = buildEyelidGeometry();
    const brows = buildEyebrowsGeometry('average');
    const shortHair = buildHairGeometry('short', 'average', 1)!;
    const partedHair = buildHairGeometry('parted', 'average', 1)!;
    const bunHair = buildHairGeometry('bun', 'average', 1)!;
    const curlyHair = buildHairGeometry('curly', 'average', 1)!;
    const driverHand = buildHandGeometry(-1, 2);

    try {
      expect(eyelid.getAttribute('position').count).toBeGreaterThan(80);
      expect(brows.getAttribute('position').count).toBeGreaterThan(100);
      for (const geo of [shortHair, partedHair, bunHair, curlyHair, driverHand]) {
        expect(geo).toBeTruthy();
        const pos = geo.getAttribute('position');
        expect(pos.count).toBeGreaterThan(60);
        geo.computeBoundingBox();
        expect(Number.isFinite(geo.boundingBox!.min.x)).toBe(true);
        expect(Number.isFinite(geo.boundingBox!.max.y)).toBe(true);
      }

      // Bun extends smoothly behind occiput with hair-tie band connecting crown and chignon
      bunHair.computeBoundingBox();
      expect(bunHair.boundingBox!.min.x).toBeLessThan(-0.14);
      // Curly clusters cover cohesive volume around crown
      expect(curlyHair.getAttribute('position').count).toBeGreaterThan(shortHair.getAttribute('position').count * 0.5);
    } finally {
      eyelid.dispose();
      brows.dispose();
      shortHair.dispose();
      partedHair.dispose();
      bunHair.dispose();
      curlyHair.dispose();
      driverHand.dispose();
    }
  });

  it('drives deterministic idle weight-shift and periodic head scan only when stationary without gaze lock or social cue', () => {
    const assets = createCharacterAssetLibrary3D();
    const rig = createCharacterRig3D(BASE_APPEARANCE, assets, 1);
    try {
      updateCharacterRig3D(rig, {
        x: 6,
        y: 9,
        facingAngle: 0,
        lookAngle: 0,
        stridePhase: 0,
        strideAmplitude: 0,
        bodyLean: 0,
        lateralLean: 0,
        posture: 'standing',
        simTime: 2.3,
      });
      const zA = rig.pelvis.position.z;
      const yawA = rig.head.rotation.y;
      const rollA = rig.torso.rotation.x;
      expect(Math.abs(yawA)).toBeLessThanOrEqual(0.1401);

      updateCharacterRig3D(rig, {
        x: 6,
        y: 9,
        facingAngle: 0,
        lookAngle: 0,
        stridePhase: 0,
        strideAmplitude: 0,
        bodyLean: 0,
        lateralLean: 0,
        posture: 'standing',
        simTime: 5.1,
      });
      expect(
        Math.abs(rig.pelvis.position.z - zA) +
          Math.abs(rig.head.rotation.y - yawA) +
          Math.abs(rig.torso.rotation.x - rollA),
      ).toBeGreaterThan(0.004);

      // Active dialogue/alert gaze locks headYaw cleanly to -relLook without idle scan drift
      updateCharacterRig3D(rig, {
        x: 6,
        y: 9,
        facingAngle: 0,
        lookAngle: 0.45,
        stridePhase: 0,
        strideAmplitude: 0,
        bodyLean: 0,
        lateralLean: 0,
        posture: 'standing',
        simTime: 2.3,
      });
      expect(rig.head.rotation.y).toBeCloseTo(-0.45, 5);
      expect(rig.pelvis.position.z).not.toBeNaN();

      // Natural asymmetry in seated & lying postures
      updateCharacterRig3D(rig, {
        x: 6,
        y: 9,
        facingAngle: 0,
        lookAngle: 0,
        stridePhase: 0,
        strideAmplitude: 0,
        bodyLean: 0,
        lateralLean: 0,
        posture: 'seated',
        simTime: 1.0,
      });
      expect(rig.leftKnee.rotation.z).not.toBeCloseTo(rig.rightKnee.rotation.z, 2);
      expect(rig.leftElbow.rotation.z).not.toBeCloseTo(rig.rightElbow.rotation.z, 2);

      updateCharacterRig3D(rig, {
        x: 6,
        y: 9,
        facingAngle: 0,
        lookAngle: 0,
        stridePhase: 0,
        strideAmplitude: 0,
        bodyLean: 0,
        lateralLean: 0,
        posture: 'lying',
        simTime: 1.0,
      });
      expect(rig.leftKnee.rotation.z).not.toBeCloseTo(rig.rightKnee.rotation.z, 2);
      expect(rig.leftElbow.rotation.z).not.toBeCloseTo(rig.rightElbow.rotation.z, 2);

      const bust = buildDriverBust3D(BASE_APPEARANCE, assets);
      const bustBox = new THREE.Box3().setFromObject(bust);
      expect(Number.isFinite(bustBox.max.x)).toBe(true);
      expect(bustBox.max.x).toBeGreaterThan(0.28);
    } finally {
      disposeCharacterRig3D(rig);
      assets.dispose();
    }
  });

  it('sizes/repositions VirtualJoystick cleanly without blur and ships v3.30.0 changelog', async () => {
    const fsModuleName = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsModuleName)) as {
      readFileSync: (path: URL, enc: string) => string;
    };
    const css = fs.readFileSync(new URL('../src/styles/career-and-polish.css', import.meta.url), 'utf8');
    const joyBlock = css.match(/\.virtual-joystick\s*\{[\s\S]*?\}/)?.[0] ?? '';
    expect(joyBlock).toContain('width: 88px;');
    expect(joyBlock).toContain('height: 88px;');
    expect(joyBlock).toContain('opacity: 0.78;');
    expect(joyBlock).toContain('bottom: calc(env(safe-area-inset-bottom, 0px) + 278px);');
    expect(joyBlock).toContain('left: calc(env(safe-area-inset-left, 0px) + 14px);');
    expect(joyBlock).not.toContain('backdrop-filter');
    expect(css).toMatch(/\.virtual-joystick\.active\s*\{\s*opacity:\s*1;\s*\}/);

    const joyTsx = fs.readFileSync(new URL('../src/ui/VirtualJoystick.tsx', import.meta.url), 'utf8');
    expect(joyTsx).toContain('const PAD_RADIUS = 42;');

    expect(APP_VERSION).toBe('3.30.0');
    expect(CHANGELOG_ENTRIES[0]?.version).toBe('3.30.0');
    expect(CHANGELOG_ENTRIES[0]?.date).toBe('24/12/2026');
    const text = `${CHANGELOG_ENTRIES[0]?.title ?? ''} ${(CHANGELOG_ENTRIES[0]?.highlights ?? []).join(' ')}`;
    expect(text).toContain('Época 10');
    expect(text).toContain('calçadas');
    expect(text).toContain('sobrancelhas');
  });
});
