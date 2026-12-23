import { describe, expect, it } from 'vitest';
import { generatePlayerAppearance } from '@precious/core';
import {
  buildPortraitCacheKey,
  renderCharacterPortraitDataUrl,
} from '../src/ui/portraitRenderer';

describe('portraitRenderer — painterly deterministic portraits', () => {
  it('builds deterministic cache keys differentiating appearance, age band, mood, and seed', () => {
    const app = generatePlayerAppearance('portrait-seed-1');
    const other = generatePlayerAppearance('portrait-seed-2');

    const kBase = buildPortraitCacheKey({ appearance: app, ageYears: 24, mood: 'neutral', seedKey: 'a' });
    const kSame = buildPortraitCacheKey({ appearance: app, ageYears: 24, mood: 'neutral', seedKey: 'a' });
    expect(kSame).toBe(kBase);

    const kMood = buildPortraitCacheKey({ appearance: app, ageYears: 24, mood: 'hurt', seedKey: 'a' });
    expect(kMood).not.toBe(kBase);

    const kAge = buildPortraitCacheKey({ appearance: app, ageYears: 66, mood: 'neutral', seedKey: 'a' });
    expect(kAge).not.toBe(kBase);

    const kOther = buildPortraitCacheKey({ appearance: other, ageYears: 24, mood: 'neutral', seedKey: 'a' });
    expect(kOther).not.toBe(kBase);
  });

  it('gracefully returns null in headless environments without Canvas 2D', () => {
    const app = generatePlayerAppearance('headless-portrait');
    expect(() =>
      renderCharacterPortraitDataUrl({ appearance: app, ageYears: 30, mood: 'warm' }),
    ).not.toThrow();
    expect(renderCharacterPortraitDataUrl({ appearance: app, ageYears: 30, mood: 'warm' })).toBeNull();
  });
});
