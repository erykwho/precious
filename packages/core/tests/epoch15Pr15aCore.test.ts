import { describe, expect, it } from 'vitest';
import { GameEngine, SAVE_SCHEMA_VERSION, getFixedWorld } from '../src/index.js';
import type { DeliveryContract } from '../src/progression/contracts.js';

describe('Epoch 15 PR 15A core fixes — pickup log city deduplication', () => {
  it('formats pickup log via formatContractStop without duplicating city names', () => {
    const fixed = getFixedWorld();
    const home = fixed.buildings.find((b) => b.kind === 'player_home')!;
    expect(home).toBeDefined();

    // Case 1: Destination name already embeds destination city name -> no "(Porto Sol)" suffix
    const engSameCity = new GameEngine({ seed: 'epoch15-pickup-dup' });
    const savedSame = engSameCity.serialize();
    const contractSame: DeliveryContract = {
      id: 'delivery:test:same-city',
      day: 1,
      title: 'Teste mesma cidade',
      cargoLabel: 'Pacote postal',
      fromBuildingId: home.id,
      fromName: 'Casa',
      fromCityId: 'vila_aurora',
      fromCityName: 'Vila Aurora',
      fromDoorTx: home.doorTile.tx,
      fromDoorTy: home.doorTile.ty,
      toBuildingId: 'b_porto_market',
      toName: 'Centro Comercial Porto Sol',
      toCityId: 'porto_sol',
      toCityName: 'Porto Sol',
      toDoorTx: 261,
      toDoorTy: 28,
      distanceTiles: 180,
      payout: 55,
      fragile: false,
      fragileBonus: 0,
      pickedUp: false,
      damagedDuringTrip: false,
    };
    const restoredSame = GameEngine.deserialize({
      ...savedSame,
      version: SAVE_SCHEMA_VERSION,
      activeDelivery: contractSame,
    });
    restoredSame.setSpeed(1);
    restoredSame.step(0.1);
    const snapSame = restoredSame.getSnapshot();
    expect(snapSame.activeDelivery?.pickedUp).toBe(true);
    const pickupLogSame =
      snapSame.logs.find((l) => l.message.includes('Carga coletada em Casa!'))?.message ?? '';
    expect(pickupLogSame).toContain('Centro Comercial Porto Sol.');
    expect(pickupLogSame).not.toContain('(Porto Sol)');

    // Case 2: Distinct destination name & city -> appends "(Serra Verde)"
    const engDistinct = new GameEngine({ seed: 'epoch15-pickup-distinct' });
    const savedDistinct = engDistinct.serialize();
    const contractDistinct: DeliveryContract = {
      ...contractSame,
      id: 'delivery:test:distinct-city',
      toName: 'Centro Comunitário da Serra',
      toCityId: 'serra_verde',
      toCityName: 'Serra Verde',
      toDoorTx: 166,
      toDoorTy: 222,
    };
    const restoredDistinct = GameEngine.deserialize({
      ...savedDistinct,
      version: SAVE_SCHEMA_VERSION,
      activeDelivery: contractDistinct,
    });
    restoredDistinct.setSpeed(1);
    restoredDistinct.step(0.1);
    const snapDistinct = restoredDistinct.getSnapshot();
    expect(snapDistinct.activeDelivery?.pickedUp).toBe(true);
    const pickupLogDistinct =
      snapDistinct.logs.find((l) => l.message.includes('Carga coletada em Casa!'))?.message ?? '';
    expect(pickupLogDistinct).toContain('Centro Comunitário da Serra (Serra Verde).');
  });
});
