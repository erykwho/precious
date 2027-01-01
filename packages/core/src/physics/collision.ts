import type { CarState } from '../entities/types.js';
import type { VehicleTierId } from '../progression/upgrades.js';
import { WorldMap } from '../world/chunkGenerator.js';
import { getFixedWorld, isInsideFixedWorld } from '../world/fixedWorld.js';
import {
  EdgeSide,
  ParkedVehicleKind,
  StreetPropKind,
  WORLD_SIZE_TILES,
  edgeKey,
  isEdgeBlockingMovement,
  isInteriorFloorTile,
  tileKey,
} from '../world/types.js';
import {
  type ObstacleMaterial,
  type PersonObstacleCollider,
  type VehicleObstacleCollider,
  type WorldObjectCollider,
  getFurnitureCollider,
  getParkedVehicleCollider,
  getStreetPropCollider,
  getStreetPropMaterial,
  getVehicleDimensions,
  getVehicleMass,
} from './colliders.js';

export const PERSON_COLLISION_RADIUS = 0.28;
export const DOOR_AUTO_OPEN_RADIUS = 0.45;
export const WORLD_PERSON_MIN_COORD = 0.3;
export const WORLD_PERSON_MAX_COORD = WORLD_SIZE_TILES - 0.7;

// Baseline compact_sedan capsule defaults matching 3D VEHICLE_SPECS (4.26m x 1.84m @ 1 tile = 2.0m)
export const VEHICLE_COLLIDER_RADIUS = 0.46;
export const VEHICLE_AXLE_OFFSET = 0.605;
export const VEHICLE_INV_INERTIA = 1.65;
export const PROP_BREAK_MIN_SPEED = 3.0;
export const VEHICLE_EXTERIOR_WALL_BUFFER = 0.09; // 0.18m exterior wall clearance keeping fenders clear of flowerboxes
export const WORLD_VEHICLE_MIN_COORD = 0.5;
export const WORLD_VEHICLE_MAX_COORD = WORLD_SIZE_TILES - 1.5;

export interface BrokenPropHit {
  id: string;
  kind: StreetPropKind;
  tx: number;
  ty: number;
  dirX: number;
  dirY: number;
}

export interface DynamicTrafficImpulse {
  id: string;
  dvx: number;
  dvy: number;
  dOmega: number;
  damage: number;
  pushX?: number;
  pushY?: number;
  zone?: 'front' | 'rear' | 'left' | 'right';
}

export interface VehicleCollisionEventData {
  impactSpeed: number;
  impactX: number;
  impactY: number;
  normalX: number;
  normalY: number;
  zone: 'front' | 'rear' | 'left' | 'right';
  material: ObstacleMaterial;
  brokenProp?: BrokenPropHit;
  hitTrafficId?: string;
  relVx?: number;
  relVy?: number;
  impulseMagnitude?: number;
  isParkedVehicle?: boolean;
  glassBroken?: boolean;
  sparkCount?: number;
}

export interface PersonCollisionOptions {
  /** Circle radius in tiles (default PERSON_COLLISION_RADIUS = 0.28) */
  radius?: number;
  /** Called when player approaches a 'door_closed' edge within DOOR_AUTO_OPEN_RADIUS */
  onAutoOpenDoor?: (key: string, tx: number, ty: number, side: EdgeSide) => void;
  /** Active dynamic vehicles (player's car when on foot + nearby traffic vehicles) */
  dynamicVehicles?: ReadonlyArray<VehicleObstacleCollider>;
  /** Active dynamic human bodies (nearby NPCs) */
  dynamicPersons?: ReadonlyArray<PersonObstacleCollider>;
  /** Prop IDs already knocked down / broken (cease blocking movement) */
  brokenPropIds?: ReadonlySet<string>;
  /** Optional single locked-door edge key passable only by its resident NPC (without mutating WorldMap) */
  passableLockedEdgeKey?: string;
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
  event?: VehicleCollisionEventData;
  events?: VehicleCollisionEventData[];
  brokenProps?: BrokenPropHit[];
  trafficImpulses?: DynamicTrafficImpulse[];
}

function classifyLocalImpactZone(
  cosH: number,
  sinH: number,
  contactX: number,
  contactY: number,
  carX: number,
  carY: number,
): 'front' | 'rear' | 'left' | 'right' {
  const rx = contactX - carX;
  const ry = contactY - carY;
  const localFwd = rx * cosH + ry * sinH;
  const localRight = -rx * sinH + ry * cosH;
  if (Math.abs(localFwd) >= Math.abs(localRight) * 0.9) {
    return localFwd >= 0 ? 'front' : 'rear';
  }
  return localRight >= 0 ? 'right' : 'left';
}

interface CirclePushResult {
  hit: boolean;
  nx: number;
  ny: number;
  pen: number;
}

function resolveCircleVsColliderGeometry(
  x: number,
  y: number,
  radius: number,
  collider: WorldObjectCollider,
  fallbackFromX: number,
  fallbackFromY: number,
): CirclePushResult {
  if (collider.shape === 'circle') {
    const dx = x - collider.cx;
    const dy = y - collider.cy;
    const minDist = radius + collider.radius;
    const distSq = dx * dx + dy * dy;
    if (distSq >= minDist * minDist) {
      return { hit: false, nx: 0, ny: 0, pen: 0 };
    }
    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      return { hit: true, nx: dx / dist, ny: dy / dist, pen: minDist - dist };
    }
    const fdx = fallbackFromX - collider.cx;
    const fdy = fallbackFromY - collider.cy;
    const fLen = Math.hypot(fdx, fdy);
    if (fLen > 1e-6) {
      return { hit: true, nx: fdx / fLen, ny: fdy / fLen, pen: minDist };
    }
    return { hit: true, nx: 1, ny: 0, pen: minDist };
  }

  if (collider.shape === 'aabb') {
    const qx = clamp(x, collider.minX, collider.maxX);
    const qy = clamp(y, collider.minY, collider.maxY);
    const dx = x - qx;
    const dy = y - qy;
    const distSq = dx * dx + dy * dy;
    if (distSq >= radius * radius) {
      return { hit: false, nx: 0, ny: 0, pen: 0 };
    }
    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      return { hit: true, nx: dx / dist, ny: dy / dist, pen: radius - dist };
    }
    const leftPen = x - collider.minX;
    const rightPen = collider.maxX - x;
    const topPen = y - collider.minY;
    const botPen = collider.maxY - y;
    const minPen = Math.min(leftPen, rightPen, topPen, botPen);
    if (minPen === leftPen) return { hit: true, nx: -1, ny: 0, pen: leftPen + radius };
    if (minPen === rightPen) return { hit: true, nx: 1, ny: 0, pen: rightPen + radius };
    if (minPen === topPen) return { hit: true, nx: 0, ny: -1, pen: topPen + radius };
    return { hit: true, nx: 0, ny: 1, pen: botPen + radius };
  }

  // Capsule collider (dual-endpoint segment + radius)
  const seg = pointToSegmentClosest(x, y, collider.ax, collider.ay, collider.bx, collider.by);
  const minDist = radius + collider.radius;
  if (seg.distSq >= minDist * minDist) {
    return { hit: false, nx: 0, ny: 0, pen: 0 };
  }
  if (seg.distSq > 1e-8) {
    const dist = Math.sqrt(seg.distSq);
    return {
      hit: true,
      nx: (x - seg.qx) / dist,
      ny: (y - seg.qy) / dist,
      pen: minDist - dist,
    };
  }
  const fdx = fallbackFromX - seg.qx;
  const fdy = fallbackFromY - seg.qy;
  const fLen = Math.hypot(fdx, fdy);
  if (fLen > 1e-6) {
    return { hit: true, nx: fdx / fLen, ny: fdy / fLen, pen: minDist };
  }
  return { hit: true, nx: 1, ny: 0, pen: minDist };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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

  const passableLockedEdgeKey = options?.passableLockedEdgeKey;

  // Step A: Proactive door_closed auto-opening (plus door_open timer refresh & resident locked-home swing)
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
        if (
          edges.north === 'door_closed' ||
          edges.north === 'door_open' ||
          (edges.north === 'door_locked' && passableLockedEdgeKey !== undefined)
        ) {
          const seg = pointToSegmentClosest(x, y, tx - 0.5, ty - 0.5, tx + 0.5, ty - 0.5);
          if (seg.distSq <= doorRadiusSq) {
            const northKey = edgeKey(tx, ty, 'north');
            if (edges.north !== 'door_locked' || passableLockedEdgeKey === northKey) {
              onAutoOpenDoor(northKey, tx, ty, 'north');
            }
          }
        }
        if (
          edges.west === 'door_closed' ||
          edges.west === 'door_open' ||
          (edges.west === 'door_locked' && passableLockedEdgeKey !== undefined)
        ) {
          const seg = pointToSegmentClosest(x, y, tx - 0.5, ty - 0.5, tx - 0.5, ty + 0.5);
          if (seg.distSq <= doorRadiusSq) {
            const westKey = edgeKey(tx, ty, 'west');
            if (edges.west !== 'door_locked' || passableLockedEdgeKey === westKey) {
              onAutoOpenDoor(westKey, tx, ty, 'west');
            }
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

    const fixed = getFixedWorld();
    const baseTx = Math.round(x);
    const baseTy = Math.round(y);

    // Step C: Circle vs Sub-Tile Object Colliders (street props, furniture, parked vehicles)
    // and Non-Walkable Terrain Tile AABBs (buildings, water, out-of-bounds)
    const reach = 0.55 + radius;
    for (let ny = baseTy - 1; ny <= baseTy + 1; ny += 1) {
      if (Math.abs(y - ny) >= reach + 0.35) {
        continue;
      }
      for (let nx = baseTx - 1; nx <= baseTx + 1; nx += 1) {
        if (Math.abs(x - nx) >= reach + 0.35) {
          continue;
        }

        let tileCollider: WorldObjectCollider | null = null;
        if (!isInsideFixedWorld(nx, ny)) {
          tileCollider = {
            shape: 'aabb',
            minX: nx - 0.5,
            maxX: nx + 0.5,
            minY: ny - 0.5,
            maxY: ny + 0.5,
          };
        } else {
          const idx = ny * WORLD_SIZE_TILES + nx;
          const tileKind = fixed.tiles[idx];
          if (tileKind === 'building' || tileKind === 'water') {
            tileCollider = {
              shape: 'aabb',
              minX: nx - 0.5,
              maxX: nx + 0.5,
              minY: ny - 0.5,
              maxY: ny + 0.5,
            };
          } else {
            const parked = fixed.parkedVehicleGrid[idx];
            if (parked) {
              tileCollider = getParkedVehicleCollider(parked);
            } else {
              const furn = fixed.furnitureGrid[idx];
              if (furn) {
                tileCollider = getFurnitureCollider(furn);
              } else {
                const prop = fixed.streetPropGrid[idx];
                if (prop && !options?.brokenPropIds?.has(prop.id)) {
                  tileCollider = getStreetPropCollider(prop);
                }
              }
            }
            if (!tileCollider && !world.isWalkable(nx, ny)) {
              tileCollider = {
                shape: 'aabb',
                minX: nx - 0.5,
                maxX: nx + 0.5,
                minY: ny - 0.5,
                maxY: ny + 0.5,
              };
            }
          }
        }

        if (!tileCollider) {
          continue;
        }

        const push = resolveCircleVsColliderGeometry(x, y, radius, tileCollider, startX, startY);
        if (push.hit) {
          x += push.nx * push.pen;
          y += push.ny * push.pen;

          const vn = vx * push.nx + vy * push.ny;
          if (vn < 0) {
            vx -= vn * push.nx;
            vy -= vn * push.ny;
          }

          collided = true;
          iterHit = true;
          normalX += push.nx;
          normalY += push.ny;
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
        if (
          isEdgeBlockingMovement(edges.north) &&
          !(
            edges.north === 'door_locked' &&
            passableLockedEdgeKey !== undefined &&
            edgeKey(nx, ny, 'north') === passableLockedEdgeKey
          )
        ) {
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
        if (
          isEdgeBlockingMovement(edges.west) &&
          !(
            edges.west === 'door_locked' &&
            passableLockedEdgeKey !== undefined &&
            edgeKey(nx, ny, 'west') === passableLockedEdgeKey
          )
        ) {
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

    // Step E: Dynamic Vehicles (player car when on foot + nearby traffic vehicles)
    const dynamicVehicles = options?.dynamicVehicles;
    if (dynamicVehicles && dynamicVehicles.length > 0) {
      for (let i = 0; i < dynamicVehicles.length; i += 1) {
        const v = dynamicVehicles[i]!;
        const fallbackDims = getVehicleDimensions(v.kind ?? 'compact_sedan');
        const vRadius = v.radius ?? fallbackDims.radius;
        const vAxle = v.axleOffset ?? fallbackDims.axleOffset;
        const maxRange = radius + vRadius + vAxle + 0.1;
        if (Math.abs(x - v.x) >= maxRange || Math.abs(y - v.y) >= maxRange) {
          continue;
        }
        const cosH = Math.cos(v.heading);
        const sinH = Math.sin(v.heading);
        const push = resolveCircleVsColliderGeometry(
          x,
          y,
          radius,
          {
            shape: 'capsule',
            ax: v.x + cosH * vAxle,
            ay: v.y + sinH * vAxle,
            bx: v.x - cosH * vAxle,
            by: v.y - sinH * vAxle,
            radius: vRadius,
          },
          startX,
          startY,
        );
        if (push.hit) {
          x += push.nx * push.pen;
          y += push.ny * push.pen;
          const vn = vx * push.nx + vy * push.ny;
          if (vn < 0) {
            vx -= vn * push.nx;
            vy -= vn * push.ny;
          }
          collided = true;
          iterHit = true;
          normalX += push.nx;
          normalY += push.ny;
        }
      }
    }

    // Step F: Dynamic Persons (nearby NPC bodies — soft separation without trapping)
    const dynamicPersons = options?.dynamicPersons;
    if (dynamicPersons && dynamicPersons.length > 0) {
      for (let i = 0; i < dynamicPersons.length; i += 1) {
        const p = dynamicPersons[i]!;
        const pRadius = p.radius ?? 0.24;
        const maxRange = radius + pRadius;
        if (Math.abs(x - p.x) >= maxRange || Math.abs(y - p.y) >= maxRange) {
          continue;
        }
        const push = resolveCircleVsColliderGeometry(
          x,
          y,
          radius,
          { shape: 'circle', cx: p.x, cy: p.y, radius: pRadius },
          startX,
          startY,
        );
        if (push.hit) {
          x += push.nx * push.pen;
          y += push.ny * push.pen;
          const vn = vx * push.nx + vy * push.ny;
          if (vn < 0) {
            vx -= vn * push.nx;
            vy -= vn * push.ny;
          }
          collided = true;
          iterHit = true;
          normalX += push.nx;
          normalY += push.ny;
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
  brokenPropIds?: ReadonlySet<string>,
  vehicleKindOrTier: ParkedVehicleKind | VehicleTierId | 'player_car' = 'compact_sedan',
): VehicleCollisionResult {
  const dims = getVehicleDimensions(vehicleKindOrTier);
  const radius = dims.radius;
  const axleOffset = dims.axleOffset;
  const radiusSq = radius * radius;
  const massA = getVehicleMass(vehicleKindOrTier);
  const invInertiaA = VEHICLE_INV_INERTIA / massA;
  const cosH = Math.cos(car.heading);
  const sinH = Math.sin(car.heading);

  let anyCollided = false;
  let sumNx = 0;
  let sumNy = 0;
  let contactSumX = 0;
  let contactSumY = 0;
  let contactCount = 0;
  let hitMaterial: ObstacleMaterial = 'rigid_structure';
  let hitParkedVehicle = false;
  const brokenProps: BrokenPropHit[] = [];
  const newlyBrokenIds = new Set<string>();
  const carSpeedInitial = Math.hypot(car.vx, car.vy);

  for (let iter = 0; iter < 4; iter += 1) {
    let iterHit = false;

    const circles: ReadonlyArray<{ cx: number; cy: number; isFront: boolean }> = [
      {
        cx: car.x + cosH * axleOffset,
        cy: car.y + sinH * axleOffset,
        isFront: true,
      },
      {
        cx: car.x - cosH * axleOffset,
        cy: car.y - sinH * axleOffset,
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
        contactSumX += WORLD_VEHICLE_MIN_COORD;
        contactSumY += cy;
        contactCount += 1;
        iterHit = true;
        anyCollided = true;
      } else if (cx > WORLD_VEHICLE_MAX_COORD) {
        const pen = cx - WORLD_VEHICLE_MAX_COORD;
        car.x -= pen;
        cx -= pen;
        sumNx -= 1;
        contactSumX += WORLD_VEHICLE_MAX_COORD;
        contactSumY += cy;
        contactCount += 1;
        iterHit = true;
        anyCollided = true;
      }

      if (cy < WORLD_VEHICLE_MIN_COORD) {
        const pen = WORLD_VEHICLE_MIN_COORD - cy;
        car.y += pen;
        cy += pen;
        sumNy += 1;
        contactSumX += cx;
        contactSumY += WORLD_VEHICLE_MIN_COORD;
        contactCount += 1;
        iterHit = true;
        anyCollided = true;
      } else if (cy > WORLD_VEHICLE_MAX_COORD) {
        const pen = cy - WORLD_VEHICLE_MAX_COORD;
        car.y -= pen;
        cy -= pen;
        sumNy -= 1;
        contactSumX += cx;
        contactSumY += WORLD_VEHICLE_MAX_COORD;
        contactCount += 1;
        iterHit = true;
        anyCollided = true;
      }

      const fixed = getFixedWorld();
      const baseTx = Math.round(cx);
      const baseTy = Math.round(cy);

      // Blocking tiles & sub-tile street prop / parked vehicle colliders
      for (let ty = baseTy - 1; ty <= baseTy + 1; ty += 1) {
        for (let tx = baseTx - 1; tx <= baseTx + 1; tx += 1) {
          let tileCollider: WorldObjectCollider | null = null;
          let propRef = null;
          let cellMat: ObstacleMaterial = 'rigid_structure';

          if (!isInsideFixedWorld(tx, ty)) {
            tileCollider = {
              shape: 'aabb',
              minX: tx - 0.5,
              maxX: tx + 0.5,
              minY: ty - 0.5,
              maxY: ty + 0.5,
            };
          } else {
            const idx = ty * WORLD_SIZE_TILES + tx;
            const tileKind = fixed.tiles[idx];
            if (
              tileKind === 'building' ||
              tileKind === 'water' ||
              isInteriorFloorTile(tileKind ?? 'grass') ||
              fixed.interiorGrid[idx] === 1
            ) {
              if (tileKind === 'water') {
                tileCollider = {
                  shape: 'aabb',
                  minX: tx - 0.5,
                  maxX: tx + 0.5,
                  minY: ty - 0.5,
                  maxY: ty + 0.5,
                };
              } else {
                const isSolidBuildingCell = (cxT: number, cyT: number): boolean => {
                  if (!isInsideFixedWorld(cxT, cyT)) return false;
                  const nIdx = cyT * WORLD_SIZE_TILES + cxT;
                  const nKind = fixed.tiles[nIdx];
                  return (
                    nKind === 'building' ||
                    isInteriorFloorTile(nKind ?? 'grass') ||
                    fixed.interiorGrid[nIdx] === 1
                  );
                };
                // 0.09-tile (0.18m) exterior wall buffer keeps vehicle fenders clear of facade trim & flowerboxes
                // while leaving on-foot door navigation untouched.
                const bufW = isSolidBuildingCell(tx - 1, ty) ? 0 : VEHICLE_EXTERIOR_WALL_BUFFER;
                const bufE = isSolidBuildingCell(tx + 1, ty) ? 0 : VEHICLE_EXTERIOR_WALL_BUFFER;
                const bufN = isSolidBuildingCell(tx, ty - 1) ? 0 : VEHICLE_EXTERIOR_WALL_BUFFER;
                const bufS = isSolidBuildingCell(tx, ty + 1) ? 0 : VEHICLE_EXTERIOR_WALL_BUFFER;
                tileCollider = {
                  shape: 'aabb',
                  minX: tx - 0.5 - bufW,
                  maxX: tx + 0.5 + bufE,
                  minY: ty - 0.5 - bufN,
                  maxY: ty + 0.5 + bufS,
                };
              }
            } else {
              const parked = fixed.parkedVehicleGrid[idx];
              if (parked) {
                tileCollider = getParkedVehicleCollider(parked);
                cellMat = 'vehicle';
              } else {
                const prop = fixed.streetPropGrid[idx];
                // Check ALL non-broken props with a physical collider in both manual AND autopilot modes
                if (prop && !brokenPropIds?.has(prop.id) && !newlyBrokenIds.has(prop.id)) {
                  propRef = prop;
                  cellMat = getStreetPropMaterial(prop.kind);
                  tileCollider = getStreetPropCollider(prop);
                }
              }
            }
          }

          if (!tileCollider) {
            continue;
          }

          const push = resolveCircleVsColliderGeometry(cx, cy, radius, tileCollider, prevX, prevY);
          if (push.hit) {
            const curSpeedNow = Math.hypot(car.vx, car.vy);
            // Deformable urban prop knocked down when hit above speed threshold
            if (propRef && cellMat === 'deformable_prop' && curSpeedNow >= PROP_BREAK_MIN_SPEED) {
              newlyBrokenIds.add(propRef.id);
              const dLen = Math.max(0.01, curSpeedNow);
              brokenProps.push({
                id: propRef.id,
                kind: propRef.kind,
                tx: propRef.tx,
                ty: propRef.ty,
                dirX: car.vx / dLen,
                dirY: car.vy / dLen,
              });
              // Plow through with reduced momentum bleed instead of full concrete stop
              car.vx *= 0.8;
              car.vy *= 0.8;
              car.speed = car.vx * cosH + car.vy * sinH;
              car.lateralVelocity = -car.vx * sinH + car.vy * cosH;
              hitMaterial = 'deformable_prop';
              anyCollided = true;
              contactSumX += propRef.tx;
              contactSumY += propRef.ty;
              contactCount += 1;
              sumNx += push.nx * 0.35;
              sumNy += push.ny * 0.35;
              continue;
            }

            car.x += push.nx * push.pen;
            car.y += push.ny * push.pen;
            cx += push.nx * push.pen;
            cy += push.ny * push.pen;
            sumNx += push.nx;
            sumNy += push.ny;
            contactSumX += cx - push.nx * radius;
            contactSumY += cy - push.ny * radius;
            contactCount += 1;
            if (hitMaterial !== 'rigid_structure' || cellMat === 'rigid_structure') {
              hitMaterial = cellMat;
            }
            if (cellMat === 'vehicle') {
              hitParkedVehicle = true;
            }
            iterHit = true;
            anyCollided = true;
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
              contactSumX += seg.qx;
              contactSumY += seg.qy;
              contactCount += 1;
              hitMaterial = 'rigid_structure';
              iterHit = true;
              anyCollided = true;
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
              contactSumX += seg.qx;
              contactSumY += seg.qy;
              contactCount += 1;
              hitMaterial = 'rigid_structure';
              iterHit = true;
              anyCollided = true;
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
  let event: VehicleCollisionEventData | undefined;
  const events: VehicleCollisionEventData[] = [];

  if (anyCollided && brokenProps.length > 0 && contactCount === brokenProps.length) {
    // Only broke deformable prop(s) — keep plowing with partial impact telemetry & real impact zone
    const bp = brokenProps[0]!;
    impactSpeed = Math.max(PROP_BREAK_MIN_SPEED, carSpeedInitial);
    const zone = classifyLocalImpactZone(cosH, sinH, bp.tx, bp.ty, car.x, car.y);
    const impulseMagnitude = impactSpeed * massA * 0.25;
    event = {
      impactSpeed,
      impactX: bp.tx,
      impactY: bp.ty,
      normalX: -bp.dirX,
      normalY: -bp.dirY,
      zone,
      material: 'deformable_prop',
      brokenProp: bp,
      relVx: car.vx,
      relVy: car.vy,
      impulseMagnitude,
      glassBroken: false,
      sparkCount: 2,
    };
    events.push(event);
  } else if (anyCollided) {
    const nLen = Math.hypot(sumNx, sumNy);
    if (nLen > 1e-6) {
      const nx = sumNx / nLen;
      const ny = sumNy / nLen;
      const impactX = contactCount > 0 ? contactSumX / contactCount : car.x - nx * radius;
      const impactY = contactCount > 0 ? contactSumY / contactCount : car.y - ny * radius;
      const rx = impactX - car.x;
      const ry = impactY - car.y;
      const relVx = car.vx;
      const relVy = car.vy;
      const vn = relVx * nx + relVy * ny;

      if (vn < 0) {
        impactSpeed = -vn;
        const invMass = 1 / massA;
        const rCrossN = rx * ny - ry * nx;
        const denom = invMass + rCrossN * rCrossN * invInertiaA;
        const restitution = hitMaterial === 'deformable_prop' ? 0.05 : 0.12;
        const impulseJ = (-(1 + restitution) * vn) / Math.max(0.1, denom);

        car.vx += impulseJ * nx * invMass;
        car.vy += impulseJ * ny * invMass;

        // Decoupled rigid-body torque routed into persistent yawSpinVelocity (no artificial heading snap)
        const torque = rx * (impulseJ * ny) - ry * (impulseJ * nx);
        const spinDelta = torque * invInertiaA * 0.55;
        car.yawSpinVelocity = clamp((car.yawSpinVelocity ?? 0) + spinDelta, -4.0, 4.0);
        car.angularVelocity = clamp(car.angularVelocity + spinDelta, -4.0, 4.0);

        // Tangential scrape friction
        const newVn = car.vx * nx + car.vy * ny;
        const vtX = car.vx - newVn * nx;
        const vtY = car.vy - newVn * ny;
        const damp = Math.exp(-3.2 * Math.max(0, dt));
        car.vx = newVn * nx + vtX * damp;
        car.vy = newVn * ny + vtY * damp;

        // Re-project into car local frame
        car.speed = car.vx * cosH + car.vy * sinH;
        car.lateralVelocity = -car.vx * sinH + car.vy * cosH;

        const zone = classifyLocalImpactZone(cosH, sinH, impactX, impactY, car.x, car.y);
        const glassBroken =
          hitMaterial !== 'deformable_prop' &&
          (zone === 'front' || zone === 'rear' ? impactSpeed >= 3.8 : impactSpeed >= 4.8);
        const sparkCount =
          hitMaterial === 'rigid_structure' || hitMaterial === 'vehicle'
            ? Math.min(20, Math.max(2, Math.round(impulseJ * 2.2)))
            : 0;

        event = {
          impactSpeed,
          impactX,
          impactY,
          normalX: nx,
          normalY: ny,
          zone,
          material: hitMaterial,
          brokenProp: brokenProps[0],
          relVx,
          relVy,
          impulseMagnitude: impulseJ,
          isParkedVehicle: hitParkedVehicle,
          glassBroken,
          sparkCount,
        };
        events.push(event);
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
    car.yawSpinVelocity = 0;
    anyCollided = true;
  }

  return {
    collided: anyCollided,
    impactSpeed,
    event,
    events: events.length > 0 ? events : undefined,
    brokenProps: brokenProps.length > 0 ? brokenProps : undefined,
  };
}

export interface DynamicVehicleCollider {
  id?: string;
  mass?: number;
  kind?: ParkedVehicleKind | VehicleTierId;
  x: number;
  y: number;
  heading: number;
  vx: number;
  vy: number;
}

/**
 * Resolves dual-circle capsule collision between the player's car and dynamic NPC traffic vehicles
 * using full two-body rigid impulse resolution (mass ratios, both rotational inertias `(r×n)^2/I`,
 * shared positional pushout on both vehicles, tangential scrape damping on both bodies, and per-contact events).
 */
export function resolveVehicleDynamicVehicleCollision(
  car: CarState,
  dynamicVehicles: ReadonlyArray<DynamicVehicleCollider>,
  dt: number,
  playerTierOrKind: ParkedVehicleKind | VehicleTierId | 'player_car' = 'compact_sedan',
): VehicleCollisionResult {
  if (dynamicVehicles.length === 0) {
    return { collided: false, impactSpeed: 0 };
  }

  const dimsA = getVehicleDimensions(playerTierOrKind);
  const mA = getVehicleMass(playerTierOrKind);
  const invMA = 1 / mA;
  const invIA = VEHICLE_INV_INERTIA / mA;
  const cosH = Math.cos(car.heading);
  const sinH = Math.sin(car.heading);

  let anyCollided = false;
  let maxImpactSpeed = 0;
  let primaryEvent: VehicleCollisionEventData | undefined;
  const events: VehicleCollisionEventData[] = [];
  const trafficImpulses: DynamicTrafficImpulse[] = [];

  for (const other of dynamicVehicles) {
    const dimsB = getVehicleDimensions(other.kind ?? 'sedan');
    const maxBroadphase = dimsA.axleOffset + dimsA.radius + dimsB.axleOffset + dimsB.radius + 0.3;
    if (Math.abs(car.x - other.x) > maxBroadphase || Math.abs(car.y - other.y) > maxBroadphase) {
      continue;
    }

    const mB = Math.max(0.5, other.mass ?? getVehicleMass(other.kind ?? 'sedan'));
    const invMB = 1 / mB;
    const invIB = VEHICLE_INV_INERTIA / mB;
    const shareA = mB / (mA + mB);
    const shareB = mA / (mA + mB);
    const minDist = dimsA.radius + dimsB.radius;
    const minDistSq = minDist * minDist;
    const oCos = Math.cos(other.heading);
    const oSin = Math.sin(other.heading);

    let sumNx = 0;
    let sumNy = 0;
    let contactSumX = 0;
    let contactSumY = 0;
    let contactCount = 0;
    let pushBx = 0;
    let pushBy = 0;

    for (let iter = 0; iter < 3; iter += 1) {
      let iterHit = false;
      const carCircles = [
        { cx: car.x + cosH * dimsA.axleOffset, cy: car.y + sinH * dimsA.axleOffset },
        { cx: car.x - cosH * dimsA.axleOffset, cy: car.y - sinH * dimsA.axleOffset },
      ];
      const otherCircles = [
        { cx: other.x + pushBx + oCos * dimsB.axleOffset, cy: other.y + pushBy + oSin * dimsB.axleOffset },
        { cx: other.x + pushBx - oCos * dimsB.axleOffset, cy: other.y + pushBy - oSin * dimsB.axleOffset },
      ];

      for (const cc of carCircles) {
        for (const oc of otherCircles) {
          const dx = cc.cx - oc.cx;
          const dy = cc.cy - oc.cy;
          const distSq = dx * dx + dy * dy;
          if (distSq < minDistSq) {
            const cDx = car.x - (other.x + pushBx);
            const cDy = car.y - (other.y + pushBy);
            let nx = 1;
            let ny = 0;
            let pen = minDist;
            if (distSq > 1e-8) {
              const dist = Math.sqrt(distSq);
              nx = dx / dist;
              ny = dy / dist;
              pen = minDist - dist;
              // Guard against deep overlap where front circle passes past rear circle center
              if (nx * cDx + ny * cDy < 0) {
                const cLen = Math.hypot(cDx, cDy);
                if (cLen > 1e-6) {
                  nx = cDx / cLen;
                  ny = cDy / cLen;
                }
              }
            } else {
              const cLen = Math.hypot(cDx, cDy);
              if (cLen > 1e-6) {
                nx = cDx / cLen;
                ny = cDy / cLen;
              }
            }

            // Share positional pushout inversely by mass across BOTH bodies (zero overlap!)
            const pA = pen * shareA;
            const pB = pen * shareB;
            car.x += nx * pA;
            car.y += ny * pA;
            cc.cx += nx * pA;
            cc.cy += ny * pA;
            pushBx -= nx * pB;
            pushBy -= ny * pB;
            oc.cx -= nx * pB;
            oc.cy -= ny * pB;

            sumNx += nx;
            sumNy += ny;
            contactSumX += (cc.cx + oc.cx) * 0.5;
            contactSumY += (cc.cy + oc.cy) * 0.5;
            contactCount += 1;
            iterHit = true;
            anyCollided = true;
          }
        }
      }

      if (!iterHit) {
        break;
      }
    }

    if (contactCount === 0) {
      continue;
    }

    const nLen = Math.hypot(sumNx, sumNy);
    if (nLen <= 1e-6) {
      continue;
    }

    const nx = sumNx / nLen;
    const ny = sumNy / nLen;
    const impactX = contactSumX / contactCount;
    const impactY = contactSumY / contactCount;
    const otherEffX = other.x + pushBx;
    const otherEffY = other.y + pushBy;
    const relVx = car.vx - other.vx;
    const relVy = car.vy - other.vy;
    const relVn = relVx * nx + relVy * ny;

    if (relVn < 0) {
      const impactSpeed = -relVn;
      const rAx = impactX - car.x;
      const rAy = impactY - car.y;
      const rBx = impactX - otherEffX;
      const rBy = impactY - otherEffY;
      const rACrossN = rAx * ny - rAy * nx;
      const rBCrossN = rBx * ny - rBy * nx;
      const denom = invMA + invMB + rACrossN * rACrossN * invIA + rBCrossN * rBCrossN * invIB;
      const restitution = 0.14;
      const j = (-(1 + restitution) * relVn) / Math.max(0.1, denom);

      car.vx += j * nx * invMA;
      car.vy += j * ny * invMA;
      let otherNewVx = other.vx - j * nx * invMB;
      let otherNewVy = other.vy - j * ny * invMB;

      // Real rigid-body torque / spin-out on BOTH vehicles (zero artificial heading snap!)
      const torqueA = rAx * (j * ny) - rAy * (j * nx);
      const torqueB = rBx * (-j * ny) - rBy * (-j * nx);
      const spinDeltaA = torqueA * invIA * 0.58;
      car.yawSpinVelocity = clamp((car.yawSpinVelocity ?? 0) + spinDeltaA, -4.0, 4.0);
      car.angularVelocity = clamp(car.angularVelocity + spinDeltaA, -4.0, 4.0);

      // Mutual tangential scrape friction between both vehicle bodies
      const damp = Math.exp(-3.0 * Math.max(0, dt));
      const tx = -ny;
      const ty = nx;
      const relVtPost = (car.vx - otherNewVx) * tx + (car.vy - otherNewVy) * ty;
      const scrapeImpulse = relVtPost * (1 - damp) / Math.max(0.1, invMA + invMB);
      car.vx -= scrapeImpulse * tx * invMA;
      car.vy -= scrapeImpulse * ty * invMA;
      otherNewVx += scrapeImpulse * tx * invMB;
      otherNewVy += scrapeImpulse * ty * invMB;

      // Re-project into player car local frame
      car.speed = car.vx * cosH + car.vy * sinH;
      car.lateralVelocity = -car.vx * sinH + car.vy * cosH;

      const zoneA = classifyLocalImpactZone(cosH, sinH, impactX, impactY, car.x, car.y);
      const zoneB = classifyLocalImpactZone(oCos, oSin, impactX, impactY, otherEffX, otherEffY);
      const glassBroken =
        zoneA === 'front' || zoneA === 'rear' ? impactSpeed >= 3.8 : impactSpeed >= 4.8;
      const sparkCount = Math.min(24, Math.max(3, Math.round(j * 2.5)));

      const ev: VehicleCollisionEventData = {
        impactSpeed,
        impactX,
        impactY,
        normalX: nx,
        normalY: ny,
        zone: zoneA,
        material: 'vehicle',
        hitTrafficId: other.id,
        relVx,
        relVy,
        impulseMagnitude: j,
        isParkedVehicle: false,
        glassBroken,
        sparkCount,
      };
      events.push(ev);
      if (impactSpeed >= maxImpactSpeed) {
        maxImpactSpeed = impactSpeed;
        primaryEvent = ev;
      }

      if (other.id) {
        trafficImpulses.push({
          id: other.id,
          dvx: otherNewVx - other.vx,
          dvy: otherNewVy - other.vy,
          dOmega: clamp(torqueB * invIB * 0.62, -4.0, 4.0),
          damage: Math.min(45, Math.round(impactSpeed * 4.5)),
          pushX: pushBx,
          pushY: pushBy,
          zone: zoneB,
        });
      }
    } else if (other.id && (Math.abs(pushBx) > 1e-4 || Math.abs(pushBy) > 1e-4)) {
      // Static separation pushout even when separating velocity >= 0
      trafficImpulses.push({
        id: other.id,
        dvx: 0,
        dvy: 0,
        dOmega: 0,
        damage: 0,
        pushX: pushBx,
        pushY: pushBy,
      });
    }
  }

  car.x = clamp(car.x, WORLD_VEHICLE_MIN_COORD, WORLD_VEHICLE_MAX_COORD);
  car.y = clamp(car.y, WORLD_VEHICLE_MIN_COORD, WORLD_VEHICLE_MAX_COORD);

  return {
    collided: anyCollided,
    impactSpeed: maxImpactSpeed,
    event: primaryEvent,
    events: events.length > 0 ? events : undefined,
    trafficImpulses: trafficImpulses.length > 0 ? trafficImpulses : undefined,
  };
}
