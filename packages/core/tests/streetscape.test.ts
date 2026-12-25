import { describe, expect, it } from 'vitest';
import {
  CHUNK_SIZE,
  CityId,
  GameEngine,
  GroundDecalKind,
  ParkedVehicleKind,
  StreetPropKind,
  WORLD_CHUNKS,
  WORLD_SIZE_TILES,
  WorldMap,
  findCarPath,
  generateChunk,
  getFixedWorld,
  getRoadIntersectionPoints,
  getStreetPropCollider,
  getVehicleDimensions,
  isNearRoadIntersection,
  tileKey,
} from '../src/index.js';

describe('M1 Streetscape, Road Details, Parks, Parked Vehicles & Micro-Details', () => {
  it('is 100% deterministic across repeated chunk generation and empty out-of-bounds', () => {
    const c1 = generateChunk('seed-a', 0, 0);
    const c2 = generateChunk('seed-b', 0, 0);

    expect(c1.streetProps).toEqual(c2.streetProps);
    expect(c1.decals).toEqual(c2.decals);
    expect(c1.parkedVehicles).toEqual(c2.parkedVehicles);

    const oob = generateChunk('seed-a', -1, 0);
    expect(oob.streetProps).toEqual([]);
    expect(oob.decals).toEqual([]);
    expect(oob.parkedVehicles).toEqual([]);
  });

  it('generates rich street furniture (>= 10 kinds) and bus stops in all 3 cities', () => {
    const world = getFixedWorld();
    const kinds = new Set<StreetPropKind>(world.streetProps.map((p) => p.kind));

    expect(kinds.size).toBeGreaterThanOrEqual(18);
    const requiredFurniture: StreetPropKind[] = [
      'streetlamp',
      'fire_hydrant',
      'mailbox',
      'trash_bin',
      'dumpster',
      'bench',
      'bus_stop',
      'traffic_sign',
      'power_pole',
      'planter',
      'bike_rack',
      'bollard',
      'wood_fence',
      'iron_fence',
      'brick_wall',
      'hedge',
    ];
    for (const kind of requiredFurniture) {
      expect(kinds.has(kind), `Expected street prop kind "${kind}" to be present`).toBe(true);
    }

    const cities: CityId[] = ['vila_aurora', 'porto_sol', 'serra_verde'];
    for (const cityId of cities) {
      const cityProps = world.streetProps.filter((p) => p.cityId === cityId);
      expect(
        cityProps.filter((p) => p.kind === 'bus_stop').length,
        `Expected >= 1 bus_stop in ${cityId}`,
      ).toBeGreaterThanOrEqual(1);
      expect(
        cityProps.filter((p) => p.kind === 'streetlamp').length,
        `Expected streetlamps in ${cityId}`,
      ).toBeGreaterThan(0);
      expect(
        cityProps.filter((p) => p.kind === 'bench').length,
        `Expected benches in ${cityId}`,
      ).toBeGreaterThan(0);
      expect(
        cityProps.filter((p) => p.kind === 'trash_bin').length,
        `Expected trash bins in ${cityId}`,
      ).toBeGreaterThan(0);
      expect(
        cityProps.filter((p) => p.kind === 'fire_hydrant').length,
        `Expected fire hydrants in ${cityId}`,
      ).toBeGreaterThan(0);
      expect(
        cityProps.filter((p) => p.kind === 'mailbox').length,
        `Expected mailboxes in ${cityId}`,
      ).toBeGreaterThan(0);
    }
  });

  it('generates all road markings, parking stalls, driveways, park paving, and micro-details', () => {
    const world = getFixedWorld();
    const counts = new Map<GroundDecalKind, number>();
    for (const d of world.decals) {
      counts.set(d.kind, (counts.get(d.kind) ?? 0) + 1);
    }

    const allDecalKinds: GroundDecalKind[] = [
      'dashed_centerline',
      'zebra_crosswalk',
      'stop_line',
      'curb_lip',
      'parking_stall',
      'driveway',
      'stone_path',
      'park_path',
      'plaza_paving',
      'manhole',
      'storm_drain',
      'asphalt_crack',
      'puddle',
      'fallen_leaves',
      'grass_tuft',
      'utility_box',
      'litter',
    ];

    for (const kind of allDecalKinds) {
      expect(counts.get(kind) ?? 0, `Expected decal kind "${kind}" > 0`).toBeGreaterThan(0);
    }
  });

  it('keeps all 3 parks free of buildings and populates distinct park landmarks', () => {
    const world = getFixedWorld();

    // Zero buildings overlapping any 'park' tile
    for (const b of world.buildings) {
      for (let ty = b.minTy; ty <= b.maxTy; ty += 1) {
        for (let tx = b.minTx; tx <= b.maxTx; tx += 1) {
          expect(
            world.tiles[ty * WORLD_SIZE_TILES + tx],
            `Building ${b.id} overlaps park tile (${tx},${ty})`,
          ).not.toBe('park');
        }
      }
    }

    // Praça Aurora (vila_aurora): fountain + gazebo + flowering_tree + benches + lanterns
    const auroraParkProps = world.streetProps.filter(
      (p) => p.cityId === 'vila_aurora' && world.tiles[p.ty * WORLD_SIZE_TILES + p.tx] === 'park',
    );
    expect(auroraParkProps.some((p) => p.kind === 'fountain')).toBe(true);
    expect(auroraParkProps.some((p) => p.kind === 'gazebo')).toBe(true);
    expect(auroraParkProps.some((p) => p.kind === 'flowering_tree')).toBe(true);
    expect(auroraParkProps.filter((p) => p.kind === 'bench').length).toBeGreaterThanOrEqual(2);
    expect(auroraParkProps.filter((p) => p.kind === 'lantern_post').length).toBeGreaterThanOrEqual(2);

    // Mirante do Porto (porto_sol): fountain + planters + lanterns + benches
    const portoParkProps = world.streetProps.filter(
      (p) => p.cityId === 'porto_sol' && world.tiles[p.ty * WORLD_SIZE_TILES + p.tx] === 'park',
    );
    expect(portoParkProps.some((p) => p.kind === 'fountain')).toBe(true);
    expect(portoParkProps.some((p) => p.kind === 'planter')).toBe(true);
    expect(portoParkProps.filter((p) => p.kind === 'bench').length).toBeGreaterThanOrEqual(2);
    expect(portoParkProps.filter((p) => p.kind === 'lantern_post').length).toBeGreaterThanOrEqual(2);

    // Parque da Serra (serra_verde): pond + gazebo + pine_tree + benches + lanterns
    const serraParkProps = world.streetProps.filter(
      (p) => p.cityId === 'serra_verde' && world.tiles[p.ty * WORLD_SIZE_TILES + p.tx] === 'park',
    );
    expect(serraParkProps.some((p) => p.kind === 'pond')).toBe(true);
    expect(serraParkProps.some((p) => p.kind === 'gazebo')).toBe(true);
    expect(serraParkProps.filter((p) => p.kind === 'pine_tree').length).toBeGreaterThanOrEqual(4);
    expect(serraParkProps.filter((p) => p.kind === 'bench').length).toBeGreaterThanOrEqual(2);
  });

  it('spawns all 5 parked vehicle kinds with distinct colors without blocking car routes or doors', () => {
    const fixed = getFixedWorld();
    const map = new WorldMap('streetscape-test');

    const kinds = new Set<ParkedVehicleKind>(fixed.parkedVehicles.map((v) => v.kind));
    const colors = new Set<number>(fixed.parkedVehicles.map((v) => v.color));

    expect(kinds.has('sedan')).toBe(true);
    expect(kinds.has('van')).toBe(true);
    expect(kinds.has('pickup')).toBe(true);
    expect(kinds.has('taxi')).toBe(true);
    expect(kinds.has('delivery_truck')).toBe(true);
    expect(colors.size).toBeGreaterThanOrEqual(4);

    // Every parked vehicle blocks pedestrian walkability
    for (const v of fixed.parkedVehicles) {
      expect(map.isWalkable(v.tx, v.ty)).toBe(false);
      expect(map.getParkedVehicleAt(v.tx, v.ty)?.id).toBe(v.id);
    }

    // Car road connectivity between Vila Aurora -> Porto Sol & Serra Verde avoiding parked vehicles
    const blocked = map.getParkedVehicleTileKeys();
    const workBuilding = fixed.buildings.find((b) => b.kind === 'work_building')!;
    const serraMarket = fixed.buildings.find(
      (b) => b.kind === 'market_building' && b.cityId === 'serra_verde',
    )!;
    const toPortoSol = findCarPath(
      (x, y) => map.getTile(x, y),
      blocked,
      { tx: 6, ty: 12 },
      workBuilding.doorTile,
    );
    expect(toPortoSol.length).toBeGreaterThan(0);
    for (const step of toPortoSol) {
      expect(blocked.has(tileKey(step.tx, step.ty))).toBe(false);
    }

    const toSerraVerde = findCarPath(
      (x, y) => map.getTile(x, y),
      blocked,
      { tx: 6, ty: 12 },
      serraMarket.doorTile,
    );
    expect(toSerraVerde.length).toBeGreaterThan(0);
    for (const step of toSerraVerde) {
      expect(blocked.has(tileKey(step.tx, step.ty))).toBe(false);
    }
  });

  it('slices streetProps, decals, and parkedVehicles cleanly into exact chunks', () => {
    const fixed = getFixedWorld();
    let totalProps = 0;
    let totalDecals = 0;
    let totalVehicles = 0;

    for (let cy = 0; cy < WORLD_CHUNKS; cy += 1) {
      for (let cx = 0; cx < WORLD_CHUNKS; cx += 1) {
        const chunk = generateChunk('slice-check', cx, cy);
        const minTx = cx * CHUNK_SIZE;
        const maxTx = minTx + CHUNK_SIZE - 1;
        const minTy = cy * CHUNK_SIZE;
        const maxTy = minTy + CHUNK_SIZE - 1;

        for (const p of chunk.streetProps) {
          expect(p.tx).toBeGreaterThanOrEqual(minTx);
          expect(p.tx).toBeLessThanOrEqual(maxTx);
          expect(p.ty).toBeGreaterThanOrEqual(minTy);
          expect(p.ty).toBeLessThanOrEqual(maxTy);
        }
        for (const d of chunk.decals) {
          expect(d.tx).toBeGreaterThanOrEqual(minTx);
          expect(d.tx).toBeLessThanOrEqual(maxTx);
          expect(d.ty).toBeGreaterThanOrEqual(minTy);
          expect(d.ty).toBeLessThanOrEqual(maxTy);
        }
        for (const v of chunk.parkedVehicles) {
          expect(v.tx).toBeGreaterThanOrEqual(minTx);
          expect(v.tx).toBeLessThanOrEqual(maxTx);
          expect(v.ty).toBeGreaterThanOrEqual(minTy);
          expect(v.ty).toBeLessThanOrEqual(maxTy);
        }

        totalProps += chunk.streetProps.length;
        totalDecals += chunk.decals.length;
        totalVehicles += chunk.parkedVehicles.length;
      }
    }

    expect(totalProps).toBe(fixed.streetProps.length);
    expect(totalDecals).toBe(fixed.decals.length);
    expect(totalVehicles).toBe(fixed.parkedVehicles.length);
  });

  it('respects walkability for blocking vs non-blocking props and keeps spawns & doors open', () => {
    const fixed = getFixedWorld();
    const map = new WorldMap('walk-check');

    // Player spawn & car spawn remain unobstructed
    expect(map.isWalkable(6, 9)).toBe(true);
    expect(map.isWalkable(6, 12)).toBe(true);

    // Every building doorTile remains walkable (open front gates)
    for (const b of fixed.buildings) {
      expect(
        map.isWalkable(b.doorTile.tx, b.doorTile.ty),
        `Door tile of ${b.id} at (${b.doorTile.tx},${b.doorTile.ty}) must be walkable`,
      ).toBe(true);
    }

    // Blocking props block movement; non-blocking curb props do not
    for (const p of fixed.streetProps) {
      if (p.blocksMovement) {
        expect(map.isWalkable(p.tx, p.ty)).toBe(false);
      } else {
        expect(map.isWalkable(p.tx, p.ty)).toBe(true);
      }
    }
  });

  it('keeps every bus_stop clear of power poles, streetlamps, and hydrants across all 3 cities', () => {
    const fixed = getFixedWorld();
    const busStops = fixed.streetProps.filter((p) => p.kind === 'bus_stop');
    const polesAndLamps = fixed.streetProps.filter(
      (p) => p.kind === 'power_pole' || p.kind === 'streetlamp' || p.kind === 'fire_hydrant',
    );
    expect(busStops.length).toBeGreaterThanOrEqual(3);

    const dirDelta: Record<string, [number, number]> = {
      N: [0, -1],
      S: [0, 1],
      E: [1, 0],
      W: [-1, 0],
    };

    for (const stop of busStops) {
      const [dx, dy] = dirDelta[stop.facing]!;
      const facingTile = fixed.tiles[(stop.ty + dy) * WORLD_SIZE_TILES + (stop.tx + dx)];
      expect(
        facingTile === 'road' || facingTile === 'bridge',
        `bus_stop ${stop.id} at (${stop.tx},${stop.ty}) facing ${stop.facing} should face a road tile, got ${facingTile}`,
      ).toBe(true);

      for (const prop of polesAndLamps) {
        const dist = Math.hypot(prop.tx - stop.tx, prop.ty - stop.ty);
        expect(
          dist,
          `${prop.kind} ${prop.id} at (${prop.tx},${prop.ty}) overlaps bus_stop ${stop.id} at (${stop.tx},${stop.ty})`,
        ).toBeGreaterThanOrEqual(3.0);
      }
    }
  });

  it('keeps roadside parking off highways, >=8 tiles from intersections, >=5 from crosswalks, and clears (11,17)', () => {
    const fixed = getFixedWorld();
    const map = new WorldMap('parking-excl-test');
    const intersections = getRoadIntersectionPoints();
    expect(intersections.length).toBeGreaterThan(0);

    // Specifically verify former maroon pickup (parked:pickup:40) on highway_west_aurora_serra junction is gone
    expect(map.getParkedVehicleAt(11, 17)).toBeNull();

    const crosswalks = fixed.decals.filter((d) => d.kind === 'zebra_crosswalk');
    const roadside = fixed.parkedVehicles.filter(
      (v) => fixed.tiles[v.ty * WORLD_SIZE_TILES + v.tx] === 'road',
    );
    for (const v of roadside) {
      expect(
        isNearRoadIntersection(v.tx, v.ty, 8),
        `Roadside vehicle ${v.id} at (${v.tx},${v.ty}) is too close to an intersection`,
      ).toBe(false);
      for (const cw of crosswalks) {
        const distCw = Math.hypot(v.tx - cw.tx, v.ty - cw.ty);
        expect(
          distCw,
          `Roadside vehicle ${v.id} at (${v.tx},${v.ty}) is too close to crosswalk (${cw.tx},${cw.ty})`,
        ).toBeGreaterThanOrEqual(5.0);
      }
      for (const b of fixed.buildings) {
        const distDoor = Math.hypot(v.tx - b.doorTile.tx, v.ty - b.doorTile.ty);
        expect(
          distDoor,
          `Roadside vehicle ${v.id} at (${v.tx},${v.ty}) is too close to door of ${b.id}`,
        ).toBeGreaterThanOrEqual(4.0);
      }
    }
  });

  it('keeps zero parked vehicles on grass, clears building walls (including MERCADO), and spawns player at (6,9) facing south', () => {
    const fixed = getFixedWorld();
    const map = new WorldMap('pr8c-clearance-test');

    for (const v of fixed.parkedVehicles) {
      const tile = fixed.tiles[v.ty * WORLD_SIZE_TILES + v.tx];
      expect(
        tile,
        `Parked vehicle ${v.id} at (${v.tx},${v.ty}) must not spawn on grass`,
      ).not.toBe('grass');
      expect(tile).not.toBe('forest');
      expect(tile).not.toBe('park');

      const halfW = v.kind === 'delivery_truck' ? 0.545 : v.kind === 'van' ? 0.52 : 0.48;
      const halfL =
        v.kind === 'delivery_truck' ? 1.44 : v.kind === 'pickup' ? 1.32 : v.kind === 'van' ? 1.2 : 1.07;
      const rx = v.facing === 'E' || v.facing === 'W' ? halfL : halfW;
      const ry = v.facing === 'E' || v.facing === 'W' ? halfW : halfL;

      for (const b of fixed.buildings) {
        const bx0 = b.minTx - 0.5;
        const bx1 = b.maxTx + 0.5;
        const by0 = b.minTy - 0.5;
        const by1 = b.maxTy + 0.5;
        const overlaps = v.tx + rx > bx0 && v.tx - rx < bx1 && v.ty + ry > by0 && v.ty - ry < by1;
        expect(
          overlaps,
          `Parked vehicle ${v.id} (${v.kind}) at (${v.tx},${v.ty}) overlaps building ${b.id}`,
        ).toBe(false);
      }
    }

    // Former lawn sedan beside player_home (3,5) is cleared
    expect(map.getParkedVehicleAt(3, 5)).toBeNull();

    // Initial player spawn stays at (6,9) facing south (+PI/2) toward the street/yard
    const engine = new GameEngine({ seed: 'pr8c-spawn', enableRandomEvents: false });
    const player = engine.getSnapshot().player;
    expect(player.tileX).toBe(6);
    expect(player.tileY).toBe(9);
    expect(player.facingAngle).toBeCloseTo(Math.PI / 2, 6);
    expect(player.facingY).toBe(1);
    expect(player.facingX).toBe(0);
  });

  it('keeps the cardinal front tile walkable and unobstructed for every vending_machine, atm, notice_board, fuel_pump, and bench', () => {
    const fixed = getFixedWorld();
    const map = new WorldMap('pr17a-front-clearance');
    const checkedKinds = new Set<StreetPropKind>([
      'vending_machine',
      'atm',
      'notice_board',
      'fuel_pump',
      'bench',
    ]);
    const dirDelta: Record<string, [number, number]> = {
      N: [0, -1],
      S: [0, 1],
      E: [1, 0],
      W: [-1, 0],
    };

    const targets = fixed.streetProps.filter((p) => checkedKinds.has(p.kind));
    expect(targets.length).toBeGreaterThanOrEqual(15);

    for (const prop of targets) {
      const [dx, dy] = dirDelta[prop.facing]!;
      const fx = prop.tx + dx;
      const fy = prop.ty + dy;
      expect(
        map.isWalkable(fx, fy),
        `${prop.kind} ${prop.id} at (${prop.tx},${prop.ty}) facing ${prop.facing} has blocked front tile (${fx},${fy})`,
      ).toBe(true);
      expect(
        map.getParkedVehicleAt(fx, fy),
        `${prop.kind} ${prop.id} front tile (${fx},${fy}) must not contain a parked vehicle`,
      ).toBeNull();
    }

    // Verify all 3 cities' vending machines stay in place with clear south front tiles
    const expectedVending: ReadonlyArray<[number, number, number, number]> = [
      [15, 7, 15, 8],
      [231, 29, 231, 30],
      [157, 243, 157, 244],
    ];
    for (const [vx, vy, fx, fy] of expectedVending) {
      const vm = fixed.streetProps.find(
        (p) => p.kind === 'vending_machine' && p.tx === vx && p.ty === vy,
      );
      expect(vm, `Expected vending_machine at (${vx},${vy})`).toBeDefined();
      expect(vm?.facing).toBe('S');
      expect(map.isWalkable(fx, fy), `Expected (${fx},${fy}) south of (${vx},${vy}) walkable`).toBe(
        true,
      );
    }
  });

  it('guarantees zero ParkedVehicle×ParkedVehicle and zero ParkedVehicle×StreetProp overlaps across the fixed world', () => {
    const fixed = getFixedWorld();
    const vehicles = fixed.parkedVehicles;

    // All 5 vehicle kinds remain present
    const kinds = new Set<ParkedVehicleKind>(vehicles.map((v) => v.kind));
    for (const k of ['sedan', 'van', 'pickup', 'taxi', 'delivery_truck'] as const) {
      expect(kinds.has(k), `Expected vehicle kind "${k}" to remain present`).toBe(true);
    }

    // All 6 re-spaced commercial lot vehicles are placed cleanly (all 5 kinds present; lot_work clears east hedge@(241,28..31))
    const expectedCommercial: ReadonlyArray<[ParkedVehicleKind, number, number]> = [
      ['delivery_truck', 21, 6],
      ['sedan', 238, 28],
      ['delivery_truck', 228, 45],
      ['taxi', 230, 45],
      ['pickup', 163, 242],
      ['van', 165, 242],
    ];
    for (const [kind, tx, ty] of expectedCommercial) {
      const found = vehicles.find((v) => v.kind === kind && v.tx === tx && v.ty === ty);
      expect(found, `Expected ${kind} at (${tx},${ty}) to be placed`).toBeDefined();
    }

    // Specifically verify bike_rack@(162, 244) in Serra Verde is clear of any parked vehicle
    const svBikeRack = fixed.streetProps.find(
      (p) => p.kind === 'bike_rack' && p.tx === 162 && p.ty === 244,
    );
    expect(svBikeRack, 'Expected Serra Verde bike_rack at (162,244)').toBeDefined();

    const getAabb = (v: (typeof vehicles)[number]) => {
      const d = getVehicleDimensions(v.kind);
      const halfL = d.axleOffset + d.radius;
      const halfW = d.radius;
      const isHoriz = v.facing === 'E' || v.facing === 'W';
      const rx = isHoriz ? halfL : halfW;
      const ry = isHoriz ? halfW : halfL;
      return {
        rx,
        ry,
        minX: v.tx - rx,
        maxX: v.tx + rx,
        minY: v.ty - ry,
        maxY: v.ty + ry,
      };
    };

    // 0 ParkedVehicle × ParkedVehicle overlaps (d > 1.0 AND padded AABB via getVehicleDimensions)
    for (let i = 0; i < vehicles.length; i += 1) {
      const a = vehicles[i]!;
      const boxA = getAabb(a);
      for (let j = i + 1; j < vehicles.length; j += 1) {
        const b = vehicles[j]!;
        const boxB = getAabb(b);
        const dist = Math.hypot(a.tx - b.tx, a.ty - b.ty);
        expect(
          dist,
          `Parked vehicles ${a.id}@(${a.tx},${a.ty}) and ${b.id}@(${b.tx},${b.ty}) too close (d=${dist.toFixed(2)})`,
        ).toBeGreaterThan(1.0);
        const overlapsPadded =
          Math.abs(a.tx - b.tx) < boxA.rx + boxB.rx + 0.25 &&
          Math.abs(a.ty - b.ty) < boxA.ry + boxB.ry + 0.25;
        expect(
          overlapsPadded,
          `Parked vehicles ${a.id}@(${a.tx},${a.ty}) and ${b.id}@(${b.tx},${b.ty}) violate padded AABB clearance`,
        ).toBe(false);
      }
    }

    // 0 ParkedVehicle × StreetProp overlaps (d > 1.0 AND vehicle AABB vs getStreetPropCollider for non-bush_cluster props)
    for (const v of vehicles) {
      const box = getAabb(v);
      for (const p of fixed.streetProps) {
        if (p.kind === 'bush_cluster') continue;
        const dist = Math.hypot(v.tx - p.tx, v.ty - p.ty);
        expect(
          dist,
          `Parked vehicle ${v.id}@(${v.tx},${v.ty}) overlaps prop ${p.id}@(${p.tx},${p.ty}) (d=${dist.toFixed(2)})`,
        ).toBeGreaterThan(1.0);

        const col = getStreetPropCollider(p);
        if (!col) continue;
        if (col.shape === 'circle') {
          const nearX = Math.max(box.minX, Math.min(col.cx, box.maxX));
          const nearY = Math.max(box.minY, Math.min(col.cy, box.maxY));
          const dx = col.cx - nearX;
          const dy = col.cy - nearY;
          expect(
            dx * dx + dy * dy < col.radius * col.radius,
            `Parked vehicle ${v.id}@(${v.tx},${v.ty}) AABB overlaps circle prop ${p.id}@(${p.tx},${p.ty})`,
          ).toBe(false);
        } else if (col.shape === 'aabb') {
          const overlapsProp =
            box.maxX > col.minX &&
            box.minX < col.maxX &&
            box.maxY > col.minY &&
            box.minY < col.maxY;
          expect(
            overlapsProp,
            `Parked vehicle ${v.id}@(${v.tx},${v.ty}) AABB overlaps aabb prop ${p.id}@(${p.tx},${p.ty})`,
          ).toBe(false);
        }
      }
    }
  });
});

