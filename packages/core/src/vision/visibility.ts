import { EdgeKind, TileCoord, isEdgeBlockingVision, tileKey } from '../world/types.js';

export type FacingDirection = 'NE' | 'SE' | 'SW' | 'NW';

export const VISION_RADIUS_INDOOR = 8;
export const VISION_RADIUS_OUTDOOR = 11;
export const VISION_NEAR_RADIUS = 1.65;
/** Half-angle of directional cone (~60 deg each side = 120 deg total cone, Project Zomboid style). */
export const VISION_CONE_HALF_ANGLE_RAD = (60 * Math.PI) / 180;

export function vectorToFacingDirection(dx: number, dy: number): FacingDirection {
  // In isometric projection: +x goes down-right (SE), +y goes down-left (SW), -x goes up-left (NW), -y goes up-right (NE)
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'SE' : 'NW';
  }
  return dy >= 0 ? 'SW' : 'NE';
}

export interface VisibilityQuery {
  origin: TileCoord;
  facingX: number;
  facingY: number;
  radius: number;
  nearRadius?: number;
  halfAngleRad?: number;
  getEdgeBetween: (fromTx: number, fromTy: number, toTx: number, toTy: number) => EdgeKind;
}

/**
 * Checks line-of-sight from origin to target tile using DDA grid-edge traversal.
 * Walls and closed doors block vision; windows allow vision when reasonably close.
 */
function hasLineOfSight(
  origin: TileCoord,
  target: TileCoord,
  getEdgeBetween: (fromTx: number, fromTy: number, toTx: number, toTy: number) => EdgeKind,
): boolean {
  if (origin.tx === target.tx && origin.ty === target.ty) {
    return true;
  }

  const dx = target.tx - origin.tx;
  const dy = target.ty - origin.ty;
  const steps = Math.max(Math.abs(dx), Math.abs(dy)) * 3;
  const stepX = dx / steps;
  const stepY = dy / steps;

  let curTx = origin.tx;
  let curTy = origin.ty;

  for (let i = 1; i <= steps; i += 1) {
    const sampleX = origin.tx + 0.5 + stepX * i;
    const sampleY = origin.ty + 0.5 + stepY * i;
    const nextTx = Math.floor(sampleX);
    const nextTy = Math.floor(sampleY);

    if (nextTx === curTx && nextTy === curTy) {
      continue;
    }

    // Handle diagonal corner step by checking both orthogonal paths
    if (nextTx !== curTx && nextTy !== curTy) {
      const e1a = getEdgeBetween(curTx, curTy, nextTx, curTy);
      const e1b = getEdgeBetween(nextTx, curTy, nextTx, nextTy);
      const e2a = getEdgeBetween(curTx, curTy, curTx, nextTy);
      const e2b = getEdgeBetween(curTx, nextTy, nextTx, nextTy);

      const path1Blocked = isEdgeBlockingVision(e1a) || isEdgeBlockingVision(e1b);
      const path2Blocked = isEdgeBlockingVision(e2a) || isEdgeBlockingVision(e2b);
      if (path1Blocked && path2Blocked) {
        return false;
      }
    } else {
      const edge = getEdgeBetween(curTx, curTy, nextTx, nextTy);
      if (isEdgeBlockingVision(edge)) {
        return false;
      }
      if (edge === 'window') {
        const distFromOrigin = Math.hypot(curTx - origin.tx, curTy - origin.ty);
        if (distFromOrigin > 3.5) {
          return false;
        }
      }
    }

    curTx = nextTx;
    curTy = nextTy;

    if (curTx === target.tx && curTy === target.ty) {
      return true;
    }
  }

  return true;
}

/**
 * Computes Project Zomboid-style visible tiles:
 * - 360-degree near perception radius (awareness right next to the player)
 * - Directional vision cone along (facingX, facingY)
 * - Blocked by walls and closed doors via edge-aware raycasting
 */
export function computeVisibleTiles(query: VisibilityQuery): Set<string> {
  const {
    origin,
    facingX,
    facingY,
    radius,
    nearRadius = VISION_NEAR_RADIUS,
    halfAngleRad = VISION_CONE_HALF_ANGLE_RAD,
    getEdgeBetween,
  } = query;

  const visible = new Set<string>();
  visible.add(tileKey(origin.tx, origin.ty));

  const fLen = Math.hypot(facingX, facingY) || 1;
  const fx = facingX / fLen;
  const fy = facingY / fLen;
  const cosLimit = Math.cos(halfAngleRad);
  const rCeil = Math.ceil(radius);

  for (let dy = -rCeil; dy <= rCeil; dy += 1) {
    for (let dx = -rCeil; dx <= rCeil; dx += 1) {
      if (dx === 0 && dy === 0) {
        continue;
      }
      const dist = Math.hypot(dx, dy);
      if (dist > radius) {
        continue;
      }

      const inNearAura = dist <= nearRadius;
      let inCone = false;
      if (!inNearAura) {
        const dot = (dx / dist) * fx + (dy / dist) * fy;
        inCone = dot >= cosLimit;
      }

      if (!inNearAura && !inCone) {
        continue;
      }

      const tx = origin.tx + dx;
      const ty = origin.ty + dy;
      if (hasLineOfSight(origin, { tx, ty }, getEdgeBetween)) {
        visible.add(tileKey(tx, ty));
      }
    }
  }

  return visible;
}
