import { WorldMap } from './chunkGenerator.js';
import {
  BuildingFootprint,
  BuildingKind,
  CardinalFacing,
  FurnitureKind,
  FurnitureProp,
  RoomKind,
  TileCoord,
  edgeKey,
  isEdgeBlockingMovement,
  isInteriorFloorTile,
  isResidentialBuildingKind,
} from './types.js';

export type NpcActivity =
  | 'walking'
  | 'idle'
  | 'at_home'
  | 'talking'
  | 'sitting'
  | 'visiting_shop'
  | 'plaza_social'
  | 'waiting_crosswalk'
  | 'working_counter'
  | 'working_desk'
  | 'cooking'
  | 'sitting_table'
  | 'sleeping'
  | 'browsing_shop'
  | 'conversing_npc'
  | 'home_routine';

export type NpcBuildingRole = 'worker' | 'customer' | 'resident';
export type NpcCarriedProp = 'none' | 'umbrella' | 'bag' | 'cup' | 'tray';

export type InteriorStationRole =
  | 'worker_primary'
  | 'worker_secondary'
  | 'customer_browse'
  | 'customer_seat'
  | 'social_chat'
  | 'resident_sleep'
  | 'resident_kitchen'
  | 'resident_living'
  | 'resident_generic';

export interface InteriorStation {
  buildingId: string;
  buildingKind: BuildingKind;
  tx: number;
  ty: number;
  roomKind: RoomKind | null;
  role: InteriorStationRole;
  buildingRole: NpcBuildingRole;
  activity: NpcActivity;
  facingAngle: number;
  seated: boolean;
  seatFacing?: CardinalFacing;
  carriedProp: NpcCarriedProp;
  propKind?: FurnitureKind;
  propId?: string;
  propTx?: number;
  propTy?: number;
}

export interface BuildingStationCatalog {
  buildingId: string;
  kind: BuildingKind;
  entryInteriorTile: TileCoord;
  frontDoorEdgeKey: string;
  isFrontDoorLocked: boolean;
  maxOccupants: number;
  stations: ReadonlyArray<InteriorStation>;
  workerStations: ReadonlyArray<InteriorStation>;
  customerStations: ReadonlyArray<InteriorStation>;
  residentStations: ReadonlyArray<InteriorStation>;
  reachableInteriorTiles: ReadonlyArray<TileCoord>;
}

const CARDINAL_NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 0],
  [-1, 0],
  [0, -1],
];

const catalogCache = new WeakMap<object, Map<string, BuildingStationCatalog>>();

function angleToCardinalFacing(angle: number): CardinalFacing {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  if (Math.abs(cos) >= Math.abs(sin)) {
    return cos >= 0 ? 'E' : 'W';
  }
  return sin >= 0 ? 'S' : 'N';
}

function coordKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

function collectReachableInteriorTiles(
  world: WorldMap,
  building: BuildingFootprint,
  entryTile: TileCoord,
): Set<string> {
  const reachable = new Set<string>();
  const queue: TileCoord[] = [];

  const isOwnedInteriorWalkable = (tx: number, ty: number): boolean =>
    world.getBuildingAt(tx, ty)?.id === building.id &&
    world.isInteriorTile(tx, ty) &&
    isInteriorFloorTile(world.getTile(tx, ty)) &&
    world.isWalkable(tx, ty);

  if (isOwnedInteriorWalkable(entryTile.tx, entryTile.ty)) {
    reachable.add(coordKey(entryTile.tx, entryTile.ty));
    queue.push(entryTile);
  } else {
    // Fallback seed if entry tile was shifted: find first interior walkable tile in footprint
    for (let ty = building.minTy; ty <= building.maxTy; ty += 1) {
      for (let tx = building.minTx; tx <= building.maxTx; tx += 1) {
        if (isOwnedInteriorWalkable(tx, ty)) {
          reachable.add(coordKey(tx, ty));
          queue.push({ tx, ty });
          break;
        }
      }
      if (queue.length > 0) {
        break;
      }
    }
  }

  let head = 0;
  while (head < queue.length) {
    const curr = queue[head]!;
    head += 1;
    for (const [dx, dy] of CARDINAL_NEIGHBORS) {
      const nx = curr.tx + dx;
      const ny = curr.ty + dy;
      const nKey = coordKey(nx, ny);
      if (reachable.has(nKey)) {
        continue;
      }
      if (!isOwnedInteriorWalkable(nx, ny)) {
        continue;
      }
      const edge = world.getEdgeBetween(curr.tx, curr.ty, nx, ny);
      if (isEdgeBlockingMovement(edge)) {
        continue;
      }
      reachable.add(nKey);
      queue.push({ tx: nx, ty: ny });
    }
  }

  return reachable;
}

function findApproachTilesForProp(
  world: WorldMap,
  building: BuildingFootprint,
  prop: FurnitureProp,
  reachableKeys: ReadonlySet<string>,
  entryKey: string,
  doorKey: string,
): TileCoord[] {
  const results: TileCoord[] = [];
  for (const [dx, dy] of CARDINAL_NEIGHBORS) {
    const ax = prop.tx + dx;
    const ay = prop.ty + dy;
    const aKey = coordKey(ax, ay);
    if (aKey === entryKey || aKey === doorKey) {
      continue;
    }
    if (!reachableKeys.has(aKey)) {
      continue;
    }
    if (world.getBuildingAt(ax, ay)?.id !== building.id) {
      continue;
    }
    const edge = world.getEdgeBetween(ax, ay, prop.tx, prop.ty);
    if (isEdgeBlockingMovement(edge)) {
      continue;
    }
    results.push({ tx: ax, ty: ay });
  }
  return results;
}

function buildBuildingStationCatalog(
  world: WorldMap,
  building: BuildingFootprint,
): BuildingStationCatalog {
  const fixed = world.getFixedWorldData();
  const entryInteriorTile: TileCoord = {
    tx: building.doorTile.tx,
    ty: building.doorTile.ty - 1,
  };
  const entryKey = coordKey(entryInteriorTile.tx, entryInteriorTile.ty);
  const doorKey = coordKey(building.doorTile.tx, building.doorTile.ty);
  const frontDoorEdgeKey = edgeKey(building.doorTile.tx, building.doorTile.ty, 'north');
  const isFrontDoorLocked =
    world.getEdgeBetween(
      building.doorTile.tx,
      building.doorTile.ty,
      entryInteriorTile.tx,
      entryInteriorTile.ty,
    ) === 'door_locked';

  const reachableKeys = collectReachableInteriorTiles(world, building, entryInteriorTile);
  const reachableInteriorTiles: TileCoord[] = [];
  for (let ty = building.minTy; ty <= building.maxTy; ty += 1) {
    for (let tx = building.minTx; tx <= building.maxTx; tx += 1) {
      const k = coordKey(tx, ty);
      if (reachableKeys.has(k)) {
        reachableInteriorTiles.push({ tx, ty });
      }
    }
  }

  const buildingProps = fixed.furniture.filter((f) => f.buildingId === building.id);
  const propsByKind = new Map<FurnitureKind, FurnitureProp[]>();
  for (const prop of buildingProps) {
    const list = propsByKind.get(prop.kind);
    if (list) {
      list.push(prop);
    } else {
      propsByKind.set(prop.kind, [prop]);
    }
  }

  const stations: InteriorStation[] = [];
  const usedTileKeys = new Set<string>();

  const tryAddStationForKinds = (
    kinds: ReadonlyArray<FurnitureKind>,
    opts: {
      role: InteriorStationRole;
      buildingRole: NpcBuildingRole;
      activity: NpcActivity;
      seated?: boolean;
      carriedProp?: NpcCarriedProp;
      roomFilter?: RoomKind;
      maxCount?: number;
      allowMultipleTilesPerProp?: boolean;
    },
  ): number => {
    const maxCount = opts.maxCount ?? 1;
    let added = 0;

    for (const kind of kinds) {
      const props = propsByKind.get(kind);
      if (!props) {
        continue;
      }
      for (const prop of props) {
        if (added >= maxCount) {
          return added;
        }
        const adjs = findApproachTilesForProp(
          world,
          building,
          prop,
          reachableKeys,
          entryKey,
          doorKey,
        );
        if (adjs.length === 0) {
          continue;
        }
        for (const stand of adjs) {
          if (added >= maxCount) {
            return added;
          }
          const sKey = coordKey(stand.tx, stand.ty);
          if (usedTileKeys.has(sKey)) {
            continue;
          }
          const roomKind = world.getRoomAt(stand.tx, stand.ty);
          if (opts.roomFilter && roomKind !== opts.roomFilter) {
            continue;
          }
          const facingAngle = Math.atan2(prop.ty - stand.ty, prop.tx - stand.tx);
          const seated = Boolean(opts.seated);
          stations.push({
            buildingId: building.id,
            buildingKind: building.kind,
            tx: stand.tx,
            ty: stand.ty,
            roomKind,
            role: opts.role,
            buildingRole: opts.buildingRole,
            activity: opts.activity,
            facingAngle,
            seated,
            ...(seated ? { seatFacing: angleToCardinalFacing(facingAngle) } : {}),
            carriedProp: opts.carriedProp ?? 'none',
            propKind: prop.kind,
            propId: prop.id,
            propTx: prop.tx,
            propTy: prop.ty,
          });
          usedTileKeys.add(sKey);
          added += 1;
          if (!opts.allowMultipleTilesPerProp) {
            break;
          }
        }
      }
    }
    return added;
  };

  const tryAddFreeTileStation = (opts: {
    role: InteriorStationRole;
    buildingRole: NpcBuildingRole;
    activity: NpcActivity;
    carriedProp?: NpcCarriedProp;
    roomFilter?: RoomKind;
    maxCount?: number;
  }): number => {
    const maxCount = opts.maxCount ?? 1;
    let added = 0;
    for (const tile of reachableInteriorTiles) {
      if (added >= maxCount) {
        return added;
      }
      const key = coordKey(tile.tx, tile.ty);
      if (key === entryKey || key === doorKey || usedTileKeys.has(key)) {
        continue;
      }
      const roomKind = world.getRoomAt(tile.tx, tile.ty);
      if (opts.roomFilter && roomKind !== opts.roomFilter) {
        continue;
      }
      const facingAngle = Math.atan2(
        building.doorTile.ty - tile.ty,
        building.doorTile.tx - tile.tx,
      );
      stations.push({
        buildingId: building.id,
        buildingKind: building.kind,
        tx: tile.tx,
        ty: tile.ty,
        roomKind,
        role: opts.role,
        buildingRole: opts.buildingRole,
        activity: opts.activity,
        facingAngle,
        seated: false,
        carriedProp: opts.carriedProp ?? 'none',
      });
      usedTileKeys.add(key);
      added += 1;
    }
    return added;
  };

  switch (building.kind) {
    case 'market_building': {
      tryAddStationForKinds(['cash_register'], {
        role: 'worker_primary',
        buildingRole: 'worker',
        activity: 'working_counter',
        maxCount: 1,
      });
      tryAddStationForKinds(['fridge', 'counter', 'display_shelf'], {
        role: 'worker_secondary',
        buildingRole: 'worker',
        activity: 'working_counter',
        maxCount: 1,
      });
      tryAddStationForKinds(['display_shelf', 'counter'], {
        role: 'customer_browse',
        buildingRole: 'customer',
        activity: 'browsing_shop',
        carriedProp: 'bag',
        maxCount: 2,
      });
      break;
    }
    case 'bakery': {
      tryAddStationForKinds(['cash_register'], {
        role: 'worker_primary',
        buildingRole: 'worker',
        activity: 'working_counter',
        carriedProp: 'tray',
        maxCount: 1,
      });
      // Kitchen counter at rel(1,0) -> walkable rel(2,0) (avoids corner-tucked stove@(0,0))
      tryAddStationForKinds(['counter'], {
        role: 'worker_secondary',
        buildingRole: 'worker',
        activity: 'cooking',
        roomFilter: 'kitchen',
        maxCount: 1,
      });
      tryAddStationForKinds(['dining_table'], {
        role: 'customer_seat',
        buildingRole: 'customer',
        activity: 'sitting_table',
        seated: true,
        carriedProp: 'cup',
        maxCount: 1,
      });
      tryAddStationForKinds(['pastry_case', 'coffee_machine'], {
        role: 'customer_browse',
        buildingRole: 'customer',
        activity: 'browsing_shop',
        carriedProp: 'bag',
        maxCount: 2,
      });
      break;
    }
    case 'cafe': {
      tryAddStationForKinds(['cash_register', 'counter'], {
        role: 'worker_primary',
        buildingRole: 'worker',
        activity: 'working_counter',
        carriedProp: 'tray',
        maxCount: 1,
      });
      // Back-kitchen sink/fridge at rel(2,0) (avoids corner-tucked coffee_machine@(0,0))
      tryAddStationForKinds(['sink', 'fridge', 'counter'], {
        role: 'worker_secondary',
        buildingRole: 'worker',
        activity: 'cooking',
        carriedProp: 'cup',
        maxCount: 1,
      });
      tryAddStationForKinds(['dining_table'], {
        role: 'customer_seat',
        buildingRole: 'customer',
        activity: 'sitting_table',
        seated: true,
        carriedProp: 'cup',
        maxCount: 2,
        allowMultipleTilesPerProp: true,
      });
      tryAddStationForKinds(['counter', 'pastry_case'], {
        role: 'customer_browse',
        buildingRole: 'customer',
        activity: 'browsing_shop',
        carriedProp: 'cup',
        maxCount: 1,
      });
      break;
    }
    case 'bookstore': {
      tryAddStationForKinds(['cash_register'], {
        role: 'worker_primary',
        buildingRole: 'worker',
        activity: 'working_counter',
        maxCount: 1,
      });
      tryAddStationForKinds(['bookshelf'], {
        role: 'customer_browse',
        buildingRole: 'customer',
        activity: 'browsing_shop',
        maxCount: 2,
      });
      tryAddStationForKinds(['chair'], {
        role: 'customer_seat',
        buildingRole: 'customer',
        activity: 'sitting_table',
        seated: true,
        maxCount: 1,
      });
      break;
    }
    case 'work_building': {
      tryAddStationForKinds(['desk'], {
        role: 'worker_primary',
        buildingRole: 'worker',
        activity: 'working_desk',
        seated: true,
        maxCount: 1,
      });
      tryAddStationForKinds(['bookshelf', 'coffee_machine', 'chair', 'counter'], {
        role: 'worker_secondary',
        buildingRole: 'worker',
        activity: 'working_desk',
        seated: false,
        maxCount: 1,
      });
      tryAddStationForKinds(['sofa'], {
        role: 'customer_seat',
        buildingRole: 'customer',
        activity: 'sitting_table',
        seated: true,
        carriedProp: 'cup',
        maxCount: 1,
      });
      tryAddStationForKinds(['coffee_machine', 'bookshelf', 'counter'], {
        role: 'social_chat',
        buildingRole: 'customer',
        activity: 'browsing_shop',
        carriedProp: 'cup',
        maxCount: 2,
      });
      break;
    }
    case 'office_plaza': {
      tryAddStationForKinds(['desk'], {
        role: 'worker_primary',
        buildingRole: 'worker',
        activity: 'working_desk',
        seated: true,
        maxCount: 1,
      });
      tryAddStationForKinds(['cash_register', 'counter'], {
        role: 'worker_secondary',
        buildingRole: 'worker',
        activity: 'working_counter',
        maxCount: 1,
      });
      tryAddStationForKinds(['display_shelf'], {
        role: 'customer_browse',
        buildingRole: 'customer',
        activity: 'browsing_shop',
        carriedProp: 'bag',
        maxCount: 2,
      });
      tryAddStationForKinds(['sofa'], {
        role: 'customer_seat',
        buildingRole: 'customer',
        activity: 'sitting_table',
        seated: true,
        maxCount: 1,
      });
      break;
    }
    case 'clinic': {
      tryAddStationForKinds(['counter'], {
        role: 'worker_primary',
        buildingRole: 'worker',
        activity: 'working_counter',
        maxCount: 1,
      });
      tryAddStationForKinds(['desk', 'medical_bed'], {
        role: 'worker_secondary',
        buildingRole: 'worker',
        activity: 'working_desk',
        maxCount: 1,
      });
      tryAddStationForKinds(['chair'], {
        role: 'customer_seat',
        buildingRole: 'customer',
        activity: 'sitting_table',
        seated: true,
        maxCount: 2,
      });
      break;
    }
    case 'civic_hall': {
      tryAddStationForKinds(['desk'], {
        role: 'worker_primary',
        buildingRole: 'worker',
        activity: 'working_desk',
        seated: true,
        maxCount: 1,
      });
      tryAddStationForKinds(['counter', 'table'], {
        role: 'worker_secondary',
        buildingRole: 'worker',
        activity: 'working_counter',
        maxCount: 1,
      });
      tryAddStationForKinds(['chair', 'table'], {
        role: 'customer_seat',
        buildingRole: 'customer',
        activity: 'sitting_table',
        seated: true,
        maxCount: 2,
      });
      break;
    }
    case 'gas_station': {
      // Cash register at rel(4,1) -> walkable rel(3,1) (avoids corner-tucked coffee_machine@(4,0))
      tryAddStationForKinds(['cash_register'], {
        role: 'worker_primary',
        buildingRole: 'worker',
        activity: 'working_counter',
        maxCount: 1,
      });
      tryAddStationForKinds(['fridge', 'display_shelf'], {
        role: 'worker_secondary',
        buildingRole: 'worker',
        activity: 'working_counter',
        maxCount: 1,
      });
      tryAddStationForKinds(['display_shelf', 'fridge'], {
        role: 'customer_browse',
        buildingRole: 'customer',
        activity: 'browsing_shop',
        carriedProp: 'cup',
        maxCount: 2,
      });
      break;
    }
    case 'neighbor_house':
    case 'player_home': {
      // 3-tier bedroom sleep station fallback (handles 18 compact houses with noBed or bedWithNoAdj)
      const addedBed = tryAddStationForKinds(['bed'], {
        role: 'resident_sleep',
        buildingRole: 'resident',
        activity: 'sleeping',
        maxCount: 1,
      });
      if (addedBed === 0) {
        const addedBedroomTile = tryAddFreeTileStation({
          role: 'resident_sleep',
          buildingRole: 'resident',
          activity: 'sleeping',
          roomFilter: 'bedroom',
          maxCount: 1,
        });
        if (addedBedroomTile === 0) {
          tryAddFreeTileStation({
            role: 'resident_sleep',
            buildingRole: 'resident',
            activity: 'sleeping',
            maxCount: 1,
          });
        }
      }

      const addedKitchen = tryAddStationForKinds(['stove', 'fridge', 'counter', 'sink'], {
        role: 'resident_kitchen',
        buildingRole: 'resident',
        activity: 'cooking',
        carriedProp: 'cup',
        maxCount: 1,
      });
      if (addedKitchen === 0) {
        tryAddFreeTileStation({
          role: 'resident_kitchen',
          buildingRole: 'resident',
          activity: 'home_routine',
          carriedProp: 'cup',
          roomFilter: 'kitchen',
          maxCount: 1,
        });
      }

      const addedLivingSeat = tryAddStationForKinds(['sofa', 'chair'], {
        role: 'resident_living',
        buildingRole: 'resident',
        activity: 'sitting_table',
        seated: true,
        maxCount: 1,
      });
      if (addedLivingSeat === 0) {
        const addedLivingProp = tryAddStationForKinds(['tv', 'table'], {
          role: 'resident_living',
          buildingRole: 'resident',
          activity: 'home_routine',
          maxCount: 1,
        });
        if (addedLivingProp === 0) {
          tryAddFreeTileStation({
            role: 'resident_living',
            buildingRole: 'resident',
            activity: 'home_routine',
            roomFilter: 'living_room',
            maxCount: 1,
          });
        }
      }

      tryAddFreeTileStation({
        role: 'resident_generic',
        buildingRole: 'resident',
        activity: 'home_routine',
        maxCount: 2,
      });
      break;
    }
  }

  // Absolute guarantee: every building has at least 1 valid non-entry station for its primary role
  if (!isResidentialBuildingKind(building.kind)) {
    if (!stations.some((s) => s.buildingRole === 'worker')) {
      tryAddFreeTileStation({
        role: 'worker_primary',
        buildingRole: 'worker',
        activity: 'working_counter',
        maxCount: 1,
      });
    }
    if (!stations.some((s) => s.buildingRole === 'customer')) {
      tryAddFreeTileStation({
        role: 'customer_browse',
        buildingRole: 'customer',
        activity: 'browsing_shop',
        maxCount: 1,
      });
    }
  } else if (stations.length === 0) {
    tryAddFreeTileStation({
      role: 'resident_sleep',
      buildingRole: 'resident',
      activity: 'sleeping',
      maxCount: 1,
    });
  }

  const width = building.maxTx - building.minTx + 1;
  const height = building.maxTy - building.minTy + 1;
  const area = width * height;
  const maxOccupants = isResidentialBuildingKind(building.kind)
    ? Math.min(4, Math.max(1, reachableInteriorTiles.length - 1))
    : area <= 16
      ? Math.min(4, Math.max(1, reachableInteriorTiles.length - 1))
      : Math.min(6, Math.max(1, reachableInteriorTiles.length - 1));

  const workerStations = stations.filter((s) => s.buildingRole === 'worker');
  const customerStations = stations.filter((s) => s.buildingRole === 'customer');
  const residentStations = stations.filter((s) => s.buildingRole === 'resident');

  return {
    buildingId: building.id,
    kind: building.kind,
    entryInteriorTile,
    frontDoorEdgeKey,
    isFrontDoorLocked,
    maxOccupants,
    stations,
    workerStations,
    customerStations,
    residentStations,
    reachableInteriorTiles,
  };
}

export function getBuildingStationCatalog(
  world: WorldMap,
  buildingId: string,
): BuildingStationCatalog | null {
  const fixed = world.getFixedWorldData();
  let map = catalogCache.get(fixed);
  if (!map) {
    map = new Map<string, BuildingStationCatalog>();
    catalogCache.set(fixed, map);
  }
  const existing = map.get(buildingId);
  if (existing) {
    return existing;
  }
  const building = fixed.buildings.find((b) => b.id === buildingId);
  if (!building) {
    return null;
  }
  const catalog = buildBuildingStationCatalog(world, building);
  map.set(buildingId, catalog);
  return catalog;
}
