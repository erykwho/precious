import { findPath } from '../pathfinding/astar.js';
import { createPrng, hashCoords, hashSeed } from '../rng/prng.js';
import { FacingDirection, vectorToFacingDirection } from '../vision/visibility.js';
import { WeatherState } from '../weather/weatherSystem.js';
import { WorldMap } from '../world/chunkGenerator.js';
import { getCityAtTile } from '../world/fixedWorld.js';
import {
  BuildingFootprint,
  BuildingKind,
  CardinalFacing,
  CityId,
  StreetPropKind,
  TileCoord,
} from '../world/types.js';
import { NpcAppearance, NpcPersona, NpcProfile, getPersonaByIndex } from './personas.js';

/** Calm, realistic strolling speed (tiles per real second at 1x) */
export const NPC_WALK_TILES_PER_REAL_SECOND = 1.05;
export const NPC_RAIN_HURRY_MULTIPLIER = 1.25;
export const NPC_STORM_HURRY_MULTIPLIER = 1.45;

const MAX_ACTIVE_NPCS = 18;
const ROAM_RADIUS_TILES = 14;
const ACTIVITY_SEARCH_RADIUS_TILES = 32;
const ACTIVITY_PATH_MAX_EXPANDED = 800;
const HOME_PATH_MAX_EXPANDED = 3000;

const SHOP_BUILDING_KINDS = new Set<BuildingKind>([
  'market_building',
  'cafe',
  'bakery',
  'bookstore',
  'clinic',
  'civic_hall',
  'office_plaza',
]);

const PLAZA_LANDMARK_KINDS = new Set<StreetPropKind>(['fountain', 'gazebo', 'pond']);

export type NpcActivity =
  | 'walking'
  | 'idle'
  | 'at_home'
  | 'talking'
  | 'sitting'
  | 'visiting_shop'
  | 'plaza_social';

export interface NpcSnapshot {
  id: string;
  personaId: string;
  name: string;
  age: number;
  occupation: string;
  profile: NpcProfile;
  profileLabel: string;
  appearance: NpcAppearance;
  homeBuildingId: string;
  homeDoorTile: TileCoord;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  facingDir: FacingDirection;
  activity: NpcActivity;
  isMoving: boolean;
  /** Bench facing when activity === 'sitting' (for seated pose rendering in apps/web) */
  seatFacing?: CardinalFacing;
  /** Optional target label (bench/shop/plaza name) */
  activityTarget?: string;
}

interface PendingNpcDestination {
  arrivalActivity: 'idle' | 'sitting' | 'visiting_shop' | 'plaza_social';
  facingDir?: FacingDirection;
  seatFacing?: CardinalFacing;
  targetLabel?: string;
  durationSec: number;
  goingHome?: boolean;
}

interface InternalNpc {
  id: string;
  persona: NpcPersona;
  homeBuildingId: string;
  homeDoorTile: TileCoord;
  homeCityId: CityId;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  facingDir: FacingDirection;
  activity: NpcActivity;
  path: TileCoord[];
  idleRemainingSec: number;
  decisionCounter: number;
  pendingDest: PendingNpcDestination | null;
  seatFacing?: CardinalFacing;
  activityTarget?: string;
}

interface DestinationPick {
  dest: TileCoord;
  pending: PendingNpcDestination;
}

function cardinalToFacingDirection(facing: CardinalFacing): FacingDirection {
  switch (facing) {
    case 'N':
      return 'NE';
    case 'S':
      return 'SW';
    case 'E':
      return 'SE';
    case 'W':
      return 'NW';
  }
}

function cardinalOffset(facing: CardinalFacing): readonly [number, number] {
  switch (facing) {
    case 'N':
      return [0, -1];
    case 'S':
      return [0, 1];
    case 'E':
      return [1, 0];
    case 'W':
      return [-1, 0];
  }
}

export class NpcManager {
  private readonly seedHash: number;
  private readonly npcs = new Map<string, InternalNpc>();

  constructor(seed: string) {
    this.seedHash = hashSeed(seed);
  }

  /**
   * Ensures every neighbor house in the nearby chunks has its resident NPC spawned,
   * and trims distant NPCs to keep mobile simulation lightweight.
   */
  public syncNearbyResidents(world: WorldMap, playerTx: number, playerTy: number, hour: number): void {
    const chunks = world.getChunksInRadius(playerTx, playerTy, 1);
    const nearbyHouses: BuildingFootprint[] = [];

    for (const chunk of chunks) {
      for (const b of chunk.buildings) {
        if (b.kind === 'neighbor_house') {
          nearbyHouses.push(b);
        }
      }
    }

    // Prioritize houses closest to the player
    nearbyHouses.sort((a, b) => {
      const da = Math.hypot(a.doorTile.tx - playerTx, a.doorTile.ty - playerTy);
      const db = Math.hypot(b.doorTile.tx - playerTx, b.doorTile.ty - playerTy);
      return da - db;
    });

    const keepIds = new Set<string>();
    const selected = nearbyHouses.slice(0, MAX_ACTIVE_NPCS);

    for (const house of selected) {
      const npcId = `resident:${house.id}`;
      keepIds.add(npcId);

      if (!this.npcs.has(npcId)) {
        const personaIdx = Math.abs(hashCoords(this.seedHash, house.minTx, house.minTy)) % 100;
        const persona = getPersonaByIndex(personaIdx);
        const rng = createPrng(hashCoords(this.seedHash ^ 0x51a3, house.minTx, house.minTy));
        const isNight = hour >= 22 || hour < 6.5;

        // Start daytime NPCs right outside their home door with a staggered idle timer
        const startX = house.doorTile.tx;
        const startY = house.doorTile.ty;
        const homeCityId: CityId =
          house.cityId ?? getCityAtTile(house.doorTile.tx, house.doorTile.ty).id;

        this.npcs.set(npcId, {
          id: npcId,
          persona,
          homeBuildingId: house.id,
          homeDoorTile: { ...house.doorTile },
          homeCityId,
          x: startX,
          y: startY,
          tileX: startX,
          tileY: startY,
          facingDir: 'SE',
          activity: isNight ? 'at_home' : 'idle',
          path: [],
          idleRemainingSec: 1.5 + rng() * 5,
          decisionCounter: 1,
          pendingDest: null,
        });
      }
    }

    // Remove NPCs from faraway chunks (unless currently talking)
    for (const [id, npc] of this.npcs.entries()) {
      if (!keepIds.has(id) && npc.activity !== 'talking') {
        this.npcs.delete(id);
      }
    }
  }

  public step(
    world: WorldMap,
    effectiveDt: number,
    hour: number,
    weather?: WeatherState,
  ): void {
    const isNight = hour >= 22 || hour < 6.5;
    const weatherKind = weather?.kind ?? 'clear';
    const isRain = weatherKind === 'rain';
    const isStorm = weatherKind === 'storm';
    const shouldShelter = isNight || isRain || isStorm;

    for (const npc of this.npcs.values()) {
      if (npc.activity === 'talking') {
        continue;
      }

      if (npc.activity === 'at_home') {
        if (!shouldShelter) {
          // Morning or dry weather: step out of home and resume daytime activities
          npc.x = npc.homeDoorTile.tx;
          npc.y = npc.homeDoorTile.ty;
          npc.tileX = npc.homeDoorTile.tx;
          npc.tileY = npc.homeDoorTile.ty;
          npc.activity = 'idle';
          npc.idleRemainingSec = 2;
          npc.pendingDest = null;
          npc.seatFacing = undefined;
          npc.activityTarget = undefined;
        }
        continue;
      }

      // Weather reaction: outdoor NPCs hurry home when rain or storm hits
      if (isRain || isStorm) {
        if (npc.path.length > 0 && !npc.pendingDest?.goingHome) {
          npc.seatFacing = undefined;
          npc.activityTarget = undefined;
          if (npc.tileX === npc.homeDoorTile.tx && npc.tileY === npc.homeDoorTile.ty) {
            npc.path = [];
            npc.pendingDest = null;
            npc.activity = 'at_home';
            continue;
          }
          const pathHome = findPath(
            (fx, fy, nx, ny) => world.canStepBetween(fx, fy, nx, ny),
            { tx: npc.tileX, ty: npc.tileY },
            npc.homeDoorTile,
            HOME_PATH_MAX_EXPANDED,
          );
          if (pathHome.length > 0) {
            npc.path = pathHome;
            npc.activity = 'walking';
            npc.pendingDest = {
              arrivalActivity: 'idle',
              durationSec: 2,
              goingHome: true,
            };
          } else {
            npc.path = [];
            npc.pendingDest = null;
            npc.activity = 'idle';
            npc.idleRemainingSec = isStorm ? 0.25 : 0.75;
          }
        } else if (npc.path.length === 0) {
          npc.idleRemainingSec = Math.min(npc.idleRemainingSec, isStorm ? 0.25 : 0.75);
        }
      }

      if (npc.path.length > 0) {
        const speedMultiplier =
          (isRain || isStorm) && npc.pendingDest?.goingHome
            ? isStorm
              ? NPC_STORM_HURRY_MULTIPLIER
              : NPC_RAIN_HURRY_MULTIPLIER
            : 1;
        this.advanceNpcMovement(npc, effectiveDt, speedMultiplier);
        if (npc.path.length === 0) {
          if (
            shouldShelter &&
            npc.tileX === npc.homeDoorTile.tx &&
            npc.tileY === npc.homeDoorTile.ty
          ) {
            npc.activity = 'at_home';
            npc.pendingDest = null;
            npc.seatFacing = undefined;
            npc.activityTarget = undefined;
          } else if (npc.pendingDest && !npc.pendingDest.goingHome) {
            const dest = npc.pendingDest;
            npc.activity = dest.arrivalActivity;
            if (dest.facingDir) {
              npc.facingDir = dest.facingDir;
            }
            npc.seatFacing = dest.seatFacing;
            npc.activityTarget = dest.targetLabel;
            npc.idleRemainingSec = dest.durationSec;
            npc.pendingDest = null;
          } else {
            npc.activity = 'idle';
            npc.pendingDest = null;
            npc.seatFacing = undefined;
            npc.activityTarget = undefined;
            const rng = createPrng(
              hashCoords(this.seedHash, npc.tileX + npc.decisionCounter, npc.tileY),
            );
            npc.idleRemainingSec = 3.5 + rng() * 6.5;
          }
        }
        continue;
      }

      // Idle timer countdown before picking next destination
      npc.idleRemainingSec -= effectiveDt;
      if (npc.idleRemainingSec > 0) {
        continue;
      }

      npc.decisionCounter += 1;
      npc.activity = 'idle';
      npc.seatFacing = undefined;
      npc.activityTarget = undefined;

      if (shouldShelter) {
        if (npc.tileX === npc.homeDoorTile.tx && npc.tileY === npc.homeDoorTile.ty) {
          npc.activity = 'at_home';
          npc.pendingDest = null;
        } else {
          const pathHome = findPath(
            (fx, fy, nx, ny) => world.canStepBetween(fx, fy, nx, ny),
            { tx: npc.tileX, ty: npc.tileY },
            npc.homeDoorTile,
            HOME_PATH_MAX_EXPANDED,
          );
          if (pathHome.length > 0) {
            npc.path = pathHome;
            npc.activity = 'walking';
            npc.pendingDest = {
              arrivalActivity: 'idle',
              durationSec: 2,
              goingHome: true,
            };
          } else {
            // Safety net: if home is genuinely unreachable even with full budget, shelter cleanly
            npc.x = npc.homeDoorTile.tx;
            npc.y = npc.homeDoorTile.ty;
            npc.tileX = npc.homeDoorTile.tx;
            npc.tileY = npc.homeDoorTile.ty;
            npc.path = [];
            npc.pendingDest = null;
            npc.activity = 'at_home';
          }
        }
        continue;
      }

      // Daytime & dry: choose between bench sitting, shop visiting, plaza socializing, or strolling
      const rng = createPrng(
        hashCoords(
          this.seedHash ^ 0x6c4b,
          npc.homeDoorTile.tx * 37 + npc.decisionCounter * 13,
          npc.homeDoorTile.ty * 23 + npc.tileX,
        ),
      );
      const roll = rng();

      let pick: DestinationPick | null = null;
      if (roll < 0.22) {
        pick = this.pickBenchDestination(world, npc, rng);
      } else if (roll < 0.48) {
        pick = this.pickShopDestination(world, npc, rng);
      } else if (roll < 0.68) {
        pick = this.pickPlazaDestination(world, npc, rng);
      }

      if (pick) {
        const path = findPath(
          (fx, fy, nx, ny) => world.canStepBetween(fx, fy, nx, ny),
          { tx: npc.tileX, ty: npc.tileY },
          pick.dest,
          ACTIVITY_PATH_MAX_EXPANDED,
        );
        if (path.length > 0) {
          npc.path = path;
          npc.pendingDest = pick.pending;
          npc.activity = 'walking';
          continue;
        }
      }

      // Fallback or 32% choice: neighborhood stroll
      const dest = this.pickStrollDestination(world, npc);
      if (dest) {
        const path = findPath(
          (fx, fy, nx, ny) => world.canStepBetween(fx, fy, nx, ny),
          { tx: npc.tileX, ty: npc.tileY },
          dest,
        );
        if (path.length > 0) {
          npc.path = path;
          npc.pendingDest = null;
          npc.activity = 'walking';
          continue;
        }
      }
      npc.idleRemainingSec = 4;
    }
  }

  private advanceNpcMovement(
    npc: InternalNpc,
    effectiveDt: number,
    speedMultiplier = 1,
  ): void {
    let remaining = effectiveDt * NPC_WALK_TILES_PER_REAL_SECOND * speedMultiplier;

    while (remaining > 0 && npc.path.length > 0) {
      const next = npc.path[0]!;
      const dx = next.tx - npc.x;
      const dy = next.ty - npc.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 0.001) {
        npc.facingDir = vectorToFacingDirection(dx, dy);
      }

      if (dist <= remaining) {
        npc.x = next.tx;
        npc.y = next.ty;
        npc.tileX = next.tx;
        npc.tileY = next.ty;
        npc.path.shift();
        remaining -= dist;
      } else {
        npc.x += (dx / dist) * remaining;
        npc.y += (dy / dist) * remaining;
        remaining = 0;
      }
    }
  }

  private pickBenchDestination(
    world: WorldMap,
    npc: InternalNpc,
    rng: () => number,
  ): DestinationPick | null {
    const fixed = world.getFixedWorldData();
    const occupiedSeats = new Set<string>();
    for (const other of this.npcs.values()) {
      if (other.id === npc.id) {
        continue;
      }
      if (other.activity === 'sitting') {
        occupiedSeats.add(`${other.tileX},${other.tileY}`);
      } else if (other.pendingDest?.arrivalActivity === 'sitting' && other.path.length > 0) {
        const last = other.path[other.path.length - 1]!;
        occupiedSeats.add(`${last.tx},${last.ty}`);
      }
    }

    const candidates: Array<{
      dest: TileCoord;
      facing: CardinalFacing;
      label?: string;
    }> = [];

    for (const prop of fixed.streetProps) {
      if (prop.kind !== 'bench' || prop.cityId !== npc.homeCityId) {
        continue;
      }
      if (
        Math.hypot(prop.tx - npc.homeDoorTile.tx, prop.ty - npc.homeDoorTile.ty) >
        ACTIVITY_SEARCH_RADIUS_TILES
      ) {
        continue;
      }

      const [fdx, fdy] = cardinalOffset(prop.facing);
      const preferred: TileCoord = { tx: prop.tx + fdx, ty: prop.ty + fdy };
      const fallbackDirs: ReadonlyArray<readonly [number, number]> = [
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
      ];

      let chosen: TileCoord | null = null;
      if (
        world.isWalkable(preferred.tx, preferred.ty) &&
        !world.isInteriorTile(preferred.tx, preferred.ty)
      ) {
        chosen = preferred;
      } else {
        for (const [ox, oy] of fallbackDirs) {
          const tx = prop.tx + ox;
          const ty = prop.ty + oy;
          if (world.isWalkable(tx, ty) && !world.isInteriorTile(tx, ty)) {
            chosen = { tx, ty };
            break;
          }
        }
      }

      if (!chosen) {
        continue;
      }
      if (chosen.tx === npc.tileX && chosen.ty === npc.tileY) {
        continue;
      }
      if (occupiedSeats.has(`${chosen.tx},${chosen.ty}`)) {
        continue;
      }
      candidates.push({ dest: chosen, facing: prop.facing, label: prop.label });
    }

    if (candidates.length === 0) {
      return null;
    }

    const picked = candidates[Math.floor(rng() * candidates.length)]!;
    return {
      dest: picked.dest,
      pending: {
        arrivalActivity: 'sitting',
        facingDir: cardinalToFacingDirection(picked.facing),
        seatFacing: picked.facing,
        targetLabel: picked.label ?? 'Banco da Praça',
        durationSec: 8 + rng() * 10,
      },
    };
  }

  private pickShopDestination(
    world: WorldMap,
    npc: InternalNpc,
    rng: () => number,
  ): DestinationPick | null {
    const fixed = world.getFixedWorldData();
    const candidates: BuildingFootprint[] = [];

    for (const b of fixed.buildings) {
      if (!SHOP_BUILDING_KINDS.has(b.kind) || b.cityId !== npc.homeCityId) {
        continue;
      }
      const { tx, ty } = b.doorTile;
      if (tx === npc.tileX && ty === npc.tileY) {
        continue;
      }
      if (
        Math.hypot(tx - npc.homeDoorTile.tx, ty - npc.homeDoorTile.ty) >
        ACTIVITY_SEARCH_RADIUS_TILES
      ) {
        continue;
      }
      if (!world.isWalkable(tx, ty) || world.isInteriorTile(tx, ty)) {
        continue;
      }
      candidates.push(b);
    }

    if (candidates.length === 0) {
      return null;
    }

    const shop = candidates[Math.floor(rng() * candidates.length)]!;
    return {
      dest: { ...shop.doorTile },
      pending: {
        arrivalActivity: 'visiting_shop',
        facingDir: 'NE',
        targetLabel: shop.name,
        durationSec: 6 + rng() * 8,
      },
    };
  }

  private pickPlazaDestination(
    world: WorldMap,
    npc: InternalNpc,
    rng: () => number,
  ): DestinationPick | null {
    const fixed = world.getFixedWorldData();
    const landmarks = fixed.streetProps.filter(
      (p) =>
        PLAZA_LANDMARK_KINDS.has(p.kind) &&
        p.cityId === npc.homeCityId &&
        Math.hypot(p.tx - npc.homeDoorTile.tx, p.ty - npc.homeDoorTile.ty) <=
          ACTIVITY_SEARCH_RADIUS_TILES,
    );

    if (landmarks.length === 0) {
      return null;
    }

    const landmark = landmarks[Math.floor(rng() * landmarks.length)]!;

    for (let attempt = 0; attempt < 12; attempt += 1) {
      const ox = Math.floor(rng() * 5) - 2;
      const oy = Math.floor(rng() * 5) - 2;
      if (ox === 0 && oy === 0) {
        continue;
      }
      const tx = landmark.tx + ox;
      const ty = landmark.ty + oy;
      if (tx === npc.tileX && ty === npc.tileY) {
        continue;
      }
      if (
        world.getTile(tx, ty) === 'park' &&
        world.isWalkable(tx, ty) &&
        !world.isInteriorTile(tx, ty)
      ) {
        const facingDir = vectorToFacingDirection(landmark.tx - tx, landmark.ty - ty);
        return {
          dest: { tx, ty },
          pending: {
            arrivalActivity: 'plaza_social',
            facingDir,
            targetLabel: landmark.label ?? 'Praça',
            durationSec: 6 + rng() * 9,
          },
        };
      }
    }

    return null;
  }

  private pickStrollDestination(world: WorldMap, npc: InternalNpc): TileCoord | null {
    const rng = createPrng(
      hashCoords(
        this.seedHash ^ 0x2f1d,
        npc.homeDoorTile.tx * 31 + npc.decisionCounter,
        npc.homeDoorTile.ty * 17,
      ),
    );

    // 25% chance to stroll back toward their own house door
    if (rng() < 0.25 && (npc.tileX !== npc.homeDoorTile.tx || npc.tileY !== npc.homeDoorTile.ty)) {
      return { ...npc.homeDoorTile };
    }

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const ox = Math.floor((rng() * 2 - 1) * ROAM_RADIUS_TILES);
      const oy = Math.floor((rng() * 2 - 1) * ROAM_RADIUS_TILES);
      const tx = npc.homeDoorTile.tx + ox;
      const ty = npc.homeDoorTile.ty + oy;
      if (tx === npc.tileX && ty === npc.tileY) {
        continue;
      }
      const tileKind = world.getTile(tx, ty);
      if (
        (tileKind === 'sidewalk' || tileKind === 'park' || tileKind === 'grass') &&
        world.isWalkable(tx, ty) &&
        !world.isInteriorTile(tx, ty)
      ) {
        return { tx, ty };
      }
    }

    return null;
  }

  public getNpcById(npcId: string): { npc: NpcSnapshot; persona: NpcPersona } | null {
    const found = this.npcs.get(npcId);
    if (!found) {
      return null;
    }
    return { npc: this.toSnapshot(found), persona: found.persona };
  }

  public getVisibleNpcAtTile(tx: number, ty: number): NpcSnapshot | null {
    for (const npc of this.npcs.values()) {
      if (npc.activity === 'at_home') {
        continue;
      }
      if (npc.tileX === tx && npc.tileY === ty) {
        return this.toSnapshot(npc);
      }
    }
    return null;
  }

  public setTalking(npcId: string, talking: boolean, faceTarget?: TileCoord): void {
    const npc = this.npcs.get(npcId);
    if (!npc) {
      return;
    }
    if (talking) {
      npc.activity = 'talking';
      npc.path = [];
      npc.pendingDest = null;
      npc.seatFacing = undefined;
      npc.activityTarget = undefined;
      if (faceTarget) {
        const dx = faceTarget.tx - npc.tileX;
        const dy = faceTarget.ty - npc.tileY;
        if (Math.hypot(dx, dy) > 0.001) {
          npc.facingDir = vectorToFacingDirection(dx, dy);
        }
      }
    } else if (npc.activity === 'talking') {
      npc.activity = 'idle';
      npc.idleRemainingSec = 2.5;
    }
  }

  public getSnapshots(): NpcSnapshot[] {
    const list: NpcSnapshot[] = [];
    for (const npc of this.npcs.values()) {
      if (npc.activity !== 'at_home') {
        list.push(this.toSnapshot(npc));
      }
    }
    return list;
  }

  private toSnapshot(npc: InternalNpc): NpcSnapshot {
    return {
      id: npc.id,
      personaId: npc.persona.id,
      name: npc.persona.name,
      age: npc.persona.age,
      occupation: npc.persona.occupation,
      profile: npc.persona.profile,
      profileLabel: npc.persona.profileLabel,
      appearance: { ...npc.persona.appearance },
      homeBuildingId: npc.homeBuildingId,
      homeDoorTile: { ...npc.homeDoorTile },
      x: npc.x,
      y: npc.y,
      tileX: npc.tileX,
      tileY: npc.tileY,
      facingDir: npc.facingDir,
      activity: npc.activity,
      isMoving: npc.activity === 'walking' && npc.path.length > 0,
      ...(npc.seatFacing ? { seatFacing: npc.seatFacing } : {}),
      ...(npc.activityTarget ? { activityTarget: npc.activityTarget } : {}),
    };
  }
}
