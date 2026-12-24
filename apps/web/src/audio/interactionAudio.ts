import { FOOD_CATALOG, type FoodItemId, type WorldInteractionKind } from '@precious/core';
import type { CarActionSoundKind } from './types';

export interface WorldInteractionAudioSink {
  playUiClick(): void;
  playUiConfirm(): void;
  playUiOpen(): void;
  playPageTurn(): void;
  playPurchase(): void;
  playDoorLatch(): void;
  playDoorLock(): void;
  playDoorKnock(): void;
  playSwitchClick(): void;
  playCarAction(kind: CarActionSoundKind): void;
  playCarDoor(entering: boolean): void;
  playWaterSip(): void;
  playMeleeSwing(weaponId?: FoodItemId | null): void;
}

export interface WorldInteractionAudioContext {
  prevMoney?: number;
  nextMoney?: number;
  equippedWeaponId?: FoodItemId | null;
  enteringCar?: boolean;
}

const SPENDING_INTERACTION_KINDS: ReadonlySet<WorldInteractionKind> = new Set([
  'vending_buy',
  'bus_travel',
  'pay_fines',
  'car_refuel',
  'car_emergency_fuel',
  'car_repair',
  'car_emergency_repair',
]);

export function isBookItem(itemId: FoodItemId): boolean {
  return FOOD_CATALOG[itemId]?.category === 'book';
}

export function shouldPlayPointerHover(pointerType: string, isFinePointer: boolean): boolean {
  return pointerType === 'mouse' && isFinePointer;
}

/**
 * Maps every WorldInteractionKind to its corresponding layered foley cue,
 * firing playPurchase() strictly when the player actually spent money.
 */
export function playWorldInteractionSound(
  sound: WorldInteractionAudioSink,
  kind: WorldInteractionKind,
  ctx: WorldInteractionAudioContext = {},
): void {
  const spentMoney =
    typeof ctx.prevMoney === 'number' &&
    typeof ctx.nextMoney === 'number' &&
    Number.isFinite(ctx.prevMoney) &&
    Number.isFinite(ctx.nextMoney) &&
    ctx.nextMoney < ctx.prevMoney;

  switch (kind) {
    case 'door_toggle':
      sound.playDoorLatch();
      break;
    case 'door_lock':
      sound.playDoorLock();
      break;
    case 'door_knock':
      sound.playDoorKnock();
      break;
    case 'window_toggle':
    case 'curtain_toggle':
    case 'light_toggle':
    case 'appliance_use':
    case 'car_headlights':
      sound.playSwitchClick();
      break;
    case 'car_enter':
      sound.playCarDoor(ctx.enteringCar ?? true);
      break;
    case 'car_trunk':
    case 'container_search':
      sound.playCarAction('trunk');
      break;
    case 'car_refuel':
    case 'car_emergency_fuel':
      sound.playCarAction('refuel');
      break;
    case 'car_repair':
    case 'car_emergency_repair':
      sound.playCarAction('repair');
      break;
    case 'water_drink':
      sound.playWaterSip();
      break;
    case 'notice_read':
      sound.playPageTurn();
      break;
    case 'shop_open':
    case 'fridge_open':
    case 'atm_use':
      sound.playUiOpen();
      break;
    case 'bench_rest':
    case 'bed_rest':
    case 'work_shift':
      sound.playUiConfirm();
      break;
    case 'melee_attack':
      sound.playMeleeSwing(ctx.equippedWeaponId ?? null);
      break;
    case 'vending_buy':
    case 'bus_travel':
    case 'pay_fines':
      if (!spentMoney) {
        sound.playUiConfirm();
      }
      break;
    case 'car_horn':
      // Sustained dual-tone horn is driven directly by hornTimer inside VehicleAudioSynth
      break;
  }

  if (spentMoney && SPENDING_INTERACTION_KINDS.has(kind)) {
    sound.playPurchase();
  }
}
