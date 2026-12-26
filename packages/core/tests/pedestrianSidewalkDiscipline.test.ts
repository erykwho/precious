import { describe, expect, it } from 'vitest';
import {
  type CrosswalkZone,
  GameEngine,
  NPC_STEP_COST_PREFERRED,
  NPC_STEP_COST_ROAD,
  NPC_STEP_COST_ROAD_EMERGENCY,
  NpcManager,
  WorldMap,
  evaluateCrosswalkCrossingSafety,
  findNearestSidewalkDirection,
  findPath,
  getCanonicalCrosswalks,
  getNpcStepCost,
  getTrafficLightPhase,
  hasClearWalkableLine,
  isInteriorFloorTile,
  isNonCrosswalkRoadTile,
} from '../src/index.js';
import { numericCoordKey } from '../src/pathfinding/minHeap.js';

function makeSyntheticCrosswalk(overrides: Partial<CrosswalkZone> = {}): CrosswalkZone {
  return {
    id: 'cw:test',
    centerX: 20,
    centerY: 14,
    tangentX: 1,
    tangentY: 0,
    normalX: 0,
    normalY: 1,
    widthTiles: 4.0,
    lengthTiles: 1.2,
    tiles: [
      { tx: 20, ty: 12 },
      { tx: 20, ty: 13 },
      { tx: 20, ty: 14 },
      { tx: 20, ty: 15 },
    ],
    stopLineOffsetTiles: -1.175,
    intersectionId: 'inter:0',
    signalAxis: 'ew',
    cityId: 'vila_aurora',
    splineId: 'highway_north_aurora_porto',
    kind: 'intersection',
    curbTiles: [
      { tx: 20, ty: 11 },
      { tx: 20, ty: 16 },
    ],
    ...overrides,
  };
}

describe('F9: Sidewalk-Strict Pedestrian Routing, Curb Waiting & Sidewalk-Clamped Separation', () => {
  it('enforces NPC_STEP_COST_ROAD = 50 routing via canonical crosswalks and emergency-only override', () => {
    expect(NPC_STEP_COST_PREFERRED).toBe(1);
    expect(NPC_STEP_COST_ROAD).toBe(50);
    expect(NPC_STEP_COST_ROAD_EMERGENCY).toBe(2);

    const world = new WorldMap('f9-routing-seed');
    const crosswalks = getCanonicalCrosswalks();
    const cwKeys = new Set<number>();
    for (const cw of crosswalks) {
      for (const t of cw.tiles) {
        cwKeys.add(numericCoordKey(t.tx, t.ty));
      }
    }

    // Verify cross-street routing in all 3 cities uses ONLY canonical crosswalks when calm
    const pairs: Array<{ from: { tx: number; ty: number }; to: { tx: number; ty: number } }> = [
      // Vila Aurora: player_home sidewalk (6,9) -> south side of Av. Aurora (28,22)
      { from: { tx: 6, ty: 9 }, to: { tx: 28, ty: 22 } },
      // Porto Sol: Work door side (234,31) -> south side across boulevard (234,43)
      { from: { tx: 234, ty: 31 }, to: { tx: 234, ty: 43 } },
      // Serra Verde: north side of central avenue (156,223) -> south side (156,239)
      { from: { tx: 156, ty: 223 }, to: { tx: 156, ty: 239 } },
    ];

    for (const pair of pairs) {
      expect(world.isWalkable(pair.from.tx, pair.from.ty)).toBe(true);
      expect(world.isWalkable(pair.to.tx, pair.to.ty)).toBe(true);
      const path = findPath(
        (fx, fy, nx, ny) => world.canStepBetween(fx, fy, nx, ny),
        pair.from,
        pair.to,
        2400,
        (fx, fy, nx, ny) => getNpcStepCost(world, fx, fy, nx, ny, cwKeys, false),
      );
      expect(path.length).toBeGreaterThan(0);
      const nonCwRoadSteps = path.filter((t) => isNonCrosswalkRoadTile(world, t.tx, t.ty, cwKeys));
      expect(nonCwRoadSteps).toEqual([]);
    }

    // Emergency override reduces non-crosswalk road cost to NPC_STEP_COST_ROAD_EMERGENCY
    let roadTile: { tx: number; ty: number } | null = null;
    for (let x = 20; x < 30; x += 1) {
      if (isNonCrosswalkRoadTile(world, x, 14, cwKeys)) {
        roadTile = { tx: x, ty: 14 };
        break;
      }
    }
    expect(roadTile).not.toBeNull();
    expect(getNpcStepCost(world, 20, 11, roadTile!.tx, roadTile!.ty, cwKeys, false)).toBe(
      NPC_STEP_COST_ROAD,
    );
    expect(getNpcStepCost(world, 20, 11, roadTile!.tx, roadTile!.ty, cwKeys, true)).toBe(
      NPC_STEP_COST_ROAD_EMERGENCY,
    );
  });

  it('rejects diagonal curb-grazing within 0.22 tiles of non-smoothable road in hasClearWalkableLine', () => {
    const isWalkable = (tx: number, ty: number) => tx >= 0 && tx <= 6 && ty >= 0 && ty <= 3;
    const canStep = (_fx: number, _fy: number, tx: number, ty: number) => isWalkable(tx, ty);
    const isRoad = (tx: number, ty: number) => ty >= 1;
    const isSmoothable = (tx: number, ty: number) => !isRoad(tx, ty);

    // Straight sidewalk run centered on y=0 stays >= 0.50 tiles from road edge (y=0.5) -> allowed
    expect(hasClearWalkableLine(canStep, isWalkable, 0, 0, 5, 0, isSmoothable)).toBe(true);

    // Diagonal curb-grazing from (0, 0.35) to (4, 0.35) comes within 0.15 < 0.22 of road at y=1 -> rejected!
    expect(hasClearWalkableLine(canStep, isWalkable, 0, 0.35, 4, 0.35, isSmoothable)).toBe(false);
  });

  it('evaluates orthogonal traffic-light phases accurately for both EW and NS roads without inversion', () => {
    // EW road (cars move East-West, pedestrians cross North-South -> pedWalkAxis = 'ns')
    const ewRoadCw = makeSyntheticCrosswalk({
      tangentX: 1,
      tangentY: 0,
      normalX: 0,
      normalY: 1,
      signalAxis: 'ew',
    });

    // t = 0.5: ns = green, ew = red -> pedestrian CAN cross
    expect(getTrafficLightPhase(0.5, 'ns')).toBe('green');
    expect(
      evaluateCrosswalkCrossingSafety(ewRoadCw, 20, 11, {
        playerX: 0,
        playerY: 0,
        playerInCar: false,
        carX: 100,
        carY: 100,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
        elapsedMinutes: 0.5,
      }, 0).mustWait,
    ).toBe(false);

    // t = 1.75 (ns yellow), t = 1.95 (all-red), t = 2.5 (ew green / ns red), t = 3.75 (ew yellow) -> MUST WAIT
    for (const t of [1.75, 1.95, 2.5, 3.75]) {
      const res = evaluateCrosswalkCrossingSafety(
        ewRoadCw,
        20,
        11,
        {
          playerX: 0,
          playerY: 0,
          playerInCar: false,
          carX: 100,
          carY: 100,
          carVx: 0,
          carVy: 0,
          carSpeed: 0,
          elapsedMinutes: t,
        },
        0,
      );
      expect(res.mustWait).toBe(true);
      expect(res.reason).toBe('red_light');
    }

    // Mirror test: NS road (cars move North-South, pedestrians cross East-West -> pedWalkAxis = 'ew')
    const nsRoadCw = makeSyntheticCrosswalk({
      tangentX: 0,
      tangentY: 1,
      normalX: -1,
      normalY: 0,
      signalAxis: 'ns',
    });

    // t = 2.5: ew = green, ns = red -> pedestrian CAN cross
    expect(getTrafficLightPhase(2.5, 'ew')).toBe('green');
    expect(
      evaluateCrosswalkCrossingSafety(
        nsRoadCw,
        17,
        14,
        {
          playerX: 0,
          playerY: 0,
          playerInCar: false,
          carX: 100,
          carY: 100,
          carVx: 0,
          carVy: 0,
          carSpeed: 0,
          elapsedMinutes: 2.5,
        },
        0,
      ).mustWait,
    ).toBe(false);

    // t = 0.5 (ns green / ew red) -> MUST WAIT
    const nsWait = evaluateCrosswalkCrossingSafety(
      nsRoadCw,
      17,
      14,
      {
        playerX: 0,
        playerY: 0,
        playerInCar: false,
        carX: 100,
        carY: 100,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
        elapsedMinutes: 0.5,
      },
      0,
    );
    expect(nsWait.mustWait).toBe(true);
    expect(nsWait.reason).toBe('red_light');
  });

  it('waits for oncoming/occupying cars, ignores cars stopped behind stop line, and applies deadlock cap', () => {
    const midblockCw = makeSyntheticCrosswalk({
      signalAxis: null,
      kind: 'midblock',
      stopLineOffsetTiles: 0,
    });

    // Oncoming traffic car approaching from west at 5 tiles/s -> MUST WAIT
    const oncoming = evaluateCrosswalkCrossingSafety(
      midblockCw,
      20,
      11,
      {
        playerX: 0,
        playerY: 0,
        playerInCar: false,
        carX: 100,
        carY: 100,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
        trafficCars: [{ x: 14, y: 15, vx: 5, vy: 0, speed: 5 }],
      },
      0.5,
    );
    expect(oncoming.mustWait).toBe(true);
    expect(oncoming.reason).toBe('oncoming_vehicle');

    // Car already past crosswalk (forwardDist < -1.1) -> CLEAR
    const passed = evaluateCrosswalkCrossingSafety(
      midblockCw,
      20,
      11,
      {
        playerX: 0,
        playerY: 0,
        playerInCar: false,
        carX: 100,
        carY: 100,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
        trafficCars: [{ x: 24, y: 15, vx: 5, vy: 0, speed: 5 }],
      },
      0.5,
    );
    expect(passed.mustWait).toBe(false);

    // Car stopped cleanly behind the stop-line (2.5 tiles west of crosswalk center) -> NO standoff
    const behindStopLine = evaluateCrosswalkCrossingSafety(
      midblockCw,
      20,
      11,
      {
        playerX: 0,
        playerY: 0,
        playerInCar: false,
        carX: 100,
        carY: 100,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
        trafficCars: [{ x: 17.4, y: 15, vx: 0, vy: 0, speed: 0 }],
      },
      0.5,
    );
    expect(behindStopLine.mustWait).toBe(false);

    // Stopped car blocking directly ON the crosswalk waits up to 6.0s then releases deadlock cap
    const blockedBeforeCap = evaluateCrosswalkCrossingSafety(
      midblockCw,
      20,
      11,
      {
        playerX: 0,
        playerY: 0,
        playerInCar: false,
        carX: 20,
        carY: 14,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
      },
      2.0,
    );
    expect(blockedBeforeCap.mustWait).toBe(true);
    expect(blockedBeforeCap.reason).toBe('vehicle_in_crosswalk');

    const blockedAfterCap = evaluateCrosswalkCrossingSafety(
      midblockCw,
      20,
      11,
      {
        playerX: 0,
        playerY: 0,
        playerInCar: false,
        carX: 20,
        carY: 14,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
      },
      6.5,
    );
    expect(blockedAfterCap.mustWait).toBe(false);
  });

  it('animates waiting_crosswalk curb waiting with look-before-crossing glance and never freezes mid-crosswalk', () => {
    const world = new WorldMap('f9-curb-wait-live');
    const manager = new NpcManager('f9-curb-wait-live');
    manager.syncNearbyResidents(world, 6, 9, 10.0);

    // Pick a real signalized canonical crosswalk in Vila Aurora
    const cw = getCanonicalCrosswalks().find(
      (z) => z.cityId === 'vila_aurora' && z.signalAxis !== null && z.curbTiles.length >= 2,
    )!;
    expect(cw).toBeDefined();
    const curbA = cw.curbTiles[0]!;
    const curbB = cw.curbTiles[cw.curbTiles.length - 1]!;
    expect(world.getTile(curbA.tx, curbA.ty)).not.toBe('road');

    const vehicleAxis = Math.abs(cw.tangentX) >= Math.abs(cw.tangentY) ? 'ew' : 'ns';
    const pedWalkAxis = vehicleAxis === 'ew' ? 'ns' : 'ew';
    const redTime = pedWalkAxis === 'ns' ? 2.5 : 0.5;
    const greenTime = pedWalkAxis === 'ns' ? 0.5 : 2.5;
    expect(getTrafficLightPhase(redTime, pedWalkAxis)).toBe('red');
    expect(getTrafficLightPhase(greenTime, pedWalkAxis)).toBe('green');

    type InternalNpcLike = {
      id: string;
      x: number;
      y: number;
      tileX: number;
      tileY: number;
      activity: string;
      path: Array<{ tx: number; ty: number }>;
      stuckTimerSec: number;
      crosswalkWaitSec: number;
    };
    const npcsMap = (manager as unknown as { npcs: Map<string, InternalNpcLike> }).npcs;
    const npc = [...npcsMap.values()][0]!;
    npc.x = curbA.tx;
    npc.y = curbA.ty;
    npc.tileX = curbA.tx;
    npc.tileY = curbA.ty;
    npc.activity = 'walking';
    npc.crosswalkWaitSec = 0;
    npc.stuckTimerSec = 0;
    npc.path = [...cw.tiles, curbB];

    const clearWeather = { kind: 'clear' as const, intensity: 0, nextChangeMinute: 99999 };
    const lookAngles: number[] = [];
    for (let i = 0; i < 15; i += 1) {
      manager.step(world, 0.1, 10.0, clearWeather, {
        playerX: 100,
        playerY: 100,
        playerInCar: false,
        carX: 100,
        carY: 100,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
        elapsedMinutes: redTime,
      });
      const snap = manager.getNpcById(npc.id)!.npc;
      lookAngles.push(snap.lookAngle);
    }

    const waitSnap = manager.getNpcById(npc.id)!.npc;
    expect(waitSnap.activity).toBe('waiting_crosswalk');
    expect(world.getTile(waitSnap.tileX, waitSnap.tileY)).not.toBe('road');
    expect(npc.stuckTimerSec).toBe(0);
    expect(npc.path.length).toBeGreaterThan(0);
    // Look-before-crossing head glance actually varies across waiting frames
    const minLook = Math.min(...lookAngles);
    const maxLook = Math.max(...lookAngles);
    expect(maxLook - minLook).toBeGreaterThan(0.15);

    // Once light turns green, NPC resumes walking onto crosswalk
    for (let i = 0; i < 15; i += 1) {
      manager.step(world, 0.1, 10.0, clearWeather, {
        playerX: 100,
        playerY: 100,
        playerInCar: false,
        carX: 100,
        carY: 100,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
        elapsedMinutes: greenTime,
      });
    }
    const midSnap = manager.getNpcById(npc.id)!.npc;
    expect(midSnap.activity).toBe('walking');

    // Place NPC mid-crosswalk and flip signal to RED: must NEVER freeze in middle of the road!
    const midTile = cw.tiles[Math.floor(cw.tiles.length / 2)]!;
    npc.x = midTile.tx;
    npc.y = midTile.ty;
    npc.tileX = midTile.tx;
    npc.tileY = midTile.ty;
    npc.path = [curbB];
    npc.activity = 'walking';

    for (let i = 0; i < 20; i += 1) {
      manager.step(world, 0.1, 10.0, clearWeather, {
        playerX: 100,
        playerY: 100,
        playerInCar: false,
        carX: 100,
        carY: 100,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
        elapsedMinutes: redTime,
      });
      const s = manager.getNpcById(npc.id)!.npc;
      expect(s.activity).not.toBe('waiting_crosswalk');
    }
  });

  it('clamps NPC-NPC overlaps, player yielding, and car evasion strictly off non-crosswalk asphalt', () => {
    const world = new WorldMap('f9-clamp-seed');
    const manager = new NpcManager('f9-clamp-seed');
    manager.syncNearbyResidents(world, 6, 9, 10.0);

    // Find a curb sidewalk tile immediately north of a non-crosswalk road tile
    const cwKeys = new Set<number>();
    for (const cw of getCanonicalCrosswalks()) {
      for (const t of cw.tiles) cwKeys.add(numericCoordKey(t.tx, t.ty));
    }
    let curbTile: { tx: number; ty: number } | null = null;
    for (let x = 20; x <= 45; x += 1) {
      for (let y = 10; y <= 25; y += 1) {
        if (
          world.getTile(x, y) === 'sidewalk' &&
          world.isWalkable(x, y) &&
          isNonCrosswalkRoadTile(world, x, y + 1, cwKeys) &&
          world.getTile(x - 1, y) === 'sidewalk' &&
          world.getTile(x + 1, y) === 'sidewalk'
        ) {
          curbTile = { tx: x, ty: y };
          break;
        }
      }
      if (curbTile) break;
    }
    expect(curbTile).not.toBeNull();

    type InternalNpcLike = {
      id: string;
      x: number;
      y: number;
      tileX: number;
      tileY: number;
      activity: string;
      path: Array<{ tx: number; ty: number }>;
    };
    const npcsMap = (manager as unknown as { npcs: Map<string, InternalNpcLike> }).npcs;
    const list = [...npcsMap.values()];
    const a = list[0]!;
    const b = list[1]!;

    // Place NPC A directly north of NPC B on the curb edge so raw overlap push would shove B south onto road y+1
    a.x = curbTile!.tx;
    a.y = curbTile!.ty + 0.15;
    a.tileX = curbTile!.tx;
    a.tileY = curbTile!.ty;
    a.activity = 'idle';
    a.path = [];

    b.x = curbTile!.tx;
    b.y = curbTile!.ty + 0.42;
    b.tileX = curbTile!.tx;
    b.tileY = curbTile!.ty;
    b.activity = 'idle';
    b.path = [];

    for (let i = 0; i < 6; i += 1) {
      manager.resolveNpcOverlaps(world);
    }
    expect(isNonCrosswalkRoadTile(world, Math.round(a.x), Math.round(a.y), cwKeys)).toBe(false);
    expect(isNonCrosswalkRoadTile(world, Math.round(b.x), Math.round(b.y), cwKeys)).toBe(false);

    // Player crowding NPC B from north (curbTile.ty) must NEVER push B south onto road y+1
    b.x = curbTile!.tx;
    b.y = curbTile!.ty + 0.4;
    b.tileX = curbTile!.tx;
    b.tileY = curbTile!.ty;
    b.activity = 'walking';
    b.path = [{ tx: curbTile!.tx + 2, ty: curbTile!.ty }];
    const clearWeather = { kind: 'clear' as const, intensity: 0, nextChangeMinute: 99999 };
    for (let i = 0; i < 20; i += 1) {
      manager.step(world, 0.05, 10.0, clearWeather, {
        playerX: b.x,
        playerY: b.y - 0.35,
        playerInCar: false,
        carX: 100,
        carY: 100,
        carVx: 0,
        carVy: 0,
        carSpeed: 0,
        elapsedMinutes: 600,
      });
      expect(isNonCrosswalkRoadTile(world, Math.round(b.x), Math.round(b.y), cwKeys)).toBe(false);
    }

    // findNearestSidewalkDirection from a non-crosswalk road tile points back to sidewalk
    const escape = findNearestSidewalkDirection(world, curbTile!.tx, curbTile!.ty + 1);
    expect(escape).not.toBeNull();
    expect(world.getTile(escape!.targetTile.tx, escape!.targetTile.ty)).toBe('sidewalk');
    expect(escape!.dirY).toBeLessThan(0);
  });

  it('maintains >= 98% sidewalk/plaza/interior/crosswalk occupancy and bitwise determinism over 60s across all 3 cities', () => {
    const runCityCompliance = (seed: string, cityIndex: number, speedMult: 1 | 20, storm = false) => {
      const engine = new GameEngine({ seed, enableRandomEvents: false });
      const fixed = engine.world.getFixedWorldData();
      const city = fixed.cities[cityIndex]!;
      if (cityIndex > 0) {
        engine.devTeleport(city.id);
      }
      engine.devSetTimeOfDay(10, 30);
      if (storm) {
        engine.devSetWeather('storm', 0.9);
      }
      engine.setSpeed(speedMult);

      const cwKeys = new Set<number>();
      for (const cw of getCanonicalCrosswalks()) {
        for (const t of cw.tiles) cwKeys.add(numericCoordKey(t.tx, t.ty));
      }

      let totalObs = 0;
      let compliantObs = 0;
      const steps = speedMult === 20 ? 60 : 120;
      const dt = speedMult === 20 ? 0.05 : 0.5;
      for (let i = 0; i < steps; i += 1) {
        engine.step(dt);
        const snap = engine.getSnapshot();
        for (const npc of snap.npcs) {
          expect(Number.isFinite(npc.x)).toBe(true);
          expect(Number.isFinite(npc.y)).toBe(true);
          totalObs += 1;
          const tk = engine.world.getTile(npc.tileX, npc.tileY);
          const isRoadOutsideCw =
            (tk === 'road' || tk === 'bridge') && !cwKeys.has(numericCoordKey(npc.tileX, npc.tileY));
          if (!isRoadOutsideCw || isInteriorFloorTile(tk)) {
            compliantObs += 1;
          }
        }
      }
      const ratio = totalObs > 0 ? compliantObs / totalObs : 1;
      const finalPositions = engine.getSnapshot().npcs.map((n) => ({
        id: n.id,
        x: n.x,
        y: n.y,
        activity: n.activity,
      }));
      return { totalObs, compliantObs, ratio, finalPositions };
    };

    // All 3 cities in clear 1x weather (60s simulated each)
    const va1 = runCityCompliance('f9-60s-va', 0, 1);
    const va2 = runCityCompliance('f9-60s-va', 0, 1);
    expect(va1.totalObs).toBeGreaterThan(100);
    expect(va1.ratio).toBeGreaterThanOrEqual(0.98);
    expect(va1.finalPositions).toEqual(va2.finalPositions);

    const ps = runCityCompliance('f9-60s-ps', 1, 1);
    expect(ps.totalObs).toBeGreaterThan(100);
    expect(ps.ratio).toBeGreaterThanOrEqual(0.98);

    const sv = runCityCompliance('f9-60s-sv', 2, 1);
    expect(sv.totalObs).toBeGreaterThan(100);
    expect(sv.ratio).toBeGreaterThanOrEqual(0.98);

    // 20x speed stress & storm compliance
    const fast20x = runCityCompliance('f9-20x-va', 0, 20);
    expect(fast20x.ratio).toBeGreaterThanOrEqual(0.98);

    const stormRun = runCityCompliance('f9-storm-va', 0, 1, true);
    expect(stormRun.ratio).toBeGreaterThanOrEqual(0.98);
  }, 20_000);
});
