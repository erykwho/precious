import { numericCoordKey } from '../pathfinding/minHeap.js';
import { hashCoords, hashSeed } from '../rng/prng.js';
import { WorldMap } from '../world/chunkGenerator.js';
import { CardinalFacing, isDrivableRoadTile } from '../world/types.js';

export type SocialVenueKind = 'park' | 'cafe' | 'workplace' | 'civic' | 'home' | 'sidewalk_plaza';
export type NpcRelationshipBond = 'family' | 'coworker' | 'friend' | null;

export interface SocialGroupSlot {
  x: number;
  y: number;
  seated: boolean;
  seatFacing?: CardinalFacing;
}

export interface SocialConversationGroup {
  id: string;
  anchorX: number;
  anchorY: number;
  buildingId: string | null;
  venueKind: SocialVenueKind;
  memberIds: string[];
  slots: SocialGroupSlot[];
  activeSpeakerIndex: number;
  speakerTurnTimerSec: number;
  groupRemainingSec: number;
  targetLabel: string;
  memberTimers: Record<string, number>;
}

/**
 * Pure order-independent symmetric relationship resolver between two census NPCs.
 * Zero Math.random(); strictly deterministic for any (a, b) or (b, a) ordering.
 */
export function areNpcsFriends(
  seedHash: number,
  idA: string,
  idB: string,
  homeA: string,
  homeB: string,
  workA?: string,
  workB?: string,
): NpcRelationshipBond {
  if (idA === idB) {
    return null;
  }
  if (homeA === homeB) {
    return 'family';
  }
  if (workA && workB && workA === workB) {
    return 'coworker';
  }
  const first = idA < idB ? idA : idB;
  const second = idA < idB ? idB : idA;
  const h = hashSeed(`${seedHash}:bond:${first}:${second}`);
  return h % 100 < 22 ? 'friend' : null;
}

/**
 * Returns true iff `(tx, ty)` is safe for an outdoor 2-4 NPC social conversation group:
 * - Never on a road/bridge, never inside a building, never on a building `doorTile`
 * - Never within Chebyshev <= 2 of any canonical `CrosswalkZone.curbTiles`
 * - Either a walkable `'park'` tile OR a wide `'sidewalk'` tile whose entire 3x3 neighborhood
 *   is walkable non-road non-interior terrain.
 */
export function isSafeOutdoorSocialAnchor(
  world: WorldMap,
  tx: number,
  ty: number,
  crosswalkCurbKeys: ReadonlySet<number>,
  buildingDoorKeys: ReadonlySet<number>,
): boolean {
  const tile = world.getTile(tx, ty);
  if (tile !== 'park' && tile !== 'sidewalk') {
    return false;
  }
  if (!world.isWalkable(tx, ty) || world.isInteriorTile(tx, ty)) {
    return false;
  }
  if (buildingDoorKeys.has(numericCoordKey(tx, ty))) {
    return false;
  }

  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      if (crosswalkCurbKeys.has(numericCoordKey(tx + dx, ty + dy))) {
        return false;
      }
    }
  }

  if (tile === 'park') {
    // Require at least 2 walkable non-road non-door neighbors for group formation
    let openNeighbors = 0;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx === 0 && dy === 0) continue;
        const nx = tx + dx;
        const ny = ty + dy;
        const nt = world.getTile(nx, ny);
        if (
          !isDrivableRoadTile(nt) &&
          !world.isInteriorTile(nx, ny) &&
          world.isWalkable(nx, ny) &&
          !buildingDoorKeys.has(numericCoordKey(nx, ny))
        ) {
          openNeighbors += 1;
        }
      }
    }
    return openNeighbors >= 2;
  }

  // Sidewalk plaza: require ZERO road tiles anywhere in 3x3 neighborhood (strictly inner sidewalk, off curb!)
  // and at least 2 walkable non-road non-interior non-door neighbors for clean 2-3 NPC circle spacing.
  let openSidewalkNeighbors = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const nx = tx + dx;
      const ny = ty + dy;
      const nt = world.getTile(nx, ny);
      if (isDrivableRoadTile(nt)) {
        return false;
      }
      if (dx === 0 && dy === 0) continue;
      if (
        !world.isInteriorTile(nx, ny) &&
        world.isWalkable(nx, ny) &&
        !buildingDoorKeys.has(numericCoordKey(nx, ny))
      ) {
        openSidewalkNeighbors += 1;
      }
    }
  }
  return openSidewalkNeighbors >= 2;
}

/**
 * Computes 2-4 deterministic walkable positions around `(anchorX, anchorY)` with chord
 * spacing >= 0.88 tiles (> NPC_HARD_SEP_MIN_DIST = 0.56) strictly staying off roads and
 * preserving indoor/outdoor space consistency.
 */
export function buildSocialCircleSlots(
  world: WorldMap,
  anchorX: number,
  anchorY: number,
  count: number,
  buildingId: string | null,
  crosswalkCurbKeys: ReadonlySet<number>,
  buildingDoorKeys?: ReadonlySet<number>,
  seedOffset = 0,
): SocialGroupSlot[] {
  const targetCount = Math.max(2, Math.min(4, Math.floor(count)));
  const radius = targetCount === 2 ? 0.54 : targetCount === 3 ? 0.68 : 0.78;
  const baseAngle = ((seedOffset % 8) * Math.PI) / 4;
  const slots: SocialGroupSlot[] = [];

  const isValidSlot = (sx: number, sy: number): boolean => {
    const tx = Math.round(sx);
    const ty = Math.round(sy);
    if (!world.isWalkable(tx, ty)) {
      return false;
    }
    const tile = world.getTile(tx, ty);
    if (isDrivableRoadTile(tile)) {
      return false;
    }
    if (buildingId !== null) {
      if (!world.isInteriorTile(tx, ty) || world.getBuildingAt(tx, ty)?.id !== buildingId) {
        return false;
      }
    } else {
      if (world.isInteriorTile(tx, ty)) {
        return false;
      }
      if (buildingDoorKeys?.has(numericCoordKey(tx, ty))) {
        return false;
      }
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (isDrivableRoadTile(world.getTile(tx + dx, ty + dy))) {
            return false;
          }
        }
      }
      if (crosswalkCurbKeys.has(numericCoordKey(tx, ty))) {
        return false;
      }
    }
    for (const prev of slots) {
      if (Math.hypot(prev.x - sx, prev.y - sy) < 0.86) {
        return false;
      }
    }
    return true;
  };

  for (let i = 0; i < targetCount; i += 1) {
    const angle = baseAngle + (i * Math.PI * 2) / targetCount;
    const sx = anchorX + Math.cos(angle) * radius;
    const sy = anchorY + Math.sin(angle) * radius;
    if (isValidSlot(sx, sy)) {
      slots.push({ x: sx, y: sy, seated: false });
    }
  }

  // Fallback cardinal ring if diagonal offsets hit an obstacle
  if (slots.length < 2) {
    slots.length = 0;
    const offsets: ReadonlyArray<readonly [number, number]> = [
      [-0.52, 0],
      [0.52, 0],
      [0, -0.52],
      [0, 0.52],
      [-0.95, 0],
      [0.95, 0],
      [0, -0.95],
      [0, 0.95],
    ];
    for (const [ox, oy] of offsets) {
      if (slots.length >= targetCount) break;
      const sx = anchorX + ox;
      const sy = anchorY + oy;
      if (isValidSlot(sx, sy)) {
        slots.push({ x: sx, y: sy, seated: false });
      }
    }
  }

  return slots;
}

/**
 * Deterministically searches around `(centerTx, centerTy)` for a verified safe outdoor
 * social anchor (preferring `'park'` tiles such as Praça Aurora, Mirante do Porto,
 * Parque da Serra, then wide road-free sidewalk plazas).
 */
export function findNearestSafeSocialAnchor(
  world: WorldMap,
  centerTx: number,
  centerTy: number,
  crosswalkCurbKeys: ReadonlySet<number>,
  buildingDoorKeys: ReadonlySet<number>,
  maxRadius = 16,
  seedHash = 0,
): { tx: number; ty: number; venueKind: SocialVenueKind } | null {
  interface AnchorCandidate {
    tx: number;
    ty: number;
    distSq: number;
  }
  const best: { park: AnchorCandidate | null; sidewalk: AnchorCandidate | null } = {
    park: null,
    sidewalk: null,
  };

  for (let r = 1; r <= maxRadius; r += 1) {
    for (let oy = -r; oy <= r; oy += 1) {
      for (let ox = -r; ox <= r; ox += 1) {
        if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) {
          continue;
        }
        const tx = centerTx + ox;
        const ty = centerTy + oy;
        if (!isSafeOutdoorSocialAnchor(world, tx, ty, crosswalkCurbKeys, buildingDoorKeys)) {
          continue;
        }
        const distSq = ox * ox + oy * oy;
        const tile = world.getTile(tx, ty);
        if (tile === 'park') {
          if (
            best.park === null ||
            distSq < best.park.distSq ||
            (distSq === best.park.distSq &&
              hashCoords(seedHash ^ 0x41d2, tx, ty) <
                hashCoords(seedHash ^ 0x41d2, best.park.tx, best.park.ty))
          ) {
            best.park = { tx, ty, distSq };
          }
        } else if (
          best.sidewalk === null ||
          distSq < best.sidewalk.distSq ||
          (distSq === best.sidewalk.distSq &&
            hashCoords(seedHash ^ 0x41d2, tx, ty) <
              hashCoords(seedHash ^ 0x41d2, best.sidewalk.tx, best.sidewalk.ty))
        ) {
          best.sidewalk = { tx, ty, distSq };
        }
      }
    }
    if (best.park !== null && best.park.distSq <= 144) {
      break;
    }
  }

  if (best.park !== null) {
    return { tx: best.park.tx, ty: best.park.ty, venueKind: 'park' };
  }
  if (best.sidewalk !== null) {
    return { tx: best.sidewalk.tx, ty: best.sidewalk.ty, venueKind: 'sidewalk_plaza' };
  }
  return null;
}
