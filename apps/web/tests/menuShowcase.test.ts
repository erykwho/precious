import { describe, expect, it } from 'vitest';
import {
  MENU_SHOWCASE_CENTER_TX,
  MENU_SHOWCASE_CENTER_TY,
  MENU_SHOWCASE_HOUR,
  MENU_SHOWCASE_MINUTE,
  MENU_SHOWCASE_WEATHER,
  MENU_SHOWCASE_WEATHER_INTENSITY,
  computeMenuShowcasePose,
} from '../src/engine3d/menuShowcase';

describe('menuShowcase golden-hour framing', () => {
  it('uses warm clear golden-hour lighting defaults (17:15 clear)', () => {
    expect(MENU_SHOWCASE_HOUR).toBe(17);
    expect(MENU_SHOWCASE_MINUTE).toBe(15);
    expect(MENU_SHOWCASE_WEATHER).toBe('clear');
    expect(MENU_SHOWCASE_WEATHER_INTENSITY).toBe(0);
    expect(MENU_SHOWCASE_CENTER_TX).toBeGreaterThan(4);
    expect(MENU_SHOWCASE_CENTER_TY).toBeGreaterThan(8);
  });

  it('produces deterministic sweeping poses with finite coordinates', () => {
    const a = computeMenuShowcasePose(0, 1280 / 720);
    const b = computeMenuShowcasePose(0, 1280 / 720);
    const c = computeMenuShowcasePose(12, 1280 / 720);

    expect(a).toEqual(b);
    expect(c.yaw).not.toBe(a.yaw);
    expect(Math.abs(c.yaw - a.yaw)).toBeLessThanOrEqual(0.56);
    expect(Number.isFinite(c.position.x)).toBe(true);
    expect(Number.isFinite(c.position.y)).toBe(true);
    expect(Number.isFinite(c.position.z)).toBe(true);
    expect(c.position.y).toBeGreaterThan(3);
  });

  it('shifts target off-center on landscape desktop and centers horizontally on portrait mobile', () => {
    const desktop = computeMenuShowcasePose(0, 1280 / 720);
    const mobile = computeMenuShowcasePose(0, 390 / 844);

    // Portrait mobile frames town wider and higher in viewport above bottom buttons
    expect(mobile.fov).toBeGreaterThan(desktop.fov);
    expect(mobile.target.y).toBeLessThan(desktop.target.y);
    expect(desktop.target.x).not.toBeCloseTo(mobile.target.x, 1);
  });

  it('sanitizes non-finite or negative elapsed times safely', () => {
    const neg = computeMenuShowcasePose(-10, Number.NaN);
    const zero = computeMenuShowcasePose(0, 16 / 9);
    expect(neg).toEqual(zero);
  });
});
