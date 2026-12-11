import type { CarState } from '../entities/types.js';
import { WorldMap } from '../world/chunkGenerator.js';
import { getFixedWorld, isInsideFixedWorld } from '../world/fixedWorld.js';
import {
  EdgeSide,
  WORLD_SIZE_TILES,
  edgeKey,
  isEdgeBlockingMovement,
  isInteriorFloorTile,
  tileKey,
} from '../world/types.js';

export const PERSON_COLLISION_RADIUS = 0.28;
export const DOOR_AUTO_OPEN_RADIUS = 0.45;
export const WORLD_PERSON_MIN_COORD = 0.3;
export const WORLD_PERSON_MAX_COORD = WORLD_SIZE_TILES - 0.7;

export const VEHICLE_COLLIDER_RADIUS = 0.38;
export const VEHICLE_AXLE_OFFSET = 0.34;
export const WORLD_VEHICLE_MIN_COORD = 0.5;
export const WORLD_VEHICLE_MAX_COORD = WORLD_SIZE_TILES - 1.5;

export interface PersonCollisionOptions {
  /** Circle radius in tiles (default PERSON_COLLISION_RADIUS = 0.28) */
  radius?: number;
  /** Called when player approaches a 'door_closed' edge within DOOR_AUTO_OPEN_RADIUS */
  onAutoOpenDoor?: (key: string, tx: number, ty: number, side: EdgeSide) => void;
}

export interface PersonCollisionResult {
  x: number;
  y: number;
  vx: number;
  vy: number;
  collided: boolean;
  normalX: number;
  normalY: number;
}

export interface VehicleCollisionResult {
  collided: boolean;
  impactSpeed: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function wrapAngleRad(rad: number): number {
  const twoPi = Math.PI * 2;
  const wrapped = ((((rad + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  return wrapped <= -Math.PI ? Math.PI : wrapped;
}

function pointToSegmentClosest(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { qx: number; qy: number; distSq: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  const t = abLenSq > 1e-10 ? clamp(((px - ax) * abx + (py - ay) * aby) / abLenSq, 0, 1) : 0;
  const qx = ax + abx * t;
  const qy = ay + aby * t;
  const dx = px - qx;
  const dy = py - qy;
  return { qx, qy, distSq: dx * dx + dy * dy };
}

/**
 * Resolves continuous circle-vs-world collision for a human actor (player or NPC),
 * sliding smoothly along non-walkable tiles, blocking edges, and world boundaries.
 * Optionally triggers proactive `door_closed` auto-opening for the player on foot.
 */
export function resolvePersonWorldCollision(
  world: WorldMap,
  startX: number,
  startY: number,
  startVx: number,
  startVy: number,
  options?: PersonCollisionOptions,
): PersonCollisionResult {
  const radius = options?.radius ?? PERSON_COLLISION_RADIUS;
  const radiusSq = radius * radius;
  const onAutoOpenDoor = options?.onAutoOpenDoor;

  let x = Number.isFinite(startX) ? startX : 6;
  let y = Number.isFinite(startY) ? startY : 9;
  let vx = Number.isFinite(startVx) ? startVx : 0;
  let vy = Number.isFinite(startVy) ? startVy : 0;
  let collided = false;
  let normalX = 0;
  let normalY = 0;

  // Step A: Proactive door_closed auto-opening before edge resolution
  if (onAutoOpenDoor) {
    const baseTx = Math.round(x);
    const baseTy = Math.round(y);
    const doorRadiusSq = DOOR_AUTO_OPEN_RADIUS * DOOR_AUTO_OPEN_RADIUS;
    for (let ty = baseTy - 1; ty <= baseTy + 1; ty += 1) {
      for (let tx = baseTx - 1; tx <= baseTx + 1; tx += 1) {
        if (!isInsideFixedWorld(tx, ty)) {
          continue;
        }
        const edges = world.getTileEdges(tx, ty);
        if (edges.north === 'door_closed') {
          const seg = pointToSegmentClosest(x, y, tx - 0.5, ty - 0.5, tx + 0.5, ty - 0.5);
          if (seg.distSq <= doorRadiusSq) {
            onAutoOpenDoor(edgeKey(tx, ty, 'north'), tx, ty, 'north');
          }
        }
        if (edges.west === 'door_closed') {
          const seg = pointToSegmentClosest(x, y, tx - 0.5, ty - 0.5, tx - 0.5, ty + 0.5);
          if (seg.distSq <= doorRadiusSq) {
            onAutoOpenDoor(edgeKey(tx, ty, 'west'), tx, ty, 'west');
          }
        }
      }
    }
  }

  for (let iter = 0; iter < 2; iter += 1) {
    let iterHit = false;

    // Step B: World bounds clamp
    if (x < WORLD_PERSON_MIN_COORD) {
      x = WORLD_PERSON_MIN_COORD;
      if (vx < 0) vx = 0;
      collided = true;
      iterHit = true;
      normalX += 1;
    } else if (x > WORLD_PERSON_MAX_COORD) {
      x = WORLD_PERSON_MAX_COORD;
      if (vx > 0) vx = 0;
      collided = true;
      iterHit = true;
      normalX -= 1;
    }

    if (y < WORLD_PERSON_MIN_COORD) {
      y = WORLD_PERSON_MIN_COORD;
      if (vy < 0) vy = 0;
      collided = true;
      iterHit = true;
      normalY += 1;
    } else if (y > WORLD_PERSON_MAX_COORD) {
      y = WORLD_PERSON_MAX_COORD;
      if (vy > 0) vy = 0;
      collided = true;
      iterHit = true;
      normalY -= 1;
    }

    const baseTx = Math.round(x);
    const baseTy = Math.round(y);

    // Step C: Circle vs Non-Walkable Tile AABBs (with distance pre-filter before chunk lookup)
    const reach = 0.5 + radius;
    for (let ny = baseTy - 1; ny <= baseTy + 1; ny += 1) {
      if (Math.abs(y - ny) >= reach) {
        continue;
      }
      for (let nx = baseTx - 1; nx <= baseTx + 1; nx += 1) {
        if (Math.abs(x - nx) >= reach) {
          continue;
        }
        if (world.isWalkable(nx, ny)) {
          continue;
        }
        const minX = nx - 0.5;
        const maxX = nx + 0.5;
        const minY = ny - 0.5;
        const maxY = ny + 0.5;
        const qx = clamp(x, minX, maxX);
        const qy = clamp(y, minY, maxY);
        const dx = x - qx;
        const dy = y - qy;
        const distSq = dx * dx + dy * dy;

        if (distSq < radiusSq) {
          let pushNx = 0;
          let pushNy = 0;
          let pen = 0;

          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            pushNx = dx / dist;
            pushNy = dy / dist;
            pen = radius - dist;
          } else {
            // Center inside AABB: push out along shallowest face
            const leftPen = x - minX;
            const rightPen = maxX - x;
            const topPen = y - minY;
            const botPen = maxY - y;
            const minPen = Math.min(leftPen, rightPen, topPen, botPen);
            if (minPen === leftPen) {
              pushNx = -1;
              pen = leftPen + radius;
            } else if (minPen === rightPen) {
              pushNx = 1;
              pen = rightPen + radius;
            } else if (minPen === topPen) {
              pushNy = -1;
              pen = topPen + radius;
            } else {
              pushNy = 1;
              pen = botPen + radius;
            }
          }

          x += pushNx * pen;
          y += pushNy * pen;

          const vn = vx * pushNx + vy * pushNy;
          if (vn < 0) {
            vx -= vn * pushNx;
            vy -= vn * pushNy;
          }

          collided = true;
          iterHit = true;
          normalX += pushNx;
          normalY += pushNy;
        }
      }
    }

    // Step D: Circle vs Blocking Tile Edges (only edges within radius of current position)
    for (let ny = baseTy; ny <= baseTy + 1; ny += 1) {
      const segY = ny - 0.5;
      if (Math.abs(y - segY) >= radius) {
        continue;
      }
      for (let nx = baseTx - 1; nx <= baseTx + 1; nx += 1) {
        if (Math.abs(x - nx) >= reach || !isInsideFixedWorld(nx, ny)) {
          continue;
        }
        const edges = world.getTileEdges(nx, ny);
        if (isEdgeBlockingMovement(edges.north)) {
          const seg = pointToSegmentClosest(x, y, nx - 0.5, segY, nx + 0.5, segY);
          if (seg.distSq < radiusSq) {
            let pushNx = 0;
            let pushNy = 0;
            let pen = 0;
            if (seg.distSq > 1e-8) {
              const dist = Math.sqrt(seg.distSq);
              pushNx = (x - seg.qx) / dist;
              pushNy = (y - seg.qy) / dist;
              pen = radius - dist;
            } else {
              pushNy = startY >= segY ? 1 : -1;
              pen = radius;
            }
            x += pushNx * pen;
            y += pushNy * pen;
            const vn = vx * pushNx + vy * pushNy;
            if (vn < 0) {
              vx -= vn * pushNx;
              vy -= vn * pushNy;
            }
            collided = true;
            iterHit = true;
            normalX += pushNx;
            normalY += pushNy;
          }
        }
      }
    }

    for (let nx = baseTx; nx <= baseTx + 1; nx += 1) {
      const segX = nx - 0.5;
      if (Math.abs(x - segX) >= radius) {
        continue;
      }
      for (let ny = baseTy - 1; ny <= baseTy + 1; ny += 1) {
        if (Math.abs(y - ny) >= reach || !isInsideFixedWorld(nx, ny)) {
          continue;
        }
        const edges = world.getTileEdges(nx, ny);
        if (isEdgeBlockingMovement(edges.west)) {
          const seg = pointToSegmentClosest(x, y, segX, ny - 0.5, segX, ny + 0.5);
          if (seg.distSq < radiusSq) {
            let pushNx = 0;
            let pushNy = 0;
            let pen = 0;
            if (seg.distSq > 1e-8) {
              const dist = Math.sqrt(seg.distSq);
              pushNx = (x - seg.qx) / dist;
              pushNy = (y - seg.qy) / dist;
              pen = radius - dist;
            } else {
              pushNx = startX >= segX ? 1 : -1;
              pen = radius;
            }
            x += pushNx * pen;
            y += pushNy * pen;
            const vn = vx * pushNx + vy * pushNy;
            if (vn < 0) {
              vx -= vn * pushNx;
              vy -= vn * pushNy;
            }
            collided = true;
            iterHit = true;
            normalX += pushNx;
            normalY += pushNy;
          }
        }
      }
    }

    if (!iterHit) {
      break;
    }
  }

  // Final bounds clamp guarantee
  x = clamp(x, WORLD_PERSON_MIN_COORD, WORLD_PERSON_MAX_COORD);
  y = clamp(y, WORLD_PERSON_MIN_COORD, WORLD_PERSON_MAX_COORD);

  const nLen = Math.hypot(normalX, normalY);
  if (nLen > 1e-6) {
    normalX /= nLen;
    normalY /= nLen;
  }

  return { x, y, vx, vy, collided, normalX, normalY };
}

/**
 * Returns true if tile (tx, ty) cannot be driven onto by a vehicle
 * (out of bounds, water, building/interior, blocking street prop, or parked vehicle).
 */
export function isVehicleBlockedTile(world: WorldMap, tx: number, ty: number): boolean {
  if (!isInsideFixedWorld(tx, ty)) {
    return true;
  }
  const tile = world.getTile(tx, ty);
  if (
    tile === 'building' ||
    tile === 'water' ||
    isInteriorFloorTile(tile) ||
    world.isInteriorTile(tx, ty)
  ) {
    return true;
  }
  const fixed = getFixedWorld();
  const key = tileKey(tx, ty);
  if (fixed.blockingPropTiles.has(key) || fixed.parkedVehicleTiles.has(key)) {
    return true;
  }
  return false;
}

/**
 * Resolves dual-circle capsule collision for a vehicle against world bounds,
 * buildings/interiors, blocking street props, parked vehicles, and tile edges,
 * with smooth scrape-and-slide, glancing yaw deflection, and anti-trap fallback.
 */
export function resolveVehicleWorldCollision(
  car: CarState,
  prevX: number,
  prevY: number,
  world: WorldMap,
  dt: number,
): VehicleCollisionResult {
  const radius = VEHICLE_COLLIDER_RADIUS;
  const radiusSq = radius * radius;
  const cosH = Math.cos(car.heading);
  const sinH = Math.sin(car.heading);

  let anyCollided = false;
  let sumNx = 0;
  let sumNy = 0;
  let frontHit = false;
  let rearHit = false;

  for (let iter = 0; iter < 4; iter += 1) {
    let iterHit = false;

    const circles: ReadonlyArray<{ cx: number; cy: number; isFront: boolean }> = [
      {
        cx: car.x + cosH * VEHICLE_AXLE_OFFSET,
        cy: car.y + sinH * VEHICLE_AXLE_OFFSET,
        isFront: true,
      },
      {
        cx: car.x - cosH * VEHICLE_AXLE_OFFSET,
        cy: car.y - sinH * VEHICLE_AXLE_OFFSET,
        isFront: false,
      },
    ];

    for (const circle of circles) {
      let cx = circle.cx;
      let cy = circle.cy;

      // World bounds clamp
      if (cx < WORLD_VEHICLE_MIN_COORD) {
        const pen = WORLD_VEHICLE_MIN_COORD - cx;
        car.x += pen;
        cx += pen;
        sumNx += 1;
        iterHit = true;
        anyCollided = true;
        if (circle.isFront) frontHit = true;
        else rearHit = true;
      } else if (cx > WORLD_VEHICLE_MAX_COORD) {
        const pen = cx - WORLD_VEHICLE_MAX_COORD;
        car.x -= pen;
        cx -= pen;
        sumNx -= 1;
        iterHit = true;
        anyCollided = true;
        if (circle.isFront) frontHit = true;
        else rearHit = true;
      }

      if (cy < WORLD_VEHICLE_MIN_COORD) {
        const pen = WORLD_VEHICLE_MIN_COORD - cy;
        car.y += pen;
        cy += pen;
        sumNy += 1;
        iterHit = true;
        anyCollided = true;
        if (circle.isFront) frontHit = true;
        else rearHit = true;
      } else if (cy > WORLD_VEHICLE_MAX_COORD) {
        const pen = cy - WORLD_VEHICLE_MAX_COORD;
        car.y -= pen;
        cy -= pen;
        sumNy -= 1;
        iterHit = true;
        anyCollided = true;
        if (circle.isFront) frontHit = true;
        else rearHit = true;
      }

      const baseTx = Math.round(cx);
      const baseTy = Math.round(cy);

      // Blocking tile AABBs
      for (let ty = baseTy - 1; ty <= baseTy + 1; ty += 1) {
        for (let tx = baseTx - 1; tx <= baseTx + 1; tx += 1) {
          if (!isVehicleBlockedTile(world, tx, ty)) {
            continue;
          }
          const minX = tx - 0.5;
          const maxX = tx + 0.5;
          const minY = ty - 0.5;
          const maxY = ty + 0.5;
          const qx = clamp(cx, minX, maxX);
          const qy = clamp(cy, minY, maxY);
          const dx = cx - qx;
          const dy = cy - qy;
          const distSq = dx * dx + dy * dy;

          if (distSq < radiusSq) {
            let nx = 0;
            let ny = 0;
            let pen = 0;
            if (distSq > 1e-8) {
              const dist = Math.sqrt(distSq);
              nx = dx / dist;
              ny = dy / dist;
              pen = radius - dist;
            } else {
              const backDx = prevX - tx;
              const backDy = prevY - ty;
              const backLen = Math.hypot(backDx, backDy);
              if (backLen > 1e-6) {
                nx = backDx / backLen;
                ny = backDy / backLen;
              } else {
                nx = 1;
              }
              pen = radius;
            }
            car.x += nx * pen;
            car.y += ny * pen;
            cx += nx * pen;
            cy += ny * pen;
            sumNx += nx;
            sumNy += ny;
            iterHit = true;
            anyCollided = true;
            if (circle.isFront) frontHit = true;
            else rearHit = true;
          }
        }
      }

      // Blocking tile edges (walls, windows, doors)
      for (let ty = baseTy - 1; ty <= baseTy + 1; ty += 1) {
        for (let tx = baseTx - 1; tx <= baseTx + 1; tx += 1) {
          if (!isInsideFixedWorld(tx, ty)) {
            continue;
          }
          const edges = world.getTileEdges(tx, ty);
          if (edges.north !== 'none') {
            const segY = ty - 0.5;
            const seg = pointToSegmentClosest(cx, cy, tx - 0.5, segY, tx + 0.5, segY);
            if (seg.distSq < radiusSq) {
              let nx = 0;
              let ny = 0;
              let pen = 0;
              if (seg.distSq > 1e-8) {
                const dist = Math.sqrt(seg.distSq);
                nx = (cx - seg.qx) / dist;
                ny = (cy - seg.qy) / dist;
                pen = radius - dist;
              } else {
                ny = prevY >= segY ? 1 : -1;
                pen = radius;
              }
              car.x += nx * pen;
              car.y += ny * pen;
              cx += nx * pen;
              cy += ny * pen;
              sumNx += nx;
              sumNy += ny;
              iterHit = true;
              anyCollided = true;
              if (circle.isFront) frontHit = true;
              else rearHit = true;
            }
          }
          if (edges.west !== 'none') {
            const segX = tx - 0.5;
            const seg = pointToSegmentClosest(cx, cy, segX, ty - 0.5, segX, ty + 0.5);
            if (seg.distSq < radiusSq) {
              let nx = 0;
              let ny = 0;
              let pen = 0;
              if (seg.distSq > 1e-8) {
                const dist = Math.sqrt(seg.distSq);
                nx = (cx - seg.qx) / dist;
                ny = (cy - seg.qy) / dist;
                pen = radius - dist;
              } else {
                nx = prevX >= segX ? 1 : -1;
                pen = radius;
              }
              car.x += nx * pen;
              car.y += ny * pen;
              cx += nx * pen;
              cy += ny * pen;
              sumNx += nx;
              sumNy += ny;
              iterHit = true;
              anyCollided = true;
              if (circle.isFront) frontHit = true;
              else rearHit = true;
            }
          }
        }
      }
    }

    if (!iterHit) {
      break;
    }
  }

  let impactSpeed = 0;

  if (anyCollided) {
    const nLen = Math.hypot(sumNx, sumNy);
    if (nLen > 1e-6) {
      const nx = sumNx / nLen;
      const ny = sumNy / nLen;
      const vn = car.vx * nx + car.vy * ny;

      if (vn < 0) {
        impactSpeed = -vn;
        const restitution = 0.12;
        car.vx -= (1 + restitution) * vn * nx;
        car.vy -= (1 + restitution) * vn * ny;

        // Tangential scrape friction
        const newVn = car.vx * nx + car.vy * ny;
        const vtX = car.vx - newVn * nx;
        const vtY = car.vy - newVn * ny;
        const damp = Math.exp(-3.5 * Math.max(0, dt));
        car.vx = newVn * nx + vtX * damp;
        car.vy = newVn * ny + vtY * damp;

        // Re-project into car local frame
        car.speed = car.vx * cosH + car.vy * sinH;
        car.lateralVelocity = -car.vx * sinH + car.vy * cosH;

        // Subtle glancing yaw deflection on front-only hit
        if (frontHit && !rearHit) {
          const cross = cosH * ny - sinH * nx;
          car.heading = wrapAngleRad(car.heading + cross * Math.min(0.08, impactSpeed * 0.015));
        }
      }
    }
  }

  // Anti-trap fallback
  car.x = clamp(car.x, WORLD_VEHICLE_MIN_COORD, WORLD_VEHICLE_MAX_COORD);
  car.y = clamp(car.y, WORLD_VEHICLE_MIN_COORD, WORLD_VEHICLE_MAX_COORD);
  if (isVehicleBlockedTile(world, Math.round(car.x), Math.round(car.y))) {
    car.x = prevX;
    car.y = prevY;
    car.speed = 0;
    car.vx = 0;
    car.vy = 0;
    car.lateralVelocity = 0;
    car.angularVelocity = 0;
    anyCollided = true;
  }

  return { collided: anyCollided, impactSpeed };
}

export interface DynamicVehicleCollider {
  x: number;
  y: number;
  heading: number;
  vx: number;
  vy: number;
}

/**
 * Resolves dual-circle capsule collision between the player's car and dynamic NPC traffic vehicles
 * (`VEHICLE_COLLIDER_RADIUS = 0.38`, `VEHICLE_AXLE_OFFSET = 0.34`), pushing out overlap and
 * applying deterministic relative-velocity restitution, tangential scrape damping, and subtle yaw deflection.
 */
export function resolveVehicleDynamicVehicleCollision(
  car: CarState,
  dynamicVehicles: ReadonlyArray<DynamicVehicleCollider>,
  dt: number,
): VehicleCollisionResult {
  if (dynamicVehicles.length === 0) {
    return { collided: false, impactSpeed: 0 };
  }

  const radius = VEHICLE_COLLIDER_RADIUS;
  const minDist = radius * 2;
  const minDistSq = minDist * minDist;
  const cosH = Math.cos(car.heading);
  const sinH = Math.sin(car.heading);

  let anyCollided = false;
  let sumNx = 0;
  let sumNy = 0;
  let sumOtherVx = 0;
  let sumOtherVy = 0;
  let contactCount = 0;
  let frontHit = false;
  let rearHit = false;

  for (let iter = 0; iter < 3; iter += 1) {
    let iterHit = false;

    for (const other of dynamicVehicles) {
      // Quick broadphase AABB rejection (two capsules max center distance < 2 * (0.34 + 0.38) = 1.44)
      if (Math.abs(car.x - other.x) > 2.0 || Math.abs(car.y - other.y) > 2.0) {
        continue;
      }

      const oCos = Math.cos(other.heading);
      const oSin = Math.sin(other.heading);

      const carCircles = [
        { cx: car.x + cosH * VEHICLE_AXLE_OFFSET, cy: car.y + sinH * VEHICLE_AXLE_OFFSET, isFront: true },
        { cx: car.x - cosH * VEHICLE_AXLE_OFFSET, cy: car.y - sinH * VEHICLE_AXLE_OFFSET, isFront: false },
      ];
      const otherCircles = [
        { cx: other.x + oCos * VEHICLE_AXLE_OFFSET, cy: other.y + oSin * VEHICLE_AXLE_OFFSET },
        { cx: other.x - oCos * VEHICLE_AXLE_OFFSET, cy: other.y - oSin * VEHICLE_AXLE_OFFSET },
      ];

      for (const cc of carCircles) {
        for (const oc of otherCircles) {
          const dx = cc.cx - oc.cx;
          const dy = cc.cy - oc.cy;
          const distSq = dx * dx + dy * dy;
          if (distSq < minDistSq) {
            let nx = 1;
            let ny = 0;
            let pen = minDist;
            if (distSq > 1e-8) {
              const dist = Math.sqrt(distSq);
              nx = dx / dist;
              ny = dy / dist;
              pen = minDist - dist;
            } else {
              const cDx = car.x - other.x;
              const cDy = car.y - other.y;
              const cLen = Math.hypot(cDx, cDy);
              if (cLen > 1e-6) {
                nx = cDx / cLen;
                ny = cDy / cLen;
              }
            }

            car.x += nx * pen;
            car.y += ny * pen;
            cc.cx += nx * pen;
            cc.cy += ny * pen;

            sumNx += nx;
            sumNy += ny;
            sumOtherVx += other.vx;
            sumOtherVy += other.vy;
            contactCount += 1;
            iterHit = true;
            anyCollided = true;
            if (cc.isFront) frontHit = true;
            else rearHit = true;
          }
        }
      }
    }

    if (!iterHit) {
      break;
    }
  }

  let impactSpeed = 0;

  if (anyCollided && contactCount > 0) {
    const nLen = Math.hypot(sumNx, sumNy);
    if (nLen > 1e-6) {
      const nx = sumNx / nLen;
      const ny = sumNy / nLen;
      const avgOtherVx = sumOtherVx / contactCount;
      const avgOtherVy = sumOtherVy / contactCount;
      const relVx = car.vx - avgOtherVx;
      const relVy = car.vy - avgOtherVy;
      const relVn = relVx * nx + relVy * ny;

      if (relVn < 0) {
        impactSpeed = -relVn;
        const restitution = 0.15;
        car.vx -= (1 + restitution) * relVn * nx;
        car.vy -= (1 + restitution) * relVn * ny;

        // Tangential scrape friction
        const newVn = car.vx * nx + car.vy * ny;
        const vtX = car.vx - newVn * nx;
        const vtY = car.vy - newVn * ny;
        const damp = Math.exp(-3.0 * Math.max(0, dt));
        car.vx = newVn * nx + vtX * damp;
        car.vy = newVn * ny + vtY * damp;

        // Re-project into car local frame
        car.speed = car.vx * cosH + car.vy * sinH;
        car.lateralVelocity = -car.vx * sinH + car.vy * cosH;

        if (frontHit && !rearHit) {
          const cross = cosH * ny - sinH * nx;
          car.heading = wrapAngleRad(car.heading + cross * Math.min(0.08, impactSpeed * 0.015));
        }
      }
    }
  }

  car.x = clamp(car.x, WORLD_VEHICLE_MIN_COORD, WORLD_VEHICLE_MAX_COORD);
  car.y = clamp(car.y, WORLD_VEHICLE_MIN_COORD, WORLD_VEHICLE_MAX_COORD);

  return { collided: anyCollided, impactSpeed };
}
