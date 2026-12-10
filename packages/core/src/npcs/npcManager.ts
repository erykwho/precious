import { findPath } from '../pathfinding/astar.js';
import { createPrng, hashCoords, hashSeed } from '../rng/prng.js';
import { FacingDirection, vectorToFacingDirection } from '../vision/visibility.js';
import { WorldMap } from '../world/chunkGenerator.js';
import { BuildingFootprint, TileCoord } from '../world/types.js';
import { NpcAppearance, NpcPersona, NpcProfile, getPersonaByIndex } from './personas.js';

/** Calm, realistic strolling speed (tiles per real second at 1x) */
export const NPC_WALK_TILES_PER_REAL_SECOND = 1.05;

const MAX_ACTIVE_NPCS = 18;
const ROAM_RADIUS_TILES = 14;

export type NpcActivity = 'walking' | 'idle' | 'at_home' | 'talking';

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
}

interface InternalNpc {
  id: string;
  persona: NpcPersona;
  homeBuildingId: string;
  homeDoorTile: TileCoord;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  facingDir: FacingDirection;
  activity: NpcActivity;
  path: TileCoord[];
  idleRemainingSec: number;
  decisionCounter: number;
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

        this.npcs.set(npcId, {
          id: npcId,
          persona,
          homeBuildingId: house.id,
          homeDoorTile: { ...house.doorTile },
          x: startX,
          y: startY,
          tileX: startX,
          tileY: startY,
          facingDir: 'SE',
          activity: isNight ? 'at_home' : 'idle',
          path: [],
          idleRemainingSec: 1.5 + rng() * 5,
          decisionCounter: 1,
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

  public step(world: WorldMap, effectiveDt: number, hour: number): void {
    const isNight = hour >= 22 || hour < 6.5;

    for (const npc of this.npcs.values()) {
      if (npc.activity === 'talking') {
        continue;
      }

      if (npc.activity === 'at_home') {
        if (!isNight) {
          // Morning: step out of home and start daytime stroll
          npc.x = npc.homeDoorTile.tx;
          npc.y = npc.homeDoorTile.ty;
          npc.tileX = npc.homeDoorTile.tx;
          npc.tileY = npc.homeDoorTile.ty;
          npc.activity = 'idle';
          npc.idleRemainingSec = 2;
        }
        continue;
      }

      if (npc.path.length > 0) {
        this.advanceNpcMovement(npc, effectiveDt);
        if (npc.path.length === 0) {
          if (
            isNight &&
            npc.tileX === npc.homeDoorTile.tx &&
            npc.tileY === npc.homeDoorTile.ty
          ) {
            npc.activity = 'at_home';
          } else {
            npc.activity = 'idle';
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

      if (isNight) {
        if (npc.tileX === npc.homeDoorTile.tx && npc.tileY === npc.homeDoorTile.ty) {
          npc.activity = 'at_home';
        } else {
          const pathHome = findPath(
            (fx, fy, nx, ny) => world.canStepBetween(fx, fy, nx, ny),
            { tx: npc.tileX, ty: npc.tileY },
            npc.homeDoorTile,
          );
          if (pathHome.length > 0) {
            npc.path = pathHome;
            npc.activity = 'walking';
          } else {
            npc.idleRemainingSec = 4;
          }
        }
        continue;
      }

      // Daytime: pick a nearby sidewalk/park tile to stroll to slowly
      const dest = this.pickStrollDestination(world, npc);
      if (dest) {
        const path = findPath(
          (fx, fy, nx, ny) => world.canStepBetween(fx, fy, nx, ny),
          { tx: npc.tileX, ty: npc.tileY },
          dest,
        );
        if (path.length > 0) {
          npc.path = path;
          npc.activity = 'walking';
          continue;
        }
      }
      npc.idleRemainingSec = 4;
    }
  }

  private advanceNpcMovement(npc: InternalNpc, effectiveDt: number): void {
    let remaining = effectiveDt * NPC_WALK_TILES_PER_REAL_SECOND;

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
    };
  }
}
