import { describe, expect, it } from 'vitest';
import type { WorldInteractionKind } from '@precious/core';
import { APP_VERSION, CHANGELOG_ENTRIES } from '../src/changelog/changelogData';
import * as Icons from '../src/ui/icons';

const ALL_INTERACTION_KINDS: ReadonlyArray<WorldInteractionKind> = [
  'door_toggle',
  'door_lock',
  'door_knock',
  'window_toggle',
  'curtain_toggle',
  'light_toggle',
  'appliance_use',
  'container_search',
  'shop_open',
  'car_enter',
  'car_trunk',
  'car_refuel',
  'car_emergency_fuel',
  'car_repair',
  'car_emergency_repair',
  'bench_rest',
  'water_drink',
  'notice_read',
  'vending_buy',
  'atm_use',
  'bus_travel',
  'fridge_open',
  'bed_rest',
  'work_shift',
  'car_horn',
  'car_headlights',
  'melee_attack',
  'pay_fines',
];

describe('Epoch 5B–7B editorial UI, SVG icons & changelog', () => {
  it('bumps APP_VERSION to 3.44.0 with matching top ChangelogEntry entries (3.44.0, 3.43.0, and 3.42.0)', () => {
    expect(APP_VERSION).toBe('3.44.0');
    expect(CHANGELOG_ENTRIES[0]?.version).toBe('3.44.0');
    expect(CHANGELOG_ENTRIES[0]?.date).toBe('26/12/2026');
    expect(CHANGELOG_ENTRIES[0]?.highlights.length).toBeGreaterThanOrEqual(4);
    expect(CHANGELOG_ENTRIES[1]?.version).toBe('3.43.0');
    expect(CHANGELOG_ENTRIES[1]?.date).toBe('26/12/2026');
    expect(CHANGELOG_ENTRIES[1]?.highlights.length).toBeGreaterThanOrEqual(4);
    expect(CHANGELOG_ENTRIES[2]?.version).toBe('3.42.0');
  });

  it('contains zero raw OS emoji glyphs across the entire changelog history', () => {
    const emojiRe = /\p{Extended_Pictographic}|[\u2600-\u27BF]|\uFE0F|\u200D/u;
    const offenders: string[] = [];
    for (const entry of CHANGELOG_ENTRIES) {
      if (emojiRe.test(entry.title)) {
        offenders.push(`v${entry.version} title: ${entry.title}`);
      }
      for (const h of entry.highlights) {
        if (emojiRe.test(h)) {
          offenders.push(`v${entry.version}: ${h}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('exports crisp inline SVG icon components and domain icon mappers', () => {
    expect(typeof Icons.InteractionIcon).toBe('function');
    expect(typeof Icons.MilestoneIcon).toBe('function');
    expect(typeof Icons.IconShopMenu).toBe('function');
    expect(typeof Icons.FoodItemCategoryIcon).toBe('function');
    expect(typeof Icons.IconCameraIso).toBe('function');
    expect(typeof Icons.IconCamera3P).toBe('function');
    expect(typeof Icons.IconCamera1P).toBe('function');
    expect(typeof Icons.IconSparkles).toBe('function');
    expect(typeof Icons.IconMonument).toBe('function');
    expect(typeof Icons.IconSettings).toBe('function');
    expect(typeof Icons.IconSwords).toBe('function');
  });

  it('maps every WorldInteractionKind to a valid React SVG element', () => {
    for (const kind of ALL_INTERACTION_KINDS) {
      const el = Icons.InteractionIcon({ kind, label: 'Usar TV', size: 16 });
      expect(el).toBeTruthy();
      expect(typeof el.type).toBe('function');
    }
  });

  it('maps shop menus, item categories, skills, objectives, milestones, and upgrades cleanly', () => {
    const shopKinds = [
      'market',
      'cafe',
      'bakery',
      'clinic',
      'bookstore',
      'fridge',
      'car_trunk',
    ] as const;
    for (const kind of shopKinds) {
      expect(Icons.IconShopMenu({ kind, size: 16 })).toBeTruthy();
    }
    for (const category of ['food', 'drink', 'bakery', 'medical', 'book', 'weapon']) {
      expect(Icons.FoodItemCategoryIcon({ category, size: 16 })).toBeTruthy();
    }
    for (const id of ['work', 'driving', 'social', 'fitness', 'survival']) {
      expect(Icons.SkillIcon({ id, size: 16 })).toBeTruthy();
    }
    expect(Icons.ObjectiveIcon({ id: 'work_shift', completed: false })).toBeTruthy();
    expect(Icons.ObjectiveIcon({ id: 'work_shift', completed: true })).toBeTruthy();
    expect(Icons.MilestoneIcon({ id: 'first_car' })).toBeTruthy();
    expect(Icons.HomeUpgradeIcon({ id: 'bed_luxury' })).toBeTruthy();
  });
});
