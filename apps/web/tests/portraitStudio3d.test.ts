import { afterEach, describe, expect, it, vi } from 'vitest';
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
});
