import type { GaitState, LocomotionState } from '../entities/types.js';
import { findPath, smoothPath } from '../pathfinding/astar.js';
import { resolvePersonWorldCollision } from '../physics/collision.js';
import {
  NPC_ACCEL,
  NPC_DECEL,
  NPC_MAX_TURN_RATE,
  clampLookAngle,
  computeWaypointDesiredVelocity,
  createLocomotionState,
  facingDirectionToAngle,
  stepPersonLocomotion,
  wrapAngle,
} from '../physics/locomotion.js';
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

export interface NpcAvoidanceContext {
  playerX: number;
  playerY: number;
  playerInCar: boolean;
  carX: number;
  carY: number;
  carVx: number;
  carVy: number;
  carSpeed: number;
}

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
  facingX: number;
  facingY: number;
  facingDir: FacingDirection;
  // M1 Multi-DOF locomotion fields
  vx: number;
  vy: number;
  speed: number;
  facingAngle: number;
  angularVelocity: number;
  lookAngle: number;
  gait: GaitState;
  stridePhase: number;
  bodyLean: number;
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
  locomotion: LocomotionState;
  activity: NpcActivity;
  path: TileCoord[];
  idleRemainingSec: number;
  stuckTimerSec: number;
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
          locomotion: createLocomotionState(facingDirectionToAngle('SE')),
          activity: isNight ? 'at_home' : 'idle',
          path: [],
          idleRemainingSec: 1.5 + rng() * 5,
          stuckTimerSec: 0,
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
    avoidance?: NpcAvoidanceContext,
  ): void {
    const isNight = hour >= 22 || hour < 6.5;
    const weatherKind = weather?.kind ?? 'clear';
    const isRain = weatherKind === 'rain';
    const isStorm = weatherKind === 'storm';
    const shouldShelter = isNight || isRain || isStorm;

    // Pre-snapshot outdoor NPC positions for deterministic order-independent separation
    const outdoorPositions: Array<{ id: string; x: number; y: number }> = [];
    for (const n of this.npcs.values()) {
      if (n.activity !== 'at_home') {
        outdoorPositions.push({ id: n.id, x: n.x, y: n.y });
      }
    }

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
          npc.locomotion = createLocomotionState(facingDirectionToAngle('SE'));
          npc.facingDir = 'SE';
          npc.activity = 'idle';
          npc.idleRemainingSec = 2;
          npc.stuckTimerSec = 0;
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
            npc.locomotion = createLocomotionState(npc.locomotion.facingAngle);
            npc.activity = 'at_home';
            continue;
          }
          const pathHome = this.computeSmoothNpcPath(
            world,
            npc,
            npc.homeDoorTile,
            HOME_PATH_MAX_EXPANDED,
          );
          if (pathHome.length > 0) {
            npc.path = pathHome;
            npc.stuckTimerSec = 0;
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
        this.advanceNpcMovement(world, npc, effectiveDt, speedMultiplier, outdoorPositions, avoidance);
        if (npc.path.length === 0) {
          npc.stuckTimerSec = 0;
          if (
            shouldShelter &&
            npc.tileX === npc.homeDoorTile.tx &&
            npc.tileY === npc.homeDoorTile.ty
          ) {
            npc.activity = 'at_home';
            npc.locomotion = createLocomotionState(npc.locomotion.facingAngle);
            npc.pendingDest = null;
            npc.seatFacing = undefined;
            npc.activityTarget = undefined;
          } else if (npc.pendingDest && !npc.pendingDest.goingHome) {
            const dest = npc.pendingDest;
            npc.activity = dest.arrivalActivity;
            if (dest.facingDir) {
              npc.facingDir = dest.facingDir;
              const angle = facingDirectionToAngle(dest.facingDir);
              npc.locomotion.facingAngle = angle;
              npc.locomotion.lookAngle = angle;
            }
            if (dest.arrivalActivity === 'sitting') {
              npc.locomotion.gait = 'seated';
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

      // Stationary outdoor NPC: still apply smooth deceleration, car evasion, and seated/look pose
      this.stepStationaryNpc(world, npc, effectiveDt, avoidance);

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
          npc.locomotion = createLocomotionState(npc.locomotion.facingAngle);
          npc.pendingDest = null;
        } else {
          const pathHome = this.computeSmoothNpcPath(
            world,
            npc,
            npc.homeDoorTile,
            HOME_PATH_MAX_EXPANDED,
          );
          if (pathHome.length > 0) {
            npc.path = pathHome;
            npc.stuckTimerSec = 0;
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
            npc.locomotion = createLocomotionState(npc.locomotion.facingAngle);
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
        const path = this.computeSmoothNpcPath(
          world,
          npc,
          pick.dest,
          ACTIVITY_PATH_MAX_EXPANDED,
        );
        if (path.length > 0) {
          npc.path = path;
          npc.stuckTimerSec = 0;
          npc.pendingDest = pick.pending;
          npc.activity = 'walking';
          continue;
        }
      }

      // Fallback or 32% choice: neighborhood stroll
      const dest = this.pickStrollDestination(world, npc);
      if (dest) {
        const path = this.computeSmoothNpcPath(world, npc, dest);
        if (path.length > 0) {
          npc.path = path;
          npc.stuckTimerSec = 0;
          npc.pendingDest = null;
          npc.activity = 'walking';
          continue;
        }
      }
      npc.idleRemainingSec = 4;
    }
  }

  private computeSmoothNpcPath(
    world: WorldMap,
    npc: InternalNpc,
    dest: TileCoord,
    maxExpanded?: number,
  ): TileCoord[] {
    const canStep = (fx: number, fy: number, nx: number, ny: number) =>
      world.canStepBetween(fx, fy, nx, ny);
    const isWalkable = (tx: number, ty: number) => world.isWalkable(tx, ty);
    const raw = findPath(canStep, { tx: npc.tileX, ty: npc.tileY }, dest, maxExpanded);
    if (raw.length === 0) {
      return [];
    }
    return smoothPath(canStep, isWalkable, npc.x, npc.y, raw, dest);
  }

  private computeLocalAvoidance(
    npc: InternalNpc,
    outdoorPositions: ReadonlyArray<{ id: string; x: number; y: number }>,
    avoidance: NpcAvoidanceContext | undefined,
    isWalking: boolean,
  ): { avoidVx: number; avoidVy: number; isEvadingCar: boolean; lookTargetAngle?: number } {
    let avoidVx = 0;
    let avoidVy = 0;
    let isEvadingCar = false;
    let lookTargetAngle: number | undefined;

    // Fade out pedestrian separation near final destination so NPCs settle cleanly on benches/doors
    let sepScale = isWalking ? 1 : 0;
    if (isWalking && npc.path.length === 1) {
      const finalWp = npc.path[0]!;
      const distFinal = Math.hypot(finalWp.tx - npc.x, finalWp.ty - npc.y);
      if (distFinal < 0.8) {
        sepScale = 0;
      }
    }

    // 1. NPC-NPC Separation
    if (sepScale > 0) {
      const sepRadius = 0.9;
      for (const other of outdoorPositions) {
        if (other.id === npc.id) {
          continue;
        }
        const dx = npc.x - other.x;
        const dy = npc.y - other.y;
        const dist = Math.hypot(dx, dy);
        if (dist < sepRadius) {
          if (dist > 1e-4) {
            const weight = ((sepRadius - dist) / sepRadius) * 1.4 * sepScale;
            avoidVx += (dx / dist) * weight;
            avoidVy += (dy / dist) * weight;
          } else {
            const sign = npc.id < other.id ? 1 : -1;
            avoidVx += sign * 0.9 * sepScale;
          }
        }
      }
    }

    if (avoidance) {
      // 2. NPC-Player Yielding & Head Look
      const pDx = npc.x - avoidance.playerX;
      const pDy = npc.y - avoidance.playerY;
      const pDist = Math.hypot(pDx, pDy);
      if (pDist < 3.5 && pDist > 1e-3) {
        lookTargetAngle = Math.atan2(avoidance.playerY - npc.y, avoidance.playerX - npc.x);
      }
      if (sepScale > 0 && !avoidance.playerInCar && pDist < 0.85) {
        if (pDist > 1e-4) {
          const weight = ((0.85 - pDist) / 0.85) * 1.15 * sepScale;
          avoidVx += (pDx / pDist) * weight;
          avoidVy += (pDy / pDist) * weight;
        } else {
          avoidVx += 0.8 * sepScale;
        }
      }

      // 3. NPC-Car Projected Trajectory Evasion
      const carAbsSpeed = Math.abs(avoidance.carSpeed);
      const cVelLen = Math.hypot(avoidance.carVx, avoidance.carVy);
      if (carAbsSpeed > 0.5 && cVelLen > 0.1) {
        const cUx = avoidance.carVx / cVelLen;
        const cUy = avoidance.carVy / cVelLen;
        const lookahead = Math.min(4.5, carAbsSpeed * 1.2);
        const relX = npc.x - avoidance.carX;
        const relY = npc.y - avoidance.carY;
        const distToCar = Math.hypot(relX, relY);

        if (distToCar < 4.5) {
          const proj = Math.max(0, Math.min(lookahead, relX * cUx + relY * cUy));
          const closestX = avoidance.carX + cUx * proj;
          const closestY = avoidance.carY + cUy * proj;
          const offX = npc.x - closestX;
          const offY = npc.y - closestY;
          const distToSeg = Math.hypot(offX, offY);

          const canDisplace =
            isWalking ||
            npc.activity === 'idle' ||
            distToCar < 1.2;

          if (distToSeg < 1.6 && canDisplace) {
            // Lateral normal pointing away from car centerline
            const cross = cUx * relY - cUy * relX;
            const sideSign = cross >= 0 ? 1 : -1;
            const latX = -cUy * sideSign;
            const latY = cUx * sideSign;
            const awayLen = distToCar > 1e-4 ? distToCar : 1;
            const awayX = relX / awayLen;
            const awayY = relY / awayLen;

            avoidVx = latX * 3.1 + awayX * 0.7;
            avoidVy = latY * 3.1 + awayY * 0.7;
            isEvadingCar = true;
            lookTargetAngle = Math.atan2(avoidance.carY - npc.y, avoidance.carX - npc.x);
          }
        }
      }
    }

    return { avoidVx, avoidVy, isEvadingCar, lookTargetAngle };
  }

  private stepStationaryNpc(
    world: WorldMap,
    npc: InternalNpc,
    effectiveDt: number,
    avoidance: NpcAvoidanceContext | undefined,
  ): void {
    const { avoidVx, avoidVy, isEvadingCar, lookTargetAngle } = this.computeLocalAvoidance(
      npc,
      [],
      avoidance,
      false,
    );

    const isSeated = npc.activity === 'sitting' && !isEvadingCar;
    const desiredFacingAngle =
      isSeated && npc.seatFacing
        ? facingDirectionToAngle(cardinalToFacingDirection(npc.seatFacing))
        : npc.locomotion.facingAngle;

    const desiredVx = isEvadingCar ? avoidVx : 0;
    const desiredVy = isEvadingCar ? avoidVy : 0;

    // Fast path when completely settled and not evading
    const targetLook =
      lookTargetAngle !== undefined
        ? clampLookAngle(npc.locomotion.facingAngle, lookTargetAngle)
        : npc.locomotion.facingAngle;
    const lookSettled = Math.abs(wrapAngle(targetLook - npc.locomotion.lookAngle)) < 0.01;
    const facingSettled = Math.abs(wrapAngle(desiredFacingAngle - npc.locomotion.facingAngle)) < 0.01;

    if (
      !isEvadingCar &&
      npc.locomotion.speed === 0 &&
      Math.abs(npc.locomotion.angularVelocity) < 0.01 &&
      Math.abs(npc.locomotion.bodyLean) < 0.005 &&
      npc.locomotion.stridePhase === 0 &&
      lookSettled &&
      facingSettled &&
      npc.locomotion.gait === (isSeated ? 'seated' : 'idle')
    ) {
      return;
    }

    const res = stepPersonLocomotion(
      {
        x: npc.x,
        y: npc.y,
        state: npc.locomotion,
        desiredVx,
        desiredVy,
        accel: isEvadingCar ? 14 : NPC_ACCEL,
        decel: NPC_DECEL,
        maxTurnRate: NPC_MAX_TURN_RATE,
        maxSubstep: 0.125,
        isSeated,
        desiredFacingAngle,
        lookTargetAngle,
        resolveCollision: (nx, ny, vx, vy) => resolvePersonWorldCollision(world, nx, ny, vx, vy),
      },
      effectiveDt,
    );

    npc.x = res.x;
    npc.y = res.y;
    npc.tileX = Math.round(npc.x);
    npc.tileY = Math.round(npc.y);
    npc.locomotion = res.state;
    npc.facingDir = vectorToFacingDirection(
      Math.cos(res.state.facingAngle),
      Math.sin(res.state.facingAngle),
    );
  }

  private advanceNpcMovement(
    world: WorldMap,
    npc: InternalNpc,
    effectiveDt: number,
    speedMultiplier: number,
    outdoorPositions: ReadonlyArray<{ id: string; x: number; y: number }>,
    avoidance: NpcAvoidanceContext | undefined,
  ): void {
    const baseSpeed = NPC_WALK_TILES_PER_REAL_SECOND * speedMultiplier;
    const { avoidVx, avoidVy, isEvadingCar, lookTargetAngle } = this.computeLocalAvoidance(
      npc,
      outdoorPositions,
      avoidance,
      true,
    );

    const maxSpeed = isEvadingCar ? 3.3 : baseSpeed;

    const res = stepPersonLocomotion(
      {
        x: npc.x,
        y: npc.y,
        state: npc.locomotion,
        desiredVx: isEvadingCar ? avoidVx : 0,
        desiredVy: isEvadingCar ? avoidVy : 0,
        accel: isEvadingCar ? 14 : NPC_ACCEL,
        decel: NPC_DECEL,
        maxTurnRate: NPC_MAX_TURN_RATE,
        maxSubstep: isEvadingCar ? 0.05 : 0.125,
        lookTargetAngle,
        getDesiredVelocity: isEvadingCar
          ? undefined
          : (cx, cy, cSpeed, h) => {
              const wp = computeWaypointDesiredVelocity(
                cx,
                cy,
                npc.path,
                baseSpeed,
                NPC_DECEL,
                cSpeed,
                h,
              );
              let dvx = wp.desiredVx + avoidVx;
              let dvy = wp.desiredVy + avoidVy;
              const len = Math.hypot(dvx, dvy);
              if (len > maxSpeed && len > 1e-6) {
                dvx = (dvx / len) * maxSpeed;
                dvy = (dvy / len) * maxSpeed;
              }
              return { desiredVx: dvx, desiredVy: dvy, arrivalTarget: wp.arrivalTarget };
            },
        resolveCollision: (nx, ny, vx, vy) => resolvePersonWorldCollision(world, nx, ny, vx, vy),
      },
      effectiveDt,
    );

    npc.x = res.x;
    npc.y = res.y;
    npc.tileX = Math.round(npc.x);
    npc.tileY = Math.round(npc.y);
    npc.locomotion = res.state;
    npc.facingDir = vectorToFacingDirection(
      Math.cos(res.state.facingAngle),
      Math.sin(res.state.facingAngle),
    );

    if (res.arrived && npc.path.length > 0) {
      npc.path.shift();
      npc.stuckTimerSec = 0;
      return;
    }

    // Stuck recovery if avoidance pushed NPC behind a corner
    if (npc.path.length > 0 && !isEvadingCar) {
      if (res.distanceTraveled < 0.02 * effectiveDt) {
        npc.stuckTimerSec += effectiveDt;
        if (npc.stuckTimerSec > 1.5) {
          const finalGoal = npc.path[npc.path.length - 1]!;
          const replanned = this.computeSmoothNpcPath(
            world,
            npc,
            finalGoal,
            npc.pendingDest?.goingHome ? HOME_PATH_MAX_EXPANDED : ACTIVITY_PATH_MAX_EXPANDED,
          );
          npc.path = replanned;
          npc.stuckTimerSec = 0;
        }
      } else {
        npc.stuckTimerSec = 0;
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
      npc.locomotion.vx = 0;
      npc.locomotion.vy = 0;
      npc.locomotion.speed = 0;
      npc.locomotion.angularVelocity = 0;
      npc.locomotion.gait = 'idle';
      npc.locomotion.bodyLean = 0;
      if (faceTarget) {
        const dx = faceTarget.tx - npc.x;
        const dy = faceTarget.ty - npc.y;
        if (Math.hypot(dx, dy) > 0.001) {
          const angle = Math.atan2(dy, dx);
          npc.locomotion.facingAngle = angle;
          npc.locomotion.lookAngle = angle;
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
    const loc = npc.locomotion;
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
      facingX: Math.cos(loc.facingAngle),
      facingY: Math.sin(loc.facingAngle),
      facingDir: npc.facingDir,
      vx: loc.vx,
      vy: loc.vy,
      speed: loc.speed,
      facingAngle: loc.facingAngle,
      angularVelocity: loc.angularVelocity,
      lookAngle: loc.lookAngle,
      gait: loc.gait,
      stridePhase: loc.stridePhase,
      bodyLean: loc.bodyLean,
      activity: npc.activity,
      isMoving: loc.speed > 0.1 || (npc.activity === 'walking' && npc.path.length > 0),
      ...(npc.seatFacing ? { seatFacing: npc.seatFacing } : {}),
      ...(npc.activityTarget ? { activityTarget: npc.activityTarget } : {}),
    };
  }
}
