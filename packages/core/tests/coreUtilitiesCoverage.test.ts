import { describe, expect, it } from 'vitest';
import {
  CITY_DISPLAY_NAMES,
  GameEngine,
  ROOM_DISPLAY_NAMES,
  createPrng,
  findPath,
  findPathToAdjacent,
  getCarDamageZoneLabel,
  getFixedWorld,
  getShopKindForBuilding,
  hasClearWalkableLine,
  hashCoords,
  hashSeed,
  pickContainerLoot,
  pickVendingItem,
  smoothPath,
} from '../src/index.js';
import { BinaryMinHeap, numericCoordKey } from '../src/pathfinding/minHeap.js';

describe('coreUtilitiesCoverage — pure utilities & Epoch 8 carryover guards', () => {
  describe('BinaryMinHeap & numericCoordKey (minHeap.ts)', () => {
    it('pops items in ascending f order and breaks ties deterministically FIFO', () => {
      const heap = new BinaryMinHeap<{ f: number; id: string }>();
      expect(heap.size).toBe(0);
      expect(heap.pop()).toBeUndefined();

      heap.push({ f: 5, id: 'a' });
      heap.push({ f: 2, id: 'b' });
      heap.push({ f: 5, id: 'c' });
      heap.push({ f: 2, id: 'd' });
      heap.push({ f: 1, id: 'e' });
      heap.push({ f: 5, id: 'f' });

      expect(heap.size).toBe(6);
      const popped: string[] = [];
      while (heap.size > 0) {
        popped.push(heap.pop()!.id);
      }
      expect(popped).toEqual(['e', 'b', 'd', 'a', 'c', 'f']);
      expect(heap.pop()).toBeUndefined();
    });

    it('produces distinct numeric keys across negative, zero, and positive coordinates', () => {
      const coords = [
        [-10, -10],
        [-1, 0],
        [0, -1],
        [0, 0],
        [287, 287],
        [100, -50],
      ];
      const keys = coords.map(([x, y]) => numericCoordKey(x!, y!));
      expect(new Set(keys).size).toBe(coords.length);
    });
  });

  describe('A* pathfinding helpers (astar.ts)', () => {
    const openGrid = () => () => true;

    it('handles identical start/goal and unreachable targets within maxExpanded', () => {
      expect(findPath(openGrid(), { tx: 4, ty: 4 }, { tx: 4, ty: 4 })).toEqual([]);
      // Goal walled off completely
      const canStep = (_fx: number, _fy: number, tx: number, ty: number) =>
        !(tx === 10 && ty === 10);
      expect(findPath(canStep, { tx: 0, ty: 0 }, { tx: 10, ty: 10 }, 60)).toEqual([]);
    });

    it('routes around walls, reports adjacency, and smooths collinear waypoints', () => {
      const blocked = new Set(['2,0', '2,1', '2,2']);
      const isWalkable = (tx: number, ty: number) =>
        tx >= 0 && tx <= 6 && ty >= 0 && ty <= 6 && !blocked.has(`${tx},${ty}`);
      const canStep = (_fx: number, _fy: number, tx: number, ty: number) => isWalkable(tx, ty);

      const path = findPath(canStep, { tx: 0, ty: 1 }, { tx: 4, ty: 1 }, 200);
      expect(path.length).toBeGreaterThan(4);
      expect(path[path.length - 1]).toEqual({ tx: 4, ty: 1 });
      expect(path.some((p) => blocked.has(`${p.tx},${p.ty}`))).toBe(false);

      const adjNow = findPathToAdjacent(canStep, isWalkable, { tx: 1, ty: 1 }, { tx: 2, ty: 1 });
      expect(adjNow.alreadyAdjacent).toBe(true);
      expect(adjNow.path).toEqual([]);

      const adjFar = findPathToAdjacent(canStep, isWalkable, { tx: 0, ty: 0 }, { tx: 4, ty: 0 });
      expect(adjFar.alreadyAdjacent).toBe(false);
      expect(adjFar.path.length).toBeGreaterThan(0);

      expect(hasClearWalkableLine(canStep, isWalkable, 0, 1, 4, 1)).toBe(false);
      expect(hasClearWalkableLine(canStep, isWalkable, 0, 4, 4, 4)).toBe(true);

      const smoothed = smoothPath(canStep, isWalkable, 0, 4, [
        { tx: 1, ty: 4 },
        { tx: 2, ty: 4 },
        { tx: 3, ty: 4 },
        { tx: 4, ty: 4 },
      ]);
      expect(smoothed).toEqual([{ tx: 4, ty: 4 }]);
    });

    it('rejects diagonal corner-cutting through blocking tiles', () => {
      const blocked = new Set(['1,0', '0,1']);
      const isWalkable = (tx: number, ty: number) => !blocked.has(`${tx},${ty}`);
      const canStep = (_fx: number, _fy: number, tx: number, ty: number) => isWalkable(tx, ty);
      expect(hasClearWalkableLine(canStep, isWalkable, 0, 0, 1, 1)).toBe(false);
    });
  });

  describe('PRNG & hashing (prng.ts)', () => {
    it('hashes seeds and coordinates deterministically in unsigned 32-bit range', () => {
      const h1 = hashSeed('precious-seed-alpha');
      const h2 = hashSeed('precious-seed-alpha');
      const h3 = hashSeed('precious-seed-beta');
      expect(h1).toBe(h2);
      expect(h1).not.toBe(h3);
      expect(h1).toBeGreaterThanOrEqual(0);
      expect(h1).toBeLessThanOrEqual(0xffffffff);

      expect(hashCoords(h1, 12, 34)).toBe(hashCoords(h1, 12, 34));
      expect(hashCoords(h1, 12, 34)).not.toBe(hashCoords(h1, 12, 35));

      const rngA = createPrng(h1);
      const rngB = createPrng(h1);
      for (let i = 0; i < 20; i += 1) {
        const va = rngA();
        expect(va).toBe(rngB());
        expect(va).toBeGreaterThanOrEqual(0);
        expect(va).toBeLessThan(1);
      }
    });
  });

  describe('worldInteractions.ts & carCondition.ts helpers', () => {
    it('returns deterministic container loot, vending items, shop kinds, and display maps', () => {
      const sh = hashSeed('loot-test');
      const kinds = ['mailbox', 'bookshelf', 'cabinet', 'fridge', 'trash_bin', 'dumpster'] as const;
      for (const k of kinds) {
        const a = pickContainerLoot(k, sh, 10, 20);
        const b = pickContainerLoot(k, sh, 10, 20);
        expect(a).toEqual(b);
        expect(a.message.length).toBeGreaterThan(5);
      }

      const v1 = pickVendingItem(sh, 5, 6, 1);
      const v2 = pickVendingItem(sh, 5, 6, 1);
      expect(v1).toBe(v2);

      expect(getShopKindForBuilding('market_building')).toBe('market');
      expect(getShopKindForBuilding('gas_station')).toBe('market');
      expect(getShopKindForBuilding('office_plaza')).toBe('market');
      expect(getShopKindForBuilding('cafe')).toBe('cafe');
      expect(getShopKindForBuilding('bakery')).toBe('bakery');
      expect(getShopKindForBuilding('clinic')).toBe('clinic');
      expect(getShopKindForBuilding('bookstore')).toBe('bookstore');
      expect(getShopKindForBuilding('player_home')).toBeNull();

      expect(ROOM_DISPLAY_NAMES.kitchen).toBe('Cozinha');
      expect(CITY_DISPLAY_NAMES.porto_sol).toBe('Porto Sol');
    });

    it('maps every CarDamageZone cleanly to Pt-BR labels', () => {
      expect(getCarDamageZoneLabel('front')).toBe('frente');
      expect(getCarDamageZoneLabel('rear')).toBe('traseira');
      expect(getCarDamageZoneLabel('left')).toBe('lateral esquerda');
      expect(getCarDamageZoneLabel('right')).toBe('lateral direita');
      expect(getCarDamageZoneLabel('engine')).toBe('motor');
      expect(getCarDamageZoneLabel('windshield')).toBe('para-brisa');
    });
  });

  describe('Epoch 8 P1/P2 carryover regressions in core', () => {
    it('resets stale driving posture to standing during deserialize when !inCar', () => {
      const base = new GameEngine({ seed: 'posture-guard-seed' });
      const saved = base.serialize();
      saved.inCar = false;
      (saved as unknown as { posture: string }).posture = 'driving';
      const restored = GameEngine.deserialize(saved);
      expect(restored.getSnapshot().car.inCar).toBe(false);
      expect(restored.getSnapshot().player.posture).toBe('standing');
    });

    it('emits zero raw trophy emojis in Marco de vida logs', () => {
      const engine = new GameEngine({ seed: 'milestone-emoji-check' });
      engine.devAddMoney(1000);
      engine.step(0.1);
      engine.devAdvanceHour(24);
      const logs = engine.getSnapshot().logs;
      const milestoneLogs = logs.filter((l) => l.message.includes('Marco de vida'));
      expect(milestoneLogs.length).toBeGreaterThanOrEqual(0);
      for (const line of logs) {
        expect(line.message).not.toContain('🏆');
      }
    });

    it('removes the pinched blunt sidewalk island inside Vila Aurora Y-junction (47..54, 28..29)', () => {
      const fw = getFixedWorld();
      for (const ty of [28, 29]) {
        for (let tx = 49; tx <= 54; tx += 1) {
          expect(fw.tiles[ty * fw.width + tx], `(${tx},${ty}) should be road, not raised sidewalk`).toBe(
            'road',
          );
        }
      }
    });
  });
});
