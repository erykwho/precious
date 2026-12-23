import { describe, expect, it } from 'vitest';
import type { TileKind, WeatherKind } from '@precious/core';
import {
  OUTDOOR_OPEN_SKY,
  OUTDOOR_WET_PAVED,
  computeAmbientGrade,
  computeAtmosphericMist,
  computeCastShadowParams,
  computeCloudShadowAlpha,
  computeGoldenHourGlow,
  computeOutdoorTileFlags,
  computeStormLightningFlash,
  computeSurfaceWetness,
  isOutdoorOpenSkyTile,
} from './lightingMath';

describe('lightingMath (M3 deterministic lighting, shadows & atmosphere)', () => {
  describe('computeAmbientGrade', () => {
    it('is 100% deterministic for identical inputs', () => {
      const a = computeAmbientGrade(18.25, 'rain', 0.72);
      const b = computeAmbientGrade(18.25, 'rain', 0.72);
      expect(a).toEqual(b);
    });

    it('produces crisp neutral daylight (0xffffff) at midday clear sky', () => {
      const noon = computeAmbientGrade(12.5, 'clear', 0);
      expect(noon.multiplyTint).toBe(0xffffff);
      expect(noon.nightFactor).toBe(0);
      expect(noon.goldenFactor).toBe(0);
      expect(noon.emissiveStrength).toBe(0);
      expect(noon.wetness).toBe(0);
      expect(noon.vignetteAlpha).toBeGreaterThanOrEqual(0.14);
      expect(noon.vignetteAlpha).toBeLessThanOrEqual(0.2);
    });

    it('produces warm amber-rose tint at dawn and burnt-orange tint at golden hour', () => {
      const dawn = computeAmbientGrade(6.0, 'clear', 0);
      expect(dawn.r).toBeGreaterThan(dawn.g);
      expect(dawn.g).toBeGreaterThan(dawn.b);
      expect(dawn.goldenFactor).toBeGreaterThan(0.8);

      const golden = computeAmbientGrade(18.5, 'clear', 0);
      expect(golden.r).toBeGreaterThan(golden.g);
      expect(golden.g).toBeGreaterThan(golden.b);
      expect(golden.goldenFactor).toBeGreaterThan(0.8);
      expect(golden.multiplyTint).not.toBe(0xffffff);
    });

    it('produces deep cool blue-indigo night preserving readability floor during night + storm', () => {
      const nightClear = computeAmbientGrade(23.0, 'clear', 0);
      expect(nightClear.b).toBeGreaterThan(nightClear.g);
      expect(nightClear.g).toBeGreaterThan(nightClear.r);
      expect(nightClear.nightFactor).toBe(1);
      expect(nightClear.emissiveStrength).toBe(1);

      const nightStorm = computeAmbientGrade(2.0, 'storm', 1.0);
      // Readability floor guarantees night+storm never crushes to muddy black
      expect(nightStorm.r).toBeGreaterThanOrEqual(0.24);
      expect(nightStorm.g).toBeGreaterThanOrEqual(0.30);
      expect(nightStorm.b).toBeGreaterThanOrEqual(0.48);
      expect(nightStorm.vignetteAlpha).toBeLessThanOrEqual(0.48);
    });

    it('modulates overcast, rain, and storm with progressive slate-blue dimming', () => {
      const clear = computeAmbientGrade(12.0, 'clear', 0);
      const overcast = computeAmbientGrade(12.0, 'overcast', 0.4);
      const rain = computeAmbientGrade(12.0, 'rain', 0.7);
      const storm = computeAmbientGrade(12.0, 'storm', 1.0);

      expect(clear.r).toBeGreaterThan(overcast.r);
      expect(overcast.r).toBeGreaterThan(rain.r);
      expect(rain.r).toBeGreaterThan(storm.r);
      // Cool slate bias (blue channel preserved higher than red)
      expect(rain.b).toBeGreaterThan(rain.r);
      expect(storm.b).toBeGreaterThan(storm.r);
    });

    it('is continuous across the entire 24h cycle including midnight wrap', () => {
      let prev = computeAmbientGrade(0, 'clear', 0);
      for (let m = 5; m <= 24 * 60; m += 5) {
        const curr = computeAmbientGrade(m / 60, 'clear', 0);
        expect(Math.abs(curr.r - prev.r)).toBeLessThan(0.08);
        expect(Math.abs(curr.g - prev.g)).toBeLessThan(0.08);
        expect(Math.abs(curr.b - prev.b)).toBeLessThan(0.08);
        expect(Math.abs(curr.vignetteAlpha - prev.vignetteAlpha)).toBeLessThan(0.04);
        prev = curr;
      }
    });

    it('sanitizes out-of-range and NaN inputs safely', () => {
      const wrapped = computeAmbientGrade(36.5, 'clear', Number.NaN);
      expect(wrapped.multiplyTint).toBe(0xffffff);
      const nanHour = computeAmbientGrade(Number.NaN, 'rain', 5);
      expect(Number.isFinite(nanHour.r)).toBe(true);
      expect(nanHour.wetness).toBe(1);
    });
  });

  describe('computeCastShadowParams', () => {
    it('casts long shadows at dawn/golden hour and short crisp shadows at noon', () => {
      const dawn = computeCastShadowParams(6.0, 'clear', 0);
      const noon = computeCastShadowParams(12.5, 'clear', 0);
      const golden = computeCastShadowParams(18.2, 'clear', 0);

      expect(dawn.active).toBe(true);
      expect(noon.active).toBe(true);
      expect(golden.active).toBe(true);
      expect(dawn.isMoonlight).toBe(false);
      expect(noon.isMoonlight).toBe(false);

      expect(dawn.lengthScale).toBeGreaterThan(noon.lengthScale * 2.5);
      expect(golden.lengthScale).toBeGreaterThan(noon.lengthScale * 2.0);
      // Dawn shadows point West (-u); golden hour shadows point East (+u)
      expect(dawn.dirU).toBeLessThan(0);
      expect(golden.dirU).toBeGreaterThan(0);
    });

    it('crossfades smoothly to zero at sunrise/sunset boundaries with zero snap', () => {
      const atSunrise = computeCastShadowParams(5.25, 'clear', 0);
      const atSunset = computeCastShadowParams(19.75, 'clear', 0);
      expect(atSunrise.alpha).toBeLessThanOrEqual(0.001);
      expect(atSunrise.active).toBe(false);
      expect(atSunset.alpha).toBeLessThanOrEqual(0.001);
      expect(atSunset.active).toBe(false);
    });

    it('casts faint cool moonlight shadows at night', () => {
      const midnight = computeCastShadowParams(0.5, 'clear', 0);
      expect(midnight.isMoonlight).toBe(true);
      expect(midnight.active).toBe(true);
      expect(midnight.alpha).toBeGreaterThan(0.05);
      expect(midnight.alpha).toBeLessThan(0.16);
    });

    it('attenuates directional shadows under overcast, rain, and storm', () => {
      const clear = computeCastShadowParams(15.0, 'clear', 0);
      const overcast = computeCastShadowParams(15.0, 'overcast', 0.4);
      const rain = computeCastShadowParams(15.0, 'rain', 0.7);
      const storm = computeCastShadowParams(15.0, 'storm', 1.0);

      expect(clear.alpha).toBeGreaterThan(overcast.alpha);
      expect(overcast.alpha).toBeGreaterThan(rain.alpha);
      expect(rain.alpha).toBeGreaterThan(storm.alpha);
      // Night storm disables moonlight shadows cleanly
      expect(computeCastShadowParams(23.0, 'storm', 1.0).active).toBe(false);
    });
  });

  describe('wetness, cloud shadows, and atmospheric mist', () => {
    it('computes surface wetness only for rain and storm scaled by intensity', () => {
      expect(computeSurfaceWetness('clear', 1)).toBe(0);
      expect(computeSurfaceWetness('overcast', 1)).toBe(0);
      const lightRain = computeSurfaceWetness('rain', 0.2);
      const heavyRain = computeSurfaceWetness('rain', 0.9);
      const storm = computeSurfaceWetness('storm', 1.0);
      expect(lightRain).toBeGreaterThan(0.5);
      expect(heavyRain).toBeGreaterThan(lightRain);
      expect(storm).toBe(1);
    });

    it('enables cloud shadows only during clear/overcast daytime and attenuates indoors', () => {
      expect(computeCloudShadowAlpha(0, 'clear', false)).toBeGreaterThan(0.05);
      expect(computeCloudShadowAlpha(0, 'overcast', false)).toBeGreaterThan(
        computeCloudShadowAlpha(0, 'clear', false),
      );
      expect(computeCloudShadowAlpha(0, 'clear', true)).toBeLessThan(
        computeCloudShadowAlpha(0, 'clear', false) * 0.25,
      );
      expect(computeCloudShadowAlpha(1, 'clear', false)).toBe(0);
      expect(computeCloudShadowAlpha(0, 'rain', false)).toBe(0);
      expect(computeCloudShadowAlpha(0, 'storm', false)).toBe(0);
    });

    it('activates dawn mist strictly in [05:00..07:30] and rain/storm mist by intensity', () => {
      expect(computeAtmosphericMist(4.5, 'clear', 0, false).active).toBe(false);
      expect(computeAtmosphericMist(12.0, 'clear', 0, false).active).toBe(false);
      expect(computeAtmosphericMist(22.0, 'clear', 0, false).active).toBe(false);

      const dawnPeak = computeAtmosphericMist(6.25, 'clear', 0, false);
      expect(dawnPeak.active).toBe(true);
      expect(dawnPeak.dawnFactor).toBeCloseTo(1, 3);
      expect(dawnPeak.alpha).toBeLessThanOrEqual(0.14);

      const rainMist = computeAtmosphericMist(14.0, 'rain', 0.7, false);
      const stormMist = computeAtmosphericMist(14.0, 'storm', 1.0, false);
      expect(rainMist.active).toBe(true);
      expect(stormMist.alpha).toBeGreaterThan(rainMist.alpha);
      expect(stormMist.alpha).toBeLessThanOrEqual(0.14);

      const indoorStormMist = computeAtmosphericMist(14.0, 'storm', 1.0, true);
      expect(indoorStormMist.alpha).toBeLessThan(stormMist.alpha * 0.4);
    });
  });

  describe('outdoor open-sky tile eligibility', () => {
    const interiorKinds: TileKind[] = [
      'building',
      'floor_wood',
      'floor_tile',
      'floor_carpet',
      'floor_concrete',
      'floor_checkered',
      'floor_parquet',
    ];

    it('rejects all interior floor kinds, building tiles, room tiles, building bboxes, and gas canopies', () => {
      for (const kind of interiorKinds) {
        expect(isOutdoorOpenSkyTile(kind, false, false, false)).toBe(false);
        expect(computeOutdoorTileFlags(kind, false, false, false)).toBe(0);
      }

      expect(isOutdoorOpenSkyTile('road', true, false, false)).toBe(false);
      expect(isOutdoorOpenSkyTile('sidewalk', false, true, false)).toBe(false);
      expect(isOutdoorOpenSkyTile('road', false, false, true)).toBe(false);
    });

    it('marks road/sidewalk as open-sky + wet-paved and grass/park as open-sky only', () => {
      expect(computeOutdoorTileFlags('road', false, false, false)).toBe(
        OUTDOOR_OPEN_SKY | OUTDOOR_WET_PAVED,
      );
      expect(computeOutdoorTileFlags('sidewalk', false, false, false)).toBe(
        OUTDOOR_OPEN_SKY | OUTDOOR_WET_PAVED,
      );
      expect(computeOutdoorTileFlags('grass', false, false, false)).toBe(OUTDOOR_OPEN_SKY);
      expect(computeOutdoorTileFlags('park', false, false, false)).toBe(OUTDOOR_OPEN_SKY);
    });

    it('handles all weather kinds cleanly without NaN across every helper', () => {
      const kinds: WeatherKind[] = ['clear', 'overcast', 'rain', 'storm'];
      for (const w of kinds) {
        const grade = computeAmbientGrade(18.0, w, 0.6);
        const shadow = computeCastShadowParams(18.0, w, 0.6);
        const mist = computeAtmosphericMist(6.0, w, 0.6, false);
        expect(Number.isFinite(grade.multiplyTint)).toBe(true);
        expect(Number.isFinite(shadow.dxPerUnit)).toBe(true);
        expect(Number.isFinite(mist.alpha)).toBe(true);
      }
    });
  });

  describe('computeGoldenHourGlow & computeStormLightningFlash (Pillar B)', () => {
    it('activates golden hour glow only at dawn and sunset, attenuated by weather and indoors', () => {
      expect(computeGoldenHourGlow(12.0, 'clear', false).active).toBe(false);
      expect(computeGoldenHourGlow(23.5, 'clear', false).active).toBe(false);

      const dawn = computeGoldenHourGlow(6.35, 'clear', false);
      expect(dawn.active).toBe(true);
      expect(dawn.isDawn).toBe(true);
      expect(dawn.alpha).toBeLessThanOrEqual(0.13);

      const sunset = computeGoldenHourGlow(18.0, 'clear', false);
      const sunsetRain = computeGoldenHourGlow(18.0, 'rain', false);
      const sunsetIndoor = computeGoldenHourGlow(18.0, 'clear', true);
      expect(sunset.active).toBe(true);
      expect(sunset.isDawn).toBe(false);
      expect(sunset.alpha).toBeGreaterThan(sunsetRain.alpha);
      expect(sunset.alpha).toBeGreaterThan(sunsetIndoor.alpha);
    });

    it('emits double-flicker storm lightning strictly during storm weather', () => {
      expect(computeStormLightningFlash(0.07, 'clear', 1, false)).toBe(0);
      expect(computeStormLightningFlash(0.07, 'rain', 1, false)).toBe(0);
      expect(computeStormLightningFlash(-1, 'storm', 1, false)).toBe(0);

      const strike1 = computeStormLightningFlash(0.07, 'storm', 1, false);
      const gap = computeStormLightningFlash(0.17, 'storm', 1, false);
      const strike2 = computeStormLightningFlash(0.27, 'storm', 1, false);
      const indoorStrike = computeStormLightningFlash(0.07, 'storm', 1, true);

      expect(strike1).toBeGreaterThan(0.15);
      expect(strike1).toBeLessThanOrEqual(0.32);
      expect(gap).toBe(0);
      expect(strike2).toBeGreaterThan(0.08);
      expect(strike2).toBeLessThan(strike1);
      expect(indoorStrike).toBeLessThan(strike1 * 0.6);
    });
  });
});
