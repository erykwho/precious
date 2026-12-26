import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { computeAgedAppearance, generatePlayerAppearance } from '@precious/core';
import {
  PORTRAIT_CAMERA_FOV_DEG,
  PORTRAIT_HEIGHT,
  PORTRAIT_MOOD_CONFIGS,
  PORTRAIT_WIDTH,
  PortraitStudio3D,
  type PortraitMood,
  computePortraitAgedAppearance,
  computePortraitBustFraming,
  disposeSharedPortraitStudio3D,
  getSharedPortraitStudio3D,
} from '../src/engine3d/portraitStudio3d';
import {
  type CharacterPortraitInput,
  buildPortraitCacheKey,
  clearPortraitCache,
  getPortraitRenderVersion,
  renderCharacterPortraitDataUrl,
  subscribePortraitUpdates,
} from '../src/ui/portraitRenderer';

describe('portraitStudio3d — 3D Bust Portrait Studio, Moods, Aging & Headless Fallback Safety', () => {
  afterEach(() => {
    disposeSharedPortraitStudio3D();
    clearPortraitCache();
    vi.unstubAllGlobals();
  });

  it('is 100% headless-safe in Node (typeof document === undefined) without throwing', () => {
    const studio = new PortraitStudio3D();
    const appearance = generatePlayerAppearance('studio-headless');
    expect(studio.isWebGLAvailable()).toBe(false);
    expect(() => studio.ensurePreloadStarted()).not.toThrow();
    expect(studio.renderBustDataUrl({ appearance, ageYears: 24, mood: 'neutral' })).toBeNull();
    expect(() => studio.dispose()).not.toThrow();

    const input: CharacterPortraitInput = {
      appearance,
      ageYears: 24,
      mood: 'warm',
      seedKey: 'studio-headless',
    };
    expect(buildPortraitCacheKey(input)).toContain('|warm|studio-headless');
    expect(renderCharacterPortraitDataUrl(input)).toBeNull();
  });

  it('gracefully falls back to Canvas 2D when WebGL2/WebGL context creation returns null', () => {
    const fake2dCtx = {
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      arc: () => {},
      ellipse: () => {},
      closePath: () => {},
      fill: () => {},
      stroke: () => {},
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      arcTo: () => {},
      rect: () => {},
      clip: () => {},
      clearRect: () => {},
      setLineDash: () => {},
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
    };

    const fakeCanvas = () => ({
      width: PORTRAIT_WIDTH,
      height: PORTRAIT_HEIGHT,
      addEventListener: () => {},
      removeEventListener: () => {},
      getContext: (kind: string) => (kind === '2d' ? fake2dCtx : null),
      toDataURL: () => 'data:image/png;base64,FALLBACK2D',
    });

    vi.stubGlobal('document', {
      createElement: () => fakeCanvas(),
    });

    const appearance = generatePlayerAppearance('webgl-null-test');
    const url = renderCharacterPortraitDataUrl({
      appearance,
      ageYears: 30,
      mood: 'neutral',
      seedKey: 'webgl-null-test',
    });
    expect(url).toBe('data:image/png;base64,FALLBACK2D');
    expect(getSharedPortraitStudio3D().isWebGLAvailable()).toBe(false);

    // clearPortraitCache allows fresh render cleanly
    clearPortraitCache();
    const url2 = renderCharacterPortraitDataUrl({
      appearance,
      ageYears: 30,
      mood: 'warm',
      seedKey: 'webgl-null-test',
    });
    expect(url2).toBe('data:image/png;base64,FALLBACK2D');
  });

  it('defines distinct studio lighting, rim colors, and expressions for all 7 PortraitMoods', () => {
    const moods: PortraitMood[] = ['neutral', 'warm', 'tired', 'hurt', 'tense', 'sick', 'deceased'];
    const rimHexes = new Set<string>();
    for (const m of moods) {
      const cfg = PORTRAIT_MOOD_CONFIGS[m];
      expect(cfg).toBeDefined();
      expect(cfg.keyIntensity).toBeGreaterThan(1.0);
      expect(cfg.rimIntensity).toBeGreaterThan(1.0);
      rimHexes.add(cfg.rimHex);
    }
    expect(rimHexes.size).toBe(7);
    expect(PORTRAIT_MOOD_CONFIGS.deceased.eyesClosed).toBe(true);
    expect(PORTRAIT_MOOD_CONFIGS.warm.rimHex).toBe('#f59e0b');
    expect(PORTRAIT_MOOD_CONFIGS.hurt.rimHex).toBe('#f87171');
    expect(PORTRAIT_MOOD_CONFIGS.sick.pallorTint).toBeGreaterThan(0);
    expect(PORTRAIT_MOOD_CONFIGS.tired.lidDrop).toBeGreaterThan(0.3);
    expect(PORTRAIT_MOOD_CONFIGS.tense.browDownWeight).toBeGreaterThan(0.5);
  });

  it('computes 32° telephoto Head-bone framing with extra headroom for tall hair styles (bun/curly)', () => {
    const shortFraming = computePortraitBustFraming(1.58, 'short');
    const bunFraming = computePortraitBustFraming(1.58, 'bun');
    const curlyFraming = computePortraitBustFraming(1.58, 'curly');

    expect(shortFraming.fovDeg).toBe(PORTRAIT_CAMERA_FOV_DEG);
    expect(shortFraming.fovDeg).toBe(32);
    expect(bunFraming.extraHeadroom).toBeGreaterThan(shortFraming.extraHeadroom);
    expect(curlyFraming.extraHeadroom).toBeGreaterThan(shortFraming.extraHeadroom);
    expect(bunFraming.distance).toBeGreaterThan(shortFraming.distance);
    expect(bunFraming.lookTargetY).toBeGreaterThan(shortFraming.lookTargetY);
  });

  it('applies idempotent-safe aging for age >= 50 without double-washing pre-aged appearances', () => {
    const youngBase = { ...generatePlayerAppearance('aging-portrait'), hairHex: 0x2c221b };

    // Age < 50: untouched
    const at28 = computePortraitAgedAppearance(youngBase, 28, 'neutral');
    expect(at28.grayFactor).toBe(0);
    expect(at28.appearance.hairHex).toBe(0x2c221b);

    // Un-aged LifeSummary passed with age 68: hair MUST silver cleanly
    const unagedAt68 = computePortraitAgedAppearance(youngBase, 68, 'deceased');
    expect(unagedAt68.grayFactor).toBeGreaterThan(0.5);
    expect(unagedAt68.appearance.hairHex).not.toBe(0x2c221b);
    expect(unagedAt68.seniorSpinePitch).toBeGreaterThan(0);

    // Already-aged live player appearance at age 72: idempotent (does not over-wash!)
    const preAged72 = computeAgedAppearance(youngBase, 72);
    const secondPass = computePortraitAgedAppearance(preAged72, 72, 'neutral');
    expect(secondPass.appearance.hairHex).toBe(preAged72.hairHex);
  });

  it('supports singleton lifecycle disposal and clean portrait update subscriptions', () => {
    const s1 = getSharedPortraitStudio3D();
    expect(getSharedPortraitStudio3D()).toBe(s1);
    const initialVer = getPortraitRenderVersion();
    expect(typeof initialVer).toBe('number');

    const listener = vi.fn();
    const unsub = subscribePortraitUpdates(listener);
    expect(typeof unsub).toBe('function');
    unsub();

    disposeSharedPortraitStudio3D();
    const s2 = getSharedPortraitStudio3D();
    expect(s2).not.toBe(s1);
    disposeSharedPortraitStudio3D();
  });

  it('re-subscribes to recreated PortraitStudio3D after disposeSharedPortraitStudio3D() (React StrictMode lifecycle)', () => {
    const fake2dCtx = {
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      arc: () => {},
      ellipse: () => {},
      closePath: () => {},
      fill: () => {},
      stroke: () => {},
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      arcTo: () => {},
      rect: () => {},
      clip: () => {},
      clearRect: () => {},
      setLineDash: () => {},
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
    };

    const fakeCanvas = () => ({
      width: PORTRAIT_WIDTH,
      height: PORTRAIT_HEIGHT,
      addEventListener: () => {},
      removeEventListener: () => {},
      getContext: (kind: string) => (kind === '2d' ? fake2dCtx : null),
      toDataURL: () => 'data:image/png;base64,FALLBACK2D',
    });
    vi.stubGlobal('document', { createElement: () => fakeCanvas() });

    const appearance = generatePlayerAppearance('strictmode-resub-test');
    const spec: CharacterPortraitInput = {
      appearance,
      ageYears: 25,
      mood: 'neutral',
      seedKey: 'strictmode-resub-test',
    };

    const listener = vi.fn();
    const unsub = subscribePortraitUpdates(listener);
    try {
      const studio1 = getSharedPortraitStudio3D();
      // Mount 1 caches 2D fallback while GLBs are still loading
      expect(renderCharacterPortraitDataUrl(spec)).toBe('data:image/png;base64,FALLBACK2D');

      // React StrictMode effect cleanup disposes Studio #1
      disposeSharedPortraitStudio3D();

      // Mount 2 renders via portraitRenderer -> must re-subscribe to recreated Studio #2 & invalidate stale cache
      const studio2 = getSharedPortraitStudio3D();
      expect(studio2).not.toBe(studio1);
      const renderBustSpy = vi.spyOn(studio2, 'renderBustDataUrl').mockReturnValue('data:image/png;base64,BUST3D_V2');
      const urlAfterRemount = renderCharacterPortraitDataUrl(spec);
      expect(renderBustSpy).toHaveBeenCalledTimes(1);
      expect(urlAfterRemount).toBe('data:image/png;base64,BUST3D_V2');

      // Trigger upgrade notification on Studio #2 (simulating asset preload finish / context restore)
      const verBefore = getPortraitRenderVersion();
      (studio2 as unknown as { onContextRestored: () => void }).onContextRestored();
      expect(getPortraitRenderVersion()).toBe(verBefore + 1);
      expect(listener).toHaveBeenCalledTimes(1);

      // Cache must have been cleared by Studio #2 upgrade notification, causing fresh bust render
      renderBustSpy.mockReturnValue('data:image/png;base64,BUST3D_V3');
      expect(renderCharacterPortraitDataUrl(spec)).toBe('data:image/png;base64,BUST3D_V3');
      expect(renderBustSpy).toHaveBeenCalledTimes(2);
    } finally {
      unsub();
    }
  });

  it('keeps relaxed downward idle arm pose during renderer.render (zero T-pose), fits beard cleanly, and hides long hair for buzz', async () => {
    const fsModuleName = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsModuleName)) as {
      readFileSync: (p: URL) => Uint8Array;
    };
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
    const { consolidateQuaterniusTemplate, retargetUalClipToQuaterniusRig } = await import(
      '../src/engine3d/characterRetarget3d'
    );
    const { createCharacterAssetLibrary3D } = await import('../src/engine3d/characterAssets');

    const decoderReady = (MeshoptDecoder as unknown as { ready?: Promise<void> }).ready;
    if (decoderReady) await decoderReady;

    const gltfLoader = new GLTFLoader();
    gltfLoader.setMeshoptDecoder(MeshoptDecoder);
    const parseGlb = async (rel: string) => {
      const buf = fs.readFileSync(new URL(rel, import.meta.url));
      return new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((res, rej) =>
        gltfLoader.parse(new Uint8Array(buf).buffer, '', res as (g: unknown) => void, rej),
      );
    };

    const ual = await parseGlb('../public/assets/characters/anims/ual_life_sim_clips.glb');
    const idleSrc = ual.animations.find((c) => c.name === 'Idle_Loop')!;
    const maleRaw = await parseGlb('../public/assets/characters/male_casual.glb');
    const femaleRaw = await parseGlb('../public/assets/characters/female_casual.glb');

    const toRigTemplate = (scene: THREE.Group, archetypeId: string, skeletonFamily: 'male' | 'female') => {
      const skinnedMeshes: THREE.SkinnedMesh[] = [];
      const bonesByName: Record<string, THREE.Bone> = {};
      let skeleton: THREE.Skeleton | null = null;
      scene.traverse((o) => {
        if ((o as THREE.Bone).isBone) bonesByName[o.name] = o as THREE.Bone;
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
          const sm = o as THREE.SkinnedMesh;
          skinnedMeshes.push(sm);
          if (!skeleton && sm.skeleton) skeleton = sm.skeleton;
        }
      });
      return {
        archetypeId,
        scene,
        skinnedMeshes,
        skeleton: skeleton ?? new THREE.Skeleton(Object.values(bonesByName)),
        bonesByName,
        isFallback: false,
        skeletonFamily,
      };
    };

    const maleConsolidated = consolidateQuaterniusTemplate(maleRaw.scene, 'male_casual');
    const femaleConsolidated = consolidateQuaterniusTemplate(femaleRaw.scene, 'female_casual');
    const maleTemplate = toRigTemplate(maleConsolidated.scene, 'male_casual', 'male');
    const femaleTemplate = toRigTemplate(femaleConsolidated.scene, 'female_casual', 'female');
    const maleIdle = retargetUalClipToQuaterniusRig(idleSrc, ual.scene, maleTemplate.scene, 'idle');
    const femaleIdle = retargetUalClipToQuaterniusRig(idleSrc, ual.scene, femaleTemplate.scene, 'idle');

    // Stub minimal document + studio internals so renderBustDataUrl executes its real posing & render pipeline in Node
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });

    const studio = new PortraitStudio3D();
    const charAssets = createCharacterAssetLibrary3D();
    const studioScene = new THREE.Scene();
    const studioCam = new THREE.PerspectiveCamera(PORTRAIT_CAMERA_FOV_DEG, PORTRAIT_WIDTH / PORTRAIT_HEIGHT, 0.08, 10);
    const hemi = new THREE.HemisphereLight(0xeef4ff, 0x3a322c, 0.62);
    const key = new THREE.DirectionalLight(0xfff4e6, 1.95);
    const fill = new THREE.DirectionalLight(0xcbdcf5, 0.72);
    const rim = new THREE.DirectionalLight(0x7dd3fc, 1.65);
    studioScene.add(hemi, key, fill, rim);

    let capturedDirLY = 0;
    let capturedDirRY = 0;
    let capturedUpperArmLQuatDiff = 0;
    let capturedBeardMinY = 0;
    let capturedBeardMaxX = 0;
    let capturedBuzzHairVisible: boolean | null = null;
    let capturedHasBuzzCap = false;

    const fakeRenderer = {
      render: (sceneObj: THREE.Scene) => {
        sceneObj.updateMatrixWorld(true);
        const findByName = (n: string): THREE.Object3D | null => {
          let found: THREE.Object3D | null = null;
          sceneObj.traverse((o) => {
            if (!found && o.name === n) found = o;
          });
          return found;
        };
        const uArmL = findByName('UpperArmL');
        const lArmL = findByName('LowerArmL');
        const uArmR = findByName('UpperArmR');
        const lArmR = findByName('LowerArmR');
        if (uArmL && lArmL && uArmR && lArmR) {
          const pUL = new THREE.Vector3().setFromMatrixPosition(uArmL.matrixWorld);
          const pLL = new THREE.Vector3().setFromMatrixPosition(lArmL.matrixWorld);
          const pUR = new THREE.Vector3().setFromMatrixPosition(uArmR.matrixWorld);
          const pLR = new THREE.Vector3().setFromMatrixPosition(lArmR.matrixWorld);
          capturedDirLY = pLL.sub(pUL).normalize().y;
          capturedDirRY = pLR.sub(pUR).normalize().y;
          capturedUpperArmLQuatDiff = uArmL.quaternion.angleTo(new THREE.Quaternion());
        }
        const beardMesh = findByName('ModularFacialHair') as THREE.Mesh | null;
        if (beardMesh && beardMesh.geometry) {
          beardMesh.geometry.computeBoundingBox();
          capturedBeardMinY = beardMesh.geometry.boundingBox!.min.y;
          capturedBeardMaxX = beardMesh.geometry.boundingBox!.max.x;
        }
        const hairMesh = findByName('CharacterHair');
        if (hairMesh) {
          capturedBuzzHairVisible = hairMesh.visible;
        }
        capturedHasBuzzCap = Boolean(findByName('ModularBuzzCap'));
      },
      dispose: () => {},
      getContext: () => ({ getExtension: () => null }),
    };

    const fake2dCtx = {
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {},
      drawImage: () => {},
      fillStyle: '',
    };

    const sPriv = studio as unknown as Record<string, unknown>;
    sPriv.renderer = fakeRenderer;
    sPriv.glCanvas = { removeEventListener: () => {} };
    sPriv.compositeCanvas = { toDataURL: () => 'data:image/png;base64,TEST3D' };
    sPriv.compositeCtx = fake2dCtx;
    sPriv.scene = studioScene;
    sPriv.camera = studioCam;
    sPriv.hemiLight = hemi;
    sPriv.keyLight = key;
    sPriv.fillLight = fill;
    sPriv.rimLight = rim;
    sPriv.charAssets = charAssets;
    sPriv.preloadRequested = true;

    let activeTemplate = maleTemplate;
    let activeIdle = maleIdle;
    sPriv.assetLoader = {
      hasLoadedCharacterTemplates: () => true,
      getCachedCharacterBaseSync: () => activeTemplate,
      getRetargetedClipsForFamilySync: () => ({ idle: activeIdle }),
      subscribeCharacterAssetsReady: () => () => {},
      preloadCharacterAssets: () => Promise.resolve({ rigs: {}, clips: {} }),
    };

    try {
      // 1. Male with full beard: arms MUST hang downward during renderer.render (ZERO T-pose!) & beard wraps chin cleanly
      const beardedAppearance = {
        ...generatePlayerAppearance('vida-90a33'),
        facialHair: 'beard' as const,
        hairStyle: 'short' as const,
      };
      const maleUrl = studio.renderBustDataUrl({
        appearance: beardedAppearance,
        ageYears: 26,
        mood: 'neutral',
        seedKey: 'vida-90a33',
      });
      expect(maleUrl).toBe('data:image/png;base64,TEST3D');
      expect(capturedDirLY, 'UpperArmL must hang downward (not horizontal T-pose)').toBeLessThan(-0.7);
      expect(capturedDirRY, 'UpperArmR must hang downward (not horizontal T-pose)').toBeLessThan(-0.7);
      expect(capturedUpperArmLQuatDiff).toBeGreaterThan(0.4);
      // Beard wraps cleanly in front of Quaternius chin (+0.113m) without stabbing into neck/collar (minY >= -0.025m)
      expect(capturedBeardMaxX).toBeGreaterThanOrEqual(0.118);
      expect(capturedBeardMinY).toBeGreaterThan(-0.025);

      // 2. Female with buzz cut ('Raspado'): CharacterHair MUST be hidden and ModularBuzzCap attached!
      activeTemplate = femaleTemplate;
      activeIdle = femaleIdle;
      const buzzFemaleAppearance = {
        ...generatePlayerAppearance('vida-hsk9b'),
        facialHair: 'none' as const,
        hairStyle: 'buzz' as const,
      };
      const femaleUrl = studio.renderBustDataUrl({
        appearance: buzzFemaleAppearance,
        ageYears: 20,
        mood: 'warm',
        seedKey: 'vida-hsk9b',
      });
      expect(femaleUrl).toBe('data:image/png;base64,TEST3D');
      expect(capturedDirLY, 'Female UpperArmL must hang downward').toBeLessThan(-0.7);
      expect(capturedDirRY, 'Female UpperArmR must hang downward').toBeLessThan(-0.7);
      expect(capturedBuzzHairVisible, 'Long female CharacterHair must be hidden for buzz style').toBe(false);
      expect(capturedHasBuzzCap, 'ModularBuzzCap must be attached for buzz style').toBe(true);
    } finally {
      studio.dispose();
    }
  });
});
